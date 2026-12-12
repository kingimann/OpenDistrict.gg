# OkayScript gaps found while building OpenWar

Most important first. Items marked **new** came from moving to a real-world map that works like Google Maps
(OpenStreetMap data, vector tiles, smooth pan and zoom, loading data as the player moves).

## Owner direction (2026-12-12)

All backend systems and game logic in OkayScript; the browser client in TypeScript, HTML and CSS (OkayScript has no
browser target), talking to the server only through message types defined once in OkayScript
(`server/game/messages.okay` → `okay.json.typescript` → `client/src/generated/messages.ts`). No Rust gateway: TLS and
WebSockets come from OkayScript features being built in OkaySpaceGameEngine. Third-party code only for cryptography.
New gaps are posted on OkaySpaceGameEngine issue #422 (the 2026-12-12 ones were posted there by the coordinating session).

## Priority list

State as of 2026-12-12, compiler from engine branch `claude/okayscript-web` (05efb80). "Done" means replaced in
OpenWar and tested here.

| # | Gap | Why OpenWar needs it | State / today's workaround |
|---|---|---|---|
| 1 | wasm32 target, JavaScript/DOM interop, Canvas bindings | The map renderer runs in the browser | **Settled by the owner:** the client is TypeScript (`client/src`); our own canvas renderer, no map library. Types shared through `okay.json.typescript` |
| 2 | Thread-safe stdlib tables and read-only slices | A threaded server | **Open** (checked 2026-12-12 on `claude/okayscript-web` 05efb80 and `claude/okayscript-unify` b9dc64d: `ParseF64` in a spawned thread is refused, OS2084 on `kPow10`). Workarounds stay: `server/lib/num.okay`, `server/lib/jsonbody.okay`, DNS on the main thread, JSON built in SQL. Expected from engine `claude/okayscript-unify` |
| 3 | TLS (client and server) | The database is Supabase, which requires TLS; also HTTPS and OSM downloads | **Done for the database** with `okay.tls` (engine PR #1757, not merged; built from a local web+systems merge): `pg.okay` SSLRequest + `tls.StartClient`, tested locally (TLS 1.3, verification failures refused). Rust `openwar-pgbridge` removed. HTTPS serving and downloads not switched yet |
| 4 | Vetted crypto: SHA-1/SHA-256, HMAC, secure random, password hashing, SCRAM | Passwords, sessions, Supabase's SCRAM-SHA-256 database login | **Done** with `okay.crypto` (#1757): Argon2id passwords, random tokens, SHA-256 token hashes, SCRAM-SHA-256 in `pg.okay` (PBKDF2/HMAC/SHA-256 from okay.crypto; only the message exchange is ours). pgcrypto remains only to check old bcrypt hashes once |
| 5 | Streaming HTTP responses (chunked writes, SSE) | Push game events to players | **Done:** `okay.http.sse` (engine #1749); `GET /api/stream` replaced the long poll. Tested |
| 6 | WebSockets | Real-time multiplayer (two-way) | Not needed yet: SSE plus POST covers it. Engine framing exists; handshake waits on crypto. No Rust gateway |
| 7 | **new** Many idle connections without a thread each (an event loop: epoll/poll readiness in okay.net, a non-blocking okay.http connection) | Every open SSE stream (and later WebSocket) holds an OS thread for minutes; thousands of players means thousands of threads | Streams capped at half the workers; each stream ends after 10 minutes and the browser reconnects (`Last-Event-ID`). Posted on #422 (routed to the engine web branch as its next item) |
| 8 | zlib / gzip | `.osm.pbf`; gzip map data | Overpass JSON only; map answers uncompressed |
| 9 | Protocol Buffers | `.osm.pbf`, vector tiles | Not needed by the current client (it reads the game's JSON) |
| 10 | Streaming reads of huge files | Large OSM extracts | Import in small boxes |
| 11 | Geometry library | Footprints, areas, territories | PostGIS does it |
| 12 | HTTPS-capable HTTP client (needs #3) | Importer downloads | `curl` |
| 13 | HTTP server features: gzip, `ETag`/`If-None-Match`, `Cache-Control` for API answers | Caching map tiles | Map tiles are cached in the browser's memory only |
| 14 | `okay.dylib` in Linux executables; threads in `--emit obj` | Linking libraries | Engine `claude/okayscript-systems` |
| 15 | Unix domain sockets | Local PostgreSQL without TCP | TCP loopback |
| 15a | **new** Engine branches `claude/okayscript-web` and `claude/okayscript-systems` conflict in `okay/http.okay`: both add `Connection.WriteChunk` (web: `(ref Stream, data)` for SSE; systems: `(data)` for request bodies), and systems' function `http.Stream(own Connection, method)` clashes with web's `struct Stream` (OS2004 / OS2005) | OpenWar needs both (SSE and TLS) | **Fixed on the engine side** the same way (`WriteRequestChunk`, `StreamBody`; systems commit cedaaa098, per the coordinator). OpenWar was built from a local merge with those renames until then |
| 15b | **new** `okay.base64` decoding cannot run on a spawned thread (OS2084: `urlTable`/`stdTable` module arrays) | SCRAM runs when a worker thread reconnects to the database | A table-free base64 in `pg.okay` until the unify branch makes the tables const (routed there) |
| 15c | **new** A stripped OkayScript executable crashes at start: `strip openwar-import` then running it gives a segmentation fault before `main` prints anything (hosted linux-x64 build from web+systems; the unstripped file works) | Smaller release binaries | `tools/package.sh` does not strip (release is 708 KB compressed anyway) |
| 15d | **new** `okay.http` panics reading a response body whose read buffer ends inside a multi-byte UTF-8 character: `Connection.Take` (and three similar places, http.okay lines 589, 664, 740, 1022 on the web+systems merge) slice raw bytes with `s[a..b]`, which checks character boundaries ("string slice not on a character boundary"). Any non-ASCII body (Overpass JSON with place names) can crash the program | Downloading map tiles | Patched to `ByteRange` in the local engine build; reported. Must be fixed in the engine before building from main |
| 15e | **new** `okay.https` has no proxy support (`HTTPS_PROXY`/CONNECT) | The cloud container reaches the internet only through an HTTPS proxy | `server/lib/fetch.okay` opens the CONNECT tunnel itself, then `tls.StartClient` |
| 15f | **new** (Windows build dropped by the owner, 2026-12-12; kept for the record) `okay.tls` on windows-x64: every function throws `NotSupported` ("SChannel is not done yet", tls.okay:166). Everything else OpenWar needs compiles for windows-x64 (server, mapper, launcher; okay.crypto loads libsodium.dll and the system's bcrypt.dll) | The owner wants a double-click Windows build; Supabase and Overpass both need TLS | `tools/package_windows.sh` builds OpenWar.zip, but it cannot connect until okay.tls works on Windows. Needed: `tls.StartClient` (client only) over SChannel, or loading OpenSSL DLLs shipped next to the program |
| 15g | **new** `okay.process.Start` on Linux gives the child the environment the program started with, not the one changed by `os.SetEnv` (`SpawnWith` uses `Envp()`, the start stack, though the module comment says the changed copy is used) | A launcher passing settings to the server | The programs read `openwar.env` themselves (`app.LoadEnvFile`) |
| 16a | **new** `okay.db.postgres` (engine PR #1752, 402cfb5) cannot run on a spawned thread: reading a float8/numeric calls `ParseF64` (OS2084, `kPow10`) | OpenWar runs every query on worker threads, so it cannot switch from `server/lib/pg.okay` until #2 is fixed. Checked 2026-12-12: works on the main thread (`SELECT $1::float8 * 2` gives 2.5), refused when spawned | Keep `server/lib/pg.okay` (its own number parsing, `lib/num.okay`). Also: #1752 is not on the web branch, so a build needs both merged |
| 16 | Shared modules outside the program folder | Reusable libraries | Libraries in `server/lib` (engine `claude/okayscript-workflow`); `pg.okay`/`migrate.okay` move to engine `claude/okayscript-db` when it lands |
| 17 | Irritations: `panic` takes only a literal; `@test` cannot throw; one `catch` per `try`; a dropped `spawn` handle joins its thread | Boilerplate, a start-up hang | Engine `claude/okayscript-unify` |

Not a language gap: in the current cloud environment the OSM download hosts are allowed but connections are reset, so
real Toronto data has not been imported yet.

## Details (found earlier)

| Gap | Effect on OpenWar | Handling |
|---|---|---|
| No cryptography (hashes, HMAC, password hashing, secure random) | Password hashing, PostgreSQL SCRAM login, WebSocket handshake | Passwords: bcrypt via PostgreSQL pgcrypto. Tokens: pgcrypto gen_random_bytes, stored as SHA-256. DB login: trust/password on loopback. WebSockets: not used (SSE). |
| No TLS | No HTTPS server or client | The host terminates HTTPS; OSM downloads fetched with curl. (The planned Rust gateway is cancelled.) |
| okay.http cannot stream a response (SSE, chunked writes) | No server push from OkayScript | **Fixed** by engine #1749 (`StartStream`/`WriteChunk`, `okay.http.sse`); OpenWar uses it. |
| okay.dylib refused in Linux executables; threads not supported in `--emit obj` objects | Cannot link libsodium/libpq | Waiting for engine `claude/okayscript-systems`. |
| No Unix domain sockets in okay.net | No peer auth to PostgreSQL | TCP loopback. |
| Stdlib tables not usable from threads: `ParseF64`, float printing, `math.Log/Exp/...` (mutable module arrays), DNS id counter in okay.net | A threaded server could not compile | Worked around in OpenWar (the language is improved separately): `server/lib/num.okay` parses and formats numbers without tables; the DB host is resolved once on the main thread; `server/lib/jsonbody.okay` reads request bodies without okay.json. A fix was sketched on engine branch `claude/okayscript-const-array-threads` (not a PR). |
| Constant arrays cannot be passed as slices (no read-only slices) | 5 math tables (Erfc, LogGamma, SinPi, CosPi) still not thread-safe | Open: needs read-only slices in the language. |
| okay.json's reader calls ParseF64 (unknown numeric keys), so `json.Read` cannot run on a spawned thread | Request bodies | `server/lib/jsonbody.okay` (done, tested). |
| `panic` takes only a literal; `@test` functions cannot throw | Test boilerplate | Print, then panic with a literal. |
| Only one `catch` per `try` | Nested try blocks | Nested. |
| No package/import path for shared modules outside the program folder | Libraries live in `server/lib` | Kept general-purpose so they can move into the standard library. |

## Rust stand-ins

None left: `gateway/` (`openwar-pgbridge`, TLS + SCRAM for Supabase) was removed on 2026-12-12 once `pg.okay` did both
with `okay.tls` and `okay.crypto`. The row below is kept for history.

## (removed) Rust stand-ins

| Rust part | Stands in for | Tested |
|---|---|---|
| `gateway/src/pgbridge.rs` (`openwar-pgbridge`) | TLS and SCRAM-SHA-256 in the OkayScript PostgreSQL client, needed for Supabase | Earlier session: `tests/api_test.sh` passed (30/30) with the server going through the bridge to a local PostgreSQL that requires TLS (test CA) and SCRAM-SHA-256. Not yet run against a real Supabase project. Uses the vetted `postgres-protocol` (SCRAM) and `rustls` crates (cryptography only, which the owner allows). Not re-run on 2026-12-12. Remove when OkayScript has TLS and `okay.crypto`. |

## Found in our own libraries (not language gaps)

| Problem | Fix |
|---|---|
| `pg.okay` sent every parameter as untyped text, so PostgreSQL guessed `integer` for a double in `$5 * 4` | Fixed 2026-12-12: Parse now carries type OIDs (int8, float8, bool). Posted on #422; carried into engine PR #1752 (`okay.db.postgres`). Switch to it and delete `pg.okay` once it merges |
