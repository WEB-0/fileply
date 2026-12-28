#!/bin/bash
# Call only in the disposable read-only runner's checkout, or against production.
set -euo pipefail
cd "$(dirname "$0")/../.."
export NODE_PATH="$PWD/scripts/store-watch/node_modules"
export FILEPLY_EXPECT_STORE=1
case "$1" in
  preview)
    work=$(mktemp -d)
    server=
    trap 'if [[ -n "$server" ]]; then kill "$server" || true; fi; rm -rf "$work"' EXIT
    git archive HEAD | tar -xf - -C "$work"
    cd "$work"
    python3 -B tests/store-activate.py
    if grep -Fxq "const storeProductId = '';" js/install.js; then
      python3 scripts/store-activate.py
    fi
    npm run check
    npm test
    base=http://127.0.0.1:4173/
    python3 -c '
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
ThreadingHTTPServer.request_queue_size = 128
ThreadingHTTPServer(("127.0.0.1", 4173), SimpleHTTPRequestHandler).serve_forever()
' >server.log 2>&1 &
    server=$!
    curl --fail --silent --retry 5 --retry-connrefused --retry-delay 1 "$base" >/dev/null
    kill -0 "$server"
    ;;
  live)
    base=https://fileply.kr/
    for attempt in 1 2 3 4; do
      if python3 scripts/store-watch/verify-live.py; then break; fi
      if [[ "$attempt" == 4 ]]; then exit 1; fi
      sleep 20
    done
    ;;
  *) exit 2 ;;
esac
for browser in chrome msedge; do
  node tests/install.cjs "$base" "$browser"
done
