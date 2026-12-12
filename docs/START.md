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

## 0. Set the database password (once)

In the Supabase dashboard of the OkayEngine project: SQL editor, run (with a long random password of your own):

```sql
ALTER ROLE openwar PASSWORD 'choose-a-long-random-password';
```

The role, the `openwar` schema, all migrations and downtown Toronto are already in Supabase (done 2026-12-12).

## 1. Unpack and configure (in Ubuntu / WSL2)

```bash
sudo apt update && sudo apt install -y libssl3 libsodium23 ca-certificates
tar xzf openwar-*-linux-x64.tar.gz && cd openwar-*-linux-x64
cp openwar.env.example openwar.env && chmod 600 openwar.env
nano openwar.env          # OPENWAR_DB_PASSWORD=<the password from step 0>; for play on this PC only,
                          # OPENWAR_LISTEN=127.0.0.1
```

## 2. Check the database connection

```bash
./run.sh migrate          # should print nothing new: everything is already applied
```

If it prints `database: ...`, the password or network is wrong (see the end of this page).

## 3. Play

```bash
./run.sh                  # starts the game and the map streamer; stop with Ctrl+C
```

Open `http://localhost:8080` in your browser (Windows browsers reach WSL2 at localhost). Sign up, and you start in
downtown Toronto; search any city and press Enter to go anywhere: the area streams in within a minute or so (the
mapper downloads it from OpenStreetMap; its progress is in `mapper.log`). Friends on your home network can join at
`http://<your PC's address>:8080` if you set `OPENWAR_LISTEN=0.0.0.0`.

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
