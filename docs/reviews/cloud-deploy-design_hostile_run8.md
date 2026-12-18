# Hostile review, run 8: `docs/design/deploy/cloud-deploy-design.md` v0.8

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `6431dc7`). The reviewer did not write the doc.
Runs 1–7: `docs/reviews/cloud-deploy-design_hostile_run{1..7}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked (2026-12-16): the whole v0.8 read end to end, plus the v0.7 → v0.8 diff (`94590d5..6431dc7`).
Every operational path walked as a state machine of `current`, `previous`, unit enabled, unit active. Code:
`apps/cloud/src/db/migrate.ts`, `cli/restore-bump.ts`, `lib/config-version.ts`, `apps/hub/src/sync/config-poller.ts`,
`apps/cloud/package.json`. Local test: a throw-away PostgreSQL 16 on port 5499 under `/dev/shm` (started and removed
by the reviewer; the port-5433 test Postgres was not touched): `pg_dump -Fc` of a new, empty database is **1,585
bytes**, 1,785 bytes after `age`. No files left behind.

**Verdict: APPROVE WITH FIXES.** All three run-7 findings are fixed and the link logic of §7.2 is now sound for
the path it was written for. The remaining gaps sit next to it: the restore always rolls back exactly one link,
which is only right when the restore point is just before the latest deploy; the resize still only stops the unit;
an abandoned restore can skip `restore-bump`; and setup's last steps cannot pass before the first deploy. Each fix
is one or two sentences.

Counts (new findings): Blocker 0 · Major 0 · Minor 3 · Nit 3.
Run-7 findings: 3 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–6 spot-check: nothing undone.

---

## Run-7 findings: status in v0.8

| # | Status | Evidence |
|---|---|---|
| CD7-1 | FIXED | §7.2 paragraph after step 6: `--rollback` points `current` at `previous`, then removes `previous`; never swaps; refuses with no `previous` and changes nothing. C-10 and §17.6 CD6-1 row match. Walk: C/B → rollback → B/none → second rollback refuses; after a finished restore `previous` is empty, so a later plain `--rollback` refuses instead of booting C. |
| CD7-2 | FIXED | §7.2 step 4: if `current` already points at `<sha12>`, both links stay. C-10 matches. Walk: C/B → retry C → C/B; restore then lands on B. A crash between the two link writes (previous=B, current=B) is also safe: the retry sees `current`≠C and sets B/C. |
| CD7-3 | FIXED | §7.2 step 4: `systemctl enable` then `restart`; `--no-start` skips both; `--unpack-only` does neither. §4.1: setup does not enable. §8.4: `--rebuild` gone, "setup never enables". RB-4: "the service is enabled by its first deploy". Walk: abandoned restore (disabled) → roll-forward deploy D → enabled + active. Two §17 rows still describe the old setup → CD8-6. |

Run-1–6 spot-check (still in v0.8): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`), CD-4/C-7 (`tsx`
still in `devDependencies`, `apps/cloud/package.json:31`; hub has it in `dependencies`, `:23`), CD-12 (IPv6 off, no
AAAA), CD2-1 (`pipefail`, size checks), CD2-2 (forced-command `posbackup` key), CD2-8 (`pg_service.conf`), CD3-1
(`statement_timeout`, health-only `query_timeout`), CD3-3 (`/bin/sh`, `ssh`), CD3-4 (setgid + `UMask=0027`), CD4-1
(empty `OnCalendar=` first), CD4-3/CD5-1 (`--no-start`, bump before start), CD4-8, CD5-2, CD5-3, CD5-5
(`--unpack-only` touches no link), CD5-6, CD6-1 (cleanup spares both links), CD6-2 (`disable --now` … `enable --now`
in §7.3 and §8.4), CD6-4. All hold. `c6473330` is an ancestor of the head; migrations are still `0001`–`0031`.

---

## New findings

