//! Native build of rig-engine's model runners (NAM, AIDA-X, Proteus) behind a small C ABI.

use std::ffi::CStr;
use std::os::raw::{c_char, c_float, c_int};
use std::ptr::NonNull;

use serde::{Deserialize, Serialize};

mod ffi {
    use super::*;

    #[repr(C)]
    pub struct RigModel {
        _private: [u8; 0],
    }

    extern "C" {
        pub fn rigm_create(sample_rate: c_float, max_frames: c_int) -> *mut RigModel;
        pub fn rigm_destroy(m: *mut RigModel);
        pub fn rigm_load(m: *mut RigModel, text: *const c_char, len: usize, slim: c_float, flags: c_int, loudness_db: c_float) -> c_int;
        pub fn rigm_info(m: *const RigModel) -> *const c_char;
        pub fn rigm_last_error(m: *const RigModel) -> *const c_char;
        pub fn rigm_process(m: *mut RigModel, io: *mut c_float, frames: c_int);
        pub fn rigm_set_param(m: *mut RigModel, index: c_int, value: c_float);
        pub fn rigm_reset(m: *mut RigModel);
        pub fn rigm_reset_post(m: *mut RigModel);
        pub fn rigm_set_raw_output(m: *mut RigModel, raw: c_int);
        pub fn rigm_latency(m: *const RigModel) -> c_int;
        pub fn rigm_underruns(m: *const RigModel) -> c_int;
        pub fn rigm_detect(text: *const c_char, len: usize) -> c_int;
        pub fn rigm_version() -> *const c_char;
    }

