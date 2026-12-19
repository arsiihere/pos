#!/usr/bin/env bash
# 10 §6.4 I-4: the Linux hub installer. It comes in the package (BR-14: <package>/deploy/linux/, with the units and the
# pos-hub wrapper, all in its manifest); run it as root from there:
#   sudo ./install.sh <package dir> --opens <H[:MM]> --closes <H[:MM]> [--allow-test]   first install / repair
#   sudo ./install.sh <package dir> [--allow-test]                                     upgrade (an installed hub)
#   sudo ./install.sh --uninstall [--delete-data]                                      remove; data kept by default
# <package dir> = pos-hub-<version>-linux-x64/ from `node apps/hub/package-hub.mjs linux` (A7, A7a). The units and the
# wrapper are installed from the package's deploy/linux/ (its root-owned copy), so they always match the package.
#
# Users (A24-L, A8): the service and every launcher mode that writes into POS_HUB_HOME run as `poshub`
# (system user, no login). Root does only what needs root: the user, the folders' owners, /usr/lib/pos-hub/launcher/,
# /usr/bin/pos-hub, the systemd units and the service manager. The package is first copied to a root-owned folder
# (/var/lib/pos-hub-incoming/<version>/, 0755, files not writable by poshub) because root runs the package's launcher
# and Node from it (`launcher upgrade` always runs from the package, A6d); the hub user can read it, never change it.
#
# Modes. An installed hub (pos-hub.service and app/current.json present) → upgrade: only `launcher upgrade <package>
# --ask-dir run/ask-<id>` (I-3, HA16-4; no upgrade logic here), its questions shown on this terminal through the
# question files (AD-8). Otherwise → install: user, folders, launcher (launcher.prev per A6d), wrapper, units,
# `launcher install --seed` as poshub (A9, A9c), clock checks (Foundation §5.8, 10 §7.7), enable + start.
# Re-running the install over kept data is A6f's idempotent path (an existing config is never rewritten).
#
# Tests: POS_HUB_TEST_PREFIX=<dir> puts every path under <dir>, runs everything as the calling user and logs
# systemctl calls to <dir>/systemctl.log instead of running them. POS_HUB_INSTALL_LIB=1 only defines the functions.
set -euo pipefail

P=${POS_HUB_TEST_PREFIX:-}
if [ -n "$P" ]; then
  case $P in /?*) ;; *) echo "install.sh: POS_HUB_TEST_PREFIX must be an absolute folder" >&2; exit 2 ;; esac
fi
HUB_USER=poshub
HOME_DIR=$P/var/lib/pos-hub
ETC_DIR=$P/etc/pos-hub
CONFIG=$ETC_DIR/config.json
LIB_DIR=$P/usr/lib/pos-hub
LAUNCHER_DIR=$LIB_DIR/launcher
INCOMING=$P/var/lib/pos-hub-incoming
UNIT_DIR=$P/etc/systemd/system
CHRONY_DROPIN_DIR=$UNIT_DIR/chrony-wait.service.d
BIN=$P/usr/bin/pos-hub
LOG_DIR=$P/var/log/pos-hub-install
# the real paths the unit and the wrapper name (never prefixed: they are what the service sees)
REAL_HOME=/var/lib/pos-hub
REAL_CONFIG=/etc/pos-hub/config.json
HTTP_PORT=3000

WARNINGS=()
die() { echo "install.sh: $*" >&2; exit 1; }
step() { echo "== $*"; }
warn() { echo "   WARNING: $*" >&2; WARNINGS+=("$*"); }
testing() { [ -n "$P" ]; }

# systemctl / the hub user, or their test stand-ins
sysd() {
  if testing; then echo "systemctl $*" >>"$P/systemctl.log"; else systemctl "$@"; fi
}
as_hub() {
  if testing; then "$@"; else runuser -u "$HUB_USER" -- "$@"; fi
}
hub_env() { env POS_HUB_HOME="$HOME_DIR" POS_HUB_CONFIG="$CONFIG" "$@"; }

