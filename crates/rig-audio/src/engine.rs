//! Public engine API for the app layer: devices, start/stop, chain, params, meters, tuner, player, latency, events.

use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, Weak};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use cpal::traits::HostTrait;
use crossbeam_channel::{Receiver, Sender};
use serde::Serialize;

use crate::blocks::{default_factory, DspFactory};
use crate::bridge::{bridge, BridgeStats};
use crate::cpal_backend::{self, CpalStreams, InputSide, OutputParts, StreamFault};
use crate::device::{self, ActiveConfig, DeviceInfo, DeviceRef, HostInfo, StreamConfig};
use crate::graph::PlayerCmd;
use crate::keys::KeysInput;
use crate::meters::{Dropouts, IoThread, MeterSnapshot};
use crate::player::{decode_file, Clip, DecodedAudio, PlayerMode};
use crate::rack::{ChainReport, Rack, RackError};
use crate::spec::ChainSpec;
use crate::tuner::{TunerReading, TunerThread};

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum Event {
    Started { config: ActiveConfig },
    Stopped { reason: Option<String> },
    DeviceLost { device: String, message: String },
    DeviceReturned { device: String },
    Restarted { config: ActiveConfig },
    RestartFailed { message: String },
    /// The stream was invalidated (e.g. the device's sample rate changed elsewhere); the engine restarts it.
    StreamInvalidated { message: String },
    StreamError { message: String },
    /// Dropouts so far (all causes), sent at most once a second while they keep happening.
    Xruns { total: u64, dropouts: Dropouts },
    DevicesChanged,
}

#[derive(Debug, Clone, PartialEq)]
pub enum EngineError {
    Device(String),
    NotRunning,
    Rack(RackError),
    Io(String),
    Measurement(String),
}

impl std::fmt::Display for EngineError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            EngineError::Device(s) | EngineError::Io(s) | EngineError::Measurement(s) => f.write_str(s),
            EngineError::NotRunning => f.write_str("engine is not running"),
            EngineError::Rack(e) => e.fmt(f),
        }
    }
}

impl std::error::Error for EngineError {}

