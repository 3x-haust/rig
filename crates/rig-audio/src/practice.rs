//! Offline phrase extraction, harmonic isolation, monophonic transcription and practice playback.
use crate::player::{decode_window, DecodedAudio};
use crate::{offline, resample};
use realfft::{num_complex::Complex32, RealFftPlanner};
use serde::{Deserialize, Serialize};
use std::path::Path;

const RATE: u32 = 44100;
const FRAME: usize = 4096;
const HOP: usize = 512;

#[derive(Clone, Copy, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Instrument {
    Guitar,
    Bass,
    Vocals,
    Piano,
    Drums,
}

impl Instrument {
    pub fn stem(self) -> &'static str {
        match self {
            Self::Guitar => "guitar",
            Self::Bass => "bass",
            Self::Vocals => "vocals",
            Self::Piano => "piano",
            Self::Drums => "drums",
        }
    }
    fn range(self) -> std::ops::RangeInclusive<u8> {
        match self {
            Self::Bass => 28..=62,
            Self::Guitar => 40..=92,
            _ => 35..=96,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Note {
    pub start: f32,
    pub end: f32,
    pub midi: u8,
    pub string: Option<u8>,
    pub fret: Option<u8>,
}

pub fn excerpt(path: &Path, start: u32, seconds: u32) -> Result<DecodedAudio, String> {
    if !(1..=122).contains(&seconds) || start > 86400 {
        return Err("지원하지 않는 구간 길이예요".into());
    }
    let mut audio = decode_window(path, start, Some(seconds))?;
    for ch in &mut audio.channels {
        if ch.iter().any(|v| !v.is_finite()) {
            return Err("음원에 잘못된 샘플이 있어요".into());
        }
        if audio.sample_rate != RATE {
            *ch = resample::resample(ch, audio.sample_rate.into(), RATE.into());
        }
    }
    audio.sample_rate = RATE;
    Ok(audio)
}

pub fn wav(path: &Path, audio: &DecodedAudio) -> Result<(), String> {
    offline::write_wav(
        path,
        audio.sample_rate,
        &audio.channels[0],
        audio.channels.get(1).map(Vec::as_slice),
    )
}

/// Keep the tracked melody's partials in each channel while preserving stereo phase.
/// The complementary signal is calculated from the original samples after overlap-add.
pub fn isolate(audio: &DecodedAudio, instrument: Instrument) -> Result<DecodedAudio, String> {
    if !matches!(instrument, Instrument::Guitar | Instrument::Bass) {
        return Err("이 악기는 AI 분리 또는 개별 트랙을 선택해 주세요".into());
    }
    let mut planner = RealFftPlanner::<f32>::new();
    let forward = planner.plan_fft_forward(FRAME);
    let inverse = planner.plan_fft_inverse(FRAME);
    let mut scratch = forward.make_scratch_vec();
    let mut inv_scratch = inverse.make_scratch_vec();
    let mut frame = forward.make_input_vec();
    let mut spectra = vec![forward.make_output_vec(); audio.channels.len()];
    let mut energy = vec![0.0; FRAME / 2 + 1];
    let mut mask = energy.clone();
    let bins_per_hz = FRAME as f32 / audio.sample_rate as f32;
    let kernels: Vec<_> = instrument
        .range()
        .map(|midi| {
            let fundamental = 440.0 * 2f32.powf((midi as f32 - 69.0) / 12.0) * bins_per_hz;
            let partials: Vec<_> = (1..=8)
                .map(|h| {
                    (
                        (fundamental * h as f32).round() as usize,
                        1.0 / (h as f32).sqrt(),
                    )
                })
                .collect();
            (fundamental, partials)
        })
        .collect();
    let window: Vec<_> = (0..FRAME)
        .map(|i| (std::f32::consts::PI * (i as f32 + 0.5) / FRAME as f32).sin())
        .collect();
    let len = audio.frames();
    // Estimate persistent energy from a few evenly spaced windows. A sustained note in the
    // playable range keeps its fundamental. Static bass rumble and cymbal/amp whine outside
    // that range otherwise get mistaken for partials of the lead.
    let observations = (len / FRAME).min(36);
    let mut stationary = vec![0.; energy.len()];
    if observations >= 5 {
        let mut levels = vec![vec![0f32; observations]; energy.len()];
        for j in 0..observations {
            let begin = j * (len - FRAME) / (observations - 1);
            for (src, spec) in audio.channels.iter().zip(&mut spectra) {
                for i in 0..FRAME {
                    frame[i] = src[begin + i] * window[i];
                }
                forward
                    .process_with_scratch(&mut frame, spec, &mut scratch)
                    .map_err(|e| e.to_string())?;
                for (row, z) in levels.iter_mut().zip(spec) {
                    row[j] += z.norm_sqr();
                }
            }
        }
        let lowest = kernels[0].0;
        let highest = kernels[kernels.len() - 1].0;
        for (k, row) in levels.iter_mut().enumerate() {
            row.sort_unstable_by(f32::total_cmp);
            let quiet = row[observations / 6].sqrt();
            let loud = row[observations * 5 / 6].sqrt();
            let outside = (k as f32) < lowest - 0.5 || k as f32 > highest * 1.25;
            stationary[k] = quiet
                * if outside {
                    0.95
                } else if loud > quiet * 3.0 {
                    0.5
                } else {
                    0.12
                };
        }
    }
    let mut transient_share = vec![1.; energy.len()];
    let mut output = vec![vec![0.; len]; audio.channels.len()];
    let mut weight = vec![0.; len];
    let mut previous: Option<usize> = None;
    for center in (0..len + FRAME / 2).step_by(HOP) {
        let origin = center as isize - FRAME as isize / 2;
        let lo = (-origin).max(0) as usize;
        let hi = (len as isize - origin).clamp(0, FRAME as isize) as usize;
        energy.fill(0.);
        for (ch, spec) in audio.channels.iter().zip(&mut spectra) {
            frame.fill(0.);
            for i in lo..hi {
                frame[i] = ch[(origin + i as isize) as usize] * window[i];
            }
            forward
                .process_with_scratch(&mut frame, spec, &mut scratch)
                .map_err(|e| e.to_string())?;
            for (bin, z) in energy.iter_mut().zip(spec) {
                *bin += z.norm_sqr();
            }
        }
        for (k, e) in energy.iter_mut().enumerate() {
            let magnitude = e.sqrt();
            *e = (magnitude - stationary[k]).max(0.);
            transient_share[k] = (*e / (magnitude + 1e-8)).clamp(0., 1.);
        }
        let mut best = 0.;
        let mut choice = 0;
        for (j, (_, partials)) in kernels.iter().enumerate() {
            let mut score = 0.;
            for &(k, w) in partials {
                let peak = energy[k - 1].max(energy[k]).max(energy[k + 1]);
                let floor = (energy[k.saturating_sub(3)] + energy[k + 3]) * 0.5;
                score += w * (peak - floor).max(0.);
            }
            // A missing fundamental is common on a distorted guitar. Penalize, but allow it.
            let k = partials[0].0;
            score *= 0.45 + 0.55 * (energy[k] / (score * 0.18 + 1e-6)).min(1.);
            if previous == Some(j) {
                score *= 1.08;
            }
            if score > best {
                best = score;
                choice = j;
            }
        }
        mask.fill(0.);
        if best > 1e-4 {
            previous = Some(choice);
            let pitch = kernels[choice].0;
            for h in 1..=48 {
                let expected = pitch * h as f32;
                if expected > FRAME as f32 * 0.46 {
                    break;
                }
                let width = (1.8 + expected * 0.016).min(pitch * 0.40);
                let from = (expected - width * 2.).max(1.).floor() as usize;
                let to = ((expected + width * 2.).ceil() as usize).min(mask.len() - 1);
                for (k, m) in mask.iter_mut().enumerate().take(to + 1).skip(from) {
                    let distance = (k as f32 - expected).abs() / width;
                    *m = m.max(if distance <= 0.85 {
                        1.
                    } else {
                        (2. - distance).max(0.) / 1.15
                    });
                }
            }
        } else {
            previous = None;
        }
        for (gain, share) in mask.iter_mut().zip(&transient_share) {
            *gain *= share;
        }
        for (ch, spec) in output.iter_mut().zip(&mut spectra) {
            for (z, &m) in spec.iter_mut().zip(&mask) {
                *z *= m;
            }
            spec[0] = Complex32::default();
            inverse
                .process_with_scratch(spec, &mut frame, &mut inv_scratch)
                .map_err(|e| e.to_string())?;
            for i in lo..hi {
                ch[(origin + i as isize) as usize] += frame[i] * window[i] / FRAME as f32;
            }
        }
        for i in lo..hi {
            weight[(origin + i as isize) as usize] += window[i] * window[i];
        }
    }
    for ch in &mut output {
        for (x, w) in ch.iter_mut().zip(&weight) {
            *x /= w.max(1e-6);
        }
    }
    Ok(DecodedAudio {
        sample_rate: audio.sample_rate,
        channels: output,
    })
}

pub fn backing(mix: &DecodedAudio, solo: &DecodedAudio) -> Result<DecodedAudio, String> {
    if mix.sample_rate != solo.sample_rate
        || solo.frames().abs_diff(mix.frames()) > mix.sample_rate as usize / 20
    {
        return Err("같은 시작점과 길이로 내보낸 개별 트랙을 골라 주세요".into());
    }
    let count = mix.channels.len().max(solo.channels.len());
    let channels = (0..count)
        .map(|i| {
            let m = &mix.channels[i.min(mix.channels.len() - 1)];
            let s = &solo.channels[i.min(solo.channels.len() - 1)];
            m.iter()
                .enumerate()
                .map(|(j, x)| x - s.get(j).copied().unwrap_or(0.))
                .collect()
        })
        .collect();
    Ok(DecodedAudio {
        sample_rate: mix.sample_rate,
        channels,
    })
}

pub fn transcribe(audio: &DecodedAudio, instrument: Instrument) -> Vec<Note> {
    if instrument == Instrument::Drums {
        return Vec::new();
    }
    // Use the stronger channel, including on stereo recordings whose channels have opposite phase.
    let Some(source) = audio.channels.iter().max_by(|a, b| {
        let power = |c: &Vec<f32>| {
            c.iter()
                .step_by(16)
                .map(|v| f64::from(*v).powi(2))
                .sum::<f64>()
        };
        power(a).total_cmp(&power(b))
    }) else {
        return Vec::new();
    };
    let rate = 11025.;
    let x = resample::resample(source, audio.sample_rate.into(), rate);
    let hop = 110;
    let mut yin = crate::tuner::Yin::new(rate as f32);
    let n = yin.frame_len();
    let mut padded = vec![0.; n / 2];
    padded.extend(x);
    padded.resize(padded.len() + n / 2, 0.);
    let mut pitches = Vec::new();
    let mut envelope = Vec::new();
    for fr in padded.windows(n).step_by(hop) {
        let midi = yin
            .detect(fr)
            .filter(|(_, c)| *c > 0.76)
            .map(|(hz, _)| (69. + 12. * (hz / 440.).log2()).round() as u8)
            .filter(|m| instrument.range().contains(m));
        pitches.push(midi);
        let center = n / 2;
        let energy = fr[center - hop..center + hop]
            .iter()
            .map(|x| x * x)
            .sum::<f32>()
            / (2 * hop) as f32;
        envelope.push(energy.sqrt());
    }
    let raw = pitches.clone();
    for i in 1..raw.len().saturating_sub(1) {
        if raw[i - 1] == raw[i + 1] {
            pitches[i] = raw[i - 1];
        }
    }
    let mut notes = Vec::new();
    let mut begin = 0;
    let mut prev_fret = 4u8;
    while begin < pitches.len() {
        let mut end = begin + 1;
        while end < pitches.len() && pitches[end] == pitches[begin] {
            // A new pick can have the same pitch as the ringing note. Split only on a
            // sharp energy rise after the preceding note has been stable for 80 ms.
            if end - begin >= 8
                && envelope[end] > 0.008
                && envelope[end] > 1.35 * envelope[end - 1]
                && envelope[end] > 2.1 * envelope[end - 3]
            {
                break;
            }
            end += 1;
        }
        if let Some(midi) = pitches[begin].filter(|_| end - begin >= 5) {
            let tuning: &[u8] = match instrument {
                Instrument::Guitar => &[64, 59, 55, 50, 45, 40],
                Instrument::Bass => &[43, 38, 33, 28],
                _ => &[],
            };
            let pos = tuning
                .iter()
                .enumerate()
                .filter_map(|(i, &base)| {
                    midi.checked_sub(base)
                        .filter(|f| *f <= 24)
                        .map(|f| (i as u8 + 1, f))
                })
                .min_by_key(|(_, f)| f.abs_diff(prev_fret) as u16 * 2 + *f as u16 / 4);
            if let Some((_, f)) = pos {
                prev_fret = f;
            }
            let sec = hop as f32 / rate as f32;
            notes.push(Note {
                start: begin as f32 * sec,
                end: (end as f32 * sec).min(audio.frames() as f32 / audio.sample_rate as f32),
                midi,
                string: pos.map(|p| p.0),
                fret: pos.map(|p| p.1),
            });
        }
        begin = end;
    }
    notes
}

/// Format 0, 480 PPQ, explicit 120 BPM. At this tempo, 960 ticks represent one second.
pub fn midi(notes: &[Note]) -> Vec<u8> {
    fn delta(out: &mut Vec<u8>, mut v: u32) {
        let mut buf = [0; 5];
        let mut i = 4;
        buf[i] = (v & 127) as u8;
        while v > 127 {
            v >>= 7;
            i -= 1;
            buf[i] = (v as u8 & 127) | 128;
        }
        out.extend_from_slice(&buf[i..]);
    }
    let mut track = vec![0, 0xff, 0x51, 3, 7, 0xa1, 0x20];
    let mut last = 0;
    for note in notes {
        let start = ((note.start * 960.).round() as u32).max(last);
        let end = ((note.end * 960.).round() as u32).max(start + 1);
        delta(&mut track, start - last);
        track.extend([0x90, note.midi, 90]);
        delta(&mut track, end - start);
        track.extend([0x80, note.midi, 0]);
        last = end;
    }
    track.extend([0, 0xff, 0x2f, 0]);
    let mut bytes = b"MThd\0\0\0\x06\0\0\0\x01\x01\xe0MTrk".to_vec();
    bytes.extend((track.len() as u32).to_be_bytes());
    bytes.extend(track);
    bytes
}

type Writer = hound::WavWriter<std::io::BufWriter<std::fs::File>>;
fn writer(path: &Path, n: usize) -> Result<Writer, String> {
    hound::WavWriter::create(
        path,
        hound::WavSpec {
            channels: n as u16,
            sample_rate: RATE,
            bits_per_sample: 32,
            sample_format: hound::SampleFormat::Float,
        },
    )
    .map_err(|e| e.to_string())
}
fn append(
    w: &mut Writer,
    a: &DecodedAudio,
    range: std::ops::Range<usize>,
    count: usize,
) -> Result<(), String> {
    for i in range {
        for ch in 0..count {
            w.write_sample(a.channels[ch.min(a.channels.len() - 1)][i])
                .map_err(|e| e.to_string())?;
        }
    }
    Ok(())
}
pub struct Parts {
    pub duration: f32,
    pub notes: Vec<Note>,
}
/// Stream the requested interval through short overlapping analysis windows. The extra second
/// provides pitch and filter context on both sides of an internal file boundary.
pub fn prepare(
    input: &Path,
    start: u32,
    seconds: Option<u32>,
    instrument: Instrument,
    stem: Option<(&Path, u32)>,
    dir: &Path,
    mix_only: bool,
    checkpoint: impl Fn(u32) -> Result<(), String>,
) -> Result<Parts, String> {
    let limit = seconds.unwrap_or(900);
    if start > 86400 || limit == 0 || limit > 900 {
        return Err("한 번에 최대 15분을 선택할 수 있어요".into());
    }
    let mut written = 0usize;
    let mut offset = 0;
    let mut writers: Vec<Writer> = Vec::new();
    let mut notes: Vec<Note> = Vec::new();
    while offset < limit {
        checkpoint(offset)?;
        let left = u32::from(offset > 0);
        let span = 20.min(limit - offset);
        let mix = excerpt(input, start + offset - left, span + left + 1)?;
        let a = (left * RATE) as usize;
        let b = (a + (span * RATE) as usize).min(mix.frames());
        if b <= a {
            break;
        }
        let has_more = mix.frames() > b;
        if writers.is_empty() {
            writers.push(writer(&dir.join("mix.wav"), 2)?);
            if !mix_only {
                for name in ["solo.wav", "backing.wav"] {
                    writers.push(writer(&dir.join(name), 2)?);
                }
            }
        }
        append(&mut writers[0], &mix, a..b, 2)?;
        if !mix_only {
            let solo = if let Some((path, stem_start)) = stem {
                excerpt(path, stem_start + offset - left, span + left + 1)?
            } else {
                isolate(&mix, instrument)?
            };
            let rest = backing(&mix, &solo)?;
            // A separately encoded stem can differ by a few codec padding samples.
            let mut solo = solo;
            for ch in &mut solo.channels {
                ch.resize(mix.frames(), 0.);
            }
            append(&mut writers[1], &solo, a..b, 2)?;
            append(&mut writers[2], &rest, a..b, 2)?;
            let trim = a as f32 / RATE as f32;
            let duration = (b - a) as f32 / RATE as f32;
            for mut n in transcribe(&solo, instrument) {
                n.start = (n.start - trim).clamp(0., duration);
                n.end = (n.end - trim).clamp(0., duration);
                if n.end <= n.start {
                    continue;
                }
                n.start += offset as f32;
                n.end += offset as f32;
                if let Some(prev) = notes.last_mut().filter(|prev| {
                    offset > 0
                        && (n.start - offset as f32).abs() < 0.001
                        && prev.midi == n.midi
                        && (prev.end - n.start).abs() < 0.002
                }) {
                    prev.end = n.end;
                } else {
                    notes.push(n);
                }
            }
        }
        written += b - a;
        offset += span;
        if !has_more {
            break;
        }
        if offset == limit && seconds.is_none() {
            return Err("15분을 넘는 음원은 구간을 선택해 주세요".into());
        }
    }
    for w in writers {
        w.finalize().map_err(|e| e.to_string())?;
    }
    Ok(Parts {
        duration: written as f32 / RATE as f32,
        notes,
    })
}

/// Stereo-linked WSOLA. One shared alignment offset preserves the stereo image.
pub fn slow(audio: &DecodedAudio, percent: u32) -> Result<DecodedAudio, String> {
    if !matches!(percent, 50 | 75 | 100) {
        return Err("지원하지 않는 재생 속도예요".into());
    }
    if percent == 100 {
        return Ok(audio.clone());
    }
    let speed = percent as f64 / 100.;
    let len = audio.frames();
    let target = (len as f64 / speed).round() as usize;
    let hop = (audio.sample_rate as usize / 50).max(8);
    let radius = hop / 2;
    let mut out = vec![vec![0.; target]; audio.channels.len()];
    let head = hop.min(len).min(target);
    for (dst, src) in out.iter_mut().zip(&audio.channels) {
        dst[..head].copy_from_slice(&src[..head]);
    }
    let guide = audio
        .channels
        .iter()
        .enumerate()
        .max_by(|(_, a), (_, b)| {
            let power = |c: &[f32]| {
                c.iter()
                    .step_by(32)
                    .map(|x| f64::from(*x).powi(2))
                    .sum::<f64>()
            };
            power(a).total_cmp(&power(b))
        })
        .map_or(0, |(i, _)| i);
    let mut previous = 0;
    for pos in (hop..target).step_by(hop) {
        let wanted = ((pos as f64 * speed).round() as usize).min(len.saturating_sub(1));
        let prev = (previous + hop).min(len);
        let overlap = hop.min(len.saturating_sub(prev)).min(target - pos);
        let mut best = wanted;
        let mut score = f32::NEG_INFINITY;
        let hi = (wanted + radius).min(len.saturating_sub(overlap.max(1)));
        let lo = wanted.saturating_sub(radius).min(hi);
        let channel = &audio.channels[guide];
        // Prefer the nominal position for silence and equally correlated periodic candidates.
        if overlap > 8 {
            let energy: f32 = (0..overlap)
                .step_by(4)
                .map(|j| channel[prev + j].powi(2))
                .sum();
            if energy > 1e-8 {
                for i in (lo..=hi).step_by(2) {
                    let (mut dot, mut norm) = (0., 0.);
                    for j in (0..overlap).step_by(4) {
                        let v = channel[i + j];
                        dot += v * channel[prev + j];
                        norm += v * v;
                    }
                    let value = dot / (energy * norm + 1e-15).sqrt()
                        - 0.002 * (wanted.abs_diff(i) as f32 / radius.max(1) as f32);
                    if value > score {
                        score = value;
                        best = i;
                    }
                }
            }
        }
        for (dst, src) in out.iter_mut().zip(&audio.channels) {
            for j in 0..hop.min(target - pos) {
                let alpha = (j as f32 / hop as f32).min(1.);
                let old = src.get(prev + j).copied().unwrap_or(0.);
                let new = src.get(best + j).copied().unwrap_or(0.);
                dst[pos + j] = old * (1. - alpha) + new * alpha;
            }
        }
        previous = best;
    }
    Ok(DecodedAudio {
        sample_rate: audio.sample_rate,
        channels: out,
    })
}

/// Render the transcribed line on a simple plucked tone so it can be compared with the recording.
pub fn note_guide(path: &Path, notes: &[Note], duration: f32) -> Result<(), String> {
    let frames = (duration * RATE as f32).round() as usize;
    let mut file = writer(path, 1)?;
    let mut cursor = 0;
    for note in notes {
        let first = ((note.start * RATE as f32).round() as usize).clamp(cursor, frames);
        let last = ((note.end * RATE as f32).round() as usize).clamp(first, frames);
        for _ in cursor..first {
            file.write_sample(0f32).map_err(|e| e.to_string())?;
        }
        let increment =
            std::f32::consts::TAU * 440. * 2f32.powf((note.midi as f32 - 69.) / 12.) / RATE as f32;
        let mut phase: f32 = 0.;
        for i in first..last {
            let age = (i - first) as f32 / RATE as f32;
            let tail = (last - i) as f32 / RATE as f32;
            let envelope = (age / 0.008).min(1.) * (tail / 0.022).min(1.) / (1. + 3. * age);
            let signal = (phase.sin() + 0.28 * (2. * phase).sin() + 0.10 * (3. * phase).sin())
                * envelope
                * 0.22;
            file.write_sample(signal).map_err(|e| e.to_string())?;
            phase = (phase + increment) % std::f32::consts::TAU;
        }
        cursor = last;
    }
    for _ in cursor..frames {
        file.write_sample(0f32).map_err(|e| e.to_string())?;
    }
    file.finalize().map_err(|e| e.to_string())
}

/// Tab columns represent successive notes. The timestamp and note durations preserve timing.
pub fn tablature(notes: &[Note], instrument: Instrument, start: u32) -> Option<String> {
    use std::fmt::Write as _;
    let strings: &[&str] = match instrument {
        Instrument::Guitar => &["e", "B", "G", "D", "A", "E"],
        Instrument::Bass => &["G", "D", "A", "E"],
        _ => return None,
    };
    let mut result = format!(
        "RIG TAB · {} · standard tuning\nTime in seconds from the start of the recording.\n",
        instrument.stem()
    );
    for phrase in notes.chunks(10) {
        result.push_str("\nTime  ");
        for note in phrase {
            let _ = write!(result, "{:>8.2}", f64::from(start) + f64::from(note.start));
        }
        result.push_str("\nLength");
        for note in phrase {
            let _ = write!(result, "{:>8.2}", note.end - note.start);
        }
        result.push('\n');
        for (i, label) in strings.iter().enumerate() {
            let _ = write!(result, "{label:>5}|");
            for note in phrase {
                let fret = if note.string == Some(i as u8 + 1) {
                    note.fret.map(|f| f.to_string()).unwrap_or_default()
                } else {
                    String::new()
                };
                let _ = write!(result, "{fret:->8}");
            }
            result.push_str("|\n");
        }
    }
    Some(result)
}
