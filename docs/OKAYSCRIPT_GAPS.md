# OkayScript gaps found while building OpenWar

| Gap | Effect on OpenWar | Handling |
|---|---|---|
| No cryptography (hashes, HMAC, password hashing, secure random) | Password hashing, PostgreSQL SCRAM login, WebSocket handshake | Passwords: bcrypt via PostgreSQL pgcrypto. Tokens: pgcrypto gen_random_bytes, stored as SHA-256. DB login: trust/password on loopback. WebSockets: Rust gateway (planned). |
| No TLS | No HTTPS server or client | Rust gateway terminates TLS (planned); OSM downloads fetched with curl. |
| okay.http cannot stream a response (SSE, chunked writes) | No server push from OkayScript | Long polling now; WebSockets in the Rust gateway (planned). |
| okay.dylib refused in Linux executables; threads not supported in `--emit obj` objects | Cannot link libsodium/libpq or embed the server in Rust | Rust runs as a separate process (gateway). |
| No Unix domain sockets in okay.net | No peer auth to PostgreSQL | TCP loopback. |
| Stdlib tables not usable from threads: `ParseF64`, float printing, `math.Log/Exp/...` (mutable module arrays), DNS id counter in okay.net | A threaded server could not compile | FIXED on engine branch `claude/okayscript-const-array-threads`: race checker skips `const` arrays, tables made `const`, DNS counter `threadlocal`. |
| Constant arrays cannot be passed as slices (no read-only slices) | 5 math tables (Erfc, LogGamma, SinPi, CosPi) still not thread-safe | Open: needs read-only slices in the language. |
| `panic` takes only a literal; `@test` functions cannot throw | Test boilerplate | Print, then panic with a literal. |
| Only one `catch` per `try` | Nested try blocks | Nested. |
| No package/import path for shared modules outside the program folder | Libraries live in `server/lib` | Kept general-purpose so they can move into the standard library. |
