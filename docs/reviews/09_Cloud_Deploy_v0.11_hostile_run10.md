# 09 Cloud Deploy v0.11 — hostile review, run 10

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.11.md` (branch `spec/cloud-deploy`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7 (§6.1, §8.1–§8.4, §14), CLAUDE.md, run 9 (`09_Cloud_Deploy_v0.10_hostile_run9.md`), `apps/cloud/src/db/migrations/` (all 31 files).
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read the whole spec once, end to end, then the design sections it cites. Local check under `/tmp/r10` (removed afterwards, temp OS users removed): a throw-away PostgreSQL 16.15 cluster on a Unix socket, port 5498 (port 5433 not touched), `age` 1.x. All 31 real migrations applied as a non-superuser `dbmasteruser` owner, plus a 300 000-row scratch table (11.7 MB encrypted dump). Web: Ubuntu community wiki "PostgreSQL" (read 2026-12-16; page date not shown).

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 2 Minor / 1 Nit.

All three run-9 findings are fixed. The new dump check is right: I tested it hard and it catches every broken file. The new drill form has two gaps: `createdb` fails on a fresh laptop, and "counts with the live DB" does not say where the live numbers come from or when.

---

## Run 9 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP9-1 | Minor | FIXED | §7.2 "Dump check (L6, monthly)": `set -o pipefail; age -d -i <key file> pos-<date>.age \| pg_restore -f /dev/null` → exit 0. S10 records the change from design §8.2 / §14 and its reason. L6 points at it. No `--list` is left as a check (only in S10 and §12.13, as history). Local test below confirms it. |
| SP9-2 | Minor | FIXED (two gaps in the new text: SP10-1, SP10-2) | §7.2 "Drill restore": `createdb posdrill`, pipe restore, counts, `dropdb posdrill`. §6.11 install line: `age`, `openssh-client`, `libnotify-bin`, PostgreSQL 16+ client and server, PGDG `postgresql-16` for Ubuntu 22.04. |
| SP9-3 | Nit | FIXED | S9 now names design §6.1 and §8.1 and says the `cloud.env` copy is dropped. "Box rules" are on their own line in §7.2. |

---

## New findings

### SP10-1 — Minor — §7.2 drill / §6.11 laptop install: `createdb posdrill` fails on a fresh laptop

**Evidence.**
- §7.2 drill form starts with `createdb posdrill`, run as the developer. §6.11's install line installs the PostgreSQL 16 server but creates no database role.
- A fresh Ubuntu/Debian PostgreSQL install has only the `postgres` role. Local connections use the OS user name with peer auth. The Ubuntu wiki "PostgreSQL" (read 2026-12-16) says only `postgres` can connect on a fresh install, and creates a role for the login user first.
- Local test: an OS user with no role runs `createdb posdrill` → `FATAL: role "dev10" does not exist`, exit 1. So L8 (a go-live gate) stops at its first command, and the runbook writer must guess the fix (a superuser role, `sudo -u postgres` for every command, or a password).
- After `create role dev10 login createdb` (no superuser): `createdb posdrill`, `age -d -i key big.age | pg_restore --no-owner --no-privileges -d posdrill` → status `0 0`; counts read; `dropdb posdrill` → 0. A CREATEDB-only role is enough for a dump made by the non-superuser `dbmasteruser`.

**Fix.** Add to §6.11's laptop install line, after the packages: "once: `sudo -u postgres createuser --createdb "$USER"` (the drill's `createdb`, `pg_restore`, `psql` and `dropdb` then run as you, over the local socket, with no password)."

### SP10-2 — Minor — §7.2 drill: "compare counts … with the live DB" has no source and no time

**Evidence.**
- §7.2: "compare counts of branches, menu items and staff with the live DB". The laptop cannot reach the live DB (private mode). The spec gives no command for the live numbers.
- The newest laptop file is last night's 22:40 UTC dump. The live DB is "now". Any config edit since then (an owner adding a menu item; the developer entering the pilot menu on go-live day, when L8 runs) makes the counts differ. The check then fails on a good dump, or the operator learns to ignore it. The drill repeats every 6 months (design §8.3), when owner edits are daily.
- Design §8.3 step 4 says only "same counts", carried over from step 2 (a PITR copy 10 minutes old, compared with live on the box).
- The form also does not say what exit status counts as success. `pg_restore` without `--exit-on-error` goes on after an error and exits 1 at the end.

**Fix.** Write the drill form in this order: on the box `sudo systemctl start pos-cloud-dump.service`; right after it ends, `sudo pos-cloud-psql -tAc "select (select count(*) from branches), (select count(*) from menu_items), (select count(*) from staff)"` and write the three numbers down; on the laptop run `~/.local/bin/pos-backup-pull` by hand; then `createdb posdrill`; `set -o pipefail; age -d -i <key file> <the new pos-<date>.age> | pg_restore --no-owner --no-privileges -d posdrill` → exit 0; the same `select` with `psql -d posdrill -tAc` → the same three numbers; `dropdb posdrill`. (The table names `branches`, `menu_items`, `staff` exist in migrations 0001/0002.) Do the whole step inside the night window or another quiet time, so no edit lands between the dump and the count.

### SP10-3 — Nit — §12.11: the SP7-1 row breaks the table

**Evidence.**
- §12.11 row SP7-1: `` `a && b || c` fails ShellCheck (SC2015) ``. In GitHub Markdown, a `|` inside a code span still splits table cells unless escaped.
- Rendered with `marked` (GFM): the row becomes `SP7-1 | Minor | "`a && b" | ""`; the Outcome column is empty and the rest is dropped. A table-shape check over the whole spec finds this as the only row with the wrong cell count (7 pipes, header 5).

**Fix.** Write it as `` `a && b \|\| c` `` (escaped pipes), or as "`a && b`-or-`c` form".

---

## YAGNI check of v0.11 additions

| Addition | Verdict | Why |
|---|---|---|
| S10 full-read dump check | KEEP | Same one command as before, different flag; `--list` passed broken files and false-failed good ones. |
| Named drill DB `posdrill` | KEEP | One name, so the `dropdb` target is never a guess. |
| Laptop package line (incl. PostgreSQL 16 server) | KEEP | The server is used only by the drill, but design §8.3 step 4 requires a local PostgreSQL 16 restore. The dump check alone needs only the client. |
| S9 / §7.2 wording split | KEEP | Text only. |

Nothing in v0.11 goes beyond a 3-branch pilot.

---

## Verified correct

- **`pg_restore -f /dev/null` from a pipe reads every data block.** The box writes `pg_dump -Fc | age`, so the archive has no data offsets and `pg_restore` must read the data in order. Results (pipe status `age pg_restore`), 11.7 MB encrypted dump:
  - good file → `0 0`;
  - encrypted file cut to 50 %, 97 %, and minus 100 bytes → `1 1` (`age`: "failed to decrypt and authenticate payload chunk"; `pg_restore`: "could not read from input file: end of file");
  - one byte zeroed in the middle → `1 1`;
  - plaintext dump cut to 50 %, 90 %, 99 % and minus 1000 bytes, then encrypted whole (age is happy) → `0 1`: `pg_restore` alone still catches it. The last archive entries are FK constraints after all table data, so a cut at the very end is caught too.
  - Same minus-1000-bytes file with `pg_restore --list` → `141 … 0`: confirms S10's reason.
  - `-f` is required: since PostgreSQL 12 `pg_restore` needs `-d` or `-f`; `-f /dev/null` satisfies it and needs no server. So the dump check needs only the client package.
- **Drill restore as a non-superuser.** With a CREATEDB role, a dump of all 31 real migrations made by non-superuser `dbmasteruser` restores with `--no-owner --no-privileges` at exit `0 0`. Migrations hold no `CREATE EXTENSION`.
- **Laptop packages.** `age`, `openssh-client`, `libnotify-bin` are the right Ubuntu/Debian names; `postgresql-16` (PGDG for 22.04, Ubuntu's own on 24.04) pulls `postgresql-client-16`. "16 or newer" is the right rule (PG 16 `pg_dump` writes archive 1.15).
- **No other `--list` dependence.** §6.10's nightly checks are size checks only (the box has no private key, so it cannot decrypt). L6 and RB-2's monthly check use the §7.2 form; task 14 cites the §7.2 rule, and the spec wins over design §8.2 / §14 (header).
- **S9.** Code claims re-read in run 9 still hold; the text now covers design §6.1 ("copies of the env values") and §8.1 ("`cloud.env` (copy in the password manager)"); §7.2's password-manager list matches S9.
- **Consistency sweep.** Changelog v0.11, header ("runs 1–9, §12.5–§12.13") and §12.13 (2 Minor / 1 Nit) agree with run 9. L6 and L8 cite the §7.2 rule; task 14 does too. T1–T7, R1–R3, L1–L9 (+ L4b) match across §10, §11 and §12.1. Every other table in the spec has a consistent cell count.
