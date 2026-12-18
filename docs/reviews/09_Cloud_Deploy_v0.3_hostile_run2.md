# 09 Cloud Deploy v0.3 — hostile review, run 2

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.3.md` (branch `spec/cloud-deploy`, head `6615c7d`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7, foundation v1.19 (§6.4, §6.7–§6.9), README (R1, R10, R26, R34), CLAUDE.md, run 1 (`09_Cloud_Deploy_v0.2_hostile_run1.md`), and the cited code.
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read everything. Ran local checks: a throw-away PostgreSQL 16 on port 5545 with pg 8.23.1, `tsc` with @types/pg 8.23.1, and ShellCheck from Ubuntu's apt. All of it lived under `/tmp` and was removed afterwards; the port-5433 test Postgres was not touched. Web facts are dated.

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 0 Major / 4 Minor / 8 Nit.

v0.3 fixes 23 of run 1's 24 findings in full. SP-1 is partly fixed: F-8 leaves the foundation contradicting itself. The new problems are small. Two are a broken gate at task 9 and a missing deploy-note line after a FAILED health check. The rest are label drift and wording that a coding agent would otherwise have to guess.

---

## Run 1 findings: status

| # | Sev | Status | Evidence |
|---|---|---|---|
| SP-1 | Major | **PARTIAL** | F-8 and F-9 are in §4.3 and task 0. But F-8 replaces only the first Cloud bullet of foundation §6.8. The second bullet (`:1821`) still makes `-- migrate:no-transaction` the rule, while F-8 says the runner does not support it. See SP2-1. |
| SP-2 | Major | FIXED | §6.12 "How it reaches the box": the bootstrap comes from the release tarball, `SRC=$(dirname "$(readlink -f "$0")")`, a re-run after `deploy/` changes, and no overwrite of `cloud.env`, `pg_service.conf`, `backup.pub` or `authorized_keys`. §6.8 step 6 prints the reminder. The tarball holds `apps/cloud/deploy/` (§6.9 step 5 packs all of `apps/cloud`). |
| SP-3 | Major | FIXED | §6.8 step 2 has the `to_regclass('public.schema_migrations')` guard and the "empty database" message. |
| SP-4 | Major | FIXED | §4.2 and §6.3: options with production defaults; tests use 200 ms / 300 ms and a local silent server. |
| SP-5 | Major | FIXED | T5 case 5. I checked it locally (pg 8.23.1, PG 16). After `release(new Error())` or `release(true)`, `totalCount` is 0 and the next `connect()` gets a different `pg_backend_pid()`. A pool warmed with one query goes from 1 to 0 after the fix and stays at 1 before it, so the test fails first. `registerHub` throws `REGISTRATION_CODE_INVALID` inside its transaction (`service.ts:53-55`), so the "bad input" route works. It has no test hook. |
| SP-6 | Major | FIXED | §6.11 `set -uo pipefail`, `fail()` with the notification and the 2-day check, and the forced failure in L6. (A missing `mkdir -p "$DIR"` is noted in SP2-11.) |
| SP-7 | Minor | FIXED | §6.13 writes one line before either phase, to `opts.logStream ?? process.stdout`, with tests for both phases. The H-1 row in §4.3 matches. Existing hub tests use `https://cloud.example` (`test/helpers/test-hub.ts:140`), so none of them gains the line. |
| SP-8 | Minor | FIXED | I ran `tsc --strict` on the exact §6.3 form against @types/pg 8.23.1. It passes. |
| SP-9 | Minor | FIXED | §4.2 adds `o.env`, and `billing-settings.int.test.ts:133` is in task 3. |
| SP-10 | Minor | FIXED | T1 case 3 uses a loopback `remoteAddress`, and L3 uses `ss`. |
| SP-11 | Minor | FIXED | `dbmasteruser` / `pos` appear in S7, §5, §6.5, §6.7 step 4 and the §6.12 stub. |
| SP-12 | Minor | FIXED | `releases/<sha12>.sha256` is checked on the skip path. (A crash window is noted in SP2-5.) |
| SP-13 | Minor | FIXED | The command is in `gate.yml`'s `checks` job (that is the job id; its name is `typecheck + lint`). But at task 9 it breaks the gate. See SP2-2. |
| SP-14 | Minor | FIXED | §6.12 step 10 runs `sshd -t` then reloads ssh, then `daemon-reload`, restarts the apt timer and journald, validates and reloads Caddy. |
| SP-15 | Minor | FIXED | The usage line, the S6 marker and the refusal are all in place. (The match rule is worded three ways; see SP2-9.) |
| SP-16 | Minor | FIXED | The `--rollback` guard is in §6.8, the §3.1 diagram and L4. |
| SP-17 | Minor | FIXED | R-2 is extended. |
| SP-18 | Nit | FIXED | The smoke test unpacks into `$RUNNER_TEMP/smoke`. |
| SP-19 | Nit | FIXED | `[::1]` is handled and an unparsable value warns. Both are in the unit table. |
| SP-20 | Nit | FIXED | §6.8 step 5 uses `curl --resolve`. (It depends on the certificate; see SP2-6.) |
| SP-21 | Nit | FIXED | The laptop key has a prompt, the writes happen only when the file is absent, and the RDS URL, the UTC check, the fstab line and the dropped group are all there. |
| SP-22 | Nit | FIXED | The setup actions, `GH_TOKEN`, a tag check (`gh release view` plus `git ls-remote`) and a quoted URL are all present. |
| SP-23 | Nit | FIXED | `--no-start` on `current` is in §3.1, mtime in §3.2, the lock exit code is 1, the hash has a regex, and S5 is listed. |
| SP-24 | Nit | FIXED | The text now says "about 2–5 s". |

