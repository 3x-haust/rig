//! Every photo control of the circuit-path pedals changes the sound, with the signal and measure of
//! `rig audit` (fixture from `scripts/audit.sh` +
//! `scripts/audit-fixture.mjs`; captures and amps need their model files and are covered by `rig audit`).

use rig_dsp::cases::fixtures_dir;
use rig_dsp::{Block, Buffers, PedalMap, PedalSpec, Values};
use serde::Deserialize;

const SR: f32 = 48000.0;
const BLOCK: usize = 128;
const DEAD_DB: f64 = -40.0;

#[derive(Deserialize)]
struct Fixture {
    pedals: Vec<Item>,
}

#[derive(Deserialize)]
struct Item {
    id: String,
    spec: PedalSpec,
    base: Vec<f64>,
    controls: Vec<Ctl>,
}

#[derive(Deserialize)]
struct Ctl {
    id: String,
    values: Vec<f64>,
    with: Option<(String, f64)>,
    #[serde(default)]
    pre: std::collections::HashMap<String, f64>,
}

fn pluck(n: usize) -> Vec<f32> {
    let notes: [&[f32]; 6] = [&[82.41], &[110.0], &[82.41, 123.47, 164.81], &[146.83], &[110.0, 164.81, 220.0, 277.18], &[196.0]];
    let mut y = vec![0.0f32; n];
    let mut s: u32 = 0x2545_f491;
    let step = (SR * 0.6) as usize;
    for (k, t0) in (0..n).step_by(step).enumerate() {
        for &f in notes[k % notes.len()] {
            let period = (SR / f).round() as usize;
            let mut buf: Vec<f32> = (0..period)
                .map(|_| {
                    s ^= s << 13;
                    s ^= s >> 17;
                    s ^= s << 5;
                    s as f32 / u32::MAX as f32 * 2.0 - 1.0
                })
                .collect();
            let mut idx = 0;
            for v in y.iter_mut().take(n.min(t0 + 3 * SR as usize)).skip(t0) {
                let next = (idx + 1) % period;
                let out = buf[idx];
                buf[idx] = 0.996 * 0.5 * (buf[idx] + buf[next]);
                *v += 0.3 * out;
                idx = next;
            }
        }
    }
    let peak = y.iter().fold(0.0f32, |m, v| m.max(v.abs())).max(1e-9);
    y.iter().map(|v| v * 0.5 / peak).collect()
}

fn signal() -> Vec<f32> {
    let n = (0.75 * SR) as usize;
    let (f0, f1) = (40.0f64, 12000.0f64);
    let k = (f1 / f0).ln();
    let dur = n as f64 / SR as f64;
    let sweep = (0..n).map(|i| {
        let t = i as f64 / SR as f64;
        let ph = 2.0 * std::f64::consts::PI * f0 * dur / k * ((t / dur * k).exp() - 1.0);
        (0.25 * ph.sin() * ((i.min(n - i)) as f64 / 480.0).min(1.0)) as f32
    });
    let tail = pluck((1.25 * SR) as usize).into_iter().enumerate().map(|(i, v)| v * 0.12 * (-(i as f32) / (0.35 * SR)).exp());
    pluck((2.0 * SR) as usize).into_iter().chain(sweep).chain(tail).collect()
}

fn render(map: &PedalMap, block: &mut dyn Block, values: &Values, x: &[f32]) -> (Vec<f32>, Vec<f32>) {
    for (i, v) in map.params(values).into_iter().enumerate() {
        block.set_param(i, v);
    }
    block.reset();
    let (mut ol, mut or) = (Vec::with_capacity(x.len()), Vec::with_capacity(x.len()));
    let (mut l, mut r) = (vec![0.0f32; BLOCK], vec![0.0f32; BLOCK]);
    for chunk in x.chunks(BLOCK) {
        let n = chunk.len();
        l[..n].copy_from_slice(chunk);
        r[..n].copy_from_slice(chunk);
        let mut io = Buffers { l: &mut l[..n], r: &mut r[..n], stereo: false };
        if !block.process(&mut io) {
            r[..n].copy_from_slice(&l[..n]);
        }
        ol.extend_from_slice(&l[..n]);
        or.extend_from_slice(&r[..n]);
    }
    (ol, or)
}

