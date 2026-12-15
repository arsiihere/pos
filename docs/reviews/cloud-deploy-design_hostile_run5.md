# Hostile review, run 5: `docs/design/deploy/cloud-deploy-design.md` v0.5

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `a6ee3c0`). The reviewer did not write the doc.
Runs 1–4: `docs/reviews/cloud-deploy-design_hostile_run{1,2,3,4}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items the doc leaves to a setup check (window crossing midnight or
touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked (2026-12-16): the whole v0.5 read end to end, plus the v0.4 → v0.5 diff; every code reference
in §1 and §3.3 opened; foundation and README line references opened; both runbooks read. Local checks: systemd 255
source (`src/systemctl/systemctl-list-units.c`, tag v255, the version on Ubuntu 24.04) for what `list-timers` shows;
`systemd-analyze calendar '*-*-* 22:45'`; Node 22.23.5 `--env-file` with a file the running user cannot read; `cp`
ownership. Throw-away files under `/tmp`, deleted afterwards. No database was started; the port-5433 test Postgres
was not touched.

**Verdict: APPROVE WITH FIXES.** v0.5 fixes the three run-4 Minors in substance: the timer drop-in is now right, the
reboot is switched on, the password leaves the command line, and the full rebuild bumps before it starts. But two
gaps of the same kind remain. The §7.3 restore says "switch `current` to the previous release" with no tool, and the
only tool that does it (`--rollback`) restarts the app before `restore-bump`. And `pos-cloud-set-db` does not say who
owns the new files, so a natural implementation leaves them `0600 root:root`: the nightly dump and every
`pos-cloud-cli` call (including `restore-bump` mid-restore) then fail. Both are a sentence each. The five Nits are
one line each.

Counts (new findings): Blocker 0 · Major 0 · Minor 2 · Nit 5.
Run-4 findings: 6 FIXED · 3 PARTIAL · 0 NOT FIXED. Run-1/2/3 spot-check: nothing undone.

---

## Run-4 findings: status in v0.5

| # | Status | Evidence |
|---|---|---|
| CD4-1 | FIXED | Decision 5: drop-in `[Timer]` / `OnCalendar=` / `OnCalendar=*-*-* 22:45` / `RandomizedDelaySec=0` — the empty line resets the list (systemd.timer), the calendar spec parses (`systemd-analyze calendar` → `*-*-* 22:45:00`), and the box runs in UTC. `Automatic-Reboot "true"` and `Automatic-Reboot-Time "22:55"` written explicitly; §10.1 and RB-4 updated. The read-back check is weaker than it looks → CD5-3. |
| CD4-2 | PARTIAL | Silent prompt, temp files next to the real ones, test, then two renames, crash between renames handled by re-running (§3.3, §3.4a-6). Run 4's fix also set the temp files to `0640 root:poscloud`; v0.5 dropped that, and says nothing about cleanup after a failed test → CD5-2. |
| CD4-3 | FIXED | §8.4: checklist → `pos-cloud-deploy … --no-start` → `restore-bump` for every tenant → `systemctl start`. §7.2 defines `--no-start` as steps 1–4 without the restart; C-10 lists it. The same gap is still open in §7.3 → CD5-1. |
| CD4-4 | PARTIAL | §8.3: checklist steps 1–5 on the drill DB (§3.4a says the same), `drill` service entry, `pos-cloud-psql --service drill -c 'select 1'`, `PORT=3001` in `drill.env`, the exact foreground command, Ctrl-C, `restore-bump` through `--env-file`. Running `main.ts` against the drill DB is fine: the PITR copy already has the release's migrations, so `migrate` is a no-op (checksums match), and the cloud has no background jobs (no `setInterval` / outbound `fetch` outside `seed-demo`). `HOST=127.0.0.1` copied from `cloud.env` is right (after C-2). Left open: `drill.env` made by a plain copy cannot be read by `poscloud` (→ CD5-4), and run 4 asked §12's port-3001 copy to use the same lines; it does not, and it has no way to run an unswitched release (→ CD5-5). |
| CD4-5 | FIXED | RB-1 narrowed — checked: `owner-sync.md` has only hub SQLite SQL (`DROP TABLE owner_days`, `PRAGMA user_version`, `DELETE FROM owner_days`) and hub UI steps; the only `pnpm --filter @pos/cloud` outside specs/reviews/plans/stories is in `owner-password-reset.md`. RB-4 now has the AWS console steps; §17.2 CD2-3 row updated; F-7 points at `00_Foundation_Spec_v1.19.md:1959` (correct: "Resolve OQ1 …, OQ10 …, OQ11 …, OQ14"); R-1 changes R1's "see R10" (README `:123`) to R40; §3 order is now 3.1, 3.2, 3.3, 3.4, 3.4a, 3.5, 3.6. RB-4 still misses the non-AWS steps → CD5-7. |
| CD4-6 | FIXED | All 8 sites checked: `lib/idempotency.ts:22, 64`, `cli/system-context.ts:19`, `hub-registration/service.ts:37, 92`, `owner-auth/service.ts:176, 266, 357` — each is `pool.connect()` followed by `BEGIN`. The other `connect()` calls open no transaction (`owner-auth/routes.ts:83`, `plugins/tenant-scope.ts:82`) or are on the migration pool (`db/migrate.ts:40`). Nothing missed. |
| CD4-7 | PARTIAL | The `.tmp` is now created inside the setgid directory (§8.2), so it gets group `posbackup`. Run 4's second half ("the 7-file cleanup matches `pos-*.age` only") is not in the text → CD5-6. |
| CD4-8 | FIXED | §3.3 and C-6: separate migration pool factory, no `statement_timeout` / `query_timeout`, 5 s `connectionTimeoutMillis`. Today `main.ts:11` and all CLIs use the one `createPool` (`db/client.ts:3`, re-exported by `db/migrate.ts:9`), as the doc says. |
| CD4-9 | FIXED | §4.1: `systemctl enable pos-cloud` only at setup; first deploy's `systemctl restart` starts an inactive unit; dump timer enabled and started. §8.4 on a fresh box: enabled, not started → `--no-start` → bump → start. Consistent. |

Run-1/2/3 spot-check (still in v0.5): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`), CD-4/C-7 (`tsx`
is still in `devDependencies`, `apps/cloud/package.json:31`), CD-11, CD-12, CD-17, CD-18, CD-21, CD-26, CD2-1
(`pipefail`, size checks), CD2-2 (`posbackup` forced command), CD2-5 (§7.3 order), CD2-8 (`pg_service.conf`),
CD2-14, CD3-1 (`statement_timeout`, health-only `query_timeout`), CD3-2 (hash compare), CD3-3 (`/bin/sh`, `ssh` not
`scp`), CD3-4 (setgid + `UMask`), CD3-7 (enable at boot). All hold.

