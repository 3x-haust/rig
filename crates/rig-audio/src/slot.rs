//! One chain position: a block plus its bypass crossfade and trails.

use rig_dsp::{Block, Buffers};

use crate::dsp::Ramp;

pub(crate) struct Slot {
    pub key: u32,
    pub block: Box<dyn Block>,
    enabled: bool,
    fade: Ramp,
    trails: bool,
    tail_left: usize,
    dry_l: Vec<f32>,
    dry_r: Vec<f32>,
    gain: Vec<f32>,
}

impl Slot {
    pub fn new(key: u32, block: Box<dyn Block>, enabled: bool, trails: Option<bool>, sample_rate: f32, max_frames: usize) -> Slot {
        let trails = trails.unwrap_or(block.tail() > 0);
        Slot {
            key,
            block,
            enabled,
            fade: Ramp::new(if enabled { 1.0 } else { 0.0 }, (sample_rate * 0.008) as u32),
            trails,
            tail_left: 0,
            dry_l: vec![0.0; max_frames],
            dry_r: vec![0.0; max_frames],
            gain: vec![0.0; max_frames],
        }
    }

    pub fn set_enabled(&mut self, on: bool) {
        if on == self.enabled {
            return;
        }
        self.enabled = on;
        if on && self.fade.value == 0.0 && !self.fade.moving() && self.tail_left == 0 && self.block.tail() > 0 {
            self.block.reset();
        }
        self.fade.set(if on { 1.0 } else { 0.0 });
    }

    pub fn set_trails(&mut self, on: bool) {
        self.trails = on;
        if !on {
            self.tail_left = 0;
        }
    }

    pub fn latency(&self) -> usize {
        if self.enabled {
            self.block.latency()
        } else {
            0
        }
    }

    /// Processes `l`/`r` in place and returns whether the result is stereo.
    pub fn process(&mut self, l: &mut [f32], r: &mut [f32], stereo: bool) -> bool {
        let n = l.len();
        let full_on = !self.fade.moving() && self.fade.value >= 1.0;
        let full_off = !self.fade.moving() && self.fade.value <= 0.0;
        if full_on {
            return self.block.process(&mut Buffers { l, r, stereo });
        }
        if full_off && (!self.trails || self.tail_left == 0) {
            return stereo;
        }

        let (dl, dr) = (&mut self.dry_l[..n], &mut self.dry_r[..n]);
        dl.copy_from_slice(l);
        dr.copy_from_slice(if stereo { &r[..] } else { &l[..] });

        if full_off {
            l.fill(0.0);
            r.fill(0.0);
            let s = self.block.process(&mut Buffers { l, r, stereo });
            for i in 0..n {
                let wr = if s { r[i] } else { l[i] };
                l[i] += dl[i];
                r[i] = wr + dr[i];
            }
            self.tail_left = self.tail_left.saturating_sub(n);
            return stereo || s;
        }

        let g = &mut self.gain[..n];
        for v in g.iter_mut() {
            *v = self.fade.next();
        }
        if self.trails {
            for i in 0..n {
                l[i] *= g[i];
                r[i] *= g[i];
            }
        }
        let s = self.block.process(&mut Buffers { l, r, stereo });
        for i in 0..n {
            let keep = 1.0 - g[i];
            let w = if self.trails { 1.0 } else { g[i] };
            let wr = if s { r[i] } else { l[i] };
            l[i] = dl[i] * keep + l[i] * w;
            r[i] = dr[i] * keep + wr * w;
        }
        if !self.fade.moving() && self.fade.value <= 0.0 && self.trails {
            self.tail_left = self.block.tail() + n;
        }
        stereo || s
    }
}
