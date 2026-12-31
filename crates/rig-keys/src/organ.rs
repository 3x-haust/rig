//! Tonewheel organ: 91 wheels that never stop, nine drawbars, percussion, vibrato/chorus, a tube stage and a
//! rotating speaker. Keys only open and close contacts, so notes share wheels as on the real thing.

use crate::util::{coeff, db, note_hz, t60, Glide, Line, Lp, Sine};
use crate::{Control, Instrument};

const LOW: i32 = 24;
const WHEELS: usize = 91;
/// Off-centre tube, for even harmonics.
const BIAS: f32 = 0.08;
const DRAWBARS: [i32; 9] = [-12, 7, 0, 12, 19, 24, 28, 31, 36];

struct Rotor {
    phase: f32,
    hz: Glide,
}

pub struct Organ {
    sr: f32,
    sine: Sine,
    phase: [f32; WHEELS],
    inc: [f32; WHEELS],
    want: [f32; WHEELS],
    gain: [f32; WHEELS],
    perc_gain: [f32; WHEELS],
    bars: [f32; 9],
    down: [bool; 128],
    keys: usize,
    perc: u8,
    perc_env: f32,
    perc_fall: f32,
    click: f32,
    chorus: Glide,
    vibrato: f32,
    scan: Line,
    drive: Glide,
    speed: u8,
    wheel: bool,
    horn: Rotor,
    drum: Rotor,
    split: [Lp; 2],
    horn_line: Line,
    drum_line: Line,
    shade: [Lp; 2],
    bend: f32,
    tail: usize,
}

impl Organ {
    pub fn new(sr: f32) -> Organ {
        let mut inc = [0.0; WHEELS];
        for (i, x) in inc.iter_mut().enumerate() {
            *x = note_hz((LOW + i as i32) as f32) / sr;
        }
        let mut phase = [0.0; WHEELS];
        for (i, p) in phase.iter_mut().enumerate() {
            *p = (i as f32 * 0.618_034).fract();
        }
        Organ {
            sr,
            sine: Sine::new(),
            phase,
            inc,
            want: [0.0; WHEELS],
            gain: [0.0; WHEELS],
            perc_gain: [0.0; WHEELS],
            bars: [0.0; 9],
            down: [false; 128],
            keys: 0,
            perc: 0,
            perc_env: 0.0,
            perc_fall: t60(0.35, sr),
            click: coeff(0.001, sr),
            chorus: Glide::new(0.0, 0.03, sr),
            vibrato: 0.0,
            scan: Line::new((0.004 * sr) as usize),
            drive: Glide::new(1.0, 0.03, sr),
            speed: 1,
            wheel: false,
            horn: Rotor { phase: 0.0, hz: Glide::new(0.8, 0.7, sr) },
            drum: Rotor { phase: 0.3, hz: Glide::new(0.7, 2.4, sr) },
            split: [Lp::new(800.0, sr); 2],
            horn_line: Line::new((0.004 * sr) as usize),
            drum_line: Line::new((0.004 * sr) as usize),
            shade: [Lp::new(4200.0, sr); 2],
            bend: 1.0,
            tail: 0,
        }
    }

    /// Top and bottom octaves fold back onto the wheels there are.
    fn wheel(note: i32) -> usize {
        let mut w = note - LOW;
        while w < 0 {
            w += 12;
        }
        while w >= WHEELS as i32 {
            w -= 12;
        }
        w as usize
    }

    fn contacts(&mut self) {
        self.want = [0.0; WHEELS];
        for note in 0..128 {
            if !self.down[note] {
                continue;
            }
            for (bar, at) in self.bars.iter().zip(DRAWBARS) {
                self.want[Self::wheel(note as i32 + at)] += bar;
            }
        }
        // The matching transformer sags as more contacts load it.
        let sum: f32 = self.want.iter().sum();
        let sag = 1.0 / (1.0 + sum * 0.045);
        for w in self.want.iter_mut() {
            *w = (*w * sag).min(1.6);
        }
    }

    fn speeds(&mut self) {
        let speed = if self.wheel { 2 } else { self.speed };
        let (h, d) = [(0.0, 0.0), (0.8, 0.7), (6.7, 5.7)][speed.min(2) as usize];
        self.horn.hz.time(if h > self.horn.hz.value { 0.6 } else { 0.9 }, self.sr);
        self.drum.hz.time(if d > self.drum.hz.value { 2.0 } else { 1.6 }, self.sr);
        self.horn.hz.set(h);
        self.drum.hz.set(d);
    }
}

