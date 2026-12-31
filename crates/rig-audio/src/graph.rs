//! The audio-thread side: owns the blocks and processes one buffer at a time. Everything it receives
//! comes through a lock-free command queue; everything it lets go of goes back through a garbage queue.

use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Instant;

use crate::dsp::{sanitize, Limiter, Ramp};
use crate::meters::{Meters, MAX_SLOTS};
use crate::player::{Clip, PlayerMode, PlayerState};
use crate::probe::Probe;
use crate::slot::Slot;
use crate::tuner::TunerShared;
use rig_keys::{Event as KeyEvent, Keys, Patch, Place};

pub(crate) enum Command {
    Param { key: u32, index: u32, value: f32 },
    Enable { key: u32, on: bool },
    Trails { key: u32, on: bool },
    Chain(Box<ChainSwap>),
    InputGain(f32),
    Master(f32),
    Mute(bool),
    Probe(Box<Probe>),
    Player(PlayerCmd),
    Keys(Option<Box<Patch>>),
    KeyParam { layer: u32, index: u32, value: f32 },
    KeyPlace { layer: u32, place: Place },
}

pub(crate) enum PlayerCmd {
    Load(Box<Clip>),
    Unload,
    Play(bool),
    Seek(usize),
    Looping(bool),
    Mode(PlayerMode),
    GainDb(f32),
    StemLevels(crate::stem_player::Levels),
}

pub(crate) enum SwapEntry {
    New(Box<Slot>),
    Keep(u32),
    Taken,
}

pub(crate) struct ChainSwap {
    pub entries: Vec<SwapEntry>,
    pub slots: Vec<Box<Slot>>,
    pub immediate: bool,
    /// The keyboard patch that belongs to the new chain, when it changes along with it.
    pub keys: Option<Option<Box<Patch>>>,
}

#[allow(dead_code)]
pub(crate) enum Garbage {
    Slots(Vec<Box<Slot>>),
    Swap(Box<ChainSwap>),
    Clip(Box<Clip>),
    Patch(Box<Patch>),
}

pub(crate) struct GraphShared {
    pub meters: Meters,
    pub tuner: TunerShared,
    pub player_pos: std::sync::atomic::AtomicU64,
    pub player_playing: std::sync::atomic::AtomicBool,
}

impl Default for GraphShared {
    fn default() -> Self {
        GraphShared {
            meters: Meters::default(),
            tuner: TunerShared::default(),
            player_pos: Default::default(),
            player_playing: Default::default(),
        }
    }
}

pub struct Graph {
    sample_rate: f32,
    max_frames: usize,
    l: Vec<f32>,
    r: Vec<f32>,
    raw: Vec<f32>,
    slots: Vec<Box<Slot>>,
    pending: Option<Box<ChainSwap>>,
    duck: Ramp,
    input_gain: Ramp,
    master: Ramp,
    mute: Ramp,
    started: bool,
    player: PlayerState,
    probe: Option<Box<Probe>>,
    cmd_rx: rtrb::Consumer<Command>,
    garbage_tx: rtrb::Producer<Garbage>,
    probe_tx: rtrb::Producer<Box<Probe>>,
    tuner_tx: rtrb::Producer<f32>,
    shared: Arc<GraphShared>,
    meter_coeff: f32,
    in_ms: f32,
    out_ms: f32,
    limiter: Limiter,
    limit: bool,
    keys: Keys,
    note_rx: rtrb::Consumer<KeyEvent>,
}

pub(crate) struct GraphEnds {
    pub note_tx: rtrb::Producer<KeyEvent>,
    pub cmd_tx: rtrb::Producer<Command>,
    pub garbage_rx: rtrb::Consumer<Garbage>,
    pub probe_rx: rtrb::Consumer<Box<Probe>>,
    pub tuner_rx: rtrb::Consumer<f32>,
}

