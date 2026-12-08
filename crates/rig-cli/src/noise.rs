//! `rig noise`: how much noise each chain adds, against how loud a played guitar comes out.

use std::path::Path;

use rig_audio::offline::{read_mono, render, RenderOptions};
use rig_audio::spec::ChainSpec;
use serde::Serialize;

use crate::app_chain::{self, Pedals};

const RATE: u32 = 48000;
const SECONDS: f32 = 6.0;

#[derive(Serialize)]
struct Row {
    name: String,
    silence_db: f32,
    noise90_db: f32,
    noise70_db: f32,
    di_db: f32,
    di_peak_db: f32,
    /// DI level out minus DI level in.
    di_gain_db: f32,
    snr90_db: f32,
    snr70_db: f32,
    amp_gain_db: Option<f64>,
    stages: Vec<(String, f32)>,
}

fn db(p: f64) -> f32 {
    (10.0 * p.max(1e-20).log10()) as f32
}

fn white(n: usize, rms_db: f32, seed: u32) -> Vec<f32> {
    let mut s = seed | 1;
    let k = 10f32.powf(rms_db / 20.0) * 3f32.sqrt();
    (0..n)
        .map(|_| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            (s as f32 / u32::MAX as f32 * 2.0 - 1.0) * k
        })
        .collect()
}

fn power(l: &[f32], r: &[f32], from: usize) -> f64 {
    let n = l.len().saturating_sub(from).max(1);
    l[from..].iter().zip(&r[from..]).map(|(a, b)| 0.5 * (*a as f64 * *a as f64 + *b as f64 * *b as f64)).sum::<f64>() / n as f64
}

fn level(spec: &ChainSpec, x: &[f32], block: usize, pedals: &Pedals, measure_from: usize) -> Result<(f32, f32), String> {
    let out = render(spec, x, RenderOptions { sample_rate: RATE as f32, block, tail_seconds: 0.0, limit: false }, pedals.factory())?;
    let peak = out.left.iter().chain(&out.right).skip(measure_from).fold(0.0f32, |m, v| m.max(v.abs()));
    Ok((db(power(&out.left, &out.right, measure_from)), 20.0 * peak.max(1e-10).log10()))
}

fn truncated(spec: &ChainSpec, stage: usize) -> ChainSpec {
    let mut s = spec.clone();
    if stage < 3 {
        s.post.clear();
    }
    if stage < 2 {
        s.cab = None;
    }
    if stage < 1 {
        s.amp = None;
    }
    s
}

fn di_clip(path: Option<&Path>, gain_db: f32) -> Result<Vec<f32>, String> {
    let g = 10f32.powf(gain_db / 20.0);
    let x = match path {
        Some(p) => {
            let (x, rate) = read_mono(p, None)?;
            if rate != RATE {
                rig_audio::resample::resample(&x, rate as f64, RATE as f64)
            } else {
                x
            }
        }
        None => {
            let n = (SECONDS * RATE as f32) as usize;
            let y = crate::pluck(n, RATE as f32);
            y.iter().map(|v| v * 0.5).collect()
        }
    };
    Ok(x.into_iter().map(|v| v * g).collect())
}

