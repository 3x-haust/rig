use super::smooth::Smooth;
use crate::util::flush;
use std::f64::consts::PI;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Kind {
    Lowpass,
    Highpass,
    Bandpass,
    Lowshelf,
    Highshelf,
    Peaking,
    Allpass,
    Notch,
}

impl Kind {
    pub fn from_index(i: f32) -> Kind {
        match i.round() as i32 {
            0 => Kind::Lowpass,
            1 => Kind::Highpass,
            2 => Kind::Bandpass,
            3 => Kind::Lowshelf,
            4 => Kind::Highshelf,
            5 => Kind::Peaking,
            6 => Kind::Allpass,
            _ => Kind::Notch,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Coefs {
    pub b0: f64,
    pub b1: f64,
    pub b2: f64,
    pub a1: f64,
    pub a2: f64,
}

impl Default for Coefs {
    fn default() -> Self {
        Self::IDENTITY
    }
}

impl Coefs {
    pub const IDENTITY: Coefs = Coefs { b0: 1.0, b1: 0.0, b2: 0.0, a1: 0.0, a2: 0.0 };

    fn norm(b0: f64, b1: f64, b2: f64, a0: f64, a1: f64, a2: f64) -> Coefs {
        let k = 1.0 / a0;
        Coefs { b0: b0 * k, b1: b1 * k, b2: b2 * k, a1: a1 * k, a2: a2 * k }
    }

    /// Coefficients exactly as the Web Audio `BiquadFilterNode` computes them (Chromium biquad.cc):
    /// Q of lowpass/highpass is a resonance in dB, shelves ignore Q (slope S = 1).
    pub fn web(kind: Kind, freq: f64, q: f64, gain_db: f64, sr: f64) -> Coefs {
        let nyq = sr * 0.5;
        let f = (freq / nyq).clamp(0.0, 1.0);
        let a = 10f64.powf(gain_db / 40.0);
        match kind {
            Kind::Lowpass => {
                if f >= 1.0 {
                    Self::IDENTITY
                } else if f > 0.0 {
                    let res = 10f64.powf(q / 20.0);
                    let th = PI * f;
                    let alpha = th.sin() / (2.0 * res);
                    let c = th.cos();
                    let beta = (1.0 - c) / 2.0;
                    Self::norm(beta, 2.0 * beta, beta, 1.0 + alpha, -2.0 * c, 1.0 - alpha)
                } else {
                    Coefs { b0: 0.0, ..Self::IDENTITY }
                }
            }
            Kind::Highpass => {
                if f >= 1.0 {
                    Coefs { b0: 0.0, ..Self::IDENTITY }
                } else if f > 0.0 {
                    let res = 10f64.powf(q / 20.0);
                    let th = PI * f;
                    let alpha = th.sin() / (2.0 * res);
                    let c = th.cos();
                    let beta = (1.0 + c) / 2.0;
                    Self::norm(beta, -2.0 * beta, beta, 1.0 + alpha, -2.0 * c, 1.0 - alpha)
                } else {
                    Self::IDENTITY
                }
            }
            Kind::Lowshelf | Kind::Highshelf => {
                let low = kind == Kind::Lowshelf;
                if f >= 1.0 {
                    if low {
                        Coefs { b0: a * a, ..Self::IDENTITY }
                    } else {
                        Self::IDENTITY
                    }
                } else if f > 0.0 {
                    let w0 = PI * f;
                    let alpha = 0.5 * w0.sin() * 2f64.sqrt();
                    let k = w0.cos();
                    let k2 = 2.0 * a.sqrt() * alpha;
                    let (ap, am) = (a + 1.0, a - 1.0);
                    if low {
                        Self::norm(a * (ap - am * k + k2), 2.0 * a * (am - ap * k), a * (ap - am * k - k2), ap + am * k + k2, -2.0 * (am + ap * k), ap + am * k - k2)
                    } else {
                        Self::norm(a * (ap + am * k + k2), -2.0 * a * (am + ap * k), a * (ap + am * k - k2), ap - am * k + k2, 2.0 * (am - ap * k), ap - am * k - k2)
                    }
                } else if low {
                    Self::IDENTITY
                } else {
                    Coefs { b0: a * a, ..Self::IDENTITY }
                }
            }
            Kind::Peaking => {
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        Self::norm(1.0 + alpha * a, -2.0 * k, 1.0 - alpha * a, 1.0 + alpha / a, -2.0 * k, 1.0 - alpha / a)
                    } else {
                        Coefs { b0: a * a, ..Self::IDENTITY }
                    }
                } else {
                    Self::IDENTITY
                }
            }
            Kind::Allpass => {
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        Self::norm(1.0 - alpha, -2.0 * k, 1.0 + alpha, 1.0 + alpha, -2.0 * k, 1.0 - alpha)
                    } else {
                        Coefs { b0: -1.0, ..Self::IDENTITY }
                    }
                } else {
                    Self::IDENTITY
                }
            }
            Kind::Bandpass => {
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        Self::norm(alpha, 0.0, -alpha, 1.0 + alpha, -2.0 * k, 1.0 - alpha)
                    } else {
                        Self::IDENTITY
                    }
                } else {
                    Coefs { b0: 0.0, ..Self::IDENTITY }
                }
            }
            Kind::Notch => {
                let q = q.max(0.0);
                if f > 0.0 && f < 1.0 {
                    if q > 0.0 {
                        let w0 = PI * f;
                        let alpha = w0.sin() / (2.0 * q);
                        let k = w0.cos();
                        Self::norm(1.0, -2.0 * k, 1.0, 1.0 + alpha, -2.0 * k, 1.0 - alpha)
                    } else {
                        Coefs { b0: 0.0, ..Self::IDENTITY }
                    }
                } else {
                    Self::IDENTITY
                }
            }
        }
    }

    /// First-order sections designed with the bilinear transform prewarped at `fc`.
    pub fn lp1(fc: f64, sr: f64) -> Coefs {
        let k = (PI * (fc.min(sr * 0.45)) / sr).tan();
        Coefs { b0: k / (1.0 + k), b1: k / (1.0 + k), b2: 0.0, a1: (k - 1.0) / (k + 1.0), a2: 0.0 }
    }

    pub fn hp1(fc: f64, sr: f64) -> Coefs {
        let k = (PI * (fc.min(sr * 0.45)) / sr).tan();
        Coefs { b0: 1.0 / (1.0 + k), b1: -1.0 / (1.0 + k), b2: 0.0, a1: (k - 1.0) / (k + 1.0), a2: 0.0 }
    }

    pub fn ap1(fc: f64, sr: f64) -> Coefs {
        let k = (PI * (fc.clamp(1.0, sr * 0.49)) / sr).tan();
        let c = (k - 1.0) / (k + 1.0);
        Coefs { b0: c, b1: 1.0, b2: 0.0, a1: c, a2: 0.0 }
    }

    /// Analog biquad (b2 s^2 + b1 s + b0) / (a2 s^2 + a1 s + a0) through the bilinear transform prewarped at `fw`.
    pub fn bilinear(b: [f64; 3], a: [f64; 3], fw: f64, sr: f64) -> Coefs {
        let w = 2.0 * PI * fw.clamp(1.0, sr * 0.45);
        let c = w / (w / (2.0 * sr)).tan();
        let c2 = c * c;
        let n0 = b[2] * c2 + b[1] * c + b[0];
        let n1 = 2.0 * (b[0] - b[2] * c2);
        let n2 = b[2] * c2 - b[1] * c + b[0];
        let d0 = a[2] * c2 + a[1] * c + a[0];
        let d1 = 2.0 * (a[0] - a[2] * c2);
        let d2 = a[2] * c2 - a[1] * c + a[0];
        Self::norm(n0, n1, n2, d0, d1, d2)
    }
}

