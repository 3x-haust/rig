use crate::util::flush;

/// Two-channel circular delay line. Allocates only in `prepare`.
#[derive(Clone, Default)]
pub struct Delay {
    buf: [Vec<f32>; 2],
    mask: usize,
    w: usize,
}

impl Delay {
    pub fn prepare(&mut self, max_samples: usize) {
        let n = (max_samples + 8).next_power_of_two();
        for b in &mut self.buf {
            b.clear();
            b.resize(n, 0.0);
        }
        self.mask = n - 1;
        self.w = 0;
    }

    pub fn len(&self) -> usize {
        self.mask + 1
    }

    pub fn is_empty(&self) -> bool {
        self.buf[0].is_empty()
    }

    #[inline]
    pub fn write(&mut self, ch: usize, x: f64) {
        self.buf[ch][self.w] = flush(x) as f32;
    }

    #[inline]
    pub fn advance(&mut self) {
        self.w = (self.w + 1) & self.mask;
    }

    #[inline]
    fn at(&self, ch: usize, back: usize) -> f64 {
        self.buf[ch][(self.w.wrapping_sub(back)) & self.mask] as f64
    }

    /// Integer-and-linear read, `d` samples behind the sample about to be written (d >= 1).
    #[inline]
    pub fn linear(&self, ch: usize, d: f64) -> f64 {
        let d = d.clamp(1.0, (self.mask - 2) as f64);
        let i = d as usize;
        let f = d - i as f64;
        let a = self.at(ch, i);
        let b = self.at(ch, i + 1);
        a + (b - a) * f
    }

    /// Third-order Lagrange interpolation for modulated reads (d >= 2).
    #[inline]
    pub fn cubic(&self, ch: usize, d: f64) -> f64 {
        let d = d.clamp(2.0, (self.mask - 4) as f64);
        let i = d as usize;
        let f = d - i as f64;
        let xm1 = self.at(ch, i - 1);
        let x0 = self.at(ch, i);
        let x1 = self.at(ch, i + 1);
        let x2 = self.at(ch, i + 2);
        let c0 = -f * (f - 1.0) * (f - 2.0) / 6.0;
        let c1 = (f + 1.0) * (f - 1.0) * (f - 2.0) / 2.0;
        let c2 = -(f + 1.0) * f * (f - 2.0) / 2.0;
        let c3 = (f + 1.0) * f * (f - 1.0) / 6.0;
        c0 * xm1 + c1 * x0 + c2 * x1 + c3 * x2
    }

    pub fn reset(&mut self) {
        for b in &mut self.buf {
            b.iter_mut().for_each(|v| *v = 0.0);
        }
    }

    pub fn sync(&mut self) {
        let [a, b] = &mut self.buf;
        b.copy_from_slice(a);
    }
}