impl From<RackError> for EngineError {
    fn from(e: RackError) -> Self {
        EngineError::Rack(e)
    }
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionLatencyReport {
    /// Total for this direction beyond the buffer: device latency + safety offset + stream latency (CoreAudio),
    /// driver latency (ASIO) or what the host reports.
    pub device_ms: f64,
    #[cfg(target_os = "macos")]
    #[serde(skip_serializing_if = "Option::is_none")]
    pub coreaudio: Option<crate::coreaudio::DirectionLatency>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatencyReport {
    pub sample_rate: u32,
    pub buffer_size: u32,
    /// Input buffer + output buffer.
    pub buffer_ms: f64,
    pub input: Option<DirectionLatencyReport>,
    pub output: Option<DirectionLatencyReport>,
    /// Extra frames waiting between the input and output callbacks (0 for the duplex backend).
    pub bridge_ms: f64,
    /// Latency added by blocks (only resampling models).
    pub dsp_ms: f64,
    /// buffer + device + bridge + dsp.
    pub estimated_ms: f64,
    /// Loopback round trip from `measure_latency`, if run.
    pub measured_ms: Option<f64>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineMeters {
    #[serde(flatten)]
    pub meters: MeterSnapshot,
    /// All dropouts so far (`dropouts.total`).
    pub xruns: u64,
    pub dropouts: Dropouts,
    /// The audio callback thread's slowest recent callback and its scheduling.
    pub io_thread: IoThread,
    pub bridge_underruns: u64,
    pub bridge_overruns: u64,
    pub drift_ratio: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerStatus {
    pub loaded: bool,
    pub path: Option<String>,
    pub playing: bool,
    pub looping: bool,
    pub mode: PlayerMode,
    pub gain_db: f32,
    pub position_s: f64,
    pub duration_s: f64,
}

struct PlayerSetup {
    audio: Option<Arc<DecodedAudio>>,
    stems: Option<(std::path::PathBuf, f64, f64, crate::stem_player::Levels)>,
    path: Option<String>,
    playing: bool,
    looping: bool,
    mode: PlayerMode,
    gain_db: f32,
}

enum Backend {
    Cpal(CpalStreams),
    #[cfg(target_os = "macos")]
    Duplex(crate::coreaudio::Duplex),
}

struct Running {
    rack: Rack,
    backend: Option<Backend>,
    active: ActiveConfig,
    request: StreamConfig,
    _tuner: TunerThread,
    bridge: Option<Arc<BridgeStats>>,
    faults: Receiver<StreamFault>,
    measured_ms: Option<f64>,
    #[cfg(target_os = "macos")]
    ca_devices: (Option<u32>, Option<u32>),
    last_callbacks: u64,
    last_progress: Instant,
    stalled: bool,
    xruns_reported: u64,
    xruns_at: Instant,
}

impl Running {
    fn dropouts(&self) -> Dropouts {
        let bridge = self.bridge.as_ref().map_or(0, |b| b.underruns.load(Ordering::Relaxed) + b.overruns.load(Ordering::Relaxed));
        match &self.backend {
            Some(Backend::Cpal(s)) => s.stats.dropouts.read(bridge),
            #[cfg(target_os = "macos")]
            Some(Backend::Duplex(d)) => d.stats.dropouts.read(bridge),
            None => Dropouts::default(),
        }
    }

    fn io_thread(&self) -> IoThread {
        match &self.backend {
            Some(Backend::Cpal(s)) => s.stats.dropouts.thread(),
            #[cfg(target_os = "macos")]
            Some(Backend::Duplex(d)) => d.stats.dropouts.thread(),
            None => IoThread::default(),
        }
    }

    fn shutdown(mut self) {
        let _ = self.rack.mute(true);
        std::thread::sleep(Duration::from_millis(12));
        self.backend.take();
    }
}

struct Inner {
    keys: Arc<KeysInput>,
    factory: DspFactory,
    spec: ChainSpec,
    run: Option<Running>,
    tuner_on: bool,
    a4: f32,
    player: PlayerSetup,
    lost: Option<(StreamConfig, String)>,
    known_devices: Vec<String>,
    events: Sender<Event>,
}

impl Inner {
    fn emit(&self, e: Event) {
        let _ = self.events.try_send(e);
    }

    fn running(&mut self) -> Result<&mut Running, EngineError> {
        self.run.as_mut().ok_or(EngineError::NotRunning)
    }

    fn stop(&mut self, reason: Option<String>) {
        if let Some(r) = self.run.take() {
            self.keys.connect(None);
            r.shutdown();
            device::set_asio_open(false);
            self.emit(Event::Stopped { reason });
        }
    }

    fn start(&mut self, cfg: StreamConfig) -> Result<ActiveConfig, EngineError> {
        self.stop(None);
        self.lost = None;
        device::remember_asio(cfg.host.as_deref());
        let host = device::host_by_name(cfg.host.as_deref()).map_err(EngineError::Device)?;
        let output = match &cfg.output_device {
            Some(id) => device::find_device(&host, id).ok_or_else(|| EngineError::Device(format!("output device '{id}' not found")))?,
            None => host.default_output_device().ok_or_else(|| EngineError::Device("no output device".into()))?,
        };
        let input = if cfg.no_input {
            None
        } else {
            match &cfg.input_device {
                Some(id) => Some(device::find_device(&host, id).ok_or_else(|| EngineError::Device(format!("input device '{id}' not found")))?),
                None => device::auto_input(&host, &output),
            }
        };
        let out_info = device::describe(&host, &output);
        let in_info = input.as_ref().map(|d| device::describe(&host, d));
        if out_info.output_channels == 0 {
            return Err(EngineError::Device(format!("{} has no outputs", out_info.name)));
        }
        if let Some(i) = &in_info {
            if cfg.input_channel >= i.input_channels {
                return Err(EngineError::Device(format!("{} has {} input channel(s); channel {} requested", i.name, i.input_channels, cfg.input_channel + 1)));
            }
        }
        let rate = device::pick_rate(cfg.sample_rate, &out_info, in_info.as_ref())
            .ok_or_else(|| EngineError::Device("the input and output devices share no sample rate".into()))?;
        let sizes: Vec<u32> = out_info
            .buffer_sizes
            .iter()
            .copied()
            .filter(|s| in_info.as_ref().is_none_or(|i| i.buffer_sizes.contains(s)))
            .collect();
        let same_device = in_info.as_ref().is_some_and(|i| i.id == out_info.id);
        let buffer = match cfg.buffer_size {
            Some(b) if sizes.is_empty() || sizes.contains(&b) => b,
            Some(b) => device::nearest_buffer(&sizes, b).ok_or_else(|| EngineError::Device("no common buffer size".into()))?,
            None if same_device && sizes.contains(&64) => 64,
            None => device::default_buffer(&sizes).ok_or_else(|| EngineError::Device("no common buffer size".into()))?,
        };
        let outputs = if cfg.output_channels.is_empty() {
            if out_info.output_channels >= 2 {
                vec![0, 1]
            } else {
                vec![0]
            }
        } else {
            cfg.output_channels.iter().copied().take(2).collect()
        };
        if let Some(&c) = outputs.iter().find(|&&c| c >= out_info.output_channels) {
            return Err(EngineError::Device(format!("{} has {} output channel(s); channel {} requested", out_info.name, out_info.output_channels, c + 1)));
        }
        let (mut rack, graph) = Rack::new(rate as f32, buffer as usize, self.factory.clone());
        let notes = rack.note_tx.take();
        rack.set_chain(&self.spec)?;
        rack.shared.tuner.enabled.store(self.tuner_on, Ordering::Relaxed);
        rack.shared.tuner.a4.store(self.a4);
        if self.player.stems.as_ref().is_some_and(|s| !s.0.is_dir()) {
            self.player.stems = None;
            self.player.path = None;
            self.player.playing = false;
        }
        let clip = if let Some((dir, start, end, levels)) = &self.player.stems {
            Some(Clip::from_stems(dir, *start, *end, rate as f32, *levels).map_err(EngineError::Io)?)
        } else { self.player.audio.as_ref().map(|a| Clip::from_decoded(a, rate as f32)) };
        if let Some(clip) = clip {
            rack.player(PlayerCmd::Load(Box::new(clip)))?;
            rack.player(PlayerCmd::Mode(self.player.mode))?;
            rack.player(PlayerCmd::Looping(self.player.looping))?;
            rack.player(PlayerCmd::GainDb(self.player.gain_db))?;
            rack.player(PlayerCmd::Play(self.player.playing))?;
        }
        let tuner = TunerThread::spawn(rate as f32, rack.tuner_rx.take().expect("tuner ring"), rack.shared.clone());
        let (fault_tx, fault_rx) = crossbeam_channel::bounded(64);

        let mut backend_name = "cpal".to_string();
        let mut drift = false;
        let mut bridge_stats = None;
        #[allow(unused_mut)]
        let mut graph = Some(graph);
        #[allow(unused_mut)]
        let mut backend = None;
        #[cfg(target_os = "macos")]
        let ca_out = crate::coreaudio::device_from_uid(&out_info.id);
        #[cfg(target_os = "macos")]
        let ca_in = in_info.as_ref().and_then(|i| crate::coreaudio::device_from_uid(&i.id));
        #[cfg(target_os = "macos")]
        if same_device || input.is_none() {
            if let Some(dev) = ca_out {
                let in_ch = input.as_ref().map(|_| cfg.input_channel);
                match crate::coreaudio::Duplex::start(dev, rate, buffer, graph.take().unwrap(), in_ch, &outputs) {
                    Ok(d) => {
                        backend = Some(Backend::Duplex(d));
                        backend_name = "coreaudio-duplex".into();
                    }
                    Err((e, g)) => {
                        self.emit(Event::StreamError { message: format!("duplex backend unavailable ({e}); using separate streams") });
                        graph = Some(g);
                    }
                }
            }
        }
        if backend.is_none() {
            let g = graph.take().expect("graph");
            let (reader, side) = match &input {
                Some(dev) => {
                    drift = !same_device;
                    let target = if same_device { 0 } else { buffer as usize / 2 + 32 };
                    let (w, r, stats) = bridge(16384, target, drift);
                    bridge_stats = Some(stats);
                    (Some(r), Some(InputSide { device: dev, channel: cfg.input_channel, writer: w }))
                }
                None => (None, None),
            };
            let parts = OutputParts {
                graph: g,
                reader,
                channels: outputs.clone(),
                #[cfg(target_os = "macos")]
                workgroup: ca_out.and_then(crate::coreaudio::Workgroup::of),
            };
            let streams = cpal_backend::start(&output, side, rate, buffer, parts, fault_tx).map_err(EngineError::Device)?;
            backend = Some(Backend::Cpal(streams));
        }

        device::set_asio_open(host.id().to_string() == "asio");
        let active = ActiveConfig {
            host: host.id().to_string(),
            input: in_info.as_ref().map(|i| DeviceRef { id: i.id.clone(), name: i.name.clone(), channels: i.input_channels }),
            input_channel: cfg.input_channel,
            output: DeviceRef { id: out_info.id.clone(), name: out_info.name.clone(), channels: out_info.output_channels },
            output_channels: outputs,
            sample_rate: rate,
            buffer_size: buffer,
            backend: backend_name,
            drift_correction: drift,
        };
        self.run = Some(Running {
            rack,
            backend,
            active: active.clone(),
            request: cfg,
            _tuner: tuner,
            bridge: bridge_stats,
            faults: fault_rx,
            measured_ms: None,
            #[cfg(target_os = "macos")]
            ca_devices: (ca_in, ca_out),
            last_callbacks: 0,
            last_progress: Instant::now(),
            stalled: false,
            xruns_reported: 0,
            xruns_at: Instant::now(),
        });
        self.keys.connect(notes);
        self.emit(Event::Started { config: active.clone() });
        Ok(active)
    }

    fn latency(&self) -> Option<LatencyReport> {
        let r = self.run.as_ref()?;
        let sr = r.active.sample_rate as f64;
        let n = r.active.buffer_size as f64;
        let ms = |frames: f64| frames / sr * 1000.0;
        #[allow(unused_mut)]
        let (mut input, mut output) = (None, None);
        if let Some(Backend::Cpal(s)) = &r.backend {
            if r.active.input.is_some() {
                let v = s.stats.input_latency_ms.load() as f64 - ms(n);
                input = Some(DirectionLatencyReport {
                    device_ms: v.max(0.0),
                    #[cfg(target_os = "macos")]
                    coreaudio: None,
                });
            }
            output = Some(DirectionLatencyReport {
                device_ms: (s.stats.output_latency_ms.load() as f64 - ms(n)).max(0.0),
                #[cfg(target_os = "macos")]
                coreaudio: None,
            });
        }
        #[cfg(target_os = "macos")]
        {
            let (ci, co) = r.ca_devices;
            if r.active.input.is_some() {
                if let Some(l) = ci.and_then(|d| crate::coreaudio::latency(d, true)) {
                    input = Some(DirectionLatencyReport { device_ms: ms(l.extra_frames() as f64), coreaudio: Some(l) });
                }
            }
            if let Some(l) = co.and_then(|d| crate::coreaudio::latency(d, false)) {
                output = Some(DirectionLatencyReport { device_ms: ms(l.extra_frames() as f64), coreaudio: Some(l) });
            }
        }
        let bridge_ms = r.bridge.as_ref().map_or(0.0, |b| ms((b.fill.load() as f64 - n).max(0.0)));
        let dsp_ms = ms(r.rack.report().latency_samples as f64);
        let buffer_ms = ms(if r.active.input.is_some() { 2.0 * n } else { n });
        let estimated = buffer_ms + bridge_ms + dsp_ms + input.as_ref().map_or(0.0, |d| d.device_ms) + output.as_ref().map_or(0.0, |d| d.device_ms);
        Some(LatencyReport {
            sample_rate: r.active.sample_rate,
            buffer_size: r.active.buffer_size,
            buffer_ms,
            input,
            output,
            bridge_ms,
            dsp_ms,
            estimated_ms: estimated,
            measured_ms: r.measured_ms,
        })
    }

    fn watch(&mut self) {
        let Some(r) = self.run.as_mut() else {
            if let Some((cfg, dev)) = self.lost.clone() {
                if cfg.auto_restart.unwrap_or(true) && device_present(&cfg, &dev) {
                    self.emit(Event::DeviceReturned { device: dev.clone() });
                    match self.start(cfg.clone()) {
                        Ok(c) => self.emit(Event::Restarted { config: c }),
                        Err(e) => {
                            self.lost = Some((cfg, dev));
                            self.emit(Event::RestartFailed { message: e.to_string() });
                        }
                    }
                }
            }
            return;
        };
        let mut lost = None;
        let mut invalid = None;
        while let Ok(f) = r.faults.try_recv() {
            match f {
                StreamFault::Lost(m) => lost = Some(m),
                StreamFault::Invalidated(m) => invalid = Some(m),
                StreamFault::Xrun => {}
                StreamFault::Other(m) => {
                    let _ = self.events.try_send(Event::StreamError { message: m });
                }
            }
        }
        #[cfg(target_os = "macos")]
        if let Some(Backend::Duplex(_)) = &r.backend {
            if let Some(dev) = r.ca_devices.1 {
                if !crate::coreaudio::is_alive(dev) {
                    lost = Some("device disconnected".into());
                } else if crate::coreaudio::nominal_rate(dev).is_some_and(|x| (x - r.active.sample_rate as f64).abs() > 0.5) {
                    invalid = Some("device sample rate changed".into());
                }
            }
        }
        let callbacks = r.rack.shared.meters.callbacks.load(Ordering::Relaxed);
        if callbacks != r.last_callbacks {
            r.last_callbacks = callbacks;
            r.last_progress = Instant::now();
            r.stalled = false;
        } else if !r.stalled && r.last_progress.elapsed() > Duration::from_millis(1500) {
            r.stalled = true;
            let _ = self.events.try_send(Event::StreamError { message: "audio callbacks stopped".into() });
        }
        let d = r.dropouts();
        if d.total > r.xruns_reported && r.xruns_at.elapsed() >= Duration::from_secs(1) {
            r.xruns_reported = d.total;
            r.xruns_at = Instant::now();
            let _ = self.events.try_send(Event::Xruns { total: d.total, dropouts: d });
        }
        if let Some(m) = lost {
            let cfg = r.request.clone();
            let dev = r.active.output.id.clone();
            let dev = if !device_present(&cfg, &dev) { dev } else { r.active.input.as_ref().map(|i| i.id.clone()).unwrap_or(dev) };
            self.stop(Some(m.clone()));
            self.emit(Event::DeviceLost { device: dev.clone(), message: m });
            self.lost = Some((cfg, dev));
        } else if let Some(m) = invalid {
            let cfg = r.request.clone();
            self.emit(Event::StreamInvalidated { message: m });
            let mut cfg2 = cfg.clone();
            cfg2.sample_rate = None;
            match self.start(if cfg.sample_rate.is_some() { cfg.clone() } else { cfg2 }) {
                Ok(c) => self.emit(Event::Restarted { config: c }),
                Err(e) => {
                    self.emit(Event::RestartFailed { message: e.to_string() });
                    self.lost = Some((cfg, String::new()));
                }
            }
        }
    }
}

fn device_present(cfg: &StreamConfig, id: &str) -> bool {
    let Ok(host) = device::host_by_name(cfg.host.as_deref()) else { return false };
    if id.is_empty() {
        return host.default_output_device().is_some();
    }
    device::find_device(&host, id).is_some()
}

/// The engine. Cheap to share (`Send + Sync`); every method is safe to call from any non-audio thread.
pub struct Engine {
    inner: Arc<Mutex<Inner>>,
    keys: Arc<KeysInput>,
    events: Receiver<Event>,
    stop: Arc<AtomicBool>,
    watcher: Option<JoinHandle<()>>,
}

impl Default for Engine {
    fn default() -> Self {
        Self::new()
    }
}

impl Engine {
    pub fn new() -> Engine {
        Engine::with_factory(default_factory())
    }

    /// Uses `factory` to create `Dsp { family }` blocks (e.g. `rig_dsp::create`).
    pub fn with_factory(factory: DspFactory) -> Engine {
        let (tx, rx) = crossbeam_channel::bounded(256);
        let keys = Arc::new(KeysInput::default());
        let inner = Arc::new(Mutex::new(Inner {
            keys: keys.clone(),
            factory,
            spec: ChainSpec::default(),
            run: None,
            tuner_on: false,
            a4: 440.0,
            player: PlayerSetup { audio: None, stems: None, path: None, playing: false, looping: true, mode: PlayerMode::ChainInput, gain_db: 0.0 },
            lost: None,
            known_devices: Vec::new(),
            events: tx,
        }));
        let stop = Arc::new(AtomicBool::new(false));
        let watcher = spawn_watcher(Arc::downgrade(&inner), stop.clone());
        Engine { inner, keys, events: rx, stop, watcher: Some(watcher) }
    }

    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Event stream (device lost/returned, restarts, xruns, device list changes).
    pub fn events(&self) -> Receiver<Event> {
        self.events.clone()
    }

    pub fn hosts() -> Vec<HostInfo> {
        device::hosts()
    }

    pub fn devices(host: Option<&str>) -> Result<Vec<DeviceInfo>, EngineError> {
        device::devices(host).map_err(EngineError::Device)
    }

    pub fn start(&self, config: StreamConfig) -> Result<ActiveConfig, EngineError> {
        self.lock().start(config)
    }

    pub fn stop(&self) {
        let mut g = self.lock();
        g.lost = None;
        g.stop(None);
    }

    pub fn is_running(&self) -> bool {
        self.lock().run.is_some()
    }

    pub fn config(&self) -> Option<ActiveConfig> {
        self.lock().run.as_ref().map(|r| r.active.clone())
    }

    /// Replaces the chain. Blocks whose id and source are unchanged keep their state; new models and IRs
    /// are loaded on this thread (call it from a worker, not the UI thread). Works while stopped too.
    pub fn set_chain(&self, spec: ChainSpec) -> Result<ChainReport, EngineError> {
        let mut g = self.lock();
        let report = match g.run.as_mut() {
            Some(r) => r.rack.set_chain(&spec)?,
            None => {
                let (mut rack, graph) = Rack::new(48000.0, 256, g.factory.clone());
                let rep = rack.set_chain(&spec)?;
                drop(graph);
                rep
            }
        };
        g.spec = spec;
        Ok(report)
    }

    pub fn chain(&self) -> ChainSpec {
        let g = self.lock();
        match &g.run {
            Some(r) => r.rack.spec().clone(),
            None => g.spec.clone(),
        }
    }

    pub fn chain_report(&self) -> Option<ChainReport> {
        self.lock().run.as_ref().map(|r| r.rack.report())
    }

    /// Where keyboards send their notes. Never waits for a chain that is loading.
    pub fn keys(&self) -> &Arc<KeysInput> {
        &self.keys
    }

    pub fn set_place(&self, layer: &str, place: rig_keys::Place) -> Result<(), EngineError> {
        let mut g = self.lock();
        if let Some(r) = g.run.as_mut() {
            r.rack.set_place(layer, place)?;
            g.spec = g.run.as_ref().unwrap().rack.spec().clone();
            return Ok(());
        }
        let l = g.spec.keys.iter_mut().flat_map(|k| k.layers.iter_mut()).find(|l| l.id == layer);
        l.ok_or_else(|| EngineError::Rack(RackError::UnknownBlock(layer.into())))?.zone = place;
        Ok(())
    }

    /// Sets a parameter (block units). Smoothing happens inside the block.
    pub fn set_param(&self, block_id: &str, index: usize, value: f32) -> Result<(), EngineError> {
        let mut g = self.lock();
        if let Some(r) = g.run.as_mut() {
            r.rack.set_param(block_id, index, value)?;
            g.spec = g.run.as_ref().unwrap().rack.spec().clone();
            return Ok(());
        }
        if let Some(l) = g.spec.keys.iter_mut().flat_map(|k| k.layers.iter_mut()).find(|l| l.id == block_id) {
            if let Some(p) = l.params.get_mut(index) {
                *p = value;
            }
            return Ok(());
        }
        let b = find_block(&mut g.spec, block_id)?;
        if b.params.len() <= index {
            b.params.resize(index + 1, value);
        }
        b.params[index] = value;
        Ok(())
    }

    /// Bypass with a click-free crossfade (delay/reverb tails ring out when the block has trails on).
    pub fn set_bypass(&self, block_id: &str, bypassed: bool) -> Result<(), EngineError> {
        let mut g = self.lock();
        if let Some(r) = g.run.as_mut() {
            r.rack.set_enabled(block_id, !bypassed)?;
            g.spec = g.run.as_ref().unwrap().rack.spec().clone();
            return Ok(());
        }
        find_block(&mut g.spec, block_id)?.enabled = !bypassed;
        Ok(())
    }

    pub fn set_input_gain_db(&self, db: f32) -> Result<(), EngineError> {
        let mut g = self.lock();
        g.spec.input_gain_db = db;
        if let Some(r) = g.run.as_mut() {
            r.rack.set_input_gain_db(db)?;
        }
        Ok(())
    }

    pub fn set_master_db(&self, db: f32) -> Result<(), EngineError> {
        let mut g = self.lock();
        g.spec.master_db = db;
        if let Some(r) = g.run.as_mut() {
            r.rack.set_master_db(db)?;
        }
        Ok(())
    }

    /// Peak (since the previous call), RMS, clip flags, per-block CPU. Poll at 30-60 Hz.
    pub fn meters(&self) -> Option<EngineMeters> {
        let g = self.lock();
        let r = g.run.as_ref()?;
        let b = r.bridge.as_ref();
        let dropouts = r.dropouts();
        Some(EngineMeters {
            meters: r.rack.meters(),
            xruns: dropouts.total,
            dropouts,
            io_thread: r.io_thread(),
            bridge_underruns: b.map_or(0, |b| b.underruns.load(Ordering::Relaxed)),
            bridge_overruns: b.map_or(0, |b| b.overruns.load(Ordering::Relaxed)),
            drift_ratio: b.map_or(1.0, |b| b.ratio.load()),
        })
    }

    /// Peak level of each input channel since the last call. Empty without an input.
    pub fn input_peaks(&self) -> Vec<f32> {
        let g = self.lock();
        let Some(r) = g.run.as_ref() else { return Vec::new() };
        let n = r.active.input.as_ref().map_or(0, |i| i.channels as usize);
        match &r.backend {
            #[cfg(target_os = "macos")]
            Some(Backend::Duplex(d)) => d.stats.inputs.take(n),
            Some(Backend::Cpal(c)) => c.stats.inputs.take(n),
            None => Vec::new(),
        }
    }

    pub fn clear_clips(&self) {
        if let Some(r) = self.lock().run.as_ref() {
            r.rack.shared.meters.clear_clips();
        }
    }

    pub fn set_tuner(&self, on: bool) {
        let mut g = self.lock();
        g.tuner_on = on;
        if let Some(r) = g.run.as_ref() {
            r.rack.shared.tuner.enabled.store(on, Ordering::Relaxed);
        }
    }

    pub fn set_tuner_reference(&self, a4_hz: f32) {
        let mut g = self.lock();
        g.a4 = a4_hz.clamp(400.0, 480.0);
        if let Some(r) = g.run.as_ref() {
            r.rack.shared.tuner.a4.store(g.a4);
        }
    }

    pub fn tuner(&self) -> Option<TunerReading> {
        let g = self.lock();
        let r = g.run.as_ref()?;
        let reading = *r.rack.shared.tuner.reading.lock().unwrap();
        reading
    }

    /// Decodes a file (wav/flac/mp3/aac/ogg) for the player. Decoding happens on this thread.
    pub fn player_load(&self, path: &Path) -> Result<PlayerStatus, EngineError> {
        let audio = Arc::new(decode_file(path).map_err(EngineError::Io)?);
        let mut g = self.lock();
        let rate = g.run.as_ref().map(|r| r.active.sample_rate);
        if let Some(rate) = rate {
            let clip = Clip::from_decoded(&audio, rate as f32);
            g.running()?.rack.player(PlayerCmd::Load(Box::new(clip)))?;
        }
        g.player.stems = None;
        g.player.audio = Some(audio);
        g.player.path = Some(path.display().to_string());
        g.player.playing = false;
        drop(g);
        Ok(self.player_status())
    }

    pub fn player_load_stems(&self, dir: &Path, start: f64, end: f64, levels: [f32; 11]) -> Result<(), EngineError> {
        validate_levels(&levels)?;
        let rate = self.config().ok_or(EngineError::NotRunning)?.sample_rate;
        let clip = Clip::from_stems(dir, start, end, rate as f32, levels).map_err(EngineError::Io)?;
        let mut g = self.lock();
        if g.running()?.active.sample_rate != rate { return Err(EngineError::Device("오디오 장치가 바뀌었어요".into())); }
        g.running()?.rack.player(PlayerCmd::Load(Box::new(clip)))?;
        g.player.stems = Some((dir.to_owned(), start, end, levels));
        g.player.audio = None;
        g.player.path = Some(dir.display().to_string());
        g.player.playing = false;
        Ok(())
    }

    pub fn player_stem_levels(&self, dir: &Path, levels: [f32; 11]) -> Result<(), EngineError> {
        validate_levels(&levels)?;
        let mut g = self.lock();
        if !g.player.stems.as_ref().is_some_and(|s| s.0 == dir) {
            return Err(EngineError::Io("다른 음원이 열려 있어요".into()));
        }
        g.running()?.rack.player(PlayerCmd::StemLevels(levels))?;
        if let Some(s) = &mut g.player.stems { s.3 = levels; }
        Ok(())
    }

    pub fn player_unload(&self) -> Result<(), EngineError> {
        let mut g = self.lock();
        g.player.audio = None;
        g.player.stems = None;
        g.player.path = None;
        g.player.playing = false;
        if let Some(r) = g.run.as_mut() {
            r.rack.player(PlayerCmd::Unload)?;
        }
        Ok(())
    }

    fn player_cmd(&self, update: impl FnOnce(&mut PlayerSetup), cmd: PlayerCmd) -> Result<(), EngineError> {
        let mut g = self.lock();
        update(&mut g.player);
        if let Some(r) = g.run.as_mut() {
            r.rack.player(cmd)?;
        }
        Ok(())
    }

    pub fn player_play(&self, on: bool) -> Result<(), EngineError> {
        self.player_cmd(|p| p.playing = on, PlayerCmd::Play(on))
    }

    pub fn player_seek(&self, seconds: f64) -> Result<(), EngineError> {
        let rate = self.config().map_or(48000, |c| c.sample_rate) as f64;
        self.player_cmd(|_| {}, PlayerCmd::Seek((seconds.max(0.0) * rate) as usize))
    }

    pub fn player_set_mode(&self, mode: PlayerMode) -> Result<(), EngineError> {
        self.player_cmd(|p| p.mode = mode, PlayerCmd::Mode(mode))
    }

    pub fn player_set_gain_db(&self, db: f32) -> Result<(), EngineError> {
        self.player_cmd(|p| p.gain_db = db, PlayerCmd::GainDb(db))
    }

    pub fn player_set_looping(&self, on: bool) -> Result<(), EngineError> {
        self.player_cmd(|p| p.looping = on, PlayerCmd::Looping(on))
    }

    pub fn player_status(&self) -> PlayerStatus {
        let g = self.lock();
        let p = &g.player;
        let (pos, playing, rate) = match g.run.as_ref() {
            Some(r) => (
                r.rack.shared.player_pos.load(Ordering::Relaxed) as f64,
                r.rack.shared.player_playing.load(Ordering::Relaxed),
                r.active.sample_rate as f64,
            ),
            None => (0.0, false, 48000.0),
        };
        PlayerStatus {
            loaded: p.audio.is_some() || p.stems.is_some(),
            path: p.path.clone(),
            playing,
            looping: p.looping,
            mode: p.mode,
            gain_db: p.gain_db,
            position_s: pos / rate,
            duration_s: p.audio.as_ref().map_or_else(|| p.stems.as_ref().map_or(0., |s| s.2 - s.1), |a| a.frames() as f64 / a.sample_rate as f64),
        }
    }

    /// Breakdown of the expected round trip; includes the last loopback measurement if one was made.
    pub fn latency(&self) -> Option<LatencyReport> {
        self.lock().latency()
    }

    /// Plays chirps on the output and finds them on the input (connect output to input with a cable, or
    /// hold a mic near the speaker). The chain is muted while it runs (~2 s). `level` is the chirp peak (0..1).
    pub fn measure_latency(&self, level: f32) -> Result<LatencyReport, EngineError> {
        {
            let mut g = self.lock();
            let r = g.running()?;
            if r.active.input.is_none() {
                return Err(EngineError::Measurement("no input device".into()));
            }
            r.rack.start_probe(level.clamp(0.001, 1.0))?;
        }
        let start = Instant::now();
        loop {
            std::thread::sleep(Duration::from_millis(50));
            let mut g = self.lock();
            let r = g.running()?;
            if let Some(p) = r.rack.take_probe() {
                let sr = r.active.sample_rate as f64;
                drop(g);
                let lag = p.analyze().map_err(EngineError::Measurement)?;
                let mut g = self.lock();
                let r = g.running()?;
                r.measured_ms = Some(lag as f64 / sr * 1000.0);
                return g.latency().ok_or(EngineError::NotRunning);
            }
            if start.elapsed() > Duration::from_secs(6) {
                return Err(EngineError::Measurement("probe did not finish (are audio callbacks running?)".into()));
            }
        }
    }
}

impl Drop for Engine {
    fn drop(&mut self) {
        self.stop.store(true, Ordering::Relaxed);
        if let Some(h) = self.watcher.take() {
            let _ = h.join();
        }
        self.lock().stop(None);
    }
}

fn find_block<'a>(spec: &'a mut ChainSpec, id: &str) -> Result<&'a mut crate::spec::BlockSpec, EngineError> {
    spec.pre
        .iter_mut()
        .chain(spec.amp.iter_mut())
        .chain(spec.cab.iter_mut())
        .chain(spec.post.iter_mut())
        .find(|b| b.id == id)
        .ok_or_else(|| EngineError::Rack(RackError::UnknownBlock(id.into())))
}

fn spawn_watcher(inner: Weak<Mutex<Inner>>, stop: Arc<AtomicBool>) -> JoinHandle<()> {
    std::thread::Builder::new()
        .name("rig-watcher".into())
        .spawn(move || {
            let mut tick = 0u32;
            while !stop.load(Ordering::Relaxed) {
                std::thread::sleep(Duration::from_millis(250));
                tick = tick.wrapping_add(1);
                let Some(inner) = inner.upgrade() else { break };
                let mut g = inner.lock().unwrap_or_else(|e| e.into_inner());
                g.watch();
                if tick % 8 == 0 {
                    let mut ids = device::device_ids(g.run.as_ref().and_then(|r| r.request.host.as_deref()));
                    ids.sort();
                    if !g.known_devices.is_empty() && ids != g.known_devices {
                        g.emit(Event::DevicesChanged);
                    }
                    g.known_devices = ids;
                }
            }
        })
        .expect("spawn watcher thread")
}

fn validate_levels(levels: &[f32; 11]) -> Result<(), EngineError> {
    if levels.iter().all(|v| v.is_finite() && (0.0..=2.0).contains(v)) { Ok(()) }
    else { Err(EngineError::Io("트랙 음량 범위를 확인해 주세요".into())) }
}
