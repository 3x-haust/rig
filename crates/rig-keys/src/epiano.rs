//! Electric pianos: a tine or reed swinging in front of a pickup. The harder the strike, the further it swings
//! into the curved part of the pickup's field, which is where the bark comes from.

use crate::util::{curve, db, note_hz, t60, Glide, Noise, Sine, Tilt};
use crate::{Control, Instrument};

const VOICES: usize = 32;

#[derive(Clone, Copy, Default)]
struct Voice {
    on: bool,
    held: bool,
    note: u8,
    age: u64,
    phase: f32,
    inc: f32,
    swing: f32,
    env: f32,
    decay: f32,
    fall: f32,
    /// Bell and chime modes of the tine: phase, increment, level, decay.
    modes: [[f32; 4]; 2],
    thump: f32,
    thump_fall: f32,
    /// Latest output, so a restruck note can start from there.
    out: f32,
    last: f32,
    ramp: f32,
    gain: f32,
    reed: bool,
}

pub struct EPiano {
    sr: f32,
    sine: Sine,
    voices: [Voice; VOICES],
    clock: u64,
    bend: f32,
    reed: bool,
    bell: f32,
    bark: f32,
    decay: f32,
    depth: Glide,
    rate: f32,
    lfo: f32,
    tilt: Tilt,
    noise: Noise,
}

impl EPiano {
    pub fn new(sr: f32) -> EPiano {
        EPiano {
            sr,
            sine: Sine::new(),
            voices: [Voice::default(); VOICES],
            clock: 0,
            bend: 1.0,
            reed: false,
            bell: 1.0,
            bark: 1.0,
            decay: 1.0,
            depth: Glide::new(0.0, 0.05, sr),
            rate: 5.0,
            lfo: 0.0,
            tilt: Tilt::new(1500.0, sr),
            noise: Noise::new(0x51f3),
        }
    }
}

/// Flux a wedge-shaped magnet sees from a tine at `x`, its rest position a little off centre.
#[inline]
fn tine_pickup(x: f32) -> f32 {
    const OFF: f32 = 0.42;
    let u = x + OFF;
    1.0 / (1.0 + u * u) - 1.0 / (1.0 + OFF * OFF)
}

/// Capacitance between a reed and its plate.
#[inline]
fn reed_pickup(x: f32) -> f32 {
    1.0 / (1.0 - 0.62 * x.clamp(-1.4, 1.4)) - 1.0
}

impl Instrument for EPiano {
    fn note_on(&mut self, note: u8, vel: f32) {
        self.clock += 1;
        let i = (0..VOICES)
            .find(|&i| self.voices[i].on && self.voices[i].note == note)
            .or_else(|| (0..VOICES).find(|&i| !self.voices[i].on))
            .unwrap_or_else(|| (0..VOICES).min_by_key(|&i| (self.voices[i].held, self.voices[i].age)).unwrap_or(0));
        let sr = self.sr;
        let hz = note_hz(note as f32);
        let high = ((note as f32 - 40.0) / 60.0).clamp(0.0, 1.0);
        let last = if self.voices[i].on { self.voices[i].out } else { 0.0 };
        let swing = (0.1 + 0.95 * vel.powf(1.6)) * (1.0 - 0.6 * high) * self.bark;
        let secs = curve(&[(28.0, 11.0), (60.0, 7.0), (84.0, 3.0), (108.0, 1.2)], note as f32) * self.decay * if self.reed { 0.55 } else { 1.0 };
        let mode = |ratio: f32, level: f32, seconds: f32| {
            let inc = hz * ratio / sr;
            // Fade modes out before they reach the top of the band.
            [0.0, inc, level * (1.0 - inc / 0.42).clamp(0.0, 1.0), t60(seconds, sr)]
        };
        let modes = if self.reed {
            [mode(3.02, 0.03 * vel * self.bell, 0.35), mode(8.1, 0.035 * vel * vel * self.bell, 0.06)]
        } else {
            [mode(6.27, 0.11 * vel.powf(1.3) * self.bell, 0.5 - 0.25 * high), mode(17.55, 0.035 * vel * vel * self.bell, 0.08)]
        };
        self.voices[i] = Voice {
            on: true,
            held: true,
            note,
            age: self.clock,
            phase: 0.0,
            inc: hz / sr,
            swing,
            env: 1.0,
            decay: t60(secs, sr),
            fall: 1.0,
            modes,
            thump: 0.02 * vel,
            thump_fall: t60(0.03, sr),
            out: last,
            last,
            ramp: 1.0,
            gain: 0.34 * (0.55 + 0.45 * vel),
            reed: self.reed,
        };
    }

    fn note_off(&mut self, note: u8) {
        let fall = t60(if self.reed { 0.12 } else { 0.2 }, self.sr);
        for v in self.voices.iter_mut().filter(|v| v.on && v.held && v.note == note) {
            v.held = false;
            v.fall = fall;
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        match i {
            0 => self.reed = v >= 0.5,
            1 => self.bell = v / 5.0,
            2 => self.bark = 0.45 + v * 0.11,
            3 => self.decay = 10f32.powf((v - 5.0) / 8.0),
            4 => self.depth.set(v / 10.0),
            5 => self.rate = 0.6 * 14f32.powf(v / 10.0),
            6 => self.tilt.set(v),
            _ => {}
        }
    }

    fn control(&mut self, c: Control) {
        if let Control::Bend(semis) = c {
            self.bend = 2f32.powf(semis / 12.0);
        }
    }

    fn render(&mut self, l: &mut [f32], r: &mut [f32]) {
        let (sine, bend) = (self.sine, self.bend);
        for v in self.voices.iter_mut().filter(|v| v.on) {
            let inc = v.inc * bend;
            for x in l.iter_mut() {
                v.phase += inc;
                v.phase -= v.phase.floor();
                let s = sine.at(v.phase) * v.env * v.swing;
                let mut y = if v.reed { reed_pickup(s) } else { -1.25 * tine_pickup(s) } * v.gain;
                for m in v.modes.iter_mut() {
                    m[0] += m[1] * bend;
                    m[0] -= m[0].floor();
                    y += sine.at(m[0]) * m[2];
                    m[2] *= m[3];
                }
                y += self.noise.next() * v.thump;
                v.thump *= v.thump_fall;
                v.ramp *= 0.99;
                y = y * (1.0 - v.ramp) + v.last * v.ramp;
                v.out = y;
                *x += y;
                v.env *= v.decay * v.fall;
                if !v.held {
                    v.modes[0][2] *= v.fall;
                    v.modes[1][2] *= v.fall;
                }
            }
            if v.env < 1e-4 {
                v.on = false;
            }
        }
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            self.lfo += self.rate / self.sr;
            self.lfo -= self.lfo.floor();
            let w = sine.at(self.lfo);
            let d = self.depth.next();
            let (x, _) = self.tilt.tick(*a, 0.0);
            if self.reed {
                // One lamp, one volume: both sides move together.
                let g = db(-7.0 * d * (0.5 - 0.5 * w));
                *a = x * g;
                *b = x * g;
            } else {
                *a = x * (1.0 - 0.75 * d * (0.5 - 0.5 * w));
                *b = x * (1.0 - 0.75 * d * (0.5 + 0.5 * w));
            }
        }
    }

    fn silent(&self) -> bool {
        self.voices.iter().all(|v| !v.on)
    }
}
