# Hostile review, run 6: `docs/design/deploy/cloud-deploy-design.md` v0.6

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `9d09a08`). The reviewer did not write the doc.
Runs 1–5: `docs/reviews/cloud-deploy-design_hostile_run{1..5}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items the doc leaves to a setup check (window crossing midnight or
touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked (2026-12-16): the whole v0.6 read end to end, plus the v0.5 → v0.6 diff (`a0d9248..9d09a08`).
Sources read: systemd v255 `src/systemctl/systemctl-show.c` (the `TimersCalendar` printer; systemd 255 is the
Ubuntu 24.04 version, and the local `systemctl --version` is `255.4-1ubuntu8.19`); unattended-upgrades
`unattended-upgrade` (GitHub `mvo5/unattended-upgrades`, master, fetched 2026-12-16: `schedule_shutdown`,
`reboot_if_requested_and_needed`). Code: `apps/cloud/src/main.ts`, `lib/client-dist.ts`, `cli/restore-bump.ts`, the 8
transaction sites, `package.json`; foundation and README line references. Throw-away files under `/tmp`, deleted
afterwards. No database was started; the port-5433 test Postgres was not touched.

**Verdict: APPROVE WITH FIXES.** All seven run-5 findings are fixed in substance. Two new Minor gaps, both in the
restore path that v0.6 touched: "the previous release" is never defined, and v0.6's own `--unpack-only` makes the
obvious definition pick a release that never ran; and the restore leaves the service enabled, so the 22:55 automatic
reboot (which falls inside the time a restore after a failed deploy is likely to take) can start the app before
`--rollback --no-start` or before `restore-bump`. Each is one or two sentences. Four Nits are one line each.

Counts (new findings): Blocker 0 · Major 0 · Minor 2 · Nit 4.
Run-5 findings: 7 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–4 spot-check: nothing undone.

---

## Run-5 findings: status in v0.6

| # | Status | Evidence |
|---|---|---|
| CD5-1 | FIXED | §7.3 restore: stop → PITR → checklist → `pos-cloud-deploy --rollback --no-start` → `restore-bump` per tenant → start. §7.2: "`--no-start` … combines with `--rollback`". C-10 lists it. Which folder `--rollback` picks is still undefined → CD6-1. A reboot inside the sequence → CD6-2. |
| CD5-2 | FIXED | §3.3: temp files made with `install -m 0640 -o root -g poscloud`, so the rename keeps the right owner; test runs as `poscloud`; a `trap` removes the temp files on failure. One overclaim in the wording → CD6-5. |
| CD5-3 | FIXED | Decision 5 now uses `systemctl show -p TimersCalendar apt-daily-upgrade.timer`. systemd v255 `systemctl-show.c:1353-1372` prints one `TimersCalendar={ OnCalendar=<spec> ; next_elapse=<time> }` line **per trigger**, so "exactly one entry" really shows a leftover 06:00 trigger. The spec prints normalised (`*-*-* 22:45:00`); "22:45" in the text is fine. |
| CD5-4 | FIXED | §8.3-2: `drill.env` made with `install -m 0640 -o root -g poscloud`; the `[drill]` hand edit is named as the one exception and removed in step 6. |
| CD5-5 | FIXED | §7.2 adds `--unpack-only` (no change to `current`); §12 runs §8.3-1–2, then `--unpack-only`, then the §8.3-3 command from `releases/<sha12>/apps/cloud`. Running from there works: `main.ts:13` (migrations) and `client-dist.ts:9` (owner build) resolve from `import.meta.url` inside the release folder; `--import tsx` resolves from the working directory into that folder's `node_modules` (relative pnpm symlinks); nothing in `apps/cloud/src` writes into its own folder (no `writeFile`/`mkdir`). Two side effects → CD6-1 (never-live folders) and CD6-3 (step 3). |
| CD5-6 | FIXED | §8.2: retention counts and deletes only `pos-*.age`. The glob does not match `latest.age` nor `<name>.tmp` (a shell glob must match the whole name). `trap` removes the night's `.tmp`. |
| CD5-7 | FIXED | RB-4 now has the paid-plan check, root MFA, IAM admin + MFA, Namecheap A record, auto-renew, 2FA. RB-2 has the monthly routine (Node/Caddy patching, DB snapshot keep 3, `age -d … | pg_restore --list`, bill). |

Run-1–4 spot-check (still in v0.6): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`, §4.1), CD-4/C-7
(`tsx` still in `devDependencies`, `apps/cloud/package.json:31`), CD-12 (IPv6 off), CD2-1 (`pipefail`, size checks),
CD2-2 (forced-command `posbackup` key), CD2-8 (`pg_service.conf`), CD3-1 (`statement_timeout`, health-only
`query_timeout`), CD3-3 (`/bin/sh`, `ssh` not `scp`), CD3-4 (setgid + `UMask=0027`), CD4-1 (drop-in reset),
CD4-3 (§8.4 `--no-start` → bump → start), CD4-6 (all 8 sites are still `pool.connect()` at the cited lines),
CD4-8 (migration pool), CD4-9 (enable only at setup). All hold.

