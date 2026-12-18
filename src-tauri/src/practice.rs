#[path = "practice_multi.rs"]
mod multi;
use parking_lot::Mutex;
use rig_audio::practice::{self, Instrument, Note};
use rig_audio::stems;
use serde::{Deserialize, Serialize};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::{
        atomic::{AtomicBool, AtomicU64, Ordering},
        Arc,
    },
    time::Duration,
};
use tauri::{Emitter, Manager, State};
use tempfile::TempDir;

#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Method {
    All,
    Melody,
    Model,
    Track,
}
#[derive(Clone, Copy, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Part {
    Mix,
    Solo,
    Backing,
    Midi,
    Tab,
    Guide,
}
impl Part {
    fn name(self) -> &'static str {
        match self {
            Self::Mix => "mix.wav",
            Self::Solo => "solo.wav",
            Self::Backing => "backing.wav",
            Self::Midi => "notes.mid",
            Self::Tab => "guitar-tab.txt",
            Self::Guide => "guide.wav",
        }
    }
}
#[derive(Deserialize)]
pub struct Request {
    file: Option<PathBuf>,
    youtube: Option<String>,
    start: u32,
    seconds: Option<u32>,
    instrument: Instrument,
    method: Method,
    stem: Option<PathBuf>,
}
#[derive(Serialize)]
pub struct ResultInfo {
    directory: Option<PathBuf>,
    peaks: Vec<Vec<f32>>,
    stems: Vec<&'static str>,
    id: u64,
    duration: f32,
    notes: Vec<Note>,
}
#[derive(PartialEq)]
struct PreviewKey {
    stems: Vec<String>,
    part: Part,
    start: f32,
    end: f32,
    speed: u32,
}
struct Session {
    multitrack: bool,
    id: u64,
    dir: TempDir,
    duration: f32,
    preview: Mutex<Option<PreviewKey>>,
    notes: Vec<Note>,
}
#[derive(Default)]
pub struct Practice {
    active: Mutex<Option<Arc<AtomicBool>>>,
    session: Mutex<Option<Arc<Session>>>,
    counter: AtomicU64,
}
impl Practice {
    fn get(&self, id: u64) -> Result<Arc<Session>, String> {
        self.session
            .lock()
            .as_ref()
            .filter(|s| s.id == id)
            .cloned()
            .ok_or_else(|| "다시 분석해 주세요".into())
    }
}
fn executable(name: &str) -> String {
    if cfg!(windows) {
        format!("{name}.exe")
    } else {
        name.to_owned()
    }
}
fn find_tool(name: &str) -> Option<PathBuf> {
    let exe = executable(name);
    let mut dirs: Vec<_> = std::env::var_os("PATH")
        .map(|v| std::env::split_paths(&v).collect())
        .unwrap_or_default();
    if let Some(home) = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")) {
        dirs.push(PathBuf::from(home).join(".local/bin"));
    }
    if cfg!(target_os = "macos") {
        dirs.extend(["/opt/homebrew/bin", "/usr/local/bin"].map(PathBuf::from));
    }
    dirs.into_iter().map(|d| d.join(&exe)).find(|p| p.is_file())
}
fn runtime_dir(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    Ok(app
        .path()
        .app_local_data_dir()
        .map_err(|e| e.to_string())?
        .join("practice-model"))
}
fn installed(dir: &Path) -> Option<PathBuf> {
    let managed = dir.join("bin").join(executable("demucs"));
    if managed.is_file() {
        Some(managed)
    } else {
        find_tool("demucs")
    }
}
#[tauri::command]
pub fn practice_model_available(app: tauri::AppHandle) -> bool {
    runtime_dir(&app).ok().and_then(|d| installed(&d)).is_some() || find_tool("uv").is_some()
}
#[tauri::command]
pub fn practice_multi_available(app: tauri::AppHandle) -> bool {
    multi::available(&app)
}
#[tauri::command]
pub fn practice_cancel(state: State<'_, Practice>) {
    if let Some(flag) = state.active.lock().as_ref() {
        flag.store(true, Ordering::Relaxed);
    }
}
fn check(flag: &AtomicBool) -> Result<(), String> {
    if flag.load(Ordering::Relaxed) {
        Err("분석을 취소했어요".into())
    } else {
        Ok(())
    }
}

