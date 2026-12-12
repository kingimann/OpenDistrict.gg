# Handoff notes (state at commit after 7ce2836)

Branch: `claude/lucid-feynman-6ffbql`. Everything is committed and pushed. No pull request has been opened.

## What works (tested)

* OkayScript server (`server/main.okay`, `server/game/*`, `server/lib/*`): accounts, sessions, buy/sell/upgrade,
  passive income job, map data endpoints, search, leaderboard, long-polled events. Threaded (acceptor + workers + jobs).
* PostgreSQL client written in OkayScript (`server/lib/pg.okay`), migrations runner, SQL migrations 001–004.
* OSM importer (`server/import.okay`): reads Overpass JSON; buildings → properties, roads, places.
* Rust `gateway/` (`openwar-pgbridge`): TLS + SCRAM-SHA-256 so the OkayScript server can use Supabase.
* Tests: `cd server && okayscript test` (unit), `bash tests/api_test.sh` (31 checks: race of 20 buyers, restart, RLS),
  `bash tests/ui_test.sh` (headless Chromium, after api_test).
* Supabase steps: `docs/DEPLOY_SUPABASE.md` (not yet run against a real project). Migration 004 enables RLS so
  Supabase's Data API cannot read game tables.

## What the user wants next (their latest direction)

The map must work like Google Maps on real OpenStreetMap data: real streets, building footprints, parks, water,
businesses, neighbourhoods; seamless pan/zoom; data loaded dynamically as the player moves; footprints coloured by
player/faction ownership; territories for neighbourhoods and cities; keep the existing purchase/upgrade/economy.
Toronto first, worldwide-ready. Game logic in OkayScript; report language gaps (`docs/OKAYSCRIPT_GAPS.md`).

**`client/map.js` (hand-written canvas renderer) is a placeholder and must not become the final map.** The pictures
of three rectangles came from the invented test fixture `tests/fixtures/overpass_small.json`, not real data.

## Planned design (not started)

1. Server: `GET /tiles/{z}/{x}/{y}.mvt` in OkayScript, tiles built by PostGIS `ST_AsMVT` (OkayScript strings hold raw
   bytes, `PushByte` works; pg text format returns bytea as `\x` hex to decode). Layers: water, parks/landuse,
   roads, place labels, buildings with owner id (viewer-independent so tiles cache; client colours "mine" with a
   style expression). Add cache headers.
2. Importer: add areas (natural=water, leisure=park, landuse=*, etc.) and multipolygon relations (assemble rings in
   PostGIS with ST_BuildArea/ST_LineMerge); real neighbourhood boundaries for territories (today territory keys are
   Web Mercator tile cells z17/z15/z13).
3. Client: MapLibre GL JS (BSD-3, npm `maplibre-gl@6.22.0`, vendored, no CDN) with a style pointing at our tiles.
   v6 supports a style `font-faces` property (local font files rendered with TinySDF) so no glyph server is needed;
   check this before relying on it. Keep the panel/auth/search code in `client/app.js`.

## Blockers

* OpenStreetMap downloads (`overpass-api.de`, `download.geofabrik.de`) are cut off by the egress proxy
  ("tunnel to the egress proxy closed") even with full network access. Options: run the download on the user's
  computer via Remote Control, or the user uploads an extract (e.g. to Supabase Storage).
* Supabase: `api.supabase.com` is reachable but this environment has no credential (it was saved on the Default
  environment). Ask with the credential tool; ask the user before creating a project.

## Local setup used for testing

PostgreSQL 16.16 + PostGIS 3.4 + pgcrypto; role `openwar`/`openwar_dev`; databases `openwar_test`. Extensions are
created by a superuser before migrating. Compiler built from the engine repo:
`JOBS=4 bash okayscript/native/build.sh`; binaries built into `build/`.

## User rules

Do not edit the OkaySpaceGameEngine repo (another Claude works on the language). Rust is allowed where OkayScript
lacks something. Push as you go. No pull requests unless asked. Be honest in docs about what is done or missing.
An old engine branch `claude/okayscript-const-array-threads` exists from before that rule; the user has not said
whether to delete it.
