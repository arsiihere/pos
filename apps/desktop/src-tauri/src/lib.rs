//! 05d Windows Desktop Shell, batch 1: start page, first-run and unreachable pages, kiosk window, navigation guard,
//! single instance, auto-start. [05d v0.1 §11 batch 1]

mod origin;
mod probe;
mod settings;
#[cfg(windows)]
mod webview_win;

use origin::{navigation_allowed, parse_origin, path_family, same_origin, start_url, Role};
use probe::ProbeResult;
use serde::Serialize;
use settings::Settings;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};

/// Tauri's default WebView2 arguments plus autoplay without a first tap. [W-11]
const BROWSER_ARGS: &str =
    "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection --autoplay-policy=no-user-gesture-required";

pub struct Shell {
    settings_path: PathBuf,
    settings: Mutex<Settings>,
}

impl Shell {
    fn snapshot(&self) -> Settings {
        self.settings.lock().map(|s| s.clone()).unwrap_or_default()
    }

    fn update(&self, f: impl FnOnce(&mut Settings) -> bool) {
        if let Ok(mut s) = self.settings.lock() {
            if f(&mut s) {
                if let Err(e) = settings::save(&self.settings_path, &s) {
                    eprintln!("[pos-desktop] settings save failed: {e}");
                }
            }
        }
    }
}

/// The shell's own pages. Tauri 2 serves them on `http://tauri.localhost` on Windows, `tauri://localhost` elsewhere.
fn local_url(page: &str) -> Url {
    let base = if cfg!(windows) {
        "http://tauri.localhost/"
    } else {
        "tauri://localhost/"
    };
    Url::parse(base).and_then(|b| b.join(page)).expect("static local url")
}

fn main_window(app: &AppHandle) -> Option<WebviewWindow> {
    app.get_webview_window("main")
}

fn go(app: &AppHandle, url: Url) {
    if let Some(w) = main_window(app) {
        if let Err(e) = w.navigate(url) {
            eprintln!("[pos-desktop] navigate failed: {e}");
        }
    }
}

/// W-2: no origin → first run; probe OK → the hub page; else the unreachable page. Runs off the UI thread.
fn boot(app: AppHandle) {
    let shell = app.state::<Arc<Shell>>().inner().clone();
    let s = shell.snapshot();
    let Some(origin) = s.hub_origin.clone() else {
        go(&app, local_url("setup.html"));
        return;
    };
    match probe::probe(&origin) {
        ProbeResult::Ok => go(&app, hub_start(&s, &origin)),
        _ => go(&app, local_url("unreachable.html")),
    }
}

fn hub_start(s: &Settings, origin: &str) -> Url {
    Url::parse(&start_url(origin, s.family(), s.role())).expect("origin was validated when stored")
}

/// §3.4: the local-only commands refuse a call from any other page.
fn require_local(webview: &tauri::Webview) -> Result<(), String> {
    match webview.url() {
        Ok(u) if origin::is_local(&u) => Ok(()),
        _ => Err("NOT_ALLOWED_HERE".into()),
    }
}

#[derive(Serialize)]
struct ProbeReply {
    ok: bool,
    origin: Option<String>,
    result: Option<ProbeResult>,
    message: String,
}

#[tauri::command]
fn get_hub(webview: tauri::Webview, shell: tauri::State<'_, Arc<Shell>>) -> Result<Option<String>, String> {
    require_local(&webview)?;
    Ok(shell.snapshot().hub_origin)
}

/// First-run page: parse the typed address and probe it. [W-6]
#[tauri::command]
async fn probe_hub(webview: tauri::Webview, address: String) -> Result<ProbeReply, String> {
    require_local(&webview)?;
    let origin = match parse_origin(&address) {
        Ok(o) => o,
        Err(e) => {
            return Ok(ProbeReply {
                ok: false,
                origin: None,
                result: None,
                message: e.message().into(),
            })
        }
    };
    let o = origin.clone();
    let result = tauri::async_runtime::spawn_blocking(move || probe::probe(&o))
        .await
        .map_err(|e| e.to_string())?;
    Ok(ProbeReply {
        ok: result.is_ok(),
        origin: Some(origin),
        message: result.message().into(),
        result: Some(result),
    })
}

