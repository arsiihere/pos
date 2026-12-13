#!/usr/bin/env bash
# QA-only local environment for the cash desk (owner 2026-11-29). DEMO DATA, DEMO PINS — never a real secret.
#
#   qa-local/qa.sh setup              build the baseline once (cloud seed, hub registration, devices, printers)
#   qa-local/qa.sh fresh|ready|rush|dayclose|lowlimit   (lowlimit = rush with the drawer limit at Rs 20,000: cash to safe is easy to reach)
#                                     reset to the baseline, start everything, seed the scenario, print the QA sheet
#   qa-local/qa.sh reset              = fresh
#   qa-local/qa.sh stop               stop hub, cloud, forwarder, slip printer
#   qa-local/qa.sh status | sheet | logs | smoke | prompt   (smoke: PINs, devices, desk lists, a reprint slip; prompt: writes + prints QA-SHEET.md, the QA SHEET only)
#   qa-local/qa.sh restart            restart EVERYTHING the kit runs (cloud, hub, device forwarder, slip printers, sleep block),
#                                     NO reset (same data, same pairings); re-checks the LAN address (re-registers if it
#                                     changed), then prints the health screen (after a power cut: run this)
#   qa-local/qa.sh clock HH:MM | +<n>m | +<n>h | show   the HUB's clock (QA22): forward only, to the next HH:MM (Pakistan time)
#                                     or by n minutes / hours (max 36 h a step); restarts the hub, data kept. Screens follow
#                                     the hub's time. Real time again on the next reset (fresh / setup / rush / dinein / ready).
#   qa-local/qa.sh health             one screen: cloud, hub, forwarder, printers, LAN IP, clock (hub vs machine), sleep
#   qa-local/qa.sh printer off | on [usb | counter | kitchen | all]   simulate the printer(s) unplugged / back, NO reset
#                                     (default all: the USB printer if one was set up, the Counter and the Kitchen printer)
#   qa-local/qa.sh slips [n]          the newest n slips (default 20) as <number> <time> <file>, then the hub's print jobs
#                                     against the slip files (a job with no text slip shows up); full text: dump-slips
#   qa-local/qa.sh inbox [all | remove <n>]   the Kit tab's open questions (all: answered too; remove: drop one)
#   qa-local/qa.sh answer <n> "<text>"        answer question Q<n> (the Kit tab shows it within 10 s)
#   Kit tab: http://localhost:3399/kit (this laptop only): fixed kit buttons, slips, questions (qa-local/src/kit.ts)
#   qa-local/qa.sh hub-stop | hub-start   stop / start ONLY the hub, data kept (QA ATTACK 22: hub down mid-payment)
#   qa-local/qa.sh dinein             DINE-IN: reset to the dine-in baseline (built once from the desk baseline: zones, teams,
#                                     a KDS per station, the Pass tablet, modifiers, weighed fish), seed mid-service, print the sheet
#   qa-local/qa.sh prompt-dinein      writes + prints qa-local/DINEIN-QA-SHEET.md (the dine-in QA sheet, localhost URLs)
#   qa-local/qa.sh drawerlimit <Rs>   change the drawer limit on the RUNNING data, NO reset; waits until the hub has it
#                                     (e.g. drawerlimit 20000; also low = 20,000 / high = 100,000; alias drawer-limit)
#   qa-local/qa.sh daygap <h>         change ONLY day_min_gap_hours on the RUNNING data (QA only, every kit), waits for the hub
#   qa-local/qa.sh blank              BLANK: a restaurant from ZERO (tenant, owner, one branch + registration code only), hub
#                                     left in setup and supervised; the tester sets up the rest in the owner app / hub admin
#   qa-local/qa.sh prompt-blank       writes + prints qa-local/BLANK-QA-SHEET.md (the blank sheet, localhost URLs)
#   qa-local/qa.sh blank-save | blank-load   snapshot / restore the blank-built state (split the round, retry the day)
#   qa-local/qa.sh lan on | off | status      QA25: the hub + device ports from the LOCAL SUBNET only (ufw), or from
#                                     nowhere but this laptop; needs the one-time root helper (tools/qa/lan-firewall.sh)
#   qa-local/qa.sh seed-rush          UX audit (2026-12-14): fresh + the Pass / manager-phone rush (tools/qa/seed-rush.sh)
#   qa-local/qa.sh device connect | status | shot | sleep | wake | wifi-off-60   QA25 (connect: QA26, finds the port itself): the owner's real tablet over wireless adb
#                                     (tools/qa/device.sh; shots in qa-local/slips/device/, kept across resets)
#
# Ports: cloud 4300, hub 3300, devices 3301-3306 + Pass tablet 3311 (dine-in adds 3307-3310, 3312; blank: 3301-3311), control 3399, printers 9301 / 9302.
# Postgres: the pos-pg-test container (port 5433), databases pos_qa, pos_qa_base, pos_qa_dine_base and pos_qa_blank_saved only
# (kit B: the same names with pos_qa_b)
# (never pos_test or pos_manual). Never stops the container.
set -euo pipefail

