# Running OpenWar on Supabase

Supabase is OpenWar's database (owner direction, 2026-12-12). The server connects to it directly over the PostgreSQL
protocol (session pooler), keeps its own accounts (not Supabase Auth) and applies its plain-SQL migrations itself; see
README.md, "Database: Supabase". OkayScript has no TLS yet, so for now the connection goes through `openwar-pgbridge`
with `OPENWAR_DB_TLS=disable` on loopback; when OkayScript TLS lands the server will connect with
`OPENWAR_DB_TLS=require` and the bridge goes away. Put credentials only in environment variables or the host's secret
store.

Status: the steps below have been tested end to end against a local PostgreSQL 16 + PostGIS set up the way Supabase
is (TLS required, SCRAM-SHA-256 passwords). They have **not yet been run against a real Supabase project**.

## What runs where

```
browser ──HTTP──▶ openwar-server (OkayScript) ──plain PG, loopback──▶ openwar-pgbridge (Rust) ──TLS + SCRAM──▶ Supabase Postgres
                  serves client/ and /api/*                           127.0.0.1:6432                           session pooler :5432
```

* **Supabase** holds all game state: the PostgreSQL database with PostGIS and pgcrypto.
* **openwar-server** is a long-running process (worker threads, an income job, Server-Sent Event streams), so it needs a
  small Linux host or container (any VPS, Fly.io, Railway, a Docker host). Supabase Edge Functions cannot run it.
* **openwar-pgbridge** runs next to the server. It handles the TLS and SCRAM authentication Supabase requires, which
  OkayScript's standard library does not provide yet (see `OKAYSCRIPT_GAPS.md`). When OkayScript gains TLS and SCRAM,
  the bridge can be removed and the server can connect directly.

## 1. Create the project

In the Supabase dashboard create a project (choose a region near the players, for example Canada Central for
Toronto) and note:

* the project ref and the database password;
* the **session pooler** connection details from *Connect*:
  host `aws-0-<region>.pooler.supabase.com`, port `5432`, user `postgres.<project-ref>`.
  The session pooler works over IPv4. The direct host `db.<ref>.supabase.co` is IPv6-only unless the IPv4 add-on is
  enabled. Do **not** use the transaction pooler (port 6543): the server relies on session state such as
  transactions spanning several statements and advisory locks.

## 2. Enable the extensions

The project is shared with OkayEngine (whose tables are in `public`); OpenWar uses only the `openwar` schema, which
`openwar-server migrate` creates. Do not set `OPENWAR_DB_SCHEMA=public`; the server refuses it. As of 2026-12-12
pgcrypto 1.3 and PostGIS 3.3.7 are both installed on the project (schema `extensions`), so step 2 is done there.

In the SQL editor (it runs with enough rights to create extensions):

```sql
CREATE EXTENSION IF NOT EXISTS postgis WITH SCHEMA extensions;
CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;
```

The game's SQL calls `ST_*`, `crypt`, `gen_salt`, `digest` and `gen_random_bytes` unqualified; Supabase's default
`search_path` for the `postgres` role includes the `extensions` schema, so no changes are needed.

## 3. Build

```bash
JOBS=4 bash /path/to/okayspacegameengine/okayscript/native/build.sh       # the OkayScript compiler, once
okayscript build server/main.okay -o build/openwar-server
okayscript build server/import.okay -o build/openwar-import
cargo build --release --manifest-path gateway/Cargo.toml                  # gateway/target/release/openwar-pgbridge
```

## 4. Start the bridge

```bash
export PGBRIDGE_UPSTREAM=aws-0-<region>.pooler.supabase.com:5432
export PGBRIDGE_USER=postgres.<project-ref>
export PGBRIDGE_PASSWORD='<database password>'            # from a secret store, never committed
export PGBRIDGE_LOCAL_PASSWORD='<random local password>'
./gateway/target/release/openwar-pgbridge
```

The bridge listens on 127.0.0.1:6432 only. Supabase's certificate chains to a public root, so `PGBRIDGE_CA_FILE` is
not needed.

## 5. Migrate, create the region, import map data

```bash
export OPENWAR_DB_HOST=127.0.0.1 OPENWAR_DB_PORT=6432 OPENWAR_DB_USER=openwar OPENWAR_DB_NAME=postgres
export OPENWAR_DB_PASSWORD="$PGBRIDGE_LOCAL_PASSWORD"
./build/openwar-server migrate
./build/openwar-import region toronto "Toronto" CA -79.6393 43.5810 -79.1152 43.8555
./build/openwar-import load toronto data/toronto/*.json     # Overpass JSON extracts
```

(`OPENWAR_DB_USER` is what the server sends to the bridge; the bridge logs in upstream as `PGBRIDGE_USER`.)

## 6. Run the server

```bash
export PORT=8080 OPENWAR_STATIC=client OPENWAR_TRUST_FORWARDED=1   # TRUST_FORWARDED only behind your own proxy
export OPENWAR_INTERNAL_KEY='<random key>'
./build/openwar-server
```

Put a TLS-terminating reverse proxy (Caddy, nginx, or the platform's load balancer) in front for HTTPS.

## Security notes

* Do not expose Supabase's auto-generated REST API to the game's tables: the server is the only writer and enforces
  every rule. Either keep the tables in a schema not exposed through the Data API, or enable Row Level Security on
  them with no policies (the `postgres` role bypasses RLS, so the server is unaffected).
* Keep the database password and `OPENWAR_INTERNAL_KEY` out of the repository.
