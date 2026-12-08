//! Pedals whose every control is mapped by hand to one family (`voicing.model`, set by `MODELS` in
//! src/engine/roles.ts). Control roles are the control ids. Sources are in docs/CIRCUITS.md ("Synths and
//! pitch pedals").

use super::params::Params;
use super::roles::RoleView;
use crate::fam::around::A;
use crate::fam::{freeze, octave, synth};
use crate::util::{exp_map, level_taper};

pub fn family(model: &str) -> Option<&'static str> {
    Some(match model {
        "sy1" | "micro-synth" | "bit-commander" | "data-corrupter" | "c4" => "synth",
        "superego" => "freeze",
        "b9" | "ps6" | "pitchfork" | "rainbow-machine" | "ricochet" | "whammy-dt" | "pitchfactor" | "pog2" => "octave",
        _ => return None,
    })
}

/// Parameters of the core block for a model pedal.
pub fn core(model: &str, r: &RoleView) -> Vec<f32> {
    match model {
        "sy1" => sy1(r),
        "micro-synth" => micro_synth(r),
        "bit-commander" => bit_commander(r),
        "data-corrupter" => data_corrupter(r),
        "c4" => c4(r),
        "superego" => superego(r),
        "b9" => b9(r),
        "ps6" => ps6(r),
        "pitchfork" => pitchfork(r),
        "rainbow-machine" => rainbow(r),
        "ricochet" => ricochet(r),
        "whammy-dt" => whammy_dt(r),
        "pitchfactor" => pitchfactor(r),
        "pog2" => pog2(r),
        _ => Vec::new(),
    }
}

/// Sections around the core that a model drives (output level, the organ's chorus/tremolo, delays).
pub fn around(model: &str, r: &RoleView, a: &mut [f32]) {
    let mut put = |k: A, v: f64| a[k as usize] = v as f32;
    match model {
        "bit-commander" | "data-corrupter" => put(A::OUT, level_taper(r.t("level", 0.5))),
        "c4" => {
            put(A::IN_GAIN, exp_map(0.25, 4.0, r.t("input", 0.5)));
        }
        "b9" => {
            let preset = r.raw("voice", 0.0).round() as i32;
            let m = r.t("mod", 0.4);
            if m > 0.02 {
                let click = r.t("click", 0.5);
                match preset {
                    6 => {
                        put(A::ON_TREM, 1.0);
                        put(A::TREM_RATE, exp_map(1.0, 9.0, m));
                        put(A::TREM_DEPTH, 0.5 * click);
                    }
                    7 => {
                        put(A::ON_MOD, 1.0);
                        put(A::MOD_RATE, exp_map(2.0, 9.0, m));
                        put(A::MOD_DEPTH_MS, 0.4 + 2.5 * click);
                        put(A::MOD_WET, 1.0);
                        put(A::MOD_DRY, 0.0);
                    }
                    _ => {
                        put(A::ON_MOD, 1.0);
                        put(A::MOD_RATE, exp_map(0.4, 8.0, m));
                        put(A::MOD_DEPTH_MS, 1.6);
                        put(A::MOD_WET, 0.7);
                        put(A::MOD_DRY, 0.8);
                    }
                }
            }
        }
        "pitchfactor" => {
            let t = r.t("time", 0.0).max(r.t("time_b", 0.0));
            if t > 0.02 {
                put(A::ON_ECHO, 1.0);
                put(A::ECHO_MS, exp_map(20.0, 1200.0, t));
                put(A::ECHO_FB, 0.6 * r.t("xnob", 0.0));
                put(A::ECHO_WET, 0.6 * r.t("pitch_mix", 0.5));
            }
        }
        _ => {}
    }
}

fn opt_num(r: &RoleView, role: &str) -> i32 {
    r.option(role).trim().parse().unwrap_or(1)
}

