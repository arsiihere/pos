# Hostile review, run 4: `docs/design/deploy/cloud-deploy-design.md` v0.4

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716). The reviewer did not write the doc. Runs 1–3:
`docs/reviews/cloud-deploy-design_hostile_run{1,2,3}.md`. The owner decisions (Singapore, $15 DB, `pos.linecard.co`
at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`, night window
03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as given. Only
their consequences are checked.

How this was checked (2026-12-16): the whole v0.4 doc read end to end; every code reference opened in `apps/cloud`,
`apps/hub`, `apps/client`, `packages/events`; every foundation / README line reference opened. Local tests with
node-postgres **8.23.1** + pg-pool 3.14.0 (as locked) on Node 22.23.5 against a throw-away PostgreSQL 16.15 on port
5498, stopped and deleted afterwards. The port-5433 test Postgres was not touched. Web pages read on 2026-12-16 are
named under "Verified correct".

**Verdict: APPROVE WITH FIXES.** v0.4 fixes the two run-3 Majors properly: `statement_timeout` works exactly as the
doc says (tested), and the hash compare on the laptop does catch a stopped dump. No Blocker or Major is left. Three
Minors remain: the Ubuntu timer override as worded keeps the old 06:00 run, `pos-cloud-set-db` puts the DB password on
the command line (and so in the sudo log), and the full-rebuild path (§8.4) still starts the app before
`restore-bump`. All are a line or two of design text. Fix them in the doc before `backend-spec-writer` starts; the Nits
can go straight into the spec.

Counts (new findings): Blocker 0 · Major 0 · Minor 3 · Nit 6.
Run-3 findings: 10 FIXED · 1 PARTIAL · 0 NOT FIXED. Run-1/run-2 spot-check: one run-2 fix only half carried
(CD2-5 in §8.4 → CD4-3); nothing else undone.

---

## Run-3 findings: status in v0.4

| # | Status | Evidence |
|---|---|---|
| CD3-1 | FIXED | §3.3 and C-6: `statement_timeout` 10 s in the pool config, `query_timeout` only on the health query, `release(error)`, migration pool with no statement timeout, and the "next request does not commit" test. Tested: `statement_timeout` is a real pg 8.23.1 config key (`connection-parameters.js:121`), sent in the startup packet of **every** pool connection (`client.js:558-559`; `SHOW statement_timeout` on a pool client gave the set value). The CD3-1 scenario (INSERT, then a statement past the timeout, `ROLLBACK`, plain `release()`, then a second transaction on the same client) left **only** the second row. Small leftover on naming the call sites → CD4-6. |
| CD3-2 | FIXED | §8.2, §9: SHA-256 compare with the previous pull, the same hash is not kept, warning when the last **new** file is more than 2 days old. `age` uses a fresh file key per run, so a new dump never repeats a hash. |
| CD3-3 | FIXED | `/bin/sh`, locked password, no sudo, `ssh … > new.age`, not `scp` (§8.2); §16 says "daily ssh pull"; RB-4 ends with one real pull, decrypted. |
| CD3-4 | FIXED | Setgid `2750 poscloud:posbackup`, `User=poscloud`, `UMask=0027`, `Type=oneshot`, no `chgrp`; the first run skips the relative check; the target of `latest.age` is never deleted (§8.2). Where the `.tmp` file lives is not said → CD4-7. |
| CD3-5 | FIXED | §3.4a checklist, called from §3.6, §7.3, §8.3, §8.4; one script writes both credential files. The new script brings its own problem → CD4-2; the drill's use of the checklist → CD4-4. |
| CD3-6 | PARTIAL | Times moved and the windows are read back with a fallback (decision 5, §10.1). But a drop-in with only `OnCalendar=*-*-* 22:45` **adds** a second trigger and keeps 06:00, and the reboot setting itself is not in the setup list → CD4-1. |
| CD3-7 | FIXED | §4.1: `[Install] WantedBy=multi-user.target`, `systemctl enable --now pos-cloud`, timer `WantedBy=timers.target` + `enable --now`. §10.2: setup and every drill test the sheet end to end (that includes the Reboot button). First-boot detail → CD4-9. |
| CD3-8 | FIXED | C-8 cut (§14). §6.2 uses the owner's password change or `reset-owner-password`; both raise `credential_version`, which `plugins/tenant-scope.ts:66` and `owner-auth/service.ts:373` check. |
| CD3-9 | FIXED | §7.3 order: stop → PITR → checklist (incl. `pos-cloud-set-db`) → switch `current` → `restore-bump` per tenant → start. §6.3: the wrapper prints the DB host. (§8.4 did not get the same order → CD4-3.) |
| CD3-10 | FIXED | §6.3: `sudo -u poscloud env PGSERVICEFILE=… PGSERVICE=<name> psql`, the wrapper's own `--service` option. |
| CD3-11 | FIXED | $27–33 in §0.2-3 and §13; "key-only" in §10.1 and §16; "no fixed home/office IP" with the box's static IP named (decision 6); `HOST=127.0.0.1` in §6.1; CD2-13 row says "systemd user timer". |

Run-1 / run-2 spot-check (still in v0.4): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`), CD-4/C-7
(`tsx` is still a devDependency, `apps/cloud/package.json:31`, so C-7 is still needed), CD-11 (port 80), CD-12 (IPv6
off, no AAAA), CD-17 (typed SHA-256), CD-18 (`node --env-file`, no `seed-demo`), CD-21 (global bundle), CD-26
(`redir / /owner/`), CD2-8 (`pg_service.conf`), CD2-14 (tarball contents, `--no-same-owner`). **CD2-5** is fixed in
§7.3 but not in §8.4, which run 2 also named → CD4-3.

