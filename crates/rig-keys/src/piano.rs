//! Sampled piano: one zone per minor third and velocity layer, damped by key and pedal like the real one.

use std::sync::Arc;

use crate::util::{db, t60, Tilt};
use crate::{Control, Instrument};

const VOICES: usize = 72;
/// Sounding notes before the oldest is let go. The rest of the voices are for fading those out.
const LIMIT: usize = 60;
/// Above this note a piano has no dampers.
const UNDAMPED: u8 = 90;

pub struct Zone {
    pub note: u8,
    pub velocity: u8,
    pub cents: f32,
    /// Full-scale stereo frames; `peak` brings them back to their recorded level.
    pub frames: Vec<[i16; 2]>,
    pub peak: f32,
    /// Loudness of the strike as recorded, in dB.
    pub level_db: f32,
}

pub struct SampleSet {
    pub rate: f32,
    notes: Vec<u8>,
    layers: Vec<u8>,
    /// Row per note, column per layer.
    zones: Vec<Zone>,
    trim: f32,
}

impl SampleSet {
    /// Every note must have the same velocity layers.
    pub fn new(rate: f32, mut zones: Vec<Zone>) -> Result<SampleSet, String> {
        zones.sort_by_key(|z| (z.note, z.velocity));
        let mut notes: Vec<u8> = zones.iter().map(|z| z.note).collect();
        notes.dedup();
        let mut layers: Vec<u8> = zones.iter().map(|z| z.velocity).collect();
        layers.sort_unstable();
        layers.dedup();
        if notes.is_empty() || notes.len() * layers.len() != zones.len() {
            return Err("the piano samples are incomplete".into());
        }
        let mut set = SampleSet { rate, notes, layers, zones, trim: 0.0 };
        // Middle C struck at 100 sits at -21 dBFS, leaving room for ten-note chords.
        set.trim = -21.0 - set.level(60, 100.0);
        Ok(set)
    }

    pub fn zones(&self) -> &[Zone] {
        &self.zones
    }

    fn row(&self, note: u8) -> usize {
        (0..self.notes.len()).min_by_key(|&i| (self.notes[i] as i32 - note as i32).abs()).unwrap_or(0)
    }

    /// Recorded loudness at any velocity, straight lines between the layers.
    fn level(&self, note: u8, vel: f32) -> f32 {
        let n = self.layers.len();
        let row = &self.zones[self.row(note) * n..][..n];
        if n == 1 {
            return row[0].level_db + (vel - row[0].velocity as f32) * 0.25;
        }
        let i = (1..n - 1).find(|&i| vel <= row[i].velocity as f32).unwrap_or(n - 1);
        let (a, b) = (&row[i - 1], &row[i]);
        a.level_db + (b.level_db - a.level_db) * (vel - a.velocity as f32) / (b.velocity as f32 - a.velocity as f32)
    }

    fn pick(&self, note: u8, vel: f32) -> usize {
        let layer = (0..self.layers.len()).min_by_key(|&i| (self.layers[i] as i32 - vel as i32).abs()).unwrap_or(0);
        self.row(note) * self.layers.len() + layer
    }
}

#[derive(Clone, Copy, Default)]
struct Voice {
    on: bool,
    held: bool,
    fading: bool,
    note: u8,
    zone: usize,
    at: f64,
    step: f64,
    gain: f32,
    env: f32,
    fall: f32,
    age: u64,
}

pub struct Piano {
    set: Arc<SampleSet>,
    sr: f32,
    voices: [Voice; VOICES],
    clock: u64,
    bend: f64,
    dynamics: f32,
    release: f32,
    width: f32,
    tilt: Tilt,
}

impl Piano {
    pub fn new(set: Arc<SampleSet>, sr: f32) -> Piano {
        Piano { set, sr, voices: [Voice::default(); VOICES], clock: 0, bend: 1.0, dynamics: 0.85, release: 1.0, width: 1.0, tilt: Tilt::new(1100.0, sr) }
    }

