//! macOS: device latency properties and a duplex backend that runs input and output in one HAL IOProc
//! (no ring between them), used when input and output are the same device.

use std::ffi::c_void;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::meters::{DropoutCounters, DropoutWatch, InputPeaks};

use serde::Serialize;

use crate::graph::Graph;
use crate::rt::{flush_denormals, no_alloc, restore_fp_mode, thread_cpu_ns};

type AudioObjectID = u32;
type OSStatus = i32;

const fn fourcc(s: &[u8; 4]) -> u32 {
    ((s[0] as u32) << 24) | ((s[1] as u32) << 16) | ((s[2] as u32) << 8) | s[3] as u32
}

const SYSTEM_OBJECT: AudioObjectID = 1;
const SCOPE_GLOBAL: u32 = fourcc(b"glob");
const SCOPE_INPUT: u32 = fourcc(b"inpt");
const SCOPE_OUTPUT: u32 = fourcc(b"outp");
const TRANSLATE_UID: u32 = fourcc(b"uidd");
const STREAM_CONFIGURATION: u32 = fourcc(b"slay");
const BUFFER_FRAME_SIZE: u32 = fourcc(b"fsiz");
const NOMINAL_SAMPLE_RATE: u32 = fourcc(b"nsrt");
const LATENCY: u32 = fourcc(b"ltnc");
const SAFETY_OFFSET: u32 = fourcc(b"saft");
const STREAMS: u32 = fourcc(b"stm#");
const IS_ALIVE: u32 = fourcc(b"livn");
const IO_THREAD_WORKGROUP: u32 = fourcc(b"oswg");
const VIRTUAL_FORMAT: u32 = fourcc(b"sfmt");
const FORMAT_LPCM: u32 = fourcc(b"lpcm");
const FLAG_FLOAT: u32 = 1;
const FLAG_NON_INTERLEAVED: u32 = 1 << 5;

#[repr(C)]
struct Address {
    selector: u32,
    scope: u32,
    element: u32,
}

#[repr(C)]
struct AudioBuffer {
    channels: u32,
    bytes: u32,
    data: *mut c_void,
}

#[repr(C)]
struct AudioBufferList {
    count: u32,
    buffers: [AudioBuffer; 1],
}

#[repr(C)]
struct SmpteTime {
    subframes: i16,
    subframe_divisor: i16,
    counter: u32,
    kind: u32,
    flags: u32,
    hours: i16,
    minutes: i16,
    seconds: i16,
    frames: i16,
}

#[repr(C)]
struct AudioTimeStamp {
    sample_time: f64,
    host_time: u64,
    rate_scalar: f64,
    word_clock_time: u64,
    smpte: SmpteTime,
    flags: u32,
    reserved: u32,
}

#[repr(C)]
#[derive(Default)]
struct Asbd {
    sample_rate: f64,
    format_id: u32,
    format_flags: u32,
    bytes_per_packet: u32,
    frames_per_packet: u32,
    bytes_per_frame: u32,
    channels_per_frame: u32,
    bits_per_channel: u32,
    reserved: u32,
}

type IoProc = unsafe extern "C" fn(
    AudioObjectID,
    *const AudioTimeStamp,
    *const AudioBufferList,
    *const AudioTimeStamp,
    *mut AudioBufferList,
    *const AudioTimeStamp,
    *mut c_void,
) -> OSStatus;
type IoProcId = Option<IoProc>;

#[link(name = "CoreAudio", kind = "framework")]
extern "C" {
    fn AudioObjectGetPropertyDataSize(id: AudioObjectID, addr: *const Address, qsize: u32, q: *const c_void, size: *mut u32) -> OSStatus;
    fn AudioObjectGetPropertyData(id: AudioObjectID, addr: *const Address, qsize: u32, q: *const c_void, size: *mut u32, data: *mut c_void) -> OSStatus;
    fn AudioObjectSetPropertyData(id: AudioObjectID, addr: *const Address, qsize: u32, q: *const c_void, size: u32, data: *const c_void) -> OSStatus;
    fn AudioDeviceCreateIOProcID(dev: AudioObjectID, proc_: IoProc, client: *mut c_void, out: *mut IoProcId) -> OSStatus;
    fn AudioDeviceDestroyIOProcID(dev: AudioObjectID, id: IoProcId) -> OSStatus;
    fn AudioDeviceStart(dev: AudioObjectID, id: IoProcId) -> OSStatus;
    fn AudioDeviceStop(dev: AudioObjectID, id: IoProcId) -> OSStatus;
}