# TWO KITS (owner 2026-12-14): kit A (default) = the Chrome tester's kit, exactly as before; kit B (`--kit b`, or
# QA_KIT=b) = the audit kit for headless Playwright only: its own cloud + hub + data + Postgres databases (pos_qa_b*),
# every port + 100 (cloud 4400, hub 3400, devices 3401-3425, control / Kit tab 3499, printers 9401 / 9402), its own
# .state-b / slips-b / logs-b, no USB printer. Nothing in kit B touches kit A's data, ports, printers or sessions.
if [ "${1:-}" = --kit ]; then
  case "${2:-}" in a | b) export QA_KIT=$2 ;; *) echo "usage: qa-local/qa.sh [--kit a|b] <command>" >&2; exit 2 ;; esac
  shift 2
fi
export QA_KIT=${QA_KIT:-a}
case "$QA_KIT" in
  a) SUF= OFF=0 DBP=pos_qa ;;
  b) SUF=-b OFF=100 DBP=pos_qa_b; export QA_USB_PRINTER=off ;;
  *) echo "QA_KIT must be a or b" >&2; exit 2 ;;
esac
CLOUD_PORT=$((4300 + OFF)) HUB_PORT=$((3300 + OFF)) CONTROL_PORT=$((3399 + OFF))

QA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(dirname "$QA")
STATE=$QA/.state$SUF
LOGS=$QA/logs$SUF
SLIPS=$QA/slips$SUF
PIDS=$STATE/pids
HUB_DIR=$STATE/hub
BASE_DIR=$STATE/base-hub
DINE_DIR=$STATE/dine
DINE_BASE_DIR=$DINE_DIR/base-hub
BLANK_DIR=$STATE/blank
BLANK_SAVED=$BLANK_DIR/saved
BLANK_ASSETS=$QA/blank-assets
KIT_FILE=$STATE/kit
export POS_HUB_CONFIG=$HUB_DIR/config.json
# the restaurant is in Asia/Karachi (CI runs e2e with TZ=Asia/Karachi): every process the kit starts runs on Lahore time,
# whatever the machine is on (a Codespace is UTC)
export TZ=${QA_TZ:-Asia/Karachi}
TSX_CLOUD=$ROOT/apps/cloud/node_modules/.bin/tsx
TSX_HUB=$ROOT/apps/hub/node_modules/.bin/tsx
QRCODE=$ROOT/apps/hub/node_modules/.bin/qrcode
LAN_IP=${QA_LAN_IP:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')}
export QA_LAN_IP=$LAN_IP

CLOUD_ENV=(DATABASE_URL=postgres://pos:pos@127.0.0.1:5433/$DBP
  JWT_SECRET=qa-local-demo-jwt-secret-0123456789abcdef
  REFRESH_TOKEN_SECRET=qa-local-demo-refresh-secret-0123456789ab
  PORT=$CLOUD_PORT HUB_MIN_VERSION=0.0.0)

# QA25: a reset clears the slips but keeps the real tablet's screenshots (slips/device/)
clear_slips() { mkdir -p "$SLIPS"; find "$SLIPS" -mindepth 1 -maxdepth 1 ! -name device -exec rm -rf {} +; }

say() { printf '\033[1m== %s\033[0m\n' "$*"; }
psql_() { docker exec -i pos-pg-test psql -U pos -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
tsx_() { (cd "$ROOT" && "$TSX_HUB" "$@"); }

ensure_pg() {
  if [ "$(docker inspect -f '{{.State.Running}}' pos-pg-test 2>/dev/null)" != "true" ]; then
    say "starting the pos-pg-test container"
    docker start pos-pg-test >/dev/null
  fi
  for _ in $(seq 1 30); do psql_ -c 'select 1' >/dev/null 2>&1 && return; sleep 1; done
  echo "Postgres (pos-pg-test, port 5433) is not answering" >&2; exit 1
}

# QA22 (QA21 lesson: a merge left the staff / KDS bundles of the old build): the client is rebuilt whenever the app code
# differs from the build's (the commit's tree for apps/client + packages, saved in dist/.qa-build), not only when no
# bundle exists. QA_BUILD=1 forces it. The hub runs from source (tsx), so a restart is its rebuild.
app_tree() { git -C "$ROOT" rev-parse "HEAD:apps/client" "HEAD:packages" 2>/dev/null | tr '\n' ' '; git -C "$ROOT" status --porcelain -- apps/client/src packages | md5sum | cut -c1-8; }
ensure_build() {
  local want; want=$(app_tree)
  if [ ! -f "$ROOT/apps/client/dist/staff/index.html" ] || [ "${QA_BUILD:-0}" = "1" ] || [ "$(sed -n 1p "$ROOT/apps/client/dist/.qa-build" 2>/dev/null)" != "$want" ]; then
    say "building the client (apps/client/dist): the app code changed since the last build"; mkdir -p "$LOGS"
    (cd "$ROOT" && pnpm --filter @pos/client build >"$LOGS/build.log" 2>&1) || { echo "client build FAILED: see $LOGS/build.log" >&2; exit 1; }
    { echo "$want"; echo "commit $(git -C "$ROOT" rev-parse --short HEAD) built $(date '+%Y-%m-%d %H:%M')"; } >"$ROOT/apps/client/dist/.qa-build"
  fi
}

start_bg() { # name, dir, command...
  local name=$1 dir=$2; shift 2
  mkdir -p "$PIDS" "$LOGS"
  (cd "$dir" && exec setsid "$@" >>"$LOGS/$name.log" 2>&1) &
  echo $! >"$PIDS/$name.pid"
}

stop_one() {
  local f=$PIDS/$1.pid
  [ -f "$f" ] || return 0
  local pid; pid=$(cat "$f")
  if kill -0 "$pid" 2>/dev/null; then
    kill -TERM -- "-$pid" 2>/dev/null || kill -TERM "$pid" 2>/dev/null || true
    for _ in $(seq 1 50); do kill -0 "$pid" 2>/dev/null || break; sleep 0.2; done
    kill -KILL -- "-$pid" 2>/dev/null || true
  fi
  rm -f "$f"
}

stop_all() { for n in slips forwarder hub cloud awake; do stop_one "$n"; done; }
alive() { [ -f "$PIDS/$1.pid" ] && kill -0 "$(cat "$PIDS/$1.pid")" 2>/dev/null; }

# QA9 kit fix: a sleeping laptop stops the hub clock (it runs on the monotonic clock, which does not count suspend).
# While the kit runs, an inhibitor lock blocks sleep / suspend (and the lid switch where allowed); stop_all ends it.
keep_awake() {
  stop_one awake
  rm -f "$STATE/awake-how"
  if command -v systemd-inhibit >/dev/null 2>&1; then
    local what
    for what in sleep:idle:handle-lid-switch sleep:idle sleep; do
      start_bg awake "$QA" systemd-inhibit --what="$what" --who="QA kit $QA_KIT" --why="a sleeping laptop stops the hub clock" --mode=block sleep infinity
      sleep 0.7
      if alive awake; then echo "systemd-inhibit --what=$what" >"$STATE/awake-how"; return 0; fi
      stop_one awake
    done
  fi
  printf '\033[1;31mWARNING: could not turn off sleep / suspend on this laptop (no systemd-inhibit, or it was refused).\n' >&2
  printf 'Keep it plugged in, lid open, and turn off automatic suspend in Settings > Power while the kit runs:\n' >&2
  printf 'a sleeping laptop stops the hub clock (every stamp after it is wrong).\033[0m\n' >&2
}

start_cloud() {
  start_bg cloud "$ROOT/apps/cloud" env "${CLOUD_ENV[@]}" "$TSX_CLOUD" src/main.ts
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:$CLOUD_PORT/v1/health" >/dev/null && return; sleep 1; done
  echo "the cloud did not start: see $LOGS/cloud.log" >&2; exit 1
}

hub_status() { curl -s -H "host: localhost:$HUB_PORT" "http://127.0.0.1:$HUB_PORT/health" | sed -n 's/.*"status":"\([a-z_]*\)".*/\1/p'; }
# QA22: the hub process loads src/clock-shift.cjs (the kit's hub clock: qa.sh clock; no setting = real time)
HUB_NODE_OPTIONS="--require $QA/src/clock-shift.cjs${NODE_OPTIONS:+ $NODE_OPTIONS}"
start_hub() { # wanted status: setup | ready
  NODE_OPTIONS=$HUB_NODE_OPTIONS start_bg hub "$ROOT/apps/hub" "$TSX_HUB" src/main.ts
  for _ in $(seq 1 90); do [ "$(hub_status)" = "$1" ] && return; sleep 1; done
  echo "the hub did not reach '$1': see $LOGS/hub.log" >&2; exit 1
}
# BLANK kit only: the hub exits after /setup/provision (systemd restarts it in production), so here a small supervisor
# starts it again ~1 s after it exits and logs one line per restart in hub.log. `hub-stop` (stop_one) kills the whole
# process group, supervisor included: no respawn. Desk / dine-in keep start_hub.
start_hub_blank() {
  NODE_OPTIONS=$HUB_NODE_OPTIONS start_bg hub "$ROOT/apps/hub" bash -c 'while :; do "$0" src/main.ts; code=$?; echo "[qa-kit $(date +%T)] hub exited (code $code): the blank-kit supervisor starts it again"; sleep 1; done' "$TSX_HUB"
  local s
  for _ in $(seq 1 90); do s=$(hub_status || true); [ "$s" = setup ] || [ "$s" = ready ] && return; sleep 1; done
  echo "the hub did not reach setup / ready: see $LOGS/hub.log" >&2; exit 1
}
hub_up() { if [ "$(kit)" = blank ]; then start_hub_blank; else start_hub ready; fi; }

start_sidecars() {
  mkdir -p "$SLIPS"
  start_bg slips "$ROOT" "$TSX_HUB" "$QA/src/slips.ts"
  start_bg forwarder "$ROOT" "$TSX_HUB" "$QA/src/forwarder.ts"
  keep_awake
  sleep 1.5
}

check_ip() {
  local was; was=$(sed -n 's/.*"advertised_host": *"\([^"]*\)".*/\1/p' "$BASE_DIR/config.json" 2>/dev/null || true)
  if [ -n "$was" ] && [ "$was" != "$LAN_IP" ]; then
    echo "The baseline was registered at $was but this machine is now $LAN_IP. Run: qa-local/qa.sh setup" >&2; exit 1
  fi
}

write_hub_config() {
  cat >"$POS_HUB_CONFIG" <<EOF
{
  "cloud_base_url": "http://127.0.0.1:$CLOUD_PORT",
  "http_port": $HUB_PORT,
  "data_dir": "$HUB_DIR/data",
  "backup_dir": "$HUB_DIR/backup",
  "min_client_version": "0.0.0",
  "auth": { "pin_lockout_ms": 120000 }
}
EOF
  chmod 600 "$POS_HUB_CONFIG"
}

demo_qr() { # folder: the three demo wallet QR images (easypaisa / jazzcash / raast)
  "$QRCODE" -o "$1/qa-easypaisa.png" -w 480 -d '#0a7d3b' "QA EASYPAISA" </dev/null >/dev/null
  "$QRCODE" -o "$1/qa-jazzcash.png" -w 480 -d '#b3001b' "QA JAZZCASH" </dev/null >/dev/null
  "$QRCODE" -o "$1/qa-raast.png" -w 480 -d '#0b3d91' "QA RAAST" </dev/null >/dev/null
}

cmd_setup() {
  stop_all
  ensure_pg; ensure_build
  say "fresh databases ${DBP} / ${DBP}_base and hub data"
  psql_ -c "DROP DATABASE IF EXISTS ${DBP} WITH (FORCE)" -c "DROP DATABASE IF EXISTS ${DBP}_base WITH (FORCE)" -c "CREATE DATABASE ${DBP}"
  psql_ -c "DROP DATABASE IF EXISTS ${DBP}_dine_base WITH (FORCE)"
  mkdir -p "$STATE"; echo desk >"$KIT_FILE"
  rm -rf "$HUB_DIR" "$BASE_DIR" "$DINE_DIR" "$STATE/setup.json" "$STATE/setup-part.json" "$STATE/scenario.json" "$STATE/hub-clock.json" "$SLIPS" "$LOGS"
  mkdir -p "$HUB_DIR/data" "$HUB_DIR/backup" "$STATE/qr" "$LOGS"
  say "QR images (demo)"
  demo_qr "$STATE/qr"
  say "cloud on :$CLOUD_PORT (migrations, then the owner API seed)"
  start_cloud
  tsx_ "$QA/src/setup.ts" cloud
  write_hub_config
  say "hub on :$HUB_PORT — registration at $LAN_IP"
  start_hub setup
  tsx_ "$QA/src/setup.ts" register
  # the hub exits after setup (systemd restarts it in production)
  for _ in $(seq 1 30); do kill -0 "$(cat "$PIDS/hub.pid")" 2>/dev/null || break; sleep 0.5; done
  stop_one hub
  start_hub ready
  tsx_ "$QA/src/setup.ts" devices
  say "baseline snapshot"
  stop_all
  psql_ -c "CREATE DATABASE ${DBP}_base TEMPLATE ${DBP}"
  cp -a "$HUB_DIR" "$BASE_DIR"
  say "setup done: run qa-local/qa.sh rush (or fresh / ready / dayclose)"
}

restore() { # [desk | dine] — which baseline (default desk)
  local kit=${1:-desk} db=${DBP}_base dir=$BASE_DIR
  [ "$kit" = dine ] && db=${DBP}_dine_base dir=$DINE_BASE_DIR
  [ -d "$BASE_DIR" ] || { echo "no baseline yet: run qa-local/qa.sh setup" >&2; exit 1; }
  check_ip
  stop_all
  ensure_pg
  psql_ -c "DROP DATABASE IF EXISTS ${DBP} WITH (FORCE)" -c "CREATE DATABASE ${DBP} TEMPLATE $db"
  rm -rf "$HUB_DIR" "$STATE/scenario.json" "$STATE/hub-clock.json"; clear_slips
  cp -a "$dir" "$HUB_DIR"
  echo "$kit" >"$KIT_FILE"
  # a reset starts with every printer on (a USB printer left "unplugged" by qa.sh printer off comes back)
  if [ -f "$STATE/usb-off" ]; then usb_switch on || true; fi
  rm -f "$STATE/printers-off"
  mkdir -p "$SLIPS" "$LOGS"
  : >"$LOGS/hub.log"; : >"$LOGS/cloud.log"; : >"$LOGS/slips.log"; : >"$LOGS/forwarder.log"
}

cmd_scenario() {
  say "reset to the baseline"
  restore
  say "starting cloud, hub, slip printers, device forwarder"
  start_cloud
  start_hub ready
  start_sidecars
  if [ "$1" != "fresh" ]; then
    say "seeding scenario '$1' through the hub's commands"
    tsx_ "$QA/src/scenario.ts" "$1"
  else
    tsx_ "$QA/src/scenario.ts" fresh
  fi
  tsx_ "$QA/src/setup.ts" usb-route
  tsx_ "$QA/src/sheet.ts"
}

# the dine-in baseline: the desk baseline + the dine-in setup (qa-local/src/dine.ts setup), saved once; rebuilt when
# missing (qa.sh setup deletes it) or with QA_DINE_REBUILD=1
build_dine_base() {
  say "building the dine-in baseline from the desk baseline (once)"
  restore desk
  start_cloud
  start_hub ready
  tsx_ "$QA/src/dine.ts" setup
  stop_all
  psql_ -c "DROP DATABASE IF EXISTS ${DBP}_dine_base WITH (FORCE)" -c "CREATE DATABASE ${DBP}_dine_base TEMPLATE ${DBP}"
  rm -rf "$DINE_BASE_DIR"
  cp -a "$HUB_DIR" "$DINE_BASE_DIR"
}

cmd_dinein() {
  if [ ! -d "$DINE_BASE_DIR" ] || [ ! -f "$DINE_DIR/setup.json" ] || [ "${QA_DINE_REBUILD:-0}" = "1" ]; then build_dine_base; fi
  say "reset to the dine-in baseline"
  restore dine
  say "starting cloud, hub, slip printers, device forwarder"
  start_cloud
  start_hub ready
  start_sidecars
  say "seeding the dine-in scenario through the hub's commands"
  tsx_ "$QA/src/dine.ts" seed
  tsx_ "$QA/src/setup.ts" usb-route
  tsx_ "$QA/src/dine.ts" sheet
}

kit() { cat "$KIT_FILE" 2>/dev/null || echo desk; }
setup_file() { case "$(kit)" in dine) echo "$DINE_DIR/setup.json" ;; blank) echo "$BLANK_DIR/blank.json" ;; *) echo "$STATE/setup.json" ;; esac; }

