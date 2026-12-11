use super::{check, find_tool, run_tool, runtime_dir};
use std::{
    path::{Path, PathBuf},
    process::Stdio,
    sync::atomic::AtomicBool,
    time::Duration,
};
use tauri::{AppHandle, Emitter};
use tokio::{
    io::{AsyncBufReadExt, BufReader},
    process::Command,
};

const REV: &str = "6e3143f42b20dfaf435fea2aa069b3f6b0f5ca51";
fn python(env: &Path) -> PathBuf {
    env.join(if cfg!(windows) {
        "Scripts/python.exe"
    } else {
        "bin/python"
    })
}
pub(super) fn available(app: &AppHandle) -> bool {
    runtime_dir(app)
        .ok()
        .is_some_and(|r| r.join(REV).join("ready").is_file() && python(&r.join(REV)).is_file())
        || find_tool("uv").is_some()
}
async fn runtime(app: &AppHandle, flag: &AtomicBool) -> Result<(PathBuf, PathBuf), String> {
    let root = runtime_dir(app)?;
    let env = root.join(REV);
    let py = python(&env);
    let ready = env.join("ready");
    if !ready.is_file() || !py.is_file() {
        let uv = find_tool("uv").ok_or("전체 분리를 처음 쓰려면 uv를 설치해 주세요")?;
        std::fs::create_dir_all(&root).map_err(|e| e.to_string())?;
        let _ = app.emit("practice-progress", "전체 분리 도구를 처음 설치하고 있어요");
        if !py.is_file() {
            let mut cmd = Command::new(&uv);
            cmd.args(["venv", "--python", "3.11"]).arg(&env);
            run_tool(cmd, flag, "전체 분리용 Python 환경을 준비하지 못했어요").await?;
        }
        let mut cmd = Command::new(uv);
        cmd.args(["pip","install","--python"]).arg(&py)
           .arg(format!("bs-roformer-infer @ https://github.com/openmirlab/bs-roformer-infer/archive/{REV}.zip"));
        if cfg!(windows) {
            cmd.env("UV_TORCH_BACKEND", "cpu");
        }
        run_tool(
            cmd,
            flag,
            "전체 분리 도구 설치에 실패했어요. 인터넷 연결과 저장 공간을 확인해 주세요",
        )
        .await?;
        std::fs::write(ready, REV).map_err(|e| e.to_string())?;
    }
    Ok((py, root.join("weights")))
}
pub(super) async fn run(app: &AppHandle, dir: &Path, flag: &AtomicBool) -> Result<(), String> {
    let (py, weights) = runtime(app, flag).await?;
    let script = dir.join("separate.py");
    std::fs::write(&script, include_str!("separate_tracks.py")).map_err(|e| e.to_string())?;
    let _ = app.emit(
        "practice-progress",
        "전체 악기 모델을 준비하고 있어요. 처음에는 가중치를 내려받아요",
    );
    let mut child = Command::new(py)
        .arg("-u")
        .arg(script)
        .arg(dir.join("mix.wav"))
        .arg(dir)
        .arg(weights)
        .env("OMP_NUM_THREADS", "2")
        .env("MKL_NUM_THREADS", "2")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true)
        .spawn()
        .map_err(|e| e.to_string())?;
    let mut lines =
        BufReader::new(child.stdout.take().ok_or("분리기 출력을 열 수 없어요")?).lines();
    let stderr = child.stderr.take().ok_or("분리기 상태를 읽을 수 없어요")?;
    // Download progress may be a long stream without line breaks; retain only the tail.
    let errors = tokio::spawn(async move {
        use tokio::io::AsyncReadExt;
        let mut tail = Vec::new();
        let mut chunk = [0; 2048];
        let mut stderr = stderr;
        while let Ok(n) = stderr.read(&mut chunk).await {
            if n == 0 {
                break;
            }
            tail.extend_from_slice(&chunk[..n]);
            if tail.len() > 4096 {
                tail.drain(..tail.len() - 4096);
            }
        }
        String::from_utf8_lossy(&tail)
            .lines()
            .rev()
            .find(|s| !s.trim().is_empty())
            .unwrap_or("")
            .chars()
            .take(420)
            .collect::<String>()
    });
    let mut open = true;
    loop {
        tokio::select! {
            result=lines.next_line(),if open=>match result.map_err(|e|e.to_string())?{
                Some(line)=>if let Some(p)=line.strip_prefix("RIG_PROGRESS ").and_then(|p|p.parse::<u8>().ok()).filter(|p|*p<=100){let _=app.emit("practice-progress",format!("전체 악기를 분리하고 있어요 · {p}%"));},
                None=>open=false,
            },
            _=tokio::time::sleep(Duration::from_millis(200))=>{}
        }
        if let Err(e) = check(flag) {
            let _ = child.kill().await;
            return Err(e);
        }
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            if !status.success() {
                return Err(format!(
                    "전체 악기 분리에 실패했어요. {}",
                    errors.await.unwrap_or_default()
                ));
            }
            break;
        }
    }
    rig_audio::stems::verify(dir)
}