#[allow(clippy::too_many_arguments)]
pub fn run(chains: &Path, di: Option<&Path>, di_gain: f32, di_seconds: Option<f32>, block: usize, stages: bool, only: Option<&str>, json: Option<&Path>) -> Result<(), String> {
    let pedals = Pedals::default();
    let list = app_chain::read(chains, &pedals)?;
    let n = (SECONDS * RATE as f32) as usize;
    let settle = n / 2;
    let silence = vec![0.0f32; n];
    let n90 = white(n, -90.0, 0x1357_9bdf);
    let n70 = white(n, -70.0, 0x2468_ace0);
    let mut di = di_clip(di, di_gain)?;
    if let Some(sec) = di_seconds {
        di.truncate((sec * RATE as f32) as usize);
    }
    let di_rms = db(di.iter().map(|v| (*v as f64).powi(2)).sum::<f64>() / di.len().max(1) as f64);
    let di_peak = 20.0 * di.iter().fold(0.0f32, |m, v| m.max(v.abs())).max(1e-10).log10();
    println!("{RATE} Hz, {block}-frame blocks; DI {di_rms:.1} dBFS RMS, {di_peak:.1} dBFS peak; noise inputs are white, RMS over the last {:.0} s", SECONDS / 2.0);
    println!("{:<20} {:>9} {:>9} {:>9} {:>9} {:>9} {:>8} {:>8} {:>8}", "chain", "silence", "-90 in", "-70 in", "DI rms", "DI peak", "S/N-90", "S/N-70", "amp norm");
    let mut rows = Vec::new();
    for c in list.iter().filter(|c| only.is_none_or(|o| c.name.to_lowercase().contains(&o.to_lowercase()))) {
        let (silence_db, _) = level(&c.spec, &silence, block, &pedals, settle)?;
        let (noise90_db, _) = level(&c.spec, &n90, block, &pedals, settle)?;
        let (noise70_db, _) = level(&c.spec, &n70, block, &pedals, settle)?;
        let (di_db, di_peak_db) = level(&c.spec, &di, block, &pedals, 0)?;
        let report = rig_audio::Rack::new(RATE as f32, block, pedals.factory()).0.set_chain(&c.spec).map_err(|e| e.to_string())?;
        let amp_gain_db = c.spec.amp.as_ref().and_then(|a| report.blocks.iter().find(|b| b.id == a.id)).and_then(|b| b.model.as_ref()).map(|m| m.output_gain_db);
        let mut st = Vec::new();
        if stages {
            for (i, label) in ["pre", "+amp", "+cab", "+post"].iter().enumerate() {
                st.push((label.to_string(), level(&truncated(&c.spec, i), &n90, block, &pedals, settle)?.0));
            }
        }
        let row = Row {
            name: c.name.clone(),
            silence_db,
            noise90_db,
            noise70_db,
            di_db,
            di_peak_db,
            di_gain_db: di_db - di_rms,
            snr90_db: di_db - noise90_db,
            snr70_db: di_db - noise70_db,
            amp_gain_db,
            stages: st,
        };
        println!(
            "{:<20} {:>9.1} {:>9.1} {:>9.1} {:>9.1} {:>9.1} {:>8.1} {:>8.1} {:>8}",
            row.name,
            row.silence_db,
            row.noise90_db,
            row.noise70_db,
            row.di_db,
            row.di_peak_db,
            row.snr90_db,
            row.snr70_db,
            row.amp_gain_db.map_or("-".into(), |g| format!("{g:+.1}"))
        );
        if stages {
            println!("{:<20} {}", "", row.stages.iter().map(|(l, v)| format!("{l} {v:.1}")).collect::<Vec<_>>().join("  "));
        }
        rows.push(row);
    }
    if let Some(p) = json {
        std::fs::write(p, serde_json::to_string_pretty(&rows).unwrap()).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Output noise (dBFS) each factory preset may produce from -70 dBFS white noise at its input, 3 dB
    /// above what it measured with the gates, the single-compressor pedals and the capture trims. -100 means "gated".
    /// DUMBLE LEAD's Two-Rock capture had no trim and played 12 dB below its family's target; with one the
    /// preset is 12 dB louder and its hiss 16 dB louder (S/N from -70 dBFS 42 dB, was 46).
    const MAX_NOISE70: [(&str, f32); 13] = [
        ("TEXAS BLUES", -48.0),
        ("BRIT CRUNCH", -100.0),
        ("MODERN HIGH GAIN", -100.0),
        ("JAZZ CHORUS CLEAN", -44.5),
        ("FUZZ & SPRING", -34.0),
        ("DUMBLE LEAD", -65.5),
        ("RAT & MUFF", -100.0),
        ("ORANGE CRUNCH", -63.0),
        ("FRIEDMAN + DS-1", -100.0),
        ("SWEDE HM-2", -100.0),
        ("DARKGLASS", -40.0),
        ("SVT CLEAN", -50.5),
        ("SANSAMP", -59.0),
    ];

    /// Needs the factory presets resolved with their sounds: `node scripts/factory-chains.mjs`, then
    /// `cargo test --release -p rig-cli -- --ignored factory_presets_noise_floor`.
    #[test]
    #[ignore]
    fn factory_presets_noise_floor() {
        let root = Path::new(env!("CARGO_MANIFEST_DIR")).join("../..");
        let chains = std::env::var("RIG_FACTORY_CHAINS").map_or_else(|_| root.join("target/factory-chains.json"), Into::into);
        let pedals = Pedals::default();
        let list = app_chain::read(&chains, &pedals).expect("run scripts/factory-chains.mjs first");
        let n = (SECONDS * RATE as f32) as usize;
        let hiss = white(n, -70.0, 0x2468_ace0);
        let di = di_clip(None, 0.0).unwrap();
        let mut bad = Vec::new();
        for (name, max) in MAX_NOISE70 {
            let c = list.iter().find(|c| c.name == name).unwrap_or_else(|| panic!("no preset {name}"));
            let (noise, _) = level(&c.spec, &hiss, 128, &pedals, n / 2).unwrap();
            let (play, _) = level(&c.spec, &di, 128, &pedals, 0).unwrap();
            if noise > max {
                bad.push(format!("{name}: hiss {noise:.1} dBFS > {max}"));
            }
            if play < -45.0 {
                bad.push(format!("{name}: playing comes out at only {play:.1} dBFS"));
            }
        }
        assert!(bad.is_empty(), "{}", bad.join("\n"));
    }
}
