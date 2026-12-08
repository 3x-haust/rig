use super::smooth::Smooth;
use std::f64::consts::PI;
use std::sync::OnceLock;

#[derive(Clone, Copy, PartialEq, Eq, Debug)]
pub enum Wave {
    Sine,
    Triangle,
    Square,
    SoftSquare,
}

impl Wave {
    pub fn from_index(i: f32) -> Wave {
        match i.round() as i32 {
            0 => Wave::Triangle,
            1 => Wave::Sine,
            2 => Wave::Square,
            _ => Wave::SoftSquare,
        }
    }
}

pub const WAVES: [&str; 4] = ["triangle", "sine", "square", "softsquare"];

const SOFT_N: usize = 4096;

fn soft_square() -> &'static [f32] {
    static T: OnceLock<Vec<f32>> = OnceLock::new();
    T.get_or_init(|| {
        let mut t: Vec<f64> = (0..SOFT_N)
            .map(|i| {
                let ph = 2.0 * PI * i as f64 / SOFT_N as f64;
                (1..16).step_by(2).map(|k| 4.0 / (PI * k as f64) * (-(k as f64) * 0.18).exp() * (k as f64 * ph).sin()).sum()
            })
            .collect();
        let m = t.iter().fold(0.0f64, |a, v| a.max(v.abs()));
        t.iter_mut().for_each(|v| *v /= m);
        t.into_iter().map(|v| v as f32).collect()
    })
}

#[inline]
pub fn wave_at(wave: Wave, p: f64) -> f64 {
    match wave {
        Wave::Sine => (2.0 * PI * p).sin(),
        Wave::Triangle => {
            if p < 0.25 {
                4.0 * p
            } else if p < 0.75 {
                2.0 - 4.0 * p
            } else {
                4.0 * p - 4.0
            }
        }
        Wave::Square => {
            if p < 0.5 {
                1.0
            } else {
                -1.0
            }
        }
        Wave::SoftSquare => {
            let t = soft_square();
            let x = p * SOFT_N as f64;
            let i = x as usize % SOFT_N;
            let fr = (x - x.floor()) as f32;
            (t[i] + (t[(i + 1) % SOFT_N] - t[i]) * fr) as f64
        }
    }
}

/// Phase-accumulator LFO starting at phase 0 like an OscillatorNode (sine and triangle rise from 0).
#[derive(Clone, Copy, Debug)]
pub struct Lfo {
    pub phase: f64,
    pub freq: Smooth,
    sr: f64,
    sq: f32,
}

impl Lfo {
    pub fn new(f: f32) -> Self {
        soft_square();
        Self { phase: 0.0, freq: Smooth::new(f, 0.012), sr: 48000.0, sq: 0.0 }
    }

    pub fn prepare(&mut self, sr: f32) {
        self.sr = sr as f64;
        self.freq.prepare(sr);
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
        self.freq.snap();
        self.sq = 0.0;
    }

    #[inline]
    pub fn step(&mut self) -> f64 {
        let p = self.phase;
        let f = self.freq.next() as f64;
        self.phase += f / self.sr;
        if self.phase >= 1.0 {
            self.phase -= self.phase.floor();
        }
        p
    }

    #[inline]
    pub fn tick(&mut self, wave: Wave) -> f32 {
        let p = self.step();
        if wave == Wave::Square {
            let target = if p < 0.5 { 1.0 } else { -1.0 };
            self.sq += (target - self.sq) * (1.0 - (-1.0 / (self.sr * 0.0005)).exp()) as f32;
            return self.sq;
        }
        wave_at(wave, p) as f32
    }
}