/// BOSS SY-1: TYPE picks the sound family, VARIATION one of 11 sounds in it; TONE/RATE and DEPTH act on
/// the selected sound (tone and depth, rate for the moving/sequenced types, pitch on variation 11).
fn sy1(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&synth::INFO);
    let ty = r.option("mode").to_uppercase();
    let var = opt_num(r, "variation").clamp(1, 11);
    let tone = r.t("tone", 0.5);
    let depth = r.t("depth", 0.5);
    let wave = [0.0, 1.0, 2.0, 4.0, 0.0, 3.0, 4.0, 1.0, 2.0, 0.0, 3.0][(var - 1) as usize];
    p.set("dry", level_taper(r.t("dry", 0.5)) * 0.8).set("out", level_taper(r.t("level", 0.5)) * 0.9);
    p.set("osc", 1.0).set("osc_wave", wave).set("cutoff_hz", exp_map(250.0, 9000.0, tone)).set("res", 0.8 + 6.0 * depth);
    p.set("attack_s", 0.004).set("release_s", 0.12);
    let pitch_var = var == 11;
    match ty.as_str() {
        "LEAD1" | "LEAD2" => {
            if ty == "LEAD2" {
                p.set("osc2", 0.7).set("osc2_semis", [7.0, 12.0, 0.1, 19.0, -12.0][(var as usize - 1) % 5]);
            }
            p.set("env_oct", 2.5 * depth);
        }
        "PAD" | "STR" => {
            p.set("osc2", 0.9).set("osc2_semis", if ty == "STR" { 0.12 } else { 12.08 }).set("attack_s", exp_map(0.08, 1.2, depth));
            p.set("release_s", 0.6).set("sustain", 0.6).set("vib_hz", 5.2).set("vib_st", if ty == "STR" { 0.08 } else { 0.0 });
        }
        "BASS" => {
            p.set("osc_semis", -12.0).set("sub1", 0.6).set("env_oct", 3.5 * depth);
        }
        "ORGN" => {
            p.set("osc_wave", 1.0).set("osc2", 0.7).set("osc2_semis", 12.0).set("vib_hz", exp_map(0.8, 7.0, var as f64 / 11.0)).set("vib_st", 0.15 * depth);
            p.set("cutoff_hz", exp_map(800.0, 12000.0, tone)).set("sustain", 0.5);
        }
        "BELL" => {
            p.set("osc_wave", 4.0).set("osc2", 0.6).set("osc2_semis", 19.0 + var as f64 % 3.0 * 5.0).set("release_s", exp_map(0.3, 3.0, depth)).set("sustain", 0.85);
            p.set("cutoff_hz", exp_map(2000.0, 16000.0, tone));
        }
        "SFX1" | "SFX2" => {
            let moving = (ty == "SFX1" && (6..=10).contains(&var)) || (ty == "SFX2" && var <= 3);
            if moving {
                p.set("sweep", 1.0).set("sweep_from_hz", exp_map(150.0, 6000.0, if var % 2 == 0 { 1.0 - depth } else { depth }));
                p.set("sweep_to_hz", exp_map(150.0, 6000.0, if var % 2 == 0 { depth } else { 1.0 - depth })).set("sweep_s", exp_map(2.0, 0.05, tone));
                p.set("res", 6.0);
            } else if ty == "SFX2" && var >= 9 {
                p.set("osc_wave", 4.0).set("osc_semis", 12.0 + 19.0 * depth).set("thru", 0.0);
            } else {
                p.set("env_oct", 4.0 * depth).set("res", 9.0).set("filter", 1.0);
            }
        }
        "SEQ1" | "SEQ2" => {
            p.set("step_hz", exp_map(2.0, 16.0, tone)).set("step_st", if ty == "SEQ2" { [7.0, 12.0, 5.0, 3.0][(var as usize - 1) % 4] } else { 0.0 });
            p.set("step_gate", 0.55).set("env_oct", 2.0 * depth).set("res", 4.0).set("sustain", 0.7);
            p.set("cutoff_hz", exp_map(400.0, 4000.0, depth));
        }
        _ => {
            p.set("env_oct", 2.5 * depth);
        }
    }
    if pitch_var {
        p.set("osc_semis", -12.0 + 24.0 * depth);
    }
    p.into_vec()
}

