//! Loopback round-trip measurement: play log chirps, record the input, find the lag by cross-correlation.

use realfft::RealFftPlanner;

const REPEATS: usize = 5;

pub struct Probe {
    sample_rate: f32,
    chirp: Vec<f32>,
    gap: usize,
    level: f32,
    record: Vec<f32>,
    pos: usize,
}

impl Probe {
    /// `level` is the chirp peak (linear). About 2.3 s long.
    pub fn new(sample_rate: f32, level: f32) -> Probe {
        let len = (sample_rate * 0.1) as usize;
        let (f0, f1) = (200.0f64, 8000.0f64.min(sample_rate as f64 * 0.4));
        let dur = len as f64 / sample_rate as f64;
        let k = (f1 / f0).ln();
        let chirp = (0..len)
            .map(|i| {
                let t = i as f64 / sample_rate as f64;
                let phase = 2.0 * std::f64::consts::PI * f0 * dur / k * ((t / dur * k).exp() - 1.0);
                let w = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i as f64 / (len - 1) as f64).cos();
                (phase.sin() * w) as f32
            })
            .collect();
        let gap = (sample_rate * 0.4) as usize;
        Probe { sample_rate, chirp, gap, level, record: vec![0.0; gap * REPEATS + (sample_rate * 0.3) as usize], pos: 0 }
    }

    pub(crate) fn run(&mut self, input: &[f32], out_l: &mut [f32], out_r: &mut [f32]) {
        for i in 0..input.len() {
            if self.pos >= self.record.len() {
                break;
            }
            self.record[self.pos] = input[i];
            let k = self.pos % self.gap;
            let s = if self.pos < self.gap * REPEATS && k < self.chirp.len() { self.chirp[k] * self.level } else { 0.0 };
            out_l[i] = s;
            out_r[i] = s;
            self.pos += 1;
        }
    }

    pub(crate) fn done(&self) -> bool {
        self.pos >= self.record.len()
    }

    pub fn recording(&self) -> &[f32] {
        &self.record
    }

    /// Round trip in samples (output sample index to input sample index), if the chirps were heard consistently.
    pub fn analyze(&self) -> Result<usize, String> {
        let n = (self.record.len() + self.chirp.len()).next_power_of_two();
        let mut planner = RealFftPlanner::<f64>::new();
        let fwd = planner.plan_fft_forward(n);
        let inv = planner.plan_fft_inverse(n);
        let mut a = vec![0.0f64; n];
        let mut b = vec![0.0f64; n];
        for (d, s) in a.iter_mut().zip(&self.record) {
            *d = *s as f64;
        }
        for (d, s) in b.iter_mut().zip(&self.chirp) {
            *d = *s as f64;
        }
        let mut fa = fwd.make_output_vec();
        let mut fb = fwd.make_output_vec();
        fwd.process(&mut a, &mut fa).map_err(|e| e.to_string())?;
        fwd.process(&mut b, &mut fb).map_err(|e| e.to_string())?;
        for (p, q) in fa.iter_mut().zip(&fb) {
            *p *= q.conj();
        }
        let mut c = vec![0.0f64; n];
        inv.process(&mut fa, &mut c).map_err(|e| e.to_string())?;

        let max_lag = self.gap - self.chirp.len();
        let mut sum = vec![0.0f64; max_lag];
        let mut lags = Vec::new();
        for k in 0..REPEATS {
            let window = &c[k * self.gap..k * self.gap + max_lag];
            for (s, v) in sum.iter_mut().zip(window) {
                *s += v;
            }
            lags.push(window.iter().enumerate().fold((0, 0.0f64), |m, (i, v)| if v.abs() > m.1 { (i, v.abs()) } else { m }).0);
        }
        let (at, peak) = sum.iter().enumerate().fold((0, 0.0f64), |m, (i, v)| if v.abs() > m.1 { (i, v.abs()) } else { m });
        let mut mags: Vec<f64> = sum.iter().map(|v| v.abs()).collect();
        mags.sort_by(|x, y| x.partial_cmp(y).unwrap());
        let floor = mags[mags.len() / 2].max(1e-30);
        if peak / floor < 12.0 {
            return Err(format!("chirp not found in the input (peak/noise {:.1}): check the loopback cable, input channel and output volume", peak / floor));
        }
        let tol = (self.sample_rate * 0.001) as usize;
        let agree = lags.iter().filter(|l| l.abs_diff(at) <= tol).count();
        if agree < 2 {
            return Err(format!("inconsistent loopback lags {lags:?} (combined peak at {at})"));
        }
        let mid = at;
        Ok(mid)
    }
}
