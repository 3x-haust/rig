use super::{clamp_param, Width};
use crate::block::{Block, Buffers};
use crate::dsp::biquad::BUTTERWORTH_Q_DB;
use crate::dsp::{Biquad, Clip, Comp, Delay, Gate, Kind, Lfo, Rect, Shape, Shifter, Smooth, Wave};
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const MOD_WAVES: [&str; 2] = ["triangle", "square"];

macro_rules! params {
    ($($name:ident = $info:expr;)*) => {
        #[allow(non_camel_case_types, clippy::upper_case_acronyms)]
        #[derive(Clone, Copy)]
        #[repr(usize)]
        pub enum A { $($name,)* COUNT }
        pub const PARAMS: [ParamInfo; A::COUNT as usize] = [$($info,)*];
    };
}

params! {
    ON_HPF = toggle("on_hpf", "Section: input high-pass", 0.0);
    ON_SAT = toggle("on_sat", "Section: saturation", 0.0);
    ON_BIAS = toggle("on_bias", "Section: saturation bias", 0.0);
    ON_COMP = toggle("on_comp", "Section: compressor", 0.0);
    ON_GATE = toggle("on_gate", "Section: gate", 0.0);
    ON_BASS = toggle("on_bass", "Section: bass shelf", 0.0);
    ON_LOMID = toggle("on_lomid", "Section: low-mid", 0.0);
    ON_MID = toggle("on_mid", "Section: mid", 0.0);
    ON_HIMID = toggle("on_himid", "Section: high-mid", 0.0);
    ON_LF = toggle("on_lf", "Section: LF trim", 0.0);
    ON_HF = toggle("on_hf", "Section: HF trim", 0.0);
    ON_TREBLE = toggle("on_treble", "Section: treble", 0.0);
    ON_PRESENCE = toggle("on_presence", "Section: presence", 0.0);
    ON_BRIGHT = toggle("on_bright", "Section: bright", 0.0);
    ON_TILT = toggle("on_tilt", "Section: tilt", 0.0);
    ON_PEAK = toggle("on_peak", "Section: sweepable peak", 0.0);
    ON_LPF = toggle("on_lpf", "Section: low-pass", 0.0);
    ON_DAMP = toggle("on_damp", "Section: damping low-pass", 0.0);
    ON_S2 = toggle("on_s2", "Section: second stage", 0.0);
    ON_OCT = toggle("on_oct", "Section: octave up", 0.0);
    ON_DOWN = toggle("on_down", "Section: octave down", 0.0);
    ON_DOWN2 = toggle("on_down2", "Section: two octaves down", 0.0);
    ON_PITCH = toggle("on_pitch", "Section: pitch", 0.0);
    ON_MOD = toggle("on_mod", "Section: modulation", 0.0);
    ON_DIFF = toggle("on_diffuse", "Section: diffusion", 0.0);
    ON_ECHO = toggle("on_echo", "Section: echo", 0.0);
    ON_AMB = toggle("on_amb", "Section: ambience", 0.0);
    ON_TREM = toggle("on_trem", "Section: tremolo", 0.0);
    IN_GAIN = lin("in_gain", "Input gain", "x", 0.0, 64.0, 1.0);
    HPF_HZ = log("hpf_hz", "High-pass", "Hz", 1.0, 2000.0, 10.0);
    SAT_PRE = log("sat_pre", "Saturation drive", "x", 0.0, 100.0, 1.0 / 24.0);
    SAT_POST = lin("sat_post", "Saturation output", "x", 0.0, 4.0, 1.0);
    SAT_DRY = lin("sat_dry", "Saturation bypass", "x", 0.0, 1.0, 0.0);
    BIAS = lin("bias", "Bias", "", -1.0, 1.0, 0.0);
    COMP_THR = lin("comp_thr", "Compressor threshold", "dB", -100.0, 0.0, -24.0);
    COMP_RATIO = lin("comp_ratio", "Compressor ratio", ":1", 1.0, 20.0, 4.0);
    COMP_ATK = log("comp_attack", "Compressor attack", "s", 0.0, 1.0, 0.003);
    COMP_REL = log("comp_release", "Compressor release", "s", 0.0, 2.0, 0.25);
    COMP_MAKE = lin("comp_make", "Compressor makeup", "x", 0.0, 64.0, 1.0);
    BOOST = lin("boost", "Boost", "x", 0.0, 16.0, 1.0);
    GATE_THR = lin("gate_thr", "Gate threshold", "dB", -100.0, 0.0, -100.0);
    WET = lin("wet", "Core level", "x", 0.0, 4.0, 1.0);
    CLEAN = lin("clean", "Clean (bypass/blend) level", "x", 0.0, 4.0, 0.0);
    CLEAN_DELAY = lin("clean_delay_s", "Clean path alignment", "s", 0.0, 0.1, 0.0);
    BASS_DB = lin("bass_db", "Bass", "dB", -40.0, 40.0, 0.0);
    BASS_HZ = log("bass_hz", "Bass frequency", "Hz", 20.0, 2000.0, 100.0);
    LOMID_DB = lin("lomid_db", "Low-mid", "dB", -40.0, 40.0, 0.0);
    LOMID_HZ = log("lomid_hz", "Low-mid frequency", "Hz", 20.0, 10000.0, 500.0);
    MID_DB = lin("mid_db", "Mid", "dB", -40.0, 40.0, 0.0);
    MID_HZ = log("mid_hz", "Mid frequency", "Hz", 20.0, 10000.0, 800.0);
    HIMID_DB = lin("himid_db", "High-mid", "dB", -40.0, 40.0, 0.0);
    HIMID_HZ = log("himid_hz", "High-mid frequency", "Hz", 20.0, 10000.0, 1500.0);
    LF_DB = lin("lf_db", "LF trim (75 Hz)", "dB", -40.0, 40.0, 0.0);
    HF_DB = lin("hf_db", "HF trim (10 kHz)", "dB", -40.0, 40.0, 0.0);
    TREBLE_DB = lin("treble_db", "Treble", "dB", -40.0, 40.0, 0.0);
    TREBLE_HZ = log("treble_hz", "Treble frequency", "Hz", 200.0, 20000.0, 3000.0);
    PRESENCE_DB = lin("presence_db", "Presence (4.5 kHz)", "dB", -40.0, 40.0, 0.0);
    BRIGHT_DB = lin("bright_db", "Bright (2.5 kHz)", "dB", -40.0, 40.0, 0.0);
    TILT_DB = lin("tilt_db", "Tilt (+hi above 1.5 kHz, -0.4x lo below 250 Hz)", "dB", -40.0, 40.0, 0.0);
    PEAK_HZ = log("peak_hz", "Peak frequency", "Hz", 20.0, 20000.0, 1000.0);
    PEAK_DB = lin("peak_db", "Peak gain", "dB", -40.0, 40.0, 0.0);
    PEAK_Q = lin("peak_q", "Peak Q", "", 0.1, 30.0, 2.0);
    LPF_HZ = log("lpf_hz", "Low-pass", "Hz", 100.0, 22000.0, 20000.0);
    DAMP_HZ = log("damp_hz", "Damping", "Hz", 100.0, 22000.0, 20000.0);
    S2_PRE = log("s2_pre", "Second stage drive", "x", 0.0, 100.0, 0.0);
    S2_POST = lin("s2_post", "Second stage output", "x", 0.0, 16.0, 0.0);
    S2_DRY = lin("s2_dry", "Second stage bypass", "x", 0.0, 16.0, 1.0);
    OCT_UP = lin("oct_up", "Octave up level", "x", 0.0, 4.0, 0.0);
    P_DRY = lin("p_dry", "Pitch dry", "x", 0.0, 4.0, 1.0);
    P_DOWN = lin("p_down", "Octave down level", "x", 0.0, 4.0, 0.0);
    P_DOWN2 = lin("p_down2", "Two octaves down level", "x", 0.0, 4.0, 0.0);
    P_PITCH = lin("p_pitch", "Pitch voice level", "x", 0.0, 4.0, 0.0);
    PITCH_SEMIS = lin("pitch_semis", "Pitch voice shift", "st", -36.0, 24.0, 0.0);
    MOD_RATE = log("mod_rate", "Modulation rate", "Hz", 0.01, 20.0, 1.0);
    MOD_WAVE = choice("mod_wave", "Modulation wave", &MOD_WAVES, 0.0);
    MOD_DEPTH_MS = lin("mod_depth_ms", "Modulation depth (peak)", "ms", 0.0, 7.0, 0.0);
    MOD_WET = lin("mod_wet", "Modulation wet", "x", 0.0, 4.0, 0.0);
    MOD_DRY = lin("mod_dry", "Modulation dry", "x", 0.0, 4.0, 1.0);
    DIFFUSE = lin("diffuse", "Diffusion level", "x", 0.0, 4.0, 0.0);
    ECHO_MS = lin("echo_ms", "Echo time", "ms", 1.0, 1200.0, 320.0);
    ECHO_FB = lin("echo_fb", "Echo feedback", "x", 0.0, 0.99, 0.3);
    ECHO_WET = lin("echo_wet", "Echo level", "x", 0.0, 4.0, 0.0);
    AMB_MS = lin("amb_ms", "Ambience time", "ms", 1.0, 1200.0, 35.0);
    AMB_FB = lin("amb_fb", "Ambience feedback", "x", 0.0, 0.99, 0.5);
    AMB_WET = lin("amb_wet", "Ambience level", "x", 0.0, 4.0, 0.0);
    TREM_DEPTH = lin("trem_depth", "Tremolo depth", "", 0.0, 0.5, 0.0);
    OUT = lin("out", "Output", "x", 0.0, 64.0, 1.0);
    CAL = lin("cal", "Calibration trim", "x", 0.0, 64.0, 1.0);
    TREM_RATE = log("trem_rate", "Tremolo rate", "Hz", 0.1, 20.0, 4.5);
}

