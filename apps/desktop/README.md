# apps/desktop — 05d Windows Desktop Shell

Tauri 2 (Rust) + WebView2 window, for **Windows 10 22H2 and 11 (x64, Home and Pro)**, around the hub's `/staff/`, `/kds/` and `/board/` pages.
Spec: `docs/specs/05d_Windows_Desktop_Shell_Spec_v0.5.1.md` (**DRAFT**). This folder is **batch 1** of §11:
start page, first-run and "hub unreachable" pages, kiosk window, navigation guard, single instance, auto-start.

Not a pnpm workspace member (own npm lockfile, like `apps/tablet`).

## Layout

| Path | What |
|---|---|
| `src-tauri/src/origin.rs` | hub address parsing, page families, start URL, navigation guard (W-2, W-3, W-5) |
| `src-tauri/src/probe.rs` | `GET /health` probe and its messages (W-6) |
| `src-tauri/src/settings.rs` | local `settings.json` (§5) |
| `src-tauri/src/lib.rs` | window, boot, commands, guards (§3.4), plugins |
| `src-tauri/src/webview_win.rs` | WebView2 lock-down on Windows (W-8) |
| `ui/` | the shell's own pages: splash, first run, hub unreachable (§8) |

## Run

```bash
cd apps/desktop
npm ci
npm test                         # cargo test (Rust unit tests, §10.2)
npm run dev                      # debug build: normal window, no kiosk
npm run build                    # release: NSIS installer in src-tauri/target/release/bundle/nsis/
```

A **debug** build, or `POS_SHELL_NO_KIOSK=1`, runs as a normal window (closable, no auto-start). A release build is
full-screen, cannot be closed, and registers itself to start at logon.

Settings live in `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\settings.json`; delete it to start the first run again.

## Building on Linux (development only)

Needs `libwebkit2gtk-4.1-dev libgtk-3-dev libayatana-appindicator3-dev librsvg2-dev`. The Linux build uses
WebKitGTK, not WebView2, so it checks the logic only; Windows behaviour is checked by `desktop.yml` and on the PC.
