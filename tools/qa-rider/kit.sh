#!/usr/bin/env bash
# The rider app's QA kit: a cloud and a hub of their own, demo people, five rider phones in the browser, a findings board. Everything on
# 127.0.0.1, demo data only, nothing shared with the 08e kit. How QA uses it: docs/plans/12r-loop.md.
#   kit.sh up | down | status | reset [yes]     start (the first time: build and fill), stop, look, throw the data away and begin again
#   kit.sh save <name> | back <name>            keep a copy of all data (hub, cloud, papers) | go back to it; the data of now is kept too
#   kit.sh build [commit]                       put this folder on a commit, build the client, restart hub and cloud with the same data
#   kit.sh rider-app on|off                     the owner's switch for the rider app; the data stays
#   kit.sh hub-stop | hub-start                 the restaurant's computer goes off, and on again
#   kit.sh order [n] [--foods n] [--paid] [--area Valencia] [--name Omar]    new delivery orders, ready to be sent
#   kit.sh evening [seed] [--leave n]           a busy evening by five riders and Usman, checked against its own book; n riders not settled (2)
#   kit.sh wifi off|on <rider>                  his phone in the browser has no signal, or has it again
#   kit.sh lose <rider|counter|counter2|tablet> the hub does the next command, its answer is lost on the way
#   kit.sh move <rider> [minutes] [--mock] [--gap location_off]   his road, as his phone's GPS would send it
#   kit.sh ledger                               who should have what cash, added up from the hub's log by its own rules
#   kit.sh check                                a browser goes through every device: is the kit itself right?
#   kit.sh findings | set <id> <state> [text] | say <text>        the board from the terminal
#   kit.sh sync <docs/plans/12r-findings.md>    the lead's lines into the board, the board into the file's lower part (the fixer, before a push)
set -euo pipefail
cd "$(dirname "$0")"
HERE=$PWD; REPO=$(cd ../.. && pwd)
export POS_RIDER_QA_HOME=${POS_RIDER_QA_HOME:-$HOME/pos-qa-rider}
export TZ=Asia/Karachi HOST=127.0.0.1
H=$POS_RIDER_QA_HOME; RUN=$H/run; LOGS=$H/logs
PG=${POS_RIDER_QA_PG:-postgres://pos:pos@127.0.0.1:5433}
TSX=$REPO/apps/hub/node_modules/.bin/tsx
mkdir -p "$RUN" "$LOGS"; chmod 700 "$H"
die() { echo "STOP: $*" >&2; exit 1; }

# The hub runs from here as in a restaurant: its own exit 3 means "start me again".
if [ "${1:-}" = _hub ]; then
  cd "$REPO/apps/hub"; export POS_HUB_CONFIG=$H/hub/config.json POS_HUB_HOME=$H/hub
  child=''; trap '[ -z "$child" ] || kill -TERM "$child" 2>/dev/null; wait; exit 0' TERM INT
  while :; do c=0; "$TSX" src/main.ts & child=$!; wait "$child" || c=$?; [ "$c" = 3 ] || { echo "the hub ended with $c"; exit "$c"; }; done
fi

alive() { [ -s "$RUN/$1.pid" ] && kill -0 "$(cat "$RUN/$1.pid")" 2>/dev/null; }
launch() { # name, command...: in a group of its own; it goes on when this terminal closes
  local n=$1; shift
  if alive "$n"; then return; fi
  NODE_OPTIONS="--require $HERE/loopback.cjs" setsid nohup "$@" >>"$LOGS/$n.log" 2>&1 </dev/null &
  echo $! >"$RUN/$n.pid"
}
halt() { # name: the whole group, gently first
  local p; [ -s "$RUN/$1.pid" ] || return 0; p=$(cat "$RUN/$1.pid")
  kill -TERM -- "-$p" 2>/dev/null || true
  for _ in $(seq 60); do kill -0 -- "-$p" 2>/dev/null || break; sleep 0.5; done
  kill -KILL -- "-$p" 2>/dev/null || true; rm -f "$RUN/$1.pid"
}
answers() { curl -fsS -m 3 -o /dev/null "$1" 2>/dev/null; }
wait_for() { for _ in $(seq 120); do answers "$2" && return 0; alive "$1" || die "$1 ended; look at $LOGS/$1.log"; sleep 1; done; die "$1 does not answer; look at $LOGS/$1.log"; }

# Demo secrets of a cloud that only this machine can reach.
cloud_env=(DATABASE_URL="$PG/pos_qa_rider" JWT_SECRET=rider-qa-demo-jwt-secret-0123456789abcdef REFRESH_TOKEN_SECRET=rider-qa-demo-refresh-secret-0123456789 PORT=4300 HUB_MIN_VERSION=0.0.0)
start_cloud() { (cd "$REPO/apps/cloud"; launch cloud env "${cloud_env[@]}" "$TSX" src/main.ts); wait_for cloud http://127.0.0.1:4300/v1/health; }
start_hub() { launch hub bash "$HERE/kit.sh" _hub; wait_for hub http://127.0.0.1:3300/health; }
start_front() { launch front node "$HERE/serve.mjs"; wait_for front http://127.0.0.1:7800/ok; }
seed() { (cd "$HERE"; env "${cloud_env[@]}" node seed.mjs "$1"); }
build() { (cd "$REPO"; [ -d node_modules ] || pnpm install --frozen-lockfile; pnpm --filter @pos/client build >"$LOGS/build.log" 2>&1) || die "the client does not build; look at $LOGS/build.log"; }

up() {
  command -v curl >/dev/null || die "curl is missing"
  [ -d "$REPO/node_modules" ] || (cd "$REPO" && pnpm install --frozen-lockfile)
  if [ ! -f "$REPO/apps/client/dist/staff/index.html" ] || [ ! -f "$REPO/apps/client/dist/rider-browser/index.html" ]; then echo "building the client (a few minutes)"; build; fi
  seed database; seed config; start_cloud
  if [ ! -f "$H/state.json" ]; then echo "filling the cloud"; seed cloud; fi
  if ! grep -q '"provisioned"' "$H/hub/config.json"; then start_hub; echo "setting up the hub"; seed provision; sleep 3; start_hub; sleep 2; halt hub; fi     # its first start tells the cloud that it is there; the second fetches the menu at once
  start_hub
  mkdir -p "$H/hub/data/map"; [ -f "$H/city.pmtiles" ] || (cd "$REPO/apps/client" && "$TSX" "$HERE/city.ts" "$H/city.pmtiles")
  [ -f "$H/hub/data/map/city.pmtiles" ] || (cd "$REPO/apps/hub" && POS_HUB_CONFIG="$H/hub/config.json" "$TSX" src/cli.ts map install "$H/city.pmtiles")
  if grep -q '"first_admin"' "$H/state.json"; then echo "pairing the devices, opening the day"; seed hub; fi
  start_front; status
}
status() {
  local n; for n in cloud hub front; do if alive "$n"; then echo "  $n runs"; else echo "  $n is STOPPED"; fi; done
  git -C "$REPO" log -1 --format='  commit %h %s' | cut -c1-110
  if answers http://127.0.0.1:7800/ok; then echo "  the board: http://localhost:7800"; else echo "  the board does not answer"; fi
  [ ! -f "$H/findings.json" ] || node kit.mjs count
}

c=${1:-help}; [ $# = 0 ] || shift
case "$c" in
  up) up ;;
  down) halt front; halt hub; halt cloud; echo "stopped; the data stays" ;;
  status) status ;;
  reset) # the findings stay
    if [ "${1:-}" != yes ]; then read -r -p "All orders, shifts and phones of the rider kit go; the findings stay. Type RESET: " a; [ "$a" = RESET ] || die "nothing was changed"; fi
    halt front; halt hub; halt cloud; seed drop; rm -rf "${H:?}/hub" "$H/paper" "$H/state.json"; up ;;
  save|back)
    n=${1:-}; [[ "$n" =~ ^[a-z0-9]{1,30}$ ]] || die "give it a name of small letters and digits, like: kit.sh $c beforedayclose"; S=$H/saved/$n
    if [ "$c" = save ]; then [ ! -e "$S" ] || die "$n is there already"; else [ -f "$S/state.json" ] || die "there is no copy named $n"; fi
    halt front; halt hub; halt cloud
    if [ "$c" = back ]; then O=$H/saved/now$(date +%m%d%H%M%S); mkdir -p "$O"; for f in hub paper state.json; do [ ! -e "$H/$f" ] || mv "$H/$f" "$O/"; done; seed "keep:$(basename "$O")"; cp -a "$S/." "$H/"; seed "back:$n"; echo "the data of now is kept as $(basename "$O")"
    else mkdir -p "$S"; for f in hub paper state.json; do [ ! -e "$H/$f" ] || cp -a "$H/$f" "$S/"; done; seed "keep:$n"; fi
    start_cloud; start_hub; start_front; status; [ "$c" = save ] && echo "saved as $n: kit.sh back $n goes back to it" || echo "the data is as it was at $n" ;;
  build)
    if [ -n "${1:-}" ]; then [ -z "$(git -C "$REPO" status --porcelain --untracked-files=no)" ] || die "there are changes in $REPO that are not committed"; git -C "$REPO" fetch -q origin; git -C "$REPO" checkout -q --detach "$1"; (cd "$REPO" && pnpm install --frozen-lockfile); fi
    build; halt front; halt hub; halt cloud; start_cloud; start_hub; start_front; status ;;     # the cloud first: it may know a new field the hub sends
  rider-app) seed "riderapp:${1:-}" ;;
  hub-stop) halt hub; echo "the hub is off" ;;
  hub-start) start_hub; echo "the hub is on" ;;
  order|evening|wifi|lose|move|ledger|findings|sync|set|say|count) exec node kit.mjs "$c" "$@" ;;
  check) node check.mjs ;;
  *) sed -n '2,/^set -/p' kit.sh | sed '$d' ;;
esac