    #[cfg(feature = "rt-check")]
    extern "C" {
        pub fn rigm_rt_enter();
        pub fn rigm_rt_leave();
        pub fn rigm_rt_violations() -> std::os::raw::c_long;
        pub fn rigm_rt_last() -> *const c_char;
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Format {
    None,
    Nam,
    Aidax,
    Proteus,
}

impl Format {
    fn from_raw(v: c_int) -> Format {
        match v {
            1 => Format::Nam,
            2 => Format::Aidax,
            3 => Format::Proteus,
            _ => Format::None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ParamInfo {
    pub name: String,
    pub min: f32,
    pub max: f32,
    pub default: f32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub format: Format,
    pub architecture: String,
    pub sample_rate: f64,
    pub sample_rate_known: bool,
    pub context_sample_rate: f64,
    pub resampled: bool,
    pub latency_samples: usize,
    pub loudness_db: Option<f64>,
    pub loudness_source: String,
    pub normalized: bool,
    pub output_gain_db: f64,
    pub params: Vec<ParamInfo>,
    pub slimmable: bool,
    pub slimmable_breakpoints: Vec<f64>,
    pub prewarm_samples: i64,
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, PartialEq)]
pub struct LoadOptions {
    /// NAM A2 slimmable size in 0..=1; `None` for full size.
    pub slim: Option<f32>,
    /// Loudness-normalize to -18 dB (NAM convention, clamped to ±12 dB).
    pub normalize: bool,
    /// Cached loudness for files without metadata: skips the measurement.
    pub loudness_db: Option<f32>,
    /// Measure loudness even when the file carries it (tests).
    pub ignore_metadata_loudness: bool,
    /// 1024-frame fade-in after load, like the wasm engine.
    pub fade_in: bool,
}

impl Default for LoadOptions {
    fn default() -> Self {
        LoadOptions { slim: None, normalize: true, loudness_db: None, ignore_metadata_loudness: false, fade_in: true }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub String);

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.0)
    }
}

impl std::error::Error for Error {}

/// One loaded model at a fixed host sample rate and maximum block size.
pub struct Model {
    ptr: NonNull<ffi::RigModel>,
    max_frames: usize,
    info: ModelInfo,
}

// The instance is only touched through &mut self; the C++ side has no thread affinity.
unsafe impl Send for Model {}

impl Model {
    /// Parses, builds, prewarms and (if needed) measures loudness. Not real-time safe.
    pub fn load(text: &str, sample_rate: f32, max_frames: usize, opts: &LoadOptions) -> Result<Model, Error> {
        if max_frames == 0 || max_frames > 65536 {
            return Err(Error("max_frames must be 1..=65536".into()));
        }
        let ptr = NonNull::new(unsafe { ffi::rigm_create(sample_rate, max_frames as c_int) })
            .ok_or_else(|| Error("invalid sample rate or block size".into()))?;
        let mut flags = 0;
        if opts.normalize {
            flags |= 1;
        }
        if opts.ignore_metadata_loudness {
            flags |= 2;
        }
        if opts.loudness_db.is_some() {
            flags |= 4;
        }
        if !opts.fade_in {
            flags |= 8;
        }
        let ok = unsafe {
            ffi::rigm_load(
                ptr.as_ptr(),
                text.as_ptr() as *const c_char,
                text.len(),
                opts.slim.unwrap_or(-1.0),
                flags,
                opts.loudness_db.unwrap_or(0.0),
            )
        };
        if ok == 0 {
            let msg = unsafe { cstr(ffi::rigm_last_error(ptr.as_ptr())) };
            unsafe { ffi::rigm_destroy(ptr.as_ptr()) };
            return Err(Error(msg));
        }
        let raw = unsafe { cstr(ffi::rigm_info(ptr.as_ptr())) };
        let info = match serde_json::from_str::<ModelInfo>(&raw) {
            Ok(i) => i,
            Err(e) => {
                unsafe { ffi::rigm_destroy(ptr.as_ptr()) };
                return Err(Error(format!("model info: {e}")));
            }
        };
        Ok(Model { ptr, max_frames, info })
    }

    pub fn info(&self) -> &ModelInfo {
        &self.info
    }

    pub fn max_frames(&self) -> usize {
        self.max_frames
    }

    /// Conditioned-model knob (index into `info().params`), smoothed ~20 ms. Real-time safe.
    pub fn set_param(&mut self, index: usize, value: f32) {
        unsafe { ffi::rigm_set_param(self.ptr.as_ptr(), index as c_int, value) }
    }

    /// Processes mono audio in place. Real-time safe.
    pub fn process(&mut self, io: &mut [f32]) {
        for chunk in io.chunks_mut(self.max_frames) {
            unsafe { ffi::rigm_process(self.ptr.as_ptr(), chunk.as_mut_ptr(), chunk.len() as c_int) }
        }
    }

    /// Clears network state and prewarms. Allocates inside NAM core: not real-time safe.
    pub fn reset(&mut self) {
        unsafe { ffi::rigm_reset(self.ptr.as_ptr()) }
    }

    /// Clears only the output gain smoother and DC blocker. Real-time safe.
    pub fn reset_post(&mut self) {
        unsafe { ffi::rigm_reset_post(self.ptr.as_ptr()) }
    }

    /// Skip loudness normalization and the DC blocker (raw network output, for comparisons).
    pub fn set_raw_output(&mut self, raw: bool) {
        unsafe { ffi::rigm_set_raw_output(self.ptr.as_ptr(), raw as c_int) }
    }

    /// Added latency in host-rate samples (resampling only; 0 at the model's own rate).
    pub fn latency(&self) -> usize {
        unsafe { ffi::rigm_latency(self.ptr.as_ptr()) as usize }
    }

    pub fn underruns(&self) -> usize {
        unsafe { ffi::rigm_underruns(self.ptr.as_ptr()) as usize }
    }
}

impl Drop for Model {
    fn drop(&mut self) {
        unsafe { ffi::rigm_destroy(self.ptr.as_ptr()) }
    }
}

pub fn detect(text: &str) -> Format {
    Format::from_raw(unsafe { ffi::rigm_detect(text.as_ptr() as *const c_char, text.len()) })
}

pub fn version() -> String {
    unsafe { cstr(ffi::rigm_version()) }
}

unsafe fn cstr(p: *const c_char) -> String {
    if p.is_null() {
        return String::new();
    }
    CStr::from_ptr(p).to_string_lossy().into_owned()
}

/// Counts C++ heap use on threads marked real-time (built with the `rt-check` feature).
#[cfg(feature = "rt-check")]
pub mod rt_check {
    pub fn enter() {
        unsafe { super::ffi::rigm_rt_enter() }
    }

    pub fn leave() {
        unsafe { super::ffi::rigm_rt_leave() }
    }

    pub fn violations() -> i64 {
        unsafe { super::ffi::rigm_rt_violations() as i64 }
    }

    /// What tripped last (an Eigen assertion text or "operator new/delete").
    pub fn last() -> String {
        unsafe { super::cstr(super::ffi::rigm_rt_last()) }
    }
}
