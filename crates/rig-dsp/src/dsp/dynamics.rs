/// Feed-forward compressor with the static curve and automatic makeup gain of the Web Audio
/// DynamicsCompressorNode, minus its look-ahead (port of the `rig-comp` worklet).
#[derive(Clone, Debug)]
pub struct Comp {
    key: [f32; 3],
    lin_thr: f64,
    ratio: f64,
    knee_db: f64,
    knee_thr: f64,
    k: f64,
    y_knee_db: f64,
    makeup: f64,
    mk: f64,
    mk_c: f64,
    env: f64,
    g: f64,
    det_r: f64,
    sr: f64,
}

fn db_to_lin(db: f64) -> f64 {
    10f64.powf(db / 20.0)
}

fn lin_to_db(x: f64) -> f64 {
    if x <= 0.0 {
        -1000.0
    } else {
        20.0 * x.log10()
    }
}

impl Default for Comp {
    fn default() -> Self {
        let mut c = Self { key: [f32::NAN; 3], lin_thr: 1.0, ratio: 1.0, knee_db: 0.0, knee_thr: 1.0, k: 5.0, y_knee_db: 0.0, makeup: 1.0, mk: f64::NAN, mk_c: 0.0, env: 0.0, g: 0.0, det_r: 0.0, sr: 48000.0 };
        c.curve(-24.0, 30.0, 12.0);
        c.key = [f32::NAN; 3];
        c.mk = f64::NAN;
        c
    }
}

impl Comp {
    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.det_r = (-1.0 / (self.sr * 0.005)).exp();
        self.mk_c = 1.0 - (-1.0 / (self.sr * 0.005)).exp();
    }

    fn knee(&self, x: f64) -> f64 {
        if x < self.lin_thr {
            return x;
        }
        self.lin_thr + (1.0 - (-self.k * (x - self.lin_thr)).exp()) / self.k
    }

    fn slope_at(&self, x: f64) -> f64 {
        if x < self.lin_thr {
            return 1.0;
        }
        let x2 = x * 1.001;
        (lin_to_db(self.knee(x2)) - lin_to_db(self.knee(x))) / (lin_to_db(x2) - lin_to_db(x))
    }

    fn sat(&self, x: f64) -> f64 {
        if x < self.knee_thr {
            return self.knee(x);
        }
        db_to_lin(self.y_knee_db + (lin_to_db(x) - self.knee_db) / self.ratio)
    }

    /// Recomputes the static curve when threshold (dB), knee (dB) or ratio changed. Cheap when unchanged.
    pub fn curve(&mut self, thr: f32, knee: f32, ratio: f32) {
        if self.key == [thr, knee, ratio] {
            return;
        }
        self.key = [thr, knee, ratio];
        let (thr, knee, ratio) = (thr as f64, knee as f64, ratio.max(1.0) as f64);
        self.lin_thr = db_to_lin(thr);
        self.ratio = ratio;
        self.knee_db = thr + knee;
        self.knee_thr = db_to_lin(self.knee_db);
        let (mut lo, mut hi) = (0.1f64, 10000.0f64);
        self.k = 5.0;
        for _ in 0..15 {
            if self.slope_at(self.knee_thr) < 1.0 / ratio {
                hi = self.k;
            } else {
                lo = self.k;
            }
            self.k = (lo * hi).sqrt();
        }
        self.y_knee_db = lin_to_db(self.knee(self.knee_thr));
        self.makeup = (1.0 / self.sat(1.0)).powf(0.6);
        if self.mk.is_nan() {
            self.mk = self.makeup;
        }
    }

    /// Returns the gain for detector level `a` (peak of all channels); attack/release in seconds.
    #[inline]
    pub fn gain(&mut self, a: f64, a_c: f64, r_c: f64) -> f64 {
        self.env = if a > self.env { a } else { a + (self.env - a) * self.det_r };
        let target = if self.env > self.lin_thr && self.env > 1e-4 { lin_to_db(self.sat(self.env) / self.env) } else { 0.0 };
        self.g = if target < self.g { target + (self.g - target) * a_c } else { target + (self.g - target) * r_c };
        if self.g.abs() < 1e-20 {
            self.g = 0.0;
        }
        self.mk += (self.makeup - self.mk) * self.mk_c;
        db_to_lin(self.g) * self.mk
    }

    pub fn coef(&self, t: f32) -> f64 {
        if t > 0.0 {
            (-1.0 / (self.sr * t as f64)).exp()
        } else {
            0.0
        }
    }

    pub fn reset(&mut self) {
        self.env = 0.0;
        self.g = 0.0;
        self.mk = self.makeup;
    }
}

/// Noise gate with hysteresis and hold (port of the `rig-gate` worklet).
#[derive(Clone, Debug, Default)]
pub struct Gate {
    env: f64,
    g: f64,
    open: bool,
    hold: usize,
    sr: f64,
    env_a: f64,
    env_r: f64,
    g_a: f64,
    hold_n: usize,
}

impl Gate {
    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.env_a = (-1.0 / (self.sr * 0.0005)).exp();
        self.env_r = (-1.0 / (self.sr * 0.03)).exp();
        self.g_a = (-1.0 / (self.sr * 0.0008)).exp();
        self.hold_n = (self.sr * 0.04) as usize;
    }

    pub fn release_coef(&self, rel: f32) -> f64 {
        (-1.0 / (self.sr * rel.max(0.005) as f64)).exp()
    }

    #[inline]
    pub fn gain(&mut self, x: f64, thr: f64, g_r: f64) -> f64 {
        let close = thr * 0.5;
        self.env = if x > self.env { self.env_a * self.env + (1.0 - self.env_a) * x } else { self.env_r * self.env + (1.0 - self.env_r) * x };
        if self.env < 1e-30 {
            self.env = 0.0;
        }
        if self.env > thr {
            self.open = true;
            self.hold = self.hold_n;
        } else if self.env < close {
            if self.hold > 0 {
                self.hold -= 1;
            } else {
                self.open = false;
            }
        }
        let target = if self.open { 1.0 } else { 0.0 };
        let k = if target > self.g { self.g_a } else { g_r };
        self.g = k * self.g + (1.0 - k) * target;
        if self.g < 1e-30 {
            self.g = 0.0;
        }
        self.g
    }

    pub fn reset(&mut self) {
        self.env = 0.0;
        self.g = 0.0;
        self.open = false;
        self.hold = 0;
    }
}