#[link(name = "CoreFoundation", kind = "framework")]
extern "C" {
    fn CFStringCreateWithBytes(alloc: *const c_void, bytes: *const u8, len: isize, encoding: u32, external: u8) -> *const c_void;
    fn CFRelease(cf: *const c_void);
}

extern "C" {
    fn os_workgroup_join(wg: *mut c_void, token: *mut JoinToken) -> i32;
    fn os_workgroup_leave(wg: *mut c_void, token: *mut JoinToken);
    fn os_release(object: *mut c_void);
}

#[repr(C)]
struct JoinToken {
    sig: u32,
    opaque: [u8; 36],
}

const EALREADY: i32 = 37;

/// The device's IO-thread audio workgroup (`kAudioDevicePropertyIOThreadOSWorkgroup`).
pub(crate) struct Workgroup(*mut c_void);

unsafe impl Send for Workgroup {}

impl Workgroup {
    pub fn of(dev: AudioObjectID) -> Option<Workgroup> {
        let mut wg: *mut c_void = std::ptr::null_mut();
        let mut size = std::mem::size_of::<*mut c_void>() as u32;
        let st = unsafe { AudioObjectGetPropertyData(dev, &addr(IO_THREAD_WORKGROUP, SCOPE_GLOBAL), 0, std::ptr::null(), &mut size, &mut wg as *mut _ as *mut c_void) };
        (st == 0 && !wg.is_null()).then_some(Workgroup(wg))
    }

    /// On the IO thread: whether it already is in the workgroup (the HAL joins its own IO threads).
    pub fn is_member(&self) -> Option<bool> {
        let mut token = JoinToken { sig: 0, opaque: [0; 36] };
        match unsafe { os_workgroup_join(self.0, &mut token) } {
            0 => {
                unsafe { os_workgroup_leave(self.0, &mut token) };
                Some(false)
            }
            EALREADY => Some(true),
            _ => None,
        }
    }
}

impl Drop for Workgroup {
    fn drop(&mut self) {
        unsafe { os_release(self.0) };
    }
}

fn addr(selector: u32, scope: u32) -> Address {
    Address { selector, scope, element: 0 }
}

fn get<T: Default>(id: AudioObjectID, selector: u32, scope: u32) -> Option<T> {
    let mut v = T::default();
    let mut size = std::mem::size_of::<T>() as u32;
    let st = unsafe { AudioObjectGetPropertyData(id, &addr(selector, scope), 0, std::ptr::null(), &mut size, &mut v as *mut T as *mut c_void) };
    (st == 0).then_some(v)
}

fn set<T>(id: AudioObjectID, selector: u32, scope: u32, v: &T) -> Result<(), String> {
    let st = unsafe { AudioObjectSetPropertyData(id, &addr(selector, scope), 0, std::ptr::null(), std::mem::size_of::<T>() as u32, v as *const T as *const c_void) };
    if st == 0 {
        Ok(())
    } else {
        Err(format!("CoreAudio property '{}' set failed ({st})", String::from_utf8_lossy(&selector.to_be_bytes())))
    }
}

fn get_vec<T: Copy + Default>(id: AudioObjectID, selector: u32, scope: u32) -> Vec<T> {
    let mut size = 0u32;
    let a = addr(selector, scope);
    if unsafe { AudioObjectGetPropertyDataSize(id, &a, 0, std::ptr::null(), &mut size) } != 0 || size == 0 {
        return Vec::new();
    }
    let mut v = vec![T::default(); size as usize / std::mem::size_of::<T>()];
    if unsafe { AudioObjectGetPropertyData(id, &a, 0, std::ptr::null(), &mut size, v.as_mut_ptr() as *mut c_void) } != 0 {
        return Vec::new();
    }
    v.truncate(size as usize / std::mem::size_of::<T>());
    v
}

