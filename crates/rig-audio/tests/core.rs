use std::sync::Arc;

use rig_audio::blocks::{default_factory, DspFactory};
use rig_audio::offline::{render, RenderOptions};
use rig_audio::spec::{BlockKind, BlockSpec, ChainSpec, IrSamples};
use rig_audio::{Block, Buffers, Rack};

#[global_allocator]
static ALLOC: assert_no_alloc::AllocDisabler = assert_no_alloc::AllocDisabler;

fn noise(n: usize, seed: u32) -> Vec<f32> {
    let mut s = seed.max(1);
    (0..n)
        .map(|_| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            s as f32 / u32::MAX as f32 * 2.0 - 1.0
        })
        .collect()
}

fn ir_block(id: &str, channels: Vec<Vec<f32>>, params: Vec<f32>) -> BlockSpec {
    BlockSpec {
        id: id.into(),
        kind: BlockKind::Ir { path: None, samples: Some(IrSamples { sample_rate: 48000.0, channels }), normalize: false },
        params,
        enabled: true,
        trails: None,
    }
}

fn dsp(id: &str, family: &str, params: Vec<f32>) -> BlockSpec {
    BlockSpec { id: id.into(), kind: BlockKind::Dsp { family: family.into() }, params, enabled: true, trails: None }
}

fn model_path(rel: &str) -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../third_party/rig-engine/third_party").join(rel)
}

fn direct(x: &[f32], h: &[f32]) -> Vec<f64> {
    (0..x.len()).map(|n| (0..h.len().min(n + 1)).map(|k| h[k] as f64 * x[n - k] as f64).sum()).collect()
}

#[test]
fn convolution_matches_direct_form() {
    let h: Vec<f32> = noise(6000, 7).iter().enumerate().map(|(i, v)| v * (-(i as f32) / 900.0).exp()).collect();
    let x: Vec<f32> = noise(20000, 3).iter().map(|v| v * 0.002).collect();
    let reference = direct(&x, &h);
    let peak = reference.iter().fold(0.0f64, |m, v| m.max(v.abs()));
    for block in [32, 37, 64, 128, 512] {
        let spec = ChainSpec { cab: Some(ir_block("cab", vec![h.clone()], vec![])), ..Default::default() };
        let out = render(&spec, &x, RenderOptions { block, ..Default::default() }, default_factory()).unwrap();
        let err = out.left.iter().zip(&reference).fold(0.0f64, |m, (a, b)| m.max((*a as f64 - b).abs()));
        assert!(err / peak < 1e-5, "block {block}: relative error {}", err / peak);
    }
}

#[test]
fn convolution_adds_no_latency() {
    for block in [16, 32, 64, 256] {
        let mut impulse = vec![0.0f32; 4096];
        impulse[0] = 1.0;
        let unit = ChainSpec { cab: Some(ir_block("cab", vec![vec![1.0]], vec![])), ..Default::default() };
        let out = render(&unit, &impulse, RenderOptions { block, ..Default::default() }, default_factory()).unwrap();
        assert!((out.left[0] - 1.0).abs() < 1e-6, "block {block}: first sample {}", out.left[0]);
        assert!(out.left[1..].iter().all(|v| v.abs() < 1e-6));

        let mut long_ir: Vec<f32> = noise(30000, 11).iter().map(|v| v * 0.5).collect();
        long_ir[0] = 1.0;
        let spec = ChainSpec { cab: Some(ir_block("cab", vec![long_ir.clone()], vec![])), ..Default::default() };
        let out = render(&spec, &impulse, RenderOptions { block, ..Default::default() }, default_factory()).unwrap();
        let err = out.left.iter().zip(&long_ir).fold(0.0f32, |m, (a, b)| m.max((a - b).abs()));
        assert!(err < 1e-4, "block {block}: impulse response differs by {err}");
    }
}

