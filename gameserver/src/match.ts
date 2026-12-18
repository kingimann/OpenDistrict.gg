// One live match on the game server: a zombie run (waves) for up to MATCH_CAP players. The server runs it at a fixed
// TICK_HZ and decides everything: where every player is (from their inputs, held to real time), every zombie, every
// hit, wound, death and kill, the waves, barricades, and what is settled into the game's database (kill pay, rounds
// loaded, barricades and repairs, bodies searched, the run's end). Players only say what they pressed.
//
// The simulation is the page's own (client/src/sim): the same yard, collision, zombie AI, hits and waves.
//
// An extraction raid (mode "raid": the yard or the farm, up to RAID_CAP raiders; owner, 2026-12-18: "the server to
// have final say on everything") is the same match without waves: the yard's wandering zombies, its stashes, rooms and
// ways out, and the other raiders, who can hurt you unless they are in your party. Each raider has their own raid in
// the database (started by the page with the API, then named to the server: the "raid" action); the server reads it
// (gs_raid: its seed, which way out is open, its clock, its stashes) and from then on decides what that raider can
// reach: a search is timed here, standing still by the stash, and only then does the server unlock that one stash for
// that raid (gs_open; the database refuses every other inventory move: 103_raid_authority.sql), and locks it again
// when you walk away (gs_close). A body is searched the same way, and only a zombie this server saw fall has one. You
// are out when you have stood EXTRACT_S in your raid's way out here; the clock is the server's; blows between raiders
// are decided here (reach, arc, cooldowns, lag compensated like the zombies'), and a death here is the only death the
// database takes (gs_end {died}). The page draws, predicts and asks.
import { buildYard, setScene, Z, R, N, ME_HP, PUNCH, KICK, REACH, EXTRACT_S, RAID_S, rectDist, type MapId, type Stash, type Obj, type Zone, type Door } from "../../client/src/sim/world.ts";
import { WEAPONS, GOODS, GUN, SPAWN, WAVE_BREAK_S, FIRST_BREAK_S, KILL_CASH, BODY_S, SEARCH_S, toughen, spawnEdges, wavesSetup, type Build } from "../../client/src/sim/rules.ts";
import { resolveIn, shotReach, stashBox, type Box, type Scene } from "../../client/src/sim/collide.ts";
import { NavField } from "../../client/src/sim/nav.ts";
import { stepZeds, newZombie, dir8, ZSTATE, type SimZed, type Target, type ZedTuning } from "../../client/src/sim/zeds.ts";
import { applyHit, JAB_IMPACT, meleeAssist, meleeHits, meleeSwing, shotPick, SWING_IMPACT } from "../../client/src/sim/combat.ts";
import { groundDir, stepDistance, walkFrom, rowVector, divePath, DIVE } from "../../client/src/sim/player.ts";
import { chooseZed, TYPES, PROFILE } from "../../client/src/sim/zedTypes.ts";
import { PROTOCOL, TICK_HZ, SNAP_HZ, MATCH_CAP, RAID_CAP, MAX_INPUT_DT, RECONNECT_GRACE_S, F, type Input, type Action, type PlayerRow, type YouState } from "../../client/src/sim/protocol.ts";
import type { Api, SettleAct } from "./api.ts";

export const seedOf = (t: string): number => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h) % 2 ** 31; };
/** The seed every server-run yard is built from (the page builds the same one: extract/game.ts). */
export const YARD_SEED = "gameserver";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

export interface Sock { send(text: string): void; close(code?: number, reason?: string): void }
interface Ev { id: number; kind: string; p: Record<string, unknown> }
interface Pending { at: number; run(): void }
interface InvItem { slot: number; kind: string; qty: number }
const HELD: Record<string, string> = { brass_knuckles: "knuckles", baseball_bat: "bat", pipe: "pipe" };
const DOWN_S = 25, REVIVE_S = 2.5, REVIVE_HP = 40, BANK_MAX = 0.3, HISTORY_S = 1, REWIND_MAX_S = 0.35, ROOT = 0.75;
const r2 = (v: number): number => Math.round(v * 100) / 100;
/**
 * What a raid holds a raider to, beyond the page's own numbers (sim/world.ts REACH and EXTRACT_S, sim/rules.ts
 * SEARCH_S): reachSlack, how much further than the page's REACH a search may start (where the page drew you lags where
 * the server has you by a frame or two); leaveSlack, how far past that you may step before the open stash is locked
 * again; bodyReach and doorReach, the same for a body and a door; invEveryS, how often the server reads a raider's
 * inventory again by itself (what you carry sets your speed; the page also says when it changes); calmS, how long
 * since you were last hurt for a dropped connection to count as leaving rather than dying.
 */
export const RAID = { reachSlack: 0.45, leaveSlack: 1.0, bodyReach: 1.6, doorReach: 1.45, invEveryS: 8, calmS: 10 };
/** A raider's raid, as the database told the server (gs_raid): what it may unlock, and where and when it ends. */
export interface RaidInfo { seed: number; endsAt: number; exit: Zone | null; inv: Map<number, number>; unlocked: Set<number>; kind: string }

export class Player {
  sock: Sock | null = null;
  goneAt = 0;
  x = 0; y = 0; row = 4; walking = false; sprinting = false;
  hp = ME_HP; downUntil = 0; dead = false; over = false;
  kb = { x: 0, y: 0, t: 0 };
  crouch = 0; prone = false; dive: { t: number; dx: number; dy: number; path: number; dist: number } | null = null; jumpT = -9;
  rootUntil = 0;
  // the player's own clock: the time their inputs have covered (never ahead of real time by more than BANK_MAX)
  pt = 0; bank = 0; bankAt = 0;
  lastSeq = 0; rt = 0; ackSnap = 0; evAcked = 0; evSeq = 0;
  readonly evs: Ev[] = [];
  readonly sent = new Map<number, Map<number, string>>();
  punchT = -9; kickT = -9; lastShot = -9; reloadUntil = -9; boostUntil = -9; hurtT = -9;
  mag = 0; ammo = 0; useSecond = false; gunOut = false; primary: string | null = null; second: string | null = null; speedF = 1;
  cash: number | null = null; kills = 0; reviving: { id: string; t: number } | null = null; act: { c: string; f: number; n: number; at: number } | null = null;
  nav = new NavField(Z.r);
  queue: Promise<unknown> = Promise.resolve();   // settlement calls, one at a time, in order
  inputs = 0; rejected = { speed: 0, fire: 0, reach: 0 };
  // a raid (mode "raid"): the party (no harm between its members), the raid as the database has it, the search under
  // way (a stash spot n, or a body z), the stash the database holds open for this raider (where it stands), how long
  // they have stood in the way out, the bodies whose pockets are theirs, the last inventory read
  party = 0;
  rinfo: RaidInfo | null = null; rinfoAsked = false;
  search: { n: number; z: number; t: number; box: Box } | null = null;
  opened: Box | null = null;
  exT = 0; invAt = 0;
  readonly bodies = new Set<number>();
  constructor(readonly id: string, readonly name: string, readonly body: number, readonly token: string, public raid: number) {}
  get alive(): boolean { return !this.dead && this.hp > 0 && !this.downUntil && !this.over; }
  get connected(): boolean { return !!this.sock; }
  weapon() { const h = this.useSecond ? this.second : this.primary; return WEAPONS.find((w) => w.id === (h ? HELD[h] : undefined)) ?? WEAPONS[0]!; }
}

export interface MatchOptions { mode: "waves" | "raid"; map: MapId; key: string; api: Api | null; now?: () => number; log?: (m: string) => void; dev?: boolean }

