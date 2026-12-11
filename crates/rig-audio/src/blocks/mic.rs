//! Continuous coloration relative to the IR's recorded microphone position.
//! Split the wet signal into three bands; interpolate gains without rebuilding the IR.
use crate::dsp::{db_to_gain, Ramp};

pub(super) struct MicPlacement {
    position: [f32; 3],
    gains: [Ramp; 3],
    splits: [f32; 2],
    memory: [[f32; 2]; 2],
}

impl MicPlacement {
    pub fn new(rate: f32) -> Self {
        let coefficient = |hz: f32| 1. - (-std::f32::consts::TAU * hz / rate).exp();
        Self {
            position: [0., 2., 0.],
            gains: [Ramp::new(1., (rate * 0.02) as u32); 3],
            splits: [coefficient(210.), coefficient(2200.)],
            memory: [[0.; 2]; 2],
        }
    }

    pub fn prepare(&mut self, rate: f32) {
        let previous = self.position;
        *self = Self::new(rate);
        for (i, value) in previous.into_iter().enumerate() {
            self.set(i, value);
        }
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

    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], stereo: bool) {
        if self.gains.iter().all(|g| g.target() == 1. && !g.moving()) {
            self.reset();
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
    }
}
