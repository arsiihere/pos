#!/usr/bin/env bash
# QA-only: every printed slip in qa-local/slips/, oldest first, each under a "===== <file>" header, into
# qa-local/slips-all.txt (paste it to the QA agent), then a count per slip type (also at the end of that file). Prints
# the file's path. DEMO DATA only.
set -euo pipefail
QA=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
OUT=$QA/slips-all.txt
: >"$OUT"
if [ -d "$QA/slips" ]; then
  while IFS= read -r f; do
    { echo "===== $f"; cat "$QA/slips/$f"; echo; } >>"$OUT"
  done < <(cd "$QA/slips" && ls -1tr -- *.txt 2>/dev/null || true)
fi
echo "$OUT ($(grep -c '^===== ' "$OUT" || true) slips)"

# count per slip type, from the file names <HHMMSS>-<n>-<type>-<bill>[-USB][-not-printed|-printed-late].txt (kitchen tickets as one
# type, all stations together)
COUNTS=$(cd "$QA/slips" 2>/dev/null && ls -1 -- *.txt 2>/dev/null | sed -E \
  -e 's/^[0-9]{6}-[0-9]{3}-//' -e 's/(-USB)?(-not-printed|-printed-late)?\.txt$//' \
  -e 's/^kitchen-ticket.*/Kitchen ticket/' -e 's/^reprint-ticket.*/Kitchen ticket reprint/' -e 's/^(Day-report-DR-[0-9]+).*/\1/' \
  -e 's/-(TABLE|TOKEN|token|CAR|PARKING|[A-Z]{1,5}[0-9]{3}|[A-Z]{3}-[0-9]|na$).*$//' -e 's/-/ /g' \
  | sort | uniq -c | sort -rn | awk '{n=$1; $1=""; printf "  %-18s %d\n", substr($0,2), n}' || true)
USB=$(find "$QA/slips" -maxdepth 1 -name '*-USB.txt' 2>/dev/null | wc -l)
NOT=$(find "$QA/slips" -maxdepth 1 -name '*-USB-not-printed.txt' 2>/dev/null | wc -l)
LATE=$(find "$QA/slips" -maxdepth 1 -name '*-USB-printed-late.txt' 2>/dev/null | wc -l)
# the fake LAN printers (counter, kitchen): a job the hub could not print, and one that printed after "printer on"
LAN_NOT=$(find "$QA/slips" -maxdepth 1 -name '*-not-printed.txt' ! -name '*-USB-not-printed.txt' 2>/dev/null | wc -l)
LAN_LATE=$(find "$QA/slips" -maxdepth 1 -name '*-printed-late.txt' ! -name '*-USB-printed-late.txt' 2>/dev/null | wc -l)
{
  echo "----- slips per type"
  [ -n "$COUNTS" ] && echo "$COUNTS"
  echo "  (on the USB printer, printed = the printer acknowledged it: $((USB + LATE)) printed ($LATE of them late, after Not printed), $NOT not printed)"
  echo "  (counter / kitchen printers: $LAN_LATE printed late after Not printed, $LAN_NOT still not printed)"
} | tee -a "$OUT"
# QA17 (no paper): the hub's print jobs against the slip files, so a job that never became a text slip shows up
ROOT=$(cd "$QA/.." && pwd)
(cd "$ROOT" && TZ=Asia/Karachi "$ROOT/apps/hub/node_modules/.bin/tsx" "$QA/src/slips-list.ts" 1 | tail -n +3) | tee -a "$OUT"
