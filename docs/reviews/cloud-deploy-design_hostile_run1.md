# Hostile review, run 1: `docs/design/deploy/cloud-deploy-design.md`

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716), doc commit `c354d5b`. Reviewer did not write the doc.
AWS / Caddy / node-postgres facts were checked on 2026-12-16. Some pages came back as cached copies (fetched
between 2026-10-24 and 2026-12-15); the dates are given where it matters.

**Verdict: APPROVE WITH FIXES.** The overall plan is sound and sized for the pilot: one Lightsail box, systemd,
Caddy and managed Postgres. But 10 Major findings must be fixed in the doc before `backend-spec-writer` starts.
Three of them are facts the doc states wrongly (CD-2, CD-6, CD-10). Three are failures the doc does not handle
(CD-3, CD-5, CD-7). One is a build step nobody can carry out as written (CD-4).

Counts: Blocker 0 · Major 10 · Minor 14 · Nit 5.

---

## Major

### CD-1 (Major): the region recommendation skips the owner's own reason for R10, and option (c) has no price
- **Section:** §0 decision 1, §2 "Region", §15.
- **Evidence:**
  - Foundation OQ10 (`00_Foundation_Spec_v1.19.md:1894`) asks about a "data-residency preference" and adds "If yes, use me-central-1". So R10's choice of the UAE was deliberate.
  - `docs/stories/stories.md:300-306` makes the UAE the **first** export market.
  - The doc recommends Frankfurt without asking why the owner picked the UAE.
  - The doc rejects (c), EC2 + RDS in me-central-1, as "higher, per-item billing" but gives no number.
  - The doc calls Mumbai the "cheapest latency from Lahore". That is unverified: Pakistan–India traffic often goes through other countries.
  - The fact that Lightsail is not in me-central-1 or me-south-1 is correct (see "Verified correct").
- **Fix:**
  - Add one question to decision 1: "Why the UAE in R10: data residency, the UAE market, or only 'not India'?"
  - If the answer is data residency or the UAE market, price (c) with the AWS calculator (EC2 + RDS + gp3 + public IPv4 + transfer, me-central-1) and put the number next to $28.
  - Measure Mumbai too, as a reference point only, even though R1 rules it out.
  - Lightsail's default firewall probably blocks ICMP, so "ping" may fail. Measure with `curl -o /dev/null -s -w '%{time_connect}\n' https://<test-ip>:22` or open ICMP for the test.

### CD-2 (Major): the free-tier claim is wrong, and a new "free plan" account is closed after 6 months
- **Section:** §2 "Free tier", §13 last line.
- **Evidence:**
  - The Lightsail billing FAQ (checked 2026-12-16) says the short-term trials on "select instance, database, container service…" plans are no longer offered to new customers. AWS Free Tier credits (up to $200) replace them. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html>
  - AWS What's New (July 2025): the free account plan ends after 6 months or when the credits run out. <https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan>
  - Neowin reports that a free-plan account that is not upgraded is closed within 90 days. That source is secondary; confirm it at sign-up.
- **Fix:**
  - Delete the "three months free" sentence.
  - Add to decision 3: "The production account must be on the **paid** plan from day 1. Credits still apply." Otherwise the production cloud can disappear six months after go-live.

### CD-3 (Major): the cloud process crashes whenever Postgres drops idle connections, and the unit may not bring it back
- **Section:** §1.1 (missing), §4 unit, §9, §15.
- **Evidence:**
  - `apps/cloud/src/db/client.ts:3-5` builds `new pg.Pool(...)` with no `pool.on('error')` listener. `grep` finds none anywhere in `apps/cloud/src`.
  - node-postgres docs: an idle client error with no listener can crash the process. <https://node-postgres.com/apis/pool>
  - Reproduced with pg 8.23.1 (the locked version) against a local PG 16. After one `SELECT 1`, `pg_terminate_backend` on the idle connection killed the process with `Unhandled 'error' event … terminating connection due to administrator command`, exit 1.
  - Lightsail says the DB "may become unavailable during maintenance or backup operations". The default maintenance window is a random 30-minute slot on a random day, in UTC. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-changing-preferred-maintenance-and-backup-windows.html>
  - After the crash, `Restart=always` restarts the app. At boot it runs `migrate()` (`main.ts:15`). That fails while the DB is still down, and the process exits 1 again.
  - With systemd's default limit (5 starts in 10 s) and a short `RestartSec` like the hub's `1`, the unit can give up and stay down until someone runs `systemctl restart`.
  - `connectionTimeoutMillis` defaults to 0 (no timeout), so a blackholed DB makes `/v1/health` hang instead of answering 503.
