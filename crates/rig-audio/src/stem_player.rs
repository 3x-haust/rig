//! Bounded read-ahead for synchronized separator tracks. Only the worker touches disk.
use crate::dsp::Ramp;
use crate::stems::{reader, TRACKS};
use rtrb::{Consumer, Producer, RingBuffer};
use std::path::Path;
use std::sync::{
    atomic::{AtomicBool, AtomicUsize, Ordering},
    Arc,
};
use std::thread;
use std::time::Duration;

const FRAMES: usize = 1024;
const BUFFERS: usize = 8;
const CHANNELS: usize = TRACKS.len() * 2;
const RATE: f64 = 44100.;
pub type Levels = [f32; TRACKS.len()];

struct Packet {
    start: usize,
    len: usize,
    data: Vec<[f32; CHANNELS]>,
}

impl Packet {
    fn new() -> Self {
        Self {
            start: 0,
            len: 0,
            data: vec![[0.; CHANNELS]; FRAMES],
        }
    }
}

pub(crate) struct Stream {
    current: Box<Packet>,
    ready: Consumer<Box<Packet>>,
    recycle: Producer<Box<Packet>>,
    seek: Arc<AtomicUsize>,
    finished: Arc<AtomicBool>,
    worker: Option<thread::JoinHandle<()>>,
    next: usize,
    frames: usize,
    levels: [Ramp; TRACKS.len()],
}

impl Stream {
    pub fn open(
        dir: &Path,
        start: f64,
        end: f64,
        rate: f32,
        levels: Levels,
    ) -> Result<Self, String> {
        if !start.is_finite() || !end.is_finite() || start < 0. || end <= start || rate < 8000. {
            return Err("믹서 재생 구간을 확인해 주세요".into());
        }
        let mut readers = TRACKS
            .iter()
            .map(|name| reader(&dir.join(format!("{name}.wav"))))
            .collect::<Result<Vec<_>, _>>()?;
        let total = readers[0].duration();
        if readers.iter().any(|r| r.duration() != total) || end > total as f64 / RATE + 0.02 {
            return Err("트랙 길이가 맞지 않아요".into());
        }
        let first = (start * RATE).round() as usize;
        let limit = ((end * RATE).round() as usize).min(total as usize);
        if first >= limit {
            return Err("빈 재생 구간이에요".into());
        }
        let ratio = RATE / rate as f64;
        let frames = ((limit - first) as f64 / ratio).ceil() as usize;
        let mut scratch = vec![[0f32; 2]; (FRAMES as f64 * ratio).ceil() as usize + 2];
        let mut fill = move |p: &mut Packet, pos: usize| -> Result<(), String> {
            p.start = pos;
            p.len = (frames - pos).min(FRAMES);
            let base = (pos as f64 * ratio).floor() as usize;
            let last =
                (((pos + p.len - 1) as f64 * ratio).floor() as usize + 1).min(limit - first - 1);
            let count = last - base + 1;
            for (track, r) in readers.iter_mut().enumerate() {
                r.seek((first + base) as u32).map_err(|e| e.to_string())?;
                let mut samples = r.samples::<f32>();
                for pair in &mut scratch[..count] {
                    for x in pair {
                        *x = samples
                            .next()
                            .ok_or("트랙이 너무 짧아요")?
                            .map_err(|e| e.to_string())?;
                    }
                }
                for (i, frame) in p.data[..p.len].iter_mut().enumerate() {
                    let src = (pos + i) as f64 * ratio;
                    let idx = src.floor() as usize - base;
                    let frac = src.fract() as f32;
                    for ch in 0..2 {
                        let a = scratch[idx][ch];
                        frame[2 * track + ch] =
                            a + (scratch[(idx + 1).min(count - 1)][ch] - a) * frac;
                    }
                }
            }
            Ok(())
        };
        let mut current = Box::new(Packet::new());
        fill(&mut current, 0)?;
        let (mut send, ready) = RingBuffer::new(BUFFERS);
        let (mut recycle, mut free) = RingBuffer::new(BUFFERS);
        for _ in 0..BUFFERS {
            let _ = recycle.push(Box::new(Packet::new()));
        }
        let seek = Arc::new(AtomicUsize::new(usize::MAX));
        let finished = Arc::new(AtomicBool::new(false));
        let (jump, stop) = (seek.clone(), finished.clone());
        let mut pos = current.len % frames;
        let worker = thread::Builder::new()
            .name("rig-stem-reader".into())
            .spawn(move || {
                while !stop.load(Ordering::Acquire) {
                    let Ok(mut packet) = free.pop() else {
                        thread::park_timeout(Duration::from_millis(8));
                        continue;
                    };
                    let wanted = jump.swap(usize::MAX, Ordering::AcqRel);
                    if wanted < frames {
                        pos = wanted;
                    }
                    if fill(&mut packet, pos).is_err() {
                        break;
                    }
                    pos = (pos + packet.len) % frames;
                    if send.push(packet).is_err() {
                        break;
                    }
                }
                stop.store(true, Ordering::Release);
            })
            .map_err(|e| e.to_string())?;
        Ok(Self {
            current,
            ready,
            recycle,
            seek,
            finished,
            worker: Some(worker),
            next: 0,
            frames,
            levels: levels.map(|v| Ramp::new(v, (rate * 0.005) as u32)),
        })
    }
    pub fn len(&self) -> usize {
        self.frames
    }
    pub fn failed(&self) -> bool {
        self.finished.load(Ordering::Relaxed)
    }
    pub fn set_levels(&mut self, values: Levels) {
        for (ramp, v) in self.levels.iter_mut().zip(values) {
            ramp.set(v);
        }
    }
    pub fn sample(&mut self, pos: usize) -> Option<(f32, f32)> {
        if pos != self.next {
            self.seek.store(pos, Ordering::Release);
            self.next = pos;
        }
        while pos < self.current.start || pos >= self.current.start + self.current.len {
            let packet = self.ready.pop().ok()?;
            // One recycled slot is guaranteed for each packet removed from the ready queue.
            let old = std::mem::replace(&mut self.current, packet);
            let returned = self.recycle.push(old);
            debug_assert!(returned.is_ok());
        }
        self.next = if pos + 1 == self.frames { 0 } else { pos + 1 };
        let data = &self.current.data[pos - self.current.start];
        let mut pair = (0., 0.);
        for (ramp, samples) in self.levels.iter_mut().zip(data.chunks_exact(2)) {
            let g = ramp.next();
            pair.0 += samples[0] * g;
            pair.1 += samples[1] * g;
        }
        Some(pair)
    }
}

