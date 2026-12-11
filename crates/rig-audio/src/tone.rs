//! Offline reference matching. Compare loudness-independent octave bands and dynamics after
//! rendering a dry performance through the same circuits, captures and cabinet as the live rack.
use crate::{blocks::DspFactory, offline, player, ChainSpec};
use realfft::RealFftPlanner;
use serde::Serialize;
use std::path::Path;

const BANDS: [f32; 7] = [100., 200., 400., 800., 1600., 3200., 6400.];
const FFT: usize = 2048;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Tone {
    pub input_db: f32,
    pub bands_db: [f32; 7],
    pub output_db: f32,
}

/// Native post-chain graphic EQ. Indices 0..7 are band gains in dB, index 7 is output trim.
pub(crate) struct ReferenceEq(rig_dsp::fam::eq::Eq);

impl ReferenceEq {
    pub fn new() -> Self {
        use rig_dsp::Block;
        let mut eq = rig_dsp::fam::eq::Eq::new();
        eq.set_param(0, BANDS.len() as f32);
        for (i, hz) in BANDS.iter().enumerate() {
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

fn profile(channels: &[Vec<f32>], rate: u32) -> Result<Profile, String> {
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
            let band = (hz / BANDS[0]).log2().round();
            (hz > 0.0 && (0.0..7.).contains(&band)).then_some((k, band as usize))
        })
        .collect();
    let mut energy = [0.0f64; 7];
    let (mut power, mut crests, mut count) = (0.0, 0.0, 0usize);
    let mut levels = Vec::new();
    for ch in channels {
        for frame in ch.chunks_exact(FFT) {
            let ms = frame.iter().map(|v| v * v).sum::<f32>() / FFT as f32;
            levels.push(10. * ms.max(1e-8).log10());
            if !ms.is_finite() || ms < 1e-8 {
                continue;
            }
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
pub struct RigMatch {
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
    if rigs.is_empty() || rigs.len() > 16 {
        return Err("비교할 리그 수를 확인해 주세요".into());
    }
    let audio = player::decode_window(path, start, Some(12))?;
    let target = profile(&audio.channels, audio.sample_rate)?;
    let dry = if let Some(path) = di {
        let clip = player::decode_window(path, 0, Some(4))?;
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
    let mut winner = 0;
    if rigs.len() > 1 {
        // Select a sounding passage even when the DI starts with silence.
        let peak = dry
            .chunks(24000)
            .enumerate()
            .max_by(|(_, a), (_, b)| {
                let energy = |ch: &[f32]| ch.iter().map(|s| s * s).sum::<f32>();
                energy(a).total_cmp(&energy(b))
            })
            .map_or(0, |(i, _)| i * 24000);
        let count = dry.len().min(96000);
        let offset = peak.saturating_sub(24000).min(dry.len() - count);
        let mut best = f32::INFINITY;
        let mut last_error = String::from("비교할 수 있는 리그가 없어요");
        for (i, (spec, factory)) in rigs.iter().enumerate() {
            let measured =
                offline::render(spec, &dry[offset..offset + count], opts, factory.clone())
                    .and_then(|y| profile(&[y.left, y.right], 48000));
            match measured {
                Ok(src) => {
                    let deltas = std::array::from_fn::<_, 7, _>(|b| target.bands[b] - src.bands[b]);
                    let mut total = 0.;
                    let mut weight = 0.;
                    for (b, d) in deltas.iter().enumerate() {
                        let w = ((src.bands[b].min(target.bands[b]) + 55.) / 25.).clamp(0., 1.);
                        total += w * d * d;
                        weight += w;
                    }
                    let score = total / weight.max(1.)
                        + (src.crest - target.crest).powi(2)
                        + 0.35 * (src.dynamics - target.dynamics).powi(2)
                        + if i == 0 { 0. } else { 0.12 };
                    if score < best {
                        best = score;
                        winner = i;
                    }
                }
                Err(e) => last_error = e,
            }
        }
        if !best.is_finite() {
            return Err(last_error);
        }
    }
    let (mut spec, factory) = rigs.into_iter().nth(winner).unwrap();
    let input = spec.input_gain_db;
    spec.master_db = 0.;
    let mut best = None;
    let mut score = f32::INFINITY;
    let mut base_level = 0.;
    for drive in [0., -9., 9.] {
        spec.input_gain_db = input + drive;
        let y = offline::render(
            &spec,
            &dry,
            offline::RenderOptions {
                block: 128,
                ..Default::default()
            },
            factory.clone(),
        )?;
        let rendered = [y.left, y.right];
        let Ok(src) = profile(&rendered, 48000) else {
            continue;
        };
        if best.is_none() {
            base_level = src.level;
        }
        let delta: [f32; 7] = std::array::from_fn(|i| target.bands[i] - src.bands[i]);
        // A note absent from either phrase is weak evidence for changing a knob.
        let weights: [f32; 7] = std::array::from_fn(|i| {
            ((src.bands[i].min(target.bands[i]) + 55.) / 25.).clamp(0., 1.)
        });
        let norm = weights.iter().sum::<f32>().max(1.);
        let distance = delta
            .iter()
            .zip(weights)
            .map(|(d, w)| d * d * w)
            .sum::<f32>()
            / norm
            + (src.crest - target.crest).powi(2)
            + drive.abs() * 0.12;
        if distance < score {
            score = distance;
            best = Some((
                Tone {
                    input_db: drive,
                    output_db: (base_level - src.level).clamp(-12., 6.),
                    bands_db: std::array::from_fn(|i| (0.8 * delta[i] * weights[i]).clamp(-9., 9.)),
                },
                rendered,
                weights,
            ));
        }
    }
    let (mut tone, source, weights) =
        best.ok_or("현재 리그 출력이 너무 작아요. 게이트나 입력 레벨을 확인해 주세요")?;
    // Neighboring graphic EQ bands overlap. Listen to the actual EQ output and keep a
    // refinement only if it moves the measured spectrum closer to the reference.
    let mut gains = tone.bands_db;
    let mut best_error = f32::INFINITY;
    for _ in 0..3 {
        let measured = measure_eq(&source, &gains)?;
        let residual: [f32; 7] = std::array::from_fn(|i| target.bands[i] - measured.bands[i]);
        let error = residual
            .iter()
            .zip(weights)
            .map(|(d, w)| d * d * w)
            .sum::<f32>();
        if error >= best_error {
            break;
        }
        best_error = error;
        tone.bands_db = gains;
        tone.output_db = (base_level - measured.level).clamp(-12., 6.);
        for i in 0..7 {
            gains[i] = (gains[i] + 0.6 * weights[i] * residual[i]).clamp(-9., 9.);
        }
    }
    Ok(RigMatch {
        candidate: winner,
        tone,
    })
}

fn measure_eq(source: &[Vec<f32>; 2], gains: &[f32; 7]) -> Result<Profile, String> {
    use rig_dsp::Block;
    let mut eq = ReferenceEq::new();
    for (i, &gain) in gains.iter().enumerate() {
        eq.set_param(i, gain);
    }
    eq.prepare(48000., 128);
    let [mut left, mut right] = source.clone();
    for (l, r) in left.chunks_mut(128).zip(right.chunks_mut(128)) {
        eq.process(&mut rig_dsp::Buffers { l, r, stereo: true });
    }
    profile(&[left, right], 48000)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::blocks::default_factory;
    use crate::{BlockKind, BlockSpec};

    fn eq(gains: &[f32; 7]) -> BlockSpec {
        let mut params = gains.to_vec();
        params.push(0.);
        BlockSpec {
            id: "reference:tone".into(),
            kind: BlockKind::Dsp {
                family: "reference-eq".into(),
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
        let measured = |x| profile(&[x], 48000).unwrap().bands;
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
    fn silent_reference_has_no_tone() {
        assert!(profile(&[vec![0.; FFT * 4]], 48000).is_err());
    }
}
