use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Comp, Kind, Smooth};
use crate::registry::{lin, log, toggle, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 12] = [
    lin("in_gain", "Input gain", "x", 0.0, 64.0, 1.0),
    toggle("split", "Sidechain crossover (lows bypass compression)", 0.0),
    log("split_hz", "Crossover frequency", "Hz", 20.0, 400.0, 20.0),
    lin("threshold", "Threshold", "dB", -100.0, 0.0, -30.0),
    lin("knee", "Knee", "dB", 0.0, 40.0, 8.0),
    lin("ratio", "Ratio", ":1", 1.0, 20.0, 8.0),
    log("attack", "Attack", "s", 0.0, 1.0, 0.005),
    log("release", "Release", "s", 0.0, 2.0, 0.25),
    lin("tone_db", "Tone shelf (3 kHz)", "dB", -15.0, 15.0, 0.0),
    lin("make", "Makeup / level", "x", 0.0, 64.0, 1.0),
    lin("dry", "Dry (parallel)", "x", 0.0, 8.0, 0.0),
    lin("supply_v", "Supply voltage: the output stage soft-clips at its rails (0 = unlimited)", "V", 0.0, 48.0, 9.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "compressor", category: "dynamics", label: "Compressor (feed-forward, zero latency, output stage limited by its supply rails)", stereo: false, params: &PARAMS };

const COMP_PARAMS: [ParamInfo; 5] = [
    lin("threshold", "Threshold", "dB", -100.0, 0.0, -24.0),
    lin("knee", "Knee", "dB", 0.0, 40.0, 30.0),
    lin("ratio", "Ratio", ":1", 1.0, 20.0, 12.0),
    log("attack", "Attack", "s", 0.0, 1.0, 0.003),
    log("release", "Release", "s", 0.0, 1.0, 0.25),
];

pub const COMP_INFO: FamilyInfo = FamilyInfo { id: "comp", category: "dynamics", label: "rig-comp worklet (DynamicsCompressorNode curve, no look-ahead)", stereo: false, params: &COMP_PARAMS };

const LIMITER_PARAMS: [ParamInfo; 5] = [
    lin("threshold", "Threshold", "dB", -100.0, 0.0, -2.0),
    lin("knee", "Knee", "dB", 0.0, 40.0, 0.0),
    lin("ratio", "Ratio", ":1", 1.0, 20.0, 20.0),
    log("attack", "Attack", "s", 0.0, 1.0, 0.0),
    log("release", "Release", "s", 0.0, 1.0, 0.08),
];

pub const LIMITER_INFO: FamilyInfo = FamilyInfo { id: "limiter", category: "dynamics", label: "Master limiter (rig-comp at -2 dB, 20:1, hard knee, no look-ahead)", stereo: false, params: &LIMITER_PARAMS };

const SUB: usize = 32;

/// Digital full scale in volts at the pedal's input: 1 V peak, a hot passive pickup's strum.
pub const VOLTS_PER_FS: f64 = 1.0;

/// Peak output swing (in full scale) of a single-supply output stage on `supply` volts: half the supply
/// around the bias point, less about 0.5 V lost in the output transistor/op-amp. 0 = unlimited.
pub fn rail_peak(supply: f64) -> f64 {
    if supply <= 0.0 {
        0.0
    } else {
        (0.5 * supply - 0.5).max(0.5) / VOLTS_PER_FS
    }
}

/// Linear up to 70% of the swing, then bends smoothly (C1) into `peak`, as an output stage nearing its rails.
#[inline]
pub fn rail_clip(x: f64, peak: f64) -> f64 {
    let knee = 0.7 * peak;
    let a = x.abs();
    if peak <= 0.0 || a <= knee {
        return x;
    }
    let room = peak - knee;
    (knee + room * ((a - knee) / room).tanh()).copysign(x)
}
const LR2_Q_DB: f32 = -6.0206;

pub struct Compressor {
    comp: Comp,
    hp: Biquad,
    lp: Biquad,
    tone: Biquad,
    s: [Smooth; 8],
    split: bool,
    rail: f64,
    width: Width,
}

const S_IN: usize = 0;
const S_THR: usize = 1;
const S_KNEE: usize = 2;
const S_RATIO: usize = 3;
const S_ATK: usize = 4;
const S_REL: usize = 5;
const S_MAKE: usize = 6;
const S_DRY: usize = 7;

impl Compressor {
    pub fn new() -> Self {
        let mut c = Self {
            comp: Comp::default(),
            hp: Biquad::new(Kind::Highpass, 20.0, LR2_Q_DB, 0.0),
            lp: Biquad::new(Kind::Lowpass, 20.0, LR2_Q_DB, 0.0),
            tone: Biquad::new(Kind::Highshelf, 3000.0, 0.7, 0.0),
            s: [Smooth::new(0.0, 0.012); 8],
            split: false,
            rail: rail_peak(9.0),
            width: Width::default(),
        };
        apply_defaults(&mut c, &INFO);
        c
    }
}

impl Default for Compressor {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Compressor {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.comp.prepare(sr);
        self.hp.prepare(sr);
        self.lp.prepare(sr);
        self.tone.prepare(sr);
        for s in &mut self.s {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.s[S_IN].set(v),
            1 => self.split = v >= 0.5,
            2 => {
                self.hp.freq.set(v);
                self.lp.freq.set(v);
            }
            3 => self.s[S_THR].set(v),
            4 => self.s[S_KNEE].set(v),
            5 => self.s[S_RATIO].set(v),
            6 => self.s[S_ATK].set(v),
            7 => self.s[S_REL].set(v),
            8 => self.tone.gain.set(v),
            9 => self.s[S_MAKE].set(v),
            10 => self.s[S_DRY].set(v),
            _ => self.rail = rail_peak(v as f64),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.hp.sync();
            self.lp.sync();
            self.tone.sync();
        }
        let (bufs, n, nch) = channels(io);
        let mut start = 0;
        while start < n {
            let end = (start + SUB).min(n);
            self.comp.curve(self.s[S_THR].v, self.s[S_KNEE].v, self.s[S_RATIO].v);
            let a_c = self.comp.coef(self.s[S_ATK].v);
            let r_c = self.comp.coef(self.s[S_REL].v);
            for i in start..end {
                for k in [S_THR, S_KNEE, S_RATIO, S_ATK, S_REL] {
                    self.s[k].next();
                }
                let gin = self.s[S_IN].next() as f64;
                let make = self.s[S_MAKE].next() as f64;
                let dry = self.s[S_DRY].next() as f64;
                self.hp.update();
                self.lp.update();
                self.tone.update();
                let mut hi = [0.0f64; 2];
                let mut lo = [0.0f64; 2];
                let mut det = 0.0f64;
                for ch in 0..nch {
                    let a = gin * bufs[ch][i] as f64;
                    if self.split {
                        hi[ch] = self.hp.tick(ch, a);
                        lo[ch] = self.lp.tick(ch, a);
                    } else {
                        hi[ch] = a;
                    }
                    det = det.max(hi[ch].abs());
                }
                let k = self.comp.gain(det, a_c, r_c);
                for ch in 0..nch {
                    let x = bufs[ch][i] as f64;
                    let y = self.tone.tick(ch, hi[ch] * k) - lo[ch];
                    bufs[ch][i] = rail_clip(make * y + dry * x, self.rail) as f32;
                }
            }
            start = end;
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.comp.reset();
        self.hp.reset();
        self.lp.reset();
        self.tone.reset();
        for s in &mut self.s {
            s.snap();
        }
    }
}

/// The bare `rig-comp` worklet as a block (also the master limiter).
pub struct RawComp {
    comp: Comp,
    p: [f32; 5],
    info: &'static FamilyInfo,
}

impl RawComp {
    pub fn new(limiter: bool) -> Self {
        let info = if limiter { &LIMITER_INFO } else { &COMP_INFO };
        let mut c = Self { comp: Comp::default(), p: [0.0; 5], info };
        apply_defaults(&mut c, info);
        c
    }
}

impl Block for RawComp {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.comp.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        if let Some(v) = clamp_param(self.info, i, v) {
            self.p[i] = v;
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let (mut bufs, n, nch) = channels(io);
        let mut start = 0;
        while start < n {
            let end = (start + 128).min(n);
            self.comp.curve(self.p[0], self.p[1], self.p[2]);
            let a_c = self.comp.coef(self.p[3]);
            let r_c = self.comp.coef(self.p[4]);
            for i in start..end {
                let mut det = 0.0f64;
                for b in bufs.iter().take(nch) {
                    det = det.max((b[i] as f64).abs());
                }
                let k = self.comp.gain(det, a_c, r_c);
                for b in bufs.iter_mut().take(nch) {
                    b[i] = (b[i] as f64 * k) as f32;
                }
            }
            start = end;
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.comp.reset();
    }
}
