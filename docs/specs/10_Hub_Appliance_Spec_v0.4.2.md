# 10 Hub Appliance — Module Spec v0.4.2 (FOR OWNER APPROVAL)

| | |
|---|---|
| Doc | Module spec (Module mode, 12 sections), **v0.4.2** — for owner approval. Hostile runs 1, 2 and 3 folded in (§12.5). |
| Source | Decision record `docs/design/deploy/hub-appliance-decision.md` (2026-12-18, D0–D10). Where this spec and the record differ, this spec wins and says why (§1.5). |
| Depends on | Foundation v1.20 (§5.8, §5.10, D53, D63); 00 Hub Platform & Access v1.21 (M45, M58, M72, M85, §3.10, §7.13; v1.21 HP-2 Hub console and HP-4 loopback `GET /` → `/admin` change nothing here); 03c Printing v1.0.36 (§3.2, §3.7); 09 Cloud Deploy v0.12 (release model, laptop rule §7.2, `pos-cloud-cli`). |
| Blocks | Installing the pilot hub (end of Feb 2027); selling the hub to other restaurants. |
| Rigor | T2 (CLAUDE.md). |
| Inherits | Shared Standards of Foundation v1.20 §6. Nothing here redefines them. |

### Changelog
| Version | Change |
|---|---|
| v0.4.2 | Committed on branch `spec/hub-appliance` from `main` `ddda267`: depends on 00 HPA v1.21; `provision.ts:74`; boundary with 06 stated (§1.3); run 1 closure table copied in (§12.5). Hostile run 3 (`docs/reviews/10_Hub_Appliance_v0.4.1_hostile_run3.md`, REQUEST CHANGES 0 / 1 / 3 / 1): person activity = `device_id <> 'hub' OR actor_id IS NOT NULL` on `recorded_at` (HA3-1); `inspect-seq` query on the real columns, no migration placeholder (HA3-2); Linux install writes `COMMITTED` (HA3-3); one folder-cleanup rule A6e (HA3-4); A15b rule 2 says why (HA3-5). |
| v0.4.1 | Fresh read of v0.4 (F4-1…F4-4, §12.5): one **quiet state** (§3.4a, `lifecycle/quiet.ts`, Part P) replaces the window / idle rules scattered across A13, A15, A22a and I-3, and `/health` carries `quiet` instead of `update.window_open` (F4-1); the record's D9 says support bundle = P2 (F4-2); a `COMMITTED` marker per build makes the launcher's fallback never pick a failed build, and `current.json` loses `previous` (F4-3); `/health` `update` exists only from P2 (F4-4). |
| v0.4 | Hostile run 2 (`docs/reviews/10_Hub_Appliance_v0.3_hostile_run2.md`): the launcher also sends an IPC `stop`, so a clean stop never depends on console Ctrl+C reaching the hub (HA2-1); `last-stop` written only with a trusted clock (HA2-2); restore asks for proof the old hub is off (HA2-3) and issues the bootstrap link itself (HA2-4); the Windows app folder can be packaged on Linux from prebuilt natives, the installer is compiled on the pilot box (HA2-5); `printers_reachable` has an amber state (HA2-6); nits HA2-7…9. |
| v0.3 | **Owner 2026-12-18: the pilot prints on LAN printers only** → Windows USB printing (v0.2 P-1, A27–A29) moves to Part L (L-9); `koffi` leaves the pilot bundle; spike S1 later. Self-review of v0.2 (§12.5, SR-1…SR-8): the launcher is installed **outside** the update path and the junctions are replaced by an atomically written `current.json` (SR-2); the launcher never forwards stop signals (SR-1); boot clock sanity wait replaces chrony's `time-sync.target` on Windows (SR-3); `inspect-seq` reads without migration checks (SR-4); the hub reports its OS (SR-5); accepted risk of the config backup recorded (SR-6); disk-check boot excluded from the 90 s target (SR-7); every code path named here checked against `main` `0cd8c36` (SR-8). |
| v0.2 | Hostile run 1 folded in (18 findings). |
| v0.1 | First draft. |

---

## §1. Header

### 1.1 Stories covered
None of the product stories directly. This module turns the built hub into an installable, self-running, self-updating appliance on Windows and Linux: Foundation §1 "Hub deployment", §5.8 (startup, power loss, nightly backup D53), §5.10 (replacement and restore, pilot form).

### 1.2 In scope — **Part P (pilot)**
| Group | Items |
|---|---|
| Host layer | **H-1** `Host` interface + `linux` / `win32` / `fake`; **H-2** call sites moved behind it; **H-3** lint ban on `process.platform` outside `src/host/` |
| Process contract | **H-4** clean stop on SIGTERM / SIGINT / SIGBREAK; **H-5** exit codes 0 / 1 / 3; **H-6** launcher (supervisor, ready marker, clock sanity wait, rollback) |
| Build | **B-1** esbuild bundle + subcommands; **B-2** `APP_ROOT`; **B-3** build-time version |
| Printing | **P-0** on Windows, `usb` printers are refused with a clear error (pilot = LAN only); LAN unchanged |
| Service + installer | **I-1** WinSW config; **I-2** Inno Setup installer (installs the launcher); **I-3** upgrade-in-place + uninstall keeps data; **I-4** Linux unit + install script |
| Data safety | **D-1** nightly backup (D53) + catch-up; **D-2** key card; **D-3** `pos-hub restore` (DB + config) |
| Setup + support | **S-1** setup tiles for Windows adapters; **S-2** host checks; **Q-1** quiet state (§3.4a) |
| Events | **E-1** `BackupCompleted`, `BackupFailed` (+ `HubUpdated`, `HubUpdateRolledBack` declared now, written by Part P2) |
| Spec text | Foundation F-1…F-3, 00 HPA H-1, 03c P-0, CLAUDE.md stack row (§4.3) |
| Runbooks | **RB-5** hub install (Windows), **RB-7** hub restore |

### 1.2a **Part P2 (after the pilot, before the first paying customer)**
| Group | Items |
|---|---|
| Release | **B-4** `hub-release.yml` (win-x64 + linux-x64, smoke test on both OSes); **B-5** manifest signing on the laptop |
| Update | **U-1** target from the cloud; **U-2** download + verify; **U-3** self-test on a DB copy; **U-4** safe window + switch; **U-5** commit / rollback (launcher); **U-6** no downgrade |
| Support | **S-3** support bundle; **S-4** hub status in the config poll |
| Cloud | **C-1** per-branch hub target + `pos-cloud-cli set-hub-target`; **C-2** hub status store |
| Runbooks | **RB-6** hub release + manual rollback |

Until P2 ships, a hub is updated with the installer (I-3) by the developer at closing time; I-3 never needs the cloud.

### 1.3 **Part L (later)** — each has a rule in §6L so nothing is lost
L-1 Tauri tray app · L-2 `pos-hub.local` mDNS · L-3 cloud backup upload + key escrow · L-4 restore from the setup page · L-5 code signing · L-6 cloud-brokered support session · L-7 owner-app hub health screen · L-8 release rings, "Update now" · **L-9 Windows USB printing with status (v0.2 P-1) + WinUSB / serial fallbacks** · L-10 launcher health watchdog · L-11 own service wrapper, Node SEA · L-12 replace-hub with key revocation (spec 06).
**Boundary with 06 (Offline + Sync):** 06 keeps sync, the device queue, replace-hub and every cloud-based restore; 10 builds only the pilot pieces of E5 that 06 does not: D53's local / USB backup and the CLI restore of the same hub on new hardware (A19–A24). When 06 lands, A24 becomes its fallback path.
Also out: Node 24 (09 §1.3, before 2027-04-30); cashier kiosk; tablets; KDS; a print agent on the cashier PC.

