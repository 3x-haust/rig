//! Input → output hand-off when input and output run in separate callbacks: a lock-free ring, and for
//! devices on different clocks an adaptive resampler that holds the ring at its settled fill level.

use std::sync::atomic::{AtomicU32, AtomicU64, Ordering};
use std::sync::Arc;

use crate::meters::AtomicF32;

#[derive(Default)]
pub(crate) struct BridgeStats {
    pub underruns: AtomicU64,
    pub overruns: AtomicU64,
    /// Mean frames waiting in the ring when the output callback starts.
    pub fill: AtomicF32,
    /// Current read/write ratio (1.0 without drift correction).
    pub ratio: AtomicF32,
    /// Largest input callback seen, in frames.
    pub in_chunk: AtomicU32,
    /// Input callbacks so far.
    pub pushes: AtomicU64,
    /// Frames the reader keeps in reserve beyond one input callback (grows after underruns).
    pub reserve: AtomicU32,
}

pub(crate) struct BridgeWriter {
    tx: rtrb::Producer<f32>,
    stats: Arc<BridgeStats>,
}

impl BridgeWriter {
    #[inline]
    pub fn push(&mut self, mono: &[f32]) {
        self.stats.in_chunk.fetch_max(mono.len() as u32, Ordering::Relaxed);
        self.stats.pushes.fetch_add(1, Ordering::Relaxed);
        let n = mono.len().min(self.tx.slots());
        if n < mono.len() {
            self.stats.overruns.fetch_add(1, Ordering::Relaxed);
        }
        if let Ok(mut chunk) = self.tx.write_chunk_uninit(n) {
            let (a, b) = chunk.as_mut_slices();
            let split = a.len();
            for (d, s) in a.iter_mut().zip(&mono[..split]) {
                d.write(*s);
            }
            for (d, s) in b.iter_mut().zip(&mono[split..n]) {
                d.write(*s);
            }
            unsafe { chunk.commit_all() };
        }
    }
}

pub(crate) struct BridgeReader {
    rx: rtrb::Consumer<f32>,
    stats: Arc<BridgeStats>,
    drift: bool,
    target: usize,
    reserve: usize,
    max_reserve: usize,
    primed: bool,
    avg: f64,
    settle_left: u32,
    settle_sum: f64,
    settle_n: u32,
    setpoint: Option<f64>,
    integral: f64,
    ratio: f64,
    hist: [f32; 4],
    frac: f64,
    fade: usize,
}

/// Input callbacks to wait for before the first output pull, so start-up bursts settle first.
const WARMUP_PUSHES: u64 = 4;

/// `target`: frames to keep waiting after each pull, besides one input callback's worth (so the two
/// callbacks can drift past each other); more is added after each underrun, up to a quarter of the ring.
pub(crate) fn bridge(capacity: usize, target: usize, drift: bool) -> (BridgeWriter, BridgeReader, Arc<BridgeStats>) {
    let (tx, rx) = rtrb::RingBuffer::new(capacity);
    let stats = Arc::new(BridgeStats::default());
    stats.ratio.store(1.0);
    stats.reserve.store(target as u32, Ordering::Relaxed);
    (
        BridgeWriter { tx, stats: stats.clone() },
        BridgeReader {
            rx,
            stats: stats.clone(),
            drift,
            target,
            reserve: target,
            max_reserve: capacity / 4,
            primed: false,
            avg: 0.0,
            settle_left: 0,
            settle_sum: 0.0,
            settle_n: 0,
            setpoint: None,
            integral: 0.0,
            ratio: 1.0,
            hist: [0.0; 4],
            frac: 0.0,
            fade: FADE,
        },
        stats,
    )
}

impl BridgeReader {
    #[inline]
    fn pop(&mut self) -> Option<f32> {
        self.rx.pop().ok()
    }

    fn unprime(&mut self, n: usize) {
        self.primed = false;
        self.setpoint = None;
        self.integral = 0.0;
        self.ratio = 1.0;
        self.reserve = (self.reserve + n.max(32)).min(self.max_reserve);
        self.stats.reserve.store(self.reserve as u32, Ordering::Relaxed);
        self.stats.underruns.fetch_add(1, Ordering::Relaxed);
    }

    /// Frames to leave in the ring after a pull: one input callback (when the sides differ) plus the reserve.
    fn keep(&self) -> usize {
        let chunk = if self.target == 0 && self.reserve == 0 { 0 } else { self.stats.in_chunk.load(Ordering::Relaxed) as usize };
        chunk + self.reserve
    }

