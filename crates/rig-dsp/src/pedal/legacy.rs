use super::params::Params;
use super::spec::Values;
use crate::block::Block;
use crate::dsp::clip::SPAN;
use crate::dsp::reverb::Space;
use crate::fam::{chorus, compressor, delay, drive, eq, gate, phaser, rat, reverb, tremolo, volume, wah};
use crate::util::{db_to_gain, exp_map, level_taper, opamp_gain, rc_corner, taper, Taper};

/// A control of one of the hand-built models in src/audio/models.ts.
#[derive(Clone, Copy, Debug)]
pub struct LegacyParam {
    pub id: &'static str,
    pub label: &'static str,
    pub min: f64,
    pub max: f64,
    pub default: f64,
    pub step: f64,
    pub db: bool,
}

const fn k(id: &'static str, label: &'static str, default: f64) -> LegacyParam {
    LegacyParam { id, label, min: 0.0, max: 10.0, default, step: 0.1, db: false }
}

const fn sw(id: &'static str, label: &'static str, default: f64) -> LegacyParam {
    LegacyParam { id, label, min: 0.0, max: 1.0, default, step: 1.0, db: false }
}

const fn ms(id: &'static str, label: &'static str, min: f64, max: f64, default: f64) -> LegacyParam {
    LegacyParam { id, label, min, max, default, step: 1.0, db: false }
}

const fn band(id: &'static str, label: &'static str) -> LegacyParam {
    LegacyParam { id, label, min: -15.0, max: 15.0, default: 0.0, step: 0.5, db: true }
}

pub struct LegacyModel {
    pub id: &'static str,
    pub params: &'static [LegacyParam],
}

const GE7: [f64; 7] = [100.0, 200.0, 400.0, 800.0, 1600.0, 3200.0, 6400.0];
const GEB7: [f64; 7] = [50.0, 120.0, 400.0, 500.0, 800.0, 4500.0, 10000.0];

