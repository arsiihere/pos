# 05d Windows Desktop Shell — Module Spec

| | |
|---|---|
| Module | 05d Windows Desktop Shell (Rust / Tauri 2 shell around the hub's pages on Windows PCs; small hub and client changes) |
| Version | **v0.5 DRAFT — for a targeted check** (2026-12-11, hostile review `docs/reviews/05d_v0.4_hostile_review.md` fixed; owner "all rec" 22:29 PKT = W-O13 – W-O19) — v0.4 DRAFT (W-O9 – W-O12) — v0.3 DRAFT (W-O7, W-O8) — v0.2 DRAFT (W-O5, W-O6) — v0.1 DRAFT |
| Inherits | Shared Standards from the foundation's §6 (the version current when 05d is approved); not redefined here |
| Depends on | Foundation: §1 stack rows, D56 and its "removed" table row (⚠️ Changed by v0.5 (M-11): by section and row name, not line numbers; the foundation version current when 05d is approved). **00 HPA** (`/health`, `/staff/` + `/kds/` + `/board/` pages, §8.2 pair page and **SW-1 kiosk service worker**, §8.4 close-code texts, §8.7 client request rules); **02b** (QO-1 command queue, **QO-2 kiosk offline boot**); **05a** (pairing by request, `hardware_hint`, profile, screens); **05b v1.0.1** (the pattern this spec mirrors: probe, start page, main-frame errors N-2, bridge guards, canary release); **05** (customer display channel `features/staff/orders/customer-display/channel.ts`) |
| Reopens | **D56** "Native desktop shell for the Windows cashier — removed". ⚠️ Changed by v0.5 (M-11, W-O17): reason = **kiosk lock-down, auto-start and watchdog, alert sound after a reboot without a tap, the customer display placed on its monitor automatically, self-update from the hub**. PC-wired devices (drawer W-12, scale W-13) are deferred, so D56's original "device attached to the PC" condition is **not** the reason |
| Read by | 06 (later: the kiosk command queue stays IndexedDB, unchanged), the installation runbook |
| Stories | Owner request 2026-12-11 21:26 PKT ("desktop application for Windows … fast … Rust … pages fetched from the hub"); owner rulings W-O1 – W-O19 (§3.1) |
| Number | `05d` = after 05c (parked). Bump order: after the current 02b-TK / 05 integration merges |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-11 | First draft. |
| v0.2 | 2026-12-11 | **Owner rulings 21:55 PKT.** W-O5: a PC-wired cash drawer is wanted but **not a launch priority** — W-12 and row C-2 move to §12.3 (deferred), the bridge keeps no `drawer` method in `shell_api` 1, OQ-4's drawer part closed. W-O6: target **modern Windows** — Windows 10 22H2 and Windows 11, x64, Home and Pro; no Windows 7 / 8 / 8.1, no 32-bit, no ARM in the pilot; OQ-2 closed (per-user shell replacement, works on Home and Pro). Marked "⚠️ Changed by v0.2 (W-O5 / W-O6)". |
| v0.3 | 2026-12-11 | **Owner rulings 21:57–21:58 PKT.** W-O7: the customer display is a **second monitor** on the counter PC (W-10 as written). W-O8: the serial scale is **future scope, not now** — W-13, row C-3, batch 6, `scale.*` bridge methods, the `scale` setting, the scale health field, the `SCALE_*` codes and tests 5, 14, 23 move to §12.3; the cashier keeps typing weights (02b, unchanged). OQ-4 closed. Launch slice = batches 1–5. Marked "⚠️ Changed by v0.3 (W-O7 / W-O8)". |
| v0.4 | 2026-12-11 | **Owner "all rec" (22:00 PKT)** on the four open questions: W-O9 (OQ-1) WebView2 **Evergreen** + embedded bootstrapper; W-O10 (OQ-3) **local service PIN** per PC (W-20 as written); W-O11 (OQ-5) **unsigned installer for the pilot**, code-signing bought before selling to other restaurants; W-O12 (OQ-6) app name **"Arif POS"** for the pilot, renamed with the product. No open question left; next: hostile review in a fresh session (pipeline step 4). |
| **v0.5** | 2026-12-11 | **Hostile review `docs/reviews/05d_v0.4_hostile_review.md` (REWORK: 3 BLOCKER, 14 MAJOR, 16 MINOR, 10 NIT) fixed; owner "all rec" (22:29 PKT) on OD-1 – OD-5 and the review's recommendations = W-O13 – W-O19.** **BLOCKERS:** B-1 the hub address changes only behind the service PIN, from batch 1; the shell alone may navigate to its local pages; first run only on a truly fresh install; lost settings → PIN-gated recovery (W-5, W-20, W-21, §8); B-2 updates install only at a cold start of the kiosk user or by "Install update now" behind the PIN, one canary PC first, no install input from hub pages, an install flag the watchdog honours, a version floor (W-15, W-O13); B-3 a crash budget: 3 failed starts in 5 min → Edge kiosk on the same hub page, paired at install as the PC's fallback device (W-14, rule 5, W-O14). **MAJORS:** M-1 the kiosk offline boot is kept: the insecure-origin flag and a straight start on the remembered page (W-2, W-O15); M-2 an origin change restarts the process; M-3 kiosk only for `kiosk_user`, `POS_SHELL_NO_KIOSK` debug only, install as `pos`, Winlogon shell is the primary start; M-4 W-9 policies close Task Manager, Win+L, sign-out and the accessibility hotkeys; "Open Windows desktop" replaces "Exit to Windows"; M-5 `NavigationCompleted` replaces the 10 s `ready` timer, in batch 1; M-6 every WebView2 failure kind, a heartbeat, no `expect` on stored data; M-7 monitor identity by device name, placement on every display change, shared arguments, no-activate; M-8 the display route opens from `window.open` through a new-window handler in batch 1; M-9 the guard boundary is the Tauri ACL (calling frame origin + window label), three capabilities, a pure guard function; M-10 the identifier is frozen, a migration runbook (W-23, W-O16); M-11 the D56 reason (W-O17); M-12 settings writes are fsynced with a `.bak` (W-21); M-13 updater transport, endpoint, manifest checks, signing on the owner's machine, H-2's route group; M-14 tests renumbered and completed. **MINORS / NITS:** m-1 – m-16, n-1 – n-10, each marked. Toasts, `attention` and row D-1 dropped (m-2, W-O18). Windows 10 22H2 end of support acknowledged (m-10, W-O19). Marked "⚠️ Changed by v0.5 (<id>)". |

---

## §1. Header

### The five rules

1. **The shell is a window around the hub's pages.** It loads `http://<hub>/staff/`, `/kds/` or `/board/`, the same pages Chrome kiosk opens today. A UI change ships with `ship-client` and reaches every PC at its next page load; **only a native change needs a new installer** (same rule as 05b O-10).
2. **Rust where it creates real impact, nothing more.** The shell is small Rust: start-up, lock-down, the watchdog, updates, window placement. It does **not** re-implement any screen, any business rule, any money rule or any command. Every action still goes through the hub's commands.
3. **Honest about speed.** WebView2 is the same Chromium engine as Edge, so the hub pages render as fast as in Chrome kiosk. What the shell makes faster: cold start, no browser chrome, no popup to drag to the second screen every morning, alert sounds that play after a reboot without a first tap, an installer of a few MB. ⚠️ Changed by v0.5 (m-14, M-14): the cold-start target is **shell process start → first successful `NavigationCompleted` of the hub page ≤ 2 s** on the pilot PC (measured from the W-19 log); the start path has no probe and no update check before the page (W-2, W-15). Screen speed is owned by the client code and the hub, not by this spec.
4. **LAN only, for the shell's own traffic.** ⚠️ Changed by v0.5 (m-9): the shell talks only to the hub; its updates come from the hub. Windows Update and the Evergreen WebView2 runtime update themselves from Microsoft, and the embedded bootstrapper needs the internet once on a PC that lacks the runtime (§8.4).
5. **The pilot never depends on the shell to sell food.** ⚠️ Changed by v0.5 (B-3, W-O14): a PC without the shell runs the pages in Chrome / Edge kiosk exactly as D56 describes; **a shell that fails to start 3 times in 5 minutes hands the PC to Edge kiosk on the same hub page** (W-14), paired at install as that PC's fallback device (§8.4).

### In scope

⚠️ Changed by v0.2 (W-O6): supported Windows = **10 22H2 and 11, x64, Home and Pro**. The Windows project `apps/desktop/` (Tauri 2, Rust), the start-page choice and hub probe, first-run hub address and "what is this PC for", pairing by request (05a) inside the shell, kiosk lock-down, start-up, watchdog, crash budget and the Edge fallback, the kiosk offline boot inside the shell, the "hub unreachable" page, the customer display on the second monitor, alert sound without a first tap, self-update from the hub with a canary PC, the `PosShell` bridge with its capabilities and guards, the service PIN and the settings page, device health, the native log, the CI build, the install and migration runbook. ⚠️ Changed by v0.5 (m-2): Windows toasts are not in scope.

### Out of scope / deferred (§12.3)

Re-implementing any screen natively; a PC-wired cash drawer (W-12, W-O5); a serial scale (W-13, W-O8); Windows 7 / 8 / 8.1, 32-bit and ARM PCs (W-O6); Windows toasts and `attention` (W-O18); a native command queue (06 keeps IndexedDB); printing from the PC (printing stays the hub's print queue, 03c); card-terminal SDKs (05c parked); macOS / Linux builds; a Microsoft Store package; a code-signing certificate before selling (W-O11) (⚠️ Changed by v0.5 (n-3)); auto-discovery of the hub by mDNS (typed address, as 05b).

---

## §2. Existing architecture that must not change

- **Pages and sessions** (00): the session token lives in page memory only (00 §8.1); a reload signs the person out. The page keeps `pos-device` (`token`, `device_id`, `device_type`) in IndexedDB. Inside the shell WebView2 keeps IndexedDB in the shell's own user-data folder (`%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\EBWebView`), so a paired PC stays paired across restarts. ⚠️ Changed by v0.5 (M-10): that folder is **the shell's own profile**: its device keys and its command queue (02b QO-1) are separate from Chrome's or Edge's on the same PC, so a PC moving from Chrome kiosk to the shell is a new device (migration in §8.4), and the folder name depends on the Tauri `identifier`, which is frozen (W-23).
- ⚠️ Changed by v0.5 (M-1, W-O15): **The kiosk service worker and offline boot** (00 §8.2 SW-1, 02b QO-2): Chrome kiosk runs with `--unsafely-treat-insecure-origin-as-secure=<origin>` so the `/staff/` worker registers, and a page load with the hub down boots from cache ("Can't reach the hub — N orders are safe on this device") and reloads itself when the hub returns. **The shell keeps this exactly**: it passes the same flag (W-2) and starts straight on the remembered page.
- **Kiosk alerts are page-owned** (01d §8.1): the page opens alert mode on `cashier_kiosk`. The shell adds no alert socket (unlike 05b), because a kiosk's page is always open and in front.
- **Printing and the printer-kicked drawer** (03c): print jobs and drawer kicks go through the hub's print queue to LAN / USB printers attached to the hub. Unchanged.
- **Customer display channel** (05 QA7-2, QA8-15, SM-3): the cashier page publishes on `BroadcastChannel('pos-customer-display')`; the display is `<origin>/staff/#/customer-display`, opened today with `window.open('/staff/#/customer-display', 'pos-customer-display')` (`StaffApp.tsx`). The shell keeps the channel and the page's call; it only opens and places the window (W-10).
- **Close codes** (00 §8.4), **client request rules** (00 §8.7), **the IndexedDB command queue** (D56, 06): unchanged.
- **D56's reasoning stays true for the pages:** the app is useless without the hub, so the shell bundles no UI except its own local pages (§8).

---

## §3. Domain rules

### 3.1 Owner rulings

⚠️ Changed by v0.5 (n-2): in number order.

| ID | Ruling | Source |
|---|---|---|
| W-O1 | Build a native Windows desktop app in Rust; the pages come from the hub. Native jobs wanted: kiosk lock + auto-start; hub discovery + offline page; local hardware (cash drawer, customer display, scale); alerts + self-update. | 2026-12-11 21:26 PKT + answers |
| W-O2 | Screens on Windows through the shell: cashier / cash desk, takeaway + phone orders, pickup TV board, KDS on a PC. | 2026-12-11 answers |
| W-O3 | **In the 14 Feb 2027 launch.** | 2026-12-11 answers |
| W-O4 | Start with this spec draft plus a minimal Tauri scaffold that loads the hub page. | 2026-12-11 answers |
| W-O5 | A cash drawer attached to the PC is the goal for later, **not a priority now**: not in the launch. Drawers stay on the receipt printer (today's hub path). | 2026-12-11 21:55 PKT |
| W-O6 | Must work on **modern Windows, the one most PCs run**: Windows 10 22H2 and Windows 11 (x64, Home and Pro). | 2026-12-11 21:55 PKT |
| W-O7 | The customer display is a second monitor on the counter PC. | 2026-12-11 21:57 PKT |
| W-O8 | Scale reading from the PC: **future scope, not now.** | 2026-12-11 21:58 PKT |
| W-O9 | WebView2 Evergreen runtime + the embedded bootstrapper. | 2026-12-11 22:00 PKT ("all rec") |
| W-O10 | Leaving the kiosk / changing the hub address needs a local service PIN per PC. | same |
| W-O11 | Unsigned installer for the pilot; buy code signing before selling to other restaurants. | same |
| W-O12 | Windows app name "Arif POS" for the pilot; renamed with the product name (the display name only, W-23). | same |
| W-O13 | ⚠️ Changed by v0.5 (B-2, OD-1): an update installs only at a **cold start of the kiosk user** or by **"Install update now" behind the service PIN**; a new version goes to **one canary PC first**. | 2026-12-11 22:29 PKT ("all rec") |
| W-O14 | ⚠️ Changed by v0.5 (B-3, OD-2): after **3 failed starts in 5 minutes** the PC opens **Edge kiosk** on the same hub page; Edge is paired at install as that PC's fallback device. | same |
| W-O15 | ⚠️ Changed by v0.5 (M-1, OD-3): keep the kiosk offline boot inside the shell (insecure-origin flag, straight start on the remembered page). | same |
| W-O16 | ⚠️ Changed by v0.5 (M-10, OD-4): the Tauri `identifier` is **frozen forever**; PCs move from Chrome kiosk by the migration runbook (queue empty first). | same |
| W-O17 | ⚠️ Changed by v0.5 (M-11, OD-5): D56 is reopened for kiosk lock-down, auto-start and watchdog, alert sound after reboot, the placed customer display and self-update; PC-wired devices are deferred. | same |
| W-O18 | ⚠️ Changed by v0.5 (m-2): no Windows toasts, no `attention`; row D-1 dropped. | same |
| W-O19 | ⚠️ Changed by v0.5 (m-10): Windows 10 22H2 is accepted although it is past end of support (14 Oct 2025); WebView2 is supported on it until at least Oct 2028; pilot PCs move to Windows 11 when they are replaced. | same |

### 3.2 Decisions

| ID | Decision | Prevents |
|---|---|---|
| W-1 | **Tauri 2 + Rust, WebView2.** One Rust process hosting WebView2 (Evergreen, W-O9; preinstalled on Windows 10 22H2 and 11; the installer embeds the bootstrapper, ~2 MB, which needs the internet once on a PC that lacks the runtime). No Electron, no native UI toolkit. | Two UIs; a heavy runtime |
| W-2 | **Start page.** ⚠️ Changed by v0.5 (M-1, B-1, m-14, W-O15). The decision is made natively at start, with no probe on the common path: (1) **stored origin + remembered page family** → navigate straight to `<origin><family path>`; with the hub down, the page's service worker runs the offline boot (§2), and with no worker yet the load fails and W-7 takes over. (2) **stored origin, no family** (not paired yet) → `probe_hub` (W-6, 3 s, off the UI thread, splash showing) → OK: `<origin>/pair?hint=<hint>`; failed: the unreachable page. (3) **no origin** → first run **only if** no `EBWebView` folder exists and no PIN hash has ever been stored (W-21); otherwise the PIN-gated recovery page (§8.2). The WebView2 environment is created with `BROWSER_ARGS` (W-11) plus `--unsafely-treat-insecure-origin-as-secure=<origin>` when an origin is stored. The origin is stored **origin only** (`http://host:port`). | A white screen at boot; a lost offline boot; first run reachable by accident |
| W-3 | **Start path from the PC's role.** The first-run page asks "What is this PC for?": **Counter** (→ hint `cashier_kiosk`), **Kitchen screen** (→ `kds`), **Pickup board** (→ `cashier_kiosk`; the approver picks the `board` profile). The shell opens `/pair?hint=<hint>`. After pairing the hub's pair page sends the device to `/staff/`, `/kds/` or `/board/`; the shell **remembers the last main-frame path family** among those three (from its navigation handler) and starts there next time. The role is only a default for the approver's form. | A KDS PC opening the cashier page after a reboot |
| W-4 | **No token in native.** The page keeps the device token in IndexedDB as in Chrome kiosk. The shell never reads, copies or stores it. Updates need no token (W-15). | A second copy of a secret |
| W-5 | **Navigation guard.** ⚠️ Changed by v0.5 (B-1, M-8, m-5, m-6, m-11). The main window may load (a) the stored hub origin (scheme, host, port exact) and (b) a **local** page **only when the shell itself started that navigation** (a one-shot "expected local URL" set by the shell's `go()`); any other navigation into the local origin — a hub script, a link, a history step — is refused and logged. Local = scheme `http`, host `tauri.localhost`, no port (Windows); `tauri://localhost` is accepted only in non-Windows developer builds. `window.open` is **denied** (Tauri's default), except a new-window handler that turns exactly `<origin>/staff/#/customer-display` into the display window (W-10). Every download is cancelled and logged. A local page loaded after boot (e.g. `index.html`) calls `boot` and re-runs W-2. | A kiosk escaping to the web; a hub script reaching the PIN-less pages; a back step showing "Starting…" forever |
| W-6 | **Hub probe** (`probe_hub`, Rust, as 05b M-16): `GET <origin>/health`; OK = `200` with `status: 'ready'`, `provisioned: true` and a `hub_version` field. `200` whose `data` has only `status` → "Connect to the staff network"; any other `200` without `hub_version` → "Not a POS hub"; `HOST_NOT_ALLOWED` → "Use the address shown on the hub's setup page (with the port)"; not ready → "The hub is starting…" and retry; no answer → "No hub at this address". The address must include the port. ⚠️ Changed by v0.5 (n-7): the probe sends `X-Shell-Version: <shell version>`, not `X-Client-Version`. | A first run that cannot finish |
| W-7 | **Load failure.** ⚠️ Changed by v0.5 (M-5): the shell handles WebView2 `NavigationCompleted` on the **main frame** (through `with_webview`): `IsSuccess == false`, or `HttpStatusCode >= 500` on a hub-origin navigation → `probe_hub` → failed: the local unreachable page (retry every 5 s, back to the remembered page on success); OK: reload once, then the unreachable page with the HTTP status. Subresource failures are ignored. A hub that stops **under a loaded page** causes no navigation, so nothing happens: the page keeps its session and shows its own "Can't reach the hub" state (00 §8.7). `PosShell.ready` stays only to record the path family and for the health card. | Edge's own error page on a kiosk; a reload that signs the cashier out for a blip; a pairing PC tripping a timer |
| W-8 | **Kiosk window.** ⚠️ Changed by v0.5 (M-7, m-16, n-4). One borderless full-screen window **placed on the primary monitor** at start and on every display change (W-10). Blocked inside the shell: close (`CloseRequested` prevented), Alt+F4, browser accelerator keys (F5, Ctrl+R, Ctrl+P, Ctrl+F, Ctrl+W, Ctrl+Shift+I), pinch and Ctrl+wheel zoom, swipe navigation, the context menu, DevTools, the status bar, **general autofill and password autosave** (`ICoreWebView2Settings4`), downloads (W-5). Text selection is left to the page. Ctrl+Alt+Del, Win+L, Win key and Alt+Tab are closed at the OS level by W-9. | Staff closing the POS or opening the browser |
| W-9 | **OS lock-down by the runbook, per PC.** ⚠️ Changed by v0.2 (W-O6) and v0.5 (M-3, M-4, m-12). A dedicated local Windows user `pos` with auto-logon (password stored as an LSA secret by Sysinternals Autologon, never `DefaultPassword`); the shell's exe is that user's shell (per-user `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon\Shell`), so Explorer never starts for `pos`. Per-user policies (Home and Pro honour them): `Policies\System` `DisableTaskMgr=1`, `DisableLockWorkstation=1`, `DisableChangePassword=1`; `Policies\Explorer` `NoLogoff=1`; Sticky / Filter / Toggle Keys hotkeys off; the Narrator shortcut off. The owner's admin user stays normal (W-20 kiosk user). Tested on one Home and one Pro PC (§10 test 25) and re-tested after each Windows feature update. | A kiosk that is "locked" until someone presses Ctrl+Shift+Esc |
| W-10 | **Customer display on the second monitor.** ⚠️ Changed by v0.3 (W-O7) and v0.5 (M-7, M-8, m-15). URL `<origin>/staff/#/customer-display`. Device setting `customer_display`: `off` or a monitor identity = the Windows device name (`\\.\DISPLAYn`) plus the monitor's friendly name; when it does not match and exactly two monitors are present, the non-primary one is used. The shell opens the display window at start and whenever it closes, and the page's own `window.open` of that URL (W-5's handler) focuses or opens it, so **no client change is needed for the button**. The window is borderless full-screen on that monitor, created with the **same** browser arguments as the main window (one constant), in the same WebView2 environment (so the `BroadcastChannel` reaches it), with `WS_EX_NOACTIVATE` so a customer's touch never takes focus from the cashier. On every `WM_DISPLAYCHANGE` (handled on the main window's HWND) both windows are re-placed and the display window is reopened if its monitor is back. Its capability grants `ready` only (W-16). The guard never uses the URL fragment. | Dragging a popup every morning; a display that vanishes after a cable wiggle; the till jumping to the customer's screen |
| W-11 | **Sound.** ⚠️ Changed by v0.5 (m-2, n-8, W-O18). WebView2 starts with `BROWSER_ARGS` = Tauri 2.13's default `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection` (copied from that version; re-checked on every Tauri upgrade) plus `--autoplay-policy=no-user-gesture-required`, so the page's alert and order sounds play after a reboot without a first tap. No toasts and no `attention` (W-O18). | A kiosk that is silent until someone touches it |
| W-12 | ⚠️ Changed by v0.2 (W-O5): **DEFERRED** (§12.3). Local cash drawer wired to the PC: device setting `drawer`, kick bytes ESC p 0 25 250, `PosShell.drawer.kick()` only where the hub answers "no drawer on this device's printer". | — |
| W-13 | ⚠️ Changed by v0.3 (W-O8): **FUTURE SCOPE** (§12.3). Serial scale: CAS-type continuous and Toledo 8217, `PosShell.scale.read()`, a "Read scale" button on the 02b weigh sheet. | — |
| W-14 | **Start-up, watchdog, failures and the crash budget.** ⚠️ Changed by v0.5 (B-3, M-3, M-6, W-O14). **Start-up:** on W-9 PCs the Winlogon shell starts the POS (primary); on kiosk PCs without W-9 the per-user Run key does (`tauri-plugin-autostart`, written only for `kiosk_user`, W-20). Single instance: a second start focuses the first. **Watchdog:** a Task Scheduler task installed by the runbook runs every 1 min for `pos` and starts the shell with `--watchdog` if it is not running, **unless** `installing.flag` (W-15) or `paused.flag` (W-20) is fresh, or the crash budget handed the PC to Edge; it also kills and restarts a shell whose `heartbeat` file (written every 10 s by the event loop) is older than 60 s. **WebView2 failures** (`ProcessFailed`): `RenderProcessExited` → reload the remembered path; `RenderProcessUnresponsive` → reload after 10 s; `BrowserProcessExited` → restart the process; more than 3 render failures in 2 min → the local "The POS page keeps stopping" page, retrying every 60 s. **Crash budget:** a start that reaches no successful hub-page `NavigationCompleted` within 60 s counts as failed (kept in settings); **3 failed starts in 5 min** → the shell launches `msedge.exe --kiosk <origin><start path> --edge-kiosk-type=fullscreen --no-first-run --unsafely-treat-insecure-origin-as-secure=<origin> --user-data-dir=%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\EdgeFallback`, writes `fallback.flag`, and exits; the watchdog stops starting the shell. The next Windows logon of `pos` clears the budget and the flag and tries the shell again. **No `expect`/`unwrap` on stored data**: an invalid stored origin goes to the recovery page (W-21). | A crashed or hung POS nobody can restart; a counter dead for a whole service |
| W-15 | **Self-update from the hub.** ⚠️ Changed by v0.5 (B-2, M-13, m-13, W-O13). `tauri-plugin-updater` with the endpoint set at runtime (`<origin>/app/windows/latest.json`) and `dangerousInsecureTransportProtocol: true` (HTTP on the LAN; trust rests on the signature, not the transport). **Integrity:** the ed25519 / minisign public key is built into the shell; the private key never enters the repo, CI or the hub (§7). **Manifest checks:** the installer `url` must be on the stored origin; the version must be above the running one **and** not below `highest_version` (the highest ever installed, kept in settings), so an old signed installer relabelled as newer is refused. **Canary:** `latest.json` may carry `staged_to: [<install_id>]`; while it does, only those PCs take it (`install_id` = a ULID created at first run, shown on the settings page). **When:** download at any time after the hub page is painted; **install only** (a) at a **cold start** = a start without `--watchdog` whose Windows logon session id differs from the one stored at the previous start, before the hub page loads, or (b) by "Install update now" on the PIN-gated settings page. No hub page can trigger an install: the bridge has `update.status()` only. **During an install** the shell writes `installing.flag` (10 min TTL), the updater exits the shell and runs the NSIS installer passively, and the new shell clears the flag. | Updates during a rush; a LAN script forcing an outage; one bad build reaching every PC; a downgrade |
| W-16 | **`PosShell` bridge, capabilities and guards.** ⚠️ Changed by v0.5 (M-2, M-9, m-3, m-15). The shell injects `window.PosShell` (a thin wrapper over Tauri IPC) into hub-origin and local pages; `apps/client` reads it as `window.PosShell` and imports nothing from Tauri. **Boundary = the Tauri ACL**: the calling frame's `Origin` and the window label. Three capabilities: `local-pages` (window `main`, local origin: the local commands), `hub-pages` (window `main`, `remote.urls = ["<origin>/*"]`, added at start from the stored origin: the `PosShell` command permissions only, no `core:default`), `display` (window `display`, remote origin: `allow-ready` only). The shell **also** checks the main-frame origin (defence in depth). The decision is one pure function `guard(cmd, window_label, frame_origin, main_url, hub_origin) → allow | NOT_ALLOWED_HERE` (§3.4). **An origin change writes settings and restarts the process** (`app.restart()`): a runtime capability cannot be removed and the WebView2 arguments are fixed per environment, so this is the only way the old origin loses the bridge. Same after first run's `set_hub`. `PosShell` and 05b's `PosNative` never coexist (one is Windows, one Android); the client treats them as exclusive (C-1). Residual risk as 05b O-14: an injected hub-page script can call the hub-page bridge, which exposes no secret, no install and no way out of the kiosk. | Any site calling native code; the display window calling the till's methods; an old hub keeping the bridge |
| W-17 | **Native / web compatibility.** `PosShell.info()` returns `shell_api` (integer, starts at 1) and `version`. The page declares `MIN_SHELL_API`; below it, a banner "Update the desktop app — it updates at the next start". | A new page calling a method an old shell lacks |
| W-18 | **Device health** (from `PosShell.health()`): hub origin, last probe, last successful `NavigationCompleted`, WebView2 runtime version, shell version, `shell_api`, `install_id`, kiosk user and current user, start-up method (Winlogon / Run key), watchdog task present, heartbeat age, failed starts in the budget, fallback used this logon, OS lock (W-9) policies detected, display monitor found, update state. ⚠️ Changed by v0.5 (m-3): a separate "This PC" card on the Me screen when `PosShell` is present (05b's card shows only with `PosNative`). | A broken setup nobody notices until the rush |
| W-19 | **Native log** (⚠️ Changed by v0.5 (m-7): built in **batch 1**). JSONL in `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\logs`, rotated at 5 MB (2 files): process start (with `--watchdog` or not), start path, probe results, navigations and new windows refused, downloads cancelled, `NavigationCompleted` failures, WebView2 failures, crash-budget steps, update steps, PIN failures, settings recovery. `eprintln!` is not used for anything that must be kept. Uploaded nowhere in the pilot. | No evidence after a bad day |
| W-20 | **Service PIN, kiosk user and the settings page.** ⚠️ Changed by v0.5 (B-1, M-3, M-4, m-1, W-O10). **Kiosk user:** first run records the Windows user that completes it as `kiosk_user` (the runbook does it as `pos`). Kiosk mode (W-8), the Run key and the watchdog apply **only when the current user is `kiosk_user`**; any other user gets a normal closable window and no Run key. `POS_SHELL_NO_KIOSK` is honoured in debug builds only. **PIN:** at least 6 digits, set on the first-run page during the runbook install (first run is reachable only on a fresh install, W-2); stored as an Argon2id hash (m = 19 MiB, t = 2, p = 1) in settings, `settings.json.bak` and `pin.hash`. 5 wrong tries → locked 60 s, then doubling up to 30 min; the count and the lock time are persisted, so a restart does not reset them. `settings.json` is writable by `pos`, so the PIN stops people who have not escaped the kiosk, nothing more. **Settings page** (§8.2): opened by holding **Ctrl+Shift+F12 for 5 s** on any page, or the "Hold 5 seconds" control on the unreachable / recovery pages, always behind the PIN; from batch 1. **"Open Windows desktop"** (replaces "Exit to Windows"): writes `paused.flag` (until the next logon), starts `explorer.exe` in this session and minimises the kiosk window. | Staff changing the hub or quitting; the owner's account turned into a kiosk |
| W-21 | ⚠️ Changed by v0.5 (M-12, B-1, M-6): **Durable settings.** `save` = write `settings.json.tmp` → `File::sync_all` → rename over `settings.json` → copy the previous good file to `settings.json.bak`. `load` = `settings.json`, else `.bak`, re-validating `hub_origin` with `parse_origin`; an unreadable pair, or an invalid origin, is **recovery**, never first run, once a PIN hash exists in `pin.hash` or an `EBWebView` folder exists. With every copy lost, the PC needs the runbook's reinstall (an admin deletes the app's folder), which first run then covers. | A power cut putting a counter PC into first run |
| W-22 | ⚠️ Changed by v0.5 (m-4): **Local commands match the code**: `get_hub() → string \| null`, `probe_hub({ address }) → { ok, origin, result, message }`, `set_hub({ origin, role })`, `retry_hub() → { ok, origin, result, message }`, `boot()`, and from the settings page `pin_check({ pin })`, `pin_set({ pin })` (first run only), `settings_get()`, `settings_set({ … })`, `install_update_now()`, `open_desktop()`. | Spec and code naming two different APIs |
| W-23 | ⚠️ Changed by v0.5 (M-10, W-O16): **The Tauri `identifier` `pk.arifchatkhara.pos.desktop` is frozen forever**; renaming the product changes `productName` and the window title only. The WebView2 data folder, the token and the queue depend on it. | Every PC losing its token and queued orders at a rename |

### 3.3 First run and lifecycle

```
 Windows logon (pos, auto) ─► Winlogon shell starts the POS (cold start)    [watchdog: --watchdog, not cold]
     │ cold start + update downloaded + not staged away + above the floor ─► install (W-15) ─► restart
     ▼
 settings? ── origin + family ─► <origin><family path>  (hub down → service worker offline boot)
     │        origin, no family ─► probe ─► OK: /pair?hint=<hint> │ failed: unreachable page
     │        none, fresh PC (no EBWebView, no PIN ever) ─► first run: address → probe → role → PIN → restart
     │        none or invalid, not fresh ─► recovery (PIN) ─► settings page
     ▼
 main-frame NavigationCompleted fails ─► probe ─► unreachable page (retry 5 s) ─► back on success
 3 starts without a successful hub page in 5 min ─► Edge kiosk (fallback device) until the next logon
```

### 3.4 Guard table (W-16)

⚠️ Changed by v0.5 (M-9, B-2, m-15): boundary = Tauri ACL (calling frame origin + window label); the shell also checks the main-frame origin. The URL fragment is never used.

| Command | Capability (window) | Allowed from |
|---|---|---|
| `get_hub`, `probe_hub`, `set_hub`, `retry_hub`, `boot`, `pin_check`, `pin_set`, `settings_get`, `settings_set`, `install_update_now`, `open_desktop` | `local-pages` (`main`) | local origin only; `pin_set` only during first run; `settings_set`, `install_update_now`, `open_desktop` only within 5 min of a correct `pin_check` |
| `ready` | `hub-pages` (`main`), `display` (`display`) | hub origin |
| `info`, `health`, `update.status` | `hub-pages` (`main`) | hub origin |
| anything else | — | `NOT_ALLOWED_HERE`, logged |

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| 00 | `/health`, `/staff/`, `/kds/`, `/board/`, `/pair`, SW-1 worker, §8.4 texts, §8.7 rules, `/app/windows/*` (H-2) | W-2, W-3, W-6, W-7, W-15 |
| 02b | QO-1 queue, QO-2 offline boot | §2, W-2 |
| 05a | pairing by request, `hardware_hint` (`cashier_kiosk`, `kds`), profile `board` | W-3 |
| 05 | `DISPLAY_ROUTE` `/customer-display`, `DISPLAY_CHANNEL` `pos-customer-display`, the page's `window.open` | W-10 |

### 4.2 Exposes — `PosShell` (Rust commands; TS interface in `apps/client/src/features/native/shell.ts`, read as `window.PosShell`, no Tauri import in `apps/client`)

⚠️ Changed by v0.5 (B-2, M-8, m-2): `set_session`, `attention`, `display.*` and `update.install` are removed.

| Method | Returns | Notes |
|---|---|---|
| `info()` | `{ shell_api, version, webview2_version }` | W-17 |
| `ready({ path })` | — | W-7 (path family, health only) |
| `health()` | the W-18 fields | W-18 |
| `update.status()` | `{ state: 'none' \| 'downloading' \| 'ready', version? }` | W-15, W-17; read only |

`shell_api` = **1**. The local commands are listed in W-22.

### 4.3 Changes to other specs (R26) — *proposed with v0.5, applied only after owner approval*

⚠️ Changed by v0.5 (n-1): numbered 4.3 (was 4.5).

| Row | Target | Change |
|---|---|---|
| F-1 | Foundation (the version current when 05d is approved): §1 "Client — Windows cashier", "Client — pickup board" and "Client — KDS" rows, the D56 row of the "removed" table, the §12 YAGNI line; `CLAUDE.md` stack row; README R-row | ⚠️ Changed by v0.5 (M-11, W-O17). "Chrome or Edge kiosk mode" → "**05d desktop shell** (Tauri 2 / WebView2) loading the hub-served pages; Chrome / Edge kiosk remains supported, and a shell that fails 3 starts in 5 min hands the PC to Edge kiosk (05d W-14)". D56 row: "removed" → "**reopened by 05d** (owner 2026-12-11): kiosk lock-down, auto-start and watchdog, alert sound after reboot, the customer display placed automatically, self-update; PC-wired devices (drawer, scale) deferred". KDS row: "browser, or the 05d shell on a Windows PC". By section and row name, not line numbers. |
| H-1 | 00 §8.2 pair page (`auth/pair-page.ts`) | `?hint=cashier_kiosk` and `?hint=kds` are honoured as the request's `hardware_hint`. Same "default for the form only" rule as 05a. |
| H-2 | 00 §6 new routes (next free numbers), a route group and a CLI | ⚠️ Changed by v0.5 (M-13, B-2). Group **`lan-public`**: Host check, provisioned hub, refused on the guest network (`403 GUEST_NETWORK_FORBIDDEN`), **no device token** (W-15). `GET /app/windows/latest.json`: rendered per request from the shipped release record — `version`, `notes`, `pub_date`, optional `staged_to: [install_id]`, `platforms.windows-x86_64.{ signature, url }` with `url` = **the request's validated Host origin** + `/app/windows/<file>`. `GET /app/windows/<file>`: only names matching `^arif-pos_\d+\.\d+\.\d+_x64-setup\.exe$` from the hub's data folder `app/windows/`. Nothing shipped → the hub's standard not-found answer. CLI `pnpm --filter @pos/hub ship-desktop <installer> <sig> --version <semver> [--stage <install_id>…]` copies both files and writes `app/windows/release.json`; `ship-desktop --release` clears `staged_to`. **No migration** (files only). |
| H-3 | ⚠️ Changed by v0.5 (M-1): 00 §8.2 SW-1, 02b §8 QO-2 | Note only: "the 05d shell runs with the same `--unsafely-treat-insecure-origin-as-secure` flag, so the worker and the offline boot behave as in Chrome kiosk". No behaviour change. |
| C-1 | client (`features/native/shell.ts`, staff, `/kds/`, `/board/` and display entries, Me screen) | ⚠️ Changed by v0.5 (m-3, M-8, B-2). Read `window.PosShell`; call `ready({ path })` on every page load, the display route included; `PosShell` and `PosNative` are exclusive: with `PosShell` the page follows its **browser** branches everywhere (`main.tsx`'s unpaired → `/pair` is the browser's; no `setSession`, no alert hand-off; the display button keeps `window.open`), and only adds the "This PC" health card (W-18) and the "Update the desktop app" banner (W-17). No behaviour change without the shell. |
| C-2 | 03c / 05 drawer client path | ⚠️ Changed by v0.2 (W-O5): deferred with W-12; not applied. |
| C-3 | 02b weigh sheet | ⚠️ Changed by v0.3 (W-O8): future scope with W-13; not applied. |
| ~~D-1~~ | ~~01d §8.1 `attention`~~ | ⚠️ Changed by v0.5 (m-2, W-O18): dropped. |
| A-1 | 05a §8 device types | Note: a Windows PC in the 05d shell is a `cashier_kiosk` or `kds` like any kiosk browser; its Edge fallback is a second device of the same type (§8.4). No new device type. |

---

## §5. Data model and migrations

**No hub migration.** ⚠️ Changed by v0.5 (B-1, B-2, B-3, M-6, M-12, m-13, W-23). The shell keeps, in `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\` (identifier frozen, W-23):

| File | Contents |
|---|---|
| `settings.json` (+ `.bak`, W-21) | `hub_origin`, `role`, `last_path_family`, `customer_display`, `kiosk_user`, `install_id`, `highest_version`, `service_pin_hash`, `pin_fail_count`, `pin_locked_until`, `failed_starts` (times), `last_logon_session` |
| `pin.hash` | the PIN hash, written only by `pin_set` |
| `heartbeat` | written every 10 s (W-14) |
| `installing.flag`, `paused.flag`, `fallback.flag` | W-15, W-20, W-14 |
| `logs\` | W-19 |
| `EBWebView\` | WebView2 user data: IndexedDB with the device token and the command queue, the service worker cache |
| `EdgeFallback\` | the Edge fallback profile, paired at install (§8.4) |

Device settings are per PC and set from the settings page, because they describe that PC, not restaurant config. `update_channel` is removed (m-13): canary is `staged_to`.

## §6. Endpoints

New: `GET /app/windows/latest.json`, `GET /app/windows/<file>` in group `lan-public` (H-2). Changed: the pair page hint (H-1). No other hub change.

## §7. Cross-cutting

- **Security:** cleartext HTTP on the LAN as every client today; the bridge is granted to the stored origin only, holds no secret and cannot install or leave the kiosk (W-16); navigation guard (W-5); updates trusted by signature, with the manifest URL pinned to the stored origin and a version floor (W-15). Accepted LAN risk, as 05b O-14: a script injected into a hub page can call `ready`, `info`, `health`, `update.status`.
- **Signing** (⚠️ Changed by v0.5 (M-13)): CI builds **unsigned** installers (no updater artifacts, no key). The owner signs a release on his own machine with `tauri signer sign` (private key in his password manager + one offline copy) and runs `ship-desktop`. The public key is in `tauri.conf.json`.
- **Installer:** NSIS per-user install, run **while signed in as `pos`** (§8.4), so the app lands in that user's profile. Unsigned in the pilot (W-O11): SmartScreen shows "Unknown publisher" on the first manual install.
- **Dependencies (pinned)** ⚠️ Changed by v0.5 (m-8, m-2): `tauri` 2, `tauri-build`, `tauri-plugin-single-instance`, `tauri-plugin-autostart`, `tauri-plugin-updater`, `serde`, `serde_json`, `ureq` (probe), `url`, `argon2` (W-20), `ulid` (`install_id`); Windows only: `webview2-com` 0.39 and `windows-core` 0.62 (same versions as wry; W-7, W-8, W-14), `windows` 0.62 (HWND styles, `WM_DISPLAYCHANGE`, monitor names, logon session id; W-10, W-15). No `tauri-plugin-notification`; `serialport` waits for W-12 / W-13. Anything else → ask first.
- **Performance budget (manual, pilot PC, never in the gate):** rule 3's cold start ≤ 2 s; shell RAM (Rust process, excluding WebView2) ≤ 30 MB; installer ≤ 15 MB.
- **CI:** `.github/workflows/desktop.yml` on changes under `apps/desktop/**`: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` and `tauri build` on `windows-latest`, uploading the unsigned NSIS installer as an artifact. A required check for those changes once approved (owner sets branch protection), as `tablet.yml`.

## §8. Client contract (local pages, bundled in the shell)

⚠️ Changed by v0.5 (B-1, M-4, M-6, m-12, M-10).

1. **First-run page** — only on a fresh PC (W-2): hub address `host:port` → `probe_hub` → the W-6 messages; "What is this PC for?"; the service PIN twice (6+ digits); records `kiosk_user` and `install_id`; then the shell restarts onto `/pair?hint=<hint>`.
2. **Settings page** — behind the PIN (W-20): hub address (change → "This PC will need to be paired again" → restart), customer display monitor (lists monitors, "Show test screen"), `install_id`, update state and **"Install update now"**, device health, **"Open Windows desktop"**. The **recovery** form of this page opens when settings were lost on a PC that is not fresh (W-21), with the banner "Settings were lost — enter the service PIN".
3. **Hub unreachable page** — "Can't reach the hub at <origin>", retry every 5 s, last error text, time down (counted by the page's own 1 s tick); "Hold 5 seconds for settings" → PIN.
4. **"The POS page keeps stopping" page** (W-14) — retry every 60 s; "Hold 5 seconds for settings".
5. **Install runbook** (moves to `docs/runbooks/05d-windows-pc.md`):
   - Windows 10 22H2 or 11 x64; WebView2 present (or the PC online once for the bootstrapper); the PC online for Windows and WebView2 updates, or the runtime refreshed by hand monthly (rule 4).
   - Create the local user `pos`; sign in as `pos` once (profile created); save the staff Wi-Fi profile for all users; fixed hub IP.
   - **Signed in as `pos`:** run the installer, complete first run (address, role, PIN), pair the PC on the hub; for a counter PC set the customer display monitor.
   - **Fallback device:** as `pos`, run Edge once with the W-14 command line, pair it on the hub as this PC's second device (name "<PC> fallback"); for a KDS PC bind the station so that either device can take it (03b).
   - As admin: Sysinternals Autologon for `pos` (LSA secret); on Windows 11 switch off "For improved security, only allow Windows Hello sign-in for Microsoft accounts"; set `pos`'s Winlogon `Shell` to the shell's exe; the W-9 policies; the watchdog task; sleep and screen-off disabled; Windows Update active hours outside the rush; second monitor at its native resolution.
   - **Migration from Chrome kiosk** (W-O16): with the hub up, Chrome shows nothing "Waiting to send"; revoke the Chrome device (or keep it as the fallback instead of Edge); install and pair the shell; for a KDS PC bind the station to the new device.
   - Test: reboot → hub page with no touch; an alert sound plays with no tap; §10 manual list.

## §9. Error catalogue additions

No hub code. Shell-local rejections: `NOT_ALLOWED_HERE` (W-16), `PIN_WRONG`, `PIN_LOCKED` (W-20). ⚠️ Changed by v0.5: `UPDATE_NOT_ALLOWED_NOW` removed (no install from pages).

## §10. Tests

⚠️ Changed by v0.5 (M-14, n-1, n-10): renumbered 1–34 with no gaps; every W-rule has a test.

### 10.1 Gate (Vitest)

1. `features/native/shell.ts`: absent `window.PosShell` → every call is a no-op and no UI changes.
2. `ready({ path })` is called once per page load on `/staff/`, `/kds/`, `/board/` and the display route.
3. With `PosShell` present the page takes its browser branches (no `PosNative` calls, `window.open` for the display) and shows the "This PC" card; `MIN_SHELL_API` above `info().shell_api` → the banner.
4. Hub `/app/windows/latest.json`: not found when nothing is shipped; `200` after `ship-desktop` with `url` built from the request's Host origin; `staged_to` present after `--stage`, gone after `--release`; guest network → `403 GUEST_NETWORK_FORBIDDEN`; no token required.
5. Hub `/app/windows/<file>`: a name not matching the pattern, or with `..`, → not found; `ship-desktop` refuses a badly named installer.
6. Pair page: `?hint=kds` sends `hardware_hint: 'kds'`; `?hint=cashier_kiosk` sends `cashier_kiosk`; an unknown hint sends none.

### 10.2 Native unit (`cargo test`, in `desktop.yml`)

7. Origin parsing: `192.168.1.10:3000` → `http://192.168.1.10:3000`; a path, a query, `https`, a missing port, port 80, user-info → refused.
8. Probe classification over canned `/health` bodies (ready, guest, not a hub, starting, `HOST_NOT_ALLOWED`); the one network test: a closed loopback port → no answer.
9. Path family: `/staff/…`, `/kds/…`, `/board/…` remembered; `/pair`, `/admin/…`, `/staffroom/` not.
10. Start decision (W-2): origin + family → straight URL, no probe; origin only → probe then pair; no settings + no `EBWebView` + no `pin.hash` → first run; no settings + `EBWebView` → recovery; invalid stored origin → recovery.
11. Navigation guard (W-5): hub origin allowed; local allowed only when expected (one-shot); hub-origin navigation to `http://tauri.localhost/setup.html` refused; `https://tauri.localhost`, `http://tauri.localhost:1234`, another host / port / scheme refused; new window `<origin>/staff/#/customer-display` → display window, any other new window → denied; a download → cancelled.
12. `guard(cmd, window_label, frame_origin, main_url, hub_origin)` over the §3.4 table, including the display window calling `info` → `NOT_ALLOWED_HERE`; one `tauri::test::mock_builder` test proves the three capability files are wired.
13. Update decision (W-15): cold start → may install; `--watchdog` start → no; second start in the same logon session → no; "Install update now" after a correct PIN → yes; `staged_to` without my `install_id` → no; version not above the running one or below `highest_version` → refused; manifest `url` off the stored origin → refused; `installing.flag` fresh → watchdog skips.
14. Settings durability (W-21): round trip; a truncated `settings.json` with a good `.bak` → the `.bak` values; both lost with `pin.hash` → recovery.
15. PIN (W-20): Argon2id round trip; fewer than 6 digits refused; 5 wrong → locked 60 s, then 120 s, …, capped 30 min; the lock survives a reload of settings.
16. `NavigationCompleted` classification: (success / failure, HTTP status, hub or local origin, main frame or not) → nothing / probe / reload once / unreachable page.
17. `ProcessFailed` kind → action (W-14); more than 3 render failures in 2 min → "keeps stopping".
18. Crash budget: 3 failed starts in 5 min → fallback; 2 → none; a new logon session → reset.
19. Kiosk user (W-20): current user ≠ `kiosk_user` → normal window, no Run key, no watchdog start; `POS_SHELL_NO_KIOSK` ignored in a release build.
20. Heartbeat staleness: age > 60 s → kill and restart; `paused.flag` or `fallback.flag` → leave alone.

### 10.3 Manual on the pilot PCs

⚠️ Changed by v0.2 (W-O6): run the list on **one Windows 11 and one Windows 10 22H2 PC**, at least one of them Home.

21. Cold start: the W-19 log's process start → first successful hub `NavigationCompleted` ≤ 2 s.
22. Reboot with the hub down on a PC used before (worker cached) → the page's offline boot ("N orders are safe"); on a fresh PC → the unreachable page; start the hub → the remembered page within 10 s.
23. Stop the hub under a loaded `/staff/` → the page stays and shows its own "Can't reach the hub"; no local page.
24. Kill the shell in Task Manager (as admin) → back within 1 min; a debug build that hangs its UI thread → restarted within 90 s; a renderer kill → the page reloads.
25. Escapes (W-8, W-9): Alt+F4, F5, Ctrl+P, Ctrl+wheel, right click, a download link, the mouse back button, Win key, Alt+Tab, Ctrl+Alt+Del (no Task Manager, Lock, Sign out or Change password), Ctrl+Shift+Esc, Win+L, Shift ×5, Win+Ctrl+Enter → nothing usable. Repeated after a Windows feature update.
26. The admin user opens the app → a normal closable window; no Run key added for the admin.
27. Display: opens on monitor 2 at start; the page's button focuses it; unplug / replug the display → back within 5 s; unplug the **primary** → the main window stays on the remaining screen, both back on replug; a touch on the display does not take focus from the cashier; a cash payment shows on it (05 golden flow).
28. An alert after a reboot rings with no tap.
29. Update: ship to one PC with `--stage` → only that PC installs, at its next cold start; `--release` → the rest at their next cold start; "Install update now" works behind the PIN; an install with the watchdog running → no dialog, new version running within 2 min; a tampered installer → refused and logged; an older signed installer relabelled as newer → refused.
30. Crash budget: replace the exe with a build that panics at start → Edge kiosk on the hub page within 6 min; sign in works; an order sends; the next logon tries the shell again.
31. Pull the power plug 3 times during service → never first run; the same hub page each time.
32. Change the hub address on the settings page → the process restarts; the old origin's `info()` is refused.
33. Migration from Chrome kiosk with a queued order → the order reaches the hub exactly once; the PC pairs as the shell.
34. One full service hour on the cash desk in the shell next to one in Chrome kiosk: no difference in any money figure.

## §11. Build order

⚠️ Changed by v0.5 (B-1, M-5, M-8, m-7, n-1): the PIN gate, load-failure handling, the display new-window handler and the log are in batch 1.

| Batch | Contents | Tests |
|---|---|---|
| 1 | Durable settings (W-21); start decision with the insecure-origin flag (W-2); probe (W-6, `X-Shell-Version`); navigation guard with the expected-local rule, the display new-window handler (opens the display window; placement in batch 3) and download cancel (W-5); kiosk window, autofill off, kiosk only for `kiosk_user` (W-8, W-20); `NavigationCompleted` and `ProcessFailed` handling (W-7, W-14 failures); first-run, unreachable, "keeps stopping" pages; PIN, settings page (address change → restart, "Open Windows desktop"), recovery (W-20); log (W-19); batch 1 code fixes from the review (n-5 headers, n-6 title "Arif POS", n-8 comment, n-9 timer); `desktop.yml` | 7–11, 14–17, 19 |
| 2 | `PosShell` bridge, the three capabilities and the guard function (W-16); `ready`, `info`, `health` (W-18); C-1 client reader and "This PC" card; H-1 pair hint | 1–3, 6, 12 |
| 3 | Display placement (W-10: monitor identity, `WM_DISPLAYCHANGE`, no-activate, open at start); sound flag verified (W-11) | 27, 28 |
| 4 | Updater (W-15) with the manifest checks, floor and canary; H-2 routes, `lan-public`, `ship-desktop`; `update.status` and the W-17 banner; watchdog task with heartbeat and flags; crash budget and the Edge fallback (W-14) | 4, 5, 13, 18, 20, 24, 29, 30 |
| 5 | Runbook `docs/runbooks/05d-windows-pc.md` (W-9 lock-down, auto-logon, fallback pairing, migration); the manual list | 21–23, 25, 26, 31–34 |

Batches 1–5 are the whole launch slice. Future scope, each its own later batch: the serial scale (W-13, C-3) and the PC-wired drawer (W-12, C-2).

## §12. Done, open questions, deferred

### 12.1 Definition of Done

Every §10 test green (gate + `cargo test` in CI) and the §10.3 manual list passed on one Windows 11 and one Windows 10 22H2 PC (one of them Home); the runbook written; rows F-1, H-1 – H-3, C-1, A-1 approved and applied; one full service day at Lake City run on the shell with the Edge fallback paired.

### 12.2 Open questions

None. ⚠️ Changed by v0.5: OQ-1 – OQ-6 closed in v0.2 – v0.4 (W-O6 – W-O12); the review's owner decisions OD-1 – OD-5 closed as W-O13 – W-O17.

### 12.3 Deferred until needed

A PC-wired cash drawer (W-12, C-2; W-O5); a serial scale "Read scale" on the weigh sheet (W-13, C-3; W-O8; CAS-type and Toledo 8217 protocols, model named by the owner when it comes); Windows toasts and `attention` (W-O18); printing from the PC; card-terminal SDKs (05c); mDNS hub discovery; macOS / Linux; Microsoft Store; a native command queue; log upload to the hub; remote (hub-side) settings for the PC; file inputs on hub pages need a kiosk review before they ship to a kiosk screen (m-6).
