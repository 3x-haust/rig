use serde::{Deserialize, Serialize};
use std::f64::consts::PI;

pub const SR: f32 = 48000.0;
pub const PRE: usize = 12000;
pub const SINE_HZ: f64 = 250.0;
pub const STEP: usize = 9600;
pub const STEP_LEVELS: [f64; 9] = [-48.0, -42.0, -36.0, -30.0, -24.0, -18.0, -12.0, -6.0, 0.0];
pub const IMPULSE: f32 = 1e-3;
pub const SIGNALS: [&str; 6] = ["imp", "imp_long", "sines", "sweep", "di", "mod"];

fn secs(s: f64) -> usize {
    (s * SR as f64).round() as usize
}

pub fn signal(name: &str, di: &[f32]) -> Option<Vec<f32>> {
    let mut x = match name {
        "imp" => vec![0.0; PRE + secs(1.5)],
        "imp_long" => vec![0.0; PRE + secs(5.0)],
        "sines" => vec![0.0; PRE + STEP * STEP_LEVELS.len()],
        "sweep" => vec![0.0; PRE + secs(2.5)],
        "di" => vec![0.0; PRE + di.len() + secs(1.0)],
        "mod" => vec![0.0; PRE + secs(4.0)],
        _ => return None,
    };
    match name {
        "imp" | "imp_long" => x[PRE] = IMPULSE,
        "sines" => {
            for (k, db) in STEP_LEVELS.iter().enumerate() {
                let a = 10f64.powf(db / 20.0);
                for i in 0..STEP {
                    let n = k * STEP + i;
                    x[PRE + n] = (a * (2.0 * PI * SINE_HZ * n as f64 / SR as f64).sin()) as f32;
                }
            }
        }
        "sweep" => {
            let n = secs(2.0);
            let (f0, f1) = (20.0f64, 20000.0f64);
            let t = n as f64 / SR as f64;
            let k = (f1 / f0).ln();
            let a = 10f64.powf(-18.0 / 20.0);
            let fade = secs(0.01);
            for i in 0..n {
                let ti = i as f64 / SR as f64;
                let ph = 2.0 * PI * f0 * t / k * ((ti / t * k).exp() - 1.0);
                let w = (i.min(n - 1 - i) as f64 / fade as f64).min(1.0);
                x[PRE + i] = (a * w * ph.sin()) as f32;
            }
        }
        "di" => x[PRE..PRE + di.len()].copy_from_slice(di),
        "mod" => {
            let a = 10f64.powf(-18.0 / 20.0);
            for i in 0..secs(4.0) {
                x[PRE + i] = (a * (2.0 * PI * 500.0 * i as f64 / SR as f64).sin()) as f32;
            }
        }
        _ => {}
    }
    Some(x)
}

pub fn read_wav(bytes: &[u8]) -> Result<(u32, Vec<Vec<f32>>), String> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return Err("not a wav file".into());
    }
    let u16le = |i: usize| u16::from_le_bytes([bytes[i], bytes[i + 1]]);
    let u32le = |i: usize| u32::from_le_bytes([bytes[i], bytes[i + 1], bytes[i + 2], bytes[i + 3]]);
    let mut i = 12;
    let (mut fmt, mut ch, mut rate, mut bits) = (0u16, 0usize, 0u32, 0u16);
    while i + 8 <= bytes.len() {
        let id = &bytes[i..i + 4];
        let len = u32le(i + 4) as usize;
        let body = i + 8;
        if body + len > bytes.len() && id != b"data" {
            return Err("truncated chunk".into());
        }
        if id == b"fmt " {
            fmt = u16le(body);
            ch = u16le(body + 2) as usize;
            rate = u32le(body + 4);
            bits = u16le(body + 14);
            if fmt == 0xFFFE && len >= 26 {
                fmt = u16le(body + 24);
            }
        } else if id == b"data" {
            if ch == 0 {
                return Err("data before fmt".into());
            }
            let data = &bytes[body..(body + len).min(bytes.len())];
            let width = bits as usize / 8;
            let frames = data.len() / (width * ch);
            let mut out = vec![Vec::with_capacity(frames); ch];
            for f in 0..frames {
                for (c, o) in out.iter_mut().enumerate() {
                    let p = (f * ch + c) * width;
                    let s = &data[p..p + width];
                    let v = match (fmt, bits) {
                        (1, 16) => i16::from_le_bytes([s[0], s[1]]) as f32 / 32768.0,
                        (1, 24) => (i32::from_le_bytes([0, s[0], s[1], s[2]]) >> 8) as f32 / 8388608.0,
                        (1, 32) => i32::from_le_bytes([s[0], s[1], s[2], s[3]]) as f32 / 2147483648.0,
                        (3, 32) => f32::from_le_bytes([s[0], s[1], s[2], s[3]]),
                        _ => return Err(format!("unsupported wav format {fmt}/{bits}")),
                    };
                    o.push(v);
                }
            }
            return Ok((rate, out));
        }
        i = body + len + (len & 1);
    }
    Err("no data chunk".into())
}

