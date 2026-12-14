//! Engine-provided blocks (models, impulse responses, utilities) and the DSP block factory.

pub mod ir;
mod mic;
pub mod model;
pub mod pedal;

use std::sync::Arc;

use rig_dsp::{Block, Buffers};
use serde::Serialize;

use crate::dsp::{db_to_gain, Ramp};

/// Creates circuit blocks by family id. Swap in `rig_dsp::create` once it exists.
pub type DspFactory = Arc<dyn Fn(&str) -> Option<Box<dyn Block>> + Send + Sync>;

pub fn default_factory() -> DspFactory {
    Arc::new(builtin)
}

/// Utility blocks the engine always has: `gain` (param 0: dB).
pub fn builtin(family: &str) -> Option<Box<dyn Block>> {
    match family {
        "reference-eq" | "reference-bass-eq" => Some(Box::new(crate::tone::ReferenceEq::new(family == "reference-bass-eq"))),
        "gain" => Some(Box::new(GainBlock::default())),
        _ => None,
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ParamDesc {
    pub name: &'static str,
    pub unit: &'static str,
    pub min: f32,
    pub max: f32,
    pub default: f32,
}

pub const GAIN_PARAMS: &[ParamDesc] = &[ParamDesc { name: "Gain", unit: "dB", min: -60.0, max: 24.0, default: 0.0 }];

pub struct GainBlock {
    gain: Ramp,
}

impl Default for GainBlock {
    fn default() -> Self {
        GainBlock { gain: Ramp::new(1.0, 480) }
    }
}

impl Block for GainBlock {
    fn prepare(&mut self, sample_rate: f32, _max_frames: usize) {
        let v = self.gain.target();
        self.gain = Ramp::new(v, (sample_rate * 0.01) as u32);
    }

    fn set_param(&mut self, index: usize, value: f32) {
        if index == 0 && value.is_finite() {
            self.gain.set(db_to_gain(value.clamp(-120.0, 48.0)));
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let n = io.l.len();
        if io.stereo {
            for i in 0..n {
                let g = self.gain.next();
                io.l[i] *= g;
                io.r[i] *= g;
            }
        } else {
            self.gain.apply(io.l);
        }
        io.stereo
    }

    fn reset(&mut self) {}
}
