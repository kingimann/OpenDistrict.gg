#!/usr/bin/env bash
# Loads the centre (a box of 2 x HALF_KM, default 4 x 4 km) of each city below into the game on Supabase, through the
# Management API's SQL endpoint (OPENWAR_IMPORT_MGMT; the token comes from the environment's network proxy, it is
# never in this file). After each city it reads the database size and stops when it passes MAX_MB (default 1500).
# Owner, 2026-12-12: "City centres now". Sources and licence: docs/MAP_DATA.md (OpenStreetMap, ODbL 1.0).
# Usage: tools/load_city_centres.sh [workdir]   (needs build/openwar-pbf)
set -u
cd "$(dirname "$0")/.."
WORK=${1:-/tmp/openwar-cities}
HALF_KM=${HALF_KM:-2}
MAX_MB=${MAX_MB:-1500}
REF=${SUPABASE_REF:-tgthoueacrlanpojxoen}
export OPENWAR_IMPORT_MGMT="https://api.supabase.com/v1/projects/$REF/database/query"
mkdir -p "$WORK"
sql() { curl -sS -X POST "$OPENWAR_IMPORT_MGMT" -H "Content-Type: application/json" -d "{\"query\":\"$1\"}"; }
# name | centre lon | centre lat (Natural Earth) | download | source
CITIES='Tokyo|139.7495|35.6870|https://download.bbbike.org/osm/bbbike/Tokyo/Tokyo.osm.pbf|BBBike Tokyo
New York|-73.9820|40.7519|https://download.bbbike.org/osm/bbbike/NewYork/NewYork.osm.pbf|BBBike NewYork
Mexico City|-99.1329|19.4444|https://download.bbbike.org/osm/bbbike/MexicoCity/MexicoCity.osm.pbf|BBBike MexicoCity
Mumbai|72.8550|19.0189|https://download.bbbike.org/osm/bbbike/Bombay/Bombay.osm.pbf|BBBike Bombay
São Paulo|-46.6270|-23.5567|https://download.openstreetmap.fr/extracts/south-america/brazil/southeast/sao-paulo.osm.pbf|openstreetmap.fr sao-paulo
Delhi|77.2281|28.6719|https://download.bbbike.org/osm/bbbike/NewDelhi/NewDelhi.osm.pbf|BBBike NewDelhi
Shanghai|121.4346|31.2184|https://download.openstreetmap.fr/extracts/asia/china/shanghai.osm.pbf|openstreetmap.fr shanghai
Kolkata|88.3227|22.4969|https://download.openstreetmap.fr/extracts/asia/india/west_bengal.osm.pbf|openstreetmap.fr west_bengal
Buenos Aires|-58.3995|-34.6006|https://download.bbbike.org/osm/bbbike/BuenosAires/BuenosAires.osm.pbf|BBBike BuenosAires
Los Angeles|-118.1819|33.9919|https://download.bbbike.org/osm/bbbike/LosAngeles/LosAngeles.osm.pbf|BBBike LosAngeles'
echo "$CITIES" | while IFS='|' read -r name lon lat url source; do
  box=$(python3 -c "import math; h=$HALF_KM/111.32; w=h/math.cos(math.radians($lat)); print(f'{$lon-w:.5f},{$lat-h:.5f},{$lon+w:.5f},{$lat+h:.5f}')")
  file="$WORK/$(basename "$url")"
  echo "== $name ($box) from $source"
  t0=$(date +%s)
  curl -sS -L -o "$file" "$url" || { echo "download failed"; continue; }
  echo "downloaded $(( $(stat -c %s "$file") / 1048576 )) MB in $(( $(date +%s) - t0 )) s"
  ./build/openwar-pbf "$file" --bbox "$box" --batch 5000 --source "$source $(date -u +%F), centre 4x4 km" 2>&1 \
    | grep -v '^flush: [0-9]*0000 of'
  rm -f "$file"
  mb=$(sql "SELECT pg_database_size(current_database()) / 1048576 AS mb" | python3 -c "import sys,json; print(json.load(sys.stdin)[0]['mb'])")
  echo "database now $mb MB"
  if [ "$mb" -gt "$MAX_MB" ]; then echo "over $MAX_MB MB: stopping"; break; fi
done