/// AudioDeviceID for a CoreAudio device UID (cpal's device id is `coreaudio:<UID>`).
pub(crate) fn device_from_uid(uid: &str) -> Option<AudioObjectID> {
    let uid = uid.strip_prefix("coreaudio:").unwrap_or(uid);
    unsafe {
        let s = CFStringCreateWithBytes(std::ptr::null(), uid.as_ptr(), uid.len() as isize, 0x0800_0100, 0);
        if s.is_null() {
            return None;
        }
        let mut dev: AudioObjectID = 0;
        let mut size = 4u32;
        let st = AudioObjectGetPropertyData(
            SYSTEM_OBJECT,
            &addr(TRANSLATE_UID, SCOPE_GLOBAL),
            std::mem::size_of::<*const c_void>() as u32,
            &s as *const *const c_void as *const c_void,
            &mut size,
            &mut dev as *mut u32 as *mut c_void,
        );
        CFRelease(s);
        (st == 0 && dev != 0).then_some(dev)
    }
}

pub(crate) fn is_alive(dev: AudioObjectID) -> bool {
    get::<u32>(dev, IS_ALIVE, SCOPE_GLOBAL).is_some_and(|v| v != 0)
}

pub(crate) fn nominal_rate(dev: AudioObjectID) -> Option<f64> {
    get::<f64>(dev, NOMINAL_SAMPLE_RATE, SCOPE_GLOBAL)
}

/// Channel count of each stream in a direction.
fn stream_channels(dev: AudioObjectID, scope: u32) -> Vec<u32> {
    let raw: Vec<u32> = get_vec(dev, STREAM_CONFIGURATION, scope);
    let Some(&count) = raw.first() else { return Vec::new() };
    let words_per_buffer = std::mem::size_of::<AudioBuffer>() / 4;
    let base = std::mem::size_of::<usize>() / 4;
    (0..count as usize).filter_map(|i| raw.get(base + i * words_per_buffer).copied()).collect()
}

fn streams_are_f32(dev: AudioObjectID, scope: u32) -> bool {
    let streams: Vec<u32> = get_vec(dev, STREAMS, scope);
    streams.iter().all(|&s| {
        get::<Asbd>(s, VIRTUAL_FORMAT, SCOPE_GLOBAL).is_some_and(|f| {
            f.format_id == FORMAT_LPCM && f.format_flags & FLAG_FLOAT != 0 && f.bits_per_channel == 32 && f.format_flags & FLAG_NON_INTERLEAVED == 0
        })
    })
}

#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectionLatency {
    pub buffer_frames: u32,
    pub device_frames: u32,
    pub safety_offset_frames: u32,
    pub stream_frames: u32,
}

impl DirectionLatency {
    pub fn extra_frames(&self) -> u32 {
        self.device_frames + self.safety_offset_frames + self.stream_frames
    }
}

pub(crate) fn latency(dev: AudioObjectID, input: bool) -> Option<DirectionLatency> {
    let scope = if input { SCOPE_INPUT } else { SCOPE_OUTPUT };
    let streams: Vec<u32> = get_vec(dev, STREAMS, scope);
    let stream = streams.first().and_then(|&s| get::<u32>(s, LATENCY, SCOPE_GLOBAL)).unwrap_or(0);
    Some(DirectionLatency {
        buffer_frames: get::<u32>(dev, BUFFER_FRAME_SIZE, SCOPE_GLOBAL)?,
        device_frames: get::<u32>(dev, LATENCY, scope).unwrap_or(0),
        safety_offset_frames: get::<u32>(dev, SAFETY_OFFSET, scope).unwrap_or(0),
        stream_frames: stream,
    })
}

pub(crate) fn set_sample_rate(dev: AudioObjectID, rate: f64) -> Result<(), String> {
    if nominal_rate(dev).is_some_and(|r| (r - rate).abs() < 0.5) {
        return Ok(());
    }
    set(dev, NOMINAL_SAMPLE_RATE, SCOPE_GLOBAL, &rate)?;
    let start = Instant::now();
    while start.elapsed() < Duration::from_secs(2) {
        if nominal_rate(dev).is_some_and(|r| (r - rate).abs() < 0.5) {
            return Ok(());
        }
        std::thread::sleep(Duration::from_millis(10));
    }
    Err(format!("device did not switch to {rate} Hz"))
}

#[derive(Default)]
pub(crate) struct DuplexStats {
    pub dropouts: DropoutCounters,
    pub callbacks: AtomicU64,
    pub inputs: InputPeaks,
}

struct Route {
    buffer: usize,
    channel: usize,
    stride: usize,
}

