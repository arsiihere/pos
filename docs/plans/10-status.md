# 10 Hub Appliance — status board

Plan: `docs/plans/10-plan.md`. **Integration branch:** `build/10-hub-appliance` (owner 2026-12-18: lanes merge here, not into `main` yet; draft PR #731 runs the gate). Spec: `docs/specs/10_Hub_Appliance_Spec_v0.20.md` (APPROVED 2026-12-18).

| # | Task | State | PR / commit | Note |
|---|---|---|---|---|
| 0 | §4.3 rows into their specs | docs #725; `errors.ts` in #730 | #725, #730 | |
| 1 | Spikes S2 + S3 | Windows-runner part done (`docs/plans/10-spikes.md`); mini-PC part open | spike/windows-s2 | lock helper and Inno file exchange PASS → tasks 6 and 11 unblocked |
| 2 | Host layer | in build branch | #730 | Linux lock = `flock` on a kept fd (same kernel lock); Windows parts unproven until S2 |
| 3 | Call sites, P-0, A9d, A9e | in build branch | #730 | AD-3; `hostChecks()` real queries in task 13; A9d manifest value wired by the bundle entry |
| 4 | Stop / exit contract | in build branch | lane-10/stop-exit | `requestRestart` → exit 3 through runHub (integration) |
| 5 | Bundle, package, T0 | in build branch | #728 | AD-2; T0 launcher rows wait for task 6; `DbAheadError` moved to task 4 |
| 6 | Launcher | in build branch | lane-10/launcher | AD-7; `launcher upgrade` = task 11b |
| 7 | Events E-1 | in build branch | #726 | `RestoreConfirmed.jump` per A24e / E-1 (§5 text lags: editorial) |
| 8 | Backup | in build branch | lane-10/backup | AD-4; `/health last_backup`, admin banner, B-2 screen open |
| 8b | 07 O-2 | in build branch | #727 | AD-1; cloud migration 0033 |
| 9 | Key card | in build branch | lane-10/key-card | AD-6; `src/backup/key-code.ts` used by restore S3 |
| 10c | 05 B-1, B-2 | B-1: in build branch; B-2 waits for task 8 | #729 | migration 0046; hold = in-memory flag, boot read in 10b; pins named in the PR |
| 10a | Restore part 1 | lane pushed | lane-10/restore | A3g + helper; ask.ts; pair / --pre-migrate / --abort / rule R / A24c / A24d boot read / A24-L; newer-data, booted, db-version; T14 rows of 10a (see the lane report for the rows not yet covered); AD-8 |
| 10b | Restore part 2 | not started | | |
| 11b | `launcher upgrade` | not started | | |
| 11 | WinSW + Inno | not started | | unblocked (S2-ask PASS) |
| 13 | Host checks, clock, quiet | in build branch | lane-10/host-checks | AD-5; Linux-only checks amber "not checked"; Windows queries for S2 |
| 12 | Linux script | not started | | first to cut if late |
| 14 | Runbooks | not started | | |
| 15 | Live checks L1–L15 | not started | | |
| R | Rehearsal | not started | | ≈ Fri 12 Feb 2027 |

## Deviations (AD-n)
- **AD-1 (task 8b, #727):** `meta.last_backup_at` is accepted by a cloud-local schema (`OwnerPushRequestO2` in `apps/cloud/src/modules/owner-view/ingest.ts`), not yet by `OwnerPushRequest` in `@pos/events` (07 §6.2 puts the contract there). Task 8 adds `meta` to `@pos/events` and the cloud drops its local copy. Timestamps are epoch ms, like `hub_time`.

- **AD-2 (task 5, #728):** values the spec leaves open: `launcher_min` = `0.1.0`; manifest `min_client_version` = `1.0.0`; `built_at` ISO date; "above the last packaged build" is checked against the folders in the output folder. `src/cli.ts` `run` imports `main.ts` (kept). The Node download for `--build` is written but untested here (nodejs.org not reachable); first proof in spike S3.

- **AD-3 (task 3, #730):** `opening_hours` = `{ opens, closes }` whole hours 0–23 (shape not in the spec; owner 2026-12-18: past midnight is common (till 02:00–03:00): `closes` < `opens` = after midnight, `opens` = `closes` = 24 h (spec 10 v0.20 A9c)). P-0 refuses only saving an **active** `usb` printer on Windows; archiving an old one is allowed.
- **AD-4 (task 8):** `GET /admin/backup/status` twin beside the desk route (guards cannot serve both sessions on one path); "30 files" counts pair files; a same-minute run takes the next free minute.
- **AD-5 (task 13):** Change settings = `GET /admin/queries/hub-addresses` + command `SetHubAddress` (`manage-devices`); `/health` carries `advertised_host_missing`; levels chosen where the spec gives none (cable Wi-Fi amber / none red, stick not found amber, AV / owner-sync / key card not printed amber, firewall missing red, wider amber); `pending_reboot` from `COMMITTED.at`; check texts are hub English (M82 string table to follow); A31 `<time>` shown ISO.
- **AD-6 (task 9):** `print-key-card` is a plain admin route (a 00 §3.7 command would write `processed_commands`, which P-1 forbids); `ConfirmKeyCard { last4 }` is a command (`manage-devices`, no event); last 4 = the check group; a USB printer → 400 `VALIDATION_FAILED`; reuses `lanTestPrint` (no new helper in `lan.ts`, import cycle).
- **AD-7 (task 6):** `src/launcher/run.ts` holds the run mode (testable; `main.ts` is the entry); build 0 always refused, `test: true` needs `--allow-test`; a re-run of `install` keeps `COMMITTED` when it is already the unique highest seq; the repair of `old` carries `COMMITTED` / `REJECTED` / `READY_ONCE`; a bad `--lock` token → `OPERATOR_BUSY` (other text); `launcher cli` writes nothing; `launcher config --set <json>` limited to `maintenance_hour`, `opening_hours`, no lock; the seed creates `data_dir` and `backup_dir`; process executable path read in `run.ts` (Linux `/proc`, Windows `Get-Process`, untested on Windows); the build that exited 4 is left out of A6g's choice.
- **AD-8 (task 10a):** values the spec leaves open: **one command contract with `launcher upgrade` (lane-10/contract; proved by `test/launcher/upgrade-contract.int.test.ts` on the real subcommands)**: every subcommand prints its JSON as the last stdout line that parses as an object (log lines may come before it). `db-version` exit 0: `{ missing: true }` (missing / 0-byte / eventless DB, A3g) or `{ missing: false, user_version, unknown_event_versions: [{ type, schema_version }], schema_versions }` — `unknown_event_versions` computed by the running (old) build against its own `@pos/events` registry (A10, HA9-11: any entry → call support); `schema_versions` is detail. `verify-backup <file>` exit 0 = good. `newer-data <file>` exit 0: `{ readable: false, reason: no_db | damaged | newest_event_missing, held: true }` or `{ readable: true, held, newer_events, last_at, newer: { person, invoice, other } }` — `newer_events` = person + invoice events above the file's MAX(seq), `last_at` = the newest event above it (ms | null, as `RESTORE_NEWER_DATA`); a file that cannot be decrypted or read exits 1. `booted <dir> <restore_id>` exit 0: `{ booted }`. `restore --pre-migrate <file> [--force] [--damaged-confirmed] --no-start --lock <token> --ask-dir <dir>`: exit 0 = finished, journal removed; non-zero → the launcher reads the journal. `restore --abort --from-installer --lock <token>`: exit 0 = undone. Question files (both `src/launcher/ask.ts` and `src/lib/ask.ts`, one format, `test/launcher/ask-contract.test.ts`): `question-<n>.json { n, id = <key>-<random>, type, text, choices?: [{ value, text }], default? }`, n = 1 + the highest in the folder across processes; `answer-<n>.json { id, value: string }` (another id, or a choice value outside the choices, ignored); a `secret` answer deleted once read; `alive` watched by change (mtime / size / content); `launcher-alive { n, at }` and `result.json { ok, outcome, text, at }` written **only by the lock holder** (a child `restore --lock` writes neither; the hub used to write `launcher-alive` as a bare count from every process that asked). Other values the spec leaves open: failures without a §9 code exit 2 with `restore_key_invalid`, `restore_backup_unreadable`, `restore_disk_space`, `restore_refused`, `restore_not_ready`; a pair restore on a PC without a config seeds `backup_dir = <home>/backups`, `min_client_version = 1.0.0`; `backup_at` = `recorded_at` of the newest event; Windows S2 PID check = alive only (no exe path) until S2.
- **Merge notes:** fixture count 102 → 109 when #726 and #729 both land; `RESTORE_HOLD` line in `errors.ts` is in #729 and lane A — keep one; #728 + #730: merge the `no-restricted-syntax` selectors into #730's hub blocks, `cli.ts` passes `host: thisHost()`, keep #728's removed entry guard with #730's `isHubOperator`; migration 0046 (#729) and cloud 0033 (#727) are taken.

## For spec 10 v0.21 (found while building)
- §7.4 row "A run file damaged" says the journal is read as `finishing`; A6j (v0.18, HA17-5) says absent, always — fix §7.4 (built: absent).
- A6i on Linux: `operator.json` is owned by whoever writes it (root for an installer); say whether the hub user must own it.
- Spike: `disk_encryption` (`Win32_EncryptableVolume`) is Access denied to `NT SERVICE\PosHub` → amber "not read" or another source.
- Spike: under WinSW as the virtual account an exit 0 leaves the service "Running" with no child (`SignalStopped` access denied); the launcher exits 0 only after a stop (A4), so record it; never exit 0 on its own.
- Spike: each A6i lock / try-lock costs ~2.5 s on Windows (PowerShell start); acceptable for operator commands, never on a request path.
- Spike: folder fsync is EPERM on Windows: A9a's `fsyncDir` stays a no-op there (record it).
- Spike (code bug, fix in task 6/13 follow-up): `BACKUP_VOLUME` in `win32-ps.ts` exits 1 when no stick → "check failed"; must read as "not found".
- Spike (client, outside 10): `order-screen/Cart.tsx` vs `cart.ts` differ only in case; a Windows build fails (P2 B-4 Windows release leg). Rename one.
- A22a: a day never closed plus a mid-day catch-up can stretch the gap to ~42 h; proposed: at boot, back up when no pair exists since the last closing (lane G).
- A15e: the setup phase stays at step 7 in `boot.json`, so a hub in setup looks "booting"; proposed: the setup phase writes step 8 when it listens (lane F).
- §4.2: name `/admin/backup/status`, `/admin/queries/hub-addresses`, `SetHubAddress`, `/health.advertised_host_missing` (AD-4, AD-5).
- A25: after Change settings the M45 Host allowlist keeps the old address until the next start; say whether the hub restarts (exit 3) after the write.
- 00 v1.22 body §6.4 step 8 and test 15 still say `exit(0)` (row H-3 overrides; editorial).

## Spec text fixed in spec 10 v0.20 (editorial, plus the owner's opening-hours answer)
- §5 `RestoreConfirmed` lists no `jump`; A24e and Foundation v1.21 E-1 do (#726).
- §4.3 B-1 says "the hold and floor reads add statements"; 05 v1.0.97 B-1 (followed) says only the floor read adds one: the hold is in memory, 0 statements (#729).
- A3b says `400 USB_NOT_SUPPORTED_ON_HOST`; §9, Foundation F-5 and 03c P-0 say 422 (built: 422, #730).
- §7.4 risk row still says the owner alert comes "after 24 h"; A22b, F-2 and O-2 say 30 h (#727).
