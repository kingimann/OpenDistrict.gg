#!/usr/bin/env bash
# Builds the OkayScript server for wasm32 (one thread, no JSPI: what Supabase's Edge Runtime can run) and deploys it as
# the Edge Function `openwar` through the Management API, with the JWT check off (the game has its own sessions).
# Needs: OKAYSCRIPT pointing at an okayscript compiler with --no-threads/--no-jspi (engine main, from PR #1776), and
# SUPABASE_ACCESS_TOKEN (or a proxy that adds it). The function's settings are its secrets (docs/DEPLOY_SUPABASE.md).
set -euo pipefail
cd "$(dirname "$0")/.."
REF=${SUPABASE_PROJECT_REF:-tgthoueacrlanpojxoen}
OKAYSCRIPT=${OKAYSCRIPT:-okayscript}
OUT=$(mktemp -d)
trap 'rm -rf "$OUT"' EXIT
(cd server && "$OKAYSCRIPT" build --target wasm32 --no-threads --no-jspi main.okay -o "$OUT/openwar.wasm")
cp deploy/edge/openwar/index.ts "$OUT/"
cd "$OUT"
curl -sS --fail-with-body -X POST "https://api.supabase.com/v1/projects/$REF/functions/deploy?slug=openwar" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-from-proxy}" \
  -F 'metadata={"entrypoint_path":"index.ts","name":"openwar","verify_jwt":false,"static_patterns":["openwar.wasm"]};type=application/json' \
  -F "file=@index.ts;filename=index.ts" -F "file=@openwar.js;filename=openwar.js" \
  -F "file=@openwar.wasm;filename=openwar.wasm;type=application/wasm"
echo
# the map loader (server/mapper.okay): loads waiting map tiles, a few per call (the page calls it)
cd - >/dev/null
(cd server && "$OKAYSCRIPT" build --target wasm32 --no-threads --no-jspi mapper.okay -o "$OUT/openwar-mapper.wasm")
cp deploy/edge/openwar-map/index.ts "$OUT/map-index.ts"
cd "$OUT"
curl -sS --fail-with-body -X POST "https://api.supabase.com/v1/projects/$REF/functions/deploy?slug=openwar-map" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-from-proxy}" \
  -F 'metadata={"entrypoint_path":"index.ts","name":"openwar-map","verify_jwt":false,"static_patterns":["openwar-mapper.wasm"]};type=application/json' \
  -F "file=@map-index.ts;filename=index.ts" -F "file=@openwar-mapper.js;filename=openwar-mapper.js" \
  -F "file=@openwar-mapper.wasm;filename=openwar-mapper.wasm;type=application/wasm"
echo
echo "check: curl https://$REF.supabase.co/functions/v1/openwar/__edge?try=/healthz"
