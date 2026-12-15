# Cloud deploy design — POS cloud on Amazon Lightsail

Status: **DESIGN, for owner review.** No spec, no code, no AWS change. After the owner approves, `backend-spec-writer`
turns this into a spec; nothing is built before that.

- Deploys from: `main` at `c6473330` (05 + 07 + Pass part 2 + language switch; `gate` and `tablet` green on that commit).
- Lightsail facts checked on **2026-12-16** against AWS docs and the Lightsail pricing page (links at the end).
  Prices are AWS list prices in USD/month; AWS can change them.
- Rigor: T2, YAGNI. Every piece below names the failure it prevents at **our** scale: 3 branches, ~10 devices each,
  one owner, pilot at one restaurant in Lahore. Section 15 lists what is deliberately left out.

---

## 0. Decisions the owner must make (before the spec)

1. **Region. This one is blocking.** README **R1** says hosting in India is **not** acceptable, and **R10** picked
   AWS **me-central-1 (UAE)**. Lightsail does **not** run in me-central-1 or me-south-1 (Bahrain) — checked against the
   Lightsail region list on 2026-12-16. So "Lightsail" and "R10" cannot both hold. Choose one:
   - **(a) Lightsail in Frankfurt (eu-central-1). Recommended.** Not India, full data-transfer allowance, mature region.
     Singapore (ap-southeast-1) is the equal second choice. Before deciding, ping both from the restaurant's internet
     (see §1.3); pick the faster one.
   - (b) Lightsail in Mumbai (ap-south-1) — only if the owner withdraws R1. Cheapest latency from Lahore, half the
     transfer allowance (does not matter at our volume).
   - (c) Keep me-central-1 and drop Lightsail for plain EC2 + RDS — more moving parts and higher, per-item billing.
     Not recommended for the pilot.
2. **Domain name** for the cloud, e.g. `pos.<your-domain>` (one host serves both the API `/v1/*` and the owner app
   `/owner/`). Who registers it, and where its DNS lives (registrar DNS or a free Lightsail DNS zone, §5).
3. **AWS account**: whose account, who pays, root user with MFA, one IAM admin user with MFA for daily console work.
4. **Budget ceiling** (answers OQ11 with a number). Recommended setup ≈ **$28/month**; with an encrypted database
   ≈ **$43/month** (§13). An AWS Budgets alert is set at this number.
5. **Database plan**: the $15 plan is **not encrypted at rest**; the $30 plan is. Is encryption at rest a requirement
   for the pilot? (§3.2; recommendation: $15 for the pilot, $30 before a second restaurant pays.)
6. **Alert contacts**: one or two e-mail addresses for alarms, and the phone that gets push alerts from the uptime
   checker app. Lightsail's own SMS alerts are switched off by AWS right now (§9).
