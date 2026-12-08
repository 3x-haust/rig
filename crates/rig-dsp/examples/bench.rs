//! CPU cost per family and for a 10-pedal board: `cargo run --release --example bench [seconds]`.
//! Prints the realtime factor (processing time / audio time, as % of one core) at 48 kHz.

use rig_dsp::cases::{fixtures_dir, Fixtures};
use rig_dsp::{Block, Buffers, Pedal, PedalSpec, Values};
use std::collections::BTreeMap;
use std::time::Instant;

const SR: f32 = 48000.0;

fn pedal(spec: &PedalSpec, frames: usize) -> Pedal {
    let mut p = Pedal::new(spec.clone());
    p.prepare(SR, frames);
    let v: Values = spec.params.iter().map(|q| (q.id.clone(), q.default)).collect();
    p.set_values(&v);
    p
}

/// Runs the chain over `secs` of input in `frames`-sized callbacks; returns % of one core.
fn load(chain: &mut [Pedal], input: &[f32], frames: usize, secs: f64) -> f64 {
    let mut l = vec![0.0f32; frames];
    let mut r = vec![0.0f32; frames];
    let total = (secs * SR as f64) as usize / frames;
    let mut pos = 0;
    let mut run = |chain: &mut [Pedal], n: usize| {
        for _ in 0..n {
            if pos + frames > input.len() {
                pos = 0;
            }
            l.copy_from_slice(&input[pos..pos + frames]);
            pos += frames;
            let mut stereo = false;
            for p in chain.iter_mut() {
                let mut io = Buffers { l: &mut l, r: &mut r, stereo };
                stereo = p.process(&mut io);
            }
            std::hint::black_box(&l);
        }
    };
    run(chain, total / 10);
    let t = Instant::now();
    run(chain, total);
    t.elapsed().as_secs_f64() / (total * frames) as f64 * SR as f64 * 100.0
}

fn main() {
    let secs: f64 = std::env::args().nth(1).and_then(|a| a.parse().ok()).unwrap_or(20.0);
    let fx: Fixtures = serde_json::from_slice(&std::fs::read(fixtures_dir().join("cases.json")).unwrap()).unwrap();
    let mut seed = 1u64;
    let input: Vec<f32> = (0..SR as usize * 4)
        .map(|i| {
            seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1442695040888963407);
            let n = (seed >> 40) as f32 / (1u64 << 24) as f32 - 0.5;
            let env = (-((i % 24000) as f32) / 6000.0).exp();
            env * (0.3 * (2.0 * std::f32::consts::PI * 110.0 * i as f32 / SR).sin() + 0.1 * n)
        })
        .collect();
    let mut by_family: BTreeMap<&str, Vec<&PedalSpec>> = BTreeMap::new();
    for s in fx.specs.values() {
        by_family.entry(s.family.as_str()).or_default().push(s);
    }
    println!("{:<24} {:>6}  {:>9} {:>9}  (worst pedal of the family, % of one core)", "family", "pedals", "32 frames", "64 frames");
    for (fam, specs) in &by_family {
        let mut worst = [(0.0f64, ""); 2];
        for s in specs {
            for (k, frames) in [32usize, 64].into_iter().enumerate() {
                let c = load(&mut [pedal(s, frames)], &input, frames, secs / 4.0);
                if c > worst[k].0 {
                    worst[k] = (c, &s.id);
                }
            }
        }
        println!("{fam:<24} {:>6}  {:>8.3}% {:>8.3}%  {}", specs.len(), worst[0].0, worst[1].0, worst[1].1);
    }
    let board = ["boss-ns2", "mxr-m102", "dunlop-gcb95", "ibanez-ts808", "ehx-big-muff-box", "boss-ce2w", "mxr-m101", "boss-dd3", "strymon-bluesky", "boss-oc5"];
    let missing: Vec<&&str> = board.iter().filter(|id| !fx.specs.contains_key(**id)).collect();
    let board: Vec<&PedalSpec> = if missing.is_empty() {
        board.iter().map(|id| &fx.specs[*id]).collect()
    } else {
        eprintln!("not in fixtures: {missing:?}; using the costliest pedal of ten families instead");
        by_family.values().take(10).map(|v| v[0]).collect()
    };
    let names: Vec<&str> = board.iter().map(|s| s.id.as_str()).collect();
    println!("\nboard: {}", names.join(" > "));
    for frames in [32usize, 64] {
        let mut chain: Vec<Pedal> = board.iter().map(|s| pedal(s, frames)).collect();
        println!("  {frames} frames: {:.2}% of one core", load(&mut chain, &input, frames, secs));
    }
}