---

## New findings

### SP2-1 — Minor — §4.3 row F-8: after task 0, foundation §6.8 contradicts itself about `-- migrate:no-transaction`
**Evidence.**
- Foundation v1.19 §6.8 Cloud has two bullets about running files:
  - `:1820` "Run as a deploy step … never on app boot".
  - `:1821` "Each file runs in a transaction, unless its first line is `-- migrate:no-transaction` (required for `CREATE INDEX CONCURRENTLY`)".
- F-8 replaces only the first bullet. Its new text adds "`-- migrate:no-transaction` is not supported by the runner yet."
- After task 0, the next bullet still sets that marker as the rule.
- `migrate.ts:239-253` wraps every file in `BEGIN`/`COMMIT` and never reads a marker.
- S6 also claims the first line for `-- data-migration`. The two markers would compete for the same line.

The expand/contract wording is fine. Rollback across any migration is refused (§6.8), which matches `MigrationUnknownVersionError` (`migrate.ts:231`). Expand/contract stays an API-compatibility rule for hubs.

**Fix.** F-8 also replaces `:1821`: "Each file runs in one transaction. The runner has no opt-out yet; `CREATE INDEX CONCURRENTLY` needs a runner change (a spec bump) first. A file that rewrites or deletes rows has `-- data-migration` as its first line (09 §1.5 S6)." Put a "Changed by 09" marker on both bullets.

### SP2-2 — Minor — §6.9 step 7, T7, §11 task 9: the `shellcheck` step turns the gate red at task 9
**Evidence.**
- Task 9 adds `shellcheck apps/cloud/deploy/bin/* apps/cloud/deploy/setup.sh apps/cloud/deploy/laptop/pos-backup-pull` to `gate.yml`.
- `setup.sh` is created in task 12, and `laptop/pos-backup-pull` in task 11.
- ShellCheck stops on a missing file with exit 2. I checked with Ubuntu's ShellCheck: `openBinaryFile: does not exist (No such file or directory)`, `exit=2`.
- So the PRs for tasks 9 and 10 cannot go green, and CLAUDE.md says "A PR merges only with the gate green".

**Fix.** Task 9 adds `shellcheck apps/cloud/deploy/bin/*` only. Task 11 appends `apps/cloud/deploy/laptop/pos-backup-pull`, and task 12 appends `apps/cloud/deploy/setup.sh`. The full command in §6.9 step 7 is the end state. Say this in §11 rows 9, 11 and 12.

