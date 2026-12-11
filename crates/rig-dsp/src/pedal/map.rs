use super::legacy;
use super::options::{diff_effect, index_effect, option_effect, re, ClipKind, Effect};
use super::options::{BASS, ECHO, GAIN, INPUT, LEVEL, MID, MOD, OCT_UP, PRESENCE, TREBLE, TREM};
use super::params::Params;
use super::roles::RoleView;
use super::spec::{has_num, num, num_list, text, truthy, ParamDef, PedalSpec, Values};
use crate::dsp::clip::SPAN;
use crate::dsp::reverb::Space;
use crate::fam::around::{A, INFO as AROUND_INFO};
use crate::fam::{chorus, compressor, delay, drive, eq, gate, octave, phaser, reverb, tremolo, volume, wah};
use crate::util::{clamp, db_to_gain, exp_map, level_taper, rc_sweep, taper, Taper};
use std::collections::{HashMap, HashSet};
use std::f64::consts::PI;

/// How a role is handled when a core already models it (`Center` in src/audio/around.ts).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Center {
    Native,
    Shared,
    Range(f64, f64),
}

pub const DRIVE_FAMILIES: [&str; 7] = ["overdrive-soft", "overdrive-transparent", "overdrive-amp", "distortion-hard", "fuzz-germanium", "fuzz-muff", "boost"];

pub fn is_drive(fam: &str) -> bool {
    DRIVE_FAMILIES.contains(&fam) || fam == "bass-preamp"
}

