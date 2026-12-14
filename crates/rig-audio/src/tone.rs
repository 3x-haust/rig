//! Offline reference matching. Compare loudness-independent octave bands and dynamics after
//! rendering a dry performance through the same circuits, captures and cabinet as the live rack.
use crate::{blocks::DspFactory, offline, player, ChainSpec};
use realfft::RealFftPlanner;
use serde::Serialize;
use std::path::Path;

const BANDS: [f32; 7] = [100., 200., 400., 800., 1600., 3200., 6400.];
const BASS_BANDS: [f32; 7] = [50., 100., 200., 400., 800., 1600., 3200.];
fn frequencies(bass: bool) -> &'static [f32; 7] {
    if bass {
        &BASS_BANDS
    } else {
        &BANDS
    }
}
const FFT: usize = 2048;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tone {
    pub bass_eq: bool,
    pub input_db: f32,
    pub bands_db: [f32; 7],
    pub output_db: f32,
}

/// Native post-chain graphic EQ. Indices 0..7 are band gains in dB, index 7 is output trim.
pub(crate) struct ReferenceEq(rig_dsp::fam::eq::Eq);

impl ReferenceEq {
    pub fn new(bass: bool) -> Self {
        use rig_dsp::Block;
        let mut eq = rig_dsp::fam::eq::Eq::new();
        eq.set_param(0, BANDS.len() as f32);
        for (i, hz) in frequencies(bass).iter().enumerate() {
            eq.set_param(4 + i * 4, *hz);
        }
        Self(eq)
    }
}

impl rig_dsp::Block for ReferenceEq {
    fn prepare(&mut self, sr: f32, frames: usize) {
        self.0.prepare(sr, frames);
    }
    fn reset(&mut self) {
        self.0.reset();
    }
    fn set_param(&mut self, i: usize, v: f32) {
        match i {
            0..7 => self.0.set_param(6 + i * 4, v.clamp(-9., 9.)),
            7 => self
                .0
                .set_param(2, crate::dsp::db_to_gain(v.clamp(-12., 6.))),
            _ => {}
        }
    }
    fn process(&mut self, io: &mut rig_dsp::Buffers) -> bool {
        self.0.process(io)
    }
}

struct Profile {
    bands: [f32; 7],
    crest: f32,
    level: f32,
    dynamics: f32,
}

fn profile(channels: &[Vec<f32>], rate: u32, bass: bool) -> Result<Profile, String> {
    let fft = RealFftPlanner::<f32>::new().plan_fft_forward(FFT);
    let mut input = fft.make_input_vec();
    let mut bins = fft.make_output_vec();
    let mut scratch = fft.make_scratch_vec();
    let window: Vec<_> = (0..FFT)
        .map(|i| 0.5 - 0.5 * (std::f32::consts::TAU * i as f32 / FFT as f32).cos())
        .collect();
    let indices: Vec<_> = (0..bins.len())
        .filter_map(|k| {
            let hz = k as f32 * rate as f32 / FFT as f32;
            let band = (hz / frequencies(bass)[0]).log2().round();
            (hz > 0.0 && (0.0..7.).contains(&band)).then_some((k, band as usize))
        })
        .collect();
    let mut energy = [0.0f64; 7];
    let (mut power, mut crests, mut count) = (0.0, 0.0, 0usize);
    let mut levels = Vec::new();
    let mean_square = |frame: &[f32]| frame.iter().map(|v| v * v).sum::<f32>() / FFT as f32;
    let loudest = channels
        .iter()
        .flat_map(|c| c.chunks_exact(FFT))
        .map(mean_square)
        .filter(|v| v.is_finite())
        .fold(0f32, f32::max);
    let gate = (loudest * 0.0001).max(1e-8);
    for ch in channels {
        for frame in ch.chunks_exact(FFT) {
            let ms = mean_square(frame);
            if !ms.is_finite() || ms < gate {
                continue;
            }
            levels.push(10. * ms.log10());
            for ((x, v), w) in input.iter_mut().zip(frame).zip(&window) {
                *x = v * w;
            }
            fft.process_with_scratch(&mut input, &mut bins, &mut scratch)
                .map_err(|e| e.to_string())?;
            for &(k, band) in &indices {
                energy[band] += bins[k].norm_sqr() as f64;
            }
            let peak = frame.iter().fold(0.0f32, |p, v| p.max(v.abs()));
            crests += 10.0 * (peak * peak / ms).log10();
            power += ms;
            count += 1;
        }
    }
    let total = energy.iter().sum::<f64>();
    if count < 2 || total <= 1e-10 || !total.is_finite() {
        return Err("분석할 기타 소리가 너무 짧거나 작아요".into());
    }
    levels.sort_unstable_by(f32::total_cmp);
    Ok(Profile {
        dynamics: (levels[levels.len() * 9 / 10] - levels[levels.len() / 5]).min(30.),
        bands: energy.map(|e| (10. * (e / total).max(1e-6).log10()) as f32),
        crest: crests / count as f32,
        level: 10. * (power / count as f32).log10(),
    })
}

