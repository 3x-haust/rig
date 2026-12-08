use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::biquad::BUTTERWORTH_Q_DB;
use crate::dsp::{Biquad, Delay, Kind, Lfo, Smooth, Wave};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

pub const WAVES: [&str; 2] = ["triangle", "sine"];

const PARAMS: [ParamInfo; 8] = [
    lin("delay_ms", "Centre delay", "ms", 0.05, 50.0, 8.0),
    lin("depth_ms", "Sweep depth (peak)", "ms", 0.0, 25.0, 2.0),
    log("rate_hz", "Rate", "Hz", 0.0001, 20.0, 1.0),
    choice("wave", "LFO wave", &WAVES, 0.0),
    lin("fb", "Feedback", "x", -0.98, 0.98, 0.0),
    log("lp_hz", "BBD low-pass (0 = off)", "Hz", 0.0, 22000.0, 9000.0),
    lin("dry", "Dry", "x", 0.0, 4.0, 0.75),
    lin("wet", "Wet", "x", 0.0, 4.0, 0.75),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "chorus", category: "mod", label: "Chorus / flanger / vibrato (modulated delay, Lagrange interpolation)", stereo: false, params: &PARAMS };

const MAX_MS: f64 = 80.0;

pub struct Chorus {
    line: Delay,
    lfo: Lfo,
    lp: Biquad,
    base: Smooth,
    depth: Smooth,
    fb: Smooth,
    dry: Smooth,
    wet: Smooth,
    wave: Wave,
    lp_on: bool,
    sr: f64,
    width: Width,
}

impl Chorus {
    pub fn new() -> Self {
        let mut c = Self {
            line: Delay::default(),
            lfo: Lfo::new(1.0),
            lp: Biquad::new(Kind::Lowpass, 9000.0, BUTTERWORTH_Q_DB, 0.0),
            base: Smooth::new(8.0, 0.012),
            depth: Smooth::new(2.0, 0.012),
            fb: Smooth::new(0.0, 0.012),
            dry: Smooth::new(0.75, 0.012),
            wet: Smooth::new(0.75, 0.012),
            wave: Wave::Triangle,
            lp_on: true,
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut c, &INFO);
        c
    }
}

impl Default for Chorus {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Chorus {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.line.prepare((MAX_MS * 1e-3 * self.sr) as usize + 8);
        self.lfo.prepare(sr);
        self.lp.prepare(sr);
        for s in [&mut self.base, &mut self.depth, &mut self.fb, &mut self.dry, &mut self.wet] {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.base.set(v),
            1 => self.depth.set(v),
            2 => self.lfo.freq.set(v),
            3 => self.wave = if v >= 0.5 { Wave::Sine } else { Wave::Triangle },
            4 => self.fb.set(v),
            5 => {
                self.lp_on = v > 0.0;
                if self.lp_on {
                    self.lp.freq.set(v);
                }
            }
            6 => self.dry.set(v),
            _ => self.wet.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.line.sync();
            self.lp.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        let ms = self.sr * 1e-3;
        for i in 0..n {
            self.lp.update();
            let m = self.lfo.tick(self.wave) as f64;
            let d = ((self.base.next() as f64 + self.depth.next() as f64 * m) * ms).clamp(2.0, MAX_MS * ms);
            let (fb, dry, wet) = (self.fb.next() as f64, self.dry.next() as f64, self.wet.next() as f64);
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let tap = self.line.cubic(ch, d);
                let f = if self.lp_on { self.lp.tick(ch, tap) } else { tap };
                self.line.write(ch, x + fb * f);
                b[i] = (dry * x + wet * f) as f32;
            }
            self.line.advance();
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.line.reset();
        self.lfo.reset();
        self.lp.reset();
        for s in [&mut self.base, &mut self.depth, &mut self.fb, &mut self.dry, &mut self.wet] {
            s.snap();
        }
    }

    fn tail(&self) -> usize {
        let fb = self.fb.target().abs() as f64;
        let per = (self.base.target() as f64 + self.depth.target() as f64) * 1e-3 * self.sr;
        let passes = if fb > 1e-3 { (-3.0 / fb.log10()).min(2000.0) } else { 1.0 };
        (per * (passes + 1.0)) as usize
    }
}
