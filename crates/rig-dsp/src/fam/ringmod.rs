use super::{apply_defaults, channels, clamp_param, mono_out};
use crate::block::{Block, Buffers};
use crate::dsp::{Lfo, Smooth};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

pub const MODES: [&str; 2] = ["ring", "am"];

const PARAMS: [ParamInfo; 7] = [
    log("freq_hz", "Carrier frequency", "Hz", 0.5, 5000.0, 400.0),
    lin("mix", "Wet", "", 0.0, 1.0, 1.0),
    lin("shape", "Sine to square carrier", "", 0.0, 1.0, 0.0),
    choice("mode", "Ring (balanced) or AM", &MODES, 0.0),
    log("lfo_hz", "Carrier sweep rate", "Hz", 0.05, 20.0, 1.0),
    lin("lfo_oct", "Carrier sweep depth", "oct", 0.0, 3.0, 0.0),
    lin("level", "Level", "x", 0.0, 4.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo {
    id: "ringmod",
    category: "mod",
    label: "Ring modulator: input times a sine/square carrier (balanced or AM), carrier swept by an LFO",
    stereo: false,
    params: &PARAMS,
};

pub struct RingMod {
    freq: Smooth,
    mix: Smooth,
    shape: Smooth,
    level: Smooth,
    oct: Smooth,
    lfo: Lfo,
    am: bool,
    ph: f64,
    sr: f64,
}

impl RingMod {
    pub fn new() -> Self {
        let mut r = Self {
            freq: Smooth::new(400.0, 0.08),
            mix: Smooth::new(1.0, 0.012),
            shape: Smooth::new(0.0, 0.012),
            level: Smooth::new(1.0, 0.012),
            oct: Smooth::new(0.0, 0.15),
            lfo: Lfo::new(1.0),
            am: false,
            ph: 0.0,
            sr: 48000.0,
        };
        apply_defaults(&mut r, &INFO);
        r
    }
}

impl Default for RingMod {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for RingMod {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        for s in [&mut self.freq, &mut self.mix, &mut self.shape, &mut self.level, &mut self.oct] {
            s.prepare(sr);
        }
        self.lfo.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.freq.set(v),
            1 => self.mix.set(v),
            2 => self.shape.set(v),
            3 => self.am = v >= 0.5,
            4 => self.lfo.freq.set(v),
            5 => self.oct.set(v),
            _ => self.level.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            let sweep = (2.0 * std::f64::consts::PI * self.lfo.step()).sin();
            let f = self.freq.next() as f64 * 2f64.powf(self.oct.next() as f64 * 0.5 * (sweep + 1.0));
            self.ph = (self.ph + f.min(self.sr * 0.45) / self.sr).fract();
            let s = (2.0 * std::f64::consts::PI * self.ph).sin();
            let sh = self.shape.next() as f64;
            let c = (1.0 - sh) * s + sh * (s * 6.0).tanh();
            let c = if self.am { 0.5 * (1.0 + c) } else { c };
            let m = self.mix.next() as f64;
            let l = self.level.next() as f64;
            for b in bufs.iter_mut().take(nch) {
                let x = b[i] as f64;
                b[i] = (l * ((1.0 - m) * x + m * x * c)) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        for s in [&mut self.freq, &mut self.mix, &mut self.shape, &mut self.level, &mut self.oct] {
            s.snap();
        }
        self.lfo.reset();
        self.ph = 0.0;
    }
}
