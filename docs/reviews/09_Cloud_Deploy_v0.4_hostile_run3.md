# 09 Cloud Deploy v0.4 — hostile review, run 3

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.4.md` (branch `spec/cloud-deploy`, head `4e11217`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7, foundation v1.19 (§6.7–§6.9, lines 1819–1823), README (R26, R34), CLAUDE.md, run 2 (`09_Cloud_Deploy_v0.3_hostile_run2.md`), and the cited code.
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read everything, including the v0.3 → v0.4 diff. Local checks on Ubuntu 24.04 under `/tmp`, removed afterwards: `install` into a missing folder, and the file lists of the noble `systemd` and `openssh-server` packages (`apt-get download` + `dpkg -c`). Port 5433 was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 3 Minor / 3 Nit.

v0.4 fixes most of run 2. Three run-2 items are only partly done (SP2-2, SP2-6, SP2-11). The new problems are small, but two of them would make the first live setup fail on the box: the drop-in install and the certificate timing.

---

## Run 2 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP2-1 | Minor | FIXED | F-8 now replaces both `:1820` and `:1821`, with a marker on each. I checked the line numbers: 1819 is the "Cloud (PostgreSQL)" header, 1820 the deploy-step line, 1821 the `no-transaction` line, 1822 expand/contract. The new text matches `main.ts:15` and `migrate.ts:63-79` (one `BEGIN`/`COMMIT` per file, no marker read). |
| SP2-2 | Minor | PARTIAL | §6.9 step 7 says the gate command grows at tasks 9, 11 and 12. But §11 rows 11 and 12 do not list `.github/workflows/gate.yml` in their Files column. CLAUDE.md says "Don't touch files outside the current task", so an agent may skip the append. See SP3-6. |
| SP2-3 | Minor | FIXED | §6.8 step 4 prints the note line right after the links change. Step 5's FAILED text says the line still goes into the note. (A second source of the line in CI is SP3-5.) |
| SP2-4 | Minor | FIXED | §1.2 and §10.4 say F-1–F-9 and the HPA row; DoD says T1–T7; "SP-12"; HPA → v1.20; L4b is not a go-live gate. Two small leftovers are in SP3-6. |
| SP2-5 | Nit | FIXED | Hash written first, then one `mv` on the same filesystem; a folder without a hash gets a clear exit. (Cleanup of the temp folder is SP3-3.) |
| SP2-6 | Nit | PARTIAL | §6.12 now waits for DNS before the first deploy. But it puts the A record **after** setup and the DB, so Caddy has been failing and backing off by then. See SP3-1. The run-2 sentence for a rebuild on a new IP (RB-3) was not added. |
| SP2-7 | Nit | FIXED | Exit 1 "cannot reach the database" in step 2 and in `--rollback`; the rollback query is spelled out. |
| SP2-8 | Nit | FIXED | `timedatectl show -p Timezone --value`; `install -d -m 0755 /run/sshd` before `sshd -t`. |
| SP2-9 | Nit | FIXED | One wording, "first line exactly `-- data-migration`", in S6, F-8, §6.8 step 3 and §6.9 step 4. |
| SP2-10 | Nit | FIXED | Step 2 refuses when the DB has a migration name not in `RELEASE.migrations`. It covers normal deploys and `--no-start`. |
| SP2-11 | Nit | PARTIAL | `etc/` file names and target paths are exact (§6.12 step 6, §7.6), and `mkdir -p "$DIR"` is in §6.11. The second bullet is missing. Nothing says the scripts are committed executable. See SP3-4. |
| SP2-12 | Nit | FIXED | `createMigrationPool(url)` has no options; 5 s connect timeout is fixed inside. |

---

## New findings

### SP3-1 — Minor — §6.12 "How it reaches the box": the A record comes too late, so the first deploy's health check can fail on a healthy app

**Evidence.**
- Setup step 10 installs the `pos.linecard.co` Caddyfile and reloads Caddy. From that moment, Caddy tries to get a certificate.
- The bootstrap order then is: create the DB → `pos-cloud-set-db` → A record → wait for `dig` → first deploy. Until the A record exists, every ACME challenge fails.
- Caddy does not retry right away once DNS is fixed. After a failure it backs off exponentially. Caddy's docs say: up to "1 day between attempts", for up to 30 days (caddyserver.com/docs/automatic-https, "Errors", stored copy 2026-12-15, read 2026-12-16). certmagic's `retryIntervals` go 1, 2, 5, 10, 20, 30 minutes, then hours up to 6 h (`caddyserver/certmagic` `async.go` on `master`, stored copy 2026-12-13, read 2026-12-16).
- So after setup, a DB create and a DNS change, Caddy's next try can be 30 minutes to hours away. The spec's own note ("Caddy can only get its certificate … once it does") suggests it happens as soon as DNS resolves. It does not.
- §6.8 step 5 uses `curl --resolve … https://pos.linecard.co/v1/health` for 60 s. Without a certificate the TLS handshake fails, so it prints `FAILED`. L3 fails, and the operator is pointed at "retry, rollback or restore" at go-live, although the app is fine.
- The static IP exists before setup (RB-4 console steps). So the A record can come first at no cost. Design §14 RB-4 also lists the A record among the early steps.

