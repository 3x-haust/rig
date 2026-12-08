
macro_rules! re {
    ($s:expr) => {{
        static R: std::sync::OnceLock<regex_lite::Regex> = std::sync::OnceLock::new();
        R.get_or_init(|| regex_lite::Regex::new($s).unwrap())
    }};
}
pub(crate) use re;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ClipKind {
    Hard,
    Asym,
}

pub const GAIN: usize = 0;
pub const INPUT: usize = 1;
pub const LEVEL: usize = 2;
pub const BASS: usize = 3;
pub const MID: usize = 4;
pub const TREBLE: usize = 5;
pub const PRESENCE: usize = 6;
pub const MOD: usize = 7;
pub const OCT_UP: usize = 8;
pub const TREM: usize = 9;
pub const ECHO: usize = 10;
pub const NUMERIC: usize = 11;

/// Port of `Effect` (src/audio/options.ts): what a labelled switch position does to the generic sections.
/// `num` holds the additive fields (dB amounts and section levels), indexed by the constants above.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Effect {
    pub num: [f64; NUMERIC],
    pub bass_hz: Option<f64>,
    pub mid_hz: Option<f64>,
    pub hpf: Option<f64>,
    pub lpf: Option<f64>,
    pub clip: Option<ClipKind>,
    pub ratio: Option<f64>,
    pub vibrato: bool,
}

impl Effect {
    fn with(k: usize, v: f64) -> Self {
        let mut e = Self::default();
        e.num[k] = v;
        e
    }

    pub fn add(&mut self, o: &Effect) {
        for k in 0..NUMERIC {
            self.num[k] += o.num[k];
        }
        if o.bass_hz.is_some() {
            self.bass_hz = o.bass_hz;
        }
        if o.mid_hz.is_some() {
            self.mid_hz = o.mid_hz;
        }
        if o.hpf.is_some() {
            self.hpf = o.hpf;
        }
        if o.lpf.is_some() {
            self.lpf = o.lpf;
        }
        if o.clip.is_some() {
            self.clip = o.clip;
        }
        if o.ratio.is_some() {
            self.ratio = o.ratio;
        }
        if o.vibrato {
            self.vibrato = true;
        }
    }
}

fn hz(s: &str) -> f64 {
    let c = re!(r"(?i)([\d.]+)\s*(k)?\s*hz").captures(s).or_else(|| re!(r"(?i)^([\d.]+)\s*(k)$").captures(s));
    match c {
        Some(c) => c[1].parse::<f64>().unwrap_or(f64::NAN) * if c.get(2).is_some() { 1000.0 } else { 1.0 },
        None => 0.0,
    }
}

const GAIN_ROLES: [&str; 6] = ["gain", "gain_range", "clip", "crunch", "boost", "voltage"];

fn has_mod_word(o: &str) -> bool {
    re!(r"\bmod\b").find_iter(o).any(|m| !o[m.end()..].trim_start().starts_with('+'))
}

