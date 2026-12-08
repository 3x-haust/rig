pub fn db_to_gain(db: f64) -> f64 {
    10f64.powf(db / 20.0)
}

pub fn gain_to_db(g: f64) -> f64 {
    20.0 * g.max(1e-9).log10()
}

pub fn clamp(v: f64, lo: f64, hi: f64) -> f64 {
    v.max(lo).min(hi)
}

pub fn exp_map(lo: f64, hi: f64, t: f64) -> f64 {
    lo * (hi / lo).powf(clamp(t, 0.0, 1.0))
}

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Taper {
    A,
    B,
    C,
}

pub fn taper(t: f64, kind: Taper, mid: f64) -> f64 {
    let x = clamp(t, 0.0, 1.0);
    if kind == Taper::B {
        return x;
    }
    let s = 1.0 / clamp(mid, 0.01, 0.49) - 1.0;
    let b = s * s;
    let a = |u: f64| (b.powf(u) - 1.0) / (b - 1.0);
    match kind {
        Taper::A => a(x),
        _ => 1.0 - a(1.0 - x),
    }
}

pub fn taper_a(t: f64) -> f64 {
    taper(t, Taper::A, 0.15)
}

pub const LEVEL_MID: f64 = 0.18;

pub fn level_taper(t: f64) -> f64 {
    taper(t, Taper::A, LEVEL_MID) / LEVEL_MID
}

pub fn opamp_gain(t: f64, r_min: f64, r_pot: f64, r_ground: f64, kind: Taper, mid: f64) -> f64 {
    1.0 + (r_min + r_pot * taper(t, kind, mid)) / r_ground
}

pub fn rc_corner(r: f64, c: f64) -> f64 {
    1.0 / (2.0 * std::f64::consts::PI * r * c)
}

pub fn rc_sweep(f_lo: f64, f_hi: f64, t: f64) -> f64 {
    f_hi / (1.0 + (f_hi / f_lo - 1.0) * clamp(t, 0.0, 1.0))
}

#[inline]
pub fn flush(x: f64) -> f64 {
    if x.abs() < 1e-30 {
        0.0
    } else {
        x
    }
}
