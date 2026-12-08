use super::{apply_defaults, channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Kind, Smooth};
use crate::registry::{choice, lin, log, toggle, FamilyInfo, ParamInfo};

pub const MODES: [&str; 4] = ["peak", "lowpass", "highpass", "bandpass"];

const PARAMS: [ParamInfo; 9] = [
    toggle("env", "Envelope follower (auto-wah)", 0.0),
    choice("mode", "Filter mode", &MODES, 0.0),
    log("freq_hz", "Filter frequency (envelope: resting)", "Hz", 50.0, 10000.0, 700.0),
    log("lp_hz", "Inductor low-pass frequency", "Hz", 50.0, 22000.0, 1120.0),
    lin("q", "Q", "", 0.1, 30.0, 4.5),
    lin("peak_db", "Peak gain", "dB", 0.0, 30.0, 16.0),
    lin("env_amount", "Envelope sweep", "Hz", 0.0, 2_000_000.0, 0.0),
    log("env_hz", "Envelope smoothing", "Hz", 0.5, 100.0, 8.0),
    lin("out", "Output", "x", 0.0, 8.0, 0.55),
];

pub const INFO: FamilyInfo = FamilyInfo { id: "wah", category: "filter", label: "Wah / auto-wah (resonant peak + inductor low-pass)", stereo: false, params: &PARAMS };

pub struct Wah {
    hp: Biquad,
    peak: Biquad,
    lp: Biquad,
    smooth: Biquad,
    lp_hz: Smooth,
    amount: Smooth,
    out: Smooth,
    env: bool,
    width: Width,
}

impl Wah {
    pub fn new() -> Self {
        let mut w = Self {
            hp: Biquad::new(Kind::Highpass, 120.0, 0.7, 0.0),
            peak: Biquad::new(Kind::Peaking, 700.0, 4.5, 16.0).with_tc(0.02),
            lp: Biquad::new(Kind::Lowpass, 2500.0, 3.0, 0.0).with_tc(0.02),
            smooth: Biquad::new(Kind::Lowpass, 8.0, 0.5, 0.0),
            lp_hz: Smooth::new(1120.0, 0.02),
            amount: Smooth::new(0.0, 0.012),
            out: Smooth::new(0.55, 0.012),
            env: false,
            width: Width::default(),
        };
        apply_defaults(&mut w, &INFO);
        w
    }
}

impl Default for Wah {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Wah {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        self.hp.prepare(sr);
        self.peak.prepare(sr);
        self.lp.prepare(sr);
        self.smooth.prepare(sr);
        self.lp_hz.prepare(sr);
        self.amount.prepare(sr);
        self.out.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.env = v >= 0.5,
            1 => self.peak.set_kind(match v.round() as i32 {
                1 => Kind::Lowpass,
                2 => Kind::Highpass,
                3 => Kind::Bandpass,
                _ => Kind::Peaking,
            }),
            2 => self.peak.freq.set(v),
            3 => {
                self.lp_hz.set(v);
                self.lp.freq.set(v);
            }
            4 => self.peak.q.set(v),
            5 => self.peak.gain.set(v),
            6 => self.amount.set(v),
            7 => self.smooth.freq.set(v),
            _ => self.out.set(v),
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if self.width.enter(io.stereo) {
            self.hp.sync();
            self.peak.sync();
            self.lp.sync();
            self.smooth.sync();
        }
        let (mut bufs, n, nch) = channels(io);
        for i in 0..n {
            self.hp.update();
            self.smooth.update();
            let out = self.out.next() as f64;
            let amt = self.amount.next() as f64;
            let lp_hz = self.lp_hz.next() as f64;
            if self.env {
                let mut a = 0.0f64;
                for b in bufs.iter().take(nch) {
                    a = a.max((b[i] as f64).abs().min(1.0));
                }
                let e = self.smooth.tick(0, a) * amt;
                let base = self.peak.freq.next() as f64;
                self.peak.update_freq(base + e);
                self.lp.update_freq(lp_hz + e);
            } else {
                self.peak.update();
                self.lp.update();
            }
            for (ch, b) in bufs.iter_mut().enumerate().take(nch) {
                let x = b[i] as f64;
                let y = self.lp.tick(ch, self.peak.tick(ch, self.hp.tick(ch, x)));
                b[i] = (y * out) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        self.hp.reset();
        self.peak.reset();
        self.lp.reset();
        self.smooth.reset();
        self.lp_hz.snap();
        self.amount.snap();
        self.out.snap();
    }
}

