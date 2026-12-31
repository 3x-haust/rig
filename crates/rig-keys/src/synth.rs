//! Two-oscillator subtractive synth with unison, a four-pole filter, two envelopes, one LFO and an ensemble chorus.

use crate::util::{coeff, note_hz, Glide, Line, Noise, Sine};
use crate::{Control, Instrument};

const VOICES: usize = 16;
const UNISON: usize = 7;
/// Samples between envelope, LFO and filter updates.
const STEP: usize = 8;

const WAVE1: usize = 0;
const WAVE2: usize = 1;
const PITCH2: usize = 2;
const FINE2: usize = 3;
const MIX: usize = 4;
const SUB: usize = 5;
const NOISE: usize = 6;
const VOICES1: usize = 7;
const SPREAD: usize = 8;
const CUTOFF: usize = 9;
const RESO: usize = 10;
const FILTER_ENV: usize = 11;
const F_ATTACK: usize = 12;
const F_DECAY: usize = 13;
const F_SUSTAIN: usize = 14;
const ATTACK: usize = 15;
const DECAY: usize = 16;
const SUSTAIN: usize = 17;
const RELEASE: usize = 18;
const LFO_RATE: usize = 19;
const VIBRATO: usize = 20;
const LFO_FILTER: usize = 21;
const PORTAMENTO: usize = 22;
const MODE: usize = 23;
const CHORUS: usize = 24;
const TOUCH: usize = 25;
const FM: usize = 26;
pub const PARAMS: usize = 27;

#[derive(Clone, Copy, PartialEq, Default)]
enum Stage {
    #[default]
    Off,
    Attack,
    Decay,
    Release,
}

#[derive(Clone, Copy, Default)]
struct Env {
    stage: Stage,
    v: f32,
}

#[derive(Clone, Copy, Default)]
struct Rates {
    attack: f32,
    decay: f32,
    sustain: f32,
    release: f32,
}

impl Env {
    fn on(&mut self) {
        self.stage = Stage::Attack;
    }

    fn off(&mut self) {
        if self.stage != Stage::Off {
            self.stage = Stage::Release;
        }
    }

    #[inline]
    fn next(&mut self, r: &Rates) -> f32 {
        match self.stage {
            Stage::Off => {}
            Stage::Attack => {
                // Aim past the top so the rise is nearly straight.
                self.v += (1.3 - self.v) * r.attack;
                if self.v >= 1.0 {
                    self.v = 1.0;
                    self.stage = Stage::Decay;
                }
            }
            Stage::Decay => self.v += (r.sustain - self.v) * r.decay,
            Stage::Release => {
                self.v -= self.v * r.release;
                if self.v < 1e-4 {
                    self.v = 0.0;
                    self.stage = Stage::Off;
                }
            }
        }
        self.v
    }
}

#[derive(Clone, Copy, Default)]
struct Svf {
    a: f32,
    b: f32,
}

impl Svf {
    #[inline]
    fn low(&mut self, x: f32, g: f32, k: f32) -> f32 {
        let h = 1.0 / (1.0 + g * (g + k));
        let v1 = (self.a + g * (x - self.b)) * h;
        let v2 = self.b + g * v1;
        self.a = 2.0 * v1 - self.a;
        self.b = 2.0 * v2 - self.b;
        v2
    }
}

#[derive(Clone, Copy, Default)]
struct Voice {
    note: u8,
    age: u64,
    vel: f32,
    pitch: f32,
    p1: [f32; UNISON],
    p2: f32,
    sub: f32,
    amp: Env,
    filter: Env,
    svf: [[Svf; 2]; 2],
    g: f32,
    level: f32,
}

pub struct Synth {
    sr: f32,
    sine: Sine,
    p: [f32; PARAMS],
    voices: [Voice; VOICES],
    held: [u8; 32],
    holding: usize,
    clock: u64,
    bend: f32,
    wheel: f32,
    lfo: f32,
    amp: Rates,
    filter: Rates,
    noise: Noise,
    lines: [Line; 2],
    sweep: f32,
    chorus: Glide,
}

/// Knob 0..10 to 1 ms..10 s.
fn seconds(v: f32) -> f32 {
    0.001 * 10f32.powf(v * 0.4)
}

