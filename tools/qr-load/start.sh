#!/bin/sh
# Table QR load test (docs/runbooks/qr-load.md)
here=$(cd "$(dirname "$0")" && pwd)
exec "$here/bin/node" "$here/load.mjs" "$@"