pub static MODELS: [LegacyModel; 23] = [
    LegacyModel { id: "ibanez-ts808", params: &[k("drive", "OVERDRIVE", 4.0), k("level", "LEVEL", 6.0), k("tone", "TONE", 5.0)] },
    LegacyModel { id: "klon-centaur", params: &[k("gain", "GAIN", 3.0), k("treble", "TREBLE", 5.0), k("output", "OUTPUT", 6.0)] },
    LegacyModel { id: "boss-bd2", params: &[k("level", "LEVEL", 6.0), k("tone", "TONE", 5.0), k("gain", "GAIN", 4.0)] },
    LegacyModel { id: "proco-rat2", params: &[k("dist", "DISTORTION", 5.0), k("filter", "FILTER", 4.0), k("volume", "VOLUME", 5.0)] },
    LegacyModel { id: "boss-ds1", params: &[k("level", "LEVEL", 6.0), k("tone", "TONE", 5.0), k("dist", "DIST", 6.0)] },
    LegacyModel { id: "ehx-big-muff", params: &[k("volume", "VOLUME", 5.0), k("tone", "TONE", 5.0), k("sustain", "SUSTAIN", 6.0)] },
    LegacyModel { id: "dunlop-fuzz-face", params: &[k("volume", "VOLUME", 5.0), k("fuzz", "FUZZ", 7.0)] },
    LegacyModel { id: "xotic-ep-booster", params: &[k("boost", "BOOST", 3.0), sw("bright", "BRIGHT", 0.0)] },
    LegacyModel { id: "darkglass-b7k", params: &[k("level", "LEVEL", 5.0), k("blend", "BLEND", 5.0), k("drive", "DRIVE", 5.0), k("bass", "BASS", 5.0), k("lomids", "LO MIDS", 5.0), k("himids", "HI MIDS", 5.0), k("treble", "TREBLE", 5.0)] },
    LegacyModel { id: "mxr-dyna-comp", params: &[k("output", "OUTPUT", 5.0), k("sens", "SENSITIVITY", 5.0)] },
    LegacyModel { id: "isp-decimator", params: &[k("thr", "THRESHOLD", 4.0)] },
    LegacyModel { id: "boss-ge7", params: &[band("b0", "100"), band("b1", "200"), band("b2", "400"), band("b3", "800"), band("b4", "1.6k"), band("b5", "3.2k"), band("b6", "6.4k"), band("level", "LEVEL")] },
    LegacyModel { id: "boss-geb7", params: &[band("b0", "50"), band("b1", "120"), band("b2", "400"), band("b3", "500"), band("b4", "800"), band("b5", "4.5k"), band("b6", "10k"), band("level", "LEVEL")] },
    LegacyModel { id: "dunlop-crybaby", params: &[k("pos", "TOE ◂▸ HEEL", 5.0)] },
    LegacyModel { id: "boss-ce2", params: &[k("rate", "RATE", 3.0), k("depth", "DEPTH", 6.0)] },
    LegacyModel { id: "mxr-phase90", params: &[k("speed", "SPEED", 3.0)] },
    LegacyModel { id: "boss-tr2", params: &[k("rate", "RATE", 5.0), k("wave", "WAVE", 2.0), k("depth", "DEPTH", 6.0)] },
    LegacyModel { id: "mxr-m117r", params: &[k("manual", "MANUAL", 4.0), k("width", "WIDTH", 6.0), k("speed", "SPEED", 3.0), k("regen", "REGEN", 6.0)] },
    LegacyModel { id: "boss-dd3", params: &[k("level", "E.LEVEL", 4.0), k("feedback", "F.BACK", 4.0), ms("time", "D.TIME", 12.5, 800.0, 380.0)] },
    LegacyModel { id: "mxr-carbon-copy", params: &[k("regen", "REGEN", 4.0), k("mix", "MIX", 4.0), ms("time", "DELAY", 20.0, 600.0, 320.0), sw("mod", "MOD", 1.0)] },
    LegacyModel { id: "emt-140", params: &[k("mix", "MIX", 3.0), k("decay", "DECAY", 7.0), k("tone", "TONE", 6.0), k("pre", "PRE-DELAY", 1.0)] },
    LegacyModel { id: "fender-spring", params: &[k("mix", "MIX", 3.5), k("decay", "DECAY", 7.0), k("tone", "TONE", 6.0), k("pre", "PRE-DELAY", 1.0)] },
    LegacyModel { id: "boss-fv500", params: &[k("vol", "VOLUME", 8.0)] },
];

pub fn model(id: &str) -> Option<&'static LegacyModel> {
    MODELS.iter().find(|m| m.id == id)
}

fn t10(p: &Values, m: &LegacyModel, id: &str) -> f64 {
    let d = m.params.iter().find(|x| x.id == id).map_or(0.0, |x| x.default);
    p.get(id).copied().filter(|v| v.is_finite()).unwrap_or(d) / 10.0
}

fn raw(p: &Values, m: &LegacyModel, id: &str) -> f64 {
    let d = m.params.iter().find(|x| x.id == id).map_or(0.0, |x| x.default);
    p.get(id).copied().filter(|v| v.is_finite()).unwrap_or(d)
}

fn level_gain(t: f64, makeup_db: f64) -> f64 {
    db_to_gain(makeup_db) * level_taper(t)
}

fn db(x: f64) -> f64 {
    20.0 * x.log10()
}

fn pre_gain(db: f64) -> f64 {
    db_to_gain(db) / SPAN
}

/// Shared defaults of `driveCore` in models.ts.
fn drive_core(hp: f64, hump: Option<(f64, f64, f64)>, clip: &str, post_lp: f64, dirty: f64, clean: f64) -> Params {
    let mut d = Params::new(&drive::INFO);
    d.set("hp_hz", hp).set("hp_q", 0.6);
    let (f, q, g) = hump.unwrap_or((1000.0, 1.0, 0.0));
    d.set("hump_kind", 0.0).set("hump_hz", f).set("hump_q", q).set("hump_db", g);
    d.set("shape", crate::dsp::clip::SHAPES.iter().position(|s| *s == clip).unwrap() as f64);
    d.set("dc_hz", 18.0).set("post_lp_hz", post_lp).set("dirty", dirty).set("clean", clean);
    d.set("tone_mode", 0.0).set("filter_hz", 22000.0).set("level", 1.0);
    d
}

