# The game server's image (Fly.io: see README.md). The build context is the repository root, because the server
# imports the shared simulation from client/src/sim. From the repository root:
#   fly deploy . --config gameserver/fly.toml --dockerfile gameserver/Dockerfile
# (the same Deno release it was tested with; any Deno 2 works)
FROM denoland/deno:2.9.9
WORKDIR /app
COPY client/src/sim ./client/src/sim
COPY gameserver/deno.json ./gameserver/deno.json
COPY gameserver/src ./gameserver/src
WORKDIR /app/gameserver
RUN deno cache src/main.ts
ENV PORT=8080 HOST=0.0.0.0
EXPOSE 8080
USER deno
CMD ["run", "--allow-net", "--allow-env", "src/main.ts"]