# ------------------------------------------------------------------------------------------------ BLANK kit
# A restaurant from ZERO for a Chrome tester. Only ${DBP} is dropped (${DBP}_base, ${DBP}_dine_base, ${DBP}_blank_saved,
# .state/base-hub, .state/dine and .state/blank/saved are never touched). The tenant + its owner + ONE branch with a
# registration code come from the cloud CLI functions (the owner API has no signup / create-branch, M56); nothing else.
blank_reset_runtime() { # the running hub dir, slips, logs, printer switches (as restore() does)
  if [ -f "$STATE/usb-off" ]; then usb_switch on || true; fi
  rm -f "$STATE/printers-off" "$STATE/scenario.json" "$STATE/hub-clock.json"
  rm -rf "$HUB_DIR"; clear_slips
  mkdir -p "$SLIPS" "$LOGS" "$BLANK_DIR"
  : >"$LOGS/hub.log"; : >"$LOGS/cloud.log"; : >"$LOGS/slips.log"; : >"$LOGS/forwarder.log"
}

cmd_blank() {
  stop_all
  ensure_pg; ensure_build
  say "BLANK: fresh database ${DBP} only (the desk / dine-in baselines and the blank save are kept)"
  psql_ -c "DROP DATABASE IF EXISTS ${DBP} WITH (FORCE)" -c "CREATE DATABASE ${DBP}"
  echo blank >"$KIT_FILE"
  blank_reset_runtime
  rm -f "$BLANK_DIR/blank.json"
  mkdir -p "$HUB_DIR/data" "$HUB_DIR/backup" "$BLANK_ASSETS"
  say "demo QR images for the owner app's upload: $BLANK_ASSETS"
  demo_qr "$BLANK_ASSETS"
  say "cloud on :$CLOUD_PORT (migrations), then the tenant, its owner and one branch + registration code (cloud CLI)"
  start_cloud
  tsx_ "$QA/src/blank.ts" seed
  write_hub_config
  say "hub on :$HUB_PORT in setup (not provisioned; supervised: it comes back by itself after provisioning)"
  start_hub_blank
  say "device ports 3301-3311, control :3399, fake printers :9301 / :9302 (not added to the hub)"
  start_sidecars
  tsx_ "$QA/src/blank.ts" sheet
}

