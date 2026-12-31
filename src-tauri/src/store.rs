use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};

use tauri::{AppHandle, Manager, Runtime};

const NAMES: [&str; 8] = ["settings", "presets", "edits", "session", "favorites", "recents", "t3k", "midi"];

pub fn root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    // RIG_DATA_DIR keeps a test copy of the app away from the real presets.
    let dir = match std::env::var_os("RIG_DATA_DIR") {
        Some(dir) => PathBuf::from(dir),
        None => app.path().data_dir().map_err(|e| e.to_string())?.join("RIG"),
    };
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

pub fn write_atomic(path: &Path, bytes: &[u8]) -> Result<(), String> {
    let dir = path.parent().ok_or("bad path")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let name = path.file_name().ok_or("bad path")?.to_string_lossy();
    let tmp = dir.join(format!(".{name}.tmp"));
    {
        let mut f = File::create(&tmp).map_err(|e| e.to_string())?;
        f.write_all(bytes).map_err(|e| e.to_string())?;
        f.sync_all().map_err(|e| e.to_string())?;
    }
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

fn file_of<R: Runtime>(app: &AppHandle<R>, name: &str) -> Result<PathBuf, String> {
    if !NAMES.contains(&name) {
        return Err(format!("unknown store {name}"));
    }
    Ok(root(app)?.join(format!("{name}.json")))
}

#[tauri::command]
pub fn store_load(app: AppHandle, name: String) -> Result<Option<String>, String> {
    let path = file_of(&app, &name)?;
    for p in [path.clone(), path.with_extension("json.bak")] {
        match fs::read_to_string(&p) {
            Ok(s) if serde_json::from_str::<serde_json::Value>(&s).is_ok() => return Ok(Some(s)),
            Ok(_) => continue,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => continue,
            Err(e) => return Err(e.to_string()),
        }
    }
    Ok(None)
}

#[tauri::command]
pub fn store_save(app: AppHandle, name: String, json: String) -> Result<(), String> {
    serde_json::from_str::<serde_json::Value>(&json).map_err(|e| format!("invalid json: {e}"))?;
    let path = file_of(&app, &name)?;
    if path.exists() {
        let _ = fs::copy(&path, path.with_extension("json.bak"));
    }
    write_atomic(&path, json.as_bytes())
}

#[tauri::command]
pub fn file_read_text(path: String) -> Result<String, String> {
    let meta = fs::metadata(&path).map_err(|e| e.to_string())?;
    if meta.len() > 64 * 1024 * 1024 {
        return Err("파일이 너무 커요".into());
    }
    fs::read_to_string(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn file_write_text(path: String, text: String) -> Result<(), String> {
    write_atomic(Path::new(&path), text.as_bytes())
}
