use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Kind, Smooth};
use crate::registry::{lin, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 5] = [
    lin("bass_db", "Bass (110 Hz shelf)", "dB", -15.0, 15.0, 0.0),
    lin("mid_db", "Middle (750 Hz)", "dB", -15.0, 15.0, 0.0),
    lin("treble_db", "Treble (2.8 kHz shelf)", "dB", -15.0, 15.0, 0.0),
    lin("presence_db", "Presence (6.5 kHz shelf)", "dB", -15.0, 15.0, 0.0),
    lin("level", "Master", "x", 0.0, 16.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "amp-eq", category: "amp", label: "Amp-block tone stack after a NAM model (the web namBlock EQ)", stereo: false, params: &PARAMS };

pub struct AmpEq {
    f: [Biquad; 4],
    level: Smooth,
    width: Width,
}

impl AmpEq {
    pub fn new() -> Self {
        let mut a = Self {
            f: [Biquad::new(Kind::Lowshelf, 110.0, 0.7, 0.0), Biquad::new(Kind::Peaking, 750.0, 0.6, 0.0), Biquad::new(Kind::Highshelf, 2800.0, 0.7, 0.0), Biquad::new(Kind::Highshelf, 6500.0, 0.7, 0.0)],
            level: Smooth::new(1.0, 0.012),
            width: Width::default(),
        };
        apply_defaults(&mut a, &INFO);
        a
    }
}

impl Default for AmpEq {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for AmpEq {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        for f in &mut self.f {
            f.prepare(sr);
        }
        self.level.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        if i < 4 {
            self.f[i].gain.set(v);
        } else {
            self.level.set(v);
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            for f in &mut self.f {
                f.sync();
            }
        }
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            for f in &mut self.f {
                f.update();
            }
            let l = self.level.next() as f64;
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let mut x = b[i] as f64;
                for f in &mut self.f {
                    x = f.tick(ch, x);
                }
                b[i] = (x * l) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        for f in &mut self.f {
            f.reset();
        }
        self.level.snap();
    }
}
