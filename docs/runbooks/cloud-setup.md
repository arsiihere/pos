# RB-4 — Cloud setup (first time)

Spec: `docs/specs/09_Cloud_Deploy_Spec_v0.12.md` (§6.11, §6.12, §7.2, §10.3). Design: `docs/design/deploy/cloud-deploy-design.md` v1.7.
Do the box part in the **03:00–05:00 PKT** window. Write the date and time of each step in the table at the end.

## 1. Accounts (once)

1. AWS: the developer's own long-standing account. Check it is a paid (not free-plan) account. **Root MFA on two devices.** Create an IAM admin user with MFA for daily use.
2. Namecheap (`linecard.co` registrar): 2FA on, auto-renew on. **DNS is served by Cloudflare** (nameservers point there): Cloudflare 2FA on.
3. Password manager entries: AWS root + MFA, IAM admin, Namecheap, Cloudflare, DB master password (later), `age` private key (§3), SSH keys, the deploy note (RB-2 §0). **Not** the app secrets (spec S9).

## 2. Lightsail console (Singapore, ap-southeast-1)

1. Instance: Ubuntu 24.04 LTS, **$12** plan (2 GB / 2 vCPU / 60 GB). Name `pos-cloud`.
2. Static IP: create and attach to `pos-cloud`.
3. Networking: IPv4 firewall 22, 80, 443 from anywhere (22 is key-only); **IPv6 off**.
4. Do **not** create the database yet (§5).
5. Alarms: instance status check failed, CPU burst capacity low → the one e-mail contact (SMS is disabled by AWS).
6. AWS Budgets: monthly budget **$35**, e-mail at 80 % and 100 %.
7. Uptime checker (free tier, e.g. UptimeRobot): `https://pos.linecard.co/v1/health` every 5 min, e-mail (+ app push if offered). Turn it on after the first deploy.

Done 2026-12-17 from **CloudShell** (console → CloudShell; `aws` is already signed in). Run `export AWS_PAGER=""` first: otherwise the first command's output opens a pager that swallows the next pasted lines.
```
aws lightsail update-relational-database --relational-database-name pos-db --region ap-southeast-1 \
  --preferred-backup-window 23:00-23:30 --preferred-maintenance-window Mon:23:30-Tue:00:00 \
  --no-publicly-accessible --enable-backup-retention --apply-immediately
aws lightsail create-contact-method --protocol Email --contact-endpoint <email> --region ap-southeast-1   # then click the verify link
R="--region ap-southeast-1 --contact-protocols Email --notification-enabled"
aws lightsail put-alarm --alarm-name pos-db-storage-low --monitored-resource-name pos-db --metric-name FreeStorageSpace --comparison-operator LessThanThreshold --threshold 8589934592 --evaluation-periods 1 $R
aws lightsail put-alarm --alarm-name pos-db-cpu-high --monitored-resource-name pos-db --metric-name CPUUtilization --comparison-operator GreaterThanOrEqualToThreshold --threshold 80 --evaluation-periods 6 $R
aws lightsail put-alarm --alarm-name pos-cloud-status --monitored-resource-name pos-cloud --metric-name StatusCheckFailed --comparison-operator GreaterThanOrEqualToThreshold --threshold 1 --evaluation-periods 1 $R
aws lightsail put-alarm --alarm-name pos-cloud-burst-low --monitored-resource-name pos-cloud --metric-name BurstCapacityPercentage --comparison-operator LessThanOrEqualToThreshold --threshold 20 --evaluation-periods 1 $R
```
Lightsail picks random DB windows at creation (2026-12-16: backup 21:26-21:56, maintenance sun:20:55-21:25 UTC); always set them.

## 3. Keys on the laptop (Linux)

1. `umask 077; age-keygen -o ~/pos-age.key` → copy the whole file into the password manager, **close and reopen the item to see the `AGE-SECRET-KEY-1…` line is there**, note the `age1…` public line; only then `shred -u ~/pos-age.key`.
   - Never paste the `AGE-SECRET-KEY` line into a chat, a ticket or a terminal shared with an assistant: a leaked or lost key means a new key, a new `backup.pub` and new dumps (2026-12-16: both happened once before the first good dump).
   - Use the home folder, not `/tmp` (cleared on reboot).
2. `ssh-keygen -t ed25519 -N '' -f ~/.ssh/posbackup_ed25519` (no passphrase: this key can only read the encrypted dump).

## 4. DNS, then the box

