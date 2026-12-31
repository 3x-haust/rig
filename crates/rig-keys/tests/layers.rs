use rig_keys::{synth, Event, Keys, KeysSpec, Kind, LayerSpec, Patch, Place};

const SR: f32 = 48000.0;

fn layer(id: &str, instrument: Kind, zone: Place) -> LayerSpec {
    let params = match instrument {
        Kind::Organ => vec![8.0, 8.0, 8.0],
        Kind::Synth => {
            let mut p = vec![0.0; synth::PARAMS];
            (p[7], p[9], p[17], p[18]) = (1.0, 8.0, 10.0, 2.0);
            p
        }
        _ => vec![],
    };
    LayerSpec { id: id.into(), instrument, params, zone }
}

fn keys(layers: Vec<LayerSpec>) -> Keys {
    let mut k = Keys::default();
    k.swap(Some(patch(layers)));
    k
}

fn patch(layers: Vec<LayerSpec>) -> Box<Patch> {
    Box::new(Patch::build(&KeysSpec { layers }, None, SR, 64).unwrap())
}

fn run(k: &mut Keys, seconds: f32) -> (f32, f32) {
    let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
    let (mut a, mut b, mut n) = (0.0, 0.0, 0);
    for _ in 0..(seconds * SR / 64.0) as usize {
        k.render(&mut l, &mut r);
        let peak = l.iter().chain(&r).fold(0.0f32, |m, x| if x.is_finite() { m.max(x.abs()) } else { f32::MAX });
        assert!(peak < 8.0, "{peak}");
        a += l.iter().map(|x| x * x).sum::<f32>();
        b += r.iter().map(|x| x * x).sum::<f32>();
        n += 64;
    }
    ((a / n as f32).sqrt(), (b / n as f32).sqrt())
}

const QUIET: f32 = 1e-4;

#[test]
fn a_split_plays_only_its_side() {
    let lower = Place { hi: 59, pan: -1.0, ..Place::default() };
    let upper = Place { lo: 60, pan: 1.0, ..Place::default() };
    let mut k = keys(vec![layer("a", Kind::Synth, lower), layer("b", Kind::Epiano, upper)]);
    k.event(Event::On(59, 100));
    let (l, r) = run(&mut k, 0.3);
    assert!(l > 0.01 && r < QUIET, "{l} {r}");
    k.event(Event::Off(59));
    run(&mut k, 1.0);
    k.event(Event::On(60, 100));
    let (l, r) = run(&mut k, 0.3);
    assert!(r > 0.01 && l < QUIET, "{l} {r}");
}

#[test]
fn the_pedal_holds_only_layers_that_follow_it() {
    for (sustain, heard) in [(true, true), (false, false)] {
        let mut k = keys(vec![layer("a", Kind::Synth, Place { sustain, ..Place::default() })]);
        k.event(Event::Pedal(true));
        k.event(Event::On(60, 100));
        run(&mut k, 0.1);
        k.event(Event::Off(60));
        run(&mut k, 0.5);
        assert_eq!(run(&mut k, 0.2).0 > QUIET, heard);
        k.event(Event::Pedal(false));
        run(&mut k, 0.5);
        assert!(run(&mut k, 0.2).0 < QUIET);
    }
}

#[test]
fn held_notes_outlive_a_patch_change_and_then_go() {
    let mut k = keys(vec![layer("a", Kind::Synth, Place::default())]);
    k.event(Event::On(60, 100));
    run(&mut k, 0.2);
    assert!(k.swap(Some(patch(vec![layer("b", Kind::Organ, Place::default())]))).iter().all(|p| p.is_none()));
    assert!(run(&mut k, 0.3).0 > 0.01, "the held note keeps sounding");
    assert!(k.take_done().is_none());
    k.event(Event::Off(60));
    run(&mut k, 1.0);
    assert!(run(&mut k, 0.1).0 < QUIET);
    assert!(k.take_done().is_some(), "the old patch comes back to be freed");
}

#[test]
fn moving_a_layer_never_leaves_a_note_hanging() {
    for kind in [Kind::Synth, Kind::Organ, Kind::Epiano] {
        let mut k = keys(vec![layer("a", kind, Place::default())]);
        k.event(Event::On(60, 100));
        run(&mut k, 0.1);
        k.set_place(0, Place { lo: 80, transpose: 12, ..Place::default() });
        k.event(Event::Off(60));
        run(&mut k, 1.5);
        assert!(run(&mut k, 0.1).0 < QUIET, "{kind:?}");
    }
}

#[test]
fn mono_falls_back_to_the_key_still_down() {
    let mut a = layer("a", Kind::Synth, Place::default());
    a.params[23] = 1.0;
    let mut k = keys(vec![a]);
    k.event(Event::On(60, 100));
    k.event(Event::On(64, 100));
    run(&mut k, 0.1);
    k.event(Event::Off(64));
    assert!(run(&mut k, 0.3).0 > 0.01);
    k.event(Event::Off(60));
    run(&mut k, 0.8);
    assert!(run(&mut k, 0.1).0 < QUIET);
}

