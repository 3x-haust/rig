use super::biquad::{Coefs, State};

/// Zero-latency monophonic tracker, the way analog guitar synths do it: the input is low-passed, squared
/// up by a comparator with hysteresis that follows the envelope, and the period is the time between
/// rising edges (median of the last three). Also gives the envelope and note onsets.
#[derive(Clone)]
pub struct Tracker {
    lp: [State; 2],
    lp_c: Coefs,
    hp: State,
    hp_c: Coefs,
    pub env: f64,
    att: f64,
    rel: f64,
    high: bool,
    since: u32,
    periods: [f64; 3],
    k: usize,
    pub period: f64,
    pub edge: bool,
    pub onset: bool,
    armed: bool,
    pub onset_db: f64,
    sr: f64,
    min_p: f64,
    max_p: f64,
}

impl Default for Tracker {
    fn default() -> Self {
        let mut t = Self {
            lp: [State::default(); 2],
            lp_c: Coefs::IDENTITY,
            hp: State::default(),
            hp_c: Coefs::IDENTITY,
            env: 0.0,
            att: 0.0,
            rel: 0.0,
            high: false,
            since: 0,
            periods: [0.0; 3],
            k: 0,
            period: 0.0,
            edge: false,
            onset: false,
            armed: true,
            onset_db: -40.0,
            sr: 48000.0,
            min_p: 0.0,
            max_p: 0.0,
        };
        t.prepare(48000.0);
        t
    }
}

impl Tracker {
    pub fn prepare(&mut self, sr: f32) {
        let sr = sr as f64;
        self.sr = sr;
        self.lp_c = Coefs::web(super::Kind::Lowpass, 900.0, 0.7, 0.0, sr);
        self.hp_c = Coefs::hp1(60.0, sr);
        self.att = 1.0 - (-1.0 / (0.0015 * sr)).exp();
        self.rel = 1.0 - (-1.0 / (0.06 * sr)).exp();
        self.min_p = sr / 1400.0;
        self.max_p = sr / 35.0;
    }

    /// Frequency in Hz of the last stable period, 0 before the first one.
    pub fn freq(&self) -> f64 {
        if self.period > 0.0 {
            self.sr / self.period
        } else {
            0.0
        }
    }

    /// Comparator state: the input squared up (±1).
    pub fn square(&self) -> f64 {
        if self.high {
            1.0
        } else {
            -1.0
        }
    }

    #[inline]
    pub fn tick(&mut self, x: f64) -> f64 {
        let h = self.hp.tick(&self.hp_c, x);
        let a = h.abs();
        self.env = crate::util::flush(self.env + (a - self.env) * if a > self.env { self.att } else { self.rel });
        let y0 = self.lp[0].tick(&self.lp_c, h);
        let y = self.lp[1].tick(&self.lp_c, y0);
        let hyst = 0.12 * self.env + 1e-5;
        self.edge = false;
        self.since = self.since.saturating_add(1);
        if !self.high && y > hyst {
            self.high = true;
            let p = self.since as f64;
            if p >= self.min_p && p <= self.max_p {
                self.periods[self.k] = p;
                self.k = (self.k + 1) % 3;
                let [a, b, c] = self.periods;
                let med = a.max(b.min(c)).min(b.max(c));
                if med > 0.0 {
                    self.period = med;
                }
            }
            self.since = 0;
            self.edge = true;
        } else if self.high && y < -hyst {
            self.high = false;
        }
        let db = 20.0 * self.env.max(1e-9).log10();
        self.onset = false;
        if self.armed && db > self.onset_db {
            self.onset = true;
            self.armed = false;
        } else if !self.armed && db < self.onset_db - 9.0 {
            self.armed = true;
        }
        y
    }

    pub fn reset(&mut self) {
        self.lp = [State::default(); 2];
        self.hp = State::default();
        self.env = 0.0;
        self.high = false;
        self.since = 0;
        self.periods = [0.0; 3];
        self.period = 0.0;
        self.armed = true;
    }
}

/// Topology-preserving state-variable filter (Zavalishin), cheap to modulate per sample.
#[derive(Clone, Copy, Default)]
pub struct Svf {
    ic1: f64,
    ic2: f64,
}

pub struct SvfOut {
    pub lp: f64,
    pub bp: f64,
    pub hp: f64,
}

impl Svf {
    #[inline]
    pub fn tick(&mut self, x: f64, g: f64, q: f64) -> SvfOut {
        let k = 1.0 / q.max(0.3);
        let a1 = 1.0 / (1.0 + g * (g + k));
        let a2 = g * a1;
        let a3 = g * a2;
        let v3 = x - self.ic2;
        let v1 = a1 * self.ic1 + a2 * v3;
        let v2 = self.ic2 + a2 * self.ic1 + a3 * v3;
        self.ic1 = crate::util::flush(2.0 * v1 - self.ic1);
        self.ic2 = crate::util::flush(2.0 * v2 - self.ic2);
        SvfOut { lp: v2, bp: v1, hp: x - k * v1 - v2 }
    }

    pub fn reset(&mut self) {
        *self = Self::default();
    }
}

/// `g` coefficient of [`Svf`] for a cutoff.
#[inline]
pub fn svf_g(hz: f64, sr: f64) -> f64 {
    (std::f64::consts::PI * (hz / sr).clamp(1e-5, 0.49)).tan()
}
