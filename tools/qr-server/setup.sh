#!/usr/bin/env bash
# The server of 02q (table QR ordering), made from tools/qa-server/setup.sh (08e): kit, fixer, Chrome QA and Chrome on one Ubuntu 24.04 machine (Azure or Contabo).
# How to use it, step by step: docs/runbooks/qr-server.md. Demo data only. This file is public: no address, key or
# password in it. Installed on the server as `pos-qa`.
#
# On the server, once:   sudo bash setup.sh install        (safe to run again)
# On the laptop:         bash setup.sh laptop <server IP>  (makes the SSH key and the two SSH names)
#
# Line B (owner, 30 December 2026): a second fixer and a second QA on the same server, as a user of their own. This same
# file under the name `pos-qb` works for line B:   sudo env POS_QA_LINE=b bash setup.sh install,   laptop: setup.sh laptop-b
set -euo pipefail

case "$(basename "$0")" in pos-qb) LINE=b ;; pos-qa) LINE=a ;; *) LINE=${POS_QA_LINE:-a} ;; esac
REPO=https://github.com/arsiihere/pos.git
if [ "$LINE" = b ]; then
  ME=pos-qb QA_USER=qb SHIFT=10000 SCREEN=2 TITLE="02q B" TEST_DB=pos_test_b PROMPT=docs/plans/02q-b-prompt BACKUP_REPO_NAME=pos-qr-backup-b
  LANE=${POS_QA_LANE:-qr/02q-line-b}
else
  ME=pos-qa QA_USER=qa SHIFT=0 SCREEN=1 TITLE="02q" TEST_DB=pos_test PROMPT=docs/plans/02q-prompt BACKUP_REPO_NAME=pos-qr-backup
  LANE=${POS_QA_LANE:-qr/02q-table-ordering}
fi
MOVED=(pos-qa-kit-02q qa-02q)                    # what is backed up
PG=pos-pg-test
LIB=/usr/local/lib/$ME
LOG=/var/log/$ME-setup.log                       # the backup repo above is PRIVATE, in the owner's own GitHub account
KEEP_BACKUPS=14
A_PORTS=(7777 3001 3002 3003 3004 3005 3011 3012 3013 3014 3015 3016 3099 4000 6080)
PORTS=(); for p in "${A_PORTS[@]}"; do PORTS+=($((p + SHIFT))); done     # line B: every port + 10000

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok() { printf '  ok    %s\n' "$*"; }
bad() { printf '  \033[1;31mFIX\033[0m   %s\n' "$*"; BAD=1; }
die() { printf '\033[1;31mSTOP: %s\033[0m\n' "$*" >&2; exit 1; }

# ------------------------------------------------------------------------------------------------ install (root)
cmd_install() {
  [ "$(id -u)" = 0 ] || die "run it with sudo: sudo bash setup.sh install"
  # shellcheck disable=SC1091
  . /etc/os-release; [ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] || die "this needs Ubuntu 24.04 (here: ${PRETTY_NAME:-unknown})"
  [ "$(uname -m)" = x86_64 ] || die "this needs an x86 machine; Google Chrome has no Linux ARM build here"
  [ "$LINE" = a ] || room_for_b
  install -m 755 "$0" /usr/local/bin/$ME
  # It runs as a service of its own: a phone that loses its connection does not stop it.
  if ! systemctl is-active -q $ME-setup; then
    systemctl reset-failed $ME-setup 2>/dev/null || true
    : >"$LOG"
    systemd-run -q --unit=$ME-setup --collect -p "StandardOutput=append:$LOG" -p "StandardError=append:$LOG" \
      --setenv=HOME=/root --setenv="POS_QA_LANE=$LANE" --setenv="POS_QA_LINE=$LINE" /usr/local/bin/$ME install-now
  fi
  if [ "${1:-}" = --no-wait ]; then return; fi      # started by the machine itself at its first boot
  echo "Setup runs on its own now (10 to 15 minutes). If the connection drops, run the same command again to see it."
  local t; tail -n +1 -F "$LOG" 2>/dev/null & t=$!
  until grep -qE '^SETUP (DONE|FAILED)' "$LOG"; do sleep 2; done
  sleep 1; kill $t 2>/dev/null || true
  grep -q '^SETUP DONE' "$LOG"
}

