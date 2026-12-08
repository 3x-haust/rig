//! Lock-free meters shared between the audio thread (writer) and the UI (poller).

use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};

use serde::Serialize;

pub const MAX_SLOTS: usize = 64;

#[derive(Default)]
pub(crate) struct AtomicF32(AtomicU32);

impl AtomicF32 {
    #[inline]
    pub fn store(&self, v: f32) {
        self.0.store(v.to_bits(), Ordering::Relaxed)
    }
    #[inline]
    pub fn load(&self) -> f32 {
        f32::from_bits(self.0.load(Ordering::Relaxed))
    }
    /// Max for non-negative values (their bit patterns order like the floats).
    #[inline]
    pub fn fetch_max(&self, v: f32) {
        self.0.fetch_max(v.max(0.0).to_bits(), Ordering::Relaxed);
    }
    #[inline]
    pub fn take(&self) -> f32 {
        f32::from_bits(self.0.swap(0, Ordering::Relaxed))
    }
}

#[derive(Default)]
pub(crate) struct Level {
    peak: AtomicF32,
    rms: AtomicF32,
    clip: AtomicBool,
}

impl Level {
    /// Audio thread: fold in one buffer.
    #[inline]
    pub fn update(&self, a: &[f32], b: Option<&[f32]>, clip_at: f32, coeff: f32, mean_square: &mut f32) {
        let mut peak = 0.0f32;
        let mut sum = 0.0f32;
        for &x in a.iter().chain(b.unwrap_or(&[]).iter()) {
            peak = peak.max(x.abs());
            sum += x * x;
        }
        let n = (a.len() + b.map_or(0, |b| b.len())).max(1) as f32;
        let ms = *mean_square + (sum / n - *mean_square) * coeff;
        *mean_square = if ms < 1e-20 { 0.0 } else { ms };
        self.rms.store(mean_square.sqrt());
        self.peak.fetch_max(peak);
        if peak >= clip_at {
            self.clip.store(true, Ordering::Relaxed);
        }
    }

    fn read(&self, reset_peak: bool) -> LevelReading {
        let peak = if reset_peak { self.peak.take() } else { self.peak.load() };
        LevelReading { peak, rms: self.rms.load(), clip: self.clip.load(Ordering::Relaxed) }
    }
}

#[derive(Default)]
pub(crate) struct BlockMeter {
    pub key: AtomicU32,
    pub avg_ns: AtomicF32,
    pub max_ns: AtomicF32,
}

pub(crate) struct Meters {
    pub input: Level,
    pub output: Level,
    pub blocks: [BlockMeter; MAX_SLOTS],
    pub block_count: AtomicU32,
    pub callback_avg_ns: AtomicF32,
    pub callback_max_ns: AtomicF32,
    pub budget_ns: AtomicF32,
    pub callbacks: AtomicU64,
    pub non_finite: AtomicU64,
    pub leaked: AtomicU64,
}

impl Default for Meters {
    fn default() -> Self {
        Meters {
            input: Level::default(),
            output: Level::default(),
            blocks: std::array::from_fn(|_| BlockMeter::default()),
            block_count: AtomicU32::new(0),
            callback_avg_ns: AtomicF32::default(),
            callback_max_ns: AtomicF32::default(),
            budget_ns: AtomicF32::default(),
            callbacks: AtomicU64::new(0),
            non_finite: AtomicU64::new(0),
            leaked: AtomicU64::new(0),
        }
    }
}

impl Meters {
    pub fn clear_clips(&self) {
        self.input.clip.store(false, Ordering::Relaxed);
        self.output.clip.store(false, Ordering::Relaxed);
    }

    pub fn snapshot(&self, ids: impl Fn(u32) -> Option<String>) -> MeterSnapshot {
        let count = (self.block_count.load(Ordering::Relaxed) as usize).min(MAX_SLOTS);
        let budget = self.budget_ns.load();
        let blocks = self.blocks[..count]
            .iter()
            .filter_map(|b| {
                let id = ids(b.key.load(Ordering::Relaxed))?;
                let avg = b.avg_ns.load();
                Some(BlockCpu { id, avg_us: avg / 1000.0, max_us: b.max_ns.take() / 1000.0, load: if budget > 0.0 { avg / budget } else { 0.0 } })
            })
            .collect();
        let avg = self.callback_avg_ns.load();
        MeterSnapshot {
            input: self.input.read(true),
            output: self.output.read(true),
            blocks,
            dsp_load: if budget > 0.0 { avg / budget } else { 0.0 },
            dsp_max_load: if budget > 0.0 { self.callback_max_ns.take() / budget } else { 0.0 },
            callbacks: self.callbacks.load(Ordering::Relaxed),
            non_finite: self.non_finite.load(Ordering::Relaxed),
        }
    }
}

#[derive(Debug, Clone, Copy, Default, Serialize, PartialEq)]
pub struct LevelReading {
    /// Highest absolute sample since the previous poll.
    pub peak: f32,
    /// ~300 ms RMS.
    pub rms: f32,
    /// Sticky until `Engine::clear_clips`.
    pub clip: bool,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockCpu {
    pub id: String,
    pub avg_us: f32,
    /// Worst callback since the previous poll.
    pub max_us: f32,
    /// Average share of the buffer period.
    pub load: f32,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MeterSnapshot {
    pub input: LevelReading,
    pub output: LevelReading,
    pub blocks: Vec<BlockCpu>,
    /// Average processing time as a share of the buffer period.
    pub dsp_load: f32,
    pub dsp_max_load: f32,
    pub callbacks: u64,
    pub non_finite: u64,
}
