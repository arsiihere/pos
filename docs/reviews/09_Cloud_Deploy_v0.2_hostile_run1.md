# 09 Cloud Deploy v0.2 — hostile review, run 1

- Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.2.md` (branch `spec/cloud-deploy`, head `55ddef8`).
- Against: design `docs/design/deploy/cloud-deploy-design.md` v1.7, foundation v1.19, README, CLAUDE.md, and the cited code.
- Reviewer: fresh session (pipeline step 4), 2026-12-16.
- Method: read everything; ran local tests (throw-away PostgreSQL 16 on port 5544, scratch copies under `/tmp`, all removed); checked third-party facts on the web (dates given).

**Verdict: APPROVE WITH FIXES** — 0 Blocker / 6 Major / 11 Minor / 7 Nit.

The design is carried over faithfully, the code items are mostly right, and the release build works. Before the plan is written, the spec needs a foundation row for migrate-at-boot, a way for `setup.sh` to reach the box, a first-deploy fix, gate-safe C-6 tests, and a loud laptop failure.

---

## Findings

### SP-1 — Major — §4.3 (F-rows), §2: foundation §6.8 says cloud migrations never run on app boot; this spec depends on boot migration
**Evidence.** `00_Foundation_Spec_v1.19.md:1820`: cloud migrations "Run as a deploy step (`pnpm --filter cloud migrate`) before the new app version starts, never on app boot." The code migrates on boot (`apps/cloud/src/main.ts:15`). The spec builds on that: §2 boot order, §6.9 smoke test, the §3.4 restore rule ("an older release would refuse to boot"), and the `--unpack-only` rehearsal (design §12) all assume boot runs the migration. F-1 to F-7 do not touch §6.8. CLAUDE.md: "If code and spec disagree, STOP and ask." This is the spec where that rule matters most. Also, foundation §6.9 (`:1825-1860`) has no `deploy/` folder for any app, and "a new top-level folder needs a spec change". The hub's `apps/hub/deploy/` is already outside it.
**Fix.** Add **F-8**: §6.8 Cloud → "migrations run at app boot (`main.ts`), before `listen`, from a separate migration pool with no statement timeout. One process, so no advisory lock. `-- migrate:no-transaction` is not supported yet." Mark it "Changed by 09". Add **F-9**: §6.9 `apps/cloud/deploy/` (and `apps/hub/deploy/`). List both in §12.2 task 0.

### SP-2 — Major — §6.12, §1.2 RB-4: how `setup.sh` and its files reach a fresh box is not defined, and neither is how later script changes reach it
**Evidence.** `setup.sh` step 6 installs `/usr/local/bin/pos-cloud-*`, the units, the Caddyfile and the drop-ins. These live in `apps/cloud/deploy/` in the repo. A fresh box has no checkout, no release and no `pos-cloud-deploy` (setup installs it), so it is chicken-and-egg. The tarball does contain `apps/cloud/deploy/` (all of `apps/cloud` is packed, §6.9 step 5), but the spec never says to use it. Nothing says what happens when a later release changes `pos-cloud-deploy`, `pos-cloud-dump` or a unit. The box would keep running the setup-day copies forever. A coding agent must guess both the source directory in `setup.sh` and the update path.
**Fix.** State the following:
- `setup.sh` installs from its own directory (`SRC=$(dirname "$(readlink -f "$0")")`).
- RB-4 bootstraps by hand: `curl -fLO` the release asset, `sha256sum -c` against the run summary, `tar -x --no-same-owner` into a temp dir, then `sudo <tmp>/apps/cloud/deploy/setup.sh`.
- RB-2: after any deploy whose release changes `apps/cloud/deploy/`, re-run `sudo /opt/pos-cloud/current/apps/cloud/deploy/setup.sh`. It is idempotent and must never overwrite `cloud.env`, `pg_service.conf` or `backup.pub`.
- `pos-cloud-deploy` step 6 prints a reminder when `apps/cloud/deploy/` differs from the previous release.

### SP-3 — Major — §6.8 step 2: the first deploy fails, because `schema_migrations` does not exist yet
**Evidence.** Step 2 runs `pos-cloud-psql -tAc 'select name from schema_migrations'` under `set -euo pipefail`. On the first deploy (L3) the database is empty; the table is created by the app's first boot (`migrate.ts:43-52` checks `information_schema` first for this reason). `psql` exits non-zero, so the script stops before any link exists. There is no automated test for the scripts (Q2), so this is found live, in the deploy window, and needs a spec bump to fix (spec-first rule).
**Fix.** Step 2: `select name from schema_migrations` only when `select to_regclass('public.schema_migrations')` is not null; otherwise treat the DB list as empty and print "empty database: all N migrations are new".

### SP-4 — Major — §6.3 tests 2 and 3 (T5): as written they time out in the gate and add ~16 s to it
**Evidence.**
- Test 2 runs `pg_sleep(11)` against the 10 s `statement_timeout`. That test alone takes over 10 s.
- Test 3 points a pool at `10.255.255.1`. Health first waits the 5 s `connectionTimeoutMillis`. I measured this with a TCP server that accepts and never answers: `Connection terminated due to connection timeout 5009 ms`. In this sandbox `10.255.255.1` is refused at once (`ECONNREFUSED … 2 ms`), so the code path depends on the network.
- `apps/cloud/vitest.config.ts` sets no `testTimeout`, so Vitest's 5000 ms default applies. Both tests fail unless each sets a longer timeout. With one cloud job running files one at a time (`fileParallelism: false`), they add about 16 s to every gate run.

**Fix.**
- Give the factories options with production defaults: `createPool(url, o?: { statementTimeoutMs?: number; connectionTimeoutMs?: number })`, default 10 000 / 5 000.
- Test 2: `statementTimeoutMs: 200` with `pg_sleep(1)`.
- Test 3: a local `net.createServer(() => {})` that never answers, with `connectionTimeoutMs: 300`. That is deterministic everywhere.
- Test 4 keeps checking the default (`SHOW statement_timeout` → `10s`).

### SP-5 — Major — §6.3, §11 task 5: the `release(error)` change at the 8 sites has no test that can fail first
**Evidence.** T5 test 2 checks that a timed-out transaction's row is not committed by the next request. With server-side `statement_timeout`, Postgres aborts the transaction and the existing `ROLLBACK` works. So test 2 passes before and after task 5. I reproduced this: `57014`, then only row 2 present. Task 5 ("T5 (2)") therefore has no failing test (CLAUDE.md: "TDD: failing test first").
**Fix.** Add a test that fails today:
- after `inTransaction(pool, fn)` where `fn` throws, the client is destroyed. Check `pool.totalCount` drops by one, or that the next `pool.connect()` gets a new `pg_backend_pid()`.
  - Checked: `release(err)` gives `totalCount 0` right away.
- Use the same check for `withIdempotency`, `SystemContext.tx`, and one inline site (e.g. `hub-registration/service.ts:37`, through a test hook or a forced failure).
- List the eight sites in the task with "each site: destroyed on failure".

### SP-6 — Major — §6.11: the laptop pull fails silently when it cannot reach the box, so the only alarm on the off-AWS copy never fires
**Evidence.** Step 1 is `ssh … > "$DIR/new.tmp"`. Every other script in the spec uses `set -euo pipefail`, and the agent will copy that here. When `ssh` fails (box down, host key changed after a rebuild, IP changed, key refused), the script exits at step 1. It never reaches `notify-send` (step 2) or the "no new dump for 2 days" check (step 4). The systemd user unit just logs a failure nobody reads. Design §9 makes this laptop warning the only monitor for the nightly dump and the off-AWS copy. Design §8.4 itself expects host-key refusals after every rebuild.
**Fix.** Make the failure path explicit:
- `ssh` failure or a file under 100 KB → delete `new.tmp`, `notify-send` "POS backup pull failed: <reason>", then still run step 4 (the 2-day check), then exit 1.
- Write it as a `fail()` function, and run step 4 in an `EXIT` trap or before the exit.
- Say that `notify-send` from a user unit needs `DBUS_SESSION_BUS_ADDRESS`; most desktops import it into the systemd user environment. RB-4 tests one forced failure (wrong IP) and sees the notification.

### SP-7 — Minor — §6.13, §4.3 row H-1, §1.5 S4: the boot warning is silent exactly when a hub is first paired, and the H-1 row contradicts S4
**Evidence.**
- An unprovisioned hub boots its setup phase with `Fastify({ logger: false, … })` (`apps/hub/src/lib/boot.ts:131`). An `app.log.warn` there writes nothing.
- First pairing is when the registration code and the returned `branch_api_key` cross the wire. That is the moment H-1 exists for.
- The provisioned path has a logger (`boot.ts:210`). The spec says only "at boot, after config load" (`boot.ts:113`), where no app exists yet.
- §4.3 row H-1 still says "setup-page error at entry, warning log at boot". §1.5 S4 and §6.13 drop the setup-page error. Task 0 would write a 00 HPA text that the code does not do.
- The boot test ("config with `http://example.com` → the log has the warning") cannot pass for an unprovisioned config.