### 1.4 Decisions (from the record; not re-opened here)
| # | Decision | Record |
|---|---|---|
| U1 | One hub, two hosts; **pilot hub on Windows 11 x64, LAN printers only**. | D0 |
| U2 | Official Node binary renamed `pos-hub.exe` + esbuild bundle + native modules + client builds, in `app\<version>\`. | D1 |
| U3 | WinSW service running a launcher that the installer owns; `NT SERVICE\PosHub` (LocalSystem fallback after S2); exit-code contract. | D2 |
| U4 | Inno Setup, per-machine; wrapper + launcher in Program Files, everything else in ProgramData; pilot unsigned. | D3 |
| U5 | Self-update (P2): cloud target, signed manifest, DB-copy self-test, safe window. | D4 |
| U6 | Fixed IPv4 by DHCP reservation, for the hub **and every printer**; mDNS later. | D6 |
| U7 | D53 nightly backup now; key card; CLI restore. | D7 |

### 1.5 Where this spec differs from the record (and why)
| # | Record says | This spec says | Why |
|---|---|---|---|
| S1 | Service runs `app\<v>\pos-hub.exe hub.mjs` | Service runs the **launcher** (A6a), installed by the installer and never touched by updates | A build that dies before `main` cannot roll itself back (HA1-1); a junction swap is not atomic on Windows (SR-2). |
| S2 | Rollback when the new build is not `ready` after 2 tries | Same, only if no real event was written after the switch; else `failed_needs_human` (A17) | Restoring the backup would delete orders taken in between (HA1-3). |
| S3 | Restore = DB file + replace-hub code | Restore = DB file + config file from the same night; replace-hub stays in 06 (A24) | Hub setup accepts only `new_branch` (`setup/provision.ts:74`) (HA1-4). |
| S4 | Key card printed at setup | From admin → Backup; banner until printed (A23) | No printer exists at setup time (HA1-5). |
| S5 | Time check by `w32tm` | Skew against the cloud's HTTP `Date` header (A31) + boot sanity wait (A6c) | `w32tm` output is localised (HA1-7); Windows has no `time-sync.target` (SR-3). |
| S6 | Self-update in the pilot | Self-update in **P2**; pilot updates by installer | Schedule: ~10 weeks with POS features still open (§11). |

---

## §2. Existing architecture that must not change
- Boot sequence Foundation §5.8 steps 1–8, the clock guard (3a), the shutdown snapshot (`engine-host/snapshots.ts` `onSigterm`: dropped-line flush, **synchronous** snapshot, then `stop()`, then `exit`). Only the **signal source** changes (H-4).
- **One honest change:** Foundation §5.8 "hub starts after `time-sync.target`" (chrony) holds on Linux only. On Windows it is replaced by the launcher's clock sanity wait (A6c) plus the existing clock guard (3a). A box whose RTC is wrong and that has no internet starts with a wrong clock after at most 120 s; the clock guard and host check `clock_skew` show it (§7.7 checks the RTC battery).
- SQLite settings (`journal_mode=WAL`, `synchronous=FULL`, `busy_timeout=5000`); migrations roll-forward with checksums; pre-migration backups.
- Config fields and their writers (HPA §3.10, M58); setup routes and responses; `/health` (fields may be added, none removed or changed).
- 03c printing: LAN transport, status reads, suspect recovery, all unchanged. Linux USB unchanged.
- 09 release model: CI builds, a person decides, the box pulls; CI holds no signing or deploy secret.
- Dev and QA kit keep `node --import tsx` from the checkout; `apps/hub/deploy/hub.service` and `ship-client.sh` stay for the kit only.

---

## §3. Domain rules

### 3.1 Host layer
- **A1** Every OS-specific behaviour is a member of `Host` (`apps/hub/src/host/types.ts`): `os`, `paths`, `fsyncDir`, `secureFile`, `onStop`, `nicKind`, `hostChecks`, `findBackupVolume`, `usbPrinter`.
- **A2** `process.platform` appears only in `src/host/index.ts`. A `no-restricted-syntax` rule in the root `eslint.config.js` enforces it for `apps/hub/src/**` (tests excluded). The launcher (`src/launcher.ts`) takes the OS from its own one-line check, same rule exemption.
- **A3** Tests build hubs with `FakeHost`. The Windows host's pure parts (adapter classification, path building, PowerShell output parsing) are unit-tested on Linux CI.
- **A3a** `win32.ts` runs system queries as `execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command', <constant>])`, 10 s timeout, output as JSON (`ConvertTo-Json`), never a string built from input. Parsing reads property values, never display text.
- **A3b** (P-0) `host.usbPrinter` on Windows: `validAddress` → false for every address; `SavePrinter` with `connection: 'usb'` on a Windows hub → `400 USB_NOT_SUPPORTED_ON_HOST`; the admin printer form hides "USB" on a Windows hub. Linux unchanged.

### 3.2 Process contract
- **A4** Exit codes: `0` only after a stop request completed (`onSigterm` → `exit(0)`); `1` boot failed (config, migration, port) or `stop()` failed; `3` restart requested (provisioning done, update switch, switch aborted, rollback). Anything else = crash.
- **A5** Stop request = any of: `SIGTERM` (Linux), `SIGINT` / `SIGBREAK` (Windows console Ctrl+C), or an IPC message `{ type: 'stop' }` from the launcher (HA2-1). `host.onStop` listens on all of them; the first starts `onSigterm`, every later one while stopping is ignored (the stop finishes within `stoptimeout`, else the wrapper kills).
- **A6** The service wrapper restarts the launcher on any non-zero exit after 2 s, with no start limit (systemd `StartLimitIntervalSec=0`; WinSW `onfailure` repeating — confirmed by S2, else 10 listed `restart` actions); never after `0`.
- **A6a** **Launcher** (SR-1, SR-2). Installed by the installer (Windows) or `install.sh` (Linux) at a fixed path with **its own Node binary**; updates never change it. It uses Node builtins only (no native module, no DB). It:
  1. reads `update-state.json` and `app/current.json` and picks the build by A6b;
  2. spawns `app/<version>/<node> app/<version>/hub.mjs run` with the same env, `stdio: ['inherit','inherit','inherit','ipc']` (logs go to the wrapper; the IPC channel carries `stop`);
  3. on its own SIGTERM / SIGINT / SIGBREAK it **sends one IPC `{ type: 'stop' }`** to the child and never an OS signal (on Windows `child.kill()` is a hard kill); the child may also receive the signal itself (systemd control-group, console Ctrl+C) — A5 makes the second one harmless. It waits and exits with the child's code; if the child is still alive 25 s later it kills it and exits `1`;
  4. uses `run/ready` (written by the hub at boot step 8 with `version` and `pid`; deleted by the launcher before each spawn) as the ready marker;
  5. during an update applies A17; outside an update relays the child's exit code.
- **A6b** **Which build runs** (v0.4.1, F4-3). Two kinds of file decide it, each written by temp file + fsync + `rename` (atomic replace on NTFS and ext4) + `host.fsyncDir`:
  - `app/current.json` = `{ version }`: the build to run.
  - `app/<version>/COMMITTED` (empty marker): this build has been chosen by a person (written by the installer, I-2 / I-3, **before** it writes `current.json`) or has passed A17's commit (written by the launcher). Never removed while the folder exists.
  A **runnable** build = its folder exists and its `manifest.json` parses with `os` = this OS. The launcher picks, in order:
  1. during an update (`update-state.json` state `switching` or `booting_new`): the build A16 / A17 name — the state file wins over `current.json`;
  2. otherwise `current.json`'s build, if runnable;
  3. otherwise the runnable build with `COMMITTED` and the highest `build`; it logs `error { msg: 'current_json_fallback', chosen }` and rewrites `current.json`. A build that was never committed (a failed update) is never picked here;
  4. none → log `error { msg: 'no_runnable_build' }`, exit `1` (the wrapper retries; the installer repairs).
- **A6e** **Folder cleanup** (HA3-4), one function used by the installer, `install.sh` and the hub: delete an `app/<version>/` only if it is **not** named by `current.json`, **not** `from` or `to` of an `update-state.json` whose state is not `committed` / `rolled_back` / `failed`, and **not** among the 2 highest-`build` committed folders.
- **A6c** **Clock sanity wait** (SR-3). Before the first spawn after the launcher starts: if wall time is earlier than `max(run/last-stop time, the build time in manifest.json)`, log `warn { msg: 'clock_behind' }` and poll every 5 s for up to 120 s for the clock to move past it (Windows Time or chrony catching up); then spawn anyway. When the child exits `0`, the launcher writes `run/last-stop` (Unix ms) **only if** `run/clock-ok` (written by the hub when a `clock_skew` check passes, A31) is younger than 24 h; otherwise it deletes `run/last-stop` (HA2-2), so a clock that was ahead never delays later boots.
- **A6d** **Launcher compatibility.** Each `manifest.json` carries `launcher_min` (integer). The launcher reports its own `LAUNCHER_VERSION` in `run/launcher.json`. A build whose `launcher_min` is higher than the installed launcher is never switched to by the updater (`failed: launcher_too_old`); the installer (I-3) brings both.

### 3.3 Folder layout
```
Windows                                              Linux
C:\Program Files\PosHub\                             /usr/lib/pos-hub/
  pos-hub-service.exe (WinSW 2.12.0)  .xml             launcher/node  launcher/launcher.mjs
  launcher\pos-hub-launcher.exe  launcher\launcher.mjs /etc/systemd/system/pos-hub.service
C:\ProgramData\PosHub\               (POS_HUB_HOME)  /var/lib/pos-hub/
  config.json                                        /etc/pos-hub/config.json (unchanged path)
  data\hub.sqlite (-wal, -shm)                       data/
  backups\                                           backups/
  logs\                                              (journald)
  app\<version>\   app\current.json                  app/<version>/  app/current.json
  run\ready  run\last-stop  run\launcher.json        run/…
  updates\  update-state.json                        updates/  update-state.json
```
- **A7** `app\<version>\` holds only: `pos-hub.exe` (Linux `bin/node`), `hub.mjs`, `usb-child.mjs` (Linux), `node_modules\` with only `better-sqlite3` and `@node-rs/argon2`, `client\dist\`, `manifest.json` (+ `manifest.sig` from P2).
- **A8** ACL (Windows): `C:\ProgramData\PosHub` inheritance off; Full control SYSTEM and Administrators; Modify for the service account; nothing for Users. `C:\Program Files\PosHub` default (read + execute for the service account; not writable by it). Linux: `/var/lib/pos-hub` owner `poshub`, `0750`; `/usr/lib/pos-hub` root-owned; `config.json` `0600`. **Accepted risk:** the service account can modify `app\`, so code execution inside the hub can persist; signatures (P2) protect only the update path. The launcher is out of its reach.
- **A9** Windows defaults: `data_dir`, `backup_dir` under `POS_HUB_HOME`; `http_port` 3000; `POS_HUB_CONFIG` still wins when set.

### 3.4 Version identity
- **A10** A hub build has `version` = `0.<build>.0` (semver; passes the cloud's `hub_version` regex), `build` = `github.run_number` of the release workflow (dev builds: `0`), `commit` = 40 hex, `built_at`, `launcher_min`. Injected at bundle time into `HUB_VERSION` (today `lib/health.ts:6`, `'0.0.0'`), `HUB_BUILD`, `HUB_COMMIT`; written to `manifest.json`.

### 3.4a Quiet state (Part P; F4-1)
One definition of "nobody is working right now", used by the installer upgrade (I-3), the backup catch-up (A22a) and, in P2, the updater (A13, A15, A16).
- **A15a** A **person event** = an event with `device_id <> 'hub' OR actor_id IS NOT NULL` (HA3-1: device-made events such as `DevicePinLockedOut` carry a null actor and the device's id; everything the hub makes itself — ticks, workers, boot — has `device_id 'hub'` and a null actor). `last_person_event_at` = the `recorded_at` (hub clock) of the newest person event. Kept in memory by the engine host (one comparison per appended event); on boot: `SELECT recorded_at FROM events WHERE device_id <> 'hub' OR actor_id IS NOT NULL ORDER BY seq DESC LIMIT 1`.
- **A15b** `quietState(now, facts) → { ok: boolean, reason: 'ok' | 'recent_activity' | 'day_open' | 'open_items', idle_minutes }`, a **pure** function in `apps/hub/src/lifecycle/quiet.ts`. `facts` = `{ last_person_event_at, business_day_open, open_orders, open_bills, open_shifts, local_hour, maintenance_hour }` read from the existing projections. Rules, first failing one wins:
  1. `idle_minutes` < 30 → `recent_activity`;
  2. no business day open → `ok` (05 closes a day only when no order, bill or shift is open, so rule 4 cannot fail here; if day close ever allows open items, rule 4 must move above this one — HA3-5);
  3. `local_hour` ≠ `maintenance_hour` → `day_open`;
  4. any open order, bill or shift → `open_items`;
  5. else `ok`.
- **A15c** `/health` (non-guest) carries `quiet: { ok, reason, idle_minutes }`. Callers on the hub itself call `quietState` directly; only the installer reads it over HTTP.
- **A15d** "Idle for n minutes" elsewhere in this spec (A13's 5 minutes, A22a) means `idle_minutes ≥ n` from A15b, nothing else.

### 3.5 Update state machine (Part P2)
```
idle ─target build > running──► downloading ─verified (A13)─► staged ─selftest 0 (A14)─► waiting_window
  ▲      │ fail: retry next poll, max 3/day                       │ fail → failed(reason) │ A15 holds
  │                                                               ▼                       ▼
  │                                                            failed ◄─ A15 fails after freeze ─ switching
  │                                                                       (exit 3, no switch)     │ backup ok,
  │                                                                                               │ current.json→new, exit 3
  └─ committed ◄─ ready + alive 180 s ──────────────────────────────────────────────── booting_new (attempt n)
                                                            2nd exit before ready │
                                                       ┌──────────────────────────┴──────────────────┐
                                           no real event since switch                 real events exist
                                                       ▼                                             ▼
                              rolled_back (DB restored, current.json→from)          failed_needs_human (no restore,
                                                                                    keep restarting current, alert)
```
- **A11** `update-state.json` = `{ state, from, to, build, attempt, backup_file, backup_max_seq, reason, at }`, written like A6b. One update at a time. The hub writes `downloading`…`booting_new`; the launcher writes attempt counts, `committed`, `rolled_back`, `failed_needs_human`.
- **A12** **Target.** The hub moves only toward the branch target from the config poll (C-1). A lower `build` is ignored unless the **signed** manifest has `rollback: true`. Same `build`, different `commit` → refused.
- **A13** **Verify.** Download to `updates\` only when `idle_minutes ≥ 5` (A15d) or inside `maintenance_hour`. Archive SHA-256 = `target.sha256`; `manifest.sig` = valid ed25519 signature over `manifest.json` bytes by a key in `update/keys.ts` (two slots); `manifest.os = host.os`, `version`, `build`, `commit` = the target's; `launcher_min` ≤ the installed launcher (A6d); every unpacked file's SHA-256 = its manifest entry. Any mismatch → `failed`, files removed.
- **A14** **Self-test.** `app\<new>\pos-hub.exe app\<new>\hub.mjs selftest --db updates\selftest.sqlite` (copy made with the online backup API). The `selftest` path runs §5.8 steps 1–4 only (open, migrate, snapshot + replay, projection consistency), loads every native module, exits `0` within 120 s (killed otherwise). It **never** listens, starts no worker, opens no outbound socket, writes nothing outside the copy. The copy is deleted after.
- **A15** **Safe window** = the **quiet** state of §3.4a (`quiet.ok = true`). The updater (P2) uses exactly the same function as the installer (I-3); there is no second definition.
- **A16** **Switch.** Close both listeners, stop ticks and workers (the stop path without exit); re-check A15 on the frozen state — fails → state `waiting_window`, `exit(3)` without switching. Holds → encrypted backup `pre-update-<from>-<to>.sqlite.enc` with its `max_seq`; state `switching`; `current.json` → `{ version: to }`; state `booting_new` attempt 0; `exit(3)`. Power cut in `switching`: the launcher reads `current.json` — `to` → `booting_new` attempt 0; `from` → `waiting_window` (A6b rule 1 then runs `from`).
- **A17** **Commit / rollback, by the launcher.** In `booting_new` the launcher increments `attempt` before each spawn.
  - `run/ready` with `version = to` and the child alive 180 s → the launcher writes `app/<to>/COMMITTED`, then state `committed`; it spawns nothing extra: the running hub sees `committed` on its next poll tick, writes `HubUpdated { from, to, build }` once, and runs the folder cleanup (A6e).
  - Second exit before `ready` → the launcher runs `app/<from>/<node> app/<from>/hub.mjs inspect-seq` (SR-4: opens `hub.sqlite` read-only, **no migration or checksum check**, one `SELECT MAX(seq) FROM events WHERE event_type NOT IN ('HubStarted','ClockAlarm')`, prints the number; migrations write no events. Deliberately strict (HA3-2): any other event after the backup — an order, a tick, a fiscal submission — blocks the restore, because restoring would erase it and a fiscal submission erased locally would be sent twice). ≤ `backup_max_seq` → decrypt the backup over `hub.sqlite` (delete `-wal`, `-shm`), `current.json` → `from`, state `rolled_back`, spawn `from`, which writes `HubUpdateRolledBack { from, to, reason }`. Otherwise → `failed_needs_human`: no restore, keep spawning `to`, reported by S-4.
- **A18** **No automatic rollback after `committed`.** A bad committed release is fixed by a newer target, or by RB-6 (signed `rollback: true` target, plus RB-7 restore if migrations moved).

### 3.6 Nightly backup (D53, built here)
- **A19** At `backup_time` (D63: 04:00 until 14 days of data, then the computed quiet hour) the hub writes, to `backups\` and, when found, to `<POSBACKUP>\pos-backups\`:
  - `pos-<branch_id>-<YYYYMMDD>.sqlite.enc`: `db.backup()` then the existing `encryptFile` (AES-256-GCM, `backup_encryption_key`);
  - `pos-<branch_id>-<YYYYMMDD>.config.enc`: `config.json`'s `provisioned`, `backup_encryption_key`, `advertised_host`, `guest_network_cidrs`, `cloud_base_url`, `http_port`, same key.
- **A20** Verify each DB file: decrypt to a temp file, `PRAGMA integrity_check` = `ok`, `MAX(seq)` = the live max seq at backup start; delete the temp file. Keep the newest 7 pairs per destination.
- **A21** One `BackupCompleted { destination: 'local' | 'usb', file, max_seq, bytes }` or `BackupFailed { destination, reason }` per destination per run (audit stream).
- **A22** `POSBACKUP` found by volume label (`host.findBackupVolume()`: Windows `Get-Volume` JSON; Linux `/dev/disk/by-label/POSBACKUP` mounted at a fixed path); not found → `BackupFailed { destination: 'usb', reason: 'not_found' }`; the local pair is still made.
- **A22a** **Catch-up.** After boot step 8, if the newest local `BackupCompleted` is older than 26 h, run as soon as `idle_minutes ≥ 5` (A15d).
- **A23** **Key card.** Admin → Backup prints, on a chosen LAN receipt printer, the branch name, date and `backup_encryption_key` as Crockford base-32 groups plus a QR. A successful print sets `key_card_printed_at` in `config.json` (hub-written field). Until then the admin home shows "Backup key card not printed".
- **A23a** **Accepted risk** (SR-6): the USB drive holds the hub's identity (`branch_api_key`) encrypted with the backup key. Anyone holding the drive **and** the key card can run a copy of this hub until the key is revoked (L-12). RB-5 says: keep the key card away from the hub (owner's safe or password manager photo), never in the same drawer as the drive.
- **A24** **Restore.** `pos-hub restore <db.enc> <config.enc> --key <base32>` (run as Administrator on Windows, root on Linux):
  1. refuses while the hub port answers (`RESTORE_HUB_RUNNING`, exit 2);
  2. asks the operator to type `OLD HUB IS OFF` (HA2-3: two hubs with one identity would mix the cloud's data); anything else → exit 2, nothing written;
  3. decrypts both, `integrity_check`, writes `config.json` (keeping this machine's `data_dir`, `backup_dir`), replaces `hub.sqlite` (removes `-wal`, `-shm`);
  4. in one write transaction on the restored DB, `issueAdminBootstrap(tx, 'restore')` (M72: valid with the hub stopped) and prints the link and its 30 min expiry (HA2-4);
  5. prints the old `advertised_host` and this machine's IPv4 addresses.
  On the next start the hub runs Foundation §5.10 steps 5–8 and writes `HubRestored { source: 'usb' }`.

### 3.7 Network address
- **A25** At boot, a provisioned hub whose `advertised_host` is not one of its IPv4 addresses logs `error { msg: 'advertised_host_missing' }`, fails host check `advertised_host`, shows an admin banner. It never rewrites the config (M58).
- **A26** Setup tiles (M85) use `host.nicKind`: Windows from `Get-NetAdapter` (`Virtual = true` hidden; `PhysicalMediaType` `802.3` → cable, `Native 802.11` / `Wireless LAN` → wifi, else other), matched to `os.networkInterfaces()` by adapter name; Linux unchanged (`en*`/`eth*` cable, `wl*` wifi).
- **A26a** Printers: every LAN printer needs a fixed IPv4 (its own static setting or a router reservation). Host check `printers_reachable` per active LAN printer (HA2-6): last status read answered → green; status unknown (no DLE EOT support, 03c) → amber "no status: lost tickets cannot be detected"; last read or send failed → red, naming the printer. The check is red if any printer is red, amber if any is amber.

### 3.8 Host checks
- **A30** `host.hostChecks()` → `[{ id, ok, detail }]` for: `clock_skew`, `firewall_rule`, `network_private`, `cable_link`, `backup_volume`, `pending_reboot`, `third_party_av`, `advertised_host`, `key_card`, `printers_reachable`. Shown on `/setup` (above the form) and admin home; never blocks. Run at boot and every 10 min (cached).
- **A31** `clock_skew`: each config poll compares hub wall time with the response's `Date` header; |skew| ≥ 60 s → failed with the skew; a pass rewrites `run/clock-ok` (Unix ms), read by the launcher (A6c). Same on Linux.

---

## §4. Contracts

### 4.1 Consumes
- Cloud `GET /v1/sync/config` (`sync/config-client.ts`): its `Date` header (A31). P2: response gains `hub_target` (`{ version, build, commit, url, sha256 } | null`).
- P2: GitHub Release assets `hub-<sha12>/pos-hub-<version>-<os>-x64.{zip,tar.gz}`, `manifest.json`, `manifest.sig` (public).

### 4.2 Exposes
- `/health` (non-guest) adds in Part P: `hub_version` (real), `hub_build`, `hub_os`, `quiet { ok, reason, idle_minutes }` (A15c), `host_checks`, `last_backup { local_at, usb_at }`. **P2 adds** `update { state, to }`; a Part P hub has no `update` field at all (F4-4: no field that is always `idle`).
- P2: `GET /admin/support-bundle` (S-3); config poll query adds `hub_version`, `hub_os` (SR-5), `update_state`, `last_backup_at`, `checks_failed` (S-4).

### 4.3 Changes to other specs (task 0)
| Row | Spec | Change |
|---|---|---|
| F-1 | Foundation §1 Stack; CLAUDE.md | "Hub deployment": Windows service (WinSW) or systemd, running the launcher; bundled Node; no Docker. |
| F-2 | Foundation §5.8 | Installation checklist split Linux / Windows (§7.7); "systemd triggers hub process" → "the service starts the launcher"; `time-sync.target` is Linux only, Windows uses A6c; nightly backup built by 10 with the config file (A19) and catch-up (A22a). |
| F-3 | Foundation §5.10 | Pilot restore = `pos-hub restore` (A24); replace-hub stays in 06. |
| H-1 | 00 HPA §3.10, M85, `/health` | Config defaults per host; tiles per A26; health fields §4.2; `key_card_printed_at` hub-written. |
| P-0 | 03c §3.2 | A Windows hub refuses `usb` printers (A3b) until L-9. |
| E-1 | Foundation §4.1 (event list) | Four audit events (§5). |

---

## §5. Data model
- **No hub migration.** `current.json`, `update-state.json` and `run/*` are files: the launcher reads them without the DB.
- `config.json` gains optional `key_card_printed_at` (Unix ms, hub-written).
- **Events** (E-1, audit stream, v1, `packages/events`): `BackupCompleted { destination, file, max_seq, bytes }`, `BackupFailed { destination, reason }`, `HubUpdated { from, to, build }`, `HubUpdateRolledBack { from, to, reason }`; audit map entries.
- **Cloud migration** (P2: C-1, C-2): `branch_hub_target (branch_id PK, version, build, commit, url, sha256, set_at, set_by)`; `branch_hub_status (branch_id PK, hub_os, hub_version, update_state, last_backup_at, checks_failed, seen_at)`.

---

## §6P. Code changes — pilot (Part P)

#### 6.1 H-1…H-3 host layer (`apps/hub/src/host/`)
`types.ts`, `index.ts`, `linux.ts`, `win32.ts`, `win32-ps.ts` (A3a runner + JSON parsers), `fake.ts`. Moved call sites (H-2, paths checked on `0cd8c36`): `main.ts` (stop), `config/write.ts` (`fsyncDir`, `secureFile`), `config/schema.ts` (default path), `lib/net.ts` (`nicKind`), `lib/client-dist.ts`, `lib/ui-assets.ts` (`APP_ROOT`), `print/transport/usb.ts`, `print/commands/printer.ts` (`usbPrinter`, A3b), `setup/issue-admin-bootstrap.ts`, `app-update/cli.ts` (config path). Lint rule in `eslint.config.js`.

#### 6.2 H-4…H-6 stop, exit codes, launcher
`main.ts`: `host.onStop(() => void onSigterm(handle))` replaces `process.once('SIGTERM', …)`; `onStop` listens on the OS signals and on `process.on('message')` for `{ type: 'stop' }`; later requests ignored (A5). `setup/provision.ts`: `exit(0)` → `exit(3)`. Boot step 8 (`lib/boot.ts`, where `phase = 'ready'`) writes `run/ready`. `src/launcher.ts` (A6a–A6d; P2 adds A17): its own esbuild entry, imports only `update/state.ts` (pure) and Node builtins.

#### 6.3 B-1…B-3 bundle
`apps/hub/build.mjs` (esbuild): entries `src/cli.ts` → `hub.mjs`, `src/launcher.ts` → `launcher.mjs`, `src/print/transport/usb-child.ts` → `usb-child.mjs`; `platform: 'node'`, `format: 'esm'`, `target: 'node22'`, `external: ['better-sqlite3', '@node-rs/argon2']`, a `createRequire` banner for CommonJS dependencies, `define` for A10. `src/cli.ts` subcommands: `run` (default), `issue-admin-bootstrap`, `app-release`, `restore`; P2 adds `selftest`, `inspect-seq`. `APP_ROOT` = folder of `hub.mjs` when bundled, repo root in dev. `usb.ts` forks the bundled child with no `--import tsx` when bundled. `apps/hub/package-hub.mjs <os>`: copies the official Node binary for the **target** OS (checked against nodejs.org `SHASUMS256.txt`), fetches prebuilt natives for that OS and Node version (`prebuild-install --platform <os> --arch x64 --target <node>` for `better-sqlite3`; `npm install --os=<os> --cpu=x64` for `@node-rs/argon2`'s platform package), the client builds, and writes an **unsigned** `manifest.json` → `dist/pos-hub-<version>-<os>-x64/`. Runs on the developer's Linux laptop for both OSes (HA2-5); spike S3 proves the Windows folder loads on the mini PC. Until P2, `ISCC.exe` (Inno Setup) runs on the pilot mini PC itself.

#### 6.4 I-1…I-4 service and installer
`apps/hub/deploy/windows/pos-hub-service.xml` (WinSW 2.12.0, SHA-256 pinned in `winsw.sha256`): `executable %ProgramFiles%\PosHub\launcher\pos-hub-launcher.exe`, `arguments "%ProgramFiles%\PosHub\launcher\launcher.mjs"`, `env POS_HUB_HOME=%ProgramData%\PosHub`, `onfailure restart 2 sec` (repeating, S2), `resetfailure 1 hour`, `stoptimeout 30 sec`, `log mode roll-by-size` (10 MB × 8) into `logs\`, `startmode Automatic`, `serviceaccount NT SERVICE\PosHub` (or LocalSystem after S2).
`apps/hub/deploy/windows/PosHubSetup.iss` (Inno Setup, per-machine, fixed `AppId`), built from a `package-hub.mjs` output:
1. Checks: Windows 10/11 x64 (10 → warning "no longer supported by Microsoft"), RAM ≥ 4 GB, ≥ 20 GB free, SSD (warning only).
2. **Must succeed or abort:** WinSW + XML + launcher (its own copy of the Node binary, renamed `pos-hub-launcher.exe`) to Program Files; `app\<version>` to ProgramData with its `COMMITTED` marker, then `current.json` (A6b order); ACL (A8); service registration; firewall rule `netsh advfirewall firewall add rule name="POS Hub" dir=in action=allow protocol=TCP localport=3000,3001 profile=private`.
3. **Best-effort, logged to `logs\install.log`, shown on the last page:** connected Ethernet profile → Private (asks first); `powercfg` standby 0, hibernate off (removes Fast Startup), USB selective suspend off, disk timeout 0; Windows Update active hours 10:00–04:00; Defender exclusion for `data\` and `backups\`; time zone (pilot `Pakistan Standard Time`; product: wizard choice); Windows Time service automatic + resync.
4. Starts the service; opens `http://localhost:3000/setup`.
I-3: same installer on an installed PC = upgrade (also the offline path from a USB stick, and the **only** update path until P2). It reads `http_port` from `config.json` and calls `GET http://127.0.0.1:<port>/health` (5 s timeout; `localhost` passes the Host guard, `lib/net.ts:56`):
   - `quiet.ok` true → continue;
   - `quiet.ok` false → "The restaurant is working (<reason>, last activity <idle_minutes> min ago). Install anyway?" (default **No**);
   - no answer → "The hub is not answering. Install anyway?" (default **Yes**: the installer is also the repair path).
   Then it stops the service, replaces the launcher, installs `app\<version>` + `COMMITTED`, writes `current.json`, starts; then folder cleanup (A6e). Uninstall: stop + delete service, remove firewall rule and Program Files; **ProgramData kept** unless "Delete restaurant data" is ticked (default off) and confirmed a second time.
I-4 Linux: `apps/hub/deploy/linux/install.sh <package dir>` (same order as the installer: app folder, `COMMITTED`, then `current.json`, then A6e — HA3-3) + `pos-hub.service` (`ExecStart=/usr/lib/pos-hub/launcher/node /usr/lib/pos-hub/launcher/launcher.mjs`, `Restart=on-failure`, `RestartSec=2`, `[Unit] StartLimitIntervalSec=0`, `KillMode=control-group` (default: SIGTERM reaches launcher and hub, A6a step 3), `TimeoutStopSec=30`, `After=time-sync.target`, `Wants=time-sync.target`).

#### 6.5 D-1…D-3 backup and restore (`apps/hub/src/backup/`)
`nightly.ts` (A19–A22a; read connection + `db.backup()`; one run per local day per destination), `key-card.ts` (A23; through 03c's document print path), `restore.ts` (A24, the `restore` subcommand).

#### 6.6 S-1, S-2 setup
S-1 = A26. S-2 = A26a, A30, A31 (setup page panel + admin home).

#### 6.7 E-1 events
Four v1 events, schemas, registry and audit map; no engine change.

#### 6.8 P-0
A3b in `host/win32.ts`, `print/commands/printer.ts`, admin printer form; error code §9.

## §6P2. Code changes — after the pilot (Part P2)
- **B-4, B-5** `.github/workflows/hub-release.yml` (`workflow_dispatch`, input `ref`; gates as `cloud-release.yml`): matrix `windows-2022`, `ubuntu-24.04` runs `build.mjs` + `package-hub.mjs`, WinSW and Node checksums, archive; **smoke test on each OS** unpacked outside the checkout (`selftest --db <fresh>`, launcher with a throw-away config, `/health` shows the version, `/setup` 200); publishes `hub-<sha12>` as a **draft**. `apps/hub/deploy/bin/pos-hub-sign <sha12>` (laptop, 09 §7.2 key rule): downloads both manifests, signs, uploads `manifest.sig`, publishes.
- **U-1…U-6** `apps/hub/src/update/`: `state.ts`, `target.ts`, `download.ts` (streamed SHA-256, 30 min cap, restart from zero), `verify.ts` (`crypto.verify('ed25519', …)`), `keys.ts`, `selftest.ts` (spawn + 120 s kill), `switch.ts`, `worker.ts` (after boot step 8, each config poll); launcher gains A17.
- **S-3** `GET /admin/support-bundle` (admin session with `manage-devices`) → zip: last 8 log files (Windows `logs\`; Linux `journalctl -u pos-hub -n 20000`), `/health`, host checks, `update-state.json`, `current.json`, `config.json` **without** `branch_api_key`, `backup_encryption_key`, `provisioned.tenant_id`, `PRAGMA quick_check`. Never the DB.
- **S-4, C-1, C-2** poll query params (§4.2); cloud migration (§5); `/v1/sync/config` returns `hub_target`, upserts `branch_hub_status`; `pos-cloud-cli set-hub-target --branch <id> --release hub-<sha12>` picks the manifest for the branch's reported `hub_os` (refuses while unknown), verifies the signature, writes the row; `--clear`.

---

## §6L. Later
| Item | Rule |
|---|---|
| L-1 tray | Tauri app on the hub PC, talks only to `http://localhost:<http_port>`; status from `/health`; Open admin, Support bundle, Restart (admin route that exits `3`). Its failure never affects the hub. Signed (L-5). |
| L-2 mDNS | Hub answers `pos-hub.local` on the cable adapter; M45 allowlist adds it; QR codes and slips keep the IP. |
| L-3 cloud backup | Nightly pair uploaded by a presigned URL; key escrowed in the cloud under a KMS key; primary restore source, key card as fallback. |
| L-4 restore UI | `/setup` "Restore from backup": file upload + key card QR scan; checks of A24. |
| L-5 signing | OV code-signing certificate (business registration; key in a cloud HSM or token); installer, WinSW, uninstaller, tray app; timestamped. |
| L-6 support session | Outbound WSS hub → cloud after owner approval in the owner app, ≤ 60 min, read-only by default, audit event. Replaces AnyDesk. |
| L-7 owner health | Owner app screen from `branch_hub_status`; alert when `seen_at` > 10 min old or last backup > 26 h. |
| L-8 rings, update now | `hub_target` per ring; admin "Update now" skips A15 (b) after a confirm, never the idle rule. |
| L-9 Windows USB | v0.2 A27–A29 verbatim: `usb:VID_&PID_&SN_` address, `usbprint.sys` device interface opened with `CreateFileW` through `koffi` in `usb-child-win32.mjs` (same IPC as `usb-child.ts`), `GET /admin/print/usb-devices`, spike S1 first; then WinUSB (`usb` package) and serial (`serialport`) fallbacks behind `usbPrinter`. **Must ship before the first customer with USB printers.** |
| L-10 watchdog | Launcher pings `/health` every 30 s; 6 misses in a row → kill + respawn. |
| L-11 wrapper, SEA | Own Rust/Go service wrapper replacing WinSW; Node SEA single file. |
| L-12 replace-hub | 06: replace-hub registration with key rotation; covers stolen hubs (A23a). |

---

## §7. Cross-cutting

### 7.1 Schedule (hub local time)
| Job | When |
|---|---|
| Nightly backup | `backup_time` (04:00 until D63 has 14 days) + catch-up (A22a) |
| Retention sweeper | `maintenance_hour` (04:00, existing) |
| Windows Update restarts | outside active hours, i.e. 04:00–10:00 (backup is restart-safe; catch-up covers a skip) |
| P2: update download / self-test | 5 idle minutes, or `maintenance_hour` |
| P2: update switch | A15 |

### 7.2 Security
Launcher and wrapper not writable by the service account (A8). The launcher's own Node binary changes only with the installer: a Node security fix for it ships with the next installer (HA2-8). P2 signing key only in the password manager (09 §7.2); CI holds none; two embedded public-key slots. PowerShell commands are constants (A3a). Accepted risks A8, A23a. Pilot: AnyDesk on the hub with unattended access, a strong password and 2FA; removed when L-6 exists.

### 7.3 Logs
Windows: WinSW roll-by-size in `logs\` (≈ 80 MB cap); the launcher and the hub share it. Linux: journald. The launcher logs one line per spawn, exit, clock wait and state change.

### 7.4 External failures
| Failure | Behaviour |
|---|---|
| Power cut mid-write | WAL + FULL; boot §5.8. |
| Power cut while the installer upgrades | `current.json` is written last, so it still names the old build until the new folder and its `COMMITTED` marker are complete; a half-copied folder has no `COMMITTED` and is never picked (A6b). |
| RTC wrong, no internet | A6c wait ≤ 120 s, then start; clock guard 3a; host check red. |
| NTFS disk check after a power cut | Windows runs it before services start; adds minutes; not counted in L2's 90 s (SR-7). |
| `POSBACKUP` missing | `BackupFailed usb not_found`; local pair still made; host check red. |
| LAN printer IP changed | 03c `printer_problem`; host check `printers_reachable` red; fix: reservation (A26a). |
| Windows Update reboot | Service auto-start, no login; §5.8. |
| Cloud unreachable | Hub runs as today; P2 updates wait. |
| P2: new build dies before `main` | Launcher counts it (A17). |

### 7.5 Env vars
`POS_HUB_HOME` (new), `POS_HUB_CONFIG` (existing, wins).

### 7.6 Repo layout (new)
```
apps/hub/build.mjs  apps/hub/package-hub.mjs
apps/hub/src/cli.ts  apps/hub/src/launcher.ts
apps/hub/src/host/    types.ts index.ts linux.ts win32.ts win32-ps.ts fake.ts
apps/hub/src/backup/  nightly.ts key-card.ts restore.ts
apps/hub/src/lifecycle/ quiet.ts (P)
apps/hub/src/update/  state.ts (P), target.ts download.ts verify.ts keys.ts selftest.ts switch.ts worker.ts (P2)
apps/hub/deploy/windows/ pos-hub-service.xml PosHubSetup.iss winsw.sha256
apps/hub/deploy/linux/   pos-hub.service install.sh
apps/hub/deploy/bin/     pos-hub-sign (P2)
.github/workflows/hub-release.yml (P2)
docs/runbooks/hub-install-windows.md  hub-restore.md  hub-release.md (P2)
```

### 7.7 Installation checklist (Windows hub)
BIOS: power on after AC loss, SSD, **RTC battery checked** (time survives a night unplugged). Genuine Windows 11 x64. Installer last page: all "must" steps green, best-effort steps green or explained. Router: DHCP reservation for the hub's MAC **and a fixed IP for every printer**. Hub on cable. Printers: each test print proves status (03c). `POSBACKUP` USB drive plugged in. Hub, router and printers on a UPS. Key card printed and stored away from the hub (A23a). Pilot: AnyDesk unattended access set.

---

## §8. Client contract
Admin (hub-served): host-check panel (also on `/setup`), Backup section (last local / USB backup, "Print key card"), version line; on a Windows hub the printer form offers LAN only. English + Urdu; new keys added to `docs/design/handoff/00/urdu-todo.md`. P2: "Download support bundle", update line.

## §9. Error catalogue additions
`USB_NOT_SUPPORTED_ON_HOST` (400, `SavePrinter` with `usb` on a Windows hub). `RESTORE_HUB_RUNNING` (CLI only, exit 2).

---

## §10. Tests

### 10.1 Automated (gate, Linux) — Part P
| # | Test | Covers |
|---|---|---|
| T1 | `FakeHost` drives `config/write`: `fsyncDir`, `secureFile` called; the Windows variant never opens the folder | H-2 |
| T2 | `Get-NetAdapter` JSON fixtures → kinds, virtual hidden | A26 |
| T3 | Windows host refuses `usb` printers; Linux paths unchanged | A3b |
| T4 | Lint rule fails on a planted `process.platform` | A2 |
| T5 | SIGINT / SIGBREAK / SIGTERM → snapshot → exit 0; a second signal during stop is ignored and the stop completes | A4, A5 |
| T6 | Provisioning exits 3 | A4 |
| T7 | Launcher with a fake child: relays exit codes; on SIGTERM / SIGINT sends exactly one IPC `stop` and no OS signal; the child stops on IPC alone; kills after 25 s; `ready` marker; `current.json` missing → newest valid folder | A5, A6a, A6b |
| T8 | Clock sanity: clock behind `last-stop` → waits, starts after 120 s or as soon as the clock passes; `last-stop` not written without a fresh `clock-ok` | A6c |
| T9 | Build choice, on both OS layouts (HA3-3): `current.json` write is temp + rename (crash leaves the old file); missing / corrupt `current.json` → highest committed build, never an uncommitted newer one; update state wins over `current.json`; nothing runnable → exit 1 | A6b |
| T21 | `quietState` truth table: each reason, first failing rule wins; a device-made event with a null actor resets `idle_minutes`, a hub tick (`device_id 'hub'`) does not; the boot query runs on a DB built by the real migrations | A15a–A15d |
| T22 | Folder cleanup never deletes the `current.json` build, an in-progress `from` / `to`, or the 2 highest committed | A6e |
| T13 | Nightly backup: both files, verify, 7 kept, events, USB missing, catch-up after 26 h | A19–A22a |
| T14 | Restore CLI on T13's files: config + DB back; refuses while the port answers; refuses without `OLD HUB IS OFF`; bootstrap token written in the restored DB | A24 |
| T17 | Clock skew from a `Date` header | A31 |
| T18 | Host check `printers_reachable`: green / amber (unknown status) / red from 03c status rows | A26a |

### 10.1a Automated — Part P2
T10 switch aborts on an order before the freeze (A16); T10a the updater and I-3 call the same `quietState` (A15); T11 rollback with / without real events (A17); T12 self-test calls no `fetch`, `net.connect`, `listen` or worker starter (A14); T15 support bundle has no secret (S-3); T16 verify: bad hash, bad sig, unknown key, os / version / build / commit mismatch, `launcher_min`, downgrade without `rollback` (A12, A13, A6d); T20 `inspect-seq` on a DB migrated past its own version, schema from the real migrations (A17).

### 10.2 Release (P2)
R1 smoke test green on `windows-2022` and `ubuntu-24.04`; R2 draft until `pos-hub-sign`; R3 manifest hashes match the archive; R4 WinSW and Node checksums.

### 10.3 Live checks (pilot mini PC, Windows 11, the pilot LAN printers)
| # | Check |
|---|---|
| L1 | Install from scratch; all "must" steps green |
| L2 | Reboot → hub `ready` ≤ 90 s, nobody logged in (no disk check pending) |
| L3 | Pull the plug with open orders → back, nothing lost, reprints marked |
| L4 | Windows Update restart happens outside active hours; hub back |
| L5 | Stop the service from Services → one snapshot line, exit 0, no restart; start → replay from the snapshot |
| L6 | LAN printers: test print proves status; paper-out → suspect reprint (03c) |
| L7 | Offline, set the clock back 2 days, restart the service → A6c wait logged, hub starts after ≤ 120 s, host check `clock_skew` red once online, then green |
| L11 | Nightly backup to USB; restore on a second PC with the key card; tablets reconnect after the DHCP reservation moves |
| L12 | Uninstall keeps data; reinstall picks it up |
| L13 | Upgrade with the installer while a day is open → warning names the reason; at closing time → new build runs, old committed build kept; delete `current.json` by hand → the launcher runs the newest committed build and rewrites it |
| L14 | Tablets, KDS and printers reconnect after every hub restart above |
P2 adds: L8 update A → B in the window; L9 broken migration → self-test fails, stays on A; L10 `hub.mjs` throws at import → launcher rolls back; L10a same after an order → `failed_needs_human`, order intact.

### 10.4 Acceptance (record → test)
| Record | Tests |
|---|---|
| D0 host layer | T1–T4 |
| D1 packaging | L1, L13 (P2: R1, R3, R4) |
| D2 service | T5–T9, L2, L5 |
| D3 installer | L1, L12, L13 |
| D4 update (P2) | T10–T12, T10a, T16, T20, T21, L8–L10a |
| D5 hardening | L1 (install log), L4, T17 |
| D6 network | T2, T18, L11 |
| D7 data | T13, T14, L3, L11 |
| D8 first run | L1 |
| D9 support (P2) | T15 |

---

## §11. Build order and sizes — **the `apps/hub` change list**
Sizes: **S** ≤ 1 day, **M** 2–3 days, **L** 4–5 days (one developer with AI tools). One task per commit, TDD.

**Part P (pilot) — ≈ 25 days**
| # | Task | Where | Size |
|---|---|---|---|
| 0 | Spec bumps F-1…F-3, H-1, P-0, E-1, CLAUDE.md | `docs/specs/*`, `CLAUDE.md` | S |
| 1 | Spikes on the mini PC (HA2-9, one list). **S2:** as `NT SERVICE\PosHub` the hub binds 3000, writes ProgramData, reaches the cloud over HTTPS; WinSW restarts on exit 3 and repeats past 3 failures; never restarts after exit 0; the IPC `stop` stops the hub cleanly; does the console Ctrl+C also reach the hub (record only); how long Windows shutdown waits for the service. **S3:** the Windows app folder packaged on Linux (`package-hub.mjs win32`) loads `better-sqlite3` and `@node-rs/argon2` from `app\<v>\` under the service account. Report → `docs/plans/10-spikes.md`; S2 fail on the account → LocalSystem | `spike/` (not merged) | S |
| 2 | Host layer + `FakeHost` + lint rule (H-1, H-3) | `src/host/*`, `eslint.config.js` | M |
| 3 | Call sites behind the host (H-2) + P-0 | §6.1 list | S |
| 4 | Stop signals + exit codes (H-4, H-5) | `main.ts`, `setup/provision.ts` | S |
| 5 | Bundle + `cli.ts` + `APP_ROOT` + version + `package-hub.mjs` (B-1…B-3) | `build.mjs`, `package-hub.mjs`, `src/cli.ts`, `lib/health.ts`, `print/transport/usb.ts` | M |
| 6 | Launcher: spawn, signals, `current.json`, `run/*`, clock wait (H-6) | `src/launcher.ts`, `update/state.ts`, `lib/boot.ts` | M |
| 7 | Events E-1 | `packages/events`, audit map | S |
| 8 | Nightly backup + catch-up (D-1) | `src/backup/nightly.ts`, boot wiring | M |
| 9 | Key card + restore CLI (D-2, D-3) | `src/backup/*`, admin Backup section | M |
| 10 | WinSW config + Inno installer + upgrade + uninstall (I-1…I-3) | `deploy/windows/*` | L |
| 11 | Linux unit + install script (I-4) | `deploy/linux/*` | S |
| 12 | Setup tiles + host checks + clock skew (S-1, S-2) + quiet state and `/health.quiet` (Q-1) | `lib/net.ts`, `setup/page.ts`, admin home, `sync/config-client.ts`, `lifecycle/quiet.ts`, `engine-host` (last person event), `lib/health.ts` | M |
| 13 | Runbooks RB-5, RB-7 | `docs/runbooks/*` | S |
| 14 | Live checks L1–L14 on the pilot box | — | M |

**Part P2 (after the pilot) — ≈ 15 days:** release workflow + signing (M), cloud target + status + CLI (M), updater U-1…U-4 incl. `selftest` / `inspect-seq` (L), launcher A17 (M), support bundle + poll status (S), RB-6 (S), live checks L8–L10a (S).
**Part L:** L-9 (Windows USB) ≈ 6 days incl. spike S1 — before the first customer with USB printers.

---

## §12. Definition of Done, questions

### 12.1 Definition of Done (Part P)
T1–T9, T13, T14, T17, T18, T21, T22 green in the gate; L1–L14 done on the pilot mini PC with dates in RB-5; spec bumps approved; RB-5, RB-7 merged; key card printed and stored.

### 12.3 Open questions (each has a default; the default is what this spec builds)
| # | Question | Default |
|---|---|---|
| Q1 | Pilot hub on Windows or Linux? | **Windows** |
| Q2 | Self-update in the pilot? | **No** (P2) — answered by S6 unless the owner says otherwise |
| Q3 | Cloud backup upload in the pilot? | Later (L-3) |
| Q4 | AnyDesk on the pilot hub? | Yes, until L-6 |
| Q5 | Product installer time zone: wizard choice or from the cloud? | Wizard choice |
| Q6 | Stolen hub before 06? | Developer re-registers the branch and restores from USB (A23a) |
| Q7 | Which LAN printer models for the pilot (status over 9100 proven by test print)? | Owner buys; test print gate decides |

### 12.4 Deferred until needed
Node 24 (09); ARM mini PCs; Windows Server; multiple hubs per branch; a print agent for printers attached to the cashier PC; cloud-side detection of two hubs polling with one key (06, HA2-3).

### 12.5 Closure
**Hostile run 1** (`10_Hub_Appliance_v0.1_hostile_run1.md`, REQUEST CHANGES — 1 Blocker / 3 Major / 10 Minor / 4 Nit), fixed in v0.2 (earlier versions are not kept in the repo; this table keeps their closure). Rule ids in the "Where" column are v0.2's; HA1-1 was reworked again by SR-2 and HA2-1, HA1-7 by A6c.
| # | Sev | Fix | Where (v0.2) |
|---|---|---|---|
| HA1-1 | Blocker | Version-independent launcher, `stable` link, ready marker, launcher owns rollback | A6a, A6b, A17, S1, task 6, 16, T7, L9 |
| HA1-2 | Major | Self-test is its own path: steps 1–4, no listen, no worker, no socket | A14, T12 |
| HA1-3 | Major | Auto-rollback only without real events; else `failed_needs_human` | A17, S2, T11, L10 |
| HA1-4 | Major | Backup pair (DB + config); restore both | A19, A24, S3, T14, L11 |
| HA1-5 | Minor | Key card from admin, banner until printed | A23, S4 |
| HA1-6 | Minor | Freeze, then re-check, else exit 3 without switching | A16, T10 |
| HA1-7 | Minor | Clock skew via `Date` header; adapters via `Get-NetAdapter` properties | A3a, A26, A31, S5, T2, T17 |
| HA1-8 | Minor | `build` = workflow run number; same build + other commit refused | A10, A12 |
| HA1-9 | Minor | Manifest bound to os / version / build / commit | A13, T8 |
| HA1-10 | Minor | `StartLimitIntervalSec=0`; WinSW repeat checked in S2 | A6, I-4 |
| HA1-11 | Minor | Four events declared | §5, E-1, task 8 |
| HA1-12 | Minor | Installer upgrade reads `window_open`, warns | A15, I-3, L13 |
| HA1-13 | Minor | Must vs best-effort installer steps; install log | I-2 |
| HA1-14 | Minor | Catch-up backup after 26 h | A22a, T13 |
| HA1-15 | Nit | WinSW 2.12.0 pinned by SHA-256 | I-1, R4 |
| HA1-16 | Nit | Download / self-test only when idle or at night | A13 |
| HA1-17 | Nit | QA kit and `ship-client.sh` keep `tsx`; bundled installs ship client builds inside | §2, I-4 |
| HA1-18 | Nit | Accepted risk recorded | A8 |

**Self-review of v0.2 (owner question 2026-12-17) and owner decision 2026-12-18:**
| # | Sev | Finding | Fix |
|---|---|---|---|
| LAN | — | Owner: pilot prints on LAN only | P-1 → L-9; A3b; `koffi` out; S1 later; A26a; Q7 |
| SR-1 | Minor (was called Major; `onSigterm` writes the snapshot synchronously first, so only the tail of the stop was at risk) | Launcher forwarding + control-group / console delivery → the hub gets the stop signal twice | Launcher never forwards (A6a step 3); hub ignores later signals (A5); T5, T7 |
| SR-2 | Major | Junction replace is delete + create: a power cut between leaves no `stable` / `current` → service dead | Launcher installed outside updates; `current.json` atomic (A6a, A6b, A6d); T7, T9 |
| SR-3 | Major | `time-sync.target` silently lost on Windows; §2 claimed boot unchanged | A6c; §2 states it; §7.7 RTC battery; T8, L7 |
| SR-4 | Minor | `inspect-seq` through old code may fail the migration checksum on a newer DB | Raw read-only query, no migration check (A17); T20 |
| SR-5 | Minor | Cloud did not know the hub OS | `hub_os` in `/health` and the poll; CLI refuses unknown |
| SR-6 | Minor | Identity on the USB drive not recorded as a risk | A23a; RB-5 storage rule |
| SR-7 | Minor | NTFS disk check breaks the 90 s target | §7.4 row; L2 wording |
| SR-8 | Minor | Code paths unverified | Checked on `main` `0cd8c36`, re-checked on `ddda267` (only `setup/provision.ts` moved by one line): `setup/issue-admin-bootstrap.ts`, `engine-host/snapshots.ts` (`onSigterm`), `sync/config-client.ts`, `lib/health.ts:6`, `eslint.config.js`, permission `manage-devices` all exist |

**Hostile run 2** (`10_Hub_Appliance_v0.3_hostile_run2.md`, APPROVE WITH FIXES — 0 Blocker / 1 Major / 5 Minor / 3 Nit):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA2-1 | Major | Launcher sends IPC `stop`; hub stops on IPC or signal, ignores the second | A5, A6a step 3, §6.2, T7, task 1 (S2) |
| HA2-2 | Minor | `last-stop` only with a fresh `clock-ok` | A6c, T8 |
| HA2-3 | Minor | Restore asks `OLD HUB IS OFF`; cloud detection deferred to 06 | A24 step 2, T14, §12.4 |
| HA2-4 | Minor | CLI issues the bootstrap token itself | A24 step 4, T14 |
| HA2-5 | Minor | Windows folder packaged on Linux from prebuilt natives; installer compiled on the pilot box | §6.3, task 1 (S3) |
| HA2-6 | Minor | Amber state for printers without status | A26a, T18 |
| HA2-7 | Nit | L7 reworded | L7 |
| HA2-8 | Nit | Launcher Node updates ride the installer | §7.2 |
| HA2-9 | Nit | One spike list | §11 task 1 |

**Fresh read of v0.4** (owner request 2026-12-18 "cleanest solution"):
| # | Sev | Finding | Fix |
|---|---|---|---|
| F4-1 | Minor | The installer (Part P) read `/health update.window_open`, computed by `update/window.ts` (P2); "idle" was defined three times (A13, A15, A22a) | One quiet state, §3.4a (A15a–A15d), `lifecycle/quiet.ts` in Part P, `/health.quiet`; A13, A15, A22a, I-3 all point to it; T21, T10a |
| F4-2 | Minor | Record D9 put the support bundle in the pilot; spec puts it in P2 | Record D9 split: pilot = AnyDesk + logs, P2 = bundle |
| F4-3 | Minor | Fallback "newest folder" could pick the build that just failed | `COMMITTED` marker per build; ordered choice in A6b; `previous` dropped from `current.json`; T9, L13 |
| F4-4 | Nit | `/health update.state` would always say `idle` in the pilot | `update` exists only from P2 (§4.2) |

**Hostile run 3** (`10_Hub_Appliance_v0.4.1_hostile_run3.md`, REQUEST CHANGES — 0 Blocker / 1 Major / 3 Minor / 1 Nit):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA3-1 | Major | Person event = `device_id <> 'hub' OR actor_id IS NOT NULL`, time `recorded_at`, boot query | A15a, T21 |
| HA3-2 | Minor | `event_type NOT IN ('HubStarted','ClockAlarm')`; strictness explained | A17, T20 |
| HA3-3 | Minor | `install.sh` writes `COMMITTED` | I-4, T9 |
| HA3-4 | Minor | One cleanup rule | A6e, A17, I-3, T22 |
| HA3-5 | Nit | Rule 2's reason stated | A15b |

**Conclusion (v0.4.2):** no open Blocker or Major. The remaining unknowns are facts about Windows and the pilot box, not design gaps; spikes S2 and S3 (task 1) settle them before any other task starts. Ready for owner approval.
