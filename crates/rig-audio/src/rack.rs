//! The control side of one running graph: builds blocks off the audio thread, diffs chain specs,
//! and sends commands. A collector thread drops whatever the audio thread lets go of.

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread::JoinHandle;
use std::time::Duration;

use rig_dsp::Block;
use rig_models_sys::{LoadOptions, ModelInfo};
use serde::Serialize;

use crate::blocks::ir::{IrBlock, IrData, IrInfo};
use crate::blocks::model::ModelBlock;
use crate::blocks::DspFactory;
use crate::dsp::db_to_gain;
use crate::graph::{ChainSwap, Command, Garbage, Graph, GraphShared, PlayerCmd, SwapEntry};
use crate::meters::MAX_SLOTS;
use crate::probe::Probe;
use rig_keys::{Event as KeyEvent, KeysSpec, Patch, Place};
use crate::slot::Slot;
use crate::spec::{BlockKind, BlockSpec, ChainSpec};

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockReport {
    pub id: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    /// Reused from the previous chain (state kept, nothing reloaded).
    pub reused: bool,
    pub latency_samples: usize,
    pub tail_samples: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<ModelInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ir: Option<IrReport>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IrReport {
    pub channels: usize,
    pub source_rate: f32,
    pub frames: usize,
    pub gain_db: f32,
}

impl From<IrInfo> for IrReport {
    fn from(i: IrInfo) -> Self {
        IrReport { channels: i.channels, source_rate: i.source_rate, frames: i.frames, gain_db: i.gain_db }
    }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChainReport {
    pub blocks: Vec<BlockReport>,
    /// Sum of enabled blocks' latencies (0 unless a model resamples).
    pub latency_samples: usize,
}

impl ChainReport {
    pub fn errors(&self) -> Vec<String> {
        self.blocks.iter().filter_map(|b| b.error.as_ref().map(|e| format!("{}: {e}", b.id))).collect()
    }
}

#[derive(Debug, Clone)]
struct Placed {
    id: String,
    key: u32,
    identity: u64,
    params: Vec<f32>,
    enabled: bool,
    trails: Option<bool>,
    report: BlockReport,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RackError {
    UnknownBlock(String),
    QueueFull,
    Invalid(String),
}

impl std::fmt::Display for RackError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            RackError::UnknownBlock(id) => write!(f, "no block with id {id}"),
            RackError::QueueFull => f.write_str("command queue full"),
            RackError::Invalid(s) => f.write_str(s),
        }
    }
}

impl std::error::Error for RackError {}

pub(crate) struct Built {
    block: Box<dyn Block>,
    model: Option<ModelInfo>,
    ir: Option<IrInfo>,
}

/// Builds a block for `spec` at the given rate. Not real-time safe (loads, resamples, plans FFTs).
pub(crate) fn build_block(kind: &BlockKind, factory: &DspFactory, sample_rate: f32, max_frames: usize) -> Result<Built, String> {
    match kind {
        BlockKind::Dsp { family } => {
            let mut b = factory(family).ok_or_else(|| format!("unknown DSP family '{family}'"))?;
            b.prepare(sample_rate, max_frames);
            Ok(Built { block: b, model: None, ir: None })
        }
        BlockKind::Model { json, path, slim, normalize } => {
            let text: Arc<str> = match (json, path) {
                (Some(j), _) => Arc::from(j.as_str()),
                (None, Some(p)) => Arc::from(std::fs::read_to_string(p).map_err(|e| format!("{}: {e}", p.display()))?),
                (None, None) => return Err("model block needs json or path".into()),
            };
            let opts = LoadOptions { slim: *slim, normalize: *normalize, ..Default::default() };
            let b = ModelBlock::load(text, opts, sample_rate, max_frames)?;
            let info = b.info().clone();
            Ok(Built { block: Box::new(b), model: Some(info), ir: None })
        }
        BlockKind::Ir { path, samples, normalize } => {
            let data = match (samples, path) {
                (Some(s), _) => IrData::new(s.sample_rate, s.channels.clone())?,
                (None, Some(p)) => IrData::from_file(p)?,
                (None, None) => return Err("IR block needs samples or path".into()),
            };
            let b = IrBlock::new(Arc::new(data), *normalize, sample_rate, max_frames);
            let info = b.info();
            Ok(Built { block: Box::new(b), model: None, ir: Some(info) })
        }
    }
}

pub(crate) struct Collector {
    stop: Arc<AtomicBool>,
    handle: Option<JoinHandle<()>>,
}

