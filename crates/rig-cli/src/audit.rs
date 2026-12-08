//! Control audit: renders every photo control of every pedal and amp through the chain the app builds
//! (`scripts/audit-specs.mjs` writes the chains) and measures whether each control changes the sound.

use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use rig_audio::blocks::builtin;
use rig_audio::blocks::pedal::{capture_block, PedalSpecs};
use rig_audio::rig_dsp::{self, Block, Buffers, PedalMap, PedalSpec, Values};
use rig_audio::rt::DenormalScope;
use serde::{Deserialize, Serialize};

pub const SR: f32 = 48000.0;
const BLOCK: usize = 128;
/// A control is live when some pair of its positions differs by at least this much (residual relative
/// to the louder render, dB). A 1 dB level change gives about -19 dB.
pub const LIVE_DB: f64 = -20.0;
pub const NEAR_DB: f64 = -40.0;

#[derive(Deserialize)]
pub struct Chains {
    pub specs: HashMap<String, PedalSpec>,
    pub items: Vec<Item>,
}

#[derive(Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct Blk {
    pub kind: String,
    #[serde(default)]
    pub family: Option<String>,
    #[serde(default)]
    pub pedal: Option<String>,
    #[serde(default)]
    pub path: Option<PathBuf>,
    #[serde(default)]
    pub params: Vec<f32>,
    #[serde(default = "yes")]
    pub enabled: bool,
}

fn yes() -> bool {
    true
}

#[derive(Deserialize)]
pub struct Case {
    pub value: f64,
    pub blocks: Vec<Blk>,
}

#[derive(Deserialize)]
pub struct Group {
    #[serde(default)]
    pub with: Option<(String, f64)>,
    pub cases: Vec<Case>,
}

#[derive(Deserialize)]
pub struct Ctl {
    pub id: String,
    pub label: String,
    pub role: String,
    #[serde(rename = "type")]
    pub ty: String,
    #[serde(default)]
    pub cases: Vec<Case>,
    #[serde(default)]
    pub groups: Vec<Group>,
    #[serde(default)]
    pub inert: Option<String>,
}

#[derive(Deserialize)]
pub struct Item {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub category: String,
    #[serde(default)]
    pub family: Option<String>,
    pub sound: String,
    #[serde(default)]
    pub error: Option<String>,
    pub controls: Vec<Ctl>,
}

#[derive(Serialize)]
pub struct CtlResult {
    pub id: String,
    pub label: String,
    pub role: String,
    #[serde(rename = "type")]
    pub ty: String,
    pub positions: usize,
    pub diff_db: f64,
    pub whole_db: f64,
    pub level_db: (f64, f64),
    pub with: Option<(String, f64)>,
    pub verdict: &'static str,
    pub inert: Option<String>,
    pub error: Option<String>,
}

#[derive(Serialize)]
pub struct ItemResult {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub category: String,
    pub family: Option<String>,
    pub sound: String,
    pub error: Option<String>,
    pub controls: Vec<CtlResult>,
}

/// The DI clip used for every render: plucked notes and chords, a log sine sweep, then silence for tails.
pub fn signal() -> Vec<f32> {
    let sr = SR;
    let pl = crate::pluck((2.0 * sr) as usize, sr);
    let n = (0.75 * sr) as usize;
    let (f0, f1) = (40.0f64, 12000.0f64);
    let k = (f1 / f0).ln();
    let dur = n as f64 / sr as f64;
    let sweep = (0..n).map(|i| {
        let t = i as f64 / sr as f64;
        let ph = 2.0 * std::f64::consts::PI * f0 * dur / k * ((t / dur * k).exp() - 1.0);
        let fade = ((i.min(n - i)) as f64 / 480.0).min(1.0);
        (0.25 * ph.sin() * fade) as f32
    });
    let tail = crate::pluck((1.25 * sr) as usize, sr).into_iter().enumerate().map(|(i, v)| v * 0.12 * (-(i as f32) / (0.35 * sr)).exp());
    pl.into_iter().chain(sweep).chain(tail).collect()
}

pub struct Renderer {
    specs: PedalSpecs,
    maps: Mutex<HashMap<String, Arc<PedalMap>>>,
    models: Mutex<HashMap<PathBuf, Arc<str>>>,
}

pub struct Out {
    pub l: Vec<f32>,
    pub r: Vec<f32>,
}

impl Renderer {
    pub fn new(specs: HashMap<String, PedalSpec>) -> Self {
        Renderer { specs: Arc::new(specs.into_iter().collect()), maps: Mutex::default(), models: Mutex::default() }
    }

    fn map(&self, key: &str) -> Result<Arc<PedalMap>, String> {
        if let Some(m) = self.maps.lock().unwrap().get(key) {
            return Ok(m.clone());
        }
        let spec = self.specs.get(key).ok_or_else(|| format!("no spec {key}"))?.clone();
        let m = Arc::new(PedalMap::new(spec));
        self.maps.lock().unwrap().insert(key.to_string(), m.clone());
        Ok(m)
    }

