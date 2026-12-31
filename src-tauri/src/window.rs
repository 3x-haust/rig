use std::sync::atomic::{AtomicBool, Ordering};

use serde::Serialize;
use tauri::window::Color;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::engine::Engine;

pub const EVENT_SETTINGS: &str = "settings://changed";
pub const BACKGROUND: Color = Color(0x26, 0x27, 0x2A, 0xFF);

#[derive(Default)]
pub struct Ready(pub AtomicBool);

/// Brings the window up, unless a check runs the app out of sight with RIG_HIDDEN.
pub fn show_main(app: &AppHandle) {
    if std::env::var_os("RIG_HIDDEN").is_some() {
        return;
    }
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.show();
        let _ = w.unminimize();
        let _ = w.set_focus();
    }
}

pub fn mark_ready(app: &AppHandle, ready: &Ready) {
    ready.0.store(true, Ordering::SeqCst);
    show_main(app);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    version: String,
    build: String,
    os: &'static str,
    fake_engine: bool,
}

#[tauri::command]
pub fn app_info(app: AppHandle, engine: State<'_, Engine>) -> AppInfo {
    AppInfo {
        version: app.package_info().version.to_string(),
        build: env!("RIG_BUILD").to_string(),
        os: if cfg!(target_os = "macos") {
            "macos"
        } else if cfg!(windows) {
            "windows"
        } else {
            "linux"
        },
        fake_engine: engine.api().is_fake(),
    }
}

fn clean_tab(tab: Option<String>) -> String {
    tab.unwrap_or_default().chars().filter(|c| c.is_ascii_alphanumeric() || *c == '-').take(24).collect()
}

#[tauri::command]
pub async fn open_window(app: AppHandle, kind: String, tab: Option<String>) -> Result<(), String> {
    let tab = clean_tab(tab);
    let (hash, title, w, h, resizable) = match kind.as_str() {
        "settings" => (if tab.is_empty() { "settings".to_string() } else { format!("settings/{tab}") }, "설정", 760.0, 560.0, false),
        "credits" => ("credits".to_string(), "만든 사람들·라이선스", 640.0, 560.0, true),
        "about" => ("about".to_string(), "RIG에 관하여", 360.0, 320.0, false),
        other => return Err(format!("unknown window {other}")),
    };
    if let Some(win) = app.get_webview_window(&kind) {
        if kind == "settings" && !tab.is_empty() {
            let _ = win.eval(format!("location.hash = '#{hash}'"));
        }
        let _ = win.unminimize();
        let _ = win.show();
        return win.set_focus().map_err(|e| e.to_string());
    }
    let mut b = WebviewWindowBuilder::new(&app, &kind, WebviewUrl::App(format!("index.html#{hash}").into()))
        .title(title)
        .inner_size(w, h)
        .resizable(resizable)
        .maximizable(false)
        .minimizable(kind != "settings")
        .background_color(BACKGROUND)
        .zoom_hotkeys_enabled(false)
        .center()
        .focused(true);
    if kind == "credits" {
        b = b.min_inner_size(520.0, 420.0);
    }
    b.build().map(|_| ()).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn window_set_title(app: AppHandle, title: String, edited: bool) -> Result<(), String> {
    let Some(w) = app.get_webview_window("main") else { return Ok(()) };
    let shown = if cfg!(target_os = "macos") || !edited || title.starts_with('●') { title } else { format!("● {title}") };
    w.set_title(&shown).map_err(|e| e.to_string())?;
    #[cfg(target_os = "macos")]
    set_document_edited(&w, edited);
    Ok(())
}

#[cfg(target_os = "macos")]
fn set_document_edited(w: &WebviewWindow, edited: bool) {
    let Ok(ptr) = w.ns_window() else { return };
    let ptr = ptr as usize;
    let _ = w.run_on_main_thread(move || unsafe {
        let obj = &*(ptr as *const objc2::runtime::AnyObject);
        let _: () = objc2::msg_send![obj, setDocumentEdited: edited];
    });
}

#[tauri::command]
pub fn window_snap_overlay(app: AppHandle) {
    #[cfg(windows)]
    if app.get_webview_window("main").and_then(|w| w.is_focused().ok()).unwrap_or(false) {
        win::send_win_z();
    }
    #[cfg(not(windows))]
    let _ = app;
}

#[tauri::command]
pub fn window_system_menu(window: WebviewWindow, x: f64, y: f64) {
    #[cfg(windows)]
    win::system_menu(window, x, y);
    #[cfg(not(windows))]
    let _ = (window, x, y);
}

#[tauri::command]
pub fn set_zoom(window: WebviewWindow, factor: f64) -> Result<(), String> {
    window.set_zoom(factor.clamp(0.5, 2.0)).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn settings_changed(app: AppHandle, json: String) -> Result<(), String> {
    app.emit(EVENT_SETTINGS, json).map_err(|e| e.to_string())
}

#[cfg(windows)]
mod win {
    use tauri::WebviewWindow;
    use windows_sys::Win32::Foundation::HWND;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_LWIN};
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetSystemMenu, PostMessageW, TrackPopupMenu, TPM_LEFTBUTTON, TPM_RETURNCMD, WM_SYSCOMMAND};

    fn key(vk: u16, up: bool) -> INPUT {
        INPUT {
            r#type: INPUT_KEYBOARD,
            Anonymous: INPUT_0 { ki: KEYBDINPUT { wVk: vk, wScan: 0, dwFlags: if up { KEYEVENTF_KEYUP } else { 0 }, time: 0, dwExtraInfo: 0 } },
        }
    }

    pub fn send_win_z() {
        let z = b'Z' as u16;
        let inputs = [key(VK_LWIN, false), key(z, false), key(z, true), key(VK_LWIN, true)];
        unsafe {
            SendInput(inputs.len() as u32, inputs.as_ptr(), std::mem::size_of::<INPUT>() as i32);
        }
    }

    pub fn system_menu(window: WebviewWindow, x: f64, y: f64) {
        let Ok(hwnd) = window.hwnd() else { return };
        let hwnd = hwnd.0 as isize;
        let scale = window.scale_factor().unwrap_or(1.0);
        let origin = window.inner_position().map(|p| (p.x as f64, p.y as f64)).unwrap_or((0.0, 0.0));
        let sx = (origin.0 + x * scale) as i32;
        let sy = (origin.1 + y * scale) as i32;
        let _ = window.run_on_main_thread(move || unsafe {
            let hwnd = hwnd as HWND;
            let menu = GetSystemMenu(hwnd, 0);
            if menu.is_null() {
                return;
            }
            let cmd = TrackPopupMenu(menu, TPM_RETURNCMD | TPM_LEFTBUTTON, sx, sy, 0, hwnd, std::ptr::null());
            if cmd != 0 {
                PostMessageW(hwnd, WM_SYSCOMMAND, cmd as usize, 0);
            }
        });
    }
}