export class Match {
  readonly id: string;
  readonly players = new Map<string, Player>();
  readonly zs: SimZed[] = [];
  readonly builds: Build[] = [];
  readonly scene: Scene;
  readonly solids: Obj[];
  readonly stashes: Stash[];
  readonly spawn: [number, number];
  readonly ZZ: ZedTuning = { ...Z };
  readonly edges: Array<[number, number]>;
  readonly kiosk: Obj | undefined;
  readonly zones: Zone[];
  readonly doors: Door[];
  readonly isRaid: boolean;
  private respawnT = 0;
  tick = 0; wave = 0; waveLeft = 0; breakT = FIRST_BREAK_S; spawnQ = 0; spawnT = 0; groupLeft = 0;
  snapN = 0; ended = false; createdAt: number; emptySince = 0;
  private zid = 0; private buildId = 0;
  private readonly zr: () => number;
  private readonly hist: Array<{ tick: number; pos: Map<number, [number, number]>; pl: Map<string, [number, number]> }> = [];
  private readonly pending: Pending[] = [];
  readonly tickMs: number[] = [];
  private fullBAt = 0;
  readonly now: () => number;

  constructor(readonly opt: MatchOptions, seq: number) {
    this.id = `${opt.mode}-${opt.map}-${seq}`;
    this.now = opt.now ?? (() => performance.now() / 1000);
    this.createdAt = this.now();
    setScene(opt.map);   // (buildYard reads the map; yard, farm and arena keep nothing else global)
    const y = buildYard(seedOf(YARD_SEED));
    this.isRaid = opt.mode === "raid";
    if (opt.mode === "waves") { y.zones.length = 0; wavesSetup(opt.map, y.objs, y.spawn); }
    this.zones = y.zones;
    this.doors = y.doors;
    this.solids = y.objs.filter((o) => o.solid && o.w > 0.01 && o.d > 0.01);
    this.stashes = y.stashes;
    this.spawn = y.spawn;
    this.kiosk = y.objs.find((o) => o.kind === "kiosk");
    this.scene = { solids: this.solids, stashes: this.stashes, builds: this.builds };
    this.edges = spawnEdges(opt.map);
    this.zr = rng(seedOf(this.id) ^ Math.floor(Math.random() * 2 ** 30));
    if (this.isRaid) { for (let k = 0; k < this.ZZ.count; k++) this.spawnFar([this.spawn]); }   // (the yard's wanderers, as the page's own raid has: ZZ.count, far from the start)
    else { this.ZZ.see = 999; this.ZZ.lose = 999; }   // (a zombie run: everyone is seen)
  }
  get cap(): number { return this.isRaid ? RAID_CAP : MATCH_CAP; }
  get full(): boolean { return this.players.size >= this.cap; }
  private log(m: string): void { this.opt.log?.(`[${this.id}] ${m}`); }

  // ---- players
  join(p: Player, sock: Sock): void {
    const old = this.players.get(p.id);
    if (old) {   // a reconnect: the same player, as they were
      if (old.sock && old.sock !== sock) try { old.sock.close(4000, "replaced"); } catch { /* gone */ }
      old.sock = sock; old.goneAt = 0; old.ackSnap = 0; old.sent.clear(); old.bankAt = this.now();
      old.lastSeq = 0;   // (a new connection numbers its inputs from 1 again: servernet.ts on welcome)
      if (p.raid && !old.raid) old.raid = p.raid;
      this.welcome(old);
      void this.readInventory(old);
      if (this.isRaid) void this.loadRaid(old);
      this.log(`${old.name} is back`);
      return;
    }
    const a = this.zr() * Math.PI * 2, r = this.players.size ? 0.8 : 0;
    [p.x, p.y] = resolveIn(this.scene, this.spawn[0] + Math.cos(a) * r, this.spawn[1] + Math.sin(a) * r);
    p.sock = sock; p.bankAt = this.now();
    this.players.set(p.id, p);
    this.welcome(p);
    this.broadcast("msg", { text: `${p.name} joined` }, p.id);
    this.log(`${p.name} joined (${this.players.size})`);
    void this.readInventory(p);
    if (this.isRaid) void this.loadRaid(p);
  }
  leave(p: Player, forGood: boolean): void {
    p.sock = null; p.goneAt = this.now();
    if (forGood) p.goneAt = this.now() - RECONNECT_GRACE_S;
  }
  private welcome(p: Player): void {
    p.sock?.send(JSON.stringify({ t: "welcome", v: PROTOCOL, id: p.id, match: this.id, seed: YARD_SEED, map: this.opt.map, mode: this.opt.mode,
      rate: TICK_HZ, snapRate: SNAP_HZ, tick: this.tick, you: this.you(p), wave: this.wave }));
  }
  private you(p: Player): YouState {
    return { x: r2(p.x), y: r2(p.y), hp: Math.max(0, Math.round(p.hp)), down: p.downUntil ? Math.max(0, +(p.downUntil - this.now()).toFixed(1)) : 0, dead: p.dead ? 1 : 0,
      mag: p.mag, ammo: p.ammo, cash: p.cash, kills: p.kills, boost: Math.max(0, +(p.boostUntil - p.pt).toFixed(1)), gun: p.gunOut ? 1 : 0,
      held: p.weapon().id, second: p.useSecond ? 1 : 0, ...(p.kb.t > 0 ? { kb: [r2(p.kb.x), r2(p.kb.y), r2(p.kb.t)] as [number, number, number] } : {}),
      ...(p.rinfo ? { left: Math.max(0, +(p.rinfo.endsAt - this.now()).toFixed(1)), ex: +p.exT.toFixed(2) } : {}) };
  }
  /** A reliable event for one player (resent with each snapshot until they say they have it). */
  event(p: Player, kind: string, payload: Record<string, unknown> = {}): void {
    p.evs.push({ id: ++p.evSeq, kind, p: payload });
    if (p.evs.length > 200) p.evs.splice(0, p.evs.length - 200);
  }
  broadcast(kind: string, payload: Record<string, unknown>, except = ""): void { for (const q of this.players.values()) if (q.id !== except) this.event(q, kind, payload); }