cmd_blank_save() {
  [ "$(kit)" = blank ] && [ -f "$BLANK_DIR/blank.json" ] || { echo "the running data is not the blank kit: run qa-local/qa.sh blank first" >&2; exit 1; }
  say "blank-save: stopping everything (a consistent copy), then saving ${DBP} -> ${DBP}_blank_saved and the hub data"
  stop_all
  ensure_pg
  psql_ -c "DROP DATABASE IF EXISTS ${DBP}_blank_saved WITH (FORCE)" -c "CREATE DATABASE ${DBP}_blank_saved TEMPLATE ${DBP}"
  rm -rf "$BLANK_SAVED"
  mkdir -p "$BLANK_SAVED"
  cp -a "$HUB_DIR" "$BLANK_SAVED/hub"
  cp -a "$BLANK_DIR/blank.json" "$BLANK_SAVED/blank.json"
  if [ -d "$SLIPS" ]; then cp -a "$SLIPS" "$BLANK_SAVED/slips"; fi
  date '+%F %T' >"$BLANK_SAVED/saved-at"
  say "starting everything again (same data)"
  start_cloud
  start_hub_blank
  start_sidecars
  echo "blank state saved ($(cat "$BLANK_SAVED/saved-at")): qa-local/qa.sh blank-load returns to it"
}

