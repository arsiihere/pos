# Hostile review, run 2: `docs/design/deploy/cloud-deploy-design.md` v0.2

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716). The reviewer did not write the doc. Run 1:
`docs/reviews/cloud-deploy-design_hostile_run1.md`. The owner decisions of 2026-12-16 (Singapore, $15 DB,
`pos.linecard.co`, daily laptop pull, Node 24 as separate work) are taken as given. Only their consequences are
checked here.

How this was checked:
- The release build was run for real: a clean `git archive` of HEAD, pnpm 12.15.0, `pnpm install --frozen-lockfile
  --prod --filter @pos/cloud...`. With `tsx` moved to `dependencies` (C-7), the app was started from a
  `releases/<x>` folder through a `current` symlink, as user `poscloud`, with `node --env-file` reading a
  `0640 root:poscloud` file. Postgres was a local PG 16.
- node-postgres 8.23.1 pool timeouts were tested by freezing Postgres with SIGSTOP.
- `pg_dump | age` failure behaviour was tested.
- Web facts were checked on 2026-12-16. Some AWS pages came back as cached copies; their fetch dates are given.

**Verdict: APPROVE WITH FIXES.** v0.2 fixes most of run 1, and the release build works as written once C-7 is
done. But the new off-AWS backup (the reason for D-4) can fail silently, and its laptop pull weakens SSH. Fix the
2 Major findings in the doc before `backend-spec-writer` starts. The Minors can go into the spec.

Counts (new findings): Blocker 0 · Major 2 · Minor 9 · Nit 7.
Run-1 findings: 25 FIXED · 4 PARTIAL · 0 NOT FIXED.

---

## Run-1 findings: status in v0.2

| # | Status | Evidence |
|---|---|---|
| CD-1 | FIXED | Owner gave the reason (D-1). R10 is replaced by the new R40 (R-1). R40 is the next free number (`docs/specs/README.md:161` ends at R39). The UAE is noted as a later market (§0.1). |
| CD-2 | FIXED | The free-tier claim is gone (§2). A paid plan from day 1 is required (§0.2-1). |
| CD-3 | PARTIAL | Added: the `'error'` listener, `RestartSec=5`, the DB windows in UTC. But the C-6 connection timeout does not stop a hung query on an open connection, so the C-6 test "blackholed DB → 503 within the timeout" fails as written → **CD2-3**. `StartLimitIntervalSec` has no section named, and is not needed → **CD2-12**. |
| CD-4 | FIXED | Verified by running it (see "Verified correct"). Small gaps are in **CD2-14**. |
| CD-5 | PARTIAL | `restore-bump --tenant <id>` is now in §7.3, §8.3, §8.4 and D-3, and the flag matches the CLI (`restore-bump.ts:51-62`). But §7.3 starts the service **before** the bump. That breaks its own rule "before hubs reconnect". And the §8.3 drill cannot point the wrapper at the copy → **CD2-5**. |
| CD-6 | FIXED | The claims now match `service.ts:355-385`. A simpler lever exists → **CD2-11**. |
| CD-7 | PARTIAL | There is now a nightly dump, a daily pull and a go-live gate (decision 10). But the dump can fail silently, and the pull needs an unattended admin key → **CD2-1**, **CD2-2**. |
| CD-8 | FIXED | Adds `postgresql-client-16`, `pos-cloud-psql`, `pos-cloud-cli`, and runbook updates (§14 D-1). The wrapper still has to say how it reads the URL → **CD2-8**. |
| CD-9 | FIXED | Accepted as a dated risk: "upgrade before 2027-04-30" (§4.3, D-5, N-1). Node and Caddy are patched by hand each month. |
| CD-10 | FIXED | The encryption conflict is stated and checked at setup (§3.2). The resize runbook is timed once (§3.6). Restored DBs get a new password → **CD2-4**. |
| CD-11 | FIXED | Ports 80 and 443 are open (§5, §10). |
| CD-12 | FIXED | No AAAA record, and IPv6 off. Lightsail can turn IPv6 off on an instance (verified, see below). |
| CD-13 | FIXED | Times are in UTC with PKT shown, there is a `timedatectl` check, and the hours are asked (decision 5). But too many jobs now share one hour → **CD2-6**. |
| CD-14 | FIXED | Decision 4. |
| CD-15 | FIXED | Set to `0.0.0` and stated as unused (§1.1, §11.5). |
| CD-16 | FIXED | H-1 now only warns, exempts loopback, and never refuses to boot (§11.6). |
| CD-17 | FIXED | The operator types the SHA-256 from the run summary, and the `RELEASE` commit is checked (§7.2-1). |
| CD-18 | FIXED | `node --env-file` was tested as `poscloud` with `0640 root:poscloud`, and it works. The allow-list leaves out `seed-demo`. |
| CD-19 | FIXED | NodeSource `22.x` plus an `engines` check (§4.2). |
| CD-20 | FIXED | A repo variable plus decision 8. |
| CD-21 | FIXED | The global bundle, proven with `psql … verify-full` at setup (§3.3). |
| CD-22 | FIXED | `max` 5, a 5 s connect timeout, `max_connections` recorded, and swap. The timeout semantics are covered in CD2-3. |
| CD-23 | PARTIAL | Root MFA on 2 devices, the registrar, the card and the emergency sheet are all in. But the sheet depends on Lightsail browser SSH, which SSH hardening can break → **CD2-7**. |
| CD-24 | FIXED | Public mode, push and the storage estimate are now marked or checked. The final snapshot on delete is in. One new unsourced cost item → **CD2-10**. |
| CD-25 | FIXED | gzip and `.gitignore` are cut. Snapshots and rehearsals are only for migrations that rewrite data. |
| CD-26 | FIXED | `redir / /owner/` matches only `/` exactly, so `/v1/*` is not touched (Caddy docs, below). |
| CD-27 | FIXED | One sentence (§7.2). |
| CD-28 | FIXED | `service.ts:28-31` and `cloud-admin.ts:112` are right. |
| CD-29 | FIXED | §8.1. |

