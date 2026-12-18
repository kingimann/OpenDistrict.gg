# OpenDistrict game server

The live, server-authoritative match server (owner, 2026-12-18: "I want server to have final say not player. Players
shouldn't be able to change anything or have the final say."). Zombie mode and the extraction raids of the yard and the
farm run on it (mode `waves` and mode `raid`).

* **Deno, no dependencies.** `src/main.ts` (HTTP and WebSocket), `src/lobby.ts` (matchmaking, connections, the tick
  clock), `src/match.ts` (one match), `src/api.ts` (the game API, server to server).
* **The same simulation as the page.** The yard, collision, zombie AI, hits, waves and weapons live in
  `client/src/sim/*.ts` (no DOM); the page and this server import the same files.
* **Players send inputs only** (movement, aim, fire, swings, reload, swap, jump, dive, use, build, repair, revive,
  body search) about 30 a second. The server runs each match at 30 Hz, holds every player to real time (no speed-up),
  checks fire rate, rounds, reach, range, line of fire and cooldowns, rewinds the zombies to what the player saw when
  it tests a shot or swing (up to 0.35 s), and decides every hit, wound, death, kill, wave and payment. Snapshots go out
  20 a second as deltas from the last one each player acknowledged; reliable events are resent until acknowledged.
  Protocol: `client/src/sim/protocol.ts`.
* **Only the server settles.** Kill pay, rounds loaded, barricades and repairs, bodies searched and the run's end are
  settled through the game API's `gs_*` raid actions, which need `GAMESERVER_SECRET` (migration
  `server/migrations/102_gameserver.sql`). With `zombie.server_authoritative = 1` the same actions from a page are
  refused.
* **Raids** (`mode: "raid"`, the yard or the farm, up to 8 raiders a match: a matchmaking room, a shared link's room,
  a party's yard, or the open yard). Each raider names their raid (started by the page with the API); the server reads
  it (`gs_raid`), times every stash search where the raider stands and only then unlocks that stash for their raid
  (`gs_open`; walking away locks it again, `gs_close`), opens the bodies of zombies it saw fall (`gs_body`), counts
  `EXTRACT_S` in the raid's own way out, keeps the raid's clock, and decides the blows between raiders (reach, arc,
  cooldowns, lag compensation, no harm inside a party). Out, dead (zombies, a raider, the clock) or left: `gs_end`.
  Migration `server/migrations/103_raid_authority.sql`; with `raid.server_authoritative = 1` a yard or farm raid can
  only be looted, ended as out or as a death, or have its bodies searched through the game server.

* **Staff kicks and bans** (`server/migrations/104_staff_roles.sql`). Every `GAMESERVER_DROP_POLL_MS` (default 5000)
  the lobby asks the API (`POST /api/ac/staff/gs_drops` with `GAMESERVER_SECRET`) which players in its matches a
  moderator kicked or banned, drops them with the reason (`{t:"err", code:"kick"|"ban"}`) and refuses them at the door
  until the kick ends. A joining player is checked once too. If the API cannot answer, nobody is dropped.
* **Fights with money on them** (`server/migrations/108_server_authority.sql`, `src/fight.ts`). The page sends the
  player's moves to `POST /fight {token, fight, moves}`; the server reads the fight's facts from the database
  (`gs_setup`: the seed and the player as the database read them), replays the battle with the page's own rules
  (`client/src/combat/setup.ts`, `sim.ts`, `ai.ts`) and settles the replay's result, blows and hits (`gs_end`). A
  claimed win the moves do not give, moves that break the rules, or a fight left unfinished is a loss. With
  `fight.server_authoritative = 1` a page's own "won" is refused.
* **Anti-cheat evidence** (`server/migrations/116_anticheat_detect.sql`). Every `GAMESERVER_SIGNAL_MS` (default 30000)
  the lobby sends the inputs it refused since the last report, per player (moving faster than real time, firing faster
  than the gun, reaching what is out of reach), to `POST /api/ac/gs_signals` with `GAMESERVER_SECRET`; the database
  records them as `ServerSpeed`, `ServerFire` and `ServerReach` evidence from a few refusals up (lag makes one or two).

* **Live chat** (`src/chat.ts`, `server/migrations/109_chat.sql`; WebSocket `/chat`, counts at `/chat/stats`). Who a
  socket is comes from the session token (`POST /api/ac/chat/gs_hello` with `GAMESERVER_SECRET`), never from the page.
  Each line is held to the limits here (a token bucket per channel kind; global is one line per
  `chat.global_gap_seconds`; repeated flooding is a spam strike) and then judged by the database
  (`gs_send`: the filter, mutes, strikes and automatic mutes, and the write kept for history and reports); only an
  accepted line is fanned out, to the channel's members: global, local (by the database's positions, `gs_where`,
  every 10 s; by room without one), a match on this server (read from the lobby), a casino table (`gs_member`), the
  player's party and direct messages (sent through `/api/ac/chat/send` with the player's token). A moderator's delete
  (`chat.delete`) goes through `/api/ac/staff/act` with their token and is taken off every page at once; deletes made
  in the Staff panel are read from the staff log every 3 s (`gs_deleted`). Every limit is a `chat.*` setting.