7. **Maintenance window** for OS security reboots and deploys. Proposal: **05:00 PKT** (restaurant closed; one hour
   after the hubs' own `maintenance_hour` default of 04:00, `apps/hub/src/config/schema.ts:21`, so the two never overlap).
8. **Who can log in**: who holds the SSH key and the Lightsail console login (proposal: the developer only; the
   owner keeps the AWS root login in a password manager, unused).
9. **Accept ~10 seconds of cloud downtime per deploy** (no zero-downtime machinery, §7). The restaurant does not
   notice: hubs keep working without the cloud.
10. **Accept "no permanent staging"** (§12): test on the QA kit plus a throw-away database copy for risky releases.

---

## 1. What I found in the code (so the spec can rely on it)

### 1.1 Cloud app (`apps/cloud`)

| Fact | Where |
|---|---|
| Boot order: load env → create pool → **run migrations** → build server → `listen({ host: '0.0.0.0', port: env.PORT })`. A failed migration exits with code 1 before the port opens. | `apps/cloud/src/main.ts:10-24` |
| Env vars (all required): `DATABASE_URL`, `JWT_SECRET` (≥ 32 bytes), `REFRESH_TOKEN_SECRET` (≥ 32 bytes), `PORT`, `HUB_MIN_VERSION`. Nothing else is read. | `apps/cloud/src/lib/env.ts:4-13` |
| The same env is read by every support CLI (`seed-tenant`, `issue-registration-code`, `reset-owner-password`, `link-owner-staff`, `set-branch-settings`, `restore-bump`, `seed-demo`). They need a shell on a host that can reach the DB. | `apps/cloud/package.json` scripts; e.g. `src/cli/issue-registration-code.ts:125`, `src/cli/reset-owner-password.ts:118`; `docs/runbooks/owner-password-reset.md` ("run on a cloud host with `DATABASE_URL` set") |
| DB pool is `new pg.Pool({ connectionString })` with no SSL options in code. TLS to Postgres therefore comes **only** from the connection string. The locked `pg-connection-string@2.14.1` reads `sslmode=verify-full` and `sslrootcert=<file>` from the URL (it loads the CA file itself), so **no code change** is needed for verified TLS. | `apps/cloud/src/db/client.ts:3-5`; `pnpm-lock.yaml:1569`; pg-connection-string 2.14.1 `index.js:77-149` |
| Migrations: files `0001`–`0031` in `src/db/migrations/`, each applied in its own transaction, checksum-checked, **roll-forward only**: a DB that has a migration the build does not know refuses to boot (`MigrationUnknownVersionError`). No advisory lock (fine with one process). | `apps/cloud/src/db/migrate.ts:18-26, 54-79, 95-98` |
| Health: `GET /v1/health` runs `SELECT 1`; 200 `{status:'ok', version, db:'ok'}` or `SERVICE_UNAVAILABLE`. `version` is the constant `'0.0.0'`, so today it cannot tell which release is live. | `apps/cloud/src/modules/health/routes.ts:5-15` |
| Owner app pages are served by the cloud itself at `/owner/` from `apps/client/dist/owner/` (path computed relative to the source file). Files are **read into memory at start**; a new build takes effect only after a restart. A missing build logs an error and answers 404; the server still starts. | `apps/cloud/src/server.ts:112-113`; `apps/cloud/src/lib/client-dist.ts:9, 35-50` |
| Owner app calls the API on the **same origin** with relative paths (`baseUrl` default `''`), sends `Authorization: Bearer`, keeps tokens in `sessionStorage`. So: **no cookies, no CORS** needed on the cloud. | `apps/client/src/api/cloud-admin.ts:108, 288-289` |
| Logs: Fastify JSON logger to stdout, with `authorization` header and secret body fields redacted (`pin`, `password`, `registration_code`, tokens, `branch_api_key`). | `apps/cloud/src/server.ts:29-42, 72-91` |
| Owner login has rate limits in the app: per-IP limiter and per-account lockout (15 min). The per-IP limiter keys on **`request.ip`**. | `apps/cloud/src/modules/owner-auth/routes.ts:34, 46, 114`; `service.ts:29, 55-60, 153, 212` |
| **No `trustProxy`** is set on Fastify. Behind any reverse proxy (Caddy or a load balancer) every request's `request.ip` becomes the proxy's address, so the per-IP login limiter would count **all owners as one IP**: one attacker's failed guesses lock every owner out. **Must be fixed before go-live** (§14, item C-1). | `apps/cloud/src/server.ts:72-91` (no `trustProxy` option) |
| **No WebSocket today.** `@fastify/websocket` is not a dependency and no WS route is registered; the owner view **polls** with `setInterval`. The design must let `wss://` through (foundation §1 names it) but nothing uses it yet. | `apps/cloud/package.json` (deps); `server.ts:98-113`; `apps/client/src/features/owner-view/useRead.ts:20`, `OwnerView.tsx:143`, `AllBranches.tsx:35` |
| **No e-mail is sent** by the cloud (no SMTP, no mail library). Password reset is a CLI + phone call-back runbook. So no mail secrets. | grep of `apps/cloud/src`; `docs/runbooks/owner-password-reset.md` |
| **No SIGTERM handler.** systemd's stop kills the process; in-flight Postgres transactions roll back; clients retry (POSTs carry `Idempotency-Key`, foundation §6.4). Acceptable; a graceful close is an optional small change (§14, C-4). The hub, by contrast, handles SIGTERM. | `apps/cloud/src/main.ts` (none); compare `apps/hub/src/main.ts:22-23` |
| Hub-facing cloud routes that exist today: `/v1/hubs/register`, `/v1/hubs/confirm`, `/v1/sync/config`, `/v1/sync/owner-days`, `/v1/sync/owner-days/reset`. **`/v1/sync/events` (event replication) is not built** — it belongs to 06 Offline + Sync, "Not started". | route grep in `apps/cloud/src/modules/*`; `docs/specs/README.md` row 06 |

### 1.2 Hub (`apps/hub`) — what it needs from the cloud

| Fact | Where |
|---|---|
| The hub's only cloud setting is `cloud_base_url` in `/etc/pos-hub/config.json`. Any string is accepted (no `https://` check). | `apps/hub/src/config/schema.ts:15, 59` |
| The client strips a trailing `/` and `/v1` and calls `${root}/v1/...`, 10 s timeout. | `apps/hub/src/setup/cloud-client.ts:35-60` |
| First provisioning: installer enters a one-time registration code at `hub:3000/setup`; hub calls `POST /v1/hubs/register` then `POST /v1/hubs/confirm` with the new branch API key; the result (`tenant_id`, `branch_id`, `branch_api_key`) is stored in the hub config file. | `cloud-client.ts:38-58`; `schema.ts:33-41`; foundation §5.6 "First-run provisioning", §5.7 "Hub → Cloud" (`00_Foundation_Spec_v1.19.md:1316`) |
| Hub polls config every 60 s and runs the owner-view worker every 60 s (20 s timeout); docs the cloud refuses are set aside and retried every 24 h and at hub start. | `packages/events/src/config.ts:20`; `apps/hub/src/owner-view/worker.ts:28, 31`; `apps/hub/src/owner-view/cloud-client.ts:23` |
| Hub clock comes from NTP (`After=time-sync.target`), not from the cloud. | `apps/hub/deploy/hub.service:3-4` |
| Hub runtime is **systemd + Node 22, run from source with `node --import tsx src/main.ts`**, non-root user, `Restart=always`. This is the pattern the cloud copies (§4). | `apps/hub/deploy/hub.service:1-16` |
| Hub backups today: only a **pre-migration** backup exists. The nightly USB backup (D53) is 06 scope, not built. | `apps/hub/src/db/pre-migrate-backup.ts`; foundation §5.10 |
| Deploy order rule: **cloud first, then hubs**. A hub pushing a newer owner-doc schema to an older cloud gets `DOC_SCHEMA_UNSUPPORTED` and sets the doc aside. | `docs/runbooks/owner-sync.md` "Deploy order" |

### 1.3 Specs — what they say about hosting today

| Fact | Where |
|---|---|
| Foundation §1 stack: cloud hosting "AWS ap-south-1 (Mumbai) … owner confirms in OQ10"; DB "PostgreSQL 16 — smallest managed tier". | `docs/specs/00_Foundation_Spec_v1.19.md:263-264` |
| Foundation §5.3 diagram says **"Fastify API (Docker — D55)"**; §8 says "Single **Docker** container on one AWS instance is sufficient for P1–P3". | same file `:1167-1170`, `:1912` |
| Foundation §8 D57 row: smallest single-AZ managed Postgres; "gap-free event copy plus local USB backups (D53) cover single-AZ risk". | same file `:1919` |
| Foundation §6.4: cloud base is `https://<api-host>/v1`; `/v1/sync/*` uses the branch API key; `/v1/owner/*`, `/v1/admin/*` the JWT. | same file `:1722-1727` |
| README **R1**: hosting in India not acceptable. **R10**: cloud on AWS **me-central-1**, smallest footprint, "OQ11 = keep it minimal". Nothing in the repo mentions Lightsail yet. | `docs/specs/README.md:123, 132`; grep "Lightsail" = none |
| CLAUDE.md: cloud Postgres keeps **fsync on** in production; test-only settings never reach production. | `CLAUDE.md` "Test environment" |
| The repo is **public** ("Public repo: standard runners are free"). Anything in git or in a GitHub release is world-readable. | `.github/workflows/gate.yml:2` |

---

## 2. Compute (question 1)

**Recommendation: one Lightsail Linux instance, Ubuntu 24.04 LTS, the $12 plan (2 GB RAM, 2 vCPU, 60 GB SSD,
3 TB transfer).**

Why this size, at our scale:
- The cloud is **off the hot path** (foundation D57): orders, KDS, billing run on the hub. The cloud sees 3 hubs × two
  60-second polls, the owner's phone polling the owner view, and occasional admin edits. That is a few requests per
  second at peak — tiny.
- Memory, not CPU, decides: Node + Fastify + the owner build held in memory (~200–300 MB), argon2id at 19 MiB per
  login (`owner-auth/service.ts:215`), Caddy (~30–50 MB), the OS. **A second Node process** runs whenever someone runs
  a support CLI (each starts its own `tsx`), and during a deploy the new release starts right after the old one
  stops. 1 GB works on a quiet day but leaves no room for "deploy + CLI + OS update" at once. 2 GB removes that
  failure for $5 more.
- 60 GB disk: code releases (keep the last 3), logs capped at 1 GB, OS. Nothing else lives on the box — the data is in
  the managed DB.

| Option | $/month | Verdict |
|---|---|---|
| **Instance, 2 GB ($12)** | 12 | **Recommended.** Shell for the runbook CLIs, same systemd pattern as the hub. |
| Instance, 1 GB ($7) | 7 | Works, but a CLI run during a deploy can push it into swap/OOM. Fallback if the budget is very tight. |
| Instance, 4 GB ($24) | 24 | Not needed until 06 event ingest or many tenants. Resize later from a snapshot. |
| Container service, Micro (0.25 vCPU, 1 GB) | 10 | Rejected: needs a Docker image + registry flow (a second deploy pattern), and has **no shell**, but our runbooks need a shell with `DATABASE_URL` for the CLIs — we would still need a box. |

**Region**: see owner decision 1. Lightsail **is** available in ap-south-1 (Mumbai), but R1 rules India out. The
recommendation is **eu-central-1 (Frankfurt)**; Singapore is equal second. Latency does not affect restaurant
operations (hubs work offline from the cloud); it only changes how snappy the owner app feels. Measure before
choosing: from the restaurant, `ping` a test instance in each candidate region (create, measure, delete: cents).

Free tier: Lightsail currently gives three months free on one of the $5 / $7 / $12 instance bundles (one bundle per
account) and on select database bundles — check the account's eligibility at sign-up.

---

## 3. Database (question 2)

**Recommendation: Lightsail managed PostgreSQL 16, Standard (single-AZ) plan, $15 (1 GB RAM, 40 GB SSD), private mode
(the default), same region as the instance.**

### 3.1 Facts (checked 2026-12-16)
- Lightsail offers PostgreSQL 12–16 → **16 is available**, matching foundation §1 and CI's `postgres:16`.
- Smallest plan: **$15/month standard**, $30 high-availability. Next: $30 standard (2 GB, encrypted).
- Automatic backups are on by default and free: **point-in-time restore to any 5-minute mark in the last 7 days**,
  always restored as a **new** database. Deleting the database deletes those backups.
- Manual snapshots: kept until deleted, $0.05 per GB-month. Lightsail has **no automatic snapshots for databases**.
- Lightsail manages minor-version upgrades and the OS. Major-version upgrades are an explicit API action.
- A Lightsail database in private mode is reachable **only from Lightsail resources in the same account and region**;
  public mode is off unless switched on.
- TLS: the server has an AWS-signed certificate whose name is the DB endpoint; clients verify it with the AWS RDS CA
  bundle (Lightsail uses the RDS bundles).

### 3.2 Encryption at rest — owner decision 5
The pricing page lists the **$15 plan without encryption at rest**; $30 and up are encrypted. What it protects
against: someone reading AWS's physical disks. That is very unlikely for us; the realistic threats (stolen password,
leaked key) are not stopped by it. **Recommendation:** $15 for the pilot; move to the $30 plan (via snapshot → new
plan, a few minutes of downtime) before a second, paying restaurant. If the owner wants it from day 1: +$15/month.

