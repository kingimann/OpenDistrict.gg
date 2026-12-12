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
* **Tile cache:** big cities are cut from OpenStreetMap extracts into the game's own private Storage bucket (see
  "The tile cache" below, with each extract's source and date). Same licence, same attribution.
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
| openstreetmap.fr extract extracts (download.openstreetmap.fr), https://download.openstreetmap.fr/extracts/ | ODbL 1.0 (OSM data) | the other cities, cut to the city with --bbox |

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

## The map loads around players (on Supabase, 2026-12-12)

Outside the bulk-loaded centres, the map is loaded on demand, the way `openwar-mapper` did on a native host, now on
Supabase itself:

* **What is wanted:** the page asks the server for the zoom-14 tiles in view (from zoom 13) and, around the player's
  character, the tile they are in and its 8 neighbours (about 1.5–2 km each way at these latitudes) plus tiles along the
  rest of a journey under way and around its end (`client/src/map.ts`, `worldAround`). They go into `map_tiles` as
  `wanted`.
* **Who loads them:** the Edge Function `openwar-map` (`deploy/edge/openwar-map/index.ts`): `server/mapper.okay`
  compiled to wasm32, one tile per call, newest wanted first, claimed in the database (`FOR UPDATE SKIP LOCKED`, so any
  number of calls never load the same tile twice). Up to 3 loads at once per function instance.
* **Who calls it:** the pages that are waiting (`mapLoader` in `deploy/pages-config.json`): while a page has wanted
  tiles in view or around its player it keeps up to 2 calls going. No cron and no extra database extension. A tile
  loaded once is there for every player.
* **Overpass:** `overpass-api.de` first, then the public mirrors `overpass.kumi.systems` and `overpass.private.coffee`,
  each tried when one is busy (429, 502, 503, 504, an error page, or a timeout); a tile that every server refused goes
  back to `wanted` (up to 5 tries). The main server refuses this repository's development container, not Supabase.
* **Loading is batched:** the tile's objects go through `import_add`/`import_flush` in a few round trips (they were one
  statement each: about 100–125 s for a dense tile from the function, now about 40 s, most of it Overpass).
* **The page:** "Loading this area… (n parts to go)" for as long as it takes; each tile appears as it lands (the
  `map.tile` event, or the page's own check every 20 s, which also fetches the map blocks past the browser's cache).
  Roads become walkable as soon as their tile is in.

