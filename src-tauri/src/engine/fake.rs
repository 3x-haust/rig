use std::path::Path;
use std::sync::Arc;
use std::thread;
use std::time::{Duration, Instant};

use parking_lot::Mutex;

use super::*;

const RATES: [u32; 6] = [44100, 48000, 88200, 96000, 176400, 192000];
const BUFFERS: [u32; 7] = [32, 64, 128, 256, 512, 1024, 2048];
const PLUCK: f32 = 1.6;

struct State {
    running: bool,
    config: Option<ActiveConfig>,
    measured: Option<f32>,
    blocks: Vec<(String, bool)>,
    tuner: Option<f32>,
    muted: bool,
    input_db: f32,
    master_db: f32,
    in_clip: bool,
    out_clip: bool,
    metronome: Option<(MetronomeSettings, Instant)>,
    player: PlayerState,
    player_tick: Instant,
    sink: Option<EventSink>,
}

pub struct FakeEngine {
    keys: rig_audio::keys::KeysInput,
    born: Instant,
    state: Arc<Mutex<State>>,
}

impl Default for FakeEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl FakeEngine {
    pub fn new() -> FakeEngine {
        FakeEngine {
            keys: Default::default(),
            born: Instant::now(),
            state: Arc::new(Mutex::new(State {
                running: false,
                config: None,
                measured: None,
                blocks: Vec::new(),
                tuner: None,
                muted: false,
                input_db: 0.0,
                master_db: 0.0,
                in_clip: false,
                out_clip: false,
                metronome: None,
                player: PlayerState::default(),
                player_tick: Instant::now(),
                sink: None,
            })),
        }
    }

    fn emit(&self, e: EngineEvent) {
        let sink = self.state.lock().sink.clone();
        if let Some(s) = sink {
            s(e)
        }
    }
}

fn all_devices() -> Vec<DeviceInfo> {
    let dev = |id: &str, name: &str, host: &str, i: u16, o: u16, built_in: bool, def_in: bool, def_out: bool| DeviceInfo {
        id: format!("{host}:{id}"),
        name: name.into(),
        host: host.into(),
        input_channels: i,
        output_channels: o,
        sample_rates: if built_in { vec![44100, 48000, 96000] } else { RATES.to_vec() },
        default_sample_rate: Some(48000),
        buffer_sizes: BUFFERS.to_vec(),
        default_input: def_in,
        default_output: def_out,
        built_in: Some(built_in),
    };
    if cfg!(windows) {
        vec![
            dev("Focusrite USB ASIO", "Focusrite USB ASIO", "asio", 2, 2, false, true, true),
            dev("{scarlett-in}", "Focusrite USB (Scarlett 2i2 4th Gen)", "wasapi", 2, 0, false, false, false),
            dev("{scarlett-out}", "스피커 (Scarlett 2i2 4th Gen)", "wasapi", 0, 2, false, false, false),
            dev("{realtek-mic}", "마이크 (Realtek High Definition Audio)", "wasapi", 2, 0, true, true, false),
            dev("{realtek-out}", "스피커 (Realtek High Definition Audio)", "wasapi", 0, 2, true, false, true),
        ]
    } else {
        vec![
            dev("AppleUSBAudioEngine:Focusrite:Scarlett 2i2 4th Gen", "Scarlett 2i2 4th Gen", "coreaudio", 2, 2, false, false, false),
            dev("BuiltInMicrophoneDevice", "MacBook Pro 마이크", "coreaudio", 1, 0, true, true, false),
            dev("BuiltInSpeakerDevice", "MacBook Pro 스피커", "coreaudio", 0, 2, true, false, true),
        ]
    }
}

fn hash(n: u64) -> f32 {
    let mut x = n.wrapping_mul(0x9E37_79B9_7F4A_7C15);
    x ^= x >> 29;
    x = x.wrapping_mul(0xBF58_476D_1CE4_E5B9);
    x ^= x >> 32;
    (x % 10_000) as f32 / 10_000.0
}

fn db(v: f32) -> f32 {
    10f32.powf(v / 20.0)
}

fn latency(c: &ActiveConfig, measured: Option<f32>) -> LatencyReport {
    let buf = c.buffer_size as f32 / c.sample_rate as f32 * 1000.0;
    let io = buf + 0.8;
    LatencyReport { input_ms: io, output_ms: io, process_ms: 0.3, total_ms: io * 2.0 + 0.3, measured_ms: measured, device_ms: Some(1.6), rig_ms: Some(buf * 2.0 + 0.3) }
}