/// EHX Micro Synth: GUITAR, SUB OCTAVE, OCTAVE and SQUARE WAVE voices into one resonant filter that
/// sweeps from START to STOP at RATE each time the input crosses TRIGGER; ATTACK DELAY fades the voices in.
fn micro_synth(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&synth::INFO);
    p.set("dry", 0.0).set("thru", level_taper(r.t("dry", 0.86)) * 0.6);
    p.set("sub1", 1.2 * r.t("octave_down", 0.5)).set("up", 2.0 * r.t("octave_up", 0.5)).set("square", 0.9 * r.t("square_wave", 0.5));
    p.set("attack_s", exp_map(0.002, 1.5, r.t("attack", 0.4))).set("release_s", 0.15);
    p.set("res", exp_map(0.7, 14.0, r.t("q", 0.2)));
    p.set("sweep", 1.0).set("sweep_from_hz", exp_map(120.0, 5000.0, r.t("start_freq", 0.4))).set("sweep_to_hz", exp_map(120.0, 5000.0, r.t("stop_freq", 0.6)));
    p.set("sweep_s", exp_map(3.0, 0.02, r.t("rate", 0.8)));
    p.set("trigger_db", -6.0 - 54.0 * r.t("trigger", 0.3));
    p.set("out", 1.4);
    p.into_vec()
}

/// EarthQuaker Bit Commander: BASE (input squared up), SUB (−2 oct), DOWN (−1 oct), UP (rectifier
/// octave up) into a low-pass FILTER, LEVEL on the output.
fn bit_commander(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&synth::INFO);
    p.set("dry", 0.0).set("square", 0.9 * r.t("dry", 0.5)).set("sub2", 0.9 * r.t("octave_down", 0.5)).set("sub1", 0.9 * r.t("down", 0.5));
    p.set("up", 2.2 * r.t("octave_up", 0.5)).set("cutoff_hz", exp_map(250.0, 9000.0, r.t("filter", 0.5))).set("res", 0.9);
    p.into_vec()
}

/// EarthQuaker Data Corrupter: a PLL whose VCO runs at 1–8× the (root-shifted) input, a subharmonic that
/// divides either the squared input or the VCO, glide or vibrato on the VCO; SQUARE, SUBHARMONIC and
/// OSCILLATOR set the three levels.
fn data_corrupter(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&synth::INFO);
    let root = [-24.0, -12.0, 0.0][(r.raw("root_2", 2.0).round() as usize).min(2)];
    let mult = r.raw("pitch", 0.0).round().clamp(0.0, 7.0) + 1.0;
    let osc_st = root + 12.0 * mult.log2();
    let div = r.raw("subharmonic_interval", 0.0).round().clamp(0.0, 7.0) + 2.0;
    let from_osc = r.raw("root", 0.0) >= 0.5;
    let sub_st = if from_osc { osc_st } else { 0.0 } - 12.0 * div.log2();
    p.set("dry", 0.0).set("square", 0.8 * r.t("square", 0.5)).set("osc", 0.8 * r.t("oscillator", 0.5)).set("osc2", 0.8 * r.t("subharmonic", 0.5));
    p.set("osc_wave", 1.0).set("osc_semis", osc_st).set("osc2_semis", sub_st.max(-36.0)).set("cutoff_hz", 9000.0).set("res", 0.7);
    let rate = r.t("rate", 0.5);
    if r.raw("mod", 0.0) >= 0.5 {
        p.set("vib_hz", exp_map(0.3, 14.0, rate)).set("vib_st", 0.6).set("glide_s", 0.005);
    } else {
        p.set("glide_s", exp_map(0.002, 1.2, 1.0 - rate));
    }
    p.into_vec()
}