pub fn option_effect(role: &str, text: &str) -> Option<Effect> {
    let o = text.trim().to_lowercase();
    let o = o.as_str();
    if o.is_empty() {
        return None;
    }
    let mut e = Effect::default();
    let f = hz(o);
    if f != 0.0 && !f.is_nan() {
        if role == "lpf" {
            return Some(Effect { lpf: Some(f), ..Default::default() });
        }
        if role == "hpf" {
            return Some(Effect { hpf: Some(f), ..Default::default() });
        }
        if role == "lomid_freq" || role == "himid_freq" || role == "mid_freq" {
            e.mid_hz = Some(f);
        } else if role == "bass_freq" || f < 150.0 {
            e.bass_hz = Some(f);
        } else {
            e.mid_hz = Some(f);
        }
        return Some(e);
    }
    if role == "ratio" {
        if let Some(c) = re!(r"^(\d+)(?::1)?$").captures(o) {
            e.ratio = c[1].parse().ok();
            return Some(e);
        }
    }
    if let Some(c) = re!(r"^(\d+)\s*v$").captures(o) {
        let v: f64 = c[1].parse().unwrap_or(9.0);
        e.num[GAIN] = (9.0 - v) * 1.6;
        e.lpf = if v < 9.0 { Some(5200.0) } else { None };
        e.num[LEVEL] = (v - 9.0) * 0.8;
        return Some(e);
    }
    let band = match role {
        "bass_boost" | "bass" => Some(BASS),
        "bright" | "treble" => Some(TREBLE),
        "mid_boost" | "mid" => Some(MID),
        _ => None,
    };
    if let (Some(k), true) = (band, re!(r"^([-+]|off|on)$").is_match(o)) {
        return Some(Effect::with(k, match o {
            "+" | "on" => 6.0,
            "-" => -6.0,
            _ => 0.0,
        }));
    }
    let gain_role = GAIN_ROLES.contains(&role);
    if gain_role && re!(r"^(lo|low|-|i|1|off|std|norm|normal)$").is_match(o) {
        return Some(Effect::with(GAIN, if role == "boost" { 0.0 } else { -5.0 }));
    }
    if gain_role && re!(r"^(hi|high|\+|ii|2|on|max)$").is_match(o) {
        return Some(Effect::with(GAIN, 6.0));
    }
    if role == "attack" && o.contains("boost") {
        return Some(Effect::with(PRESENCE, 5.0));
    }
    if role == "attack" && o.contains("cut") {
        return Some(Effect::with(PRESENCE, -5.0));
    }
    if role == "input" && re!(r"humbucker|hb").is_match(o) {
        return Some(Effect::with(INPUT, -6.0));
    }
    if role == "input" && o.contains("single") {
        return Some(Effect::with(INPUT, 0.0));
    }
    if o.contains("mute") {
        return Some(Effect::default());
    }
    let mut hit2 = false;
    if re!(r"\bclean\b").is_match(o) {
        e.num[GAIN] = -9.0;
    }
    if o.contains("crunch") {
        e.num[GAIN] = 4.0;
    }
    if re!(r"\bdrive\b|\bdirty\b|\bdist").is_match(o) {
        e.num[GAIN] = 8.0;
    }
    if re!(r"hot ?wired").is_match(o) {
        e.num[GAIN] = 10.0;
    } else if re!(r"\bhot\b|turbo|\bmore\b|hi ?gain|high ?gain|\bplus\b|^\+$").is_match(o) {
        e.num[GAIN] = 6.0;
    }
    if o.contains("boost") {
        e.num[GAIN] = 6.0;
    }
    if re!(r"brutal|extreme|insane|savage").is_match(o) {
        e.num[GAIN] = 8.0;
    }
    if re!(r"bright|\bbril|treble|\bhf\b|\bhi\b|\bhigh\b|presence|center").is_match(o) {
        e.num[TREBLE] = 5.0;
    }
    if re!(r"dark|warm|off ?axis").is_match(o) {
        e.num[TREBLE] = -5.0;
    }
    if re!(r"fat|thick|\bbass\b|\blf\b|\blow\b|\blo\b|deep|tweed").is_match(o) {
        e.num[BASS] = 5.0;
    }
    if re!(r"thin|tight|\bcut\b").is_match(o) {
        hit2 = true;
        e.hpf = Some(180.0);
    }
    if re!(r"scoop|modern|mdn|california").is_match(o) {
        e.num[MID] = -6.0;
        e.mid_hz = Some(750.0);
    }
    if re!(r"\bblk\b|black").is_match(o) {
        e.num[MID] = -4.0;
        e.mid_hz = Some(500.0);
    }
    if re!(r"hump|\bmid\b|mids|vintage|vtg|classic|british|808|ts9|ts7|ts10|\bod1\b").is_match(o) {
        e.num[MID] = 4.0;
        e.mid_hz = Some(800.0);
    }
    if re!(r"\bhp\b").is_match(o) && !re!(r"\blp\b").is_match(o) {
        e.num[BASS] = 3.0;
        e.num[TREBLE] = 2.0;
        e.num[GAIN] = 2.0;
    }
    if re!(r"hard|\bled\b|mosfet|\bhc\b|\bdist\b").is_match(o) {
        hit2 = true;
        e.clip = Some(ClipKind::Hard);
    }
    if re!(r"asym|germ|\bge\b").is_match(o) {
        hit2 = true;
        e.clip = Some(ClipKind::Asym);
    }
    if re!(r"wide|open|headroom").is_match(o) {
        e.num[GAIN] = -3.0;
    }
    if re!(r"analog|bucket|bbd|tape|lo-?fi|12 ?bit|ana\b|dtape|dbucket").is_match(o) {
        hit2 = true;
        e.lpf = Some(3200.0);
    }
    if has_mod_word(o) || re!(r"modulat|chorus|flerb|wobble").is_match(o) {
        e.num[MOD] = 0.7;
    }
    if o.contains("vib") {
        hit2 = true;
        e.vibrato = true;
    }
    if re!(r"shim|crys|ice|\boct|octa").is_match(o) {
        e.num[OCT_UP] = 0.5;
    }
    if o.contains("trem") {
        e.num[TREM] = 0.6;
    }
    if re!(r"dual|pattern|multi|\+delay|\+rv|bounce").is_match(o) {
        e.num[ECHO] = 0.35;
    }
    if o.contains("humbucker") {
        e.num[INPUT] = -6.0;
    }
    if re!(r"keeley|jhs|msl|xr").is_match(o) && !(hit2 || e.num.iter().any(|v| *v != 0.0)) {
        e.num[BASS] = 2.0;
        e.num[MID] = 1.0;
        return Some(e);
    }
    (hit2 || e.num.iter().any(|v| *v != 0.0)).then_some(e)
}

