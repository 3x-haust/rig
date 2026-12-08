use super::{apply_defaults, channels, clamp_param, Width};
use crate::block::{Block, Buffers};
use crate::dsp::reverb::{Space, Tank, SPACES};
use crate::dsp::{Biquad, Delay, Kind, Smooth};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 7] = [
    choice("space", "Reverb type", &SPACES, 3.0),
    log("decay_s", "Decay (RT60)", "s", 0.1, 30.0, 2.0),
    lin("pre_s", "Pre-delay", "s", 0.0, 0.25, 0.02),
    log("tone_hz", "Tone (wet low-pass)", "Hz", 500.0, 22000.0, 6000.0),
    log("hp_hz", "Wet high-pass", "Hz", 10.0, 1000.0, 120.0),
    lin("dry", "Dry", "x", 0.0, 4.0, 1.0),
    lin("wet", "Wet", "x", 0.0, 8.0, 0.3),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "reverb", category: "reverb", label: "Reverb (spring, Dattorro plate, FDN room/hall/ambient), mono in, stereo out", stereo: true, params: &PARAMS };

const SUB: usize = 32;

pub struct Reverb {
    tank: Tank,
    pre: Delay,
    hp: Biquad,
    tone: Biquad,
    space: Space,
    decay: Smooth,
    pre_s: Smooth,
    dry: Smooth,
    wet: Smooth,
    sr: f64,
    width: Width,
}

impl Reverb {
    pub fn new() -> Self {
        let mut r = Self {
            tank: Tank::default(),
            pre: Delay::default(),
            hp: Biquad::new(Kind::Highpass, 120.0, 0.6, 0.0),
            tone: Biquad::new(Kind::Lowpass, 6000.0, 0.6, 0.0),
            space: Space::Hall,
            decay: Smooth::new(2.0, 0.05),
            pre_s: Smooth::new(0.02, 0.012),
            dry: Smooth::new(1.0, 0.012),
            wet: Smooth::new(0.3, 0.012),
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut r, &INFO);
        r
    }
}

impl Default for Reverb {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Reverb {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.tank.prepare(sr);
        self.pre.prepare((0.26 * self.sr) as usize);
        self.hp.prepare(sr);
        self.tone.prepare(sr);
        for s in [&mut self.decay, &mut self.pre_s, &mut self.dry, &mut self.wet] {
            s.prepare(sr);
        }
        self.tank.configure(self.space, self.decay.v as f64);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.space = Space::from_index(v),
            1 => self.decay.set(v),
            2 => self.pre_s.set(v),
            3 => self.tone.freq.set(v),
            4 => self.hp.freq.set(v),
            5 => self.dry.set(v),
            _ => self.wet.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let stereo_in = io.stereo;
        if self.width.enter(true) {
            self.hp.sync();
            self.tone.sync();
        }
        let (bufs, n, _) = channels(io);
        let mut start = 0;
        while start < n {
            let end = (start + SUB).min(n);
            self.tank.configure(self.space, self.decay.v as f64);
            for i in start..end {
                self.decay.next();
                self.hp.update();
                self.tone.update();
                let (l, r) = (bufs[0][i] as f64, if stereo_in { bufs[1][i] as f64 } else { bufs[0][i] as f64 });
                let x = 0.5 * (l + r);
                let d = (self.pre_s.next() as f64 * self.sr).max(1.0);
                let pre = self.pre.linear(0, d);
                self.pre.write(0, x);
                self.pre.advance();
                let (wl, wr) = self.tank.tick(pre);
                let (dry, wet) = (self.dry.next() as f64, self.wet.next() as f64);
                let yl = self.tone.tick(0, self.hp.tick(0, wl));
                let yr = self.tone.tick(1, self.hp.tick(1, wr));
                bufs[0][i] = (dry * l + wet * yl) as f32;
                bufs[1][i] = (dry * r + wet * yr) as f32;
            }
            start = end;
        }
        true
    }

    fn reset(&mut self) {
        self.tank.clear();
        self.pre.reset();
        self.hp.reset();
        self.tone.reset();
        for s in [&mut self.decay, &mut self.pre_s, &mut self.dry, &mut self.wet] {
            s.snap();
        }
    }

    fn tail(&self) -> usize {
        ((self.decay.target() as f64 * 1.2 + self.pre_s.target() as f64 + 0.1) * self.sr) as usize
    }
}
