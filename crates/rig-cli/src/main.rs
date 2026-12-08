use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

mod audit;

use clap::{Parser, Subcommand};

mod app_chain;
mod noise;
use rig_audio::blocks::default_factory;
use rig_audio::offline::{read_mono, render, write_wav, RenderOptions};
use rig_audio::spec::{BlockKind, ChainSpec};
use rig_audio::{Engine, PlayerMode, StreamConfig};

#[cfg(debug_assertions)]
#[global_allocator]
static ALLOC: assert_no_alloc::AllocDisabler = assert_no_alloc::AllocDisabler;

const TONE3000: &str = "https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/refs/heads/main/ui/public";
const AIDALV2: &str = "https://raw.githubusercontent.com/AidaDSP/aidadsp-lv2/4eb8ea7cd2813d0ed21897e824d46be5c297b2ee/models/deer%20ink%20studios";
const TONELIB: &str = "https://raw.githubusercontent.com/GuitarML/ToneLibrary/d32a73f59501713923a6e28cca3343db3470a9b8";

/// Test models and IRs: the web app's built-in set plus one AIDA-X and one Proteus capture.
const FIXTURES: &[(&str, &str)] = &[
    ("models/deluxe-a2.nam", "/models/deluxe-a2.nam"),
    ("models/jcm.nam", "/models/jcm.nam"),
    ("models/ac10.nam", "/models/ac10.nam"),
    ("models/dumble.nam", "/models/dumble.nam"),
    ("models/ampeg.nam", "/models/ampeg.nam"),
    ("models/5153.nam", "/models/5153.nam"),
    ("models/jc.nam", "/models/jc.nam"),
    ("irs/mesa.wav", "/irs/mesa.wav"),
    ("irs/celestion.wav", "/irs/celestion.wav"),
    ("irs/eminence.wav", "/irs/eminence.wav"),
    ("irs/ampeg.wav", "/irs/ampeg.wav"),
    ("irs/plate.wav", "/irs/plate.wav"),
    ("irs/spring.wav", "/irs/spring.wav"),
];
const EXTRA_FIXTURES: &[(&str, &str)] = &[
    ("models/deluxe-a1.nam", "https://raw.githubusercontent.com/tone-3000/neural-amp-modeler-wasm/c907574c20216c33892142809f854f75f746ee23/ui/public/models/deluxe.nam"),
    ("models/tw40_british_lead.json", "AIDALV2/tw40_british_lead_deerinkstudios.json"),
    ("models/TS9_DriveKnob.json", "TONELIB/Proteus/TS9_DriveKnob.json"),
];

#[derive(Parser)]
#[command(name = "rig", about = "RIG native audio engine test tool")]
struct Cli {
    /// Cache directory for downloaded models/IRs (default: <workspace>/target/rig-cache, or $RIG_CACHE).
    #[arg(long, global = true)]
    cache: Option<PathBuf>,
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(clap::Args, Clone)]
struct DeviceArgs {
    #[arg(long)]
    host: Option<String>,
    /// Input device id or name (default input when omitted).
    #[arg(long)]
    input: Option<String>,
    /// 1-based input channel.
    #[arg(long, default_value_t = 1)]
    input_channel: u16,
    /// Output only (no input stream).
    #[arg(long)]
    no_input: bool,
    #[arg(long)]
    output: Option<String>,
    /// 1-based output channels, e.g. 1,2.
    #[arg(long, value_delimiter = ',')]
    output_channels: Vec<u16>,
    #[arg(long)]
    rate: Option<u32>,
    #[arg(long)]
    buffer: Option<u32>,
}

impl DeviceArgs {
    fn config(&self) -> StreamConfig {
        StreamConfig {
            host: self.host.clone(),
            input_device: self.input.clone(),
            no_input: self.no_input,
            input_channel: self.input_channel.saturating_sub(1),
            output_device: self.output.clone(),
            output_channels: self.output_channels.iter().map(|c| c.saturating_sub(1)).collect(),
            sample_rate: self.rate,
            buffer_size: self.buffer,
            auto_restart: Some(true),
        }
    }
}