- **Fix:**
  - New code item **C-6**: `pool.on('error', log)`, and a finite connection timeout on the pool. Test: terminate an idle backend and the server keeps answering.
  - Unit: `RestartSec=5`, `StartLimitIntervalSec=0`, `After=`/`Wants=network-online.target time-sync.target`.
  - Setup step: set the DB maintenance window and backup window, both in UTC and inside the owner's window. Use AWS CloudShell from the console, so no access keys are needed (§6, §10 keep "no keys").

### CD-4 (Major): the release tarball cannot be built as described
- **Section:** §7.1 step 2, §4.
- **Evidence:**
  - `apps/cloud/package.json` lists `tsx` under **devDependencies**. The hub lists it under `dependencies` (`apps/hub/package.json`). The unit runs `node --import tsx`, so a `--prod` install leaves the cloud unable to start.
  - A plain root `pnpm install --frozen-lockfile` installs the whole workspace: client, vite, Playwright, eslint. Packing that `node_modules` is hundreds of MB.
  - `pnpm deploy` flattens the layout and breaks `CLIENT_DIST_DIR = ../../../client/dist/owner/` (`client-dist.ts:9`).
  - The doc names no method. The `esbuild` native binary (used by tsx) needs the same linux-x64 match as argon2, and the doc mentions only argon2.
- **Fix:**
  - Add spec item **C-7**: move `tsx` to `@pos/cloud` `dependencies`, as the hub has it.
  - Name the build exactly, for example a clean checkout plus `pnpm install --frozen-lockfile --prod --filter @pos/cloud...`, then copy `apps/client/dist/owner/` in, keeping `apps/`, `packages/` and `node_modules/.pnpm` with their symlinks.
  - Add a CI smoke step: unpack the tarball in a clean dir, run `node --import tsx src/main.ts` against the CI Postgres, and curl `/v1/health`.

### CD-5 (Major): every cloud-restore path leaves out `restore-bump`
- **Section:** §7.3 "Restore", §8.3, §8.4 "Rebuild", §12.
- **Evidence:**
  - `apps/cloud/src/cli/restore-bump.ts:8-10`: "after a cloud restore, raise every branch's config_version … so every hub applies the restored data on its next poll … also bumps branch_owner_sync.generation" (01a §6.7a, S42; 07 §6.2).
  - `docs/manual-test-01a.md:209` already uses it.
  - Without it, hubs already hold config versions newer than the restored DB and ignore the restored config. The owner-sync generation is also not raised.
  - The doc relies on "hubs re-push owner-day docs (`owner-sync.md` 'Reset owner sync')". That runbook section is for a **restored hub**, not a restored cloud.
- **Fix:** add "`pos-cloud-cli restore-bump --tenant <id>` for every tenant, before hubs reconnect" to §7.3 (2), §8.4 and the restore drill. The drill checks that a hub picks the config up.

### CD-6 (Major): "rotate a secret to sign out every owner" is false
- **Section:** §6, the second bullet.
- **Evidence:**
  - Refresh tokens are looked up by `sha256(token)` in `owner_refresh_tokens` (`owner-auth/service.ts:361-370`). `REFRESH_TOKEN_SECRET` only derives the successor (`:374`).
  - Rotating `JWT_SECRET` kills access tokens. The owner app then refreshes once on `JWT_INVALID` (`apps/client/src/api/cloud-admin.ts`, the comment above `ACCESS_KEY`) and gets a new access token. Nobody is signed out.
  - Rotating `REFRESH_TOKEN_SECRET` also breaks the 30-second grace path: the successor lookup misses and throws `Error('successor missing')`, which is a 500 (`service.ts:380-383`).
