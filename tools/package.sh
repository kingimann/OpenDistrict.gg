#!/usr/bin/env bash
# Builds a release: release/openwar-<date>-linux-x64.tar.gz with the server and importer (linux-x64; they load the
# system's libssl and libsodium at run time), the built browser client, the migrations, a settings template (no
# secrets), run.sh and the start guide. Needs the okayscript compiler (with okay.tls/okay.crypto and okay.http.sse),
# Node (npm install) for the client.
set -eu
cd "$(dirname "$0")/.."
bash tools/build_client.sh >/dev/null
(cd server && okayscript build main.okay -o ../build/openwar-server && okayscript build import.okay -o ../build/openwar-import \
  && okayscript build mapper.okay -o ../build/openwar-mapper && okayscript build pbfload.okay -o ../build/openwar-pbf)
NAME=openwar-$(date -u +%Y%m%d)-linux-x64
OUT=release/$NAME
rm -rf "$OUT"; mkdir -p "$OUT/bin" "$OUT/client" "$OUT/tools"
cp build/openwar-server build/openwar-import build/openwar-mapper build/openwar-pbf "$OUT/bin/"
# Not stripped: a stripped OkayScript executable crashes at start (segfault; reported to the engine, docs/OKAYSCRIPT_GAPS.md).
cp client/index.html client/style.css client/ui-theme.css client/loading.css client/config.json "$OUT/client/"
cp -r client/fonts "$OUT/client/fonts"
cp -r client/world "$OUT/client/world"
cp -r client/dist "$OUT/client/dist"
find "$OUT/client/dist" -name '*.map' -delete
cp -r server/migrations "$OUT/migrations"
cp deploy/openwar.env.example deploy/run.sh "$OUT/"
cp tools/fetch_osm.sh "$OUT/tools/"
cp docs/START.md "$OUT/START.md"
(cd release && tar czf "$NAME.tar.gz" "$NAME")
echo "release/$NAME.tar.gz ($(du -h "release/$NAME.tar.gz" | cut -f1))"
