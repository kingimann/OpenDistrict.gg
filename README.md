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

**TLS and SCRAM:** done in OkayScript since engine PR #1757 (`okay.tls`, `okay.crypto`): `OPENWAR_DB_TLS=require`
makes `pg.okay` send SSLRequest, verify the certificate and host name, and log in with SCRAM-SHA-256. Tested against a
local PostgreSQL with TLS and SCRAM only (below). **Not yet connected to Supabase:** it needs a login role for the game
(`docs/DEPLOY_SUPABASE.md` step 2), which the owner has not created yet. Credentials come only from environment
variables (`OPENWAR_DB_*`), never from the repository. The Rust `openwar-pgbridge` is removed.

## Status (honest)

Last checked 2026-12-12 in a cloud container: PostgreSQL 16.16 + PostGIS 3.4.2, the `okayscript` compiler built from a
local merge of engine branches `claude/okayscript-web` (3f96b36, SSE) and `claude/okayscript-systems` (21c8c8b, TLS and
crypto). That merge needed two renames in `okay/http.okay`, reported to the engine: both branches define
`Connection.WriteChunk` with different arguments, and a function `http.Stream` clashes with the `Stream` struct.
Node 22, TypeScript 6.0.2, Playwright Chromium.

| Part | State |
|---|---|
| PostgreSQL client in OkayScript (`server/lib/pg.okay`) | Working, 4 tests pass. Parameter type OIDs; TLS (okay.tls) and SCRAM-SHA-256 (okay.crypto): `tests/api_test.sh` passes 69/69 with the server on a TLS-and-SCRAM-only role; wrong password, untrusted CA, wrong host name and plain TCP are refused |
| Migrations runner (`server/lib/migrate.okay`) | Working, tested (applies once, idempotent) |
| Web helpers + rate limiter (`server/lib/web.okay`) | Working, 5 tests pass |
| Territory cells, worldwide (`server/game/territory.okay`) | Working, 4 tests pass |
| Schema: regions, properties, roads, places, areas, players, sessions, ledger, events, settings, audit (`server/migrations` 001–005), all in schema `openwar` | Applied in tests; row level security on every table; api_test checks nothing is created in `public` |
| Accounts, sessions, buy/sell/upgrade, passive income, leaderboard | Working: `tests/api_test.sh` (69 checks, incl. a 20-player purchase race and a server restart) |
| Map data: buildings, roads, areas (water, parks, land use incl. multipolygon relations with holes), search | Working on the test fixture: `tests/api_test.sh` |
| Live events: Server-Sent Events (`GET /api/stream`, `server/game/stream.okay`, engine `okay.http.sse`) | Working: pushed as they happen, `Last-Event-ID` replays missed events (api_test, and the browser test sees another player's purchase in about 0.3 s). Each open stream holds a worker thread (no event loop yet) |
| Message types defined once in OkayScript (`server/game/messages.okay`) | Working: `okay.json.typescript` writes `client/src/generated/messages.ts`; api_test reads every kind of server answer into the OkayScript types with okay.json (strict, all keys required) |
| Browser client (`client/src`, TypeScript, HTML, CSS) | Working: own canvas map renderer (tiled loading with a cache, areas, roads, buildings coloured by owner, road names, pan/inertia/pinch/wheel/double tap/keys), sign-up/sign-in, property panel, buy/sell/upgrade, search, menus, live updates. `tests/ui_test.sh` drives it in headless Chromium on desktop and phone sizes |
| **Worldwide, streamed** (`server/mapper.okay`, `server/lib/fetch.okay`, migration 007) | Working: nothing is imported in advance. A player looking at an unloaded area (zoom 13+) makes the server queue its zoom-14 tiles; `openwar-mapper` downloads each tile once from the Overpass API with OkayScript's own TLS (through an HTTPS proxy when `HTTPS_PROXY` is set), loads it and sends a `map.tile` event; open maps redraw it live. Tested: api_test (fake Overpass), and live: Lyon found with the world search, three real tiles (about 6,500 buildings) streamed in and drawn without a reload. World view below zoom 11 from Natural Earth 1:110m. Places anywhere found with Nominatim on Enter |
| OSM importer (`server/import.okay`) and real data | Working on **real downtown Toronto** (about 2.5 × 2.5 km, `tools/fetch_osm.sh`, OSM data of 2026-12-12 from a public Overpass server): 3,142 properties, 2,153 roads, 1,175 areas, 15 places, imported in 1.5 s |
| Playable? | **Yes, locally:** a release package (`tools/package.sh`, `docs/START.md`) was unpacked, migrated, loaded with downtown Toronto and played by two browser players (sign up, buy a green building, upgrade, the other player sees the owner, income every minute, leaderboard). Runs on the owner's own computer (owner, 2026-12-12: no hosting service; Windows through WSL2, `docs/START.md`); not yet on Supabase |
| Guest play (`010_guests.sql`, `auth.okay` Guest/Claim, SQL API) | Working: "Play as guest" makes a player with a generated name (Guest-4821) and the starting cash; the browser keeps it; "Save progress" turns it into a normal account with everything it owns. Rate-limited per IP; guests idle 30 days are removed daily (pg_cron on Supabase) and their properties go back on the market. Tested: api_test (16 checks), the browser test, and live through Supabase's REST interface (test player removed) |
| Speed (2026-12-12, `011`–`013`, client tile queue) | Measured before/after. Dense downtown buildings tile: query 459 → 30 ms locally, 429 → 271 ms on Supabase; 142 → 98 KB raw, 30.5 → 25.2 KB on the wire (grid coordinates, `enc=q`). First map: all 181 tile requests at once, 11 MB, became visible tiles first (6 at a time), 121 requests, 5.5 MB. Search: any of 7,342 world cities as you type (Natural Earth), about 0.2 s on Supabase, where before only Nominatim after Enter. A searched city: Barcelona streamed in 19 s after picking it (before: still waiting after 7 min behind older tiles); dense Tokyo still over 7 min, limited by the public Overpass server |
| Map in blocks (`017_map_blocks.sql`, 2026-12-12) | Working: tiles come in fixed blocks (2 × 2 buildings, 4 × 4 roads and areas) as cacheable GETs (`public.openwar_tiles` on Supabase, `/api/map/block` on the server). Measured live, downtown Toronto, 1280 × 800: cold 6.5 s / 122 requests / 442 KB → 2.9 s / 26 / 323 KB; warm 4.9 s → 0.7 s (3 KB, the rest from the browser cache). Building tiles carry no names |
| Game balance (`006_balance.sql`, `property.okay`) | First pass for play: a house pays back in about two days of real time (api_test checks under three); level 2 after about three purchases or upgrades. Buildings the player can buy now are green on the map |
| Supabase (the real database, shared with OkayEngine) | **Set up:** role `openwar` (no superuser, owns only schema `openwar`), migrations 001–008 applied, downtown Toronto loaded (3,142 properties, 2,153 roads, 1,175 areas). Done through the Management API over HTTPS, because this cloud container cannot open a PostgreSQL connection (its egress only carries HTTPS); from a normal computer the server connects directly (TLS + SCRAM, tested locally). The role's password is not in the repository: it must be reset and given to the server through `OPENWAR_DB_PASSWORD` |
| Hosted only on Supabase (`docs/SUPABASE_HOSTING.md`, `docs/DEPLOY_SUPABASE.md`) | **Yes:** the page on GitHub Pages; the game API is the OkayScript server compiled to wasm32, running as a Supabase Edge Function (`tools/deploy_edge.sh`; one thread, no JSPI, built by the engine's wasm32 back end); the database, Realtime events, `pg_cron` timers and email sign-in on the same Supabase project. Checked live end to end on 2026-12-12. The SQL API (`009_sql_api.sql` onwards) stays as a fallback and still serves map blocks and the email link |
| WebSockets / HTTPS front | Not needed yet (SSE covers server push); `okay.https` exists now but OpenWar does not serve HTTPS itself yet. No Rust gateway |
| Password hashing / session tokens | `okay.crypto`: Argon2id (at most 4 at once), tokens from `RandomBytes`, SHA-256 stored. Old bcrypt hashes are checked by pgcrypto once and replaced (tested) |
| UI (2026-12-12) | In-game only: no browser pop-ups, context menu, selection or page zoom (`client/src/ui.ts`, `tests/browser/ingame.js`); full screen and a home-screen web app; a design pass (property card with outline, earnings and payback; cash feedback; phone layout); real building names are no longer shown |
| Guests (`015_guest_rules.sql`) | Working: off every leaderboard; a `guest_rules` table says what guests may do (buying is refused with an in-game offer to save progress); cash capped at $25,000 and level at 5 until they save. api_test and the browser test; applied on Supabase and checked live |
| **Movement, phase 1a** (`016_movement.sql`, `docs/MOVEMENT.md`, `client/src/travel.ts`) | Working: a place on the map for every player, walking along the streets (route found in the browser with A*, checked, timed and priced by the server: no teleporting, no cutting across blocks, one journey at a time, a repeated request is not charged twice), travel continues offline (settled on the next read and by a `pg_cron` sweep), cancel, Inspect in person only. Ten travel modes configured in one table, walking open. api_test (26 checks), `tests/browser/move.js`; applied on Supabase and walked live in Toronto. Next: start screen and rent (1b), vehicles and public transport (2), trains and flights (3) |
| **Start, homes, jobs** (`018_start_home.sql`, `docs/PROGRESSION.md`) | Working: start screen (country/city, own city suggested, no prompts), $5,000, a run-down starter flat (houses and apartment buildings of at most 4 floors), rent every minute with eviction after a day unpaid, odd jobs in person (timed, paid on completion, cooldown per building), free return home every 30 min, buying unlocked by level. Guests: 24 h to save, then removed with what they held. api_test (24 checks), `tests/browser/start.js`; applied on Supabase (cron for rent, jobs, guest expiry) and started live in Toronto |
| Bulk city loading (`server/lib/pbf.okay`, `server/pbfload.okay`, `014_bulk_import.sql`, `tools/load_city_centres.sh`) | Working: a PBF reader in OkayScript (counts match pyosmium on BBBike Toronto; 2.4 s). The centres (4 × 4 km) of the 10 biggest cities with extracts are on Supabase, loaded through the Management API at 4.7 GB/hour: 145,051 buildings, 30,617 roads, 7,756 areas; database 35 → 128 MB. All are start cities (`docs/MAP_DATA.md`) |
| Anti-cheat, phase A (`020_anticheat.sql`, `docs/ANTICHEAT.md`) | Working, on OkayGuard's design: request keys on every action (repeats answered once), a per-player rate limit, evidence (`Teleport`, `NoClip`, `CooldownBypass`, `MessageBurst`, `Malformed`, `EconomyDelta`) feeding a risk with a half-life and the ladder up to `RateLimit` (budget halved), hash-chained `ac_incidents`, "a client finding never bans" as a constraint. Both servers. api_test (12 checks); applied on Supabase and checked live. Phase B: reports, bans, appeals, admin page |
| Bills and decline (`021_bills.sql`, PROGRESSION.md section 7) | Working: tax, utilities, maintenance, insurance and building fees charged every minute (pg_cron, lazily on read too); unpaid → condition falls, utilities cut off at 6 h (no income), tax lien at 48 h (no selling or upgrading), seizure at 72 h; warnings as live events with Pay now; repair and renovate in person; the map shows run-down, cut-off and liened buildings. Income rebalanced (a building pays back in about 6 days, was 2). api_test (19 checks), `tests/browser/bills.js`; applied on Supabase |
| Street life, phase 1 (`client/src/street.ts`, `docs/STREET_LIFE.md`) | Working: at zoom 16+ people walk the pavements and police patrol on foot and in cars, all derived in the browser from (zoom-17 tile, 30-second window) and the road data, so every player sees the same people at no cost to the server. Busier by the city's local hour, near shops and offices, and quieter on run-down streets; moods (happy, in a hurry, tired, angry, nervous, drunk late at night); tap someone within 30 m to talk. At most 120 on a desktop and 50 on a phone, on a canvas of their own. `tests/browser/street.js` (two players see the same people); seen live in Tokyo. Next: server events, witnesses, street crime |
| Email sign-in (`022_email_auth.sql`, `client/src/emailauth.ts`) | Working on the SQL API: sign up, sign in and password reset with the Supabase project's own Auth (shared with OkayEngine; only the redirect allow-list was changed), then `POST /api/auth/link` with the Auth token, which Supabase checks, finds or makes the player, or saves the signed-in guest. Player-name accounts still work. api_test (12 checks with Supabase's claims), `tests/browser/email.js` (Auth and REST stood in for). The OkayScript server answers 501 until it can check Supabase's tokens itself |
| Business names (`023_business_names.sql`) | Working: OpenStreetMap's names of buildings are dropped (a trigger keeps importers from bringing them back); every business has a made-up name from our own word lists, chosen by its id; owners rename theirs (filtered: letters, digits and & ' . , - only, no links, a blocklist, a cooldown), and a new owner gets the made-up name back. Homes go by address. Applied on Supabase: 42,453 made-up names, no real ones left. api_test (17 checks), `tests/browser/names.js` |
| One-way roads and traffic (`024_oneway.sql`, `tools/backfill_oneway.sh`) | Working: roads keep OpenStreetMap's oneway (roundabouts and motorways implied) from every importer; map answers carry `o`; arrows on one-way roads from zoom 16; ordinary cars and smaller police cars drive the streets keeping to one-way roads; people as mood-coloured dots. Live: one-way data filled in for Toronto, Buenos Aires and Delhi so far, the other cities when the public Overpass mirror answers (the main Overpass server refuses this host). api_test, `tests/street_unit.mjs` (cars keep to one-way roads) |
| Street life, phase 2 (`025_street_interactions.sql`) | Working: tap a person within 30 m for talk (lines and tips), directions (with the route), gifts (reputation), compliments and insults, errands (paid in person), recruiting, and pickpocket and mug as short games the server sets and checks (seed, difficulty, expiry; answered once; human timing, else `BotTiming` evidence); wanted stars that fade, fines and jail. Server-checked presence, ids and cooldowns; all values are settings; guests may not rob. api_test (40 checks), `tests/browser/street2.js` (both games played for real) |
| A smarter street (`028_street_smarts.sql`) | Working: people and cars walk to places (no mid-block U-turns); notoriety that fades over days and area memory; people who recognise you refuse and call the police; witness reports with a phone over the caller, a countdown, and police who come to the place (caught if still near, by settings); three made-up gangs per area with colours and turf, members in groups, more at night, who fight back; a details panel (occupation, age, carrying, alertness, reaction, risk and reward) and a hover tooltip. api_test, `tests/street_unit.mjs` (routes, ids kept, on the graph, gangs, police response), `tests/browser/street2.js` |
| How people and cars move (`client/src/street.ts`) | Working: everyone follows a whole route on the street graph to a destination (police on foot: a beat; answering a call: the reported place); people on the pavement by street width, crossing at junctions, never through buildings; cars in their lane (left-hand traffic where it applies), one-way streets kept, slower round turns, 9 m behind the car ahead; smooth offset lines, no jumps. `tests/street_sim.mjs` (10 minutes on real Toronto streets: U-turns, off-street, in buildings, wrong side, against one-way, jumps, tailgating all 0, from 200 / 10,725 / 4,810 / 1,983 / 1,933 / 182 before); `?routes=1` draws the routes |
| Map tile cache (`tools/tile_cache.py`, Storage bucket `openwar-osm`) | Working: big cities cut from OpenStreetMap extracts into zoom-16 pieces in a private Storage bucket; the map loader reads them before Overpass (Toronto: 1-2 s a piece instead of 38-53 s). Capped at 1 GB; sources and dates in `docs/MAP_DATA.md`. api_test (cut, serve, load with no Overpass) |
| Places to visit (`029_places.sql`, `docs/PLACES.md`) | Working: 13 kinds (stores, banks, gas stations, garages, hospitals, police stations, pawn shops, job boards, phone shops, car dealers; chop shops and the black market hidden until found) on real buildings, made-up names (brand-checked), hours; a legend with icons, switches and Nearest; a card to go in. In person and open only: bank deposit/withdraw, paying off a wanted level, errands from a job board; the rest hand over goods once the inventory lands. api_test (23 checks), `tests/browser/places.js` (desktop and phone) |
| Inventory (`032_inventory.sql`, `docs/INVENTORY.md`, `client/src/inventory.ts`) | Working: a slot grid from pockets, clothes and bags; six worn slots; weights and stacks; walking slows with the load (and the server's walking time with it); drag and drop with mouse or touch, double-tap, half stacks, drop on the ground, take all; stores sell, pawn shops buy and sell, robbed people's pockets to loot. Every move a checked server request. api_test (23 checks), `tests/browser/inventory.js` (real drags, desktop and phone) |
| The map loads around players on Supabase (`deploy/edge/openwar-map`, `docs/MAP_DATA.md`) | Working: outside the bulk-loaded centres, tiles in view and around the player (and ahead on a journey) are queued; the Edge Function `openwar-map` (the mapper in OkayScript on wasm32) loads them from Overpass with mirrors and backoff, batched, one claimed tile per call, called by the waiting pages. Measured live in Toronto: about 90 s per tile, about 0.5 MB of database per tile |
| Errand mini-games (`030_errand_games.sql`, `client/src/errands.ts`, `docs/STREET_LIFE.md`) | Working: every errand ends with a short game at the place, issued and checked by the server (seed, difficulty, expiry, answered once, human timing, impossible answers as `BotTiming`): parcels to the right door, a shopping list off a shelf, pipes to connect, a dog walk or carrying (timing), papers into trays. Pay by difficulty and score; a fail pays little or nothing and annoys the person. api_test, `tests/browser/errands.js` (all six played on a desktop and a phone) |
| The phone (`031_phone.sql`, `033_phone_items.sql`, `client/src/phone.ts`, `docs/PHONE.md`) | Working: four made-up phones from a flip phone to a modern smartphone, each drawn by the page; bought at a phone shop (places) with part exchange; an inventory item with its weight that works only while it is on you; battery that runs down and charges at home; broken, stolen or lost; calls, texts, map, notes, routes, bank, properties, jobs, market, news, camera by phone, all decided by the server. api_test, `tests/browser/phone.js` |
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
CREATE EXTENSION pgcrypto;` run by a superuser. Password authentication on 127.0.0.1 for the plain run; for the TLS run,
`ssl = on` with a test CA and a `hostssl ... scram-sha-256` role, then `SSL_CERT_FILE=ca.pem OPENWAR_DB_HOST=localhost
OPENWAR_DB_TLS=require OPENWAR_DB_USER=... OPENWAR_DB_PASSWORD=... bash tests/api_test.sh`.

Map data © OpenStreetMap contributors (ODbL 1.0); see `docs/MAP_DATA.md`.

See `docs/OKAYSCRIPT_GAPS.md` for what OkayScript is missing and how each gap is handled.