cmd_install_now() {
  [ "$(id -u)" = 0 ] || die "root only"
  trap 'c=$?; [ $c = 0 ] && echo "SETUP DONE" || echo "SETUP FAILED (line $LINENO). Run the same command again; if it fails again, send this screen to the lead."' EXIT
  export DEBIAN_FRONTEND=noninteractive
  if [ "$LINE" = b ]; then install_b; return; fi
  say "1/8 packages"
  timedatectl set-timezone Asia/Karachi
  # a new machine updates itself in its first minutes: wait for it instead of failing
  echo 'DPkg::Lock::Timeout "900";' >/etc/apt/apt.conf.d/90-pos-qa
  for _ in $(seq 30); do apt-get update -q && break; sleep 10; done
  apt-get install -yq --no-install-recommends ca-certificates curl gnupg git gh tmux jq rsync sqlite3 ufw unattended-upgrades \
    build-essential python3 xz-utils docker.io dbus-user-session dbus-x11 \
    tigervnc-standalone-server tigervnc-tools novnc websockify \
    xfce4-session xfwm4 xfdesktop4 xfce4-panel xfce4-settings xfce4-terminal thunar \
    fonts-noto-core fonts-noto-color-emoji fonts-liberation

  say "2/8 swap, user"
  if ! swapon --show=NAME --noheadings | grep -q .; then
    fallocate -l 6G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
  echo 'vm.swappiness=10' >/etc/sysctl.d/60-pos-qa.conf; sysctl -q -p /etc/sysctl.d/60-pos-qa.conf
  id "$QA_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos '' "$QA_USER"
  usermod -aG docker "$QA_USER"        # the kit talks to its Postgres container; the user has no sudo
  loginctl enable-linger "$QA_USER"    # its services start with the machine, with nobody signed in

  say "3/8 firewall: only SSH, only with a key"
  ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null; ufw allow 22/tcp >/dev/null; ufw --force enable
  lock_ssh

  say "4/8 Node 22 and pnpm"
  install_node
  say "5/8 Google Chrome"
  if ! command -v google-chrome-stable >/dev/null; then
    curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
    apt-get install -yq /tmp/chrome.deb; rm -f /tmp/chrome.deb       # it adds its own update source
  fi
  say "6/8 Claude Code"
  as_qa 'command -v claude >/dev/null || [ -x ~/.local/bin/claude ] || curl -fsSL https://claude.ai/install.sh | bash'

  say "7/8 the repo, the build tools, the test Postgres"
  as_qa "[ -d ~/pos/.git ] || git clone -q $REPO ~/pos; cd ~/pos && git fetch -q origin
    git show-ref -q --verify refs/heads/$LANE || git checkout -q -b $LANE origin/$LANE
    [ -d ~/pos-02q-qa ] || git worktree add -q --detach ~/pos-02q-qa origin/$LANE"
  npm install -g --silent "pnpm@$(as_qa "jq -r '.packageManager|ltrimstr(\"pnpm@\")' ~/pos/package.json")"
  as_qa 'for d in ~/pos ~/pos-02q-qa; do (cd $d && pnpm install --frozen-lockfile --reporter=append-only | tail -1); done'
  (cd "/home/$QA_USER/pos/apps/client" && npx --no-install playwright install-deps chromium >/dev/null)
  as_qa 'cd ~/pos/apps/client && npx --no-install playwright install chromium >/dev/null'
  systemctl enable -q --now docker
  if ! docker inspect $PG >/dev/null 2>&1; then
    docker run -d --name $PG --restart unless-stopped -p 127.0.0.1:5433:5432 -v pos-pg-test-data:/var/lib/postgresql/data \
      -e POSTGRES_USER=pos -e POSTGRES_PASSWORD=pos -e POSTGRES_DB=pos_test postgres:16 >/dev/null
  fi
  for _ in $(seq 60); do pg -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done
  sleep 3; pg -c 'ALTER SYSTEM SET fsync=off' -c 'ALTER SYSTEM SET synchronous_commit=off' -c 'ALTER SYSTEM SET full_page_writes=off' -c 'SELECT pg_reload_conf()' >/dev/null

  say "8/8 the desktop, the two sessions, the daily backup"
  write_lib
  as_qa "$ME user-setup"
  cmd_check || true
}

# ------------------------------------------------------------------------------------------------ line B (root)
# Nothing of line A is changed, stopped or upgraded here: no apt, no Docker restart, no firewall change, no new Chrome.
room_for_b() {
  local all free=0 disk now
  [ -x /home/qa/pos-qa-kit-02q/kit.sh ] || die "line A's kit is not on this server"
  id "$QA_USER" >/dev/null 2>&1 && return 0          # line B is here already: this is a repair
  all=$(awk '/^MemTotal/{print int($2/1024)}' /proc/meminfo)
  # line B at rest takes about 4 GB, one heavy job 2 to 3, and 3 must stay free. Line A may be in a heavy test: the best of 7 minutes counts
  for _ in $(seq 20); do
    now=$(awk '/^MemAvailable/{print int($2/1024)}' /proc/meminfo); [ "$now" -le "$free" ] || free=$now
    [ "$free" -lt 9000 ] || break; sleep 20
  done
  disk=$(free_disk)
  echo "memory: $free MB free of $all MB; disk: $disk MB free; processors: $(nproc)"
  [ "$all" -ge 14000 ] && [ "$free" -ge 9000 ] && [ "$disk" -ge 14000 ] || die "NO ROOM for line B on this server. Nothing was changed. Send this screen to the lead."
}

free_disk() { df -Pm / | awk 'NR==2{print $4}'; }

