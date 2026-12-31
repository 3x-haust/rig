//! Renders each keyboard instrument to wav and prints level, tuning and cost: `keys <pack> <out dir>`.

use std::time::Instant;

use rig_keys::{Event, Keys, KeysSpec, Kind, LayerSpec, Patch, Place};

const SR: f32 = 48000.0;
const BLOCK: usize = 64;

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let t = Instant::now();
    let set = rig_audio::piano::load(args[1].as_ref()).unwrap();
    let frames: usize = set.zones().iter().map(|z| z.frames.len()).sum();
    println!("pack: {} zones, {} MB, {:?}", set.zones().len(), frames * 4 / 1_000_000, t.elapsed());
    let raw: Vec<String> = set
        .zones()
        .iter()
        .filter(|z| z.velocity == 92)
        .map(|z| {
            let s: Vec<f32> = z.frames.iter().skip(4800).take(48000).map(|f| f[0] as f32 / 32767.0).collect();
            format!("{}:{:+.1}({:+})", z.note, cents(&s, 440.0 * 2f32.powf((z.note as f32 - 69.0) / 12.0)), z.cents)
        })
        .collect();
    println!("recorded pitch (retune): {}", raw.join(" "));
    let mut synth = vec![0.0; 27];
    for (i, v) in [(4, 5.0), (3, 1.5), (7, 5.0), (8, 5.0), (9, 6.0), (10, 2.0), (11, 4.0), (13, 6.0), (14, 3.0), (16, 6.0), (17, 8.0), (18, 5.0), (24, 5.0)] {
        synth[i] = v;
    }
    let kinds = [
        ("piano", Kind::Piano, vec![5.0, 6.0, 5.0, 7.0]),
        ("tine", Kind::Epiano, vec![0.0, 5.0, 5.0, 5.0, 0.0, 5.0, 5.0]),
        ("reed", Kind::Epiano, vec![1.0, 5.0, 5.0, 5.0, 0.0, 5.0, 5.0]),
        ("organ", Kind::Organ, vec![8.0, 8.0, 8.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 2.0, 0.0, 0.0, 5.0, 3.0, 1.0]),
        ("synth", Kind::Synth, synth),
    ];
    for (name, instrument, params) in kinds {
        let build = || {
            let spec = KeysSpec { layers: vec![LayerSpec { id: "a".into(), instrument, params: params.clone(), zone: Place::default() }] };
            let mut k = Keys::default();
            k.swap(Some(Box::new(Patch::build(&spec, Some(&set), SR, BLOCK).unwrap())));
            k
        };
        // A scale of octaves, a chord at three strengths, then a run.
        let mut score: Vec<(f32, Event)> = vec![];
        let mut at = 0.0;
        for n in [36u8, 48, 60, 72, 84] {
            score.push((at, Event::On(n, 100)));
            score.push((at + 0.5, Event::Off(n)));
            at += 0.7;
        }
        for vel in [35u8, 80, 125] {
            for n in [48u8, 55, 60, 64, 71] {
                score.push((at, Event::On(n, vel)));
                score.push((at + 1.2, Event::Off(n)));
            }
            at += 1.6;
        }
        score.sort_by(|a, b| a.0.total_cmp(&b.0));
        let (l, r) = play(&mut build(), &score, at + 1.0);
        write(&format!("{}/{name}.wav", args[2]), &l, &r);
        let mut line = format!("{name:6}");
        for (what, a, b) in [("c4", 1.4, 1.9), ("pp", 3.5, 4.7), ("mf", 5.1, 6.3), ("ff", 6.7, 7.9), ("tail", 9.0, 9.2)] {
            let s = &l[(a * SR) as usize..((b * SR) as usize).min(l.len())];
            let rms = (s.iter().map(|x| x * x).sum::<f32>() / s.len() as f32).sqrt();
            let peak = s.iter().fold(0.0f32, |m, x| m.max(x.abs()));
            line += &format!("  {what} {:.1}/{:.1}", 20.0 * rms.max(1e-9).log10(), 20.0 * peak.max(1e-9).log10());
        }
        for (n, a) in [(48u8, 0.7), (60, 1.4), (72, 2.1), (84, 2.8)] {
            let s = &l[((a + 0.1) * SR) as usize..((a + 0.45) * SR) as usize];
            line += &format!("  {n}:{:+.1}c", cents(s, 440.0 * 2f32.powf((n as f32 - 69.0) / 12.0)));
        }
        println!("{line}");
        let mut k = build();
        k.event(Event::Pedal(true));
        for i in 0..60 {
            k.event(Event::On(30 + i, 100));
        }
        let t = Instant::now();
        let (l, _) = play(&mut k, &[], 2.0);
        let peak = l.iter().fold(0.0f32, |m, x| m.max(x.abs()));
        println!("       60 keys: {:.1}% of a core, peak {:.1} dB", t.elapsed().as_secs_f32() / 2.0 * 100.0, 20.0 * peak.log10());
    }
}

fn play(k: &mut Keys, score: &[(f32, Event)], seconds: f32) -> (Vec<f32>, Vec<f32>) {
    let (mut l, mut r) = (vec![], vec![]);
    let mut i = 0;
    while (l.len() as f32) < seconds * SR {
        while i < score.len() && score[i].0 * SR <= l.len() as f32 {
            k.event(score[i].1);
            i += 1;
        }
        let (mut a, mut b) = ([0.0; BLOCK], [0.0; BLOCK]);
        k.render(&mut a, &mut b);
        l.extend(a);
        r.extend(b);
    }
    (l, r)
}

/// Strongest frequency near `hz`, as cents away from it.
fn cents(s: &[f32], hz: f32) -> f32 {
    let power = |c: f32| {
        let w = std::f64::consts::TAU * (hz * 2f32.powf(c / 1200.0)) as f64 / SR as f64;
        let (mut re, mut im) = (0.0f64, 0.0f64);
        for (i, x) in s.iter().enumerate() {
            let hann = 0.5 - 0.5 * (std::f64::consts::TAU * i as f64 / s.len() as f64).cos();
            re += *x as f64 * hann * (w * i as f64).cos();
            im += *x as f64 * hann * (w * i as f64).sin();
        }
        re * re + im * im
    };
    (-100..=100).map(|c| c as f32 * 0.5).max_by(|a, b| power(*a).total_cmp(&power(*b))).unwrap()
}

fn write(path: &str, l: &[f32], r: &[f32]) {
    let mut out = Vec::new();
    let bytes = (l.len() * 4) as u32;
    out.extend(b"RIFF");
    out.extend((36 + bytes).to_le_bytes());
    out.extend(b"WAVEfmt ");
    out.extend(16u32.to_le_bytes());
    out.extend([1u16, 2].map(|x| x.to_le_bytes()).concat());
    out.extend((SR as u32).to_le_bytes());
    out.extend((SR as u32 * 4).to_le_bytes());
    out.extend([4u16, 16].map(|x| x.to_le_bytes()).concat());
    out.extend(b"data");
    out.extend(bytes.to_le_bytes());
    for (a, b) in l.iter().zip(r) {
        for x in [a, b] {
            out.extend(((x.clamp(-1.0, 1.0) * 32767.0) as i16).to_le_bytes());
        }
    }
    std::fs::write(path, out).unwrap();
}