/// `CAL_TARGET` in families.ts: the loudness the calibration aims each family at, in dB.
pub fn cal_target(fam: &str) -> f64 {
    if is_drive(fam) {
        4.0
    } else if fam == "compressor" {
        2.0
    } else if matches!(fam, "volume" | "wah" | "noise-gate") {
        0.0
    } else {
        0.5
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Core {
    Drive,
    BassPreamp,
    Compressor,
    Gate,
    Wah,
    Eq,
    Chorus,
    Flanger,
    Phaser,
    Vibe,
    Tremolo,
    Delay,
    Reverb,
    Octave,
    Synth,
    Freeze,
    RingMod,
    Lofi,
    Volume,
    Thru,
    Legacy(&'static str),
}

const SKIP: &str = r"^(band:|util$|ramp$|freeze$|subdiv$|script$|order$|tone_bypass$|gain_b$|gain_select$|mode_native$)";

struct Switch {
    effects: Vec<Option<Effect>>,
    core_reads: bool,
}

/// Whether the core itself reads a selector's position (so the generic per-position step stays off).
fn core_reads_index(fam: &str, role: &str, d: &ParamDef, n: usize) -> bool {
    match fam {
        "vibe" | "phaser" => role == "mode" && d.kind_is("button"),
        "delay-digital" | "delay-analog" | "delay-tape" => role == "mode" && n >= 4,
        _ => false,
    }
}

/// The structure of the web `Around` for one pedal: which roles it reads and which sections exist.
struct AroundPlan {
    roles: Vec<String>,
    switches: HashMap<String, Switch>,
    on: Vec<(A, bool)>,
    capture: bool,
    drive_core: bool,
    bass_hz: f64,
}

fn label_hz(label: &str) -> Vec<f64> {
    re!(r"(?i)\d+(?:\.\d+)?\s*k?")
        .find_iter(label)
        .map(|m| {
            let s = m.as_str();
            let v: f64 = re!(r"^\d+(?:\.\d+)?").find(s).map_or(f64::NAN, |n| n.as_str().parse().unwrap_or(f64::NAN));
            if s.to_lowercase().contains('k') {
                v * 1000.0
            } else {
                v
            }
        })
        .filter(|x| *x >= 20.0)
        .collect()
}

/// Positions that only change what the footswitch does (`inertReason` in src/engine/roles.ts): the
/// app shows them without a handle, so they must not fall back to a generic per-position step.
fn footswitch_only(opts: &[String]) -> bool {
    let up: Vec<String> = opts.iter().filter(|o| !o.is_empty()).map(|o| o.to_uppercase()).collect();
    up.len() > 1 && (up.iter().all(|o| re!(r"^(UN)?LATCH$|^MOMENTARY$|^BYPASS$|^ALT$").is_match(o)) || up.iter().all(|o| re!(r"^(MUTE|REDUCTION)$").is_match(o)))
}

fn is_switch(d: &ParamDef, role: &str) -> bool {
    d.is_step1() && (d.kind_is("switch") || d.kind_is("button") || (d.kind_is("knob") && (d.options.is_some() || re!(r"^(voice|mode|type)$").is_match(role))))
}

impl AroundPlan {
    /// `own`: roles the core handles itself, which then don't switch on the generic compressor. A noise
    /// gate's release would otherwise put a 4:1 / -24 dB / +9 dB compressor in front of the gate and lift
    /// the noise it is meant to cut, and a compressor's own knobs a second compressor in front of it (or
    /// around a capture of it, which already is the pedal's compression).
    fn new(spec: &PedalSpec, capture: bool, drive_core: bool, own: &HashMap<String, Center>) -> Self {
        let empty = Values::new();
        let r = RoleView::new(&spec.params, &spec.roles, &empty);
        let skip = re!(SKIP);
        let roles: Vec<String> = r.roles().iter().filter(|x| !skip.is_match(x)).map(|x| x.to_string()).collect();
        let option_roles = re!(r"^(voice|mode|type|character|character2|gain_range|clip|channel)$");
        let mut switches = HashMap::new();
        for role in &roles {
            for (k, d) in r.all(role).iter().enumerate() {
                if !is_switch(d, role) {
                    continue;
                }
                let n = (d.max - d.min + 1.0).max(0.0) as usize;
                let opts = d.options.clone().unwrap_or_default();
                if footswitch_only(&opts) {
                    continue;
                }
                let mut effects: Vec<Option<Effect>> = (0..n).map(|i| opts.get(i).filter(|o| !o.is_empty()).and_then(|o| option_effect(role, o))).collect();
                let mut parsed = effects.iter().any(Option::is_some);
                let audible = |e: &Effect| e.num.iter().any(|v| *v != 0.0) || e.mid_hz.is_some() || e.bass_hz.is_some() || e.hpf.is_some() || e.lpf.is_some() || e.ratio.is_some() || (e.clip.is_some() && k == 0 && drive_core);
                if parsed && n > 1 && option_roles.is_match(role) && !effects.iter().flatten().any(audible) {
                    let clips: Vec<Option<ClipKind>> = effects.iter().map(|e| e.as_ref().and_then(|e| e.clip)).collect();
                    effects = (0..n).map(|i| Some(Effect { clip: clips[i], ..index_effect(role, i, n) })).collect();
                }
                let mut index = false;
                if !parsed && option_roles.is_match(role) && n > 1 {
                    effects = (0..n).map(|i| Some(index_effect(role, i, n))).collect();
                    parsed = true;
                    index = true;
                }
                if parsed {
                    let core_reads = index && core_reads_index(&spec.family, role, d, n);
                    switches.insert(if k > 0 { format!("{role}#{k}") } else { role.clone() }, Switch { effects, core_reads });
                }
            }
        }
        let all: Vec<&Effect> = switches.values().flat_map(|s| s.effects.iter().flatten()).collect();
        let want = |rs: &[&str]| rs.iter().any(|x| roles.iter().any(|r| r == x));
        let want_own = |rs: &[&str]| rs.iter().any(|x| roles.iter().any(|r| r == x && !matches!(own.get(r.as_str()), Some(Center::Native))));
        let eff_num = |k: usize| all.iter().any(|e| e.num[k] != 0.0);
        let eff_hpf = all.iter().any(|e| e.hpf.is_some_and(|v| v != 0.0));
        let eff_lpf = all.iter().any(|e| e.lpf.is_some_and(|v| v != 0.0));
        let eff_ratio = switches
            .iter()
            .filter(|(k, _)| !matches!(own.get(k.split('#').next().unwrap_or(k)), Some(Center::Native)))
            .flat_map(|(_, s)| s.effects.iter().flatten())
            .any(|e| e.ratio.is_some_and(|v| v != 0.0));
        let eff_vib = all.iter().any(|e| e.vibrato);
        let sat_needed = (!capture && !drive_core && (want(&["gain"]) || eff_num(GAIN))) || want(&["bias"]);
        let on = vec![
            (A::ON_HPF, want(&["hpf"]) || eff_hpf),
            (A::ON_SAT, sat_needed || want(&["sat_on"])),
            (A::ON_BIAS, want(&["bias"])),
            (A::ON_COMP, want_own(&["ratio", "attack", "release", "attack_release", "amount"]) || eff_ratio),
            (A::ON_GATE, want(&["threshold", "gate"])),
            (A::ON_BASS, want(&["bass", "growl", "grunt", "bass_freq", "bass_boost"]) || eff_num(BASS)),
            (A::ON_LOMID, want(&["lomid", "lomid_freq"])),
            (A::ON_MID, want(&["mid", "mid_freq", "mid_boost", "scoop", "shape", "push", "crunch"]) || eff_num(MID)),
            (A::ON_HIMID, want(&["himid", "himid_freq"])),
            (A::ON_LF, want(&["lf", "resonance"])),
            (A::ON_HF, want(&["hf"])),
            (A::ON_TREBLE, want(&["treble"]) || eff_num(TREBLE)),
            (A::ON_PRESENCE, want(&["presence", "bite", "cut"]) || eff_num(PRESENCE)),
            (A::ON_BRIGHT, want(&["bright"])),
            (A::ON_TILT, want(&["tone", "character", "character2", "color", "tone2"])),
            (A::ON_PEAK, want(&["manual", "q", "range", "freq"])),
            (A::ON_LPF, want(&["filter", "lpf"]) || eff_lpf),
            (A::ON_DAMP, want(&["damp"])),
            (A::ON_S2, want(&["gain2", "level2", "stage2_on"])),
            (A::ON_OCT, want(&["up"]) || eff_num(OCT_UP)),
            (A::ON_DOWN, want(&["down"])),
            (A::ON_DOWN2, want(&["down2"])),
            (A::ON_PITCH, want(&["pitch"])),
            (A::ON_MOD, want(&["rate", "depth", "mod", "wave", "half"]) || eff_num(MOD) || eff_vib),
            (A::ON_DIFF, want(&["diffuse"])),
            (A::ON_ECHO, want(&["time", "feedback", "echo_time", "echo_mix"]) || eff_num(ECHO)),
            (A::ON_AMB, want(&["decay", "pre", "amb_on"])),
            (A::ON_TREM, want(&["trem", "trem_rate", "trem_depth"]) || eff_num(TREM)),
        ];
        Self { roles, switches, on, capture, drive_core, bass_hz: spec.shelves.bass_hz }
    }

    fn has_section(&self, a: A) -> bool {
        self.on.iter().any(|(s, v)| *s as usize == a as usize && *v)
    }

    /// Port of `Around.update`: the Around parameters for these control values.
    /// How far the voicing switches the core does not read itself sit from their default positions
    /// (what a drive core's MODE/VOICE switches add to its gain and clipping, relative to the calibrated
    /// default voicing).
    fn switch_effect(&self, r: &RoleView, center: &dyn Fn(&str) -> Option<Center>) -> Effect {
        let mut e = Effect::default();
        let mut base = Effect::default();
        for role in &self.roles {
            if center(role) == Some(Center::Native) {
                continue;
            }
            for k in 0..r.all(role).len() {
                let key = if k > 0 { format!("{role}#{k}") } else { role.clone() };
                let Some(sw) = self.switches.get(&key) else { continue };
                if sw.core_reads {
                    continue;
                }
                let d = r.all(role)[k];
                let i = (r.value(d) - d.min).round().max(0.0) as usize;
                let i0 = (d.default - d.min).round().max(0.0) as usize;
                if i == i0 {
                    continue;
                }
                if let Some(Some(fx)) = sw.effects.get(i) {
                    e.add(fx);
                }
                if let Some(Some(fx)) = sw.effects.get(i0) {
                    base.add(fx);
                }
            }
        }
        e.num[GAIN] -= base.num[GAIN];
        if base.clip.is_some() && e.clip == base.clip {
            e.clip = None;
        }
        e
    }

    fn params(&self, r: &RoleView, center: &dyn Fn(&str) -> Option<Center>, treble_hz: f64) -> Vec<f32> {
        let mut out: Vec<f32> = AROUND_INFO.params.iter().map(|p| p.default).collect();
        let mut put = |a: A, v: f64| out[a as usize] = v as f32;
        for (a, v) in &self.on {
            put(*a, if *v { 1.0 } else { 0.0 });
        }
        let mut e = Effect::default();
        let mut act: HashMap<&str, f64> = HashMap::new();
        for role in &self.roles {
            let c = center(role);
            if c == Some(Center::Native) {
                continue;
            }
            for k in 1..r.all(role).len() {
                if let Some(x) = self.switches.get(&format!("{role}#{k}")) {
                    if !(c == Some(Center::Shared) && x.core_reads) {
                        if let Some(Some(fx)) = x.effects.get(r.raw_at(role, k).round().max(0.0) as usize) {
                            e.add(fx);
                        }
                    }
                }
            }
            if let Some(sw) = self.switches.get(role) {
                if !(c == Some(Center::Shared) && sw.core_reads) {
                    let i = (r.raw(role, 0.0) - r.def(role).map_or(0.0, |d| d.min)).round();
                    let at = |i: f64| if i >= 0.0 { sw.effects.get(i as usize).and_then(Option::as_ref) } else { None };
                    if let Some(Center::Range(c0, c1)) = c {
                        let ci = (c0 * (sw.effects.len() as f64 - 1.0)).round();
                        if c0 == c1 && i != ci {
                            if let Some(d) = diff_effect(at(i), at(ci)) {
                                e.add(&d);
                            }
                        }
                        continue;
                    }
                    if let Some(fx) = at(i) {
                        e.add(fx);
                    }
                    continue;
                }
            }
            if c == Some(Center::Shared) {
                continue;
            }
            let t = r.t(role, 0.5);
            let v = match c {
                Some(Center::Range(c0, c1)) => {
                    let neutral = match role.as_str() {
                        "level" | "level2" | "wet" => 0.5,
                        "dry" => 0.0,
                        "blend" | "mix" => 1.0,
                        _ => 0.5,
                    };
                    clamp(neutral + t - clamp(t, c0, c1), -0.5, 1.5)
                }
                _ => t,
            };
            act.insert(role.as_str(), v);
        }
        let has = |x: &str| act.contains_key(x);
        let tv = |x: &str| act.get(x).copied().unwrap_or(0.5);
        let on = |x: &str| act.get(x).is_none_or(|v| *v >= 0.5);

        let mut in_db = e.num[INPUT];
        if has("input") {
            in_db += (tv("input") - 0.5) * 24.0;
        }
        if has("pad") && tv("pad") >= 0.5 {
            in_db -= 10.0;
        }
        if self.capture {
            in_db += (if has("gain") { (tv("gain") - 0.5) * 24.0 } else { 0.0 }) + e.num[GAIN];
        }
        put(A::IN_GAIN, db_to_gain(in_db));

        let sat_db = (if has("gain") && !self.capture { tv("gain") * 30.0 } else { 0.0 }) + if self.capture { 0.0 } else { e.num[GAIN] };
        let sat_on = (has("gain") || e.num[GAIN] != 0.0 || has("bias")) && on("sat_on");
        if self.has_section(A::ON_SAT) {
            let lin = db_to_gain(sat_db);
            put(A::SAT_PRE, if sat_on { lin / SPAN } else { 0.0 });
            put(A::SAT_POST, if sat_on { 1.0 / lin.powf(0.75) } else { 0.0 });
            put(A::SAT_DRY, if sat_on { 0.0 } else { 1.0 });
            put(A::BIAS, if has("bias") { (tv("bias") - 0.5) * 0.9 } else { 0.0 });
        }

        if self.has_section(A::ON_COMP) {
            let ratio = e.ratio.unwrap_or(if has("ratio") { exp_map(1.5, 20.0, tv("ratio")) } else { 4.0 });
            let thr = if has("amount") { -6.0 - tv("amount") * 40.0 } else { -24.0 };
            put(A::COMP_RATIO, ratio);
            put(A::COMP_THR, thr);
            let ar = has("attack_release").then(|| tv("attack_release"));
            put(A::COMP_ATK, exp_map(0.0001, 0.1, if has("attack") { tv("attack") } else { ar.unwrap_or(0.4) }));
            put(A::COMP_REL, exp_map(0.03, 1.5, if has("release") { tv("release") } else { ar.unwrap_or(0.4) }));
            put(A::COMP_MAKE, db_to_gain(-thr * (1.0 - 1.0 / ratio) * 0.5));
        }

        let boost_knob = !r.def("boost").is_some_and(ParamDef::is_step1);
        let mut boost_db = if has("boost") {
            if boost_knob {
                tv("boost") * 15.0
            } else if tv("boost") >= 0.5 {
                9.0
            } else {
                0.0
            }
        } else if has("boost_on") && !has("level2") {
            9.0
        } else {
            0.0
        };
        if !on("boost_on") {
            boost_db = 0.0;
        }
        let order = r.option("order").to_lowercase();
        let post = order.contains("drive first")
            || re!(r"^(od|drive|dist|fuzz)\s*[→>▸]").is_match(&order)
            || (order.is_empty() && r.def("order").is_some_and(ParamDef::is_step1) && r.raw_at("order", 0) >= 0.5);
        put(A::BOOST, if post { 1.0 } else { db_to_gain(boost_db) });

        let core_on = on("core_on");
        let (mut wet, mut clean) = if core_on { (1.0, 0.0) } else { (0.0, 1.0) };
        let bl = if has("blend") { Some(tv("blend")) } else if has("mix") { Some(tv("mix")) } else { None };
        if let (Some(b), true) = (bl, core_on) {
            wet = (clamp(b, 0.0, 1.0) * PI / 2.0).sin();
            clean = (clamp(b, 0.0, 1.0) * PI / 2.0).cos();
        }
        if has("wet") && core_on {
            wet *= level_taper(tv("wet"));
        }
        if has("dry") {
            clean += level_taper(tv("dry")) * 0.5;
        }
        put(A::WET, wet);
        put(A::CLEAN, clean);

        put(A::HPF_HZ, (if has("hpf") { exp_map(20.0, 500.0, tv("hpf")) } else { 10.0 }).max(e.hpf.unwrap_or(10.0)));

        let mut db = e.num[BASS] + if has("bass") { (tv("bass") - 0.5) * 24.0 } else { 0.0 };
        if has("growl") && tv("growl") >= 0.5 {
            db += 6.0;
        }
        if has("bass_boost") && tv("bass_boost") >= 0.5 {
            db += 6.0;
        }
        if has("grunt") && !self.switches.contains_key("grunt") && tv("grunt") >= 0.5 {
            db += 4.0;
        }
        put(A::BASS_DB, db);
        let bf = r.def("bass_freq");
        let hzs = bf.map(|d| label_hz(&d.label)).unwrap_or_default();
        let bass_hz = e.bass_hz.or_else(|| {
            if has("bass_freq") {
                if bf.is_some_and(ParamDef::is_step1) && hzs.len() >= 2 {
                    hzs.get(tv("bass_freq").round().max(0.0) as usize).copied()
                } else {
                    Some(exp_map(40.0, 250.0, tv("bass_freq")))
                }
            } else {
                Some(self.bass_hz)
            }
        });
        put(A::BASS_HZ, bass_hz.unwrap_or(self.bass_hz));

        let band = |role: &str, freq_role: &str, f_def: f64| -> (f64, f64) {
            let db = if has(role) { (tv(role) - 0.5) * 24.0 } else { 0.0 };
            let f_def = r.def(role).and_then(|d| label_hz(&d.label).first().copied()).unwrap_or(f_def);
            let fd = r.def(freq_role);
            let hzs = fd.map(|d| label_hz(&d.label)).unwrap_or_default();
            let i = r.raw(freq_role, 0.0).round();
            let from_opt = self.switches.get(freq_role).and_then(|s| s.effects.get(i.max(0.0) as usize)).and_then(|e| e.as_ref()).and_then(|e| e.mid_hz);
            let f = from_opt.unwrap_or_else(|| {
                if has(freq_role) {
                    if fd.is_some_and(ParamDef::is_step1) && hzs.len() >= 2 {
                        hzs[clamp(i, 0.0, hzs.len() as f64 - 1.0) as usize]
                    } else {
                        exp_map(f_def / 3.0, f_def * 3.0, tv(freq_role))
                    }
                } else {
                    f_def
                }
            });
            (db, f)
        };
        let (d, f) = band("lomid", "lomid_freq", 500.0);
        put(A::LOMID_DB, d);
        put(A::LOMID_HZ, f);
        let (d, f) = band("himid", "himid_freq", 1500.0);
        put(A::HIMID_DB, d);
        put(A::HIMID_HZ, f);

        let mut db = e.num[MID] + if has("mid") { (tv("mid") - 0.5) * 20.0 } else { 0.0 };
        if has("mid_boost") {
            db += 6.0 * r.all("mid_boost").iter().filter(|d| r.value(d) - d.min >= 0.5 * (d.max - d.min)).count() as f64;
        }
        if has("scoop") {
            db -= if r.def("scoop").is_some_and(ParamDef::is_step1) { 8.0 * r.all("scoop").iter().filter(|d| r.value(d) - d.min >= 0.5).count() as f64 } else { tv("scoop") * 12.0 };
        }
        if has("shape") {
            db += (tv("shape") - 0.5) * 16.0;
        }
        if has("push") && tv("push") >= 0.5 {
            db += 4.0;
        }
        if has("crunch") && tv("crunch") >= 0.5 {
            db += 3.0;
        }
        put(A::MID_DB, db);
        let md = r.def("mid_freq");
        let hzs = md.map(|d| label_hz(&d.label)).unwrap_or_default();
        let i = r.raw("mid_freq", 0.0).round();
        let own = r.def("mid").and_then(|d| label_hz(&d.label).first().copied());
        let mid_hz = e.mid_hz.filter(|_| !has("mid_freq")).unwrap_or_else(|| {
            if has("mid_freq") {
                if md.is_some_and(ParamDef::is_step1) && hzs.len() >= 2 {
                    hzs[clamp(i, 0.0, hzs.len() as f64 - 1.0) as usize]
                } else {
                    exp_map(200.0, 3000.0, tv("mid_freq"))
                }
            } else {
                own.unwrap_or(800.0)
            }
        });
        put(A::MID_HZ, mid_hz);
        put(A::LF_DB, if has("lf") { (tv("lf") - 0.5) * 24.0 } else { 0.0 } + if has("resonance") { (tv("resonance") - 0.5) * 12.0 } else { 0.0 });
        put(A::HF_DB, if has("hf") { (tv("hf") - 0.5) * 30.0 } else { 0.0 });
        put(A::TREBLE_DB, e.num[TREBLE] + if has("treble") { (tv("treble") - 0.5) * 24.0 } else { 0.0 });
        put(A::TREBLE_HZ, treble_hz);
        put(A::PRESENCE_DB, e.num[PRESENCE] + if has("presence") { (tv("presence") - 0.5) * 20.0 } else { 0.0 } + if has("bite") && tv("bite") >= 0.5 { 9.0 } else { 0.0 } - if has("cut") { (tv("cut") - 0.5) * 14.0 } else { 0.0 });
        let br = r.def("bright");
        put(
            A::BRIGHT_DB,
            if has("bright") {
                if br.is_some_and(ParamDef::is_step1) {
                    r.all("bright").iter().filter(|d| d.is_step1()).map(|d| 6.0 * (r.value(d) - d.min) / (d.max - d.min).max(1.0)).sum::<f64>()
                } else {
                    tv("bright") * 10.0
                }
            } else {
                0.0
            },
        );
        let mut tilt = 0.0;
        for x in ["tone", "color", "character", "character2"] {
            if has(x) {
                tilt += (tv(x) - 0.5) * if x.starts_with("character") { 10.0 } else { 16.0 };
            }
        }
        if has("voice") && r.def("voice").is_some_and(|d| !d.is_step1()) {
            tilt += (tv("voice") - 0.5) * 10.0;
        }
        if has("tone2") && on("stage2_on") {
            tilt += (tv("tone2") - 0.5) * 10.0;
        }
        put(A::TILT_DB, tilt);
        let pr = ["manual", "range", "freq"].into_iter().find(|x| has(x));
        put(A::PEAK_HZ, pr.map_or(1000.0, |x| exp_map(250.0, 3500.0, tv(x))));
        put(A::PEAK_DB, match pr {
            Some("range") => 6.0,
            Some(_) => 9.0,
            None if has("q") => 6.0,
            None => 0.0,
        });
        put(A::PEAK_Q, if has("q") { exp_map(0.7, 10.0, tv("q")) } else { 2.0 });
        let mut f = 20000.0;
        if has("filter") {
            f = exp_map(16000.0, 600.0, tv("filter"));
        }
        if has("lpf") {
            f = f.min(exp_map(800.0, 20000.0, tv("lpf")));
        }
        if let Some(l) = e.lpf.filter(|v| *v != 0.0) {
            f = f.min(l);
        }
        put(A::LPF_HZ, f);
        put(A::DAMP_HZ, if has("damp") { exp_map(16000.0, 1500.0, tv("damp")) } else { 20000.0 });

        let s2_section = self.has_section(A::ON_S2);
        if s2_section {
            let generic = self.drive_core && has("stage2_on") && !has("gain2") && !has("level2");
            let s2 = on("stage2_on") && (has("gain2") || has("level2") || generic);
            let drive = has("gain2") || generic;
            let lin = db_to_gain(if has("gain2") { tv("gain2") * 30.0 } else if generic { 12.0 } else { 0.0 });
            let l2 = if has("level2") { level_taper(tv("level2")) } else { 1.0 };
            put(A::S2_PRE, if s2 && drive { lin / SPAN } else { 0.0 });
            put(A::S2_POST, if s2 && drive { l2 / lin.powf(0.75) } else { 0.0 });
            put(A::S2_DRY, if s2 && drive { 0.0 } else if s2 { l2 } else { 1.0 });
        }
        put(A::OCT_UP, (if has("up") { tv("up") } else { 0.0 }) + e.num[OCT_UP]);
        for (key, lvl) in [("down", A::P_DOWN), ("down2", A::P_DOWN2), ("pitch", A::P_PITCH)] {
            if has(key) {
                put(lvl, if key == "pitch" { 1.0 } else { tv(key) } * 1.1);
            }
        }
        if has("pitch") {
            put(A::PITCH_SEMIS, ((tv("pitch") - 0.5) * 24.0).round());
        }
        put(A::P_DRY, if has("pitch") { 0.5 } else { 1.0 });
        if self.has_section(A::ON_MOD) {
            let m = (if has("mod") {
                if r.def("mod").is_some_and(ParamDef::is_step1) {
                    if tv("mod") >= 0.5 {
                        0.7
                    } else {
                        0.0
                    }
                } else {
                    tv("mod")
                }
            } else {
                0.0
            }) + e.num[MOD];
            let depth = if has("depth") {
                tv("depth")
            } else if m != 0.0 {
                m
            } else if has("rate") || has("wave") {
                0.5
            } else {
                0.0
            };
            let mut rate = if has("rate") { exp_map(0.1, 8.0, tv("rate")) } else { 0.9 };
            if has("half") && tv("half") >= 0.5 {
                rate /= 2.0;
            }
            put(A::MOD_RATE, rate);
            if has("wave") {
                put(A::MOD_WAVE, if tv("wave") >= 0.5 { 1.0 } else { 0.0 });
            }
            put(A::MOD_DEPTH_MS, depth * 4.0);
            put(A::MOD_WET, if depth > 0.0 { if e.vibrato { 1.0 } else { 0.6 } } else { 0.0 });
            put(A::MOD_DRY, if depth > 0.0 { if e.vibrato { 0.0 } else { 0.8 } } else { 1.0 });
        }
        put(A::DIFFUSE, if has("diffuse") { tv("diffuse") * 0.9 } else { 0.0 });
        let tr = ["echo_time", "time"].into_iter().find(|x| has(x));
        put(A::ECHO_MS, tr.map_or(320.0, |x| exp_map(0.04, 0.9, tv(x)) * 1000.0));
        put(A::ECHO_FB, if has("feedback") { tv("feedback") * 0.85 } else { 0.3 });
        put(A::ECHO_WET, (if has("echo_mix") { tv("echo_mix") } else if has("time") || has("feedback") { 0.4 } else { 0.0 }) + e.num[ECHO]);
        let amb = on("amb_on") && (has("decay") || has("pre"));
        put(A::AMB_MS, (0.035 + if has("pre") { tv("pre") * 0.2 } else { 0.0 }) * 1000.0);
        put(A::AMB_FB, if has("decay") { 0.3 + tv("decay") * 0.6 } else { 0.5 });
        put(A::AMB_WET, if amb { 0.4 } else { 0.0 });
        put(A::TREM_DEPTH, clamp(e.num[TREM] + if has("trem_depth") { tv("trem_depth") } else if has("trem_rate") { 0.5 } else { 0.0 }, 0.0, 1.0) * 0.5);
        put(A::TREM_RATE, if has("trem_rate") { exp_map(TREM_HZ.0, TREM_HZ.1, tv("trem_rate")) } else { 4.5 });
        let mut o = db_to_gain(e.num[LEVEL] + if post { boost_db } else { 0.0 });
        if has("level") {
            o *= level_taper(tv("level"));
        }
        if has("level2") && !s2_section && on("boost_on") {
            o *= level_taper(tv("level2"));
        }
        if has("position") {
            o *= tv("position").powi(2) * 1.6;
        }
        if has("out_boost") && tv("out_boost") >= 0.5 {
            o *= db_to_gain(10.0);
        }
        let muted = if r.def("mute").and_then(|d| d.options.as_ref()).is_some_and(|o| o.iter().any(|x| x.to_lowercase().contains("mute"))) { r.option("mute").to_lowercase().contains("mute") } else { has("mute") && tv("mute") >= 0.5 };
        if r.has("mute") && muted {
            o = 0.0;
        }
        put(A::OUT, o);
        let gate_off = r.all("gate").iter().any(|d| d.is_step1()) && !r.all("gate").iter().any(|d| d.is_step1() && r.value(d) - d.min >= 0.5);
        let gate_thr = if gate_off && has("gate") {
            -100.0
        } else if has("threshold") {
            -85.0 + tv("threshold") * 60.0
        } else if has("gate") && !r.def("gate").is_some_and(ParamDef::is_step1) && tv("gate") > 0.02 {
            -85.0 + tv("gate") * 55.0
        } else if has("gate") && tv("gate") >= 0.5 {
            -55.0
        } else {
            -100.0
        };
        put(A::GATE_THR, gate_thr);
        out
    }
}

/// Around parameters `now` relative to `base` (the same controls at their defaults): level and EQ changes
/// apply as differences, effect sends and the compressor only as far as a control is turned past its
/// default, and sections left neutral are switched off so the defaults pass the core through untouched.
fn relative_around(now: &[f32], base: &[f32]) -> Vec<f32> {
    let mut out = now.to_vec();
    let n = |a: A| now[a as usize] as f64;
    let b = |a: A| base[a as usize] as f64;
    let mut put = |a: A, v: f64| out[a as usize] = v as f32;
    let ratio = |a: A, neutral: f64| if b(a) > 1e-9 { n(a) / b(a) } else if n(a) > 1e-9 { n(a) } else { neutral };
    let more = |a: A| (n(a) - b(a)).max(0.0);
    for a in [A::BASS_DB, A::LOMID_DB, A::MID_DB, A::HIMID_DB, A::LF_DB, A::HF_DB, A::TREBLE_DB, A::PRESENCE_DB, A::BRIGHT_DB, A::TILT_DB, A::PEAK_DB] {
        put(a, n(a) - b(a));
    }
    put(A::IN_GAIN, ratio(A::IN_GAIN, 1.0));
    put(A::BOOST, ratio(A::BOOST, 1.0));
    put(A::OUT, ratio(A::OUT, 1.0));
    put(A::P_DRY, ratio(A::P_DRY, 1.0));
    put(A::HPF_HZ, (10.0 * n(A::HPF_HZ) / b(A::HPF_HZ).max(1.0)).max(10.0));
    put(A::LPF_HZ, (20000.0 * n(A::LPF_HZ) / b(A::LPF_HZ).max(1.0)).min(20000.0));
    put(A::DAMP_HZ, (20000.0 * n(A::DAMP_HZ) / b(A::DAMP_HZ).max(1.0)).min(20000.0));
    let wet0 = b(A::WET);
    put(A::WET, if wet0 > 1e-3 { (n(A::WET) / wet0).min(4.0) } else { 1.0 });
    put(A::CLEAN, (more(A::CLEAN) / wet0.max(1.0)).min(4.0));
    let (thr0, thr) = (b(A::GATE_THR), n(A::GATE_THR));
    put(A::GATE_THR, if thr > thr0 && thr0 < 0.0 { -100.0 + (thr - thr0) * 100.0 / -thr0 } else { -100.0 });
    let push = ((b(A::COMP_THR) - n(A::COMP_THR)) / 40.0 + (n(A::COMP_RATIO) - b(A::COMP_RATIO)) / 16.0).clamp(0.0, 1.0);
    let (c_ratio, c_thr) = (1.0 + 3.0 * (push * 4.0).min(1.0), -6.0 - 40.0 * push);
    put(A::COMP_RATIO, c_ratio);
    put(A::COMP_THR, c_thr);
    put(A::COMP_MAKE, db_to_gain(-c_thr * (1.0 - 1.0 / c_ratio) * 0.5));
    for a in [A::OCT_UP, A::P_DOWN, A::P_DOWN2, A::P_PITCH, A::MOD_WET, A::DIFFUSE, A::ECHO_WET, A::AMB_WET, A::TREM_DEPTH] {
        put(a, more(a));
    }
    if more(A::MOD_WET) == 0.0 {
        put(A::MOD_DRY, 1.0);
    }
    let s2_same = [A::S2_PRE, A::S2_POST, A::S2_DRY].iter().all(|&a| n(a) == b(a));
    if s2_same {
        put(A::S2_PRE, 0.0);
        put(A::S2_POST, 0.0);
        put(A::S2_DRY, 1.0);
    }
    let v = |out: &[f32], a: A| out[a as usize] as f64;
    let off = |out: &[f32]| -> Vec<A> {
        let mut o = Vec::new();
        let zero = |a: A| v(out, a).abs() < 1e-6;
        let mut when = |c: bool, a: A| {
            if c {
                o.push(a)
            }
        };
        when(v(out, A::HPF_HZ) <= 10.0, A::ON_HPF);
        when(v(out, A::SAT_DRY) >= 1.0 && zero(A::BIAS), A::ON_SAT);
        when(zero(A::BIAS), A::ON_BIAS);
        when(v(out, A::COMP_RATIO) <= 1.0, A::ON_COMP);
        when(v(out, A::GATE_THR) <= -100.0, A::ON_GATE);
        when(zero(A::BASS_DB), A::ON_BASS);
        when(zero(A::LOMID_DB), A::ON_LOMID);
        when(zero(A::MID_DB), A::ON_MID);
        when(zero(A::HIMID_DB), A::ON_HIMID);
        when(zero(A::LF_DB), A::ON_LF);
        when(zero(A::HF_DB), A::ON_HF);
        when(zero(A::TREBLE_DB), A::ON_TREBLE);
        when(zero(A::PRESENCE_DB), A::ON_PRESENCE);
        when(zero(A::BRIGHT_DB), A::ON_BRIGHT);
        when(zero(A::TILT_DB), A::ON_TILT);
        when(zero(A::PEAK_DB), A::ON_PEAK);
        when(v(out, A::LPF_HZ) >= 20000.0, A::ON_LPF);
        when(v(out, A::DAMP_HZ) >= 20000.0, A::ON_DAMP);
        when(v(out, A::S2_DRY) == 1.0 && zero(A::S2_PRE) && zero(A::S2_POST), A::ON_S2);
        when(zero(A::OCT_UP), A::ON_OCT);
        when(zero(A::P_DOWN), A::ON_DOWN);
        when(zero(A::P_DOWN2), A::ON_DOWN2);
        when(zero(A::P_PITCH) && v(out, A::P_DRY) == 1.0, A::ON_PITCH);
        when(zero(A::MOD_WET), A::ON_MOD);
        when(zero(A::DIFFUSE), A::ON_DIFF);
        when(zero(A::ECHO_WET), A::ON_ECHO);
        when(zero(A::AMB_WET), A::ON_AMB);
        when(zero(A::TREM_DEPTH), A::ON_TREM);
        o
    };
    for a in off(&out) {
        out[a as usize] = 0.0;
    }
    out
}

/// Amp tremolo ("vibrato" on Fender) speed range.
pub const TREM_HZ: (f64, f64) = (4.3, 8.0);

fn natives(list: &[&str], shared: &[&str]) -> HashMap<String, Center> {
    list.iter().map(|r| (r.to_string(), Center::Native)).chain(shared.iter().map(|r| (r.to_string(), Center::Shared))).collect()
}

fn clip_shape(fam: &str, v: &serde_json::Map<String, serde_json::Value>) -> &'static str {
    let c = text(v, "clipping");
    if c.contains("hard") || c.contains("mosfet") || c.contains("led") {
        "hard"
    } else if c.contains("germanium") {
        "germanium"
    } else if c.contains("tube") {
        "tube"
    } else if c.contains("asym") {
        "asym"
    } else if c.contains("soft") {
        "soft"
    } else if fam == "distortion-hard" {
        "hard"
    } else if fam == "fuzz-germanium" {
        "asym"
    } else if fam == "overdrive-amp" {
        "tube"
    } else {
        "soft"
    }
}

fn clip_from_options(r: &RoleView) -> Option<&'static str> {
    for role in r.roles() {
        let Some(d) = r.def(role) else { continue };
        if !d.is_step1() {
            continue;
        }
        let i = r.raw(role, 0.0).round();
        let o = d.options.as_ref().and_then(|o| if i >= 0.0 { o.get(i as usize) } else { None }).filter(|o| !o.is_empty());
        if let Some(o) = o {
            if let Some(c) = option_effect(role, o).and_then(|e| e.clip) {
                return Some(if c == ClipKind::Hard { "hard" } else { "asym" });
            }
        } else if *role == "clip" {
            let n = d.max - d.min + 1.0;
            let u = if n > 1.0 { i / (n - 1.0) } else { 0.0 };
            if u > 0.66 {
                return Some("hard");
            }
            if u > 0.33 {
                return Some("asym");
            }
            return None;
        }
    }
    None
}

fn shape_index(name: &str) -> f64 {
    crate::dsp::clip::SHAPES.iter().position(|s| *s == name).unwrap_or(0) as f64
}

/// `reverbIrFor` in families.ts, returning the space of the tank that replaces each IR.
pub fn reverb_space(v: &serde_json::Map<String, serde_json::Value>, name: &str, option: &str) -> Space {
    let o = option.to_lowercase();
    if o.contains("spring") || o == "'60s" {
        return Space::Spring;
    }
    if o.contains("plate") || o == "'70s" {
        return Space::Plate;
    }
    if o.contains("room") {
        return Space::Room;
    }
    if re!(r"shimmer|cloud|bloom|swell|star|chorale|flerb|modul|shim").is_match(&o) {
        return Space::Star;
    }
    if o.contains("hall") || o.contains("dynamic") || o.contains("church") || o == "'80s" {
        return Space::Hall;
    }
    let ty = text(v, "type");
    let name = name.to_lowercase();
    if ty == "spring" || name.contains("spring") {
        return Space::Spring;
    }
    if ty == "plate" || name.contains("plate") {
        return Space::Plate;
    }
    if ty == "room" || name.contains("room") {
        return Space::Room;
    }
    if re!(r"shimmer|space|cloud|sky|ambient|star").is_match(&name) {
        return Space::Star;
    }
    Space::Hall
}

/// Length of each web IR in seconds and the mid-band (500 Hz–2 kHz) T20 decay of the IR after the
/// web's `shapeDecay(keep)` for keep = 0.15, 0.20 … 1.0 (tests/fixtures/irs.json, `fixtures irs`).
const IR_SECONDS: [f64; 5] = [3.0, 2.293, 1.122, 4.004, 3.503];
const IR_RT: [[f64; 18]; 5] = [
    [0.741, 0.854, 0.998, 1.113, 1.253, 1.324, 1.408, 1.469, 1.563, 1.613, 1.669, 1.735, 1.803, 1.808, 1.851, 1.858, 1.889, 2.845],
    [0.532, 0.642, 0.712, 0.787, 0.835, 0.886, 0.917, 0.956, 0.987, 1.017, 1.053, 1.066, 1.082, 1.108, 1.128, 1.152, 1.17, 1.506],
    [0.221, 0.262, 0.294, 0.32, 0.339, 0.354, 0.364, 0.383, 0.391, 0.405, 0.41, 0.418, 0.428, 0.437, 0.443, 0.45, 0.453, 0.571],
    [1.143, 1.352, 1.562, 1.755, 1.953, 2.177, 2.362, 2.509, 2.691, 2.814, 2.913, 3.016, 3.124, 3.207, 3.298, 3.348, 3.407, 5.589],
    [1.011, 1.395, 1.734, 2.131, 2.485, 2.825, 3.189, 3.568, 3.923, 4.244, 4.645, 5.033, 5.388, 5.72, 6.101, 6.481, 6.7, 4.333],
];

/// Wet trim (dB) that gives each tank the energy of the web's loudness-normalised, decay-shaped IR at the
/// same keep values (`cargo run --example reverb_cal`).
const IR_TRIM_DB: [[f64; 18]; 5] = [
    [-8.30, -7.73, -7.50, -7.32, -7.27, -7.11, -7.02, -6.93, -6.91, -6.84, -6.82, -6.82, -6.84, -6.76, -6.74, -6.68, -6.67, -6.40],
    [-11.00, -10.15, -9.57, -9.17, -8.86, -8.62, -8.42, -8.26, -8.13, -8.02, -7.93, -7.84, -7.75, -7.70, -7.64, -7.59, -7.54, -6.26],
    [-7.87, -7.33, -6.98, -6.72, -6.53, -6.37, -6.25, -6.15, -6.06, -5.99, -5.92, -5.87, -5.83, -5.79, -5.75, -5.72, -5.69, -5.10],
    [3.20, 2.88, 2.57, 2.32, 2.07, 1.77, 1.58, 1.47, 1.29, 1.21, 1.17, 1.11, 1.03, 1.00, 0.95, 0.95, 0.93, 0.20],
    [0.26, -1.29, -2.19, -3.01, -3.55, -3.99, -4.38, -4.75, -5.03, -5.26, -5.53, -5.76, -5.94, -6.09, -6.26, -6.41, -6.46, -0.78],
];

fn by_keep(t: &[f64; 18], keep: f64) -> f64 {
    if keep >= 0.98 {
        return t[17];
    }
    let x = (clamp(keep, 0.15, 0.95) - 0.15) / 0.05;
    let i = (x.floor() as usize).min(15);
    t[i] + (t[i + 1] - t[i]) * (x - i as f64)
}

/// The decay (RT60, s) that gives the tank the decay the web IR has for `keep` (the fraction `shapeDecay` keeps).
pub fn reverb_rt(space: Space, keep: f64) -> f64 {
    by_keep(&IR_RT[space as usize], keep)
}

pub fn reverb_trim(space: Space, keep: f64) -> f64 {
    db_to_gain(by_keep(&IR_TRIM_DB[space as usize], keep))
}

pub fn reverb_ir_seconds(space: Space) -> f64 {
    IR_SECONDS[space as usize]
}

const INTERVALS: [(&str, f64); 9] = [("oct", 12.0), ("2 oct", 24.0), ("5th", 7.0), ("4th", 5.0), ("3rd", 4.0), ("b3rd", 3.0), ("2nd", 2.0), ("6th", 9.0), ("7th", 10.0)];

fn interval(s: &str) -> Option<f64> {
    INTERVALS.iter().find(|(k, _)| *k == s).map(|(_, v)| *v)
}

fn whammy_interval(opt: &str) -> Option<(f64, f64)> {
    let o = opt.to_lowercase();
    let o = o.trim();
    if o.contains("dive") {
        return Some((0.0, -24.0));
    }
    if o.contains("detune") {
        return Some((0.15, 0.15));
    }
    let dir = if o.contains("down") { -1.0 } else { 1.0 };
    if let Some(c) = re!(r"^(b?\d\w*|oct)/(b?\d\w*|oct)$").captures(o) {
        return Some((-interval(&c[1]).unwrap_or(0.0), interval(&c[2]).unwrap_or(0.0)));
    }
    if let Some(c) = re!(r"^(2 oct|oct|b?\d(?:st|nd|rd|th))").captures(o) {
        return Some((0.0, dir * interval(&c[1]).unwrap_or(12.0)));
    }
    None
}

/// Everything needed to turn a catalog pedal's control values into block parameters: the Rust side of
/// `pedalDsp` (src/audio/pedal.ts). Control thread only; the audio side is the block from [`PedalMap::build`].
pub struct PedalMap {
    pub spec: PedalSpec,
    core: Core,
    native: HashMap<String, Center>,
    dsp: AroundPlan,
    cap: AroundPlan,
    legacy_roles: Vec<(String, String)>,
    cond: Vec<Option<usize>>,
    cond_native: HashMap<String, Center>,
    reverb: bool,
    freeze: bool,
    multi: Option<Box<Multi>>,
    dual: Option<Box<DualMap>>,
}

/// A pedal with two engines (`voicing.dual`, from DUAL in src/engine/roles.ts): A is the pedal without
/// B's controls, B a pedal of its own family built from its controls (or a copy of A's), switched on by
/// its footswitch and routed by the order control.
struct DualMap {
    a: PedalMap,
    b: PedalMap,
    a_on: Option<String>,
    on: Option<String>,
    order: Option<String>,
    orders: Vec<usize>,
    /// A routing switch that sets both engines and their order per position: (id, [(A on, B on, order)]).
    select: Option<(String, Vec<(bool, bool, usize)>)>,
}

impl DualMap {
    fn new(spec: &PedalSpec) -> Option<Self> {
        let cfg = spec.voicing.get("dual")?.as_object()?;
        let ids = |v: Option<&serde_json::Value>| -> Vec<String> { v.and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_str().map(String::from)).collect()).unwrap_or_default() };
        let id = |k: &str| cfg.get(k).and_then(|x| x.as_str()).map(String::from);
        let (a_on, on, order) = (id("a_on"), id("on"), id("order"));
        let b = cfg.get("b").and_then(|x| x.as_object())?;
        let a = cfg.get("a").and_then(|x| x.as_object());
        let b_ids = ids(b.get("ids"));
        let shared = ids(b.get("shared"));
        let all = b.get("shared").and_then(|x| x.as_str()) == Some("all");
        let sel_id = cfg.get("select").and_then(|x| x.get("id")).and_then(|x| x.as_str()).map(String::from);
        let ctl: Vec<String> = [&a_on, &on, &order, &sel_id].into_iter().flatten().map(|x| x.trim_start_matches('!').to_string()).collect();
        let child = |keep: &dyn Fn(&str) -> bool, part: Option<&serde_json::Map<String, serde_json::Value>>| {
            let mut sub = spec.clone();
            sub.voicing.remove("dual");
            sub.selectors.clear();
            sub.capture = None;
            if let Some(part) = part {
                if let Some(f) = part.get("family").and_then(|x| x.as_str()) {
                    sub.family = f.to_string();
                    sub.voicing.clear();
                }
                if let Some(v) = part.get("voicing").and_then(|x| x.as_object()) {
                    sub.voicing.extend(v.clone());
                }
                if let Some(r) = part.get("roles").and_then(|x| x.as_object()) {
                    for (k, v) in r {
                        if let Some(v) = v.as_str() {
                            sub.roles.insert(k.clone(), v.to_string());
                        }
                    }
                }
            }
            for d in &spec.params {
                if !keep(&d.id) || ctl.contains(&d.id) {
                    sub.roles.insert(d.id.clone(), "util".into());
                }
            }
            let mut m = PedalMap::new(sub);
            m.reverb = false;
            m.freeze = false;
            m
        };
        let a_map = child(&|x| all || !b_ids.iter().any(|b| b == x) || shared.iter().any(|s| s == x), a);
        let b_map = child(&|x| all || b_ids.iter().any(|b| b == x) || shared.iter().any(|s| s == x), Some(b));
        let orders = cfg.get("orders").and_then(|x| x.as_array()).map(|a| a.iter().filter_map(|x| x.as_u64().map(|v| v as usize)).collect()).unwrap_or_else(|| vec![0, 1]);
        let select = cfg.get("select").and_then(|x| x.as_object()).and_then(|sel| {
            let list = |k: &str| sel.get(k).and_then(|x| x.as_array()).map(|a| a.iter().map(|x| x.as_u64().unwrap_or(0) as usize).collect::<Vec<_>>()).unwrap_or_default();
            let (a, b, o) = (list("a"), list("b"), list("order"));
            let id = sel.get("id")?.as_str()?.to_string();
            Some((id, (0..a.len()).map(|i| (a[i] != 0, b.get(i).copied().unwrap_or(0) != 0, o.get(i).copied().unwrap_or(0))).collect()))
        });
        Some(Self { a: a_map, b: b_map, a_on, on, order, orders, select })
    }

    fn head(&self, spec: &PedalSpec, values: &Values) -> [f32; 3] {
        let at = |id: &Option<String>, fallback: f64| {
            let Some(id) = id else { return fallback };
            let (not, id) = match id.strip_prefix('!') { Some(x) => (true, x), None => (false, id.as_str()) };
            let v = spec.params.iter().find(|d| d.id == id).map_or(fallback, |d| values.get(&d.id).copied().filter(|v| v.is_finite()).unwrap_or(d.default) - d.min);
            if not { 1.0 - v.min(1.0) } else { v }
        };
        if let Some((id, pos)) = &self.select {
            let k = at(&Some(id.clone()), 0.0).round().max(0.0) as usize;
            let (a, b, o) = pos.get(k).or(pos.last()).copied().unwrap_or((true, false, 0));
            return [if a { 1.0 } else { 0.0 }, if b { 1.0 } else { 0.0 }, o as f32];
        }
        let k = at(&self.order, 0.0).round().max(0.0) as usize;
        [if at(&self.a_on, 1.0) >= 0.5 { 1.0 } else { 0.0 }, if at(&self.on, 1.0) >= 0.5 { 1.0 } else { 0.0 }, self.orders.get(k).copied().unwrap_or(0) as f32]
    }
}