#[test]
fn stereo_ir_turns_the_chain_stereo() {
    let mut l = vec![0.0f32; 64];
    let mut r = vec![0.0f32; 64];
    l[0] = 1.0;
    r[5] = 0.5;
    let spec = ChainSpec { post: vec![ir_block("verb", vec![l, r], vec![])], ..Default::default() };
    let mut x = vec![0.0f32; 256];
    x[10] = 1.0;
    let out = render(&spec, &x, RenderOptions::default(), default_factory()).unwrap();
    assert!((out.left[10] - 1.0).abs() < 1e-6);
    assert!((out.right[15] - 0.5).abs() < 1e-6);
    assert!(out.right[10].abs() < 1e-6);
}

#[test]
fn ir_resampled_to_device_rate() {
    let mut h = vec![0.0f32; 2000];
    h[0] = 1.0;
    let spec = ChainSpec {
        cab: Some(BlockSpec {
            id: "cab".into(),
            kind: BlockKind::Ir { path: None, samples: Some(IrSamples { sample_rate: 44100.0, channels: vec![h] }), normalize: false },
            params: vec![],
            enabled: true,
            trails: None,
        }),
        ..Default::default()
    };
    let sr = 48000.0;
    let x: Vec<f32> = (0..9600).map(|i| (2.0 * std::f32::consts::PI * 440.0 * i as f32 / sr).sin() * 0.5).collect();
    let out = render(&spec, &x, RenderOptions { sample_rate: sr, ..Default::default() }, default_factory()).unwrap();
    let report = &out.report.blocks[0];
    assert_eq!(report.ir.as_ref().unwrap().source_rate, 44100.0);
    let err = out.left[1000..].iter().zip(&x[1000..]).fold(0.0f32, |m, (a, b)| m.max((a - b).abs()));
    assert!(err < 0.5 * 0.01, "resampled unit IR changes a 440 Hz tone by {err}");
}

#[test]
fn resampler_is_accurate_and_aligned() {
    let (from, to) = (44100.0, 48000.0);
    let f = 1000.0;
    let x: Vec<f32> = (0..44100).map(|i| (2.0 * std::f64::consts::PI * f * i as f64 / from).sin() as f32).collect();
    let y = rig_audio::resample::resample(&x, from, to);
    assert_eq!(y.len(), 48000);
    let err = y[2000..46000]
        .iter()
        .enumerate()
        .map(|(i, v)| (v - (2.0 * std::f64::consts::PI * f * (i + 2000) as f64 / to).sin() as f32).abs())
        .fold(0.0f32, f32::max);
    assert!(err < 1e-3, "sine error {err}");
    let down = rig_audio::resample::resample(&y, to, from);
    let err = down[2000..42000].iter().zip(&x[2000..42000]).fold(0.0f32, |m, (a, b)| m.max((a - b).abs()));
    assert!(err < 2e-3, "round trip error {err}");
    let mut imp = vec![0.0f32; 100];
    imp[0] = 1.0;
    let r = rig_audio::resample::resample(&imp, 48000.0, 96000.0);
    let peak = r.iter().enumerate().fold((0, 0.0f32), |m, (i, v)| if v.abs() > m.1 { (i, v.abs()) } else { m });
    assert_eq!(peak.0, 0, "impulse moved to {}", peak.0);
}

#[test]
fn nam_model_runs_in_the_chain_like_the_standalone_engine() {
    let path = model_path("NeuralAmpModelerCore/example_models/wavenet.nam");
    let json = std::fs::read_to_string(&path).unwrap();
    let x: Vec<f32> = noise(9600, 5).iter().map(|v| v * 0.3).collect();
    let spec = ChainSpec {
        amp: Some(BlockSpec {
            id: "amp".into(),
            kind: BlockKind::Model { json: None, path: Some(path), slim: None, normalize: true },
            params: vec![],
            enabled: true,
            trails: None,
        }),
        ..Default::default()
    };
    let out = render(&spec, &x, RenderOptions::default(), default_factory()).unwrap();
    let mut m = rig_models_sys::Model::load(&json, 48000.0, 64, &Default::default()).unwrap();
    let mut y = x.clone();
    m.process(&mut y);
    let err = out.left.iter().zip(&y).fold(0.0f32, |a, (p, q)| a.max((p - q).abs()));
    assert!(err < 1e-6, "chain output differs from the model by {err}");
    assert_eq!(out.left, out.right);
}

