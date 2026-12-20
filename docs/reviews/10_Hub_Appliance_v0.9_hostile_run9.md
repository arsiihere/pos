# 10 Hub Appliance v0.9 — hostile review, run 9

- Spec: `docs/specs/10_Hub_Appliance_Spec_v0.9.md` (branch `spec/hub-appliance`, `c40500a`). `:n` without a file name = a line of that spec.
- Against: decision record `docs/design/deploy/hub-appliance-decision.md`; run 8 finding by finding (runs 1–7 through its table); the rules of Foundation v1.20 (§5.8, §5.10), 00 HPA v1.21 (§3.10, M58, M72), 03a v1.2.24, 03c v1.0.36, 05 v1.0.96 (B13, §3.15) and 09 v0.12 that v0.9 touches; `docs/runbooks/owner-sync.md`; code at `c40500a`: `apps/hub/src/{main,lib/*,db/*,config/*,setup/*,auth/*,app-update/*,billing/*,engine-host/*,projections/registry,owner-view/*}`, `apps/cloud/src/modules/owner-view/{ingest,reset}.ts`, `packages/events/src/codecs.ts`.
- Method: fresh session. Run 8's prototypes are not in the repo, so they were written again from the v0.9 text (throwaway, nothing committed):
  1. **Restore** (A24, A24-J, A24-0, S1–S8 + S7a, A24a, A24b, A24u, A24c, A6i) on the repo's own `openDb`, `openReadOnly`, `runMigrations` (the real 45 migrations), `encryptFile` / `decryptFile`, `loadHubConfig`. Each command is its own process; a cut is a real `SIGKILL`. 16 cuts (before S1 to after the journal is removed, one inside the hub's first boot) × run again / `--abort` × pair on four PCs (clean, killed hub with a live `-wal`, no DB, damaged DB) and `--pre-migrate --force` on two = 192 cases.
  2. **Operator lock**: two windows in one order with `restore`, `--abort` and `--undo` in the second; the first window killed while it waits; a stale lock taken over by two windows at once; the go-back with the lock held by the installer.
  3. **Lost config**: missing, 0 bytes, reseeded after a restore; then `--abort` and `--undo`.
  4. **Go-back** (I-3 steps 0–5, A6e, A6f, A6g) with the real `makePreMigrateBackup`: 11 → 12 (migrates 45 → 47, fails) → 13 (47 → 48, fails) → 11; 15 cuts in g–j and inside h.
  5. **Clock**: A31's plan at closing as a minute-by-minute simulation over 20 days.
  6. The real `boot()` to step 8, with the real `runIssueAdminBootstrap` beside the running hub.
- Owner decisions U8–U11 are settled; Q9 (`--undo`) is taken as the default. Findings touch only the rules built on them.
- Stubbed: the service manager, the launcher (its rules in a script), the key's check group, the typed answers, `HubRestored` and invoices (raw event rows; the number rule is 05 B13's `MAX + 1` plus row B-1's floor and hold), "not ready in 180 s".
- Not done: nothing ran on Windows or under systemd. The launcher's cloud check (A6c), ACLs, the firewall, the installer pages, `apk\` and pruning (A24-P) were read, not run. The repo's gate was not run (no code changed). A `SIGKILL` does not prove what a disk keeps after a power loss.

**Checked and not a finding:**
- **The data-folder design still holds.** In all 96 "run again" cases the end is one `HubRestored` in the live set, a started service and no journal. After `--abort` at each of the 15 cuts before the journal is removed, `config.json` is byte-identical. The old live `hub.sqlite` was written by no restore command (after an abort only the started hub writes to it). On the PC with a damaged DB the hub stays down after `--abort`, as it was before.
- **11 → 12 → 13 → 11 ends right** (HA8-1): 11 stays on disk, the file chosen is `pre-migrate-45-47`, the next invoice is right. All 15 cuts in g–j and inside h end on 11 when the installer runs again. This holds only with the lock left out (HA9-1).
- Restoring with the old build while the failed build changed `admin_bootstrap_tokens` works (HA8-2).
- Two windows: the second is refused with `OPERATOR_BUSY`, whatever the command; after the first is killed, run again and `--abort` both work (HA8-3).
- A lost config after an earlier restore: the newer folder is shown first and "use this folder" loses nothing in the simple case (HA8-4).
- A staged DB emptied after S7 is caught by S7a and staged again (HA8-14).
- The real bootstrap command works beside a running hub, and the hub's next event gets the right `seq`.
- Clock: 5 h ahead with 11 h closed → one restart the first night. The support step works at 5 h with 4 h closed, and at 11.5 h (opening 81 and 51 minutes late).