**Fix.**
- Warn right after `loadHubConfig` (`boot.ts:113`) with a logger that exists in both phases. For example, write one pino-format JSON line to `opts.logStream ?? process.stdout`, or create the setup-phase app with a logger.
- Test both phases: unprovisioned and provisioned config, each with `logStream` captured.
- Change §4.3 row H-1 to "warning log at boot (both phases); no setup-page message (S4)".

### SP-8 — Minor — §6.3 health query: the exact code in the spec fails `typecheck`
**Evidence.** `@types/pg@8.23.1` `QueryConfig` has no `query_timeout` (`index.d.ts:64-69`). `tsc --noEmit` on `pool.query({ text: 'SELECT 1', query_timeout: 2000 })` gives: `TS2769 … 'query_timeout' does not exist in type 'QueryConfig<any[]>'`. The runtime option works (pg 8.23.1: `Query read timeout 2003 ms`).
**Fix.** Spell out a typed form, e.g. `const q: pg.QueryConfig & { query_timeout: number } = { text: 'SELECT 1', query_timeout: 2000 }; await deps.pool.query(q);`, with a one-line comment that @types/pg lacks the field.

### SP-9 — Minor — §4.2, §6.2: "existing tests are unchanged" is false, and T1 has no way to set `HOST`
**Evidence.**
- `apps/cloud/test/billing-settings/billing-settings.int.test.ts:133` calls `buildCloudServer({ pool, env, clock, ids, secrets })` directly. With `CloudDeps.release: string` required, `typecheck:tests` fails.
- T1 needs a server built with `env.HOST = '127.0.0.1'`, but `createTestCloud` (`test-cloud.ts:24-31`) takes no env override. The spec does not say how T1 builds its server.

