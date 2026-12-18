# The game server's image (Fly.io: see README.md). The build context is the repository root, because the server
# imports the shared simulation from client/src/sim. From the repository root:
#   fly deploy . --config gameserver/fly.toml --dockerfile gameserver/Dockerfile
# (the same Deno release it was tested with; any Deno 2 works)
FROM denoland/deno:2.9.9
WORKDIR /app
COPY client/src/sim ./client/src/sim
# fights with money on them are replayed with the page's own battle rules (src/fight.ts, migration 108)
COPY client/src/combat/setup.ts client/src/combat/sim.ts client/src/combat/ai.ts ./client/src/combat/
COPY client/data/combat.json ./client/data/combat.json
COPY gameserver/deno.json ./gameserver/deno.json
COPY gameserver/src ./gameserver/src
WORKDIR /app/gameserver
RUN deno cache src/main.ts
ENV PORT=8080 HOST=0.0.0.0
EXPOSE 8080
USER deno
CMD ["run", "--allow-net", "--allow-env", "src/main.ts"]
