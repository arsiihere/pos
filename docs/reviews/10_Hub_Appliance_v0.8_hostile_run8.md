# 10 Hub Appliance v0.8 — hostile review, run 8

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.8.md` (branch `spec/hub-appliance`, `631cb25`). `:n` without a file name = a line of that spec.
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; run 7 finding by finding (runs 1–6 through its table); the rules of Foundation v1.20 (§5.8, §5.10, D48, D53), 00 HPA v1.21, 03a v1.2.24, 03c v1.0.36, 05 v1.0.96 (B13, §3.15) and 09 v0.12 that v0.8 touches; `docs/runbooks/owner-sync.md`; code at `631cb25`: `apps/hub/src/{main,lib/*,db/*,config/*,setup/*,auth/*,sync/*,app-update/*,billing/*,owner-view/*}`, `apps/cloud/src/modules/owner-view/{ingest,reset}.ts`.
- Method: fresh session. These were run, in throwaway copies outside the repo (nothing of them is committed):
  1. **The restore (A24, A24-J, A24-0, A24-S, A24a, A24b) written literally from the text** on the repo's own `openDb`, `openReadOnly`, `runMigrations` (the real 45 migrations), `encryptFile` / `decryptFile`, `writeHubConfigAtomic`, `loadHubConfig`, writer and `issueAdminBootstrap`. Each run is its own process; a cut is a real `SIGKILL`. 23 cuts, before and inside S1–S8. After each cut: run again; `--abort`; run again and then `--abort`. A cut after each sub-step of both `--abort` rules, then `--abort` or the restore again. Five PCs: DB closed cleanly, DB of a killed hub (live `-wal`), no DB, DB with damaged first pages, DB damaged in the middle. `--pre-migrate --force`: the same cuts on the first two. SHA-256 of every live file before and after each case. The real `boot()` on three results.
  2. **The go-back (I-3 steps 0–5, A6a step 1, A6b, A6e, A6f, A6g)** with real child processes per build and the real `makePreMigrateBackup`: run 7's five cases, every cut in g–j, every cut of the restore inside h, and three new cases (HA8-1, HA8-2).
  3. **A31 with A15b, A19 and A22a** as a 10-minute simulation over 10–60 days on the real `createBranchClock`.
  4. Two restore windows at once; a lost `config.json`; a staged DB emptied after S7; an older backup on a newer build; a restore that reads as root a DB owned by another user.
- Owner decisions U8–U11 are settled; findings touch only the rules built on them.
- Stubbed: the service manager, the launcher (its rules in a script), the key's check group, the typed answers, `HubRestored` (a raw row: the event type does not exist yet). "Build 12 fails at boot step 5" and "disk full" are simulated.
- Not done: nothing ran on Windows or under systemd. PID waits, pruning (A24-P), ACLs, the firewall and the installer pages were read, not run. The repo's gate was not run (no code changed). A `SIGKILL` does not prove what a disk keeps after a real power loss.

**Checked and not a finding:**
- **The redesign holds.** For the pair and for `--pre-migrate`, on every PC above, at all 20 cuts from before S1 to just before the journal is removed in S8: running again ends with one new folder, one `HubRestored`, the hold and a started service. At the 19 of them where a journal exists, `--abort` gives back the byte-identical `config.json`, no journal and a started service.
- `hub.sqlite`, and a `-wal` that held data, were byte-identical in **every** case, finished or not. Only the side files change (HA8-9).
- Both `--abort` rules can be cut anywhere while the journal exists and run again. A restore command in between is refused.
- The real `boot()` reached step 8 on a restore cut in S6 and continued, and on an abort cut after the config came back and run again. With no DB, abort after S7 gives the setup hub back.
- All five go-back cases of run 7 end right (table below). So does every cut in g–j and in the restore inside h, when the failing build can still run `restore`.
- A backup at migration 40 restores on build 45.
- Clock: 48 h behind → one restart. Offline → no restart. Windows 12 h wrong while offline leaves a right hub right. 5 h ahead with an 11 h closed period → one restart. Drift is corrected. Backups run every night in every row (longest gap 26 h).
- Invoices sent twice after a restore are covered: the fiscal key is `invoice_ref` (`billing/fiscal/worker.ts:301`).

**Verdict: REQUEST CHANGES** — 0 Blocker / 6 Major / 9 Minor / 3 Nit.

The new data folder plus one config write is the right design and removes every run-7 restore state. Keep it. What is left is around it: which build runs the go-back, what may delete a folder, and what happens when the single truth, `config.json`, is itself lost. No Major needs another redesign; each fix is one or two rules.

---

## Major

**HA8-1 — The "third choice" deletes the good build, and the hub has no way back.** I-3 step 0 offers "Install `<this package>` (keeps the stored `from`)" (`:325`). But the folder cleanup A6e protects `current.json`, `from` / `to` of the **P2** file `update-state.json`, and the 2 candidates with the highest `seq` (`:132`). `run/upgrade.json` is not named. Run: 11 is good; 12 migrates 45 → 47 and fails at boot step 5; the person installs 13, which throws at import:

| Step | Result |
|---|---|
| `launcher install` 13, step 7 | `app/11` deleted (12 and 13 are the 2 highest) |
| Go-back step c | `from` = 11 is not runnable → `old` = **12**, the build that already failed |
| Steps d, i | 12 reads version 47, "no file needed", activated → 12 fails again. Hub down |
| Install 11 again | 11 exits `4` → A6g picks 12 → down. The go-back now has `from` = 12 → 12 again |

`pre-migrate-45-47.sqlite.enc` was on the disk all the time. Only two commands typed by hand brought the hub back (`restore --pre-migrate` with build 11, then `launcher activate 11`), and no runbook or screen says so.
**Fix:**
- A6e never deletes `from`, `to` or `old` of `run/upgrade.json`.
- The third choice writes `REJECTED` into a `to` that was never `READY_ONCE`, so it is never `old` or a fallback.
- T9, T22, T25: 11 → 12 (fails after migrating) → 13 (fails) → back to 11.

**HA8-2 — Go-back step h runs on the build that just failed, and its failure has no rule.** Step h is `pos-hub restore --pre-migrate <file>` (`:338`) without `--build`. `pos-hub` takes the build A6b picks (`:143`), and `activate <old>` comes only in step i. So the new build does the restore. Steps d and e do use `--build <old>`.
1. **Run:** migration 46 adds a column to `admin_bootstrap_tokens`, and the new build writes it. S6 calls `issueAdminBootstrap` in the **staged, not migrated** DB (`:229`) → "no column named note". The same happens with any new column in `events` or any other code fault in the new build. With `--build 11` the same go-back worked.
2. **Run:** step h ends early because the disk has less than 2 × the DB free (S3, `:226`). Steps a–f never check this, although a full disk is a likely reason for the failed upgrade.
3. In both cases `upgrade.json` stays `going_back`: the launcher spawns nothing (`:119`), every installer run repeats h (`:341`), and `--abort` refuses (`:237`). In case 1 the journal also makes `launcher install` refuse (`:134`). There is no way out except deleting files by hand.

The same S6 rule breaks a plain pair restore: a backup made before such a migration cannot be restored on the newer build (run), which is the normal case on a freshly installed PC.
**Fix:**
- Step h uses `--build <old>`, also when step 0 continues it.
- Check the free disk space in step e, before g.
- Rule for a failed h: abort its restore, set `phase` back to `installing`, start the service, say why. The person can then choose again.
- Do not write an admin link in the staged DB. Write it at the first boot, after the migrations (next to A24c), or in S8 after `ready`. A go-back needs no link at all.
- T14, T25: a newer build with a changed bootstrap table; h that fails twice.

**HA8-3 — Two restore windows can delete the live data folder.** No lock exists, and S6 starts with "delete any old `staged_dir`" (`:229`). The check "is it already live?" is made only once, at the start (`:222`). S4 and S5 wait for a person, so an old window can stay open for hours: a lost AnyDesk session, a second console, and the spec's own advice to "run it again with the same files". Run:
1. Window 1 waits after the question "OLD HUB IS OFF".
2. Window 2, same files → continues, switches, starts the service. The hub works; 25 new invoices.
3. Window 1 is answered → S6 deletes `staged_dir`, which is now `config.data_dir`. **The live DB with the new sales is gone**, and the hub cannot start.

This was run on Linux. On Windows the open DB file should block the delete while the hub runs, but not while it is stopped.
**Fix:** one exclusive lock for `restore`, `--abort`, `install` and `activate` (a file with PID and executable path, A6a step 2's rule for a stale one). In addition, read the journal and `config.data_dir` again just before S6, S7 and each delete: never delete the folder that the config names. T14: both orders, and `--abort` in the second window (run: the first window then fails with `ENOENT`, harmless).

**HA8-4 — A lost or damaged `config.json` stops everything, and afterwards the hub forgets where its data is.** A24 makes the config "the single truth" (`:220`), but no rule says what happens when it cannot be read. A bad disk or a power cut is a main reason to restore on the same PC.
1. **Deadlock (run, config of 0 bytes).** S1 writes the journal and S2 stops the service; then reading the config fails. Running again fails, `--abort` fails (it reads `config.data_dir`, `:234`), the installer's step 0 runs the same restore, and `launcher install --seed`, which could write a new config, refuses because of the journal (`:134`).
2. **Wrong folder (run).** After one finished restore the live set is `data-<id>`. The config is lost and the installer seeds a new one: `data_dir` = `data\` (A9), the **old** set. The next restore compares the backup only with that one (S4, `:227`). The screen said "20 events are missing"; the real live set with 70 newer events and 300 newer invoices was never named. Nothing is deleted and `prior` is right, but the person accepts the loss of days of sales without being told. Before v0.8 this could not happen, because the live folder was always `data\`.

**Fix:**
- A24-0 reads the config **before** S1. Not readable → no journal; say so and go on as with a damaged live set: typed word, `previous-config.json` = the damaged bytes, and "switched" decided from `staged_dir` only.
- S4 looks at **every** data folder (`data`, `data-*`) of the branch. If one is newer than the folder the config names, show it first and offer to use it (decrypt only `config.enc`, set `data_dir`): nothing is lost and no hold is needed.
- RB-7 starts with that question. T14: config missing, empty, and reseeded after a restore.

**HA8-5 — A finished restore cannot be undone, but the spec promises it.** "Restore on the wrong PC: … the old data folder stays, `--abort` returns to it" (`:412`), and "**Undo** = the previous `config.json` written back" (`:220`). But S8 first removes the journal (`:231`), and `--abort` finds `staged_dir` and its rule only in the journal (`:234`). Run on every PC: `--abort` after a finished restore finds no journal and changes nothing. A hub that now runs as another branch can be put back only by copying `previous-config.json` by hand.
**Fix:** either add `pos-hub restore --undo` (reads `<data_dir>\previous-config.json`; refuses newer person or invoice events with A24a's rule unless the count is typed; stop, A9a write, start; says which folder keeps the rest), or change `:220` and `:412` to "only until the restore has finished" and put the hand steps in RB-7. T14 covers the choice.

**HA8-6 — The support step for a hub that is far ahead can never be done.** When the wait cannot succeed, A31 says "call support", and RB-5's step is: work on "until OS time passes the last event; at the next closing after that, restart the service" (`:260`). While the restaurant opens every day, each day's sales move the last event forward again. Simulated:

| Hub ahead | Open | Restarts | OS time passes the last event while closed |
|---|---|---|---|
| 5 h | 12:00–01:00 | 1, then right | yes, so it restarted |
| 5 h | 08:00–04:00 | 0 | **never** (10 days) |
| 10 h, a session ended by the sweeper 4 h after closing | 12:00–01:00 | 0 | **never** |
| 11 h 30 | 12:00–01:00 | 0 | **never** |
| 24 h | 12:00–01:00 | 0 | **never** (60 days) |

Every invoice keeps a wrong `issued_at`, and with many hours also a wrong business date, with no documented way to end it. The cause is one start of the hub while Windows is wrong: A6c checks only a clock that is **behind** (`:130`).
**Fix:**
- RB-5 (run 7's wording): at closing stop the service, wait until the OS time passes the last event, start it. Say how long: ahead minus the closed hours. The red text shows this time.
- More than about a day ahead: an owner decision (a closed day, or a pair restore from before the jump). Say so instead of a step that cannot end.
- Prevent it: when the cloud can be reached, the launcher compares the OS clock with one `Date` header before the first spawn. More than 60 s apart → the same wait and red text as A6c.
- T17: these rows, with the support step.

## Minor

**HA8-7 — S8 and both abort rules remove the journal before they finish** (`:231`, `:235`, `:236`). Run:
- Cut in S8 after the removal: the service is stopped, the link is lost, and "run again (finishes)" (`:411`) starts a **whole new restore** (second folder, S4 asks for the count again). `--abort` finds nothing.
- Cut in `--abort` after the removal: the service stays stopped until the next reboot, and a second `--abort` finds nothing.

**Fix:** issue and print the link first, then remove the journal, then start. `restore` and `--abort` with no journal start the service if it is stopped, and say that nothing is unfinished.

**HA8-8 — `prior` misses the first data folder.** S4 reads "every other `data-*` folder" (`:227`). The folder of every new install is `data`, which that pattern does not match. Run: original 12 140 invoices, backup 100. First restore: `prior` 12 140. Second restore before Confirm: `prior` **100** → with "none found" the next number is 10 100, already used. It needs a backup more than 10 000 invoices old, two restores without a Confirm, and no paper, so Minor. Also: `--pre-migrate --force` sets the hold but collects no `prior` (`:233`), and an older set has no floor table yet.
**Fix:** "`data` and every `data-*`"; also the `prior` in the live set's `HubRestored`; collect it in both modes; no floor table = no floor, a folder that cannot be read = skipped and named.

**HA8-9 — "The live files are only read" is not true for the side files.** Reading a WAL database with the hub's own `openReadOnly` writes `hub.sqlite-shm` and, after a clean stop, creates an empty `-wal` (run; the data itself is unchanged). T14 (`:459`) asks for byte-identical files "before and after every case" and would fail. A builder who uses `openDb` instead changes `hub.sqlite` itself, because the last close copies the `-wal` into it. The same holds for `db-version` and step f.
**Fix:** copy the set into `staged_dir.tmp` and read it there, or name `openReadOnly` and let T14 compare `hub.sqlite` and a `-wal` that holds data.

**HA8-10 — After a normal go-back the owner app stops, and nothing resets it.** "Reset due" needs a `RestoreConfirmed` (`:243`). A go-back without newer person events has `hold: false`, so there is none. The DB is now behind: the cloud answers `reset_required` once a push has a lower `hub_seq` in the same generation, and this stays until a reset (`owner-view/ingest.ts:150–155`). It happens when the new build was up long enough to push.
**Fix:** reset due = the newest `HubRestored` or `RestoreConfirmed` without a later `OwnerSyncReset`; with a hold, only after Confirm. T15r.

**HA8-11 — The tablet app files are lost with each switch.** They are in `<data_dir>/apk/` (`app-update/routes.ts:21–27`), not in the DB. The new folder holds only the DB, while `app_releases` still lists them: tablets see an update and get a 404. `app-release add` of the same version refuses, "already exists" (`app-update/cli.ts:94`). This is new for a go-back on the same PC.
**Fix:** S6 copies `apk/` from the live folder when it can be read. After a pair restore on a new PC, name missing files in the host checks, and let `add` replace a missing file with the same SHA-256.

**HA8-12 — A repair never becomes `served`.** The launcher sets `served` "on the first `ready` of a version" (`:123`). For a repair of the same version `READY_ONCE` already exists. A power cut in step 4, then a week of work: the next installer run again offers "Go back" (the rest of HA7-10).
**Fix:** set `served` at any `ready` of `upgrade.json.to`. Only `READY_ONCE` is once.

**HA8-13 — Linux go-back: root's part is open again.** A24-L covers only `restore`. The I-4 script runs I-3 steps 1–5 (`:343`), so `launcher cli --build <old> db-version` and `verify-backup` run `hub.mjs` from a folder the service user can change, **as root**. `run/upgrade.json`, written by root with A9a, is owner-only, so the launcher, running as `poshub`, cannot read it at its next start. `activate` has the same question; L16 tests it, but no rule gives the answer.
**Fix:** on Linux every launcher mode except service control runs as `poshub` (as `launcher install --seed` already does). L16: also `upgrade.json`.

**HA8-14 — Continuing after S7 does not check the staged set.** `STAGED` is written (`:229`) and no rule reads it. Nothing asks for an fsync of the parent folder after the rename or for `flushVolume` before S7; `install` has both. Run with a staged DB of 0 bytes after S7: S8 removes the journal, then fails at the link. The config names an empty DB, the service is stopped, and `--abort` finds nothing.
**Fix:** before S7: fsync the DB, `fsyncDir` of both folders, `flushVolume`. On continue: `STAGED` there, `restored.json` readable, DB opens with the right branch and `MAX(seq)` ≥ `backup_max_seq`; else `switch_back` and stage again.

**HA8-15 — A31's "one night" is not stored, and its condition changes during the night.** The text compares `lastRecordedAt` − OS now with "the coming closed period" (`:260`). With 5 h ahead and 4 h closed this says "call support" in the day, and "tonight" some time after closing, when the difference has shrunk. The used night and "then the backup" after the restart are in no file; the new process does not know that a backup is owed, and A22a sees the last one as young, because its time is ahead. Also simulated: 5 h ahead and the business day left open at night → no restart in 10 days, because `quiet.ok` then needs the maintenance hour on the hub's own clock, which is 23:00 in real time.
**Fix:** decide once, at closing, with the full closed period; store `{ night, backup_due }` in `run/clock-restart`.

## Nit

**HA8-16** — The Defender exclusion names `data\` and `backups\` (`:322`). After a restore the live DB is in `data-<id>\`. Exclude `data*` folders, or let the restore add the new one.

**HA8-17** — Text: S3 runs "on **every** run" (`:226`), but a continue after S7 goes straight to S8 (correct, since S7 stored the checked key); say so in S3 and T14. S4 has no rule for a missing DB file: "nothing to compare", not `DAMAGED`. Step 0 says the installer continues a pair restore, but the journal holds only names and hashes: it must ask for the two files and the key. Step e's "in `backup_dir`, then `data_dir`" (`:335`) can be read as "first place that has one": choose the newest of both, since an older file with the same name can be in `backup_dir`.

**HA8-18** — `:636` still says "Ready for hostile run 7". §8 does not name `confirm_large` and `none_found_confirmed` for the Confirm screen.

---

## Run-7 fixes, checked one by one

| Run 7 | Result | Open part |
|---|---|---|
| HA7-1 | **Closed** (run) | Rule chosen once, config byte-identical, no false hold. Last two sub-steps: HA8-7 |
| HA7-2 | **Closed** (run) | Also with no DB and a damaged one |
| HA7-3 | Partly | Cases a–e closed (run). Build and failure of step h: HA8-2; the good build deleted: HA8-1 |
| HA7-4 | Partly | Backups every night: closed (run). The support step: HA8-6; stored night: HA8-15 |
| HA7-5 | **Closed** (run) | Polls are every 60 s, so "10 minutes" works. A wrong clock **at start**: HA8-6 |
| HA7-6 | **Closed** (run) | Damaged config: HA8-4 |
| HA7-7 | **Closed** (run) | — |
| HA7-8 | Partly | Restore closed (read); the go-back's commands: HA8-13 |
| HA7-9 | **Closed** (read) | `reason`, actor and device fit `owner-view/sync.ts:22–26`. Go-back without a hold: HA8-10 |
| HA7-10 | Partly | After the stop, `served`, third choice are there; repair: HA8-12; third choice deletes `from`: HA8-1 |
| HA7-11 | **Closed** (run) | — |
| HA7-12 | **Closed** (read) | — |
| HA7-13 | **Closed** | — |
| HA7-14 | **Closed** (read) | — |
| HA7-15 | **Closed** | — |

"Closed" means the rule in the text is right against the code. None of it is built yet.

## Walks

| Walk | First time | After a cut, or a second time |
|---|---|---|
| Restore pair: DB, killed hub, no DB, damaged DB | Works | Run again: right at 20 of 23 cuts; the last 3 start a new restore (HA8-7) |
| `--abort` with a journal, both rules | Works | Works; cut after the journal is gone → service stays stopped (HA8-7) |
| `--abort` after a finished restore | **Not possible** (HA8-5) | Same |
| Restore with a lost `config.json` | **Stuck** (HA8-4) | Same |
| Two restore windows | **Live folder deleted** (HA8-3) | — |
| Go-back a: good file after one boot event | Works | Works at every cut in g–j and inside h |
| Go-back b: newer data, "No" | Config and current build unchanged | "Yes" afterwards works |
| Go-back c, d: cut in the restore; `--abort` | Installer continues; `--abort` refused | Same |
| Go-back e: repair, `from` = `to` | Takes the older candidate | — |
| Go-back, new build cannot write the old schema | **Stuck** (HA8-2) | Same |
| Go-back, disk full | **Stuck** (HA8-2) | Same until space is free |
| 11 → 12 fails → 13 fails | **Down**, 11 deleted (HA8-1) | Same, also with 11 installed again |
| Clock behind, online / offline | One restart / waits for the cloud | Right |
| Clock ahead, less than the closed period | One restart, right | — |
| Clock ahead, more than the closed period | Backups fine; **never right** (HA8-6) | Same |

## Needs the pilot hardware

1. Pulling the plug in S6, between S6 and S7, in S7's rename and in S8 on NTFS, then running again and `--abort`. The logic belongs in the gate (T14). Whether `config.json`'s rename and the staged DB last does not (HA8-14).
2. Pulling the plug inside `--abort` and inside go-back steps g–j.
3. HA8-3 on Windows: what a delete does while the hub has the DB open, and while it is stopped.
4. `config.json`, the journal and `data-<id>\` written by an elevated Administrator: the service account can read and change them (ACL inheritance after temp + rename).
5. `NT SERVICE\PosHub`: service account, ACL by SID, WinSW (S2). Stop time on Restart and on a Windows Update restart, after one reboot (S2, L5a).
6. How long Windows Time takes to correct a wrong clock after the internet is back, and the drift over two weeks (L7).
7. Whether `Write-VolumeCache` and the 10 s antivirus retry are enough for `app\`.

## Needs a Linux VM with systemd

1. L16: the root parent stops and starts the unit; every file, the journal included, belongs to `poshub`; a cut after S6, a second run, `--abort`.
2. I-4's upgrade with a go-back: who owns `upgrade.json`, `current.json`, `COMMITTED` and `REJECTED`, and whether the unit starts (HA8-13). Checked here without systemd: when root reads a DB of another user, SQLite gives `-shm` and `-wal` to that user.
3. Backup files in a folder that only root can read (an admin's home): the worker runs as `poshub` and cannot open them. RB-7 should say where to put them.

## Summary of fixes by place

| Place | Findings |
|---|---|
| A6e, I-3 step 0, T9, T22, T25 | HA8-1 |
| I-3 steps e, h, 0; A24-S S6, A24c; T14, T25 | HA8-2 |
| A24-0, S6, S7, A6f (lock), T14 | HA8-3 |
| A24-0, S4, RB-7, T14 | HA8-4, HA8-8 |
| A24, A24b, §7.4, RB-7 | HA8-5 |
| A31, A6c, RB-5, T17 | HA8-6, HA8-15 |
| S8, A24b | HA8-7, HA8-14 |
| S4, T14 | HA8-9 |
| A24e2, T15r | HA8-10 |
| S6, host checks | HA8-11 |
| A6a step 5 | HA8-12 |
| A24-L, I-4, L16 | HA8-13 |
| I-2 step 4, S3, S4, I-3 steps 0 and e, §8, §12.5 | HA8-16, HA8-17, HA8-18 |
