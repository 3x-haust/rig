use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::track::Tracker;
use crate::dsp::{Biquad, Kind, Shifter, Smooth};
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const VOICES: usize = 3;
pub const HARMONY: [&str; 3] = ["off", "major", "minor"];

const PARAMS: [ParamInfo; 2 + 3 * VOICES + 17] = [
    lin("voices", "Voices in use", "", 0.0, VOICES as f32, 1.0),
    lin("dry", "Dry", "x", 0.0, 4.0, 1.0),
    lin("v0_semis", "Voice 1 shift", "st", -36.0, 24.0, -12.0),
    log("v0_lp_hz", "Voice 1 low-pass", "Hz", 100.0, 22000.0, 2500.0),
    lin("v0_gain", "Voice 1 level", "x", 0.0, 4.0, 0.66),
    lin("v1_semis", "Voice 2 shift", "st", -36.0, 24.0, 12.0),
    log("v1_lp_hz", "Voice 2 low-pass", "Hz", 100.0, 22000.0, 9000.0),
    lin("v1_gain", "Voice 2 level", "x", 0.0, 4.0, 0.0),
    lin("v2_semis", "Voice 3 shift", "st", -36.0, 24.0, -24.0),
    log("v2_lp_hz", "Voice 3 low-pass", "Hz", 100.0, 22000.0, 2500.0),
    lin("v2_gain", "Voice 3 level", "x", 0.0, 4.0, 0.0),
    choice("harmony", "Voice 1 follows a scale", &HARMONY, 0.0),
    lin("key", "Scale key (0 = C)", "", 0.0, 11.0, 0.0),
    lin("steps", "Scale steps for voice 1", "", -14.0, 14.0, 2.0),
    log("bend_s", "Bend into voice 1 after each note (0 = off)", "s", 0.0, 4.0, 0.0),
    toggle("track", "Grain follows the played period", 1.0),
    lin("detune_hz", "Slow detune sweep (cents per Hz)", "Hz", 0.0, 8.0, 0.0),
    toggle("harmony2", "Voice 2 follows the scale too", 0.0),
    lin("steps2", "Scale steps for voice 2", "", -14.0, 14.0, -3.0),
    log("attack_s", "Voices swell in after each note (0 = off)", "s", 0.0, 3.0, 0.0),
    toggle("dry_swell", "Dry swells in with the voices", 0.0),
    lin("q", "Voice low-pass resonance", "", 0.5, 8.0, 0.7),
    lin("regen", "Voice 1 fed back into the shifters", "x", 0.0, 0.95, 0.0),
    log("window_s", "Grain length when not tracking", "s", 0.008, 0.06, 0.06),
    lin("click", "Key click on each note", "x", 0.0, 4.0, 0.0),
    lin("detune_st", "Detune depth of voices 2 and 3", "st", 0.0, 0.5, 0.12),
    lin("tone_hz", "Wet low-pass", "Hz", 200.0, 22000.0, 22000.0),
    lin("bend_from", "Bend starts at this fraction of the shift", "", 0.0, 1.0, 0.0),
];

pub const INFO: FamilyInfo = FamilyInfo {
    id: "octave",
    category: "pitch",
    label: "Octave / pitch shifter / harmonizer (crossfaded delay taps, grain locked to the played period)",
    stereo: false,
    params: &PARAMS,
};

const MAJOR: [i32; 7] = [0, 2, 4, 5, 7, 9, 11];
const MINOR: [i32; 7] = [0, 2, 3, 5, 7, 8, 10];

/// Semitones from `note` to the note `steps` scale degrees away in the scale on `key` (the nearest scale
/// note below stands in for notes outside the scale, as diatonic harmonizers do).
pub fn diatonic(note: i32, key: i32, minor: bool, steps: i32) -> i32 {
    let sc = if minor { &MINOR } else { &MAJOR };
    let rel = (note - key).rem_euclid(12);
    let oct = (note - key).div_euclid(12);
    let deg = sc.iter().rposition(|s| *s <= rel).unwrap_or(0) as i32;
    let t = deg + steps;
    let target = key + oct * 12 + t.div_euclid(7) * 12 + sc[t.rem_euclid(7) as usize];
    target - (key + oct * 12 + sc[deg as usize]) + (sc[deg as usize] - rel)
}

pub struct Octave {
    sh: [Shifter; VOICES],
    lp: [Biquad; VOICES],
    gain: [Smooth; VOICES],
    dry: Smooth,
    voices: usize,
    semis: [f64; VOICES],
    harmony: i32,
    key: i32,
    steps: i32,
    bend: f64,
    track: bool,
    detune: f64,
    det_ph: f64,
    trk: Tracker,
    bent: f64,
    last: f64,
    last2: f64,
    harm2: bool,
    steps2: i32,
    attack: f64,
    dry_swell: bool,
    swell: f64,
    regen: Smooth,
    fb: [f64; 2],
    win: f64,
    click: f64,
    click_env: f64,
    click_lp: [f64; 2],
    click_k: f64,
    detune_st: f64,
    tone: Smooth,
    tone_lp: [f64; 2],
    bend_from: f64,
    sr: f64,
    width: Width,
}