impl Drop for Stream {
    fn drop(&mut self) {
        self.finished.store(true, Ordering::Release);
        if let Some(w) = self.worker.take() {
            w.thread().unpark();
            let _ = w.join();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn synchronized_gain_changes_seek_and_loop_without_loading_again() {
        let dir = tempfile::tempdir().unwrap();
        for (i, name) in TRACKS.iter().enumerate() {
            let left: Vec<_> = (0..12000)
                .map(|j| i as f32 * 0.002 + j as f32 / 120000.)
                .collect();
            let right: Vec<_> = left.iter().map(|x| -*x).collect();
            crate::offline::write_wav(
                &dir.path().join(format!("{name}.wav")),
                44100,
                &left,
                Some(&right),
            )
            .unwrap();
        }
        let mut only = [0.; 11];
        only[3] = 1.;
        let mut stream = Stream::open(dir.path(), 0., 0.25, 48000., only).unwrap();
        let sample = |stream: &mut Stream, pos| {
            let deadline = std::time::Instant::now() + Duration::from_secs(3);
            loop {
                if let Some(v) = stream.sample(pos) {
                    break v;
                }
                assert!(std::time::Instant::now() < deadline);
                thread::sleep(Duration::from_millis(1));
            }
        };
        for pos in 0..4800 {
            let (l, r) = sample(&mut stream, pos);
            assert!((l - (0.006 + pos as f32 * 44100. / 48000. / 120000.)).abs() < 1e-5);
            assert!((l + r).abs() < 1e-6);
        }
        stream.set_levels([0.; 11]);
        for pos in 4800..5100 {
            sample(&mut stream, pos);
        }
        assert_eq!(sample(&mut stream, 5100), (0., 0.));
        only[3] = 0.;
        only[2] = 0.5;
        stream.set_levels(only);
        for pos in 10500..12000 {
            sample(&mut stream, pos);
        }
        assert!((sample(&mut stream, 0).0 - 0.002).abs() < 1e-6);
        assert!(
            (sample(&mut stream, 1450).0 - (0.004 + 1450. * 44100. / 48000. / 120000.) * 0.5).abs()
                < 1e-5
        );
    }
}