/// A multi-effect: the type selector picks one of several family pedals built from the same controls.
struct Multi {
    selector: String,
    pick: Vec<usize>,
    maps: Vec<PedalMap>,
}

/// The family (and voicing) a multi-effect's type name stands for.
fn multi_family(name: &str) -> Option<(&'static str, &'static str)> {
    let n = name.to_uppercase();
    let has = |k: &[&str]| k.iter().any(|w| n.contains(w));
    Some(if has(&["RING", "QUADRATURE"]) {
        ("ringmod", "")
    } else if has(&["DESTROYER", "LO-FI", "LOFI", "BIT"]) {
        ("lofi", "")
    } else if has(&["SWELL"]) {
        ("octave", "swell")
    } else if has(&["TREM", "PANN", "PANNER"]) {
        ("tremolo", "")
    } else if has(&["PHAS", "X90"]) {
        ("phaser", "")
    } else if has(&["VIBE", "VIBRATO", "UNDULATOR"]) {
        ("vibe", "")
    } else if has(&["FLANG", "DBLR", "JET", "THRU-ZERO", "SHADOW"]) {
        ("flanger", "")
    } else if has(&["CHORUS", "DIMENSION", "BRIGADE", "ROTARY"]) {
        ("chorus", "")
    } else if has(&["FILTER", "WAH", "FORMANT", "ENVELOPE"]) {
        ("wah", "envelope")
    } else if has(&["DELAY", "ECHO", "TAPE", "DMM", "PRECISION"]) {
        ("delay-digital", "")
    } else if has(&["REVERB", "SPRING", "PLATE", "HALL"]) {
        ("reverb", "")
    } else {
        return None;
    })
}