impl Octave {
    pub fn new() -> Self {
        let mut o = Self {
            sh: Default::default(),
            lp: std::array::from_fn(|_| Biquad::new(Kind::Lowpass, 2500.0, 0.7, 0.0)),
            gain: [Smooth::new(0.0, 0.012); VOICES],
            dry: Smooth::new(1.0, 0.012),
            voices: 1,
            semis: [0.0; VOICES],
            harmony: 0,
            key: 0,
            steps: 2,
            bend: 0.0,
            track: true,
            detune: 0.0,
            det_ph: 0.0,
            trk: Tracker::default(),
            bent: 1.0,
            last: f64::NAN,
            last2: f64::NAN,
            harm2: false,
            steps2: -3,
            attack: 0.0,
            dry_swell: false,
            swell: 1.0,
            regen: Smooth::new(0.0, 0.05),
            fb: [0.0; 2],
            win: crate::dsp::pitch::WINDOW,
            click: 0.0,
            click_env: 0.0,
            click_lp: [0.0; 2],
            click_k: 0.2,
            detune_st: 0.12,
            tone: Smooth::new(22000.0, 0.02),
            tone_lp: [0.0; 2],
            bend_from: 0.0,
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut o, &INFO);
        o
    }

    fn note(&self) -> Option<i32> {
        let f = self.trk.freq();
        (f > 0.0).then(|| (69.0 + 12.0 * (f / 440.0).log2()).round() as i32)
    }

    fn voice0(&mut self) -> f64 {
        let mut s = self.semis[0];
        if self.harmony > 0 {
            if let Some(note) = self.note() {
                s = diatonic(note, self.key, self.harmony == 2, self.steps) as f64;
            }
        }
        if self.bend > 0.0 {
            s *= self.bend_from + (1.0 - self.bend_from) * self.bent;
        }
        if self.detune > 0.0 {
            s += self.detune_st * (2.0 * std::f64::consts::PI * self.det_ph).sin();
        }
        s
    }

    fn voice1(&mut self) -> f64 {
        let mut s = self.semis[1];
        if self.harmony > 0 && self.harm2 {
            if let Some(note) = self.note() {
                s = diatonic(note, self.key, self.harmony == 2, self.steps2) as f64;
            }
        }
        if self.bend > 0.0 {
            s *= self.bend_from + (1.0 - self.bend_from) * self.bent;
        }
        if self.detune > 0.0 {
            s -= self.detune_st * (2.0 * std::f64::consts::PI * self.det_ph).sin();
        }
        s
    }
}