- **Fix:**
  - Delete the claim.
  - The real lever is to revoke all live refresh tokens (`UPDATE owner_refresh_tokens SET revoked_at = <now> WHERE revoked_at IS NULL`) **and** rotate `JWT_SECRET`, in that order. Put both in the runbook, ideally as one CLI.
  - Rotate `REFRESH_TOKEN_SECRET` only together with that revoke.

### CD-7 (Major): no copy of the cloud's canonical data exists outside the AWS account, and the reason given for that is wrong
- **Section:** §8.2 last paragraph, §8.4, §15 row "Off-AWS backups".
- **Evidence:**
  - The doc says tenant config, owner accounts and `config_audit` are "canonical only in the cloud" (§8.1).
  - D57 (`00_Foundation_Spec_v1.19.md:1919`) accepts single-AZ because of the "gap-free event copy plus local USB backups". **Neither exists yet**: 06 is "Not started" (README row 06), and the doc's own §1.2 says so.
  - Losing the account (unpaid card, compromise, lost root MFA) loses the menu, recipes, staff, PIN hashes and owner logins. Hubs hold only a pushed copy.
  - The doc says an off-AWS copy "needs AWS API keys on the box or in CI". That is wrong. A dump **pulled** over SSH needs no new secret.
  - Separately, milestone A needs 06's nightly USB backup (README line 61). Until it exists, a dead hub disk loses that branch's sales. The doc mentions this but does not mark it as a go-live risk.
- **Fix:**
  - Add a nightly `pg_dump -Fc` on the box (cron/systemd timer), encrypted to a public key (`age`), keeping 7 copies locally.
  - The developer's laptop pulls the newest copy weekly with `scp`. The owner gets one copy a month. Cost: $0, no keys.
  - Move "off-AWS backup" out of §15.
  - Add a go-live line: "Pilot does not go live without 06's USB backup (milestone A)."

### CD-8 (Major): the support runbooks cannot run on the box as designed
- **Section:** §6 (CLI wrapper), §7.2 step 2, §8.3 step 2, §14.
- **Evidence:**
  - `docs/runbooks/owner-password-reset.md` runs `pnpm --filter @pos/cloud reset-owner-password …` and raw SQL (`SELECT … FROM owner_users …`). The box has no pnpm and no `psql`.
  - §8.3 step 2 needs "a one-off `pos-cloud-cli` read" that shows counts. No such CLI exists (`apps/cloud/src/cli/`: seed-tenant, seed-demo, issue-registration-code, reset-owner-password, link-owner-staff, set-branch-settings, restore-bump).
  - §7.2 step 2 compares against `schema_migrations`, which needs a DB client too.
  - §14 lists neither runbook updates nor a client install.
- **Fix:**
  - Setup installs `postgresql-client-16`. A `pos-cloud-psql` wrapper connects with the env file and `sslmode=verify-full`.
  - Add to §14: update `owner-password-reset.md` (and every runbook) to `pos-cloud-cli …`.
  - Write the drill's count checks as plain SQL through `pos-cloud-psql`.