/// Source Audio C4: the toggle picks one of three synth presets; CONTROL 1 and 2 are the preset's two
/// main parameters (cutoff and resonance/envelope here), MIX the wet/dry balance.
fn c4(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&synth::INFO);
    let m = r.t("mix", 0.5);
    let (c1, c2) = (r.t("control_1", 0.5), r.t("control_2", 0.5));
    p.set("dry", 1.0 - m).set("out", 1.6 * m);
    match r.raw("preset", 1.0).round() as i32 {
        0 => {
            p.set("osc", 1.0).set("osc_semis", -12.0).set("sub1", 0.5).set("cutoff_hz", exp_map(150.0, 3000.0, c1)).set("env_oct", 4.0 * c2).set("res", 4.0);
        }
        2 => {
            p.set("osc", 0.8).set("osc_wave", 2.0).set("osc2", 0.6).set("osc2_semis", 7.0).set("cutoff_hz", exp_map(400.0, 8000.0, c1));
            p.set("vib_hz", exp_map(0.5, 9.0, c2)).set("vib_st", 0.25).set("attack_s", 0.12).set("sustain", 0.5);
        }
        _ => {
            p.set("up", 1.5).set("square", 0.6).set("filter", 1.0).set("cutoff_hz", exp_map(200.0, 5000.0, c1)).set("res", exp_map(1.0, 14.0, c2)).set("env_oct", 3.0);
        }
    }
    p.into_vec()
}

/// EHX Superego: SPEED/LAYER sets the fade time (momentary), how much older layers stay (latch) or how
/// long each auto-frozen note holds (auto); GLISS is the move from one frozen sound to the next.
fn superego(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&freeze::INFO);
    let speed = r.t("speed", 0.5);
    let mode = match r.raw("mode", 0.0).round() as i32 {
        0 => 0.0,
        2 => 2.0,
        _ => 1.0,
    };
    p.set("mode", mode).set("dry", level_taper(r.t("dry", 0.5)) * 0.85).set("wet", level_taper(r.t("wet", 0.5)));
    p.set("speed_s", exp_map(0.005, 3.0, speed)).set("gliss_s", if r.t("gliss", 0.0) < 0.03 { 0.0 } else { exp_map(0.03, 3.0, r.t("gliss", 0.0)) });
    p.set("layer", speed).set("hold_s", if speed > 0.97 { 8.0 } else { exp_map(0.05, 4.0, speed) });
    p.into_vec()
}

/// EHX B9: nine organ presets built from octave voices (drawbar sets), CLICK the key click, or the
/// tremolo/vibrato depth (7, 8) and the bell amount (9); MOD sets the modulation speed (`around`).
fn b9(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&octave::INFO);
    let preset = r.raw("voice", 0.0).round().clamp(0.0, 8.0) as usize;
    let click = r.t("click", 0.5);
    let sets: [[(f64, f64, f64); 3]; 9] = [
        [(0.0, 3000.0, 0.8), (-12.0, 1800.0, 0.7), (12.0, 6000.0, 0.6)],
        [(0.0, 2200.0, 0.9), (12.0, 3000.0, 0.3), (19.0, 3000.0, 0.15)],
        [(0.0, 5000.0, 0.7), (12.0, 8000.0, 0.7), (24.0, 9000.0, 0.5)],
        [(0.0, 4000.0, 0.8), (12.0, 6000.0, 0.6), (19.0, 6000.0, 0.4)],
        [(0.0, 2000.0, 0.7), (-12.0, 1200.0, 0.9), (-24.0, 800.0, 0.5)],
        [(0.0, 4000.0, 0.7), (12.0, 7000.0, 0.8), (24.0, 9000.0, 0.6 * click)],
        [(0.0, 3500.0, 0.8), (12.0, 5000.0, 0.6), (19.0, 5000.0, 0.4)],
        [(0.0, 9000.0, 0.8), (12.0, 9000.0, 0.7), (24.0, 9000.0, 0.2)],
        [(0.0, 5000.0, 0.7), (12.0, 7000.0, 0.5), (24.0, 12000.0, 1.2 * click)],
    ];
    let wet = level_taper(r.t("wet", 0.4));
    p.set("voices", 3.0).set("dry", level_taper(r.t("dry", 0.2)) * 0.8);
    for (i, (st, lp, g)) in sets[preset].iter().enumerate() {
        p.set(&format!("v{i}_semis"), *st).set(&format!("v{i}_lp_hz"), *lp).set(&format!("v{i}_gain"), g * wet * 0.8);
    }
    p.set("click", if preset <= 4 { 1.2 * click } else { 0.0 });
    p.into_vec()
}

