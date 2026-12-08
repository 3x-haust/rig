pub mod amp;
pub mod around;
pub mod chorus;
pub mod clip;
pub mod compressor;
pub mod delay;
pub mod drive;
pub mod eq;
pub mod gate;
pub mod octave;
pub mod phaser;
pub mod rat;
pub mod reverb;
pub mod freeze;
pub mod lofi;
pub mod ringmod;
pub mod synth;
pub mod tremolo;
pub mod volume;
pub mod wah;

use crate::block::{Block, Buffers};
use crate::registry::FamilyInfo;

pub(crate) fn apply_defaults(b: &mut dyn Block, info: &FamilyInfo) {
    for (i, p) in info.params.iter().enumerate() {
        b.set_param(i, p.default);
    }
}

/// Tracks mono/stereo input so per-channel state can be copied from left to right when stereo starts.
#[derive(Clone, Copy, Default)]
pub(crate) struct Width {
    stereo: bool,
}

impl Width {
    pub fn enter(&mut self, stereo: bool) -> bool {
        let start = stereo && !self.stereo;
        self.stereo = stereo;
        start
    }
}

pub(crate) fn channels<'a>(io: &'a mut Buffers) -> ([&'a mut [f32]; 2], usize, usize) {
    let n = io.l.len().min(io.r.len());
    let nch = if io.stereo { 2 } else { 1 };
    ([&mut io.l[..n], &mut io.r[..n]], n, nch)
}

pub(crate) fn mono_out(io: &mut Buffers) -> bool {
    if !io.stereo {
        let n = io.l.len().min(io.r.len());
        io.r[..n].copy_from_slice(&io.l[..n]);
    }
    io.stereo
}

#[inline]
pub(crate) fn finite(v: f32, lo: f32, hi: f32, def: f32) -> f32 {
    if v.is_finite() {
        v.clamp(lo, hi)
    } else {
        def
    }
}

pub(crate) fn clamp_param(info: &FamilyInfo, i: usize, v: f32) -> Option<f32> {
    let p = info.params.get(i)?;
    Some(finite(v, p.min, p.max, p.default))
}