pub fn diff_effect(a: Option<&Effect>, b: Option<&Effect>) -> Option<Effect> {
    if a.is_none() && b.is_none() {
        return None;
    }
    let mut out = a.cloned().unwrap_or_default();
    if let Some(b) = b {
        let base = a.map(|a| a.num).unwrap_or_default();
        for k in 0..NUMERIC {
            out.num[k] = base[k] - b.num[k];
        }
    }
    Some(out)
}

pub fn index_effect(role: &str, i: usize, n: usize) -> Effect {
    let u = if n > 1 { i as f64 / (n - 1) as f64 } else { 0.0 };
    if matches!(role, "gain" | "gain_range" | "crunch" | "boost") {
        return Effect::with(GAIN, u * 8.0 - if role == "boost" || role == "crunch" { 0.0 } else { 3.0 });
    }
    if role == "channel" {
        return Effect::with(GAIN, -6.0 + u * 14.0);
    }
    if role == "clip" {
        return if u > 0.66 {
            Effect { clip: Some(ClipKind::Hard), ..Effect::with(GAIN, 3.0) }
        } else if u > 0.33 {
            Effect { clip: Some(ClipKind::Asym), ..Default::default() }
        } else {
            Effect::default()
        };
    }
    let mut e = Effect::default();
    match i % 6 {
        1 => {
            e.num[MID] = 3.0;
            e.mid_hz = Some(800.0);
        }
        2 => {
            e.num[TREBLE] = 3.0;
            e.num[GAIN] = 2.0;
        }
        3 => {
            e.num[BASS] = 3.0;
            e.num[MID] = -2.0;
            e.mid_hz = Some(700.0);
        }
        4 => {
            e.num[GAIN] = 4.0;
            e.num[MID] = 2.0;
            e.mid_hz = Some(1000.0);
        }
        5 => {
            e.num[TREBLE] = -3.0;
            e.num[BASS] = 2.0;
        }
        _ => {}
    }
    e
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_like_the_web() {
        assert_eq!(option_effect("mode", "Mod +").map(|e| e.num[MOD]), None);
        assert_eq!(option_effect("mode", "mod").unwrap().num[MOD], 0.7);
        assert_eq!(option_effect("bass_freq", "80Hz").unwrap().bass_hz, Some(80.0));
        assert_eq!(option_effect("mid_freq", "1.5k").unwrap().mid_hz, Some(1500.0));
        assert_eq!(option_effect("ratio", "8:1").unwrap().ratio, Some(8.0));
        let v = option_effect("voltage", "18V").unwrap();
        assert_eq!((v.num[GAIN], v.num[LEVEL], v.lpf), (-14.4, 7.2, None));
        assert_eq!(option_effect("gain", "lo").unwrap().num[GAIN], -5.0);
        assert_eq!(option_effect("mode", "thin").unwrap().hpf, Some(180.0));
        assert_eq!(option_effect("mode", "LED").unwrap().clip, Some(ClipKind::Hard));
        assert!(option_effect("mode", "keeley").is_some());
        assert!(option_effect("mode", "xyz").is_none());
    }
}
