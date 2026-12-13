#!/usr/bin/env bash
# QA-only (QA19): runs ONE qa.sh subcommand for the Control page's Kit tab (http://localhost:3399/kit). The page starts
# this script with fixed arguments (child_process, no shell) in its own session, so `fresh` / `setup` / `restart`, which
# restart the Control page's own process, don't kill the run. One run at a time (flock). Output goes to
# .state/kit-run.out (the page streams it); the end state to .state/kit-run.json; every run is logged to kit-runs.log.
# DEMO DATA only. Never pass it anything typed in a page: the page maps a button to a fixed argument list.
set -uo pipefail
QA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
# TWO KITS: the Kit tab's process runs with QA_KIT (a | b) from qa.sh; each kit has its own state, lock and run log
QA_KIT=${QA_KIT:-a}
SUF=; [ "$QA_KIT" = b ] && SUF=-b
export QA_KIT
STATE=$QA/.state$SUF
mkdir -p "$STATE"
OUT=$STATE/kit-run.out
JSON=$STATE/kit-run.json
LOG=$QA/kit-runs$SUF.log

exec 9>"$STATE/kit-run.lock"
if ! flock -n 9; then
  echo "busy: another kit run is still going" >&2
  exit 75
fi

CMD="$*"
START=$(date +%s.%N)
START_ISO=$(date '+%Y-%m-%d %H:%M:%S')
printf '{"state":"running","command":"%s","started":"%s","pid":%d}\n' "$CMD" "$START_ISO" "$$" >"$JSON"
: >"$OUT"
echo "$START_ISO  start  qa.sh $CMD" >>"$LOG"

# 9>&-: qa.sh must not inherit the lock fd, or the hub / cloud / forwarder it starts (restart, fresh, setup, rush…)
# keep the lock forever and every later Kit run is "busy" (QA20)
"$QA/qa.sh" "$@" >>"$OUT" 2>&1 9>&-
CODE=$?

DUR=$(echo "$(date +%s.%N) - $START" | bc)
printf '{"state":"done","command":"%s","started":"%s","exit":%d,"seconds":%.1f}\n' "$CMD" "$START_ISO" "$CODE" "$DUR" >"$JSON"
printf '%s  end    qa.sh %s  exit %d  %.1f s\n' "$(date '+%Y-%m-%d %H:%M:%S')" "$CMD" "$CODE" "$DUR" >>"$LOG"
exit "$CODE"