**Fix.**
- In §6.12: put "Namecheap A record `pos` → the static IP; wait until `dig +short pos.linecard.co` shows it" **before** `sudo <tmp>/apps/cloud/deploy/setup.sh`.
- Before the first deploy, add one check: `curl -sS -o /dev/null --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/` must complete the TLS handshake (any HTTP status). If it does not, run `sudo systemctl restart caddy` and check again.
- Add one sentence for RB-3 (rebuild on a new IP): until DNS moves and Caddy has its certificate, check `curl http://127.0.0.1:3000/v1/health` instead.

### SP3-2 — Minor — §6.12 step 6: `install` into two folders that do not exist on Ubuntu 24.04

**Evidence.**
- Step 6 says "`install -o root -g root`" to these targets, among others:
  - `/etc/systemd/system/apt-daily-upgrade.timer.d/pos.conf`
  - `/etc/systemd/journald.conf.d/pos.conf`
- Neither folder ships with Ubuntu 24.04. The noble `systemd` package (255.4-1ubuntu8.19) ships `/etc/systemd/` with `journald.conf` and `system/`, but no `journald.conf.d/`. No package ships the timer drop-in folder. `openssh-server` (1:9.6p1-3ubuntu13.20) does ship `/etc/ssh/sshd_config.d/`, and `/etc/apt/apt.conf.d/` exists, so those two targets are fine. (Checked locally with `apt-get download` + `dpkg -c`, 2026-12-16.)
- Without `-D`, GNU `install` fails: `install: cannot create regular file '…/nodir/pos.conf': No such file or directory`, exit 1. I checked this locally. With `install -D` it works.
- Under `set -euo pipefail`, setup stops at step 6 on a fresh box. ShellCheck cannot catch it. Only the live run (L1) would.

**Fix.** Step 6: "`install -D -o root -g root -m 0644`" for the four `etc/` files. Or create the two folders first with `install -d -m 0755`. The same applies to any other target folder that may be missing.

### SP3-3 — Minor — §6.8 steps 1–4: nothing removes `/opt/pos-cloud/.tmp-<sha12>` after a refusal

**Evidence.**
- Step 1 downloads and untars "into a temp dir". Step 4 names that folder `/opt/pos-cloud/.tmp-<sha12>` and moves it to `releases/<sha12>/`.
- Between the untar and the move, there are several expected exits:
  - step 2: "cannot reach the database";
  - step 2: "database has migrations this release does not know";
  - step 3: "re-run with --data-migration", then "take a manual DB snapshot … then re-run with --data-migration --snapshot-taken".
- The step 3 path is the **normal** flow for a data-migration release. It runs the script two or three times in a row.
- The spec gives no `trap` and no "remove it first" rule for `.tmp-<sha12>`, or for the download temp dir.
- Two easy ways to build this go wrong:
  - `mkdir` the folder under `set -e`: the second run dies on "File exists". The message says nothing useful.
  - untar over the old folder: it works, but every refused run leaves its folders behind. §3.2's cleanup only looks in `releases/`, so they stay for good. Each one holds a full release with `node_modules` (~27 MB+).
- §9 says exit 1 means "nothing changed". A leftover folder outside `releases/` breaks that promise a little.

