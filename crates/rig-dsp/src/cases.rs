//! Reference cases recorded from the web version (tests/fixtures): rendering them with the native blocks
//! and comparing the measurements.

use crate::analysis::{self, measure, spectral_error, Metrics};
use crate::fam::{clip, compressor, gate};
use crate::pedal::{Model, Pedal, PedalSpec, Values};
use crate::{Block, Buffers};
use serde::Deserialize;
use std::collections::HashMap;

#[derive(Deserialize, Clone, Debug)]
pub struct Case {
    pub id: String,
    #[serde(rename = "type")]
    pub kind: String,
    #[serde(default)]
    pub pedal: Option<String>,
    #[serde(default)]
    pub model: Option<String>,
    #[serde(default)]
    pub worklet: Option<String>,
    pub family: String,
    #[serde(default)]
    pub values: Values,
    #[serde(default)]
    pub params: HashMap<String, serde_json::Value>,
    pub signals: Vec<String>,
}

#[derive(Deserialize)]
pub struct Fixtures {
    pub cases: Vec<Case>,
    pub specs: HashMap<String, PedalSpec>,
}

pub fn fixtures_dir() -> std::path::PathBuf {
    std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures")
}

pub fn load() -> (Fixtures, HashMap<String, HashMap<String, Metrics>>, Vec<f32>) {
    let dir = fixtures_dir();
    let f: Fixtures = serde_json::from_slice(&std::fs::read(dir.join("cases.json")).unwrap()).unwrap();
    let web = serde_json::from_slice(&std::fs::read(dir.join("web.json")).unwrap()).unwrap();
    let di = analysis::read_wav(&std::fs::read(dir.join("di.wav")).unwrap()).unwrap().1.remove(0);
    (f, web, di)
}

fn pnum(c: &Case, k: &str) -> f32 {
    c.params.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0) as f32
}

/// The native block for a case, with its values applied.
pub fn block(c: &Case, specs: &HashMap<String, PedalSpec>) -> Box<dyn Block> {
    match c.kind.as_str() {
        "pedal" => {
            let mut p = Pedal::new(specs[c.pedal.as_ref().unwrap()].clone());
            p.set_values(&c.values);
            Box::new(p)
        }
        "model" => {
            let mut m = Model::new(c.model.as_ref().unwrap()).unwrap_or_else(|| panic!("no model {:?}", c.model));
            m.set_values(&c.values);
            Box::new(m)
        }
        _ => match c.worklet.as_deref().unwrap() {
            "clip" => {
                let mut b = clip::ClipBlock::new();
                b.set_param(0, pnum(c, "pre"));
                let shape = c.params["shape"].as_str().unwrap();
                b.set_param(1, crate::dsp::clip::SHAPES.iter().position(|s| *s == shape).unwrap() as f32);
                Box::new(b)
            }
            w @ ("comp" | "limiter") => {
                let mut b = compressor::RawComp::new(w == "limiter");
                for (i, k) in ["threshold", "knee", "ratio", "attack", "release"].iter().enumerate() {
                    b.set_param(i, pnum(c, k));
                }
                Box::new(b)
            }
            _ => {
                let mut b = gate::NoiseGate::raw();
                b.set_param(0, pnum(c, "threshold"));
                b.set_param(1, pnum(c, "release"));
                Box::new(b)
            }
        },
    }
}

pub fn render(b: &mut dyn Block, x: &[f32], frames: usize) -> (Vec<f32>, Vec<f32>) {
    b.prepare(analysis::SR, frames);
    let mut l = x.to_vec();
    let mut r = vec![0.0f32; x.len()];
    for (cl, cr) in l.chunks_mut(frames).zip(r.chunks_mut(frames)) {
        let mut io = Buffers { l: cl, r: cr, stereo: false };
        if !b.process(&mut io) {
            io.r.copy_from_slice(io.l);
        }
    }
    (l, r)
}

pub fn run(c: &Case, specs: &HashMap<String, PedalSpec>, di: &[f32]) -> HashMap<String, Metrics> {
    c.signals
        .iter()
        .map(|s| {
            let x = analysis::signal(s, di).unwrap();
            let mut b = block(c, specs);
            let (l, r) = render(b.as_mut(), &x, 64);
            (s.clone(), measure(s, &x, &l, &r))
        })
        .collect()
}