cmd_blank_load() {
  [ -f "$BLANK_SAVED/blank.json" ] && [ -d "$BLANK_SAVED/hub" ] || { echo "no blank save yet: run qa-local/qa.sh blank-save" >&2; exit 1; }
  # as restore() does: the saved hub and the printers added in hub admin point at the LAN address of the save
  local was adv
  was=$(sed -n 's/.*"lan_ip": *"\([^"]*\)".*/\1/p' "$BLANK_SAVED/blank.json" | head -1)
  adv=$(sed -n 's/.*"advertised_host": *"\([^"]*\)".*/\1/p' "$BLANK_SAVED/hub/config.json" 2>/dev/null || true)
  for a in "$was" "$adv"; do
    if [ -n "$a" ] && [ "$a" != "$LAN_IP" ]; then
      echo "The blank save was made at $a but this machine is now $LAN_IP (the hub and the printers added in hub admin point at $a). Start again: qa-local/qa.sh blank" >&2; exit 1
    fi
  done
  say "blank-load: back to the blank save of $(cat "$BLANK_SAVED/saved-at" 2>/dev/null || echo '?')"
  stop_all
  ensure_pg
  psql_ -c "DROP DATABASE IF EXISTS ${DBP} WITH (FORCE)" -c "CREATE DATABASE ${DBP} TEMPLATE ${DBP}_blank_saved"
  echo blank >"$KIT_FILE"
  blank_reset_runtime
  cp -a "$BLANK_SAVED/hub" "$HUB_DIR"
  cp -a "$BLANK_SAVED/blank.json" "$BLANK_DIR/blank.json"
  if [ -d "$BLANK_SAVED/slips" ]; then clear_slips; cp -a "$BLANK_SAVED/slips/." "$SLIPS/"; fi
  say "starting cloud, hub (supervised), slip printers, device forwarder"
  start_cloud
  start_hub_blank
  start_sidecars
  tsx_ "$QA/src/blank.ts" sheet
}
registered_ip() { sed -n 's/.*"lan_ip": *"\([^"]*\)".*/\1/p' "$(setup_file)" 2>/dev/null | head -1; }