---

## New findings

### CD2-1 (Major): the nightly dump can fail every night while every check stays green
- **Section:** §8.2 "Nightly dump", §9 "Nightly dump" row, §14 (`pos-cloud-dump.service`).
- **Evidence:**
  - Tested on 2026-12-16 with pg_dump 16.15 and age: `sh -c "pg_dump -Fc '<url with wrong password>' | age -r <pub> > d.age"` exits **0** and writes a fresh **200-byte** file. With `bash -o pipefail` it exits 1. A systemd `ExecStart` pipe needs a shell, and `/bin/sh` on Ubuntu is dash, which has no `pipefail`.
  - The only check is on the laptop: "newest file's date … older than 2 days → warns" (§9). A broken dump has today's date. The laptop has no private key (it is in the password manager, §6.1), so it cannot check the content either.
  - The design also never says where `pg_dump` gets its credentials, which user runs it, or what mode the output files get. If the job runs as `poscloud` with a `0600` umask, the pulling SSH user cannot read the files.
  - Result: the off-AWS copy, which D-4 and F-4 rely on, can be empty for weeks. Nobody would notice until the restore drill, or until the AWS account is lost.
- **Fix:**
  - `pos-cloud-dump.service`: `Type=oneshot`, `User=poscloud`, `EnvironmentFile=/etc/pos-cloud/cloud.env`, and `ExecStart=/opt/pos-cloud/bin/pos-cloud-dump` (a bash script with `set -euo pipefail`).
  - The script runs `pg_dump -Fc "$DATABASE_URL" | age -R /etc/pos-cloud/backup.pub > tmp`. It refuses a file below a floor size (for example 50 % of the previous file). Only then does it rename the file and point `latest.age` at it.
  - The output directory is `0750 poscloud:posbackup` (see CD2-2).
  - The laptop warns on both age **and** size.
  - The restore drill (§8.3-4) decrypts the newest file, so a bad file is caught at least every 6 months.

### CD2-2 (Major): "no new keys" means the laptop runs the developer's sudo key unattended
- **Section:** §8.2 "Daily pull" row ("$0, no new keys"), §0.2-6, §10.1 SSH row.
- **Evidence:**
  - The pull is a scheduled job on the laptop (§8.2). The box allows "one key per person" (§10.1), and the developer's user has sudo (needed for `pos-cloud-deploy`, `pos-cloud-cli`).
  - So the timer either uses that key with no passphrase, and a stolen laptop then gets sudo on the production box, or it cannot unlock the key and the pull stops. Only the 2-day warning would show it.
  - If decision 6 ends as "port 22 open to all" (likely on a dynamic home IP), that key is the only thing between the internet and root.