struct Echo {
    buf: Vec<f32>,
    pos: usize,
}

impl Block for Echo {
    fn prepare(&mut self, sample_rate: f32, _max_frames: usize) {
        self.buf = vec![0.0; (sample_rate * 0.1) as usize];
    }
    fn set_param(&mut self, _index: usize, _value: f32) {}
    fn process(&mut self, io: &mut Buffers) -> bool {
        for x in io.l.iter_mut() {
            let d = self.buf[self.pos];
            self.buf[self.pos] = *x + d * 0.5;
            self.pos = (self.pos + 1) % self.buf.len();
            *x += d;
        }
        io.r.copy_from_slice(io.l);
        false
    }
    fn reset(&mut self) {
        self.buf.fill(0.0);
    }
    fn tail(&self) -> usize {
        self.buf.len() * 12
    }
}

fn test_factory() -> DspFactory {
    Arc::new(|f: &str| -> Option<Box<dyn Block>> {
        match f {
            "echo" => Some(Box::new(Echo { buf: vec![], pos: 0 })),
            other => rig_audio::blocks::builtin(other),
        }
    })
}

fn run(rack: &mut Rack, graph: &mut rig_audio::Graph, x: &[f32]) -> Vec<f32> {
    let mut l = vec![0.0; x.len()];
    let mut r = vec![0.0; x.len()];
    let _fp = rig_audio::rt::DenormalScope::new();
    for ((xi, li), ri) in x.chunks(64).zip(l.chunks_mut(64)).zip(r.chunks_mut(64)) {
        rig_audio::rt::no_alloc(|| graph.process(xi, li, ri));
    }
    let _ = rack;
    l
}

#[test]
fn bypass_crossfades_without_clicks() {
    let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
    let spec = ChainSpec { pre: vec![dsp("gain", "gain", vec![-20.0])], ..Default::default() };
    rack.set_chain(&spec).unwrap();
    let sr = 48000.0;
    let x: Vec<f32> = (0..4800).map(|i| (2.0 * std::f32::consts::PI * 100.0 * i as f32 / sr).sin() * 0.8).collect();
    let a = run(&mut rack, &mut graph, &x);
    rack.set_enabled("gain", false).unwrap();
    let b = run(&mut rack, &mut graph, &x);
    let max_step = |v: &[f32]| v.windows(2).fold(0.0f32, |m, w| m.max((w[1] - w[0]).abs()));
    let smooth = 2.0 * std::f32::consts::PI * 100.0 / sr * 0.8 * 1.05;
    assert!(max_step(&b) < smooth, "bypass step {} > {smooth}", max_step(&b));
    assert!((a[4000].abs() - x[4000].abs() * 0.1).abs() < 1e-3);
    assert!((b[4000] - x[4000]).abs() < 1e-5, "bypassed output should be dry");
}

#[test]
fn bypassed_delay_rings_out_with_trails_only() {
    for trails in [true, false] {
        let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
        let mut echo = dsp("echo", "echo", vec![]);
        echo.trails = Some(trails);
        rack.set_chain(&ChainSpec { post: vec![echo], ..Default::default() }).unwrap();
        let mut x = vec![0.0f32; 4800];
        x[0] = 1.0;
        run(&mut rack, &mut graph, &x);
        rack.set_enabled("echo", false).unwrap();
        let after = run(&mut rack, &mut graph, &vec![0.0; 48000]);
        let energy: f32 = after[1000..].iter().map(|v| v * v).sum();
        if trails {
            assert!(energy > 0.01, "trails should keep ringing, energy {energy}");
        } else {
            assert!(energy < 1e-9, "no trails should silence, energy {energy}");
        }
    }
}

