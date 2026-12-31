use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::Arc;
use std::thread;
use std::time::Instant;

use parking_lot::Mutex;
use rig_audio::blocks::builtin;
use rig_audio::blocks::pedal::LazyModel;
use rig_audio::rig_dsp::{self, PedalMap, PedalSpec};
use rig_audio::PlayerMode as RigPlayerMode;

use super::*;

const PEDAL: &str = "pedal:";

/// Where the bundled piano samples are.
pub(super) static PIANO: std::sync::OnceLock<PathBuf> = std::sync::OnceLock::new();

type Specs = Arc<Mutex<HashMap<String, PedalSpec>>>;

/// A catalog pedal in the chain: knob values by control id and the block parameters last sent.
struct PedalBlock {
    map: PedalMap,
    ids: Vec<String>,
    values: rig_dsp::Values,
    sent: Vec<f32>,
}

/// Wraps `rig_audio::Engine`. Catalog pedals run as `rig_dsp` pedal blocks built from the `PedalSpec`
/// the UI sends; their knob values are turned into block parameters here, on the control side.
pub struct RealEngine {
    rig: Arc<rig_audio::Engine>,
    specs: Specs,
    sink: Arc<Mutex<Option<EventSink>>>,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    pedals: HashMap<String, PedalBlock>,
    master_db: f32,
    muted: bool,
    a4: f32,
    tuner: bool,
    metronome: Option<(MetronomeSettings, Instant)>,
    tone: Option<PathBuf>,
}

fn err(e: impl std::fmt::Display) -> String {
    e.to_string()
}

fn convert<A: serde::Serialize, B: serde::de::DeserializeOwned>(a: &A) -> Result<B, String> {
    serde_json::from_value(serde_json::to_value(a).map_err(err)?).map_err(err)
}

fn active(a: rig_audio::ActiveConfig) -> ActiveConfig {
    let dev = |d: rig_audio::device::DeviceRef| DeviceRef { id: d.id, name: d.name, channels: d.channels };
    ActiveConfig {
        host: a.host,
        input: a.input.map(dev),
        input_channel: a.input_channel,
        output: dev(a.output),
        output_channels: a.output_channels,
        sample_rate: a.sample_rate,
        buffer_size: a.buffer_size,
        backend: a.backend,
        drift_correction: a.drift_correction,
    }
}

fn built_in(id: &str, name: &str) -> bool {
    let s = format!("{id} {name}").to_lowercase();
    ["builtin", "built-in", "macbook", "imac", "mac mini", "mac studio", "studio display", "내장", "realtek", "speakers (", "microphone array"].iter().any(|k| s.contains(k))
}

#[cfg(target_os = "macos")]
#[link(name = "AVFoundation", kind = "framework")]
extern "C" {
    static AVMediaTypeAudio: *const objc2::runtime::AnyObject;
}

/// Waits for the answer when macOS has not asked yet. Opening the device first would hold the engine,
/// and the whole window with it, until the prompt is closed.
#[cfg(target_os = "macos")]
fn ask_for_mic() {
    use objc2::{class, msg_send};
    if mic_permission() != "unknown" {
        return;
    }
    let (tx, rx) = std::sync::mpsc::channel();
    let done = block2::RcBlock::new(move |_granted: objc2::runtime::Bool| {
        let _ = tx.send(());
    });
    let _: () = unsafe { msg_send![class!(AVCaptureDevice), requestAccessForMediaType: AVMediaTypeAudio, completionHandler: &*done] };
    let _ = rx.recv();
}

#[cfg(not(target_os = "macos"))]
fn ask_for_mic() {}

#[cfg(target_os = "macos")]
fn mic_permission() -> &'static str {
    use objc2::{class, msg_send};
    let status: isize = unsafe { msg_send![class!(AVCaptureDevice), authorizationStatusForMediaType: AVMediaTypeAudio] };
    match status {
        3 => "granted",
        1 | 2 => "denied",
        _ => "unknown",
    }
}

