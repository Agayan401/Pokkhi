#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p fixtures
prod=https://raw.githubusercontent.com/Agayan401/Pokkhi/main
preview=https://raw.githubusercontent.com/Agayan401/pokkhi-habitat-explorer/main
curl -fsSL "$prod/data/birds.json" > fixtures/birds.json
curl -fsSL "$prod/index.html" > fixtures/index.html
curl -fsSL "$prod/js/app.js" > fixtures/js_app.js
for f in index.html bird-images.js photo-credits.html; do
 curl -fsSL "$prod/explorer/$f" > "fixtures/explorer_$f"
 curl -fsSL "$preview/release/web/$f" > "fixtures/preview_$f"
done
curl -fsSL "$preview/release/checksums.json" > fixtures/preview_checksums.json