impl Collector {
    fn spawn(mut rx: rtrb::Consumer<Garbage>) -> Collector {
        let stop = Arc::new(AtomicBool::new(false));
        let stop2 = stop.clone();
        let handle = std::thread::Builder::new()
            .name("rig-collector".into())
            .spawn(move || loop {
                while let Ok(g) = rx.pop() {
                    drop(g);
                }
                if stop2.load(Ordering::Relaxed) {
                    for _ in 0..200 {
                        while let Ok(g) = rx.pop() {
                            drop(g);
                        }
                        if rx.is_abandoned() {
                            break;
                        }
                        std::thread::sleep(Duration::from_millis(5));
                    }
                    break;
                }
                std::thread::sleep(Duration::from_millis(20));
            })
            .expect("spawn collector thread");
        Collector { stop, handle: Some(handle) }
    }
}

impl Drop for Collector {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.handle.take() {
            let _ = h.join();
        }
    }
}

fn same_layers(a: &KeysSpec, b: &KeysSpec) -> bool {
    a.layers.len() == b.layers.len() && a.layers.iter().zip(&b.layers).all(|(a, b)| a.id == b.id && a.instrument == b.instrument)
}

pub struct Rack {
    sample_rate: f32,
    max_frames: usize,
    tx: rtrb::Producer<Command>,
    probe_rx: rtrb::Consumer<Box<Probe>>,
    pub(crate) tuner_rx: Option<rtrb::Consumer<f32>>,
    pub(crate) note_tx: Option<rtrb::Producer<KeyEvent>>,
    placed: Vec<Placed>,
    next_key: u32,
    fresh: bool,
    factory: DspFactory,
    pub(crate) shared: Arc<GraphShared>,
    spec: ChainSpec,
    collector: Option<Collector>,
}

impl Rack {
    pub fn new(sample_rate: f32, max_frames: usize, factory: DspFactory) -> (Rack, Graph) {
        let shared = Arc::new(GraphShared::default());
        let (graph, ends) = Graph::new(sample_rate, max_frames, shared.clone());
        let rack = Rack {
            sample_rate,
            max_frames,
            tx: ends.cmd_tx,
            probe_rx: ends.probe_rx,
            tuner_rx: Some(ends.tuner_rx),
            note_tx: Some(ends.note_tx),
            placed: Vec::new(),
            next_key: 1,
            fresh: true,
            factory,
            shared,
            spec: ChainSpec::default(),
            collector: Some(Collector::spawn(ends.garbage_rx)),
        };
        (rack, graph)
    }

    pub fn sample_rate(&self) -> f32 {
        self.sample_rate
    }

    pub fn max_frames(&self) -> usize {
        self.max_frames
    }

    pub fn spec(&self) -> &ChainSpec {
        &self.spec
    }

    pub(crate) fn send(&mut self, cmd: Command) -> Result<(), RackError> {
        self.tx.push(cmd).map_err(|_| RackError::QueueFull)
    }

    pub fn report(&self) -> ChainReport {
        let blocks: Vec<BlockReport> = self.placed.iter().map(|p| p.report.clone()).collect();
        let latency_samples = self.placed.iter().filter(|p| p.enabled).map(|p| p.report.latency_samples).sum();
        ChainReport { blocks, latency_samples }
    }

    pub fn id_of(&self, key: u32) -> Option<String> {
        self.placed.iter().find(|p| p.key == key).map(|p| p.id.clone())
    }

