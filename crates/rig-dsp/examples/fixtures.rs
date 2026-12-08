use rig_dsp::analysis::{self, measure, Metrics, SIGNALS};
use serde_json::{json, Map, Value};
use std::fs;
use std::path::{Path, PathBuf};

fn fixtures_dir() -> PathBuf {
    Path::new(env!("CARGO_MANIFEST_DIR")).join("tests/fixtures")
}

fn read_f32(p: &Path) -> Vec<f32> {
    let b = fs::read(p).unwrap_or_else(|e| panic!("{}: {e}", p.display()));
    b.chunks_exact(4).map(|c| f32::from_le_bytes([c[0], c[1], c[2], c[3]])).collect()
}

fn write_f32(p: &Path, x: &[f32]) {
    let mut b = Vec::with_capacity(x.len() * 4);
    for v in x {
        b.extend_from_slice(&v.to_le_bytes());
    }
    fs::write(p, b).unwrap();
}

fn di_excerpt(src: &[f32]) -> Vec<f32> {
    let start = src.iter().position(|v| v.abs() > 0.05).unwrap_or(0).saturating_sub(2400);
    let n = (2.5 * analysis::SR) as usize;
    src[start..(start + n).min(src.len())].to_vec()
}

fn signals(cache: &Path) {
    let wav = fs::read(cache.join("download/brit.wav")).expect("download the DI clip to <cache>/download/brit.wav first");
    let (rate, ch) = analysis::read_wav(&wav).unwrap();
    assert_eq!(rate, 48000);
    let di = di_excerpt(&ch[0]);
    fs::write(fixtures_dir().join("di.wav"), analysis::write_wav16(&di, 48000)).unwrap();
    let di = analysis::read_wav(&fs::read(fixtures_dir().join("di.wav")).unwrap()).unwrap().1.remove(0);
    let dir = cache.join("signals");
    fs::create_dir_all(&dir).unwrap();
    for s in SIGNALS {
        let x = analysis::signal(s, &di).unwrap();
        write_f32(&dir.join(format!("{s}.f32")), &x);
        println!("{s}: {} samples", x.len());
    }
}

fn metrics(cache: &Path) {
    let di = analysis::read_wav(&fs::read(fixtures_dir().join("di.wav")).unwrap()).unwrap().1.remove(0);
    let web = cache.join("web");
    let cases: Value = serde_json::from_slice(&fs::read(web.join("cases.json")).unwrap()).unwrap();
    let prev: Map<String, Value> = fs::read(fixtures_dir().join("web.json")).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default();
    let mut out = Map::new();
    let mut kept = Vec::new();
    for c in cases["cases"].as_array().unwrap() {
        let id = c["id"].as_str().unwrap();
        let mut per = Map::new();
        let mut ok = true;
        for s in c["signals"].as_array().unwrap() {
            let s = s.as_str().unwrap();
            let x = analysis::signal(s, &di).unwrap();
            let p = web.join("out").join(id).join(format!("{s}.f32"));
            if !p.exists() {
                // Not re-rendered this time (ONLY=…): keep the reference already in web.json.
                match prev.get(id).and_then(|m| m.get(s)) {
                    Some(m) => {
                        per.insert(s.to_string(), m.clone());
                        continue;
                    }
                    None => {
                        ok = false;
                        break;
                    }
                }
            }
            let y = read_f32(&p);
            let n = x.len();
            assert_eq!(y.len(), 2 * n, "{id}/{s}");
            if y.iter().any(|v| !v.is_finite()) {
                eprintln!("{id}/{s}: web output has NaN/inf, skipped");
                ok = false;
                break;
            }
            let m: Metrics = measure(s, &x, &y[..n], &y[n..]).rounded();
            per.insert(s.to_string(), serde_json::to_value(m).unwrap());
        }
        if ok {
            out.insert(id.to_string(), Value::Object(per));
            kept.push(c.clone());
        }
    }
    let specs = cases["specs"].clone();
    let doc = json!({ "cases": kept, "specs": specs });
    fs::write(fixtures_dir().join("cases.json"), serde_json::to_string(&doc).unwrap()).unwrap();
    fs::write(fixtures_dir().join("web.json"), serde_json::to_string(&Value::Object(out)).unwrap()).unwrap();
    println!("{} cases", kept.len());
}

/// `shapeDecay` from src/audio/ir.ts: how the web shortens a reverb IR for the decay knob.
fn shape_decay(src: &[f32], sr: f64, t: f64) -> Vec<f32> {
    let keep = t.max(0.15);
    let n = ((src.len() as f64 * (keep + 0.1).min(1.0)).round() as usize).max(1);
    let tau = (src.len() as f64 / sr * keep / 3.0).max(0.02);
    (0..n)
        .map(|i| {
            let env = if t >= 0.98 { 1.0 } else { (-(i as f64 / sr) / tau).exp() };
            let fade = if i + 256 > n { (n - i) as f64 / 256.0 } else { 1.0 };
            (src[i] as f64 * env * fade) as f32
        })
        .collect()
}

fn irs(cache: &Path) {
    let dir = cache.join("web/irs");
    let meta: Value = serde_json::from_slice(&fs::read(dir.join("irs.json")).expect("run IRS=1 node crates/rig-dsp/harness/render-web.mjs first")).unwrap();
    let x = analysis::signal("imp_long", &[]).unwrap();
    let mut out = Map::new();
    for (name, m) in meta.as_object().unwrap() {
        let ir = read_f32(&dir.join(format!("{name}.f32")));
        let g = 10f64.powf(m["gainDb"].as_f64().unwrap() / 20.0);
        let mut y = vec![0.0f32; x.len()];
        for (i, v) in ir.iter().enumerate().take(x.len() - analysis::PRE) {
            y[analysis::PRE + i] = (*v as f64 * g * analysis::IMPULSE as f64) as f32;
        }
        let mm = measure("imp_long", &x, &y, &y).rounded();
        let mut table = Vec::new();
        for k in 0..=17 {
            let t = 0.15 + 0.05 * k as f64;
            let sh = shape_decay(&ir, m["sampleRate"].as_f64().unwrap(), t);
            let mut y = vec![0.0f32; x.len()];
            for (i, v) in sh.iter().enumerate().take(x.len() - analysis::PRE) {
                y[analysis::PRE + i] = (*v as f64 * g * analysis::IMPULSE as f64) as f32;
            }
            let s = measure("imp_long", &x, &y, &y);
            let mid = (s.decay[1] + s.decay[2] + s.decay[3]) / 3.0;
            table.push(json!([(t * 100.0).round() / 100.0, (mid * 1000.0).round() / 1000.0, (s.level_db * 100.0).round() / 100.0]));
        }
        out.insert(name.clone(), json!({ "seconds": m["seconds"], "gain_db": m["gainDb"], "decay": mm.decay, "level_db": mm.level_db, "resp": mm.resp, "by_keep": table }));
    }
    fs::write(fixtures_dir().join("irs.json"), serde_json::to_string_pretty(&Value::Object(out)).unwrap()).unwrap();
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let cache = PathBuf::from(args.get(2).cloned().unwrap_or_else(|| format!("{}/Personal/.cache/rig-dsp", std::env::var("HOME").unwrap())));
    match args.get(1).map(|s| s.as_str()) {
        Some("signals") => signals(&cache),
        Some("metrics") => metrics(&cache),
        Some("irs") => irs(&cache),
        _ => eprintln!("usage: fixtures signals|metrics|irs [cache]"),
    }
}
