use crate::util::flush;
use std::f64::consts::PI;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Space {
    Spring = 0,
    Plate = 1,
    Room = 2,
    Hall = 3,
    Star = 4,
}

/// Measured mid-band T20 decay (second) of the spring and plate tanks for a set loop decay (first), from
/// `cargo run --example reverb_cal -- curve`: dispersion and damping inside these loops shorten (spring) or
/// smear (plate) the decay, so the requested RT60 is mapped through the inverse of this curve.
const SPRING_RT: [(f64, f64); 15] = [(0.1, 0.081), (0.2, 0.182), (0.3, 0.283), (0.5, 0.47), (0.75, 0.651), (1.0, 0.851), (1.5, 1.206), (2.0, 1.589), (3.0, 2.176), (4.0, 2.781), (6.0, 3.703), (8.0, 4.56), (11.0, 5.605), (15.0, 6.583), (20.0, 7.295)];
const PLATE_RT: [(f64, f64); 10] = [(0.5, 0.682), (0.75, 0.889), (1.0, 1.123), (1.5, 1.603), (2.0, 2.089), (3.0, 3.181), (4.0, 4.156), (6.0, 6.04), (8.0, 7.921), (11.0, 9.743)];

fn inverse(curve: &[(f64, f64)], want: f64) -> f64 {
    let (first, last) = (curve[0], curve[curve.len() - 1]);
    if want <= first.1 {
        return first.0 * want / first.1;
    }
    if want >= last.1 {
        return last.0 * want / last.1;
    }
    for w in curve.windows(2) {
        let ((a0, m0), (a1, m1)) = (w[0], w[1]);
        if want <= m1 {
            let f = (want.ln() - m0.ln()) / (m1.ln() - m0.ln());
            return (a0.ln() + f * (a1.ln() - a0.ln())).exp();
        }
    }
    want
}

pub const SPACES: [&str; 5] = ["spring", "plate", "room", "hall", "star"];

impl Space {
    pub fn from_index(i: f32) -> Space {
        match i.round() as i32 {
            0 => Space::Spring,
            1 => Space::Plate,
            2 => Space::Room,
            4 => Space::Star,
            _ => Space::Hall,
        }
    }
}

#[derive(Clone, Default)]
struct Line {
    buf: Vec<f32>,
    mask: usize,
    w: usize,
}

impl Line {
    fn new(n: usize) -> Self {
        let n = (n + 8).next_power_of_two();
        Self { buf: vec![0.0; n], mask: n - 1, w: 0 }
    }

    #[inline]
    fn push(&mut self, x: f64) {
        self.w = (self.w + 1) & self.mask;
        self.buf[self.w] = flush(x) as f32;
    }

    #[inline]
    fn tap(&self, d: usize) -> f64 {
        self.buf[(self.w.wrapping_sub(d)) & self.mask] as f64
    }

    #[inline]
    fn frac(&self, d: f64) -> f64 {
        let d = d.max(1.0);
        let i = d as usize;
        let f = d - i as f64;
        let xm1 = self.tap(i - 1);
        let x0 = self.tap(i);
        let x1 = self.tap(i + 1);
        let x2 = self.tap(i + 2);
        let c0 = -f * (f - 1.0) * (f - 2.0) / 6.0;
        let c1 = (f + 1.0) * (f - 1.0) * (f - 2.0) / 2.0;
        let c2 = -(f + 1.0) * f * (f - 2.0) / 2.0;
        let c3 = (f + 1.0) * f * (f - 1.0) / 6.0;
        c0 * xm1 + c1 * x0 + c2 * x1 + c3 * x2
    }

    fn clear(&mut self) {
        self.buf.iter_mut().for_each(|v| *v = 0.0);
    }
}

#[derive(Clone, Default)]
struct Allpass {
    line: Line,
    len: usize,
    g: f64,
}