    fn text(&self, p: &Path) -> Result<Arc<str>, String> {
        if let Some(t) = self.models.lock().unwrap().get(p) {
            return Ok(t.clone());
        }
        let t: Arc<str> = Arc::from(std::fs::read_to_string(p).map_err(|e| format!("{}: {e}", p.display()))?);
        self.models.lock().unwrap().insert(p.to_path_buf(), t.clone());
        Ok(t)
    }

    fn build(&self, b: &Blk) -> Result<Box<dyn Block>, String> {
        let mut block: Box<dyn Block>;
        let params: Vec<f32>;
        match (b.kind.as_str(), &b.pedal) {
            ("dsp", Some(key)) => {
                let map = self.map(key)?;
                let values: Values = map.spec.params.iter().enumerate().map(|(i, d)| (d.id.clone(), b.params.get(i).map_or(d.default, |v| *v as f64))).collect();
                params = map.params(&values);
                block = match map.spec.capture.as_ref() {
                    Some(c) => map.build_capture(capture_block(self.text(Path::new(&c.path))?, SR, BLOCK)?),
                    None => map.build(),
                };
            }
            ("dsp", None) => {
                let f = b.family.as_deref().unwrap_or("thru");
                block = rig_dsp::create(f).or_else(|| builtin(f)).ok_or_else(|| format!("unknown family {f}"))?;
                params = b.params.clone();
            }
            ("model", _) => {
                let p = b.path.as_ref().ok_or("model without path")?;
                block = capture_block(self.text(p)?, SR, BLOCK)?;
                params = b.params.clone();
            }
            (k, _) => return Err(format!("unsupported block kind {k}")),
        }
        block.prepare(SR, BLOCK);
        for (i, v) in params.iter().enumerate() {
            block.set_param(i, *v);
        }
        block.reset();
        Ok(block)
    }

    pub fn render(&self, blocks: &[Blk], x: &[f32]) -> Result<Out, String> {
        let mut chain: Vec<Box<dyn Block>> = blocks.iter().filter(|b| b.enabled).map(|b| self.build(b)).collect::<Result<_, _>>()?;
        let _fp = DenormalScope::new();
        let mut l = vec![0.0f32; x.len()];
        let mut r = vec![0.0f32; x.len()];
        for (k, chunk) in x.chunks(BLOCK).enumerate() {
            let off = k * BLOCK;
            let n = chunk.len();
            l[off..off + n].copy_from_slice(chunk);
            r[off..off + n].copy_from_slice(chunk);
            let mut io = Buffers { l: &mut l[off..off + n], r: &mut r[off..off + n], stereo: false };
            let mut stereo = false;
            for b in chain.iter_mut() {
                io.stereo = stereo;
                stereo = b.process(&mut io);
            }
            if !stereo {
                io.r.copy_from_slice(io.l);
            }
        }
        Ok(Out { l, r })
    }
}

fn rms(a: &[f32]) -> f64 {
    (a.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / a.len().max(1) as f64).sqrt()
}

pub fn level_db(o: &Out) -> f64 {
    20.0 * ((rms(&o.l) + rms(&o.r)) / 2.0).max(1e-12).log10()
}

/// Residual of `a - b` relative to the louder of the two, in dB, over both channels.
pub fn diff_db(a: &Out, b: &Out) -> f64 {
    let d: f64 = a.l.iter().zip(&b.l).chain(a.r.iter().zip(&b.r)).map(|(x, y)| ((*x - *y) as f64).powi(2)).sum();
    let ea: f64 = a.l.iter().chain(&a.r).map(|v| (*v as f64).powi(2)).sum();
    let eb: f64 = b.l.iter().chain(&b.r).map(|v| (*v as f64).powi(2)).sum();
    if ea.max(eb) < 1e-12 {
        return -200.0;
    }
    10.0 * (d / ea.max(eb)).max(1e-20).log10()
}

/// The largest residual over the three parts of the signal (notes, sweep, quiet dying note), each
/// relative to that part's louder render, so a control that only shapes tails or quiet passages
/// (a gate, a release) is measured against what it acts on. Parts quieter than −70 dBFS are skipped.
pub fn seg_db(a: &Out, b: &Out) -> f64 {
    let n = a.l.len().min(b.l.len());
    let cuts = [0, (2.0 * SR) as usize, (2.75 * SR) as usize, n];
    let mut best = -200.0f64;
    for w in cuts.windows(2) {
        let (s, e) = (w[0].min(n), w[1].min(n));
        if e <= s {
            continue;
        }
        let part = |o: &Out| Out { l: o.l[s..e].to_vec(), r: o.r[s..e].to_vec() };
        let (pa, pb) = (part(a), part(b));
        let ms = |o: &Out| o.l.iter().chain(&o.r).map(|v| (*v as f64).powi(2)).sum::<f64>() / (2 * (e - s)) as f64;
        if ms(&pa).max(ms(&pb)) < 1e-7 {
            continue;
        }
        best = best.max(diff_db(&pa, &pb));
    }
    best
}

fn finite(o: &Out) -> bool {
    o.l.iter().chain(&o.r).all(|v| v.is_finite())
}

