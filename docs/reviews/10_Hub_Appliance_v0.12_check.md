# 10 Hub Appliance v0.12 — focused re-check of the HA11-1, HA11-2 and HA11-3 tables

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.12.md` (branch `spec/hub-appliance`, `42bb939`). `:n` without a file name = a line of that spec.
- Scope: the tables of HA11-1, HA11-2 and HA11-3 in `10_Hub_Appliance_v0.11_check.md`, and the rules their fixes touch: A6f step 1, A24-J, A24-0 (rule (0), F1, F2, Continue), S7a, S8, A24a, A24c, A24f, I-3 steps 0, f, h, T14, T15r, T25. Not a full review.
- Owner decision: going back after a restore is out of the pilot (L-14). Its absence is not a finding.
- Method: as in the v0.11 check. The v0.11 prototype was not in the repo, so the rules were written again from the v0.12 text (throwaway, not committed), on the repo's own `openDb`, `runMigrations` (the real 45 migrations, plus 2 and 3 test ones for builds 12 and 13), `encryptFile` / `decryptFile`, `loadHubConfig`, `makePreMigrateBackup`. Each command is its own process; each cut is a real `SIGKILL`. Every number sold is recorded, so a repeat is detected. Each fix below was run too.
- Stubbed: the service manager, the launcher (its spawn and build-choice rules in the script), the installer (steps 0, 2–5, without the page texts), typed answers (always given), one invoice series, `HubRestored` / `RestoreConfirmed` (raw rows, numbers by row B-1's rule), "not ready in 180 s" (a flag), the operator lock (only the token).
- Read only: A24f (the support step), the PID waits, Linux (A24-L). Not done: the real hub, Windows, systemd, Inno Setup, a real power loss, the repo's gate (no code changed).

**Verdict: 2 Major / 4 Minor / 1 Nit.** Every row of the three v0.11 tables is closed, and an ordinary go-back still gets no hold. Both Majors are new combinations: `install` in `finishing` opened a go-back that cannot finish, and a hold is lost when step h runs a second time.

| Question | Answer |
|---|---|
| 1. Can a refusal or cut leave the hub with no way forward? | **Yes**, when a go-back starts while a restore is open (HA12-1). The sweeps with good files: no |
| 2. Can an invoice number be issued twice? | **Yes**, through the installer: live DB damaged, cut after step h, installer again (HA12-2) |
| 3. Can a failing step h get stuck? | **Yes**: an open pair restore, or only the pre-migrate file damaged after the switch (HA12-1). In `staging` it does not: it returns to `installing` |

---

## Major

**HA12-1 — Once `going_back` is written, an open restore journal can block the go-back for good.** A6f now allows `install` in `finishing` (`:138`), but `activate` is still refused in every phase (`:145`, `:226`), and step h refuses a journal with other inputs (`:227`). I-3 step 5 checks neither before step g (`:341`). After g, A24-0 (0) refuses every other restore. Run:

| Case | Result |
|---|---|
| HA11-1 row 3, but the "fixed" build also fails (throws at import, or in boot step 3). Step 5a's default is Yes, as it never wrote `READY_ONCE` | No file is needed → h skipped → step i: `activate` refused. `going_back` stays |
| Working hub, confirmed and selling; its `finishing` journal was left by a cut in S8, and the person has no backup files at hand. Upgrade to 12 migrates and fails; go-back | Step h: the journal is a pair restore → `RESTORE_UNFINISHED`. `going_back` stays |
| Ordinary go-back, cut inside h after the switch (after `switched`, after the config write, or in `finishing`). The staged folder is good; only the pre-migrate file is now damaged | Other SHA-256 → `RESTORE_UNFINISHED`. S7a never looks at the good folder |

After each: the installer with a good build repeats the same refusal, pair A (and B, where tried) → `RESTORE_GO_BACK_OPEN`, `--abort` refused where tried, a reboot spawns nothing. **Hub down.** Rows 1 and 2 are new in v0.12: v0.11 refused the installation.

**Fix** (run: all rows end with a hub that sells):
- I-3 step 0: `finishing` with this restore's `HubRestored` in `staged_dir` → S8 only, without asking for files or key: start if stopped, `ready` → remove the journal. Row 2 is then an ordinary upgrade and go-back.
- I-3 step 5 (and step 0's "Go back to <from>"): while a restore journal exists, offer no go-back and never write `going_back`. Say: "a restore is open: install another build, or run the restore again". `upgrade.json` stays `installing`.
- A24-0 Continue, for the installer's step h (lock token, `pre_migrate`, same file **name** and `force`) in `switched` / `finishing`: S7a on `staged_dir` first. Good → go on; the file is needed only to stage again.
- T14, T25: the three rows.

**HA12-2 — The hold is lost when `--pre-migrate` runs again before the first boot.** With `--no-start` the journal is removed at once (`:237`), so the hold exists only in the new folder's `restored.json`. A second run is "always a new restore" (`:227`). Its live set is now the new folder; A24a looks for a `HubRestored` (`:239`, `:245`), which no hub has written yet, and nothing is newer than the file → `hold: false`. Run:

| Case | Result |
|---|---|
| HA11-2 row 4 (live DB damaged, 3 sales), **cut after h**, installer again. Step 0 continues from h | First h: held. Second h: not held, no question. **111–113 again** |
| The same, **cut after i** (T25's "cut before i" is the row above) | **111–113 again** |
| By hand: `--force --no-start`, then the same command without `--force` | **101–108 again** |
| By hand: live `hub.sqlite` missing or 0 bytes after sales to 115 | S4 says "nothing to compare"; nothing is newer → not held. **101–108 again** |
| By hand, ordinary go-back (no hold), not `ready` in time, then works and sells 111–115; DB damaged; the same command again | F2 reads no `HubRestored` and stages again; the "live set" is the pre-journal folder → not held. **111–115 again** |

The first two rows are the installer alone, with one damaged DB and one cut. When step f answered "newer data", `force` is in `upgrade.json` and the second h holds. `DAMAGED` is not stored.

**Fix** (run: all rows hold, numbers after Confirm are new, and the ordinary go-back, also with a cut after h, still has no hold):
- A24a: "the live set is held" = A24d, **or** it has a `restored.json` with `hold: true`. That file's `prior` is collected too, here and in S4.
- A24a: no DB file, or an empty one, = "cannot be read" → `DAMAGED`, held.
- A24a: a restage from `finishing` whose `staged_dir` has no `restored.json` is always held: a hub has booted there (A24c deletes the file).
- T15r, T25: the five rows, each cut between h and j, and an ordinary go-back with the same cuts → no hold.

---

## Minor

**HA12-3 — S7a accepts a restored DB that the current build cannot open.** In `finishing`, build 13 is installed, migrates the restored DB and fails. The person answers No and installs the fixed 12.1. That build exits `4` (`no_build_for_db`), and the same pair → S7a good → never `ready`, each time. The reason given in `:236` ("the staged DB came from this build's own S3") is no longer true since `install` is allowed here. Ways out exist: another pair, a newer build, or a copy of the file under another name (F1).
**Fix** (run): S7a also needs `user_version` ≤ the current build's `migrations_count`; else stage again.

**HA12-4 — In `switched`, a pair from a newer build cannot be used.** Staged DB lost, file A damaged, pair B made by build 12 on a PC with build 11: F1 → `RESTORE_BUILD_TOO_OLD`; the build-12 installer → `install` refused in `switched`. Down until a pair from build 11 is found. Minor: it needs two failures in a window of one config write.
**Fix** (run, together with HA12-1's): A6f allows `install` in `switched` too. The launcher still spawns nothing there; the installer says "now run the restore again".

**HA12-5 — A failing F1 stops a working hub.** Journal left in `finishing`, hub confirmed and selling. A restore with another pair whose config file is damaged: F1 stops the service, S3 fails, and S7a's rule leaves it stopped (`:236`). It works again after a reboot or the first pair.
**Fix** (run): after a failed F1 / F2, start the service again when the folder in the config has this restore's `HubRestored`.

**HA12-6 — F2 looks before it stops the hub.** A hub that finishes its boot between F2's read and the stop has deleted `restored.json`, so S7a fails and a good folder is staged again (run; held, so no repeat). Also (read only): a person who runs the command again during a long migration stops the booting hub each time.
**Fix** (the first part run): read `HubRestored` again after the stop. While A15e says "booting", wait as S8 does instead of stopping.

## Nit

**HA12-7** — Text (read only, except the second):
- "`DAMAGED`, passed to h" (`:340`): step h's command has no such option, and step g does not store the answer for a continue.
- `restored_db_short` after `--no-start` has no journal, so F2 does not apply (`:244`). Running `--pre-migrate` by hand works (run). The message should name the command.
- `data-<id>.tmp` matches S4's `data-*` (`:232`). One left by a cut restage would be read as a data set and may ask for `DAMAGED`. Exclude `*.tmp`.

---

## The v0.11 tables

| Table, row | v0.12 |
|---|---|
| HA11-1: `switched`, staged DB lost, file damaged | **Closed** (run): the other pair → held, starts, next 10108 (sold to 108) |
| HA11-1: `finishing`, staged DB damaged before the first boot | **Closed** (run): same pair by F2; with its file damaged too, the other pair by F1 |
| HA11-1: `finishing`, real `MigrationChecksumError`, fixed build | **Closed** (run) when the fixed build works. When it does not: HA12-1 |
| HA11-2: `--pre-migrate` over an unconfirmed held restore | **Closed** (run): held, next 10130 |
| HA11-2: `--force`, cut after S7, staged DB lost | **Closed** (run): without `--force` refused; with it held, next 10115 |
| HA11-2: live DB damaged, by hand | **Closed** (run): `DAMAGED`, held, next 10100. Missing or empty file: HA12-2 |
| HA11-2: the same through step h | **Closed** (run) without a cut: held, next 10110. With a cut after h: HA12-2 |
| HA11-3: pair restore during `going_back`, cut after g and before step j (after i) | **Closed** (run): refused, every other file byte-identical; the installer finishes, then the pair restore works |

"Next 10100" in the damaged rows is above every sale here. With "none found" at Confirm, a damaged set's own sales still need the paper number (the v0.11 check's limit; unchanged).

## Other walks

| Walk | Result |
|---|---|
| Pair restore, first run: 12 cuts, reboot, same again | All finish, held, no repeat |
| Restage in `switched`, restage by F2, F1 in `switched`, F1 in `finishing`, F1 then the first pair instead: 11 cuts each | 55 runs: all finish, held, no repeat; `previous-config.json` is the pre-restore config every time (HA11-5) |
| Ordinary go-back: 5 cuts from g to j, 12 cuts inside h | 17 runs: all end on the old build, **no hold**, next number 111 after 110 |
| The same, staged DB empty / garbage / missing after the switch | 6 runs: staged again, no hold, no repeat |
| Step h fails in `staging` (file damaged after g); 4 cuts inside the installer's abort | 5 runs: all end in `installing`; the next build installs |
| Hand-run go-back in `switched`, its file damaged, then a pair by F1 | Held, starts, numbers new |
| All of the above again with every fix together | No repeat, no dead end, ordinary go-back still without a hold |

## Conclusion

F1, F2, the stored `force` and the go-back refusal do what they were added for. Two gaps remain at their edges: a go-back must not start over an open restore (HA12-1), and a hold must count before a hub has booted on it (HA12-2). Both are changes in existing lines, and each fix was run. After the fix, re-run only the tables of HA12-1 and HA12-2, and the ordinary go-back.

not ready — a go-back started while a restore is open leaves the hub down with every command refused (HA12-1), and a second run of step h drops the hold and repeats invoice numbers (HA12-2).