impl Multi {
    fn new(spec: &PedalSpec) -> Option<Self> {
        let selector = text(&spec.voicing, "selector").to_string();
        let def = spec.params.iter().find(|d| d.id == selector)?;
        let opts = def.options.clone().unwrap_or_default();
        let mut kinds: Vec<(&str, &str)> = Vec::new();
        let mut pick = Vec::new();
        for o in &opts {
            let k = multi_family(o).unwrap_or(("chorus", ""));
            let at = kinds.iter().position(|x| *x == k).unwrap_or_else(|| {
                kinds.push(k);
                kinds.len() - 1
            });
            pick.push(at);
        }
        if kinds.len() < 2 {
            return None;
        }
        let maps = kinds
            .iter()
            .map(|(fam, mode)| {
                let mut sub = spec.clone();
                sub.family = fam.to_string();
                sub.voicing.remove("selector");
                if !mode.is_empty() {
                    sub.voicing.insert("mode".into(), serde_json::Value::String(mode.to_string()));
                }
                sub.roles.insert(selector.clone(), "util".into());
                PedalMap::new(sub)
            })
            .collect();
        Some(Self { selector, pick, maps })
    }

    fn index(&self, spec: &PedalSpec, values: &Values) -> usize {
        let d = spec.params.iter().find(|d| d.id == self.selector);
        let v = d.map_or(0.0, |d| values.get(&d.id).copied().filter(|v| v.is_finite()).unwrap_or(d.default) - d.min);
        self.pick.get(v.round().max(0.0) as usize).copied().unwrap_or(0)
    }
}

/// Which control feeds each conditioning input of a capture (`conditioning` in src/engine/resolve.ts).
fn conditioning_defs(spec: &PedalSpec) -> Vec<Option<usize>> {
    let names = spec.capture.as_ref().map(|c| c.conditioning.clone()).unwrap_or_default();
    names
        .iter()
        .map(|n| {
            let n = n.to_lowercase();
            let gainish = matches!(n.as_str(), "drive" | "gain" | "distortion" | "fuzz" | "boost" | "sustain");
            spec.params.iter().position(|d| {
                let role = spec.roles.get(&d.id).map(String::as_str).unwrap_or(&d.id);
                role == n || d.id == n || d.label.to_lowercase() == n || (gainish && role == "gain")
            })
        })
        .collect()
}

