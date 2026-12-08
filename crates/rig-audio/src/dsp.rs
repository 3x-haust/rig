//! Small building blocks shared by the engine's own blocks.

/// Linear ramp to a target over a fixed number of samples.
#[derive(Clone, Copy, Debug)]
pub struct Ramp {
    pub value: f32,
    target: f32,
    step: f32,
    left: u32,
    len: u32,
}

impl Ramp {
    pub fn new(value: f32, len: u32) -> Self {
        Ramp { value, target: value, step: 0.0, left: 0, len: len.max(1) }
    }

    pub fn set(&mut self, target: f32) {
        if target == self.target {
            return;
        }
        self.target = target;
        self.left = self.len;
        self.step = (target - self.value) / self.len as f32;
    }

    pub fn jump(&mut self, value: f32) {
        self.value = value;
        self.target = value;
        self.left = 0;
    }

    pub fn target(&self) -> f32 {
        self.target
    }

    #[inline]
    pub fn moving(&self) -> bool {
        self.left > 0
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        if self.left > 0 {
            self.left -= 1;
            self.value = if self.left == 0 { self.target } else { self.value + self.step };
        }
        self.value
    }

    pub fn apply(&mut self, buf: &mut [f32]) {
        if !self.moving() {
            let g = self.value;
            if g != 1.0 {
                buf.iter_mut().for_each(|x| *x *= g);
            }
            return;
        }
        for x in buf {
            *x *= self.next();
        }
    }
}

pub fn db_to_gain(db: f32) -> f32 {
    10f32.powf(db / 20.0)
}

pub fn gain_to_db(g: f32) -> f32 {
    20.0 * g.max(1e-12).log10()
}

/// RBJ biquad, transposed direct form II.
#[derive(Clone, Copy, Debug, Default)]
pub struct Biquad {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
    z1: f32,
    z2: f32,
}

impl Biquad {
    pub fn identity() -> Self {
        Biquad { b0: 1.0, ..Default::default() }
    }

    pub fn set_highpass(&mut self, sr: f32, f: f32, q: f32) {
        let w = 2.0 * std::f32::consts::PI * (f / sr).clamp(1e-5, 0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        let a0 = 1.0 + al;
        self.b0 = (1.0 + c) / 2.0 / a0;
        self.b1 = -(1.0 + c) / a0;
        self.b2 = (1.0 + c) / 2.0 / a0;
        self.a1 = -2.0 * c / a0;
        self.a2 = (1.0 - al) / a0;
    }

    pub fn set_lowpass(&mut self, sr: f32, f: f32, q: f32) {
        let w = 2.0 * std::f32::consts::PI * (f / sr).clamp(1e-5, 0.49);
        let (s, c) = w.sin_cos();
        let al = s / (2.0 * q);
        let a0 = 1.0 + al;
        self.b0 = (1.0 - c) / 2.0 / a0;
        self.b1 = (1.0 - c) / a0;
        self.b2 = (1.0 - c) / 2.0 / a0;
        self.a1 = -2.0 * c / a0;
        self.a2 = (1.0 - al) / a0;
    }

    pub fn reset(&mut self) {
        self.z1 = 0.0;
        self.z2 = 0.0;
    }

    #[inline]
    pub fn tick(&mut self, x: f32) -> f32 {
        let y = self.b0 * x + self.z1;
        self.z1 = self.b1 * x - self.a1 * y + self.z2;
        self.z2 = self.b2 * x - self.a2 * y;
        y
    }

    pub fn run(&mut self, buf: &mut [f32]) {
        for x in buf {
            *x = self.tick(*x);
        }
    }
}

/// Replaces non-finite samples with 0 and reports whether any were found.
#[inline]
pub fn sanitize(buf: &mut [f32]) -> bool {
    let mut bad = false;
    for x in buf {
        if !x.is_finite() {
            *x = 0.0;
            bad = true;
        }
    }
    bad
}