impl EngineApi for FakeEngine {
    fn hosts(&self) -> Vec<HostInfo> {
        if cfg!(windows) {
            vec![
                HostInfo { id: "asio".into(), name: "ASIO".into(), default: true },
                HostInfo { id: "wasapi".into(), name: "WASAPI".into(), default: false },
            ]
        } else if cfg!(target_os = "macos") {
            vec![HostInfo { id: "coreaudio".into(), name: "CoreAudio".into(), default: true }]
        } else {
            vec![HostInfo { id: "alsa".into(), name: "ALSA".into(), default: true }]
        }
    }

    fn devices(&self, host: Option<&str>) -> Result<Vec<DeviceInfo>, String> {
        let default_host = self.hosts().into_iter().find(|h| h.default).map(|h| h.id).unwrap_or_default();
        let host = host.unwrap_or(&default_host).to_string();
        Ok(all_devices().into_iter().filter(|d| d.host.eq_ignore_ascii_case(&host)).collect())
    }

    fn start(&self, config: StreamConfig) -> Result<ActiveConfig, String> {
        let list = self.devices(config.host.as_deref())?;
        let find = |id: &Option<String>, want_in: bool| -> Option<DeviceInfo> {
            match id {
                Some(id) => list.iter().find(|d| &d.id == id).cloned(),
                None => list.iter().find(|d| if want_in { d.default_input } else { d.default_output }).cloned(),
            }
        };
        let output = find(&config.output_device, false).filter(|d| d.output_channels > 0).ok_or("출력 장치를 찾을 수 없어요")?;
        let input = if config.no_input { None } else { find(&config.input_device, true).filter(|d| d.input_channels > 0) };
        if !config.no_input && config.input_device.is_some() && input.is_none() {
            return Err("입력 장치를 찾을 수 없어요".into());
        }
        let rate = config.sample_rate.filter(|r| output.sample_rates.contains(r)).unwrap_or(48000);
        let buffer = config.buffer_size.filter(|b| output.buffer_sizes.contains(b)).unwrap_or(128);
        let input_channel = input.as_ref().map(|d| config.input_channel.min(d.input_channels - 1)).unwrap_or(0);
        let mut out_ch = config.output_channels.clone();
        if out_ch.is_empty() {
            out_ch = vec![0, 1];
        }
        out_ch.retain(|c| *c < output.output_channels);
        let active = ActiveConfig {
            host: output.host.clone(),
            drift_correction: input.as_ref().is_some_and(|i| i.id != output.id),
            input: input.map(|d| DeviceRef { id: d.id, name: d.name, channels: d.input_channels }),
            input_channel,
            output: DeviceRef { id: output.id, name: output.name, channels: output.output_channels },
            output_channels: out_ch,
            sample_rate: rate,
            buffer_size: buffer,
            backend: "fake".into(),
        };
        let mut s = self.state.lock();
        s.running = true;
        s.measured = None;
        s.config = Some(active.clone());
        Ok(active)
    }

    fn stop(&self) -> Result<(), String> {
        let mut s = self.state.lock();
        s.running = false;
        Ok(())
    }

    fn status(&self) -> EngineStatus {
        let s = self.state.lock();
        EngineStatus {
            running: s.running,
            latency: s.config.as_ref().map(|c| latency(c, s.measured)),
            config: s.config.clone(),
            fake: true,
            mic_permission: "granted".into(),
        }
    }

    fn set_chain(&self, spec: ChainSpec) -> Result<ChainReport, String> {
        let mut s = self.state.lock();
        let before: Vec<String> = s.blocks.iter().map(|b| b.0.clone()).collect();
        s.blocks = spec.blocks().map(|b| (b.id.clone(), b.enabled)).collect();
        s.input_db = spec.input_gain_db;
        s.master_db = spec.master_db;
        let blocks = spec
            .blocks()
            .map(|b| {
                let (model, ir, error) = match &b.kind {
                    BlockKind::Dsp { .. } => (None, None, None),
                    BlockKind::Model { json, path, .. } => {
                        if json.is_none() && path.is_none() {
                            (None, None, Some("모델 파일이 없어요".to_string()))
                        } else if path.as_ref().is_some_and(|p| !Path::new(p).exists() && !p.to_string_lossy().starts_with("/fake")) {
                            (None, None, Some("파일을 찾을 수 없어요".to_string()))
                        } else {
                            let name = path.as_ref().map(|p| p.to_string_lossy().to_lowercase()).unwrap_or_default();
                            let format = if name.ends_with(".nam") { "nam" } else if name.contains("proteus") { "proteus" } else if name.ends_with(".json") || name.ends_with(".aidax") { "aidax" } else { "nam" };
                            (Some(ModelInfo { format: format.into(), architecture: Some("WaveNet".into()), sample_rate: Some(48000.0), params: Vec::new() }), None, None)
                        }
                    }
                    BlockKind::Ir { .. } => (None, Some(IrReport { channels: 1, source_rate: 48000.0, frames: 4096, gain_db: 0.0 }), None),
                };
                BlockReport {
                    id: b.id.clone(),
                    ok: error.is_none(),
                    error,
                    reused: before.contains(&b.id),
                    latency_samples: 0,
                    tail_samples: 0,
                    model,
                    ir,
                }
            })
            .collect();
        Ok(ChainReport { blocks, latency_samples: 0 })
    }