impl PedalMap {
    pub fn new(spec: PedalSpec) -> Self {
        let fam = spec.family.as_str();
        let v = &spec.voicing;
        let empty = Values::new();
        let r = RoleView::new(&spec.params, &spec.roles, &empty);
        let legacy = spec.legacy.as_ref().and_then(|l| legacy::model(&l.model).map(|m| (m, l)));
        let mut legacy_roles = Vec::new();
        let model = text(v, "model");
        let (core, native) = if let Some(f) = super::models::family(model) {
            let all = spec.roles.values().map(|r| (r.clone(), Center::Native)).collect();
            (
                match f {
                    "synth" => Core::Synth,
                    "freeze" => Core::Freeze,
                    _ => Core::Octave,
                },
                all,
            )
        } else if let Some((m, l)) = legacy {
            for p in m.params {
                if let Some(role) = l.roles.get(p.id) {
                    legacy_roles.push((p.id.to_string(), role.clone()));
                }
            }
            let mapped: Vec<&str> = legacy_roles.iter().map(|(_, r)| r.as_str()).filter(|x| r.has(x)).collect();
            (Core::Legacy(m.id), natives(&mapped, &[]))
        } else {
            let mode_opts = r.def("mode").and_then(|d| d.options.clone()).unwrap_or_default();
            match fam {
                f if DRIVE_FAMILIES.contains(&f) || f == "bass-preamp" => {
                    let mut n = vec!["gain", "gain_b", "gain_select", "tone", "tone_bypass", "filter", "blend", "bias", "clip", "level"];
                    if truthy(v, "octaveUp") {
                        n.push("up");
                    }
                    (if f == "bass-preamp" { Core::BassPreamp } else { Core::Drive }, natives(&n, &[]))
                }
                "compressor" => (Core::Compressor, natives(&["amount", "input", "threshold", "ratio", "attack", "release", "attack_release", "blend", "dry", "level", "tone", "hpf"], &[])),
                "noise-gate" => (Core::Gate, natives(&["threshold", "release", "range"], &[])),
                "wah" => {
                    let filter_mode = mode_opts.iter().any(|o| re!(r"(?i)^(hp|bp|lp)$").is_match(o));
                    let mut n = vec!["position", "q", "sens", "wet", "range", "decay", "attack"];
                    if filter_mode {
                        n.push("mode");
                    }
                    (Core::Wah, natives(&n, &[]))
                }
                "eq-graphic" => {
                    let mut n: Vec<String> = vec!["level".into(), "gain".into()];
                    n.extend(eq_bands(&r, v).iter().map(|b| format!("band:{b}")));
                    (Core::Eq, natives(&n.iter().map(String::as_str).collect::<Vec<_>>(), &[]))
                }
                "chorus" | "flanger" => (if fam == "flanger" { Core::Flanger } else { Core::Chorus }, natives(&CHORUS_NATIVE, &["mode", "type"])),
                "phaser" | "vibe" if text(v, "type").starts_with("pitch-vibrato") => (Core::Chorus, natives(&CHORUS_NATIVE, &["mode", "type"])),
                "phaser" | "vibe" => {
                    let numeric = mode_opts.iter().any(|o| re!(r"^\d+$").is_match(o.trim()));
                    let shared: &[&str] = if numeric || fam == "vibe" { &["mode", "voice"] } else { &[] };
                    (if fam == "vibe" { Core::Vibe } else { Core::Phaser }, natives(&["rate", "depth", "feedback", "mix", "script", "half"], shared))
                }
                "tremolo" => (Core::Tremolo, natives(&["rate", "depth", "wave", "half"], &[])),
                "delay-digital" | "delay-analog" | "delay-tape" => (Core::Delay, natives(&["time", "feedback", "mix", "tone", "mod", "depth", "rate", "subdiv", "wave", "wet", "dry"], &["mode", "type"])),
                "reverb" => (Core::Reverb, natives(&["decay", "tone", "mix", "pre", "wet", "dry"], &["mode", "type"])),
                "octave" => {
                    let whammy = r.has("position") && !mode_opts.is_empty();
                    let mut n = vec!["wet", "dry", "up", "down", "down2", "position", "pitch"];
                    if whammy {
                        n.push("mode");
                    }
                    (Core::Octave, natives(&n, &[]))
                }
                "volume" => (Core::Volume, natives(&["position"], &[])),
                "ringmod" => (Core::RingMod, natives(&["rate", "depth", "mix", "shape", "character"], &[])),
                "lofi" => (Core::Lofi, natives(&["rate", "depth", "mix", "character", "filter"], &[])),
                "freeze" => (Core::Freeze, natives(&["mix", "decay", "character", "mode", "rate"], &[])),
                _ => (Core::Thru, HashMap::new()),
            }
        };
        let use_legacy = matches!(core, Core::Legacy(_));
        let own = if matches!(fam, "compressor" | "noise-gate") { native.clone() } else { HashMap::new() };
        let dsp = AroundPlan::new(&spec, false, is_drive(fam) || use_legacy, &own);
        let cap = AroundPlan::new(&spec, true, false, &own);
        let cond = conditioning_defs(&spec);
        let role_of = |d: &ParamDef| spec.roles.get(&d.id).cloned().unwrap_or_else(|| d.id.clone());
        let is_cond = |i: usize| cond.iter().flatten().any(|&c| c == i);
        let cond_native = cond
            .iter()
            .flatten()
            .map(|&i| role_of(&spec.params[i]))
            .filter(|role| spec.params.iter().enumerate().all(|(j, d)| role_of(d) != *role || is_cond(j)))
            .map(|r| (r, Center::Native))
            .collect();
        let reverb = r.has("reverb");
        let freeze = r.has("freeze") && !native.contains_key("freeze") && spec.kind.as_deref() != Some("amp");
        let multi = if fam == "multi" { Multi::new(&spec).map(Box::new) } else { None };
        let dual = if spec.capture.is_none() { DualMap::new(&spec).map(Box::new) } else { None };
        Self { spec, core, native, dsp, cap, legacy_roles, cond, cond_native, reverb, freeze, multi, dual }
    }

    pub fn from_json(json: &str) -> Result<Self, serde_json::Error> {
        Ok(Self::new(serde_json::from_str(json)?))
    }

    pub fn is_legacy(&self) -> bool {
        matches!(self.core, Core::Legacy(_))
    }

    /// The core block (what `buildFamily` or a legacy model builds), without the generic sections.
    pub fn core_block(&self) -> Box<dyn crate::Block> {
        match self.core {
            Core::Drive | Core::BassPreamp => Box::new(drive::Drive::new()),
            Core::Compressor => Box::new(compressor::Compressor::new()),
            Core::Gate => Box::new(gate::NoiseGate::new()),
            Core::Wah => Box::new(wah::Wah::new()),
            Core::Eq => Box::new(eq::Eq::new()),
            Core::Chorus | Core::Flanger => Box::new(chorus::Chorus::new()),
            Core::Phaser | Core::Vibe => Box::new(phaser::Phaser::new()),
            Core::Tremolo => Box::new(tremolo::Tremolo::new()),
            Core::Delay => Box::new(delay::DelayBlock::new()),
            Core::Reverb => Box::new(reverb::Reverb::new()),
            Core::Octave => Box::new(octave::Octave::new()),
            Core::Synth => Box::new(crate::fam::synth::Synth::new()),
            Core::Freeze => Box::new(crate::fam::freeze::Freeze::new()),
            Core::RingMod => Box::new(crate::fam::ringmod::RingMod::new()),
            Core::Lofi => Box::new(crate::fam::lofi::Lofi::new()),
            Core::Volume => Box::new(volume::Volume::new()),
            Core::Thru => Box::new(volume::Thru),
            Core::Legacy(id) => legacy::build(id).unwrap(),
        }
    }

    /// The whole pedal: generic sections around the core. Parameters: `0..around::COUNT` for the
    /// sections, then the core's own, then those of the blocks after it (an amp's spring reverb);
    /// [`PedalMap::params`] fills all of them.
    pub fn build(&self) -> Box<dyn crate::Block> {
        if let Some(d) = &self.dual {
            return self.wrap(Box::new(super::chain::Dual::new((d.a.build(), d.a.param_count()), (d.b.build(), d.b.param_count()))));
        }
        if let Some(m) = &self.multi {
            let subs = m.maps.iter().map(|x| (x.build(), x.param_count())).collect();
            return self.wrap(Box::new(super::chain::Switch::new(subs)));
        }
        self.wrap(Box::new(crate::fam::around::Around::new(Some(self.core_block()))))
    }

    fn tails(&self) -> Vec<(Box<dyn crate::Block>, usize)> {
        let mut t: Vec<(Box<dyn crate::Block>, usize)> = Vec::new();
        if self.reverb {
            t.push((Box::new(reverb::Reverb::new()), reverb::INFO.params.len()));
        }
        if self.freeze {
            t.push((Box::new(crate::fam::freeze::Freeze::new()), crate::fam::freeze::INFO.params.len()));
        }
        t
    }

    fn wrap(&self, a: Box<dyn crate::Block>) -> Box<dyn crate::Block> {
        let tails = self.tails();
        if tails.is_empty() {
            return a;
        }
        let head = self.param_count() - tails.iter().map(|t| t.1).sum::<usize>();
        let mut list = vec![(a, head)];
        list.extend(tails);
        Box::new(super::chain::Chain::new(list))
    }

    fn freeze_params(&self, r: &RoleView) -> Vec<f32> {
        let mut p = Params::new(&crate::fam::freeze::INFO);
        let on = r.on("freeze", false);
        p.set("mode", 1.0).set("dry", 1.0).set("wet", if on { 1.0 } else { 0.0 }).set("speed_s", 0.08).set("gliss_s", 0.3);
        p.into_vec()
    }

    /// Values with the controls of unselected channels back at their defaults.
    fn live_values(&self, values: &Values) -> Option<Values> {
        if self.spec.selectors.is_empty() {
            return None;
        }
        let mut out = values.clone();
        for s in &self.spec.selectors {
            let value = |id: &str| self.spec.params.iter().find(|d| d.id == id).map(|d| values.get(&d.id).copied().unwrap_or(d.default) - d.min);
            let k = if s.buttons.is_empty() {
                let Some(v) = value(&s.id) else { continue };
                v.round().max(0.0) as usize
            } else {
                s.buttons.iter().rposition(|b| value(b).is_some_and(|v| v >= 0.5)).unwrap_or(0)
            };
            for (g, ids) in s.groups.iter().enumerate() {
                if g == k.min(s.groups.len() - 1) {
                    continue;
                }
                for id in ids {
                    if let Some(m) = self.spec.params.iter().find(|x| &x.id == id) {
                        out.insert(id.clone(), if m.is_step1() && m.max - m.min <= 1.0 { m.min } else { m.default });
                    }
                }
            }
        }
        Some(out)
    }

    fn reverb_params(&self, r: &RoleView) -> Vec<f32> {
        let mut p = Params::new(&reverb::INFO);
        let space = Space::Spring;
        let keep = 0.6;
        p.set("space", space as usize as f64).set("decay_s", reverb_rt(space, keep));
        let m = r.t("reverb", 0.0);
        let m0 = if self.is_capture() { r.def("reverb").map_or(0.0, |d| clamp((d.default - d.min) / (d.max - d.min).max(1e-9), 0.0, 1.0)) } else { 0.0 };
        p.set("dry", 1.0).set("wet", (m * m - m0 * m0).max(0.0) * 1.6 * reverb_trim(space, keep));
        p.set("tone_hz", exp_map(1800.0, 9000.0, r.t("reverb_tone", 0.5))).set("hp_hz", 200.0).set("pre_s", 0.0);
        p.into_vec()
    }

    /// Capture mode: the same sections around another core (a NAM capture of this pedal).
    /// `centers` gives the role ranges the captures were made at (`snapshotsOf` ranges) and the roles the
    /// capture is conditioned on (`Center::Native`).
    pub fn build_capture(&self, core: Box<dyn crate::Block>) -> Box<dyn crate::Block> {
        self.wrap(Box::new(crate::fam::around::Around::around_capture(core)))
    }

    pub fn is_capture(&self) -> bool {
        self.spec.capture.is_some()
    }

    pub fn params(&self, values: &Values) -> Vec<f32> {
        let live = self.live_values(values);
        let values = live.as_ref().unwrap_or(values);
        let mut out = match (&self.dual, &self.multi) {
            (Some(d), _) => {
                let mut o = d.head(&self.spec, values).to_vec();
                o.extend(d.a.params(values));
                o.extend(d.b.params(values));
                o
            }
            (None, Some(m)) => {
                let mut o = vec![m.index(&self.spec, values) as f32];
                for x in &m.maps {
                    o.extend(x.params(values));
                }
                o
            }
            (None, None) => self.head_params(values),
        };
        let r = RoleView::new(&self.spec.params, &self.spec.roles, values);
        if self.reverb {
            out.extend(self.reverb_params(&r));
        }
        if self.freeze {
            out.extend(self.freeze_params(&r));
        }
        out
    }

    fn head_params(&self, values: &Values) -> Vec<f32> {
        if self.is_capture() {
            let mut out = self.capture_params(values, &self.cond_native);
            out[A::CAL as usize] = 1.0;
            out.extend(self.cond.iter().map(|d| match d {
                Some(i) => {
                    let d = &self.spec.params[*i];
                    let v = values.get(&d.id).copied().filter(|v| v.is_finite()).unwrap_or(d.default);
                    clamp((v - d.min) / (d.max - d.min).max(1e-9), 0.0, 1.0) as f32
                }
                None => 0.5,
            }));
            return out;
        }
        let r = RoleView::new(&self.spec.params, &self.spec.roles, values);
        let native = &self.native;
        let mut out = self.dsp.params(&r, &|role| native.get(role).copied(), self.spec.shelves.treble_hz);
        out[A::CAL as usize] = db_to_gain(self.spec.cal) as f32;
        super::models::around(text(&self.spec.voicing, "model"), &r, &mut out);
        out.extend(self.core_params(&r, values));
        out
    }

    /// The sections around a capture, relative to the defaults: the capture already is the gear at its
    /// default settings, so every control is neutral there and only adds its change from that position.
    pub fn capture_params(&self, values: &Values, centers: &HashMap<String, Center>) -> Vec<f32> {
        let around: Vec<ParamDef> = self.spec.params.iter().enumerate().filter(|(i, _)| !self.cond.iter().flatten().any(|c| c == i)).map(|(_, d)| d.clone()).collect();
        let at = |values: &Values| {
            let r = RoleView::new(&around, &self.spec.roles, values);
            self.cap.params(&r, &|role| centers.get(role).copied(), self.spec.shelves.treble_hz)
        };
        relative_around(&at(values), &at(&self.defaults()))
    }

