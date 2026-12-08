use rig_dsp::cases::{fixtures_dir, Fixtures};
use rig_dsp::registry::ParamKind;
use rig_dsp::{create, families, Block, Buffers, FamilyInfo, Pedal, Values};

const SR: f32 = 48000.0;
const N: usize = 64;

struct Rng(u64);

impl Rng {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
        ((self.0 >> 40) as f32 / (1u64 << 24) as f32) * 2.0 - 1.0
    }
}

fn noise(len: usize, amp: f32, seed: u64) -> Vec<f32> {
    let mut r = Rng(seed);
    (0..len).map(|_| amp * r.next()).collect()
}

fn sine(len: usize, hz: f32, amp: f32) -> Vec<f32> {
    (0..len).map(|i| amp * (2.0 * std::f32::consts::PI * hz * i as f32 / SR).sin()).collect()
}

/// Runs `x` (mono, or stereo when `xr` is given) through the block, `N` frames at a time.
fn run(b: &mut dyn Block, x: &[f32], xr: Option<&[f32]>) -> (Vec<f32>, Vec<f32>, bool) {
    let mut l = x.to_vec();
    let mut r = xr.map_or_else(|| vec![0.0; x.len()], |v| v.to_vec());
    let mut stereo_out = false;
    for (cl, cr) in l.chunks_mut(N).zip(r.chunks_mut(N)) {
        let mut io = Buffers { l: cl, r: cr, stereo: xr.is_some() };
        let s = b.process(&mut io);
        if !s {
            io.r.copy_from_slice(io.l);
        }
        stereo_out |= s;
    }
    (l, r, stereo_out)
}

fn settings(info: &FamilyInfo) -> Vec<(String, Vec<f32>)> {
    let p = info.params;
    let mut out = vec![
        ("default".into(), p.iter().map(|q| q.default).collect()),
        ("min".into(), p.iter().map(|q| q.min).collect()),
        ("max".into(), p.iter().map(|q| q.max).collect()),
    ];
    let mut r = Rng(info.id.len() as u64 * 7919);
    for k in 0..6 {
        let v = p.iter().map(|q| { let t = 0.5 + 0.5 * r.next(); let t = if k % 2 == 0 { t.round() } else { t }; q.min + t * (q.max - q.min) }).collect();
        out.push((format!("random{k}"), v));
    }
    out
}

fn built(id: &str, values: &[f32]) -> Box<dyn Block> {
    let mut b = create(id).unwrap();
    b.prepare(SR, N);
    for (i, v) in values.iter().enumerate() {
        b.set_param(i, *v);
    }
    b
}

fn check(what: &str, l: &[f32], r: &[f32], limit: f32) {
    for (i, v) in l.iter().chain(r).enumerate() {
        assert!(v.is_finite(), "{what}: non-finite sample at {i}");
        assert!(!v.is_subnormal(), "{what}: denormal at {i}");
        assert!(v.abs() <= limit, "{what}: |{v}| > {limit} at {i}");
    }
}

fn stimuli() -> Vec<(&'static str, Vec<f32>)> {
    let len = SR as usize * 2;
    let mut imp = vec![0.0; len];
    imp[100] = 1.0;
    let mut burst = noise(len / 4, 1.0, 9);
    burst.resize(len * 3, 0.0);
    vec![
        ("silence", vec![0.0; len]),
        ("impulse", imp),
        ("dc", vec![0.5; len]),
        ("hot noise", noise(len, 4.0, 1)),
        ("sine", sine(len, 110.0, 0.8)),
        ("burst then 4.5 s silence", burst),
    ]
}

/// Raw blocks at every corner of their (deliberately wide) ranges: finite, no denormals, and silence in gives
/// silence out. Their extreme corners stack up to +40 dB per EQ stage, so loudness is bounded on real pedal
/// ranges in `every_pedal_survives_its_extremes` instead.
#[test]
fn every_block_stays_finite_and_bounded() {
    let stim = stimuli();
    for info in families() {
        for (name, values) in settings(info) {
            for (sname, x) in &stim {
                let mut b = built(info.id, &values);
                let (l, r, _) = run(b.as_mut(), x, None);
                check(&format!("{} {name} {sname}", info.id), &l, &r, f32::MAX);
                if *sname == "silence" {
                    let peak = l.iter().chain(&r).fold(0.0f32, |a, v| a.max(v.abs()));
                    assert!(peak < 1e-4, "{} {name}: output {peak} from silence", info.id);
                }
            }
        }
    }
}