impl Allpass {
    fn new(len: usize, g: f64) -> Self {
        Self { line: Line::new(len + 64), len: len.max(1), g }
    }

    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        let d = self.line.tap(self.len - 1);
        let w = x + self.g * d;
        self.line.push(w);
        d - self.g * w
    }

    #[inline]
    fn tick_mod(&mut self, x: f64, d: f64) -> f64 {
        let z = self.line.frac(d - 1.0);
        let w = x + self.g * z;
        self.line.push(w);
        z - self.g * w
    }
}

#[derive(Clone, Copy, Default)]
struct OnePole {
    a: f64,
    y: f64,
}

impl OnePole {
    fn lowpass(fc: f64, sr: f64) -> Self {
        Self { a: (-2.0 * PI * fc / sr).exp(), y: 0.0 }
    }

    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        self.y = flush(x + self.a * (self.y - x));
        self.y
    }
}

/// Jot absorption filter: DC gain from the low-frequency RT60, Nyquist gain from the high-frequency RT60.
#[derive(Clone, Copy, Default)]
struct Absorb {
    g: f64,
    b: f64,
    y: f64,
}

impl Absorb {
    fn set(&mut self, len_s: f64, rt_lo: f64, rt_hi: f64) {
        self.g = 10f64.powf(-3.0 * len_s / rt_lo.max(0.05));
        let r = 10f64.powf(-3.0 * len_s * (1.0 / rt_hi.max(0.03) - 1.0 / rt_lo.max(0.05)));
        self.b = (1.0 - r) / (1.0 + r);
    }

    #[inline]
    fn tick(&mut self, x: f64) -> f64 {
        self.y = flush(self.g * (1.0 - self.b) * x + self.b * self.y);
        self.y
    }
}

const FDN_N: usize = 8;
const FDN_MS: [f64; FDN_N] = [29.7, 37.1, 41.1, 43.7, 53.3, 59.2, 67.1, 73.9];
const OUT_L: [f64; FDN_N] = [1.0, -1.0, 1.0, -1.0, 1.0, 1.0, -1.0, -1.0];
const OUT_R: [f64; FDN_N] = [1.0, 1.0, -1.0, -1.0, 1.0, -1.0, 1.0, -1.0];

#[derive(Clone, Default)]
struct Fdn {
    lines: Vec<Line>,
    len: [f64; FDN_N],
    abs: [Absorb; FDN_N],
    diff: Vec<Allpass>,
    er: Line,
    er_taps: Vec<(usize, f64, f64)>,
    scale: f64,
    mod_depth: f64,
    mod_phase: f64,
    mod_inc: f64,
    hf: f64,
    sr: f64,
}

impl Fdn {
    fn prepare(&mut self, sr: f64) {
        self.sr = sr;
        let max = FDN_MS.iter().cloned().fold(0.0, f64::max) * 1.7e-3 * sr + 64.0;
        self.lines = (0..FDN_N).map(|_| Line::new(max as usize)).collect();
        self.diff = [4.7, 3.6, 12.7, 9.3].iter().zip([0.7, 0.7, 0.6, 0.6]).map(|(ms, g)| Allpass::new((ms * 1e-3 * sr) as usize, g)).collect();
        self.er = Line::new((0.06 * sr) as usize);
        let taps = [(7.1, 0.82, 0.31), (11.3, 0.25, 0.71), (16.7, 0.58, 0.47), (21.9, 0.42, 0.18), (27.4, 0.19, 0.44), (33.8, 0.33, 0.24), (41.2, 0.12, 0.27), (48.5, 0.21, 0.09)];
        self.er_taps = taps.iter().map(|(ms, l, r)| ((ms * 1e-3 * sr) as usize, *l, *r)).collect();
    }