fn route(channels: &[u32], index: u16) -> Option<Route> {
    let mut base = 0usize;
    for (b, &n) in channels.iter().enumerate() {
        let n = n as usize;
        if (index as usize) < base + n {
            return Some(Route { buffer: b, channel: index as usize - base, stride: n });
        }
        base += n;
    }
    None
}

struct DuplexState {
    graph: Graph,
    input: Option<Route>,
    outputs: Vec<Route>,
    mono: Vec<f32>,
    l: Vec<f32>,
    r: Vec<f32>,
    last: Option<(f64, usize)>,
    rate: f64,
    watch: DropoutWatch,
    stats: Arc<DuplexStats>,
    workgroup: Option<Workgroup>,
}

impl DuplexState {
    unsafe fn run(&mut self, inp: *const AudioBufferList, out: *mut AudioBufferList, out_time: *const AudioTimeStamp) {
        let out_bufs: &mut [AudioBuffer] = if out.is_null() {
            &mut []
        } else {
            std::slice::from_raw_parts_mut((*out).buffers.as_mut_ptr(), (*out).count as usize)
        };
        let in_bufs: &[AudioBuffer] = if inp.is_null() { &[] } else { std::slice::from_raw_parts((*inp).buffers.as_ptr(), (*inp).count as usize) };
        let frames = match self.outputs.first() {
            Some(r) => out_bufs.get(r.buffer).map_or(0, |b| b.bytes as usize / 4 / r.stride),
            None => 0,
        };
        for b in out_bufs.iter_mut() {
            if !b.data.is_null() {
                std::ptr::write_bytes(b.data as *mut u8, 0, b.bytes as usize);
            }
        }
        if frames == 0 {
            return;
        }
        let start = Instant::now();
        let cpu0 = thread_cpu_ns();
        if let Some(wg) = self.workgroup.as_ref().filter(|_| self.last.is_none()) {
            self.stats.dropouts.workgroup.store(wg.is_member().map_or(-1, i32::from), Ordering::Relaxed);
        }
        let mut missed = false;
        if !out_time.is_null() {
            let t = (*out_time).sample_time;
            missed = self.last.is_some_and(|(prev, n)| (t - prev - n as f64).abs() > 0.5);
            self.last = Some((t, frames));
        }
        self.stats.callbacks.fetch_add(1, Ordering::Relaxed);
        if self.input.is_some() {
            let mut first = 0;
            for b in in_bufs {
                let n = b.channels as usize;
                if n > 0 && !b.data.is_null() {
                    let src = std::slice::from_raw_parts(b.data as *const f32, b.bytes as usize / 4);
                    self.stats.inputs.add(src.iter().copied(), n, first);
                }
                first += n;
            }
        }
        let mut off = 0;
        while off < frames {
            let n = (frames - off).min(self.mono.len());
            let mono = &mut self.mono[..n];
            match self.input.as_ref().and_then(|r| in_bufs.get(r.buffer).map(|b| (r, b))) {
                Some((r, b)) if !b.data.is_null() && b.bytes as usize / 4 / r.stride >= off + n => {
                    let src = std::slice::from_raw_parts(b.data as *const f32, b.bytes as usize / 4);
                    for (i, m) in mono.iter_mut().enumerate() {
                        *m = src[(off + i) * r.stride + r.channel];
                    }
                }
                _ => mono.fill(0.0),
            }
            let (l, r) = (&mut self.l[..n], &mut self.r[..n]);
            self.graph.process(mono, l, r);
            let mono_out = self.outputs.len() == 1;
            for (k, route) in self.outputs.iter().enumerate() {
                let Some(b) = out_bufs.get(route.buffer) else { continue };
                if b.data.is_null() || b.bytes as usize / 4 / route.stride < off + n {
                    continue;
                }
                let dst = std::slice::from_raw_parts_mut(b.data as *mut f32, b.bytes as usize / 4);
                let src = if k == 0 { &*l } else { &*r };
                for i in 0..n {
                    let v = if mono_out { 0.5 * (l[i] + r[i]) } else { src[i] };
                    dst[(off + i) * route.stride + route.channel] = v;
                }
            }
            off += n;
        }
        let period = frames as f64 / self.rate;
        let busy = start.elapsed().as_secs_f64() / period;
        let cpu = cpu0.zip(thread_cpu_ns()).map(|(a, b)| b.saturating_sub(a) as f64 * 1e-9 / period);
        self.watch.after(&self.stats.dropouts, frames, busy, cpu, missed, false);
    }
}

