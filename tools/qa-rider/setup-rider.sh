#!/usr/bin/env bash
# The rider app's QA server: kit, Android emulator, desktop with Chrome, and the two sessions FIXER RIDER and QA RIDER on one Ubuntu 24.04 machine.
# What the owner does: docs/runbooks/qa-rider-server.md. Demo data only. This file is public: no address, key or password in it.
# Made from tools/qa-server/setup.sh; that server and its files are not touched. Installed on the server as `pos-rider`.
#   sudo bash setup-rider.sh install      on the server, once (azure-rider.sh does it by itself); safe to run again
set -euo pipefail

QA_USER=qa
REPO=https://github.com/arsiihere/pos.git
LANE=${POS_RIDER_LANE:-lane-05/rider-app}
PG=pos-pg-rider
LOG=/var/log/pos-rider-setup.log
KIT=/home/$QA_USER/rider-kit                      # the commit under test: the kit runs from it, and QA reads the specs and pictures in it
PORTS=(7800 3301 3302 3303 3304 3305 3311 3312 3313 3314 3315 4300 6080)

say() { printf '\n\033[1m== %s\033[0m\n' "$*"; }
ok() { printf '  ok    %s\n' "$*"; }
bad() { printf '  \033[1;31mFIX\033[0m   %s\n' "$*"; BAD=1; }
die() { printf '\033[1;31mSTOP: %s\033[0m\n' "$*" >&2; exit 1; }

# ------------------------------------------------------------------------------------------------ install (root)
cmd_install() {
  [ "$(id -u)" = 0 ] || die "run it with sudo: sudo bash setup-rider.sh install"
  # shellcheck disable=SC1091
  . /etc/os-release; [ "${ID:-}" = ubuntu ] && [ "${VERSION_ID:-}" = 24.04 ] || die "this needs Ubuntu 24.04 (here: ${PRETTY_NAME:-unknown})"
  [ "$(uname -m)" = x86_64 ] || die "this needs an x86 machine"
  [ ! -e /usr/local/bin/pos-qa ] || die "this is the 08e server; the rider's QA has a machine of its own"
  install -m 755 "$0" /usr/local/bin/pos-rider
  # It runs as a service of its own: a phone that loses its connection does not stop it.
  if ! systemctl is-active -q pos-rider-setup; then
    systemctl reset-failed pos-rider-setup 2>/dev/null || true
    : >"$LOG"
    systemd-run -q --unit=pos-rider-setup --collect -p "StandardOutput=append:$LOG" -p "StandardError=append:$LOG" \
      --setenv=HOME=/root --setenv="POS_RIDER_LANE=$LANE" /usr/local/bin/pos-rider install-now
  fi
  if [ "${1:-}" = --no-wait ]; then return; fi      # started by the machine itself at its first boot
  echo "Setup runs on its own now (15 to 25 minutes). If the connection drops, run the same command again to see it."
  local t; tail -n +1 -F "$LOG" 2>/dev/null & t=$!
  until grep -qE '^SETUP (DONE|FAILED)' "$LOG"; do sleep 2; done
  sleep 1; kill $t 2>/dev/null || true
  grep -q '^SETUP DONE' "$LOG"
}

