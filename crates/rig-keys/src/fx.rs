//! The effects built into every layer: chorus, then a stereo delay, then a reverb.
//!
//! The delay and reverb knobs set how much goes in, so turning one down lets what is already ringing fade by itself.

use crate::util::{t60, Glide, Line, Lp, Sine};

pub const REVERB: usize = 0;
pub const SIZE: usize = 1;
pub const DELAY: usize = 2;
pub const TIME: usize = 3;
pub const FEEDBACK: usize = 4;
pub const CHORUS: usize = 5;
pub const PARAMS: usize = 6;

const LINES: usize = 8;
/// Seconds; no two share a common beat.
const LENGTHS: [f32; LINES] = [0.0317, 0.0371, 0.0413, 0.0477, 0.0531, 0.0599, 0.0673, 0.0739];
const DIFFUSE: [[f32; 4]; 2] = [[0.00471, 0.00360, 0.01268, 0.00927], [0.00503, 0.00331, 0.01217, 0.00983]];
const LONGEST_DELAY: f32 = 1.0;
/// Below this nothing is heard, about -110 dB.
const FLOOR: f32 = 3e-6;

struct Allpass {
    line: Line,
    len: f32,
}

impl Allpass {
    #[inline]
    fn tick(&mut self, x: f32) -> f32 {
        let d = self.line.read(self.len);
        let v = x + d * 0.62;
        self.line.write(v);
        d - v * 0.62
    }
}

struct Reverb {
    before: [Line; 2],
    wait: f32,
    cut: [Lp; 2],
    diffuse: [[Allpass; 4]; 2],
    lines: [Line; LINES],
    len: [f32; LINES],
    gain: [f32; LINES],
    damp: [Lp; LINES],
    phase: f32,
    step: f32,
    sway: f32,
    level: Glide,
    sr: f32,
}

impl Reverb {
    fn new(sr: f32) -> Reverb {
        let line = |s: f32| Line::new((s * sr) as usize + 32);
        let mut r = Reverb {
            before: [line(0.016), line(0.016)],
            wait: 0.014 * sr,
            cut: [Lp::new(140.0, sr); 2],
            diffuse: DIFFUSE.map(|c| c.map(|s| Allpass { line: line(s), len: (s * sr).round() })),
            lines: LENGTHS.map(line),
            len: LENGTHS.map(|s| (s * sr).round()),
            gain: [0.0; LINES],
            damp: [Lp::new(5200.0, sr); LINES],
            phase: 0.0,
            step: 0.43 / sr,
            sway: 0.00012 * sr,
            level: Glide::new(0.0, 0.05, sr),
            sr,
        };
        r.size(5.0);
        r
    }

    fn size(&mut self, v: f32) {
        let seconds = 0.5 * 18f32.powf(v / 10.0);
        let fall = t60(seconds, self.sr);
        for (g, n) in self.gain.iter_mut().zip(self.len) {
            *g = fall.powf(n);
        }
        // A longer tail holds more sound at once.
        self.level.set(0.42 * (2.0 / seconds).powf(0.4));
    }

    #[inline]
    fn tick(&mut self, sine: &Sine, l: f32, r: f32) -> (f32, f32) {
        let mut x = [l, r];
        for c in 0..2 {
            self.before[c].write(x[c]);
            let v = self.before[c].read(self.wait);
            let mut v = v - self.cut[c].tick(v);
            for a in self.diffuse[c].iter_mut() {
                v = a.tick(v);
            }
            x[c] = v;
        }
        self.phase += self.step;
        self.phase -= self.phase.floor();
        let (s, c) = (sine.at(self.phase) * self.sway, sine.at(self.phase + 0.25) * self.sway);
        let sway = [s, c, -s, -c, c, s, -c, -s];
        let mut y = [0.0; LINES];
        for i in 0..LINES {
            y[i] = self.damp[i].tick(self.lines[i].read(self.len[i] + sway[i]) * self.gain[i]);
        }
        let g = self.level.next();
        let out = ((y[0] - y[2] + y[4] - y[6]) * g, (y[1] - y[3] + y[5] - y[7]) * g);
        // Hadamard mixing keeps the energy and spreads every line into all the others.
        for half in [1, 2, 4] {
            for i in 0..LINES {
                if i & half == 0 {
                    let (a, b) = (y[i], y[i + half]);
                    (y[i], y[i + half]) = (a + b, a - b);
                }
            }
        }
        for i in 0..LINES {
            self.lines[i].write(y[i] * 0.353_553_4 + x[i & 1]);
        }
        out
    }
}