1. Cloudflare → `linecard.co` → DNS → Records → **A record** `pos` → the static IP, **Proxy status: DNS only (grey cloud)** (an orange cloud would put Cloudflare between Caddy and the client: Let's Encrypt and the owner-login IP limiter assume a direct connection). No AAAA record for `pos`. Check there is no CAA record that leaves out `letsencrypt.org`. Wait until `dig +short pos.linecard.co` prints it. (Caddy asks Let's Encrypt as soon as setup reloads it and backs off for hours after failures.)
2. Build the first release (RB-2 §1) and keep its sha12 and hash.
3. Connect: Lightsail → instance → **Connect using SSH**, or from the laptop (no console needed):
   ```
   ssh -o ServerAliveInterval=30 -i ~/.ssh/LightsailDefaultKey-ap-southeast-1.pem ubuntu@<static IP>
   export PAGER=cat     # psql output without a pager waiting for q
   ```
   Paste one command at a time: lines pasted before the login finishes run on the laptop. Then:
   ```
   sudo timedatectl show -p Timezone --value      # must be Etc/UTC (Lightsail default)
   tmp=$(mktemp -d) && cd "$tmp"
   curl -fLO https://github.com/arsiihere/pos/releases/download/cloud-<sha12>/cloud-<sha12>.tar.gz
   echo "<hash>  cloud-<sha12>.tar.gz" | sha256sum -c
   mkdir rel && tar -xzf cloud-<sha12>.tar.gz --no-same-owner -C rel
   sudo rel/apps/cloud/deploy/setup.sh
   ```
   Prompts: the `age1…` recipient from §3.1; the laptop key `cat ~/.ssh/posbackup_ed25519.pub` from §3.2.
   Setup installs Node 22, Caddy, the PostgreSQL 16 client, `age`, `jq`; users `poscloud` and `posbackup`; `/etc/pos-cloud/` with new app secrets; the scripts in `/usr/local/bin`; the units; the Caddyfile; the apt timer (22:45 UTC), automatic reboot (22:55 UTC), journald cap (1 GB) and sshd drop-ins; swap. `pos-cloud.service` is installed, **not** enabled.
4. Read setup's last lines: clock synchronized; the apt timer shows exactly one entry, 22:45; Caddyfile valid.

## 5. The database

1. Lightsail → Databases → create: PostgreSQL **16**, **Standard $15**, Singapore, master user **`dbmasteruser`** with **your own** password (tick "Specify login credentials"; 32 letters/digits from `openssl rand -hex 16`), master database name **`pos`** (tick "Specify the master database name").
   If the database came out with another name (2026-12-16: it was `dbpos`), `pos-cloud-set-db` stops with `database "pos" does not exist`. Create it once:
   ```
   sudo -u poscloud psql "host=<endpoint> port=5432 dbname=postgres user=dbmasteruser sslmode=verify-full sslrootcert=/etc/pos-cloud/rds-global-bundle.pem" -c 'CREATE DATABASE pos'
   ```
   (`sudo -u poscloud`: only that user can read `/etc/pos-cloud/`.)
2. New-database checklist (RB-3 §1) steps 1–4 (password, public mode off, windows, alarms).
3. L2: first `sudo pos-cloud-set-db <endpoint>.rds.amazonaws.com` with a **wrong** password → exit 1, `cloud.env` and `pg_service.conf` unchanged; then with the right one → switched.
4. Checklist steps 5 and 7: `SHOW fsync / synchronous_commit / full_page_writes` → `on`; `sudo pos-cloud-psql -c 'select 1'`.
5. `sudo pos-cloud-psql -c 'select version()'` → PostgreSQL 16.
6. TLS check:
   ```
   curl -sS -o /dev/null -w '%{http_code}\n' --resolve pos.linecard.co:443:127.0.0.1 https://pos.linecard.co/
   ```
   Expect `302`. A handshake error means no certificate yet: `sudo systemctl restart caddy`, wait a minute, check again.

## 6. First deploy and the checks after it