    /// Fills `out` with the next input frames (silence until primed or on underrun).
    pub fn pull(&mut self, out: &mut [f32]) {
        let n = out.len();
        let avail = self.rx.slots();
        if !self.primed {
            let keep = self.keep();
            if avail < keep + n || self.stats.pushes.load(Ordering::Relaxed) < WARMUP_PUSHES {
                out.fill(0.0);
                return;
            }
            let extra = avail - (keep + n);
            if extra > 0 {
                if let Ok(c) = self.rx.read_chunk(extra) {
                    c.commit_all();
                }
            }
            self.primed = true;
            self.avg = (keep + n) as f64;
            self.settle_left = 200;
            self.settle_sum = 0.0;
            self.settle_n = 0;
            self.hist = [0.0; 4];
            self.frac = 0.0;
            self.fade = 0;
        }
        let avail = self.rx.slots() as f64;
        self.avg += (avail - self.avg) * 0.02;
        self.stats.fill.store(self.avg as f32);

        if !self.drift {
            let have = self.rx.slots();
            if have < n {
                out.fill(0.0);
                self.unprime(n);
                return;
            }
            if let Ok(c) = self.rx.read_chunk(n) {
                let (a, b) = c.as_slices();
                out[..a.len()].copy_from_slice(a);
                out[a.len()..].copy_from_slice(b);
                c.commit_all();
            }
            self.fade_in(out);
            let keep = self.keep();
            if have > keep + 4 * n + 256 {
                let drop = have - (keep + 2 * n);
                if let Ok(c) = self.rx.read_chunk(drop) {
                    c.commit_all();
                }
                self.stats.overruns.fetch_add(1, Ordering::Relaxed);
            }
            return;
        }

        if self.settle_left > 0 {
            self.settle_left -= 1;
            self.settle_sum += avail;
            self.settle_n += 1;
            if self.settle_left == 0 {
                self.setpoint = Some(self.settle_sum / self.settle_n as f64);
            }
        }
        if let Some(sp) = self.setpoint {
            let err = self.avg - sp;
            // PI loop on the fill level, critically damped with a ~5 s time constant.
            self.integral = (self.integral + err * n as f64 * 2e-11).clamp(-2e-3, 2e-3);
            self.ratio = (1.0 + err * 1e-5 + self.integral).clamp(0.995, 1.005);
            self.stats.ratio.store(self.ratio as f32);
        }
        for i in 0..n {
            let [y0, y1, y2, y3] = self.hist;
            let t = self.frac as f32;
            let c1 = 0.5 * (y2 - y0);
            let c2 = y0 - 2.5 * y1 + 2.0 * y2 - 0.5 * y3;
            let c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
            out[i] = ((c3 * t + c2) * t + c1) * t + y1;
            self.frac += self.ratio;
            while self.frac >= 1.0 {
                self.frac -= 1.0;
                let Some(next) = self.pop() else {
                    self.unprime(n);
                    fade_out(&mut out[i..]);
                    return;
                };
                self.hist = [self.hist[1], self.hist[2], self.hist[3], next];
            }
        }
        self.fade_in(out);
    }

    fn fade_in(&mut self, out: &mut [f32]) {
        for o in out.iter_mut() {
            if self.fade >= FADE {
                return;
            }
            *o *= self.fade as f32 / FADE as f32;
            self.fade += 1;
        }
    }
}

/// Samples to fade over when the bridge runs dry or comes back, instead of a step.
const FADE: usize = 48;

