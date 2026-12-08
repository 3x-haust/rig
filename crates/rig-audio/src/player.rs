//! File decoding (wav/flac/mp3/aac/ogg via symphonia) and the clip player state used on the audio thread.

use std::fs::File;
use std::path::Path;

use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::{DecoderOptions, CODEC_TYPE_NULL};
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

use crate::dsp::{db_to_gain, Ramp};

/// Decoded audio, planar.
#[derive(Debug, Clone)]
pub struct DecodedAudio {
    pub sample_rate: u32,
    pub channels: Vec<Vec<f32>>,
}

impl DecodedAudio {
    pub fn frames(&self) -> usize {
        self.channels.first().map_or(0, |c| c.len())
    }
}

pub fn decode_file(path: &Path) -> Result<DecodedAudio, String> {
    let file = File::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mss = MediaSourceStream::new(Box::new(file), Default::default());
    let mut hint = Hint::new();
    if let Some(ext) = path.extension().and_then(|e| e.to_str()) {
        hint.with_extension(ext);
    }
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let mut format = probed.format;
    let track = format
        .tracks()
        .iter()
        .find(|t| t.codec_params.codec != CODEC_TYPE_NULL)
        .ok_or_else(|| format!("{}: no audio track", path.display()))?;
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let mut rate = track.codec_params.sample_rate.unwrap_or(0);
    let mut channels: Vec<Vec<f32>> = Vec::new();
    let mut buf: Option<SampleBuffer<f32>> = None;
    loop {
        let packet = match format.next_packet() {
            Ok(p) => p,
            Err(SymError::IoError(e)) if e.kind() == std::io::ErrorKind::UnexpectedEof => break,
            Err(SymError::ResetRequired) => break,
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        if packet.track_id() != track_id {
            continue;
        }
        let decoded = match decoder.decode(&packet) {
            Ok(d) => d,
            Err(SymError::DecodeError(_)) => continue,
            Err(e) => return Err(format!("{}: {e}", path.display())),
        };
        let spec = *decoded.spec();
        rate = spec.rate;
        let nch = spec.channels.count();
        if channels.is_empty() {
            channels = vec![Vec::new(); nch];
        }
        let sb = buf.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
        if sb.capacity() < decoded.capacity() {
            *sb = SampleBuffer::new(decoded.capacity() as u64, spec);
        }
        sb.copy_interleaved_ref(decoded);
        for (i, v) in sb.samples().iter().enumerate() {
            if let Some(c) = channels.get_mut(i % nch) {
                c.push(*v);
            }
        }
    }
    if channels.is_empty() || channels[0].is_empty() || rate == 0 {
        return Err(format!("{}: no audio decoded", path.display()));
    }
    Ok(DecodedAudio { sample_rate: rate, channels })
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub enum PlayerMode {
    /// Replaces the live input (re-amp a DI clip through the chain).
    #[default]
    ChainInput,
    /// Mixed into the output after the chain (backing track).
    Backing,
}

/// A clip at the device rate, stereo-interleaved or mono. Its samples are locked in RAM: the audio thread
/// reads them only at the playhead, and on a Mac short of memory the pages ahead of it were otherwise
/// swapped or compressed and faulted back in on the audio thread (tens of ms each).
pub struct Clip {
    pub(crate) data: Vec<f32>,
    pub(crate) stereo: bool,
    pub(crate) frames: usize,
    locked: bool,
}

impl Clip {
    fn new(data: Vec<f32>, stereo: bool, frames: usize) -> Clip {
        let locked = crate::rt::lock_pages(&data);
        Clip { data, stereo, frames, locked }
    }
}

impl Drop for Clip {
    fn drop(&mut self) {
        if self.locked {
            crate::rt::unlock_pages(&self.data);
        }
    }
}

impl Clip {
    pub fn from_decoded(audio: &DecodedAudio, sample_rate: f32) -> Clip {
        let chans: Vec<Vec<f32>> = audio
            .channels
            .iter()
            .take(2)
            .map(|c| crate::resample::resample(c, audio.sample_rate as f64, sample_rate as f64))
            .collect();
        let frames = chans[0].len();
        if chans.len() == 1 {
            return Clip::new(chans.into_iter().next().unwrap(), false, frames);
        }
        let mut data = Vec::with_capacity(frames * 2);
        for i in 0..frames {
            data.push(chans[0][i]);
            data.push(chans[1][i]);
        }
        Clip::new(data, true, frames)
    }

    pub fn frames(&self) -> usize {
        self.frames
    }
}

pub(crate) struct PlayerState {
    pub clip: Option<Box<Clip>>,
    pub pos: usize,
    pub playing: bool,
    pub looping: bool,
    pub mode: PlayerMode,
    pub gain: Ramp,
}

impl PlayerState {
    pub fn new(sample_rate: f32) -> Self {
        PlayerState { clip: None, pos: 0, playing: false, looping: true, mode: PlayerMode::ChainInput, gain: Ramp::new(1.0, (sample_rate * 0.01) as u32) }
    }

    pub fn active(&self, mode: PlayerMode) -> bool {
        self.playing && self.mode == mode && self.clip.is_some()
    }

    pub fn set_gain_db(&mut self, db: f32) {
        self.gain.set(db_to_gain(db));
    }

    /// Writes the next frames (mono sum into `l`, or both channels when `r` is given) and advances.
    pub fn render(&mut self, l: &mut [f32], mut r: Option<&mut [f32]>, add: bool) {
        let Some(clip) = self.clip.as_ref() else { return };
        for i in 0..l.len() {
            if self.pos >= clip.frames {
                if self.looping && clip.frames > 0 {
                    self.pos = 0;
                } else {
                    self.playing = false;
                    if !add {
                        l[i..].fill(0.0);
                        if let Some(r) = r.as_deref_mut() {
                            r[i..].fill(0.0);
                        }
                    }
                    return;
                }
            }
            let g = self.gain.next();
            let (a, b) = if clip.stereo {
                (clip.data[self.pos * 2], clip.data[self.pos * 2 + 1])
            } else {
                let v = clip.data[self.pos];
                (v, v)
            };
            self.pos += 1;
            match r.as_deref_mut() {
                Some(r) => {
                    if add {
                        l[i] += a * g;
                        r[i] += b * g;
                    } else {
                        l[i] = a * g;
                        r[i] = b * g;
                    }
                }
                None => {
                    let v = if clip.stereo { 0.5 * (a + b) } else { a } * g;
                    if add {
                        l[i] += v;
                    } else {
                        l[i] = v;
                    }
                }
            }
        }
    }
}
