// The page's side of the game server (gameserver/; protocol: sim/protocol.ts). The player's inputs go up about 30 a
// second, each frame repeating the inputs the server has not confirmed yet (a lost frame costs nothing); snapshots
// come down 20 a second as deltas from the newest one this page acknowledged; reliable events come with them until
// acknowledged, and are taken once. It reconnects by itself and the server resumes the same player.
//
// The scene (extract/game.ts) predicts its own player and corrects toward the server's word (reconcile below); others
// and the zombies are drawn a little in the past between snapshots (net.ts Track), on the server's clock.
import { PROTOCOL, TICK_HZ, INPUT_HZ, INPUT_REDUNDANCY, type Input, type Action, type YouState, type PlayerRow } from "../sim/protocol.js";
import type { RoomState } from "../room.js";

export interface Snapshot { n: number; base: number; tk: number; ack: number; you: YouState; p: PlayerRow[]; z: number[][]; gone?: number[]; w: number[]; B?: unknown[]; bh: number[][]; acts?: Array<[string, string, number, number]> }
export interface Welcome { id: string; match: string; seed: string; map: string; mode: string; rate: number; snapRate: number; tick: number; you: YouState; wave: number }
export interface HelloInfo { token: string; name: string; body: number; mode: "waves" | "raid"; map: string; party: number; room?: string; raid?: number }

/** The game server's address from the page's config.json ("gameserver": "wss://..."); ?gs= overrides it (tests), ?gs=off turns it off. */
export function gameServerUrl(cfg: { gameserver?: string }): string | null {
  const q = new URLSearchParams(location.search).get("gs");
  if (q === "off" || q === "0") return null;
  const u = q || cfg.gameserver || "";
  if (!/^wss?:\/\//.test(u)) return null;
  return u.replace(/\/+$/, "") + (/\/ws$/.test(u) ? "" : "/ws");
}

export class ServerNet {
  state: RoomState = "connecting";
  rtt = 0;
  id = "";
  welcome: Welcome | null = null;
  private ws: WebSocket | null = null;
  private seq = 0;
  private sentUpTo = 0;   // (inputs up to here have gone out: they never change)
  private unacked: Input[] = [];
  private actions: Action[] = [];
  private lastSnap = 0;
  private evSeen = 0;            // every event up to here was taken
  private readonly evLater = new Set<number>();
  private offset: number | null = null;   // page seconds - server seconds (the lowest seen: the least delayed snapshot)
  private sendTimer = 0;
  private pingTimer = 0;
  private retry = 0;
  private closed = false;
  private readonly stateWatch: Array<(s: RoomState) => void> = [];
  private readonly snapWatch: Array<(s: Snapshot) => void> = [];
  private readonly evWatch: Array<(kind: string, p: Record<string, unknown>) => void> = [];
  private readonly welcomeWatch: Array<(w: Welcome) => void> = [];
  readonly stats = { inSent: 0, snaps: 0, events: 0, dupEvents: 0, reconnects: 0 };
  /** the delay others and zombies are drawn behind the newest snapshot (seconds) */
  readonly delay = 0.12;
  constructor(readonly url: string, readonly hello: HelloInfo) {}

  /** Connects; resolves on the first welcome (rejects when refused or unreachable). */
  start(): Promise<Welcome> {
    return new Promise((res, rej) => {
      let first = true;
      this.welcomeWatch.push((w) => { if (first) { first = false; res(w); } });
      this.open((msg) => { if (first) { first = false; rej(new Error(msg)); } });
      this.sendTimer = window.setInterval(() => this.flush(), 1000 / INPUT_HZ);
      this.pingTimer = window.setInterval(() => this.raw({ t: "ping", c: performance.now() }), 2000);
    });
  }
  private open(fail: (msg: string) => void): void {
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => { this.raw({ t: "hello", v: PROTOCOL, ...this.hello }); };
    ws.onmessage = (e) => {
      let m: Record<string, unknown>;
      try { m = JSON.parse(String(e.data)); } catch { return; }
      if (m.t === "s") this.onSnap(m as unknown as Snapshot & { ev?: Array<[number, string, Record<string, unknown>]> });
      else if (m.t === "pong") this.rtt = this.rtt ? this.rtt * 0.7 + (performance.now() - Number(m.c)) * 0.3 : performance.now() - Number(m.c);
      else if (m.t === "welcome") {
        const w = m as unknown as Welcome; this.welcome = w; this.id = w.id; this.retry = 0;
        this.seq = 0; this.unacked = []; this.sentUpTo = 0;   // (each connection numbers its inputs from 1: the server starts counting again)
        this.lastSnap = 0; this.setState("live");
        for (const f of this.welcomeWatch) f(w);
      } else if (m.t === "err") {
        this.closed = true; fail(String(m.msg)); this.setState("closed");
        if (m.code === "kick" || m.code === "ban") removedByStaff(String(m.msg));
      }
    };
    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.ws = null;
      if (this.closed) { this.setState("closed"); return; }
      if (!this.welcome) { fail("the game server is not answering"); this.closed = true; this.setState("closed"); return; }
      this.setState("reconnecting"); this.stats.reconnects++;
      const wait = Math.min(5000, 300 * 2 ** this.retry++);
      window.setTimeout(() => { if (!this.closed) this.open(() => undefined); }, wait);
    };
  }
  private setState(s: RoomState): void { if (s === this.state) return; this.state = s; for (const f of this.stateWatch) f(s); }
  private raw(m: Record<string, unknown>): void { if (this.ws?.readyState === 1) { this.ws.send(JSON.stringify(m)); } }
  close(): void {
    this.closed = true; window.clearInterval(this.sendTimer); window.clearInterval(this.pingTimer);
    try { this.raw({ t: "bye" }); this.ws?.close(1000); } catch { /* gone */ }
    this.setState("closed");
  }

  // ---- what the scene calls
  onState(f: (s: RoomState) => void): void { this.stateWatch.push(f); }
  onSnapshot(f: (s: Snapshot) => void): void { this.snapWatch.push(f); }
  onEvent(f: (kind: string, p: Record<string, unknown>) => void): void { this.evWatch.push(f); }
  /** Something pressed: it goes with the next input. */
  act(a: Action): void { this.actions.push(a); }
  /** One frame of the player's input; returns its sequence number. */
  input(dt: number, mx: number, my: number, extra: Omit<Input, "s" | "dt" | "mx" | "my" | "a">): number {
    const i: Input = { s: this.seq + 1, dt: Math.min(0.1, Math.max(0, dt)), mx: +mx.toFixed(3), my: +my.toFixed(3), ...extra };
    // the same stick as the last input, not sent yet: one input of up to 0.1 s (the same number: the scene keeps its place)
    const l = this.unacked.at(-1);
    if (l && l.s > this.sentUpTo && !l.a && !this.actions.length && l.mx === i.mx && l.my === i.my && l.sp === i.sp && l.c === i.c && l.pr === i.pr && l.r === i.r && l.dt + i.dt <= 0.1) {
      l.dt = +(l.dt + i.dt).toFixed(4); return l.s;
    }
    this.seq++;
    if (this.actions.length) { i.a = this.actions; this.actions = []; }
    this.unacked.push(i);
    if (this.unacked.length > 240) this.unacked.splice(0, this.unacked.length - 240);
    return i.s;
  }
  private flush(): void {
    if (this.state !== "live" || !this.unacked.length && !this.lastSnap) return;
    // every input not yet confirmed, the oldest first (under heavy loss the confirmations are lost too: nothing may be
    // dropped), at most INPUT_REDUNDANCY * 4 of them
    const i = this.unacked.slice(0, INPUT_REDUNDANCY * 4);
    this.sentUpTo = Math.max(this.sentUpTo, i.at(-1)?.s ?? 0);
    this.raw({ t: "in", ack: this.lastSnap, ea: this.evSeen, rt: Math.floor(this.renderTick()), i });
    this.stats.inSent++;
  }
  private onSnap(s: Snapshot & { ev?: Array<[number, string, Record<string, unknown>]> }): void {
    if (s.n <= this.lastSnap) return;   // (an old one, after a newer)
    this.lastSnap = s.n; this.stats.snaps++;
    const off = performance.now() / 1000 - s.tk / TICK_HZ;
    this.offset = this.offset === null || off < this.offset ? off : this.offset + 0.002;   // (drifts up slowly, so a lasting delay is followed)
    this.unacked = this.unacked.filter((q) => q.s > s.ack);
    for (const [id, kind, p] of s.ev ?? []) {
      if (id <= this.evSeen || this.evLater.has(id)) { this.stats.dupEvents++; continue; }
      this.evLater.add(id); this.stats.events++;
      while (this.evLater.has(this.evSeen + 1)) { this.evLater.delete(this.evSeen + 1); this.evSeen++; }
      for (const f of this.evWatch) f(kind, p);
    }
    for (const f of this.snapWatch) f(s);
  }
  /** A server tick as this page's time (seconds): for the interpolation tracks. */
  stamp(tick: number): number { return tick / TICK_HZ + (this.offset ?? 0); }
  /** The page's time now, on the same clock as stamp(). */
  now(): number { return performance.now() / 1000; }
  /** The server tick the zombies are being drawn at (for the server's lag compensation). */
  renderTick(): number { return this.offset === null ? 0 : (performance.now() / 1000 - this.offset - 0.16) * TICK_HZ; }   // (zombies are drawn 0.16 s back: extract/game.ts)
  /** Inputs not yet confirmed (newest last). */
  pending(): number { return this.unacked.length; }
  // (for net.ts's netBadge, which reads a Room's state, rtt and onState)
  get alone(): boolean { return false; }
}

