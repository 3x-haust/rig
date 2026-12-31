//! The way in for notes: MIDI and the on-screen keyboard push here, the audio thread picks them up.

use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Mutex;

use rig_keys::Event;

#[derive(Default)]
pub struct KeysInput {
    tx: Mutex<Option<rtrb::Producer<Event>>>,
    down: [AtomicU32; 4],
    pedal: AtomicBool,
}

impl KeysInput {
    pub(crate) fn connect(&self, tx: Option<rtrb::Producer<Event>>) {
        *self.tx.lock().unwrap_or_else(|e| e.into_inner()) = tx;
    }

    pub fn send(&self, e: Event) {
        match e {
            Event::On(key, _) => {
                self.down[key as usize / 32 % 4].fetch_or(1 << (key % 32), Ordering::Relaxed);
            }
            Event::Off(key) => {
                self.down[key as usize / 32 % 4].fetch_and(!(1 << (key % 32)), Ordering::Relaxed);
            }
            Event::Pedal(on) => self.pedal.store(on, Ordering::Relaxed),
            Event::Release => {
                self.down.iter().for_each(|d| d.store(0, Ordering::Relaxed));
                self.pedal.store(false, Ordering::Relaxed);
            }
            _ => {}
        }
        if let Some(tx) = self.tx.lock().unwrap_or_else(|e| e.into_inner()).as_mut() {
            let _ = tx.push(e);
        }
    }

    /// Keys down now, lowest first.
    pub fn down(&self) -> Vec<u8> {
        (0..128u8).filter(|k| self.down[*k as usize / 32].load(Ordering::Relaxed) >> (k % 32) & 1 == 1).collect()
    }

    pub fn pedal(&self) -> bool {
        self.pedal.load(Ordering::Relaxed)
    }
}

#[cfg(test)]
mod tests {
    use std::sync::Arc;

    use rig_keys::{KeysSpec, Kind, LayerSpec, Place};

    use super::*;
    use crate::graph::Graph;
    use crate::rack::Rack;
    use crate::rt::no_alloc;
    use crate::spec::ChainSpec;

    fn spec(id: &str, instrument: Kind, level_db: f32) -> ChainSpec {
        let params = if instrument == Kind::Organ { vec![8.0, 8.0, 8.0] } else { vec![] };
        let layer = LayerSpec { id: id.into(), instrument, params, zone: Place { level_db, ..Place::default() } };
        ChainSpec { keys: Some(KeysSpec { layers: vec![layer] }), ..Default::default() }
    }

    fn run(graph: &mut Graph, blocks: usize) -> f32 {
        let input = [0.5; 64];
        let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
        let mut sum = 0.0;
        for _ in 0..blocks {
            no_alloc(|| graph.process(&input, &mut l, &mut r));
            sum += l.iter().chain(&r).map(|x| x * x).sum::<f32>();
        }
        (sum / (blocks * 128) as f32).sqrt()
    }

    #[test]
    fn keys_replace_the_input_and_change_with_the_chain() {
        let (mut rack, mut graph) = Rack::new(48000.0, 64, Arc::new(|_| None));
        let keys = KeysInput::default();
        keys.connect(rack.note_tx.take());
        rack.set_chain(&spec("a", Kind::Organ, 0.0)).unwrap();
        assert!(run(&mut graph, 40) < 1e-5, "the guitar input must not come through");
        keys.send(Event::On(60, 100));
        assert_eq!(keys.down(), [60]);
        let loud = run(&mut graph, 100);
        assert!(loud > 0.01, "{loud}");
        rack.set_chain(&spec("a", Kind::Organ, -20.0)).unwrap();
        run(&mut graph, 100);
        assert!(run(&mut graph, 100) < loud * 0.2, "a level change reaches the running layer");
        rack.set_chain(&spec("b", Kind::Epiano, 0.0)).unwrap();
        assert!(run(&mut graph, 100) > 0.0, "the held note rings on through the switch");
        keys.send(Event::Off(60));
        run(&mut graph, 400);
        assert!(run(&mut graph, 40) < 1e-5);
        keys.send(Event::On(64, 100));
        assert!(run(&mut graph, 100) > 0.005, "the new layer plays");
        rack.set_chain(&ChainSpec::default()).unwrap();
        run(&mut graph, 40);
        assert!(run(&mut graph, 40) > 0.3, "without keys the input is back");
    }
}
