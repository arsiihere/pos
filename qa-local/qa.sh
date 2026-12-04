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
#   qa-local/qa.sh health             one screen: cloud, hub, forwarder, printers, LAN IP, clock (hub vs machine), sleep
#   qa-local/qa.sh printer off | on [usb | counter | kitchen | all]   simulate the printer(s) unplugged / back, NO reset
#                                     (default all: the USB printer if one was set up, the Counter and the Kitchen printer)
#   qa-local/qa.sh hub-stop | hub-start   stop / start ONLY the hub, data kept (QA ATTACK 22: hub down mid-payment)
#   qa-local/qa.sh dinein             DINE-IN: reset to the dine-in baseline (built once from the desk baseline: zones, teams,
#                                     a KDS per station, the Pass tablet, modifiers, weighed fish), seed mid-service, print the sheet
#   qa-local/qa.sh prompt-dinein      writes + prints qa-local/DINEIN-QA-SHEET.md (the dine-in QA sheet, localhost URLs)
#   qa-local/qa.sh drawerlimit <Rs>   change the drawer limit on the RUNNING data, NO reset; waits until the hub has it
#                                     (e.g. drawerlimit 20000; also low = 20,000 / high = 100,000; alias drawer-limit)
#
# Ports: cloud 4300, hub 3300, devices 3301-3306 (dine-in adds 3307-3311), control 3399, printers 9301 / 9302. Postgres: the pos-pg-test container
# (port 5433), databases pos_qa and pos_qa_base only (never pos_test or pos_manual). Never stops the container.
set -euo pipefail

QA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
ROOT=$(dirname "$QA")
STATE=$QA/.state
LOGS=$QA/logs
SLIPS=$QA/slips
PIDS=$STATE/pids
HUB_DIR=$STATE/hub
BASE_DIR=$STATE/base-hub
DINE_DIR=$STATE/dine
DINE_BASE_DIR=$DINE_DIR/base-hub
KIT_FILE=$STATE/kit
export POS_HUB_CONFIG=$HUB_DIR/config.json
TSX_CLOUD=$ROOT/apps/cloud/node_modules/.bin/tsx
TSX_HUB=$ROOT/apps/hub/node_modules/.bin/tsx
QRCODE=$ROOT/apps/hub/node_modules/.bin/qrcode
LAN_IP=${QA_LAN_IP:-$(ip -4 route get 1.1.1.1 | awk '{for(i=1;i<=NF;i++) if($i=="src"){print $(i+1); exit}}')}
export QA_LAN_IP=$LAN_IP

CLOUD_ENV=(DATABASE_URL=postgres://pos:pos@127.0.0.1:5433/pos_qa
  JWT_SECRET=qa-local-demo-jwt-secret-0123456789abcdef
  REFRESH_TOKEN_SECRET=qa-local-demo-refresh-secret-0123456789ab
  PORT=4300 HUB_MIN_VERSION=0.0.0)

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

ensure_build() {
  if [ ! -f "$ROOT/apps/client/dist/staff/index.html" ] || [ "${QA_BUILD:-0}" = "1" ]; then
    say "building the client (apps/client/dist)"
    (cd "$ROOT" && pnpm --filter @pos/client build >"$LOGS/build.log" 2>&1)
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
      start_bg awake "$QA" systemd-inhibit --what="$what" --who="QA kit" --why="a sleeping laptop stops the hub clock" --mode=block sleep infinity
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
  for _ in $(seq 1 60); do curl -sf "http://127.0.0.1:4300/v1/health" >/dev/null && return; sleep 1; done
  echo "the cloud did not start: see $LOGS/cloud.log" >&2; exit 1
}

hub_status() { curl -s -H "host: localhost:3300" "http://127.0.0.1:3300/health" | sed -n 's/.*"status":"\([a-z_]*\)".*/\1/p'; }
start_hub() { # wanted status: setup | ready
  start_bg hub "$ROOT/apps/hub" "$TSX_HUB" src/main.ts
  for _ in $(seq 1 90); do [ "$(hub_status)" = "$1" ] && return; sleep 1; done
  echo "the hub did not reach '$1': see $LOGS/hub.log" >&2; exit 1
}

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