pub fn build(id: &str) -> Option<Box<dyn Block>> {
    Some(match id {
        "ibanez-ts808" | "klon-centaur" | "boss-bd2" | "boss-ds1" | "ehx-big-muff" | "dunlop-fuzz-face" | "xotic-ep-booster" => Box::new(drive::Drive::new()),
        "darkglass-b7k" => Box::new(super::chain::Chain::new(vec![(Box::new(drive::Drive::new()), drive::INFO.params.len()), (Box::new(eq::Eq::new()), eq::INFO.params.len())])),
        "proco-rat2" => Box::new(rat::Rat::new()),
        "mxr-dyna-comp" => Box::new(compressor::Compressor::new()),
        "isp-decimator" => Box::new(gate::NoiseGate::raw()),
        "boss-ge7" | "boss-geb7" => Box::new(eq::Eq::new()),
        "dunlop-crybaby" => Box::new(wah::Wah::new()),
        "boss-ce2" | "mxr-m117r" => Box::new(chorus::Chorus::new()),
        "mxr-phase90" => Box::new(phaser::Phaser::new()),
        "boss-tr2" => Box::new(tremolo::Tremolo::new()),
        "boss-dd3" | "mxr-carbon-copy" => Box::new(delay::DelayBlock::new()),
        "emt-140" | "fender-spring" => Box::new(reverb::Reverb::new()),
        "boss-fv500" => Box::new(volume::Volume::new()),
        _ => return None,
    })
}