**Verdict: REQUEST CHANGES** — 0 Blocker / 4 Major / 9 Minor / 1 Nit.

The Majors are all in text that is new in v0.9: the lock, S7a, `--undo`, and "use this folder instead". None needs a redesign. Two of them give the same invoice numbers twice, one deletes a live folder, and one stops every go-back.

---

## Major

**HA9-1 — The operator lock stops every go-back.** A6i gives the lock to "`restore` (every mode), `launcher install`, `launcher activate` **and the installer's go-back**", and a live lock means refuse `OPERATOR_BUSY` (`:145`). But the go-back itself calls `restore --pre-migrate` in step h (`:342`) and `launcher activate` in step i (`:343`). Both find the installer's live lock. Run, build 12 broken after migrating:

| Step | Result |
|---|---|
| h, `restore --pre-migrate` with build 11 | `OPERATOR_BUSY`, exit 2 |
| "the installer aborts that restore (A24b)" | `OPERATOR_BUSY`, exit 2 |
| `phase: 'installing'`, start the service | 12 fails again. **Hub down**; each new try ends the same way |

There is a second contradiction in the same step, with no lock involved. h says the installer aborts the restore and **then** sets `upgrade.json` back to `installing` (`:342`). A24b says `--abort` refuses while the phase is `going_back` (`:240`), and no rule says how the installer may do it. Run: refused; the journal stays, so `install` and `activate` refuse too.
**Fix:**
- One holder, passed on: the installer takes the lock and gives its random id to the commands it starts (`--lock <id>`); a command with the right id neither takes nor removes it.
- h on failure: a named installer mode (`restore --abort --from-installer <lock id>`), allowed only with that id; then `phase: 'installing'`; then start.
- T14, T25: the whole go-back, and h failing, **with the lock held by the installer**.

**HA9-2 — "Run again" after the first boot deletes the restored folder, with the sales in it.** S7a wants "`restored.json` readable", otherwise `switch_back` and stage again (`:233`). But the hub **deletes** `restored.json` at its first boot (A24c, `:244`), and that boot happens inside S8, while the journal is still there (`:234`). So S7a fails on every continue after the hub got past boot step 4. These are the cases where the spec says "run again (continues at S8)": not `ready` in 180 s, or a cut between the start and the removal of the journal.

In phase `finishing` the launcher keeps spawning the hub (`:120`), so the restaurant can work for days before someone runs the command again. Run:
1. Restore; the hub needs more than 180 s; the command ends with "run again". The hub becomes ready. An admin confirms; 25 sales, up to invoice 10 145.
2. The same command again → S7a fails → the old config is written back → S6 deletes `staged_dir`. A6i does not stop it, because the config no longer names that folder → **the 25 sales are gone**, and the live set has invoice 100 as its highest.

With a pair, S4 first shows the folder and asks for its event count. The person has just been told that counted events stay in their folder, but this one is deleted. With `--pre-migrate` (RB-6, RB-7) there is **no question at all**: the same run lost the 25 sales silently. Also, a continue skips S2 (`:228`), so S7a copies the DB files while the hub may be writing them; a torn copy fails the check in the same way.
**Fix:**
- S7a only when the phase is not `finishing`, or `restored.json` **or** a `HubRestored` with this `restore_id` is in the DB. In phase `finishing` never `switch_back` by itself: check `ready`, print a link, remove the journal.
- A folder in which a hub has booted (it has a `HubRestored` with its `restore_id`) is never deleted by `restore`; staging again uses a **new** id.
- T14: cuts after boot step 4 and after `ready`, with sales in between, in both modes.