# QA9 kit fix (03c v1.0.21 "Kit"): after a power cut `restart` used to start only the hub — the slip printers and the
# forwarder stayed down (kitchen tickets: connect refused) and a new LAN address was never noticed. Now: stop everything,
# re-check the LAN address, start everything, print the health screen. Data kept: nothing is reset.
cmd_restart() {
  [ -f "$POS_HUB_CONFIG" ] && [ -f "$(setup_file)" ] || { echo "nothing to restart yet: run qa-local/qa.sh rush (or setup)" >&2; exit 1; }
  say "restart: stopping everything the kit runs (data kept, nothing reset)"
  stop_all
  ensure_pg; ensure_build
  local was relan=0; was=$(registered_ip)
  if [ -n "$was" ] && [ "$was" != "$LAN_IP" ] && [ "$(kit)" = blank ]; then
    # blank kit: the kit registered nothing (the tester did): only the hub's own address, if it is provisioned
    say "the LAN address changed: $was -> $LAN_IP"
    if grep -q '"advertised_host"' "$POS_HUB_CONFIG"; then
      node -e 'const f=process.argv[1],c=JSON.parse(require("fs").readFileSync(f,"utf8"));c.advertised_host=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$POS_HUB_CONFIG" "$LAN_IP"
    fi
    node -e 'const f=process.argv[1],c=JSON.parse(require("fs").readFileSync(f,"utf8"));c.lan_ip=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$(setup_file)" "$LAN_IP"
    printf '\033[1;31mWARNING: printers you added in hub admin still point at %s: change them to %s in hub admin.\033[0m\n' "$was" "$LAN_IP" >&2
  elif [ -n "$was" ] && [ "$was" != "$LAN_IP" ]; then
    say "the LAN address changed: $was -> $LAN_IP (re-registering the hub address and the printers)"
    node -e 'const f=process.argv[1],c=JSON.parse(require("fs").readFileSync(f,"utf8"));c.advertised_host=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$POS_HUB_CONFIG" "$LAN_IP"
    relan=1
  else
    echo "LAN address unchanged: $LAN_IP"
  fi
  say "starting cloud, hub, slip printers, device forwarder, sleep block"
  start_cloud
  hub_up
  if [ "$relan" = 1 ] && ! tsx_ "$QA/src/setup.ts" relan "$LAN_IP"; then
    printf '\033[1;31mWARNING: re-registering at %s failed (see above): the printers still point at %s. Run qa-local/qa.sh restart again.\033[0m\n' "$LAN_IP" "$was" >&2
  fi
  start_sidecars
  sleep 1
  say "health after the restart"
  tsx_ "$QA/src/health.ts" || true
}