---

## New findings

### CD4-1 (Minor): the `apt-daily-upgrade` override, as written, keeps the 06:00 run, and the reboot is never switched on
- **Section:** §0.2-5 (last paragraph), §10.1 "OS updates", §14 RB-4.
- **Evidence:**
  - `OnCalendar=` is a list. A drop-in that only says `OnCalendar=*-*-* 22:45` adds a second time; the package's
    06:00 stays. systemd.timer: "May be specified more than once, in which case the timer unit will trigger whenever
    any of the specified expressions elapse", and "If the empty string is assigned to any of these options, the list
    of timers is reset" (freedesktop.org man page, read 2026-12-16). So unattended-upgrades would still install, and
    `needrestart` would still restart `pos-cloud`, at 11:00–12:00 PKT. That is the exact CD3-6 problem.
  - Ubuntu's `needrestart` on 24.04 restarts affected services directly, also in non-interactive and
    unattended-upgrades runs (Ubuntu Discourse "needrestart changes in Ubuntu 24.04", read 2026-12-16). So the
    lunchtime restart is real if the 06:00 trigger stays.
  - The doc says "automatic reboot if needed at 22:55 UTC", but nothing tells setup to switch it on. On Ubuntu,
    `Unattended-Upgrade::Automatic-Reboot` is off by default (commented out in `50unattended-upgrades`). Without it the
    box never reboots for a kernel or glibc fix. RB-4 lists only "`apt-daily-upgrade` override".
- **Fix:** §0.2-5 and RB-4: the drop-in is
  `[Timer]` / `OnCalendar=` (empty, resets the list) / `OnCalendar=*-*-* 22:45` / `RandomizedDelaySec=0`; setup checks
  it with `systemctl list-timers apt-daily-upgrade.timer` (next run 22:45 UTC). Setup also writes
  `Unattended-Upgrade::Automatic-Reboot "true";` and `Unattended-Upgrade::Automatic-Reboot-Time "22:55";` in a
  `/etc/apt/apt.conf.d/` file. Add both to the RB-4 list.

### CD4-2 (Minor): `pos-cloud-set-db <endpoint> <password>` puts the DB master password on the command line
- **Section:** §3.3 last bullet, §3.4a step 6, §14 new files.
- **Evidence:**
  - §3.3 sets the rule "shell tools never take the URL on the command line (other users could read it in the process
    list, CD2-8)". The new script takes the master password as an argument, so it breaks that rule.
  - Run as `sudo pos-cloud-set-db … <password>`, the password lands in: the `ubuntu` user's shell history; `ps` /
    `/proc/<pid>/cmdline` (world-readable) while it runs; and **sudo's own log line**, which records the full command
    with its arguments in the auth log / journal. The `ubuntu` user is in the `adm` group, which can read those logs.
  - "Writes them — both at once" cannot be literally true: two files cannot be replaced in one atomic step. If the
    script dies between them, the two files drift — the thing the script exists to stop.
