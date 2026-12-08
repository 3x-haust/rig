use rig_audio::spec::{BlockKind, BlockSpec, ChainSpec};
use rig_audio::{Engine, EngineError};

fn gain(id: &str, db: f32) -> BlockSpec {
    BlockSpec { id: id.into(), kind: BlockKind::Dsp { family: "gain".into() }, params: vec![db], enabled: true, trails: None }
}

#[test]
fn chain_edits_work_while_stopped() {
    let engine = Engine::new();
    let spec = ChainSpec { pre: vec![gain("a", 3.0), gain("b", -3.0)], ..Default::default() };
    let report = engine.set_chain(spec).unwrap();
    assert!(report.errors().is_empty());
    engine.set_param("a", 0, 6.0).unwrap();
    engine.set_bypass("b", true).unwrap();
    let chain = engine.chain();
    assert_eq!(chain.pre[0].params, vec![6.0]);
    assert!(!chain.pre[1].enabled);
    assert!(matches!(engine.set_param("nope", 0, 1.0), Err(EngineError::Rack(_))));
    assert!(engine.meters().is_none());
    assert!(matches!(engine.measure_latency(0.1), Err(EngineError::NotRunning)));
    let json = serde_json::to_string(&engine.chain()).unwrap();
    let back: ChainSpec = serde_json::from_str(&json).unwrap();
    assert_eq!(back.pre.len(), 2);
}

#[test]
fn unknown_devices_are_errors_not_panics() {
    let engine = Engine::new();
    let cfg = rig_audio::StreamConfig { output_device: Some("no-such-device".into()), ..Default::default() };
    assert!(matches!(engine.start(cfg), Err(EngineError::Device(_))));
    let cfg = rig_audio::StreamConfig { host: Some("no-such-host".into()), ..Default::default() };
    assert!(matches!(engine.start(cfg), Err(EngineError::Device(_))));
    assert!(!engine.is_running());
}