/// The block parameters for a legacy model's own control values (the `update(p)` of each model in models.ts).
pub fn values(id: &str, p: &Values) -> Option<Vec<f32>> {
    let m = model(id)?;
    let t = |k: &str| t10(p, m, k);
    let out = match id {
        "ibanez-ts808" => {
            let mut d = drive_core(720.0, Some((720.0, 0.7, 2.0)), "soft", 6000.0, 0.34, 1.0);
            d.set("drive", pre_gain(db(opamp_gain(t("drive"), 51e3, 500e3, 4.7e3, Taper::A, 0.1))));
            d.set("tone_mode", 1.0).set("tone_hz", exp_map(700.0, 7500.0, t("tone")));
            d.set("level", level_gain(t("level"), -11.8));
            d
        }
        "klon-centaur" => {
            let g = t("gain");
            let mut d = drive_core(160.0, Some((1000.0, 0.6, 1.5)), "germanium", 9000.0, 0.42, 1.0);
            d.set("drive", pre_gain(db(1.0 + 422e3 / (17e3 + 100e3 * (1.0 - g)))));
            d.set("clean", 1.0 - g * 0.75);
            d.set("tone_mode", 3.0).set("tone_hz", 1800.0).set("tone_db", -9.0 + t("treble") * 16.0);
            d.set("level", level_gain(t("output"), -3.9));
            d
        }
        "boss-bd2" => {
            let mut d = drive_core(90.0, Some((900.0, 0.5, -1.0)), "tube", 7000.0, 0.4, 0.0);
            d.set("drive", pre_gain(10.0 + t("gain") * 34.0));
            d.set("stage2", 1.0).set("s2_hp_hz", 0.0).set("s2_gain", 2.0 / SPAN).set("s2_lp_hz", 0.0).set("s2_out", 0.5);
            d.set("tone_mode", 3.0).set("tone_hz", 1400.0).set("tone_db", -10.0 + t("tone") * 18.0);
            d.set("level", level_gain(t("level"), -9.3));
            d
        }
        "boss-ds1" => {
            let tone = t("tone");
            let mut d = drive_core(110.0, Some((700.0, 0.7, 2.0)), "hard", 9000.0, 0.3, 0.0);
            d.set("drive", pre_gain(16.0 + db(1.0 + 20.1 * taper(t("dist"), Taper::A, 0.1))));
            d.set("tone_mode", 2.0).set("scoop_lp_hz", 234.0).set("scoop_hp_hz", 1063.0);
            d.set("scoop_lp", 1.6 * (1.0 - tone)).set("scoop_hp", 2.2 * tone).set("scoop_flat", 0.0);
            d.set("level", level_gain(t("level"), -13.2));
            d
        }
        "ehx-big-muff" => {
            let tone = t("tone");
            let mut d = drive_core(70.0, None, "soft", 5000.0, 1.0, 0.0);
            d.set("drive", pre_gain(23.4 + db(0.02 + 0.98 * t("sustain"))));
            d.set("stage2", 1.0).set("s2_hp_hz", 120.0).set("s2_gain", db_to_gain(25.2) / SPAN).set("s2_lp_hz", 4000.0).set("s2_out", 1.0);
            d.set("tone_mode", 2.0).set("scoop_lp_hz", 723.0).set("scoop_hp_hz", 1809.0);
            d.set("scoop_lp", 0.5 * (1.0 - tone)).set("scoop_hp", 0.75 * tone).set("scoop_flat", 0.0);
            d.set("level", db_to_gain(-11.5) * 2.0 * t("volume"));
            d
        }
        "dunlop-fuzz-face" => {
            let mut d = drive_core(45.0, None, "asym", 5200.0, 0.38, 0.0);
            d.set("drive", pre_gain(18.0 + t("fuzz") * 37.0));
            d.set("level", level_gain(t("volume"), -10.4));
            d
        }
        "xotic-ep-booster" => {
            let mut d = drive_core(30.0, None, "boost", 0.0, 1.0, 0.0);
            d.set("hp_q", 0.7).set("dc_hz", 0.0);
            d.set("hump_kind", 1.0).set("hump_hz", 3000.0).set("hump_q", 0.7).set("hump_db", if raw(p, m, "bright") != 0.0 { 5.0 } else { 1.5 });
            d.set("drive", db_to_gain(t("boost") * 20.0));
            d
        }
        "darkglass-b7k" => {
            let b = t("blend");
            let mut d = drive_core(260.0, None, "soft", 4800.0, 0.45 * b, 1.0 - b);
            d.set("drive", pre_gain(10.0 + t("drive") * 34.0));
            let mut e = Params::new(&eq::INFO);
            e.set("count", 4.0).set("pre", 1.0).set("level", level_gain(t("level"), -6.8));
            for (i, (kind, f, q, g)) in [(3.0, 80.0, 0.7, t("bass")), (5.0, 500.0, 0.9, t("lomids")), (5.0, 1500.0, 0.9, t("himids")), (4.0, 5000.0, 0.7, t("treble"))].into_iter().enumerate() {
                e.band(i, kind, f, q, (g - 0.5) * 24.0);
            }
            let mut v = d.into_vec();
            v.extend(e.into_vec());
            return Some(v);
        }
        "proco-rat2" => {
            let mut r = Params::new(&rat::INFO);
            r.set("dist_r", 100e3 * taper(t("dist"), Taper::A, 0.1));
            r.set("filter_hz", rc_corner(1.5e3 + 100e3 * taper(t("filter"), Taper::A, 0.1), 3.3e-9));
            r.set("volume", level_gain(t("volume"), -10.8));
            r
        }
        "mxr-dyna-comp" => {
            let s = t("sens");
            let mut c = Params::new(&compressor::INFO);
            c.set("in_gain", 1.0).set("split", 0.0).set("knee", 8.0).set("ratio", 12.0).set("attack", 0.005).set("release", 1.0);
            c.set("threshold", -8.0 - s * 42.0).set("tone_db", 0.0).set("dry", 0.0);
            c.set("make", db_to_gain(s * 18.0) * level_gain(t("output"), -12.7));
            c
        }
        "isp-decimator" => {
            let mut g = Params::new(&gate::INFO);
            g.set("threshold", -80.0 + t("thr") * 55.0).set("release", 0.06);
            g
        }
        "boss-ge7" | "boss-geb7" => {
            let bands = if id == "boss-ge7" { GE7 } else { GEB7 };
            let mut e = Params::new(&eq::INFO);
            e.set("count", 7.0).set("pre", 1.0).set("level", db_to_gain(raw(p, m, "level")));
            for (i, f) in bands.iter().enumerate() {
                let kind = if i == 0 { 3.0 } else if i == 6 { 4.0 } else { 5.0 };
                e.band(i, kind, *f, 1.4, raw(p, m, &format!("b{i}")));
            }
            e
        }
        "dunlop-crybaby" => {
            let f = exp_map(2200.0, 400.0, t("pos"));
            let mut w = Params::new(&wah::INFO);
            w.set("env", 0.0).set("mode", 0.0).set("freq_hz", f).set("lp_hz", f * 1.6).set("q", 4.5).set("peak_db", 16.0).set("out", 0.55);
            w
        }
        "boss-ce2" => {
            let mut c = Params::new(&chorus::INFO);
            c.set("delay_ms", 8.0).set("depth_ms", t("depth") * 3.5).set("rate_hz", exp_map(0.15, 3.5, t("rate"))).set("wave", 0.0);
            c.set("fb", 0.0).set("lp_hz", 5500.0).set("dry", 0.75).set("wet", 0.75);
            c
        }
        "mxr-m117r" => {
            let base = exp_map(0.8, 8.0, t("manual"));
            let mut c = Params::new(&chorus::INFO);
            c.set("delay_ms", base).set("depth_ms", base * 0.9 * t("width")).set("rate_hz", exp_map(0.05, 4.0, t("speed"))).set("wave", 0.0);
            c.set("fb", t("regen") * 0.85).set("lp_hz", 0.0).set("dry", 0.65).set("wet", 0.65);
            c
        }
        "mxr-phase90" => {
            let mut ph = Params::new(&phaser::INFO);
            ph.set("stages", 4.0).set("center_hz", 640.0).set("spread", 0.0).set("span_hz", 520.0).set("rate_hz", exp_map(0.08, 7.0, t("speed")));
            ph.set("wave", 0.0).set("fb", 0.25).set("dry", 0.6).set("wet", 0.6);
            ph
        }
        "boss-tr2" => {
            let mut tr = Params::new(&tremolo::INFO);
            tr.set("rate_hz", exp_map(1.0, 12.0, t("rate"))).set("depth", t("depth") * 0.5).set("wave_mix", t("wave")).set("shape", 0.0).set("level", 1.0);
            tr
        }
        "boss-dd3" => {
            let mut d = Params::new(&delay::INFO);
            d.set("time_ms", raw(p, m, "time")).set("fb", t("feedback") * 0.92).set("wet", t("level") * 0.9).set("dry", 1.0);
            d.set("lp_hz", 11000.0).set("hp_hz", 0.0).set("analog", 0.0).set("mod_ms", 0.0).set("flutter_ms", 0.0);
            d
        }
        "mxr-carbon-copy" => {
            let mut d = Params::new(&delay::INFO);
            d.set("time_ms", raw(p, m, "time")).set("fb", t("regen") * 0.95).set("wet", t("mix") * 1.1).set("dry", 1.0);
            d.set("lp_hz", 2400.0).set("hp_hz", 140.0).set("analog", 1.0).set("mod_rate_hz", 0.9).set("mod_wave", 0.0);
            d.set("mod_ms", if raw(p, m, "mod") != 0.0 { 1.2 } else { 0.0 }).set("flutter_ms", 0.0);
            d
        }
        "emt-140" | "fender-spring" => {
            let space = if id == "emt-140" { Space::Plate } else { Space::Spring };
            let mix = t("mix");
            let mut r = Params::new(&reverb::INFO);
            r.set("space", space as usize as f64).set("decay_s", super::map::reverb_rt(space, t("decay")));
            r.set("pre_s", t("pre") * 0.2).set("tone_hz", exp_map(1500.0, 14000.0, t("tone"))).set("hp_hz", 120.0);
            r.set("dry", 1.0 - mix * 0.35).set("wet", mix * 1.4 * super::map::reverb_trim(space, t("decay")));
            r
        }
        "boss-fv500" => {
            let v = t("vol");
            let mut g = Params::new(&volume::INFO);
            g.set("gain", v * v * 1.6);
            g
        }
        _ => return None,
    };
    Some(out.into_vec())
}
