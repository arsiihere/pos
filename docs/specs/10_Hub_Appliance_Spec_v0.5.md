# 10 Hub Appliance — Module Spec v0.5 (DRAFT, FOR HOSTILE RUN 5)

| | |
|---|---|
| Doc | Module spec (Module mode, 12 sections), **v0.5 — DRAFT** for hostile run 5 (fresh session). Runs 1–4 folded in (§12.5). |
| Source | Decision record `docs/design/deploy/hub-appliance-decision.md` (2026-12-18). Where this spec and the record differ, this spec wins and says why (§1.5). |
| Depends on | Foundation v1.20 (§1, §5.8, §5.10, D48, D53, D63); 00 Hub Platform & Access v1.21 (§3.10, M21, M45, M58, M72, M85, M100, §7.13); 03c Printing v1.0.36 (§3.2, §3.7, §5); 05 Billing v1.0.96 (invoice numbering, carry-over, day-close guard); 07 Owner View (cloud `reset_required`); 09 Cloud Deploy v0.12 (release model, laptop rule §7.2). |
| Blocks | Installing the pilot hub (end of Feb 2027); selling the hub to other restaurants. |
| Rigor | T2 (CLAUDE.md). |
| Inherits | Shared Standards of Foundation v1.20 §6. Nothing here redefines them. |

### Changelog
| Version | Change |
|---|---|
| v0.5 | Hostile run 4 (`docs/reviews/10_Hub_Appliance_v0.4.2_hostile_run4.md`, REQUEST CHANGES 1 / 10 / 11 / 5), all 27 fixed (§12.5), and **owner decisions 2026-12-18** (§1.4 U8–U11). Main changes: the bundle carries migrations and the UI kit, every file lookup goes through `appPath`, library modules lose their entry guards, and a Part P gate test runs the packaged folder outside the checkout (HA4-1); installers seed `config.json` (HA4-2); Part P builds are numbered (HA4-3); one launcher `install` subcommand does every install write, durably, for both installers, and the launcher survives a DB that is ahead of the chosen build (HA4-4); I-3 checks the new build and offers going back (HA4-5); the hub stops when its launcher dies, stops cleanly during boot and at Windows shutdown (HA4-6, HA4-7); the clock check measures the hub's own clock (HA4-8); keys and the key card follow an HPA change row and the card never touches SQLite (HA4-9); a restore holds fiscal work, advances invoice numbers and records `HubRestored` (HA4-10); firewall covers Public on the local subnet (HA4-11). |
| v0.4.2 | Hostile run 3; branch `spec/hub-appliance`. |
| v0.4.1 | Quiet state, `COMMITTED` marker. |
| v0.4 | Hostile run 2. |
| v0.3 | Pilot prints on LAN only; launcher outside updates. |
| v0.2 | Hostile run 1. |
| v0.1 | First draft. |

---

## §1. Header

### 1.1 Stories covered
None of the product stories directly. This module turns the built hub into an installable, self-running, self-updating appliance on Windows and Linux: Foundation §1 "Hub deployment", §5.8 (startup, power loss, nightly backup D53), §5.10 (replacement and restore, pilot form).

### 1.2 In scope — **Part P (pilot)**
| Group | Items |
|---|---|
| Host layer | **H-1** `Host` interface + `linux` / `win32` / `fake`; **H-2** call sites behind it; **H-3** lint ban on OS-specific `process` members outside `src/host/` |
| Bundle | **B-1** esbuild bundle, `cli.ts` dispatcher, `src/bin/*` dev entries; **B-2** `appPath` for every file lookup; **B-3** build number + version; **B-6** packaged-folder gate test T0 |
| Process contract | **H-4** stop on SIGTERM / SIGINT / SIGBREAK / IPC `stop` / IPC `disconnect`, also during boot; **H-5** exit codes 0 / 1 / 3 / 4; **H-6** launcher (install, choose, spawn, clock wait, DB-ahead fallback) |
| Printing | **P-0** a Windows hub refuses `usb` printers (pilot = LAN only); **P-K** key card sent straight to a LAN printer, never queued |
| Service + installer | **I-1** WinSW config with pre-shutdown; **I-2** Inno Setup installer (seed config, launcher install, firewall, hardening, opening hours); **I-3** upgrade with post-check and go-back; **I-4** Linux install script + unit + USB automount |
| Data safety | **D-1** nightly backup + catch-up; **D-2** key card; **D-3** `pos-hub restore` (backup pair, or `--pre-migrate`); **D-4** first boot after a restore |
| Setup + support | **S-1** setup tiles for Windows adapters, live address list; **S-2** host checks; **Q-1** quiet state |
| Events | **E-1** `BackupCompleted`, `BackupFailed`, `HubRestored` (+ `HubUpdated`, `HubUpdateRolledBack` declared, written by P2) |
| Spec text | §4.3 rows on Foundation, 00 HPA, 03c, 05, 07, CLAUDE.md |
| Runbooks | **RB-5** hub install (Windows + Linux), **RB-7** hub restore |

### 1.2a **Part P2 (after the pilot, before the first paying customer)**
| Group | Items |
|---|---|
| Release | **B-4** `hub-release.yml` (win-x64 + linux-x64, T0 on both OSes); **B-5** manifest signing on the laptop |
| Update | **U-1** target from the cloud; **U-2** download + verify; **U-3** self-test on a DB copy; **U-4** quiet switch; **U-5** commit / rollback (launcher); **U-6** no downgrade |
| Support | **S-3** support bundle; **S-4** hub status in the config poll |
| Cloud | **C-1** per-branch hub target + `pos-cloud-cli set-hub-target`; **C-2** hub status store |
| Runbooks | **RB-6** hub release + manual rollback |

Until P2 ships, a hub is updated with the installer (I-3) by the developer at closing time; I-3 never needs the cloud.

### 1.3 **Part L (later)** — each has a rule in §6L so nothing is lost
L-1 Tauri tray app · L-2 `pos-hub.local` mDNS · L-3 cloud backup upload + key escrow · L-4 restore from the setup page · L-5 code signing · L-6 cloud-brokered support session · L-7 owner-app hub health screen · L-8 release rings, "Update now" · L-9 Windows USB printing with status + WinUSB / serial fallbacks · L-10 launcher health watchdog · L-11 own service wrapper, Node SEA · L-12 replace-hub with key revocation (06) · **L-13 owner goal: "PC burns → install the hub software, sign in, everything comes back from the cloud"** (06).
**Boundary with 06 (Offline + Sync):** 06 keeps sync, the device queue, replace-hub and every cloud-based restore; 10 builds only the pilot pieces of E5 that 06 does not: D53's local / USB backup and the CLI restore of the same hub on new hardware (A19–A24c). When 06 lands, A24 becomes its offline fallback and L-13 its main path.
Also out: Node 24 (09 §1.3, before 2027-04-30); cashier kiosk; tablets; KDS; a print agent on the cashier PC; D63's computed backup hour and its admin pin (A19, §4.3 F-4).