**Fix.**
- Task 3 also edits `billing-settings.int.test.ts:133` (`release: '0.0.0'`).
- `createTestCloud` gains `o.env?: Partial<Record<string, string>>`, merged into the `loadCloudEnv` input, and T1 uses `createTestCloud({ env: { HOST: '127.0.0.1' } })`.
- List both files in §11 tasks 2 and 3.

### SP-10 — Minor — §6.1 test 3, §10.3 L3: neither check can fail if C-1/C-2 are wrong
**Evidence.**
- T1 case 3 uses `remoteAddress: '198.51.100.9'`. Fastify 5.12.7 gives `198.51.100.9` with `trustProxy: 'loopback'` as well as with `false`. I ran both, and the answers were the same. So the test does not prove S3 ("`HOST` unset → `trustProxy` off").
- L3 "`curl http://<IP>:3000` from outside times out" passes even if the app listens on `0.0.0.0`, because the Lightsail firewall closes 3000 anyway. C-2's real effect is untested (T2 only parses env).

**Fix.**
- T1 case 3: `HOST` unset, `remoteAddress: '127.0.0.1'`, `x-forwarded-for: 203.0.113.5` → `request.ip` is `127.0.0.1`. Checked: with `'loopback'` it would be `203.0.113.5`.
- L3: on the box, `ss -ltn 'sport = :3000'` shows only `127.0.0.1:3000`.