    fn configure(&mut self, space: Space, rt: f64) {
        let (scale, hf, depth, rate) = match space {
            Space::Room => (0.42, 0.35, 0.0, 0.0),
            Space::Star => (1.6, 0.65, 0.0012, 0.31),
            _ => (1.0, 0.5, 0.0006, 0.47),
        };
        self.scale = scale;
        self.hf = hf;
        self.mod_depth = depth * self.sr;
        self.mod_inc = rate / self.sr;
        for i in 0..FDN_N {
            self.len[i] = FDN_MS[i] * scale * 1e-3 * self.sr;
            self.abs[i].set(self.len[i] / self.sr, rt, rt * hf);
        }
    }

    #[inline]
    fn tick(&mut self, x: f64, early: bool) -> (f64, f64) {
        let mut v = x;
        for a in self.diff.iter_mut() {
            v = a.tick(v);
        }
        self.mod_phase += self.mod_inc;
        if self.mod_phase >= 1.0 {
            self.mod_phase -= 1.0;
        }
        let mut o = [0.0; FDN_N];
        for (i, oi) in o.iter_mut().enumerate() {
            let d = if self.mod_depth > 0.0 && i < 4 {
                let ph = 2.0 * PI * (self.mod_phase + i as f64 * 0.25);
                self.len[i] + self.mod_depth * (1.0 + ph.sin())
            } else {
                self.len[i]
            };
            *oi = self.abs[i].tick(self.lines[i].frac(d));
        }
        let s = o.iter().sum::<f64>() * (2.0 / FDN_N as f64);
        for i in 0..FDN_N {
            let input = if i % 2 == 0 { v } else { -v };
            self.lines[i].push(o[i] - s + input * 0.5);
        }
        let mut l = 0.0;
        let mut r = 0.0;
        for i in 0..FDN_N {
            l += OUT_L[i] * o[i];
            r += OUT_R[i] * o[i];
        }
        let k = 1.0 / (FDN_N as f64).sqrt();
        l *= k;
        r *= k;
        if early {
            self.er.push(x);
            for (d, gl, gr) in &self.er_taps {
                let t = self.er.tap(*d);
                l += gl * t;
                r += gr * t;
            }
        }
        (l, r)
    }

    fn clear(&mut self) {
        self.lines.iter_mut().for_each(Line::clear);
        self.diff.iter_mut().for_each(|a| a.line.clear());
        self.er.clear();
        self.abs.iter_mut().for_each(|a| a.y = 0.0);
        self.mod_phase = 0.0;
    }
}

/// Dattorro's plate (J. Dattorro, "Effect Design Part 1", JAES 1997), delays scaled from 29761 Hz.
#[derive(Clone, Default)]
struct Plate {
    bw: OnePole,
    diff: Vec<Allpass>,
    ap1: [Allpass; 2],
    d1: [Line; 2],
    damp: [OnePole; 2],
    ap2: [Allpass; 2],
    d2: [Line; 2],
    len: [[f64; 4]; 2],
    g: [[f64; 2]; 2],
    fb: [f64; 2],
    phase: f64,
    inc: f64,
    exc: f64,
    s: f64,
}

impl Plate {
    fn prepare(&mut self, sr: f64) {
        let s = sr / 29761.0;
        self.s = s;
        let n = |x: f64| (x * s).round() as usize;
        self.bw = OnePole { a: 1.0 - 0.9995, y: 0.0 };
        self.diff = [(142.0, 0.75), (107.0, 0.75), (379.0, 0.625), (277.0, 0.625)].iter().map(|(l, g)| Allpass::new(n(*l), *g)).collect();
        self.ap1 = [Allpass::new(n(672.0) + n(32.0), -0.7), Allpass::new(n(908.0) + n(32.0), -0.7)];
        self.d1 = [Line::new(n(4453.0)), Line::new(n(4217.0))];
        self.ap2 = [Allpass::new(n(1800.0), 0.5), Allpass::new(n(2656.0), 0.5)];
        self.d2 = [Line::new(n(3720.0)), Line::new(n(3163.0))];
        self.len = [[672.0 * s, 4453.0 * s, 1800.0 * s, 3720.0 * s], [908.0 * s, 4217.0 * s, 2656.0 * s, 3163.0 * s]];
        self.damp = [OnePole::lowpass(9000.0, sr), OnePole::lowpass(9000.0, sr)];
        self.inc = 1.0 / sr;
        self.exc = 16.0 * s;
    }

