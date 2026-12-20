# 10 Hub Appliance v0.16 — hostile review, run 10 (whole spec)

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.16.md` (branch `spec/hub-appliance`, `47f5712`), all 12 sections. `:n` without a file name = a line of that spec.
- Against: the decision record; `docs/specs/README.md`; Foundation v1.20 (§5.8, §5.10, §6.2); 00 HPA v1.21 (§3.10, §7.13, M13, M21, M45, M54, M58, M72); 03a v1.2.24; 03c v1.0.37; 05 v1.0.96; 07 v0.9.11; 09 v0.12; the code in `apps/hub/src`. These were read in the sections the spec touches, not from cover to cover.
- Past runs: their findings are closed. One is raised again, as a regression: HA4-4 (HA16-4).
- Owner decisions (LAN printers, no Electron, P2 self-update, L-14, U8–U11, HA14-7) are not findings. HA16-1 keeps U9 and uses its words "at least".

**Verdict: REQUEST CHANGES — 0 Blocker / 4 Major / 13 Minor / 4 Nit.**

The restore core holds: 313 scripted runs with real `SIGKILL`s at 19 cut points, plus 19 ordinary go-backs, gave no repeated number, no dead hub and no missing hold. The four Majors are around it: how old the backup may be, who notices that backups stopped, one state file without a rule, and upgrade logic that no component owns. Each has a small fix.

---

## Major

### HA16-1 — A backup more than 5 days old gives the same invoice numbers again
**Lines:** A24e `:251`, U9 `:75`, S4 `:237`, T15r `:471`.

**Scenario.** The hub PC is destroyed. The newest backup on the USB stick is 6 days old (one failure: the stick stopped taking copies, HA16-2). The restore runs on a new PC. The papers are not at hand, so the admin answers "none found", which the screen offers.

On a new PC `prior` is empty, so floor = the backup's highest number + 9 999. The repo's own volume is 2,000 orders a day per branch (README R6). The jump covers 5 days.

**Evidence (run:** real `boot()`, billing projection, encryption, restore prototype):

| Sales after the newest backup | Answer | Old PC sold to | First new number | Repeated |
|---|---|---|---|---|
| 4 days × 2,000 | none found | 8 050 | 10 050 | 0 of 24 |
| **6 days × 2,000** | **none found** | **12 050** | **10 050** | **20 of 24** |
| 6 days × 2,000 | paper number | 12 050 | 22 050 | 0 of 24 |

`invoice_ref` is also the fiscal idempotency key (`0023_billing.sql:106`). T15r tests "none found" only with small gaps. The hub knows the age (`backup_at`), but Confirm does not use it.

**Fix** (U9 stays, "at least +10 000"):
- A24e: jump = `max(10 000, 5 000 × days)`, with `days` = whole days from `backup_at` to the Confirm, rounded up. Both series. A go-back without a hold is unchanged.
- The Confirm screen shows the backup's time. Over 3 days old, "none found" needs a second confirmation that names the age.
- T15r: the three rows above.

### HA16-2 — Backups can stop, or never run, and nothing raises an alarm
**Lines:** A21–A22a `:223–225`, A30 `:262`, row F-2 `:290`, row O-1 `:301`, §7.7 `:442`.

**Scenario A, the copy fails.** The stick is in the PC but full, worn out or read-only, or the local disk is full. Each night writes `BackupFailed`. No host check goes red: A30's `backup_volume` is about the volume, and none of its 12 checks is about the age of the last backup. The Backup section and `/health.last_backup` show the time only to someone who looks. The PC then dies. Everything since the last good copy is gone, and HA16-1 follows.

**Scenario B, the PC is switched off at night.** The hub is off at `maintenance_hour`, so only the catch-up can run. It needs `quiet.ok` after 26 h, or 30 idle minutes after 48 h. The spec does not say when A22a is checked.

**Evidence (simulation** of A15b + A19 + A22a, 60 days, open 07:00–24:00):

| PC | Backups in 60 days |
|---|---|
| Always on | 61, at most 1 day apart |
| On 15 min before opening, off 20 min after closing | 30, 2 days apart: 24 h is not yet "older than 26 h" |
| Day opened before the first check, off 20 min after closing, no 30-min pause | **0** |

RB-5 makes sure of the first backup only.

**It also drops an approved rule (read).** Foundation D53 (§5.8) wants the owner alerted after 24 h without a good backup. 07 v0.9.11 `:882` waits for exactly this ("nightly backup ships → add `meta.last_backup_at` to the heartbeat"). Spec 10 ships the backup, but F-2 does not mention the alert and O-1 says "No cloud change".

**Fix:**
- A30: new check `backup_age`, per destination. Amber over 26 h, red over 48 h, with the last `BackupFailed.reason`. Red is also a banner on admin home.
- A22a: check at boot step 8 and every 10 min. Overdue at 20 h → next `quiet.ok`. Over 48 h → run at once, also while the restaurant works. Measured: a 1 GB DB copied in 3.3 s while writes continued, longest stall 64 ms on this machine. Measure it once on the mini PC.
- §7.7 and RB-5: the hub PC is never switched off at night.
- A row for 07 (`meta.last_backup_at` and its alert), or the owner defers that alert in F-2. Choose one.
- T13: scenarios A and B.

### HA16-3 — An unreadable restore journal leaves the hub stopped, and no command may touch it
**Lines:** A6a step 1 `:128`, A6f step 1 `:143`, A24-J `:231`, A24-0 `:232`, A24b `:245`, I-3 step 0 `:334`.

The spec says what to do when `config.json`, `current.json`, `manifest.json`, `restored.json` or the DB cannot be read. It says nothing for `run/restore-in-progress` or `run/upgrade.json`. The journal can stay for days beside a working hub: a cut before S8 removes it leaves phase `finishing`, and the launcher goes on spawning.

**Scenario.** That file is damaged (one damaged file). At the next start:

| Part | Rule as written | Result |
|---|---|---|
| Launcher | spawns nothing while the file exists, **except** in `finishing` and `done` | no hub |
| `launcher install` / `activate` | refused in every phase but `switched` / `finishing` | refused |
| `restore --abort` | only in `staging` / `aborting` | refused |
| `restore <files>` | none / `done` / `aborting` / same / other | no rule |
| I-3 step 0 | a list of phases | no rule |

**Evidence (run):** go-back restore cut after `ready`, 3 sales made on it, journal emptied → the launcher refuses every start. What the commands do in that state was read from the rules. *Likelihood: low* (A9a writes with fsync and rename). The damage is a closed restaurant with healthy data.

**Fix:** one rule for all run files. "A file in `run\` that cannot be parsed is renamed to `<name>.bad-<time>` and logged, then:"

| File | Read as |
|---|---|
| journal, the live folder has a `restored.json`, or a `HubRestored` with the folder's id | `finishing`: F2's checks apply |
| journal, otherwise | none. Unfinished folders wait for A24-P |
| `upgrade.json` | none. `old` comes from step c's candidate rule |
| `child.json`, `boot.json`, `clock-*`, `last-stop` | absent |

Any path that stages again from here keeps `hold: true`. T14: each file with 0 bytes, in each phase.

### HA16-4 — The upgrade (I-3) has no component that can run it, and T14, T15r and T25 cannot test it (HA4-4 again)
**Lines:** §6.4 I-3 `:333–350`, I-4 `:352`, A3e `:118`, A6a `:127`, §7.6 `:428–439`, T9 / T14 / T15r / T25 `:468–478`.

I-3 is written as steps of "the installer". The only installer code is `PosHubSetup.iss` (Pascal script) and `install.sh`. HA4-4 found that Pascal script has no fsync and cannot call the TypeScript functions, and moved `install` into the launcher. Since then I-3 has grown, and the new steps are in no module:

| Step | Needs | Where it is |
|---|---|---|
| Lock (A6i) | `O_EXCL`, boot id, process start time, exclusive OS lock | nowhere |
| 2, 5g | `upgrade.json` written with A9a (fsync + rename) | launcher `config` mode writes only the config |
| 0 | "a hub booted on it" = a query in the staged DB | no subcommand |
| 5e | choose the pre-migrate file, compare free disk | nowhere |
| 5f | A24a's newer-data check, read-only | no subcommand: A3e lists only `restore`, `db-version`, `verify-backup` |
| 0, 5h | continue by journal phase, count `h_failures` | nowhere |

I-4 says "I-3 steps 1–5 in the script", so the same decisions exist a second time in shell, in a task of size **S**. §10.1 puts the installer rows of T9, T14, T15r and T25 in the **Linux gate**. There is nothing there to run, so the Definition of Done cannot be met as written. `restore-worker` (A24-L `:247`) is also missing from A3e.

**Evidence:** read. The earlier runs' prototypes had to write the installer rules as a script of their own.

**Fix:** a launcher mode `upgrade <package>` in `src/launcher/upgrade.ts` owns I-3 steps 0–5: lock, `upgrade.json`, service stop / start through `Host`, health poll, go-back. It prints one JSON question at a time and reads the answer. Inno Setup and `install.sh` show the question and pass the answer back. New hub subcommand `newer-data <file>`. Add both and `restore-worker` to A3e, A6a, §6.3 and §7.6. Windows and Linux then share one tested path.

---

## Minor

**HA16-5 — The operator lock has a gap between its creation and its content** (A6i `:153`). The lock is created with `O_EXCL` and filled afterwards. The spec does not say what an empty lock means, and both readings fail (run, 300 starts of two processes each):

| An empty lock means | Result |
|---|---|
| stale | **two holders in 6 of 300** |
| live | one holder, but an empty lock left by a cut is `OPERATOR_BUSY` for ever. A restart does not help |

HA10-6 covers only the take-over. *Likelihood: low.* **Fix:** hold the OS lock on `run/operator.takeover` for the whole command. The OS frees it at a crash or reboot, so boot id, start time, stale rule and rename all go. `operator.lock` keeps only the text for the message and the token.

**HA16-6 — `package-hub.mjs win32` on Linux always fails** (A7 `:173`, §6.2 `:319`, S3 `:548`). Natives come "from the installed packages", and a missing one is an error. `better-sqlite3` ships every platform. `@node-rs/argon2-win32-x64-msvc` is skipped by `pnpm install` on Linux (run: 0 Windows packages in the store). *Certain, but loud.* **Fix** (run, installs both): in `pnpm-workspace.yaml`, `supportedArchitectures: { os: [current, win32], cpu: [x64] }`. Name the file in §6.2.

**HA16-7 — The hub's address cannot be changed, and S8 prints links that the hub refuses** (S8 `:242`, A25 `:256`).
- With `advertised_host` set, the hub accepts only that host and `localhost` (`lib/net.ts:52–59`, M45). S8 prints links "with this PC's addresses". Run: another address → `403 HOST_NOT_ALLOWED`.
- A new router with another subnet turns `advertised_host` red. `/setup` answers 404 once provisioned (run), A25 never rewrites the config, and "Change settings" covers only hours.

*Likelihood: medium over a year.* The way out today is to give the router the old subnet. **Fix:** S8 prints only `localhost` and the old address. "Change settings" also offers this PC's addresses (M58's check) and says that tablets must be given the new one. Row H-3 names this writer.

**HA16-8 — The hold may be read by scanning the event log on every bill** (A24d `:250`, §5 `:308`). §5 calls the events "audit" and gives no stream. Measured with the repo's indexes, 2.25 M events (30 days at R6's 75,000 a day):

| Query | Time |
|---|---|
| by branch and type | 1 096 ms |
| stream `audit` | 502 ms |
| stream `hub` | under 0.1 ms |

The hub is one thread, so every bill close would stop all devices for that time. *Likelihood: high if built as "audit".* **Fix:** all six events use `stream_type 'hub'`, `stream_id` = branch. The hold is read once at boot and kept in memory, updated by `RestoreConfirmed`. T15r asserts the query plan.

**HA16-9 — Antivirus holding a small file has no rule** (A9a `:177`, A15e `:192`, A6a step 5 `:132`, S6 `:239`). Only A6f retries for 10 s. On Windows a rename fails while another program holds the file. The Defender exclusion covers `data*` and `backups\`, not `run\`, `app\` or `config.json`. A failed `run/ready` write makes a good build "not ready", and the go-back starts. A failed `boot.json` write stops a boot (read, not run). *Likelihood: low to medium.* **Fix:** A9a and S6's folder rename retry `EPERM` / `EACCES` / `EBUSY` for 10 s. A failed write of `boot.json`, `clock-*` or `last-stop` is logged and never stops the hub. `ready` is tried again every second.

**HA16-10 — A PC clock that is months ahead passes the check before the first start** (A6c `:139`). The launcher compares clocks only "when the cloud answers". With such a clock TLS fails with a date error, which counts as no answer, so the hub starts and stamps events far in the future. A31 knows this error, but only after the start. *Likelihood: low.* **Fix:** a TLS date error in A6c = `os_clock_wrong`, the same 120 s wait, and the red text. T8.

**HA16-11 — A broken launcher has no go-back** (I-3 step 3 `:337`, A6d `:140`). Step 3 replaces the launcher "if needed", and every step of the go-back then runs through the new one. "If needed" is not defined, so it is unclear whether an older installer puts its own launcher back. *Likelihood: low, only when the launcher changes.* **Fix:** keep the previous launcher folder as `launcher.prev\`. Step 5 b′ restores it when the new launcher started no child. An installer always installs its own launcher. T25.

**HA16-12 — RB-7's first question can fail on an encrypted disk** (A24f `:253`, §7.7 `:442`). "Is the old disk readable?" is the only restore without loss. New Windows 11 installations often encrypt the system drive by default, mainly when set up with a Microsoft account ([TechRadar](https://www.techradar.com/computing/windows/warning-check-your-pcs-windows-11-encryption-feature-to-make-sure-your-data-is-not-at-risk)). Without the recovery key, a good disk from a dead PC cannot be read. *Likelihood: medium.* **Fix:** RB-5: switch device encryption off, or store its recovery key with the key card. A30: amber when the drive is encrypted.

**HA16-13 — The only key to the backups is on thermal paper** (A23 `:226`). Thermal print fades with heat and time. `key_card_printed_at` then stays green for ever. The other copy of the key is in the PC that died. *Likelihood: medium after a year.* **Fix:** RB-5: also write the key by hand or keep a photo away from the drive. `key_card` turns amber after 180 days: "print it again".

**HA16-14 — Linux: a missing USB stick can block the hub for 90 s** (A22 `:224`, I-4 `:352`). Opening a systemd automount whose device is missing [waits for the device and times out after 90 s](https://lists.freedesktop.org/archives/systemd-bugs/2015-May/005222.html). `backup_volume` runs every 10 min. A synchronous file call there stops the hub; an asynchronous one holds one of Node's four worker threads. Read, not run. *Certain on Linux without a stick; not the pilot.* **Fix:** look for `/dev/disk/by-label/POSBACKUP` first, and touch the mount only when it exists. Device timeout 5 s. L16.

**HA16-15 — Pruning data folders waits for a confirmation that does not exist** (A24-P `:248`). "Unless a person confirms in Admin → Backup" has no route in §4.2, no screen in §8, no test, and §7.1 does not say when pruning runs. After a pair restore the old folder nearly always holds such events, so it is kept for ever. **Fix:** no pruning in the pilot. RB-7: the developer deletes old folders.

**HA16-16 — The size table has no room** (§11 `:525–546`). Adding the rows up gives 32–41 days, so "≈ 40" is the top of the range. It leaves out 05's row B-1 (≈ M) and any fix round. There are 50 weekdays from 21 December to 28 February, with other modules in the same period. Three rows look too small:
- Task 10 (L, 4–5 days): T14 and T15r alone are more than 8,000 characters of scenarios.
- Task 11 (L): I-3 with its go-back, plus the installer pages.
- Task 12 (S): the whole of I-3 again in shell.

**Fix:** take the cuts of the table below, size task 10 as two L, and put HA16-4's launcher mode in as its own L. Do S2 / S3 in the first week on the mini PC. Plan one full install and restore rehearsal two weeks before the go-live.

**HA16-17 — Rules without a test, and tests without an acceptance row** (§10). No row in §10 covers:
- A9d, the client version in force
- A25 and A25a, the hub's own address
- A30's levels, except the printers (T18)
- row H-1's `app-release add` replacement, and `tablet_app_files`
- A6h's operator check

§10.4 does not list T21, T22, L5a, L6, L7, L14 or L16. **Fix:** one table test for A30 with `FakeHost`, one test each for A9d, A25 and `app-release`, and the missing ids in §10.4.

---

## Nit

- **HA16-18 — Text.** `:206` says "A24b-style replace", but A24b is now the abort; it means A24 S6–S7, as A17 says. The header names 03c v1.0.36; the current version is v1.0.37 (a client-only change, no effect).
- **HA16-19 — Status of one error.** `USB_NOT_SUPPORTED_ON_HOST` is 400 (`:113`, `:450`). Foundation §6.2 keeps 400 for malformed requests and 422 for a broken rule. Use 422.
- **HA16-20 — An upgrade in the setup phase is never marked `served`.** `ready` is written at boot step 8 (`:132`), and the setup phase ends at step 7 (`lib/boot.ts`). Step 4 accepts `setup`, so a cut there offers "Finish the upgrade" for a good build. Let the setup phase write `ready` too.
- **HA16-21 — Two costs to state.** The key card crosses the LAN unencrypted on its way to the printer (A23): add it to A23a's accepted risk. Row B-1's hold and floor reads change 05's pinned statement counts for closing, return and reopen: say so in B-1.

---

## Over-engineering (angle 8)

Cost and failure are judged for 3 branches, with the developer on AnyDesk.

| Rule | Prevents | Verdict | Instead |
|---|---|---|---|
| Data-folder restore, hold, Confirm (S1–S8, A24c–e) | lost data, repeated numbers | **KEEP** | |
| A3g, lost DB never recreated | selling from 1 again | **KEEP** | |
| Launcher, exit codes, `current.json`, `REJECTED` (A4–A6g) | a hub that does not come back | **KEEP** | |
| Go-back by DB version (I-3 step 5) | a closed restaurant after a bad update | **KEEP** | in one launcher mode (HA16-4) |
| Quiet state (A15) | a backup or restart in the rush | **KEEP** | |
| Operator lock (A6i) | two windows at once | **SIMPLIFY** | an OS lock held by the process (HA16-5) |
| F1, F2, F3 and their exceptions (A24-0) | second failures during a restore | **SIMPLIFY** | after the switch, one rule: check the folder; good → S8; else stage again, held, from any good pair |
| "Restore a backup pair instead" after two failed h | three failures in a row | **DEFER** | a support step in RB-7 |
| Plan `tonight` and the postponed backup (A31) | wrong times for some hours | **CUT** | ahead with stamped events → always the support text. A6c prevents most cases. HA16-10 closes the rest |
| Event-version check in `package-hub.mjs` (A10) | a new event version without a migration | **SIMPLIFY** | step d's comparison already stops it. Drop the packaging check, which has no stored previous registry to compare with |
| Pruning of data folders (A24-P) | a full disk after several restores | **DEFER** | HA16-15 |
| `tablet_app_files`, replacement in `app-release add` | tablets without an update after a restore | **DEFER** | RB-7: add the app file again under the next version |
| Linux package T0 and the launcher in CI | a Linux path that decays | **KEEP** | |
| Linux upgrade, root / worker restore, L16 as a pilot condition | nothing at the pilot, which runs Windows | **DEFER** | Linux stays in scope; L16 becomes the condition for the first Linux box |
| Key card last-4 and check group (A23) | a card nobody can read | **KEEP** | |

By my estimate the cuts and deferrals save 5–7 days and a good part of T14.

---

## What was run, what was read

| Area | How |
|---|---|
| Bundle (A3c–A3e, §6.2) | **Run.** esbuild with the spec's options, natives, migrations, UI kit and client builds in a folder outside the checkout. Starts provisioned: `/health`, `/staff/`, `/kds/`, `/admin/stock/` and a `/ui/` file answer 200. The `createRequire` banner is enough |
| Restore, pair and `--pre-migrate --force` (A24-S, A24-0 F1 / F2, A24a–A24d, A3g) | **Run.** Own prototype on the real `openDb`, `runMigrations`, `boot()`, `encryptFile` / `decryptFile`, `loadHubConfig`, `runIssueAdminBootstrap`, and real `InvoiceIssued` / `InvoiceCredited` events through the real writer and billing projection. PCs: new, with newer sales after a kill, damaged DB, missing DB. 19 cuts, then: run again, `--abort`, another pair, staged DB emptied. **313 runs: 0 repeats, 0 hubs down, 0 missing holds.** The old folder's DB files changed in 4 runs: cuts before the journal exists, where the old hub rightly starts again |
| Invoice jump against backup age (HA16-1) | **Run**, every number recorded |
| Journal damage (HA16-3) | Launcher refusal **run**; the commands' rules read |
| Operator lock (HA16-5) | **Run**, 600 starts |
| Backup schedule (HA16-2) | **Simulated** minute by minute, 60 days |
| Online backup under writes, hold queries | **Measured** on a 1 GB DB in this cloud machine, not on the mini PC |
| Windows natives on Linux, host check | **Run** |
| Cited files and lines | **Read**: every code line in A3c–A3g, A25a, §4.3 and §6.1 matches the code at `47f5712` |
| Ordinary go-back | **Run.** Build 12 = 45 + 2 migrations, the second one broken. The real `makePreMigrateBackup` wrote `pre-migrate-45-47` and, on the retry, `pre-migrate-46-47`; build 11 refuses the DB at 46. `--pre-migrate` from the first file with build 11, no cut + 18 cuts: **19 of 19 end on 11, no hold, next number right** |
| I-3's steps, F3, clock plans, P2 | Read |

**Stubbed or not done:**
- Service manager and launcher: one process start, with A6a's refusal rule only. No 2 s restart loop.
- Typed answers were given. The key's check group, the operator lock, the installer pages and "not ready in 180 s" were left out of the restore prototype.
- The 313 runs used `--pre-migrate` with a file made by the same copy and encryption calls; only the 19 go-back runs used `makePreMigrateBackup`.
- The cloud was unreachable, so the owner-sync reset and the fiscal worker were not run.
- Nothing ran on Windows, WinSW, Inno Setup or systemd. A `SIGKILL` does not show what a disk keeps after a real power loss.
- The repo's gate was not run: no code changed. The prototype is not committed.

---

## Conclusion

The design is right and the hardest part, the restore, held again. Do not redesign it. Before approval:

1. HA16-1: the jump grows with the age of the backup.
2. HA16-2: an alarm when backups are old, and a catch-up that always gets its turn.
3. HA16-3: one rule for unreadable files in `run\`.
4. HA16-4: I-3 moves into one launcher mode that both installers use and the gate can test.

Items 1–3 are a few lines each. Item 4 changes where code lives, not what it does. After that, a focused check of these four is enough. The Minors can be fixed in the same version or go into the plan; HA16-6 and HA16-8 should be settled before their tasks start.

REQUEST CHANGES — old or silently failing backups can repeat invoice numbers, and the upgrade steps have no component that can run or test them.
