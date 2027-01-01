# 10 Hub Appliance — Module Spec v0.25 (READY, with 12r; the city map)

| | |
|---|---|
| Doc | Module spec (Module mode, 12 sections), v0.25 = v0.24 + row T-1 of 12r (changelog). **v0.24 — APPROVED** (owner 2026-12-19): v0.23 + §13.6, the first live install (owner's Windows 10 laptop). v0.23: v0.22 + §13.5, the fixes for build review 2 (`docs/reviews/10-build-review-2.md`, 0 / 3 / 11; owner answers: +50 000 when the clock is not trusted, a verified USB pair counts with a failed flush as a warning, `use-folder` works without a config). v0.22: v0.21 + §13.4, the fixes for build review 1 (`docs/reviews/10-build-review-1.md`, 4 / 9 / 13; owner answers: restore jump by minutes + a PC restore record, a new hub address works at once). v0.21: v0.20 + **§13 Build record** — the decisions taken while building tasks 0–14 (`docs/plans/10-status.md` AD-1 … AD-11) made spec text, and 17 rule changes (BR-1 … BR-17) found by the build lanes and the Windows runs; one new error code. **Where §13 and an earlier section differ, §13 wins.** Runs 1–10 and the v0.10–v0.18 checks folded in (§12.5). Self-contained: no rule refers to an earlier version's text. |
| Source | Decision record `docs/design/deploy/hub-appliance-decision.md` (2026-12-18). Where this spec and the record differ, this spec wins (§1.5). |
| Depends on | Foundation v1.20 (§1, §4.1, §5.8, §5.10, D48, D53, D63); 00 Hub Platform & Access v1.21 (§3.10, §6.4, M13, M21, M45, M58, M72, M85, M97, M100, §7.13); 03a v1.2.24 (§3.12, AD-33); 03c v1.0.37 (§3.2, §3.7, §5); 05 Billing v1.0.96 (B13, invoice numbering, day-close guard, carry-over); 07 Owner View (hub reset `POST /admin/owner-sync/reset`, `docs/runbooks/owner-sync.md`); 09 Cloud Deploy v0.12 (release model, laptop rule §7.2). |
| Blocks | Installing the pilot hub (end of Feb 2027); selling the hub to other restaurants. |
| Rigor | T2 (CLAUDE.md). |
| Inherits | Shared Standards of Foundation v1.20 §6. Nothing here redefines them. |

### Changelog
| Version | Change |
|---|---|
| v0.25 | READY (2026-12-30, with 12r, approved by the owner 2026-12-29; 12r phase 6), ⚠️ Changed by 12r v0.10 §4.3 (row T-1): the subcommand `map install <file>` (A3e) puts the branch's city map in `<data_dir>/map/city.pmtiles`; it opens no database and needs no restart. An upgrade keeps it (the data folder is not touched). It is in no backup and a restore does not bring it (S6 stages only `apk\`): RB-7 says to run it again. |
| v0.24 | First live install (owner's Windows 10 laptop, release 0.1.0, 2026-12-19): host-check queries timed out right after boot and read empty as `NT SERVICE\PosHub` (they pass on the Server CI runner). §13.6 BR-43…BR-45; A30 levels unchanged. |
| v0.23 | Build review 2 (`docs/reviews/10-build-review-2.md`, REQUEST CHANGES 0 / 3 / 11). Owner 2026-12-19: (a) without a trusted clock the jump gets +50 000 (BR-34); (b) a verified, renamed USB pair is a USB backup, a failed flush only an amber warning (BR-35, changes BR-20); (c) `use-folder` works without a config (BR-36). Every other finding fixed as §13.5 says. |
| v0.22 | (Lead 2026-12-19, while building: the jump is **additive**, `max(10 000, 5 000 × days) + 4 × minutes` — with `max` the minutes term only counts after ~42 h and review sequence (b) still repeated; the owner's aim was no repeat.) Build review 1 (`docs/reviews/10-build-review-1.md`, REQUEST CHANGES 4 / 9 / 13). Owner 2026-12-19: (a) the restore jump also grows with the minutes since the backup, and every Confirm is recorded on the PC outside the data folders (BR-18, R1-2); (b) a new hub address works at once, no restart (BR-19 replaces BR-12, R1-4). Every other finding fixed as §13.4 says; R1-23 low-disk warning and R1-26 Linux extras left (§13.4). |
| v0.21 | Build record (§13). Owner 2026-12-18 accepted every recommendation of the lead: new code `422 RESTORE_CONFIRMATION_REQUIRED` (BR-8); the root-only T14 row runs as root in CI (BR-15); boot backs up when no pair exists since the last closing (BR-1); the setup phase writes `boot.json` step 8 (BR-2); `disk_encryption` amber "not read" (BR-3); a developer-only `pos-hub support use-folder` replaces A24f's hand steps (BR-7); a hub address change restarts the hub at the next quiet time (BR-12); opening hours after install are a developer step (BR-10); the build's AD-1 … AD-11 are spec text (§13.1). |
| v0.20 | Owner 2026-12-18 (answer while building): restaurants often stay open past midnight in the same shift (till 02:00–03:00), so A9c/A9e define `opening_hours` = `{ opens, closes }` in whole hours 0–23, **`closes` < `opens` = closes after midnight**, `opens` = `closes` = open 24 h. Editorial (found by the build lanes, `docs/plans/10-status.md`): A3b status 422 (as §9); §5 `RestoreConfirmed` has `jump` (as A24e); §7.4 owner alert 30 h (as A22b); §4.3 B-1 "the floor read" adds one statement (the hold is in memory, as 05 v1.0.97). |
| v0.19 | Focused check of v0.18 (`docs/reviews/10_Hub_Appliance_v0.18_check.md`, **0 Major** / 6 Minor / 1 Nit, "ready for owner approval"; HA17-1…HA17-5 closed, the ordinary go-back without a hold in 36 runs, no repeated number). Text fixes only, as that check gave them (§12.5): question numbering and `result.json` owner (HA18-1); Linux owner of the ask folder and `operator.json` (HA18-2); `to` without `upgrade.json` (HA18-3); retention when a day is never closed (HA18-4); a child stops when its lock holder dies (HA18-5); installer folder outside `{tmp}`, failed step 3, `launcher-alive` (HA18-6); text (HA18-7). No further check planned; spike S2 confirms the Windows lock helper and Inno Setup's file exchange before task 6. |
| v0.18 | Focused check of v0.17 (`docs/reviews/10_Hub_Appliance_v0.17_check.md`, 4 Major / 7 Minor / 1 Nit; HA16-1 held to 40-day backups, HA16-3 closed, the ordinary go-back without a hold in 34 runs), all 12 fixed (§12.5). The lock is an OS lock on an empty file with its text in `operator.json`, and `Host.lock` names the mechanism per OS (HA17-1); questions go through **files**, not stdin, with `choice` / `text` / `secret` / `file` types, shared by `upgrade` and `restore` (HA17-2); rule R writes a pair's config from `config.enc` (HA17-3); catch-up retries a destination at most every 6 h, a USB-only gap copies the newest local pair, and local pairs are kept per business day (HA17-4). **Owner 2026-12-18: the owner alert fires at 30 h** (Foundation D53's 24 h changed, row F-2; HA17-7). Minors: an unreadable journal is absent; clock-safe backup age; boot catch-up with the day open; four day-close states and a desk route; `launcher.prev` kept right; `Host` service + lock, `--test --build`, Linux users of `upgrade`. |
| v0.17 | Hostile run 10 (`docs/reviews/10_Hub_Appliance_v0.16_hostile_run10.md`, REQUEST CHANGES 0 / 4 / 13 / 4; the restore core held at 313 runs), all 21 fixed (§12.5). **Owner 2026-12-18:** every over-engineering cut of run 10 accepted; the owner alert for an old backup goes into 07 now (row O-2); **the hub PC is switched off at night**, so the backup runs right after the day close. Majors: the invoice jump grows with the backup's age (A24e, HA16-1); `backup_age` red + backup after the day close + catch-up that always runs (A22a, HA16-2); one rule for unreadable `run\` files (A6j, HA16-3); I-3 is owned by one launcher mode `launcher upgrade` used by both installers and the Linux gate (HA16-4). Cuts: the clock's `tonight` plan, pruning of data folders, `tablet_app_files` and its replacement, "Restore a backup pair instead", the packaging event-version check, L16 as a pilot condition (→ L-15); F1/F2/F3 become one rule **R**; the operator lock is an OS lock held for the whole command. |
| v0.16 | Focused re-check of v0.15 (`docs/reviews/10_Hub_Appliance_v0.15_check.md`, **0 Major** / 3 Minor / 2 Nit, "ready for owner approval"; HA14-1 closed, 0 repeats in 448 runs). Text fixes only, as the check gave them (§12.5): A3g's refusal is for the **live** DB in boot and the commands that need it; `db-version` prints `missing`, `verify-backup` and the restore never need the live DB (HA15-1); the old build is repaired in every journal phase during a go-back (HA15-2); RB-5 / RB-7 for a DB lost before the first backup (HA15-3); the second guard runs before the migrations (HA15-4); task 10's test-helper size (HA15-5). No rule changes behaviour beyond these; no further check planned. |
| v0.15 | Focused re-check of v0.14 (`docs/reviews/10_Hub_Appliance_v0.14_check.md`, 1 Major / 6 Minor / 1 Nit; HA13-1 and HA12-2 closed; ordinary go-back without a hold in 49 runs), all 8 closed (§12.5). **A3g covers every open of a provisioned hub's DB**: `openDb` creates a file only when the setup phase asks; boot also refuses a DB without this branch's `HubProvisioned`, and step d reports a DB without events as `missing` (HA14-1). "Restore a backup pair instead" runs on the old build with `--no-start` (HA14-2); step 0 rejects a build only after trying to finish the restore (HA14-3); `missing` accepts only a pre-migrate file newer than the upgrade (HA14-4); F2 drops an unreadable `restored.json` once `HubRestored` exists (HA14-5); the old build is repaired whenever `going_back` (HA14-6); a lost `-wal` is a known limit (HA14-7); test helper for A3g in the plan (HA14-8). |
| v0.14 | Focused re-check of v0.13 (`docs/reviews/10_Hub_Appliance_v0.13_check.md`, 1 Major / 4 Minor / 1 Nit; HA12-1 closed; ordinary go-back without a hold in 20 runs), all 6 closed (§12.5). **A lost live DB stays lost**: a provisioned hub never creates a missing or 0-byte `hub.sqlite` (A3g); the go-back's live set must contain the file's newest event, else it is unreadable and held; step d treats a missing / 0-byte DB as "needs a file", not version 0 (HA13-1). Minors: an unbooted current build is rejected with a restore open, and F2 restages a DB newer than the build (HA13-2); F3 writes the config first when it was not yet switched (HA13-3); the journal stores the pre-switch folder, step 0 repairs the old build, a second failed h after the switch offers a pair restore, A24f clears `upgrade.json` (HA13-4); `damaged` or an unreadable `restored.json` holds, and the hub refuses an unreadable one (HA13-5); `damaged` taken from the journal (HA13-6). |
| v0.13 | Focused re-check of v0.12 (`docs/reviews/10_Hub_Appliance_v0.12_check.md`, 2 Major / 4 Minor / 1 Nit; all v0.11 rows closed; the ordinary go-back still without a hold), all 7 closed (§12.5) with the fixes the check ran. **No go-back while a restore journal exists**: I-3 never writes `going_back` over an open restore; a `finishing` journal of a booted hub is closed by the installer without files; the go-back's own continue checks the staged folder before it needs the file (HA12-1). **A hold counts before the first boot**: a `restored.json` with `hold: true` makes a live set held; a missing or empty DB is unreadable; a restage after a boot is held; the `DAMAGED` answer is stored (HA12-2). S7a checks the build can open the DB; `install` also in `switched`; a failed F1 / F2 restarts a booted hub; F2 re-reads after the stop and waits for a booting hub; `*.tmp` folders excluded (HA12-3…HA12-7). |
| v0.12 | Focused re-check of v0.11 (`docs/reviews/10_Hub_Appliance_v0.11_check.md`, 3 Major / 3 Minor / 1 Nit; every v0.10 row in scope closed), all 7 closed (§12.5) with the fixes the check ran. Forward-only stays; it gains **a second way forward**: after the switch another good backup pair starts a new held staging, `finishing` without a booted hub is checked like `switched` and staged again, and `launcher install` works in `finishing` so a fixed build can be installed (HA11-1). `--pre-migrate` holds also when the live set is held or unreadable, keeps the journal's hold and `prior` on a restage and stores `--force` (HA11-2). Any `restore` during an open go-back without the installer's lock refuses before writing (HA11-3). A restored DB shorter than its backup never boots (HA11-4); a restage records its new folder only at S7 (HA11-5); RB-7's support step made workable (HA11-6); text (HA11-7). |
| v0.11 | Focused check of v0.10 (`docs/reviews/10_Hub_Appliance_v0.10_check.md`, 3 Major / 6 Minor / 1 Nit), all 10 closed (§12.5). **Owner 2026-12-18: going back after a restore leaves the pilot** — `restore --undo` (A24u), "use this folder" (S4's offer, `mode: 'use_folder'`) and `--abort` after the switch are removed and become **L-14**; Q9 answered "No for the pilot". A restore now goes **only forward once it has switched**: new phase `switched`, written before the S7 config write and never left except forward; `--abort` works only in `staging` (it only deletes folders this restore made) and refuses after the switch **without changing anything**; a damaged staged folder after the switch is staged again from the backup, never switched back. This removes A24-X, A24u, `target_dir`, `switch_back`, the `go_back` mark, `RESTORE_NO_UNDO` and `RESTORE_TARGET_UNUSABLE`, and with them HA10-1, HA10-2, HA10-4 and HA10-9. HA10-3: the installer's go-back abort always runs `--from-installer --build <old>` and only before the switch. Minor fixes: `done` journal owner, lock take-over under an OS lock, clock formula, 5-min limit without a child, text. |
| v0.10 | Hostile run 9 (`docs/reviews/10_Hub_Appliance_v0.9_hostile_run9.md`, REQUEST CHANGES 0 / 4 / 9 / 1), all 14 fixed **inside the places the review named** (§12.5). One general rule replaces several special cases: **every switch of `data_dir` away from a folder in which a hub has booted carries a hold and that folder's invoice maxima into the target** (A24-X; covers `--undo`, a late `--abort` and "use this folder", HA9-3, HA9-4). The operator lock is passed from the installer to the commands it starts (HA9-1). A restore in `finishing` never switches back, and a folder in which a hub booted is never deleted by a restore (HA9-2). Q9 stays yes (`--undo` kept; refused after a go-back).
| v0.9 | Hostile run 8 (`docs/reviews/10_Hub_Appliance_v0.8_hostile_run8.md`, REQUEST CHANGES 0 / 6 / 9 / 3; the redesign held at all 23 cuts), all 18 fixed (§12.5). Rules around the data-folder restore: cleanup never deletes an upgrade's builds (HA8-1); the go-back's restore runs on the **old** build, checks disk space first and has a way out (HA8-2); an exclusive operator lock and a re-read before every delete (HA8-3); a lost config is handled and every data folder is looked at (HA8-4); `restore --undo` after a finished restore (HA8-5, recommended to the owner); the launcher checks the OS clock against the cloud before the first start, and the far-ahead support step is concrete (HA8-6); the journal is removed last (HA8-7); the admin link is issued by the running hub after migrations (HA8-2).
| v0.8 | Hostile run 7 (`docs/reviews/10_Hub_Appliance_v0.7_hostile_run7.md`, REQUEST CHANGES 0 / 5 / 7 / 3), all 15 fixed (§12.5). **The restore is redesigned** instead of patched: it never moves or writes a file of the live data set; it builds a complete new data folder and switches to it with one atomic write of `config.json` (whose `data_dir` names the folder); undo = the previous config written back (§3.6a). This removes the move / rename states behind HA6-1, HA6-2, HA7-1, HA7-2, HA7-6 and HA7-7. The go-back decides everything (old build, DB version, file, newer data) before changing anything and blocks the launcher while it runs (HA7-3). The clock restart trusts the OS clock only after the cloud confirmed it, and the backup is put off at most one night (HA7-4, HA7-5). |
| v0.7 | Hostile run 6 (`docs/reviews/10_Hub_Appliance_v0.6_hostile_run6.md`, REQUEST CHANGES 0 / 5 / 9 / 4), all 18 fixed (§12.5). The restore marker becomes a **journal written before each action**, naming its one `replaced` folder; a second run continues it and `--abort` decides from the files (HA6-1); the hold is recorded before the DB is replaced and only a full abort removes it (HA6-2); the go-back stops first, picks the old build from a stored upgrade record and asks **the old build** for the DB version (HA6-3); a hub clock that is ahead restarts once its last event is in the past (HA6-4); on Linux `restore` runs as root and does file work as `poshub` (HA6-5). |
| v0.6 | Hostile run 5 (`docs/reviews/10_Hub_Appliance_v0.5_hostile_run5.md`, REQUEST CHANGES 0 / 9 / 13 / 5), all 27 fixed (§12.5). The recovery paths become repeatable and reversible: `launcher install` is idempotent (HA5-1); a go-back marks the left build `REJECTED` (HA5-2) and decides from the DB's version, not logs (HA5-3); every DB replacement keeps the replaced set and refuses to drop newer data (HA5-4); the restore starts with its marker and a stopped service and has `--abort` (HA5-5); the restore hold covers every invoice of both series, the jump has a stored floor and the person's paper number, the hold is derived from the DB (HA5-6); Confirm calls 07's hub reset (HA5-7); the clock restart happens only when it helps (HA5-8); Windows shutdown time comes from `WaitToKillServiceTimeout`, not a WinSW option 2.12.0 lacks (HA5-9). P2 text carried in full (HA5-23). |
| v0.5 | Hostile run 4; owner decisions U8–U11. |
| v0.4.2 | Hostile run 3. |
| v0.4.1 | Quiet state; `COMMITTED` marker. |
| v0.4 | Hostile run 2. |
| v0.3 | Pilot on LAN printers; launcher outside updates. |
| v0.2 | Hostile run 1. |
| v0.1 | First draft. |

---

## §1. Header

### 1.1 Stories covered
None directly. Turns the built hub into an installable, self-running, self-updating appliance on Windows and Linux: Foundation §1 "Hub deployment", §5.8 (startup, power loss, nightly backup D53), §5.10 (replacement and restore, pilot form).

### 1.2 In scope — **Part P (pilot)**
| Group | Items |
|---|---|
| Host layer | **H-1** `Host` interface + `linux` / `win32` / `fake`; **H-2** call sites behind it; **H-3** lint ban on OS-specific `process` members outside `src/host/` |
| Bundle | **B-1** esbuild bundle, `cli.ts` dispatcher, `src/bin/*` dev entries; **B-2** `appPath`; **B-3** build number + version; **B-6** packaged-folder gate test T0 |
| Process contract | **H-4** stop requests (signals, IPC `stop`, IPC `disconnect`), also during boot; **H-5** exit codes 0 / 1 / 3 / 4; **H-6** launcher (`run`, `install`, `activate`, `cli`, `config`) |
| Operator command | **H-7** `pos-hub` command on both OSes (A6h) |
| Printing | **P-0** a Windows hub never forks a USB child; **P-K** key card sent straight to a LAN printer, never stored |
| Service + installers | **I-1** WinSW config; **I-2** Inno Setup installer; **I-3** upgrade with post-check and go-back; **I-4** Linux install script, unit, USB automount |
| Data safety | **D-1** nightly backup + catch-up; **D-2** key card; **D-3** `pos-hub restore` (pair) and `--pre-migrate`, `--abort` before the switch (going back after it = L-14); **D-4** restore hold |
| Setup + support | **S-1** setup tiles, live addresses; **S-2** host checks; **Q-1** quiet state |
| Events | **E-1** `BackupCompleted`, `BackupFailed`, `HubRestored`, `RestoreConfirmed` (+ `HubUpdated`, `HubUpdateRolledBack` declared for P2) |
| Spec text | §4.3 rows on Foundation, 00 HPA, 03a, 03c, 05, 07, CLAUDE.md |
| Runbooks | **RB-5** hub install (Windows + Linux), **RB-7** hub restore |

### 1.2a **Part P2 (after the pilot, before the first paying customer)** — rules in §3.5, code in §6P2
Release workflow + signing (B-4, B-5), self-update (U-1…U-6), support bundle (S-3), hub status in the config poll (S-4), cloud target + status (C-1, C-2), RB-6. Until P2 ships, a hub is updated with the installer (I-3) by the developer at closing time; I-3 never needs the cloud.

### 1.3 **Part L (later)** — each has a rule in §6L
L-1 Tauri tray app · L-2 `pos-hub.local` mDNS · L-3 cloud backup upload + key escrow · L-4 restore from the setup page · L-5 code signing · L-6 cloud-brokered support session · L-7 owner-app hub health · L-8 release rings, "Update now" · L-9 Windows USB printing with status · L-10 launcher health watchdog · L-11 own service wrapper, Node SEA · L-12 replace-hub with key revocation (06) · **L-13 owner goal: "PC burns → install the hub software, sign in, everything comes back from the cloud"** (06) · **L-14 going back after a restore** (`--undo`, "use this folder", abort after the switch; owner 2026-12-18) · **L-15 deferred by run 10** (owner 2026-12-18: data-folder pruning, tablet app-file replacement after a restore, a pair restore offered inside the go-back, Linux restore/upgrade live check L16 before the first Linux hub).
**Boundary with 06:** 06 keeps sync, the device queue, replace-hub and every cloud restore; 10 builds only D53's local / USB backup and the CLI restore of the same hub on new hardware. When 06 lands, A24 becomes its offline fallback and L-13 the main path.
Also out: Node 24 (09 §1.3, before 2027-04-30); cashier kiosk; tablets; KDS; a print agent on the cashier PC; D63's computed backup hour and admin pin (F-4); the public status page's firewall rule (comes with HPA M97, A9b).

### 1.4 Decisions
| # | Decision | Source |
|---|---|---|
| U1 | One hub, two hosts; pilot hub on Windows 11 x64, LAN printers only. | record D0; owner 2026-12-18 |
| U2 | Official Node binary renamed `pos-hub.exe` + esbuild bundle + natives + migrations + UI kit + client builds, in `app\<version>\`. | D1 |
| U3 | WinSW 2.12.0 service running a launcher that only installers change; account `NT SERVICE\PosHub` set by the installer (LocalSystem fallback after S2); exit-code contract; shutdown time via `WaitToKillServiceTimeout`. | D2; HA5-9 |
| U4 | Inno Setup, per-machine; wrapper + launcher in Program Files, everything else in ProgramData; pilot unsigned. | D3 |
| U5 | Self-update in P2: cloud target, signed manifest, DB-copy self-test, quiet switch. | D4 |
| U6 | Fixed IPv4 by DHCP reservation, for the hub and every printer; mDNS later. | D6 |
| U7 | D53 nightly backup now; key card; CLI restore. | D7 |
| U8 | The backup carries `branch_api_key` encrypted with the backup key; the backup key and `status_link_key` never. Needs HPA row H-2. | owner 2026-12-18 |
| U9 | After a restore every invoice series continues at least `+10 000` past both the DB and the highest number a person finds on paper; no invoice of either series is issued until an admin confirms. Needs 05 row B-1. | owner 2026-12-18; wording HA5-6 |
| U10 | Firewall: the **staff** port is open on Private and Public profiles, from the local subnet only. The public status port gets its own rule when that feature is switched on (A9b). | owner 2026-12-18; wording HA5-16 |
| U11 | Windows Update active hours **and** the hub's `maintenance_hour` come from each restaurant's opening hours (installer page). | owner 2026-12-18; HA5-17 |

### 1.5 Where this spec differs from the record
| # | Record says | This spec says | Why |
|---|---|---|---|
| S1 | Service runs the hub | Service runs the launcher (A6a) | HA1-1, SR-2. |
| S2 | Rollback after 2 failed starts | Only with nothing but boot events after the switch (A17) | HA1-3, HA3-2. |
| S3 | Restore = DB + replace-hub | Restore = backup pair + key card (A24) | `setup/provision.ts:74` accepts only `new_branch`. |
| S4 | Key card at setup | Admin → Backup, direct LAN send, confirmed by the person (A23) | HA4-9, HA5-21. |
| S5 | Time check by `w32tm` | Hub clock vs cloud `Date` and vs OS clock (A31) | HA1-7, HA4-8, HA5-8. |
| S6 | Self-update in the pilot | P2 | Schedule. |
| S7 | Linux `Restart=always`, symlink | `Restart=on-failure`, `current.json` | One mechanism (HA4-24). |

---

## §2. Existing architecture that must not change
- Boot steps (Foundation §5.8 1–8), clock guard 3a, the shutdown path `onSigterm` (`engine-host/snapshots.ts`: dropped-line flush, **synchronous** snapshot, `stop()`, `exit`). Where stop requests come from and when they are heard changes (A5, row A-1).
- Foundation §5.8 `time-sync.target` holds on Linux; Windows uses A6c + A31.
- The hub's clock is fixed at boot (`lib/clock.ts:18–22`, D48), unchanged; A31 works with it.
- SQLite `WAL`, `synchronous=FULL`, `busy_timeout=5000`; migrations roll forward, one file per transaction, checksums, refuse a DB ahead of the build (`db/migrate.ts:39, 55–58`); pre-migration backups.
- Config fields and writers (HPA §3.10, M58) except §4.3 rows; setup routes; `/health` (fields added only).
- 03c LAN transport, status reads, suspect recovery, `print_jobs` retention; Linux USB unchanged.
- 05 numbering stays `MAX+1` per series and gap-free in normal operation (B13), except the restore jump (row B-1).
- 07's owner sync and its hub reset.
- 09 release model; CI holds no signing or deploy secret.
- Dev and the QA kit keep `node --import tsx` from the checkout; `apps/hub/deploy/hub.service` and `ship-client.sh` stay for the kit.

---

## §3. Domain rules

### 3.1 Host layer
- **A1** Every OS-specific behaviour is a member of `Host` (`src/host/types.ts`): `os`, `paths`, `fsyncDir`, `secureFile`, `onStop`, `nicKind`, `listOwnIPv4`, `hostChecks`, `findBackupVolume`, `usbPrinter`, `flushVolume`, **`service: { start, stop, state }`** and **`lock(path)`** (A6i) (HA17-11), **`isHubOperator(command)`** (HA5-19, HA6-5): Windows: running elevated as Administrators (or as the service account) for every command; Linux: `issue-admin-bootstrap` = uid of the owner of `data_dir`, `restore` = uid 0 (root), which does every file step in a child running as that owner (no `chown`), and stops / starts the unit itself.
- **A2** In `apps/hub/src/**` (tests excluded), `process.platform`, `process.getuid`, `process.geteuid`, `process.getgid` appear only in `src/host/` and `src/launcher/`; `eslint.config.js` `no-restricted-syntax` enforces it.
- **A3** Tests build hubs with `FakeHost`; the Windows host's pure parts are unit-tested on Linux CI.
- **A3a** `win32.ts` runs system queries as `execFile('powershell.exe', ['-NoProfile','-NonInteractive','-Command', <constant>])`, 10 s timeout, JSON output, never a string built from input; parsing reads property values only.
- **A3b** (P-0, HA5-26) On a Windows hub: `SavePrinter` with `connection: 'usb'` → `422 USB_NOT_SUPPORTED_ON_HOST`; the admin form hides "USB"; a `usb` printer row that already exists (a Linux backup restored on Windows) is never forked: its jobs fail at once as `printer_problem`, and `printers_reachable` is red naming it. Linux unchanged.

### 3.1a Bundle and file lookup
- **A3c** Every file the hub reads from its install goes through `appPath(rel)` (`src/lib/app-path.ts`): bundled = relative to `hub.mjs`; dev = relative to the repo. Call sites (checked on `ddda267`): `lib/boot.ts:59` (migrations), `lib/ui-assets.ts:10` (ui-kit), `lib/client-dist.ts:10–23` (client builds), `print/transport/usb.ts:17`, `print/routes.ts:46` (USB child). No other `new URL(…, import.meta.url)` leaving a module's folder remains in `apps/hub/src` (lint rule; T0).
- **A3d** `tsx` is resolved only on the dev path inside the function that forks the USB child; bundled forks `usb-child.mjs` with no `execArgv`.
- **A3e** No library module runs because it is the entry file: the guards in `setup/issue-admin-bootstrap.ts:68–69` and `app-update/cli.ts:134–135` are removed. `src/cli.ts` is the only dispatcher: `run` (default), `issue-admin-bootstrap`, `app-release`, `restore`, `restore-worker` (A24-L), `db-version`, `verify-backup`, `newer-data <file>` (A24a's newer-data check, read-only, JSON out; used by `launcher upgrade` step f, HA16-4), `booted <dir> <restore_id>` (does the DB in `<dir>` hold that `HubRestored`; read-only; HA16-4); ⚠️ Changed by 12r v0.10 (row T-1): `map install <file>` (checks for PMTiles version 3, copies, fsyncs, renames); P2 adds `selftest`, `inspect-seq`, `record-update`. Dev scripts point at `src/bin/issue-admin-bootstrap.ts`, `src/bin/app-release.ts`.
- **A3f** `db/migrate.ts:39`'s "database version is ahead" throws a typed `DbAheadError { user_version, migrations_count }` (HA5-27); boot step 1a catches it for A4's exit `4`.
- **A3g** **A lost DB is never recreated** (HA13-1, HA14-1). `openDb` gains `{ create: boolean }`, default **false**: a missing file throws `DbMissingError`; only the setup phase (before the config is provisioned) passes `create: true`. With a provisioned `config.json`, every opener that **needs the live DB** (`config.data_dir`'s `hub.sqlite`) — boot step 1, `issue-admin-bootstrap`, `app-release` and any later command that needs it — refuses a missing **or 0-byte** file before opening it: `error { msg: 'db_missing', fix: 'pos-hub restore <backup pair>' }`, exit `1`, nothing created. **Not** refusing (HA15-1): `db-version` prints `missing` and exits `0` (I-3 step d); `verify-backup` checks a backup file and never opens the live DB; the restore never needs the live DB — a missing or 0-byte live DB is S4's ("nothing to compare") and A24a's (`DAMAGED`) case; a decrypted or staged copy that is missing or 0 bytes is a bad backup file (`RESTORE_*`), not `db_missing`. **Second guard** (in boot step 1, **before the migrations**; no `events` table counts as no `HubProvisioned`, HA15-4): boot also refuses a provisioned config whose DB has no `HubProvisioned` of `provisioned.branch_id` (setup writes it before the config; a restored DB carries it) → `db_missing`; `db-version` reports a DB without any event as `missing` (I-3 step d). Today `openDb` creates an empty DB (`db/connection.ts:5`, `lib/boot.ts:129`, `setup/issue-admin-bootstrap.ts:32`, `app-update/cli.ts:37`) and the hub would sell 1, 2, 3 again. First setup is unaffected. A lint rule bans `new Database(` outside `db/connection.ts`. **Known limit (HA14-7):** a lost `hub.sqlite-wal` after a kill is not detected (the main file is valid and older); RB-5 / RB-7 say never to copy, move or delete `hub.sqlite` without its `-wal` and `-shm`. **RB-5** (HA15-3): the installer does not leave the site before the first `BackupCompleted` for the local folder **and** the USB drive. **RB-7**: no backup pair exists yet → call support; the developer re-registers the branch. Without a go-back this is today's behaviour; the pilot accepts it.

### 3.2 Process contract
- **A4** Exit codes: `0` only after a stop request completed; `1` boot failed or `stop()` failed; `3` restart requested (provisioning done, A31 clock restart, P2 switch / abort / rollback); `4` DB ahead (the hub writes `run/db-ahead.json { user_version }` first). Anything else = crash.
- **A5** Stop request = `SIGTERM` (Linux), `SIGINT` / `SIGBREAK` (Windows console Ctrl+C), IPC `{ type: 'stop' }`, or IPC `disconnect` (launcher gone; as `usb-child.ts:126`). `host.onStop` is installed **before** `boot()`. During boot (HA5-10) `boot()` runs `await new Promise(setImmediate)` before each step and between migration files, then checks the stop flag; set → close what it opened, exit `0` (with the normal snapshot path once step 3 finished). One long synchronous step (a large replay) cannot be interrupted; the hub's own hard exit (A5a) or the launcher's kill ends it. After boot the first request runs `onSigterm`; later requests are ignored. **Changes 03a §3.12 / AD-33 (row A-1).**
- **A5a** When a stop begins the hub arms its own hard exit: 25 s later `process.exit(1)` if still running (HA5-11: the 25 s limit no longer lives only in the launcher).
- **A6** The service wrapper restarts the launcher on any non-zero exit after 2 s, no start limit (systemd `StartLimitIntervalSec=0`; WinSW 2.12.0's single `<onfailure action="restart" delay="2 sec"/>` repeats, `WrapperService.cs` `OnProcessCompleted`); never after `0`.
- **A6a** **Launcher.** Installed by an installer at a fixed path with its own Node binary; nothing else changes it. Node builtins only. Modes: `run` (the service), `install`, `activate`, `cli`, `config`, **`upgrade`** (I-3, HA16-4) (A6f, A6h, A9a). `run`:
  1. refuses to spawn while `run/restore-in-progress` exists **except** in its phases `finishing` and `done` (A24-S S8, A24b; HA9-6), or while `run/upgrade.json` has `phase: 'going_back'` (exit `1`; HA7-3);
  2. reads `run/child.json`; if its `pid` is alive and its executable path is one of `app/*/pos-hub.exe` (Linux `app/*/bin/node`), waits up to 30 s for it to exit, then kills it (HA5-11);
  3. picks the build (A6b, A6g), spawns `app/<v>/<node> app/<v>/hub.mjs run` (same env, `stdio: ['inherit','inherit','inherit','ipc']`), writes `run/child.json { launcher_pid, pid, version, started_at }` at once;
  4. on its own stop signal: if no child is running (A6c wait) → exit `0` at once (HA5-20); else one IPC `stop`, never an OS signal; waits; exits with the child's code; child alive 30 s later → kill, exit `1`;
  5. `run/ready` (hub, boot step 8, **and the setup phase when it starts listening**, HA16-20: `version`, `pid`; a failed write is tried again every second, HA16-9) is the ready marker, deleted before each spawn; the first `ready` of a version writes `app/<v>/READY_ONCE` (used by I-3 step 5); **any** `ready` whose version is `run/upgrade.json.to` sets its `phase: 'served'` (HA8-12);
  6. during a P2 update applies A17; otherwise relays the child's exit code, except `4` (A6g).
- **A6b** **Which build runs.** `app/current.json` = `{ version }`. In each `app/<v>/`: `COMMITTED` = `{ at, seq }` (`seq` = 1 + the highest existing), optional `REJECTED` = `{ at, reason }` (HA5-2). A **runnable** build = folder exists, `manifest.json` parses with `os` = this OS, every file in `files` exists with its size. A **candidate** = runnable, `COMMITTED`, not `REJECTED`. Order:
  1. during a P2 update (`switching` / `booting_new`): the build A16 / A17 name;
  2. else `current.json`'s build, if runnable;
  3. else the candidate with the highest `COMMITTED.seq`; `error { msg: 'current_json_fallback', chosen }`; rewrites `current.json`;
  4. none → `error { msg: 'no_runnable_build' }`, exit `1`.
- **A6c** **Clock sanity wait.** Before the first spawn: wall time earlier than `max(run/last-stop, manifest.built_at)` → `warn { msg: 'clock_behind' }`, poll every 5 s up to 120 s, then spawn. **Cloud check before the first spawn** (HA8-6): when the cloud answers within 5 s, compare the OS clock with its `Date` header; more than 60 s apart, **or a TLS error `CERT_NOT_YET_VALID` / `CERT_HAS_EXPIRED`** (a clock months off, HA16-10) → `warn { msg: 'os_clock_wrong' }`, wait the same way (5 s polls, up to 120 s), then spawn; the hub then shows A31's red text. This stops most "hub ahead" cases at their source: a hub starting on a wrong Windows clock. `run/last-stop` written when the child exits `0`, only if `run/clock-ok` is younger than 24 h; else deleted.
- **A6d** `manifest.launcher_min`; the launcher writes `run/launcher.json { version, pid }`; `install` refuses a package needing a newer launcher. **Every installer installs its own launcher** (also an older one); before replacing it, the previous launcher folder is kept as `launcher.prev\` (one generation) **only when the installed launcher differs from the package's** (running the same installer again never makes a broken launcher the "previous" one, HA17-10). `launcher upgrade` always runs from the package folder, never from the launcher folder it replaces. The go-back (I-3 step 5) restores `launcher.prev\` first when the new launcher started no child (HA16-11).
- **A6e** **Folder cleanup**: delete an `app/<v>/` only if not named by `current.json`, not `from` / `to` / `old` of `run/upgrade.json` in any phase (HA8-1), not `from` / `to` of a non-final `update-state.json`, and not among the 2 candidates with the highest `seq`; `REJECTED` folders are kept until 2 newer candidates exist; stray `*.partial` and `*.bad` folders are deleted. Every delete re-reads `current.json` and `upgrade.json` first (A6i).
- **A6f** **`launcher install <package dir> [--seed <json>]`** — the only code that writes app folders and pointers. Idempotent (HA5-1):
  1. refuse (exit `2`): `run/restore-in-progress` exists in any phase other than `switched` and `finishing` (and, with the installer's token during `going_back`, the repair of the `old` build in any phase, HA15-2) (HA6-8; there the config is final or the restore only goes forward, so a fixed or newer build may be installed, HA11-1, HA12-4; in `switched` the launcher still spawns nothing and the installer says "now run the restore again"); package `build` 0 (unless `--allow-test`, test packages only); `launcher_min` above this launcher; or `app/<version>/` exists with a readable manifest and a **different** `commit` (an unreadable or empty manifest = a damaged folder, step 3);
  2. `--seed`: write `config.json` if missing (A9) through the config writer (A9a);
  3. delete any `app/<version>.bad/` and `app/<version>.partial/` left by an earlier cut (HA6-8); same version and commit already present (or a damaged folder of this version): if the folder passes the full size + SHA-256 check → keep it (go to step 5); else if it is **not** `current.json`'s → delete it; else (current, damaged; the installer has stopped the service) → rename it to `<version>.bad`;
  4. copy into `app/<version>.partial/` (retry a busy file up to 10 s: antivirus), fsync every file, check size + SHA-256 against the package manifest, rename to `app/<version>/` (retry 10 s);
  5. remove `REJECTED` if present (a person chose this build again); write `COMMITTED` with a new `seq`; write `current.json` (each temp + fsync + rename + `fsyncDir`);
  6. `host.flushVolume()` (Windows `Write-VolumeCache <drive>`; Linux `sync -f <path>`, HA5-25);
  7. cleanup (A6e). Exit `0` ok; `2` refused; `1` failed (nothing points at a new folder).
  Running it again after a cut at any step ends in the same state. **`launcher activate <version> --reason <text>`** (go-back, downgrade): refused while `run/restore-in-progress` exists; the version must be runnable; writes `REJECTED { reason }` into the build `current.json` named, a new `COMMITTED.seq` into `<version>` (removing its `REJECTED`), `current.json`, flush.
- **A6g** **DB ahead.** Child exits `4` → read `run/db-ahead.json`; pick the candidate (never `REJECTED`) with the highest `seq` whose `manifest.migrations_count` ≥ `user_version`; none → exit `1`, `error { msg: 'no_build_for_db', user_version }`; found → `error { msg: 'db_ahead_fallback', chosen }`, rewrite `current.json`, spawn.
- **A6h** **Operator command** (HA5-19). `C:\Program Files\PosHub\pos-hub.cmd` (on the Administrators' `PATH`) and `/usr/bin/pos-hub` set `POS_HUB_HOME`, `POS_HUB_CONFIG` and run `launcher cli <args>`, which runs `app/<v>/<node> app/<v>/hub.mjs <args>` for the build A6b picks (the run rules, without spawning the service), or for `--build <version>` when given (used by the go-back, HA6-3). CLI subcommands check `host.isHubOperator()`: `issue-admin-bootstrap` (M72, row H-2), `restore`. Secrets are prompted, never arguments (`--key-file` only for tests).
- **A6i** **Operator lock** (HA8-3, HA9-1, HA9-7, HA10-6, HA16-5, HA17-1). **Two files**: `run/operator.lock` is an **empty** file held as an exclusive OS lock for the whole command by `host.lock()`; `run/operator.json` = `{ token, pid, kind, command, started_at }`, written with A9a right after the lock is taken and removed before it is released (never locked, always readable). The OS frees the lock when the process exits, crashes or the PC restarts: no stale rule. **Mechanism** (Node 22 has no file-lock function and the launcher uses builtins only): Linux — the command re-executes itself under `flock -xn 3` on an inherited descriptor (run in the v0.17 check: a second process refused, the lock free after `SIGKILL`); Windows — a small helper process (`powershell -NoProfile`, `[IO.File]::Open(<lock>, OpenOrCreate, ReadWrite, None)`) started by the command, which holds the handle, watches the parent PID and exits with it; spike S2 confirms this, else the mechanism S2 finds. Taken **before any question** by `restore` (every mode), `launcher install`, `launcher activate` and `launcher upgrade`. Not available → refuse `OPERATOR_BUSY` with the command and start time from `operator.json` ("another window" when absent): "close that window, then run again". A new holder removes a leftover `operator.json` before anything else (HA18-5). On Linux `operator.json` belongs to the hub user (`0600`, root reads it anyway) and a try-lock opens the lock file read-only (HA18-2). **Passing it on** (HA9-1): a holder starts its child commands with `--lock <token>`; a child accepts it when the token equals `operator.json`'s **and** the lock is held (a try-lock fails), and then neither takes nor releases it; such a child stops before its next change when its parent is gone (IPC `disconnect`, as A5) (HA18-5). In addition, every folder delete and every `config.json` / `current.json` write re-reads `config.json`, `current.json`, `upgrade.json` and the journal immediately before acting, and never deletes a folder that `config.data_dir` or `current.json` names.
- **A6j** **Unreadable run files** (HA16-3). A file in `run\` that cannot be parsed (0 bytes, bad JSON, wrong shape) is renamed to `<name>.bad-<time>` and logged (`error { msg: 'run_file_bad', name }`) by the first launcher mode or command that reads it, under the operator lock where that command takes one; then it is read as: **journal** `restore-in-progress` → **absent, always** (HA17-5): the hub's own checks (A24c `restored.json` and `restored_db_short`, A3g) and A24a's live-set rules cover a restore cut in the middle; unfinished `data-*` folders stay (RB-7 removes them by hand); **`upgrade.json`** → absent (step 5's candidate rule finds `old` again); **`operator.json`, `child.json`, `boot.json`, `clock-ok`, `clock-restart`, `last-stop`, `ready`, `db-ahead.json`, `launcher.json`** → absent. A file the launcher cannot rename (antivirus) is retried as A9a; never a reason to spawn nothing for longer than that.

### 3.3 Folder layout
```
Windows                                              Linux
C:\Program Files\PosHub\                             /usr/lib/pos-hub/launcher/{node,launcher.mjs}
  pos-hub-service.exe (WinSW 2.12.0)  .xml           /usr/bin/pos-hub
  pos-hub.cmd                                        /etc/systemd/system/pos-hub.service
  launcher\pos-hub-launcher.exe  launcher.mjs        /etc/systemd/system/media-posbackup.{mount,automount}
C:\ProgramData\PosHub\               (POS_HUB_HOME)  /var/lib/pos-hub/      /etc/pos-hub/ (owner poshub)
  config.json                                        /etc/pos-hub/config.json
  data\  data-<id>\ (hub.sqlite, -wal, -shm, …)       data/  data-<id>/ …
  backups\  logs\                                    backups/  (journald)
  app\<version>\{…,COMMITTED,REJECTED,READY_ONCE}    app/<version>/ …
  app\current.json                                   app/current.json
  run\ready child.json boot.json launcher.json       run/ …
      last-stop clock-ok clock-restart db-ahead.json
      restore-in-progress upgrade.json
  updates\  update-state.json (P2)                   updates/  update-state.json (P2)
```
- **A7** `app\<version>\`: `pos-hub.exe` (Linux `bin/node`), `hub.mjs`, `usb-child.mjs` (Linux), `node_modules\better-sqlite3\` with **only** this OS's prebuild (`prebuilds/<os>-x64.node`), `node_modules\@node-rs\argon2\` + its platform package (`argon2-win32-x64-msvc` / `argon2-linux-x64-gnu`), `db\migrations\*.sql`, `ui-kit\`, `client\dist\<app>\` for every app `client-dist.ts` serves, `manifest.json` (+ `manifest.sig` in P2). Native packages pinned by the lockfile's integrity (HA5-14); `pnpm-workspace.yaml` sets `supportedArchitectures: { os: [current, win32, linux], cpu: [x64] }` so both OSes' platform packages are installed on any build machine (HA16-6).
- **A7a** `manifest.json` = `{ version, build, commit, os, node, built_at, launcher_min, migrations_count, min_client_version, test, files: { <path>: { size, sha256 } } }`.
- **A8** ACL (Windows): `C:\ProgramData\PosHub` inheritance off; Full SYSTEM, Administrators; Modify the service account; nothing for Users. Program Files not writable by the service account. Linux: `/var/lib/pos-hub` and **`/etc/pos-hub`** owner `poshub` `0750` (the config is replaced by temp + rename in that folder, HA5-25); `config.json` `0600`; `/usr/lib/pos-hub` root. Accepted risk: the service account can modify `app\`; the launcher is out of its reach.
- **A9** **Seed config.** "Missing" = absent, **or** unparseable and without a `provisioned` block (then moved to `config.json.bad`, HA5-22). Seed: `cloud_base_url` `https://pos.linecard.co`, `http_port` 3000, `data_dir`, `backup_dir` = the local folders, `maintenance_hour` and `opening_hours { opens, closes }` from the installer page (A9c), `cors_origins` default; `min_client_version` = the manifest's. An existing config is never rewritten by an installer, except `maintenance_hour` by "Change settings" (A9c). Installers never write `advertised_host`, `guest_network_cidrs`, `provisioned`. `backup_dir` is the local folder on both hosts; the USB copy goes only to A22's volume.
- **A9a** **Config writer** (one function, in the launcher's `config` mode and in the hub's `config/write.ts`): temp + fsync + rename + `fsyncDir` + owner-only. Used by `install --seed`, "Change settings", the restore's switch and abort (A24 S7, A24b). **Every A9a-style write and S6's folder rename retry `EPERM` / `EACCES` / `EBUSY` for up to 10 s** (antivirus holding the file, HA16-9). A failed write of `boot.json`, `clock-ok`, `clock-restart` or `last-stop` is logged and never stops the hub.
- **A9b** **Firewall** (U10, HA5-16): the installer deletes the rule named `POS Hub` and adds it for `http_port` only, `profile=private,public remoteip=localsubnet`. The public status port's rule (`POS Hub guest`, `remoteip` = `guest_network_cidrs` + local subnet) is written by whoever switches `public_status` on (HPA M97, not built); until then no rule.
- **A9c** **Opening hours** (U11, HA5-17): the installer page takes "opens at" / "closes at", rounds **outwards** to whole hours and stores `opening_hours = { opens, closes }` (whole hours 0–23; **`closes` < `opens` = closes after midnight**, e.g. 12–3 = open 12:00 to 03:00 next day, common in Pakistan; `opens` = `closes` = open 24 h; owner 2026-12-18); active hours = the open period capped at 18 h ending at closing; `maintenance_hour` = 4 if 04:00–05:00 is closed, else the first full closed hour after closing; no full closed hour (open 24 h, or a short closed gap after rounding) → the closing hour, or 4 for 24 h, and the page says that the backup will run while the restaurant may be open (HA6-16). "Change settings" (installer repair mode) updates active hours, `maintenance_hour` and `opening_hours`, service stopped, through A9a. `opening_hours` is read by A31.
- **A9d** `min_client_version` in force = the higher of the config value and the running build's manifest value (HA5-18).
- **A9e** `config/schema.ts` gains the fields of this spec (`key_card_printed_at`, `opening_hours`: `{ opens, closes }` as A9c), so every writer keeps them (HA5-24). After a restore, fields not in the backup pair take the seed's values (`auth.*` defaults, `maintenance_hour` from this PC's seed, `public_status` off); `status_link_key` is absent until HPA M100's boot step 0 exists.

### 3.4 Version identity
- **A10** `build` positive integer, `version` = `0.<build>.0`. Part P: `package-hub.mjs <os> --build <n>` with `n` = `apps/hub/deploy/BUILD`, clean tree, `n` above the last packaged build. `--test [--build <n>]` (HA5-14, HA17-11): build `n` (default 1), dirty tree allowed, the running Node binary copied (no download), `manifest.test = true`; `launcher install` accepts it only with `--allow-test`. **Event versions** (HA9-11; the packaging check is dropped, run 10 angle 8): `db-version` also prints the newest `schema_version` per event type found in `events`, and the go-back compares them with the old build's registry (step d). P2: `build` = `github.run_number` + the last Part P number. Dev: `0.0.0`, refused by `install`.

### 3.4a Quiet state
- **A15a** Person event = `device_id <> 'hub' OR actor_id IS NOT NULL`; `last_person_event_at` = its `recorded_at`; in memory, and at boot `SELECT recorded_at FROM events WHERE branch_id = ? AND (device_id <> 'hub' OR actor_id IS NOT NULL) ORDER BY seq DESC LIMIT 1` (`SEARCH … events_branch_seq`).
- **A15b** `quietState(now, facts) → { ok, reason, idle_minutes }`, pure (`src/lifecycle/quiet.ts`). `facts` = `{ last_person_event_at, business_day_open, open_orders, open_shifts, local_hour, maintenance_hour }`; `open_orders` = 05's `UNBILLED` predicate (`billed_at IS NULL AND cancelled_at IS NULL AND carried_over = 0`); `open_shifts` = 05's `OPEN_SHIFTS`. First failing rule wins: (1) idle < 30 → `recent_activity`; (2) no business day open → `ok` (carried orders are parked overnight); (3) `local_hour` ≠ `maintenance_hour` → `day_open`; (4) open orders or shifts → `open_items`; (5) `ok`.
- **A15c** `/health` (provisioned) carries `quiet`. **A15d** "idle n" = `idle_minutes ≥ n`. **A15** P2's safe window = `quiet.ok`.

### 3.4b Boot progress (HA5-3)
- **A15e** The hub writes `run/boot.json { pid, version, step, migration, at }` at each boot step and before each migration file (A9a-style atomic write; a failed write is logged and the boot goes on, HA16-9). "Booting" = that `pid` is alive and `step` < 8.

### 3.5 Update state machine (Part P2, carried in full)
```
idle ─target build > running─► downloading ─verified (A13)─► staged ─selftest 0 (A14)─► waiting_window
  ▲      │ fail: retry next poll, max 3/day                     │ fail → failed(reason) │ quiet.ok
  │                                                             ▼                       ▼
  │                                                          failed ◄─ not quiet after freeze ─ switching
  │                                                                     (exit 3, no switch)     │ backup ok, current.json→to, exit 3
  └─ committed ◄─ ready + alive 180 s ────────────────────────────────────────────── booting_new (attempt n)
                                                       2nd exit before ready │
                                        ┌────────────────────────────────────┴──────────────┐
                            only boot events since switch                       other events exist
                                        ▼                                                    ▼
                    rolled_back (DB restored via A24 S6–S7-style switch, current.json→from)  failed_needs_human
```
- **A11** `update-state.json` = `{ state, from, to, build, attempt, backup_file, backup_max_seq, reason, at }`, written by A9a's method. One update at a time. The hub writes `downloading`…`booting_new`; the launcher writes attempts, `committed`, `rolled_back`, `failed_needs_human`.
- **A12** Target from the config poll; only forward; lower `build` only with a signed `rollback: true`; same `build` other `commit` → refused.
- **A13** Download when idle 5 or in `maintenance_hour`; archive SHA-256 = target; `manifest.sig` valid ed25519 over `manifest.json` by a key in `update/keys.ts` (two slots); manifest `os`, `version`, `build`, `commit` = target; `launcher_min` ≤ installed; every file hash. Mismatch → `failed`.
- **A14** `selftest --db updates/selftest.sqlite` (online-backup copy): §5.8 steps 1–4 only, loads every native, exits `0` in 120 s; never listens, starts no worker, opens no socket. Copy deleted.
- **A16** Switch: freeze listeners, ticks, workers; re-check `quiet.ok` (fails → `waiting_window`, exit `3`); encrypted pre-update backup with `max_seq`; `switching`; `launcher activate`'s pointer write without `REJECTED` (`current.json` → `to`); `booting_new` attempt 0; exit `3`. Power cut in `switching`: `current.json` = `to` → `booting_new`; = `from` → `waiting_window`.
- **A17** Launcher: `ready` with `version = to` and alive 180 s → new `COMMITTED.seq` for `to`, `committed`; the hub then writes `HubUpdated` and runs A6e. Second exit before ready → `inspect-seq` (read-only, no migration check): `SELECT MAX(seq) FROM events WHERE branch_id = ? AND event_type NOT IN ('HubStarted','ClockAlarm')` ≤ `backup_max_seq` → stage the pre-update backup as a data folder and switch to it (A24 S6–S7 rules; the previous data folder stays untouched), `REJECTED` on `to`, `current.json` → `from`, `rolled_back`, `from` writes `HubUpdateRolledBack`; else `failed_needs_human` (keep spawning `to`, S-4 reports).
- **A18** No automatic rollback after `committed`; RB-6's manual path = `launcher activate` + RB-7.

### 3.6 Nightly backup (D53)
- **A19** **When** (HA16-2, owner 2026-12-18: the hub PC is switched off at night): (1) right after `close-business-day` commits (05), at once — the restaurant is closing, nothing waits for `quiet.ok`; (2) at `maintenance_hour` (Part P `backup_time`, F-4) when the PC is on; (3) by A22a's catch-up. Each run the hub writes a **pair** to `backups\` and, when found, to `<POSBACKUP>\pos-backups\`: `pos-<branch_id>-<YYYYMMDD>-<HHmm>.sqlite.enc` and `….config.enc` (`provisioned` incl. `branch_api_key`, `advertised_host`, `guest_network_cidrs`, `cloud_base_url`, `http_port`; never `backup_encryption_key` or `status_link_key`), AES-256-GCM with `backup_encryption_key`. **`backup_at`** of a restore = the time of the newest event in the restored DB (pair and pre-migrate file alike; the earliest possible value, so A24e's jump is never too small; HA17-12).
- **A19a** The plaintext copy is made through the writer connection (`deps.db.backup()`) into `data_dir\nightly-<ts>.sqlite`, encrypted **once** into the local `backups\` (as `.new`), deleted; the USB files are **byte copies** of the local encrypted files (HA6-9: each encryption has its own IV, so two encryptions never match).
- **A19b** (HA5-13) Each destination: both files written as `….enc.new`; the DB file verified (A20); then rename the config file, then the DB file (a final DB file implies its config file). Names carry the time, so a second run on a date never overwrites the first.
- **A20** Verify in a child process (HA5-12): `hub.mjs verify-backup <file> [--min-seq <n>]` decrypts to `data_dir\nightly-verify-<ts>.sqlite`, `PRAGMA integrity_check` = `ok`, and with `--min-seq` also `MAX(seq)` ≥ n, deletes the temp file, exits `0`. The nightly job passes the live max at its start; the go-back passes none (HA7-3 a). The local file is checked fully; the USB copy is checked by SHA-256 equality with the local file it was copied from.
- **A20a** Boot sweeps `data_dir\nightly-*`, `data_dir\restore-*`, `*.enc.new` and `*.tmp` in both destinations.
- **A20b** Pruning per destination (HA17-4): keep the newest pair of each of the last **7 business days** that have a `BackupCompleted`; pairs of a business day that is still open count per **calendar** day, and "today" = the calendar day (HA18-4); every pair of today is kept; never delete a file with no matching event (a restored hub's older files) unless more than 30 files are there, then oldest first.
- **A21** `BackupCompleted { destination, file, max_seq, bytes }` / `BackupFailed { destination, reason }`.
- **A22** `POSBACKUP` by volume label (Windows `Get-Volume`; Linux: look for `/dev/disk/by-label/POSBACKUP` first and touch the automount `/media/posbackup` only when it exists, device timeout 5 s, HA16-14); not found → `BackupFailed usb not_found`. RB-5: exFAT.
- **A22a** **Catch-up** (HA6-17, HA16-2, HA17-4, HA17-8): checked at boot step 8 and every 10 min, **per destination**. No local `BackupCompleted` at all (a new hub, a pre-migrate restore) = overdue. A destination's newest `BackupCompleted` older than 20 h → run at the next `quiet.ok`; **at boot step 8 an overdue backup runs at once, also with the day open** (a day nobody closed; the PC starts before opening); older than 48 h → at once, also while the restaurant works (run 10 measured a 1 GB DB in 3.3 s, longest stall 64 ms; S2 measures it on the mini PC). **A destination is tried again by the catch-up at most every 6 h** after a `BackupFailed`, and when a `POSBACKUP` volume appears (at most once an hour); the run right after the day close always tries both destinations (HA18-7). **When only the USB copy is overdue**, the newest good local pair is byte-copied to the stick (A19b's `.new` + verify + rename) — no new DB copy. The day-close result and the admin screen show the backup state (§8, row B-2).
- **A22b** **Backup age alarm** (HA16-2; Foundation D53): host check `backup_age` per destination (local, USB): age = from the **pair's own time** (its file name), not the copy time (HA18-7); amber when the newest `BackupCompleted` is older than 26 h, red older than 48 h, **red when that destination never had one** (HA17-12), detail = its time and the last `BackupFailed.reason` since; red is also a banner on admin home. The hub sends `meta.last_backup_at` (both destinations) in the 07 heartbeat; the owner alert after **30 h** without a good local or USB backup is 07's (row O-2; owner 2026-12-18: 30 h instead of D53's 24 h, because the backup now follows the day close and 24 h raised 24 false alarms in 60 simulated days; HA17-7).
- **A23** **Key card** (HA5-21). Admin → Backup → choose an active LAN receipt printer → `POST /admin/commands/print-key-card { printer_id }` (admin, `manage-devices`): renders branch name, date, the key as Crockford base-32 groups **plus one check group**, and a QR; sends it directly over 03c's LAN transport (status read after, as the test print); nothing written to `print_jobs` or any table. Send failure → `409 KEY_CARD_NOT_PRINTED`. Sent → the screen asks for the **last 4 characters of the card**; `POST /admin/commands/confirm-key-card { last4 }` matches → `key_card_printed_at` in config; no match → `409 KEY_CARD_MISMATCH`. Until then admin home shows "Backup key card not printed". Host check `key_card` turns amber 180 days after `key_card_printed_at`: "print the key card again" (thermal paper fades, HA16-13). The check group lets the restore CLI reject a typo before any decrypt.
- **A23a** Accepted risk (U8): drive + card = the hub's identity; RB-5: card away from the hub, and the key also written by hand (or photographed) and kept apart from the USB drive (HA16-13). The key card crosses the LAN unencrypted on its way to the printer: accepted with this risk (HA16-21). Lost both → re-register the branch (L-12; Q6).

### 3.6a Restore by data folder (D-3, D-4) — redesigned in v0.8
- **A24** **Principle** (HA7-1, HA7-2, HA7-6, HA7-7; v0.11). A restore never moves, renames or writes a file of the live data set. It builds a complete new data folder `<home>\data-<id>\` (Linux `/var/lib/pos-hub/data-<id>/`) and switches the hub to it with **one** atomic write of `config.json` (A9a): the new config's `data_dir` names the folder (the hub reads its data only through `config.data_dir`). **Before the switch** `--abort` deletes what the restore made (A24b). **After the switch the restore only goes forward**: running it again finishes it; nothing in Part P switches back. The previous data folder is never touched and stays as history (A24-P); going back to it is **L-14** (owner 2026-12-18), meanwhile RB-7's support step (A24f). The **config is the single truth** about which data set is live: every decision on a second run reads `config.data_dir`, never a step counter alone. **A refusal changes nothing**: every check of a command runs before it writes the journal, the config or a folder (HA10-1).
- **A24-J** Journal `run/restore-in-progress` = `{ id, mode: 'pair' | 'pre_migrate', inputs: [name, sha256], force, damaged, live_before, staged_dir, phase: 'staging' | 'switched' | 'finishing' | 'aborting' | 'done', hold, prior, backup_max_seq, backup_at }`, written with A9a. `staged_dir` = the folder this restore **created** and S7 makes live; `live_before` = the `data_dir` of the config that was live when the journal began (A24a's "live set" reads it even when the staged folder and its `previous-config.json` are gone, HA13-4). `damaged` is stored once and taken from the journal on every continue, never compared with the command (HA13-6). Phase order: `staging` → `switched` (written **before** S7's config write) → `finishing` → `done`; and `staging` → `aborting` → `done`. **`switched` and `finishing` never go back** to `staging` or `aborting`; `finishing` → `switched` happens only for a forward restage (A24-0 rule R; HA11-1). **No go-back is started while a journal exists** (I-3 step 5, HA12-1). A restage writes its new `id`, `staged_dir`, `inputs` and backup fields into the journal **only in S7's journal write** (HA11-5); until then the journal still names the folder of the earlier switch, and an unfinished new folder is left for A24-P. On every restage the journal's `hold` is true if it was true or the new staging says so, and `prior` keeps per series the higher value (HA11-2). While the journal exists the launcher spawns no hub except in `finishing` / `done` (A6a step 1); `launcher activate` refuses in every phase, `launcher install` in every phase but `switched` and `finishing` (A6f), with or without the lock token (I-3 step i runs after step h has removed the journal, HA10-10).
- **A24-0** **Start or continue.** `pos-hub restore …` (operator, A6h; key prompted; lock A6i). (0) `run/upgrade.json` says `going_back` and the command was not given the installer's lock token → refuse `RESTORE_GO_BACK_OPEN` before any write: "an upgrade is being undone: run the installer again first" (HA11-3). (1) Reads `config.json` before anything else (HA8-4): missing or unreadable → no journal yet; the person is told and types `DAMAGED`; the run goes on with `previous-config.json` = the damaged bytes (none if missing) and S4 treats the live set as "unknown". (2) Reads the journal (an unreadable one by A6j): none → new restore; `phase: 'done'` → start the service if it is stopped, remove the journal, then go on as with none (HA10-5); `phase: 'aborting'` → refuse `RESTORE_UNFINISHED` ("run `--abort`"); `staging` with the same `mode`, inputs and `force` (`damaged` is not compared, HA13-6; the installer asks again for the two files and the key, HA8-17) → redo from S2 (staging rebuilt from scratch); `switched` or `finishing` → **rule R** when the command's mode is the journal's (`pair`: any pair; `pre_migrate`: the installer's step h with the same file **name** and `force`), else refuse `RESTORE_UNFINISHED`. Refusals write nothing. **Rule R — after the switch, one rule** (v0.16's F1–F3; run 10 angle 8; HA11-1, HA12-1, HA12-5, HA12-6, HA13-2, HA13-3, HA14-5): (a) while A15e says the hub is booting, wait as S8 does (never stop a booting hub); stop the service; (b) check `staged_dir` by S7a's checks; for `pair`, a config that names `staged_dir` but has no `provisioned` block for the backup's branch is not switched yet (HA17-3); in `finishing` this restore's `HubRestored` in the DB counts for `restored.json`, and then an unreadable `restored.json` is deleted (the hold is in the DB); (c) good and the inputs are the journal's → when the config is not switched yet, S7's config write first — for `pair` from `config.enc` decrypted again with the checked key (S7's own write; on a new PC the live config is only the seed, HA17-3), for `pre_migrate` the live config with only `data_dir` changed (no file needed) — then S8 (or `--no-start`'s end); (d) otherwise → **stage again** from S2 with the files given (S3 needs them and the key; the journal takes the new folder only in S7, A24-J), **held** whenever the inputs differ from the journal's or a hub has booted on any folder of this journal; the earlier folder stays as history. (e) R fails (exit `2`): when the folder the config names holds this restore's `HubRestored`, start the service again before exiting (a booted, possibly selling hub is never left stopped). With no journal, `restore --abort` starts the service if it is stopped (not with `--from-installer`) and says "nothing is unfinished" (HA8-7, HA11-7); a restore command with no journal is always a new restore (HA9-14).
- **A24-S** Steps of `pos-hub restore <db.enc> <config.enc>` (`mode: 'pair'`):
  1. **S1** write the journal (`phase: 'staging'`, `staged_dir` = `data-<id>`).
  2. **S2** stop the service through the service manager; wait up to 60 s for the PIDs in `run/child.json` / `run/launcher.json` **whose executable path is a hub or launcher binary** (A6a step 2's rule; a reused PID is ignored, HA7-12). Timeout → early end, `RESTORE_HUB_RUNNING`.
  3. **S3** on every run that has not switched yet and on every restage of S7a (a continue whose config already names `staged_dir` skips S2–S7: S7 stored the checked key; HA7-11, HA8-17): check the key's check group, decrypt `config.enc` and the DB with it into `staged_dir.tmp\`; `integrity_check`; the DB's `user_version` ≤ this build's `migrations_count` (`RESTORE_BUILD_TOO_OLD`); free disk ≥ the backup DB size + the largest data set on this PC + 10 % (HA9-9); `ENOSPC` anywhere before S7 is an early end with "not enough disk space", never "damaged"; record `backup_max_seq`, `backup_at`. Any failure → early end.
  4. **S4** **This PC's data sets** (HA8-4, HA8-8, HA8-9): every folder `data` and `data-*` under `<home>` except names ending in `.tmp` (HA12-7) is read through a **copy** of its DB set in `staged_dir.tmp\check-<name>\`, **one folder at a time, each copy deleted before the next** (HA9-9; the live files are never opened, so not even `-shm` changes). A folder with no DB file → nothing to compare (HA8-17). For the live set (the config's `data_dir`) and any other set of the branch: another `branch_id`, or a newest `event_id` not in the backup → show branch, the count of its events the backup lacks, the last time, and "these stay in <folder> and are not used; going back to them later is a support step"; the person types the count (HA6-11). A set that cannot be read → named; the person types `DAMAGED` (HA7-6). `prior` = per series the highest invoice number and stored floor of every readable set **of this branch** (HA9-14) (no floor table → no floor) plus the `prior` of the live set's newest `HubRestored` and of any `restored.json` in a set (a restore not yet booted; HA12-2); unreadable sets listed in `prior.unread`. (The v0.10 offer "use this folder instead of the backup" is removed: L-14.)
  5. **S5** ask `OLD HUB IS OFF`.
  6. **S6** **Stage** (inside `staged_dir`, rebuilt from scratch on each run; before deleting an old `staged_dir` re-read the config and never delete the folder it names, A6i; **a folder whose DB holds a `HubRestored` — a hub booted in it — is never deleted by a restore: staging again then uses a new `id` and a new `staged_dir`**, HA9-2): rename `staged_dir.tmp` → `staged_dir` (check copies removed); copy `apk\` from the live folder when readable (HA8-11) (⚠️ Changed by 12r v0.10 (row T-1): not `map\`); write `restored.json { restore_id: id, mode, hold: true, backup_max_seq, backup_at, prior }` (A9a); write `previous-config.json` = a byte copy of the config that was live **before this journal began** (A9a; absent when the config was missing; on a restage in phase `switched`, copied from the earlier `staged_dir`'s `previous-config.json`, never from the switched config); it is used only by RB-7's support step; fsync the DB, `fsyncDir` of `staged_dir` and `<home>`, `host.flushVolume()` (HA8-14); write `STAGED` last. **No admin link is written into the staged DB** (HA8-2: it is not migrated yet).
  7. **S7** **Switch**: journal `phase: 'switched'` (A9a) **first**; then write `config.json` (A9a) = the backup's fields + this PC's seed fields (A9e) + `backup_encryption_key` (this run's checked key) + `data_dir = staged_dir`. This one write is the restore. From here the restore only goes forward.
  7a. **S7a** (a continue in phase `switched`, or in `finishing` before any boot (R); HA8-14, HA9-2, HA10-1, HA10-3, HA11-1): after the service is stopped as in S2, `STAGED` present, the DB (through a copy) opens with the backup's `branch_id` and `MAX(seq)` ≥ `backup_max_seq`, its `user_version` ≤ the running build's `migrations_count` (a build installed in `finishing` may be older than the DB, HA12-3), and `restored.json` is readable **or**, in `finishing`, this restore's `HubRestored` is in the DB. All true → S8. Otherwise **stage again**: from S2 with a new `id` (S3 needs the two files and the key again; the journal takes the new folder only in S7, A24-J), then S7 switches to the new folder; the failed folder is kept as history (A24-P). The `user_version` check reads the header only, so the running build never opens a DB newer than itself. A failure while staging again (a wrong key, a damaged file) keeps the journal as it was, leaves the service stopped and exits `2` with the reason and "run the restore again with this or another good backup pair (R); if none works, call support" — the hub cannot sell on a folder that failed S7a.
  8. **S8** journal `phase: 'finishing'`; start the service. The 180 s limit starts when `run/child.json` shows the new child (the launcher's clock wait comes before it, HA9-10; the CLI shows "waiting for the PC's clock" meanwhile); no new child within 5 min of the service start counts as "not `ready` in time" (HA10-8). Wait for `ready` (migrations have run); issue the admin link through the running hub's own command (`issue-admin-bootstrap --reason restore`, M72) and print it with **only** `http://localhost:<port>/…` and the restored `advertised_host` — the hosts the hub accepts (M45, `lib/net.ts:52–59`); when `advertised_host` is not one of this PC's addresses, say so and point to Admin → Change settings (A25, HA16-7); **then** remove the journal (HA8-7). A `--pre-migrate` restore issues no link; with `--no-start` the journal is removed at once (HA9-14). Not `ready` in time → the journal stays (`finishing`); running again continues by R (no booted hub → S7a; else S8 only after R's stop and check: start, check `ready`, print a link, remove the journal; HA17-12) and never switches back (HA9-2); another good pair goes forward by R; a fixed build can be installed (A6f) and the restore run again (HA11-1). `--abort` is refused in `finishing` (A24b).
  **Early end** (only in phase `staging`): delete `staged_dir.tmp` and `staged_dir`; journal `phase: 'done'`; start the service; remove the journal; exit `2` with the reason (HA9-6). Nothing of the live set was touched. In `switched` a failure is not an early end (S7a).
- **A24a** `pos-hub restore --pre-migrate <file> [--force] [--damaged-confirmed] [--no-start]` (`mode: 'pre_migrate'`, used by the go-back; `force` and `damaged` stored in the journal and part of "same inputs", HA11-2, HA12-7): S1–S3 with this hub's key from `config.json`; `prior` collected as in S4 (HA8-8). **The live set** for this rule = the journal's `live_before` (HA13-4), never a folder of an earlier switch of the same journal (HA11-2). Instead of S4 / S5: the live set **cannot be read** — damaged, no DB file, an empty one (HA12-2), or **a DB that does not contain the file's newest event** (its `event_id` at the file's `MAX(seq)`: the live DB has lost data, e.g. one recreated before A3g; in an ordinary go-back the live DB always contains it, because the file is a copy of it; HA13-1) → named; the person types `DAMAGED` (the installer passes `--damaged-confirmed` after step f asked; HA12-7); **newer data** = person events (A15a) or invoice events in the live DB with `seq` above the file's `MAX(seq)` → refuse `RESTORE_NEWER_DATA { events, last_at }` (early end) unless `--force`; other events are listed only (HA6-10). `hold` = true when any of these holds: `--force`; invoice events are newer; the live set is **held** — A24d (a `HubRestored` with `hold: true` and no later `RestoreConfirmed`) **or** a `restored.json` with `hold: true` in it (a restore not yet booted; its `prior` is collected too, HA12-2); the live set could not be read; `damaged` is set in the journal (HA13-5); the live set has a `restored.json` that cannot be parsed (HA13-5); the journal already says `hold: true`; a restage from `finishing` whose `staged_dir` has no `restored.json` (a hub booted there and may have sold, HA12-2). Else false (an ordinary go-back). `restored.json` is **always** written, with that `hold` (HA7-13). S7's new config = the live config with only `data_dir` changed. S8 starts the service unless `--no-start`. No `go_back` mark is written anywhere (HA10-9).
- **A24b** `pos-hub restore --abort` (HA7-1, HA10-1): allowed only in phase `staging`, or to continue `aborting`. In `switched` or `finishing` it **refuses `RESTORE_SWITCHED` and writes nothing**: "the restore has already switched to the backup; run the same restore again to finish it" (going back is L-14 / RB-7). `done` → A24-0's rule. Otherwise: journal `phase: 'aborting'`; delete `staged_dir.tmp` and `staged_dir` (re-read the config first, A6i; never the folder the config names, never a folder holding a `HubRestored`); journal `phase: 'done'`; start the service unless `--from-installer`; remove the journal (HA9-6). Every step only deletes what this restore made, so it cannot be refused and it can be repeated after a cut.
  - A go-back's restore (`run/upgrade.json` `phase: 'going_back'`) is aborted only by the installer: `launcher cli --build <old> restore --abort --from-installer --lock <token>` (HA9-1, HA10-3); a plain `--abort` refuses and names the installer. `--from-installer` leaves the service stopped; the installer then writes `upgrade.json` `phase: 'installing'` and starts it (I-3 h).
- **A24-L** **Linux** (HA6-5, HA7-8, HA8-13; built and gate-tested in Part P, its live check L16 is the condition for the first Linux hub, not the pilot, L-15): `pos-hub` is the launcher's `cli`, which the hub user cannot change (A8). Run as root, it **only** drives the service manager and waits for PIDs; every other launcher mode — `install`, `activate`, `cli` (`db-version`, `verify-backup`, `restore-worker`, `issue-admin-bootstrap`) — and every file it writes (`upgrade.json`, the journal, data folders, config) run as the owner of `POS_HUB_HOME` (uid / gid; known without a config, HA9-12), so root never runs hub code and every file belongs to the hub user. `launcher upgrade` (HA17-11) runs as root only for the service manager and for replacing `/usr/lib/pos-hub/launcher/`; every step that writes into `POS_HUB_HOME` (`upgrade.json`, `install`, `activate`, the restore, the question files) is a child run as the owner of `POS_HUB_HOME`. Backup files must be readable by that user: RB-7 says to copy them into `/var/lib/pos-hub/restore-in/`. Windows: an elevated Administrator runs the CLI (an Administrator already controls the machine; recorded with A8's accepted risk).
- **A24-P** **No pruning of data folders in the pilot** (HA16-15, owner 2026-12-18; L-15). Old `data` / `data-*` folders stay; RB-7: the developer deletes them by hand after the hold is confirmed, never the folder `config.data_dir` names or one a journal or `upgrade.json` names. Host check `backup_volume` shows their total size.
- **A24c** **First boot after a restore**: `<data_dir>\restored.json` present but not parseable → do not start: `error { msg: 'restored_json_unreadable', fix: 'pos-hub restore <the same files>' }`, exit `1` (HA13-5); once this restore's `HubRestored` is in the DB, R deletes such a file (HA14-5). Present → **before the migrations** (boot step 2) the hub reads the DB's `MAX(seq)` (no DB file or no events table = 0); below `restored.json.backup_max_seq` → do not start: `error { msg: 'restored_db_short', fix: 'pos-hub restore <the same files> (or the installer again after a go-back)' }`, exit `1`, and host check text names that command (A24-0 R stages again when a journal exists; after `--no-start` none exists and running the same `--pre-migrate` again restages, HA11-4, HA12-7). Else after boot step 4 the hub writes `HubRestored { restore_id, source: mode, hold, restored_max_seq, backup_at, prior }` unless an event with this `restore_id` already exists (HA7-14), then deletes the file.
- **A24d** **The hold is derived from the DB**: held = a `HubRestored` with `hold: true` and no later `RestoreConfirmed`. It is read **once at boot** from stream `hub` (§5; an index lookup, never a scan of the event log) and kept in memory; `RestoreConfirmed` clears it in the same transaction (HA16-8). While held: 05's `nextInvoiceNumber` (row B-1) throws `RESTORE_HOLD` for both series; the fiscal worker runs and skips each pass while held; the desk shows "This hub was restored. Ask the manager to confirm before billing." (§8); admin home and Admin → Backup show the banner and **Confirm**; when `prior` could not be read from a damaged set, the banner adds "The old numbers could not be read: check the paper receipts" (HA7-6).
- **A24e** **Confirm** (`POST /admin/commands/confirm-restore { highest_sale_on_paper, highest_credit_on_paper, none_found_confirmed, old_backup_confirmed, confirm_large }`; admin with `close-business-day`): not held → `409 RESTORE_NOT_HELD`. The screen shows the backup's time (`backup_at`) and its age. `null` paper numbers only with `none_found_confirmed: true`; when the backup is more than 3 days old, "none found" also needs `old_backup_confirmed: true`, from a second confirmation that names the age (HA16-1). A number more than the jump above every known value needs `confirm_large: true`. **Jump** (U9 "at least +10 000"; HA16-1) = `max(10 000, 5 000 × days) + 4 × minutes` (**v0.22 BR-18**: `minutes` = whole minutes from `backup_at` to the Confirm, rounded up), `days` = whole days from `backup_at` to the Confirm, rounded up, where "the Confirm" = the **latest** of the hub clock, the OS clock and the last cloud `Date` (`run/clock-ok`); without a fresh `clock-ok` the screen shows today's date and asks whether it is right, and "none found" then needs the second confirmation too (HA17-6) (5 000 = 2.5 × README R6's 2 000 orders a day per branch). One writer transaction: per series floor = `max(DB max, stored floor, prior max, prior floor, paper) + jump − 1`; 05's `AdvanceInvoiceNumbers { reason: 'restore', floors }`; `RestoreConfirmed { by, floors, jump }`. A go-back without a hold is unchanged. **v0.22 BR-18:** per series floor also ≥ every floor in the PC restore record (`<home>\restores.json`, outside every data folder) + jump − 1.
- **A24e2** **Follow-up work is derived from events** (HA7-9): reset due = the newest `HubRestored` with `hold: false` (a go-back, HA8-10) or `RestoreConfirmed`, with no later `OwnerSyncReset` (07's existing event, written in the same transaction as the new generation, `owner-view/sync.ts:46–59`); backup due = a `RestoreConfirmed` with no later local `BackupCompleted`. Right after Confirm and on every 10-min check the hub does what is due: `ownerSync(app).reset({ reason: 'admin', actor_id: <RestoreConfirmed.by, or null after a go-back without Confirm>, device_id: 'hub' })` (HA9-14); a backup pair (A19). Host check `owner_sync_reset` amber while due.
- **A24f** RB-7: always restore the **newest** pair on the stick; after a second restore of the same branch never answer "none found" — read the paper (HA17-6). RB-7 starts with two questions (HA9-12): "is the old disk readable?" (an encrypted system drive needs its recovery key: RB-5 switches device encryption off or stores the recovery key with the key card, HA16-12): yes → copy its whole `ProgramData\PosHub` (Linux `/var/lib/pos-hub` + `/etc/pos-hub`); nothing lost, no hold. "Is there a newer data folder on this PC (S4 named one)?": yes → **stop and call support** before restoring. **Support step (until L-14; HA11-6)**, by a developer only, with the service stopped and the operator lock held: (1) into that folder write `restored.json { restore_id: <new>, mode: 'pair', hold: true, backup_max_seq: <the folder's own MAX(seq)>, backup_at: <its newest event time>, prior }` with `prior` = the highest invoice numbers and floors read from **every** data folder on the PC and the backup; (2) keep the present `config.json` and change only `data_dir` to that folder with `launcher config` (A9a); (3) as the last steps, remove `run/upgrade.json` if it says `going_back` (HA13-4), then `run/restore-in-progress` if one exists; start the service. Always with `hold: true`, so the hub sells nothing until Confirm with the paper numbers (A24e).

### 3.7 Network address
- **A25** Every 10 min with the host checks, `advertised_host` not in `host.listOwnIPv4()` → `advertised_host` red; two in a row → `error { msg: 'advertised_host_missing' }` + admin banner. Never rewrites the config by itself. **Admin → Change settings** (HA16-7) also offers this PC's addresses that pass M58's check; choosing one writes `advertised_host` through A9a and says that every tablet and screen must be given the new address (their QR codes are printed again); row H-1 names this writer.
- **A25a** `POST /setup/provision`'s M58 check reads `host.listOwnIPv4()` at request time (`setup/provision.ts:162`, `lib/boot.ts:419`).
- **A26** Tiles: Windows `Get-NetAdapter` (`Virtual` hidden; `802.3` cable; `Native 802.11` / `Wireless LAN` wifi); Linux unchanged.
- **A26a** LAN printers need fixed IPv4. `printers_reachable`: answered green; unknown status amber; failed (or a `usb` row on Windows) red.

### 3.8 Host checks and clock
- **A30** `hostChecks()` → `[{ id, level: 'green'|'amber'|'red', detail }]`: `clock_skew`, `firewall_rule`, `network_private` (amber max), `cable_link`, `backup_volume`, **`backup_age`** (A22b, per destination), `pending_reboot` (names the next closed period), `third_party_av`, `advertised_host`, `key_card` (amber after 180 days, A23), `printers_reachable`, `owner_sync_reset`, **`disk_encryption`** (amber when the system drive is encrypted and RB-5's recovery-key step is not recorded, HA16-12). (`tablet_app_files` of v0.10 is deferred, L-15.) On `/setup` and admin home; never blocks; boot + every 10 min.
- **A31** **Clock** (HA5-8, HA5-20, HA6-4, HA7-4, HA7-5). The hub's clock never reads the OS clock after boot (`lib/clock.ts:18–24`); only a restart corrects it, and a restart starts at `max(OS now, lastRecordedAt + 1)`.
  - **OS trusted** = within the last 10 min a config poll's `Date` header agreed with the OS clock within 60 s (`run/clock-ok` holds that time). A TLS error `CERT_NOT_YET_VALID` / `CERT_HAS_EXPIRED` → red "the PC's time is probably wrong".
  - Every 10 min: `branchNow()` vs OS; each poll: both vs `Date`.
  - All within 60 s → green.
  - **Not trusted** (offline): no clock restart, ever; hub and OS disagree → amber "cannot check the time without internet" (HA7-5: a wrongly set Windows clock offline never pulls a right hub off).
  - Trusted, hub off by ≥ 60 s in either direction, `lastRecordedAt` < OS now → red "restart needed"; exit `3` at the next `quiet.ok`, at most once per 6 h (`run/clock-restart`).
  - Trusted, `lastRecordedAt` ≥ OS now (events already stamped ahead): shown red at once with the time it is ahead (HA9-5) and **always the support text** (run 10 angle 8: the `tonight` plan is cut; A6c stops most cases at their source and HA16-10 the rest): ahead ≤ 24 h → red "The hub's clock is <n> ahead. To fix it: at closing stop the hub and start it again after <time> — the restaurant cannot work until then" (<time> = `lastRecordedAt` + 1 min; RB-5 step); more than 24 h → "Owner decision: keep working with times <n> ahead, close for the time it takes, or restore the backup from before <time>" (RB-5). Backups run on time. Events are never rewritten.
  - OS wrong per `Date` → red "the PC's time is wrong".

---

## §4. Contracts

### 4.1 Consumes
- Cloud `GET /v1/sync/config`: `Date` header (A31); P2 `hub_target`.
- 07 hub reset `ownerSync(app).reset` (A24e).
- 05 `nextInvoiceNumber`, `AdvanceInvoiceNumbers` (row B-1).

### 4.2 Exposes
- `/health` adds: `hub_version`, `hub_build`, `hub_os`, `quiet` (provisioned), `host_checks`, `last_backup { local_at, usb_at }`, `restore_held`. P2: `update { state, to }`.
- `POST /admin/commands/print-key-card`, `POST /admin/commands/confirm-key-card` (A23); `POST /admin/commands/confirm-restore` (A24e). `GET /backup/status` → `{ state: 'running' | 'due' | 'done' | 'local_only' | 'failed', reason, local_at, usb_at }` (`due`: v0.22 BR-23) (A22a, row B-2): desk session with `close-business-day` or admin (HA17-9).
- P2: `GET /admin/support-bundle`; config poll query `hub_version`, `hub_os`, `update_state`, `last_backup_at`, `checks_failed`.

### 4.3 Changes to other specs (task 0; owner approval where marked)
| Row | Spec | Change |
|---|---|---|
| F-1 | Foundation §1; CLAUDE.md | "Hub deployment": Windows 11 service (WinSW) or systemd, running the launcher; bundled Node; no Docker. |
| F-2 | Foundation §5.8, D53 (HA5-15) | Checklist split Linux / Windows (§7.7; Windows BIOS clock = local time); "the service starts the launcher"; `time-sync.target` Linux only; D53 as built by 10: file names with time, a local copy **and** the USB copy, a config file in the pair, verify `MAX(seq) ≥` the live max at start (writes continue during the copy), catch-up, a backup right after the day close (A19), the `backup_age` check (A22b); D53's owner alert is built by 07 (row O-2) at **30 h** instead of 24 h (owner 2026-12-18, HA17-7; D53's text changes with the next Foundation bump). |
| F-3 | Foundation §5.10 | Pilot restore = A24 (new data folder + one config switch) / A24f; replace-hub stays in 06; step 7 payload `{ restore_id, source, hold, restored_max_seq, backup_at, prior }`. |
| F-4 | Foundation D63 | Pilot `backup_time` = `maintenance_hour` (from opening hours, A9c). |
| E-1 | Foundation §4.1 | Audit events of §5. |
| H-1 | 00 HPA §3.10, M85, `/health`, client version guard, `app-release add` | Installers write the seed config (A9, A9a); `backup_dir` = local folder on both hosts; tiles A26; live addresses A25a; health fields; `key_card_printed_at` hub-written; the client version guard uses `max(config.min_client_version, manifest.min_client_version)` (A9d; HPA compares with the config field only, HA6-14); "Change settings" writes `advertised_host` (A25, HA16-7). (`app-release add` replacing a missing file is deferred, L-15.) |
| **H-2** | 00 HPA M21, §3.10, M72 | **Owner 2026-12-18 (U8):** branch API key may reach the nightly backup only inside the AES-GCM `config.enc` (A19); backup key and `status_link_key` never. M72: on Windows `issue-admin-bootstrap` runs as an elevated Administrator (`isHubOperator`); `pos-hub restore` is a second bootstrap authority (physical access + key card), run as root on Linux with file work as the hub user (HA6-5). |
| **H-3** | 00 HPA M13, §6.4 step 8, test 15, §3.10 writers (HA5-15) | Provisioning ends with `exit(3)`, restarted by the wrapper (was `exit(0)` + `Restart=always`); `provisioned.*` and `backup_encryption_key` have a second writer: `pos-hub restore` (A24 S7, A24b); `data_dir` is rewritten by a restore (a new data folder). |
| **A-1** | 03a §3.12, AD-33 (HA5-15) | The stop handler is installed before boot and also hears IPC `stop` / `disconnect` and Windows signals (A5); a hard exit 25 s after a stop begins (A5a). |
| P-0 | 03c §3.2 | Windows hub: no `usb` printers, existing rows never forked (A3b). |
| P-1 | 03c §3.7 | Hub-internal direct LAN send of a rendered document, status after, nothing stored (A23). |
| **B-1** | 05 B13, numbering, `z_no` (HA5-6) | **Owner 2026-12-18 (U9):** the floor read adds one statement to 05's pinned counts for closing, return and reopen (the hold is in memory: none); 05 updates its pins (HA16-21). one `nextInvoiceNumber(tx, series)` replaces the three `MAX+1` queries (`close-split.ts:402`, `return-items.ts:351`, `reopen-bill.ts:140`): next = `max(MAX(number), floor) + 1`, floors stored per series by 05's `AdvanceInvoiceNumbers { reason, floors }` event and projection; throws `RESTORE_HOLD` (409) while A24d holds; the fiscal worker skips its passes while held (05 §3.15 / row H-3 start it after listen; HA6-14). B13 "gap-free" gains: "except one gap per restore, explained by `AdvanceInvoiceNumbers`". `z_no` stays `MAX+1`: after a restore a Z number may repeat one already printed; accepted, the Z carries its business date. |
| **O-1** | 07 | Confirm (A24e) calls the hub's existing owner-sync reset; `docs/runbooks/owner-sync.md` linked from RB-7. No cloud change. |
| **O-2** | 07 (owner 2026-12-18, HA16-2) | The hub heartbeat gains `meta.last_backup_at { local, usb }` (07 v0.9.11 waits for it); 07 raises the owner alert of Foundation D53 when either is older than **30 h** (owner 2026-12-18, HA17-7). Owner approval in 07. |
| **B-2** | 05 (HA16-2, HA17-9) | After `close-business-day` the day-close result reads `GET /backup/status` and shows one of four states: "Backup running — do not switch off the PC"; "Backup done: you may switch off"; "Backup saved on this PC. USB failed: <reason>. You may switch off and tell the manager"; "Backup failed: do not switch off, call <support>" (A19, A22a). |

---

## §5. Data model
- **No hub migration in 10.** (05 owns its floor projection under row B-1.) Pointer, marker and run files are files.
- `config.json` gains hub-written `key_card_printed_at` (Unix ms), added to `config/schema.ts` (A9e).
- **Events** (v1, `packages/events`; all six on `stream_type 'hub'`, `stream_id` = branch, so reads are index lookups, HA16-8): `BackupCompleted { destination, file, max_seq, bytes }`, `BackupFailed { destination, reason }`, `HubRestored { restore_id, source: 'pair' | 'pre_migrate', hold, restored_max_seq, backup_at, prior }`, `RestoreConfirmed { by, floors: { sale, credit }, jump }`, `HubUpdated { from, to, build }`, `HubUpdateRolledBack { from, to, reason }`.
- P2 cloud tables: `branch_hub_target (branch_id PK, version, build, commit, url, sha256, set_at, set_by)`; `branch_hub_status (branch_id PK, hub_os, hub_version, update_state, last_backup_at, checks_failed, seen_at)`.

---

## §6P. Code changes — Part P

#### 6.1 Host layer (H-1…H-3)
`src/host/` `types.ts`, `index.ts`, `linux.ts`, `win32.ts`, `win32-ps.ts`, `fake.ts`. Call sites (`ddda267`): `main.ts` (stop before boot), `config/write.ts` (`fsyncDir`, `secureFile`, A9a), `config/schema.ts` (default path, A9e fields), `lib/net.ts` (`nicKind`, `listOwnIPv4`), `lib/boot.ts:419` + `setup/provision.ts:162` (A25a), `print/commands/printer.ts` + `print/worker.ts:274` (A3b), `setup/issue-admin-bootstrap.ts:31,74` (`isHubOperator`), `app-update/cli.ts` (config path), `auth/guards.ts:161` (A9d). Lint rule A2.

#### 6.2 Bundle (B-1…B-3, B-6)
`src/lib/app-path.ts` + A3c sites; A3d; A3e (`src/cli.ts`, `src/bin/*.ts`, `package.json` scripts); A3f. `apps/hub/build.mjs` (esbuild): `src/cli.ts` → `hub.mjs`, `src/launcher/main.ts` → `launcher.mjs`, `usb-child.ts` → `usb-child.mjs`; `platform node`, `format esm`, `target node22`, `external ['better-sqlite3','@node-rs/argon2']`, `createRequire` banner, `define` for A10. `apps/hub/package-hub.mjs <os> (--build <n> | --test)`: Node binary for the target OS (nodejs.org, checked against `SHASUMS256.txt`; `--test` copies the running one), A7's natives from the installed packages (pinned by the lockfile; both OSes present through `supportedArchitectures` in `pnpm-workspace.yaml`, HA16-6), migrations, ui-kit, every client build; **fails** when any is missing; writes `manifest.json` → `dist/pos-hub-<version>-<os>-x64/`.
**T0** (gate, Linux, no network): `build.mjs` + `package-hub.mjs linux --test` into a temp folder outside the checkout; unprovisioned config → `/health` `setup`, `/setup` 200, a `/ui/…` file 200; provisioned throwaway config → `ready`, `/staff/`, `/kds/` and one `/admin/…` page 200; importing `hub.mjs` with `argv[1] = hub.mjs` writes no bootstrap token; `launcher install --allow-test` twice → same state; `launcher run` spawns it.

#### 6.3 Process contract and launcher (H-4…H-7)
`main.ts`: `host.onStop` before `boot()`, A5a; `lib/boot.ts`: yield + flag check per step and per migration file (A5), `run/boot.json` (A15e), `run/ready` at step 8, `DbAheadError` → exit 4. `setup/provision.ts`: `exit(3)`. `src/launcher/` `main.ts`, `choose.ts`, `install.ts`, `activate.ts`, `clock.ts`, `cli.ts`, `config.ts`, `runfiles.ts` (A6j), `lock.ts` (A6i), **`upgrade.ts`** (I-3, HA16-4): A6a–A6j, A9a. `deploy/windows/pos-hub.cmd`, `deploy/linux/pos-hub`.

#### 6.4 Service and installers (I-1…I-4)
`deploy/windows/pos-hub-service.xml` (WinSW 2.12.0, `winsw.sha256`): `executable %ProgramFiles%\PosHub\launcher\pos-hub-launcher.exe`, `arguments "…\launcher.mjs" run`, `env POS_HUB_HOME`, `onfailure action="restart" delay="2 sec"`, `resetfailure 1 hour`, `stoptimeout 30 sec`, log roll-by-size 10 MB × 8 in `logs\`, `startmode Automatic`. **No pre-shutdown element** (WinSW 2.12.0 has none, HA5-9). The service account is set after `install` by `sc.exe config PosHub obj= "NT SERVICE\PosHub"` (S2 confirms WinSW tolerates it; else LocalSystem).
`deploy/windows/PosHubSetup.iss` (Inno Setup, per-machine, fixed `AppId`; built on the pilot box until P2):
1. Checks: Windows 10/11 x64 (10 → warning), RAM ≥ 4 GB, ≥ 20 GB free, SSD (warning).
2. Page "Opening hours" (A9c).
3. **Must succeed or abort:** stop the service if installed (wait for PIDs in `run/child.json`, `run/launcher.json`, 60 s); WinSW + XML + launcher (own Node copy) + `pos-hub.cmd` to Program Files; **service registration + account first**, then ACL (A8) granted by the service SID from `sc showsid PosHub` (HA6-13); `launcher install <package> --seed <json>` (A6f, A9); **`HKLM\SYSTEM\CurrentControlSet\Control\WaitToKillServiceTimeout` = `30000`** (the original value saved only the **first** time, so an upgrade never saves 30000 as "original"; HA6-12); firewall (A9b).
4. **Best-effort, logged to `logs\install.log`, shown on the last page:** network → Private (asks; amber); `powercfg` standby 0, hibernate off, USB selective suspend off, disk timeout 0; active hours (A9c); Defender exclusion for `<home>\data*` (wildcard: every data folder, HA8-16) and `backups\`; time zone (wizard, default the PC's); Windows Time automatic + resync.
5. Start; open `http://localhost:<port>/setup`. The last page asks for a restart of the PC (the shutdown timeout takes effect only after one, HA6-12); host check `pending_reboot` stays amber until a reboot has happened after the install.
**I-3 upgrade** — **owned by `launcher upgrade <package>` (`src/launcher/upgrade.ts`, HA16-4)**: every step below, the lock, `upgrade.json`, service stop / start through `Host`, the health poll and the go-back run there, in TypeScript, on both OSes. **Questions go through files** (HA17-2; Inno Setup cannot write to a child's stdin): the installer creates a folder `run/ask-<id>\` (Administrators / root only) and starts `launcher upgrade <package> --ask-dir <folder>` without waiting; the launcher writes `question-<n>.json` (`n` = 1 + the highest `question-<n>` already in the folder, so a child `restore` and `upgrade` never reuse a number; the answer repeats `id`, and an answer with another `id` is ignored; HA18-1) `{ n, id, type: 'choice' | 'text' | 'secret' | 'file', text, choices?, default? }` and waits for `answer-<n>.json` (written by the installer with A9a); a `secret` answer (the key) is deleted as soon as it is read; the last file is `result.json`, written only by the process that holds the lock (HA18-1). The installer writes `alive` every 5 s; no **change** for 60 s on the monotonic clock (HA18-7) → the launcher takes the default, and where there is none it stops before the next change and writes `result.json` (in a restore's `staging` this is an early end, so the old hub starts again; HA18-1). The launcher writes `launcher-alive` the same way; 60 s without a change → the page says "run the installer again" (HA18-6). The installer unpacks the package to a fixed folder outside `{tmp}` (`<home>\incoming\<version>\`), so step 3 never loses its source when Setup exits (HA18-6). On Linux the ask folder belongs to the hub user (`0700`), not root (HA18-2). One question function `src/lib/ask.ts` has two front ends — console and folder — and every command that asks (`restore` in all its questions: the newer-event count, `DAMAGED`, `OLD HUB IS OFF`, the files, the key; `upgrade`) uses it; a child `restore` started by `upgrade` gets the same `--ask-dir`. Inno Setup (Windows) and `install.sh` (Linux) only show each question and write the answer. The Linux gate runs it against `FakeHost` (T25). "The installer" below means this mode. (same installer on an installed PC; the only update path until P2):
0. **Unfinished work first** (the installer holds the lock from here, A6i). `upgrade.json` says `going_back`, the package is its `old` build and that folder fails the size + SHA-256 check → `launcher install` repairs it first (allowed during `going_back` in **every** journal phase when the installer's token is given — it rewrites files only, `current.json` stays until step i (HA15-2); A6f; HA13-4, HA14-6). A journal with mode `pre_migrate` and no `going_back` (an unreadable `upgrade.json`, A6j) is continued as a go-back with the journal's file, `old` from step c (HA17-5). A restore journal: first try to finish it by the rules below; **only if the journal is still there afterwards** and the current build has no `READY_ONCE` and is not this package's build → write `REJECTED { reason: 'not_ready_with_restore' }` on it (with or without `upgrade.json`; HA13-2, HA14-3); `done` → start the service if stopped and remove the journal (HA10-5); `finishing` with this restore's `HubRestored` in `staged_dir` (a hub booted on it) → S8 only, without asking for files or key: start if stopped, `ready` → remove the journal (HA12-1); `upgrade.json` `going_back` → in `aborting`: `launcher cli --build <old> restore --abort --from-installer --lock <token>`, then `upgrade.json` `phase: 'installing'` (HA10-3); in any other phase: continue the go-back from step h; not a go-back: `aborting` → `pos-hub restore --abort --lock <token>` (HA9-8); `staging` → ask for the two files and the key and continue, or offer `--abort` when the person does not have them; `switched` / `finishing` → ask for the two files and the key and continue (no abort is offered: A24b); the restore does not become `ready` → go on with this installation (A6f allows it in `finishing`), then `pos-hub restore` again, which continues by R (HA11-1). `run/upgrade.json` not `served` → offer "Finish the upgrade to <to>", "Go back to <from>" (only while no restore journal exists, step 5), or "Install <this package>" (keeps the stored `from` and writes no new one in step 2, HA9-14; a `to` that never wrote `READY_ONCE` gets `REJECTED`, HA8-1). `served` → remove it.
1. `GET http://127.0.0.1:<port>/health` (5 s): `status: 'setup'` → continue; `quiet.ok` → continue; not quiet → "The restaurant is working (<reason>, last activity <n> min ago). Install anyway?" (default **No**: nothing written); no answer → `run/boot.json`'s PID alive (A15e) → "The hub is starting (step <n>)", wait up to 120 s and ask again; otherwise "The hub is not answering. Install anyway?" (default **Yes**).
2. Stop; wait for `SERVICE_STOPPED` and the PIDs, 60 s, else abort, nothing changed. Then write `run/upgrade.json { from: <current.json version>, to, phase: 'installing', started_at }` (A9a; after the stop, HA7-10).
3. (A failed step 3 → start the service again on `current.json`'s build and remove `upgrade.json`, HA18-6.) This package's launcher installed, the previous one kept as `launcher.prev\` (A6d, HA16-11); `launcher install <package>` (A6f; the same version again repairs).
4. Start; poll `/health` up to 180 s **counted from the moment `run/child.json` shows the new child** (HA9-10; before that the page says "waiting for the PC's clock"; no new child within 5 min of the start → fail, HA10-8) for `status` `ready` (or `setup`) and `hub_version` = new. Success → the launcher has marked `served` → remove `upgrade.json`.
5. Fail → **go-back** (HA6-3, HA7-3). **While a restore journal exists no go-back is offered and `going_back` is never written** (HA12-1): the page says "A restore is still open: install another build, or run the restore again"; `upgrade.json` stays `installing`. Otherwise everything is decided before anything changes:
   a. Ask: default **No** if `app\<new>\READY_ONCE` exists, else **Yes**. "The new version did not start. Go back to <old>?" No → stop here; the new build stays.
   b. Stop the service. When the new launcher started no child (`run/child.json` never written since step 3), restore `launcher.prev\` first (HA16-11).
   c. `old` = `upgrade.json.from` if it is runnable, not `REJECTED` and not equal to `to`; else the candidate (A6b) with the highest `seq` that is not `to` (without a readable `upgrade.json`, `to` = `current.json`'s version, HA18-3); none → "Cannot go back: call support", service left stopped (HA7-3 e).
   d. `launcher cli --build <old> db-version` (through SQLite, read-only) → `user_version` and the newest event `schema_version`s, or `missing` (no DB file or 0 bytes, A3g); any version the old build does not know → "Cannot go back automatically: call support", nothing changed (HA9-11). `missing` (also a DB without any event, A3g) is **not** version 0: go on with e and f (`DAMAGED`) (HA13-1, HA14-1). With `missing`, step e accepts only a pre-migrate file written after `upgrade.json.started_at`; none → "The data file is lost: restore the last backup pair (`pos-hub restore`)", nothing changed; step f's `DAMAGED` question shows the file's time (HA14-4). Any other failure to read a number → stop here: "call support" (HA7-3 c).
   e. `user_version` > old `migrations_count` → **first** free disk ≥ 2 × the DB size + 10 %, else "Not enough disk space to go back: free <n> GB, then run the installer again", nothing changed (HA9-9); then the file = the newest `pre-migrate-<from>-*.sqlite.enc` with `from` ≤ old `migrations_count` across `backup_dir` **and** `data_dir`; `launcher cli --build <old> verify-backup <file>` (no `--min-seq`). None, or it fails → "Cannot go back automatically: call support", nothing activated, service left stopped.
   f. With a file: **newer data** check now (A24a's rules, read-only, before anything changes). The live set cannot be read (A24a's rule, including "does not contain the file's newest event", HA13-1) → "The current data cannot be read; the restored hub will be held until the manager confirms the receipt numbers. Go back anyway?" (default **No**; yes = the person types `DAMAGED`; step g stores it and h passes `--damaged-confirmed`). Newer person or invoice events → "Data written since <file time> (<n> events, last at <t>) will not be in the restored hub; it stays in the old data folder. Go back anyway?" (default **No**). No → nothing changed; start the service again on the new build and say that it may not run; stop here (HA7-3 b). A held live set → the page says the restored hub stays held (HA11-2).
   g. Write `upgrade.json` `{ phase: 'going_back', old, file, force, damaged }` (the launcher spawns nothing while it says so, A6a step 1).
   h. With a file: `launcher cli --build <old> restore --pre-migrate <file> [--force] [--damaged-confirmed] --no-start --lock <token>` — the **old** build does the restore, also when step 0 continues it (HA8-2). It fails **in phase `staging`** → when the journal still exists (an early end has already removed it: skip this, HA11-7) the installer runs `launcher cli --build <old> restore --abort --from-installer --lock <token>` (A24b; the old build, because the new one may not even start, HA10-3), sets `upgrade.json` back to `phase: 'installing'`, starts the service and shows why; the person can choose again. It fails **after the switch** (`switched` / `finishing`) → `upgrade.json` stays `going_back`, the service stays stopped, the page says "run the installer again; if this repeats, call support"; the next run continues h (R checks the staged folder first; S7a stages again from the same file, which step e verified). After two failures the page says "call support" (RB-7: a pair restore by hand once the developer has cleared `upgrade.json`); the pair restore inside the go-back is deferred (L-15).
   i. `launcher activate <old> --reason install_failed --lock <token>` (`REJECTED` on the new build).
   j. Remove `upgrade.json`; start; check as step 4.
   A cut anywhere in g–j: the next installer run finds `going_back` (step 0) and continues from h, or aborts with `--from-installer --build <old>` when the journal says `aborting` (A24's continue and `activate` are both repeatable).
Uninstall: stop + delete service, delete the `POS Hub` firewall rules, restore `WaitToKillServiceTimeout`, remove Program Files; ProgramData kept unless "Delete restaurant data" is ticked (default off) and confirmed. Reinstall over kept ProgramData = A6f's idempotent path.
**I-4 Linux** `deploy/linux/install.sh <package dir>`: user `poshub`; `/etc/pos-hub` and `/var/lib/pos-hub` owned by `poshub` (A8); launcher to `/usr/lib/pos-hub/launcher/`; `/usr/bin/pos-hub`; `launcher install --seed` as `poshub`; `pos-hub.service`: `User=poshub`, `Environment=POS_HUB_CONFIG=/etc/pos-hub/config.json`, `Environment=POS_HUB_HOME=/var/lib/pos-hub`, `ExecStart=/usr/lib/pos-hub/launcher/node /usr/lib/pos-hub/launcher/launcher.mjs run`, `Restart=on-failure`, `RestartSec=2`, `KillMode=control-group`, `TimeoutStopSec=35`, `[Unit] StartLimitIntervalSec=0`, `After=`/`Wants=network-online.target time-sync.target`; `media-posbackup.mount` + `.automount` (`LABEL=POSBACKUP`, `/media/posbackup`, `nofail`, `uid=poshub`). Upgrade: `install.sh` runs `launcher upgrade <package>` and shows its questions (HA16-4); no upgrade logic in shell. `/dev/disk/by-label` check before the automount (A22).

#### 6.5 Backup, key card, restore (D-1…D-4)
`src/backup/nightly.ts` (A19–A22a), `src/backup/verify.ts` (`verify-backup` subcommand, A20), `src/backup/key-card.ts` + `print/transport/lan.ts` direct-send helper (A23, P-1), `src/backup/restore.ts` (A24–A24b), boot hook A24c, hold read A24d (`/health.restore_held`, desk banner), `POST /admin/commands/confirm-restore` (A24e; 05's `AdvanceInvoiceNumbers` built by 05 under row B-1; 07's reset).

#### 6.6 Setup, host checks, quiet, clock (S-1, S-2, Q-1)
A25–A26a, A30, A31 (setup panel, admin home, `sync/config-client.ts` `Date` header + TLS error classification); `src/lifecycle/quiet.ts` + last person event + `/health.quiet`.

#### 6.7 Events E-1; P-0
Six v1 events, schemas, registry, audit map; A3b. (07's `OwnerSyncReset` is reused, HA7-9.)

## §6P2. Code changes — Part P2 (carried in full)
- **B-4** `.github/workflows/hub-release.yml` (`workflow_dispatch`, input `ref`; gates as `cloud-release.yml`: ancestor of `main`, `gate` green, no existing `hub-<sha12>`): matrix `windows-2022` + `ubuntu-24.04`; `build.mjs` + `package-hub.mjs <os> --build <run_number + last Part P>`; WinSW + Node checksums; archive; **T0 on each OS** on the unpacked archive; publish `hub-<sha12>` as a draft. **B-5** `deploy/bin/pos-hub-sign <sha12>` (laptop, 09 §7.2 key rule): download both manifests, sign ed25519, upload `manifest.sig`, publish.
- **U-1…U-6** `src/update/`: `state.ts` (A11), `target.ts` (A12), `download.ts` (A13; streamed SHA-256, 30 min cap, restart from zero), `verify.ts` (`crypto.verify('ed25519')`), `keys.ts` (two slots), `selftest.ts` (A14; spawn + 120 s kill), `switch.ts` (A16), `worker.ts` (after boot step 8, each poll); launcher A17.
- **S-3** `GET /admin/support-bundle` (admin, `manage-devices`) → zip: last 8 logs (Windows `logs\`; Linux `journalctl -u pos-hub -n 20000`), `/health`, host checks, `update-state.json`, `current.json`, `run/*.json`, `config.json` without `branch_api_key`, `backup_encryption_key`, `status_link_key`, `provisioned.tenant_id`, `PRAGMA quick_check` (in a child). Never the DB.
- **S-4, C-1, C-2** poll query (§4.2); cloud migration (§5); `/v1/sync/config` returns `hub_target`, upserts `branch_hub_status`; `pos-cloud-cli set-hub-target --branch <id> --release hub-<sha12>` picks the manifest for the reported `hub_os` (refuses while unknown), verifies the signature, writes the row; `--clear`.
- **RB-6** release + manual rollback (`launcher activate` + RB-7).

---

## §6L. Later
| Item | Rule |
|---|---|
| L-1 tray | Tauri app on the hub PC, only `http://localhost:<port>`; Open admin, Support bundle, Restart. Signed (L-5). |
| L-2 mDNS | `pos-hub.local` on the cable adapter; M45 allowlist; QR codes keep the IP. |
| L-3 cloud backup | Nightly pair by presigned URL; key escrowed under a KMS key. |
| L-4 restore UI | `/setup` "Restore from backup" with A24's checks and order. |
| L-5 signing | OV code-signing certificate; installer, WinSW, uninstaller, tray. |
| L-6 support session | Outbound WSS after owner approval, ≤ 60 min; replaces AnyDesk. |
| L-7 owner health | Owner app screen from `branch_hub_status`. |
| L-8 rings, update now | `hub_target` per ring; "Update now" skips only A15b rule 3 after a confirm, never the idle rule. |
| L-9 Windows USB | `usb:VID_&PID_&SN_` address; `usbprint.sys` device interface via `koffi` in `usb-child-win32.mjs` (same IPC as `usb-child.ts`); `GET /admin/print/usb-devices`; spike S1 first; WinUSB / serial fallbacks. Before the first customer with USB printers. |
| L-10 watchdog | Launcher pings `/health` every 30 s; 6 misses → stop + respawn. |
| L-11 wrapper, SEA | Own Rust/Go wrapper (real pre-shutdown); Node SEA. |
| L-12 replace-hub | 06: replace-hub with key rotation; stolen-hub case. |
| L-13 cloud restore | Owner goal (2026-12-18): a destroyed hub comes back on any PC from the cloud after sign-in, no USB, no key card. Needs 06 sync, L-12, L-3. A24 stays the offline fallback. |
| L-14 going back after a restore | Owner 2026-12-18 moved out of the pilot: `restore --undo`, "use this folder instead of the backup", `--abort` after the switch. Three review rounds (runs 7–9, v0.10 check) found Majors in them: lock-outs on a refused switch, and repeated invoice numbers when the left folder held invoices the target lacked. Design them again with 06 / L-13 on one rule: every switch to an older folder sets `hold: true` with `prior` from every folder and the backup, and every check runs before any write. Until then: RB-7's support step (A24f); the old folder is never deleted while it holds events the live DB lacks (A24-P). |
| L-15 deferred by run 10 | Owner 2026-12-18 accepted run 10's over-engineering table: pruning of data folders (A24-P); `tablet_app_files` and `app-release add` replacement of a missing file; "Restore a backup pair instead" inside the go-back; the clock's `tonight` plan (cut, not deferred); the packaging event-version check (cut); L16 (Linux live restore / upgrade) becomes the condition for the first Linux hub. |

---

## §7. Cross-cutting

### 7.1 Schedule (hub local time)
| Job | When |
|---|---|
| Backup, retention sweeper | right after the day close (A19, PC switched off at night); `maintenance_hour` when the PC is on |
| Backup catch-up | boot + every 10 min: per destination older than 20 h → next `quiet.ok`; older than 48 h → at once (A22a) |
| Clock restart (either direction, OS trusted) | next `quiet.ok`, max once per 6 h, only when the last event is in the past; ahead with stamped events: support text (A31) |
| Windows Update restarts | outside active hours = closed period |

### 7.2 Security
Launcher, wrapper and `pos-hub.cmd` not writable by the service account. Keys per H-2; key card never stored (A23); secrets prompted, never on a command line. PowerShell commands constant. Pilot AnyDesk: unattended access, strong password, 2FA; removed with L-6.

### 7.3 Logs
Windows: WinSW roll-by-size in `logs\`. Linux: journald. The launcher logs each spawn, exit, wait, fallback, install / activate step; the CLI logs each restore step.

### 7.4 External failures
| Failure | Behaviour |
|---|---|
| Power cut mid-write | WAL + FULL. |
| Power cut during `launcher install` | Run it again: same end state (A6f). If NTFS brings back the old `current.json` after the new build migrated: exit `4` → A6g (never a `REJECTED` build). |
| Broken build installed | I-3 step 4 detects; step 5 goes back by DB version, keeping replaced data. |
| Launcher dies | Hub stops on `disconnect`; new launcher waits for the old PID or kills it (A6a step 2). |
| Windows shutdown / Update restart | `WaitToKillServiceTimeout` 30 s (S2 / L5a measure); synchronous snapshot first in any case. |
| Hub clock behind, fixed later | One restart at the next quiet time. |
| Hub clock ahead | Mostly prevented by A6c's cloud check at start. Within one closed period: backup waits, then restart. Longer: a concrete support step (≤ 24 h) or an owner decision; backup on time. Offline: no restart. |
| PC clock far off | TLS date error → red. |
| Network classified Public | Staff port still open on the local subnet. |
| `POSBACKUP` missing | `BackupFailed usb not_found`; local pair made. |
| Power cut during restore | The live data set was never touched. Before the switch: run again (rebuilds the staged folder) or `--abort` (discards it). After the switch: run again (finishes; a damaged staged folder is staged again from the backup). |
| Restore on the wrong PC | Refused unless the person types the newer-event count; the old data folder stays: `--abort` returns to it before the switch; after the switch, support (RB-7, A24f; L-14). |
| `hub.sqlite` lost or emptied | `db_missing` from every opener; nothing recreated; RB-7 restore of the last pair (A3g). A lost `-wal` alone is not detected (known limit, HA14-7). |
| Backups failing or the PC off too much | `backup_age` amber 26 h, red 48 h, banner; the owner alert after 30 h (07, O-2); a backup older than 48 h runs at once (A22a, A22b). |
| A run file damaged | A6j: renamed `.bad-<time>` and read as absent — the restore journal too, always (A6j, HA17-5; v0.21 fixes this row); the hub starts. |

### 7.5 Env vars
`POS_HUB_HOME` (new), `POS_HUB_CONFIG` (existing, wins); both set by the service and by `pos-hub`.

### 7.6 Repo layout (new)
```
apps/hub/build.mjs  apps/hub/package-hub.mjs  apps/hub/deploy/BUILD
apps/hub/src/cli.ts  apps/hub/src/bin/{issue-admin-bootstrap,app-release}.ts  apps/hub/src/lib/app-path.ts
apps/hub/src/launcher/  main.ts choose.ts install.ts activate.ts clock.ts cli.ts config.ts runfiles.ts lock.ts upgrade.ts
apps/hub/src/host/      types.ts index.ts linux.ts win32.ts win32-ps.ts fake.ts
apps/hub/src/lifecycle/ quiet.ts
apps/hub/src/backup/    nightly.ts verify.ts key-card.ts restore.ts
apps/hub/deploy/windows/ pos-hub-service.xml PosHubSetup.iss pos-hub.cmd winsw.sha256
apps/hub/deploy/linux/   pos-hub.service media-posbackup.mount media-posbackup.automount install.sh pos-hub
docs/runbooks/hub-install.md  hub-restore.md
```

### 7.7 Installation checklist (Windows hub)
BIOS: power on after AC loss; SSD; RTC battery checked; **BIOS clock = local time** (Windows' default; Linux hubs keep Foundation's UTC). Genuine Windows 11 x64. Installer last page: every "must" step green. Opening hours entered. Router: DHCP reservation for the hub, fixed IP for every printer. Hub on cable. Each printer's test print proves status. `POSBACKUP` stick (exFAT). UPS for hub, router, printers. Key card printed, last-4 confirmed, stored away from the hub. Pilot: AnyDesk. **The PC may be switched off at night, but only after the day close and "Backup done: you may switch off"** (A19, owner 2026-12-18). Device encryption off, or its recovery key stored with the key card (HA16-12). Key also written by hand and kept apart (HA16-13). The installer stays until the first local and USB `BackupCompleted` (HA15-3).

---

## §8. Client contract
Admin: host-check panel (incl. `backup_age`, `disk_encryption`), backup state banner ("Backup running — do not switch off the PC" / "Backup done: you may switch off", A22a), Change settings → hub address (A25), Confirm shows the backup time and age and the second confirmation for an old backup (A24e); (also `/setup`), Backup section (last backups, "Print key card" with printer choice and the last-4 step, restore banner + Confirm with the two paper numbers, the "none found" confirmation and the large-number confirmation (`none_found_confirmed`, `confirm_large`; HA8-18)), owner-sync reset status after a restore, version line; LAN-only printer form on Windows. **Desk** (cashier, tablets): when a command answers `409 RESTORE_HOLD`, one plain sentence "This hub was restored. Ask the manager to confirm before billing." (HA5-27), never the code. English + Urdu keys in `docs/design/handoff/00/urdu-todo.md`.

## §9. Error catalogue additions
`USB_NOT_SUPPORTED_ON_HOST` (422, Foundation §6.2: a broken rule, not a malformed request; HA16-19), `KEY_CARD_NOT_PRINTED` (409), `KEY_CARD_MISMATCH` (409), `RESTORE_NOT_HELD` (409), `RESTORE_HOLD` (409, defined by 05 row B-1). CLI exits (2): `RESTORE_HUB_RUNNING` (S2: the service could not be stopped), `RESTORE_BUILD_TOO_OLD`, `RESTORE_NEWER_DATA`, `RESTORE_UNFINISHED`, `RESTORE_SWITCHED` (A24b: `--abort` after the switch), `RESTORE_GO_BACK_OPEN` (A24-0 (0)), `OPERATOR_BUSY`. (`RESTORE_NO_UNDO` and `RESTORE_TARGET_UNUSABLE` of v0.10 are removed with L-14.) **v0.21 (owner 2026-12-18):** `422 RESTORE_CONFIRMATION_REQUIRED { needed: 'none_found_confirmed' | 'old_backup_confirmed' | 'confirm_large', days, jump, clock_trusted, record_damaged? }` (`record_damaged: true` only when a damaged `restores.json` alone asks for `confirm_large`, v0.23 BR-40) — Confirm (A24e) refuses when a confirmation the rules require is missing: null paper numbers without `none_found_confirmed`; "none found" with a backup older than 3 days, or with the clock not trusted, without `old_backup_confirmed`; a number more than the jump above every known value without `confirm_large`; one code per call, the first missing in that order; a malformed payload stays `400 VALIDATION_FAILED`.

---

## §10. Tests

### 10.1 Automated (gate, Linux) — Part P
| # | Test | Covers |
|---|---|---|
| T0 | Packaged `--test` folder outside the checkout: setup and provisioned starts, UI kit, `/staff/`, `/kds/`, an admin page; no bootstrap on import; `install` twice; `launcher run` | A3c–A3f, A7, A6f, A10 |
| T1 | `FakeHost` drives the config writer; Windows variant never opens the folder | A9a |
| T2 | `Get-NetAdapter` fixtures | A26 |
| T3 | Windows: `usb` save refused; existing `usb` row never forked, red | A3b |
| T4 | Lint: planted `process.platform` / `process.getuid` fail | A2 |
| T5 | **Real child process**: SIGTERM, IPC `stop`, IPC `disconnect` → snapshot, exit 0; second request ignored; stop sent during a 3-step boot with blocking steps → exit 0 before listen; hard exit at 25 s | A5, A5a |
| T6 | Provisioning exits 3 | A4 |
| T7 | Launcher with a fake child: relays codes; one IPC `stop`; kill at 30 s; stop during the clock wait → exit 0; refuses with a restore marker; waits for / kills an old live child from `child.json`; `READY_ONCE` | A6a |
| T8 | Clock wait; `last-stop` only with fresh `clock-ok`; a TLS date error before the first spawn → `os_clock_wrong`, wait, red (HA16-10) | A6c |
| T9 | Build choice and install: 11 good → 12 migrates and fails → 13 installed by the third choice and fails → 11 is still there and the go-back reaches it (HA8-1); cut after each A6f step then run again → same end; a leftover `.bad` / `.partial` from an earlier cut; an empty manifest = damaged; `install` / `activate` refused during a restore; reinstall over kept data; downgrade to an existing folder; same version other commit refused; damaged current folder repaired; `activate` → `REJECTED` never chosen by rule 3 or A6g; lost `current.json` after a go-back → the old build; exit 4 → highest-seq candidate with enough migrations | A6b, A6f, A6g |
| T13 | Backup: pair via writer connection; one encryption, USB = byte copy, hash equal; no `BackupCompleted` = overdue; plaintext only in `data_dir`; `.new` + verify in a child + rename order; second run same date, failing verify → the first survives; pruning keeps unknown files; catch-up timing; boot sweep; **HA17-4**: USB missing from day 10 for 60 days → at most 4 runs a day, the kept local pairs span ≥ 5 business days, USB catch-up copies the newest local pair when the stick returns; **HA17-8**: a day never closed → a backup at the next boot, gaps ≤ 24 h + the closed hours; 10 open days → 7 pairs kept, the oldest 6 days old (HA18-4, HA18-7); **HA17-9**: the four day-close states, the desk route without an admin session; **HA16-2**: a backup right after `close-business-day`; scenario A (USB full / read-only, local disk full, 3 nights) → `backup_age` amber then red with the reason, banner, `meta.last_backup_at` in the heartbeat; scenario B (60-day simulation: PC on 15 min before opening and off 20 min after closing; day opened before the first check, no 30-min pause) → a backup every day; 48 h overdue → runs while working; antivirus `EBUSY` on a rename → retried (HA16-9); Linux without the stick → no automount touch (HA16-14) | A19–A22a |
| T14 | **Rule R** (one rule after the switch) at every cut with the same pair, another pair and the go-back's file; an unreadable `upgrade.json` in a go-back → `to` from `current.json`, the old build reached at the first run; a cut after `finishing` may end held (accepted, HA18-3); **A6j**: each run file 0 bytes / bad JSON in each phase → renamed, read as absent, the hub starts (HA16-3); a damaged journal in an interrupted go-back (cut at each of 6 places in h) and in a pair restore, with and without an earlier restore on the PC → the go-back finishes on the old build without a hold, the pair finishes held (HA17-5); **HA17-3**: new PC, pair restore, cut between S7's journal write and its config write → the same pair finishes, held; **A6i**: a child given the token reads `operator.json` while the lock is held, also with `FakeHost`'s Windows mode (the lock file unreadable by others) (HA17-1); **A6i**: 300 starts of two processes → one holder; a killed holder frees the lock (HA16-5); Restore (data-folder design, forward-only after the switch; v0.11): a cut before and inside every step S1–S8 and inside `--abort`, then run again **and** `--abort`, on a PC **with** a DB, **without** one, and with a damaged one: the live data set's files are byte-identical before and after every case except a finished S7 + S8; `--abort` in `staging` → the previous config is unchanged and no `HubRestored` is ever written from a non-live folder; **`--abort` in `switched` and in `finishing` → `RESTORE_SWITCHED`, journal, phase, config and folders byte-identical, and running the restore again then finishes it and the hub starts (HA10-1: v0.10 check's rows "live DB damaged, not `ready` in time, 3 sales", "cut after S7", "config missing / 0 bytes", "RB-6 by hand")**; a cut between the `switched` journal write and the config write → continue does S7 again; a continue after S7 with an empty staged DB (S7a) → staged again with a new id, the failed folder kept, the switch to the new folder, `previous-config.json` still the pre-restore config; a restage with a wrong key → journal stays `switched`, service stopped, run again with the right key finishes; a second run re-checks the key; continuing after S7 issues a new link; early end (only in `staging`) starts the service; refusals (key, build, two histories, `DAMAGED`, `OLD HUB IS OFF`, disk space) write nothing; `--pre-migrate` writes `restored.json` with `hold` false / true; plain `--abort` refused during a go-back; pruning keeps live / journal / unknown-event folders; Linux worker uid; two restore windows in both orders (the second never deletes the live folder; operator lock); config missing / empty / reseeded after a restore (newer folder named, never offered); a cut after each S8 sub-step (journal last); `apk\` copied; live `hub.sqlite` and any data-holding `-wal` byte-identical, side files allowed to change only in the check copies; the go-back and a failing step h **with the installer holding the lock**; a cut after boot step 4 and after `ready` with sales in between, both modes → running again never deletes that folder and never switches back; a leftover `done` journal → every command and the installer start the service and remove it, no second hold (HA10-5);  disk check counts the largest set; `ENOSPC` is never "damaged"; **HA11-1's table**: `switched` with the staged DB lost and the backup file now damaged → another good pair (R) → held, the hub starts; `finishing` with the staged DB damaged before the first boot → R stages again → held, starts; `finishing` where this build cannot boot the restored DB → `launcher install` of a fixed build allowed, restore again → starts; **HA11-5**: a restage with a second cut at each of its steps → `previous-config.json` is the pre-restore config every time; a 0-byte restored `hub.sqlite` in `finishing` after a power cut → the hub refuses to start (`restored_db_short`), the restore stages again (HA11-4); RB-7's support step from a `switched` journal → the hub starts on the chosen folder, held (HA11-6); **HA12-1's table**: a fixed build installed in `finishing` that also fails → no go-back offered, `going_back` never written, another build or the restore again works; a selling hub with a leftover `finishing` journal and a failing upgrade → step 0 closes the journal without files, then the ordinary go-back; an ordinary go-back cut after the switch with only its file damaged → R finds the staged folder good and finishes; **HA12-3**: a build older than the restored DB → S7a stages again; **HA12-4**: `install` in `switched`; **HA12-5**: a failed R over a selling hub → service started again; **HA12-6**: a hub booting during R → waited for, not stopped; a `data-<id>.tmp` left by a cut → not read by S4; **HA13-2**: build 12 failing on a restored DB with a restore open, installer 11 → 12 `REJECTED`, 11 runs; R with a booted DB newer than the build → staged again, held; **HA13-3**: R after a cut between the `switched` journal write and the config write, file damaged → config written, h finishes; **HA13-4**: after the switch, the staged folder lost / staged DB and file lost / the old build's files lost → `live_before` used, old build repaired, "call support" after two failures (pair restore inside the go-back deferred, L-15), support step clears `upgrade.json`; **A3g**: provisioned hub with `hub.sqlite` missing or 0 bytes → boot, `issue-admin-bootstrap` and `app-release` each refuse `db_missing`, the file unchanged / not created (HA14-1); `db-version` → `missing`, exit `0`; `verify-backup` of a good file → ok with the live DB missing and 0 bytes; a pair restore on a PC whose live DB is missing / 0 bytes → finishes, held; a 0-byte restored DB in `finishing` → `db_missing`, the same restore finishes it, held (HA15-1); the second guard before the migrations: a valid empty DB → `db_missing` (HA15-4); the old build damaged during a go-back cut in `staging` → repaired, the go-back continues (HA15-2); a DB without this branch's `HubProvisioned` → boot refuses; first setup still creates it;  **HA14-3**: cut in the first boot after a restore on a new PC, then installer 13 that fails → 12 not rejected, the go-back reaches it; **HA14-5**: unreadable `restored.json` after `HubRestored` → the same pair finishes; **HA14-6**: cut after h, old build damaged → repaired, the go-back finishes; **the v0.10 check's "numbers twice" rows cannot be reached**: no command switches to an older folder (`--undo` and "use this folder" do not exist; T14 asserts the CLI rejects both) | A24–A24b, A24f, A6i |
| T15r | **HA17-6**: backup 6 days old, the new PC's clock in 2020, no internet → the date question, second confirmation; the jump from the latest clock; **HA16-1**: backup 4 days old, 6 days old with 2 000 sales a day, "none found" → no number twice (jump 30 000 + 4 × 8 640 = 64 560 for 6 days, v0.22 BR-18); paper number path; over 3 days old "none found" without `old_backup_confirmed` → 422; hold read from stream `hub` with an index (query plan asserted) and kept in memory (HA16-8); Hold: `HubRestored` once; sale, return and reopen all refused; fiscal worker held; desk sentence; Confirm with paper numbers → floors `+ jump` over the largest; `null` only with the confirmation; a huge number needs `confirm_large`; Confirm twice → 409; the same backup restored twice with "none found" → floors from `prior` keep numbers unique; kill right after the commit → the reset and the backup still happen (derived from `OwnerSyncReset` / `BackupCompleted`); a second `HubRestored` with the same `restore_id` is never written; a go-back without a hold makes the owner-sync reset due (HA8-10); **without any sale after the restore**: a spare PC with older data of this branch (to 100) and a backup of the other hub (to 130) restored → Confirm "none found" → next numbers above 130 + 9 999 (HA10-2's rows, now only reachable by a pair restore); RB-7's support step with an older folder → hold, Confirm "none found" → numbers above every folder and the backup; **HA11-2's table**: `--pre-migrate` over an unconfirmed held restore → held; `--force` restore cut after S7 with the staged DB lost, run again without `--force` → refused (other inputs), with `--force` → held, numbers new; damaged live DB → `DAMAGED` typed, held; an ordinary go-back → no hold; **HA12-2's table**: step h with a damaged live DB, cut after h and after i, installer again → held; `--force --no-start` then the same without `--force` → held; live `hub.sqlite` missing or 0 bytes → `DAMAGED`, held; an ordinary go-back not `ready` in time, then sells, DB damaged, the same command again → held; the ordinary go-back with each of those cuts → still no hold; **HA13-1's four rows**, each with and without one hub start before the command (live DB 0 bytes / missing; installer and by hand) → held or refused, numbers after Confirm new; **HA14-1**: no upgrade, DB lost, `issue-admin-bootstrap` / `app-release`, next start → refused, no number sold; installer with the same → step d `missing`, the go-back **finishes, held** (HA15-1); **HA14-4**: `missing` with only an old pre-migrate file → no go-back, the pair restore offered; **HA13-5**: `restored.json` damaged after a held h → held; the hub refuses to start on it; the ordinary go-back (20 runs incl. cuts) → no hold; fiscal worker skips while held | A24c–A24e, B-1, O-1 |
| T17 | Clock: offline with OS and hub apart → amber, no restart (OS set 12 h wrong offline leaves a right hub right); trusted behind → one restart at quiet, not again within 6 h; trusted ahead with the last event in the past → one restart; ahead with stamped events → red at once with the support text (≤ 24 h) or the owner decision (> 24 h), never a restart, backups on time; TLS date error → red; launcher start on a wrong Windows clock with the cloud up, and months ahead with a TLS date error → waits and warns | A31, A6c |
| T18 | `printers_reachable` levels | A26a |
| T21 | `quietState` table; person-event rule; carried order; boot query plan | A15a–A15d |
| T22 | Cleanup keeps current, `upgrade.json`'s `from` / `to` / `old`, in-progress, 2 highest-seq candidates; `REJECTED` kept until 2 newer; a delete re-reads the pointers | A6e, A6i |
| T23 | Key card: direct send, no table row; last-4 confirm; mismatch 409; check group catches a typo | A23 |
| T24 | Seed config: missing / unparseable rules; `maintenance_hour` from opening hours (rounding); never `advertised_host`; firewall rule deleted then added, staff port only | A9–A9c |
| T25 | **Run in the Linux gate through `launcher upgrade --ask-dir` with `FakeHost`, answers written as files (HA16-4, HA17-2)**, three test builds side by side (`--test --build n`, HA17-11); an open pair restore finished in step 0 **followed by** the upgrade's own questions → numbers never reused (HA18-1); a killed `launcher upgrade` → its child restore stops before its next change (HA18-5); a failed step 3 → service started on `current.json`'s build (HA18-6); every question type incl. `secret` (deleted after reading) and `file`; the installer's `alive` stops → default or stop before the next change; the same installer run twice → `launcher.prev` stays the good launcher (HA17-10); a new launcher that starts no child → `launcher.prev` restored, the go-back runs (HA16-11); `run/boot.json` per step and per migration; `db-version` read-only, through SQLite (a WAL newer than the header counts); go-back with a build that throws at import uses the old build's `db-version`; power cut in I-3 step 4 then the installer again → offers finish / go back / install this; run 7's five go-back cases: a good file after one boot event goes back; "No" to newer data changes nothing; a cut inside the go-back's restore → the installer continues it; `--abort` refused during a go-back; repair of the same version never asks the failed build; step h on the old build when the new one changed the bootstrap table; h failing twice in `staging` → back to `installing`, service started; a cut inside the abort of h, then the installer again → `--abort --from-installer --build <old>`, `installing`, service started (HA10-3); h with an empty staged DB after the switch and a new build that throws at import → the old build stages again and the go-back finishes; h failing after the switch → `going_back` kept, the next run continues; no new child within 5 min of the start → fail and go-back offered (HA10-8); step d on a missing / 0-byte DB → `missing`, a file is asked for, step f asks `DAMAGED` (HA13-1); **HA11-2 / HA11-3**: step h with a damaged live DB (step d still passes) → step f asks, the restored hub is held; a pair restore with `going_back` open (cut after g, and cut before i) → `RESTORE_GO_BACK_OPEN`, nothing written, the installer then finishes the go-back, the pair restore then works; disk too small → stop before any change; a repair becomes `served`; the 180 s limit starts at the new child (a 120 s clock wait does not fail a good build); an old build facing a newer event `schema_version` → "call support" before any change | A15e, A3e |
| T27 | Rules without a test (HA16-17): A9d client version guard; A25 / A25a and Change settings → `advertised_host`; A30 table test with `FakeHost` (every check, every level); A6h operator check; A6j | A9d, A25, A30, A6h, A6j |

### 10.1a Automated — Part P2
| # | Test |
|---|---|
| T10 | Switch aborts when an order lands before the freeze (A16) |
| T11 | Rollback with / without non-boot events; `REJECTED` on `to` (A17) |
| T12 | `selftest` calls no `fetch`, `net.connect`, `listen` or worker starter (A14) |
| T16 | Verify: bad hash, bad signature, unknown key, os / version / build / commit mismatch, `launcher_min`, downgrade without `rollback` (A12, A13) |
| T20 | `inspect-seq` on a DB migrated past its build (A17) |
| T26 | Support bundle holds no secret (S-3) |

### 10.3 Live checks (pilot mini PC, Windows 11, pilot LAN printers)
| # | Check |
|---|---|
| L1 | Install on a PC with no `C:\ProgramData\PosHub`; all "must" steps green; `/setup` answers |
| L2 | Reboot → `ready` ≤ 90 s, nobody logged in (no disk check pending) |
| L3 | Pull the plug with open orders → back, nothing lost, reprints marked |
| L4 | Windows Update restarts in the closed period |
| L5 | Stop the service → one snapshot line, exit 0, no restart |
| L5a | With open orders, Start → Restart → snapshot + exit 0 logged before power-off (with `WaitToKillServiceTimeout` 30 s) |
| L5b | Kill the launcher → hub stops cleanly; one hub after the restart |
| L6 | LAN printers: status proven; paper-out → suspect reprint |
| L7 | Clock 2 days **behind** offline → wait, start, amber, **then connect the internet** → one restart when quiet, new events right; clock 5 h **ahead** → red, no loop, one restart once the restaurant is quiet after the stamped time, new events right; two weeks without a restart → note the drift |
| L11 | Backup to USB; restore on a second PC with the key card; hold blocks sale and return; Confirm with a paper number; owner sync reset; tablets reconnect after moving the reservation |
| L12 | Uninstall keeps data; reinstall the same version → runs (A6f idempotent) |
| L13 | Upgrade while open → warning; at closing → new build runs; a build that throws at import → go-back → old runs; a build whose **second** of two migrations fails → go-back restores the right pre-migrate file → old runs; then delete `current.json` → the old build still runs; pull the power during step 4, run the installer again → it offers finish / go back |
| L14 | Tablets, KDS, printers reconnect after every restart above |
| L15 | Reset the router → tablets reach the hub within 2 min |
| L16 | Ask folder and `operator.json` owned by the hub user; a child under the hub uid answers and reads the token (HA18-2); **Condition for the first Linux hub, not for the pilot (L-15).** **Linux VM with systemd** (HA6-5, HA7-8): `install.sh`; `sudo pos-hub restore` of a pair from the Windows box → the unit stops, every new file (journal, data folder, config) owned by `poshub`, the unit starts, hold shown; a cut after S6, a second run, `--abort` → the hub starts and reads its config; an I-4 go-back → `upgrade.json`, `current.json`, `COMMITTED`, `REJECTED` owned by `poshub`, the unit starts; backup files in `/var/lib/pos-hub/restore-in/` |
P2: L8 update A → B when quiet; L9 broken migration → self-test fails, stays on A; L10 `hub.mjs` throws at import → launcher rolls back; L10a same after an order → `failed_needs_human`, order intact.

### 10.4 Acceptance (record → test)
| Record | Tests |
|---|---|
| D0 host layer | T1–T4 |
| D1 packaging | T0, L1, L13 |
| D2 service | T5–T9, T22, T25, T27, L2, L5–L5b, L6, L7 |
| D3 installer | T9, T21, T24, T25, L1, L12, L13, L14 |
| D5 hardening | L1, L4, L15, T17 |
| D6 network | T2, T18, L11, L15 |
| D7 data | T13, T14, T15r, T23, L3, L5a, L11 |
| D8 first run | L1 |
| D4, D9 (P2) | T10–T12, T16, T20, T26, L8–L10a |

---

## §11. Build order and sizes — the `apps/hub` change list
**S** ≤ 1 day, **M** 2–3 days, **L** 4–5 days. One task per commit, TDD.

**Part P (pilot) — ≈ 42–46 days (HA16-16: run 10 counted 32–41 before; −5 to −7 for the cuts; +4 for `launcher upgrade`; +4 for task 10 as two L; 05's row B-1 ≈ 3 and one fix round ≈ 3 included)**
| # | Task | Size |
|---|---|---|
| 0 | §4.3 rows into their specs (owner approves H-2, H-3, A-1, B-1) | S |
| 1 | Spikes S2 + S3 (list below) | S (first week on the mini PC) |
| 2 | Host layer + `FakeHost` + lint (H-1, H-3) | M |
| 3 | Call sites (H-2) + P-0 + A9d + A9e | S |
| 4 | Stop before boot, yields, hard exit, exit codes 3 / 4, `boot.json` (H-4, H-5, A15e) | M |
| 5 | `appPath`, entry guards out, `DbAheadError`, bundle, `package-hub.mjs` (`--test`), **T0** (B-1…B-3, B-6) | M |
| 6 | Launcher `run`, `install`, `activate`, `cli`, `config`, clock wait, DB-ahead, child tracking A6i OS lock, A6j run files (H-6, H-7) | L |
| 7 | Events E-1 | S |
| 8 | Nightly backup, child verify, catch-up after the day close, `backup_age`, heartbeat field (D-1, A22b) | M |
| 9 | Key card direct send + last-4 (D-2, P-K) | S |
| 10a + 10b | Restore by data folder (pair, `--pre-migrate`, `--abort` before the switch, forward-only continue, Linux worker), first boot, hold, Confirm, derived follow-ups (D-3, D-4); 05's `nextInvoiceNumber` / `AdvanceInvoiceNumbers` built in 05 under row B-1 (≈ M there) | 2 × L (plus ≈ S for A3g in every DB opener and one shared test helper that creates a provisioned DB: measured in the v0.15 check: `openDb` `create: false` alone fails 570 of 610 hub DB tests; `create: true` in `test/helpers/db.ts` brings it to 111 (29 files), with the `HubProvisioned` guard 118 (34 files); the shared helper also writes `HubProvisioned`; the `new Database(` lint ban allows `:memory:` in tests; never an off switch in `boot()`, HA14-8, HA15-5) |
| 11 | WinSW XML + Inno installer pages (show `launcher upgrade` questions) + uninstall (I-1, I-2) | M |
| 11b | `launcher upgrade` (I-3 steps 0–5, go-back, `launcher.prev`), `newer-data`, `booted`; T25 on `FakeHost` (HA16-4) | L |
| 12 | Linux install script + unit + automount + `pos-hub` (I-4; upgrade = `launcher upgrade`) | S |
| 13 | Tiles, live addresses, host checks, clock rules, quiet state (S-1, S-2, Q-1) | M |
| 14 | Runbooks RB-5, RB-7 | S |
| 15 | Live checks L1–L15 | M |

**Spike list (task 1).** S2 on the mini PC: WinSW 2.12.0 accepts the account set by `sc.exe config … obj= "NT SERVICE\PosHub"`; `icacls` by the service SID (`sc showsid`) before and after the service exists (HA6-13); as that account: bind the port, write ProgramData, reach the cloud, each `hostChecks()` query returns a value, write + fsync + rename on exFAT and NTFS `POSBACKUP` sticks; restart on exit 3 / 4 repeats, never after 0; WinSW stops the hub first with Ctrl+C (record), IPC `stop` stops it; Restart and a Windows Update restart with `WaitToKillServiceTimeout` = 30 000, measured **after one reboot** (HA6-12): how long the stop gets; pulling the plug in A24 S6 (staging) and S7 (the config switch) on NTFS, then run again and `--abort` — the one rename that must survive is `config.json`'s; rename onto an open `hub.sqlite` fails (A24 step 2 makes this moot, record); `Write-VolumeCache` as Administrator; DHCP lease time after service start; Windows Time step delay; BIOS keeps local time after a battery change. the lock helper of A6i (a second process refused, the lock freed when the holder is killed, `operator.json` readable meanwhile) and Inno Setup driving `launcher upgrade --ask-dir` (HA17-1, HA17-2); S3: the Windows folder packaged on Linux loads both natives under the service account; Defender holds on `app\*.partial` (the 10 s retry). Report → `docs/plans/10-spikes.md`.

**Part P2 ≈ 15 days. Part L: L-9 ≈ 6 days before the first customer with USB printers.**

---

## §12. Definition of Done, questions

### 12.1 Definition of Done (Part P)
T0–T9, T13–T15r, T17, T18, T21–T25, T27 green; L1–L15 done on the pilot box with dates in RB-5; §4.3 rows approved and written into their specs; RB-5, RB-7 merged; one full install and restore rehearsal on the pilot mini PC two weeks before go-live (HA16-16); L16 before the first Linux hub (L-15); key card printed and confirmed.

### 12.3 Open questions (default = what this spec builds)
| # | Question | Default |
|---|---|---|
| Q3 | Cloud backup upload before L-13? | Later (L-3) |
| Q4 | AnyDesk on the pilot hub? | Yes, until L-6 |
| Q6 | Stolen hub before 06? | Developer re-registers the branch and restores from USB |
| Q7 | Pilot LAN printer models? | Owner buys; the test print gate decides |
| Q9 | `restore --undo` after a finished restore (HA8-5)? | **Answered 2026-12-18 by the owner: not in the pilot** (with "use this folder" and `--abort` after the switch) → L-14; RB-7 support step meanwhile (A24f) |
| Q8 | WinSW pre-shutdown: registry timeout (a), WinSW 3.x pre-release (b), own wrapper (c)? | (a) — HA5-9's recommendation; reversible |
Answered 2026-12-18: Q1 Windows; Q2 self-update in P2; Q5 time zone by wizard; U8–U11; Q9 (L-14).

### 12.4 Deferred until needed
Node 24 (09); ARM mini PCs; Windows Server; multiple hubs per branch; cashier-PC print agent; cloud-side detection of two hubs with one key (06); D63's computed backup hour; the public status firewall rule (HPA M97).

### 12.5 Closure
Runs 1–4: closures recorded in each run's file and in this spec's earlier versions (git history of `docs/specs/10_*`); run 5 checked every run-4 fix (its table "Run-4 fixes, checked one by one").

**Hostile run 5** (`10_Hub_Appliance_v0.5_hostile_run5.md`, REQUEST CHANGES — 0 / 9 / 13 / 5):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA5-1 | Major | Idempotent `install`: verify-and-keep, repair, `.bad` | A6f, T9, L12 |
| HA5-2 | Major | `activate` writes `REJECTED` + new `seq`; never chosen by fallback or DB-ahead | A6b, A6f, A6g, T9, L13 |
| HA5-3 | Major | Go-back by `db-version`; right pre-migrate file; `run/boot.json` | A15e, A3e, I-3 step 5, T25, L13 |
| HA5-4 | Major | `replaced-<ts>`; newer-data refusal; typed count; default No after `READY_ONCE` | A24 steps 4, 6; A24a; A6a step 5; I-3 5b; T14 |
| HA5-5 | Major | Marker first, service stopped, `--abort` | A24 steps 1–2, A24b, T14 |
| HA5-6 | Major | Hold on both series via `nextInvoiceNumber`; stored floors; paper numbers; hold derived from the DB; backup after Confirm; B13 / `z_no` named | U9, A24d, A24e, B-1, T15r |
| HA5-7 | Major | Confirm calls the hub's owner-sync reset; `close-business-day` | A24e, O-1, T15r |
| HA5-8 | Major | Restart only when behind, once per 6 h; ahead → red, no restart; BIOS local time | A31, §7.7, T17, L7 |
| HA5-9 | Major | No pre-shutdown element; `WaitToKillServiceTimeout` 30 s; Q8 | U3, §6.4, I-2 step 3, §7.4 |
| HA5-10 | Minor | `setImmediate` yields; real-child T5 | A5, T5 |
| HA5-11 | Minor | `run/child.json`; old PID waited / killed; hub's own hard exit | A5a, A6a step 2, T7 |
| HA5-12 | Minor | Verify in a child; one full check + hash; catch-up at quiet | A20, A22a |
| HA5-13 | Minor | `.new` + time in names + rename order; pruning keeps unknown files | A19, A19b, A20b, T13 |
| HA5-14 | Minor | `--test` packaging; T0 checks client apps; natives from packages, lockfile-pinned | A7, A10, §6.2 |
| HA5-15 | Minor | Rows H-3, A-1; F-2 widened | §4.3 |
| HA5-16 | Minor | Staff port only; guest rule with M97; delete before add | U10, A9b, T24 |
| HA5-17 | Minor | `maintenance_hour` from opening hours; rounding outwards | U11, A9c, T24 |
| HA5-18 | Minor | `max(config, manifest)` | A9d |
| HA5-19 | Minor | `pos-hub` command; `isHubOperator`; localhost link; prompted key | A1, A6h, A24 step 8 |
| HA5-20 | Minor | TLS date errors; OS comparison every 10 min; stop during the wait | A31, A6a step 4, T7, T17 |
| HA5-21 | Minor | Last-4 confirmation; check group | A23, T23 |
| HA5-22 | Minor | Seed through the config writer; unparseable rule | A9, A9a, A6f step 2, T24 |
| HA5-23 | Nit | P2 text carried in full | §3.5, §6P2, §10.1a |
| HA5-24 | Nit | Schema fields; restored config defaults; `status_link_key` absent until M100 | A9e |
| HA5-25 | Nit | `sync -f`; `/etc/pos-hub` owned by `poshub` | A6f step 6, A8 |
| HA5-26 | Nit | `usb` rows on Windows never forked | A3b, T3 |
| HA5-27 | Nit | Desk sentence; `DbAheadError` | §8, A3f |

**Hostile run 6** (`10_Hub_Appliance_v0.6_hostile_run6.md`, REQUEST CHANGES — 0 / 5 / 9 / 4):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA6-1 | Major | Journal written before each action, one fixed `replaced_dir`, continue on rerun, file-based `--abort` (delete present first), clean close before move, pruning guard | A24, A24-0, A24-R, A24b, A24-P, T14 |
| HA6-2 | Major | `hold` + `restored.json` recorded before the replace; only a full abort removes them; early end starts the service | A24-R R6, early end, A24a, T14 |
| HA6-3 | Major | Stop first; `old` from `upgrade.json`; the old build's `db-version` through SQLite; file found before `activate` | I-3 steps 0, 5a–5f; A6h `--build`; T25; L13 |
| HA6-4 | Major | Restart when off either way and the last event is in the past; else wait, putting off night events | A31, §7.4, T17, L7 |
| HA6-5 | Major | Linux `restore` as root, file work as the hub user | A1, A24-R, H-2, L16 |
| HA6-6 | Minor | `prior` maxima and floors from the replaced DB and kept sets; `null` needs a confirmation; large numbers twice | A24-R R6, A24e, T15r |
| HA6-7 | Minor | Reset and backup due derived from events; `OwnerSyncResetDone` | A24e2, §5, T15r |
| HA6-8 | Minor | Old `.bad` / `.partial` deleted; empty manifest = damaged; refused during a restore | A6f, T9 |
| HA6-9 | Minor | One encryption; USB byte copy | A19a, A20, T13 |
| HA6-10 | Minor | Refuse only on person / invoice events | A24a, T14 |
| HA6-11 | Minor | Two histories by `event_id` | A24-R R4, T14 |
| HA6-12 | Minor | Reboot asked; `pending_reboot` amber until then; first original value kept | I-2 steps 3, 5; S2 |
| HA6-13 | Minor | Service before ACL; grant by SID | I-2 step 3; S2 |
| HA6-14 | Minor | H-1 names the client version guard; B-1 the fiscal worker | §4.3 |
| HA6-15 | Nit | Worker always running, skips while held | A24d |
| HA6-16 | Nit | No full closed hour → closing hour / 4, page says so | A9c |
| HA6-17 | Nit | No backup event = overdue | A22a, T13 |
| HA6-18 | Nit | Record D7 corrected | decision record |

**Hostile run 7** (`10_Hub_Appliance_v0.7_hostile_run7.md`, REQUEST CHANGES — 0 / 5 / 7 / 3). Five Majors two runs in a row in the same area → the restore is **redesigned** (new data folder + one config switch) rather than patched again:
| # | Sev | Fix | Where |
|---|---|---|---|
| HA7-1 | Major | No move to undo: `--abort` = discard the staged folder, or write the previous config back; rule chosen once and stored; `restored.json` lives in the staged folder and is read only when that folder is live | A24, A24b, A24c, T14 |
| HA7-2 | Major | Staging rebuilt from scratch on each run; "switched" read from `config.data_dir`; no original/restored confusion is possible | A24-0, A24-S, T14 |
| HA7-3 | Major | Go-back decides old build, DB version, file (no min-seq) and newer data before changing anything; `going_back` blocks the launcher; installer continues an unfinished restore / go-back; `from` = `to` handled | I-3 steps 0–5, A6a step 1, A20, A24b, T25, L13 |
| HA7-4 | Major | Backup waits at most one night, only when the wait can succeed; else support at once; `opening_hours` stored | A31, A9, A9c, A22a, T17 |
| HA7-5 | Major | OS trusted only after a matching `Date` header in the last 10 min; offline → no restart | A31, T17, L7 |
| HA7-6 | Minor | Damaged live set: never touched; `DAMAGED` typed; Confirm banner | A24-S S4, A24d |
| HA7-7 | Minor | `previous-config.json` written with A9a inside the staged folder | A24-S S6, A24b |
| HA7-8 | Minor | Root = the launcher's `cli`; all file work incl. the journal as the hub user | A24-L, L16 |
| HA7-9 | Minor | Reuse 07's `OwnerSyncReset`; actor from `RestoreConfirmed` | A24e2, §5 |
| HA7-10 | Minor | `upgrade.json` after the stop; `served` set by the launcher; third choice | I-3 steps 0, 2, 4; A6a step 5 |
| HA7-11 | Minor | Key checked on every run; new link after a continued switch | A24-S S3, S8 |
| HA7-12 | Minor | PID wait checks the executable; abort timeout keeps the journal | A24-S S2, A24b |
| HA7-13 | Nit | `HubRestored` always, with `hold`; F-3 payload | A24a, A24c, A24d, F-3 |
| HA7-14 | Nit | `restore_id` dedupe | A24c, T15r |
| HA7-15 | Nit | Stale references fixed | §3.3, A9a, A17, H-3, §7.1, §9 |

**Hostile run 8** (`10_Hub_Appliance_v0.8_hostile_run8.md`, REQUEST CHANGES — 0 / 6 / 9 / 3; the data-folder redesign held at every cut):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA8-1 | Major | Cleanup never deletes `upgrade.json`'s builds; the third choice rejects a never-ready `to` | A6e, I-3 step 0, T9, T22 |
| HA8-2 | Major | Go-back restore on the old build; disk check before any change; a failed h returns to `installing`; admin link issued by the running hub after migrations | I-3 steps e, h; A24-S S6, S8; T25 |
| HA8-3 | Major | Exclusive operator lock; re-read before every delete and pointer write | A6i, A24-S S6, A24b, A24-P, T14 |
| HA8-4 | Major | Config read first, missing / damaged handled; every data folder compared; a newer folder offered first | A24-0, A24-S S4, A24b, T14 |
| HA8-5 | Major | `restore --undo` (owner default, Q9) | A24, A24u, §7.4, T14 |
| HA8-6 | Major | Launcher checks the OS clock against the cloud before the first spawn; concrete support step ≤ 24 h, owner decision above | A6c, A31, §7.4, T17, RB-5 |
| HA8-7 | Minor | Link and start before the journal is removed; `finishing` phase; no journal → start the service | A6a step 1, A24-0, A24-S S8, A24b |
| HA8-8 | Minor | `prior` from `data` and every `data-*`, both modes, the live set's `HubRestored`; unreadable sets named | A24-S S4, A24a |
| HA8-9 | Minor | Reads through copies; T14 compares the data files only | A24-S S4, T14 |
| HA8-10 | Minor | Reset due after a go-back without a hold | A24e2, T15r |
| HA8-11 | Minor | `apk\` copied into the staged folder | A24-S S6, T14 |
| HA8-12 | Minor | `served` at any `ready` of `to` | A6a step 5, T25 |
| HA8-13 | Minor | Linux: every launcher mode but service control as the hub user | A24-L, L16 |
| HA8-14 | Minor | fsync + flush before S7; S7a check on continue | A24-S S6, S7a |
| HA8-15 | Minor | Plan decided once at closing, stored; idle 30 for that restart | A31, T17 |
| HA8-16 | Nit | Defender exclusion `data*` | I-2 step 4 |
| HA8-17 | Nit | S3 skip on continue, missing DB file, installer asks files and key again, newest file of both folders | A24-0, A24-S S3, S4, I-3 step e |
| HA8-18 | Nit | Conclusion text; Confirm fields in §8 | §8, §12.5 |

**Hostile run 9** (`10_Hub_Appliance_v0.9_hostile_run9.md`, REQUEST CHANGES — 0 / 4 / 9 / 1; the data-folder base held at 192 cuts):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA9-1 | Major | Lock token passed on with `--lock`; installer abort mode `--from-installer` | A6i, A24b, I-3 steps 0, h, i; T14, T25 |
| HA9-2 | Major | `finishing` never switches back; a booted folder is never deleted by a restore; restage with a new id; S7a only before `finishing` | S6, S7a, S8, T14 |
| HA9-3 | Major | Switch rule A24-X (target checks; hold + prior into the target); `--undo` refused after a go-back or with an unreadable previous config; late `--abort` asks the count | A24-X, A24b, A24u, §5, T14, T15r |
| HA9-4 | Major | Offer only a containing folder with `hold: false`, else hold + prior; `mode: 'use_folder'`, `target_dir` never deleted | A24-J, S4, A24-X, A24b, T14 |
| HA9-5 | Minor | Failed `tonight` → `support`; plan from the real idle closed time; red at once | A31, §7.1, T17 |
| HA9-6 | Minor | Phase `done` before the start; the launcher spawns in it | A6a step 1, early end, A24b |
| HA9-7 | Minor | Stale lock by boot id and process start time, atomic take-over, lock before questions, clearer refusal | A6i, A24u |
| HA9-8 | Minor | Undo journal only continued; installer runs `--abort` for `aborting`, offers it for `staging` | A24u, I-3 step 0 |
| HA9-9 | Minor | Disk need = backup + largest set + 10 %; copies one at a time; `ENOSPC` = early end; go-back checks space first | S3, S4, I-3 step e |
| HA9-10 | Minor | 180 s counted from the new child | S8, I-3 step 4, T25 |
| HA9-11 | Minor | Event version needs a migration (packaging check); `db-version` reports event versions; go-back compares | A10, I-3 step d, A24-X, T25 |
| HA9-12 | Minor | RB-7's first question; no reseed over a folder with events; Linux user from `POS_HUB_HOME` | A24f, A24b, A24-L |
| HA9-13 | Minor | `tablet_app_files` host check; `app-release add` replaces a missing file with the same SHA-256 | A30, §4.3 row H-1 |
| HA9-14 | Nit | Text fixes (journal fields, no-journal rule, `from`, actor `null`, `--no-start`, prior of this branch) | A24-J, A24-0, I-3 step 0, A24e2, S8, S4 |

**Conclusion (v0.9):** superseded by v0.10.

**Conclusion (v0.10):** superseded by v0.11.

**Focused check of v0.10** (`10_Hub_Appliance_v0.10_check.md`, 3 Major / 6 Minor / 1 Nit):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA10-1 | Major | Owner: no switch back in the pilot (L-14). `--abort` only in `staging`, refuses after the switch and writes nothing; phase `switched` written before S7's config write, never left except forward; S7a failure stages again; `use_folder` / `undo` modes removed; every check before any write | A24, A24-J, A24-0, S7, S7a, early end, A24b, §9, T14 |
| HA10-2 | Major | Unreachable: no command switches to an older folder (`--undo`, "use this folder" removed); RB-7's support step always holds with `prior` from every folder and the backup | A24f, L-14, T14, T15r |
| HA10-3 | Major | Go-back abort always `--build <old> --from-installer`, only in `staging`, then `installing`; after the switch h only continues (S7a restages from the verified file); A24-X's target check gone | A24b, S7a, I-3 steps 0, h, cut rule; T25 |
| HA10-4 | Minor | Offer removed (L-14); S4 only names newer folders | S4 |
| HA10-5 | Minor | `done` journal: every command and step 0 start the service if stopped and remove it | A24-0, A24b, I-3 step 0, T14 |
| HA10-6 | Minor | Take-over under an exclusive OS lock on `run/operator.takeover`; re-read inside; boot-time tolerance on Windows | A6i, T14 |
| HA10-7 | Minor | `tonight` when ahead + `late` < closed period | A31, T17 |
| HA10-8 | Minor | No new child within 5 min of the start → failed | S8, I-3 step 4, T25 |
| HA10-9 | Minor | `go_back` mark removed (its only reader is gone) | A24a |
| HA10-10 | Nit | A6f's refusal kept for every journal phase; A24-0 text by `staged_dir`; T14 heading | A24-J, A24-0, T14 |

**Conclusion (v0.11):** superseded by v0.12.

**Focused re-check of v0.11** (`10_Hub_Appliance_v0.11_check.md`, 3 Major / 3 Minor / 1 Nit; all v0.10 rows in scope closed):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA11-1 | Major | Second way forward: F1 another good pair (held) in `switched` / `finishing`; F2 `finishing` without a booted hub → S7a, restage; `launcher install` allowed in `finishing`; installer goes on, then restore again | A6f, A24-J, A24-0, S7a, S8, I-3 step 0, T14 |
| HA11-2 | Major | `--pre-migrate` holds also when the live set is held, unreadable (`DAMAGED`) or the journal held; `force` stored; the live set = the pre-journal folder; restage keeps hold and the higher `prior`; step f asks first | A24-J, A24a, I-3 step f, T15r, T25 |
| HA11-3 | Major | Any restore without the installer's lock during `going_back` refuses before any write (`RESTORE_GO_BACK_OPEN`) | A24-0 (0), §9, T25 |
| HA11-4 | Minor | A restored DB below `backup_max_seq` never boots; F2 restages | A24c, T14 |
| HA11-5 | Minor | A restage records its new folder in the journal only at S7 | A24-J, S7a, T14 |
| HA11-6 | Minor | Support step: present config with only `data_dir` changed; `backup_max_seq` and `backup_at` given; journal removed last | A24f, T14 |
| HA11-7 | Nit | `config.enc` decrypted again for "S7 again"; step h skips the abort after an early end, no-journal `--abort --from-installer` leaves the service stopped; `late` moved back by the offset | A24-0, I-3 step h, A31 |

**Conclusion (v0.12):** superseded by v0.13.

**Focused re-check of v0.12** (`10_Hub_Appliance_v0.12_check.md`, 2 Major / 4 Minor / 1 Nit; all v0.11 rows closed; ordinary go-back without a hold in 23 runs):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA12-1 | Major | No go-back while a restore journal exists (`going_back` never written, `installing` kept); step 0 closes a booted `finishing` journal without files; F3: the go-back's continue checks the staged folder before the file | A24-J, A24-0 F3, I-3 steps 0, 5, T14 |
| HA12-2 | Major | Held also by a `restored.json` with `hold: true`; missing / empty DB = unreadable; restage after a boot held; `damaged` stored and passed; `prior` from `restored.json` | S4, A24-J, A24a, I-3 steps f–h, T15r |
| HA12-3 | Minor | S7a checks `user_version` ≤ the running build | S7a, T14 |
| HA12-4 | Minor | `launcher install` also in `switched` | A6f, A24-J, T14 |
| HA12-5 | Minor | Failed F1 / F2 restarts a booted hub | A24-0, T14 |
| HA12-6 | Minor | F2 waits for a booting hub; re-reads after the stop | A24-0 F2, T14 |
| HA12-7 | Nit | `--damaged-confirmed` + stored answer; `restored_db_short` names the command; `*.tmp` excluded from S4 | S4, A24a, A24c, I-3 steps f–h |

**Conclusion (v0.13):** superseded by v0.14.

**Focused re-check of v0.13** (`10_Hub_Appliance_v0.13_check.md`, 1 Major / 4 Minor / 1 Nit; HA12-1 closed; ordinary go-back without a hold in 20 runs):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA13-1 | Major | A provisioned hub never recreates a missing / 0-byte DB; the go-back's live set must contain the file's newest event, else unreadable and held; step d: `missing` ≠ version 0 | A3g, A24a, I-3 steps d, f; T14, T15r, T25 |
| HA13-2 | Minor | Unbooted current build `REJECTED` when a restore is open; F2 restages a DB newer than the build | I-3 step 0, A24-0 F2, T14 |
| HA13-3 | Minor | F3 writes the config first when not yet switched | A24-0 F3, T14 |
| HA13-4 | Minor | `live_before` in the journal; old build repaired in step 0; pair restore offered after two failed h; A24f clears `upgrade.json` | A24-J, A24a, A24f, I-3 steps 0, h; T14 |
| HA13-5 | Minor | `damaged` or an unparseable `restored.json` holds; the hub refuses an unparseable one | A24a, A24c, T15r |
| HA13-6 | Nit | `damaged` taken from the journal, never compared | A24-J, A24-0 |

**Conclusion (v0.14):** superseded by v0.15.

**Focused re-check of v0.14** (`10_Hub_Appliance_v0.14_check.md`, 1 Major / 6 Minor / 1 Nit; HA13-1 and HA12-2 closed; ordinary go-back without a hold in 49 runs):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA14-1 | Major | `openDb({ create })` default false; every opener of a provisioned DB refuses missing / 0 bytes; boot refuses a DB without `HubProvisioned`; `db-version` reports an eventless DB as `missing`; lint ban | A3g, I-3 step d, §7.4, T14, T15r |
| HA14-2 | Minor | Pair restore instead: old build, `--no-start`, installer token | I-3 step h, T14 |
| HA14-3 | Minor | `REJECTED` only after step 0 tried to finish the restore | I-3 step 0, T14 |
| HA14-4 | Minor | `missing` accepts only a file newer than the upgrade; else restore the last pair; file time shown | I-3 steps d, f; T15r |
| HA14-5 | Minor | F2 deletes an unreadable `restored.json` after `HubRestored` | A24-0 F2, A24c, T14 |
| HA14-6 | Minor | Old build repaired whenever `going_back` | I-3 step 0, T14 |
| HA14-7 | Minor | Known limit: lost `-wal`; runbook rule | A3g, §7.4 |
| HA14-8 | Nit | Shared test helper for A3g, sized in §11 | §11 |

**Conclusion (v0.15):** superseded by v0.16 (the v0.15 check: ready for owner approval).

**Focused re-check of v0.15** (`10_Hub_Appliance_v0.15_check.md`, **0 Major** / 3 Minor / 2 Nit; HA14-1 closed; 0 repeats in 448 runs; "ready for owner approval"):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA15-1 | Minor | A3g refuses only for the live DB in boot and commands that need it; `db-version` prints `missing`; `verify-backup` and the restore never need the live DB | A3g, T14, T15r |
| HA15-2 | Minor | Old build repaired in every journal phase during `going_back` with the installer's token | A6f, I-3 step 0, T14 |
| HA15-3 | Minor | RB-5: stay until the first local + USB backup; RB-7: no pair → re-register | A3g |
| HA15-4 | Nit | Second guard before the migrations; no `events` table = no `HubProvisioned` | A3g, T14 |
| HA15-5 | Nit | Test-helper size measured | §11 |

**Conclusion (v0.16):** superseded by v0.17 (hostile run 10: REQUEST CHANGES).

**Hostile run 10** (`10_Hub_Appliance_v0.16_hostile_run10.md`, REQUEST CHANGES — 0 / 4 / 13 / 4; the restore core held at 313 runs; owner 2026-12-18: all angle-8 cuts accepted, O-2 now, PC off at night):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA16-1 | Major | Jump `max(10 000, 5 000 × days)`; backup time shown; second confirmation over 3 days | A24e, §8, T15r |
| HA16-2 | Major | Backup right after the day close (PC off at night, owner); catch-up at boot + 10 min, 20 h / 48 h; `backup_age`; heartbeat + owner alert in 07 (O-2, owner); day-close banner (B-2) | A19, A22, A22a, A22b, A30, F-2, O-2, B-2, §7.1, §7.7, §8, T13 |
| HA16-3 | Major | One rule for unreadable run files | A6j, A24-0, §7.4, T14 |
| HA16-4 | Major | `launcher upgrade` owns I-3 on both OSes; `newer-data`, `booted`, `restore-worker` in A3e; T25 on `FakeHost` | A3e, A6a, I-3, I-4, §6.3, §7.6, §11, T25 |
| HA16-5 | Minor | Operator lock = OS lock for the whole command | A6i, T14 |
| HA16-6 | Minor | `supportedArchitectures` in `pnpm-workspace.yaml` | A7, §6.2 |
| HA16-7 | Minor | S8 prints only accepted hosts; Change settings rewrites `advertised_host` | S8, A25, H-1, §8, T27 |
| HA16-8 | Minor | Events on stream `hub`; hold read once and kept in memory | §5, A24d, T15r |
| HA16-9 | Minor | Retry `EPERM`/`EACCES`/`EBUSY` 10 s; non-essential run writes never stop the hub; `ready` retried | A9a, A15e, A6a step 5, T13 |
| HA16-10 | Minor | TLS date error before the first spawn = clock wrong | A6c, T8 |
| HA16-11 | Minor | `launcher.prev`; every installer installs its own launcher | A6d, I-3 steps 3, 5b, T25 |
| HA16-12 | Minor | Encryption off or recovery key stored; `disk_encryption` check | A24f, A30, §7.7 |
| HA16-13 | Minor | Hand-written key copy; `key_card` amber after 180 days | A23, A23a, §7.7 |
| HA16-14 | Minor | Linux: by-label check before the automount, 5 s | A22, I-4, T13 |
| HA16-15 | Minor | No pruning in the pilot (L-15) | A24-P |
| HA16-16 | Minor | Sizes redone, 10 as 2 × L, 11b `launcher upgrade`, rehearsal, spikes first week | §11, §12.1 |
| HA16-17 | Minor | T27; §10.4 ids | §10 |
| HA16-18 | Nit | A17 text; 03c version | §3.5, header |
| HA16-19 | Nit | `USB_NOT_SUPPORTED_ON_HOST` 422 | §9 |
| HA16-20 | Nit | Setup phase writes `ready` | A6a step 5 |
| HA16-21 | Nit | LAN key-card risk accepted; B-1 pin counts | A23a, B-1 |

**Conclusion (v0.17):** superseded by v0.18.

**Focused check of v0.17** (`10_Hub_Appliance_v0.17_check.md`, 4 Major / 7 Minor / 1 Nit; HA16-1 held to 40 days, HA16-3 closed, ordinary go-back without a hold in 34 runs; owner 2026-12-18: alert at 30 h):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA17-1 | Major | Lock on an empty file, text in `operator.json`; `Host.lock` mechanism per OS (Linux `flock`, Windows helper, S2) | A1, A6i, T14, spikes |
| HA17-2 | Major | Question files with four types, `alive`, `result.json`; one `ask.ts` for `upgrade` and `restore` | I-3, T25, spikes |
| HA17-3 | Major | R: a pair's config from `config.enc`; a config without the branch's `provisioned` is not switched | A24-0 R (b), (c), T14 |
| HA17-4 | Major | Retry a destination every 6 h at most; USB-only gap copies the newest local pair; keep one pair per business day | A20b, A22a, T13 |
| HA17-5 | Minor | Unreadable journal = absent; `pre_migrate` journal without `going_back` continued as a go-back | A6j, I-3 step 0, T14 |
| HA17-6 | Minor | `days` from the latest clock; date question without `clock-ok`; RB-7 newest pair, never "none found" after a second restore | A24e, A24f, T15r |
| HA17-7 | Minor | Owner: alert at 30 h | A22b, F-2, O-2 |
| HA17-8 | Minor | Overdue at boot runs at once with the day open | A22a, T13 |
| HA17-9 | Minor | Four day-close states; `GET /backup/status` for the desk | §4.2, B-2, T13 |
| HA17-10 | Minor | `launcher.prev` only from a different launcher; `upgrade` runs from the package | A6d, T25 |
| HA17-11 | Minor | `--test --build n`; `Host.service`, `Host.lock`; Linux users of `upgrade` | A1, A10, A24-L, T25 |
| HA17-12 | Nit | T14 text; S8 wording; `backup_at` = newest event time; never-backed-up destination red | T14, S8, A19, A22b |

**Conclusion (v0.18):** superseded by v0.19 (the v0.18 check: ready for owner approval).

**Focused check of v0.18** (`10_Hub_Appliance_v0.18_check.md`, **0 Major** / 6 Minor / 1 Nit; "ready for owner approval"):
| # | Sev | Fix | Where |
|---|---|---|---|
| HA18-1 | Minor | `n` = highest + 1; answer repeats `id`; `result.json` only by the lock holder; installer gone in `staging` = early end | I-3, T25 |
| HA18-2 | Minor | Linux: ask folder and `operator.json` owned by the hub user; read-only try-lock | A6i, I-3, L16 |
| HA18-3 | Minor | Without `upgrade.json`, `to` = `current.json`'s version; a hold after `finishing` accepted | I-3 step c, T14 |
| HA18-4 | Minor | Open business day counts per calendar day; "today" = calendar day | A20b, T13 |
| HA18-5 | Minor | Child stops when its lock holder dies; new holder removes the old `operator.json` | A6i, T25 |
| HA18-6 | Minor | Package outside `{tmp}`; failed step 3 restarts the service; `launcher-alive` | I-3, T25 |
| HA18-7 | Nit | Gap bound; 6 h is the catch-up's; USB age from the pair's time; volume retry hourly; `alive` by change on the monotonic clock | A22a, A22b, I-3, T13 |

**Conclusion (v0.19):** 0 Major in the v0.18 check; v0.19 changes text only, as that check gave it. **APPROVED by the owner on 2026-12-18.** After approval: §4.3 rows into their specs (owner approves H-2, H-3, A-1, B-1, B-2, O-2 and the D53 30 h change), `docs/plans/10-hub-appliance-plan.md`, spike S2 / S3 in the first week on the mini PC (the Windows lock helper and Inno Setup's file exchange decide task 6), then the build in §11's order.


## §13. Build record (v0.21)

Written after tasks 0–14 were built on `build/10-hub-appliance` (plan `docs/plans/10-plan.md`, status `docs/plans/10-status.md`). **Where this section and an earlier one differ, this section wins.** Owner 2026-12-18: every recommendation below accepted.

### 13.1 Decisions taken while building (now spec text)

| # | Rule | Was |
|---|---|---|
| AD-1 | Heartbeat `meta.last_backup_at { local, usb }` (epoch ms or null) lives in `OwnerPushRequest` (`@pos/events`); the cloud uses the shared schema. | O-2 (shape open) |
| AD-2 | `launcher_min` = `0.1.0`; manifest `min_client_version` = `1.0.0`; `built_at` ISO date; "above the last packaged build" = above the folders in the output folder. | A7, A10 (open) |
| AD-3 | `opening_hours = { opens, closes }` whole hours 0–23 (A9c, v0.20). P-0 refuses saving an **active** `usb` printer on Windows; archiving an old one is allowed. | A3b |
| AD-4 | `GET /backup/status` (desk, `close-business-day`) **and** `GET /admin/backup/status` (admin twin); "30 files" = pair files; a second run in the same minute takes the next free minute. | §4.2, A19, A20b |
| AD-5 | Change settings = `GET /admin/queries/hub-addresses` + command `SetHubAddress` (`manage-devices`, no event); `/health` carries `advertised_host_missing`; host-check levels as built (cable Wi-Fi amber / none red; stick not found amber; AV, owner-sync, key card not printed amber; firewall missing red, wider amber); `pending_reboot` from `COMMITTED.at`. | A25, A30 |
| AD-6 | `POST /admin/commands/print-key-card` is a plain admin route (a 00 §3.7 command would write `processed_commands`, which P-1 forbids); `ConfirmKeyCard { last4 }` is a command (`manage-devices`, no event); the last 4 = the check group; a USB printer → `400 VALIDATION_FAILED`. Key code: Crockford base-32, 13 data groups + 1 check group (mod 2^20 − 3), `src/backup/key-code.ts`. | A23 |
| AD-7 | Launcher choices as built (`src/launcher/run.ts` holds the run mode; build 0 always refused, `test: true` needs `--allow-test`; `install` re-run keeps `COMMITTED` when already the unique highest; the repair of `old` carries `COMMITTED` / `REJECTED` / `READY_ONCE`; a bad `--lock` token → `OPERATOR_BUSY`; `launcher cli` writes nothing; `launcher config --set <json>` only `maintenance_hour`, `opening_hours`; the seed creates `data_dir` and `backup_dir`; the build that exited 4 is left out of A6g's choice). | A6–A6j |
| AD-8 | **The one command and question-file contract** (`launcher upgrade` ↔ hub, proved by `test/launcher/upgrade-contract.int.test.ts`): JSON on the last stdout line that parses as an object; `db-version` → `{ missing: true }` or `{ missing: false, user_version, unknown_event_versions, schema_versions }` (the running build computes the unknown versions); `newer-data` → `{ readable: false, reason, held: true }` or `{ readable: true, held, newer_events, last_at, newer: { person, invoice, other } }`; `booted` → `{ booted }`; `question-<n>.json { n, id: <key>-<random>, type, text, choices?: [{ value, text }], default? }`; `answer-<n>.json { id, value }`; `launcher-alive { n, at }` and `result.json { ok, outcome, text, at }` only by the lock holder; restore errors without a §9 code exit 2 with `restore_key_invalid`, `restore_backup_unreadable`, `restore_disk_space`, `restore_refused`, `restore_not_ready`, `restore_file_missing`, `restore_file_unreadable` (v0.23 BR-37). | I-3, A24a, §9 |
| AD-9 | Windows installer defaults as built (`PosHubSetup.iss`): Windows 10 and HDD warn, RAM < 3.5 GiB usable and < 20 GB free block; machine PATH; upgrade mode runs only `launcher upgrade`; the first failed "must" step stops the rest (exit 10, red page); `stopparentprocessfirst`; `/DAllowTest=1` test builds only; uninstall leaves the active-hours policy keys, the Defender exclusions and `incoming\` (kept with ProgramData). | I-1, I-2 |
| AD-10 | Confirm: "fresh `clock-ok`" = A31's 10-min window; read route `GET /admin/queries/restore-hold`; Confirm on admin home only; the date question is enforced by the screen; `by` = staff id; refusals per §9 v0.21 (`422 RESTORE_CONFIRMATION_REQUIRED`, BR-8). | A24e |
| AD-11 | Linux as built (`deploy/linux/`): `pos-hub.service` runs the launcher as `poshub`; root runs `install.sh` and `launcher upgrade` (A24-L split); the package is copied to `/var/lib/pos-hub-incoming/<version>/` (root-owned, readable, no links); the ask folder is the hub user's (HA18-2); automount `media-posbackup.{mount,automount}` (exFAT, `uid=poshub`); opening hours from `--opens` / `--closes`. | I-4 |

### 13.2 Rule changes (BR-n)

| # | Rule | Found by | Code |
|---|---|---|---|
| BR-1 | A22a: **at boot**, back up at once when no local pair exists **since the last closing** (by `opening_hours`), not only when the newest is older than 20 h — keeps one backup per closing even when the day is never closed and a mid-day catch-up ran (gap was up to ~42 h). | lane G | task 8 follow-up |
| BR-2 | A15e: the setup phase writes `boot.json` step 8 when it listens (a hub in setup is not "booting"). | lane F | task 4 follow-up |
| BR-3 | A30 `disk_encryption`: when the query is refused (the service account cannot read `Win32_EncryptableVolume`, spike S2) → amber "not read", never red; RB-5's recovery-key step is recorded in RB-5's L-table, not on the hub. | spike, RB-5 | task 13 follow-up |
| BR-4 | A22 / A30: no `POSBACKUP` volume is "not found", never "check failed" (`BACKUP_VOLUME` in `win32-ps.ts` must not exit 1 on an empty result). | spike | bug fix |
| BR-5 | A6f / I-3: `launcher install` writes `launcher-alive` while it copies (a long step 3 must not look dead to the installer, HA18-6). | lane P | task 6 follow-up |
| BR-6 | A6a: the launcher folder is a fixed path (`C:\Program Files\PosHub\launcher`, `/usr/lib/pos-hub/launcher`), not read from `ProgramFiles`. | lane P | task 6 follow-up |
| BR-7 | A24f's support step becomes a developer-only command **`pos-hub support use-folder <dir> <db.enc> <config.enc>`**: takes the operator lock, reads `prior` from every data folder and the decrypted pair (key prompted), writes `restored.json { hold: true, … }` into `<dir>`, switches `data_dir` through A9a, starts the service; always held (A24e Confirm follows). Replaces the hand steps in RB-7 §8; T14 row "RB-7's support step from a `switched` journal" becomes its test. Not offered in any installer or screen (L-14 unchanged). | lane T | new |
| BR-8 | §9: `422 RESTORE_CONFIRMATION_REQUIRED` (text in §9). | lane Q, owner | lane-10/confirm-code |
| BR-9 | A restored hub asks to print the key card once again (the pair's config has no `key_card_printed_at`; same key). RB-7 says so. | lane T | none |
| BR-10 | Opening hours after install (pilot): a developer step, `pos-hub` → `launcher config --set '{"opening_hours":…,"maintenance_hour":…}'` with the service stopped; a Change-settings screen is later (L-list). | lane T | none |
| BR-11 | B-2 (pilot): the admin's own day close (stock screens) shows no backup line; the admin home banner covers it. | lane R | none |
| BR-12 | ~~A25 restart at the next `quiet.ok` after `SetHubAddress`~~ — **replaced by BR-19 (v0.22)**. | lane H | — |
| BR-13 | A6i on Linux: `operator.json` belongs to the process holding the lock (root for an installer); only that process and its children read it. | lane L | none |
| BR-14 | I-4: `package-hub.mjs linux` puts `deploy/linux/` (install.sh, units) in the package; `install.sh` runs from there. | lane S | task 12 follow-up |
| BR-15 | CI: T14's root-only "Linux worker uid" row runs as root in `gate.yml` (hub shard 1, `sudo`); everywhere else it runs only as root. | CI | done |
| BR-16 | Confirm screen: the button for "one series found, the other none" reads "Confirm (an empty box = none found)". | lane T | task 10b follow-up |
| BR-17 | Recorded facts (no rule change): folder fsync is EPERM on Windows (A9a's `fsyncDir` is a no-op there); an A6i lock costs ~2.5 s on Windows (operator commands only); under WinSW as the virtual account an exit 0 leaves the service "Running" (the launcher exits 0 only after a stop, A4); `apps/hub/deploy/hub.service` (QA kit) and `deploy/linux/pos-hub.service` never both enabled on one box (RB-5); RB file names are `RB-5-hub-install.md`, `RB-7-hub-restore.md`; 00 v1.22 body §6.4 step 8 / test 15 `exit(0)` are overridden by its row H-3. Outside 10: `apps/client/.../order-screen/Cart.tsx` vs `cart.ts` differ only in case (a Windows build fails) — for the client owner. | spike, lanes | none |

### 13.4 Build review 1 fixes (v0.22)

Finding numbers are those of `docs/reviews/10-build-review-1.md` (R1-n). Where this table and an earlier rule differ, this table wins.

| # | Rule | Fixes |
|---|---|---|
| BR-18 | **Restore jump and the PC restore record** (owner 2026-12-19). Jump = `max(10 000, 5 000 × days) + 4 × minutes` (A24e). Confirm also appends `{ restore_id, backup_at, floors, at }` to `<home>\restores.json` (A9a write: temp, fsync, rename; never inside a data folder; a damaged file → renamed `.bad-<time>`, read as the floors in it that parse, and the Confirm needs `confirm_large`). Per series floor ≥ every recorded floor + jump − 1. A repeat then needs the first restored hub to have sold more than 4 a minute on average **and** its PC to be lost — RB-7 still forbids a second "none found" for the same backup. T15r: the review's two sequences (a) and (b) give no repeat. | R1-2 |
| BR-19 | **A new hub address works at once** (owner 2026-12-19; replaces BR-12). The M45 Host allowlist is read from the live config on each check (cached until the config changes), and holds the address in use at start, the new one, `localhost` / `127.0.0.1` and the guest-network rule. No restart. The screen says "Screens can use the new address now". Test: after `SetHubAddress` a request with the new Host passes, the old one still passes until the next start. | R1-4 |
| BR-20 | **Backup errors are always recorded.** `reasonOf` takes any `code` (number, null, string); every exception inside a backup run ends in `BackupFailed { reason }` (unknown → `host_command_failed`); a test lets the host command fail with a numeric exit code and with a timeout. | R1-1 |
| BR-21 | **The USB copy leaves the main thread.** Copy, fsync and hash of a backup run in a worker thread (or async streams in chunks); the event loop is never blocked more than ~50 ms by a backup (asserted in `test:perf`, not the gate). | R1-6 |
| BR-22 | **Two `backup_age` rows**: ids `backup_age_local` and `backup_age_usb`; admin home shows a red banner for a red `backup_age_*`. RB-5 §7.5 reads both. | R1-5 |
| BR-23 | **"Backup done" means since the last closing**: B-2's `done` only when a local pair exists after the last closing (by `opening_hours`) and no run is going; otherwise `due` ("Backup not made since closing"). "The last closing" = the later of the `opening_hours` closing hour (24 h ago when not set) and the newest day close. While the business day is open (05: no `close-business-day` since it opened) the state is never `done` or `local_only` ("you may switch off" is shown only after closing); it is `due`. A run killed mid-way leaves no `BackupCompleted`, so it counts as no pair (no new event). The desk day-close screen (05 B-2, `apps/client`) shows `due` as "Backup not made since closing". | R1-7 |
| BR-24 | A replaced, empty stick: before "already on USB", the file is looked for on the stick; missing → copy. | R1-21 |
| BR-25 | **A refusal changes nothing** (A24, restore and `use-folder`): every input is read and checked (files exist, readable, key, versions incl. `user_version` for `use-folder`) **before** S1; any error after S1 ends as `restore_refused` / early end with the service started again and a JSON last line; S2 waits up to 60 s for the stop (no 10 s `runPs` limit on `Stop-Service`) and starts the service when it is `stopping` or `stopped`; on Windows S2 checks the PID's executable path (launcher's `defaultExePath`); a cut restore's config is decrypted into `<home>\tmp`, never beside the backup. RB-7 §4/§6 name `--abort`. | R1-3, R1-8, R1-16, R1-17, R1-20, R1-22 |
| BR-26 | **Upgrade time-out**: when the hub did not stop within 60 s, the launcher waits for the stop to end, starts the service again and says "nothing changed; the hub runs again". `started_at` of step 3 is stored per attempt. T25 rows. | R1-11, R1-19 |
| BR-27 | Setup in upgrade mode runs the A8 permissions step too (it can be repeated). | R1-9 |
| BR-28 | **Seed never points at an older folder**: when `config.json` is missing or empty and any `data*` folder other than `<home>\data` exists, the launcher does not seed; it exits 2 with `config_missing_with_data` and RB-7 §8 (`use-folder`) is the way back. | R1-13 |
| BR-29 | `pending_reboot` reads `COMMITTED.at` of the running build in `startHostLifecycle` (wiring test). | R1-12 |
| BR-30 | Launcher: a child's exit 0 without a requested stop → the launcher exits 1 (WinSW restarts); `checkReady`'s read is inside its `try`. | R1-14, R1-15 |
| BR-31 | Installer: `OPERATOR_BUSY` reaches the person (Setup watches the launcher process and reads the last line of its log); `/ANSWERS` and `/ASKEXTERNAL` exist only with `/DAllowTest=1`. | R1-18, R1-25 |
| BR-32 | `backup_volume` row shows the total size of old data folders (A24-P). | R1-23 (size only) |
| BR-33 | **Windows CI on the build**: `windows-installer.yml` (and the spike job that runs the host commands as the service account) also runs on pushes to `build/10-*` and on PRs into `main` that touch `apps/hub/**`; it adds a USB-less backup run and a restore refusal as `NT SERVICE\PosHub`. | R1-10 |
| — | Left: a low-disk warning (owner decision later, L-list); Linux extras of R1-26 stay, nothing added before L16; R1-24 stays L16. | R1-23, R1-24, R1-26 |

### 13.5 Build review 2 fixes (v0.23)

Finding numbers are those of `docs/reviews/10-build-review-2.md` (R2-n). Where this table and an earlier rule differ, this table wins.

| # | Rule | Fixes |
|---|---|---|
| BR-34 | **Untrusted clock** (owner 2026-12-19): when the Confirm has no fresh `clock-ok` (A31), jump = `max(10 000, 5 000 × days) + 4 × minutes + 50 000` (50 000 ≈ 8.7 days at 4 a minute). The screen names the bigger jump. `minutes` / `days` also count from the latest of the hub clock, the OS clock, `clock-ok`, the newest `at` in `restores.json` and the newest event time in the restored folder. T15r: the review's X1 (second PC 5 h behind, offline) gives no lower and no repeated number. | R2-1, R2-13 |
| BR-35 | **Flush failure is a warning** (owner 2026-12-19; changes BR-20): once both files of a pair are copied, hashed and renamed on the stick, the pair is a USB backup (`BackupCompleted usb`, with `flush: 'failed'`); a failed `Write-VolumeCache` / fsync gives an amber host-check line "USB stick not flushed: remove it only after Windows says it is safe" and no retry. Any failure before the rename stays `BackupFailed usb`. | R2-2 |
| BR-36 | **`use-folder` without a config** (owner 2026-12-19): when `config.json` is missing or empty, `use-folder` takes branch, keys and settings from the decrypted pair config (as a pair restore does), writes the config through A9a with `data_dir` = the chosen folder, and goes on as BR-7. BR-28's message names this command. Test: the review's X2 ends with a running hub on the chosen folder and no lower number. | R2-5 |
| BR-37 | **Restore checks before anything changes**: the key (decrypts the config of the pair: branch matches the provisioned branch), the backup's `user_version` against this build, and every file are checked before S1; the early end never throws (each clean-up step guarded, an `EBUSY` leaves the item and says so) and always ends with the service started (waits for `stopping` up to 120 s in total, then starts). `restore_file_missing`, `restore_file_unreadable` join AD-8's exit-2 list. | R2-4, R2-7, R2-9 |
| BR-38 | **Upgrade stop limit**: `notStopped()` waits at most 5 min, then "The hub did not stop: call support" (exit 1); a throwing `service.state()` is caught. | R2-8 |
| BR-39 | **The closing backup counts**: a pair made after the day close (or after the closing hour) is that closing's backup — "the last closing" = the latest closing hour not later than now, **unless a day close came after the closing hour before it; then that day close** (a day close covers its business day's closing hour); so a day closed at 02:16 with closing 03:00 stays `done` after 03:00 and boot does not back up again. A hub with no pair yet and no closing yet is `due`, not `failed`. | R2-6, R2-12 |
| BR-40 | Confirm screen: a 422 `confirm_large` caused only by a damaged `restores.json` says "The PC's restore record is damaged: the numbers jump higher. Confirm to go on." | R2-10 |
| BR-41 | `--key-file` exists only in test builds (`test: true` manifest or `POS_HUB_TEST=1`); release builds refuse it. | R2-11 |
| BR-42 | **Windows CI finished (BR-33 rest)**: `windows-installer.yml` also builds and installs the **release** form (no `/DAllowTest`, an unattended path only through the I-3 question files driven by the job); runs a provisioned hub as `NT SERVICE\PosHub` with a backup due and no stick (expects `not_found`, no crash) and with a stick-like folder volume if the runner allows (else recorded as live check); runs a restore refusal (wrong key) as the operator against the service; the racy `upgrade` check waits for `result.json`; two green runs in a row on the head before merge. Process checks run `Get-Process -ErrorAction SilentlyContinue` (no log noise). | R2-3, R2-14 |

### 13.6 First live install (v0.24)

| # | Rule | Was |
|---|---|---|
| BR-43 | Host-check read queries (A30, A26 adapters, A22 `POSBACKUP`): 30 s each, one at a time in one queue; service / operator / flush / lock keep 10 s, `Stop-Service` 60 s. A failed or timed-out query gives the row's amber "<thing> not read (timed out \| query failed)"; a row never shows the command. | A3a (10 s each, in parallel) |
| BR-44 | A second source inside the same command when the cmdlet answers nothing: firewall `netsh advfirewall firewall show rule name="POS Hub" verbose` (same A9b rules; "No rules match" = red missing); network type from the registry `NetworkList\Profiles` (networks joined since boot; none → amber "network type not read"); adapters `Win32_NetworkAdapter`; `POSBACKUP` `Win32_Volume`. | A26, A22, A30 (one source) |
| BR-45 | A hub address listed by `os.networkInterfaces()` is never "no network address". | A30 |

### 13.3 Still for the pilot mini PC

Power loss in restore S6 / S7 and in upgrade step h; shutdown time after a real reboot (`WaitToKillServiceTimeout` 30 000); `POSBACKUP` sticks (exFAT, NTFS) as the service account with fsync and `Write-VolumeCache`; Defender on (`.partial` hold, 10 s retry); the 1 GB backup stall on its disk; BIOS clock, DHCP, Windows Time; the real wizard under UAC and its dialogs; upgrade step 3 duration (BR-5); live checks L1–L15 and the rehearsal (§12.1).