- **Fix:**
  - Add one pull-only user `posbackup` with no sudo, no shell login and its own key.
  - Its `authorized_keys` line: `restrict,command="cat /var/backups/pos-cloud/latest.age" ssh-ed25519 …`.
  - The laptop runs `ssh posbackup@pos.linecard.co > pos-cloud-<date>.age`. This also removes the "scp the newest file" globbing.
  - Cost: $0. The developer's own key keeps its passphrase.

### CD2-3 (Minor): the C-6 connection timeout does not stop a hung query, so its own test fails
- **Section:** §3.3 pool, §9 health row ("needs C-6's timeout so it does not hang"), §14 C-6 test.
- **Evidence:**
  - Tested with pg 8.23.1, `max: 5`, `connectionTimeoutMillis: 5000`. One `SELECT 1` was run, leaving one idle client. Postgres was then frozen (SIGSTOP), as a blackholed DB would be. The next `pool.query('select 1')` was **still hanging after 15 s**.
  - `connectionTimeoutMillis` covers only opening a connection or waiting for a free client. An idle client is reused, and its query has no limit.
  - With `query_timeout: 5000` it failed at **5.0 s** with "Query read timeout".
  - The uptime checker still sees a hang as "down", so monitoring works. But the spec test as written cannot pass, and every request hangs until TCP gives up.
- **Fix:** C-6 adds a client-side `query_timeout` on the health query only (a per-query config object), plus `keepAlive: true` on the pool. Do **not** set `query_timeout` pool-wide: a migration longer than the limit would be cut off client-side.

### CD2-4 (Minor): restored databases get a Lightsail-made password, which breaks the "letters and digits only" rule
- **Section:** §3.3 password rule; §3.6, §7.3, §8.3, §8.4 restore steps.
- **Evidence:**
  - The Lightsail PITR page says databases created from a point-in-time backup "are configured to use a strong password created by Lightsail" (fetched copy dated 2026-11-20). <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-creating-a-database-from-point-in-time-backup.html>
  - Tested with Node 22.23: `--env-file` treats `#` in an unquoted value as a comment (`X=a#b` → `a`). systemd's `EnvironmentFile` keeps `a#b`. So a generated password with `#` gives the service and the CLIs **different** passwords, and `%`, `@` or `/` break the URL.
  - The same page does not say whether a restored DB starts in private mode.
- **Fix:** every restore and resize step adds, before editing `DATABASE_URL`:
  1. set a new alphanumeric master password on the new DB;
  2. check that public mode is off;
  3. run `psql … verify-full -c 'select 1'`.

### CD2-5 (Minor): the restore order and the drill do not do what they claim
- **Section:** §7.3 "Restore", §8.3 step 3, §8.4 "Rebuild".
- **Evidence:**
  - §7.3 order: set `DATABASE_URL` → **deploy the previous release** (which restarts the service) → `restore-bump` "before hubs reconnect". The service is already up, so hubs poll within 60 s and may push owner-day docs under the restored, possibly reused `branch_owner_sync.generation`. The CLI notes that reuse (`restore-bump.ts:32-33`). Config itself is safe: hubs ignore lower versions (`docs/manual-test-01a.md:205-206`).
  - §8.3-3: "run `restore-bump` against **the copy**". But `pos-cloud-cli` always loads `/etc/pos-cloud/cloud.env` (§6.3). Run as written, it bumps **production**: every hub re-pulls config, and production's owner-sync generation goes up.
  - PITR is in 5-minute steps (same AWS page). "PITR to the UTC time printed" must round **down**, or the restored DB already holds the migration.
- **Fix:**
  - §7.3 and §8.4 become: `systemctl stop pos-cloud` → set URL → switch folder → `pos-cloud-cli restore-bump --tenant <id>` per tenant (tenant list from `pos-cloud-psql`) → `systemctl start`.
  - `pos-cloud-cli` gets `--env-file <path>` for the drill copy, and prints which DB host it is about to touch.
  - Pick the 5-minute mark at or before the printed time.

### CD2-6 (Minor): one hour holds four jobs that cannot all fit
- **Section:** §0.2-5, §3.1, §7.2, §10.1 "OS updates", §16.
- **Evidence:**
  - The Lightsail backup window and maintenance window are each at least 30 minutes, in UTC, and "cannot overlap" (fetched copy dated 2026-10-24). <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-changing-preferred-maintenance-and-backup-windows.html>
  - Inside 00:00–01:00 they use the whole hour. So every deploy runs during the daily DB backup or the weekly DB maintenance. The OS auto-reboot is also at exactly 00:00.
  - A migration cut off by DB maintenance rolls back (`migrate.ts` has one transaction per file), but then the unit loops every 5 s until the DB returns. The operator sees FAILED with no clear cause.
