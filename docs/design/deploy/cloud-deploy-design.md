# Cloud deploy design — POS cloud on Amazon Lightsail (v1.7)

Status: **DESIGN v1.7, for owner approval.** Final after hostile run 16. No spec, no code, no AWS change. After the owner approves,
`backend-spec-writer` turns this into a spec; nothing is built before that.

- Deploys from: `main` at `c6473330` (05 + 07 + Pass part 2 + language switch; `gate` and `tablet` green on that commit).
- Lightsail facts checked on **2026-12-16** against AWS docs and the Lightsail pricing page (links at the end). Prices
  are AWS list prices in USD/month. A fact marked *(unverified)* has no source yet; the spec or setup checks it.
- Rigor: T2, YAGNI. Every piece names the failure it prevents at **our** scale: 3 branches, ~10 devices each, one
  owner, pilot at one restaurant in Lahore. §15 lists what is deliberately left out.
- **v0.2** folds in hostile review run 1 (`docs/reviews/cloud-deploy-design_hostile_run1.md`, APPROVE WITH FIXES,
  0 Blocker / 10 Major / 14 Minor / 5 Nit) and the owner's answers of 2026-12-16. §17 shows what happened to every
  finding.
- **v0.3** folds in hostile review run 2 (`docs/reviews/cloud-deploy-design_hostile_run2.md`, APPROVE WITH FIXES,
  0 Blocker / 2 Major / 9 Minor / 7 Nit) and the owner's answers of 2026-12-16 (laptop on Linux; linecard.co DNS at
  Namecheap). §17.2 shows what happened to every run-2 finding.
- **v0.4** folds in hostile review run 3 (`docs/reviews/cloud-deploy-design_hostile_run3.md`, APPROVE WITH FIXES,
  0 Blocker / 2 Major / 6 Minor / 3 Nit) and the owner's answers of 2026-12-16 (own AWS account, no fixed IP, no
  support phone, night window 03:00–05:00 PKT). §17.3 shows what happened to every run-3 finding.
- **v0.5** folds in hostile review run 4 (`docs/reviews/cloud-deploy-design_hostile_run4.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 3 Minor / 6 Nit). The owner asked for zero errors, so all nine are fixed here (§17.4).
- **v0.6** folds in hostile review run 5 (`docs/reviews/cloud-deploy-design_hostile_run5.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 2 Minor / 5 Nit); all seven fixed (§17.5).
- **v0.7** folds in hostile review run 6 (`docs/reviews/cloud-deploy-design_hostile_run6.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 2 Minor / 4 Nit); all six fixed (§17.6).
- **v0.8** folds in hostile review run 7 (`docs/reviews/cloud-deploy-design_hostile_run7.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 2 Minor / 1 Nit); all three fixed (§17.7), and one piece made simpler.
- **v0.9** folds in hostile review run 8 (`docs/reviews/cloud-deploy-design_hostile_run8.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 3 Minor / 3 Nit); all six fixed (§17.8).
- **v1.0** folds in hostile review run 9 (`docs/reviews/cloud-deploy-design_hostile_run9.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 3 Minor / 1 Nit); all four fixed (§17.9). The restore's release choice no longer depends on
  any log: it is read from the restored database itself.
