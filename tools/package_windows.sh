#!/usr/bin/env bash
# Builds release/OpenWar-<date>-windows-x64.zip: unzip, double-click OpenWar.exe. Contains OpenWar.exe (the launcher),
# bin/openwar-server.exe and bin/openwar-mapper.exe (OkayScript windows-x64 builds), bin/libsodium.dll (official
# libsodium 1.0.20 MSVC build, ISC licence, for password hashing; checked against its SHA-256), the browser client, the
# migrations, openwar.env.example and README.txt. An openwar.env with the database password is NOT included: put it
# next to OpenWar.exe (keep it private).
# NOTE (2026-12-12): okay.tls does not work on Windows yet (SChannel not done; every call throws NotSupported), so this
# build cannot reach Supabase or download map tiles until the engine adds it. See docs/OKAYSCRIPT_GAPS.md.
set -eu
cd "$(dirname "$0")/.."
SODIUM_URL=https://github.com/jedisct1/libsodium/releases/download/1.0.20-RELEASE/libsodium-1.0.20-msvc.zip
SODIUM_SHA=2ff97f9e3f5b341bdc808e698057bea1ae454f99e29ff6f9b62e14d0eb1b1baa
bash tools/build_client.sh >/dev/null
(cd server && okayscript build launcher.okay --target windows-x64 -o ../build/OpenWar.exe \
  && okayscript build main.okay --target windows-x64 -o ../build/openwar-server.exe \
  && okayscript build mapper.okay --target windows-x64 -o ../build/openwar-mapper.exe)
mkdir -p build/sodium
[ -f build/sodium/sodium.zip ] || curl -sSL -m 300 -o build/sodium/sodium.zip "$SODIUM_URL"
echo "$SODIUM_SHA  build/sodium/sodium.zip" | sha256sum -c - >/dev/null
NAME=OpenWar-$(date -u +%Y%m%d)-windows-x64
OUT=release/$NAME
rm -rf "$OUT"; mkdir -p "$OUT/bin" "$OUT/client" "$OUT/licences"
cp build/OpenWar.exe "$OUT/"
cp build/openwar-server.exe build/openwar-mapper.exe "$OUT/bin/"
unzip -p build/sodium/sodium.zip libsodium/x64/Release/v143/dynamic/libsodium.dll > "$OUT/bin/libsodium.dll"
cat > "$OUT/licences/libsodium.txt" <<'LIC'
libsodium 1.0.20 (bin/libsodium.dll), https://libsodium.org
ISC License

Copyright (c) 2013-2024
Frank Denis <j at pureftpd dot org>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
LIC
cp client/index.html client/style.css "$OUT/client/"
cp -r client/dist client/world "$OUT/client/"
find "$OUT/client/dist" -name '*.map' -delete
cp -r server/migrations "$OUT/migrations"
cp deploy/openwar.env.example "$OUT/"
printf 'OpenWar\r\n\r\nUnzip, then double-click OpenWar.exe. Your browser opens the game at http://localhost:8080.\r\nKeep the black window open while you play; close it to stop the game.\r\n\r\nopenwar.env (next to OpenWar.exe) holds the database settings and password: keep it private.\r\n\r\nMap data (c) OpenStreetMap contributors, ODbL. World outline: Natural Earth (public domain).\r\n' > "$OUT/README.txt"
(cd release && rm -f "$NAME.zip" && zip -qr "$NAME.zip" "$NAME")
echo "release/$NAME.zip ($(du -h "release/$NAME.zip" | cut -f1))"
