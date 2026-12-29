# 09 Cloud Deploy — Module Spec v0.13 (READY, with 12r; the riders' mailbox)

| | |
|---|---|
| Doc | Module spec (Module mode, 12 sections), v0.13 = v0.12 + row Y-1 of 12r (changelog). **v0.12 — APPROVED** (owner, 2026-12-16 05:17 PKT: "abhi start karty deploy wala kam"); hostile runs 1–11 folded in (§12.5–§12.15); run 11 verdict **APPROVE** (0 Blocker / Major / Minor). Plan: `docs/plans/09-plan.md`. |
| Source | Approved design `docs/design/deploy/cloud-deploy-design.md` **v1.7** (owner, 2026-12-16; PR #716, merge `19eba56`), after 16 hostile runs (`docs/reviews/cloud-deploy-design_hostile_run{1..16}.md`). Where this spec and the design differ, this spec wins and says why. |
| Depends on | Foundation v1.19; 00 Hub Platform & Access v1.19; 01a v2.18 (`restore-bump`, `config_version`); 01b v1.19 (owner auth); 07 v0.9.10 (owner pages). All built on `main` at `19eba56`. |
| Blocks | Going live with the cloud (the pilot's real production cloud). |
| Rigor | T2 (CLAUDE.md). |
| Inherits | Shared Standards of Foundation v1.19 §6 (envelope, errors, cloud HTTP conventions, test conventions). Nothing here redefines them. |

### Changelog

| Version | Change |
|---|---|
| v0.13 | READY (2026-12-30, with 12r, approved by the owner 2026-12-29; 12r phase 7), ⚠️ Changed by 12r v0.10 §4.3 (row Y-1). The cloud gets the module `rider-relay` (`apps/cloud/src/modules/rider-relay/`): two POST routes, `/v1/rider-relay/phone` (credential kind `relay-token`, foundation §3.4) and `/v1/rider-relay/hub` (branch key). **It has no table, no file and no env var**: the mailbox is in the memory of the one process, so (a) a deploy or a restart empties it by design; phones and hubs ask again by themselves, nothing is lost and no step is needed; (b) it holds only with one instance, as D57. Its routes log at `warn`, so no line per call. The hub calls it as its third outbound worker, beside config poll and owner push. **Order of a release that changes the relay: cloud first, then the hubs.** |
| v0.12 | Hostile run 10 (`docs/reviews/09_Cloud_Deploy_v0.11_hostile_run10.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 2 Minor / 1 Nit): all fixed (§12.14). Laptop DB role; drill counts taken on the box at dump time; exit-status rule; escaped table pipes. |
| v0.11 | Hostile run 9 (`docs/reviews/09_Cloud_Deploy_v0.10_hostile_run9.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 2 Minor / 1 Nit): all fixed (§12.13). Full-read dump check (`pg_restore -f /dev/null`, S10); named laptop drill DB `posdrill`; laptop packages (`age`, PostgreSQL 16+ client and server); S9 names design §8.1; §7.2 split. |
| v0.10 | Hostile run 8 (`docs/reviews/09_Cloud_Deploy_v0.9_hostile_run8.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 1 Minor / 2 Nit): all fixed (§12.12). One laptop decryption rule (§7.2) for L6, L8, the monthly check and the dump restore; no password-manager copy of the two app secrets; host key checked before `scp`. |
| v0.9 | Hostile run 7 (`docs/reviews/09_Cloud_Deploy_v0.8_hostile_run7.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 3 Minor / 3 Nit): all fixed (§12.11). Rebuild keeps setup's new secrets (S9 reversed: owners only refresh once; nothing to keep in sync after a rotation); ShellCheck-clean `if` form; laptop-dump cleanup incl. the key file; `--single-transaction`; note wording; no-match path in the live branch. |
| v0.8 | Hostile run 6 (`docs/reviews/09_Cloud_Deploy_v0.7_hostile_run6.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 2 Minor / 5 Nit): all fixed (§12.10). Every printed note line is written; live-DB R matched by migration; laptop-dump restore path; secrets restored from the password manager on a rebuild; host-key order; compare before cleanup. |
| v0.7 | Hostile run 5 (`docs/reviews/09_Cloud_Deploy_v0.6_hostile_run5.md`, APPROVE WITH FIXES, 0 Blocker / 1 Major / 1 Minor / 2 Nit): all fixed (§12.9). Rebuild written as two branches (live DB / restored DB with R, `--no-start`, `restore-bump`); laptop host-key step; `cd "$DIR"`; `diff -rq` skipped without an old `current`. |
| v0.6 | Hostile run 4 (`docs/reviews/09_Cloud_Deploy_v0.5_hostile_run4.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 1 Minor / 4 Nit): all fixed (§12.8). Rebuild moves the static IP before setup and runs the TLS check (S8); TLS check expects 302; `flock` fd form; laptop unit text and install; wording. |
| v0.5 | Hostile run 3 (`docs/reviews/09_Cloud_Deploy_v0.4_hostile_run3.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 3 Minor / 3 Nit; 3 run-2 items PARTIAL): all fixed (§12.7). A record before setup + TLS check before the first deploy; `install -D` for drop-in folders; temp release folder cleaned on every exit; scripts committed executable; one deploy-note source. |
| v0.4 | Hostile run 2 (`docs/reviews/09_Cloud_Deploy_v0.3_hostile_run2.md`, APPROVE WITH FIXES, 0 Blocker / 0 Major / 4 Minor / 8 Nit): all 12 fixed (§12.6). F-8 also replaces the `no-transaction` line; `shellcheck` grows per task; deploy-note line printed before the health check; DB-newer-than-release guard; exact `etc/` paths and modes; labels and counts. |
| v0.3 | Hostile run 1 (`docs/reviews/09_Cloud_Deploy_v0.2_hostile_run1.md`, APPROVE WITH FIXES, 0 Blocker / 6 Major / 11 Minor / 7 Nit): all 24 fixed (§12.5). Highlights: F-8/F-9 (foundation §6.8 said cloud migrations never run at boot), bootstrap and script-update path, first-deploy guard, fast deterministic pool tests with a failing-first test for `release(error)`, laptop pull failure path, H-1 in both hub phases, fixed DB names, `-- data-migration` marker, rollback guard. |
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
| Spec text | Foundation **F-1–F-9** (bump to v1.20), README **R40**, CLAUDE.md **R-2**, 00 HPA bump to **v1.20** for H-1 |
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
| S2 | `RELEASE` = "commit SHA + list of migration files" | **JSON**: `{ "commit": "<40 hex>", "sha12": "<12 hex>", "migrations": ["0001_platform.sql", …] }`. | One format, read by the deploy script (with `jq`, installed by setup step 2, run as root) and by the app (`JSON.parse`); no line-format ambiguity. |
| S3 | C-1 `trustProxy: 'loopback'` | Same, set **only when `env.HOST` is a loopback address** (`127.0.0.1` / `::1`). Tests and local dev (`HOST` unset → `0.0.0.0`) keep `trustProxy` off. | With the app reachable directly (dev), trusting forwarded headers would let a client pick its own IP; behind Caddy on loopback it is required. Ties the two settings so they cannot disagree. |
| S4 | H-1: warning "at setup entry and boot" | **Boot warning only** (hub log, `warn`) + an RB-4 installer check. | The hub's `/setup` page never takes the URL (the installer writes it into `/etc/pos-hub/config.json`; `setup/page.ts` asks only for the registration code). A setup-page message would need new UI text in two languages for a value the page does not show. |
| S5 | Dump script at `/opt/pos-cloud/bin/pos-cloud-dump` (design §8.2) | `/usr/local/bin/pos-cloud-dump`, like the other wrappers. | One place for every box command; setup installs them all together. |
| S6 | Data-rewriting migrations known from "the release notes" | A migration that rewrites or deletes existing rows has **first line exactly `-- data-migration`** (rule for the PR author; `migrate.ts` treats it as an ordinary SQL comment, and the checksum covers it like any byte); CI prints it in the summary and release notes; `pos-cloud-deploy` refuses to continue without `--data-migration` when the release contains a new marked file. | Gives the operator flag (Q3) a source, and a forgotten flag is caught by the script instead of by memory. |
| S7 | DB master user and database name not fixed | **`dbmasteruser`** and database **`pos`**, for every DB created by setup, restore, resize or rebuild. | `pos-cloud-set-db` keeps them from the existing URL; they must be known before the first DB exists. |
| S8 | Rebuild (design §8.4): static IP moved to the new instance after setup | **Static IP moved before `setup.sh`**, then the §6.12 TLS check before `enable --now`. | A new box has no certificate; Caddy asks Let's Encrypt as soon as it starts and backs off for up to a day after failures. The old box is broken when a rebuild happens, so moving the IP early costs nothing. |
| S9 | Rebuild step "env file" (design §8.4): reuse the old env values | **Keep the new `JWT_SECRET` / `REFRESH_TOKEN_SECRET` that setup generates**; only `DATABASE_URL` is set (by `pos-cloud-set-db`). | Hubs use branch API keys (hashes in the DB), not these secrets. Owner access tokens signed with the old `JWT_SECRET` get 401 and the owner app refreshes once: refresh tokens are found by SHA-256 (`owner-auth/service.ts:361`); `REFRESH_TOKEN_SECRET` derives the successor token on each refresh (`:374`), and a new secret only matters for a replay inside the 30 s grace window. **The password manager keeps no copy of these two secrets** (nothing would ever read it); it keeps the DB master password, the `age` private key, the SSH keys and the AWS root login (design §6.1 and §8.1 "`cloud.env` (copy in the password manager)" otherwise unchanged; that copy is dropped). So no copy has to be kept in sync with a rotation (design §6.2), and a later rebuild cannot bring back a leaked secret. |
| S10 | Dump checks with `pg_restore --list` (design §8.2, §14) | **`age -d …` piped into `pg_restore -f /dev/null`** (full read, no file written), run with `set -o pipefail`; both exit codes 0 = OK. | `--list` reads only the header and table of contents: a truncated dump passes, and on a good dump `age` dies of SIGPIPE (141), so `pipefail` reports a false failure. Tested in hostile run 9 (good `0 0`, truncated `1 1`). |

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

                 deploy X --no-start (X ≠ current)    deploy X --unpack-only
 current=A ────────────────────────────► current=X     current, previous unchanged
 previous=?                               previous=∅   (folder only, for a rehearsal)

 deploy X --no-start with X = current → links unchanged (same as a retry)
 --rollback when the DB has a migration newer than previous's RELEASE → REFUSE (§6.8)
```

Unit state: setup **installs** `pos-cloud.service` but never enables it. Every normal deploy runs `systemctl enable` then `restart`. `--no-start` and `--unpack-only` do neither. A restore or resize starts with `systemctl disable --now` and ends with `systemctl enable --now`.

### 3.2 Cleanup rule
After a deploy, keep the newest 3 folders in `releases/` (by folder mtime = unpack time), and never delete the folders `current` or `previous` point to. A folder's `<sha12>.sha256` file is deleted with it.

### 3.3 The deploy note (outside the box)
A password-manager note, one line per deploy (a re-deploy adds a new line):
`<sha12> <sha256> <last migration name> <UTC date>`; a line may end with ` rolled back`. Marks belong to their own line. Written by the operator (RB-2, RB-3, RB-4), never by a script (the box holds no access to the password manager). **Every deploy-note line `pos-cloud-deploy` prints goes into the note** (RB-2, RB-3, and RB-4 for the first deploy), including the one printed by a `--no-start` switch during a restore or rebuild; otherwise a later "newest unmarked line" could name a release the restore undid.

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
- `CloudDeps` gains **`release: string`** (C-3). `createTestCloud` passes `'0.0.0'` and gains `o.env?: Partial<Record<string, string>>` merged into the `loadCloudEnv` input (T1 uses `{ HOST: '127.0.0.1' }`). The one direct caller of `buildCloudServer` in tests, `test/billing-settings/billing-settings.int.test.ts:133`, adds `release: '0.0.0'` (task 3).
- `createPool(url, o?: { statementTimeoutMs?: number; connectionTimeoutMs?: number })` keeps its name; defaults 10 000 / 5 000 (C-6). New **`createMigrationPool(url)`** used only by `main.ts` for `migrate()`. The options exist so tests use short values (§6.3).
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
| F-8 | Foundation §6.8 Cloud (`:1820`–`:1821`, both lines get a "Changed by 09" marker) | Line 1820 "Run as a deploy step … never on app boot" → "Run at app boot (`main.ts`), before `listen`, from a separate migration pool with no statement timeout; one process, so no advisory lock. Applied versions are kept in `schema_migrations (version, name, checksum, applied_at)`." Line 1821 → "Each file runs in a transaction. `-- migrate:no-transaction` (for `CREATE INDEX CONCURRENTLY`) is not supported yet; adding it is a spec change. A migration that rewrites or deletes rows has first line exactly `-- data-migration` (09 §1.5 S6)." Expand/contract (`:1822`) unchanged. Matches the code (`main.ts:15`), which already migrates at boot. |
| F-9 | Foundation §6.9 | Add `apps/cloud/deploy/` (bin, systemd, etc, laptop, Caddyfile, `cloud.env.example`, `setup.sh`), mirroring `apps/hub/deploy/`. |
| R40 | README | New decision row: "Cloud on Amazon Lightsail, ap-southeast-1 — Lightsail has no UAE region and R1 rules out India (owner, 2026-12-16)"; replaces R10, keeps R1; R1's "see R10" → "see R40". UAE market entry revisits hosting per market. |
| R-2 | CLAUDE.md | "Cloud database" and "Cloud hosting" rows follow F-1; one line under "Cloud sessions and CI": `cloud-release.yml` is manual, ships only `main` commits with a green `gate`, is 1 job, publishes `cloud-<sha12>` releases, and is never pressed while a lane pre-push is running. |
| H-1 | 00 HPA (v1.19 → **v1.20**) | `cloud_base_url` not `https://` (outside loopback) → warning log at boot, **in both the setup and the provisioned phase**; no setup-page message (§1.5 S4); never refuses to boot. |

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
| `<sha12>.sha256` | `/opt/pos-cloud/releases/` | `root:root 0644` | `pos-cloud-deploy` (verified hash of that release) |
| Dumps | `/var/backups/pos-cloud/pos-<UTC date>.age`, `latest.age` symlink | dir `2750 poscloud:posbackup`; files `0640 poscloud:posbackup` | `pos-cloud-dump` |

`cloud.env` keys: `DATABASE_URL` (`postgres://dbmasteruser:<pw>@<endpoint>:5432/pos?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem`, S7), `JWT_SECRET`, `REFRESH_TOKEN_SECRET`, `HOST=127.0.0.1`, `PORT=3000`, `HUB_MIN_VERSION=0.0.0`. No quotes, no comments, values alphanumeric or base64 (systemd and Node `--env-file` read them the same).

---

## §6. Commands, code changes and scripts

### 6A — the cloud code and the scripts that touch the DB or the release

#### 6.1 C-1 + C-2 — listen host and `trustProxy`
**Files:** `apps/cloud/src/lib/env.ts`, `apps/cloud/src/main.ts`, `apps/cloud/src/server.ts`.

- `CloudEnvSchema` gains `HOST: z.string().min(1).optional()`.
- `main.ts`: `app.listen({ host: env.HOST ?? '0.0.0.0', port: env.PORT })`.
- `buildCloudServer`: Fastify option `trustProxy: isLoopback(deps.env.HOST) ? 'loopback' : false`, where `isLoopback(h)` is `h === '127.0.0.1' || h === '::1'` (§1.5 S3). `deps.env.HOST` undefined → `false`.
- Prevents: behind Caddy every `request.ip` is `127.0.0.1`, so the owner-login per-IP limiter (`owner-auth/routes.ts:46, 114`) counts every owner as one client and one attacker locks all owners out.

**Tests** (`test/trust-proxy.int.test.ts`, new):
1. `HOST=127.0.0.1`: two `inject` calls from `remoteAddress: '127.0.0.1'` with `x-forwarded-for: 203.0.113.5` and `198.51.100.7` → the IP limiter counts them separately (after `IP_LIMIT` = 30 failed logins from the first IP (`owner-auth/service.ts:31`) its next try → 429 `IP_LOCKED_OUT`; the second IP still gets `LOGIN_INVALID`).
2. `HOST=127.0.0.1`, header `x-forwarded-for: 1.2.3.4, 203.0.113.5` → `request.ip` is `203.0.113.5` (right-most untrusted; spoofed left entry ignored).
3. `HOST` unset, `remoteAddress: '127.0.0.1'` with `x-forwarded-for: 203.0.113.5` → `request.ip` is `127.0.0.1` (header ignored; with `'loopback'` it would be `203.0.113.5`, so this case fails if S3 is broken).
All cases build the server with `createTestCloud({ env: { HOST: '127.0.0.1' } })` or without `env` (§4.2). Case 1 runs 31 logins through argon2id (19 MiB, t=2) — about 1–3 s on a CI runner; set `{ timeout: 30_000 }` on that test.
4. `env.test.ts`: `HOST` optional; present → kept.

#### 6.2 C-3 — health reports the release
**Files:** `apps/cloud/src/main.ts`, `apps/cloud/src/server.ts`, `apps/cloud/src/modules/health/routes.ts`, `apps/cloud/test/helpers/test-cloud.ts`.

- `main.ts` reads `RELEASE` at `fileURLToPath(new URL('../../../RELEASE', import.meta.url))` (repo/release root). Present and valid JSON with a 12-hex `sha12` → `release = sha12`. Missing → `release = 'dev'`. Present but invalid → boot fails with `invalid RELEASE file` (a broken tarball must not run silently).
- `CloudDeps.release: string`; `registerHealthRoutes` returns `version: deps.release`. `CLOUD_VERSION` constant removed.
- `createTestCloud` passes `release: '0.0.0'` → `health.int.test.ts` unchanged; `billing-settings.int.test.ts:133` adds `release: '0.0.0'` (§4.2).

**Tests:** unit test of the `RELEASE` reader (`src/lib/release.ts`, new, pure function taking the file text or `undefined`): valid → sha12; `undefined` → `'dev'`; bad JSON / bad sha12 → throws. Health test with `release: 'abcdef012345'` → `version: 'abcdef012345'`.

#### 6.3 C-6 — pool settings and broken-client handling
**Files:** `apps/cloud/src/db/client.ts`, `apps/cloud/src/db/migrate.ts` (export), `apps/cloud/src/main.ts`, `apps/cloud/src/modules/health/routes.ts`, and the 8 transaction sites below.

- `createPool(url, o)`: `new pg.Pool({ connectionString: url, max: 5, connectionTimeoutMillis: o?.connectionTimeoutMs ?? 5000, statement_timeout: o?.statementTimeoutMs ?? 10000 })` and `pool.on('error', (err) => process.stderr.write(\`pg pool error: ${err.message}\n\`))` (never rethrow).
- `createMigrationPool(url)`: `new pg.Pool({ connectionString: url, max: 1, connectionTimeoutMillis: 5000 })` + the same `'error'` listener; **no** `statement_timeout` (a long migration must not be cut off). `main.ts` uses it for `migrate()` and ends it before building the server; the server and the CLIs keep `createPool`.
- Health: `const q: pg.QueryConfig & { query_timeout: number } = { text: 'SELECT 1', query_timeout: 2000 }; await deps.pool.query(q);` (comment: `@types/pg` 8.23.1 lacks the field; pg 8.23.1 honours it). A blackholed DB answers 503 in about 2–5 s (2 s on an idle open connection, up to the 5 s connect timeout otherwise) instead of hanging.
- **`client.release(error)` on every failed transaction** (a client that failed mid-transaction is destroyed, never reused). The 8 sites: `lib/idempotency.ts:22` (`inTransaction`), `lib/idempotency.ts:64`, `cli/system-context.ts:19` (`tx`), `modules/hub-registration/service.ts:37, 92`, `modules/owner-auth/service.ts:176, 266, 357`. Pattern: keep `ROLLBACK` in a `try`; in `finally`, `client.release(failed ? errorOrTrue : undefined)`.
- Why `statement_timeout`, not a pool-wide `query_timeout`: the client-side timer returns a client still inside its transaction, and the next request commits the failed request's writes (reproduced in design review CD3-1).

**Tests** (`test/db/pool-resilience.int.test.ts`, new; Postgres on 5433; short configurable timeouts so nothing waits seconds and nothing depends on the network, AD-32):
1. After one `SELECT 1`, `pg_terminate_backend` on the pool's idle backend → the process is still alive and `GET /v1/health` → 200 on the next call.
2. Pool with `statementTimeoutMs: 200`: `inTransaction` inserting into a scratch table then `pg_sleep(1)` → rejects with Postgres code `57014`; a following `inTransaction` inserting a second row commits; the table holds **only** the second row.
3. Pool with `connectionTimeoutMs: 300` pointed at a local `net.createServer(() => {})` that accepts and never answers → health → 503 `SERVICE_UNAVAILABLE`.
4. Default `createPool`: `SHOW statement_timeout` → `10s`; `createMigrationPool`: → `0`.
5. **Fails before task 5** (TDD for `release(error)`): after `inTransaction(pool, fn)` where `fn` throws, the failed client is destroyed — `pool.totalCount` drops by one and the next `pool.connect()` reports a different `pg_backend_pid()`. Same check for `withIdempotency` (`idempotency.ts:64`), `SystemContext.tx` (`system-context.ts:19`) and `hub-registration/service.ts:37` (forced failure through its existing test hook or a bad input that throws inside the transaction). The other four inline sites are covered by review of the same pattern (task 5 lists each site with "destroyed on failure").

#### 6.4 C-7 — `tsx` is a runtime dependency
**File:** `apps/cloud/package.json`: move `tsx` (`4.23.15`, same pin) from `devDependencies` to `dependencies`; regenerate `pnpm-lock.yaml`. Proven in design review run 2: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` then installs 3 of 7 projects (~27 MB) including `tsx` and `esbuild`'s linux-x64 binary. **Test:** the CI smoke step (§6.9).

#### 6.5 C-5 — env example (C-4 left out)
- **C-4** graceful SIGTERM: **left out** (owner, Q1). Clients retry and cloud POSTs carry `Idempotency-Key`; `Restart=always` covers the rest. Listed in §12.4 Deferred.
- **C-5** `apps/cloud/deploy/cloud.env.example`: the six keys of §5 with placeholders and no secrets; `DATABASE_URL=postgres://dbmasteruser:CHANGE_ME@CHANGE_ME.rds.amazonaws.com:5432/pos?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem` (S7).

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
4. Write `/etc/pos-cloud/cloud.env.new` = current `cloud.env` with only the `DATABASE_URL=` line replaced by `postgres://<user>:<password>@<endpoint>:5432/<db>?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem` (user `dbmasteruser`, database `pos`, S7). Created with `install -m 0640 -o root -g poscloud /dev/null <file>` before writing.
5. Write `/etc/pos-cloud/pg_service.conf.new` = current file with the `[pos]` section replaced (host, port 5432, `dbname=pos`, `user=dbmasteruser`, password, `sslmode=verify-full`, `sslrootcert`), other sections kept; same `install` mode.
6. Test: `sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf.new PGSERVICE=pos psql -tAc 'select 1'` → `1`; and `sudo -u poscloud test -r /etc/pos-cloud/cloud.env.new`. Either fails → exit 1, nothing renamed.
7. `mv cloud.env.new cloud.env` then `mv pg_service.conf.new pg_service.conf` (two renames; a crash between them is fixed by running the script again). Print "DB switched to <endpoint>; start the service only after the steps in your runbook."

#### 6.8 `pos-cloud-deploy` (C-10)
**File:** `apps/cloud/deploy/bin/pos-cloud-deploy` (bash, `set -euo pipefail`), run as root via sudo. Lock: `exec 9>/run/pos-cloud-deploy.lock; flock -n 9 || { echo "another deploy is running" >&2; exit 1; }` at the top (fd form; `flock -n <file>` without a command fails with exit 64).

Usage: `pos-cloud-deploy cloud-<sha12> --sha256 <hash> [--no-start | --unpack-only] [--data-migration [--snapshot-taken]]` and `pos-cloud-deploy --rollback`. `<sha12>` must match `^[0-9a-f]{12}$` and `<hash>` `^[0-9a-f]{64}$`, else exit 2. The lock refusal (`flock -n` busy) → exit 1 "another deploy is running".

**Normal / `--no-start` / `--unpack-only`:**
1. If `releases/<sha12>/` already exists: `--sha256` must equal `releases/<sha12>.sha256` (written when it was first verified), else exit 1; no download, no untar (SP-12). A folder without its `.sha256` file → exit 1 "incomplete release folder: remove /opt/pos-cloud/releases/<sha12> and re-run" (cannot happen with step 4's order; kept as a guard). Otherwise download `https://github.com/arsiihere/pos/releases/download/cloud-<sha12>/cloud-<sha12>.tar.gz` to a temp dir, compute SHA-256 (must equal `--sha256`), untar with `--no-same-owner` into a temp dir, check `RELEASE.sha12` = `<sha12>`, and write the verified hash to `releases/<sha12>.sha256` when the tree is moved in (step 4). Any mismatch → exit 1, nothing changed.
2. (Not with `--unpack-only`.) Compute the PITR time = UTC now rounded down to 5 min. **Retry** (`current` already → `<sha12>`): reuse the PITR time from the newest journal line for this sha12 if one exists (`journalctl -t pos-cloud-deploy`), else print "retry: use the PITR time of the first run" and continue. List migrations in `RELEASE` not in the DB: `pos-cloud-psql -tAc "select to_regclass('public.schema_migrations') is not null"`; `t` → `select name from schema_migrations`; `f` (first deploy, empty DB) → the DB list is empty and the script prints "empty database: all N migrations are new". Any `pos-cloud-psql` failure here → exit 1 "cannot reach the database" (nothing changed). **DB newer than release:** a DB migration name not in `RELEASE.migrations` → exit 1 "database has migrations this release does not know: deploy a newer release" (the app would crash-loop on `MigrationUnknownVersionError`). Print both lists. `logger -t pos-cloud-deploy "<deploy|retry> <new> from <old> sha256 <hash> pitr <time>"`.
3. (Not with `--unpack-only`, not on a retry.) If any **new** migration file has first line exactly `-- data-migration` (S6): without `--data-migration` → exit 1 "this release rewrites data: re-run with --data-migration"; with `--data-migration` but without `--snapshot-taken` → exit 1 "take a manual DB snapshot named pre-<sha12>, then re-run with --data-migration --snapshot-taken"; with both → continue. Plain additive migrations rely on PITR. The flags combine with `--no-start`; they are ignored with `--unpack-only`.
4. For a freshly untarred tree: `chown -R root:root` it in the temp dir (on the same filesystem, `/opt/pos-cloud/.tmp-<sha12>`; step 1 starts with `rm -rf` of that folder and sets `trap 'rm -rf /opt/pos-cloud/.tmp-<sha12> <download dir>' EXIT`, so a refusal at step 2 or 3, the normal first run of a data-migration release, or an error exit or `TERM`/`HUP` leaves nothing behind; after `SIGKILL` or power loss the folder may remain, and the next run's `rm -rf` removes it), write `releases/<sha12>.sha256` **first**, then `mv` the tree to `releases/<sha12>/` (one rename, so a crash leaves either no folder or a complete one with its hash). `--unpack-only` stops here.
   Links: retry, or `--no-start` with `<sha12>` = `current` → unchanged. Otherwise `--no-start` → `current` = new, `previous` removed (`logger … "no-start <new> from <old>"`); normal → `previous` = old `current` (if any), `current` = new. Each link replaced with `ln -sfn`. **Right after the links change, print the deploy-note line** `<sha12> <hash> <last migration> <UTC date>` (the restore's choice of R, §3.4, needs it even if the health check then fails).
   Normal only: `systemctl enable pos-cloud` then `systemctl restart pos-cloud`.
5. Normal only: poll `curl --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/v1/health` (tests this box's Caddy and certificate whatever DNS says) every 2 s up to 60 s; `version` must equal `<sha12>` → print `OK`; else print `FAILED` and the last 30 journal lines of `pos-cloud`; exit 1 (links stay; the deploy-note line printed above **still goes into the note**, and the FAILED text says so; the operator decides: retry, rollback or restore — RB-2).
6. First the compare, then cleanup (cleanup may delete the old `current` after a `--no-start` switch, which leaves no `previous`): if there was an old `current` (not on a first deploy or a rebuild; then the compare is skipped) and `apps/cloud/deploy/` differs between it and the new release (`diff -rq`; exit 1 = differs, handled and not fatal under `set -e`; exit 2 → print a warning and go on), print "box scripts changed: run sudo /opt/pos-cloud/current/apps/cloud/deploy/setup.sh" (§6.12). Then cleanup (§3.2).

**`--rollback`:** `previous` must exist, else exit 1 "no previous release; nothing changed". The DB's last migration (`pos-cloud-psql -tAc 'select name from schema_migrations order by version desc limit 1'`; psql failure → exit 1 "cannot reach the database") must equal the last entry of `/opt/pos-cloud/previous/RELEASE` `.migrations`, else exit 1 "new migrations since <previous>: use RB-3 (restore) or roll forward" (a rollback across a migration would crash-loop on `MigrationUnknownVersionError`). `current` = `previous`; remove `previous`; `logger … "rollback <new> from <old>"`; `systemctl enable` + `restart`; step 5 health check with the rolled-to sha12. Print "mark <old>'s newest deploy-note line 'rolled back'".

**Prevents** (each from the design's review history): a rejected rehearsal booted by a rollback (CD6-1), a double rollback landing on the failed release (CD7-1), a retry overwriting `previous` (CD7-2), a disabled unit after an abandoned restore (CD7-3), a tampered or wrong tarball (CD-17).

---

### 6B — CI, backups, box setup, hub

#### 6.9 `.github/workflows/cloud-release.yml` (CI build, smoke test, publish)
**Trigger:** `workflow_dispatch` with input `ref` (default `main`). One job, `ubuntu-24.04`, `timeout-minutes: 30`, `permissions: { contents: write, checks: read }`, `concurrency: cloud-release` (no cancel), `env: GH_TOKEN: ${{ github.token }}`. Setup steps as in `gate.yml`: `actions/checkout@v7`, `pnpm/action-setup@v6`, `actions/setup-node@v7` (node 22, pnpm cache). Adds 1 job to the ≤ 18 concurrent-jobs rule (CLAUDE.md) only when pressed.

Steps:
1. Checkout `ref` with `fetch-depth: 0`; `SHA=$(git rev-parse HEAD)`; refuse unless `git merge-base --is-ancestor $SHA origin/main` (only `main` commits ship).
2. Refuse unless the `gate` check-run for `$SHA` is `completed / success`: `gh api "repos/$REPO/commits/$SHA/check-runs?check_name=gate" --jq '.check_runs[0].conclusion'` = `success`. Refuse if `gh release view cloud-<sha12>` succeeds or the tag `cloud-<sha12>` exists (`git ls-remote --tags origin cloud-<sha12>` non-empty): no overwrite.
3. Build the owner pages: `pnpm install --frozen-lockfile`, `VITE_SUPPORT_PHONE="${{ vars.VITE_SUPPORT_PHONE }}" pnpm --filter @pos/client build` (variable unset → empty; design decision 8).
4. Release tree: `git archive $SHA | tar -x -C rel/`; in `rel/`: `pnpm install --frozen-lockfile --prod --filter @pos/cloud...`; copy `apps/client/dist/owner/` into `rel/apps/client/dist/owner/`; write `rel/RELEASE` with `node -e` from `$SHA` and `ls apps/cloud/src/db/migrations/*.sql` (bare names, sorted). List the migration files whose first line is exactly `-- data-migration` (S6).
5. Pack **only** `apps/cloud`, `packages/domain`, `packages/events`, `node_modules`, `apps/client/dist/owner`, `RELEASE` into `cloud-<sha12>.tar.gz`; `sha256sum` it.
6. **Smoke test** (service `postgres:16` on 5433, same block as `gate.yml`'s `test-cloud`): unpack the tarball into `$RUNNER_TEMP/smoke` (outside the checkout, so nothing resolves from it); write a throw-away env file (`DATABASE_URL` to the service, 32-char test secrets, `HOST=127.0.0.1`, `PORT=3000`, `HUB_MIN_VERSION=0.0.0`); start `node --env-file=… --import tsx src/main.ts` from `apps/cloud` in the background; poll `http://127.0.0.1:3000/v1/health` up to 60 s for `status: ok` **and** `version: <sha12>`; `GET /owner/` → 200. Fail → job fails, nothing published.
7. `shellcheck apps/cloud/deploy/bin/* apps/cloud/deploy/setup.sh apps/cloud/deploy/laptop/pos-backup-pull` (Q2; ShellCheck is preinstalled on `ubuntu-24.04` runners). A `shellcheck` step is **also added to `gate.yml`'s existing `checks` job** (no new job), so script PRs are checked before merge (SP-13). It grows with the build order, because ShellCheck exits 2 on a missing file: task 9 adds `shellcheck apps/cloud/deploy/bin/*`; task 11 appends `apps/cloud/deploy/laptop/pos-backup-pull`; task 12 appends `apps/cloud/deploy/setup.sh`. The release workflow (task 13) runs the full command.
8. Publish: `gh release create cloud-<sha12> cloud-<sha12>.tar.gz --target $SHA --title "cloud <sha12>" --notes "<RELEASE migrations; DATA MIGRATION lines if any>"`.
9. Write to `$GITHUB_STEP_SUMMARY`: the exact deploy command `sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash>` (with `--data-migration` added and a "DATA MIGRATION: take a snapshot first" line when step 4 found a marked file). **No deploy-note line here:** only `pos-cloud-deploy` prints it (§6.8 step 4), because only the box knows the deploy time and whether the links changed.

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

Config at the top of the script: `BOX=<static IP>`, `DIR=$HOME/pos-backups`, `KEY=$HOME/.ssh/posbackup_ed25519`. `set -uo pipefail` (**not** `-e`: every failure goes through `fail()`). First line of work: `if ! mkdir -p "$DIR" || ! cd "$DIR"; then notify-send "POS backup pull failed: cannot use $DIR"; exit 1; fi` (this form passes ShellCheck; `a && b || c` triggers SC2015) (before `fail()` can be used, since `fail()` works inside `$DIR`) (steps 3–5 use names relative to it; a user unit starts in `$HOME`).
- `fail <reason>`: delete `new.tmp`, `notify-send "POS backup pull failed: <reason>"`, run the 2-day check (step 4), exit 1.
1. `ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 posbackup@"$BOX" > "$DIR/new.tmp"` (the forced command returns `latest.age`; `ssh`, not `scp`); non-zero → `fail "cannot reach the box (down, IP changed, or host key changed after a rebuild)"`.
2. Under 100 KB → `fail "file too small"`.
3. `h=$(sha256sum new.tmp)`; equal to the hash in `$DIR/last.sha256` → delete `new.tmp` (box made no new dump); else rename to `pos-<laptop UTC date>.age`, write `last.sha256`, write `last-new` = now.
4. `last-new` missing or older than 2 days → `notify-send "POS backup: no new dump for 2 days"` and print it.
5. Keep the newest 30 `pos-*.age`.
`notify-send` from a user unit needs the desktop session's `DBUS_SESSION_BUS_ADDRESS`; most desktops import it into the systemd user environment, and RB-4 tests one forced failure (wrong IP) and sees the notification.
Service `pos-backup-pull.service`: `[Unit] Description=POS backup pull` / `[Service] Type=oneshot` / `ExecStart=%h/.local/bin/pos-backup-pull`. Timer `pos-backup-pull.timer`: `[Timer] OnCalendar=*-*-* 06:00` (laptop local, after the 03:40 PKT dump) / `Persistent=true` / `[Install] WantedBy=timers.target`.
Install on the laptop (RB-4): packages `age`, `openssh-client`, `libnotify-bin`, and PostgreSQL **16 or newer** client and server (`pg_restore` must be at least as new as the box's `pg_dump` 16, archive version 1.15; for Ubuntu 22.04, whose own packages are 14, use the PGDG apt repo `postgresql-16`); check `pg_lsclusters`: a 16+ cluster must be online on port 5432; if an older cluster holds 5432 (16 then often lands on 5433), set `export PGCLUSTER=16/main` for the `createuser` line and the whole drill; once, `sudo -u postgres createuser --createdb "$USER"` (a fresh server has only the `postgres` role; `CREATEDB` is enough for the drill); copy the script to `~/.local/bin/pos-backup-pull` (mode 0755) and set `BOX=` there to the static IP (the only edit; on a lost static IP, RB-3 says to edit it again); copy both units to `~/.config/systemd/user/`; `ssh-keygen -t ed25519 -N '' -f ~/.ssh/posbackup_ed25519` and paste the `.pub` at setup's prompt; add the box's host key once: on the box (browser SSH) `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`, on the laptop `ssh-keyscan -t ed25519 <static IP> > /tmp/k && ssh-keygen -lf /tmp/k`; fingerprints equal → `cat /tmp/k >> ~/.ssh/known_hosts` (`BatchMode=yes` never asks, so without this every pull fails). After a rebuild the key changes: run `ssh-keygen -R <old IP>` **first** (it removes every line for that host, so after the append it would remove the new one too), update `BOX=` if the IP changed, then repeat the fingerprint step and run one pull by hand; `systemctl --user daemon-reload && systemctl --user enable --now pos-backup-pull.timer`.
Box side (setup): user `posbackup`, shell `/bin/sh`, password locked, no sudo, primary group `posbackup`; `~posbackup/.ssh` `0700`, `authorized_keys` `0600 posbackup` = one line `restrict,command="cat /var/backups/pos-cloud/latest.age" ssh-ed25519 …` (laptop public key pasted at a setup prompt).

#### 6.12 Setup script and box config
**Executable bit:** every script under `apps/cloud/deploy/bin/`, `setup.sh` and `laptop/pos-backup-pull` is committed with mode `100755` (`git update-index --chmod=+x`), so `git archive` keeps it; RB-4's `sudo <tmp>/…/setup.sh` relies on it.

**Files:** `apps/cloud/deploy/setup.sh` (bash, `set -euo pipefail`, run as root on Ubuntu 24.04, **idempotent**: safe to re-run; installs everything from its own directory `SRC=$(dirname "$(readlink -f "$0")")`), `apps/cloud/deploy/systemd/pos-cloud.service`, `apps/cloud/deploy/Caddyfile`, `apps/cloud/deploy/etc/` drop-ins.

**How it reaches the box (SP-2):**
- *First time* (RB-4): **first** attach the static IP and set the Namecheap A record `pos` → it, and wait until `dig +short pos.linecard.co` shows it (Caddy starts asking Let's Encrypt the moment setup reloads it, and backs off for minutes to hours after failures). Then on the box, `curl -fLO` the release asset, `echo "<hash>  cloud-<sha12>.tar.gz" | sha256sum -c`, `tar -x --no-same-owner` into a temp dir, then `sudo <tmp>/apps/cloud/deploy/setup.sh`. Order after that: create the Lightsail DB (`dbmasteruser` / `pos`, S7) → `sudo pos-cloud-set-db <endpoint>` → TLS check `curl -sS -o /dev/null -w '%{http_code}\n' --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/` prints `302` (Caddy's `redir / /owner/` answers without the app; a handshake error means no certificate yet: `sudo systemctl restart caddy`, wait a minute, check again) → first deploy of the same release.
- *Rebuild* (RB-3): detach the static IP from the old instance and attach it to the new one, so the A record and the laptop's `BOX` stay valid; DNS changes only if the static IP itself is lost, and then the A record step above comes first again. **Order (S8), shared start:** create the new instance → move the static IP to it → bootstrap `setup.sh` exactly as in *First time*, from the release on the deploy note's newest unmarked line (tarball from its GitHub release, hash from the note; it only installs box files) → then one of two branches (setup's new secrets are kept, S9):
  - **Live DB answers** (the old DB is fine, only the box died): `sudo pos-cloud-set-db <live endpoint>` → R by §3.4 steps 2–3 (the DB's last migration against the newest unmarked note line with that migration; `sudo pos-cloud-psql -tAc 'select name from schema_migrations order by version desc limit 1'`; no such line → §3.4 step 4: start nothing, roll forward with a fixed release) → TLS check above → `sudo pos-cloud-deploy cloud-<R sha12> --sha256 <R hash> --no-start` (no health check runs) → `sudo systemctl enable --now pos-cloud` → `curl --resolve … /v1/health` shows R's sha12. No `restore-bump` (same DB, same config versions).
  - **Restored DB** (the DB is gone or damaged): a new DB (`dbmasteruser` / `pos`, S7) from PITR, a manual snapshot, or — after losing the AWS account — empty, to be filled from the newest laptop dump → the design §3.4a new-database checklist (RB-3; its step 6 **is** `sudo pos-cloud-set-db <new endpoint>`). **Laptop-dump source:** first check the new box's host key exactly as in §6.11 (fingerprint from the browser SSH session, then `known_hosts`), since the plaintext dump goes over this connection; then, under the §7.2 laptop rule, on the laptop put the `age` key from the password manager in a temp file (`umask 077`), `age -d -i <key file> pos-<date>.age > pos.dump`, then `shred -u <key file>`; `scp -i <instance SSH key> pos.dump ubuntu@<static IP>:` (the instance's default `ubuntu` login and its Lightsail key pair; the DB is private, so the restore runs on the box) and `shred -u pos.dump` on the laptop; on the box `sudo install -m 0600 -o poscloud ~/pos.dump /var/tmp/pos.dump && shred -u ~/pos.dump`, then `sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d 'service=pos' /var/tmp/pos.dump` (all or nothing, so a failed run can simply be repeated), then `sudo shred -u /var/tmp/pos.dump` → R by §3.4 → TLS check → `sudo pos-cloud-deploy cloud-<R sha12> --sha256 <R hash> --no-start` → for every tenant (`sudo pos-cloud-psql -tAc 'select tenant_id from tenants'`) `sudo pos-cloud-cli restore-bump --tenant <id>` (§3.5) → `sudo systemctl enable --now pos-cloud` → health shows R's sha12. A hub paired after that dump is paired again (design §8.4).
  A fresh box has no `current` link, so R always comes from the deploy note, never from the box. Every deploy-note line the script prints goes into the note (§3.3).
- *Later*: after any deploy whose `apps/cloud/deploy/` changed (§6.8 step 6 prints it), `sudo /opt/pos-cloud/current/apps/cloud/deploy/setup.sh`. Re-runs never overwrite `cloud.env`, `pg_service.conf`, `backup.pub` or `authorized_keys`.

`setup.sh` steps:
1. Refuse unless Ubuntu 24.04 x86_64, root, and time zone `Etc/UTC` (`timedatectl show -p Timezone --value`); the apt timer and reboot times are box-local.
2. Packages: NodeSource `22.x` → `nodejs`; refuse unless `node --version` satisfies `>=22.22.2 <23`. Caddy official apt repo → `caddy`. `postgresql-client-16`, `age`, `jq`.
3. Users/groups: system user `poscloud` (no login shell); user `posbackup` with primary group `posbackup` (§6.11). (`poscloud` is not added to `posbackup`: the setgid directory sets the files' group.)
4. Dirs: `/opt/pos-cloud/releases` (`root:root 0755`), `/etc/pos-cloud` (`root:poscloud 0750`), `/var/backups/pos-cloud` (`2750 poscloud:posbackup`).
5. Files, each written **only if absent**: `rds-global-bundle.pem` from `https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem` (the RDS "all Regions" bundle Lightsail's SSL page points to; checked non-empty and `-----BEGIN CERTIFICATE-----`); `backup.pub` (`age` recipient pasted at a prompt); `~posbackup/.ssh/authorized_keys` (laptop key pasted at a prompt, §6.11); `cloud.env` from the example with `JWT_SECRET` / `REFRESH_TOKEN_SECRET` from `openssl rand -base64 48`; `pg_service.conf` with a `[pos]` stub (`dbname=pos`, `user=dbmasteruser`, `sslmode=verify-full`, `sslrootcert=…`). `DATABASE_URL` is then set with `pos-cloud-set-db` (RB-4).
6. Install (`install -D -o root -g root`, which creates missing folders such as `/etc/systemd/system/apt-daily-upgrade.timer.d/` and `/etc/systemd/journald.conf.d/` — neither exists on a fresh 24.04; overwriting on re-run; these files are code, not settings): `bin/*` → `/usr/local/bin/pos-cloud-{deploy,cli,psql,set-db,dump}` mode `0755`; `systemd/pos-cloud.service`, `pos-cloud-dump.service`, `pos-cloud-dump.timer` → `/etc/systemd/system/` `0644`; `Caddyfile` → `/etc/caddy/Caddyfile` `0644`; from `etc/`: `apt-daily-upgrade.timer.d/pos.conf` → `/etc/systemd/system/apt-daily-upgrade.timer.d/pos.conf`, `52pos-reboot` → `/etc/apt/apt.conf.d/52pos-reboot`, `journald-pos.conf` → `/etc/systemd/journald.conf.d/pos.conf`, `sshd-50-pos.conf` → `/etc/ssh/sshd_config.d/50-pos.conf`, all `0644` (step 9 gives their content).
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
   **Not** enabled (§3.1).
8. `Caddyfile`:
   ```
   pos.linecard.co {
       header Strict-Transport-Security "max-age=31536000"
       redir / /owner/
       reverse_proxy 127.0.0.1:3000
   }
   ```
9. Drop-ins: `/etc/systemd/system/apt-daily-upgrade.timer.d/pos.conf` = `[Timer]` / `OnCalendar=` / `OnCalendar=*-*-* 22:45` / `RandomizedDelaySec=0`; `/etc/apt/apt.conf.d/52pos-reboot` = `Unattended-Upgrade::Automatic-Reboot "true";` `Unattended-Upgrade::Automatic-Reboot-Time "22:55";`; `/etc/systemd/journald.conf.d/pos.conf` = `[Journal]` / `SystemMaxUse=1G`; `/etc/ssh/sshd_config.d/50-pos.conf` = `PasswordAuthentication no`, `PermitRootLogin no` (does **not** touch `TrustedUserCAKeys` or the `ubuntu` user — browser SSH needs them).
10. Apply (SP-14): `install -d -m 0755 /run/sshd` (Ubuntu 24.04 starts ssh by socket, so the directory may be missing and `sshd -t` would fail without it), `sshd -t` (abort setup on failure, so a bad drop-in never locks out browser SSH) then `systemctl reload ssh`; `systemctl daemon-reload`; `systemctl restart apt-daily-upgrade.timer`; `systemctl restart systemd-journald`; `caddy validate --config /etc/caddy/Caddyfile && systemctl reload caddy`; `systemctl enable --now pos-cloud-dump.timer`.
11. Swap: if `swapon --show` is empty, create a 1 GB `/swapfile` and add it to `/etc/fstab`.
12. Checks printed at the end: `timedatectl` "System clock synchronized: yes"; `systemctl show -p TimersCalendar apt-daily-upgrade.timer` has exactly one entry (22:45); `caddy validate --config /etc/caddy/Caddyfile`.

#### 6.13 H-1 — hub warns on a non-https cloud URL
**Files:** `apps/hub/src/config/cloud-url.ts` (new, pure), `apps/hub/src/lib/boot.ts`.
- `isInsecureCloudUrl(url)`: `new URL(url)` throws → `true`; scheme not `https:` and hostname not `localhost`, not in `127.0.0.0/8`, not `[::1]` → `true`; else `false`.
- Right after `loadHubConfig` (`boot.ts:113`), before either phase starts: if true, write **one pino-format JSON line** (`{"level":40,"time":<ms>,"msg":"cloud_base_url is not https: the branch API key would travel in plaintext","cloud_base_url":"…"}`) to `opts.logStream ?? process.stdout`. A plain write is used because the setup phase runs with `logger: false` (`boot.ts:131`) — and first pairing is exactly when the key crosses the wire. Boot continues in both phases (a typo must not take a restaurant's hub down; cloud integration tests use `http://127.0.0.1:<port>`).
**Tests:** unit table for `isInsecureCloudUrl`: `https://pos.linecard.co` → false; `http://pos.linecard.co` → true; `http://127.0.0.1:4000`, `http://localhost:4000`, `http://[::1]:4000` → false; `ftp://x` → true; `not a url` → true. Boot tests with captured `logStream`: unprovisioned config with `http://example.com` → setup phase starts and the line is present; provisioned config with `http://example.com` → ready phase starts and the line is present; `https://…` → no line.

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
Firewall (console): 80, 443 from anywhere; 22 from anywhere, key-only; IPv6 off. App on `127.0.0.1:3000`. DB private mode, TLS `verify-full` with the global bundle. Secrets only in `/etc/pos-cloud/` (`0640 root:poscloud`) and the password manager (DB master password, `age` key, SSH keys, AWS root; not `JWT_SECRET` / `REFRESH_TOKEN_SECRET`, S9); the public repo and CI hold none.

**Laptop decryption rule** (design §8.2: the laptop holds no private key at rest). Every decryption on the laptop — L6, the restore drill's step 4 (L8), RB-2's monthly dump check, and the laptop-dump restore (§6.12) — does, in one session: `umask 077`; the `age` key from the password manager into a temp file; `age -d -i <key file> …`; `shred -u <key file>` right after. A plaintext dump file is `shred -u`'d in the same session. The forms:
- **Dump check** (L6, monthly): `set -o pipefail; age -d -i <key file> pos-<date>.age | pg_restore -f /dev/null` → exit 0 (reads every block; S10). No plaintext file.
- **Drill restore** (L8, design §8.3 step 4), all in one window so the numbers match: on the box `sudo systemctl start pos-cloud-dump.service`, then take the three counts there: `sudo pos-cloud-psql -tAc 'select (select count(*) from branches), (select count(*) from menu_items), (select count(*) from staff)'` (no config edits until the drill ends); on the laptop run one pull by hand (`~/.local/bin/pos-backup-pull`); `createdb posdrill`; `set -o pipefail; age -d -i <key file> pos-<date>.age | pg_restore --no-owner --no-privileges --exit-on-error -d posdrill` → exit 0 (works from a pipe; only `-j` needs a file); `psql -d posdrill -tAc` with the same query → the same three numbers; `dropdb posdrill` in the same session.

Box rules: `seed-demo` never runnable on the box. Login limits correct only with C-1.

### 7.3 Logs and monitoring
journald only (`SystemMaxUse=1G`); Fastify logs already redact secrets. Monitoring is console setup (RB-4): uptime checker on `/v1/health` every 5 min; Lightsail alarms (instance status, CPU burst, DB free storage < 20 %, DB CPU) to one e-mail; AWS Budgets at the owner's ceiling. No agent on the box.

### 7.4 External failures
| Failure | Behaviour |
|---|---|
| DB drops connections (maintenance) | Pool logs and continues (C-6); next request reconnects. |
| DB down at boot | `migrate()` fails → exit 1 → systemd retries every 5 s, no start limit. |
| DB blackholed | Health → 503 in about 2–5 s; requests fail at the 5 s connect timeout. |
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
  etc/            apt-daily-upgrade.timer.d/pos.conf  52pos-reboot  journald-pos.conf  sshd-50-pos.conf
  laptop/         pos-backup-pull  pos-backup-pull.service  pos-backup-pull.timer
  Caddyfile
  cloud.env.example
  setup.sh
apps/cloud/src/lib/release.ts       (C-3)
apps/hub/src/config/cloud-url.ts    (H-1)
.github/workflows/cloud-release.yml
docs/runbooks/cloud-deploy.md  cloud-restore.md  cloud-setup.md
```
This mirrors the hub's own `apps/hub/deploy/` folder (foundation §6.9 gains it, F-9).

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
| T5 | `test/db/pool-resilience.int.test.ts` cases 1–5 | C-6 |
| T6 | hub `cloud-url.test.ts` table + boot warning tests (both phases) | H-1 |
| T7 | `shellcheck` in `gate.yml`'s `checks` job | §6.6–§6.12 |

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
| L3 | First deploy (empty DB) OK; `curl https://pos.linecard.co/v1/health` → sha12; `ss -ltn 'sport = :3000'` shows only `127.0.0.1:3000` | §6.8, C-2 |
| L4 | Retry the same release → links unchanged; `--rollback` with no `previous` → refused. **L4b** (not a go-live gate; on the first later release that adds a migration, recorded in RB-2): `--rollback` across it → refused | §6.8 |
| L5 | `pos-cloud-cli issue-registration-code …` prints `DB host:`; `pos-cloud-cli seed-demo` refused | §6.6 |
| L6 | Dump started by hand → `latest.age` ≥ 100 KB, `0640 poscloud:posbackup`; laptop pull once, dump check under the §7.2 laptop rule exits 0; one forced failure (wrong IP) shows the notification | §6.10, §6.11 |
| L7 | Owner emergency sheet end to end (console Reboot → health OK) | design §10.2 |
| L8 | Restore drill (design §8.3) before go-live; step 4 under the §7.2 laptop rule (key shredded, drill DB dropped) | RB-3 |
| L9 | QA-kit hub provisioned against `https://pos.linecard.co`; config arrives within 60 s | H-1, design §11 |

### 10.4 Acceptance (design item → test)
| Design item | Test / check |
|---|---|
| C-1 trustProxy | T1 |
| C-2 listen host | T2, L3 |
| C-3 release in health | T3, T4, R2, L3 |
| C-5 env example | read by `setup.sh` (L1) |
| C-6 pool | T5 (case 5 fails before task 5) |
| C-7 tsx | R2 |
| C-9 wrappers | T7, L5 |
| C-10 deploy / set-db | L2, L3, L4 |
| Dump + pull | L6 |
| `cloud-release.yml` | R1–R3 |
| Box config | L1, L7 |
| H-1 | T6, L9 |
| Restore rule (§3.4, §3.5) | L8 |
| F-1…F-9, R40, R-2, 00 HPA v1.20 (H-1 text) | task 0 diff review |
| RB-1…RB-4 | task 14 review; used in L1–L9 |

---

## §11. Build order (one task per commit, TDD; batches of ~5)
| # | Task | Section | Files |
|---|---|---|---|
| 0 | Spec bumps: Foundation v1.20 (F-1–F-9, changelog, "Changed by" markers), README R40 + R1 pointer, CLAUDE.md R-2, 00 HPA v1.20 (H-1). Text only. | §4.3 | `docs/specs/*`, `CLAUDE.md` |
| 1 | C-2 `HOST` env + listen | §6.1 | `env.ts`, `main.ts`, T2 |
| 2 | C-1 `trustProxy` | §6.1 | `server.ts`, `test/helpers/test-cloud.ts` (`o.env`), T1 |
| 3 | C-3 `RELEASE` reader + health version | §6.2 | `lib/release.ts`, `main.ts`, `server.ts`, `health/routes.ts`, `test-cloud.ts`, `billing-settings.int.test.ts:133`, T3, T4 |
| 4 | C-6 pool settings and options, migration pool, health query timeout | §6.3 | `db/client.ts`, `db/migrate.ts`, `main.ts`, `health/routes.ts`, T5 (1–4) |
| 5 | C-6 `release(error)` at the 8 sites, each "destroyed on failure" | §6.3 | the 8 files, T5 (5, red first) |
| 6 | C-7 `tsx` → `dependencies`, lockfile | §6.4 | `apps/cloud/package.json`, `pnpm-lock.yaml` |
| 7 | H-1 hub warning | §6.13 | `config/cloud-url.ts`, `lib/boot.ts`, T6 |
| 8 | C-5 + box config files (unit, Caddyfile, drop-ins) | §6.5, §6.12 | `apps/cloud/deploy/{cloud.env.example,systemd,etc,Caddyfile}` |
| 9 | Wrappers `pos-cloud-cli`, `pos-cloud-psql`, `pos-cloud-set-db`; `shellcheck` step in `gate.yml` (T7) | §6.6, §6.7 | `deploy/bin/`, `.github/workflows/gate.yml` |
| 10 | `pos-cloud-deploy` | §6.8 | `deploy/bin/` |
| 11 | `pos-cloud-dump` + units; laptop pull + units; append the laptop script to the gate `shellcheck` step | §6.10, §6.11, §6.9 | `deploy/bin/`, `deploy/systemd/`, `deploy/laptop/`, `.github/workflows/gate.yml` |
| 12 | `setup.sh`; append it to the gate `shellcheck` step | §6.12, §6.9 | `deploy/setup.sh`, `.github/workflows/gate.yml` |
| 13 | `cloud-release.yml` (+ `shellcheck`) | §6.9 | `.github/workflows/cloud-release.yml` |
| 14 | Runbooks RB-1 update, RB-2, RB-3, RB-4 (content from design §3.4a, §3.6, §7, §8, §10.2, §14; every laptop decryption cites the §7.2 laptop rule) | §1.2 | `docs/runbooks/*` |
| 15 | First release from CI (press the button) → R1–R3 green | §10.2 | — |
| 16 | Live setup and checks L1–L9 (L4b later, not a gate) (developer, by hand, in the window) | §10.3 | — |

Tasks 0–14 are repo changes (gate green per PR). Tasks 15–16 are operations and need the owner's AWS account and Namecheap access.

---

## §12. Definition of Done, checklist, questions

### 12.1 Definition of Done
- T1–T7 pass in the gate; R1–R3 green on a real release; L1–L9 done on the box (L4b excluded: it waits for a release that adds a migration), with dates and times written into RB-4.
- `curl https://pos.linecard.co/v1/health` → `{ status: ok, version: <sha12>, db: ok }`; the QA-kit hub is provisioned and syncing config.
- Foundation v1.20, README R40, CLAUDE.md and 00 HPA bumped (task 0) and approved.
- RB-1–RB-4 merged; the password-manager deploy note has its first line; the owner holds the emergency sheet.
- Nothing secret in git, in a GitHub release or in a run log.

### 12.2 Checklist (item → task)
| Item | Task |
|---|---|
| F-1–F-9, R40, R-2, H-1 text | 0 |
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

### 12.5 Hostile run 1 closure (`09_Cloud_Deploy_v0.2_hostile_run1.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.3 |
|---|---|---|---|
| SP-1 | Major | Foundation §6.8 says cloud migrations never run at boot; §6.9 lacks `deploy/` | F-8, F-9 added (§4.3); task 0. |
| SP-2 | Major | How `setup.sh` reaches a fresh box and how script changes reach it later | Bootstrap from the release tarball; re-run after `deploy/` changes; deploy prints a reminder (§6.12, §6.8 step 6). |
| SP-3 | Major | First deploy fails: no `schema_migrations` yet | `to_regclass` guard (§6.8 step 2); L3 is the empty-DB case. |
| SP-4 | Major | Pool tests slow and network-dependent | Timeouts are options; tests use 200 ms / 300 ms and a local silent server (§4.2, §6.3). |
| SP-5 | Major | No failing-first test for `release(error)` | T5 case 5 (client destroyed, new backend pid) (§6.3, task 5). |
| SP-6 | Major | Laptop pull fails silently | `fail()` path with notification and the 2-day check; forced-failure check in L6 (§6.11). |
| SP-7 | Minor | H-1 silent in the setup phase; row contradicts S4 | One pino-format line before either phase; tests for both phases; H-1 row fixed (§6.13, §4.3). |
| SP-8 | Minor | Health `query_timeout` fails `tsc` | Typed form with comment (§6.3). |
| SP-9 | Minor | `billing-settings` test calls `buildCloudServer`; T1 cannot set `HOST` | `o.env` on `createTestCloud`; `release` added at `:133` (§4.2, tasks 2–3). |
| SP-10 | Minor | T1 case 3 and L3 cannot fail | Case 3 uses loopback remote address; L3 checks `ss` (§6.1, §10.3). |
| SP-11 | Minor | DB user / database names not fixed | `dbmasteruser` / `pos` everywhere (S7, §5, §6.5, §6.7, §6.12). |
| SP-12 | Minor | Existing folder skips the hash check | `releases/<sha12>.sha256` must match (§6.8 step 1, §5). |
| SP-13 | Minor | `shellcheck` only at release time | Also in `gate.yml`'s `checks` job (T7, task 9). |
| SP-14 | Minor | Drop-ins not reloaded; `sshd -t` missing | Apply step 10 (§6.12). |
| SP-15 | Minor | Data-migration flags: usage and source | Usage line; `-- data-migration` marker; script refuses without the flag (S6, §6.8, §6.9). |
| SP-16 | Minor | Rollback across a migration | Refused (§6.8, §3.1, L4). |
| SP-17 | Minor | CLAUDE.md CI line for the new workflow | R-2 extended (§4.3). |
| SP-18 | Nit | Smoke unpack location | `$RUNNER_TEMP/smoke` (§6.9). |
| SP-19 | Nit | IPv6 and non-URL values | `[::1]`, unparsable → warn; in the unit table (§6.13). |
| SP-20 | Nit | Health check via public DNS | `curl --resolve … 127.0.0.1` (§6.8 step 5). |
| SP-21 | Nit | Setup inputs and details | Laptop key prompt, absent-only writes, RDS bundle URL, UTC check, fstab, no extra group (§6.12, §6.11). |
| SP-22 | Nit | CI setup details | Setup actions, `GH_TOKEN`, explicit tag check, quoted URL (§6.9). |
| SP-23 | Nit | State-machine wording | `--no-start` on `current`, mtime, lock exit code, hash format, S5 (§3.1, §3.2, §6.8, §1.5). |
| SP-24 | Nit | "~2 s" health claim | "about 2–5 s" (§6.3, §7.4). |

### 12.6 Hostile run 2 closure (`09_Cloud_Deploy_v0.3_hostile_run2.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.4 |
|---|---|---|---|
| SP2-1 | Minor | F-8 left foundation line 1821 (`no-transaction`) contradicting it | F-8 replaces 1820 and 1821, markers on both (§4.3). |
| SP2-2 | Minor | Gate `shellcheck` names files that later tasks create | Step grows per task: 9 → `bin/*`, 11 → laptop script, 12 → `setup.sh` (§6.9). |
| SP2-3 | Minor | FAILED health check exits before the deploy-note line | Line printed right after the links change; FAILED text says it still goes in the note (§6.8). |
| SP2-4 | Minor | Labels and counts | §1.2 F-1–F-9; acceptance row F-1…F-9 + HPA; DoD T1–T7; "SP-12"; §6 heading; HPA → v1.20; L4b not a go-live gate. |
| SP2-5 | Nit | Crash between move and hash write | Hash written first, then one `mv` on the same filesystem; folder without hash → clear exit (§6.8). |
| SP2-6 | Nit | `curl --resolve` needs a certificate | Bootstrap order: A record resolves before the first deploy (§6.12). |
| SP2-7 | Nit | psql failure gave exit 2; rollback query unstated | Exit 1 "cannot reach the database"; exact query (§6.8). |
| SP2-8 | Nit | `timedatectl` without `--value`; `sshd -t` without `/run/sshd` | Both fixed (§6.12). |
| SP2-9 | Nit | Marker worded three ways | One wording: "first line exactly `-- data-migration`" (S6, F-8, §6.8, §6.9). |
| SP2-10 | Nit | Deploying a release older than the DB | Refused in step 2 (§6.8). |
| SP2-11 | Nit | `etc/` paths, modes, `mkdir -p "$DIR"` | Exact install list (§6.12 step 6), file names fixed (§7.6), `mkdir -p` (§6.11). |
| SP2-12 | Nit (YAGNI) | Unused `createMigrationPool` option | Removed (§4.2, §6.3). |

### 12.7 Hostile run 3 closure (`09_Cloud_Deploy_v0.4_hostile_run3.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.5 |
|---|---|---|---|
| SP3-1 | Minor | A record set after setup; Caddy backs off, first health check fails | A record first; TLS check (with `restart caddy`) before the first deploy (§6.12). |
| SP3-2 | Minor | `install` into missing drop-in folders stops setup | `install -D` (§6.12 step 6). |
| SP3-3 | Minor | `.tmp-<sha12>` left after a refusal | `rm -rf` at start + `trap … EXIT` (§6.8 step 4). |
| SP3-4 | Nit | Scripts not said to be executable | Committed `100755` (§6.12). |
| SP3-5 | Nit | Deploy-note line printed by CI and by the script | Script only (§6.9 step 9). |
| SP3-6 | Nit | Label drift | §11 rows 11–12 list `gate.yml`; §10.4 row for `cloud-release.yml`; headings 6A/6B; DoD and task 16 exclude L4b; S2 names `jq`. |
| SP2-2 / SP2-6 / SP2-11 | (partials) | — | Closed by SP3-6, SP3-1 (+ rebuild keeps the static IP), SP3-4. |

### 12.8 Hostile run 4 closure (`09_Cloud_Deploy_v0.5_hostile_run4.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.6 |
|---|---|---|---|
| SP4-1 | Minor | Rebuild: static IP moved after setup, no TLS check | Order fixed (IP before setup, TLS check before `enable --now`); S8 records the change from design §8.4 (§6.12). |
| SP4-2 | Nit | TLS check: `/` answers 302, not 502; prints nothing | `-w '%{http_code}'`, expect `302` (§6.12). |
| SP4-3 | Nit | `flock -n <file>` fails (exit 64) | fd form (§6.8). |
| SP4-4 | Nit | Laptop units empty | Unit text, install path, `BOX=` edit rule, key creation (§6.11). |
| SP4-5 | Nit | Overstated wording | Crash wording, "one format" (§6.8, S2). |

### 12.9 Hostile run 5 closure (`09_Cloud_Deploy_v0.6_hostile_run5.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.7 |
|---|---|---|---|
| SP5-1 | Major | Rebuild order dropped the restored-DB branch (no checklist, no R, no `restore-bump`); `<current sha12>` meaningless on a new box | Two branches as in design §8.4; R from the deploy note; `restore-bump` for every tenant before start; setup bootstrap stated (§6.12). |
| SP5-2 | Minor | Laptop never trusts the box host key; `BatchMode` makes every pull fail | Fingerprint-checked `known_hosts` step; repeated after a rebuild (§6.11). |
| SP5-3 | Nit | Relative names run in `$HOME` | `cd "$DIR"` (§6.11). |
| SP5-4 | Nit | `diff -rq` with no old `current` | Skipped; exit 1 not fatal (§6.8 step 6). |

### 12.10 Hostile run 6 closure (`09_Cloud_Deploy_v0.7_hostile_run6.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.8 |
|---|---|---|---|
| SP6-1 | Minor | Live-DB R could name a release a restore undid | Every printed line goes into the note (§3.3); live branch picks R by migration (§3.4 steps 2–3) (§6.12). |
| SP6-2 | Minor | Laptop-dump source and `pg_restore` missing | Third source in the restored branch with exact commands, run on the box (§6.12). |
| SP6-3 | Nit | "Env file" step missing | Secrets put back from the password manager; S9 (§6.12, §1.5). |
| SP6-4 | Nit | `ssh-keygen -R` after the append removes the new key | `-R` first (§6.11). |
| SP6-5 | Nit | `mkdir`/`cd` failure not handled | Explicit notify + exit 1 (§6.11). |
| SP6-6 | Nit | Cleanup before `diff` can delete the old `current` | Compare first; `diff` exit 2 is a warning (§6.8 step 6). |
| SP6-7 | Nit | `sudo` on `pos-cloud-psql`; checklist includes `set-db`; bootstrap hash source | All three fixed (§6.12). |

### 12.11 Hostile run 7 closure (`09_Cloud_Deploy_v0.8_hostile_run7.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.9 |
|---|---|---|---|
| SP7-1 | Minor | `a && b \|\| c` fails ShellCheck (SC2015) | `if ! … ; then … fi` form (§6.11). |
| SP7-2 | Minor | Three plaintext dumps and the key file left | Each copy and the key file `shred -u` (with `sudo` on the box) (§6.12). |
| SP7-3 | Minor | Restored secrets could bring back a leaked one | S9 reversed: the rebuild keeps setup's new secrets; nothing to sync (§1.5, §6.12). |
| SP7-4 | Nit | Half-filled DB after a failed `pg_restore`; `scp` login unnamed | `--single-transaction`; `ubuntu@<static IP>` with the instance key (§6.12). |
| SP7-5 | Nit | Note wording, RB-4, no-match path | "deploy-note line"; RB-4 listed; §3.4 step 4 path in the live branch (§3.3, §6.12). |
| SP7-6 | Nit | Wrong reason for keeping secrets | Moot: S9 now keeps new secrets, with the correct reason. |

### 12.12 Hostile run 8 closure (`09_Cloud_Deploy_v0.9_hostile_run8.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.10 |
|---|---|---|---|
| SP8-1 | Minor | L6, L8 and the monthly check leave the key and plaintext on the laptop | One laptop decryption rule (§7.2); L6, L8, task 14 point at it. |
| SP8-2 | Nit | Password-manager copy of the two secrets unclear; grace-path wording | No copy kept (S9, §7.2); wording corrected. |
| SP8-3 | Nit | `scp` to an unchecked host key | Fingerprint step first (§6.12). |

### 12.13 Hostile run 9 closure (`09_Cloud_Deploy_v0.10_hostile_run9.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.11 |
|---|---|---|---|
| SP9-1 | Minor | `pg_restore --list` passes a truncated dump; SIGPIPE false failure | `pg_restore -f /dev/null` full read; S10 records the change from design §8.2/§14 (§7.2, L6). |
| SP9-2 | Minor | Drill DB unnamed; laptop packages missing | `posdrill` create/restore/drop (§7.2); laptop package line with PostgreSQL 16+ (§6.11). |
| SP9-3 | Nit | S9 does not name design §8.1; box rules inside the laptop paragraph | S9 names §8.1; box rules in their own line (§1.5, §7.2). |

### 12.14 Hostile run 10 closure (`09_Cloud_Deploy_v0.11_hostile_run10.md`, APPROVE WITH FIXES)
| # | Sev | Finding (short) | Outcome in v0.12 |
|---|---|---|---|
| SP10-1 | Minor | `createdb` fails: no laptop DB role | `createuser --createdb "$USER"` once in the laptop install (§6.11). |
| SP10-2 | Minor | Live counts: source, timing, exit status | Hand dump on the box, counts there at the same time, hand pull, `pipefail` exit 0, same query on `posdrill` (§7.2). |
| SP10-3 | Nit | Unescaped pipes break the §12.11 table | Escaped (§12.11). |

### 12.15 Hostile run 11 closure (`09_Cloud_Deploy_v0.12_hostile_run11.md`, **APPROVE**, 0 Blocker / 0 Major / 0 Minor / 1 Nit)
| # | Sev | Finding (short) | Outcome |
|---|---|---|---|
| SP11-1 | Nit | Laptop with an older PostgreSQL on 5432: drill hits the wrong cluster | `pg_lsclusters` check and `PGCLUSTER=16/main` (§6.11). |