pub const COUNT: usize = A::COUNT as usize;

pub const INFO: FamilyInfo = FamilyInfo { id: "around", category: "utility", label: "Generic control sections around a core (the web Around class); hosts a core block", stereo: false, params: &PARAMS };

const SECTIONS: usize = A::ON_TREM as usize + 1;
const SMOOTHED: usize = COUNT - SECTIONS;

/// The web `Around` class: generic control sections around a core block (a pedal family, a legacy model
/// or a capture). Parameter indices `0..COUNT` belong to Around; `COUNT..` are forwarded to the core.
pub struct Around {
    pub core: Option<Box<dyn Block>>,
    align_capture: bool,
    on: [bool; SECTIONS],
    s: [Smooth; SMOOTHED],
    hpf: Biquad,
    sat: Clip,
    sat_rest: Clip,
    sat_dc: Biquad,
    comp: Comp,
    gate: Gate,
    eq: [Biquad; 14],
    s2: Clip,
    s2_hp: Biquad,
    rect: Rect,
    oct_hp: Biquad,
    shift: [Shifter; 3],
    p_lp: [Biquad; 3],
    mod_line: Delay,
    mod_lfo: Lfo,
    mod_lp: Biquad,
    mod_wave: Wave,
    diff: [Biquad; 4],
    echo: [Delay; 2],
    echo_lp: [Biquad; 2],
    trem: Lfo,
    clean_line: Delay,
    scratch: [Vec<f32>; 2],
    sr: f64,
    width: Width,
    post_width: Width,
}

