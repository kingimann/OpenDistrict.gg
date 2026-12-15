# Running OpenWar on Supabase

Supabase is OpenWar's database (owner direction, 2026-12-12). It is the **same project as OkayEngine**
(ref `tgthoueacrlanpojxoen`, us-east-2, PostgreSQL 17), whose tables live in `public`; OpenWar lives only in the
schema `openwar`.

```
browser ──HTTP(S)──▶ openwar-server (OkayScript) ──PostgreSQL over TLS, SCRAM-SHA-256──▶ Supavisor session pooler ──▶ Supabase Postgres
```

* The server talks to PostgreSQL directly with its own client (`server/lib/pg.okay`): TLS through `okay.tls` (the
  system's OpenSSL, certificate chain and host name verified), SCRAM-SHA-256 with `okay.crypto`. No Rust bridge.
* Use the **session pooler** (port 5432): the server keeps transactions across statements, `SET search_path` and
  advisory locks. Not the transaction pooler (6543). The direct host `db.<ref>.supabase.co` is IPv6-only.
* Accounts: OpenWar's own (player name and password), or **email through the project's Supabase Auth**
  (`022_email_auth.sql`, owner 2026-12-12: "Share Supabase sign-in"). Auth is shared with OkayEngine, so the only Auth
  setting changed for OpenWar is the redirect allow-list: `https://kingimann.github.io/OpenWar/` and
  `https://kingimann.github.io/OpenWar/*` were added (and the same for `https://kingimann.github.io/OpenDistrict.gg/` after the repository was renamed, 2026-12-14) (for password-reset and confirmation links); nothing else. The page
  passes `redirect_to`. Each Auth user that plays has one `openwar.players` row (`auth_user`). Project-wide on
  2026-12-12: email confirmation is off (sign-ups are confirmed at once, so an email address is not proven) and Auth
  uses Supabase's built-in mailer (a few emails an hour for the whole project): both are the project owner's call.
* Credentials only in environment variables or the host's secret store; never in the repository or a chat.

## 1. Extensions (done on 2026-12-12)

`pgcrypto` 1.3 and `postgis` 3.3.7 are installed in the `extensions` schema. pgcrypto is still used for one thing:
checking bcrypt hashes of accounts made before the switch to Argon2id (each is replaced at its next sign-in).

## 2. A role for the game (done on 2026-12-12 through the Management API)

OpenWar should not log in as the project's `postgres` user. In the SQL editor (choose a long random password and
keep it in a secret store):

```sql
CREATE ROLE openwar LOGIN PASSWORD '<random password>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
COMMENT ON ROLE openwar IS 'OpenWar game server: owns schema openwar only';
CREATE SCHEMA IF NOT EXISTS openwar AUTHORIZATION openwar;
REVOKE ALL ON SCHEMA openwar FROM PUBLIC;
GRANT USAGE ON SCHEMA extensions TO openwar;
```

The role owns its schema and nothing else; it cannot read or change OkayEngine's tables in `public`. (Creating the
schema with `AUTHORIZATION openwar` needs the admin to be a member of the role on PostgreSQL 16+: `GRANT openwar TO
current_user` first.) The password set on 2026-12-12 was random and kept only in the build container, which is
temporary: **set a new one** (`ALTER ROLE openwar PASSWORD '...'` in the SQL editor) and put it in `openwar.env`.

Migrations 001–007 were applied and downtown Toronto loaded on 2026-12-12; `./run.sh migrate` finds nothing to do.

## 2b. Realtime and scheduled jobs (done on 2026-12-12)

Run once by an admin (the SQL editor or the Management API), after migration 008:

```sql
GRANT USAGE ON SCHEMA realtime TO openwar;
GRANT EXECUTE ON FUNCTION realtime.send(jsonb, text, text, boolean) TO openwar;
GRANT INSERT ON realtime.messages TO openwar;      -- realtime.send runs with the caller's rights
CREATE POLICY openwar_broadcast ON realtime.messages FOR INSERT TO openwar
    WITH CHECK (extension = 'broadcast' AND private = false AND (topic = 'openwar' OR topic LIKE 'openwar:%'));
CREATE EXTENSION IF NOT EXISTS pg_cron;
SELECT cron.schedule('openwar-income', '* * * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT run_income(2000)$job$);
SELECT cron.schedule('openwar-guest-cleanup', '41 3 * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT cleanup_guests(30)$job$);   -- after migration 010
SELECT cron.schedule('openwar-travel-settle', '* * * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT travel_settle_all()$job$);   -- after migration 016
SELECT cron.schedule('openwar-events-cleanup', '17 4 * * *',
    $job$DELETE FROM openwar.events WHERE created_at < now() - interval '2 days'$job$);
SELECT cron.schedule('openwar-street-cleanup', '53 4 * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT street_cleanup()$job$);   -- after migration 025
SELECT cron.schedule('openwar-training-settle', '* * * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT training_settle_all()$job$);   -- after migration 039
SELECT cron.schedule('openwar-anticheat', '*/10 * * * *',
    $job$SET search_path TO openwar, public, extensions; SELECT ac_tick()$job$);   -- after migration 071 (it tries itself)
```

