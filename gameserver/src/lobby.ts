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
import type { Api, Drop, SignalReport } from "./api.ts";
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
  // Staff kicks and bans (server/migrations/104_staff_roles.sql). The database says who must go; this server asks it
  // every dropPollMs for the players in its matches (one call, the game server's secret), drops them with a message
  // ({t:"err", code:"kick"|"ban"}), and keeps them out until the kick ends. A player asking to join is checked once at
  // the door too, so a kick from before they came in counts. If the API cannot be reached nobody is dropped or kept
  // out on its account: a broken link never stops a match.
  private readonly kept = new Map<string, { until: number; msg: string; kind: string }>();
  private dropTimer = 0;
  private polling = false;
  // OkayGuard's game-server evidence (server/migrations/109_anticheat_detect.sql): every signalPollMs the inputs each
  // player had refused since the last report (moving faster than real time, firing faster than the gun, reaching what
  // is out of reach: match.ts counts them) go to the database in one call with the secret, which records them as
  // ServerSpeed, ServerFire and ServerReach evidence from a few refusals up (lag makes one or two). A report that cannot
  // be sent is tried again with the next one (the counts only grow); nothing here ever stops a match.
  private readonly reported = new Map<string, { speed: number; fire: number; reach: number; inputs: number }>();
  private signalTimer = 0;
  private signalling = false;
  constructor(readonly opt: { api: Api | null; dev: boolean; log?: (m: string) => void; now?: () => number; dropPollMs?: number; signalPollMs?: number }) {}
  private log(m: string): void { this.opt.log?.(m); }
  private clock(): number { return this.opt.now ? this.opt.now() * 1000 : Date.now(); }
  start(): void {
    if (this.opt.api && (this.opt.dropPollMs ?? 5000) > 0) this.dropTimer = setInterval(() => void this.pollDrops(), this.opt.dropPollMs ?? 5000) as unknown as number;
    if (this.opt.api && (this.opt.signalPollMs ?? 30000) > 0) this.signalTimer = setInterval(() => void this.pollSignals(), this.opt.signalPollMs ?? 30000) as unknown as number;
    let last = performance.now(), acc = 0;
    const step = 1000 / TICK_HZ;
    this.timer = setInterval(() => {
      const t = performance.now(); acc += t - last; last = t;
      if (acc > 250) acc = 250;   // (a long stall: drop the backlog rather than race)
      while (acc >= step) { acc -= step; this.step(); }
    }, 5) as unknown as number;
  }
  stop(): void { clearInterval(this.timer); clearInterval(this.dropTimer); clearInterval(this.signalTimer); }

  /** Asks the database which players in a match must leave (kicked or banned) and drops them. */
  async pollDrops(): Promise<number> {
    if (!this.opt.api || this.polling) return 0;
    const ids = [...this.where.entries()].filter(([id, m]) => { const p = m.players.get(id); return !m.ended && !!p && !p.over && (p.connected || p.goneAt > 0); }).map(([id]) => id);
    if (!ids.length) return 0;
    this.polling = true;
    try {
      const drops = await this.opt.api.drops(ids);
      for (const d of drops) this.drop(d);
      return drops.length;
    } catch (e) { this.log(`staff drops: ${(e as Error).message}`); return 0; }
    finally { this.polling = false; }
  }
  /** What each player had refused since the last report, sent to the database; how many reports went. */
  async pollSignals(): Promise<number> {
    if (!this.opt.api || this.signalling) return 0;
    const reports: SignalReport[] = [], next = new Map<string, { speed: number; fire: number; reach: number; inputs: number }>();
    for (const m of this.matches.values()) for (const p of m.players.values()) {
      const key = `${m.id}:${p.id}`, was = this.reported.get(key) ?? { speed: 0, fire: 0, reach: 0, inputs: 0 };
      const now = { speed: p.rejected.speed, fire: p.rejected.fire, reach: p.rejected.reach, inputs: p.inputs };
      next.set(key, now);
      const d = { speed: now.speed - was.speed, fire: now.fire - was.fire, reach: now.reach - was.reach };
      if (d.speed > 0 || d.fire > 0 || d.reach > 0) reports.push({ id: p.id, ...d, inputs: now.inputs - was.inputs, match: m.id });
    }
    if (!reports.length) { this.keepReported(next); return 0; }
    this.signalling = true;
    try {
      await this.opt.api.signals(reports.slice(0, 500));
      this.keepReported(next);
      return Math.min(reports.length, 500);
    } catch (e) { this.log(`anti-cheat signals: ${(e as Error).message}`); return 0; }
    finally { this.signalling = false; }
  }
  // the counts reported: the matches still running (ended matches are forgotten)
  private keepReported(next: Map<string, { speed: number; fire: number; reach: number; inputs: number }>): void {
    this.reported.clear();
    for (const [k, v] of next) this.reported.set(k, v);
  }
  /** One player out: told why, their socket closed, out of their match for good, kept out until the kick ends. */
  drop(d: Drop): void {
    const until = d.until ? Date.parse(d.until) : NaN;
    this.kept.set(d.id, { until: Number.isFinite(until) ? Math.min(until, this.clock() + 7 * 86400e3) : this.clock() + 10 * 60e3, msg: d.msg, kind: d.kind });
    const m = this.where.get(d.id), p = m?.players.get(d.id);
    if (m && p) {
      const s = p.sock;
      s?.send(JSON.stringify({ t: "err", code: d.kind, msg: d.msg }));
      m.leave(p, true);
      m.broadcast("msg", { text: `${p.name} was removed by a moderator` }, p.id);
      if (s) setTimeout(() => s.close(4003, d.kind), 50);
      this.log(`${d.id} dropped from match ${m.id} (${d.kind})`);
    }
    this.where.delete(d.id);
  }
  /** Why this player may not join now, or "". */
  private keptOut(id: string): string {
    const k = this.kept.get(id);
    if (!k) return "";
    if (k.until <= this.clock()) { this.kept.delete(id); return ""; }
    return k.msg;
  }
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
    // kicked or banned by staff: refused at the door (what this server already knows, else one question to the API)
    let out = this.keptOut(id);
    if (!out && !this.opt.dev && this.opt.api) {
      try { const d = (await this.opt.api.drops([id])).find((x) => x.id === id); if (d) { this.drop(d); out = d.msg; } } catch { /* the API is down: let them play */ }
    }
    if (out) throw new Error(out);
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