fn fade_out(out: &mut [f32]) {
    let from = out.first().copied().unwrap_or(0.0);
    for (k, o) in out.iter_mut().enumerate() {
        *o = from * (1.0 - k as f32 / FADE as f32).max(0.0);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Run {
        stats: Arc<BridgeStats>,
        fill: (f64, f64),
        mean_ratio: f64,
        worst_ratio: f64,
    }

    fn run(ppm: f64, seconds: f64) -> Run {
        let (mut w, mut r, stats) = bridge(16384, 96, true);
        let n = 64;
        let input_rate = 48000.0 * (1.0 + ppm * 1e-6);
        let mut produced = 0.0f64;
        let mut phase = 0.0f64;
        let mut t_in = 0usize;
        let mut out = vec![0.0f32; n];
        let blocks = (seconds * 48000.0 / n as f64) as usize;
        let (mut lo, mut hi) = (f64::MAX, 0.0f64);
        let (mut sum, mut count, mut worst) = (0.0f64, 0.0f64, 0.0f64);
        let want = 1.0 + ppm * 1e-6;
        for b in 0..blocks {
            produced += n as f64 * input_rate / 48000.0;
            while produced >= n as f64 {
                produced -= n as f64;
                let chunk: Vec<f32> = (0..n)
                    .map(|_| {
                        t_in += 1;
                        phase += 220.0 / input_rate;
                        (phase * std::f64::consts::TAU).sin() as f32
                    })
                    .collect();
                w.push(&chunk);
            }
            r.pull(&mut out);
            if b > blocks / 2 {
                let fill = r.rx.slots() as f64;
                lo = lo.min(fill);
                hi = hi.max(fill);
                let q = stats.ratio.load() as f64;
                sum += q;
                count += 1.0;
                worst = worst.max((q - want).abs());
            }
        }
        Run { stats, fill: (lo, hi), mean_ratio: sum / count, worst_ratio: worst }
    }

    #[test]
    fn drift_correction_tracks_clock_offsets() {
        for ppm in [-200.0, -50.0, 0.0, 100.0, 300.0] {
            let r = run(ppm, 180.0);
            let (lo, hi) = r.fill;
            assert_eq!(r.stats.underruns.load(Ordering::Relaxed), 0, "{ppm} ppm");
            assert_eq!(r.stats.overruns.load(Ordering::Relaxed), 0, "{ppm} ppm");
            assert!((r.mean_ratio - (1.0 + ppm * 1e-6)).abs() < 1e-5, "{ppm} ppm: mean ratio {}", r.mean_ratio);
            // Input arrives in whole chunks, so the fill the reader sees steps by up to a chunk as the two
            // callbacks slide past each other; the loop answers with a brief ratio change under 1e-3 (< 2 cents).
            assert!(r.worst_ratio < 1e-3, "{ppm} ppm: ratio strayed {}", r.worst_ratio);
            assert!(hi - lo < 200.0, "{ppm} ppm: fill wandered {lo}..{hi}");
        }
    }

    /// Two devices with different callback sizes, ±drift and a jittery input: after a start-up glitch
    /// or one late input callback the reserve grows to cover it, and then the bridge runs clean.
    #[test]
    fn mismatched_callbacks_settle_without_dropouts() {
        for (in_n, out_n, ppm) in [(512usize, 128usize, 250.0f64), (480, 64, -250.0), (64, 256, 120.0), (690, 128, -80.0)] {
            let target = out_n / 2 + 32;
            let (mut w, mut r, stats) = bridge(16384, target, true);
            let in_rate = 48000.0 * (1.0 + ppm * 1e-6);
            let mut out = vec![0.0f32; out_n];
            let chunk = vec![0.1f32; in_n];
            let (mut t, mut next_in, mut next_out) = (0.0f64, 0.0f64, 0.0f64);
            let mut seed = 0x9e37_79b9u32;
            let mut jitter = || {
                seed ^= seed << 13;
                seed ^= seed >> 17;
                seed ^= seed << 5;
                (seed as f64 / u32::MAX as f64 - 0.5) * 0.002
            };
            let late_at = 20.0;
            let mut late_done = false;
            let mut after_late = 0u64;
            while t < 120.0 {
                if next_in <= next_out {
                    t = next_in;
                    w.push(&chunk);
                    next_in += in_n as f64 / in_rate + jitter() * (in_n as f64 / in_rate);
                    if !late_done && t > late_at {
                        late_done = true;
                        next_in += 3.0 * in_n as f64 / in_rate;
                    }
                } else {
                    t = next_out;
                    r.pull(&mut out);
                    next_out += out_n as f64 / 48000.0;
                    if t > late_at + 5.0 && after_late == 0 {
                        after_late = stats.underruns.load(Ordering::Relaxed) + stats.overruns.load(Ordering::Relaxed);
                    }
                }
            }
            let total = stats.underruns.load(Ordering::Relaxed) + stats.overruns.load(Ordering::Relaxed);
            assert_eq!(total, after_late, "{in_n}->{out_n} @ {ppm} ppm: {} more dropouts after settling", total - after_late);
            assert!(stats.reserve.load(Ordering::Relaxed) as usize <= 16384 / 4);
        }
    }
}
