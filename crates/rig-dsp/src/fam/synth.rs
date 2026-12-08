use super::{apply_defaults, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::biquad::{Coefs, State};
use crate::dsp::track::{svf_g, Svf, Tracker};
use crate::dsp::Smooth;
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const WAVES: [&str; 5] = ["saw", "square", "pulse", "triangle", "sine"];
pub const FILTERS: [&str; 3] = ["lowpass", "bandpass", "highpass"];

macro_rules! params {
    ($($name:ident = $info:expr;)*) => {
        #[allow(non_camel_case_types, clippy::upper_case_acronyms)]
        #[derive(Clone, Copy)]
        #[repr(usize)]
        pub enum S { $($name,)* COUNT }
        pub const PARAMS: [ParamInfo; S::COUNT as usize] = [$($info,)*];
    };
}

params! {
    DRY = lin("dry", "Dry", "x", 0.0, 4.0, 1.0);
    SQUARE = lin("square", "Square (input squared up)", "x", 0.0, 4.0, 0.0);
    SUB1 = lin("sub1", "Sub octave (÷2)", "x", 0.0, 4.0, 0.0);
    SUB2 = lin("sub2", "Two octaves down (÷4)", "x", 0.0, 4.0, 0.0);
    UP = lin("up", "Octave up (rectified)", "x", 0.0, 4.0, 0.0);
    OSC = lin("osc", "Tracked oscillator", "x", 0.0, 4.0, 0.0);
    OSC_SEMIS = lin("osc_semis", "Oscillator interval", "st", -36.0, 36.0, 0.0);
    OSC_WAVE = choice("osc_wave", "Oscillator wave", &WAVES, 0.0);
    OSC2 = lin("osc2", "Second oscillator", "x", 0.0, 4.0, 0.0);
    OSC2_SEMIS = lin("osc2_semis", "Second oscillator interval", "st", -36.0, 36.0, -12.0);
    GLIDE = log("glide_s", "Glide", "s", 0.0, 2.0, 0.005);
    VIB_RATE = log("vib_hz", "Vibrato rate", "Hz", 0.05, 20.0, 5.0);
    VIB_DEPTH = lin("vib_st", "Vibrato depth", "st", 0.0, 2.0, 0.0);
    FILTER = choice("filter", "Filter type", &FILTERS, 0.0);
    CUTOFF = log("cutoff_hz", "Cutoff", "Hz", 40.0, 18000.0, 2000.0);
    RES = log("res", "Resonance (Q)", "", 0.5, 20.0, 1.0);
    ENV_OCT = lin("env_oct", "Envelope to cutoff", "oct", -6.0, 6.0, 0.0);
    SWEEP = toggle("sweep", "Triggered sweep instead of envelope", 0.0);
    SWEEP_FROM = log("sweep_from_hz", "Sweep start", "Hz", 40.0, 18000.0, 200.0);
    SWEEP_TO = log("sweep_to_hz", "Sweep end", "Hz", 40.0, 18000.0, 4000.0);
    SWEEP_S = log("sweep_s", "Sweep time", "s", 0.01, 8.0, 0.4);
    TRIGGER = lin("trigger_db", "Note trigger threshold", "dB", -80.0, 0.0, -42.0);
    ATTACK = log("attack_s", "Attack", "s", 0.0005, 4.0, 0.003);
    RELEASE = log("release_s", "Release", "s", 0.01, 8.0, 0.08);
    SUSTAIN = lin("sustain", "Hold level after the note (0 = follow the string)", "", 0.0, 1.0, 0.0);
    OUT = lin("out", "Synth level", "x", 0.0, 8.0, 1.0);
    THRU = lin("thru", "Input through the filter", "x", 0.0, 4.0, 0.0);
    STEP_HZ = log("step_hz", "Sequencer steps per second (0 = off)", "Hz", 0.0, 32.0, 0.0);
    STEP_ST = lin("step_st", "Sequencer pitch step", "st", -24.0, 24.0, 0.0);
    STEP_GATE = lin("step_gate", "Sequencer gate length", "", 0.05, 1.0, 1.0);
}

pub const COUNT: usize = S::COUNT as usize;

pub const INFO: FamilyInfo = FamilyInfo {
    id: "synth",
    category: "synth",
    label: "Monophonic guitar synth: squared-up input, flip-flop sub octaves, rectifier octave up, period-tracked oscillators, resonant filter swept by envelope or trigger",
    stereo: false,
    params: &PARAMS,
};

pub struct Synth {
    p: [f32; COUNT],
    lv: [Smooth; 8],
    step_ph: f64,
    step_n: u32,
    trk: Tracker,
    up_hp: State,
    up_c: Coefs,
    dc: State,
    dc_c: Coefs,
    svf: Svf,
    sub1: bool,
    sub2: bool,
    ph: [f64; 2],
    vib: f64,
    logf: f64,
    amp: f64,
    hold: f64,
    since: f64,
    g: f64,
    sr: f64,
    n: u32,
}

const LV: [S; 8] = [S::DRY, S::SQUARE, S::SUB1, S::SUB2, S::UP, S::OSC, S::OSC2, S::THRU];

impl Synth {
    pub fn new() -> Self {
        let mut s = Self {
            p: PARAMS.map(|p| p.default),
            lv: [Smooth::new(0.0, 0.012); 8],
            step_ph: 0.0,
            step_n: 0,
            trk: Tracker::default(),
            up_hp: State::default(),
            up_c: Coefs::IDENTITY,
            dc: State::default(),
            dc_c: Coefs::IDENTITY,
            svf: Svf::default(),
            sub1: false,
            sub2: false,
            ph: [0.0; 2],
            vib: 0.0,
            logf: 0.0,
            amp: 0.0,
            hold: 0.0,
            since: 1e9,
            g: 0.1,
            sr: 48000.0,
            n: 0,
        };
        apply_defaults(&mut s, &INFO);
        s
    }

    fn v(&self, k: S) -> f64 {
        self.p[k as usize] as f64
    }

    fn wave(&self, phase: f64) -> f64 {
        match self.p[S::OSC_WAVE as usize].round() as i32 {
            0 => 2.0 * phase - 1.0,
            1 => {
                if phase < 0.5 {
                    1.0
                } else {
                    -1.0
                }
            }
            2 => {
                if phase < 0.2 {
                    1.0
                } else {
                    -0.6
                }
            }
            3 => 1.0 - 4.0 * (phase - 0.5).abs(),
            _ => (2.0 * std::f64::consts::PI * phase).sin(),
        }
    }
}

impl Default for Synth {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Synth {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.trk.prepare(sr);
        self.up_c = Coefs::hp1(180.0, self.sr);
        self.dc_c = Coefs::hp1(25.0, self.sr);
        for s in &mut self.lv {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        self.p[i] = v;
        if let Some(k) = LV.iter().position(|s| *s as usize == i) {
            self.lv[k].set(v);
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let n = io.l.len().min(io.r.len());
        let stereo = io.stereo;
        self.trk.onset_db = self.v(S::TRIGGER);
        let att = 1.0 / (self.v(S::ATTACK) * self.sr).max(1.0);
        let rel = 1.0 - (-1.0 / (self.v(S::RELEASE) * self.sr)).exp();
        let glide = if self.v(S::GLIDE) > 0.0005 { 1.0 - (-1.0 / (self.v(S::GLIDE) * self.sr)).exp() } else { 1.0 };
        let (semis, semis2) = (self.v(S::OSC_SEMIS), self.v(S::OSC2_SEMIS));
        let (vib_hz, vib_st) = (self.v(S::VIB_RATE), self.v(S::VIB_DEPTH));
        let (cut, res, env_oct) = (self.v(S::CUTOFF), self.v(S::RES), self.v(S::ENV_OCT));
        let sweep = self.v(S::SWEEP) >= 0.5;
        let (sf, st, ss) = (self.v(S::SWEEP_FROM), self.v(S::SWEEP_TO), self.v(S::SWEEP_S));
        let sustain = self.v(S::SUSTAIN);
        let kind = self.p[S::FILTER as usize].round() as i32;
        let out = self.v(S::OUT);
        let (step_hz, step_st, step_gate) = (self.v(S::STEP_HZ), self.v(S::STEP_ST), self.v(S::STEP_GATE));
        const PATTERN: [f64; 4] = [0.0, 1.0, 0.0, 2.0];
        for i in 0..n {
            let (xl, xr) = (io.l[i] as f64, if stereo { io.r[i] as f64 } else { io.l[i] as f64 });
            let x = 0.5 * (xl + xr);
            self.trk.tick(x);
            let lv: [f64; 8] = std::array::from_fn(|k| self.lv[k].next() as f64);
            let mut gate = 1.0;
            let mut step = 0.0;
            if step_hz > 0.05 {
                self.step_ph += step_hz / self.sr;
                if self.step_ph >= 1.0 {
                    self.step_ph -= 1.0;
                    self.step_n = (self.step_n + 1) % 4;
                }
                step = step_st * PATTERN[self.step_n as usize];
                gate = if self.step_ph < step_gate { 1.0 } else { 0.0 };
            }
            if self.trk.onset {
                self.since = 0.0;
                self.amp = 0.0;
            }
            if self.trk.edge {
                self.sub1 = !self.sub1;
                if self.sub1 {
                    self.sub2 = !self.sub2;
                }
            }
            let env = self.trk.env;
            self.hold = crate::util::flush(if env > self.hold { env } else { self.hold + (env.max(self.hold * sustain) - self.hold) * rel });
            self.amp = (self.amp + att).min(1.0);
            let level = self.amp * if sustain > 0.0 { self.hold } else { env };
            let f = self.trk.freq();
            if f > 0.0 {
                let target = f.ln();
                self.logf = if self.logf == 0.0 { target } else { self.logf + (target - self.logf) * glide };
            }
            self.vib += vib_hz / self.sr;
            if self.vib >= 1.0 {
                self.vib -= 1.0;
            }
            let vib = vib_st * (2.0 * std::f64::consts::PI * self.vib).sin();
            let mut voice = 0.0;
            if self.logf != 0.0 {
                let base = self.logf.exp();
                for (k, (s, g)) in [(semis, lv[5]), (semis2, lv[6])].into_iter().enumerate() {
                    if g > 0.0 {
                        let fr = (base * 2f64.powf((s + vib + step) / 12.0)).min(self.sr * 0.45);
                        self.ph[k] = (self.ph[k] + fr / self.sr).fract();
                        voice += g * self.wave(self.ph[k]);
                    }
                }
            }
            let sq = self.trk.square();
            voice += lv[1] * sq + lv[2] * if self.sub1 { 1.0 } else { -1.0 } + lv[3] * if self.sub2 { 1.0 } else { -1.0 };
            voice *= level;
            voice += lv[4] * 2.0 * self.up_hp.tick(&self.up_c, x.abs()) + lv[7] * x;
            voice *= gate;
            if self.n == 0 {
                let fc = if sweep {
                    self.since += 16.0;
                    let t = (self.since / (ss * self.sr)).min(1.0);
                    sf * (st / sf).powf(t)
                } else {
                    cut * 2f64.powf(env_oct * (env / 0.25).min(1.0))
                };
                self.g = svf_g(fc.clamp(30.0, self.sr * 0.45), self.sr);
            }
            self.n = (self.n + 1) % 16;
            let y = self.svf.tick(voice, self.g, res);
            let filt = match kind {
                0 => y.lp,
                1 => y.bp,
                _ => y.hp,
            };
            let wet = crate::util::flush(self.dc.tick(&self.dc_c, filt.tanh()));
            io.l[i] = (lv[0] * xl + out * wet) as f32;
            if stereo {
                io.r[i] = (lv[0] * xr + out * wet) as f32;
            }
        }
        if stereo {
            return true;
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.trk.reset();
        self.up_hp.clear();
        self.dc.clear();
        self.svf.reset();
        self.sub1 = false;
        self.sub2 = false;
        self.ph = [0.0; 2];
        self.step_ph = 0.0;
        self.step_n = 0;
        self.logf = 0.0;
        self.amp = 0.0;
        self.hold = 0.0;
        self.since = 1e9;
        for s in &mut self.lv {
            s.snap();
        }
    }

    fn tail(&self) -> usize {
        (self.v(S::RELEASE) * self.sr * 4.0) as usize
    }
}
