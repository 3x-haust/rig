use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{Map, Value};
use std::collections::HashMap;

fn options<'de, D: Deserializer<'de>>(d: D) -> Result<Option<Vec<String>>, D::Error> {
    let v: Option<Vec<Option<String>>> = Option::deserialize(d)?;
    Ok(v.map(|v| v.into_iter().map(|s| s.unwrap_or_default()).collect()))
}

/// One control of a pedal as the UI shows it (`ParamDef` in src/audio/types.ts).
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct ParamDef {
    pub id: String,
    #[serde(default)]
    pub label: String,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub step: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kind: Option<String>,
    #[serde(default, deserialize_with = "options", skip_serializing_if = "Option::is_none")]
    pub options: Option<Vec<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub unit: Option<String>,
}

impl ParamDef {
    pub fn is_step1(&self) -> bool {
        self.step == Some(1.0)
    }

    pub fn kind_is(&self, k: &str) -> bool {
        self.kind.as_deref() == Some(k)
    }

    pub fn unit_is(&self, u: &str) -> bool {
        self.unit.as_deref() == Some(u)
    }

    pub fn has_options(&self) -> bool {
        self.options.as_ref().is_some_and(|o| !o.is_empty())
    }
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct Shelves {
    #[serde(rename = "bassHz")]
    pub bass_hz: f64,
    #[serde(rename = "trebleHz")]
    pub treble_hz: f64,
}

impl Default for Shelves {
    fn default() -> Self {
        Self { bass_hz: 100.0, treble_hz: 3000.0 }
    }
}

/// Set when the pedal uses one of the hand-built legacy models: legacy parameter id -> role.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct LegacySpec {
    pub model: String,
    pub roles: HashMap<String, String>,
}

/// Everything the sound needs to know about a catalog pedal. The UI builds it once per pedal
/// (`pedalSpec(p)` in crates/rig-dsp/harness/page.js) from `familyOf`, `pedalParams` and the catalog entry.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct PedalSpec {
    pub id: String,
    #[serde(default)]
    pub name: String,
    pub family: String,
    #[serde(default)]
    pub kind: Option<String>,
    #[serde(default)]
    pub category: Option<String>,
    #[serde(default)]
    pub voicing: Map<String, Value>,
    pub params: Vec<ParamDef>,
    pub roles: HashMap<String, String>,
    #[serde(default)]
    pub legacy: Option<LegacySpec>,
    #[serde(default)]
    pub cal: f64,
    #[serde(default)]
    pub shelves: Shelves,
    /// Set when a capture of this pedal or amp is the core: the controls the capture is conditioned on
    /// drive its inputs, the rest act on the sound around it.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub capture: Option<CaptureSpec>,
    /// Channel switches: position k of control `id` makes `groups[k]` the live controls; the controls of
    /// the other groups sit at their defaults (they belong to channels that are not selected).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selectors: Vec<Selector>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Selector {
    pub id: String,
    pub groups: Vec<Vec<String>>,
    /// Radio buttons (one per channel) instead of one multi-position switch: the last one pressed wins.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub buttons: Vec<String>,
}

#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct CaptureSpec {
    pub path: String,
    #[serde(default)]
    pub conditioning: Vec<String>,
}

pub type Values = HashMap<String, f64>;

pub fn num(v: &Map<String, Value>, key: &str, def: f64) -> f64 {
    v.get(key).and_then(Value::as_f64).unwrap_or(def)
}

pub fn has_num(v: &Map<String, Value>, key: &str) -> bool {
    v.get(key).is_some_and(Value::is_number)
}

pub fn text<'a>(v: &'a Map<String, Value>, key: &str) -> &'a str {
    v.get(key).and_then(Value::as_str).unwrap_or("")
}

pub fn truthy(v: &Map<String, Value>, key: &str) -> bool {
    match v.get(key) {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|x| x != 0.0 && !x.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(_) => true,
    }
}

pub fn num_list(v: &Map<String, Value>, key: &str) -> Option<Vec<f64>> {
    v.get(key)?.as_array().map(|a| a.iter().filter_map(Value::as_f64).collect())
}