### CD-9 (Major): Node 22 loses security support two months after the pilot starts
- **Section:** §4, §10 "OS updates".
- **Evidence:**
  - Node.js 22 security support ends **2027-04-30** (<https://endoflife.date/nodejs>, checked 2026-12-16). The pilot is due on 2027-02-28 (README line 61), and the cloud faces the internet.
  - `unattended-upgrades` patches only Ubuntu security origins. Node (NodeSource or a tarball) and Caddy (its own apt repo) are not covered.
- **Fix:**
  - Owner decision 11: move to Node 24 before or soon after go-live. That needs a foundation bump, since §1 and `engines` pin 22, and the hub has the same problem.
  - Or accept a dated risk in writing.
  - Add "patch Node and Caddy monthly, in the window" to the runbook.

### CD-10 (Major): the DB resize and encryption path is unverified, and the AWS docs contradict each other on encryption
- **Section:** §3.2, §3.5, §0 decision 5.
- **Evidence:**
  - The pricing page (checked 2026-12-16) lists the $15 plan with "No data encryption".
  - The Lightsail DB FAQ says "Lightsail also automatically encrypts your data at rest and in motion", for every plan. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html>
  - The FAQ also says scaling up is done "by creating a new, larger database from a snapshot". That gives a **new endpoint**, and any writes after the snapshot are lost unless the app is stopped first.
  - Nothing says whether a $30 database created from an unencrypted $15 snapshot is encrypted.
  - "A few minutes of downtime" has no source.
- **Fix:**
  - Decision 5 should say the AWS docs disagree, and ask the owner to decide after a check. That check is the console's DB detail page, or an AWS support question.
  - Write the move as a runbook: stop `pos-cloud` → snapshot → create the new plan from it → change `DATABASE_URL` → start → `restore-bump` not needed (same data) → delete the old DB after its PITR is no longer needed.
  - Time it once on a throw-away DB before promising "minutes".

---

## Minor

### CD-11 (Minor): closing port 80 works against Caddy's documented setup
- **Section:** §5, §10 "Port 80".
- **Evidence:**
  - The Caddy docs list "ports 80 and 443 are open externally" as a requirement. With both challenges on, Caddy picks one at random and falls back on failure. <https://caddyserver.com/docs/automatic-https> (checked 2026-12-16)
  - With port 80 closed, about half of issuances and renewals first fail an HTTP-01 attempt. Let's Encrypt counts failed validations against a rate limit.
  - An owner who types the bare name gets a timeout instead of a redirect.
- **Fix:** keep port 80 open. Caddy only redirects there, so there is no app exposure. If the owner wants it closed, the Caddyfile must say `tls { issuer acme { disable_http_challenge } }`. Do not leave it to fallback.

### CD-12 (Minor): the `trustProxy` fix is right, but the per-IP limiter is weak over IPv6
- **Section:** §5 "Required with any proxy", §14 C-1.
- **Evidence:**
  - Tested with fastify 5.12.7. With no `trustProxy`, `request.ip` = `127.0.0.1`. With `trustProxy: '127.0.0.1'` or `'loopback'`, `request.ip` = the right-most untrusted address, even with a spoofed left entry. Caddy also drops untrusted incoming `X-Forwarded-For` by default (Caddy `reverse_proxy` docs). So C-1 is correct.
  - Lightsail instances are dual-stack (the doc itself names an IPv6 firewall). One IPv6 client controls a whole /64, so it can rotate addresses past the 30-per-15-min IP limit (`service.ts:31`).
- **Fix:** publish no AAAA record and turn IPv6 off on the instance for the pilot. Otherwise C-1 keys IPv6 clients on their /64.

### CD-13 (Minor): "05:00 PKT" is not written in the box's timezone, and box time sync is not mentioned
- **Section:** §0 decision 7, §10, §16.
- **Evidence:**
  - `unattended-upgrades`' `Automatic-Reboot-Time` uses the box's local time. Ubuntu cloud images run in UTC, so "05:00" means 10:00 PKT.
  - Lightsail DB windows must be given in UTC (maintenance-window page above).
  - The cloud clock drives JWT and refresh expiry, `restore-bump` (`now`), and later D48's `cloud_now`. The doc covers hub NTP (§11.4) but not the cloud box.
  - "Restaurant closed at 05:00" has no source.
  - The "so the two never overlap" reason is empty: the hub's `maintenance_hour` only drives the session sweeper (`apps/hub/src/auth/session-sweeper.ts:105`).
- **Fix:**
  - Write every time as UTC with PKT in brackets: "00:00 UTC (05:00 PKT)".
  - Add a `timedatectl` check (NTP synchronized = yes) to setup.
  - Confirm the real opening hours with the owner.

### CD-14 (Minor): Lightsail allows one alarm e-mail per region
- **Section:** §0 decision 6, §9.
- **Evidence:** "You can add only one email address and one mobile phone number in each AWS Region." <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-adding-editing-notification-contacts.html> (checked 2026-12-16).
- **Fix:** decision 6 asks for one address, or a forwarding group if two people need the alarms.

### CD-15 (Minor): the `HUB_MIN_VERSION` procedure does nothing
- **Section:** §11 step 5, §6 table.
- **Evidence:**
  - `HUB_MIN_VERSION` is parsed (`env.ts:12`) and never read anywhere else in `apps/cloud/src`.
  - Hubs report the constant `HUB_VERSION = '0.0.0'` (`apps/hub/src/lib/health.ts:6`).
  - "Raised only after every hub runs the new version" cannot be done or checked.
- **Fix:** say it is unused: set `HUB_MIN_VERSION=0.0.0`. Drop the second sentence of step 5, or add a hub-side version item like C-3 if the owner wants it.

### CD-16 (Minor): H-1 as written breaks tests and can stop a hub from booting
- **Section:** §11 step 6, §14 H-1.
- **Evidence:**
  - Cloud integration tests set `cloud_base_url: http://127.0.0.1:<port>` (`apps/cloud/test/config-sync/sync-gzip-e2e.int.test.ts:72`). "Except localhost" does not cover `127.0.0.1`.
  - If the check goes into `HubConfigSchema` (`schema.ts:15`), a hub whose config file has an `http://` URL fails config load at start. That means a hub down at a restaurant.
- **Fix:** check the URL where the installer enters it, and at boot log a loud warning without refusing. Exempt `localhost`, `127.0.0.0/8` and `::1`.

### CD-17 (Minor): the deploy integrity check proves only that the download is not corrupt
- **Section:** §7.1 step 4, §7.2 step 1.
- **Evidence:** the `.sha256` comes from the same GitHub release as the tarball. Anyone who can replace one asset can replace both. Release assets stay editable unless releases are made immutable.
- **Fix (cheap):**
  - The workflow prints the SHA-256 in its run summary, and the operator passes it: `pos-cloud-deploy cloud-<sha12> --sha256 <hash>`.
  - Or use `gh attestation verify` (free on a public repo).
  - The script also checks that the `RELEASE` commit equals `<sha12>`.

### CD-18 (Minor): the CLI wrapper's way of reading the env file is not specified, and one CLI must never run in production
- **Section:** §6 third bullet.
- **Evidence:**
  - systemd `EnvironmentFile` syntax is not shell syntax. Sourcing the file in bash expands `$` and backticks, so a DB password with such characters breaks or runs code.
  - `seed-demo` writes demo data and is in the same CLI set (`apps/cloud/package.json`).
- **Fix:** the wrapper runs `sudo -u poscloud node --env-file=/etc/pos-cloud/cloud.env --import tsx src/cli/<name>.ts` (Node 22 has `--env-file`). It allows only a fixed list of CLIs, without `seed-demo`. DB passwords are alphanumeric, or percent-encoded in the URL.

### CD-19 (Minor): the design points to a hub installation guide that does not exist
- **Section:** §4, second bullet.
- **Evidence:** the repo has no installation guide. `docs/runbooks/` holds only `owner-password-reset.md` and `owner-sync.md`, and no doc names a Node install method.
- **Fix:** name the method here, for example the NodeSource apt repo pinned to `22.x` with an exact version check against `engines`. The spec writer cannot act on "the same way".

### CD-20 (Minor): the release build does not set `VITE_SUPPORT_PHONE`
- **Section:** §7.1 step 1.
- **Evidence:** the owner app shows a support number only when `VITE_SUPPORT_PHONE` is set at build time (`apps/client/src/app/support.ts:6-9`; `owner-password-reset.md` line 5).
- **Fix:** add an owner decision for the number, and pass it as a workflow variable. It is not a secret.

### CD-21 (Minor): which RDS CA bundle to use is unclear
- **Section:** §3.1 "TLS", §3.3.
- **Evidence:**
  - Lightsail's SSL page still shows `rds-combined-ca-bundle.pem`, the old bundle name, and does not say which root signs Lightsail DB certificates. <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-connecting-to-postgres-database-using-ssl.html> (checked 2026-12-16)
  - The doc says "the bundle for the chosen region". If AWS rotates the CA, verify-full fails at boot and the cloud is down.
- **Fix:**
  - Use the RDS **global** bundle, which holds every current root.
  - Setup proves it with `psql "…sslmode=verify-full sslrootcert=…" -c 'select 1'`.
  - The runbook notes where to watch for CA rotation notices.

### CD-22 (Minor): connection limits, timeouts and swap are not covered
- **Section:** §2, §3.
- **Evidence:**
  - The pool uses `pg` defaults: max 10, no connect timeout (node-postgres docs).
  - Each CLI and the port-3001 drill copy open their own pools.
  - The doc never records the 1 GB DB's `max_connections`.
  - The 1 GB instance option talks about "swap/OOM", but Lightsail Ubuntu images normally have no swap. Unverified; check on the box.
- **Fix:**
  - Setup records `SHOW max_connections;` next to the fsync check.
  - The spec sets the pool's `max` and connection timeout explicitly (with C-6).
  - Add a 1 GB swap file if `swapon --show` is empty.

### CD-23 (Minor): the doc relies on one person and one account without a recovery plan
- **Section:** §0 decisions 2, 3, 8.
- **Evidence:** decision 8 gives all access to the developer. The owner holds only an unused root login.
- **Gaps:**
  - root MFA on one device (AWS allows several MFA devices per root user);
  - domain auto-renew and registrar-account 2FA (an expired domain cuts off every hub);
  - a card that fails to pay leads to account suspension;
  - no one-page owner runbook: "log in as root → Lightsail → browser SSH → `systemctl restart pos-cloud`".
- **Fix:** add these four lines to decisions 2, 3 and 8.

### CD-24 (Minor): some facts are stated without a source, or the cited page does not say them
- **Section:** §3.1, §9, §2, §3.5.
- **Evidence:**
  - "Deleting the database deletes those backups": the cited delete page says only "You can't recover a deleted database" and offers a final snapshot.
  - "Private mode (the default)": the cited public-mode page does not say it is the default.
  - "Push to the phone" on a free uptime tier: not confirmed. UptimeRobot's help page (checked 2026-12-16) allows commercial use on the free plan with 5-minute checks, but says nothing about push.
  - The latency comparisons have no measurement.
  - §3.5 assumes every R6 event, including ≈30,000 `audit` receipts a day, is copied to the cloud. 06 has not decided that.
- **Fix:**
  - Mark these "unverified".
  - Setup checks that public mode is **off** on the DB detail page.
  - On delete, always tick "Create snapshot before deletion".

---

## Nit / YAGNI

### CD-25 (Nit, YAGNI): a few small extras to cut or simplify
- `.gitignore` for `cloud.env` (§6, C-5): the file lives in `/etc`, never in the work tree. **Cut.** Keep `cloud.env.example`.
- `encode gzip` in the Caddyfile: the config-sync route already gzips (`config-sync/routes.ts:28`), and the other responses are small. **Cut.**
- The pre-deploy manual snapshot plus the `--snapshot-taken` flag repeat PITR for 7 days. The monthly snapshot covers longer. **Simplify:** the deploy script prints the UTC start time for PITR. Take a manual snapshot only for a migration that rewrites or deletes existing rows.
- The migration rehearsal on a PITR copy for **every** release with migrations (§12): 31 migrations in about two months means this happens often. **Simplify:** rehearse only migrations that change existing data.

### CD-26 (Nit): `/` answers 404
- **Section:** §5 Caddyfile.
- **Fix:** add `redir / /owner/` so the bookmark can be the bare name.

### CD-27 (Nit): the downtime numbers disagree
- **Section:** §0 decision 9, §7.2.
- **Evidence:** "~10 seconds", "a few seconds", and "restart + migrations" all appear, and migration time has no upper bound.
- **Fix:** one sentence: "about 10 s without migrations, plus the migration time. The release notes give an estimate when a migration rewrites data."

### CD-28 (Nit): some line references are slightly off
- **Section:** §1.1.
- **Evidence:** `owner-auth/service.ts:29` is `LOCK_MS`; the IP limit is `:31`. `cloud-admin.ts:108` is a comment block. None changes a conclusion.
- **Fix:** none needed beyond tidying.

### CD-29 (Nit): §8.1 "nothing on the disk matters" leaves out the CA file and scripts
- **Section:** §8.1.
- **Fix:** add "`rds-ca.pem` and the deploy scripts, both rebuilt by the setup script", so the rebuild list is complete.

---

## Verified correct

Code (all opened on 2026-12-16):
- Boot order and the `0.0.0.0` listen (`main.ts:10-24`).
- The env schema (`env.ts:4-13`).
- `new pg.Pool({ connectionString })` with no SSL options (`client.ts:3-5`).
- 31 migrations; roll-forward only with `MigrationUnknownVersionError`; checksums; one transaction per file (`migrate.ts`).
- Health returns `'0.0.0'` (`health/routes.ts:5`).
- Owner pages are read into memory at start, and a missing build answers 404 (`client-dist.ts:9, 35-70`).
- No `trustProxy`, and the redaction list (`server.ts:29-91`).
- The per-IP limiter keys on `request.ip` (`owner-auth/routes.ts:46, 114`).
- No WebSocket dependency or route; the owner view polls (`useRead.ts:20`, `OwnerView.tsx:143`, `AllBranches.tsx:35`).
- No SIGTERM handler in the cloud; the hub has one (`apps/hub/src/main.ts:22-23`).
- Hub-facing routes are exactly `/v1/hubs/register`, `/v1/hubs/confirm`, `/v1/sync/config`, `/v1/sync/owner-days`, `/v1/sync/owner-days/reset`.
- Hub: `cloud_base_url` takes any string; `maintenance_hour` default 4; the client strips `/v1` and uses a 10 s timeout; 60 s polls; 24 h set-aside retry; 20 s owner timeout; `hub.service` shape.
- Foundation and README line references (§1 `:263-264`, §5.3 `:1167`, §8 `:1912`, `:1919`, §6.4 `:1722-1727`, R1 `:123`, R10 `:132`).
- The repo is public (GitHub REST API: `"visibility":"public"`).
- `pg-connection-string@2.14.1` (`pnpm-lock.yaml:1569`): `sslmode=verify-full` + `sslrootcert=<file>` gives `ssl = { ca }` with Node's default hostname check (`index.js:77-100, 139-152`). No code change is needed for verified TLS.
- `trustProxy: '127.0.0.1'` / `'loopback'` gives the real client IP and ignores a spoofed left-hand XFF entry (tested, fastify 5.12.7). Caddy ignores untrusted incoming `X-Forwarded-*` and passes WebSocket upgrades with no extra config (Caddy docs).
- §3.5 arithmetic: 75,000 × 3 × 365 ≈ 82 M rows/year, which gives 41–82 GB at 0.5–1 KB per row.

Lightsail (AWS docs and pricing, checked 2026-12-16):
- Not in me-central-1 or me-south-1 (19 regions listed).
- Mumbai has half the transfer allowance; Frankfurt and Singapore have the full allowance.
- PostgreSQL 12–16 are offered.
- Instance $12 = 2 GB / 2 vCPU / 60 GB / 3 TB.
- DB $15 standard (1 GB, 40 GB) and $30 HA; next is $30 standard, 2 GB, encrypted. See CD-10 for the encryption conflict.
- Container Micro is $10 (0.25 vCPU, 1 GB).
- Snapshots cost $0.05/GB-month.
- The load balancer costs $18.
- A static IP is free when attached ($0.005/h when not attached).
- PITR covers 7 days in 5-minute steps and always restores to a new database.
- Managed databases have no automatic snapshots.
- SMS notifications are disabled in every region.
- The firewall can restrict a rule to an IP and still "Allow Lightsail browser SSH/RDP"; IPv4 and IPv6 rules are separate.
- DNS zones: 6 per account.
- The DB certificate's CN is the DB endpoint, and Lightsail's own example uses `verify-full`.