impl Graph {
    pub(crate) fn new(sample_rate: f32, max_frames: usize, shared: Arc<GraphShared>) -> (Graph, GraphEnds) {
        let (cmd_tx, cmd_rx) = rtrb::RingBuffer::new(4096);
        let (garbage_tx, garbage_rx) = rtrb::RingBuffer::new(256);
        let (note_tx, note_rx) = rtrb::RingBuffer::new(1024);
        let (probe_tx, probe_rx) = rtrb::RingBuffer::new(4);
        let (tuner_tx, tuner_rx) = rtrb::RingBuffer::new((sample_rate as usize).next_power_of_two());
        let ramp = (sample_rate * 0.01) as u32;
        shared.meters.budget_ns.store(max_frames as f32 / sample_rate * 1e9);
        let g = Graph {
            sample_rate,
            max_frames,
            l: vec![0.0; max_frames],
            r: vec![0.0; max_frames],
            raw: vec![0.0; max_frames],
            slots: Vec::with_capacity(MAX_SLOTS),
            pending: None,
            duck: Ramp::new(1.0, (sample_rate * 0.003) as u32),
            input_gain: Ramp::new(1.0, ramp),
            master: Ramp::new(1.0, ramp),
            mute: Ramp::new(1.0, (sample_rate * 0.005) as u32),
            started: false,
            player: PlayerState::new(sample_rate),
            probe: None,
            cmd_rx,
            garbage_tx,
            probe_tx,
            tuner_tx,
            shared,
            meter_coeff: 1.0 - (-(max_frames as f32) / (0.3 * sample_rate)).exp(),
            in_ms: 0.0,
            out_ms: 0.0,
            limiter: Limiter::new(sample_rate),
            limit: true,
            keys: Keys::default(),
            note_rx,
        };
        (g, GraphEnds { note_tx, cmd_tx, garbage_rx, probe_rx, tuner_rx })
    }

    pub fn sample_rate(&self) -> f32 {
        self.sample_rate
    }

    pub fn max_frames(&self) -> usize {
        self.max_frames
    }

    /// The master limiter (on by default; offline renders can measure the chain without it).
    pub fn set_limiter(&mut self, on: bool) {
        self.limit = on;
    }

    /// Processes mono `input` into `out_l`/`out_r` (all the same length, any length). Real-time safe.
    pub fn process(&mut self, input: &[f32], out_l: &mut [f32], out_r: &mut [f32]) {
        let start = Instant::now();
        let n = input.len().min(out_l.len()).min(out_r.len());
        let mut off = 0;
        while off < n {
            let k = (n - off).min(self.max_frames);
            self.process_chunk(&input[off..off + k], &mut out_l[off..off + k], &mut out_r[off..off + k]);
            off += k;
        }
        let m = &self.shared.meters;
        let ns = start.elapsed().as_nanos() as f32 * self.max_frames as f32 / n.max(1) as f32;
        let avg = m.callback_avg_ns.load();
        m.callback_avg_ns.store(avg + (ns - avg) * 0.05);
        m.callback_max_ns.fetch_max(ns);
        m.callbacks.fetch_add(1, Ordering::Relaxed);
    }

    fn trash(&mut self, g: Garbage) {
        if let Err(rtrb::PushError::Full(g)) = self.garbage_tx.push(g) {
            std::mem::forget(g);
            self.shared.meters.leaked.fetch_add(1, Ordering::Relaxed);
        }
    }

    fn find(&mut self, key: u32) -> Option<&mut Slot> {
        if let Some(i) = self.slots.iter().position(|s| s.key == key) {
            return Some(&mut self.slots[i]);
        }
        self.pending.as_mut()?.entries.iter_mut().find_map(|e| match e {
            SwapEntry::New(s) if s.key == key => Some(&mut **s),
            _ => None,
        })
    }

