use std::path::PathBuf;

use rig_models_sys::{LoadOptions, Model};

fn root() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn signal(n: usize, sr: usize) -> Vec<f32> {
    let mut s: u32 = 0x12345678;
    let mut lp = 0.0f64;
    let mut env = 0.0f64;
    let period = sr / 4;
    (0..n)
        .map(|i| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            let w = s as f64 / 4294967296.0 * 2.0 - 1.0;
            if i % period == 0 {
                env = 0.6;
            }
            env *= 0.99985;
            lp += 0.05 * (w - lp);
            (env * lp * 4.0) as f32
        })
        .collect()
}

#[derive(serde::Deserialize)]
struct Manifest {
    frames: usize,
    block: usize,
    cases: Vec<Case>,
}

#[derive(serde::Deserialize)]
struct Case {
    name: String,
    file: String,
    sr: usize,
}

#[test]
fn native_output_matches_wasm_engine() {
    let dir = root().join("tests/reference");
    let manifest: Manifest = serde_json::from_str(&std::fs::read_to_string(dir.join("manifest.json")).unwrap()).unwrap();
    assert!(manifest.cases.len() >= 4);
    for case in &manifest.cases {
        let text = std::fs::read_to_string(root().join("../../third_party/rig-engine").join(&case.file)).unwrap();
        let bytes = std::fs::read(dir.join(format!("{}.f32", case.name))).unwrap();
        let reference: Vec<f32> = bytes.chunks_exact(4).map(|b| f32::from_le_bytes(b.try_into().unwrap())).collect();
        assert_eq!(reference.len(), manifest.frames);
        for block in [manifest.block, 64, 32] {
            let mut model = Model::load(&text, case.sr as f32, block, &LoadOptions::default()).unwrap();
            let mut y = signal(manifest.frames, case.sr);
            for chunk in y.chunks_mut(block) {
                model.process(chunk);
            }
            let mut worst = 0.0f32;
            let mut level = 0.0f64;
            for (a, b) in y.iter().zip(&reference) {
                worst = worst.max((a - b).abs());
                level += (*b as f64).powi(2);
            }
            let rms = (level / reference.len() as f64).sqrt();
            println!("{} block {block}: max |diff| {worst:.2e}, rms {rms:.3}, {}", case.name, model.info().architecture);
            assert!(rms > 1e-3, "{}: silent reference", case.name);
            assert!(worst < 2e-4, "{} block {block}: max |diff| {worst}", case.name);
        }
    }
}

#[test]
fn processing_does_not_allocate() {
    let engine = root().join("../../third_party/rig-engine/third_party");
    let read = |p: &str| std::fs::read_to_string(engine.join(p)).unwrap();
    let wavenet = read("NeuralAmpModelerCore/example_models/wavenet.nam");
    let cases = [
        (wavenet.clone(), 48000.0),
        (wavenet, 44100.0),
        (read("NeuralAmpModelerCore/example_models/A2.nam"), 48000.0),
        (read("NeuralAmpModelerCore/example_models/lstm.nam"), 96000.0),
        (read("RTNeural/models/lstm.json"), 48000.0),
        (read("RTNeural/models/gru.json"), 48000.0),
    ];
    for (text, sr) in &cases {
        let sr = *sr;
        let mut model = Model::load(text, sr, 64, &LoadOptions::default()).unwrap();
        let mut buf = signal(64 * 50, 48000);
        let before = rig_models_sys::rt_check::violations();
        rig_models_sys::rt_check::enter();
        for chunk in buf.chunks_mut(64) {
            model.process(chunk);
            model.set_param(0, 0.3);
        }
        model.reset_post();
        rig_models_sys::rt_check::leave();
        assert_eq!(rig_models_sys::rt_check::violations(), before, "C++ heap use during process at {sr} Hz: {}", rig_models_sys::rt_check::last());
    }
}

#[test]
fn rejects_garbage_without_panicking() {
    assert!(Model::load("{", 48000.0, 64, &LoadOptions::default()).is_err());
    assert!(Model::load("{\"x\":1}", 48000.0, 64, &LoadOptions::default()).is_err());
    assert_eq!(rig_models_sys::detect("[]"), rig_models_sys::Format::None);
}
