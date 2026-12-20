# 10 Hub Appliance v0.17 — focused check of run 10's four Majors

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.17.md` (branch `spec/hub-appliance`, `12f44c6`). `:n` = a line of that spec.
- Scope: HA16-1 … HA16-4 (`10_Hub_Appliance_v0.16_hostile_run10.md`), the rules their fixes touch, and rule R (A24-0). Not a full review.
- Owner decisions are not findings: L-14, L-15, the PC switched off at night, O-2 now, U8–U11.
- Severity rule: a Major needs at most **one** failure beyond the scenario. Rarer combinations are Minor, with their likelihood.
- Method: as in run 10. What was run and what was only read is listed at the end.

**Verdict: 4 Major / 7 Minor / 1 Nit.** HA16-1 is closed. HA16-2, HA16-3 and HA16-4 are closed in their main case, but two fixes and rule R each brought a new problem. Every fix is a few lines; nothing needs a redesign.

| Question | Answer |
|---|---|
| 1. Can a number repeat after a restore of a backup of any age? | **Not from age alone** (run, up to 40 days). Only with a wrong clock as well, or when the same old pair is restored on a second new PC (HA17-6) |
| 2. Can backups stop without amber / red within 48 h? | **No** (simulated): amber at the first check after 26 h with the PC on, red after 48 h. But one failing destination starts a backup every 10 minutes (HA17-4) |
| 2b. Can the PC be switched off for the night without a backup? | **Yes, when nobody closes the day** (HA17-8), or when it is switched off before the backup ends. The second case is caught at the next start |
| 3. Can a damaged run file leave the hub down? | **Not in run 10's scenario** (closed). **Yes in an interrupted go-back** (HA17-5), which takes two failures |
| 4. Can `launcher upgrade` run every I-3 step on both OSes and in the gate? | **No.** On Windows the go-back's child commands cannot read the lock token (HA17-1), and Inno Setup cannot answer on stdin (HA17-2) |
| 5. Did rule R reopen anything? | **One thing:** a cut between the two writes of S7 on a new PC is a dead end again (HA17-3). No repeated number; the ordinary go-back has no hold in 34 of 34 runs |

---

## Major

### HA17-1 — On Windows the go-back's own commands cannot read the lock token
**Lines:** A6i `:154`, I-3 steps 0, h, i `:339`, `:352–353`.

A6i opens `run/operator.lock` on Windows with share mode none and keeps the `token` **inside that file**. Steps h and i start child processes with `--lock <token>`, and each child must compare it with the file. With share mode 0, Windows refuses every other open of the file, also for reading, until the handle is closed ([CreateFileW](https://learn.microsoft.com/en-us/windows/win32/api/fileapi/nf-fileapi-createfilew)). The child can neither take the lock nor read the token.

**Scenario:** a bad build on the pilot PC, the person answers "Go back". No further failure is needed. Step h answers `OPERATOR_BUSY`, and so does the abort of h. The hub stays on the build that does not start.

**The gate cannot see it.** `flock` on Linux is advisory. Run: lock held, the child reads the token without a problem. T25 would be green and L13 on the mini PC red.

Run 10's fix kept two files (lock on `operator.takeover`, text in `operator.lock`). v0.17 merged them.

**Fix:**
- The OS lock is on an empty file, `run/operator.lock`. Token, command and start time go to `run/operator.json` (A9a). A child compares the token with `operator.json` **and** finds the lock held.
- Name the mechanism. Node 22 has no file-lock function (run), and the launcher uses builtins only. On Linux, `flock -xn 3` on an inherited descriptor works: the second process was refused, and the lock was free after a `SIGKILL` (run). Try the Windows form in S2.
- T25: `FakeHost` gets a mode in which the lock file cannot be read by another process.

### HA17-2 — The question protocol cannot run through Inno Setup, and it has no place for half of the answers
**Lines:** I-3 `:338–339`, step f `:350`, S4 / S5 `:240–241`.

1. **No stdin.** `launcher upgrade` reads answers on stdin. Inno's script functions start a process and can capture its output; none is documented as sending input to a running one ([support functions](https://jrsoftware.org/ishelp/topic_scriptfunctions.htm)). Only hand-written calls to Windows DLLs could do it.
2. **Only choices.** A question is `{ id, text, choices, default }`. I-3 also needs two file paths, the key (secret) and the typed word `DAMAGED`.
3. **Questions of the child.** Step 0 continues an open pair restore. That restore asks for the event count, `DAMAGED` and `OLD HUB IS OFF` itself. Nothing says how these reach the page.

*Certain on Windows, found early in task 11, so it is loud.* It is a Major because without it the answer to HA16-4 is still "no" on the pilot's OS.

**Fix:** use files instead of stdin, the same on both OSes:
- The launcher writes `question.json` `{ n, id, type: 'choice' | 'text' | 'secret' | 'file', text, choices?, default? }` into a folder the installer creates for this run (Administrators only). It waits for `answer-<n>.json`. Inno can read and write files and can start the launcher without waiting.
- A secret answer is deleted as soon as it is read.
- `restore` gets the same question function. Console and protocol are two front ends of it.
- The last file is `result.json`. If the installer window goes away, the launcher takes the default, and where there is none it stops before the next change.
- T25 answers through these files.

### HA17-3 — Rule R on a new PC: a cut between the two writes of S7 leaves a hub in setup, and the same pair never finishes
**Lines:** A24-0 rule R (c) `:235`, S7 `:243`, T14 `:478` ("continue does S7 again").

S7 writes the journal (`switched`), then the config. For the continue, rule R (c) writes "the live config with only `data_dir` changed, no file needed". That was F3, the rule for the **go-back**. For a pair, v0.16 decrypted `config.enc` again (HA11-7). On a new PC the live config is the seed: no `provisioned`, no backup key.

**Evidence (run):** new PC, pair restore, `SIGKILL` after the journal write, same command again:

| Rule | Result |
|---|---|
| v0.17 as written | Config without `provisioned`; the hub starts in **setup**; the real `issue-admin-bootstrap` fails ("run setup instead"); the journal stays `finishing`. Three more runs of the same pair: the same each time. `--abort` is refused |
| with the fix | Done at the second run, held, first number 10 100 |

The other 14 rows of the new-PC table, and all rows on a PC with its own config, are good under both rules. An **older** pair gets out (run), at the cost of the days between the two pairs.

*Likelihood: very low* (under 1 ms between the writes on this machine). A config write that still fails after A9a's 10 s retry ends in the same state (read). One failure is enough, and the result is a closed restaurant on the day of a disaster.

**Fix:**
- R (c): for `pair`, S7's own config write from `config.enc` and the checked key. "Live config, only `data_dir` changed" is for `pre_migrate` only.
- R (b): for `pair`, a config that names `staged_dir` but has no `provisioned` block for the backup's branch is not good; write it again.

### HA17-4 — One failing destination starts a full backup every 10 minutes and wipes the local history
**Lines:** A22a `:227`, A20b `:224`, A19 `:219`.

A22a looks at the newest `BackupCompleted` **per destination**. When the USB stick is missing, full or worn out, its age only grows. Past 48 h every 10-minute check says "run at once, also while the restaurant works", and each run makes a new local pair too. v0.16 looked at one age; the fix for HA16-2 (which run 10 proposed) brought this.

**Evidence (60 days, PC on 15 min before opening, off 20 min after the close):**

| From day 10 | Backups per day | The 7 kept local pairs span |
|---|---|---|
| Nothing fails | 1 | 6 days |
| **USB stick missing** | **106** | **50 minutes** |
| USB stick missing, PC always on | 144 | 50 minutes |
| Local disk full | 106 (all fail) | unchanged |

One run with the repo's copy and encryption code plus the verify, on a 1.1 GB DB: 8 s, 5.6 s of CPU, 3.4 GB written. That is about 360 GB a day on the hub's SSD, also in the rush. After 70 minutes all older local pairs are gone, so a mistake or damage noticed the next day has no good local pair left.

*Likelihood: high over a year* (a stick pulled out or full for two days).

**Fix:**
- Catch-up tries again at most every 6 h per destination, and at once when a `POSBACKUP` volume appears.
- When only the USB copy is overdue, copy the newest good **local** pair. No new DB copy.
- A20b: keep the newest pair of each of the last 7 business days, not the newest 7 pairs.
- T13: scenario A also asserts the number of runs and the age of the oldest kept pair.

Simulated with the 6 h limit and one pair per day: 4 runs a day, the kept pairs span at least 5 days, amber and red unchanged.

---

## Minor

**HA17-5 — A damaged journal or `upgrade.json` in an interrupted go-back leaves the hub down** (A6j `:155`, A24-0 `:235`, I-3 step 0 `:339`). A6j does not say which `mode`, inputs and file name a journal "read as `finishing`" has, or whether it is written back. I took mode and folder from `restored.json` / `HubRestored`, left the inputs empty and wrote it back:

| Damaged file, go-back cut in step h | Result (run) |
|---|---|
| Journal, no earlier restore on this PC | Cut after the switch (2 of 6 cuts): h refuses `RESTORE_UNFINISHED` each time |
| Journal, an earlier pair restore on this PC | **All 6 cuts:** the live folder has a `HubRestored` with its own id, so the old, finished restore is "open" again with mode `pair`. `going_back` stays, the service stays stopped, and `pos-hub restore` refuses too |
| `upgrade.json`, journal open | The installer asks for the two files of a **pair**; the journal is `pre_migrate`. In `staging` the offered `--abort` gets out (read), after the switch only `--pre-migrate` by hand (read) |

The second row will be the pilot's normal state: §12.1 plans a restore rehearsal on that PC. *Likelihood: very low.* It needs a power cut within the seconds of step h **and** a damaged file, after a failed upgrade. That is two failures, so Minor. Also, the launcher has Node builtins only and cannot look for `HubRestored` by itself.
**Fix** (shorter than today's rule): an unreadable journal is **absent**, always. The hub's own checks (A24c, A3g) and A24a's live-set rules cover the rest. Run: go-back 12 of 12 finish on the old build, no hold; pair 16 of 16 finish held; no repeat. And step 0: a journal with mode `pre_migrate` without `going_back` is continued as a go-back with the journal's file.

**HA17-6 — Two ways to a repeated number, each with more than one failure** (A24e `:254`).
- **Wrong clock.** `days` comes from the hub's clock, which starts at the last event when the PC's clock is behind. Run: backup 6 days old, the new PC's clock in 2020, "none found" → age 0, jump 10 000, 24 of 24 sale numbers repeated. The "more than 3 days" question is not asked either. Needs a dead clock battery, no internet before Confirm, a backup over 5 days old and no papers. *Very low.* **Fix:** `days` uses the latest of hub clock, OS clock and the last cloud `Date`. Without `clock-ok`, the screen shows today's date and asks whether it is right; "none found" then needs the second confirmation.
- **The same old pair on a second new PC.** Run: restored on PC B, 2 000 sales, then the same pair on PC C half a day later, "none found" both times → both start at 10 050. Needs two dead PCs, and the pair made after Confirm (A24e2) missing or not chosen. *Very low.* **Fix:** RB-7: always take the newest pair on the stick; after a second restore never answer "none found".

**HA17-7 — The owner alert after 24 h is a false alarm about every second or third night** (A22b `:228`, row O-2 `:305`). The backup now follows the day close, so the distance is 24 h plus or minus the closing time. Simulated with closing at 24:00 ± 30 min and **no** failure: 24 alerts in 60 days, each just before the next backup. A closed day raises it too. *Certain.* An alert that is usually wrong is not read when it is right. **Fix:** 30 h in O-2 and F-2 (0 alerts in the same 60 days). Foundation D53 says 24 h, so the owner decides.

**HA17-8 — A day that nobody closes gets no backup for up to 54 h** (A22a `:227`, A15b rule 3 `:190`). No close, no backup, and the next morning `day_open` blocks `quiet.ok`, although the PC starts before opening. Simulated: 48 h when one close is forgotten, 54 h between backups when the day is never closed. Amber shows from the second morning. Data is lost only if the PC also dies. *Likelihood: medium.* **Fix:** at boot step 8 an overdue backup (over 20 h) runs at once, also with the day open. Simulated: at most 31 h.

**HA17-9 — The day-close message has no "failed" state** (A22a `:227`, row B-2 `:306`). "You may switch off" needs both destinations. With the stick missing it never came: 51 of 51 nights. Staff then wait, or learn to ignore it. `GET /admin/backup/status` is also missing in §4.2, and an `admin` route needs an admin session, which the person closing the day at the desk does not have. **Fix:** a third state, "Backup saved on this PC. USB failed: <reason>. You may switch off and tell the manager", and a fourth, "Backup failed: do not switch off, call <support>". Add the route to §4.2 with the desk session and `close-business-day`.

**HA17-10 — `launcher.prev` can be overwritten by the broken launcher, and nothing says where `upgrade` runs from** (A6d `:141`, I-3 steps 3, 5b `:342`, `:346`; read). Running the same installer again ("Finish the upgrade") repeats step 3: the new, broken launcher becomes `launcher.prev`. The go-back then restores the broken one. *Likelihood: low.* Also, step 3 replaces the launcher folder; if `launcher upgrade` runs from that folder, Windows does not allow it. **Fix:** replace `launcher.prev` only when the installed launcher differs from the package's. `launcher upgrade` always runs from the package folder.

**HA17-11 — Three gaps that stop T25 in the Linux gate** (read). *Certain, but loud.*
- `--test` always packs build 1 (A10 `:186`), but T9 and T25 need three builds side by side. Let `--test` take a build number.
- `Host` (A1 `:110`) has no service start / stop / state and no lock, although I-3 does both "through `Host`".
- A24-L `:250` does not say which user runs `upgrade` on Linux. It needs root for the service and `/usr/lib`, and the hub user for every file in `POS_HUB_HOME`.

---

## Nit

**HA17-12 — Text.**
- T14 (`:478`) still asks for the stale lock, its take-over and "a lock surviving a reboot is stale". A6i removed all three. It also names F1, F2 and F3.
- S8 (`:245`) says a booted hub gets "S8 only"; R (a) stops the service first. Say which.
- `backup_at` has no source: the pair's files do not carry it in A19, and a pre-migrate file has none. Suggested: the newest event's time in the restored DB. It is the earliest choice, so the jump is never too small.
- A22b does not say what `backup_age` shows when a destination has never had a `BackupCompleted`. Suggested: red.

---

## Run 10's Majors

| # | Result |
|---|---|
| HA16-1 | **Closed** (run). Table below |
| HA16-2 | **Closed** for its two scenarios: a backup at every day close, amber / red on time. New: HA17-4. Around it: HA17-7, HA17-8, HA17-9 |
| HA16-3 | **Closed** for its scenario (run): pair restore, journal at 0 bytes at 8 cut points, with and without an earlier restore: the hub starts in 16 of 16, the same restore finishes, held, no repeat. Gap: HA17-5 |
| HA16-4 | **Open on Windows:** HA17-1, HA17-2. The move into one launcher mode is right |

**Invoice numbers against the backup's age** (new PC, real sales through the writer, Confirm, then 24 sales and 5 credits):

| Backup age | Sales a day | Answer | Old PC sold to | Jump | First new | Repeated |
|---|---|---|---|---|---|---|
| 1 day | 2 000 | none found | 2 050 | 10 000 | 10 050 | 0 |
| 4 days | 2 000 | none found | 8 050 | 25 000 | 25 050 | 0 |
| 6 days | 2 000 | none found | 12 050 | 35 000 | 35 050 | 0 |
| 6 days | 2 000 | paper | 12 050 | 35 000 | 47 050 | 0 |
| 6 days | 5 000 | none found | 30 050 | 35 000 | 35 050 | 0 |
| 20 days | 2 000 | none found | 40 050 | 105 000 | 105 050 | 0 |
| 40 days | 2 000 | none found | 80 050 | 205 000 | 205 050 | 0 |
| *6 days, v0.16's rule* | 2 000 | none found | 12 050 | 10 000 | 10 050 | **24 of 24 sales** |

The Confirm came two hours after the last sale, so "6 days" counts as 7. The rule is safe up to 5 000 invoices a day per series.

## Rule R against the v0.12–v0.15 checks

| Walk (run) | Runs | Result |
|---|---|---|
| Pair restore: new PC, same PC with newer sales, damaged DB; no cut + 14 cuts; as written | 45 | 44 finish, held, no repeat. 1 dead end: HA17-3 |
| The same with HA17-3's fix | 45 | 45 finish, held, no repeat |
| Restage after the switch: staged DB emptied, another pair, both; 4 cuts each | 12 | All finish in a new folder, held, no repeat |
| Ordinary go-back: no cut + 16 cuts, with and without an earlier restore on the PC | 34 | 34 on the old build, **no hold**, next number right |
| Go-back, journal or `upgrade.json` damaged | 48 | HA17-5 |
| Pair restore, journal damaged, both readings of A6j | 32 | All start and finish, no repeat |

No run in this table issued a number twice. Read only: R's wait for a booting hub, a booted DB newer than the build, R (e), `--force` and held live sets in the go-back.

## What was run, what was read

- **Run:** own prototype, written from the v0.17 text, outside the repo, not committed. It uses the repo's real `openDb`, `runMigrations`, `boot()`, `makePreMigrateBackup`, `encryptFile` / `decryptFile`, `runIssueAdminBootstrap`, event writer and billing projection. Build 11 = 45 migrations; build 12 adds two, the second one broken. Each command is its own process, each cut a real `SIGKILL`. Every number sold went into a ledger outside the hub.
- **Simulated:** the backup schedule, minute by minute, 60 days, 11 cases, plus 5 with the fixes.
- **Measured** on this cloud machine, not the mini PC: the cost of one backup, the time between S7's two writes, the Linux lock.
- **Stubbed:** service manager and launcher (A6a's refusal rule and two starts), typed answers, the operator lock in the restore runs, "not ready in 180 s". First setup was replaced by a provisioned config and a `HubProvisioned` event. The jump, the floors and the hold are the prototype's, since 05 has not built row B-1.
- **Not done:** nothing ran on Windows, WinSW, Inno Setup or systemd. HA17-1 and HA17-2 rest on Microsoft's and Inno Setup's documentation. No real power loss. The repo's gate was not run: no code changed.

## Conclusion

The numbering fix is right, and the restore core held again. Before approval:

1. HA17-1: lock file and token file apart.
2. HA17-2: questions and answers through files, with types.
3. HA17-3: rule R writes a pair's own config.
4. HA17-4: retry limit, USB from the newest local pair, one kept pair per day.

HA17-5's "absent" rule is worth taking in the same version, because it removes text. HA17-7 needs the owner (30 h instead of 24 h). The next check can be limited to these four and T14's and T25's changed rows.

not ready — on Windows the go-back cannot pass its own lock or get its answers, a cut in S7 can strand a pair restore on a new PC, and one missing USB stick causes a backup every 10 minutes that wipes the local history.
