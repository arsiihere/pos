# 10 Hub Appliance v0.6 — hostile review, run 6

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.6.md` (branch `spec/hub-appliance`, `7fe6d22`). `:n` without a file name = a line of that spec.
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; run 5 finding by finding (runs 1–4 through its table); Foundation v1.20 §5.8, §5.10, D53; 00 HPA v1.21 (§3.10, §6.4, §6.34, M13, M72); 03a v1.2.24 §3.12; 03c v1.0.36 (USB rows, direct send); 05 v1.0.96 (B13, §3.15, §6.12, §6.13); 09 v0.12; `docs/runbooks/owner-sync.md`; code at `7fe6d22`: `apps/hub/src/{main,lib/*,db/*,config/*,setup/*,auth/*,engine-host/*,alerts/*,billing/*,owner-view/*}`, `apps/cloud/src/modules/owner-view/{ingest,reset}.ts`.
- Method: fresh session. Rules that name code or a column were checked against the file. These were run, in throwaway copies outside the repo (nothing of them is committed):
  1. **The restore (A24, A24b) written literally from the text**, on databases made by the real 45 migrations, with cuts inside and after steps, run twice and three times, with `--abort`; then the real `boot()` on one result. Cases R1–R6 below. Encryption, config and service steps were stubbed.
  2. `launcher install` / `activate` (A6b, A6f) written literally, with a cut after each step, then run again.
  3. `createBranchClock` with a hub 5 h ahead: left running, and restarted after idle time.
  4. A bundle that fails at import, asked for `db-version`.
  5. Two `encryptFile` calls on one plaintext.
  6. A child process with 300 ms synchronous steps and A5's `setImmediate` yield, stopped by IPC and by SIGTERM.
- Owner decisions U8–U11 are settled; findings touch only the rules built on them.
- Not done: nothing ran on Windows, nor under a running systemd. The repo's gate was not run (no code changed).

**Checked and not a finding:**
- `launcher install`: a cut after each step, then the same command again → the new build is current every time. Between the two runs the old build starts.
- `launcher activate`: a cut after `REJECTED` or after `COMMITTED`, then again → the old build; `current.json` deleted afterwards → still the old build. Running it twice leaves no `REJECTED` on the build it activates.
- A5's yield works: both stops were seen before the next step, exit 0.
- `nextInvoiceNumber` fits all three call sites. A reopen of a split bill takes one number and counts on from it (`reopen-bill.ts:252, 272`); the same works above a floor.
- A `RESTORE_HOLD` thrown inside an approval's `apply` is raised in `preRead`, before the PIN (`alerts/commands/answer-request.ts:152–173`), so the request stays open.
- `issueAdminBootstrap(tx, 'restore')` already exists (`auth/bootstrap-tokens.ts:11`), and `localhost:<port>` passes the host check (`lib/net.ts:56`).
- `RetryFiscalNow` sends nothing itself (`billing/fiscal/status.ts:14–16`), so it does not get round the hold.

**Verdict: REQUEST CHANGES** — 0 Blocker / 5 Major / 9 Minor / 4 Nit.

Install, activate, the stop during boot and the invoice floors now hold up. The restore does not: its marker does not say enough for a second run or an abort to be safe. The go-back asks the broken build for the fact it needs. The fix for a clock that is ahead rests on a wrong sentence. None of the five needs the pilot box to fix.

---

## Major

**HA6-1 — `--abort` and a second restore can lose or damage the database they are meant to protect.** The marker records a step only **after** the step is done (`:224`, "marker step 6" comes last) and does not say which `replaced-<ts>` belongs to this restore. Run:

| Case | Result |
|---|---|
| **R1** Cut inside step 6, after `hub.sqlite` was moved; then `--abort` | The marker still says ≤ 5, so abort only "removes partial files and the marker" (`:230`). There is no `hub.sqlite`. The real `boot()` then makes a new one, reaches step 8 with **one event**, and the next sale number is **1**. The real data sits unnoticed in `replaced-<ts>`. |
| **R3** Cut after step 7, run again, cut, then `--abort` | Abort puts back the newest set, which is the **restored** DB (100 events), not the original (500). It reports success. |
| **R4** Three runs | "Keep the newest 2" (`:224`) deletes the **original** DB. Both kept copies are the backup. |
| **R5** Power cut during step 8 (its write leaves a `-wal`), then `--abort` | Abort moves the old files back beside the restored DB's `-wal`. SQLite applies it: `integrity_check` fails ("Rowid 60 out of order"). The file was moved, not copied, so the original is damaged. |
| **R6** Hub was killed (live `-wal`); cut between moving `hub.sqlite` and `-wal`; run again | `hub.sqlite` is in `replaced-1`, its `-wal` in `replaced-2`. The kept copy ends at event 500 instead of 540. |

The windows are short, but T14 (`:437`) cuts at each step, and R3 and R4 need only repeated tries.
**Fix:**
- Write the marker **before** each action, with the exact folder: `{ id, step, replaced_dir, had_db, had_config }`. `replaced_dir` is set once, before the first move.
- A run that finds a marker **continues** that restore: same `replaced_dir`, never a second one; a file already moved is not moved again.
- `--abort` decides from the files: if `replaced_dir` holds an original, first delete the present `hub.sqlite`, `-wal` and `-shm`, then move all of the original set back, then the config, then remove `restored.json`, then the marker, then start the service.
- Before the move, close the old DB cleanly (open, `wal_checkpoint(TRUNCATE)`, close). If that fails, move the files as they are.
- Pruning never deletes the set of an unfinished restore, nor a set with events the live DB does not have, unless a person says so.
- T14: the five cases above.

**HA6-2 — A second run can start a restored hub with no hold.** Step 1 always writes a new marker with `step: 1` (`:219`), so the second run forgets that the DB was already replaced.
1. **Cut after step 7, run again, then any early end.** Step 2's own timeout says "abort to step 0 and **remove the marker**" (`:220`). Or the key is mistyped and the person uses `--abort`: the step is ≤ 5, so the marker goes. Both run (R2): restored DB, no marker, **no `restored.json`**. The hub starts with no `HubRestored` and no jump, and reuses numbers the tax authority already has. This is HA5-5 (2) again.
2. **`--pre-migrate --force`** (`:229`) does not say when `restored.json` is written. Cut after the replace → on the second run the DB **is** the file, nothing is newer, `--force` is not needed, and no hold is written, although real sales were dropped.
3. **A refusal** at steps 3–5 (wrong key, `RESTORE_BUILD_TOO_OLD`, "no") leaves the service stopped and the marker in place. Nothing says who starts the hub again, so a refused restore keeps a working restaurant down.

**Fix:** write `restored.json` (or `hold: true` in the marker) **before** the replace in step 6. It is removed only by an abort that really put the original back. The hub treats "marker or `restored.json` says a replace happened" as a hold due. A refusal or timeout before the first move removes the marker and starts the service; after the first move nothing but a finished restore or a full abort removes it. T14 and T15r: cases 1–3.

**HA6-3 — The go-back asks the broken build for the DB version.** I-3 step 5a runs `pos-hub db-version` (`:317`). `pos-hub` runs the build A6b picks (`:141`), and at that moment `current.json` names the **new** build. If it dies at import, every subcommand of its single `hub.mjs` dies too. Run: `ERR_MODULE_NOT_FOUND`, no version printed. That is the main case this path exists for, and the second half of L13 (`:471`). The spec has no rule for "`db-version` failed". Three more gaps on the same path:
1. **The answer can be old.** 5a reads the version while the new build still restarts every 2 s; the stop comes in 5c. A migration that commits in between makes the DB newer than the number read → no DB restore → the old build exits `4`, the new one is `REJECTED`, `no_build_for_db`, hub down.
2. **"Old" is never defined or stored.** If the PC loses power during step 4 and the person runs the installer again, `current.json` already names the new build, and the installer has no old build to offer.
3. **The order in 5c** activates the old build first and looks for the pre-migrate file second. "None → stop here" then leaves `current.json` on a build that refuses the DB, with the other one `REJECTED`, and the service set to start automatically.

**Fix:** stop the service → `old` = the candidate (not `REJECTED`, not the new version) with the highest `seq` → run `db-version` with the **old** build (`launcher cli --build <old> db-version`) → find and check the file → only then `activate`, restore, start. `db-version` must open the DB through SQLite, not read the file header: the header still said 45 when the WAL held 46 (run). T9, T25 and L13: the import-throwing build gets its own `db-version` check; power cut in step 4, then the installer again.

**HA6-4 — A hub whose clock is ahead never corrects itself.** A31 (`:247`) and §7.4 (`:385`) say "no restart … it corrects itself at `<time>`". The hub's clock is the boot time plus elapsed time (`lib/clock.ts:24`); a running hub never looks at the OS clock again. Run: 5 h ahead after 0, 5, 24 and 72 h. Nothing in v0.6 restarts it, so every order, shift, Z and invoice carries a wrong time until someone happens to restart the hub. `issued_at` is sent to the tax authority, and after 19:00 the hub is already on the next date. Run 5's restart loop is gone; a permanent error took its place.

A restart **does** help once the last event is older than the real time. Run: 5 h ahead, restarted after 5.5 h or 9 h without an event → 0 h off; after 2 h → 3 h off.

Slow drift has the same end. A hub that is 60 s fast with its last event an hour old matches no A31 rule at all: it is ahead, but `lastRecordedAt` is not later than the OS time.
**Fix:**
- OS right, hub off by ≥ 60 s **in either direction**, and `lastRecordedAt` < OS now → exit `3` at the next `quiet.ok`, at most once per 6 h.
- `lastRecordedAt` ≥ OS now → no restart yet; red "The hub's clock is `<n>` ahead. It will restart to correct itself when the restaurant is quiet, not before `<lastRecordedAt>`". Check again every 10 min.
- While the hub is ahead, put off its own night events (the backup) until after that restart, or they move `lastRecordedAt` forward.
- More than 12 h → "call support", as now.
- T17 and L7 (`:439, :468`): "ahead, idle long enough → one restart, then right"; "ahead by drift". Remove "self-corrects" from §7.4.

**HA6-5 — On Linux no user is allowed to run the whole restore.** `isHubOperator` on Linux is "uid = owner of `data_dir`" (A1), which I-4 makes the service user `poshub` (`:321`). Today's check refuses everyone else, root included (`setup/issue-admin-bootstrap.ts:31`). But A24 must stop the service (step 2), `chown` (step 9) and start it (step 10), which a system user cannot do: `systemctl stop` of a system unit needs root or a polkit rule, and the spec has neither. `chown` was refused to an unprivileged user here. As `poshub`, step 2 fails and the restore ends; as root, the first check refuses it. The go-back in I-4's upgrade calls the same command. T14 would not see it, because the gate fakes the service manager.
**Fix:** on Linux `restore` runs as **root** (`isHubOperator` for `restore`: uid 0), stops and starts the unit, and does every file step as `poshub` (a child with that uid), so no `chown` is needed. `issue-admin-bootstrap` keeps the owner rule. Add the Linux user to row H-2, and one manual Linux restore to §10.3 (a VM is enough).

## Minor

**HA6-6 — "None found" on the second restore of one backup gives the same numbers again.** Floor = `max(DB max, stored floor, paper) + 9 999` (`:233`). Backup max 5 000, first restore → 15 000. The same file again, with `null` → 15 000 again. T15r (`:438`) promises "numbers never repeat". The effect is silent: an adapter that answers `duplicate` with a number is stored as accepted (`billing/fiscal/outbox.ts:143–146`), so the new sale takes the old sale's fiscal number. The backup made after Confirm covers this only if it was written and the person picks it. In the other direction a typing error (`150000000`) raises the floor for ever.
**Fix:** step 6 reads the highest number and floor per series from the DB it replaces (and from kept `replaced-*` sets of this branch) into `restored.json`, and Confirm uses them too. `null` needs a second sentence to be accepted ("I have checked: no receipt after `<backup_at>`"). Refuse a typed number more than 10 000 above everything known unless it is typed twice. T15r says which case it guarantees.

**HA6-7 — What Confirm does after its commit can be lost.** The fiscal worker, the backup pair and the owner-sync reset come after the transaction (`:233`). A restart there loses the last two: nothing stores "reset still needed", and the hold is already gone.
**Fix:** derive both from events, as the hold is. Reset needed = `RestoreConfirmed` with no later `OwnerSyncReset`; backup needed = `RestoreConfirmed` with no later `BackupCompleted`. The 10-min check does what is missing. T15r: kill right after the commit.

**HA6-8 — `launcher install` has three dead ends left.**
1. A damaged current folder is renamed to `<version>.bad` (`:134`). If an earlier repair was cut before its cleanup, `.bad` is still there and the rename fails. Run: `ENOTEMPTY` on every try, with the hub down.
2. Steps 1 and 3 compare `commit`, but a folder whose `manifest.json` is empty or cut off has none. No rule covers it.
3. `install` and `activate` do not look at `run/restore-in-progress`, so an installer started during a half restore can go on into a go-back and overwrite its marker.

**Fix:** delete an old `.bad` and `.partial` before step 3; an unreadable manifest = damaged; `install` and `activate` refuse while a restore is unfinished. T9.

**HA6-9 — The USB copy can never pass its check as written.** A19a encrypts "to each destination" (`:206`); A20 checks the USB file "by SHA-256 equality with the local one" (`:208`). Each encryption takes its own IV (`lib/crypto-file.ts:12`; `db/pre-migrate-backup.ts:19`), so the two files differ (run). Every USB backup would end as `BackupFailed`.
**Fix:** encrypt once to the local `.new`, **copy** that file to the stick, compare hashes. T13.

**HA6-10 — The go-back can refuse because of the hub's own events.** A24a refuses on any event other than `HubStarted` / `ClockAlarm` (`:229`). A new build that gets as far as boot step 4 can also write `SessionEnded` (`projections/access-reconcile.ts:169`) or `DeviceProfileSet` (`auth/device-upgrade.ts:72`), and `EngineConfigApplied` later. The person is then pushed to `--force`, which sets a full hold and a gap of 10 000 numbers for a night in which nobody sold anything.
**Fix:** refuse on a person event (A15a) or any invoice event. List other events without refusing.

**HA6-11 — "Newer data" is judged by `MAX(seq)` alone.** Step 4 (`:222`) warns only when this PC's DB has a higher `seq`. After a restore there are two histories. A hub restored at 1 000 that worked on to 1 500 is replaced without a question by the old PC's file at 2 000, although its 500 events are in no other DB.
**Fix:** look up this PC's newest `event_id` in the file being restored. Not there → count this PC's events the file does not have, and ask for that number.

**HA6-12 — The shutdown time works only after a restart.** I-2 step 3 writes `WaitToKillServiceTimeout` and starts the hub (`:308`). Two vendors of Windows service tools say <cite index="22-1,27-1">the new value is ignored until the PC has been rebooted ([Core Technologies](https://www.coretechnologies.com/blog/windows-services/increase-shutdown-time/), [FireDaemon](https://kb.firedaemon.com/support/solutions/articles/4000086193/thumbs_up)). So the first shutdown after an install still has the old limit, and L5a can fail for this reason alone.
**Fix:** the last page asks for a restart, or `pending_reboot` stays amber until one happened. L5a runs after a restart. On an upgrade keep the **first** saved value, or uninstall "restores" 30 000.

**HA6-13 — The installer gives rights to an account that does not exist yet.** The order is ACL, **then** service registration (`:308`), and A8 grants Modify to `NT SERVICE\PosHub`. The SID can be computed without the service, but by one detailed write-up <cite index="3-1">picking the account by name worked only with a real service behind it ([TeamViewer](https://www.teamviewer.com/en-in/insights/accounts-everywhere-part-1/)). If `icacls` behaves the same, a first install aborts in its must-succeed list. Not provable here.
**Fix:** register the service and its account first, then the ACL; or grant by the SID from `sc showsid PosHub`. Add it to S2.

**HA6-14 — §4.3 still misses two changes to approved specs.** (a) A9d changes the client version guard: HPA compares with the config field only (HPA `:956`, `:1001`; `auth/guards.ts:161`), and row H-1 does not mention it. (b) A24d keeps the fiscal worker off during the hold; 05 row H-3 and §3.15 start it after listen (05 `:2532`), and row B-1 speaks only of numbers.
**Fix:** one sentence each in H-1 and B-1.

## Nit

**HA6-15** — Confirm starts the fiscal worker after boot, but the stop function is captured once, at boot (`lib/boot.ts:284, 298`). A worker started later is not stopped and can touch a closed DB. Let the worker always run and have each pass ask for the hold.

**HA6-16** — A9c has no answer when no full closed hour exists (open 24 h, or closed 04:15–05:30 after rounding outwards). Use the hour of closing, or 04:00, and say so on the page.

**HA6-17** — A22a starts from "the newest local `BackupCompleted`". A new hub has none, and neither does one restored from a pre-migrate file made before its first backup. None = overdue.

**HA6-18** — The decision record (D7) still shows `pos-hub restore <db> <config> --key …`; A6h prompts for the key. Correct the record or add a line to §1.5.

---

## Run-5 fixes, checked one by one

| Run 5 | Result | Open part |
|---|---|---|
| HA5-1 | **Closed** for the three walks (run with cuts) | A leftover `.bad`, an unreadable manifest: HA6-8 |
| HA5-2 | **Closed** (run) | — |
| HA5-3 | **Not closed** | The right file and `boot.json` yes; `db-version` runs on the broken build: HA6-3 |
| HA5-4 | Partly | Copies, refusal and default No are there; the original can be pruned: HA6-1; own events refuse: HA6-10; two histories: HA6-11 |
| HA5-5 | **Not closed** | Marker first and service stopped yes; abort and second run: HA6-1, HA6-2; Linux user: HA6-5 |
| HA5-6 | Partly | Both series, floors, hold from the DB, B13 and `z_no`: closed. Same backup twice with "none found": HA6-6 |
| HA5-7 | Partly | Right call and permission; not kept over a restart: HA6-7 |
| HA5-8 | **Not closed** | Behind: right. Ahead: no loop, but never corrected: HA6-4 |
| HA5-9 | Closed | Needs a restart first: HA6-12 |
| HA5-10 | **Closed** (run) | — |
| HA5-11 | Closed | — |
| HA5-12 | Partly | Child process and catch-up yes; the hash comparison cannot pass: HA6-9 |
| HA5-13 | Closed | — |
| HA5-14 | Closed | — |
| HA5-15 | Partly | H-3, A-1, F-2 are there; two changes have no row: HA6-14 |
| HA5-16 | Closed | — |
| HA5-17 | Closed | No closed hour: HA6-16 |
| HA5-18 | Closed | Missing row: HA6-14 |
| HA5-19 | Partly | Windows and the `localhost` link yes; Linux `restore`: HA6-5 |
| HA5-20 | Closed | — |
| HA5-21 | Closed | — |
| HA5-22 | Closed | — |
| HA5-23 | Closed | v0.4.2 is back; P2 text is in full |
| HA5-24 | Closed | — |
| HA5-25 | Closed | — |
| HA5-26 | Closed | — |
| HA5-27 | Closed | — |

"Closed" means the rule in the text is right against the code. None of it is built yet.

## Walks

| Walk | First time | Second time or after a cut |
|---|---|---|
| `launcher install` | Works | Works after a cut at each step; a leftover `.bad` blocks a repair (HA6-8) |
| `launcher activate` | Works | Works |
| Go-back, build dies at import | **Fails**: no DB version (HA6-3) | The old build is unknown after a power cut (HA6-3) |
| Go-back, second migration fails | Works if the version is read after the stop (HA6-3) | Same |
| Restore pair | Works on Windows by the text; no valid user on Linux (HA6-5) | Can lose the hold (HA6-2) or the original DB (HA6-1) |
| `--pre-migrate` | Works; may refuse for no reason (HA6-10) | With `--force`, loses the hold (HA6-2) |
| `--abort` | Works between steps | Empty hub, wrong DB or damaged DB (HA6-1) |
| Hold and Confirm | Works for both series | A second Confirm is refused, right; work after the commit can be lost (HA6-7) |
| Invoice floors | `+10 000` | Same file and "none found" → the same numbers (HA6-6) |
| Clock behind | One restart, right | Once per 6 h, right |
| Clock ahead | **Stays ahead** (HA6-4) | Same |
| Nightly backup | Local right; USB check fails as written (HA6-9) | Names with time: no overwrite |

## Needs the pilot hardware

Run 5's list stands, except its item 6 (A24 stops the service first). New or changed:
1. `icacls` with `NT SERVICE\PosHub` before and after the service exists (HA6-13, S2).
2. Stop time on Restart and on a Windows Update restart, measured **after** one reboot (HA6-12, L5a).
3. Pulling the plug during A24 step 6 and during step 8 on NTFS, then running again and `--abort` (HA6-1). The logic can be tested in the gate; whether the renames last cannot.
4. How far the hub clock and Windows time drift apart in two weeks without a restart (HA6-4).
5. Whether `Write-VolumeCache` and the antivirus retry are enough for `app\` (unchanged from run 5).

A Linux VM with systemd, not the pilot box, is enough for HA6-5.

## Summary of fixes by place

| Place | Findings |
|---|---|
| A24 steps 1–10, A24b, A24c, T14 | HA6-1, HA6-2, HA6-11 |
| A24a, T14 | HA6-2, HA6-10 |
| A24d, A24e, T15r | HA6-6, HA6-7, HA6-15 |
| I-3 step 5, A6h, A3e, T9, T25, L13 | HA6-3 |
| A31, §7.4, T17, L7 | HA6-4 |
| A1, A6h, I-4, row H-2, §10.3 | HA6-5 |
| A6f, T9 | HA6-8 |
| A19a, A20, A22a, T13 | HA6-9, HA6-17 |
| I-2 step 3, S2, L5a | HA6-12, HA6-13 |
| §4.3 rows H-1, B-1 | HA6-14 |
| A9c, decision record | HA6-16, HA6-18 |