### 3.3 How the app connects
- `DATABASE_URL=postgres://<user>:<password>@<private endpoint>:5432/<db>?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-ca.pem`
- `rds-ca.pem` = the AWS RDS CA bundle for the chosen region, downloaded once at setup (it is public, not a secret).
- Prevents: a man-in-the-middle on the network path, and a silent fallback to plaintext. No code change (§1.1).
- One database user: the Lightsail master user. A separate app role buys nothing here — the app runs DDL migrations
  anyway, so it needs owner rights on its database (left out, §15).

### 3.4 fsync on
Lightsail sets Postgres durability; **we never change it**. The spec adds a one-line check at setup and after any
plan change: `SHOW fsync; SHOW synchronous_commit; SHOW full_page_writes;` must be `on`, `on`, `on` (CLAUDE.md:
"cloud Postgres keeps fsync on"). The three test-only settings live only in `pos-pg-test` and CI.

### 3.5 Storage growth — a warning for 06
40 GB is plenty for today's data (config + owner-day docs). **06's `/v1/sync/events`** will copy every hub event to
the cloud. With R6's ≈ 75,000 events/day/branch × 3 branches, at a guessed ~0.5–1 KB per row with indexes, that is
roughly **40–80 GB per year** — the $15 plan fills within the first year. Lightsail cannot grow DB storage in place;
the fix is snapshot → bigger plan (minutes of downtime). The 06 spec must size this with real row sizes; nothing to
do now. An alarm on free storage (§9) warns months ahead.