    fn defaults(&self) -> Values {
        self.spec.params.iter().map(|d| (d.id.clone(), d.default)).collect()
    }

    pub fn core_params(&self, r: &RoleView, values: &Values) -> Vec<f32> {
        let v = &self.spec.voicing;
        let fam = self.spec.family.as_str();
        let model = text(v, "model");
        if super::models::family(model).is_some() {
            return super::models::core(model, r);
        }
        match self.core {
            Core::Drive | Core::BassPreamp => {
                let fx = self.dsp.switch_effect(r, &|role| self.native.get(role).copied());
                drive_params(fam, v, r, self.core == Core::BassPreamp, &fx)
            }
            Core::Compressor => compressor_params(&self.spec.id, v, r),
            Core::Gate => {
                let mut g = Params::new(&gate::INFO);
                let (lo, hi) = (num(v, "thresholdDbMin", -80.0), num(v, "thresholdDbMax", -20.0));
                g.set("threshold", lo + r.t("threshold", 0.4) * (hi - lo) + if r.on("range", false) { 15.0 } else { 0.0 });
                g.set("release", if r.has("release") { exp_map(0.02, 0.8, r.t("release", 0.3)) } else { num(v, "releaseMs", 60.0) / 1000.0 });
                g.into_vec()
            }
            Core::Wah => wah_params(v, r),
            Core::Eq => eq_params(v, r),
            Core::Chorus => chorus_params(v, r, false),
            Core::Flanger => chorus_params(v, r, true),
            Core::Phaser | Core::Vibe => phaser_params(v, r, self.core == Core::Vibe),
            Core::Tremolo => {
                let mut t = Params::new(&tremolo::INFO);
                let wv = if r.has("wave") {
                    if r.def("wave").is_some_and(|d| d.kind_is("button")) {
                        1.0 - r.t("wave", 0.0)
                    } else {
                        r.t("wave", 0.0)
                    }
                } else {
                    0.0
                };
                let mut f = exp_map(num(v, "rateHzMin", 1.0), num(v, "rateHzMax", 12.0), r.t("rate", 0.5));
                if r.on("half", false) {
                    f /= 2.0;
                }
                t.set("rate_hz", f).set("depth", r.t("depth", 0.6) * 0.5).set("wave_mix", wv);
                t.set("shape", if text(v, "shape") == "sine" { 1.0 } else { 0.0 }).set("level", 1.0);
                t.into_vec()
            }
            Core::Delay => delay_params(fam, v, r, values),
            Core::Reverb => reverb_params(&self.spec, r),
            Core::Octave => octave_params(v, r),
            Core::Synth => Vec::new(),
            Core::Freeze => {
                let mut p = Params::new(&crate::fam::freeze::INFO);
                let o = format!("{} {}", r.option("mode"), r.option("character")).to_lowercase();
                let (gliss, grain) = if o.contains("tape") { (1.0, 0.25) } else if o.contains("stretch") { (0.3, 0.5) } else { (0.0, 0.12) };
                p.set("mode", 2.0).set("dry", 1.0).set("wet", if r.has("mix") { r.t("mix", 0.6) * 1.5 } else { 1.0 });
                p.set("gliss_s", gliss).set("grain_s", exp_map(0.04, 0.5, if r.has("character") { r.t("character", 0.5) } else { grain / 0.5 }));
                p.set("hold_s", exp_map(0.2, 8.0, r.t("decay", 0.5))).set("speed_s", exp_map(0.01, 1.0, r.t("rate", 0.3)));
                p.into_vec()
            }
            Core::RingMod => {
                let mut p = Params::new(&crate::fam::ringmod::INFO);
                p.set("freq_hz", exp_map(30.0, 3000.0, r.t("rate", 0.5))).set("mix", if r.has("mix") { r.t("mix", 1.0) } else { 0.4 + 0.6 * r.t("depth", 1.0) });
                p.set("shape", r.t_at("character", 0.0, 0)).set("mode", if r.t_at("character", 0.0, 1) >= 0.5 { 1.0 } else { 0.0 });
                p.into_vec()
            }
            Core::Lofi => {
                let mut p = Params::new(&crate::fam::lofi::INFO);
                p.set("rate_hz", exp_map(750.0, 48000.0, 1.0 - r.t("depth", 0.5))).set("bits", 4.0 + 20.0 * (1.0 - r.t_at("character", 0.3, 0)));
                p.set("lp_hz", exp_map(800.0, 20000.0, r.t_at("character", 0.7, 1))).set("mix", r.t("mix", 1.0)).set("drive", exp_map(0.5, 4.0, r.t("rate", 0.5)));
                p.into_vec()
            }
            Core::Volume => {
                let mut g = Params::new(&volume::INFO);
                g.set("gain", taper(r.t("position", 0.8), Taper::A, 0.15) * 6.4);
                g.into_vec()
            }
            Core::Thru => Vec::new(),
            Core::Legacy(id) => {
                let lp = self.legacy_values(r);
                let mut lp = lp;
                if let Some(tap) = values.get("tap_ms").filter(|t| **t > 0.0) {
                    if lp.contains_key("time") {
                        lp.insert("time".into(), clamp(*tap, 20.0, 800.0));
                    }
                }
                legacy::values(id, &lp).unwrap_or_default()
            }
        }
    }

    /// `legacyTranslator` in pedal.ts: the legacy model's own control values for the catalog values.
    fn legacy_values(&self, r: &RoleView) -> Values {
        let Core::Legacy(id) = self.core else { return Values::new() };
        let m = legacy::model(id).unwrap();
        let mut out = Values::new();
        for lp in m.params {
            let role = self.legacy_roles.iter().find(|(p, _)| p == lp.id).map(|(_, r)| r.as_str());
            let d = role.and_then(|x| r.def(x));
            let Some(d) = d else {
                out.insert(lp.id.into(), lp.default);
                continue;
            };
            let role = role.unwrap();
            let mut x = if d.unit_is("dB") && lp.db { clamp(r.raw(role, 0.0), lp.min, lp.max) } else { lp.min + r.t(role, 0.5) * (lp.max - lp.min) };
            if lp.step == 1.0 && lp.max == 1.0 {
                x = if x >= 0.5 { 1.0 } else { 0.0 };
            }
            out.insert(lp.id.into(), x);
        }
        out
    }

    pub fn param_count(&self) -> usize {
        self.params(&Values::new()).len()
    }

    pub fn roles_used(&self) -> HashSet<String> {
        self.dsp.roles.iter().cloned().collect()
    }
}

const CHORUS_NATIVE: [&str; 10] = ["rate", "depth", "mix", "wet", "dry", "manual", "feedback", "freeze", "half", "wave"];

fn eq_bands(r: &RoleView, v: &serde_json::Map<String, serde_json::Value>) -> Vec<f64> {
    let from: Vec<f64> = r.roles().iter().filter_map(|x| x.strip_prefix("band:")).filter_map(|x| x.parse().ok()).collect();
    if !from.is_empty() {
        return from;
    }
    num_list(v, "bandsHz").unwrap_or_else(|| vec![100.0, 200.0, 400.0, 800.0, 1600.0, 3200.0, 6400.0])
}

fn drive_params(fam: &str, v: &serde_json::Map<String, serde_json::Value>, r: &RoleView, bass: bool, fx: &Effect) -> Vec<f32> {
    let fam = if bass { "overdrive-amp" } else { fam };
    let boost = fam == "boost";
    let mut d = Params::new(&drive::INFO);
    let pre_hp = if bass { num(v, "preHighpassHz", 30.0) } else { num(v, "preHighpassHz", if boost { 40.0 } else { 100.0 }) };
    d.set("hp_hz", pre_hp).set("hp_q", 0.6);
    let hump_hz = num(v, "midHumpHz", 0.0);
    d.set("hump_kind", 0.0).set("hump_hz", if hump_hz != 0.0 { hump_hz } else { 1000.0 });
    d.set("hump_q", if text(v, "type") == "treble-booster" { 0.9 } else { 0.7 }).set("hump_db", if hump_hz != 0.0 { num(v, "midHumpDb", 0.0) } else { 0.0 });
    d.set("dc_hz", 18.0);
    d.set("post_lp_hz", match fam {
        "fuzz-germanium" => 5200.0,
        "distortion-hard" => 9000.0,
        "boost" => 16000.0,
        _ => 7000.0,
    });
    let second = fam == "fuzz-muff" || num(v, "stages", 1.0) >= 2.0;
    d.set("stage2", if second { 1.0 } else { 0.0 }).set("s2_hp_hz", 120.0).set("s2_lp_hz", 4000.0).set("s2_out", 1.0);
    let oct = truthy(v, "octaveUp");
    d.set("oct", if oct { 1.0 } else { 0.0 });
    let scoop = has_num(v, "toneHighpassHz") && has_num(v, "toneLowpassHz");
    d.set("scoop_lp_hz", num(v, "toneLowpassHz", 600.0)).set("scoop_hp_hz", num(v, "toneHighpassHz", 1300.0));
    d.set("tone_mode", if scoop { 2.0 } else { 1.0 });

    let g_min = db_to_gain(num(v, "gainDbMin", if boost { 0.0 } else { 10.0 }));
    let g_max = db_to_gain(num(v, "gainDbMax", if boost { 20.0 } else { 40.0 }));
    let (t_min, t_max) = (num(v, "toneHzMin", 700.0), num(v, "toneHzMax", 7000.0));
    let (f_min, f_max) = (num(v, "filterLowpassHzMin", 520.0), num(v, "filterLowpassHzMax", 14000.0));
    let clean_mix = if fam == "overdrive-soft" { 0.8 } else { num(v, "cleanBlend", 0.0) };

    let g = if r.on("gain_select", false) && r.has("gain_b") { r.t("gain_b", 0.5) } else { r.t("gain", 0.5) };
    let ga = taper(g, Taper::A, 0.15);
    let clip = clip_from_options(r).or(match fx.clip {
        Some(ClipKind::Hard) => Some("hard"),
        Some(ClipKind::Asym) => Some("asym"),
        None => None,
    });
    // A clipping switch trades headroom: silicon to ground clips sooner and harder than LEDs or no diodes.
    let hard_switch = clip == Some("hard") && r.def("clip").is_some_and(|d| d.is_step1());
    let lin = (g_min + (g_max - g_min) * ga) * db_to_gain(fx.num[GAIN]) * if hard_switch { 1.6 } else { 1.0 };
    d.set("drive", if boost { lin * 0.5 } else { lin / SPAN });
    d.set("shape", if boost { shape_index("boost") } else { shape_index(clip.unwrap_or_else(|| clip_shape(fam, v))) });
    d.set("bias", if r.has("bias") { (r.t("bias", 0.5) - 0.5) * 0.05 } else { 0.0 });
    if second {
        d.set("s2_gain", (6.0 + ga * 14.0) / SPAN);
    }
    let mut dirty = if boost { 1.0 } else { 0.35 };
    let mut clean = 0.0;
    if clean_mix != 0.0 {
        clean = clean_mix * (1.0 - ga * 0.7);
    }
    if r.has("blend") {
        let b = r.t("blend", 1.0);
        clean = (b * PI / 2.0).cos();
        dirty *= (b * PI / 2.0).sin() * 1.4;
    }
    d.set("dirty", dirty).set("clean", clean);
    d.set("oct_gain", if r.has("up") { r.t("up", 0.5) } else { 0.5 });
    let t = r.t("tone", if r.has("treble") { 0.75 } else { 0.5 });
    let tb = r.on("tone_bypass", false);
    if scoop {
        d.set("scoop_lp", if tb { 0.0 } else { 0.9 * (1.0 - t) });
        d.set("scoop_hp", if tb { 0.0 } else { 1.25 * t });
        d.set("scoop_flat", if tb { 0.8 } else { 0.0 });
    } else {
        d.set("tone_hz", rc_sweep(t_min, t_max.max(t_min + 1.0), t));
    }
    if fam == "distortion-hard" && has_num(v, "filterLowpassHzMin") && !r.has("tone") {
        d.set("tone_hz", 16000.0);
    }
    d.set("filter_hz", if r.has("filter") { rc_sweep(f_min, f_max, 1.0 - r.t("filter", 0.4)) } else { 20000.0 });
    let lv = if r.has("level") { level_taper(r.t("level", 0.5)) } else { 1.0 };
    d.set("level", lv * if boost { 1.0 } else { db_to_gain(-6.0) } * if hard_switch { 0.7 } else { 1.0 });
    if bass && !r.has("blend") {
        let b = num(v, "cleanBlend", 0.5);
        d.set("outer_dry", (b * PI / 2.0).cos()).set("outer_wet", (b * PI / 2.0).sin() * 1.4);
    }
    d.into_vec()
}

/// Supply rails of compressors that do not run on a plain 9 V. Origin recommends 18 V for the Cali76
/// (later units pump 9 V up to 24 V inside; 18 V is the documented figure).
const SUPPLY_V: [(&str, f64); 1] = [("origin-cali76-bass", 18.0)];

/// The supply the pedal's output stage runs on: its voltage switch, else `supplyV` in the voicing, else the
/// known units above, else the standard 9 V.
fn supply_volts(id: &str, v: &serde_json::Map<String, serde_json::Value>, r: &RoleView) -> f64 {
    if let Some(m) = re!(r"(?i)^\s*(\d+(?:\.\d+)?)\s*v\s*$").captures(r.option("voltage")) {
        return m[1].parse().unwrap_or(9.0);
    }
    if has_num(v, "supplyV") {
        return num(v, "supplyV", 9.0);
    }
    SUPPLY_V.iter().find(|(p, _)| *p == id).map_or(9.0, |(_, s)| *s)
}