#[test]
fn unchanged_blocks_are_reused_and_new_ones_swapped_in() {
    let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
    let path = model_path("NeuralAmpModelerCore/example_models/lstm.nam");
    let amp = BlockSpec {
        id: "amp".into(),
        kind: BlockKind::Model { json: None, path: Some(path), slim: None, normalize: true },
        params: vec![],
        enabled: true,
        trails: None,
    };
    let mut spec = ChainSpec { amp: Some(amp), ..Default::default() };
    let r1 = rack.set_chain(&spec).unwrap();
    assert!(!r1.blocks[0].reused);
    let x = noise(4800, 9).iter().map(|v| v * 0.2).collect::<Vec<_>>();
    run(&mut rack, &mut graph, &x);
    spec.pre.push(dsp("boost", "gain", vec![6.0]));
    spec.master_db = -3.0;
    let r2 = rack.set_chain(&spec).unwrap();
    assert_eq!(r2.blocks.len(), 2);
    assert!(r2.blocks[1].reused && !r2.blocks[0].reused);
    let y = run(&mut rack, &mut graph, &x);
    assert!(y.iter().all(|v| v.is_finite()));
    let snap = rack.meters();
    assert_eq!(snap.blocks.iter().map(|b| b.id.as_str()).collect::<Vec<_>>(), ["boost", "amp"]);
    let bad = rack.set_chain(&ChainSpec { pre: vec![dsp("x", "no-such-family", vec![])], ..Default::default() }).unwrap();
    assert!(!bad.blocks.last().unwrap().ok);
}

#[test]
fn no_heap_use_on_the_audio_thread() {
    let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
    let mut ir = noise(9000, 2);
    ir[0] = 1.0;
    let spec = ChainSpec {
        keys: None,
        input_gain_db: 3.0,
        pre: vec![dsp("boost", "gain", vec![3.0]), dsp("echo", "echo", vec![])],
        amp: Some(BlockSpec {
            id: "amp".into(),
            kind: BlockKind::Model { json: None, path: Some(model_path("NeuralAmpModelerCore/example_models/wavenet.nam")), slim: None, normalize: true },
            params: vec![],
            enabled: true,
            trails: None,
        }),
        cab: Some(ir_block("cab", vec![ir], vec![80.0, 8000.0, -3.0, 1.0])),
        post: vec![BlockSpec {
            id: "rnn".into(),
            kind: BlockKind::Model { json: None, path: Some(model_path("RTNeural/models/gru.json")), slim: None, normalize: true },
            params: vec![],
            enabled: true,
            trails: None,
        }],
        master_db: -6.0,
    };
    rack.set_chain(&spec).unwrap();
    let x: Vec<f32> = noise(48000, 4).iter().map(|v| v * 0.3).collect();
    let before = rig_models_sys::rt_check::violations();
    rig_models_sys::rt_check::enter();
    run(&mut rack, &mut graph, &x[..4800]);
    rack.set_param("cab", 0, 200.0).unwrap();
    rack.set_enabled("echo", false).unwrap();
    run(&mut rack, &mut graph, &x[4800..9600]);
    let mut spec2 = spec.clone();
    spec2.pre.remove(0);
    spec2.post.clear();
    rack.set_chain(&spec2).unwrap();
    run(&mut rack, &mut graph, &x[9600..]);
    rig_models_sys::rt_check::leave();
    assert_eq!(rig_models_sys::rt_check::violations(), before, "C++ heap use: {}", rig_models_sys::rt_check::last());
}