**HA9-3 — `--undo` gives invoice numbers twice, and after a go-back it leaves a hub that cannot start.** A24u (`:241`) counts the newer events, asks for the count, and writes the old config back. It sets no hold and no floor, looks at no DB version, and does not exclude a go-back (S6 writes `previous-config.json` in both modes). Run:

| Case | Result |
|---|---|
| Restore with `hold: false`; sales 121–125; `--undo` (count typed); next sales | **121–125 again** |
| `--abort` in phase `finishing`, after sales 121–125 | Nothing is asked at all; then **121–125 again** |
| Go-back 12 → 11 finished; 3 sales; `--undo` | Config names the folder at version 47, build is 11 → exit `4`, 12 is `REJECTED` → `no_build_for_db`. **Hub down** |
| Restore with a 0-byte config finished and working; `--undo` | The damaged bytes are written back (`:224`, `:239`) → "malformed config". **Hub down** |

The first two break U9. `invoice_ref` is also the fiscal idempotency key (`billing/fiscal/worker.ts:301`), so the tax office can take a new sale for one it already has. After a confirmed pair restore the repeat comes only about 10 000 invoices later, but it comes.

The owner app also stops: the cloud has the generation of the later reset, the old DB an older one, so it answers `reset_required` (`owner-view/ingest.ts:149`). A24e2 sees nothing due, because the old DB has no `HubRestored`.
**Fix:**
- Before the switch, both `--undo` and `--abort` (`switch_back`) check the target: its config can be read; its DB version ≤ the running build's `migrations_count`; else refuse and change nothing. After a go-back, `--undo` refuses ("install the new version instead").
- If the folder that is left has had a boot, write a `restored.json` into the target: `{ restore_id: <new>, mode: 'undo', hold: <any invoice event after its HubRestored>, prior: <its maxima and floors> }`. A24c, the hold, Confirm and the owner-sync reset then work unchanged. `HubRestored.source` gains `'undo'`.
- `--abort` in phase `finishing` asks the same count as `--undo`.
- T14, T15r: these four rows. If the owner drops `--undo` (Q9), the `--abort` row still needs the fix.

**HA9-4 — "Use this folder instead of the backup?" can choose old data, sells without a hold, and has no defined journal.** S4 offers a folder when it has more events "than the one the config names", as "nothing lost", with `hold: false` (`:229`).
1. **Wrong comparison (run).** The live set is damaged (invoices up to 135), last night's backup has 130, and an old folder from an earlier restore has 100. An unreadable live set counts as nothing, so the **old folder** is offered first, before the backup. Yes → 30 invoices less than the backup, no hold, and the next sales are **101, 102, 103 again**. The same comparison is wrong when two folders have different histories: more events does not mean that nothing is lost.
2. **Which folder is `staged_dir`?** The text sends this choice "through S6–S8 without a DB copy". S6 rebuilds and deletes `staged_dir`, `discard` deletes it, and A24-0 and A24b compare it with the config.
   - If the journal names the **chosen** folder: run, cut in S6, then `--abort` → `discard` **deletes the chosen folder**, the newest real data. A6i does not help, because the config does not name it yet.
   - If the journal keeps `data-<id>`: run, cut after S7, then `--abort` → the rule is `discard` and the switch stays. `--abort` undoes nothing and says it did.

**Fix:**
- Offer a folder only when it contains the newest `event_id` of the backup, **and** every other set of the branch is readable and contained in it. Then `hold: false` is right. In all other cases it may be chosen only with `hold: true` and the full `prior`.
- The journal gets its own field `target_dir` with `mode: 'use_folder'`. "Switched" is decided from `target_dir`; no step deletes a `target_dir` that it did not create.
- T14: an older folder with a damaged live set; two histories; a cut at each step, then run again and `--abort`.

---

## Minor