# `printer off | on` for the real USB printer: unplug / plug back in software (the USB device's sysfs `authorized`
# switch: the kernel drops /dev/usb/lpN exactly as on an unplug). Needs root: sudo asks once on a terminal.
as_root() {
  if [ "$(id -u)" = 0 ]; then "$@"; elif [ -t 0 ]; then sudo "$@"; else sudo -n "$@"; fi
}
usb_switch() { # off | on
  local dev=${QA_USB_PRINTER:-/dev/usb/lp0} sys
  if [ "$1" = off ]; then
    [ -f "$STATE/usb-off" ] && { echo "USB thermal: already off"; return 0; }
    [ -e "$dev" ] || { echo "USB thermal: $dev is not connected (already like unplugged; every bill ends -USB-not-printed)"; return 0; }
    sys=$(readlink -f "/sys/class/usbmisc/$(basename "$dev")/device" 2>/dev/null || true)
    sys=$(dirname "$sys")
    if [ ! -f "$sys/authorized" ] || ! as_root sh -c "echo 0 > '$sys/authorized'"; then
      echo "USB thermal: could not unplug it in software (needs root). Run: echo 0 | sudo tee $sys/authorized   (or pull its cable)" >&2
      return 1
    fi
    echo "$sys" >"$STATE/usb-off"
    for _ in $(seq 1 20); do [ -e "$dev" ] || break; sleep 0.25; done
    echo "USB thermal: OFF (unplugged: $dev is gone)"
  else
    [ -f "$STATE/usb-off" ] || { [ -e "$dev" ] && echo "USB thermal: on" || echo "USB thermal: $dev is not connected: plug it in"; return 0; }
    sys=$(cat "$STATE/usb-off")
    if ! as_root sh -c "echo 1 > '$sys/authorized'"; then
      echo "USB thermal: could not plug it back in software. Run: echo 1 | sudo tee $sys/authorized   (or re-plug its cable)" >&2
      return 1
    fi
    rm -f "$STATE/usb-off"
    for _ in $(seq 1 40); do [ -e "$dev" ] && break; sleep 0.25; done
    [ -e "$dev" ] && echo "USB thermal: ON ($dev is back; the hub prints what is waiting)" || echo "USB thermal: switched on, $dev not back yet"
  fi
}
cmd_printer() { # off | on [usb | counter | kitchen | all]
  local act=${1:-} which=${2:-all} t list=()
  case "$act" in off | on) ;; *) echo "usage: qa-local/qa.sh printer off | on [usb | counter | kitchen | all]" >&2; exit 1 ;; esac
  local has_usb=0; grep -q '"usb": *"PR_' "$(setup_file)" 2>/dev/null && has_usb=1
  case "$which" in
    all) [ "$has_usb" = 1 ] && list+=(usb); list+=(counter kitchen) ;;
    usb) [ "$has_usb" = 1 ] || { echo "no USB thermal printer was set up (bills go to the Counter printer): try qa.sh printer $act counter" >&2; exit 1; }; list=(usb) ;;
    counter | kitchen) list=("$which") ;;
    *) echo "usage: qa-local/qa.sh printer off | on [usb | counter | kitchen | all]" >&2; exit 1 ;;
  esac
  mkdir -p "$STATE"; touch "$STATE/printers-off"
  for t in "${list[@]}"; do
    if [ "$t" = usb ]; then usb_switch "$act" || true; continue; fi
    grep -vx "$t" "$STATE/printers-off" >"$STATE/printers-off.tmp" || true
    [ "$act" = off ] && echo "$t" >>"$STATE/printers-off.tmp"
    mv "$STATE/printers-off.tmp" "$STATE/printers-off"
    if [ "$act" = off ]; then echo "${t^} printer: OFF (switched off: the hub's connect is refused; its jobs wait and show Not printed)"; else echo "${t^} printer: ON (the hub prints what is waiting on its next try)"; fi
  done
  alive slips || echo "note: the slip printers are not running (qa.sh restart starts them)" >&2
  sleep 1
}

# QA25: LAN access (ufw) through the root helper installed once from tools/qa/lan-firewall.sh; sudo -n never asks
cmd_lan() { # on | off | status
  case "$1" in on | off | status) ;; *) echo "usage: qa-local/qa.sh lan on | off | status" >&2; exit 1 ;; esac
  if [ ! -x /usr/local/sbin/qa-kit-lan ] || ! sudo -n -l /usr/local/sbin/qa-kit-lan "$1" >/dev/null 2>&1; then
    echo "LAN switch not installed: the owner runs once (see tools/qa/lan-firewall.sh):" >&2
    sed -n '/^# Install once/,/^# Then/p' "$ROOT/tools/qa/lan-firewall.sh" | sed -e '$d' -e 's/^# \{0,1\}/  /' >&2
    exit 1
  fi
  sudo -n /usr/local/sbin/qa-kit-lan "$1"
  [ "$1" = status ] || echo "devices on the network open http://$LAN_IP:3303/qa/device (Tablet 1), the hub http://$LAN_IP:3300"
}

