use super::{apply_defaults, channels, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::lfo::wave_at;
use crate::dsp::{Lfo, Smooth, Wave};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

pub const SHAPES: [&str; 2] = ["triangle", "sine"];

const PARAMS: [ParamInfo; 5] = [
    log("rate_hz", "Rate", "Hz", 0.05, 30.0, 4.0),
    lin("depth", "Depth (gain swing)", "", 0.0, 1.0, 0.3),
    lin("wave_mix", "Smooth to square", "", 0.0, 1.0, 0.0),
    choice("shape", "Smooth wave", &SHAPES, 0.0),
    lin("level", "Level", "x", 0.0, 4.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "tremolo", category: "mod", label: "Tremolo (VCA, triangle/sine blended with a soft square)", stereo: false, params: &PARAMS };

pub struct Tremolo {
    lfo: Lfo,
    depth: Smooth,
    mix: Smooth,
    level: Smooth,
    shape: Wave,
}

impl Tremolo {
    pub fn new() -> Self {
        let mut t = Self { lfo: Lfo::new(4.0), depth: Smooth::new(0.3, 0.012), mix: Smooth::new(0.0, 0.012), level: Smooth::new(1.0, 0.012), shape: Wave::Triangle };
        apply_defaults(&mut t, &INFO);
        t
    }
}

impl Default for Tremolo {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Tremolo {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.lfo.prepare(sr);
        self.depth.prepare(sr);
        self.mix.prepare(sr);
        self.level.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.lfo.freq.set(v),
            1 => self.depth.set(v),
            2 => self.mix.set(v),
            3 => self.shape = if v >= 0.5 { Wave::Sine } else { Wave::Triangle },
            _ => self.level.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let ph = self.lfo.step();
            let smooth = wave_at(self.shape, ph);
            let sq = wave_at(Wave::SoftSquare, ph);
            let d = self.depth.next() as f64;
            let w = self.mix.next() as f64;
            let g = ((1.0 - d) + d * (1.0 - w) * smooth + d * w * 0.85 * sq) * self.level.next() as f64;
            for b in bufs.iter_mut().take(nch) {
                b[i] = (b[i] as f64 * g) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.lfo.reset();
        self.depth.snap();
        self.mix.snap();
        self.level.snap();
    }
}

