# 10 Hub Appliance — implementation plan

Spec: `docs/specs/10_Hub_Appliance_Spec_v0.20.md` (**APPROVED**, owner 2026-12-18). The spec is the source of truth. This plan only orders the work and says when each task is done. If the plan and the spec disagree, the spec wins (CLAUDE.md): stop and ask.

Status board: `docs/plans/10-status.md`. Decision record: `docs/design/deploy/hub-appliance-decision.md`.

## Global constraints
- **Scope:** Part P only (pilot, end of Feb 2027). P2 (self-update, signing, support bundle) and Part L are not started here.
- **Branches:** one task = one commit. Tasks merge through PRs into `main` with the `gate` green. A commit message cites the spec section, e.g. `feat(hub): Host layer and FakeHost [spec 10 §3.1 A1]`.
- **TDD:** every code task writes the failing test first and shows it red before the fix. The installer pages (Inno Setup) and the shell script are checked by the live checks L1–L15 and, for `install.sh`, by `shellcheck` in the gate.
- **Gate:** `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"`. Postgres stays on port 5433 and is never stopped or restarted. Timing asserts are not allowed (AD-32). Time comes from `FakeHost` and fake clocks.
- **Never in the gate or in cloud sessions:** Windows, WinSW, Inno Setup, a real power loss, `pnpm test:perf`. These belong to spikes S2 / S3 and live checks L1–L15, on the pilot mini PC.
- **Windows-first risks:** two mechanisms are proved only on Windows: the lock helper (A6i) and Inno Setup's file exchange (I-3 question files). Spike S2 tests both **before task 6 starts**. If either fails, stop and change the spec first (spec-first, CLAUDE.md).
- **Other modules:** row B-1 is built inside 05 (task 10c). Row O-2's cloud side is built inside 07 (task 8b). Both follow their own spec's rules and pins.
- **Deviations** go to the status board as AD-n, never silently.

## Calendar (honest)
Spec §11 sizes Part P at **≈ 42–46 working days**. From Mon 21 Dec 2026 to Fri 26 Feb 2027 there are about **50 working days**, and other modules share them. That leaves no slack for a second fix round.
- The spikes run in **week 1** on the mini PC (the owner buys it now).
- The **full rehearsal** (install, power cut, upgrade with go-back, restore with Confirm) runs **two weeks before go-live**, about Fri 12 Feb 2027 (spec §12.1).
- **Cut order if late, decided by the owner:** task 12 (Linux script, not needed by the pilot), then task 13's amber-only checks (`third_party_av`, `disk_encryption`, `network_private`), then L14 / L15. The restore (10a–10c), backup (8) and upgrade (11b) are never cut.

## Batches
| Batch | Tasks | What it delivers | Target week |
|---|---|---|---|
| B0 | 0, 1 | Error codes into `errors.ts`; spikes S2 + S3 on the mini PC | wk 1 (21–25 Dec) |
| B1 | 2, 3, 4, 5, 7 | Host layer, call sites, stop / exit contract, bundle + `package-hub.mjs` + T0, events | wk 2–3 |
| B2 | 6, 9, 8, 8b | Launcher (run, install, activate, cli, config, lock, run files); key card; backup + catch-up + `backup_age`; 07's heartbeat field and alert | wk 4–5 |
| B3 | 10c, 10a, 10b | 05's `nextInvoiceNumber` and floors; restore by data folder; hold, Confirm, follow-ups | wk 6–8 |
| B4 | 11b, 11, 13, 12 | `launcher upgrade`; WinSW + Inno pages + uninstall; host checks, tiles, quiet, clock; Linux script | wk 8–9 |
| Ops | 14, 15, R | Runbooks RB-5 / RB-7; live checks L1–L15; rehearsal | wk 9–10 |

## Tasks
Each row lists what to build, the spec section that defines it exactly, the test that goes red first (or the check), and "done when".

