//! RIG's native real-time audio engine.

pub mod blocks;
mod bridge;
#[cfg(target_os = "macos")]
pub mod coreaudio;
mod cpal_backend;
pub mod device;
pub mod dsp;
pub mod engine;
mod graph;
pub mod keys;
pub mod irgain;
pub mod meters;
pub mod offline;
pub mod piano;
pub mod player;
pub mod practice;
pub mod probe;
pub mod rack;
pub mod resample;
pub mod rt;
mod slot;
pub mod spec;
pub mod stems;
pub mod tuner;
pub mod tone;

pub use device::{ActiveConfig, DeviceInfo, HostInfo, StreamConfig};
pub use engine::{Engine, EngineError, EngineMeters, Event, LatencyReport, PlayerStatus};
pub use graph::Graph;
pub use player::PlayerMode;
pub use rack::{BlockReport, ChainReport, Rack, RackError};
pub use rig_dsp;
pub use rig_keys;
pub use rig_dsp::{Block, Buffers};
pub use spec::{BlockKind, BlockSpec, ChainSpec, IrSamples};

mod stem_player;
