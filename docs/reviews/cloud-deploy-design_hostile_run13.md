# Hostile review, run 13: `docs/design/deploy/cloud-deploy-design.md` v1.3

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `249644a`). The reviewer did not write the doc.
Runs 1–12: `docs/reviews/cloud-deploy-design_hostile_run{1..12}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items left to a setup check (window crossing midnight or touching, image
swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked: the whole v1.3 read end to end, plus the v1.2 → v1.3 diff (`e1d15c0..249644a`, one file). Every
restore exit and every deploy / rollback path walked again against `current`, `previous`, the deploy note (lines and
marks), the DB's `schema_migrations` and the unit's enabled / active state. Code re-read: `migrate.ts`, `client.ts`,
`main.ts`, `cli/restore-bump.ts`, every `pool.connect()` in `apps/cloud/src`, `config-poller.ts:160-162`,
`config-version.ts:20, 43`, both `package.json` files, root `package.json`. v1.3 adds no new outside fact, so no web
check was needed; a search on the Node 22 end-of-life date (2026-12-16) returned nothing that changes §4.3. No
database or service was started; nothing was left behind.

**Verdict: APPROVE WITH FIXES.** CD12-1 is fixed: the roll-forward exit now uses `--no-start` → bump →
`enable --now`, and `previous` stays empty. Nothing from runs 1–11 has come undone. The new "one rule" sentence is
worded a little too widely. It now says every exit "switches with `--no-start`", which leaves `previous` empty. That is
false when R is `current`, where §7.3 itself says "no switch" (the exact wording CD10-3 fixed). And §4.1 still says a
plain deploy after an abandoned restore turns the service back on, which the new sentence forbids. Both are wording
fixes only. Neither one changes what the system does.

Counts (new findings): Blocker 0 · Major 0 · Minor 0 · Nit 2.
Run-12 findings: 1 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–11 spot-check: nothing undone.

---

## Run-12 findings: status in v1.3

| # | Status | Evidence |
|---|---|---|
| CD12-1 | FIXED | §7.3 step 3 "No release matches": roll forward with D "as a **restore exit**, not a normal deploy: `pos-cloud-deploy cloud-<D> --sha256 <hash> --no-start` → `restore-bump` for every tenant → `systemctl enable --now pos-cloud` → health check — this **is** steps 4–5 for that case". "One rule for every path" covers "an abandoned restore followed by a roll-forward" and says "A plain deploy is never the restore's exit." RB-3 lists the same order. `--no-start` leaves `previous` empty (§7.2 "Two extra modes"), so a D that fails health cannot `--rollback` to C (the script refuses with no `previous`, §7.2, C-10). D gets its note line. |

Run-1–11 spot-check (still in v1.3): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`); C-7 (`tsx` still a
devDependency, `apps/cloud/package.json:31`; a dependency in the hub, `:23`); CD3-1 / CD4-6 (the 8 sites are still
exactly the `pool.connect()` + `BEGIN` blocks; `owner-auth/routes.ts:83`, `plugins/tenant-scope.ts:82` and
`migrate.ts:40` are rightly left out); CD4-8 (main and all CLIs still share `createPool`, re-exported by
`migrate.ts:7-9`, as §3.3 says); CD6-1; CD6-2; CD7-1; CD7-2; CD8-2; CD8-3; CD9-2; CD10-1 to CD10-4; CD11-1; CD11-2;
CD11-3 (`--rollback --no-start` only in history blocks and §17). `c6473330` is an ancestor of the head. Migrations are
still `0001`–`0031`. `client.ts:3-5` is still the bare pool.

---

## New findings

### CD13-1 (Nit): "One rule" says every exit switches with `--no-start` and empties `previous`; R = `current` does neither
- **Section:** §7.3 "One rule for every path" vs §7.3 step 3, second bullet; RB-3.
- **Evidence:** The new sentence: "every way out of the restore — **R found**, roll-forward with D, or an abandoned
  restore followed by a roll-forward — uses the same order: **switch with `--no-start`** (which leaves `previous`
  empty …)". Step 3 says the opposite for the common case: "R is `current` → no switch; `previous` stays as it was —
  harmless, because `previous` is older" (the CD10-3 wording). A data-only restore (operator mistake) always gives
  R = `current`. If an operator follows the one rule literally and runs `pos-cloud-deploy cloud-<current> --no-start`,
  two rules collide: §7.2 step 4 says a retry of `current` "leave[s] both links as they are", and `--no-start` says it
  "leaves `previous` empty". Either result is harmless (`previous` is older), and step 2 would reprint an old PITR time
  in the human-aid log. So nothing breaks. But the text now contradicts itself, and the spec writer has to guess which
  rule wins.
