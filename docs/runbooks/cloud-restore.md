# RB-3 — Cloud restore, rebuild, drill

Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (§3.3–§3.5, §6.11, §6.12, §7.2). Design: `docs/design/deploy/cloud-deploy-design.md` v1.7 (§3.4a, §7.3, §8.3, §8.4).

**The one rule (spec §3.5).** Once `pos-cloud-set-db` has pointed production at a restored database, the way out is always: switch with `--no-start` when R is not `current` → `restore-bump` for **every** tenant → `systemctl enable --now pos-cloud` → health. Never a plain deploy. Without the bump, hubs silently ignore the restored config.

## 1. New-database checklist (every new DB: restore, resize, rebuild, drill)

Lightsail creates new databases without our settings.

1. Set a new 32-character master password (letters and digits only): DB → Manage → change password. Store it in the password manager.
2. Public mode **off** (DB → Networking).
3. Backup window 23:00–23:30 UTC; maintenance window Mon 23:30 – Tue 00:00 UTC.
4. Alarms on this DB: free storage < 20 %, CPU high 30 min (e-mail contact already set).
5. On the box, once the `[pos]` (or `[drill]`) entry points at it: `sudo pos-cloud-psql -c 'SHOW fsync' -c 'SHOW synchronous_commit' -c 'SHOW full_page_writes'` → all `on`.
6. Production DB only: `sudo pos-cloud-set-db <endpoint>` (password at the prompt twice; it tests the connection with `verify-full` before switching).
7. Production DB only: `sudo pos-cloud-psql -c 'select 1'`.

(The drill runs 1–5 with its own `[drill]` entry instead of 6–7.)

## 2. Choosing R, the release to run on a restored database (spec §3.4)

1. If the restore is needed because `current`'s own code damaged the data: mark `current`'s newest note line ` rolled back` **first**.
2. `sudo pos-cloud-psql -tAc 'select name from schema_migrations order by version desc limit 1'`.
3. R = the release on the **newest unmarked** deploy-note line whose last migration equals that name.
4. No such line → start nothing. Either restore again to the failed deploy's printed PITR time, or roll forward with a fixed release D through the same exit (§3 step 5 with D).

## 3. Restore the production database (PITR or snapshot)