---

## 4. Runtime on the box (question 3)

**Recommendation: systemd + Node 22, exactly like the hub. No Docker.**

- The hub already runs as a systemd unit (`apps/hub/deploy/hub.service:1-16`). The cloud gets the same shape:
  `pos-cloud.service`, user `poscloud`, `WorkingDirectory=/opt/pos-cloud/current/apps/cloud`,
  `ExecStart=/usr/bin/node --import tsx src/main.ts`, `EnvironmentFile=/etc/pos-cloud/cloud.env`, `Restart=always`.
- Node 22 pinned to the version range in the root `package.json` `engines` (`>=22.22.2 <23`), installed the same way
  the hub installation guide does it (one method for both; the spec names it).
- Small hardening in the unit, nothing exotic: `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=full`,
  `ProtectHome=true`.

Why not Docker, against CLAUDE.md "no extra patterns, layers or dependencies": Docker adds a daemon, an image build,
an image registry (or building on the box), and a second way to run Node that the developer must debug. It solves
"different apps need different runtimes" — we have one app and one runtime. One app, one Node, one systemd unit
is the boring choice. **This changes foundation §5.3 and §8** which say "Docker" (§14, F-2, F-3).

**Caddy** (reverse proxy + automatic HTTPS, §5) also runs as a systemd service from its official apt repository.

---

## 5. Domain, HTTPS and wss:// (question 4)

**Recommendation: a Lightsail static IP on the instance, one DNS A record `pos.<domain>` → that IP, Caddy on the box
terminating TLS with an automatic Let's Encrypt certificate and proxying to Node on 127.0.0.1:3000.**

```
Caddyfile (sketch, for the spec):
pos.<domain> {
    encode gzip
    header Strict-Transport-Security "max-age=31536000"
    reverse_proxy 127.0.0.1:3000
}
```

- **Static IP** (free while attached): the IP survives instance stop/start and replacement, so DNS and the hubs never
  need changing. Prevents: hubs losing the cloud after a reboot changes the public IP.
- **DNS**: keep it at the domain registrar (one A record) unless its DNS is poor; a Lightsail DNS zone is free (6 per
  account) and equally fine. Hubs and the owner always use the **name**, never the IP (certificates are for names).
- **TLS by Caddy**: free, renews itself, and passes WebSocket upgrades through with no extra config, so `wss://`
  works the day 07 or a later module adds a socket. With only port 443 open (§10), Caddy gets the certificate with the
  TLS-ALPN challenge on 443. Prevents: expired certificates (auto-renew), plaintext owner passwords.
- One host serves both `/v1/*` and `/owner/` → same origin → no CORS, no cookies (§1.1).
- The hub's Node `fetch` trusts Let's Encrypt out of the box. No certificate work on the mini PCs.

| Option | $/month | Verdict |
|---|---|---|
| **Caddy on the box + Let's Encrypt** | 0 | **Recommended.** One small binary, auto-renewal, WS works. |
| Lightsail load balancer + its free ACM certificate | 18 | Rejected for now: costs more than the instance, and with **one** instance it adds no availability. It would give HTTP health checks and alarms, but the external uptime check (§9) covers that for free. Revisit when we run 2 instances. |
| nginx + certbot | 0 | Works, but two pieces and a renewal cron to watch instead of one. |

**Required with any proxy:** Fastify must trust the proxy's forwarded client IP (`trustProxy` set to loopback only),
or the login rate limit breaks for everyone (§1.1, §14 C-1). Node should also listen on `127.0.0.1` instead of
`0.0.0.0` (`main.ts:18`) so the port is closed even if the firewall is misconfigured (§14 C-2).

---

## 6. Secrets and config (question 5)

**Recommendation: one root-owned env file on the box, loaded by systemd; a copy of each value in the owner's password
manager. Nothing in git, nothing in GitHub.**

| What | Where | Readable by |
|---|---|---|
| `DATABASE_URL` (contains the DB password), `JWT_SECRET`, `REFRESH_TOKEN_SECRET` | `/etc/pos-cloud/cloud.env`, mode `0640`, owner `root:poscloud` | root and the `poscloud` service user |
| `PORT=3000`, `HUB_MIN_VERSION=<x.y.z>` | same file (not secret, kept together for one place) | same |
| RDS CA bundle | `/etc/pos-cloud/rds-ca.pem` (public file) | anyone on the box |
| DB master password, AWS root login, the SSH private key | owner's / developer's password manager | people only |

- `JWT_SECRET` and `REFRESH_TOKEN_SECRET` are generated **on the box** at setup (`openssl rand -base64 48`; the code
  demands ≥ 32 bytes, `env.ts:4-5`). Rotating either one signs out every owner (they log in again) — that is the
  emergency "revoke all sessions" lever.
