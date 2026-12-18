// OpenDistrict's game server: live matches where the server has the final word (owner, 2026-12-18). Deno, no
// dependencies. HTTP: GET /health (the platform's check), GET /lobby (the matches running), GET /ws (the WebSocket
// players play through; protocol: client/src/sim/protocol.ts), GET /mm (matchmaking: queue.ts), GET /mm/stats
// (the lobbies' counts) and GET /chat (live chat, judged by the database: chat.ts). Run: deno task start
// (gameserver/deno.json).
//
// Environment:
//   PORT                 listen port (default 8080)
//   OPENWAR_API          the game API's base URL (the OkayScript server, e.g. https://api.example), or
//   OPENWAR_RPC_URL      Supabase's RPC endpoint (https://<project>.supabase.co/rest/v1/rpc/openwar_api) and
//   OPENWAR_RPC_KEY      its publishable (anon) key
//   GAMESERVER_SECRET    the server credential for settlement (its SHA-256 goes in settings.gameserver.secret_sha256)
//   ALLOWED_ORIGINS      comma-separated page origins allowed to connect (empty: any)
//   GAMESERVER_DROP_POLL_MS  how often the database is asked which players staff kicked or banned (default 5000; 0: never)
//   GAMESERVER_SIGNAL_MS     how often refused inputs are reported to the anti-cheat (default 30000; 0: never)
//   GAMESERVER_DEV=1     no API: players are admitted by a "dev:<id>:<name>" token and nothing is settled (tests only)
import { Api } from "./api.ts";
import { Lobby } from "./lobby.ts";
import { Matchmaker } from "./queue.ts";
import { settleFight } from "./fight.ts";
import { ApiChat, Chat, DevChat } from "./chat.ts";

const env = (k: string, d = ""): string => Deno.env.get(k) ?? d;
const dev = env("GAMESERVER_DEV") === "1";
const api = new Api({ ...(env("OPENWAR_API") ? { base: env("OPENWAR_API") } : {}), ...(env("OPENWAR_RPC_URL") ? { rpcUrl: env("OPENWAR_RPC_URL"), rpcKey: env("OPENWAR_RPC_KEY") } : {}), secret: env("GAMESERVER_SECRET") });
if (!dev && !api.configured) { console.error("set OPENWAR_API or OPENWAR_RPC_URL (or GAMESERVER_DEV=1 for a local test server)"); Deno.exit(2); }
if (!dev && !env("GAMESERVER_SECRET")) console.warn("GAMESERVER_SECRET is not set: nothing can be settled into the game (kill pay, ammo, barricades)");
const origins = env("ALLOWED_ORIGINS").split(",").map((s) => s.trim()).filter(Boolean);
const lobby = new Lobby({ api: dev ? null : api, dev, log: (m) => console.log(new Date().toISOString(), m), dropPollMs: Number(env("GAMESERVER_DROP_POLL_MS", "5000")), signalPollMs: Number(env("GAMESERVER_SIGNAL_MS", "30000")) });
lobby.start();
const mm = new Matchmaker({ api: dev ? null : api, dev, log: (m) => console.log(new Date().toISOString(), m) });
mm.start();
// live chat: its own sockets; it only reads the lobby, to know who is in a match
const chat = new Chat({ backend: dev ? new DevChat() : new ApiChat(api), log: (m) => console.log(new Date().toISOString(), m),
  matchHas: (id, pid) => { const m = lobby.matches.get(id); return !!m && !m.ended && m.players.has(pid); } });
chat.start();
setInterval(() => chat.prune((id) => lobby.matches.has(id)), 60000);

const cors = { "Access-Control-Allow-Origin": "*", "Cache-Control": "no-store" };
Deno.serve({ port: Number(env("PORT", "8080")), hostname: env("HOST", "0.0.0.0"), onListen: ({ hostname, port }) => console.log(`game server on ${hostname}:${port}${dev ? " (dev: no API)" : ""}`) }, (req) => {
  const url = new URL(req.url);
  if (url.pathname === "/health") return new Response("ok", { headers: cors });
  if (url.pathname === "/lobby") return Response.json(lobby.list(), { headers: cors });
  // a fight with money on it: the page's moves in, replayed here and settled (fight.ts; server/migrations/108)
  if (url.pathname === "/fight") {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: { ...cors, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type", "Access-Control-Allow-Private-Network": "true" } });
    if (req.method !== "POST") return Response.json({ error: "use POST" }, { status: 405, headers: cors });
    const origin = req.headers.get("origin") ?? "";
    if (origins.length && origin && !origins.includes(origin)) return Response.json({ error: "not from here" }, { status: 403, headers: cors });
    return req.text().then((t) => t.length > 200000 ? { status: 413, body: { error: "too big" } } : settleFight(dev ? null : api, (() => { try { return JSON.parse(t); } catch { return null; } })(), (m) => console.log(new Date().toISOString(), m)))
      .then((r) => Response.json(r.body, { status: r.status, headers: cors }));
  }
  if (url.pathname === "/stats" && (dev || url.searchParams.get("key") === env("GAMESERVER_SECRET"))) return Response.json(lobby.stats(), { headers: cors });
  // the lobbies' live counts: players in zombie matches and raiders in raid matches here, and who is searching or in a
  // matchmaking lobby
  if (url.pathname === "/mm/stats") {
    let playing = 0, raiding = 0; for (const m of lobby.matches.values()) { if (m.isRaid) raiding += m.players.size; else playing += m.players.size; }
    return Response.json({ waves: { playing, ...mm.stats().waves }, extract: { playing: raiding, ...mm.stats().extract } }, { headers: cors });
  }
  if (url.pathname === "/chat/stats") return Response.json(chat.stats(), { headers: cors });
  if (url.pathname === "/ws" || url.pathname === "/mm" || url.pathname === "/chat") {
    if (req.headers.get("upgrade")?.toLowerCase() !== "websocket") return new Response("a WebSocket", { status: 426 });
    const origin = req.headers.get("origin") ?? "";
    if (origins.length && !origins.includes(origin)) return new Response("not from here", { status: 403 });
    const { socket, response } = Deno.upgradeWebSocket(req, { idleTimeout: 20 });
    if (url.pathname === "/mm") mm.connect(socket); else if (url.pathname === "/chat") chat.connect(socket); else lobby.connect(socket);
    return response;
  }
  return new Response("OpenDistrict game server", { headers: cors });
});
