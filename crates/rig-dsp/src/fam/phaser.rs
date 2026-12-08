use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Lfo, Smooth, Wave};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};
use crate::util::flush;
use std::f64::consts::PI;

pub const MAX_STAGES: usize = 12;
pub const WAVES: [&str; 2] = ["triangle", "sine"];

const PARAMS: [ParamInfo; 9] = [
    lin("stages", "First-order allpass stages", "", 1.0, MAX_STAGES as f32, 4.0),
    log("center_hz", "Centre frequency", "Hz", 20.0, 10000.0, 640.0),
    lin("spread", "Stage stagger (0 = phaser, 1 = Uni-Vibe)", "", 0.0, 1.0, 0.0),
    lin("span_hz", "Sweep span (peak)", "Hz", 0.0, 10000.0, 460.0),
    log("rate_hz", "Rate", "Hz", 0.001, 20.0, 1.0),
    choice("wave", "LFO wave", &WAVES, 0.0),
    lin("fb", "Feedback", "x", -0.95, 0.95, 0.25),
    lin("dry", "Dry", "x", 0.0, 4.0, 0.6),
    lin("wet", "Wet", "x", 0.0, 4.0, 0.6),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "phaser", category: "mod", label: "Phaser / Uni-Vibe (first-order allpass stages with feedback)", stereo: false, params: &PARAMS };

pub struct Phaser {
    lfo: Lfo,
    stages: usize,
    spread: f32,
    wave: Wave,
    center: Smooth,
    span: Smooth,
    fb: Smooth,
    dry: Smooth,
    wet: Smooth,
    z: [[f64; MAX_STAGES]; 2],
    last: [f64; 2],
    sr: f64,
    width: Width,
}

impl Phaser {
    pub fn new() -> Self {
        let mut p = Self {
            lfo: Lfo::new(1.0),
            stages: 4,
            spread: 0.0,
            wave: Wave::Triangle,
            center: Smooth::new(640.0, 0.012),
            span: Smooth::new(460.0, 0.012),
            fb: Smooth::new(0.25, 0.012),
            dry: Smooth::new(0.6, 0.012),
            wet: Smooth::new(0.6, 0.012),
            z: [[0.0; MAX_STAGES]; 2],
            last: [0.0; 2],
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut p, &INFO);
        p
    }
}

impl Default for Phaser {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Phaser {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.lfo.prepare(sr);
        for s in [&mut self.center, &mut self.span, &mut self.fb, &mut self.dry, &mut self.wet] {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.stages = (v.round() as usize).clamp(1, MAX_STAGES),
            1 => self.center.set(v),
            2 => self.spread = v,
            3 => self.span.set(v),
            4 => self.lfo.freq.set(v),
            5 => self.wave = if v >= 0.5 { Wave::Sine } else { Wave::Triangle },
            6 => self.fb.set(v),
            7 => self.dry.set(v),
            _ => self.wet.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.z[1] = self.z[0];
            self.last[1] = self.last[0];
        }
        let (mut bufs, n, nch) = channels(io);
        let ns = self.stages;
        let spread = self.spread as f64;
        let hi = self.sr * 0.45;
        let mut coef = [0.0f64; MAX_STAGES];
        for i in 0..n {
            let m = self.lfo.tick(self.wave) as f64;
            let c = self.center.next() as f64;
            let off = self.span.next() as f64 * m;
            let (fb, dry, wet) = (self.fb.next() as f64, self.dry.next() as f64, self.wet.next() as f64);
            if spread == 0.0 {
                let k = (PI * (c + off).clamp(10.0, hi) / self.sr).tan();
                coef[..ns].fill((k - 1.0) / (k + 1.0));
            } else {
                for (s, cf) in coef.iter_mut().enumerate().take(ns) {
                    let f = c * (1.0 + spread * (-0.4 + s as f64 * 0.45)) + off;
                    let k = (PI * f.clamp(10.0, hi) / self.sr).tan();
                    *cf = (k - 1.0) / (k + 1.0);
                }
            }
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let mut v = x + fb * self.last[ch];
                let z = &mut self.z[ch];
                for s in 0..ns {
                    let y = coef[s] * v + z[s];
                    z[s] = flush(v - coef[s] * y);
                    v = y;
                }
                self.last[ch] = flush(v);
                b[i] = flush(dry * x + wet * v) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.z = [[0.0; MAX_STAGES]; 2];
        self.last = [0.0; 2];
        self.lfo.reset();
        for s in [&mut self.center, &mut self.span, &mut self.fb, &mut self.dry, &mut self.wet] {
            s.snap();
        }
    }
}
