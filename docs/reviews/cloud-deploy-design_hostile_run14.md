# Hostile review, run 14: `docs/design/deploy/cloud-deploy-design.md` v1.4

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `09d5288`). The reviewer did not write the doc.
Runs 1–13: `docs/reviews/cloud-deploy-design_hostile_run{1..13}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot, real
production cloud) are taken as given. Only their consequences are checked. Items left to a setup check (window
crossing midnight or touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the v1.3 → v1.4 diff (`249644a..09d5288`, one design file plus the run-13 review), then the
whole v1.4 text read end to end. Code citations re-read (list under "Verified correct"). One outside fact re-checked
on the web: the Lightsail data-transfer FAQ lists Mumbai, Sydney, Jakarta, Malaysia, Hong Kong and São Paulo as the
half-allowance regions; Singapore is not one, so "full transfer allowance" (§2, §13, D-1) holds. `ln -sfn` checked
with `strace` on coreutils 9.4 (Ubuntu 24.04's version): it makes a temp link and `renameat`s it over `latest.age`,
so §8.2's "atomic" is true. No database or service was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** Both run-13 nits are fixed and nothing from runs 1–12 has come undone. Two small
gaps remain, both about what happens *after* a recovery path, not the path itself: a PITR restore never says what to
do with the old production database, and a rebuilt box breaks the laptop pull on a changed SSH host key. Each is a
one-line runbook fix. Neither changes the design.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 2.
Run-13 findings: 2 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–12 spot-check: nothing undone.

---

## Run-13 findings: status in v1.4

| # | Status | Evidence |
|---|---|---|
| CD13-1 | FIXED | §7.3 "One rule for every path" now reads "switch with `--no-start` **when R is not `current`** (… when R is `current` there is no switch, step 3) → `restore-bump` for every tenant → `systemctl enable --now pos-cloud` → health check". This matches step 3's "R is `current` → no switch; `previous` stays as it was". RB-3 says "`--no-start` switch when R is not `current`" (CD12-1, CD13-1). The two rules no longer collide. For the roll-forward exit the switch target is D, which is never `current`, so the sentence still reads right there. |
| CD13-2 | FIXED | §4.1: "a deploy after a restore abandoned **before** `pos-cloud-set-db` turns it back on (CD7-3). After `pos-cloud-set-db`, a plain deploy is never used: §7.3's restore exit applies (CD13-2)." This matches §7.3 "A plain deploy is never the restore's exit." §17.13 records both. |

Run-1–12 spot-check (still in v1.4): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`, §4.1); C-7 (`tsx`
still a devDependency, `apps/cloud/package.json:31`; a dependency in the hub, `apps/hub/package.json:23`); CD3-1 /
CD4-6 (8 transaction sites, `statement_timeout`, `query_timeout` only on health); CD4-8 (`main.ts:3` still imports
`createPool` from `migrate.js`, shared with the CLIs, e.g. `restore-bump.ts:3`); CD6-1, CD7-1, CD7-2 (§7.2 link
rules); CD8-2 (retry reprints the first PITR time); CD8-3 (§3.6 `disable --now`); CD9-2 (`--no-start` leaves
`previous` empty); CD10-1 to CD10-4, CD11-1, CD11-2 (§7.3 step 3 R choice, note marks); CD11-3 (`--rollback
--no-start` only in history and §17); CD12-1 (roll-forward exit order). `c6473330` is an ancestor of the head.
Migrations are still `0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD14-1 (Nit): a restore never says what happens to the old production database
- **Section:** §7.3 "Restore" steps 2–5 and the closing lines; RB-3. Compare §3.6.
- **Evidence:**
  - A PITR or snapshot restore always lands in a **new** database (§3.1). After `pos-cloud-set-db`, production points
    at the new DB. The old DB is still running and still billed ($15/month, §13). Nothing in §7.3, §8.4 or RB-3 says to
    keep it or delete it. The only "delete the old DB (with a final snapshot) after 7 days" is in the resize runbook
    (§3.6, line 372). So after a restore the bill quietly rises from ≈ $27–33 to ≈ $42–48 until someone notices. The
    Budgets e-mail fires only if the ceiling (decision 3, still open) is set close to the design's total.
  - §7.3 also says "config edits made then are redone by hand". The old DB is the one place that still holds those
    edits (and their `config_audit` rows). The text does not say to read them from there before it goes.
- **Fix:** add to §7.3 after step 5, and to RB-3: "Keep the old production DB for 7 days (read the config edits made
  after the restore point from it, `config_audit`), then delete it **with a final snapshot**, as in §3.6. Same for the
  old DB after a rebuild in the same account (§8.4)."

### CD14-2 (Nit): a rebuilt box breaks the laptop pull on a new SSH host key
- **Section:** §8.4 "Rebuild" and "AWS account lost"; §8.2 "The laptop script"; RB-3.
- **Evidence:** The laptop pull is `ssh posbackup@<box static IP> > new.age`, run by a systemd user timer, so it has no
  terminal to answer a host-key prompt. A rebuilt instance (§8.4: "new instance from the setup script → … → same
  static IP") has new SSH host keys. OpenSSH then refuses the connection ("REMOTE HOST IDENTIFICATION HAS CHANGED") on
  every run. After an AWS account loss the IP changes too, so the script's address is also wrong. The 2-day "no new
  file" warning (§8.2, §9) does catch this, so it is not silent. But the off-AWS copy stops right after a rebuild,
  which is exactly when it matters most, and neither §8.4 nor RB-3 lists the step to fix it.
- **Fix:** add to §8.4 (both bullets) and RB-3: "After the rebuild, on the laptop: remove the old host key
  (`ssh-keygen -R <static IP>`), update the IP in `pos-backup-pull` if it changed, run one pull by hand and accept the
  new key after checking its fingerprint against the box (`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` over the
  developer's own SSH session)."

---

## Considered, not findings

- §3.3 "Only one script, `pos-cloud-set-db`, ever writes them" while setup writes the JWT secrets into `cloud.env`
  and §6.2 rotates them by hand there. Read in context ("The DB login lives in two files") it means the DB login, and
  the spec writer will make `set-db` replace only `DATABASE_URL`. Script internals; not a finding.
- §4.1 "After `pos-cloud-set-db`, a plain deploy is never used" sits in the restore sentence. Setup also runs
  `set-db` before the first (plain) deploy, but the same sentence opens with "the first deploy turns it on", so the
  context is clear.
- §7.3 step 3 "from the folder if it is still on the box, else from its GitHub release asset" vs §7.2 step 1
  "download the asset". Assets stay on GitHub, so either works; how the script reuses a folder is the spec's call.
- §16's picture lists three alarms; §9 has four (DB CPU). A picture, not a contract.

---

## YAGNI check (3-branch pilot)

- Nothing to cut. v1.4 adds no flag, file, script or step; it only rewords two sentences.
- **Keep:** the deploy note, the deploy-log `logger` line, `--no-start`, `--unpack-only`, `pos-cloud-set-db`,
  `pg_service.conf`, the `posbackup` forced-command user, 3 monthly snapshots, the owner's emergency sheet. Each still
  names a failure at this scale, and none can be merged into another. The two fixes above are runbook lines, not new
  pieces.

---

## Verified correct

- **Code citations re-read this run:** `main.ts:10-24` (boot order; `listen` on `0.0.0.0`, so C-2 is needed);
  `client.ts:3-5`; `env.ts:4-13` (five required vars, ≥ 32 bytes for both secrets); `restore-bump.ts:8-10, 17-48`
  (one transaction, `--tenant <id>` usage); `cli/system-context.ts:19` (bare `client.release()` today, one of the 8
  sites); `config-poller.ts:162` (`config_version > currentConfig`); `config-version.ts:20, 43` (`+ 1`);
  `tenant-scope.ts:66` and `owner-auth/service.ts:373` (`credential_version` checks); `hub-registration/service.ts:64`
  (`sha256(branchApiKey)`); `client-dist.ts:9, 11` (dist path relative to the source file; CSP); `server.ts:112-113`;
  `apps/hub/src/lib/health.ts:6` (`HUB_VERSION = '0.0.0'`); `pnpm-lock.yaml:1569` (`pg-connection-string@2.14.1`);
  `apps/cloud/package.json` dependencies (`@pos/domain`, `@pos/events` only, so "3 of 7 projects" stands).
- **Spec citations:** foundation `:263-264` (Mumbai, smallest managed tier), `:1167-1170` ("Fastify API (Docker —
  D55)"), `:1912` (single Docker container), `:1919` (D57 deferred footprint), `:1722-1727` (§6.4 base URL), `:1959`
  (OQ10, OQ11 in "Resolve"); README `:123` (R1), `:132` (R10); `gate.yml:2` (public repo); `stories.md:300-306` (UAE
  first market). All correct.
- **Section references:** §4.1 → §7.2 step 4 (enable + restart) and §10.2; §7.3 one rule → "step 3"; §8.4 → §7.3
  step 3, §3.4a, §4.1; §12 → §8.3 steps 1–3 and 6; §14 H-1 → §11.6; decision numbers 2, 4, 5, 6, 9, 10 point at the
  right items; §17.13 → §7.3, RB-3, §4.1. Labels: CD13-1 / CD13-2 used once each; no label reused.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. Consistent in decision 5, §7.2, §8.2, §10.1,
  §16.
- **Restore and deploy paths** (run 13's table) walked again with v1.4's wording: every row still gives the same
  links, note lines and unit state, and the text now says exactly that for R = `current` and for a restore abandoned
  before or after `set-db`.
- **Outside facts:** Singapore has the full Lightsail transfer allowance (data-transfer FAQ); `ln -sfn` is atomic on
  coreutils 9.4.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