    fn set_param(&self, id: &str, _index: usize, value: f32) -> Result<(), String> {
        if !value.is_finite() {
            return Err("값이 숫자가 아니에요".into());
        }
        let s = self.state.lock();
        if s.blocks.iter().any(|b| b.0 == id) {
            Ok(())
        } else {
            Err(format!("블록 {id} 없음"))
        }
    }

    fn set_bypass(&self, id: &str, enabled: bool) -> Result<(), String> {
        let mut s = self.state.lock();
        match s.blocks.iter_mut().find(|b| b.0 == id) {
            Some(b) => {
                b.1 = enabled;
                Ok(())
            }
            None => Err(format!("블록 {id} 없음")),
        }
    }

    fn set_input_gain(&self, db: f32) -> Result<(), String> {
        self.state.lock().input_db = db;
        Ok(())
    }

    fn set_master(&self, db: f32) -> Result<(), String> {
        self.state.lock().master_db = db;
        Ok(())
    }

    fn set_mute(&self, muted: bool) -> Result<(), String> {
        self.state.lock().muted = muted;
        Ok(())
    }

    fn clear_clips(&self) {
        let mut s = self.state.lock();
        s.in_clip = false;
        s.out_clip = false;
    }

    fn tuner(&self, on: bool, a4: f32) -> Result<(), String> {
        self.state.lock().tuner = on.then_some(a4.clamp(400.0, 480.0));
        Ok(())
    }

    fn test_tone(&self) -> Result<(), String> {
        if self.state.lock().running {
            Ok(())
        } else {
            Err("소리 장치가 꺼져 있어요".into())
        }
    }

    fn measure_latency(&self) -> Result<(), String> {
        let state = self.state.clone();
        thread::spawn(move || {
            thread::sleep(Duration::from_millis(1000));
            let (sink, ms) = {
                let mut s = state.lock();
                let ms = s.config.as_ref().map(|c| latency(c, None).total_ms + 0.4);
                s.measured = ms;
                (s.sink.clone(), ms)
            };
            if let Some(sink) = sink {
                sink(EngineEvent::LatencyMeasured { error: ms.is_none().then(|| "소리 장치가 꺼져 있어요".to_string()), ms })
            }
        });
        Ok(())
    }

    fn metronome(&self, settings: MetronomeSettings) -> Result<(), String> {
        let mut s = self.state.lock();
        let keep = s.metronome.as_ref().filter(|(m, _)| m.on && settings.on).map(|(_, t)| *t);
        s.metronome = settings.on.then(|| (settings, keep.unwrap_or_else(Instant::now)));
        Ok(())
    }

    fn player(&self, cmd: PlayerCommand) -> Result<PlayerState, String> {
        let mut s = self.state.lock();
        match cmd {
            PlayerCommand::LoadStems { path, start, end, .. } => {
                s.player.loaded = Some(path);
                s.player.position_sec = 0.;
                s.player.length_sec = (end - start) as f32;
                s.player.playing = false;
            }
            PlayerCommand::StemLevels { .. } => {}
            PlayerCommand::Load { path } => {
                let name = Path::new(&path).file_stem().map(|n| n.to_string_lossy().to_string()).unwrap_or(path);
                s.player = PlayerState { loaded: Some(name), playing: false, position_sec: 0.0, length_sec: 16.0, looping: s.player.looping };
            }
            PlayerCommand::Play => {
                if s.player.loaded.is_none() {
                    return Err("불러온 파일이 없어요".into());
                }
                s.player.playing = true;
                s.player_tick = Instant::now();
            }
            PlayerCommand::Stop => s.player.playing = false,
            PlayerCommand::Seek { seconds } => s.player.position_sec = (seconds as f32).clamp(0.0, s.player.length_sec),
            PlayerCommand::Loop { on } => s.player.looping = on,
            PlayerCommand::Mode { .. } | PlayerCommand::Gain { .. } => {}
        }
        Ok(s.player.clone())
    }

    fn open_driver_panel(&self) -> Result<(), String> {
        Ok(())
    }

    fn key(&self, event: KeyEvent) {
        self.keys.send(event)
    }

    fn set_layer(&self, _id: &str, _place: Place) -> Result<(), String> {
        Ok(())
    }

