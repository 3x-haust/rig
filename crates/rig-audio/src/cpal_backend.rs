//! cpal streams: the output callback owns the graph; a separate input stream (if any) feeds it through the bridge.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use cpal::traits::{DeviceTrait, StreamTrait};
use cpal::{FromSample, SampleFormat, SizedSample, StreamInstant};

use crate::bridge::{BridgeReader, BridgeWriter};
use crate::graph::Graph;
use crate::meters::{AtomicF32, DropoutCounters, DropoutWatch, InputPeaks};
use crate::rt::{flush_denormals, no_alloc, restore_fp_mode, thread_cpu_ns};

#[derive(Default)]
pub(crate) struct CpalStats {
    pub dropouts: DropoutCounters,
    /// CoreAudio reported a processor overload on either stream; the output callback counts it.
    pub overload: AtomicBool,
    pub input_latency_ms: AtomicF32,
    pub output_latency_ms: AtomicF32,
    pub inputs: InputPeaks,
}

pub(crate) enum StreamFault {
    Lost(String),
    Invalidated(String),
    Xrun,
    Other(String),
}

pub(crate) type FaultTx = crossbeam_channel::Sender<StreamFault>;

fn on_error(tx: FaultTx, stats: Arc<CpalStats>) -> impl FnMut(cpal::Error) + Send + 'static {
    move |e: cpal::Error| {
        let msg = e.to_string();
        let fault = match e.kind() {
            cpal::ErrorKind::DeviceNotAvailable => StreamFault::Lost(msg),
            cpal::ErrorKind::StreamInvalidated | cpal::ErrorKind::DeviceChanged => StreamFault::Invalidated(msg),
            cpal::ErrorKind::Xrun => {
                stats.overload.store(true, Ordering::Relaxed);
                StreamFault::Xrun
            }
            _ => StreamFault::Other(msg),
        };
        let _ = tx.try_send(fault);
    }
}

/// Picks the best sample format for a direction at `rate` with at least `channels` channels.
pub(crate) fn pick_config(device: &cpal::Device, input: bool, rate: u32, channels: u16) -> Result<(cpal::SupportedStreamConfigRange, u16), String> {
    let ranges: Vec<_> = if input {
        device.supported_input_configs().map_err(|e| e.to_string())?.collect()
    } else {
        device.supported_output_configs().map_err(|e| e.to_string())?.collect()
    };
    let rank = |f: SampleFormat| match f {
        SampleFormat::F32 => 0,
        SampleFormat::I32 => 1,
        SampleFormat::I24 => 2,
        SampleFormat::F64 => 3,
        SampleFormat::I16 => 4,
        SampleFormat::U16 => 5,
        _ => 9,
    };
    let best = ranges
        .into_iter()
        .filter(|c| c.min_sample_rate() <= rate && rate <= c.max_sample_rate() && c.channels() >= channels && rank(c.sample_format()) < 9)
        .min_by_key(|c| (rank(c.sample_format()), std::cmp::Reverse(c.channels())))
        .ok_or_else(|| format!("no {} config with {channels} channels at {rate} Hz", if input { "input" } else { "output" }))?;
    let ch = best.channels();
    Ok((best, ch))
}

pub(crate) struct OutputParts {
    pub graph: Graph,
    pub reader: Option<BridgeReader>,
    pub channels: Vec<u16>,
    #[cfg(target_os = "macos")]
    pub workgroup: Option<crate::coreaudio::Workgroup>,
}

fn output_callback<T>(mut parts: OutputParts, total: usize, rate: u32, stats: Arc<CpalStats>) -> impl FnMut(&mut [T], &cpal::OutputCallbackInfo) + Send + 'static
where
    T: SizedSample + FromSample<f32>,
{
    let cap = parts.graph.max_frames().max(4096);
    let (mut mono, mut l, mut r) = (vec![0.0f32; cap], vec![0.0f32; cap], vec![0.0f32; cap]);
    let mut last: Option<(StreamInstant, usize)> = None;
    let mut watch = DropoutWatch::new(rate);
    move |data: &mut [T], info: &cpal::OutputCallbackInfo| {
        let fp = flush_denormals();
        no_alloc(|| {
            let start = Instant::now();
            let cpu0 = thread_cpu_ns();
            #[cfg(target_os = "macos")]
            if let Some(wg) = parts.workgroup.as_ref().filter(|_| last.is_none()) {
                stats.dropouts.workgroup.store(wg.is_member().map_or(-1, i32::from), Ordering::Relaxed);
            }
            let frames = data.len() / total;
            let ts = info.timestamp();
            let lat = ts.playback.duration_since(ts.callback).as_secs_f32() * 1000.0;
            stats.output_latency_ms.store(lat);
            let missed = last.is_some_and(|(prev, n)| ts.callback.duration_since(prev).as_secs_f64() > 1.5 * n as f64 / rate as f64);
            last = Some((ts.callback, frames));
            let mono_out = parts.channels.len() == 1;
            let mut off = 0;
            while off < frames {
                let n = (frames - off).min(cap);
                match parts.reader.as_mut() {
                    Some(b) => b.pull(&mut mono[..n]),
                    None => mono[..n].fill(0.0),
                }
                parts.graph.process(&mono[..n], &mut l[..n], &mut r[..n]);
                for (k, &c) in parts.channels.iter().enumerate() {
                    let c = c as usize;
                    for i in 0..n {
                        let v = if mono_out { 0.5 * (l[i] + r[i]) } else if k == 0 { l[i] } else { r[i] };
                        data[(off + i) * total + c] = T::from_sample(v);
                    }
                }
                off += n;
            }
            let period = frames.max(1) as f64 / rate as f64;
            let busy = start.elapsed().as_secs_f64() / period;
            let cpu = cpu0.zip(thread_cpu_ns()).map(|(a, b)| b.saturating_sub(a) as f64 * 1e-9 / period);
            watch.after(&stats.dropouts, frames, busy, cpu, missed, stats.overload.swap(false, Ordering::Relaxed));
        });
        restore_fp_mode(fp);
    }
}