# QA25: the real tablet (fixed subcommands only; tools/qa/device.sh has the rest for the operator)
cmd_device() {
  case "$1" in
    connect | status | shot | sleep | wake) "$ROOT/tools/qa/device.sh" "$1" ;;
    wifi-off-60) "$ROOT/tools/qa/device.sh" wifi off 60 ;;
    *) echo "usage: qa-local/qa.sh device connect | status | shot | sleep | wake | wifi-off-60" >&2; exit 1 ;;
  esac
}

cmd_status() {
  for n in cloud hub forwarder slips awake; do
    if [ -f "$PIDS/$n.pid" ] && kill -0 "$(cat "$PIDS/$n.pid")" 2>/dev/null; then echo "$n: running"; else echo "$n: stopped"; fi
  done
  echo "hub health: $(hub_status)"
}

case "${1:-}" in
  setup) cmd_setup ;;
  fresh | ready | rush | dayclose) cmd_scenario "$1" ;;
  lowlimit) cmd_scenario rush && tsx_ "$QA/src/setup.ts" drawer-limit 20000 ;;
  reset) cmd_scenario fresh ;;
  stop) stop_all; echo "stopped (Postgres keeps running)" ;;
  status) cmd_status ;;
  sheet) if [ "$(kit)" = blank ]; then tsx_ "$QA/src/blank.ts" sheet "${2:-localhost}"; elif [ "$(kit)" = dine ]; then tsx_ "$QA/src/dine.ts" sheet "${2:-}"; else tsx_ "$QA/src/sheet.ts" ${2:-}; fi ;;
  dinein) [ "$QA_KIT" = a ] || { echo 'dinein: kit A only (kit B is the desk audit kit)' >&2; exit 1; }; cmd_dinein ;;
  prompt-dinein) [ "$(kit)" = dine ] || { echo "the running data is not the dine-in scenario: run qa-local/qa.sh dinein first" >&2; exit 1; }; tsx_ "$QA/src/dine.ts" prompt ;;
  hub-stop) stop_one hub; echo "hub stopped (cloud, forwarder, printers keep running; data kept)" ;;
  hub-start) if [ "$(kit)" = blank ]; then start_hub_blank; echo "hub started: $(hub_status), supervised (same data)"; else start_hub ready; echo "hub started: ready (same data)"; fi ;;
  restart) cmd_restart ;;
  clock) case "${2:-show}" in
      show) tsx_ "$QA/src/hubclock.ts" show ;;
      *) tsx_ "$QA/src/hubclock.ts" "$2" && stop_one hub && if [ "$(kit)" = blank ]; then start_hub_blank; else start_hub ready; fi && tsx_ "$QA/src/hubclock.ts" show ;;
    esac ;;
  health) tsx_ "$QA/src/health.ts" ;;
  printer | printers) cmd_printer "${2:-}" "${3:-}" ;;
  dump-slips) "$QA/dump-slips.sh" ;;
  slips) tsx_ "$QA/src/slips-list.ts" "${2:-20}" ;;
  inbox) tsx_ "$QA/src/inbox.ts" "${2:-open}" "${3:-}" ;;
  answer) tsx_ "$QA/src/inbox.ts" answer "${2:?usage: qa.sh answer <n> \"<text>\"}" "${3:?usage: qa.sh answer <n> \"<text>\"}" ;;
  smoke) if [ "$(kit)" = blank ]; then echo "smoke checks the seeded desk data: the blank kit has none (run qa-local/qa.sh rush, then smoke)" >&2; exit 1; fi; tsx_ "$QA/src/smoke.ts" ;;
  prompt) [ "$(kit)" != blank ] || { echo "the running data is the blank kit: use qa-local/qa.sh prompt-blank" >&2; exit 1; }; tsx_ "$QA/src/prompt.ts" >/dev/null && cat "$QA/QA-SHEET.md" ;;
  logs) tail -n 40 "$LOGS"/*.log ;;
  drawerlimit | drawer-limit) tsx_ "$QA/src/setup.ts" drawer-limit "${2:?usage: qa.sh drawerlimit <Rs> (e.g. 20000) | low | high}" ;;
  daygap | day-gap) tsx_ "$QA/src/blank.ts" daygap "${2:?usage: qa.sh daygap <whole hours> (e.g. 0)}" ;;
  blank) cmd_blank ;;
  prompt-blank) [ "$(kit)" = blank ] || { echo "the running data is not the blank kit: run qa-local/qa.sh blank first" >&2; exit 1; }; tsx_ "$QA/src/blank.ts" prompt ;;
  blank-save) cmd_blank_save ;;
  blank-load) cmd_blank_load ;;
  lan) [ "$QA_KIT" = a ] || { echo 'lan: kit A only' >&2; exit 1; }; cmd_lan "${2:-status}" ;;
  device) [ "$QA_KIT" = a ] || { echo 'device (the real tablet): kit A only' >&2; exit 1; }; cmd_device "${2:-status}" ;;
  seed-rush) "$ROOT/tools/qa/seed-rush.sh" --fresh ;;
  *) sed -n '2,30p' "$0"; exit 1 ;;
esac
