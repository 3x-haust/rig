use std::collections::HashMap;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use tauri::http::{header, Request, Response, StatusCode};
use tauri::{AppHandle, Manager, Runtime, State, UriSchemeContext, UriSchemeResponder};
use tauri_plugin_opener::OpenerExt;

use crate::store::{root, write_atomic};

const MAX_BYTES: u64 = 200 * 1024 * 1024;
static SEQ: AtomicU64 = AtomicU64::new(0);

pub struct Library {
    client: reqwest::Client,
    lock: tokio::sync::Mutex<()>,
}

impl Library {
    pub fn new() -> Library {
        let client = reqwest::Client::builder()
            .connect_timeout(Duration::from_secs(6))
            .timeout(Duration::from_secs(30))
            .user_agent(concat!("RIG/", env!("CARGO_PKG_VERSION")))
            .build()
            .expect("http client");
        Library { client, lock: tokio::sync::Mutex::new(()) }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportedFile {
    pub id: String,
    pub name: String,
    pub kind: String,
    pub path: String,
    pub bytes: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryUsage {
    pub dir: String,
    pub photos: u64,
    pub sounds: u64,
    pub irs: u64,
    pub files: u64,
    pub file_count: usize,
}

pub fn library_root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    let dir = root(app)?.join("library");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn safe_rel(rel: &str) -> Result<PathBuf, String> {
    let p = Path::new(rel);
    if rel.is_empty() || rel.contains('\\') || rel.contains(':') || p.is_absolute() {
        return Err(format!("unsafe path {rel}"));
    }
    if !p.components().all(|c| matches!(c, Component::Normal(_))) {
        return Err(format!("unsafe path {rel}"));
    }
    Ok(p.to_path_buf())
}

fn cache_path<R: Runtime>(app: &AppHandle<R>, rel: &str) -> Result<PathBuf, String> {
    let r = safe_rel(rel)?;
    if let Some(rest) = rel.strip_prefix("t3k/") {
        return Ok(library_root(app)?.join("files").join("t3k").join(safe_rel(rest)?));
    }
    let bucket = if rel.starts_with("pedals/") || rel.starts_with("amps/") || rel.starts_with("cabs/") {
        "photos"
    } else if rel.starts_with("sounds/ir/") {
        "irs"
    } else {
        "sounds"
    };
    Ok(library_root(app)?.join("cache").join(bucket).join(r))
}

fn unique() -> String {
    let t = SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0);
    format!("{:x}{:x}", t, SEQ.fetch_add(1, Ordering::Relaxed))
}

async fn download(client: &reqwest::Client, urls: &[String], dest: &Path, headers: &HashMap<String, String>) -> Result<(), String> {
    let mut last = String::from("no url");
    for url in urls {
        if !url.starts_with("https://") {
            last = format!("refused {url}");
            continue;
        }
        match fetch_one(client, url, dest, headers).await {
            Ok(()) => return Ok(()),
            Err(e) => last = e,
        }
    }
    Err(last)
}

async fn fetch_one(client: &reqwest::Client, url: &str, dest: &Path, headers: &HashMap<String, String>) -> Result<(), String> {
    let mut req = client.get(url);
    for (k, v) in headers {
        req = req.header(k.as_str(), v.as_str());
    }
    let resp = req.send().await.map_err(|e| format!("{url}: request failed{}", if e.is_timeout() { " (timeout)" } else { "" }))?;
    if !resp.status().is_success() {
        return Err(format!("{url}: {}", resp.status()));
    }
    if resp.content_length().is_some_and(|n| n > MAX_BYTES) {
        return Err("file too large".into());
    }
    let mut body = Vec::new();
    let mut stream = resp.bytes_stream();
    while let Some(chunk) = stream.next().await {
        let chunk = chunk.map_err(|e| e.to_string())?;
        body.extend_from_slice(&chunk);
        if body.len() as u64 > MAX_BYTES {
            return Err("file too large".into());
        }
    }
    let dir = dest.parent().ok_or("bad path")?;
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let tmp = dir.join(format!(".{}.part", unique()));
    fs::write(&tmp, &body).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dest).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        e.to_string()
    })
}

#[tauri::command]
pub fn library_dir(app: AppHandle) -> Result<String, String> {
    Ok(library_root(&app)?.to_string_lossy().into_owned())
}

#[tauri::command]
pub async fn library_fetch(app: AppHandle, lib: State<'_, Library>, urls: Vec<String>, rel: String, headers: Option<HashMap<String, String>>) -> Result<String, String> {
    let dest = cache_path(&app, &rel)?;
    if dest.exists() {
        return Ok(dest.to_string_lossy().into_owned());
    }
    download(&lib.client, &urls, &dest, &headers.unwrap_or_default()).await?;
    Ok(dest.to_string_lossy().into_owned())
}

fn dir_size(p: &Path) -> u64 {
    let Ok(rd) = fs::read_dir(p) else { return 0 };
    rd.flatten()
        .map(|e| match e.file_type() {
            Ok(t) if t.is_dir() => dir_size(&e.path()),
            Ok(_) => e.metadata().map(|m| m.len()).unwrap_or(0),
            Err(_) => 0,
        })
        .sum()
}