- The repo is public: the env file, the DB endpoint and passwords must never be committed. The spec adds
  `cloud.env` to `.gitignore` patterns and a `cloud.env.example` with names only.
- The support CLIs read the same file through a tiny wrapper (`pos-cloud-cli <name> …`) so nobody pastes secrets
  into a shell history.
- **CI holds no AWS credentials and no SSH key** with the release flow in §7 (the box pulls). Prevents: a leaked
  GitHub secret giving access to production.

---

## 7. Release flow (question 6)

**Recommendation: CI builds the release; a person starts the deploy on the box with one command; ~10 s downtime;
rollback = switch back to the previous folder (only if no new migration), else restore the pre-deploy DB snapshot.**

### 7.1 Build (GitHub Actions, manual button)
- New workflow `cloud-release.yml`, `workflow_dispatch` on `main` only. It first checks that the **`gate` check is
  green for that exact commit** (refuses otherwise), then:
  1. `pnpm install --frozen-lockfile`, `pnpm --filter @pos/client build` (the owner pages);
  2. packs a tarball that keeps the repo layout the code expects — `apps/cloud`, the workspace `packages/*` it uses,
     `apps/client/dist/owner/` (path in `client-dist.ts:9`), and `node_modules` for linux-x64 **including `tsx`**
     (the unit runs from source like the hub); built on `ubuntu-24.04` so the native `@node-rs/argon2` binary matches
     the box;
  3. writes a `RELEASE` file with the commit SHA and the list of migration files;
  4. publishes it as GitHub release asset `cloud-<sha12>.tar.gz` (+ `.sha256`). The code is public anyway; the
     tarball holds no secrets.
- Why a manual button, not "deploy on every merge": deploys must happen **in the maintenance window**, and **cloud
  before hubs** (`owner-sync.md`). A person picks the moment.

