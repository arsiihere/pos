# Hostile review, run 11: `docs/design/deploy/cloud-deploy-design.md` v1.1

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `e83326d`). The reviewer did not write the doc.
Runs 1–10: `docs/reviews/cloud-deploy-design_hostile_run{1..10}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the whole v1.1 read end to end, plus the v1.0 → v1.1 diff (`9ca4411..e83326d`, one file). Every
operational path walked as a state machine of `current`, `previous`, the deploy note, the production DB's
`schema_migrations`, and unit enabled / active. Code: `apps/cloud/src/db/migrate.ts`, `src/main.ts`,
`src/db/client.ts`, the 8 transaction sites, `apps/hub/src/sync/config-poller.ts`, `src/lib/config-version.ts`,
`plugins/tenant-scope.ts`, `owner-auth/service.ts`, `hub-registration/service.ts`, both `package.json` files. Web
(2026-12-16): Lightsail point-in-time restore page; GitHub changelog on Actions retention (2026-08-27, 2026-10-01).
No database was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** All five run-10 findings are fixed. The restore rule now handles every case in the
brief. Two small gaps are left in the "rolled back" mark: it is not said how a re-deployed release clears it, and
the `current`-first branch has no way to refuse a `current` whose own code caused the damage. One flag combination
no longer has a user. All three are one-sentence fixes; none adds a mechanism.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 3.
Run-10 findings: 5 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–9 spot-check: nothing undone.

---

## Run-10 findings: status in v1.1

| # | Status | Evidence |
|---|---|---|
| CD10-1 | FIXED | §7.3 step 3: R is `current` if its list matches; otherwise the newest release **in the deploy note** whose last migration matches and that is not marked "rolled back". RB-2: a line after every deploy, a mark after every `--rollback`. A built-but-never-deployed release is not in the note; a code-only release that failed and was rolled back is marked. Run 10's case (B → C fails → `--rollback` → data restore) now gives R = `current` = B. |
| CD10-2 | FIXED | RB-2 note line is `<sha12> <sha256> <last migration name> <UTC date>`. §7.1 step 4: `RELEASE` lists bare file names, the form `migrate.ts:92` builds and `:70-71` stores. §7.3 step 3 states the last-name rule; §8.4 now says "pick R exactly as in §7.3 step 3" and uses `cloud-<R>`. No tarball download is needed. |
| CD10-3 | FIXED | §7.3 step 3: "When R is `current`, no command runs and `previous` stays as it was — harmless, because `previous` is older". True: a `previous` with a newer list cannot exist, since `current` would then have refused to boot on that DB. |
| CD10-4 | FIXED | §7.3 step 3 "No release matches": start nothing; restore again to the failed deploy's printed PITR time, or roll forward; `restore-bump` before the start. The printed time is rounded down before the deploy, so its list is the list of the release that ran before it. A roll-forward deploy starts the unit at step 4, so the bump runs first from the old `current`; that is safe because CLIs never migrate (`migrate(` is called only in `main.ts:15`). |
| CD10-5 | FIXED | §17.5 CD5-1 and §17.6 CD6-2 now say the switch comes after the PITR, with `cloud-<R> … --no-start`. |

Run-1–9 spot-check (still in v1.1): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`); C-7 (`tsx` still
a devDependency, `apps/cloud/package.json:31`; hub `:23`); CD-12; CD2-1; CD2-2; CD2-8; CD3-1 and CD4-6 (the 8 sites
in §3.3 are the `pool.connect()` lines `idempotency.ts:22, 64`, `system-context.ts:19`,
`hub-registration/service.ts:37, 92`, `owner-auth/service.ts:176, 266, 357`; each is followed by a `BEGIN`); CD3-4;
CD4-1; CD5-5; CD5-6; CD6-1; CD6-2; CD7-1; CD7-2; CD7-3; CD8-2; CD8-3; CD8-4; CD8-5; CD9-2; CD9-4. All hold.
`c6473330` is an ancestor of the head. Migrations are still `0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD11-1 (Nit): a re-deployed "rolled back" release keeps its mark
- **Section:** RB-2 ("after every `--rollback` mark the rolled-back release's line"); §7.3 step 3 ("which is **not
  marked "rolled back"**").
- **Evidence:** The mark is put on a *line*, but the rule tests a *release*. Nothing says what happens when a
  rolled-back release is deployed again. That is a real path: C's health check fails for a passing reason, the
  operator runs `--rollback` (C marked), then deploys C again and it runs fine (`current` = C, `previous` = B).
  Later D brings a bad migration, and a restore goes back to before D. `current` D does not match. If C counts as
  "marked", the rule skips it and picks B. B boots (same migrations), so nothing breaks, but production now runs
  older code than ran at the restore point, and nobody is told. The same gap hits the CD10-4 re-restore: its list is
  C's.
- **Fix:** RB-2: "Every deploy adds a new line, also a re-deploy of a release that was rolled back. A mark applies
  only to its own line." §7.3 step 3: "the newest **unmarked line** whose last migration matches".

### CD11-2 (Nit): `current` is always R when its list matches, even when its own code caused the damage
- **Section:** §7.3 step 3, first bullet ("**`current`**, if its list matches (a data-only restore) → no switch").
- **Evidence:** A common reason for a PITR is a code-only release whose bug wrote wrong data (e.g. wrong prices
  published to every branch). The restored DB's list equals that release's list, so the rule picks `current` and
  step 5 `enable --now` boots the bug again. The doc gives no way out. §7.3's "No new migrations → `--rollback`"
  bullet is about a release that fails, and the restore steps never ask whether `current` is the cause. If the
  operator happens to run `--rollback` first, the rule then works (`current` = B). But nothing tells them to.
- **Fix:** one sentence in §7.3 step 3 and RB-3: "If `current`'s own code caused the damage, mark its note line
  'rolled back' before step 3; a marked `current` is never R, so the rule goes on to the next bullet." For a
  code-only C this picks B (`cloud-B --no-start`, `previous` empty). If C added a migration and the restore point is
  after it, no release matches, and the existing CD10-4 branch applies (roll forward).

### CD11-3 (Nit, YAGNI): `--rollback --no-start` no longer has a user
- **Section:** §7.2 "Two extra modes" ("It combines with `--rollback` (`--rollback --no-start` switches `current`
  back without starting)"); C-10 ("`--no-start` (also with `--rollback`)").
- **Evidence:** Since v1.0 the restore switches with `pos-cloud-deploy cloud-<R> … --no-start`, and §8.4 does the
  same. No path in §3.6, §7.3, §8.3, §8.4 or §12 runs `--rollback --no-start`. It is a flag combination to build and
  test with no user (CLAUDE.md: "Build only what the spec asks for"). The CD11-2 fix above does not need it either.
- **Fix:** delete the combination sentence in §7.2 and "(also with `--rollback`)" in C-10. If a later fix needs it,
  add it back then.

---

## Restore rule, case by case (v1.1, with CD11-1 and CD11-2 applied)

| Case | DB list ends | R | Result |
|---|---|---|---|
| Data-only restore (operator mistake) | `current`'s | `current` | no switch → bump → start. `previous` unchanged and older. |
| Code-only `current` C damaged data | C's = B's | B (C marked, CD11-2) | `cloud-B --no-start`, `previous` empty → bump → start. |
| Bad migration in C, restore to C's printed time | B's | B (newest unmarked with that last name) | `cloud-B --no-start` → bump → start. |
| Bad migration two deploys back (C bad, D code-only, E adds the next one) | B's | B, or a healthy code-only release between B and C | same as above. |
| Code-only C failed health, `--rollback` → B, then data restore | B's = C's | `current` B | no switch. C is marked and never reached. |
| Release built but never deployed | — | never | not in the note. `--unpack-only` touches no link. |
| C failed health, then fixed by a retry (no rollback) | C's | C | retry keeps the links and reprints the first PITR time; C is unmarked and was running. |
| C rolled back, later re-deployed and running | C's | C (CD11-1) | the new line is unmarked. |
| No release matches (C committed 1 of 2 migrations) | between B and C | none | start nothing; re-restore to C's printed time (→ B), or bump then roll forward. |
| Rebuilt box from the laptop dump | the dump's | newest unmarked note line with that last name | no `current`; `cloud-R --no-start` → bump → `enable --now`. Note and dump are both off AWS. |

The restore switch itself does not need to write the note. The release it leaves (e.g. C with a bad migration) ends
in a migration the restored DB no longer has. That migration can only come back through a newer release, which is
newer in the note and wins. A forgotten note line can only pick an older release with the same migrations, which
boots, or lead to "no release matches", which starts nothing.

---

## YAGNI check (3-branch pilot)

- **Cut:** `--rollback --no-start` (CD11-3).
- **Keep:** the deploy note with its "rolled back" mark. It is one hand-written line per deploy, it lives off AWS,
  and it is the only record that survives log rotation, GitHub's run retention and a lost account. The deploy-log
  `logger` line is still useful: it holds the PITR time to restore to, and the retry reprints it.
- The three fixes add no mechanism: two rule sentences and one deletion.
- A ledger file on the box, a release database or automatic R selection would be more than one operator and a
  handful of releases need. Nothing in §15 needs to move back in.

---

## Verified correct

- **Last-name rule:** `listMigrations` refuses gaps (`migrate.ts:95-98`). `migrate` applies missing files in version
  order, each in its own transaction, and stops at the first error (`:63-79`). So every DB list is a prefix
  `1..k` of some release's list. Names start with the 4-digit version, so equal last names mean equal length. With
  merged files never changed (CLAUDE.md; checksums `:57-62`), equal last names mean equal lists.
- **Code citations:** `migrate.ts:70, 92` (INSERT into `schema_migrations` with `file.name`, on `:70-71`; `name` is
  the bare file name from `readdirSync`, `:92`); `migrate.ts:95-98`; `:18-26, 54-79` in §1.1; `main.ts:10-24`
  (migrate before `listen`, exit 1 on error); `client.ts:3-5`; `config-poller.ts:162` (`config_version >
  currentConfig`); `config-version.ts:20, 43` (`config_version + 1`); `tenant-scope.ts:66` and
  `owner-auth/service.ts:373` (`credential_version` checks); `hub-registration/service.ts:64` (`sha256` of the API
  key). All correct.
- **State walk** (`current`/`previous` · note · DB · enabled/active):
  - First deploy: none/none → X/none, line X, enabled + active. `--rollback` refuses.
  - Deploy: X/none → Y/X, line Y. Retry of Y: links kept, first PITR time reprinted, no snapshot prompt.
  - FAILED, no migration: `--rollback` → X/none, Y marked. A second `--rollback` refuses.
  - Restore: disabled + stopped from step 1 to step 5. R older → R/none. R = `current` → links untouched.
    The 22:55 reboot skips a disabled unit; `needrestart` restarts only running units; the owner's sheet stops at
    `disabled`; the 22:40 dump runs `pg_dump` only.
  - No release matches: unit stays disabled; re-restore repeats steps 2–3; roll forward bumps first, then the deploy
    enables and starts.
  - Abandoned restore after `set-db`: bump first (one rule), then a normal deploy enables and starts.
  - Resize: disabled from before the snapshot to after `set-db`; no bump (same data).
  - Rebuild: setup never enables; `--no-start` → bump → `enable --now`.
  - Rehearsal: `--unpack-only` touches no link and no note line; drill on `drill.env`, port 3001, foreground only.
- **Section references and labels:** §7.3 → §3.4a, RB-2; §8.4 → §7.3 step 3, §3.4a, §4.1; RB-2 → §7.3 step 3, §8.4;
  §17.10 → §7.1, §7.3, §8.4, RB-2. All point at the right text. Labels D-1…D-7, decisions 1–10, C-1…C-10 (C-8
  struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD10-1…CD10-5: no reuse.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. §7.2, §8.2, §10.1 and §16 match.
- **Facts (web, 2026-12-16):** Lightsail point-in-time restore page: 5-minute steps, last 7 days, always a new
  database. GitHub changelog (2026-08-27 announcement, 2026-10-01 in effect): Actions retention now also covers
  checks and workflow runs, so a run summary is gone after the retention period (90 days by default); release
  assets are not covered. RB-2's note is needed and enough.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
