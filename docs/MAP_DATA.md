# Map data and attribution

* **Source:** OpenStreetMap, © OpenStreetMap contributors, under the Open Database License (ODbL 1.0)
  (https://www.openstreetmap.org/copyright). The game imports OSM data into its own PostgreSQL database with
  `openwar-import` and serves it from there.
* **Attribution:** the client shows "Map data © OpenStreetMap contributors · ODbL" with a link to the copyright page
  at all times (bottom right of the map, `client/index.html`).
* **Tiles:** the client does **not** use tile.openstreetmap.org or any third-party tile server. It draws the map
  itself on a canvas (`client/src/map.ts`) from the game server's own data endpoints (`/api/map/buildings`, `roads`,
  `areas`), fetched in slippy-map tiles and cached in the browser. So OSM's Tile Usage Policy does not apply to
  normal play; if raster OSM tiles are ever added, that policy (a valid User-Agent/Referer, no bulk downloading,
  caching, visible attribution) must be followed, or a commercial tile provider used.
* **Downloading data:** use extracts (e.g. Geofabrik) or the Overpass API within their usage rules (small boxes,
  no parallel bulk requests). The importer reads Overpass JSON (`out tags geom;`, relations with member geometry).
* **Derived database:** the game database is a Derivative Database under the ODbL. If it is ever offered publicly,
  the ODbL's share-alike terms apply to it. Game state (owners, money) is not OSM data.
* **Fictional:** ownership in the game is fictional and has no link to real property or real people.

## Streaming the world (2026-12-12)

* **Overpass:** `openwar-mapper` downloads one zoom-14 tile (about 2 km) at a time when a player first looks at it, at
  most one request every 3 seconds, backing off a minute when the server is busy, with a User-Agent naming the game.
  Tiles are kept, so each is downloaded once. Use a server whose rules allow this volume
  (https://wiki.openstreetmap.org/wiki/Overpass_API#Public_Overpass_API_instances); for many players, run an own
  Overpass instance or load regional extracts instead.
* **Nominatim:** the browser asks https://nominatim.openstreetmap.org only when the player presses Enter and the game's
  own search found nothing: no search-as-you-type, at most one request a second, the browser's Referer identifies the
  site (https://operations.osmfoundation.org/policies/nominatim/).
* **World outline:** Natural Earth 1:110m land and land boundaries (public domain), `client/world/world110m.json`,
  drawn below zoom 11.

## World places for search (2026-12-12)

`server/migrations/013_world_places.sql` holds Natural Earth's 1:10m populated places, v5.1.2 (public domain,
https://www.naturalearthdata.com/): 7,342 cities and towns with country, first-level region and population. Search
answers from it as the player types, with no outside service.

## Overpass servers (checked 2026-12-12 from the build container)

| Server | State | Terms |
|---|---|---|
| https://overpass-api.de/api/interpreter | The main instance; refused by the cloud container's egress, fine elsewhere | https://dev.overpass-api.de/overpass-doc/en/preface/commons.html: under 10,000 requests and 1 GB a day per user |
| https://maps.mail.ru/osm/tools/overpass/api/interpreter | Works; often answers 504 (busy) for dense city tiles | Public instance listed on the OSM wiki; no stated quota, be gentle |
| https://overpass.private.coffee/api/interpreter | Answers an HTML error page with status 200 (its database was missing) | Listed on the OSM wiki |
| https://overpass.kumi.systems/api/interpreter | Same error page | Listed on the OSM wiki |

The mapper takes a comma-separated list in `OPENWAR_OVERPASS_URL` and passes a busy or broken answer to the next
server. For real use with many players, run an own Overpass instance (or load regional extracts).

## Bulk loading whole cities (2026-12-12)

Big cities are loaded ahead of players from OpenStreetMap PBF extracts instead of tile by tile from Overpass:
`build/openwar-pbf <file.osm.pbf> [--bbox minlon,minlat,maxlon,maxlat] --source "<where it came from>"`.
`server/lib/pbf.okay` reads the PBF format in OkayScript (zlib blobs through okay.compress); `server/pbfload.okay`
applies the same rules as the tile loader (game/osmload.okay) and sends rows in JSON batches to `import_add()`
(migration 014), then `import_flush()` moves them into place and `import_mark_tiles()` marks the covered zoom-14 tiles
loaded. On Supabase it goes through the REST interface (`OPENWAR_IMPORT_REST=https://<ref>.supabase.co`) with the
service-role key, which only the three functions in deploy/supabase_import.sql accept.

Sources (all OpenStreetMap data, © OpenStreetMap contributors, ODbL 1.0; the page's attribution line covers them):

| Source | Licence | Used for |
|---|---|---|
| BBBike city extracts, https://download.bbbike.org/osm/bbbike/ | ODbL 1.0 (OSM data) | cities BBBike has (e.g. Toronto) |
| openstreetmap.fr extracts, https://download.openstreetmap.fr/extracts/ | ODbL 1.0 (OSM data) | the other cities, cut to the city with --bbox |

Each load records its source in `map_tiles.note` ("pbf: <source>"). Measured 2026-12-12 on BBBike Toronto
(102 MB, 10.8M nodes): reading and filtering 11 s, 1.0M rows (721k buildings, 225k roads, 61k areas), 311 MB of
JSON; into a local PostgreSQL in 52 s. Of 24,848 Toronto buildings also loaded from Overpass, all but 9 came out
identical (the rest changed in OSM between the two downloads). Object counts match pyosmium exactly.
Needs the okay.compress module (engine branch claude/okayscript-stdlib, PR #1750) until it merges.

### City centres loaded on Supabase (2026-12-12, `tools/load_city_centres.sh`)

The owner chose city centres first (a box of about 4 × 4 km around each city's Natural Earth point), to keep the shared
project's database small: it went from 35 MB to 128 MB. The load ran through the Management API's SQL endpoint, at
4.7 GB of JSON an hour overall: 177,192 rows, 52 MB, 39 s of sending. Each loaded city became a start city.

| city | source (OSM, ODbL 1.0) | buildings | roads | areas |
|---|---|---:|---:|---:|
| Tokyo | BBBike Tokyo | 19,141 | 4,510 | 902 |
| New York | BBBike NewYork | 11,881 | 3,647 | 1,433 |
| Mexico City | BBBike MexicoCity | 13,145 | 2,440 | 1,874 |
| Mumbai | BBBike Bombay | 4,745 | 3,008 | 260 |
| São Paulo | openstreetmap.fr south-america/brazil/southeast/sao-paulo | 31,436 | 3,747 | 567 |
| Delhi | BBBike NewDelhi | 2,080 | 1,418 | 148 |
| Shanghai | openstreetmap.fr asia/china/shanghai | 8,142 | 1,574 | 502 |
| Kolkata | openstreetmap.fr asia/india/west_bengal | 29,789 | 3,043 | 182 |
| Buenos Aires | BBBike BuenosAires | 6,487 | 2,245 | 528 |
| Los Angeles | BBBike LosAngeles | 15,042 | 2,774 | 151 |

Dhaka (the ninth biggest city) has no extract on BBBike or openstreetmap.fr, so Los Angeles, the next biggest, was
loaded instead. Downtown Toronto was loaded earlier from Overpass and refreshed from BBBike.