## Run it locally

```sh
cd gameserver
OPENWAR_API=http://127.0.0.1:18080 GAMESERVER_SECRET=local-test-secret PORT=18311 deno task start
# tests (no API needed)
deno task test
```

Open `zombies.html?gs=ws://127.0.0.1:18311` on the local OkayScript server (signed in), or set `"gameserver"` in
`client/config.json`. `GAMESERVER_DEV=1` runs it without an API (players join with a `dev:<id>:<name>` token, nothing
is settled): for tests only.

Endpoints: `GET /health` (`ok`), `GET /lobby` (the matches), `GET /stats?key=<GAMESERVER_SECRET>` (players, tick times,
refused inputs), `GET /ws` (the WebSocket).

## Deploy to Fly.io (app `opendistrict-gg`)

From the **repository root** (the image needs `client/src/sim` as well as `gameserver/`):

1. Pick a secret and give it to the game server:
   ```sh
   SECRET=$(openssl rand -hex 32)
   fly secrets set --app opendistrict-gg GAMESERVER_SECRET="$SECRET"
   ```
2. Tell it where the game API is: the same `api` the pages use (`deploy/pages-config.json`, today the Supabase Edge
   Function), which takes the player's session token as `Authorization: Bearer` exactly as the pages send it:
   ```sh
   fly secrets set --app opendistrict-gg OPENWAR_API="https://<project>.supabase.co/functions/v1/openwar"
   ```
   (or the SQL API directly: `OPENWAR_RPC_URL="https://<project>.supabase.co/rest/v1/rpc/openwar_api"` with
   `OPENWAR_RPC_KEY="<publishable key>"`). Optionally `ALLOWED_ORIGINS="https://opendistrict.gg,https://<user>.github.io"`
   to accept only the game's pages.
3. Deploy (one always-on `shared-cpu-1x` machine, 256 MB, region `iad`; change `primary_region` in `fly.toml` to move it):
   ```sh
   fly deploy . --config gameserver/fly.toml --dockerfile gameserver/Dockerfile
   fly status --app opendistrict-gg && curl https://opendistrict-gg.fly.dev/health
   ```
4. **With the owner's approval**, apply migration `server/migrations/102_gameserver.sql` to the production database and
   store the secret's hash (never the secret itself):
   ```sql
   UPDATE settings SET value = encode(sha256(convert_to('<the secret>', 'UTF8')), 'hex') WHERE key = 'gameserver.secret_sha256';
   ```
5. Point the pages at it: in `deploy/pages-config.json` (published as the site's `config.json`) add
   ```json
   "gameserver": "wss://opendistrict-gg.fly.dev"
   ```
   Signed-in players then play zombie mode through the game server; if it cannot be reached the page plays as before.
6. Once players are on it, flip the switch so pages can no longer report kills, rounds, barricades, repairs, bodies or
   the run's end themselves:
   ```sql
   UPDATE settings SET value = '1' WHERE key = 'zombie.server_authoritative';
   ```
   (back to `'0'` to undo.)
7. Raids: apply `server/migrations/103_raid_authority.sql` (with the owner's approval), deploy this server and the pages
   (the page sends the raid's kind and plays yard and farm raids through the game server when `"gameserver"` is set),
   then flip
   ```sql
   UPDATE settings SET value = '1' WHERE key = 'raid.server_authoritative';
   ```
   Raids started from then on are run by the game server; ones already on keep the old rules to their end.

Matches live in the machine's memory: a deploy or restart ends the matches in progress (players reconnect into new
ones, their runs are settled as they were left by the API's own run timeout).

## Render (where it runs now)

The live game server is the Render web service `opendistrict-gg` (Docker, Ohio, Starter plan: always on; the free plan
sleeps after 15 minutes and would end matches), at `wss://opendistrict-gg-jfr7.onrender.com`. It builds
`gameserver/Dockerfile` with the repository root as the build context, from the default branch, and redeploys on each
push. Health check: `/health`. Environment: `OPENWAR_API` (the pages' API, `https://<project>.supabase.co/functions/v1/openwar`),
`GAMESERVER_SECRET` (its SHA-256 is `settings.gameserver.secret_sha256`), `ALLOWED_ORIGINS=https://kingimann.github.io`,
`PORT=8080`. The pages find it through `deploy/pages-config.json` ("gameserver").