1. `sudo pos-cloud-deploy cloud-<sha12> --sha256 <hash>` → "empty database: all N migrations are new" … `OK`. Add the printed line to the deploy note (its **first** line).
2. `curl https://pos.linecard.co/v1/health` from the laptop → the sha12. `sudo ss -ltn 'sport = :3000'` shows only `127.0.0.1:3000`.
3. Retry check: paste the same deploy command again → links unchanged. `sudo pos-cloud-deploy --rollback` → refused ("no previous release").
4. Seed the tenant (01b runbook). L5: `sudo pos-cloud-cli issue-registration-code …` prints `DB host: …` and a code; `sudo pos-cloud-cli seed-demo` → refused (exit 2).
5. L9: pair the QA-kit hub with `cloud_base_url` = `https://pos.linecard.co/v1` → config arrives within 60 s. (A URL that is not https gives one boot warning line in the hub log.)
6. **Dump:** `sudo systemctl start pos-cloud-dump.service`; `ls -l /var/backups/pos-cloud/` → `latest.age` → a file ≥ 100 KB, `-rw-r----- poscloud posbackup`.
7. **Laptop pull** (spec §6.11):
   1. Packages: `age openssh-client libnotify-bin` and PostgreSQL **16+** client and server (Ubuntu 22.04: PGDG repo `postgresql-16`). `pg_lsclusters`: a 16+ cluster online on 5432; if an older cluster holds 5432, `export PGCLUSTER=16/main` for the next line and every drill. Once: `sudo -u postgres createuser --createdb "$USER"`.
   2. `install -D -m 0755 <repo>/apps/cloud/deploy/laptop/pos-backup-pull ~/.local/bin/pos-backup-pull`; set `BOX=<static IP>` in it (the only edit).
   3. `install -D -m 0644 <repo>/apps/cloud/deploy/laptop/pos-backup-pull.{service,timer} -t ~/.config/systemd/user/`
   4. Host key: box (browser SSH) `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`; laptop `ssh-keyscan -t ed25519 <static IP> > /tmp/k && ssh-keygen -lf /tmp/k`; equal → `cat /tmp/k >> ~/.ssh/known_hosts`.
   5. `~/.local/bin/pos-backup-pull` once by hand → a `pos-<date>.age` in `~/pos-backups/`.
   6. Dump check under the laptop rule (spec §7.2): `umask 077`, key to `/tmp/pos-age.key`, `set -o pipefail; age -d -i /tmp/pos-age.key ~/pos-backups/pos-<date>.age | pg_restore -f /dev/null; echo $?` → `0`; `shred -u /tmp/pos-age.key`.
   7. Forced failure: set `BOX=` to a wrong IP, run it once → a desktop notification "POS backup pull failed …"; put the right IP back.
   8. `systemctl --user daemon-reload && systemctl --user enable --now pos-backup-pull.timer`.
8. **Reboot test (L7):** Lightsail → instance → Reboot; after 3 minutes `https://pos.linecard.co/owner/` loads (the service is enabled by the first deploy).
9. Turn on the uptime checker (§2.7).
10. Restore drill (RB-3 §6, L8) before go-live.
11. Give the owner the emergency sheet (§7) and test it with him.

## 7. Owner's emergency sheet (print it, or keep it in his password manager)

1. **First try:** sign in to AWS as root → Lightsail → Singapore → `pos-cloud` → **Reboot**. Wait 3 minutes and open `https://pos.linecard.co/owner/`.
2. **If that does not help:** `pos-cloud` → **Connect using SSH** → type `systemctl is-enabled pos-cloud`.
   - **`disabled`** → the developer is in the middle of a restore or resize: **do nothing, call him.**
   - **`enabled`** → type `sudo systemctl restart pos-cloud`.
3. Call: the developer (number in the password manager). Do not delete or stop anything.

Browser SSH needs the `ubuntu` user and `TrustedUserCAKeys` in sshd; setup's sshd drop-in only turns off passwords and root login.

## Step log (spec §10.3)

| Check | Date / time (PKT) | Notes |
|---|---|---|
| L1 setup end checks (clock, one timer entry, Caddyfile valid) | 2026-12-16 10:03 | clock synced; timer 22:45; Caddyfile valid (fmt warning only) |
| L2 set-db: wrong password refused, right one switched | 2026-12-16 20:48 | switched; first try failed with `database "pos" does not exist` (form named it `dbpos`) → `CREATE DATABASE pos`. Wrong-password check still open |
| L3 first deploy on the empty DB; health sha12; port 3000 on 127.0.0.1 only | 2026-12-16 20:53 | 31 migrations, OK, `e45f9cdf2963`, `127.0.0.1:3000` |
| L4 retry leaves links; rollback with no previous refused | 2026-12-16 20:54 | retry reused PITR 15:50Z; rollback refused |
| L4b rollback across a migration refused (first later release with a migration; not a go-live gate) | | |
| L5 `pos-cloud-cli` prints DB host; `seed-demo` refused | 2026-12-16 20:54 | `seed-demo` refused (DB-host line to be seen on first real CLI use) |
| L6 dump ≥ 100 KB `0640 poscloud:posbackup`; pull; dump check exit 0; forced failure notified | 2026-12-16 21:58–22:07 | 186573 B; pull 0; check 0; wrong IP → exit 1 + notification |
| L7 owner emergency sheet: console Reboot → health OK | 2026-12-16 22:10 | `sudo reboot` (console not loading) → `up 1 min`, health ok; console Reboot with the owner still to do |
| L8 restore drill | | |
| L9 QA-kit hub on `https://pos.linecard.co/v1`; config within 60 s | | |
