# Handoff notes (2026-12-12)

Branch `claude/openwar-next` (from `claude/lucid-feynman-6ffbql`). Owner direction of 2026-12-12: OkayScript for every
backend system and all game logic; TypeScript/HTML/CSS for the browser; messages defined once in OkayScript; no Rust
gateway; third-party code only for cryptography. See `docs/OKAYSCRIPT_GAPS.md` for the language side.

## What works (tested this session)

* Server (`server/main.okay`, `server/game/*`, `server/lib/*`): accounts, sessions, buy/sell/upgrade, income job,
  leaderboard, map data (buildings, roads, areas), search, Server-Sent Events (`/api/stream`).
* `server/game/messages.okay`: every browser message. `server/contract.okay` writes the TypeScript;
  `server/contract_check.okay` lets `tests/api_test.sh` check real answers against the types.
* Client (`client/src/*.ts`): own canvas renderer with tiled loading; UI; EventSource live feed.
* Tests: `cd server && okayscript test` (23), `bash tests/api_test.sh` (61), `bash tests/ui_test.sh` (desktop, phone,
  live update).

## Local setup used

PostgreSQL 16.16 + PostGIS 3.4.2 (`apt-get install postgresql-16-postgis-3`; upgrade `postgresql-16` to the same
minor first or PostGIS fails to load); role `openwar`/`openwar_dev`; database `openwar_test` with postgis and pgcrypto;
`pg_hba.conf`: `password` for 127.0.0.1 (no SCRAM in OkayScript yet). Compiler from engine `claude/okayscript-web`:
`JOBS=4 bash okayscript/native/build.sh`.

## Next

1. Switch to engine branches as they land: `okay.crypto` (passwords and tokens out of pgcrypto; SCRAM so pgbridge
   can go), thread-safe stdlib (delete `lib/num.okay`, `lib/jsonbody.okay`; build JSON with okay.json from the
   message structs instead of SQL), engine PR #1752 `okay.db.postgres` (delete local `pg.okay` once it merges with the parameter-OID fix; `migrate.okay` too if it covers it),
   `router.ServeThreads`, TLS.
2. Real data: Toronto extract (download blocked in the container; run `openwar-import` where downloads work).
3. Game features: families, territory control (neighbourhood boundaries from OSM admin relations), combat, trading,
   missions, admin dashboard.