cmd_install_now() {
  [ "$(id -u)" = 0 ] || die "root only"
  trap 'c=$?; [ $c = 0 ] && echo "SETUP DONE" || echo "SETUP FAILED (line $LINENO). Run the same command again; if it fails again, send this screen to the lead."' EXIT
  export DEBIAN_FRONTEND=noninteractive
  # first of all: is Claude offered where this server stands? Else everything after it is for nothing.
  if curl -fsSL --retry 3 https://claude.ai/install.sh -o /tmp/claude-look 2>/dev/null && ! head -1 /tmp/claude-look | grep -q '^#!'; then die "Claude is not offered in this server's country. Delete the server and send this to the lead"; fi
  rm -f /tmp/claude-look
  say "1/9 packages"
  timedatectl set-timezone Asia/Karachi
  # a new machine updates itself in its first minutes: wait for it instead of failing
  echo 'DPkg::Lock::Timeout "900";' >/etc/apt/apt.conf.d/90-pos-rider
  for _ in $(seq 30); do apt-get update -q && break; sleep 10; done
  apt-get install -yq --no-install-recommends ca-certificates curl gnupg git gh tmux jq sqlite3 ufw unattended-upgrades \
    build-essential python3 xz-utils unzip docker.io dbus-user-session dbus-x11 \
    tigervnc-standalone-server tigervnc-tools novnc websockify \
    xfce4-session xfwm4 xfdesktop4 xfce4-panel xfce4-settings xfce4-terminal thunar \
    fonts-noto-core fonts-noto-color-emoji fonts-liberation \
    openjdk-17-jre-headless cpu-checker libpulse0 libgl1 libnss3 libxcomposite1 libxcursor1 libxi6 libxtst6 libxkbfile1 libxcb-cursor0

  say "2/9 swap, user"
  if [ -z "$(swapon --show=NAME --noheadings)" ]; then
    fallocate -l 6G /swapfile && chmod 600 /swapfile && mkswap /swapfile >/dev/null && swapon /swapfile
    grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >>/etc/fstab
  fi
  echo 'vm.swappiness=10' >/etc/sysctl.d/60-pos-rider.conf; sysctl -q -p /etc/sysctl.d/60-pos-rider.conf
  id "$QA_USER" >/dev/null 2>&1 || adduser --disabled-password --gecos '' "$QA_USER"
  getent group kvm >/dev/null || groupadd -r kvm
  usermod -aG docker,kvm "$QA_USER"    # Postgres, and the emulator; the user has no sudo
  loginctl enable-linger "$QA_USER"    # its services start with the machine, with nobody signed in
  if [ -e /dev/kvm ]; then echo "/dev/kvm is there: the Android emulator can run"; else echo "NOTE: /dev/kvm is MISSING. Everything but the Android emulator works; tell the lead."; fi

  say "3/9 firewall: only SSH, only with a key"
  ufw default deny incoming >/dev/null; ufw default allow outgoing >/dev/null; ufw allow 22/tcp >/dev/null; ufw --force enable
  printf 'PasswordAuthentication no\nKbdInteractiveAuthentication no\nPermitRootLogin prohibit-password\nX11Forwarding no\n' >/etc/ssh/sshd_config.d/00-pos-rider.conf
  mkdir -p /run/sshd; sshd -t || die "the SSH settings are wrong; nothing was changed for the running SSH"
  systemctl try-reload-or-restart ssh    # Ubuntu 24.04 starts SSH only when somebody connects

  say "4/9 Node 22"
  install_node
  say "5/9 Google Chrome"
  if ! command -v google-chrome-stable >/dev/null; then
    curl -fsSL -o /tmp/chrome.deb https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
    apt-get install -yq /tmp/chrome.deb; rm -f /tmp/chrome.deb       # it adds its own update source
  fi
  say "6/9 Claude Code"
  if ! as_qa 'command -v claude >/dev/null || [ -x ~/.local/bin/claude ]'; then
    curl -fsSL --retry 3 -o /tmp/claude-install.sh https://claude.ai/install.sh || die "claude.ai did not give the installer of Claude Code"
    head -1 /tmp/claude-install.sh | grep -q '^#!' || die "claude.ai sent a web page and not the installer. Most likely Claude is not offered in this server's country: send this to the lead"
    chmod 644 /tmp/claude-install.sh; as_qa 'bash /tmp/claude-install.sh'; rm -f /tmp/claude-install.sh
  fi

  say "7/9 the repo (the fixer's folder and the folder under test), the test Postgres"
  as_qa "[ -d ~/pos/.git ] || git clone -q $REPO ~/pos; cd ~/pos && git fetch -q origin
    git show-ref -q --verify refs/heads/$LANE || git checkout -q -b $LANE origin/$LANE
    [ -d $KIT ] || git worktree add -q --detach $KIT origin/$LANE"
  npm install -g --silent "pnpm@$(as_qa "jq -r '.packageManager|ltrimstr(\"pnpm@\")' ~/pos/package.json")"
  as_qa "for d in ~/pos $KIT; do (cd \$d && pnpm install --frozen-lockfile --reporter=append-only | tail -1); done"
  (cd "/home/$QA_USER/pos/apps/client" && npx --no-install playwright install-deps chromium >/dev/null)
  as_qa 'cd ~/pos/apps/client && npx --no-install playwright install chromium >/dev/null'
  systemctl enable -q --now docker
  if ! docker inspect $PG >/dev/null 2>&1; then
    docker run -d --name $PG --restart unless-stopped -p 127.0.0.1:5433:5432 -v pos-pg-rider-data:/var/lib/postgresql/data \
      -e POSTGRES_USER=pos -e POSTGRES_PASSWORD=pos -e POSTGRES_DB=pos_test postgres:16 >/dev/null
  fi
  for _ in $(seq 60); do pg -c 'select 1' >/dev/null 2>&1 && break; sleep 1; done
  sleep 3; pg -c 'ALTER SYSTEM SET fsync=off' -c 'ALTER SYSTEM SET synchronous_commit=off' -c 'ALTER SYSTEM SET full_page_writes=off' -c 'SELECT pg_reload_conf()' >/dev/null

  say "8/9 the desktop and the two sessions"
  as_qa 'pos-rider user-setup'
  say "9/9 the kit: it builds the screens and fills a demo restaurant (5 to 8 minutes)"
  as_qa 'systemctl --user start pos-kit' || echo "NOTE: the kit did not start; the fixer looks at it (journalctl --user -u pos-kit)"
  as_qa 'pos-rider check' || true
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
pg() { docker exec -i $PG psql -U pos -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }

# root: pos-rider add-key '<public key>'. Called over Azure's own channel by `azure-rider.sh open` and by the line for the laptop.
cmd_add_key() {
  [ "$(id -u)" = 0 ] || die "run it with sudo"
  local key=${1:?the public key} h=/home/$QA_USER
  [[ "$key" =~ ^(ssh-ed25519|ssh-rsa|ecdsa-[a-z0-9-]+)\ [A-Za-z0-9+/=]+(\ [A-Za-z0-9_-]+)?$ ]] || die "that is not a PUBLIC key"
  id $QA_USER >/dev/null 2>&1 || die "the setup has not come that far yet; wait 5 minutes"
  install -d -m 700 -o $QA_USER -g $QA_USER $h/.ssh; touch $h/.ssh/authorized_keys
  grep -qxF "$key" $h/.ssh/authorized_keys || echo "$key" >>$h/.ssh/authorized_keys
  chown $QA_USER:$QA_USER $h/.ssh/authorized_keys; chmod 600 $h/.ssh/authorized_keys
  echo "Done."
}

# ------------------------------------------------------------------------------------------------ as qa: desktop, Chrome, kit, sessions
cmd_user_setup() {
  local u=~/.config/systemd/user s
  mkdir -p $u ~/qa-rider ~/.vnc
  if [ ! -s ~/.vnc/passwd ]; then
    (umask 077; head -c 200 /dev/urandom | tr -dc 'a-hj-km-np-z2-9' | head -c 8 >~/.vnc/password.txt; vncpasswd -f <~/.vnc/password.txt >~/.vnc/passwd)
  fi
  unit() { printf '%s\n' "$2" >$u/"$1"; }
  unit pos-display.service "[Unit]
Description=QA desktop (virtual screen, only on 127.0.0.1)
[Service]
ExecStart=/usr/bin/Xvnc :1 -localhost -nolisten tcp -geometry 1920x1480 -depth 24 -SecurityTypes VncAuth -PasswordFile %h/.vnc/passwd -AlwaysShared
Restart=always
RestartSec=2
[Install]
WantedBy=default.target"
  unit pos-desktop.service "[Unit]
Description=QA desktop (Xfce)
Requires=pos-display.service
After=pos-display.service
[Service]
Environment=DISPLAY=:1 XDG_SESSION_TYPE=x11
ExecStartPre=/bin/sleep 2
ExecStart=/usr/bin/startxfce4
Restart=always
RestartSec=3
[Install]
WantedBy=default.target"
  unit pos-novnc.service "[Unit]
Description=QA desktop in a browser, 127.0.0.1:6080
After=pos-display.service
[Service]
ExecStart=/usr/bin/websockify --web=/usr/share/novnc 127.0.0.1:6080 127.0.0.1:5901
Restart=always
RestartSec=2
[Install]
WantedBy=default.target"
  unit pos-chrome.service "[Unit]
Description=Google Chrome for QA
After=pos-desktop.service
[Service]
Environment=DISPLAY=:1
ExecStartPre=/bin/sleep 6
ExecStart=/usr/bin/google-chrome-stable --password-store=basic --no-first-run --no-default-browser-check --hide-crash-restore-bubble --start-maximized
Restart=always
RestartSec=5
[Install]
WantedBy=default.target"
  unit pos-kit.service "[Unit]
Description=The rider QA kit
[Service]
Type=oneshot
RemainAfterExit=yes
KillMode=none
TimeoutStartSec=1800
ExecStart=/usr/local/bin/pos-rider kit-at-start
[Install]
WantedBy=default.target"
  for s in fixer qa; do unit pos-$s.service "[Unit]
Description=Claude Code: $s, in its own tmux
After=pos-chrome.service pos-kit.service
[Service]
Type=forking
Environment=DISPLAY=:1 TERM=xterm-256color
ExecStart=/usr/bin/tmux -L $s new-session -d -s $s -x 180 -y 50 /usr/local/bin/pos-rider session $s
ExecStop=-/usr/bin/tmux -L $s kill-server
Restart=always
RestartSec=5
[Install]
WantedBy=default.target"; done
  qa_settings
  # shellcheck disable=SC2016
  grep -q pos-rider ~/.bashrc || printf '\n# pos-rider\nexport PATH="$HOME/.local/bin:$PATH" TZ=Asia/Karachi DISPLAY=:1\n' >>~/.bashrc
  systemctl --user daemon-reload
  systemctl --user enable -q --now pos-display pos-desktop pos-novnc pos-chrome
  systemctl --user enable -q pos-kit
  # pos-fixer and pos-qa start only when the owner has signed in (pos-rider start), and from then on with the machine.
}

qa_settings() { # QA only tests: these rules keep it so
  mkdir -p ~/qa-rider/.claude
  cat >~/qa-rider/.claude/settings.json <<'EOF'
{
  "permissions": {
    "allow": [
      "mcp__claude-in-chrome__*",
      "Read(~/rider-kit/**)",
      "Read(~/pos-qa-rider/check/**)",
      "Read(~/pos-qa-rider/shots/**)",
      "Edit(~/qa-rider/*.md)",
      "Bash(sleep *)",
      "Bash(pos-rider kit *)",
      "Bash(pos-rider emulator *)",
      "Bash(pos-rider chrome-restart)"
    ],
    "deny": [
      "mcp__claude-in-chrome__javascript_tool",
      "Edit(~/rider-kit/**)",
      "Edit(~/pos/**)",
      "Edit(~/pos-qa-rider/**)",
      "Read(~/pos-qa-rider/state.json)",
      "Bash(git *)",
      "Bash(pos-rider kit build*)",
      "Bash(pos-rider kit sync*)",
      "Bash(pos-rider emulator install*)"
    ]
  }
}
EOF
}

cmd_session() { # runs inside tmux; if Claude Code ends, it comes back
  local who=${1:?} dir name first again extra=() seen
  export PATH="$HOME/.local/bin:$PATH" TZ=Asia/Karachi
  case "$who" in
    fixer) dir=~/pos; name="FIXER RIDER"; first="Read docs/plans/12r-prompt-fixer.md and do what it says." ;;
    qa) dir=~/qa-rider; name="QA RIDER"; extra=(--chrome); first="Read ~/rider-kit/docs/plans/12r-prompt-qa.md and do what it says." ;;
    *) die "fixer or qa" ;;
  esac
  again="The server or this session was restarted. Read your prompt file again (${first#Read }), then the kit's board and docs/plans/12r-status.md, and go on from the last saved step. Do not start over."
  cd "$dir"
  while :; do
    seen=~/.claude/projects/$(pwd -P | sed 's/[^A-Za-z0-9]/-/g')
    if compgen -G "$seen/*.jsonl" >/dev/null; then
      claude --continue --permission-mode auto "${extra[@]}" --remote-control "$name" "$again" || true
    else
      claude --permission-mode auto "${extra[@]}" --remote-control "$name" "$first" || true
    fi
    echo "Claude Code ended; it starts again in 15 seconds (stop it for good with: pos-rider stop $who)."; sleep 15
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
cmd_start() { local s; s=$(svc "${1:-}"); systemctl --user enable -q "$s"; systemctl --user start "$s"; echo "$1 is running. See it: pos-rider open $1"; }
cmd_stop() { local s; s=$(svc "${1:-}"); systemctl --user disable -q "$s"; systemctl --user stop "$s"; echo "$1 is stopped, also after a restart of the server"; }
cmd_open() { svc "${1:-}" >/dev/null; echo "Leave without stopping it: Ctrl+B, then D"; sleep 1; exec tmux -L "$1" attach -t "$1"; }
cmd_chrome_restart() { systemctl --user restart pos-chrome; sleep 15; echo "Chrome is open again"; }

