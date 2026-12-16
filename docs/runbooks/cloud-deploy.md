# RB-2 — Cloud deploy, rollback, rehearsal, resize, monthly routine

Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (§3, §6.8, §6.9, §7.2). Design: `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.6, §7, §12).
Box: Lightsail Singapore, `pos.linecard.co`. Window: **03:00–05:00 PKT (22:00–00:00 UTC)**; deploys in 03:00–03:30 PKT.

## 0. The deploy note (password manager)

One note, one line per deploy, newest at the bottom:

```
<sha12> <sha256> <last migration name> <UTC date>[ rolled back]
```

- **Every** deploy-note line that `pos-cloud-deploy` prints goes into the note, the same day — normal deploys, `--no-start` switches during a restore or rebuild, and a re-deploy of an older release (a new line each time).
- After every `--rollback`, and before a restore caused by `current`'s own code, add ` rolled back` to **that release's newest line** only.
- Why: GitHub deletes run summaries after 90 days; the restore and the rebuild pick the release from this note (spec §3.3–§3.4).

## 1. Build a release (GitHub)

1. Merge to `main` with the `gate` green.
2. Make sure no lane pre-push is running (CLAUDE.md: ≤ 18 jobs at once).
3. GitHub → Actions → **cloud-release** → Run workflow → `ref` = `main` (or a `main` commit).
4. When it is green, open the run summary. Copy the deploy command:
   ```
   sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash>
   ```
   If the summary says **DATA MIGRATION**, follow §3 before deploying.

The workflow refuses: a commit not on `main`, a commit whose `gate` is not green, a release that already exists. It boots the tarball once (health shows the sha12, `/owner/` answers 200) before publishing.

## 2. Deploy (box)

1. Lightsail → instance → **Connect using SSH**, or `ssh -o ServerAliveInterval=30 -i ~/.ssh/LightsailDefaultKey-ap-southeast-1.pem ubuntu@<static IP>` from the laptop.
2. Paste the deploy command from §1.
3. Read the output:
   - `PITR time for this deploy: …` — note it; it is the point to go back to if this deploy goes wrong.
   - `Deploy-note line …` — **add it to the note now** (§0), even if the next line says FAILED.
   - `OK` — done. Open `https://pos.linecard.co/owner/` once.
   - `box scripts changed: run sudo /opt/pos-cloud/current/apps/cloud/deploy/setup.sh` — run it (it is safe to re-run; it never overwrites settings).
4. **FAILED** (health did not show the new sha12 in 60 s): the script printed the last 30 log lines. Decide:
   - a slow migration → wait a minute, then **retry** (paste the same command; it keeps the first run's PITR time);
   - no new migrations → **rollback** (§4);
   - new migrations and the app cannot start → **roll forward** with a fix (preferred) or **restore** (RB-3).

What the script refuses (exit 1, nothing changed): wrong hash; `RELEASE` of another commit; database unreachable; a database newer than the release ("deploy a newer release"); a data-rewriting migration without the flags (§3); another deploy running. Exit 2 = usage error.

## 3. A release that rewrites or deletes rows

A migration whose first line is exactly `-- data-migration` (spec §1.5 S6). The run summary says **DATA MIGRATION**.

1. **Rehearse on a copy first** (design §12):
   1. Lightsail → DB → restore to a point in time "now" (rounded down to 5 min) as a new database `pos-rehearsal`; run new-database checklist steps 1–5 (RB-3 §1).
   2. Add a `[drill]` entry to `/etc/pos-cloud/pg_service.conf` by hand (host, port 5432, `dbname=pos`, `user=dbmasteruser`, password, `sslmode=verify-full`, `sslrootcert=/etc/pos-cloud/rds-global-bundle.pem`), and create the env file:
      ```
      sudo install -m 0640 -o root -g poscloud /etc/pos-cloud/cloud.env /etc/pos-cloud/drill.env
      sudo -e /etc/pos-cloud/drill.env   # DATABASE_URL → the copy's endpoint; PORT=3001
      ```
   3. `sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash> --unpack-only` (links unchanged).
   4. Run the new release on the copy, in the foreground:
      ```
      cd /opt/pos-cloud/releases/<sha12>/apps/cloud && sudo -u poscloud node --env-file=/etc/pos-cloud/drill.env --import tsx src/main.ts
      ```
      From a second session: `curl 127.0.0.1:3001/v1/health` → `ok`, version `<sha12>`; a few reads. Ctrl-C.
   5. Clean up: delete the `pos-rehearsal` database, `sudo rm /etc/pos-cloud/drill.env`, remove the `[drill]` entry.
2. **The real deploy:** Lightsail → DB → Snapshots → create a manual snapshot named `pre-<sha12>`. Then:
   ```
   sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash> --data-migration --snapshot-taken
   ```

## 4. Rollback (no new migrations only)

```
sudo pos-cloud-deploy --rollback
```

- Goes back to the `previous` link (the last release that actually ran) and removes it; a second rollback is refused.
- Refused when the database has a migration newer than `previous` ("use RB-3 (restore) or roll forward").
- Then mark the rolled-back release's newest note line ` rolled back`.

## 5. Moving the database to a bigger plan (design §3.6)

1. `sudo systemctl disable --now pos-cloud` (so neither the 22:55 reboot nor the owner's Reboot button starts the app on the old DB).
2. Lightsail → DB → manual snapshot → create the new plan from it.
3. New-database checklist on the new DB (RB-3 §1), which ends with `sudo pos-cloud-set-db <new endpoint>`.
4. `sudo systemctl enable --now pos-cloud` → health check. **No** `restore-bump` (same data).
5. After 7 days: delete the old DB with a final snapshot.
Time it once on a throw-away DB before promising a downtime number.

## 6. Monthly routine (1st of the month)

1. **Patching:** Node and Caddy come from their apt repos and update with the nightly unattended upgrades; check `node --version` (must stay `22.x`, ≥ 22.22.2) and `caddy version`.
2. **DB snapshot:** Lightsail → DB → manual snapshot `monthly-<YYYY-MM>`; keep 3 (delete the oldest). Read the bill once after the first one (design §8.2: raise to 12 if it costs cents).
3. **Dump content check on the laptop**, under the laptop decryption rule (spec §7.2):
   ```
   umask 077
   # put the age key from the password manager into /tmp/pos-age.key
   set -o pipefail; age -d -i /tmp/pos-age.key ~/pos-backups/pos-<newest date>.age | pg_restore -f /dev/null; echo $?
   shred -u /tmp/pos-age.key
   ```
   Expect `0`. Anything else: the dump is broken — tell the developer the same day.
4. **AWS bill:** AWS Budgets e-mail or Billing page; expect about $27–33.
5. `systemctl is-enabled pos-cloud` → `enabled`; `systemctl list-timers pos-cloud-dump.timer` shows tonight's run.