    fn commands(&mut self) {
        while let Ok(cmd) = self.cmd_rx.pop() {
            match cmd {
                Command::Param { key, index, value } => {
                    if let Some(s) = self.find(key) {
                        s.block.set_param(index as usize, value);
                    }
                }
                Command::Enable { key, on } => {
                    if let Some(s) = self.find(key) {
                        s.set_enabled(on);
                    }
                }
                Command::Trails { key, on } => {
                    if let Some(s) = self.find(key) {
                        s.set_trails(on);
                    }
                }
                Command::Chain(swap) => {
                    if self.pending.is_some() {
                        self.apply_pending();
                    }
                    let immediate = swap.immediate;
                    self.pending = Some(swap);
                    if immediate {
                        self.apply_pending();
                    } else {
                        self.duck.set(0.0);
                    }
                }
                Command::InputGain(g) if !self.started => self.input_gain.jump(g),
                Command::Master(g) if !self.started => self.master.jump(g),
                Command::InputGain(g) => self.input_gain.set(g),
                Command::Master(g) => self.master.set(g),
                Command::Mute(m) => self.mute.set(if m { 0.0 } else { 1.0 }),
                Command::Probe(p) => {
                    if let Some(old) = self.probe.replace(p) {
                        let _ = self.probe_tx.push(old);
                    }
                }
                Command::Player(p) => self.player_command(p),
                Command::Keys(patch) => self.swap_keys(patch),
                Command::KeyParam { layer, index, value } => self.keys.set_param(layer as usize, index as usize, value),
                Command::KeyPlace { layer, place } => self.keys.set_place(layer as usize, place),
            }
        }
        while let Ok(e) = self.note_rx.pop() {
            self.keys.event(e);
        }
        if let Some(p) = self.keys.take_done() {
            self.trash(Garbage::Patch(p));
        }
    }

    fn swap_keys(&mut self, patch: Option<Box<Patch>>) {
        for p in self.keys.swap(patch).into_iter().flatten() {
            self.trash(Garbage::Patch(p));
        }
    }

    fn player_command(&mut self, p: PlayerCmd) {
        match p {
            PlayerCmd::Load(clip) => {
                self.player.pos = 0;
                if let Some(old) = self.player.clip.replace(clip) {
                    self.trash(Garbage::Clip(old));
                }
            }
            PlayerCmd::Unload => {
                self.player.playing = false;
                if let Some(old) = self.player.clip.take() {
                    self.trash(Garbage::Clip(old));
                }
            }
            PlayerCmd::Play(on) => self.player.playing = on && self.player.clip.is_some(),
            PlayerCmd::Seek(pos) => self.player.pos = pos,
            PlayerCmd::Looping(on) => self.player.looping = on,
            PlayerCmd::Mode(m) => self.player.mode = m,
            PlayerCmd::StemLevels(levels) => {
                if let Some(stems) = self.player.clip.as_mut().and_then(|clip| clip.stems.as_mut()) { stems.set_levels(levels); }
            }
            PlayerCmd::GainDb(db) if !self.started => self.player.gain.jump(crate::dsp::db_to_gain(db)),
            PlayerCmd::GainDb(db) => self.player.set_gain_db(db),
        }
    }

    fn apply_pending(&mut self) {
        let Some(mut swap) = self.pending.take() else { return };
        if let Some(patch) = swap.keys.take() {
            self.swap_keys(patch);
        }
        let mut next = std::mem::take(&mut swap.slots);
        for e in swap.entries.iter_mut() {
            match std::mem::replace(e, SwapEntry::Taken) {
                SwapEntry::New(s) => {
                    if next.len() < next.capacity() {
                        next.push(s);
                    } else {
                        std::mem::forget(s);
                    }
                }
                SwapEntry::Keep(key) => {
                    if let Some(i) = self.slots.iter().position(|s| s.key == key) {
                        let s = self.slots.swap_remove(i);
                        if next.len() < next.capacity() {
                            next.push(s);
                        } else {
                            std::mem::forget(s);
                        }
                    }
                }
                SwapEntry::Taken => {}
            }
        }
        let old = std::mem::replace(&mut self.slots, next);
        self.trash(Garbage::Slots(old));
        self.trash(Garbage::Swap(swap));
        let m = &self.shared.meters;
        for (i, s) in self.slots.iter().enumerate() {
            m.blocks[i].key.store(s.key, Ordering::Relaxed);
            m.blocks[i].avg_ns.store(0.0);
        }
        m.block_count.store(self.slots.len() as u32, Ordering::Relaxed);
        self.duck.set(1.0);
    }