  // ---- the inventory (what is in the hands, the rounds, the weight) and settlement
  private async readInventory(p: Player): Promise<void> {
    const api = this.opt.api;
    if (!api?.configured) {   // (no API: a dev match, a pistol and a bat; a raid, the bat)
      p.primary = this.isRaid ? "baseball_bat" : "pistol"; p.second = "baseball_bat"; p.mag = GUN.mag; p.ammo = 48; p.gunOut = !this.isRaid && !p.useSecond; return;
    }
    try {
      const v = await api.call<{ cash?: number; me: { items: InvItem[]; speed?: number } }>("POST", "/api/inv/me", {}, p.token);
      p.primary = v.me.items.find((i) => i.slot === -6)?.kind ?? null;
      p.second = v.me.items.find((i) => i.slot === -7)?.kind ?? null;
      p.ammo = v.me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).reduce((t, i) => t + i.qty, 0);
      p.speedF = Math.min(1, Math.max(0.2, v.me.speed ?? 1));
      if (typeof v.cash === "number") p.cash = v.cash;
      p.gunOut = !this.isRaid && (p.useSecond ? p.second : p.primary) === "pistol";   // (raids are fought hand to hand: the page has no pistol there)
      p.invAt = this.now();
    } catch (e) { this.log(`inventory of ${p.name}: ${(e as Error).message}`); }
  }
  /** A settlement call as the game server, queued per player (in order, one at a time). */
  private settle<T>(p: Player, act: SettleAct, body: Record<string, unknown>): Promise<T> {
    const api = this.opt.api!;
    const run = p.queue.then(() => api.settle<T>(p.token, act, { raid: p.raid, ...body }));
    p.queue = run.catch(() => undefined);
    return run;
  }
  private live(p: Player): boolean { return !!this.opt.api?.configured && p.raid > 0; }

  // ---- inputs: the only thing a player sends
  input(p: Player, msg: { ack?: number; ea?: number; rt?: number; i?: Input[] }): void {
    if (typeof msg.ack === "number" && p.sent.has(msg.ack)) p.ackSnap = msg.ack;
    if (typeof msg.ea === "number" && msg.ea > p.evAcked && msg.ea <= p.evSeq) { p.evAcked = msg.ea; while (p.evs.length && p.evs[0]!.id <= p.evAcked) p.evs.shift(); }
    if (typeof msg.rt === "number" && Number.isFinite(msg.rt)) p.rt = Math.min(this.tick, Math.max(this.tick - Math.round(REWIND_MAX_S * TICK_HZ), Math.floor(msg.rt)));
    const now = this.now();
    p.bank = Math.min(BANK_MAX, p.bank + Math.max(0, now - p.bankAt)); p.bankAt = now;
    const list = Array.isArray(msg.i) ? msg.i.filter((q) => q && Number.isSafeInteger(q.s) && q.s > p.lastSeq).sort((a, b) => a.s - b.s) : [];
    for (const q of list) {
      if (q.s > p.lastSeq + 600) continue;   // (nonsense)
      p.lastSeq = q.s; p.inputs++;
      let dt = Number(q.dt); if (!(dt > 0)) dt = 0; dt = Math.min(MAX_INPUT_DT, dt);
      if (dt > p.bank) { p.rejected.speed++; dt = p.bank; }   // (faster than real time: the speed hack stops here)
      p.bank -= dt; p.pt += dt;
      this.move(p, q, dt);
      for (const a of (Array.isArray(q.a) ? q.a.slice(0, 8) : [])) this.action(p, a);
    }
  }
  private move(p: Player, q: Input, dt: number): void {
    if (Number.isInteger(q.r) && !p.dive) p.row = (q.r! & 7);
    p.crouch = Math.min(1, Math.max(0, Number(q.c) || 0)); p.prone = q.pr === 1;
    let sx = Number(q.mx) || 0, sy = Number(q.my) || 0;
    const m = Math.hypot(sx, sy); if (m > 1) { sx /= m; sy /= m; }
    if (!p.alive || p.dive || p.kb.t > 0 || p.pt < p.rootUntil || dt <= 0) { p.walking = false; p.sprinting = false; return; }
    const { tx, ty, m: mm } = groundDir(sx, sy);
    p.walking = mm > 0.15;
    if (!p.walking) { p.sprinting = false; return; }
    p.sprinting = q.sp === 1 && !p.prone && p.crouch < .01 && p.speedF >= 0.75;
    const dist = stepDistance({ sprinting: p.sprinting, prone: p.prone, crouch: p.crouch, speed: p.speedF, boost: p.pt < p.boostUntil }, mm, dt);
    [p.x, p.y] = walkFrom(this.scene, p.x, p.y, tx, ty, dist);
  }
  private aim(a: { gx?: unknown; gy?: unknown }, p: Player): [number, number] {
    const gx = Number(a.gx), gy = Number(a.gy), m = Math.hypot(gx, gy);
    return m > 1e-6 && Number.isFinite(m) ? [gx / m, gy / m] : rowVector(p.row);
  }
  private action(p: Player, a: Action): void {
    if (!a || typeof a !== "object") return;
    // a raid: no pistol, no truck, no barricades, nothing eaten through the server (as on the page's raid); a body is
    // searched like a stash (timed here)
    if (this.isRaid) switch (a.k) {
      case "fire": case "bash": case "use": case "build": case "repair": case "ready": p.rejected.fire++; return;
      case "body": return this.startSearch(p, { z: Number(a.z) });
      case "search": return this.startSearch(p, a);
      case "leave": if (!p.over) this.endRun(p, false, false); return;
      case "raid": if (!p.raid && Number.isSafeInteger(a.id) && a.id > 0) { p.raid = a.id; void this.readInventory(p); void this.loadRaid(p); } return;
    }
    switch (a.k) {
      case "fire": return this.fire(p, a);
      case "punch": case "kick": return this.melee(p, a.k, this.aim(a, p));
      case "bash": return this.bash(p, this.aim(a, p));
      case "reload": return this.reload(p);
      case "swap": if (p.alive) { p.useSecond = !p.useSecond; p.gunOut = !this.isRaid && (p.useSecond ? p.second : p.primary) === "pistol"; } return;
      case "gun": if (!this.opt.api?.configured) p.gunOut = !!a.out; return;
      case "jump": if (p.alive && !p.dive && !p.prone) p.jumpT = p.pt; return;
      case "dive": if (p.alive && !p.dive && !p.prone && p.pt >= p.rootUntil) { const [dx, dy] = rowVector(Number(a.row) & 7); p.row = Number(a.row) & 7; p.dive = { t: 0, dx, dy, path: 0, dist: DIVE.distance * p.speedF }; } return;
      case "use": return void this.use(p, String(a.code), Number(a.slot));
      case "revive": { const q = this.players.get(String(a.id)); if (q && q.downUntil && !q.dead && p.alive && this.friends(p, q) && Math.hypot(q.x - p.x, q.y - p.y) < 1.6) p.reviving = { id: q.id, t: 0 }; return; }
      case "build": return void this.build(p, a);
      case "repair": return void this.repair(p, Number(a.id));
      case "body": return void this.body(p, Number(a.z));
      case "inv": return void this.readInventory(p);
      case "raid": if (!p.raid && Number.isSafeInteger(a.id) && a.id > 0) { p.raid = a.id; void this.readInventory(p); } return;
      case "ready": if (this.breakT > 0 && p.alive) this.breakT = 0.01; return;
      case "act": if (typeof a.c === "string" && a.c.length < 24) p.act = { c: a.c, f: Math.min(40, Number(a.f) || 12), n: Math.min(24, Number(a.n) || 9), at: this.now() }; return;
      case "door": return this.door(p, Number(a.i));
    }
  }
  /** Through a door (into a building or a container, or back out): only from where it is. */
  private door(p: Player, i: number): void {
    const d = Number.isInteger(i) ? this.doors[i] : undefined;
    if (!d || !p.alive || p.dive || Math.hypot(d.x - p.x, d.y - p.y) > RAID.doorReach) { p.rejected.reach++; return; }
    [p.x, p.y] = resolveIn(this.scene, d.to[0], d.to[1]);
    if (p.search) { p.search = null; this.event(p, "search", { cancel: 1 }); }
    this.closeStash(p);
  }

  // ---- a raid: the raid in the database, searching, the open stash, the way out
  /** Reads the raider's raid (gs_raid, with their own token: only their own raid answers) and holds them to it. */
  private async loadRaid(p: Player): Promise<void> {
    if (!p.raid || p.rinfo || p.rinfoAsked) return;
    p.rinfoAsked = true;
    const exitOf = (seed: number): Zone | null => this.zones.length ? this.zones[Math.abs(seed) % this.zones.length]! : null;   // (the page's pickExit)
    if (!this.opt.api?.configured) {   // (a dev match: a raid of the page's length, every stash its own number)
      p.rinfo = { seed: p.raid, endsAt: this.now() + RAID_S, exit: exitOf(p.raid), inv: new Map(this.stashes.map((_, i) => [i + 1, i + 1])), unlocked: new Set(), kind: this.opt.map };
      this.event(p, "raid", { left: RAID_S, exit: p.rinfo.exit?.name ?? "" });
      return;
    }
    try {
      const r = await this.settle<{ mode: string; kind: string; state: string; seed: number; leftS: number; stashes: Array<{ n: number; inv: number; unlocked?: boolean }>; bodies?: number[] }>(p, "raid", {});
      if (r.mode !== "raid" || r.state !== "on") throw new Error("that raid is over");
      if (r.kind !== this.opt.map) throw new Error(`that raid is on the ${r.kind}, not here`);
      p.rinfo = { seed: r.seed, endsAt: this.now() + Math.max(0, Number(r.leftS) || 0), exit: exitOf(r.seed), inv: new Map(r.stashes.map((q) => [q.n, q.inv])),
        unlocked: new Set(r.stashes.filter((q) => q.unlocked).map((q) => q.n)), kind: r.kind };
      for (const z of r.bodies ?? []) p.bodies.add(z);
      this.event(p, "raid", { left: Math.round(Number(r.leftS) || 0), exit: p.rinfo.exit?.name ?? "" });
      this.log(`${p.name}: raid ${p.raid} (${r.kind}, ${Math.round(r.leftS)} s left)`);
    } catch (e) {
      p.rinfoAsked = false; p.raid = 0;   // (they may name another)
      this.event(p, "msg", { text: (e as Error).message });
    }
  }
  /** A search begins: a stash spot in reach (n, 1-based: the database's order) or a body this server saw fall (z). */
  private startSearch(p: Player, a: { n?: unknown; z?: unknown }): void {
    if (!p.alive || p.over || p.search) return;
    if (!p.rinfo) { this.event(p, "msg", { text: "The raid has not started yet" }); return; }
    if (a.z !== undefined && a.z !== null) {
      const z = this.zs.find((q) => q.id === Number(a.z));
      if (!z || z.state !== "dead" || Math.hypot(z.x - p.x, z.y - p.y) > RAID.bodyReach) { p.rejected.reach++; return; }
      const box = { x: z.x - 0.3, y: z.y - 0.3, w: 0.6, d: 0.6 };
      if (p.bodies.has(z.id)) { this.openBody(p, z.id, box); return; }   // (searched before: it opens again at once)
      p.search = { n: 0, z: z.id, t: 0, box };
      return;
    }
    const n = Number(a.n), st = Number.isInteger(n) ? this.stashes[n - 1] : undefined;
    if (!st || !p.rinfo.inv.has(n) || (st.secret && !st.found)) { p.rejected.reach++; return; }
    const box = stashBox(st);
    if (rectDist(box, p.x, p.y) + 0.35 >= REACH + RAID.reachSlack) { p.rejected.reach++; return; }
    if (p.rinfo.unlocked.has(n)) { this.unlock(p, n, box); return; }
    p.search = { n, z: 0, t: 0, box };
  }
  /** A searched stash opens for this raider (gs_open: unlocked for their raid, and the one held open). */
  private unlock(p: Player, n: number, box: Box): void {
    const ri = p.rinfo!;
    p.opened = box;
    if (!this.live(p)) { ri.unlocked.add(n); this.event(p, "unlock", { n, inv: ri.inv.get(n) ?? 0, count: 0 }); return; }
    this.settle<{ inv: number; count: number }>(p, "open", { spot: n })
      .then((r) => { ri.unlocked.add(n); this.event(p, "unlock", { n, inv: r.inv, count: r.count }); })
      .catch((e) => { p.opened = null; this.event(p, "msg", { text: (e as Error).message }); });
  }
  private openBody(p: Player, z: number, box: Box): void {
    p.opened = box;
    if (!this.live(p)) { p.bodies.add(z); this.event(p, "body", { z, inv: 0, count: 0 }); return; }
    this.settle<{ inv: number; count: number }>(p, "body", { zombie: z })
      .then((r) => { p.bodies.add(z); this.event(p, "body", { z, inv: r.inv, count: r.count }); })
      .catch((e) => { p.opened = null; this.event(p, "msg", { text: (e as Error).message }); });
  }
  /** The open stash is locked again (walked away, through a door, out of the raid). */
  private closeStash(p: Player): void {
    if (!p.opened) return;
    p.opened = null;
    if (this.live(p) && p.rinfo && !p.over) this.settle(p, "close", {}).catch(() => undefined);
  }
  /** A raider's moment: the search under way, the open stash, the way out, the clock. */
  private stepRaider(p: Player, dt: number, now: number): void {
    const ri = p.rinfo;
    if (!ri || p.over) return;
    if (p.search) {
      const s = p.search, far = s.z ? RAID.bodyReach : REACH + RAID.reachSlack;
      if (!p.alive || p.walking || p.dive || rectDist(s.box, p.x, p.y) + (s.z ? 0 : 0.35) >= far) { p.search = null; this.event(p, "search", { cancel: 1 }); }
      else if ((s.t += dt) >= SEARCH_S) { p.search = null; if (s.z) this.openBody(p, s.z, s.box); else this.unlock(p, s.n, s.box); }
    }
    if (p.opened && rectDist(p.opened, p.x, p.y) > REACH + RAID.leaveSlack) this.closeStash(p);
    if (this.live(p) && now - p.invAt > RAID.invEveryS) { p.invAt = now; void this.readInventory(p); }
    if (now >= ri.endsAt) {   // (the clock: out of time is dead, as the page's raid has it)
      if (!p.dead) { p.dead = true; p.downUntil = 0; p.hp = 0; this.broadcast("dead", { id: p.id, name: p.name }); }
      this.endRun(p, false, true);
      return;
    }
    const z = ri.exit;
    if (z && p.alive && Math.hypot(z.x - p.x, z.y - p.y) < z.r) { p.exT += dt; if (p.exT >= EXTRACT_S) this.endRun(p, true); }
    else p.exT = 0;
  }
  /** Raiders who cannot hurt each other: the same party (zombie runs: everyone). */
  friends(p: Player, q: Player): boolean { return !this.isRaid || (p.party > 0 && p.party === q.party); }
  /** Where the other players were when this one saw them (drawn a little in the past): lag compensation, as for zombies. */
  private rewoundPlayers(p: Player): (q: Player) => [number, number] {
    const h = this.hist.find((e) => e.tick === p.rt);
    return (q) => h?.pl.get(q.id) ?? [q.x, q.y];
  }
  /** A raid's wanderer, far from everyone (the page's spawnZed): somewhere clear, at least 12 tiles from each player. */
  private spawnFar(from: Array<[number, number]>): void {
    for (let tries = 0; tries < 60; tries++) {
      const x = 2 + this.zr() * (N - 4), y = 2 + this.zr() * (N - 4);
      if (from.some(([fx, fy]) => Math.hypot(x - fx, y - fy) < 12)) continue;
      const [rx, ry] = resolveIn(this.scene, x, y, this.ZZ.r);
      if (Math.hypot(rx - x, ry - y) > 0.01) continue;
      this.addZombie(chooseZed(this.zr()), x, y, true);
      return;
    }
  }
  /** A raid's zombies: the dead lie a while; a new one turns up now and then, far from everyone, while there are few. */
  private stepRaidZeds(dt: number): void {
    const alive = this.zs.filter((z) => z.state !== "dead").length;
    const raiders = [...this.players.values()].filter((p) => !p.over).length;   // (those still raiding: the page's own count of the others here)
    if (alive >= this.ZZ.count + Math.min(4, Math.max(0, raiders - 1) * 2)) return;
    if ((this.respawnT += dt) < this.ZZ.respawnS) return;
    this.respawnT = 0;
    this.spawnFar([...this.players.values()].filter((p) => !p.over).map((p) => [p.x, p.y] as [number, number]));
  }
  /** Zombie positions as the player saw them (they draw zombies a little in the past): lag compensation. */
  private rewound(p: Player): (z: SimZed) => [number, number] {
    const h = this.hist.find((e) => e.tick === p.rt);
    return (z) => h?.pos.get(z.id) ?? [z.x, z.y];
  }
  private withRewind<T>(p: Player, f: () => T): T {
    const at = this.rewound(p), saved = this.zs.map((z) => [z.x, z.y] as [number, number]);
    for (const z of this.zs) [z.x, z.y] = at(z);
    try { return f(); } finally { this.zs.forEach((z, i) => { [z.x, z.y] = saved[i]!; }); }
  }
  private fire(p: Player, a: { gx: number; gy: number; z?: number; part?: number }): void {
    if (!p.alive || p.dive || !p.gunOut) { p.rejected.fire++; return; }
    if (p.pt < p.reloadUntil || p.pt - p.lastShot < GUN.cooldown - 1e-3) { p.rejected.fire++; return; }   // (fire-rate hack: refused)
    if (p.mag <= 0) { this.reload(p); return; }
    let [gx, gy] = this.aim(a, p);
    p.mag--; p.lastShot = p.pt;
    const res = this.withRewind(p, () => {
      // the zombie the pointer was on: trusted only when it really is along the aim (within ~20°) and in range
      let sure: SimZed | null = null, part = 0;
      const hz = this.zs.find((z) => z.id === Number(a.z) && z.state !== "dead");
      if (hz) {
        const dx = hz.x - p.x, dy = hz.y - p.y, d = Math.hypot(dx, dy);
        const ang = d > 1e-3 ? Math.acos(Math.max(-1, Math.min(1, (dx * gx + dy * gy) / d))) : 9;
        if (d <= GUN.range && ang < 0.35) { sure = hz; gx = dx / d; gy = dy / d; if ([1, 2, 4, 8, 16].includes(Number(a.part)) && ang < 0.25) part = Number(a.part); }
        else p.rejected.fire++;
      }
      const { z: best0, t: bt } = shotPick(this.zs, p.x, p.y, [gx, gy], GUN.range, GUN.help, this.ZZ.r, true, [sure]);
      let best = best0, end = bt;
      const stop = shotReach(this.scene, p.x, p.y, gx, gy, bt);
      if (stop < bt) { end = stop; best = null; }   // (a wall first)
      const tx = best ? best.x : p.x + gx * end, ty = best ? best.y : p.y + gy * end;
      return { best, part: best === sure ? part : 0, tx, ty };
    });
    this.broadcast("shot", { id: p.id, x: r2(res.tx), y: r2(res.ty), r: p.row }, p.id);
    if (res.best) this.hit(p, res.best, res.part && res.part !== 16 ? 10 : GUN.damage, 0.5, 0.3, 0.2, res.part);
    this.event(p, "mag", { mag: p.mag });
    if (p.mag <= 0 && p.ammo > 0) this.later(0.25, () => this.reload(p));
  }
  private melee(p: Player, kind: "punch" | "kick", aim: [number, number]): void {
    if (!p.alive || p.dive || p.prone) return;
    if (p.gunOut) { if (kind === "kick") this.bash(p, aim); return; }   // (no fists or feet with the pistol out)
    const w = p.weapon(), A = kind === "kick" ? KICK : { ...PUNCH, damage: w.damage, reach: w.reach, arc: w.arc };
    if (p.pt - p.punchT < PUNCH.cooldown - 1e-3 || p.pt - p.kickT < (kind === "kick" ? KICK.cooldown : 0.45) - 1e-3 || p.pt < p.rootUntil) { p.rejected.fire++; return; }
    const best = this.withRewind(p, () => meleeAssist(this.zs, p.x, p.y, aim, A.reach, this.ZZ.r));
    if (best) { const [bx, by] = this.rewound(p)(best), dx = bx - p.x, dy = by - p.y, m = Math.hypot(dx, dy); if (m > 1e-6) aim = [dx / m, dy / m]; }
    const swing = meleeSwing(kind, w.id) !== null;
    if (kind === "kick") p.kickT = p.pt; else if (swing) { p.punchT = p.pt - 1; p.rootUntil = p.pt + ROOT; } else p.punchT = p.pt;
    const impact = swing ? SWING_IMPACT : kind === "punch" ? JAB_IMPACT : A.impact;
    this.later(impact, () => {
      if (!p.alive) return;
      const hits = this.withRewind(p, () => meleeHits(this.zs.filter((z) => z.state !== "dead"), p.x, p.y, aim, A.reach, A.arc, this.ZZ.r));
      for (const z of hits) this.hit(p, z, A.damage, A.shove, kind === "kick" ? 0.9 : 0.55, kind === "kick" ? 0.32 : 0.25, 0);
      // a raid: the other raiders in reach and in the arc, where this player saw them (the page's hitPlayers, decided here)
      if (this.isRaid) {
        const at = this.rewoundPlayers(p);
        for (const q of this.players.values()) {
          if (q === p || !q.alive || this.friends(p, q)) continue;
          const [qx, qy] = at(q), dx = qx - p.x, dy = qy - p.y, d = Math.hypot(dx, dy);
          if (d > A.reach + R || d < 1e-4) continue;
          if (Math.acos(Math.max(-1, Math.min(1, (dx * aim[0] + dy * aim[1]) / d))) > A.arc / 2 + 0.25) continue;
          this.hurt(q, dx / d, dy / d, A.damage, { by: p, shove: A.shove });
        }
      }
    });
  }
  private bash(p: Player, aim: [number, number]): void {
    if (!p.alive || p.pt < p.reloadUntil || p.pt - p.lastShot < GUN.cooldown - 1e-3) return;
    p.lastShot = p.pt; p.rootUntil = p.pt + ROOT;
    const close = this.withRewind(p, () => this.zs.filter((z) => z.state !== "dead" && Math.hypot(z.x - p.x, z.y - p.y) < GUN.bashReach + this.ZZ.r && ((z.x - p.x) * aim[0] + (z.y - p.y) * aim[1]) > 0.2)
      .sort((a, b) => Math.hypot(a.x - p.x, a.y - p.y) - Math.hypot(b.x - p.x, b.y - p.y))[0]);
    this.later(4 / 12, () => { if (close && close.state !== "dead" && Math.hypot(close.x - p.x, close.y - p.y) < GUN.bashReach + this.ZZ.r + 0.3 + 0.6) this.hit(p, close, GUN.bash, 1.4, 0.6, 0.2, 0); });
  }
  private hit(p: Player, z: SimZed, dmg: number, shove: number, stun: number, kbT: number, part: number): void {
    const res = applyHit(z, dmg, shove, stun, kbT, [p.x, p.y], p.id, part, this.now(), this.zr);
    if (!res) return;
    this.event(p, res.head ? "head" : "hit", { z: z.id, dmg: Math.round(res.dmg), x: r2(z.x), y: r2(z.y), ...(res.head ? { alive: res.survived } : {}), ...(res.dead ? { kill: 1 } : {}) });
    if (res.dead) this.finish(z, p.id);
  }
  private finish(z: SimZed, by: string): void {
    if (z.state === "dead") return;
    z.state = "dead"; z.hp = 0; z.t = 0; z.tgt = null;
    delete z.headless; delete z.woundBy;
    if (z.paid) return;
    z.paid = true;
    this.waveLeft = Math.max(0, this.waveLeft - 1);
    const p = this.players.get(by);
    if (!p) return;
    p.kills++;
    const wave = Math.max(1, this.wave), at = { x: r2(z.x), y: r2(z.y) };
    if (this.isRaid) { this.event(p, "kill", { z: z.id, ...at }); return; }   // (a raid pays nothing for a zombie: its body can be searched)
    if (this.live(p)) {
      this.settle<{ pay: number; cash: number; xp?: number; level?: number; levelUp?: boolean; levelTitle?: string }>(p, "kill", { wave })
        .then((r) => { p.cash = r.cash; this.event(p, "kill", { z: z.id, ...at, pay: r.pay, cash: r.cash, ...(r.xp ? { xp: r.xp, level: r.level, levelUp: r.levelUp, levelTitle: r.levelTitle } : {}) }); })
        .catch((e) => { this.log(`kill pay for ${p.name}: ${(e as Error).message}`); this.event(p, "kill", { z: z.id, ...at, pay: 0 }); });
    } else { const pay = KILL_CASH(wave); p.cash = (p.cash ?? 0) + pay; this.event(p, "kill", { z: z.id, ...at, pay, cash: p.cash }); }
  }
  private reload(p: Player): void {
    if (!p.alive || p.pt < p.reloadUntil || p.mag >= GUN.mag || !p.gunOut) return;
    if (p.ammo <= 0) { this.event(p, "msg", { text: "Out of ammo: buy more at the supply truck" }); return; }
    const want = Math.min(GUN.mag - p.mag, p.ammo);
    p.reloadUntil = p.pt + GUN.reloadS;
    const done = (used: number, left: number): void => { this.later(GUN.reloadS, () => { p.mag = Math.min(GUN.mag, p.mag + used); p.ammo = left; this.event(p, "mag", { mag: p.mag, ammo: p.ammo }); }); };
    if (this.live(p)) this.settle<{ used: number; ammo: number }>(p, "ammo", { used: want }).then((r) => done(r.used, r.ammo)).catch((e) => { this.log(`rounds for ${p.name}: ${(e as Error).message}`); p.reloadUntil = 0; });
    else done(want, p.ammo - want);
  }
  private kinds: Promise<Map<string, { health: number; restore: number }>> | null = null;
  private async use(p: Player, code: string, slot: number): Promise<void> {
    if (!p.alive || !Number.isInteger(slot)) return;
    let add = 0;
    if (this.live(p)) {
      const api = this.opt.api!;
      this.kinds ??= api.call<{ kinds: Array<{ code: string; health: number; restore: number }> }>("POST", "/api/inv/kinds", {}, p.token)
        .then((r) => new Map(r.kinds.map((k) => [k.code, { health: k.health || 0, restore: k.restore || 0 }]))).catch(() => { this.kinds = null; return new Map(); });
      const before = await api.call<{ me: { items: InvItem[] } }>("POST", "/api/inv/me", {}, p.token).catch(() => null);
      const it = before?.me.items.find((i) => i.slot === slot);
      if (!it) return;
      try { await api.call("POST", "/api/inv/use", { slot }, p.token); } catch (e) { this.event(p, "msg", { text: (e as Error).message }); return; }   // (the API takes it: it was really there)
      const k = (await this.kinds).get(it.kind);
      if (it.kind === "energy_drink") p.boostUntil = p.pt + 20;
      add = it.kind === "first_aid" ? ME_HP : k && (k.health > 0 || k.restore > 0) ? Math.max(10, k.health * 2 + k.restore) : 0;
    } else add = code === "medkit" || code === "first_aid" ? ME_HP : code === "bandage" ? 30 : 0;
    if (add > 0 && p.alive) { p.hp = Math.min(ME_HP, p.hp + add); this.event(p, "heal", { add: Math.min(add, ME_HP), hp: p.hp }); }
  }
  private async build(p: Player, a: { kind: string; x: number; y: number; rot: 0 | 1 }): Promise<void> {
    const g = GOODS.find((x) => x.id === a.kind && x.kind === "build");
    if (!g || !p.alive || !Number.isFinite(a.x) || !Number.isFinite(a.y)) return;
    const w = a.rot ? g.d! : g.w!, d = a.rot ? g.w! : g.d!;
    const b: Build = { id: 0, kind: g.id as Build["kind"], x: Math.round((a.x - w / 2) * 4) / 4, y: Math.round((a.y - d / 2) * 4) / 4, w, d, hp: g.hp!, max: g.hp!, solid: g.id !== "spikes", hitT: -9 };
    if (!this.placeOk(p, b)) { p.rejected.reach++; this.event(p, "msg", { text: "Can't build there: clear ground, near you" }); return; }
    if (this.live(p)) {
      try { const r = await this.settle<{ cash: number }>(p, "build", { kind: g.id }); p.cash = r.cash; }
      catch (e) { this.event(p, "msg", { text: (e as Error).message }); return; }
      if (!this.placeOk(p, b, false)) return;
    } else { if ((p.cash ?? 0) < g.price) return; p.cash = (p.cash ?? 0) - g.price; }
    b.id = ++this.buildId; this.builds.push(b); this.fullBAt = 0;
    this.event(p, "built", { kind: g.id, cash: p.cash });
  }
  private placeOk(p: Player, b: Build, near = true): boolean {
    if (b.x < 0.5 || b.y < 0.5 || b.x + b.w > N - 0.5 || b.y + b.d > N - 0.5) return false;
    if (near && Math.hypot(b.x + b.w / 2 - p.x, b.y + b.d / 2 - p.y) > 6) return false;
    const over = (o: { x: number; y: number; w: number; d: number }): boolean => o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.d && o.y + o.d > b.y;
    if (this.solids.some(over) || this.builds.some(over)) return false;
    if (b.solid && ([...this.players.values()].some((q) => q.alive && rectDist(b, q.x, q.y) < R) || this.zs.some((z) => z.state !== "dead" && rectDist(b, z.x, z.y) < this.ZZ.r))) return false;
    return true;
  }
  private async repair(p: Player, id: number): Promise<void> {
    const bd = this.builds.find((b) => b.id === id);
    if (!bd || !p.alive || bd.kind === "spikes" || bd.hp >= bd.max || rectDist(bd, p.x, p.y) > 1.2) { p.rejected.reach++; return; }
    const need = Math.ceil((bd.max - bd.hp) / 4);
    let cost = need;
    if (this.live(p)) { try { const r = await this.settle<{ cash: number; cost: number }>(p, "repair", { cost: need }); p.cash = r.cash; cost = r.cost; } catch (e) { this.event(p, "msg", { text: (e as Error).message }); return; } }
    else { cost = Math.min(need, p.cash ?? 0); p.cash = (p.cash ?? 0) - cost; }
    bd.hp = Math.min(bd.max, bd.hp + cost * 4);
    this.event(p, "repaired", { id, hp: bd.hp, cash: p.cash });
  }
  private async body(p: Player, zid: number): Promise<void> {
    const z = this.zs.find((q) => q.id === zid);
    if (!z || z.state !== "dead" || !p.alive || Math.hypot(z.x - p.x, z.y - p.y) > 1.6) { p.rejected.reach++; return; }
    if (!this.live(p)) { this.event(p, "body", { z: zid, inv: 0, count: 0 }); return; }
    try { const r = await this.settle<{ inv: number; count: number }>(p, "body", { zombie: zid }); this.event(p, "body", { z: zid, inv: r.inv, count: r.count }); }
    catch (e) { this.event(p, "msg", { text: (e as Error).message }); }
  }
  private later(s: number, run: () => void): void { this.pending.push({ at: this.now() + s, run }); }

  // ---- the run's end for a player
  // (a raid: out, died (everything carried is lost), or neither: left, or dropped while calm (the finds are lost))
  private endRun(p: Player, out: boolean, died = !out): void {
    if (p.over) return;
    if (this.isRaid) { if (p.search) { p.search = null; this.event(p, "search", { cancel: 1 }); } this.closeStash(p); }
    p.over = true;
    const state = out ? "out" : died ? "dead" : "lost";
    const done = (r: Record<string, unknown>): void => { this.event(p, "over", { ...r, kills: p.kills, wave: this.wave }); };
    if (this.live(p) && (!this.isRaid || p.rinfo)) this.settle<Record<string, unknown>>(p, "end", { out, died }).then(done).catch((e) => done({ line: (e as Error).message, state, finds: [] }));
    else done({ state, finds: [], line: out ? (this.isRaid ? "You got out." : "You left the run.") : died ? (this.isRaid ? "You died in the raid." : "You were overrun.") : "You left the raid." });
    this.log(`${p.name}: ${this.isRaid ? "raid" : "run"} over (${state}, ${p.kills} kills${this.isRaid ? "" : `, wave ${this.wave}`})`);
  }

  // ---- the step
  step(): void {
    const t0 = performance.now(), dt = 1 / TICK_HZ, now = this.now();
    this.tick++;
    for (let i = this.pending.length - 1; i >= 0; i--) if (this.pending[i]!.at <= now) { const q = this.pending.splice(i, 1)[0]!; q.run(); }
    for (const p of this.players.values()) this.stepPlayer(p, dt, now);
    if (this.isRaid) { for (const p of this.players.values()) this.stepRaider(p, dt, now); this.stepRaidZeds(dt); }
    else this.stepWaves(dt);
    const up = [...this.players.values()].filter((p) => p.alive);
    if (this.zs.some((z) => z.state !== "dead")) for (const p of up) p.nav.update(this.scene, p.x, p.y, now);
    stepZeds(this.scene, this.ZZ, this.zs, dt, {
      now, rand: this.zr, waves: !this.isRaid, selfId: "", doors: this.isRaid ? this.doors : [],
      target: (z) => this.targetOf(z),
      strike: (T, nx, ny, dmg) => { const p = this.players.get(T.id); if (p) this.hurt(p, nx, ny, dmg); },
      hitBuild: (bd, dmg) => { bd.hp = Math.max(0, bd.hp - dmg); bd.hitT = now; if (bd.hp <= 0) { this.builds.splice(this.builds.indexOf(bd), 1); this.fullBAt = 0; } },
      finish: (z, by) => this.finish(z, by),
      navDir: (T, x, y) => this.players.get(T.id)?.nav.dir(x, y) ?? null,
      reaches: (T, x, y) => this.players.get(T.id)?.nav.reaches(x, y) ?? false,
      onScreen: (x, y) => up.some((p) => Math.abs(p.x - x) < 11 && Math.abs(p.y - y) < 11),
      bodies: up,
    });
    for (let i = this.zs.length - 1; i >= 0; i--) if (this.zs[i]!.state === "dead" && this.zs[i]!.t > BODY_S) this.zs.splice(i, 1);
    const pos = new Map<number, [number, number]>(); for (const z of this.zs) pos.set(z.id, [z.x, z.y]);
    const pl = new Map<string, [number, number]>(); if (this.isRaid) for (const p of this.players.values()) pl.set(p.id, [p.x, p.y]);
    this.hist.push({ tick: this.tick, pos, pl }); while (this.hist.length > HISTORY_S * TICK_HZ) this.hist.shift();
    if (Math.floor(this.tick * SNAP_HZ / TICK_HZ) !== Math.floor((this.tick - 1) * SNAP_HZ / TICK_HZ)) this.snapshot(now);
    this.tickMs.push(performance.now() - t0); if (this.tickMs.length > 600) this.tickMs.shift();
  }
  private targetOf(z: SimZed): Target {
    let best: Target = { x: z.x, y: z.y, id: "", alive: false }, bd = Infinity;
    for (const p of this.players.values()) {
      if (!p.alive) continue;
      const d = Math.hypot(p.x - z.x, p.y - z.y);
      if (d < bd) { bd = d; best = { x: p.x, y: p.y, id: p.id, alive: true }; }
    }
    return best;
  }
  // (from: another raider's blow, decided in melee(): it shoves by the blow's own force, the hitter sees it land, and
  // a knockout by a raider is death, no going down)
  private hurt(p: Player, nx: number, ny: number, dmg: number, from?: { by: Player; shove: number }): void {
    if (!p.alive) return;
    p.hp = Math.max(0, p.hp - dmg);
    const sh = from ? from.shove : this.ZZ.shove;
    p.kb = { x: nx * sh, y: ny * sh, t: 0.25 };
    p.hurtT = this.now(); p.jumpT = -9; p.reviving = null;
    if (p.search) { p.search = null; this.event(p, "search", { cancel: 1 }); }
    this.event(p, "hurt", { dmg, nx: r2(nx), ny: r2(ny), hp: p.hp, ...(from ? { by: from.by.name } : {}) });
    if (from) this.event(from.by, "phit", { id: p.id, dmg, ...(p.hp <= 0 ? { kill: 1 } : {}) });
    if (p.hp <= 0) {
      const friend = !from && [...this.players.values()].some((q) => q !== p && q.alive && q.connected && this.friends(p, q));
      if (friend) { p.downUntil = this.now() + DOWN_S; this.broadcast("down", { id: p.id, name: p.name, s: DOWN_S }); }
      else this.die(p, from?.by.name);
    }
  }
  private die(p: Player, by?: string): void {
    if (p.dead && p.over) return;
    p.dead = true; p.downUntil = 0; p.hp = 0;
    this.broadcast("dead", { id: p.id, name: p.name, ...(by ? { by } : {}) });
    this.endRun(p, false);
    // the others who are down with nobody left to pick them up go too
    for (const q of this.players.values()) if (q.downUntil && !q.dead && ![...this.players.values()].some((f) => f !== q && f.alive && this.friends(q, f))) this.die(q);
  }
  private stepPlayer(p: Player, dt: number, now: number): void {
    if (p.kb.t > 0) {
      const f = Math.min(dt, p.kb.t) / 0.25, n2 = Math.max(1, Math.ceil(Math.hypot(p.kb.x, p.kb.y) * f / 0.08));
      for (let k = 0; k < n2; k++) [p.x, p.y] = resolveIn(this.scene, p.x + p.kb.x * f / n2, p.y + p.kb.y * f / n2);
      p.kb.t -= dt;
    }
    if (p.dive) {
      const q = p.dive; q.t = Math.min(1, q.t + dt / DIVE.seconds);
      const path = divePath(q.t), distance = q.dist * (path - q.path), n = Math.max(1, Math.ceil(distance / .075));
      for (let i = 0; i < n; i++) [p.x, p.y] = resolveIn(this.scene, p.x + q.dx * distance / n, p.y + q.dy * distance / n);
      q.path = path; if (q.t >= 1) p.dive = null;
    }
    if (p.downUntil && !p.dead && now >= p.downUntil) this.die(p);
    if (p.reviving) {
      const q = this.players.get(p.reviving.id);
      if (!q || !q.downUntil || q.dead || p.walking || !p.alive || Math.hypot(q.x - p.x, q.y - p.y) > 1.6) p.reviving = null;
      else if ((p.reviving.t += dt) >= REVIVE_S) { q.downUntil = 0; q.hp = REVIVE_HP; p.reviving = null; this.broadcast("up", { id: q.id, by: p.name }); }
    }
    // gone for longer than the grace: the run ends (alive and not just hit: it keeps what was found)
    if (!p.sock && p.goneAt && now - p.goneAt >= RECONNECT_GRACE_S && !p.over) {
      // (a raid: dropping out is never a way out; calm, the finds are lost; just hit, it is death, so leaving a fight
      // by pulling the cable costs what a death costs)
      if (p.alive && now - p.hurtT > (this.isRaid ? RAID.calmS : 10)) this.endRun(p, !this.isRaid, false); else { p.dead = true; this.endRun(p, false); }
    }
  }
  private stepWaves(dt: number): void {
    const now = this.now();
    for (const bd of this.builds) if (bd.kind === "spikes" && bd.hp > 0) for (const z of this.zs) {
      if (z.state === "dead" || rectDist(bd, z.x, z.y) > 0.05) continue;
      z.hp -= 18 * dt; z.hitT = now;
      if (z.hp <= 0) this.finish(z, z.woundBy ?? "");
    }
    if (![...this.players.values()].some((p) => p.alive)) return;   // (nobody up: the world waits)
    const alive = this.zs.filter((z) => z.state !== "dead").length, cap = Math.min(SPAWN.aliveMax + Math.max(0, this.players.size - 1) * 4, SPAWN.aliveBase + SPAWN.alivePerWave * this.wave + (this.players.size - 1) * 2);
    if (this.spawnQ > 0 && alive < cap) {
      this.spawnT -= dt;
      if (this.spawnT <= 0) {
        this.groupLeft--;
        if (this.groupLeft <= 0) { this.groupLeft = SPAWN.group[0] + Math.floor(this.zr() * (SPAWN.group[1] - SPAWN.group[0] + 1)); this.spawnT = SPAWN.pauseS[0] + this.zr() * (SPAWN.pauseS[1] - SPAWN.pauseS[0]); }
        else this.spawnT = SPAWN.inGroupS + this.zr() * 0.6;
        const [ex, ey] = this.edges[Math.floor(this.zr() * this.edges.length)]!, [x, y] = resolveIn(this.scene, ex + (this.zr() - 0.5) * 2, ey + (this.zr() - 0.5) * 2, this.ZZ.r);
        this.addZombie(chooseZed(this.zr(), this.wave), x, y);
        this.spawnQ--;
      }
    }
    if (this.wave > 0 && this.waveLeft <= 0 && this.spawnQ <= 0 && this.breakT <= 0) {
      this.breakT = WAVE_BREAK_S;
      this.broadcast("clear", { wave: this.wave, s: WAVE_BREAK_S });
    }
    if (this.breakT > 0) { this.breakT -= dt; if (this.breakT <= 0) { this.breakT = 0; this.startWave(); } }
  }
  addZombie(type: (typeof TYPES)[number], x: number, y: number, wander = false): SimZed {
    const z = newZombie(this.ZZ, ++this.zid, type, x, y, this.zr, wander);
    this.zs.push(z);
    return z;
  }
  startWave(): void {
    this.wave++;
    toughen(this.ZZ, Z, this.wave);
    this.ZZ.see = 999; this.ZZ.lose = 999;
    // more players, more zombies: half as many again for each one after the first
    this.waveLeft = Math.round((4 + this.wave * 2) * (1 + 0.5 * Math.max(0, [...this.players.values()].filter((p) => !p.over).length - 1)));
    this.spawnQ = this.waveLeft; this.spawnT = 0;
    this.broadcast("wave", { wave: this.wave, left: this.waveLeft });
  }

  // ---- snapshots
  private zrow(z: SimZed, now: number): number[] {
    return [z.id, Math.round(z.x * 100), Math.round(z.y * 100), Math.ceil(Math.max(0, z.hp)), ZSTATE.indexOf(z.state), z.row, z.max ?? this.ZZ.hp, z.missing ?? 0,
      z.guard ? -1 : TYPES.indexOf(z.typeId ?? "walker"),
      z.state === "windup" || z.state === "stunned" ? Math.round(z.t * 100) * 10 : 0,
      Math.round((z.headless ?? 0) * 10) * 100,
      z.shoveT !== undefined && now - z.shoveT < .9 ? Math.round((now - z.shoveT) * 100) * 10 : -1,
      ...(z.state === "windup" ? [Math.round(z.dir[0] * 100), Math.round(z.dir[1] * 100)] : [])];
  }
  private prow(q: Player, now: number): PlayerRow {
    const flags = (q.walking ? F.walking : 0) | (q.sprinting ? F.sprinting : 0) | (q.gunOut ? F.gun : 0) | (q.downUntil ? F.down : 0) | (q.dead || q.over ? F.dead : 0) | (q.prone ? F.prone : 0);
    return [q.id, Math.round(q.x * 100), Math.round(q.y * 100), q.row, flags, Math.round(q.hp), q.name, q.body, q.weapon().id, Math.round(q.crouch * 10),
      q.dive ? Math.round(q.dive.t * 100) : -1, q.pt - q.jumpT < 0.8 ? Math.round((q.pt - q.jumpT) / 0.8 * 100) : -1, q.party];
    void now;
  }
  private snapshot(now: number): void {
    const n = ++this.snapN;
    const rows = new Map<number, string>(), list: Array<[number, number[]]> = [];
    for (const z of this.zs) { const r = this.zrow(z, now); rows.set(z.id, JSON.stringify(r)); list.push([z.id, r]); }
    const full = now - this.fullBAt > 3; if (full) this.fullBAt = now;
    const w = this.isRaid ? [0, 0, 0, 0] : [this.wave, this.waveLeft, +this.breakT.toFixed(1), this.spawnQ];
    const bh = this.builds.map((b) => [b.id, Math.round(b.hp)]);
    const B = full ? this.builds.map((b) => ({ ...b, hitT: 0 })) : undefined;
    for (const p of this.players.values()) {
      if (!p.sock) continue;
      const base = p.ackSnap && p.sent.has(p.ackSnap) ? p.ackSnap : 0, prev = base ? p.sent.get(base)! : null;
      const z: number[][] = [], gone: number[] = [];
      for (const [id, r] of list) if (!prev || prev.get(id) !== rows.get(id)) z.push(r);
      if (prev) for (const id of prev.keys()) if (!rows.has(id)) gone.push(id);
      p.sent.set(n, rows);
      for (const k of p.sent.keys()) if (k < n - 40) p.sent.delete(k);
      const others = [...this.players.values()].filter((q) => q !== p && (q.connected || !q.over)).map((q) => this.prow(q, now));
      const msg: Record<string, unknown> = { t: "s", n, base, tk: this.tick, ack: p.lastSeq, you: this.you(p), p: others, z, w, bh };
      if (gone.length) msg.gone = gone;
      if (B) msg.B = B;
      const ev = p.evs.filter((e) => e.id > p.evAcked).slice(0, 64).map((e) => [e.id, e.kind, e.p]);
      if (ev.length) msg.ev = ev;
      const acts = others.length ? [...this.players.values()].filter((q) => q !== p && q.act && now - q.act.at < 0.4).map((q) => [q.id, q.act!.c, q.act!.f, q.act!.n]) : [];
      if (acts.length) msg.acts = acts;
      try { p.sock.send(JSON.stringify(msg)); } catch { /* closed */ }
    }
  }
  /** Nobody connected and nobody coming back (grace over): the match is done. */
  done(now: number): boolean {
    const any = [...this.players.values()].some((p) => p.sock || (now - p.goneAt < RECONNECT_GRACE_S && !p.over));
    if (any) { this.emptySince = 0; return false; }
    if (!this.emptySince) this.emptySince = now;
    return now - this.emptySince > 2 || this.players.size === 0;
  }
  stats(): Record<string, unknown> {
    const ms = [...this.tickMs].sort((a, b) => a - b), pct = (q: number): number => ms.length ? +ms[Math.min(ms.length - 1, Math.floor(ms.length * q))]!.toFixed(3) : 0;
    return { id: this.id, map: this.opt.map, mode: this.opt.mode, key: this.opt.key, players: [...this.players.values()].map((p) => ({ id: p.id, name: p.name, connected: p.connected, hp: p.hp, alive: p.alive, kills: p.kills, inputs: p.inputs, rejected: p.rejected, raid: p.raid, speed: p.speedF, kb: p.kb.t > 0, rooted: p.pt < p.rootUntil, pt: +p.pt.toFixed(2), gun: p.gunOut, held: [p.primary, p.second], mag: p.mag, ammo: p.ammo, x: r2(p.x), y: r2(p.y) })),
      raids: this.isRaid ? [...this.players.values()].map((p) => ({ id: p.id, raid: p.raid, loaded: !!p.rinfo, exit: p.rinfo?.exit ?? null, left: p.rinfo ? Math.round(p.rinfo.endsAt - this.now()) : null, exT: p.exT, unlocked: p.rinfo ? [...p.rinfo.unlocked] : [], party: p.party, over: p.over })) : undefined,
      wave: this.wave, zombies: this.zs.filter((z) => z.state !== "dead").length, tick: this.tick, tickMs: { p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: pct(1) } };
  }
  get dead(): boolean { return this.ended; }
}
export { dir8, PROFILE };
