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
`pg_hba.conf`: `password` for 127.0.0.1 (no SCRAM in OkayScript yet). Compiler from a local merge of engine `claude/okayscript-web` and `claude/okayscript-systems` (two renames in
`okay/http.okay`, see `OKAYSCRIPT_GAPS.md` 15a): `JOBS=4 bash okayscript/native/build.sh`. TLS test: `ssl = on` with a
test CA, a `hostssl` SCRAM-only role.

## Next

1. Supabase: the owner creates the `openwar` login role (`docs/DEPLOY_SUPABASE.md` step 2) and puts its password in
   the host's secret settings; then `openwar-server migrate` against the session pooler with `OPENWAR_DB_TLS=require`.
2. Engine: once #1749 (web) and #1757 (systems) are merged (their `http.okay` conflict resolved), build from main
   instead of the local merge. Once #1752 (`okay.db.postgres`) works on threads (needs thread-safe `ParseF64`),
   switch to it and delete `pg.okay`/`migrate.okay`. Thread-safe stdlib: delete `lib/num.okay`, `lib/jsonbody.okay`.
3. Real data: Toronto extract (downloads blocked in the container).
4. Game features: families, territory control, combat, trading, missions, admin dashboard.
