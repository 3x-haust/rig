//! The controls around a capture (`PedalMap::build_capture`) leave it untouched at their defaults, since
//! the capture already is the gear at those settings, and only act once turned from there (fixture from
//! `scripts/capture-specs.mjs`).

use rig_dsp::cases::fixtures_dir;
use rig_dsp::pedal::CaptureSpec;
use rig_dsp::{Block, Buffers, PedalMap, PedalSpec, Values};
use serde::Deserialize;

const SR: f32 = 48000.0;
const BLOCK: usize = 128;

#[derive(Deserialize)]
struct Fixture {
    specs: Vec<PedalSpec>,
}

struct Thru;

impl Block for Thru {
    fn prepare(&mut self, _: f32, _: usize) {}
    fn set_param(&mut self, _: usize, _: f32) {}
    fn process(&mut self, io: &mut Buffers) -> bool {
        io.stereo
    }
    fn reset(&mut self) {}
}

fn specs() -> Vec<PedalSpec> {
    let fx: Fixture = serde_json::from_slice(&std::fs::read(fixtures_dir().join("capture-specs.json")).unwrap()).unwrap();
    fx.specs
        .into_iter()
        .map(|mut s| {
            s.capture = Some(CaptureSpec { path: String::new(), conditioning: Vec::new() });
            s
        })
        .collect()
}

fn signal() -> Vec<f32> {
    let mut s: u32 = 0x2545_f491;
    (0..SR as usize * 2)
        .map(|i| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            let t = i as f32 / SR;
            let env = if (i / (SR as usize / 4)) % 2 == 0 { 0.6 } else { 0.05 };
            env * (0.7 * (2.0 * std::f32::consts::PI * 110.0 * t).sin() + 0.3 * (s as f32 / u32::MAX as f32 * 2.0 - 1.0))
        })
        .collect()
}

fn render(map: &PedalMap, values: &Values, x: &[f32]) -> Vec<f32> {
    let mut block = map.build_capture(Box::new(Thru));
    block.prepare(SR, BLOCK);
    for (i, v) in map.params(values).into_iter().enumerate() {
        block.set_param(i, v);
    }
    block.reset();
    let mut out = Vec::with_capacity(x.len());
    let (mut l, mut r) = (vec![0.0f32; BLOCK], vec![0.0f32; BLOCK]);
    for chunk in x.chunks(BLOCK) {
        let n = chunk.len();
        l[..n].copy_from_slice(chunk);
        r[..n].copy_from_slice(chunk);
        block.process(&mut Buffers { l: &mut l[..n], r: &mut r[..n], stereo: false });
        out.extend_from_slice(&l[..n]);
    }
    out
}

fn residual_db(a: &[f32], b: &[f32]) -> f64 {
    let d: f64 = a.iter().zip(b).map(|(x, y)| ((*x - *y) as f64).powi(2)).sum();
    let m: f64 = b.iter().map(|v| (*v as f64).powi(2)).sum();
    10.0 * (d / m).max(1e-20).log10()
}

fn defaults(spec: &PedalSpec) -> Values {
    spec.params.iter().map(|d| (d.id.clone(), d.default)).collect()
}

#[test]
fn controls_around_a_capture_are_neutral_at_their_defaults() {
    let x = signal();
    let mut bad = Vec::new();
    let specs = specs();
    assert!(specs.len() > 100, "only {} specs in the fixture", specs.len());
    for spec in specs {
        let map = PedalMap::new(spec.clone());
        let y = render(&map, &defaults(&spec), &x);
        let tail = y.len() / 4;
        let db = residual_db(&y[tail..], &x[tail..]);
        if db > -60.0 {
            bad.push(format!("{}: {db:.1} dB off the bare capture", spec.id));
        }
    }
    assert!(bad.is_empty(), "{} captures changed at default controls:\n{}", bad.len(), bad.join("\n"));
}

#[test]
fn a_compression_knob_around_a_capture_only_adds_compression_past_its_default() {
    let spec = specs().into_iter().find(|s| s.id == "amp:ampeg-svt-7-pro").expect("SVT-7 Pro in the fixture");
    let knob = spec.params.iter().find(|d| spec.roles.get(&d.id).map(String::as_str) == Some("amount")).expect("a compression knob").clone();
    let map = PedalMap::new(spec.clone());
    let x = signal();
    let at = |v: f64| {
        let mut vals = defaults(&spec);
        vals.insert(knob.id.clone(), v);
        render(&map, &vals, &x)
    };
    let rms = |y: &[f32], from: f32, to: f32| {
        let part = &y[(from * SR) as usize..(to * SR) as usize];
        (part.iter().map(|v| v * v).sum::<f32>() / part.len() as f32).sqrt()
    };
    let range_db = |y: &[f32]| 20.0 * (rms(y, 1.05, 1.25) / rms(y, 1.4, 1.5)).log10();
    let base = at(knob.default);
    assert!(residual_db(&at(knob.min), &base) < -60.0, "turning COMPRESSION below its default changes the capture");
    let (before, after) = (range_db(&base), range_db(&at(knob.max)));
    assert!(after < before - 6.0, "COMPRESSION up leaves {after:.1} dB between loud and quiet playing (default {before:.1} dB)");
}
