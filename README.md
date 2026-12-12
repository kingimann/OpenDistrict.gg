# OpenWar

A persistent, browser-based multiplayer mafia strategy game played on the real world map (OpenStreetMap). The
server is written in OkayScript (https://github.com/kingimann/OkaySpaceGameEngine), compiled to a native Linux
executable. All ownership is virtual and fictional; it has no link to real property or real people.

## Database: Supabase

The game's database is a **Supabase** project's PostgreSQL: the same project as OkayEngine (owner, 2026-12-12). OkayEngine
owns the `public` schema (about 70 tables), so **every OpenWar table lives in its own schema, `openwar`**
(`OPENWAR_DB_SCHEMA`): the server creates it, puts it first in `search_path`, refuses to migrate if the current schema
is anything else, and its lockdown migration revokes the Supabase API roles only on that schema. On 2026-12-12 (with the
owner's go-ahead) PostGIS 3.3.7 was enabled in the `extensions` schema, next to pgcrypto 1.3, and migrations 001–005
were dry-run on the project's PostgreSQL 17 inside one transaction that was then aborted: all applied (14 tables in
`openwar`, row level security on each, `anon` cannot read them, bcrypt and PostGIS calls work), and nothing was left
behind. The OkayScript server talks to it directly over the PostgreSQL protocol (`server/lib/pg.okay`) through
Supabase's **session pooler**, not through PostgREST: game logic is transactions with row locks (the purchase race),
which the REST API cannot express. Accounts stay OpenWar's own (`players`, `sessions` tables), not Supabase Auth:
verifying Supabase's JWTs needs HMAC/RS256 and HTTPS calls from OkayScript, and the game's accounts already work and are
tested; Supabase Auth can be added later for social logins. Supabase's Data API cannot read the game tables (row level
security with no policies and no grants on the `openwar` schema, `004_lockdown.sql`). Migrations stay plain SQL applied by `migrate.okay`.

**Blocker: TLS.** Supabase requires TLS (and SCRAM-SHA-256 logins) on every database connection, and OkayScript has
neither yet (engine branch `claude/okayscript-systems`). Until it lands, everything below is run against a local
PostgreSQL 16 + PostGIS in the build container as a **stand-in**; `OPENWAR_DB_TLS=require` (the Supabase setting)
stops the server with an explanation. The Rust `openwar-pgbridge` (TLS + SCRAM only) is the interim way to reach
Supabase. Credentials come only from environment variables (`OPENWAR_DB_*`), never from the repository.

## Status (honest)

Last checked 2026-12-12 in a cloud container: PostgreSQL 16.16 + PostGIS 3.4.2, the `okayscript` compiler built from
engine branch `claude/okayscript-web` (commit 05efb80), Node 22, TypeScript 6.0.2, Playwright Chromium.

| Part | State |
|---|---|
| PostgreSQL client in OkayScript (`server/lib/pg.okay`) | Working, 4 tests pass against PostgreSQL 16. Sends parameter type OIDs (int8, float8, bool) |
| Migrations runner (`server/lib/migrate.okay`) | Working, tested (applies once, idempotent) |
| Web helpers + rate limiter (`server/lib/web.okay`) | Working, 5 tests pass |
| Territory cells, worldwide (`server/game/territory.okay`) | Working, 4 tests pass |
| Schema: regions, properties, roads, places, areas, players, sessions, ledger, events, settings, audit (`server/migrations` 001–005), all in schema `openwar` | Applied in tests; row level security on every table; api_test checks nothing is created in `public` |
| Accounts, sessions, buy/sell/upgrade, passive income, leaderboard | Working: `tests/api_test.sh` (63 checks, incl. a 20-player purchase race and a server restart) |
| Map data: buildings, roads, areas (water, parks, land use incl. multipolygon relations with holes), search | Working on the test fixture: `tests/api_test.sh` |
| Live events: Server-Sent Events (`GET /api/stream`, `server/game/stream.okay`, engine `okay.http.sse`) | Working: pushed as they happen, `Last-Event-ID` replays missed events (api_test, and the browser test sees another player's purchase in about 0.3 s). Each open stream holds a worker thread (no event loop yet) |
| Message types defined once in OkayScript (`server/game/messages.okay`) | Working: `okay.json.typescript` writes `client/src/generated/messages.ts`; api_test reads every kind of server answer into the OkayScript types with okay.json (strict, all keys required) |
| Browser client (`client/src`, TypeScript, HTML, CSS) | Working: own canvas map renderer (tiled loading with a cache, areas, roads, buildings coloured by owner, road names, pan/inertia/pinch/wheel/double tap/keys), sign-up/sign-in, property panel, buy/sell/upgrade, search, menus, live updates. `tests/ui_test.sh` drives it in headless Chromium on desktop and phone sizes |
| OSM importer (`server/import.okay`) | Working on the hand-written test fixture (buildings, roads, places, a park, a lake relation with an island). Real Toronto data not imported (OSM download hosts unreachable from the build container) |
| Playable? | **Locally, on the small test fixture only, against the stand-in database.** Not deployed; not yet connected to Supabase |
| Supabase (the real database, shared with OkayEngine) | **Blocked on TLS in OkayScript.** PostGIS and pgcrypto are enabled. Migrations 001–005 pass a rolled-back dry run there through the Management API (not through `migrate.okay`, which cannot connect without TLS); no OpenWar schema exists there yet. Interim: `openwar-pgbridge` (Rust, TLS + SCRAM only), which worked against a local TLS + SCRAM PostgreSQL in an earlier session, not re-run since, never against a real Supabase project |
| WebSockets / HTTPS front | Not needed yet (SSE covers server push); TLS waits for the engine. No Rust gateway will be built (owner direction 2026-12-12) |
| Password hashing / session tokens | Still pgcrypto in PostgreSQL (bcrypt, `gen_random_bytes`); moves to `okay.crypto` when it lands |
| Families, territory control, combat, trading, missions, admin dashboard | Missing |

## Build and test

Needs the `okayscript` compiler built from OkaySpaceGameEngine (`JOBS=4 bash okayscript/native/build.sh`), and
PostgreSQL 16 with PostGIS and pgcrypto.

```bash
cd server && okayscript test
```

```bash
npm install                # the TypeScript compiler (pinned in package.json)
bash tools/build_client.sh # OkayScript message types -> client/src/generated/messages.ts -> client/dist
bash tests/api_test.sh     # builds nothing: run the server builds below first
bash tests/ui_test.sh      # after api_test.sh; needs Node and Playwright with Chromium
```

```bash
cd server && okayscript build main.okay -o ../build/openwar-server \
  && okayscript build import.okay -o ../build/openwar-import \
  && okayscript build contract_check.okay -o ../build/openwar-contract-check
```

The test database: role `openwar` (password `openwar_dev`), database `openwar_test` with `CREATE EXTENSION postgis;
CREATE EXTENSION pgcrypto;` run by a superuser, and password (not SCRAM) authentication on 127.0.0.1, because the
OkayScript PostgreSQL client cannot do SCRAM until `okay.crypto` exists.

Map data © OpenStreetMap contributors (ODbL 1.0); see `docs/MAP_DATA.md`.

See `docs/OKAYSCRIPT_GAPS.md` for what OkayScript is missing and how each gap is handled.
