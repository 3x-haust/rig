//! Small real-time building blocks shared by the instruments.

use std::sync::OnceLock;

const TABLE: usize = 4096;

/// Sine by table lookup. Take the handle off the audio thread; the first call builds the table.
#[derive(Clone, Copy)]
pub struct Sine(&'static [f32]);

impl Sine {
    pub fn new() -> Sine {
        static T: OnceLock<Vec<f32>> = OnceLock::new();
        Sine(T.get_or_init(|| (0..=TABLE).map(|i| (i as f64 / TABLE as f64 * std::f64::consts::TAU).sin() as f32).collect()))
    }

    /// `phase` in turns, any value.
    #[inline]
    pub fn at(&self, phase: f32) -> f32 {
        let x = (phase - phase.floor()) * TABLE as f32;
        let i = (x as usize).min(TABLE - 1);
        let f = x - i as f32;
        self.0[i] + (self.0[i + 1] - self.0[i]) * f
    }
}

impl Default for Sine {
    fn default() -> Self {
        Self::new()
    }
}

/// One-pole glide towards a target.
#[derive(Clone, Copy)]
pub struct Glide {
    pub value: f32,
    pub target: f32,
    k: f32,
}

impl Glide {
    pub fn new(value: f32, seconds: f32, sr: f32) -> Glide {
        Glide { value, target: value, k: coeff(seconds, sr) }
    }

    pub fn set(&mut self, v: f32) {
        self.target = v;
    }

    pub fn time(&mut self, seconds: f32, sr: f32) {
        self.k = coeff(seconds, sr);
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        self.value += (self.target - self.value) * self.k;
        self.value
    }
}

/// Per-sample step of a one-pole that covers 63% of the way in `seconds`.
pub fn coeff(seconds: f32, sr: f32) -> f32 {
    1.0 - (-1.0 / (seconds.max(1e-5) * sr)).exp()
}

/// Per-sample factor of a decay that falls 60 dB in `seconds`.
pub fn t60(seconds: f32, sr: f32) -> f32 {
    (-6.907_755 / (seconds.max(1e-4) * sr)).exp()
}

pub fn note_hz(note: f32) -> f32 {
    440.0 * 2f32.powf((note - 69.0) / 12.0)
}

pub fn db(x: f32) -> f32 {
    10f32.powf(x / 20.0)
}

/// Linear map through (x, y) points sorted by x.
pub fn curve(points: &[(f32, f32)], x: f32) -> f32 {
    if x <= points[0].0 {
        return points[0].1;
    }
    for w in points.windows(2) {
        if x <= w[1].0 {
            return w[0].1 + (w[1].1 - w[0].1) * (x - w[0].0) / (w[1].0 - w[0].0);
        }
    }
    points[points.len() - 1].1
}

/// One-pole low-pass, used as a crossover for tilt EQs.
#[derive(Clone, Copy, Default)]
pub struct Lp {
    z: f32,
    k: f32,
}

impl Lp {
    pub fn new(hz: f32, sr: f32) -> Lp {
        Lp { z: 0.0, k: 1.0 - (-std::f32::consts::TAU * hz / sr).exp() }
    }

    #[inline]
    pub fn tick(&mut self, x: f32) -> f32 {
        self.z += (x - self.z) * self.k;
        self.z
    }
}

/// Brightness control: 5 is flat, 0 darkens and 10 opens the top.
pub struct Tilt {
    lp: [Lp; 2],
    high: Glide,
    low: Glide,
}

impl Tilt {
    pub fn new(hz: f32, sr: f32) -> Tilt {
        Tilt { lp: [Lp::new(hz, sr); 2], high: Glide::new(1.0, 0.02, sr), low: Glide::new(1.0, 0.02, sr) }
    }

    pub fn set(&mut self, v: f32) {
        let x = (v - 5.0) / 5.0;
        self.high.set(db(if x < 0.0 { x * 22.0 } else { x * 8.0 }));
        self.low.set(db(if x < 0.0 { 0.0 } else { x * -2.0 }));
    }

    #[inline]
    pub fn tick(&mut self, l: f32, r: f32) -> (f32, f32) {
        let (h, g) = (self.high.next(), self.low.next());
        let (a, b) = (self.lp[0].tick(l), self.lp[1].tick(r));
        (a * g + (l - a) * h, b * g + (r - b) * h)
    }
}

/// Modulated delay line with linear interpolation.
pub struct Line {
    buf: Vec<f32>,
    at: usize,
}

impl Line {
    pub fn new(samples: usize) -> Line {
        Line { buf: vec![0.0; samples.next_power_of_two()], at: 0 }
    }

    #[inline]
    pub fn write(&mut self, x: f32) {
        self.at = (self.at + 1) & (self.buf.len() - 1);
        self.buf[self.at] = x;
    }

    /// Reads `d` samples back from the newest one.
    #[inline]
    pub fn read(&self, d: f32) -> f32 {
        let m = self.buf.len() - 1;
        let d = d.clamp(0.0, (m - 1) as f32);
        let i = d as usize;
        let f = d - i as f32;
        let a = self.buf[(self.at + self.buf.len() - i) & m];
        let b = self.buf[(self.at + self.buf.len() - i - 1) & m];
        a + (b - a) * f
    }
}

/// Deterministic white noise.
pub struct Noise(u32);

impl Noise {
    pub fn new(seed: u32) -> Noise {
        Noise(seed | 1)
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 17;
        self.0 ^= self.0 << 5;
        self.0 as i32 as f32 * (1.0 / 2_147_483_648.0)
    }
}