    fn process_chunk(&mut self, input: &[f32], out_l: &mut [f32], out_r: &mut [f32]) {
        self.commands();
        self.started = true;
        let n = input.len();
        let shared = self.shared.clone();
        let m = &shared.meters;
        self.raw[..n].copy_from_slice(input);
        sanitize(&mut self.raw[..n]);
        m.input.update(&self.raw[..n], None, 0.999, self.meter_coeff, &mut self.in_ms);
        if shared.tuner.enabled.load(Ordering::Relaxed) {
            if let Ok(mut chunk) = self.tuner_tx.write_chunk_uninit(n.min(self.tuner_tx.slots())) {
                let k = chunk.len();
                let (a, b) = chunk.as_mut_slices();
                let split = a.len();
                for (d, s) in a.iter_mut().zip(&self.raw[..split]) {
                    d.write(*s);
                }
                for (d, s) in b.iter_mut().zip(&self.raw[split..k]) {
                    d.write(*s);
                }
                unsafe { chunk.commit_all() };
            }
        }

        let (l, r) = (&mut self.l[..n], &mut self.r[..n]);
        let mut stereo = self.keys.active();
        if stereo {
            self.keys.render(l, r);
        } else {
            if self.player.active(PlayerMode::ChainInput) {
                self.player.render(l, None, false);
            } else {
                l.copy_from_slice(&self.raw[..n]);
            }
            self.input_gain.apply(l);
        }

        for (i, slot) in self.slots.iter_mut().enumerate() {
            let t = Instant::now();
            stereo = slot.process(l, r, stereo);
            let bad = sanitize(l) | (stereo && sanitize(r));
            if bad {
                m.non_finite.fetch_add(1, Ordering::Relaxed);
            }
            let ns = t.elapsed().as_nanos() as f32 * self.max_frames as f32 / n as f32;
            let bm = &m.blocks[i];
            let avg = bm.avg_ns.load();
            bm.avg_ns.store(avg + (ns - avg) * 0.05);
            bm.max_ns.fetch_max(ns);
        }
        if !stereo {
            r.copy_from_slice(l);
        }

        for i in 0..n {
            let g = self.duck.next() * self.master.next() * self.mute.next();
            l[i] *= g;
            r[i] *= g;
        }
        out_l.copy_from_slice(l);
        out_r.copy_from_slice(r);
        if self.pending.is_some() && !self.duck.moving() && self.duck.value <= 0.0 {
            self.apply_pending();
        }
        if self.player.active(PlayerMode::Backing) {
            self.player.render(out_l, Some(out_r), true);
        }
        shared.player_pos.store(self.player.pos as u64, Ordering::Relaxed);
        shared.player_playing.store(self.player.playing, Ordering::Relaxed);

        if let Some(p) = self.probe.as_mut() {
            p.run(&self.raw[..n], out_l, out_r);
            if p.done() {
                let p = self.probe.take().unwrap();
                if let Err(rtrb::PushError::Full(p)) = self.probe_tx.push(p) {
                    std::mem::forget(p);
                }
            }
        }

        let bad = sanitize(out_l) | sanitize(out_r);
        if bad {
            m.non_finite.fetch_add(1, Ordering::Relaxed);
        }
        let mut over = false;
        for (a, b) in out_l.iter_mut().zip(out_r.iter_mut()) {
            let peak = a.abs().max(b.abs());
            over |= peak >= 1.0;
            let g = if self.limit { self.limiter.gain(peak) } else { 1.0 };
            *a = (*a * g).clamp(-1.0, 1.0);
            *b = (*b * g).clamp(-1.0, 1.0);
        }
        if over {
            m.output.mark_clip();
        }
        m.output.update(out_l, Some(out_r), f32::INFINITY, self.meter_coeff, &mut self.out_ms);
    }
}

impl Drop for Graph {
    fn drop(&mut self) {
        self.commands();
        self.apply_pending();
    }
}
