# Hostile review, run 10: `docs/design/deploy/cloud-deploy-design.md` v1.0

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `a1f7088`). The reviewer did not write the doc.
Runs 1–9: `docs/reviews/cloud-deploy-design_hostile_run{1..9}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the whole v1.0 read end to end, plus the v0.9 → v1.0 diff (`a2712ef..a1f7088`). Every
operational path walked as a state machine of `current`, `previous`, the production DB's `schema_migrations`, the
deploy note, and unit enabled / active. Code: `apps/cloud/src/db/migrate.ts`, `migrations/0001_platform.sql`,
`src/main.ts`, `src/cli/restore-bump.ts`, `src/cli/system-context.ts`, the 8 transaction sites, `client.ts`,
`env.ts`, `package.json`, `apps/hub/src/sync/config-poller.ts`, `apps/cloud/src/lib/config-version.ts`. Web
(2026-12-16): Lightsail point-in-time restore page; GitHub changelog on Actions retention (2026-08-27, 2026-10-01). No
database was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** Reading the release from the restored DB is the right move: it removes the log
from the restore and fixes the run-9 gaps around rotation and a rebuilt box. But the rule "the **newest** release
whose list equals the DB's list" is too wide. Code-only releases share a list, so the rule can pick a release that
failed and was rolled back, or one that never ran. It also contradicts the doc's own "R is `current` → no switch".
The other four items are one-line wording fixes.

Counts (new findings): Blocker 0 · Major 0 · Minor 1 · Nit 4.
Run-9 findings: 3 FIXED · 1 PARTIAL · 0 NOT FIXED. Run-1–8 spot-check: nothing undone (two §17 rows are stale, CD10-5).

---

## Run-9 findings: status in v1.0

| # | Status | Evidence |
|---|---|---|
| CD9-1 | PARTIAL | The log is no longer used by the restore (§7.2 step 2 "a human aid only"; §7.3 step 3 reads `schema_migrations`). The boundary and rotation problems are gone. But run 9's first case comes back by a new road: B, then code-only C fails its health check, `--rollback` → B. A later data restore gives B's list. The newest release with that list is **C**, not `current` B → `cloud-C --no-start` → `enable --now` boots the failed release. See CD10-1. |
| CD9-2 | FIXED | §7.2 "Two extra modes": `--no-start` leaves `previous` empty; C-10 says the same. The R-older branch now ends with `current` = R, `previous` = none, so no later `--rollback` can reach the bad release. (The no-switch branch does not empty `previous`, contrary to "Both leave `previous` empty"; harmless, CD10-3.) |
| CD9-3 | FIXED | The restore no longer needs the journal. RB-2 keeps `<sha12> <sha256> <date>` in a password-manager note after every deploy, so the hash survives GitHub's 90-day run deletion; release assets stay. (The note has no migration list, so on a rebuilt box R still needs each candidate's tarball; CD10-2.) |
| CD9-4 | FIXED | §10.2 step 2: `systemctl is-enabled pos-cloud` first; `disabled` → do nothing and call. `is-enabled` needs no sudo. `disable --now` (restore §7.3, resize §3.6) and the unenabled unit during a rebuild (§4.1, §8.4) all print `disabled`. |

Run-1–8 spot-check (still in v1.0): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`); CD-4/C-7 (`tsx`
still a devDependency, `apps/cloud/package.json:31`; hub `:23`); CD-12; CD2-1; CD2-2; CD2-8; CD3-1 and CD4-6 (the 8
`BEGIN` sites are exactly `idempotency.ts:28, 69`, `system-context.ts:21`, `hub-registration/service.ts:39, 94`,
`owner-auth/service.ts:179, 268, 360`; the other `client.release()` calls in `tenant-scope.ts:88` and
`owner-auth/routes.ts:95` are single statements with no transaction); CD3-4; CD4-1; CD5-5; CD5-6; CD6-1; CD6-2
(unit disabled through the whole restore); CD7-1; CD7-2; CD7-3; CD8-2; CD8-3; CD8-4; CD8-5. All hold. `c6473330` is
an ancestor of the head. Migrations are still `0001`–`0031`.

---

## New findings

### CD10-1 (Minor): "newest release with the same list" can pick a failed or never-run release
- **Section:** §7.3 step 3 ("R is the **newest** release whose `RELEASE` migration list is **exactly** that list";
  "R is `current` → no switch (a data-only restore)"); RB-2 (deploy note); RB-3.