### CD8-1 (Minor): the restore always rolls back one link, which is wrong for any other restore point
- **Section:** §7.3 restore; §8.2 PITR row ("DB failure; mistakes noticed within a week"); RB-3.
- **Evidence:**
  - §7.3 is the only restore order the design writes down (§8.4 says "same order as §7.3"). It always runs
    `--rollback --no-start`. That is right only when the PITR point is just before the **latest** deploy.
  - **Data restore, no bad release.** A wrong `psql` update today; the last deploy C (migration `0032`) was 5 days
    ago. PITR to 10 minutes ago gives a DB **with** `0032`. Following §7.3 switches to B. `enable --now` boots B, and
    `migrate.ts:55` throws `MigrationUnknownVersionError` ("this build is older than the database"). The cloud
    restarts every 5 s until someone deploys C again. Loud, but the restore made an outage.
  - **Bad migration found after a later deploy.** C (bad migration) then D (no migration): `current`=D,
    `previous`=C. PITR to before C. `--rollback --no-start` gives C, and C's boot re-runs the migration the restore
    undid (`migrate.ts:63-79` applies every file the DB lacks). This is the CD6-1 hazard again, silently.
  - **No `previous`** (bad release deployed right after a rollback or a rebuild): `--rollback` refuses (correct
    since CD7-1), but §7.3 gives no next step.
- **Fix:** §7.3 (and RB-3): "Switch `current` to the release that ran at the restore point **before** the PITR: if
  that is `previous` (restore to just before the latest deploy), `--rollback --no-start`; otherwise
  `pos-cloud-deploy cloud-<that sha12> --sha256 <hash> --no-start`; for a data-only restore after which no release
  changed, leave `current` as it is." To know which release ran when, step 2 also writes its line (UTC time, PITR
  point, `<sha12>`) to the journal (`logger -t pos-cloud-deploy`); the restore reads it with
  `journalctl -t pos-cloud-deploy`. No new file.

### CD8-2 (Nit): a retry prints a new, later PITR point
- **Section:** §7.2 steps 2–4 (retry), §7.3 "PITR to the UTC time printed in step 2".
- **Evidence:** CD7-2's retry runs steps 1–6 again; only the links are spared. Step 2 prints "now" again. The
  first run's restart may already have committed some of the new migrations (each has its own transaction,
  `migrate.ts:63-79`). The operator's last screen then shows a PITR point **after** the migration. A restore to it
  keeps the migration, and B fails to boot on it (`MigrationUnknownVersionError`): the restore is wasted and the
  outage gets longer.
- **Fix:** §7.2 step 2: "On a retry (`current` already `<sha12>`), print that this is a retry and that the PITR
  point is the first run's", read from the journal line of CD8-1. Step 3 does not ask for a new snapshot on a retry.

### CD8-3 (Minor): the plan resize only stops the unit, so a reboot restarts it on the old DB
- **Section:** §3.6 ("Stop `pos-cloud` → manual snapshot → create the new plan … → start").
- **Evidence:** this is the CD6-2 hazard, fixed for §7.3 and §8.4 but not here. The unit stays **enabled**.
  Creating the new DB from the snapshot takes many minutes. If the 22:55 security reboot falls in that time, or the
  owner sees "offline" and presses Reboot (§10.2 step 1, "the service starts by itself on boot"), the app starts on
  the **old** DB. Hubs push owner-day docs and the owner may edit config there. All of it is after the snapshot, so
  it is lost when `pos-cloud-set-db` switches to the new DB. Hubs treat the pushed docs as accepted, and nothing
  reports the loss.
- **Fix:** §3.6: "`systemctl disable --now pos-cloud` → … → `systemctl enable --now pos-cloud`", the same words as
  §7.3.

### CD8-4 (Minor): an abandoned restore after the DB switch skips `restore-bump`
- **Section:** §7.3 restore; §4.1 ("a deploy after an abandoned restore turns it back on", CD7-3).
- **Evidence:** v0.8 now endorses "abandon the restore, roll forward". Before `pos-cloud-set-db`, that is safe:
  production still points at the old DB. **After** it, production points at the restored DB. A roll-forward deploy
  then boots on restored data with no `restore-bump`. Hubs apply config only when `config_version` is higher
  (`config-poller.ts:162`). Edits raise it by 1 (`lib/config-version.ts:20, 43`). So the hubs ignore the restored
  config **and** the owner's next edits until the version climbs past theirs. Prices and staff silently differ
  between cloud and hubs. This is the CD-5 failure by another road.
- **Fix:** §7.3: "Once `pos-cloud-set-db` has run, finish with `restore-bump` for every tenant even if you then roll
  forward; before that, the restore can be abandoned freely."

### CD8-5 (Nit): setup's last steps cannot pass before the first deploy
- **Section:** §8.2 ("Setup (RB-4) ends by running the real laptop pull once and decrypting the result"); §10.2
  ("The last setup step … test this sheet end to end"); §4.1 (setup does not enable the service, no release yet).
