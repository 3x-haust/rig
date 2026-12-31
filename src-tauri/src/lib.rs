mod engine;
mod library;
mod midi;
mod menu;
mod store;
mod reference;
mod practice;
mod update;
mod t3k;
mod window;

use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use std::time::Duration;

use parking_lot::Mutex;
use tauri::{AppHandle, Emitter, Manager, WindowEvent};
use tauri_plugin_deep_link::DeepLinkExt;
use tauri_plugin_window_state::StateFlags;

use engine::{Engine, EngineApi, FakeEngine, RealEngine};

pub const EVENT_OPEN_FILES: &str = "app://open-files";
pub const EVENT_DEEP_LINK: &str = "app://deep-link";

#[derive(Default)]
struct PendingFiles(Mutex<Vec<String>>);

fn file_args(args: &[String]) -> Vec<String> {
    args.iter()
        .skip(1)
        .filter(|a| !a.starts_with('-') && !a.starts_with("rig://"))
        .filter(|a| PathBuf::from(a).is_file())
        .cloned()
        .collect()
}

fn open_files(app: &AppHandle, files: Vec<String>) {
    if files.is_empty() {
        return;
    }
    if app.state::<window::Ready>().0.load(Ordering::SeqCst) {
        let _ = app.emit(EVENT_OPEN_FILES, files);
    } else {
        app.state::<PendingFiles>().0.lock().extend(files);
    }
}

#[tauri::command]
fn app_ready(app: AppHandle, ready: tauri::State<'_, window::Ready>, pending: tauri::State<'_, PendingFiles>) {
    window::mark_ready(&app, &ready);
    let files = std::mem::take(&mut *pending.0.lock());
    if !files.is_empty() {
        let _ = app.emit(EVENT_OPEN_FILES, files);
    }
}

macro_rules! commands {
    ($($extra:path),*) => {
        tauri::generate_handler![
            practice::practice_analyze,
            practice::practice_cancel,
            practice::practice_model_available,
            practice::practice_multi_available,
            practice::practice_export_stems,
            practice::practice_preview,
            practice::practice_export,
            reference::reference_clipboard_url,
            reference::engine_match_reference,
            update::update_check,
            update::update_install,
            engine::engine_hosts,
            engine::engine_devices,
            engine::engine_start,
            engine::engine_stop,
            engine::engine_status,
            engine::engine_set_chain,
            engine::engine_set_param,
            engine::engine_set_layer,
            engine::engine_key,
            engine::engine_set_bypass,
            midi::midi_ports,
            midi::midi_set_off,
            engine::engine_set_input_gain,
            engine::engine_set_master,
            engine::engine_set_mute,
            engine::engine_clear_clips,
            engine::engine_tuner,
            engine::engine_test_tone,
            engine::engine_measure_latency,
            engine::engine_metronome,
            engine::engine_player,
            engine::engine_frames,
            engine::engine_legacy_params,
            engine::engine_open_driver_panel,
            store::store_load,
            store::store_save,
            store::file_read_text,
            store::file_write_text,
            library::library_dir,
            library::library_fetch,
            library::library_usage,
            library::library_clear_cache,
            library::library_import,
            library::library_files,
            library::library_reveal,
            app_ready,
            window::app_info,
            window::open_window,
            window::window_set_title,
            window::window_snap_overlay,
            window::window_system_menu,
            window::set_zoom,
            window::settings_changed,
            menu::menu_set,
            menu::menu_update,
            t3k::t3k_listen,
            t3k::t3k_cancel
            $(, $extra)*
        ]
    };
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| {
            window::show_main(app);
            open_files(app, file_args(&args));
        }))
        .plugin(tauri_plugin_window_state::Builder::default().with_state_flags(StateFlags::all() & !StateFlags::VISIBLE).with_denylist(&["about"]).build())
        .manage(update::Pending::default())
        .manage(practice::Practice::default())
        .plugin(tauri_plugin_updater::Builder::new().build())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_deep_link::init())
        .manage(Engine::new(if std::env::var_os("RIG_FAKE_ENGINE").is_some() { Arc::new(FakeEngine::new()) as Arc<dyn EngineApi> } else { Arc::new(RealEngine::new()) }))
        .manage(library::Library::new())
        .manage(menu::MenuState::default())
        .manage(window::Ready::default())
        .manage(t3k::T3kListener::default())
        .manage(PendingFiles::default())
        .register_asynchronous_uri_scheme_protocol("rigcache", library::protocol)
        .on_menu_event(|app, e| menu::emit_action(app, e.id().as_ref()))
        .on_window_event(|w, e| {
            if w.label() == "main" {
                if let WindowEvent::CloseRequested { .. } = e {
                    w.app_handle().exit(0);
                }
            }
        })
        .setup(|app| {
            let handle = app.handle().clone();
            menu::default_menu(&handle)?;
            app.state::<Engine>().attach(&handle);
            app.manage(midi::Midi::start(&handle));

            let dl = handle.clone();
            app.deep_link().on_open_url(move |event| {
                for url in event.urls() {
                    let _ = dl.emit(EVENT_DEEP_LINK, url.to_string());
                }
                window::show_main(&dl);
            });
            #[cfg(any(windows, target_os = "linux"))]
            let _ = app.deep_link().register_all();

            open_files(&handle, file_args(&std::env::args().collect::<Vec<_>>()));

            let fallback = handle.clone();
            std::thread::spawn(move || {
                std::thread::sleep(Duration::from_secs(2));
                if !fallback.state::<window::Ready>().0.load(Ordering::SeqCst) {
                    window::show_main(&fallback);
                }
            });
            Ok(())
        });
    #[cfg(debug_assertions)]
    let builder = builder.invoke_handler(commands!(engine::engine_debug_event));
    #[cfg(not(debug_assertions))]
    let builder = builder.invoke_handler(commands!());
    let app = builder
        .build(tauri::generate_context!())
        .expect("error while building RIG");

    app.run(|app, event| {
        #[cfg(not(target_os = "macos"))]
        let _ = (app, event);
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            let files = urls.iter().filter(|u| u.scheme() == "file").filter_map(|u| u.to_file_path().ok()).map(|p| p.to_string_lossy().into_owned()).collect();
            open_files(app, files);
        }
    });
}
