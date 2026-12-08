//! Offline band-limited resampling (Kaiser-windowed sinc, linear phase, aligned so sample 0 stays at time 0).
//! Used for impulse responses and player files, never on the audio thread.

const OVERSAMPLE: usize = 512;
const HALF_TAPS: f64 = 32.0;
const BETA: f64 = 9.0;

fn bessel_i0(x: f64) -> f64 {
    let (mut sum, mut term) = (1.0, 1.0);
    let q = x * x / 4.0;
    for k in 1..64 {
        term *= q / (k * k) as f64;
        sum += term;
        if term < sum * 1e-17 {
            break;
        }
    }
    sum
}

/// Resamples one channel from `from` Hz to `to` Hz.
pub fn resample(x: &[f32], from: f64, to: f64) -> Vec<f32> {
    if x.is_empty() || (from - to).abs() < 1e-6 {
        return x.to_vec();
    }
    let ratio = to / from;
    let scale = ratio.min(1.0);
    let half = HALF_TAPS / scale;
    let cutoff = 0.5 * scale * 0.92;
    let len = (half * OVERSAMPLE as f64).ceil() as usize + 2;
    let i0b = bessel_i0(BETA);
    let table: Vec<f64> = (0..len)
        .map(|n| {
            let d = n as f64 / OVERSAMPLE as f64;
            let r = d / half;
            if r > 1.0 {
                return 0.0;
            }
            let w = bessel_i0(BETA * (1.0 - r * r).sqrt()) / i0b;
            let a = 2.0 * cutoff * d;
            let sinc = if a.abs() < 1e-12 { 1.0 } else { (std::f64::consts::PI * a).sin() / (std::f64::consts::PI * a) };
            2.0 * cutoff * sinc * w
        })
        .collect();
    let kernel = |d: f64| -> f64 {
        let p = d.abs() * OVERSAMPLE as f64;
        let i = p as usize;
        if i + 1 >= table.len() {
            return 0.0;
        }
        let f = p - i as f64;
        table[i] + f * (table[i + 1] - table[i])
    };
    let out_len = (x.len() as f64 * ratio - 1e-6).ceil() as usize;
    let mut y = Vec::with_capacity(out_len);
    for j in 0..out_len {
        let t = j as f64 / ratio;
        let lo = (t - half).ceil().max(0.0) as usize;
        let hi = ((t + half).floor() as usize).min(x.len() - 1);
        let mut acc = 0.0;
        for (i, &v) in x.iter().enumerate().take(hi + 1).skip(lo) {
            acc += v as f64 * kernel(t - i as f64);
        }
        y.push(acc as f32);
    }
    y
}
