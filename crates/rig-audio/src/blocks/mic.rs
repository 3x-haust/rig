//! Continuous coloration relative to the IR's recorded microphone position.
//! Split the wet signal into three bands; interpolate gains without rebuilding the IR.
//! A microphone model then reshapes the response relative to a Shure SM57, the mic most cabinet IRs use.
use crate::dsp::{db_to_gain, Biquad, Ramp};

/// (low shelf Hz, dB), (peak Hz, Q, dB), (high shelf Hz, dB) relative to an SM57 on the same spot.
/// Approximate broad tonal differences, not measurements.
pub const MIC_MODELS: &[(&str, (f32, f32), (f32, f32, f32), (f32, f32))] = &[
    ("Shure SM57", (150.0, 0.0), (4000.0, 1.0, 0.0), (9000.0, 0.0)),
    ("Sennheiser MD 421", (130.0, 2.0), (3500.0, 1.0, -1.5), (8000.0, 1.0)),
    ("Sennheiser e906", (160.0, -1.0), (4200.0, 1.2, 1.5), (9000.0, -1.0)),
    ("Royer R-121", (150.0, 2.5), (4500.0, 0.8, -3.0), (6000.0, -6.0)),
    ("Beyerdynamic M 160", (150.0, 1.0), (3000.0, 1.0, -1.0), (7000.0, -4.5)),
    ("Neumann U 87", (100.0, 1.0), (5000.0, 0.9, -2.0), (10000.0, 3.0)),
    ("AKG C414", (120.0, 0.5), (5000.0, 0.9, -1.5), (11000.0, 2.5)),
    ("Shure SM7B", (200.0, 1.5), (5000.0, 0.9, -2.5), (7000.0, -3.0)),
    ("Audix i5", (150.0, -1.0), (4500.0, 1.5, 1.0), (10000.0, 0.0)),
];

pub(super) struct MicPlacement {
    rate: f32,
    position: [f32; 3],
    model: usize,
    gains: [Ramp; 3],
    splits: [f32; 2],
    memory: [[f32; 2]; 2],
    eq: [[Biquad; 3]; 2],
}

impl MicPlacement {
    pub fn new(rate: f32) -> Self {
        let coefficient = |hz: f32| 1. - (-std::f32::consts::TAU * hz / rate).exp();
        Self {
            rate,
            position: [0., 2., 0.],
            model: 0,
            gains: [Ramp::new(1., (rate * 0.02) as u32); 3],
            splits: [coefficient(210.), coefficient(2200.)],
            memory: [[0.; 2]; 2],
            eq: [[Biquad::identity(); 3]; 2],
        }
    }

    pub fn prepare(&mut self, rate: f32) {
        let previous = self.position;
        let model = self.model;
        *self = Self::new(rate);
        for (i, value) in previous.into_iter().enumerate() {
            self.set(i, value);
        }
        self.set_model(model as f32);
        for g in &mut self.gains {
            g.jump(g.target());
        }
    }

    pub fn set(&mut self, index: usize, value: f32) {
        self.position[index] = value;
        let [edge, cm, angle] = self.position;
        let distance = (cm / 2.).ln() / 15_f32.ln();
        let off_axis = 1. - angle.to_radians().cos();
        // Relative near-field level, proximity effect and speaker/mic directivity.
        let level = -5. * distance;
        self.gains[0].set(db_to_gain(level - 5.5 * distance));
        self.gains[1].set(db_to_gain(level));
        self.gains[2].set(db_to_gain(level - 11. * edge / 100. - 14. * off_axis));
    }

    pub fn set_model(&mut self, value: f32) {
        let model = (value.round().max(0.) as usize).min(MIC_MODELS.len() - 1);
        self.model = model;
        let (_, (lf, lg), (pf, pq, pg), (hf, hg)) = MIC_MODELS[model];
        for ch in &mut self.eq {
            ch[0].set_shelf(self.rate, lf, lg, false);
            ch[1].set_peak(self.rate, pf, pq, pg);
            ch[2].set_shelf(self.rate, hf.min(self.rate * 0.45), hg, true);
        }
    }

    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], stereo: bool) {
        if self.model != 0 {
            for (c, buf) in [&mut *left, &mut *right].into_iter().enumerate() {
                if c == 1 && !stereo {
                    break;
                }
                for f in &mut self.eq[c] {
                    f.run(buf);
                }
            }
        }
        if self.gains.iter().all(|g| g.target() == 1. && !g.moving()) {
            self.memory = [[0.; 2]; 2];
            return;
        }
        for i in 0..left.len() {
            let [lo, mid, hi] = self.gains.each_mut().map(|g| g.next());
            let mut filter = |x: f32, ch: usize| {
                let state = &mut self.memory[ch];
                state[0] += self.splits[0] * (x - state[0]);
                state[1] += self.splits[1] * (x - state[1]);
                hi * x + (mid - hi) * state[1] + (lo - mid) * state[0]
            };
            left[i] = filter(left[i], 0);
            if stereo {
                right[i] = filter(right[i], 1);
            }
        }
    }

    pub fn reset(&mut self) {
        self.memory = [[0.; 2]; 2];
        for f in self.eq.iter_mut().flatten() {
            f.reset();
        }
    }
}
