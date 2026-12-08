use super::delay::Delay;
use super::smooth::Smooth;
use std::f64::consts::PI;

pub const WINDOW: f64 = 0.06;
const MIN_DELAY: f64 = 0.001;

/// Two crossfaded delay taps swept by a sawtooth: the web version's pitch shifter, but the base delay
/// sits at the shortest value the sweep allows (1 ms) instead of a fixed 100 ms, and reads are cubic.
#[derive(Clone)]
pub struct Shifter {
    pub depth: Smooth,
    cur: f64,
    phase: f64,
    line: Delay,
    sr: f64,
}

impl Default for Shifter {
    fn default() -> Self {
        Self { depth: Smooth::new(0.0, 0.03), cur: 0.0, phase: 0.0, line: Delay::default(), sr: 48000.0 }
    }
}

pub fn depth_for(semis: f64) -> f64 {
    (1.0 - 2f64.powf(semis / 12.0)) * WINDOW
}

impl Shifter {
    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.depth.prepare(sr);
        self.line.prepare((sr as f64 * (WINDOW * 3.0 + 0.02)) as usize);
    }

    pub fn set_semis(&mut self, semis: f64) {
        self.depth.set(depth_for(semis.clamp(-36.0, 24.0)) as f32);
    }

    #[inline]
    pub fn begin(&mut self) {
        self.cur = self.depth.next() as f64;
    }

    #[inline]
    pub fn tick(&mut self, ch: usize, x: f64) -> f64 {
        let depth = self.cur;
        let base = (-depth).max(0.0) + MIN_DELAY;
        let mut y = 0.0;
        for off in [0.0, 0.5] {
            let mut p = self.phase + off;
            if p >= 1.0 {
                p -= 1.0;
            }
            let d = (base + depth * p) * self.sr;
            y += self.line.cubic(ch, d.max(2.0)) * (PI * p).sin();
        }
        self.line.write(ch, x);
        y
    }

    #[inline]
    pub fn advance(&mut self) {
        self.line.advance();
        self.phase += 1.0 / (WINDOW * self.sr);
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
    }

    pub fn reset(&mut self) {
        self.line.reset();
        self.phase = 0.0;
        self.depth.snap();
    }

    pub fn sync(&mut self) {
        self.line.sync();
    }
}