### SP2-3 — Minor — §6.8 steps 5–6: a FAILED health check prints no deploy-note line, although the release is already `current`
**Evidence.**
- Step 4 has already switched the links and restarted the service.
- Step 5's FAILED path exits 1, and only step 6 prints the note line.
- The likeliest FAILED case is a slow migration, past the 60 s poll. Design §7.2 says downtime is "plus the migration time", which is longest for a `-- data-migration` release. The app then comes up a minute later on the new schema.
- If the operator watches it come up and stops there, the note has no line for this release.
- A later restore picks R from the note (§3.4 step 3). A DB whose last migration is this release's finds "no such line" and gets stuck in §3.4 step 4.
- The `--rollback` message also says to mark the newest line of a release that never got one.

**Fix.** Print the note line at the end of step 4 whenever the links changed (normal and `--no-start`). Step 5's FAILED text then says "`<sha12>` is current: add the note line above, then retry, roll back or restore (RB-2)". RB-2 states that a FAILED deploy still gets its line, and a rollback then marks it.

### SP2-4 — Minor — labels and counts that v0.3 did not carry through
**Evidence.**
- §1.2 "Spec text" still says "Foundation **F-1–F-7**".
- §10.4's last-but-one row says "F-1…F-7, R40, R-2 → task 0 diff review". That leaves F-8 (the most important foundation change here), F-9 and the H-1 text with no acceptance row. Task 0 and §12.2 say F-1–F-9.
- §12.1 DoD says "T1–T6 pass in the gate", but T7 (shellcheck) is in the gate too.
- §6.8 step 1 says "(S12 fix)", but this spec has no S12. It means run 1's SP-12.
- §6's heading still reads "Batch 1 (this draft)".
- Task 0 says "00 HPA bump (H-1)" with no target version (00 HPA is v1.19; README file-naming rule).
- L4's third check ("rollback across a migration → refused, on the second release that adds one") can only run if such a release exists before go-live. Nothing says what to do if none does.

**Fix.**
- §1.2 and §10.4 say F-1–F-9 and H-1.
- §12.1 says T1–T7.
- "(SP-12 fix)".
- Drop "(this draft)".
- "00 HPA v1.20 (H-1)".
- L4: "if no release adds a migration before go-live, run this check at the first one that does, and write the date into RB-4".

### SP2-5 — Nit — §6.8 steps 1 and 4: a crash between the move and the hash write leaves a folder that blocks every later run
**Evidence.** Step 4 moves the tree in, then `chown`s it, then writes `releases/<sha12>.sha256`. A crash or Ctrl-C between those steps leaves `releases/<sha12>/` without its hash. Step 1 then takes the "already exists" path. It has nothing to compare against, so it exits 1 every time, and no runbook says what to do.
**Fix.** Write `releases/<sha12>.sha256` (via a temp file plus `mv`) **before** moving the folder in. Or: a folder without a `.sha256` counts as absent, so it is deleted and downloaded again.

### SP2-6 — Nit — §6.8 step 5: `curl --resolve` proves this box only once Caddy holds a certificate
**Evidence.** `--resolve pos.linecard.co:443:127.0.0.1` makes curl talk to this box's Caddy with SNI `pos.linecard.co`. That works only after Caddy got a Let's Encrypt certificate. Caddy can get one only while the A record points at this box, because the ACME challenge goes to whatever DNS says. So "whatever DNS says" is true for later deploys but not for:
- a first deploy made before the A record moves;
- a rebuild on a new IP (design §8.4). That path uses `--no-start`, so the script does not check it, but RB-3's manual check meets the same limit.

**Fix.** One sentence in §6.8 step 5 and RB-4/RB-3: "needs the A record on this box first (Caddy's certificate); on a new IP, check `http://127.0.0.1:3000/v1/health` until DNS moves". RB-4's order is A record → setup → `pos-cloud-set-db` → first deploy.

### SP2-7 — Nit — §6.8 steps 2 and `--rollback`, §9: DB read failures exit with psql's code 2, which §9 reserves for usage errors
**Evidence.**
- Under `set -e`, a failed `pos-cloud-psql -tAc …` (DB down, wrong password) ends the script with psql's exit code. psql uses 2 for a bad connection.
- §9 says `2` means "usage error".
- The rollback guard also does not say how it reads the DB's last migration. The query exists only in §3.4 step 2.

