# 10 Hub Appliance — hostile review of the BUILD, run 2

- Build: `build/10-hub-appliance` at `a06f618` (draft PR #731). Spec: `docs/specs/10_Hub_Appliance_Spec_v0.22.md`, §13 and §13.4 first. Fresh session; the reviewer built none of it.
- Read: CLAUDE.md, spec §13 (BR-1…BR-33), review 1, plan status, RB-5 / RB-7 where a finding touches them, and the code and tests changed since review 1 (`3ec651f..a06f618`, 69 files), plus the restore, backup, launcher and host paths they call.
- Run: 743 targeted tests in 67 files (`test/launcher`, `backup`, `lifecycle`, `host`, `restore`, `deploy`, `lib`, `src/lib`, `admin/admin-page`), all green. Four throw-away experiments (X1–X4, marked **[run]**, not committed). CI run logs of the head read with `gh`. No full gate, no `test:perf`, Postgres untouched.
- Paths are under `apps/hub/` unless they start with `docs/`, `.github/`, `tools/` or `apps/`.
- Evidence words: **[run]** = reproduced here. **[read]** = follows from the code, not executed. **[Windows?]** = depends on Windows behaviour that could not be checked here. **[CI]** = seen in a GitHub run log.

**Verdict: REQUEST CHANGES — 0 Blocker / 3 Major / 11 Minor.** All four review-1 blockers are fixed as written. Three fixes still have gaps, and the Windows proof review 1 asked for is still only half there.

## Review-1 findings: fixed or not

| R1 | State | Note |
|---|---|---|
| 1 | Crash fixed; side issue open | `reasonOf` cannot throw and a numeric or null code is recorded **[run, tests]**. Review 1 also proposed treating a flush failure after a verified copy as a warning. That was not adopted, and the flush is still untested as the service account: see #2. |
| 2 | Fixed only with a correct clock | Sequences (a) and (b) hold **[tests]**. With the second PC's clock behind, numbers go lower at once and repeat later: see #1. |
| 3 | Fixed for files | A typo in the path is refused before S1 **[tests]**. A wrong but well-formed key, and a backup newer than this build, are still found only after the service stops: see #4. |
| 4 | Fixed | The allowlist reads the live `advertised_host`; the same config object goes to `guards.ts` and `hub-address.ts` (`src/server.ts:214`, `245`). |
| 5 | Fixed | `backup_age_local` and `backup_age_usb` rows, plus the red banner. |
| 6 | Half fixed | The copy and hash run off the main thread (streams, `fs.promises`). The BR-1 repeat at every opening is still there: see #6. |
| 7 | Fixed | No `done` while the day is open; a killed run means no pair **[run X3]**. Side effect: see #6. |
| 8 | Fixed, one corner open | 60 s `Stop-Service`; the stop is waited for. Corner cases: see #7. |
| 9 | Fixed | CI `upgrade-acl` PASS: inheritance switched on, then the A8 step in upgrade mode **[CI]**. |
| 10 | Half fixed | Runs on `build/10-*` and on PRs, but there is no backup or restore as the service account, the release form is never built, and the head is red once: see #3. |
| 11 | Fixed, no limit | The service is started again, but the wait has no limit: see #8. |
| 12, 14–22, 25 | Fixed | Checked in code and tests; 18 shown by CI `operator-busy` PASS. |
| 13 | Fixed, but the way back is refused | See #5. |
| 23 | Size fixed | Low-disk warning left to the owner (§13.4). |
| 24, 26 | Left by decision | L16. |

## Findings

| # | Severity | Area | Finding | Evidence file:line | Spec § | Failure scenario | Proposed fix |
|---|---|---|---|---|---|---|---|
| 1 | MAJOR | 5 Restore | **An untrusted clock defeats BR-18's minute term, so numbers go lower and later repeat.** The Confirm time is the latest of the hub clock, the OS clock and `clock-ok`. Offline with a wrong OS clock, it falls back to the hub clock, which is barely past the backup's newest event, so the minute term is about 0. The screen's only check on an untrusted clock is "Is today {date}?"; nobody checks the time. **[run X1]** | `src/restore/confirm-rules.ts:53-62`, `82`, `96`; `src/restore/confirm.ts:107-110`; `src/admin/page.ts:581-595` (date only); `test/restore/t15r-pc.int.test.ts:110-127` (correct clock only) | BR-18, A24e, AD-10 ("date question"), "never repeat / never lower" | Backup B. PC1 restores and Confirms at B+2 h with "none found": jump 10 480, sells 10483–10542. PC1 dies before its first nightly pair. PC2 restores the same pair 3 h later, offline, with its clock 5 h behind (wrong time zone or BIOS). "Is today …?" Yes; "none found" twice. Jump 10 004, so PC2 sells **10007** at once, below numbers already printed. After 476 more sales (2–3 days) it sells **10483–10542 again**. BR-18's stated limit ("needs > 4 a minute") does not cover this. | When `clock_trusted` is false, refuse "none found" until there is a fresh `clock-ok` or a paper number. Or count the minute term from the latest known time: `max(at, newest event in any data folder, restores.json entries' at)`. Owner decision; add the T15r row (b) with the clock behind. |
| 2 | MAJOR | 4 Backup | **A failed flush after a verified copy and rename is recorded as a failed USB backup.** Both files are on the stick and checked, but `flushVolume` comes after the rename, and any error becomes `BackupFailed usb host_command_failed`. The test treats this as correct. If `Write-VolumeCache` is refused for `NT SERVICE\PosHub` (never tested; the spike ran it as Administrator), **every** USB backup reads as failed. **[read; Windows?]** | `src/backup/nightly.ts:292-299`, `185-189`; `src/host/win32-ps.ts:32`; `test/backup/errors-recorded.int.test.ts:93-110`; `docs/plans/10-spikes.md:37` | A19b, A21, A22a, A22b, BR-20 | USB `pairAt` stays null, so `backup_age_usb` is red forever. The owner gets the 30 h alert daily, and the day close always says "USB failed". After each 6 h wait the age counts as over 48 h, so the whole pair is copied again **at once**, during service too. A real stick failure looks the same as this daily noise. | When the copy is verified and renamed, write `BackupCompleted usb`; log a failed flush as a warning (or add a `flush_failed` detail on the row). Run `Write-VolumeCache` as the service account in the spike job (BR-33). |
| 3 | MAJOR | 7 Tests / CI | **The Windows proof is still half done.** (a) BR-33's backup run and restore refusal as the service account are not built (status "BR-33 rest"). (b) The installer is compiled only with `/DAllowTest=1` and installs only `--test` packages, so the **release** form (no `--allow-test`, BR-31's `#else` path) is never compiled or run. (c) On the head `a06f618`, the PR run of `windows-installer` **failed** (`FAIL upgrade`: ask-folder ACL and `result.json` not seen by the test); the push run of the same commit passed. **[CI]** run 50460307610 | `.github/workflows/windows-installer.yml:89`; `tools/ci/installer/windows-installer.ps1:303-313`; `docs/plans/10-status.md` ("For spec 10 v0.22", BR-33 rest) | BR-33, §10.1, §13.3, CLAUDE.md (a flake is re-run and reported) | The first USB backup, flush and restore as `NT SERVICE\PosHub`, and the first release-form install, all happen on the pilot PC. The ACL of the question folder (secrets pass through it) was not confirmed in one of the two runs. | Finish BR-33. Compile and install the release form once per run. Read the ask folder's ACL and `result.json` from the log, not by racing the installer. Re-run until two greens in a row. |
| 4 | MINOR | 5 Restore | **Key and version are checked after the service stops.** BR-25 asks for the key and versions to be checked before S1. A well-formed key of another branch, or a backup newer than this build, is found only in S3, after S2 has stopped the hub. The early end starts it again. **[run X4]**: the service started twice and the result is `restore_backup_unreadable`. | `src/restore/restore.ts:258`, `303`, `326`; BR-25 text | BR-25, A24 ("a refusal changes nothing") | A restore run on a working hub during service with the wrong key card: about 1 min with no orders, KDS or printing. | Before S1, decrypt `config.enc` (small) to prove the key, and read the backup's header `user_version` through the decrypt of the first page. |
| 5 | MINOR | 2/5 Config | **BR-28's way back is refused.** With `config.json` missing and a `data-<id>` folder present, the seed refuses and points to "RB-7 §8 (use-folder)". `use-folder` then refuses with `restore_config_unreadable`, because it needs a provisioned config. **[run X2]** | `src/launcher/config.ts:86-93`; `src/restore/support.ts:109-111`, `220-229`; `docs/runbooks/RB-7-hub-restore.md` §8 step 3 | BR-28, BR-7 | The hub stays down (no config), and the developer's named tool says no. The only route found is a pair restore (type DAMAGED) followed by `use-folder` onto `data-<id>`, which is written nowhere. | Let `use-folder` run without a config: take the branch from the pair and seed the rest as the pair restore does. Or write the two-step route into RB-7 §8 and the error text. |
| 6 | MINOR | 4 Backup | **R1-6's second half is still there.** "The last closing" is the later of `closes:00` and the day close. A day closed before the rounded hour (02:16, closes 03) makes the state flip from `done` to **`due`** ("Backup not made since closing") at 03:00, and every boot runs a full local pair and USB copy again. **[run X3]**: 02:20 `done`, 03:05 `due`, boot 11:00 → `{local:true, usb:true}`. | `src/backup/service.ts:57-60`, `103`, `125`; `src/backup/schedule.ts:78` | BR-1, BR-23 | Staff still at the PC at 03:05 see a warning instead of "you may switch off" and may call. A one-year DB is backed up again every opening (local pair, verify, about 20 s of USB copy) close to 12:00. | Count a pair made after the newest `BusinessDayClosed` as that closing's pair (`closedAt` wins when it is newer than the previous `closes:00`). |
| 7 | MINOR | 5 Restore | **The early end can still leave the hub stopped.** (a) `startIfStopped` waits only 60 s for `stopping`; after S2's 60 s plus this 60 s the service is never started. (b) `earlyEnd` → `deleteMade` → `rmSync` is not guarded. An `EBUSY` / `EPERM` (Defender holding the staged DB) escapes to `runRestore`'s catch-all: exit 1, journal still `staging`, service stopped. **[read; Windows?]** | `src/restore/restore.ts:755-765`, `794-805`, `867-875`, `134-141` | A24, BR-25 | A refusal during service leaves the launcher refusing every start until someone re-runs the restore or `--abort`. | Make `earlyEnd` unable to throw (log delete errors; the next run deletes). Wait for `stopping` as long as S2 allowed, then start. |
| 8 | MINOR | 2 Upgrade | **`notStopped()` waits with no limit**, and a throwing `service.state()` escapes it. The status file proposes a limit itself. | `src/launcher/upgrade.ts:764-775`, `290`, `504`; `docs/plans/10-status.md` ("BR-26: … no limit") | BR-26, I-3 step 2 | A service stuck in `StopPending` hangs Setup for ever. | Limit it to 5 min, then "call support"; catch `state()` errors. |
| 9 | MINOR | 5 Restore | **Two new reasons are not in the spec.** `restore_file_missing` and `restore_file_unreadable` are in code and RB-7, but not in AD-8's exit-2 list or §9. | `src/restore/restore.ts:944-962`; spec §13.1 AD-8 | AD-8, §9, CLAUDE.md ("code and spec disagree → stop") | The installer and upgrade side do not know them; the spec is no longer the single list. | Add them to AD-8 in v0.23. |
| 10 | MINOR | 6 Admin screen | **A damaged `restores.json` shows the wrong warning.** The Confirm then needs `confirm_large`, and the screen says "This number is much higher than the hub's numbers. Check it on the receipt.", even when both boxes are empty ("none found"). | `src/restore/confirm-rules.ts:95`; `src/admin/page.ts:617-619`; `src/lib/strings.ts:306` | BR-18 | The manager is told to check a number that was never typed and may stop. | A `needed: 'record_damaged'` detail (or a reason field) with its own text. |
| 11 | MINOR | 8 Security / YAGNI | **`--key-file <file>` ("tests only") ships in the release restore and support commands.** It is the same kind of problem as R1-25, which was fixed for the installer only. | `src/restore/command.ts:23`, `82`, `231-232`; `src/restore/support.ts:17`, `43` | H-2, A6h, §7.2 ("secrets prompted") | Someone saves the backup key to a text file "to make it easier", and it stays on the PC. | Accept it only under a test env flag, or only from a test build. |
| 12 | MINOR | 4 Backup | **A new hub shows "Backup failed: do not switch off, call support" all day.** Before the first pair ever, `status()` returns `failed` / `never`, and that check runs before the day-open check. | `src/backup/service.ts:120-124` | B-2, BR-23 | Install day: a red banner and "call support" until the first closing. | Return `due` while no pair has ever been made and no failure is recorded. |
| 13 | MINOR | 7 Tests | **Tests assert too little.** BR-18 (b) is tested with a correct clock only, and caps sales at 300. BR-20's test asserts the flush case of #2 as correct. BR-21's stall test (`test:perf`) covers `copyVerified` only, not `makeLocalPair`. No test covers #4, #6, #7 or #12. | `test/restore/t15r-pc.int.test.ts:110-127`; `test/backup/errors-recorded.int.test.ts:93-110`; `test/backup/usb-copy.perf.test.ts:24-37` | §10.1 | The gaps above pass the gate. | Add rows with the fixes. |
| 14 | MINOR | 1 Launcher / logs | **Every PID check after the process is gone writes a PowerShell error block to the log.** `defaultExePath` runs `Get-Process -ErrorAction Stop` and lets stderr through. **[CI]** (8 blocks in one upgrade log). | `src/launcher/run.ts:71-83` | §7.3 | Support reads screens of red text in `upgrade-*.log` and looks for the error there. | `stdio: ['ignore', 'pipe', 'ignore']`, or `-ErrorAction SilentlyContinue`. |