fn shifter(voices: &[(f64, f64)], dry: f64) -> Params {
    let mut p = Params::new(&octave::INFO);
    p.set("voices", voices.len() as f64).set("dry", dry);
    for (i, (st, g)) in voices.iter().enumerate() {
        p.set(&format!("v{i}_semis"), st.clamp(-36.0, 24.0)).set(&format!("v{i}_lp_hz"), if *st < -6.0 { 4000.0 } else { 12000.0 }).set(&format!("v{i}_gain"), *g);
    }
    p
}

fn pick<T: Copy>(list: &[T], t: f64) -> T {
    list[((t * list.len() as f64) as usize).min(list.len() - 1)]
}

/// BOSS PS-6: Harmony (minor/Major in KEY, 11 SHIFT settings), Pitch Shifter (fixed semitones), Detune
/// (cents) and S-BEND (bend over BALANCE = rise time, KEY = fall time).
fn ps6(r: &RoleView) -> Vec<f32> {
    let mode = r.raw("mode", 3.0).round() as i32;
    let shift = r.t("pitch", 0.5);
    let bal = r.t("mix", 0.5);
    let (dry, wet) = ((1.0 - bal).sqrt(), bal.sqrt() * 1.1);
    let p = match mode {
        0 | 1 => {
            const H: [(i32, Option<i32>); 11] = [(-7, None), (-2, None), (-5, None), (2, None), (4, None), (5, None), (7, None), (-3, Some(-5)), (7, Some(-7)), (2, Some(4)), (2, Some(-3))];
            let (a, b) = pick(&H, shift);
            let mut p = shifter(&[(0.0, wet), (0.0, if b.is_some() { wet } else { 0.0 })], dry);
            p.set("harmony", if mode == 0 { 2.0 } else { 1.0 }).set("key", r.raw("key", 0.0).round()).set("steps", a as f64);
            if let Some(b) = b {
                p.set("harmony2", 1.0).set("steps2", b as f64);
            }
            p
        }
        2 => {
            const S: [(f64, Option<f64>); 11] = [(-24.0, None), (-12.0, None), (-7.0, None), (-5.0, None), (3.0, None), (5.0, None), (7.0, None), (12.0, None), (24.0, None), (7.0, Some(-5.0)), (12.0, Some(-5.0))];
            let (a, b) = pick(&S, shift);
            shifter(&[(a, wet), (b.unwrap_or(0.0), if b.is_some() { wet } else { 0.0 })], dry)
        }
        3 => {
            const C: [(f64, Option<f64>); 11] = [(-20.0, None), (-15.0, None), (-10.0, None), (-5.0, None), (5.0, None), (10.0, None), (15.0, None), (20.0, None), (5.0, Some(-5.0)), (10.0, Some(-10.0)), (15.0, Some(-15.0))];
            let (a, b) = pick(&C, shift);
            shifter(&[(a / 100.0, wet), (b.unwrap_or(0.0) / 100.0, if b.is_some() { wet } else { 0.0 })], dry)
        }
        _ => {
            const B: [f64; 9] = [-12.0, -24.0, -36.0, 12.0, 24.0, 24.0, 24.0, -24.0, 24.0];
            let st = pick(&B, shift);
            let rise = exp_map(0.05, 4.0, bal);
            let mut p = shifter(&[(st, 1.0)], 0.0);
            p.set("bend_s", rise).set("detune_hz", if (5..=6).contains(&((shift * 9.0) as usize)) { 5.5 } else { 0.0 });
            p.set("detune_st", 0.15).set("track", 1.0);
            p.set("window_s", exp_map(0.015, 0.06, r.t("key", 0.5)));
            p
        }
    };
    p.into_vec()
}