#[cfg(not(target_os = "macos"))]
fn mic_permission() -> &'static str {
    "unknown"
}

fn pedal_factory(specs: &Specs) -> rig_audio::blocks::DspFactory {
    let lookup = specs.clone();
    Arc::new(move |family: &str| {
        if let Some(id) = family.strip_prefix(PEDAL) {
            let spec = lookup.lock().get(id).cloned()?;
            let map = PedalMap::new(spec);
            return Some(match map.spec.capture.as_ref() {
                Some(c) => {
                    let text: Arc<str> = Arc::from(std::fs::read_to_string(&c.path).ok()?);
                    map.build_capture(Box::new(LazyModel::new(text)))
                }
                None => map.build(),
            });
        }
        rig_dsp::create(family).or_else(|| builtin(family))
    })
}

fn prepare_pedals(spec: &mut ChainSpec, specs: &Specs) -> Result<HashMap<String, PedalBlock>, String> {
    let mut pedals = HashMap::new();
    for b in spec.pre.iter_mut().chain(spec.amp.iter_mut()).chain(spec.cab.iter_mut()).chain(spec.post.iter_mut()) {
        let BlockKind::Dsp { family, pedal } = &mut b.kind else { continue };
        let Some(raw) = pedal.take() else {
            if rig_dsp::create(family).is_none() && builtin(family).is_none() {
                *family = "thru".into();
            }
            continue;
        };
        let ps: PedalSpec = serde_json::from_value(raw).map_err(err)?;
        let ids: Vec<String> = ps.params.iter().map(|d| d.id.clone()).collect();
        let values: rig_dsp::Values = ps.params.iter().enumerate().map(|(i, d)| (d.id.clone(), b.params.get(i).map(|v| *v as f64).unwrap_or(d.default))).collect();
        let key = match ps.capture.as_ref() {
            Some(c) => format!("{}|{}", ps.id, c.path),
            None => ps.id.clone(),
        };
        *family = format!("{PEDAL}{key}");
        specs.lock().insert(key, ps.clone());
        let map = PedalMap::new(ps);
        let sent = map.params(&values);
        b.params = sent.clone();
        pedals.insert(b.id.clone(), PedalBlock { map, ids, values, sent });
    }
    Ok(pedals)
}

/// Build an independent copy so matching never changes the live board or its control map.
pub(crate) fn reference_chain(mut spec: ChainSpec) -> Result<(rig_audio::ChainSpec, rig_audio::blocks::DspFactory), String> {
    let specs = Specs::default();
    prepare_pedals(&mut spec, &specs)?;
    Ok((convert(&spec)?, pedal_factory(&specs)))
}

impl RealEngine {
    pub fn new() -> RealEngine {
        let specs: Specs = Arc::new(Mutex::new(HashMap::new()));
        let factory = pedal_factory(&specs);
        let rig = Arc::new(rig_audio::Engine::with_factory(factory));
        let engine = RealEngine { rig, specs, sink: Arc::new(Mutex::new(None)), state: Mutex::new(State { a4: 440.0, ..Default::default() }) };
        engine.spawn_events();
        engine
    }

    fn emit(&self, e: EngineEvent) {
        if let Some(s) = self.sink.lock().as_ref() {
            s(e)
        }
    }

    fn spawn_events(&self) {
        let rx = self.rig.events();
        let sink = self.sink.clone();
        thread::Builder::new()
            .name("rig-events".into())
            .spawn(move || {
                for ev in rx.iter() {
                    let out = match ev {
                        rig_audio::Event::DeviceLost { device, .. } => Some(EngineEvent::DeviceLost { device }),
                        rig_audio::Event::DeviceReturned { device } => Some(EngineEvent::DeviceBack { device }),
                        rig_audio::Event::Restarted { config } => Some(EngineEvent::RateChanged { sample_rate: config.sample_rate }),
                        rig_audio::Event::RestartFailed { message } | rig_audio::Event::StreamError { message } => Some(EngineEvent::Error { message }),
                        _ => None,
                    };
                    if let (Some(e), Some(s)) = (out, sink.lock().as_ref()) {
                        s(e)
                    }
                }
            })
            .expect("event thread");
    }

