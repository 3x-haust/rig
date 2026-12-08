use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Kind, Shifter, Smooth};
use crate::registry::{lin, log, FamilyInfo, ParamInfo};

pub const VOICES: usize = 3;

const PARAMS: [ParamInfo; 2 + 3 * VOICES] = [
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
];

pub const INFO: FamilyInfo = FamilyInfo { id: "octave", category: "pitch", label: "Octave / pitch shifter (crossfaded delay taps, 1 ms minimum delay)", stereo: false, params: &PARAMS };

pub struct Octave {
    sh: [Shifter; VOICES],
    lp: [Biquad; VOICES],
    gain: [Smooth; VOICES],
    dry: Smooth,
    voices: usize,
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
            width: Width::default(),
        };
        apply_defaults(&mut o, &INFO);
        o
    }
}

impl Default for Octave {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Octave {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        for v in 0..VOICES {
            self.sh[v].prepare(sr);
            self.lp[v].prepare(sr);
            self.gain[v].prepare(sr);
        }
        self.dry.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.voices = (v.round() as usize).min(VOICES),
            1 => self.dry.set(v),
            _ => {
                let k = (i - 2) / 3;
                match (i - 2) % 3 {
                    0 => self.sh[k].set_semis(v as f64),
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
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let dry = self.dry.next() as f64;
            let mut g = [0.0f64; VOICES];
            for v in 0..nv {
                self.sh[v].begin();
                self.lp[v].update();
                g[v] = self.gain[v].next() as f64;
            }
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let mut y = dry * x;
                for v in 0..nv {
                    y += g[v] * self.lp[v].tick(ch, self.sh[v].tick(ch, x));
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
        for v in 0..VOICES {
            self.sh[v].reset();
            self.lp[v].reset();
            self.gain[v].snap();
        }
        self.dry.snap();
    }
}