#[test]
fn every_block_has_no_latency() {
    for info in families() {
        let b = built(info.id, &info.params.iter().map(|p| p.default).collect::<Vec<_>>());
        assert_eq!(b.latency(), 0, "{}", info.id);
    }
}

#[test]
fn reset_clears_state() {
    let x = sine(SR as usize, 220.0, 0.5);
    let dirt = noise(SR as usize, 2.0, 3);
    for info in families() {
        for (name, values) in settings(info).into_iter().take(3) {
            let mut fresh = built(info.id, &values);
            let mut used = built(info.id, &values);
            run(used.as_mut(), &dirt, None);
            used.reset();
            let (a, _, _) = run(fresh.as_mut(), &x, None);
            let (b, _, _) = run(used.as_mut(), &x, None);
            let peak = a.iter().fold(1.0f32, |m, v| m.max(v.abs()));
            let err = a.iter().zip(&b).fold(0.0f32, |m, (p, q)| m.max((p - q).abs())) / peak;
            // "max" stacks hundreds of dB of gain, which lifts 1e-30 flush-to-zero differences into view.
            let tol = if name == "max" { 1e-3 } else { 1e-5 };
            assert!(err < tol, "{} {name}: output after reset differs from a fresh block by {err}", info.id);
        }
    }
}

/// Largest jump between neighbouring samples beyond what a 220 Hz sine at that level already has.
fn max_step(y: &[f32]) -> f32 {
    y.windows(2).map(|w| (w[1] - w[0]).abs()).fold(0.0, f32::max)
}

/// Every continuous parameter swept back and forth across its range at audio rate-ish speed (a full sweep in
/// 1/4 s) must not jump further between neighbouring samples than the block ever does with the value held.
/// "0 = off" parameters are skipped: they switch a voicing filter in or out and are fixed per pedal.
#[test]
fn continuous_parameter_sweeps_do_not_click() {
    #[allow(dead_code)]
    const NOT_SWEPT: [(&str, &str, &str); 4] = [
        ("phaser", "stages", "a stage count: switches structure, fixed per pedal"),
        ("octave", "voices", "a voice count: switches structure, fixed per pedal"),
        ("wah", "q", "voicing, fixed per pedal; a high-Q peak swept 0.1..30 in 1/8 s rings by design"),
        ("delay", "time_ms", "moving the read point is a pitch glide (BBD/tape behaviour), not a click"),
    ];
    let len = SR as usize;
    let x = sine(len, 220.0, 0.3);
    let mut bad = Vec::new();
    for info in families() {
        let defaults: Vec<f32> = info.params.iter().map(|p| p.default).collect();
        for (i, p) in info.params.iter().enumerate() {
            if p.kind != ParamKind::Continuous || p.min == p.max || p.label.contains("(0 = off)") || NOT_SWEPT.iter().any(|(b, q, _)| *b == info.id && *q == p.id) {
                continue;
            }
            let mut steady = 0.0f32;
            for v in (0..=8).map(|k| p.min + k as f32 / 8.0 * (p.max - p.min)) {
                let mut vals = defaults.clone();
                vals[i] = v;
                let mut b = built(info.id, &vals);
                let (l, r, _) = run(b.as_mut(), &x, None);
                steady = steady.max(max_step(&l[len / 2..])).max(max_step(&r[len / 2..]));
            }
            let mut b = built(info.id, &defaults);
            b.set_param(i, p.min);
            let mut l = x.clone();
            let mut r = vec![0.0; len];
            let blocks = len / N;
            for (k, (cl, cr)) in l.chunks_mut(N).zip(r.chunks_mut(N)).enumerate() {
                let t = (k as f32 / blocks as f32 * 4.0).min(1.0);
                let t = if (k / (blocks / 8)) % 2 == 1 { 1.0 - t } else { t };
                b.set_param(i, p.min + t * (p.max - p.min));
                let mut io = Buffers { l: cl, r: cr, stereo: false };
                if !b.process(&mut io) {
                    io.r.copy_from_slice(io.l);
                }
            }
            let swept = max_step(&l[N * 8..]).max(max_step(&r[N * 8..]));
            if !(swept.is_finite() && swept <= 2.0 * steady + 0.02) {
                bad.push(format!("{}.{}: step {swept} while sweeping, {steady} when held", info.id, p.id));
            }
        }
    }
    assert!(bad.is_empty(), "{}", bad.join("\n"));
}

