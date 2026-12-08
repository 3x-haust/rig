//! Native blocks against the web version, case by case (fixtures from crates/rig-dsp/harness).
//! `cargo test --release -p rig-dsp --test web` (a debug build takes about two minutes).
//! `cargo run --release -p rig-dsp --example compare [id or family…]` prints the numbers per case.
//!
//! Where the port matches the web DSP the tolerances are tight. Where it deliberately does something
//! different the measurement that the difference moves is either loosened or skipped, with the reason:
//!
//! - compressor: split-band models (`hpf` role) use a real LR2 crossover. The web used Q 0.5 *dB*
//!   biquads, so its "flat" lows/highs sum had a +6.5 dB bump around the crossover, which the compressor
//!   then works on: their level and sweep bounds are 1 dB and 0.5 dB looser. The output stage
//!   also soft-clips at the pedal's supply rails (9 V, or 18 V for the Cali76); the cases here stay below
//!   its knee, so they are unaffected (robust.rs checks the onset it bounds).
//! - chorus / tremolo / vibe / flanger / phaser: LFOs start at phase 0 at 1 Hz-or-target, the web's
//!   oscillators began at 440 Hz and glided down, so their phase at any given instant differs. Impulse,
//!   stepped-sine and sweep levels sample that phase and are not compared; steady levels, spectra of the
//!   DI clip and the modulation rate are.
//! - flanger: the web's DelayNode feedback cycle adds a 128-frame render quantum, so its comb is
//!   tuned to `d + 128` samples while the tap is at `d`. Native feedback is at the tap delay, as in a
//!   real BBD flanger, so the comb teeth are elsewhere: only loudness and broad spectrum are bounded.
//! - phaser / vibe: N first-order all-pass stages (the circuit) instead of N Q-0.5 biquads (2N poles),
//!   with immediate feedback instead of 128-frame-late feedback: half as many notches, so loudness and
//!   broad spectrum only.
//! - delay: digital repeat filters are Butterworth; the web's Q 0.6 dB filters peak above unity, so
//!   HOLD (feedback 0.995) runs away there and stays a held repeat here (case boss-dd3~mode-3 skipped).
//!   Repeats are spaced `time` apart rather than `time + 128` samples. At high feedback the repeats
//!   therefore fade a little sooner/later than the web's, which the impulse-level bound allows for.
//! - the legacy CE-2 model's LFO (0.15-3.5 Hz) is slow enough that a 4 s render sees under two cycles,
//!   so the glide from 440 Hz the web oscillator starts with still shows in its rate and envelope.
//! - reverb: algorithmic tanks (spring, Dattorro plate, FDN room/hall/ambient) instead of IRs; decay
//!   and wet energy are matched to the web IRs, the fine structure is not.
//! - clip shapes: the transfer tables are shifted to pass exactly 0 at 0. The web's even-length
//!   WaveShaper curves put asymmetric shapes (asym, tube) a hair off zero, a constant DC that dominates
//!   a lone impulse, so the impulse measurements are skipped for those shapes.
//! - octave: 1 ms base delay instead of 100 ms, so envelopes and impulse responses differ in time. The
//!   grain length follows the played period (a whole number of periods, about 30 ms) instead of a fixed
//!   60 ms, which removes most of the splice beating the web version has, so spectra are only bounded.
//! - compressors and noise gates: the web app also ran its generic 4:1 compressor (+ makeup) in front
//!   of the pedal's own compressor or gate whenever the pedal had a ratio/attack/release/amount control,
//!   compressing twice and lifting the noise into the gate's open range. Both sides now run only the
//!   pedal's own compressor or gate: the web references for those pedals were re-rendered with the same
//!   fix in the web source (`ONLY=<pedal>~ node harness/render-web.mjs`, then `fixtures -- metrics`).
//! - drive voicing switches (MODE, VOICE, VOLTAGE): the gain and clipping a position adds now reach
//!   the drive core, relative to the default position; the web dropped them, so the non-default
//!   positions are skipped.

use rig_dsp::cases::{compare, load, run, Case, Diff};
use rig_dsp::analysis::Metrics;
use std::collections::HashMap;

#[derive(Clone, Copy)]
struct Tol {
    level: f64,
    imp_level: Option<f64>,
    spec: f64,
    sweep: Option<f64>,
    thd: Option<f64>,
    env: Option<f64>,
    decay: Option<(f64, f64)>,
    echo_ms: Option<f64>,
    rate: Option<f64>,
    imp_resp: bool,
}

const EXACT: Tol = Tol { level: 0.1, imp_level: Some(0.2), spec: 0.25, sweep: Some(0.25), thd: Some(1.0), env: Some(0.1), decay: None, echo_ms: None, rate: None, imp_resp: true };

fn family(c: &Case) -> &str {
    match c.model.as_deref() {
        Some("boss-ce2") => "slow chorus",
        Some("mxr-phase90") => "phaser",
        Some("mxr-m117r") => "flanger",
        Some("boss-tr2") => "tremolo",
        _ => &c.family,
    }
}

