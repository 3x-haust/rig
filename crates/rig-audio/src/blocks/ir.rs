//! Zero-latency impulse-response block (cabinets and reverbs): two-stage partitioned convolution
//! (fft-convolver: the head partition is convolved on every call, so nothing is delayed), low/high cut, level, mix.

use std::path::Path;
use std::sync::Arc;

use fft_convolver::{compute_tail_block_size, TwoStageFFTConvolver};
use rig_dsp::{Block, Buffers};

use super::{mic::MicPlacement, ParamDesc};
use crate::dsp::{db_to_gain, Biquad, Ramp};
use crate::irgain::ir_gain_db;
use crate::resample::resample;

pub const IR_PARAMS: &[ParamDesc] = &[
    ParamDesc { name: "Low cut", unit: "Hz", min: 20.0, max: 500.0, default: 20.0 },
    ParamDesc { name: "High cut", unit: "Hz", min: 1000.0, max: 20000.0, default: 20000.0 },
    ParamDesc { name: "Level", unit: "dB", min: -40.0, max: 12.0, default: 0.0 },
    ParamDesc { name: "Mix", unit: "", min: 0.0, max: 1.0, default: 1.0 },
    ParamDesc { name: "Mic edge", unit: "%", min: 0.0, max: 100.0, default: 0.0 },
    ParamDesc { name: "Mic distance", unit: "cm", min: 2.0, max: 30.0, default: 2.0 },
    ParamDesc { name: "Mic angle", unit: "°", min: 0.0, max: 60.0, default: 0.0 },
    ParamDesc { name: "Mic model", unit: "", min: 0.0, max: 8.0, default: 0.0 },
    ParamDesc { name: "Mic 2 level", unit: "dB", min: -60.0, max: 6.0, default: -60.0 },
    ParamDesc { name: "Mic 2 model", unit: "", min: 0.0, max: 8.0, default: 3.0 },
    ParamDesc { name: "Mic 2 edge", unit: "%", min: 0.0, max: 100.0, default: 0.0 },
    ParamDesc { name: "Mic 2 distance", unit: "cm", min: 2.0, max: 30.0, default: 2.0 },
    ParamDesc { name: "Mic 2 angle", unit: "°", min: 0.0, max: 60.0, default: 0.0 },
];

pub const LOW_CUT: usize = 0;
pub const HIGH_CUT: usize = 1;
pub const LEVEL: usize = 2;
pub const MIX: usize = 3;
const MIC_EDGE: usize = 4;
const MIC_ANGLE: usize = 6;
const MIC_MODEL: usize = 7;
const MIC2_LEVEL: usize = 8;
const MIC2_MODEL: usize = 9;
const MIC2_EDGE: usize = 10;
const MIC2_ANGLE: usize = 12;

const MAX_IR_SECONDS: f32 = 20.0;

/// An impulse response at its original rate.
#[derive(Debug, Clone)]
pub struct IrData {
    pub sample_rate: f32,
    pub channels: Vec<Vec<f32>>,
}

impl IrData {
    pub fn from_file(path: &Path) -> Result<IrData, String> {
        let clip = crate::player::decode_file(path)?;
        IrData::new(clip.sample_rate as f32, clip.channels)
    }

    pub fn new(sample_rate: f32, mut channels: Vec<Vec<f32>>) -> Result<IrData, String> {
        channels.retain(|c| !c.is_empty());
        if channels.is_empty() {
            return Err("impulse response is empty".into());
        }
        if !(8000.0..=768000.0).contains(&sample_rate) {
            return Err(format!("impulse response sample rate {sample_rate} is out of range"));
        }
        channels.truncate(2);
        let max = (sample_rate * MAX_IR_SECONDS) as usize;
        for c in &mut channels {
            c.truncate(max);
            if c.iter().any(|v| !v.is_finite()) {
                return Err("impulse response has non-finite samples".into());
            }
        }
        Ok(IrData { sample_rate, channels })
    }

