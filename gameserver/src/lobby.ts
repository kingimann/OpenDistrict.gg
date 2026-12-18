// Matchmaking and connections: a player says hello (their session token, the mode, map and party), the server checks
// who they are with the game API, and puts them in a match: their party's, a named room's, or any open public one of
// that mode and map (MATCH_CAP players each), else a new one. A player who drops comes back to the same match and the
// same state within RECONNECT_GRACE_S. Empty matches end. One clock steps every match at TICK_HZ.
//
// Two modes: "waves" (a zombie run: the yard, the farm or the arena, MATCH_CAP players) and "raid" (an extraction raid
// on the yard or the farm, RAID_CAP raiders). A raid's match is its room (a matchmaking room or a shared link: room=),
// your party's yard (party), or the open yard (neither: public raid matches of that map, filled to RAID_CAP, the way
// the page's yard-1, yard-2, ... rooms were). Every raider's party is read from the API, whatever they asked for:
// raiders of the same party cannot hurt each other (match.ts friends).
import { Match, Player, type Sock } from "./match.ts";
import { PROTOCOL, TICK_HZ, RECONNECT_GRACE_S } from "../../client/src/sim/protocol.ts";
import type { Api } from "./api.ts";
import type { MapId } from "../../client/src/sim/world.ts";

export interface WsLike { readyState: number; send(d: string): void; close(code?: number, reason?: string): void;
  addEventListener(t: "message", f: (e: { data: unknown }) => void): void; addEventListener(t: "close" | "open" | "error", f: () => void): void }
interface Hello { t: "hello"; v?: number; token?: string; name?: string; body?: number; mode?: string; map?: string; party?: number; room?: string; raid?: number }
const MAPS: MapId[] = ["yard", "farm", "arena"];
const RAID_MAPS: MapId[] = ["yard", "farm"];

export class Lobby {
  readonly matches = new Map<string, Match>();
  private readonly where = new Map<string, Match>();   // player id -> their match
  private seq = 0;
  private timer = 0;
  constructor(readonly opt: { api: Api | null; dev: boolean; log?: (m: string) => void; now?: () => number }) {}
  private log(m: string): void { this.opt.log?.(m); }
  start(): void {
    let last = performance.now(), acc = 0;
    const step = 1000 / TICK_HZ;
    this.timer = setInterval(() => {
      const t = performance.now(); acc += t - last; last = t;
      if (acc > 250) acc = 250;   // (a long stall: drop the backlog rather than race)
      while (acc >= step) { acc -= step; this.step(); }
    }, 5) as unknown as number;
  }
  stop(): void { clearInterval(this.timer); }
  step(): void {
    const now = performance.now() / 1000;
    for (const m of this.matches.values()) {
      m.step();
      if (m.done(now)) { m.ended = true; this.matches.delete(m.id); for (const [id, mm] of this.where) if (mm === m) this.where.delete(id); this.log(`match ${m.id} ended`); }
    }
  }
  list(): unknown { return [...this.matches.values()].map((m) => ({ id: m.id, mode: m.opt.mode, map: m.opt.map, players: m.players.size, wave: m.wave, open: !m.full && !m.opt.key.startsWith("room:") && !m.opt.key.startsWith("party:") })); }
  stats(): unknown { return [...this.matches.values()].map((m) => m.stats()); }