- **Evidence:**
  - At the end of setup no release has run, so the DB has no tables. Measured: `pg_dump -Fc` of an empty database
    is 1,585 bytes. The dump script's 100 KB floor makes it exit 1, so there is no `latest.age`, and the laptop's
    pull gets an empty file and refuses it. (The ~181 KB of §8.2 is the size **after** all 31 migrations.)
  - The sheet's step 1 (Reboot → "the service starts by itself on boot") cannot pass: the unit is not enabled and
    `current` does not exist until the first deploy.
  - Until the first deploy, the 22:40 timer also fails every night. That is harmless noise.
- **Fix:** RB-4: "The real pull and the emergency-sheet test run after the first deploy (RB-2). Start the dump by
  hand first (`systemctl start pos-cloud-dump.service`)."

### CD8-6 (Nit): two §17 rows still say setup enables the service
- **Section:** §17.3 CD3-7 row ("since v0.5 (CD4-9) setup only enables and the first deploy starts it"); §17.4
  CD4-9 row ("enable at setup, first deploy starts it").
- **Evidence:** since v0.8 (CD7-3) setup does not enable it; every deploy does (§4.1). Other rows were annotated
  when a later run changed them (§17.6 CD6-1: "since v0.8 (CD7-1)"), and run 6 raised the same kind of stale row
  (CD6-6).
- **Fix:** append "since v0.8 (CD7-3): setup does not enable; every deploy runs `enable` + `restart`" to both rows.

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** v0.8 removed the `--rebuild` setup flag and added only two words (`enable`) and two link rules.
  Each closes a named failure.
- The fixes above add no new mechanism. CD8-1 and CD8-2 share one `logger` line in the deploy script; the rest are
  runbook sentences or reordered steps.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **State walk, `current` / `previous` / enabled / active:**
  - First deploy: none/none, disabled → X/none, enabled, active. `--rollback` now refuses (no `previous`).
  - Normal deploy: X/none → Y/X, enabled, active. Retry of Y: Y/X unchanged, enabled, restarted.
  - Deploy FAILED at health, no migration: `--rollback` → X/none. Second `--rollback` refuses.
  - Restore (bad latest deploy C, `previous` B): `disable --now` → `--rollback --no-start` → B/none, disabled →
    PITR → checklist → `set-db` → `restore-bump` (runs no migration, old code matches the restored schema) →
    `enable --now`. A reboot (22:55 or the owner's button) between `disable` and `enable` starts nothing;
    `needrestart` does not start a stopped unit.
  - Abandoned restore before `set-db`, then roll-forward D: B/none, disabled → D/B, enabled, active (CD7-3 fix).
  - Undo a rollback: a normal deploy of C from B/none → C/B.
  - Full rebuild (§8.4): fresh box, unit disabled, no links → `--no-start` deploy X → X/none, disabled →
    `restore-bump` → `enable --now`. A reboot mid-rebuild starts nothing. A newer release on an older dump only
    migrates forward, which is allowed.
  - Migration rehearsal (§12): `--unpack-only` touches no link and no unit state; the foreground run on port 3001
    dies with a reboot and leaves production as it was; step 6 of §8.3 cleans up.
  - Drill (§8.3): foreground only, from `current`, `drill.env`; no link or unit change.
- **Reboot timing:** with upgrades at 22:45 and `Automatic-Reboot-Time` 22:55, a reboot that is still pending at
  22:55 happens inside the window on either day. The fallback (backup 22:55–23:25, reboot 22:50) also stays inside
  03:00–05:00 PKT.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`; §7.2, §7.3, §8.2, §10.1 and §16 match the
  table.
- **Section references:** §4.1 ↔ §7.2 step 4, §8.4 → §4.1, §3.4a → §3.6/§8.4, §3.6 → §3.4a, §12 → §8.3 steps
  1–3 and 6, H-1 → §11.6, C-10 → §7.2/§7.3/§8.4/§12, §10.2 → decision 6 and §4.2. All point at the right content.
- **Labels:** D-1…D-7, decisions 1–10, C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD7-1…CD7-3
  in §17.7. No reuse.
- **Code facts:** `MigrationUnknownVersionError` when the DB has a migration the build lacks (`migrate.ts:18-26,
  54-56`); each migration in its own transaction (`:63-79`); `restore-bump` uses `GREATEST(config_version + 1,
  now)` (`restore-bump.ts:28`), normal edits use `+ 1` (`config-version.ts:20, 43`); the hub applies only a higher
  version (`config-poller.ts:162`).

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