    fn configure(&mut self, rt: f64, sr: f64) {
        for h in 0..2 {
            let seg1 = (self.len[h][0] + self.len[h][1]) / sr;
            let seg2 = (self.len[h][2] + self.len[h][3]) / sr;
            self.g[h] = [10f64.powf(-3.0 * seg1 / rt), 10f64.powf(-3.0 * seg2 / rt)];
        }
    }

    #[inline]
    fn tick(&mut self, x: f64) -> (f64, f64) {
        let mut v = self.bw.tick(x);
        for a in self.diff.iter_mut() {
            v = a.tick(v);
        }
        self.phase += self.inc;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
        let fb = self.fb;
        for h in 0..2 {
            let ph = 2.0 * PI * (self.phase + h as f64 * 0.25);
            let m = self.len[h][0] + self.exc * (1.0 + ph.sin()) * 0.5;
            let a = self.ap1[h].tick_mod(v + fb[1 - h], m);
            let d1 = self.d1[h].tap(self.len[h][1] as usize);
            self.d1[h].push(a);
            let b = self.damp[h].tick(d1) * self.g[h][0];
            let c = self.ap2[h].tick(b);
            let d2 = self.d2[h].tap(self.len[h][3] as usize);
            self.d2[h].push(c);
            self.fb[h] = d2 * self.g[h][1];
        }
        let s = self.s;
        let t = |line: &Line, x: f64| line.tap((x * s) as usize);
        let ta = |ap: &Allpass, x: f64| ap.line.tap((x * s) as usize);
        let l = t(&self.d1[1], 266.0) + t(&self.d1[1], 2974.0) - ta(&self.ap2[1], 1913.0) + t(&self.d2[1], 1996.0) - t(&self.d1[0], 1990.0) - ta(&self.ap2[0], 187.0) - t(&self.d2[0], 1066.0);
        let r = t(&self.d1[0], 353.0) + t(&self.d1[0], 3627.0) - ta(&self.ap2[0], 1228.0) + t(&self.d2[0], 2673.0) - t(&self.d1[1], 2111.0) - ta(&self.ap2[1], 335.0) - t(&self.d2[1], 121.0);
        (l * 0.6, r * 0.6)
    }

    fn clear(&mut self) {
        self.bw.y = 0.0;
        self.diff.iter_mut().for_each(|a| a.line.clear());
        for h in 0..2 {
            self.ap1[h].line.clear();
            self.ap2[h].line.clear();
            self.d1[h].clear();
            self.d2[h].clear();
            self.damp[h].y = 0.0;
        }
        self.fb = [0.0; 2];
        self.phase = 0.0;
    }
}

const SPRING_STAGES: usize = 14;
const SPRING_K: usize = 2;

#[derive(Clone, Copy, Default)]
struct Stretched {
    x: [f64; SPRING_K],
    y: [f64; SPRING_K],
    i: usize,
}

impl Stretched {
    #[inline]
    fn tick(&mut self, a: f64, x: f64) -> f64 {
        let xk = self.x[self.i];
        let yk = self.y[self.i];
        let y = flush(a * x + xk - a * yk);
        self.x[self.i] = x;
        self.y[self.i] = y;
        self.i = (self.i + 1) % SPRING_K;
        y
    }
}

/// Two-spring tank: each spring is a delay loop with a cascade of stretched first-order allpasses
/// (after Välimäki, Parker and Abel, "Parametric spring reverberation effect", JAES 2010) for the chirps.
#[derive(Clone, Default)]
struct Spring {
    lines: [Line; 2],
    len: [f64; 2],
    disp: [[Stretched; SPRING_STAGES]; 2],
    lp: [OnePole; 2],
    hp_in: f64,
    hp_y: f64,
    hp_x: f64,
    lp_in: OnePole,
    g: [f64; 2],
    sr: f64,
    phase: f64,
}

