/// Exponential approach to a target, the same curve as `AudioParam.setTargetAtTime`.
#[derive(Clone, Copy, Debug)]
pub struct Smooth {
    pub v: f32,
    target: f32,
    k: f32,
    tc: f32,
    fresh: bool,
}

impl Smooth {
    pub const fn new(v: f32, tc: f32) -> Self {
        Self { v, target: v, k: 1.0, tc, fresh: true }
    }

    pub fn prepare(&mut self, sr: f32) {
        self.k = if self.tc > 0.0 { 1.0 - (-1.0 / (sr * self.tc)).exp() } else { 1.0 };
        self.v = self.target;
    }

    #[inline]
    pub fn set(&mut self, t: f32) {
        self.target = t;
        if self.fresh {
            self.v = t;
        }
    }

    #[inline]
    pub fn target(&self) -> f32 {
        self.target
    }

    #[inline]
    pub fn moving(&self) -> bool {
        self.v != self.target
    }

    /// Whether `next` would still change anything (moving, or not yet run once).
    #[inline]
    pub fn busy(&self) -> bool {
        self.fresh || self.v != self.target
    }

    #[inline]
    pub fn next(&mut self) -> f32 {
        self.fresh = false;
        if self.v != self.target {
            let d = self.target - self.v;
            if d.abs() <= 1e-6 * (1.0 + self.target.abs()) {
                self.v = self.target;
            } else {
                let next = self.v + d * self.k;
                // At long time constants the step can round to zero before the tolerance.
                self.v = if next == self.v { self.target } else { next };
            }
        }
        self.v
    }

    pub fn snap(&mut self) {
        self.v = self.target;
    }
}