## What was attacked and held

- **Invoice numbers:** the review-1 sequences (a) and (b), on the same PC and on another PC 60 / 1 440 / 2 600 min later; a Confirm whose commit fails (the record entry only raises a later floor); a damaged record (its floors still count). The only lower or repeated numbers found are #1.
- **BR-19:** the live allowlist; the old address passes until the next start; `localhost` always passes; the setup phase keeps its own matcher (`src/lib/boot.ts:221`).
- **BR-23:** a run killed mid-way, a day still open, a `local_only` night. `done` appeared only with a pair after the last closing **[run X3]**.
- **BR-30:** an exit 0 with no stop request → 1. Setup's exit 3 and the A31 exit 3 are untouched.
- **BR-25 S2:** both the service state and no hub PID are needed before S3. A PID whose path cannot be read reads as "not the hub", but the state check still blocks.
- **BR-27 / BR-31:** CI `upgrade-acl` and `operator-busy` PASS on the head **[CI]**.

## Spec rules without a test, and tests that assert too little

| Rule | Gap |
|---|---|
| BR-18 | No row with an untrusted clock (#1). |
| BR-20 | A flush failure after a verified copy is asserted as a failed backup (#2). |
| BR-25 | No row for a wrong well-formed key or a newer backup on a running hub (#4); none for an early end whose delete fails (#7). |
| BR-28 | No row for the way back (#5). |
| BR-1 / BR-23 | No row for a day closed before the rounded closing hour (#6), or for a hub that has never backed up (#12). |
| BR-33 | No backup or restore run as the service account; no release-form install (#3). |

## Could not check

- Anything on Windows 11 itself: `Write-VolumeCache` and `Stop-Service` timing as the service account, Defender holding files (#7), `Get-Process` paths across accounts, the UAC wizard, the release-form installer.
- Power loss at any step (restore S6 / S7, upgrade, closing backup); NTFS / exFAT after a cut.
- Real USB speed and the stall of a one-year DB on the mini PC's disk.
- The cause of the red PR run (#3c): it could be a race in the test harness or a real ACL gap. Only its log was read.

## The 5 things to fix before the pilot

1. **#1:** no "none found" on an untrusted clock (or a minute term from the latest known time), then the T15r row with the clock behind. Owner decision.
2. **#2:** a verified, renamed USB pair is a `BackupCompleted`; a failed flush is a warning. Prove `Write-VolumeCache` as `NT SERVICE\PosHub`.
3. **#3:** finish BR-33 (backup and restore refusal as the service account), compile and install the release form, fix the racy upgrade check, two greens in a row on the head.
4. **#4 with #7:** prove the key and versions before S1; an early end can never throw and always starts the service.
5. **#6 with #12:** the closing's own pair counts (no `due` after 03:00, no backup at every opening), and a new hub does not say "call support".

## Essential live checks on the mini PC

1. **USB backup as the service account** (exFAT and NTFS `POSBACKUP`): day close → both files on the stick, `BackupCompleted usb`, `Write-VolumeCache` result in the log, "Backup done". Pull the stick → a reason in words, no new try for 6 h.
2. **A real night:** close the day at about 02:15 with closing set to 03:00, PC on until 03:10, then off; start at 11:00. Write down the state at 02:20 and 03:05, which backups ran at boot, and the two "Last backup" rows.
3. **Restore with the clock wrong:** network off, time zone wrong by 5 h, restore a pair. See what the Confirm screen asks and which number comes next.
4. **Restore on a running hub during service:** one mistyped path, one key card of another branch, one while the closing backup runs. Time how long tablets have no hub.
5. **Release-form installer** (no `/DAllowTest`), first install and upgrade at closing; the second-installer `OPERATOR_BUSY` text.
6. **Change the hub address during service:** a tablet with the new address works at once; the old one fails once the PC has lost that address.
7. **Power cut** in restore S6 / S7, in upgrade step 4, and during the closing backup; then follow the runbooks only.
8. **L5 / L5a:** stop and Windows restart with open orders and with a backup running.
9. **Freeze test:** a DB of the expected one-year size, a USB copy during service with a tablet taking orders. Write down the longest pause.
10. **L7 / L2:** wrong clock at start, offline and online; `ready` within 90 s with nobody logged in.