    fn apply_master(&self) -> Result<(), String> {
        let st = self.state.lock();
        let db = if st.muted || st.tuner { -120.0 } else { st.master_db };
        drop(st);
        self.rig.set_master_db(db).map_err(err)
    }

    fn latency_report(&self) -> Option<LatencyReport> {
        let l = self.rig.latency()?;
        let half = (l.buffer_ms / 2.0) as f32;
        let dev_in = l.input.as_ref().map(|d| d.device_ms).unwrap_or(0.0) as f32;
        let dev_out = l.output.as_ref().map(|d| d.device_ms).unwrap_or(0.0) as f32;
        Some(LatencyReport {
            input_ms: half + dev_in,
            output_ms: half + dev_out,
            process_ms: (l.bridge_ms + l.dsp_ms) as f32,
            total_ms: l.estimated_ms as f32,
            measured_ms: l.measured_ms.map(|m| m as f32),
            device_ms: Some(dev_in + dev_out),
            rig_ms: Some((l.buffer_ms + l.bridge_ms + l.dsp_ms) as f32),
        })
    }

    fn player_state(&self) -> PlayerState {
        let p = self.rig.player_status();
        PlayerState { loaded: p.path, playing: p.playing, position_sec: p.position_s as f32, length_sec: p.duration_s as f32, looping: p.looping }
    }

    fn tone_file(&self) -> Result<PathBuf, String> {
        if let Some(p) = self.state.lock().tone.clone() {
            return Ok(p);
        }
        let rate = 48000u32;
        let n = rate as usize;
        let amp = 10f32.powf(-20.0 / 20.0);
        let mut data = Vec::with_capacity(n * 2);
        for i in 0..n {
            let t = i as f32 / rate as f32;
            let fade = (i.min(n - i) as f32 / 480.0).min(1.0);
            let v = ((2.0 * std::f32::consts::PI * 440.0 * t).sin() * amp * fade * 32767.0) as i16;
            data.extend_from_slice(&v.to_le_bytes());
        }
        let mut wav = Vec::with_capacity(44 + data.len());
        wav.extend_from_slice(b"RIFF");
        wav.extend_from_slice(&(36 + data.len() as u32).to_le_bytes());
        wav.extend_from_slice(b"WAVEfmt ");
        wav.extend_from_slice(&16u32.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&1u16.to_le_bytes());
        wav.extend_from_slice(&rate.to_le_bytes());
        wav.extend_from_slice(&(rate * 2).to_le_bytes());
        wav.extend_from_slice(&2u16.to_le_bytes());
        wav.extend_from_slice(&16u16.to_le_bytes());
        wav.extend_from_slice(b"data");
        wav.extend_from_slice(&(data.len() as u32).to_le_bytes());
        wav.extend_from_slice(&data);
        let path = std::env::temp_dir().join("rig-test-tone.wav");
        std::fs::write(&path, wav).map_err(err)?;
        self.state.lock().tone = Some(path.clone());
        Ok(path)
    }
}

impl EngineApi for RealEngine {
    fn hosts(&self) -> Vec<HostInfo> {
        rig_audio::Engine::hosts().into_iter().map(|h| HostInfo { id: h.id, name: h.name, default: h.default }).collect()
    }

    fn devices(&self, host: Option<&str>) -> Result<Vec<DeviceInfo>, String> {
        let list = rig_audio::Engine::devices(host).map_err(err)?;
        Ok(list
            .into_iter()
            .map(|d| DeviceInfo {
                built_in: Some(built_in(&d.id, &d.name)),
                id: d.id,
                name: d.name,
                host: d.host,
                input_channels: d.input_channels,
                output_channels: d.output_channels,
                sample_rates: d.sample_rates,
                default_sample_rate: d.default_sample_rate,
                buffer_sizes: d.buffer_sizes,
                default_input: d.default_input,
                default_output: d.default_output,
            })
            .collect())
    }