**Fix.** One rule in step 1: "untar straight into `/opt/pos-cloud/.tmp-<sha12>` (`rm -rf` it first); a `trap` removes it and the download dir on any exit until the `mv` in step 4, then `trap - EXIT`."

### SP3-4 — Nit — §6.12, §6.11: the scripts are never said to be committed executable (run-2 SP2-11, second bullet)

**Evidence.**
- The bootstrap runs `sudo <tmp>/apps/cloud/deploy/setup.sh` straight from the unpacked tarball. Later runs use `sudo /opt/pos-cloud/current/apps/cloud/deploy/setup.sh`. The laptop runs `pos-backup-pull` from its unit.
- `git archive` keeps the git mode. A file written by an agent is `100644` unless someone marks it. Then `sudo` says "command not found" on the box.
- The hub's `ship-client.sh` is `100755` (`git ls-files -s apps/hub/deploy`).
- Setup's own `install -m 0755` only covers `bin/*` after setup has already started. It cannot help setup itself.
- v0.4 §12.6 lists SP2-11 as fixed, but no text says this. I searched for `chmod`, `100755` and `executable` and found nothing.

**Fix.** In §6.12 Files and §6.11 Files: "committed executable (`git update-index --chmod=+x`): `bin/*`, `setup.sh`, `laptop/pos-backup-pull`". Task 9, 10, 11, 12 rows: same note.

### SP3-5 — Nit — §6.9 step 9 vs §6.8 step 4: two sources for the deploy-note line

**Evidence.**
- §6.9 step 9 writes "the deploy-note line" into the CI run summary and says "the operator copies the line into the password manager".
- §6.8 step 4 now prints the line on the box, and step 5 says that one "goes into the note".
- §3.3 says the line ends with `<UTC date>`. CI can only know the build date. The deploy can be days later, or it may never happen.
- RB-2 (task 14) has to pick one. The two texts point different ways.

**Fix.** §6.9 step 9 shows only the deploy command and the SHA-256 (design §7.1 step 6). The note line comes only from `pos-cloud-deploy` (§6.8 step 4). RB-2 copies that one.

### SP3-6 — Nit — small label and table drift

