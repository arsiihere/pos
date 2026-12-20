# 10 Hub Appliance v0.11 — focused re-check of the Down / Locked / Numbers twice rows

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.11.md` (branch `spec/hub-appliance`, `79eac43`). `:n` without a file name = a line of that spec.
- Scope: the rows of `10_Hub_Appliance_v0.10_check.md` marked **Down**, **Locked** and **Numbers twice**, and the rules they touch: A24, A24-J, A24-0, S7, S7a, S8, early end, A24a (the go-back's restore), A24b, A24f, A6i, A31, I-3 steps 0 / 4 / h, T14, T15r, T25. Not a full review.
- Owner decision: going back after a restore is out of the pilot (L-14). Its absence is not a finding.
- Method: the v0.10 prototype was not in the repo, so the restore rules were written again from the v0.11 text (throwaway, not committed). They run on the repo's own `openDb`, `runMigrations` (the real 45 migrations, plus 2 test ones for build 12), `encryptFile` / `decryptFile`, `loadHubConfig`, `makePreMigrateBackup`. Each command is its own process; each cut is a real `SIGKILL`. Every number sold is recorded, so a repeat is detected. One case also ran on the real hub (`src/main.ts`).
- Stubbed: the service manager, the launcher (its spawn rules in the script), the installer (steps 0 and g–j), typed answers (always given), invoices, floors, `HubRestored`, `RestoreConfirmed` (raw rows; numbers by row B-1's rule), "not ready in 180 s" (a flag). The fix column of each finding was run too.
- Read only: A31 and step 4's limits. Not done: Windows, systemd, Inno Setup, a real power loss, the repo's gate (no code changed).

**Verdict: 3 Major / 3 Minor / 1 Nit.** Every row of the v0.10 check in scope is closed. The three Majors are other ways to the same two results: two are dead ends after the switch, one is a lost hold in `--pre-migrate`.

| Question | Answer |
|---|---|
| 1. Can a refusal or cut leave the hub with no way forward? | **Yes.** After the switch when the same backup cannot finish (HA11-1); a pair restore during an open go-back (HA11-3). A cut alone, with good files: no (252 + 15 + 25 runs) |
| 2. Can an invoice number be issued twice? | **Yes**, only through `--pre-migrate` (HA11-2). Pair restore and RB-7's support step: no repeat |
| 3. Can a failing step h get stuck? | **Yes, in one way** (HA11-3). On its own it does not: before the switch it returns to `installing`; after it, the next run finishes |

---

## Major

**HA11-1 — After the switch, only the same backup can go on; if it cannot finish, nothing can.** S7a tells the person to "run the restore again with a good backup pair" (`:235`). A24-0 accepts only the **same** inputs (name and SHA-256) and refuses any other pair (`:226`). `finishing` is tighter: "S8 only" (`:226`, `:236`), so a bad staged folder is not checked or staged again. `--abort` refuses (`:239`), and `install` / `activate` refuse in every phase (`:225`). Run:

| Case | Same pair | Another good pair | `--abort` | Installer / `install` / `activate` |
|---|---|---|---|---|
| `switched`, staged DB lost, the backup file now damaged | refused (other SHA-256) | `RESTORE_UNFINISHED` | `RESTORE_SWITCHED` | refused |
| `finishing`, staged DB damaged before the first boot | S8, never `ready`, each time | `RESTORE_UNFINISHED` | `RESTORE_SWITCHED` | step 0 fails; refused |
| `finishing`, this build cannot boot the restored DB (a real `MigrationChecksumError`); a fixed build is at hand | never `ready` | `RESTORE_UNFINISHED` | `RESTORE_SWITCHED` | step 0 fails; `install` refused: **the fix cannot be installed** |

The hub stays **down** in all three. In the first two, a second good pair is on the USB drive. In v0.10 `--abort` was a way out where the old set was usable; v0.11 removed it, so a forward way out is needed.

The second row is HA8-14's case (the DB did not reach the disk). S7a covers it only in `switched`, which lasts for one config write. `finishing` lasts until `ready`.

**Fix** (run: all three rows end with a hub that starts, held; no other row changed):
- A24-0: in `switched` and `finishing`, a `pair` command with **other** inputs is a new staging that goes forward: stop the service, new `id` and `staged_dir`, S2–S7, phase `switched`. The old folder stays (S6, A24-P). `hold` is always true. A24-J: `finishing` → `switched` is allowed for this and the next point only.
- A24-0: `finishing` with no `HubRestored` in `staged_dir` → S7a first; not good → stage again. With a `HubRestored` → S8 only, as now.
- A6f, A24-J, step 0: `launcher install` is allowed in `finishing` (the launcher already spawns there and the config is final). Step 0: the restore does not become `ready` → go on with the installation, then S8 again.
- T14: the three rows.

**HA11-2 — `--pre-migrate` can drop a hold, so numbers are given twice.** `hold` is true only "with `--force` or when invoice events are newer", "else false" (`:238`). Three facts are not looked at. Each ends with no hold, no question and no Confirm. Run:

| Case | Result |
|---|---|
| New PC, build 12. Pair restore of an older-version backup (to 100; the old hub sold to 130). Held, **not yet confirmed**. `activate 11`, `--pre-migrate` | The file was made before `HubRestored` was written. The only newer events are the hub's own → `hold: false`. Next sales **101–108 again** |
| Sales to 115 after the file. `--pre-migrate --force`, cut after S7, staged DB lost; run again **without** `--force` | `--force` is not part of "same inputs". The live set is now the failed folder, so nothing is newer → `hold: false`. **111–115 again** |
| Live DB damaged after sales to 115; `--pre-migrate` | A24a replaces S4, so no rule says what an unreadable live set means. Read as "nothing newer": **111–115 again** |
| The same through **step h** (`user_version` still readable, so step d passes) | Step f has the same gap. **111–113 again** (3 sold) |

Rows 1–3 are by hand; row 4 is the installer. In row 1, a staff or admin action after the restore would be a newer person event and lead to `--force`, which holds; the gap is open until then. Rows 3 and 4 depend on that reading: the text must decide it.

**Fix** (run: all rows hold, numbers after Confirm are new, and an ordinary go-back still has no hold):
- A24a: `hold` = true also when the live set is held (A24d) or cannot be read.
- An unreadable live set: the person types `DAMAGED`, as in S4. Step f asks the same question before anything changes.
- A restage in `switched`: `hold` and `prior` of the journal are kept (hold: either one true; `prior`: the higher value). The failed `staged_dir` is not "the live set" for the newer-data check.
- T14, T15r, T25: the four rows.

**HA11-3 — A pair restore during an open go-back locks both.** During `going_back` only a plain `--abort` is refused (`:240`); a plain `pos-hub restore <db> <config>` is not. When the installer stops between step g and the journal, or between the end of h and step j, there is no journal and the hub is down. A person with the USB drive then runs RB-7. Run (cut after g, and cut before i):
1. The pair restore runs to `finishing`. The launcher spawns nothing because of `going_back` (`:122`) → "not `ready`".
2. The installer: step 0 continues h (`:328`) → another mode → `RESTORE_UNFINISHED`, at every run.
3. `--abort` is refused, and would be in `finishing` anyway. The pair again → no. 1. **Hub down.**

**Fix** (run: refused, then the installer finishes the go-back, then the pair restore works): A24-0: while `upgrade.json` says `going_back`, every `restore` without the installer's lock token refuses before any write and names the installer. T25: both cuts.

---

## Minor

**HA11-4 — An empty restored DB is reported as a finished restore.** In `finishing` the launcher starts the hub by itself after a power cut, before any check. The **real hub**, with a provisioned config and a 0-byte `hub.sqlite`, migrates it and answers `/health` `ready`. In the prototype the same restore then says "finished" and removes the journal: an empty hub, held, with `prior` empty on a new PC. Running the restore again repairs it (run), so Minor.
**Fix** (run): A24c, before the migrations: `restored.json` present and `MAX(seq)` < its `backup_max_seq` → do not start. HA11-1's S7a in `finishing` then stages again.

**HA11-5 — `previous-config.json` is lost by a second cut** (`:233`, `:235`). "Stage again with a new `id`" does not say when the journal gets that `id`. Written at the start of the restage, a cut before S6's copy loses the file: the next run looks in the unfinished folder (run, 6 of 11 cuts). Written with S7's journal write, it is kept at all 11 cuts. T14 asks for it.
**Fix:** say that a restage writes the new `id` and `staged_dir` into the journal only in S7.

**HA11-6 — RB-7's support step does not work as written** (`:247`). It is the only way back until L-14.
- "Copy that folder's `config.json` fields": a data folder has no `config.json`. Its `previous-config.json` belongs to the folder before it.
- It does not mention the journal. In `switched` the launcher then spawns nothing, and the next restore command switches away again (run).
- Its `restored.json` lacks `backup_max_seq` and `backup_at`, which A24c writes into `HubRestored`.

**Fix:** keep the present config and change only `data_dir`; remove the journal as the last step; give the two fields (the folder's own `MAX(seq)` and its time).

## Nit

**HA11-7** — Text:
- "`switched` → S7 again" (`:226`) needs the backup's config fields, which are not in `staged_dir`: say that `config.enc` is decrypted again with the checked key.
- Step h: an early end already removes the journal, so the installer's abort finds none; A24-0 then starts the service (`:226`), A24b says `--from-installer` leaves it stopped (`:240`). Harmless, because the launcher spawns nothing in `going_back`.
- A31: `late` is taken from event times, which are ahead by the same error. It can only be too long, so it fails safe (`support`). Subtract the offset.

---

## Rows of the v0.10 check

| Row | v0.11 |
|---|---|
| Live DB damaged; not `ready` in time but working, 3 sales; `--abort` | **Closed** (run): `RESTORE_SWITCHED`, every file byte-identical, still up after a reboot, the same restore finishes |
| Same, cut after S7 | **Closed** (run): down until the same restore is run again, then up |
| Config missing / 0 bytes | **Closed** (run), both cuts |
| RB-6 by hand, working; `--abort` | **Closed** (run) |
| `--undo`, "use this folder" (Locked and Numbers twice rows) | Not reachable: the prototype, like the spec, has no such command. L-14 |
| Cut in the installer's abort | **Closed** (run): 8 places, new build healthy and throwing at import. It ends in `installing`, or the go-back finishes |
| Cut after S7, staged DB lost, then h; new build throws at import | **Closed** (run): DB empty, garbage or missing, with and without `--force`; the old build stages again |
| Spare PC, data to 100, backup to 130, no sale | **Closed** (run): held, next 10130 |
| The same, not `ready` in time, `--abort` | **Closed** (run): refused, then held, next 10130 |
| Older folder chosen (now RB-7's support step, no journal) | **Closed** (run): held, next 10130 |

## Other walks

| Walk | Result |
|---|---|
| Pair restore: 21 cuts × healthy / no DB / damaged DB / config missing × again / `--abort` + again / reboot + `--abort` + again | 252 runs: all finish, no repeat, the old DB file unchanged |
| `--abort` cut at 5 places × 3 kinds of live set | 15 runs: all work |
| Go-back: 25 cuts from g to j, reboot, installer again | All end on the old build, no repeat |
| Restage in `switched`, second cut at 11 places | All finish; see HA11-5 |
| The same backup restored twice, sales between; a newer, then an older backup | Held; numbers new |
| Step h after the switch, staged DB **and** its file lost | Down, as step h says ("call support"); with the file back, the installer finishes. Two failures at once: accepted |
| Two windows taking a stale lock (Linux `flock`; every third run 20 ms late) | 150 runs: exactly one holder |
| A31 `tonight` formula; 5-min limit without a child | Right (read only) |

**Limit that stays:** "none found" at Confirm is only as good as the sets that can be read. A damaged set's own sales need the paper number; the banner asks for it (A24d).

## Conclusion

Forward-only works for every cut with good files, and it closes the v0.10 rows. What is missing is a second way **forward** when the first backup cannot finish (HA11-1), a hold that `--pre-migrate` cannot lose (HA11-2), and one refusal during a go-back (HA11-3). All are changes in existing lines, and each fix was run. After the fix, re-run only the tables of HA11-1, HA11-2 and HA11-3.

not ready — after the switch a backup that cannot finish leaves the hub down with every command refused (HA11-1), `--pre-migrate` can drop the hold and repeat invoice numbers (HA11-2), and a pair restore during a go-back locks both (HA11-3).
