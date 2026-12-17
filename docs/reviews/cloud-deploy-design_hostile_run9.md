# Hostile review, run 9: `docs/design/deploy/cloud-deploy-design.md` v0.9

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `42a7426`). The reviewer did not write the doc.
Runs 1–8: `docs/reviews/cloud-deploy-design_hostile_run{1..8}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked (2026-12-16): the whole v0.9 read end to end, plus the v0.8 → v0.9 diff (`6431dc7..42a7426`).
Every operational path walked as a state machine of `current`, `previous`, the deploy log, the production DB, unit
enabled and unit active. Code: `apps/hub/src/sync/config-poller.ts`, `apps/cloud/src/lib/config-version.ts`,
`apps/cloud/src/server.ts`, `apps/cloud/src/db/migrate.ts`, `apps/cloud/package.json`. Local check: on Ubuntu
24.04.5, `/var/log/journal` exists and `journald.conf` keeps `Storage=auto`, so the journal is persistent by default.
Web: GitHub changelog of 2026-08-27 / 2026-10-01 (Actions retention now deletes workflow runs and checks). No
database was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** All six run-8 findings are fixed. The new deploy log is the right idea, but it is
not yet a complete record: it skips `--rollback` and the restore's own switch, its time boundary is not stated, and it
(and the release SHA-256 the restore needs) lives only in places that expire. One restore branch also leaves the bad
release in `previous`. Each fix is one or two sentences; no new mechanism.

Counts (new findings): Blocker 0 · Major 0 · Minor 3 · Nit 1.
Run-8 findings: 6 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–7 spot-check: nothing undone.

---

## Run-8 findings: status in v0.9

| # | Status | Evidence |
|---|---|---|
| CD8-1 | FIXED | §7.2 step 2 writes `logger -t pos-cloud-deploy "deploy <sha12> pitr <time>"`; §7.3 step 2 picks R from the log with three branches (R = `current` → no switch; R = `previous` → `--rollback --no-start`; otherwise → `pos-cloud-deploy cloud-<R> … --no-start`). Run 8's three cases walk correctly: data-only restore keeps `current`; C-bad-then-D lands on B; no `previous` uses the third branch. New gaps in the log itself: CD9-1, CD9-3; in the third branch: CD9-2. |
| CD8-2 | FIXED | §7.2 step 2: a retry of the release already `current` reprints and logs the first run's PITR time and skips step 3. C-10 and §17.8 match. |
| CD8-3 | FIXED | §3.6 now starts `systemctl disable --now pos-cloud` and ends `systemctl enable --now pos-cloud`. |
| CD8-4 | FIXED | §7.3 "One rule for every path": after `pos-cloud-set-db`, `restore-bump` for every tenant before the service starts, also before a roll-forward. Citations hold: `config-poller.ts:162` applies only `config_version > currentConfig`; `config-version.ts:20` and `:43` are the two `config_version + 1` updates. §3.6's "no `restore-bump` (same data)" is consistent: the snapshot is taken with the unit stopped, and an extra bump would be harmless anyway. |
| CD8-5 | FIXED | §8.2 "After the first deploy" block, §10.2 last line and RB-4 all move the hand-started dump, the real pull and the Reboot test after the first deploy. |
| CD8-6 | FIXED | §17.3 CD3-7 and §17.4 CD4-9 rows now say "since v0.8 (CD7-3)". |

Run-1–7 spot-check (still in v0.9): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`), CD-4/C-7 (`tsx`
still a devDependency, `apps/cloud/package.json:31`; hub `:23`), CD-12, CD2-1, CD2-2, CD2-8, CD3-1, CD3-3, CD3-4,
CD4-1, CD4-3/CD5-1, CD5-5 (`--unpack-only` touches no link and writes no log line), CD5-6, CD6-1, CD6-2, CD6-4,
CD7-1, CD7-2, CD7-3. All hold. `c6473330` is an ancestor of the head; migrations are still `0001`–`0031`.

---

## New findings