/// EHX Pitch Fork: SHIFT interval up, down or both (DUAL), BLEND dry→wet.
fn pitchfork(r: &RoleView) -> Vec<f32> {
    const I: [f64; 11] = [0.1, 1.0, 2.0, 4.0, 5.0, 7.0, 9.0, 10.0, 12.0, 24.0, 36.0];
    let st = I[(r.raw("pitch", 6.0).round() as usize).min(10)];
    let b = r.t("blend", 0.2);
    let (dry, wet) = ((1.0 - b).sqrt(), b.sqrt() * 1.1);
    let v = match r.raw("mode", 0.0).round() as i32 {
        0 => vec![(st.min(24.0), wet)],
        2 => vec![(-st, wet)],
        _ => vec![(st.min(24.0), wet * 0.75), (-st.max(12.0), wet * 0.75)],
    };
    shifter(&v, dry).into_vec()
}

/// EarthQuaker Rainbow Machine: PITCH from a fourth down to a third up (unison at noon), PRIMARY level,
/// SECONDARY an octave below (CCW) or above (CW) the primary, TRACKING the grain (CW = tight), TONE a
/// low-pass on the wet, MAGIC regeneration when the MAGIC switch is on.
fn rainbow(r: &RoleView) -> Vec<f32> {
    let pt = r.t("pitch", 0.5);
    let st = if pt < 0.5 { -5.0 * (0.5 - pt) / 0.5 } else { 4.0 * (pt - 0.5) / 0.5 };
    let sec = r.t("secondary", 0.5) - 0.5;
    let prim = level_taper(r.t("primary", 0.6)) * 0.7;
    let mut p = shifter(&[(st, prim), (st + if sec < 0.0 { -12.0 } else { 12.0 }, sec.abs() * 2.0 * prim)], 0.85);
    let tr = r.t("tracking", 0.8);
    p.set("track", 0.0).set("window_s", exp_map(0.06, 0.01, tr));
    p.set("tone_hz", exp_map(900.0, 20000.0, r.t("tone", 0.8)));
    if r.raw("magic_switch", 0.0) >= 0.5 {
        p.set("regen", 0.9 * r.t("magic", 0.5));
    }
    p.into_vec()
}

/// DigiTech Ricochet: PITCH interval, RANGE up/down, BALLISTICS the glide into the interval.
fn ricochet(r: &RoleView) -> Vec<f32> {
    const I: [f64; 7] = [2.0, 5.0, 7.0, 11.0, 12.0, 24.0, 12.0];
    let k = (r.raw("pitch", 3.0).round() as usize).min(6);
    let st = I[k] * if r.raw("range", 0.0) >= 0.5 { -1.0 } else { 1.0 };
    let mut p = shifter(&[(st, 1.0)], if k == 6 { 0.8 } else { 0.0 });
    p.set("bend_s", exp_map(0.01, 1.5, r.t("ballistics", 0.5)));
    p.into_vec()
}

