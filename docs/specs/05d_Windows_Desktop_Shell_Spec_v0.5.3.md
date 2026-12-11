# 05d Windows Desktop Shell — Module Spec

| | |
|---|---|
| Module | 05d Windows Desktop Shell (Rust / Tauri 2 shell around the hub's pages on Windows PCs, plus a small launcher; small hub and client changes) |
| Version | **v0.5.3 DRAFT — for a targeted check of H2-M-1 – H2-M-5** (2026-12-11, second full hostile review `docs/reviews/05d_v0.5.2_hostile_review.md` fixed; owner rulings 23:16–23:17 PKT = W-O20 – W-O23). Earlier: v0.5.2, v0.5.1, v0.5, v0.4, v0.3, v0.2, v0.1 (DRAFT, files kept) |
| Inherits | Shared Standards from the foundation's §6 (the version current when 05d is approved); not redefined here |
| Depends on | Foundation: §1 stack rows, D56 and its "removed" table row (by section and row name; the version current when 05d is approved). **00 HPA** (`/health`, `/staff/` + `/kds/` + `/board/`, §8.2 pair page and SW-1 kiosk service worker, §8.4 close codes, §8.7 client request rules, M95); **02b** (QO-1 command queue, QO-2 kiosk offline boot); **05a** (pairing by request, `hardware_hint`, profiles); **05** (customer display channel; QA-9 one drawer / one open shift; `close-shift-for-others`); **03c** (bill routes by device; 05 R-57 drawer kick on the device's own route); **05b v1.0.1** (the pattern this spec mirrors) |
| Reopens | **D56** "Native desktop shell for the Windows cashier — removed". Reason (W-O17): kiosk lock-down, auto-start and supervision, alert sound after a reboot without a tap, the customer display placed on its monitor automatically. Self-update is deferred (W-O20); PC-wired devices are deferred (W-O5, W-O8) |
| Read by | 06 (the kiosk command queue stays IndexedDB, unchanged), the installation runbook |
| Stories | Owner request 2026-12-11 21:26 PKT ("desktop application for Windows … fast … Rust … pages fetched from the hub"); owner rulings W-O1 – W-O23 (§3.1) |
| Number | `05d` = after 05c (parked). Bump order: after the current 02b-TK / 05 integration merges |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 – v0.4 | 2026-12-11 | First draft; owner rulings W-O1 – W-O12 (drawer deferred, Windows 10 22H2 / 11 Home + Pro, second monitor, scale future scope, Evergreen WebView2, local service PIN, unsigned pilot installer, "Arif POS"). |
| v0.5 | 2026-12-11 | First hostile review (REWORK, 3 B / 14 M / 16 m / 10 n) fixed; owner W-O13 – W-O19. |
| v0.5.1 | 2026-12-11 | Targeted check (FIX THEN APPROVE) fixed: Edge `--app` fallback with a persistent profile, the launcher (W-24), WebErrorStatus, signed-version updates. |
| v0.5.2 | 2026-12-11 | Recheck R-1 – R-5 applied: per-pid launcher records, launcher not bundled, update-cache lifecycle. |
| **v0.5.3** | 2026-12-11 | **Second full hostile review `docs/reviews/05d_v0.5.2_hostile_review.md` (FIX THEN APPROVE: 0 B, 5 M, 15 m, 13 n) fixed; owner rulings 23:16–23:17 PKT = W-O20 – W-O23. Clean rewrite: only v0.5.3 changes carry markers (earlier markers live in the earlier version files).** **Owner:** W-O20 (OD-1) self-update deferred past the launch, PCs updated by the runbook; W-O21 (OD-2, owner's own answer) the desktop app is the client on **every** Windows PC wherever the POS runs, starting with Lake City, Chrome kiosk is not a planned client, Edge is only the fallback; W-O22 (OD-3) `productName` frozen with the identifier; W-O23 (OD-4) mid-shift fallback = a shift handover by the manager. **MAJORS:** H2-M-1 the fallback device gets the same profile, its own bill route to the same printer, a cash handover procedure, the stranded shell queue handled (W-14, §8.4, test 31); H2-M-2 intentional exits marked, a second budget for unexpected exits after success, "keeps stopping" > 5 min → fallback (W-14, W-24); H2-M-3 a batch 0 spike on real PCs for the per-user Winlogon shell, plan B (HKLM shell + launcher starts Explorer for other users) written now (W-9); H2-M-4 `productName` frozen, the launcher's install lookup named (W-23, W-24); H2-M-5 self-update deferred (W-15 → §12.3, H-2 dropped), one runtime capability, the Run-key mode dropped, health trimmed, PIN lock simplified, launcher moved to batch 2. **MINORS:** H2-m-1 `first_run_complete` atomic; H2-m-2 `guard()` takes state, display commands added; H2-m-3 `AcceleratorKeyPressed`, `open_settings()` from the page, runbook "unplug and restart"; H2-m-4 Edge found by its profile lock, `--disable-background-mode`; H2-m-5 heartbeat counter + monotonic clock; H2-m-6 new logon = logon LUID + boot time; H2-m-7 a release build with no `kiosk-user` → "not set up", `allow-first-run` in ProgramData with an ACL, deleted on completion; H2-m-8, H2-m-9 deferred with W-15; H2-m-10 separate log files; H2-m-11 tests completed and reordered; H2-m-12 pause ends after 30 min or "Back to POS"; H2-m-13 `pin_change`; H2-m-14 §3.3 and §5 aligned; H2-m-15 Run-key mode removed. **NITS:** H2-n-1 – H2-n-13, each marked. |

---

## §1. Header

### The five rules

1. **The shell is a window around the hub's pages.** It loads `http://<hub>/staff/`, `/kds/` or `/board/`, the same pages a browser opens. A UI change ships with `ship-client` and reaches every PC at its next page load; **only a native change needs a new installer**, and in the pilot a person runs it (W-O20).
2. **Rust where it creates real impact, nothing more.** The shell and the launcher are small Rust: start-up, lock-down, supervision, window placement. They do **not** re-implement any screen, business rule, money rule or command.
3. **Honest about speed.** WebView2 is the same Chromium engine as Edge, so the hub pages render as fast as in a browser. What the shell makes faster: cold start, no browser chrome, no popup to drag to the second screen, alert sounds after a reboot without a first tap. Target: **shell process start → first successful hub-page `NavigationCompleted` ≤ 2 s** on the pilot PC (from the W-19 log); no probe on the common start path (W-2).
4. **LAN only, for the shell's own traffic.** The shell and the launcher talk only to the hub. Windows Update and the Evergreen WebView2 runtime update themselves from Microsoft; the embedded bootstrapper needs the internet once on a PC that lacks the runtime (§8.5).
5. **The pilot never depends on the shell to sell food.** ⚠️ Changed by v0.5.3 (W-O21, H2-M-2): every Windows POS PC runs the shell; when the shell cannot keep a page up — 3 failed starts in 5 min, 4 unexpected exits in 15 min, "keeps stopping" for 5 min, or the exe missing — the **launcher** hands the PC to **Edge** on the same hub page with a persistent profile, paired at install as that PC's fallback device (W-14, W-24, §8.5). The hub pages still open in any browser; nothing in the hub depends on the shell.

### In scope

Windows **10 22H2 and 11, x64, Home and Pro**. `apps/desktop/` (Tauri 2 shell + the launcher bin), the start decision and hub probe, first run and pairing by request (05a), kiosk lock-down, the launcher (start-up, supervision, crash budgets, Edge fallback), the kiosk offline boot inside the shell, the unreachable and "keeps stopping" pages, the customer display on the second monitor, alert sound without a first tap, the `PosShell` bridge with its capability and guard, the service PIN and settings page, device health, the native logs, the CI build, the install / update / migration / fallback runbook.

### Out of scope / deferred (§12.3)

⚠️ Changed by v0.5.3 (W-O20): **self-update from the hub** (design kept in v0.5.2 W-15 / H-2). A PC-wired cash drawer (W-12, W-O5); a serial scale (W-13, W-O8); Windows 7 / 8 / 8.1, 32-bit, ARM (W-O6); toasts and `attention` (W-O18); a native command queue (06); printing from the PC (03c owns printing); card-terminal SDKs (05c); macOS / Linux; Microsoft Store; a code-signing certificate before selling (W-O11); mDNS hub discovery.

---

## §2. Existing architecture that must not change

- **Pages and sessions** (00): the session token lives in page memory only (00 §8.1); a reload signs the person out. The page keeps `pos-device` (`token`, `device_id`, `device_type`) in IndexedDB. Inside the shell WebView2 keeps it in the shell's own profile `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\EBWebView`. That profile's device keys and command queue (02b QO-1) are separate from any browser's on the same PC.
- **The kiosk service worker and offline boot** (00 §8.2 SW-1, 02b QO-2): a paired `cashier_kiosk` registers the `/staff/` worker when the hub origin is treated as secure; a page load with the hub down then boots from cache ("Can't reach the hub — N orders are safe on this device"). **The shell keeps this** by passing `--unsafely-treat-insecure-origin-as-secure=<origin>` and starting straight on the remembered page (W-2).
- **Kiosk alerts are page-owned** (01d §8.1): the shell adds no alert socket.
- **Printing and the printer-kicked drawer** (03c, 05 R-57): print jobs and drawer kicks go through the hub's print queue; a drawer kick goes **only** to the device's own bill route. Unchanged; the fallback device needs its own route (W-14, §8.5).
- **Cash shifts** (05 QA-9): one drawer, one open shift, named by its device. Unchanged; a fallback is a shift handover (W-O23).
- **Customer display channel** (05): `BroadcastChannel('pos-customer-display')`; the display is `<origin>/staff/#/customer-display`, opened by the page with `window.open('/staff/#/customer-display', 'pos-customer-display')`. The shell keeps both and only opens and places the window (W-10).
- **Close codes** (00 §8.4), **client request rules** (00 §8.7), **the IndexedDB command queue** (D56, 06): unchanged.

---

## §3. Domain rules

### 3.1 Owner rulings

| ID | Ruling | Source |
|---|---|---|
| W-O1 | Build a native Windows desktop app in Rust; the pages come from the hub. Native jobs wanted: kiosk lock + auto-start; hub discovery + offline page; local hardware; alerts + self-update. | 2026-12-11 21:26 PKT |
| W-O2 | Screens through the shell: cashier / cash desk, takeaway + phone orders, pickup TV board, KDS on a PC. | 2026-12-11 |
| W-O3 | In the 14 Feb 2027 launch. | 2026-12-11 |
| W-O4 | Start with a spec draft plus a minimal Tauri scaffold. | 2026-12-11 |
| W-O5 | A PC-wired cash drawer: later, not now. Drawers stay on the receipt printer. | 21:55 PKT |
| W-O6 | Modern Windows: 10 22H2 and 11, x64, Home and Pro. | 21:55 PKT |
| W-O7 | The customer display is a second monitor on the counter PC. | 21:57 PKT |
| W-O8 | Scale reading from the PC: future scope. | 21:58 PKT |
| W-O9 | WebView2 Evergreen + the embedded bootstrapper. | 22:00 PKT ("all rec") |
| W-O10 | Leaving the kiosk / changing the hub needs a local service PIN per PC. | same |
| W-O11 | Unsigned installer for the pilot; code signing before selling to other restaurants. | same |
| W-O12 | App name "Arif POS". | same |
| W-O13 | (v0.5, update window and canary) **superseded by W-O20** for the launch; kept for the deferred self-update. | 22:29 PKT |
| W-O14 | After repeated failures the PC opens **Edge** on the same hub page; Edge is paired at install as the PC's fallback device. | 22:29 PKT |
| W-O15 | Keep the kiosk offline boot inside the shell. | 22:29 PKT |
| W-O16 | The Tauri `identifier` is frozen forever; PCs move from a browser by the migration runbook (queue empty first). | 22:29 PKT |
| W-O17 | D56 reopened for lock-down, auto-start and supervision, sound after reboot, the placed customer display; devices deferred. | 22:29 PKT |
| W-O18 | No toasts, no `attention`. | 22:29 PKT |
| W-O19 | Windows 10 22H2 accepted although past end of support; WebView2 supported there until at least Oct 2028; pilot PCs move to 11 when replaced. | 22:29 PKT |
| W-O20 | ⚠️ Changed by v0.5.3 (OD-1): **self-update is deferred past the launch**; pilot PCs are updated by a person with the runbook. | 2026-12-11 23:16 PKT ("OD-1 okay") |
| W-O21 | ⚠️ Changed by v0.5.3 (OD-2): **the desktop app is the client on every Windows POS PC from the start**, wherever the POS runs; it starts at Lake City. Chrome kiosk is not a planned client; Edge is only the fallback (W-O14). | 2026-12-11 23:16 PKT |
| W-O22 | ⚠️ Changed by v0.5.3 (OD-3): `productName` "Arif POS" is **frozen** like the identifier; the visible brand lives in the hub pages and the window title. | 2026-12-11 23:17 PKT ("theak ha") |
| W-O23 | ⚠️ Changed by v0.5.3 (OD-4): when a counter falls back to Edge mid-shift, the manager hands the cash shift over from their phone (close the shell device's shift with a count, the cashier opens one on the fallback device); no code change. | 2026-12-11 23:17 PKT |

### 3.2 Decisions

| ID | Decision | Prevents |
|---|---|---|
| W-1 | **Tauri 2 + Rust, WebView2** (Evergreen, W-O9; the installer embeds the ~2 MB bootstrapper). No Electron, no native UI toolkit. ⚠️ Changed by v0.5.3 (H2-n-4): `rust-version = "1.92"`, edition 2024, as tauri 2.13 / wry 0.58 require. | Two UIs; a heavy runtime |
| W-2 | **Start decision**, made natively **before the window and its WebView2 environment exist**, with no probe on the common path. (1) **Stored origin + remembered family** → navigate straight to `<origin><family path>`; hub down → the page's worker runs the offline boot; no worker → W-7. (2) **Stored origin, no family** → `probe_hub` (W-6, 3 s, off the UI thread, splash showing) → OK: `<origin>/pair?hint=<hint>`; failed: the unreachable page. (3) **No usable settings** → **first run only if the PC is fresh** = no `pin.hash` and no IndexedDB of any `http_*` origin under `EBWebView\Default\IndexedDB`, **or** `C:\ProgramData\arif-pos\allow-first-run` exists (W-21); otherwise the PIN-gated recovery page. The environment gets `BROWSER_ARGS` (W-11) plus `--unsafely-treat-insecure-origin-as-secure=<origin>` when an origin is stored. ⚠️ Changed by v0.5.3 (H2-n-12): a remembered start URL answered with **404** (the hub no longer serves that page) is treated like a missing family → case (2). Users other than the kiosk user never reach this (W-20). | A white screen at boot; a lost offline boot; first run by accident; a dead end after an interrupted first run |
| W-3 | **Start path from the PC's role.** First run asks "What is this PC for?": **Counter** (→ `cashier_kiosk`), **Kitchen screen** (→ `kds`), **Pickup board** (→ `cashier_kiosk`, approver picks the `board` profile). The shell opens `/pair?hint=<hint>`; after pairing the hub sends the device to `/staff/`, `/kds/` or `/board/`. The family is recorded **only by the `main` window's navigation handler**; `ready` never writes it. ⚠️ Changed by v0.5.3 (H2-n-10): when the page goes to plain `/pair` (re-pair after a revoke), the shell's navigation handler rewrites it to `/pair?hint=<hint>` so the role default survives. | A KDS PC opening the cashier page after a reboot |
| W-4 | **No token in native.** The shell never reads, copies or stores the device token or the page's IndexedDB (test 36). | A second copy of a secret |
| W-5 | **Navigation guard.** The main window may load the stored hub origin (scheme, host, port exact), and a **local** page only when the shell itself started that navigation (a one-shot "expected local URL" set by `go()`); any other navigation into the local origin is refused and logged. Local = `http://tauri.localhost` with no port (Windows); `tauri://localhost` only in non-Windows developer builds. `window.open` is denied (Tauri's default) except a new-window handler that turns exactly `<origin>/staff/#/customer-display` into the display window (W-10). Every download is cancelled and logged. A local page loaded after boot calls `boot` and re-runs W-2. | A kiosk escaping to the web; a hub script reaching local pages |
| W-6 | **Hub probe** (`probe_hub`, as 05b M-16): `GET <origin>/health`, `X-Shell-Version: <version>`; OK = `200` with `status: 'ready'`, `provisioned: true`, `hub_version`. Guest answer (`status` only) → "Connect to the staff network"; `200` without `hub_version` → "Not a POS hub"; `HOST_NOT_ALLOWED` → "Use the address shown on the hub's setup page (with the port)"; not ready → "The hub is starting…" and retry; no answer → "No hub at this address". The port is required. | A first run that cannot finish |
| W-7 | **Load failure.** WebView2 `NavigationCompleted` on the main frame, by `WebErrorStatus`: `OperationCanceled` → nothing; connection / host-not-found / timeout / disconnected, or `HttpStatusCode >= 500` on the hub origin → `probe_hub` → failed: the unreachable page (retry every 5 s, back to the remembered page on success); OK: reload **once per main-frame navigation**, a failed reload → the unreachable page. ⚠️ Changed by v0.5.3 (H2-n-12): `404` on the start URL → W-2 case (2); any other `4xx` → logged and left alone. Subresource failures are ignored. A hub that stops **under a loaded page** causes no navigation: the page keeps its session and shows its own "Can't reach the hub". | Edge's error page on a kiosk; a back button reloading the page and signing the cashier out |
| W-8 | **Kiosk window.** One borderless full-screen window on the primary monitor, re-placed on every display change (W-10). Blocked inside the shell: close, Alt+F4, browser accelerator keys (F5, Ctrl+R, Ctrl+P, Ctrl+F, Ctrl+W, Ctrl+Shift+I), pinch / Ctrl+wheel zoom, swipe navigation, the context menu, DevTools, the status bar, general autofill and password autosave, downloads. Text selection is left to the page. ⚠️ Changed by v0.5.3 (H2-n-7): with W-9 there is no Explorer, so the Win key does nothing and Alt+Tab only switches between the shell's own windows; Ctrl+Alt+Del is handled by W-9's policies. | Staff closing the POS or opening the browser |
| W-9 | **OS lock-down by the runbook, per PC.** ⚠️ Changed by v0.5.3 (H2-M-3, H2-m-15, H2-n-11). A local user `pos` with auto-logon (Sysinternals Autologon, LSA secret). **Plan A (pending the batch 0 spike):** the **launcher** is `pos`'s shell through the per-user `HKCU\Software\Microsoft\Windows NT\CurrentVersion\Winlogon\Shell` value. This per-user value is **not documented by Microsoft** (only `HKLM` and Shell Launcher are, and Shell Launcher is not on Home / Pro); batch 0 tests it on one Windows 10 22H2 Home and one Windows 11 Pro PC and records the result in §8.5. **Plan B (if the spike fails):** `HKLM\…\Winlogon\Shell` = the launcher for every user; the launcher reads `kiosk-user` and, for any other user, starts `explorer.exe` and exits. Documented, works on every edition; cost: a broken or missing launcher also takes the admin's desktop (recover through Safe Mode or Shift+F10 in WinRE; the runbook says so). Either plan: per-user policies `Policies\System` `DisableTaskMgr=1`, `DisableLockWorkstation=1`, `DisableChangePassword=1`; `Policies\Explorer` `NoLogoff=1`; Sticky / Filter / Toggle Keys hotkeys and the Narrator shortcut off; machine policy `HideFastUserSwitching=1`. The Ctrl+Alt+Del power button stays (a shutdown comes back by auto-logon); `NoClose=1` is optional per owner. **There is no Run-key start mode**: a PC that cannot take W-9 is not a POS PC. | A "locked" kiosk that Ctrl+Shift+Esc or Switch user opens; a whole design resting on an untested registry value |
| W-10 | **Customer display on the second monitor.** URL `<origin>/staff/#/customer-display`. Setting `customer_display`: `off` or a monitor identity (`\\.\DISPLAYn` + the monitor's friendly name); with no match and exactly two monitors, the non-primary one. The shell opens the display window at start and whenever it closes; the page's own `window.open` of that URL goes through W-5's handler, which ⚠️ Changed by v0.5.3 (H2-n-8) **shows it in front without activating it** (`SetWindowPos(…, SWP_NOACTIVATE)`). Borderless full-screen on that monitor, the **same** browser-argument constant and environment as the main window (so the `BroadcastChannel` reaches it), `WS_EX_NOACTIVATE`. On every `WM_DISPLAYCHANGE` both windows are re-placed and the display reopened if its monitor is back. ⚠️ Changed by v0.5.3 (H2-M-5): **the display window has no bridge at all** (no capability). | Dragging a popup every morning; the till jumping to the customer's screen |
| W-11 | **Sound.** `BROWSER_ARGS` = ⚠️ Changed by v0.5.3 (H2-n-3): **wry 0.58's** default `--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection` (re-checked on every wry upgrade) plus `--autoplay-policy=no-user-gesture-required`. | A kiosk silent until someone touches it |
| W-12 | **DEFERRED** (W-O5): a PC-wired drawer. | — |
| W-13 | **FUTURE SCOPE** (W-O8): a serial scale. | — |
| W-14 | **Failures, budgets and the Edge fallback.** ⚠️ Changed by v0.5.3 (H2-M-1, H2-M-2, H2-m-4, H2-m-5, H2-m-15, W-O23). **In the shell:** `ProcessFailed`: `RenderProcessExited` → reload the remembered path; `RenderProcessUnresponsive` → reload after 10 s; `BrowserProcessExited` → exit with a failure code; more than 3 render failures in 2 min → the local "The POS page keeps stopping" page (retry every 60 s), and `start.json.keeps_stopping_since` is set (cleared on a good page). **`start.json`** is written as the first statement of `main` (`{ pid, ok: false }`), then `ok: true` at the first successful hub-page `NavigationCompleted`, `hub_unreachable: true` when a probe says the hub is not answering, and `exiting: "restart"` before any exit the shell makes on purpose (`app.restart()` after first run or an origin change). **Heartbeat:** the shell increments a counter in `heartbeat` every 10 s; the launcher measures how long it has been unchanged **with its own monotonic clock**, so a Windows clock change never kills a healthy shell. **In the launcher (W-24)**, for the starts **it** made (`launcher.json`: pid, time), outside a pause (W-20): (a) **failed start** = `CreateProcess` failed, or the pid ended and `start.json` has neither that pid with `ok` / `hub_unreachable` nor `exiting`; (b) **unexpected exit** = the pid ended with `ok: true` and no `exiting`, or the launcher killed it for a heartbeat unchanged for 60 s (the `start.json` pid, after checking its image path). **Fallback** when: 3 failed starts in 5 min, **or** 4 unexpected exits in 15 min, **or** `keeps_stopping_since` older than 5 min (the launcher kills the shell first), **or** the shell exe is missing. The unreachable page never triggers it (Edge cannot reach a down hub either). **Fallback** = write `fallback.flag`, start `msedge.exe --app=<origin><start path> --start-fullscreen --user-data-dir=%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\EdgeFallback --no-first-run --disable-background-mode --unsafely-treat-insecure-origin-as-secure=<origin> --autoplay-policy=no-user-gesture-required` (not `--kiosk`, which is always InPrivate), and keep exactly one such Edge running: **"Edge running" = the profile's `lockfile` in `EdgeFallback\` cannot be opened exclusively** (documented Win32 only); with `--disable-background-mode` Edge exits, and frees the lock, when its last window closes, and the launcher starts it again. Edge's path: `HKLM\SOFTWARE\Microsoft\Windows\CurrentVersion\App Paths\msedge.exe`, else `%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe`. A new logon (W-24) clears the budgets and `fallback.flag` and tries the shell again. **The money side** (W-O23, §8.5): the fallback device is paired with the **same profile** and its **own bill route to the same printer**; mid-shift the manager hands the cash shift over from their phone; orders queued in the shell stay in `EBWebView` (never deleted), are invisible to Edge, and show as "Waiting to send" at the next shell start, where the manager checks for orders typed twice before "Send again". No `expect` / `unwrap` on stored data. | A counter dead for a whole service; a crash loop after a good start; a hub outage trapping a PC on Edge; cash sold into the wrong drawer |
| W-15 | ⚠️ Changed by v0.5.3 (W-O20, H2-M-5): **Self-update is DEFERRED** (§12.3; design kept in v0.5.2 W-15 / H-2, with H2-m-8 and H2-m-9 to be applied when it returns). **Pilot updates by the runbook** (§8.5): on the settings page, "Open Windows desktop" (W-20, which pauses the launcher), run the new installer (it closes the running shell itself through Restart Manager and relaunches the new one), then "Back to POS". The W-17 banner says "Ask the owner to update this PC". | An unattended update path as the riskiest code in the launch |
| W-16 | **`PosShell` bridge, capability and guard.** ⚠️ Changed by v0.5.3 (H2-M-5, H2-m-2, H2-m-3, H2-n-9). The shell injects `window.PosShell` (a thin wrapper over Tauri IPC) into hub-origin and local pages; `apps/client` reads it as `window.PosShell` and imports nothing from Tauri. **Boundary = the Tauri ACL** by origin and window label: with the hub's CSP (`default-src 'self'`) Tauri's `fetch` IPC is blocked and it falls back to `postMessage`, so the origin the ACL sees is **the main-frame document URL** (wry `Source`); frames are covered by the same CSP. One CSP console line per page load is expected. **One capability file and one runtime capability:** `local-pages` (file; window `main`, local origin, the local commands) and `hub-pages` (built in code at start from the stored origin, `add_capability`; window `main`, `remote.urls = ["<origin>/*"]`, the `PosShell` permissions only, no `core:default`). The display window gets none. **Every** command is listed in `build.rs`'s `AppManifest::commands`. Decision function: `guard(cmd, window_label, origin, hub_origin, state) → allow \| NOT_ALLOWED_HERE` with `state = { first_run, pin_ok_until, now }` (§3.4). An origin change writes settings and restarts the process (a runtime capability cannot be removed). `PosShell` and 05b's `PosNative` never coexist (C-1). Residual risk as 05b O-14: an injected hub-page script can call `ready`, `info`, `health` and `open_settings`, which expose no secret and no way out. | Any site calling native code; the display window calling anything; an old hub keeping the bridge |
| W-17 | **Compatibility.** `PosShell.info()` → `{ shell_api: 1, version, webview2_version }`. The page declares `MIN_SHELL_API`; below it, a banner ⚠️ Changed by v0.5.3 (W-O20, H2-n-6): "Ask the owner to update this PC". | A new page calling a method an old shell lacks |
| W-18 | **Device health** ⚠️ Changed by v0.5.3 (H2-M-5): `PosShell.health()` → hub origin, last successful hub page, shell and WebView2 versions, `install_id`, failed starts and unexpected exits in the current budgets, fallback used this logon, display monitor found, offline boot ready (from `ready`). A "This PC" card on the Me screen when `PosShell` is present. Lock-down, task and start-mode checks are runbook checks (test 26). | A broken setup nobody notices until the rush |
| W-19 | **Native logs.** ⚠️ Changed by v0.5.3 (H2-m-10): `logs\shell.jsonl` and `logs\launcher.jsonl` under `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\`, one writer each, each rotated at 5 MB (2 files), the same format. Events: process start, start path, probe results, navigations / new windows refused, downloads cancelled, `NavigationCompleted` failures, WebView2 failures, budget steps, fallback, PIN failures, settings recovery, pause / resume. Nothing that must be kept goes to `eprintln!`. Uploaded nowhere. | No evidence after a bad day |
| W-20 | **Kiosk user, PIN and the settings page.** ⚠️ Changed by v0.5.3 (H2-m-3, H2-m-7, H2-m-12, H2-m-13, H2-M-5). **Kiosk user** = the Windows user named in `C:\ProgramData\arif-pos\kiosk-user` (admin-written; the folder's ACL is admin write, `pos` read + execute, set explicitly by the runbook because `Users` may create files in a new ProgramData folder by default). Kiosked only for that user. Any other user → a normal window: "This app runs as the POS user (<name>). Sign in as that user." **A release build with no `kiosk-user` file** → "This PC is not set up — ask the owner", no first run. Debug builds without the file → a normal window, first run allowed; `POS_SHELL_NO_KIOSK` works in debug builds only. **PIN:** at least 6 digits, set in first run; Argon2id (m = 19 MiB, t = 2, p = 1) in `pin.hash`, `settings.json` and `.bak`; **5 wrong tries → locked 5 min**, count and lock time persisted. "Change PIN" on the settings page (`pin_change({ old, new })`). `settings.json` is writable by `pos`, so the PIN stops people who have not escaped the kiosk, nothing more. **Reaching the settings page** (always behind the PIN): Ctrl+Shift+F12 held 5 s, detected through `ICoreWebView2Controller::add_AcceleratorKeyPressed` (key down + repeats for ≥ 5 s); the "PC settings" item the page shows when `PosShell` is present (Me screen and the offline-boot page, through `PosShell.open_settings()`); the "Hold 5 seconds" control on the unreachable / recovery / "keeps stopping" pages. A KDS or board PC with no keyboard: a USB keyboard from the runbook kit, or unplug the LAN **and restart the PC**. **"Open Windows desktop"**: writes `paused.flag` (`written_at`), starts `explorer.exe` in this session, minimises the kiosk window and shows a small always-on-top **"Back to POS"** window; the pause ends on "Back to POS", on the settings page, **30 min after it was written**, or at the next logon; while paused the launcher starts, counts and kills nothing. | Staff changing the hub; the owner's account kiosked; a misinstalled PC running unlocked; a forgotten pause |
| W-21 | **Durable settings.** `save` = (1) write `settings.json.tmp` and `sync_all`; (2) copy the current `settings.json` to `.bak` and `sync_all`; (3) `MoveFileExW(tmp → settings.json, MOVEFILE_REPLACE_EXISTING \| MOVEFILE_WRITE_THROUGH)`. `load` = `settings.json`, else `.bak`, re-validating `hub_origin` with `parse_origin`; unreadable, or an invalid origin, on a PC that is not fresh → **recovery**. **Total loss** (no settings, no `.bak`, no `pin.hash`, but IndexedDB present) → "Ask the owner to unlock first run"; ⚠️ Changed by v0.5.3 (H2-m-7): the admin places `C:\ProgramData\arif-pos\allow-first-run` (same ACL as `kiosk-user`), which allows first run and is deleted **when first run completes**. `EBWebView` and `EdgeFallback` are never deleted for this. | A power cut putting a counter into first run; a recovery that deletes the queue |
| W-22 | **Local commands** (`local-pages`): `get_hub()`, `probe_hub({ address })`, `retry_hub()`, `boot()`, ⚠️ Changed by v0.5.3 (H2-m-1, H2-m-2, H2-m-13): `first_run_complete({ origin, role, pin })` (writes `pin.hash` first, then settings, then restarts — one command, so no state with an origin and no PIN can exist), `pin_check({ pin })`, `pin_change({ old, new })`, `settings_get()`, `settings_set({ … })`, `display_list()`, `display_test({ monitor })`, `open_desktop()`, `resume_kiosk()`. `set_hub` and `pin_set` are removed. | A first run cut between two writes |
| W-23 | ⚠️ Changed by v0.5.3 (H2-M-4, W-O22): **The Tauri `identifier` `pk.arifchatkhara.pos.desktop` and the `productName` "Arif POS" are both frozen.** The NSIS install folder (`%LOCALAPPDATA%\Arif POS`), the uninstall key (`HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Arif POS`) and the manufacturer key are named after `productName`; the WebView2 data follows the `identifier`. A future brand change shows in the hub pages and the window title only. | A rename installing a second app and the launcher starting the old one |
| W-24 | **The launcher.** ⚠️ Changed by v0.5.3 (H2-M-2, H2-M-3, H2-m-6, H2-m-15, H2-n-5). `arif-pos-launcher.exe`, declared in `Cargo.toml` as `[[bin]] name = "arif-pos-launcher"`, `path = "src/bin/launcher.rs"`, `required-features = ["launcher"]` (so `tauri build` does not bundle it; `default-run = "pos-desktop"`); it links only the shared pure decision module and `windows`, **not `tauri`**. CI builds it as its own artifact; the runbook's admin step copies it to `C:\ProgramData\arif-pos\` (never from the app folder); a launcher change is a runbook step. It is started by W-9 (plan A or B) and by a 1-minute Task Scheduler task if it is not running; it is single-instance (named mutex) and never exits while the session lives (plan B: it exits after starting Explorer for a non-kiosk user). **New logon** = the launcher's token `TokenStatistics.AuthenticationId` **or** the boot time (now − `GetTickCount64`, to the minute) differs from the pair stored in `launcher.json` → clear both budgets and `fallback.flag`, store the pair. **The shell exe** = `InstallLocation` from `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall\Arif POS` + `\pos-desktop.exe`. **"Shell running"** = the shell's single-instance mutex `pk.arifchatkhara.pos.desktop-sim` is held in this session (`OpenMutexW`), or a live process has the shell's image path; the launcher never starts a shell while one runs, whoever started it. **Loop every 10 s:** `paused.flag` fresh → nothing; fallback → keep one Edge (W-14); shell running → check the heartbeat and `keeps_stopping_since` (W-14); shell not running → record the ended pid's outcome (W-14), then start the shell unless a budget or a missing exe sends the PC to fallback. | A budget inside the exe it replaces; an undocumented logon signal; duplicates after an install; a launcher dragging Tauri |

### 3.3 First run and lifecycle

⚠️ Changed by v0.5.3 (H2-m-14, H2-M-2, W-O20).

```
 Windows logon (pos, auto) ─► W-9 starts the launcher (plan A: HKCU shell │ plan B: HKLM shell)
     │ new logon (logon LUID or boot time changed) → clear budgets + fallback
     ▼
 launcher starts the shell (records pid) ─► shell: start.json {pid, ok:false}, then W-2:
     │  origin + family ─► <origin><family path>   (hub down → worker offline boot; no worker → W-7)
     │  origin, no family ─► probe ─► OK: /pair?hint=<hint> │ failed: unreachable page
     │  no usable settings + fresh PC (no pin.hash, no http_* IndexedDB) or allow-first-run ─► first run
     │      address → probe → role → PIN → first_run_complete → restart (exiting: "restart")
     │  no usable settings, not fresh ─► recovery (PIN) │ nothing left ─► "Ask the owner to unlock first run"
     ▼
 main-frame NavigationCompleted: OperationCanceled ─► nothing │ connection / timeout / hub 5xx ─► probe
     probe failed ─► unreachable page (retry 5 s) │ probe OK ─► reload once, then unreachable │ start URL 404 ─► pair
 launcher fallback when: 3 failed starts / 5 min │ 4 unexpected exits / 15 min │ keeps stopping > 5 min │ exe missing
     ─► Edge --app, persistent EdgeFallback profile, kept running (lockfile) until the next logon
 update (pilot): settings ─► Open Windows desktop (launcher paused) ─► run installer ─► Back to POS
```

### 3.4 Guard table (W-16)

⚠️ Changed by v0.5.3 (H2-m-2, H2-m-3, H2-M-5).

| Command | Capability (window) | Allowed when |
|---|---|---|
| `get_hub`, `probe_hub`, `retry_hub`, `boot`, `pin_check` | `local-pages` (`main`) | local origin |
| `first_run_complete` | `local-pages` (`main`) | local origin, `state.first_run` |
| `pin_change`, `settings_get`, `settings_set`, `display_list`, `display_test`, `open_desktop`, `resume_kiosk` | `local-pages` (`main`) | local origin, `now < state.pin_ok_until` (5 min after a correct `pin_check`) |
| `ready`, `info`, `health`, `open_settings` | `hub-pages` (`main`) | hub origin |
| anything else, or any call from the `display` window | — | `NOT_ALLOWED_HERE`, logged |

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| 00 | `/health`, `/staff/`, `/kds/`, `/board/`, `/pair`, SW-1, §8.4, §8.7 | W-2, W-3, W-6, W-7 |
| 02b | QO-1 queue, QO-2 offline boot | §2, W-2, W-14 |
| 05a | pairing by request, `hardware_hint`, profiles | W-3, §8.5 |
| 05 | `DISPLAY_ROUTE`, `DISPLAY_CHANNEL`, the page's `window.open`; QA-9 shifts; `close-shift-for-others` | W-10, W-14, W-O23 |
| 03c | bill routes by device, drawer kick on the device route | W-14, §8.5 |

### 4.2 Exposes — `PosShell` (TS interface in `apps/client/src/features/native/shell.ts`, read as `window.PosShell`)

| Method | Returns | Notes |
|---|---|---|
| `info()` | `{ shell_api, version, webview2_version }` | W-17 |
| `ready({ path, offline_ready })` | — | W-18 health only; never the family |
| `health()` | the W-18 fields | W-18 |
| `open_settings()` | — | ⚠️ Changed by v0.5.3 (H2-m-3): the shell navigates to its PIN page through `go()` |

`shell_api` = **1**. ⚠️ Changed by v0.5.3 (W-O20): `update.status` removed. Local commands: W-22.

### 4.3 Changes to other specs (R26) — *proposed with v0.5.3, applied only after owner approval*

| Row | Target | Change |
|---|---|---|
| F-1 | Foundation (current when 05d is approved): §1 "Client — Windows cashier", "Client — pickup board", "Client — KDS" rows; the D56 row of the "removed" table; the §12 YAGNI line; `CLAUDE.md` stack row; a README R-row | ⚠️ Changed by v0.5.3 (W-O21): "Chrome or Edge kiosk mode" → "**05d desktop shell** (Tauri 2 / WebView2) on every Windows POS PC, loading the hub-served pages; when the shell cannot keep a page up, its launcher hands the PC to Edge with a persistent profile (05d W-14, W-24)". D56: "removed" → "**reopened by 05d** (owner 2026-12-11): kiosk lock-down, auto-start and supervision, alert sound after reboot, the customer display placed automatically; self-update and PC-wired devices deferred". KDS row: "the 05d shell on a Windows PC, or a browser elsewhere". By section and row name. |
| H-1 | 00 §8.2 pair page | `?hint=cashier_kiosk` and `?hint=kds` honoured as `hardware_hint` (a default for the form only). |
| H-2 | ⚠️ Changed by v0.5.3 (W-O20): **dropped** (the update routes return with self-update). | — |
| H-3 | 00 §8.2 SW-1, 02b QO-2 | Note: the 05d shell passes the same insecure-origin flag, so the worker and the offline boot behave as in a kiosk browser. |
| C-1 | client (`features/native/shell.ts`, staff, `/kds/`, `/board/` entries, Me screen, offline-boot page) | ⚠️ Changed by v0.5.3 (H2-M-5, H2-m-3, H2-n-1): read `window.PosShell`; call `ready({ path, offline_ready })` on every page load **except the display route** (in `main.tsx` before its early return, skipped for the display); `PosShell` and `PosNative` are exclusive — with `PosShell` the page follows its browser branches everywhere and only adds the "This PC" card (W-18), the "Ask the owner to update this PC" banner (W-17), and a "PC settings" item (Me screen, offline-boot page) calling `open_settings()`. Every `PosShell` call is optional and its rejection is ignored. No change without the shell. |
| C-2 | 03c / 05 drawer path | Deferred with W-12. |
| C-3 | 02b weigh sheet | Future scope with W-13. |
| A-1 | 05a §8 device types | Note: a Windows PC in the shell is a `cashier_kiosk` or `kds`; its Edge fallback is a second device of the same type with the same profile (§8.5). No new device type. |

---

## §5. Data model and files

**No hub migration.** ⚠️ Changed by v0.5.3 (H2-m-14, W-O20, H2-m-7, H2-m-10).

| Where | What |
|---|---|
| `%LOCALAPPDATA%\pk.arifchatkhara.pos.desktop\settings.json` (+ `.bak`, `.tmp` during a save; W-21) | `hub_origin`, `role`, `last_path_family`, `customer_display`, `install_id`, `service_pin_hash`, `pin_fail_count`, `pin_locked_until` |
| `…\pin.hash` | the PIN hash (W-20) |
| `…\start.json` | `pid`, `ok`, `hub_unreachable`, `exiting`, `keeps_stopping_since` (W-14) |
| `…\heartbeat` | a counter, incremented every 10 s (W-14) |
| `…\launcher.json` | starts made (pid, time), failed-start and unexpected-exit times, the stored logon LUID + boot time, the Edge pid started (log only) (W-24) |
| `…\paused.flag` (`written_at`), `…\fallback.flag` | W-20, W-14 |
| `…\logs\shell.jsonl`, `…\logs\launcher.jsonl` | W-19 |
| `…\EBWebView\` | WebView2 profile: the device token, the command queue, the worker cache |
| `…\EdgeFallback\` | the Edge fallback profile and its `lockfile` (W-14) |
| `%LOCALAPPDATA%\Arif POS\pos-desktop.exe` | the shell (NSIS per-user install, W-23) |
| `C:\ProgramData\arif-pos\` (ACL: admin write, `pos` read + execute) | `arif-pos-launcher.exe`, `kiosk-user`, `allow-first-run` (W-20, W-21, W-24) |
| `HKCU\…\Uninstall\Arif POS` `InstallLocation` | read by the launcher (W-24) |
| `HKCU\…\Winlogon\Shell` (plan A) or `HKLM\…\Winlogon\Shell` (plan B) | the launcher (W-9) |
| `HKLM\…\App Paths\msedge.exe` | Edge's path (W-14) |
| Task Scheduler | "Arif POS launcher" (every 1 min, `pos`), "Arif POS nightly restart" (after closing; optional now that updates are manual) |

## §6. Endpoints

No new hub endpoint. Changed: the pair page hint (H-1).

## §7. Cross-cutting

- **Accepted risks:** (1) the offline boot rests on `--unsafely-treat-insecure-origin-as-secure`, which Microsoft says production apps should not rely on; a runtime update may drop it; Chrome kiosk carries the same risk; W-18 shows "offline boot ready". (2) ⚠️ Changed by v0.5.3 (H2-M-3): W-9 plan A rests on an undocumented per-user registry value until the batch 0 spike proves it on our PCs; plan B is documented. (3) As 05b O-14, a script injected into a hub page can call `ready`, `info`, `health`, `open_settings`.
- **Security:** cleartext HTTP on the LAN as every client today; the bridge is granted to the stored origin only and holds no secret (W-16); navigation guard (W-5); the display window has no bridge.
- **Installer:** NSIS per-user, run **while signed in as `pos`** (§8.5); unsigned in the pilot (W-O11), so SmartScreen shows "Unknown publisher" on a manual install.
- **Dependencies (pinned):** `tauri` 2, `tauri-build`, `tauri-plugin-single-instance`, `serde`, `serde_json`, `ureq`, `url`, `argon2`, `ulid`; Windows only: `webview2-com` 0.39, `windows-core` 0.62, `windows` 0.62 (HWND styles, `WM_DISPLAYCHANGE`, monitor names, `MoveFileExW`, registry, tokens, mutexes, processes). ⚠️ Changed by v0.5.3 (W-O20): no `tauri-plugin-updater`, no `tauri-plugin-autostart`, no `tauri-plugin-notification`. Anything else → ask first.
- **Performance budget (manual, pilot PC):** rule 3's ≤ 2 s cold start; shell RAM (Rust process, excluding WebView2) ≤ 30 MB; launcher ≤ 5 MB RAM; installer ≤ 15 MB.
- **CI:** `.github/workflows/desktop.yml` on changes under `apps/desktop/**`, on `windows-latest`: `cargo fmt --check`, `cargo clippy -D warnings`, `cargo test` (both binaries), `tauri build` → the unsigned NSIS installer artifact, `cargo build --release --bin arif-pos-launcher --features launcher` → the launcher artifact, and a check that fails if the installer contains `arif-pos-launcher.exe`.

## §8. Client contract (local pages, bundled in the shell)

1. **First-run page** — only on a fresh PC or with `allow-first-run` (W-2): hub address `host:port` → `probe_hub` → the W-6 messages; "What is this PC for?"; the service PIN twice (6+ digits); `first_run_complete`; the shell restarts onto `/pair?hint=<hint>`.
2. **Settings page** — behind the PIN: hub address (change → "This PC will need to be paired again" → restart), customer display monitor (`display_list`, "Show test screen" `display_test`), `install_id`, device health, "Change PIN", **"Open Windows desktop"**. Its **recovery** form opens when settings were lost on a PC that is not fresh; with no PIN hash left it says "Ask the owner to unlock first run".
3. **Hub unreachable page** — retry every 5 s, last error, time down (the page's own 1 s tick); "Hold 5 seconds for settings".
4. **"The POS page keeps stopping" page** — retry every 60 s; "Hold 5 seconds for settings".
5. **Other-user and not-set-up pages** (W-20); the **"Back to POS"** window (W-20).

### 8.5 Runbook (moves to `docs/runbooks/05d-windows-pc.md`)

⚠️ Changed by v0.5.3 (H2-M-1, H2-M-3, H2-m-3, H2-m-7, W-O20, W-O23).

- **Before anything (batch 0 spike, once):** on one Windows 10 22H2 Home and one Windows 11 Pro PC, set `pos`'s `HKCU` Winlogon `Shell` to the stub launcher (logs and stays alive), reboot with auto-logon, and record: the stub starts and Explorer does not; the `IniFileMapping\system.ini\boot\Shell` value; whether Winlogon restarts the stub when it is killed; the admin user still gets Explorer. **Result: _(to be recorded)_ → plan A or plan B for W-9.**
- **PC:** Windows 10 22H2 or 11 x64; WebView2 present (or online once for the bootstrapper); online for Windows and WebView2 updates, or the runtime refreshed by hand monthly; fixed hub IP; the staff Wi-Fi profile saved for all users; sleep and screen-off disabled; Windows Update active hours outside the rush; the second monitor at its native resolution.
- **User:** create local `pos`; sign in as `pos` once; **as `pos`** run the installer and complete first run (address, role, PIN); pair the PC on the hub; for a counter set the customer display monitor.
- **Fallback device:** as `pos`, run Edge once with the W-14 command line, pair it as "<PC> fallback" **with the same profile** as the shell device (screens, access, people, point); give it **its own device bill route to the same printer** (03c), so receipts and the drawer kick work; a KDS fallback gets the same station; close Edge, start it again with the same line, check it is still paired. Note whether Edge shows an unsupported-flag bar or a "Restore pages?" bubble and dismiss them for that profile.
- **Admin step:** create `C:\ProgramData\arif-pos\` with the ACL (admin write, `pos` read + execute); copy the launcher from its CI artifact; write `kiosk-user`; Autologon for `pos`; on Windows 11 switch off "For improved security, only allow Windows Hello sign-in for Microsoft accounts"; W-9 plan A or B (from the spike); the per-user policies and `HideFastUserSwitching=1`; the 1-minute launcher task. Plan B: note the Safe Mode / Shift+F10 recovery path.
- **Update (pilot, W-O20):** settings → "Open Windows desktop" → run the new installer as `pos` → check the version on the health card → "Back to POS". One PC first, the rest after it has run a service.
- **When a counter is on Edge (W-O23):** the manager closes the shell device's open shift with a count from their phone (`close-shift-for-others`); the cashier opens a shift on the fallback device. When the shell is back (next logon), the same handover in reverse; then "Waiting to send" on the shell shows any order queued before the fallback — the manager checks it was not typed again in Edge before "Send again".
- **Migration from a browser kiosk:** with the hub up, the browser shows nothing "Waiting to send"; revoke the browser device; install and pair the shell; for a KDS bind the station to the new device.
- **Keyboardless KDS / board:** a USB keyboard in the kit for Ctrl+Shift+F12, or unplug the LAN and restart the PC to reach the unreachable page.
- **Test:** reboot → hub page with no touch; an alert plays with no tap; the §10.3 list.

## §9. Error catalogue additions

No hub code. Shell-local: `NOT_ALLOWED_HERE` (W-16), `PIN_WRONG`, `PIN_LOCKED` (W-20).

## §10. Tests

⚠️ Changed by v0.5.3 (H2-m-11, H2-n-2, W-O20): renumbered 1–36 and sub-items lettered in order; every behavioural W-rule has a test; each test is in the batch that builds its code.

### 10.1 Gate (Vitest)

1. `features/native/shell.ts`: absent `window.PosShell` → every call is a no-op; a rejected call is ignored.
2. `ready({ path, offline_ready })` is called once per page load on `/staff/`, `/kds/`, `/board/`, **never** on the display route.
3. With `PosShell` the page takes its browser branches (no `PosNative` calls, `window.open` for the display), shows the "This PC" card and the "PC settings" item (Me, offline-boot page); `MIN_SHELL_API` above `info().shell_api` → "Ask the owner to update this PC".
4. Pair page: `?hint=kds` sends `hardware_hint: 'kds'`, `?hint=cashier_kiosk` sends `cashier_kiosk`, an unknown hint sends none.

### 10.2 Native unit (`cargo test`, in `desktop.yml`)

5. Origin parsing: `192.168.1.10:3000` → `http://192.168.1.10:3000`; a path, query, `https`, missing port, port 80, user-info → refused.
6. Probe classification over canned `/health` bodies; the one network test: a closed loopback port → no answer.
7. Path family: `/staff/…`, `/kds/…`, `/board/…` remembered by the navigation handler; `/pair`, `/admin/…`, `/staffroom/` not; `ready({ path: '/kds/' })` changes nothing; plain `/pair` rewritten to `/pair?hint=<hint>`.
8. Start decision (W-2): origin + family → straight URL; origin only → probe then pair; no settings + no `pin.hash` + no `http_*` IndexedDB → first run; no settings + IndexedDB → recovery; `allow-first-run` → first run; invalid stored origin → recovery; start URL 404 → pair.
9. First run atomicity: a cut after `pin.hash` → recovery with a working PIN; no reachable state has an origin and no `pin.hash`; `allow-first-run` deleted only when first run completes.
10. Navigation guard (W-5): hub origin allowed; local only when expected; hub-origin navigation to `http://tauri.localhost/setup.html` refused; `https://tauri.localhost`, `http://tauri.localhost:1234`, another host / port / scheme refused; new window `<origin>/staff/#/customer-display` → the display window, any other → denied; a download → cancelled.
11. `guard()` over the §3.4 table including `state` (first-run only, PIN window open / expired) and every call from `display` → `NOT_ALLOWED_HERE`; one `tauri::test::mock_builder` test per capability (`local-pages`, `hub-pages`) with one allowed and one denied command; every command appears in `build.rs`'s manifest.
12. Frozen constants: `tauri.conf.json` `identifier` = `pk.arifchatkhara.pos.desktop`, `productName` = `Arif POS`.
13. Settings durability (W-21): round trip; a truncated `settings.json` with a good `.bak` → the `.bak`; `.bak` written from the current file before the replace; both lost with `pin.hash` → recovery.
14. PIN (W-20): Argon2id round trip; fewer than 6 digits refused; 5 wrong → locked 5 min, persisted across a reload; `pin_change` needs the old PIN.
15. `NavigationCompleted` classification: (success, `WebErrorStatus`, HTTP status, origin, main frame, already reloaded) → nothing / probe / reload once / unreachable page / pair (404 on the start URL); `OperationCanceled` → nothing.
16. `ProcessFailed` kind → action; more than 3 render failures in 2 min → "keeps stopping" and `keeps_stopping_since` set; a good page clears it.
17. Kiosk user (W-20): current user ≠ `kiosk-user` → the other-user page; a release build with no file → "not set up", no first run; a debug build with no file → normal window, first run allowed; `POS_SHELL_NO_KIOSK` ignored in release.
18. Pause (W-20): `open_desktop` writes `paused.flag`; the pause ends on `resume_kiosk`, at 30 min, or at a new logon.
19. `start.json`: written first with `ok: false`; `ok: true` after the first good hub page; `hub_unreachable` after a failed probe; `exiting: "restart"` before `app.restart()`.
20. Launcher decisions (W-14, W-24): `CreateProcess` fails → failed start; a pid ending with a stale or other-pid `start.json` → failed; its own `ok` / `hub_unreachable` / `exiting` → not failed; 3 failed starts in 5 min → fallback, 2 → none; an `ok: true` pid ending without `exiting` 4 times in 15 min → fallback, 3 → none; a heartbeat kill → an unexpected exit; `keeps_stopping_since` older than 5 min → kill + fallback; exe missing → fallback; a shell started by someone else holds the mutex → start none, record nothing; paused → start, count and kill nothing.
21. Launcher logon and clocks: logon LUID or boot time changed → new logon (budgets and fallback cleared); same pair → not new; a heartbeat counter unchanged for 60 s by the monotonic clock → kill; a 10-minute wall-clock jump with the counter moving → no kill.
22. Launcher Edge: profile `lockfile` held → Edge running, start none; free → start one; the command line carries `--app`, `--user-data-dir=…EdgeFallback`, `--disable-background-mode`, no `--kiosk`.
23. Logs (W-19): each writer rotates its own file at 5 MB keeping 2; the required event names are written.
24. No token in native (W-4): no shell or launcher source touches `IndexedDB`, `pos-device` or the `EBWebView` contents except the `http_*` folder-existence check of W-2 (a source scan test).

### 10.3 Manual on the pilot PCs (one Windows 11 and one Windows 10 22H2, at least one Home)

25. Batch 0 spike result recorded (W-9 plan A or B), and re-checked after each Windows feature update.
26. Escapes: Alt+F4, F5, Ctrl+P, Ctrl+wheel, right click, a download link, the mouse back button, Win key, Alt+Tab, Ctrl+Alt+Del (no Task Manager, Lock, Sign out, Change password, Switch user), Ctrl+Shift+Esc, Win+L, Shift ×5, Win+Ctrl+Enter → nothing usable; with a cashier signed in, back button and an external link → still signed in, same screen. Runbook checks: policies set, launcher task present, W-9 plan applied.
27. Cold start: the log's process start → first good hub page ≤ 2 s.
28. Hub down at boot on a counter used before → the offline boot; on a fresh PC → the unreachable page; hub back → the remembered page within 10 s; a KDS with the hub down 10 min and the shell restarted twice → never Edge, the KDS page within 10 s of the hub returning.
29. The hub stops under a loaded `/staff/` → the page stays with its own "Can't reach the hub".
30. Supervision: kill the shell → back within 15 s; kill the launcher → back within 1 min; a debug build hanging its UI thread → restarted within 90 s; a renderer kill → the page reloads.
31. Fallback: (a) a build that panics as the first statement of `main`, and a truncated exe → Edge on the hub page within 2 min, already paired (paired, closed and rebooted at install); (b) the exe deleted → Edge within 1 min; (c) a build that crashes 1 min after a good page → Edge after the 4th exit; (d) a build stuck on "keeps stopping" → Edge after 5 min; (e) with the hub down, queue an order in Edge, Alt+F4 → an Edge window is back within 15 s, the order still waiting, sent once; (f) kill the launcher in fallback → one Edge window; (g) **mid-shift with cash taken**: fall back → the manager hands the shift over from the phone, a cash sale in Edge prints on the counter's printer and opens the drawer, X and Z balance; (h) an order queued in the shell before the fallback → shown as waiting at the next shell start, the manager checks it, sent once; (i) the next logon tries the shell again.
32. Display: opens on monitor 2 at start; the page's button brings it in front without taking focus; unplug / replug the display → back within 5 s; unplug the primary → the main window stays on the remaining screen, both back on replug; a touch on the display does not take focus; a cash payment shows on it.
33. An alert after a reboot rings with no tap.
34. Settings access: Ctrl+Shift+F12 held 5 s, "PC settings" on the Me screen and the offline-boot page, the unreachable page's hold control → the PIN page; a wrong PIN 5 times → locked 5 min, survives a restart; "Change PIN" works; "Open Windows desktop" → desktop and "Back to POS"; the pause ends by itself after 30 min.
35. Pull the power plug 3 times during service → never first run; the same hub page each time; change the hub address on the settings page → restart; the old origin's `info()` refused.
36. Update and migration: the runbook update (Open Windows desktop → installer → Back to POS) with the launcher running → no fallback, no failed start in `launcher.json`; migration from a browser kiosk with a queued order → sent exactly once; one full service hour on the cash desk in the shell next to a browser → no difference in any money figure.

## §11. Build order

⚠️ Changed by v0.5.3 (H2-M-3, H2-M-5, H2-m-11, H2-n-13, W-O20): the spike first, the launcher second.

| Batch | Contents | Tests |
|---|---|---|
| 0 | **Spike, half a day, on real PCs (owner's hardware):** a stub launcher exe (logs, stays alive) as `pos`'s `HKCU` Winlogon shell on Windows 10 22H2 Home and Windows 11 Pro; record the result in §8.5; decide W-9 plan A or B **before the plan is written**. | 25 |
| 1 | Shell core. Code fixes named by the review: `rust-version` 1.92; remove `tauri-plugin-autostart`; `hub_start`'s `expect` → recovery; `require_local` → the ACL + `guard()`; `settings::save` with `sync_all`, `.bak`, `MoveFileExW`; `eprintln!` → the W-19 log; n-5 headers, title "Arif POS", `BROWSER_ARGS` comment, the setup timer. Then: durable settings (W-21); `start.json` and the heartbeat counter (W-14); start decision with the insecure-origin flag and the 404 rule (W-2); probe with `X-Shell-Version` (W-6); navigation guard, the display new-window handler (opens it; placement in batch 4), download cancel, `/pair` hint rewrite (W-3, W-5); kiosk window, autofill off, `AcceleratorKeyPressed` (W-8, W-20); `NavigationCompleted` and `ProcessFailed` (W-7, W-14); kiosk-user / other-user / not-set-up pages; `first_run_complete`, PIN, `pin_change`, settings page, recovery, total loss, pause and "Back to POS" (W-20 – W-22); logs (W-19); frozen constants (W-23). | 5 – 10, 12 – 19, 23, 24 |
| 2 | **The launcher** (W-24) behind the `launcher` feature with its own CI artifact and the "installer contains no launcher" check; per-pid records, both budgets, "keeps stopping" trigger, heartbeat by monotonic clock, mutex / image-path "running", logon LUID + boot time, pause, the Edge fallback by lockfile (W-14). | 20 – 22, 30, 31 |
| 3 | `PosShell` bridge, the `hub-pages` runtime capability, `guard()` with state, every command in `build.rs` (W-16); `ready`, `info`, `health`, `open_settings`; C-1 client reader, "This PC" card, "PC settings" item; H-1 pair hint. | 1 – 4, 11, 34 |
| 4 | Display placement (W-10: monitor identity, `WM_DISPLAYCHANGE`, `SWP_NOACTIVATE`, open at start, `display_list` / `display_test`); sound flag verified (W-11). | 32, 33 |
| 5 | Runbook `docs/runbooks/05d-windows-pc.md` (§8.5 in full); the manual list on the pilot PCs. | 26 – 29, 35, 36 |

Future, each its own batch: self-update (v0.5.2 W-15 / H-2 + H2-m-8, H2-m-9), the serial scale (W-13, C-3), the PC-wired drawer (W-12, C-2).

## §12. Done, open questions, deferred

### 12.1 Definition of Done

Every §10 test green (gate + `cargo test` in CI) and the §10.3 list passed on one Windows 11 and one Windows 10 22H2 PC (one of them Home); the batch 0 result recorded and W-9's plan fixed; the runbook written; rows F-1, H-1, H-3, C-1, A-1 approved and applied; one full service day at Lake City on the shell with the Edge fallback paired, including one deliberate fallback with a shift handover (test 31 g).

### 12.2 Open questions

None for the owner. The batch 0 spike decides W-9 plan A or B (a fact to record, not a choice).

### 12.3 Deferred until needed

**Self-update from the hub** (W-O20; v0.5.2 W-15 / H-2 design, with H2-m-8 and H2-m-9); a PC-wired cash drawer (W-12, C-2; W-O5); a serial scale (W-13, C-3; W-O8); toasts and `attention` (W-O18); a hub-side "fallback of" link so both devices share one drawer (only if fallbacks turn out frequent; W-O23); printing from the PC; card-terminal SDKs (05c); mDNS hub discovery; macOS / Linux; Microsoft Store; a native command queue; log upload; remote settings for the PC; file inputs on hub pages need a kiosk review before they ship to a kiosk screen.