#[test]
fn more_notes_than_voices_stay_bounded() {
    for kind in [Kind::Synth, Kind::Organ, Kind::Epiano] {
        let mut k = keys(vec![layer("a", kind, Place::default())]);
        k.event(Event::Pedal(true));
        for key in 20..110 {
            k.event(Event::On(key, 127));
            run(&mut k, 0.005);
            k.event(Event::Off(key));
        }
        run(&mut k, 0.2);
        k.event(Event::Release);
        run(&mut k, 2.0);
        assert!(run(&mut k, 0.1).0 < QUIET, "{kind:?}");
    }
}

fn with_fx(kind: Kind, fx: [f32; 6]) -> LayerSpec {
    let mut a = layer("a", kind, Place::default());
    a.params.resize(kind.params(), 0.0);
    a.params.extend(fx);
    a
}

/// Plays one short organ note and returns how loud each tenth of a second after it is.
fn tail(fx: [f32; 6], tenths: usize) -> Vec<f32> {
    let mut k = keys(vec![with_fx(Kind::Organ, fx)]);
    k.event(Event::On(60, 100));
    run(&mut k, 0.1);
    k.event(Event::Off(60));
    run(&mut k, 0.1);
    (0..tenths).map(|_| run(&mut k, 0.1).0).collect()
}

#[test]
fn the_reverb_lasts_as_long_as_its_size() {
    for (size, seconds) in [(2.0, 0.89), (5.0, 2.12), (8.0, 5.05)] {
        let t = tail([5.0, size, 0.0, 5.0, 0.0, 0.0], 80);
        let fall = |from: f32| t.iter().position(|x| *x < t[0] * 10f32.powf(from / 20.0)).unwrap_or(80) as f32 / 10.0;
        // The top dies sooner than the rest, so measure where most of the sound sits.
        let measured = (fall(-35.0) - fall(-5.0)) * 2.0;
        println!("size {size}: {measured:.2} s for {seconds} s, starts at {:.4}", t[0]);
        assert!((0.55..1.35).contains(&(measured / seconds)), "size {size}: {measured}");
    }
}

#[test]
fn the_delay_repeats_and_dies_away() {
    // 0.2 s between repeats.
    let t = tail([0.0, 5.0, 8.0, 5.0, 6.0, 0.0], 60);
    assert!(t[0] > 0.01 && t[2] < t[0] && t[4] < t[2], "{:?}", &t[..6]);
    assert!(t[59] < QUIET);
}

#[test]
fn a_reverb_tail_ends_and_a_used_up_patch_is_returned() {
    let mut k = keys(vec![with_fx(Kind::Epiano, [10.0, 10.0, 6.0, 10.0, 10.0, 10.0])]);
    k.event(Event::Pedal(true));
    for key in 30..100 {
        k.event(Event::On(key, 127));
        run(&mut k, 0.02);
    }
    k.event(Event::Release);
    let last = run(&mut k, 0.5).0;
    k.swap(Some(patch(vec![layer("b", Kind::Organ, Place::default())])));
    assert!(run(&mut k, 0.5).0 > last * 0.2, "the tail rings on through the switch");
    k.swap(Some(patch(vec![layer("c", Kind::Organ, Place::default())])));
    run(&mut k, 0.2);
    assert!(run(&mut k, 0.05).0 < QUIET, "the patch before that fades");
    assert!(k.take_done().is_some() && k.take_done().is_some() && k.take_done().is_none());
}

#[test]
fn the_longest_settings_still_go_silent() {
    let mut k = keys(vec![with_fx(Kind::Organ, [10.0, 10.0, 10.0, 0.0, 10.0, 0.0])]);
    k.event(Event::On(60, 127));
    run(&mut k, 3.0);
    k.event(Event::Off(60));
    k.swap(Some(patch(vec![])));
    run(&mut k, 25.0);
    assert!(k.take_done().is_some());
}

#[test]
fn switching_never_clicks() {
    let mut k = keys(vec![with_fx(Kind::Epiano, [6.0, 7.0, 0.0, 5.0, 0.0, 0.0])]);
    k.event(Event::On(48, 90));
    run(&mut k, 0.6);
    let (mut l, mut r) = ([0.0; 64], [0.0; 64]);
    let mut step = |k: &mut Keys, blocks: usize, last: &mut f32| {
        let mut m = 0.0f32;
        for _ in 0..blocks {
            k.render(&mut l, &mut r);
            for x in l {
                m = m.max((x - *last).abs());
                *last = x;
            }
        }
        m
    };
    let mut last = 0.0;
    step(&mut k, 1, &mut last);
    let before = step(&mut k, 60, &mut last);
    for id in ["b", "c", "d", "e"] {
        k.swap(Some(patch(vec![layer(id, Kind::Organ, Place::default())])));
        let after = step(&mut k, 30, &mut last);
        assert!(after < before * 1.5, "{id}: {after} against {before}");
    }
}