install_b() {
  [ "$(free_disk)" -ge 10000 ] || die "NO ROOM: only $(free_disk) MB of disk are free. Nothing more was copied. Send this screen to the lead."
  say "1/5 the user of line B"
  id $QA_USER >/dev/null 2>&1 || adduser --disabled-password --gecos '' $QA_USER
  usermod -aG docker $QA_USER; loginctl enable-linger $QA_USER
  # the laptop that may reach line A may reach line B
  if [ -s /home/qa/.ssh/authorized_keys ]; then
    install -d -m 700 -o $QA_USER -g $QA_USER /home/$QA_USER/.ssh
    install -m 600 -o $QA_USER -g $QA_USER /home/qa/.ssh/authorized_keys /home/$QA_USER/.ssh/authorized_keys
  fi
  guard_b
  say "2/5 one heavy job at a time, for both lines: pos-heavy"
  install -d -m 755 /srv/pos-heavy; touch /srv/pos-heavy/gate; chmod 644 /srv/pos-heavy/gate   # a read lock on the file's name is enough for flock
  printf '#!/bin/sh\n# typecheck, tests, build, e2e: they wait here for each other, or the memory runs out; never more than 2 workers\n# (the variable VITEST_MAX_WORKERS would break the one-file-at-a-time of the cloud tests: the option does not)\nexport TURBO_CONCURRENCY=2\ncase " $* " in *" --maxWorkers"*) ;; *" vitest "*) set -- "$@" --maxWorkers=2 ;; esac\nexec flock /srv/pos-heavy/gate "$@"\n' >/usr/local/bin/pos-heavy
  chmod 755 /usr/local/bin/pos-heavy
  watch_b
  say "3/5 Claude Code, the repo, the browser of the tests"
  as_qa 'command -v claude >/dev/null || [ -x ~/.local/bin/claude ] || curl -fsSL https://claude.ai/install.sh | bash'
  as_qa "[ -d ~/pos/.git ] || git clone -q $REPO ~/pos; cd ~/pos && git fetch -q origin
    git show-ref -q --verify refs/heads/$LANE || git checkout -q -b $LANE origin/$LANE
    [ -d ~/pos-02q-qa ] || git worktree add -q --detach ~/pos-02q-qa origin/$LANE"
  as_qa 'for d in ~/pos ~/pos-02q-qa; do (cd $d && /usr/local/bin/pos-heavy pnpm install --frozen-lockfile --reporter=append-only | tail -1); done'
  as_qa 'cd ~/pos/apps/client && npx --no-install playwright install chromium >/dev/null'
  pg -c "select 1 from pg_database where datname='$TEST_DB'" | grep -q 1 || pg -c "CREATE DATABASE $TEST_DB"
  say "4/5 a copy of line A's kit; its fixer gives it line B's ports, folders and databases before the first start"
  # Without its builds (app/<commit>) and node_modules: copied, the shared files of pnpm become full ones and fill the disk
  # (30 December 2026). Line B builds its own.
  if [ ! -e /home/$QA_USER/pos-qa-kit-02q ]; then
    local size; size=$(du -sm --exclude=node_modules --exclude=/home/qa/pos-qa-kit-02q/app /home/qa/pos-qa-kit-02q | cut -f1)
    echo "the kit without its builds: $size MB; free: $(free_disk) MB"
    [ $((size + 10000)) -lt "$(free_disk)" ] || die "NO ROOM: 10 GB must stay free after the copy. Send this screen to the lead."
    rsync -a --delete --delete-excluded --exclude '/app/' --exclude node_modules --exclude '*-wal' --exclude '*-shm' --exclude '*.db' --exclude '*.sqlite' --exclude '*.log' --exclude '.git' /home/qa/pos-qa-kit-02q/ /home/$QA_USER/pos-qa-kit-02q.from-a/ || [ $? = 24 ]
    chown -R $QA_USER:$QA_USER /home/$QA_USER/pos-qa-kit-02q.from-a
  fi
  say "5/5 the desktop, the two sessions, the daily backup"
  write_lib
  as_qa "$ME user-setup"
  cmd_check || true
}

# Every 20 seconds: the least free memory since the start goes into /srv/pos-heavy/lowest. Under 3 GB for a minute: the whole
# of line B is stopped (sessions, Chrome, kit), line A goes on, and the same under 3 GB of free disk; /srv/pos-heavy/line-b-stopped says when and why.
watch_b() {
  cat >/usr/local/sbin/pos-qb-watch <<'EOF'
#!/bin/bash
d=/srv/pos-heavy; bad=0
while :; do
  now=$(awk '/^MemAvailable/{print int($2/1024)}' /proc/meminfo)
  if [ ! -s $d/lowest ] || [ "$now" -lt "$(cut -d' ' -f1 $d/lowest)" ]; then echo "$now MB free, $(date '+%F %T')" >$d/lowest; fi
  disk=$(df -Pm / | awk 'NR==2{print $4}')
  if [ "$now" -lt 3000 ] || [ "$disk" -lt 3000 ]; then bad=$((bad + 1)); else bad=0; fi
  if [ $bad -ge 3 ] && systemctl is-active -q "user@$(id -u qb).service"; then
    { echo "line B was stopped $(date '+%F %T'): $now MB of memory and $disk MB of disk free, the limit is 3000 for each"; ps -eo user:8,rss,comm --sort=-rss | head -12; } >$d/line-b-stopped
    systemctl stop "user@$(id -u qb).service"; bad=0
  fi
  sleep 20
done
EOF
  chmod 755 /usr/local/sbin/pos-qb-watch
  printf '[Unit]\nDescription=Stops line B when less than 3 GB of memory is free\n[Service]\nExecStart=/usr/local/sbin/pos-qb-watch\nRestart=always\n[Install]\nWantedBy=multi-user.target\n' >/etc/systemd/system/pos-qb-watch.service
  systemctl daemon-reload; systemctl enable -q pos-qb-watch; systemctl restart pos-qb-watch
}

# Line B cannot reach a port of line A, whatever its copy of the kit still says: a wrong port fails at once, and does not
# write into the other line's restaurant.
guard_b() {
  local list; list=$(IFS=,; echo "${A_PORTS[*]}")
  cat >/usr/local/sbin/pos-qb-guard <<EOF
#!/bin/sh
for t in iptables ip6tables; do
  \$t -C OUTPUT -o lo -p tcp -m owner --uid-owner $QA_USER -m multiport --dports $list -j REJECT --reject-with tcp-reset 2>/dev/null ||
    \$t -I OUTPUT 1 -o lo -p tcp -m owner --uid-owner $QA_USER -m multiport --dports $list -j REJECT --reject-with tcp-reset
done
EOF
  chmod 755 /usr/local/sbin/pos-qb-guard
  printf '[Unit]\nDescription=Line B cannot reach the ports of line A\nAfter=ufw.service network.target\n[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=/usr/local/sbin/pos-qb-guard\n[Install]\nWantedBy=multi-user.target\n' >/etc/systemd/system/pos-qb-guard.service
  systemctl daemon-reload; systemctl enable -q pos-qb-guard; systemctl restart pos-qb-guard
}