    pub fn seconds(&self) -> f32 {
        self.channels[0].len() as f32 / self.sample_rate
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct IrInfo {
    pub channels: usize,
    pub source_rate: f32,
    pub frames: usize,
    pub gain_db: f32,
}

pub struct IrBlock {
    data: Arc<IrData>,
    normalize: bool,
    sample_rate: f32,
    conv: [TwoStageFFTConvolver<f32>; 2],
    stereo_ir: bool,
    frames: usize,
    ir_gain: f32,
    wet_l: Vec<f32>,
    wet_r: Vec<f32>,
    hp: [Biquad; 2],
    lp: [Biquad; 2],
    low_target: f32,
    low_now: f32,
    high_target: f32,
    high_now: f32,
    level: Ramp,
    mix: Ramp,
    mic: MicPlacement,
    mic2: MicPlacement,
    mic2_gain: Ramp,
    wet2_l: Vec<f32>,
    wet2_r: Vec<f32>,
}

impl IrBlock {
    /// Prepares at `sample_rate` right away (resampling and FFT setup allocate; call off the audio thread).
    pub fn new(data: Arc<IrData>, normalize: bool, sample_rate: f32, max_frames: usize) -> IrBlock {
        let mut b = IrBlock {
            data,
            normalize,
            sample_rate: 0.0,
            conv: [TwoStageFFTConvolver::default(), TwoStageFFTConvolver::default()],
            stereo_ir: false,
            frames: 0,
            ir_gain: 1.0,
            wet_l: Vec::new(),
            wet_r: Vec::new(),
            hp: [Biquad::identity(); 2],
            lp: [Biquad::identity(); 2],
            low_target: IR_PARAMS[LOW_CUT].default,
            low_now: IR_PARAMS[LOW_CUT].default,
            high_target: IR_PARAMS[HIGH_CUT].default,
            high_now: IR_PARAMS[HIGH_CUT].default,
            level: Ramp::new(1.0, 480),
            mix: Ramp::new(1.0, 480),
            mic: MicPlacement::new(sample_rate),
            mic2: MicPlacement::new(sample_rate),
            mic2_gain: Ramp::new(0.0, 480),
            wet2_l: Vec::new(),
            wet2_r: Vec::new(),
        };
        b.mic2.set_model(IR_PARAMS[MIC2_MODEL].default);
        b.prepare(sample_rate, max_frames);
        b
    }

    pub fn info(&self) -> IrInfo {
        IrInfo {
            channels: self.data.channels.len(),
            source_rate: self.data.sample_rate,
            frames: self.frames,
            gain_db: crate::dsp::gain_to_db(self.ir_gain),
        }
    }

    fn update_filters(&mut self) {
        let sr = self.sample_rate;
        for i in 0..2 {
            if self.low_now > 20.5 {
                self.hp[i].set_highpass(sr, self.low_now, std::f32::consts::FRAC_1_SQRT_2);
            }
            if self.high_now < 19999.0 {
                self.lp[i].set_lowpass(sr, self.high_now.min(sr * 0.45), std::f32::consts::FRAC_1_SQRT_2);
            }
        }
    }
}

impl Block for IrBlock {
    fn prepare(&mut self, sample_rate: f32, max_frames: usize) {
        let resampled: Vec<Vec<f32>> = self
            .data
            .channels
            .iter()
            .map(|c| resample(c, self.data.sample_rate as f64, sample_rate as f64))
            .collect();
        let peak = resampled.iter().flatten().fold(0.0f32, |m, v| m.max(v.abs()));
        let floor = peak * 1e-5;
        let used = resampled.iter().map(|c| c.iter().rposition(|v| v.abs() > floor).map_or(1, |i| i + 1)).max().unwrap_or(1);
        let mut chans: Vec<Vec<f32>> = resampled.into_iter().map(|mut c| {
            c.resize(used, 0.0);
            c
        }).collect();
        self.ir_gain = if self.normalize {
            ir_gain_db(&chans, sample_rate, 100.0, 5000.0).map_or(1.0, |db| db_to_gain(db as f32))
        } else {
            1.0
        };
        self.stereo_ir = chans.len() > 1;
        if !self.stereo_ir {
            chans.push(chans[0].clone());
        }
        let head = max_frames.next_power_of_two().clamp(16, 1024);
        let tail = compute_tail_block_size(head, used).clamp(head * 2, head * 16);
        for (conv, ir) in self.conv.iter_mut().zip(&chans) {
            let _ = conv.init(head, tail, ir);
        }
        self.frames = used;
        self.sample_rate = sample_rate;
        self.mic.prepare(sample_rate);
        self.mic2.prepare(sample_rate);
        self.wet_l = vec![0.0; max_frames];
        self.wet_r = vec![0.0; max_frames];
        self.wet2_l = vec![0.0; max_frames];
        self.wet2_r = vec![0.0; max_frames];
        self.mic2_gain = Ramp::new(self.mic2_gain.target(), (sample_rate * 0.01) as u32);
        let ramp = (sample_rate * 0.01) as u32;
        self.level = Ramp::new(self.level.target(), ramp);
        self.mix = Ramp::new(self.mix.target(), ramp);
        self.low_now = self.low_target;
        self.high_now = self.high_target;
        self.update_filters();
        for f in self.hp.iter_mut().chain(self.lp.iter_mut()) {
            f.reset();
        }
    }

    fn set_param(&mut self, index: usize, value: f32) {
        if !value.is_finite() {
            return;
        }
        let d = IR_PARAMS.get(index);
        let v = d.map_or(value, |d| value.clamp(d.min, d.max));
        match index {
            LOW_CUT => self.low_target = v,
            HIGH_CUT => self.high_target = v,
            LEVEL => self.level.set(db_to_gain(v)),
            MIX => self.mix.set(v),
            MIC_EDGE..=MIC_ANGLE => self.mic.set(index - MIC_EDGE, v),
            MIC_MODEL => self.mic.set_model(v),
            MIC2_LEVEL => self.mic2_gain.set(if v <= -59.9 { 0.0 } else { db_to_gain(v) }),
            MIC2_MODEL => self.mic2.set_model(v),
            MIC2_EDGE..=MIC2_ANGLE => self.mic2.set(index - MIC2_EDGE, v),
            _ => {}
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let n = io.l.len().min(self.wet_l.len());
        let stereo_out = io.stereo || self.stereo_ir;
        let (wl, wr) = (&mut self.wet_l[..n], &mut self.wet_r[..n]);
        let _ = self.conv[0].process(&io.l[..n], wl);
        if stereo_out {
            let src = if io.stereo { &io.r[..n] } else { &io.l[..n] };
            let _ = self.conv[1].process(src, wr);
        }

        let k = 1.0 - (-(n as f32) / (0.03 * self.sample_rate)).exp();
        let mut changed = false;
        for (now, target) in [(&mut self.low_now, self.low_target), (&mut self.high_now, self.high_target)] {
            if (*now - target).abs() > target * 1e-3 {
                *now += (target - *now) * k;
                changed = true;
            } else if *now != target {
                *now = target;
                changed = true;
            }
        }
        if changed {
            self.update_filters();
        }
        let chans = if stereo_out { 2 } else { 1 };
        for c in 0..chans {
            let w = if c == 0 { &mut self.wet_l[..n] } else { &mut self.wet_r[..n] };
            if self.low_now > 20.5 {
                self.hp[c].run(w);
            }
            if self.high_now < 19999.0 {
                self.lp[c].run(w);
            }
        }

        let two = self.mic2_gain.target() > 0.0 || self.mic2_gain.moving();
        if two {
            self.wet2_l[..n].copy_from_slice(&self.wet_l[..n]);
            self.wet2_r[..n].copy_from_slice(&self.wet_r[..n]);
            self.mic2.process(&mut self.wet2_l[..n], &mut self.wet2_r[..n], stereo_out);
        }
        self.mic.process(&mut self.wet_l[..n], &mut self.wet_r[..n], stereo_out);
        if two {
            for i in 0..n {
                let g2 = self.mic2_gain.next();
                let norm = 1.0 / (1.0 + g2);
                self.wet_l[i] = (self.wet_l[i] + g2 * self.wet2_l[i]) * norm;
                self.wet_r[i] = (self.wet_r[i] + g2 * self.wet2_r[i]) * norm;
            }
        }
        let g = self.ir_gain;
        for i in 0..n {
            let m = self.mix.next();
            let lv = self.level.next();
            let dry = 1.0 - m;
            let wet = m * g;
            let dl = io.l[i];
            let dr = if io.stereo { io.r[i] } else { dl };
            io.l[i] = (dl * dry + self.wet_l[i] * wet) * lv;
            if stereo_out {
                io.r[i] = (dr * dry + self.wet_r[i] * wet) * lv;
            }
        }
        if !stereo_out {
            io.r[..n].copy_from_slice(&io.l[..n]);
        }
        stereo_out
    }

    fn reset(&mut self) {
        self.mic.reset();
        self.mic2.reset();
        for c in &mut self.conv {
            c.reset();
        }
        for f in self.hp.iter_mut().chain(self.lp.iter_mut()) {
            f.reset();
        }
    }

    fn tail(&self) -> usize {
        self.frames
    }
}
