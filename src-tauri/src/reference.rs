use std::path::PathBuf;
use std::process::Stdio;
use std::time::Duration;
use tokio::process::Command;

use crate::engine::{reference_chain, ChainSpec};

fn youtube_id(link: &str) -> Option<String> {
    let url = reqwest::Url::parse(link.trim()).ok()?;
    if url.scheme() != "https" {
        return None;
    }
    let id = match url.host_str()? {
        "youtu.be" => url.path().strip_prefix('/')?.to_owned(),
        "youtube.com" | "www.youtube.com" | "m.youtube.com" => match url.path() {
            "/watch" => url.query_pairs().find(|(k, _)| k == "v")?.1.into_owned(),
            p => p.strip_prefix("/shorts/")?.to_owned(),
        },
        _ => return None,
    };
    (id.len() == 11
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')))
    .then_some(id)
}

#[tauri::command]
pub async fn reference_clipboard_url() -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/pbpaste")
            .args(["-Prefer", "txt"])
            .output()
            .await
            .map_err(|_| "클립보드를 읽을 수 없어요")?;
        let text = std::str::from_utf8(&output.stdout).unwrap_or("").trim();
        if output.status.success() && youtube_id(text).is_some() {
            return Ok(text.to_owned());
        }
        return Err("클립보드에 유튜브 영상 링크가 없어요".into());
    }
    #[cfg(not(target_os = "macos"))]
    Err("주소 입력란에 클립보드의 링크를 붙여넣어 주세요".into())
}

fn media_tool(name: &str) -> Command {
    // Finder-launched apps do not inherit the user's Homebrew PATH.
    #[cfg(target_os = "macos")]
    for dir in ["/opt/homebrew/bin", "/usr/local/bin"] {
        let path = PathBuf::from(dir).join(name);
        if path.is_file() {
            return Command::new(path);
        }
    }
    Command::new(name)
}

pub(crate) async fn youtube_excerpt(
    link: &str,
    start: u32,
    seconds: u32,
    dest: &std::path::Path,
) -> Result<(), String> {
    let id = youtube_id(link).ok_or("유튜브 영상 링크를 확인해 주세요")?;
    let url = format!("https://www.youtube.com/watch?v={id}");
    let mut lookup = media_tool("yt-dlp");
    lookup
        .args([
            "--ignore-config",
            "--no-playlist",
            "--no-cache-dir",
            "--no-plugin-dirs",
            "--socket-timeout",
            "10",
            "--retries",
            "1",
            "-f",
            "bestaudio[ext=m4a]/bestaudio",
            "--get-url",
            "--",
            &url,
        ])
        .kill_on_drop(true)
        .stderr(Stdio::piped());
    let media = tokio::time::timeout(Duration::from_secs(35), lookup.output())
        .await
        .map_err(|_| "유튜브 응답 시간이 초과됐어요")?
        .map_err(|_| "유튜브 링크를 열려면 yt-dlp와 FFmpeg를 설치해 주세요")?;
    let source = std::str::from_utf8(&media.stdout)
        .ok()
        .map(str::trim)
        .unwrap_or("");
    if !media.status.success() || !reqwest::Url::parse(source).is_ok_and(|u| u.scheme() == "https")
    {
        let diagnostics = String::from_utf8_lossy(&media.stderr).to_lowercase();
        if diagnostics.contains("failed to resolve")
            || diagnostics.contains("temporary failure in name resolution")
            || diagnostics.contains("getaddrinfo failed")
        {
            return Err("유튜브 서버에 연결할 수 없어요. 인터넷 연결과 DNS를 확인해 주세요".into());
        }
        return Err("이 영상의 오디오를 열 수 없어요. 오디오 파일을 선택할 수도 있어요".into());
    }
    let mut decode = media_tool("ffmpeg");
    decode
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "https,tls,tcp,httpproxy,crypto",
            "-ss",
            &start.to_string(),
            "-i",
            source,
            "-map",
            "0:a:0",
            "-t",
            &seconds.to_string(),
            "-vn",
            "-ar",
            "48000",
            "-ac",
            "2",
            "-y",
        ])
        .arg(dest)
        .kill_on_drop(true)
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let status = tokio::time::timeout(Duration::from_secs(60), decode.status())
        .await
        .map_err(|_| "영상 구간을 읽는 시간이 초과됐어요")?
        .map_err(|_| "FFmpeg를 실행할 수 없어요")?;
    if !status.success() {
        return Err("영상 구간을 읽을 수 없어요".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn engine_match_reference(
    spec: ChainSpec,
    alternatives: Option<Vec<ChainSpec>>,
    file: Option<PathBuf>,
    youtube: Option<String>,
    start: u32,
    di: Option<PathBuf>,
    bass: bool,
) -> Result<rig_audio::tone::RigMatch, String> {
    static ACTIVE: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
    let _guard = ACTIVE.try_lock().map_err(|_| "이미 톤을 분석하고 있어요")?;
    if start > 86400 {
        return Err("시작 시간은 24시간 이내로 골라 주세요".into());
    }
    let temp;
    let (path, start) = match (file, youtube) {
        (Some(path), None) => (path, start),
        (None, Some(url)) => {
            temp = tempfile::tempdir().map_err(|e| e.to_string())?;
            let path = temp.path().join("excerpt.wav");
            youtube_excerpt(&url, start, 12, &path).await?;
            (path, 0)
        }
        _ => return Err("오디오 파일이나 유튜브 링크 하나를 골라 주세요".into()),
    };
    tauri::async_runtime::spawn_blocking(move || {
        let alternatives = alternatives.unwrap_or_default();
        if alternatives.len() > 15 {
            return Err("비교할 리그가 너무 많아요".into());
        }
        let rigs = std::iter::once(spec)
            .chain(alternatives)
            .map(reference_chain)
            .collect::<Result<Vec<_>, _>>()?;
        rig_audio::tone::match_rigs(rigs, &path, start, di.as_deref(), bass)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reference_command_identifies_a_rendered_drive_before_eq() {
        let dir = tempfile::tempdir().unwrap();
        let dry = rig_audio::offline::plucked_di(72000, 48000., false);
        let di = dir.path().join("di.wav");
        let sample = dir.path().join("solo.wav");
        rig_audio::offline::write_wav(&di, 48000, &dry, None).unwrap();
        let drive: ChainSpec = serde_json::from_value(serde_json::json!({
          "pre":[{"id":"drive","kind":"dsp","family":"drive","params":[8.,5.,6.]}]
        })).unwrap();
        let (chain, factory) = reference_chain(drive.clone()).unwrap();
        let out = rig_audio::offline::render(&chain, &dry, Default::default(), factory).unwrap();
        rig_audio::offline::write_wav(&sample, 48000, &out.left, Some(&out.right)).unwrap();
        let found = tauri::async_runtime::block_on(engine_match_reference(
            Default::default(), Some(vec![drive]), Some(sample), None, 0, Some(di), false
        )).unwrap();
        assert_eq!(found.candidate, 1);
        assert!(found.tone.bands_db.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn accepts_only_video_ids_from_youtube() {
        assert_eq!(
            youtube_id("https://youtu.be/abc-def_123?t=20").as_deref(),
            Some("abc-def_123")
        );
        assert_eq!(youtube_id("https://www.youtube.com/watch?v=eua_ZjPrcB8").as_deref(), Some("eua_ZjPrcB8"));
        assert!(youtube_id("https://not-youtube.com/watch?v=abc-def_123").is_none());
        assert!(youtube_id("https://youtube.com/playlist?list=abc-def_123").is_none());
    }
}