/// Largest residual over the notes, the sweep and the quiet dying note, each relative to its louder
/// render (the measure `rig audit` uses); parts below −70 dBFS are skipped.
fn diff_db(a: &(Vec<f32>, Vec<f32>), b: &(Vec<f32>, Vec<f32>)) -> f64 {
    let n = a.0.len().min(b.0.len());
    let cuts = [0, (2.0 * SR) as usize, (2.75 * SR) as usize, n];
    let mut best = -200.0f64;
    for w in cuts.windows(2) {
        let (s, e) = (w[0], w[1].min(n));
        let pa = a.0[s..e].iter().chain(&a.1[s..e]);
        let pb = b.0[s..e].iter().chain(&b.1[s..e]);
        let d: f64 = pa.clone().zip(pb.clone()).map(|(x, y)| ((*x - *y) as f64).powi(2)).sum();
        let m = pa.map(|v| (*v as f64).powi(2)).sum::<f64>().max(pb.map(|v| (*v as f64).powi(2)).sum::<f64>());
        if m / (2 * (e - s)) as f64 >= 1e-7 {
            best = best.max(10.0 * (d / m).max(1e-20).log10());
        }
    }
    best
}

fn check(item: &Item, x: &[f32]) -> Vec<String> {
    let map = PedalMap::new(item.spec.clone());
    let mut block = map.build();
    block.prepare(SR, BLOCK);
    let base: Values = item.spec.params.iter().zip(&item.base).map(|(d, v)| (d.id.clone(), *v)).collect();
    let mut bad = Vec::new();
    for c in &item.controls {
        let mut vals = base.clone();
        vals.extend(c.pre.iter().map(|(k, v)| (k.clone(), *v)));
        if let Some((o, v)) = &c.with {
            vals.insert(o.clone(), *v);
        }
        let outs: Vec<(Vec<f32>, Vec<f32>)> = c
            .values
            .iter()
            .map(|v| {
                vals.insert(c.id.clone(), *v);
                render(&map, block.as_mut(), &vals, x)
            })
            .collect();
        if let Some(o) = outs.iter().flat_map(|(l, r)| l.iter().chain(r)).find(|v| !v.is_finite()) {
            bad.push(format!("{} {}: non-finite output {o}", item.id, c.id));
            continue;
        }
        let mut best = -200.0f64;
        for i in 0..outs.len() {
            for j in i + 1..outs.len() {
                best = best.max(diff_db(&outs[i], &outs[j]));
            }
        }
        if best < DEAD_DB {
            bad.push(format!("{} {}: {best:.1} dB between its positions", item.id, c.id));
        }
    }
    bad
}

#[test]
fn every_photo_control_changes_the_sound() {
    let fx: Fixture = serde_json::from_slice(&std::fs::read(fixtures_dir().join("controls.json")).unwrap()).unwrap();
    let x = signal();
    let threads = std::thread::available_parallelism().map_or(4, |n| n.get());
    let next = std::sync::atomic::AtomicUsize::new(0);
    let bad: Vec<String> = std::thread::scope(|s| {
        let hs: Vec<_> = (0..threads)
            .map(|_| {
                s.spawn(|| {
                    let mut bad = Vec::new();
                    loop {
                        let i = next.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
                        let Some(item) = fx.pedals.get(i) else { break };
                        bad.extend(check(item, &x));
                    }
                    bad
                })
            })
            .collect();
        hs.into_iter().flat_map(|h| h.join().unwrap()).collect()
    });
    let n: usize = fx.pedals.iter().map(|p| p.controls.len()).sum();
    assert!(n > 1000, "only {n} controls in the fixture");
    assert!(bad.is_empty(), "{} of {n} controls do nothing:\n{}", bad.len(), bad.join("\n"));
}