/// Dynamics, envelope and pitch-tracking blocks detect on both channels together, as a stereo pedal or rack unit does.
const LINKED: [&str; 10] = ["compressor", "comp", "limiter", "noise-gate", "gate", "wah", "around", "octave", "synth", "freeze"];

#[test]
fn stereo_input_is_kept_stereo() {
    let len = SR as usize / 2;
    let l = sine(len, 220.0, 0.4);
    let r = sine(len, 330.0, 0.4);
    for info in families() {
        let values: Vec<f32> = info.params.iter().map(|p| p.default).collect();
        let mut b = built(info.id, &values);
        let (ol, or, stereo) = run(b.as_mut(), &l, Some(&r));
        check(info.id, &ol, &or, 64.0);
        assert!(stereo, "{}: stereo input came out mono", info.id);
        let mut solo = built(info.id, &values);
        let (sl, _, _) = run(solo.as_mut(), &l, Some(&vec![0.0; len]));
        if !info.stereo && !LINKED.contains(&info.id) {
            let err = ol.iter().zip(&sl).fold(0.0f32, |m, (a, c)| m.max((a - c).abs()));
            assert!(err < 1e-5, "{}: right channel leaks into left ({err})", info.id);
        }
    }
}

#[test]
fn stereo_blocks_spread_mono_input() {
    let x = noise(SR as usize, 0.3, 5);
    for id in ["reverb"] {
        let info = rig_dsp::info(id).unwrap();
        let mut b = built(id, &info.params.iter().map(|p| p.default).collect::<Vec<_>>());
        let (l, r, stereo) = run(b.as_mut(), &x, None);
        assert!(stereo, "{id}");
        assert!(l.iter().zip(&r).any(|(a, c)| (a - c).abs() > 1e-3), "{id}: both sides identical");
    }
}

#[test]
fn tail_covers_the_ring_out() {
    let len = SR as usize * 40;
    let mut x = vec![0.0; len];
    x[0] = 1.0;
    let cases: [(&str, &[(&str, f32)]); 5] = [
        ("delay", &[("time_ms", 500.0), ("fb", 0.9), ("wet", 1.0)]),
        ("delay", &[("time_ms", 1000.0), ("fb", 0.6), ("wet", 1.0), ("analog", 1.0)]),
        ("reverb", &[("space", 3.0), ("decay_s", 8.0), ("pre_s", 0.2)]),
        ("reverb", &[("space", 0.0), ("decay_s", 1.0)]),
        ("chorus", &[("delay_ms", 10.0), ("fb", 0.9), ("wet", 1.0)]),
    ];
    for (id, set) in cases {
        let info = rig_dsp::info(id).unwrap();
        let mut b = built(id, &info.params.iter().map(|p| p.default).collect::<Vec<_>>());
        for (k, v) in set {
            b.set_param(info.index(k).unwrap(), *v);
        }
        let tail = b.tail();
        let (l, r, _) = run(b.as_mut(), &x, None);
        let peak = l.iter().chain(&r).fold(0.0f32, |m, v| m.max(v.abs()));
        let end = tail + N;
        assert!(end < len, "{id} {set:?}: tail {tail} beyond the test length");
        let after = l[end..].iter().chain(&r[end..]).fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(after < peak * 1e-3, "{id} {set:?}: {after} left after tail {tail} (peak {peak})");
        let ring = l.iter().zip(&r).rposition(|(a, c)| a.abs().max(c.abs()) > peak * 1e-3).unwrap_or(0);
        assert!(tail < ring * 5 + SR as usize, "{id} {set:?}: tail {tail} far beyond the ring-out {ring}");
    }
}

