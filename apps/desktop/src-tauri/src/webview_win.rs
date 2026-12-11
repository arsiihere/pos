//! W-8 on Windows: switch off what the WebView2 settings object allows (context menu, zoom, browser accelerator
//! keys such as F5 / Ctrl+R / Ctrl+P / Ctrl+F, DevTools). Developer builds keep them.

use tauri::WebviewWindow;
use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
use windows_core::Interface;

pub fn lock_down(window: &WebviewWindow, kiosk: bool) {
    if !kiosk {
        return;
    }
    let result = window.with_webview(|webview| unsafe {
        let Ok(core) = webview.controller().CoreWebView2() else {
            return;
        };
        let Ok(settings) = core.Settings() else { return };
        let _ = settings.SetAreDefaultContextMenusEnabled(false);
        let _ = settings.SetIsZoomControlEnabled(false);
        let _ = settings.SetAreDevToolsEnabled(false);
        let _ = settings.SetIsStatusBarEnabled(false);
        if let Ok(s3) = settings.cast::<ICoreWebView2Settings3>() {
            let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false);
        }
    });
    if let Err(e) = result {
        eprintln!("[pos-desktop] webview lock-down failed: {e}");
    }
}