    fn damper(&self, note: u8) -> f32 {
        let seconds = 0.55 - 0.35 * ((note as f32 - 21.0) / 69.0).clamp(0.0, 1.0);
        t60(seconds * self.release, self.sr)
    }
}

impl Instrument for Piano {
    fn note_on(&mut self, note: u8, vel: f32) {
        self.clock += 1;
        let quick = t60(0.09, self.sr);
        for v in self.voices.iter_mut().filter(|v| v.on && v.note == note) {
            v.held = false;
            v.fading = true;
            v.fall = quick;
        }
        let sounding = self.voices.iter().filter(|v| v.on && !v.fading).count();
        if sounding >= LIMIT {
            if let Some(v) = self.voices.iter_mut().filter(|v| v.on && !v.fading).min_by_key(|v| (v.held, v.age)) {
                v.fading = true;
                v.fall = t60(0.03, self.sr);
            }
        }
        let vel = (vel * 127.0).clamp(1.0, 127.0);
        let set = &self.set;
        let zone = set.pick(note, vel);
        let z = &set.zones[zone];
        let reference = set.level(note, 100.0);
        let level = reference + (set.level(note, vel) - reference) * self.dynamics;
        let gain = z.peak * db(level - z.level_db + set.trim);
        let semis = note as f64 - z.note as f64 + z.cents as f64 / 100.0;
        let step = 2f64.powf(semis / 12.0) * set.rate as f64 / self.sr as f64;
        let i = (0..VOICES).find(|&i| !self.voices[i].on).unwrap_or_else(|| (0..VOICES).min_by_key(|&i| (!self.voices[i].fading, self.voices[i].age)).unwrap_or(0));
        self.voices[i] = Voice { on: true, held: true, fading: false, note, zone, at: 1.0, step, gain, env: 1.0, fall: 1.0, age: self.clock };
    }

    fn note_off(&mut self, note: u8) {
        if note >= UNDAMPED {
            return;
        }
        let fall = self.damper(note);
        for v in self.voices.iter_mut().filter(|v| v.on && v.held && v.note == note) {
            v.held = false;
            v.fall = fall;
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        match i {
            0 => self.tilt.set(v),
            1 => self.dynamics = 0.25 + v * 0.1,
            2 => self.release = 0.35 * 10f32.powf(v / 11.0),
            3 => self.width = v / 7.0,
            _ => {}
        }
    }

    fn control(&mut self, c: Control) {
        if let Control::Bend(semis) = c {
            self.bend = 2f64.powf(semis as f64 / 12.0);
        }
    }

    fn render(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        for v in self.voices.iter_mut().filter(|v| v.on) {
            let frames = &self.set.zones[v.zone].frames;
            let step = v.step * self.bend;
            let last = frames.len() as f64 - 3.0;
            let scale = v.gain / 32767.0;
            for i in 0..n {
                if v.at >= last {
                    v.on = false;
                    break;
                }
                let k = v.at as usize;
                let f = (v.at - k as f64) as f32;
                let g = scale * v.env;
                let p = &frames[k - 1..k + 3];
                for (ch, out) in [&mut l[i], &mut r[i]].into_iter().enumerate() {
                    let (a, b, c, d) = (p[0][ch] as f32, p[1][ch] as f32, p[2][ch] as f32, p[3][ch] as f32);
                    let c1 = 0.5 * (c - a);
                    let c2 = a - 2.5 * b + 2.0 * c - 0.5 * d;
                    let c3 = 0.5 * (d - a) + 1.5 * (b - c);
                    *out += (((c3 * f + c2) * f + c1) * f + b) * g;
                }
                v.env *= v.fall;
                v.at += step;
            }
            if v.env < 1e-4 {
                v.on = false;
            }
        }
        for i in 0..n {
            let (a, b) = self.tilt.tick(l[i], r[i]);
            let (m, s) = ((a + b) * 0.5, (a - b) * 0.5 * self.width);
            l[i] = m + s;
            r[i] = m - s;
        }
    }

    fn silent(&self) -> bool {
        self.voices.iter().all(|v| !v.on)
    }
}