fn usage<R: Runtime>(app: &AppHandle<R>) -> Result<LibraryUsage, String> {
    let dir = library_root(app)?;
    let cache = dir.join("cache");
    Ok(LibraryUsage {
        photos: dir_size(&cache.join("photos")),
        sounds: dir_size(&cache.join("sounds")),
        irs: dir_size(&cache.join("irs")),
        files: dir_size(&dir.join("files")),
        file_count: read_index(app).map(|v| v.len()).unwrap_or(0),
        dir: dir.to_string_lossy().into_owned(),
    })
}

#[tauri::command]
pub fn library_usage(app: AppHandle) -> Result<LibraryUsage, String> {
    usage(&app)
}

#[tauri::command]
pub async fn library_clear_cache(app: AppHandle, lib: State<'_, Library>) -> Result<LibraryUsage, String> {
    let _g = lib.lock.lock().await;
    let cache = library_root(&app)?.join("cache");
    if cache.exists() {
        fs::remove_dir_all(&cache).map_err(|e| e.to_string())?;
    }
    usage(&app)
}

fn index_path<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    Ok(library_root(app)?.join("files").join("index.json"))
}

fn read_index<R: Runtime>(app: &AppHandle<R>) -> Result<Vec<ImportedFile>, String> {
    match fs::read_to_string(index_path(app)?) {
        Ok(s) => serde_json::from_str(&s).map_err(|e| e.to_string()),
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => Ok(Vec::new()),
        Err(e) => Err(e.to_string()),
    }
}

fn wav_seconds(bytes: &[u8]) -> Option<f32> {
    if bytes.len() < 12 || &bytes[0..4] != b"RIFF" || &bytes[8..12] != b"WAVE" {
        return None;
    }
    let mut i = 12;
    let mut byte_rate = 0u32;
    while i + 8 <= bytes.len() {
        let id = &bytes[i..i + 4];
        let size = u32::from_le_bytes(bytes[i + 4..i + 8].try_into().ok()?) as usize;
        if id == b"fmt " && size >= 12 && i + 20 <= bytes.len() {
            byte_rate = u32::from_le_bytes(bytes[i + 16..i + 20].try_into().ok()?);
        }
        if id == b"data" {
            return (byte_rate > 0).then(|| size as f32 / byte_rate as f32);
        }
        i += 8 + size + (size & 1);
    }
    None
}

fn sniff(name: &str, bytes: &[u8]) -> &'static str {
    let ext = Path::new(name).extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "rigpreset" => "preset",
        "nam" => "nam",
        "aidax" => "aidax",
        "json" => match serde_json::from_slice::<serde_json::Value>(bytes) {
            Ok(v) => {
                if v.get("architecture").is_some() && v.get("weights").is_some() {
                    "nam"
                } else if v.get("model_data").and_then(|m| m.get("unit_type")).is_some() {
                    "proteus"
                } else if v.get("model_data").is_some() || v.get("layers").is_some() {
                    "aidax"
                } else if v.get("rig").is_some() || v.get("preset").is_some() {
                    "preset"
                } else {
                    "unknown"
                }
            }
            Err(_) => "unknown",
        },
        "wav" | "wave" => match wav_seconds(bytes) {
            Some(s) if s <= 2.0 => "ir",
            Some(_) => "audio",
            None => "unknown",
        },
        "mp3" | "flac" | "aif" | "aiff" | "m4a" | "ogg" => "audio",
        _ => "unknown",
    }
}

fn clean_name(name: &str) -> String {
    let s: String = name.chars().map(|c| if c.is_alphanumeric() || matches!(c, '.' | '-' | '_' | ' ') { c } else { '_' }).collect();
    let s = s.trim().trim_start_matches('.').to_string();
    if s.is_empty() {
        "file".into()
    } else {
        s.chars().take(120).collect()
    }
}

#[tauri::command]
pub async fn library_import(
    app: AppHandle,
    lib: State<'_, Library>,
    path: String,
    skip_audio: Option<bool>,
) -> Result<Option<ImportedFile>, String> {
    let src = PathBuf::from(&path);
    let meta = fs::metadata(&src).map_err(|e| e.to_string())?;
    if !meta.is_file() {
        return Err("파일이 아니에요".into());
    }
    // Board drops can be recordings or cabinet impulses. Read only the header
    // for a recording, which should never be copied to the equipment library.
    if skip_audio == Some(true) {
        use std::io::Read;
        let mut header = Vec::new();
        fs::File::open(&src)
            .and_then(|f| f.take(65536).read_to_end(&mut header))
            .map_err(|e| e.to_string())?;
        if sniff(&path, &header) == "audio" {
            return Ok(None);
        }
    }
    if meta.len() > MAX_BYTES {
        return Err("파일이 너무 커요".into());
    }
    let bytes = fs::read(&src).map_err(|e| e.to_string())?;
    let name = src.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| "file".into());
    let kind = sniff(&name, &bytes).to_string();
    if skip_audio == Some(true) && kind == "audio" {
        return Ok(None);
    }
    let _g = lib.lock.lock().await;
    let mut index = read_index(&app)?;
    let id = unique();
    let dest = library_root(&app)?.join("files").join(format!("{id}-{}", clean_name(&name)));
    write_atomic(&dest, &bytes)?;
    let file = ImportedFile { id, name, kind, path: dest.to_string_lossy().into_owned(), bytes: bytes.len() as u64 };
    index.push(file.clone());
    let json = serde_json::to_string_pretty(&index).map_err(|e| e.to_string())?;
    write_atomic(&index_path(&app)?, json.as_bytes())?;
    Ok(Some(file))
}

