#!/usr/bin/env bash
# Usage: scripts/check-deploy.sh [url]   (default: https://shape-keeper.vercel.app)
set -euo pipefail
url="${1:-https://shape-keeper.vercel.app}"
if [[ ! "$url" =~ ^https://[A-Za-z0-9.-]+(:[0-9]+)?(/.*)?$ ]]; then
    echo "FAIL: invalid deploy URL: $url" >&2
    exit 1
fi
body="$(curl -fsSL --proto =https --tlsv1.2 --max-time 20 -- "$url/")"
grep -q "ShapeKeeper" <<<"$body" || { echo "FAIL: $url did not serve ShapeKeeper"; exit 1; }
echo "OK: $url serves ShapeKeeper"
