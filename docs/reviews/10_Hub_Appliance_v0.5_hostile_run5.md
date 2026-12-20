# 10 Hub Appliance v0.5 — hostile review, run 5

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.5.md` (branch `spec/hub-appliance`, `9b5cbea`).
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; runs 1–4 (run 4 finding by finding); Foundation v1.20 §5.8, §5.10, D53, D63; 00 HPA v1.21 (§3.10, §6.4, §6.34, §7.9, §7.13, M13, M21, M45, M58, M72, M97, M100); 03a v1.2.24 §3.12; 03c v1.0.36; 05 v1.0.96 (B13, §3.13, §3.15); 07 v0.9 and `docs/runbooks/owner-sync.md`; 09 v0.12; code at `9b5cbea`: `apps/hub/src/{main,lib/*,db/*,config/*,setup/*,engine-host/*,print/*,billing/*,owner-view/*,app-update/*}`, `apps/cloud/src/modules/owner-view/{ingest,reset}.ts`.
- Method: fresh session. Rules that name code, a column or a file were checked against the file. Things that could be run were run, in throwaway copies outside the repo (nothing of them is committed):
  1. **A prototype bundle**: esbuild of `src/main.ts` with the changes of A3c–A3e, `db/migrations`, `ui-kit` and the two natives, started outside the checkout, unprovisioned and provisioned.
  2. `runMigrations` with a 2-file "old build" and a 4-file "new build" whose last file is broken.
  3. `createBranchClock` restarted three times with events stamped 5 h ahead.
  4. IPC `stop` and SIGTERM sent to a process that runs `await`ed synchronous steps, the shape of `boot()`.
  5. A folder rename onto an existing non-empty folder; `PRAGMA integrity_check` on a 611 MB events table; the A15a query plan in better-sqlite3 on the real 45 migrations.
  6. The source and docs of **WinSW 2.12.0**, the pinned version (tag `v2.12.0`).
- Owner decisions U8–U11 are taken as settled. Findings on them are about the wording and its consequences only.
- Not done: nothing ran on Windows; the repo's gate was not run (no code changed).

**Checked and not a finding:**
- The bundle starts with the fixes of §3.1a: unprovisioned → `/health` `setup`, `/setup` 200, `/ui/tokens.css` 200; provisioned → `ready`, `boot_step` 8. A3c's call-site list is complete: the only bundled hub modules that use `import.meta.url` outside the entry guards are the five it names.
- The A15a query plan is `SEARCH events USING INDEX events_branch_seq (branch_id=?)` (better-sqlite3, not only Python as in run 4).
- `UNBILLED` and `OPEN_SHIFTS` carry the predicates A15b quotes (`billing/lanes/day-close.ts:64–69, 123–127`).
- WebSocket clients take `as_of_seq` from the catch-up frame (`apps/client/src/features/staff/shell/live.ts:77`), so a restored hub with a lower `seq` does not confuse tablets.
- WinSW 2.12.0: one `<onfailure action="restart">` repeats by documentation; a non-zero child exit ends the wrapper without reporting "stopped", so the SCM restarts it (`WrapperService.cs` `OnProcessCompleted`). Stop goes **children first** by default, each with Ctrl+C and its own `stoptimeout` (`ProcessHelper.StopProcessTree`). S2 only has to confirm this.
- §11 sizes add up to ≈ 33 days.

**Verdict: REQUEST CHANGES** — 0 Blocker / 9 Major / 13 Minor / 5 Nit.

The run-4 Blocker is closed, and the design holds. The Majors sit in the new recovery paths of v0.5: install again, go back, restore, confirm, clock restart. Each works on the first straight pass and fails on the second one, or after an interruption. Two fixes name something that does not exist: the WinSW pre-shutdown option in 2.12.0, and the owner-view reset in the cloud admin. None of the nine needs the pilot box to fix.

---

## Major

**HA5-1 — `launcher install` cannot be run twice, so an interrupted install cannot be finished and a reinstall aborts.** A6f step 1 refuses (exit 2) "when `<version>` = `current.json`'s version". I-2 step 3 is "must succeed or abort … its exit code decides". Three walks:
1. **Fresh install, power cut after A6f step 3** and before the service is registered. Running the same installer again → `current.json` already names this version → exit 2 → abort. No service, and no way forward but deleting files by hand.
2. **Uninstall, then reinstall the same version.** Uninstall keeps ProgramData (§6.4), so `current.json` stays → exit 2 → abort. Live check L12 ("reinstall picks it up") fails as written. "Change settings" (I-2 step 2, repair mode) hits the same refusal if it runs step 3.
3. **Version folder exists but is not current**: a cut between the rename and `current.json`; a build left after a go-back; a person's downgrade by running the older installer. Step 1 passes (same commit), then step 3 renames `.partial` onto an existing non-empty folder. On Linux that is `ENOTEMPTY` (run); Windows should refuse it too (not run). Exit 1 every time. So the downgrade that HA4-14 and T9 protect cannot be made with the installer.

**Fix:** make it idempotent. Same `version` **and** same `commit`:
- the existing folder passes the full size + SHA-256 check → keep it, write `COMMITTED` (new `seq`) and `current.json`, flush, exit `0`;
- the folder fails the check and is not current → delete it, then copy;
- it fails the check and **is** current → the installer has stopped the service first; move it aside to `<version>.bad`, copy, delete the old one at the end.

Exit `2` stays only for the same version with a different `commit`, `build` 0, or `launcher_min`. T9 and T14-style tests: run `install` again after a cut at each step; reinstall over a kept ProgramData; downgrade to a build whose folder still exists.

**HA5-2 — After a go-back, the broken build is still "the most recently committed", so two rules bring it back.** A6f writes `COMMITTED` for the new build **before** it has ever started. I-3 step 5 goes back with `--activate <old>`, which "writes only `current.json`". The markers then say: old `seq` 5, broken `seq` 6.
- `current.json` is lost later → A6b rule 3 picks the highest `seq` → the broken build. L13 does this in order: go back, then "delete `current.json` → most recently committed runs".
- The old build exits `4` (HA5-3) → A6g picks the most recently committed build with enough migrations → the broken build, and rewrites `current.json`. The go-back undoes itself.

This is HA4-14 again, through the door HA4-5 added.
**Fix:** `--activate` writes a new `COMMITTED.seq` for the build it activates **and** a `REJECTED { at, reason }` marker in the build it leaves. A6b rule 3 and A6g never pick a `REJECTED` build; `launcher install` of the same version removes the marker (a person decided again). With only rejected builds left, A6g ends in `no_build_for_db`, exit 1, which is visible. T9: "go back, lose `current.json` → the old build runs"; "go back, old build exits 4 → never the rejected build".

**HA5-3 — The go-back decides from log lines the hub does not write, and misses a half-done migration.** I-3 step 1 reads "the last `bootStep` line in `logs\`". Step 5 restores the DB "if the log shows boot step 1a done with a pre-migration backup for this pair".
1. **No such line exists.** `boot_step` is only a `/health` field (`lib/health.ts:27`), and `/health` does not listen before step 7 (`lib/boot.ts:250`). Step 1a logs nothing. The only boot lines are `engine boot` for steps 2 and 3, held in memory and written at step 6 (`engine-host/boot-steps.ts:16–17, 81`). §6.3 adds no logging task. So "booting → wait 120 s" (the fix of HA4-21 a) can never be true, and "migrated" is never detected.
2. **"Step 1a done" is the wrong question.** Each migration file commits on its own (`db/migrate.ts:55–58, 82`). A new build with files 3 and 4, where file 4 fails, leaves `user_version` 3 and never finishes step 1a. Run: the old build then refuses with `database version 3 is ahead`. The go-back sees "1a not done", skips the DB restore, starts the old build, gets exit `4`, and A6g returns to the broken build (HA5-2).
3. **"For this pair" names the wrong file.** The service restarts every 2 s. In the same run the first start wrote `pre-migrate-2-4`, the second `pre-migrate-3-4` (`db/pre-migrate-backup.ts:16`). Only the first holds a DB the old build accepts. The file can also be in `data_dir` when `backup_dir` failed (`:27`).

**Fix:**
- A new read-only subcommand `hub.mjs db-version` prints `user_version`. Go-back rule: `user_version` > old manifest's `migrations_count` → a DB restore is needed; else not. No log reading.
- The file to restore is the newest `pre-migrate-<from>-*.sqlite.enc` with `from` ≤ the old build's `migrations_count`, searched in `backup_dir` and `data_dir`. None → say so and stop; never start the old build on a DB it will refuse.
- For step 1, the hub writes `run/boot.json { pid, step, at }` at every boot step (also 1a, per migration file). "Booting" = that PID is alive.
- L13 gets a second bad build: "the second of two migrations fails".

**HA5-4 — Both restore paths overwrite the live DB without keeping it, and the go-back can erase real sales by default.** A24 step 5 and A24a delete `-wal` / `-shm` and rename over `hub.sqlite`. Nothing checks what is being replaced, and no copy is kept.
1. **Go-back.** I-3 step 4 fails when `/health` is not `ready` within 120 s, and step 5 defaults to **Yes**. A new build that becomes ready at 130 s (long replay after an engine version bump, slow disk), or one that served for a while and then crashed, has orders, payments and invoices in the DB. `--pre-migrate` drops all of them, and A24a writes no `restored.json`, so there is no fiscal hold either: the next sale reuses an `invoice_ref` already sent. P2's A17 has the guard ("only if no event other than `HubStarted` / `ClockAlarm`"); Part P's path, which a person clicks through at 4 am, has none.
2. **Full restore.** On a PC that is already a hub (the wrong branch, or the same branch with newer data because someone restored on the old PC "to be safe"), A24 replaces it silently. A24d warns in a runbook only.

**Fix:**
- Before replacing anything, the CLI renames the old set to `data_dir\replaced-<ts>\hub.sqlite{,-wal,-shm}`. Keep the newest 2. A wrong restore is then always reversible.
- A24a reads the current DB first: any event other than `HubStarted` / `ClockAlarm` with `seq` above the backup's `MAX(seq)` → refuse, `RESTORE_NEWER_DATA` with the count and the last time; `--force` then also writes `restored.json` (full hold and number jump).
- A24 refuses when this PC's DB has a different `branch_id` or a higher `MAX(seq)` for the same branch, unless the person types the count it shows.
- I-3 step 5 reads `/health` once more just before going back, and defaults to **No** when the new build has answered `ready` at any time.

**HA5-5 — The restore can run beside a live hub, and "abort" can leave a restored hub with no hold.**
1. **The port is not proof that the hub is off.** A24 step 1 checks only whether the port answers. A provisioned hub opens `hub.sqlite` at step 1 and listens at step 7 (`lib/boot.ts:129, 250`), and between crash restarts nothing listens. The marker that stops the launcher is written only at step 4, after the decrypt and `integrity_check` (seconds to longer, by DB size), so a hub can start in between. On Linux the rename then succeeds under an open database: the old hub keeps writing to the unlinked file. On Windows it should fail on the open file (pilot).
2. **The marker that carries the hold is written last.** DB at step 5, identity at step 6, `restored.json` at step 8. §3.6a lets RB-7 "abort" by deleting `restore-in-progress`. After step 6 and before step 8 that starts a restored DB, with its identity, and **no** `HubRestored`, no `restore_hold`, no number jump: exactly HA4-10. After step 5 and before step 6 it starts the branch's DB in setup mode.

**Fix:** order = write `restore-in-progress` first (it holds `backup_max_seq`, `backup_at`, the mode and the step reached) → stop the service through the service manager and wait for the launcher and hub PIDs (HA5-11) → decrypt, check → replace (HA5-4) → config → bootstrap → `restored.json` → remove the marker. `pos-hub restore --abort` replaces the manual delete: before the replace it only cleans up; after it, it puts `replaced-<ts>` and the old config back, or refuses. The first boot also treats `HubRestored` as due when the marker says a full restore replaced the DB. T14: cut **and** abort after each step.

**HA5-6 — The fiscal hold and the +10 000 jump still let an `invoice_ref` repeat (U9 as written).** There are three places that take `MAX(number) + 1`: `billing/commands/close-split.ts:402` (sale), `return-items.ts:351` and `reopen-bill.ts:140` (credit).
1. **Credits are not held.** A24b and B-1 refuse "payments". A return or a reopen on a restored bill issues a **credit** invoice (`…C000008`) during the hold. They are manager approvals, not payments (`return-items.ts:370`, `reopen-bill.ts:273`). It takes a number the lost day may have used.
2. **The same backup restored twice gives the same numbers.** Backup max 5 000 → first restore continues at 15 000. That PC fails, or the restore is redone, before the next nightly: the same file gives 15 000 again, and those refs are already with the tax authority. `MAX(number)` cannot see either lost window.
3. **The jump can be lost from a backup.** If B-1 is built as "`MAX(number)` over `invoices`", a backup taken after Confirm but before the first new invoice still has the old `MAX`. The next restore jumps to the same place.
4. **Confirm is not safe to repeat.** A24c commits the jump in the DB, then removes `restore_hold` from `config.json`, a second store. A cut between them → the hold is back → Confirm jumps another 10 000. Harmless for uniqueness, but unexplained for an auditor.
5. **05 says the opposite.** B13: numbers are "gap-free" per series (05 `:1795`, `0023_billing.sql:83`). Row B-1 does not change B13. `z_no` is also `MAX + 1` (`day-close.ts:450`): a restored hub issues a second Z with a number already printed. Not fiscal here, but 05 must say it is accepted.

**Fix (U9 itself stands):**
- The hold refuses every command **and** every approval `apply` that issues an invoice of either series. One shared `nextInvoiceNumber(tx, series)` in 05 replaces the three queries and throws `RESTORE_HOLD`, so no path can be forgotten.
- 05 stores the floor per series in its projection; next = `max(MAX(number), floor) + 1`; the jump sets floor = `max(MAX(number), floor) + 9 999`, so that the next number is `+ 10 000`.
- On Confirm the admin types the highest sale and credit number found on paper after `backup_at` (or "none found"); the jump starts from the larger of that and the DB's. This closes case 2.
- Right after Confirm the hub makes a backup pair, so the newest file holds the new floor.
- The hold is derived from the DB: `HubRestored` with no later number-advance event. The `restore_hold` config flag goes away, and Confirm with no hold → `409`, no jump.
- B-1 names B13 (gaps after a restore, with the event as the explanation) and `z_no`. T15r gets cases 1–4.

**HA5-7 — The owner-view reset is a button on the hub, not in the cloud admin.** A24c, §4.3 O-1 and RB-7 ask the developer to "reset the branch's owner view in the cloud admin … no code change". There is no such admin action. The reset is `POST /admin/owner-sync/reset` **on the hub** (`owner-view/sync.ts:90`), which calls the cloud with the branch key (`apps/cloud/src/modules/owner-view/reset.ts:11–20`) and stores the new generation in `owner_sync_state`. Bumping the generation only in the cloud makes it worse: the hub's generation is then lower, `ingest.ts:149` answers `reset_required`, and only the hub's own button gets out. The repo's runbook already says it right (`docs/runbooks/owner-sync.md:12–18`). One more gap: `reset_required` by `hub_seq` fires only while the restored hub is behind the cloud (`ingest.ts:152`). A restored hub that works offline until its `seq` passes the old maximum never triggers it, so the reset cannot wait for the message.
**Fix:** Confirm (A24c) also runs the existing `ownerSync(app).reset({ reason: 'admin', … })`. Offline → the admin home keeps "Owner sync: reset needed after the restore" and retries. The call is async, so it runs after the writer transaction, and its failure never blocks the hold's release. It also needs `close-business-day` (`sync.ts:83`), while A24c asks for `manage-devices`: say which one Confirm uses. RB-7 links `owner-sync.md`. O-1 becomes "calls 07's hub reset". T15r: stub cloud receives one reset.

**HA5-8 — When the hub's clock is *ahead*, A31 restarts the hub all night.** A31: hub clock off by ≥ 60 s while the OS clock is right → exit `3` at the next quiet moment; "the new boot reads the corrected OS clock". True only when the hub is behind. The boot clock is `max(wall, lastRecordedAt + 1)` (`lib/clock.ts:18`). If events were stamped ahead, every new boot starts ahead again. Run with events 5 h ahead: after restarts 1, 2, 3 the hub is off by 298.5, 298.0, 297.5 minutes, with a `ClockAlarm` each time. The config poll runs every 60 s (`CONFIG_POLL_INTERVAL_MS`) and a closed day is always quiet after 30 min, so the hub restarts about every minute or two until real time catches up: 5 hours, or for ever with a wrong year. It also interrupts the nightly backup each time.
How it happens: Windows keeps the RTC in **local** time by default, while Foundation §5.8's checklist sets the BIOS clock to **UTC** and the hub's own checklist (§7.7) only says "RTC battery checked". An offline first boot can be hours off in either direction.
**Fix:** restart only when it can help: OS clock right **and** `lastRecordedAt ≤ OS now`. Hub ahead by its own log → no restart; red "the hub's clock is <n> ahead; it corrects itself at <time>", and for more than, say, 12 h "call support" (a person decides; the event log is never rewritten). At most one clock restart per boot cause: write `run/clock-restart` and do not repeat within 6 h. §7.7: "Windows hub: BIOS clock = local time" (or set `RealTimeIsUniversal`, one of the two, written down). T17 and L7 get the "ahead" case; today both test only "behind".

**HA5-9 — The pre-shutdown fix of HA4-7 (a) uses a setting WinSW 2.12.0 does not have.** §6.4 pins WinSW 2.12.0 and sets `preshutdown true`, `preshutdownTimeout 30 sec`. Those elements are documented for the 3.x line. The 2.12.0 document (`doc/xmlConfigFile.md`) does not have them, and neither does the service class: it sets `CanShutdown = true` and stops the child in `OnShutdown` (`WrapperService.cs:60, 206`). So the XML would be ignored, the stop stays inside the ordinary shutdown time, and §7.4's "Pre-shutdown 30 s" is not true. S2 would find this on the box, with no plan B in the spec. The default stop order makes it worse: hub first, then launcher, each with its own `stoptimeout`.
**Fix:** decide now; S2 measures:
- (a) keep 2.12.0 and have I-2 set `HKLM\SYSTEM\CurrentControlSet\Control\WaitToKillServiceTimeout` = `30000` (must-succeed list; uninstall restores the old value); or
- (b) pin a WinSW 3.x pre-release, which has the option, and accept a pre-release on the pilot; or
- (c) bring L-11's own wrapper forward.

Recommended (a): stable binary, one registry value. Remove the two elements from §6.4, fix §7.4 and the HA4-7 row in §12.5. L5a stays the proof.

## Minor

**HA5-10 — A stop during boot is not seen until boot is over.** A5: a stop sets a flag that `boot()` checks between steps. The steps are synchronous, and `await runStep()` (`lib/boot.ts:346–348`) yields only to microtasks. IPC messages, `disconnect` and signals arrive as event-loop tasks. Run with five 300 ms steps and a stop sent in step 1: the flag was still false after step 5, and both the IPC message and SIGTERM arrived only at the first real wait. In the hub that is `app.listen`, after replay and projection catch-up. It is also a step backwards on Linux: today's default SIGTERM ends a booting hub at once. The 25 s kill saves it, and the DB is safe (WAL + FULL), but T5's "stop during boot step 3 → exit 0, no listen" fails as designed.
**Fix:** `await new Promise(setImmediate)` before each flag check, and between migration files. Say that one long step cannot be interrupted and ends in the launcher's kill. T5 sends a real IPC message to a child process, not a flag through a fake host.

**HA5-11 — For a short time two hubs can still run (HA4-6, partly closed).** The launcher dies → the orphan gets `disconnect`, while WinSW starts a new launcher after 2 s. The new one spawns at once and checks nothing. Normally the orphan is gone by then. It is not when it is **booting** (HA5-10: it sees nothing until `listen`; both processes may be migrating the same DB) or when `stop()` is slow: the 25 s limit lived in the launcher that died. §7.4 says "no second hub beside an orphan". I-3 step 2 also waits for PIDs "in `run/ready` / `run/launcher.json`", but `run/ready` is absent during boot (A6a step 4) and A6d gives `launcher.json` no PID.
**Fix:** the launcher writes `run/child.json { launcher_pid, pid, started_at }` right after each spawn. `run` first waits up to 30 s for a live old PID (checked against the executable path, PIDs are reused), then kills it. The hub arms its own 25 s hard exit when a stop begins. I-3, A24 and HA5-3 use the same file.

**HA5-12 — The backup check blocks the hub, and the catch-up runs in the working day.** A20 runs `PRAGMA integrity_check` through better-sqlite3, which is synchronous. On a 611 MB events table it blocked the process for 3.4 s here, on a warm cache, with no printing or ticks in that time; a mini PC reading a cold file will take longer, and it runs once per destination. At `maintenance_hour` nobody notices. But a restaurant that switches the PC off at night always gets the A22a catch-up, "when idle 5 min", i.e. in a gap between orders while the kitchen is cooking.
**Fix:** run the decrypt + check in a child process (`hub.mjs verify-backup <file>`; bundled the same way). Decrypt and check each destination's file, or check one fully and compare the SHA-256 of the other. The catch-up waits for `quiet.ok`, and only after 48 h falls back to idle 30 min.

**HA5-13 — A bad backup can replace a good one of the same day, and "verified" is unclear after a restore.** (a) Names are per date. `encryptFile` renames onto the final name (`lib/crypto-file.ts:22`) before A20 verifies. A second run on the same date (catch-up, after Confirm, after a power cut) overwrites the good pair with an unverified one. (b) The DB file and the config file are two renames: a cut between them leaves a pair from two runs. (c) "Verified = has a `BackupCompleted`" is read from the DB, but the event for a backup is written after the copy, so a restored hub does not know the very files on its stick. Are they deleted, kept, or not counted?
**Fix:** write both files under `.new`, verify, then rename config first and DB last (a DB file implies its config). Pruning counts only files it can match to an event and **never deletes a file with no event**, except beyond 30 files. T13 gets "same date twice, the second fails verify → the first survives".

**HA5-14 — T0 and the packaging recipe do not fit the rules around them.**
1. T0 runs `package-hub.mjs linux --build 1`, while A10 requires `n` = `deploy/BUILD`, a clean tree and a number above the last tag. T0 refuses itself.
2. `package-hub.mjs` downloads Node from nodejs.org. T0 is in the normal gate, and the gate also runs in cloud sessions (CLAUDE.md), where nodejs.org is blocked (403 from this one).
3. T0 passes with **no client builds at all**. In the prototype a hub with an empty `client/dist` reached `ready` with `/staff/` 404; the missing folder is only logged (`lib/client-dist.ts:104–112`).
4. `prebuild-install` does not apply: `better-sqlite3` 13.0.3 ships every platform's binary inside its npm package (`prebuilds/win32-x64.node`, `linux-x64.node`). `@node-rs/argon2` needs its platform package too (`@node-rs/argon2-win32-x64-msvc`), which A7 does not list.

**Fix:** `--test` mode in `package-hub.mjs` (build number 1, dirty tree allowed, the running Node binary copied instead of downloaded; `launcher install` of a test package only with `--allow-test`). T0 adds `/staff/`, `/kds/` and one `/admin/…` entry = 200 on a provisioned throwaway config. The packager fails when a build folder, a native or a migration is missing. §6.2 and A7: copy the one prebuild needed; list the argon2 platform package; pin both by lockfile integrity.

**HA5-15 — §4.3 misses four changes to approved specs.** A module spec cannot override them in silence (CLAUDE.md).
- **HPA M13, §6.4 step 8, test 15** say provisioning ends with `exit(0)` and systemd `Restart=always`. H-5 makes it `exit(3)`.
- **03a §3.12 / AD-33** fix the stop as `process.once('SIGTERM')`, registered after boot. A5 changes both.
- **HPA §3.10 writers table** gives `provisioned.*` and `backup_encryption_key` to `/setup/provision` **only** (`:1002`). A24 step 6 is a second writer. H-2 covers the bootstrap, not this.
- **HPA M21 / Foundation D53**: the file names, the second destination and "verify ≥" differ from Foundation's `pos-….sqlite`, USB only, "matches". F-2 says only "D53 built by 10".

**Fix:** add rows H-3 (M13, §3.10 writers), A-1 (03a), and widen F-2.

**HA5-16 — U10's one rule shuts guests out of the status page.** I-2 opens `http_port` **and** `public_status.port` with `remoteip=localsubnet`. HPA §7.13 puts guests on their **own** subnet, routed to the hub on the public port only. From the hub's side those are not local addresses, so the firewall drops them and the order-status page is dead as soon as it is switched on. The rule is also written once, at install, when `public_status` is off, so the port would not be open at all. (The feature is not built yet: no `public_status` in `config/schema.ts`.)
**Fix:** U10 stands for the staff port. The public port gets its own rule, `remoteip` = the `guest_network_cidrs` plus the local subnet, written by whatever switches the feature on. Until then: one line in §6.4 "staff port only; the public port's rule comes with HPA M97". Delete the rule by name before adding it, or every upgrade adds a copy.

**HA5-17 — The opening hours (U11) do not reach the hub's own night jobs.** The page sets Windows active hours only; `maintenance_hour` is seeded as 4 (A9). A branch that closes at 05:00, or opens for sehri, gets its backup, retention sweep and clock restart window during service, while the installer has just been told the hours. Also unsaid: active hours are whole hours, so opening at 12:30 / closing at 01:30 must round outwards.
**Fix:** the seed's `maintenance_hour` = 4 if 04:00–05:00 is closed, else the first full closed hour. "Change settings" updates both (so A9's "never rewritten" gets this one exception, written through `launcher install`'s config writer, service stopped). Round outwards. T24 covers it.

**HA5-18 — `min_client_version` is frozen at the first install.** A9 seeds it from the first package; "an existing `config.json` is never rewritten by an installer". The guard reads the config (`auth/guards.ts:161`). So a later hub build that breaks old tablet pages can never ask them to update.
**Fix:** the hub uses `max(config, manifest)`: the bundle has the value built in (A7a already carries it). The config field stays as a manual floor.

**HA5-19 — There is no `pos-hub` command, and on Windows no way back in for a locked-out admin.** A24, RB-7 and I-3 step 5 run `pos-hub restore …`. Neither installer puts such a command anywhere, no rule says which build's `hub.mjs` it runs, and `POS_HUB_HOME` / `POS_HUB_CONFIG` are set only for the service. Then:
- `issue-admin-bootstrap` (M72) must run as the hub service user and checks the uid (`issue-admin-bootstrap.ts:31`). Nobody can log on as `NT SERVICE\PosHub`, and `Host` (A1) has no member for the check.
- A24 step 7's link uses the **old** `advertised_host`. Until the DHCP reservation is moved, that address is not this PC, and the link lives 30 min. M45 allows `localhost`.
- `--key` on the command line stays in the shell history.
- A3e lists a `print-key-card` subcommand that no rule describes; A23 is an admin route.

**Fix:** a small `pos-hub.cmd` (Program Files) and `/usr/bin/pos-hub` that set the environment and run the launcher's `cli` mode (A6b picks the build). On Windows `issue-admin-bootstrap` runs as Administrator (`host.isHubOperator()`; in H-2's M72 text). The CLI prints the `localhost` link first. The key is prompted, `--key-file` for tests. Drop `print-key-card` from A3e.

**HA5-20 — A31 is silent when the clock is very wrong, and the A6c wait ignores a stop.** (a) With an OS clock outside the certificate's dates, HTTPS to the cloud fails, `fetchConfig` returns `offline` (`sync/config-client.ts:41`), and there is no `Date` header: the check that should be red stays empty. (b) The "hub clock differs from the OS clock" half needs no cloud at all, but A31 runs it only on a poll. (c) During the 120 s wait there is no child; A6a step 3 does not say what a stop does then.
**Fix:** a TLS date error (`CERT_NOT_YET_VALID`, `CERT_HAS_EXPIRED`) → red "Windows time is probably wrong". Compare `branchNow()` with the OS clock on every 10-min host check. Stop during the wait → exit `0` at once. T8, T17.

**HA5-21 — "Key card printed" can be true when nothing is on paper.** A23 counts a success as "no failure" from the direct send. A printer that answers no status gives `printed: true, status: 'unknown'` (`print/routes.ts:90–93`), also when it is out of paper. The admin home stops warning, and the only way to open the backups may not exist. (The text also says "status before and after, as the test print does"; the test print reads only after.)
**Fix:** after the print the screen asks for the last 4 characters **from the card**; only a match sets `key_card_printed_at`. This also proves the print is readable. Add a check group to the key so a typing error is found before a decrypt. T23.

**HA5-22 — The seed config is written outside the durable path.** HA4-4's point was that Inno and bash cannot write durably; `launcher install` does "every install write". A9 still has the installers write `config.json` "atomically". A cut can leave an empty or half file, which is "existing", so the next run never repairs it, and the hub exits `1` for ever (`config/load.ts:14–17`).
**Fix:** `launcher install --seed '<json>'` writes it with the same temp + fsync + rename. "Missing" = absent, **or** unparseable with no `provisioned` block; an unparseable file is moved to `config.json.bad`. A24 step 6 already needs the same function.

## Nit

**HA5-23** — The spec is not self-contained. §3.5, §5, §6P2, §10.1a and §10.3 say "as v0.4.2", but v0.4.2 was replaced, not kept beside v0.5 as every other spec's versions are; it is only in git history (`9b5cbea^`). Run 4's header links to the missing file too. Restore `10_Hub_Appliance_Spec_v0.4.2.md`, or carry the P2 text in full.

**HA5-24** — `config/schema.ts` is a plain `z.object`, which drops unknown fields, and every writer saves the parsed object (`provision.ts:117`, `confirm-task.ts:33–40`). `key_card_printed_at`, `restore_hold` and `public_status` survive only once they are in the schema: add it to §6.1's call sites. A19 and A24 also rely on "boot step 0 makes a new `status_link_key`" (M100), which is not built, and the restored config leaves out `auth.*`, `maintenance_hour` and the rest of `public_status`. Say these return to defaults.

**HA5-25** — Linux: Node has no `syncfs`, and the launcher may import only Node builtins (A6a); use `sync -f <path>`. `/etc/pos-hub` itself must be writable by `poshub`, because the config is replaced by temp + rename in that folder (`config/write.ts:10–23`); A8 gives only the file's owner.

**HA5-26** — A backup from a Linux hub with USB printers, restored on Windows, brings `connection: 'usb'` rows. The print worker still forks the USB child for them (`print/worker.ts:274`), which the Windows folder does not ship (A7). A3b blocks only `SavePrinter`. On Windows such a printer = failed, with no fork and a red `printers_reachable`.

**HA5-27** — §8 gives the cashier nothing for `RESTORE_HOLD`. The desk needs one plain sentence (English + Urdu) telling them to call the manager, not an error code. A4's exit `4` also needs a typed error class to catch: `db/migrate.ts:39` throws a bare `Error`.

---

## Run-4 fixes, checked one by one

| Run 4 | Result | Open part |
|---|---|---|
| HA4-1 Blocker | **Closed** (prototype started) | T0's own gaps: HA5-14 |
| HA4-2 | Closed | Seed write durability: HA5-22 |
| HA4-3 | Partly | Numbers and refusal are right; the refusal blocks a reinstall: HA5-1 |
| HA4-4 | Partly | Durable path yes; not re-runnable HA5-1; A6g can pick the rejected build HA5-2 |
| HA4-5 | Partly | Post-check yes; the go-back decision and its data safety: HA5-2, HA5-3, HA5-4 |
| HA4-6 | Partly | `disconnect` yes; overlap during boot or a slow stop: HA5-11 |
| HA4-7 | **Not closed** | (a) option absent in WinSW 2.12.0: HA5-9; (b) the flag is never seen during boot: HA5-10 |
| HA4-8 | Partly | Right when behind; a restart loop when ahead: HA5-8; HA5-20 |
| HA4-9 | Closed | Missing rows HA5-15; proof of the card HA5-21 |
| HA4-10 | Partly | Credits, second restore, abort: HA5-5, HA5-6; reset in the wrong place: HA5-7 |
| HA4-11 | Closed | Guest port: HA5-16 |
| HA4-12, HA4-13 | Closed | Plan confirmed in better-sqlite3 |
| HA4-14 | Partly | Not through `--activate` or an installer downgrade: HA5-1, HA5-2 |
| HA4-15 | Partly | Blocking check, same-date overwrite: HA5-12, HA5-13 |
| HA4-16 | Closed | `maintenance_hour` vs opening hours: HA5-17 |
| HA4-17 | Partly | Marker order, running hub, abort: HA5-5 |
| HA4-18 | Closed | Folder owner: HA5-25 |
| HA4-19 | Closed | — |
| HA4-20 | Closed | Rounding: HA5-17 |
| HA4-21 | Partly | (a) no `bootStep` log line: HA5-3; (b) PIDs not recorded: HA5-11; (c) closed |
| HA4-22 to HA4-27 | Closed | HA4-25: the uid check has no `Host` member: HA5-19 |

## Walks

| Walk | Result |
|---|---|
| Packaged folder, first start | Works: prototype reached `setup` and `ready`. T0 would miss absent client builds (HA5-14). |
| Fresh install | Works if not interrupted. Interrupted after `current.json` → cannot be finished (HA5-1); half-written seed (HA5-22). |
| Power cut: each `launcher install` step | Before the rename: clean. After it: the running system is safe, but the install cannot be repeated (HA5-1). |
| Power cut: backup | Plaintext swept (A20a). A same-day rerun can replace a good pair (HA5-13). |
| Power cut: restore | Held by the marker. Abort after step 6 loses the hold (HA5-5). |
| Broken build, go back | Works when it dies at import. With a failed second migration it returns to the broken build (HA5-2, HA5-3). A slow but healthy build can lose sales (HA5-4). |
| Lost `current.json` | Right, except after a go-back (HA5-2). |
| DB ahead of the build | A6g works for a lost rename. After a go-back it picks the rejected build (HA5-2). |
| Restore on a second PC | Hold and jump work once, for sales only (HA5-6). Owner view stays stopped (HA5-7). Link points at the old address (HA5-19). |
| Windows service stop | Works: WinSW sends Ctrl+C to the hub first, and A5 listens. During boot the stop waits for the kill (HA5-10). |
| Windows shutdown / Update restart | No pre-shutdown in 2.12.0 (HA5-9). Data safe (synchronous snapshot, WAL + FULL). |
| Dead launcher | Hub stops by `disconnect`; overlap only in boot or a slow stop (HA5-11). |
| Late clock fix | Hub behind: one restart, right. Hub ahead: restarts all night (HA5-8). |

## Needs the pilot hardware

A laptop or CI cannot settle these. Answered since run 4 from the WinSW 2.12.0 source or docs, so S2 only confirms: stop order, Ctrl+C to children, the repeating restart action, and the missing pre-shutdown option.
1. How long Windows 11 waits for the service on Restart and on a Windows Update restart, with `WaitToKillServiceTimeout` at 30 s (HA5-9, L5a).
2. Whether an NTFS rename and file data survive a pulled plug, with and without `Write-VolumeCache` (A6f); the same for the `POSBACKUP` stick.
3. Whether WinSW 2.12.0 installs a service as `NT SERVICE\PosHub` at all: its docs name only LocalSystem, LocalService, NetworkService, user and gMSA accounts. Then bind, write, the host-check queries and the stick under it.
4. Whether Defender or another antivirus holds files in `app\<version>.partial\` long enough to fail the folder rename (add a retry of about 10 s; the exclusion covers only `data\` and `backups\`, and comes later).
5. Whether the Windows natives packaged on Linux load under the service account (S3).
6. Whether renaming over an open `hub.sqlite` fails on Windows (HA5-5).
7. How long Windows Time takes to step a wrong clock; whether the BIOS keeps local time after a battery change (HA5-8).
8. When the DHCP lease arrives after service start; how Windows classifies the network after a router reset (L15).
9. Whether Windows Update honours the installer's active hours (L4).
10. Boot ≤ 90 s with PowerShell host checks (L2); `integrity_check` time on the mini PC with a year-sized DB (HA5-12).
11. Whether the pilot printers answer a status read, and print a QR the owner's phone can read (HA5-21, L6).

## Summary of fixes by place

| Place | Findings |
|---|---|
| A6f, A6b, A6g, `--activate`, T9, L12, L13 | HA5-1, HA5-2 |
| I-3 steps 1, 2, 5; new `db-version`, `run/boot.json`, `run/child.json` | HA5-3, HA5-4, HA5-11 |
| A24, A24a, `--abort`, T14 | HA5-4, HA5-5, HA5-19 |
| A24b, A24c, B-1 (05: B13, `nextInvoiceNumber`), O-1, T15r | HA5-6, HA5-7, HA5-27 |
| A31, A6c, §7.7, T8, T17, L7 | HA5-8, HA5-20 |
| §6.4 XML, I-2, §7.4, S2 | HA5-9, HA5-16, HA5-17, HA5-22 |
| A5, `lib/boot.ts`, T5 | HA5-10 |
| A19–A22a, T13 | HA5-12, HA5-13 |
| §6.2, A7, A10, T0 | HA5-14 |
| §4.3 new rows | HA5-15 |
| A9, config schema | HA5-18, HA5-22, HA5-24 |
| A23, T23 | HA5-21 |
| P2 text, Linux, USB rows | HA5-23, HA5-25, HA5-26 |
