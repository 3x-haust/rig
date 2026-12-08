use super::{apply_defaults, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::track::Tracker;
use crate::dsp::Smooth;
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

pub const MODES: [&str; 3] = ["latch", "momentary", "auto"];
const SLOTS: usize = 3;
const RING_S: f64 = 1.0;
const GRAIN_MAX_S: f64 = 0.5;

const PARAMS: [ParamInfo; 9] = [
    lin("dry", "Dry", "x", 0.0, 4.0, 1.0),
    lin("wet", "Frozen level", "x", 0.0, 4.0, 1.0),
    choice("mode", "What a new note does", &MODES, 1.0),
    log("speed_s", "Fade in / fade out of a frozen sound", "s", 0.002, 8.0, 0.05),
    lin("layer", "Older layers kept (latch)", "", 0.0, 1.0, 0.5),
    log("gliss_s", "Crossfade from one frozen sound to the next", "s", 0.0, 4.0, 0.0),
    log("grain_s", "Length of the frozen loop", "s", 0.04, GRAIN_MAX_S as f32, 0.16),
    lin("trigger_db", "Note trigger threshold", "dB", -80.0, 0.0, -40.0),
    log("hold_s", "Auto: how long a frozen sound holds before fading (8 = until the next note)", "s", 0.02, 8.0, 8.0),
];

pub const INFO: FamilyInfo = FamilyInfo {
    id: "freeze",
    category: "freeze",
    label: "Sound freeze / sustainer: on each note a short slice is captured and looped with two crossfaded heads; latch layers, momentary holds, auto re-freezes",
    stereo: false,
    params: &PARAMS,
};

struct Slot {
    buf: Vec<f32>,
    len: usize,
    pos: usize,
    level: f64,
    target: f64,
    rate: f64,
    age: f64,
}

pub struct Freeze {
    p: [f32; 9],
    dry: Smooth,
    wet: Smooth,
    ring: Vec<f32>,
    w: usize,
    slots: [Slot; SLOTS],
    next: usize,
    pending: i64,
    trk: Tracker,
    sr: f64,
}

impl Freeze {
    pub fn new() -> Self {
        let mut f = Self {
            p: PARAMS.map(|p| p.default),
            dry: Smooth::new(1.0, 0.012),
            wet: Smooth::new(1.0, 0.012),
            ring: Vec::new(),
            w: 0,
            slots: std::array::from_fn(|_| Slot { buf: Vec::new(), len: 0, pos: 0, level: 0.0, target: 0.0, rate: 0.0, age: 0.0 }),
            next: 0,
            pending: -1,
            trk: Tracker::default(),
            sr: 48000.0,
        };
        apply_defaults(&mut f, &INFO);
        f
    }

    fn v(&self, i: usize) -> f64 {
        self.p[i] as f64
    }

    fn rate(&self, s: f64) -> f64 {
        1.0 / (s.max(0.0005) * self.sr)
    }

    fn capture(&mut self) {
        let mode = self.p[2].round() as usize;
        let speed = self.rate(self.v(3));
        let gliss = if self.v(5) > 0.001 { self.rate(self.v(5)) } else { speed };
        let keep = self.v(4);
        let mut len = (self.v(6) * self.sr) as usize;
        let per = self.trk.period;
        if per > 0.0 {
            len = ((len as f64 / per).round().max(1.0) * per) as usize;
        }
        let cap = self.slots[0].buf.len();
        let len = len.clamp(64, cap);
        for (k, s) in self.slots.iter_mut().enumerate() {
            if k == self.next || s.target == 0.0 {
                continue;
            }
            if mode == 0 {
                s.target *= keep;
                s.rate = gliss;
            } else {
                s.target = 0.0;
                s.rate = gliss;
            }
        }
        let n = self.ring.len();
        let start = (self.w + n - len) % n;
        let slot = &mut self.slots[self.next];
        for i in 0..len {
            slot.buf[i] = self.ring[(start + i) % n];
        }
        slot.len = len;
        slot.pos = 0;
        slot.level = 0.0;
        slot.target = 1.0;
        slot.rate = if mode == 0 { gliss } else { speed.min(gliss) };
        slot.age = 0.0;
        self.next = (self.next + 1) % SLOTS;
    }
}

impl Default for Freeze {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Freeze {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        self.ring = vec![0.0; (RING_S * self.sr) as usize];
        for s in &mut self.slots {
            s.buf = vec![0.0; (GRAIN_MAX_S * self.sr) as usize];
        }
        self.dry.prepare(sr);
        self.wet.prepare(sr);
        self.trk.prepare(sr);
        self.reset();
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        self.p[i] = v;
        match i {
            0 => self.dry.set(v),
            1 => self.wet.set(v),
            _ => {}
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let n = io.l.len().min(io.r.len());
        if self.ring.is_empty() {
            return mono_out(io);
        }
        let stereo = io.stereo;
        self.trk.onset_db = self.v(7);
        let mode = self.p[2].round() as usize;
        let hold = self.v(8);
        let decay = self.rate(self.v(3) * 4.0);
        let delay = (0.05 * self.sr) as i64;
        let ring_n = self.ring.len();
        for i in 0..n {
            let (xl, xr) = (io.l[i], if stereo { io.r[i] } else { io.l[i] });
            let x = 0.5 * (xl + xr);
            self.ring[self.w] = x;
            self.w = (self.w + 1) % ring_n;
            self.trk.tick(x as f64);
            if self.trk.onset {
                self.pending = delay;
            }
            if self.pending >= 0 {
                if self.pending == 0 {
                    self.capture();
                }
                self.pending -= 1;
            }
            let mut wet = 0.0f64;
            for s in self.slots.iter_mut() {
                if s.len == 0 || (s.level <= 1e-5 && s.target == 0.0) {
                    s.level = 0.0;
                    continue;
                }
                if mode == 2 && s.target > 0.0 && hold < 7.9 {
                    s.age += 1.0 / self.sr;
                    if s.age > hold {
                        s.target = 0.0;
                        s.rate = decay;
                    }
                }
                let d = s.target - s.level;
                s.level += d.clamp(-s.rate, s.rate);
                let l = s.len;
                let h = l / 2;
                let a = s.pos;
                let b = (s.pos + h) % l;
                let wa = (std::f64::consts::PI * a as f64 / l as f64).sin().powi(2);
                wet += s.level * (wa * s.buf[a] as f64 + (1.0 - wa) * s.buf[b] as f64);
                s.pos = (s.pos + 1) % l;
            }
            let (dry, wet) = (self.dry.next() as f64, self.wet.next() as f64 * wet);
            io.l[i] = (dry * xl as f64 + wet) as f32;
            if stereo {
                io.r[i] = (dry * xr as f64 + wet) as f32;
            }
        }
        if stereo {
            return true;
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.ring.iter_mut().for_each(|x| *x = 0.0);
        self.w = 0;
        for s in &mut self.slots {
            s.len = 0;
            s.pos = 0;
            s.level = 0.0;
            s.target = 0.0;
            s.age = 0.0;
        }
        self.next = 0;
        self.pending = -1;
        self.trk.reset();
        self.dry.snap();
        self.wet.snap();
    }

    fn tail(&self) -> usize {
        (self.v(3) * 4.0 * self.sr) as usize + (self.v(8).min(2.0) * self.sr) as usize
    }
}
