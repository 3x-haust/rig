//! Pitch detection for the tuner: YIN with an FFT-computed difference function, run off the audio thread.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

use realfft::num_complex::Complex;
use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use serde::Serialize;

use crate::meters::AtomicF32;

const NAMES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const MIN_HZ: f32 = 28.0;
const MAX_HZ: f32 = 1500.0;
const THRESHOLD: f32 = 0.12;
const SILENCE_RMS: f32 = 0.002;

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TunerReading {
    pub hz: f32,
    /// MIDI note number of the nearest note.
    pub midi: i32,
    pub note: &'static str,
    pub octave: i32,
    /// Offset from the nearest note, -50..50.
    pub cents: f32,
    /// 0..1 periodicity confidence.
    pub clarity: f32,
}

impl TunerReading {
    pub fn from_hz(hz: f32, a4: f32, clarity: f32) -> TunerReading {
        let midi_f = 69.0 + 12.0 * (hz / a4).log2();
        let midi = midi_f.round() as i32;
        TunerReading {
            hz,
            midi,
            note: NAMES[midi.rem_euclid(12) as usize],
            octave: midi.div_euclid(12) - 1,
            cents: (midi_f - midi as f32) * 100.0,
            clarity,
        }
    }
}

/// Reusable YIN analyzer for frames of a fixed size.
pub struct Yin {
    sample_rate: f32,
    frame: usize,
    max_tau: usize,
    min_tau: usize,
    fwd: Arc<dyn RealToComplex<f64>>,
    inv: Arc<dyn ComplexToReal<f64>>,
    a: Vec<f64>,
    b: Vec<f64>,
    fa: Vec<Complex<f64>>,
    fb: Vec<Complex<f64>>,
    corr: Vec<f64>,
    d: Vec<f64>,
}

impl Yin {
    /// Frame long enough for two periods of a low B (~31 Hz) plus the lag range.
    pub fn new(sample_rate: f32) -> Yin {
        let max_tau = (sample_rate / MIN_HZ).ceil() as usize;
        let frame = 3 * max_tau;
        let size = (frame + frame).next_power_of_two();
        let mut planner = RealFftPlanner::<f64>::new();
        let fwd = planner.plan_fft_forward(size);
        let inv = planner.plan_fft_inverse(size);
        Yin {
            sample_rate,
            frame,
            max_tau,
            min_tau: ((sample_rate / MAX_HZ).floor() as usize).max(2),
            a: vec![0.0; size],
            b: vec![0.0; size],
            fa: fwd.make_output_vec(),
            fb: fwd.make_output_vec(),
            corr: vec![0.0; size],
            d: vec![0.0; max_tau + 2],
            fwd,
            inv,
        }
    }

    pub fn frame_len(&self) -> usize {
        self.frame
    }