    /// Diffs `spec` against the running chain: unchanged blocks keep their state and only get param/bypass
    /// updates; new or changed blocks are built here (in parallel) and swapped in with a short duck.
    pub fn set_chain(&mut self, spec: &ChainSpec) -> Result<ChainReport, RackError> {
        let order: Vec<&BlockSpec> = spec.blocks().collect();
        if order.len() > MAX_SLOTS {
            return Err(RackError::Invalid(format!("at most {MAX_SLOTS} blocks")));
        }
        let mut seen = HashSet::new();
        for b in &order {
            if !seen.insert(b.id.as_str()) {
                return Err(RackError::Invalid(format!("duplicate block id {}", b.id)));
            }
        }

        let identities: Vec<u64> = order.iter().map(|b| b.kind.identity()).collect();
        let keep: Vec<Option<usize>> = order
            .iter()
            .zip(&identities)
            .map(|(b, id)| self.placed.iter().position(|p| p.id == b.id && p.identity == *id))
            .collect();

        let (sr, mf, factory) = (self.sample_rate, self.max_frames, self.factory.clone());
        let built: Vec<Option<Result<Built, String>>> = std::thread::scope(|s| {
            let handles: Vec<_> = order
                .iter()
                .zip(&keep)
                .map(|(b, k)| {
                    if k.is_some() {
                        return None;
                    }
                    let factory = factory.clone();
                    let kind = b.kind.clone();
                    Some(s.spawn(move || build_block(&kind, &factory, sr, mf)))
                })
                .collect();
            handles
                .into_iter()
                .map(|h| h.map(|h| h.join().unwrap_or_else(|_| Err("block construction panicked".into()))))
                .collect()
        });

        let mut entries = Vec::with_capacity(order.len());
        let mut placed = Vec::with_capacity(order.len());
        let mut commands = Vec::new();
        let mut changed = false;
        let mut errors = Vec::new();
        for ((b, identity), (k, built)) in order.iter().zip(identities).zip(keep.into_iter().zip(built)) {
            if let Some(i) = k {
                let mut p = self.placed[i].clone();
                for (idx, &v) in b.params.iter().enumerate() {
                    if p.params.get(idx) != Some(&v) {
                        commands.push(Command::Param { key: p.key, index: idx as u32, value: v });
                    }
                }
                if p.enabled != b.enabled {
                    commands.push(Command::Enable { key: p.key, on: b.enabled });
                }
                if p.trails != b.trails {
                    let on = b.trails.unwrap_or(p.report.tail_samples > 0);
                    commands.push(Command::Trails { key: p.key, on });
                }
                p.params = b.params.clone();
                p.enabled = b.enabled;
                p.trails = b.trails;
                p.report.reused = true;
                entries.push(SwapEntry::Keep(p.key));
                placed.push(p);
                continue;
            }
            changed = true;
            match built.expect("built for every new block") {
                Ok(mut nb) => {
                    for (idx, &v) in b.params.iter().enumerate() {
                        nb.block.set_param(idx, v);
                    }
                    let key = self.next_key;
                    self.next_key += 1;
                    let report = BlockReport {
                        id: b.id.clone(),
                        ok: true,
                        error: None,
                        reused: false,
                        latency_samples: nb.block.latency(),
                        tail_samples: nb.block.tail(),
                        model: nb.model,
                        ir: nb.ir.map(Into::into),
                    };
                    let slot = Slot::new(key, nb.block, b.enabled, b.trails, sr, mf);
                    entries.push(SwapEntry::New(Box::new(slot)));
                    placed.push(Placed { id: b.id.clone(), key, identity, params: b.params.clone(), enabled: b.enabled, trails: b.trails, report });
                }
                Err(e) => errors.push(BlockReport {
                    id: b.id.clone(),
                    ok: false,
                    error: Some(e),
                    reused: false,
                    latency_samples: 0,
                    tail_samples: 0,
                    model: None,
                    ir: None,
                }),
            }
        }
        let old_keys: Vec<u32> = self.placed.iter().map(|p| p.key).collect();
        let new_keys: Vec<u32> = placed.iter().map(|p| p.key).collect();
        if old_keys != new_keys {
            changed = true;
        }

        let mut keys = None;
        match (&self.spec.keys, &spec.keys) {
            (None, None) => {}
            (Some(a), Some(b)) if same_layers(a, b) => {
                for (i, (a, b)) in a.layers.iter().zip(&b.layers).enumerate() {
                    for (index, &value) in b.params.iter().enumerate() {
                        if a.params.get(index) != Some(&value) {
                            commands.push(Command::KeyParam { layer: i as u32, index: index as u32, value });
                        }
                    }
                    if a.zone != b.zone {
                        commands.push(Command::KeyPlace { layer: i as u32, place: b.zone });
                    }
                }
            }
            (_, None) => keys = Some(None),
            (_, Some(k)) => {
                let patch = Patch::build(k, crate::piano::current().as_ref(), sr, mf).map_err(RackError::Invalid)?;
                keys = Some(Some(Box::new(patch)));
            }
        }

        if changed || self.fresh {
            let immediate = self.fresh && self.shared.meters.callbacks.load(Ordering::Relaxed) == 0;
            let swap = ChainSwap { entries, slots: Vec::with_capacity(MAX_SLOTS), immediate, keys };
            self.send(Command::Chain(Box::new(swap)))?;
            self.fresh = false;
        } else if let Some(patch) = keys {
            self.send(Command::Keys(patch))?;
        }
        for c in commands {
            self.send(c)?;
        }
        if spec.input_gain_db != self.spec.input_gain_db || spec.master_db != self.spec.master_db || changed {
            self.send(Command::InputGain(db_to_gain(spec.input_gain_db)))?;
            self.send(Command::Master(db_to_gain(spec.master_db)))?;
        }
        self.placed = placed;
        self.spec = spec.clone();
        let mut report = self.report();
        report.blocks.extend(errors);
        Ok(report)
    }

