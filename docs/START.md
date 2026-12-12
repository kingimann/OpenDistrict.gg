# OpenWar: start guide (internal)

One page to get a playable OpenWar running. The game is one Linux program (`bin/openwar-server`) that serves the
browser client and the API, plus a database (Supabase, schema `openwar`).

## Where it runs

On **your own computer** (owner's choice, 2026-12-12: nobody else hosts it). The database stays on Supabase; the
game server runs on your PC and connects to Supabase over TLS. On Windows, use WSL2 (the server's TLS and password
hashing are Linux-only today):

```powershell
wsl --install -d Ubuntu-24.04        # once, in an administrator PowerShell; restart if asked
```

Then open the "Ubuntu" app and follow the steps below inside it. Play at `http://localhost:8080` in your Windows
browser. Other people on your home network can join at `http://<your-PC's-address>:8080` while your PC is on; nobody
outside your network can reach it unless you choose to open it up.

## What you need

* A **Linux x86-64 machine** that stays on: a small VPS (1 CPU, 1–2 GB RAM is enough for a test group), a Linux
  server you have, or your own PC with WSL2 (Ubuntu) for playing on your own network.
* Ubuntu/Debian packages: `sudo apt install libssl3 libsodium23 python3 curl` (the server loads OpenSSL and libsodium
  at run time for TLS and password hashing).
* The database password of the `openwar` role (see `docs/DEPLOY_SUPABASE.md`, step 2). Keep it out of chats and repos.

## 1. Unpack and configure

```bash
tar xzf openwar-*-linux-x64.tar.gz && cd openwar-*-linux-x64
cp openwar.env.example openwar.env && chmod 600 openwar.env
nano openwar.env          # put the database password in OPENWAR_DB_PASSWORD
```

## 2. Create the tables and load a city

```bash
./run.sh migrate
tools/fetch_osm.sh 43.640 -79.405 43.662 -79.375 data/downtown.json          # downtown Toronto, ~9 MB
./run.sh import toronto "Toronto (downtown)" CA -79.405 43.640 -79.375 43.662 data/downtown.json
```

Running the import again later updates the map and keeps every owner.

## 3. Start

```bash
./run.sh                  # serves http://<machine>:8080
```

Open `http://<machine-address>:8080` in a browser. For other people over the internet, put HTTPS in front, for
example Caddy (`sudo apt install caddy`, then a `/etc/caddy/Caddyfile` with `game.example.com { reverse_proxy
127.0.0.1:8080 }` and `OPENWAR_LISTEN=127.0.0.1`, `OPENWAR_TRUST_FORWARDED=1` in `openwar.env`). To keep it running
after you log out, use a systemd service or `tmux`.

## What players can do today

Sign up (each player starts with $250,000), see real downtown Toronto (buildings, streets, parks, water), tap a
building to see its value and income, buy it, upgrade it, sell it; income and upkeep are paid every minute; the
leaderboard ranks net worth; purchases by other players appear on everyone's map within a second. Some businesses
unlock at higher levels (buying and upgrading gives experience).

Not there yet: families, territory control, combat, trading between players, missions, an admin dashboard.

## If something is wrong

* `database: ...` at start: check the `OPENWAR_DB_*` settings and that the `openwar` role exists.
* `TLS: ... certificate verify failed`: the machine's CA certificates are missing (`sudo apt install ca-certificates`).
* A blank map: the city has not been imported, or the browser is zoomed far out (zoom in; buildings show from zoom 15).
