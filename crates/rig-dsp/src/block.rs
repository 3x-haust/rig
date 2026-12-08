/// Stereo working buffers for one audio callback. Mono blocks read and write `l` and copy to `r` when `stereo` is false.
pub struct Buffers<'a> {
    pub l: &'a mut [f32],
    pub r: &'a mut [f32],
    pub stereo: bool,
}

/// One processing block in the chain. Runs on the audio thread: no allocation, locking or I/O in `process` or `set_param`.
pub trait Block: Send {
    /// Called off the audio thread before the block is inserted, and again when the sample rate or max block size changes.
    fn prepare(&mut self, sample_rate: f32, max_frames: usize);
    /// Parameter values are in the block's own units (as declared by its descriptor). Must be cheap; smoothing happens inside.
    fn set_param(&mut self, index: usize, value: f32);
    /// Processes in place. Returns whether the output is stereo after this block.
    fn process(&mut self, io: &mut Buffers) -> bool;
    /// Clears all internal state (delay lines, filters) without reallocating.
    fn reset(&mut self);
    /// Added latency in samples at the prepared sample rate. Must be 0 for everything except blocks that cannot avoid it.
    fn latency(&self) -> usize {
        0
    }
    /// Remaining output after input stops (delay/reverb tails), in samples, so bypass can let it ring out.
    fn tail(&self) -> usize {
        0
    }
}
