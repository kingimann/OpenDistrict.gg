# Work in progress: replacing the placeholder map with a real-world map like Google Maps

This is what I was in the middle of when the session ended. Broader context: `docs/HANDOFF.md`.
Branch `claude/lucid-feynman-6ffbql`; everything below is **not started in code** unless marked done.

## Why

The user's direction: the map must work like Google Maps on real OpenStreetMap data, with seamless pan and zoom,
data loading as the player moves, real footprints coloured by owner or faction, and neighbourhood and city
territories. `client/map.js` (my hand-written canvas renderer) draws only buildings and roads from a JSON API. It is
a placeholder and must be replaced, not extended. The three rectangles in earlier screenshots were the invented test
fixture `tests/fixtures/overpass_small.json`.

## Findings so far (done)

* OkayScript strings are byte strings (`string.PushByte`, used by `okay/binary.okay`), so the OkayScript server can
  send binary Mapbox Vector Tiles. `okay.http`'s `Response.body` is a `string`.
* `server/lib/pg.okay` uses the text result format, so a `bytea` from `ST_AsMVT` arrives as `\x` + hex: decode it
  to bytes in OkayScript (or add binary result format to `pg.okay`: Bind's result-format codes).
* Renderer: `maplibre-gl@6.22.0` on npm (BSD-3-Clause). Its `dist/` has ES modules only:
  `maplibre-gl.mjs` (1.1 MB), `maplibre-gl-worker.mjs`, `maplibre-gl-shared.mjs`, `maplibre-gl.css`; no UMD
  `maplibre-gl.js`. So load it with `<script type="module">`, and check how the worker is located.
* Labels without a glyph server: v6 supports a style `font-faces` property (font files rendered in the browser
  with TinySDF; see `GlyphManager.setFontFaces` in `maplibre-gl.d.ts`). I was checking its exact schema in the style
  spec (npm `@maplibre/maplibre-gl-style-spec@27.2.0`, tarball `maplibre-maplibre-gl-style-spec-27.2.0.tgz`) when
  I stopped. If it does not work out, the fallback is serving glyph PBFs (generate them once and commit them).
  Vendor everything under `client/vendor/`; no CDN.

## Next steps, in order

1. **Schema** (migration 005): an `areas` table (kind: water, park, wood, grass, landuse_residential, commercial,
   industrial, etc.; name; MultiPolygon geometry; GiST index), and a `neighbourhoods` table for real boundaries.
2. **Importer** (`server/import.okay`, `server/game/osm.okay`): import closed ways with natural=water,
   leisure=park, landuse=*, and so on into `areas`. Import multipolygon relations (Lake Ontario, big parks,
   neighbourhood boundaries) by storing member ways and building polygons in PostGIS
   (`ST_BuildArea(ST_Collect(ST_LineMerge(...)))`). Overpass needs `out geom;` for relation members.
3. **Tile endpoint** in `server/game/api.okay` plus a new `server/game/tiles.okay`:
   `GET /tiles/{z}/{x}/{y}.mvt`, one SQL statement with `ST_TileEnvelope`, `ST_AsMVTGeom` and `ST_AsMVT`.
   - Layers: `water`, `landuse`, `parks`, `roads` (kind and name), `places` (labels), `buildings` (id, category,
     owner id; faction id later), `territory`.
   - Zoom rules: buildings from z14, minor roads from z15, simplify and filter areas by size at low zoom.
   - Make tiles viewer-independent so they can be cached. The client colours "mine" with a style expression
     comparing the owner to the signed-in player's id.
   - Headers: `Content-Type: application/vnd.mapbox-vector-tile`, `Cache-Control`. When ownership changes, the
     client refreshes the source (the event long-poll already reports `property.owner` events).
4. **Client**: replace `client/map.js` with a MapLibre map and a dark mafia-themed style (`client/style.json` or
   built in JS) that keeps the gold for "mine" and red for others. Keep `client/app.js`'s panel, auth, search, menu
   and event code: wire `map.on('click', 'buildings', ...)` to `showProperty(id)` and use `map.flyTo` for search.
5. **Territory**: neighbourhood control computed from owned properties per real neighbourhood, shown as a tinted
   fill and outline layer.
6. **Tests**: tile endpoint checks in `tests/api_test.sh` (status, content type, non-empty tile over the fixture,
   empty tile outside it). Update `tests/browser/ui.js` for MapLibre (click a building through the map's canvas).
   Extend the fixture with a park, a water polygon and a multipolygon relation.
7. **Docs**: update the README status table and `docs/OKAYSCRIPT_GAPS.md`. The renderer is JavaScript because
   OkayScript has no wasm or browser target (gap #1).

## Blocked

* **Real Toronto data:** `overpass-api.de` and `download.geofabrik.de` are cut off by the egress proxy even with
  full network access. Run the download on the user's computer (Remote Control) or import an uploaded extract.
* **Supabase:** the API is reachable, but this environment has no credential yet. Ask with the credential tool, and
  ask the user before creating a project.
