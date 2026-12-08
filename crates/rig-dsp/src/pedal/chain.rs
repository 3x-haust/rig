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