The browser then needs `client/config.json`: `{"realtime": {"url": "wss://<ref>.supabase.co/realtime/v1/websocket",
"key": "<publishable key>"}}` (the publishable key is public by design). Without it the client uses the native
server's SSE stream. With the pg_cron income job, a native server's own income runs are harmless (each property is
paid for the time since it was last paid).

## 3. Build

```bash
JOBS=4 bash /path/to/okayspacegameengine/okayscript/native/build.sh   # a compiler with okay.tls/okay.crypto (#1757) and okay.http.sse (#1749)
(cd server && okayscript build main.okay -o ../build/openwar-server && okayscript build import.okay -o ../build/openwar-import)
bash tools/build_client.sh
```

## 4. Migrate, add the region, import map data

```bash
export OPENWAR_DB_HOST=aws-1-us-east-2.pooler.supabase.com OPENWAR_DB_PORT=5432
export OPENWAR_DB_USER=openwar.tgthoueacrlanpojxoen OPENWAR_DB_NAME=postgres OPENWAR_DB_TLS=require
export OPENWAR_DB_PASSWORD=...        # from the secret store
./build/openwar-server migrate        # creates/uses schema openwar; refuses if the current schema is anything else
./build/openwar-import region toronto "Toronto" CA -79.6393 43.5810 -79.1152 43.8555
./build/openwar-import load toronto data/toronto/*.json
```

## 5. Run

Same variables plus `OPENWAR_LISTEN=0.0.0.0 OPENWAR_PORT=8080 OPENWAR_STATIC=client OPENWAR_TRUST_FORWARDED=1`
behind a host that terminates HTTPS. `./build/openwar-server` needs a long-running Linux host (worker threads, the
income job, event streams); Supabase Edge Functions cannot run it.

### As an Edge Function (wasm32): live since 2026-12-12

The game's API is the OkayScript server itself, compiled to wasm32 and running as the Edge Function `openwar`
(`https://<ref>.supabase.co/functions/v1/openwar/api/...`). `deploy/pages-config.json` points the page at it (`api`);
map blocks (cacheable GETs) and the email link (which needs Supabase's check of the Auth token) still go through
Supabase's REST layer (`supabase`). To go back to the SQL API, put `"rpc": {"url": ".../rest/v1/rpc/openwar_api", "key":
...}` back in the page config: it wins over `api`.

* **Deploy:** `OKAYSCRIPT=<compiler> tools/deploy_edge.sh` builds with `--target wasm32 --no-threads --no-jspi` (engine
  PR #1776: Supabase's Edge Runtime 1.79.1, Deno 2.1.4, V8 11.6, has neither JSPI nor shared WebAssembly memory) and
  deploys through the Management API with the JWT check off. `deploy/edge/openwar/index.ts` takes `/openwar` off the
  path and answers `GET /openwar/__edge?try=/healthz` with what the runtime offers and the server's recent output.
* **Settings** are function secrets: `OPENWAR_DB_HOST` (the session pooler), `OPENWAR_DB_PORT` 5432,
  `OPENWAR_DB_USER` `openwar.<ref>`, `OPENWAR_DB_NAME` postgres, `OPENWAR_DB_TLS` require, `OPENWAR_THREADS` 0,
  `OPENWAR_DB_CONNECTIONS` 1, `OPENWAR_TRUST_FORWARDED` 1, and `OPENWAR_DB_PASSWORD` (the `openwar` role's password,
  reset to a new random value on 2026-12-12 and kept only there). TLS to the pooler is Deno's (`Deno.startTls`); no
  extra CA was needed (`OPENWAR_DB_CA` adds one if ever).
* **Clock:** the runtime has no `performance.timeOrigin`; the engine's loader falls back to `Date.now()` (engine
  #1776; before it, Unix time was NaN and the first answer aborted the program).
* **Checked live** (2026-12-12, desktop and phone): guest, start screen, rented home, a walk with the route and arrival,
  street life, buying a house (a repeated request answered once), bills, insurance, the owner's property card. 0.3 to
  0.5 s a request; one database connection per isolate, opened on first use and checked after 5 s idle.

## Data API

Every OpenWar table has row level security with no policies, and the `anon` and `authenticated` roles have no rights
on schema `openwar` (`004_lockdown.sql`, scoped to the current schema), so Supabase's Data API cannot read game data.
Checked in a rolled-back dry run on the project on 2026-12-12.
