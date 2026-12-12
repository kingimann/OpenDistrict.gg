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
| Game API as an Edge Function (OkayScript → wasm32, Deno host) | **Waiting for the engine** (wasm session). OpenWar's needs were sent to it: request/response bridge, outbound TCP + TLS to the pooler, sync crypto (SHA-256, HMAC, PBKDF2, Argon2id in libsodium's format), env, clock |
| Map streaming on Supabase | Planned: an Edge Function fetches the Overpass tile; PostgreSQL parses and loads it (keeps Edge CPU low) |
| **Serving the web page** | **Blocked by Supabase policy**, see below |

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