- §11 rows 11 and 12: add `.github/workflows/gate.yml` to Files and "append to the gate `shellcheck` step" to the task text (SP2-2).
- §10.4 has no row for the CI workflow. R1 (gate-green and `main` refusal) and R3 (release `shellcheck`) map to nothing. Add "CI `cloud-release.yml` | R1, R2, R3".
- §6 headings: "6A — …" (line 176) and "Batch 2 — …" (line 273). Use "6A" / "6B", or drop both.
- §12.1 DoD says "L1–L9 done on the box", but L4b is "not a go-live gate" and is recorded in RB-2. Say "L1–L9 (L4b at the first later migration release, RB-2)".
- §1.5 S2 says the deploy script parses `RELEASE` "via `node -p`". Setup also installs `jq`, and nothing in the spec says what uses it. Pick one tool for every `RELEASE` read in `pos-cloud-deploy` (step 1 `sha12`, step 2 `migrations`, step 4 last migration, `--rollback`'s `previous/RELEASE`). If it is `node -p`, drop `jq` from setup step 2.

---

## YAGNI check of v0.4 additions

| Addition | Verdict | Why |
|---|---|---|
| DB-newer-than-release guard (§6.8 step 2) | KEEP | One comparison on data step 2 already reads. It stops a crash-loop from a mistyped R or an older re-deploy. |
| Hash file first, then one `mv` | KEEP | Same work in a different order. |
| Guard for a folder without `.sha256` | KEEP | One line. It still fires if a cleanup crashes between its two deletes. |
| Note line printed at link change | KEEP | It is needed for restore after a FAILED deploy. |
| `install -d /run/sshd` | KEEP | One line. It removes a false abort. |
| Gate `shellcheck` growing per task | KEEP | It is the cheapest way to keep each PR green. |

Nothing in v0.4 goes beyond a 3-branch pilot.

---

## Verified correct

- **F-8 vs the foundation.** Lines 1819–1823 are the header, the deploy-step line, the `no-transaction` line, expand/contract, and the tenant-index rule. F-8 replaces exactly 1820–1821. No other line in foundation v1.19 says cloud migrations are a deploy step (`grep` for "deploy step", "never on app boot", "advisory lock"). The `schema_migrations (version, name, checksum, applied_at)` text matches `0001_platform.sql:1-2`.
- **Rollback query and column types.** `schema_migrations.version` is `INT PRIMARY KEY` (`0001_platform.sql:1`). `name` is `TEXT` and holds the bare file name (`migrate.ts:70-71, 90-92`). Versions are checked to be 1…N with no gaps (`migrate.ts:95-98`). So `order by version desc limit 1` gives the newest migration, and comparing last names is enough. `0001` creates the table inside its own transaction, so a first deploy on an empty DB sees `to_regclass(…) is null` → `f`, as step 2 expects.
- **Deploy step order.**
  - First deploy, empty DB: step 2 → `f`, empty list, the guard cannot fire, step 3 applies to the new files, then links, line, restart.
  - Retry: `current` = sha12, so links are unchanged, no line is printed (the first run printed it), and step 3 is skipped. The DB is a subset of `RELEASE`, so the guard passes.
  - `--no-start` on a restore: R matches the DB, so it passes. A mistyped older R is refused. A roll-forward D passes.
  - `--unpack-only` skips steps 2–3 and stops after the `mv`.
  - A step 3 refusal logs a journal line first. A later retry takes the **newest** line for that sha12, which is the real deploy's, so it is still right.
- **§3.3 / §3.4 vs the new line.** Format `<sha12> <sha256> <last migration name> <UTC date>` is the same in §3.3, §6.8 step 4 and design §14 RB-2. A FAILED deploy whose boot committed only part of its migrations leaves the DB on an intermediate name. That matches no line, so §3.4 step 4 applies (design §7.3, "no release matches"). That is consistent.
- **Bootstrap vs `pos-cloud-set-db`.** Setup step 5 writes `cloud.env` (with a `DATABASE_URL=` line from the example) and the `[pos]` stub of `pg_service.conf`. Step 6 installs `pos-cloud-set-db`. Set-db replaces one line and one section of files that already exist. The order works (apart from SP3-1).
- **Setup install list.** §6.12 step 6, §7.6 and step 9 name the same four `etc/` sources and the same four targets. The bin and systemd names match §7.6.
- **`/run/sshd`.** `install -d` is harmless when the folder exists. `systemctl reload ssh` is the right unit on 24.04. During setup the operator is connected over SSH, so `ssh.service` is active.
- **ShellCheck on the runner.** The `ubuntu-24.04` image readme lists `shellcheck 0.9.0-1` (actions/runner-images `Ubuntu2404-Readme.md`, image 20261026.354.1, stored copy 2026-11-01, read 2026-12-16). The gate's `checks` job (id `checks`, name `typecheck + lint`) runs on `ubuntu-24.04`. Adding a step there adds no job, so the ≤ 18 concurrent-jobs rule is unchanged.
- **Cited code, unchanged since run 2.** `client.ts` is `new pg.Pool({ connectionString: url })`. `health/routes.ts` has `CLOUD_VERSION = '0.0.0'`. The 8 transaction sites are at `idempotency.ts:22, 64`, `system-context.ts:19`, `hub-registration/service.ts:37, 92` and `owner-auth/service.ts:176, 266, 357`. `IP_LIMIT = 30` is at `owner-auth/service.ts:31`. `boot.ts:113` is `loadHubConfig`, and `:131` sets `logger: false`. `createTestCloud` builds env from a fixed object (`test-cloud.ts:25-31`), so §4.2's `o.env` merge fits.
- **T1 case 1.** An unknown e-mail still does the dummy argon2 verify and is counted against the IP. A locked account answers `LOGIN_INVALID` too (`owner-auth/service.ts:157-160`). So 30 failures from one IP give `IP_LOCKED_OUT`, and the second IP still gets `LOGIN_INVALID`, whichever e-mail the test uses.
- **Secrets.** `openssl rand -base64 48` gives 64 characters, which passes the 32-byte check (`env.ts:4-5`).
- **README.** R40 is free, the 09 row says v0.4 DRAFT, and R26/R34 need a changelog and markers, which task 0 has. 00 HPA's newest file is v1.19, so v1.20 is the right target.
