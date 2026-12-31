//! Deterministic offline rendering through a chain (tests, comparisons, re-amping files).

use std::path::Path;

use crate::blocks::DspFactory;
use crate::rack::{ChainReport, Rack};
use crate::rt::{no_alloc, DenormalScope};
use crate::spec::ChainSpec;

#[derive(Debug, Clone, Copy)]
pub struct RenderOptions {
    pub sample_rate: f32,
    /// Frames per process call, like a device buffer.
    pub block: usize,
    /// Silence appended after the input so tails ring out.
    pub tail_seconds: f32,
    /// Run the master limiter, as the live engine does.
    pub limit: bool,
}

impl Default for RenderOptions {
    fn default() -> Self {
        RenderOptions { sample_rate: 48000.0, block: 64, tail_seconds: 0.0, limit: false }
    }
}

pub struct Rendered {
    pub left: Vec<f32>,
    pub right: Vec<f32>,
    pub report: ChainReport,
}

pub fn render(spec: &ChainSpec, input: &[f32], opts: RenderOptions, factory: DspFactory) -> Result<Rendered, String> {
    let (mut rack, mut graph) = Rack::new(opts.sample_rate, opts.block, factory);
    graph.set_limiter(opts.limit);
    let report = rack.set_chain(spec).map_err(|e| e.to_string())?;
    let errors = report.errors();
    if !errors.is_empty() {
        return Err(errors.join("; "));
    }
    let total = input.len() + (opts.tail_seconds * opts.sample_rate) as usize;
    let mut left = vec![0.0f32; total];
    let mut right = vec![0.0f32; total];
    let mut buf = vec![0.0f32; opts.block];
    let _fp = DenormalScope::new();
    let mut off = 0;
    while off < total {
        let n = opts.block.min(total - off);
        buf[..n].fill(0.0);
        if off < input.len() {
            let k = n.min(input.len() - off);
            buf[..k].copy_from_slice(&input[off..off + k]);
        }
        let (l, r) = (&mut left[off..off + n], &mut right[off..off + n]);
        no_alloc(|| graph.process(&buf[..n], l, r));
        off += n;
    }
    drop(graph);
    Ok(Rendered { left, right, report })
}

/// Plays notes, given as (seconds, event) in order, through a chain that starts with keyboard layers.
pub fn render_keys(spec: &ChainSpec, score: &[(f32, rig_keys::Event)], seconds: f32, opts: RenderOptions, factory: DspFactory) -> Result<Rendered, String> {
    let (mut rack, mut graph) = Rack::new(opts.sample_rate, opts.block, factory);
    graph.set_limiter(opts.limit);
    let report = rack.set_chain(spec).map_err(|e| e.to_string())?;
    if let Some(e) = report.errors().first() {
        return Err(e.clone());
    }
    let notes = crate::keys::KeysInput::default();
    notes.connect(rack.note_tx.take());
    let total = (seconds * opts.sample_rate) as usize;
    let (mut left, mut right) = (vec![0.0f32; total], vec![0.0f32; total]);
    let quiet = vec![0.0f32; opts.block];
    let _fp = DenormalScope::new();
    let mut score = score.iter().peekable();
    for (l, r) in left.chunks_mut(opts.block).zip(right.chunks_mut(opts.block)).enumerate().map(|(i, x)| {
        while let Some((_, e)) = score.next_if(|(at, _)| at * opts.sample_rate <= (i * opts.block) as f32) {
            notes.send(*e);
        }
        x
    }) {
        no_alloc(|| graph.process(&quiet[..l.len()], l, r));
    }
    drop(graph);
    Ok(Rendered { left, right, report })
}

/// Reads an audio file as mono: one channel (0-based) or the average of all.
pub fn read_mono(path: &Path, channel: Option<usize>) -> Result<(Vec<f32>, u32), String> {
    let a = crate::player::decode_file(path)?;
    let mono = match channel {
        Some(c) => a.channels.get(c).cloned().ok_or_else(|| format!("{}: no channel {}", path.display(), c + 1))?,
        None => {
            let n = a.frames();
            let k = a.channels.len() as f32;
            (0..n).map(|i| a.channels.iter().map(|c| c[i]).sum::<f32>() / k).collect()
        }
    };
    Ok((mono, a.sample_rate))
}

/// Writes 32-bit float WAV (stereo when `right` is given).
pub fn write_wav(path: &Path, sample_rate: u32, left: &[f32], right: Option<&[f32]>) -> Result<(), String> {
    let spec = hound::WavSpec {
        channels: if right.is_some() { 2 } else { 1 },
        sample_rate,
        bits_per_sample: 32,
        sample_format: hound::SampleFormat::Float,
    };
    let mut w = hound::WavWriter::create(path, spec).map_err(|e| format!("{}: {e}", path.display()))?;
    for i in 0..left.len() {
        w.write_sample(left[i]).map_err(|e| e.to_string())?;
        if let Some(r) = right {
            w.write_sample(r[i]).map_err(|e| e.to_string())?;
        }
    }
    w.finalize().map_err(|e| e.to_string())
}

/// Repeatable plucked notes and chords for offline reamping and reference comparison.
pub fn plucked_di(n: usize, sr: f32, bass: bool) -> Vec<f32> {
    let notes: [&[f32]; 6] = [&[82.41], &[110.0], &[82.41, 123.47, 164.81], &[146.83], &[110.0, 164.81, 220.0, 277.18], &[196.0]];
    let mut y = vec![0.0f32; n];
    let mut s: u32 = 0x2545_f491;
    let step = ((sr * 0.6) as usize).max(1);
    for (k, t0) in (0..n).step_by(step).enumerate() {
        for &f in notes[k % notes.len()] {
            let hz = if bass { 0.5 * f } else { f };
            let period = ((sr / hz).round() as usize).max(2);
            let mut buf: Vec<f32> = (0..period)
                .map(|_| {
                    s ^= s << 13;
                    s ^= s >> 17;
                    s ^= s << 5;
                    s as f32 / u32::MAX as f32 * 2.0 - 1.0
                })
                .collect();
            let mut idx = 0;
            for v in y.iter_mut().take(n.min(t0 + 3 * sr as usize)).skip(t0) {
                let next = (idx + 1) % period;
                let out = buf[idx];
                buf[idx] = 0.996 * 0.5 * (buf[idx] + buf[next]);
                *v += 0.3 * out;
                idx = next;
            }
        }
    }
    let peak = y.iter().fold(0.0f32, |m, v| m.max(v.abs())).max(1e-9);
    y.iter().map(|v| v * 0.5 / peak).collect()
}
