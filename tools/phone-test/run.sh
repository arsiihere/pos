#!/usr/bin/env bash
# 02q plan task 4: the guest's page on a real Android and a real iPhone, ten minutes, on one Wi-Fi with a laptop.
#   curl -fsSL https://raw.githubusercontent.com/arsiihere/pos/qr/02q-phase-2/tools/phone-test/run.sh | bash
# It keeps to its own folder (~/pos-phone-test), its own Node and an invented menu in the memory; nothing of another
# checkout, no database, no cloud. Ctrl+C ends it. To remove it: rm -rf ~/pos-phone-test
set -euo pipefail
BRANCH=${POS_BRANCH:-qr/02q-phase-2}
DIR=${POS_PHONE_DIR:-$HOME/pos-phone-test}
NODE=22.22.2

say() { printf '\n== %s\n' "$*"; }
[ "$(uname -s)-$(uname -m)" = Linux-x86_64 ] || { echo "STOP: this needs a Linux laptop (x86)."; exit 1; }
for c in git curl tar sha256sum; do command -v $c >/dev/null || { echo "STOP: $c is missing."; exit 1; }; done
mkdir -p "$DIR"; cd "$DIR"

if [ ! -x node/bin/node ]; then
  say "Node (once)"
  f=node-v$NODE-linux-x64.tar.gz
  curl -fsSLO "https://nodejs.org/dist/v$NODE/$f"; curl -fsSL -o sums "https://nodejs.org/dist/v$NODE/SHASUMS256.txt"
  grep " $f\$" sums | sha256sum -c - >/dev/null; rm -rf node.new; mkdir node.new
  tar -xzf "$f" -C node.new --strip-components=1; rm -rf node; mv node.new node; rm -f "$f" sums
fi
export PATH="$DIR/node/bin:$PATH"

say "The code"
if [ -d repo/.git ]; then git -C repo fetch -q --depth 1 origin "$BRANCH" && git -C repo checkout -q --detach FETCH_HEAD
else rm -rf repo; git clone -q --depth 1 -b "$BRANCH" https://github.com/arsiihere/pos.git repo; fi
cd repo
pnpm="$DIR/node/bin/pnpm"; want=$(node -p "require('./package.json').packageManager.split('@')[1]")
[ -x "$pnpm" ] && [ "$("$pnpm" -v 2>/dev/null)" = "$want" ] || npm install -g --silent --prefix "$DIR/node" "pnpm@$want"

say "Its parts (the first time 2 to 5 minutes)"
pnpm install --frozen-lockfile --reporter=append-only | tail -1
(cd apps/client && pnpm exec vite build --mode guest >/dev/null)

say "Starting"
cd apps/hub && exec "$DIR/node/bin/node" --import tsx test/demo/phone-test.ts