impl Default for Octave {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Octave {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        for v in 0..VOICES {
            self.sh[v].prepare(sr);
            self.lp[v].prepare(sr);
            self.gain[v].prepare(sr);
        }
        self.dry.prepare(sr);
        self.tone.prepare(sr);
        self.regen.prepare(sr);
        self.trk.prepare(sr);
        self.click_k = 1.0 - (-2.0 * std::f64::consts::PI * 1500.0 / self.sr).exp();
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.voices = (v.round() as usize).min(VOICES),
            1 => self.dry.set(v),
            11 => self.harmony = v.round() as i32,
            12 => self.key = v.round() as i32,
            13 => self.steps = v.round() as i32,
            14 => self.bend = v as f64,
            15 => {
                self.track = v >= 0.5;
                if !self.track {
                    for s in &mut self.sh {
                        s.set_window(self.win);
                    }
                }
            }
            16 => self.detune = v as f64,
            17 => self.harm2 = v >= 0.5,
            18 => self.steps2 = v.round() as i32,
            19 => self.attack = v as f64,
            20 => self.dry_swell = v >= 0.5,
            21 => {
                for l in &mut self.lp {
                    l.q.set(v);
                }
            }
            22 => self.regen.set(v),
            23 => {
                self.win = v as f64;
                if !self.track {
                    for s in &mut self.sh {
                        s.set_window(self.win);
                    }
                }
            }
            24 => self.click = v as f64,
            25 => self.detune_st = v as f64,
            26 => self.tone.set(v),
            27 => self.bend_from = v as f64,
            _ => {
                let k = (i - 2) / 3;
                match (i - 2) % 3 {
                    0 => {
                        self.semis[k] = v as f64;
                        self.sh[k].set_semis(v as f64);
                    }
                    1 => self.lp[k].freq.set(v),
                    _ => self.gain[k].set(v),
                }
            }
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let nv = self.voices;
        if self.width.enter(io.stereo) {
            for v in 0..VOICES {
                self.sh[v].sync();
                self.lp[v].sync();
            }
        }
        let dynamic = self.harmony > 0 || self.bend > 0.0 || self.detune > 0.0;
        let bend_k = if self.bend > 0.0 { 1.0 / (self.bend * self.sr) } else { 1.0 };
        let swell_k = if self.attack > 0.0 { 1.0 / (self.attack * self.sr) } else { 1.0 };
        let click_d = (-1.0 / (0.004 * self.sr)).exp();
        let tone_on = self.tone.target() < 20000.0 || self.tone.busy();
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            self.trk.tick(bufs[0][i] as f64);
            if self.trk.onset {
                self.bent = 0.0;
                if self.attack > 0.0 {
                    self.swell = 0.0;
                }
                self.click_env = 1.0;
            }
            if self.bent < 1.0 {
                self.bent = (self.bent + bend_k).min(1.0);
            }
            self.swell = (self.swell + swell_k).min(1.0);
            self.click_env = crate::util::flush(self.click_env * click_d);
            self.det_ph = (self.det_ph + self.detune / self.sr).fract();
            if self.track && self.trk.edge && self.trk.period > 0.0 {
                let p = self.trk.period / self.sr;
                let w = p * (0.03 / p).round().max(1.0);
                for s in self.sh.iter_mut() {
                    s.set_window(w);
                }
            }
            if dynamic && i % 16 == 0 {
                let s = self.voice0();
                if s != self.last {
                    self.sh[0].set_semis(s);
                    self.last = s;
                }
                if nv > 1 && ((self.harmony > 0 && self.harm2) || self.bend > 0.0 || self.detune > 0.0) {
                    let s = self.voice1();
                    if s != self.last2 {
                        self.sh[1].set_semis(s);
                        self.last2 = s;
                    }
                }
            }
            let regen = self.regen.next() as f64;
            let sw = self.swell * self.swell;
            let dry = self.dry.next() as f64 * if self.dry_swell { sw } else { 1.0 };
            let tk = 1.0 - (-2.0 * std::f64::consts::PI * self.tone.next() as f64 / self.sr).exp();
            let mut g = [0.0f64; VOICES];
            for v in 0..nv {
                self.sh[v].begin();
                self.lp[v].update();
                g[v] = self.gain[v].next() as f64 * sw;
            }
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let xin = x + regen * self.fb[ch];
                let mut wet = 0.0;
                for v in 0..nv {
                    let o = self.lp[v].tick(ch, self.sh[v].tick(ch, xin));
                    if v == 0 {
                        self.fb[ch] = crate::util::flush(o.clamp(-4.0, 4.0));
                    }
                    wet += g[v] * o;
                }
                self.tone_lp[ch] = if tone_on { crate::util::flush(self.tone_lp[ch] + tk * (wet - self.tone_lp[ch])) } else { wet };
                let mut y = dry * x + self.tone_lp[ch];
                if self.click > 0.0 {
                    self.click_lp[ch] = crate::util::flush(self.click_lp[ch] + self.click_k * (x - self.click_lp[ch]));
                    y += self.click * self.click_env * 4.0 * (x - self.click_lp[ch]);
                }
                b[i] = y as f32;
            }
            for s in self.sh.iter_mut().take(nv) {
                s.advance();
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        let w = if self.track { crate::dsp::pitch::WINDOW } else { self.win };
        for v in 0..VOICES {
            self.sh[v].set_window(w);
            self.sh[v].set_semis(self.semis[v]);
            self.sh[v].reset();
            self.lp[v].reset();
            self.gain[v].snap();
        }
        self.dry.snap();
        self.trk.reset();
        self.tone.snap();
        self.regen.snap();
        self.bent = 1.0;
        self.swell = 1.0;
        self.fb = [0.0; 2];
        self.click_env = 0.0;
        self.click_lp = [0.0; 2];
        self.tone_lp = [0.0; 2];
        self.det_ph = 0.0;
        self.last = f64::NAN;
        self.last2 = f64::NAN;
    }

    fn latency(&self) -> usize {
        if self.voices == 0 || self.dry.target() > 0.05 || self.gain[0].target() < 0.05 {
            return 0;
        }
        self.sh[0].mean_delay().round() as usize
    }
}

#[cfg(test)]
mod tests {
    use super::diatonic;

    #[test]
    fn diatonic_thirds() {
        assert_eq!(diatonic(60, 0, false, 2), 4);
        assert_eq!(diatonic(62, 0, false, 2), 3);
        assert_eq!(diatonic(64, 0, false, 2), 3);
        assert_eq!(diatonic(67, 0, false, 2), 4);
        assert_eq!(diatonic(60, 0, true, 2), 3);
        assert_eq!(diatonic(60, 0, false, 4), 7);
        assert_eq!(diatonic(71, 0, false, 4), 6);
    }
}
