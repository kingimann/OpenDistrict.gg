#!/usr/bin/env bash
# Builds the browser client: writes the message types from the OkayScript server (server/game/messages.okay) as
# TypeScript (client/src/generated/messages.ts), then compiles client/src to client/dist with the TypeScript compiler.
# Needs `okayscript` (from OkaySpaceGameEngine) and Node; the TypeScript compiler comes from `npm install`
# (package.json pins it), or a `tsc` already on the PATH.
set -eu
cd "$(dirname "$0")/.."
mkdir -p build client/src/generated
(cd server && okayscript build contract.okay -o ../build/openwar-contract >/dev/null)
./build/openwar-contract client/src/generated/messages.ts
TSC=node_modules/.bin/tsc
[ -x "$TSC" ] || TSC=tsc
rm -rf client/dist
"$TSC" -p tsconfig.json
echo "client built in client/dist"