#[derive(Subcommand)]
enum Cmd {
    /// List audio hosts and devices.
    Devices {
        #[arg(long)]
        host: Option<String>,
        #[arg(long)]
        json: bool,
    },
    /// Download the test models and IRs into the cache.
    Fetch,
    /// Run live through a chain for a while, printing meters.
    Run {
        /// A chain file: an engine chain, an app chain (pedals with their spec) or a list of named app chains.
        #[arg(long)]
        chain: Option<PathBuf>,
        /// Which entry of a chain list to run (name, case-insensitive).
        #[arg(long)]
        preset: Option<String>,
        /// Seconds between meter lines.
        #[arg(long, default_value_t = 0.5)]
        every: f64,
        #[command(flatten)]
        dev: DeviceArgs,
        #[arg(long, default_value_t = 5.0)]
        seconds: f64,
        /// Play this file as the chain input (re-amp) instead of the live input.
        #[arg(long)]
        clip: Option<PathBuf>,
        /// Master level in dB.
        #[arg(long, default_value_t = -20.0)]
        master: f32,
        /// Run the loopback latency measurement once while running.
        #[arg(long)]
        measure: bool,
        #[arg(long)]
        tuner: bool,
    },
    /// Measure round-trip latency (loopback: output into input).
    Latency {
        #[command(flatten)]
        dev: DeviceArgs,
        /// Chirp level (0..1).
        #[arg(long, default_value_t = 0.1)]
        level: f32,
        /// Buffer sizes to try in turn.
        #[arg(long, value_delimiter = ',', default_values_t = vec![32u32, 64, 128])]
        buffers: Vec<u32>,
    },
    /// Render a WAV file through a chain offline (deterministic).
    Render {
        #[arg(long)]
        chain: PathBuf,
        #[arg(long = "in")]
        input: PathBuf,
        #[arg(long = "out")]
        output: PathBuf,
        #[arg(long)]
        rate: Option<u32>,
        #[arg(long, default_value_t = 64)]
        block: usize,
        #[arg(long, default_value_t = 0.0)]
        tail: f32,
        /// 1-based input channel (default: mix all).
        #[arg(long)]
        channel: Option<usize>,
    },
    /// Write a synthetic guitar DI clip (plucked notes and chords) for re-amp tests.
    Di {
        #[arg(long = "out")]
        output: PathBuf,
        #[arg(long, default_value_t = 6.0)]
        seconds: f64,
        #[arg(long, default_value_t = 48000)]
        rate: u32,
    },
    /// Noise floor of chains: output for silence, -90/-70 dBFS white noise and a DI clip.
    Noise {
        /// Chain file (see `run --chain`), e.g. from `node scripts/factory-chains.mjs`.
        #[arg(long)]
        chains: PathBuf,
        /// DI clip for the signal level (default: a synthetic pluck at -12 dBFS peak).
        #[arg(long)]
        di: Option<PathBuf>,
        /// Gain applied to the DI clip.
        #[arg(long, default_value_t = 0.0)]
        di_gain: f32,
        /// Use only the start of the DI clip.
        #[arg(long)]
        di_seconds: Option<f32>,
        #[arg(long, default_value_t = 128)]
        block: usize,
        /// Also measure after each block (pre, amp, cab, post) to see where noise comes from.
        #[arg(long)]
        stages: bool,
        /// Only chains whose name contains this.
        #[arg(long)]
        only: Option<String>,
        /// Write results as JSON here.
        #[arg(long)]
        json: Option<PathBuf>,
    },
    /// Parameters of the legacy pedal models (JSON), as the app asks for them; all of them without ids
    /// (scripts/audit-specs.mjs).
    #[command(hide = true)]
    LegacyParams { ids: Vec<String> },
    /// Render every control of every photo pedal and amp (chains from scripts/audit-specs.mjs) and report dead ones.
    Audit {
        #[arg(long)]
        chains: PathBuf,
        #[arg(long = "out")]
        output: PathBuf,
        #[arg(long, default_value_t = 0)]
        threads: usize,
    },
    /// CPU benchmark: realtime factor per model/IR at a given buffer size.
    Bench {
        /// Model/IR files (default: everything in the cache).
        files: Vec<PathBuf>,
        #[arg(long, default_value_t = 64)]
        block: usize,
        #[arg(long, default_value_t = 48000)]
        rate: u32,
        #[arg(long, default_value_t = 10.0)]
        seconds: f64,
    },
}