# In a scope of its own: the kit and the emulator go on when the session that started them ends.
cmd_kit() { exec systemd-run --user --scope -q "$KIT/tools/qa-rider/kit.sh" "$@"; }
cmd_emulator() { export DISPLAY=:1; exec systemd-run --user --scope -q "$KIT/tools/qa-rider/emulator.sh" "$@"; }
cmd_kit_at_start() {
  for _ in $(seq 60); do pg -c 'select 1' >/dev/null 2>&1 && break; sleep 2; done
  "$KIT/tools/qa-rider/kit.sh" up
}
listening() { [ -n "$(ss -Hltn "sport = :$1")" ]; }

# on the laptop: the SSH names, and the one line to paste in Cloud Shell
cmd_laptop() {
  local ip=${1:?the server IP address} k=~/.ssh/qa_rider p
  [[ "$ip" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "that is not an IP address"
  mkdir -p ~/.ssh; chmod 700 ~/.ssh
  [ -f $k ] || ssh-keygen -q -t ed25519 -f $k -N '' -C laptop
  touch ~/.ssh/config; chmod 600 ~/.ssh/config
  sed -i '/^# pos-rider start$/,/^# pos-rider end$/d' ~/.ssh/config
  { echo "# pos-rider start"
    for p in qa-rider rider-tunnel; do printf 'Host %s\n  HostName %s\n  User %s\n  IdentityFile %s\n  IdentitiesOnly yes\n  ServerAliveInterval 30\n' $p "$ip" $QA_USER $k; done
    echo "  ExitOnForwardFailure yes"
    for p in "${PORTS[@]}"; do echo "  LocalForward 127.0.0.1:$([ "$p" = 6080 ] && echo 6081 || echo "$p") 127.0.0.1:$p"; done
    echo "# pos-rider end"; } >>~/.ssh/config
  say "Copy this line and paste it in Azure Cloud Shell (portal.azure.com, >_)"
  printf '%s\n' "az vm run-command invoke -g qa-rider-rg -n qa-rider --command-id RunShellScript --query 'value[0].message' -o tsv --scripts \"/usr/local/bin/pos-rider add-key '$(cut -d' ' -f1,2 $k.pub) laptop'\""
  echo "Then: ssh qa-rider for a terminal; ssh -N rider-tunnel, and http://localhost:6081/vnc.html is the server's desktop."
}

# ------------------------------------------------------------------------------------------------ check
cmd_check() {
  local l a s; BAD=0
  say "What listens, and where"
  # allowed: this machine itself, Docker's own inner bridge, and SSH
  l=$(ss -Hltn | awk '{print $4}' | grep -vE '^(127\.|\[::1\]|\[::ffff:127\.|172\.17\.0\.1:|.*:22$)' || true)
  if [ -z "$l" ]; then ok "only SSH can be reached from outside"; else bad "listens on more than 127.0.0.1 (the firewall still blocks it): $(tr '\n' ' ' <<<"$l")"; fi
  say "Services"
  for s in display desktop novnc chrome kit fixer qa; do
    a=$(systemctl --user is-active pos-$s || true)
    case "$s:$a" in *:active) ok "$s" ;; fixer:*|qa:*) echo "  -     $s is not started (pos-rider start $s)" ;; *) bad "$s is $a" ;; esac
  done
  say "Sign-ins (the owner does these)"
  if gh auth status >/dev/null 2>&1; then ok GitHub; else bad "GitHub: pos-rider sign-in"; fi
  if [ -s ~/.claude/.credentials.json ]; then ok "Claude Code"; else bad "Claude Code: pos-rider start fixer, then pos-rider open fixer"; fi
  if [ -f ~/.config/google-chrome/NativeMessagingHosts/com.anthropic.claude_code_browser_extension.json ]; then ok "Chrome is connected to Claude Code"; else bad "the Claude extension in Chrome is not connected yet"; fi
  say "Kit, emulator, room"
  if listening 7800; then ok "the kit answers on 7800"; else bad "the kit does not answer (journalctl --user -u pos-kit; ~/pos-qa-rider/logs)"; fi
  if [ -w /dev/kvm ]; then ok "the emulator may use the processor (/dev/kvm)"; else bad "/dev/kvm is missing or closed: no Android emulator on this machine; tell the lead"; fi
  if [ -x ~/android/emulator/emulator ]; then ok "the emulator is installed"; else echo "  -     the emulator is not installed yet (pos-rider emulator install; it asks for Google's licence)"; fi
  free -m | awk '/^Mem/{printf "  -     memory %d MB, free for use %d MB\n",$2,$7}/^Swap/{printf "  -     swap used %d of %d MB\n",$3,$2}'
  df -h / | awk 'NR==2{print "  -     disk "$3" used of "$2}'
  return $BAD
}

