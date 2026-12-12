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
