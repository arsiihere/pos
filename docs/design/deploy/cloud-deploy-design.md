# Cloud deploy design — POS cloud on Amazon Lightsail (v0.2)

Status: **DESIGN v0.2, for owner review.** No spec, no code, no AWS change. After the owner approves,
`backend-spec-writer` turns this into a spec; nothing is built before that.

- Deploys from: `main` at `c6473330` (05 + 07 + Pass part 2 + language switch; `gate` and `tablet` green on that commit).
- Lightsail facts checked on **2026-12-16** against AWS docs and the Lightsail pricing page (links at the end). Prices
  are AWS list prices in USD/month. A fact marked *(unverified)* has no source yet; the spec or setup checks it.
- Rigor: T2, YAGNI. Every piece names the failure it prevents at **our** scale: 3 branches, ~10 devices each, one
  owner, pilot at one restaurant in Lahore. §15 lists what is deliberately left out.
- **v0.2** folds in hostile review run 1 (`docs/reviews/cloud-deploy-design_hostile_run1.md`, APPROVE WITH FIXES,
  0 Blocker / 10 Major / 14 Minor / 5 Nit) and the owner's answers of 2026-12-16. §17 shows what happened to every
  finding.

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

UAE note (CD-1): `docs/stories/stories.md:300-306` makes the UAE the first export market. That is a later market,
with its own rules (e-invoicing, maybe residency). A UAE restaurant may need its own region then; this design is
for the Pakistani pilot only and is easy to move (§8.4).

### 0.2 Still open — the owner decides before the spec

1. **AWS account**: whose account, who pays. It must be on the **paid plan from day 1** — a "free plan" account ends
   after 6 months or when its credits run out, and the production cloud would go with it (CD-2). Root user with MFA
   on **two** devices (owner's phone + developer's phone), never used day to day; one IAM admin user with MFA for
   the developer. The card on the account must not expire unnoticed.
2. **linecard.co**: is it on **auto-renew**, with 2FA on the registrar account? If it expires, every hub loses the
   cloud. Who owns that registrar login?
3. **Budget ceiling** (OQ11 as a number). This design costs ≈ **$28–30/month** (§13). An AWS Budgets e-mail fires
   at the ceiling.
4. **Alarm e-mail**: Lightsail allows **one** e-mail address per region (CD-14). One address, or a forwarding
   group if both the owner and the developer should get alarms. Plus the phone that gets uptime-checker alerts (§9).
5. **Maintenance window**: proposal **00:00–01:00 UTC (05:00–06:00 PKT)** for OS reboots, DB maintenance, DB
   backup and deploys. **Confirm the restaurant's real closing and opening times** — "closed at 05:00" is an
   assumption.
6. **SSH from the developer's laptop**: is the home/office internet IP static? If yes, SSH is allowed only from it
   (plus Lightsail browser SSH). If not, port 22 is open to all with key-only login (password and root login off) —
   an accepted, common risk; the daily dump pull (D-4) needs SSH from the laptop.
7. **Who can log in** (CD-23): developer has the SSH key and IAM user; owner has the root login + a one-page
   emergency sheet (§10.2) so he can restart the cloud if the developer is unreachable.
8. **Support phone** shown in the owner app (`VITE_SUPPORT_PHONE`, CD-20): which number, or none.
9. **Accept**: ~10 s cloud downtime per deploy (plus migration time), and no permanent staging (§12).
10. **Go-live gate** (CD-7): the pilot does not go live until 06's nightly **hub** USB backup exists (milestone A).
    Today a dead hub disk loses that branch's unsynced sales; the cloud cannot help, because event sync (06) is not
    built either. Owner confirms this gate.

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
- DB maintenance and backups can make the DB briefly unavailable; their windows are set in **UTC**. Setup sets both
  inside the maintenance window (decision 5) using AWS CloudShell in the console — no access keys created.

### 3.2 Encryption at rest (CD-10)
The AWS pages **disagree**: the pricing page lists the $15 plan with "no data encryption"; the Lightsail DB FAQ says
all data is encrypted at rest. The owner chose $15 (D-2). Setup reads the DB detail page; if it shows "not
encrypted", that is recorded and accepted for the pilot. What encryption at rest protects against (someone reading
AWS's physical disks) is not our realistic threat; the realistic ones are stolen logins and leaked keys (§10).