    fn key(&self, id: &str) -> Result<usize, RackError> {
        self.placed.iter().position(|p| p.id == id).ok_or_else(|| RackError::UnknownBlock(id.into()))
    }

    fn layer(&self, id: &str) -> Option<usize> {
        self.spec.keys.as_ref()?.layers.iter().position(|l| l.id == id)
    }

    /// Moves a keyboard layer: range, octave, level, pan, on or off.
    pub fn set_place(&mut self, id: &str, place: Place) -> Result<(), RackError> {
        let i = self.layer(id).ok_or_else(|| RackError::UnknownBlock(id.into()))?;
        self.send(Command::KeyPlace { layer: i as u32, place })?;
        self.spec.keys.as_mut().unwrap().layers[i].zone = place;
        Ok(())
    }

    pub fn set_param(&mut self, id: &str, index: usize, value: f32) -> Result<(), RackError> {
        if let Some(i) = self.layer(id) {
            self.send(Command::KeyParam { layer: i as u32, index: index as u32, value })?;
            if let Some(p) = self.spec.keys.as_mut().unwrap().layers[i].params.get_mut(index) {
                *p = value;
            }
            return Ok(());
        }
        let i = self.key(id)?;
        let key = self.placed[i].key;
        self.send(Command::Param { key, index: index as u32, value })?;
        let p = &mut self.placed[i];
        if p.params.len() <= index {
            p.params.resize(index + 1, f32::NAN);
        }
        p.params[index] = value;
        self.sync_spec(id, |b| match b.params.len().cmp(&index) {
            std::cmp::Ordering::Greater => b.params[index] = value,
            std::cmp::Ordering::Equal => b.params.push(value),
            std::cmp::Ordering::Less => {}
        });
        Ok(())
    }

    pub fn set_enabled(&mut self, id: &str, on: bool) -> Result<(), RackError> {
        let i = self.key(id)?;
        let key = self.placed[i].key;
        self.send(Command::Enable { key, on })?;
        self.placed[i].enabled = on;
        self.sync_spec(id, |b| b.enabled = on);
        Ok(())
    }

    pub fn set_input_gain_db(&mut self, db: f32) -> Result<(), RackError> {
        self.send(Command::InputGain(db_to_gain(db)))?;
        self.spec.input_gain_db = db;
        Ok(())
    }

    pub fn set_master_db(&mut self, db: f32) -> Result<(), RackError> {
        self.send(Command::Master(db_to_gain(db)))?;
        self.spec.master_db = db;
        Ok(())
    }

    pub(crate) fn mute(&mut self, on: bool) -> Result<(), RackError> {
        self.send(Command::Mute(on))
    }

    pub(crate) fn player(&mut self, cmd: PlayerCmd) -> Result<(), RackError> {
        self.send(Command::Player(cmd))
    }

    pub fn start_probe(&mut self, level: f32) -> Result<(), RackError> {
        while self.probe_rx.pop().is_ok() {}
        self.send(Command::Probe(Box::new(Probe::new(self.sample_rate, level))))
    }

    pub fn take_probe(&mut self) -> Option<Box<Probe>> {
        self.probe_rx.pop().ok()
    }

    fn sync_spec(&mut self, id: &str, f: impl FnOnce(&mut BlockSpec)) {
        let s = &mut self.spec;
        if let Some(b) = s.pre.iter_mut().chain(s.amp.iter_mut()).chain(s.cab.iter_mut()).chain(s.post.iter_mut()).find(|b| b.id == id) {
            f(b);
        }
    }

    /// Feeds the tuner ring from the audio thread (the engine reads it on its tuner thread).
    pub fn set_tuner(&self, on: bool) {
        self.shared.tuner.enabled.store(on, Ordering::Relaxed);
    }

    pub fn meters(&self) -> crate::meters::MeterSnapshot {
        let ids: HashMap<u32, String> = self.placed.iter().map(|p| (p.key, p.id.clone())).collect();
        self.shared.meters.snapshot(|k| ids.get(&k).cloned())
    }
}

impl Drop for Rack {
    fn drop(&mut self) {
        self.collector.take();
    }
}