#[test]
fn every_pedal_survives_its_extremes() {
    let fx: Fixtures = serde_json::from_slice(&std::fs::read(fixtures_dir().join("cases.json")).unwrap()).unwrap();
    let x = noise(SR as usize, 1.5, 11);
    let mut ids: Vec<&String> = fx.specs.keys().collect();
    ids.sort();
    for id in ids {
        let spec = &fx.specs[id];
        for which in ["min", "max", "default"] {
            let values: Values = spec
                .params
                .iter()
                .map(|p| (p.id.clone(), match which { "min" => p.min, "max" => p.max, _ => p.default }))
                .collect();
            let mut b = Pedal::new(spec.clone());
            b.prepare(SR, N);
            b.set_values(&values);
            let (l, r, _) = run(&mut b, &x, None);
            check(&format!("{id} {which}"), &l, &r, 1024.0);
            b.reset();
            let (l, r, _) = run(&mut b, &vec![0.0; SR as usize], None);
            check(&format!("{id} {which} after reset"), &l, &r, 1e-4);
        }
    }
}

/// A compressor with its sustain and level up has no gain reduction yet when the first loud note lands
/// (zero latency, so no look-ahead), and its full makeup gain hits the output stage. The real pedal's
/// output stage clips at its supply rails, so the onset is bounded by the rail swing, softly.
#[test]
fn compressor_onset_stays_within_the_supply_rails() {
    use rig_dsp::fam::compressor::rail_peak;
    let fx: Fixtures = serde_json::from_slice(&std::fs::read(fixtures_dir().join("cases.json")).unwrap()).unwrap();
    let mut x = vec![0.0; SR as usize / 2];
    x.extend(noise(SR as usize / 2, 1.5, 21));
    let mut ids: Vec<&String> = fx.specs.keys().filter(|k| fx.specs[*k].family == "compressor").collect();
    ids.sort();
    assert!(ids.len() >= 5);
    for id in ids {
        let spec = &fx.specs[id];
        let supply = if id == "origin-cali76-bass" { 18.0 } else { 9.0 };
        let values: Values = spec.params.iter().map(|p| (p.id.clone(), p.max)).collect();
        let mut b = Pedal::new(spec.clone());
        b.prepare(SR, N);
        b.set_values(&values);
        let cal = rig_dsp::util::db_to_gain(spec.cal);
        let (l, r, _) = run(&mut b, &x, None);
        check(id, &l, &r, 1024.0);
        let peak = l.iter().chain(&r).fold(0.0f32, |m, v| m.max(v.abs())) as f64;
        let limit = rail_peak(supply) * cal * 1.001;
        assert!(peak <= limit, "{id}: onset peak {peak:.2} above the {supply} V rail swing ({limit:.2} after calibration)");
        assert!(peak > 0.5 * limit, "{id}: onset peak {peak:.2} never reaches the rails ({limit:.2})");
    }
}

#[test]
fn noise_gates_cut_hiss_and_pass_playing_at_unity() {
    let fx: Fixtures = serde_json::from_slice(&std::fs::read(fixtures_dir().join("cases.json")).unwrap()).unwrap();
    let mut spec = fx.specs["boss-ns2"].clone();
    spec.cal = 0.0;
    let values: Values = spec.params.iter().map(|d| (d.id.clone(), d.default)).collect();
    let rms = |a: &[f32]| (a.iter().map(|v| v * v).sum::<f32>() / a.len() as f32).sqrt();
    let db = |v: f32| 20.0 * v.max(1e-12).log10();
    let len = SR as usize * 2;

    let mut gate = Pedal::new(spec.clone());
    gate.prepare(SR, N);
    gate.set_values(&values);
    let hiss = noise(len, 10f32.powf(-70.0 / 20.0) * 3f32.sqrt(), 3);
    let (l, _, _) = run(&mut gate, &hiss, None);
    let out = db(rms(&l[len / 2..]));
    assert!(out < -100.0, "-70 dBFS hiss comes out at {out:.1} dBFS");

    let mut gate = Pedal::new(spec);
    gate.prepare(SR, N);
    gate.set_values(&values);
    let note = sine(len, 220.0, 0.25);
    let (l, _, _) = run(&mut gate, &note, None);
    let gain = db(rms(&l[len / 2..]) / rms(&note[len / 2..]));
    assert!(gain.abs() < 0.5, "an open gate changes the level by {gain:.2} dB");
}
