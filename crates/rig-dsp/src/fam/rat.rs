use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Clip, Coefs, Kind, Section, Shape, Smooth};
use crate::registry::{lin, log, FamilyInfo, ParamInfo};
use std::f64::consts::PI;

const PARAMS: [ParamInfo; 3] = [
    lin("dist_r", "Distortion pot resistance", "ohm", 0.0, 100_000.0, 10_000.0),
    log("filter_hz", "Filter corner", "Hz", 100.0, 40_000.0, 8000.0),
    lin("volume", "Volume", "x", 0.0, 16.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "rat", category: "drive", label: "ProCo RAT op-amp stage (G = 1 + R/Z, LM308 GBW, hard clip, RC filter)", stereo: false, params: &PARAMS };

const R1: f64 = 560.0;
const C1: f64 = 4.7e-6;
const R2: f64 = 47.0;
const C2: f64 = 2.2e-6;
const GBW: f64 = 316e3;

/// |G(f)| of the RAT gain stage: 1 + R / Z with Z = (560 + 1/sC1) || (47 + 1/sC2) (ElectroSmash RAT analysis).
pub fn gain_at(r: f64, f: f64) -> f64 {
    let w = 2.0 * PI * f;
    let branch = |res: f64, cap: f64| {
        let im = -1.0 / (w * cap);
        let m = res * res + im * im;
        (res / m, -im / m)
    };
    let (a, b) = branch(R1, C1);
    let (c, d) = branch(R2, C2);
    (1.0 + r * (a + c)).hypot(r * (b + d))
}

pub struct Rat {
    hp: Biquad,
    h1: Section,
    h2: Section,
    gbw: Section,
    dc: Biquad,
    post: Biquad,
    filt: Section,
    clip: Clip,
    r: Smooth,
    fhz: Smooth,
    vol: Smooth,
    sr: f64,
    width: Width,
}

impl Rat {
    pub fn new() -> Self {
        let mut s = Self {
            hp: Biquad::new(Kind::Highpass, 20.0, 0.6, 0.0),
            h1: Section::default(),
            h2: Section::default(),
            gbw: Section::default(),
            dc: Biquad::new(Kind::Highpass, 18.0, 0.7, 0.0),
            post: Biquad::new(Kind::Lowpass, 20000.0, 0.6, 0.0),
            filt: Section::default(),
            clip: Clip::new(Shape::Hard),
            r: Smooth::new(0.0, 0.012),
            fhz: Smooth::new(8000.0, 0.012),
            vol: Smooth::new(1.0, 0.012),
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut s, &INFO);
        s
    }

    fn coefs(&mut self, r: f64, f: f64) {
        self.gbw.c = Coefs::lp1(GBW / gain_at(r, 1000.0), self.sr);
        self.filt.c = Coefs::lp1(f, self.sr);
    }
}

impl Default for Rat {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Rat {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.hp.prepare(sr);
        self.dc.prepare(sr);
        self.post.prepare(sr);
        self.r.prepare(sr);
        self.fhz.prepare(sr);
        self.vol.prepare(sr);
        self.h1.c = Coefs::hp1(1.0 / (2.0 * PI * R1 * C1), self.sr);
        self.h2.c = Coefs::hp1(1.0 / (2.0 * PI * R2 * C2), self.sr);
        self.coefs(self.r.v as f64, self.fhz.v as f64);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.r.set(v),
            1 => self.fhz.set(v),
            _ => self.vol.set(v),
        }
        if self.r.v == self.r.target() && self.fhz.v == self.fhz.target() {
            self.coefs(self.r.v as f64, self.fhz.v as f64);
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.hp.sync();
            self.h1.sync();
            self.h2.sync();
            self.gbw.sync();
            self.dc.sync();
            self.post.sync();
            self.filt.sync();
            self.clip.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            self.hp.update();
            self.dc.update();
            self.post.update();
            let moving = self.r.moving() || self.fhz.moving();
            let r = self.r.next() as f64;
            let f = self.fhz.next() as f64;
            if moving {
                self.coefs(r, f);
            }
            let vol = self.vol.next() as f64;
            let (g1, g2) = (r / R1, r / R2);
            for (ch, buf) in bufs.iter_mut().enumerate().take(nch) {
                let x = buf[i] as f64;
                let a = self.hp.tick(ch, x);
                let gain = a + g1 * self.h1.tick(ch, a) + g2 * self.h2.tick(ch, a);
                let c = self.clip.tick(ch, self.gbw.tick(ch, gain / 24.0));
                let d = self.post.tick(ch, self.dc.tick(ch, c)) * 0.3;
                buf[i] = (self.filt.tick(ch, d) * vol) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.hp.reset();
        self.h1.reset();
        self.h2.reset();
        self.gbw.reset();
        self.dc.reset();
        self.post.reset();
        self.filt.reset();
        self.clip.reset();
        self.r.snap();
        self.fhz.snap();
        self.vol.snap();
        self.coefs(self.r.v as f64, self.fhz.v as f64);
    }
}
