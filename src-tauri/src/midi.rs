//! Keyboards and controllers. Every MIDI input is used unless the player turned it off. Notes, pedal and wheels go
//! straight to the engine; other knobs, sliders and program changes go to the UI, which knows what they are tied to.

use std::collections::{HashMap, HashSet};
use std::sync::Arc;
use std::thread;
use std::time::Duration;

use midir::{Ignore, MidiInput, MidiInputConnection};
use parking_lot::Mutex;
use rig_audio::rig_keys::Event;
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

use crate::engine::{Engine, EngineApi};

const EVENT_MIDI: &str = "midi://event";

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Port {
    pub id: String,
    pub name: String,
    pub on: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "camelCase")]
pub enum MidiEvent {
    Ports { ports: Vec<Port> },
    Control { cc: u8, value: u8 },
    Program { program: u8 },
}

#[derive(Default)]
struct Shared {
    ports: Mutex<Vec<Port>>,
    /// Names, because ids can change between runs.
    off: Mutex<HashSet<String>>,
}

pub struct Midi {
    shared: Arc<Shared>,
    /// Kept for its place on the main thread: CoreMIDI updates its device list through the run loop of the thread
    /// that made the first client.
    _main: Mutex<Option<MidiInput>>,
}

impl Midi {
    pub fn start(app: &AppHandle) -> Midi {
        let main = MidiInput::new("RIG").ok();
        let shared = Arc::new(Shared::default());
        let (app, state) = (app.clone(), shared.clone());
        let _ = thread::Builder::new().name("rig-midi".into()).spawn(move || watch(app, state));
        Midi { shared, _main: Mutex::new(main) }
    }
}

fn watch(app: AppHandle, shared: Arc<Shared>) {
    let api = app.state::<Engine>().api().clone();
    let mut open: HashMap<String, MidiInputConnection<()>> = HashMap::new();
    loop {
        if let Ok(probe) = MidiInput::new("RIG") {
            let off = shared.off.lock().clone();
            let found: Vec<_> = probe.ports().into_iter().filter_map(|p| Some((p.id(), probe.port_name(&p).ok()?, p))).collect();
            let before = open.len();
            open.retain(|id, _| found.iter().any(|(i, name, _)| i == id && !off.contains(name)));
            if open.len() < before {
                // Keys held on a keyboard that went away would sound forever.
                api.key(Event::Release);
            }
            for (id, name, port) in &found {
                if open.contains_key(id) || off.contains(name) {
                    continue;
                }
                let Ok(mut input) = MidiInput::new("RIG") else { continue };
                input.ignore(Ignore::All);
                let (api, app) = (api.clone(), app.clone());
                if let Ok(c) = input.connect(port, "RIG", move |_, bytes, _| receive(&*api, &app, bytes), ()) {
                    open.insert(id.clone(), c);
                }
            }
            let ports: Vec<Port> = found.into_iter().map(|(id, name, _)| Port { on: open.contains_key(&id), id, name }).collect();
            let mut known = shared.ports.lock();
            if *known != ports {
                *known = ports.clone();
                drop(known);
                let _ = app.emit(EVENT_MIDI, MidiEvent::Ports { ports });
            }
        }
        thread::sleep(Duration::from_millis(1000));
    }
}

fn receive(api: &dyn EngineApi, app: &AppHandle, bytes: &[u8]) {
    let (note, event) = parse(bytes);
    if let Some(e) = note {
        api.key(e);
    }
    if let Some(e) = event {
        let _ = app.emit(EVENT_MIDI, e);
    }
}

fn parse(bytes: &[u8]) -> (Option<Event>, Option<MidiEvent>) {
    let (Some(&status), Some(&a)) = (bytes.first(), bytes.get(1)) else { return (None, None) };
    let (a, b) = (a & 127, bytes.get(2).copied().unwrap_or(0) & 127);
    match status & 0xf0 {
        0x90 if b > 0 => (Some(Event::On(a, b)), None),
        0x80 | 0x90 => (Some(Event::Off(a)), None),
        0xb0 => match a {
            1 => (Some(Event::Wheel(b as f32 / 127.0)), None),
            64 => (Some(Event::Pedal(b >= 64)), None),
            120 | 123..=127 => (Some(Event::Release), None),
            // Low halves of 14-bit controllers and parameter numbers.
            32..=63 | 98..=101 => (None, None),
            _ => (None, Some(MidiEvent::Control { cc: a, value: b })),
        },
        0xc0 => (None, Some(MidiEvent::Program { program: a })),
        0xe0 => (Some(Event::Bend(((a as i32 | (b as i32) << 7) - 8192) as f32 / 8192.0 * 2.0)), None),
        _ => (None, None),
    }
}

#[tauri::command]
pub fn midi_ports(midi: State<'_, Midi>) -> Vec<Port> {
    midi.shared.ports.lock().clone()
}

#[tauri::command]
pub fn midi_set_off(midi: State<'_, Midi>, names: Vec<String>) {
    *midi.shared.off.lock() = names.into_iter().collect();
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn messages() {
        assert_eq!(parse(&[0x93, 60, 100]).0, Some(Event::On(60, 100)));
        assert_eq!(parse(&[0x90, 60, 0]).0, Some(Event::Off(60)));
        assert_eq!(parse(&[0x80, 60, 64]).0, Some(Event::Off(60)));
        assert_eq!(parse(&[0xb0, 64, 127]).0, Some(Event::Pedal(true)));
        assert_eq!(parse(&[0xb0, 123, 0]).0, Some(Event::Release));
        assert_eq!(parse(&[0xb0, 74, 9]).1, Some(MidiEvent::Control { cc: 74, value: 9 }));
        assert_eq!(parse(&[0xc0, 5]).1, Some(MidiEvent::Program { program: 5 }));
        assert_eq!(parse(&[0xe0, 0, 64]).0, Some(Event::Bend(0.0)));
        assert_eq!(parse(&[0xe0, 0, 0]).0, Some(Event::Bend(-2.0)));
        assert_eq!(parse(&[0xb0, 38, 1]), (None, None));
        assert_eq!(parse(&[0xf8]), (None, None));
    }
}