// Kicked or banned by staff mid-match (server migration 104; the game server drops the player and says why): the match
// is over for this page, so it says so over the scene and offers the way back to the city.
function removedByStaff(msg: string): void {
  if (typeof document === "undefined" || document.getElementById("gs-removed")) return;
  const el = document.createElement("div");
  el.id = "gs-removed";
  el.setAttribute("role", "alertdialog");
  el.style.cssText = "position:fixed;inset:0;z-index:1000;display:grid;place-items:center;padding:20px;background:rgba(6,7,9,.86);backdrop-filter:blur(4px);font-family:system-ui,sans-serif";
  const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  el.innerHTML = `<div style="max-width:420px;padding:24px;border-radius:16px;text-align:center;color:#e9e2d0;background:linear-gradient(180deg,rgba(30,24,24,.97),rgba(18,16,18,.97));border:1px solid #5a2a24;box-shadow:0 30px 80px rgba(0,0,0,.7)">
    <h2 style="margin:0 0 10px;font-weight:500;color:#f1b4a9">You were removed from this match</h2><p style="margin:0 0 16px">${esc(msg)}</p>
    <a href="index.html" style="display:inline-block;padding:9px 18px;border-radius:10px;background:#d4a843;color:#1b1408;font-weight:700;text-decoration:none">Back to the city</a></div>`;
  document.body.appendChild(el);
}
