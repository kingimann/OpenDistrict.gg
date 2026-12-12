#!/usr/bin/env bash
# Downloads one box of OpenStreetMap data as Overpass JSON for `openwar-import load`.
#   tools/fetch_osm.sh <south> <west> <north> <east> <out.json>
# Default box: downtown Toronto (about 2.5 x 2.5 km), the first playable area.
# One request per box; keep boxes small (a few km) and do not run several at once: public Overpass servers are
# shared (https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances). Data © OpenStreetMap
# contributors, ODbL 1.0 (docs/MAP_DATA.md). OVERPASS_URL picks the server (overpass-api.de is unreachable from the
# cloud build container; maps.mail.ru worked on 2026-12-12).
set -eu
S=${1:-43.640} W=${2:--79.405} N=${3:-43.662} E=${4:--79.375} OUT=${5:-data/toronto/downtown.json}
URL=${OVERPASS_URL:-https://maps.mail.ru/osm/tools/overpass/api/interpreter}
B="$S,$W,$N,$E"
Q="[out:json][timeout:180];
(
  way[\"building\"]($B); way[\"highway\"]($B); way[\"landuse\"]($B); way[\"leisure\"]($B); way[\"natural\"]($B);
  relation[\"type\"=\"multipolygon\"][\"natural\"=\"water\"]($B);
  relation[\"type\"=\"multipolygon\"][\"leisure\"]($B);
  relation[\"type\"=\"multipolygon\"][\"landuse\"]($B);
  node[\"place\"]($B);
);
out tags geom;"
mkdir -p "$(dirname "$OUT")"
curl -sS -m 300 -A "OpenWar/0.1 (game prototype; one-off import)" --data-urlencode "data=$Q" "$URL" -o "$OUT"
python3 -c 'import json,sys; d=json.load(open(sys.argv[1])); print(sys.argv[1], len(d["elements"]), "elements, OSM data as of", d.get("osm3s",{}).get("timestamp_osm_base"))' "$OUT"
