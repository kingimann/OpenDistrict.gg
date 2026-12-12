# OpenWar

A persistent, browser-based multiplayer mafia strategy game played on the real world map (OpenStreetMap). The
server is written in OkayScript (https://github.com/kingimann/OkaySpaceGameEngine), compiled to a native Linux
executable. All ownership is virtual and fictional; it has no link to real property or real people.

## Status (honest)

| Part | State |
|---|---|
| PostgreSQL client in OkayScript (`server/lib/pg.okay`) | Working, 4 tests pass against PostgreSQL 16 |
| Migrations runner (`server/lib/migrate.okay`) | Working, tested (applies once, idempotent) |
| Web helpers + rate limiter (`server/lib/web.okay`) | Working, 5 tests pass |
| Territory cells, worldwide (`server/game/territory.okay`) | Working, 4 tests pass |
| Schema: regions, properties, roads, players, sessions, ledger, events, settings, audit (`server/migrations`) | Written, applied in tests |
| Economy SQL: valuation, income, upkeep job (`002_economy.sql`) | Written, not yet exercised by tests |
| Accounts and sessions | Working (checked by hand; automated API tests still to write) |
| Buy/sell/upgrade, map, search, leaderboard, long-poll events | Written and compiled; not yet exercised (no map data yet) |
| Server program, worker threads, jobs thread (`server/main.okay`) | Builds with the stock compiler and runs; register, login, profile and ledger checked by hand with curl |
| Playable? | **No.** No map data imported yet and no browser client |
| OSM importer | Missing (network access to OSM hosts pending) |
| Browser client, map renderer | Missing |
| Rust gateway (TLS, WebSockets) | Missing (planned) |
| Families, territory control, combat, trading, missions, admin dashboard | Missing |

## Build and test

Needs the `okayscript` compiler built from OkaySpaceGameEngine (`JOBS=4 bash okayscript/native/build.sh`), and
PostgreSQL 16 with PostGIS and pgcrypto.

```bash
cd server && okayscript test pg_test.okay web_test.okay territory_test.okay
```

```bash
cd server && okayscript build main.okay -o ../build/openwar-server
```

See `docs/OKAYSCRIPT_GAPS.md` for what OkayScript is missing and how each gap is handled.
