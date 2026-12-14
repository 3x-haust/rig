// Measure every scene with an identical, repeatable dry performance and the app's native DSP.
#[allow(dead_code)]
#[path = "../src/app_chain.rs"]
mod app_chain;
use rig_audio::offline::{plucked_di, render, RenderOptions};
use serde_json::{json, Value};

fn main() -> Result<(), String> {
    let args: Vec<_> = std::env::args().collect();
    let rows: Vec<Value> =
        serde_json::from_slice(&std::fs::read(&args[1]).map_err(|e| e.to_string())?)
            .map_err(|e| e.to_string())?;
    let trial: usize = args[2].parse().unwrap();
    let sr = 48000.;
    let bass = rows.first().is_some_and(|r| r["instrument"] == "bass");
    let mut dry = plucked_di(192000, sr, bass);
    // Vary voicing, attack spacing, picking intensity and register across trials.
    if trial > 0 {
        let speed = 2f32.powf(((trial * 7 % 17) as f32 - 5.) / 12.);
        let second = if bass {
            1.0
        } else {
            2f32.powf([0., 4., 7., 12.][trial % 4] / 12.)
        };
        let src = plucked_di((dry.len() as f32 * speed * second) as usize + 1, sr, bass);
        for (i, x) in dry.iter_mut().enumerate() {
            let t = i as f32 * speed;
            *x = src[t as usize] + 0.55 * src[(t * second) as usize];
        }
        let peak = dry.iter().fold(0f32, |v, x| v.max(x.abs()));
        let gain = (0.18 + (trial * 11 % 23) as f32 * 0.03) / peak;
        for x in &mut dry {
            *x *= gain;
        }
    }
    let db = |v: f32| 20. * v.max(1e-8).log10();
    let mut out = Vec::new();
    for row in rows {
        let pedals = app_chain::Pedals::default();
        let mut spec = pedals.chain(row["spec"].clone())?;
        spec.master_db = 0.;
        let ms = if bass {
            0.
        } else {
            let delay = spec
                .post
                .iter()
                .find(|b| b.id.ends_with("boss-dd8"))
                .ok_or("missing delay")?;
            delay.params[delay.params.len() - rig_audio::rig_dsp::fam::delay::INFO.params.len()]
        };
        if let Some(expected) = row["ms"].as_f64() {
            if (ms as f64 - expected).abs() > 0.1 {
                return Err(format!("DD-8 {} expected {}", ms, expected));
            }
        }
        let opts = RenderOptions {
            sample_rate: sr,
            block: 128,
            tail_seconds: 2.,
            limit: false,
        };
        let y = render(&spec, &dry, opts, pedals.factory())?;
        if y.left.iter().chain(&y.right).any(|v| !v.is_finite()) {
            return Err("nonfinite output".into());
        }
        let peak = y
            .left
            .iter()
            .chain(&y.right)
            .fold(0f32, |v, x| v.max(x.abs()));
        let rms = |range: std::ops::Range<usize>| {
            let n = range.len();
            db((y.left[range.clone()]
                .iter()
                .chain(&y.right[range])
                .map(|v| v * v)
                .sum::<f32>()
                / (2 * n) as f32)
                .sqrt())
        };
        let level = rms(0..dry.len());
        if level < -80. {
            return Err("silent output".into());
        }
        out.push(json!({"name":row["name"],"scene":row["scene"],"ms":ms,"rms":level,"peak":db(peak),"tail":rms(dry.len()+48000..y.left.len())}));
    }
    println!("{}", serde_json::to_string(&out).unwrap());
    Ok(())
}