**HA9-5 — A clock plan `tonight` that fails is made again every night.** The plan is "decided once, at closing" (`:264`), but the hub also writes events after closing: the sweeper ends idle sessions (`auth/session-sweeper.ts:48–75`), stamped ahead. Simulated, 12:00–01:00, one sweeper event 4 h after closing:

| Ahead | Plan | Restarts in 20 days | Longest time between backups |
|---|---|---|---|
| 5 h | `tonight`, once | 1 | 24 h |
| 8 h | `tonight`, 19 times | **0** | **48 h** |
| 10 h | `tonight`, 19 times | **0** | **48 h** |

All times stay wrong, and the red text never becomes the support step. v0.8's "or after one night → support" was lost; §7.1 still says "one night at most" (`:393`). HA8-6's and T17's row "10 h with a late sweeper event" is this one. Between boot and the first closing the text also gives no colour or sentence.
**Fix:** a `tonight` that did not restart → the next plan is `support`; store the failed night. Compare with the closed period minus the longest idle time. Say that "closing time" is OS time. Show the red "ahead" text at once, the plan at closing.

**HA9-6 — A cut in `--abort` or in an early end leaves a hub that a reboot does not start.** The service is started first and the journal removed last (`:235`, `:238`, `:239`), but the launcher spawns nothing while a journal exists unless its phase is `finishing` (`:120`). Run: every such start is refused first. It heals after 2 s through the wrapper. Cut between the two steps: refused after each restart and each reboot until a person runs `--abort` again. "The service is started" is then not true.
**Fix:** a last phase (`'done'`) written before the start, in which the launcher spawns; then start, then remove the journal.

**HA9-7 — Details of the lock** (`:145`).
- Two windows that take over the same stale lock can both win: 6 of 40 tries (one deletes the new lock of the other). Fix: take over by an atomic rename of the stale file, then `O_EXCL`.
- "Stale" looks at the PID and the executable only. `run/` survives a power cut, and after a reboot the old PID can belong to the hub or the launcher itself; the lock is then live for ever. Compare the process start time with `started_at`, or store the boot id.
- Inno Setup runs as `…\is-XXXX.tmp\PosHubSetup….tmp` and I-4 as `bash`: neither looks like an "installer binary", so their lock is always stale.
- A lost AnyDesk window that waits for an answer blocks everything while the hub is down. `OPERATOR_BUSY` should give the PID and say "close that window or restart the PC, then run again".
- A24u takes the lock after its question ("Then lock", `:241`); A6i needs it first.

**HA9-8 — A second `--undo`, and the installer with an unfinished abort.**
- Run: two restores; `--undo` cut after the config write; the person types `--undo` again → it reads the now-live folder's `previous-config.json` and goes back **one restore more**. A24u has no rule for a journal that exists. Fix: with a `mode: 'undo'` journal, `--undo` only continues it.
- I-3 step 0 answers every journal with `pos-hub restore` (`:329`). With `phase: 'aborting'` (also from `--undo`) that is refused, and `install` refuses too. Fix: step 0 runs `--abort` for `aborting`, and offers it for `staging` when the person does not have the files.

**HA9-9 — The disk check is too small.** S3 asks for 2 × the DB (`:228`); S4 then copies **every** data folder into `staged_dir.tmp` (`:229`), and A24-P keeps up to 3 or more. Measured with three folders of a 51 MB DB: 196 MB used, 103 MB checked. A full disk in S4 then looks like "a set that cannot be read" and the person is asked to type `DAMAGED` for a healthy set. In step e, `verify-backup` (which decrypts a full copy) runs **before** the free-space check (`:339`), so a full disk says "call support".
**Fix:** check the folders one at a time and delete each copy; need = DB + the largest set, plus a margin; an `ENOSPC` is an early end, never "damaged"; in step e check the space first.

**HA9-10 — The 120 s clock wait is inside two 180 s limits.** With a wrong PC clock the launcher now waits up to 120 s before it spawns (`:131`), also online. I-3 step 4 (`:333`) and S8 (`:234`) give 180 s from the start of the service, so 60 s are left for the migrations. A good build is then "did not start", with **Yes** as the default for going back, and a restore ends with "run again" (HA9-2). A freshly installed PC is the normal place for a wrong clock.
**Fix:** start both limits when `run/child.json` shows the new child, and show "waiting for the PC's clock" before that.