/// DigiTech Whammy DT: the Whammy MODE swept by the treadle, then DROP TUNE (when on) shifts everything
/// by the PITCH setting (+DRY keeps the dry under it).
fn whammy_dt(r: &RoleView) -> Vec<f32> {
    const M: [(f64, f64); 21] = [
        (-12.0, 12.0), (-5.0, 7.0), (-4.0, 5.0), (7.0, 11.0), (7.0, 9.0), (5.0, 7.0), (4.0, 5.0), (3.0, 4.0), (2.0, 4.0), (0.0, 24.0), (0.0, 12.0),
        (0.0, 7.0), (0.0, 5.0), (0.0, -2.0), (0.0, -5.0), (0.0, -7.0), (0.0, -12.0), (0.0, -24.0), (0.0, -36.0), (-0.1, 0.1), (-0.25, 0.25),
    ];
    let mi = (r.raw("mode", 7.0).round() as usize).min(20);
    let (a, b) = M[mi];
    let w = a + (b - a) * r.t("position", 0.5);
    let drop_on = r.raw("bypass_2", 1.0) >= 0.5;
    const D: [f64; 18] = [-12.0, -12.0, -7.0, -6.0, -5.0, -4.0, -3.0, -2.0, -1.0, 1.0, 2.0, 3.0, 4.0, 5.0, 6.0, 7.0, 12.0, 12.0];
    let di = (r.raw("pitch", 9.0).round() as usize).min(17);
    let d = if drop_on { D[di] } else { 0.0 };
    let plus_dry = drop_on && (di == 0 || di == 17);
    let detune = mi >= 19;
    let mut voices = vec![(w + d, 1.0)];
    if detune || plus_dry {
        voices.push((d, 0.9));
    }
    shifter(&voices, if (detune && !drop_on) || plus_dry { 0.9 } else { 0.0 }).into_vec()
}

/// Eventide PitchFactor (Diatonic/H910-style use): PITCH A and B, MIX, PITCH MIX between A and B,
/// DEPTH/SPEED a pitch wobble, YNOB the wet tone; DELAY A/B and XNOB (feedback) go to the echo (`around`).
fn pitchfactor(r: &RoleView) -> Vec<f32> {
    let st = |t: f64| ((t - 0.5) * 48.0).round();
    let pm = r.t("pitch_mix", 0.5);
    let m = r.t("mix", 0.5);
    let mut p = shifter(&[(st(r.t("pitch", 0.5)), m * (1.0 - pm) * 2.0), (st(r.t("pitch_b", 0.5)), m * pm * 2.0)], 1.0 - m);
    p.set("detune_hz", exp_map(0.1, 8.0, r.t("speed", 0.5))).set("detune_st", 0.5 * r.t("depth", 0.0));
    p.set("tone_hz", exp_map(1500.0, 20000.0, r.t("ynob", 0.8)));
    p.into_vec()
}

/// EHX POG2: DRY, −2, −1, +1, +2 sliders, ATTACK swell, LP FILTER with Q, DETUNE on the upper voices,
/// DRY FX sends the dry through the attack.
fn pog2(r: &RoleView) -> Vec<f32> {
    let mut p = Params::new(&octave::INFO);
    let lp = exp_map(300.0, 20000.0, r.t("lpf", 1.0));
    let lv = |id: &str| level_taper(r.t(id, 0.0)) * 0.7;
    let down = lv("octave_down") + 0.0001;
    let up = lv("octave_up");
    let up2 = lv("octave_up_2");
    let (upper, upper_st) = if up2 > up { (up2 + up * 0.5, 24.0) } else { (up + up2 * 0.5, 12.0) };
    p.set("voices", 3.0).set("dry", level_taper(r.t("dry", 0.4)) * 0.8);
    p.set("v0_semis", upper_st).set("v0_gain", upper).set("v0_lp_hz", lp);
    p.set("v1_semis", -12.0).set("v1_gain", down).set("v1_lp_hz", lp.min(6000.0));
    p.set("v2_semis", -24.0).set("v2_gain", lv("octave_down_2")).set("v2_lp_hz", lp.min(4000.0));
    p.set("q", if r.raw("q", 0.0) >= 0.5 { 4.0 } else { 0.7 });
    let a = r.t("attack", 0.0);
    p.set("attack_s", if a < 0.03 { 0.0 } else { exp_map(0.02, 2.5, a) }).set("dry_swell", r.raw("dry_fx", 0.0));
    let d = r.t("detune", 0.0);
    p.set("detune_hz", if d < 0.03 { 0.0 } else { exp_map(0.2, 6.0, d) }).set("detune_st", 0.3 * d);
    p.into_vec()
}
