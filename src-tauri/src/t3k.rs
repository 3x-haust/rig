use std::time::Duration;

use parking_lot::Mutex;
use serde::Serialize;
use tauri::{AppHandle, Emitter, State};
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::TcpListener;
use tokio::sync::oneshot;

use crate::window::show_main;
use crate::EVENT_DEEP_LINK;

const PORT: u16 = 47615;
const PAGE: &str = "<!doctype html><html lang=\"ko\"><meta charset=\"utf-8\"><title>RIG</title><body style=\"background:#26272A;color:#ECEAE4;font:15px -apple-system,'Segoe UI','Apple SD Gothic Neo','Malgun Gothic',sans-serif;display:grid;place-items:center;height:100vh;margin:0\"><p>RIG로 돌아가요. 이 탭은 닫아도 돼요.</p></body></html>";

#[derive(Default)]
pub struct T3kListener(Mutex<Option<oneshot::Sender<()>>>);

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Listening {
    redirect_uri: String,
}

#[tauri::command]
pub async fn t3k_listen(app: AppHandle, state: State<'_, T3kListener>) -> Result<Listening, String> {
    let previous = state.0.lock().take();
    if let Some(tx) = previous {
        let _ = tx.send(());
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    let listener = match TcpListener::bind(("127.0.0.1", PORT)).await {
        Ok(l) => l,
        Err(_) => TcpListener::bind(("127.0.0.1", 0)).await.map_err(|e| e.to_string())?,
    };
    let port = listener.local_addr().map_err(|e| e.to_string())?.port();
    let (tx, mut rx) = oneshot::channel::<()>();
    *state.0.lock() = Some(tx);
    tauri::async_runtime::spawn(async move {
        let deadline = tokio::time::sleep(Duration::from_secs(600));
        tokio::pin!(deadline);
        loop {
            tokio::select! {
                _ = &mut deadline => break,
                _ = &mut rx => break,
                conn = listener.accept() => {
                    let Ok((mut sock, _)) = conn else { continue };
                    let mut buf = vec![0u8; 8192];
                    let n = match tokio::time::timeout(Duration::from_secs(5), sock.read(&mut buf)).await {
                        Ok(Ok(n)) => n,
                        _ => continue,
                    };
                    let head = String::from_utf8_lossy(&buf[..n]);
                    let target = head.lines().next().and_then(|l| l.split_whitespace().nth(1)).unwrap_or("").to_string();
                    if target.starts_with("/callback") {
                        let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\n\r\n{PAGE}", PAGE.len());
                        let _ = sock.write_all(resp.as_bytes()).await;
                        let _ = sock.shutdown().await;
                        let _ = app.emit(EVENT_DEEP_LINK, format!("http://127.0.0.1:{port}{target}"));
                        show_main(&app);
                        break;
                    }
                    let _ = sock.write_all(b"HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").await;
                }
            }
        }
    });
    Ok(Listening { redirect_uri: format!("http://127.0.0.1:{port}/callback") })
}

#[tauri::command]
pub fn t3k_cancel(state: State<'_, T3kListener>) {
    if let Some(tx) = state.0.lock().take() {
        let _ = tx.send(());
    }
}