fn cache_dir(cli: &Cli) -> PathBuf {
    cli.cache
        .clone()
        .or_else(|| std::env::var_os("RIG_CACHE").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../target/rig-cache"))
}

fn load_chain(path: &Path, cache: &Path) -> Result<ChainSpec, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let mut spec: ChainSpec = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    let base = path.parent().unwrap_or(Path::new("."));
    let resolve = |p: &mut Option<PathBuf>| {
        if let Some(x) = p.as_mut() {
            let s = x.to_string_lossy().to_string();
            *x = match s.strip_prefix("cache:") {
                Some(rest) => cache.join(rest),
                None if x.is_relative() => base.join(&*x),
                None => x.clone(),
            };
        }
    };
    for b in spec.pre.iter_mut().chain(spec.amp.iter_mut()).chain(spec.cab.iter_mut()).chain(spec.post.iter_mut()) {
        match &mut b.kind {
            BlockKind::Model { path, .. } => resolve(path),
            BlockKind::Ir { path, .. } => resolve(path),
            BlockKind::Dsp { .. } => {}
        }
    }
    Ok(spec)
}

fn pick_chain(path: &Path, cache: &Path, pedals: &app_chain::Pedals, preset: Option<&str>) -> Result<ChainSpec, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let app = text.trim_start().starts_with('[') || text.contains("\"pedal\"");
    if !app {
        return load_chain(path, cache);
    }
    let mut list = app_chain::read(path, pedals)?;
    let i = match preset {
        Some(p) => list.iter().position(|c| c.name.eq_ignore_ascii_case(p)).ok_or_else(|| format!("no chain named {p}"))?,
        None => 0,
    };
    let c = list.swap_remove(i);
    println!("chain {}", c.name);
    Ok(c.spec)
}

fn db(v: f32) -> f32 {
    20.0 * v.max(1e-6).log10()
}

fn fetch(cache: &Path) -> Result<(), String> {
    let all = FIXTURES
        .iter()
        .map(|(rel, url)| (rel.to_string(), format!("{TONE3000}{url}")))
        .chain(EXTRA_FIXTURES.iter().map(|(rel, url)| (rel.to_string(), url.replace("AIDALV2", AIDALV2).replace("TONELIB", TONELIB))));
    for (rel, url) in all {
        let dest = cache.join(&rel);
        if dest.exists() {
            continue;
        }
        std::fs::create_dir_all(dest.parent().unwrap()).map_err(|e| e.to_string())?;
        let tmp = dest.with_extension("part");
        let ok = std::process::Command::new("curl")
            .args(["-fsSL", "--max-time", "120", "-o"])
            .arg(&tmp)
            .arg(&url)
            .status()
            .map_err(|e| format!("curl: {e}"))?
            .success();
        if !ok {
            let _ = std::fs::remove_file(&tmp);
            return Err(format!("download failed: {url}"));
        }
        std::fs::rename(&tmp, &dest).map_err(|e| e.to_string())?;
        println!("fetched {rel}");
    }
    println!("cache: {}", cache.display());
    Ok(())
}

fn signal(n: usize, sr: f32) -> Vec<f32> {
    let mut s: u32 = 0x1234_5678;
    let (mut lp, mut env) = (0.0f32, 0.0f32);
    let period = (sr * 0.5) as usize;
    (0..n)
        .map(|i| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            if i % period == 0 {
                env = 0.5;
            }
            env *= 0.99995;
            lp += 0.08 * (s as f32 / u32::MAX as f32 * 2.0 - 1.0 - lp);
            env * lp * 3.0
        })
        .collect()
}

fn pluck(n: usize, sr: f32) -> Vec<f32> {
    let notes: [&[f32]; 6] = [&[82.41], &[110.0], &[82.41, 123.47, 164.81], &[146.83], &[110.0, 164.81, 220.0, 277.18], &[196.0]];
    let mut y = vec![0.0f32; n];
    let mut s: u32 = 0x2545_f491;
    let step = (sr * 0.6) as usize;
    for (k, t0) in (0..n).step_by(step).enumerate() {
        for &f in notes[k % notes.len()] {
            let period = (sr / f).round() as usize;
            let mut buf: Vec<f32> = (0..period)
                .map(|_| {
                    s ^= s << 13;
                    s ^= s >> 17;
                    s ^= s << 5;
                    s as f32 / u32::MAX as f32 * 2.0 - 1.0
                })
                .collect();
            let mut idx = 0;
            for v in y.iter_mut().take(n.min(t0 + 3 * sr as usize)).skip(t0) {
                let next = (idx + 1) % period;
                let out = buf[idx];
                buf[idx] = 0.996 * 0.5 * (buf[idx] + buf[next]);
                *v += 0.3 * out;
                idx = next;
            }
        }
    }
    let peak = y.iter().fold(0.0f32, |m, v| m.max(v.abs())).max(1e-9);
    y.iter().map(|v| v * 0.5 / peak).collect()
}

