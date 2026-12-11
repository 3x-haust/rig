use rig_audio::player::{decode_file, DecodedAudio};
use rig_audio::practice::{self, Instrument};
use std::cell::Cell;

const SR: u32 = 44100;
fn guitar(t: f32, hz: f32) -> f32 {
    (1..=6)
        .map(|h| (t * hz * h as f32 * std::f32::consts::TAU).sin() / h as f32)
        .sum::<f32>()
        * 0.16
}
fn audio(left: Vec<f32>) -> DecodedAudio {
    DecodedAudio {
        sample_rate: SR,
        channels: vec![left],
    }
}
fn rms(v: &[f32]) -> f32 {
    (v.iter().map(|x| x * x).sum::<f32>() / v.len() as f32).sqrt()
}

#[test]
fn separates_melody_and_preserves_complement_and_pitch() {
    let notes = [(220., 57), (329.628, 64), (440., 69)];
    let mut target = Vec::new();
    let mut background = Vec::new();
    for i in 0..SR * 3 {
        let sec = i as f32 / SR as f32;
        let t = sec.fract();
        let env = (t * 80.).min(1.) * ((0.92 - t) * 60.).clamp(0., 1.);
        target.push(guitar(t, notes[sec as usize].0) * env);
        background.push(
            0.10 * (sec * 55. * std::f32::consts::TAU).sin()
                + 0.065 * (sec * 3700. * std::f32::consts::TAU).sin(),
        );
    }
    let mixed = audio(target.iter().zip(&background).map(|(a, b)| a + b).collect());
    let solo = practice::isolate(&mixed, Instrument::Guitar).unwrap();
    let rest = practice::backing(&mixed, &solo).unwrap();
    let error: Vec<_> = solo.channels[0]
        .iter()
        .zip(&target)
        .map(|(a, b)| a - b)
        .collect();
    let gain = 20. * (rms(&background) / rms(&error)).log10();
    eprintln!("controlled mix: estimated guitar error improvement {gain:.2} dB");
    assert!(gain > 3.);
    assert!(mixed.channels[0]
        .iter()
        .zip(&solo.channels[0])
        .zip(&rest.channels[0])
        .all(|((m, s), b)| (m - s - b).abs() < 1e-6));
    let transcribed = practice::transcribe(&solo, Instrument::Guitar);
    for (i, (_, midi)) in notes.iter().enumerate() {
        assert!(transcribed.iter().any(|n| n.midi == *midi
            && n.start < i as f32 + 0.2
            && n.end > i as f32 + 0.8
            && n.string.is_some()));
    }
    let slow = practice::slow(&solo, 50).unwrap();
    assert_eq!(slow.frames(), 2 * solo.frames());
    let pitches = practice::transcribe(&slow, Instrument::Guitar);
    for &(_, m) in &notes {
        assert!(pitches.iter().any(|n| n.midi == m && n.end - n.start > 1.2));
    }
    assert_eq!(&practice::midi(&transcribed)[..4], b"MThd");
}

#[test]
fn selected_window_subtracts_aligned_stereo_track_and_can_cancel() {
    let p = tempfile::tempdir().unwrap();
    let out = tempfile::tempdir().unwrap();
    let samples: Vec<_> = (0..SR * 3)
        .map(|n| guitar(n as f32 / SR as f32, 220.))
        .collect();
    let mix = DecodedAudio {
        sample_rate: SR,
        channels: vec![samples.clone(), samples.iter().map(|x| -x).collect()],
    };
    let file = p.path().join("source.wav");
    practice::wav(&file, &mix).unwrap();
    let checks = Cell::new(0);
    let parts = practice::prepare(
        &file,
        1,
        Some(1),
        Instrument::Guitar,
        Some((&file, 1)),
        out.path(),
        false,
        |_| {
            checks.set(checks.get() + 1);
            Ok(())
        },
    )
    .unwrap();
    assert_eq!(parts.duration, 1.);
    assert!(checks.get() > 0);
    let rest = decode_file(&out.path().join("backing.wav")).unwrap();
    assert_eq!(rest.frames(), SR as usize);
    assert!(rest.channels.iter().all(|ch| rms(ch) < 1e-8));
    assert!(parts.notes.iter().any(|n| n.midi == 57));
    assert!(practice::prepare(
        &file,
        0,
        None,
        Instrument::Guitar,
        None,
        out.path(),
        false,
        |_| Err("cancel".into())
    )
    .is_err());
}

#[test]
fn repeated_picks_get_separate_notes_audition_and_tab() {
    let data = audio(
        (0..SR * 2)
            .map(|i| {
                let t = i as f32 / SR as f32;
                let phase = t % 0.5;
                // The note remains pitched through the gap. Only the pick attack separates repeats.
                let env = if phase < 0.005 {
                    0.08 + phase * 184.
                } else {
                    (1. / (1. + 35. * phase)).max(0.08)
                };
                guitar(t, 220.) * env
            })
            .collect(),
    );
    let p = tempfile::tempdir().unwrap();
    let input = p.path().join("source.wav");
    practice::wav(&input, &data).unwrap();
    let parts = practice::prepare(
        &input,
        0,
        None,
        Instrument::Guitar,
        Some((&input, 0)),
        p.path(),
        false,
        |_| Ok(()),
    )
    .unwrap();
    let picks: Vec<_> = parts.notes.iter().filter(|n| n.midi == 57).collect();
    assert_eq!(picks.len(), 4, "expected four picks: {:?}", parts.notes);
    let tab = practice::tablature(&parts.notes, Instrument::Guitar, 5).unwrap();
    assert!(tab.contains("5.00") && tab.contains("Length") && tab.contains("E|"));
    assert!(practice::tablature(&parts.notes, Instrument::Drums, 0).is_none());
    let path = p.path().join("guide.wav");
    practice::note_guide(&path, &parts.notes, parts.duration).unwrap();
    let guide = decode_file(&path).unwrap();
    assert_eq!(guide.frames(), data.frames());
    assert!(practice::transcribe(&guide, Instrument::Guitar)
        .iter()
        .all(|n| n.midi == 57));
}

#[test]
fn bass_transcription_keeps_open_e_and_drum_track_skips_pitched_notation() {
    let bass = audio(
        (0..SR)
            .map(|i| guitar(i as f32 / SR as f32, 41.203))
            .collect(),
    );
    let solo = practice::isolate(&bass, Instrument::Bass).unwrap();
    let notes = practice::transcribe(&solo, Instrument::Bass);
    assert!(notes.iter().any(|n| n.midi == 28
        && n.string == Some(4)
        && n.fret == Some(0)
        && n.end - n.start > 0.8));
    assert!(practice::transcribe(&bass, Instrument::Drums).is_empty());
    assert!(practice::isolate(&bass, Instrument::Drums).is_err());
    let quiet = audio(vec![0.; SR as usize]);
    assert!(practice::transcribe(
        &practice::isolate(&quiet, Instrument::Guitar).unwrap(),
        Instrument::Guitar
    )
    .is_empty());
}
