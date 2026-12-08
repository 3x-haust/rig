use super::spec::{ParamDef, Values};
use crate::util::clamp;
use std::collections::HashMap;

/// A switch sharing a knob's role (DRIVE ON, CONTOUR, a second BRIGHT) moves that role a third of the way.
const SWITCH_STEP: f64 = 0.3;

/// Roles whose first control picks a voicing by position or label: a knob sharing the role stays second.
const PICKS: [&str; 8] = ["mode", "type", "voice", "clip", "channel", "subdiv", "character", "gain_range"];

const CONT: [&str; 14] = ["depth", "pre", "rate", "time", "decay", "feedback", "tone", "mix", "q", "range", "manual", "hpf", "lpf", "damp"];

/// Port of `RoleView` (src/audio/families.ts): reads control values by role.
pub struct RoleView<'a> {
    order: Vec<&'a str>,
    by_role: HashMap<&'a str, Vec<&'a ParamDef>>,
    pub values: &'a Values,
}

impl<'a> RoleView<'a> {
    pub fn new(defs: &'a [ParamDef], roles: &'a HashMap<String, String>, values: &'a Values) -> Self {
        let mut order = Vec::new();
        let mut by_role: HashMap<&str, Vec<&ParamDef>> = HashMap::new();
        for d in defs {
            let r = roles.get(&d.id).map(String::as_str).unwrap_or(d.id.as_str());
            if !by_role.contains_key(r) {
                order.push(r);
            }
            by_role.entry(r).or_default().push(d);
        }
        for (r, l) in by_role.iter_mut() {
            if !PICKS.contains(r) {
                l.sort_by_key(|d| d.is_step1());
            }
        }
        Self { order, by_role, values }
    }

    pub fn from_pairs(pairs: Vec<(&'a str, &'a ParamDef)>, values: &'a Values) -> Self {
        let mut order = Vec::new();
        let mut by_role: HashMap<&str, Vec<&ParamDef>> = HashMap::new();
        for (r, d) in pairs {
            if !by_role.contains_key(r) {
                order.push(r);
            }
            by_role.entry(r).or_default().push(d);
        }
        Self { order, by_role, values }
    }

    pub fn has(&self, role: &str) -> bool {
        self.by_role.contains_key(role)
    }

    pub fn def(&self, role: &str) -> Option<&'a ParamDef> {
        self.by_role.get(role).and_then(|l| l.first().copied())
    }

    pub fn all(&self, role: &str) -> &[&'a ParamDef] {
        self.by_role.get(role).map(Vec::as_slice).unwrap_or(&[])
    }

    pub fn roles(&self) -> &[&'a str] {
        &self.order
    }

    pub fn value(&self, d: &ParamDef) -> f64 {
        self.values.get(&d.id).copied().filter(|v| v.is_finite()).unwrap_or(d.default)
    }

    fn t_of(role: &str, d: &ParamDef, v: f64) -> f64 {
        let n = d.max - d.min + 1.0;
        if d.is_step1() && n <= 4.0 && CONT.contains(&role) {
            return ((v - d.min).round() + 0.5) / n;
        }
        let span = d.max - d.min;
        clamp((v - d.min) / if span == 0.0 { 1.0 } else { span }, 0.0, 1.0)
    }

    pub fn t(&self, role: &str, fallback: f64) -> f64 {
        self.t_at(role, fallback, 0)
    }

    pub fn t_at(&self, role: &str, fallback: f64, i: usize) -> f64 {
        let Some(list) = self.by_role.get(role) else { return fallback };
        let Some(d) = list.get(i) else { return fallback };
        let mut t = Self::t_of(role, d, self.value(d));
        if i == 0 && role.ends_with("_on") {
            return list.iter().map(|o| Self::t_of(role, o, self.value(o))).fold(t, f64::max);
        }
        if i == 0 && list.len() > 1 {
            for o in &list[1..] {
                let k = if o.is_step1() { SWITCH_STEP } else { 1.0 };
                t += k * (Self::t_of(role, o, self.value(o)) - Self::t_of(role, o, o.default));
            }
        }
        clamp(t, 0.0, 1.0)
    }

    pub fn raw_at(&self, role: &str, i: usize) -> f64 {
        match self.by_role.get(role).and_then(|l| l.get(i)) {
            Some(d) => self.value(d) - d.min,
            None => 0.0,
        }
    }

    pub fn raw(&self, role: &str, fallback: f64) -> f64 {
        match self.def(role) {
            Some(d) => self.value(d),
            None => fallback,
        }
    }

    pub fn on(&self, role: &str, fallback: bool) -> bool {
        match self.def(role) {
            Some(_) if role.ends_with("_on") => self.all(role).iter().any(|d| self.value(d) >= 0.5),
            Some(d) => self.value(d) >= 0.5,
            None => fallback,
        }
    }

    pub fn option(&self, role: &str) -> &'a str {
        let Some(d) = self.def(role) else { return "" };
        let Some(opts) = d.options.as_ref().filter(|o| !o.is_empty()) else { return "" };
        let i = self.raw(role, 0.0).round();
        if i < 0.0 {
            return "";
        }
        opts.get(i as usize).map(String::as_str).unwrap_or("")
    }
}