#[derive(Clone, Copy, Debug, Default)]
pub struct State {
    s1: f64,
    s2: f64,
}

impl State {
    #[inline]
    pub fn tick(&mut self, c: &Coefs, x: f64) -> f64 {
        let y = c.b0 * x + self.s1;
        self.s1 = flush(c.b1 * x - c.a1 * y + self.s2);
        self.s2 = flush(c.b2 * x - c.a2 * y);
        y
    }

    pub fn clear(&mut self) {
        *self = State::default();
    }
}

/// Web Audio Q (in dB for low/high-pass) of a Butterworth section: no resonant peak. Used inside feedback
/// loops, where the web's usual Q 0.6 dB (1.07 linear, +1.6 dB peak) pushes high feedback past unity.
pub const BUTTERWORTH_Q_DB: f32 = -3.0103;

/// A two-channel biquad with smoothed frequency, Q and gain (12 ms like the web version's setTargetAtTime).
#[derive(Clone, Debug)]
pub struct Biquad {
    pub kind: Kind,
    pub freq: Smooth,
    pub q: Smooth,
    pub gain: Smooth,
    pub c: Coefs,
    st: [State; 2],
    sr: f64,
    dirty: bool,
}

impl Biquad {
    pub fn new(kind: Kind, freq: f32, q: f32, gain: f32) -> Self {
        Self { kind, freq: Smooth::new(freq, 0.012), q: Smooth::new(q, 0.012), gain: Smooth::new(gain, 0.012), c: Coefs::IDENTITY, st: [State::default(); 2], sr: 48000.0, dirty: true }
    }

