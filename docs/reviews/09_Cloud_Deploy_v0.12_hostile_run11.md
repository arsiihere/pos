# 09 Cloud Deploy v0.12 — hostile review, run 11

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§8.2, §8.3, §8.4), CLAUDE.md, run 10 (`09_Cloud_Deploy_v0.11_hostile_run10.md`), `apps/cloud/src/db/migrations/` (all 31 files).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end, then design §8.3 and the migrations. Local check under `/tmp/r11` (removed afterwards; temp OS users removed): a throw-away PostgreSQL 16 cluster on a Unix socket, port 5497 (port 5433 not touched), `age` 1.x, Ubuntu 24.04. GFM table check with `marked`. Web: Ubuntu manpage `pg_wrapper(1)` for noble (stored copy dated 2026-11-19, read 2026-12-16).

**Verdict: APPROVE** — 0 Blocker / 0 Major / 0 Minor / 1 Nit (the Nit can be fixed in the spec or carried into RB-4).

All three run-10 findings are fixed. I ran the new drill form end to end and it works as written. The only new item is a small gap on a laptop that already has an older PostgreSQL cluster.

---

## Run 10 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP10-1 | Minor | FIXED | §6.11 install line: "once, `sudo -u postgres createuser --createdb "$USER"`". `$USER` is expanded by the caller's shell before `sudo`, so the role gets the developer's name. Local test: a CREATEDB-only role made this way runs `createdb posdrill`, the pipe restore, `psql` and `dropdb` over peer auth with no password. A second run fails with "role already exists"; the text says "once", so that is fine. |
| SP10-2 | Minor | FIXED | §7.2 drill form: hand dump on the box (`sudo systemctl start pos-cloud-dump.service`), counts taken there right after, hand pull, `createdb posdrill`, `pipefail` pipe restore with `--exit-on-error` → exit 0, same query on `posdrill`, `dropdb`. Source, timing and exit status are all stated. Tested below. |
| SP10-3 | Nit | FIXED | §12.11 row SP7-1 now reads `` `a && b \|\| c` ``. Rendered with `marked` (GFM): the row has 4 cells and the code span shows two plain pipes (the backslashes are removed). A cell-count check over every table in the spec finds 0 bad rows. No other table cell holds a `|` (the other code spans with pipes are in prose, where they are harmless). |

---

## New findings

### SP11-1 — Nit — §6.11 / §7.2: on a laptop with an older PostgreSQL cluster, the drill does not run against PostgreSQL 16

**Evidence.**
- §6.11 covers Ubuntu 22.04 with "use the PGDG apt repo `postgresql-16`". If the laptop already has Ubuntu's own `postgresql-14` (cluster `14/main` on port 5432), installing `postgresql-16` creates `16/main` on the next free port, not 5432.
- The drill commands (`createuser`, `createdb`, `pg_restore -d`, `psql -d`, `dropdb`) pass no host or port. `pg_wrapper(1)` (Ubuntu noble manpage, stored copy 2026-11-19): with several local clusters and no `PGCLUSTER` / `PGPORT` / `~/.postgresqlrc`, "the one listening on the default port 5432 will be selected". So the role and `posdrill` land in the 14 cluster.
- Result: either the restore fails with a confusing error (a 14 `pg_restore` cannot read archive 1.15 from `pg_dump` 16), or it silently proves a restore into 14, not the "local PostgreSQL 16" that design §8.3 step 4 and §6.11 require. Also, the next free port is often 5433, the port CLAUDE.md gives the developer's `pos-pg-test` container.
- On a laptop that has no other cluster, nothing goes wrong. That is why this is a Nit.

**Fix.** Add to §6.11, after the packages: "`pg_lsclusters` must show a 16+ cluster `online` on port 5432. If an older cluster holds 5432, run the `createuser` line and every drill command with `PGCLUSTER=16/main` set (for example `export PGCLUSTER=16/main` at the start of the drill session)." One sentence; no new tool.

---

## YAGNI check of v0.12 additions

| Addition | Verdict | Why |
|---|---|---|
| `createuser --createdb "$USER"` once | KEEP | Without it the drill's first command fails. One line, minimum privilege (no superuser). |
| Hand dump + counts on the box at dump time | KEEP | The only way the drill's "same counts" check can pass on a good dump. Uses the existing unit; no new script. |
| `--exit-on-error` on the drill restore | KEEP | Makes "exit 0" mean "no error". Without it `pg_restore` goes on and exits 1 at the end, which is harder to read. |
| Escaped pipes | KEEP | Text only. |

Nothing in v0.12 goes beyond a 3-branch pilot.

---

## Verified correct

- **Table names.** `staff` and `branches` are created in `0001_platform.sql` (lines 28, 55); `menu_items` in `0002_restaurant_setup.sql` (line 98). All are in `public`. No migration creates a role, a policy, row-level security or an extension, so the same `count(*)` sees the same rows as `dbmasteruser` on the box and as the laptop user on `posdrill`.
- **Soft-deleted rows.** `count(*)` counts all rows, archived or not, on both sides, and `pg_dump` copies all rows. Local test: 2 of 120 menu items archived → `3|120|40` on the source and on `posdrill`.
- **Drill restore, exactly as written.** All 31 migrations applied as a non-superuser `dbmasteruser` owner of `pos`, plus 3 branches, 120 menu items, 40 staff. `set -o pipefail; pg_dump -Fc | age -R pub` → 185 KB file. As a CREATEDB-only laptop role: `createdb posdrill`; `age -d -i key d.age | pg_restore --no-owner --no-privileges --exit-on-error -d posdrill` → pipe status `0 0`; same query → `3|120|40`; `dropdb posdrill` → 0. `--exit-on-error` from a pipe works; `--no-owner` makes the laptop user own every object, and `--no-privileges` drops grants, so no box role is needed on the laptop.
- **Hand dump reaches the hand pull.** `age` picks a new random file key on every run: two dumps of the same unchanged DB give different SHA-256 values (tested). So after `systemctl start pos-cloud-dump.service` the laptop's "same hash → no new file" rule (§6.11 step 3) never drops the hand dump; the pull always saves it. The box writes `pos-<UTC date>.age` and re-points `latest.age` with `mv` + `ln -sfn` (§6.10 step 4), so a second dump on the same day simply replaces that day's file. `systemctl start` of a `Type=oneshot` unit waits for the end and returns non-zero on failure, so a failed hand dump is seen at once (and `latest.age` stays on the last good file). If the 22:40 UTC timer fires while the hand dump runs, systemd does not start the unit a second time.
- **Counts after the dump ends.** `pg_dump` reads one snapshot taken when it starts; the counts are read seconds later. The §7.2 rule "no config edits until the drill ends" covers that gap (it is stricter than needed, which is harmless).
- **Box count command.** `sudo pos-cloud-psql -tAc '…'` passes `-tAc` and the query straight to `psql` (§6.6); the query has no inner single quotes; `-A` prints `n|n|n` on both sides.
- **Drill matches design §8.3 step 4** ("newest laptop dump into a local PostgreSQL 16 … `--no-owner --no-privileges`; same counts"), with the added flags and the §7.2 decryption rule.
- **Consistency sweep.** Header ("runs 1–10", §12.5–§12.14), changelog v0.12 and §12.14 (2 Minor / 1 Nit) agree with run 10. L6 and L8 cite the §7.2 laptop rule; task 14 does too. T1–T7, R1–R3, L1–L9 (+ L4b) match across §10, §11 and §12.1. Every table has a consistent cell count when rendered as GFM.