---

## New findings

### CD5-1 (Minor): the §7.3 restore has no tool to "switch `current`" without starting the app
- **Section:** §7.3 "Restore", §7.2 `--rollback` / `--no-start`, C-10.
- **Evidence:**
  - §7.3 says: stop → PITR → checklist → **switch `current` to the previous release** → `restore-bump` "still
    stopped" → start. It does not say how to switch `current`.
  - The only defined tool that switches to the previous folder is `sudo pos-cloud-deploy --rollback`, which is
    "previous folder, **restart**" (§7.3 first bullet). `systemctl restart` on a stopped unit starts it. So the
    obvious command starts the old code on the restored DB, and hubs poll it, **before** `restore-bump`. That is the
    exact CD2-5 / CD4-3 problem (a hub can push under a restored, already-used `branch_owner_sync.generation`,
    `restore-bump.ts:8-10`).
  - `--no-start` is defined only for a download by `<sha12>` (§7.2, steps 1–4). It is not said to combine with
    `--rollback`.
- **Fix:** §7.3 step: "`sudo pos-cloud-deploy --rollback --no-start` (switch `current` to the previous folder, no
  restart)". C-10: "`--no-start` works with a release name and with `--rollback`". RB-3 uses the same line.

### CD5-2 (Minor): `pos-cloud-set-db` does not say who owns the new files, and does not clean up after a failed test
- **Section:** §3.3 last bullet, §3.4a step 6, C-10.
- **Evidence:**
  - Both real files must be `0640 root:poscloud` (§6.1). The script runs as root (it writes `/etc/pos-cloud`). A temp
    file from `mktemp` is `0600 root:root`, and `rename` keeps the temp file's owner and mode. The doc no longer says
    what the temp files must be (run 4's fix said `0640 root:poscloud`).
  - If they end up `0600 root:root`: the service still starts, because systemd reads `EnvironmentFile=` as root, so
    nothing looks wrong. But everything that reads the files as `poscloud` breaks: the nightly dump
    (`pg_service.conf`, `User=poscloud`) fails every night, and `pos-cloud-cli` (`sudo -u poscloud node
    --env-file=…`) fails, including `restore-bump` in the middle of a restore. Tested: Node 22.23.5 run as a user
    who cannot read the env file exits with code 9 and `node: <path>: not found` — a confusing message under stress.
  - The test "proves them with a `verify-full` `select 1`". If it runs as root, it passes even when `poscloud`
    cannot read the files, so it does not prove what matters.
  - "Nothing changes unless the test passed" is true for the real files, but the temp files (with the password) stay
    behind after a failed test unless the script removes them.
- **Fix:** §3.3: the script creates both temp files with `install -m 0640 -o root -g poscloud /dev/null <tmp>`
  (before writing the password into them); runs the test **as `poscloud`**
  (`sudo -u poscloud env PGSERVICEFILE=<tmp> PGSERVICE=pos psql -c 'select 1'`); removes the temp files on any exit
  before the renames (`trap … EXIT`).

### CD5-3 (Nit): `systemctl list-timers` cannot show that the 06:00 trigger is gone
- **Section:** decision 5 (last lines), RB-4.
- **Evidence:** `list-timers` shows **one** NEXT time per timer: the soonest of all its triggers
  (`systemctl-list-units.c` v255, `calc_next_elapse` → one `next_elapse` per unit from `NextElapseUSecRealtime`).
  If the reset line were missing, a check run any time between about 06:00 and 22:45 UTC would still show 22:45 as
  the next run, because 22:45 today comes before 06:00 tomorrow. So "the only next run is 22:45" passes in most of
  the day even when the old trigger is still there. (The `apt-daily-upgrade` name without `.timer` is fine:
  `list-timers` adds the suffix, `expand_unit_names(…, ".timer", …)`.)
- **Fix:** setup checks `systemctl show -p TimersCalendar apt-daily-upgrade.timer` → exactly one entry,
  `OnCalendar=*-*-* 22:45:00`. Keep `list-timers` only as a second look.

### CD5-4 (Nit): drill files: `drill.env` from a plain copy is unreadable by `poscloud`; the `[drill]` entry is a hand edit
- **Section:** §8.3 steps 2–3, §3.3 ("only one script ever writes them").
- **Evidence:**
  - "`drill.env` (copy of `cloud.env` …)". `sudo cp` makes a new file owned `root:root` and keeps the mode `0640`
    (checked). Step 3 then runs `sudo -u poscloud node --env-file=/etc/pos-cloud/drill.env …` and
    `pos-cloud-cli --env-file /etc/pos-cloud/drill.env …`: both exit with `not found` (Node 22, tested above).
  - Step 2 adds a `drill` entry to `pg_service.conf` by hand, while §3.3 says only `pos-cloud-set-db` ever writes that
    file. Harmless (step 6 removes it), but the text contradicts itself.
- **Fix:** step 2: "`install -m 0640 -o root -g poscloud` (or `cp -p`) `cloud.env drill.env`, then edit the URL and
  `PORT`". §3.3: "…ever writes them (the drill's temporary `[drill]` entry is the one hand edit, removed in §8.3-6)".

### CD5-5 (Nit): §12's port-3001 rehearsal has no command, and `--no-start` would leave production on the new release
- **Section:** §12 "Migrations that rewrite or delete existing rows", §7.2 `--no-start`.
- **Evidence:**
  - §12: "PITR copy → run the release against it on port 3001 → … → then the real deploy". The release to rehearse
    is **not** `current`, so §8.3's command (`cd /opt/pos-cloud/current/apps/cloud …`) runs the old code. Run 4
    (CD4-4) asked §12 to use the §8.3 lines; it does not.
  - The only defined way to get a release onto the box is `pos-cloud-deploy`, and its `--no-start` mode switches
    `current`. If the operator uses it to unpack for the rehearsal, the live service keeps running the old code,
    but any restart before the real deploy (the 22:45 `needrestart`, the 22:55 reboot, a crash with
    `Restart=always`) starts the new release on production and runs its data-rewriting migration **before** the
    manual snapshot of §7.2-3 is taken.
- **Fix:** C-10 adds an unpack-only mode (`pos-cloud-deploy cloud-<sha12> --sha256 <hash> --unpack-only`: steps 1 and
  4's unpack and `chown`, no switch, no restart). §12: run it, then the §8.3-3 command from
  `/opt/pos-cloud/releases/<sha12>/apps/cloud` with a `drill.env` pointing at the PITR copy, `PORT=3001`.

### CD5-6 (Nit): dump cleanup can count `latest.age` and a left-over `.tmp`
- **Section:** §8.2 dump script.
- **Evidence:** the directory now holds `pos-<date>.age` files, the `latest.age` symlink, and — after any failed
  night — a `<name>.tmp` (`set -e` exits before the `mv`, nothing removes it). "Keep the newest 7 files" does not say
  which files. A cleanup over every file in the directory can count the symlink and a stale `.tmp`, keep fewer than
  7 real dumps, or delete the symlink itself. Run 4's fix named this (CD4-7, second half); it is not in v0.5.
- **Fix:** "Retention counts and deletes only `pos-*.age`; a `trap` removes this run's `.tmp` on failure."

### CD5-7 (Nit): RB-4 and RB-2 still miss steps the body requires
- **Section:** §14 RB-2, RB-4; decisions 1, 2; §8.2.
- **Evidence:**
  - RB-4 lists AWS console steps and box steps, but not: the **Namecheap A record** `pos.linecard.co → static IP`
    (Caddy cannot get a certificate without it, §5); Namecheap **auto-renew and 2FA** (decision 2, §10.1
    "Registrar"); the **IAM admin user with MFA** and the **paid-plan** check (decision 1, §10.1 "AWS account").
  - Two recurring manual jobs have no runbook home: the **monthly DB snapshot** (1st of the month, §8.2) and the
    **monthly `age -d … | pg_restore --list`** content check (§8.2). RB-2 lists only "monthly patching".
- **Fix:** RB-4 adds "Namecheap: A record, auto-renew, 2FA; IAM admin user + MFA; account on the paid plan". RB-2's
  monthly line becomes "monthly: Node/Caddy patching, DB snapshot (keep 3), dump content check".

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** v0.5 adds only `--no-start`, a silent prompt and an exact list of call sites. Each closes a
  named failure.
- `client.release(error)` at 8 sites stays redundant with `statement_timeout` but is cheap; keep (as run 4).
- Drill steps 3–4 of the checklist (windows, alarms on a DB that is deleted the same day) do little for the drill DB
  itself, but they rehearse the checklist that a real restore needs. Keep.
- CD5-5's unpack-only mode is the smallest thing that makes §12 safe; it is a flag, not a new script.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **Timer drop-in and reboot (decision 5, §10.1):** empty `OnCalendar=` resets the list (systemd.timer man page,
  freedesktop.org, cited in the doc and read in run 4 on 2026-12-16); `*-*-* 22:45` parses (systemd 255); the box is
  UTC, so `OnCalendar` and `Automatic-Reboot-Time "22:55"` are UTC. Ubuntu 24.04's default timer is 06:00 + 60 min
  random, as the doc says. Every UTC↔PKT pair (22:00–22:30 / 03:00–03:30, 22:40 / 03:40, 22:45 / 03:45,
  22:55 / 03:55, 23:00–23:30 / 04:00–04:30, `Mon:23:30-Tue:00:00` / Tue 04:30–05:00) is right at PKT = UTC+5.
- **`--no-start` with the `current` symlink and steps 5–6 (§7.2, §8.4):** steps 1–4 without the restart means no
  health poll (step 5) and no pruning (step 6); harmless on a fresh box. `restore-bump` needs only the DB, not the
  app (`cli/restore-bump.ts`), so bump-then-start works.
- **Drill foreground command (§8.3-3):** `node --env-file=… --import tsx src/main.ts` is valid on Node 22 (as the
  CLI wrapper already uses). `main.ts:10-24` runs `migrate` against `DATABASE_URL` from `drill.env`, i.e. the drill
  DB; on a PITR copy of the same release this applies nothing. With C-2, `HOST=127.0.0.1` keeps the copy off the
  network; port 3001 is closed in the Lightsail firewall anyway.
- **8 transaction sites and the separate migration pool:** see CD4-6 and CD4-8 rows.
- **§3 numbering and every "§3.x" reference:** §3.2 (D-2), §3.3 (C-6), §3.4a (§3.6, §7.3, §8.3, §8.4), §3.5 (06
  note), §3.6 (§3.4a, RB-2) all point at the right sections.
- **Labels:** D-1…D-7, decisions 1–10, C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4 — no reuse, each
  used in the body. C-9 (`--env-file`, §6.3, §8.3) and C-10 (`--no-start`, `set-db` prompt) are in order.
- **Foundation and README references:** `:263-264`, `:1167-1170`, `:1722-1727`, `:1912`, `:1919`, `:1959`; F-5 is §7
  (OQ table at `:1894-1895`), F-7 is §9 (`:1925`); README R1 `:123` ("Final region: see R10"), R10 `:132`.
- **Code references spot-checked:** `main.ts:10-24`, `env.ts:4-13`, `client.ts:3-5`, `client-dist.ts:9`,
  `server.ts:112-113`, `tenant-scope.ts:66`, `owner-auth/service.ts:373`, `hub-registration/service.ts:64`,
  `restore-bump.ts:8-10`, `package.json:31` (`tsx` in `devDependencies`); 31 migrations (`0001`–`0031`); `c6473330`
  is an ancestor of the branch head.
- **RB-1:** `owner-sync.md` is hub-only, as the doc now says.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
