use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::clip::SHAPES;
use crate::dsp::{Biquad, Clip, Kind, Rect, Shape, Smooth};
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const HUMP_KINDS: [&str; 2] = ["peaking", "highshelf"];
pub const TONE_MODES: [&str; 4] = ["off", "lowpass", "scoop", "shelf"];

pub mod p {
    pub const HP_HZ: usize = 0;
    pub const HP_Q: usize = 1;
    pub const HUMP_KIND: usize = 2;
    pub const HUMP_HZ: usize = 3;
    pub const HUMP_Q: usize = 4;
    pub const HUMP_DB: usize = 5;
    pub const DRIVE: usize = 6;
    pub const SHAPE: usize = 7;
    pub const BIAS: usize = 8;
    pub const DC_HZ: usize = 9;
    pub const POST_LP_HZ: usize = 10;
    pub const DIRTY: usize = 11;
    pub const CLEAN: usize = 12;
    pub const STAGE2: usize = 13;
    pub const S2_HP_HZ: usize = 14;
    pub const S2_GAIN: usize = 15;
    pub const S2_LP_HZ: usize = 16;
    pub const S2_OUT: usize = 17;
    pub const OCT: usize = 18;
    pub const OCT_GAIN: usize = 19;
    pub const TONE_MODE: usize = 20;
    pub const TONE_HZ: usize = 21;
    pub const TONE_DB: usize = 22;
    pub const SCOOP_LP_HZ: usize = 23;
    pub const SCOOP_HP_HZ: usize = 24;
    pub const SCOOP_LP: usize = 25;
    pub const SCOOP_HP: usize = 26;
    pub const SCOOP_FLAT: usize = 27;
    pub const FILTER_HZ: usize = 28;
    pub const LEVEL: usize = 29;
    pub const OUTER_DRY: usize = 30;
    pub const OUTER_WET: usize = 31;
}

