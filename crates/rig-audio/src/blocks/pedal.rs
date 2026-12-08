//! A capture (NAM / AIDA-X / Proteus) as the core of a catalog pedal or amp, so the photo controls the
//! capture cannot represent still act on the sound around it (`PedalMap::build_capture`).

use std::collections::HashMap;
use std::sync::Arc;

use rig_dsp::{Block, Buffers, PedalSpec};
use rig_models_sys::LoadOptions;

use super::model::ModelBlock;

pub type PedalSpecs = Arc<HashMap<String, PedalSpec>>;

/// Loads the model in `prepare` (off the audio thread), so a factory that does not know the rate can build it.
pub struct LazyModel {
    text: Arc<str>,
    model: Option<ModelBlock>,
    params: Vec<f32>,
    pub error: Option<String>,
}

impl LazyModel {
    pub fn new(text: Arc<str>) -> Self {
        LazyModel { text, model: None, params: Vec::new(), error: None }
    }
}

impl Block for LazyModel {
    fn prepare(&mut self, sample_rate: f32, max_frames: usize) {
        if let Some(m) = self.model.as_mut() {
            m.prepare(sample_rate, max_frames);
            return;
        }
        match ModelBlock::load(self.text.clone(), LoadOptions::default(), sample_rate, max_frames) {
            Ok(mut m) => {
                for (i, v) in self.params.iter().enumerate() {
                    m.set_param(i, *v);
                }
                self.model = Some(m);
                self.error = None;
            }
            Err(e) => self.error = Some(e),
        }
    }

    fn set_param(&mut self, index: usize, value: f32) {
        if let Some(m) = self.model.as_mut() {
            m.set_param(index, value);
        } else if index < 16 {
            if self.params.len() <= index {
                self.params.resize(index + 1, 0.5);
            }
            self.params[index] = value;
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        match self.model.as_mut() {
            Some(m) => m.process(io),
            None => io.stereo,
        }
    }

    fn reset(&mut self) {
        if let Some(m) = self.model.as_mut() {
            m.reset();
        }
    }

    fn latency(&self) -> usize {
        self.model.as_ref().map_or(0, |m| m.latency())
    }
}

/// A loaded capture block, ready for `PedalMap::build_capture`.
pub fn capture_block(text: Arc<str>, sample_rate: f32, max_frames: usize) -> Result<Box<dyn Block>, String> {
    let mut m = LazyModel::new(text);
    m.prepare(sample_rate, max_frames);
    match m.error.take() {
        Some(e) => Err(e),
        None => Ok(Box::new(m)),
    }
}