- **v1.1** folds in hostile review run 10 (`docs/reviews/cloud-deploy-design_hostile_run10.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 1 Minor / 4 Nit); all five fixed (§17.10).
- **v1.2** folds in hostile review run 11 (`docs/reviews/cloud-deploy-design_hostile_run11.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 0 Minor / 3 Nit); all three fixed (§17.11).
- **v1.3** folds in hostile review run 12 (`docs/reviews/cloud-deploy-design_hostile_run12.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 0 Minor / 1 Nit); fixed (§17.12).
- **v1.4** folds in hostile review run 13 (`docs/reviews/cloud-deploy-design_hostile_run13.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 0 Minor / 2 Nit, both wording); fixed (§17.13).
- **v1.5** folds in hostile review run 14 (`docs/reviews/cloud-deploy-design_hostile_run14.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 0 Minor / 2 Nit, both runbook lines); fixed (§17.14).
- **v1.6** folds in hostile review run 15 (`docs/reviews/cloud-deploy-design_hostile_run15.md`, APPROVE WITH FIXES,
  0 Blocker / 0 Major / 0 Minor / 2 Nit); fixed (§17.15). The common rebuild ("box lost, DB fine") is now shorter.
- **v1.7** folds in the final hostile review run 16 (`docs/reviews/cloud-deploy-design_hostile_run16.md`, APPROVE
  WITH FIXES, 0 Blocker / 0 Major / 0 Minor / 1 Nit, text placement only); fixed (§17.16), plus two of its
  "considered" notes (health check on the kept-DB rebuild, the §16 alarm list).

### Changes in v1.3
- A roll-forward that ends a restore (or follows an abandoned one) uses the same `--no-start` → `restore-bump` →
  `enable --now` order, so `previous` stays empty and no later rollback can reach the bad release (CD12-1).

### Changes in v1.2
- The deploy note is **one line per deploy** (a re-deploy adds a new line); a "rolled back" mark applies to its own
  line only; R is the newest **unmarked** line whose last migration matches (CD11-1).
- A restore caused by `current`'s own code bug first marks `current`'s line "rolled back", so it is never re-picked
  (CD11-2).
- `--rollback --no-start` removed — nothing uses it since v1.0 (CD11-3, YAGNI).

### Changes in v1.1
- Restore prefers `current`, then the newest **deployed and not rolled-back** release with the same migrations —
  never a code-only release that failed or never ran (CD10-1).
- Deploy note lines carry the last migration name and a "rolled back" mark, so a rebuilt box can pick R without
  downloading tarballs (CD10-2). What to do when no release matches (CD10-4). Wording and two rows (CD10-3, CD10-5).

### Changes in v1.0
- **Restore picks its release from the restored DB's own migration list** (`schema_migrations`), compared with each
  release's `RELEASE` file — no log needed, so log rotation, a rebuilt box or a missed log line cannot pick the wrong
  release (CD9-1, CD9-3).
- `--no-start` leaves `previous` empty, so no later rollback can return to the bad release (CD9-2).
- Every deployed release's SHA-256 is kept in a password-manager note, because GitHub deletes run summaries after
  90 days (CD9-3).
- Owner's sheet: restart only if the service is enabled (CD9-4).

### Changes in v0.9
- Restore runs **the release that was running at the restore point**, read from a one-line deploy log — not always
  `previous` (CD8-1). A retry reprints the first run's PITR time (CD8-2).
- Resize disables the service like a restore does (CD8-3).
- One rule for every path: once `pos-cloud-set-db` has switched production to a restored DB, `restore-bump` runs
  before the service starts again, whatever follows (CD8-4).
- Setup's last checks (real laptop pull, Reboot test) move after the first deploy (CD8-5); two stale rows (CD8-6).

### Changes in v0.8
- `--rollback` moves `current` to `previous` and **clears** `previous` (no swap); refuses with no `previous` (CD7-1).
- Re-deploying the release that is already `current` leaves `previous` alone (CD7-2).
- Every normal deploy runs `systemctl enable` before `restart`; setup no longer enables the service and has no
  `--rebuild` flag (CD7-3, simpler).

### Changes in v0.7
- "Previous release" is a recorded `previous` link, never "the next-newest folder"; cleanup never deletes `current`
  or `previous` (CD6-1).
- Restore and rebuild **disable** the service first, so neither the automatic reboot nor the owner's Reboot button
  can start the app mid-restore; switch back before the PITR (CD6-2).
- `--unpack-only` no longer asks for a snapshot (CD6-3); rehearsal cleans up its drill files (CD6-4);
  `pos-cloud-set-db` test wording made exact (CD6-5); one stale row fixed (CD6-6).

### Changes in v0.6
- Restore uses `pos-cloud-deploy --rollback --no-start`, so the app never starts before `restore-bump` (CD5-1).
- `pos-cloud-set-db` creates its files `0640 root:poscloud`, tests as `poscloud`, and removes temp files on failure
  (CD5-2).
- Timer check reads every trigger, not only the next one (CD5-3); drill file ownership (CD5-4).
- `--unpack-only` for migration rehearsals, so nothing on production switches early (CD5-5).
- Dump retention counts only `pos-*.age`; failed temp files removed (CD5-6). Runbook lists completed (CD5-7).

### Changes in v0.5
- Timer override clears the old 06:00 trigger; automatic reboot set explicitly (CD4-1).
- `pos-cloud-set-db` reads the password from a silent prompt and swaps both files only after a test (CD4-2).
- Full rebuild: `restore-bump` before the app starts (CD4-3); drill uses its own service entry and port (CD4-4).
- Exact list of the 8 transaction sites for `release(error)`; migration pool keeps a connect timeout (CD4-6, CD4-8).
- Dump temp file in the backup dir; service enabled at setup but first started by the first deploy (CD4-7, CD4-9).
- Runbook and spec-change lists completed; §3 order fixed (CD4-5).

### Changes in v0.4
- Pool uses `statement_timeout`, not a pool-wide `query_timeout`, and failed transactions destroy their client
  (CD3-1: a timed-out request could otherwise have its writes committed by the next request).
- Laptop detects a stale dump by comparing hashes (CD3-2).
- `posbackup` login shell, setgid backup directory, retention rules (CD3-3, CD3-4).
- One "new database checklist" + `pos-cloud-set-db` for every restore, resize and rebuild (CD3-5).
- Ubuntu's own upgrade timer moved into the night window (CD3-6); services enabled at boot (CD3-7).
- C-8 cut (CD3-8); restore order, wrapper details and stale text fixed (CD3-9–11).

### Changes in v0.3
- Nightly dump rebuilt so it cannot fail silently, and pulled by a separate read-only user (CD2-1, CD2-2).
- Every scheduled job gets its own slot inside **03:00–05:00 PKT (22:00–00:00 UTC)** (CD2-6).
- Pool gets a query timeout (CD2-3); DB access from shell tools goes through a `pg_service.conf`, never the command
  line (CD2-8); passwords alphanumeric even after a restore (CD2-4).
- Restore order fixed: stop → `restore-bump` → start (CD2-5).
- "Sign everyone out" uses the existing `credential_version` lever (CD2-11).
- Owner's emergency sheet: reboot button as the first lever, browser SSH protected (CD2-7).
- Smaller: tarball contents and owner, `[Unit]` placement, labels, snapshot retention, YAGNI cuts (CD2-10, CD2-12–18).

### Changes in v0.2
- Owner decisions recorded (§0): **Singapore (ap-southeast-1)**, **$15 managed Postgres**, **`pos.linecard.co`**.
- Fixed wrong claims: free tier (CD-2), "rotate a secret signs everyone out" (CD-6), DB encryption (CD-10).
- Added: pool crash fix and restart settings (CD-3), exact release build (CD-4), `restore-bump` in every restore
  (CD-5), nightly encrypted dump pulled off AWS (CD-7), DB client and CLI wrapper on the box (CD-8, CD-18), Node 22
  end-of-life risk (CD-9), port 80 open (CD-11), IPv6 off (CD-12), all times in UTC (CD-13).
- Removed: `encode gzip`, `.gitignore` item, pre-deploy snapshot for every migration (CD-25).

---

## 0. Owner decisions

### 0.1 Decided (2026-12-16)

| # | Decision | Why |
|---|---|---|
| D-1 | **Region: Lightsail Singapore (ap-southeast-1).** | R1 stands: no India. The owner's reason: the data is Pakistani, and hosting it in India could cause him trouble in Pakistan. Lightsail has no UAE region, so R10 (me-central-1) cannot be kept with Lightsail. Measured from Lahore (60 TCP connects, WiFi and mobile hotspot, IPv4, DNS time removed): Singapore fastest **99 ms**, median **~172 ms**; Frankfurt fastest 144 ms, median ~195 ms. Singapore has the full data-transfer allowance. |
| D-2 | **Database: Lightsail managed PostgreSQL 16, Standard $15 plan.** | Backups, restore and patching are done by AWS, which matters for a solo developer. Encryption at rest: see §3.2. |
| D-3 | **Host name: `pos.linecard.co`** for the pilot (one A record on the existing linecard.co domain). | No new domain needed now. The host name is one config value: moving to a POS domain later means updating 3 hub configs and the owner's bookmark (~30 min). |
| D-4 | **Off-AWS copy: a nightly encrypted dump on the box, pulled by the developer's laptop every day** (§8.2). | The owner's default answer to CD-7 (daily). If the laptop is off, the pull runs when it is next on. |
| D-5 | **Node 24 upgrade is a separate piece of work**, not part of this design (§4.3). | The hub has the same pin; one upgrade for both, through a foundation bump. |
| D-6 | **The developer's laptop runs Linux** (and the cloud box always will). The daily pull is a plain script scheduled with a systemd user timer. | Owner, 2026-12-16 (CD2-13). |
| D-7 | **linecard.co is registered at Namecheap**, and its DNS stays at Namecheap — outside the AWS account. | If the AWS account is lost, DNS still works and can point to a rebuilt box (CD2-9). |

UAE note (CD-1): `docs/stories/stories.md:300-306` makes the UAE the first export market. That is a later market,
with its own rules (e-invoicing, maybe residency). A UAE restaurant may need its own region then; this design is
for the Pakistani pilot only and is easy to move (§8.4).

### 0.2 Still open — the owner decides before the spec

1. **AWS account**: **decided — the developer's own, long-standing account** (owner, 2026-12-16). Still to check: It must be on the **paid plan from day 1** — a "free plan" account ends
   after 6 months or when its credits run out, and the production cloud would go with it (CD-2). Root user with MFA
   on **two** devices (owner's phone + developer's phone), never used day to day; one IAM admin user with MFA for
   the developer. The card on the account must not expire unnoticed.
2. **linecard.co at Namecheap**: switch on **auto-renew** and **2FA** on the Namecheap account. If the domain
   expires, every hub loses the cloud. Who besides the developer can log in there (owner, via the password manager)?
3. **Budget ceiling** (OQ11 as a number). This design costs ≈ **$27–33/month** (§13). An AWS Budgets e-mail fires
   at the ceiling.
4. **Alarm e-mail**: Lightsail allows **one** e-mail address per region (CD-14). One address, or a forwarding
   group if both the owner and the developer should get alarms. Plus the phone that gets uptime-checker alerts (§9).
5. **Night window: 03:00–05:00 PKT (22:00–00:00 UTC)** — **decided** (owner, 2026-12-16: between 3 and 5 am
   nobody normally uses the owner app). One slot per job (CD2-6):

   | Job | PKT | UTC |
   |---|---|---|
   | Deploys (by hand) | 03:00–03:30 | 22:00–22:30 |
   | Nightly dump | 03:40 | 22:40 |
   | DB backup window (Lightsail, daily) | 04:00–04:30 | 23:00–23:30 |
   | OS package upgrades (Ubuntu `apt-daily-upgrade`, moved) | 03:45 | 22:45 |
   | OS security reboot (if needed) | 03:55 | 22:55 |
   | DB maintenance window (Lightsail, weekly) | Tue 04:30–05:00 | `Mon:23:30-Tue:00:00` |

   Setup sets the two DB windows as `23:00-23:30` (backup) and `Mon:23:30-Tue:00:00` (maintenance) and reads them back
   with `get-relational-database`. AWS does not say whether a window may cross midnight or touch another; if either is
   refused, use backup `22:55-23:25` and move the reboot to 22:50 (CD3-6). Ubuntu's `apt-daily-upgrade.timer`
   (default 06:00 UTC + up to 60 min = 11:00–12:00 PKT, and `needrestart` then restarts services) gets a drop-in
   that **first clears** the default trigger and then sets the new one — an `OnCalendar=` line on its own adds a
   second trigger instead of replacing it (CD4-1):
   ```
   [Timer]
   OnCalendar=
   OnCalendar=*-*-* 22:45
   RandomizedDelaySec=0
   ```
   The reboot is set explicitly (Ubuntu's default is no automatic reboot):
   `Unattended-Upgrade::Automatic-Reboot "true";` and `Unattended-Upgrade::Automatic-Reboot-Time "22:55";`.
   Setup checks with `systemctl show -p TimersCalendar apt-daily-upgrade.timer` that there is **exactly one** entry,
   `22:45` (`systemctl list-timers` shows only the soonest trigger and can hide a leftover 06:00 one, CD5-3).

   The kitchen does not depend on the cloud (hubs work without it); only the owner app and config edits pause.
6. **SSH**: **decided** — the developer works from many places and has **no fixed home/office IP** (owner, 2026-12-16; the cloud box itself still has its Lightsail static IP, §5). Port 22 is open to
   all with key-only login (password and root login off) — an accepted, common risk. The daily pull uses the
   read-only `posbackup` key (§8.2).
7. **Who can log in** (CD-23): developer has the SSH key and IAM user; owner has the root login + a one-page
   emergency sheet (§10.2) so he can restart the cloud if the developer is unreachable.
8. **Support phone** in the owner app (`VITE_SUPPORT_PHONE`, CD-20): **none for now** (owner, 2026-12-16); the build
   leaves it empty.
9. **Accept**: ~10 s cloud downtime per deploy (plus migration time), and no permanent staging (§12).
10. **Go-live gate** (CD-7): applies to the **real pilot** — the day the POS becomes the restaurant's only record
    of sales. Until 06's nightly hub USB backup (and event sync) exist, a dead hub disk loses that branch's sales.
    It does **not** block demos and tests run **in parallel** with the existing billing, where nothing is lost if the
    hub dies.

---

## 1. What I found in the code (so the spec can rely on it)

### 1.1 Cloud app (`apps/cloud`)

| Fact | Where |
|---|---|
| Boot order: load env → create pool → **run migrations** → build server → `listen({ host: '0.0.0.0', port: env.PORT })`. A failed migration (or a DB that is down) exits with code 1 before the port opens. | `apps/cloud/src/main.ts:10-24` |
| Env vars (all required): `DATABASE_URL`, `JWT_SECRET` (≥ 32 bytes), `REFRESH_TOKEN_SECRET` (≥ 32 bytes), `PORT`, `HUB_MIN_VERSION`. Nothing else is read. | `apps/cloud/src/lib/env.ts:4-13` |
| **`HUB_MIN_VERSION` is parsed and never used**, and hubs report the constant `HUB_VERSION = '0.0.0'`. Set it to `0.0.0`; it controls nothing today. | `env.ts:12`; `apps/hub/src/lib/health.ts:6` |
| The support CLIs (`seed-tenant`, `issue-registration-code`, `reset-owner-password`, `link-owner-staff`, `set-branch-settings`, `restore-bump`, `seed-demo`) read the same env and need a DB connection. Runbooks run them with `pnpm --filter …` and raw SQL — the box will have neither pnpm nor psql unless setup installs a client (§6.3). | `apps/cloud/package.json` scripts; `docs/runbooks/owner-password-reset.md` |
| **`tsx` is a devDependency of `@pos/cloud`** (it is a dependency of the hub), but the service runs `node --import tsx`. A production-only install cannot start the cloud → code item C-7. | `apps/cloud/package.json:31`; `apps/hub/package.json:23` |
| DB pool is `new pg.Pool({ connectionString })`: no SSL options, **no `'error'` listener**, default pool size 10, **no connection timeout**. TLS to Postgres comes only from the connection string; the locked `pg-connection-string@2.14.1` handles `sslmode=verify-full` + `sslrootcert=<file>`, so verified TLS needs no code change. | `apps/cloud/src/db/client.ts:3-5`; `pnpm-lock.yaml:1569` |
| **A dropped idle DB connection crashes the cloud** (no `'error'` listener). Reproduced by the reviewer with pg 8.23.1 + PG 16: `pg_terminate_backend` on an idle connection → process exit 1. AWS DB maintenance can drop connections. → code item C-6. | `client.ts:3-5`; review CD-3 |
| Migrations `0001`–`0031`, each in its own transaction, checksum-checked, **roll-forward only** (`MigrationUnknownVersionError`). No advisory lock (fine with one process). | `apps/cloud/src/db/migrate.ts:18-26, 54-79, 95-98` |
| Health: `GET /v1/health` runs `SELECT 1`; 200 `{status:'ok', version, db:'ok'}` or `SERVICE_UNAVAILABLE`. `version` is the constant `'0.0.0'`. | `apps/cloud/src/modules/health/routes.ts:5-15` |
| Owner pages served by the cloud at `/owner/` from `apps/client/dist/owner/` (path relative to the source file), **read into memory at start**; a new build needs a restart. A missing build answers 404; the server still starts. | `apps/cloud/src/server.ts:112-113`; `apps/cloud/src/lib/client-dist.ts:9, 35-50` |
| Owner app calls the API on the **same origin** with relative paths, `Authorization: Bearer`, tokens in `sessionStorage` → **no cookies, no CORS**. | `apps/client/src/api/cloud-admin.ts:112, 288-289` |
| Owner sessions: access token is a JWT (`JWT_SECRET`); **refresh tokens are looked up by `sha256(token)` in `owner_refresh_tokens`**; `REFRESH_TOKEN_SECRET` only derives the successor token for the 30 s grace path. So rotating a secret does **not** sign owners out (CD-6, §6.2). | `apps/cloud/src/modules/owner-auth/service.ts:355-385` |
| Logs: Fastify JSON to stdout; `authorization` header and secret fields redacted. | `apps/cloud/src/server.ts:29-42, 72-91` |
| Owner login limits: per-IP limiter (`IP_LIMIT = 30` per 15 min) and per-account lockout (10 failures, 15 min). The per-IP limiter keys on `request.ip`. | `owner-auth/service.ts:28-31, 55-60, 153, 212`; `owner-auth/routes.ts:34, 46, 114` |
| **No `trustProxy`.** Behind Caddy every `request.ip` is `127.0.0.1`, so the per-IP limiter would count all owners as one client → C-1 (blocking). The reviewer tested the fix on fastify 5.12.7: with `trustProxy: 'loopback'` the real client IP is used and a spoofed left-hand `X-Forwarded-For` is ignored. | `server.ts:72-91`; review CD-12 |
| **No WebSocket today** (no `@fastify/websocket`, no WS route); the owner view polls. `wss://` must pass through the proxy for later, nothing uses it yet. | `apps/cloud/package.json`; `server.ts:98-113`; `apps/client/src/features/owner-view/useRead.ts:20` |
| **No e-mail is sent** by the cloud → no mail secrets. | grep of `apps/cloud/src`; `owner-password-reset.md` |
| **No SIGTERM handler** (the hub has one). | `apps/cloud/src/main.ts`; `apps/hub/src/main.ts:22-23` |
| **`restore-bump` CLI**: after a cloud DB restore it raises every branch's `config_version` and the tenant's `directory_version` to "now" and bumps `branch_owner_sync.generation`, so hubs apply the restored data. Every cloud restore must run it (CD-5). | `apps/cloud/src/cli/restore-bump.ts:8-10`; 01a §6.7a S42; `docs/manual-test-01a.md:209` |
| Hub-facing routes today: `/v1/hubs/register`, `/v1/hubs/confirm`, `/v1/sync/config`, `/v1/sync/owner-days`, `/v1/sync/owner-days/reset`. **`/v1/sync/events` is not built** (06, "Not started"). | `apps/cloud/src/modules/*`; `docs/specs/README.md` row 06 |

### 1.2 Hub (`apps/hub`) — what it needs from the cloud

| Fact | Where |
|---|---|
| The only cloud setting is `cloud_base_url` in `/etc/pos-hub/config.json`; any string is accepted. | `apps/hub/src/config/schema.ts:15, 59` |
| The client strips `/` and `/v1`, calls `${root}/v1/...`, 10 s timeout. | `apps/hub/src/setup/cloud-client.ts:35-60` |
| First provisioning: registration code at `hub:3000/setup` → `POST /v1/hubs/register` → `POST /v1/hubs/confirm`; `branch_id` + `branch_api_key` stored in the hub config file. | `cloud-client.ts:38-58`; `schema.ts:33-41`; foundation §5.6, §5.7 |
| Config poll every 60 s; owner-view worker every 60 s (20 s timeout); refused docs set aside, retried every 24 h and at start. | `packages/events/src/config.ts:20`; `apps/hub/src/owner-view/worker.ts:28, 31`; `owner-view/cloud-client.ts:23` |
| Hub clock from NTP (`After=time-sync.target`). | `apps/hub/deploy/hub.service:3-4` |
| Hub runtime: systemd + Node 22 from source (`node --import tsx src/main.ts`), non-root, `Restart=always`, `RestartSec=1`. | `apps/hub/deploy/hub.service:1-16` |
| Hub backups today: only a pre-migration backup. Nightly USB backup (D53) is 06, not built. | `apps/hub/src/db/pre-migrate-backup.ts`; foundation §5.10 |
| Deploy order: **cloud first, then hubs**. | `docs/runbooks/owner-sync.md` |
| There is **no hub installation guide** in the repo yet (only two runbooks). | `docs/runbooks/` |

### 1.3 Specs — what they say about hosting today

| Fact | Where |
|---|---|
| Foundation §1: cloud hosting "AWS ap-south-1 (Mumbai)"; DB "smallest managed tier". | `docs/specs/00_Foundation_Spec_v1.19.md:263-264` |
| Foundation §5.3 "Fastify API (Docker — D55)"; §8 "Single Docker container on one AWS instance". | same file `:1167-1170`, `:1912` |
| Foundation §8 D57: single-AZ is acceptable because of the "gap-free event copy plus local USB backups" — **neither is built yet**. | same file `:1919` |
| Foundation §6.4: base `https://<api-host>/v1`. | same file `:1722-1727` |
| README R1 (no India), R10 (me-central-1). No Lightsail mention anywhere. | `docs/specs/README.md:123, 132` |
| Pilot date 2027-02-28; milestone A includes 06's backups. | `docs/specs/README.md` milestones |
| The repo is **public**: nothing secret in git or in GitHub releases. | `.github/workflows/gate.yml:2` |

---

## 2. Compute (question 1)

**One Lightsail Linux instance, Ubuntu 24.04 LTS, $12 plan (2 GB RAM, 2 vCPU, 60 GB SSD, 3 TB transfer), in
Singapore.**

- The cloud is off the hot path (D57): 3 hubs × two 60 s polls, the owner app polling, occasional admin edits.
- Memory decides: Node + the owner build in memory, argon2id at 19 MiB per login, Caddy, the OS, and a **second
  Node process** whenever a support CLI or the nightly dump runs, or during a deploy. 2 GB covers all of them at
  once; 1 GB does not.
- Swap: if `swapon --show` is empty on the image, setup adds a 1 GB swap file (insurance against an OOM kill during
  a deploy; *unverified whether the Lightsail Ubuntu image has swap*).

| Option | $/month | Verdict |
|---|---|---|
| **Instance 2 GB** | 12 | **Chosen.** Shell for the CLIs, same systemd pattern as the hub. |
| Instance 1 GB | 7 | Fallback only; deploy + CLI + dump at once risks OOM. |
| Instance 4 GB | 24 | Not needed until 06 event ingest. |
| Container service Micro | 10 | Rejected: second deploy pattern, and no shell for the runbook CLIs. |

**Free tier**: none is assumed. Lightsail's old "3 months free" trials are no longer offered to new customers;
AWS now gives Free Tier credits instead, and a free-plan account closes after 6 months (CD-2). Credits, if any,
just lower the first bills.

---

## 3. Database (question 2)

**Lightsail managed PostgreSQL 16, Standard $15 plan (1 GB RAM, 40 GB SSD), private mode, Singapore, same account.**

### 3.1 Facts (checked 2026-12-16)
- PostgreSQL 12–16 offered → 16 matches foundation §1 and CI.
- Automatic backups free: **point-in-time restore to any 5-minute mark in the last 7 days**, always into a **new**
  database (new endpoint).
- Manual snapshots kept until deleted, $0.05/GB-month. **No automatic snapshots for databases.**
- A deleted database cannot be recovered; the delete dialog offers a final snapshot → always take it.
- Private mode: reachable only from Lightsail resources in the same account and region. Setup **checks that public
  mode is off** on the DB page (*the docs do not say it is the default*).
- DB maintenance and backups can make the DB briefly unavailable. Their windows are in **UTC**, at least 30 min each,
  and cannot overlap. Setup sets them to the slots in decision 5 with AWS CloudShell in the console — no access keys
  created.

### 3.2 Encryption at rest (CD-10)
The AWS pages **disagree**: the pricing page lists the $15 plan with "no data encryption"; the Lightsail DB FAQ says
all data is encrypted at rest. The owner chose $15 (D-2). Setup reads the DB detail page; if it shows "not
encrypted", that is recorded and accepted for the pilot. What encryption at rest protects against (someone reading
AWS's physical disks) is not our realistic threat; the realistic ones are stolen logins and leaked keys (§10).

### 3.3 How the app connects
- `DATABASE_URL=postgres://<user>:<password>@<private endpoint>:5432/<db>?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem`
- **RDS global CA bundle** (holds every current AWS root; survives a CA rotation better than a regional file, CD-21).
  Setup proves it: `psql "<url>" -c 'select 1'` with `sslmode=verify-full`.
- DB password: **letters and digits only, 32 characters** — safe in a URL, and read the same by systemd and by Node's
  `--env-file` (they differ on `#`, quotes and `$`; CD2-4). A database restored from PITR or a snapshot gets a
  Lightsail-generated password: **the restore runbook sets a new alphanumeric one before using it.** No quotes and no
  comments in `cloud.env`.
- One DB user (the Lightsail master user); a separate app role buys nothing, the app runs DDL migrations.
- Pool (code item C-6): explicit `max` (5), `connectionTimeoutMillis` 5 s, an `'error'` listener, and
  **`statement_timeout` 10 s** (server side: Postgres cancels the statement, the transaction aborts cleanly, `ROLLBACK`
  works). **Not** a pool-wide `query_timeout`: that is a client-side timer, and the reviewer showed (pg 8.23.1 +
  PG 16) that a timed-out client goes back to the pool still inside its transaction, so the **next** request committed
  the failed request's row (CD3-1). `query_timeout` is kept only on the health `SELECT 1`, so a blackholed DB still
  answers 503 fast. Every transaction helper calls `client.release(error)` on its error path, so a client that failed
  mid-transaction is destroyed, never reused — the spec lists the 8 sites (CD4-6): the 3 helpers
  `lib/idempotency.ts:22`, `lib/idempotency.ts:64`, `cli/system-context.ts:19`, and the 5 inline blocks
  `hub-registration/service.ts:37, 92` and `owner-auth/service.ts:176, 266, 357`. With `statement_timeout` this is a
  backstop, kept on purpose. The boot migration uses a **separate pool factory** (today `main.ts` and the CLIs share
  one `createPool`) with no statement or query timeout (a long migration must not be cut off) but the same 5 s
  `connectionTimeoutMillis`, so a DB that accepts connections and never answers cannot hang boot (CD4-8). Setup records `SHOW max_connections;`.
- Shell tools (`psql`, `pg_dump`) never take the URL on the command line (other users could read it in the process
  list, CD2-8). Setup writes **`/etc/pos-cloud/pg_service.conf`** (`0640 root:poscloud`) with host, port, dbname,
  user, password, `sslmode=verify-full`, `sslrootcert`; tools run with `PGSERVICEFILE=… PGSERVICE=pos`.
- The DB login lives in two files (`cloud.env` for Node, `pg_service.conf` for shell tools). Only one script,
  **`pos-cloud-set-db <endpoint>`**, ever writes them, so they cannot drift (CD3-5). It **asks for the password at a
  silent prompt** (never on the command line, where shell history, `ps` and sudo's log would keep it, CD4-2), writes
  both new files as temp files next to the real ones with `install -m 0640 -o root -g poscloud` (so they keep the
  right owner after the rename, CD5-2), proves the temp `pg_service.conf` with a `verify-full` `select 1` run as
  `poscloud`, checks the temp `cloud.env` is readable by `poscloud` (`sudo -u poscloud test -r`), and only then renames
  each into place (CD6-5). A `trap` deletes the temp files on any
  failure, so no file with the password is left behind. Two renames are not one atomic step, but nothing changes
  unless the test passed; a crash between the renames is fixed by running the script again.

### 3.4 fsync on
Setup and every plan change run `SHOW fsync; SHOW synchronous_commit; SHOW full_page_writes;` → `on`, `on`, `on`
(CLAUDE.md). We never change them.

### 3.4a New database checklist (CD3-5)
Every **new** database — PITR restore, snapshot restore, resize (§3.6), rebuild (§8.4), drill — starts without our
setup: Lightsail gives it its own password, its own windows, no alarms, and public mode is not guaranteed off. The
runbook's checklist, run on every new DB:
1. set a new 32-character alphanumeric master password;
2. public mode **off** (DB page, Networking);
3. backup and maintenance windows to the decision-5 slots;
4. the two DB alarms (free storage, CPU) on the new DB;
5. `SHOW fsync; SHOW synchronous_commit; SHOW full_page_writes;` → `on`;
6. production DB only: `pos-cloud-set-db <endpoint>` (password at the prompt; it also proves `verify-full`);
7. production DB only: `pos-cloud-psql -c 'select 1'` once more after the switch.
The drill (§8.3) runs steps 1–5 and uses its own `drill` service entry instead of 6–7.

### 3.5 Storage growth — note for 06 *(estimate)*
40 GB is plenty today. **If** 06 copies every R6 event to the cloud (≈ 75,000/day/branch × 3, including ≈ 30,000
`audit` receipts a day — 06 has not decided this), that is ≈ 82 M rows/year, roughly 40–80 GB/year at a guessed
0.5–1 KB per row. 06 must size this with real row sizes. The free-storage alarm (§9) warns early.

### 3.6 Moving to a bigger plan (runbook, CD-10)
`systemctl disable --now pos-cloud` (so neither the 22:55 reboot nor the owner's Reboot button can restart the app on
the old DB and lose its writes, CD8-3) → manual snapshot → create the new plan from it → **new database checklist
(§3.4a)**, which points `cloud.env` and `pg_service.conf` (so also the nightly dump) at the new endpoint →
`systemctl enable --now pos-cloud` → check health → delete the old DB (with a final snapshot) after 7 days. No `restore-bump` (same data).
Downtime: **time it once on a throw-away DB** before promising a number.

---

## 4. Runtime on the box (question 3)

**systemd + Node, exactly like the hub. No Docker.**

### 4.1 The unit
`pos-cloud.service`, user `poscloud`, `WorkingDirectory=/opt/pos-cloud/current/apps/cloud`,
`ExecStart=/usr/bin/node --import tsx src/main.ts`, `EnvironmentFile=/etc/pos-cloud/cloud.env`, and:

- `[Unit]`: `After=` / `Wants=network-online.target time-sync.target`, and **`StartLimitIntervalSec=0`** (a `[Unit]`
  option, CD2-12).
- `[Service]`: `Restart=always`, **`RestartSec=5`** (CD-3). Prevents: during DB maintenance the app fails its boot
  migration over and over, and systemd gives up. (`RestartSec=5` alone already stays under the default 5-in-10 s
  limit; `StartLimitIntervalSec=0` is written anyway so nobody "tunes" `RestartSec` down and brings the problem back.)
- `time-sync.target` does not wait for a synced clock by itself; the setup `timedatectl` check is the real guard.
- `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=full`, `ProtectHome=true`.
- `[Install]`: `WantedBy=multi-user.target`. Setup installs the unit but does **not** enable or start it (no release
  exists yet, so it would fail every 5 s, CD4-9). **Every normal deploy** runs `systemctl enable` and then `restart`
  (§7.2 step 4), so the first deploy turns it on, and a deploy after a restore abandoned **before**
  `pos-cloud-set-db` turns it back on (CD7-3). After `pos-cloud-set-db`, a plain deploy is never used: §7.3's restore
  exit applies (CD13-2). The dump timer
  (`WantedBy=timers.target`) is enabled and started by setup. Without `enable` the cloud stays **stopped** after every
  reboot — the owner's Reboot lever (§10.2) and every automatic security reboot would take it down (CD3-7).

Why not Docker (CLAUDE.md "no extra patterns"): one app, one runtime; Docker adds a daemon, image builds and a
registry for nothing. Changes foundation §5.3 and §8 (§14 F-2, F-3).

### 4.2 Installing Node and Caddy
- **Node**: NodeSource apt repository pinned to `22.x`; setup checks `node --version` against the root
  `package.json` `engines` (`>=22.22.2 <23`) and refuses otherwise (CD-19). The future hub installation guide uses
  the same method.
- **Caddy**: its official apt repository.
- **PostgreSQL client 16** (`postgresql-client-16`, Ubuntu 24.04's default) for `pg_dump` and the `pos-cloud-psql`
  wrapper (CD-8).
- `age` (for the nightly dump, §8.2).
- `unattended-upgrades` patches only Ubuntu's own packages. **Node and Caddy are patched by hand once a month in the
  night window (decision 5)** (runbook line, CD-9).

### 4.3 Node 22 end of life (CD-9)
Node 22 security support ends **2027-04-30**, two months after the pilot starts. Decision D-5: the move to Node 24 is
its own piece of work for the cloud **and** the hub together (foundation §1 and `engines` pin 22). Until it ships,
this is an accepted, dated risk: **upgrade before 2027-04-30.**

---

## 5. Domain, HTTPS and wss:// (question 4)

**Static IP → one A record `pos.linecard.co` → Caddy (Let's Encrypt) → Node on `127.0.0.1:3000`.**

```
Caddyfile (sketch, for the spec):
pos.linecard.co {
    header Strict-Transport-Security "max-age=31536000"
    redir / /owner/
    reverse_proxy 127.0.0.1:3000
}
```

- **Static IP** (free while attached): survives stop/start and instance replacement; DNS and hubs never change.
- **DNS**: one A record at linecard.co's DNS provider. **No AAAA record** and IPv6 off on the instance for the
  pilot (CD-12): one IPv6 client owns a whole /64 and could rotate addresses past the per-IP login limit.
- **TLS by Caddy**: free, auto-renew, WebSocket upgrades pass through with no extra config → `wss://` works when a
  module adds a socket. **Ports 80 and 443 both open** (CD-11): Caddy's documented requirement; port 80 only
  redirects to https and answers the ACME challenge.
- `redir / /owner/`: the owner's bookmark can be the bare name (CD-26).
- `encode gzip` left out: the config-sync route already gzips, other responses are small (CD-25).
- Same origin for `/v1/*` and `/owner/` → no CORS, no cookies.
- Hubs' Node `fetch` trusts Let's Encrypt; nothing to install on the mini PCs.

| Option | $/month | Verdict |
|---|---|---|
| **Caddy + Let's Encrypt** | 0 | **Chosen.** |
| Lightsail load balancer + ACM cert | 18 | Rejected: costs more than the box, adds no availability with one instance. |
| nginx + certbot | 0 | Two pieces and a renewal job instead of one. |

**Required with the proxy** (code items): C-1 `trustProxy: 'loopback'`; C-2 listen on `127.0.0.1` in production.

---

## 6. Secrets and config (question 5)

### 6.1 Where things live

| What | Where | Readable by |
|---|---|---|
| `DATABASE_URL`, `JWT_SECRET`, `REFRESH_TOKEN_SECRET` | `/etc/pos-cloud/cloud.env`, `0640`, `root:poscloud` | root, `poscloud` |
| `HOST=127.0.0.1` (C-2), `PORT=3000`, `HUB_MIN_VERSION=0.0.0` (unused, §1.1) | same file | same |
| `pg_service.conf` (same DB credentials, for `psql` / `pg_dump`) | `/etc/pos-cloud/pg_service.conf`, `0640`, `root:poscloud` | root, `poscloud` |
| RDS global CA bundle | `/etc/pos-cloud/rds-global-bundle.pem` (public file) | anyone on the box |
| `age` **public** key for the nightly dump | `/etc/pos-cloud/backup.pub` (public) | anyone on the box |
| `age` private key, DB master password, AWS root login, SSH private key, copies of the env values | developer's (and owner's) password manager | people only |

- `JWT_SECRET` and `REFRESH_TOKEN_SECRET` generated on the box at setup (`openssl rand -base64 48`; ≥ 32 bytes per
  `env.ts:4-5`).
- Nothing secret in git or GitHub (public repo). The spec adds `apps/cloud/deploy/cloud.env.example` with names only.
- **CI holds no AWS credentials and no SSH key** (the box pulls releases, §7).

### 6.2 Emergency: sign an owner out (CD-6, CD2-11, CD3-8)
- **Phone lost / someone knew the password**: the owner changes his password in the owner app (that ends every
  other session), or the developer runs `pos-cloud-cli reset-owner-password` after the call-back check
  (`owner-password-reset.md`). Both raise `credential_version`, which every JWT request and every refresh checks
  (`plugins/tenant-scope.ts:66`, `owner-auth/service.ts:373`), so old sessions end at once. No new CLI is needed while
  a tenant has one owner (C-8 cut, CD3-8; revisit when a tenant has several owners).
- **A secret leaked** (`JWT_SECRET` or `REFRESH_TOKEN_SECRET` seen by someone): rotate **both** in `cloud.env`,
  `systemctl restart pos-cloud`, and also run `reset-owner-password` if tokens may have leaked. Rotating
  `REFRESH_TOKEN_SECRET` alone breaks the 30 s grace path (500); rotating either alone is never the lever.

### 6.3 Running CLIs and SQL on the box (CD-8, CD-18)
- `pos-cloud-cli <name> …` runs
  `sudo -u poscloud node --env-file=/etc/pos-cloud/cloud.env --import tsx src/cli/<name>.ts …` from
  `/opt/pos-cloud/current/apps/cloud`. Node reads the env file itself (no shell sourcing, so `$` and backticks are
  never expanded). **Allow-list**: `seed-tenant`, `issue-registration-code`, `reset-owner-password`,
  `link-owner-staff`, `set-branch-settings`, `restore-bump`. **`seed-demo` is never allowed in production.**
  Before running, the wrapper **prints the DB host** it is about to touch (CD3-9), so a drill never bumps production
  by mistake.
- `pos-cloud-cli --env-file <other file> <name> …` points a CLI at a **different** database (the restore drill's copy)
  without touching the live `cloud.env` (CD2-5, C-9). The wrapper passes **only** that file to Node, never both.
- `pos-cloud-psql` runs `sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf PGSERVICE=<name> psql …`
  (`<name>` = `pos` by default; the wrapper's own `--service drill` option sets it — `psql` itself has no such flag).
  The variables are set **after** `sudo` because `sudo` drops them; the password never appears on a command line
  (CD3-10).
- Every runbook is updated from `pnpm --filter …` to these two wrappers (§14 RB-items).

---

## 7. Release flow (question 6)

**CI builds; a person deploys with one command in the window; ~10 s downtime plus migration time; rollback by
switching folders (no new migration) or by PITR restore (new migration).**

### 7.1 Build — GitHub Actions `cloud-release.yml` (manual button, `main` only) (CD-4, CD-17, CD-20)
1. Refuse unless the `gate` check is green for that exact commit.
2. Clean checkout. Build the owner pages: `pnpm install --frozen-lockfile`, then
   `VITE_SUPPORT_PHONE=<repo variable> pnpm --filter @pos/client build`.
3. In a **second clean directory**: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` (cloud and the
   workspace packages it uses, production deps only — needs C-7, `tsx` moved to `dependencies`; the reviewer ran it
   with pnpm 12.15.0: 3 of 7 projects, 27 MB, relative symlinks). `@pos/domain` and `@pos/events` are TypeScript
   source run by `tsx` — no build step. Copy in `apps/client/dist/owner/`. The tarball holds **only**
   `apps/cloud`, `packages/domain`, `packages/events`, `node_modules`, `apps/client/dist/owner` and `RELEASE`, in
   repo layout so `CLIENT_DIST_DIR` (`client-dist.ts:9`) resolves (CD2-14). Built on `ubuntu-24.04` x64, so the
   native `@node-rs/argon2` and `esbuild` binaries match the box.
4. Write `RELEASE`: commit SHA + list of migration files as **bare file names** (`0031_pass_late_buzz.sql`) — the
   same form as `schema_migrations.name` (`migrate.ts:70, 92`), so the two lists compare directly (CD10-2).
5. **Smoke test the tarball**: unpack in a clean dir, start it against CI's Postgres, `curl /v1/health` → `ok`, and
   check the reported version (needs C-3).
6. Publish `cloud-<sha12>.tar.gz` as a GitHub release asset, and print its **SHA-256 in the run summary**.

### 7.2 Deploy — on the box, in the deploy slot (03:00–03:30 PKT, decision 5)
`sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash from the run summary>`:
1. download the asset; check its SHA-256 equals the one typed (not a file from the same release, CD-17) and that
   `RELEASE`'s commit equals `<sha12>`;
2. print the **UTC time now, rounded down to the last 5-minute mark** (the PITR point to go back to; PITR has 5-minute
   steps, CD2-5) and the new migration files, if any, and write one line to the journal
   (`logger -t pos-cloud-deploy "<deploy|retry|rollback> <new> from <old> sha256 <hash> pitr <time>"`; `--rollback`
   and `--no-start` write the same line). This **deploy log** is a human aid only — the restore does not depend on it
   (§7.3, CD9-1). On a **retry** of the release that is already `current`, it prints and logs the **first** run's PITR
   time again (a new time could fall after that run's migration, CD8-2) and skips step 3;
3. if a new migration **rewrites or deletes existing rows** (the release notes say so), stop and ask for a manual
   DB snapshot first; plain additive migrations rely on PITR (CD-25);
4. unpack with `tar --no-same-owner` to `/opt/pos-cloud/releases/<sha12>/`, `chown -R root:root` (code is
   root-owned, readable by `poscloud`, never writable by it; CD2-14); if `current` already points at `<sha12>` (a
   retry), leave both links as they are (CD7-2); otherwise set **`previous`** to where `current` pointed and point
   `current` at the new folder; then `systemctl enable pos-cloud` and `systemctl restart pos-cloud` (CD7-3);
5. poll `https://pos.linecard.co/v1/health` up to 60 s and check the version → OK / FAILED;
6. keep the last 3 release folders, and **never delete the folders `current` or `previous` point to** (CD6-1).

"The previous release" always means the **`previous` link**: the last release that actually ran on production. It
is never "the next-newest folder", which could be a release that was only rehearsed (`--unpack-only`) and rejected,
whose boot would then run its rejected migration (CD6-1). `--rollback` points `current` at `previous` and then
**removes** `previous` — it never swaps, so running it twice can never land back on the failed release. With no
`previous` it refuses and changes nothing (CD7-1).

Two extra modes (C-10):
- `--no-start` does steps 1–4 without the `enable` and `restart`, and **leaves `previous` empty** instead of
  pointing it at the old `current` (that old release is usually the bad one the restore is leaving, CD9-2). The full
  rebuild and the restore use it, so `restore-bump` always runs before the app (CD4-3, CD5-1). (A `--rollback
  --no-start` combination existed until v1.1; nothing uses it, so it is gone, CD11-3.)
- `--unpack-only` does step 1 and step 4's unpack + `chown` only — no snapshot prompt (a rehearsal touches no
  production data, CD6-3), and it **does not touch `current` or `previous`** — for the
  migration rehearsal (§12), so a restart, the 22:45 `needrestart` or the 22:55 reboot can never start the new
  release on production early (CD5-5).

**Downtime**: about 10 s without migrations, plus the migration time; release notes estimate it when a migration
rewrites data (CD-27). Hubs retry on their next 60 s poll; the owner app shows "offline, retrying" briefly.

### 7.3 Rollback
- **No new migrations** → `sudo pos-cloud-deploy --rollback` (previous folder, restart, ~10 s).
- **New migrations** → old code cannot start on the new schema (roll-forward only).
  1. **Roll forward** (preferred): fix on `main`, build, deploy.
  2. **Restore** (order matters, CD2-5, CD3-9, CD6-2, CD8-1):
     1. **`systemctl disable --now pos-cloud`** (stopped *and* not started at boot, so the 22:55 automatic reboot or
        the owner's Reboot button cannot start it mid-restore).
     2. PITR (or snapshot restore) to the chosen point into a new DB → **new database checklist** (§3.4a, including
        `pos-cloud-set-db`).
     3. **Pick the release R from the restored DB itself** (CD8-1, CD9-1, CD10-1): `pos-cloud-psql -c 'select name
        from schema_migrations order by version'` gives the exact migrations the restored DB has. Migration versions
        are 1, 2, 3… with no gaps and merged files never change (`migrate.ts:95-98`), so two lists are equal exactly
        when their **last** names are equal. **First**, if the restore is needed because `current`'s own code damaged
        the data, mark `current`'s newest note line **"rolled back"** (CD11-2). Then:
        - R is the release on the **newest unmarked line** of the deploy note (RB-2) whose last migration matches the
          restored DB — normally `current` itself for a data-only restore. A code-only release that failed and was
          rolled back has its line marked, and a release built but never deployed has no line, so neither is picked;
          a release rolled back once and deployed again later has a new, unmarked line and is picked normally
          (CD11-1).
        - R is `current` → no switch; `previous` stays as it was — harmless, because `previous` is older: a later
          rollback to it either boots or is refused at boot (CD10-3). Otherwise switch without starting:
          `pos-cloud-deploy cloud-<R> --sha256 <hash from the note> --no-start` (from the folder if it is still on the
          box, else from its GitHub release asset); this leaves `previous` empty (CD9-2).
        - **No release matches** (e.g. a release with two migrations whose boot committed the first and failed on the
          second): start nothing. Either restore again to the failed deploy's printed PITR time (whose list does
          match a release), or roll forward with a fixed release D — as a **restore exit**, not a normal deploy:
          `pos-cloud-deploy cloud-<D> --sha256 <hash> --no-start` → `restore-bump` for every tenant →
          `systemctl enable --now pos-cloud` → health check — this **is** steps 4–5 for that case, so they are not run
          twice. D gets its deploy-note line like any deploy (CD10-4, CD12-1).
        An older release would refuse to boot (`MigrationUnknownVersionError`); a newer one would run migrations the
        restore just removed. No log is needed, so this works after log rotation and on a rebuilt box.
     4. `pos-cloud-cli restore-bump --tenant <id>` **for every tenant** (CD-5).
     5. **`systemctl enable --now pos-cloud`** → check a hub picks up config.
     Cloud writes after the restore point are lost; config edits made then are redone by hand; owner-day docs come
     back from hubs as they push.
     6. **The old production DB** (CD14-1): keep it 7 days. It is the only place that still holds the config edits
        made after the restore point — read them from its `config_audit` (`pos-cloud-psql` with a temporary `old`
        service entry, removed afterwards) to redo them by hand. Then delete it with a final snapshot, as §3.6 does,
        so it stops billing.
- **One rule for every path** (CD8-4, CD12-1): once `pos-cloud-set-db` has pointed production at a restored DB, every
  way out of the restore — R found, roll-forward with D, or an abandoned restore followed by a roll-forward — uses the
  same order: **switch with `--no-start` when R is not `current`** (which leaves `previous` empty, so no later
  `--rollback` can reach the release the restore is leaving; when R is `current` there is no switch, step 3) → **`restore-bump` for every tenant** → **`systemctl enable --now pos-cloud`** →
  health check. A plain deploy is never the restore's exit. (Hubs apply config only when `config_version` goes up,
  `apps/hub/src/sync/config-poller.ts:162`, and owner edits add only 1, `apps/cloud/src/lib/config-version.ts:20, 43`;
  without the bump, hubs silently ignore the restored config and the owner's next edits.)

---

## 8. Backups and restore (question 7)

### 8.1 What in the cloud is irreplaceable?
- **Canonical only in the cloud**: tenant config (menu, variants, recipes, stock items, staff, roles, PIN hashes,
  branches, billing settings), owner accounts, `config_audit`. Hubs hold only their pushed copy.
- **Rebuildable from hubs**: owner-day docs; later (06) the event copy.
- **On the box**: `cloud.env` (copy in the password manager); the Caddy certificate, `rds-global-bundle.pem`,
  `backup.pub`, `pg_service.conf` and the deploy scripts — all recreated by the setup script (CD-29).

### 8.2 Layers

| Layer | What | Retention | Cost | Prevents |
|---|---|---|---|---|
| PITR | Lightsail automatic, 5-min points | 7 days | free | DB failure; mistakes noticed within a week |
| Monthly snapshot | manual, 1st of the month (calendar) | **3** (see note) | cents *(unverified, CD2-10)* | damage noticed after > 7 days and after the laptop's 30 days |
| **Nightly dump on the box** (CD-7, CD2-1) | `pos-cloud-dump.timer` at 22:40 UTC (03:40 PKT) runs a bash script as `poscloud` (below) | 7 nights | $0 | — (staging point for the pull) |
| **Daily pull to the laptop** (D-4, D-6) | laptop systemd user timer, `Persistent=true`, pulls `latest.age` as the read-only user `posbackup` (below) | 30 days | $0 | **losing the AWS account** (unpaid card, hacked login, lost MFA) |

Snapshot note (CD2-10): AWS does not say whether a DB snapshot bills on used data or on the plan's 40 GB. Keep 3
monthly snapshots and read the bill after the first one; if it is billed on used data (cents), raise retention to 12.

Left out (CD2-17): a "golden" instance snapshot (the setup script rebuilds the box anyway; take one only before a
major OS upgrade) and a forced monthly copy to the owner (the owner may ask for one; it is his choice, not a duty).

**The dump script** (`/opt/pos-cloud/bin/pos-cloud-dump`, CD2-1):
- `#!/usr/bin/env bash` with `set -euo pipefail` — a failed `pg_dump` fails the whole job.
- `PGSERVICEFILE=/etc/pos-cloud/pg_service.conf PGSERVICE=pos pg_dump -Fc` (client 16, same major as the server)
  `| age -R /etc/pos-cloud/backup.pub > /var/backups/pos-cloud/<name>.tmp` — the temp file is created **inside** the
  setgid backup directory, so it gets group `posbackup` from the start (a temp file made elsewhere and moved in keeps
  group `poscloud`, and every pull would fail, CD4-7).
- Checks: the file is at least 100 KB (an empty schema already dumps to ~181 KB) **and**, except on the very first
  run, at least half the size of the previous good dump; otherwise exit 1.
- Only then: `mv <file>.tmp` → `/var/backups/pos-cloud/pos-<UTC date>.age` and re-point **`latest.age`** with
  `ln -sfn` (atomic). Retention counts and deletes **only `pos-*.age`** files: keep the newest 7, and **never delete
  the file `latest.age` points to**. A `trap` deletes this night's `.tmp` on any failure (CD5-6).
- Directory `/var/backups/pos-cloud` is `2750 poscloud:posbackup` (setgid), and the service runs `User=poscloud`,
  `UMask=0027`, `Type=oneshot` — new files come out `0640 poscloud:posbackup` with no `chgrp` (a `chgrp` by
  `poscloud` is not allowed and would fail every night, CD3-4).
- A failure leaves `latest.age` on the last good file; the laptop notices because the bytes do not change (below).

**The pull user** (CD2-2, CD3-3): a separate system user `posbackup` with login shell **`/bin/sh`** (sshd runs a
forced command through the login shell; with `nologin` the pull returns an error text instead of the dump), a
locked password, no sudo; its `authorized_keys`
holds one laptop key with `restrict,command="cat /var/backups/pos-cloud/latest.age"`. That key can do nothing but
read the newest encrypted dump, so it can live on the laptop without a passphrase. The developer's own sudo key keeps
its passphrase and is never used by a timer.

**The laptop script** (`pos-backup-pull`, systemd user timer, D-6): `ssh posbackup@<box static IP> > new.age` (`ssh`,
not `scp` — `scp` cannot work with this forced-command key); refuses a file under 100 KB; computes its **SHA-256** and
compares it with the previous pull (CD3-2). `age` uses a fresh random key every run, so a new dump always has a new
hash; the **same** hash means the box made no new dump, and the file is not kept. Files are named by the laptop's
date of the pull; keeps 30; prints a warning (and a desktop notification) when the last **new** file is more than
2 days old. The laptop cannot read the content (no private key there); content is proven by the
drill (§8.3) and by a monthly `age -d … | pg_restore --list` done by hand with the key from the password manager.

**After the first deploy** (not at setup: before it the DB has no schema, its dump is under the 100 KB floor, and the
service is not yet enabled, CD8-5), RB-4's last steps run the dump once by hand
(`systemctl start pos-cloud-dump.service`), run the real laptop pull once and decrypt the result with the key from the
password manager, then test the owner's emergency sheet (§10.2).

### 8.3 Restore drill (before go-live, then every 6 months)
1. PITR-restore the DB to "10 minutes ago" (rounded down to 5 min) as a new database; run checklist steps 1–5
   (§3.4a) against it.
2. Add a `drill` entry to `pg_service.conf` (by hand — one of the **two** temporary hand-written entries, `drill`
   here and `old` in §7.3 step 6, both removed after use; the `pos` entry is written only by `pos-cloud-set-db`, CD15-1;
   removed again in step 6) and create `/etc/pos-cloud/drill.env` with `install -m 0640 -o root -g poscloud` (a plain
   `cp` leaves it `root:root`, and `poscloud` cannot read it, CD5-4): `cloud.env`'s content with the drill URL **and
   `PORT=3001`** (CD4-4). `pos-cloud-psql --service drill -c 'select 1'` proves `verify-full`; then counts of
   branches, menu items, staff match the live DB.
3. Start the copy in the foreground:
   `cd /opt/pos-cloud/current/apps/cloud && sudo -u poscloud node --env-file=/etc/pos-cloud/drill.env --import tsx src/main.ts`;
   from a second shell `curl 127.0.0.1:3001/v1/health` → `ok`; stop it with Ctrl-C;
   `pos-cloud-cli --env-file /etc/pos-cloud/drill.env restore-bump --tenant <id>` (the wrapper prints the drill host)
   and check `config_version` rose **on the copy**.
4. Restore the newest laptop dump into a **local PostgreSQL 16 on the laptop** with
   `pg_restore --no-owner --no-privileges` (CD2-18); same counts.
5. Test the owner's emergency sheet end to end (§10.2).
6. Delete the drill database, `drill.env` and the `drill` service entry. Write the step times into the runbook.

### 8.4 If the cloud is lost completely
- **Restaurant keeps working** (hub is the authority for orders, KDS, billing, printing, shifts).
- **Stops until the cloud is back**: owner app; config edits; staff and PIN changes; hub provisioning / replacement;
  owner-day pushes (queued on hubs).
- **Rebuild**: new instance from the setup script → env file → same static IP → then one of two branches:
  - **If the production DB still answers** (the likeliest case: only the box was lost) — keep it: skip PITR and
    checklist steps 1–5, run `pos-cloud-set-db <its endpoint>` (CD15-2), deploy the release in the deploy note's
    newest unmarked line with `--no-start`, `systemctl enable --now pos-cloud`, health check. No data is lost and no
    `restore-bump` is needed (same DB, same `config_version`).
  - **Otherwise** — DB from PITR, snapshot, or the newest laptop dump → **new database checklist** (§3.4a) → pick R
    exactly as in §7.3 step 3 (the restored DB's last migration against the deploy note) →
    `pos-cloud-deploy cloud-<R> --sha256 <hash> --no-start` → **`restore-bump` for every tenant** →
    `systemctl enable --now pos-cloud` → health check → hubs pick up config (same order as §7.3, CD4-3); if the old
    DB still exists, §7.3 step 6 applies to it.
- **Both branches** (CD16-1):
  - Setup never enables the service (§4.1), so a reboot during the rebuild cannot start the app early (CD6-2).
  - **Laptop pull after a rebuild** (CD14-2): the new box has new SSH host keys (and, after an AWS account loss, a
    new IP), so the unattended pull is refused until the laptop accepts the new key. On the laptop:
    `ssh-keygen -R <old IP>`, update the IP in the pull script if it changed, check the new host-key fingerprint
    (shown in the browser SSH session with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`), then run one pull by
    hand.
  - Target **under 2 hours**, drilled once.
- **AWS account lost**: the same rebuild in a new account (or another provider) from the laptop dump; at Namecheap
  (outside AWS, D-7) `pos.linecard.co` points to the new IP; hubs keep working with their branch API keys, which the
  dump holds as plain SHA-256 hashes (`hub-registration/service.ts:64`). A hub paired **after** the newest dump is
  paired again. Hours, not days.

---

## 9. Monitoring (question 8)

| Check | Tool | Catches | To whom |
|---|---|---|---|
| `GET https://pos.linecard.co/v1/health` every 5 min | external uptime checker, free tier (e.g. UptimeRobot — its free plan allows commercial use with 5-min checks; **phone push not confirmed**, check at sign-up) | Node down, DB down/unreachable (503 — needs C-6's timeout so it does not hang), Caddy down, TLS expired, DNS wrong, instance dead | e-mail (+ app push if offered) |
| Lightsail metric alarms | Lightsail, **one** e-mail per region (decision 4) | instance status check failed; CPU burst running low; DB free storage < 20 %; DB CPU high 30 min | e-mail |
| Cost | AWS Budgets | bill past the ceiling | e-mail |
| Nightly dump | dump script exits non-zero on a bad dump (`journalctl -u pos-cloud-dump`); the laptop pull warns when the last **new** file (hash changed) is more than 2 days old, or a pull is too small | dump job broken, empty files, or stuck on an old file | developer |

- Lightsail **SMS is disabled by AWS in every region**; phone alerts depend on the uptime checker.
- **Logs**: journald, capped `SystemMaxUse=1G`; `journalctl -u pos-cloud`. No log shipping.
- **Clock**: setup checks `timedatectl` → "System clock synchronized: yes" (JWT and refresh expiry, `restore-bump`
  and later D48 depend on the cloud clock) (CD-13).
- No instance disk/memory agent: disk does not grow (logs capped, 3 releases, 7 dumps); memory trouble shows as
  restarts, which the uptime check sees.

---

## 10. Security (question 9)

### 10.1 Controls

| Control | Setting | Prevents |
|---|---|---|
| Lightsail firewall (IPv4; IPv6 off) | TCP **443** and **80** from anywhere; TCP **22** from anywhere, key-only login (decision 6) | scans reaching Node; password guessing on SSH |
| Node on `127.0.0.1:3000` (C-2) | — | app reachable without TLS if the firewall is misconfigured |
| SSH | key-only, password and root login off, one key per person; the `ubuntu` user, its sudo and Lightsail's `TrustedUserCAKeys` line stay (browser SSH needs them, CD2-7); `posbackup` can only read the dump | password guessing, shared logins; a stolen laptop key reaching sudo |
| OS updates | `unattended-upgrades` via `apt-daily-upgrade.timer` moved to **22:45 UTC (03:45 PKT)** (default trigger cleared), automatic reboot set on, if needed at **22:55 UTC (03:55 PKT)** — the box runs in UTC; `needrestart` restarts services right after, inside the window (CD3-6, CD4-1) | known OS holes |
| Node + Caddy | patched by hand monthly in the window (§4.2); Node 24 before 2027-04-30 (§4.3) | unpatched runtime on an internet-facing box |
| Postgres | private mode (checked), TLS `verify-full` with the global bundle | DB reachable from the internet; MITM |
| App rate limits | built (§1.1) — **correct only after C-1** | password guessing |
| HTTPS headers | HSTS (Caddy); CSP on `/owner/` from the app (`client-dist.ts:11`) | downgrade; script injection |
| AWS account | paid plan, root MFA on 2 devices, root unused, IAM user with MFA, no access keys anywhere, Budgets alert | account takeover or closure |
| Registrar | linecard.co auto-renew + 2FA (decision 2) | domain expiry cutting off every hub |
| Dumps | encrypted to a public key; private key only in the password manager | a copied dump exposing PIN hashes and owner logins |
| CLIs that print secrets | per `owner-password-reset.md` (no session logging) | temporary passwords in logs |

### 10.2 Owner's one-page emergency sheet (CD-23, CD2-7)
Kept with the owner, printed or in his password manager:
1. **First try**: sign in to AWS as root → Lightsail → Singapore → the instance → **Reboot**. The service starts by
   itself on boot. Wait 3 minutes, open `https://pos.linecard.co/owner/`.
2. **If that does not help**: the instance → "Connect using SSH" (browser) → `systemctl is-enabled pos-cloud`. If it
   says **`disabled`**, the developer is in the middle of a restore or resize: **do nothing, call him** (CD9-4).
   If it says `enabled`: `sudo systemctl restart pos-cloud`.
3. Who to call; where the password-manager entries are; "do not delete or stop anything".
The setup runbook keeps what browser SSH needs (the `ubuntu` user with its sudo, `TrustedUserCAKeys` in
`sshd_config`). RB-4's after-first-deploy steps (CD8-5) and every 6-monthly drill test this sheet end to end.

---

## 11. Hubs (question 10)

What changes on each branch mini PC: **one config value and the router**.

1. `cloud_base_url` = `https://pos.linecard.co` in `/etc/pos-hub/config.json` (the name, never the IP).
2. Router: outbound TCP 443 allowed.
3. First pairing: `pos-cloud-cli issue-registration-code …` on the cloud box → installer enters the code at
   `http://<hub>:3000/setup` → hub calls `/v1/hubs/register` + `/v1/hubs/confirm` and stores `branch_id` +
   `branch_api_key` → check the branch shows in the owner app and config arrives within 60 s.
4. Clock: unchanged (NTP).
5. Order every release: **cloud first, then hubs**. `HUB_MIN_VERSION` stays `0.0.0` (unused, CD-15); a real
   minimum-version check would be its own spec item, not part of this design.
6. Code item H-1 (CD-16): the hub **warns** (setup page error at entry, a loud log line at boot) when
   `cloud_base_url` is not `https://`, except `localhost`, `127.0.0.0/8` and `::1`. It does **not** refuse to boot:
   a typo must not take a restaurant's hub down, and the cloud integration tests use `http://127.0.0.1:<port>`.

---

## 12. Staging (question 11)

**No permanent staging for the pilot** (decision 9).

| Option | $/month | Verdict |
|---|---|---|
| **QA kit + test tenant on production + throw-away DB copy for data-changing migrations** | ~0 | **Chosen** |
| Permanent staging stack | 22 | Fake data misses the real risk (migrations on real data) |
| Second service + DB on the same box | 15 | Same weakness, shares the prod box |

- **Before go-live**: production itself is the rehearsal (no real data yet): full deploy, rollback, restore drill
  (§8.3), QA-kit hub pairing, owner login, config publish, owner-day push.
- **Normal releases**: deploy in the window.
- **Migrations that rewrite or delete existing rows** (not every migration, CD-25): PITR copy with its `drill.env`
  (§8.3 steps 1–2) → `pos-cloud-deploy cloud-<sha12> --sha256 <hash> --unpack-only` → run the new release **from
  `releases/<sha12>/apps/cloud`** (not `current`) with the same foreground command as §8.3 step 3 → its boot runs the
  migration on the copy → health + a few reads → stop it → **§8.3 step 6** (delete the copy, `drill.env` and the
  `drill` service entry, CD6-4) → then the real deploy with a manual snapshot (CD5-5).
- The **QA kit hub** pairs with production under a separate test tenant (tenant isolation, D54).

---

## 13. Cost (USD/month, list prices checked 2026-12-16)

| Item | Cost |
|---|---|
| Instance 2 GB (Singapore, full transfer allowance) | 12 |
| Managed Postgres 16 Standard $15 | 15 |
| Static IP (attached) | 0 |
| DNS (A record on linecard.co) | 0 |
| TLS (Caddy + Let's Encrypt) | 0 |
| Snapshots (3 monthly DB) | ~0–6 *(unverified, CD2-10)* |
| Uptime checker (free tier) | 0 |
| Off-AWS dumps (laptop) | 0 |
| **Total** | **≈ $27–33** |

No free months assumed (CD-2). Not chosen: load balancer +$18, HA database +$15, staging +$22, bigger instance +$12.

---

## 14. Changes to existing specs, code and runbooks (list only — not edited here)

Foundation / README / CLAUDE.md (version bump, R26 / R34):
- **F-1** §1 stack: "Cloud hosting: AWS ap-south-1" → "Amazon **Lightsail**, ap-southeast-1 (Singapore)"; "Cloud
  database: smallest managed tier; free tier or credits" → "Lightsail managed PostgreSQL 16, Standard plan".
- **F-2** §5.3 diagram: "Fastify API (Docker — D55)" → "Fastify API (systemd + Node 22, behind Caddy)"; region label.
- **F-3** §8 "Kubernetes / ECS" row: "Single Docker container on one AWS instance" → "one systemd service on one
  Lightsail instance".
- **F-4** §8 D57 row: "multi-AZ RDS … ap-south-1" → Lightsail HA plan / load balancer deferred; Singapore; and the
  single-AZ argument depends on 06 (event copy, USB backups) plus this design's off-AWS dump.
- **F-5** §7 OQ10 / OQ11 → answered (Singapore, reason; budget number).
- **F-6** §6.4: host `https://pos.linecard.co/v1`; owner pages same origin at `/owner/`.
- **F-7** §9 "What comes next" (`00_Foundation_Spec_v1.19.md:1959`): drop OQ10 and OQ11 from the "resolve" list.
- **R-1** README: new **R40** "Cloud on Amazon Lightsail, ap-southeast-1, because Lightsail has no UAE region and
  R1 rules out India (owner, 2026-12-16)"; it **replaces R10** and keeps R1. R1's "Final region: see R10" pointer
  becomes "see R40". Note: a UAE market entry revisits hosting per market.
- **R-2** CLAUDE.md "Cloud database" and "Cloud hosting" rows follow F-1.
- **N-1** (follow-up, D-5): Node 24 for hub and cloud before 2027-04-30 — a foundation bump of its own.

Cloud code (spec-first; the deploy spec owns them):
- **C-1 (blocking)** `trustProxy: 'loopback'`. Test: two requests from loopback with different `X-Forwarded-For` are
  limited separately; a spoofed left-hand entry is ignored.
- **C-2** listen host from env (`HOST`, default `0.0.0.0`; `127.0.0.1` in production).
- **C-3** `/v1/health` reports the real release (from the `RELEASE` file or env), not `'0.0.0'`.
- **C-4** (optional) close Fastify and the pool on SIGTERM, like the hub.
- **C-5** `apps/cloud/deploy/cloud.env.example`, names only.
- **C-6 (blocking)** pool `'error'` listener (log, never crash), `max` 5, `connectionTimeoutMillis` 5 s,
  `statement_timeout` 10 s; `query_timeout` only on the health query; `client.release(error)` on failure at the 8
  sites listed in §3.3; the boot migration uses a separate pool factory with no statement/query timeout but the 5 s
  connect timeout. Tests:
  `pg_terminate_backend` on an idle connection → the server keeps answering; a blackholed DB → health answers 503
  within the timeout; a statement past 10 s fails and **its writes are not committed by the next request** (CD3-1).
- **C-7 (blocking for the build)** move `tsx` to `@pos/cloud` `dependencies`, as the hub has it.
- ~~C-8~~ cut (CD3-8): change-password and `reset-owner-password` already raise `credential_version` (§6.2).
- **C-9** `pos-cloud-cli` accepts `--env-file <path>` (passed to Node **instead of** `cloud.env`) and prints the DB
  host before running (§6.3).
- **C-10** deploy script writes one deploy-log line on every link change (deploy, retry, rollback, `--no-start`,
  with the SHA-256; a human aid, not used by the restore), reprints the first PITR time on a retry; `--no-start`
  leaves `previous` empty; keeps a `previous` link (unchanged on a retry of the current release), never deletes
  `current`/`previous`, runs `enable` before `restart`; `--rollback` moves to `previous` and clears it, refusing with
  none; `--no-start` and `--unpack-only` (no snapshot prompt, no link change) (§7.2, §7.3, §8.4, §12);
  `pos-cloud-set-db` reads the password at a prompt, writes `0640 root:poscloud`, tests as `poscloud` (§3.3).

Hub (00 Hub Platform & Access, bump):
- **H-1** `https://` warning at setup entry and boot, loopback exempt, never refuse to boot (§11.6).

Runbooks (written with the spec):
- **RB-1** update `owner-password-reset.md` commands to `pos-cloud-cli` / `pos-cloud-psql` (`owner-sync.md` has only
  hub-side SQL and needs no change).
- **RB-2** new `docs/runbooks/cloud-deploy.md` (build, deploy, rollback, migration rehearsal §12, plan resize §3.6;
  after **every** deploy (a re-deploy of an older release too) add a **new** line
  `<sha12> <sha256> <last migration name> <UTC date>` to the password-manager **deploy note**; after every
  `--rollback`, and before a restore caused by `current`'s own code bug, mark that release's **newest line**
  "rolled back" (the mark belongs to that line only) — GitHub deletes run summaries
  after 90 days on public repos, CD9-3; release assets themselves stay; the note lets §7.3 step 3 and §8.4 pick R
  without downloading tarballs, CD10-1, CD10-2)
  and the **monthly routine**: Node + Caddy patching, the monthly DB snapshot (keep 3), the monthly dump content
  check (`age -d … | pg_restore --list`), and a look at the AWS bill.
- **RB-3** new `docs/runbooks/cloud-restore.md` (PITR, snapshot, laptop dump, keeping the old DB 7 days and reading
  lost edits from its `config_audit` (CD14-1), re-trusting the laptop pull after a rebuild (CD14-2), picking R from `schema_migrations`,
  the one exit order for every path — `--no-start` switch when R is not `current`, **restore-bump**, `enable --now`
  (CD12-1, CD13-1) — drill §8.3, AWS account loss §8.4).
- **RB-4** new `docs/runbooks/cloud-setup.md` — account steps: paid plan check, root MFA on two devices, IAM admin
  user with MFA; Namecheap: the `pos.linecard.co` **A record** (Caddy cannot get a certificate without it),
  auto-renew, 2FA; console steps: instance, static IP, firewall rules, IPv6 off, DB, the alarm e-mail contact and
  alarms, AWS Budgets, the uptime checker; then (box setup
  script, DB windows/public-mode/fsync/`max_connections`
  checks, `pg_service.conf`, `pos-cloud-set-db`, the new database checklist §3.4a, `posbackup` user with `/bin/sh`,
  setgid backup dir, `apt-daily-upgrade` override (cleared default trigger) and the automatic-reboot settings,
  `systemctl enable --now` of the dump timer (the service is enabled by its first deploy), `timedatectl`, swap,
  browser-SSH keep-list, owner emergency sheet §10.2) and the laptop pull script + timer; its **last steps run after
  the first deploy**: one hand-started dump, one real pull decrypted, the Reboot test (CD8-5).

New files (defined by the spec): `apps/cloud/deploy/pos-cloud.service`, `Caddyfile`, `pos-cloud-deploy`,
`pos-cloud-cli`, `pos-cloud-psql`, `pos-cloud-set-db`, `pos-cloud-dump` + `.service` + `.timer`, setup script, laptop `pos-backup-pull` + user timer,
`.github/workflows/cloud-release.yml`.

06 Offline + Sync (note only): size cloud DB storage for `/v1/sync/events` (§3.5); the USB backup is a go-live gate
(decision 10).

---

## 15. Deliberately left out (and when to revisit)

| Left out | Why not now | Revisit when |
|---|---|---|
| Docker / container service | second deploy pattern for one app | several services or a team > 3 |
| Load balancer, second instance | costs more than the box, no availability gain with one instance | owner-app downtime becomes a real complaint, or P3 |
| HA (multi-AZ) database | ×2 DB price; PITR + off-AWS dump + hubs' own data cover the pilot | first paying tenant beyond the pilot |
| Zero-downtime deploys | needs a migration lock and backward-compatible migrations every release | many tenants deploying in business hours |
| Permanent staging | fake data misses the real risk | a second developer, or P3 |
| Automatic instance snapshots, S3 copies | the box holds no data (setup script rebuilds it, data is in the DB); S3 copies would need AWS keys (CD2-16) | never needed while the SSH-pulled dump works |
| Log shipping, metrics stack, APM | journald + uptime check + Lightsail alarms suffice for one box | more than one instance |
| Separate DB app role | the app needs DDL rights anyway | a read-only reporting user is needed |
| Secrets manager | one box, one root-only file | more than one box |
| Auto-deploy on merge | deploys must hit the window and go cloud-first | not at this scale |
| A working `HUB_MIN_VERSION` check | hubs report `0.0.0`; three hubs are upgraded by hand | hubs at many restaurants |
| IPv6 | per-IP limiter is weak per /64 | the limiter keys IPv6 on /64 |
| Signed release attestations | operator-typed SHA-256 from the CI summary is enough for one operator | a second operator or outside contributors |

---

## 16. The whole deploy in one picture

```
   Owner's phone / laptop                          GitHub (public repo arsiihere/pos)
   https://pos.linecard.co/owner/                  ├─ gate.yml (green on main)
   https://pos.linecard.co/v1/*                    └─ cloud-release.yml (manual): build → smoke test →
   (later wss://pos.linecard.co/...)                  release asset cloud-<sha12>.tar.gz, SHA-256 in run summary
          │                                                              │
          ▼                                                              │ box pulls over HTTPS
   ┌──────────────────────┐                                              │ (operator types the SHA-256;
   │ DNS: linecard.co     │  A  pos.linecard.co → static IP              │  CI has no keys)
   │ (auto-renew + 2FA)   │  no AAAA                                     │
   └──────────┬───────────┘                                              │
              ▼                                                          │
 ┌──────────────────── AWS Lightsail, ap-southeast-1 (Singapore), paid account ──────────┼─────────────┐
 │                                                                                       │             │
 │  Static IP ──► Instance (Ubuntu 24.04, 2 GB, $12, UTC, NTP synced, IPv6 off)          │             │
 │                firewall: 443 + 80 open · 22 key-only · all else closed                 │             │
 │   ┌────────────────────────────────────────────────────────────────────────────┐     │             │
 │   │ Caddy :443/:80  Let's Encrypt (auto-renew), HSTS, / → /owner/, WS passes    │◄────┘             │
 │   │   └─► 127.0.0.1:3000  pos-cloud.service (systemd, Node 22, RestartSec=5,    │                   │
 │   │         no start limit) — migrations at start → Fastify /v1/* /owner/       │                   │
 │   │ /etc/pos-cloud/cloud.env (root:poscloud 0640) · rds-global-bundle.pem       │                   │
 │   │ /opt/pos-cloud/releases/<sha12> ← current (keep 3)                          │                   │
 │   │ pos-cloud-cli (allow-list) · pos-cloud-psql                                 │                   │
 │   │ nightly 22:40 UTC: pg_dump → age(public key) → /var/backups (keep 7) ───────┼──┐                │
 │   │ journald ≤ 1 GB · unattended-upgrades reboot 22:55 UTC (03:55 PKT)          │  │                │
 │   └───────────────────────────────┬────────────────────────────────────────────┘  │                │
 │                                   │ TLS verify-full, private network only          │                │
 │                                   ▼                                                │                │
 │   Managed PostgreSQL 16 (Standard $15) — private, fsync on, windows in UTC         │                │
 │   PITR 7 days · backup 23:00 UTC · maint Mon 23:30 UTC · monthly snapshots (3)    │                │
 │                                                                                    │                │
 │   Lightsail alarms ──► one e-mail (status, CPU burst, DB free storage, DB CPU)     │                │
 └────────────────────────────────────────────────────────────────────────────────────┼────────────────┘
          ▲                         ▲                                                  │ daily ssh pull (posbackup)
          │ HTTPS 443               │ uptime check GET /v1/health every 5 min           ▼
          │ branch API key          │ → e-mail / phone                       Developer's Linux laptop (keeps 30,
          │ 60 s polls              │                                        as user posbackup; age private
   ┌──────┴──────────┬─────────────────┐                                     key only in password manager)
   │ Hub branch 1    │ Hub branch 2    │ Hub branch 3    (Lahore; mini PC, systemd, SQLite;
   │ cloud_base_url =│ …               │ …                works fully when the cloud is down)
   │ https://pos.linecard.co           │
   └──────┬──────────┴─────────────────┘
          │ LAN ws:// / http (unchanged)
     tablets · KDS · cashier kiosk · printers
```

---

## 17. Hostile review disposition

### 17.1 Run 1

| # | Sev | Finding (short) | Outcome in v0.2 |
|---|---|---|---|
| CD-1 | Major | Region skipped the owner's R10 reason; option (c) unpriced | **Resolved by the owner**: reason given (no India, data is Pakistani); Singapore measured and chosen (D-1); UAE as a later market noted (§0.1). Option (c) not priced: the owner chose Lightsail. |
| CD-2 | Major | Free-tier claim wrong; free plan closes after 6 months | **Fixed**: claim removed (§2); paid plan from day 1 (decision 1). |
| CD-3 | Major | Pool crash on dropped connection; unit may give up | **Fixed**: C-6, `RestartSec=5`, `StartLimitIntervalSec=0`, DB windows in UTC (§3.1, §4.1). |
| CD-4 | Major | Release tarball not buildable as described | **Fixed**: C-7 + exact build + smoke test (§7.1). |
| CD-5 | Major | `restore-bump` missing from restores | **Fixed**: §7.3, §8.3, §8.4, RB-3 (order corrected in v0.3, CD2-5). |
| CD-6 | Major | "Rotate a secret signs everyone out" false | **Fixed**: §6.2 (C-8 later cut, CD3-8). |
| CD-7 | Major | No off-AWS copy; wrong reason; hub USB backup | **Fixed**: nightly encrypted dump + daily laptop pull (§8.2, D-4); go-live gate (decision 10). |
| CD-8 | Major | Runbooks cannot run on the box | **Fixed**: psql client, wrappers, runbook updates (§4.2, §6.3, RB-1). |
| CD-9 | Major | Node 22 EOL two months after pilot | **Accepted as dated risk** + follow-up N-1 (§4.3, D-5); monthly Node/Caddy patching. |
| CD-10 | Major | Encryption conflict; resize unverified | **Fixed**: conflict stated, setup checks (§3.2); resize runbook, timed once (§3.6). |
| CD-11 | Minor | Port 80 should stay open | **Fixed** (§5, §10). |
| CD-12 | Minor | IPv6 /64 beats per-IP limiter | **Fixed**: IPv6 off, no AAAA (§5). |
| CD-13 | Minor | Times not in UTC; no box time sync | **Fixed**: UTC everywhere, `timedatectl` check; opening hours asked (decision 5). |
| CD-14 | Minor | One alarm e-mail per region | **Fixed** (decision 4). |
| CD-15 | Minor | `HUB_MIN_VERSION` unused | **Fixed**: set `0.0.0`, stated unused (§1.1, §11.5, §15). |
| CD-16 | Minor | H-1 breaks tests / can stop a hub | **Fixed**: warn, loopback exempt, never refuse (§11.6). |
| CD-17 | Minor | SHA-256 from the same release | **Fixed**: operator types the hash from the run summary; `RELEASE` commit checked (§7). |
| CD-18 | Minor | CLI wrapper env reading; `seed-demo` | **Fixed**: `node --env-file`, allow-list without `seed-demo`, alphanumeric DB password (§6.3, §3.3). |
| CD-19 | Minor | Points to a non-existent install guide | **Fixed**: NodeSource 22.x pinned + version check (§4.2). |
| CD-20 | Minor | `VITE_SUPPORT_PHONE` not set | **Fixed**: repo variable in the build; decision 8. |
| CD-21 | Minor | Which RDS CA bundle | **Fixed**: global bundle, proven at setup (§3.3). |
| CD-22 | Minor | Pool size, timeouts, swap | **Fixed**: C-6 values, `max_connections` recorded, swap file if none (§2, §3.3). |
| CD-23 | Minor | One person, one account, no recovery | **Fixed**: decisions 1, 2, 7; owner emergency sheet (§10.2). |
| CD-24 | Minor | Unsourced facts | **Fixed**: marked *(unverified)* / setup checks (public mode, push, storage estimate); final snapshot on delete. |
| CD-25 | Nit | Small extras | **Fixed**: gzip and `.gitignore` cut; snapshots and rehearsals only for data-rewriting migrations. |
| CD-26 | Nit | `/` answers 404 | **Fixed**: `redir / /owner/`. |
| CD-27 | Nit | Downtime numbers disagree | **Fixed**: one sentence (§7.2). |
| CD-28 | Nit | Line references slightly off | **Fixed** (§1.1: `service.ts:28-31`, `cloud-admin.ts:112`). |
| CD-29 | Nit | Rebuild list incomplete | **Fixed** (§8.1). |

### 17.2 Run 2

| # | Sev | Finding (short) | Outcome in v0.3 |
|---|---|---|---|
| CD2-1 | Major | Dump can fail silently (no pipefail, date-only check) | **Fixed**: bash `pipefail`, size checks, `latest.age` only on success, laptop checks date + size, monthly content check (§8.2). |
| CD2-2 | Major | Unattended pull uses the sudo SSH key | **Fixed**: `posbackup` user, forced-command key that can only read `latest.age` (§8.2, §10.1). |
| CD2-3 | Minor | Connect timeout does not stop a hung query | **Fixed** (in v0.4 by `statement_timeout`, CD3-1; §3.3, C-6). |
| CD2-4 | Minor | PITR password; `#` read differently | **Fixed**: new alphanumeric password after every restore; no quotes/comments in `cloud.env` (§3.3, §7.3). |
| CD2-5 | Minor | Restore order; CLI cannot target the copy; 5-min rounding | **Fixed**: stop → bump → start; C-9 `--env-file`; rounded time (§7.2, §7.3, §8.3). |
| CD2-6 | Minor | One hour for four jobs | **Fixed**: separate slots 03:00–05:00 PKT (decision 5). |
| CD2-7 | Minor | Emergency sheet breakable by SSH hardening | **Fixed**: Reboot button first; keep-list; tested in setup and drill (§10.2). |
| CD2-8 | Minor | psql/dump URL handling; password in process list | **Fixed**: `pg_service.conf` (§3.3, §6.3). |
| CD2-9 | Minor | DNS location unknown | **Fixed**: Namecheap, outside AWS (D-7); re-pair note (§8.4). |
| CD2-10 | Minor | Snapshot billing unverified | **Fixed**: marked unverified, keep 3 until the bill is read (§8.2, §13). |
| CD2-11 | Minor | Simpler sign-out lever exists | **Fixed**, then C-8 cut in v0.4 (CD3-8): existing password change / reset is the lever (§6.2). |
| CD2-12 | Nit | `StartLimitIntervalSec` placement | **Fixed**: `[Unit]`, reason stated (§4.1). |
| CD2-13 | Nit | Laptop OS assumed | **Fixed**: owner confirmed Linux (D-6); systemd user timer. |
| CD2-14 | Nit | Tarball contents and owner | **Fixed**: exact contents; `--no-same-owner` + `chown root` (§7.1, §7.2). |
| CD2-15 | Nit | D-labels reused | **Fixed**: runbooks are RB-1–RB-4. |
| CD2-16 | Nit | Wrong reason in §15 | **Fixed** (§15). |
| CD2-17 | Nit | Extra backup layers | **Fixed**: golden snapshot and owner copy cut; 3 monthly snapshots (§8.2). |
| CD2-18 | Nit | Drill dump target | **Fixed**: local PG 16 on the laptop, `--no-owner --no-privileges` (§8.3). |

### 17.3 Run 3

| # | Sev | Finding (short) | Outcome in v0.4 |
|---|---|---|---|
| CD3-1 | Major | Pool-wide `query_timeout` lets the next request commit a failed request's writes | **Fixed**: `statement_timeout`; `query_timeout` only on health; `release(error)`; test added (§3.3, C-6). |
| CD3-2 | Major | Laptop cannot see the dump stopped | **Fixed**: SHA-256 compare, warn on no new file for 2 days (§8.2, §9). |
| CD3-3 | Minor | `nologin` breaks the forced command; `scp` cannot work | **Fixed**: `/bin/sh`, `ssh` pull, one real pull at setup (§8.2, §16). |
| CD3-4 | Minor | `chgrp` not allowed; first run and retention undefined | **Fixed**: setgid dir + `UMask`; first run skips relative check; never delete `latest.age`'s target (§8.2). |
| CD3-5 | Minor | New DB loses setup; two credential files drift | **Fixed**: new database checklist + `pos-cloud-set-db` (§3.4a). |
| CD3-6 | Minor | Ubuntu upgrades at 11:00–12:00 PKT; reboot inside DB maintenance; window format | **Fixed**: timer override 22:45, reboot 22:55, window read-back + fallback (decision 5, §10.1). |
| CD3-7 | Minor | Nothing enables the service and timer at boot | **Fixed**: `[Install]` + enable (§4.1); since v0.8 (CD7-3) every deploy runs `enable` then `restart`, and setup does not enable the service. |
| CD3-8 | Minor | C-8 duplicates existing levers | **Fixed**: C-8 cut (§6.2, §14). |
| CD3-9 | Nit | Restore order; host print | **Fixed**: switch `current` before `restore-bump`; wrapper prints DB host (§6.3, §7.3). |
| CD3-10 | Nit | `psql --service`; sudo env | **Fixed**: wrapper option sets `PGSERVICE` after `sudo` (§6.3). |
| CD3-11 | Nit | Stale cost, SSH text, missing `HOST` | **Fixed**: $27–33; SSH key-only everywhere; `HOST=127.0.0.1` in the env table. |

### 17.4 Run 4

| # | Sev | Finding (short) | Outcome in v0.5 |
|---|---|---|---|
| CD4-1 | Minor | Timer drop-in keeps the 06:00 run; reboot not switched on | **Fixed**: empty `OnCalendar=` first; reboot settings explicit; check by `TimersCalendar` (v0.6, CD5-3) (decision 5, §10.1, RB-4). |
| CD4-2 | Minor | Password on the command line; "both at once" impossible | **Fixed**: silent prompt; temp files, test, then rename (§3.3). |
| CD4-3 | Minor | Full rebuild starts the app before `restore-bump` | **Fixed**: `--no-start`, bump, then start (§7.2, §8.4, C-10). |
| CD4-4 | Nit | Drill tests production; port clash; start command missing | **Fixed**: checklist 1–5 only, `drill` entry, `PORT=3001`, exact command (§3.4a, §8.3). |
| CD4-5 | Nit | RB-1, RB-4, CD2-3 row, F-list, §3 order | **Fixed**: RB-1 narrowed, RB-4 console steps, row updated, F-7 + R1 pointer, §3.4a after §3.4. |
| CD4-6 | Nit | "Every transaction helper" = 8 sites | **Fixed**: listed (§3.3, C-6). |
| CD4-7 | Nit | Temp file outside the setgid dir | **Fixed**: temp file inside it (§8.2). |
| CD4-8 | Nit | Migration pool lost its connect timeout | **Fixed**: 5 s kept (§3.3, C-6). |
| CD4-9 | Nit | `enable --now` before any release | **Fixed** (§4.1); since v0.8 (CD7-3) setup does not enable at all, the first deploy enables and starts it. |

### 17.5 Run 5

| # | Sev | Finding (short) | Outcome in v0.6 |
|---|---|---|---|
| CD5-1 | Minor | Restore's "switch `current`" restarts the app before `restore-bump` | **Fixed**: `--no-start` switch; since v1.0 the restore switches with `pos-cloud-deploy cloud-<R> … --no-start` after picking R (§7.3, C-10). |
| CD5-2 | Minor | `pos-cloud-set-db` temp files end up `0600 root:root`; test as root; leftovers | **Fixed**: `install -m 0640 -o root -g poscloud`, test as `poscloud`, `trap` cleanup (§3.3). |
| CD5-3 | Nit | `list-timers` hides extra triggers | **Fixed**: `systemctl show -p TimersCalendar`, exactly one entry (decision 5). |
| CD5-4 | Nit | `drill.env` ownership; hand edit vs "only set-db" | **Fixed**: `install -o root -g poscloud`; hand edit named as the one exception (§8.3). |
| CD5-5 | Nit | Rehearsal had no command; `--no-start` switches `current` early | **Fixed**: `--unpack-only`, run from `releases/<sha12>` (§7.2, §12). |
| CD5-6 | Nit | Retention file set; leftover `.tmp` | **Fixed**: only `pos-*.age`; `trap` removes `.tmp` (§8.2). |
| CD5-7 | Nit | RB-4 / RB-2 gaps | **Fixed**: Namecheap A record, auto-renew, 2FA, IAM user, paid plan; monthly routine in RB-2 (§14). |

### 17.6 Run 6

| # | Sev | Finding (short) | Outcome in v0.7 |
|---|---|---|---|
| CD6-1 | Minor | "Previous release" undefined; could pick a rejected rehearsal; cleanup could delete it | **Fixed**: `previous` link; cleanup spares both; rollback clears `previous` since v0.8 (CD7-1) (§7.2, C-10). |
| CD6-2 | Minor | Automatic or owner reboot starts the app mid-restore | **Fixed**: `disable --now` first, `enable --now` last; since v1.0 the switch comes after the PITR and checklist (service stays disabled throughout); setup never enables (§7.3, §8.4). |
| CD6-3 | Nit | `--unpack-only` asks for a needless snapshot | **Fixed**: step 1 + unpack/chown only (§7.2). |
| CD6-4 | Nit | Rehearsal leaves drill files | **Fixed**: §8.3 step 6 in §12. |
| CD6-5 | Nit | `set-db` test overclaims | **Fixed**: reworded + `test -r` on `cloud.env` (§3.3). |
| CD6-6 | Nit | Stale CD3-7 row | **Fixed** (§17.3). |

### 17.7 Run 7

| # | Sev | Finding (short) | Outcome in v0.8 |
|---|---|---|---|
| CD7-1 | Minor | `--rollback` swaps, so a second run or a later rollback returns to the failed release | **Fixed**: move to `previous`, clear it, refuse with none (§7.2, C-10). |
| CD7-2 | Minor | Re-deploying the current release overwrites `previous` | **Fixed**: links unchanged on a retry (§7.2 step 4). |
| CD7-3 | Nit | Deploy after an abandoned restore leaves the service disabled | **Fixed**: every deploy runs `enable` then `restart`; setup's enable and `--rebuild` removed (§4.1, §7.2, §8.4, RB-4). |

### 17.8 Run 8

| # | Sev | Finding (short) | Outcome in v0.9 |
|---|---|---|---|
| CD8-1 | Minor | Restore always rolls to `previous` | **Fixed**; since v1.0 (CD9-1) R is read from the restored DB's `schema_migrations`, not the log (§7.3). |
| CD8-2 | Nit | Retry prints a new PITR time | **Fixed**: first run's time reprinted, no snapshot prompt (§7.2 step 2). |
| CD8-3 | Minor | Resize leaves the service enabled | **Fixed**: `disable --now` / `enable --now` (§3.6). |
| CD8-4 | Minor | Abandoned restore skips `restore-bump` | **Fixed**: one rule for every path (§7.3). |
| CD8-5 | Nit | Last setup checks cannot pass before the first deploy | **Fixed**: moved after the first deploy, dump started by hand (§8.2, §10.2, RB-4). |
| CD8-6 | Nit | Two stale rows | **Fixed** (§17.3, §17.4). |

### 17.9 Run 9

| # | Sev | Finding (short) | Outcome in v1.0 |
|---|---|---|---|
| CD9-1 | Minor | Deploy log incomplete; restore can pick the wrong release | **Fixed**: R chosen from the restored DB's `schema_migrations` vs each `RELEASE` list; log widened but no longer relied on (§7.2, §7.3). |
| CD9-2 | Minor | Restore's `--no-start` makes the bad release `previous` | **Fixed**: `--no-start` leaves `previous` empty (§7.2, C-10). |
| CD9-3 | Minor | Journal rotates; run summaries deleted after 90 days | **Fixed**: restore needs no log; SHA-256 kept in a password-manager deploy note (RB-2). |
| CD9-4 | Nit | Owner restart during a restore | **Fixed**: `is-enabled` check first (§10.2). |

### 17.10 Run 10

| # | Sev | Finding (short) | Outcome in v1.1 |
|---|---|---|---|
| CD10-1 | Minor | "Newest matching release" can pick a failed or never-deployed code-only release | **Fixed**: `current` first, then newest deployed and not rolled-back match from the deploy note (§7.3, RB-2). |
| CD10-2 | Nit | Rebuilt box cannot compare lists; `RELEASE` format | **Fixed**: note holds the last migration name; `RELEASE` uses bare file names; §8.4 picks R the same way (§7.1, §7.3, §8.4). |
| CD10-3 | Nit | "Both leave `previous` empty" false when R = `current` | **Fixed**: wording (§7.3). |
| CD10-4 | Nit | No step when no release matches | **Fixed**: start nothing; re-restore to the printed PITR time or roll forward; bump before start (§7.3). |
| CD10-5 | Nit | Two stale rows | **Fixed** (§17.5, §17.6). |

### 17.11 Run 11

| # | Sev | Finding (short) | Outcome in v1.2 |
|---|---|---|---|
| CD11-1 | Nit | Mark per line vs per release; re-deployed release | **Fixed**: one line per deploy; mark on its own line; newest unmarked matching line (§7.3, RB-2). |
| CD11-2 | Nit | `current`'s own bug re-picked | **Fixed**: mark `current`'s line first when its code caused the damage (§7.3, RB-2). |
| CD11-3 | Nit (YAGNI) | `--rollback --no-start` unused | **Fixed**: removed (§7.2, C-10). |

### 17.12 Run 12

| # | Sev | Finding (short) | Outcome in v1.3 |
|---|---|---|---|
| CD12-1 | Nit | Roll-forward exit sets `previous` to the bad release | **Fixed**: every restore exit is `--no-start` → bump → `enable --now`; a plain deploy is never the exit (§7.3, RB-3). |

### 17.13 Run 13

| # | Sev | Finding (short) | Outcome in v1.4 |
|---|---|---|---|
| CD13-1 | Nit | "Every exit switches with `--no-start`" vs "R = `current` → no switch" | **Fixed**: "when R is not `current`" (§7.3, RB-3). |
| CD13-2 | Nit | §4.1 "deploy after an abandoned restore" vs §7.3 | **Fixed**: only before `pos-cloud-set-db`; after it, §7.3's exit (§4.1). |

### 17.14 Run 14

| # | Sev | Finding (short) | Outcome in v1.5 |
|---|---|---|---|
| CD14-1 | Nit | Old DB after a restore: billing, and the only copy of lost edits | **Fixed**: keep 7 days, read `config_audit`, delete with a final snapshot (§7.3 step 6, RB-3). |
| CD14-2 | Nit | Rebuilt box breaks the laptop pull (new host key / IP) | **Fixed**: `ssh-keygen -R`, IP update, fingerprint check, one pull by hand (§8.4, RB-3). |

### 17.15 Run 15

| # | Sev | Finding (short) | Outcome in v1.6 |
|---|---|---|---|
| CD15-1 | Nit | "One exception" vs two hand-written service entries | **Fixed**: `drill` and `old` named as the two temporary entries (§8.3). |
| CD15-2 | Nit | Rebuild always makes a new DB | **Fixed**: keep the production DB when it still answers; old-DB rule otherwise (§8.4). |

### 17.16 Run 16 (final)

| # | Sev | Finding (short) | Outcome in v1.7 |
|---|---|---|---|
| CD16-1 | Nit | Lines for both rebuild branches sat inside "Otherwise" | **Fixed**: "Both branches" block at the Rebuild level (§8.4). |
| (note) | — | Kept-DB rebuild names no health check; §16 lists 3 of 4 alarms | **Fixed**: health check added (§8.4); diagram lists all four alarms (§16). |

Review history: 16 hostile runs. Findings per run: 29, 18, 11, 9, 7, 6, 3, 6, 4, 5, 3, 1, 2, 2, 2, 1. No Blocker,
Major or Minor in runs 11–16. All findings fixed.

---

## Sources (checked 2026-12-16)

- Lightsail regions: <https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html>
- Lightsail pricing: <https://aws.amazon.com/lightsail/pricing>
- Billing FAQ (trials replaced by credits; static IP; LB): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html>
- AWS Free Tier plan change: <https://aws.amazon.com/about-aws/whats-new/2025/07/aws-free-tier-credits-month-free-plan>
- PostgreSQL versions: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-choosing-a-database.html>
- Database FAQ (backups, encryption, scaling): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html>
- Point-in-time restore: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-creating-a-database-from-point-in-time-backup.html>
- Maintenance and backup windows: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-changing-preferred-maintenance-and-backup-windows.html>
- Public mode: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-database-public-mode.html>
- PostgreSQL over SSL: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-connecting-to-postgres-database-using-ssl.html>
- Automatic snapshots (not for DBs): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-automatic-snapshots.html>
- Notification contacts (SMS disabled; one e-mail per region): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-adding-editing-notification-contacts.html>
- Firewall rules: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-editing-firewall-rules.html>
- Caddy automatic HTTPS (ports 80 + 443): <https://caddyserver.com/docs/automatic-https>
- node-postgres Pool (error event): <https://node-postgres.com/apis/pool>
- Node.js end of life: <https://endoflife.date/nodejs>
- Lightsail IPv6 off per instance: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-enable-disable-ipv6.html>
- Lightsail browser SSH requirements: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-securing-linux-unix-amazon-ec2-instances.html>
- systemd `[Unit]` start limits: <https://www.freedesktop.org/software/systemd/man/latest/systemd.unit.html>
- systemd timers (empty `OnCalendar=` resets the list): <https://www.freedesktop.org/software/systemd/man/latest/systemd.timer.html>
- Caddy path matchers (exact match): <https://caddyserver.com/docs/caddyfile/matchers>
- Latency: owner's own measurement from Lahore, 2026-12-16 (60 TCP connects per region, WiFi + mobile hotspot).