Measured on the project (Toronto, 2026-12-12): 19 tiles in an hour from two browsers, 89 s on average from wanted to
done (Overpass's answer time varies most), 57,610 objects (about 3,000 per tile, 38,000 buildings in all); the database
grew from 155 to 165 MB, about 0.5 MB per tile.

### Small pieces, a ring around the player, and unloading behind (migration 027)

* Pages want **zoom-16 pieces** (about 500 m) instead of zoom-14 ones, and only from zoom 15 (zoomed out further the
  map shows what is there, so zooming out never asks for a whole city). A zoom-16 piece inside a zoom-14 tile already
  loaded is done (`api_want_tiles`, both servers).
* Around the player: their piece and the 8 around it (about 1.5 km square), plus points along the rest of a journey
  and around its end. The page keeps up to 2 loader calls going; the loader tries the Overpass servers in a different
  order each call.
* The page **unloads the map behind the player**: tiles further from the view than twice its half-diagonal are dropped
  (with them their roads, so the people on them), and the oldest beyond 300.
* Measured live (Toronto, a scripted 5 km walk north-west at street zoom, 2026-12-12): the page held 33 to 67 tiles and
  4 to 15 MB of JavaScript heap from start to end (flat); no frame over 16.8 ms while pieces arrived. A piece holds
  about 370 objects (roughly 0.1 MB in the database) and took 38 to 53 s from wanted to done, nearly all of it waiting
  for Overpass, whose main server often answers 502 from Supabase and whose mirrors fail often. Next: our own cache of
  the cities' extracts cut into these pieces, with Overpass only as the fallback.

## The tile cache (Supabase Storage, 2026-12-12)

A first visit to a part of a city used to wait on Overpass: 38-53 s per zoom-16 piece. The game now keeps its own
copy of the big cities, cut from OpenStreetMap extracts, in a private Storage bucket, and the map loader reads a piece
from there before asking Overpass.

* **What is stored:** `z16/<x>/<y>.json.z` per zoom-16 piece (about 600 m), in the shape of the Overpass answer the
  loader asks for (ways of buildings, roads, land use, leisure and nature with their geometry; named places; the ids of
  multipolygon relations), with only the tags the importer reads, zlib-compressed. Large shapes (multipolygon
  relations of water, parks and land use) are `rel/<id>.json.z`, as Overpass's `out tags geom` gives them. Only pieces
  wholly inside the extract and within the radius are written, empty ones too; anything else comes from Overpass.
* **How it is built:** `tools/tile_cache.py build EXTRACT.osm.pbf OUTDIR --radius-km 15 --centre lon,lat` (pyosmium;
  about 100 s for Toronto), then `tools/tile_cache.py upload OUTDIR`. The upload refuses to go over
  `OPENWAR_CACHE_CAP_MB` (1000) in the bucket.
* **Who can read it:** the bucket `openwar-osm` is private. Only the `openwar-map` Edge Function reads it, with the
  service key the runtime provides (`OPENWAR_TILE_CACHE`, `OPENWAR_TILE_CACHE_KEY`, set in
  `deploy/edge/openwar-map/index.ts`); the page never sees it and still gets its map through the API, as before.
* **Measured on Supabase:** a Toronto piece from the cache loads in 1.0-1.9 s in all (three pieces: 109, 18 and 252
  buildings), against 38-53 s from Overpass.
* **Tests:** `tests/api_test.sh` cuts a small made-up extract (`tests/fixtures/cache_city.osm`), serves the pieces
  and checks that the mapper loads them, the large shape too, with no Overpass server answering.

| City | Extract (source, OSM data as of) | Radius | Pieces | Size |
|---|---|---|---|---|
| Toronto | BBBike city extract Toronto (download.bbbike.org), OSM data as of 2026-12-05 | 18 km | 5,235 | 50.9 MB |
| Buenos Aires | BBBike city extract BuenosAires (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 2,808 | 12.7 MB |
| Mexico City | BBBike city extract MexicoCity (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 1,834 | 17.1 MB |
| Delhi and New Delhi | BBBike city extract NewDelhi (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 2,226 | 20.3 MB |
| Tokyo | BBBike city extract Tokyo (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 2,400 | 87.5 MB |
| New York | BBBike city extract NewYork (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 3,310 | 63.8 MB |
| Los Angeles | BBBike city extract LosAngeles (download.bbbike.org), OSM data as of 2026-12-05 | 15 km | 2,765 | 79.6 MB |
| Kolkata and Haora | openstreetmap.fr extract asia/india/west_bengal (download.openstreetmap.fr), OSM data as of 2026-12-09 | 15 km | 2,237 | 29.2 MB |
| Mumbai | openstreetmap.fr extract asia/india/maharashtra (download.openstreetmap.fr), OSM data as of 2026-12-09 | 15 km | 2,133 | 16.4 MB |
| Shanghai | openstreetmap.fr extract asia/china/shanghai (download.openstreetmap.fr), OSM data as of 2026-12-09 | 15 km | 2,600 | 14.4 MB |
| São Paulo | openstreetmap.fr extract south-america/brazil/southeast/sao-paulo (download.openstreetmap.fr), OSM data as of 2026-12-11 | 15 km | 2,265 | 91.5 MB |
| **All** | | | **29,813** | **483 MB** of the 1,000 MB cap |

The extracts are © OpenStreetMap contributors under the ODbL 1.0, cut by BBBike (weekly city extracts) and
openstreetmap.fr (daily regional extracts). Pieces are only written wholly inside an extract's box, so a city whose
extract is smaller than the radius (Mexico City) has fewer; anything not cached still comes from Overpass. To
refresh a city: download its extract again, `build`, `upload` (same names: pieces are replaced).
