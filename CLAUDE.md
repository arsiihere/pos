# Project rules for Claude

## Stack

Monorepo: pnpm + Turborepo

| Layer | Technology |
|-------|------------|
| Monorepo | pnpm + Turborepo |
| Hub runtime | Node.js 22 LTS + Fastify 5 |
| Hub database | SQLite 3 (WAL, synchronous=FULL) via better-sqlite3 |
| Hub deployment | Windows 11 service (WinSW) or systemd unit running the launcher (spec 10 §3.2) with a bundled Node build; Windows-first mini PC, Linux kept; no Docker on restaurant hardware (foundation v1.21 F-1) |
| Cloud runtime | Node.js 22 LTS + Fastify 5 — same framework as the hub (D55) |
| Cloud database | Amazon Lightsail managed PostgreSQL 16, Standard plan, private mode (foundation v1.20 F-1, 09) |
| Cloud hosting | Amazon Lightsail ap-southeast-1 (Singapore), `pos.linecard.co`, systemd + Caddy, no Docker (README R40, 09) |
| Real-time (LAN) | WebSocket (ws://) hub → devices |
| Real-time (cloud) | @fastify/websocket (wss://) for owner dashboard |
| Client — Android | Capacitor shell loading the hub-served `/staff/` page + native alert service (`apps/tablet`, 05b; foundation v1.16 F-1); the Android command queue moves to 06 |
| Client — Windows cashier | Hub-served React app in Chrome or Edge kiosk mode, auto-start at login; IndexedDB command queue (D56) |
| Client — KDS | React served by hub (browser, no offline shell needed) |
| Shared packages | @pos/domain (types), @pos/events (Zod schemas), @pos/engine (pure timing engine) |
| Event IDs | ULID |
| Schema validation | Zod everywhere (Fastify via fastify-type-provider-zod) |
| Language | TypeScript throughout |
| Tests | Vitest (root `test.projects`) |

## Rigor tier
T2 Production. Justification: real concurrency races exist in P1 (stock reservation, table locking, void approvals); immutable audit log is a story requirement; but scale is small (3 branches, ~10 concurrent devices/branch, ~200 orders/rush) — T3 patterns are not justified until P3/P4.

## Source of truth
- The only source of truth is **docs/specs/00_Foundation_Spec_v1.21.md** (APPROVED), extended by the module specs listed in docs/specs/README.md. This file, the stories and the plans summarise it; if anything here disagrees with the spec, the spec wins.
- The foundation changes only through a version bump approved by the owner, with a changelog and 'Changed by' markers (README R34). Appending an error code that a module spec defines (§6.2) needs no bump.
- Every module spec follows the Shared Standards in foundation §6 and does not redefine them.
- If code and spec disagree, STOP and ask; never silently diverge.
- Any behaviour change goes spec-first: update the spec version, then the plan, then the code.
- Every task/commit cites the spec section(s) it implements, e.g. `feat(orders): cancel order [spec §42]`.

## Pipeline (follow in order)
1. Refine stories → docs/stories/<module>-refined.md      (superpowers: brainstorming)
2. Foundation spec (Phase 0-1, fixes stack + tier) → STOP for human review (backend-spec-writer)
3. Module spec → docs/specs/NN_<Module>_Spec_vX.Y.md + update docs/specs/README.md  (backend-spec-writer)
4. Hostile review in a FRESH session → docs/reviews/, then fix and bump the spec version
5. Plan → docs/plans/<module>-plan.md                      (superpowers: writing-plans)
6. Build in batches of ~5 tasks, TDD                        (superpowers: subagent-driven-development + test-driven-development)
7. Debug                                                    (superpowers: systematic-debugging)
8. Review against the spec's endpoint checklist + Definition of Done
9. E2E flows, if there is a web UI                          (webapp-testing)

## Engineering rules
- TDD: failing test first. A task is not done without passing tests.
- Build only what the spec asks for. No extra patterns, layers or dependencies "for later".
- Never change API contracts, error codes, folder structure or merged migrations without asking.
- New error codes: define them in the module spec, then append them to the foundation §6.2 list and `@pos/domain/src/errors.ts`.
- No N+1: list/batch endpoints use a fixed number of queries.
- Small commits, one task per commit. Don't touch files outside the current task.
- Whole-append statement pins count pre-08c + 3 (sale_cost, table_ordering, inventory checkpoint UPDATEs); a new projection adds 1 and says so (since then + delivery, customers, suppliers).
- Screen keys: use SCREEN_KEYS.length (9 today, `suppliers` is the 9th, 14 R-1; `delivery` the 8th, 12 S-1; `inventory` the 7th); never hardcode the count.

## Test environment (owner rule, 2026-11-08)
- The normal gate runs on RAM. Hub SQLite test files go under `TMPDIR=/dev/shm`: `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"`. These tests check behaviour, not speed or durability.
- The Postgres test container `pos-pg-test` (port 5433) runs with `fsync=off`, `synchronous_commit=off` and `full_page_writes=off`, set via `ALTER SYSTEM` + `pg_reload_conf()` (no restart). Its data stays on the Docker volume. This is the accepted form for the test-only container. Never stop, restart or `compose down` it.
- `pnpm test:perf` (the 03a §7.1 numbers) always runs on the real disk, alone on a quiet machine. Never run it with `TMPDIR=/dev/shm` or on tmpfs.
- Power-loss and crash-durability proof happens only on the pilot hardware (03a task 28 style manual checks), never on a dev laptop.
- Production never changes: the hub stays SQLite WAL + `synchronous=FULL`, and cloud Postgres keeps fsync on.
- No timing asserts in the normal gate (03a AD-32). Timing lives in `test:perf`.
- **Local pre-push check (owner 2026-12-20, test time):** on a dev or cloud machine, run `pnpm -w typecheck && pnpm -w lint` and only the tests related to the changed files (`vitest related <files>` / `vitest --changed origin/<lane-branch>`, under `TMPDIR=/dev/shm` and the flock). The full test suite runs in CI (`gate.yml` + `lane-e2e.yml`), which stays the lane's pre-push check; a failure CI finds is fixed and pushed once. Never skip or loosen a test.

## Cloud sessions and CI (owner rule, 2026-11-11)
- **CI:** `.github/workflows/gate.yml` runs the normal gate on every PR into `main` or a `module-*` branch and on every push to them: a `postgres:16` service on port 5433 with the same three test-only settings, SQLite under `TMPDIR=/dev/shm`. A PR merges only with the gate green. `.github/workflows/tablet.yml` (05b) builds the Android app (`apps/tablet`, outside the pnpm workspace, own npm lockfile) and runs its Gradle unit tests on changes under `apps/tablet/**`; it is a required check for those changes (owner sets it in branch protection).
- **claude.ai/code cloud sessions:** the environment's setup script is `tools/cloud/environment-setup.sh` (pre-installed PostgreSQL 16 moved to port 5433, user `pos`, db `pos_test`, the same three settings); the repo's SessionStart hook `tools/cloud/session-start.sh` starts Postgres and runs `pnpm install` (cloud only; it does nothing locally). This is the cloud form of `pos-pg-test`; the local container rules above stay as they are. The hook also runs the setup script itself when the environment has not, so any cloud session or remote agent works without environment settings. Both install the exact pnpm of `package.json` "packageManager": the cloud VM ships pnpm 10, and pnpm's own version switch races under turbo's parallel spawns ("Exec format error").
- **Lane pre-push on GitHub runners (owner 2026-11-29):** a push to `lane-05/**` runs `gate.yml` (the full gate in parallel jobs and the day close journey, one job for both languages (owner 2026-12-09); its e2e job is skipped there) and `lane-e2e.yml` (the exact pre-push e2e set `02b-`, `02b-tk-`, `t1-`, `03b-`, `05-`, `07-`, `12-` (owner 2026-12-20), `12r-` (12r-plan 1.11), `14-` (14 T-18), `02-golden`, plus `smoke`, `02a-map` and `02a-offline`, on kiosk (6 shards) and tablet-landscape (5 shards; owner 2026-12-09), cut by measured time per file: tools/ci/e2e-shard.mjs + tools/ci/e2e-timings.json). A PR or module push runs that same e2e set in `gate.yml` (owner 2026-12-07). A lane's pre-push check is both workflows green on the pushed head; the lead opens no PR until both are green. Never loosen an assertion or skip a test to get green; a flaky failure is re-run once and reported. When CI fails, rerun only the failing specs locally (`playwright test --last-failed` or the spec files), fix every failure, then push once. Lanes still merge `origin/module-02b-tk` before each push. The jobs running at once per push stay ≤ 18 (owner 2026-12-08; GitHub Free: 20 concurrent). Refresh tools/ci/e2e-timings.json from a CI run when an e2e job drifts past ~7 min (owner 2026-12-09; was ~10).
- **Merging up to main (owner 2026-12-20):** the delivery lead session (lane-05/delivery-12) may open and merge PRs along the route lane → `module-02b-tk` → `main`, and `main` → `module-02b-tk` syncs, with the lead's rules unchanged: every PR merges only with its CI checks green (gate + the e2e set), no assertion loosened, no test skipped, a flaky failure re-run once and reported; merge commits (not squash) as on `main` today; the owner is told in one line before each merge into `main`. First use: PR #731 (10 Hub Appliance → `main`, owner approved), PR #732 (`main` → `module-02b-tk`).
- **08e merges (owner 2026-12-27, route changed 2026-12-28):** the 08e lead session (lane-05/inventory-08e) may open and merge one PR lane → `main` for every 08e phase that is DONE (`docs/plans/08e-loop.md` §1, §1.1), not through `module-02b-tk`: the lead's own review first, all PR checks green, merge commit, never squash, no `--admin`, no branch deleted; the owner is told in one line before each merge into `main`, without waiting for an answer. Only the lead merges, never the fixer or QA. A merge to `main` is not an install: nothing goes to the restaurant until the owner says so.
- **08e, CI only at the merge (owner 2026-12-28):** a push to `lane-05/inventory-08e` starts neither `gate.yml` nor `lane-e2e.yml`. Before a push: typecheck, lint, the related tests and the browser files of the changed screens, locally. The full CI runs once, on the PR lane → `main`, which merges only when green. Other lanes keep their pre-push CI.
- **12r rider app, the same rule (owner 2026-12-29):** pushes to `lane-05/rider-app` and its `rider/*` work branches start no CI; the full CI runs once, on the PR lane → `main` (`docs/plans/12r-plan.md`), merge commit, one line to the owner before it. The only other run is `rider.yml`, by hand, because the Android build needs a GitHub runner.
- **Golden files (owner 2026-12-09, CI speed):** no single e2e file may set the CI wall time. The golden service is chunk files `apps/client/e2e/02-golden-service-<a, b, …>.spec.ts`, each on its own fresh dine-in hub (`goldenService()`; the story, the expected texts and every helper in `02-golden-service-shared.ts`): a new golden-service step goes into the last chunk while that chunk runs under ~3 min on CI, else into a new chunk (the next letter); a step that needs an earlier step's state goes into that step's chunk or builds the state through the screens / commands. The golden day `05-golden-day.spec.ts` is one serial money day (its ledger, shift closes, day close, Day 2 / 3 and guards read every Day-1 step) and stays one file (~4 min on the kiosk, a shard of its own): new steps go into it (one that feeds the day's money before the day close); only when it passes ~5 min in CI, screen-only steps start `05-golden-day-b.spec.ts` (its own fresh golden hub, the helpers it needs moved to `05-golden-day-shared.ts`), under ~3 min. Each file header says how to add a step and its fail-first flag (`GD_<ROUND>_FAIL_FIRST`). A new chunk file goes into tools/ci/e2e-timings.json after its first CI run; the lane set's prefixes (`02-golden`, `05-`) already cover the chunk names.
- **Cloud release (09, owner 2026-12-16):** `.github/workflows/cloud-release.yml` is manual (`workflow_dispatch`), ships only `main` commits whose `gate` is green, is 1 job, publishes `cloud-<sha12>` GitHub releases, and is never pressed while a lane pre-push is running. Deploying is by hand on the box (`pos-cloud-deploy`, RB-2).
- **Never in the cloud or CI:** `pnpm test:perf`, printer and hardware checks, power-loss checks. They run on the owner's machine or the pilot hardware.
