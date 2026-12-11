#[allow(unused_imports)]
use std::sync::atomic::{AtomicBool, Ordering};
#[allow(unused_imports)]
use tauri::{Emitter, LogicalSize, Manager, WebviewWindow};

static RECORDING: AtomicBool = AtomicBool::new(false);
#[cfg(desktop)]
static BAR: AtomicBool = AtomicBool::new(false); // small quick-capture bar showing?
#[cfg(desktop)]
static PIN: AtomicBool = AtomicBool::new(false); // "keep on top" for the full window

#[cfg(desktop)]
const BAR_W: f64 = 680.0;
#[cfg(desktop)]
const BAR_H: f64 = 66.0;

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
        PIN.store(v, Ordering::SeqCst);
        if !BAR.load(Ordering::SeqCst) {
            let _ = window.set_always_on_top(v);
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, v);
    }
}

#[tauri::command]
fn set_mode(window: WebviewWindow, mode: String) {
    #[cfg(desktop)]
    {
        if mode == "bar" {
            enter_bar(&window);
        } else {
            enter_full(&window);
        }
    }
    #[cfg(not(desktop))]
    {
        let _ = (window, mode);
    }
}

#[tauri::command]
fn quit(app: tauri::AppHandle) {
    app.exit(0);
}

/// Full-screen transparent window where the user drags a rectangle.
#[tauri::command]
async fn open_region_selector(app: tauri::AppHandle) -> Result<(), String> {
    #[cfg(desktop)]
    {
        use tauri::{WebviewUrl, WebviewWindowBuilder};
        if let Some(old) = app.get_webview_window("overlay") {
            let _ = old.close();
        }
        let main = app.get_webview_window("main").ok_or("main window missing")?;
        let mon = main
            .current_monitor()
            .ok()
            .flatten()
            .or_else(|| main.primary_monitor().ok().flatten())
            .ok_or("no monitor found")?;
        let sf = mon.scale_factor();
        let p = mon.position();
        let s = mon.size();
        WebviewWindowBuilder::new(&app, "overlay", WebviewUrl::App("overlay.html".into()))
            .title("PodRec - select area")
            .decorations(false)
            .transparent(true)
            .always_on_top(true)
            .skip_taskbar(true)
            .resizable(false)
            .shadow(false)
            .focused(true)
            .position(p.x as f64 / sf, p.y as f64 / sf)
            .inner_size(s.width as f64 / sf, s.height as f64 / sf)
            .build()
            .map_err(|e| e.to_string())?;
    }
    #[cfg(not(desktop))]
    {
        let _ = app;
    }
    Ok(())
}

/// Called by the overlay: x, y, w, h as fractions (0..1) of the screen.
#[tauri::command]
async fn region_done(app: tauri::AppHandle, x: f64, y: f64, w: f64, h: f64) {
    if let Some(o) = app.get_webview_window("overlay") {
        let _ = o.close();
    }
    let _ = app.emit("region-selected", (x, y, w, h));
}

#[tauri::command]
async fn region_cancel(app: tauri::AppHandle) {
    if let Some(o) = app.get_webview_window("overlay") {
        let _ = o.close();
    }
    let _ = app.emit("region-cancelled", ());
}

#[cfg(desktop)]
fn target_monitor(w: &WebviewWindow) -> Option<tauri::Monitor> {
    w.cursor_position()
        .ok()
        .and_then(|c| w.monitor_from_point(c.x, c.y).ok().flatten())
        .or_else(|| w.current_monitor().ok().flatten())
        .or_else(|| w.primary_monitor().ok().flatten())
}

/// The small always-on-top quick-capture bar, centred at the top of the screen.
#[cfg(desktop)]
fn enter_bar(w: &WebviewWindow) {
    BAR.store(true, Ordering::SeqCst);
    let _ = w.set_min_size(None::<LogicalSize<f64>>);
    let _ = w.set_decorations(false);
    let _ = w.set_always_on_top(true);
    let _ = w.set_size(LogicalSize::new(BAR_W, BAR_H));
    if let Some(m) = target_monitor(w) {
        let sf = m.scale_factor();
        let mp = m.position();
        let ms = m.size();
        let x = mp.x + ((ms.width as f64 - BAR_W * sf) / 2.0) as i32;
        let y = mp.y + (12.0 * sf) as i32;
        let _ = w.set_position(tauri::PhysicalPosition::new(x, y));
    }
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("mode", "bar");
}

/// The normal PodRec window (player, downloads, settings).
#[cfg(desktop)]
fn enter_full(w: &WebviewWindow) {
    BAR.store(false, Ordering::SeqCst);
    let _ = w.set_decorations(true);
    let _ = w.set_resizable(true);
    let _ = w.set_min_size(Some(LogicalSize::new(560.0, 520.0)));
    let _ = w.set_size(LogicalSize::new(780.0, 680.0));
    let _ = w.set_always_on_top(PIN.load(Ordering::SeqCst));
    let _ = w.center();
    let _ = w.unminimize();
    let _ = w.show();
    let _ = w.set_focus();
    let _ = w.emit("mode", "full");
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
                enter_full(&w);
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
            set_mode,
            quit,
            open_region_selector,
            region_done,
            region_cancel
        ]);

    // Desktop only: the global Shift+Ctrl+X shortcut. Not compiled for Android,
    // so the shortcut cannot exist there.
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
                                // Shortcut while recording = stop (the app then shows the player)
                                let _ = w.emit("stop-recording", ());
                            } else if BAR.load(Ordering::SeqCst)
                                && w.is_visible().unwrap_or(false)
                            {
                                let _ = w.hide(); // pressed again = dismiss the bar
                            } else {
                                enter_bar(&w);
                            }
                        }
                    })
                    .build(),
            )
            .setup(|app| {
                // Ignore errors (e.g. another app already owns the shortcut).
                let _ = app.global_shortcut().register(Shortcut::new(
                    Some(Modifiers::CONTROL | Modifiers::SHIFT),
                    Code::KeyX,
                ));
                if let Some(w) = app.get_webview_window("main") {
                    enter_full(&w);
                }
                Ok(())
            })
            .on_window_event(|window, event| {
                // Main window's X button hides PodRec to the background so the shortcut keeps working.
                // (Blocked while recording. Use Quit to exit fully.)
                if window.label() == "main" {
                    if let tauri::WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                        if !RECORDING.load(Ordering::SeqCst) {
                            let _ = window.hide();
                        }
                    }
                }
            });
    }

    builder
        .run(tauri::generate_context!())
        .expect("error while running PodRec");
}