fn tol(c: &Case, specs: &HashMap<String, rig_dsp::PedalSpec>) -> Tol {
    let split_band = c.pedal.as_ref().and_then(|p| specs.get(p)).is_some_and(|s| s.roles.values().any(|r| r == "hpf"));
    match family(c) {
        "compressor" if split_band => Tol { level: 2.5, imp_level: Some(1.0), spec: 2.5, sweep: Some(2.5), thd: Some(1.0), env: Some(1.0), ..EXACT },
        "compressor" => Tol { level: 1.5, imp_level: Some(1.0), spec: 2.5, sweep: Some(2.0), thd: Some(1.0), env: Some(1.0), ..EXACT },
        "chorus" => Tol { level: 1.0, imp_level: None, spec: 0.6, sweep: Some(1.2), thd: None, env: Some(1.0), rate: Some(0.03), ..EXACT },
        "slow chorus" => Tol { level: 1.0, imp_level: None, spec: 1.0, sweep: Some(3.0), thd: None, env: Some(2.5), rate: Some(0.08), ..EXACT },
        "tremolo" => Tol { level: 1.2, imp_level: None, spec: 2.0, sweep: None, thd: None, env: None, rate: Some(0.03), ..EXACT },
        "flanger" => Tol { level: 6.5, imp_level: None, spec: 6.0, sweep: Some(7.5), thd: None, env: None, ..EXACT },
        "phaser" | "vibe" => Tol { level: 6.5, imp_level: None, spec: 8.5, sweep: Some(8.5), thd: None, env: None, ..EXACT },
        "delay-digital" | "delay-analog" | "delay-tape" | "legacy:delay" => {
            Tol { level: 2.5, imp_level: Some(4.5), spec: 1.3, sweep: Some(0.9), thd: None, env: None, decay: Some((0.85, 1.12)), echo_ms: Some(1.0), rate: Some(0.06), imp_resp: true }
        }
        "reverb" | "legacy:reverb" => Tol { level: 3.0, imp_level: Some(3.5), spec: 2.5, sweep: Some(3.0), thd: None, env: None, decay: Some((0.75, 1.4)), ..EXACT },
        "octave" => Tol { level: 1.2, imp_level: None, spec: 8.0, sweep: Some(5.0), thd: None, env: None, ..EXACT },
        "worklet" if c.id.contains(".asym.") || c.id.contains(".tube.") => Tol { imp_level: None, imp_resp: false, ..EXACT },
        _ => EXACT,
    }
}

const SKIP: [(&str, &str); 16] = [
    ("ibanez-ts9dx~mode-3", "the mode switch's gain step reaches the drive core (the web dropped it)"),
    ("fulltone-ocd~mode-0", "the mode switch's gain step reaches the drive core (the web dropped it)"),
    ("boss-tb2w~voltage-2", "the voltage switch's gain step reaches the drive core (the web dropped it)"),
    ("boss-dd3~mode-3", "HOLD: the web version runs away (loop gain > 1 at the repeat filter's resonance)"),
    ("mxr-m169~feedback-max", "max regen self-oscillates into the BBD saturation in both; the first-echo detector picks a late peak"),
    ("strymon-dig~time-max", "the first-echo detector picks the second repeat in one of the two"),
    ("strymon-ola~default", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("strymon-ola~tone-max", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("strymon-ola~voice-2", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("boss-ph3~feedback-max", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("strymon-elcap~default", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("strymon-elcap~time-max", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("strymon-bluesky~mix-max", "the web version ignored selectors whose positions it could not read when the core shared the role; native applies the generic per-position step (CIRCUITS.md), so the switch is audible"),
    ("boss-re2~default", "numbered tape-head MODE positions now set the head (delay time) and the repeat level"),
    ("boss-re2~tone-max", "numbered tape-head MODE positions now set the head (delay time) and the repeat level"),
    ("boss-re2~mode-10", "numbered tape-head MODE positions now set the head (delay time) and the repeat level"),
];

fn check(c: &Case, d: &Diff, specs: &HashMap<String, rig_dsp::PedalSpec>) -> Vec<String> {
    let t = tol(c, specs);
    let mut bad = Vec::new();
    let mut over = |what: &str, v: Option<f64>, lim: Option<f64>| {
        if let (Some(v), Some(lim)) = (v, lim) {
            if v.abs() > lim || v.is_nan() {
                bad.push(format!("{what} {v:.2} > {lim}"));
            }
        }
    };
    over("level", Some(d.level_db), Some(t.level));
    over("impulse level", Some(d.imp_level_db), t.imp_level);
    over("DI spectrum", d.di_spec_db, Some(t.spec));
    over("sweep spectrum", d.sweep_spec_db, t.sweep);
    over("impulse response", d.imp_spec_db, t.imp_resp.then_some(t.spec));
    over("THD", d.thd_db, t.thd);
    over("envelope", d.env_db, t.env);
    over("first echo (ms)", d.echo_ms, t.echo_ms);
    over("rate", d.rate_ratio.map(|r| r - 1.0), t.rate);
    if let (Some(r), Some((lo, hi))) = (d.decay_ratio, t.decay) {
        if !(lo..=hi).contains(&r) {
            bad.push(format!("decay ratio {r:.2} outside {lo}..{hi}"));
        }
    }
    bad
}

#[test]
fn native_matches_web() {
    let (fx, web, di) = load();
    let cases: Vec<&Case> = fx.cases.iter().filter(|c| web.contains_key(&c.id) && !SKIP.iter().any(|(id, _)| *id == c.id)).collect();
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
    let chunk = cases.len().div_ceil(threads);
    let results: Vec<(String, HashMap<String, Metrics>)> = std::thread::scope(|s| {
        let hs: Vec<_> = cases.chunks(chunk).map(|part| s.spawn(|| part.iter().map(|c| (c.id.clone(), run(c, &fx.specs, &di))).collect::<Vec<_>>())).collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let mut failures = Vec::new();
    for (c, (id, r)) in cases.iter().zip(&results) {
        assert_eq!(&c.id, id);
        let bad = check(c, &compare(r, &web[id]), &fx.specs);
        if !bad.is_empty() {
            failures.push(format!("{} [{}]: {}", c.id, c.family, bad.join(", ")));
        }
    }
    assert!(failures.is_empty(), "{} of {} cases off:\n{}", failures.len(), cases.len(), failures.join("\n"));
    assert!(cases.len() > 300, "only {} cases", cases.len());
}