# ------------------------------------------------------------------------------------------------ start here
as_qa() { # root: one command line as qa, with its services in reach
  (cd /home/$QA_USER && runuser -u $QA_USER -- env HOME=/home/$QA_USER USER=$QA_USER LOGNAME=$QA_USER XDG_RUNTIME_DIR="/run/user/$(id -u $QA_USER)" \
    POS_RIDER_LANE="$LANE" PATH="/home/$QA_USER/.local/bin:/usr/local/bin:/usr/bin:/bin" bash -ec "$1")
}

c=${1:-help}; [ $# = 0 ] || shift
case "$c" in
  install) cmd_install "$@"; exit ;;
  install-now) cmd_install_now; exit ;;
  add-key) cmd_add_key "$@"; exit ;;
  laptop) cmd_laptop "$@"; exit ;;
esac
# Everything below runs as the user `qa`, whoever types it on the server.
if [ "$(whoami)" != $QA_USER ] && [ "$c" != help ]; then
  id $QA_USER >/dev/null 2>&1 || die "this is not the rider QA server"
  if [ "$(id -u)" = 0 ]; then as_qa "pos-rider $(printf '%q ' "$c" "$@")"; exit; fi
  exec sudo -iu $QA_USER env XDG_RUNTIME_DIR="/run/user/$(id -u $QA_USER)" /usr/local/bin/pos-rider "$c" "$@"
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
  emulator) cmd_emulator "$@" ;;
  chrome-restart) cmd_chrome_restart ;;
  check) cmd_check ;;
  desktop-password) cat ~/.vnc/password.txt; echo ;;
  *) echo "pos-rider: check | sign-in | start, stop, open <fixer|qa> | kit <kit.sh command> | emulator <emulator.sh command> | chrome-restart | desktop-password. Guide: docs/runbooks/qa-rider-server.md" ;;
esac
