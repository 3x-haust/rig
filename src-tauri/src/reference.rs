use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tauri::Manager;
use tokio::process::Command;

use crate::engine::{reference_chain, ChainSpec};

fn youtube_id(link: &str) -> Option<String> {
    let url = reqwest::Url::parse(link.trim()).ok()?;
    if url.scheme() != "https" {
        return None;
    }
    let id = match url.host_str()? {
        "youtu.be" => url
            .path()
            .trim_end_matches('/')
            .strip_prefix('/')?
            .to_owned(),
        "youtube.com" | "www.youtube.com" | "m.youtube.com" | "music.youtube.com" => {
            match url.path().trim_end_matches('/') {
                "/watch" => url.query_pairs().find(|(k, _)| k == "v")?.1.into_owned(),
                p => p
                    .strip_prefix("/shorts/")
                    .or_else(|| p.strip_prefix("/live/"))
                    .or_else(|| p.strip_prefix("/embed/"))?
                    .to_owned(),
            }
        }
        _ => return None,
    };
    (id.len() == 11
        && id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_')))
    .then_some(id)
}

#[tauri::command]
pub async fn reference_clipboard_url(allow_blocks: Option<bool>) -> Result<String, String> {
    #[cfg(target_os = "macos")]
    {
        let output = Command::new("/usr/bin/pbpaste")
            .args(["-Prefer", "txt"])
            .output()
            .await
            .map_err(|_| "클립보드를 읽을 수 없어요")?;
        let text = std::str::from_utf8(&output.stdout).unwrap_or("").trim();
        // On macOS the app menu owns Cmd+V outside text fields. Only signal
        // an internal block paste, never pass unrelated clipboard data to JS.
        if output.status.success() && allow_blocks == Some(true) && text.starts_with("RIG-BLOCKS:")
        {
            return Ok(String::new());
        }
        if output.status.success() && youtube_id(text).is_some() {
            return Ok(text.to_owned());
        }
        return Err("클립보드에 유튜브 영상 링크가 없어요".into());
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = allow_blocks;
        Err("주소 입력란에 클립보드의 링크를 붙여넣어 주세요".into())
    }
}

pub(crate) fn media_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    app.path()
        .resource_dir()
        .map(|dir| dir.join("media/bin"))
        .map_err(|_| "앱의 유튜브 도구를 찾지 못했어요".to_owned())
}

fn media_tool(dir: &Path, name: &str) -> Result<PathBuf, String> {
    let path = dir.join(format!("{name}{}", std::env::consts::EXE_SUFFIX));
    if !path.is_file() {
        return Err("앱에 유튜브 도구가 누락됐어요. RIG를 다시 설치해 주세요".into());
    }
    Ok(path)
}

fn command(path: PathBuf) -> Command {
    let mut cmd = Command::new(path);
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    cmd.stdin(Stdio::null()).kill_on_drop(true);
    cmd
}