    /// Fundamental in Hz and clarity for the last `frame_len()` samples of `x`, or None if aperiodic/silent.
    pub fn detect(&mut self, x: &[f32]) -> Option<(f32, f32)> {
        if x.len() < self.frame {
            return None;
        }
        let x = &x[x.len() - self.frame..];
        let rms = (x.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / x.len() as f64).sqrt();
        if rms < SILENCE_RMS as f64 {
            return None;
        }
        let mean = x.iter().map(|v| *v as f64).sum::<f64>() / x.len() as f64;
        let w = self.frame - self.max_tau;
        let size = self.a.len();
        self.a.iter_mut().for_each(|v| *v = 0.0);
        self.b.iter_mut().for_each(|v| *v = 0.0);
        for (i, v) in x.iter().enumerate() {
            self.a[i] = *v as f64 - mean;
        }
        for i in 0..w {
            self.b[i] = self.a[i];
        }
        let sq: Vec<f64> = self.a[..self.frame].iter().map(|v| v * v).collect();
        self.fwd.process(&mut self.a, &mut self.fa).ok()?;
        self.fwd.process(&mut self.b, &mut self.fb).ok()?;
        for (p, q) in self.fa.iter_mut().zip(&self.fb) {
            *p *= q.conj();
        }
        self.inv.process(&mut self.fa, &mut self.corr).ok()?;
        let scale = 1.0 / size as f64;

        // d(tau) = sum_{j<w} (x_j - x_{j+tau})^2 = e(0) + e(tau) - 2 r(tau), e(t) = sum_{j<w} x_{j+t}^2
        let mut e_t: f64 = sq[..w].iter().sum();
        let e0 = e_t;
        self.d[0] = 0.0;
        for tau in 1..=self.max_tau {
            e_t += sq[tau + w - 1] - sq[tau - 1];
            self.d[tau] = (e0 + e_t - 2.0 * self.corr[tau] * scale).max(0.0);
        }

        let mut running = 0.0;
        let mut cm = vec![1.0f64; self.max_tau + 1];
        for tau in 1..=self.max_tau {
            running += self.d[tau];
            cm[tau] = if running > 0.0 { self.d[tau] * tau as f64 / running } else { 1.0 };
        }
        let mut best = None;
        let mut tau = self.min_tau;
        while tau < self.max_tau {
            if cm[tau] < THRESHOLD as f64 {
                while tau + 1 < self.max_tau && cm[tau + 1] < cm[tau] {
                    tau += 1;
                }
                best = Some(tau);
                break;
            }
            tau += 1;
        }
        if best.is_none() {
            let (t, v) = (self.min_tau..self.max_tau).map(|t| (t, cm[t])).fold((0, f64::MAX), |m, c| if c.1 < m.1 { c } else { m });
            if v < 0.35 {
                best = Some(t);
            }
        }
        let tau = best?;
        if tau < 1 || tau + 1 > self.max_tau {
            return None;
        }
        let (y0, y1, y2) = (self.d[tau - 1], self.d[tau], self.d[tau + 1]);
        let den = y0 - 2.0 * y1 + y2;
        let shift = if den.abs() > 1e-12 { 0.5 * (y0 - y2) / den } else { 0.0 };
        let period = tau as f64 + shift.clamp(-1.0, 1.0);
        let hz = self.sample_rate as f64 / period;
        Some((hz as f32, (1.0 - cm[tau]).clamp(0.0, 1.0) as f32))
    }
}

pub(crate) struct TunerShared {
    pub enabled: AtomicBool,
    pub a4: AtomicF32,
    pub reading: Mutex<Option<TunerReading>>,
}

impl Default for TunerShared {
    fn default() -> Self {
        let a4 = AtomicF32::default();
        a4.store(440.0);
        TunerShared { enabled: AtomicBool::new(false), a4, reading: Mutex::new(None) }
    }
}

/// Background thread that drains the audio thread's tuner ring and publishes readings.
pub(crate) struct TunerThread {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl TunerThread {
    pub fn spawn(sample_rate: f32, mut rx: rtrb::Consumer<f32>, graph: Arc<crate::graph::GraphShared>) -> TunerThread {
        let stop = Arc::new(AtomicBool::new(false));
        let stop2 = stop.clone();
        let handle = std::thread::Builder::new()
            .name("rig-tuner".into())
            .spawn(move || {
                let shared = &graph.tuner;
                let mut yin = Yin::new(sample_rate);
                let frame = yin.frame_len();
                let mut hist = vec![0.0f32; frame];
                let hop = (sample_rate / 30.0) as usize;
                let mut fresh = 0usize;
                while !stop2.load(Ordering::Relaxed) {
                    if !shared.enabled.load(Ordering::Relaxed) {
                        while rx.pop().is_ok() {}
                        *shared.reading.lock().unwrap() = None;
                        std::thread::sleep(Duration::from_millis(50));
                        continue;
                    }
                    let n = rx.slots();
                    if n > 0 {
                        let chunk = rx.read_chunk(n).unwrap();
                        let (a, b) = chunk.as_slices();
                        for part in [a, b] {
                            let k = part.len().min(frame);
                            hist.copy_within(k.., 0);
                            hist[frame - k..].copy_from_slice(&part[part.len() - k..]);
                        }
                        fresh += n;
                        chunk.commit_all();
                    }
                    if fresh >= hop {
                        fresh = 0;
                        let a4 = shared.a4.load();
                        let r = yin.detect(&hist).map(|(hz, c)| TunerReading::from_hz(hz, a4, c));
                        *shared.reading.lock().unwrap() = r;
                    }
                    std::thread::sleep(Duration::from_millis(8));
                }
            })
            .expect("spawn tuner thread");
        TunerThread { stop, handle: Some(handle) }
    }
}

impl Drop for TunerThread {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}
