# 09 Cloud Deploy — implementation plan

Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (**APPROVED**, owner 2026-12-16). The spec is the source of truth; this plan only orders the work and says when each task is done. If the plan and the spec disagree, the spec wins (CLAUDE.md).

Status board: `docs/plans/09-status.md`.

## Global constraints
- **Branches:** one task = one commit; tasks merge through PRs into `main` with the `gate` green (CLAUDE.md). Commit messages cite the spec section, e.g. `feat(cloud): listen host from HOST [spec 09 §6.1]`.
- **TDD:** every code task (1–5, 7) writes the failing test first and shows it red before the fix. Shell tasks (9–12) are checked by `shellcheck` in the gate (T7) and by the live checks L1–L9 (owner Q2: no shell test framework).
- **Gate:** `TMPDIR=/dev/shm flock /tmp/pos-gate.lock -c "pnpm -w typecheck && pnpm -w lint && pnpm -w test"`. Postgres tests on port 5433, never stopped or restarted. No timing asserts (AD-32): T5 uses the short configurable timeouts of §6.3.
- **Out of scope here:** nothing in AWS or Namecheap is touched until task 15 (and only by the developer, by hand).
- **Deviations** go to the status board as AD-n, never silently.

## Batches
| Batch | Tasks | What it delivers |
|---|---|---|
| B1 | 0, 1, 2, 3, 4 | Spec bumps; cloud listens on `HOST`; `trustProxy`; health shows the release; pool settings |
| B2 | 5, 6, 7, 8 | `release(error)` at 8 sites; `tsx` in dependencies; hub H-1 warning; box config files |
| B3 | 9, 10, 11, 12 | All box scripts + `setup.sh`; gate `shellcheck` |
| B4 | 13, 14 | Release workflow; runbooks RB-1…RB-4 |
| Ops | 15, 16 | First CI release (R1–R3); live setup and L1–L9 in the 03:00–05:00 PKT window |

## Tasks
Each row: what to build, the spec section that defines it exactly, the test that goes red first (or the check), and "done when".

| # | Task | Spec | Red first / check | Done when |
|---|---|---|---|---|
| 0 | Foundation v1.20 (F-1…F-9 with changelog and "Changed by 09" markers), 00 HPA v1.20 (H-1 text), README R40 + R1 pointer + index rows, CLAUDE.md R-2 (stack rows + `cloud-release.yml` line). Text only. | §4.3 | Diff review against §4.3, row by row | Every F/H/R row present; old versions kept as files; README index points at the new versions |
| 1 | C-2: optional `HOST` in `CloudEnv`; `main.ts` listens on `HOST ?? '0.0.0.0'` | §6.1, §4.2 | T2 (env parse: unset → undefined; `127.0.0.1` accepted) | T2 green; existing cloud tests green |
| 2 | C-1: `trustProxy: 'loopback'` only when `HOST` is loopback; `createTestCloud({ env })` | §6.1, §1.5 S3, §4.2 | T1 cases 1–3 (case 3: loopback remote + XFF → `request.ip` is `127.0.0.1` without HOST) | T1 green (case 1 `timeout: 30_000`) |
| 3 | C-3: `lib/release.ts` reads `RELEASE` (`new URL('../../../RELEASE', import.meta.url)`); missing → `'dev'`, invalid → boot fails; `CloudDeps.release`; health `version` | §6.2, §1.5 S1–S2 | T3 (reader table), T4 (health version) | T3, T4 green; `billing-settings.int.test.ts:133` passes `release: '0.0.0'` |
| 4 | C-6 part 1: `createPool(url, o?)` max 5, `connectionTimeoutMillis` 5000, `statement_timeout` 10000, `'error'` listener; `createMigrationPool(url)`; health query with typed `query_timeout: 2000` | §6.3 | T5 cases 1–4 | T5 1–4 green; `tsc` clean |
| 5 | C-6 part 2: `release(error)` at the 8 transaction sites | §6.3 (sites listed there) | T5 case 5 red before, green after | Every site listed in the commit with "destroyed on failure" |
| 6 | C-7: `tsx` from devDependencies to dependencies; lockfile | §6.4 | `pnpm install --frozen-lockfile` + gate | Gate green |
| 7 | H-1: `config/cloud-url.ts` `isInsecureCloudUrl`; one pino-format warn line after `loadHubConfig`, both phases | §6.13 | T6 unit table + boot tests (setup and provisioned phase) | T6 green; hub suite green |
| 8 | C-5 `cloud.env.example`; `pos-cloud.service`, dump unit/timer files, Caddyfile, `etc/` drop-ins (names per §7.6) | §6.5, §6.12 | `systemd-analyze verify` on the units locally (as run-1 did); `caddy validate` if available | Files match §6.12 text byte-for-byte where the spec gives it |
| 9 | `pos-cloud-cli`, `pos-cloud-psql`, `pos-cloud-set-db`; gate `checks` job: `shellcheck apps/cloud/deploy/bin/*` | §6.6, §6.7, §6.9 | T7 (shellcheck) red on a deliberately bad line once locally, then clean | Gate green with T7 |
| 10 | `pos-cloud-deploy` (lock fd form, steps 1–6, `--no-start`, `--unpack-only`, data-migration flags, `--rollback` guard) | §6.8, §3.1–§3.2 | T7; a local dry run of the argument checks (exit 2 cases) | T7 clean; every exit message in §6.8 present |
| 11 | `pos-cloud-dump` + units; laptop `pos-backup-pull` + user units; gate shellcheck appends the laptop script | §6.10, §6.11 | T7 | T7 clean |
| 12 | `setup.sh` (steps 1–12, `install -D`, `/run/sshd`, absent-only writes); gate shellcheck appends it; scripts committed `100755` | §6.12 | T7; `git ls-files -s` shows `100755` | T7 clean |
| 13 | `.github/workflows/cloud-release.yml` (manual, gate-green check, tag refuse, tarball, smoke test, shellcheck, publish, summary) | §6.9 | Workflow lint by `actionlint` if available; first real run is task 15 | Merged; ≤ 1 job (CI budget ≤ 18 concurrent) |
| 14 | Runbooks RB-1 update, RB-2 deploy, RB-3 restore/rebuild, RB-4 setup; laptop rule cited | §1.2, §3.3–§3.5, §6.11, §6.12, §7.2 | Review against design §3.4a, §3.6, §7, §8, §10.2, §14 | Every L check has a runbook step |
| 15 | Press `cloud-release.yml` on `main` | §10.2 | R1–R3 | A `cloud-<sha12>` release exists |
| 16 | Live: A record → box → `setup.sh` → DB → `set-db` → TLS check → first deploy → L1–L9 | §6.12, §10.3 | L1–L9 (L4b later) | Times written into RB-4; deploy note has its first line |

## Definition of Done
Spec §12 (DoD): T1–T7 green in the gate; R1–R3 green on a real release; L1–L9 done on the box (L4b excluded); foundation/HPA/README/CLAUDE.md bumped; runbooks merged; the owner holds the emergency sheet.
