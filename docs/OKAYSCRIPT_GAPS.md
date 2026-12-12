# OkayScript gaps found while building OpenWar

Most important first. Items marked **new** came from moving to a real-world map that works like Google Maps
(OpenStreetMap data, vector tiles, smooth pan and zoom, loading data as the player moves).

## Priority list

| # | Gap | Why OpenWar needs it | Today's workaround |
|---|---|---|---|
| 1 | **new** wasm32 target, JavaScript/DOM interop, WebGL (or Canvas 2D) bindings, `fetch`, pointer/touch/wheel events | The map renderer runs in the browser; to write it in OkayScript the language must run there | Renderer in JavaScript (a library such as MapLibre GL) |
| 2 | Thread-safe stdlib tables and read-only slices | A threaded server; see the detailed table below | `server/lib/num.okay`, `server/lib/jsonbody.okay`, DNS on the main thread |
| 3 | TLS (client and server) | HTTPS, Supabase login, downloading OSM data | Rust `openwar-pgbridge`; `curl` for downloads |
| 4 | Vetted crypto: SHA-1/SHA-256, HMAC, secure random, password hashing, SCRAM | Passwords, sessions, Supabase login, WebSocket handshake | pgcrypto in PostgreSQL; Rust bridge for SCRAM |
| 5 | Streaming HTTP responses (chunked writes, SSE) | Push game events to players | Long polling |
| 6 | WebSockets | Real-time multiplayer | Long polling; Rust gateway planned |
| 7 | **new** zlib / gzip (inflate and deflate) | `.osm.pbf` files are zlib-compressed; map tiles should be sent gzipped | Overpass JSON only; tiles uncompressed |
| 8 | **new** Protocol Buffers encode/decode | Reading `.osm.pbf`; Mapbox Vector Tiles are protobuf | PostGIS `ST_AsMVT` builds tiles |
| 9 | **new** Streaming reads of huge files: streaming JSON reader, buffered or memory-mapped file reads | Toronto is hundreds of MB of OSM JSON; Ontario `.osm.pbf` is about 800 MB; the importer loads whole files | Import in small bbox pieces |
| 10 | **new** Geometry library: validity/repair, clipping to tile bounds, simplification, point-in-polygon, area, multipolygon ring assembly | Building footprints, parks, water (Lake Ontario is a multipolygon), neighbourhood territories | PostGIS does all of it |
| 11 | **new** HTTPS-capable HTTP client (needs #3) | The importer should download OSM data itself | `curl` |
| 12 | **new** HTTP server features: gzip `Content-Encoding`, `ETag`/`If-None-Match`, `Cache-Control`, `Range` requests | Serving and caching map tiles | Not done yet |
| 13 | C library calls/linking: `okay.dylib` refused in Linux executables; threads not supported in `--emit obj` | Using libpq/libsodium/zlib, or embedding the server in Rust | Rust runs as a separate process |
| 14 | Unix domain sockets in `okay.net` | Local PostgreSQL connection without TCP | TCP loopback |
| 15 | Shared modules outside the program folder (package/import path) | Reusable libraries | Libraries live in `server/lib` |
| 16 | Irritations: `panic` takes only a literal; `@test` functions cannot throw; one `catch` per `try`; a dropped `spawn` handle silently joins its thread (deadlocked the server at start-up) | Boilerplate and a hard-to-find hang | Print then literal panic; nested `try`; keep handles in a `List` |

Not a language gap: in the current cloud environment the OSM download hosts are allowed but connections are reset, so
real Toronto data has not been imported yet.

## Details (found earlier)

| Gap | Effect on OpenWar | Handling |
|---|---|---|
| No cryptography (hashes, HMAC, password hashing, secure random) | Password hashing, PostgreSQL SCRAM login, WebSocket handshake | Passwords: bcrypt via PostgreSQL pgcrypto. Tokens: pgcrypto gen_random_bytes, stored as SHA-256. DB login: trust/password on loopback. WebSockets: Rust gateway (planned). |
| No TLS | No HTTPS server or client | Rust gateway terminates TLS (planned); OSM downloads fetched with curl. |
| okay.http cannot stream a response (SSE, chunked writes) | No server push from OkayScript | Long polling now; WebSockets in the Rust gateway (planned). |
| okay.dylib refused in Linux executables; threads not supported in `--emit obj` objects | Cannot link libsodium/libpq or embed the server in Rust | Rust runs as a separate process (gateway). |
| No Unix domain sockets in okay.net | No peer auth to PostgreSQL | TCP loopback. |
| Stdlib tables not usable from threads: `ParseF64`, float printing, `math.Log/Exp/...` (mutable module arrays), DNS id counter in okay.net | A threaded server could not compile | Worked around in OpenWar (the language is improved separately): `server/lib/num.okay` parses and formats numbers without tables; the DB host is resolved once on the main thread; `server/lib/jsonbody.okay` (in progress) reads request bodies without okay.json. A fix was sketched on engine branch `claude/okayscript-const-array-threads` (not a PR). |
| Constant arrays cannot be passed as slices (no read-only slices) | 5 math tables (Erfc, LogGamma, SinPi, CosPi) still not thread-safe | Open: needs read-only slices in the language. |
| okay.json's reader calls ParseF64 (unknown numeric keys), so `json.Read` cannot run on a spawned thread | Request bodies | `server/lib/jsonbody.okay` (in progress). |
| `panic` takes only a literal; `@test` functions cannot throw | Test boilerplate | Print, then panic with a literal. |
| Only one `catch` per `try` | Nested try blocks | Nested. |
| No package/import path for shared modules outside the program folder | Libraries live in `server/lib` | Kept general-purpose so they can move into the standard library. |

## Rust stand-ins (to be replaced when OkayScript has the feature)

| Rust part | Stands in for | Tested |
|---|---|---|
| `gateway/src/pgbridge.rs` (`openwar-pgbridge`) | TLS and SCRAM-SHA-256 in the OkayScript PostgreSQL client, needed for Supabase | `tests/api_test.sh` passes (30/30) with the server going through the bridge to a local PostgreSQL that requires TLS (test CA) and SCRAM-SHA-256. Not yet run against a real Supabase project. Uses the vetted `postgres-protocol` (SCRAM) and `rustls` crates. |
