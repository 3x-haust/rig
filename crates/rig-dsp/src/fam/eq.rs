use super::{channels, clamp_param, mono_out, Width};
use crate::block::{Block, Buffers};
use crate::dsp::{Biquad, Kind, Smooth};
use crate::registry::{choice, lin, log, FamilyInfo, ParamInfo};

pub const MAX_BANDS: usize = 31;
pub const KINDS: [&str; 8] = ["lowpass", "highpass", "bandpass", "lowshelf", "highshelf", "peaking", "allpass", "notch"];

const IDS: [[&str; 4]; MAX_BANDS] = [
    ["b0_kind", "b0_hz", "b0_q", "b0_db"],
    ["b1_kind", "b1_hz", "b1_q", "b1_db"],
    ["b2_kind", "b2_hz", "b2_q", "b2_db"],
    ["b3_kind", "b3_hz", "b3_q", "b3_db"],
    ["b4_kind", "b4_hz", "b4_q", "b4_db"],
    ["b5_kind", "b5_hz", "b5_q", "b5_db"],
    ["b6_kind", "b6_hz", "b6_q", "b6_db"],
    ["b7_kind", "b7_hz", "b7_q", "b7_db"],
    ["b8_kind", "b8_hz", "b8_q", "b8_db"],
    ["b9_kind", "b9_hz", "b9_q", "b9_db"],
    ["b10_kind", "b10_hz", "b10_q", "b10_db"],
    ["b11_kind", "b11_hz", "b11_q", "b11_db"],
    ["b12_kind", "b12_hz", "b12_q", "b12_db"],
    ["b13_kind", "b13_hz", "b13_q", "b13_db"],
    ["b14_kind", "b14_hz", "b14_q", "b14_db"],
    ["b15_kind", "b15_hz", "b15_q", "b15_db"],
    ["b16_kind", "b16_hz", "b16_q", "b16_db"],
    ["b17_kind", "b17_hz", "b17_q", "b17_db"],
    ["b18_kind", "b18_hz", "b18_q", "b18_db"],
    ["b19_kind", "b19_hz", "b19_q", "b19_db"],
    ["b20_kind", "b20_hz", "b20_q", "b20_db"],
    ["b21_kind", "b21_hz", "b21_q", "b21_db"],
    ["b22_kind", "b22_hz", "b22_q", "b22_db"],
    ["b23_kind", "b23_hz", "b23_q", "b23_db"],
    ["b24_kind", "b24_hz", "b24_q", "b24_db"],
    ["b25_kind", "b25_hz", "b25_q", "b25_db"],
    ["b26_kind", "b26_hz", "b26_q", "b26_db"],
    ["b27_kind", "b27_hz", "b27_q", "b27_db"],
    ["b28_kind", "b28_hz", "b28_q", "b28_db"],
    ["b29_kind", "b29_hz", "b29_q", "b29_db"],
    ["b30_kind", "b30_hz", "b30_q", "b30_db"],
];

const fn band(i: usize) -> [ParamInfo; 4] {
    let id = IDS[i];
    [choice(id[0], "Band type", &KINDS, 5.0), log(id[1], "Band frequency", "Hz", 10.0, 22000.0, 1000.0), lin(id[2], "Band Q", "", 0.01, 30.0, 1.4), lin(id[3], "Band gain", "dB", -40.0, 40.0, 0.0)]
}

const PARAMS: [ParamInfo; 3 + 4 * MAX_BANDS] = {
    let mut a = [lin("count", "Bands in use", "", 0.0, MAX_BANDS as f32, 0.0); 3 + 4 * MAX_BANDS];
    a[1] = lin("pre", "Input gain", "x", 0.0, 16.0, 1.0);
    a[2] = lin("level", "Output level", "x", 0.0, 16.0, 1.0);
    let mut i = 0;
    while i < MAX_BANDS {
        let b = band(i);
        a[3 + 4 * i] = b[0];
        a[4 + 4 * i] = b[1];
        a[5 + 4 * i] = b[2];
        a[6 + 4 * i] = b[3];
        i += 1;
    }
    a
};

pub const INFO: FamilyInfo = FamilyInfo { id: "eq", category: "eq", label: "EQ (graphic or parametric, Web Audio biquad bands)", stereo: false, params: &PARAMS };

pub struct Eq {
    bands: Vec<Biquad>,
    count: usize,
    pre: Smooth,
    level: Smooth,
    width: Width,
}

impl Eq {
    pub fn new() -> Self {
        let mut e = Self { bands: (0..MAX_BANDS).map(|_| Biquad::new(Kind::Peaking, 1000.0, 1.4, 0.0)).collect(), count: 0, pre: Smooth::new(1.0, 0.012), level: Smooth::new(1.0, 0.012), width: Width::default() };
        for (i, p) in INFO.params.iter().enumerate() {
            e.set_param(i, p.default);
        }
        e
    }
}

impl Default for Eq {
    fn default() -> Self {
        Self::new()
    }
}

impl Block for Eq {
    fn prepare(&mut self, sr: f32, _max_frames: usize) {
        for b in &mut self.bands {
            b.prepare(sr);
        }
        self.pre.prepare(sr);
        self.level.prepare(sr);
    }

    fn set_param(&mut self, i: usize, v: f32) {
        let Some(v) = clamp_param(&INFO, i, v) else { return };
        match i {
            0 => self.count = (v.round() as usize).min(MAX_BANDS),
            1 => self.pre.set(v),
            2 => self.level.set(v),
            _ => {
                let b = &mut self.bands[(i - 3) / 4];
                match (i - 3) % 4 {
                    0 => b.set_kind(Kind::from_index(v)),
                    1 => b.freq.set(v),
                    2 => b.q.set(v),
                    _ => b.gain.set(v),
                }
            }
        }
    }

    fn process(&mut self, io: &mut Buffers) -> bool {
        let count = self.count;
        if self.width.enter(io.stereo) {
            for b in &mut self.bands[..count] {
                b.sync();
            }
        }
        let (mut bufs, n, nch) = channels(io);
        let filters_moving = self.bands[..count].iter().any(Biquad::busy);
        for i in 0..n {
            if filters_moving {
                for b in &mut self.bands[..count] {
                    b.update();
                }
            }
            let pre = self.pre.next() as f64;
            let lvl = self.level.next() as f64;
            for (ch, buf) in bufs.iter_mut().enumerate().take(nch) {
                let mut x = buf[i] as f64 * pre;
                for b in &mut self.bands[..count] {
                    x = b.tick(ch, x);
                }
                buf[i] = (x * lvl) as f32;
            }
        }
        mono_out(io)
    }

    fn reset(&mut self) {
        for b in &mut self.bands {
            b.reset();
        }
        self.pre.snap();
        self.level.snap();
    }
}