fn bench(files: Vec<PathBuf>, cache: &Path, block: usize, rate: u32, seconds: f64) -> Result<(), String> {
    let files = if files.is_empty() {
        let mut v = Vec::new();
        for sub in ["models", "irs"] {
            if let Ok(rd) = std::fs::read_dir(cache.join(sub)) {
                let mut f: Vec<PathBuf> = rd.filter_map(|e| e.ok().map(|e| e.path())).filter(|p| p.extension().is_some_and(|e| e != "part")).collect();
                f.sort();
                v.extend(f);
            }
        }
        if v.is_empty() {
            return Err("nothing to bench: run `rig fetch` or pass files".into());
        }
        v
    } else {
        files
    };
    let sr = rate as f32;
    let n = (seconds * rate as f64) as usize;
    let x = signal(n, sr);
    println!("{rate} Hz, {block}-frame buffers ({:.2} ms), {seconds} s of audio per item", block as f64 / rate as f64 * 1000.0);
    println!("{:<34} {:<12} {:<34} {:>9} {:>9} {:>10}", "file", "format", "architecture", "avg us", "max us", "realtime x");
    let _fp = rig_audio::rt::DenormalScope::new();
    for f in files {
        let name = f.file_name().unwrap().to_string_lossy().to_string();
        let is_ir = f.extension().is_some_and(|e| e == "wav" || e == "flac");
        let kind = if is_ir {
            BlockKind::Ir { path: Some(f.clone()), samples: None, normalize: true }
        } else {
            BlockKind::Model { json: None, path: Some(f.clone()), slim: None, normalize: true }
        };
        let spec = ChainSpec {
            amp: Some(rig_audio::BlockSpec { id: "x".into(), kind, params: vec![], enabled: true, trails: None }),
            ..Default::default()
        };
        let (mut rack, mut graph) = rig_audio::Rack::new(sr, block, default_factory());
        let report = rack.set_chain(&spec).map_err(|e| e.to_string())?;
        let b = &report.blocks[0];
        if let Some(e) = &b.error {
            println!("{name:<34} error: {e}");
            continue;
        }
        let (format, arch) = match (&b.model, &b.ir) {
            (Some(m), _) => (format!("{:?}", m.format).to_lowercase() + if m.resampled { "*" } else { "" }, m.architecture.clone()),
            (_, Some(i)) => ("ir".to_string(), format!("{} ch, {} frames", i.channels, i.frames)),
            _ => (String::new(), String::new()),
        };
        let (mut l, mut r) = (vec![0.0f32; block], vec![0.0f32; block]);
        let mut worst = Duration::ZERO;
        let start = Instant::now();
        for (i, chunk) in x.chunks(block).enumerate() {
            let t = Instant::now();
            graph.process(chunk, &mut l[..chunk.len()], &mut r[..chunk.len()]);
            if i >= 16 {
                worst = worst.max(t.elapsed());
            }
        }
        let total = start.elapsed();
        let calls = x.len().div_ceil(block) as f64;
        println!(
            "{name:<34} {format:<12} {:<34} {:>9.1} {:>9.1} {:>10.1}",
            arch.chars().take(34).collect::<String>(),
            total.as_secs_f64() * 1e6 / calls,
            worst.as_secs_f64() * 1e6,
            seconds / total.as_secs_f64()
        );
    }
    println!("* resampled to {rate} Hz inside the block");
    Ok(())
}

fn print_meters(e: &Engine, t: f64) -> f32 {
    let Some(m) = e.meters() else { return 0.0 };
    let blocks: Vec<String> = m.meters.blocks.iter().map(|b| format!("{} {:.0}/{:.0}us", b.id, b.avg_us, b.max_us)).collect();
    let d = m.dropouts;
    let io = m.io_thread;
    let thread = format!(
        "callbacks {} frames, max {:.0}% (cpu {}){}{}",
        io.frames.map_or("?".into(), |[a, b]| if a == b { a.to_string() } else { format!("{a}-{b}") }),
        io.worst_wall * 100.0,
        io.worst_cpu.map_or("?".into(), |c| format!("{:.0}%", c * 100.0)),
        io.realtime.map_or(" not-rt".into(), |[p, c, k]| format!(" rt {p:.0}/{c:.0}/{k:.0}us")),
        match io.workgroup {
            Some(true) => " wg",
            Some(false) => " no-wg",
            None => "",
        }
    );
    println!(
        "{t:5.1}s  in {:6.1} dBFS{}  out {:6.1} dBFS{}  dsp {:4.1}% (max {:5.1}%)  {thread}  dropouts {} (cpu {} device {} bridge {})  ratio {:.5}  [{}]",
        db(m.meters.input.peak),
        if m.meters.input.clip { " CLIP" } else { "" },
        db(m.meters.output.peak),
        if m.meters.output.clip { " CLIP" } else { "" },
        m.meters.dsp_load * 100.0,
        m.meters.dsp_max_load * 100.0,
        d.total,
        d.cpu,
        d.device,
        d.bridge,
        m.drift_ratio,
        blocks.join(", ")
    );
    m.meters.dsp_max_load
}

