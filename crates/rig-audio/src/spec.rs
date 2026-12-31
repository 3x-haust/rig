//! Serializable description of a signal chain, as the UI sends it.

use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::path::PathBuf;

use rig_keys::KeysSpec;
use serde::{Deserialize, Serialize};

/// input gain → pre → amp → cab → post (loop) → master.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ChainSpec {
    /// Keyboard layers. They take the place of the input at the head of the chain.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub keys: Option<KeysSpec>,
    pub input_gain_db: f32,
    pub pre: Vec<BlockSpec>,
    pub amp: Option<BlockSpec>,
    pub cab: Option<BlockSpec>,
    pub post: Vec<BlockSpec>,
    pub master_db: f32,
}

impl ChainSpec {
    /// Blocks in processing order.
    pub fn blocks(&self) -> impl Iterator<Item = &BlockSpec> {
        self.pre.iter().chain(self.amp.iter()).chain(self.cab.iter()).chain(self.post.iter())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockSpec {
    /// Stable id chosen by the UI; blocks keep their state across `set_chain` calls while id and source stay the same.
    pub id: String,
    #[serde(flatten)]
    pub kind: BlockKind,
    /// Parameter values by index, in the block's own units. Missing entries keep the block's defaults.
    #[serde(default)]
    pub params: Vec<f32>,
    #[serde(default = "yes")]
    pub enabled: bool,
    /// Let delay/reverb tails ring out when bypassed. Defaults to on for blocks that have a tail.
    #[serde(default)]
    pub trails: Option<bool>,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BlockKind {
    /// A circuit block from the DSP factory (`rig_dsp::create`).
    Dsp { family: String },
    /// NAM / AIDA-X / Proteus model, from JSON text or a file.
    #[serde(rename_all = "camelCase")]
    Model {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        json: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        path: Option<PathBuf>,
        /// NAM A2 slimmable size 0..=1.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slim: Option<f32>,
        #[serde(default = "yes")]
        normalize: bool,
    },
    /// Impulse response (cabinet or reverb), from a file or raw samples.
    #[serde(rename_all = "camelCase")]
    Ir {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        path: Option<PathBuf>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        samples: Option<IrSamples>,
        /// Bring the IR to unity mean response over 100 Hz..5 kHz (same as rig-engine's irGainDb).
        #[serde(default = "yes")]
        normalize: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrSamples {
    pub sample_rate: f32,
    /// One or two channels.
    pub channels: Vec<Vec<f32>>,
}

impl BlockKind {
    /// Hash of everything that requires rebuilding the block when it changes (not params or bypass).
    pub fn identity(&self) -> u64 {
        let mut h = DefaultHasher::new();
        match self {
            BlockKind::Dsp { family } => {
                0u8.hash(&mut h);
                family.hash(&mut h);
            }
            BlockKind::Model { json, path, slim, normalize } => {
                1u8.hash(&mut h);
                json.hash(&mut h);
                path.hash(&mut h);
                slim.map(f32::to_bits).hash(&mut h);
                normalize.hash(&mut h);
                if let Some(p) = path {
                    file_stamp(p).hash(&mut h);
                }
            }
            BlockKind::Ir { path, samples, normalize } => {
                2u8.hash(&mut h);
                path.hash(&mut h);
                normalize.hash(&mut h);
                if let Some(p) = path {
                    file_stamp(p).hash(&mut h);
                }
                if let Some(s) = samples {
                    s.sample_rate.to_bits().hash(&mut h);
                    for c in &s.channels {
                        c.len().hash(&mut h);
                        for v in c {
                            v.to_bits().hash(&mut h);
                        }
                    }
                }
            }
        }
        h.finish()
    }
}

fn file_stamp(p: &std::path::Path) -> Option<(u64, std::time::SystemTime)> {
    let m = std::fs::metadata(p).ok()?;
    Some((m.len(), m.modified().ok()?))
}