/// How far the native rendering is from the web one, per measurement. `None` where it does not apply.
#[derive(Debug, Default, Clone)]
pub struct Diff {
    pub level_db: f64,
    pub imp_level_db: f64,
    pub di_spec_db: Option<f64>,
    pub sweep_spec_db: Option<f64>,
    pub imp_spec_db: Option<f64>,
    pub thd_db: Option<f64>,
    pub decay_ratio: Option<f64>,
    pub echo_ms: Option<f64>,
    pub rate_ratio: Option<f64>,
    pub env_db: Option<f64>,
}

impl Diff {
    pub fn worst_spec(&self) -> f64 {
        [self.di_spec_db, self.sweep_spec_db, self.imp_spec_db].into_iter().flatten().fold(0.0, f64::max)
    }
}

fn env_error(a: &[f64], b: &[f64]) -> Option<f64> {
    let pairs: Vec<(f64, f64)> = a.iter().zip(b).filter(|(x, y)| x.max(**y) > -60.0).map(|(x, y)| (*x, *y)).collect();
    if pairs.len() < 10 {
        return None;
    }
    let off = pairs.iter().map(|(x, y)| x - y).sum::<f64>() / pairs.len() as f64;
    Some((pairs.iter().map(|(x, y)| (x - y - off).powi(2)).sum::<f64>() / pairs.len() as f64).sqrt())
}

pub fn compare(rust: &HashMap<String, Metrics>, web: &HashMap<String, Metrics>) -> Diff {
    let mut d = Diff::default();
    let mut levels = Vec::new();
    for (s, w) in web {
        let Some(r) = rust.get(s) else { continue };
        if w.level_db > -100.0 || r.level_db > -100.0 {
            if matches!(s.as_str(), "imp" | "imp_long" | "sines") {
                let v = r.level_db - w.level_db;
                if v.abs() > d.imp_level_db.abs() {
                    d.imp_level_db = v;
                }
            } else {
                levels.push(r.level_db - w.level_db);
            }
        }
        match s.as_str() {
            "di" => {
                d.di_spec_db = Some(spectral_error(&r.bands, &w.bands, w.bands.iter().cloned().fold(f64::MIN, f64::max) - 50.0));
                d.env_db = env_error(&r.env, &w.env);
            }
            "sweep" => d.sweep_spec_db = Some(spectral_error(&r.bands, &w.bands, w.bands.iter().cloned().fold(f64::MIN, f64::max) - 50.0)),
            "imp" => {
                let top = w.resp.iter().cloned().fold(f64::MIN, f64::max);
                d.imp_spec_db = Some(spectral_error(&r.resp, &w.resp, top - 40.0));
            }
            "sines" => {
                let errs: Vec<f64> = w.steps.iter().zip(&r.steps).filter(|(a, b)| a[3].max(b[3]) > -50.0).map(|(a, b)| (a[3] - b[3]).abs()).collect();
                if !errs.is_empty() {
                    d.thd_db = Some(errs.iter().cloned().fold(0.0, f64::max));
                }
            }
            "imp_long" => {
                let ratios: Vec<f64> = w.decay.iter().zip(&r.decay).skip(1).take(3).filter(|(a, _)| **a > 0.05).map(|(a, b)| b / a).collect();
                if !ratios.is_empty() {
                    d.decay_ratio = Some((ratios.iter().map(|v| v.ln()).sum::<f64>() / ratios.len() as f64).exp());
                }
                if let (Some(a), Some(b)) = (w.echo_ms, r.echo_ms) {
                    d.echo_ms = Some(b - a);
                }
            }
            "mod" => {
                if let (Some(a), Some(b)) = (w.rate_hz, r.rate_hz) {
                    d.rate_ratio = Some(b / a);
                }
            }
            _ => {}
        }
    }
    d.level_db = levels.iter().cloned().fold(0.0, |a: f64, v| if v.abs() > a.abs() { v } else { a });
    d
}