const EQ_BASS: usize = 0;
const EQ_LOMID: usize = 1;
const EQ_MID: usize = 2;
const EQ_HIMID: usize = 3;
const EQ_LF: usize = 4;
const EQ_HF: usize = 5;
const EQ_TREBLE: usize = 6;
const EQ_PRESENCE: usize = 7;
const EQ_BRIGHT: usize = 8;
const EQ_TILT_LO: usize = 9;
const EQ_TILT_HI: usize = 10;
const EQ_PEAK: usize = 11;
const EQ_LPF: usize = 12;
const EQ_DAMP: usize = 13;

fn sm(a: A) -> usize {
    a as usize - SECTIONS
}

impl Around {
    pub fn new(core: Option<Box<dyn Block>>) -> Self {
        let mut s = [Smooth::new(0.0, 0.012); SMOOTHED];
        s[sm(A::ECHO_MS)] = Smooth::new(320.0, 0.06);
        s[sm(A::AMB_MS)] = Smooth::new(35.0, 0.06);
        let mut a = Self {
            core,
            align_capture: false,
            on: [false; SECTIONS],
            s,
            hpf: Biquad::new(Kind::Highpass, 10.0, 0.7, 0.0),
            sat: Clip::new(Shape::Soft),
            sat_rest: Clip::new(Shape::Soft),
            sat_dc: Biquad::new(Kind::Highpass, 20.0, 0.7, 0.0),
            comp: Comp::default(),
            gate: Gate::default(),
            eq: [
                Biquad::new(Kind::Lowshelf, 100.0, 0.7, 0.0),
                Biquad::new(Kind::Peaking, 500.0, 0.9, 0.0),
                Biquad::new(Kind::Peaking, 800.0, 0.8, 0.0),
                Biquad::new(Kind::Peaking, 1500.0, 0.9, 0.0),
                Biquad::new(Kind::Lowshelf, 75.0, 0.7, 0.0),
                Biquad::new(Kind::Highshelf, 10000.0, 0.7, 0.0),
                Biquad::new(Kind::Highshelf, 3000.0, 0.7, 0.0),
                Biquad::new(Kind::Highshelf, 4500.0, 0.7, 0.0),
                Biquad::new(Kind::Highshelf, 2500.0, 0.7, 0.0),
                Biquad::new(Kind::Lowshelf, 250.0, 0.7, 0.0),
                Biquad::new(Kind::Highshelf, 1500.0, 0.7, 0.0),
                Biquad::new(Kind::Peaking, 1000.0, 2.0, 0.0),
                Biquad::new(Kind::Lowpass, 20000.0, 0.6, 0.0),
                Biquad::new(Kind::Lowpass, 20000.0, 0.6, 0.0),
            ],
            s2: Clip::new(Shape::Soft),
            s2_hp: Biquad::new(Kind::Highpass, 20.0, 0.7, 0.0),
            rect: Rect::default(),
            oct_hp: Biquad::new(Kind::Highpass, 220.0, 0.7, 0.0),
            shift: Default::default(),
            p_lp: [Biquad::new(Kind::Lowpass, 2500.0, 0.7, 0.0), Biquad::new(Kind::Lowpass, 2500.0, 0.7, 0.0), Biquad::new(Kind::Lowpass, 9000.0, 0.7, 0.0)],
            mod_line: Delay::default(),
            mod_lfo: Lfo::new(1.0),
            mod_lp: Biquad::new(Kind::Lowpass, 8000.0, 0.6, 0.0),
            mod_wave: Wave::Triangle,
            diff: [310.0, 770.0, 1900.0, 4100.0].map(|f| Biquad::new(Kind::Allpass, f, 0.5, 0.0)),
            echo: Default::default(),
            echo_lp: [Biquad::new(Kind::Lowpass, 4500.0, BUTTERWORTH_Q_DB, 0.0), Biquad::new(Kind::Lowpass, 3500.0, BUTTERWORTH_Q_DB, 0.0)],
            trem: Lfo::new(4.5),
            clean_line: Delay::default(),
            scratch: [Vec::new(), Vec::new()],
            sr: 48000.0,
            width: Width::default(),
            post_width: Width::default(),
        };
        for (i, p) in PARAMS.iter().enumerate() {
            a.set_param(i, p.default);
        }
        a.shift[0].set_semis(-12.0);
        a.shift[1].set_semis(-24.0);
        a
    }