async fn run_tool(
    mut command: tokio::process::Command,
    flag: &AtomicBool,
    error: &str,
) -> Result<(), String> {
    let mut child = command
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| e.to_string())?;
    let deadline = tokio::time::Instant::now() + Duration::from_secs(1800);
    loop {
        if flag.load(Ordering::Relaxed) || tokio::time::Instant::now() >= deadline {
            let _ = child.kill().await;
            check(flag)?;
            return Err("30분 제한을 넘겼어요. 구간을 줄여 주세요".into());
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return if status.success() {
                Ok(())
            } else {
                Err(error.into())
            };
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
}
async fn model(
    input: &Path,
    dir: &Path,
    inst: Instrument,
    flag: &AtomicBool,
    app: &tauri::AppHandle,
) -> Result<PathBuf, String> {
    let runtime = runtime_dir(app)?;
    let exe = if let Some(path) = installed(&runtime) {
        path
    } else {
        let uv = find_tool("uv").ok_or("AI 분리에는 uv 또는 Demucs가 필요해요")?;
        let _ = app.emit("practice-progress", "처음 쓸 AI 도구를 다운로드하고 있어요");
        let mut setup = tokio::process::Command::new(uv);
        setup
            .args([
                "tool",
                "install",
                "--no-config",
                "--python",
                "3.11",
                "--with",
                "torch==2.2.2",
                "--with",
                "torchaudio==2.2.2",
                "--with",
                "numpy<2",
                "--with",
                "soundfile",
                "demucs==4.0.1",
            ])
            .env("UV_TOOL_DIR", runtime.join("tools"))
            .env("UV_TOOL_BIN_DIR", runtime.join("bin"));
        if cfg!(not(target_os = "macos")) {
            setup.env("UV_TORCH_BACKEND", "cpu");
        }
        run_tool(
            setup,
            flag,
            "AI 도구 설치에 실패했어요. 네트워크와 디스크 공간을 확인해 주세요",
        )
        .await?;
        installed(&runtime).ok_or("AI 도구 실행 파일을 찾지 못했어요")?
    };
    let _ = app.emit(
        "practice-progress",
        "6악기 모델로 분리하고 있어요. 처음에는 모델을 받아요",
    );
    let mut cmd = tokio::process::Command::new(exe);
    cmd.args([
        "-n",
        "htdemucs_6s",
        "--two-stems",
        inst.stem(),
        "-d",
        "cpu",
        "-j",
        "0",
        "--shifts",
        "0",
        "--float32",
        "--clip-mode",
        "clamp",
        "-o",
    ])
    .arg(dir)
    .arg(input)
    .env("OMP_NUM_THREADS", "2")
    .env("MKL_NUM_THREADS", "2");
    run_tool(
        cmd,
        flag,
        "Demucs 분리에 실패했어요. 모델 다운로드와 오디오 의존성을 확인해 주세요",
    )
    .await?;
    let path = dir
        .join("htdemucs_6s/mix")
        .join(format!("{}.wav", inst.stem()));
    if !path.is_file() {
        return Err("악기 트랙이 생성되지 않았어요".into());
    }
    Ok(path)
}
async fn analyze(
    req: Request,
    app: tauri::AppHandle,
    flag: Arc<AtomicBool>,
) -> Result<(TempDir, practice::Parts), String> {
    if req.start > 86400 || req.seconds.is_some_and(|s| s == 0 || s > 900) {
        return Err("분석 구간을 확인해 주세요".into());
    }
    let work = tempfile::tempdir().map_err(|e| e.to_string())?;
    let result = tempfile::tempdir().map_err(|e| e.to_string())?;
    let (input, start) = match (req.file, req.youtube) {
        (Some(path), None) => (path, req.start),
        (None, Some(url)) => {
            let n = req
                .seconds
                .filter(|n| *n <= 120)
                .ok_or("유튜브는 120초 이내 구간을 골라 주세요")?;
            let path = work.path().join("excerpt.wav");
            let _ = app.emit("practice-progress", "영상 구간을 받고 있어요");
            let dir = crate::reference::media_dir(&app)?;
            let download = crate::reference::youtube_excerpt(&dir, &url, req.start, n, &path);
            tokio::pin!(download);
            loop {
                tokio::select! {r=&mut download=>{r?;break;},_=tokio::time::sleep(Duration::from_millis(250))=>check(&flag)?,}
            }
            (path.clone(), 0)
        }
        _ => return Err("음원 파일이나 유튜브 링크 하나를 골라 주세요".into()),
    };
    if req.method == Method::All {
        let dir = result.path().to_owned();
        let f = flag.clone();
        let _ = app.emit("practice-progress", "분리할 음원을 읽고 있어요");
        let parts = tauri::async_runtime::spawn_blocking(move || {
            practice::prepare(
                &input,
                start,
                req.seconds,
                req.instrument,
                None,
                &dir,
                true,
                |_| check(&f),
            )
        })
        .await
        .map_err(|e| e.to_string())??;
        multi::run(&app, result.path(), &flag).await?;
        return Ok((result, parts));
    }
    let mut stem = None;
    let mut source = input;
    let mut offset = start;
    let mut seconds = req.seconds;
    if req.method == Method::Track {
        stem = Some((req.stem.ok_or("개별 악기 트랙을 골라 주세요")?, req.start));
    }
    if req.method == Method::Model {
        let src = source.clone();
        let dir = work.path().to_owned();
        let f = flag.clone();
        let _ = app.emit("practice-progress", "분리할 구간을 준비하고 있어요");
        tauri::async_runtime::spawn_blocking(move || {
            practice::prepare(
                &src,
                offset,
                seconds,
                req.instrument,
                None,
                &dir,
                true,
                |_| check(&f),
            )
        })
        .await
        .map_err(|e| e.to_string())??;
        source = work.path().join("mix.wav");
        offset = 0;
        let _ = app.emit("practice-progress", "Demucs로 악기를 분리하고 있어요");
        stem = Some((
            model(&source, work.path(), req.instrument, &flag, &app).await?,
            0,
        ));
        seconds = None;
    }
    let dir = result.path().to_owned();
    let f = flag.clone();
    let parts = tauri::async_runtime::spawn_blocking(move || {
        practice::prepare(
            &source,
            offset,
            seconds,
            req.instrument,
            stem.as_ref().map(|(p, s)| (p.as_path(), *s)),
            &dir,
            false,
            |at| {
                check(&f)?;
                let _ = app.emit(
                    "practice-progress",
                    format!("{}초부터 음과 반주를 분석하고 있어요", req.start + at),
                );
                Ok(())
            },
        )
    })
    .await
    .map_err(|e| e.to_string())??;
    check(&flag)?;
    std::fs::write(
        result.path().join("notes.mid"),
        practice::midi(&parts.notes),
    )
    .map_err(|e| e.to_string())?;
    if let Some(tab) = practice::tablature(&parts.notes, req.instrument, req.start) {
        std::fs::write(result.path().join(Part::Tab.name()), tab).map_err(|e| e.to_string())?;
    }
    Ok((result, parts))
}
#[tauri::command]
pub async fn practice_analyze(
    req: Request,
    app: tauri::AppHandle,
    state: State<'_, Practice>,
) -> Result<ResultInfo, String> {
    let flag = Arc::new(AtomicBool::new(false));
    {
        let mut active = state.active.lock();
        if active.is_some() {
            return Err("이미 분석하고 있어요".into());
        }
        *active = Some(flag.clone());
    }
    let multitrack = req.method == Method::All;
    let done = analyze(req, app, flag.clone()).await;
    let mut active = state.active.lock();
    *active = None;
    let (dir, parts) = done?;
    check(&flag)?;
    let id = state.counter.fetch_add(1, Ordering::Relaxed) + 1;
    let directory = multitrack.then(|| dir.path().to_owned());
    let peaks = if multitrack {
        let data = std::fs::read(dir.path().join("peaks.json")).map_err(|e| e.to_string())?;
        serde_json::from_slice(&data).map_err(|e| e.to_string())?
    } else { vec![] };
    *state.session.lock() = Some(Arc::new(Session {
        multitrack,
        id,
        dir,
        duration: parts.duration,
        preview: Mutex::new(None),
        notes: parts.notes.clone(),
    }));
    Ok(ResultInfo {
        directory, peaks,
        stems: if multitrack {
            stems::TRACKS.to_vec()
        } else {
            Vec::new()
        },
        id,
        duration: parts.duration,
        notes: parts.notes,
    })
}
#[tauri::command]
pub async fn practice_preview(
    id: u64,
    part: Part,
    start: f32,
    end: f32,
    speed: u32,
    stems: Option<Vec<String>>,
    state: State<'_, Practice>,
) -> Result<PathBuf, String> {
    let session = state.get(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let mut cached = session.preview.lock();
        let tracks = match stems {
            Some(t) if session.multitrack && part == Part::Mix => stems::selection(&t)?,
            Some(_) => return Err("전체 분리 결과가 필요해요".into()),
            None => Vec::new(),
        };
        if session.multitrack && part != Part::Mix {
            return Err("분리 트랙을 선택해 주세요".into());
        }
        let source = if tracks.len() == 1 {
            session.dir.path().join(format!("{}.wav", tracks[0]))
        } else {
            session.dir.path().join(part.name())
        };
        if matches!(part, Part::Midi | Part::Tab)
            || !start.is_finite()
            || !end.is_finite()
            || start < 0.
            || end <= start
            || end > session.duration + 0.02
            || !matches!(speed, 50 | 75 | 100)
        {
            return Err("재생 구간과 속도를 확인해 주세요".into());
        }
        if part == Part::Guide && !source.is_file() {
            if session.notes.is_empty() {
                return Err("재생할 음이 없어요".into());
            }
            let tmp = session.dir.path().join("guide-pending.wav");
            practice::note_guide(&tmp, &session.notes, session.duration)?;
            std::fs::rename(tmp, &source).map_err(|e| e.to_string())?;
        }
        let remix = tracks.len() > 1 && tracks.len() < stems::TRACKS.len();
        if !remix && start == 0. && end >= session.duration - 0.001 && speed == 100 {
            return Ok(source);
        }
        if (speed != 100 || !session.multitrack) && end - start > 120.001 {
            return Err("부분 반복과 느린 재생은 120초 이내로 골라 주세요".into());
        }
        let key = PreviewKey {
            stems: tracks.clone(),
            part,
            start,
            end,
            speed,
        };
        let path = session.dir.path().join("practice-loop.wav");
        if cached.as_ref() == Some(&key) && path.is_file() {
            return Ok(path);
        }
        if remix || (session.multitrack && end - start > 120.) {
            let tmp =
                tempfile::NamedTempFile::new_in(session.dir.path()).map_err(|e| e.to_string())?;
            let selected = if tracks.is_empty() {
                stems::TRACKS
                    .iter()
                    .map(|s| s.to_string())
                    .collect::<Vec<_>>()
            } else {
                tracks
            };
            stems::mix_region(session.dir.path(), &selected, start, end, tmp.path())?;
            if speed == 100 {
                tmp.persist(&path).map_err(|e| e.to_string())?;
            } else {
                let audio = rig_audio::player::decode_file(tmp.path())?;
                let slow = practice::slow(&audio, speed)?;
                practice::wav(tmp.path(), &slow)?;
                tmp.persist(&path).map_err(|e| e.to_string())?;
            }
            *cached = Some(key);
            return Ok(path);
        }
        let base = start.floor() as u32;
        let mut audio = practice::excerpt(&source, base, (end.ceil() as u32 - base).max(1))?;
        let rate = audio.sample_rate as f32;
        let a = ((start - base as f32) * rate).round() as usize;
        let b = (((end - base as f32) * rate).round() as usize).min(audio.frames());
        if a >= b {
            return Err("빈 재생 구간이에요".into());
        }
        for ch in &mut audio.channels {
            ch.copy_within(a..b, 0);
            ch.truncate(b - a);
        }
        let clip = if speed == 100 {
            audio
        } else {
            practice::slow(&audio, speed)?
        };
        let tmp = tempfile::NamedTempFile::new_in(session.dir.path()).map_err(|e| e.to_string())?;
        practice::wav(tmp.path(), &clip)?;
        tmp.persist(&path).map_err(|e| e.to_string())?;
        *cached = Some(key);
        Ok(path)
    })
    .await
    .map_err(|e| e.to_string())?
}
#[tauri::command]
pub async fn practice_export(
    id: u64,
    stem: Option<String>,
    part: Part,
    path: PathBuf,
    state: State<'_, Practice>,
) -> Result<(), String> {
    let session = state.get(id)?;
    tauri::async_runtime::spawn_blocking(move || {
        let parent = path.parent().ok_or("저장 위치를 확인해 주세요")?;
        let mut output = tempfile::NamedTempFile::new_in(parent).map_err(|e| e.to_string())?;
        let name = match stem {
            Some(n) if session.multitrack && stems::TRACKS.contains(&n.as_str()) => {
                format!("{n}.wav")
            }
            Some(_) => return Err("올바른 분리 트랙을 선택해 주세요".into()),
            None => part.name().to_owned(),
        };
        let mut input =
            std::fs::File::open(session.dir.path().join(name)).map_err(|e| e.to_string())?;
        std::io::copy(&mut input, &mut output).map_err(|e| e.to_string())?;
        output.persist(path).map_err(|e| e.to_string())?;
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn practice_export_stems(
    id: u64,
    folder: PathBuf,
    state: State<'_, Practice>,
) -> Result<PathBuf, String> {
    let session = state.get(id)?;
    if !session.multitrack {
        return Err("전체 분리 결과가 필요해요".into());
    }
    tauri::async_runtime::spawn_blocking(move || {
        let out = tempfile::Builder::new()
            .prefix("RIG-tracks-")
            .tempdir_in(folder)
            .map_err(|e| e.to_string())?;
        for name in stems::TRACKS {
            let file = format!("{name}.wav");
            std::fs::copy(session.dir.path().join(&file), out.path().join(file))
                .map_err(|e| e.to_string())?;
        }
        Ok(out.keep())
    })
    .await
    .map_err(|e| e.to_string())?
}
