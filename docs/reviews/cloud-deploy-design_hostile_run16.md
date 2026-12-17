# Hostile review, run 16: `docs/design/deploy/cloud-deploy-design.md` v1.6

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `a8685b3`). The reviewer did not write the doc.
Runs 1–15: `docs/reviews/cloud-deploy-design_hostile_run{1..15}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot, real
production cloud) are taken as given. Only their consequences are checked. Items left to a setup check (window
crossing midnight or touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the v1.5 → v1.6 diff (`dc3bb96..a8685b3`, design +20 / −6), then the whole v1.6 text read end
to end. The new §8.4 "production DB still answers" path walked step by step against §3.3, §3.4a, §4.1, §7.2, §7.3 and
RB-2. Code and spec citations re-read (list under "Verified correct"). The raw Markdown of §8.4 checked for list
nesting (`cat -A`). Nothing was started; no file other than this review was written.

**Verdict: APPROVE WITH FIXES.** Both run-15 nits are fixed, and the new "keep the DB" path works as written. One
layout nit: in §8.4 the lines that apply to **both** rebuild branches (setup never enables the service, the laptop
re-trust step, the 2-hour target) sit inside the "Otherwise" sub-bullet, so the likeliest rebuild (DB kept) reads as
if it needs no laptop step. A move of three sentences fixes it. Nothing in the design changes.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 1.
Run-15 findings: 2 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–14 spot-check: nothing undone.

---

## Run-15 findings: status in v1.6

| # | Status | Evidence |
|---|---|---|
| CD15-1 | FIXED | §8.3 step 2 now says "one of the **two** temporary hand-written entries, `drill` here and `old` in §7.3 step 6, both removed after use; the `pos` entry is written only by `pos-cloud-set-db`". This matches §7.3 step 6 ("a temporary `old` service entry, removed afterwards") and §3.4a's last line ("its own `drill` service entry"). §3.3's "only one script … ever writes them" is about the DB login (the `pos` entry and `cloud.env`), which §8.3 now states in so many words. No third hand-written entry exists anywhere (§12 reuses §8.3 steps 1–2 and 6). |
| CD15-2 | FIXED | §8.4 Rebuild now splits after "same static IP": **If the production DB still answers** → skip PITR and checklist steps 1–5, `pos-cloud-set-db <its endpoint>`, deploy the newest unmarked note line with `--no-start`, `systemctl enable --now pos-cloud`, no `restore-bump`. **Otherwise** → the old path, ending "if the old DB still exists, §7.3 step 6 applies to it". §17.15 records both. |

**The new "DB still answers" path, end to end:**
- *`set-db` with the old endpoint:* the DB keeps its windows, alarms, private mode and fsync settings, so skipping
  checklist steps 1–5 is right. §3.4a only covers **new** databases, and a kept DB is not one. The password is the
  one in the password manager (§6.1); `set-db` reads it at its prompt and proves `verify-full` as `poscloud` (§3.3),
  which also covers checklist step 7. The new instance is in the same account and region, so private mode lets it in
  (§3.1).
- *Which release:* the newest **unmarked** line of the deploy note. RB-2 adds a line after every deploy (re-deploys
  and a restore's R or D included) and marks the line after every `--rollback` and before a code-bug restore, so the
  newest unmarked line is the release that last ran on production. If the note were ever wrong, the failure is loud,
  not silent: an older release refuses to boot (`MigrationUnknownVersionError`), and a release whose migration never
  committed fails it again at boot. Neither starts on a wrong schema.
- *`--no-start` and `previous`:* on a fresh box there is no `current`, so `previous` would be empty either way.
  `--no-start` keeps the path in line with §4.1 ("after `pos-cloud-set-db`, a plain deploy is never used") and the
  following `enable --now` turns the unit on (setup never enables it, §4.1). Correct.
- *Why no `restore-bump`:* same DB, so every branch's `config_version` is what the hubs already hold or lower; hubs
  that are behind still see a higher number and apply it (`config-poller.ts:162`). Nothing was rolled back, so there
  is nothing for hubs to ignore. Correct.
- *The alternative branch:* unchanged from v1.5 apart from the added old-DB line, and still the §7.3 exit order
  (`--no-start` → `restore-bump` → `enable --now`).

**Run-1–14 spot-check (still in v1.6):** CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`, §4.1); C-7
(`tsx` still under `devDependencies` at `apps/cloud/package.json:31`, a dependency at `apps/hub/package.json:23`);
CD3-1 / CD4-6 (the 8 sites still each `pool.connect()` at the cited lines); CD6-1, CD7-1, CD7-2 (§7.2 link rules);
CD8-2 (retry reprints the first PITR time); CD8-3 (§3.6 `disable --now`); CD9-2 (`--no-start` leaves `previous`
empty); CD10-1 to CD12-1 (§7.3 step 3 and the one exit order); CD13-2 (§4.1); CD14-1 (§7.3 step 6); CD14-2 (§8.4
laptop re-trust, but see CD16-1). Migrations are still `0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD16-1 (Nit): §8.4 puts the "both branches" lines inside the "Otherwise" sub-bullet
- **Section:** §8.4 "Rebuild" (lines 697–709 of v1.6).
- **Evidence:** v1.6 turned the rebuild into two sub-bullets. The text after the "Otherwise" chain — "Setup never
  enables the service (§4.1), so a reboot during the rebuild cannot start the app early (CD6-2). **Laptop pull after
  a rebuild** (CD14-2): the new box has new SSH host keys … then run one pull by hand. Target **under 2 hours**,
  drilled once." — is indented two spaces, as a lazy continuation of the "Otherwise" item (checked in the raw text).
  So it renders, and reads, as part of the "Otherwise" branch only. But all three apply to both branches: the
  kept-DB branch also runs on a new box with new host keys, and also relies on setup not enabling the unit. Followed
  as written, the likeliest rebuild (the doc's own words: "only the box was lost") skips the laptop re-trust. The
  daily off-AWS pull is then refused until the laptop's 2-day warning fires — right after the event most likely to
  need it.
- **Fix:** end the "Otherwise" sub-bullet after "§7.3 step 6 applies to it." and put the rest in a third line at the
  "Rebuild" level, e.g. "  - **Both branches:** setup never enables the service (§4.1) … **Laptop pull after a
  rebuild** (CD14-2): … Target **under 2 hours**, drilled once." Also indent the "Otherwise" continuation lines by
  four spaces, like the first sub-bullet.

---

## Considered, not findings

- The kept-DB branch names no health check after `enable --now`; §7.3's exit and §7.2 step 5 do. The uptime checker
  (§9) and the runbook cover it; RB-3 is written with the spec.
- A box lost **during** a restore, after `pos-cloud-set-db` and before `restore-bump`: the kept-DB branch would skip
  the bump. This needs an instance failure inside a minutes-long window that is already rare. The unit is
  `disabled` then (§7.3 step 1), which tells the operator a restore was running. Runbook line at most.
- §4.1 "After `pos-cloud-set-db`, a plain deploy is never used" read alone also covers setup, whose first deploy is
  a plain one after `set-db`. In context the sentence is about a restore ("a deploy after a restore abandoned …"),
  and runs 14–15 accepted it. Not raised.
- §16's picture lists three alarms; §9 has four. A picture, not a contract (runs 14–15 said the same).
- "Changes in vX" blocks stop at v1.3; history, not current text.

---

## YAGNI check (3-branch pilot)

- Nothing to cut. v1.6 adds no flag, file, script or tool. The kept-DB branch is **shorter** than before (no PITR,
  no checklist steps 1–5, no `restore-bump`) and uses only existing pieces (`pos-cloud-set-db`, `--no-start`, the
  deploy note).
- **Keep:** the deploy note, the deploy-log `logger` line, `--no-start`, `--unpack-only`, `pos-cloud-set-db`,
  `pg_service.conf` with its two temporary entries, the `posbackup` forced-command user, 3 monthly snapshots, the
  owner's emergency sheet. Each still names a failure at this scale, and none can be merged into another.

---

## Verified correct

- **Code citations re-read this run:** `main.ts:10-24` (env → pool → migrate → server → `listen` on `0.0.0.0`; exit 1
  on failure); `client.ts:3-5` (bare `new pg.Pool({ connectionString })`); `env.ts:4-13` (five required vars, ≥ 32
  bytes for both secrets); `migrate.ts:70` (`INSERT INTO schema_migrations (version, name, …)`), `:92` (bare file
  name), `:95-98` (versions must be sequential); the 8 transaction sites `lib/idempotency.ts:22, 64`,
  `cli/system-context.ts:19`, `hub-registration/service.ts:37, 92`, `owner-auth/service.ts:176, 266, 357`;
  `hub-registration/service.ts:64` (`sha256(branchApiKey)`); `tenant-scope.ts:66` and `owner-auth/service.ts:373`
  (`credential_version`); `config-version.ts:20, 43` (`+ 1`); `config-poller.ts:162` (`config_version >
  currentConfig`); `restore-bump.ts:8-10`; `client-dist.ts:9, 11`; `server.ts:112-113`; `apps/hub/src/lib/health.ts:6`
  (`'0.0.0'`); `pnpm-lock.yaml:1569` (`pg-connection-string@2.14.1`); `gate.yml:2` (public repo); root `engines`
  `>=22.22.2 <23`; `c6473330` exists (merge of PR #715).
- **Spec citations:** foundation `:263-264`, `:1167-1170`, `:1722-1727`, `:1912`, `:1919`, `:1959`; README `:123`
  (R1), `:132` (R10); `stories.md:300-306` (UAE first market). All correct.
- **Section references in the new text:** §8.3 step 2 → §7.3 step 6; §8.4 → §3.4a, §7.3 step 3, §7.3 step 6, §4.1;
  §17.15 → §8.3, §8.4. Labels: CD15-1 / CD15-2 each used once in the body and once in §17.15; no label reused.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. Unchanged and consistent in decision 5, §7.2,
  §8.2, §10.1, §16.
- **§3.4a** still lists "rebuild (§8.4)" among **new** databases; with v1.6 that applies to the "Otherwise" branch
  only, which the checklist's own words ("every **new** DB") already say. No contradiction.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
