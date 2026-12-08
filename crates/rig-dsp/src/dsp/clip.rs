use std::sync::OnceLock;

pub const SPAN: f64 = 24.0;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Shape {
    Soft = 0,
    Hard = 1,
    Germanium = 2,
    Asym = 3,
    Tube = 4,
    Boost = 5,
}

pub const SHAPES: [&str; 6] = ["soft", "hard", "germanium", "asym", "tube", "boost"];

impl Shape {
    pub fn from_index(i: f32) -> Shape {
        match i.round() as i32 {
            1 => Shape::Hard,
            2 => Shape::Germanium,
            3 => Shape::Asym,
            4 => Shape::Tube,
            5 => Shape::Boost,
            _ => Shape::Soft,
        }
    }

    pub fn from_name(s: &str) -> Shape {
        SHAPES.iter().position(|x| *x == s).map(|i| Shape::from_index(i as f32)).unwrap_or(Shape::Soft)
    }
}

pub fn shape_at(kind: Shape, u: f64) -> f64 {
    match kind {
        Shape::Soft => u.tanh(),
        Shape::Hard => u / (1.0 + u.abs().powf(3.2)).powf(1.0 / 3.2),
        Shape::Germanium => u / (1.0 + u.abs().powf(1.6)).powf(1.0 / 1.6),
        Shape::Asym => {
            if u >= 0.0 {
                (u * 1.1).tanh()
            } else {
                0.62 * (u * 0.75).tanh()
            }
        }
        Shape::Tube => {
            if u >= 0.0 {
                u.tanh()
            } else {
                (u * 0.85).tanh() * 0.92
            }
        }
        Shape::Boost => (u * 1.4).tanh() / 1.4f64.tanh(),
    }
}

/// Transfer table with WaveShaperNode semantics (curve[0] at x = -1, curve[n-1] at x = +1, flat outside)
/// and its running integral for first-order antiderivative antialiasing. An even-length table puts x = 0
/// between two points, so asymmetric curves would pass a little DC on silence; the curve is shifted so it
/// is exactly 0 there, as the coupling caps around a real clipper would leave it.
pub struct Table {
    c: Vec<f64>,
    f: Vec<f64>,
    n: usize,
    h: f64,
    scale: f64,
}

impl Table {
    fn build(kind: Shape) -> Table {
        let n = if kind == Shape::Boost { 4096 } else { 16384 };
        let c: Vec<f64> = (0..n)
            .map(|i| {
                let x = (i as f64 / (n - 1) as f64) * 2.0 - 1.0;
                let v = if kind == Shape::Boost { shape_at(kind, x) } else { shape_at(kind, x * SPAN) };
                v as f32 as f64
            })
            .collect();
        let mid = (n - 1) as f64 / 2.0;
        let i = mid as usize;
        let zero = c[i] + (mid - i as f64) * (c[i + 1] - c[i]);
        let c: Vec<f64> = c.into_iter().map(|v| v - zero).collect();
        let h = 2.0 / (n - 1) as f64;
        let mut f = vec![0.0; n];
        for i in 1..n {
            f[i] = f[i - 1] + 0.5 * h * (c[i - 1] + c[i]);
        }
        Table { c, f, n, h, scale: (n - 1) as f64 / 2.0 }
    }

    #[inline]
    pub fn eval(&self, x: f64) -> f64 {
        let u = (x + 1.0) * self.scale;
        if u <= 0.0 {
            return self.c[0];
        }
        if u >= (self.n - 1) as f64 {
            return self.c[self.n - 1];
        }
        let i = u as usize;
        self.c[i] + (u - i as f64) * (self.c[i + 1] - self.c[i])
    }

    #[inline]
    pub fn integral(&self, x: f64) -> f64 {
        if x <= -1.0 {
            return self.c[0] * (x + 1.0);
        }
        let u = (x + 1.0) * self.scale;
        if u >= (self.n - 1) as f64 {
            return self.f[self.n - 1] + self.c[self.n - 1] * (x - 1.0);
        }
        let i = u as usize;
        let d = (u - i as f64) * self.h;
        self.f[i] + self.c[i] * d + 0.5 * (self.c[i + 1] - self.c[i]) * d * d / self.h
    }
}

pub fn table(kind: Shape) -> &'static Table {
    static T: OnceLock<Vec<Table>> = OnceLock::new();
    &T.get_or_init(|| (0..6).map(|i| Table::build(Shape::from_index(i as f32))).collect())[kind as usize]
}

/// Memoryless clipper with first-order ADAA, as the `rig-clip` worklet. Zero latency (half-sample group delay).
#[derive(Clone, Copy)]
pub struct Clip {
    pub shape: Shape,
    t: &'static Table,
    x0: [f64; 2],
    f0: [f64; 2],
}

impl Clip {
    pub fn new(shape: Shape) -> Self {
        let t = table(shape);
        Self { shape, t, x0: [0.0; 2], f0: [t.integral(0.0); 2] }
    }

    pub fn set_shape(&mut self, s: Shape) {
        if s != self.shape {
            self.shape = s;
            self.t = table(s);
            for ch in 0..2 {
                self.f0[ch] = self.t.integral(self.x0[ch]);
            }
        }
    }

    #[inline]
    pub fn tick(&mut self, ch: usize, x1: f64) -> f64 {
        let f1 = self.t.integral(x1);
        let x0 = self.x0[ch];
        let dx = x1 - x0;
        let y = if dx.abs() > 1e-6 { (f1 - self.f0[ch]) / dx } else { self.t.eval(0.5 * (x0 + x1)) };
        self.x0[ch] = x1;
        self.f0[ch] = f1;
        y
    }

    pub fn reset(&mut self) {
        self.x0 = [0.0; 2];
        self.f0 = [self.t.integral(0.0); 2];
    }

    pub fn sync(&mut self) {
        self.x0[1] = self.x0[0];
        self.f0[1] = self.f0[0];
    }
}

/// Full-wave rectifier (|x|), first-order ADAA so the octave-up doubling aliases less.
#[derive(Clone, Copy, Default)]
pub struct Rect {
    x0: [f64; 2],
}

impl Rect {
    #[inline]
    pub fn tick(&mut self, ch: usize, x1: f64) -> f64 {
        let x0 = self.x0[ch];
        self.x0[ch] = x1;
        let dx = x1 - x0;
        let x1c = x1.clamp(-1.0, 1.0);
        let x0c = x0.clamp(-1.0, 1.0);
        if dx.abs() > 1e-9 && x1 == x1c && x0 == x0c {
            let f = |x: f64| 0.5 * x * x.abs();
            (f(x1) - f(x0)) / dx
        } else {
            (0.5 * (x0 + x1)).abs().min(1.0)
        }
    }

    pub fn reset(&mut self) {
        self.x0 = [0.0; 2];
    }

    pub fn sync(&mut self) {
        self.x0[1] = self.x0[0];
    }
}