### 1.4 Decisions
| # | Decision | Source |
|---|---|---|
| U1 | One hub, two hosts; pilot hub on Windows 11 x64, **LAN printers only**. | record D0; owner 2026-12-18 |
| U2 | Official Node binary renamed `pos-hub.exe` + esbuild bundle + natives + migrations + UI kit + client builds, in `app\<version>\`. | D1 |
| U3 | WinSW service running a launcher that only installers change; `NT SERVICE\PosHub` (LocalSystem fallback after S2); exit-code contract. | D2 |
| U4 | Inno Setup, per-machine; wrapper + launcher in Program Files, everything else in ProgramData; pilot unsigned. | D3 |
| U5 | Self-update in P2: cloud target, signed manifest, DB-copy self-test, quiet switch. | D4 |
| U6 | Fixed IPv4 by DHCP reservation, for the hub and every printer; mDNS later. | D6 |
| U7 | D53 nightly backup now; key card; CLI restore. | D7 |
| **U8** | **The nightly backup carries `branch_api_key` (encrypted with the backup key) so a restore is "the same hub on new hardware"; the backup key itself and `status_link_key` are never in a backup.** Needs the HPA M21 change row §4.3 H-2. | **owner 2026-12-18** |
| **U9** | **After a restore, every invoice series continues at `MAX(number) + 10 000`, and the fiscal worker waits for an admin's confirmation.** Needs the 05 change row §4.3 B-1. | **owner 2026-12-18** |
| **U10** | **Firewall: the hub ports are open on the Private and the Public profile, from the local subnet only.** | **owner 2026-12-18** |
| **U11** | **Windows Update active hours come from each restaurant's opening hours (installer page), not a fixed window.** | **owner 2026-12-18** |

### 1.5 Where this spec differs from the record (and why)
| # | Record says | This spec says | Why |
|---|---|---|---|
| S1 | Service runs `app\<v>\pos-hub.exe hub.mjs` | Service runs the launcher (A6a), changed only by installers | HA1-1, SR-2. |
| S2 | Rollback when the new build is not `ready` after 2 tries | Only if no event other than boot events was written after the switch (A17) | HA1-3, HA3-2. |
| S3 | Restore = DB file + replace-hub code | Restore = backup pair + key card; replace-hub stays in 06 (A24) | Hub setup accepts only `new_branch` (`setup/provision.ts:74`). |
| S4 | Key card printed at setup | Admin → Backup, sent straight to a LAN printer (A23) | No printer at setup; key must not reach SQLite (HA4-9). |
| S5 | Time check by `w32tm` | The hub's own clock against the cloud's `Date` header (A31) + boot sanity wait (A6c) | HA1-7, SR-3, HA4-8. |
| S6 | Self-update in the pilot | Part P2; the pilot updates with the installer | Schedule. |
| S7 | Linux `Restart=always`, `current` symlink | `Restart=on-failure`, `current.json` (both OSes) | One mechanism on both OSes (HA4-24). |

---

## §2. Existing architecture that must not change
- Boot sequence Foundation §5.8 steps 1–8, the clock guard (3a), the shutdown path `engine-host/snapshots.ts` `onSigterm` (dropped-line flush, **synchronous** snapshot, `stop()`, `exit`). Only where stop requests come from, and when they are listened for, changes (A5).
- **Honest change:** Foundation §5.8 "hub starts after `time-sync.target`" holds on Linux only. On Windows: the launcher's clock sanity wait (A6c), the clock guard (3a), and A31's restart when the hub's clock is found wrong.
- The hub's clock is fixed at boot (`lib/clock.ts:18–22`, D48): unchanged. A31 works with it, not around it.
- SQLite settings (`journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000`); migrations roll forward with checksums and refuse a DB ahead of the build (`db/migrate.ts:39`); pre-migration backups (`db/pre-migrate-backup.ts`).
- Config fields and their writers (HPA §3.10, M58), except the rows in §4.3; setup routes and responses; `/health` (fields may be added, none removed or changed).
- 03c printing: LAN transport, status reads, suspect recovery, `print_jobs` retention. Linux USB unchanged.
- 05 invoice numbering (`MAX+1` per series, `invoice_ref` unique), except §4.3 B-1.
- 09 release model: CI builds, a person decides, the box pulls; CI holds no signing or deploy secret.
- Dev and the QA kit keep `node --import tsx` from the checkout; `apps/hub/deploy/hub.service` and `ship-client.sh` stay for the kit only.

---

## §3. Domain rules

### 3.1 Host layer
- **A1** Every OS-specific behaviour is a member of `Host` (`apps/hub/src/host/types.ts`): `os`, `paths`, `fsyncDir`, `secureFile`, `onStop`, `nicKind`, `listOwnIPv4`, `hostChecks`, `findBackupVolume`, `usbPrinter`, `flushVolume`.
- **A2** In `apps/hub/src/**` (tests excluded), `process.platform`, `process.getuid`, `process.geteuid`, `process.getgid` appear only in `src/host/`; the root `eslint.config.js` `no-restricted-syntax` rule enforces it (HA4-25). The launcher (`src/launcher/`) has the same exemption.
- **A3** Tests build hubs with `FakeHost`. The Windows host's pure parts (adapter classification, path building, PowerShell output parsing) are unit-tested on Linux CI.
- **A3a** `win32.ts` runs system queries as `execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command', <constant>])`, 10 s timeout, output as JSON (`ConvertTo-Json`), never a string built from input; parsing reads property values, never display text.
- **A3b** (P-0) `host.usbPrinter` on Windows: `validAddress` → false; `SavePrinter` with `connection: 'usb'` on a Windows hub → `400 USB_NOT_SUPPORTED_ON_HOST`; the admin printer form hides "USB" on a Windows hub. Linux unchanged.

### 3.1a Bundle and file lookup (HA4-1)
- **A3c** Every file the hub reads from its own install goes through `appPath(rel)` (`src/lib/app-path.ts`): bundled = relative to the folder of `hub.mjs`; dev = relative to the repo. Call sites (checked on `ddda267`): `lib/boot.ts:59` (migrations → `appPath('db/migrations')`), `lib/ui-assets.ts:10` (→ `appPath('ui-kit')`), `lib/client-dist.ts:10–23` (→ `appPath('client/dist/<app>')`), `print/transport/usb.ts:17` and `print/routes.ts:46` (child file). No other `new URL(…, import.meta.url)` that leaves the module's own folder remains in `apps/hub/src` (lint rule, T0).
- **A3d** `tsx` is resolved only on the dev path, inside the function that forks the USB child, never at module load (`usb.ts:20`, `print/routes.ts:47` move). Bundled: fork `usb-child.mjs` with no `execArgv`.
- **A3e** No library module runs code because it is the entry file. The entry guards in `setup/issue-admin-bootstrap.ts:68–69` and `app-update/cli.ts:134–135` are removed. `src/cli.ts` is the only dispatcher (`run` default, `issue-admin-bootstrap`, `app-release`, `restore`, `print-key-card`; P2 adds `selftest`, `inspect-seq`, `record-update`); the dev scripts in `apps/hub/package.json` point at `src/bin/issue-admin-bootstrap.ts` and `src/bin/app-release.ts`, which call the exported functions.

### 3.2 Process contract
- **A4** Exit codes: `0` only after a stop request completed; `1` boot failed (config, port) or `stop()` failed; `3` restart requested (provisioning done, A31 clock restart, P2 switch / abort / rollback); **`4` the DB is ahead of this build** (`db/migrate.ts:39` caught in boot step 1a; the hub first writes `run/db-ahead.json { user_version }`). Anything else = crash.
- **A5** Stop request = any of: `SIGTERM` (Linux), `SIGINT` / `SIGBREAK` (Windows console Ctrl+C), IPC `{ type: 'stop' }` from the launcher, or IPC `disconnect` (the launcher is gone, HA4-6; same rule as `usb-child.ts:126`). `host.onStop` is installed **before** `boot()` (HA4-7 b): during boot a request sets a flag that `boot()` checks between steps; at the next step boundary it closes what it opened (DB, listeners) and exits `0` with no snapshot unless step 3 finished (then the normal path). After boot the first request runs `onSigterm`; every later request is ignored.
- **A6** The service wrapper restarts the launcher on any non-zero exit after 2 s, with no start limit (systemd `StartLimitIntervalSec=0`; WinSW `onfailure`, repetition confirmed by S2, else 10 listed `restart` actions); never after `0`.
- **A6a** **Launcher.** Installed by an installer at a fixed path with **its own Node binary**; nothing else changes it. Node builtins only (no native module, no DB). Subcommands: `run` (the service), `install <package dir>` (A6f). `run`:
  1. refuses to spawn while `run/restore-in-progress` exists (logs, exits `1`; A24);
  2. picks the build (A6b, A6g) and spawns `app/<v>/<node> app/<v>/hub.mjs run`, same env, `stdio: ['inherit','inherit','inherit','ipc']`;
  3. on its own SIGTERM / SIGINT / SIGBREAK sends one IPC `stop` and no OS signal (on Windows `child.kill()` is a hard kill); waits; exits with the child's code; child alive 25 s later → kill, exit `1`;
  4. uses `run/ready` (written by the hub at boot step 8: `version`, `pid`; deleted by the launcher before each spawn) as the ready marker;
  5. during a P2 update applies A17; otherwise relays the child's exit code, except `4` (A6g).
- **A6b** **Which build runs.** `app/current.json` = `{ version }`; `app/<v>/COMMITTED` = `{ at, seq }` (`seq` = 1 + the highest `seq` among existing markers; HA4-14). Both written only by `launcher install` (A6f) or, in P2, by the launcher at commit. A **runnable** build = its folder exists, `manifest.json` parses with `os` = this OS, and every file in its `files` list exists with the listed size (HA4-4). Order:
  1. during a P2 update (`update-state.json` `switching` / `booting_new`): the build A16 / A17 name;
  2. else `current.json`'s build, if runnable;
  3. else the runnable build whose `COMMITTED.seq` is highest (the **most recently** committed, so a person's downgrade survives a lost `current.json`); logs `error { msg: 'current_json_fallback', chosen }`; rewrites `current.json`;
  4. none → `error { msg: 'no_runnable_build' }`, exit `1`.
- **A6c** **Clock sanity wait.** Before the first spawn: wall time earlier than `max(run/last-stop, manifest.built_at)` → `warn { msg: 'clock_behind' }`, poll every 5 s up to 120 s, then spawn anyway. `run/last-stop` is written when the child exits `0`, only if `run/clock-ok` is younger than 24 h; else deleted (HA2-2).
- **A6d** **Launcher compatibility.** `manifest.json` carries `launcher_min`; the launcher writes `LAUNCHER_VERSION` to `run/launcher.json`. `launcher install` refuses a package whose `launcher_min` is higher (the installer then installs its own launcher first, I-2 / I-3 order).
- **A6e** **Folder cleanup** (one function, inside the launcher): delete an `app/<v>/` only if it is not named by `current.json`, not `from` / `to` of a non-final `update-state.json`, and not among the 2 most recently committed.
- **A6f** **`launcher install <package dir>`** (HA4-4) — the only code that writes app folders and pointers; both installers call it and check its exit code:
  1. refuse when `app/<version>/` exists with a different `commit` in its manifest, or when `<version>` = `current.json`'s version (HA4-3: never write into the running build);
  2. copy into `app/<version>.partial/`, fsync every file, check each file's size and SHA-256 against the package `manifest.json`;
  3. rename `.partial` → `app/<version>/`; write `COMMITTED`; write `current.json` (each temp + fsync + rename + `host.fsyncDir`);
  4. `host.flushVolume()` (Windows `Write-VolumeCache <drive>` through A3a; Linux `syncfs`);
  5. folder cleanup (A6e); delete stray `*.partial` folders.
  Exit `0` ok; `2` refused; `1` failed (nothing pointed at the new folder).
  `launcher install --activate <version>` (used by I-3's go-back): the version must be runnable and committed; writes only `current.json` (step 3's durable write) and step 4.
- **A6g** **DB ahead of the chosen build** (HA4-4 b). Child exits `4` → the launcher reads `run/db-ahead.json`; picks the most recently committed runnable build whose `manifest.migrations_count` ≥ `user_version`; none → exit `1` with `error { msg: 'no_build_for_db', user_version }`; found → `error { msg: 'db_ahead_fallback', chosen }`, rewrites `current.json`, spawns it.

### 3.3 Folder layout
```
Windows                                              Linux
C:\Program Files\PosHub\                             /usr/lib/pos-hub/
  pos-hub-service.exe (WinSW 2.12.0)  .xml             launcher/node  launcher/launcher.mjs
  launcher\pos-hub-launcher.exe  launcher\launcher.mjs /etc/systemd/system/pos-hub.service
                                                     /etc/systemd/system/media-posbackup.{mount,automount}
C:\ProgramData\PosHub\               (POS_HUB_HOME)  /var/lib/pos-hub/
  config.json                                        /etc/pos-hub/config.json (unchanged path)
  data\hub.sqlite (-wal, -shm)                       data/
  backups\                                           backups/
  logs\                                              (journald)
  app\<version>\  app\current.json                   app/<version>/  app/current.json
  run\ready last-stop clock-ok launcher.json         run/…
      db-ahead.json restored.json restore-in-progress
  updates\  update-state.json (P2)                   updates/  update-state.json (P2)
```
- **A7** `app\<version>\` holds only: `pos-hub.exe` (Linux `bin/node`), `hub.mjs`, `usb-child.mjs` (Linux), `node_modules\` with `better-sqlite3` and `@node-rs/argon2`, **`db\migrations\*.sql`, `ui-kit\` (the `.css` / `.woff2` files `ui-assets.ts` serves)**, `client\dist\`, `manifest.json` (+ `manifest.sig` from P2).
- **A7a** `manifest.json` = `{ version, build, commit, os, node, built_at, launcher_min, migrations_count, min_client_version, files: { <path>: { size, sha256 } } }` — in Part P already (A6b, A6f).
- **A8** ACL (Windows): `C:\ProgramData\PosHub` inheritance off; Full control SYSTEM, Administrators; Modify the service account; nothing for Users. Program Files default (not writable by the service account). Linux: `/var/lib/pos-hub` owner `poshub`, `0750`; `/usr/lib/pos-hub` root; `config.json` `0600` owner `poshub`. **Accepted risk:** the service account can modify `app\`, so code execution inside the hub can persist; the launcher is out of its reach.
- **A9** **Seed config** (HA4-2). When `config.json` is missing, the installer (I-2) and `install.sh` (I-4) write it — atomically, owner-only — with: `cloud_base_url` `https://pos.linecard.co` (product constant), `http_port` 3000, `data_dir` and `backup_dir` = the local `data` / `backups` folders, `min_client_version` from the package manifest, `maintenance_hour` 4, `cors_origins` default. An existing `config.json` is never rewritten by an installer. Installers never write `advertised_host` or `guest_network_cidrs` (M58). `POS_HUB_CONFIG` still wins when set. **`backup_dir` is the local folder on both hosts**; the USB copy goes only to A22's volume (§4.3 H-1).

### 3.4 Version identity (HA4-3)
- **A10** `build` = a positive integer; `version` = `0.<build>.0` (passes the cloud's `hub_version` regex). Part P: `package-hub.mjs <os> --build <n>` is required and `n` = `apps/hub/deploy/BUILD`, a one-line file bumped by the packaging commit (the packaging refuses a dirty tree and a `BUILD` not above the previous release tag). P2: `build` = `github.run_number` + the last Part P number. Injected at bundle time into `HUB_VERSION` (`lib/health.ts:6`), `HUB_BUILD`, `HUB_COMMIT`; dev keeps `0.0.0` and `build` 0, which `launcher install` refuses.

### 3.4a Quiet state
- **A15a** A **person event** = an event with `device_id <> 'hub' OR actor_id IS NOT NULL`. `last_person_event_at` = its `recorded_at`. Kept in memory by the engine host; at boot (HA4-13): `SELECT recorded_at FROM events WHERE branch_id = ? AND (device_id <> 'hub' OR actor_id IS NOT NULL) ORDER BY seq DESC LIMIT 1` (plan: `SEARCH events USING INDEX events_branch_seq (branch_id=?)`).
- **A15b** `quietState(now, facts) → { ok, reason: 'ok' | 'recent_activity' | 'day_open' | 'open_items', idle_minutes }`, pure, `src/lifecycle/quiet.ts`. `facts` (HA4-12) = `{ last_person_event_at, business_day_open, open_orders, open_shifts, local_hour, maintenance_hour }`; `open_orders` = orders with `billed_at IS NULL AND cancelled_at IS NULL AND carried_over = 0` (05's day-close predicate, `billing/lanes/day-close.ts` `UNBILLED`); `open_shifts` = 05's `shift_open` predicate (`OPEN_SHIFTS`). Rules, first failing wins:
  1. `idle_minutes` < 30 → `recent_activity`;
  2. no business day open → `ok` (a closed day may hold **carried** orders, 05 §6.24; they are parked overnight, so a closed day is quiet);
  3. `local_hour` ≠ `maintenance_hour` → `day_open`;
  4. `open_orders` > 0 or `open_shifts` > 0 → `open_items`;
  5. `ok`.
- **A15c** `/health` (non-guest, provisioned) carries `quiet: { ok, reason, idle_minutes }`; unprovisioned (`status: 'setup'`) has none.
- **A15d** "Idle n minutes" anywhere in this spec = `idle_minutes ≥ n`.
- **A15** P2's safe window = `quiet.ok`.

### 3.5 Update state machine (Part P2)
Unchanged from v0.4.2 §3.5 (A11–A18) except: A16's switch and A17's commit / rollback write pointers and markers through the launcher's own functions of A6f steps 3–5; A17's `inspect-seq` query is `SELECT MAX(seq) FROM events WHERE branch_id = ? AND event_type NOT IN ('HubStarted','ClockAlarm')`; a P2 rollback reuses A24c's fiscal hold. (The state diagram and A11–A18 text are carried in full into the P2 plan; they are not built in Part P.)
- **A11** `update-state.json` = `{ state, from, to, build, attempt, backup_file, backup_max_seq, reason, at }`.
- **A12** Target only forward; lower `build` only with a signed `rollback: true`; same `build`, other `commit` → refused.
- **A13** Download when idle 5 min or in `maintenance_hour`; SHA-256, ed25519 manifest signature (2 key slots), manifest bound to os / version / build / commit, `launcher_min`, every file hash.
- **A14** `selftest` = §5.8 steps 1–4 on a DB copy; no listen, no worker, no socket; 120 s.
- **A16** Freeze, re-check quiet, encrypted pre-update backup with `max_seq`, `current.json` → `to`, `booting_new`, exit `3`.
- **A17** Launcher: ready + alive 180 s → `COMMITTED`, `committed`; second exit before ready → restore only if no event other than `HubStarted` / `ClockAlarm` after `backup_max_seq`, else `failed_needs_human`.
- **A18** No automatic rollback after commit.

### 3.6 Nightly backup (D53)
- **A19** At `backup_time` — **Part P: `backup_time` = `maintenance_hour`** (D63's computed quiet hour and its admin pin are deferred, §4.3 F-4; HA4-16) — the hub writes, to `backups\` and, when found, to `<POSBACKUP>\pos-backups\`, a **pair**:
  - `pos-<branch_id>-<YYYYMMDD>.sqlite.enc`;
  - `pos-<branch_id>-<YYYYMMDD>.config.enc`: `provisioned` (incl. `branch_api_key`, U8), `advertised_host`, `guest_network_cidrs`, `cloud_base_url`, `http_port`, `public_status.enabled` / `port`. **Never** `backup_encryption_key` (it comes from the key card at restore) or `status_link_key` (M100; boot step 0 makes a new one on the restored hub).
  Both AES-256-GCM with `backup_encryption_key` (existing `encryptFile`, temp + fsync + rename).
- **A19a** **How** (HA4-15): the plaintext copy is made **through the writer connection** (`deps.db.backup()`, as `db/pre-migrate-backup.ts:22`, so writes during the copy do not restart it) into `data_dir\nightly-<date>.sqlite`, encrypted into each destination, then deleted. Plaintext never touches `backups\` or the USB volume.
- **A20** Verify each DB file: decrypt to `data_dir\nightly-verify-<date>.sqlite`, `PRAGMA integrity_check` = `ok`, `MAX(seq)` **≥** the live max seq at backup start; delete it. Keep the newest 7 **verified** pairs (those with a `BackupCompleted`) per destination.
- **A20a** Boot sweeps `data_dir\nightly-*.sqlite`, `data_dir\restore-*`, and `*.tmp` in both destinations (extends `deleteLeftoverPlaintext`, `db/pre-migrate-backup.ts:42–53`).
- **A21** One `BackupCompleted { destination: 'local' | 'usb', file, max_seq, bytes }` or `BackupFailed { destination, reason }` per destination per run (audit).
- **A22** `POSBACKUP` by volume label (`host.findBackupVolume()`: Windows `Get-Volume` JSON; Linux the automount at `/media/posbackup`, I-4); not found → `BackupFailed { destination: 'usb', reason: 'not_found' }`. RB-5: format the stick exFAT.
- **A22a** **Catch-up.** After boot step 8, newest local `BackupCompleted` older than 26 h → run when idle 5 min.
- **A23** **Key card** (HA4-9, HA4-26). Admin → Backup → "Print key card" → choose an active LAN receipt printer → `POST /admin/commands/print-key-card { printer_id }` (admin session, `manage-devices`). The hub renders the card (branch name, date, `backup_encryption_key` as Crockford base-32 groups + QR) and sends it **directly** over 03c's LAN transport with a status read before and after (as the test print does); nothing is written to `print_jobs` or any table. Success → `key_card_printed_at` in `config.json` (hub-written) and `200`; any failure → `409 KEY_CARD_NOT_PRINTED { reason }` and nothing stored. Until a success the admin home shows "Backup key card not printed".
- **A23a** **Accepted risk** (U8): the USB drive holds `branch_api_key`, readable only with the key card. RB-5: the key card lives away from the hub (owner's safe or password manager photo). A lost drive + card → re-register the branch (L-12; Q6).

### 3.6a Restore (D-3, D-4)
- **A24** `pos-hub restore <db.enc> <config.enc> --key <base32>` (Administrator on Windows, root on Linux; the **second** authority to issue an admin bootstrap besides M72's service user: physical access + the key card, §4.3 H-2):
  1. refuses while the hub port answers (`RESTORE_HUB_RUNNING`, exit 2);
  2. asks for `OLD HUB IS OFF` (exit 2 otherwise);
  3. decrypts both into `data_dir\restore-*.partial`; `integrity_check`; reads the DB's `user_version` and refuses when it is above this build's `migrations_count` (`RESTORE_BUILD_TOO_OLD`, exit 2) (HA4-17 b);
  4. writes `run/restore-in-progress` (the launcher will not spawn, A6a step 1);
  5. moves the DB into place: fsync the new file, then delete `hub.sqlite-wal` / `-shm`, then rename over `hub.sqlite` (HA4-17 a);
  6. writes `config.json`: the backup's fields + this machine's `data_dir`, `backup_dir`, `cors_origins`, `maintenance_hour`, `min_client_version` (from the seed config, A9) + `backup_encryption_key` from `--key`;
  7. in one transaction on the restored DB, `issueAdminBootstrap(tx, 'restore')`; prints the link and its 30 min expiry;
  8. writes `run/restored.json { backup_max_seq, backup_at }`;
  9. on Linux `chown`s every file it wrote to the owner of `data_dir` (HA4-18);
  10. deletes `run/restore-in-progress`; prints the old `advertised_host` and this machine's IPv4 addresses.
  A failure before step 10 leaves `restore-in-progress`: the service does not start until the CLI is run again and succeeds, or the marker is deleted by RB-7's abort step.
- **A24a** `pos-hub restore --pre-migrate <file>` (HA4-5): the same steps 1, 3–5, 9, 10 for a `pre-migrate-*.sqlite.enc` of this hub (same machine): no config file, no `OLD HUB IS OFF`, no bootstrap, no `restored.json`; key from this hub's `config.json`.
- **A24b** **First boot after a restore** (HA4-10): `run/restored.json` present → after boot step 4 the hub writes `HubRestored { source: 'usb', restored_max_seq, backup_at }`, sets the hub-written config flag `restore_hold: true`, deletes the marker. While `restore_hold` is true: the fiscal worker does not start; payments are refused with `409 RESTORE_HOLD`; admin home and Admin → Backup show "This hub was restored from a backup of <backup_at>. Invoices after that time may already be with the tax authority." with a **Confirm** button (admin, `manage-devices`).
- **A24c** **Confirm** → `POST /admin/commands/confirm-restore` → in one writer transaction 05's `AdvanceInvoiceNumbers { reason: 'restore' }` (§4.3 B-1: every series continues at `MAX(number) + 10 000`, U9), then `restore_hold` removed, fiscal worker started. RB-7 then asks the developer to reset the branch's owner view in the cloud admin (07: a restored hub's lower `hub_seq` makes the cloud answer `reset_required`, `apps/cloud/src/modules/owner-view/ingest.ts:150–154`).
- **A24d** RB-7 first asks whether the old disk is readable: if yes, copy its whole `ProgramData\PosHub` (Linux `/var/lib/pos-hub` + `/etc/pos-hub`) onto the new PC instead of A24 — nothing is lost and no hold is needed (Foundation §5.10 source (a)).

### 3.7 Network address
- **A25** Every 10 min with the host checks (not only at boot; HA4-19), a provisioned hub whose `advertised_host` is not in `host.listOwnIPv4()` fails host check `advertised_host`; after two failures in a row it logs `error { msg: 'advertised_host_missing' }` and shows an admin banner. It never rewrites the config (M58).
- **A25a** `POST /setup/provision`'s M58 check reads `host.listOwnIPv4()` at request time, not the boot-time list (`setup/provision.ts:162`, `lib/boot.ts:419`).
- **A26** Setup tiles use `host.nicKind`: Windows `Get-NetAdapter` (`Virtual` hidden; `PhysicalMediaType` `802.3` → cable, `Native 802.11` / `Wireless LAN` → wifi), Linux unchanged.
- **A26a** Every LAN printer needs a fixed IPv4. Host check `printers_reachable`: answered → green; unknown status (`printer_runtime.supports_status` NULL) → amber; failed → red, naming the printer.

### 3.8 Host checks
- **A30** `host.hostChecks()` → `[{ id, ok, level: 'green'|'amber'|'red', detail }]` for `clock_skew`, `firewall_rule`, `network_private` (amber only, U10), `cable_link`, `backup_volume`, `pending_reboot` (detail names the next allowed restart window, U11), `third_party_av`, `advertised_host`, `key_card`, `printers_reachable`. On `/setup` and admin home; never blocks; at boot and every 10 min.
- **A31** **Clock** (HA4-8). Each config poll compares **`deps.clock.branchNow()`** with the response's `Date` header, and the OS wall clock with it separately. Hub clock within 60 s → green, writes `run/clock-ok`. Hub clock off ≥ 60 s while the OS clock is right → red "restart needed", no `clock-ok`, and the hub exits `3` the next time `quietState().ok` holds (the launcher restarts it; the new boot reads the corrected OS clock). Both off → red "Windows time is wrong".

---

## §4. Contracts

### 4.1 Consumes
- Cloud `GET /v1/sync/config` (`sync/config-client.ts`): its `Date` header (A31). P2: `hub_target`.

### 4.2 Exposes
- `/health` (non-guest) adds: `hub_version`, `hub_build`, `hub_os`, `quiet` (provisioned only), `host_checks`, `last_backup { local_at, usb_at }`, `restore_hold`. P2 adds `update { state, to }`.
- `POST /admin/commands/print-key-card` (A23), `POST /admin/commands/confirm-restore` (A24c). P2: `GET /admin/support-bundle`; poll query `hub_version`, `hub_os`, `update_state`, `last_backup_at`, `checks_failed`.

### 4.3 Changes to other specs (task 0; each needs the owner's approval where marked)
| Row | Spec | Change |
|---|---|---|
| F-1 | Foundation §1; CLAUDE.md | "Hub deployment": Windows 11 service (WinSW) or systemd, running the launcher; bundled Node; no Docker. |
| F-2 | Foundation §5.8 | Checklist split Linux / Windows (§7.7); "systemd triggers hub process" → "the service starts the launcher"; `time-sync.target` Linux only, Windows uses A6c + A31; D53 built by 10 (A19–A22a). |
| F-3 | Foundation §5.10 | Pilot restore = A24 / A24d; replace-hub stays in 06; step 7 payload in the pilot = `{ source, restored_max_seq, backup_at }` (no cloud tail). |
| F-4 | Foundation D63 | Pilot: `backup_time` = `maintenance_hour`; the computed quiet hour and the admin pin come later (HA4-16). |
| H-1 | 00 HPA §3.10, M85, `/health` | Installers write the seed config (A9); `backup_dir` = the local backups folder on both hosts (the §3.10 example's `/media/POSBACKUP` becomes A22's volume); tiles A26; live address list A25a; health fields §4.2; hub-written `key_card_printed_at`, `restore_hold`. |
| **H-2** | 00 HPA M21, §3.10 last paragraph, M72 | **Owner 2026-12-18 (U8):** "The branch API key never reaches SQLite; it reaches the nightly backup only inside the AES-GCM `config.enc` of 10 A19. The backup key and `status_link_key` never reach SQLite or a backup." M72: a second bootstrap authority, `pos-hub restore` as Administrator / root (A24 step 7). |
| P-0 | 03c §3.2 | A Windows hub refuses `usb` printers (A3b) until L-9. |
| P-1 | 03c §3.7 | New hub-internal call "send a rendered document to a LAN printer now, with status before and after, nothing stored" (A23); used only by the key card. |
| **B-1** | 05 invoice numbering | **Owner 2026-12-18 (U9):** a command `AdvanceInvoiceNumbers { reason }` (05 defines the event and its projection) after which every series' next number is `MAX(number) + 10 000`; `invoice_ref` stays unique. 05 also defines `409 RESTORE_HOLD` on payments while `restore_hold` (A24b). |
| O-1 | 07 / RB-7 | A restore needs an owner-view reset in the cloud admin (A24c); no code change. |
| E-1 | Foundation §4.1 | Audit events `BackupCompleted`, `BackupFailed`, `HubRestored`, `HubUpdated`, `HubUpdateRolledBack` (§5). |

---

## §5. Data model
- **No hub migration.** Pointer, marker and run files are files: the launcher reads them without the DB.
- `config.json` gains hub-written optional `key_card_printed_at` (Unix ms) and `restore_hold` (boolean).
- **Events** (audit, v1, `packages/events`): `BackupCompleted { destination, file, max_seq, bytes }`, `BackupFailed { destination, reason }`, `HubRestored { source: 'usb', restored_max_seq, backup_at }`, `HubUpdated { from, to, build }`, `HubUpdateRolledBack { from, to, reason }`. 05's `AdvanceInvoiceNumbers` event is 05's (B-1).
- P2 cloud tables `branch_hub_target`, `branch_hub_status` as v0.4.2 §5.

---

## §6P. Code changes — pilot (Part P)

#### 6.1 Host layer (H-1…H-3)
`src/host/` `types.ts`, `index.ts`, `linux.ts`, `win32.ts`, `win32-ps.ts`, `fake.ts`. Call sites (checked on `ddda267`): `main.ts` (stop, before boot), `config/write.ts` (`fsyncDir`, `secureFile`), `config/schema.ts` (default path), `lib/net.ts` (`nicKind`, `listOwnIPv4`), `lib/boot.ts:419` (no boot-time address list for M58), `setup/provision.ts:162`, `print/commands/printer.ts` (A3b), `setup/issue-admin-bootstrap.ts:74` (`process.getuid` → host), `app-update/cli.ts` (config path). Lint rule A2.

#### 6.2 Bundle (B-1…B-3, B-6)
`src/lib/app-path.ts` + the A3c call sites; A3d; A3e (`src/cli.ts`, `src/bin/*.ts`, `apps/hub/package.json` scripts). `apps/hub/build.mjs` (esbuild): `src/cli.ts` → `hub.mjs`, `src/launcher/main.ts` → `launcher.mjs`, `usb-child.ts` → `usb-child.mjs`; `platform node`, `format esm`, `target node22`, `external ['better-sqlite3','@node-rs/argon2']`, a `createRequire` banner, `define` for A10. `apps/hub/package-hub.mjs <os> --build <n>`: target-OS Node binary (checked against nodejs.org `SHASUMS256.txt`), prebuilt natives for that OS and Node (`prebuild-install --platform --arch --target`; `npm install --os --cpu`), `db/migrations`, `ui-kit`, client builds, `manifest.json` (A7a) → `dist/pos-hub-<version>-<os>-x64/`.
**T0** (gate, Linux, task 5): `build.mjs` + `package-hub.mjs linux --build 1` into a temp folder **outside the checkout**; `bin/node hub.mjs run` with a throwaway unprovisioned config → `/health` `status: 'setup'`, `/setup` 200, one `/ui/…` kit file 200; importing `hub.mjs` with `argv[1] = hub.mjs` writes no bootstrap token; `launcher install` on that folder → `current.json`, `COMMITTED`.

#### 6.3 Process contract and launcher (H-4…H-6)
`main.ts`: `host.onStop` before `boot()` (A5); boot checks the stop flag between steps; exit `4` path. `setup/provision.ts`: `exit(0)` → `exit(3)`. Boot step 8 writes `run/ready`. `src/launcher/` (`main.ts`, `choose.ts`, `install.ts`, `clock.ts`): A6a–A6g; imports only Node builtins.

#### 6.4 Service and installers (I-1…I-4)
`apps/hub/deploy/windows/pos-hub-service.xml` (WinSW 2.12.0, `winsw.sha256`): `executable %ProgramFiles%\PosHub\launcher\pos-hub-launcher.exe`, `arguments "…\launcher.mjs" run`, `env POS_HUB_HOME=%ProgramData%\PosHub`, `onfailure restart 2 sec`, `resetfailure 1 hour`, `stoptimeout 30 sec`, **`preshutdown true`, `preshutdownTimeout 30 sec`** (HA4-7 a; S2 confirms), log roll-by-size 10 MB × 8 in `logs\`, `startmode Automatic`, `serviceaccount NT SERVICE\PosHub` (or LocalSystem after S2).
`apps/hub/deploy/windows/PosHubSetup.iss` (Inno Setup, per-machine, fixed `AppId`), built on the pilot box until P2:
1. Checks: Windows 10/11 x64 (10 → "no longer supported by Microsoft"), RAM ≥ 4 GB, ≥ 20 GB free, SSD (warning).
2. **Wizard page "Opening hours"** (U11): opens at / closes at; stored in the installer's settings; active hours = the open period, capped at 18 h ending at closing time; shown again by "Change settings" (installer repair mode).
3. **Must succeed or abort:** WinSW + XML + launcher (own Node copy) to Program Files; seed `config.json` when missing (A9); ACL (A8); **`launcher install <package>`** (A6f; its exit code decides); service registration; firewall rule from the config's ports (`http_port`, and `public_status.port` when enabled): `netsh advfirewall firewall add rule name="POS Hub" dir=in action=allow protocol=TCP localport=<ports> profile=private,public remoteip=localsubnet` (U10).
4. **Best-effort, logged to `logs\install.log`, shown on the last page:** network → Private (asks; amber only); `powercfg` standby 0, hibernate off (Fast Startup off), USB selective suspend off, disk timeout 0; active hours (step 2); Defender exclusion `data\`, `backups\`; time zone (wizard choice, default the PC's); Windows Time automatic + resync.
5. Starts the service; opens `http://localhost:<port>/setup`.
**I-3 upgrade** (same installer on an installed PC; the only update path until P2):
1. `GET http://127.0.0.1:<port>/health` (5 s): `status: 'setup'` → continue (HA4-21 c); `quiet.ok` → continue; not quiet → "The restaurant is working (<reason>, last activity <n> min ago). Install anyway?" (default **No**); no answer → read the last `bootStep` line in `logs\`: booting → wait up to 120 s and ask again; service stopped or crash-looping → "The hub is not answering. Install anyway?" (default **Yes**) (HA4-21 a).
2. Stop the service; wait for `SERVICE_STOPPED` **and** for the PIDs in `run/ready` / `run/launcher.json` to exit, up to 60 s, else abort with nothing changed (HA4-21 b).
3. Replace the launcher if the package needs a newer one (A6d); `launcher install <package>` (A6f).
4. Start; poll `/health` up to 120 s for `status` `ready` (or `setup`) **and** `hub_version` = the new version (HA4-5).
5. Fail → "The new version did not start. Go back to <old>?" (default **Yes**): stop, `current.json` → old (it stays committed; through `launcher install --activate <old version>`, same durable writes), and if the log shows boot step 1a done with a pre-migration backup for this pair, `pos-hub restore --pre-migrate <file>` (A24a); start; same check. RB-5 writes this down.
Uninstall: stop + delete service, remove firewall rule and Program Files; ProgramData kept unless "Delete restaurant data" is ticked (default off) and confirmed again.
**I-4 Linux** `apps/hub/deploy/linux/install.sh <package dir>`: user `poshub`; launcher to `/usr/lib/pos-hub/launcher/`; seed config (A9); `launcher install` (A6f) as `poshub`; the unit `pos-hub.service`: `User=poshub`, `Environment=POS_HUB_CONFIG=/etc/pos-hub/config.json`, `Environment=POS_HUB_HOME=/var/lib/pos-hub`, `ExecStart=/usr/lib/pos-hub/launcher/node /usr/lib/pos-hub/launcher/launcher.mjs run`, `Restart=on-failure`, `RestartSec=2`, `KillMode=control-group`, `TimeoutStopSec=30`, `[Unit] StartLimitIntervalSec=0`, `After=network-online.target time-sync.target`, `Wants=network-online.target time-sync.target` (HA4-18); `media-posbackup.mount` + `.automount` for `LABEL=POSBACKUP` at `/media/posbackup`, `nofail`, `uid=poshub` (HA4-27). Upgrade: the same post-check and go-back as I-3 steps 4–5.

#### 6.5 Backup, key card, restore (D-1…D-4)
`src/backup/nightly.ts` (A19–A22a), `src/backup/key-card.ts` + `print/transport/lan.ts` direct-send helper (A23, §4.3 P-1), `src/backup/restore.ts` (A24, A24a), boot hook for A24b, `POST /admin/commands/confirm-restore` (A24c; calls 05's `AdvanceInvoiceNumbers`, built by 05 under row B-1).

#### 6.6 Setup, host checks, quiet (S-1, S-2, Q-1)
A25–A26a, A30, A31 (setup page panel, admin home, `sync/config-client.ts` `Date` header); `src/lifecycle/quiet.ts` + last person event in `engine-host` + `/health.quiet`.

#### 6.7 Events E-1; P-0
Five v1 events, schemas, registry, audit map; A3b.

## §6P2. Code changes — after the pilot (Part P2)
As v0.4.2 §6P2 (release workflow with T0 on both OSes, signing, updater, support bundle, cloud target and status), with A6f's functions for every pointer write and A17's query from §3.5.

---

## §6L. Later
| Item | Rule |
|---|---|
| L-1 tray | Tauri app on the hub PC, only `http://localhost:<port>`; Open admin, Support bundle, Restart. Signed (L-5). |
| L-2 mDNS | `pos-hub.local` on the cable adapter; M45 allowlist; QR codes keep the IP. |
| L-3 cloud backup | Nightly pair uploaded by presigned URL; key escrowed under a KMS key. |
| L-4 restore UI | `/setup` "Restore from backup" with the checks of A24. |
| L-5 signing | OV code-signing certificate; installer, WinSW, uninstaller, tray. |
| L-6 support session | Outbound WSS after owner approval, ≤ 60 min; replaces AnyDesk. |
| L-7 owner health | Owner app screen from `branch_hub_status`. |
| L-8 rings, update now | `hub_target` per ring; "Update now" skips only the `maintenance_hour` rule of A15b (rule 3) after a confirm, never the idle rule. |
| L-9 Windows USB | v0.2 A27–A29 (`usbprint.sys` device interface via `koffi`, same IPC as `usb-child.ts`), spike S1 first; WinUSB / serial fallbacks. Before the first customer with USB printers. |
| L-10 watchdog | Launcher pings `/health` every 30 s; 6 misses → kill + respawn. |
| L-11 wrapper, SEA | Own Rust/Go wrapper; Node SEA. |
| L-12 replace-hub | 06: replace-hub registration with key rotation; stolen-hub case. |
| **L-13 cloud restore** | **Owner goal (2026-12-18): if the hub PC is destroyed, a person installs the hub software on any PC, signs in, and the hub comes back from the cloud with its data and identity — no USB, no key card.** Needs 06's continuous event sync to the cloud, replace-hub (L-12) and key escrow (L-3). A24 stays as the offline fallback. |

---

## §7. Cross-cutting

### 7.1 Schedule (hub local time)
| Job | When |
|---|---|
| Nightly backup | `maintenance_hour` (Part P, F-4) + catch-up when idle 5 min after 26 h |
| Retention sweeper | `maintenance_hour` (existing) |
| A31 clock restart | next `quiet.ok` |
| Windows Update restarts | outside active hours = the restaurant's closed period (U11) |

### 7.2 Security
Launcher and wrapper not writable by the service account (A8); the launcher's Node changes only with an installer. Keys: H-2. The key card never reaches SQLite (A23). PowerShell commands are constants (A3a). Pilot: AnyDesk on the hub with unattended access, strong password and 2FA; removed when L-6 exists.

### 7.3 Logs
Windows: WinSW roll-by-size in `logs\` (launcher + hub). Linux: journald. The launcher logs each spawn, exit, clock wait, fallback and install step.

### 7.4 External failures
| Failure | Behaviour |
|---|---|
| Power cut mid-write | WAL + FULL; §5.8. |
| Power cut during `launcher install` | Before step 3: only `.partial` exists, never picked, swept. After: the new folder is complete and verified (A6f step 2); pointers are atomic; volume flushed (step 4). If NTFS still brings back the old `current.json` after the new build migrated: exit `4` → A6g. |
| Broken build installed (Part P) | I-3 step 4 detects it; step 5 goes back (with A24a when migrated). |
| Launcher dies | Hub gets IPC `disconnect` → clean stop (A5); the wrapper restarts the launcher; no second hub beside an orphan. |
| Windows shutdown / Update restart | Pre-shutdown 30 s (S2 confirms); synchronous snapshot first in any case. |
| RTC wrong, no internet | A6c ≤ 120 s; clock guard 3a; A31 restarts at the next quiet time once Windows has the right time. |
| NTFS disk check after a power cut | Before services; not counted in L2's 90 s. |
| Network classified Public (new router) | Hub stays reachable from the local subnet (U10); `network_private` amber. |
| `POSBACKUP` missing | `BackupFailed usb not_found`; local pair made; host check red. |
| LAN printer IP changed | 03c `printer_problem`; `printers_reachable` red. |
| Power cut during a restore | `restore-in-progress` keeps the service down until RB-7 finishes or aborts it. |

### 7.5 Env vars
`POS_HUB_HOME` (new), `POS_HUB_CONFIG` (existing, wins).

### 7.6 Repo layout (new)
```
apps/hub/build.mjs  apps/hub/package-hub.mjs  apps/hub/deploy/BUILD
apps/hub/src/cli.ts  apps/hub/src/bin/{issue-admin-bootstrap,app-release}.ts  apps/hub/src/lib/app-path.ts
apps/hub/src/launcher/  main.ts choose.ts install.ts clock.ts
apps/hub/src/host/      types.ts index.ts linux.ts win32.ts win32-ps.ts fake.ts
apps/hub/src/lifecycle/ quiet.ts
apps/hub/src/backup/    nightly.ts key-card.ts restore.ts
apps/hub/deploy/windows/ pos-hub-service.xml PosHubSetup.iss winsw.sha256
apps/hub/deploy/linux/   pos-hub.service media-posbackup.mount media-posbackup.automount install.sh
docs/runbooks/hub-install.md  hub-restore.md
```

### 7.7 Installation checklist (Windows hub)
BIOS: power on after AC loss, SSD, RTC battery checked. Genuine Windows 11 x64. Installer last page: all "must" steps green. Opening hours entered. Router: DHCP reservation for the hub and a fixed IP for every printer. Hub on cable. Each printer's test print proves status. `POSBACKUP` stick (exFAT) plugged in. Hub, router, printers on a UPS. Key card printed and stored away from the hub. Pilot: AnyDesk unattended access.

---

## §8. Client contract
Admin (hub-served): host-check panel (also on `/setup`), Backup section (last local / USB backup, "Print key card" with printer choice, restore banner + Confirm), version line; LAN-only printer form on a Windows hub. English + Urdu (keys in `docs/design/handoff/00/urdu-todo.md`).

## §9. Error catalogue additions
`USB_NOT_SUPPORTED_ON_HOST` (400), `KEY_CARD_NOT_PRINTED` (409, `{ reason }`), `RESTORE_HOLD` (409, defined by 05 row B-1), CLI-only exits: `RESTORE_HUB_RUNNING`, `RESTORE_BUILD_TOO_OLD` (exit 2).

---

## §10. Tests

### 10.1 Automated (gate, Linux) — Part P
| # | Test | Covers |
|---|---|---|
| T0 | Packaged folder outside the checkout starts, serves `/setup` and the UI kit, issues no bootstrap token on import; `launcher install` works on it | A3c–A3e, A7, A6f |
| T1 | `FakeHost` drives `config/write`; the Windows variant never opens the folder | H-2 |
| T2 | `Get-NetAdapter` fixtures → kinds | A26 |
| T3 | Windows host refuses `usb` printers | A3b |
| T4 | Lint rule fails on planted `process.platform` and `process.getuid` | A2 |
| T5 | Signals, IPC `stop`, IPC `disconnect` → snapshot → exit 0; second request ignored; stop during boot step 3 → exit 0, no listen | A4, A5 |
| T6 | Provisioning exits 3 | A4 |
| T7 | Launcher with a fake child: relays codes; one IPC `stop`, no OS signal; kill after 25 s; `ready` marker; refuses while `restore-in-progress`; killing the launcher stops the child cleanly | A6a, A5 |
| T8 | Clock sanity wait; `last-stop` only with fresh `clock-ok` | A6c |
| T9 | Build choice on both layouts: missing / corrupt `current.json` → most recently committed; a downgrade survives; incomplete file list → not runnable; same version + other commit → install refused; install never writes into the current build; nothing runnable → exit 1; exit 4 → the most recently committed build whose `migrations_count` ≥ the DB's `user_version`; `--activate` refuses an uncommitted build | A6b, A6f, A6g |
| T13 | Nightly backup: pair, through the writer connection, plaintext only in `data_dir`, verify `≥`, 7 verified kept, events, USB missing, catch-up, boot sweep | A19–A22a |
| T14 | Restore: pair back; refusals (port, `OLD HUB IS OFF`, build too old); power cut after each step → service held or complete; Linux ownership; bootstrap token in the restored DB; `--pre-migrate` path | A24, A24a |
| T15r | First boot after restore: `HubRestored` once, fiscal worker held, payments `409 RESTORE_HOLD`, Confirm → numbers advanced, hold off | A24b, A24c |
| T17 | Clock: hub clock vs `Date`; OS clock fixed later → red "restart needed", exit 3 at next quiet | A31 |
| T18 | `printers_reachable` green / amber / red | A26a |
| T21 | `quietState` truth table; device-made null-actor event resets idle, hub tick does not; closed day with a carried order → ok; boot query plan uses `events_branch_seq` | A15a–A15d |
| T22 | Folder cleanup keeps current, in-progress, 2 most recently committed | A6e |
| T23 | Key card: direct send; no `print_jobs` row; failure → 409, nothing stored | A23 |
| T24 | Seed config written only when missing; never `advertised_host`; firewall ports read from it | A9 |

### 10.1a Automated — Part P2
T10, T10a, T11, T12, T16, T20 as v0.4.2, with A17's query including `branch_id`.

### 10.3 Live checks (pilot mini PC, Windows 11, pilot LAN printers)
| # | Check |
|---|---|
| L1 | Install on a PC with no `C:\ProgramData\PosHub`; all "must" steps green; `/setup` answers |
| L2 | Reboot → `ready` ≤ 90 s, nobody logged in (no disk check pending) |
| L3 | Pull the plug with open orders → back, nothing lost, reprints marked |
| L4 | Windows Update restart happens in the closed period from the opening-hours page |
| L5 | Stop the service → one snapshot line, exit 0, no restart |
| L5a | With open orders, Start → Restart → snapshot line and exit 0 in the log before power-off; replay from that snapshot after boot |
| L5b | Kill the launcher in Task Manager → hub logs a clean stop; service back with one hub |
| L6 | LAN printers: test print proves status; paper-out → suspect reprint |
| L7 | Offline, clock set back 2 days, restart → A6c wait; online → `clock_skew` red "restart needed"; after the next quiet restart green and new events carry the right time |
| L11 | Nightly backup to USB; restore on a second PC with the key card; hold + Confirm; invoice numbers jump; owner view reset; tablets reconnect after moving the DHCP reservation |
| L12 | Uninstall keeps data; reinstall picks it up |
| L13 | Upgrade while a day is open → warning; at closing → new build runs; install a build that throws at import → go-back offered → old build runs, data intact; delete `current.json` → most recently committed runs |
| L14 | Tablets, KDS, printers reconnect after every restart above |
| L15 | Reset the router (new network) → tablets reach the hub within 2 min |
P2 adds L8–L10a as v0.4.2.

### 10.4 Acceptance (record → test)
| Record | Tests |
|---|---|
| D0 host layer | T1–T4 |
| D1 packaging | T0, L1, L13 |
| D2 service | T5–T9, L2, L5–L5b |
| D3 installer | T24, L1, L12, L13 |
| D5 hardening | L1, L4, L15, T17 |
| D6 network | T2, T18, L11, L15 |
| D7 data | T13, T14, T15r, T23, L3, L11 |
| D8 first run | L1 |
| D4, D9 (P2) | P2 tests |

---

## §11. Build order and sizes — the `apps/hub` change list
**S** ≤ 1 day, **M** 2–3 days, **L** 4–5 days (one developer with AI tools). One task per commit, TDD.

**Part P (pilot) — ≈ 33 days**
| # | Task | Size |
|---|---|---|
| 0 | §4.3 rows (owner approves H-2, B-1); CLAUDE.md | S |
| 1 | Spikes S2 + S3 on the mini PC (list below) | S |
| 2 | Host layer + `FakeHost` + lint rule (H-1, H-3) | M |
| 3 | Call sites behind the host (H-2) + P-0 | S |
| 4 | Stop requests before boot, IPC, exit codes 3 / 4 (H-4, H-5) | M |
| 5 | `appPath`, entry guards out, bundle, `package-hub.mjs`, build number, **T0** (B-1…B-3, B-6) | M |
| 6 | Launcher: run, choose, install, clock wait, DB-ahead fallback (H-6) | L |
| 7 | Events E-1 | S |
| 8 | Nightly backup + catch-up (D-1) | M |
| 9 | Key card direct send (D-2, P-K) | S |
| 10 | Restore CLI + `--pre-migrate` + first boot hold (D-3, D-4); 05's `AdvanceInvoiceNumbers` lands in 05 under row B-1 | M |
| 11 | WinSW config + Inno installer + I-3 post-check / go-back + uninstall (I-1…I-3) | L |
| 12 | Linux install script + unit + automount (I-4) | S |
| 13 | Setup tiles, live addresses, host checks, clock restart, quiet state (S-1, S-2, Q-1) | M |
| 14 | Runbooks RB-5, RB-7 | S |
| 15 | Live checks L1–L15 | M |

**Spike list (task 1)** — S2 as `NT SERVICE\PosHub`: bind the port, write ProgramData, reach the cloud; WinSW restarts on exit 3 / 4 and repeats; never after 0; IPC `stop` stops the hub; whether console Ctrl+C also arrives (record); `<preshutdown>` honoured on Restart and on a Windows Update restart, and how long it is; WinSW stop order (record); each `hostChecks()` query returns a value; write + fsync + rename on exFAT and NTFS `POSBACKUP` sticks; DHCP lease time after service start; how long Windows Time takes to step a wrong clock. S3: the Windows folder packaged on Linux loads both natives under the service account; `Write-VolumeCache` runs as Administrator. Report → `docs/plans/10-spikes.md`.

**Part P2 ≈ 15 days; Part L: L-9 ≈ 6 days before the first customer with USB printers.**

---

## §12. Definition of Done, questions

### 12.1 Definition of Done (Part P)
T0–T9, T13, T14, T15r, T17, T18, T21–T24 green in the gate; L1–L15 done on the pilot box with dates in RB-5; §4.3 rows approved (H-2 and B-1 by the owner); RB-5, RB-7 merged; key card printed and stored.

### 12.3 Open questions (default = what this spec builds)
| # | Question | Default |
|---|---|---|
| Q3 | Cloud backup upload before L-13? | Later (L-3) |
| Q4 | AnyDesk on the pilot hub? | Yes, until L-6 |
| Q6 | Stolen hub before 06? | Developer re-registers the branch and restores from USB |
| Q7 | Pilot LAN printer models? | Owner buys; the test print gate decides |
Answered 2026-12-18: Q1 (Windows), Q2 (self-update in P2), Q5 (time zone: wizard), U8–U11.

### 12.4 Deferred until needed
Node 24 (09); ARM mini PCs; Windows Server; multiple hubs per branch; a print agent on the cashier PC; cloud-side detection of two hubs with one key (06); D63's computed backup hour.

### 12.5 Closure
Runs 1–3 and the v0.2 / v0.4 self-reviews: as recorded in v0.4.2 §12.5 (git history of this file).

**Hostile run 4** (`10_Hub_Appliance_v0.4.2_hostile_run4.md`, REQUEST CHANGES — 1 / 10 / 11 / 5):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA4-1 | Blocker | Migrations + UI kit in the bundle; `appPath`; `tsx` dev-only; entry guards out; T0 in Part P | A3c–A3e, A7, §6.2, T0 |
| HA4-2 | Major | Seed config by both installers; firewall ports from it; local `backup_dir` | A9, I-2 step 3, I-4, H-1, T24, L1 |
| HA4-3 | Major | Required build number from `deploy/BUILD`; never write into the running build | A10, A6f step 1, T9 |
| HA4-4 | Major | `launcher install` does every write durably; file list check; exit 4 + DB-ahead fallback | A6b, A6f, A6g, A7a, T9 |
| HA4-5 | Major | I-3 post-check and go-back; `restore --pre-migrate` | I-3 steps 4–5, A24a, L13 |
| HA4-6 | Major | IPC `disconnect` = stop | A5, T7, L5b |
| HA4-7 | Major | Pre-shutdown in the XML; stop listened for before boot | I-1, A5, T5, L5a, S2 |
| HA4-8 | Major | Clock check on `branchNow`; restart at next quiet | A31, T17, L7 |
| HA4-9 | Major | H-2 row (owner); backup key and `status_link_key` out of the backup; key card sent directly, never stored | U8, A19, A23, H-2, P-1, T23 |
| HA4-10 | Major | `restored.json`, `HubRestored`, fiscal hold, invoice numbers +10 000 (owner), owner-view reset | U9, A24b, A24c, B-1, O-1, E-1, T15r, L11 |
| HA4-11 | Major | Rule on Private + Public, local subnet (owner) | U10, I-2, L15 |
| HA4-12 | Minor | Rule 2's reason; `open_orders` excludes carried; sources named | A15b, T21 |
| HA4-13 | Minor | `branch_id` in the boot query; plan asserted | A15a, T21 |
| HA4-14 | Minor | `COMMITTED.seq`; most recently committed wins | A6b, A6e, T9 |
| HA4-15 | Minor | Writer-connection copy, plaintext in `data_dir`, verify `≥`, sweeps, prune verified only | A19a, A20, A20a, T13 |
| HA4-16 | Minor | D63 deferred, Foundation row | A19, F-4 |
| HA4-17 | Minor | Restore order + in-progress marker; build-too-old; old-disk path; temp sweep | A24, A24d, A20a, T14 |
| HA4-18 | Minor | Linux chown; unit user, env, network-online | A24 step 9, I-4 |
| HA4-19 | Minor | Live address list; A25 every 10 min, twice | A25, A25a |
| HA4-20 | Minor | Active hours from opening hours (owner) | U11, I-2 step 2, L4 |
| HA4-21 | Minor | I-3: boot-aware no-answer, wait for PIDs, setup status | I-3 steps 1–2 |
| HA4-22 | Minor | S2 list extended; exFAT | §11 spike list, A22 |
| HA4-23 | Nit | Cross-references fixed (T7/T9, L-8, §10.4) | §6L, §10 |
| HA4-24 | Nit | Record fixed; S7 added | §1.5, record |
| HA4-25 | Nit | Lint covers `getuid` family; second bootstrap authority in H-2 | A2, H-2 |
| HA4-26 | Nit | Moot: direct send gives the answer at once | A23 |
| HA4-27 | Nit | Linux automount unit | I-4, A22 |

**Conclusion (v0.5):** every run-4 finding has a fix in the text. Two rows need the owner's formal approval in the other specs (H-2 on HPA, B-1 on 05). Ready for hostile run 5 in a fresh session.