### 7.2 Deploy (on the box, one command)
`sudo pos-cloud-deploy cloud-<sha12>`, run over SSH (the developer's key) or Lightsail browser SSH. The script:
1. downloads the asset from GitHub over HTTPS and checks the `.sha256`;
2. **if the release adds migrations** (compare its migration list with `schema_migrations`): stops and asks the
   operator to take a **manual DB snapshot** in the Lightsail console first (named `pre-<sha12>`), then continue with
   `--snapshot-taken`;
3. unpacks to `/opt/pos-cloud/releases/<sha12>/`, points the `current` symlink at it;
4. `systemctl restart pos-cloud` → the app runs pending migrations, then listens (`main.ts:15-18`);
5. polls `https://pos.<domain>/v1/health` for up to 60 s and checks the reported version (needs §14 C-3), prints
   OK or FAILED;
6. keeps the last 3 release folders, deletes older ones.

Downtime ≈ the restart + migrations: a few seconds. Who notices: hubs' next 60 s poll retries by itself; the owner app
shows its normal "offline, retrying" state for a moment. **Zero-downtime (two processes behind a proxy) is left out**
(§15): it would need a migration lock and backward-compatible migrations on every release, for a cloud that the
restaurant does not depend on minute to minute.

### 7.3 Rollback
- **No new migrations in the release** → `sudo pos-cloud-deploy --rollback` re-points `current` at the previous
  folder and restarts. ~10 s.
- **New migrations in the release** → the old code **cannot** start on the new schema (roll-forward only,
  `migrate.ts:18-26`). Two choices, in order:
  1. **Roll forward**: fix on `main`, build, deploy again (preferred; normal path).
  2. **Restore**: point-in-time restore to just before the deploy, or restore the `pre-<sha12>` snapshot, into a new
     database; change `DATABASE_URL` to the new endpoint; deploy the previous release. Data written after the deploy
     is lost from the cloud — but hubs re-push owner-day docs (`owner-sync.md` "Reset owner sync") and config edits
     made in that window must be redone by hand. The runbook says this plainly.

---

## 8. Backups and restore (question 7)

### 8.1 What in the cloud is irreplaceable?
- **Canonical only in the cloud**: tenant config (menu, variants, recipes, stock items, staff, roles, PIN hashes,
  branches, billing settings), owner accounts, `config_audit`. Foundation §6.4: cloud config is canonical. Hubs hold
  their pushed copy of config, which helps but is not a full backup.
- **Rebuildable from hubs**: owner-day docs (hubs re-push after "Reset owner sync"). Later (06) the event copy is
  rebuildable from hubs too — the hub is the source of its own events.
- **Nothing on the instance disk** matters except `/etc/pos-cloud/cloud.env` (copied in the password manager) and the
  Caddy certificate (re-issued automatically).

### 8.2 Recommendation
| Layer | What | Retention | Cost | Prevents |
|---|---|---|---|---|
| Automatic PITR | Lightsail default, 5-minute points | 7 days | free | DB failure; a bad deploy or mistaken edit noticed within a week |
| Pre-deploy snapshot | manual, before any release with migrations (§7.2) | 30 days, then delete | ~$0.05/GB-month; DB < 2 GB now → cents | a bad migration noticed after the deploy |
| Monthly snapshot | manual, 1st of the month (calendar reminder) | 12 months | cents | damage noticed after more than 7 days (e.g. a menu wiped weeks ago) |
| Instance | one manual snapshot after setup ("golden"), refreshed after big OS changes | keep 1 | ~$1–3 | slow rebuild of the box; otherwise the setup script in the repo rebuilds it |

Deliberately **no** `pg_dump` to S3 / another cloud and no automated snapshot script — both need AWS API keys on the
box or in CI (a new secret to protect) to defend against losing the whole AWS account, which the hubs' own data
already softens. Revisit when there is a paying tenant (§15).

### 8.3 Restore drill (before go-live, then every 6 months)
1. PITR-restore the DB to "10 minutes ago" as a new database.
2. On the box, run a one-off `pos-cloud-cli` read against the new endpoint: counts of branches, menu items, staff
   must match the live DB.
3. Start a second copy of the cloud on port 3001 against it, `curl 127.0.0.1:3001/v1/health` → `ok`.
4. Delete the restored database. Write the times (how long each step took) into the runbook.
Cost: the restored DB is billed by the hour → cents.

### 8.4 If the cloud is lost completely
- **Restaurant keeps working**: orders, KDS, Pass, billing, printing, shifts all run on the hub (D57, foundation §5.3).
- **Stops working until the cloud is back**: owner app; config edits; adding staff / PIN resets (D40: PINs come from
  the cloud); provisioning or replacing a hub (needs a registration code, foundation §5.6, §5.10); owner-day pushes
  (queued on the hub, set aside, retried).
- Hubs keep their full SQLite DB. Note: the nightly USB backup (D53) is **06 scope and not built** — today only a
  pre-migration backup exists on the hub (`pre-migrate-backup.ts`).
- Rebuild: new instance from the golden snapshot or setup script → env file from the password manager → attach the
  same static IP → PITR/snapshot restore of the DB → deploy the current release. Target: **under 2 hours**, drilled
  once.

---

## 9. Monitoring (question 8)

Keep it to three things, each catching a real failure:

| Check | Tool | Catches | To whom |
|---|---|---|---|
| `GET https://pos.<domain>/v1/health` every 5 min | an external free uptime checker (e.g. UptimeRobot or Better Stack free tier; owner picks, confirm terms at sign-up) | Node down, DB down (`SELECT 1` fails → 503), Caddy down, TLS expired, DNS wrong, instance dead | e-mail + **push to the phone** via the checker's app |
| Lightsail metric alarms | Lightsail (free), e-mail contact per region | instance status-check failed; CPU burst capacity running out; **DB free storage < 20 %**; DB CPU high for 30 min | e-mail |
| Cost | AWS Budgets on the account | the bill passing the owner's ceiling (decision 4) | e-mail |

- **SMS**: Lightsail's SMS notifications are currently disabled by AWS in every region — so phone alerts come from the
  uptime checker's push, not from Lightsail.
- **Logs**: journald only. Fastify already writes JSON with secrets redacted (`server.ts:29-42`). Cap journald at
  1 GB (`SystemMaxUse=1G`) so logs can never fill the disk. Read with `journalctl -u pos-cloud`. No log shipping.
- **Disk/memory alarms on the instance**: Lightsail does not measure instance disk or memory, and we do not add an
  agent. Disk is safe because nothing grows on it (journald capped, 3 releases kept); memory pressure shows up as the
  service restarting, which the uptime check sees.

---

## 10. Security (question 9)

| Control | Setting | Prevents |
|---|---|---|
| Lightsail firewall (IPv4 **and** IPv6 — they are separate rule sets) | allow **TCP 443** from anywhere; **TCP 22** restricted to the developer's IP (if static) + "Allow Lightsail browser SSH"; delete the default port-80 rule | internet scans reaching SSH or Node directly |
| Port 80 | closed (Caddy uses TLS-ALPN on 443). If a renewal ever fails because of it, reopen 80 for Caddy's redirect + HTTP challenge. | one less open port; owner uses a bookmarked https link |
| Node binds `127.0.0.1:3000` | §14 C-2 | the app being reachable without TLS if the firewall is ever opened wrongly |
| SSH | key-only (Lightsail default), password login off, root login off; one key per person | password guessing; shared credentials |
| OS updates | Ubuntu `unattended-upgrades` for security updates, automatic reboot if needed at **05:00 PKT** (decision 7) | known OS vulnerabilities staying open |
| Postgres | private mode (not public), TLS `verify-full` | DB reachable from the internet; MITM |
| App rate limits | already built: per-IP login limiter + per-account lockout (`owner-auth/service.ts:29, 55, 153`); hubs authenticate with branch API keys | password guessing on owner login — **only correct once `trustProxy` is set (§14 C-1)** |
| HTTPS headers | HSTS from Caddy; CSP already sent by the app on `/owner/` (`client-dist.ts:11`) | downgrade to http; script injection on the owner pages |
| AWS account | root MFA, root unused; daily work via an IAM user with MFA; no AWS access keys anywhere | account takeover |
| Support CLIs that print secrets | run per `owner-password-reset.md` (no session logging) | temporary passwords in logs |

---

## 11. Hubs (question 10)

What changes on each branch mini PC: **one config value and the router**. Nothing to install.

1. Installer sets `cloud_base_url` in `/etc/pos-hub/config.json` to `https://pos.<domain>` (the name, never the IP;
   `schema.ts:15`).
2. Router: allow outbound TCP 443 from the hub. (Usually already open.)
3. First pairing with the cloud:
   1. Developer on the cloud box: `pos-cloud-cli issue-registration-code …` → a one-time code (new-branch or
      replace-hub).
   2. Installer on the LAN opens `http://<hub>:3000/setup`, enters the code; the hub calls `/v1/hubs/register` and
      `/v1/hubs/confirm` and stores `branch_id` + `branch_api_key` in its config file (`cloud-client.ts:38-58`).
   3. Check: hub admin shows the branch name; the owner app shows the branch; config arrives within 60 s.
4. Clock: unchanged — NTP on the mini PC (`hub.service:3-4`).
5. Release order every time: **cloud first, then hubs** (`owner-sync.md`). `HUB_MIN_VERSION` in `cloud.env` is
   raised only after every hub runs the new version.
6. Recommended spec change (§14 H-1): the hub refuses a `cloud_base_url` that is not `https://` (except `localhost`
   for development). Prevents: the branch API key travelling in plaintext because of a typo at installation.

---

## 12. Staging (question 11)

**Recommendation: no permanent staging cloud for the pilot.**

| Option | $/month | Risk it removes | Verdict |
|---|---|---|---|
| **No staging: QA kit + a test tenant on production + a throw-away DB copy for migration releases** | ~0 (cents per rehearsal) | the main real risk — a migration failing on **real** data | **Recommended** |
| Permanent staging stack (instance $7 + DB $15) | 22 | "works on staging" before prod | Not worth it now: staging data would be fake, so it misses the real-data risk anyway |
| Second service + second DB on the same box | 15 | same as above | Same weakness, plus shares the prod box |

How it works:
- **Before go-live**: production itself is the rehearsal (no real data yet). Run the full deploy, restore drill
  (§8.3), hub pairing with the QA kit, owner login, a config publish, owner-day push.
- **Normal releases without migrations**: deploy in the window; rollback is 10 s.
- **Releases with migrations**: PITR-restore production to a temporary DB, run the new release's migrations against it
  with a one-off command on the box, boot it on port 3001, `health` + a few reads, delete the copy. Then the real
  deploy with its pre-deploy snapshot.
- The **QA kit hub** can pair with production under a separate **test tenant** (tenant isolation is enforced, D54) to
  test hub ↔ cloud flows end to end.

---

## 13. Cost summary (USD/month, list prices checked 2026-12-16)

| Item | Recommended | With encrypted DB |
|---|---|---|
| Instance 2 GB | 12 | 12 |
| Managed Postgres 16, standard | 15 (1 GB, not encrypted at rest) | 30 (2 GB, encrypted) |
| Static IP (attached) | 0 | 0 |
| DNS (registrar or Lightsail zone) | 0 | 0 |
| TLS (Caddy + Let's Encrypt) | 0 | 0 |
| Snapshots (DB monthly + pre-deploy, golden instance) | ~1–3 | ~1–3 |
| Uptime checker (free tier) | 0 | 0 |
| Domain name | registrar price, yearly (not AWS) | same |
| **Total** | **≈ $28–30** | **≈ $43–45** |

Not in the recommendation: load balancer +$18, HA database ×2 the DB price, permanent staging +$22, bigger instance
+$12. Free-tier months (if the account qualifies) lower the first 3 months.

---

## 14. Changes to existing specs and code (list only — not edited here)

Foundation / README / CLAUDE.md (by version bump, R26 / R34):
- **F-1** Foundation §1 stack "Cloud hosting: AWS ap-south-1" → "AWS **Lightsail**, region `<owner decision 1>`";
  "Cloud database: smallest managed tier; free tier or credits" → "Lightsail managed PostgreSQL 16, standard plan".
- **F-2** Foundation §5.3 diagram "Fastify API (Docker — D55)" → "Fastify API (systemd + Node 22, behind Caddy)"; the
  region label `AWS ap-south-1 (D57)` → the chosen region.
- **F-3** Foundation §8 "Kubernetes / ECS" row: "Single Docker container on one AWS instance" → "one systemd service on
  one Lightsail instance".
- **F-4** Foundation §8 D57 row "multi-AZ RDS … ap-south-1" → Lightsail HA plan / load balancer deferred; region per R40.
- **F-5** Foundation §7 OQ10 and OQ11 → answered (region; budget ceiling number).
- **F-6** Foundation §6.4 base: name the host form `https://pos.<domain>/v1`, and record that the owner pages are
  served from the same origin at `/owner/` (no CORS).
- **R-1** README: new decision row **R40** "Cloud on Amazon Lightsail, region X" that **replaces R10** (me-central-1
  has no Lightsail) and keeps R1.
- **R-2** CLAUDE.md stack rows "Cloud database" and "Cloud hosting" follow F-1.

Cloud code (spec-first; the deploy spec owns them):
- **C-1 (blocking)** Fastify `trustProxy` limited to loopback, so `request.ip` is the real client behind Caddy
  (owner-login per-IP limiter, `owner-auth/routes.ts:46, 114`). Test: two clients with different `X-Forwarded-For`
  from loopback are limited separately; a forwarded header from a non-loopback peer is ignored.
- **C-2** Listen host from env (`HOST`, default `0.0.0.0` for dev/tests, `127.0.0.1` in production) instead of the
  hard-coded `'0.0.0.0'` (`main.ts:18`).
- **C-3** `/v1/health` reports the real release (e.g. from a `RELEASE` file or env) instead of `CLOUD_VERSION = '0.0.0'`
  (`health/routes.ts:5`), so the deploy script can confirm the new release is live.
- **C-4** (optional, small) close Fastify and the pool on SIGTERM, like the hub (`hub main.ts:22-23`).
- **C-5** `cloud.env.example` with names only; `.gitignore` covers `cloud.env`.

Hub spec (00 Hub Platform & Access, bump):
- **H-1** `cloud_base_url` must be `https://` outside `localhost` (`config/schema.ts:15`).

New files the spec will define (not written now): `apps/cloud/deploy/pos-cloud.service`, `apps/cloud/deploy/Caddyfile`,
`apps/cloud/deploy/pos-cloud-deploy` (+ `--rollback`), `apps/cloud/deploy/pos-cloud-cli`, a box setup script,
`.github/workflows/cloud-release.yml`, `docs/runbooks/cloud-deploy.md`, `docs/runbooks/cloud-restore.md`.

06 Offline + Sync (note for its spec, no change now): size cloud DB storage for `/v1/sync/events` (§3.5).

---

## 15. Deliberately left out (and when to revisit)

| Left out | Why not now | Revisit when |
|---|---|---|
| Docker / container service | second deploy pattern for one app (§4) | several services or a team > 3 |
| Load balancer, second instance | one instance; LB costs more than the box and adds no availability alone | owner app downtime becomes a real complaint, or P3 tenants |
| HA (multi-AZ) database | ×2 DB price; PITR + hubs' own data cover a single-AZ failure for the pilot (D57) | first paying tenant beyond the pilot |
| Zero-downtime deploys | needs a migration lock + backward-compatible migrations every release; restaurant does not depend on the cloud minute to minute | many tenants deploying during business hours |
| Permanent staging | fake data misses the real risk (§12) | a second developer, or P3 |
| Off-AWS backups (`pg_dump` to another provider), automated snapshot scripts | need cloud API keys on the box/CI (new secret) | first paying tenant |
| Log shipping, metrics stack, APM | journald + uptime check + Lightsail alarms are enough for one box | more than one instance |
| Separate DB app role | app needs DDL rights for migrations anyway | if a read-only reporting user is ever needed |
| Secrets manager (SSM / Secrets Manager) | one box, one env file, root-only; a manager adds IAM + agent | more than one box |
| Auto-deploy on merge | deploys must hit the maintenance window and go cloud-first | never needed at this scale |

---

## 16. The whole deploy in one picture

```
   Owner's phone / laptop                         GitHub (public repo arsiihere/pos)
   (browser, owner app)                           ├─ gate.yml  (green on main)
          │  https://pos.<domain>/owner/          └─ cloud-release.yml (manual) ──► release asset
          │  https://pos.<domain>/v1/*                                              cloud-<sha12>.tar.gz
          │  (later: wss://pos.<domain>/...)                                              │
          ▼                                                                               │ HTTPS pull
   ┌──────────────┐      A record                                                         │ (box downloads;
   │ DNS          │  pos.<domain> → static IP                                             │  CI has no keys)
   │ (registrar   │                                                                       │
   │  or Lightsail│                                                                       │
   │  zone)       │                                                                       │
   └──────┬───────┘                                                                       │
          ▼                                                                               │
 ┌──────────────────────── AWS Lightsail, region <decision 1, rec. eu-central-1> ─────────┼──────────┐
 │                                                                                        │          │
 │  Static IP ──► Instance (Ubuntu 24.04, 2 GB, $12)                                      │          │
 │               firewall: 443 open · 22 dev IP + browser SSH · all else closed           │          │
 │               ┌─────────────────────────────────────────────────────────────┐         │          │
 │               │ Caddy :443  TLS (Let's Encrypt, auto-renew), HSTS, WS pass   │◄────────┘          │
 │               │   └─► 127.0.0.1:3000  pos-cloud.service (systemd, Node 22)   │                    │
 │               │         migrations at start → Fastify  /v1/*  /owner/        │                    │
 │               │ /etc/pos-cloud/cloud.env (root:poscloud 0640)                │                    │
 │               │ /opt/pos-cloud/releases/<sha12>  ← current symlink (keep 3)  │                    │
 │               │ journald (capped 1 GB) · unattended-upgrades 05:00 PKT       │                    │
 │               └───────────────────────────┬─────────────────────────────────┘                    │
 │                                           │ TLS verify-full, private network only                │
 │                                           ▼                                                      │
 │               Managed PostgreSQL 16 (standard, $15) — private mode, fsync on                     │
 │               PITR 7 days (auto) · manual snapshots: pre-deploy + monthly                        │
 │                                                                                                  │
 │  Lightsail alarms ──► e-mail (status check, CPU burst, DB free storage)                          │
 └──────────────────────────────────────────────────────────────────────────────────────────────────┘
          ▲                                ▲
          │ HTTPS 443 (branch API key)     │ external uptime check: GET /v1/health every 5 min
          │ 60 s config poll,              │ → e-mail + phone push (owner / developer)
          │ owner-day push                 │
   ┌──────┴───────────┬──────────────────┐
   │ Hub branch 1     │ Hub branch 2     │ Hub branch 3      (Lahore; mini PC, systemd, SQLite;
   │ cloud_base_url = │ …                │ …                  works fully when the cloud is down)
   │ https://pos.<d>  │                  │
   └──────┬───────────┴──────────────────┘
          │ LAN ws:// / http (unchanged)
     tablets · KDS · cashier kiosk · printers
```

---

## Sources (Lightsail facts, checked 2026-12-16)

- Regions: <https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-regions-and-availability-zones-in-amazon-lightsail.html>
- Pricing (instances, databases, load balancer, container service, snapshots, regional transfer allowances):
  <https://aws.amazon.com/lightsail/pricing>
- PostgreSQL versions: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-choosing-a-database.html>
- Point-in-time restore: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-creating-a-database-from-point-in-time-backup.html>
- Database FAQ (backups, snapshots, HA): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-faq-databases.html>
- Database public/private mode: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-database-public-mode.html>
- PostgreSQL over SSL: <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-connecting-to-postgres-database-using-ssl.html>
- Automatic snapshots (not for databases): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-configuring-automatic-snapshots.html>
- Notification contacts (SMS disabled): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-adding-editing-notification-contacts.html>
- Firewall rules (source IP, browser SSH): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-editing-firewall-rules.html>
- Load balancer TLS: <https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-tls-ssl-certificates-in-lightsail-https.html>
- Billing FAQ (static IP free when attached, LB $18): <https://docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-frequently-asked-questions-faq-billing-and-account-management.html>
- DNS zones (6 per account): <https://docs.aws.amazon.com/lightsail/latest/userguide/understanding-dns-in-amazon-lightsail.html>
