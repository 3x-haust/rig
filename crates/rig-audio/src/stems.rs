//! Read the synchronized stereo float files produced by the multi-instrument separator.
use hound::{SampleFormat, WavReader, WavSpec, WavWriter};
use std::fs::File;
use std::io::BufReader;
use std::path::Path;

pub const TRACKS: [&str; 11] = [
    "vocal",
    "drums",
    "bass",
    "electric-guitar",
    "acoustic-guitar",
    "piano",
    "synth",
    "organ",
    "strings",
    "wind",
    "other",
];
const RATE: u32 = 44_100;
pub(crate) fn reader(path: &Path) -> Result<WavReader<BufReader<File>>, String> {
    let r = WavReader::open(path).map_err(|e| format!("{}: {e}", path.display()))?;
    if r.spec()
        != (WavSpec {
            channels: 2,
            sample_rate: RATE,
            bits_per_sample: 32,
            sample_format: SampleFormat::Float,
        })
        || r.duration() == 0
    {
        return Err("분리 트랙의 오디오 형식이 올바르지 않아요".into());
    }
    Ok(r)
}
pub fn verify(dir: &Path) -> Result<(), String> {
    let frames = reader(&dir.join("mix.wav"))?.duration();
    for name in TRACKS {
        let path = dir.join(format!("{name}.wav"));
        let r = reader(&path)?;
        if r.duration() != frames
            || std::fs::metadata(&path).map_err(|e| e.to_string())?.len() < u64::from(frames) * 8
        {
            return Err(format!("{name} 트랙 길이가 원곡과 달라요"));
        }
    }
    Ok(())
}
pub fn selection(tracks: &[String]) -> Result<Vec<String>, String> {
    if tracks.is_empty() || tracks.iter().any(|s| !TRACKS.contains(&s.as_str())) {
        return Err("들을 악기를 선택해 주세요".into());
    }
    let ordered: Vec<_> = TRACKS
        .iter()
        .filter(|n| tracks.iter().any(|s| s == **n))
        .map(|n| n.to_string())
        .collect();
    if ordered.len() != tracks.len() {
        return Err("같은 트랙이 두 번 들어 있어요".into());
    }
    Ok(ordered)
}
pub fn mix_region(
    dir: &Path,
    tracks: &[String],
    start: f32,
    end: f32,
    path: &Path,
) -> Result<(), String> {
    let tracks = selection(tracks)?;
    // The residual makes the full set sum to the mix. For broad selections read
    // the mix and subtract the missing stems to reduce disk traffic and CPU.
    let mut readers = Vec::new();
    let use_complement = 1 + TRACKS.len() - tracks.len() < tracks.len();
    if use_complement {
        readers.push((reader(&dir.join("mix.wav"))?, 1.0));
    }
    for name in TRACKS {
        let selected = tracks.iter().any(|s| s == name);
        if selected != use_complement {
            let gain = if selected { 1.0 } else { -1.0 };
            readers.push((reader(&dir.join(format!("{name}.wav")))?, gain));
        }
    }
    let frames = readers[0].0.duration();
    let a = (f64::from(start) * f64::from(RATE)).round() as u32;
    let b = ((f64::from(end) * f64::from(RATE)).round() as u32).min(frames);
    if a >= b || !start.is_finite() || !end.is_finite() || start < 0. {
        return Err("빈 재생 구간이에요".into());
    }
    for (r, _) in &mut readers {
        r.seek(a).map_err(|e| e.to_string())?;
    }
    let mut w = WavWriter::create(path, readers[0].0.spec()).map_err(|e| e.to_string())?;
    let mut remaining = (b - a) as usize * 2;
    let mut block = [0f32; 8192];
    while remaining > 0 {
        let len = remaining.min(block.len());
        block[..len].fill(0.);
        for (r, gain) in &mut readers {
            let mut samples = r.samples::<f32>();
            for x in &mut block[..len] {
                *x += *gain
                    * samples
                        .next()
                        .ok_or("분리된 파일이 중간에 끝났어요")?
                        .map_err(|e| e.to_string())?;
            }
        }
        for &sample in &block[..len] {
            w.write_sample(sample).map_err(|e| e.to_string())?;
        }
        remaining -= len;
    }
    w.finalize().map_err(|e| e.to_string())
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn full_set_validation_selection_and_stereo_mix() {
        let tmp = tempfile::tempdir().unwrap();
        let p = tmp.path();
        let src = vec![0.25; 1000];
        let neg = vec![-0.125; 1000];
        for name in std::iter::once("mix").chain(TRACKS) {
            crate::offline::write_wav(&p.join(format!("{name}.wav")), RATE, &src, Some(&neg))
                .unwrap();
        }
        verify(p).unwrap();
        let out = p.join("two.wav");
        mix_region(
            p,
            &["synth".into(), "vocal".into()],
            100. / RATE as f32,
            700. / RATE as f32,
            &out,
        )
        .unwrap();
        let r = reader(&out).unwrap();
        assert_eq!(r.duration(), 600);
        assert_eq!(
            r.into_samples::<f32>()
                .take(2)
                .collect::<Result<Vec<_>, _>>()
                .unwrap(),
            [0.5, -0.25]
        );
        // A guitar-free backing needs just the original and the guitar file.
        let all_but_guitar = TRACKS
            .iter()
            .filter(|n| **n != "electric-guitar")
            .map(|n| n.to_string())
            .collect::<Vec<_>>();
        let original_left = vec![0.75; 1000];
        crate::offline::write_wav(&p.join("mix.wav"), RATE, &original_left, Some(&neg)).unwrap();
        mix_region(p, &all_but_guitar, 0., 300. / RATE as f32, &out).unwrap();
        assert_eq!(
            reader(&out)
                .unwrap()
                .into_samples::<f32>()
                .take(2)
                .collect::<Result<Vec<_>, _>>()
                .unwrap(),
            [0.5, 0.]
        );
        assert!(selection(&["synth".into(), "synth".into()]).is_err());
        assert!(selection(&["../mix".into()]).is_err());
        std::fs::remove_file(p.join("synth.wav")).unwrap();
        assert!(verify(p).is_err());
    }
}