### CD9-1 (Minor): the deploy log misses rollbacks and restore switches, and its time boundary is unstated
- **Section:** §7.2 step 2; §7.3 step 2; C-10 ("one deploy-log line per deploy").
- **Evidence:**
  - Only §7.2 step 2 writes a line. `--rollback` (with or without `--no-start`) does not run step 2, and nothing
    else says it logs. So the log stops matching what ran.
  - **Health FAILED, then a data restore.** Deploy C (no migration) fails its health check → `--rollback` → B runs,
    no line. Two days later a wrong update needs a PITR to 1 hour ago. The log's last line says C, so R = C, which
    is neither `current` (B) nor `previous` (none) → `pos-cloud-deploy cloud-C … --no-start` → `enable --now` boots
    the release that already failed. Outage after the restore.
  - **Second restore after a first one.** Bad migration in D → restore via `--rollback --no-start` to B, no line.
    Later a data restore to a point after the first restore: the log says D, so R = D → D boots on a DB without
    D's migration and **runs the bad migration again**, silently (the CD6-1 hazard by a third road).
  - **Boundary.** A line holds the PITR time, which is *before* the new release started. The usual restore point
    is exactly that time. "The release running at that point" read from the line's text gives the new (bad)
    release, which is `current` → "no switch (a data-only restore)" → the bad release boots on the restored DB
    and re-runs its migration. Read from the journal's own timestamp it gives the right answer. The doc does not
    say which.
