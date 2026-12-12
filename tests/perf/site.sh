#!/usr/bin/env bash
# Assembles the GitHub Pages site for a git revision (as .github/workflows/pages.yml does, with deploy/pages-config.json,
# so the page talks to the live Supabase project) into a folder, for tests/perf/map_bench.js.
#   bash tests/perf/site.sh <rev|WORKTREE> <out-dir>
# WORKTREE builds the files as they are now (uncommitted changes included).
set -euo pipefail
cd "$(dirname "$0")/../.."
REV=$1 OUT=$2
SRC=$(mktemp -d)
trap 'rm -rf "$SRC"' EXIT
if [ "$REV" = WORKTREE ]; then
  cp -r client tsconfig.json "$SRC/"
else
  git archive "$REV" client tsconfig.json | tar -x -C "$SRC"
fi
ln -s "$PWD/node_modules" "$SRC/node_modules"
(cd "$SRC" && rm -rf client/dist && node_modules/.bin/tsc -p tsconfig.json)
rm -rf "$OUT" && mkdir -p "$OUT"
cp -r "$SRC/client/dist" "$OUT/dist" && find "$OUT/dist" -name '*.map' -delete
cp -r "$SRC/client/world" "$SRC/client/icons" "$SRC/client/style.css" "$SRC/client/CHANGELOG.json" "$SRC/client/manifest.webmanifest" "$OUT/"
cp "$SRC/client/index.html" "$OUT/index.html"
cp deploy/pages-config.json "$OUT/config.json"
# ?routes=1 exposes the map as window.openwarMap (the bench's hooks), and also draws everyone's planned route, which
# players never see: the bench build keeps the first and drops the second, for every revision alike
sed -i 's/get("routes") === "1"/get("routes") === "draw"/' "$OUT/dist/map.js"
grep -q 'get("routes") === "draw"' "$OUT/dist/map.js"
echo "site for $REV in $OUT"