    fn start(&self, config: StreamConfig) -> Result<ActiveConfig, String> {
        let cfg: rig_audio::StreamConfig = convert(&config)?;
        if !cfg.no_input {
            ask_for_mic();
        }
        self.rig.stop();
        let a = match self.rig.start(cfg.clone()) {
            Ok(a) => a,
            Err(first) => {
                let safe = rig_audio::StreamConfig { sample_rate: None, buffer_size: Some(256), ..cfg };
                let a = self.rig.start(safe).map_err(|_| err(&first))?;
                self.emit(EngineEvent::Fallback { message: "설정한 값으로 열 수 없어 장치의 현재 설정으로 열었어요.".into() });
                a
            }
        };
        let _ = self.apply_master();
        let st = self.state.lock();
        if st.tuner {
            self.rig.set_tuner(true);
            self.rig.set_tuner_reference(st.a4);
        }
        drop(st);
        Ok(active(a))
    }

    fn stop(&self) -> Result<(), String> {
        self.rig.stop();
        Ok(())
    }

    fn status(&self) -> EngineStatus {
        let config = self.rig.config().map(active);
        EngineStatus { running: self.rig.is_running(), config, latency: self.latency_report(), fake: false, mic_permission: mic_permission().into() }
    }

    fn set_chain(&self, mut spec: ChainSpec) -> Result<ChainReport, String> {
        if spec.keys.iter().flat_map(|k| &k.layers).any(|l| l.instrument == rig_audio::rig_keys::Kind::Piano) {
            rig_audio::piano::load(PIANO.get().ok_or("the piano samples are missing")?)?;
        }
        let pedals = prepare_pedals(&mut spec, &self.specs)?;
        {
            let mut st = self.state.lock();
            st.pedals = pedals;
            st.master_db = spec.master_db;
            if st.muted || st.tuner {
                spec.master_db = -120.0;
            }
        }
        let rig_spec: rig_audio::ChainSpec = convert(&spec)?;
        let report = self.rig.set_chain(rig_spec).map_err(err)?;
        let blocks = report
            .blocks
            .iter()
            .map(|b| BlockReport {
                id: b.id.clone(),
                ok: b.ok,
                error: b.error.clone(),
                reused: b.reused,
                latency_samples: b.latency_samples,
                tail_samples: b.tail_samples,
                model: b.model.as_ref().map(|m| ModelInfo {
                    format: format!("{:?}", m.format).to_lowercase(),
                    architecture: Some(m.architecture.clone()),
                    sample_rate: Some(m.sample_rate as f32),
                    params: m.params.iter().map(|p| ModelParam { name: p.name.clone(), default: p.default }).collect(),
                }),
                ir: b.ir.as_ref().map(|i| IrReport { channels: i.channels, source_rate: i.source_rate, frames: i.frames, gain_db: i.gain_db }),
            })
            .collect();
        Ok(ChainReport { blocks, latency_samples: report.latency_samples })
    }

    fn set_param(&self, id: &str, index: usize, value: f32) -> Result<(), String> {
        let mut st = self.state.lock();
        let Some(p) = st.pedals.get_mut(id) else {
            drop(st);
            return self.rig.set_param(id, index, value).map_err(err);
        };
        let Some(key) = p.ids.get(index) else { return Ok(()) };
        p.values.insert(key.clone(), value as f64);
        let next = p.map.params(&p.values);
        let changed: Vec<(usize, f32)> = next.iter().enumerate().filter(|(i, v)| p.sent.get(*i) != Some(*v)).map(|(i, v)| (i, *v)).collect();
        p.sent = next;
        drop(st);
        for (i, v) in changed {
            self.rig.set_param(id, i, v).map_err(err)?;
        }
        Ok(())
    }

    fn set_bypass(&self, id: &str, enabled: bool) -> Result<(), String> {
        self.rig.set_bypass(id, !enabled).map_err(err)
    }

