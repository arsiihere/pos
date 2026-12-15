# Hostile review, run 3: `docs/design/deploy/cloud-deploy-design.md` v0.3

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716). The reviewer did not write the doc. Runs 1 and 2:
`docs/reviews/cloud-deploy-design_hostile_run1.md`, `_run2.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked.

How this was checked (all on 2026-12-16, on Ubuntu 24.04.5 with PostgreSQL 16, Node 22.23.5, age 1.1.1,
OpenSSH from Ubuntu 24.04, node-postgres **8.23.1** as locked in `pnpm-lock.yaml:1588`). Everything ran on a
throw-away Postgres on port 5499 and a throw-away `sshd` on port 2299. Both were stopped and removed afterwards. The
port-5433 test Postgres was not touched.
- All 31 cloud migrations applied, then `pg_dump -Fc | age -R` with `set -o pipefail`.
- A `pg_service.conf` with password and SSL settings, read by `psql` and `pg_dump`.
- The `restrict,command="cat …"` key for a user with `/usr/sbin/nologin` and for one with `/bin/sh`, by `ssh` and `scp`.
- File group rules for `poscloud` writing a file meant for `posbackup`.
- `query_timeout` on a pool, inside a transaction written the way the cloud code writes them.
- Node `--env-file` with two files.

**Verdict: APPROVE WITH FIXES.** v0.3 fixes most of run 2, and the design is close. But two things it adds do not
work as written. First, the new pool-wide `query_timeout` can make the cloud **commit the writes of a request that
already failed**. Tested: it happens with the current transaction code. Second, the laptop cannot see that the nightly
dump has stopped, so the silent failure that CD2-1 was about is back. Both fixes are a few lines of design text. Make
them in the doc before `backend-spec-writer` starts. The Minors and Nits can go straight into the spec.

Counts (new findings): Blocker 0 · Major 2 · Minor 6 · Nit 3.
Run-2 findings: 13 FIXED · 5 PARTIAL · 0 NOT FIXED. Run-1 spot-check: no fix undone.

---

## Run-2 findings: status in v0.3

| # | Status | Evidence |
|---|---|---|
| CD2-1 | PARTIAL | Fixed: bash with `set -euo pipefail`, a 100 KB floor, the "half of the previous" check, and `latest.age` moved only on success (§8.2). Not fixed: the laptop cannot tell an old dump from a new one, because the forced `cat` returns only bytes and no date → **CD3-2**. The group-`posbackup` file mode cannot be set the way it is written → **CD3-4**. |
| CD2-2 | PARTIAL | The `posbackup` user and the `restrict,command=` key are in (§8.2, §10.1). But a "no shell" system user (the `useradd --system` default, `/usr/sbin/nologin`) makes the forced command fail. Tested. And §16 still says "scp", which a forced `cat` cannot serve → **CD3-3**. |
| CD2-3 | PARTIAL | The hang is fixed: `query_timeout` 10 s, and the boot migration is exempt. But putting it **pool-wide** brings a worse failure with the existing transaction code → **CD3-1**. (Run 2 had advised against pool-wide.) |
| CD2-4 | PARTIAL | Restores now set a new alphanumeric password, and there are no quotes or comments in `cloud.env` (§3.3, §7.3, §8.3). Not adopted: "check public mode off" and "`psql … verify-full` on the new DB" for restored DBs. §3.6 (resize from a snapshot) has no password step at all, though §3.3 says snapshot DBs get a Lightsail password → **CD3-5**. |
| CD2-5 | FIXED | stop → bump → start (§7.3); C-9 `--env-file` (§6.3, §8.3-3); 5-minute rounding (§7.2-2). Small leftovers → **CD3-9**. |
| CD2-6 | PARTIAL | Each Lightsail job and the dump now has its own slot, and every UTC↔PKT conversion is right. But the OS package install runs at 11:00–12:00 PKT and restarts services, and the 23:40 reboot sits inside the Monday DB maintenance → **CD3-6**. |
| CD2-7 | FIXED | Reboot is the first lever. The keep-list (`ubuntu` + sudo, `TrustedUserCAKeys`) is there, tested at setup and at each drill (§10.2). The unit still needs an `[Install]` line for "starts by itself on boot" → **CD3-7**. |
| CD2-8 | FIXED | `pg_service.conf` at `0640 root:poscloud`. Tested: `psql` and `pg_dump` read the password, `sslmode` and `sslrootcert` from it, and nothing shows in the process list. Leftovers → **CD3-5** (two copies drift), **CD3-10** (wrapper details). |
| CD2-9 | FIXED | Namecheap, outside AWS (D-7). The re-pair note is in §8.4. |
| CD2-10 | FIXED | Marked unverified; keep 3 snapshots and read the bill (§8.2, §13). The totals disagree → **CD3-11**. |
| CD2-11 | FIXED | C-8 raises `credential_version`; rotate secrets only on a leak (§6.2). Now YAGNI → **CD3-8**. |
| CD2-12 | FIXED | `StartLimitIntervalSec=0` is in `[Unit]`, with the reason given (§4.1). |
| CD2-13 | FIXED | Linux confirmed (D-6). |
| CD2-14 | FIXED | Exact tarball contents; `tar --no-same-owner` + `chown -R root:root` (§7.1-3, §7.2-4). |
| CD2-15 | FIXED | Runbooks are RB-1 to RB-4; §17 uses them. |
| CD2-16 | FIXED | §15 reason corrected. |
| CD2-17 | FIXED | Golden snapshot and owner copy cut; 3 monthly snapshots. |
| CD2-18 | FIXED | Local PG 16 on the laptop, `pg_restore --no-owner --no-privileges` (§8.3-4). |

Run-1 spot-check (not undone): CD-3 (`RestartSec=5`, error listener), CD-11 (port 80), CD-12 (IPv6 off, no AAAA),
CD-17 (typed SHA-256), CD-18 (`node --env-file`, no `seed-demo`), CD-20 (`VITE_SUPPORT_PHONE` empty is handled,
`apps/client/src/app/support.ts:9`), CD-21 (global bundle), CD-26 (`redir / /owner/`) are all still in v0.3.

---

## New findings

### CD3-1 (Major): a pool-wide `query_timeout` lets the next request commit a failed request's writes
- **Section:** §3.3 "Pool", §14 C-6.
- **Evidence:**
  - node-postgres 8.23.1 `query_timeout` is a client-side timer (`pg/lib/client.js:702-731`). When it fires, the
    query is still running on the server. A query still **waiting in the client's queue** is removed and never sent.
  - The cloud's transaction helpers all follow one pattern: `BEGIN … catch → ROLLBACK → finally client.release()`.
    The release passes **no error** (`lib/idempotency.ts:20-40`, `cli/system-context.ts:17-31`,
    `hub-registration/service.ts:78-83`, `owner-auth/service.ts:186-191`, and others).
  - So if a statement inside a transaction takes more than about 20 s, it times out at 10 s. The `ROLLBACK` then
    waits behind it, times out too and is dropped unsent. The client goes back to the pool **still inside the open
    transaction**. The next request's `BEGIN … COMMIT` on that client then commits both its own writes and the failed
    request's writes.
  - Tested with pg 8.23.1 and PG 16 (`max: 1`, `query_timeout: 1000`, `INSERT` then `pg_sleep(2.5)` in a
    transaction, then a second ordinary transaction). The first request failed with "Query read timeout", which the
    API answers as a 5xx. The table then held **both** rows: `['next request', 'timed-out request']`.
  - A statement can take that long through a lock wait (`FOR UPDATE`, `pg_advisory_xact_lock` in
    `recipes/repository.ts:338`, `restaurant/repository.ts:613`) or a network stall that later recovers. It is rare
    at our scale. But when it happens, a config edit the owner was told had failed ends up half-saved, and nothing
    shows it. That is a T2 data-integrity problem, and the design is what adds the timer.
- **Fix:** C-6 becomes:
  1. Use **`statement_timeout: 10000`** in the pool config instead of a pool-wide `query_timeout`. The server
     cancels the statement, the transaction aborts properly, and `ROLLBACK` works. Tested: only the second request's
     row is committed.
  2. Keep `query_timeout` only on the health `SELECT 1` (a per-query config object), so a blackholed DB still gives
     503 fast. That keeps the C-6 test.
  3. As a backstop, every transaction helper calls `client.release(error)` on its error path, so a client that
     failed mid-transaction is destroyed. Tested: this alone also fixes it.
  4. The boot-migration pool has neither timeout (same exemption as now).
  5. Add the test above to C-6.

### CD3-2 (Major): the laptop cannot see that the nightly dump stopped, so CD2-1 is back
- **Section:** §8.2 "A failure leaves `latest.age` on the last good file, so the laptop sees an old date", "The
  laptop script … names it by the box's date … warning if the newest good file is older than 2 days"; §9 "Nightly
  dump" row.
- **Evidence:**
  - The forced command is `cat /var/backups/pos-cloud/latest.age`, so the laptop gets only the bytes. No file name,
    no date and no mtime come with them. "Names it by the box's date" cannot be done with this key.
  - If the dump fails every night (a wrong password after a restore, a DB moved by §3.6, `pg_dump` broken by an
    upgrade), `latest.age` keeps pointing at the last good file. The laptop pulls the **same old file** every day.
    It passes the 100 KB check, gets the laptop's date and looks fresh. No warning ever fires.
  - The only other signal is the box journal (`journalctl -u pos-cloud-dump`, §9), and nothing alerts on it.
  - So the off-AWS copy can silently go stale for weeks. D-4 and F-4 rely on that copy. This is the exact failure
    CD2-1 was raised for.
- **Fix (one line in §8.2, $0):** the laptop compares the SHA-256 of each pull with the previous pull.
  - `age` uses a fresh random file key on every run, so two different dumps never match, even when the data is the
    same. Tested: the same input encrypted twice gave two different hashes.
  - An identical hash means "the box made no new dump". The laptop then does not keep the file, and it warns when the
    last **new** file is more than 2 days old (by the laptop's own clock).
  - Another way: make the forced command a small script that prints the target's name first. The hash check is
    simpler and needs no change on the box.

### CD3-3 (Minor): as worded, the `posbackup` pull cannot work
- **Section:** §8.2 "The pull user" ("no shell sudo, no password"), §16 ("daily scp pull").
- **Evidence (tested with Ubuntu 24.04 OpenSSH, `UsePAM yes`):**
  - `sshd` runs a forced command through the user's login shell. With `/usr/sbin/nologin` (the default for
    `useradd --system` / `adduser --system`), `ssh posbackup@host` exits 1 and prints "This account is currently not
    available." **into the output file**.
  - With `/bin/sh` it works. The dump is returned, and any other command the client asks for is ignored (it still
    gets the dump).
  - A locked password (`!` in shadow) does not block key login with `UsePAM yes`.
  - `scp` (both the legacy and the SFTP mode) fails against this key. Only `ssh … > file` works, as §8.2 says, but
    §16 says "scp".
- **Fix:**
  - §8.2: "`posbackup` has login shell `/bin/sh` (the forced command is all it can run), a locked password, no
    sudo."
  - §16: "daily ssh pull".
  - RB-4: setup ends by running the real laptop pull once and checking the result with `age -d` from the password
    manager key.

### CD3-4 (Minor): the dump script cannot give its files group `posbackup`, and two edge cases are undefined
- **Section:** §8.2 "The dump script".
- **Evidence:**
  - The script runs as `poscloud`. A user can only `chgrp` a file to a group they belong to. Tested:
    `chgrp posbackup` as `poscloud` gives "Operation not permitted". With `set -e` the script then fails every night,
    and CD3-2 hides that.
  - Tested: a setgid directory `2750 poscloud:posbackup` with `umask 027` gives new files
    `-rw-r----- poscloud posbackup` with no `chgrp`.
  - "At least half the size of the previous good dump" does not say what happens on the first run, when there is no
    previous dump.
  - "Delete dumps older than 7": if dumps fail for more than 7 days, a delete by age also removes the file
    `latest.age` points to.
- **Fix:**
  - Directory `/var/backups/pos-cloud` is `2750 poscloud:posbackup`. The unit sets `UMask=0027`, `User=poscloud`,
    `Type=oneshot`. No `chgrp`.
  - The first run skips the relative check (the 100 KB floor still applies).
  - Keep the newest 7 files, and never delete the target of `latest.age`.

### CD3-5 (Minor): a new database (restore, resize, rebuild) silently loses what setup did to the old one
- **Section:** §3.3, §3.6, §7.3-2, §8.4; CD2-4 leftovers.
- **Evidence:**
  - Every restore and resize makes a **new** DB. `CreateRelationalDatabaseFromSnapshot` (PITR and snapshot) has no
    password, backup-window or maintenance-window parameter. `publiclyAccessible` has no stated default. (Lightsail
    API reference, copy dated 2026-10-28.)
  - "Databases created from a snapshot are configured to use a strong password created by Lightsail." (Lightsail
    "create a database from a snapshot" page, copy dated 2026-11-18.)
  - Lightsail metric alarms belong to one resource. The DB free-storage and DB CPU alarms (§9) stay on the old DB.
  - §3.6 (resize) says only "set `DATABASE_URL` to the new endpoint". It sets no new password, even though §3.3 says
    snapshot DBs get a Lightsail one. It does not update `pg_service.conf`. So the nightly dump keeps dumping the
    **old** DB for the 7 days before it is deleted, and then fails. With CD3-2, nobody notices either.
  - The DB credentials now live in two files (`cloud.env` and `pg_service.conf`) that must be edited by hand
    together.
- **Fix:**
  - RB-4 gets one "new database checklist". §3.6, §7.3 and §8.4 all call it: set an alphanumeric password; public
    mode off; backup and maintenance windows to the decision-5 slots; the two DB alarms; `SHOW fsync…`;
    `psql verify-full`.
  - Then one script (`pos-cloud-set-db <endpoint> <password>`) writes **both** `DATABASE_URL` in `cloud.env` and the
    `pos` entry in `pg_service.conf`, so they cannot drift.

### CD3-6 (Minor): two OS jobs still run outside their slot
- **Section:** §0.2-5 table, §10.1 "OS updates", §16.
- **Evidence:**
  - Ubuntu 24.04's `apt-daily-upgrade.timer` is `OnCalendar=*-*-* 6:00`, `RandomizedDelaySec=60m` (read from the
    24.04 package). On a UTC box, unattended-upgrades therefore installs at **11:00–12:00 PKT**. Only the reboot is
    moved to 23:40.
  - Since 24.04, `needrestart` restarts every service using a replaced library at the end of each APT run, including
    unattended-upgrades. ("`needrestart` changes in Ubuntu 24.04: service restarts", Ubuntu Discourse, read
    2026-12-16.) A glibc or OpenSSL update therefore restarts `pos-cloud` and Caddy at lunch time. That is about 10 s
    of cloud downtime plus a boot migration check, outside the window decision 5 was made for.
  - The reboot at 23:40 UTC falls inside the Monday maintenance slot (23:30–00:00). It is harmless (the cloud is
    down then anyway), but it breaks "one slot per job".
  - Lightsail's formats are `ddd:hh24:mi-ddd:hh24:mi` (maintenance) and `hh24:mi-hh24:mi` (backup), in UTC, at
    least 30 min, "must not overlap" (Lightsail windows page, copy dated 2026-10-24). The two-day format can express
    `Mon:23:30-Tue:00:00`, but the page neither shows a window crossing midnight nor says whether windows that touch
    (backup ends 23:30, maintenance starts 23:30) count as overlapping.
- **Fix:**
  - Setup overrides `apt-daily-upgrade.timer` to `OnCalendar=*-*-* 22:45` with `RandomizedDelaySec=0`, and sets
    `Automatic-Reboot-Time "22:55"`. Both then sit between the dump and the DB backup.
  - Setup sets the windows with `Mon:23:30-Tue:00:00` and `23:00-23:30` and reads them back with
    `get-relational-database`. If either is refused, use backup `22:55-23:25` and move the reboot to 22:50.

### CD3-7 (Minor): nothing says the service and the timer start at boot
- **Section:** §4.1 (lists `[Unit]` and `[Service]` only), §8.2 timer, §10.2-1 "The service starts by itself on
  boot", §10.1 automatic reboot.
- **Evidence:** the design names no `[Install]` section and no `systemctl enable`. A spec that copies §4.1 gives a
  unit that stays **stopped** after every reboot. That breaks the owner's first lever and every automatic security
  reboot, which leave the cloud down until the uptime check pages someone. The dump timer has the same gap
  (`WantedBy=timers.target`).
- **Fix:**
  - §4.1 adds `[Install] WantedBy=multi-user.target` and `systemctl enable pos-cloud`.
  - §8.2 adds `[Install] WantedBy=timers.target` and `systemctl enable --now pos-cloud-dump.timer`.
  - The setup test of the emergency sheet (§10.2) uses the real Reboot button, not only the SSH restart.

### CD3-8 (Minor, YAGNI): C-8 `revoke-owner-sessions` duplicates what already exists
- **Section:** §6.2, §14 C-8.
- **Evidence:**
  - The owner's own change-password raises `credential_version` and revokes **every** refresh token
    (`owner-auth/repository.ts:146-160`; 01b §6.11 step 5).
  - `reset-owner-password` does the same, plus a forced change (`cli/reset-owner-password.ts:59-70`).
  - P1 has a single owner per tenant (01b, review 1 M8 / Q10 option a), so "every owner of a tenant" adds nothing.
  - The §6.2 example "an ex-manager knew the password" is not even solved by signing out: they just sign in again.
    The password must change.
  - On a secret leak, rotating `JWT_SECRET` already kills every access token. Refresh tokens are looked up by hash,
    not by the secret (`service.ts:355-385`).
  - "The spec checks the N1 lock-notice side effect" points at nothing: raising `credential_version` touches no other
    column.
- **Fix:** cut C-8. §6.2 becomes:
  - **Phone lost:** the owner changes his password in the app (every other session ends), or the developer runs
    `reset-owner-password`.
  - **Secret leaked:** rotate both secrets, restart, and also run `reset-owner-password` if tokens may have leaked.

  Revisit C-8 when a tenant has more than one owner.

### CD3-9 (Nit): restore leftovers from CD2-5
- **Section:** §7.3-2, §6.3.
- **Evidence:**
  - `restore-bump` runs from `current`, which still points at the **new** release (whose migration was just rolled
    back), before the folder switch. Today the CLI only touches tables both releases have (`restore-bump.ts:17-40`),
    so it works. But the code should match the schema it runs against.
  - Run 2's "the CLI prints which DB host it is about to touch" was not adopted. That line guards the drill against
    bumping production by mistake.
- **Fix:**
  - Order: stop → new DB → `pos-cloud-set-db` (CD3-5) → **switch `current`** → `restore-bump` per tenant → start.
  - `pos-cloud-cli` prints the DB host before it runs.

### CD3-10 (Nit): `pos-cloud-psql` details
- **Section:** §6.3 third bullet.
- **Evidence:**
  - `psql` has no `--service` option. Tested: "unrecognized option '--service'". The wrapper must turn
    `--service drill` into `PGSERVICE=drill`.
  - `pg_service.conf` is `0640 root:poscloud`, so the developer's own user cannot read it. The wrapper must run
    through `sudo`. `sudo`'s `env_reset` drops a `PGSERVICEFILE` set before `sudo`, so it must be set after it
    (`sudo -u poscloud env PGSERVICEFILE=… PGSERVICE=… psql`), as `pos-cloud-cli` already does with `sudo -u
    poscloud`.
- **Fix:** say this in §6.3. It is one line each.

### CD3-11 (Nit): stale or inconsistent text
- **Cost:** §0.2-3 says "≈ $28–30/month (§13)". §13 says "≈ $27–33" (12 + 15 + 0–6). Use $27–33 in both.
- **SSH:** §10.1's firewall row and §16 ("22 dev IP or key-only") still give "the developer's IP (if static)" as an
  option. Decision 6 settled it: open to all, key-only. Also, decision 6's "no static IP" means the developer's home
  IP, while §5 keeps a Lightsail **static IP** for the box. Write "the developer has no fixed IP", so the owner does
  not read it as "the box has no static IP".
- **`HOST`:** §6.1's `cloud.env` table lists `PORT` and `HUB_MIN_VERSION` but not `HOST=127.0.0.1` from C-2. If it is
  left out, Node listens on `0.0.0.0`. The firewall still blocks port 3000, but C-2 would then do nothing.
- **CD2-13:** §17.2's outcome still says "timer per OS". D-6 makes it Linux only.

---

## YAGNI check (3-branch pilot)

- **Cut:** C-8 (CD3-8).
- **Keep:** everything else is sized right: one box, one DB, systemd, Caddy, PITR + 3 monthly snapshots + one
  nightly encrypted dump pulled off AWS, an uptime checker, Lightsail alarms, no staging, a manual deploy. The
  relative-size check in the dump costs one line. The port-3001 drill copy proves a restored DB boots. C-9 is one
  wrapper flag.
- Nothing in §15 needs to move back in.

---

## Verified correct

Local tests (2026-12-16):
- **Times:** every UTC↔PKT pair in decision 5, §8.2, §10.1 and §16 is right (PKT = UTC+5, no daylight saving).
  `Tue 04:30–05:00 PKT` = `Mon 23:30–00:00 UTC`.
- **Service file:** `psql` and `pg_dump` 16 read `host`, `port`, `dbname`, `user`, **`password`**, `sslmode` and
  `sslrootcert` from a `pg_service.conf` given by `PGSERVICEFILE` + `PGSERVICE` (`-w`, no prompt, no password in
  the process list). `sslmode=verify-full` from the file is applied (it refused a server without SSL). The app does
  not need it: node-postgres reads only `DATABASE_URL`.
- **Dump size on day 1:** after all 31 migrations with no data, `pg_dump -Fc` is **181 KB** (181.5 KB after
  `age`). The 100 KB floor will not fail an honest dump on day 1. An empty pipe (failed `pg_dump`) gives about
  200 bytes, so the floor catches it. With `set -o pipefail` the job exits non-zero.
- **age:** 1.1.1 (Ubuntu 24.04) accepts `-R` with a file made by `age-keygen -y` (one `age1…` line).
- **Symlink:** `ln -sfn` in coreutils 9.4 is atomic. `strace` shows `symlinkat` to a temp name, then `renameat`
  over `latest.age`.
- **Forced command:** with `/bin/sh`, `restrict,command="cat …"` returns the file and ignores any other command.
  Key login works with a locked password under `UsePAM yes`.
- **Node `--env-file`:** with two files, the later one wins for the same key; a variable already in the environment
  beats both. So C-9 works whether the wrapper replaces `cloud.env` or adds the second file after it, as long as it
  runs under `sudo` (which resets the environment).
- **node-postgres 8.23.1:**
  - `query_timeout` fires.
  - On the `pool.query()` path, pg-pool calls `client.release(err)`, which destroys the client. The CD3-1 problem
    is only on the `pool.connect()` + `BEGIN` path.
  - A per-query `query_timeout: 0` **cannot** switch the pool's timeout off, because `0` is falsy and falls back
    (`client.js:702`). The migration exemption therefore needs its own pool, which is easy: `migrate()` takes a pool
    (`db/migrate.ts:35-39`). `main.ts` can create a one-connection pool with no timeouts, run `migrate`, `end()` it,
    then create the app pool. Implementable as designed.
  - `statement_timeout` in the pool config cancels on the server and leaves the next transaction clean (tested).

Code:
- `restore-bump` runs no migrations and needs only the DB, so it runs fine with `pos-cloud` stopped and `cloud.env`
  already pointing to the new DB (§7.3 order works).
- The JWT guard and refresh both compare `credential_version` (`plugins/tenant-scope.ts:66`,
  `owner-auth/service.ts:373`), as §6.2 says.
- The CLIs all use `createPool` (`cli/*.ts`), so they get the same pool settings as the app. That is fine with
  `statement_timeout` 10 s: none does long work.

Web (read 2026-12-16):
- Lightsail window formats and rules: `ddd:hh24:mi-ddd:hh24:mi` / `hh24:mi-hh24:mi`, UTC, ≥ 30 min, no overlap,
  set with `aws lightsail update-relational-database`.
  <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-changing-preferred-maintenance-and-backup-windows.html>
  (copy dated 2026-10-24).
- Snapshot and PITR DBs get a Lightsail-made password; a larger plan can be picked, a smaller one cannot.
  <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-creating-a-database-from-snapshot.html>
  (copy dated 2026-11-18).
- `CreateRelationalDatabaseFromSnapshot` parameters: no password and no window parameters; `publiclyAccessible`
  has no stated default.
  <https://docs.aws.amazon.com/lightsail/2016-11-28/api-reference/API_CreateRelationalDatabaseFromSnapshot.md>
  (copy dated 2026-10-28).
- Ubuntu 24.04 `needrestart` restarts affected services after APT runs, including unattended-upgrades.
  <https://discourse.ubuntu.com/t/needrestart-changes-in-ubuntu-24-04-service-restarts/44671>.

Not checked here (left to the setup, as the design already says): whether Lightsail accepts a maintenance window
that crosses midnight, or two windows that touch (CD3-6 gives the check and a fallback); swap on the Lightsail image;
DB encryption on the $15 plan; snapshot billing.