    pub fn around_capture(core: Box<dyn Block>) -> Self {
        let mut around = Self::new(Some(core));
        around.align_capture = true;
        around
    }

    fn filters(&mut self) -> impl Iterator<Item = &mut Biquad> {
        std::iter::once(&mut self.hpf).chain(std::iter::once(&mut self.sat_dc)).chain(self.eq.iter_mut()).chain(std::iter::once(&mut self.s2_hp)).chain(std::iter::once(&mut self.oct_hp)).chain(self.p_lp.iter_mut()).chain(std::iter::once(&mut self.mod_lp)).chain(self.diff.iter_mut()).chain(self.echo_lp.iter_mut())
    }

    #[inline]
    fn v(&self, a: A) -> f64 {
        self.s[sm(a)].v as f64
    }

    fn sync(&mut self) {
        for f in self.filters() {
            f.sync();
        }
        self.sat.sync();
        self.sat_rest.sync();
        self.s2.sync();
        self.rect.sync();
        for s in &mut self.shift {
            s.sync();
        }
        self.mod_line.sync();
        for e in &mut self.echo {
            e.sync();
        }
        self.clean_line.sync();
    }

    fn pre(&mut self, bufs: &mut [&mut [f32]; 2], n: usize, nch: usize) {
        let busy = self.s[sm(A::IN_GAIN)..sm(A::WET)].iter().any(|s| s.busy()) || self.hpf.busy() || self.sat_dc.busy();
        // A model can resample internally. Align its parallel dry tap to the reported
        // delay without delaying the wet path or the rest of the board.
        let core_delay = if self.align_capture { self.core.as_ref().map_or(0, |c| c.latency()) } else { 0 };
        let delay = (core_delay as f64).max(self.v(A::CLEAN_DELAY) * self.sr);
        for i in 0..n {
            if busy {
                for k in sm(A::IN_GAIN)..sm(A::WET) {
                    self.s[k].next();
                }
                self.hpf.update();
                self.sat_dc.update();
            }
            let gin = self.v(A::IN_GAIN);
            let mut x = [0.0f64; 2];
            for ch in 0..nch {
                let raw = bufs[ch][i] as f64;
                let clean = if delay > 0.0 { self.clean_line.linear(ch, delay) } else { raw };
                self.clean_line.write(ch, raw);
                self.scratch[ch][i] = clean as f32;
                let mut v = raw * gin;
                if self.on[A::ON_HPF as usize] {
                    v = self.hpf.tick(ch, v);
                }
                if self.on[A::ON_SAT as usize] {
                    let bias = if self.on[A::ON_BIAS as usize] { self.v(A::BIAS) } else { 0.0 };
                    let c = self.sat_dc.tick(ch, self.sat.tick(ch, v * self.v(A::SAT_PRE) + bias) - self.sat_rest.tick(ch, bias));
                    v = c * self.v(A::SAT_POST) + v * self.v(A::SAT_DRY);
                }
                x[ch] = v;
            }
            self.clean_line.advance();
            if self.on[A::ON_COMP as usize] {
                let det = x.iter().take(nch).fold(0.0f64, |a, v| a.max(v.abs()));
                let g = self.comp.gain(det, self.comp.coef(self.s[sm(A::COMP_ATK)].v), self.comp.coef(self.s[sm(A::COMP_REL)].v)) * self.v(A::COMP_MAKE);
                x.iter_mut().take(nch).for_each(|v| *v *= g);
            }
            let boost = self.v(A::BOOST);
            x.iter_mut().take(nch).for_each(|v| *v *= boost);
            if self.on[A::ON_GATE as usize] {
                let det = x.iter().take(nch).fold(0.0f64, |a, v| a.max(v.abs()));
                let g = self.gate.gain(det, 10f64.powf(self.v(A::GATE_THR) / 20.0), self.gate.release_coef(0.12));
                x.iter_mut().take(nch).for_each(|v| *v *= g);
            }
            for ch in 0..nch {
                bufs[ch][i] = x[ch] as f32;
            }
        }
    }