#[inline]
fn blep(t: f32, dt: f32) -> f32 {
    if t < dt {
        let x = t / dt;
        x + x - x * x - 1.0
    } else if t > 1.0 - dt {
        let x = (t - 1.0) / dt;
        x * x + x + x + 1.0
    } else {
        0.0
    }
}

#[inline]
fn wave(kind: u8, t: f32, dt: f32, sine: &Sine) -> f32 {
    match kind {
        0 => 2.0 * t - 1.0 - blep(t, dt),
        1 => {
            let half = if t < 0.5 { t + 0.5 } else { t - 0.5 };
            0.8 * (if t < 0.5 { 1.0 } else { -1.0 } + blep(t, dt) - blep(half, dt))
        }
        2 => 1.3 * (1.0 - 4.0 * (t - 0.5).abs()),
        _ => 1.2 * sine.at(t),
    }
}

impl Synth {
    pub fn new(sr: f32) -> Synth {
        let mut s = Synth {
            sr,
            sine: Sine::new(),
            p: [0.0; PARAMS],
            voices: [Voice::default(); VOICES],
            held: [0; 32],
            holding: 0,
            clock: 0,
            bend: 0.0,
            wheel: 0.0,
            lfo: 0.0,
            amp: Rates::default(),
            filter: Rates::default(),
            noise: Noise::new(0x9e37),
            lines: [Line::new((0.03 * sr) as usize), Line::new((0.03 * sr) as usize)],
            sweep: 0.0,
            chorus: Glide::new(0.0, 0.03, sr),
        };
        s.p[VOICES1] = 1.0;
        s.p[CUTOFF] = 10.0;
        s.p[SUSTAIN] = 10.0;
        s.rates();
        s
    }

    fn rates(&mut self) {
        let sr = self.sr / STEP as f32;
        let p = &self.p;
        // The attack reaches the top after 1.47 time constants, a fall is 60 dB down after 6.9.
        self.amp = Rates { attack: coeff(seconds(p[ATTACK]) / 1.47, sr), decay: coeff(seconds(p[DECAY]) / 3.0, sr), sustain: (p[SUSTAIN] / 10.0).powi(2), release: coeff(seconds(p[RELEASE]) / 5.0, sr) };
        self.filter = Rates { attack: coeff(seconds(p[F_ATTACK]) / 1.47, sr), decay: coeff(seconds(p[F_DECAY]) / 3.0, sr), sustain: p[F_SUSTAIN] / 10.0, release: coeff(seconds(p[F_DECAY].max(p[RELEASE])) / 3.0, sr) };
    }

    fn start(&mut self, i: usize, note: u8, vel: f32, from: Option<f32>, retrigger: bool) {
        self.clock += 1;
        let v = &mut self.voices[i];
        let fresh = v.amp.stage == Stage::Off;
        v.note = note;
        v.age = self.clock;
        v.pitch = from.unwrap_or(note as f32);
        if fresh || retrigger {
            v.vel = vel;
            v.amp.on();
            v.filter.on();
        }
        if fresh {
            v.amp.v = 0.0;
            v.filter.v = 0.0;
            v.level = 0.0;
            v.svf = Default::default();
            for (k, p) in v.p1.iter_mut().enumerate() {
                *p = (self.noise.next() * 0.5 + 0.5 + k as f32 * 0.37).fract();
            }
            v.p2 = self.noise.next().abs().fract();
            v.sub = 0.0;
        }
    }
}

impl Instrument for Synth {
    fn note_on(&mut self, note: u8, vel: f32) {
        let mode = self.p[MODE].round() as u8;
        let glide = self.p[PORTAMENTO] > 0.05;
        if mode > 0 {
            if self.holding < self.held.len() {
                self.held[self.holding] = note;
                self.holding += 1;
            }
            let playing = self.voices[0].amp.stage != Stage::Off;
            let slide = playing && glide && (mode == 1 || self.holding > 1);
            let from = slide.then_some(self.voices[0].pitch);
            let retrigger = mode == 1 || self.holding == 1;
            self.start(0, note, vel, from, retrigger);
            return;
        }
        let from = glide.then(|| self.voices.iter().filter(|v| v.amp.stage != Stage::Off).max_by_key(|v| v.age).map(|v| v.pitch)).flatten();
        let i = (0..VOICES)
            .find(|&i| self.voices[i].amp.stage != Stage::Off && self.voices[i].note == note)
            .or_else(|| (0..VOICES).find(|&i| self.voices[i].amp.stage == Stage::Off))
            .unwrap_or_else(|| (0..VOICES).min_by_key(|&i| (self.voices[i].amp.stage != Stage::Release, self.voices[i].age)).unwrap_or(0));
        self.start(i, note, vel, from, true);
    }