pub struct Fx {
    sine: Sine,
    amount: [Glide; PARAMS],
    voices: [Line; 2],
    turn: f32,
    echo: [Line; 2],
    tone: [Lp; 2],
    reverb: Reverb,
    sr: f32,
    /// Whether anything may still be ringing.
    live: bool,
    quiet: usize,
}

impl Fx {
    pub fn new(sr: f32) -> Fx {
        let mut amount = [Glide::new(0.0, 0.03, sr); PARAMS];
        amount[TIME] = Glide::new(0.35 * sr, 0.12, sr);
        Fx {
            sine: Sine::new(),
            amount,
            voices: [Line::new((0.03 * sr) as usize), Line::new((0.03 * sr) as usize)],
            turn: 0.0,
            echo: [Line::new((LONGEST_DELAY * sr) as usize + 8), Line::new((LONGEST_DELAY * sr) as usize + 8)],
            tone: [Lp::new(4200.0, sr); 2],
            reverb: Reverb::new(sr),
            sr,
            live: false,
            quiet: 0,
        }
    }

    pub fn set_param(&mut self, index: usize, value: f32) {
        let v = value.clamp(0.0, 10.0);
        match index {
            DELAY => self.amount[DELAY].set((v / 10.0).powf(1.5) * 0.9),
            TIME => self.amount[TIME].set(0.04 * 25f32.powf(v / 10.0) * self.sr),
            FEEDBACK => self.amount[FEEDBACK].set(v * 0.08),
            REVERB => self.amount[REVERB].set((v / 10.0).powf(1.5)),
            SIZE => self.reverb.size(v),
            CHORUS => self.amount[CHORUS].set(v / 10.0),
            _ => {}
        }
    }

    /// Jumps to the current settings, for a layer that has not sounded yet.
    pub fn settle(&mut self) {
        for g in self.amount.iter_mut().chain([&mut self.reverb.level]) {
            g.value = g.target;
        }
    }

    pub fn silent(&self) -> bool {
        !self.live
    }

    pub fn process(&mut self, l: &mut [f32], r: &mut [f32]) {
        let sends = self.amount[DELAY].target > 0.0 || self.amount[REVERB].target > 0.0;
        if !sends && !self.live && self.amount[CHORUS].target == 0.0 && self.amount[CHORUS].value < 1e-4 {
            return;
        }
        let mut peak = 0.0f32;
        let ring = sends || self.live;
        for (l, r) in l.iter_mut().zip(r.iter_mut()) {
            let c = self.amount[CHORUS].next();
            self.voices[0].write(*l);
            self.voices[1].write(*r);
            self.turn += 0.62 / self.sr;
            self.turn -= self.turn.floor();
            let at = |phase: f32| (0.0095 + 0.0026 * self.sine.at(self.turn + phase)) * self.sr;
            let (a, b) = (self.voices[0].read(at(0.0)), self.voices[1].read(at(0.5)));
            let (a2, b2) = (self.voices[0].read(at(0.29) * 1.6), self.voices[1].read(at(0.79) * 1.6));
            let dry = 1.0 - 0.35 * c;
            *l = *l * dry + (a + b2 * 0.6) * c * 0.5;
            *r = *r * dry + (b + a2 * 0.6) * c * 0.5;
            if !ring {
                continue;
            }

            let (send, time, back) = (self.amount[DELAY].next(), self.amount[TIME].next(), self.amount[FEEDBACK].next());
            let (el, er) = (self.echo[0].read(time - 1.0), self.echo[1].read(time - 1.0));
            // Each repeat crosses to the other side a little and loses some top.
            self.echo[0].write(*l * send + self.tone[0].tick(el * 0.6 + er * 0.4) * back);
            self.echo[1].write(*r * send + self.tone[1].tick(er * 0.6 + el * 0.4) * back);
            *l += el;
            *r += er;

            let send = self.amount[REVERB].next();
            let (a, b) = self.reverb.tick(&self.sine, *l * send, *r * send);
            *l += a;
            *r += b;
            peak = peak.max(l.abs()).max(r.abs());
        }
        if ring {
            self.quiet = if peak > FLOOR { 0 } else { self.quiet + l.len() };
            // Longer than the longest gap between repeats.
            self.live = self.quiet < ((LONGEST_DELAY + 0.1) * self.sr) as usize;
        }
    }
}