pub(crate) async fn youtube_excerpt(
    dir: &Path,
    link: &str,
    start: u32,
    seconds: u32,
    dest: &std::path::Path,
) -> Result<(), String> {
    let id = youtube_id(link).ok_or("유튜브 영상 링크를 확인해 주세요")?;
    let url = format!("https://www.youtube.com/watch?v={id}");
    let js = media_tool(dir, "qjs")?;
    let mut lookup = command(media_tool(dir, "yt-dlp")?);
    let mut decode = command(media_tool(dir, "ffmpeg")?);
    lookup
        .args([
            "--ignore-config",
            "--no-playlist",
            "--no-cache-dir",
            "--no-plugin-dirs",
            "--no-remote-components",
            "--no-js-runtimes",
            "--js-runtimes",
            &format!("quickjs:{}", js.display()),
            "--socket-timeout",
            "10",
            "--retries",
            "1",
            "-f",
            "bestaudio[ext=m4a]/bestaudio/best[acodec!=none]",
            "--get-url",
            "--",
            &url,
        ])
        .stderr(Stdio::piped());
    let media = tokio::time::timeout(Duration::from_secs(35), lookup.output())
        .await
        .map_err(|_| "유튜브 응답 시간이 초과됐어요")?
        .map_err(|_| "앱에서 유튜브 도구를 실행하지 못했어요")?;
    let source = std::str::from_utf8(&media.stdout)
        .ok()
        .map(str::trim)
        .unwrap_or("");
    if !media.status.success()
        || !reqwest::Url::parse(source).is_ok_and(|u| {
            u.scheme() == "https"
                && u.host_str()
                    .is_some_and(|host| host.ends_with(".googlevideo.com"))
        })
    {
        let diagnostics = String::from_utf8_lossy(&media.stderr).to_lowercase();
        if diagnostics.contains("failed to resolve")
            || diagnostics.contains("temporary failure in name resolution")
            || diagnostics.contains("getaddrinfo failed")
        {
            return Err("유튜브 서버에 연결할 수 없어요. 인터넷 연결과 DNS를 확인해 주세요".into());
        }
        if diagnostics.contains("sign in") || diagnostics.contains("private video") {
            return Err("로그인이 필요한 영상이에요. 공개 영상이나 음원 파일을 골라 주세요".into());
        }
        if diagnostics.contains("video is unavailable") || diagnostics.contains("video unavailable")
        {
            return Err(
                "지금 재생할 수 없는 영상이에요. 다른 링크나 음원 파일을 골라 주세요".into(),
            );
        }
        return Err("이 영상의 오디오를 열 수 없어요. 오디오 파일을 선택할 수도 있어요".into());
    }
    decode
        .args([
            "-nostdin",
            "-loglevel",
            "error",
            "-protocol_whitelist",
            "https,tls,tcp,httpproxy,crypto",
            "-rw_timeout",
            "15000000",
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
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    let status = tokio::time::timeout(Duration::from_secs(60), decode.status())
        .await
        .map_err(|_| "영상 구간을 읽는 시간이 초과됐어요")?
        .map_err(|_| "앱에서 영상 구간을 변환하지 못했어요")?;
    if !status.success() || !dest.metadata().is_ok_and(|m| m.len() > 1024) {
        return Err("영상 구간을 읽을 수 없어요. 시작 시간을 확인해 주세요".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn engine_match_reference(
    app: tauri::AppHandle,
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
            youtube_excerpt(&media_dir(&app)?, &url, start, 12, &path).await?;
            (path, 0)
        }
        _ => return Err("오디오 파일이나 유튜브 링크 하나를 골라 주세요".into()),
    };
    match_clip(spec, alternatives, path, start, di, bass).await
}

async fn match_clip(
    spec: ChainSpec,
    alternatives: Option<Vec<ChainSpec>>,
    path: PathBuf,
    start: u32,
    di: Option<PathBuf>,
    bass: bool,
) -> Result<rig_audio::tone::RigMatch, String> {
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
    #[ignore = "requires the bundled media tools and a public YouTube connection"]
    fn bundled_youtube_tone() {
        let bin = std::env::var_os("RIG_TEST_MEDIA_DIR")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("media/bin"));
        let temp = tempfile::tempdir().unwrap();
        let path = temp.path().join("excerpt.wav");
        let inputs = std::env::var_os("RIG_TEST_CHAINS").map(PathBuf::from);
        let mut specs = inputs
            .as_ref()
            .map(|f| serde_json::from_slice::<Vec<ChainSpec>>(&std::fs::read(f).unwrap()).unwrap())
            .unwrap_or_else(|| vec![ChainSpec::default()]);
        let first = specs.remove(0);
        let found = tauri::async_runtime::block_on(async {
            youtube_excerpt(&bin, "https://youtu.be/aqz-KE-bpKQ", 20, 12, &path)
                .await
                .unwrap();
            let (samples, rate) = rig_audio::offline::read_mono(&path, None).unwrap();
            assert_eq!(rate, 48000);
            assert!((11 * rate as usize..=12 * rate as usize).contains(&samples.len()));
            match_clip(first, Some(specs), path, 0, None, false)
                .await
                .unwrap()
        });
        assert!(found.tone.bands_db.iter().all(|v| v.is_finite()));
        assert!(!found.ranked.is_empty());
        if let Some(file) = inputs {
            std::fs::write(
                file.with_extension("match.json"),
                serde_json::to_vec(&found).unwrap(),
            )
            .unwrap();
        }
    }

    // Input is the output of scripts/factory-chains.mjs with local NAM/IR paths.
    #[test]
    #[ignore = "requires RIG_SCENE_SPECS and a local sound library"]
    fn render_factory_scenes() {
        use rig_audio::offline::{plucked_di, render, write_wav, RenderOptions};
        #[derive(serde::Deserialize)]
        struct Scene {
            spec: ChainSpec,
            instrument: String,
        }
        let file = PathBuf::from(std::env::var_os("RIG_SCENE_SPECS").unwrap());
        let scenes: Vec<Scene> = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
        let out = file.with_extension("renders");
        std::fs::create_dir_all(&out).unwrap();
        for (i, scene) in scenes.into_iter().enumerate() {
            let di = plucked_di(144000, 48000., scene.instrument == "bass");
            let (chain, factory) = reference_chain(scene.spec).unwrap();
            let opts = RenderOptions {
                limit: true,
                ..Default::default()
            };
            let audio = render(&chain, &di, opts, factory).unwrap();
            assert!(audio.left.iter().chain(&audio.right).all(|x| x.is_finite()));
            write_wav(
                &out.join(format!("{i}.wav")),
                48000,
                &audio.left,
                Some(&audio.right),
            )
            .unwrap();
        }
    }

    #[test]
    fn reference_command_identifies_a_rendered_drive_before_eq() {
        let dir = tempfile::tempdir().unwrap();
        let dry = rig_audio::offline::plucked_di(72000, 48000., false);
        let di = dir.path().join("di.wav");
        let sample = dir.path().join("solo.wav");
        rig_audio::offline::write_wav(&di, 48000, &dry, None).unwrap();
        let drive: ChainSpec = serde_json::from_value(serde_json::json!({
          "pre":[{"id":"drive","kind":"dsp","family":"drive","params":[8.,5.,6.]}]
        }))
        .unwrap();
        let (chain, factory) = reference_chain(drive.clone()).unwrap();
        let out = rig_audio::offline::render(&chain, &dry, Default::default(), factory).unwrap();
        rig_audio::offline::write_wav(&sample, 48000, &out.left, Some(&out.right)).unwrap();
        let found = tauri::async_runtime::block_on(match_clip(
            Default::default(),
            Some(vec![drive]),
            sample,
            0,
            Some(di),
            false,
        ))
        .unwrap();
        assert_eq!(found.candidate, 1);
        assert!(found.tone.bands_db.iter().all(|v| v.is_finite()));
    }

    #[test]
    fn accepts_only_video_ids_from_youtube() {
        assert_eq!(
            youtube_id("https://youtu.be/abc-def_123?t=20").as_deref(),
            Some("abc-def_123")
        );
        assert_eq!(
            youtube_id("https://www.youtube.com/watch?v=eua_ZjPrcB8").as_deref(),
            Some("eua_ZjPrcB8")
        );
        for url in [
            "https://music.youtube.com/watch?v=abc-def_123",
            "https://youtube.com/shorts/abc-def_123/",
            "https://youtube.com/live/abc-def_123?si=test",
            "https://youtube.com/embed/abc-def_123",
        ] {
            assert_eq!(youtube_id(url).as_deref(), Some("abc-def_123"));
        }
        assert!(youtube_id("https://not-youtube.com/watch?v=abc-def_123").is_none());
        assert!(youtube_id("https://youtube.com/playlist?list=abc-def_123").is_none());
    }
}