install_node() {
  local want=22.22.2 f
  if command -v node >/dev/null && [ "$(printf '%s\n' $want "$(node -p process.versions.node)" | sort -V | head -1)" = $want ] && [ "$(node -p 'process.versions.node.split(".")[0]')" = 22 ]; then return; fi
  cd /tmp; curl -fsSLO https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt
  f=$(awk '/linux-x64.tar.xz$/{print $2}' SHASUMS256.txt)
  curl -fsSLO "https://nodejs.org/dist/latest-v22.x/$f"
  grep " $f\$" SHASUMS256.txt | sha256sum -c - || die "the Node download is damaged"
  tar -xJf "$f" -C /usr/local --strip-components=1 --exclude='*.md' --exclude=LICENSE; rm -f "$f" SHASUMS256.txt; cd - >/dev/null
}

# Password sign-in goes off only when some user already has a key, so a new Contabo server never locks its owner out.
lock_ssh() {
  local f have=0
  for f in /root/.ssh/authorized_keys /home/*/.ssh/authorized_keys; do if [ -s "$f" ]; then have=1; fi; done
  if [ $have = 0 ]; then echo "NOTE: no SSH key on this server yet, so password sign-in stays ON until 'pos-qa add-laptop'."; return; fi
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nX11Forwarding no\n' >/etc/ssh/sshd_config.d/00-pos-qa.conf
  mkdir -p /run/sshd; sshd -t || die "the SSH settings are wrong; nothing was changed for the running SSH"
  systemctl try-reload-or-restart ssh    # Ubuntu 24.04 starts SSH only when somebody connects
}

# root: pos-qa add-laptop '<public key>' '<home folder on the laptop>'   (the laptop command prints this line)
cmd_add_laptop() {
  [ "$(id -u)" = 0 ] || die "run it with sudo"
  local key=${1:?the public key} home=${2:-} h=/home/$QA_USER
  case "$key" in ssh-ed25519\ *|ssh-rsa\ *|ecdsa-*) ;; *) die "that is not a PUBLIC key" ;; esac
  install -d -m 700 -o $QA_USER -g $QA_USER $h/.ssh; touch $h/.ssh/authorized_keys
  grep -qxF "$key" $h/.ssh/authorized_keys || echo "$key" >>$h/.ssh/authorized_keys
  chown $QA_USER:$QA_USER $h/.ssh/authorized_keys; chmod 600 $h/.ssh/authorized_keys
  # Azure keeps its own way in (Cloud Shell). Elsewhere root needs this key, or nobody can manage the server any more.
  if [ ! -d /home/azureuser ]; then
    mkdir -p -m 700 /root/.ssh; touch /root/.ssh/authorized_keys; chmod 600 /root/.ssh/authorized_keys
    grep -qxF "$key" /root/.ssh/authorized_keys || echo "$key" >>/root/.ssh/authorized_keys
  fi
  # The kit may hold full paths of the laptop: the same path leads to the same files here.
  if [[ "$home" =~ ^/home/[A-Za-z0-9._-]+$ ]] && [ ! -e "$home" ]; then ln -s $h "$home"; fi
  lock_ssh; echo "Done. Now on the laptop: ssh qr-server"
}

# ------------------------------------------------------------------------------------------------ files on the server
write_lib() {
  mkdir -p $LIB
  # The product listens on every address, as a restaurant's hub must. Here it must not: every node process of the kit
  # loads this file, and "every address" becomes 127.0.0.1. No product code changes.
  cat >$LIB/loopback.cjs <<'EOF'
const net = require('node:net');
const real = net.Server.prototype.listen;
const every = (h) => h === undefined || h === null || h === '' || h === '0.0.0.0' || h === '::';
net.Server.prototype.listen = function listen(...a) {
  const o = a[0];
  if (o !== null && typeof o === 'object' && !Array.isArray(o)) {
    if (o.port !== undefined && o.path === undefined && every(o.host)) a[0] = { ...o, host: '127.0.0.1' };
  } else if (typeof o === 'number' || (typeof o === 'string' && /^\d+$/.test(o))) {
    if (typeof a[1] === 'string') { if (every(a[1])) a[1] = '127.0.0.1'; }
    else if (a[1] === undefined || a[1] === null) a.splice(1, 1, '127.0.0.1');
    else a.splice(1, 0, '127.0.0.1');
  }
  return real.apply(this, a);
};
EOF
}

# as qa: the desktop, Chrome, the kit, the two sessions and the backup, as services of this user
cmd_user_setup() {
  local u=~/.config/systemd/user
  mkdir -p $u ~/qa-02q ~/backup ~/move ~/.vnc
  if [ ! -s ~/.vnc/passwd ]; then
    (umask 077; head -c 200 /dev/urandom | tr -dc 'a-hj-km-np-z2-9' | head -c 8 >~/.vnc/password.txt; vncpasswd -f <~/.vnc/password.txt >~/.vnc/passwd)
  fi
  unit() { printf '%s\n' "$2" >$u/"$1"; }
  unit pos-display.service "[Unit]
Description=QA desktop (virtual screen, only on 127.0.0.1)
[Service]
ExecStart=/usr/bin/Xvnc :$SCREEN -localhost -nolisten tcp -geometry 1920x1480 -depth 24 -SecurityTypes VncAuth -PasswordFile %h/.vnc/passwd -AlwaysShared
Restart=always
RestartSec=2
[Install]
WantedBy=default.target"
  unit pos-desktop.service "[Unit]
Description=QA desktop (Xfce)
Requires=pos-display.service
After=pos-display.service
[Service]
Environment=DISPLAY=:$SCREEN XDG_SESSION_TYPE=x11
ExecStartPre=/bin/sleep 2
ExecStart=/usr/bin/startxfce4
Restart=always
RestartSec=3
[Install]
WantedBy=default.target"
  unit pos-novnc.service "[Unit]
Description=QA desktop in a browser, 127.0.0.1:$((6080 + SHIFT))
After=pos-display.service
[Service]
ExecStart=/usr/bin/websockify --web=/usr/share/novnc 127.0.0.1:$((6080 + SHIFT)) 127.0.0.1:$((5900 + SCREEN))
Restart=always
RestartSec=2
[Install]
WantedBy=default.target"
  unit pos-chrome.service "[Unit]
Description=Google Chrome for QA
After=pos-desktop.service
[Service]
Environment=DISPLAY=:$SCREEN
ExecStartPre=/bin/sleep 6
ExecStart=/usr/bin/google-chrome-stable --password-store=basic --no-first-run --no-default-browser-check --hide-crash-restore-bubble --start-maximized
Restart=always
RestartSec=5
[Install]
WantedBy=default.target"
  unit pos-kit.service "[Unit]
Description=The 02q QA kit
[Service]
Type=oneshot
RemainAfterExit=yes
KillMode=none
TimeoutStartSec=600
ExecStart=/usr/local/bin/$ME kit-at-start
[Install]
WantedBy=default.target"
  local s
  for s in fixer qa; do unit pos-$s.service "[Unit]
Description=Claude Code: $s, in its own tmux
After=pos-chrome.service pos-kit.service
[Service]
Type=forking
Environment=DISPLAY=:$SCREEN TERM=xterm-256color
ExecStart=/usr/bin/tmux -L $s new-session -d -s $s -x 180 -y 50 /usr/local/bin/$ME session $s
ExecStop=-/usr/bin/tmux -L $s kill-server
Restart=always
RestartSec=5
[Install]
WantedBy=default.target"; done
  unit pos-backup.service "[Unit]
Description=Daily backup of the kit and the findings, outside this server
[Service]
Type=oneshot
ExecStart=/usr/local/bin/$ME backup"
  unit pos-backup.timer "[Unit]
Description=Daily backup
[Timer]
OnCalendar=*-*-* 04:20
Persistent=true
[Install]
WantedBy=timers.target"
  qa_settings
  grep -q pos-qa ~/.bashrc || printf '\n# pos-qa\nexport PATH="$HOME/.local/bin:$PATH" TZ=Asia/Karachi\n' >>~/.bashrc
  systemctl --user daemon-reload
  systemctl --user enable -q --now pos-display pos-desktop pos-novnc pos-chrome pos-backup.timer
  systemctl --user enable -q pos-kit          # starts with the machine; does nothing until the kit is here
  # pos-fixer and pos-qa start only when the owner says so (pos-qa start fixer), and from then on with the machine.
}

qa_settings() { # QA only tests: these rules keep it so
  mkdir -p ~/qa-02q/.claude
  cat >~/qa-02q/.claude/settings.json <<EOF
{
  "permissions": {
    "allow": [
      "mcp__claude-in-chrome__*",
      "Read(~/pos-02q-qa/**)",
      "Read(~/pos-qa-kit-02q/README*)",
      "Edit(~/qa-02q/*.md)",
      "Bash(sleep *)",
      "Bash($ME kit *)",
      "Bash($ME chrome-restart)"
    ],
    "deny": [
      "mcp__claude-in-chrome__javascript_tool",
      "Edit(~/pos-02q-qa/**)",
      "Edit(~/pos/**)",
      "Edit(~/pos-qa-kit-02q/**)",
      "Bash(git *)",
      "Bash($ME kit build *)"
    ]
  }
}
EOF
}

# ------------------------------------------------------------------------------------------------ the two sessions
cmd_session() { # runs inside tmux; if Claude Code ends, it comes back
  local who=${1:?} dir name first again extra=() seen
  export PATH="$HOME/.local/bin:$PATH" TZ=Asia/Karachi
  case "$who" in
    fixer) dir=~/pos; name="FIXER $TITLE"; first="Read $PROMPT-fixer.md and do what it says." ;;
    qa) dir=~/qa-02q; name="QA $TITLE"; extra=(--chrome); first="Read ~/pos-02q-qa/$PROMPT-qa.md and do what it says." ;;
    *) die "fixer or qa" ;;
  esac
  again="The server or this session was restarted. Read your prompt file again (${first#Read }), then the kit and the status file, and go on from the last saved step. Do not start over."
  # Under 12 GB (the 8 GB fallback): one typecheck and one test worker at a time, or the memory runs out.
  if [ "$(awk '/^MemTotal/{print int($2/1048576)}' /proc/meminfo)" -lt 12 ]; then export TURBO_CONCURRENCY=1 VITEST_MAX_WORKERS=1; fi
  # two lines on one machine: line B's tests have a database of their own, and both leave each other room
  if [ "$LINE" = b ]; then export DATABASE_URL=postgres://pos:pos@127.0.0.1:5433/$TEST_DB TURBO_CONCURRENCY=2; fi
  cd "$dir"
  while :; do
    seen=~/.claude/projects/$(pwd -P | sed 's/[^A-Za-z0-9]/-/g')
    if compgen -G "$seen/*.jsonl" >/dev/null; then
      claude --continue --permission-mode auto "${extra[@]}" --remote-control "$name" "$again" || true
    else
      claude --permission-mode auto "${extra[@]}" --remote-control "$name" "$first" || true
    fi
    echo "Claude Code ended; it starts again in 15 seconds (stop it for good with: $ME stop $who)."; sleep 15
  done
}

cmd_sign_in() { # GitHub, by a code the owner types on any phone or computer; then the name on the commits
  gh auth status >/dev/null 2>&1 || gh auth login -h github.com -p https -w -s repo,workflow
  gh auth setup-git
  git config --global user.name "$(gh api user -q '.name // .login')"
  git config --global user.email "$(gh api user -q '"\(.id)+\(.login)@users.noreply.github.com"')"
  echo "GitHub is signed in."
}

svc() { case "${1:-}" in fixer|qa|kit|chrome) echo "pos-$1" ;; *) die "say which: fixer, qa, kit or chrome" ;; esac; }
cmd_start() {
  local s; s=$(svc "${1:-}")
  if [ "$1" = qa ] && [ ! -f ~/pos-02q-qa/$PROMPT-qa.md ]; then git -C ~/pos-02q-qa fetch -q origin; git -C ~/pos-02q-qa checkout -q --detach "origin/$LANE"; fi
  systemctl --user enable -q "$s"; systemctl --user start "$s"; echo "$1 is running. See it: $ME open $1"
}
cmd_stop() { local s; s=$(svc "${1:-}"); systemctl --user disable -q "$s"; systemctl --user stop "$s"; echo "$1 is stopped, also after a restart of the server"; }
cmd_open() { svc "${1:-}" >/dev/null; echo "Leave without stopping it: Ctrl+B, then D"; sleep 1; exec tmux -L "$1" attach -t "$1"; }
cmd_chrome_restart() { systemctl --user restart pos-chrome; sleep 15; echo "Chrome is open again"; }

# The kit's own command, on 127.0.0.1 only, in a scope of its own: it goes on when the session that started it ends.
cmd_kit() {
  [ -x ~/pos-qa-kit-02q/kit.sh ] || die "the kit is not on this server yet (the fixer builds it)"
  export NODE_OPTIONS="--require $LIB/loopback.cjs${NODE_OPTIONS:+ $NODE_OPTIONS}" HOST=127.0.0.1 TZ=Asia/Karachi
  exec systemd-run --user --scope -q ~/pos-qa-kit-02q/kit.sh "$@"
}
cmd_kit_at_start() {
  [ -x ~/pos-qa-kit-02q/kit.sh ] || { echo "no kit yet"; return 0; }
  for _ in $(seq 60); do pg -c 'select 1' >/dev/null 2>&1 && break; sleep 2; done
  setsid /usr/local/bin/$ME kit restart >>~/backup/kit-start.log 2>&1 &
  for _ in $(seq 120); do listening $((7777 + SHIFT)) && return 0; sleep 2; done
  echo "the kit did not come up; the fixer looks at ~/backup/kit-start.log" >&2; return 1
}
listening() { ss -Hltn "sport = :$1" | grep -q .; }

# ------------------------------------------------------------------------------------------------ shared: Postgres, lists
pg() { docker exec -i $PG psql -U pos -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

# The kit's databases: named in the kit's files, or starting with such a name. Never postgres or the test databases.
kit_dbs() {
  local db base=() all; all=$(pg -c "select datname from pg_database where not datistemplate and datname <> 'postgres' and datname !~ '^pos_test' and datname $([ "$LINE" = b ] && echo '~' || echo '!~') '^lineb_' order by 1")
  for db in $all; do if grep -rqIwF --exclude-dir=node_modules --exclude-dir=.git -- "$db" ~/pos-qa-kit-02q 2>/dev/null; then base+=("$db"); fi; done
  for db in $all; do local b; for b in "${base[@]}"; do case "$db" in "$b"|"$b"_*) echo "$db"; break ;; esac; done; done
}
dump_dbs() { # folder
  local db; mkdir -p "$1"
  for db in $(kit_dbs); do docker exec $PG pg_dump -U pos -Fc "$db" >"$1/$db.dump"; done
}
load_dbs() { # folder
  local f db
  for f in "$1"/*.dump; do [ -e "$f" ] || continue
    db=$(basename "$f" .dump); [[ "$db" =~ ^[A-Za-z0-9_-]+$ ]] || die "odd database name: $db"
    pg -c "DROP DATABASE IF EXISTS \"$db\" WITH (FORCE)" -c "CREATE DATABASE \"$db\""
    docker exec -i $PG pg_restore -U pos --no-owner --exit-on-error -d "$db" <"$f"; echo "  database $db loaded"
  done
}

# The bug list as the files hold it: every bug and decision number once, with how many there are.
cmd_bugs() {
  local root=${1:-$HOME} d ids
  for d in qa-02q; do
    [ -d "$root/$d" ] || { echo "$d: not here"; continue; }
    ids=$(grep -rohaE --exclude-dir=node_modules --exclude-dir=.git --exclude='*.png' --exclude='*.jp*g' --exclude='*.webp' '\b(P[0-9]+-[0-9]+|D-[0-9]+)\b' "$root/$d" | sort -uV || true)
    echo "$d: $(grep -cE '^P' <<<"$ids" || true) bugs, $(grep -cE '^D' <<<"$ids" || true) decisions: $(tr '\n' ' ' <<<"$ids")"
  done
}
manifest() { # root: a checksum for every moved file
  local d; (cd "$1" && for d in "${MOVED[@]}"; do [ ! -d "$d" ] || find "$d" -type f -print0; done | sort -z | xargs -0 -r sha256sum)
}

# ------------------------------------------------------------------------------------------------ the laptop's side
cmd_laptop() {
  local ip=${1:?the server IP address} k=~/.ssh/qr_server p
  [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "that is not an IP address"
  mkdir -p ~/.ssh; chmod 700 ~/.ssh
  [ -f $k ] || ssh-keygen -q -t ed25519 -f $k -N '' -C laptop
  touch ~/.ssh/config; chmod 600 ~/.ssh/config
  sed -i '/^# pos-qr start$/,/^# pos-qr end$/d' ~/.ssh/config
  { echo "# pos-qr start"
    for p in qr-server qr-tunnel; do printf 'Host %s\n  HostName %s\n  User %s\n  IdentityFile %s\n  IdentitiesOnly yes\n  ServerAliveInterval 30\n' $p "$ip" $QA_USER $k; done
    echo "  ExitOnForwardFailure yes"
    for p in "${PORTS[@]}"; do echo "  LocalForward 127.0.0.1:$p 127.0.0.1:$p"; done
    echo "# pos-qr end"; } >>~/.ssh/config
  local line; line="/usr/local/bin/pos-qa add-laptop '$(cut -d' ' -f1,2 $k.pub) laptop' '$HOME'"
  say "Azure: copy these lines and paste them in Azure Cloud Shell (portal.azure.com, >_)"
  printf '%s\n' "az vm run-command invoke -g qr-server-rg -n qr-server --command-id RunShellScript --query 'value[0].message' -o tsv --scripts \"$line\""
  say "Contabo: copy this line and paste it in the root window"
  printf '%s\n' "$line"
}

cmd_laptop_b() { # line B on the same server, with the same key: two more SSH names
  local ip p; ip=$(ssh -G qr-server 2>/dev/null | awk '$1=="hostname"{print $2}')
  [[ "$ip" =~ ^[0-9.]+$ ]] || die "this laptop does not know qr-server yet (first: bash setup.sh laptop <server IP>)"
  sed -i '/^# pos-qb start$/,/^# pos-qb end$/d' ~/.ssh/config
  { echo "# pos-qb start"
    for p in qr-b qr-b-tunnel; do printf 'Host %s\n  HostName %s\n  User qb\n  IdentityFile %s\n  IdentitiesOnly yes\n  ServerAliveInterval 30\n' $p "$ip" ~/.ssh/qr_server; done
    echo "  ExitOnForwardFailure yes"
    for p in "${PORTS[@]}"; do echo "  LocalForward 127.0.0.1:$p 127.0.0.1:$p"; done
    echo "# pos-qb end"; } >>~/.ssh/config
  if ssh -o BatchMode=yes -o ConnectTimeout=15 qr-b true; then echo "Done. Now: ssh qr-b"; else die "ssh qr-b does not answer yet. Has the server said SETUP DONE for line B?"; fi
}

# ------------------------------------------------------------------------------------------------ backup and restore
backup_repo() {
  local r; r=$(gh api user -q .login)/$BACKUP_REPO_NAME
  gh repo view "$r" >/dev/null 2>&1 || gh repo create "$r" --private --add-readme >/dev/null
  [ "$(gh repo view "$r" --json isPrivate -q .isPrivate)" = true ] || die "$r is not private. Nothing was sent."
  echo "$r"
}

pack() { # folder: a copy that is safe while the kit runs (databases through their own backup command)
  local s=$1 d f rel
  mkdir -p "$s"
  for d in "${MOVED[@]}" move; do
    [ -d ~/$d ] || continue
    rsync -a --delete --exclude node_modules --exclude '*-wal' --exclude '*-shm' ~/$d/ "$s/$d/" || [ $? = 24 ]
  done
  while IFS= read -r -d '' f; do
    [ "$(head -c 15 "$f" | tr -d '\0')" = "SQLite format 3" ] || continue
    rel=${f#"$s"/}; rm -f "$f"; sqlite3 "$HOME/$rel" ".timeout 10000" ".backup '$f'"
    [ "$(sqlite3 "$f" 'pragma quick_check')" = ok ] || die "a database copy is damaged: $rel"; rm -f "$f-wal" "$f-shm"
  done < <(find "$s" -type f -size +0 -print0)
  mkdir -p "$s/pg" "$s/git"; rm -f "$s"/pg/* "$s"/git/*; dump_dbs "$s/pg"
  git -C ~/pos diff --binary HEAD >"$s/git/pos.patch" 2>/dev/null || true
  if [ -n "$(git -C ~/pos log --oneline --branches --not --remotes 2>/dev/null | head -1)" ]; then git -C ~/pos bundle create -q "$s/git/pos.bundle" --branches --not --remotes; fi
  cmd_bugs "$s" >"$s/bugs.txt"; manifest "$s" >"$s/files.sha256"
}

cmd_backup() {
  local s=~/backup/stage t r f; t=b-$(date +%Y%m%d-%H%M%S)
  export PATH="$HOME/.local/bin:$PATH"
  r=$(backup_repo); pack $s
  rm -f ~/backup/b-*; tar -C $s -cz . | split -b 1900M - ~/backup/"$t".tgz.
  (cd ~/backup && sha256sum "$t".tgz.* >"$t.sha256")
  gh release create "$t" -R "$r" --title "$t" --notes-file $s/bugs.txt ~/backup/"$t".* >/dev/null
  # Proof, not hope: what GitHub holds has the size of what was sent.
  for f in ~/backup/"$t".*; do
    [ "$(gh api "repos/$r/releases/tags/$t" -q ".assets[]|select(.name==\"$(basename "$f")\").size")" = "$(stat -c %s "$f")" ] || die "the backup is not complete on GitHub: $(basename "$f")"
  done
  rm -f ~/backup/b-*.tgz.*; date +%s >~/backup/last-ok
  gh release list -R "$r" --limit 200 --json tagName -q '.[].tagName' | grep '^b-' | sort -r | tail -n +$((KEEP_BACKUPS + 1)) |
    while read -r f; do gh release delete "$f" -R "$r" --cleanup-tag -y </dev/null; done
  echo "Backup $t is in the private repo $r"
}

cmd_restore() { # [tag]: the newest backup, on a server where setup is done and gh is signed in
  local r t=${1:-} dir=~/backup/restore d; r=$(gh api user -q .login)/$BACKUP_REPO_NAME
  [ -n "$t" ] || t=$(gh release list -R "$r" --limit 200 --json tagName -q '.[].tagName' | grep '^b-' | sort -r | head -1)
  [ -n "$t" ] || die "no backup found in $r"
  say "restoring $t"; rm -rf $dir; mkdir -p $dir/x
  gh release download "$t" -R "$r" -D $dir; (cd $dir && sha256sum -c --quiet "$t.sha256") || die "the download is damaged; run it again"
  cat $dir/"$t".tgz.* | tar -C $dir/x -xz
  (cd $dir/x && sha256sum -c --quiet files.sha256) || die "files in the backup are damaged"
  for d in fixer qa kit; do systemctl --user stop pos-$d 2>/dev/null || true; done
  for d in 7777 3001 4000; do if listening $((d + SHIFT)); then die "the kit is still running here; stop it first"; fi; done
  for d in "${MOVED[@]}" move; do
    [ -d $dir/x/$d ] || continue
    if [ -e ~/$d ]; then mv ~/$d ~/"$d.before-$(date +%Y%m%d-%H%M%S)"; fi
    mv $dir/x/$d ~/$d
  done
  mkdir -p ~/move; load_dbs $dir/x/pg; rm -rf ~/move/git-restored; cp -r $dir/x/git ~/move/git-restored
  diff $dir/x/bugs.txt <(cmd_bugs ~) || die "the bug list differs"
  echo "The bug list is the same as in the backup:"; cat $dir/x/bugs.txt
  qa_settings; date >~/move/DONE; rm -rf $dir; systemctl --user start pos-kit --no-block
}

# ------------------------------------------------------------------------------------------------ check
cmd_check() {
  local l a age s; BAD=0
  if [ "$(id -u)" = 0 ]; then as_qa "$ME check"; return; fi
  say "What listens, and where"
  # allowed: this machine itself, Docker's own inner bridge, and SSH
  l=$(ss -Hltn | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127\.|172\.17\.0\.1:|.*:22$)' || true)
  if [ -z "$l" ]; then ok "only SSH can be reached from outside"; else bad "listens on more than 127.0.0.1 (the firewall still blocks it): $(tr '\n' ' ' <<<"$l")"; fi
  say "Services"
  for s in display desktop novnc chrome kit fixer qa; do
    a=$(systemctl --user is-active pos-$s || true)
    case "$s:$a" in *:active) ok "$s" ;; fixer:*|qa:*) echo "  -     $s is not started ($ME start $s)" ;; *) bad "$s is $a" ;; esac
  done
  say "Sign-ins (the owner does these)"
  if gh auth status >/dev/null 2>&1; then ok GitHub; else bad "GitHub: $ME sign-in"; fi
  if [ -s ~/.claude/.credentials.json ]; then ok "Claude Code"; else bad "Claude Code: $ME start fixer, then $ME open fixer"; fi
  if [ -f ~/.config/google-chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json ]; then ok "Chrome is connected to Claude Code"; else bad "the Claude extension in Chrome is not connected yet"; fi
  say "Kit, backup, room"
  if [ -d ~/pos-qa-kit-02q ]; then if listening $((7777 + SHIFT)); then ok "the kit answers on $((7777 + SHIFT))"; else bad "the kit is here but does not answer"; fi; else echo "  -     the kit is not here yet"; fi
  if [ -s ~/backup/last-ok ]; then age=$(( ($(date +%s) - $(cat ~/backup/last-ok)) / 3600 )); if [ $age -le 26 ]; then ok "last backup $age hours ago"; else bad "last backup $age hours ago"; fi; else bad "no backup yet: $ME backup"; fi
  free -m | awk '/^Mem/{printf "  -     memory %d MB, free for use %d MB\n",$2,$7}/^Swap/{printf "  -     swap used %d of %d MB\n",$3,$2}'
  df -h / | awk 'NR==2{print "  -     disk "$3" used of "$2}'
  return $BAD
}

# ------------------------------------------------------------------------------------------------ start here
as_qa() { # root: one command line as qa, with its services in reach
  (cd /home/$QA_USER && runuser -u $QA_USER -- env HOME=/home/$QA_USER USER=$QA_USER LOGNAME=$QA_USER XDG_RUNTIME_DIR="/run/user/$(id -u $QA_USER)" \
    POS_QA_LANE="$LANE" POS_QA_LINE="$LINE" PATH="/home/$QA_USER/.local/bin:/usr/local/bin:/usr/bin:/bin" bash -ec "$1")
}

c=${1:-help}; [ $# = 0 ] || shift
case "$c" in
  install) cmd_install "$@"; exit ;;
  install-now) cmd_install_now; exit ;;
  add-laptop) cmd_add_laptop "$@"; exit ;;
  laptop) cmd_laptop "$@"; exit ;;
  laptop-b) LINE=b; PORTS=(); for p in "${A_PORTS[@]}"; do PORTS+=($((p + 10000))); done; cmd_laptop_b; exit ;;
esac
# Everything below runs as the user `qa`, whoever types it on the server.
if [ "$(whoami)" != $QA_USER ] && [ "$c" != help ]; then
  id $QA_USER >/dev/null 2>&1 || die "this is not the QA server"
  exec sudo -iu $QA_USER env XDG_RUNTIME_DIR="/run/user/$(id -u $QA_USER)" /usr/local/bin/$ME "$c" "$@"
fi
export XDG_RUNTIME_DIR=${XDG_RUNTIME_DIR:-/run/user/$(id -u)}
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus
case "$c" in
  user-setup) cmd_user_setup ;;
  session) cmd_session "$@" ;;
  sign-in) cmd_sign_in ;;
  start) cmd_start "$@" ;;
  stop) cmd_stop "$@" ;;
  open) cmd_open "$@" ;;
  kit) cmd_kit "$@" ;;
  kit-at-start) cmd_kit_at_start ;;
  chrome-restart) cmd_chrome_restart ;;
  bugs) cmd_bugs "$@" ;;
  backup) cmd_backup ;;
  restore) cmd_restore "$@" ;;
  check) cmd_check ;;
  desktop-password) cat ~/.vnc/password.txt; echo ;;
  *) echo "$ME: check | sign-in | start, stop, open <fixer|qa> | kit <kit.sh command> | chrome-restart | bugs | backup | restore [name] | desktop-password. Guide: docs/runbooks/qr-server.md" ;;
esac