pub fn write_wav16(x: &[f32], rate: u32) -> Vec<u8> {
    let mut b = Vec::with_capacity(44 + x.len() * 2);
    let len = (x.len() * 2) as u32;
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + len).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&len.to_le_bytes());
    for v in x {
        b.extend_from_slice(&((v.clamp(-1.0, 1.0) * 32767.0).round() as i16).to_le_bytes());
    }
    b
}

pub fn fft(re: &mut [f64], im: &mut [f64]) {
    let n = re.len();
    let mut j = 0;
    for i in 1..n {
        let mut bit = n >> 1;
        while j & bit != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j |= bit;
        if i < j {
            re.swap(i, j);
            im.swap(i, j);
        }
    }
    let mut len = 2;
    while len <= n {
        let ang = -2.0 * PI / len as f64;
        let (wr, wi) = (ang.cos(), ang.sin());
        for s in (0..n).step_by(len) {
            let (mut cr, mut ci) = (1.0, 0.0);
            for k in 0..len / 2 {
                let (a, b) = (s + k, s + k + len / 2);
                let tr = re[b] * cr - im[b] * ci;
                let ti = re[b] * ci + im[b] * cr;
                re[b] = re[a] - tr;
                im[b] = im[a] - ti;
                re[a] += tr;
                im[a] += ti;
                let t = cr * wr - ci * wi;
                ci = cr * wi + ci * wr;
                cr = t;
            }
        }
        len <<= 1;
    }
}

fn db(p: f64) -> f64 {
    10.0 * p.max(1e-30).log10()
}

fn rms(x: &[f32]) -> f64 {
    (x.iter().map(|v| (*v as f64) * (*v as f64)).sum::<f64>() / x.len().max(1) as f64).sqrt()
}

pub fn third_octaves() -> Vec<f64> {
    (-17..=13).map(|k| 1000.0 * 2f64.powf(k as f64 / 3.0)).collect()
}

fn sixth_octaves() -> Vec<f64> {
    (-33..=26).map(|k| 1000.0 * 2f64.powf(k as f64 / 6.0)).collect()
}

fn band_power(psd: &[f64], df: f64, centers: &[f64], width: f64) -> Vec<f64> {
    centers
        .iter()
        .map(|c| {
            let lo = c * 2f64.powf(-width / 2.0);
            let hi = c * 2f64.powf(width / 2.0);
            let (a, b) = (((lo / df).ceil() as usize).max(1), ((hi / df).floor() as usize).min(psd.len() - 1));
            let mut s = 0.0;
            let mut n = 0;
            for v in psd.iter().take(b + 1).skip(a) {
                s += v;
                n += 1;
            }
            if n == 0 {
                let k = ((c / df).round() as usize).min(psd.len() - 1);
                psd[k]
            } else {
                s / n as f64
            }
        })
        .collect()
}

