//! File decoding (wav/flac/mp3/aac/ogg via symphonia) and the clip player state used on the audio thread.

use std::fs::File;
use std::path::Path;

use serde::{Deserialize, Serialize};
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::errors::Error as SymError;
use symphonia::core::formats::{FormatOptions, SeekMode, SeekTo};
use symphonia::core::units::Time;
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
    decode_window(path, 0, None)
}

pub(crate) fn decode_window(path: &Path, start_seconds: u32, seconds: Option<u32>) -> Result<DecodedAudio, String> {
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
        .find(|t| symphonia::default::get_codecs().get_codec(t.codec_params.codec).is_some())
        .ok_or_else(|| format!("{}: no audio track", path.display()))?;
    let track_id = track.id;
    let mut decoder = symphonia::default::get_codecs()
        .make(&track.codec_params, &DecoderOptions::default())
        .map_err(|e| format!("{}: {e}", path.display()))?;
    let mut rate = track.codec_params.sample_rate.unwrap_or(0);
    let mut channels: Vec<Vec<f32>> = Vec::new();
    let time_base = track.codec_params.time_base;
    let mut frames_read = 0u64;
    if start_seconds > 0 && rate != 0 {
        if let Some(tb) = time_base {
            let to = SeekTo::Time { time: Time::new(start_seconds.into(), 0.0), track_id: Some(track_id) };
            let seek = format.seek(SeekMode::Accurate, to).map_err(|_| "이 구간으로 이동할 수 없어요. 시작 시간을 확인해 주세요")?;
            let actual = tb.calc_time(seek.actual_ts);
            frames_read = actual.seconds * u64::from(rate) + (actual.frac * f64::from(rate)).round() as u64;
        }
    }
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
        if nch == 0 || rate == 0 { return Err("음원의 채널 또는 샘플레이트를 읽을 수 없어요".into()); }
        let start = u64::from(start_seconds) * u64::from(rate);
        let first = start.saturating_sub(frames_read).min(decoded.frames() as u64) as usize;
        frames_read += decoded.frames() as u64;
        if first == decoded.frames() {
            continue;
        }
        // Only the reference path is bounded; normal playback and IR decoding keep all channels.
        if seconds.is_some() && !(8000..=192000).contains(&rate) {
            return Err("지원하지 않는 음원 샘플레이트예요".into());
        }
        if channels.is_empty() {
            channels = vec![Vec::new(); if seconds.is_some() { nch.min(2) } else { nch }];
        }
        let limit = seconds.map_or(usize::MAX, |s| s as usize * rate as usize);
        let remaining = limit.saturating_sub(channels[0].len());
        let sb = buf.get_or_insert_with(|| SampleBuffer::new(decoded.capacity() as u64, spec));
        if sb.capacity() < decoded.capacity() * nch {
            *sb = SampleBuffer::new(decoded.capacity() as u64, spec);
        }
        sb.copy_interleaved_ref(decoded);
        for frame in sb.samples().chunks_exact(nch).skip(first).take(remaining) {
            for (ch, sample) in channels.iter_mut().zip(frame) {
                ch.push(*sample);
            }
        }
        if channels[0].len() >= limit {
            break;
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
    pub(crate) stems: Option<crate::stem_player::Stream>,
}

impl Clip {
    fn new(data: Vec<f32>, stereo: bool, frames: usize) -> Clip {
        let locked = crate::rt::lock_pages(&data);
        Clip { data, stereo, frames, locked, stems: None }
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
    pub(crate) fn from_stems(dir: &Path, start: f64, end: f64, rate: f32, levels: crate::stem_player::Levels) -> Result<Self, String> {
        let stems = crate::stem_player::Stream::open(dir, start, end, rate, levels)?;
        Ok(Clip { frames: stems.len(), data: Vec::new(), stereo: true, locked: false, stems: Some(stems) })
    }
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
        let Some(clip) = self.clip.as_mut() else { return };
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
            let (a, b) = if let Some(stems) = &mut clip.stems {
                let Some(pair) = stems.sample(self.pos) else {
                    if stems.failed() { self.playing = false; }
                    if !add { l[i..].fill(0.); if let Some(r) = r.as_deref_mut() { r[i..].fill(0.); } }
                    return;
                };
                pair
            } else if clip.stereo {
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
