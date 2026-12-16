# 09 status board

Plan: `docs/plans/09-plan.md`. Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (APPROVED, owner 2026-12-16).

## Tasks
| # | Task | State | Commit / PR |
|---|---|---|---|
| 0 | Spec bumps (F-1…F-9, HPA v1.20, README R40, CLAUDE.md R-2) | done | 931bb55 |
| 1 | C-2 `HOST` | done | 971d902 |
| 2 | C-1 `trustProxy` | done | 678fc75 |
| 3 | C-3 `RELEASE` + health version | done | 63aacba |
| 4 | C-6 pool settings | done | b773144 |
| 5 | C-6 `release(error)` | done | 0cbc37f |
| 6 | C-7 `tsx` dependency | done | 1205e77 |
| 7 | H-1 hub warning | done | b98383f |
| 8 | Box config files | done | 1213fa9 |
| 9 | Wrappers + gate shellcheck | done | dfc052a |
| 10 | `pos-cloud-deploy` | done | 764ca54 |
| 11 | Dump + laptop pull | done | dbb6cc7 |
| 12 | `setup.sh` | done | a08fc61 |
| 13 | `cloud-release.yml` | done | d97c8ed |
| 14 | Runbooks | done | 362f7e3 |
| 15 | First CI release | todo (ops) | |
| 16 | Live setup + L1–L9 | todo (ops) | |

## Deviations (AD-n)
| # | Deviation | Kind | Goes to |
|---|---|---|---|
| AD-1 | Task 12: `setup.sh` step 10 uses `systemctl try-reload-or-restart ssh` instead of `systemctl reload ssh`. On Ubuntu 24.04 ssh is socket-activated, so an idle box may have no running `ssh.service`, and a plain `reload` would fail and stop setup under `set -e`. Same effect when it runs (reload); a no-op when it does not (new connections read the new config). `sshd -t` still runs first; on failure the drop-in is removed and setup stops. | command detail, no behaviour change | spec §6.12 step 10, at the as-built review |

Note: `test/owner-pages.int.test.ts` needs `apps/client` built first (`pnpm --filter @pos/client build`, as the gate does); locally without the build it fails with 404, unrelated to 09.
