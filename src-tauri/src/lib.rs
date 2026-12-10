use std::sync::atomic::{AtomicBool, Ordering};
use tauri::{Emitter, Manager, WebviewWindow};

static RECORDING: AtomicBool = AtomicBool::new(false);

#[tauri::command]
fn set_recording(v: bool) {
    RECORDING.store(v, Ordering::SeqCst);
}

#[tauri::command]
fn hide_window(window: WebviewWindow) {
    #[cfg(desktop)]
    {
        let _ = window.hide();
    }
    #[cfg(not(desktop))]
    {
        let _ = window;
    }
}

#[tauri::command]
fn set_pin(window: WebviewWindow, v: bool) {
    #[cfg(desktop)]
    {
        let _ = window.set_always_on_top(v);
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, v);
    }
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

/// Bring PodRec's own window to the front, centred at the top of the monitor.
#[cfg(desktop)]
fn show_top(w: &WebviewWindow) {
    if let (Ok(Some(m)), Ok(size)) = (
        w.current_monitor().or_else(|_| w.primary_monitor()),
        w.outer_size(),
    ) {
        let mp = m.position();
        let ms = m.size();
        let x = mp.x + (ms.width as i32 - size.width as i32) / 2;
        let y = mp.y + (10.0 * m.scale_factor()) as i32;
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("shown", ());
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    #[allow(unused_mut)]
    let mut builder = tauri::Builder::default();

    // Desktop only: single instance must be the first plugin.
    #[cfg(desktop)]
    {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| {
            if let Some(w) = app.get_webview_window("main") {
                show_top(&w);
            }
        }));
    }

    builder = builder
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .invoke_handler(tauri::generate_handler![
            set_recording,
            hide_window,
            set_pin,
            quit
        ]);

    // Desktop only: the global Shift+Ctrl+X shortcut and close-to-background.
    // None of this is compiled for Android, so the shortcut cannot exist there.
    #[cfg(desktop)]
    {
        use tauri_plugin_global_shortcut::{
            Builder, Code, GlobalShortcutExt, Modifiers, Shortcut, ShortcutState,
        };
        builder = builder
            .plugin(
                Builder::new()
                    .with_handler(|app, _shortcut, event| {
                        if event.state() != ShortcutState::Pressed {
                            return;
                        }
                        if let Some(w) = app.get_webview_window("main") {
                            if RECORDING.load(Ordering::SeqCst) {
                                // Shift+Ctrl+X while recording = stop and show the player
                                let _ = w.emit("stop-recording", ());
                                show_top(&w);
                            } else if w.is_visible().unwrap_or(false)
                                && w.is_focused().unwrap_or(false)
                            {
                                let _ = w.hide();
                            } else {
                                show_top(&w);
                            }
                        }
                    })
                    .build(),
            )
            .setup(|app| {
                // Ignore errors (e.g. another app already owns the shortcut) instead of crashing.
                let _ = app.global_shortcut().register(Shortcut::new(
                    Some(Modifiers::CONTROL | Modifiers::SHIFT),
                    Code::KeyX,
                ));
                if let Some(w) = app.get_webview_window("main") {
                    show_top(&w);
                }
                Ok(())
            })
            .on_window_event(|window, event| {
                // The window's X button hides PodRec to the background so the shortcut keeps working.
                // While recording, closing is blocked. Use the Quit button to exit fully.
                if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                    api.prevent_close();
                    if !RECORDING.load(Ordering::SeqCst) {
                        let _ = window.hide();
                    }
                }
            });
    }

    builder
        .run(tauri::generate_context!())
        .expect("error while running PodRec");
}