#[test]
fn non_finite_and_denormal_input_stays_finite() {
    let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
    let spec = ChainSpec {
        pre: vec![dsp("echo", "echo", vec![])],
        amp: Some(BlockSpec {
            id: "amp".into(),
            kind: BlockKind::Model { json: None, path: Some(model_path("NeuralAmpModelerCore/example_models/lstm.nam")), slim: None, normalize: true },
            params: vec![],
            enabled: true,
            trails: None,
        }),
        cab: Some(ir_block("cab", vec![noise(2000, 8)], vec![])),
        ..Default::default()
    };
    rack.set_chain(&spec).unwrap();
    let mut x = vec![1e-40f32; 48000];
    x[100] = f32::NAN;
    x[200] = f32::INFINITY;
    x[300] = -f32::INFINITY;
    x[400] = 1e30;
    let y = run(&mut rack, &mut graph, &x);
    assert!(y.iter().all(|v| v.is_finite() && v.abs() <= 1.0));
    let tiny = std::hint::black_box(1e-30f32);
    let _fp = rig_audio::rt::DenormalScope::new();
    assert_eq!(std::hint::black_box(tiny) * std::hint::black_box(1e-10f32), 0.0, "flush-to-zero not active");
}

#[test]
fn loopback_probe_finds_the_round_trip() {
    for delay in [37usize, 300, 4100] {
        let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
        let mut line = vec![0.0f32; 1 << 16];
        let mut pos = 0usize;
        rack.start_probe(0.3).unwrap();
        let mut input = vec![0.0f32; 64];
        let (mut l, mut r) = (vec![0.0f32; 64], vec![0.0f32; 64]);
        let found = loop {
            let mask = line.len() - 1;
            for (i, v) in input.iter_mut().enumerate() {
                *v = line[(pos + i).wrapping_sub(delay) & mask] * 0.5 + 0.001 * ((i * 7919 % 13) as f32 - 6.0);
            }
            graph.process(&input, &mut l, &mut r);
            for (i, v) in l.iter().enumerate() {
                line[(pos + i) & mask] = *v;
            }
            pos += 64;
            if let Some(p) = rack.take_probe() {
                break p.analyze().unwrap();
            }
            assert!(pos < 48000 * 5, "probe never finished");
        };
        assert_eq!(found, delay);
    }
}

fn tone(hz: f64, sr: f64, n: usize, harmonics: usize) -> Vec<f32> {
    (0..n)
        .map(|i| {
            let t = i as f64 / sr;
            let v: f64 = (1..=harmonics).map(|k| (2.0 * std::f64::consts::PI * hz * k as f64 * t).sin() / k as f64).sum();
            (0.3 * v * (-t * 1.5).exp()) as f32
        })
        .collect()
}

#[test]
fn tuner_is_within_one_cent() {
    use rig_audio::tuner::{TunerReading, Yin};
    for sr in [44100.0f32, 48000.0, 96000.0] {
        let mut yin = Yin::new(sr);
        let n = yin.frame_len() + 2000;
        let mut worst = 0.0f32;
        for midi in [23, 28, 33, 38, 40, 45, 50, 55, 59, 64, 69, 76, 83, 88] {
            for detune in [-23.0f64, 0.0, 17.0] {
                let hz = 440.0 * 2f64.powf((midi as f64 - 69.0 + detune / 100.0) / 12.0);
                for harmonics in [1, 6] {
                    let x = tone(hz, sr as f64, n, harmonics);
                    let (found, clarity) = yin.detect(&x).unwrap_or_else(|| panic!("no pitch for {hz:.2} Hz at {sr}"));
                    let r = TunerReading::from_hz(found, 440.0, clarity);
                    let cents = 1200.0 * (found as f64 / hz).log2();
                    worst = worst.max(cents.abs() as f32);
                    assert!(cents.abs() < 1.0, "{hz:.2} Hz ({harmonics} harmonics, {sr} Hz): {cents:.2} cents off");
                    assert_eq!(r.midi, midi, "{hz:.2} Hz read as {r:?}");
                }
            }
        }
        println!("{sr} Hz: worst {worst:.3} cents");
    }
    let mut yin = Yin::new(48000.0);
    assert!(yin.detect(&vec![0.0; yin.frame_len()]).is_none());
    assert!(yin.detect(&noise(yin.frame_len(), 1).iter().map(|v| v * 0.1).collect::<Vec<_>>()).is_none());
}