- **Fix:** §7.2 / C-10: "Every change of `current` writes one line, `<deploy|retry|rollback> <new sha12> from <old
  sha12 or none> pitr <time>` — deploy, retry, `--rollback` and every `--no-start` run." §7.3 step 2: "R is the
  *new* release of the last line whose PITR time is **earlier** than the restore point; a restore point equal to a
  line's PITR time is before that release."

### CD9-2 (Minor): the restore's third branch puts the bad release into `previous`
- **Section:** §7.3 step 2 ("otherwise → `pos-cloud-deploy cloud-<R> --sha256 <hash> --no-start`"); §7.2 after step 6
  ("a later rollback after a restore, can never land back on the failed release").
- **Evidence:** `--no-start` does steps 1–4, and step 4 sets `previous` to where `current` pointed. Bad migration in C,
  then D: `current` = D, `previous` = C; R = B → the third branch gives `current` = B, `previous` = **D**. The restore
  finishes. Before the next deploy, any plain `--rollback` (for example after a code problem in B on the restored
  data, §7.3 first bullet) boots D, whose boot re-applies C's migration that the PITR removed (`migrate.ts:63-79`
  applies every missing file). The §7.2 sentence quoted above is now false for this branch. Run 7's walk ("after a
  finished restore `previous` is empty") held only while every restore used `--rollback`.
- **Fix:** §7.2 "Two extra modes": "`--no-start` never sets `previous`; it clears it." Both users want that: the
  rebuild has no `previous` anyway, and after a restore no earlier release is known to fit the restored DB. Same
  words in C-10.

### CD9-3 (Minor): what a later restore or rebuild needs is kept only in places that expire
- **Section:** §7.2 step 2 (journal), §7.1 step 6 ("SHA-256 in the run summary"), §7.3 step 2 third branch and §8.4
  rebuild (both need `--sha256 <hash>`), §9 ("journald, capped `SystemMaxUse=1G`").
- **Evidence:**
  - **Journal.** Persistent on Ubuntu 24.04 (checked), but capped at 1 GB, oldest files deleted first. The cloud
    logs every request at `info` (`server.ts:73-74`, no `disableRequestLogging`): two entries per request, from three
    hubs' 60 s polls and the owner app, plus sshd lines from scans of the open port 22. At that rate the cap is
    likely reached in weeks to a few months (estimate, not measured). The release running at a restore point can be
    older than that. With two deploys after the restore point, the first one's line no longer says what it replaced
    (CD9-1's `from` fixes that part). A rebuilt box (§8.4) starts with an empty journal, and the laptop dump does not
    hold it.
  - **SHA-256.** The third branch and the rebuild must type the release's SHA-256 "from the run summary". Since
    2026-10-01 GitHub deletes workflow runs and checks after the retention period, at most **90 days** for a public
    repo (GitHub changelog, 2026-08-27 and 2026-10-01). A release running for more than 90 days has no run summary
    left. Building it again is no way out: §7.1 step 1 needs the gate check of that commit, which is deleted too, and
    a new build has a new hash under the same asset name.
- **Fix:** the log line of CD9-1 also carries `sha256 <hash>`. RB-2: "after each deploy, paste the deploy-log line
  into the password-manager note *pos-cloud releases*". RB-3: "when the journal does not reach back far enough (or
  on a rebuilt box), read R and its hash from that note." One runbook line each; no new file on the box.

### CD9-4 (Nit): the emergency sheet's second lever starts the app in the middle of a restore or resize
- **Section:** §10.2 step 2 (`sudo systemctl restart pos-cloud`); §7.3 step 1 and §3.6 (`disable --now`).
- **Evidence:** `disable` only stops start at boot; `systemctl restart` still starts a disabled unit. A PITR or a
  plan change takes many minutes with the app down. The owner sees "offline", tries Reboot (now harmless), waits,
  then step 2: the app starts on the old DB (lost writes, the CD8-3 case) or on the restored DB before
  `restore-bump` (the CD-5 case). The sheet forbids only "delete or stop".
- **Fix:** §10.2 step 2: "First run `systemctl is-enabled pos-cloud`. If it says `disabled`, the developer is
  restoring or resizing: do nothing and call him."

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** v0.9 added one `logger` line, a three-way choice in the restore, and runbook sentences. Each
  closes a named failure.
- The fixes above add no mechanism: CD9-1 and CD9-3 widen the same log line, CD9-2 is one rule change in an existing
  flag, CD9-3 and CD9-4 are runbook lines. A separate release-ledger file, log shipping or a longer journal cap would
  all be more than the problem needs.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **State walk** (`current`/`previous` · log · production DB · enabled/active):
  - First deploy: none/none → X/none, one line, enabled + active. `--rollback` refuses.
  - Normal deploy: X/none → Y/X, one line. Retry of Y: links kept, first PITR time relogged, no snapshot prompt,
    enable + restart. A crash between the two link writes still recovers (run 7).
  - FAILED health, no migration: `--rollback` → X/none; a second `--rollback` refuses. (Log gap: CD9-1.)
  - Restore, R = `previous`: `disable --now` → `--rollback --no-start` → B/none → PITR → checklist with `set-db` →
    `restore-bump` → `enable --now`. A reboot at any step starts nothing.
  - Restore, R = `current` (data only): no switch, `previous` kept; an old `previous` across a migration fails loud.
  - Restore, R older: lands on R (but `previous` = bad release, CD9-2).
  - Abandoned restore before `set-db`: production DB untouched; roll-forward deploy enables and starts. After
    `set-db`: `restore-bump` first, then the deploy (CD8-4 rule).
  - Resize: disabled through the snapshot and the switch; no bump needed (unit stopped before the snapshot).
  - Full rebuild: unit never enabled by setup; `--no-start` deploy → bump → `enable --now`.
  - Rehearsal: `--unpack-only` writes no line and no link; drill: foreground only, `drill.env`, port 3001.
  - Reboot (22:55 or the owner's button) at any point: starts the app only when it is enabled, which is only
    outside a restore, resize or rebuild. `needrestart` does not start a stopped unit.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`; §7.2, §8.2, §10.1 and §16 match.
- **Section references:** §3.6 → §3.4a; §4.1 → §7.2 step 4 and §10.2; §7.3 → §3.4a; §8.2 → §8.3, §10.2; §8.4 →
  §3.4a, §4.1, §7.3; §10.2 → §8.2 / RB-4; §12 → §8.3 steps 1–3 and 6; §17.8 → §7.2 step 2, §7.3, §3.6, §8.2,
  §10.2, RB-4, §17.3, §17.4. All point at the right content.
- **Labels:** D-1…D-7, decisions 1–10, C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD8-1…CD8-6 in
  §17.8. No reuse.
- **Code citations:** `config-poller.ts:162` (`config_version > currentConfig`); `config-version.ts:20, 43` (both
  `config_version + 1`); `migrate.ts:63-79` (one transaction per migration, `schema_migrations` insert at `:70`).
- **Journal persistence:** Ubuntu 24.04 ships `/var/log/journal` with `Storage=auto`, so the log survives reboots.
  Only its retention and the rebuilt box are a problem (CD9-3).

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.

Sources (fetched 2026-12-16): GitHub changelog "Actions retention will cover checks, workflow runs, and statuses"
(2026-08-27) and "Actions retention now covers checks, runs, and statuses" (2026-10-01).