1. `sudo systemctl disable --now pos-cloud`
2. Lightsail → DB → restore to a point in time (the deploy's printed PITR time, or the time before the damage, rounded down to 5 min) **or** create from a snapshot → a **new** database.
3. New-database checklist (§1), including `pos-cloud-set-db <new endpoint>`.
4. Choose R (§2).
5. Exit, in this order:
   1. R is not `current`: `sudo pos-cloud-deploy cloud-<R> --sha256 <hash from the note> --no-start` → add the printed deploy-note line to the note.
   2. For every tenant:
      ```
      for t in $(sudo pos-cloud-psql -tAc 'select tenant_id from tenants'); do sudo pos-cloud-cli restore-bump --tenant "$t"; done
      ```
   3. `sudo systemctl enable --now pos-cloud`
   4. `curl -s --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/v1/health` → R's sha12; check one hub picks up config.
6. Writes after the restore point are lost. Config edits made then are redone by hand; owner-day docs come back as hubs push.
7. **The old production DB:** keep it 7 days. To read the lost config edits, add a temporary `[old]` entry to `pg_service.conf` by hand and run `sudo pos-cloud-psql --service old -c "select * from config_audit where at > <restore point ms> order by at"`. Remove `[old]` afterwards. After 7 days delete the old DB with a final snapshot.

## 4. Rebuild the box (the instance is lost; spec §6.12, S8)

**Shared start**
1. Create a new Ubuntu 24.04 instance ($12 plan, Singapore), same firewall as RB-4 §2 (80, 443, 22; IPv6 off).
2. Move the static IP from the old instance to the new one (Networking → static IP → detach / attach). The A record and the laptop's `BOX=` stay valid. (If the static IP itself is lost: new static IP, Cloudflare A record (DNS only) first, wait for `dig +short pos.linecard.co`, and edit `BOX=` on the laptop.)
3. Bootstrap `setup.sh` from the release on the note's **newest unmarked line** (RB-4 §4, steps 1–3). Setup makes **new** app secrets; keep them (spec S9: owners refresh once, nothing else uses them).
4. Then one branch:

**A. The old database still answers** (only the box died)
1. `sudo pos-cloud-set-db <live endpoint>`
2. R by §2 steps 2–3 (no such line → §2 step 4).
3. TLS check (RB-4 §5 step 3) → `302`.
4. `sudo pos-cloud-deploy cloud-<R> --sha256 <R hash> --no-start` → add the printed line to the note.
5. `sudo systemctl enable --now pos-cloud` → health shows R. **No** `restore-bump` (same DB).

**B. The database is gone or damaged**
1. A new DB (`dbmasteruser` / `pos`) from PITR, a manual snapshot, or — after losing the AWS account — an empty one, filled from the laptop dump (below).
2. New-database checklist (§1; its step 6 is `pos-cloud-set-db <new endpoint>`).
3. R by §2 → TLS check → `--no-start` switch → note line → `restore-bump` for every tenant → `enable --now` → health (as §3 step 5).
4. A hub paired after the dump's date is paired again.

**Filling a new DB from the laptop dump** (only source after losing the AWS account), under the laptop decryption rule (spec §7.2):
1. Check the new box's host key first (§5 step 1): the plaintext dump goes over this connection.
2. On the laptop:
   ```
   umask 077
   # age key from the password manager → /tmp/pos-age.key
   age -d -i /tmp/pos-age.key ~/pos-backups/pos-<newest>.age > /tmp/pos.dump
   shred -u /tmp/pos-age.key
   scp -i <instance SSH key> /tmp/pos.dump ubuntu@<static IP>:
   shred -u /tmp/pos.dump
   ```
3. On the box (after `pos-cloud-set-db` pointed `[pos]` at the new, empty DB):
   ```
   sudo install -m 0600 -o poscloud ~/pos.dump /var/tmp/pos.dump && shred -u ~/pos.dump
   sudo -u poscloud env PGSERVICEFILE=/etc/pos-cloud/pg_service.conf pg_restore --no-owner --no-privileges --exit-on-error --single-transaction -d 'service=pos' /var/tmp/pos.dump
   sudo shred -u /var/tmp/pos.dump
   ```
   All or nothing: a failed run can simply be repeated.

## 5. Laptop pull after a rebuild

The new box has a new host key, so the timer's pulls fail until the laptop trusts it.
1. `ssh-keygen -R <old IP>` **first** (it removes every line for that host).
2. Update `BOX=` in `~/.local/bin/pos-backup-pull` if the IP changed.
3. Box (browser SSH): `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`. Laptop: `ssh-keyscan -t ed25519 <IP> > /tmp/k && ssh-keygen -lf /tmp/k`. Fingerprints equal → `cat /tmp/k >> ~/.ssh/known_hosts`.
4. The `posbackup` key on the box was re-entered at setup's prompt (paste `~/.ssh/posbackup_ed25519.pub`).
5. Run one pull by hand: `~/.local/bin/pos-backup-pull` (it runs after the next nightly dump; before the first dump on a rebuilt box it fails "cannot reach").

## 6. Restore drill (before go-live, then every 6 months; spec §7.2, design §8.3)

1. Lightsail → DB → restore to "10 minutes ago" (rounded down to 5 min) as a new DB `pos-drill`; checklist §1 steps 1–5.
2. Add a `[drill]` entry to `pg_service.conf` by hand; `sudo install -m 0640 -o root -g poscloud /etc/pos-cloud/cloud.env /etc/pos-cloud/drill.env` and set its `DATABASE_URL` to the copy, `PORT=3001`. `sudo pos-cloud-psql --service drill -c 'select 1'`; the counts of branches, menu items and staff match the live DB.
3. `cd /opt/pos-cloud/current/apps/cloud && sudo -u poscloud node --env-file=/etc/pos-cloud/drill.env --import tsx src/main.ts`; second session: `curl 127.0.0.1:3001/v1/health` → `ok`; Ctrl-C. `sudo pos-cloud-cli --env-file /etc/pos-cloud/drill.env restore-bump --tenant <id>` (it prints the drill host) and check `config_version` rose **on the copy**.
4. **Laptop restore**, one window so the numbers match:
   1. Box: `sudo systemctl start pos-cloud-dump.service`, then the three counts:
      ```
      sudo pos-cloud-psql -tAc 'select (select count(*) from branches), (select count(*) from menu_items), (select count(*) from staff)'
      ```
      No config edits until the drill ends.
   2. Laptop: `~/.local/bin/pos-backup-pull`; then, under the laptop rule (key in a `umask 077` temp file, `shred -u` right after; with `PGCLUSTER=16/main` if an older cluster holds 5432):
      ```
      createdb posdrill
      set -o pipefail; age -d -i /tmp/pos-age.key ~/pos-backups/pos-<today>.age | pg_restore --no-owner --no-privileges --exit-on-error -d posdrill; echo $?
      shred -u /tmp/pos-age.key
      psql -d posdrill -tAc 'select (select count(*) from branches), (select count(*) from menu_items), (select count(*) from staff)'
      dropdb posdrill
      ```
      Exit `0` and the same three numbers.
5. Test the owner's emergency sheet (RB-4 §7) end to end.
6. Delete `pos-drill`, `sudo rm /etc/pos-cloud/drill.env`, remove `[drill]`. Write each step's time here:

| Date | Step times | By |
|---|---|---|
| | | |
