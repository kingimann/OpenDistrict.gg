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