### 3.3 How the app connects
- `DATABASE_URL=postgres://<user>:<password>@<private endpoint>:5432/<db>?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem`
- **RDS global CA bundle** (holds every current AWS root; survives a CA rotation better than a regional file, CD-21).
  Setup proves it: `psql "<url>" -c 'select 1'` with `sslmode=verify-full`.
- DB password: letters and digits only (no `$`, `` ` ``, `%`, `@`), so it is safe in the URL and in the env file.
- One DB user (the Lightsail master user); a separate app role buys nothing, the app runs DDL migrations.
- Pool (code item C-6): explicit `max` (5), connection timeout (5 s), `'error'` listener. Setup records
  `SHOW max_connections;`.

### 3.4 fsync on
Setup and every plan change run `SHOW fsync; SHOW synchronous_commit; SHOW full_page_writes;` → `on`, `on`, `on`
(CLAUDE.md). We never change them.

### 3.5 Storage growth — note for 06 *(estimate)*
40 GB is plenty today. **If** 06 copies every R6 event to the cloud (≈ 75,000/day/branch × 3, including ≈ 30,000
`audit` receipts a day — 06 has not decided this), that is ≈ 82 M rows/year, roughly 40–80 GB/year at a guessed
0.5–1 KB per row. 06 must size this with real row sizes. The free-storage alarm (§9) warns early.

### 3.6 Moving to a bigger plan (runbook, CD-10)
Stop `pos-cloud` → manual snapshot → create the new plan from it → set `DATABASE_URL` to the **new endpoint** →
start → check health → delete the old DB (with a final snapshot) after 7 days. No `restore-bump` (same data).
Downtime: **time it once on a throw-away DB** before promising a number.

---

## 4. Runtime on the box (question 3)

**systemd + Node, exactly like the hub. No Docker.**

### 4.1 The unit
`pos-cloud.service`, user `poscloud`, `WorkingDirectory=/opt/pos-cloud/current/apps/cloud`,
`ExecStart=/usr/bin/node --import tsx src/main.ts`, `EnvironmentFile=/etc/pos-cloud/cloud.env`, and:

- `After=` / `Wants=network-online.target time-sync.target`
- `Restart=always`, **`RestartSec=5`**, **`StartLimitIntervalSec=0`** (CD-3). Prevents: during DB maintenance the
  app fails its boot migration over and over, systemd hits its default start limit and gives up, and the cloud
  stays down until someone restarts it by hand.
- `NoNewPrivileges=true`, `PrivateTmp=true`, `ProtectSystem=full`, `ProtectHome=true`.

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
  maintenance window** (runbook line, CD-9).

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
| `PORT=3000`, `HUB_MIN_VERSION=0.0.0` (unused, §1.1) | same file | same |
| RDS global CA bundle | `/etc/pos-cloud/rds-global-bundle.pem` (public file) | anyone on the box |
| `age` **public** key for the nightly dump | `/etc/pos-cloud/backup.pub` (public) | anyone on the box |
| `age` private key, DB master password, AWS root login, SSH private key, copies of the env values | developer's (and owner's) password manager | people only |

- `JWT_SECRET` and `REFRESH_TOKEN_SECRET` generated on the box at setup (`openssl rand -base64 48`; ≥ 32 bytes per
  `env.ts:4-5`).
- Nothing secret in git or GitHub (public repo). The spec adds `apps/cloud/deploy/cloud.env.example` with names only.
- **CI holds no AWS credentials and no SSH key** (the box pulls releases, §7).

### 6.2 Emergency: sign every owner out (CD-6)
Rotating a secret alone does **not** do it (refresh tokens are checked by hash in the DB; rotating
`REFRESH_TOKEN_SECRET` alone even turns the 30 s grace path into a 500). The real lever, in this order:
1. revoke all live refresh tokens — new CLI `revoke-owner-sessions` (code item C-8), which runs
   `UPDATE owner_refresh_tokens SET revoked_at = <now> WHERE revoked_at IS NULL` for a tenant or all;
2. rotate `JWT_SECRET` (and, only together with step 1, `REFRESH_TOKEN_SECRET`) in `cloud.env`;
3. `systemctl restart pos-cloud`.
Owners then log in again.

### 6.3 Running CLIs and SQL on the box (CD-8, CD-18)
- `pos-cloud-cli <name> …` runs
  `sudo -u poscloud node --env-file=/etc/pos-cloud/cloud.env --import tsx src/cli/<name>.ts …` from
  `/opt/pos-cloud/current/apps/cloud`. Node reads the env file itself (no shell sourcing, so `$` and backticks are
  never expanded). **Allow-list**: `seed-tenant`, `issue-registration-code`, `reset-owner-password`,
  `link-owner-staff`, `set-branch-settings`, `restore-bump`, `revoke-owner-sessions`. **`seed-demo` is never allowed
  in production.**
- `pos-cloud-psql` opens `psql` with the same URL (`verify-full`), for the runbooks' read-only SQL.
- Every runbook is updated from `pnpm --filter …` to these two wrappers (§14 D-items).

---

## 7. Release flow (question 6)

**CI builds; a person deploys with one command in the window; ~10 s downtime plus migration time; rollback by
switching folders (no new migration) or by PITR restore (new migration).**

### 7.1 Build — GitHub Actions `cloud-release.yml` (manual button, `main` only) (CD-4, CD-17, CD-20)
1. Refuse unless the `gate` check is green for that exact commit.
2. Clean checkout. Build the owner pages: `pnpm install --frozen-lockfile`, then
   `VITE_SUPPORT_PHONE=<repo variable> pnpm --filter @pos/client build`.
3. In a **second clean directory**: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` (cloud and the
   workspace packages it uses, production deps only — needs C-7, `tsx` moved to `dependencies`). Copy in
   `apps/client/dist/owner/`. Keep the repo layout (`apps/`, `packages/`, `node_modules/.pnpm` with its symlinks) so
   `CLIENT_DIST_DIR` (`client-dist.ts:9`) resolves. Built on `ubuntu-24.04` x64, so the native `@node-rs/argon2`
   and `esbuild` (used by `tsx`) binaries match the box.
4. Write `RELEASE`: commit SHA + list of migration files.
5. **Smoke test the tarball**: unpack in a clean dir, start it against CI's Postgres, `curl /v1/health` → `ok`, and
   check the reported version (needs C-3).
6. Publish `cloud-<sha12>.tar.gz` as a GitHub release asset, and print its **SHA-256 in the run summary**.

### 7.2 Deploy — on the box, in the maintenance window
`sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash from the run summary>`:
1. download the asset; check its SHA-256 equals the one typed (not a file from the same release, CD-17) and that
   `RELEASE`'s commit equals `<sha12>`;
2. print the **UTC time now** (the PITR point to go back to) and the new migration files, if any;
3. if a new migration **rewrites or deletes existing rows** (the release notes say so), stop and ask for a manual
   DB snapshot first; plain additive migrations rely on PITR (CD-25);
4. unpack to `/opt/pos-cloud/releases/<sha12>/`, point `current` at it, `systemctl restart pos-cloud`;
5. poll `https://pos.linecard.co/v1/health` up to 60 s and check the version → OK / FAILED;
6. keep the last 3 release folders.

**Downtime**: about 10 s without migrations, plus the migration time; release notes estimate it when a migration
rewrites data (CD-27). Hubs retry on their next 60 s poll; the owner app shows "offline, retrying" briefly.

### 7.3 Rollback
- **No new migrations** → `sudo pos-cloud-deploy --rollback` (previous folder, restart, ~10 s).
- **New migrations** → old code cannot start on the new schema (roll-forward only).
  1. **Roll forward** (preferred): fix on `main`, build, deploy.
  2. **Restore**: PITR to the UTC time printed in step 2 (or the manual snapshot) into a new DB → set `DATABASE_URL`
     to its endpoint → deploy the previous release → **`pos-cloud-cli restore-bump --tenant <id>` for every tenant,
     before hubs reconnect** (CD-5) → check a hub picks up config. Cloud writes after the deploy are lost; config
     edits made then are redone by hand; owner-day docs come back from hubs as they push.

---

## 8. Backups and restore (question 7)

### 8.1 What in the cloud is irreplaceable?
- **Canonical only in the cloud**: tenant config (menu, variants, recipes, stock items, staff, roles, PIN hashes,
  branches, billing settings), owner accounts, `config_audit`. Hubs hold only their pushed copy.
- **Rebuildable from hubs**: owner-day docs; later (06) the event copy.
- **On the box**: `cloud.env` (copy in the password manager); the Caddy certificate, `rds-global-bundle.pem`,
  `backup.pub` and the deploy scripts — all recreated by the setup script (CD-29).

### 8.2 Layers

| Layer | What | Retention | Cost | Prevents |
|---|---|---|---|---|
| PITR | Lightsail automatic, 5-min points | 7 days | free | DB failure; mistakes noticed within a week |
| Monthly snapshot | manual, 1st of the month (calendar) | 12 months | cents | damage noticed after > 7 days |
| **Nightly dump on the box** (CD-7) | systemd timer at 23:30 UTC (04:30 PKT): `pg_dump -Fc` → encrypted with `age` to the **public** key → `/var/backups/pos-cloud/`, keep 7 | 7 nights | $0 | — (staging point for the pull) |
| **Daily pull to the laptop** (D-4) | developer's laptop: systemd user timer with `Persistent=true`, `scp` the newest file; keep 30 | 30 days | $0, no new keys | **losing the AWS account** (unpaid card, hacked login, lost MFA) loses all canonical config |
| Owner copy | developer gives the owner the newest file once a month (USB / his own cloud drive) | 12 | $0 | developer's laptop lost or developer unavailable |
| Instance | one "golden" snapshot after setup; refresh after big OS changes | 1 | ~$1–3 | slow rebuild |

The box only has the `age` **public** key, so a stolen dump file is unreadable; the private key is in the
password manager.

### 8.3 Restore drill (before go-live, then every 6 months)
1. PITR-restore the DB to "10 minutes ago" as a new database.
2. `pos-cloud-psql` against it: counts of branches, menu items, staff match the live DB (plain SQL in the runbook).
3. Start a second copy of the cloud on port 3001 against it; `curl 127.0.0.1:3001/v1/health` → `ok`; run
   `restore-bump` against **the copy** and check `config_version` rose.
4. **Restore the newest laptop dump** into a scratch DB (`pg_restore`), same counts — proves the off-AWS copy works.
5. Delete the restored databases (final snapshot not needed). Write the step times into the runbook.

### 8.4 If the cloud is lost completely
- **Restaurant keeps working** (hub is the authority for orders, KDS, billing, printing, shifts).
- **Stops until the cloud is back**: owner app; config edits; staff and PIN changes; hub provisioning / replacement;
  owner-day pushes (queued on hubs).
- **Rebuild**: new instance (golden snapshot or setup script) → env file → same static IP → DB from PITR, snapshot,
  or the newest laptop dump → deploy the current release → **`restore-bump` for every tenant** → hubs pick up
  config. Target **under 2 hours**, drilled once.
- **AWS account lost**: the same rebuild in a new account (or another provider) from the laptop dump; `pos.linecard.co`
  points to the new IP; hubs keep their branch API keys (they live in the restored DB as hashes). Hours, not days.

---

## 9. Monitoring (question 8)

| Check | Tool | Catches | To whom |
|---|---|---|---|
| `GET https://pos.linecard.co/v1/health` every 5 min | external uptime checker, free tier (e.g. UptimeRobot — its free plan allows commercial use with 5-min checks; **phone push not confirmed**, check at sign-up) | Node down, DB down/unreachable (503 — needs C-6's timeout so it does not hang), Caddy down, TLS expired, DNS wrong, instance dead | e-mail (+ app push if offered) |
| Lightsail metric alarms | Lightsail, **one** e-mail per region (decision 4) | instance status check failed; CPU burst running low; DB free storage < 20 %; DB CPU high 30 min | e-mail |
| Cost | AWS Budgets | bill past the ceiling | e-mail |
| Nightly dump | the laptop pull script prints and logs the newest file's date; older than 2 days → it warns on the laptop | dump job broken | developer |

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
| Lightsail firewall (IPv4; IPv6 off) | TCP **443** and **80** from anywhere; TCP **22** from the developer's IP (if static) + "Allow Lightsail browser SSH", else from anywhere with key-only login (decision 6) | scans reaching SSH or Node |
| Node on `127.0.0.1:3000` (C-2) | — | app reachable without TLS if the firewall is misconfigured |
| SSH | key-only, password and root login off, one key per person | password guessing, shared logins |
| OS updates | `unattended-upgrades`, automatic reboot at **00:00 UTC (05:00 PKT)** — the box runs in UTC | known OS holes |
| Node + Caddy | patched by hand monthly in the window (§4.2); Node 24 before 2027-04-30 (§4.3) | unpatched runtime on an internet-facing box |
| Postgres | private mode (checked), TLS `verify-full` with the global bundle | DB reachable from the internet; MITM |
| App rate limits | built (§1.1) — **correct only after C-1** | password guessing |
| HTTPS headers | HSTS (Caddy); CSP on `/owner/` from the app (`client-dist.ts:11`) | downgrade; script injection |
| AWS account | paid plan, root MFA on 2 devices, root unused, IAM user with MFA, no access keys anywhere, Budgets alert | account takeover or closure |
| Registrar | linecard.co auto-renew + 2FA (decision 2) | domain expiry cutting off every hub |
| Dumps | encrypted to a public key; private key only in the password manager | a copied dump exposing PIN hashes and owner logins |
| CLIs that print secrets | per `owner-password-reset.md` (no session logging) | temporary passwords in logs |

### 10.2 Owner's one-page emergency sheet (CD-23)
Kept with the owner, printed or in his password manager: sign in to AWS as root → Lightsail → Singapore → instance
→ "Connect using SSH" (browser) → `sudo systemctl restart pos-cloud` → open `https://pos.linecard.co/owner/`. Plus
who to call, where the password manager entries are, and "do not delete anything".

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
- **Migrations that rewrite or delete existing rows** (not every migration, CD-25): PITR copy → run the release
  against it on port 3001 → health + a few reads → delete → then the real deploy with a manual snapshot.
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
| Snapshots (monthly DB, golden instance) | ~1–3 |
| Uptime checker (free tier) | 0 |
| Off-AWS dumps (laptop) | 0 |
| **Total** | **≈ $28–30** |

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
- **R-1** README: new **R40** "Cloud on Amazon Lightsail, ap-southeast-1, because Lightsail has no UAE region and
  R1 rules out India (owner, 2026-12-16)"; it **replaces R10** and keeps R1. Note: a UAE market entry revisits
  hosting per market.
- **R-2** CLAUDE.md "Cloud database" and "Cloud hosting" rows follow F-1.
- **N-1** (follow-up, D-5): Node 24 for hub and cloud before 2027-04-30 — a foundation bump of its own.

Cloud code (spec-first; the deploy spec owns them):
- **C-1 (blocking)** `trustProxy: 'loopback'`. Test: two requests from loopback with different `X-Forwarded-For` are
  limited separately; a spoofed left-hand entry is ignored.
- **C-2** listen host from env (`HOST`, default `0.0.0.0`; `127.0.0.1` in production).
- **C-3** `/v1/health` reports the real release (from the `RELEASE` file or env), not `'0.0.0'`.
- **C-4** (optional) close Fastify and the pool on SIGTERM, like the hub.
- **C-5** `apps/cloud/deploy/cloud.env.example`, names only.
- **C-6 (blocking)** pool `'error'` listener (log, never crash), explicit `max` and connection timeout. Test:
  `pg_terminate_backend` on an idle connection → the server keeps answering; a blackholed DB → health answers 503
  within the timeout.
- **C-7 (blocking for the build)** move `tsx` to `@pos/cloud` `dependencies`, as the hub has it.
- **C-8** CLI `revoke-owner-sessions` (§6.2).

Hub (00 Hub Platform & Access, bump):
- **H-1** `https://` warning at setup entry and boot, loopback exempt, never refuse to boot (§11.6).

Runbooks (written with the spec):
- **D-1** update `owner-password-reset.md` and `owner-sync.md` commands to `pos-cloud-cli` / `pos-cloud-psql`.
- **D-2** new `docs/runbooks/cloud-deploy.md` (build, deploy, rollback, monthly patching, plan resize §3.6).
- **D-3** new `docs/runbooks/cloud-restore.md` (PITR, snapshot, laptop dump, **restore-bump**, drill §8.3, AWS
  account loss §8.4).
- **D-4** new `docs/runbooks/cloud-setup.md` (box setup script, DB window/public-mode/fsync/`max_connections`
  checks, `timedatectl`, swap, owner emergency sheet §10.2).

New files (defined by the spec): `apps/cloud/deploy/pos-cloud.service`, `Caddyfile`, `pos-cloud-deploy`,
`pos-cloud-cli`, `pos-cloud-psql`, `pos-cloud-dump.service` + `.timer`, setup script, laptop pull script,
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
| Automated AWS snapshots / S3 copies | need AWS API keys on the box or in CI | never needed while the SSH-pulled dump works |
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
 │                firewall: 443 + 80 open · 22 dev IP or key-only · all else closed      │             │
 │   ┌────────────────────────────────────────────────────────────────────────────┐     │             │
 │   │ Caddy :443/:80  Let's Encrypt (auto-renew), HSTS, / → /owner/, WS passes    │◄────┘             │
 │   │   └─► 127.0.0.1:3000  pos-cloud.service (systemd, Node 22, RestartSec=5,    │                   │
 │   │         no start limit) — migrations at start → Fastify /v1/* /owner/       │                   │
 │   │ /etc/pos-cloud/cloud.env (root:poscloud 0640) · rds-global-bundle.pem       │                   │
 │   │ /opt/pos-cloud/releases/<sha12> ← current (keep 3)                          │                   │
 │   │ pos-cloud-cli (allow-list) · pos-cloud-psql                                 │                   │
 │   │ nightly 23:30 UTC: pg_dump → age(public key) → /var/backups (keep 7) ───────┼──┐                │
 │   │ journald ≤ 1 GB · unattended-upgrades reboot 00:00 UTC (05:00 PKT)          │  │                │
 │   └───────────────────────────────┬────────────────────────────────────────────┘  │                │
 │                                   │ TLS verify-full, private network only          │                │
 │                                   ▼                                                │                │
 │   Managed PostgreSQL 16 (Standard $15) — private, fsync on, windows in UTC         │                │
 │   PITR 7 days (auto) · manual snapshot monthly / before data-rewriting migrations  │                │
 │                                                                                    │                │
 │   Lightsail alarms ──► one e-mail (status check, CPU burst, DB free storage)       │                │
 └────────────────────────────────────────────────────────────────────────────────────┼────────────────┘
          ▲                         ▲                                                  │ daily scp pull (SSH key)
          │ HTTPS 443               │ uptime check GET /v1/health every 5 min           ▼
          │ branch API key          │ → e-mail / phone                       Developer's laptop (keeps 30,
          │ 60 s polls              │                                        age private key in password
   ┌──────┴──────────┬─────────────────┐                                     manager) → monthly copy to owner
   │ Hub branch 1    │ Hub branch 2    │ Hub branch 3    (Lahore; mini PC, systemd, SQLite;
   │ cloud_base_url =│ …               │ …                works fully when the cloud is down)
   │ https://pos.linecard.co           │
   └──────┬──────────┴─────────────────┘
          │ LAN ws:// / http (unchanged)
     tablets · KDS · cashier kiosk · printers
```

---

## 17. Hostile review run 1 — disposition

| # | Sev | Finding (short) | Outcome in v0.2 |
|---|---|---|---|
| CD-1 | Major | Region skipped the owner's R10 reason; option (c) unpriced | **Resolved by the owner**: reason given (no India, data is Pakistani); Singapore measured and chosen (D-1); UAE as a later market noted (§0.1). Option (c) not priced: the owner chose Lightsail. |
| CD-2 | Major | Free-tier claim wrong; free plan closes after 6 months | **Fixed**: claim removed (§2); paid plan from day 1 (decision 1). |
| CD-3 | Major | Pool crash on dropped connection; unit may give up | **Fixed**: C-6, `RestartSec=5`, `StartLimitIntervalSec=0`, DB windows in UTC (§3.1, §4.1). |
| CD-4 | Major | Release tarball not buildable as described | **Fixed**: C-7 + exact build + smoke test (§7.1). |
| CD-5 | Major | `restore-bump` missing from restores | **Fixed**: §7.3, §8.3, §8.4, D-3. |
| CD-6 | Major | "Rotate a secret signs everyone out" false | **Fixed**: §6.2 + C-8. |
| CD-7 | Major | No off-AWS copy; wrong reason; hub USB backup | **Fixed**: nightly encrypted dump + daily laptop pull (§8.2, D-4); go-live gate (decision 10). |
| CD-8 | Major | Runbooks cannot run on the box | **Fixed**: psql client, wrappers, runbook updates (§4.2, §6.3, D-1). |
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
- Latency: owner's own measurement from Lahore, 2026-12-16 (60 TCP connects per region, WiFi + mobile hotspot).