unsafe extern "C" fn io_proc(
    _dev: AudioObjectID,
    _now: *const AudioTimeStamp,
    input: *const AudioBufferList,
    _input_time: *const AudioTimeStamp,
    output: *mut AudioBufferList,
    output_time: *const AudioTimeStamp,
    client: *mut c_void,
) -> OSStatus {
    let st = &mut *(client as *mut DuplexState);
    let fp = flush_denormals();
    no_alloc(|| st.run(input, output, output_time));
    restore_fp_mode(fp);
    0
}

/// A running HAL IOProc on one device. Dropping it stops the device and frees the graph on the dropping thread.
pub(crate) struct Duplex {
    dev: AudioObjectID,
    proc_id: IoProcId,
    state: *mut DuplexState,
    pub stats: Arc<DuplexStats>,
}

unsafe impl Send for Duplex {}

impl Duplex {
    /// Starts the IOProc; on failure the graph is handed back so the caller can fall back to other streams.
    pub fn start(dev: AudioObjectID, rate: u32, buffer: u32, graph: Graph, input: Option<u16>, outputs: &[u16]) -> Result<Duplex, (String, Graph)> {
        let prepared = Self::prepare(dev, rate, buffer, input, outputs);
        let (input, outputs) = match prepared {
            Ok(v) => v,
            Err(e) => return Err((e, graph)),
        };
        let cap = (buffer as usize).max(graph.max_frames()).max(4096);
        let stats = Arc::new(DuplexStats::default());
        let state = Box::into_raw(Box::new(DuplexState {
            graph,
            input,
            outputs,
            mono: vec![0.0; cap],
            l: vec![0.0; cap],
            r: vec![0.0; cap],
            last: None,
            rate: rate as f64,
            watch: DropoutWatch::new(rate),
            stats: stats.clone(),
            workgroup: Workgroup::of(dev),
        }));
        let mut proc_id: IoProcId = None;
        let st = unsafe { AudioDeviceCreateIOProcID(dev, io_proc, state as *mut c_void, &mut proc_id) };
        if st != 0 || proc_id.is_none() {
            let s = unsafe { Box::from_raw(state) };
            return Err((format!("AudioDeviceCreateIOProcID failed ({st})"), s.graph));
        }
        let st = unsafe { AudioDeviceStart(dev, proc_id) };
        if st != 0 {
            unsafe { AudioDeviceDestroyIOProcID(dev, proc_id) };
            let s = unsafe { Box::from_raw(state) };
            return Err((format!("AudioDeviceStart failed ({st})"), s.graph));
        }
        Ok(Duplex { dev, proc_id, state, stats })
    }

    fn prepare(dev: AudioObjectID, rate: u32, buffer: u32, input: Option<u16>, outputs: &[u16]) -> Result<(Option<Route>, Vec<Route>), String> {
        let in_ch = stream_channels(dev, SCOPE_INPUT);
        let out_ch = stream_channels(dev, SCOPE_OUTPUT);
        if !streams_are_f32(dev, SCOPE_INPUT) || !streams_are_f32(dev, SCOPE_OUTPUT) {
            return Err("device streams are not interleaved 32-bit float".into());
        }
        let input = match input {
            Some(c) => Some(route(&in_ch, c).ok_or_else(|| format!("input channel {} does not exist", c + 1))?),
            None => None,
        };
        let outputs = outputs
            .iter()
            .map(|&c| route(&out_ch, c).ok_or_else(|| format!("output channel {} does not exist", c + 1)))
            .collect::<Result<Vec<_>, _>>()?;
        if outputs.is_empty() {
            return Err("no output channels".into());
        }
        set_sample_rate(dev, rate as f64)?;
        set(dev, BUFFER_FRAME_SIZE, SCOPE_GLOBAL, &buffer)?;
        Ok((input, outputs))
    }
}

impl Drop for Duplex {
    fn drop(&mut self) {
        unsafe {
            AudioDeviceStop(self.dev, self.proc_id);
            AudioDeviceDestroyIOProcID(self.dev, self.proc_id);
            drop(Box::from_raw(self.state));
        }
    }
}