- **Fix:** in the one-rule sentence, write "**switch with `--no-start` when R is not `current`** (R = `current`: no
  switch, §7.3 step 3) → `restore-bump` … → `enable --now` → health check". Change "(which leaves `previous` empty, so
  no later `--rollback` can reach the release the restore is leaving)" to "(the switch leaves `previous` empty …)".
  RB-3: "`--no-start` switch (if R is not `current`)".

### CD13-2 (Nit): §4.1 still makes a plain deploy the way out of an abandoned restore
- **Section:** §4.1 `[Install]` bullet vs §7.3 "One rule for every path".
- **Evidence:** §4.1: "**Every normal deploy** runs `systemctl enable` and then `restart` … so the first deploy turns it
  on, and **a deploy after an abandoned restore turns it back on (CD7-3)**." §7.3 (v1.3): "an abandoned restore
  followed by a roll-forward — uses the same order: switch with `--no-start` … A plain deploy is never the restore's
  exit." The §4.1 sentence is still right for one case: a restore abandoned **before** `pos-cloud-set-db` (production
  DB untouched, no bump needed). After `set-db` it is the CD12-1 path again: a plain deploy sets `previous` to the
  release the restore left, and starts the app before `restore-bump`. §4.1 does not say which case it means.
- **Fix:** §4.1: "and a deploy after a restore abandoned **before `pos-cloud-set-db`** turns it back on (CD7-3; after
  `set-db` the restore exit of §7.3 applies)."

---

## Restore and deploy paths, walked (v1.3, with CD13-1 / CD13-2 wording applied)

| Path | Links (`current` / `previous`) | Note | Unit | Result |
|---|---|---|---|---|
| Normal deploy X → Y | Y / X | new line Y | enable → restart | OK |
| Retry of Y | unchanged | none new | enable → restart | first PITR time reprinted |
| `--rollback` (no new migration) | X / none | Y's newest line marked | restart | second `--rollback` refuses |
| Restore, data-only (R = `current`) | unchanged | none | disabled → bump → `enable --now` | OK (`previous` older, harmless) |
| Restore, code-only C damaged data | B / none | C marked first | disabled → `cloud-B --no-start` → bump → start | OK |
| Restore, bad migration, to C's printed time | B / none | — | same | OK |
| No release matches → roll forward D | D / none | new line D | disabled → `cloud-D --no-start` → bump → `enable --now` | D fails health → `--rollback` refuses (CD12-1 fixed) |
| No release matches → re-restore to C's printed time | B / none | — | same order | OK |
| Restore abandoned after `set-db` → roll forward D | D / none | new line D | same as above | OK |
| Restore abandoned before `set-db` → plain deploy D | D / C | new line D | enable → restart | OK: production DB untouched, no bump needed (CD13-2 wording) |
| Rebuilt box | R / none | — | never enabled by setup → `--no-start` → bump → `enable --now` | OK |
| Rehearsal (`--unpack-only`) | unchanged | none | untouched | OK |

Checked on the roll-forward exit: `restore-bump` now runs from D's folder before D's boot migration. The CLI does not
migrate (`restore-bump.ts:75`, plain `createPool`, no `migrate` call), and it touches only `tenants.directory_version`,
`branches.config_version` and `branch_owner_sync.generation` in one transaction (`:17-48`). So it works on the
restored schema unless D's own new migration changes those three columns, and even then it fails inside its
transaction, writes nothing and starts nothing. That is fail-safe. It is not a finding.

---

## YAGNI check (3-branch pilot)

- Nothing to cut. v1.3 adds no flag, file, script or step. It reuses `--no-start` for the roll-forward exit.
- **Keep:** the deploy note (one line per deploy, per-line marks), the deploy-log `logger` line, `--no-start`,
  `--unpack-only`, the one-rule order. Each prevents a named failure at this scale, and none can be merged into another.

---

## Verified correct

- **Last-name rule:** `listMigrations` refuses gaps (`migrate.ts:95-98`); `migrate` refuses an unknown DB row
  (`:53-56`) and a changed name or checksum (`:57-62`). Equal last names mean equal lists.
- **Hub bump reason:** `config-poller.ts:162` applies a config only when `config_version > currentConfig`;
  `config-version.ts:20, 43` add 1. §7.3's reason for the bump stands.
- **Code citations** re-read this run: `main.ts:10-24` (boot order; `listen` on `0.0.0.0`, so C-2 is needed);
  `client.ts:3-5`; `migrate.ts:53-62, 95-98`; `restore-bump.ts:8-10`; the 8 transaction sites; `package.json` `engines`
  `>=22.22.2 <23`, pnpm 12.15.0. All correct. Others were checked in run 12 and the doc text around them has not changed.
- **Section references in the v1.3 text:** §7.3 step 3 "steps 4–5" point at the restore's steps 4 and 5; §17.12 →
  §7.3, RB-3; "Changes in v1.3" matches the body. Labels: CD12-1 used once; no label reused.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`. Unchanged and consistent in decision 5, §7.2,
  §8.2, §10.1, §16.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