- **Fix:** the script takes only `<endpoint>` and **reads the password from a silent prompt** (`read -rs`). It writes
  both new files as temp files in `/etc/pos-cloud/` (`0640 root:poscloud`), runs `psql` with the temp service file
  (`select 1`, `verify-full`), and only then renames each over the old one. Change "both at once" to "both, after a
  test connection".

### CD4-3 (Minor): the full rebuild (§8.4) starts the app before `restore-bump`
- **Section:** §8.4 "Rebuild"; compare §7.3-2 and run 2's CD2-5 fix.
- **Evidence:**
  - §8.4: "… new database checklist → **deploy the current release** → `restore-bump` for every tenant". `pos-cloud-deploy`
    ends with `systemctl restart pos-cloud` (§7.2-4), so the app is up and hubs poll it before the bump.
  - §7.3 says "order matters" for the same reason. Run 2 (CD2-5) asked §7.3 **and** §8.4 to become stop → … →
    `restore-bump` → start: a hub that pushes before the bump can push under a restored, possibly already used
    `branch_owner_sync.generation` (`restore-bump.ts:32-33` names this reuse).
  - Only §7.3 was changed. The disaster path, the least rehearsed one, keeps the old order.
- **Fix:** §8.4 becomes "… new database checklist → unpack the current release **without starting it** (a
  `pos-cloud-deploy --no-start` flag, or the setup leaves the unit stopped) → `restore-bump` per tenant →
  `systemctl start pos-cloud` → hubs pick up config". RB-3 uses the same order.

### CD4-4 (Nit): the restore drill tests production in step 1, and the copy cannot start as described
- **Section:** §8.3 steps 1–3.
- **Evidence:**
  - Step 1 runs checklist step 7, `pos-cloud-psql -c 'select 1'`. With no `--service` it uses `pos` = **production**
    (§6.3). The `drill` entry is only added in step 2. So step 1 proves nothing about the drill DB.
  - Step 2: `drill.env` is "a copy of `cloud.env` with the drill URL". `cloud.env` has `PORT=3000` (§6.1), so the step-3
    copy "on port 3001" would collide with the live app (`EADDRINUSE`). How the copy is started is also not said:
    `pos-cloud-cli` only runs allow-listed CLIs, not `src/main.ts`.
- **Fix:** step 1 runs checklist steps 1–2 only; step 2 adds the `drill` entry and then runs
  `pos-cloud-psql --service drill -c 'select 1'`; `drill.env` also sets `PORT=3001`; step 3 names the command
  (`sudo -u poscloud node --env-file=drill.env --import tsx src/main.ts` from `current/apps/cloud`, stopped with
  Ctrl-C). §12's port-3001 copy uses the same lines.

### CD4-5 (Nit): §14 lists drifted from the body
- **RB-1** says `owner-sync.md` commands change to `pos-cloud-cli` / `pos-cloud-psql`. That runbook has **no** cloud
  command: its SQL is hub SQLite (`DROP TABLE owner_days`, `PRAGMA user_version`), and the rest is the hub UI. Only
  `owner-password-reset.md` (lines 38-40, 51, 74-75, 83, 89, 111) needs the change.
- **RB-4** names the box items but none of the **console** steps the body needs: static IP attach, firewall (443, 80,
  22), IPv6 off, the alarm e-mail and the instance/DB alarms (§9), AWS Budgets, the uptime checker, and the
  unattended-upgrades reboot (CD4-1). The setup script cannot do these (no AWS keys, §6.1).
- **§17.2 CD2-3** still says "Fixed: `query_timeout` 10 s". v0.4 replaced that (CD3-1). Add "replaced in v0.4 by
  `statement_timeout` (CD3-1)", as the CD2-11 row already does for C-8.
- **F-list:** README R1 says "Final region: see R10"; R-1 replaces R10, so R1's pointer needs to change to R40. Foundation
  §9 (`00_Foundation_Spec_v1.19.md:1959`) still says "Resolve … OQ10 …, OQ11"; add it to F-5.
- §3.4a comes before §3.4. Renumber (3.4 checklist, 3.5 fsync, …) or move it after §3.4.