#[test]
fn a_fresh_chain_starts_at_its_levels() {
    let (mut rack, mut graph) = Rack::new(48000.0, 64, test_factory());
    let spec = ChainSpec { input_gain_db: -6.0, pre: vec![dsp("g", "gain", vec![0.0])], master_db: -60.0, ..Default::default() };
    rack.set_chain(&spec).unwrap();
    let (mut l, mut r) = (vec![0.0; 64], vec![0.0; 64]);
    graph.process(&[0.5; 64], &mut l, &mut r);
    let want = 0.5 * 10f32.powf(-66.0 / 20.0);
    assert!(l.iter().all(|v| (v - want).abs() < want * 0.01), "first block {:?}", &l[..4]);
}

#[test]
fn mic_models_and_a_second_mic_change_the_cabinet() {
    let response = |frequency: f32, params: Vec<f32>| {
        let spec = ChainSpec { cab: Some(ir_block("cab", vec![vec![1.0]], params)), ..Default::default() };
        let wave: Vec<_> = (0..8192).map(|i| 0.1 * (std::f32::consts::TAU * frequency * i as f32 / 48000.).sin()).collect();
        let out = render(&spec, &wave, RenderOptions { block: 64, ..Default::default() }, default_factory()).unwrap();
        out.left[4096..].iter().map(|s| s * s).sum::<f32>().sqrt()
    };
    let sm57 = vec![20., 20000., 0., 1., 0., 2., 0., 0., -60., 3., 0., 2., 0.];
    let old = vec![20., 20000., 0., 1., 0., 2., 0.];
    for hz in [100., 3000., 9000.] {
        assert!((response(hz, sm57.clone()) - response(hz, old.clone())).abs() < 1e-5);
    }
    let mut ribbon = sm57.clone();
    ribbon[7] = 3.;
    assert!(response(9000., ribbon.clone()) < response(9000., sm57.clone()) * 0.6);
    assert!(response(120., ribbon) > response(120., sm57.clone()));
    let mut blend = sm57.clone();
    blend[8] = 0.;
    let mixed = response(9000., blend.clone());
    assert!(mixed < response(9000., sm57.clone()) && mixed > response(9000., { let mut r = sm57.clone(); r[7] = 3.; r }));
    blend[8] = -60.;
    assert!((response(9000., blend) - response(9000., sm57)).abs() < 1e-5);
}

#[test]
fn virtual_mic_colors_the_wet_cabinet_and_preserves_old_presets() {
    let response = |frequency: f32, params: Vec<f32>| {
        let spec = ChainSpec { cab: Some(ir_block("cab", vec![vec![1.0]], params)), ..Default::default() };
        let wave: Vec<_> = (0..8192).map(|i| 0.1 * (std::f32::consts::TAU * frequency * i as f32 / 48000.).sin()).collect();
        let out = render(&spec, &wave, RenderOptions { block: 64, ..Default::default() }, default_factory()).unwrap();
        out.left[4096..].iter().map(|s| s * s).sum::<f32>().sqrt()
    };
    let neutral = vec![20., 20000., 0., 1., 0., 2., 0.];
    let mut edge = neutral.clone(); edge[4] = 100.;
    let mut far = neutral.clone(); far[5] = 30.;
    let mut angle = neutral.clone(); angle[6] = 60.;
    for hz in [70., 6000.] {
        assert_eq!(response(hz, vec![]), response(hz, neutral.clone()));
    }
    let ratio = |hz, p: Vec<f32>| response(hz, p) / response(hz, neutral.clone());
    assert!(ratio(6000., edge.clone()) < 0.65);
    assert!(ratio(70., edge) > 0.95);
    assert!(ratio(70., far.clone()) < ratio(1500., far) * 0.85);
    assert!(ratio(6000., angle.clone()) < 0.75);
    angle[3] = 0.;
    assert!((response(6000., angle) - response(6000., neutral)).abs() < 2e-6);
}