| # | Task | Spec | Red first / check | Done when |
|---|---|---|---|---|
| 0 | §4.3 rows into their specs (**done**: PR #725, Foundation v1.21, 00 v1.22, 03a v1.2.25, 03c v1.0.38, 05 v1.0.97, 07 v0.9.12, CLAUDE.md). Code part: append `KEY_CARD_NOT_PRINTED`, `KEY_CARD_MISMATCH`, `RESTORE_NOT_HELD`, `RESTORE_HOLD` (409) and `USB_NOT_SUPPORTED_ON_HOST` (422) to `@pos/domain/src/errors.ts` | §4.3, §9; Foundation v1.21 F-5 | Catalogue test lists the five codes with their status | Gate green |
| 1 | **Spikes S2 + S3** on the pilot mini PC (Windows 11). S2: WinSW 2.12.0 + `sc.exe config … obj= "NT SERVICE\PosHub"`; `icacls` by service SID; port, ProgramData, cloud, `hostChecks()` queries as that account; fsync + rename on exFAT / NTFS sticks; restart on exit 3 / 4, never after 0; Ctrl+C / IPC stop; shutdown time with `WaitToKillServiceTimeout` = 30 000 **after one reboot**; plug pulled in staging and at the config switch; `Write-VolumeCache`; DHCP lease; Windows Time; BIOS local time; online backup of a 1 GB DB while writing (stall); **the A6i lock helper** (PowerShell `FileShare.None` holder: a second process refused, freed when the holder is killed, `operator.json` readable meanwhile); **Inno Setup driving `launcher upgrade --ask-dir`** (start without waiting, read `question-n.json`, write `answer-n.json`, see `result.json`). S3: the Windows folder packaged on Linux loads both natives under the service account; Defender holds on `app\*.partial` | §11 spike list, A6i, I-3 | Manual, on the box | `docs/plans/10-spikes.md` written with every result. Lock helper and Inno file exchange **both work**, or the spec is changed first |
| 2 | Host layer: `src/host/{types,index,linux,win32,win32-ps,fake}.ts` with every member of A1 (incl. `service`, `lock`, `isHubOperator`); lint ban on OS-specific `process` members outside `src/host/`; lint ban on `new Database(` outside `db/connection.ts` (`:memory:` allowed in tests) | §3.1 A1–A3, A3g | T1–T4 (FakeHost per OS; lint fixture fails before the rule) | T1–T4 green |
| 3 | Call sites behind `Host` (H-2); P-0 (no USB child on Windows, `422 USB_NOT_SUPPORTED_ON_HOST`); A9d client version guard; A9e config schema fields (`key_card_printed_at`, `opening_hours`) | §3.1, A3b, A9d, A9e | T3, T27 (A9d row) | Green; no `process.platform` outside `src/host/` |
| 4 | Stop before boot, yields per step and per migration, hard exit 25 s, exit codes 0 / 1 / 3 / 4, `DbAheadError`, `run/boot.json`, `run/ready` (also in the setup phase, retried); provisioning `exit(3)` (00 H-3) | §3.2 A4–A5a, A3f, A15e, A6a step 5 | T5, T6, T25 (`boot.json` rows) | Green; 03a's stop tests still green |
| 5 | `appPath` + every A3c site; entry guards removed; `src/cli.ts` dispatcher (A3e list incl. `restore-worker`, `newer-data`, `booted`); `build.mjs`; `package-hub.mjs <os> (--build n \| --test [--build n])`; `supportedArchitectures` in `pnpm-workspace.yaml`; **T0** on the packaged folder | §3.1a, A3c–A3e, A7, A10, §6.2 | T0 (packaged folder starts provisioned and answers `/health`, `/staff/`, `/kds/`, `/ui/…`) | T0 green on Linux for both OS folders |
| 6 | Launcher: `run` (spawn rules, child tracking, ready, exit relay, DB-ahead), `install` (idempotent, `.partial`, verify, `COMMITTED`, `current.json`, flush), `activate`, `cli`, `config` (A9a, retries), clock wait (A6c incl. TLS date error), `launcher.prev`, cleanup (A6e), **A6i** operator lock (two files, `Host.lock`, token passing, child stops when parent dies), **A6j** run files | §3.2 A6–A6j, A9a | T7, T8, T9, T22, T14 (A6i / A6j rows) | Green. **Starts only after task 1 proved the lock helper** |
| 7 | Events E-1: `BackupCompleted`, `BackupFailed`, `HubRestored`, `RestoreConfirmed` (+ P2 two declared), all on `stream_type 'hub'` | §5, Foundation v1.21 E-1 | Event schema tests; the stream-type assertion | Green |
| 8 | Backup: pair (`.sqlite.enc` + `.config.enc`), local + USB, verify in a child (`verify-backup`), `.new` + rename order, after `close-business-day`, at `maintenance_hour`, catch-up per destination (20 h / 48 h / boot / 6 h retry / USB-only copy of the newest local pair), retention per business day, `backup_age` (A22b), `GET /backup/status`, `meta.last_backup_at` in the heartbeat; Linux by-label check | §3.6 A19–A22b, §4.2 | T13 (incl. the 60-day schedule simulation, USB missing, day never closed) | T13 green |
| 8b | **In 07** (row O-2): cloud ingests `meta.last_backup_at { local, usb }`; owner alert after 30 h on the branch card | 07 v0.9.12 O-2 | 07 heartbeat ingest test red first | 07 tests green |
| 9 | Key card: render (base-32 groups + check group + QR), direct LAN send (03c P-1), last-4 confirm, `key_card_printed_at`, amber after 180 days | §3.6 A23, A23a | T23 | Green |
| 10c | **In 05** (row B-1): `nextInvoiceNumber(tx, series)` replaces the three `MAX+1` sites; `AdvanceInvoiceNumbers` event + `invoice_number_floors` projection (one migration); `RESTORE_HOLD` while held; fiscal worker skips while held; pins updated by exactly the rows' count; B-2 day-close states in the desk | 05 v1.0.97 B-1, B-2 | 05 numbering test (floor honoured), hold test, pin test red first | 05 suite green; pins changed only as B-1 says |
| 10a | Restore part 1: shared test helper that creates a provisioned DB with `HubProvisioned`; `openDb({ create })` default false + A3g in every live-DB opener + second guard; `ask.ts` (console + folder front ends); `restore` pair: journal (A24-J), S1–S8, S7a, early end, `--abort` before the switch, rule R after the switch, `--pre-migrate` (A24a) incl. `newer-data`, A24c first boot (`restored_db_short`, unreadable `restored.json`), Linux worker | §3.6a A24–A24c, A24-L, A3g | T14 (every cut, every row in T14) | T14 green; the ~118 tests broken by A3g fixed through the helper, never by an off switch |
| 10b | Restore part 2: hold (A24d, in memory from stream `hub`), Confirm (A24e: jump by age, clock-safe days, second confirmation), follow-ups derived from events (owner-sync reset, backup after Confirm), banner texts | §3.6a A24d–A24f | T15r (every row incl. HA16-1, HA17-6) | T15r green |
| 11b | `launcher upgrade <package> --ask-dir`: I-3 steps 0–5 incl. the go-back (c–j), `upgrade.json`, service stop / start through `Host`, health poll (180 s from the new child, 5 min without one), `launcher.prev`, `alive` / `launcher-alive`, question files; `booted` subcommand | §6.4 I-3, A6d | T25 on `FakeHost` with answer files and three test builds | T25 green |
| 11 | `deploy/windows/`: WinSW XML (account, restart, stop), `PosHubSetup.iss` (pages: opening hours, firewall Private + Public local subnet, active hours, unpack outside `{tmp}`, run `launcher upgrade` and show its questions), `pos-hub.cmd`, uninstall | §6.4 I-1, I-2, A8, A9c, U10, U11 | Inno compile in CI if available; otherwise L1, L12, L13 on the box | Installer builds; L1 passes on the mini PC |
| 13 | Setup tiles, live addresses, Change settings → `advertised_host`, every host check of A30 (incl. `backup_age`, `disk_encryption`, `key_card` age), clock rules A31 (support text only), quiet state A15 | §3.4a, §3.7, §3.8 A25–A31 | T17, T18, T21, T27 | Green |
| 12 | `deploy/linux/`: `install.sh` (user `poshub`, folders, launcher, unit, automount, runs `launcher upgrade`), `pos-hub` wrapper | §6.4 I-4, A24-L | `shellcheck` in the gate | Clean. L16 waits for the first Linux hub (L-15) |
| 14 | Runbooks RB-5 hub install (Windows + Linux: encryption, key by hand, stay until the first local + USB backup, PC off only after "Backup done") and RB-7 hub restore (newest pair, never "none found" after a second restore, support step A24f) | §7.7, A23a, A24f | Review against §7.7 and A24f line by line | Every L check has its RB step |
| 15 | Live checks L1–L15 on the pilot mini PC (L16 later) | §10.3 | L1–L15 | Dates written into RB-5 |
| R | **Rehearsal**, about Fri 12 Feb 2027: clean install, key card, a day of test sales, day close + backup, plug pulled, upgrade to a broken test build and go-back, restore on a second PC with the key card, Confirm with a paper number, owner sync reset | §12.1 | The whole list | Owner signs it off in `10-status.md` |

## Definition of Done
Spec §12.1: T0–T9, T13–T15r, T17, T18, T21–T25 and T27 green in the gate. L1–L15 done on the pilot box, with dates in RB-5. The §4.3 rows are approved and written (PR #725). RB-5 and RB-7 merged. The key card printed and its last 4 characters confirmed. The rehearsal signed off. L16 waits until before the first Linux hub (L-15).
