#!/usr/bin/env bash
# setup.sh — prepare a fresh Ubuntu 24.04 Lightsail box for the POS cloud (spec 09 §6.12).
# Run as root: sudo <release>/apps/cloud/deploy/setup.sh
# Idempotent: safe to re-run after a deploy that changed apps/cloud/deploy/. Re-runs never overwrite
# cloud.env, pg_service.conf, backup.pub or authorized_keys; code files (scripts, units, Caddyfile,
# drop-ins) are always reinstalled. The pos-cloud service is installed but never enabled here (§3.1).
set -euo pipefail

SRC=$(dirname "$(readlink -f "$0")")
ETC=/etc/pos-cloud
BACKUPS=/var/backups/pos-cloud
BUNDLE_URL=https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem

die() { echo "setup: $*" >&2; exit 1; }
step() { echo "== $*"; }

# ---- 1. the box -----------------------------------------------------------------------------------------
step "1. checks"
[ "$(id -u)" -eq 0 ] || die "run as root (sudo)"
# shellcheck disable=SC1091
. /etc/os-release
if [ "${ID:-}" != ubuntu ] || [ "${VERSION_ID:-}" != "24.04" ]; then die "Ubuntu 24.04 only (found ${ID:-?} ${VERSION_ID:-?})"; fi
[ "$(uname -m)" = x86_64 ] || die "x86_64 only"
tz=$(timedatectl show -p Timezone --value)
[ "$tz" = Etc/UTC ] || [ "$tz" = UTC ] || die "time zone must be Etc/UTC (found $tz); the apt timer and reboot times are box-local"

# ---- 2. packages ------------------------------------------------------------------------------------------
step "2. packages"
export DEBIAN_FRONTEND=noninteractive
install -d -m 0755 /etc/apt/keyrings
if [ ! -f /etc/apt/sources.list.d/nodesource.list ]; then
  curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key | gpg --dearmor --yes -o /etc/apt/keyrings/nodesource.gpg
  echo "deb [signed-by=/etc/apt/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main" > /etc/apt/sources.list.d/nodesource.list
fi
if [ ! -f /etc/apt/sources.list.d/caddy-stable.list ]; then
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
fi
apt-get update -q
apt-get install -y -q nodejs caddy postgresql-client-16 age jq openssl
node_version=$(node --version)
node -e '
  const [a, b, c] = process.versions.node.split(".").map(Number);
  const ok = a === 22 && (b > 22 || (b === 22 && c >= 2));
  process.exit(ok ? 0 : 1);
' || die "node must be >=22.22.2 <23 (found $node_version)"

# ---- 3. users and groups ------------------------------------------------------------------------------------
step "3. users"
id poscloud > /dev/null 2>&1 || useradd --system --no-create-home --shell /usr/sbin/nologin poscloud
id posbackup > /dev/null 2>&1 || useradd --create-home --user-group --shell /bin/sh posbackup
passwd -l posbackup > /dev/null

# ---- 4. folders -------------------------------------------------------------------------------------------------
step "4. folders"
install -d -o root -g root -m 0755 /opt/pos-cloud /opt/pos-cloud/releases
install -d -o root -g poscloud -m 0750 "$ETC"
install -d -o poscloud -g posbackup -m 2750 "$BACKUPS"

# ---- 5. settings files, each only if absent ---------------------------------------------------------------------
step "5. settings files (kept if present)"
if [ ! -f "$ETC/rds-global-bundle.pem" ]; then
  tmp=$(mktemp)
  curl -fsSL "$BUNDLE_URL" -o "$tmp"
  if [ ! -s "$tmp" ] || ! grep -q -- '-----BEGIN CERTIFICATE-----' "$tmp"; then rm -f "$tmp"; die "RDS bundle download is not a PEM file"; fi
  install -o root -g root -m 0644 "$tmp" "$ETC/rds-global-bundle.pem"
  rm -f "$tmp"
fi
if [ ! -f "$ETC/backup.pub" ]; then
  read -r -p "age recipient for the dumps (age1…, the public half of the key in the password manager): " recipient
  [[ "$recipient" =~ ^age1[0-9a-z]{58}$ ]] || die "not an age recipient"
  install -o root -g root -m 0644 /dev/null "$ETC/backup.pub"
  echo "$recipient" > "$ETC/backup.pub"
