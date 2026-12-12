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
  `https://kingimann.github.io/OpenWar/*` were added (for password-reset and confirmation links); nothing else. The page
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

### As an Edge Function (wasm32): deployed 2026-12-12, does not run there yet

Tried on the project with engine main (5700196): `deploy/edge/openwar/index.ts`, `openwar.wasm` (728 KB) and the
loader, deployed through the Management API (`functions/deploy?slug=openwar`, `verify_jwt` false, the wasm as a static
file), with the `OPENWAR_*` settings as function secrets (the `openwar` role's password was reset to a new random value
kept only there). `GET /functions/v1/openwar/__edge` answers what the runtime offers:

    {"suspending":"undefined","promising":"undefined","deno":"supabase-edge-runtime-1.79.1 (compatible with Deno v2.1.4)",
     "v8":"11.6.189.12","started":false,"failed":"TypeError: Creating a shared memory is not supported"}

So two things stop it: the module asks for shared memory (the server is built with threads), and the runtime has no
JSPI (`WebAssembly.Suspending`), which the loader needs for every call that waits (sockets, TLS, DNS, crypto). Until
the engine has a build without shared memory and a way to wait without JSPI (or Supabase's runtime gets JSPI), the
game stays on the SQL API; the function answers 503 meanwhile. The loader's `serveOkayScript` also passed no TLS to the
program (its `net` had no `startTls`); the deployed copy adds `startTls` from Deno (with `OPENWAR_DB_CA` as an extra
trusted CA if set). Reported to the engine's wasm session.


Built with `okayscript build --target wasm32 server/main.okay -o openwar.wasm` (writes `openwar.wasm` and the loader
`openwar.js`; needs a compiler with the engine's wasm server work and `okay.http.sse`). Set `OPENWAR_THREADS=0`:
requests are served one at a time, pg_cron does the timed work and Supabase Realtime carries events. In that mode the
database is connected on first use and again after any failure, so a database that is down at start or goes away later
gives `503` answers instead of ending the program (an ended `main` would end the function's server until a cold start).
Still to check on a real deploy: that the Edge Runtime has JSPI (`typeof WebAssembly.Suspending` is not
`"undefined"`), and how the `.wasm` is bundled with the function (`static_files` in `supabase/config.toml`, per
Supabase's docs). Deploy with `--no-verify-jwt`; `OPENWAR_DB_PASSWORD` goes in as a function secret.

## Data API

Every OpenWar table has row level security with no policies, and the `anon` and `authenticated` roles have no rights
on schema `openwar` (`004_lockdown.sql`, scoped to the current schema), so Supabase's Data API cannot read game data.
Checked in a rolled-back dry run on the project on 2026-12-12.