impl Instrument for Organ {
    fn note_on(&mut self, note: u8, _vel: f32) {
        if self.keys == 0 && self.perc > 0 {
            // Percussion sounds once, for the first keys of a phrase.
            self.perc_env = 1.0;
            self.perc_gain = [0.0; WHEELS];
        }
        if self.perc > 0 && self.perc_env > 0.5 {
            let at = if self.perc == 1 { 12 } else { 19 };
            self.perc_gain[Self::wheel(note as i32 + at)] = 0.8;
        }
        if !self.down[note as usize] {
            self.down[note as usize] = true;
            self.keys += 1;
        }
        self.contacts();
        self.tail = 0;
    }

    fn note_off(&mut self, note: u8) {
        if self.down[note as usize] {
            self.down[note as usize] = false;
            self.keys -= 1;
            self.contacts();
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        match i {
            0..=8 => {
                self.bars[i] = if v < 0.5 { 0.0 } else { db((v - 8.0) * 3.0) };
                self.contacts();
            }
            9 => self.perc = v.round() as u8,
            10 => self.perc_fall = t60(if v >= 0.5 { 1.4 } else { 0.4 }, self.sr),
            11 => self.chorus.set(v / 10.0),
            12 => self.click = coeff(0.006 * 0.04f32.powf(v / 10.0), self.sr),
            13 => self.drive.set(10f32.powf(v / 9.0) * 0.6),
            14 => {
                self.speed = v.round() as u8;
                self.speeds();
            }
            _ => {}
        }
    }

    fn control(&mut self, c: Control) {
        match c {
            Control::Bend(semis) => self.bend = 2f32.powf(semis / 12.0),
            Control::Wheel(v) => {
                self.wheel = v > 0.5;
                self.speeds();
            }
        }
    }

    fn render(&mut self, l: &mut [f32], r: &mut [f32]) {
        let n = l.len();
        let sine = self.sine;
        let mut sounding = false;
        for w in 0..WHEELS {
            let inc = self.inc[w] * self.bend;
            let perc = self.perc_gain[w] * self.perc_env;
            if self.want[w] == 0.0 && self.gain[w] < 1e-5 && perc < 1e-4 {
                self.gain[w] = 0.0;
                self.phase[w] = (self.phase[w] + inc * n as f32).fract();
                continue;
            }
            sounding = true;
            let (mut p, mut g, mut e) = (self.phase[w], self.gain[w], perc);
            for x in l.iter_mut() {
                p += inc;
                g += (self.want[w] - g) * self.click;
                e *= self.perc_fall;
                *x += sine.at(p) * (g + e);
            }
            self.phase[w] = p.fract();
            self.gain[w] = g;
        }
        self.perc_env *= self.perc_fall.powi(n as i32);
        self.tail = if sounding { 0 } else { self.tail.saturating_add(n) };

        let ms = self.sr / 1000.0;
        for i in 0..n {
            let mut x = l[i] * 0.16;
            let c = self.chorus.next();
            self.vibrato = (self.vibrato + 6.9 / self.sr).fract();
            self.scan.write(x);
            let bent = self.scan.read((0.75 + 0.55 * sine.at(self.vibrato)) * ms);
            x += (bent - 0.35 * x) * c * 0.8;

            let g = self.drive.next();
            let hot = x * g * 1.6 + BIAS;
            x = (hot / (1.0 + hot.abs()) - BIAS / (1.0 + BIAS)) * (0.45 / (0.75 + 0.25 * g));

            let mid = self.split[0].tick(x);
            let low = self.split[1].tick(mid);
            let high = x - low;
            self.horn_line.write(high);
            self.drum_line.write(low);
            self.horn.phase = (self.horn.phase + self.horn.hz.next() / self.sr).fract();
            self.drum.phase = (self.drum.phase + self.drum.hz.next() / self.sr).fract();
            let mut out = [0.0f32; 2];
            for (ch, o) in out.iter_mut().enumerate() {
                let at = ch as f32 * 0.31;
                let facing = sine.at(self.horn.phase + at);
                let h = self.horn_line.read((0.7 - 0.5 * sine.at(self.horn.phase + at + 0.25)) * ms);
                // A horn pointing away loses level and its top end.
                let dull = self.shade[ch].tick(h);
                let near = 0.5 + 0.5 * facing;
                let horn = (dull + (h - dull) * near) * (0.55 + 0.45 * near);
                let d = self.drum_line.read((0.5 + 0.12 * sine.at(self.drum.phase + at)) * ms);
                *o = horn + d * (0.86 + 0.14 * sine.at(self.drum.phase + at + 0.25));
            }
            l[i] = out[0];
            r[i] = out[1];
        }
    }

    fn silent(&self) -> bool {
        self.keys == 0 && self.tail > (self.sr * 0.05) as usize
    }
}
