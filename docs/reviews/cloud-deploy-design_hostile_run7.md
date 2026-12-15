# Hostile review, run 7: `docs/design/deploy/cloud-deploy-design.md` v0.7

Reviewed on 2026-12-16, branch `docs/deploy-design` (PR #716, head `694d223`). The reviewer did not write the doc.
Runs 1–6: `docs/reviews/cloud-deploy-design_hostile_run{1..6}.md`. The owner decisions (Singapore, $15 DB,
`pos.linecard.co` at Namecheap, own AWS account, port 22 open with key-only login, Linux laptop pull as `posbackup`,
night window 03:00–05:00 PKT, no support phone, Node 24 separate, go-live gate only for the real pilot) are taken as
given. Only their consequences are checked. Items the doc leaves to a setup check (window crossing midnight or
touching, image swap, $15 DB encryption, snapshot billing) are not raised again.

How this was checked (2026-12-16): the whole v0.7 read end to end, plus the v0.6 → v0.7 diff (`e92a88f..694d223`).
Sources: systemd `systemctl(1)` (freedesktop.org "latest", fetched 2026-12-16: `--now` with `enable`/`disable`;
enable and start are separate; `restart` starts a unit that is not running); local `systemctl --version` is
`255.4-1ubuntu8.19` (the Ubuntu 24.04 build). Code: `apps/cloud/src/db/migrate.ts`, `cli/restore-bump.ts`,
`cli/system-context.ts`, the 8 transaction sites, `package.json`; foundation and README line references. No database
was started; the port-5433 test Postgres was not touched; no files were left behind.

**Verdict: APPROVE WITH FIXES.** All six run-6 findings are fixed. The new `previous` link has two edge cases where it
again points at a release whose boot re-runs a migration the restore threw away (the exact CD6-1 hazard): `--rollback`
is a toggle, and a re-deploy of the same release overwrites `previous`. A third, smaller gap: once a restore has
disabled the service, only the restore's own last step enables it again. Each fix is one or two sentences, and the
third one lets the doc drop setup's new `--rebuild` flag.

Counts (new findings): Blocker 0 · Major 0 · Minor 2 · Nit 1.
Run-6 findings: 6 FIXED · 0 PARTIAL · 0 NOT FIXED. Run-1–5 spot-check: nothing undone.

---

## Run-6 findings: status in v0.7

| # | Status | Evidence |
|---|---|---|
| CD6-1 | FIXED | §7.2 step 4 sets `previous` to where `current` pointed before the switch; step 6 never deletes the `current` or `previous` folder; the paragraph after step 6 defines "the previous release" as the link, never "next-newest folder"; `--unpack-only` touches neither link; C-10 lists it. Two edge cases of the new link → CD7-1, CD7-2. |
| CD6-2 | FIXED | §7.3: `systemctl disable --now` first, `--rollback --no-start` right after (before PITR), `systemctl enable --now` last. §8.4: setup `--rebuild` skips the enable, the rebuild ends with `enable --now`. systemctl(1): `--now` with `disable` also stops, with `enable` also starts. Nothing between the switch and the bump needs the new release: PITR, the checklist, `pos-cloud-set-db` and `pos-cloud-psql` are shell/psql only, and `restore-bump` (`cli/restore-bump.ts`, `system-context.ts`) runs no migrations, so running it from the old release on the restored (old-schema) DB is correct. Re-enabling after an abandoned restore → CD7-3. |
| CD6-3 | FIXED | §7.2: `--unpack-only` does step 1 (download, typed SHA-256 check, `RELEASE` commit check — both still run) and step 4's unpack + `chown` only; no step 2–3 prompt, no link change. |
| CD6-4 | FIXED | §12 now ends with "§8.3 step 6 (delete the copy, `drill.env` and the `drill` service entry)". |
| CD6-5 | FIXED | §3.3: the `verify-full` `select 1` as `poscloud` proves the temp `pg_service.conf`; `sudo -u poscloud test -r` checks the temp `cloud.env`. The wording now says exactly what is tested. |
| CD6-6 | FIXED | §17.3 CD3-7 row: "since v0.5 (CD4-9) setup only enables and the first deploy starts it". |

Run-1–5 spot-check (still in v0.7): CD-3 (`RestartSec=5`, `StartLimitIntervalSec=0` in `[Unit]`), CD-4/C-7 (`tsx`
still in `devDependencies`, `apps/cloud/package.json:31`), CD-12 (IPv6 off), CD2-1 (`pipefail`, size checks),
CD2-2 (forced-command `posbackup` key), CD2-8 (`pg_service.conf`), CD3-1 (`statement_timeout`, health-only
`query_timeout`), CD3-3 (`/bin/sh`, `ssh`), CD3-4 (setgid + `UMask=0027`), CD4-1 (drop-in reset), CD4-6 (all 8
sites are still `pool.connect()` at the cited lines), CD4-8, CD4-9, CD5-1 (`--rollback --no-start`), CD5-2
(`install -m 0640 -o root -g poscloud`), CD5-3 (`TimersCalendar`), CD5-6 (`pos-*.age`). All hold.

---

## New findings

### CD7-1 (Minor): `--rollback` is a toggle, so it can land on the release the restore just undid
- **Section:** §7.2 ("`--rollback` swaps `current` and `previous`"; the paragraph defining "the previous release"),
  §7.3 restore, C-10.
- **Evidence:**
  - Start: `current` = C (new migration, failed or bad), `previous` = B. The restore runs `--rollback --no-start`:
    `current` = B, `previous` = C.
  - **Restore restarted from the top.** The restore is long (a new DB from PITR, the checklist) and may go wrong
    midway (wrong PITR time, a failed create). An operator who starts the runbook again runs `--rollback --no-start`
    a second time: the swap puts `current` back on **C**. `set-db` → `restore-bump` → `enable --now` then boots C
    on the restored DB, and C's boot re-runs the migration the restore is undoing (`migrate.ts:63-79` applies every
    file the DB lacks).
  - **Rollback after a restore.** After a finished restore `previous` = C. A later plain `--rollback` (§7.3 "No new
    migrations") boots C on production and runs the undone migration. This contradicts the doc's own paragraph:
    `previous` is meant never to be a release "whose boot would then run its rejected migration".
  - With no `previous` at all (first deploy; first deploy after a rebuild) the doc does not say what `--rollback`
    does.
- **Fix:** §7.2: "`--rollback` points `current` at `previous` and **removes** `previous`; it refuses when there is no
  `previous`." So a second run refuses instead of switching back, and after a restore nothing points at the undone
  release. Change "swaps" in §7.2, C-10 and §17.6 to match. (Undoing a rollback is a normal deploy of that release.)

### CD7-2 (Minor): re-deploying the release that is already `current` overwrites `previous`
- **Section:** §7.2 step 4 ("set `previous` to where `current` pointed"), step 5.
- **Evidence:**
  - Step 5 polls health for only 60 s. A data-rewriting migration that runs longer, or a short DB blip, gives
    "FAILED" on a release that may be fine. Running the same `pos-cloud-deploy cloud-<sha12> …` again is the obvious
    retry.
  - That second run sets `previous` = `current` = C. B is no longer linked (and step 6 may now delete its folder).
  - If C then needs the §7.3 restore, `--rollback --no-start` leaves `current` on C, and the restore boots C on the
    restored DB: its migration runs again — the CD6-1 hazard by another road.
- **Fix:** §7.2 step 4: "When `current` already points at `<sha12>`, leave `previous` unchanged."

### CD7-3 (Nit): only the restore's last step enables the service again
- **Section:** §7.3 restore (`disable --now` … `enable --now`), §7.2 step 4 (`systemctl restart`), §4.1, §8.4
  (setup `--rebuild`).
- **Evidence:**
  - The restore disables the unit first. If it is abandoned midway in favour of a roll-forward (§7.3 calls
    roll-forward "preferred"; switching is natural when the PITR is slow and the fix is found), the fix goes out with
    a normal deploy. Step 4 uses `systemctl restart`, which starts a disabled unit (systemctl(1): units "may be
    enabled without being started and started without being enabled") but does not enable it.
  - The cloud runs, health is OK, yet the unit stays disabled. The next 22:55 reboot or the owner's Reboot lever
    (§10.2: "The service starts by itself on boot") leaves the cloud down — the CD3-7 failure, back by another road.
    The uptime checker sees it; no data is at risk.
- **Fix:** §7.2 step 4: "`systemctl enable pos-cloud`, then `systemctl restart pos-cloud`" (`--no-start` and
  `--unpack-only` skip both). Then setup no longer needs to enable the service at all: §4.1 drops setup's
  `systemctl enable` and the "(except with `--rebuild`)" clause, §8.4 drops the `--rebuild` flag (a fresh box is
  simply not enabled until the rebuild's last `enable --now`), and RB-4 drops "`systemctl enable` of the service".
  One fewer setup mode; the first deploy still both enables and starts.

---

## YAGNI check (3-branch pilot)

- **Cut the `--rebuild` setup flag** via CD7-3's fix: enabling at deploy time makes it unnecessary.
- Everything else v0.7 adds is one symlink, two `systemctl` words and one `test -r`. Each closes a named failure. Keep.
- Nothing in §15 needs to move back in.

---

## Verified correct

- **`disable --now` / `enable --now` (§7.3, §8.4):** systemctl(1), fetched 2026-12-16: `--now` with `disable` stops
  the unit after the unit-file change, with `enable` starts it. `disable` alone would not stop it. A disabled unit is
  not started at boot, so the 22:55 reboot and the Reboot button cannot start it; `needrestart` at 22:45 does not
  start a stopped unit.
- **Restore order (§7.3):** switching `current` before the PITR is safe. Nothing between the switch and
  `restore-bump` loads the release; `restore-bump` runs no migrations and the old release's code matches the
  restored schema. While stopped, the 22:40 dump still runs against whatever `pg_service.conf` points at; that is
  a valid (if pre-restore) dump and does no harm.
- **Rebuild (§8.4):** order is checklist → `--no-start` deploy → bump → `enable --now`; with setup not enabling, a
  reboot during the rebuild starts nothing. "Same order as §7.3" holds in the bump-before-start sense.
- **`--unpack-only` (§7.2, §12):** still runs step 1's SHA-256 and `RELEASE` checks; never touches `current` or
  `previous`; a later real deploy of the same `<sha12>` unpacks over the same root-owned folder safely.
- **Rehearsal cleanup (§12):** now runs §8.3 step 6; `drill.env` and the `drill` entry are removed.
- **`pos-cloud-set-db` (§3.3):** the claims match the two checks done.
- **Section references:** every `§x.y` points at an existing section with the right content, including the new
  §4.1 ↔ §8.4 pair and §12 → §8.3 step 6. Foundation `:263-264`, `:1919`, `:1959`; README R1 `:123`, R10 `:132` —
  all still right.
- **Labels:** D-1…D-7, decisions 1–10, C-1…C-10 (C-8 struck), H-1, F-1…F-7, R-1, R-2, N-1, RB-1…RB-4, CD6-1…CD6-6
  in §17.6 — no reuse.
- **Time pairs (PKT = UTC+5):** 03:00–03:30 / 22:00–22:30, 03:40 / 22:40, 03:45 / 22:45, 03:55 / 22:55,
  04:00–04:30 / 23:00–23:30, Tue 04:30–05:00 / `Mon:23:30-Tue:00:00`; §7.2, §7.3, §10.1 and §16 match the table.
- **Code facts re-checked:** 31 migrations (`0001`–`0031`); `MigrationUnknownVersionError` when the DB is newer than
  the build (`migrate.ts:19-26`, `:55`), so an old release on a migrated DB fails to boot instead of damaging
  data; `tsx` in `devDependencies` (`package.json:31`); `c6473330` is an ancestor of the head; the 8 transaction
  sites at the cited lines.

Not checked here (left to setup, as the doc says): Lightsail window crossing midnight or touching; swap on the
Lightsail image; DB encryption on the $15 plan; snapshot billing.
