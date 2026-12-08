use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::biquad::BUTTERWORTH_Q_DB;
use crate::dsp::{Biquad, Clip, Delay, Kind, Lfo, Shape, Smooth, Wave};
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const MOD_WAVES: [&str; 2] = ["sine", "square"];
pub const MAX_MS: f32 = 3300.0;

const PARAMS: [ParamInfo; 11] = [
    lin("time_ms", "Delay time", "ms", 1.0, MAX_MS, 400.0),
    lin("fb", "Feedback", "x", 0.0, 1.0, 0.3),
    lin("wet", "Wet", "x", 0.0, 4.0, 0.4),
    lin("dry", "Dry", "x", 0.0, 4.0, 1.0),
    log("lp_hz", "Repeat low-pass", "Hz", 100.0, 22000.0, 11000.0),
    log("hp_hz", "Repeat high-pass (0 = off)", "Hz", 0.0, 2000.0, 60.0),
    toggle("analog", "Saturating feedback (BBD/tape); digital repeats use non-resonant filters so the loop stays below unity", 0.0),
    log("mod_rate_hz", "Modulation rate", "Hz", 0.01, 20.0, 0.9),
    choice("mod_wave", "Modulation wave", &MOD_WAVES, 0.0),
    lin("mod_ms", "Modulation depth (peak)", "ms", 0.0, 20.0, 0.0),
    lin("flutter_ms", "Flutter depth at 7.5 Hz (peak)", "ms", 0.0, 5.0, 0.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "delay", category: "delay", label: "Delay (digital, analog BBD, tape)", stereo: false, params: &PARAMS };

pub struct DelayBlock {
    line: Delay,
    lp: Biquad,
    hp: Biquad,
    sat: Clip,
    lfo: Lfo,
    flutter: Lfo,
    time: Smooth,
    fb: Smooth,
    wet: Smooth,
    dry: Smooth,
    mod_ms: Smooth,
    flut_ms: Smooth,
    analog: bool,
    hp_on: bool,
    wave: Wave,
    sr: f64,
    width: Width,
}

impl DelayBlock {
    pub fn new() -> Self {
        let mut d = Self {
            line: Delay::default(),
            lp: Biquad::new(Kind::Lowpass, 11000.0, BUTTERWORTH_Q_DB, 0.0),
            hp: Biquad::new(Kind::Highpass, 60.0, BUTTERWORTH_Q_DB, 0.0),
            sat: Clip::new(Shape::Soft),
            lfo: Lfo::new(0.9),
            flutter: Lfo::new(7.5),
            time: Smooth::new(400.0, 0.06),
            fb: Smooth::new(0.3, 0.012),
            wet: Smooth::new(0.4, 0.012),
            dry: Smooth::new(1.0, 0.012),
            mod_ms: Smooth::new(0.0, 0.012),
            flut_ms: Smooth::new(0.0, 0.012),
            analog: false,
            hp_on: true,
            wave: Wave::Sine,
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut d, &INFO);
        d
    }
}

impl Default for DelayBlock {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for DelayBlock {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.line.prepare(((MAX_MS as f64 + 30.0) * 1e-3 * self.sr) as usize);
        self.lp.prepare(sr);
        self.hp.prepare(sr);
        self.lfo.prepare(sr);
        self.flutter.prepare(sr);
        for s in [&mut self.time, &mut self.fb, &mut self.wet, &mut self.dry, &mut self.mod_ms, &mut self.flut_ms] {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.time.set(v),
            1 => self.fb.set(v),
            2 => self.wet.set(v),
            3 => self.dry.set(v),
            4 => self.lp.freq.set(v),
            5 => {
                self.hp_on = v > 0.0;
                if self.hp_on {
                    self.hp.freq.set(v);
                }
            }
            6 => {
                self.analog = v >= 0.5;
                let q = if self.analog { 0.6 } else { BUTTERWORTH_Q_DB };
                self.lp.q.set(q);
                self.hp.q.set(q);
            }
            7 => self.lfo.freq.set(v),
            8 => self.wave = if v >= 0.5 { Wave::Square } else { Wave::Sine },
            9 => self.mod_ms.set(v),
            _ => self.flut_ms.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.line.sync();
            self.lp.sync();
            self.hp.sync();
            self.sat.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        let ms = self.sr * 1e-3;
        for i in 0..n {
            self.lp.update();
            self.hp.update();
            let m = self.lfo.tick(self.wave) as f64;
            let fl = self.flutter.tick(Wave::Sine) as f64;
            let t = self.time.next() as f64 + self.mod_ms.next() as f64 * m + self.flut_ms.next() as f64 * fl;
            let d = (t * ms).clamp(2.0, (MAX_MS as f64 + 25.0) * ms);
            let (fb, wet, dry) = (self.fb.next() as f64, self.wet.next() as f64, self.dry.next() as f64);
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let tap = self.line.cubic(ch, d);
                let mut f = self.lp.tick(ch, tap);
                if self.hp_on {
                    f = self.hp.tick(ch, f);
                }
                let back = if self.analog { 0.62 * self.sat.tick(ch, f * (1.6 / 24.0)) } else { f };
                self.line.write(ch, x + fb * back);
                b[i] = (dry * x + wet * f) as f32;
            }
            self.line.advance();
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.line.reset();
        self.lp.reset();
        self.hp.reset();
        self.sat.reset();
        self.lfo.reset();
        self.flutter.reset();
        for s in [&mut self.time, &mut self.fb, &mut self.wet, &mut self.dry, &mut self.mod_ms, &mut self.flut_ms] {
            s.snap();
        }
    }

    fn tail(&self) -> usize {
        let fb = self.fb.target() as f64 * if self.analog { 0.62 * 1.6 } else { 1.0 };
        let per = self.time.target() as f64 * 1e-3 * self.sr;
        let passes = if fb > 1e-3 { (-3.0 / fb.min(0.999).log10()).min(400.0) } else { 0.0 };
        (per * (passes + 1.0)).min(60.0 * self.sr) as usize
    }
}