### CD4-6 (Nit): name the `client.release(error)` call sites
- **Section:** §3.3 Pool, C-6.
- **Evidence:** "Every transaction helper" sounds like a few helpers. In fact there are **8** `BEGIN … ROLLBACK …
  release()` sites: 3 helpers (`lib/idempotency.ts:22` `inTransaction`, `lib/idempotency.ts:64` `withIdempotency`,
  `cli/system-context.ts:19` `tx`) and 5 inline blocks (`modules/hub-registration/service.ts:37, 92`,
  `modules/owner-auth/service.ts:176, 266, 357`). The other two `pool.connect()` sites (`owner-auth/routes.ts:83`,
  `plugins/tenant-scope.ts:82`) open no transaction; `db/migrate.ts:40` is on the migration pool. A spec that touches
  only the "helpers" would miss five.
- Note: with `statement_timeout`, this is a backstop only. Today pg-pool already destroys a client whose connection
  broke (`pg-pool/index.js:392`, `!client._queryable`), and `ROLLBACK` works after a server-side cancel (tested). The
  cost is one new TLS connection after each failed transaction, which is nothing at pilot volume. Keep it, but list the
  8 sites so the C-6 test is not the only guard.
- **Fix:** C-6 names the 8 sites.

### CD4-7 (Nit): where the dump's `.tmp` file lives
- **Section:** §8.2 dump script.
- **Evidence:** "`> <file>.tmp`" then "`mv <file>.tmp` → `/var/backups/pos-cloud/pos-<UTC date>.age`". The setgid group
  and an atomic `mv` both need the `.tmp` to be **in** `/var/backups/pos-cloud`. A `.tmp` made elsewhere (for example
  `/tmp`) gets group `poscloud`. `mv` keeps that group, so `posbackup` cannot read the file, and the pull gets an error
  text instead of the dump. The laptop would warn, but every night would fail.
- **Fix:** "`.tmp` in the same directory"; the 7-file cleanup matches `pos-*.age` only.

### CD4-8 (Nit): the boot-migration pool should keep a connect timeout
- **Section:** §3.3 ("neither timeout"), C-6 ("no timeouts").
- **Evidence:** C-6 says the boot-migration pool has "no timeouts". That also drops `connectionTimeoutMillis` (pg's
  default is 0 = wait forever). A DB endpoint that accepts TCP but never answers would leave the process alive with the
  port closed. `Restart=always` cannot help, because the process has not exited. Only the long **statement** limit must
  go; a long migration does not need an endless connect.
- **Fix:** "the migration pool has no `statement_timeout` and no `query_timeout`, but keeps `connectionTimeoutMillis`
  5 s".

### CD4-9 (Nit): `systemctl enable --now pos-cloud` at setup, before any release exists
- **Section:** §4.1 `[Install]`.
- **Evidence:** at setup `/opt/pos-cloud/current` does not exist yet. `--now` starts the unit, it fails on
  `WorkingDirectory=` and, with `Restart=always`, `RestartSec=5` and no start limit, it fails again every 5 s until the
  first deploy. This does no harm, but it fills the journal and hides real errors.
- **Fix:** setup runs `systemctl enable pos-cloud` (no `--now`); the first `pos-cloud-deploy` starts it. The timer
  keeps `enable --now`.

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** One box, one DB, systemd, Caddy, PITR + 3 monthly snapshots + one nightly encrypted dump
  pulled off AWS, uptime checker, Lightsail alarms, manual deploy, no staging: all sized for the pilot.
- `client.release(error)` is redundant with `statement_timeout` today (CD4-6) but costs 8 one-line changes. Keep it.
- The "new database checklist" is the smallest thing that stops a restore from silently losing setup. Keep it.
- Nothing in §15 needs to move back in.

---

## Verified correct

Local tests (2026-12-16; pg 8.23.1, pg-pool 3.14.0, PostgreSQL 16.15):
- **`statement_timeout` as a Pool option:** real key (`connection-parameters.js:121`, `defaults.js:65`). It goes into
  the startup message of each new connection (`client.js:558-559`), so it applies per connection, to every client the
  pool makes. A pool with `max: 1, statement_timeout: 1000`: `SHOW statement_timeout` → `1s`. A transaction with an
  INSERT, then `pg_sleep(2.5)` → `57014 canceling statement due to statement timeout`, `ROLLBACK` OK, plain
  `release()`. The next transaction on the same client committed **only its own row**.
- **Lock waits count:** a `SELECT … FOR UPDATE` blocked by another session was cancelled at 1001 ms (`57014`). So a
  stuck `pg_advisory_xact_lock` wait also ends at 10 s.