fn input_callback<T>(mut writer: BridgeWriter, channel: u16, total: usize, stats: Arc<CpalStats>) -> impl FnMut(&[T], &cpal::InputCallbackInfo) + Send + 'static
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let mut mono = vec![0.0f32; 8192];
    move |data: &[T], info: &cpal::InputCallbackInfo| {
        no_alloc(|| {
            let ts = info.timestamp();
            stats.input_latency_ms.store(ts.callback.duration_since(ts.capture).as_secs_f32() * 1000.0);
            let frames = data.len() / total;
            let c = channel as usize;
            stats.inputs.add(data.iter().map(|s| <f32 as FromSample<T>>::from_sample_(*s)), total, 0);
            let mut off = 0;
            while off < frames {
                let n = (frames - off).min(mono.len());
                for i in 0..n {
                    mono[i] = <f32 as FromSample<T>>::from_sample_(data[(off + i) * total + c]);
                }
                writer.push(&mono[..n]);
                off += n;
            }
        });
    }
}

macro_rules! dispatch {
    ($fmt:expr, $f:ident, $($args:expr),*) => {
        match $fmt {
            SampleFormat::F32 => $f::<f32>($($args),*),
            SampleFormat::F64 => $f::<f64>($($args),*),
            SampleFormat::I32 => $f::<i32>($($args),*),
            SampleFormat::I24 => $f::<cpal::I24>($($args),*),
            SampleFormat::I16 => $f::<i16>($($args),*),
            SampleFormat::U16 => $f::<u16>($($args),*),
            other => Err(format!("unsupported sample format {other}")),
        }
    };
}

#[allow(clippy::too_many_arguments)]
fn build_output<T>(device: &cpal::Device, config: cpal::StreamConfig, parts: OutputParts, stats: Arc<CpalStats>, faults: FaultTx) -> Result<cpal::Stream, String>
where
    T: SizedSample + FromSample<f32>,
{
    let total = config.channels as usize;
    let rate = config.sample_rate;
    let cb = output_callback::<T>(parts, total, rate, stats.clone());
    device.build_output_stream::<T, _, _>(config, cb, on_error(faults, stats), Some(Duration::from_secs(3))).map_err(|e| e.to_string())
}

fn build_input<T>(device: &cpal::Device, config: cpal::StreamConfig, writer: BridgeWriter, channel: u16, stats: Arc<CpalStats>, faults: FaultTx) -> Result<cpal::Stream, String>
where
    T: SizedSample,
    f32: FromSample<T>,
{
    let total = config.channels as usize;
    let cb = input_callback::<T>(writer, channel, total, stats.clone());
    device.build_input_stream::<T, _, _>(config, cb, on_error(faults, stats), Some(Duration::from_secs(3))).map_err(|e| e.to_string())
}

pub(crate) struct CpalStreams {
    _input: Option<cpal::Stream>,
    _output: cpal::Stream,
    pub stats: Arc<CpalStats>,
}

pub(crate) struct InputSide<'a> {
    pub device: &'a cpal::Device,
    pub channel: u16,
    pub writer: BridgeWriter,
}

/// Builds and starts the streams. The input stream is created and started first so that drivers which
/// call both from one interrupt (ASIO) deliver input before output within each cycle.
pub(crate) fn start(
    output: &cpal::Device,
    input: Option<InputSide>,
    rate: u32,
    buffer: u32,
    parts: OutputParts,
    faults: FaultTx,
) -> Result<CpalStreams, String> {
    let stats = Arc::new(CpalStats::default());
    let max_out = parts.channels.iter().copied().max().unwrap_or(0) + 1;
    let (orange, och) = pick_config(output, false, rate, max_out)?;
    let ocfg = cpal::StreamConfig { channels: och, sample_rate: rate, buffer_size: cpal::BufferSize::Fixed(buffer) };

    let in_stream = match input {
        Some(side) => {
            let (irange, ich) = pick_config(side.device, true, rate, side.channel + 1)?;
            let icfg = cpal::StreamConfig { channels: ich, sample_rate: rate, buffer_size: cpal::BufferSize::Fixed(buffer) };
            let s = dispatch!(irange.sample_format(), build_input, side.device, icfg, side.writer, side.channel, stats.clone(), faults.clone())?;
            s.play().map_err(|e| e.to_string())?;
            Some(s)
        }
        None => None,
    };
    let out_stream = dispatch!(orange.sample_format(), build_output, output, ocfg, parts, stats.clone(), faults)?;
    out_stream.play().map_err(|e| e.to_string())?;
    Ok(CpalStreams { _input: in_stream, _output: out_stream, stats })
}