### SP-11 — Minor — §5, §6.5, §6.7, §6.12 step 5: DB user and database name are never fixed, yet `pos-cloud-set-db` "keeps them from the old URL"
**Evidence.** On first setup, `cloud.env` comes from `cloud.env.example` (placeholder `DATABASE_URL`) and `pg_service.conf` has an empty `[pos]` stub. `pos-cloud-set-db` step 4 keeps `<user>` and `<db>` from that placeholder. Lightsail sets the master user name and master database name at creation. The AWS CLI example shows `dbmasteruser` / `dbmaster` (docs.aws.amazon.com/cli/latest/reference/lightsail/get-relational-database.html, page as stored 2026-10-16, read 2026-12-16). Nothing ties the RB-4 console choice to the example's placeholder. A rebuild in a new account (design §8.4) has the same gap.
**Fix.**
- Fix the names in the spec, e.g. master user `dbmasteruser`, database `pos`.
- Put them in `cloud.env.example` as `postgres://dbmasteruser:CHANGE_ME@CHANGE_ME.rds.amazonaws.com:5432/pos?sslmode=verify-full&sslrootcert=/etc/pos-cloud/rds-global-bundle.pem`.
- RB-4/RB-3 create every DB with these two names.
- `pos-cloud-set-db` refuses when the old URL's host is still `CHANGE_ME` and the user/db are not the fixed ones, or it just writes the fixed names.

### SP-12 — Minor — §6.8 step 1: the "skip the download" path skips the hash check and clashes with step 4
**Evidence.** Step 1 skips the download when `releases/<sha12>/` exists with a matching `RELEASE`. That happens after an `--unpack-only` rehearsal, on a retry, or on a restore to a kept release. Then nothing checks `--sha256`, yet step 6 prints the deploy-note line with that unchecked hash. A typo goes into the password-manager note and surfaces only in a later rebuild, when the download fails its check at the worst moment. Step 4 then "moves the untarred tree to `releases/<sha12>/`", which already exists. A plain `mv` nests the folder.
**Fix.** At unpack, write `releases/<sha12>.sha256` (root-owned) with the verified hash. On the skip path, require `--sha256` to equal it, else exit 1. Step 4 runs only when the tree was freshly untarred.

### SP-13 — Minor — §6.9 step 7, §11 tasks 9–12: `shellcheck` runs only when a release is pressed, so the script PRs merge with no check at all
**Evidence.** Tasks 9–12 add six bash scripts; "Tasks 0–14 are repo changes (gate green per PR)". `gate.yml` has no shellcheck, so those PRs pass with zero checks on the scripts. The first shellcheck runs at task 15, and a finding then blocks a release in the deploy window. ShellCheck 0.9.0 is on the `ubuntu-24.04` image (runner-images `Ubuntu2404-Readme.md`, image 20261129.29.1, read 2026-12-16).
**Fix.** Add one step to `gate.yml`'s existing `checks` job, `shellcheck apps/cloud/deploy/bin/* apps/cloud/deploy/setup.sh apps/cloud/deploy/laptop/pos-backup-pull`. It adds no job, so the ≤ 18 rule is untouched. Keep it in `cloud-release.yml` too.

### SP-14 — Minor — §6.12 steps 7–11: drop-ins are written after the only `daemon-reload`, nothing is reloaded, and the sshd change is not validated
**Evidence.**
- Step 7 runs `systemctl daemon-reload`; step 9 writes the `apt-daily-upgrade.timer.d` drop-in afterwards. Step 11's check (`systemctl show -p TimersCalendar` has exactly one entry) still sees the old 06:00 trigger on the first run, so L1 fails until setup runs again.
- journald (`SystemMaxUse`) needs `systemctl restart systemd-journald`, and the Caddyfile needs `systemctl reload caddy`.
- The sshd drop-in is applied with no `sshd -t`. A typo there locks out every SSH user, including Lightsail browser SSH, which goes through the same sshd. That is the owner's emergency lever (design §10.2).

