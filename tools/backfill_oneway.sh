#!/usr/bin/env bash
# Fills in roads.oneway (migration 024) for roads loaded before it: for each area of loaded roads (rounded to whole
# degrees), asks an Overpass server for the one-way roads and roundabouts there (ids and tags only), and sends the
# values to openwar.import_oneway through the Supabase Management API. Motorways are already one-way from the
# migration. Needs curl and jq; SUPABASE_ACCESS_TOKEN (or a proxy that adds it).
#   OVERPASS_URL  default https://overpass.kumi.systems/api/interpreter (a public mirror; be gentle with it)
set -euo pipefail
REF=${SUPABASE_PROJECT_REF:-tgthoueacrlanpojxoen}
OVERPASS=${OVERPASS_URL:-https://overpass.kumi.systems/api/interpreter}
sql() {
  jq -n --arg q "$1" '{query: $q}' | curl -sS --fail-with-body -X POST "https://api.supabase.com/v1/projects/$REF/database/query" \
    -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN:-from-proxy}" -H "Content-Type: application/json" --data @-
}
boxes=$(sql "SELECT min(ST_XMin(geom)) w, min(ST_YMin(geom)) s, max(ST_XMax(geom)) e, max(ST_YMax(geom)) n
             FROM openwar.roads GROUP BY round(ST_X(ST_Centroid(geom))), round(ST_Y(ST_Centroid(geom)))")
echo "$boxes" | jq -c '.[]' | while read -r b; do
  bbox=$(echo "$b" | jq -r '"\(.s),\(.w),\(.n),\(.e)"')
  q="[out:json][timeout:120];(way[\"highway\"][\"oneway\"]($bbox);way[\"highway\"][\"junction\"~\"^(roundabout|circular)$\"]($bbox););out ids tags;"
  data=$(curl -sS --fail -m 200 "$OVERPASS" --data-urlencode "data=$q" || true)
  if ! echo "$data" | jq -e '.elements' >/dev/null 2>&1; then
    echo "$bbox: the Overpass server gave no data (try again later)"
    continue
  fi
  pairs=$(echo "$data" | jq -c '[.elements[] | {id, o: (
      if .tags.oneway == "yes" or .tags.oneway == "true" or .tags.oneway == "1" then 1
      elif .tags.oneway == "-1" or .tags.oneway == "reverse" then -1
      elif (.tags.oneway // "") != "" then 0
      elif .tags.junction == "roundabout" or .tags.junction == "circular" then 1
      else 0 end)}]')
  n=$(sql "SET ROLE openwar; SELECT openwar.import_oneway('$(echo "$pairs" | sed "s/'/''/g")'::jsonb) AS n" | jq -r '.[-1].n // .[0].n')
  echo "$bbox: $(echo "$pairs" | jq length) one-way ways from OpenStreetMap, $n roads changed"
  sleep 2
done