cmd_setup() {
  stop_all
  ensure_pg; ensure_build
  say "fresh databases pos_qa / pos_qa_base and hub data"
  psql_ -c "DROP DATABASE IF EXISTS pos_qa WITH (FORCE)" -c "DROP DATABASE IF EXISTS pos_qa_base WITH (FORCE)" -c "CREATE DATABASE pos_qa"
  psql_ -c "DROP DATABASE IF EXISTS pos_qa_dine_base WITH (FORCE)"
  echo desk >"$KIT_FILE"
  rm -rf "$HUB_DIR" "$BASE_DIR" "$DINE_DIR" "$STATE/setup.json" "$STATE/setup-part.json" "$STATE/scenario.json" "$SLIPS" "$LOGS"
  mkdir -p "$HUB_DIR/data" "$HUB_DIR/backup" "$STATE/qr" "$LOGS"
  say "QR images (demo)"
  "$QRCODE" -o "$STATE/qr/qa-easypaisa.png" -w 480 -d '#0a7d3b' "QA EASYPAISA" </dev/null >/dev/null
  "$QRCODE" -o "$STATE/qr/qa-jazzcash.png" -w 480 -d '#b3001b' "QA JAZZCASH" </dev/null >/dev/null
  "$QRCODE" -o "$STATE/qr/qa-raast.png" -w 480 -d '#0b3d91' "QA RAAST" </dev/null >/dev/null
  say "cloud on :4300 (migrations, then the owner API seed)"
  start_cloud
  tsx_ "$QA/src/setup.ts" cloud
  cat >"$POS_HUB_CONFIG" <<EOF
{
  "cloud_base_url": "http://127.0.0.1:4300",
  "http_port": 3300,
  "data_dir": "$HUB_DIR/data",
  "backup_dir": "$HUB_DIR/backup",
  "min_client_version": "0.0.0",
  "auth": { "pin_lockout_ms": 120000 }
}
EOF
  chmod 600 "$POS_HUB_CONFIG"
  say "hub on :3300 — registration at $LAN_IP"
  start_hub setup
  tsx_ "$QA/src/setup.ts" register
  # the hub exits after setup (systemd restarts it in production)
  for _ in $(seq 1 30); do kill -0 "$(cat "$PIDS/hub.pid")" 2>/dev/null || break; sleep 0.5; done
  stop_one hub
  start_hub ready
  tsx_ "$QA/src/setup.ts" devices
  say "baseline snapshot"
  stop_all
  psql_ -c "CREATE DATABASE pos_qa_base TEMPLATE pos_qa"
  cp -a "$HUB_DIR" "$BASE_DIR"
  say "setup done: run qa-local/qa.sh rush (or fresh / ready / dayclose)"
}

restore() { # [desk | dine] — which baseline (default desk)
  local kit=${1:-desk} db=pos_qa_base dir=$BASE_DIR
  [ "$kit" = dine ] && db=pos_qa_dine_base dir=$DINE_BASE_DIR
  [ -d "$BASE_DIR" ] || { echo "no baseline yet: run qa-local/qa.sh setup" >&2; exit 1; }
  check_ip
  stop_all
  ensure_pg
  psql_ -c "DROP DATABASE IF EXISTS pos_qa WITH (FORCE)" -c "CREATE DATABASE pos_qa TEMPLATE $db"
  rm -rf "$HUB_DIR" "$SLIPS" "$STATE/scenario.json"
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
  psql_ -c "DROP DATABASE IF EXISTS pos_qa_dine_base WITH (FORCE)" -c "CREATE DATABASE pos_qa_dine_base TEMPLATE pos_qa"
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
setup_file() { if [ "$(kit)" = dine ]; then echo "$DINE_DIR/setup.json"; else echo "$STATE/setup.json"; fi; }
registered_ip() { sed -n 's/.*"lan_ip": *"\([^"]*\)".*/\1/p' "$(setup_file)" 2>/dev/null | head -1; }

# QA9 kit fix (03c v1.0.21 "Kit"): after a power cut `restart` used to start only the hub — the slip printers and the
# forwarder stayed down (kitchen tickets: connect refused) and a new LAN address was never noticed. Now: stop everything,
# re-check the LAN address, start everything, print the health screen. Data kept: nothing is reset.
cmd_restart() {
  [ -f "$POS_HUB_CONFIG" ] && [ -f "$(setup_file)" ] || { echo "nothing to restart yet: run qa-local/qa.sh rush (or setup)" >&2; exit 1; }
  say "restart: stopping everything the kit runs (data kept, nothing reset)"
  stop_all
  ensure_pg
  local was relan=0; was=$(registered_ip)
  if [ -n "$was" ] && [ "$was" != "$LAN_IP" ]; then
    say "the LAN address changed: $was -> $LAN_IP (re-registering the hub address and the printers)"
    node -e 'const f=process.argv[1],c=JSON.parse(require("fs").readFileSync(f,"utf8"));c.advertised_host=process.argv[2];require("fs").writeFileSync(f,JSON.stringify(c,null,2)+"\n")' "$POS_HUB_CONFIG" "$LAN_IP"
    relan=1
  else
    echo "LAN address unchanged: $LAN_IP"
  fi
  say "starting cloud, hub, slip printers, device forwarder, sleep block"
  start_cloud
  start_hub ready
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
  sheet) if [ "$(kit)" = dine ]; then tsx_ "$QA/src/dine.ts" sheet "${2:-}"; else tsx_ "$QA/src/sheet.ts" ${2:-}; fi ;;
  dinein) cmd_dinein ;;
  prompt-dinein) [ "$(kit)" = dine ] || { echo "the running data is not the dine-in scenario: run qa-local/qa.sh dinein first" >&2; exit 1; }; tsx_ "$QA/src/dine.ts" prompt ;;
  hub-stop) stop_one hub; echo "hub stopped (cloud, forwarder, printers keep running; data kept)" ;;
  hub-start) start_hub ready; echo "hub started: ready (same data)" ;;
  restart) cmd_restart ;;
  health) tsx_ "$QA/src/health.ts" ;;
  printer | printers) cmd_printer "${2:-}" "${3:-}" ;;
  dump-slips) "$QA/dump-slips.sh" ;;
  smoke) tsx_ "$QA/src/smoke.ts" ;;
  prompt) tsx_ "$QA/src/prompt.ts" >/dev/null && cat "$QA/QA-SHEET.md" ;;
  logs) tail -n 40 "$LOGS"/*.log ;;
  drawerlimit | drawer-limit) tsx_ "$QA/src/setup.ts" drawer-limit "${2:?usage: qa.sh drawerlimit <Rs> (e.g. 20000) | low | high}" ;;
  *) sed -n '2,24p' "$0"; exit 1 ;;
esac