    fn note_off(&mut self, note: u8) {
        if self.p[MODE].round() as u8 > 0 {
            if let Some(i) = self.held[..self.holding].iter().position(|&n| n == note) {
                self.held.copy_within(i + 1..self.holding, i);
                self.holding -= 1;
            }
            let v = &mut self.voices[0];
            if self.holding == 0 {
                v.amp.off();
                v.filter.off();
            } else if v.note == note {
                // Fall back to the key that is still down.
                let back = self.held[self.holding - 1];
                v.note = back;
                if self.p[PORTAMENTO] <= 0.05 {
                    v.pitch = back as f32;
                }
            }
            return;
        }
        for v in self.voices.iter_mut().filter(|v| v.note == note && v.amp.stage != Stage::Off && v.amp.stage != Stage::Release) {
            v.amp.off();
            v.filter.off();
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        if i >= PARAMS {
            return;
        }
        if i == MODE && self.p[MODE].round() != v.round() {
            self.holding = 0;
            for v in self.voices.iter_mut() {
                v.amp.off();
                v.filter.off();
            }
        }
        self.p[i] = v;
        self.chorus.set(self.p[CHORUS] / 10.0);
        self.rates();
    }

    fn control(&mut self, c: Control) {
        match c {
            Control::Bend(semis) => self.bend = semis,
            Control::Wheel(v) => self.wheel = v,
        }
    }

    fn render(&mut self, l: &mut [f32], r: &mut [f32]) {
        let (sr, sine) = (self.sr, self.sine);
        let p = self.p;
        let (w1, w2) = (p[WAVE1].round() as u8, p[WAVE2].round() as u8);
        let count = (p[VOICES1].round() as usize).clamp(1, UNISON);
        let norm = 1.0 / (count as f32).sqrt();
        let spread = (p[SPREAD] / 10.0).powi(2) * 0.6;
        // Detune in semitones and pan for each stacked oscillator, outermost pairs widest.
        let mut stack = [(1.0f32, 0.707f32, 0.707f32); UNISON];
        if count > 1 {
            for (k, s) in stack.iter_mut().take(count).enumerate() {
                let x = 2.0 * k as f32 / (count - 1) as f32 - 1.0;
                let pan = if k % 2 == 0 { x } else { -x } * 0.8 * (p[SPREAD] / 10.0).sqrt();
                *s = (2f32.powf(x * spread / 12.0), ((1.0 - pan) * 0.5).sqrt(), ((1.0 + pan) * 0.5).sqrt());
            }
        }
        let mix = p[MIX] / 10.0;
        let (a1, a2) = ((1.0 - mix).min(0.5) * 2.0, mix.min(0.5) * 2.0);
        let sub = p[SUB] / 10.0;
        let hiss = (p[NOISE] / 10.0).powi(2);
        let fm = (p[FM] / 10.0).powi(2) * 1.2;
        let ratio2 = 2f32.powf((p[PITCH2].round() + p[FINE2] * 0.05) / 12.0);
        let reso = 2.0 - 1.93 * (p[RESO] / 10.0).powf(0.7);
        let slide = if p[PORTAMENTO] > 0.05 { coeff(0.004 * 10f32.powf(p[PORTAMENTO] * 0.2), sr / STEP as f32) } else { 1.0 };
        let touch = p[TOUCH] / 10.0;
        let lfo_inc = 0.08 * 150f32.powf(p[LFO_RATE] / 10.0) * STEP as f32 / sr;
        let vib = (p[VIBRATO] / 10.0).powi(2) * 1.0 + self.wheel * 0.35;
        let start_lfo = self.lfo;
        let n = l.len();

        for v in self.voices.iter_mut().filter(|v| v.amp.stage != Stage::Off) {
            let mut lfo = start_lfo;
            let mut i = 0;
            while i < n {
                let end = (i + STEP).min(n);
                lfo = (lfo + lfo_inc).fract();
                let sway = sine.at(lfo);
                v.pitch += (v.note as f32 - v.pitch) * slide;
                let hz = note_hz(v.pitch + self.bend + sway * vib);
                let dt = (hz / sr).min(0.45);
                let dt2 = (dt * ratio2).min(0.45);
                let env = v.filter.next(&self.filter);
                let octaves = p[CUTOFF] * 0.88 + env * p[FILTER_ENV] * 0.6 * (1.0 - touch + touch * v.vel) + sway * p[LFO_FILTER] * 0.3 + (v.pitch - 60.0) / 12.0 * 0.4;
                let cut = (40.0 * 2f32.powf(octaves)).clamp(20.0, (sr * 0.45).min(19_000.0));
                let g_to = (std::f32::consts::PI * cut / sr).tan();
                if v.level == 0.0 && v.g == 0.0 {
                    v.g = g_to;
                }
                let g_step = (g_to - v.g) / STEP as f32;
                let level_to = v.amp.next(&self.amp) * (1.0 - touch + touch * v.vel.powf(1.4));
                let level_step = (level_to - v.level) / STEP as f32;
                for j in i..end {
                    v.p2 += dt2;
                    v.p2 -= v.p2.floor();
                    let o2 = wave(w2, v.p2, dt2, &sine);
                    let push = fm * sine.at(v.p2);
                    let (mut x, mut y) = (0.0, 0.0);
                    for (phase, (tune, pl, pr)) in v.p1.iter_mut().zip(stack).take(count) {
                        let d = dt * tune;
                        *phase += d;
                        *phase -= phase.floor();
                        let t = if fm > 0.0 { (*phase + push).rem_euclid(1.0) } else { *phase };
                        let o = wave(w1, t, d, &sine);
                        x += o * pl;
                        y += o * pr;
                    }
                    v.sub += dt * 0.5;
                    v.sub -= v.sub.floor();
                    let both = 0.707 * (o2 * a2 + sub * wave(3, v.sub, dt, &sine) + hiss * self.noise.next());
                    x = x * a1 * norm + both;
                    y = y * a1 * norm + both;
                    v.g += g_step;
                    v.level += level_step;
                    let mut out = [x, y];
                    for (ch, s) in out.iter_mut().enumerate() {
                        let a = v.svf[ch][0].low(*s, v.g, 1.6);
                        // Soft limit between the poles so high resonance sings instead of blowing up.
                        let a = a / (1.0 + 0.12 * a.abs());
                        *s = v.svf[ch][1].low(a, v.g, reso) * v.level;
                    }
                    l[j] += out[0];
                    r[j] += out[1];
                }
                i = end;
            }
        }
        self.lfo = (start_lfo + lfo_inc * n.div_ceil(STEP) as f32).fract();

        let ms = sr / 1000.0;
        for (a, b) in l.iter_mut().zip(r.iter_mut()) {
            let (x, y) = (*a * 0.15, *b * 0.15);
            self.lines[0].write(x);
            self.lines[1].write(y);
            self.sweep = (self.sweep + 0.55 / sr).fract();
            let c = self.chorus.next();
            let w = sine.at(self.sweep);
            let w2 = sine.at(self.sweep * 1.0 + 0.33);
            let dry = 1.0 - 0.35 * c;
            *a = x * dry + c * 0.6 * (self.lines[0].read((7.0 + 2.4 * w) * ms) - 0.35 * self.lines[1].read((9.5 + 2.0 * w2) * ms));
            *b = y * dry + c * 0.6 * (self.lines[1].read((7.0 - 2.4 * w) * ms) - 0.35 * self.lines[0].read((9.5 - 2.0 * w2) * ms));
        }
    }

    fn silent(&self) -> bool {
        self.voices.iter().all(|v| v.amp.stage == Stage::Off)
    }
}