    fn set_input_gain(&self, db: f32) -> Result<(), String> {
        self.rig.set_input_gain_db(db).map_err(err)
    }

    fn set_master(&self, db: f32) -> Result<(), String> {
        self.state.lock().master_db = db;
        self.apply_master()
    }

    fn set_mute(&self, muted: bool) -> Result<(), String> {
        self.state.lock().muted = muted;
        self.apply_master()
    }

    fn clear_clips(&self) {
        self.rig.clear_clips()
    }

    fn tuner(&self, on: bool, a4: f32) -> Result<(), String> {
        {
            let mut st = self.state.lock();
            st.tuner = on;
            st.a4 = a4;
        }
        self.rig.set_tuner_reference(a4);
        self.rig.set_tuner(on);
        self.apply_master()
    }

    fn test_tone(&self) -> Result<(), String> {
        let path = self.tone_file()?;
        self.rig.player_set_mode(RigPlayerMode::Backing).map_err(err)?;
        self.rig.player_set_looping(false).map_err(err)?;
        self.rig.player_load(&path).map_err(err)?;
        self.rig.player_play(true).map_err(err)
    }

    fn measure_latency(&self) -> Result<(), String> {
        let rig = self.rig.clone();
        let sink = self.sink.clone();
        thread::Builder::new()
            .name("rig-latency".into())
            .spawn(move || {
                let ev = match rig.measure_latency(0.1) {
                    Ok(r) => EngineEvent::LatencyMeasured { ms: r.measured_ms.map(|m| m as f32), error: None },
                    Err(e) => EngineEvent::LatencyMeasured { ms: None, error: Some(e.to_string()) },
                };
                if let Some(s) = sink.lock().as_ref() {
                    s(ev)
                }
            })
            .map_err(err)?;
        Ok(())
    }

    fn metronome(&self, settings: MetronomeSettings) -> Result<(), String> {
        self.state.lock().metronome = if settings.on { Some((settings, Instant::now())) } else { None };
        Ok(())
    }

    fn player(&self, cmd: PlayerCommand) -> Result<PlayerState, String> {
        match cmd {
            PlayerCommand::LoadStems { path, start, end, levels } => self.rig.player_load_stems(std::path::Path::new(&path), start, end, levels).map_err(err)?,
            PlayerCommand::StemLevels { path, levels } => self.rig.player_stem_levels(std::path::Path::new(&path), levels).map_err(err)?,
            PlayerCommand::Load { path } => {
                self.rig.player_load(std::path::Path::new(&path)).map_err(err)?;
            }
            PlayerCommand::Play => self.rig.player_play(true).map_err(err)?,
            PlayerCommand::Stop => self.rig.player_play(false).map_err(err)?,
            PlayerCommand::Seek { seconds } => self.rig.player_seek(seconds).map_err(err)?,
            PlayerCommand::Loop { on } => self.rig.player_set_looping(on).map_err(err)?,
            PlayerCommand::Mode { mode } => self
                .rig
                .player_set_mode(match mode {
                    PlayerMode::ChainInput => RigPlayerMode::ChainInput,
                    PlayerMode::Backing => RigPlayerMode::Backing,
                })
                .map_err(err)?,
            PlayerCommand::Gain { db } => self.rig.player_set_gain_db(db).map_err(err)?,
        }
        Ok(self.player_state())
    }

    fn open_driver_panel(&self) -> Result<(), String> {
        Err("이 드라이버는 제어판을 열 수 없어요".into())
    }

    fn key(&self, event: KeyEvent) {
        self.rig.keys().send(event)
    }

    fn set_layer(&self, id: &str, place: Place) -> Result<(), String> {
        self.rig.set_place(id, place).map_err(err)
    }

