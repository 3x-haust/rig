//! Chain specs as the app sends them (catalog pedals carry their `pedal` spec), and the pedal-aware DSP
//! factory the app uses, so the CLI can run and measure the app's presets.

use std::collections::HashMap;
use std::path::Path;
use std::sync::{Arc, Mutex};

use rig_audio::blocks::{builtin, DspFactory};
use rig_audio::rig_dsp::{self, PedalMap, PedalSpec};
use rig_audio::spec::ChainSpec;
use serde_json::Value;

const PEDAL: &str = "pedal:";

#[derive(Clone, Default)]
pub struct Pedals(Arc<Mutex<HashMap<String, PedalSpec>>>);

impl Pedals {
    pub fn factory(&self) -> DspFactory {
        let specs = self.0.clone();
        Arc::new(move |family: &str| {
            if let Some(id) = family.strip_prefix(PEDAL) {
                let spec = specs.lock().unwrap().get(id).cloned()?;
                let map = PedalMap::new(spec);
                return Some(match map.spec.capture.as_ref() {
                    Some(c) => {
                        let text: Arc<str> = Arc::from(std::fs::read_to_string(&c.path).ok()?);
                        map.build_capture(Box::new(rig_audio::blocks::pedal::LazyModel::new(text)))
                    }
                    None => map.build(),
                });
            }
            rig_dsp::create(family).or_else(|| builtin(family))
        })
    }

    /// Turns an app chain (JSON) into an engine chain: pedal knob values become block params.
    pub fn chain(&self, mut v: Value) -> Result<ChainSpec, String> {
        let mut blocks: Vec<&mut Value> = Vec::new();
        let obj = v.as_object_mut().ok_or("chain is not an object")?;
        let mut rest: Vec<&mut Value> = Vec::new();
        for (k, x) in obj.iter_mut() {
            match k.as_str() {
                "pre" | "post" => rest.push(x),
                "amp" | "cab" => blocks.push(x),
                _ => {}
            }
        }
        for list in rest {
            if let Some(a) = list.as_array_mut() {
                blocks.extend(a.iter_mut());
            }
        }
        for b in blocks {
            let Some(b) = b.as_object_mut() else { continue };
            let Some(raw) = b.remove("pedal") else {
                if b.get("kind").and_then(Value::as_str) == Some("dsp") {
                    let fam = b.get("family").and_then(Value::as_str).unwrap_or_default().to_string();
                    if rig_dsp::create(&fam).is_none() && builtin(&fam).is_none() {
                        b.insert("family".into(), "thru".into());
                    }
                }
                continue;
            };
            if raw.is_null() {
                continue;
            }
            let ps: PedalSpec = serde_json::from_value(raw).map_err(|e| e.to_string())?;
            let knobs: Vec<f64> = b.get("params").and_then(Value::as_array).map(|a| a.iter().filter_map(Value::as_f64).collect()).unwrap_or_default();
            let values: rig_dsp::Values = ps.params.iter().enumerate().map(|(i, d)| (d.id.clone(), knobs.get(i).copied().unwrap_or(d.default))).collect();
            let map = PedalMap::new(ps.clone());
            b.insert("params".into(), serde_json::to_value(map.params(&values)).unwrap());
            let key = match ps.capture.as_ref() {
                Some(c) => format!("{}|{}", ps.id, c.path),
                None => ps.id.clone(),
            };
            b.insert("family".into(), format!("{PEDAL}{key}").into());
            self.0.lock().unwrap().insert(key, ps);
        }
        serde_json::from_value(v).map_err(|e| e.to_string())
    }
}

/// A named app chain, as `scripts/factory-chains.mjs` writes them.
pub struct Named {
    pub name: String,
    pub spec: ChainSpec,
}

/// Reads either one chain or a list of `{ name, spec }`.
pub fn read(path: &Path, pedals: &Pedals) -> Result<Vec<Named>, String> {
    let text = std::fs::read_to_string(path).map_err(|e| format!("{}: {e}", path.display()))?;
    let v: Value = serde_json::from_str(&text).map_err(|e| format!("{}: {e}", path.display()))?;
    match v {
        Value::Array(items) => items
            .into_iter()
            .map(|it| {
                let name = it.get("name").and_then(Value::as_str).unwrap_or("?").to_string();
                let spec = pedals.chain(it.get("spec").cloned().ok_or("entry without spec")?)?;
                Ok(Named { name, spec })
            })
            .collect(),
        other => Ok(vec![Named { name: path.file_stem().map(|s| s.to_string_lossy().into_owned()).unwrap_or_default(), spec: pedals.chain(other)? }]),
    }
}

pub fn legacy_params(ids: &[String]) -> Value {
    let mut out = serde_json::Map::new();
    let all: Vec<String> = rig_dsp::pedal::legacy::MODELS.iter().map(|m| m.id.to_string()).collect();
    for id in if ids.is_empty() { &all[..] } else { ids } {
        let Some(m) = rig_dsp::pedal::legacy::model(id) else { continue };
        let params: Vec<Value> = m
            .params
            .iter()
            .map(|p| {
                let mut o = serde_json::json!({ "id": p.id, "label": p.label, "min": p.min, "max": p.max, "default": p.default, "step": p.step });
                if p.min == 0.0 && p.max == 1.0 && p.step == 1.0 {
                    o["kind"] = "switch".into();
                }
                if p.db {
                    o["unit"] = "dB".into();
                }
                o
            })
            .collect();
        out.insert(id.clone(), Value::Array(params));
    }
    Value::Object(out)
}