impl Spring {
    fn prepare(&mut self, sr: f64) {
        self.sr = sr;
        self.len = [0.0337 * sr, 0.0412 * sr];
        self.lines = [Line::new(self.len[0] as usize + 64), Line::new(self.len[1] as usize + 64)];
        self.lp = [OnePole::lowpass(4200.0, sr), OnePole::lowpass(3800.0, sr)];
        self.lp_in = OnePole::lowpass(5500.0, sr);
        self.hp_in = (-2.0 * PI * 180.0 / sr).exp();
    }

    fn configure(&mut self, rt: f64) {
        for s in 0..2 {
            self.g[s] = 10f64.powf(-3.0 * self.len[s] / self.sr / rt);
        }
    }

    #[inline]
    fn tick(&mut self, x: f64) -> (f64, f64) {
        self.hp_y = flush(self.hp_in * (self.hp_y + x - self.hp_x));
        self.hp_x = x;
        let v = self.lp_in.tick(self.hp_y);
        self.phase += 0.7 / self.sr;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
        }
        let mut o = [0.0; 2];
        for s in 0..2 {
            let wob = 1.0 + 0.0015 * (2.0 * PI * (self.phase + 0.5 * s as f64)).sin();
            let d = self.lines[s].frac(self.len[s] * wob);
            let mut c = d;
            for st in self.disp[s].iter_mut() {
                c = st.tick(0.62, c);
            }
            let c = self.lp[s].tick(c);
            self.lines[s].push(v + self.g[s] * c);
            o[s] = c;
        }
        (o[0] + 0.35 * o[1], o[1] + 0.35 * o[0])
    }

    fn clear(&mut self) {
        self.lines.iter_mut().for_each(Line::clear);
        self.disp = [[Stretched::default(); SPRING_STAGES]; 2];
        self.lp.iter_mut().for_each(|p| p.y = 0.0);
        self.lp_in.y = 0.0;
        self.hp_x = 0.0;
        self.hp_y = 0.0;
        self.phase = 0.0;
    }
}

/// Algorithmic reverb engine: spring, Dattorro plate, or an 8-line FDN for room, hall and ambient.
#[derive(Clone, Default)]
pub struct Tank {
    space: Option<Space>,
    rt: f64,
    fdn: Fdn,
    plate: Plate,
    spring: Spring,
    sr: f64,
}

impl Tank {
    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.fdn.prepare(self.sr);
        self.plate.prepare(self.sr);
        self.spring.prepare(self.sr);
        self.space = None;
    }

    pub fn configure(&mut self, space: Space, rt: f64) {
        let rt = rt.clamp(0.1, 60.0);
        let rt = match space {
            Space::Spring => inverse(&SPRING_RT, rt),
            Space::Plate => inverse(&PLATE_RT, rt),
            _ => rt,
        };
        if self.space == Some(space) && (rt - self.rt).abs() < 1e-4 * rt {
            return;
        }
        if self.space != Some(space) {
            self.clear();
        }
        self.space = Some(space);
        self.rt = rt;
        match space {
            Space::Spring => self.spring.configure(rt),
            Space::Plate => self.plate.configure(rt, self.sr),
            _ => self.fdn.configure(space, rt),
        }
    }

    #[inline]
    pub fn tick(&mut self, x: f64) -> (f64, f64) {
        match self.space {
            Some(Space::Spring) => self.spring.tick(x),
            Some(Space::Plate) => self.plate.tick(x),
            Some(Space::Room) => self.fdn.tick(x, true),
            Some(_) => self.fdn.tick(x, false),
            None => (0.0, 0.0),
        }
    }

    pub fn clear(&mut self) {
        self.fdn.clear();
        self.plate.clear();
        self.spring.clear();
    }

    pub fn rt(&self) -> f64 {
        self.rt
    }
}
