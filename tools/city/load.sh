#!/usr/bin/env bash
# Loads the made-up city (tools/city/gen.ts) into a database that has migration 106: the SQL the generator prints,
# through psql, in one transaction (a failed load leaves the database as it was). Loading does not switch the map:
# that is city_go_live() (docs/CITY.md), which the owner approves.
#   tools/city/load.sh "postgres://user:pass@host:5432/db" [--seed 1] [--width 8000] [--height 6400]
# Needs deno (DENO=/path/to/deno to use another) and psql. Takes about a minute for the default city.
set -euo pipefail
cd "$(dirname "$0")/../.."
url="${1:?usage: tools/city/load.sh <postgres url> [generator options]}"
shift
DENO="${DENO:-deno}"
"$DENO" run tools/city/gen.ts --sql "$@" > /tmp/city_load.$$.sql
trap 'rm -f /tmp/city_load.$$.sql' EXIT
psql "$url" -v ON_ERROR_STOP=1 -q -1 -o /dev/null \
  -c "SET search_path = openwar, public, extensions" -f /tmp/city_load.$$.sql
psql "$url" -At -c "SET search_path = openwar, public, extensions" \
  -c "SELECT 'city loaded: ' || count(*) || ' buildings' FROM properties WHERE region_id = city_region()"