**Fix.** After step 9:
- `sshd -t` (abort on failure), then `systemctl reload ssh`;
- `systemctl daemon-reload && systemctl restart apt-daily-upgrade.timer`;
- `systemctl restart systemd-journald`;
- after step 8, `caddy validate … && systemctl reload caddy`.

### SP-15 — Minor — §6.8 modes, step 3: `--data-migration` / `--snapshot-taken` are missing from the usage line, and nothing in the pipeline says when a release "rewrites rows"
**Evidence.** The modes line lists only `[--no-start | --unpack-only]` and `--rollback`. Step 3 says to stop "if the operator passed `--data-migration` (the release notes say a migration rewrites or deletes rows)". The only release notes are CI's `--notes "<RELEASE migrations>"` (§6.9 step 8), a bare list. So the trigger has no source, and the operator who forgets the flag gets no prompt. It is unclear whether `--snapshot-taken` is passed alone or with `--data-migration`, and whether either may be combined with `--no-start`.
**Fix.**
- Usage: `pos-cloud-deploy cloud-<sha12> --sha256 <hash> [--no-start | --unpack-only] [--data-migration [--snapshot-taken]]`.
- Define the source: a migration that rewrites or deletes rows starts with the line `-- data-migration` (spec rule for the PR author). CI prints "DATA MIGRATION: deploy with --data-migration" in the summary and in the release notes.
- If the owner prefers the bare flag (Q3), RB-2 must at least say where to look.

### SP-16 — Minor — §6.8 `--rollback`: no guard against rolling back across a migration
**Evidence.** The script already reads the DB's migrations (step 2) and each release's `RELEASE`. `--rollback` still switches to `previous` even when the DB has migrations `previous` lacks. The old code then fails at boot with `MigrationUnknownVersionError` (`migrate.ts:55`), systemd restarts it every 5 s, health says FAILED, and `previous` has already been removed. Design §7.3 says rollback is only for "no new migrations". This check costs a few lines and turns a crash loop at 3 am into a clear refusal.
**Fix.** `--rollback`: refuse (exit 1, nothing changed) unless the DB's last migration name equals the last entry of `previous`'s `RELEASE.migrations`. Print "new migrations since <previous>: use RB-3 (restore) or roll forward".

### SP-17 — Minor — §4.3 / §1.2: CLAUDE.md change list misses the new workflow
**Evidence.** CLAUDE.md "Cloud sessions and CI" names every workflow and its job budget (`gate.yml`, `tablet.yml`, `lane-e2e.yml`). R-2 changes only the two stack rows, so the new `cloud-release.yml`, which has `contents: write` and adds a job, would be undocumented in the rules file agents read first.
**Fix.** Extend R-2: one line under "CI" for `cloud-release.yml`. It is manual, `main` commits with a green `gate` only, 1 job, publishes `cloud-<sha12>` releases, and is never pressed with a lane pre-push running.

### SP-18 — Nit — §6.9 step 6: unpack the smoke-test tarball outside the checkout
**Evidence.** Node resolves bare imports up the parent directories. If the "fresh dir" sits under `$GITHUB_WORKSPACE`, a package missing from the tarball can be found in the checkout's full `node_modules` (root dev dependencies), and the smoke test passes falsely.
**Fix.** "unpack into `$RUNNER_TEMP/smoke`".

### SP-19 — Nit — §6.13 `isInsecureCloudUrl`: IPv6 and non-URL values
**Evidence.** `new URL('http://[::1]:4000').hostname` is `"[::1]"` with brackets, so a check for `'::1'` misses it. `new URL('pos.linecard.co')` throws `ERR_INVALID_URL`, and the config accepts any string (`schema.ts:15`).
**Fix.** Compare against `[::1]`; any value that does not parse → `true` (warn). Add both to the unit table.

### SP-20 — Nit — §6.8 step 5: health check goes through public DNS
**Evidence.** `https://pos.linecard.co/v1/health` checks whatever DNS points to. During a rebuild before the A record moves (design §8.4, account loss), it checks the old box.
**Fix.** `curl --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/v1/health`. This tests this box's Caddy and certificate, whatever DNS says.

