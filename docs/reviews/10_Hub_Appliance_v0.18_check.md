# 10 Hub Appliance v0.18 — focused check of HA17-1 … HA17-5

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.18.md` (branch `spec/hub-appliance`, `d528475`). `:n` = a line of that spec.
- Scope: the fixes of HA17-1 … HA17-4, the rows of HA17-5, and the ordinary go-back (`10_Hub_Appliance_v0.17_check.md`). Not a full review.
- Owner decisions are not findings: L-14, L-15, the PC switched off at night, the owner alert at 30 h, U8–U11.
- Severity rule: a Major needs at most **one** failure beyond the scenario. Rarer combinations are Minor, with their likelihood.
- Method: as in the v0.17 check. What was run and what was only read is listed at the end.

**Verdict: 0 Major / 6 Minor / 1 Nit.** All four Majors are closed. The six Minors are text gaps of one or two sentences each; none needs another check before approval.

| # | Question | Answer |
|---|---|---|
| HA17-1 | Can the go-back's own commands pass the lock on Windows? | **Yes** (run with a `FakeHost` whose lock file no other process can read). The v0.17 rule in the same mode fails with `OPERATOR_BUSY` |
| HA17-2 | Can every question be answered through files, also the child restore's? | **Yes** (run), with one gap: who counts `n` (HA18-1) |
| HA17-3 | Does a cut between S7's two writes on a new PC still strand the pair? | **No** (run). The v0.17 rule in the same prototype still does |
| HA17-4 | Does a missing USB stick still cause endless backups and wipe the local history? | **No** (simulated): at most 2 DB copies and 5 USB tries a day; 7 local pairs, the oldest 6 days old |
| HA17-5 | Does a damaged run file still leave the hub down? | **No** for the journal (72 of 72 runs). A damaged `upgrade.json` recovers, with a detour (HA18-3) |
| — | Does the ordinary go-back still get no hold? | **Yes**: 36 of 36 runs, next number right |

No run issued an invoice number twice, except the v0.17 control, whose hub was in setup.

---

## Major

None.

---

## Minor

**HA18-1 — Nobody says who counts `n`, so a question can read an older answer** (I-3 `:339`; run). `upgrade` and its child `restore` write into the same folder. If each process counts from 1, the installer's own first question after the child finds `answer-1.json` already there, holding the path of the backup file.

| Open pair restore finished by the installer | Each process counts from 1 | `n` = highest in the folder + 1 |
|---|---|---|
| New PC, cut after S7's journal | restore finishes, then "Install anyway?" is answered by the old file → not installed | restore finishes, upgrade done |
| Same PC, cut after S3 | the same | restore finishes, upgrade done |
| Same PC, cut after S7's config | upgrade done (the child asked nothing) | upgrade done |

*Certain if built that way, but loud and on the safe side in these runs.* **Fix:** `n` = 1 + the highest `question-<n>` in the folder; the answer repeats `id`, and another `id` is ignored. Also say that only the process that holds the lock writes `result.json` (today a child could end the page early), and that "the installer is gone" in phase `staging` is an early end, so the old hub starts again.
T25: an open pair restore finished in step 0, **followed by** the upgrade's own questions.

**HA18-2 — On Linux the ask folder is closed to the process that must write into it** (I-3 `:339`, A24-L `:251`, A6i `:155`, A9a; run with a root holder and a child under another uid). The folder is "Administrators / root only", but A24-L has the question files written by a child that runs as the hub user: `EACCES`. The same happens to `operator.json` if root writes it: A9a makes it owner-only (`0600`), the child cannot read the token and answers `OPERATOR_BUSY`.
*Certain on Linux if read literally. Not the pilot; L16 finds it before the first Linux hub. The gate does not, because it runs under one user.* That is why it is Minor here, while HA17-1 was a Major on the pilot's OS. **Fix:** on Linux the ask folder and `operator.json` belong to the hub user (`0700` / `0600`; root reads them anyway); a try-lock opens the lock file read-only. Add both to L16.

**HA18-3 — With an unreadable `upgrade.json`, "old" is the broken new build** (I-3 step 0 `:340`, step c `:348`, A6j `:156`; run). Step c takes "the candidate with the highest `seq` that is not `to`". Without `upgrade.json` there is no `to`, and the highest `seq` is the build that just failed.

| `upgrade.json` damaged, go-back cut in step h | Result |
|---|---|
| As written, 12 runs | 12 of 12 first go "back" to the broken build and end with "not ready". The second installer run reaches the old build |
| `to` = the version in `current.json`, 6 runs | 6 of 6 reach the old build at the first run |

In 3 of these 18 runs (cut after `finishing` was written) the result is **held**. The launcher may spawn in `finishing`, so the broken build starts on the restored folder and writes `pre-migrate-45-47` again under the same name. The file's hash no longer matches the journal. The hold is safe, only unneeded.
*Likelihood: very low* (a power cut within the seconds of step h **and** a damaged file, after a failed upgrade). **Fix:** "without `upgrade.json`, `to` = `current.json`'s version": the journal is gone before step i changes it. For the hold: accept it, and say so in T14.

**HA18-4 — "Per business day" goes wrong when a day is never closed** (A20b `:225`; simulated). All backups of an open stretch carry one business day. "Today" is not defined either:

| Day not closed from day 10 | Local pairs kept |
|---|---|
| "Today" = the open business day | all of them: 55 at day 60, still growing (about 60 GB at 1.1 GB each) |
| "Today" = the calendar day | the newest one, then nothing back to before day 10 |
| With the fix | 7 pairs, the oldest 6 days old |

The stick follows the same rule. *Likelihood: low to medium* (several days in a row without a close); harm only when an older pair is needed, or after weeks when the disk fills. **Fix:** pairs of the business day that is still open count per **calendar** day; "today" = the calendar day. T13: one case with 10 open days.

**HA18-5 — If the launcher dies, its child restore goes on without the lock** (A6i `:155`; run). `SIGKILL` of `launcher upgrade` in step h: the child survives, the lock is free, and the next installer run starts a second restore beside it. Both orders I ran (child stopped just before S7) ended on the old build, no hold, the next number right. Earlier overlaps were only read: both write the same `staged_dir.tmp`, and one's early end removes the other's journal. A6i's re-read protects the live folder. Also, a child of a dead holder is accepted if it starts before the new holder has written its `operator.json`.
*Likelihood: very low* (launcher killed alone within seconds, and the installer run again at once). **Fix:** a child started with `--lock` stops before its next change when its parent is gone (IPC `disconnect`, as A5 does). A new holder removes the old `operator.json` before anything else.

**HA18-6 — The installer and the launcher cannot see each other's end** (I-3 `:339`, steps 2, 3 `:343`; read, with Inno Setup's documentation).
- **The window is closed or Setup ends.** Setup deletes everything in `{tmp}` when it exits ([constants](https://jrsoftware.org/ishelp/topic_consts.htm)). `launcher upgrade` "always runs from the package folder", and nothing says where that folder is. If it is in `{tmp}`, step 3 can lose its source. The spec does not say what follows a failed step 3: the service has been stopped since step 2.
- **The launcher dies.** The page waits for `result.json` for ever. `Exec` without waiting gives no documented exit code later ([Exec](https://jrsoftware.org/ishelp/topic_isxfunc_exec.htm)).

*Likelihood: low.* The first case leaves the restaurant without a hub until someone runs the installer again; the data is untouched. **Fix:** the installer unpacks to a fixed folder outside `{tmp}`; a failed step 3 starts the service again on `current.json`'s build and removes `upgrade.json`; the launcher writes its own `launcher-alive`, and after 60 s without it the page says "run the installer again".

---

## Nit

**HA18-7 — Text.**
- T13 asserts gaps of at most 31 h for a day that nobody closes. That depends on the opening hours: with 12:00–24:00 I get **35.3 h** (last backup 00:25, next boot 11:45 a day later). Suggested: "at most 24 h + the closed hours".
- A22a's 6 h limit: say that it is for the catch-up only, and that the run right after the day close always tries both destinations.
- The USB age counts from the copy, not from the data: when the stick returns, it showed an age of 0 h for data 17.8 h old. Suggested: `backup_age` and `meta.last_backup_at` use the pair's own time.
- A loose stick that comes and goes is tried each time: 42 tries a day in the simulation. No new DB copy, so the local history is safe. Suggested: at most once an hour.
- `alive` is compared with the wall clock. A clock correction of more than 60 s can look like a dead installer for a moment. Suggested: 60 s without a **change**, on the monotonic clock.

---

## Evidence

### HA17-1 — lock

| Run | Result |
|---|---|
| 300 rounds of two processes that try at the same moment | exactly one holder in 300, no overlap |
| Child with the token, lock file unreadable by others | accepted |
| Wrong token / second command / token of a killed holder | refused, refused, refused |
| `SIGKILL` of the holder, one of its children still running | lock free, for both ways to build it (`flock` on the process's own descriptor, and the re-exec form) |
| Whole go-back, Windows mode, v0.18 | gone back, no hold |
| Whole go-back, Windows mode, **v0.17's one file** | `OPERATOR_BUSY`, already at `launcher install` |
| Whole go-back, Linux mode, v0.17's one file | gone back: the gate could not see HA17-1, as the v0.17 check said |

### HA17-2 — questions through files

`choice`, `text`, `secret` and `file` all ran through the folder. The key was gone from the folder after each of the four runs that asked for it. With the installer dead before the first question, journal and config were byte-identical after the limit, and the next run finished. With the installer dead during the failed start of the new build, the default answer went back to the old build without a hold. (The 60 s limit was shortened to 1.5 s.)

### HA17-3 — rule R for a pair

| Walk | Runs | Result |
|---|---|---|
| Pair restore: new PC, same PC with newer sales, damaged DB; no cut + 16 cuts | 51 | 51 finish, held, no repeat |
| New PC, cut after S7's journal, second cut inside R | 4 | 4 finish |
| After the switch, an older pair is given | 8 | 8 finish in a new folder, held |
| New PC, cut after S7's journal, `config.enc` then damaged, another pair | 1 | finishes |
| **Control: v0.17's R (c)**, cut after S7's journal | 2 | the PC with its own config finishes; **the new PC hangs in setup**, journal `finishing` after 4 runs |

`pre_migrate` with "only `data_dir` changed" is right in all go-back runs below.

### HA17-4 — 60 days, opening 12:00, closing 24:00 ± 30 min, PC on 15 min before, off 20 min after

| From day 10 | DB copies a day, max | USB tries a day, max | Longest local gap | Oldest local pair | USB amber / red |
|---|---|---|---|---|---|
| Nothing fails | 2 | 2 | 24.9 h | 6 days | — |
| **USB missing** | **2** | 5 | 24.9 h | **6 days** | day 10 11:50 / day 10 23:40 |
| USB missing, PC always on | 3 | 6 | 20.5 h | 5.8 days | day 10 06:10 / day 11 04:10 |
| USB missing, back on day 40 | 2 | 5 | 24.9 h | 6 days | newest local pair copied when it returns |
| USB there, every write fails | 2 | 5 | 24.9 h | 6 days | as "missing" |
| Local disk full | 5 (all fail) | 0 | — | old pairs kept | both destinations amber and red on day 10 |
| One close forgotten | 2 | 2 | 35.3 h | 6 days | — |
| Day never closed | 1 | 1 | 35.3 h | HA18-4 | — |
| *Control: v0.17's rules, USB missing* | *81* | *81* | 24.9 h | ***under 1 hour*** | as above |

"2" on a normal day: a close before and one after midnight fall on the same date. The 30 h owner alert raised **0** false alarms when nothing failed.

### HA17-5 and the go-back

| Walk | Runs | Result |
|---|---|---|
| **Ordinary go-back**, no cut + 17 cuts, with and without an earlier restore on the PC | 36 | 36 on the old build, **no hold**, next number right |
| Go-back, journal 0 bytes or cut-off JSON, 6 cuts, with and without an earlier restore | 24 | 24 finish at the next installer run, no hold |
| Pair restore, journal 0 bytes, 8 cuts, new PC / same PC / same PC with an earlier restore, restore run again at once or after a PC start | 48 | 48 finish, held, no repeat |
| Go-back, `upgrade.json` 0 bytes, 6 cuts | 18 | 18 reach the old build; HA18-3 |
| Go-back, `operator.json`, `child.json` damaged | 2 | 2 finish, no hold |

When the PC is started first with a damaged pair journal, a hub runs in all 24 cases: before the switch the old data set (on a new PC: the setup page), after it the restored one, held.

---

## For spike S2 (Windows facts, not findings)

Nothing in the documentation shows that the two mechanisms cannot work.

- **Lock helper.** `FileShare.None` refuses every other open, also from other processes, until the file is closed ([FileShare](https://learn.microsoft.com/en-us/dotnet/api/system.io.fileshare)): what A6i needs. Measure: how long the helper needs to start; how long the lock stays after the command is killed; what the command does if only the helper dies. A child's try-lock can be a plain open and needs no helper of its own.
- **Inno Setup.** `alive` every 5 s needs a timer in Pascal Script. [`CreateCallback`](https://jrsoftware.org/ishelp/topic_isxfunc_createcallback.htm) allows callbacks from Windows functions, so `SetTimer` should do. Try it while a file dialog and a message box are open.
- Escape the backslashes of a file path in the answer's JSON, and try a path with non-Latin letters.

## What was run, what was read

- **Run:** own prototype, written from the v0.18 text, outside the repo, not committed. It uses the repo's real `openDb`, `runMigrations`, `boot()`, `makePreMigrateBackup`, `encryptFile` / `decryptFile`, `runIssueAdminBootstrap`, event writer and billing projection. Build 11 = 45 migrations; build 12 adds two, the second one broken; build 13 adds two good ones. Every command is its own process, each cut a real `SIGKILL` of the command, the service and the hub. Every number sold went into a ledger outside the hub.
- **Simulated:** the backup schedule, minute by minute, 60 days, 16 cases.
- **Stubbed:** service manager, Inno Setup (a script that writes answers and `alive`), the 180 s and 60 s limits (shortened), the cloud, the clock wait, `verify-backup` as a separate child, steps 1–2's health questions. The jump, the floors and the hold are the prototype's, since 05 has not built row B-1. The "unreadable lock file" of the Windows mode is a rule inside the prototype, not an OS lock.
- **Not done:** nothing ran on Windows, WinSW, Inno Setup, PowerShell or systemd. No real power loss. `boot.json` and `ready` were not present at the cut where I meant to damage them. HA17-6 … HA17-12 were read only where these four touch them. The repo's gate was not run: no code changed.

## Conclusion

HA17-1 … HA17-4 hold, and the two controls show that the prototype would have caught the old faults. HA18-1 … HA18-6 can go into the spec with the approval or into the plan's tasks; no further check is needed for them. S2 must still confirm the lock helper and the Inno Setup front end on the mini PC before task 6.

ready for owner approval