**Fix.** Wrap each DB read so a failure prints "cannot read the database's migrations: nothing changed" and exits 1. The rollback guard reads `select name from schema_migrations order by version desc limit 1` through `pos-cloud-psql` (§3.4 step 2), compares it with `previous/RELEASE` `.migrations[-1]` (`jq -r '.migrations[-1]'`), and refuses if the DB cannot be read.

### SP2-8 — Nit — §6.12 steps 1 and 10: two command details
- `timedatectl show -p Timezone` prints `Timezone=Etc/UTC`, not `Etc/UTC`. Write `timedatectl show -p Timezone --value` = `Etc/UTC`.
- As root, `sshd -t` fails with "Missing privilege separation directory: /run/sshd" when `/run/sshd` does not exist. That happens on Ubuntu 24.04 when the ssh service is not running. Ubuntu called this expected behaviour and closed Launchpad bug 2107356 as Invalid on 2025-04-16 (snapcraft.io bug-list archive, stored copy dated 2026-12-11, read 2026-12-16). During setup over SSH the service is normally running, and a failure only aborts setup before the reload, so this is safe. Still, `install -d -m 0755 /run/sshd` before `sshd -t` removes the false abort. `systemctl reload ssh` is the right unit name on 24.04.

### SP2-9 — Nit — §1.5 S6, §6.8 step 3, §6.9 step 4: the data-migration marker is matched three ways
**Evidence.** S6 says the file "starts with the line `-- data-migration`". §6.8 step 3 says the file "starts with `-- data-migration`", which a prefix match would also find in `-- data-migration-free`. §6.9 step 4 says "whose first line is". If CI and the script read it differently, the summary can omit the warning while the script refuses, or the reverse. The marker does not affect checksums: it is part of the file from its first commit. `migrate.ts` already runs files that start with comment lines (`0003`, `0013`, `0015`).
**Fix.** One rule in S6, used by both: "the first line, with a trailing CR removed, equals `-- data-migration`" (`head -n1 "$f" | tr -d '\r'` = `-- data-migration`).

### SP2-10 — Nit — §6.8 normal / `--no-start`: no refusal when the release is older than the DB
**Evidence.**
- Step 2 already reads both lists, but only the rollback refuses a mismatch.
- Two operator mistakes boot a release whose list lacks a migration the DB holds:
  - a mistyped R in a restore (`--no-start`, then `restore-bump`, then `enable --now`);
  - "a re-deploy of an older release" (design RB-2).
- The boot then crash-loops on `MigrationUnknownVersionError`, the same failure SP-16 fixed for rollback.

**Fix (one condition, same data).** If the DB holds a migration name that is not in `RELEASE.migrations`, exit 1 with "this release is older than the database (has <name>): pick another release", and change nothing.

