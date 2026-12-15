# Hostile review, run 12: `docs/design/deploy/cloud-deploy-design.md` v1.2

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `dbf3e18`). The reviewer did not write the doc.
Runs 1–11: `docs/reviews/cloud-deploy-design_hostile_run{1..11}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the whole v1.2 read end to end, plus the v1.1 → v1.2 diff (`3723791..dbf3e18`, one file).
Every restore and rollback path walked again as a state machine of `current`, `previous`, the deploy note (lines and
marks), the production DB's `schema_migrations`, and unit enabled / active. Code re-read: `apps/cloud/src/db/migrate.ts`,
`db/client.ts`, `main.ts`, `lib/env.ts`, `cli/restore-bump.ts`, every `pool.connect()` in `apps/cloud/src`, both
`package.json` files, `apps/hub/deploy/hub.service`, `config-poller.ts`, `config-version.ts`, `tenant-scope.ts`,
`owner-auth/service.ts` and `routes.ts`, `hub-registration/service.ts`, `client-dist.ts`, `cloud-admin.ts`,
`pnpm-lock.yaml`, `gate.yml`, foundation v1.19 and README lines cited by the doc. Web (2026-12-16): UptimeRobot help
article on the free plan. No database was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** All three run-11 findings are fixed, and nothing from runs 1–10 has come undone.
One small gap is left. CD11-2 makes a new path reachable: a restore whose answer is "no release matches" and then a
roll-forward. That roll-forward is a normal deploy, so it sets `previous` to the release the restore just left.
That is the release CD9-2 says no later rollback may reach. It is a one-sentence fix and adds no mechanism.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 1.
Run-11 findings: 3 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–10 spot-check: nothing undone.

---

## Run-11 findings: status in v1.2

| # | Status | Evidence |
|---|---|---|
| CD11-1 | FIXED | RB-2: "after **every** deploy (a re-deploy of an older release too) add a **new** line"; "the mark belongs to that line only". §7.3 step 3: "R is the release on the **newest unmarked line** … whose last migration matches"; "a release rolled back once and deployed again later has a new, unmarked line and is picked normally". Run 11's case (C rolled back, re-deployed, later D's bad migration, restore to before D) now gives R = C, the release that ran at the restore point. |
| CD11-2 | FIXED | §7.3 step 3: "**First**, if the restore is needed because `current`'s own code damaged the data, mark `current`'s newest note line 'rolled back'". RB-2 says the same. For a code-only C this picks B (`cloud-B --no-start`, `previous` empty). If C added a migration and the restore point is after it, no line matches and the "No release matches" bullet applies. That branch is where CD12-1 starts. |
| CD11-3 | FIXED | §7.2 "Two extra modes" now says the combination "is gone". C-10 says "`--no-start` and `--unpack-only`", with no "(also with `--rollback`)". `grep` finds `--rollback --no-start` only in the history blocks (lines 43 and 83) and in §17.11. |

Run-1–10 spot-check (still in v1.2): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`); C-7 (`tsx` is
still a devDependency, `apps/cloud/package.json:31`; it is a dependency in the hub, `:23`); CD-12; CD2-1; CD2-2; CD2-8;
CD3-1 and CD4-6 (the 8 sites are still exactly the `pool.connect()` + `BEGIN` blocks; the two other `pool.connect()`
calls, `owner-auth/routes.ts:83` and `plugins/tenant-scope.ts:82`, each run one autocommit statement with no `BEGIN`,
so leaving them out is right); CD3-4; CD4-1; CD5-5; CD5-6; CD6-1; CD6-2; CD7-1; CD7-2; CD7-3; CD8-2; CD8-3;
CD8-4; CD8-5; CD9-2; CD9-4; CD10-1 to CD10-5. All hold. `c6473330` is an ancestor of the head. Migrations are still
`0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD12-1 (Nit): the restore's roll-forward exit sets `previous` to the release the restore left
- **Section:** §7.3 step 3 "No release matches" ("or roll forward with a fixed release. Either way `restore-bump`
  runs before the service starts"); §7.3 "One rule for every path" (an abandoned restore followed by a roll-forward
  deploy); §7.2 step 4 and "Two extra modes" (CD9-2).
- **Evidence:** A roll-forward is a normal deploy. §7.2 step 4 sets `previous` to where `current` pointed. On this
  path, `current` is still the release the restore is leaving, because no switch ran. v1.0 added the rule that the
  restore must leave `previous` empty, "so no later rollback can return to the bad release" (Changes in v1.0;
  §7.2 "that old release is usually the bad one the restore is leaving, CD9-2"). The other restore exits keep that
  rule. They either use `--no-start` or make no switch, and `previous` is older. The roll-forward exit breaks it. v1.2
  makes this path a normal one:
  1. C adds `0032`. C's code writes wrong prices. The restore point is after C's deploy, so `0032` stays.
  2. CD11-2: C's line is marked. No unmarked line ends in `0032`, so "No release matches". Restoring to C's deploy
     time would throw away every write since C went live, so the operator rolls forward.
  3. `restore-bump`, then `pos-cloud-deploy cloud-D …`. Now `current` is D and `previous` is C.
  4. D fails its health check, for example on a boot-time mistake in the fix. D adds no migration, so §7.3 says
     "No new migrations → `--rollback`". That puts C back on production. C is the release whose bug caused the
     restore, and it boots fine, because its migration is in the DB.

  The deploy script cannot see the note's mark. Nothing in the text stops step 4. The same thing happens after an
  abandoned restore that ends in a roll-forward deploy: `previous` becomes the release that was current when the
  restore began. A rollback onto a release with a broken migration fails at boot or runs that migration again.
- **Fix:** one sentence in §7.3 step 3 "No release matches" and in the "One rule for every path" bullet: "A
  roll-forward after `pos-cloud-set-db` has switched production uses the same exit as every other restore:
  `pos-cloud-deploy cloud-<D> --sha256 <hash> --no-start`, then `restore-bump` for every tenant, then
  `systemctl enable --now pos-cloud` and the health check. D gets its deploy-note line like any deploy." `--no-start`
  leaves `previous` empty, so a failed D cannot `--rollback` to the bad release (the script refuses). Every restore
  exit then has the same order, switch → bump → start, and the bump no longer has to run from the old `current`'s
  folder before the deploy. This needs no new flag. RB-3 gets the same line.

---

## Restore rule, case by case (v1.2, with CD12-1 applied)

| Case | DB list ends | R | Result |
|---|---|---|---|
| Data-only restore (operator mistake) | `current`'s | `current` (its line is the newest unmarked match) | no switch → bump → start. `previous` unchanged and older. |
| Code-only `current` C damaged data | C's = B's | B (C marked first, CD11-2) | `cloud-B --no-start`, `previous` empty → bump → start. |
| Bad migration in C, restore to C's printed time | B's | B (C's line ends in the newer migration) | `cloud-B --no-start` → bump → start. |
| C (with migration) damaged data, restore point after C's deploy | C's | none (C marked) | roll forward: `cloud-D --no-start` → bump → start (CD12-1); or re-restore to C's printed time (→ B). |
| C rolled back, later re-deployed, then restore to before D | C's | C (new unmarked line, CD11-1) | `cloud-C --no-start` → bump → start. |
| Code-only C failed health, `--rollback` → B, then data restore | B's = C's | `current` B | C's line is marked, so it is never picked. |
| Release built but never deployed, or only rehearsed | — | never | It is not in the note. `--unpack-only` touches no link. |
| C committed 1 of 2 migrations | between B and C | none | start nothing; re-restore to C's printed time (→ B), or roll forward as above. |
| Rebuilt box from the laptop dump | the dump's | newest unmarked note line with that last name | no `current`; `cloud-R --no-start` → bump → `enable --now`. The note and the dump are both off AWS. |

The rule never needs a note line for the restore's own switch. The switch only goes to a release that already has
its newest unmarked line, and no newer unmarked line has the same last migration. A forgotten line can only pick an
older release with the same migrations. That release boots, or the result is "no release matches", which starts
nothing.

---

## YAGNI check (3-branch pilot)

- Nothing to cut. v1.2 removed the last unused piece (`--rollback --no-start`), and the CD12-1 fix reuses
  `--no-start`. It adds no flag, file or step.
- **Keep:** the deploy note with one line per deploy and per-line marks. It is one hand-written line per deploy, it is
  kept off AWS, and it is the only record that outlives log rotation, GitHub's run retention and a lost account.
- **Keep:** the deploy-log `logger` line. It is the only place that holds the PITR time to restore to, and the retry
  reprints it.
- A ledger file on the box, a release database, or a script that reads the note's marks would all be more than one
  operator and a handful of releases need. Nothing in §15 needs to move back in.

---

## Verified correct

- **Last-name rule:** `listMigrations` refuses gaps (`migrate.ts:95-98`). `migrate` refuses an unknown DB row
  (`:53-56`), checks name and checksum of applied files (`:57-62`), and applies missing files in order, each in its own
  transaction, stopping at the first error (`:63-79`). So every DB list is a prefix `1..k` of a release's list. Equal
  last names mean equal lists. If a wrong release were ever picked, it fails safe: it either refuses to boot
  (unknown version or checksum) or runs only migrations the DB lacks.
- **State walk with v1.2 note rules** (`current`/`previous` · note lines and marks · DB · enabled/active):
  - Deploy: X/none → Y/X, new line Y. A retry of Y keeps the links and reprints the first PITR time.
  - `--rollback` after a code-only failure: → X/none, Y's newest line marked. A second `--rollback` refuses.
  - Re-deploy of a rolled-back Y: X/none → Y/X, a new unmarked line. The old mark stays on the old line only.
  - Restore: disabled + stopped from step 1 to step 5. CD11-2's mark comes before the pick. If R is older: R/none. If
    R is `current`: the links are not touched.
  - The 22:55 reboot skips a disabled unit. `needrestart` restarts only running units. The owner's sheet stops at
    `disabled`. The 22:40 dump runs `pg_dump` only.
  - Resize: disabled from before the snapshot to after `set-db`. No bump (same data).
  - Rebuild: setup never enables the unit. `--no-start` → bump → `enable --now`.
  - Rehearsal: `--unpack-only` touches no link and no note line. The drill uses `drill.env`, port 3001, foreground
    only.
- **Code citations:** `main.ts:10-24`; `env.ts:4-13`; `health.ts:6` (`HUB_VERSION = '0.0.0'`); `client.ts:3-5`;
  `migrate.ts:18-26, 54-79, 70, 92, 95-98`; `client-dist.ts:9, 11`; `server.ts:112-113`; `cloud-admin.ts:112, 288-289`;
  `owner-auth/service.ts:28-31, 176, 266, 357, 373`; `hub-registration/service.ts:37, 64, 92`;
  `idempotency.ts:22, 64`; `system-context.ts:19`; `tenant-scope.ts:66`; `config-poller.ts:162`;
  `config-version.ts:20, 43`; `restore-bump.ts:8-10`; `packages/events/src/config.ts:20`; `worker.ts:28, 31`;
  `owner-view/cloud-client.ts:23`; `hub.service:1-16`; `schema.ts:15, 59`; `pnpm-lock.yaml:1569`
  (`pg-connection-string@2.14.1`); `gate.yml:2`; root `package.json` `engines` `>=22.22.2 <23` and pnpm 12.15.0.
  All correct.
- **Spec citations:** foundation v1.19 `:263-264` (Mumbai, smallest tier), `:1167-1170` (Docker D55 diagram),
  `:1912` (single Docker container), `:1919` (D57), `:1722-1727` (§6.4 base), `:1959` (OQ10/OQ11 in "What comes
  next"); README `:123` (R1), `:132` (R10); `stories.md:300-306` (UAE first). All correct.
- **Section references and labels:** §7.3 → §3.4a, RB-2; §8.4 → §7.3 step 3, §3.4a, §4.1; RB-2 → §7.3 step 3, §8.4;
  §17.11 → §7.2, §7.3, C-10, RB-2; H-1 → §11.6. All point at the right text. Labels D-1…D-7, decisions 1–10,
  C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD11-1…CD11-3: no label is used twice.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. Decision 5, §7.2, §8.2, §10.1 and §16 match.
- **Facts (web, 2026-12-16):** UptimeRobot's help article "Who should use UptimeRobot's free plan" (dated
  2026-09-28) says the free plan is for any use, commercial use included, with 5-minute checks. That matches §9.
  Run 11's web checks (Lightsail PITR page; GitHub Actions retention) are not repeated here, and the doc text they
  cover has not changed.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