**HA9-11 — A go-back without a file looks only at the migration number.** `user_version` ≤ the old build's → "no file needed". But the old build also cannot read a newer **event** version: `parseEvent` throws (`packages/events/src/codecs.ts:10–12`), at boot step 3 (`engine-host/replay.ts:73`). Run with the real `boot()`: `schema_version 99 is newer than BusinessDayOpened v2` → no boot, and the new build is already `REJECTED`. It needs a build that raised an event version without a migration and that was ready long enough to write one, so Minor.
**Fix:** a rule for releases, checked by `package-hub.mjs`: a new event type or version comes with a migration (an empty one is enough). Or `db-version` also compares the newest versions in `events` with the old build's registry.

**HA9-12 — Lost config: what is left of HA8-4.**
- RB-7 should start with "is there a newer data folder on this PC?"; A24f (`:248`) still starts only with the old disk.
- `--abort` after a missing config reseeds "the folder S4 named live" (`:239`), but S4 calls it "unknown" (`:224`). Run: the hub comes up in **setup** on a DB that has a branch's events. A new registration code there would put a second branch into it. Fix: never reseed over a folder with events; say "run the restore".
- On Linux the file work runs as "the owner of `data_dir`" (`:242`), which only the config names. Fix: the owner of `POS_HUB_HOME`.

