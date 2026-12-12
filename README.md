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
| Accounts, buy/sell/upgrade, passive income, map data, search | Working: `tests/api_test.sh` 31 checks pass (incl. a 20-player purchase race and a server restart) |
| OSM importer (`server/import.okay`) | Working on a hand-written test file; real Toronto data not downloaded yet (network) |
| Leaderboard, long-poll events | Written, not yet tested |
| Server program, worker threads, jobs thread (`server/main.okay`) | Builds with the stock compiler and runs; register, login, profile and ledger checked by hand with curl |
| Browser client (`client/`): canvas map, sign-up/sign-in, property panel, buy/sell/upgrade, search, menus, live updates | Working: `tests/ui_test.sh` drives it in headless Chromium on desktop and phone sizes |
| Playable? | **Locally, on the small test fixture only.** Real Toronto data is not imported yet (OpenStreetMap downloads are blocked from the build environment), and it is not deployed to Supabase yet |
| Supabase database through `openwar-pgbridge` (Rust: TLS + SCRAM) | Working against a local PostgreSQL set up like Supabase (TLS + SCRAM); not yet run against a real Supabase project. Steps: `docs/DEPLOY_SUPABASE.md`. Tables use row level security so Supabase's Data API cannot read them |
| WebSockets / HTTPS front | Missing (hosting platform terminates HTTPS for now) |
| Families, territory control, combat, trading, missions, admin dashboard | Missing |

## Build and test

Needs the `okayscript` compiler built from OkaySpaceGameEngine (`JOBS=4 bash okayscript/native/build.sh`), and
PostgreSQL 16 with PostGIS and pgcrypto.

```bash
cd server && okayscript test
```

```bash
bash tests/api_test.sh
bash tests/ui_test.sh     # after api_test.sh; needs Node and Playwright with Chromium
```

```bash
cd server && okayscript build main.okay -o ../build/openwar-server
```

See `docs/OKAYSCRIPT_GAPS.md` for what OkayScript is missing and how each gap is handled.
