//! Real-time safety of the audio thread with the app's catalog pedals: processing, knob turns, bypass,
//! chain swaps, tuner, meters and callbacks longer than the prepared buffer must not touch the heap.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use rig_audio::blocks::{builtin, DspFactory};
use rig_audio::rig_dsp::{self, PedalMap, PedalSpec, Values};
use rig_audio::spec::{BlockKind, BlockSpec, ChainSpec};
use rig_audio::{Block, Rack};

#[global_allocator]
static ALLOC: assert_no_alloc::AllocDisabler = assert_no_alloc::AllocDisabler;

type Specs = Arc<Mutex<HashMap<String, PedalSpec>>>;

fn specs() -> Vec<PedalSpec> {
    let text = include_str!("../../rig-dsp/tests/fixtures/cases.json");
    let v: serde_json::Value = serde_json::from_str(text).unwrap();
    let mut out: Vec<PedalSpec> = v["specs"].as_object().unwrap().values().map(|s| serde_json::from_value(s.clone()).unwrap()).collect();
    out.sort_by(|a, b| a.id.cmp(&b.id));
    out
}

fn factory(specs: Specs) -> DspFactory {
    Arc::new(move |family: &str| -> Option<Box<dyn Block>> {
        if let Some(id) = family.strip_prefix("pedal:") {
            let s = specs.lock().unwrap().get(id).cloned()?;
            return Some(Box::new(PedalMap::new(s).build()));
        }
        rig_dsp::create(family).or_else(|| builtin(family))
    })
}

fn knobs(spec: &PedalSpec, seed: u32) -> Values {
    let mut s = seed | 1;
    spec.params
        .iter()
        .map(|d| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            let t = s as f64 / u32::MAX as f64;
            let v = d.min + t * (d.max - d.min);
            (d.id.clone(), if d.step.unwrap_or(0.0) >= 1.0 { v.round() } else { v })
        })
        .collect()
}

fn block(spec: &PedalSpec, values: &Values) -> BlockSpec {
    let params = PedalMap::new(spec.clone()).params(values);
    BlockSpec { id: spec.id.clone(), kind: BlockKind::Dsp { family: format!("pedal:{}", spec.id) }, params, enabled: true, trails: None }
}

fn signal(n: usize, seed: u32) -> Vec<f32> {
    let mut s = seed | 1;
    (0..n)
        .map(|i| {
            s ^= s << 13;
            s ^= s >> 17;
            s ^= s << 5;
            let env = if (i / 4800) % 2 == 0 { 0.3 } else { 0.001 };
            (s as f32 / u32::MAX as f32 * 2.0 - 1.0) * env
        })
        .collect()
}

fn process(graph: &mut rig_audio::Graph, x: &[f32], callback: usize) {
    let mut l = vec![0.0f32; callback];
    let mut r = vec![0.0f32; callback];
    let _fp = rig_audio::rt::DenormalScope::new();
    for chunk in x.chunks(callback) {
        let n = chunk.len();
        rig_audio::rt::no_alloc(|| graph.process(chunk, &mut l[..n], &mut r[..n]));
        assert!(l[..n].iter().chain(&r[..n]).all(|v| v.is_finite()));
    }
}

#[test]
fn catalog_pedals_never_allocate_on_the_audio_thread() {
    let all = specs();
    assert!(all.len() > 50);
    let store: Specs = Arc::new(Mutex::new(all.iter().map(|s| (s.id.clone(), s.clone())).collect()));
    let x = signal(48000, 7);
    for group in all.chunks(12) {
        let (mut rack, mut graph) = Rack::new(48000.0, 64, factory(store.clone()));
        rack.set_tuner(true);
        let spec = ChainSpec { pre: group.iter().map(|s| block(s, &knobs(s, 1))).collect(), master_db: -12.0, ..Default::default() };
        let report = rack.set_chain(&spec).unwrap();
        assert!(report.blocks.iter().all(|b| b.ok), "{:?}", report.errors());
        process(&mut graph, &x[..9600], 64);
        for (k, s) in group.iter().enumerate() {
            let p = PedalMap::new(s.clone()).params(&knobs(s, 99 + k as u32));
            for (i, v) in p.iter().enumerate() {
                rack.set_param(&s.id, i, *v).unwrap();
            }
            process(&mut graph, &x[9600..12800], 64);
        }
        rack.set_enabled(&group[0].id, false).unwrap();
        process(&mut graph, &x[12800..19200], 64);
        let _ = rack.meters();
        process(&mut graph, &x[19200..], 333);
        let mut shorter = spec.clone();
        shorter.pre.truncate(group.len() / 2);
        rack.set_chain(&shorter).unwrap();
        process(&mut graph, &x[..19200], 64);
    }
}