- **Health `query_timeout` per query:** `pool.query({ text, query_timeout })` is honoured (`client.js:702` reads the
  query's own value first). On timeout pg-pool releases the client with the error and destroys it; the next query got
  a fresh client.
- **Who gets `statement_timeout`:** every CLI and `main.ts` get their pool from the one `createPool`
  (`db/client.ts:3`, re-exported by `db/migrate.ts:9`). So the spec must add a second factory, or an option, for the
  migration pool. The doc already says "a separate pool". The CLIs keep the 10 s limit, which is fine: none does long
  work (`restore-bump` is 4 statements). `pg_dump` sets its own `statement_timeout = 0`, so the nightly dump is not
  affected.
- **No normal request comes near 10 s at pilot volume:** the heaviest write is the owner-day ingest, one
  `jsonb_to_recordset` upsert (`owner-view/ingest.ts:157-184`). Its body is capped at 8 MiB decoded
  (`OWNER_PUSH_DECODED_LIMIT`, `packages/events/src/owner-view/push.ts:10`). A 4.1 MB, 14-doc upsert took 108–137 ms
  locally. Even 10× slower on a 1-core $15 DB, it stays well under 10 s. Owner range reads are capped at 31 dates
  (`owner-view/reads.ts:60`). Config publish is about 17 short statements under a per-tenant advisory lock
  (`recipes/service.ts:172`). Owner login hashes with argon2 **before** it opens the transaction
  (`owner-auth/service.ts:174-176`).
- **Times:** every UTC↔PKT pair in decision 5, §8.2, §10.1 and §16 is right (PKT = UTC+5). `Tue 04:30–05:00 PKT` =
  `Mon:23:30-Tue:00:00` UTC. `Mon:23:30-Tue:00:00` matches Lightsail's `ddd:hh24:mi-ddd:hh24:mi` form; the doc
  already checks it after setting it and has a fallback. The fallback (backup `22:55-23:25`, reboot 22:50) does not
  overlap the dump (22:40) or the upgrade run (22:45).
- **needrestart on 24.04** restarts services directly, also from unattended-upgrades; unattended-upgrades installs
  only from the security pocket by default (Ubuntu Discourse, read 2026-12-16). So NodeSource and Caddy are not
  patched automatically, as §4.2 says.
- **Restore order §7.3** works with the code: `restore-bump` needs only the DB and runs no migrations
  (`cli/restore-bump.ts:11-45`); it takes `--tenant <id>`.
- **Code and spec references:** all line references in §1.1–§1.3 checked and correct, including
  `00_Foundation_Spec_v1.19.md:263-264, 1167-1170, 1912, 1919, 1722-1727`, README R1/R10 (`:123, :132`),
  `main.ts:10-24`, `env.ts:4-13`, `client.ts:3-5`, `pnpm-lock.yaml:1569`, `service.ts:28-31`, `tenant-scope.ts:66`,
  `owner-auth/service.ts:373`, `hub-registration/service.ts:64`, `client-dist.ts:9, 11`, `hub.service`, `cloud-admin.ts:112, 288-289`.
  31 migrations (`0001`–`0031`). `c6473330` is an ancestor of the branch head.
- **§13 cost:** $12 instance (2 GB, 2 vCPU, 60 GB, 3 TB) + $15 DB (1 GB, 40 GB, "no data encryption" on the pricing
  page) + 3 × 40 GB × $0.05 = $0–6 → $27–33. Singapore is **not** among the half-allowance regions (Mumbai, Sydney,
  Jakarta, Malaysia, Hong Kong, São Paulo). Staging $22 = $7 + $15; HA +$15. (Lightsail pricing page, read
  2026-12-16.)
- **§14 C-items:** C-1…C-9 (C-8 struck) match the body; C-3 is needed by §7.1-5 and §7.2-5; C-9 by §6.3 and §8.3.
  H-1 matches §11.6.
- **SHA-256 stale check, setgid + `UMask` with `User=` oneshot, `/bin/sh` forced command, `ln -sfn`:** the logic holds
  as written (setgid and the forced command were tested in run 3). The only gap is where the `.tmp` lives (CD4-7).
- **Emergency sheet:** Reboot first works once the unit is enabled (§4.1); browser SSH keep-list stays.

Not checked here (left to setup, as the doc already says): whether Lightsail accepts a window that crosses midnight or
two windows that touch; swap on the Lightsail image; DB encryption on the $15 plan; snapshot billing.