### SP2-11 — Nit — paths and modes a coding agent must guess
- §7.6 lists `etc/` as `apt-daily-upgrade.timer.d/pos.conf  52pos-reboot  journald pos.conf  sshd 50-pos.conf`. Two files are named `pos.conf`, and the repo paths are not given. List them: `etc/apt-daily-upgrade.timer.d/pos.conf`, `etc/apt.conf.d/52pos-reboot`, `etc/journald.conf.d/pos.conf`, `etc/sshd_config.d/50-pos.conf`.
- The bootstrap runs `sudo <tmp>/apps/cloud/deploy/setup.sh` directly from a `git archive` tree. That works only if the scripts are committed as `100755` (the hub's `ship-client.sh` is). Say "committed executable (`git update-index --chmod=+x`)" for `bin/*`, `setup.sh` and `laptop/pos-backup-pull`.
- §6.11 step 1 writes `"$DIR/new.tmp"`, but nothing creates `$DIR`. Add `mkdir -p "$DIR"` before step 1.

### SP2-12 — Nit — YAGNI: `createMigrationPool`'s `connectionTimeoutMs` option has no user
**Evidence.** §4.2 says "the options exist so tests use short values". No test passes `connectionTimeoutMs` to `createMigrationPool`: T5 case 3 uses `createPool`, and case 4 reads only `statement_timeout`. `main.ts` uses the default.
**Fix.** Make it `createMigrationPool(url)`, with the 5 s connect timeout fixed inside. Add the option back when a test needs it.

---

## Verified correct
- **Cited code.** `main.ts:15` migrates at boot. `migrate.ts:216-259` takes one client and releases it in `finally`, so a pool with `max: 1` works. Other cited lines: `restore-bump.ts:51-62` (usage `--tenant <id>`), `config-poller.ts:162` (`config_version > currentConfig`), `config-version.ts:20, 43` (+1 updates), `client-dist.ts:9`, `owner-auth/service.ts:31` (`IP_LIMIT = 30`), `routes.ts:46` (`request.ip`), `boot.ts:113` (`loadHubConfig`), `boot.ts:131` (`logger: false`), `setup/page.ts` (registration code only). The 8 transaction sites match the code.
- **`createPool` callers.** 7 CLIs, `main.ts`, `test-cloud.ts`, `scratch-db.ts` and 6 test files call `createPool(url)` with no options. The new `o?` keeps them all compiling. Run 1 already ran the whole cloud suite green with these pool settings.
- **pg 8.23.1 on PG 16 (port 5545, local).**
  - `pg_terminate_backend` on the pool's idle backend, then an immediate health-style query: 0 failures in 30 runs (T5 case 1 is not racy in practice).
  - `release(err)` and `release(true)` destroy the client.
  - The §6.3 typed `query_timeout` form and the pool options pass `tsc --strict` with @types/pg 8.23.1.
- **The `RELEASE` path.** `new URL('../../../RELEASE', import.meta.url)` from `apps/cloud/src/main.ts` resolves to the release root.
- **`-- data-migration` and `migrate.ts`.** A leading comment line runs fine: existing migrations already start with comments. The checksum covers the whole file, marker included, which is fine for a new file.
- **gate.yml.** The `checks` job (id `checks`, name `typecheck + lint`) exists on `ubuntu-24.04`. The final job is named `gate`, and no other workflow has a job of that name, so `check_name=gate` is unambiguous.
- **Bootstrap order.** Setup writes the `[pos]` stub and installs `pos-cloud-psql` and `pos-cloud-deploy`. `pos-cloud-set-db` then replaces `[pos]` and `DATABASE_URL` and proves the DB (named `pos` at creation, S7). The first deploy can then read the DB through `pos-cloud-psql`. The dump timer enabled at setup only fails harmlessly before the first deploy (design §8.2).
- **`--no-start` with the data-migration flags.** A restore's R matches the restored DB (§3.4), so it has no new migrations and needs no flag. A roll-forward D with a marked file asks for the snapshot, which is consistent. A retry, and `--no-start` on `current`, skip step 3 as the design says.
- **Cleanup by mtime.** The tarball has no `./` root entry, so the unpacked top folder's mtime is the unpack time, as §3.2 says. `current` and `previous` are protected.
- **H-1.** The setup phase has no logger (`boot.ts:131`), so a direct line to `opts.logStream ?? process.stdout` is the only way to be heard there. No existing hub test uses a non-https cloud URL.
- **Ubuntu 24.04 service name.** `systemctl reload ssh` is correct (unit `ssh.service`).
- **Node via NodeSource 22.x.** Node 22.24.0 LTS is published (nodejs.org release page, read 2026-12-16), which satisfies `>=22.22.2 <23` (root `package.json` `engines`).
- **RDS global bundle URL.** `https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem` is the bundle the Lightsail SSL page points to (docs.aws.amazon.com Lightsail "Download an SSL/TLS certificate…", read 2026-12-16).
- **README.** R40 is free, R10 exists to be replaced, R1 has the pointer, and the README already has a 09 row for v0.3.
- **Times.** §7.1's UTC/PKT pairs agree with design §0.2-5.
- **YAGNI.** Nothing else goes beyond a 3-branch pilot. The rollback guard, the hash file and the H-1 line are each a few lines and each prevent a failure this spec names.