    fn post(&mut self, bufs: &mut [&mut [f32]; 2], n: usize, nch: usize, in_stereo: bool) {
        let ms = self.sr * 1e-3;
        let on = self.on;
        let busy = self.s[sm(A::WET)..].iter().any(|s| s.busy())
            || [&self.s2_hp, &self.oct_hp, &self.mod_lp].into_iter().chain(&self.eq).chain(&self.p_lp).chain(&self.diff).chain(&self.echo_lp).any(|f| f.busy());
        if !busy && self.v(A::CLEAN) == 0.0 && !on[A::ON_BASS as usize..].iter().any(|enabled| *enabled) {
            let wet = self.v(A::WET);
            let out = self.v(A::OUT) * self.v(A::CAL);
            if wet != 1.0 || out != 1.0 {
                for ch in bufs.iter_mut().take(nch) {
                    for x in &mut ch[..n] {
                        *x = (*x as f64 * wet * out) as f32;
                    }
                }
            }
            return;
        }
        for i in 0..n {
            if busy {
                for k in sm(A::WET)..SMOOTHED {
                    self.s[k].next();
                }
                for f in self.eq.iter_mut() {
                    f.update();
                }
                self.s2_hp.update();
                self.oct_hp.update();
                self.mod_lp.update();
                for f in self.p_lp.iter_mut() {
                    f.update();
                }
                for f in self.diff.iter_mut() {
                    f.update();
                }
                for f in self.echo_lp.iter_mut() {
                    f.update();
                }
            }
            if on[A::ON_PITCH as usize] {
                self.shift[2].set_semis(self.v(A::PITCH_SEMIS));
            }
            for (k, s) in self.shift.iter_mut().enumerate() {
                if on[A::ON_DOWN as usize + k] {
                    s.begin();
                }
            }
            let mod_d = if on[A::ON_MOD as usize] { ((7.0 + self.v(A::MOD_DEPTH_MS) * self.mod_lfo.tick(self.mod_wave) as f64) * ms).max(2.0) } else { 0.0 };
            let trem = if on[A::ON_TREM as usize] {
                let d = self.v(A::TREM_DEPTH);
                1.0 - d + d * self.trem.tick(Wave::Sine) as f64
            } else {
                1.0
            };
            let echo_d = [(self.v(A::ECHO_MS) * ms).max(1.0), (self.v(A::AMB_MS) * ms).max(1.0)];
            let (wet, clean) = (self.v(A::WET), self.v(A::CLEAN));
            let out = self.v(A::OUT) * self.v(A::CAL);
            for ch in 0..nch {
                let cin = self.scratch[if in_stereo { ch } else { 0 }][i] as f64;
                let mut t = wet * bufs[ch][i] as f64 + clean * cin;
                for (k, f) in self.eq.iter_mut().enumerate() {
                    let sec = match k {
                        EQ_BASS => A::ON_BASS,
                        EQ_LOMID => A::ON_LOMID,
                        EQ_MID => A::ON_MID,
                        EQ_HIMID => A::ON_HIMID,
                        EQ_LF => A::ON_LF,
                        EQ_HF => A::ON_HF,
                        EQ_TREBLE => A::ON_TREBLE,
                        EQ_PRESENCE => A::ON_PRESENCE,
                        EQ_BRIGHT => A::ON_BRIGHT,
                        EQ_TILT_LO | EQ_TILT_HI => A::ON_TILT,
                        EQ_PEAK => A::ON_PEAK,
                        EQ_LPF => A::ON_LPF,
                        _ => A::ON_DAMP,
                    };
                    if on[sec as usize] {
                        t = f.tick(ch, t);
                    }
                }
                if on[A::ON_S2 as usize] {
                    let c = self.s2_hp.tick(ch, self.s2.tick(ch, t * self.v(A::S2_PRE)));
                    t = c * self.v(A::S2_POST) + t * self.v(A::S2_DRY);
                }
                if on[A::ON_OCT as usize] {
                    t += self.v(A::OCT_UP) * self.oct_hp.tick(ch, self.rect.tick(ch, 0.6 * t));
                }
                if on[A::ON_DOWN as usize] || on[A::ON_DOWN2 as usize] || on[A::ON_PITCH as usize] {
                    let mut y = self.v(A::P_DRY) * t;
                    for (k, lvl) in [A::P_DOWN, A::P_DOWN2, A::P_PITCH].into_iter().enumerate() {
                        if on[A::ON_DOWN as usize + k] {
                            y += self.v(lvl) * self.p_lp[k].tick(ch, self.shift[k].tick(ch, t));
                        }
                    }
                    t = y;
                }
                if on[A::ON_MOD as usize] {
                    let tap = self.mod_line.linear(ch, mod_d);
                    self.mod_line.write(ch, t);
                    t = self.v(A::MOD_DRY) * t + self.v(A::MOD_WET) * self.mod_lp.tick(ch, tap);
                }
                if on[A::ON_DIFF as usize] {
                    let mut d = t;
                    for f in self.diff.iter_mut() {
                        d = f.tick(ch, d);
                    }
                    t += self.v(A::DIFFUSE) * d;
                }
                for (k, (sec, fb, lvl)) in [(A::ON_ECHO, A::ECHO_FB, A::ECHO_WET), (A::ON_AMB, A::AMB_FB, A::AMB_WET)].into_iter().enumerate() {
                    if on[sec as usize] {
                        let f = self.echo_lp[k].tick(ch, self.echo[k].linear(ch, echo_d[k]));
                        self.echo[k].write(ch, t + self.v(fb) * f);
                        t += self.v(lvl) * f;
                    }
                }
                bufs[ch][i] = (t * trem * out) as f32;
            }
            for (k, s) in self.shift.iter_mut().enumerate() {
                if on[A::ON_DOWN as usize + k] {
                    s.advance();
                }
            }
            if on[A::ON_MOD as usize] {
                self.mod_line.advance();
            }
            for (k, sec) in [A::ON_ECHO, A::ON_AMB].into_iter().enumerate() {
                if on[sec as usize] {
                    self.echo[k].advance();
                }
            }
        }
    }
}