fn compressor_params(id: &str, v: &serde_json::Map<String, serde_json::Value>, r: &RoleView) -> Vec<f32> {
    let mut c = Params::new(&compressor::INFO);
    c.set("supply_v", supply_volts(id, v, r));
    let ty = text(v, "type");
    let split = r.has("hpf");
    c.set("split", if split { 1.0 } else { 0.0 });
    c.set("split_hz", if split { exp_map(20.0, 400.0, r.t("hpf", 0.0)) } else { 20.0 });
    c.set("knee", if ty.contains("1176") { 2.0 } else { 8.0 });
    let (th_min, th_max) = (num(v, "thresholdDbMin", -50.0), num(v, "thresholdDbMax", -10.0));
    let blend_default = num(v, "blend", 1.0);
    let fet = ty.contains("1176") || (r.has("input") && r.has("ratio"));
    let thr = if r.has("amount") {
        th_max - r.t("amount", 0.5) * (th_max - th_min)
    } else if r.has("threshold") {
        th_min + r.t("threshold", 0.5) * (th_max - th_min)
    } else if fet {
        -24.0
    } else {
        (th_min + th_max) / 2.0
    };
    let in_db = if r.has("input") { -12.0 + taper(r.t("input", 0.5), Taper::A, 0.15) * 36.0 } else { 0.0 };
    c.set("in_gain", db_to_gain(in_db)).set("threshold", thr);
    let mut ratio = clamp(num(v, "ratio", 8.0), 1.0, 20.0);
    if let Some(rd) = r.def("ratio") {
        let opt = r.option("ratio");
        ratio = match re!(r"(\d+)").captures(opt) {
            Some(m) => m[1].parse().unwrap_or(4.0),
            None if rd.is_step1() => [4.0, 8.0, 12.0, 20.0].get(r.raw("ratio", 0.0).round().max(0.0) as usize).copied().unwrap_or(4.0),
            None => exp_map(if fet { 4.0 } else { 1.5 }, 20.0, r.t("ratio", 0.5)),
        };
    }
    let ratio = clamp(ratio, 1.0, 20.0);
    c.set("ratio", ratio);
    let ar = r.has("attack_release").then(|| r.t("attack_release", 0.5));
    let at = if r.has("attack") { Some(r.t("attack", 0.5)) } else { ar };
    let rt = if r.has("release") { Some(r.t("release", 0.5)) } else { ar };
    let (a_min, a_max) = (num(v, "attackMsMin", if fet { 0.02 } else { 1.0 }), num(v, "attackMsMax", if fet { 0.8 } else { 50.0 }));
    let (r_min, r_max) = (num(v, "releaseMsMin", 50.0), num(v, "releaseMsMax", if fet { 1100.0 } else { 1000.0 }));
    let combined = ar.is_some() && !r.has("attack") && !r.has("release");
    let atk = if combined {
        exp_map(1.6, 5.1, ar.unwrap())
    } else if let Some(a) = at {
        if fet {
            exp_map(a_max, a_min, a)
        } else {
            exp_map(a_min, a_max, a)
        }
    } else {
        num(v, "attackMs", 5.0)
    };
    let rel = if combined {
        exp_map(880.0, 73.0, ar.unwrap())
    } else if let Some(x) = rt {
        if fet {
            exp_map(r_max, r_min, x)
        } else {
            exp_map(r_min, r_max, x)
        }
    } else {
        num(v, "releaseMs", 250.0)
    };
    c.set("attack", atk / 1000.0).set("release", rel / 1000.0);
    c.set("tone_db", if r.has("tone") { (r.t("tone", 0.5) - 0.5) * 14.0 } else { 0.0 });
    let b = if r.has("blend") { r.t("blend", 1.0) } else { blend_default };
    let lv = if r.has("level") { level_taper(r.t("level", 0.5)) } else { 1.0 };
    let auto = if fet { 0.0 } else { -thr * (1.0 - 1.0 / ratio) * 0.55 };
    c.set("make", db_to_gain(auto - 4.0) * lv * (b * PI / 2.0).sin());
    let dry = (if r.has("dry") { db_to_gain(9.0) * taper(r.t("dry", 0.0), Taper::A, 0.18) } else { 0.0 }) + (b * PI / 2.0).cos() * if r.has("blend") { lv } else { 1.0 };
    c.set("dry", dry);
    c.into_vec()
}

fn wah_params(v: &serde_json::Map<String, serde_json::Value>, r: &RoleView) -> Vec<f32> {
    let mut w = Params::new(&wah::INFO);
    let env = text(v, "mode") == "envelope" || !r.has("position");
    let (f_min, f_max) = (num(v, "fMinHz", 380.0), num(v, "fMaxHz", 2200.0));
    let filter_mode = r.def("mode").and_then(|d| d.options.as_ref()).is_some_and(|o| o.iter().any(|x| re!(r"(?i)^(hp|bp|lp)$").is_match(x)));
    let q = if r.has("q") { num(v, "qMin", 2.0) + r.t("q", 0.5) * (num(v, "qMax", 8.0) - num(v, "qMin", 2.0)) } else { num(v, "q", 4.5) };
    let span = if r.has("range") { exp_map(0.6, 1.6, r.t("range", 0.5)) } else { 1.0 };
    let (lo, hi) = (f_min / span, f_max * span);
    w.set("env", if env { 1.0 } else { 0.0 }).set("peak_db", 16.0);
    let mut lp = 2500.0;
    if filter_mode {
        let m = r.option("mode").to_lowercase();
        w.set("mode", match m.as_str() {
            "lp" => 1.0,
            "hp" => 2.0,
            _ => 3.0,
        });
        w.set("q", q * 0.8);
        lp = 18000.0;
    } else {
        w.set("mode", 0.0).set("q", q);
    }
    if env {
        let f = if r.has("decay") {
            exp_map(30.0, 2.5, r.t("decay", 0.5))
        } else if r.has("attack") {
            exp_map(30.0, 3.0, r.t("attack", 0.5))
        } else {
            8.0
        };
        w.set("env_hz", f).set("freq_hz", lo);
        if !filter_mode {
            lp = lo * 1.6;
        }
        w.set("env_amount", (hi - lo) * 9.0 * exp_map(0.2, 4.0, r.t("sens", r.t("position", 0.5))));
    } else {
        let f = exp_map(hi, lo, r.t("position", 0.5));
        w.set("freq_hz", f).set("env_amount", 0.0);
        if !filter_mode {
            lp = f * 1.6;
        }
    }
    w.set("lp_hz", lp);
    w.set("out", 0.55 * if r.has("wet") { level_taper(r.t("wet", 0.5)) } else { 1.0 });
    w.into_vec()
}

fn eq_params(v: &serde_json::Map<String, serde_json::Value>, r: &RoleView) -> Vec<f32> {
    let bands = eq_bands(r, v);
    let n = bands.len().min(eq::MAX_BANDS);
    let mut e = Params::new(&eq::INFO);
    e.set("count", n as f64);
    for (i, f) in bands.iter().take(n).enumerate() {
        let kind = if i == 0 { 3.0 } else if i == n - 1 { 4.0 } else { 5.0 };
        let id = format!("band:{}", fmt_num(*f));
        e.band(i, kind, *f, 1.4, r.raw(&id, 0.0));
    }
    let l = r.def("level");
    e.set("level", if l.is_some_and(|d| d.unit_is("dB")) { db_to_gain(r.raw("level", 0.0)) } else if r.has("level") { level_taper(r.t("level", 0.5)) } else { 1.0 });
    let g = r.def("gain");
    e.set("pre", if g.is_some_and(|d| d.unit_is("dB")) { db_to_gain(r.raw("gain", 0.0)) } else { 1.0 });
    e.into_vec()
}

fn fmt_num(f: f64) -> String {
    if f.fract() == 0.0 {
        format!("{}", f as i64)
    } else {
        format!("{f}")
    }
}

fn chorus_params(v: &serde_json::Map<String, serde_json::Value>, r: &RoleView, flanger: bool) -> Vec<f32> {
    let mut c = Params::new(&chorus::INFO);
    c.set("lp_hz", if truthy(v, "bbd") { 5000.0 } else { 9000.0 });
    let mut rate = exp_map(num(v, "rateHzMin", 0.1), num(v, "rateHzMax", 8.0), r.t("rate", 0.35)) / subdiv_mul(r);
    if r.on("half", false) {
        rate /= 2.0;
    }
    if r.on("freeze", false) {
        rate = 0.0001;
    }
    c.set("rate_hz", rate);
    let shape = r.def("shape").filter(|d| d.is_step1()).map(|d| r.raw("shape", 0.0) - d.min >= 1.0);
    c.set("wave", if (r.has("wave") && r.t("wave", 0.0) >= 0.5) || shape == Some(true) { 1.0 } else { 0.0 });
    let mode_knob = r.def("mode").filter(|d| !d.is_step1()).map(|_| r.t("mode", 0.0));
    let vibrato = text(v, "type").starts_with("pitch-vibrato") || ["mode", "type", "voice"].iter().any(|x| r.option(x).to_lowercase().contains("vib")) || mode_knob.is_some_and(|t| t >= 0.5 && !flanger);
    if flanger {
        let b = exp_map(num(v, "delayMsMin", 0.8), num(v, "delayMsMax", 8.0), r.t("manual", 0.4));
        c.set("delay_ms", b);
        c.set("depth_ms", b * 0.9 * r.t("depth", 0.6) * if r.on("freeze", false) { 0.0 } else { 1.0 });
        let neg = mode_knob.is_some_and(|t| t >= 0.5) || r.all("feedback").iter().any(|d| d.is_step1() && d.options.as_ref().and_then(|o| o.get((r.value(d) - d.min).round().max(0.0) as usize)).is_some_and(|o| o.contains("neg") || o.trim() == "-"));
        let fb = r.t_at("feedback", 0.5, 0) * 0.85 * if neg { -1.0 } else { 1.0 };
        let m = r.t("mix", 0.5);
        c.set("fb", fb).set("dry", (1.3 * (1.0 - m)).min(1.0)).set("wet", (1.3 * m).min(1.0));
    } else {
        let b = if r.has("manual") { exp_map(3.0, 25.0, r.t("manual", 0.3)) } else { num(v, "delayMs", 8.0) };
        c.set("delay_ms", b);
        c.set("depth_ms", num(v, "depthMs", 3.5) * r.t("depth", 0.6));
        c.set("fb", if r.has("feedback") { r.t("feedback", 0.0) * 0.6 } else { 0.0 });
        let m = if vibrato && !r.has("mix") {
            1.0
        } else if r.has("mix") {
            r.t("mix", 0.5)
        } else {
            0.5
        };
        let d = if r.has("dry") {
            level_taper(r.t("dry", 0.8)) * 0.8
        } else if vibrato {
            1.0 - m
        } else {
            1.0 - m * 0.5
        };
        c.set("dry", d);
        c.set("wet", (if vibrato { m } else { m * 1.5 }) * if r.has("wet") { level_taper(r.t("wet", 0.5)) } else { 1.0 });
    }
    c.into_vec()
}

fn phaser_params(v: &serde_json::Map<String, serde_json::Value>, r: &RoleView, vibe: bool) -> Vec<f32> {
    let mut p = Params::new(&phaser::INFO);
    let center = num(v, "centerHz", if vibe { 500.0 } else { 640.0 });
    let def_n = clamp(num(v, "stages", 4.0).round(), 2.0, 12.0);
    let opt = r.option("mode");
    let want = if re!(r"^\d+$").is_match(opt.trim()) { opt.trim().parse().unwrap_or(def_n) } else { def_n };
    p.set("stages", clamp(want, 1.0, 12.0)).set("center_hz", center).set("spread", if vibe { 1.0 } else { 0.0 });
    p.set("wave", if vibe && truthy(v, "lampLfo") { 1.0 } else { 0.0 });
    let mut rate = exp_map(num(v, "rateHzMin", 0.08), num(v, "rateHzMax", 7.0), r.t("rate", 0.35)) / subdiv_mul(r);
    if r.on("half", false) {
        rate /= 2.0;
    }
    p.set("rate_hz", rate).set("span_hz", center * 0.9 * r.t("depth", 0.8));
    let mut f = if r.has("feedback") { r.t("feedback", 0.3) * 0.7 } else { 0.25 };
    if r.on("script", false) {
        f *= 0.35;
    }
    p.set("fb", f);
    let vib = vibe && (opt.to_lowercase().contains("vib") || r.option("voice").to_lowercase().contains("vib") || (r.def("mode").is_some_and(|d| d.kind_is("button")) && r.raw("mode", 0.0) >= 1.0));
    let m = if r.has("mix") { r.t("mix", 0.5) } else { 0.5 };
    p.set("dry", if vib { 0.0 } else { 1.2 * (1.0 - m) }).set("wet", if vib { 1.0 } else { 1.2 * m });
    p.into_vec()
}

/// Note value of a tap-division control, relative to the tapped quarter note: option text such as
/// "1/8", "dotted 1/8", "1/4T", "♪", "1 (3)" (one repeat per tap of three), or by position when the
/// switch has no labels (2 positions: quarter / dotted eighth; 3: quarter / eighth / sixteenth).
fn subdiv_mul(r: &RoleView) -> f64 {
    let Some(d) = r.def("subdiv") else { return 1.0 };
    let i = (r.raw("subdiv", d.min) - d.min).round().max(0.0) as usize;
    let o = r.option("subdiv").trim().to_lowercase();
    if o.is_empty() {
        let n = (d.max - d.min).round() as usize + 1;
        return match n {
            2 => [1.0, 0.75][i.min(1)],
            3 => [1.0, 0.5, 0.25][i.min(2)],
            _ => 1.0,
        };
    }
    if o.contains('+') {
        return 1.75;
    }
    let dotted = o.contains("dot") || o.ends_with('.');
    let trip = o.contains("trip") || re!(r"\d\s*t$").is_match(&o);
    let mut m = if let Some(c) = re!(r"(\d+)\s*/\s*(\d+)").captures(&o) {
        4.0 * c[1].parse::<f64>().unwrap_or(1.0) / c[2].parse::<f64>().unwrap_or(4.0).max(1.0)
    } else if let Some(c) = re!(r"^(\d+)\s*\(").captures(&o) {
        1.0 / c[1].parse::<f64>().unwrap_or(1.0).max(1.0)
    } else if o.contains('♬') {
        0.25
    } else if o.contains('♪') {
        0.5
    } else if dotted {
        return 0.75;
    } else if trip {
        return 2.0 / 3.0;
    } else {
        1.0
    };
    if dotted {
        m *= 1.5;
    }
    if trip {
        m *= 2.0 / 3.0;
    }
    m
}