#[tauri::command]
pub fn library_files(app: AppHandle) -> Result<Vec<ImportedFile>, String> {
    Ok(read_index(&app)?.into_iter().filter(|f| Path::new(&f.path).exists()).collect())
}

#[tauri::command]
pub fn library_reveal(app: AppHandle, path: Option<String>) -> Result<(), String> {
    match path {
        Some(p) => app.opener().reveal_item_in_dir(p).map_err(|e| e.to_string()),
        None => {
            let dir = library_root(&app)?;
            app.opener().open_path(dir.to_string_lossy(), None::<&str>).map_err(|e| e.to_string())
        }
    }
}

fn content_type(rel: &str) -> &'static str {
    let l = rel.to_ascii_lowercase();
    if l.ends_with(".png") {
        "image/png"
    } else if l.ends_with(".webp") {
        "image/webp"
    } else if l.ends_with(".jpg") || l.ends_with(".jpeg") {
        "image/jpeg"
    } else if l.ends_with(".svg") {
        "image/svg+xml"
    } else {
        "application/octet-stream"
    }
}

fn reply(status: StatusCode, ctype: &str, body: Vec<u8>) -> Response<Vec<u8>> {
    Response::builder()
        .status(status)
        .header(header::CONTENT_TYPE, ctype)
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .header(header::CACHE_CONTROL, if status.is_success() { "max-age=31536000, immutable" } else { "no-store" })
        .body(body)
        .unwrap_or_default()
}

fn query_urls(query: &str) -> Vec<String> {
    query
        .split('&')
        .filter_map(|kv| kv.strip_prefix("u="))
        .map(|v| percent_encoding::percent_decode_str(&v.replace('+', " ")).decode_utf8_lossy().into_owned())
        .collect()
}

pub fn protocol<R: Runtime>(ctx: UriSchemeContext<'_, R>, request: Request<Vec<u8>>, responder: UriSchemeResponder) {
    let app = ctx.app_handle().clone();
    let uri = request.uri().clone();
    tauri::async_runtime::spawn(async move {
        let rel = percent_encoding::percent_decode_str(uri.path().trim_start_matches('/')).decode_utf8_lossy().into_owned();
        let urls = query_urls(uri.query().unwrap_or(""));
        let out = async {
            let path = cache_path(&app, &rel)?;
            if !path.exists() {
                let lib = app.state::<Library>();
                download(&lib.client, &urls, &path, &HashMap::new()).await?;
            }
            fs::read(&path).map_err(|e| e.to_string())
        }
        .await;
        responder.respond(match out {
            Ok(body) => reply(StatusCode::OK, content_type(&rel), body),
            Err(e) => reply(StatusCode::NOT_FOUND, "text/plain", e.into_bytes()),
        });
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rel_paths() {
        assert!(safe_rel("pedals/boss-dd3.png").is_ok());
        assert!(safe_rel("../x").is_err());
        assert!(safe_rel("/etc/passwd").is_err());
        assert!(safe_rel("a\\..\\b").is_err());
        assert!(safe_rel("c:/x").is_err());
    }

    #[test]
    fn kinds() {
        assert_eq!(sniff("a.nam", b"{}"), "nam");
        assert_eq!(sniff("a.json", br#"{"model_data":{"unit_type":"LSTM"}}"#), "proteus");
        assert_eq!(sniff("a.json", br#"{"in_shape":[1],"layers":[]}"#), "aidax");
        assert_eq!(sniff("a.json", br#"{"version":"0.5","architecture":"WaveNet","weights":[]}"#), "nam");
        let mut wav = b"RIFF\0\0\0\0WAVEfmt \x10\0\0\0\x01\0\x01\0\x80\xbb\0\0\0\x77\x01\0\x02\0\x10\0data".to_vec();
        wav.extend_from_slice(&(96000u32).to_le_bytes());
        assert_eq!(sniff("cab.wav", &wav), "ir");
        wav[40..44].copy_from_slice(&(12 * 96000u32).to_le_bytes());
        assert_eq!(sniff("song.wav", &wav), "audio");
        for end in 0..wav.len() {
            assert_eq!(sniff("truncated.wav", &wav[..end]), "unknown");
        }
        let q = query_urls("u=https%3A%2F%2Fcdn.example%2Fa.png&u=https%3A%2F%2Fb%2Fc.png");
        assert_eq!(q, vec!["https://cdn.example/a.png", "https://b/c.png"]);
    }
}