- **Evidence:**
  - Every code-only release has the same migration list as the one before it. So "newest with that list" is often
    **not** `current`, and the doc's own "R is `current` → no switch" does not follow from its rule.
  - **Failed and rolled back.** B runs. Code-only C is deployed, health FAILED, `--rollback` → `current` = B,
    `previous` = none. C is still in the deploy note (RB-2 adds a line "after every deploy") and in GitHub releases.
    Days later, a wrong owner edit needs a PITR to an hour ago. DB list = B's list = C's list. Newest = C, which is
    not `current` → `pos-cloud-deploy cloud-C … --no-start` → `restore-bump` → `enable --now` boots the release that
    already failed. The cloud is down after a restore that only needed data.
  - **Never run.** The candidate set is not defined: "from the folder if it is still on the box, else from its
    GitHub release asset". A release built by `cloud-release.yml` for tomorrow's window (code-only, never deployed)
    is the newest with that list, so tonight's restore would put untested code into production.
  - `migrate.ts:53-56` (older list refuses) and `:63-79` (newer list applies missing files) are right; the list
    test is necessary, but it is not enough to pick a release.
- **Fix:** §7.3 step 3: "If `current`'s `RELEASE` list equals the DB's list, R = `current` (no switch). Otherwise R
  is the newest release **in the deploy note** whose list equals the DB's list and that is not marked `rolled
  back`." RB-2: "after a `--rollback`, mark the release it left as `rolled back` in the deploy note." No new
  mechanism: one rule sentence and one runbook line.

### CD10-2 (Nit): on a rebuilt box the lists to compare are not at hand, and §8.4 does not name R
- **Section:** §7.3 step 3 ("works … on a rebuilt box"); §8.4 rebuild (`pos-cloud-deploy cloud-<sha12> …
  --no-start`, which `<sha12>` not said); RB-2 note format; §7.1 step 4 ("list of migration files").
- **Evidence:** a rebuilt box (or any release whose folder step 6 deleted) has no `RELEASE` files. The note holds
  `<sha12> <sha256> <date>`, no migration list. To apply the rule, the operator must download and unpack each
  candidate tarball. That works, but it is slow and not written down, in the middle of a 2-hour rebuild. §8.4 only
  says "same order as §7.3" and never says its `<sha12>` is R from §7.3 step 3. Also, the comparison only works if
  `RELEASE` lists bare file names (`0031_pass_late_buzz.sql`), as `migrate.ts:70` stores them in
  `schema_migrations.name` (`0001_platform.sql:1`); "list of migration files" could be read as paths.
- **Fix:** RB-2 note line becomes `<sha12> <sha256> <date> <last migration name>`. Because versions are sequential
  from 1 (`migrate.ts:95-98`) and merged files never change (CLAUDE.md; checksums `migrate.ts:57-62`), two lists
  are equal exactly when their last names are equal. So R comes from the note and `select name from
  schema_migrations order by version desc limit 1`, with no download. §7.1 step 4: "`RELEASE` lists bare file
  names, in version order." §8.4: "`cloud-<R>`, with R picked as in §7.3 step 3."

### CD10-3 (Nit): "Both leave `previous` empty" is false for the no-switch branch
- **Section:** §7.3 step 3, last sentence.
- **Evidence:** "R is `current` → no switch" runs no command, so `previous` keeps whatever it held. That is harmless.
  `previous` is older than `current`, so its list is the DB's list or a prefix of it. A later `--rollback` either
  boots or fails loud (`MigrationUnknownVersionError`), never re-runs a removed migration. Only the sentence is wrong.
- **Fix:** "The `--no-start` switch leaves `previous` empty; with no switch `previous` stays as it was (an older
  release, safe to roll back to or refused at boot)."

### CD10-4 (Nit): no step for "no release matches"
- **Section:** §7.3 step 3.
- **Evidence:** The rule has no else-branch, and by step 3 `pos-cloud-set-db` has already switched production to the
  restored DB (unit disabled, so it is safe, but the operator is stuck). A DB whose list matches no release is
  possible. Example: a release with two migrations, where boot commits the first (each runs in its own transaction,
  `migrate.ts:63-79`) and fails on the second. If a restore point (or the 22:40 dump the laptop keeps) falls inside
  that crash loop, no release's list equals the DB's.
- **Fix:** one sentence in §7.3 step 3 and RB-3: "If no release matches, start nothing: restore again to the failed
  deploy's printed PITR time (which matches the release before it), or roll forward with a fixed release whose list
  extends the DB's list. In both cases `restore-bump` runs before the start (one rule for every path)."

### CD10-5 (Nit): two §17 rows describe the old restore order
- **Section:** §17.5 CD5-1 ("**Fixed**: `--rollback --no-start` (§7.2, §7.3, C-10)"); §17.6 CD6-2 ("rollback link
  before PITR").
- **Evidence:** v1.0's §7.3 no longer uses `--rollback --no-start`, and it switches **after** the PITR (step 3, to R
  from `schema_migrations`). These rows still read as the current design. This is the same kind of item as CD8-6.
- **Fix:** add "since v1.0 (CD9-1) the switch comes after the PITR, to R read from `schema_migrations`, with
  `cloud-<R> --no-start`" to both rows.

---

## YAGNI check (3-branch pilot)

- **Nothing to cut.** The widened deploy-log line (now "a human aid") still has two jobs: the operator reads the
  restore point from it, and the retry reprints the first PITR time from it (§7.2 step 2). It also gives the
  operator the text to paste into the deploy note. Cost: one `logger` call.
- The fixes above add no mechanism. CD10-1 is a rule sentence plus a note mark. CD10-2 makes the restore simpler (one
  field in a note replaces tarball downloads). CD10-3–5 are wording.
- A ledger file on the box, a release database or automated R selection would all be more than the problem needs at
  one operator and a handful of releases.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **`schema_migrations` format:** `0001_platform.sql:1` creates `(version INT PRIMARY KEY, name TEXT, checksum TEXT,
  applied_at BIGINT)`. `migrate.ts:70` inserts `file.name`, which is the full file name incl. `.sql`
  (`migrate.ts:92`). `select name from schema_migrations order by version` is a valid query and returns
  `0001_platform.sql` … `0031_pass_late_buzz.sql` today.
- **Rule premises:** an older release refuses on an extra DB row (`migrate.ts:53-56`, exit 1 before listen,
  `main.ts:15-24`); a newer release applies every missing file (`:63-79`). CLIs never migrate (`migrate(` is called
  only in `main.ts:15`), so `pos-cloud-psql` and `restore-bump` (`cli/restore-bump.ts`, one transaction through
  `system-context.ts`) are safe to run against any schema state during a restore.
- **Cases the rule handles** (with CD10-1's `current`-first fix):
  - Data-only restore: DB list = `current`'s → no switch → bump → start.
  - Bad migration in C, then code-only D (C and D both carry `0032`): PITR to C's printed time → list ends `0031` →
    `current` D does not match → newest healthy note entry with `0031` = B (or a healthy code-only release between B
    and C) → `cloud-B --no-start` → `previous` empty.
  - Bad migration two deploys back (C bad, D code-only, E adds `0033`): same, lands on B.
  - Laptop dump on a rebuilt box: no `current`; the dump holds `schema_migrations`, so R comes from the note (CD10-2)
    → `cloud-R --no-start` → bump → `enable --now`. A dump taken after a migration deploy simply gives the newer R.
  - Snapshot up to ~3 months old: its release's asset stays on GitHub; the hash is in the note.
- **Reordered §7.3 (PITR + checklist before picking R):** safe. From step 1 to step 5 the unit is disabled and
  stopped. Between `set-db` and the switch, `current` is the bad release, but nothing runs its server code: the
  22:55 reboot skips a disabled unit, `needrestart` restarts only running units, the owner's sheet now stops at
  `disabled`, the 22:40 dump runs `pg_dump` only (it dumps the restored DB, which is fine). A failed `--no-start`
  download leaves the links and the unit as they were; run it again.
- **State walk** (`current`/`previous` · DB · enabled/active):
  - First deploy none/none → X/none, enabled + active; `--rollback` refuses.
  - Deploy X/none → Y/X; retry of Y keeps the links, reprints the first PITR time, no snapshot prompt.
  - FAILED health, no migration → `--rollback` → X/none; a second `--rollback` refuses.
  - Restore, R older → R/none (CD9-2 fixed); R = `current` → links untouched (CD10-3 wording).
  - Abandoned restore before `set-db`: production DB untouched; roll-forward deploy enables and starts. After
    `set-db`: `restore-bump` first (CD8-4), which runs fine from any `current` because the CLI does not migrate.
  - Resize: disabled from before the snapshot to after `set-db`; no bump needed.
  - Rebuild: setup never enables; `--no-start` → bump → `enable --now`.
  - Rehearsal: `--unpack-only` touches no link; drill on `drill.env`, port 3001, foreground only.
  - Reboot at any step: starts the app only when enabled, i.e. outside restore, resize and rebuild.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`; §7.2, §8.2, §10.1 and §16 match.
- **Section references:** §7.3 → §3.4a, RB-2; §7.2 → §7.3; §8.4 → §3.4a, §4.1, §7.3; §10.2 → RB-4, §8.2; §17.9 →
  §7.2, §7.3, C-10, RB-2, §10.2. All point at the right content. Labels: D-1…D-7, decisions 1–10, C-1…C-10 (C-8
  struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD9-1…CD9-4 in §17.9. No reuse.
- **Code citations** re-checked: `client.ts:3-5`, `env.ts:4-13`, `main.ts:10-24`, `config-poller.ts:162`
  (`config_version > currentConfig`), `config-version.ts:20, 43` (both `config_version + 1`).
- **Facts (web, 2026-12-16):** Lightsail PITR: "available in 5-minute increments, and for the previous seven days",
  always restored to a new database with a Lightsail-generated password (AWS Lightsail user guide, point-in-time
  restore page). GitHub Actions retention covers workflow runs and checks since 2026-10-01 (GitHub changelog
  2026-08-27 and 2026-10-01), so RB-2's note is needed; release assets are not part of that retention.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