fi
posbackup_home=$(getent passwd posbackup | cut -d: -f6)
if [ ! -f "$posbackup_home/.ssh/authorized_keys" ]; then
  read -r -p "laptop public key for backup pulls (ssh-ed25519 …): " laptop_key
  [[ "$laptop_key" =~ ^ssh-ed25519\ [A-Za-z0-9+/=]+(\ .*)?$ ]] || die "not an ssh-ed25519 public key"
  install -d -o posbackup -g posbackup -m 0700 "$posbackup_home/.ssh"
  install -o posbackup -g posbackup -m 0600 /dev/null "$posbackup_home/.ssh/authorized_keys"
  echo "restrict,command=\"cat $BACKUPS/latest.age\" $laptop_key" > "$posbackup_home/.ssh/authorized_keys"
fi
if [ ! -f "$ETC/cloud.env" ]; then
  install -o root -g poscloud -m 0640 /dev/null "$ETC/cloud.env"
  JWT=$(openssl rand -base64 48) REFRESH=$(openssl rand -base64 48) awk '
    /^JWT_SECRET=/ { print "JWT_SECRET=" ENVIRON["JWT"]; next }
    /^REFRESH_TOKEN_SECRET=/ { print "REFRESH_TOKEN_SECRET=" ENVIRON["REFRESH"]; next }
    { print }' "$SRC/cloud.env.example" > "$ETC/cloud.env"
fi
if [ ! -f "$ETC/pg_service.conf" ]; then
  install -o root -g poscloud -m 0640 /dev/null "$ETC/pg_service.conf"
  printf '[pos]\ndbname=pos\nuser=dbmasteruser\nsslmode=verify-full\nsslrootcert=%s\n' "$ETC/rds-global-bundle.pem" > "$ETC/pg_service.conf"
fi

# ---- 6. code files, always reinstalled ------------------------------------------------------------------------
step "6. scripts, units, Caddyfile, drop-ins"
for f in pos-cloud-deploy pos-cloud-cli pos-cloud-psql pos-cloud-set-db pos-cloud-dump; do
  install -D -o root -g root -m 0755 "$SRC/bin/$f" "/usr/local/bin/$f"
done
for f in pos-cloud.service pos-cloud-dump.service pos-cloud-dump.timer; do
  install -D -o root -g root -m 0644 "$SRC/systemd/$f" "/etc/systemd/system/$f"
done
install -D -o root -g root -m 0644 "$SRC/Caddyfile" /etc/caddy/Caddyfile
install -D -o root -g root -m 0644 "$SRC/etc/apt-daily-upgrade.timer.d/pos.conf" /etc/systemd/system/apt-daily-upgrade.timer.d/pos.conf
install -D -o root -g root -m 0644 "$SRC/etc/52pos-reboot" /etc/apt/apt.conf.d/52pos-reboot
install -D -o root -g root -m 0644 "$SRC/etc/journald-pos.conf" /etc/systemd/journald.conf.d/pos.conf
install -D -o root -g root -m 0644 "$SRC/etc/sshd-50-pos.conf" /etc/ssh/sshd_config.d/50-pos.conf

# ---- 10. apply ----------------------------------------------------------------------------------------------------
step "10. apply"
install -d -m 0755 /run/sshd # Ubuntu 24.04 starts ssh by socket; sshd -t needs this folder
if ! sshd -t; then
  rm -f /etc/ssh/sshd_config.d/50-pos.conf
  die "sshd -t failed; the ssh drop-in was removed so browser SSH keeps working"
fi
# Reload if running; with socket activation an idle box may have no sshd, and new connections read the config.
systemctl try-reload-or-restart ssh
systemctl daemon-reload
systemctl restart apt-daily-upgrade.timer
systemctl restart systemd-journald
caddy validate --config /etc/caddy/Caddyfile
systemctl reload caddy
systemctl enable --now pos-cloud-dump.timer

# ---- 11. swap -------------------------------------------------------------------------------------------------------
step "11. swap"
if [ -z "$(swapon --show)" ]; then
  [ -f /swapfile ] || { fallocate -l 1G /swapfile; chmod 0600 /swapfile; mkswap /swapfile > /dev/null; }
  swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

# ---- 12. checks --------------------------------------------------------------------------------------------------------
step "12. checks"
timedatectl | grep 'System clock synchronized' || true
calendar=$(systemctl show -p TimersCalendar --value apt-daily-upgrade.timer)
echo "apt-daily-upgrade.timer: $calendar"
if [ "$(grep -o 'OnCalendar=' <<< "$calendar" | wc -l)" -ne 1 ] || ! grep -q '22:45' <<< "$calendar"; then
  echo "WARNING: apt-daily-upgrade.timer should have exactly one entry, 22:45"
fi
caddy validate --config /etc/caddy/Caddyfile
echo "Setup done. Next (RB-4): create the DB (dbmasteruser / pos), sudo pos-cloud-set-db <endpoint>,"
echo "TLS check (expect 302), then the first deploy. pos-cloud.service is installed, not enabled."
