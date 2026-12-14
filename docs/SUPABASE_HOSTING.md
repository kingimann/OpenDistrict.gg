# OpenWar hosted only on Supabase (plan and state, 2026-12-12)

Owner: "i want in browser" — nothing to install, nothing hosted anywhere but Supabase. OkayScript stays the language of
the game logic.

## Target

```
browser ──https──▶ Supabase Edge Function "openwar" (Deno + OkayScript compiled to wasm32: game/api.okay's Handle)
   │                      └──postgres (TLS, pooler)──▶ Supabase Postgres, schema openwar
   └──wss──▶ Supabase Realtime ◀── trigger on openwar.events (realtime.send)
pg_cron ──▶ run_income() every minute (SQL)            pg_cron + pg_net ──▶ Edge Function "openwar-mapper" (later)
```

| Part | State |
|---|---|
| Database: schema `openwar`, role `openwar`, migrations 001–008, Toronto loaded | **Done** on the project |
| Live events: trigger `events_broadcast` → `realtime.send` → topic `openwar` (public) / `openwar:p:<channel_key>` (a player's own); browser client `client/src/realtime.ts` (own code, Phoenix protocol) | **Done and tested live:** an event inserted on Supabase reached a real browser page, which reacted 0.65 s after the insert request (API call included) |
| Income job: `pg_cron` job `openwar-income`, every minute, `run_income(2000)`; `openwar-events-cleanup` daily | **Done**, runs succeed every minute |
| **Game API in SQL, for now** (owner, 2026-12-12: "we can do sql now while we wait for webassembly") | **Live:** `server/migrations/009_sql_api.sql` + `deploy/supabase_api.sql`. The page calls `POST /rest/v1/rpc/openwar_api` with `{method, path, query, body, token}` and gets `{status, body}`, the same paths and JSON as `server/game/api.okay` (each handler's query moved into a SQL function). Tested through the REST interface on the project: sign-up, sign-in, wrong password, me, regions, map buildings/roads/areas, search, buy, buy twice (409), upgrade, owned list, sell, sell again (403), ledger, leaderboard, events, logout; 5 players buying one building at once: 1 bought, 4 got 409; the real page in headless Chromium: map drawn, sign-up worked. Test players removed. New passwords are bcrypt here (the OkayScript server re-hashes them to PBKDF2 at the next sign-in). Switch back: remove `rpc` from `deploy/pages-config.json` once the Edge Function runs |
| Game API as an Edge Function (OkayScript → wasm32, Deno host) | **Waiting for the engine** (wasm session). OpenWar's needs were sent to it: request/response bridge, outbound TCP + TLS to the pooler, sync crypto (SHA-256, HMAC, PBKDF2, Argon2id in libsodium's format), env, clock |
| Map streaming on Supabase | Planned: an Edge Function fetches the Overpass tile; PostgreSQL parses and loads it (keeps Edge CPU low) |
| **Serving the web page** | **GitHub Pages** (owner's choice, 2026-12-12): `.github/workflows/pages.yml` builds `client/` and publishes it with `deploy/pages-config.json` (Supabase URL and publishable key only). **Live** at https://kingimann.github.io/OpenDistrict.gg/ (Pages on, PR #1 merged, 2026-12-12; the repository was renamed from OpenWar to OpenDistrict.gg on 2026-12-14, which moved the page from /OpenWar/); game calls go to the SQL API above |
| One-thread server for Edge (`OPENWAR_THREADS=0`) | **Done and tested** (api_test): serves on the main thread, no migrations, no jobs thread, `/api/stream` answers 501 (Realtime instead), CORS for the Pages origin |
| Password hashing that Edge can do | **Done:** PBKDF2-SHA256, 600,000 rounds (WebCrypto has it; Argon2id is not available there). Older Argon2id and bcrypt hashes are replaced at the next sign-in |

## Serving the web page

* Supabase Storage serves `.html` as `text/plain` on purpose (anti-abuse), so a browser shows source, not the page
  ([Storage: serving assets](https://supabase.com/docs/guides/storage/serving)).
* Edge Functions on the default `*.supabase.co` domain rewrite `text/html` responses to `text/plain`; HTML responses are
  allowed only with a **Custom Domain** ([changelog](https://supabase.com/changelog/29633-xhtml-responses-are-only-allowed-with-a-custom-domain-enabled),
  [development tips](https://supabase.com/docs/guides/functions/development-tips)). The Custom Domain add-on is paid and
  needs a domain the owner controls.
* JavaScript, CSS and JSON are served with their real types; only the HTML document is the problem.

So "only Supabase" needs the **Custom Domain add-on** (owner's decision: cost and a domain). Without it, the one HTML
file has to come from somewhere else (any static host), while everything else stays on Supabase.

## What the owner must do once

1. **Turn on Pages:** GitHub, repository kingimann/OpenDistrict.gg, Settings, Pages, "Build and deployment", Source:
   **GitHub Actions**. (The repository is public, so Pages is free.)
2. **Merge PR #1** into the default branch: the workflow publishes on pushes to it (GitHub only lets the default branch
   deploy to the github-pages environment). The page is then at https://kingimann.github.io/OpenDistrict.gg/.

## What the page can do before the Edge Function exists

It loads, shows the world map outline and the sign-up form, and is connected to Supabase Realtime. Everything that
needs the game API (signing in, the city map, buying) fails with "server not reachable" until the OkayScript server
runs as the Edge Function "openwar" (deployed with `--no-verify-jwt`, since players send OpenWar session tokens, not
Supabase JWTs).

## Applying migrations and deploying (state, 2026-12-14)

* **Migrations** are applied one file at a time through the Management API's SQL endpoint (`POST
  /v1/projects/<ref>/database/query`), each in one transaction as the `openwar` role (it owns every OpenWar table and
  function): `BEGIN; SET LOCAL ROLE openwar; SET LOCAL search_path TO openwar, public, extensions; <file>; INSERT INTO
  openwar.schema_migrations (name) VALUES ('<file>'); COMMIT;`. PostGIS and pgcrypto are in the `extensions` schema
  there. Before 2026-12-14 the project had stopped at 034 (030, 031, 033 and 035–040 were missing: the access token had
  expired); they were applied then, out of order after 032/034, which was checked first on a copy (every function and
  table the same as applying in order, apart from the order of the `street_request` wrappers, whose paths do not
  overlap).
* **042** keeps a hash of each email account's email. Accounts linked before it were filled in once as `postgres`
  (which can read `auth.users`): `UPDATE openwar.players p SET email_hash = openwar.auth_email_hash(a.email) FROM
  auth.users a WHERE p.auth_user = a.id AND p.email_hash IS NULL`.
* **The Edge Function** is built and deployed with `tools/deploy_edge.sh`, with `OKAYSCRIPT` pointing at the compiler
  from OkaySpaceGameEngine (`okayscript/native/build.sh --compiler-only`, then `okayscript/native/build/okayscript`).
  Check it with `curl https://<ref>.supabase.co/functions/v1/openwar/__edge?try=/healthz` (`restarts` counts how often
  the server ended and was started again).
* **"the server program has ended (exit code 70)"** (2026-12-14): the server panicked in `lib/pg.okay` copying a
  database message by slicing a string, which checks UTF-8 character boundaries; protocol bytes (a BackendKeyData's
  random key, a read ending inside a character) are not text. Fixed by copying bytes (`PutBytes`), and
  `deploy/edge/openwar/index.ts` now starts the server again if it ever ends, instead of the isolate answering 503
  until Supabase recycles it.