fn delay_params(fam: &str, v: &serde_json::Map<String, serde_json::Value>, r: &RoleView, values: &Values) -> Vec<f32> {
    let mut d = Params::new(&delay::INFO);
    let wobble = num(v, "timeMsMax", 1000.0) <= 0.0;
    let t_min = num(v, "timeMsMin", 20.0).max(1.0);
    let t_max = if wobble { 12.0 } else { (t_min + 10.0).max(num(v, "timeMsMax", 1000.0).min(2500.0)) };
    let words = format!("{} {}", r.option("type"), r.option("voice")).to_lowercase();
    let analog = (fam != "delay-digital" || re!(r"analog|oil|bbd|dmm|vintage").is_match(&words)) && !re!(r"digital|precision|standard").is_match(&words);
    let tape = fam == "delay-tape" || re!(r"tape|echo ?plex|ep-?i|space|real echo").is_match(&words);
    d.set("analog", if analog { 1.0 } else { 0.0 });
    d.set("lp_hz", if analog { num(v, "repeatsLowpassHz", 2600.0) } else { 11000.0 }).set("hp_hz", if analog { 140.0 } else { 60.0 });
    let model = r.def("voice").filter(|d| !d.is_step1()).map(|_| r.t("voice", 0.5));
    let wow = if tape { num(v, "wowFlutter", 0.4) } else { 0.0 } * model.map_or(1.0, |t| 0.5 + t);
    let ms_opts = r.def("mode").and_then(|x| x.options.as_ref()).is_some_and(|o| o.iter().any(|x| re!(r"(?i)ms|hold|short|med|long").is_match(x)));
    let opt = if ms_opts { r.option("mode") } else { "" };
    let range = re!(r"(?i)(\d+)\s*ms").captures(opt).and_then(|c| c[1].parse::<f64>().ok());
    let word = opt.to_lowercase();
    let mut hi = range.unwrap_or(t_max);
    let mut lo = if range.is_some() { hi / 4.0 } else { t_min };
    if word.contains("short") {
        (lo, hi) = (t_min, t_max * 0.25);
    } else if word.contains("med") {
        (lo, hi) = (t_max * 0.15, t_max * 0.6);
    } else if word.contains("long") {
        (lo, hi) = (t_max * 0.3, t_max);
    }
    let def = r.def("time");
    let mut ms = if wobble {
        7.0
    } else if def.is_some_and(|x| x.unit_is("ms")) {
        r.raw("time", 400.0)
    } else {
        exp_map(lo, hi, r.t("time", 0.5))
    };
    if let Some(tap) = values.get("tap_ms").filter(|t| !wobble && **t > 0.0) {
        ms = *tap;
    }
    ms *= subdiv_mul(r) * num(v, "timeScale", 1.0);
    let mut fb_mul = 1.0;
    if let Some(md) = r.def("mode").filter(|md| md.is_step1() && md.max - md.min >= 3.0 && !ms_opts) {
        const HEADS: [(f64, f64); 7] = [(1.0, 1.0), (2.0, 1.0), (3.0, 1.0), (3.0, 1.15), (2.0, 1.15), (3.0, 1.1), (3.0, 1.25)];
        let (h, f) = HEADS[((r.raw("mode", 0.0) - md.min).round().max(0.0) as usize) % HEADS.len()];
        ms *= h / 3.0;
        fb_mul = f;
    }
    let heads = |p: &str| (1..=4).filter(|k| r.has(&format!("{p}_{k}")) && r.on(&format!("{p}_{k}"), false)).max();
    if r.has("head_1") {
        let play = heads("head");
        let regen = heads("regen");
        ms *= regen.or(play).unwrap_or(4) as f64 / 4.0;

    }
    if r.has("tape_speed") {
        ms *= match r.option("tape_speed").to_lowercase().as_str() {
            "half" => 2.0,
            "double" => 0.5,
            _ => 1.0,
        };
    }
    d.set("time_ms", clamp(ms, 1.0, t_max.max(hi)).min(delay::MAX_MS as f64));
    let hold = word.contains("hold") || r.all("feedback").iter().any(|d| d.is_step1() && re!(r"^(repeat|hold|infinite)").is_match(&d.id) && r.value(d) - d.min >= 0.5);
    d.set("fb", if wobble { 0.0 } else if hold { 0.995 } else { (r.t("feedback", 0.4) * fb_mul).min(1.0) * if analog { 0.98 } else { 0.92 } });
    let m = r.t("mix", 0.4) * if r.has("wet") { level_taper(r.t("wet", 0.5)) } else { 1.0 };
    d.set("wet", if wobble { 1.0 / 0.62 } else { m * if analog { 1.1 } else { 0.9 } });
    let dry_switch = r.def("dry").filter(|d| d.is_step1() && d.has_options()).map(|d| match r.option("dry").to_lowercase().as_str() {
        "none" => 0.0,
        "small" => 0.35,
        "unity" => 1.0,
        _ => (r.raw("dry", 0.0) - d.min) / (d.max - d.min).max(1.0),
    });
    d.set("dry", if let Some(x) = dry_switch { x } else if wobble { 0.0 } else if r.has("dry") { level_taper(r.t("dry", 0.5)) } else { 1.0 });
    if let (Some(t), true) = (model, wobble) {
        d.set("lp_hz", num(v, "repeatsLowpassHz", 2600.0) * exp_map(0.5, 2.0, 1.0 - t));
    }
    if r.has("tone") {
        d.set("lp_hz", exp_map(1500.0, if analog { 6000.0 } else { 14000.0 }, r.t("tone", 0.5)));
    }
    let mod_t = match r.def("mod") {
        Some(md) if md.has_options() => r.raw("mod", 0.0).round() / md.max.max(1.0),
        Some(_) => r.t("mod", 0.0),
        None => 0.0,
    };
    let depth_t = if r.has("depth") {
        r.t("depth", 0.5)
    } else if wow != 0.0 {
        0.5
    } else {
        0.0
    };
    d.set("mod_rate_hz", if r.has("rate") { exp_map(0.1, 8.0, r.t("rate", 0.3)) } else if tape { 1.3 } else { 0.9 });
    d.set("mod_wave", if r.has("wave") && r.t("wave", 0.0) >= 0.5 { 1.0 } else { 0.0 });
    let depth = (if wow != 0.0 {
        wow * if wobble { 0.0015 } else { 0.003 } * depth_t * 2.0
    } else if r.has("depth") {
        0.003 * depth_t
    } else {
        0.0
    }) + 0.0016 * mod_t;
    d.set("mod_ms", depth * 1000.0);
    d.set("flutter_ms", wow * 0.0004 * if r.has("depth") { depth_t * 2.0 } else { 1.0 } * 1000.0);
    d.into_vec()
}

fn reverb_params(spec: &PedalSpec, r: &RoleView) -> Vec<f32> {
    let v = &spec.voicing;
    let mut p = Params::new(&reverb::INFO);
    let base = reverb_space(v, &spec.name, "");
    let has_opts = r.def("mode").is_some_and(ParamDef::has_options) || r.def("type").is_some_and(ParamDef::has_options);
    let opt = [r.option("type"), r.option("mode")].into_iter().find(|o| reverb_space(v, "", o) != reverb_space(v, "", ""));
    let space = match opt {
        Some(o) if has_opts => reverb_space(v, "", o),
        _ => base,
    };
    let want = exp_map(num(v, "decaySMin", 0.5), num(v, "decaySMax", 8.0), r.t("decay", 0.5));
    let keep = clamp(want / reverb_ir_seconds(space).max(0.2), 0.15, 1.0);
    p.set("space", space as usize as f64).set("decay_s", reverb_rt(space, keep));
    let m = r.t("mix", 0.3);
    p.set("dry", if r.has("dry") { level_taper(r.t("dry", 0.5)) } else { 1.0 - m * 0.35 });
    p.set("wet", m * 1.4 * reverb_trim(space, keep) * if r.has("wet") { level_taper(r.t("wet", 0.5)) } else { 1.0 });
    p.set("tone_hz", exp_map(1500.0, 14000.0, r.t("tone", 0.6))).set("hp_hz", 120.0);
    p.set("pre_s", r.t("pre", 0.1) * 0.2);
    p.into_vec()
}

fn octave_params(v: &serde_json::Map<String, serde_json::Value>, r: &RoleView) -> Vec<f32> {
    let mut o = Params::new(&octave::INFO);
    if text(v, "mode") == "swell" {
        let t = if r.has("attack") { r.t("attack", 0.5) } else { r.t("rate", 0.5) };
        o.set("voices", 0.0).set("dry", 1.0).set("attack_s", exp_map(0.05, 3.0, t)).set("dry_swell", 1.0);
        return o.into_vec();
    }
    let pitch_shift = text(v, "mode") == "pitch-shift";
    let voices: Vec<f64> = num_list(v, "voices").unwrap_or_else(|| vec![if pitch_shift { 12.0 } else { -12.0 }]);
    let voices = &voices[..voices.len().min(octave::VOICES)];
    let mode_opts = r.def("mode").is_some_and(ParamDef::has_options);
    let pitch_mode = (pitch_shift && has_num(v, "semitonesMin")) || r.has("pitch") || (r.has("position") && mode_opts);
    let whammy = r.has("position") && mode_opts;
    o.set("voices", voices.len() as f64);
    let dry_t = if r.has("dry") {
        r.t("dry", 0.8)
    } else if pitch_mode {
        0.0
    } else {
        0.8
    };
    let mut dry = if r.has("dry") { level_taper(dry_t) * 0.8 } else { dry_t };
    for (i, semi) in voices.iter().enumerate() {
        let mut w = if r.has("wet") { r.t("wet", 0.6) } else { 0.6 };
        if *semi > 0.0 && r.has("up") {
            w = r.t("up", 0.5);
        }
        if *semi < 0.0 && r.has("down") {
            w = if i > 0 && r.has("down2") { r.t("down2", 0.0) } else { r.t("down", 0.6) };
        }
        if pitch_mode && i == 0 {
            w = 0.9;
        }
        let mut semis = *semi;
        let mut lp = if *semi < 0.0 { 2500.0 } else { 9000.0 };
        if whammy && i == 0 {
            let mode = r.option("mode");
            let (a, b) = whammy_interval(mode).unwrap_or((0.0, 12.0));
            semis = a + (b - a) * r.t("position", 0.0);
            lp = 9000.0;
            dry = if mode.contains('/') || mode.to_lowercase().contains("detune") { 0.7 } else { 0.0 };
        } else if r.has("pitch") && i == 0 {
            let d = r.def("pitch").unwrap();
            let steps = if d.is_step1() { r.raw("pitch", 0.0).round() } else { (r.t("pitch", 0.0) * 7.0).round() };
            semis = if steps >= 7.0 { -12.0 } else { -1.0 - steps };
            lp = 9000.0;
        } else if pitch_mode && has_num(v, "semitonesMin") {
            let (lo, hi) = (num(v, "semitonesMin", -12.0), num(v, "semitonesMax", 12.0));
            semis = lo + (hi - lo) * r.t("position", 1.0);
        }
        o.set(&format!("v{i}_semis"), clamp(semis, -36.0, 24.0)).set(&format!("v{i}_lp_hz"), lp).set(&format!("v{i}_gain"), w * 1.1);
    }
    o.set("dry", dry);
    o.into_vec()
}

/// A catalog pedal as one block: generic sections, the core, the calibration trim.
/// `set_values` maps control values (it allocates, so call it off the audio thread or only on changes);
/// for the real-time engine use [`PedalMap::params`] on the control thread and `set_param` on the audio thread.
pub struct Pedal {
    pub map: PedalMap,
    block: Box<dyn crate::Block>,
}

impl Pedal {
    pub fn new(spec: PedalSpec) -> Self {
        let map = PedalMap::new(spec);
        let block = map.build();
        Self { map, block }
    }

    pub fn set_values(&mut self, values: &Values) {
        for (i, v) in self.map.params(values).into_iter().enumerate() {
            self.block.set_param(i, v);
        }
    }
}

impl crate::Block for Pedal {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        self.block.prepare(sr, max_frames);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        self.block.set_param(i, v);
    }

    fn process(&mut self, io: &mut crate::Buffers) -> bool {
        self.block.process(io)
    }

    fn reset(&mut self) {
        self.block.reset();
    }

    fn latency(&self) -> usize {
        self.block.latency()
    }

    fn tail(&self) -> usize {
        self.block.tail()
    }
}

/// A legacy model on its own (the `MODELS` entries of models.ts), for presets that still use them.
pub struct Model {
    id: &'static str,
    block: Box<dyn crate::Block>,
}

impl Model {
    pub fn new(id: &str) -> Option<Self> {
        let m = legacy::model(id)?;
        Some(Self { id: m.id, block: legacy::build(m.id)? })
    }

    pub fn set_values(&mut self, values: &Values) {
        for (i, v) in legacy::values(self.id, values).unwrap_or_default().into_iter().enumerate() {
            self.block.set_param(i, v);
        }
    }
}

impl crate::Block for Model {
    fn prepare(&mut self, sr: f32, max_frames: usize) {
        self.block.prepare(sr, max_frames);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        self.block.set_param(i, v);
    }

    fn process(&mut self, io: &mut crate::Buffers) -> bool {
        self.block.process(io)
    }

    fn reset(&mut self) {
        self.block.reset();
    }

    fn tail(&self) -> usize {
        self.block.tail()
    }
}