    fn poll_frame(&self) -> Frame {
        let mut f = Frame { keys: self.rig.keys().down(), pedal: self.rig.keys().pedal(), ..Default::default() };
        if let Some(m) = self.rig.meters() {
            let lv = |l: rig_audio::meters::LevelReading| LevelReading { peak: l.peak, rms: l.rms, clip: l.clip };
            f.input = lv(m.meters.input);
            f.output = lv(m.meters.output);
            f.channels = Some(self.rig.input_peaks()).filter(|c| !c.is_empty());
            f.dsp_load = m.meters.dsp_load;
            f.dsp_max_load = m.meters.dsp_max_load;
            f.xruns = m.xruns;
            f.dropouts = Dropouts { cpu: m.dropouts.cpu, device: m.dropouts.device, bridge: m.dropouts.bridge };
            f.blocks = m.meters.blocks.iter().map(|b| BlockLoad { id: b.id.clone(), load: b.load }).collect();
        }
        let st = self.state.lock();
        if st.tuner {
            f.tuner = self.rig.tuner().map(|t| TunerReading { hz: t.hz, midi: t.midi, note: t.note.to_string(), octave: t.octave, cents: t.cents, clarity: t.clarity });
        }
        if let Some((m, at)) = &st.metronome {
            let beat = (at.elapsed().as_secs_f32() * m.bpm.max(1.0) / 60.0) as u32;
            f.beat = Some(beat % m.beats.max(1));
        }
        drop(st);
        let p = self.rig.player_status();
        if p.loaded {
            f.player = Some(PlayerState { loaded: p.path, playing: p.playing, position_sec: p.position_s as f32, length_sec: p.duration_s as f32, looping: p.looping });
        }
        f
    }

    fn set_event_sink(&self, sink: EventSink) {
        *self.sink.lock() = Some(sink);
    }
}

#[cfg(test)]
mod tests {
    use std::time::Instant;

    use rig_audio::offline::{render_keys, write_wav, RenderOptions};

    use super::*;

    /// Plays every chain in RIG_KEYS_CHAINS (scripts/keys-chains.mjs), prints its level and cost, and checks it is
    /// neither silent nor clipping. RIG_KEYS_OUT also saves the sound.
    #[test]
    #[ignore = "needs RIG_KEYS_CHAINS"]
    fn keyboard_presets() {
        let text = std::fs::read_to_string(std::env::var("RIG_KEYS_CHAINS").unwrap()).unwrap();
        let chains: Vec<(String, ChainSpec)> = serde_json::from_str(&text).unwrap();
        rig_audio::piano::load(std::path::Path::new(concat!(env!("CARGO_MANIFEST_DIR"), "/media/piano.rigkeys"))).unwrap();
        // A slow line in the left hand under four chords.
        let mut score = vec![];
        for (bar, chord) in [[36u8, 60, 64, 67, 71], [33, 57, 64, 67, 72], [41, 57, 60, 65, 69], [43, 59, 62, 65, 67]].iter().enumerate() {
            let at = bar as f32 * 2.0;
            for (i, n) in chord.iter().enumerate() {
                score.push((at, KeyEvent::On(*n, if i == 0 { 88 } else { 80 })));
                score.push((at + 1.85, KeyEvent::Off(*n)));
            }
        }
        score.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (name, spec) in chains {
            let (chain, factory) = reference_chain(spec).unwrap();
            let t = Instant::now();
            let out = render_keys(&chain, &score, 10.0, RenderOptions::default(), factory).unwrap();
            let load = t.elapsed().as_secs_f32() * 10.0;
            let both = || out.left.iter().chain(&out.right);
            let rms = (both().map(|x| x * x).sum::<f32>() / 960_000.0).sqrt();
            let peak = both().fold(0.0f32, |m, x| m.max(x.abs()));
            println!("{name:16} rms {:6.1} dB  peak {:6.1} dB  load {load:4.1}%", 20.0 * rms.log10(), 20.0 * peak.log10());
            if let Ok(dir) = std::env::var("RIG_KEYS_OUT") {
                write_wav(&PathBuf::from(dir).join(format!("{name}.wav")), 48000, &out.left, Some(&out.right)).unwrap();
            }
            assert!(both().all(|x| x.is_finite()) && (0.15..1.0).contains(&peak), "{name}");
        }
    }
}