- **Fix:** give each job its own slot, for example:
  - deploys 23:00–23:30 UTC (04:00–04:30 PKT);
  - dump 23:40;
  - DB backup 00:00–00:30 daily;
  - DB maintenance Monday 00:30–01:00;
  - OS reboot 00:30.

  Check these against the restaurant's real hours (decision 5).

### CD2-7 (Minor): the owner's emergency sheet can be broken by the SSH hardening
- **Section:** §10.2, §10.1 SSH row ("key-only … one key per person"), §14 D-4.
- **Evidence:**
  - Lightsail browser SSH needs the system key `/etc/ssh/lightsail_instance_ca.pub` and the `TrustedUserCAKeys` line in `sshd_config`. A wrong setup gives `CLIENT_UNAUTHORIZED [769]`. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-securing-linux-unix-amazon-ec2-instances.html> (copy dated 2026-11-03); <https://repost.aws/knowledge-center/lightsail-resolve-ssh-console-errors>
  - Browser SSH logs in as `ubuntu`. The sheet's `sudo systemctl restart` works only while `ubuntu` keeps passwordless sudo (the Ubuntu cloud-image default).
  - A setup that replaces `sshd_config` or removes `ubuntu` "for one key per person" silently breaks the owner's only lever.
- **Fix:** the setup runbook says: keep `TrustedUserCAKeys` and the `ubuntu` user with its sudo. As the last setup step, and in each 6-monthly drill, test the sheet end to end: browser SSH as root's console session → `sudo systemctl restart pos-cloud` → health ok.

### CD2-8 (Minor): `pos-cloud-psql` and the dump job do not say how they read the URL
- **Section:** §6.3 second bullet, §8.2.
- **Evidence:**
  - §6.3 fixes this for `node` only. The obvious shell way (`. /etc/pos-cloud/cloud.env`) brings back CD-18 (`$` and backticks expanded).
  - `psql "<url>"` also puts the DB password in the process arguments, which any local user can read in `/proc/<pid>/cmdline` while psql runs.
