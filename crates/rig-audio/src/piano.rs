//! Loads the piano samples (scripts/build-piano-pack.py) and keeps them for as long as the app runs.

use std::io::Cursor;
use std::path::Path;
use std::sync::{Arc, Mutex};

use rig_keys::{SampleSet, Zone};
use serde::Deserialize;
use symphonia::core::audio::SampleBuffer;
use symphonia::core::codecs::DecoderOptions;
use symphonia::core::formats::FormatOptions;
use symphonia::core::io::MediaSourceStream;
use symphonia::core::meta::MetadataOptions;
use symphonia::core::probe::Hint;

const MAGIC: &[u8] = b"RIGKEYS1";
const RATE: u32 = 48000;

static SET: Mutex<Option<Arc<SampleSet>>> = Mutex::new(None);

#[derive(Deserialize)]
struct Header {
    samples: Vec<Sample>,
}

#[derive(Deserialize)]
struct Sample {
    note: u8,
    velocity: u8,
    cents: f32,
    offset: usize,
    bytes: usize,
}

pub fn current() -> Option<Arc<SampleSet>> {
    SET.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// Decodes the pack once; later calls return the same samples. Takes a second or so the first time.
pub fn load(path: &Path) -> Result<Arc<SampleSet>, String> {
    let mut set = SET.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(s) = set.as_ref() {
        return Ok(s.clone());
    }
    let s = Arc::new(read(path)?);
    for z in s.zones() {
        // Same as the clip player: a page that comes back from swap on the audio thread is a dropout.
        crate::rt::lock_pages(&z.frames);
    }
    *set = Some(s.clone());
    Ok(s)
}

fn read(path: &Path) -> Result<SampleSet, String> {
    let data = std::fs::read(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let bad = || format!("{}: not a sample pack", path.display());
    let size = data.get(8..12).filter(|_| data.starts_with(MAGIC)).ok_or_else(bad)?;
    let body = 12 + u32::from_le_bytes(size.try_into().unwrap()) as usize;
    let head: Header = serde_json::from_slice(data.get(12..body).ok_or_else(bad)?).map_err(|e| e.to_string())?;
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get()).clamp(1, 8);
    let (data, samples) = (&data, &head.samples);
    let zones = std::thread::scope(|s| {
        let work: Vec<_> = (0..threads)
            .map(|t| {
                s.spawn(move || {
                    samples.iter().skip(t).step_by(threads).map(|x| zone(x, data.get(body + x.offset..body + x.offset + x.bytes).unwrap_or(&[]))).collect::<Result<Vec<_>, _>>()
                })
            })
            .collect();
        work.into_iter().map(|w| w.join().unwrap_or_else(|_| Err("decoding failed".into()))).collect::<Result<Vec<_>, String>>()
    })?;
    SampleSet::new(RATE as f32, zones.into_iter().flatten().collect())
}

fn zone(s: &Sample, bytes: &[u8]) -> Result<Zone, String> {
    let pcm = decode(bytes).map_err(|e| format!("piano sample {} at {}: {e}", s.note, s.velocity))?;
    let peak = pcm.iter().flatten().fold(0.0f32, |m, x| m.max(x.abs()));
    if peak <= 0.0 {
        return Err(format!("piano sample {} at {} is silent", s.note, s.velocity));
    }
    // Start right at the hammer: the encoder's padding and the recording's lead-in would be felt as latency.
    let onset = pcm.iter().position(|f| f[0].abs().max(f[1].abs()) > peak * 0.02).unwrap_or(0);
    let start = onset.saturating_sub(96);
    let pcm = &pcm[start..];
    let strike = &pcm[..pcm.len().min(RATE as usize / 4)];
    let power = strike.iter().map(|f| (f[0] * f[0] + f[1] * f[1]) as f64 * 0.5).sum::<f64>() / strike.len() as f64;
    let frames = pcm
        .iter()
        .enumerate()
        .map(|(i, f)| {
            let g = (i as f32 / 64.0).min(1.0) / peak * 32767.0;
            [(f[0] * g) as i16, (f[1] * g) as i16]
        })
        .collect();
    Ok(Zone { note: s.note, velocity: s.velocity, cents: s.cents, frames, peak, level_db: 10.0 * power.max(1e-12).log10() as f32 })
}

fn decode(bytes: &[u8]) -> Result<Vec<[f32; 2]>, String> {
    let mss = MediaSourceStream::new(Box::new(Cursor::new(bytes.to_vec())), Default::default());
    let mut hint = Hint::new();
    hint.with_extension("aac");
    let probed = symphonia::default::get_probe()
        .format(&hint, mss, &FormatOptions::default(), &MetadataOptions::default())
        .map_err(|e| e.to_string())?;
    let mut format = probed.format;
    let track = format.default_track().ok_or("no track")?;
    let mut decoder = symphonia::default::get_codecs().make(&track.codec_params, &DecoderOptions::default()).map_err(|e| e.to_string())?;
    let mut out = Vec::new();
    while let Ok(packet) = format.next_packet() {
        let Ok(decoded) = decoder.decode(&packet) else { continue };
        let spec = *decoded.spec();
        if spec.rate != RATE || spec.channels.count() != 2 {
            return Err("unexpected format".into());
        }
        let mut buf = SampleBuffer::<f32>::new(decoded.capacity() as u64, spec);
        buf.copy_interleaved_ref(decoded);
        out.extend(buf.samples().chunks_exact(2).map(|f| [f[0], f[1]]));
    }
    Ok(out)
}
