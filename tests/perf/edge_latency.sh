#!/usr/bin/env bash
# Latency of the live endpoints the map uses (from wherever this runs): the game API Edge Function (openwar), the map
# loader Edge Function (openwar-map, its cheap GET /__edge only: nothing is loaded), and the map block GET
# (openwar_tiles, PostgREST). N calls each, one after another; prints connect, first byte and total times in ms.
#   bash tests/perf/edge_latency.sh [N]
set -eu
N=${1:-10}
CFG=$(dirname "$0")/../../deploy/pages-config.json
REF_URL=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['supabase']['url'])" "$CFG")
KEY=$(python3 -c "import json,sys; print(json.load(open(sys.argv[1]))['supabase']['key'])" "$CFG")
# a dense downtown Toronto building block and road block
B1="$REF_URL/rest/v1/rpc/openwar_tiles?layer=buildings&z=15&bx=4579&by=5979&detail=17&apikey=$KEY"
B2="$REF_URL/rest/v1/rpc/openwar_tiles?layer=roads&z=15&bx=2289&by=2989&detail=15&apikey=$KEY"
for name in "openwar /healthz|$REF_URL/functions/v1/openwar/healthz" "openwar /api/regions|$REF_URL/functions/v1/openwar/api/regions" \
            "openwar-map /__edge|$REF_URL/functions/v1/openwar-map/__edge" "openwar_tiles buildings|$B1" "openwar_tiles roads|$B2"; do
  label=${name%%|*} url=${name#*|}
  ts=()
  for i in $(seq "$N"); do
    ts+=("$(curl -s -o /dev/null -H 'Accept-Encoding: gzip' -w '%{time_starttransfer} %{time_total} %{size_download} %{http_code}' "$url")")
  done
  printf '%s\n' "${ts[@]}" | python3 -c "
import sys
rows=[l.split() for l in sys.stdin if l.strip()]
ttfb=sorted(float(r[0])*1000 for r in rows); tot=sorted(float(r[1])*1000 for r in rows)
print(f'$label: first call {float(rows[0][0])*1000:.0f} ms to first byte; median {ttfb[len(ttfb)//2]:.0f} ms, max {ttfb[-1]:.0f} ms; total median {tot[len(tot)//2]:.0f} ms; {rows[0][2]} bytes; HTTP {rows[0][3]}')"
done