### SP-21 — Nit — §6.12 setup details a coding agent must guess
- The laptop public key for `~posbackup/.ssh/authorized_keys` has no input. Use a prompt like `backup.pub`, with `.ssh` set to `0700` and the file to `0600 posbackup`.
- `backup.pub` and the key are written only if absent (idempotent).
- Give the exact RDS global-bundle URL. Lightsail's SSL page sends readers to the RDS "all Regions" bundle (docs.aws.amazon.com/lightsail/latest/userguide/amazon-lightsail-download-ssl-certificate-for-managed-database.html, read 2026-12-16).
- Check that the box time zone is `Etc/UTC`. The apt timer (`22:45`) and `Automatic-Reboot-Time "22:55"` are box-local.
- Add the swap file to `/etc/fstab`.
- "`poscloud` in group `posbackup`" is not needed: the setgid directory sets the group (YAGNI), so drop it.

### SP-22 — Nit — §6.9 CI step details
- List `pnpm/action-setup@v6` + `actions/setup-node@v7` (node 22), as `gate.yml` does.
- Set `GH_TOKEN: ${{ github.token }}` for `gh api` and `gh release create`.
- The tag check must be explicit (`gh release view cloud-<sha12>` → refuse). If a tag exists without a release, `gh release create` attaches to it and ignores `--target`.
- Quote the `check-runs?check_name=gate` URL.

### SP-23 — Nit — §3.1, §3.2, §6.8 small gaps
- §3.1's diagram lacks `--no-start` on the release that is already `current` (step 4: links unchanged).
- §3.2 "newest 3 folders": say by folder mtime, which is the unpack time.
- The lock refusal's exit code (`flock -n` → exit 1 "another deploy is running").
- `--sha256` must match `^[0-9a-f]{64}$` (exit 2).
- The design's dump path `/opt/pos-cloud/bin/pos-cloud-dump` (§8.2) became `/usr/local/bin/…`. Fine, but §1.5 does not list it.

### SP-24 — Nit — §6.3, §7.4: "503 within ~2 s" is only true on an idle connection
**Evidence.** With pg 8.23.1, `query_timeout` starts only after the pool hands out a client. Measured: idle connection then silent DB → `Query read timeout 2003 ms`. The next call, or a fresh pool → `connection timeout 5002 ms`. After the first failure the client is destroyed, so every later health call takes ~5 s.
**Fix.** "503 in about 2–5 s (connect timeout 5 s)". The uptime checker's timeout is longer, so nothing else changes.

---

## Judgement of §1.5 differences
- **S1** (release from the `RELEASE` file only): sound. The file travels with the tarball; an env value would go stale.
- **S2** (JSON `RELEASE`): sound. One parser; `node` is on the box.
- **S3** (`trustProxy` only when `HOST` is loopback): sound, but its test must be fixed (SP-10).
- **S4** (boot warning only): the reasoning about the setup page is right (`setup/page.ts` takes only the code). But the replacement warning is silent in the setup phase (SP-7), and §4.3 still states the old rule.

## Runbook item (task 14)
Task 14 is one row pointing at design §3.4a, §3.6, §7, §8, §10.2, §14. Those sections are detailed enough to write RB-1 to RB-4 from, except for:
- the bootstrap and update of the deploy scripts (SP-2);
- the fixed DB names (SP-11);
- the data-migration trigger (SP-15).

Add those three to task 14's row.

---