    pub fn with_tc(mut self, tc: f32) -> Self {
        self.freq = Smooth::new(self.freq.v, tc);
        self
    }

    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.freq.prepare(sr);
        self.q.prepare(sr);
        self.gain.prepare(sr);
        self.recompute();
    }

    fn recompute(&mut self) {
        self.c = Coefs::web(self.kind, self.freq.v as f64, self.q.v as f64, self.gain.v as f64, self.sr);
        self.dirty = true;
    }

    pub fn set_kind(&mut self, k: Kind) {
        if k != self.kind {
            self.kind = k;
            self.dirty = true;
        }
    }

    #[inline]
    pub fn busy(&self) -> bool {
        self.dirty || self.freq.moving() || self.q.moving() || self.gain.moving()
    }

    #[inline]
    pub fn update(&mut self) {
        if self.dirty || self.freq.moving() || self.q.moving() || self.gain.moving() {
            let (f, q, g) = (self.freq.next(), self.q.next(), self.gain.next());
            self.c = Coefs::web(self.kind, f as f64, q as f64, g as f64, self.sr);
            self.dirty = false;
        }
    }

    #[inline]
    pub fn update_freq(&mut self, f: f64) {
        let (q, g) = (self.q.next(), self.gain.next());
        self.c = Coefs::web(self.kind, f, q as f64, g as f64, self.sr);
    }

    #[inline]
    pub fn tick(&mut self, ch: usize, x: f64) -> f64 {
        self.st[ch].tick(&self.c, x)
    }

    pub fn reset(&mut self) {
        self.st = [State::default(); 2];
        self.freq.snap();
        self.q.snap();
        self.gain.snap();
        self.recompute();
    }

    pub fn sync(&mut self) {
        self.st[1] = self.st[0];
    }
}

/// Fixed-coefficient two-channel filter section.
#[derive(Clone, Copy, Debug, Default)]
pub struct Section {
    pub c: Coefs,
    st: [State; 2],
}

impl Section {
    pub fn new(c: Coefs) -> Self {
        Self { c, st: [State::default(); 2] }
    }

    #[inline]
    pub fn tick(&mut self, ch: usize, x: f64) -> f64 {
        self.st[ch].tick(&self.c, x)
    }

    pub fn reset(&mut self) {
        self.st = [State::default(); 2];
    }

    pub fn sync(&mut self) {
        self.st[1] = self.st[0];
    }
}