**HA9-13 — Tablet app files after a restore on a new PC.** S6 copies `apk\` from the live folder. A new PC has none, while `app_releases` in the backup lists the files. The tablets get a 404 (`app-update/routes.ts:57–62`), and `app-release add` refuses the same version (`app-update/cli.ts:94`). This is the second half of HA8-11's fix, and v0.9 does not have it.
**Fix:** name the missing files in the host checks; let `add` replace a missing file with the same SHA-256.

## Nit

**HA9-14** — Text:
- A24-J (`:223`) lists neither `phase: 'finishing'` nor `mode: 'undo'`.
- A24-0 says with no journal both "new restore" and, for a repeated restore after S8, "nothing is unfinished" (`:224`). Nothing is stored that tells them apart; run: a whole second restore. Compare the inputs with the live folder's last restore, or drop the sentence.
- I-3 step 0 keeps the stored `from` (`:329`), step 2 writes `from` = `current.json` (`:331`). Both readings ended on 11 in the run, but only because the cleanup kept it.
- A24e2 uses `RestoreConfirmed.by` as the actor also after a go-back, where there is none (`:247`): say `null`, which the code accepts (`owner-view/sync.ts:24`).
- S8 with `--no-start` (`:236`): say that the journal is removed at once; step i refuses otherwise.
- `prior` takes "every readable set" (`:229`): say "of this branch".

---

## Run-8 fixes, checked one by one

| Run 8 | Result | Open part |
|---|---|---|
| HA8-1 | **Closed** (run) | `from` written twice: HA9-14 |
| HA8-2 | Partly | Old build, link after the migrations: closed (run). Failure of h: HA9-1; order of the disk check: HA9-9 |
| HA8-3 | Partly | Two windows: closed (run). The same lock stops the go-back: HA9-1; details: HA9-7 |
| HA8-4 | Partly | No deadlock, newer folder shown: closed (run). Wrong folder offered, journal: HA9-4; rest: HA9-12 |
| HA8-5 | Partly | `--undo` exists and switches back (run). Numbers, version, damaged config: HA9-3 |
| HA8-6 | Partly | The support step ends (run); cloud check read, not run. 8–10 h with a night event: HA9-5; 120 s wait: HA9-10 |
| HA8-7 | Partly | Link before the journal goes: closed (run). Start while the journal is there: HA9-6 |
| HA8-8 | **Closed** (run) | — |
| HA8-9 | **Closed** (run) | — |
| HA8-10 | **Closed** (read) | After `--undo`: HA9-3 |
| HA8-11 | Partly | Same PC: closed (read). New PC: HA9-13 |
| HA8-12 | **Closed** (read) | — |
| HA8-13 | **Closed** (read) | Owner without a config: HA9-12 |
| HA8-14 | Partly | An empty DB is caught (run). S7a after the first boot: HA9-2 |
| HA8-15 | Partly | Plan and `backup_due` stored; a day left open no longer blocks. Failed night: HA9-5 |
| HA8-16 | **Closed** (read) | — |
| HA8-17 | **Closed** (read) | — |
| HA8-18 | **Closed** | — |

"Closed" means the rule in the text is right against the code. None of it is built yet.

## Walks

| Walk | First time | After a cut, or a second time |
|---|---|---|
| Restore pair, four PCs | Works | Works at every cut **if nobody sold in between**; after the first boot the folder is rebuilt (HA9-2) |
| `--abort`, both rules | Works | Works; cut between start and journal → down until `--abort` again (HA9-6) |
| `--abort` in phase `finishing`, after sales | **Numbers twice** (HA9-3) | — |
| `--undo` after a pair restore | Works | Typed again after a cut → one restore too far (HA9-8) |
| `--undo` after a restore without a hold | **Numbers twice** (HA9-3) | — |
| `--undo` after a go-back, or after a damaged config | **Down** (HA9-3) | — |
| Two restore windows | Second refused | Works after the first is gone |
| Lost config, newest data in `data-<id>` | Newer folder offered, right | `--abort` after a missing config → setup hub (HA9-12) |
| Damaged live set and an old folder | **Old folder offered, numbers twice** (HA9-4) | — |
| 11 → 12 fails → 13 fails → 11, without the lock | Works | Works at all 15 cuts |
| Any go-back, lock as written | **Down** (HA9-1) | Same |
| Clock 5 h ahead, 11 h closed | One restart | — |
| Clock 8–10 h ahead, event in the night | **Never right** (HA9-5) | Same |
| Support step, 5 h and 11.5 h | Right after one closing | — |

## Needs the pilot hardware

1. The plug pulled in S6, in S7's rename and in S8 on NTFS, then run again and `--abort` (run 8 no. 1 and 2).
2. What Windows reports as the executable of a running Inno Setup, and a lock file after a reboot (HA9-7).
3. How long Windows Time needs to correct a wrong clock after the start: is 120 s enough (HA9-10)?
4. Run 8's list, no. 4–7: ACL after temp + rename, the service account, the stop time, `Write-VolumeCache`.

## Needs a Linux VM with systemd

1. L16 as written, with the lock file owned by `poshub` while root drives the unit.
2. `pos-hub restore` with no `config.json`: which user does the work (HA9-12).

## Summary of fixes by place

| Place | Findings |
|---|---|
| A6i; I-3 steps h, i, 0; A24b | HA9-1, HA9-7, HA9-8 |
| S7a, S8, A24c, S6 | HA9-2 |
| A24u, A24b, A24c, A24e2, E-1 | HA9-3, HA9-8 |
| S4, A24-J, A24-0 | HA9-4, HA9-9, HA9-14 |
| A31, §7.1, T17 | HA9-5 |
| A6a step 1, early end, A24b | HA9-6 |
| A6c, I-3 step 4, S8 | HA9-10 |
| I-3 steps d, e; A10 | HA9-9, HA9-11 |
| A24f, A24-0, A24-L, RB-7 | HA9-12 |
| S6, A30, `app-release add` | HA9-13 |
| T14, T15r, T17, T25 | HA9-1 – HA9-5 |

## Conclusion

**Not ready for approval.** Four Majors are open: no go-back can run with the lock as written (HA9-1); "run again" after the first boot deletes the restored folder with its sales (HA9-2); `--undo` and a late `--abort` repeat invoice numbers or leave the hub down (HA9-3); "use this folder" can choose old data without a hold, and its journal is not defined (HA9-4).

The base is sound: the data folder, the one config write, the choice of the old build and the pre-migration file held in every run. After v0.10 fixes these four, a short check of only HA9-1 – HA9-4 and their tests is enough; another full run is not needed if the fixes stay inside the places above.