# ---- A9c opening hours (mirrors src/lifecycle/opening-hours.ts; checked against
# test/lifecycle/opening-hours-cases.txt like the Windows page's Pascal) -------------------------------------------

# "H:MM" / "HH:MM", 0:00–24:00 → minutes after midnight (24:00 = 1440); fails when it is not a time of day
oh_minutes() {
  local text=$1 h m
  [[ $text =~ ^([0-9]{1,2}):([0-9]{2})$ ]] || return 1
  h=$((10#${BASH_REMATCH[1]}))
  m=$((10#${BASH_REMATCH[2]}))
  if [ "$h" -gt 24 ] || [ "$m" -gt 59 ] || { [ "$h" -eq 24 ] && [ "$m" -ne 0 ]; }; then return 1; fi
  echo $((h * 60 + m))
}

# rounded outwards to whole hours → "opens closes"; closes < opens = after midnight; opens = closes = open 24 h
oh_round() {
  local o c opens len hours
  o=$(oh_minutes "$1") || return 1
  c=$(oh_minutes "$2") || return 1
  o=$((o % 1440))
  c=$((c % 1440))
  opens=$((o / 60))
  len=$(((((c - o) % 1440) + 1440) % 1440))
  if [ "$len" -eq 0 ]; then echo "$opens $opens"; return 0; fi
  hours=$((((o % 60) + len + 59) / 60))
  if [ "$hours" -ge 24 ]; then echo "$opens $opens"; else echo "$opens $(((opens + hours) % 24))"; fi
}

# maintenance_hour of { opens, closes } → "hour while_open": 4 if 04:00–05:00 is closed, else the closing hour;
# open 24 h → 4 and the backup may run while the restaurant is open
oh_maintenance() {
  local opens=$1 closes=$2 len
  len=$(((((closes - opens) % 24) + 24) % 24))
  [ "$len" -eq 0 ] && len=24
  if [ "$len" -eq 24 ]; then echo "4 1"
  elif [ $(((((4 - opens) % 24) + 24) % 24)) -lt "$len" ]; then echo "$closes 0"
  else echo "4 0"
  fi
}

# the page's two times → "opens closes maintenance_hour while_open"
oh_seed() {
  local r m
  r=$(oh_round "$1" "$2") || return 1
  # shellcheck disable=SC2086 # two numbers
  m=$(oh_maintenance $r)
  echo "$r $m"
}

# a flag value: a whole hour "H" (0–24) is "H:00"
oh_flag() {
  if [[ $1 =~ ^[0-9]{1,2}$ ]]; then echo "$1:00"; else echo "$1"; fi
}

# ---- the package -------------------------------------------------------------------------------------------

# copy <package dir> to $INCOMING/<version>/ (root-owned, read-only for everyone else); sets PKG and VERSION
stage_package() {
  local src=$1 tmp bad
  [ -d "$src" ] || die "$src is not a package folder (pos-hub-<version>-linux-x64/)"
  for f in manifest.json bin/node launcher/launcher.mjs hub.mjs \
    deploy/linux/pos-hub deploy/linux/pos-hub.service deploy/linux/media-posbackup.mount deploy/linux/media-posbackup.automount; do
    [ -f "$src/$f" ] || die "$src has no $f: not a hub package"
  done
  if [ -L "$INCOMING" ]; then die "$INCOMING is a symbolic link: remove it and run again"; fi
  if testing; then mkdir -p "$INCOMING"; chmod 0755 "$INCOMING"; else install -d -o root -g root -m 0755 "$INCOMING"; chown root:root "$INCOMING"; chmod 0755 "$INCOMING"; fi
  tmp=$INCOMING/.new-$$
  rm -rf "$tmp"
  mkdir -m 0700 "$tmp"
  cp -R "$src/." "$tmp/"
  bad=$(find "$tmp" ! -type f ! -type d -print -quit)
  if [ -n "$bad" ]; then rm -rf "$tmp"; die "the package holds a link or special file (${bad#"$tmp"/}): refused"; fi
  if ! testing; then chown -R root:root "$tmp"; fi
  chmod -R u+rwX,go+rX,go-w "$tmp"
  chmod 0755 "$tmp"
  # shellcheck disable=SC2016 # JavaScript, not shell
  VERSION=$("$tmp/bin/node" -e '
    const m = JSON.parse(require("node:fs").readFileSync(process.argv[1], "utf8"));
    if (m.os !== "linux") { console.error(`this package is for ${m.os}, not Linux`); process.exit(3); }
    if (typeof m.version !== "string" || !/^[0-9A-Za-z.+-]+$/.test(m.version)) { console.error("manifest.json has no version"); process.exit(3); }
    console.log(m.version);' "$tmp/manifest.json") || { rm -rf "$tmp"; die "cannot read the package's manifest.json"; }
  rm -rf "${INCOMING:?}/$VERSION"
  mv "$tmp" "$INCOMING/$VERSION"
  PKG=$INCOMING/$VERSION
  echo "   package $VERSION copied to $PKG"
}

# A6d: the package's launcher (launcher.mjs + its Node, named node) into /usr/lib/pos-hub/launcher/; the installed
# one kept as launcher.prev (one generation) only when it differs (running the same installer again never makes a
# broken launcher the previous one, HA17-10). Same rule as installLauncher() in src/launcher/install.ts.
install_launcher() {
  local pkg=$1 partial=$LAUNCHER_DIR.partial prev=$LAUNCHER_DIR.prev
  if [ -f "$LAUNCHER_DIR/node" ] && [ -f "$LAUNCHER_DIR/launcher.mjs" ] &&
    cmp -s "$pkg/bin/node" "$LAUNCHER_DIR/node" && cmp -s "$pkg/launcher/launcher.mjs" "$LAUNCHER_DIR/launcher.mjs"; then
    echo "   launcher unchanged"
    return 0
  fi
  rm -rf "$partial"
  mkdir -m 0755 "$partial"
  cp "$pkg/bin/node" "$partial/node"
  cp "$pkg/launcher/launcher.mjs" "$partial/launcher.mjs"
  chmod 0755 "$partial/node"
  chmod 0644 "$partial/launcher.mjs"
  sync "$partial/node" "$partial/launcher.mjs"
  if [ -e "$LAUNCHER_DIR" ]; then
    rm -rf "$prev"
    mv "$LAUNCHER_DIR" "$prev"
    echo "   previous launcher kept as $prev"
  fi
  mv "$partial" "$LAUNCHER_DIR"
  sync -f "$LIB_DIR"
  echo "   launcher installed in $LAUNCHER_DIR"
}

# ---- the parts of an install --------------------------------------------------------------------------------

preflight() {
  if testing; then return 0; fi
  [ "$(id -u)" -eq 0 ] || die "run as root (sudo ./install.sh …)"
  [ -d /run/systemd/system ] || die "this PC does not run systemd"
  [ "$(uname -m)" = x86_64 ] || die "x86_64 only"
  command -v runuser >/dev/null || die "runuser (util-linux) is missing"
}

make_user() {
  if testing; then return 0; fi
  if getent passwd "$HUB_USER" >/dev/null; then echo "   user $HUB_USER exists"; return 0; fi
  useradd --system --user-group --home-dir "$REAL_HOME" --no-create-home \
    --shell "$(command -v nologin || echo /usr/sbin/nologin)" --comment "POS hub" "$HUB_USER"
  echo "   user $HUB_USER created"
}

# A8: POS_HUB_HOME and /etc/pos-hub owner poshub 0750; /usr/lib/pos-hub root 0755
make_folders() {
  local d
  for d in "$HOME_DIR" "$ETC_DIR"; do
    if [ -L "$d" ]; then die "$d is a symbolic link: refused"; fi
    mkdir -p "$d"
    if ! testing; then chown "$HUB_USER:$HUB_USER" "$d"; fi
    chmod 0750 "$d"
  done
  mkdir -p "$LIB_DIR" "$(dirname "$BIN")" "$UNIT_DIR" "$LOG_DIR"
  if ! testing; then chown root:root "$LIB_DIR" "$LOG_DIR"; fi
  chmod 0755 "$LIB_DIR"
  chmod 0750 "$LOG_DIR"
}

# BR-14: from the package's deploy/linux/ (the staged copy)
install_units() {
  local here=$1/deploy/linux
  install -m 0755 "$here/pos-hub" "$BIN"
  install -m 0644 "$here/pos-hub.service" "$here/media-posbackup.mount" "$here/media-posbackup.automount" "$UNIT_DIR/"
  # Foundation §5.8: chrony-wait before time-sync.target, 30 s so the wait fits the boot budget
  mkdir -p "$CHRONY_DROPIN_DIR"
  printf '%s\n' '# 10 I-4 / Foundation §5.8: the wait for chrony fits the boot budget' '[Service]' 'TimeoutStartSec=30s' \
    >"$CHRONY_DROPIN_DIR/pos-hub.conf"
  chmod 0644 "$CHRONY_DROPIN_DIR/pos-hub.conf"
  sysd daemon-reload
}

# Foundation §5.8, 10 §7.7 (Linux): UTC BIOS clock, chrony (not systemd-timesyncd), chrony-wait before
# time-sync.target. Checked and reported; a failed check never stops the install (the hub's clock guard A6c / A31
# covers a wrong clock).
clock_checks() {
  if testing; then echo "   (test: clock checks skipped)"; return 0; fi
  if ! command -v chronyc >/dev/null; then
    warn "chrony is not installed: install it (Debian/Ubuntu: apt install chrony), then run: systemctl enable chrony-wait.service"
  elif systemctl cat chrony-wait.service >/dev/null 2>&1; then
    systemctl enable chrony-wait.service >/dev/null 2>&1 || warn "could not enable chrony-wait.service"
    echo "   chrony-wait.service enabled (TimeoutStartSec=30s)"
  else
    warn "chrony is installed but has no chrony-wait.service: time-sync.target does not wait for the clock"
  fi
  if systemctl is-active --quiet systemd-timesyncd 2>/dev/null; then
    warn "systemd-timesyncd is running: use chrony only (systemctl disable --now systemd-timesyncd)"
  fi
  if [ "$(timedatectl show -p LocalRTC --value 2>/dev/null || echo unknown)" = yes ]; then
    warn "the BIOS clock is kept in local time: a Linux hub keeps it in UTC (timedatectl set-local-rtc 0, then check the BIOS time)"
  fi
}

# ---- modes --------------------------------------------------------------------------------------------------

install_mode() {
  local src=$1 opens_at=$2 closes_at=$3 allow_test=$4 seed hours opens closes maint while_open code stamp
  if [ -z "$opens_at" ] || [ -z "$closes_at" ]; then die "a first install needs the opening hours: --opens <H[:MM]> --closes <H[:MM]> (e.g. --opens 12 --closes 3 for 12:00 to 03:00)"; fi
  hours=$(oh_seed "$(oh_flag "$opens_at")" "$(oh_flag "$closes_at")") || die "--opens / --closes take a time of day, H or H:MM from 0 to 24"
  read -r opens closes maint while_open <<<"$hours"
  seed="{\"opening_hours\":{\"opens\":$opens,\"closes\":$closes},\"maintenance_hour\":$maint}"
  preflight
  step "1. package"
  stage_package "$src"
  step "2. user and folders"
  make_user
  if [ -f "$UNIT_DIR/pos-hub.service" ]; then
    echo "   stopping the installed service"
    sysd stop pos-hub.service
  fi
  make_folders
  step "3. launcher, pos-hub command, units"
  install_launcher "$PKG"
  install_units "$PKG"
  step "4. hub build and settings (launcher install --seed, as $HUB_USER)"
  stamp=$(date +%Y%m%d-%H%M%S)
  code=0
  (cd / && as_hub env POS_HUB_HOME="$REAL_HOME_FOR_RUN" POS_HUB_CONFIG="$REAL_CONFIG_FOR_RUN" \
    "$LAUNCHER_DIR/node" "$LAUNCHER_DIR/launcher.mjs" install "$PKG" --seed "$seed" ${allow_test:+--allow-test}) \
    >>"$LOG_DIR/install-$stamp.log" || code=$?
  case $code in
    0) ;;
    2) die "the launcher refused this package (exit 2): see the line above and $LOG_DIR/install-$stamp.log" ;;
    *) die "the launcher could not install this package (exit $code): see $LOG_DIR/install-$stamp.log" ;;
  esac
  printf '   open %02d:00, close %02d:00; nightly backup at %02d:00\n' "$opens" "$closes" "$maint"
  if [ "$while_open" = 1 ]; then warn "the restaurant has no closed hour: the backup runs at 04:00 while it may be open"; fi
  step "5. clock"
  clock_checks
  step "6. start"
  sysd enable media-posbackup.automount pos-hub.service
  sysd start media-posbackup.automount || warn "the POSBACKUP automount did not start: USB backups will fail (systemctl status media-posbackup.automount)"
  sysd start pos-hub.service
  echo "Done. Open http://localhost:$HTTP_PORT/setup on this PC."
}

upgrade_mode() {
  local src=$1 allow_test=$2 stamp ask log lpid code front
  preflight
  step "1. package"
  stage_package "$src"
  step "2. launcher upgrade (questions below)"
  stamp=$(date +%Y%m%d-%H%M%S)
  mkdir -p "$LOG_DIR"
  log=$LOG_DIR/upgrade-$stamp.log
  # I-3 / HA18-2: the ask folder belongs to the hub user (0700), not root
  ask=$HOME_DIR/run/ask-$stamp-$$
  as_hub mkdir -p "$HOME_DIR/run"
  as_hub mkdir -m 0700 "$ask"
  # A6d: run from the package folder (root-owned copy). Log lines (stdout) to the log, lines for the person (stderr)
  # here. Started in the background: an interrupted terminal leaves it to its own rule (60 s without `alive` → the
  # default, or a stop before the next change).
  (cd / && env POS_HUB_HOME="$REAL_HOME_FOR_RUN" POS_HUB_CONFIG="$REAL_CONFIG_FOR_RUN" \
    "$PKG/bin/node" "$PKG/launcher/launcher.mjs" upgrade "$PKG" --ask-dir "$ask" ${allow_test:+--allow-test} \
    >>"$log" </dev/null) &
  lpid=$!
  front=0
  as_hub "$PKG/bin/node" --input-type=module -e "$(ask_js)" -- "$ask" "$lpid" "$log" || front=$?
  code=0
  wait "$lpid" || code=$?
  echo "   log: $log"
  if [ "$code" -ne 0 ] || [ "$front" -ne 0 ]; then exit "$((code != 0 ? code : front))"; fi
}

uninstall_mode() {
  local delete_data=$1 answer
  preflight
  step "1. stop and remove the service"
  if [ -f "$UNIT_DIR/pos-hub.service" ]; then sysd disable --now pos-hub.service || warn "could not stop pos-hub.service"; fi
  if [ -f "$UNIT_DIR/media-posbackup.automount" ]; then
    sysd disable --now media-posbackup.automount || true
    sysd stop media-posbackup.mount || true
  fi
  rm -f "$UNIT_DIR/pos-hub.service" "$UNIT_DIR/media-posbackup.mount" "$UNIT_DIR/media-posbackup.automount" \
    "$CHRONY_DROPIN_DIR/pos-hub.conf"
  rmdir "$CHRONY_DROPIN_DIR" 2>/dev/null || true
  sysd daemon-reload
  step "2. remove the program"
  rm -f "$BIN"
  rm -rf "$LIB_DIR" "$INCOMING"
  if [ "$delete_data" = 1 ]; then
    echo "This deletes ALL restaurant data on this PC: $HOME_DIR (sales, backups on this PC) and $ETC_DIR (settings, keys)."
    echo "Backups on the POSBACKUP stick are not touched. This cannot be undone."
    printf 'Type DELETE to delete it, anything else to keep it: '
    answer=
    read -r answer || true
    if [ "$answer" = DELETE ]; then
      rm -rf "$HOME_DIR" "$ETC_DIR" "$LOG_DIR"
      if ! testing && getent passwd "$HUB_USER" >/dev/null; then userdel "$HUB_USER" || warn "could not remove user $HUB_USER"; fi
      echo "Removed, data deleted."
      return 0
    fi
    echo "Not confirmed: the data is kept."
  fi
  echo "Removed. Kept: $HOME_DIR, $ETC_DIR and user $HUB_USER; running install.sh again uses them."
}

# the terminal front end of the question files (I-3, AD-8), run as the hub user with the package's Node:
# question-<n>.json → shown here → answer-<n>.json { id, value } (temp + rename); `alive` every 5 s; ends at
# result.json, when the launcher has ended without one, or after 60 s without a change of `launcher-alive` (HA18-6)
ask_js() {
  cat <<'JS'
import { closeSync, fsyncSync, openSync, readdirSync, readFileSync, renameSync, statSync, writeSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';

const [dir, pidText, log] = process.argv.slice(1);
const pid = Number(pidText);
const write = (name, body) => {
  const tmp = join(dir, `.${name}.tmp-${process.pid}`);
  const fd = openSync(tmp, 'w', 0o600);
  try { writeSync(fd, JSON.stringify(body)); fsyncSync(fd); } finally { closeSync(fd); }
  renameSync(tmp, join(dir, name));
};
const read = (name) => { try { return JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { return null; } };
const sig = (name) => { try { const s = statSync(join(dir, name)); return `${s.mtimeMs}:${s.size}`; } catch { return null; } };
const launcherAlive = () => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

let beats = 0;
const beat = () => { beats += 1; try { write('alive', { n: beats, at: Date.now() }); } catch {} };
beat();
const alive = setInterval(beat, 5000);

let muted = false;
const out = new Writable({ write(chunk, _enc, done) { if (!muted) process.stdout.write(chunk); done(); } });
const rl = createInterface({ input: process.stdin, output: out, terminal: process.stdin.isTTY === true });
const lines = [];
let waiting = null;
let closed = false;
rl.on('line', (l) => { if (waiting) { const w = waiting; waiting = null; w(l); } else lines.push(l); });
rl.on('close', () => { closed = true; if (waiting) { const w = waiting; waiting = null; w(null); } });
const nextLine = () => lines.length > 0 ? Promise.resolve(lines.shift()) : closed ? Promise.resolve(null) : new Promise((r) => { waiting = r; });

async function answer(q) {
  process.stdout.write(`\n${q.text}\n`);
  const choices = Array.isArray(q.choices) ? q.choices : [];
  for (;;) {
    if (q.type === 'choice') {
      choices.forEach((c, i) => process.stdout.write(`  ${i + 1}) ${c.text}${c.value === q.default ? ' (default)' : ''}\n`));
      process.stdout.write('Your choice (number): ');
    } else if (q.type === 'file') {
      process.stdout.write(`File path${q.default !== undefined ? ` [${q.default}]` : ''}: `);
    } else if (q.type === 'secret') {
      process.stdout.write('(typing is not shown) > ');
    } else {
      process.stdout.write(`${q.default !== undefined ? `[${q.default}] ` : ''}> `);
    }
    muted = q.type === 'secret';
    const line = await nextLine();
    if (muted) { muted = false; process.stdout.write('\n'); }
    if (line === null) return null; // no more input: the launcher's own rule decides (default or stop)
    const text = q.type === 'secret' ? line : line.trim();
    if (text === '' && q.default !== undefined) return q.default;
    if (q.type === 'choice') {
      const i = Number(text);
      const c = Number.isInteger(i) && i >= 1 && i <= choices.length ? choices[i - 1] : choices.find((x) => x.value === text);
      if (c !== undefined) return c.value;
      process.stdout.write('Type one of the numbers.\n');
      continue;
    }
    if (text !== '') return text;
  }
}

const done = new Set();
let lastLauncher = sig('launcher-alive');
let lastChange = performance.now();
let code = 1;
for (;;) {
  const result = read('result.json');
  if (result !== null) {
    process.stdout.write(`\n${result.ok ? 'Done' : 'Not done'}: ${result.text ?? result.outcome ?? ''}\n`);
    code = result.ok ? 0 : 1;
    break;
  }
  const numbers = readdirSync(dir).map((f) => /^question-(\d+)\.json$/.exec(f)).filter(Boolean).map((m) => Number(m[1])).sort((a, b) => a - b);
  const n = numbers.find((k) => !done.has(k));
  if (n !== undefined) {
    const q = read(`question-${n}.json`);
    if (q !== null && typeof q.id === 'string') {
      done.add(n);
      const value = await answer(q);
      if (value !== null) write(`answer-${n}.json`, { id: q.id, value });
      continue;
    }
  }
  const s = sig('launcher-alive');
  if (s !== lastLauncher) { lastLauncher = s; lastChange = performance.now(); }
  if (!launcherAlive()) {
    if (read('result.json') !== null) continue;
    process.stdout.write(`\nThe launcher ended without a result: see ${log}\n`);
    break;
  }
  if (performance.now() - lastChange >= 60000) {
    process.stdout.write('\nThe launcher is not answering: run the installer again.\n');
    break;
  }
  await new Promise((r) => setTimeout(r, 250));
}
clearInterval(alive);
rl.close();
process.exit(code);
JS
}

usage() {
  cat >&2 <<'EOF'
usage: install.sh <package dir> --opens <H[:MM]> --closes <H[:MM]> [--allow-test]   first install / repair
       install.sh <package dir> [--allow-test]                                     upgrade an installed hub
       install.sh --uninstall [--delete-data]                                      remove (data kept unless confirmed)
Opening hours: whole hours or H:MM; a closing time before the opening time closes after midnight (--opens 12 --closes 3).
EOF
  exit 2
}

main() {
  local pkg_src='' opens_at='' closes_at='' allow_test='' uninstall=0 delete_data=0
  while [ $# -gt 0 ]; do
    case $1 in
      --opens) [ $# -ge 2 ] || usage; opens_at=$2; shift 2 ;;
      --closes) [ $# -ge 2 ] || usage; closes_at=$2; shift 2 ;;
      --allow-test) allow_test=1; shift ;;
      --uninstall) uninstall=1; shift ;;
      --delete-data) delete_data=1; shift ;;
      -h | --help) usage ;;
      -*) echo "install.sh: unknown option $1" >&2; usage ;;
      *) [ -z "$pkg_src" ] || usage; pkg_src=$1; shift ;;
    esac
  done
  # the launcher sees the real folders, except in a test root
  if testing; then REAL_HOME_FOR_RUN=$HOME_DIR; REAL_CONFIG_FOR_RUN=$CONFIG; else REAL_HOME_FOR_RUN=$REAL_HOME; REAL_CONFIG_FOR_RUN=$REAL_CONFIG; fi
  if [ "$uninstall" = 1 ]; then
    [ -z "$pkg_src" ] || usage
    uninstall_mode "$delete_data"
  else
    if [ -z "$pkg_src" ] || [ "$delete_data" != 0 ]; then usage; fi
    pkg_src=$(readlink -f "$pkg_src")
    if [ -f "$UNIT_DIR/pos-hub.service" ] && [ -f "$HOME_DIR/app/current.json" ]; then
      if [ -n "$opens_at$closes_at" ]; then warn "an installed hub keeps its opening hours: --opens / --closes ignored"; fi
      upgrade_mode "$pkg_src" "$allow_test"
    else
      install_mode "$pkg_src" "$opens_at" "$closes_at" "$allow_test"
    fi
  fi
  if [ ${#WARNINGS[@]} -gt 0 ]; then
    echo "Check these:" >&2
    printf '  - %s\n' "${WARNINGS[@]}" >&2
  fi
}

if [ "${POS_HUB_INSTALL_LIB:-}" != 1 ]; then main "$@"; fi
