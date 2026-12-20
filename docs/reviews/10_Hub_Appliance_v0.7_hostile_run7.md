# 10 Hub Appliance v0.7 — hostile review, run 7

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.7.md` (branch `spec/hub-appliance`, `ec5f5d5`). `:n` without a file name = a line of that spec.
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; run 6 finding by finding (runs 1–5 through its table); the rules of Foundation v1.20 (§5.8, §5.10, D48, D53), 00 HPA v1.21, 03a v1.2.24, 03c v1.0.36, 05 v1.0.96 (B13, §3.15) and 09 v0.12 that v0.7 touches; `docs/runbooks/owner-sync.md`; code at `ec5f5d5`: `apps/hub/src/{main,lib/*,db/*,config/*,setup/*,auth/*,engine-host/*,billing/*,owner-view/*}`, `apps/cloud/src/modules/owner-view/{ingest,reset}.ts`.
- Method: fresh session. These were run, in throwaway copies outside the repo (nothing of them is committed):
  1. **The restore journal (A24, A24-0, A24-R, A24a, A24b) written literally from the text**, on databases made by the real 45 migrations. 19 cuts, before and inside R2–R9, on a PC with a DB; the same cuts on a PC without one. After each cut: run again, or `--abort`; without a DB also run again and then `--abort`. A cut after each sub-step of `--abort`, then `--abort` or the restore again. Run 6's cases R1–R6. Then the real `boot()` on one result. Encryption, key and service steps were stubbed.
  2. **The go-back (I-3 steps 5b–5f, A6b, A6f `activate`, A6g)** with real child processes for `db-version`, the real `runMigrations`, `makePreMigrateBackup` and `decryptFile`, and four bad builds: throws at import; second of two migrations fails; migrates, writes one hub event and fails at boot step 5 (that failure is simulated); a repair of the same version that throws.
  3. **A31 with A15b and A22a** as a 10-minute simulation over 2–10 days, on the real `createBranchClock`: behind, ahead, drift, and a Windows clock set wrong while offline.
  4. The real `issue-admin-bootstrap` code (the R8 write) on databases at migrations 5, 10, 20, 30, 40, 44 and 45.
  5. A file written by root with the A9a writer, read by another user.
- Owner decisions U8–U11 are settled; findings touch only the rules built on them.
- Not done: nothing ran on Windows or under systemd (this machine has none running). `launcher install` was read, not run again. A24-P pruning was read, not run. The repo's gate was not run (no code changed). "Cut" means the process stops there; it does not prove what a disk keeps after a real power loss.

**Checked and not a finding:**
- Run 6's R3 (abort after two cut runs gives the original), R4 (three runs, original kept), R5 (live `-wal` from R8, then abort → `integrity_check` ok) and R6 (live `-wal` split by a cut → one folder, all 540 events) now pass. R6 also passes when the checkpoint fails.
- On a PC with a DB, a second run after a cut ends right at 18 of 19 cuts, always with one `replaced` folder for that restore and the hold due. The one exception is HA7-2.
- An early end puts nothing in danger: original DB, no journal, service started. Other input files are refused while a restore is unfinished.
- Go-back, build throws at import: the old build reads version 45 and runs. Second migration fails: `pre-migrate-45-47` is chosen over `pre-migrate-46-47`, and the old build runs.
- Clock behind, ahead 5 h with an 11 h closed period, and 70 s of drift: one restart each, then right.
- The R8 write works on every older schema tried, so a backup older than the build is no problem there.
- `AdvanceInvoiceNumbers` with `prior` (A24e; read, not run) closes the "same file twice" case on the same PC.

**Verdict: REQUEST CHANGES** — 0 Blocker / 5 Major / 7 Minor / 3 Nit.

The journal is the right design, and a continued restore is now nearly safe. What is left sits at its edges: `--abort` decides from a state that it changes itself, R6 cannot be repeated after its last rename, and the go-back activates the old build before it knows that the DB can follow. None of the five needs the pilot box to fix.

---

## Major

**HA7-1 — `--abort` is wrong in R6, and wrong when it is run a second time.** Rule 2 (`:239`) applies whenever "`replaced_dir` holds no DB file". That is also true **after** abort has moved the DB back. Rule 2 does not touch `restored.json` or `config.json`. Run, on a PC with a DB:

| Case | Result |
|---|---|
| Cut in R6 after `restored.json` is written, before the first move (the checkpoint runs here); `--abort` | Rule 2. The original hub starts with `restored.json` still there → by A24c it writes `HubRestored` → **billing is blocked on a hub that was never restored**, and Confirm then jumps both series by 10 000. |
| Cut in R6 after the move, or before R7 copied the config; `--abort` | Rule 3 moves the DB back, then copies `config.json` from `replaced_dir` "when `had_config`". `had_config` is set in R6, the copy is made in R7 → `ENOENT`. The journal stays and the hub is down. `--abort` again → rule 2 → the false hold of row 1. |
| Any `--abort` of a `--pre-migrate` restore after the move | The same `ENOENT`: R7 is always skipped (`:236`). |
| Cut after R8; `--abort` cut after the DB moved back; `--abort` again | Rule 2 → journal gone, service started: **the original DB under the backup's `config.json`**. With a backup of another branch, the real `boot()` reached step 8 as that branch and saw 1 event; the 500 events of the real branch sat unused in the same file. |
| `--abort` cut, then the restore command again | A24-0 says "continue from its `step`", but the step is now a sub-step of abort. No rule. |

**Fix:**
- The first thing `--abort` writes is `{ mode_abort: true, abort_rule, abort_step }`. The rule is chosen once. A second `--abort` continues it; a restore command is refused with "an abort is unfinished: run `--abort`".
- Both rules delete `run/restored.json` before they remove the journal.
- Put the config back when the copy exists in `replaced_dir`, not when `had_config` is set.
- T14: a cut after every sub-step of abort, then abort again and restore again; abort in R6 before and after the move; abort of `--pre-migrate`.

**HA7-2 — R6 cannot be repeated once the new DB is in place.** The journal has one step, `replace`, for "move the old set" and "rename the decrypted file" (`:230`).
1. **Cut after the rename, run again:** the decrypted file is no longer in `restore-<id>.partial` → `ENOENT`, every time. The promise "run again (continues)" (`:405`) fails; only `--abort` is left, with HA7-1's faults.
2. **No DB on this PC** (file lost, or moved away by hand because it was damaged; `had_db: false`): the second run sees a `hub.sqlite` that is "not yet in `replaced_dir`" and **moves the restored DB there as if it were the original**. `--abort` then "puts it back". With the config copy of HA7-1 corrected, the run ended with the restored DB, the PC's own config, **no journal and no `restored.json`**: no hold, next sale number 101 again. These are numbers the tax authority already has.
3. **`had_db: false` and `--abort` after the rename:** rule 2 starts the service on the restored DB. After R7 it also has the backup's identity. The person asked to undo the restore and may switch the old hub on again: two hubs with one key.

**Fix:** journal sub-steps `replace.move` and `replace.place`. Move only when `had_db` is true. In `replace.place`, a missing decrypted file with `hub.sqlite` present means "done". `--abort` with `had_db: false` deletes the placed DB set, puts the config back, and deletes `restored.json`. T14: every cut also on a PC with no DB.

**HA7-3 — The go-back still ends with a hub that cannot start.** Five cases, all run:

| Case | Result |
|---|---|
| **a.** The new build migrates, writes one boot event (`SessionEnded`, `DeviceProfileSet`: HA6-10), then fails at step 5 | 5e checks the file "with `verify-backup`" (`:334`). A20 defines that as `MAX(seq)` ≥ **the live max** (`:209`). File 50, live 51 → fails → "call support", service stopped. The file was good: without that rule the same run went back and the old build was ready. |
| **b.** Newer person events; the person answers **No** to `--force` | 5f has already activated the old build and rejected the new one (`:335`). The early end starts the service → old build exits `4` → `no_build_for_db`. The text has no way back. |
| **c.** Cut inside the go-back's restore; installer again | "Go back": `db-version` cannot open the DB, and there is no rule for "no number". "Finish": `launcher install` refuses, because the journal exists (`:133`). The installer never mentions the unfinished restore. |
| **d.** After (c), `--abort` | The migrated DB comes back, the old build is current, the new one is `REJECTED` → `no_build_for_db`. |
| **e.** Repair of the same version (I-3 step 3, L12): `from` = `to` | 5c picks `from`, the build that just failed. It is asked for `db-version` and dies at import. |

Case (b) does not need a rare failure. `upgrade.json` is removed only by the installer. Power fails in step 4, the new build starts by itself and the restaurant works on it for a week. The next installer run offers "Go back to `<from>`".

**Fix:**
- `verify-backup <file> [--min-seq <n>]`. The nightly job passes the live max; the go-back passes nothing. Run it with `--build <old>`.
- Ask the newer-data question **before** `activate`. "No" → nothing changed; start the new build again and say so.
- Store the go-back in `upgrade.json` (`phase`, `old`, `file`, `force`). An installer run that finds the restore journal finishes that restore first, then goes on. `--abort` of a go-back's restore also activates the new build again, or refuses and names the installer.
- `from` = `to` → never offer `from`; take another candidate, or stop with "call support".
- No number from `db-version` → stop before `activate`.
- T25, L13: these five cases.

**HA7-4 — While the hub is ahead, the backup can stay off for ever.** A31 puts off "the nightly backup's `BackupCompleted` and any other hub-made event at `maintenance_hour`" until the OS time passes `lastRecordedAt` (`:259`). That needs a closed period longer than the hub is ahead. Simulated over 10 days:

| Hub ahead | Open | Restarts | Backups |
|---|---|---|---|
| 5 h | 12:00–01:00 | 1, then right | nightly |
| 5 h | 08:00–04:00 | 0 | **0** |
| 11 h 30 | 12:00–01:00 | 0 | **0** |
| 24 h | 12:00–01:00 | 0 | **0** |

- A22a says the opposite: older than 48 h → run at idle 30 (`:214`). The spec does not say which rule wins.
- The red text promises a restart "when the restaurant is quiet", which never comes in the last three rows. "Call support" starts only above 12 h, and no rule says what support can do.
- Other hub events also move `lastRecordedAt`, and A31 does not cover them: the sweeper ends idle sessions at any hour (`auth/session-sweeper.ts:49–76`).

A disk failure in that time loses everything since the last backup.
**Fix:** put the backup off only when the wait can succeed: the hub is ahead by less than the next closed period, and for one night at most (A9c must then store the opening hours; today only `maintenance_hour` reaches the config). After that A22a wins and the backup runs. If the wait cannot succeed, say "call support" at once, whatever the number of hours. RB-5 gets the support step (stop the service, wait until the OS time passes the last event, start). §7.1, T17: rows 2–4.

**HA7-5 — "OS right" is not defined without the cloud, and a wrong guess puts a right hub on the wrong time.** A31's first check needs "no cloud" (`:256`), and the restart rule starts with "OS right" (`:258`). Offline there is no `Date` header, so nothing can show which of the two clocks is right. L7 (`:484`) asks for an offline start with one restart when quiet, so a builder will trust the OS.
Simulated: hub right, internet down, a person sets Windows 12 h ahead (AM for PM). The hub is now "behind" → it restarts at the next quiet time → 12 h ahead. The next day Windows is corrected; the hub stays 12 h ahead and lands in HA7-4. `lib/clock.ts:18` never goes back behind the last event, so each invoice from then on carries a wrong `issued_at` and perhaps a wrong business date.
**Fix:** "OS right" = the OS clock agreed within 60 s with a `Date` header in the last 10 minutes. No such proof → no clock restart, only amber "cannot check the time without internet". An offline hub that is behind waits for the first poll. L7's first case gets "then connect the internet".

## Minor

**HA7-6 — Restoring over a damaged DB has no rule at R4.** R4 reads this PC's newest `event_id` and counts events (`:228`); R6 reads `prior` from it. On a file with damaged first pages the read throws "file is not a database" (run). R6 covers only the checkpoint. A damaged DB is the most likely reason to restore on the same PC. The way round it, moving the file away by hand, leads into HA7-2 (2).
**Fix:** cannot be read → say so, ask the person to type `DAMAGED`, keep the set, `prior` = the kept sets only, and Confirm shows "the old numbers could not be read: check the paper".

**HA7-7 — The copy of `config.json` in R7 is not safe against a cut.** "Copy … into `replaced_dir` if not there yet" (`:231`) has no temp file, fsync or rename. A cut that leaves an empty copy counts as "there". Run with an empty copy: `--abort` put it back and the original config was unreadable. The DB is safe and the pair plus the key card can rebuild the config, so Minor.
**Fix:** use the A9a method for this copy and for the copy back.

**HA7-8 — Linux: root's part of the restore is not finished** (`:100`, `:234`).
1. "Every file action of R3–R9 runs in a child", but R1 writes the journal, and the parent "only reads" it. If root writes it with the A9a writer it is `0600` root, and the service user gets `EACCES` (run). The child then cannot continue.
2. `--abort` is not named. If root puts `config.json` back with temp + rename, the hub cannot read its config and does not start.
3. Root runs `hub.mjs` from `/var/lib/pos-hub/app`, which the service user can change (A8). That turns A8's accepted risk into root access. Windows has the same shape with an elevated Administrator.

**Fix:** the launcher, which the service user cannot change, is the root parent: it stops and starts the unit and runs `hub.mjs` only as `poshub`. All journal writes and all of `--abort` run in that child. L16: also an `--abort`, then the hub starts.

**HA7-9 — `OwnerSyncResetDone` repeats an event that exists.** 07's reset already writes `OwnerSyncReset { generation, reason }` in the **same** transaction as the new generation (`owner-view/sync.ts:46–59`). A second event after it (`:245`) leaves a gap: a restart between the two makes a second reset (harmless by the runbook, but not needed), and a person's own "Reset owner sync" does not clear "reset due". Also, the reset needs `actor_id` and `device_id`, which the 10-minute retry does not have; `reason` allows only `first_start` and `admin`.
**Fix:** reset due = a `RestoreConfirmed` with no later `OwnerSyncReset`. Drop the new event. Take the actor from `RestoreConfirmed`, device `hub`.

**HA7-10 — `upgrade.json` starts too early and lives too long.** Step 0 writes it "before anything else" (`:324`). Answering **No** in step 1 leaves it there, so the next run offers to finish an upgrade that never began. A hub that came up by itself never clears it (HA7-3 b). And a newer installer, 13 after a cut upgrade 11 → 12, is offered only "finish 12" or "back to 11"; if it starts fresh, `from` becomes the broken 12.
**Fix:** write it after step 2. The launcher removes it, or marks it `served`, at the first `ready` of `to`. A third choice, "Install `<this version>`", keeps the old `from`.

**HA7-11 — A continued restore does not check the key again.** R3 is the only step that checks it, and R7 writes `backup_encryption_key` from what was typed (`:231`). After a cut in R6 the person types the key again; another card with a valid check group is accepted and stored. Later backups then do not open with the card the owner keeps. Also, a cut after R8 loses the printed admin link: the next run starts at R9 and prints none.
**Fix:** every run decrypts `config.enc` with the typed key before it goes on. R9 issues a new link if this run printed none.

**HA7-12 — R2 can wait for a process that is not the hub.** It waits for the PIDs in `run/child.json` and `run/launcher.json` (`:226`). After a power cut and a reboot the launcher does not spawn while the journal exists, so `child.json` keeps the old PID, and another program can have it. Result: a 60 s timeout. For `--abort` "as R2" (`:240`) no timeout rule exists, because an early end is allowed only before R6.
**Fix:** check the executable path, as A6a step 2 does. Timeout in `--abort` → keep the journal, exit `2`, say "stop the service and try again".

## Nit

**HA7-13** — A `--pre-migrate` restore without `--force` writes no event at all (`:236`, `:242`), so nothing in the DB says that it was replaced. Foundation §5.10 step 7 asks for `HubRestored`. Write it with `hold: false`, and derive the hold from `hold: true` only. Row F-3 also misses `prior`.

**HA7-14** — A cut between the `HubRestored` commit and the deletion of `restored.json` gives a second `HubRestored` (T15r says "once"). If the file cannot be deleted, the next start after Confirm holds again. Put the journal `id` in the event and skip an `id` that is already there.

**HA7-15** — Left over from v0.6: "A24 step 7" (A9a `:166`, row H-3 `:286`) and "A24 step 6 rules" (A17 `:202`) no longer exist; `replaced-<ts>` in §3.3 (`:153`) is `replaced-<id>`; `RESTORE_HUB_RUNNING` (`:433`) has no rule; §7.1 says "Clock restart (hub behind)" (`:383`), now both directions.

---

## Run-6 fixes, checked one by one

| Run 6 | Result | Open part |
|---|---|---|
| HA6-1 | Partly | R3–R6 closed (run). R1: the original comes back, but abort fails on the config: HA7-1. R6 of the new text is not repeatable: HA7-2 |
| HA6-2 | Partly | Hold written first, kept on a second run, early end starts the service: closed (run). Hold where none belongs: HA7-1; hold lost with no DB on the PC: HA7-2 |
| HA6-3 | Partly | Stop first, old build asked, version through SQLite: closed (run). File check, "No", a second run, same version: HA7-3; `upgrade.json`: HA7-10 |
| HA6-4 | Partly | Both directions and drift: closed (run). Backups put off without end: HA7-4; offline: HA7-5 |
| HA6-5 | Partly | Root plus a child is right; R1, `--abort` and the code root runs: HA7-8 |
| HA6-6 | **Closed** | `prior`, the second sentence and the typing guard are there; damaged DB: HA7-6 |
| HA6-7 | **Closed** | Survives a restart; use the existing event: HA7-9 |
| HA6-8 | **Closed** (read) | — |
| HA6-9 | **Closed** (read) | — |
| HA6-10 | Partly | Refusal rule right; `verify-backup` now stops on the same events: HA7-3 a |
| HA6-11 | **Closed** (read) | Unreadable DB: HA7-6 |
| HA6-12 | **Closed** (read) | Measured by S2 / L5a |
| HA6-13 | **Closed** (read) | Proven by S2 |
| HA6-14 | **Closed** | — |
| HA6-15 | **Closed** | — |
| HA6-16 | **Closed** | — |
| HA6-17 | **Closed** | — |
| HA6-18 | **Closed** | — |

"Closed" means the rule in the text is right against the code. None of it is built yet.

## Walks

| Walk | First time | Second time or after a cut |
|---|---|---|
| Restore pair, PC with a DB | Works | Works at 18 of 19 cuts; after R6's rename it cannot continue (HA7-2) |
| Restore pair, PC with no DB | Works | Restored DB taken for the original (HA7-2) |
| `--abort`, cut before R6 | Works | Works |
| `--abort`, cut in R6 | False hold, or `ENOENT` (HA7-1) | False hold (HA7-1) |
| `--abort`, cut after R7's copy | Works | Wrong config or a false hold if abort itself was cut (HA7-1) |
| `--pre-migrate` | Works | Cannot continue after the rename (HA7-2); abort fails (HA7-1) |
| Go-back, throws at import | Works | Not if `from` = `to` (HA7-3 e) |
| Go-back, second migration fails | Works | Installer stuck after a cut in the restore (HA7-3 c) |
| Go-back, fails after boot step 4 | **Stops**: good file refused (HA7-3 a) | Same |
| Clock behind, online | One restart, right | Once per 6 h, right |
| Clock behind, offline | Trusts Windows, right or wrong (HA7-5) | Same |
| Clock ahead, less than the closed period | One restart, right | — |
| Clock ahead, more than the closed period | Never right, **no backups** (HA7-4) | Same |

## Needs the pilot hardware

Run 6's list stands. Still open or changed:
1. Pulling the plug in R6 (before the move, between move and rename, after the rename), in R7's copy and in R8 on NTFS, then running again and `--abort`. The logic belongs in the gate (T14); whether renames and the copied config last does not (HA7-1, HA7-2, HA7-7).
2. Pulling the plug inside `--abort` itself, and inside the go-back's restore (HA7-1, HA7-3).
3. `NT SERVICE\PosHub`: service account, ACL by SID, WinSW (S2).
4. Stop time on Restart and on a Windows Update restart, after one reboot (S2, L5a).
5. How long Windows Time takes to correct a wrong clock once the internet is back, and the drift over two weeks (HA7-5, L7).
6. Whether `Write-VolumeCache` and the 10 s antivirus retry are enough for `app\`.

## Needs a Linux VM with systemd

1. L16: the root parent stops and starts the unit; every file, the journal included, belongs to `poshub` afterwards.
2. The same with a cut after R6, then a second run, and then `--abort`: the hub starts and reads its config (HA7-8).
3. I-4's upgrade with a go-back, run as root: who owns `current.json`, `COMMITTED` and `REJECTED` after `launcher activate`.

## Summary of fixes by place

| Place | Findings |
|---|---|
| A24b, T14 | HA7-1, HA7-12 |
| A24-R R2, R4, R6, R7, R9, A24-0, T14 | HA7-2, HA7-6, HA7-7, HA7-11, HA7-12 |
| I-3 steps 0–5, A20, T25, L13 | HA7-3, HA7-10 |
| A31, A22a, §7.1, T17, L7, RB-5 | HA7-4, HA7-5 |
| A1, A24-R (Linux), A6h, L16 | HA7-8 |
| A24e2, §5, T15r | HA7-9 |
| A24a, A24c, row F-3 | HA7-13, HA7-14 |
| §3.3, A9a, A17, H-3, §7.1, §9 | HA7-15 |
