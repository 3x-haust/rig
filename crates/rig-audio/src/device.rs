//! Host and device discovery on cpal, and turning a requested config into a concrete one.

use cpal::traits::{DeviceTrait, HostTrait};
use serde::{Deserialize, Serialize};

pub const BUFFER_CHOICES: [u32; 8] = [16, 32, 64, 128, 256, 512, 1024, 2048];
const RATE_CHOICES: [u32; 6] = [44100, 48000, 88200, 96000, 176400, 192000];

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HostInfo {
    pub id: String,
    pub name: String,
    pub default: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceInfo {
    /// Stable id (`host:device-id`, e.g. `coreaudio:<UID>`, `asio:<driver>`); pass it back in `StreamConfig`.
    pub id: String,
    pub name: String,
    pub host: String,
    pub input_channels: u16,
    pub output_channels: u16,
    pub sample_rates: Vec<u32>,
    pub default_sample_rate: Option<u32>,
    /// Power-of-two buffer sizes the device accepts.
    pub buffer_sizes: Vec<u32>,
    pub default_input: bool,
    pub default_output: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct StreamConfig {
    /// cpal host id (`coreaudio`, `asio`, `wasapi`, ...). Default: ASIO when available on Windows, else the system default.
    pub host: Option<String>,
    /// Device id from `devices()`. `None` = default input; use `no_input` for output-only (player).
    pub input_device: Option<String>,
    pub no_input: bool,
    /// 0-based input channel carrying the guitar.
    pub input_channel: u16,
    pub output_device: Option<String>,
    /// 0-based output channels: two for stereo, one for mono (L+R summed).
    pub output_channels: Vec<u16>,
    pub sample_rate: Option<u32>,
    pub buffer_size: Option<u32>,
    /// Restart automatically when the device comes back after an unplug.
    pub auto_restart: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DeviceRef {
    pub id: String,
    pub name: String,
    pub channels: u16,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ActiveConfig {
    pub host: String,
    pub input: Option<DeviceRef>,
    pub input_channel: u16,
    pub output: DeviceRef,
    pub output_channels: Vec<u16>,
    pub sample_rate: u32,
    pub buffer_size: u32,
    /// `coreaudio-duplex` (one IOProc, input and output in the same callback) or `cpal`.
    pub backend: String,
    /// Input and output run on different clocks and are bridged with drift correction.
    pub drift_correction: bool,
}

pub(crate) fn host_by_name(name: Option<&str>) -> Result<cpal::Host, String> {
    match name {
        Some(n) => {
            let id = cpal::available_hosts()
                .into_iter()
                .find(|h| h.name().eq_ignore_ascii_case(n) || h.to_string().eq_ignore_ascii_case(n))
                .ok_or_else(|| format!("audio host '{n}' is not available"))?;
            cpal::host_from_id(id).map_err(|e| e.to_string())
        }
        None => {
            #[cfg(all(windows, feature = "asio"))]
            {
                if let Ok(h) = cpal::host_from_id(cpal::HostId::Asio) {
                    if h.devices().map(|mut d| d.next().is_some()).unwrap_or(false) {
                        return Ok(h);
                    }
                }
            }
            Ok(cpal::default_host())
        }
    }
}

pub fn hosts() -> Vec<HostInfo> {
    let default = cpal::default_host().id();
    cpal::available_hosts()
        .into_iter()
        .map(|h| HostInfo { id: h.to_string(), name: h.name().to_string(), default: h == default })
        .collect()
}

pub(crate) fn device_id(d: &cpal::Device) -> String {
    d.id().map(|i| i.to_string()).unwrap_or_default()
}

pub(crate) fn device_name(d: &cpal::Device) -> String {
    d.description().map(|x| x.name().to_string()).unwrap_or_else(|_| "unknown".into())
}

fn ranges(d: &cpal::Device, input: bool) -> Vec<cpal::SupportedStreamConfigRange> {
    let r = if input { d.supported_input_configs().map(|c| c.collect::<Vec<_>>()) } else { d.supported_output_configs().map(|c| c.collect()) };
    r.unwrap_or_default()
}

pub(crate) fn describe(host: &cpal::Host, d: &cpal::Device) -> DeviceInfo {
    let ins = ranges(d, true);
    let outs = ranges(d, false);
    let all: Vec<_> = ins.iter().chain(outs.iter()).collect();
    let mut rates: Vec<u32> = RATE_CHOICES
        .iter()
        .copied()
        .filter(|r| all.iter().any(|c| c.min_sample_rate() <= *r && *r <= c.max_sample_rate()))
        .collect();
    rates.dedup();
    let mut sizes: Vec<u32> = BUFFER_CHOICES
        .iter()
        .copied()
        .filter(|s| {
            all.iter().any(|c| match c.buffer_size() {
                cpal::SupportedBufferSize::Range { min, max } => min <= s && s <= max,
                cpal::SupportedBufferSize::Unknown => true,
            })
        })
        .collect();
    sizes.dedup();
    let id = device_id(d);
    let default_rate = d
        .default_output_config()
        .or_else(|_| d.default_input_config())
        .ok()
        .map(|c| c.sample_rate());
    DeviceInfo {
        default_input: host.default_input_device().map(|x| device_id(&x) == id).unwrap_or(false),
        default_output: host.default_output_device().map(|x| device_id(&x) == id).unwrap_or(false),
        id,
        name: device_name(d),
        host: host.id().to_string(),
        input_channels: ins.iter().map(|c| c.channels()).max().unwrap_or(0),
        output_channels: outs.iter().map(|c| c.channels()).max().unwrap_or(0),
        sample_rates: rates,
        default_sample_rate: default_rate,
        buffer_sizes: sizes,
    }
}

pub fn devices(host: Option<&str>) -> Result<Vec<DeviceInfo>, String> {
    let h = host_by_name(host)?;
    let list = h.devices().map_err(|e| e.to_string())?;
    Ok(list.map(|d| describe(&h, &d)).collect())
}

pub(crate) fn find_device(host: &cpal::Host, id: &str) -> Option<cpal::Device> {
    host.devices().ok()?.find(|d| device_id(d) == id || device_name(d) == id)
}

/// The buffer used when none is chosen: 128 frames (2.7 ms at 48 kHz), which a full chain with a neural
/// amp keeps up with on most machines. Devices that can't do 128 get the closest size above it.
pub const DEFAULT_BUFFER: u32 = 128;

pub fn default_buffer(sizes: &[u32]) -> Option<u32> {
    nearest_buffer(sizes, DEFAULT_BUFFER)
}

/// The offered size closest to `want`, preferring larger (safer) ones.
pub fn nearest_buffer(sizes: &[u32], want: u32) -> Option<u32> {
    sizes.iter().copied().filter(|s| *s >= want).min().or_else(|| sizes.iter().copied().max())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn default_buffer_is_128_or_the_next_size_up() {
        assert_eq!(default_buffer(&BUFFER_CHOICES), Some(128));
        assert_eq!(default_buffer(&[256, 512, 1024]), Some(256));
        assert_eq!(default_buffer(&[32, 64]), Some(64));
        assert_eq!(default_buffer(&[]), None);
        assert_eq!(nearest_buffer(&[64, 128, 256], 100), Some(128));
    }
}
