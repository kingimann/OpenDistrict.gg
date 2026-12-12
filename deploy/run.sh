#!/usr/bin/env bash
# Starts OpenWar from an unpacked release: reads openwar.env next to this script, applies database migrations, serves
# the game. `./run.sh migrate` only migrates; `./run.sh import <slug> <name> <country> <w> <s> <e> <n> <file.json>`
# adds a region and loads OpenStreetMap data into it.
set -eu
cd "$(dirname "$0")"
[ -f openwar.env ] || { echo "copy openwar.env.example to openwar.env and fill it in first"; exit 1; }
set -a; . ./openwar.env; set +a
export OPENWAR_STATIC="$PWD/client" OPENWAR_MIGRATIONS="$PWD/migrations"
case "${1:-serve}" in
  migrate) exec ./bin/openwar-server migrate ;;
  import)
    shift
    [ $# -eq 8 ] || { echo "usage: ./run.sh import <slug> <name> <country> <west> <south> <east> <north> <file.json>"; exit 64; }
    ./bin/openwar-import region "$1" "$2" "$3" "$4" "$5" "$6" "$7"
    exec ./bin/openwar-import load "$1" "$8" ;;
  serve) exec ./bin/openwar-server ;;
  *) echo "usage: ./run.sh [serve | migrate | import ...]"; exit 64 ;;
esac