- **Fix:** the wrapper gets the URL with `node --env-file=… -p process.env.DATABASE_URL`. It splits the URL into `PGHOST`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`, `PGSSLMODE` and `PGSSLROOTCERT` (environment variables, not arguments) and then runs `psql`. The dump unit uses systemd `EnvironmentFile=` (CD2-1).

### CD2-9 (Minor): "AWS account lost" assumes the DNS for linecard.co is outside that account
- **Section:** §8.4 last bullet, §0.2-2.
- **Evidence:**
  - The rebuild says "`pos.linecard.co` points to the new IP". The design never says where the linecard.co zone is hosted. Run 1 checked Lightsail DNS zones, so it may be Lightsail DNS or Route 53 in the **same** account. If so, losing the account also loses DNS, and every hub is cut off until the domain is moved.
  - Separately: a hub paired or re-paired after the newest dump has a key that is not in the dump, so it must be paired again. The claim "hubs keep their branch API keys" is otherwise right: keys are an unkeyed `sha256` (`hub-registration/service.ts:64`, `tenant-scope.ts:75`).
- **Fix:**
  - Decision 2 also asks "where is the linecard.co DNS hosted?" It must be **outside** this AWS account (registrar DNS or another provider).
  - §8.4 adds: "a hub paired after the dump is paired again".

### CD2-10 (Minor): the snapshot cost depends on a billing rule nobody has checked
- **Section:** §8.2 "Monthly snapshot … 12 months", §13 "~1–3".
- **Evidence:**
  - The Lightsail pricing page and FAQ (copies dated 2026-12-14 and 2026-12-15) give $0.05/GB-month. For **database** snapshots they do not say whether the size is the used data or the plan's 40 GB.
  - The incremental rule is stated only for instance snapshots. A re:Post answer says instance snapshots are billed on their compressed used size.
  - If DB snapshots bill at 40 GB, 12 kept snapshots cost about $24/month by month 12. That nearly doubles the $28–30 total.
- **Fix:** mark it *(unverified)*. After the first monthly snapshot, read the bill. If it is billed by plan size, keep 3 monthly snapshots: the laptop already keeps 30 days and PITR keeps 7.

### CD2-11 (Minor, YAGNI): C-8 is heavier than the lever that already exists
- **Section:** §6.2, §14 C-8.
- **Evidence:**
  - Every owner JWT request checks `owner.credential_version !== claims.cv` (`plugins/tenant-scope.ts:66`), and every refresh checks it too (`owner-auth/service.ts:373`).
  - Raising `owner_users.credential_version` therefore signs owners out at once. It needs no secret rotation, no edit of `cloud.env` and no restart.
  - §6.2's three steps (revoke refresh tokens, rotate `JWT_SECRET`, restart) are only needed when a **secret** has leaked.
- **Fix:** C-8 `revoke-owner-sessions` raises `credential_version` (and writes `config_audit` like `reset-owner-password`), after checking the N1 notice side effect. Rotate `JWT_SECRET` and `REFRESH_TOKEN_SECRET` only on a secret leak.

### CD2-12 (Nit): `StartLimitIntervalSec` has no section named and is not needed
- **Section:** §4.1.
- **Evidence:**
  - `StartLimitIntervalSec=` is a `[Unit]` option (systemd.unit(5), freedesktop.org, copy dated 2026-12-15). A spec writer who copies the bullet list into `[Service]` gets an ignored key.
  - With `RestartSec=5`, the default limit (5 starts in 10 s) can never trip anyway.
  - `After=time-sync.target` does not wait for a synced clock unless `systemd-time-wait-sync.service` is enabled. The setup `timedatectl` check is the real guard (fine).
- **Fix:** either put `StartLimitIntervalSec=0` explicitly in `[Unit]`, or drop it and say why `RestartSec=5` is enough.

### CD2-13 (Nit): the laptop pull assumes the laptop runs Linux
- **Section:** §8.2 ("systemd user timer with `Persistent=true`").
- **Fix:** write the pull as a plain script and schedule it per OS (systemd timer on Linux, launchd on macOS). The script logic does not change with the laptop.

### CD2-14 (Nit): the release tarball's contents and extraction owner are not defined
- **Section:** §7.1-3, §7.2-4.
- **Evidence:**
  - "Keep the repo layout" in a clean checkout packs everything: `docs/`, `apps/hub`, `apps/tablet`, `apps/client/src`, the tests.
  - GNU `tar` run as root keeps the archive's owner. The CI runner is uid 1001, which on the box is usually the first named user, so that user would own the release code.
- **Fix:**
  - Pack only `apps/cloud`, `packages/domain`, `packages/events`, `node_modules`, `apps/client/dist/owner` and `RELEASE`. The tested layout runs with these.
  - Extract with `tar --no-same-owner` and then `chown -R root:root`.

### CD2-15 (Nit): the labels D-1 to D-5 mean two different things
- **Section:** §0.1 (owner decisions D-1–D-5), §14 runbooks (D-1–D-4), §17 ("D-3").
- **Fix:** rename the runbook items RB-1 to RB-4.

### CD2-16 (Nit): §15's reason for leaving out automated snapshots is wrong
- **Section:** §15 row "Automated AWS snapshots / S3 copies".
- **Evidence:** Lightsail automatic **instance** snapshots are a console switch and need no API keys (Lightsail automatic snapshots page, run 1).
- **Fix:** the reason is "the setup script rebuilds the box; the data is in the DB". The conclusion stays.

### CD2-17 (Nit, YAGNI): three backup layers add little
- **Section:** §8.2.
- **Evidence:**
  - The "golden" instance snapshot repeats the setup script, which must work anyway (§8.4).
  - The owner's monthly USB copy is a fourth copy of the same dump, and it is manual toil.
  - Keeping 12 monthly DB snapshots when the laptop keeps 30 days is more than needed (see CD2-10).
- **Fix:**
  - Cut the golden snapshot, or take it only before major OS upgrades.
  - Make the owner copy the owner's choice.
  - Decide snapshot retention after CD2-10.

### CD2-18 (Nit): the drill does not say where the laptop dump is restored
- **Section:** §8.3-4.
- **Fix:** name the target: a local PG 16 on the laptop, or a scratch Lightsail DB. Restore with `pg_restore --no-owner --no-privileges`, so a different master user name in a new account does not fail.

---

## Verified correct

Build and runtime (run on 2026-12-16; pnpm 12.15.0, Node 22.23.5, PG 16.15):
- `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` in a clean `git archive` gives "Scope: 3 of 7 workspace projects" and 73 packages, 27 MB of `node_modules`.
  - `apps/cloud/node_modules/@pos/{domain,events}` are **relative** symlinks to `packages/*`, so the tree can be moved and stays valid inside a tarball.
  - `@node-rs/argon2-linux-x64-gnu` is the only argon2 binary.
  - Without C-7, `tsx` is missing (confirmed). With `tsx` moved to `dependencies`, `esbuild` and `@esbuild/linux-x64` install and their postinstall runs (`allowBuilds: esbuild` in `pnpm-workspace.yaml`).
- `@pos/domain` and `@pos/events` export `.ts` source (`exports: ./src/index.ts`), and `tsx` runs them. They need **no build step**.
- Started from `releases/abc` through a `current` symlink, as `poscloud`, with `sudo -u poscloud node --env-file=<0640 root:poscloud file> --import tsx src/main.ts`: migrations ran, `/v1/health` → `{"status":"ok","version":"0.0.0","db":"ok"}`, and `/owner/` → 404 with no build. `CLIENT_DIST_DIR` resolves to `apps/client/dist/owner` (`client-dist.ts:9`; the vite `outDir` is `dist/${mode}/`, `apps/client/vite.config.ts:29`).
- A CLI run through the `current` symlink still passes its "am I the entry file" check (`restore-bump.ts:88-89`): `main()` ran and failed on the missing env, as expected.
- Node `--env-file` keeps `?`, `&`, `=`, `+`, `/` and base64 padding in values, so `DATABASE_URL` with `sslmode=verify-full&sslrootcert=…` and `openssl rand -base64 48` secrets parse the same as in systemd. `#` differs (CD2-4).
- `restore-bump` usage is exactly `--tenant <tenant_id>`, with two arguments (`restore-bump.ts:51-62`).
- Branch API keys are stored as an unkeyed `sha256` (`hub-registration/service.ts:64`; `tenant-scope.ts:75, 160-161`), so a restored DB still accepts the hubs' keys.
- The v0.2 claims about secrets are right: refresh tokens are looked up by hash; rotating `REFRESH_TOKEN_SECRET` alone hits `throw new Error('successor missing')` (`service.ts:383`); the access TTL is 1 h (`service.ts:33`).
- Ubuntu 24.04's own PostgreSQL client is 16 (`pg_dump (PostgreSQL) 16.15 (Ubuntu 16.15-0ubuntu0.24.04.1)`), so it matches the server's major version.
- A pool `'error'` listener plus `query_timeout` behave as described in CD2-3.

Web (checked 2026-12-16):
- Lightsail can turn IPv6 off per instance (Networking tab → IPv6 toggle). The address is released and "cannot get … back". Instances created after January 12 start with IPv6 on. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-enable-disable-ipv6.html> (copy 2026-12-08), <https://docs.aws.amazon.com/lightsail/latest/userguide/disable-ipv6.html>
- Caddy: "Path matching is an exact match by default, not a prefix match", and a token starting with `/` is a path matcher. So `redir / /owner/` redirects only `/` (302 by default), and `/v1/*` is untouched. <https://caddyserver.com/docs/caddyfile/matchers> (copy 2026-12-15), <https://caddyserver.com/docs/caddyfile/directives/redir>
- systemd: `StartLimitIntervalSec=` and `StartLimitBurst=` are `[Unit]` options; 0 turns rate limiting off. <https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html>
- Lightsail DB windows are in UTC, at least 30 min each, cannot overlap, and are changed with the AWS CLI (CloudShell is fine).
- PITR is in 5-minute steps, for 7 days.
- Pricing: the $12 instance is 2 GB / 2 vCPU / 60 GB / 3 TB; the $15 DB is 1 GB / 40 GB with "No data encryption" (the conflict with the FAQ stands, §3.2). <https://aws.amazon.com/lightsail/pricing> (copy 2026-12-14)
- UptimeRobot's free plan "can be used for business, commercial, and revenue-generating projects", with 5-minute checks. The help page does not mention push (still "check at sign-up", as §9 says). <https://help.uptimerobot.com/en/articles/11604710-who-should-use-uptimerobot-s-free-plan> (copy 2026-12-15); terms changelog 2026-05-26.
- README R40 is the next free number. Foundation references (§1 `:264`, §5.3 `:1167`, §8 `:1912`, `:1919`, OQ10 `:1894`, OQ11 `:1895`) are right.