fn welch(x: &[f32]) -> Vec<f64> {
    let n = 4096;
    let win: Vec<f64> = (0..n).map(|i| 0.5 - 0.5 * (2.0 * PI * i as f64 / n as f64).cos()).collect();
    let mut acc = vec![0.0; n / 2 + 1];
    let mut count = 0;
    let mut s = 0;
    while s + n <= x.len() {
        let mut re: Vec<f64> = (0..n).map(|i| x[s + i] as f64 * win[i]).collect();
        let mut im = vec![0.0; n];
        fft(&mut re, &mut im);
        for k in 0..=n / 2 {
            acc[k] += re[k] * re[k] + im[k] * im[k];
        }
        count += 1;
        s += n / 2;
    }
    for v in &mut acc {
        *v /= count.max(1) as f64;
    }
    acc
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Metrics {
    pub level_db: f64,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub bands: Vec<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub resp: Vec<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub steps: Vec<[f64; 4]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub env: Vec<f64>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub decay: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub echo_ms: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rate_hz: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mod_db: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub side_db: Option<f64>,
}

fn round(v: f64, k: f64) -> f64 {
    if v.is_finite() {
        (v * k).round() / k
    } else {
        v
    }
}

impl Metrics {
    pub fn rounded(mut self) -> Self {
        let r2 = |v: &mut f64| *v = round(*v, 100.0);
        r2(&mut self.level_db);
        self.bands.iter_mut().for_each(r2);
        self.resp.iter_mut().for_each(r2);
        self.env.iter_mut().for_each(r2);
        self.decay.iter_mut().for_each(|v| *v = round(*v, 1000.0));
        for s in &mut self.steps {
            s.iter_mut().for_each(r2);
        }
        self.echo_ms = self.echo_ms.map(|v| round(v, 100.0));
        self.rate_hz = self.rate_hz.map(|v| round(v, 1000.0));
        self.mod_db = self.mod_db.map(|v| round(v, 100.0));
        self.side_db = self.side_db.map(|v| round(v, 100.0));
        self
    }
}

pub fn mono(l: &[f32], r: &[f32]) -> Vec<f32> {
    l.iter().zip(r).map(|(a, b)| 0.5 * (a + b)).collect()
}

pub fn measure(name: &str, input: &[f32], l: &[f32], r: &[f32]) -> Metrics {
    let y = mono(l, r);
    let mut m = Metrics::default();
    let side: Vec<f32> = l.iter().zip(r).map(|(a, b)| 0.5 * (a - b)).collect();
    let ry = rms(&y[PRE..]);
    if ry > 0.0 {
        m.side_db = Some(20.0 * (rms(&side[PRE..]) / ry).max(1e-12).log10());
    }
    let ri = rms(&input[PRE..]).max(1e-30);
    m.level_db = 20.0 * (ry / ri).max(1e-12).log10();
    match name {
        "imp" | "imp_long" => {
            let h: Vec<f64> = y[PRE..].iter().map(|v| *v as f64 / IMPULSE as f64).collect();
            let n = h.len().next_power_of_two();
            let mut re = h.clone();
            re.resize(n, 0.0);
            let mut im = vec![0.0; n];
            fft(&mut re, &mut im);
            let psd: Vec<f64> = (0..=n / 2).map(|k| re[k] * re[k] + im[k] * im[k]).collect();
            let df = SR as f64 / n as f64;
            m.resp = band_power(&psd, df, &sixth_octaves(), 1.0 / 6.0).into_iter().map(db).collect();
            if name == "imp_long" {
                m.decay = decay_times(&h);
                m.echo_ms = first_echo(&h);
            }
        }
        "sines" => {
            for (k, lvl) in STEP_LEVELS.iter().enumerate() {
                let s = PRE + k * STEP + STEP / 2;
                let seg = &y[s..s + STEP / 2];
                let amp = |h: f64| {
                    let (mut c, mut d) = (0.0, 0.0);
                    for (i, v) in seg.iter().enumerate() {
                        let ph = 2.0 * PI * h * SINE_HZ * (s - PRE + i) as f64 / SR as f64;
                        c += *v as f64 * ph.cos();
                        d += *v as f64 * ph.sin();
                    }
                    2.0 * (c * c + d * d).sqrt() / seg.len() as f64
                };
                let a1 = amp(1.0);
                let hs: Vec<f64> = (2..=9).map(|h| amp(h as f64)).collect();
                let thd = (hs.iter().map(|v| v * v).sum::<f64>()).sqrt();
                let g = 20.0 * (a1.max(1e-12)).log10() - lvl;
                let rel = |v: f64| 20.0 * (v.max(1e-12) / a1.max(1e-12)).log10();
                m.steps.push([g, rel(hs[0]), rel(hs[1]), rel(thd)]);
            }
        }
        "sweep" => {
            let psd = welch(&y[PRE..]);
            let df = SR as f64 / 4096.0;
            m.bands = band_power(&psd, df, &third_octaves(), 1.0 / 3.0).into_iter().map(db).collect();
        }
        "di" => {
            let psd = welch(&y[PRE..]);
            let df = SR as f64 / 4096.0;
            m.bands = band_power(&psd, df, &third_octaves(), 1.0 / 3.0).into_iter().map(db).collect();
            let f = secs(0.02);
            m.env = y[PRE..].chunks(f).filter(|c| c.len() == f).map(|c| 20.0 * rms(c).max(1e-7).log10()).collect();
        }
        "mod" => {
            let (rate, depth) = mod_rate(&y[PRE + secs(0.5)..]);
            m.rate_hz = rate;
            m.mod_db = Some(depth);
            let f = secs(0.005);
            m.env = y[PRE..].chunks(f).filter(|c| c.len() == f).map(|c| 20.0 * rms(c).max(1e-7).log10()).collect();
        }
        _ => {}
    }
    m
}

fn bandpass_octave(h: &[f64], fc: f64) -> Vec<f64> {
    let w0 = 2.0 * PI * fc / SR as f64;
    let q = 1.414;
    let alpha = w0.sin() / (2.0 * q);
    let a0 = 1.0 + alpha;
    let (b0, b2) = (alpha / a0, -alpha / a0);
    let (a1, a2) = (-2.0 * w0.cos() / a0, (1.0 - alpha) / a0);
    let mut out = h.to_vec();
    for _ in 0..2 {
        let (mut s1, mut s2) = (0.0, 0.0);
        for v in out.iter_mut() {
            let x = *v;
            let y = b0 * x + s1;
            s1 = -a1 * y + s2;
            s2 = b2 * x - a2 * y;
            *v = y;
        }
    }
    out
}

fn decay_times(h: &[f64]) -> Vec<f64> {
    [250.0, 500.0, 1000.0, 2000.0, 4000.0]
        .iter()
        .map(|fc| {
            let b = bandpass_octave(h, *fc);
            let mut edc = vec![0.0; b.len() + 1];
            for i in (0..b.len()).rev() {
                edc[i] = edc[i + 1] + b[i] * b[i];
            }
            let total = edc[0];
            if total <= 0.0 {
                return 0.0;
            }
            let at = |lvl: f64| edc.iter().position(|e| 10.0 * (e / total).max(1e-30).log10() <= lvl);
            match (at(-5.0), at(-25.0)) {
                (Some(a), Some(b)) if b > a => 3.0 * (b - a) as f64 / SR as f64,
                _ => 0.0,
            }
        })
        .collect()
}

fn first_echo(h: &[f64]) -> Option<f64> {
    let f = 48;
    let env: Vec<f64> = h.chunks(f).map(|c| c.iter().map(|v| v * v).sum::<f64>()).collect();
    let peak = env.iter().cloned().fold(0.0, f64::max);
    if peak <= 0.0 {
        return None;
    }
    let skip = 1 + (secs(0.004) / f);
    let mut best = None;
    for i in skip..env.len().saturating_sub(1) {
        if env[i] > 0.05 * peak && env[i] >= env[i - 1] && env[i] >= env[i + 1] && env[skip..i].iter().all(|v| *v < 0.05 * peak) {
            let s = (i * f..(i + 1) * f).max_by(|a, b| h[*a].abs().partial_cmp(&h[*b].abs()).unwrap()).unwrap();
            best = Some(s as f64 * 1000.0 / SR as f64);
            break;
        }
    }
    best
}

fn mod_rate(y: &[f32]) -> (Option<f64>, f64) {
    let f = secs(0.005);
    let env: Vec<f64> = y.chunks(f).filter(|c| c.len() == f).map(|c| 20.0 * rms(c).max(1e-7).log10()).collect();
    let zc = zero_cross_freq(y, f);
    let pick = |seq: &[f64]| -> (Option<f64>, f64) {
        if seq.len() < 40 {
            return (None, 0.0);
        }
        let mean = seq.iter().sum::<f64>() / seq.len() as f64;
        let d: Vec<f64> = seq.iter().map(|v| v - mean).collect();
        let var = d.iter().map(|v| v * v).sum::<f64>() / d.len() as f64;
        let depth = var.sqrt();
        if var < 1e-6 {
            return (None, depth);
        }
        let n = d.len();
        let ac: Vec<f64> = (0..n / 2).map(|l| d[..n - l].iter().zip(&d[l..]).map(|(a, b)| a * b).sum::<f64>() / (n - l) as f64 / var).collect();
        let mut l = 1;
        while l < ac.len() && ac[l] > 0.0 {
            l += 1;
        }
        let mut best = None;
        let bv = 0.3;
        for k in l..ac.len().saturating_sub(1) {
            if ac[k] > bv && ac[k] >= ac[k - 1] && ac[k] >= ac[k + 1] {
                let (a, b, c) = (ac[k - 1], ac[k], ac[k + 1]);
                let off = 0.5 * (a - c) / (a - 2.0 * b + c);
                best = Some(k as f64 + if off.is_finite() { off } else { 0.0 });
                break;
            }
        }
        (best.map(|p| 1.0 / (p * 0.005)), depth)
    };
    let (ra, da) = pick(&env);
    let (rz, dz) = pick(&zc);
    if da >= 0.3 || rz.is_none() {
        (ra.or(rz), da)
    } else {
        (rz, dz)
    }
}

fn zero_cross_freq(y: &[f32], f: usize) -> Vec<f64> {
    let mut cross = Vec::new();
    for i in 1..y.len() {
        if y[i - 1] <= 0.0 && y[i] > 0.0 {
            let t = (i - 1) as f64 + (-y[i - 1] as f64) / ((y[i] - y[i - 1]) as f64);
            cross.push(t);
        }
    }
    let mut out = Vec::new();
    let mut k = 0;
    let frames = y.len() / f;
    for fr in 0..frames {
        let (a, b) = ((fr * f) as f64, ((fr + 1) * f) as f64);
        while k < cross.len() && cross[k] < a {
            k += 1;
        }
        let mut j = k;
        while j < cross.len() && cross[j] < b {
            j += 1;
        }
        if j > k + 1 {
            let per = (cross[j - 1] - cross[k]) / (j - 1 - k) as f64;
            out.push(1200.0 * (SR as f64 / per / 500.0).log2());
        } else if let Some(last) = out.last().cloned() {
            out.push(last);
        }
    }
    out
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Diff {
    pub level_db: f64,
    pub spectral_db: f64,
}

pub fn spectral_error(a: &[f64], b: &[f64], floor: f64) -> f64 {
    let pairs: Vec<(f64, f64)> = a.iter().zip(b).filter(|(x, y)| x.max(**y) > floor).map(|(x, y)| (*x, *y)).collect();
    if pairs.is_empty() {
        return 0.0;
    }
    let off = pairs.iter().map(|(x, y)| x - y).sum::<f64>() / pairs.len() as f64;
    (pairs.iter().map(|(x, y)| (x - y - off).powi(2)).sum::<f64>() / pairs.len() as f64).sqrt()
}
