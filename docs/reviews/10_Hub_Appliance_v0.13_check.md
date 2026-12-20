# 10 Hub Appliance v0.13 — focused re-check of the HA12-1 and HA12-2 tables

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.13.md` (branch `spec/hub-appliance`, `dd61e87`). `:n` without a file name = a line of that spec.
- Scope: the tables of HA12-1 and HA12-2 in `10_Hub_Appliance_v0.12_check.md`, the ordinary go-back, and the rules their fixes touch: A6f step 1, A24-J, A24-0 (F2, F3, after a failed F1 / F2), S4 `prior`, S7a, A24a, A24c, I-3 steps 0, 5, f, g, h, T14, T15r. Not a full review.
- Owner decision: going back after a restore is out of the pilot (L-14). Its absence is not a finding.
- Severity rule of this run: a Major needs at most **one** failure (one cut, one damaged file, one wrong answer) beyond the scenario. Rarer combinations are Minor, with their likelihood.
- Method: as in the v0.12 check. The rules were written again from the v0.13 text (throwaway, not committed) on the repo's own `openDb`, `runMigrations` (the real 45 migrations, plus 1 and 2 test ones for builds 12 and 13), `encryptFile` / `decryptFile`, `loadHubConfig`, `makePreMigrateBackup`. Each command is its own process; each cut is a real `SIGKILL`, followed by a PC start. Every number sold is recorded, so a repeat is detected. The repo's real `boot()` was also run on a missing, a 0-byte and a garbage DB.
- Stubbed: the service manager (three spawns stand for the 2 s restart loop), the installer pages, typed answers (given), one invoice series stored as events, "not ready in 180 s" (a flag), the operator lock (only the token).
- Read only: F2's wait for a booting hub (HA12-6), A24f, Linux (A24-L). Not done: the real hub end to end, Windows, systemd, Inno Setup, a real power loss, the repo's gate (no code changed).

**Verdict: 1 Major / 4 Minor / 1 Nit.** HA12-1 is closed. HA12-2 is closed for a damaged DB, but not for a **missing or 0-byte** one. The ordinary go-back gets no hold, at any cut.

| Question | Answer |
|---|---|
| 1. Can a refusal or cut leave the hub with no way forward? | With at most one failure: **no**. Rarer: HA13-2, HA13-4 |
| 2. Can an invoice number be issued twice? | **Yes**: live `hub.sqlite` lost (missing or 0 bytes), then a go-back (HA13-1) |
| 3. Can a failing step h get stuck? | With at most one failure: **no**. With a cut **and** a further loss: yes (HA13-4) |

---

## Major

**HA13-1 — A lost live DB is seen as lost only until the hub starts once; the go-back then gives no hold.** A24a now says "no DB file, or an empty one = cannot be read" (`:240`). But the hub itself does not refuse a lost DB: `openDb` creates a new one (`apps/hub/src/db/connection.ts:5`, `lib/boot.ts:129`). Run on the repo's real `boot()` with a provisioned config: missing → step 8 (ready), `user_version` 45, one event; 0 bytes → the same; garbage → refused. The launcher starts the hub after 2 s and at every PC start, so the "missing" state rarely lasts until somebody runs a command. After that the live DB is readable, its `MAX(seq)` is far below the file's, so "nothing is newer" → `hold: false`.

The installer has a second gap: step d (`:339`) reads a 0-byte DB as `user_version` 0. 0 is not above the old build's count, so steps e, f and h are skipped and the old build starts on an empty DB.

One failure in each row (the lost file). Sold before: up to 113 (rows 1–3) or 115 (row 4).

| Case | Result |
|---|---|
| Installer: 12 is ready late and sells 111–113 while the go-back page is open; live DB **0 bytes**; answer Yes | No file asked, no hold, "ready on 11". **1, 2, 3 again** |
| The same, DB missing **or** 0 bytes, the launcher starts the hub once before the answer | Step f sees nothing newer, h: `hold: false`. **111–113 again** |
| The same, DB **missing**, no hub start | Step d: "no number → call support", service stopped. At the next PC start the hub is ready on an empty DB: **1, 2, 3 again** |
| By hand, DB missing or 0 bytes after 115 (HA12-2 row 4), **one hub start** before the command | No `DAMAGED` question, `hold: false`. **111–113 again** |

Without a hub start, row 4 is closed as the spec says (held, next 10110). T15r tests only that order.

**Fix** (run: every row is held or refused, numbers after Confirm are new, and the ordinary go-back still has no hold in all 20 runs):
- A24a and step f: the live set must **contain the file's newest event** (its `event_id` at the file's `MAX(seq)`). If not, it has lost data = "cannot be read" → `DAMAGED`, held. In an ordinary go-back it always contains it: the file is a copy of that same DB. A second run of h also passes: the live set is then the restored copy.
- Step d: no DB file or a 0-byte one is not version 0 and not "no number": go on with e (a file is needed) and f (`DAMAGED`).
- Boot (next to A24c): provisioned config **and** `hub.sqlite` missing or 0 bytes → do not start, `error { msg: 'db_missing', fix: 'pos-hub restore …' }`, exit `1`. First setup is not affected: the setup phase creates the DB before the config is provisioned. With this rule a pair restore then works (run: held, next 10100). It also closes the case without any go-back (DB lost, PC restarted → 1, 2, 3 again), which is today's hub behaviour and outside this check's scope.
- T15r, T25: the four rows, each with and without one hub start before the command. The first two fixes alone close the table; the boot rule closes row 3's PC start.

---

## Minor

**HA13-2 — With an open restore, an older good build cannot replace a newer bad one.** Two forms, both run:
- New PC, build 12 installed first, pair restored, 12 migrates the DB and fails (in boot step 3 or later). Installer 11: 11 exits `4`, A6g picks 12 again (`:147`) and rewrites `current.json`. 12 was never `REJECTED`, because the first install writes no `upgrade.json` (step 0's rule, `:330`). The same pair, also under another file name, is then restored by 12 → down.
- Upgrade case (HA12-1 row 1) where 12 fails **after** boot step 4: 12 is rejected and 11 stays, but `HubRestored` exists, so F2 does "S8 only" (`:228`) and never checks `user_version` → the same pair fails each time.

Way out: a fixed newer build (run, both forms); in the second form also another pair (run). *Likelihood: low.* It needs a released build that passes the gate and fails on this restaurant's data, and, in the second form, a restore that 11 could not start either.
**Fix** (run): step 0, with a restore journal: a current build without `READY_ONCE` that is not the package gets `REJECTED`, with or without `upgrade.json`. F2: the DB's `user_version` above the running build's count → stage again (held), also with a `HubRestored`.

**HA13-3 — F3 read literally skips the config write.** F3 says "good → go on (S8, or `--no-start`'s end)" (`:228`). When the cut was between the `switched` journal write and the config write, the staged folder is good but the config still names the old one. Run with the literal text, file damaged: h reports success, the journal is removed, 11 starts on the 12 database → `no_build_for_db`, hub down. Installing 12 again does not help (no good file); a pair restore does (run). With the config checked first, as A24's principle (`:226`) and the `switched` rule want, the row is closed. *Likelihood: one cut in a window of one config write.* Minor because the principle already gives the right answer and there is a way out.
**Fix** (run): "good → the config names `staged_dir`? yes: go on; no: **S7's config write first** (the live config with only `data_dir` changed, no file needed)". T14: name this cut in the F3 row.

**HA13-4 — After the switch, a go-back with two losses has no exit.** `going_back` refuses every pair restore and `--abort`, and step 0 always continues from h before it installs anything (`:330`). Each case is a cut after S7's config write **plus**:

| Also lost | Result (run) |
|---|---|
| The whole staged folder, file good | `previous-config.json` is gone with it, so the live set is the missing folder → `DAMAGED` needed, but step h cannot ask. Refused each time |
| Staged DB **and** the pre-migrate file | S3 fails each time |
| The old build's program files | Step h cannot run, and the installer of that same build never reaches step 3 |

*Likelihood: very low.* S6 flushes the folder before S7, so one power cut should not cause both. Only support gets out, and A24f's last step (`:249`) removes the journal but not `upgrade.json`; while that says `going_back` the launcher still spawns nothing (read only).
**Fix** (not run): store the pre-switch `data_dir` in the journal. Step 0: repair the old build's folder when the package is that build. When h fails twice after the switch, the installer offers a pair restore (F1) with its own lock token, and then goes on with i and j. A24f: also remove `upgrade.json`.

**HA13-5 — An unreadable `restored.json` loses the hold.** `:240` holds for "a `restored.json` with `hold: true`"; an unreadable one is not covered, and A24c does not say what the hub does with it. Run: HA12-2 row 1 (live DB damaged, cut after h), then `restored.json` damaged, installer again → `hold: false`, **111–113 again**. The same by hand (`--force --no-start`, the file damaged, the command without `--force`). The installer does pass `--damaged-confirmed`, but `hold` does not look at it. *Likelihood: very low.* Counted from a working hub, the first row needs three failures within minutes: the DB, a cut between h and j, and a small file that was just flushed.
**Fix** (run): `hold` is also true when `damaged` is set, or when the live set has a `restored.json` that cannot be read. A24c: an unreadable `restored.json` → do not start.

## Nit

**HA13-6** — Text (read only): A24-0 (2) lists "same `mode`, inputs and `force`" (`:228`), A24a adds `damaged` (`:240`). By hand, a person who typed `DAMAGED` and was cut gives the same command again without the option; by `:240` that is "other inputs" → `RESTORE_UNFINISHED`. Say: `damaged` is stored and taken from the journal, never compared.

---

## The v0.12 tables

| Table, row | v0.13 |
|---|---|
| HA12-1 row 1: the fixed build also fails | **Closed** (run: 12 fails at import, in boot step 3, after step 4; with and without the files at hand): no go-back offered, `installing` kept, build 13 starts held, next 10110. Going to 11 instead: HA13-2 |
| HA12-1 row 2: selling hub, leftover `finishing` journal, no files, upgrade fails | **Closed** (run): step 0 closes the journal, then an ordinary go-back; sold to 10111, next 10112, no hold |
| HA12-1 row 3: ordinary go-back, cut after the switch, only its file damaged | **Closed** (run) at all 3 cuts, no hold, next 111; needs HA13-3's reading at the first |
| HA12-2 rows 1, 2: live DB damaged, 3 sales, cut after h / after i | **Closed** (run), also with 6 other cuts: held, next 10110. DB missing or 0 bytes: HA13-1 |
| HA12-2 row 3: `--force --no-start`, then without `--force` | **Closed** (run): held, next 10115 |
| HA12-2 row 4: live DB missing or 0 bytes | Closed only when no hub started in between; else **HA13-1** |
| HA12-2 row 5: ordinary by hand, sells 111–115, DB damaged, same command | **Closed** (run): held, next 10110 |

"Next 10110" after a damaged set is above every sale here. With "none found" at Confirm, a damaged set's own sales still need the paper number (unchanged).

## Other walks

| Walk | Result |
|---|---|
| **Ordinary go-back**: no cut, and 19 cuts (steps f, g, 12 inside h, after h, inside and after i, j, the first boot) | 20 runs: all end on 11, **no hold**, next 111 after 110 |
| Step h, staged DB garbage / missing / 0 bytes after the switch, file good; 3 cuts each | 9 runs: staged again, no hold, next 111 |
| Step h fails in `staging` (file damaged after g); also with a cut in the early end | Back to `installing`; build 13 then installs |
| HA12-3: 12 fails in step 3, 11 installed, the same pair | Staged again for 11, held, starts |
| HA12-4: `switched`, staged DB and pair A lost, a pair made by 12 | `RESTORE_BUILD_TOO_OLD` → 12 installed → works, held |
| HA12-5: failed F1 over a selling hub | Service started again, hub sells |
| All rows again with the fixes of HA13-1, HA13-2 and HA13-5 | No repeat. Still down: only the literal F3 (HA13-3), HA13-4, and the DB-missing start, which is now refused on purpose (a pair restore works) |

## Conclusion

The blunt rule "no go-back over an open restore" works, and a hold now counts before the first boot. One gap is left in HA12-2: "DB missing" is a state the hub itself removes by starting. The fix is one comparison in A24a / step f, one line in step d and one boot refusal; each was run. After the fix, re-run only HA13-1's four rows, HA12-2's table and the ordinary go-back. The Minors can go to the plan as tasks with their tests.

not ready — after the live database file is lost, one hub start (or the installer's step d with a 0-byte file) makes the go-back skip the hold, and invoice numbers are issued twice (HA13-1).
