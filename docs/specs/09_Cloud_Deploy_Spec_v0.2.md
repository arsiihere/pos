# 09 Cloud Deploy — Module Spec v0.2 (DRAFT, for hostile review)

| | |
|---|---|
| Doc | Module spec (Module mode, 12 sections), **v0.2 — DRAFT**, complete; next: hostile review in a fresh session (pipeline step 4), then owner approval. |
| Source | Approved design `docs/design/deploy/cloud-deploy-design.md` **v1.7** (owner, 2026-12-16; PR #716, merge `19eba56`), after 16 hostile runs (`docs/reviews/cloud-deploy-design_hostile_run{1..16}.md`). Where this spec and the design differ, this spec wins and says why. |
| Depends on | Foundation v1.19; 00 Hub Platform & Access v1.19; 01a v2.18 (`restore-bump`, `config_version`); 01b v1.19 (owner auth); 07 v0.9.10 (owner pages). All built on `main` at `19eba56`. |
| Blocks | Going live with the cloud (the pilot's real production cloud). |
| Rigor | T2 (CLAUDE.md). |
| Inherits | Shared Standards of Foundation v1.19 §6 (envelope, errors, cloud HTTP conventions, test conventions). Nothing here redefines them. |

### Changelog

| Version | Change |
|---|---|
| v0.2 | Batch 2 (owner OK on batch 1, 2026-12-16): §6.9–§6.13, §7–§12. Open questions Q1–Q3 closed with their defaults (owner): C-4 left out, `shellcheck` + live setup runs for scripts, `--data-migration` flag. §1.5 S4 added (H-1). |
| v0.1 | First draft (owner, 2026-12-16): §1–§5 and §6 batch 1 (the cloud code changes and the box scripts that touch the DB or the release). |

---

## §1. Header

### 1.1 Stories covered
None of the product stories directly. This module makes the already-built cloud (00, 01a, 01b, 07, 08) run as real production for the pilot: foundation §1 "Cloud hosting", D57, OQ10, OQ11.

### 1.2 In scope

| Group | Items (labels from the design §14) |
|---|---|
| Cloud code | **C-1** `trustProxy`, **C-2** listen host, **C-3** health reports the release, **C-5** `cloud.env.example`, **C-6** pool settings + `release(error)`, **C-7** `tsx` to `dependencies` (C-4 left out, Q1) |
| Box scripts | **C-9** `pos-cloud-cli`, `pos-cloud-psql`, **C-10** `pos-cloud-deploy`, `pos-cloud-set-db`, `pos-cloud-dump` (+ unit + timer), setup script, laptop `pos-backup-pull` (+ user timer) |
| Box config | `pos-cloud.service`, `Caddyfile`, `apt-daily-upgrade` drop-in, unattended-upgrades reboot settings, journald cap |
| CI | `.github/workflows/cloud-release.yml` (build, smoke test, publish) |
| Hub | **H-1** `https://` warning for `cloud_base_url` |
| Spec text | Foundation **F-1–F-7** (bump to v1.20), README **R40**, CLAUDE.md **R-2**, 00 HPA bump for H-1 |
| Runbooks | **RB-1** (update), **RB-2** cloud-deploy, **RB-3** cloud-restore, **RB-4** cloud-setup |

### 1.3 Out of scope
- Creating the AWS resources themselves (account, instance, DB, static IP, firewall, alarms, Budgets). They are **console steps in RB-4**, done by the developer by hand. No infrastructure-as-code (design §15: one box; IaC adds a tool and state to protect for nothing at this scale).
- `/v1/sync/events` and its storage sizing (06).
- Node 24 (design D-5, N-1): separate work before 2027-04-30.
- A working `HUB_MIN_VERSION` check (design §15). The env var stays, set to `0.0.0`.
- WebSocket routes (none exist; Caddy passes `wss://` when a later module adds one).

### 1.4 Decisions (from the approved design; not re-opened here)

| # | Decision | Design ref |
|---|---|---|
| U1 | Lightsail **ap-southeast-1**, Ubuntu 24.04, $12 2 GB instance, $15 managed PostgreSQL 16 (private mode), static IP. | §0.1 D-1, D-2; §2; §3 |
| U2 | Host **`pos.linecard.co`**, DNS at Namecheap, Caddy + Let's Encrypt, ports 80 + 443 open, 22 key-only, IPv6 off. | D-3, D-7; §5; §10 |
| U3 | **systemd + Node 22 from source** (`node --import tsx`), like the hub. No Docker. | §4 |
| U4 | Night window **03:00–05:00 PKT (22:00–00:00 UTC)**, one slot per job. | §0.2-5 |
| U5 | CI builds and publishes; **the box pulls**; a person deploys by hand in the window. CI holds no AWS or SSH secret. | §7 |
| U6 | Off-AWS copy: nightly `age`-encrypted dump on the box, pulled daily by the developer's Linux laptop as read-only `posbackup`. | D-4, D-6; §8.2 |
| U7 | Restore picks the release from the restored DB's `schema_migrations` against the password-manager deploy note. Every restore exit: `--no-start` switch (when R ≠ `current`) → `restore-bump` → `enable --now`. | §7.3 |

### 1.5 Where this spec differs from the design (and why)

| # | Design says | This spec says | Why |
|---|---|---|---|
| S1 | C-3: release "from the `RELEASE` file or env" | **From the `RELEASE` file only**, read once at boot by `main.ts` and passed to `buildCloudServer` as `deps.release`. | `cloud.env` is the same across releases, so an env value would need editing on every deploy; the file ships inside the tarball and is always right. |
| S2 | `RELEASE` = "commit SHA + list of migration files" | **JSON**: `{ "commit": "<40 hex>", "sha12": "<12 hex>", "migrations": ["0001_platform.sql", …] }`. | One parser for the deploy script (via `node -p`) and the app; no line-format ambiguity. |
| S3 | C-1 `trustProxy: 'loopback'` | Same, set **only when `env.HOST` is a loopback address** (`127.0.0.1` / `::1`). Tests and local dev (`HOST` unset → `0.0.0.0`) keep `trustProxy` off. | With the app reachable directly (dev), trusting forwarded headers would let a client pick its own IP; behind Caddy on loopback it is required. Ties the two settings so they cannot disagree. |
| S4 | H-1: warning "at setup entry and boot" | **Boot warning only** (hub log, `warn`) + an RB-4 installer check. | The hub's `/setup` page never takes the URL (the installer writes it into `/etc/pos-hub/config.json`; `setup/page.ts` asks only for the registration code). A setup-page message would need new UI text in two languages for a value the page does not show. |

---

## §2. Existing architecture that must not change
- Boot order of `apps/cloud/src/main.ts`: env → pool → **migrate** → build server → listen. Migrations stay roll-forward only with checksums (`db/migrate.ts`); merged migration files are never edited.
- API contracts, error codes, envelope (foundation §6.1–§6.4), owner auth (01b), tenant scope (D54), owner pages at `/owner/` (07, `lib/client-dist.ts`).
- The hub's runtime and config schema, except H-1's warning (no field added, no field made stricter at load).
- Test conventions (CLAUDE.md "Test environment", foundation §6.7): cloud integration tests run against `pos-pg-test` / CI Postgres on 5433 with the three test-only settings.

---

## §3. Domain rules (operations)

### 3.1 The two links and the unit state
Box layout under `/opt/pos-cloud/`: `releases/<sha12>/` (one folder per unpacked release), `current` → the running release, `previous` → the last release that **actually ran** before `current` (or absent).

```
                 deploy X (X ≠ current)              deploy X (X = current: retry)
 current=A ────────────────────────────► current=X     links unchanged
 previous=?                               previous=A

                 --rollback (previous must exist)    --rollback (no previous)
 current=X ────────────────────────────► current=A     REFUSE, nothing changes
 previous=A                               previous=∅

                 deploy X --no-start                  deploy X --unpack-only
 current=A ────────────────────────────► current=X     current, previous unchanged
 previous=?                               previous=∅   (folder only, for a rehearsal)
```

Unit state: setup **installs** `pos-cloud.service` but never enables it. Every normal deploy runs `systemctl enable` then `restart`. `--no-start` and `--unpack-only` do neither. A restore or resize starts with `systemctl disable --now` and ends with `systemctl enable --now`.

### 3.2 Cleanup rule
After a deploy, keep the newest 3 folders in `releases/`, and never delete the folders `current` or `previous` point to.

### 3.3 The deploy note (outside the box)
A password-manager note, one line per deploy (a re-deploy adds a new line):
`<sha12> <sha256> <last migration name> <UTC date>`; a line may end with ` rolled back`. Marks belong to their own line. Written by the operator (RB-2), never by a script (the box holds no access to the password manager).

### 3.4 Choosing R in a restore (design §7.3 step 3)
1. If `current`'s own code damaged the data, mark `current`'s newest note line `rolled back`.
2. Read the restored DB's last migration name: `select name from schema_migrations order by version desc limit 1`.
3. R = the release on the **newest unmarked** note line whose last migration equals it.
4. No such line → start nothing; re-restore to the failed deploy's printed PITR time, or roll forward with a fixed release D through the same exit order.

### 3.5 The one restore rule
Once `pos-cloud-set-db` has pointed production at a restored DB, `restore-bump --tenant <id>` runs for every tenant **before** the service starts again, whatever path follows. Reason: hubs apply config only when `config_version` rises (`apps/hub/src/sync/config-poller.ts:162`); owner edits add only 1 (`apps/cloud/src/lib/config-version.ts:20, 43`).

---

## §4. Contracts

### 4.1 Consumes
- `migrate(pool, dir, clock)` and `MigrationUnknownVersionError` (`db/migrate.ts`).
- `restore-bump` CLI, usage `--tenant <tenant_id>` (`cli/restore-bump.ts:51-62`).
- `reset-owner-password` CLI and the owner change-password route, both raising `credential_version` (01b).
- `schema_migrations (version, name, checksum, applied_at)`; `name` holds the bare file name (`migrate.ts:70, 92`).
- Client build output `apps/client/dist/owner/` (`lib/client-dist.ts:9`); `VITE_SUPPORT_PHONE` build variable (empty).

### 4.2 Exposes
- `CloudEnv` gains optional **`HOST`** (C-2).
- `CloudDeps` gains **`release: string`** (C-3). `createTestCloud` passes `'0.0.0'`, so existing tests are unchanged.
- `createPool(url)` keeps its name and gains the C-6 settings; new **`createMigrationPool(url)`** (C-6) used only by `main.ts` for `migrate()`.
- `GET /v1/health` keeps its shape; `version` becomes the release `sha12` (or `'dev'` without a `RELEASE` file).
- The `RELEASE` file format (§1.5 S2), read by `main.ts` and by `pos-cloud-deploy`.

### 4.3 Changes to other specs (R26) — written in task 0
| Row | Spec | Change |
|---|---|---|
| F-1 | Foundation §1 | "Cloud hosting: AWS ap-south-1" → "Amazon Lightsail, ap-southeast-1 (Singapore)"; "Cloud database: smallest managed tier; free tier or credits" → "Lightsail managed PostgreSQL 16, Standard plan". |
| F-2 | Foundation §5.3 | Diagram: "Fastify API (Docker — D55)" → "Fastify API (systemd + Node 22, behind Caddy)"; region label. |
| F-3 | Foundation §8 | "Kubernetes / ECS" row: "Single Docker container on one AWS instance" → "one systemd service on one Lightsail instance". |
| F-4 | Foundation §8 | D57 row: Lightsail HA plan / load balancer deferred; Singapore; single-AZ rests on 06 (event copy, USB backup) plus this module's off-AWS dump. |
| F-5 | Foundation §7 | OQ10 / OQ11 answered (Singapore and why; budget ≈ $27–33/month). |
| F-6 | Foundation §6.4 | Base `https://pos.linecard.co/v1`; owner pages same origin at `/owner/`. |
| F-7 | Foundation §9 (`:1959`) | Drop OQ10, OQ11 from the "resolve" list. |
| R40 | README | New decision row: "Cloud on Amazon Lightsail, ap-southeast-1 — Lightsail has no UAE region and R1 rules out India (owner, 2026-12-16)"; replaces R10, keeps R1; R1's "see R10" → "see R40". UAE market entry revisits hosting per market. |
| R-2 | CLAUDE.md | "Cloud database" and "Cloud hosting" rows follow F-1. |
| H-1 | 00 HPA | `cloud_base_url` not `https://` (outside loopback) → setup-page error at entry, warning log at boot; never refuses to boot. |

---

## §5. Data model
**No migration.** This module adds no table and no column. The only new data is outside the DB:

| Item | Where | Owner / mode | Written by |
|---|---|---|---|
| `RELEASE` (JSON, §1.5 S2) | release root (next to `apps/`) | `root:root 0644` | CI (§6.9) |
| `cloud.env` | `/etc/pos-cloud/cloud.env` | `root:poscloud 0640` | setup; `pos-cloud-set-db` (`DATABASE_URL` only) |
| `pg_service.conf` | `/etc/pos-cloud/pg_service.conf` | `root:poscloud 0640` | `pos-cloud-set-db` (`[pos]`); by hand only `[drill]`, `[old]` (temporary) |
| `rds-global-bundle.pem` | `/etc/pos-cloud/` | `root:root 0644` | setup |
| `backup.pub` (`age` recipient) | `/etc/pos-cloud/` | `root:root 0644` | setup |
| Dumps | `/var/backups/pos-cloud/pos-<UTC date>.age`, `latest.age` symlink | dir `2750 poscloud:posbackup`; files `0640 poscloud:posbackup` | `pos-cloud-dump` |

`cloud.env` keys: `DATABASE_URL`, `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `HOST=127.0.0.1`, `PORT=3000`, `HUB_MIN_VERSION=0.0.0`. No quotes, no comments, values alphanumeric or base64 (systemd and Node `--env-file` read them the same).

---

## §6. Commands, code changes and scripts

### Batch 1 (this draft) — the cloud code and the scripts that touch the DB or the release

#### 6.1 C-1 + C-2 — listen host and `trustProxy`
**Files:** `apps/cloud/src/lib/env.ts`, `apps/cloud/src/main.ts`, `apps/cloud/src/server.ts`.

- `CloudEnvSchema` gains `HOST: z.string().min(1).optional()`.
- `main.ts`: `app.listen({ host: env.HOST ?? '0.0.0.0', port: env.PORT })`.
- `buildCloudServer`: Fastify option `trustProxy: isLoopback(deps.env.HOST) ? 'loopback' : false`, where `isLoopback(h)` is `h === '127.0.0.1' || h === '::1'` (§1.5 S3). `deps.env.HOST` undefined → `false`.
- Prevents: behind Caddy every `request.ip` is `127.0.0.1`, so the owner-login per-IP limiter (`owner-auth/routes.ts:46, 114`) counts every owner as one client and one attacker locks all owners out.

**Tests** (`test/trust-proxy.int.test.ts`, new):
1. `HOST=127.0.0.1`: two `inject` calls from `remoteAddress: '127.0.0.1'` with `x-forwarded-for: 203.0.113.5` and `198.51.100.7` → the IP limiter counts them separately (after `IP_LIMIT` = 30 failed logins from the first IP (`owner-auth/service.ts:31`) its next try → 429 `IP_LOCKED_OUT`; the second IP still gets `LOGIN_INVALID`).
2. `HOST=127.0.0.1`, header `x-forwarded-for: 1.2.3.4, 203.0.113.5` → `request.ip` is `203.0.113.5` (right-most untrusted; spoofed left entry ignored).
3. `HOST` unset, `remoteAddress: '198.51.100.9'` with `x-forwarded-for: 203.0.113.5` → `request.ip` is `198.51.100.9` (header ignored).
4. `env.test.ts`: `HOST` optional; present → kept.

#### 6.2 C-3 — health reports the release
**Files:** `apps/cloud/src/main.ts`, `apps/cloud/src/server.ts`, `apps/cloud/src/modules/health/routes.ts`, `apps/cloud/test/helpers/test-cloud.ts`.

- `main.ts` reads `RELEASE` at `fileURLToPath(new URL('../../../RELEASE', import.meta.url))` (repo/release root). Present and valid JSON with a 12-hex `sha12` → `release = sha12`. Missing → `release = 'dev'`. Present but invalid → boot fails with `invalid RELEASE file` (a broken tarball must not run silently).
- `CloudDeps.release: string`; `registerHealthRoutes` returns `version: deps.release`. `CLOUD_VERSION` constant removed.
- `createTestCloud` passes `release: '0.0.0'` → `health.int.test.ts` unchanged.

**Tests:** unit test of the `RELEASE` reader (`src/lib/release.ts`, new, pure function taking the file text or `undefined`): valid → sha12; `undefined` → `'dev'`; bad JSON / bad sha12 → throws. Health test with `release: 'abcdef012345'` → `version: 'abcdef012345'`.

#### 6.3 C-6 — pool settings and broken-client handling
**Files:** `apps/cloud/src/db/client.ts`, `apps/cloud/src/db/migrate.ts` (export), `apps/cloud/src/main.ts`, `apps/cloud/src/modules/health/routes.ts`, and the 8 transaction sites below.

- `createPool(url)`: `new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: 5000, statement_timeout: 10000 })` and `pool.on('error', (err) => process.stderr.write(\`pg pool error: ${err.message}\n\`))` (never rethrow).
- `createMigrationPool(url)`: `new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 5000 })` + the same `'error'` listener; **no** `statement_timeout` (a long migration must not be cut off). `main.ts` uses it for `migrate()` and ends it before building the server; the server and the CLIs keep `createPool`.
- Health: `deps.pool.query({ text: 'SELECT 1', query_timeout: 2000 })` — a blackholed DB answers 503 within ~2 s instead of hanging.
- **`client.release(error)` on every failed transaction** (a client that failed mid-transaction is destroyed, never reused). The 8 sites: `lib/idempotency.ts:22` (`inTransaction`), `lib/idempotency.ts:64`, `cli/system-context.ts:19` (`tx`), `modules/hub-registration/service.ts:37, 92`, `modules/owner-auth/service.ts:176, 266, 357`. Pattern: keep `ROLLBACK` in a `try`; in `finally`, `client.release(failed ? errorOrTrue : undefined)`.
- Why `statement_timeout`, not a pool-wide `query_timeout`: the client-side timer returns a client still inside its transaction, and the next request commits the failed request's writes (reproduced in design review CD3-1).

**Tests** (`test/db/pool-resilience.int.test.ts`, new; all against 5433, no timing asserts beyond "fails", per AD-32):
1. After one `SELECT 1`, `pg_terminate_backend` on the pool's idle backend → the process is still alive and `GET /v1/health` → 200 on the next call.
2. `inTransaction` with an `INSERT` into a scratch table then `pg_sleep(11)` → rejects with Postgres code `57014` (`query_canceled`); a following `inTransaction` that inserts a second row commits; the scratch table holds **only** the second row.
3. Health with a pool pointed at a non-routable host (`10.255.255.1`) → 503 `SERVICE_UNAVAILABLE` (the test only checks the status, not the time).
4. `createMigrationPool` has no `statement_timeout`: `SHOW statement_timeout` → `0`; on `createPool` → `10s`.

#### 6.4 C-7 — `tsx` is a runtime dependency
**File:** `apps/cloud/package.json`: move `tsx` (`4.23.15`, same pin) from `devDependencies` to `dependencies`; regenerate `pnpm-lock.yaml`. Proven in design review run 2: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` then installs 3 of 7 projects (~27 MB) including `tsx` and `esbuild`'s linux-x64 binary. **Test:** the CI smoke step (§6.9).

#### 6.5 C-5 — env example (C-4 left out)
- **C-4** graceful SIGTERM: **left out** (owner, Q1). Clients retry and cloud POSTs carry `Idempotency-Key`; `Restart=always` covers the rest. Listed in §12.4 Deferred.
- **C-5** `apps/cloud/deploy/cloud.env.example`: the six keys of §5 with placeholder values and no secrets.

#### 6.6 `pos-cloud-cli` and `pos-cloud-psql` (C-9)
**Files:** `apps/cloud/deploy/bin/pos-cloud-cli`, `apps/cloud/deploy/bin/pos-cloud-psql` (bash, `set -euo pipefail`), installed to `/usr/local/bin/` by setup.

`pos-cloud-cli [--env-file <path>] <name> [args…]`
1. Must run as root (via `sudo`); else exit 2 "run with sudo".
2. `<name>` ∈ allow-list `seed-tenant issue-registration-code reset-owner-password link-owner-staff set-branch-settings restore-bump`; else exit 2. `seed-demo` is never allowed.
3. Env file = `--env-file` value or `/etc/pos-cloud/cloud.env`; must exist and be readable by `poscloud` (`sudo -u poscloud test -r`); else exit 2.
4. Print `DB host: <host>` parsed from that file's `DATABASE_URL` (no password printed).
5. `cd /opt/pos-cloud/current/apps/cloud && exec sudo -u poscloud node --env-file=<file> --import tsx src/cli/<name>.ts "$@"`. Only that one env file is passed.

`pos-cloud-psql [--service <name>] [psql args…]`
1. Root via sudo; `<name>` default `pos`, must match `^[a-z]+$`.
2. `exec sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf PGSERVICE=<name> psql "$@"` (variables set after `sudo`, which drops them; password never on a command line).

**Tests:** no shell test framework (owner, Q2). `shellcheck` on every script in CI (§6.9), and RB-4's setup runs each wrapper once on the box (§10.3).

#### 6.7 `pos-cloud-set-db` (C-10)
**File:** `apps/cloud/deploy/bin/pos-cloud-set-db` (bash, `set -euo pipefail`). Usage: `sudo pos-cloud-set-db <endpoint>`.

1. Root via sudo. `<endpoint>` must match `^[a-z0-9.-]+\.rds\.amazonaws\.com$`; else exit 2.
2. Read the password with `read -rs` (silent prompt), twice; must match and be `^[A-Za-z0-9]{32}$`; else exit 2. Never echoed, never on a command line.
3. `trap` removes both temp files on any exit before step 7.
4. Write `/etc/pos-cloud/cloud.env.new` = current `cloud.env` with only the `DATABASE_URL=` line replaced by `postgres://<user>:<password>@<endpoint>:5432/<db>?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem` (`<user>`, `<db>` kept from the old URL). Created with `install -m 0640 -o root -g poscloud /dev/null <file>` before writing.
5. Write `/etc/pos-cloud/pg_service.conf.new` = current file with the `[pos]` section replaced (host, port 5432, dbname, user, password, `sslmode=verify-full`, `sslrootcert`), other sections kept; same `install` mode.
6. Test: `sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf.new PGSERVICE=pos psql -tAc 'select 1'` → `1`; and `sudo -u poscloud test -r /etc/pos-cloud/cloud.env.new`. Either fails → exit 1, nothing renamed.
7. `mv cloud.env.new cloud.env` then `mv pg_service.conf.new pg_service.conf` (two renames; a crash between them is fixed by running the script again). Print "DB switched to <endpoint>; start the service only after the steps in your runbook."

#### 6.8 `pos-cloud-deploy` (C-10)
**File:** `apps/cloud/deploy/bin/pos-cloud-deploy` (bash, `set -euo pipefail`), run as root via sudo. Lock: `flock -n /run/pos-cloud-deploy.lock` (a second run refuses).

Modes: `pos-cloud-deploy cloud-<sha12> --sha256 <hash> [--no-start | --unpack-only]` and `pos-cloud-deploy --rollback`.

**Normal / `--no-start` / `--unpack-only`:**
1. Download `https://github.com/arsiihere/pos/releases/download/cloud-<sha12>/cloud-<sha12>.tar.gz` to a temp dir (skip the download when `releases/<sha12>/` already exists and its `RELEASE` matches). Compute SHA-256; must equal `--sha256`. Untar to a temp dir with `--no-same-owner`; `RELEASE.sha12` must equal `<sha12>`. Any mismatch → exit 1, nothing changed.
2. (Not with `--unpack-only`.) Compute the PITR time = UTC now rounded down to 5 min. **Retry** (`current` already → `<sha12>`): reuse the PITR time from the newest journal line for this sha12 if one exists (`journalctl -t pos-cloud-deploy`), else print "retry: use the PITR time of the first run" and continue. List migrations in `RELEASE` not in the DB (`pos-cloud-psql -tAc 'select name from schema_migrations'`). Print both. `logger -t pos-cloud-deploy "<deploy|retry> <new> from <old> sha256 <hash> pitr <time>"`.
3. (Not with `--unpack-only`, not on a retry.) If the operator passed `--data-migration` (owner, Q3) (the release notes say a migration rewrites or deletes rows): stop with "take a manual DB snapshot named pre-<sha12>, then re-run with --snapshot-taken"; `--snapshot-taken` continues. Plain additive migrations rely on PITR.
4. Move the untarred tree to `releases/<sha12>/`, `chown -R root:root`. `--unpack-only` stops here.
   Links: retry → unchanged. Otherwise `--no-start` → `current` = new, `previous` removed (`logger … "no-start <new> from <old>"`); normal → `previous` = old `current` (if any), `current` = new. Each link replaced with `ln -sfn`.
   Normal only: `systemctl enable pos-cloud` then `systemctl restart pos-cloud`.
5. Normal only: poll `https://pos.linecard.co/v1/health` every 2 s up to 60 s; `version` must equal `<sha12>` → print `OK`; else print `FAILED` and the last 30 journal lines of `pos-cloud`; exit 1 (links stay; the operator decides: retry, rollback or restore — RB-2).
6. Cleanup (§3.2). Print the deploy-note line to add: `<sha12> <hash> <last migration> <UTC date>`.

**`--rollback`:** `previous` must exist, else exit 1 "no previous release; nothing changed". `current` = `previous`; remove `previous`; `logger … "rollback <new> from <old>"`; `systemctl enable` + `restart`; step 5 health check with the rolled-to sha12. Print "mark <old>'s newest deploy-note line 'rolled back'".

**Prevents** (each from the design's review history): a rejected rehearsal booted by a rollback (CD6-1), a double rollback landing on the failed release (CD7-1), a retry overwriting `previous` (CD7-2), a disabled unit after an abandoned restore (CD7-3), a tampered or wrong tarball (CD-17).

---

### Batch 2 — CI, backups, box setup, hub

#### 6.9 `.github/workflows/cloud-release.yml` (CI build, smoke test, publish)
**Trigger:** `workflow_dispatch` with input `ref` (default `main`). One job, `ubuntu-24.04`, `timeout-minutes: 30`, `permissions: { contents: write, checks: read }`, `concurrency: cloud-release` (no cancel). Adds 1 job to the ≤ 18 concurrent-jobs rule (CLAUDE.md) only when pressed.

Steps:
1. Checkout `ref` with `fetch-depth: 0`; `SHA=$(git rev-parse HEAD)`; refuse unless `git merge-base --is-ancestor $SHA origin/main` (only `main` commits ship).
2. Refuse unless the `gate` check-run for `$SHA` is `completed / success`: `gh api repos/$REPO/commits/$SHA/check-runs?check_name=gate --jq '.check_runs[0].conclusion'` = `success`.
3. Build the owner pages: `pnpm install --frozen-lockfile`, `VITE_SUPPORT_PHONE="${{ vars.VITE_SUPPORT_PHONE }}" pnpm --filter @pos/client build` (variable unset → empty; design decision 8).
4. Release tree: `git archive $SHA | tar -x -C rel/`; in `rel/`: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...`; copy `apps/client/dist/owner/` into `rel/apps/client/dist/owner/`; write `rel/RELEASE` with `node -e` from `$SHA` and `ls apps/cloud/src/db/migrations/*.sql` (bare names, sorted).
5. Pack **only** `apps/cloud`, `packages/domain`, `packages/events`, `node_modules`, `apps/client/dist/owner`, `RELEASE` into `cloud-<sha12>.tar.gz`; `sha256sum` it.
6. **Smoke test** (service `postgres:16` on 5433, same block as `gate.yml`'s `test-cloud`): unpack the tarball into a fresh dir; write a throw-away env file (`DATABASE_URL` to the service, 32-char test secrets, `HOST=127.0.0.1`, `PORT=3000`, `HUB_MIN_VERSION=0.0.0`); start `node --env-file=… --import tsx src/main.ts` from `apps/cloud` in the background; poll `http://127.0.0.1:3000/v1/health` up to 60 s for `status: ok` **and** `version: <sha12>`; `GET /owner/` → 200. Fail → job fails, nothing published.
7. `shellcheck apps/cloud/deploy/bin/* apps/cloud/deploy/setup.sh apps/cloud/deploy/laptop/pos-backup-pull` (Q2).
8. Publish: `gh release create cloud-<sha12> cloud-<sha12>.tar.gz --target $SHA --title "cloud <sha12>" --notes "<RELEASE migrations>"`. Refuse if the tag exists (no overwrite).
9. Write to `$GITHUB_STEP_SUMMARY`: the exact deploy command `sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash>` and the deploy-note line. (Run summaries are deleted after 90 days on public repos; the operator copies the line into the password manager — RB-2.)

Prevents: a commit that never passed the gate reaching production; a tarball that cannot boot (missing `tsx`, broken `CLIENT_DIST_DIR`, wrong native binary) being published; an overwritten release asset.

#### 6.10 `pos-cloud-dump` + `pos-cloud-dump.service` + `.timer`
**Files:** `apps/cloud/deploy/bin/pos-cloud-dump` (bash), `apps/cloud/deploy/systemd/pos-cloud-dump.service`, `apps/cloud/deploy/systemd/pos-cloud-dump.timer`.

Service: `Type=oneshot`, `User=poscloud`, `UMask=0027`, `Environment=PGSERVICEFILE=/etc/pos-cloud/pg_service.conf PGSERVICE=pos`, `ExecStart=/usr/local/bin/pos-cloud-dump`. Timer: `OnCalendar=*-*-* 22:40:00 UTC`, `Persistent=false` (a missed night is not re-run at boot inside business hours), `[Install] WantedBy=timers.target`.

Script (`set -euo pipefail`, `cd /var/backups/pos-cloud`):
1. `name=pos-$(date -u +%Y-%m-%d).age`; `tmp=$name.tmp` **in this directory** (setgid dir → group `posbackup`); `trap 'rm -f "$tmp"' EXIT`.
2. `pg_dump -Fc | age -R /etc/pos-cloud/backup.pub > "$tmp"` (pipefail: a failed `pg_dump` fails the job).
3. Size checks: `$tmp` ≥ 100 KB; and, if `latest.age` exists, ≥ half its size. Else exit 1.
4. `mv "$tmp" "$name"`; `ln -sfn "$name" latest.age`; `trap - EXIT`.
5. Retention: list `pos-*.age` newest first; delete from the 8th on, never the target of `latest.age`.
Failure leaves `latest.age` on the last good file (§6.11 notices).

#### 6.11 Laptop `pos-backup-pull` + user timer
**Files:** `apps/cloud/deploy/laptop/pos-backup-pull` (bash), `apps/cloud/deploy/laptop/pos-backup-pull.service`, `.timer` (systemd **user** units on the developer's Linux laptop, design D-6).

Config at the top of the script: `BOX=<static IP>`, `DIR=$HOME/pos-backups`, `KEY=$HOME/.ssh/posbackup_ed25519`.
1. `ssh -i "$KEY" -o BatchMode=yes posbackup@"$BOX" > "$DIR/new.tmp"` (the forced command returns `latest.age`; `ssh`, not `scp`).
2. Refuse < 100 KB → delete, `notify-send` "POS backup pull failed", exit 1.
3. `h=$(sha256sum new.tmp)`; equal to the hash in `$DIR/last.sha256` → delete `new.tmp` (box made no new dump); else rename to `pos-<laptop UTC date>.age`, write `last.sha256`, `last-new` = now.
4. `last-new` older than 2 days → `notify-send` "POS backup: no new dump for 2 days" and print it.
5. Keep the newest 30 `pos-*.age`.
Timer: `OnCalendar=*-*-* 06:00` (laptop local, after the 03:40 PKT dump), `Persistent=true`.
Box side (setup): user `posbackup`, shell `/bin/sh`, password locked, no sudo, member of group `posbackup`; `~posbackup/.ssh/authorized_keys` = one line `restrict,command="cat /var/backups/pos-cloud/latest.age" ssh-ed25519 …`.

#### 6.12 Setup script and box config
**Files:** `apps/cloud/deploy/setup.sh` (bash, run once as root on a fresh Ubuntu 24.04 box, **idempotent**: safe to re-run), `apps/cloud/deploy/systemd/pos-cloud.service`, `apps/cloud/deploy/Caddyfile`, `apps/cloud/deploy/etc/` drop-ins.

`setup.sh` steps:
1. Refuse unless Ubuntu 24.04 x86_64 and root.
2. Packages: NodeSource `22.x` → `nodejs`; refuse unless `node --version` satisfies `>=22.22.2 <23`. Caddy official apt repo → `caddy`. `postgresql-client-16`, `age`, `jq`.
3. Users/groups: system user `poscloud` (no login shell), user `posbackup` (§6.11), group `posbackup`; `poscloud` in group `posbackup`.
4. Dirs: `/opt/pos-cloud/releases` (`root:root 0755`), `/etc/pos-cloud` (`root:poscloud 0750`), `/var/backups/pos-cloud` (`2750 poscloud:posbackup`).
5. Files: `rds-global-bundle.pem` (downloaded from the AWS trust-store URL, checked non-empty and PEM), `backup.pub` (pasted at a prompt), `cloud.env` from the example with secrets generated by `openssl rand -base64 48` (only if the file does not exist), `pg_service.conf` with an empty `[pos]` stub. `DATABASE_URL` is then set with `pos-cloud-set-db` (RB-4).
6. Install `/usr/local/bin/pos-cloud-{deploy,cli,psql,set-db,dump}`, the units, `/etc/caddy/Caddyfile`.
7. `pos-cloud.service`:
   ```
   [Unit]
   Description=POS cloud
   After=network-online.target time-sync.target
   Wants=network-online.target time-sync.target
   StartLimitIntervalSec=0

   [Service]
   Type=simple
   User=poscloud
   WorkingDirectory=/opt/pos-cloud/current/apps/cloud
   EnvironmentFile=/etc/pos-cloud/cloud.env
   ExecStart=/usr/bin/node --import tsx src/main.ts
   Restart=always
   RestartSec=5
   NoNewPrivileges=true
   PrivateTmp=true
   ProtectSystem=full
   ProtectHome=true

   [Install]
   WantedBy=multi-user.target
   ```
   `systemctl daemon-reload`; **not** enabled (§3.1). `systemctl enable --now pos-cloud-dump.timer`.
8. `Caddyfile`:
   ```
   pos.linecard.co {
       header Strict-Transport-Security "max-age=31536000"
       redir / /owner/
       reverse_proxy 127.0.0.1:3000
   }
   ```
9. Drop-ins: `/etc/systemd/system/apt-daily-upgrade.timer.d/pos.conf` = `[Timer]` / `OnCalendar=` / `OnCalendar=*-*-* 22:45` / `RandomizedDelaySec=0`; `/etc/apt/apt.conf.d/52pos-reboot` = `Unattended-Upgrade::Automatic-Reboot "true";` `Unattended-Upgrade::Automatic-Reboot-Time "22:55";`; `/etc/systemd/journald.conf.d/pos.conf` = `[Journal]` / `SystemMaxUse=1G`; `/etc/ssh/sshd_config.d/50-pos.conf` = `PasswordAuthentication no`, `PermitRootLogin no` (does **not** touch `TrustedUserCAKeys` or the `ubuntu` user — browser SSH needs them).
10. Swap: if `swapon --show` is empty, create a 1 GB `/swapfile`.
11. Checks printed at the end: `timedatectl` "System clock synchronized: yes"; `systemctl show -p TimersCalendar apt-daily-upgrade.timer` has exactly one entry (22:45); `caddy validate --config /etc/caddy/Caddyfile`.

#### 6.13 H-1 — hub warns on a non-https cloud URL
**Files:** `apps/hub/src/config/cloud-url.ts` (new, pure), `apps/hub/src/lib/boot.ts`.
- `isInsecureCloudUrl(url)`: true when the scheme is not `https:` and the host is not `localhost`, in `127.0.0.0/8`, or `::1`.
- At boot, after config load: true → `app.log.warn({ cloud_base_url }, 'cloud_base_url is not https: the branch API key would travel in plaintext')`. Boot continues (a typo must not take a restaurant's hub down; cloud integration tests use `http://127.0.0.1:<port>`).
**Tests:** unit table for `isInsecureCloudUrl` (`https://pos.linecard.co` → false; `http://pos.linecard.co` → true; `http://127.0.0.1:4000`, `http://localhost:4000`, `http://[::1]:4000` → false; `ftp://x` → true). Boot test: config with `http://example.com` → boot completes and the log has the warning.

---

## §7. Cross-cutting

### 7.1 Schedule (box clock UTC)
| Job | UTC | PKT | Set by |
|---|---|---|---|
| Deploys (by hand) | 22:00–22:30 | 03:00–03:30 | RB-2 |
| Nightly dump | 22:40 | 03:40 | `pos-cloud-dump.timer` |
| OS package upgrades | 22:45 | 03:45 | apt drop-in |
| OS reboot if needed | 22:55 | 03:55 | unattended-upgrades |
| DB backup window | 23:00–23:30 | 04:00–04:30 | Lightsail (RB-4) |
| DB maintenance window | Mon 23:30–Tue 00:00 | Tue 04:30–05:00 | Lightsail (RB-4); fallback backup `22:55-23:25`, reboot `22:50` |
| Laptop pull | — | 06:00 (laptop) | user timer |

### 7.2 Security
Firewall (console): 80, 443 from anywhere; 22 from anywhere, key-only; IPv6 off. App on `127.0.0.1:3000`. DB private mode, TLS `verify-full` with the global bundle. Secrets only in `/etc/pos-cloud/` (`0640 root:poscloud`) and the password manager; the public repo and CI hold none. `seed-demo` never runnable on the box. Login limits correct only with C-1.

### 7.3 Logs and monitoring
journald only (`SystemMaxUse=1G`); Fastify logs already redact secrets. Monitoring is console setup (RB-4): uptime checker on `/v1/health` every 5 min; Lightsail alarms (instance status, CPU burst, DB free storage < 20 %, DB CPU) to one e-mail; AWS Budgets at the owner's ceiling. No agent on the box.

### 7.4 External failures
| Failure | Behaviour |
|---|---|
| DB drops connections (maintenance) | Pool logs and continues (C-6); next request reconnects. |
| DB down at boot | `migrate()` fails → exit 1 → systemd retries every 5 s, no start limit. |
| DB blackholed | Health → 503 in ~2 s; requests fail at the 5 s connect timeout. |
| GitHub down during deploy | Download fails → exit 1, nothing changed. |
| Let's Encrypt down | Caddy keeps the current certificate and retries; the uptime checker warns before expiry. |
| Laptop off | Pull runs on next wake (`Persistent=true`); 2-day warning otherwise. |

### 7.5 Env vars
`cloud.env` keys in §5. CI only: repository variable `VITE_SUPPORT_PHONE` (unset).

### 7.6 Folder layout (new)
```
apps/cloud/deploy/
  bin/            pos-cloud-deploy  pos-cloud-cli  pos-cloud-psql  pos-cloud-set-db  pos-cloud-dump
  systemd/        pos-cloud.service  pos-cloud-dump.service  pos-cloud-dump.timer
  etc/            apt-daily-upgrade.timer.d/pos.conf  52pos-reboot  journald pos.conf  sshd 50-pos.conf
  laptop/         pos-backup-pull  pos-backup-pull.service  pos-backup-pull.timer
  Caddyfile
  cloud.env.example
  setup.sh
apps/cloud/src/lib/release.ts       (C-3)
apps/hub/src/config/cloud-url.ts    (H-1)
.github/workflows/cloud-release.yml
docs/runbooks/cloud-deploy.md  cloud-restore.md  cloud-setup.md
```
This mirrors the hub's own `apps/hub/deploy/` folder.

---

## §8. Client contract
None. The owner app is unchanged; `VITE_SUPPORT_PHONE` stays empty.

## §9. Error catalogue additions
None. No new API error code. Script exit codes: `0` OK; `1` the operation failed (nothing changed, or the documented partial state of §6.8 step 5); `2` usage error (nothing changed).

---

## §10. Tests

### 10.1 Automated (in the normal gate)
| # | Test | Covers |
|---|---|---|
| T1 | `test/trust-proxy.int.test.ts` cases 1–3 | C-1 |
| T2 | `test/lib/env.test.ts`: `HOST` optional | C-2 |
| T3 | `test/lib/release.test.ts`: valid / missing / invalid | C-3 |
| T4 | `health.int.test.ts` reports `deps.release` | C-3 |
| T5 | `test/db/pool-resilience.int.test.ts` cases 1–4 | C-6 |
| T6 | hub `cloud-url.test.ts` table + boot warning test | H-1 |

### 10.2 CI release workflow (when pressed)
| # | Check | Covers |
|---|---|---|
| R1 | gate-green and on-`main` refusal | §6.9 steps 1–2 |
| R2 | tarball smoke: boots, health `version` = sha12, `/owner/` 200 | C-3, C-7, layout |
| R3 | `shellcheck` all scripts | §6.6–§6.12 (Q2) |

### 10.3 Live checks on the box (RB-4, at setup and after the first deploy)
| # | Check | Covers |
|---|---|---|
| L1 | `setup.sh` end checks (clock, one timer entry, `caddy validate`) | §6.12 |
| L2 | `pos-cloud-set-db` with a wrong password → exit 1, files unchanged; right one → switched | §6.7 |
| L3 | First deploy OK; `curl https://pos.linecard.co/v1/health` → sha12; `curl http://<IP>:3000` from outside times out | §6.8, C-2 |
| L4 | Retry the same release → links unchanged; `--rollback` with no `previous` → refused | §6.8 |
| L5 | `pos-cloud-cli issue-registration-code …` prints `DB host:`; `pos-cloud-cli seed-demo` refused | §6.6 |
| L6 | Dump started by hand → `latest.age` ≥ 100 KB, `0640 poscloud:posbackup`; laptop pull once, decrypt with the private key, `pg_restore --list` OK | §6.10, §6.11 |
| L7 | Owner emergency sheet end to end (console Reboot → health OK) | design §10.2 |
| L8 | Restore drill (design §8.3) before go-live | RB-3 |
| L9 | QA-kit hub provisioned against `https://pos.linecard.co`; config arrives within 60 s | H-1, design §11 |

### 10.4 Acceptance (design item → test)
| Design item | Test / check |
|---|---|
| C-1 trustProxy | T1 |
| C-2 listen host | T2, L3 |
| C-3 release in health | T3, T4, R2, L3 |
| C-5 env example | read by `setup.sh` (L1) |
| C-6 pool | T5 |
| C-7 tsx | R2 |
| C-9 wrappers | L5 |
| C-10 deploy / set-db | L2, L3, L4 |
| Dump + pull | L6 |
| Box config | L1, L7 |
| H-1 | T6, L9 |
| Restore rule (§3.4, §3.5) | L8 |
| F-1…F-7, R40, R-2 | task 0 diff review |
| RB-1…RB-4 | task 14 review; used in L1–L9 |

---

## §11. Build order (one task per commit, TDD; batches of ~5)
| # | Task | Section | Files |
|---|---|---|---|
| 0 | Spec bumps: Foundation v1.20 (F-1–F-7, changelog, "Changed by" markers), README R40 + R1 pointer, CLAUDE.md R-2, 00 HPA bump (H-1). Text only. | §4.3 | `docs/specs/*`, `CLAUDE.md` |
| 1 | C-2 `HOST` env + listen | §6.1 | `env.ts`, `main.ts`, T2 |
| 2 | C-1 `trustProxy` | §6.1 | `server.ts`, T1 |
| 3 | C-3 `RELEASE` reader + health version | §6.2 | `lib/release.ts`, `main.ts`, `server.ts`, `health/routes.ts`, `test-cloud.ts`, T3, T4 |
| 4 | C-6 pool settings, migration pool, health query timeout | §6.3 | `db/client.ts`, `db/migrate.ts`, `main.ts`, `health/routes.ts`, T5 (1, 3, 4) |
| 5 | C-6 `release(error)` at the 8 sites | §6.3 | the 8 files, T5 (2) |
| 6 | C-7 `tsx` → `dependencies`, lockfile | §6.4 | `apps/cloud/package.json`, `pnpm-lock.yaml` |
| 7 | H-1 hub warning | §6.13 | `config/cloud-url.ts`, `lib/boot.ts`, T6 |
| 8 | C-5 + box config files (unit, Caddyfile, drop-ins) | §6.5, §6.12 | `apps/cloud/deploy/{cloud.env.example,systemd,etc,Caddyfile}` |
| 9 | Wrappers `pos-cloud-cli`, `pos-cloud-psql`, `pos-cloud-set-db` | §6.6, §6.7 | `deploy/bin/` |
| 10 | `pos-cloud-deploy` | §6.8 | `deploy/bin/` |
| 11 | `pos-cloud-dump` + units; laptop pull + units | §6.10, §6.11 | `deploy/bin/`, `deploy/systemd/`, `deploy/laptop/` |
| 12 | `setup.sh` | §6.12 | `deploy/setup.sh` |
| 13 | `cloud-release.yml` (+ `shellcheck`) | §6.9 | `.github/workflows/cloud-release.yml` |
| 14 | Runbooks RB-1 update, RB-2, RB-3, RB-4 (content from design §3.4a, §3.6, §7, §8, §10.2, §14) | §1.2 | `docs/runbooks/*` |
| 15 | First release from CI (press the button) → R1–R3 green | §10.2 | — |
| 16 | Live setup and checks L1–L9 (developer, by hand, in the window) | §10.3 | — |

Tasks 0–14 are repo changes (gate green per PR). Tasks 15–16 are operations and need the owner's AWS account and Namecheap access.

---

## §12. Definition of Done, checklist, questions

### 12.1 Definition of Done
- T1–T6 pass in the gate; R1–R3 green on a real release; L1–L9 done on the box, with dates and times written into RB-4.
- `curl https://pos.linecard.co/v1/health` → `{ status: ok, version: <sha12>, db: ok }`; the QA-kit hub is provisioned and syncing config.
- Foundation v1.20, README R40, CLAUDE.md and 00 HPA bumped (task 0) and approved.
- RB-1–RB-4 merged; the password-manager deploy note has its first line; the owner holds the emergency sheet.
- Nothing secret in git, in a GitHub release or in a run log.

### 12.2 Checklist (item → task)
| Item | Task |
|---|---|
| F-1–F-7, R40, R-2, H-1 text | 0 |
| C-1 | 2 |
| C-2 | 1 |
| C-3 | 3 |
| C-5 | 8 |
| C-6 | 4, 5 |
| C-7 | 6 |
| C-9 | 9 |
| C-10 | 9 (set-db), 10 (deploy) |
| Dump, pull | 11 |
| Setup, box config | 8, 12 |
| CI | 13 |
| H-1 | 7 |
| RB-1–RB-4 | 14 |

### 12.3 Open questions
| # | Question | Status |
|---|---|---|
| Q1 | Build C-4 graceful SIGTERM? | **Closed (owner, 2026-12-16): no** — deferred (§12.4). |
| Q2 | `shellcheck` + live runs instead of a shell test framework? | **Closed: yes.** |
| Q3 | `--data-migration` flag vs a marker in `RELEASE`? | **Closed: flag.** |
| Q4 | Laptop pull at 06:00 PKT — fine, or another time? | Default 06:00 (after the 03:40 dump, before the working day). |

### 12.4 Deferred until needed
| Item | Why not now | Revisit when |
|---|---|---|
| C-4 graceful SIGTERM | Clients retry; POSTs idempotent; no observed failure | Requests cut by restarts show up in logs or support |
| Infrastructure-as-code for Lightsail | One box; console steps in RB-4 | A second environment or box |
| Shell test framework (bats) | ~6 scripts; `shellcheck` + live runs | Scripts grow or change often |
| Working `HUB_MIN_VERSION` | Hubs report `0.0.0`; three hubs upgraded by hand | Hubs at many restaurants |
| Node 24 | Separate work (design N-1) | Before 2027-04-30 |