## Verified correct
- **trustProxy (fastify 5.12.7, local run).** With `trustProxy: 'loopback'` and `inject({ remoteAddress: '127.0.0.1', headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.5' } })` → `request.ip` `203.0.113.5`; a single XFF entry → that IP; a non-loopback `remoteAddress` → the header is ignored. With `false`, `127.0.0.1` stays. Caddy's default replaces untrusted incoming XFF, so the right-most entry is the client.
- **pg 8.23.1 pool options (local run, PG 16).** `statement_timeout` as a Pool option → `SHOW statement_timeout` = `10s`; a pool without it → `0`. A statement past the timeout → code `57014`, and `ROLLBACK` works. `client.release(err)` destroys the client (`totalCount` 0). With a `pool.on('error')` listener, `pg_terminate_backend` on the idle backend → the event is logged, the process lives, and the next query succeeds. `release(err?: Error | boolean)` is in @types/pg.
- **`createMigrationPool` max 1 with `migrate()`.** `migrate()` takes one client and releases it in `finally` (`migrate.ts:40, 82`), so it works.
- **Existing tests stay green with C-6's pool settings.** I applied `max: 5`, `connectionTimeoutMillis: 5000`, `statement_timeout: 10000` and the `'error'` listener to `createPool`, then ran the whole `@pos/cloud` project against a throw-away PG 16 (test-only settings): **170 files, 1164 passed, 1 skipped, 305 s**.
- **The 8 transaction sites** are right: `idempotency.ts:22, 64`, `system-context.ts:19`, `hub-registration/service.ts:37, 92`, `owner-auth/service.ts:176, 266, 357`. The other `connect()` sites (`owner-auth/routes.ts:83`, `plugins/tenant-scope.ts:82`) run no transaction; `migrate.ts:40` moves to the migration pool.
- **The release tarball.** From a `git archive` tree with C-7 applied (`tsx` moved, `pnpm install --lockfile-only`):
  - `pnpm install --frozen-lockfile --prod --filter @pos/cloud...` → 3 of 7 projects, `node_modules` 39 MB, `tsx` in `apps/cloud/node_modules`.
  - I packed exactly `apps/cloud packages/domain packages/events node_modules apps/client/dist/owner RELEASE`, unpacked it in a dir outside any checkout, and ran `node --env-file=… --import tsx src/main.ts`. It migrated an empty DB, health answered 200, and `/owner/` answered 200.
  - The missing `tsconfig.base.json` (which `apps/cloud/tsconfig.json` extends) does not break `tsx`. `pnpm-workspace.yaml` and `pnpm-lock.yaml` are needed only for the install, not at run time.
- **The `RELEASE` path.** `new URL('../../../RELEASE', import.meta.url)` from `apps/cloud/src/main.ts` resolves to the release root.
- **T1 is feasible.** `test/owner-auth/login.int.test.ts:116-141` already runs 30 + 31 + 10 argon2 logins in the gate, so 31 more is fine.
- **`IP_LIMIT` and `request.ip`.** `IP_LIMIT` = 30 at `service.ts:31`; `request.ip` at `routes.ts:46, 114`.
- **Node `--env-file`** reads base64 values (`+`, `/`, `==`) and the full `DATABASE_URL` with `?`, `&` and `=` unchanged.
- **TLS from the URL.** `pg-connection-string` (bundled with pg 8.23.1) turns `sslmode=verify-full&sslrootcert=<file>` into `ssl: { ca }` with Node's default verification. No code change needed.
- **systemd (255, `systemd-analyze verify`)** accepts the three units as written. `OnCalendar=*-*-* 22:40:00 UTC` normalizes correctly (`systemd-analyze calendar`).
- **The CI gate check name.** `gate.yml`'s final job is named `gate` (`gate.yml:212-217`), so `check_name=gate` finds it.
- **shellcheck on the runner.** It is preinstalled on `ubuntu-24.04` (runner-images readme, image 20261129.29.1, read 2026-12-16).
- **The release download URL** follows the standard pattern for a public repo, and the remote is `github.com/arsiihere/pos`.
- **`gh release create` permissions.** It works with `GITHUB_TOKEN` and `permissions: contents: write`.
- **The endpoint check.** The Lightsail endpoint form `ls-….<region>.rds.amazonaws.com` matches `pos-cloud-set-db`'s regex (AWS CLI reference, read 2026-12-16).
- **Spec text.** R40 is free (README ends at R39). F-7's `:1959` and F-6's §6.4 lines are right. Times in §7.1 agree between UTC and PKT and with design §0.2-5. Labels T1–T6, R1–R3, L1–L9 and the task numbers agree across §6, §10, §11 and §12.
- **YAGNI.** Nothing beyond a 3-branch pilot, apart from the group membership in SP-21.