    fn poll_frame(&self) -> Frame {
        let t = self.born.elapsed().as_secs_f32();
        let mut s = self.state.lock();
        if s.player.playing {
            let dt = s.player_tick.elapsed().as_secs_f32();
            s.player_tick = Instant::now();
            s.player.position_sec += dt;
            if s.player.position_sec >= s.player.length_sec {
                if s.player.looping {
                    s.player.position_sec %= s.player.length_sec;
                } else {
                    s.player.position_sec = s.player.length_sec;
                    s.player.playing = false;
                }
            }
        }
        let player = s.player.loaded.as_ref().map(|_| s.player.clone());
        if !s.running {
            return Frame { player, ..Frame::default() };
        }
        let n = (t / PLUCK) as u64;
        let phase = t % PLUCK;
        let silent = n % 7 == 6;
        let strength = if silent { 0.0 } else { 0.6 + 0.5 * hash(n) };
        let env = (-phase * 2.2).exp() * strength;
        let jitter = 0.9 + 0.1 * (t * 47.0).sin().abs();
        let channel = s.config.as_ref().map(|c| c.input_channel).unwrap_or(0);
        let has_input = s.config.as_ref().is_some_and(|c| c.input.is_some());
        let guitar = 0.25 * env * jitter;
        let noise = 0.0015 * (1.0 + (t * 13.0).sin().abs());
        let raw = if !has_input {
            0.0
        } else if channel == 0 {
            guitar
        } else {
            noise
        };
        let in_peak = raw * db(s.input_db);
        if in_peak >= 1.0 {
            s.in_clip = true;
        }
        let tuner_on = s.tuner.is_some();
        let playing = s.player.playing;
        let source = if playing { 0.22 * (0.6 + 0.4 * (t * 3.1).sin().abs()) } else { in_peak };
        let mut out_peak = if s.muted || tuner_on { 0.0 } else { (source * 1.6).min(0.98) * db(s.master_db) };
        if out_peak >= 1.0 {
            s.out_clip = true;
            out_peak = 0.98;
        }
        let channels = s.config.as_ref().and_then(|c| c.input.as_ref()).map(|d| (0..d.channels).map(|i| if i == 0 { guitar } else { noise }).collect());
        let active: Vec<&(String, bool)> = s.blocks.iter().filter(|b| b.1).collect();
        let blocks: Vec<BlockLoad> = active.iter().enumerate().map(|(i, b)| BlockLoad { id: b.0.clone(), load: 0.008 + 0.02 * hash(i as u64 + 11) }).collect();
        let load = 0.10 + 0.02 * (t * 0.7).sin() + blocks.iter().map(|b| b.load).sum::<f32>() * 0.1;
        let tuner = s.tuner.and_then(|a4| {
            (env > 0.02).then(|| {
                let cents = -3.0 + 4.0 * (t * 0.5).sin();
                TunerReading::from_hz(110.0 * 2f32.powf(cents / 1200.0) * a4 / 440.0, a4, 0.92)
            })
        });
        let beat = s.metronome.as_ref().map(|(m, at)| {
            let per = 60.0 / m.bpm.max(20.0) * 4.0 / m.unit.max(1) as f32;
            ((at.elapsed().as_secs_f32() / per) as u32) % m.beats.max(1)
        });
        Frame {
            input: LevelReading { peak: in_peak, rms: in_peak * 0.35, clip: s.in_clip },
            output: LevelReading { peak: out_peak, rms: out_peak * 0.4, clip: s.out_clip },
            channels,
            dsp_load: load,
            dsp_max_load: load * 1.3,
            xruns: 0,
            dropouts: Dropouts::default(),
            blocks,
            tuner,
            player,
            beat,
            keys: self.keys.down(),
            pedal: self.keys.pedal(),
        }
    }

    fn set_event_sink(&self, sink: EventSink) {
        self.state.lock().sink = Some(sink);
    }

    fn is_fake(&self) -> bool {
        true
    }

    fn debug_event(&self, kind: &str) -> Result<(), String> {
        let device = self.state.lock().config.as_ref().and_then(|c| c.input.as_ref().map(|d| d.name.clone())).unwrap_or_else(|| "Scarlett 2i2 4th Gen".into());
        let e = match kind {
            "deviceLost" => {
                self.state.lock().running = false;
                EngineEvent::DeviceLost { device }
            }
            "deviceBack" => {
                self.state.lock().running = true;
                EngineEvent::DeviceBack { device }
            }
            "fallback" => EngineEvent::Fallback { message: "설정한 장치를 열 수 없어 안전한 설정(48 kHz · 256)으로 열었어요.".into() },
            "rateChanged" => EngineEvent::RateChanged { sample_rate: 44100 },
            "error" => EngineEvent::Error { message: "오디오 장치에서 오류가 났어요.".into() },
            other => return Err(format!("unknown debug event {other}")),
        };
        self.emit(e);
        Ok(())
    }
}