  connect(ws: WsLike): void {
    let player: Player | null = null, match: Match | null = null, hello = false;
    const sock: Sock = { send: (t) => { if (ws.readyState === 1) ws.send(t); }, close: (c, r) => { try { ws.close(c, r); } catch { /* gone */ } } };
    const refuse = (code: string, msg: string): void => { sock.send(JSON.stringify({ t: "err", code, msg })); setTimeout(() => sock.close(4001, code), 50); };
    const helloTimer = setTimeout(() => { if (!hello) refuse("hello", "say hello"); }, 10000);
    ws.addEventListener("message", async (e) => {
      let msg: Record<string, unknown>;
      try { msg = typeof e.data === "string" && e.data.length < 65536 ? JSON.parse(e.data) : null; } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "ping") { sock.send(JSON.stringify({ t: "pong", c: msg.c, s: Date.now() })); return; }
      if (!hello) {
        if (msg.t !== "hello") return;
        hello = true; clearTimeout(helloTimer);
        try { [player, match] = await this.admit(msg as unknown as Hello, sock); }
        catch (err) { refuse("refused", (err as Error).message); }
        return;
      }
      if (!player || !match) return;
      if (msg.t === "in") match.input(player, msg as Parameters<Match["input"]>[1]);
      else if (msg.t === "bye") { match.leave(player, true); sock.close(1000, "bye"); }
    });
    ws.addEventListener("close", () => { clearTimeout(helloTimer); if (player && match && match.players.get(player.id)?.sock === sock) match.leave(match.players.get(player.id)!, false); });
  }

  private async admit(h: Hello, sock: Sock): Promise<[Player, Match]> {
    if (h.v !== PROTOCOL) throw new Error(`this game needs protocol ${PROTOCOL}: reload the page`);
    if (h.mode !== "waves" && h.mode !== "raid") throw new Error("zombie mode and extraction raids run on the game server");
    const mode = h.mode;
    const map = (mode === "raid" ? RAID_MAPS : MAPS).find((m) => m === h.map) ?? "yard";
    const token = String(h.token ?? "");
    let id: string, name: string, party = 0;
    if (this.opt.dev) {
      const m = /^dev:([a-z0-9_-]{1,24}):(.{1,24})$/i.exec(token);
      if (!m) throw new Error("sign in to play");
      id = "p" + m[1]; name = m[2]!; party = Number(h.party) || 0;
    } else {
      const me = await this.opt.api!.me(token).catch(() => { throw new Error("the game could not check who you are: try again"); });
      if (!me) throw new Error("sign in to play");
      id = `p${me.id}`; name = me.username;
      if (h.party || mode === "raid") { try { party = (await this.opt.api!.call<{ party: { id: number } | null }>("GET", "/api/party/status", undefined, token)).party?.id ?? 0; } catch { party = 0; } }
    }
    const together = h.party ? party : 0;   // (the match of your party only when asked; a raid knows your party anyway)
    const raid = Number.isSafeInteger(h.raid) && h.raid! > 0 ? h.raid! : 0;
    // back within the grace: the same match, the same player
    const was = this.where.get(id);
    if (was && !was.ended && was.opt.mode === mode) { const p = was.players.get(id); if (p && !p.over && (p.connected || performance.now() / 1000 - p.goneAt < RECONNECT_GRACE_S)) { was.join(new Player(id, name, 0, token, raid), sock); return [p, was]; } }
    const room = String(h.room ?? "").replace(/[^a-z0-9_-]/gi, "").slice(0, 24);
    const key = room ? `room:${room}` : together ? `party:${together}` : "public";
    let m = [...this.matches.values()].find((q) => !q.ended && q.opt.mode === mode && q.opt.map === map && q.opt.key === key && !q.full && [...q.players.values()].some((p) => !p.over));
    if (!m) { m = new Match({ mode, map, key, api: this.opt.api, ...(this.opt.log ? { log: this.opt.log } : {}), dev: this.opt.dev }, ++this.seq); this.matches.set(m.id, m); this.log(`match ${m.id} (${key}) started`); }
    const p = new Player(id, String(name).slice(0, 24), Number(h.body) === 1 ? 1 : 0, token, raid);
    p.party = party;
    // (a player who ended a run and starts again is a new player in a match)
    const old = m.players.get(id); if (old?.over) m.players.delete(id);
    m.join(p, sock);
    this.where.set(id, m);
    return [m.players.get(id)!, m];
  }
}