fn run() -> Result<(), String> {
    let cli = Cli::parse();
    let cache = cache_dir(&cli);
    match cli.cmd {
        Cmd::Devices { host, json } => {
            let hosts = Engine::hosts();
            let devices = Engine::devices(host.as_deref()).map_err(|e| e.to_string())?;
            if json {
                println!("{}", serde_json::to_string_pretty(&serde_json::json!({ "hosts": hosts, "devices": devices })).unwrap());
            } else {
                for h in &hosts {
                    println!("host {}{}", h.name, if h.default { " (default)" } else { "" });
                }
                for d in &devices {
                    println!(
                        "{}\n  id {}\n  in {} / out {} ch{}{}, rates {:?} (default {:?}), buffers {:?}",
                        d.name,
                        d.id,
                        d.input_channels,
                        d.output_channels,
                        if d.default_input { ", default input" } else { "" },
                        if d.default_output { ", default output" } else { "" },
                        d.sample_rates,
                        d.default_sample_rate,
                        d.buffer_sizes
                    );
                }
            }
        }
        Cmd::Fetch => fetch(&cache)?,
        Cmd::Render { chain, input, output, rate, block, tail, channel } => {
            let spec = load_chain(&chain, &cache)?;
            let (x, file_rate) = read_mono(&input, channel.map(|c| c.saturating_sub(1)))?;
            let rate = rate.unwrap_or(file_rate);
            let x = if rate != file_rate { rig_audio::resample::resample(&x, file_rate as f64, rate as f64) } else { x };
            let t = Instant::now();
            let out = render(&spec, &x, RenderOptions { sample_rate: rate as f32, block, tail_seconds: tail, limit: true }, default_factory())?;
            let el = t.elapsed().as_secs_f64();
            write_wav(&output, rate, &out.left, Some(&out.right))?;
            println!("{} -> {} ({:.2} s audio in {:.2} s, {:.1}x realtime)", input.display(), output.display(), out.left.len() as f64 / rate as f64, el, out.left.len() as f64 / rate as f64 / el);
            for b in &out.report.blocks {
                println!("  {}: latency {} samples{}", b.id, b.latency_samples, b.model.as_ref().map(|m| format!(", {} {}", m.architecture, if m.resampled { "(resampled)" } else { "" })).unwrap_or_default());
            }
        }
        Cmd::Bench { files, block, rate, seconds } => bench(files, &cache, block, rate, seconds)?,
        Cmd::Audit { chains, output, threads } => {
            let n = if threads == 0 { std::thread::available_parallelism().map_or(4, |n| n.get()) } else { threads };
            audit::run(&chains, &output, n)?;
        }
        Cmd::Di { output, seconds, rate } => {
            let x = pluck((seconds * rate as f64) as usize, rate as f32);
            write_wav(&output, rate, &x, None)?;
            println!("wrote {}", output.display());
        }
        Cmd::LegacyParams { ids } => println!("{}", app_chain::legacy_params(&ids)),
        Cmd::Noise { chains, di, di_gain, di_seconds, block, stages, only, json } => noise::run(&chains, di.as_deref(), di_gain, di_seconds, block, stages, only.as_deref(), json.as_deref())?,
        Cmd::Run { chain, preset, every, dev, seconds, clip, master, measure, tuner } => {
            let pedals = app_chain::Pedals::default();
            let engine = Engine::with_factory(pedals.factory());
            let mut spec = match &chain {
                Some(c) => pick_chain(c, &cache, &pedals, preset.as_deref())?,
                None => ChainSpec::default(),
            };
            spec.master_db += master;
            let report = engine.set_chain(spec).map_err(|e| e.to_string())?;
            for b in &report.blocks {
                println!("block {}: {}", b.id, b.error.clone().unwrap_or_else(|| "ok".into()));
            }
            if let Some(c) = &clip {
                engine.player_load(c).map_err(|e| e.to_string())?;
                engine.player_set_mode(PlayerMode::ChainInput).map_err(|e| e.to_string())?;
                engine.player_play(true).map_err(|e| e.to_string())?;
            }
            engine.set_tuner(tuner);
            let active = engine.start(dev.config()).map_err(|e| e.to_string())?;
            println!("{}", serde_json::to_string_pretty(&active).unwrap());
            let events = engine.events();
            let start = Instant::now();
            let mut measured = !measure;
            let mut worst_dsp = 0.0f32;
            while start.elapsed().as_secs_f64() < seconds {
                std::thread::sleep(Duration::from_secs_f64(every.max(0.05)));
                while let Ok(ev) = events.try_recv() {
                    println!("event {}", serde_json::to_string(&ev).unwrap());
                }
                worst_dsp = worst_dsp.max(print_meters(&engine, start.elapsed().as_secs_f64()));
                if tuner {
                    if let Some(t) = engine.tuner() {
                        println!("       tuner {}{} {:+.1} cents ({:.2} Hz)", t.note, t.octave, t.cents, t.hz);
                    }
                }
                if !measured && start.elapsed() > Duration::from_millis(800) {
                    measured = true;
                    match engine.measure_latency(0.1) {
                        Ok(r) => println!("latency {}", serde_json::to_string_pretty(&r).unwrap()),
                        Err(e) => println!("latency measurement failed: {e}"),
                    }
                }
            }
            if let Some(r) = engine.latency() {
                println!("latency {}", serde_json::to_string_pretty(&r).unwrap());
            }
            if let Some(m) = engine.meters() {
                let min = start.elapsed().as_secs_f64() / 60.0;
                println!(
                    "summary {:.1} min @ {} frames: dropouts {} ({:.2}/min; cpu {} device {} bridge {}), bridge underruns {} overruns {}, dsp {:.1}% (worst {:.1}%)",
                    min,
                    active.buffer_size,
                    m.xruns,
                    m.xruns as f64 / min,
                    m.dropouts.cpu,
                    m.dropouts.device,
                    m.dropouts.bridge,
                    m.bridge_underruns,
                    m.bridge_overruns,
                    m.meters.dsp_load * 100.0,
                    worst_dsp * 100.0
                );
            }
            engine.stop();
        }
        Cmd::Latency { dev, level, buffers } => {
            let engine = Engine::new();
            engine.set_chain(ChainSpec { master_db: -120.0, ..Default::default() }).map_err(|e| e.to_string())?;
            for b in buffers {
                let mut cfg = dev.config();
                cfg.buffer_size = Some(b);
                let active = match engine.start(cfg) {
                    Ok(a) => a,
                    Err(e) => {
                        println!("buffer {b}: {e}");
                        continue;
                    }
                };
                std::thread::sleep(Duration::from_millis(600));
                match engine.measure_latency(level) {
                    Ok(r) => println!(
                        "buffer {b} @ {} Hz ({}): measured {} ms, estimated {:.2} ms (buffers {:.2}, in {:.2}, out {:.2}, bridge {:.2})",
                        active.sample_rate,
                        active.backend,
                        r.measured_ms.map_or("-".into(), |m| format!("{m:.2}")),
                        r.estimated_ms,
                        r.buffer_ms,
                        r.input.as_ref().map_or(0.0, |d| d.device_ms),
                        r.output.as_ref().map_or(0.0, |d| d.device_ms),
                        r.bridge_ms
                    ),
                    Err(e) => {
                        let r = engine.latency();
                        println!(
                            "buffer {b} @ {} Hz ({}): measurement failed ({e}); estimated {}",
                            active.sample_rate,
                            active.backend,
                            r.map_or("-".into(), |r| format!("{:.2} ms", r.estimated_ms))
                        )
                    }
                }
                if let Some(m) = engine.meters() {
                    println!("  dropouts {} (cpu {} device {} bridge {})", m.xruns, m.dropouts.cpu, m.dropouts.device, m.dropouts.bridge);
                }
                engine.stop();
            }
        }
    }
    Ok(())
}

fn main() {
    if let Err(e) = run() {
        eprintln!("error: {e}");
        std::process::exit(1);
    }
}
