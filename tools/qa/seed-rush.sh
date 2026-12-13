#!/usr/bin/env bash
# QA-only, kit-only (UX audit, 2026-12-14): seeds a RUSH for the Pass / manager-phone redesign audit through the hub's
# own commands (qa-local/src/seed-rush.ts: 9 Pass cards incl. a pay-later token, a counter-only token, a 15-line
# family table, a refunded line, a late (not collected) token, a Ready card, a handed-over round still showing; 3
# manager requests waiting (comp, discount, cash drop); 4 wallet payments To verify; a petty cash entry and a return).
# DEMO DATA only. No arguments are passed through to anything: a FIXED allowlist.
#
#   tools/qa/seed-rush.sh           seed onto the RUNNING desk kit; refuses unless the kit day is fresh (no day open)
#   tools/qa/seed-rush.sh --fresh   reset the desk kit to its baseline first (qa.sh fresh: DATA RESET), then seed
#   tools/qa/seed-rush.sh --quiet   reset (DATA RESET), then ONLY open the day + Sana's shift: the quiet Pass (for shots)
#
# The Kit tab's "Seed rush (UX audit)" button runs `qa.sh seed-rush` = the --fresh form.
set -euo pipefail
# TWO KITS: QA_KIT=b (or qa.sh --kit b seed-rush) seeds the audit kit B; default kit A
export QA_KIT=${QA_KIT:-a}
SUF=; [ "$QA_KIT" = b ] && SUF=-b
ROOT=$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)
QA=$ROOT/qa-local
TSX=$ROOT/apps/hub/node_modules/.bin/tsx

case "${1:-}" in
  "") ;;
  --fresh | --quiet) "$QA/qa.sh" fresh ;;
  *) echo "usage: tools/qa/seed-rush.sh [--fresh]" >&2; exit 2 ;;
esac
kit=$(cat "$QA/.state$SUF/kit" 2>/dev/null || echo desk)
[ "$kit" = desk ] || { echo "seed-rush runs on the DESK kit only (the running kit is '$kit'): use --fresh after qa.sh fresh" >&2; exit 1; }
echo "== seed-rush: seeding the UX-audit rush through the hub's commands"
if [ "${1:-}" = --quiet ]; then (cd "$ROOT" && "$TSX" "$QA/src/seed-rush.ts" day); exit 0; fi
(cd "$ROOT" && "$TSX" "$QA/src/seed-rush.ts")
echo '{"scenario":"seed-rush"}' >"$QA/.state$SUF/scenario.json"
