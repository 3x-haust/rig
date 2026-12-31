//! Rust half of the UI ↔ engine contract (src/engine/contract.ts mirrors every type here).
//!
//! `RealEngine` wraps `rig_audio::Engine`; `FakeEngine` is used when `RIG_FAKE_ENGINE` is set.

mod fake;
mod real;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use rig_audio::rig_keys::{Event as KeyEvent, KeysSpec, Place};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager, State};

pub use fake::FakeEngine;
pub use real::RealEngine;
pub(crate) use real::reference_chain;

pub const EVENT_FRAME: &str = "engine://frame";
pub const EVENT_ENGINE: &str = "engine://event";

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct ChainSpec {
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
    pub fn blocks(&self) -> impl Iterator<Item = &BlockSpec> {
        self.pre.iter().chain(self.amp.iter()).chain(self.cab.iter()).chain(self.post.iter())
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockSpec {
    pub id: String,
    #[serde(flatten)]
    pub kind: BlockKind,
    #[serde(default)]
    pub params: Vec<f32>,
    #[serde(default = "yes")]
    pub enabled: bool,
    #[serde(default)]
    pub trails: Option<bool>,
}

fn yes() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum BlockKind {
    Dsp {
        family: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pedal: Option<serde_json::Value>,
    },
    #[serde(rename_all = "camelCase")]
    Model {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        json: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        path: Option<PathBuf>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        slim: Option<f32>,
        #[serde(default = "yes")]
        normalize: bool,
    },
    #[serde(rename_all = "camelCase")]
    Ir {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        path: Option<PathBuf>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        samples: Option<IrSamples>,
        #[serde(default = "yes")]
        normalize: bool,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct IrSamples {
    pub sample_rate: f32,
    pub channels: Vec<Vec<f32>>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelParam {
    pub name: String,
    pub default: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub format: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub architecture: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub sample_rate: Option<f32>,
    pub params: Vec<ModelParam>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct IrReport {
    pub channels: usize,
    pub source_rate: f32,
    pub frames: usize,
    pub gain_db: f32,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockReport {
    pub id: String,
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub reused: bool,
    pub latency_samples: usize,
    pub tail_samples: usize,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub model: Option<ModelInfo>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub ir: Option<IrReport>,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ChainReport {
    pub blocks: Vec<BlockReport>,
    pub latency_samples: usize,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub id: String,
    pub name: String,
    pub default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    pub id: String,
    pub name: String,
    pub host: String,
    pub input_channels: u16,
    pub output_channels: u16,
    pub sample_rates: Vec<u32>,
    pub default_sample_rate: Option<u32>,
    pub buffer_sizes: Vec<u32>,
    pub default_input: bool,
    pub default_output: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub built_in: Option<bool>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct StreamConfig {
    pub host: Option<String>,
    pub input_device: Option<String>,
    pub no_input: bool,
    pub input_channel: u16,
    pub output_device: Option<String>,
    pub output_channels: Vec<u16>,
    pub sample_rate: Option<u32>,
    pub buffer_size: Option<u32>,
    pub auto_restart: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRef {
    pub id: String,
    pub name: String,
    pub channels: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveConfig {
    pub host: String,
    pub input: Option<DeviceRef>,
    pub input_channel: u16,
    pub output: DeviceRef,
    pub output_channels: Vec<u16>,
    pub sample_rate: u32,
    pub buffer_size: u32,
    pub backend: String,
    pub drift_correction: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LatencyReport {
    pub input_ms: f32,
    pub output_ms: f32,
    pub process_ms: f32,
    pub total_ms: f32,
    pub measured_ms: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub device_ms: Option<f32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rig_ms: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct EngineStatus {
    pub running: bool,
    pub config: Option<ActiveConfig>,
    pub latency: Option<LatencyReport>,
    pub fake: bool,
    pub mic_permission: String,
}

#[derive(Debug, Clone, Copy, Default, Serialize)]
pub struct LevelReading {
    pub peak: f32,
    pub rms: f32,
    pub clip: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TunerReading {
    pub hz: f32,
    pub midi: i32,
    pub note: String,
    pub octave: i32,
    pub cents: f32,
    pub clarity: f32,
}

impl TunerReading {
    pub fn from_hz(hz: f32, a4: f32, clarity: f32) -> TunerReading {
        const NAMES: [&str; 12] = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
        let midi_f = 69.0 + 12.0 * (hz / a4).log2();
        let midi = midi_f.round() as i32;
        TunerReading {
            hz,
            midi,
            note: NAMES[midi.rem_euclid(12) as usize].to_string(),
            octave: midi.div_euclid(12) - 1,
            cents: (midi_f - midi as f32) * 100.0,
            clarity,
        }
    }
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerState {
    pub loaded: Option<String>,
    pub playing: bool,
    pub position_sec: f32,
    pub length_sec: f32,
    #[serde(rename = "loop")]
    pub looping: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BlockLoad {
    pub id: String,
    pub load: f32,
}

/// Dropouts by cause: processing too slow for the buffer, the device or system missing a cycle, or the
/// hand-off between two different input and output devices.
#[derive(Debug, Clone, Copy, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Dropouts {
    pub cpu: u64,
    pub device: u64,
    pub bridge: u64,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Frame {
    pub input: LevelReading,
    pub output: LevelReading,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub channels: Option<Vec<f32>>,
    pub dsp_load: f32,
    pub dsp_max_load: f32,
    pub xruns: u64,
    pub dropouts: Dropouts,
    pub blocks: Vec<BlockLoad>,
    pub tuner: Option<TunerReading>,
    pub player: Option<PlayerState>,
    pub beat: Option<u32>,
    /// Keys held down now, as MIDI notes.
    pub keys: Vec<u8>,
    pub pedal: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", rename_all = "camelCase", rename_all_fields = "camelCase")]
pub enum EngineEvent {
    DeviceLost { device: String },
    DeviceBack { device: String },
    Fallback { message: String },
    RateChanged { sample_rate: u32 },
    Error { message: String },
    LatencyMeasured {
        ms: Option<f32>,
        #[serde(skip_serializing_if = "Option::is_none")]
        error: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Accent {
    Accent,
    Normal,
    Mute,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ClickSound {
    Click,
    Wood,
    Hat,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MetronomeSettings {
    pub on: bool,
    pub bpm: f32,
    pub beats: u32,
    pub unit: u32,
    pub accents: Vec<Accent>,
    pub sound: ClickSound,
    pub volume_db: f32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum PlayerMode {
    ChainInput,
    Backing,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum PlayerCommand {
    LoadStems { path: String, start: f64, end: f64, levels: [f32; 11] },
    StemLevels { path: String, levels: [f32; 11] },
    Load { path: String },
    Play,
    Stop,
    Seek { seconds: f64 },
    Loop { on: bool },
    Mode { mode: PlayerMode },
    Gain { db: f32 },
}

/// A key, pedal or wheel moved on screen or on the computer keyboard.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(tag = "op", rename_all = "camelCase")]
pub enum KeyCommand {
    On { key: u8, vel: u8 },
    Off { key: u8 },
    Pedal { on: bool },
    Bend { semis: f32 },
    Wheel { value: f32 },
    Release,
}

impl From<KeyCommand> for KeyEvent {
    fn from(c: KeyCommand) -> KeyEvent {
        match c {
            KeyCommand::On { key, vel } => KeyEvent::On(key.min(127), vel.clamp(1, 127)),
            KeyCommand::Off { key } => KeyEvent::Off(key.min(127)),
            KeyCommand::Pedal { on } => KeyEvent::Pedal(on),
            KeyCommand::Bend { semis } => KeyEvent::Bend(semis.clamp(-12.0, 12.0)),
            KeyCommand::Wheel { value } => KeyEvent::Wheel(value.clamp(0.0, 1.0)),
            KeyCommand::Release => KeyEvent::Release,
        }
    }
}

pub type EventSink = Arc<dyn Fn(EngineEvent) + Send + Sync>;

pub trait EngineApi: Send + Sync {
    fn hosts(&self) -> Vec<HostInfo>;
    fn devices(&self, host: Option<&str>) -> Result<Vec<DeviceInfo>, String>;
    fn start(&self, config: StreamConfig) -> Result<ActiveConfig, String>;
    fn stop(&self) -> Result<(), String>;
    fn status(&self) -> EngineStatus;
    fn set_chain(&self, spec: ChainSpec) -> Result<ChainReport, String>;
    fn set_param(&self, id: &str, index: usize, value: f32) -> Result<(), String>;
    fn set_bypass(&self, id: &str, enabled: bool) -> Result<(), String>;
    fn set_input_gain(&self, db: f32) -> Result<(), String>;
    fn set_master(&self, db: f32) -> Result<(), String>;
    fn set_mute(&self, muted: bool) -> Result<(), String>;
    fn clear_clips(&self);
    fn tuner(&self, on: bool, a4: f32) -> Result<(), String>;
    fn test_tone(&self) -> Result<(), String>;
    fn measure_latency(&self) -> Result<(), String>;
    fn metronome(&self, settings: MetronomeSettings) -> Result<(), String>;
    fn player(&self, cmd: PlayerCommand) -> Result<PlayerState, String>;
    fn open_driver_panel(&self) -> Result<(), String>;
    fn key(&self, event: KeyEvent);
    fn set_layer(&self, id: &str, place: Place) -> Result<(), String>;
    fn poll_frame(&self) -> Frame;
    fn set_event_sink(&self, sink: EventSink);
    fn is_fake(&self) -> bool {
        false
    }
    fn debug_event(&self, _kind: &str) -> Result<(), String> {
        Err("not supported".into())
    }
}

pub struct Engine {
    api: Arc<dyn EngineApi>,
    frames: Arc<AtomicBool>,
}

impl Engine {
    pub fn new(api: Arc<dyn EngineApi>) -> Engine {
        Engine { api, frames: Arc::new(AtomicBool::new(true)) }
    }

    pub fn api(&self) -> &Arc<dyn EngineApi> {
        &self.api
    }

    pub fn attach(&self, app: &AppHandle) {
        if let Ok(dir) = app.path().resource_dir() {
            let _ = real::PIANO.set(dir.join("media/piano.rigkeys"));
        }
        let sink_app = app.clone();
        self.api.set_event_sink(Arc::new(move |e| {
            let _ = sink_app.emit(EVENT_ENGINE, e);
        }));
        let api = self.api.clone();
        let frames = self.frames.clone();
        let app = app.clone();
        thread::Builder::new()
            .name("rig-frames".into())
            .spawn(move || pump(app, api, frames))
            .expect("frame thread");
    }
}

fn pump(app: AppHandle, api: Arc<dyn EngineApi>, frames: Arc<AtomicBool>) {
    let period = Duration::from_micros(16_667);
    let mut next = Instant::now();
    let mut hidden = false;
    let mut checked = Instant::now();
    loop {
        next += period;
        let now = Instant::now();
        if next > now {
            thread::sleep(next - now);
        } else {
            next = now;
        }
        if checked.elapsed() > Duration::from_millis(500) {
            checked = Instant::now();
            hidden = app
                .get_webview_window("main")
                .map(|w| w.is_minimized().unwrap_or(false) || !w.is_visible().unwrap_or(true))
                .unwrap_or(false);
        }
        let frame = api.poll_frame();
        if frames.load(Ordering::Relaxed) && !hidden {
            let _ = app.emit(EVENT_FRAME, frame);
        }
    }
}

type Res<T> = Result<T, String>;

#[tauri::command]
pub fn engine_hosts(engine: State<'_, Engine>) -> Vec<HostInfo> {
    engine.api.hosts()
}

#[tauri::command]
pub async fn engine_devices(engine: State<'_, Engine>, host: Option<String>) -> Res<Vec<DeviceInfo>> {
    let api = engine.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.devices(host.as_deref())).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn engine_start(engine: State<'_, Engine>, config: StreamConfig) -> Res<ActiveConfig> {
    let api = engine.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.start(config)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn engine_stop(engine: State<'_, Engine>) -> Res<()> {
    engine.api.stop()
}

#[tauri::command]
pub fn engine_status(engine: State<'_, Engine>) -> EngineStatus {
    engine.api.status()
}

#[tauri::command]
pub async fn engine_set_chain(engine: State<'_, Engine>, spec: ChainSpec) -> Res<ChainReport> {
    let api = engine.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.set_chain(spec)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn engine_set_param(engine: State<'_, Engine>, id: String, index: usize, value: f32) -> Res<()> {
    engine.api.set_param(&id, index, value)
}

#[tauri::command]
pub fn engine_set_layer(engine: State<'_, Engine>, id: String, place: Place) -> Res<()> {
    engine.api.set_layer(&id, place)
}

#[tauri::command]
pub fn engine_key(engine: State<'_, Engine>, cmd: KeyCommand) {
    engine.api.key(cmd.into())
}

#[tauri::command]
pub fn engine_set_bypass(engine: State<'_, Engine>, id: String, enabled: bool) -> Res<()> {
    engine.api.set_bypass(&id, enabled)
}

#[tauri::command]
pub fn engine_set_input_gain(engine: State<'_, Engine>, db: f32) -> Res<()> {
    engine.api.set_input_gain(db)
}

#[tauri::command]
pub fn engine_set_master(engine: State<'_, Engine>, db: f32) -> Res<()> {
    engine.api.set_master(db)
}

#[tauri::command]
pub fn engine_set_mute(engine: State<'_, Engine>, muted: bool) -> Res<()> {
    engine.api.set_mute(muted)
}

#[tauri::command]
pub fn engine_clear_clips(engine: State<'_, Engine>) {
    engine.api.clear_clips()
}

#[tauri::command]
pub fn engine_tuner(engine: State<'_, Engine>, on: bool, a4: f32) -> Res<()> {
    engine.api.tuner(on, a4)
}

#[tauri::command]
pub fn engine_test_tone(engine: State<'_, Engine>) -> Res<()> {
    engine.api.test_tone()
}

#[tauri::command]
pub fn engine_measure_latency(engine: State<'_, Engine>) -> Res<()> {
    engine.api.measure_latency()
}

#[tauri::command]
pub fn engine_metronome(engine: State<'_, Engine>, settings: MetronomeSettings) -> Res<()> {
    engine.api.metronome(settings)
}

#[tauri::command]
pub async fn engine_player(engine: State<'_, Engine>, cmd: PlayerCommand) -> Res<PlayerState> {
    let api = engine.api.clone();
    tauri::async_runtime::spawn_blocking(move || api.player(cmd)).await.map_err(|e| e.to_string())?
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LegacyParamDef {
    pub id: String,
    pub label: String,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    pub step: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

#[tauri::command]
pub fn engine_legacy_params(ids: Vec<String>) -> std::collections::HashMap<String, Vec<LegacyParamDef>> {
    ids.into_iter()
        .filter_map(|id| {
            let m = rig_audio::rig_dsp::pedal::legacy::model(&id)?;
            let params = m
                .params
                .iter()
                .map(|p| LegacyParamDef {
                    id: p.id.into(),
                    label: p.label.into(),
                    min: p.min,
                    max: p.max,
                    default: p.default,
                    step: p.step,
                    kind: (p.min == 0.0 && p.max == 1.0 && p.step == 1.0).then(|| "switch".into()),
                    unit: p.db.then(|| "dB".into()),
                })
                .collect();
            Some((id, params))
        })
        .collect()
}

#[tauri::command]
pub fn engine_frames(engine: State<'_, Engine>, on: bool) {
    engine.frames.store(on, Ordering::Relaxed)
}

#[tauri::command]
pub fn engine_open_driver_panel(engine: State<'_, Engine>) -> Res<()> {
    engine.api.open_driver_panel()
}

#[cfg(debug_assertions)]
#[tauri::command]
pub fn engine_debug_event(engine: State<'_, Engine>, kind: String) -> Res<()> {
    engine.api.debug_event(&kind)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn contract_shapes() {
        let spec: ChainSpec = serde_json::from_str(
            r#"{"inputGainDb":1,"pre":[{"id":"a","kind":"dsp","family":"overdrive-soft","params":[0.5],"enabled":true}],
            "amp":{"id":"amp","kind":"model","path":"/fake/a.nam","params":[]},"cab":{"id":"cab","kind":"ir","path":"/fake/c.wav","params":[80,8000,0],"enabled":false},"post":[],"masterDb":-3}"#,
        )
        .unwrap();
        assert_eq!(spec.blocks().count(), 3);
        assert!(matches!(spec.cab.as_ref().unwrap().kind, BlockKind::Ir { .. }));
        let e = serde_json::to_value(EngineEvent::LatencyMeasured { ms: Some(6.5), error: None }).unwrap();
        assert_eq!(e["type"], "latencyMeasured");
        let e = serde_json::to_value(EngineEvent::RateChanged { sample_rate: 44100 }).unwrap();
        assert_eq!(e["sampleRate"], 44100);
        let p = serde_json::to_value(PlayerState::default()).unwrap();
        assert!(p.get("loop").is_some() && p.get("positionSec").is_some());
        let cmd: PlayerCommand = serde_json::from_str(r#"{"op":"mode","mode":"chainInput"}"#).unwrap();
        assert_eq!(cmd, PlayerCommand::Mode { mode: PlayerMode::ChainInput });
        let m: MetronomeSettings = serde_json::from_str(r#"{"on":true,"bpm":120,"beats":4,"unit":4,"accents":["accent","normal","mute","normal"],"sound":"wood","volumeDb":-6}"#).unwrap();
        assert_eq!(m.sound, ClickSound::Wood);
        let spec: ChainSpec = serde_json::from_str(r#"{"keys":{"layers":[{"id":"a","instrument":"synth","params":[1],"on":true,"lo":0,"hi":59,"transpose":-12,"levelDb":-3,"pan":0,"sustain":false}]}}"#).unwrap();
        let layer = &spec.keys.as_ref().unwrap().layers[0];
        assert_eq!((layer.zone.hi, layer.zone.transpose, layer.zone.sustain), (59, -12, false));
        let back: rig_audio::ChainSpec = serde_json::from_value(serde_json::to_value(&spec).unwrap()).unwrap();
        assert_eq!(back.keys, spec.keys);
        let cmd: KeyCommand = serde_json::from_str(r#"{"op":"on","key":60,"vel":0}"#).unwrap();
        assert_eq!(KeyEvent::from(cmd), KeyEvent::On(60, 1));
    }

    #[test]
    fn fake_runs() {
        let f = FakeEngine::new();
        let devs = f.devices(None).unwrap();
        assert!(!devs.is_empty());
        let cfg = f.start(StreamConfig::default()).unwrap();
        assert_eq!(cfg.sample_rate, 48000);
        let st = serde_json::to_value(f.status()).unwrap();
        assert!(st["latency"]["totalMs"].as_f64().unwrap() > 5.0);
        let fr = serde_json::to_value(f.poll_frame()).unwrap();
        assert!(fr.get("dspLoad").is_some() && fr["tuner"].is_null());
    }
}

#[cfg(test)]
mod real_tests {
    use super::*;

    #[test]
    fn real_chain_while_stopped() {
        let e = RealEngine::new();
        let spec: ChainSpec = serde_json::from_str(
            r#"{"inputGainDb":0,"pre":[{"id":"od","kind":"dsp","family":"overdrive-soft","params":[0.5]},{"id":"b","kind":"dsp","family":"gain","params":[3]}],"post":[],"masterDb":-6}"#,
        )
        .unwrap();
        let r = e.set_chain(spec).unwrap();
        assert_eq!(r.blocks.len(), 2);
        assert!(r.blocks.iter().all(|b| b.ok));
        e.set_param("od", 0, 0.9).unwrap();
        e.set_param("b", 0, 1.0).unwrap();
        e.set_bypass("b", false).unwrap();
        assert!(!e.status().running);
        assert!(!e.hosts().is_empty());
    }
    #[test]
    fn real_pedal_from_spec() {
        let fixtures: serde_json::Value = serde_json::from_str(include_str!("../../crates/rig-dsp/tests/fixtures/cases.json")).unwrap();
        let ts9 = fixtures["specs"].as_object().unwrap().values().find(|s| s["legacy"].is_object()).cloned().unwrap();
        let n = ts9["params"].as_array().unwrap().len();
        let e = RealEngine::new();
        let spec = ChainSpec {
            pre: vec![BlockSpec { id: "p1".into(), kind: BlockKind::Dsp { family: ts9["family"].as_str().unwrap().into(), pedal: Some(ts9) }, params: vec![5.0; n], enabled: true, trails: None }],
            ..Default::default()
        };
        let r = e.set_chain(spec).unwrap();
        assert!(r.blocks[0].ok, "{:?}", r.blocks[0].error);
        e.set_param("p1", 0, 9.0).unwrap();
        e.set_bypass("p1", false).unwrap();
    }
}

#[cfg(test)]
mod real_device_tests {
    use super::*;

    #[test]
    #[ignore]
    fn real_output_only() {
        let e = RealEngine::new();
        e.set_master(-120.0).unwrap();
        let cfg = e.start(StreamConfig { no_input: true, ..Default::default() }).unwrap();
        std::thread::sleep(std::time::Duration::from_millis(400));
        let st = e.status();
        let f = e.poll_frame();
        println!("{}", serde_json::to_string(&cfg).unwrap());
        println!("{}", serde_json::to_string(&st.latency).unwrap());
        println!("dsp {} xruns {}", f.dsp_load, f.xruns);
        e.stop().unwrap();
        assert!(st.running);
    }
}
