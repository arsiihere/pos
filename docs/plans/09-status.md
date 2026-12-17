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
| 15 | First CI release | done | `cloud-e45f9cdf2963` (run 49694705014, owner pressed; 2026-12-16) |
| 16 | Live setup + L1–L9 | in progress | 2026-12-16: box `pos-cloud` (54.151.170.38, IPv4-only), DB `pos-db`, first deploy OK. L1 ✅ L2 (right password ✅, wrong-password check open) L3 ✅ L4 ✅ (L4b later) L5 ✅ L6 ✅ (dump 186 KB, pull, `check: 0`, forced failure exit 1 + desktop notification) L7 ✅ (`sudo reboot` → `up 1 min`, health ok) L8 open (before go-live) L9 open. Ops done 2026-12-17 (CloudShell): DB public off, backups on, backup window 23:00-23:30, maintenance mon:23:30-tue:00:00; email contact verified; alarms pos-db-storage-low, pos-db-cpu-high, pos-cloud-status, pos-cloud-burst-low; AWS Budget pos-cloud-monthly $35 (80 %/100 %); UptimeRobot on /v1/health every 5 min; secrets in Bitwarden (age key verified with `check: 0`), laptop files shredded. Still open: L2 wrong-password check, L8 restore drill, L9 hub, owner emergency sheet with the owner, L4b later. Deploy note line 1: `e45f9cdf2963 7c7ba007… 0031_pass_late_buzz.sql 2026-12-16T15:52Z`. |

## Deviations (AD-n)
| # | Deviation | Kind | Goes to |
|---|---|---|---|
| AD-2 | Live setup: DNS for `linecard.co` is served by **Cloudflare**, not Namecheap (registrar only). A record `pos` is **DNS only** (grey cloud). Runbooks updated. | ops fact | spec §1 header "DNS at Namecheap", design §0, at the as-built review |
| AD-3 | `pos-backup-pull` uses `ssh -T` (spec §6.11 step 1 has no `-T`): the box key is `restrict`ed, so a terminal request printed a harmless "PTY allocation request failed". Same transfer. | command detail | spec §6.11, at the as-built review |
| AD-4 | Caddyfile indented with tabs (`caddy fmt`); content unchanged. | format | none |
| AD-1 | Task 12: `setup.sh` step 10 uses `systemctl try-reload-or-restart ssh` instead of `systemctl reload ssh`. On Ubuntu 24.04 ssh is socket-activated, so an idle box may have no running `ssh.service`, and a plain `reload` would fail and stop setup under `set -e`. Same effect when it runs (reload); a no-op when it does not (new connections read the new config). `sshd -t` still runs first; on failure the drop-in is removed and setup stops. | command detail, no behaviour change | spec §6.12 step 10, at the as-built review |

Note: `test/owner-pages.int.test.ts` needs `apps/client` built first (`pnpm --filter @pos/client build`, as the gate does); locally without the build it fails with 404, unrelated to 09.
