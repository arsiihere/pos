# 10 Hub Appliance v0.14 — focused re-check of HA13-1, the HA12-2 table and the ordinary go-back

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.14.md` (branch `spec/hub-appliance`, `a29e2b0`). `:n` without a file name = a line of that spec.
- Scope: HA13-1's four rows (each with and without one hub start before the command), the HA12-2 table, the ordinary go-back, and the rules their fixes touch: A3g, A24-J, A24-0 (F2, F3), A24a, A24c, A24f, I-3 steps 0, d, f, h, T14, T15r, T25. Not a full review.
- Owner decision: going back after a restore is out of the pilot (L-14). Its absence is not a finding.
- Severity rule: a Major needs at most **one** failure (one cut, one damaged or lost file, one wrong answer) beyond the scenario. As in the v0.13 check, the lost DB in HA13-1's rows counts as that one failure. Rarer combinations are Minor, with their likelihood.
- Method: a throwaway prototype (not committed), written from the v0.14 text. Builds 11, 12 and 13 are three copies of the repo's hub with 45, 46 and 47 migrations. **Every hub start is the repo's real `boot()`**, with A3g, A24c and the `HubRestored` write added at their boot steps. `openDb`, `runMigrations`, `encryptFile` / `decryptFile`, `loadHubConfig`, `makePreMigrateBackup`, `issue-admin-bootstrap` and `app-release` are the repo's own code. Each command is its own process; a cut is a real `SIGKILL` of the whole process group, followed by a PC start. Every number sold goes to a ledger outside the hub, so a repeat is detected.
- Stubbed: the service manager (two spawns stand for the 2 s restart loop; the hub sells, then stops), the launcher and installer (their rules in a script, no pages), typed answers (given), one invoice series stored as events, "not ready in 180 s" (a flag), the operator lock (only the token).
- Read only: F2's wait for a booting hub, A24f, Linux (A24-L). Not done: Windows, systemd, Inno Setup, a real power loss.

**Verdict: 1 Major / 6 Minor / 1 Nit.** HA13-1's four rows are closed as written, with and without a hub start. The HA12-2 table is closed. The ordinary go-back got no hold in all 49 runs. But A3g guards only the hub's boot: two other commands of the same program still recreate a lost DB, and the hub then starts on it.

| Question | Answer |
|---|---|
| 1. Can a refusal or cut leave the hub with no way forward? | With at most one failure: **no**. Rarer: HA14-2 |
| 2. Can an invoice number be issued twice? | **Yes**: DB lost, then `pos-hub issue-admin-bootstrap` or `app-release` (HA14-1). Rarer: HA14-4, HA14-7 |
| 3. Can a failing step h get stuck? | With at most one failure: **no**. With a cut and two losses: **yes**, the new way out does not work (HA14-2) |

---

## Major

**HA14-1 — `issue-admin-bootstrap` and `app-release` recreate a lost DB, and A3g then lets the hub start on it.** A3g checks "missing or 0 bytes" in boot step 1 only (`:118`). Both subcommands (`:116`) open the DB with the same `openDb` (`setup/issue-admin-bootstrap.ts:32`, `app-update/cli.ts:37`), which creates the file. The command fails with `no such table`, but leaves a valid, empty `hub.sqlite` that is no longer 0 bytes. At the next spawn the hub runs all migrations on it and sells from 1.

The same file defeats step d (`:341`): `db-version` reads `user_version` 0, not `missing`, so steps e, f and h are skipped. This is HA13-1's second gap again.

This needs one failure (the lost file) and one normal command. With `db_missing` the hub is down and shows no page, so asking for a new admin link is a likely thing to try. `app-release` is less likely.

| Case (DB missing, and 0 bytes: same result) | Result |
|---|---|
| No upgrade. DB lost, one of the two commands, next hub start | Ready, no hold. **1, 2, 3 again** |
| Installer: 12 is ready late and sells 111–113, DB lost, `issue-admin-bootstrap`, answer Yes | Step d: version 0, no file asked, no hold, "ready on 11". **1, 2, 3 again** |
| The same with a hub start before the answer, or answer No and a PC start | The hub on 12 sells **1, 2, 3 again** before anyone answers. A go-back afterwards is held |
| By hand, 115 sold, DB lost, the command, then `--pre-migrate` before any hub sells | Held, next 10110 (A24a's "newest event" rule catches it) |

**Fix** (run: all 18 command rows are then held or refused, no repeat):
- A3g: the check belongs to **every** open of a provisioned hub's DB, not only to boot. `issue-admin-bootstrap` and `app-release`: `hub.sqlite` missing or 0 bytes → `db_missing`, exit `1`, nothing created. Simplest form: `openDb` creates a file only when the setup phase asks for it. This alone closes every row.
- Second guard (also closes every row alone, together with its step d part): boot refuses a provisioned config whose DB has no event of `provisioned.branch_id` (setup writes `HubProvisioned` before the config); step d reports a DB without events as `missing`.
- T14: each subcommand on a missing and a 0-byte DB → refused, the file unchanged. T15r: the first two rows above.

---

## Minor

**HA14-2 — "Restore a backup pair instead" cannot finish (the HA13-4 fix).** Step h (`:345`) runs `pos-hub restore <db> <config> --lock <token>`, then i and j. Run as written:
- S8 starts the service, but the launcher spawns nothing while `upgrade.json` says `going_back` (A6a step 1). The restore is never `ready`, and its journal stays in `finishing`.
- Step i: `activate` is refused while a journal exists (`:148`).
- The next installer run: the journal is now a pair restore, so step h gets `RESTORE_UNFINISHED`, the same offer follows, and the same end. A pair restore by hand and `--abort` → `RESTORE_GO_BACK_OPEN`. Installer 13 gets no further.

The command also runs on the current (new, failed) build, which may throw at import. Only RB-7's support step helps. *Likelihood: very low:* a cut after the switch, plus the staged DB **and** the pre-migrate file lost.
**Fix** (run, both cut points: held, next 10110): `launcher cli --build <old> restore <db> <config> --no-start --lock <token>`, then i and j. Allow `--no-start` for a pair when the installer's token is given.

**HA14-3 — Step 0 rejects a good build before it looks at the restore (the HA13-2 fix).** The first rule of step 0 (`:332`) writes `REJECTED` on a current build without `READY_ONCE`. Run: new PC, build 12, pair restored, cut during the first boot. Installer 13: 12 is `REJECTED`, then started and becomes ready, the journal is removed, 13 is installed and fails. Go-back: "Cannot go back: call support", because `from` is `REJECTED`. Installer 12 does not help either (13 is rejected, the DB is at 13's version). Way out (run): installer 12, then the pair by hand → held. *Likelihood: low:* a cut in the first boot after a restore on a new PC, and then a bad release.
**Fix** (run: goes back to 12 by itself): write `REJECTED` only when the restore journal is still there after step 0 tried to finish it and the build still has no `READY_ONCE`.

**HA14-4 — With `missing`, step e can take a pre-migrate file from an old upgrade.** "The newest one" (`:341`, `:342`) has no age limit, and the question in step f does not show the file's time. Run: 11 → 12 at invoice 110; 12 sells to 10,610; the DB is lost; installer 13 fails with `db_missing`; go-back, `DAMAGED`. The hub goes back to the data of invoice 110, although a newer backup pair may exist. Held, but with "none found" at Confirm the next number is 10110: **10110–10112 again**. *Likelihood: low:* the DB is lost, more than 9,999 invoices were sold since the last upgrade, and the person answers "none found" against the banner. Two failures. The data loss needs only the first, but answering No and restoring last night's pair works (run).
**Fix** (not run): for `missing`, accept only a file written after `upgrade.json.started_at`. Otherwise: "the data file is lost: restore the last backup pair" (`pos-hub restore`). Show the file's time in the `DAMAGED` question.

**HA14-5 — An unreadable `restored.json` blocks the same pair after `HubRestored` is written.** A24c (`:247`) refuses to start. F2 (`:230`) sees the `HubRestored` and does "S8 only", so the message's own advice ("the same files") fails each time (run). Another pair works by F1 (run). After a go-back, `--pre-migrate` again works, held (run). *Likelihood: very low:* a cut between the event and the delete, plus damage to that file.
**Fix** (run): F2 with a `HubRestored` of this `restore_id`: delete an unreadable `restored.json` before S8. The hold is already in the DB.

**HA14-6 — The old build is repaired only while a restore journal exists.** Step 0's repair rule (`:332`) is under "a restore journal". After step h the journal is gone, but `going_back` still needs the old build. Run: cut after h, build 11's files damaged, installer 11: step h cannot run → `installing`, 12 starts and migrates the restored copy, then "Cannot go back", `no_build_for_db`. Way out (run): a pair restore, held. After a cut behind step i, a second run of installer 11 is enough (run). *Likelihood: very low:* a cut plus damaged program files.
**Fix** (not run): the repair rule applies whenever `upgrade.json` says `going_back`.

**HA14-7 — A lost `hub.sqlite-wal` is not seen as lost data.** Run: the hub is killed after selling, the `-wal` is lost, next start (with or without a go-back) → **111–113 again**, no hold. The main file opens, contains the pre-migrate file's newest event, and has nothing newer. After a clean stop there is no `-wal` left (run: no repeat), and step b stops the hub first. *Likelihood: very low:* a kill or cut **and** the loss of that one file. Without a go-back this is today's hub behaviour.
**Fix**: none for the pilot. Record it in §9 as a known limit: never copy or delete `hub.sqlite` without its `-wal`.

## Nit

**HA14-8** — Plan: A3g breaks existing tests that boot a provisioned config on an empty folder. With the check in the repo's `boot()`, 92 of the 392 tests in the 39 files that call `boot()` fail with `db_missing`, in 21 files (0 fail without it). The task needs one test helper that creates the DB first, not an off switch in `boot()`.

---

## The tables

| Table, row | v0.14 |
|---|---|
| HA13-1 row 1: 12 ready late, sells 111–113, DB 0 bytes, Yes | **Closed** (run), with and without a hub start: step d `missing`, `DAMAGED`, held, next 10110 |
| HA13-1 row 2: the same, missing or 0 bytes, the launcher starts the hub first | **Closed** (run): `db_missing`, no DB created; then held, next 10110 |
| HA13-1 row 3: DB missing, no hub start | **Closed** (run): go-back held, next 10110. Answer No, then a PC start: `db_missing`; a pair restore works, held |
| HA13-1 row 4: by hand, missing or 0 bytes after 115 | **Closed** (run), with and without a hub start: held, next 10110 |
| The four rows with a CLI command in between | **HA14-1** |
| HA12-2 rows 1, 2: live DB damaged, 3 sales, cut after h / after i | **Closed** (run), also without a cut and with 7 other cuts; the same with a missing / 0-byte DB and 5 cuts each: held, next 10110 |
| HA12-2 row 3: `--force --no-start`, then without `--force` | **Closed** (run): held, next 10115 |
| HA12-2 row 4: live DB missing or 0 bytes, by hand | **Closed** (run): HA13-1 row 4 |
| HA12-2 row 5: ordinary by hand, sells 111–115, DB damaged / missing / 0 bytes, same command | **Closed** (run), with and without a hub start: held, next 10110 |

"Next 10110" is the result with "none found" at Confirm. It is above every sale in these rows.

## Other walks

| Walk | Result |
|---|---|
| **Ordinary go-back**, 12 fails in boot step 3 (no cut + 24 cuts) or throws at import (no cut + 23 cuts): before and after g, every step of h, inside i, after i and j, the first boot | 49 runs: all end on 11, **no hold**, next 111 after 110 |
| Cut after the `switched` journal write, after the config write, or in `finishing`; then the staged DB garbage / 0 bytes / missing | 9 runs: staged again, no hold, next 111 |
| The same cuts, only the pre-migrate file damaged (HA13-3) | 3 runs: finishes, no hold |
| The first two cuts, the whole staged folder lost (HA13-4, `live_before`) | 2 runs: staged again, no hold |
| The same three cuts, build 11's files damaged, installer 11 (HA13-4) | 3 runs: repaired, finishes, no hold |
| Cut after g, in h, after h, i or j; then the live DB missing or 0 bytes | 10 runs: held, next 10110 |
| The same cuts, live DB garbage | 5 runs: after j held. Else step d says "call support"; a pair restore works, held (run for g, h, i; under a failing 12 it needs installer 11 and the restore again) |
| Step h fails in `staging` (file damaged after g) | Back to `installing`; build 13 then installs |
| HA13-2, first form (new PC, 12 fails on the restored pair, installer 11) | Closed (run): 11 runs, held |
| HA13-5 row 1 (`restored.json` damaged after a held h) | Closed (run): held |

## Conclusion

The v0.14 rules do what they were added for, in the hub and in the go-back. The remaining Major is one missing line: the "lost DB" check must cover every command that opens the DB, not only the boot. The fix was run. After it, re-run only HA14-1's rows and T14's new test; a full table run is not needed. The Minors can go to the plan as tasks with their tests; HA14-2 and HA14-3 are one-line corrections to steps h and 0 and should go into the same version.

not ready — after the live database file is lost, `pos-hub issue-admin-bootstrap` (or `app-release`) creates an empty one, the hub starts on it and invoice numbers are issued twice (HA14-1).
