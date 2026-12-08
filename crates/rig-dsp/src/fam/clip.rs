use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::clip::SHAPES;
use crate::dsp::{Clip, Shape, Smooth};
use crate::registry::{choice, log, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 2] = [log("pre", "Input gain (1/24 = unity at the knee)", "x", 0.0, 2000.0, 1.0 / 24.0), choice("shape", "Shape", &SHAPES, 0.0)];

pub const INFO: FamilyInfo = FamilyInfo { id: "clip", category: "drive", label: "rig-clip worklet (table clipper, first-order ADAA)", stereo: false, params: &PARAMS };

pub struct ClipBlock {
    clip: Clip,
    pre: Smooth,
    width: Width,
}

impl ClipBlock {
    pub fn new() -> Self {
        let mut c = Self { clip: Clip::new(Shape::Soft), pre: Smooth::new(1.0, 0.012), width: Width::default() };
        apply_defaults(&mut c, &INFO);
        c
    }
}

impl Default for ClipBlock {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for ClipBlock {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.pre.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        if i == 0 {
            self.pre.set(v);
        } else {
            self.clip.set_shape(Shape::from_index(v));
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.clip.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let g = self.pre.next() as f64;
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                b[i] = self.clip.tick(ch, g * b[i] as f64) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.clip.reset();
        self.pre.snap();
    }
}
