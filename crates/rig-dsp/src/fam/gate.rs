use super::{apply_defaults, channels, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::Gate;
use crate::registry::{lin, log, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 2] = [lin("threshold", "Threshold", "dB", -100.0, 0.0, -60.0), log("release", "Release", "s", 0.005, 2.0, 0.08)];

pub const INFO: FamilyInfo = FamilyInfo { id: "noise-gate", category: "dynamics", label: "Noise gate (hysteresis, 40 ms hold)", stereo: false, params: &PARAMS };

pub const GATE_INFO: FamilyInfo = FamilyInfo { id: "gate", category: "dynamics", label: "rig-gate worklet", stereo: false, params: &PARAMS };

pub struct NoiseGate {
    gate: Gate,
    thr: f32,
    rel: f32,
    info: &'static FamilyInfo,
}

impl NoiseGate {
    pub fn new() -> Self {
        Self::with(&INFO)
    }

    pub fn raw() -> Self {
        Self::with(&GATE_INFO)
    }

    fn with(info: &'static FamilyInfo) -> Self {
        let mut g = Self { gate: Gate::default(), thr: -60.0, rel: 0.08, info };
        apply_defaults(&mut g, info);
        g
    }
}

impl Default for NoiseGate {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for NoiseGate {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.gate.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(self.info, i, v) else { return };
        if i == 0 {
            self.thr = v;
        } else {
            self.rel = v;
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let thr = 10f64.powf(self.thr as f64 / 20.0);
        let g_r = self.gate.release_coef(self.rel);
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let mut x = 0.0f64;
            for b in bufs.iter().take(nch) {
                x = x.max((b[i] as f64).abs());
            }
            let g = self.gate.gain(x, thr, g_r);
            for b in bufs.iter_mut().take(nch) {
                b[i] = (b[i] as f64 * g) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.gate.reset();
    }
}