---

## New findings

### CD6-1 (Minor): "the previous release" is not defined, and with `--unpack-only` the obvious reading picks a release that never ran
- **Section:** §7.2 step 6 ("keep the last 3 release folders"), §7.2 `--unpack-only`, §7.3 (`--rollback`, "previous
  folder"; restore `--rollback --no-start`), C-10.
- **Evidence:**
  - The doc never says how `--rollback` finds "the previous folder". The only state on disk is the `releases/`
    folders and `current`. The natural reading is "the newest folder older than `current`".
  - v0.6 adds folders that were never live. Example: `current` = A. Rehearse B (`--unpack-only` B); the rehearsal
    shows B's data-rewriting migration is wrong. Fix it as C, rehearse and deploy C. Folders by time: A, B, C. C's
    migration then fails on production, so §7.3 restore runs `--rollback --no-start` → **B**. After `restore-bump`,
    `systemctl start` boots B, and B's boot runs B's rejected migration on the freshly restored DB — the exact thing
    the rehearsal caught.
  - The same happens after a plain rollback: A, B, C deployed, C rolled back to B, fix D deployed. "Newest older
    than `current`" from D is C, the release that was rolled back for being bad.
  - Step 6 counts folders, not live releases. After two failed rehearsals (A live, B and B2 unpacked, B3 deployed),
    "keep the last 3" keeps B, B2, B3 and deletes **A** — the folder the restore's `--rollback --no-start` needs.
- **Fix:** §7.2: "Every switch of `current` first records the release it leaves in a `previous` link; `--rollback`
  uses `previous` (and swaps the two). Step 6 never deletes the folders `current` or `previous` point to, and
  counts `--unpack-only` folders only as extras to delete." One line in C-10.

### CD6-2 (Minor): a reboot in the middle of a restore or rebuild starts the app too early
- **Section:** §7.3 restore, §8.4 rebuild, §4.1 (`systemctl enable`), decision 5 (22:55 reboot), §10.2 (Reboot lever).
- **Evidence:**
  - §7.3 stops the service with `systemctl stop`. The unit stays **enabled** (§4.1), so any boot starts it.
  - unattended-upgrades reboots with `shutdown -r <Automatic-Reboot-Time>` whenever `/var/run/reboot-required`
    exists, and by default even with users logged in (`Automatic-Reboot-WithUsers` defaults to true;
    `reboot_if_requested_and_needed`, `schedule_shutdown`, unattended-upgrades source, fetched 2026-12-16).
  - Timing: a restore after a failed deploy starts in the deploy slot (22:00–22:30 UTC). It must create a new DB
    from PITR and run the checklist before the switch. That naturally runs into 22:45 (upgrades) and 22:55 (reboot).
  - What a reboot then does depends on the step:
    - after `pos-cloud-set-db` but before `--rollback --no-start`: `current` is still the failed release, now
      pointed at the restored DB → its boot re-runs the migration the restore is undoing;
    - after the switch but before `restore-bump`: the old release starts on the restored DB and hubs poll it →
      the CD2-5 / CD5-1 problem (`restore-bump.ts:8-10`).
  - §8.4 has the same gap between `--no-start` and `restore-bump` (a fresh box gets many updates at its first
    22:45 run). The owner's Reboot lever (§10.2) has the same effect, if he presses it while the cloud is down for
    the restore.
  - The doc already uses this reasoning for §12 ("a restart, the 22:45 `needrestart` or the 22:55 reboot can never
    start the new release on production early", §7.2), but not for the restore.
- **Fix:** §7.3 and §8.4: `systemctl disable --now pos-cloud` instead of `stop` at the start, and
  `systemctl enable --now pos-cloud` as the last step. In §7.3, run `--rollback --no-start` right after that first
  step (before the PITR), so `current` is never the failed release while `cloud.env` points at the restored DB.
  RB-3 uses the same lines.

### CD6-3 (Nit): `--unpack-only` runs step 3, so every rehearsal asks for a production snapshot
- **Section:** §7.2 `--unpack-only` ("does steps 1–3"), §7.2 step 3, §12.
- **Evidence:** a rehearsal exists only for a migration that rewrites or deletes rows (§12). Step 3 stops on exactly
  that and asks for a manual DB snapshot. So every rehearsal stops for a production snapshot it does not need, and
  the real deploy asks for a new one anyway (the first is stale by then). Step 2's PITR time is also meaningless
  there.
- **Fix:** "`--unpack-only` does step 1 and step 4's unpack and `chown` only (no steps 2–3, no switch)."

### CD6-4 (Nit): §12's rehearsal does not clean up its drill files
- **Section:** §12 "Migrations that rewrite…", §8.3 step 6.
- **Evidence:** §12 reuses §8.3 steps 1–2 (which create `drill.env` and the `[drill]` entry) but ends with "stop,
  delete the copy". §8.3 step 6 also removes `drill.env` and the `[drill]` entry; §12 does not say so. A stale
  `drill.env` keeps copies of `JWT_SECRET` / `REFRESH_TOKEN_SECRET` and a dead DB login on the box.
- **Fix:** §12: "… stop, then §8.3 step 6 (delete the copy, `drill.env`, the `drill` entry) → then the real deploy".

### CD6-5 (Nit): `pos-cloud-set-db`'s test proves `pg_service.conf`, not `cloud.env`
- **Section:** §3.3 last bullet ("proves them … which also proves `poscloud` can read them").
- **Evidence:** the test is a `psql` `select 1` run as `poscloud` with `PGSERVICEFILE=<temp>`. `psql` reads only the
  service file. The temp `cloud.env` (its `DATABASE_URL`, and whether `poscloud` can read it) is not touched, and
  cannot be tested with Node at that point on a rebuild (§8.4 runs the checklist before any release is unpacked).
  The real risk is small (same script, same inputs, same `install` line, and `restore-bump` reads `cloud.env`
  before the start), but the sentence says more than the test does.
- **Fix:** "proves `pg_service.conf` with a `verify-full` `select 1` run as `poscloud`, and checks
  `sudo -u poscloud test -r` on the temp `cloud.env`; the URL is built from the same values."

### CD6-6 (Nit): §17.3 CD3-7 row still says `enable --now`
- **Section:** §17.3 CD3-7 row; §4.1.
- **Evidence:** the row says "`[Install]` + `systemctl enable --now` (§4.1)". Since v0.5 (CD4-9), §4.1 says
  `enable` only, first start by the first deploy. Other rows were annotated when a later run changed them (CD2-3,
  CD4-1); this one was not, so §17.3 now contradicts §4.1.
- **Fix:** append "(v0.5: `enable` only, first deploy starts it, CD4-9)".

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** v0.6 adds two script flags (`--rollback --no-start`, `--unpack-only`), file modes, a `trap`
  and a better check line. Each closes a named failure.
- CD6-1's `previous` link is one symlink; CD6-2's fix replaces two words. Neither adds a component.
- Running checklist steps 3–4 (windows, alarms) on a rehearsal copy that lives an hour does little, but it is the
  same §8.3 steps 1–2 the drill uses, so one runbook block serves both. Keep.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **`TimersCalendar` check (decision 5):** systemd v255 prints one line per calendar trigger
  (`systemctl-show.c:1361-1364`), so "exactly one entry" detects a leftover default trigger. Unit name with
  `.timer` is right for `show`.
- **Running a release from `releases/<sha12>` (§12):** paths come from `import.meta.url` (`main.ts:13`,
  `client-dist.ts:9`), so `apps/client/dist/owner` and the migrations resolve inside that folder; pnpm's symlinks
  are relative; the process writes nothing into the folder (it is root-owned and `poscloud` cannot write it anyway).
  A later normal deploy of the same `<sha12>` unpacks the same content over a root-owned folder; that is safe.
- **Restore order (§7.3) apart from CD6-1/CD6-2:** stop → PITR → checklist → switch → bump → start. `restore-bump`
  needs only the DB (`cli/restore-bump.ts`), so bump-before-start works.
- **`pos-cloud-set-db` (§3.3):** `install -m 0640 -o root -g poscloud` makes a file the rename keeps as is; a test
  as `poscloud` fails if `poscloud` cannot read the service file; the `trap` covers the password temp files.
- **`drill.env` (§8.3-2):** `install` copies `cloud.env` with the right owner and mode; editors run as root keep them.
- **Retention glob (§8.2):** `pos-*.age` matches only the dated dumps.
- **Runbook lists (§14):** RB-2 and RB-4 now hold every step the body requires (A record, auto-renew, 2FA, IAM +
  MFA, paid plan, monthly snapshot, monthly content check, rehearsal, resize).
- **Section references:** every `§x.y` in the doc points at an existing section with the right content (§3.4a,
  §3.6, §7.2 step 2, §8.3 steps 1–3 and 6, §8.4, §10.2, §11.5, §11.6, §12, §17.5). Foundation `:263-264`,
  `:1167-1170`, `:1722`, `:1912`, `:1919`, `:1959`; README R1 `:123`, R10 `:132` — all still right.
- **Labels:** D-1…D-7, decisions 1–10, C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD5-1…CD5-7 in
  §17.5 — no reuse, each used.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`; §10.1 and §16 match the table.
- **Code facts re-checked:** 31 migrations (`0001`–`0031`), `tsx` in `devDependencies` (`package.json:31`),
  `c6473330` is an ancestor of the head, the 8 transaction sites at the cited lines.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