struct GroupRun {
    diff: f64,
    whole: f64,
    levels: (f64, f64),
    error: Option<String>,
}

fn run_group(r: &Renderer, cases: &[Case], x: &[f32]) -> GroupRun {
    let mut outs = Vec::new();
    for c in cases {
        match r.render(&c.blocks, x) {
            Ok(o) if finite(&o) => outs.push(o),
            Ok(_) => return GroupRun { diff: f64::NAN, whole: f64::NAN, levels: (0.0, 0.0), error: Some(format!("non-finite output at {}", c.value)) },
            Err(e) => return GroupRun { diff: f64::NAN, whole: f64::NAN, levels: (0.0, 0.0), error: Some(e) },
        }
    }
    let (mut diff, mut whole) = (-200.0f64, -200.0f64);
    for i in 0..outs.len() {
        for j in i + 1..outs.len() {
            diff = diff.max(seg_db(&outs[i], &outs[j]));
            whole = whole.max(diff_db(&outs[i], &outs[j]));
        }
    }
    let lv: Vec<f64> = outs.iter().map(level_db).collect();
    GroupRun { diff, whole, levels: (lv.iter().cloned().fold(f64::INFINITY, f64::min), lv.iter().cloned().fold(f64::NEG_INFINITY, f64::max)), error: None }
}

pub fn verdict(diff: f64) -> &'static str {
    if diff >= LIVE_DB {
        "live"
    } else if diff >= NEAR_DB {
        "near-dead"
    } else {
        "dead"
    }
}

fn audit_item(r: &Renderer, it: &Item, x: &[f32]) -> ItemResult {
    let controls = it
        .controls
        .iter()
        .map(|c| {
            if let Some(why) = &c.inert {
                return CtlResult { id: c.id.clone(), label: c.label.clone(), role: c.role.clone(), ty: c.ty.clone(), positions: 0, diff_db: 0.0, whole_db: 0.0, level_db: (0.0, 0.0), with: None, verdict: "inert", inert: Some(why.clone()), error: None };
            }
            let mut best = GroupRun { diff: f64::NEG_INFINITY, whole: f64::NEG_INFINITY, levels: (0.0, 0.0), error: None };
            let mut with = None;
            let mut groups: Vec<(&[Case], Option<(String, f64)>)> = Vec::new();
            if !c.cases.is_empty() {
                groups.push((&c.cases, None));
            }
            for g in &c.groups {
                groups.push((&g.cases, g.with.clone()));
            }
            for (k, (cases, w)) in groups.into_iter().enumerate() {
                let g = run_group(r, cases, x);
                if g.error.is_some() {
                    best = g;
                    break;
                }
                if g.diff > best.diff {
                    with = if k == 0 && w.is_none() { None } else { w };
                    best = g;
                }
                if best.diff >= LIVE_DB {
                    break;
                }
            }
            let positions = c.cases.len().max(c.groups.first().map_or(0, |g| g.cases.len()));
            let v = if best.error.is_some() { "error" } else { verdict(best.diff) };
            CtlResult { id: c.id.clone(), label: c.label.clone(), role: c.role.clone(), ty: c.ty.clone(), positions, diff_db: (best.diff * 10.0).round() / 10.0, whole_db: (best.whole * 10.0).round() / 10.0, level_db: ((best.levels.0 * 10.0).round() / 10.0, (best.levels.1 * 10.0).round() / 10.0), with, verdict: v, inert: c.inert.clone(), error: best.error }
        })
        .collect();
    ItemResult { id: it.id.clone(), name: it.name.clone(), kind: it.kind.clone(), category: it.category.clone(), family: it.family.clone(), sound: it.sound.clone(), error: it.error.clone(), controls }
}

pub fn run(chains: &Path, out: &Path, threads: usize) -> Result<(), String> {
    let text = std::fs::read_to_string(chains).map_err(|e| format!("{}: {e}", chains.display()))?;
    let data: Chains = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", chains.display()))?;
    drop(text);
    let renderer = Renderer::new(data.specs);
    let x = signal();
    let items = data.items;
    let next = AtomicUsize::new(0);
    let results: Mutex<Vec<Option<ItemResult>>> = Mutex::new((0..items.len()).map(|_| None).collect());
    let done = AtomicUsize::new(0);
    std::thread::scope(|s| {
        for _ in 0..threads.max(1) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= items.len() {
                    break;
                }
                let res = audit_item(&renderer, &items[i], &x);
                results.lock().unwrap()[i] = Some(res);
                let d = done.fetch_add(1, Ordering::Relaxed) + 1;
                eprint!("\r{d}/{}", items.len());
            });
        }
    });
    eprintln!();
    let results: Vec<ItemResult> = results.into_inner().unwrap().into_iter().flatten().collect();
    let (mut live, mut total) = (0, 0);
    for it in &results {
        for c in it.controls.iter().filter(|c| c.inert.is_none()) {
            total += 1;
            if c.verdict == "live" {
                live += 1;
            }
        }
    }
    println!("{live}/{total} controls change the sound");
    std::fs::write(out, serde_json::to_string(&results).unwrap()).map_err(|e| e.to_string())
}
