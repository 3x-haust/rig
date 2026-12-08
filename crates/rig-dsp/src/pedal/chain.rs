use crate::block::{Block, Buffers};

/// Blocks in series; parameter indices run through each block's parameters in order.
pub struct Chain {
    blocks: Vec<(Box<dyn Block>, usize)>,
}

impl Chain {
    pub fn new(blocks: Vec<(Box<dyn Block>, usize)>) -> Self {
        Self { blocks }
    }
}

impl Block for Chain {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        for (b, _) in &mut self.blocks {
            b.prepare(sr, max_frames);
        }
    }

    fn set_param(&mut self, mut i: usize, v: f32) {
        for (b, n) in &mut self.blocks {
            if i < *n {
                b.set_param(i, v);
                return;
            }
            i -= *n;
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let mut stereo = io.stereo;
        for (b, _) in &mut self.blocks {
            io.stereo = stereo;
            stereo = b.process(io);
        }
        io.stereo = stereo;
        stereo
    }

    fn reset(&mut self) {
        for (b, _) in &mut self.blocks {
            b.reset();
        }
    }

    fn latency(&self) -> usize {
        self.blocks.iter().map(|(b, _)| b.latency()).sum()
    }

    fn tail(&self) -> usize {
        self.blocks.iter().map(|(b, _)| b.tail()).sum()
    }
}

/// One of several blocks, picked by parameter 0 (a multi-effect's type selector); parameter indices
/// after it run through each block's parameters in order. Only the picked block runs.
pub struct Switch {
    blocks: Vec<(Box<dyn Block>, usize)>,
    on: usize,
}

impl Switch {
    pub fn new(blocks: Vec<(Box<dyn Block>, usize)>) -> Self {
        Self { blocks, on: 0 }
    }
}

impl Block for Switch {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        for (b, _) in &mut self.blocks {
            b.prepare(sr, max_frames);
        }
    }

    fn set_param(&mut self, i: usize, v: f32) {
        if i == 0 {
            let k = if v.is_finite() { (v.round().max(0.0) as usize).min(self.blocks.len().saturating_sub(1)) } else { 0 };
            if k != self.on {
                self.on = k;
                if let Some((b, _)) = self.blocks.get_mut(k) {
                    b.reset();
                }
            }
            return;
        }
        let mut i = i - 1;
        for (b, n) in &mut self.blocks {
            if i < *n {
                b.set_param(i, v);
                return;
            }
            i -= *n;
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        match self.blocks.get_mut(self.on) {
            Some((b, _)) => b.process(io),
            None => io.stereo,
        }
    }

    fn reset(&mut self) {
        for (b, _) in &mut self.blocks {
            b.reset();
        }
    }

    fn latency(&self) -> usize {
        self.blocks.get(self.on).map_or(0, |(b, _)| b.latency())
    }

    fn tail(&self) -> usize {
        self.blocks.get(self.on).map_or(0, |(b, _)| b.tail())
    }
}

/// Two engines in one box (A and B channels of a dual pedal). Parameters: 0 = A on, 1 = B on,
/// 2 = routing (0 A→B, 1 B→A, 2 parallel), then A's, then B's. Parallel runs both on the input and
/// averages them, so the dry path stays at unity.
pub struct Dual {
    a: (Box<dyn Block>, usize),
    b: (Box<dyn Block>, usize),
    on: [bool; 2],
    order: usize,
    l: Vec<f32>,
    r: Vec<f32>,
}

impl Dual {
    pub fn new(a: (Box<dyn Block>, usize), b: (Box<dyn Block>, usize)) -> Self {
        Self { a, b, on: [true, false], order: 0, l: Vec::new(), r: Vec::new() }
    }
}

impl Block for Dual {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        self.a.0.prepare(sr, max_frames);
        self.b.0.prepare(sr, max_frames);
        self.l = vec![0.0; max_frames];
        self.r = vec![0.0; max_frames];
    }

    fn set_param(&mut self, i: usize, v: f32) {
        match i {
            0 | 1 => {
                let on = v >= 0.5;
                if on && !self.on[i] {
                    if i == 0 { self.a.0.reset() } else { self.b.0.reset() }
                }
                self.on[i] = on;
            }
            2 => self.order = if v.is_finite() { v.round().clamp(0.0, 2.0) as usize } else { 0 },
            _ => {
                let i = i - 3;
                if i < self.a.1 {
                    self.a.0.set_param(i, v);
                } else if i - self.a.1 < self.b.1 {
                    self.b.0.set_param(i - self.a.1, v);
                }
            }
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let n = io.l.len();
        match (self.on[0], self.on[1]) {
            (false, false) => io.stereo,
            (true, false) => self.a.0.process(io),
            (false, true) => self.b.0.process(io),
            _ if self.order == 2 && n <= self.l.len() => {
                let st = io.stereo;
                self.l[..n].copy_from_slice(io.l);
                self.r[..n].copy_from_slice(io.r);
                let sa = self.a.0.process(io);
                let mut bb = Buffers { l: &mut self.l[..n], r: &mut self.r[..n], stereo: st };
                let sb = self.b.0.process(&mut bb);
                for i in 0..n {
                    let (al, bl) = (io.l[i], self.l[i]);
                    let ar = if sa { io.r[i] } else { al };
                    let br = if sb { self.r[i] } else { bl };
                    io.l[i] = 0.5 * (al + bl);
                    io.r[i] = 0.5 * (ar + br);
                }
                io.stereo = sa || sb;
                io.stereo
            }
            _ => {
                let (first, second) = if self.order == 1 { (&mut self.b.0, &mut self.a.0) } else { (&mut self.a.0, &mut self.b.0) };
                io.stereo = first.process(io);
                io.stereo = second.process(io);
                io.stereo
            }
        }
    }

    fn reset(&mut self) {
        self.a.0.reset();
        self.b.0.reset();
    }

    fn latency(&self) -> usize {
        match (self.on[0], self.on[1]) {
            (true, true) if self.order == 2 => self.a.0.latency().max(self.b.0.latency()),
            (true, true) => self.a.0.latency() + self.b.0.latency(),
            (true, false) => self.a.0.latency(),
            (false, true) => self.b.0.latency(),
            _ => 0,
        }
    }

    fn tail(&self) -> usize {
        self.a.0.tail() + self.b.0.tail()
    }
}
