//! Neural amp/pedal model (NAM, AIDA-X, Proteus) as a chain block.

use std::collections::HashMap;
use std::sync::{Arc, Mutex, OnceLock};

use rig_dsp::{Block, Buffers};
use rig_models_sys::{LoadOptions, Model, ModelInfo};

fn loudness_cache() -> &'static Mutex<HashMap<u64, f32>> {
    static CACHE: OnceLock<Mutex<HashMap<u64, f32>>> = OnceLock::new();
    CACHE.get_or_init(Default::default)
}

fn text_key(text: &str, slim: Option<f32>) -> u64 {
    use std::hash::{Hash, Hasher};
    let mut h = std::collections::hash_map::DefaultHasher::new();
    text.hash(&mut h);
    slim.map(f32::to_bits).hash(&mut h);
    h.finish()
}

pub struct ModelBlock {
    text: Arc<str>,
    opts: LoadOptions,
    model: Model,
    sample_rate: f32,
    max_frames: usize,
    params: Vec<f32>,
}

impl ModelBlock {
    /// Builds the model at the given rate (resampling inside when the model's rate differs). Not real-time safe.
    pub fn load(text: Arc<str>, mut opts: LoadOptions, sample_rate: f32, max_frames: usize) -> Result<Self, String> {
        let key = text_key(&text, opts.slim);
        if opts.normalize && opts.loudness_db.is_none() {
            opts.loudness_db = loudness_cache().lock().unwrap().get(&key).copied();
        }
        let model = Model::load(&text, sample_rate, max_frames, &opts).map_err(|e| e.0)?;
        if model.info().loudness_source == "estimated" {
            if let Some(db) = model.info().loudness_db {
                loudness_cache().lock().unwrap().insert(key, db as f32);
            }
        }
        let params = model.info().params.iter().map(|p| p.default).collect();
        Ok(ModelBlock { text, opts, model, sample_rate, max_frames, params })
    }

    pub fn info(&self) -> &ModelInfo {
        self.model.info()
    }

    pub fn model_mut(&mut self) -> &mut Model {
        &mut self.model
    }
}

impl Block for ModelBlock {
    fn prepare(&mut self, sample_rate: f32, max_frames: usize) {
        if sample_rate == self.sample_rate && max_frames <= self.max_frames {
            return;
        }
        match ModelBlock::load(self.text.clone(), self.opts.clone(), sample_rate, max_frames) {
            Ok(mut next) => {
                for (i, &v) in self.params.iter().enumerate() {
                    next.set_param(i, v);
                }
                *self = next;
            }
            Err(_) => {
                self.sample_rate = sample_rate;
            }
        }
    }

    fn set_param(&mut self, index: usize, value: f32) {
        if let Some(p) = self.params.get_mut(index) {
            *p = value;
            self.model.set_param(index, value);
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        if io.stereo {
            for (l, r) in io.l.iter_mut().zip(io.r.iter()) {
                *l = 0.5 * (*l + *r);
            }
        }
        self.model.process(io.l);
        io.r.copy_from_slice(io.l);
        false
    }

    fn reset(&mut self) {
        self.model.reset_post();
    }

    fn latency(&self) -> usize {
        self.model.latency()
    }
}
