use super::{apply_defaults, channels, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::Smooth;
use crate::registry::{lin, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 1] = [lin("gain", "Gain", "x", 0.0, 16.0, 1.0)];

pub const INFO: FamilyInfo = FamilyInfo { id: "volume", category: "utility", label: "Volume", stereo: false, params: &PARAMS };

pub const THRU_INFO: FamilyInfo = FamilyInfo { id: "thru", category: "utility", label: "Pass-through", stereo: false, params: &[] };

pub struct Volume {
    g: Smooth,
}

impl Volume {
    pub fn new() -> Self {
        let mut v = Self { g: Smooth::new(1.0, 0.012) };
        apply_defaults(&mut v, &INFO);
        v
    }
}

impl Default for Volume {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Volume {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.g.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        if let Some(v) = clamp_param(&INFO, i, v) {
            self.g.set(v);
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let g = self.g.next();
            for b in bufs.iter_mut().take(nch) {
                b[i] *= g;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.g.snap();
    }
}

pub struct Thru;

impl Block for Thru {
    fn prepare(&mut self, _sr: f32, _max_frames: usize) {}

    fn set_param(&mut self, _i: usize, _v: f32) {}

    fn process(&mut self, io: &mut Buffers) -> bool {
        mono_out(io)
    }

    fn reset(&mut self) {}
}
