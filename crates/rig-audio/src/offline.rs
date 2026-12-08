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