pub fn match_reference(
    spec: ChainSpec,
    factory: DspFactory,
    path: &Path,
    start: u32,
    di: Option<&Path>,
    bass: bool,
) -> Result<Tone, String> {
    Ok(match_rigs(vec![(spec, factory)], path, start, di, bass)?.tone)
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RankedTone {
    pub candidate: usize,
    pub tone: Tone,
    pub before_db: f32,
    pub after_db: f32,
}

#[derive(Debug, Serialize)]
pub struct RigMatch {
    pub ranked: Vec<RankedTone>,
    pub candidate: usize,
    pub tone: Tone,
}

pub fn match_rigs(
    rigs: Vec<(ChainSpec, DspFactory)>,
    path: &Path,
    start: u32,
    di: Option<&Path>,
    bass: bool,
) -> Result<RigMatch, String> {
    match_with_step(rigs, path, start, di, bass, 1.25)
}

fn match_with_step(
    rigs: Vec<(ChainSpec, DspFactory)>,
    path: &Path,
    start: u32,
    di: Option<&Path>,
    bass: bool,
    eq_step: f32,
) -> Result<RigMatch, String> {
    if rigs.is_empty() || rigs.len() > 16 {
        return Err("비교할 리그 수를 확인해 주세요".into());
    }
    let audio = player::decode_window(path, start, Some(12))?;
    let target = profile(&audio.channels, audio.sample_rate, bass)?;
    let dry = if let Some(path) = di {
        let clip = player::decode_window(path, 0, Some(12))?;
        // Interfaces commonly record a mono DI on only one side of a stereo file.
        let energy = |ch: &[f32]| ch.iter().map(|&x| f64::from(x).powi(2)).sum::<f64>();
        let channel = clip
            .channels
            .iter()
            .max_by(|a, b| energy(a).total_cmp(&energy(b)))
            .ok_or("기타 원음이 비어 있어요")?;
        crate::resample::resample(channel, clip.sample_rate as f64, 48000.)
    } else {
        offline::plucked_di(144000, 48000., bass)
    };
    let opts = offline::RenderOptions {
        block: 128,
        ..Default::default()
    };
    // Use the strongest contiguous passage. Do not reward a long silent lead-in.
    let length = dry.len().min(144000);
    let offset = (0..=dry.len() - length)
        .step_by(12000)
        .chain(std::iter::once(dry.len() - length))
        .max_by(|&a, &b| {
            let energy = |i: usize| dry[i..i + length].iter().map(|x| x * x).sum::<f32>();
            energy(a).total_cmp(&energy(b))
        })
        .unwrap_or(0);
    let dry = &dry[offset..offset + length];
    let mut shortlist = Vec::new();
    let mut last_error = String::from("비교할 수 있는 리그가 없어요");
    for (candidate, (mut spec, factory)) in rigs.into_iter().enumerate() {
        spec.master_db = 0.;
        match offline::render(&spec, dry, opts, factory.clone()).and_then(|y| {
            let channels = [y.left, y.right];
            profile(&channels, 48000, bass).map(|p| (channels, p))
        }) {
            Ok((source, base)) => {
                // Fixed confidence for the whole refinement. Missing notes cannot improve
                // a candidate's score just by disappearing below the analysis floor.
                let weights: [f32; 7] = std::array::from_fn(|i| {
                    ((base.bands[i].min(target.bands[i]) + 55.) / 25.).clamp(0., 1.)
                });
                let before = distance(&target, &base, &weights);
                let raw = score(&target, &base, before);
                shortlist.push((raw, candidate, spec, factory, source, base, weights, before));
                shortlist.sort_by(|a, b| a.0.total_cmp(&b.0));
                shortlist.truncate(3);
            }
            Err(e) => last_error = e,
        }
    }
    let mut ranked = Vec::new();
    for (raw, candidate, mut spec, factory, mut source, base, weights, before_db) in shortlist {
        let mut best = raw;
        let mut after_db = before_db;
        let mut tone = Tone {
            bass_eq: bass,
            input_db: 0.,
            bands_db: [0.; 7],
            output_db: 0.,
        };
        let input = spec.input_gain_db;
        let mut current = base;
        let base_level = current.level;
        for step in [6., 3.] {
            let center = tone.input_db;
            for drive in [center - step, center + step] {
                spec.input_gain_db = input + drive;
                let Ok(y) = offline::render(&spec, dry, opts, factory.clone()) else {
                    continue;
                };
                let rendered = [y.left, y.right];
                let Ok(src) = profile(&rendered, 48000, bass) else {
                    continue;
                };
                let error = distance(&target, &src, &weights);
                let cost = score(&target, &src, error) + drive.abs() * 0.12;
                if cost < best && error <= after_db {
                    best = cost;
                    after_db = error;
                    tone.input_db = drive;
                    current = src;
                    source = rendered;
                }
            }
        }
        // Measure the actual overlap of adjacent bands. The uncorrected signal remains
        // eligible and we back off the step if the first correction overshoots.
        let mut step = eq_step;
        for _ in 0..5 {
            let gains = std::array::from_fn(|i| {
                (tone.bands_db[i] + step * weights[i] * (target.bands[i] - current.bands[i]))
                    .clamp(-9., 9.)
            });
            let Ok(measured) = measure_eq(&source, &gains, bass) else {
                break;
            };
            let error = distance(&target, &measured, &weights);
            let cost = score(&target, &measured, error) + tone.input_db.abs() * 0.12;
            if error >= after_db || cost >= best {
                step *= 0.5;
                if step < 0.15 {
                    break;
                }
                continue;
            }
            tone.bands_db = gains;
            after_db = error;
            current = measured;
            best = cost;
        }
        tone.output_db = (base_level - current.level).clamp(-12., 6.);
        let penalty = tone.bands_db.iter().map(|d| d * d).sum::<f32>() * 0.015;
        ranked.push((
            best + penalty,
            RankedTone {
                candidate,
                tone,
                before_db,
                after_db,
            },
        ));
    }
    ranked.sort_by(|a, b| a.0.total_cmp(&b.0));
    let ranked: Vec<_> = ranked.into_iter().map(|(_, v)| v).collect();
    let first = ranked.first().ok_or(last_error)?;
    Ok(RigMatch {
        candidate: first.candidate,
        tone: first.tone.clone(),
        ranked,
    })
}

fn distance(target: &Profile, src: &Profile, weights: &[f32; 7]) -> f32 {
    (weights
        .iter()
        .enumerate()
        .map(|(i, &w)| w * (src.bands[i] - target.bands[i]).powi(2))
        .sum::<f32>()
        / weights.iter().sum::<f32>().max(1.))
    .sqrt()
}

fn score(target: &Profile, src: &Profile, error: f32) -> f32 {
    error.powi(2)
        + (src.crest - target.crest).powi(2)
        + 0.35 * (src.dynamics - target.dynamics).powi(2)
}

fn measure_eq(source: &[Vec<f32>; 2], gains: &[f32; 7], bass: bool) -> Result<Profile, String> {
    use rig_dsp::Block;
    let mut eq = ReferenceEq::new(bass);
    for (i, &gain) in gains.iter().enumerate() {
        eq.set_param(i, gain);
    }
    eq.prepare(48000., 128);
    let [mut left, mut right] = source.clone();
    for (l, r) in left.chunks_mut(128).zip(right.chunks_mut(128)) {
        eq.process(&mut rig_dsp::Buffers { l, r, stereo: true });
    }
    profile(&[left, right], 48000, bass)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocks::default_factory;
    use crate::{BlockKind, BlockSpec};

    fn eq(gains: &[f32; 7]) -> BlockSpec {
        eq_for(gains, false)
    }
    fn eq_for(gains: &[f32; 7], bass: bool) -> BlockSpec {
        let mut params = gains.to_vec();
        params.push(0.);
        BlockSpec {
            id: "reference:tone".into(),
            kind: BlockKind::Dsp {
                family: if bass {
                    "reference-bass-eq"
                } else {
                    "reference-eq"
                }
                .into(),
            },
            params,
            enabled: true,
            trails: None,
        }
    }

    #[test]
    fn known_cabinet_coloration_is_closer_after_matching() {
        let dir = tempfile::tempdir().unwrap();
        let dry_path = dir.path().join("dry.wav");
        let ref_path = dir.path().join("reference.wav");
        let dry = offline::plucked_di(144000, 48000., false);
        offline::write_wav(&dry_path, 48000, &dry, None).unwrap();
        let render = |spec: &ChainSpec| {
            offline::render(spec, &dry, Default::default(), default_factory())
                .unwrap()
                .left
        };
        let target = render(&ChainSpec {
            post: vec![eq(&[-5., -3., 0., 2., 5., 7., 5.])],
            ..Default::default()
        });
        // Put the solo after a silent introduction and keep opposite-polarity stereo channels.
        let ref_audio: Vec<_> = std::iter::repeat_n(0., 48000)
            .chain(target.iter().map(|x| x * 0.45))
            .collect();
        let right: Vec<_> = ref_audio.iter().map(|x| -x).collect();
        offline::write_wav(&ref_path, 48000, &ref_audio, Some(&right)).unwrap();
        let fit = match_reference(
            Default::default(),
            default_factory(),
            &ref_path,
            1,
            Some(&dry_path),
            false,
        )
        .unwrap();
        assert!(fit.bands_db[1] < 0. && fit.bands_db[5] > 0.);
        let measured = |x| profile(&[x], 48000, false).unwrap().bands;
        let corrected = render(&ChainSpec {
            post: vec![eq(&fit.bands_db)],
            input_gain_db: fit.input_db,
            master_db: fit.output_db,
            ..Default::default()
        });
        let want = measured(target);
        let error = |x| {
            measured(x)
                .iter()
                .zip(want)
                .map(|(a, b)| (a - b).powi(2))
                .sum::<f32>()
                .sqrt()
        };
        let after = error(corrected);
        let before = error(dry);
        println!("spectral distance: {before:.2} -> {after:.2} dB (7-band L2)");
        assert!(after < before * 0.7);
        assert!(player::decode_window(&ref_path, 20, Some(12)).is_err());
    }

    #[test]
    fn ranked_matches_keep_baseline_and_ignore_leading_silence() {
        let dir = tempfile::tempdir().unwrap();
        let dry = offline::plucked_di(144000, 48000., false);
        let path = dir.path().join("ref.wav");
        offline::write_wav(&path, 48000, &dry, None).unwrap();
        let di = dir.path().join("di.wav");
        let mut padded = vec![0.; 240000];
        padded.extend_from_slice(&dry);
        offline::write_wav(&di, 48000, &padded, None).unwrap();
        let rigs = [6., -5., 0., 3.].map(|g| {
            (
                ChainSpec {
                    post: vec![eq(&[g, g, 0., 0., 0., -g, -g])],
                    ..Default::default()
                },
                default_factory(),
            )
        });
        let found = match_rigs(rigs.into(), &path, 0, Some(&di), false).unwrap();
        assert_eq!(found.ranked.len(), 3);
        assert_eq!(found.candidate, 2);
        assert!(found.ranked[0].after_db < 0.01);
        for r in found.ranked {
            assert!(r.after_db <= r.before_db && r.after_db.is_finite());
        }
    }

    // Run explicitly with RIG_TRIAL=N to compare fixed EQ step sizes on the same input.
    #[test]
    #[ignore = "offline calibration"]
    fn calibrate_eq() {
        let trial = std::env::var("RIG_TRIAL")
            .unwrap()
            .parse::<usize>()
            .unwrap();
        let dir = tempfile::tempdir().unwrap();
        let di = dir.path().join("di.wav");
        let path = dir.path().join("reference.wav");
        let bass = trial % 5 == 0;
        let mut dry = offline::plucked_di(192000, 48000., bass);
        dry.rotate_left(trial * 4421 % 48000);
        dry.truncate(144000);
        offline::write_wav(&di, 48000, &dry, None).unwrap();
        let gains = std::array::from_fn(|i| {
            ((trial * 17 + i * 31 + i * i * trial * 3) as f32 * 0.37).sin()
                * (2. + (trial % 6) as f32)
        });
        let rendered = offline::render(
            &ChainSpec {
                post: vec![eq_for(&gains, bass)],
                ..Default::default()
            },
            &dry,
            Default::default(),
            default_factory(),
        )
        .unwrap();
        offline::write_wav(&path, 48000, &rendered.left, None).unwrap();
        for step in [0.55, 0.7, 0.8, 0.95, 1.1, 1.25] {
            let found = match_with_step(
                vec![(ChainSpec::default(), default_factory())],
                &path,
                0,
                if trial % 3 == 0 { None } else { Some(&di) },
                bass,
                step,
            )
            .unwrap();
            let r = &found.ranked[0];
            assert!(r.after_db <= r.before_db && r.after_db.is_finite());
            let corrected = offline::render(
                &ChainSpec {
                    post: vec![eq_for(&r.tone.bands_db, r.tone.bass_eq)],
                    input_gain_db: r.tone.input_db,
                    master_db: r.tone.output_db,
                    ..Default::default()
                },
                &dry,
                Default::default(),
                default_factory(),
            )
            .unwrap();
            let a = profile(&[rendered.left.clone()], 48000, bass).unwrap();
            let b = profile(&[corrected.left], 48000, bass).unwrap();
            println!(
                "CAL {} {} {} {}",
                step,
                r.before_db,
                r.after_db,
                distance(&a, &b, &[1.; 7])
            );
        }
    }

    #[test]
    fn bass_correction_tracks_low_e_fundamental() {
        let dry = offline::plucked_di(144000, 48000., true);
        let source = [dry.clone(), dry.clone()];
        let gains = [6., -2., 0., 0., 0., 0., 0.];
        let target = measure_eq(&source, &gains, true).unwrap();
        let base = profile(&source, 48000, true).unwrap();
        assert!(target.bands[0] > base.bands[0] + 1.);
        let dir = tempfile::tempdir().unwrap();
        let di = dir.path().join("di.wav");
        let path = dir.path().join("reference.wav");
        offline::write_wav(&di, 48000, &dry, None).unwrap();
        let y = offline::render(
            &ChainSpec {
                post: vec![eq_for(&gains, true)],
                ..Default::default()
            },
            &dry,
            Default::default(),
            default_factory(),
        )
        .unwrap();
        offline::write_wav(&path, 48000, &y.left, None).unwrap();
        let r = match_rigs(
            vec![(ChainSpec::default(), default_factory())],
            &path,
            0,
            Some(&di),
            true,
        )
        .unwrap();
        assert!(r.tone.bass_eq && r.tone.bands_db[0] > 0.);
        assert!(r.ranked[0].after_db < r.ranked[0].before_db);
    }

    #[test]
    fn silent_reference_has_no_tone() {
        assert!(profile(&[vec![0.; FFT * 4]], 48000, false).is_err());
    }
}
