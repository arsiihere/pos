#!/usr/bin/env bash
# QA-only: every printed slip in qa-local/slips/, oldest first, each under a "===== <file>" header, into
# qa-local/slips-all.txt (paste it to the QA agent). Prints the file's path. DEMO DATA only.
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
