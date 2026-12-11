use std::io::{Read, Seek, Write};
use std::time::Duration;
use tauri::AppHandle;
use tauri_plugin_updater::{Update, UpdaterExt};

#[derive(Default)]
pub struct Pending(tokio::sync::Mutex<Option<(Update, std::fs::File)>>);

#[tauri::command]
pub async fn update_check(
    app: AppHandle,
    pending: tauri::State<'_, Pending>,
) -> Result<Option<String>, String> {
    if app
        .config()
        .plugins
        .0
        .get("updater")
        .and_then(|c| c["pubkey"].as_str())
        .unwrap_or("")
        .is_empty()
    {
        return Err("이 개발 빌드에는 업데이트 서명이 설정되지 않았어요".into());
    }
    let mut slot = pending.0.lock().await;
    let updater = app
        .updater_builder()
        .timeout(Duration::from_secs(10))
        .build()
        .map_err(|e| e.to_string())?;
    let Some(mut update) = updater.check().await.map_err(|e| e.to_string())? else {
        *slot = None;
        return Ok(None);
    };
    if slot
        .as_ref()
        .is_none_or(|(ready, _)| ready.version != update.version)
    {
        update.timeout = Some(Duration::from_secs(180));
        // The plugin verifies the signature before returning bytes. Keep only a file handle while playing.
        let bytes = update
            .download(|_, _| {}, || {})
            .await
            .map_err(|e| e.to_string())?;
        let file = tauri::async_runtime::spawn_blocking(move || -> std::io::Result<_> {
            let mut f = tempfile::tempfile()?;
            f.write_all(&bytes)?;
            Ok(f)
        })
        .await
        .map_err(|e| e.to_string())?
        .map_err(|e| e.to_string())?;
        *slot = Some((update, file));
    }
    Ok(slot.as_ref().map(|(u, _)| u.version.clone()))
}

#[tauri::command]
pub async fn update_install(
    app: AppHandle,
    pending: tauri::State<'_, Pending>,
    version: String,
) -> Result<(), String> {
    let mut slot = pending
        .0
        .try_lock()
        .map_err(|_| "업데이트를 처리하고 있어요")?;
    let (update, file) = slot
        .as_mut()
        .filter(|(u, _)| u.version == version)
        .ok_or("업데이트를 다시 확인해 주세요")?;
    let update = update.clone();
    let mut file = file.try_clone().map_err(|e| e.to_string())?;
    tauri::async_runtime::spawn_blocking(move || -> Result<(), String> {
        file.rewind().map_err(|e| e.to_string())?;
        let mut bytes = Vec::new();
        file.read_to_end(&mut bytes).map_err(|e| e.to_string())?;
        update.install(bytes).map_err(|e| e.to_string())
    })
    .await
    .map_err(|e| e.to_string())??;
    app.restart()
}