impl Block for Around {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        self.sr = sr as f64;
        for f in self.filters() {
            f.prepare(sr);
        }
        for s in &mut self.s {
            s.prepare(sr);
        }
        self.comp.prepare(sr);
        self.gate.prepare(sr);
        for s in &mut self.shift {
            s.prepare(sr);
        }
        self.mod_line.prepare((0.06 * self.sr) as usize);
        self.mod_lfo.prepare(sr);
        self.trem.prepare(sr);
        for e in &mut self.echo {
            e.prepare((1.25 * self.sr) as usize);
        }
        self.clean_line.prepare((0.11 * self.sr) as usize);
        for s in &mut self.scratch {
            s.clear();
            s.resize(max_frames.max(1), 0.0);
        }
        if let Some(c) = self.core.as_mut() {
            c.prepare(sr, max_frames);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        if i >= COUNT {
            if let Some(c) = self.core.as_mut() {
                c.set_param(i - COUNT, v);
            }
            return;
        }
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        if i < SECTIONS {
            self.on[i] = v >= 0.5;
            return;
        }
        self.s[i - SECTIONS].set(v);
        match i {
            x if x == A::HPF_HZ as usize => self.hpf.freq.set(v),
            x if x == A::BASS_DB as usize => self.eq[EQ_BASS].gain.set(v),
            x if x == A::BASS_HZ as usize => self.eq[EQ_BASS].freq.set(v),
            x if x == A::LOMID_DB as usize => self.eq[EQ_LOMID].gain.set(v),
            x if x == A::LOMID_HZ as usize => self.eq[EQ_LOMID].freq.set(v),
            x if x == A::MID_DB as usize => self.eq[EQ_MID].gain.set(v),
            x if x == A::MID_HZ as usize => self.eq[EQ_MID].freq.set(v),
            x if x == A::HIMID_DB as usize => self.eq[EQ_HIMID].gain.set(v),
            x if x == A::HIMID_HZ as usize => self.eq[EQ_HIMID].freq.set(v),
            x if x == A::LF_DB as usize => self.eq[EQ_LF].gain.set(v),
            x if x == A::HF_DB as usize => self.eq[EQ_HF].gain.set(v),
            x if x == A::TREBLE_DB as usize => self.eq[EQ_TREBLE].gain.set(v),
            x if x == A::TREBLE_HZ as usize => self.eq[EQ_TREBLE].freq.set(v),
            x if x == A::PRESENCE_DB as usize => self.eq[EQ_PRESENCE].gain.set(v),
            x if x == A::BRIGHT_DB as usize => self.eq[EQ_BRIGHT].gain.set(v),
            x if x == A::TILT_DB as usize => {
                self.eq[EQ_TILT_HI].gain.set(v);
                self.eq[EQ_TILT_LO].gain.set(-0.4 * v);
            }
            x if x == A::PEAK_HZ as usize => self.eq[EQ_PEAK].freq.set(v),
            x if x == A::PEAK_DB as usize => self.eq[EQ_PEAK].gain.set(v),
            x if x == A::PEAK_Q as usize => self.eq[EQ_PEAK].q.set(v),
            x if x == A::LPF_HZ as usize => self.eq[EQ_LPF].freq.set(v),
            x if x == A::DAMP_HZ as usize => self.eq[EQ_DAMP].freq.set(v),
            x if x == A::MOD_RATE as usize => self.mod_lfo.freq.set(v),
            x if x == A::TREM_RATE as usize => self.trem.freq.set(v),
            x if x == A::MOD_WAVE as usize => self.mod_wave = if v >= 0.5 { Wave::Square } else { Wave::Triangle },
            x if x == A::COMP_THR as usize || x == A::COMP_RATIO as usize => self.comp.curve(self.s[sm(A::COMP_THR)].target(), 6.0, self.s[sm(A::COMP_RATIO)].target()),
            _ => {}
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let in_stereo = io.stereo;
        if self.width.enter(in_stereo) {
            self.sync();
        }
        let n = io.l.len().min(io.r.len()).min(self.scratch[0].len());
        let nch = if in_stereo { 2 } else { 1 };
        {
            let mut bufs = [&mut io.l[..n], &mut io.r[..n]];
            self.pre(&mut bufs, n, nch);
        }
        let stereo = match self.core.as_mut() {
            Some(c) => {
                let mut sub = Buffers { l: &mut io.l[..n], r: &mut io.r[..n], stereo: in_stereo };
                c.process(&mut sub)
            }
            None => {
                if !in_stereo {
                    let (l, r) = (&io.l[..n], &mut io.r[..n]);
                    r.copy_from_slice(l);
                }
                in_stereo
            }
        };
        if stereo && !in_stereo && self.post_width.enter(true) {
            self.sync();
        } else if !stereo {
            self.post_width.enter(false);
        }
        let nch = if stereo { 2 } else { 1 };
        let mut bufs = [&mut io.l[..n], &mut io.r[..n]];
        self.post(&mut bufs, n, nch, in_stereo);
        io.stereo = stereo;
        if !stereo {
            io.r[..n].copy_from_slice(&io.l[..n]);
        }
        stereo
    }

    fn reset(&mut self) {
        for f in self.filters() {
            f.reset();
        }
        for s in &mut self.s {
            s.snap();
        }
        self.sat.reset();
        self.sat_rest.reset();
        self.s2.reset();
        self.rect.reset();
        self.comp.reset();
        self.gate.reset();
        for s in &mut self.shift {
            s.reset();
        }
        self.mod_line.reset();
        self.mod_lfo.reset();
        self.trem.reset();
        for e in &mut self.echo {
            e.reset();
        }
        self.clean_line.reset();
        if let Some(c) = self.core.as_mut() {
            c.reset();
        }
    }

    fn latency(&self) -> usize {
        self.core.as_ref().map_or(0, |c| c.latency())
    }

    fn tail(&self) -> usize {
        let mut t = self.core.as_ref().map_or(0, |c| c.tail());
        for (sec, ms, fb) in [(A::ON_ECHO, A::ECHO_MS, A::ECHO_FB), (A::ON_AMB, A::AMB_MS, A::AMB_FB)] {
            if self.on[sec as usize] {
                let fb = self.s[sm(fb)].target().clamp(0.0, 0.999) as f64;
                let passes = if fb > 1e-3 { -3.0 / fb.log10() } else { 1.0 };
                t = t.max((self.s[sm(ms)].target() as f64 * 1e-3 * self.sr * (passes + 1.0)) as usize);
            }
        }
        t
    }
}

#[cfg(test)]
mod alignment_tests {
    use super::*;

    struct OneSample(f32);

    impl Block for OneSample {
        fn prepare(&mut self, _: f32, _: usize) {}
        fn set_param(&mut self, _: usize, _: f32) {}
        fn reset(&mut self) { self.0 = 0.0; }
        fn latency(&self) -> usize { 1 }
        fn process(&mut self, io: &mut Buffers) -> bool {
            for v in io.l.iter_mut() { std::mem::swap(v, &mut self.0); }
            false
        }
    }

    #[test]
    fn clean_blend_preserves_a_delayed_capture_transient() {
        let mut block = Around::around_capture(Box::new(OneSample(0.0)));
        block.set_param(A::WET as usize, 0.5);
        block.set_param(A::CLEAN as usize, 0.5);
        block.prepare(48000.0, 4);
        let mut left = [0.0, 0.0, 0.0, 1.0];
        let mut right = [0.0; 4];
        block.process(&mut Buffers { l: &mut left, r: &mut right, stereo: false });
        assert_eq!(left, [0.0; 4]);
        block.process(&mut Buffers { l: &mut left, r: &mut right, stereo: false });
        assert_eq!(left, [1.0, 0.0, 0.0, 0.0]);
    }
}
