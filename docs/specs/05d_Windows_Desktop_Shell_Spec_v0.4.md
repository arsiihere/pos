# 05d Windows Desktop Shell — Module Spec

| | |
|---|---|
| Module | 05d Windows Desktop Shell (Rust / Tauri 2 shell around the hub's pages on Windows PCs; small hub and client changes) |
| Version | **v0.4 DRAFT — ready for hostile review** (2026-12-11, owner "all rec" 22:00 PKT: W-O9 – W-O12) — v0.3 DRAFT (W-O7, W-O8) — v0.2 DRAFT (W-O5, W-O6) — v0.1 DRAFT (2026-12-11) — for owner review, then a hostile review in a fresh session (pipeline step 4). Not approved; nothing here changes another spec until the §4.5 rows are approved |
| Inherits | Shared Standards from **Foundation v1.18** §6; not redefined here |
| Depends on | Foundation v1.18 (§1 Windows cashier row, **D56**, the "removed" table row); **00 HPA v1.18** (`/health`, `/staff/` + `/kds/` + `/board/` pages, §8.2 pair page, §8.4 close-code texts, §8.7 client request rules); **05a v1.0.13** (pairing by request, `hardware_hint`, profile, screens); **05b v1.0.1** (the pattern this spec mirrors: probe, start page, bridge guards); **01d** (kiosk alert mode, page-owned); **05** (customer display channel, `features/staff/orders/customer-display/channel.ts`); **02b** (weighed lines) |
| Reopens | **D56** "Native desktop shell for the Windows cashier — removed". D56's own revisit condition is met: the owner wants devices attached to the PC itself (cash drawer, customer display, scale) and a locked, self-starting, self-updating app (§3.1 W-O1) |
| Read by | 06 (later: the kiosk command queue stays IndexedDB, unchanged), the installation runbook |
| Stories | Owner request 2026-12-11 21:26 PKT ("desktop application for Windows … fast … Rust … pages fetched from the hub"); owner answers W-O1 – W-O4 (§3.1) |
| Number | `05d` = after 05c (parked). Bump order: after the current 02b-TK / 05 integration merges |

### Changelog

| Version | Date | Change |
|---|---|---|
| v0.1 | 2026-12-11 | First draft. |
| v0.2 | 2026-12-11 | **Owner rulings 21:55 PKT.** W-O5: a PC-wired cash drawer is wanted but **not a launch priority** — W-12 and row C-2 move to §12.3 (deferred), the bridge keeps no `drawer` method in `shell_api` 1, OQ-4's drawer part closed. W-O6: target **modern Windows** — Windows 10 22H2 and Windows 11, x64, Home and Pro; no Windows 7 / 8 / 8.1, no 32-bit, no ARM in the pilot; OQ-2 closed (per-user shell replacement, works on Home and Pro). Marked "⚠️ Changed by v0.2 (W-O5 / W-O6)". |
| v0.3 | 2026-12-11 | **Owner rulings 21:57–21:58 PKT.** W-O7: the customer display is a **second monitor** on the counter PC (W-10 as written). W-O8: the serial scale is **future scope, not now** — W-13, row C-3, batch 6, `scale.*` bridge methods, the `scale` setting, the scale health field, the `SCALE_*` codes and tests 5, 14, 23 move to §12.3; the cashier keeps typing weights (02b, unchanged). OQ-4 closed. Launch slice = batches 1–5. Marked "⚠️ Changed by v0.3 (W-O7 / W-O8)". |
| v0.4 | 2026-12-11 | **Owner "all rec" (22:00 PKT)** on the four open questions: W-O9 (OQ-1) WebView2 **Evergreen** + embedded bootstrapper; W-O10 (OQ-3) **local service PIN** per PC (W-20 as written); W-O11 (OQ-5) **unsigned installer for the pilot**, code-signing bought before selling to other restaurants; W-O12 (OQ-6) app name **"Arif POS"** for the pilot, renamed with the product. No open question left; next: hostile review in a fresh session (pipeline step 4). |

---

## §1. Header

### The five rules

1. **The shell is a window around the hub's pages.** It loads `http://<hub>/staff/`, `/kds/` or `/board/`, the same pages Chrome kiosk opens today. A UI change ships with `ship-client` and reaches every PC at its next page load; **only a native change needs a new installer** (same rule as 05b O-10).
2. **Rust where it creates real impact, nothing more.** The shell is small Rust: start-up, lock-down, the watchdog, hardware ports, updates. It does **not** re-implement any screen, any business rule, any money rule or any command. Every action still goes through the hub's commands.
3. **Honest about speed.** WebView2 is the same Chromium engine as Edge, so the hub pages render as fast as in Chrome kiosk. What the shell makes faster: cold start (target ≤ 2 s from login to a painted hub page on the pilot PC), no browser chrome, no popup to drag to the second screen every morning, alert sounds that play after a reboot without a first tap, and an installer of ~10 MB. Screen speed is owned by the client code and the hub, not by this spec.
4. **LAN only.** The shell talks to the hub, never to the internet. Updates come from the hub.
5. **Chrome kiosk keeps working.** The shell is the recommended client on Windows, not the only one. A PC without it still runs the pages in Chrome / Edge kiosk exactly as D56 describes; the pilot never depends on the shell to sell food.

### In scope

⚠️ Changed by v0.2 (W-O6): supported Windows = **10 22H2 and 11, x64, Home and Pro**. The Windows project `apps/desktop/` (Tauri 2, Rust), the hub probe and start-page choice, first-run hub address and "what is this PC for", pairing by request (05a) inside the shell, kiosk lock-down, auto-start and watchdog, the "hub unreachable" page, the customer display on a second monitor, alert sound and Windows toasts, self-update from the hub, the `PosShell` bridge with per-origin guards, local hardware: the customer display on the second monitor (⚠️ Changed by v0.3 (W-O7)); the PC-wired cash drawer (⚠️ Changed by v0.2 (W-O5)) and the serial scale (⚠️ Changed by v0.3 (W-O8)) are future scope, device health, the CI build, the install runbook.

### Out of scope / deferred (§12.3)

Re-implementing any screen natively; a PC-wired cash drawer (W-12, deferred by W-O5); a serial scale (W-13, future scope by W-O8); Windows 7 / 8 / 8.1, 32-bit and ARM PCs (W-O6); a native command queue (06 keeps IndexedDB); printing from the PC (printing stays the hub's print queue, 03c); card-terminal SDKs (05c parked); macOS / Linux builds; a Microsoft Store package; code-signing certificate (OQ-5); auto-discovery of the hub by mDNS (typed address, as 05b).

---

## §2. Existing architecture that must not change

- **Pages and sessions** (00): the session token lives in page memory only (00 §8.1); a reload signs the person out. The page keeps `pos-device` (`token`, `device_id`, `device_type`) in IndexedDB. **Inside the shell this is unchanged**: WebView2 keeps IndexedDB in the shell's user-data folder (`%LOCALAPPDATA%\<app id>\EBWebView`), so a paired PC stays paired across restarts exactly as a Chrome profile does.
- **Kiosk alerts are page-owned** (01d §8.1): the page opens alert mode on `cashier_kiosk`. The shell adds no alert socket (unlike 05b), because a kiosk's page is always open and in front.
- **Printing and the printer-kicked drawer** (03c): print jobs and drawer kicks go through the hub's print queue to LAN / USB printers attached to the hub. Unchanged. The shell's local drawer (W-12) is only for a drawer wired to the PC itself.
- **Customer display channel** (05 QA7-2, QA8-15, SM-3): the cashier page publishes on `BroadcastChannel(DISPLAY_CHANNEL)`; the display is `/staff/#<DISPLAY_ROUTE>` in a second window of the same browser profile. The shell keeps that channel; it only opens and places the second window (W-10).
- **Close codes** (00 §8.4), **client request rules** (00 §8.7), **the IndexedDB command queue** (D56, 06): unchanged.
- **D56's reasoning stays true for the pages:** the app is useless without the hub, so the shell bundles no UI except three local pages (§8).

---

## §3. Domain rules

### 3.1 Owner rulings

| ID | Ruling | Source |
|---|---|---|
| W-O1 | Build a native Windows desktop app in Rust; the pages come from the hub. Native jobs wanted: kiosk lock + auto-start; hub discovery + offline page; local hardware (cash drawer, customer display, scale); alerts + self-update. | 2026-12-11 21:26 PKT + answers |
| W-O2 | Screens on Windows through the shell: cashier / cash desk, takeaway + phone orders, pickup TV board, KDS on a PC. | 2026-12-11 answers |
| W-O3 | **In the 14 Feb 2027 launch.** | 2026-12-11 answers |
| W-O4 | Start with this spec draft plus a minimal Tauri scaffold that loads the hub page. | 2026-12-11 answers |
| W-O5 | A cash drawer attached to the PC is the goal for later, **not a priority now**: not in the launch. Drawers stay on the receipt printer (today's hub path). | 2026-12-11 21:55 PKT |
| W-O7 | The customer display is a second monitor on the counter PC. | 2026-12-11 21:57 PKT |
| W-O8 | Scale reading from the PC: **future scope, not now.** | 2026-12-11 21:58 PKT |
| W-O9 | WebView2 Evergreen runtime + the embedded bootstrapper (OQ-1 rec). | 2026-12-11 22:00 PKT ("all rec") |
| W-O10 | Leaving the kiosk / changing the hub address needs a local service PIN per PC (OQ-3 rec). | same |
| W-O11 | Unsigned installer for the pilot; buy code signing before selling to other restaurants (OQ-5 rec). | same |
| W-O12 | Windows app name "Arif POS" for the pilot; renamed with the product name (OQ-6 rec). | same |
| W-O6 | Must work on **modern Windows, the one most PCs run**: Windows 10 22H2 and Windows 11 (x64, Home and Pro). | 2026-12-11 21:55 PKT |

### 3.2 Decisions

| ID | Decision | Prevents |
|---|---|---|
| W-1 | **Tauri 2 + Rust, WebView2.** The shell is one Rust process hosting WebView2 (Evergreen runtime, preinstalled on Windows 10 21H2+ and 11; the installer embeds the WebView2 bootstrapper (~2 MB; needs the internet once on a PC that lacks the runtime), OQ-1). No Electron (≥ 150 MB, a second Chromium to patch); no native UI toolkit (would fork the screens). | Two UIs; a heavy runtime |
| W-2 | **Start page chosen natively.** At start the shell runs `probe_hub` (W-6) on a background thread with a 3 s timeout while a local splash shows. Probe OK → the main window navigates to `<origin><start_path>`. No origin stored → the local first-run page (§8.1). Probe failed → the local "hub unreachable" page (§8.3). The origin is stored **origin only** (`http://host:port`, no path). | A stored path in the trust boundary; a white screen at boot |
| W-3 | **Start path from the PC's role.** The first-run page asks "What is this PC for?": **Counter** (cashier, cash desk, takeaway, phone orders → hint `cashier_kiosk`), **Kitchen screen** (→ `kds`), **Pickup board** (→ `cashier_kiosk`; the approver picks the `board` profile, 05a / Foundation M-2). The shell opens `/pair?hint=<hint>`. After pairing the hub's pair page already sends the device to `/staff/`, `/kds/` or `/board/` (00 §8.2); the shell **remembers the last main-frame path family** among those three and starts there next time. The role answer is only a default for the approver's form (05a `hardware_hint`), never an authority. | A KDS PC opening the cashier page after a reboot |
| W-4 | **No token in native.** The page keeps the device token in IndexedDB as in Chrome kiosk (§2). The shell never reads, copies or stores it. Self-update needs no token (W-15). This is the main difference from 05b (which needs a token for its alert service) and keeps the token's exposure where it is today. | A second copy of a secret to protect |
| W-5 | **Navigation guard.** The main window may load only (a) the stored hub origin and (b) the shell's local origin (`http://tauri.localhost`). Any other main-frame navigation is cancelled and logged (W-19); a link to another site never opens a browser. `window.open` is allowed only for the display route (W-10). | A kiosk escaping to the web; an injected link leaving the hub |
| W-6 | **Hub probe** (`probe_hub(origin)`, Rust, as 05b M-16): `GET <origin>/health`; OK = `200` with `status: 'ready'`, `provisioned: true` and a `hub_version` field. `200` whose `data` has only `status` (guest answer) → "Connect to the staff network"; any other `200` without `hub_version` → "Not a POS hub"; `HOST_NOT_ALLOWED` → "Use the address shown on the hub's setup page (with the port)"; not ready → "The hub is starting…" and retry; no answer → "No hub at this address". The address must include the port. | A first run that cannot finish |
| W-7 | **Page-load handshake for the offline page.** A hub page, once its script runs, calls `PosShell.ready({ path })` (C-1). If a main-frame load of the hub origin produces no `ready` within 10 s, the shell probes; probe failed → local "hub unreachable" page, which re-probes every 5 s and returns to the remembered path on success. A hub that goes away **under a loaded page** never triggers this: the page keeps its session and shows its own "Can't reach the hub" state (00 §8.7). | Edge's own error page on a kiosk; a reload that signs the cashier out for a 2-second blip |
| W-8 | **Kiosk window.** One borderless full-screen window on the primary monitor. Blocked inside the shell: close (`CloseRequested` prevented), Alt+F4, browser accelerator keys (F5, Ctrl+R, Ctrl+P, Ctrl+F, Ctrl+W, Ctrl+Shift+I — WebView2 `AreBrowserAcceleratorKeysEnabled = false`), pinch zoom and Ctrl+wheel zoom, the context menu, DevTools (release builds), text selection outside inputs is left to the page. **Not blockable by any app:** Ctrl+Alt+Del, Win+L, and (without OS help) the Win key and Alt+Tab — those are closed at the OS level by W-9. | Staff closing the POS or opening the browser |
| W-9 | ⚠️ Changed by v0.2 (W-O6, OQ-2 closed): the method is the **per-user shell replacement** below on every supported edition (Home and Pro); Assigned Access and Shell Launcher are not used (not on Home; Shell Launcher needs Enterprise). **OS lock-down by the runbook, per PC.** A dedicated local Windows user (`pos`) with auto-logon; the shell is that user's shell (per-user `Winlogon\Shell` = the shell's exe), so there is no Start menu, desktop or taskbar for that user, and Explorer never starts. The owner's admin user stays normal. Tested on one Home and one Pro PC (§10.3 test 19). Without the runbook the shell still runs, locked only by W-8. | A kiosk that is "locked" until someone presses the Win key |
| W-10 | ⚠️ Changed by v0.3 (W-O7): confirmed — the customer display is the counter PC's second monitor. **Customer display on the second monitor.** Device setting `customer_display: off \| monitor <n>` (local, §5). When set, the shell opens a second borderless full-screen window on that monitor at `<origin>/staff/#<DISPLAY_ROUTE>` **in the same WebView2 environment** (so the existing `BroadcastChannel` reaches it), at start and whenever it closes or the monitor reconnects. The page's "Open customer display" button calls `PosShell.display.open()` when the bridge is present (C-1) instead of `window.open`. The display window takes no input focus and gets no bridge methods except `ready`. | Dragging a popup to monitor 2 every morning; a display that vanishes after a cable wiggle |
| W-11 | **Sound and attention.** WebView2 starts with `--autoplay-policy=no-user-gesture-required` (plus Tauri's default arguments), so the page's alert and order sounds play after a reboot without a first tap. `PosShell.attention({ title, body })` shows a Windows toast and flashes / raises the window **only when the window is not in front** (a PC used in non-kiosk mode); in kiosk mode the page's own alert UI is enough and nothing is posted. | A kiosk that is silent until someone touches it; double alerts |
| W-12 | ⚠️ Changed by v0.2 (W-O5): **DEFERRED, not built for the launch; kept as the design for later.** **Local cash drawer (only when wired to the PC).** Device setting `drawer: none \| serial <COMn> <baud> \| printer "<Windows printer name>"` with a kick byte string (default ESC p 0 25 250). `PosShell.drawer.kick()` writes it. The page calls it **only** where it today asks the hub to kick a drawer and the hub answers that this device has no hub-side drawer (C-2, OQ-4); the hub's audit of the kick is unchanged because the page still sends the same command first. A failed kick shows the 03c "Drawer did not open" text. The default is `none`: every pilot drawer on a receipt printer keeps today's path. | Two drawer paths fighting; a kick with no audit trail |
| W-13 | ⚠️ Changed by v0.3 (W-O8): **FUTURE SCOPE, not built now; kept as the design for later.** **Serial scale.** Device setting `scale: none \| <COMn> <baud> <protocol>`; protocols in v1: **CAS-type continuous** and **Toledo 8217** (OQ-4 names the pilot model). `PosShell.scale.read()` → `{ grams, stable }` or `SCALE_UNSTABLE` / `SCALE_NOT_CONNECTED` / `SCALE_TIMEOUT` (1 s). The 02b weigh sheet shows a "Read scale" button when `PosShell.scale` reports `connected` (C-3); the cashier still confirms the weight, and 02b's 50 g rounding and every weight rule stay in 02b. Typing the weight stays possible. | Weighing rules split between Rust and TypeScript |
| W-14 | **Auto-start and watchdog.** The shell registers itself to start at logon (per-user Run key, via `tauri-plugin-autostart`), runs **single-instance** (a second start focuses the first), and the installer adds a Task Scheduler task that every 1 min starts the shell if the `pos` user is logged on and it is not running. WebView2 renderer crash (`ProcessFailed`) → reload the remembered path (a renderer crash already lost the session). | A crashed POS nobody can restart without a mouse |
| W-15 | **Self-update from the hub (no token).** `tauri-plugin-updater` reads `<origin>/app/windows/latest.json` (H-2). Integrity rests on the **updater signature** (ed25519 / minisign): the public key is built into the shell, the private key never enters the repo or the hub; a file with a bad signature is refused whatever served it. So the update routes need no device token and stay open to any non-guest device on the hub's Host-checked listener. **Install window:** at shell start before the hub page loads, or when the page reports no one signed in (`setSession`) and no open unseen urgent alert (the 05b D-3 window). The NSIS installer runs in passive mode and restarts the shell. | Updates during a rush; an update path that is only as safe as the LAN |
| W-16 | **`PosShell` bridge and guards.** The shell injects `window.PosShell` (a thin wrapper over Tauri IPC) into hub-origin and local pages only; `apps/client` reads it as `window.PosShell` and imports nothing from Tauri. Tauri capabilities are granted **at runtime to the stored origin only** (`remote.urls = ["<origin>/*"]`), re-granted when the origin changes. Per-method origin rules in §3.4. The residual risk is the same as 05b O-14: a script injected on the LAN into a hub page could call the bridge; the bridge exposes no secret and no way out of the kiosk. | Any site calling native code; a bridge reaching the token |
| W-17 | **Native / web compatibility.** `PosShell.info()` returns `shell_api` (integer, starts at 1, bumped on any bridge change) and `version`. The page declares `MIN_SHELL_API`; below it, a banner "Update the desktop app" and `PosShell.update.check()`. Optional methods are feature-checked. | A new page calling a method an old shell lacks |
| W-18 | **Device health** (from `PosShell.health()`): hub origin, last probe, WebView2 runtime version, shell version, `shell_api`, auto-start on, watchdog task present, OS lock (W-9) detected, display monitor present, update state. Shown on the Me screen next to 05b's card (C-1). | A broken peripheral nobody notices until the rush |
| W-19 | **Native log**: JSONL in `%LOCALAPPDATA%\<app id>\logs`, rotated at 5 MB (2 files): probe results, navigations refused, renderer crashes, update steps. Uploaded nowhere in the pilot. | No evidence after a bad day |
| W-20 | **Change hub address / leave kiosk.** Only from the local settings page (§8.2), opened by holding **Ctrl+Shift+F12 for 5 s**, and only after the **service PIN** set at install (stored as an Argon2id hash in the shell's settings file; OQ-3). Changing the address warns "This PC will need to be paired again" on a paired PC. "Exit to Windows" exists only for the runbook user. | Staff changing the hub or quitting |

### 3.3 First run and lifecycle

```
 install ─► logon (pos user, auto) ─► shell starts (Run key + watchdog task)
              │ splash; update check if an origin is stored (W-15)
              ▼
   no origin ─► local first-run page: hub address host:port → probe_hub (Rust)
              │   OK → "What is this PC for?" → store origin + hint → grant capability
              ▼
           hub page /pair?hint=<hint> (05a request flow; code on screen)
              │ approved → IndexedDB as today → hub sends to /staff/ | /kds/ | /board/
              ▼
           remembered path; PosShell.ready; setSession; customer display opens (W-10)
              │
   main-frame load with no ready in 10 s ─► probe ─► failed ─► local "hub unreachable" (retry 5 s)
```

### 3.4 `PosShell` guards (W-16)

The shell checks the calling webview's **current main-frame URL** on every call. The origin is the boundary; a path check inside the hub origin is a guard against mistakes only.

| Method | Allowed from |
|---|---|
| `probe_hub`, `set_hub`, `get_hub` | the local origin only |
| `ready`, `info`, `health`, `set_session` | hub origin (any path) or local |
| `display.open`, `display.close` | hub origin, path `/staff/` |
| `attention` | hub origin, main window |
| `update.check`, `update.install` | hub origin or local; install only inside the W-15 window |
| leave kiosk, exit | **not exposed** (W-20, local settings page by key-hold + service PIN) |

A refused call rejects with `NOT_ALLOWED_HERE` and is logged (W-19).

---

## §4. Contracts

### 4.1 Consumes

| From | What | Used for |
|---|---|---|
| 00 | `/health`, `/staff/`, `/kds/`, `/board/`, `/pair`, §8.4 texts, §8.7 rules, `/app/windows/*` (H-2) | W-2, W-3, W-6, W-7, W-15 |
| 05a | pairing by request, `hardware_hint` (`cashier_kiosk`, `kds`), profile `board` | W-3 |
| 05 | `DISPLAY_ROUTE`, `DISPLAY_CHANNEL` | W-10 |

### 4.2 Exposes — `PosShell` (Rust commands; TS interface in `apps/client/src/features/native/shell.ts`, read as `window.PosShell`, no Tauri import in `apps/client`)

| Method | Returns | Notes |
|---|---|---|
| `info()` | `{ shell_api, version, webview2_version }` | W-17 |
| `ready({ path })` | — | W-7; also records the path family (W-3) |
| `set_session({ signed_in })` | — | W-15 install window |
| `health()` | the W-18 fields | W-18 |
| `display.open()` / `display.close()` | `{ opened: boolean, reason? }` | W-10 |
| `attention({ title, body })` | — | W-11 |
| `update.check()` / `update.install()` | `{ state: 'none' \| 'available' \| 'downloading' \| 'ready' }` | W-15, W-17 |
| local only: `probe_hub({ origin })`, `get_hub()`, `set_hub({ origin, hint })` | `{ ok, reason? }` / `{ origin \| null }` | W-2, W-6 |

`shell_api` = **1**.

### 4.5 Changes to other specs (R26) — *proposed with v0.1, applied only after owner approval*

| Row | Target | Change |
|---|---|---|
| F-1 | Foundation §1 "Client — Windows cashier" and "Client — pickup board" rows, the D56 "removed" table row (F v1.18:1906), §12 YAGNI line (F v1.18:235), `CLAUDE.md` stack row, README R-row | "Chrome or Edge kiosk mode" → "**05d desktop shell** (Tauri 2 / WebView2) loading the hub-served pages; Chrome / Edge kiosk remains a supported fallback (05d rule 5)". D56 row: "removed" → "**reopened by 05d** (owner 2026-12-11): the revisit condition (devices attached to the PC) is met". KDS row: "browser, or the 05d shell on a Windows PC". |
| H-1 | 00 §8.2 pair page (`auth/pair-page.ts`) | `?hint=cashier_kiosk` and `?hint=kds` are honoured as the request's `hardware_hint` (today only `tablet` and the phone UA). Same "default for the form only" rule as 05a. |
| H-2 | 00 §6 new public routes (next free numbers) and a CLI | `GET /app/windows/latest.json` (Tauri updater manifest: `version`, `notes`, `pub_date`, `platforms.windows-x86_64.{ url, signature }`) and `GET /app/windows/<file>` (the NSIS installer named in the manifest). Served from the hub's data folder `app/windows/`; **no device token** (W-15); refused on the guest network (`403 GUEST_NETWORK_FORBIDDEN`) and by the Host check like every LAN route; `404` when nothing is shipped. CLI `pnpm --filter @pos/hub ship-desktop <installer> <sig> --version <semver>` copies both and writes the manifest. **No migration** (files only; `app_releases` stays Android's). |
| C-1 | client (`features/native/shell.ts`, staff shell, `/kds/`, `/board/` entries) | Read `window.PosShell`; call `ready({ path })` on every page load; `set_session` on sign-in / sign-out; "Open customer display" → `PosShell.display.open()` when present; Me screen device-health card (W-18); "Update the desktop app" banner (W-17). No behaviour change without the shell. |
| C-2 | 03c / 05 drawer client path | ⚠️ Changed by v0.2 (W-O5): **deferred with W-12; not applied.** Later: when the hub answers the drawer kick with "no drawer on this device's printer", the page calls `PosShell.drawer.kick()`. Otherwise this row is dropped. |
| C-3 | 02b weigh sheet | ⚠️ Changed by v0.3 (W-O8): **future scope with W-13; not applied.** Later: "Read scale" button when `PosShell.scale.status().connected`; fills the weight field; the cashier confirms. Typing stays. |
| D-1 | 01d §8.1 | Inside the shell the kiosk page may call `PosShell.attention` for an alert when `document.visibilityState !== 'visible'`; nothing else changes. |
| A-1 | 05a §8 device types | Note: a Windows PC paired inside the 05d shell is a `cashier_kiosk` or `kds` like any kiosk browser; no new device type. |

---

## §5. Data model and migrations

**No hub migration.** The shell keeps one local settings file `%LOCALAPPDATA%\<app id>\settings.json` (not a secret): `hub_origin`, `role`, `last_path_family`, `customer_display` (⚠️ Changed by v0.2 / v0.3: no `drawer` until W-12, no `scale` until W-13), `service_pin_hash` (Argon2id), `update_channel`. WebView2 user data (IndexedDB with the device token, as Chrome today) lives in `%LOCALAPPDATA%\<app id>\EBWebView`. Device settings are per PC and set from the local settings page (W-20), because they describe wires on that PC, not restaurant config.

## §6. Endpoints

New: `GET /app/windows/latest.json`, `GET /app/windows/<file>` (H-2). Changed: the pair page hint (H-1). No other hub change.

## §7. Cross-cutting

- **Security:** cleartext HTTP on the LAN as every client today; the bridge is granted to the stored origin only and holds no secret (W-4, W-16); navigation guard (W-5); updates trusted by signature, not by transport (W-15). The updater private key lives with the owner (password manager + one offline copy), never in the repo, CI or the hub.
- **Installer:** NSIS per-user install (no admin rights needed for the shell itself; the watchdog task and the runbook's `pos` user need admin once). Unsigned in the pilot → SmartScreen shows "Unknown publisher" on the first manual install (OQ-5).
- **Dependencies (pinned):** `tauri` 2, `tauri-build`, `tauri-plugin-single-instance`, `tauri-plugin-autostart`, `tauri-plugin-updater`, `tauri-plugin-notification`, `serde`, `serde_json`, `ureq` (probe), `serialport` (W-12, W-13), `argon2` (W-20), `url`. Anything else → ask first.
- **Performance budget (manual, pilot PC, never in the gate):** cold start to painted hub page ≤ 2 s; shell RAM (Rust process, excluding WebView2) ≤ 30 MB; installer ≤ 15 MB.
- **CI:** `.github/workflows/desktop.yml` on changes under `apps/desktop/**`: `cargo test` and `tauri build` on `windows-latest`, uploading the unsigned NSIS installer as an artifact. A required check for those changes once approved (owner sets branch protection), as `tablet.yml`.

## §8. Client contract (local pages, bundled in the shell)

1. **First-run page:** hub address `host:port` → `probe_hub` → the W-6 messages; then "What is this PC for?" (Counter / Kitchen screen / Pickup board); then the service PIN (twice) on a fresh install.
2. **Local settings page** (Ctrl+Shift+F12 held 5 s + service PIN): hub address, customer display monitor (lists monitors, "Show test screen"), update channel, device health, "Exit to Windows" (runbook only).
3. **Hub unreachable page:** "Can't reach the hub at <origin>", retry every 5 s, last error text, the time it has been down; a 5-second press opens §8.2.
4. **Install runbook** (moves to `docs/runbooks/`): WebView2 present; `pos` user + auto-logon + per-user shell (W-9); fixed hub IP; PC on wired LAN or the staff Wi-Fi (never guest); second monitor set to its native resolution; COM port numbers recorded; Windows Update active hours set outside the rush; sleep and screen-off disabled; test: reboot → hub page painted with no touch, an alert sound plays with no tap.

## §9. Error catalogue additions

No hub code. Shell-local rejections: `NOT_ALLOWED_HERE` (W-16), `UPDATE_NOT_ALLOWED_NOW` (W-15).

## §10. Tests

### 10.1 Gate (Vitest)

1. `features/native/shell.ts`: absent `window.PosShell` → every call is a no-op and no UI changes.
2. `ready({ path })` is called once per page load on `/staff/`, `/kds/`, `/board/`.
3. "Open customer display" calls `PosShell.display.open()` when present, `window.open` otherwise.
4. `MIN_SHELL_API` above `info().shell_api` → banner.
6. Hub: `/app/windows/latest.json` → `404` when nothing shipped; `200` with the manifest after `ship-desktop`; guest network → `403 GUEST_NETWORK_FORBIDDEN`; no token required; a path outside the folder (`..`) → `404`.
7. Pair page: `?hint=kds` sends `hardware_hint: 'kds'`; `?hint=cashier_kiosk` sends `cashier_kiosk`; an unknown hint sends none.

### 10.2 Native unit (`cargo test`, in `desktop.yml`)

8. Origin parsing: `192.168.1.10:3000` → `http://192.168.1.10:3000`; a path, a query, `https`, a missing port, user-info → refused.
9. Probe classification over canned `/health` bodies (ready, guest, not a hub, starting, `HOST_NOT_ALLOWED`).
10. Path family: `/staff/…`, `/kds/…`, `/board/…` remembered; `/pair`, `/admin/…` not.
11. Navigation guard: hub origin and local allowed; any other host, scheme or port refused.
12. Guard table §3.4: each method × (local, hub `/staff/`, hub `/kds/`, other) → allowed / `NOT_ALLOWED_HERE`.
13. Install window: signed in → closed; urgent open → closed; start-up → open.
15. Service PIN: Argon2id round trip; wrong PIN refused; 5 wrong → 60 s lock.

### 10.3 Manual on the pilot PC (each Windows edition used)

⚠️ Changed by v0.2 (W-O6): run the list on **one Windows 11 and one Windows 10 22H2 PC**, at least one of them Home.

16. Reboot with the hub up → hub page painted, no touch, ≤ 2 s after logon finishes.
17. Reboot with the hub down → unreachable page; start the hub → the remembered page within 10 s.
18. Kill the shell in Task Manager → back within 1 min (watchdog).
19. Alt+F4, F5, Ctrl+P, Ctrl+wheel, right click, Win key (with W-9) → nothing.
20. Second monitor: customer display opens on it at start; unplug / replug → it comes back; a cash payment shows on it (05 golden flow).
21. An alert after reboot rings with no tap (W-11).
22. Ship a new shell with `ship-desktop` → installed at the next start-up; a tampered installer (one byte changed) → refused, logged.
24. One full service hour on the cash desk inside the shell next to one in Chrome kiosk: no difference in any money figure (it is the same page).

## §11. Build order

| Batch | Contents | Tests |
|---|---|---|
| 1 | `apps/desktop` Tauri app: settings file, origin parsing, probe, start page, local first-run / unreachable pages, kiosk window (W-8), single instance, auto-start, navigation guard, `desktop.yml` | 8–11 |
| 2 | `PosShell` bridge + runtime capability + guards, `ready` handshake (W-7), C-1 client reader, H-1 pair hint | 1, 2, 7, 12 |
| 3 | Customer display (W-10), sound flag (W-11), attention, C-1 display button | 3, 20, 21 |
| 4 | Updater (W-15), H-2 routes + `ship-desktop`, compatibility banner (W-17), watchdog task in the installer (W-14) | 4, 6, 13, 18, 22 |
| 5 | Local settings page + service PIN (W-20), health (W-18), log (W-19), runbook | 15, 16, 17, 19 |

⚠️ Changed by v0.3 (W-O8): batches 1–5 are the whole launch slice. Future scope, each its own later batch with its tests restored from v0.2: the serial scale (W-13, C-3; v0.2 tests 5, 14, 23) and the PC-wired drawer (W-12, C-2; W-O5).

## §12. Done, open questions, deferred

### 12.1 Definition of Done

Every §10 test green (gate + `cargo test` in CI) and the §10.3 manual list passed on the pilot PC; the runbook written; the D56 rows (F-1) approved and applied; one full service day at Lake City run on the shell with Chrome kiosk installed as the fallback.

### 12.2 Open questions

⚠️ Changed by v0.4: all closed; none open.

| ID | Question | Recommendation |
|---|---|---|
| ~~OQ-1~~ | **Closed by W-O9 (v0.4):** WebView2 Evergreen + embedded bootstrapper. | — |
| ~~OQ-2~~ | **Closed by W-O6 (v0.2):** Windows 10 22H2 / 11, Home and Pro → per-user shell replacement (W-9). | — |
| ~~OQ-3~~ | **Closed by W-O10 (v0.4):** local service PIN. | — |
| ~~OQ-4~~ | **Closed by v0.2 / v0.3:** drawer deferred (W-O5), customer display = second monitor (W-O7), scale future scope (W-O8). | — |
| ~~OQ-5~~ | **Closed by W-O11 (v0.4):** unsigned for the pilot, signing before selling. | — |
| ~~OQ-6~~ | **Closed by W-O12 (v0.4):** "Arif POS" for the pilot. | — |

### 12.3 Deferred until needed

A PC-wired cash drawer (W-12, C-2; W-O5); a serial scale "Read scale" on the weigh sheet (W-13, C-3; W-O8; CAS-type and Toledo 8217 protocols, model named by the owner when it comes); printing from the PC; card-terminal SDKs (05c); mDNS hub discovery; macOS / Linux; Microsoft Store; a native command queue; log upload to the hub; per-branch remote settings for the PC's hardware (settings stay local).
