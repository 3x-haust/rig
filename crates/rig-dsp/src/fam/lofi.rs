use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::Smooth;
use crate::registry::{lin, log, FamilyInfo, ParamInfo};

const PARAMS: [ParamInfo; 6] = [
    log("rate_hz", "Sample rate", "Hz", 500.0, 48000.0, 48000.0),
    lin("bits", "Bit depth", "bit", 2.0, 24.0, 24.0),
    log("lp_hz", "Output low-pass", "Hz", 200.0, 20000.0, 20000.0),
    lin("drive", "Drive into the converter", "x", 0.25, 8.0, 1.0),
    lin("mix", "Wet", "", 0.0, 1.0, 1.0),
    lin("level", "Level", "x", 0.0, 4.0, 1.0),
];

pub const INFO: FamilyInfo = FamilyInfo {
    id: "lofi",
    category: "mod",
    label: "Bit crusher / sample-rate reducer: sample-and-hold decimation, quantiser, output low-pass",
    stereo: false,
    params: &PARAMS,
};

pub struct Lofi {
    rate: f64,
    bits: f64,
    lp: Smooth,
    drive: Smooth,
    mix: Smooth,
    level: Smooth,
    ph: f64,
    hold: [f64; 2],
    y: [[f64; 2]; 2],
    sr: f64,
    width: Width,
}

impl Lofi {
    pub fn new() -> Self {
        let mut l = Self {
            rate: 48000.0,
            bits: 24.0,
            lp: Smooth::new(20000.0, 0.02),
            drive: Smooth::new(1.0, 0.012),
            mix: Smooth::new(1.0, 0.012),
            level: Smooth::new(1.0, 0.012),
            ph: 0.0,
            hold: [0.0; 2],
            y: [[0.0; 2]; 2],
            sr: 48000.0,
            width: Width::default(),
        };
        apply_defaults(&mut l, &INFO);
        l
    }
}

impl Default for Lofi {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Lofi {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.sr = sr as f64;
        for s in [&mut self.lp, &mut self.drive, &mut self.mix, &mut self.level] {
            s.prepare(sr);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.rate = v as f64,
            1 => self.bits = v as f64,
            2 => self.lp.set(v),
            3 => self.drive.set(v),
            4 => self.mix.set(v),
            _ => self.level.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.hold[1] = self.hold[0];
            self.y[1] = self.y[0];
        }
        let (mut bufs, n, nch) = channels(io);
        let step = (self.rate / self.sr).min(1.0);
        let q = 2f64.powf(self.bits - 1.0);
        for i in 0..n {
            self.ph += step;
            let take = self.ph >= 1.0;
            if take {
                self.ph -= 1.0;
            }
            let lp = self.lp.next() as f64;
            let k = if lp >= 19000.0 { 1.0 } else { 1.0 - (-2.0 * std::f64::consts::PI * lp / self.sr).exp() };
            let d = self.drive.next() as f64;
            let m = self.mix.next() as f64;
            let l = self.level.next() as f64;
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                if take {
                    let s = (x * d).clamp(-1.0, 1.0);
                    self.hold[ch] = (s * q).round() / q / d.max(1.0);
                }
                let a = &mut self.y[ch];
                a[0] = crate::util::flush(a[0] + k * (self.hold[ch] - a[0]));
                a[1] = crate::util::flush(a[1] + k * (a[0] - a[1]));
                b[i] = (l * ((1.0 - m) * x + m * a[1])) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        for s in [&mut self.lp, &mut self.drive, &mut self.mix, &mut self.level] {
            s.snap();
        }
        self.ph = 0.0;
        self.hold = [0.0; 2];
        self.y = [[0.0; 2]; 2];
    }
}
