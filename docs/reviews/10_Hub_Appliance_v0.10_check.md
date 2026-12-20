# 10 Hub Appliance v0.10 — focused check of HA9-1 … HA9-4

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.10.md` (branch `spec/hub-appliance`, `b27b90f`). `:n` without a file name = a line of that spec.
- Scope: do the fixes for HA9-1 – HA9-4 (`10_Hub_Appliance_v0.9_hostile_run9.md`) close them without new Majors in the same rules: A6i, A24-J, A24-0, S4, S6, S7a, S8, A24b, A24-X, A24u, I-3 steps 0 and e–i, T14, T15r, T25. The Minor fixes HA9-5 – HA9-14 were only read, except where a run is named. Not a full review.
- Method: run 9's prototypes are not in the repo, so the restore rules were written again from the v0.10 text (throwaway, not committed). They run on the repo's own `openDb`, `runMigrations` (the real 45 migrations, plus 2 test ones for build 12), `encryptFile` / `decryptFile`, `loadHubConfig`, `makePreMigrateBackup`. Each command is its own process; each cut is a real `SIGKILL`. Every number sold is recorded, so a repeat is detected.
- Stubbed: the service manager, the launcher (its spawn rules in the script), typed answers, `HubRestored` / `RestoreConfirmed` / invoices (raw rows; numbers by row B-1's rule), "not ready in 180 s" (a flag). `integrity_check` stands for "can be read".
- Not done: Windows, systemd, the Inno Setup pages, the fiscal worker, the cloud side of the owner-sync reset. The repo's gate was not run (no code changed).

**Verdict: 3 Major / 6 Minor / 1 Nit.** The main walks of all four findings now work. Three new Majors are in the text that fixes them. Each has a small fix in the same lines.

| Run 9 | Result | Open part |
|---|---|---|
| HA9-1 | Partly. The lock itself is **closed** (run): h, i, j work with the installer's lock held; 5 cuts in h, then h again, all end on 11 | A cut, or a refusal, in the abort of a failing h: HA10-3 |
| HA9-2 | **Closed** (run): cut after boot step 4 and after `ready`, 25 sales, run again, both modes → the folder and its sales stay, no switch back | — |
| HA9-3 | Partly. `--undo` and a late `--abort` after sales → hold, floors, no number twice (run). `--undo` after a go-back or a damaged config → refused, hub stays up (run) | A refused `--abort` locks the hub: HA10-1. No sales since the restore: HA10-2 |
| HA9-4 | Partly. With a damaged live set the old folder is not offered without a hold; no `--abort` deleted a `target_dir` (run, 7 cuts) | `--abort` after S7: HA10-1. `prior` without the backup: HA10-2 |

---

## Major

**HA10-1 — A refused switch locks the hub out: `--abort`, restore and reboot all refuse.** A24b writes `phase: 'aborting'` **first** (`:238`); only then does `switch_back` run A24-X's checks, which may "refuse, nothing changed" (`:240`, `:242`). But the phase has changed. In `aborting` the launcher spawns nothing (`:121`), a restore command is refused with "run `--abort`" (`:225`), and `--abort` continues the stored rule and is refused again (`:238`). A24u has the same order: journal first, then the checks (`:243`). The text even tells the person to "run the restore again" (`:240`), which A24-0 refuses.

The target is often unusable for the very reason the restore was needed. Run:

| Case | After `--abort` / `--undo` |
|---|---|
| Live DB damaged; pair restore not `ready` in time but working, 3 sales; `--abort` | `RESTORE_TARGET_UNUSABLE`, each time. Restore refused. Reboot: **hub down**. It was selling before |
| Same, cut after S7; `--abort` | Same |
| Config missing, or 0 bytes; restore working; `--abort` | Same |
| Live DB damaged; restore **finished**; days later `--undo` | Same, with a `mode: 'undo'` journal; `--undo`, `--abort` and restore all refuse |
| RB-6 by hand (`activate` 11, `--pre-migrate`), working; `--abort` | Same: DB 47 > build 11 (45) |
| Damaged live set, "use this folder", cut after S7, at `finishing`, or after the start; `--abort` | Same |

The service is not stopped before the refusal, so the hub can seem fine until the next restart. The only way out is to delete the journal by hand, which no rule or runbook names. In v0.9 the abort did switch back, so this is new.

Two continues lead to the same place:
- **`use_folder` cannot be continued.** The journal's mode becomes `use_folder` (`:230`), while the person repeats a `pair` command; A24-0 wants the same mode (`:225`) → `RESTORE_UNFINISHED` at each of 4 cuts (run). If the mode were accepted, S7a still needs `STAGED` (`:234`), which `use_folder` never writes (`:230`) → `switch_back` → refused.
- **An `--undo` cut after the config write.** Its journal has no field for the folder that is being left (`:243`). "Only continue it" does not say that the switch is done. Read as "take `<data_dir>\previous-config.json`", the run ended locked, or with two restores went **one restore too far** (HA9-8 again). Read with "switched is decided from `target_dir`" (`:225`), it is right. The text must say which.

**Fix:**
- Do A24-X's checks (and "no `previous-config.json`") **before** any journal write, in `--abort` and `--undo`. Refused → the journal and phase stay as they were. After S7 the person then runs the restore again.
- A24-0: a `pair` command also continues a `use_folder` journal with the same inputs. S7a for `use_folder`: no `STAGED`; check that `target_dir` opens and has the branch.
- The undo journal gets `left_dir`. Every continue: the config already names the target → go straight to `done`, start, remove the journal.
- T14: for each row above, after the refusal the hub still starts and the restore can be run again; `use_folder` cut after S7, then run again.

**HA10-2 — The hold and `prior` look at the wrong events, so numbers are still given twice.** A24-X sets `hold` only for invoice events "**after its `HubRestored`** that the target lacks" (`:242`). Invoices that came **with** the backup, or before a later `HubRestored`, do not count. Run:

| Case | Result |
|---|---|
| Spare PC with old data of this branch (to 100). Backup of the other hub (to 130) restored. No sale. `--undo` | No question (0 events). Note: `hold: false`, `prior` 130, 30 invoices missing. Next sales **101–105 again** |
| Same, restore not `ready` in time, `--abort` | **101–105 again** |
| Live folder restored and not yet used; "use this folder" with an older one (to 100) | S4 says `hold: true` (`:230`); A24-X, which also covers "S7 of `use_folder`", says `hold: false`. If A24-X writes last: **101–103 again** |
| Folder in use with 101–120; pair restore, `--undo`, `--undo` | The second `--undo` counts from the note's own `HubRestored`: no question, `hold: false`, **101–105 again** |

The first two rows need only one command after a normal RB-7 restore. The hub knows the right number (it is in `prior`), but `prior` is used only at Confirm, and without a hold there is no Confirm.

The same gap is in S4: `prior` covers "every readable set" on this PC (`:230`), **not the backup**. When the backup was the chosen data, its numbers were in the DB; with `use_folder` they are not. Run: old `data` to 135; live set to 10169, then damaged; backup to 10164; the old folder chosen with a hold; Confirm "none found" → floor 10134 → next sales **10135–10137 again**. The person can avoid this by typing the paper number, but T15r promises unique numbers with "none found" (`:466`).

**Fix:**
- `hold` = true when the folder being left has **any** invoice event the target lacks. Drop "after its `HubRestored`". Run again with this rule: rows 1 and 3 hold, and the numbers after Confirm are new.
- The count that `--undo` and a late `--abort` ask = person and invoice events the **target lacks**, not "since the newest `HubRestored`" (`:238`, `:243`).
- One writer of `restored.json` for `use_folder`: S4's values, and `hold` is true if either rule says so.
- `prior` includes the backup's own maxima and floors. Run again: floor 20163, no repeat.
- T14, T15r: these rows, **without** sales after the restore. The present tests all have sales.

**HA10-3 — A failing step h can still end in a go-back that nobody can continue or abort.** Run, installer holding the lock:
1. **A cut in the installer's own abort.** Journal `aborting`, `upgrade.json` `going_back`. The next installer run, step 0: `aborting` → `pos-hub restore --abort --lock <token>` (`:331`), **without** `--from-installer`. A24b refuses a plain abort in `going_back` (`:241`). The other branch of step 0, "a go-back's restore → step 5", runs h again → refused, because the phase is `aborting` (`:225`). **Hub down**, at every new installer run.
2. **No build is named for the abort.** Step h says which build restores (the old one) but not which one aborts (`:344`). Cut after S7 with a staged DB that did not reach the disk (HA8-14's case), then h again:
   - S7a fails → `switch_back` in the **old** build → A24-X: DB 47 > 45 → refused (`:234`, `:242`).
   - Abort with the old build → refused for the same reason; the phase is now `aborting`, so the state is that of no. 1.
   - Abort with the new build → works, and h then succeeds. But the new build may be the one that "throws at import" (T25, `:473`), and then it cannot run the abort.

A go-back writes the config of the **new** build back on purpose, so "DB ≤ running build" is the wrong test there.

**Fix:**
- Step 0: `upgrade.json` is `going_back` → always add `--from-installer`; after the abort `phase: 'installing'`, as in h.
- h: the abort runs with `--build <old>`. A24-X's target checks are skipped for `--from-installer` and for S7a's switch back (every mode): neither starts a hub on the target, and with a damaged old set S7a's switch back would be refused too (run).
- T25: a cut inside the abort of h, then the installer again; h with an empty staged DB after S7, with a new build that throws at import.

---

## Minor

**HA10-4 — S4 can offer the live folder itself** (`:230`). "A folder of this branch that contains the backup's newest `event_id`" is true for the live set in any ordinary restore on the same PC (seen in most runs). v0.9 had "more events than the one the config names". If it is chosen, `config.data_dir` = `target_dir` before anything is switched. Run, with the live folder itself a restored one: cut before S6's files, `--abort` → `switch_back` with the **previous** restore's `previous-config.json` → the hub is one restore back, held, without a question.
**Fix:** never offer or accept the live folder; say "this PC already has newer data: stop here?" (early end).

**HA10-5 — A `done` journal that stays has no owner** (`:224`, `:240`). Cut between the start and the removal: the hub runs (HA9-6 is right), but restore, `install` and `activate` refuse, and step 0 does not list `done` (`:331`). `--abort` continues the stored `switch_back`: run, after Confirm and 3 sales → stopped, a new note, **held a second time**. Nothing is lost.
**Fix:** `done` → every command and step 0 only start the service if it is stopped and remove the journal.

**HA10-6 — HA9-7's take-over still has two winners.** "Only one taker wins the rename" (`:146`) is not true: the second window read the stale file, and its rename then moves the **new** lock of the first. Run: both hold the lock in 6 of 150 free runs, and in 20 of 20 with the second window 20 ms late between its check and its rename.
**Fix:** after the rename, read the moved file; if its token is not the stale one, put it back and refuse. Or hold an OS file lock on a second file during the take-over.

**HA10-7 — HA9-5's new formula is the wrong way round** (`:266`). "The closed period minus the **longest idle stretch** the hub had after closing": after quiet nights the longest idle stretch is the whole closed period, so the result is 0 and **every** case becomes `support`, also 5 h ahead with 11 h closed, which a restart fixes in one night. The next sentence then compares with "the closed period", without the subtraction. It fails safe, so Minor.
**Fix:** `tonight` when ahead + (time from closing to the latest hub event after closing in the last 7 nights) < closed period.

**HA10-8 — HA9-10's limit may never start** (`:235`, `:335`). 180 s count from the new child. If the launcher spawns none (`no_runnable_build`, `:130`, or antivirus holds the file), the installer and the CLI wait for ever under "waiting for the PC's clock", and the go-back is never offered.
**Fix:** a second limit: no new child 5 min after the service start → failed, as step 5.

**HA10-9 — `go_back: true` gets into the live config** (`:237`, `:240`). `switch_back` writes `previous-config.json` back as it is, with the mark. The schema ignores it, so the hub starts; but the next pair restore copies the live config byte for byte (`:232`). Run: `--pre-migrate` aborted after the switch, later a normal pair restore, `--undo` → refused, "this was a go-back".
**Fix:** put the mark in `restored.json` or a file of its own, not in the config.

## Nit

**HA10-10** — Text:
- A6f still refuses `install` and `activate` for any journal (`:136`, `:143`), A24-J allows them with the token (`:224`). Keep A6f's rule: step i runs after h has removed the journal.
- A24-0's **Continue** says "the config names `staged_dir`", its last sentence "decided from `target_dir`" (`:225`). Use `target_dir` in both.
- T14 is still headed "v0.8 design" (`:465`).

---

## Minor fixes of run 9, at a glance

| Fix | Result |
|---|---|
| HA9-5 | **Wrong formula**: HA10-7. `failed_nights` → `support` and the red text at once are right |
| HA9-6 | Right (run); leftover `done`: HA10-5 |
| HA9-7 | Boot id, process start, lock before questions: right. Take-over: HA10-6. On Windows the "last boot time" moves when the clock is corrected: compare with a tolerance (pilot hardware) |
| HA9-8 | Undo: see HA10-1. Installer with `aborting`: right except in a go-back, HA10-3 |
| HA9-9 | Right |
| HA9-10 | Right, but without an upper limit: HA10-8 |
| HA9-11 | Right |
| HA9-12 | Right, but its refusal is one of the dead ends of HA10-1 |
| HA9-13 | Right |
| HA9-14 | Right |

## Walks

| Walk | Result |
|---|---|
| Go-back with the lock held by the installer | Works; also after a cut at S1, S3, S6, S7, `finishing` |
| Step h fails before S7 | Works: back to `installing`, service started |
| Step h fails, cut in its abort; or the staged DB is lost after S7 | **Down** (HA10-3) |
| Cut after boot step 4 / after `ready`, 25 sales, run again (pair, `--pre-migrate`) | Works: nothing deleted, journal removed |
| The same, then `--abort` (both modes) | Works with a healthy old set: count asked, held, new numbers. Old set unusable: **locked** (HA10-1) |
| `--undo` after sales | Works: held, 20124 after 10124 |
| `--undo` / late `--abort` without sales, old set behind the backup | **Numbers twice** (HA10-2) |
| `--abort` cut at 5 places, `--abort` again | Works |
| `--undo` cut before the config write, again | Works |
| `--undo` cut after the config write, again | Depends on the reading (HA10-1) |
| `--undo` after a go-back; after a 0-byte config | Refused, hub stays up |
| "Use this folder", damaged live set, older folder | Offered only with a hold; Confirm "none found" → **numbers twice** (HA10-2) |
| The same, cut before S7, `--abort` | Works: the chosen folder stays; the hub is down on the damaged DB, as before; a new restore works |
| The same, cut after S7, `--abort` | **Locked** (HA10-1) |

## Conclusion

The base is still sound, and HA9-2 is closed. The three Majors are about order (check before the journal), one condition (`hold`) and two missing words in the installer's abort (`--from-installer`, `--build <old>`). No redesign is needed. After the fix, re-run only the rows marked **Down**, **Locked** and **Numbers twice**.

not ready — a refused `--abort` / `--undo` locks the hub out (HA10-1), undo without sales and "use this folder" can still repeat invoice numbers (HA10-2), and a failing go-back can end with no way on (HA10-3).
