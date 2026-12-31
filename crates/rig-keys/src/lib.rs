//! Keyboard instruments and the layers that spread them over a keyboard.
//!
//! Everything is built off the audio thread. `Keys` runs on it: no allocation, locking or freeing; patches it is
//! done with come back through `Keys::take_done`.

pub mod epiano;
pub mod fx;
pub mod organ;
pub mod piano;
pub mod synth;
pub mod util;

use std::sync::Arc;

use serde::{Deserialize, Serialize};

pub use piano::{SampleSet, Zone};
use util::{db, Glide};

pub const MAX_LAYERS: usize = 6;
/// Patches that can ring out at once while presets change.
const LEAVING: usize = 3;

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Control {
    /// Semitones.
    Bend(f32),
    /// Modulation wheel, 0..=1.
    Wheel(f32),
}

pub trait Instrument: Send {
    /// `vel` is 0..=1.
    fn note_on(&mut self, note: u8, vel: f32);
    fn note_off(&mut self, note: u8);
    fn set_param(&mut self, index: usize, value: f32);
    fn control(&mut self, c: Control);
    /// Fills zeroed buffers.
    fn render(&mut self, l: &mut [f32], r: &mut [f32]);
    fn silent(&self) -> bool;
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Kind {
    Piano,
    Epiano,
    Organ,
    Synth,
}

impl Kind {
    /// How many parameters the instrument has. The layer's effects follow them, in the order of `fx`.
    pub fn params(self) -> usize {
        match self {
            Kind::Piano => 4,
            Kind::Epiano => 7,
            Kind::Organ => 15,
            Kind::Synth => synth::PARAMS,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct KeysSpec {
    pub layers: Vec<LayerSpec>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LayerSpec {
    pub id: String,
    pub instrument: Kind,
    #[serde(default)]
    pub params: Vec<f32>,
    #[serde(flatten)]
    pub zone: Place,
}

/// Where a layer sits on the keyboard and in the mix.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Place {
    pub on: bool,
    /// Lowest and highest key, inclusive.
    pub lo: u8,
    pub hi: u8,
    /// Semitones.
    pub transpose: i32,
    pub level_db: f32,
    /// -1..=1.
    pub pan: f32,
    /// Whether the sustain pedal reaches this layer.
    pub sustain: bool,
}

impl Default for Place {
    fn default() -> Self {
        Place { on: true, lo: 0, hi: 127, transpose: 0, level_db: 0.0, pan: 0.0, sustain: true }
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub enum Event {
    /// Velocity 1..=127.
    On(u8, u8),
    Off(u8),
    Pedal(bool),
    Bend(f32),
    Wheel(f32),
    /// Lets go of every key and the pedal.
    Release,
}

struct Layer {
    inst: Box<dyn Instrument>,
    /// Where the effects start in the parameter list.
    split: usize,
    fx: fx::Fx,
    place: Place,
    /// The note each key started, so moving a zone or an octave never leaves one hanging.
    sounding: [Option<u8>; 128],
    /// Keys let go while the pedal holds them.
    kept: [bool; 128],
    left: Glide,
    right: Glide,
    l: Vec<f32>,
    r: Vec<f32>,
}

impl Layer {
    fn new(inst: Box<dyn Instrument>, spec: &LayerSpec, sr: f32, max_frames: usize) -> Layer {
        let place = spec.zone;
        let mut layer = Layer {
            inst,
            split: spec.instrument.params(),
            fx: fx::Fx::new(sr),
            place,
            sounding: [None; 128],
            kept: [false; 128],
            left: Glide::new(0.0, 0.015, sr),
            right: Glide::new(0.0, 0.015, sr),
            l: vec![0.0; max_frames],
            r: vec![0.0; max_frames],
        };
        for (i, v) in spec.params.iter().enumerate() {
            layer.set_param(i, *v);
        }
        layer.fx.settle();
        layer.mix();
        layer.left.value = layer.left.target;
        layer.right.value = layer.right.target;
        layer
    }

    fn set_param(&mut self, index: usize, value: f32) {
        match index.checked_sub(self.split) {
            Some(i) => self.fx.set_param(i, value),
            None => self.inst.set_param(index, value),
        }
    }

    fn silent(&self) -> bool {
        self.inst.silent() && self.fx.silent()
    }

    fn mix(&mut self) {
        let g = if self.place.on { db(self.place.level_db) } else { 0.0 };
        let pan = self.place.pan.clamp(-1.0, 1.0);
        self.left.set(g * (1.0 - pan).min(1.0));
        self.right.set(g * (1.0 + pan).min(1.0));
    }

    fn off(&mut self, key: usize) {
        self.kept[key] = false;
        let Some(note) = self.sounding[key].take() else { return };
        // Another key can hold the same note after a transpose.
        if !self.sounding.contains(&Some(note)) {
            self.inst.note_off(note);
        }
    }

    fn event(&mut self, e: Event, pedal: bool, starts: bool) {
        match e {
            Event::On(key, vel) => {
                if !starts || !self.place.on || key < self.place.lo || key > self.place.hi {
                    return;
                }
                let note = key as i32 + self.place.transpose;
                if !(0..128).contains(&note) {
                    return;
                }
                let key = key as usize;
                if self.sounding[key].is_some_and(|n| n != note as u8) {
                    self.off(key);
                }
                self.kept[key] = false;
                self.sounding[key] = Some(note as u8);
                self.inst.note_on(note as u8, vel as f32 / 127.0);
            }
            Event::Off(key) => {
                if pedal && self.place.sustain {
                    self.kept[key as usize] = self.sounding[key as usize].is_some();
                } else {
                    self.off(key as usize);
                }
            }
            Event::Pedal(true) => {}
            Event::Pedal(false) => {
                for key in 0..128 {
                    if self.kept[key] {
                        self.off(key);
                    }
                }
            }
            Event::Bend(x) => self.inst.control(Control::Bend(x)),
            Event::Wheel(x) => self.inst.control(Control::Wheel(x)),
            Event::Release => {
                for key in 0..128 {
                    self.off(key);
                }
            }
        }
    }

    /// Adds the layer, starting at `gain` and moving by `step` each sample.
    fn render(&mut self, l: &mut [f32], r: &mut [f32], gain: f32, step: f32) {
        let n = l.len();
        if self.silent() {
            self.left.value = self.left.target;
            self.right.value = self.right.target;
            return;
        }
        let (a, b) = (&mut self.l[..n], &mut self.r[..n]);
        a.fill(0.0);
        b.fill(0.0);
        if !self.inst.silent() {
            self.inst.render(a, b);
        }
        for i in 0..n {
            a[i] *= self.left.next();
            b[i] *= self.right.next();
        }
        self.fx.process(a, b);
        for i in 0..n {
            let g = (gain + step * i as f32).max(0.0);
            l[i] += a[i] * g;
            r[i] += b[i] * g;
        }
    }
}

/// The layers of one preset.
pub struct Patch {
    layers: Vec<Layer>,
    gain: f32,
    /// Change of `gain` per sample once the patch has to make room.
    fade: f32,
    sr: f32,
}

impl Patch {
    /// Not real-time safe. `piano` is needed when a layer plays the piano.
    pub fn build(spec: &KeysSpec, piano: Option<&Arc<SampleSet>>, sr: f32, max_frames: usize) -> Result<Patch, String> {
        if spec.layers.len() > MAX_LAYERS {
            return Err(format!("at most {MAX_LAYERS} layers"));
        }
        let layers = spec.layers.iter().map(|s| {
            let inst: Box<dyn Instrument> = match s.instrument {
                Kind::Piano => Box::new(piano::Piano::new(piano.ok_or("the piano samples are not loaded")?.clone(), sr)),
                Kind::Epiano => Box::new(epiano::EPiano::new(sr)),
                Kind::Organ => Box::new(organ::Organ::new(sr)),
                Kind::Synth => Box::new(synth::Synth::new(sr)),
            };
            Ok(Layer::new(inst, s, sr, max_frames))
        });
        Ok(Patch { layers: layers.collect::<Result<_, String>>()?, gain: 1.0, fade: 0.0, sr })
    }

    fn silent(&self) -> bool {
        self.gain <= 0.0 || self.layers.iter().all(Layer::silent)
    }
}

/// The audio-thread side: plays the current patch while the ones before it ring out.
#[derive(Default)]
pub struct Keys {
    cur: Option<Box<Patch>>,
    old: [Option<Box<Patch>>; LEAVING],
    pedal: bool,
    bend: f32,
    wheel: f32,
}

impl Keys {
    pub fn active(&self) -> bool {
        self.cur.is_some()
    }

    /// Switches patches. Notes already down keep the old sound until they are let go; a patch from before that
    /// fades out. Returns the patches to free.
    pub fn swap(&mut self, next: Option<Box<Patch>>) -> [Option<Box<Patch>>; LEAVING + 1] {
        let Some(mut next) = next else {
            let [a, b, c] = &mut self.old;
            return [a.take(), b.take(), c.take(), self.cur.take()];
        };
        for l in next.layers.iter_mut() {
            l.event(Event::Bend(self.bend), false, false);
            l.event(Event::Wheel(self.wheel), false, false);
        }
        for p in self.old.iter_mut().flatten() {
            p.fade = -1.0 / (0.08 * p.sr);
        }
        let last = self.cur.replace(next);
        let slot = self.old.iter().position(Option::is_none).unwrap_or(0);
        [std::mem::replace(&mut self.old[slot], last), None, None, None]
    }

    /// A patch that finished ringing out, to free off the audio thread.
    pub fn take_done(&mut self) -> Option<Box<Patch>> {
        self.old.iter_mut().find(|p| p.as_ref().is_some_and(|p| p.silent()))?.take()
    }

    pub fn event(&mut self, e: Event) {
        match e {
            Event::Pedal(on) => self.pedal = on,
            Event::Release => self.pedal = false,
            Event::Bend(x) => self.bend = x,
            Event::Wheel(x) => self.wheel = x,
            _ => {}
        }
        let pedal = self.pedal;
        for l in self.cur.iter_mut().flat_map(|p| p.layers.iter_mut()) {
            l.event(e, pedal, true);
        }
        for l in self.old.iter_mut().flatten().flat_map(|p| p.layers.iter_mut()) {
            l.event(e, pedal, false);
        }
    }

    pub fn set_param(&mut self, layer: usize, index: usize, value: f32) {
        if let Some(l) = self.cur.as_mut().and_then(|p| p.layers.get_mut(layer)) {
            l.set_param(index, value);
        }
    }

    pub fn set_place(&mut self, layer: usize, place: Place) {
        if let Some(l) = self.cur.as_mut().and_then(|p| p.layers.get_mut(layer)) {
            l.place = place;
            l.mix();
        }
    }

    pub fn render(&mut self, l: &mut [f32], r: &mut [f32]) {
        l.fill(0.0);
        r.fill(0.0);
        for patch in self.cur.iter_mut().chain(self.old.iter_mut().flatten()) {
            for layer in patch.layers.iter_mut() {
                layer.render(l, r, patch.gain, patch.fade);
            }
            patch.gain = (patch.gain + patch.fade * l.len() as f32).max(0.0);
        }
    }
}