/// First-run page: store the origin and the PC's role, then open the hub's pair page. [W-2, W-3]
#[tauri::command]
fn set_hub(
    app: AppHandle,
    webview: tauri::Webview,
    shell: tauri::State<'_, Arc<Shell>>,
    origin: String,
    role: String,
) -> Result<(), String> {
    require_local(&webview)?;
    let origin = parse_origin(&origin).map_err(|e| e.message().to_string())?;
    let role = Role::from_key(&role).ok_or("Pick what this PC is for.")?;
    shell.update(|s| {
        s.set_hub(origin.clone(), role);
        true
    });
    go(&app, hub_start(&shell.snapshot(), &origin));
    Ok(())
}

/// Unreachable page: probe the stored hub; on success go back to the remembered page. [W-7]
#[tauri::command]
async fn retry_hub(app: AppHandle, webview: tauri::Webview) -> Result<ProbeReply, String> {
    require_local(&webview)?;
    let shell = app.state::<Arc<Shell>>().inner().clone();
    let s = shell.snapshot();
    let Some(origin) = s.hub_origin.clone() else {
        go(&app, local_url("setup.html"));
        return Ok(ProbeReply {
            ok: false,
            origin: None,
            result: None,
            message: String::new(),
        });
    };
    let o = origin.clone();
    let result = tauri::async_runtime::spawn_blocking(move || probe::probe(&o))
        .await
        .map_err(|e| e.to_string())?;
    if result.is_ok() {
        go(&app, hub_start(&s, &origin));
    }
    Ok(ProbeReply {
        ok: result.is_ok(),
        origin: Some(origin),
        message: result.message().into(),
        result: Some(result),
    })
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        // W-14: a second start focuses the running shell.
        .plugin(tauri_plugin_single_instance::init(|app, _argv, _cwd| {
            if let Some(w) = main_window(app) {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
        }))
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .invoke_handler(tauri::generate_handler![get_hub, probe_hub, set_hub, retry_hub])
        .setup(|app| {
            let dir = app.path().app_local_data_dir()?;
            let settings_path = settings::file_in(&dir);
            let shell = Arc::new(Shell {
                settings: Mutex::new(settings::load(&settings_path)),
                settings_path,
            });
            app.manage(shell.clone());

            // Kiosk unless a debug build or POS_SHELL_NO_KIOSK is set (developer machines). [W-8]
            let kiosk = !cfg!(debug_assertions) && std::env::var_os("POS_SHELL_NO_KIOSK").is_none();
            if kiosk {
                // W-14: start at logon (per-user Run key).
                if let Err(e) = app.autolaunch().enable() {
                    eprintln!("[pos-desktop] autostart enable failed: {e}");
                }
            }

            let guard = shell.clone();
            let window = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
                .title("POS")
                .inner_size(1280.0, 800.0)
                .fullscreen(kiosk)
                .decorations(!kiosk)
                .additional_browser_args(BROWSER_ARGS)
                .zoom_hotkeys_enabled(false)
                // W-5 guard; W-3 remembers /staff/, /kds/ or /board/ on the hub origin.
                .on_navigation(move |url| {
                    let s = guard.snapshot();
                    let hub = s.hub_origin.as_deref();
                    let allowed = navigation_allowed(url, hub);
                    if !allowed {
                        eprintln!("[pos-desktop] navigation refused: {url}");
                        return false;
                    }
                    if let (Some(h), Some(f)) = (hub, path_family(url.path())) {
                        if same_origin(url, h) {
                            guard.update(|s| s.remember_family(f));
                        }
                    }
                    true
                })
                .build()?;

            #[cfg(windows)]
            webview_win::lock_down(&window, kiosk);

            if kiosk {
                window.on_window_event(|event| {
                    if let WindowEvent::CloseRequested { api, .. } = event {
                        api.prevent_close();
                    }
                });
            }

            let handle = app.handle().clone();
            std::thread::spawn(move || boot(handle));
            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running the POS desktop shell");
}
