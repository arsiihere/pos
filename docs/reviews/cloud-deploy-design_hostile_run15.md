# Hostile review, run 15: `docs/design/deploy/cloud-deploy-design.md` v1.5

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `dc3bb96`). The reviewer did not write the doc.
Runs 1–14: `docs/reviews/cloud-deploy-design_hostile_run{1..14}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot, real
production cloud) are taken as given. Only their consequences are checked. Items left to a setup check (window
crossing midnight or touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the v1.4 → v1.5 diff (`73ae9b8..dc3bb96`, one file, +22 / −4), then the whole v1.5 text read
end to end. Code and spec citations re-read (list under "Verified correct"). `config_audit` checked in the cloud
migrations. `ssh-keygen -lf` and `ssh-keygen -R` run on Ubuntu 24.04.5 with OpenSSH 9.6p1 against a throw-away key
in a temp directory (removed afterwards). No database or service was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** Both run-14 nits are fixed in the places §17.14 names, and nothing from runs 1–13
has come undone. The new §7.3 step 6 adds a second hand-written `pg_service.conf` entry, which contradicts §8.3's
"the **one** exception". And §8.4's rebuild still has no line for the old DB (run 14's fix asked for one), which also
shows a missing case: the instance is lost but the DB is fine. Both are one-sentence fixes. Neither changes the design.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 2.
Run-14 findings: 2 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–13 spot-check: nothing undone.

---

## Run-14 findings: status in v1.5

| # | Status | Evidence |
|---|---|---|
| CD14-1 | FIXED | §7.3 Restore step 6: "keep it 7 days … read them from its `config_audit` (`pos-cloud-psql` with a temporary `old` service entry, removed afterwards) … Then delete it with a final snapshot, as §3.6 does". RB-3 lists "keeping the old DB 7 days and reading lost edits from its `config_audit` (CD14-1)". `config_audit` is a real cloud table (`0002_restaurant_setup.sql:10`, insert-only, `before` / `after` JSONB, `at`), widened for staff/roles (`0005`), variants (`0006`), engine config (`0007`), zones (`0009`), billing (`0014`), inventory (`0018`), recipes (`0019`) and meal people (`0028`), so it does list the config edits. The old DB is private-mode in the same account and region, so the box can reach it with the same CA bundle. The `old` service entry is new text and clashes with §8.3 (CD15-1). The §8.4 half of run 14's suggested fix was not taken (CD15-2); RB-3 covers it in general words only. |
| CD14-2 | FIXED | §8.4 Rebuild: "`ssh-keygen -R <old IP>`, update the IP in the pull script if it changed, check the new host-key fingerprint (shown in the browser SSH session with `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`), then run one pull by hand". RB-3 lists it. The "AWS account lost" bullet says "the same rebuild", so it inherits the step. Checked on Ubuntu 24.04.5 / OpenSSH 9.6p1: the `.pub` host key is `0644` (no sudo needed), `-lf` prints `256 SHA256:… (ED25519)`, the same SHA-256 form the client shows; the client's default `HostKeyAlgorithms` puts plain `ssh-ed25519` first, so the prompt shows the ED25519 key; `ssh-keygen -R <ip>` removes a hashed entry (`HashKnownHosts yes` is Ubuntu's default). The browser SSH session is reached through the AWS console, so it is a trusted channel for the fingerprint. |

Run-1–13 spot-check (still in v1.5): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`, §4.1); C-7 (`tsx`
still a devDependency at `apps/cloud/package.json:31`, a dependency at `apps/hub/package.json:23`); CD3-1 / CD4-6
(the 8 sites still each `pool.connect()` at the cited lines; `statement_timeout`; `query_timeout` only on health);
CD6-1, CD7-1, CD7-2 (§7.2 link rules); CD8-2 (retry reprints the first PITR time); CD8-3 (§3.6 `disable --now`);
CD9-2 (`--no-start` leaves `previous` empty); CD10-1 to CD11-2 (§7.3 step 3, newest unmarked note line); CD11-3
(`--rollback --no-start` only in history); CD12-1, CD13-1 (one exit order, "when R is not `current`"); CD13-2 (§4.1).
Migrations are still `0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD15-1 (Nit): §7.3 step 6 adds a second hand-written service entry; §8.3 still says the drill entry is "the one exception"
- **Section:** §7.3 Restore step 6 (new in v1.5); §8.3 step 2; §3.3.
- **Evidence:** §3.3: "Only one script, **`pos-cloud-set-db <endpoint>`**, ever writes them". §8.3 step 2: "Add a
  `drill` entry to `pg_service.conf` (by hand — the **one** exception to 'only `pos-cloud-set-db` writes it'; removed
  again in step 6)". §7.3 step 6 now adds "a temporary `old` service entry, removed afterwards" to the same file, also
  by hand. Two places now say different things about who may write `pg_service.conf`. Run 14 accepted §3.3's wording
  only because §8.3 named the single exception; that reasoning no longer holds.
- **Fix:** in §8.3 step 2 replace "the **one** exception" with "one of two exceptions (the other is the temporary
  `old` entry of §7.3 step 6); both are removed after use, and the `pos` entry is only ever written by
  `pos-cloud-set-db`".

### CD15-2 (Nit): §8.4 rebuild always makes a new DB and never says what happens to the old one
- **Section:** §8.4 "Rebuild"; compare §7.3 step 6 and run 14's CD14-1 fix text ("Same for the old DB after a
  rebuild in the same account (§8.4)").
- **Evidence:** §8.4: "new instance from the setup script → env file → same static IP → DB from PITR, snapshot, or the
  newest laptop dump → **new database checklist**". There is no option to keep the production DB. But the likely way
  to lose "the cloud" at this scale is losing the **instance** (§9's "instance status check failed"); the managed DB
  is a separate resource and usually still fine. Followed as written, the rebuild then (a) restores PITR to the last
  5-minute mark and silently drops up to 5 minutes of cloud writes that the old DB still holds, (b) runs a
  `restore-bump` that is not needed, and (c) leaves the old DB running and billed ($15/month, §13) with no step to
  delete it. §7.3 step 6 covers (c) for a restore, but §8.4 does not point to it; RB-3's general "keeping the old DB 7
  days" is the only cover. Same-account rebuilds were named in run 14's fix and were not added.
- **Fix:** one sentence in §8.4 Rebuild: "If the production DB still answers (only the instance is lost), keep it:
  skip the PITR and the checklist's steps 1–5, run `pos-cloud-set-db <its endpoint>`, then go on from 'pick R'. If a
  new DB was made while the old one still exists, §7.3 step 6 applies to the old one."

---

## Considered, not findings

- §7.3 step 6 says the old DB is "the only place that still holds the config edits made after the restore point".
  Other lost writes after that point (an owner's password change, a hub paired in that time) are not in
  `config_audit`. §7.3 already says "Cloud writes after the restore point are lost", and §8.4 says a hub paired after
  the dump is paired again. With a 7-day PITR window and three hubs this is rare, and the runbook can name it.
- §8.4 "check the new host-key fingerprint (shown in the browser SSH session …)": after an AWS account loss with a
  move to "another provider" there is no Lightsail browser SSH. Any provider's web console does the same job; this is
  runbook wording.
- §7.3 step 6 "delete it with a final snapshot … so it stops billing": the final snapshot itself bills a few cents.
  Same as §3.6; snapshot billing is left to a setup check.
- §16's picture lists three alarms; §9 has four. A picture, not a contract (run 14 said the same).
- The "Changes in vX" blocks stop at v1.3; v1.4 and v1.5 are described only in the header bullets. History, not
  current text.

---

## YAGNI check (3-branch pilot)

- Nothing to cut. v1.5 adds no flag, file, script or tool. Step 6's temporary `old` entry is the cheapest way to read
  the old DB with the existing `pos-cloud-psql --service` option; it needs no new code.
- **Keep:** the deploy note, the deploy-log `logger` line, `--no-start`, `--unpack-only`, `pos-cloud-set-db`,
  `pg_service.conf`, the `posbackup` forced-command user, 3 monthly snapshots, the owner's emergency sheet. Each still
  names a failure at this scale, and none can be merged into another. CD15-2's fix makes the common rebuild
  **shorter** (no PITR, no checklist steps 1–5).

---

## Verified correct

- **Code citations re-read this run:** `main.ts:10-24` (boot order; `listen` on `0.0.0.0`); `client.ts:3-5` (bare
  `new pg.Pool({ connectionString })`); `env.ts:4-13` (five required vars, ≥ 32 bytes for both secrets);
  `migrate.ts:70` (`INSERT INTO schema_migrations (version, name, …)` with `file.name`), `:92` (bare file name),
  `:95-98` (versions must be sequential); the 8 transaction sites `lib/idempotency.ts:22, 64`,
  `cli/system-context.ts:19`, `hub-registration/service.ts:37, 92`, `owner-auth/service.ts:176, 266, 357` (each a
  `pool.connect()`); `hub-registration/service.ts:64` (`sha256(branchApiKey)`); `tenant-scope.ts:66` and
  `owner-auth/service.ts:373` (`credential_version` checks); `config-version.ts:20, 43` (`+ 1`);
  `config-poller.ts:162` (`config_version > currentConfig`); `client-dist.ts:9, 11` (dist path relative to the source
  file; CSP); `server.ts:112-113`; `apps/hub/src/lib/health.ts:6` (`HUB_VERSION = '0.0.0'`); `pnpm-lock.yaml:1569`
  (`pg-connection-string@2.14.1`); `gate.yml:2` (public repo).
- **`config_audit`:** exists as a cloud table (`apps/cloud/src/db/migrations/0002_restaurant_setup.sql:10`), insert-only
  by trigger, with `before` / `after` / `at`; written by the config services (`lib/config-audit.ts`).
- **`ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub` on Ubuntu 24.04:** works without sudo (`0644`), prints the
  SHA-256 fingerprint the client shows; `ssh-keygen -R` handles hashed `known_hosts`.
- **Spec citations:** foundation `:263-264`, `:1167-1170`, `:1912`, `:1919`, `:1959`; README `:123` (R1), `:132` (R10);
  `stories.md:300-306` (UAE first market). All correct.
- **Section references:** §7.3 step 6 → §3.6 (final snapshot, 7 days); §8.4 → §7.3 step 3, §3.4a, §4.1; RB-3 →
  CD14-1, CD14-2; §17.14 → §7.3 step 6, §8.4, RB-3; §4.1 → §7.2 step 4, §10.2; §12 → §8.3 steps 1–3 and 6; §14 H-1 →
  §11.6. Labels: CD14-1 / CD14-2 used once each in §17; no label reused.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. Consistent in decision 5, §7.2, §8.2, §10.1,
  §16.
- **Restore and deploy paths** walked again with v1.5's text: step 6 comes after the service is back up, so it does not
  change any link, note line or unit state.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