const PARAMS: [ParamInfo; 32] = [
    log("hp_hz", "Input high-pass", "Hz", 5.0, 2000.0, 100.0),
    lin("hp_q", "Input high-pass resonance", "dB", -10.0, 20.0, 0.6),
    choice("hump_kind", "Pre-clip EQ type", &HUMP_KINDS, 0.0),
    log("hump_hz", "Pre-clip EQ frequency", "Hz", 20.0, 20000.0, 1000.0),
    lin("hump_q", "Pre-clip EQ Q", "", 0.1, 10.0, 0.7),
    lin("hump_db", "Pre-clip EQ gain", "dB", -24.0, 24.0, 0.0),
    log("drive", "Drive (gain into the clipper, 1/24 = unity knee)", "x", 0.0, 2000.0, 1.0),
    choice("shape", "Clipping", &SHAPES, 0.0),
    lin("bias", "Bias offset", "", -0.5, 0.5, 0.0),
    log("dc_hz", "DC blocker (0 = off)", "Hz", 0.0, 200.0, 18.0),
    log("post_lp_hz", "Post-clip low-pass (0 = off)", "Hz", 0.0, 22000.0, 7000.0),
    lin("dirty", "Driven path gain", "x", 0.0, 4.0, 0.35),
    lin("clean", "Clean path gain", "x", -2.0, 4.0, 0.0),
    toggle("stage2", "Second clipping stage", 0.0),
    log("s2_hp_hz", "Stage 2 high-pass (0 = off)", "Hz", 0.0, 2000.0, 120.0),
    log("s2_gain", "Stage 2 gain", "x", 0.0, 1000.0, 14.0 / 24.0),
    log("s2_lp_hz", "Stage 2 low-pass (0 = off)", "Hz", 0.0, 22000.0, 4000.0),
    lin("s2_out", "Stage 2 output", "x", 0.0, 4.0, 1.0),
    toggle("oct", "Octave-up rectifier", 0.0),
    lin("oct_gain", "Octave-up level", "x", 0.0, 4.0, 0.5),
    choice("tone_mode", "Tone stage", &TONE_MODES, 1.0),
    log("tone_hz", "Tone frequency", "Hz", 20.0, 22000.0, 6000.0),
    lin("tone_db", "Tone shelf gain", "dB", -30.0, 30.0, 0.0),
    log("scoop_lp_hz", "Scoop low-pass", "Hz", 20.0, 20000.0, 600.0),
    log("scoop_hp_hz", "Scoop high-pass", "Hz", 20.0, 20000.0, 1300.0),
    lin("scoop_lp", "Scoop low-pass level", "x", 0.0, 4.0, 0.5),
    lin("scoop_hp", "Scoop high-pass level", "x", 0.0, 4.0, 0.5),
    lin("scoop_flat", "Scoop bypass level", "x", 0.0, 4.0, 0.0),
    log("filter_hz", "Output low-pass", "Hz", 20.0, 22000.0, 20000.0),
    lin("level", "Level", "x", 0.0, 16.0, 1.0),
    lin("outer_dry", "Parallel clean (bass blend)", "x", 0.0, 4.0, 0.0),
    lin("outer_wet", "Parallel driven (bass blend)", "x", 0.0, 4.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "drive", category: "drive", label: "Drive (overdrive, distortion, fuzz, boost, bass preamp)", stereo: false, params: &PARAMS };

pub struct Drive {
    hp: Biquad,
    hump: Biquad,
    dc: Biquad,
    post: Biquad,
    s2hp: Biquad,
    s2lp: Biquad,
    hpo: Biquad,
    tone: Biquad,
    slp: Biquad,
    shp: Biquad,
    filt: Biquad,
    clip: Clip,
    rest: Clip,
    clip2: Clip,
    rect: Rect,
    g: [Smooth; 13],
    dc_on: bool,
    post_on: bool,
    stage2: bool,
    s2hp_on: bool,
    s2lp_on: bool,
    oct: bool,
    tone_mode: u8,
    width: Width,
}

const G_DRIVE: usize = 0;
const G_BIAS: usize = 1;
const G_DIRTY: usize = 2;
const G_CLEAN: usize = 3;
const G_S2: usize = 4;
const G_S2OUT: usize = 5;
const G_OCT: usize = 6;
const G_SLP: usize = 7;
const G_SHP: usize = 8;
const G_FLAT: usize = 9;
const G_LEVEL: usize = 10;
const G_ODRY: usize = 11;
const G_OWET: usize = 12;

impl Drive {
    pub fn new() -> Self {
        let mut d = Self {
            hp: Biquad::new(Kind::Highpass, 100.0, 0.6, 0.0),
            hump: Biquad::new(Kind::Peaking, 1000.0, 0.7, 0.0),
            dc: Biquad::new(Kind::Highpass, 18.0, 0.7, 0.0),
            post: Biquad::new(Kind::Lowpass, 7000.0, 0.6, 0.0),
            s2hp: Biquad::new(Kind::Highpass, 120.0, 0.7, 0.0),
            s2lp: Biquad::new(Kind::Lowpass, 4000.0, 0.6, 0.0),
            hpo: Biquad::new(Kind::Highpass, 200.0, 0.7, 0.0),
            tone: Biquad::new(Kind::Lowpass, 6000.0, 0.5, 0.0),
            slp: Biquad::new(Kind::Lowpass, 600.0, 0.5, 0.0),
            shp: Biquad::new(Kind::Highpass, 1300.0, 0.5, 0.0),
            filt: Biquad::new(Kind::Lowpass, 20000.0, 0.6, 0.0),
            clip: Clip::new(Shape::Soft),
            rest: Clip::new(Shape::Soft),
            clip2: Clip::new(Shape::Soft),
            rect: Rect::default(),
            g: [Smooth::new(0.0, 0.012); 13],
            dc_on: true,
            post_on: true,
            stage2: false,
            s2hp_on: true,
            s2lp_on: true,
            oct: false,
            tone_mode: 1,
            width: Width::default(),
        };
        apply_defaults(&mut d, &INFO);
        d
    }

    fn filters(&mut self) -> [&mut Biquad; 11] {
        [&mut self.hp, &mut self.hump, &mut self.dc, &mut self.post, &mut self.s2hp, &mut self.s2lp, &mut self.hpo, &mut self.tone, &mut self.slp, &mut self.shp, &mut self.filt]
    }
}

impl Default for Drive {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Drive {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        for f in self.filters() {
            f.prepare(sr);
        }
        for g in &mut self.g {
            g.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            p::HP_HZ => self.hp.freq.set(v),
            p::HP_Q => self.hp.q.set(v),
            p::HUMP_KIND => self.hump.set_kind(if v >= 0.5 { Kind::Highshelf } else { Kind::Peaking }),
            p::HUMP_HZ => self.hump.freq.set(v),
            p::HUMP_Q => self.hump.q.set(v),
            p::HUMP_DB => self.hump.gain.set(v),
            p::DRIVE => self.g[G_DRIVE].set(v),
            p::SHAPE => {
                self.clip.set_shape(Shape::from_index(v));
                self.rest.set_shape(Shape::from_index(v));
            }
            p::BIAS => self.g[G_BIAS].set(v),
            p::DC_HZ => {
                self.dc_on = v > 0.0;
                if self.dc_on {
                    self.dc.freq.set(v)
                }
            }
            p::POST_LP_HZ => {
                self.post_on = v > 0.0;
                if self.post_on {
                    self.post.freq.set(v)
                }
            }
            p::DIRTY => self.g[G_DIRTY].set(v),
            p::CLEAN => self.g[G_CLEAN].set(v),
            p::STAGE2 => self.stage2 = v >= 0.5,
            p::S2_HP_HZ => {
                self.s2hp_on = v > 0.0;
                if self.s2hp_on {
                    self.s2hp.freq.set(v)
                }
            }
            p::S2_GAIN => self.g[G_S2].set(v),
            p::S2_LP_HZ => {
                self.s2lp_on = v > 0.0;
                if self.s2lp_on {
                    self.s2lp.freq.set(v)
                }
            }
            p::S2_OUT => self.g[G_S2OUT].set(v),
            p::OCT => self.oct = v >= 0.5,
            p::OCT_GAIN => self.g[G_OCT].set(v),
            p::TONE_MODE => {
                self.tone_mode = v.round() as u8;
                let (k, q) = if self.tone_mode == 3 { (Kind::Highshelf, 0.7) } else { (Kind::Lowpass, 0.5) };
                self.tone.set_kind(k);
                self.tone.q.set(q);
            }
            p::TONE_HZ => self.tone.freq.set(v),
            p::TONE_DB => self.tone.gain.set(v),
            p::SCOOP_LP_HZ => self.slp.freq.set(v),
            p::SCOOP_HP_HZ => self.shp.freq.set(v),
            p::SCOOP_LP => self.g[G_SLP].set(v),
            p::SCOOP_HP => self.g[G_SHP].set(v),
            p::SCOOP_FLAT => self.g[G_FLAT].set(v),
            p::FILTER_HZ => self.filt.freq.set(v),
            p::LEVEL => self.g[G_LEVEL].set(v),
            p::OUTER_DRY => self.g[G_ODRY].set(v),
            p::OUTER_WET => self.g[G_OWET].set(v),
            _ => {}
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            for f in self.filters() {
                f.sync();
            }
            self.clip.sync();
            self.clip2.sync();
            self.rect.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        let filters_moving = self.filters().iter().any(|f| f.busy());
        let gains_moving = self.g.iter().any(Smooth::busy);
        let mut g = self.g.map(|s| s.v as f64);
        for i in 0..n {
            if filters_moving {
                for f in self.filters() {
                    f.update();
                }
            }
            if gains_moving {
                for (v, s) in g.iter_mut().zip(&mut self.g) {
                    *v = s.next() as f64;
                }
            }
            let rest = self.rest.tick(0, g[G_BIAS]);
            for (ch, buf) in bufs.iter_mut().enumerate().take(nch) {
                let x = buf[i] as f64;
                let a = self.hump.tick(ch, self.hp.tick(ch, x));
                let mut c = self.clip.tick(ch, g[G_DRIVE] * a + g[G_BIAS]) - rest;
                if self.dc_on {
                    c = self.dc.tick(ch, c);
                }
                if self.post_on {
                    c = self.post.tick(ch, c);
                }
                let mut sum = g[G_CLEAN] * x;
                if self.oct {
                    sum += g[G_OCT] * self.hpo.tick(ch, self.rect.tick(ch, 0.5 * c));
                }
                let mut d = g[G_DIRTY] * c;
                if self.stage2 {
                    if self.s2hp_on {
                        d = self.s2hp.tick(ch, d);
                    }
                    d = self.clip2.tick(ch, g[G_S2] * d);
                    if self.s2lp_on {
                        d = self.s2lp.tick(ch, d);
                    }
                    d *= g[G_S2OUT];
                }
                sum += d;
                let t = match self.tone_mode {
                    0 => sum,
                    2 => g[G_SLP] * self.slp.tick(ch, sum) + g[G_SHP] * self.shp.tick(ch, sum) + g[G_FLAT] * sum,
                    _ => self.tone.tick(ch, sum),
                };
                let y = self.filt.tick(ch, t) * g[G_LEVEL];
                buf[i] = (g[G_ODRY] * x + g[G_OWET] * y) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        for f in self.filters() {
            f.reset();
        }
        self.clip.reset();
        self.rest.reset();
        self.clip2.reset();
        self.rect.reset();
        for g in &mut self.g {
            g.snap();
        }
    }
}
