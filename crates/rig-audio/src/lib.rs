//! RIG's native real-time audio engine.

pub mod blocks;
pub mod dsp;
mod graph;
pub mod irgain;
pub mod meters;
pub mod offline;
pub mod player;
pub mod probe;
pub mod rack;
pub mod resample;
pub mod rt;
mod slot;
pub mod spec;
pub mod tuner;

pub use graph::Graph;
pub use rack::{BlockReport, ChainReport, Rack, RackError};
pub use rig_dsp;
pub use rig_dsp::{Block, Buffers};
pub use spec::{BlockKind, BlockSpec, ChainSpec, IrSamples};
