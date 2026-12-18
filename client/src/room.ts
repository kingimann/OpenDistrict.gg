// A live room for players in the same place at the same time (owner, 2026-12-16: "improve the multiplayer", "all of
// them"; 2026-12-18: "improve the multiplayer network, rewrite what you need make sure everything works properly"):
// co-op zombie runs, the shared extraction yard, duels, the casino floor, the city map. Built on Supabase Realtime's
// Broadcast and Presence (the same Phoenix-channels WebSocket protocol as realtime.ts): what one player sends reaches
// the others in the room straight away, with no database write. Nothing that is worth money travels this way: kills,
// loot, buys and cash stay the server's (each player's own requests); a room only carries where people are and what
// they do, so a lost or forged message costs nothing but a picture.
//
// The shared netcode every scene uses (net.ts holds the pieces that do not need the socket):
// * an envelope on every message: _f (sender, as before), _v (2), _q (the sender's sequence number) and _c (the
//   sender's clock, ms). Older clients ignore the new fields; a message without them is read as before.
// * per-sender clock offsets (the smallest one-way gap seen, so jitter does not move it): `when(from, msg)` says when
//   a message was sent, by this page's clock, for snapshot interpolation (net.ts Track).
// * latest-wins events (on(..., {latest: true})) drop anything older than what was already applied.
// * reliable events (sendReliable): acked in batches, resent until acked (or a few tries), de-duplicated by
//   (sender, seq). Older clients get the first copy under the plain event name and never see the resends (they go
//   as "_rx"), so they cannot apply a hit twice; they are not waited for (their presence has no `nv`).
// * a connection state machine: connecting -> live -> reconnecting (backoff with jitter, a heartbeat that must be
//   answered, the channel's own errors, the browser's offline/online) -> live, and closed. Members are kept through a
//   short drop (GRACE_S) and only reported gone if they are still missing once the room is back.
// * "hello" on every (re)join: everyone already here answers through onHello (the callers send their full state), so
//   late joiners and returning players see everyone at once.
// * a send budget (token bucket): Realtime counts messages per second for the whole project. Over budget, a newer
//   message of the same event replaces the waiting one; reliable ones wait their turn.

export interface RoomConfig { url: string; key: string }
export interface RoomMember { id: string; name: string; [k: string]: unknown }
export type RoomState = "connecting" | "live" | "reconnecting" | "closed";
type Handler = (payload: Record<string, unknown>, from: string) => void;
interface Listen { f: Handler; latest: boolean }

let config: RoomConfig | null = null;
// From the page's config.json ({realtime: {url, key}}): without it there is no room (everyone plays alone).
export function setRoomConfig(c: RoomConfig | null | undefined): void { config = c ?? null; }
export const roomsAvailable = (): boolean => !!config;

// A player's id in rooms: their account id when signed in, else one made up for this tab.
export function guestId(): string {
  try {
    let v = sessionStorage.getItem("openwar.room.id");
    if (!v) { v = "g" + Math.random().toString(36).slice(2, 10); sessionStorage.setItem("openwar.room.id", v); }
    return v;
  } catch { return "g" + Math.random().toString(36).slice(2, 10); }
}

/** The envelope's version (presence meta `nv` and message `_v`). */
export const NET_VERSION = 2;
const BEAT_MS = 15000;        // heartbeat: Realtime drops a socket after 60 s without one
const BEAT_WAIT_MS = 10000;   // no answer to a heartbeat by then: the socket is dead, reconnect
const JOIN_WAIT_MS = 10000;   // no answer to the join by then: try again
const GRACE_S = 10;           // members are kept this long through a drop of the connection
const RESEND_MS = 450, RESEND_TRIES = 6;
const RATE = 20, BURST = 40;  // messages a second per room (sustained, burst)
const now = (): number => performance.now();
/** This page's clock for envelopes, ms (an epoch-like number, so two pages are close to begin with). */
export const netClock = (): number => Math.round(performance.timeOrigin + performance.now());

interface Pending { id: number; event: string; payload: Record<string, unknown>; need: Set<string>; tries: number; next: number }

export class Room {
  private ws: WebSocket | null = null;
  private ref = 0;
  private joinRef = "";
  private beat = 0;
  private pump = 0;
  private retry = 0;
  private retryTimer = 0;
  private joinTimer = 0;
  private beatAsked = 0;          // when the unanswered heartbeat went out (0: none)
  private beatRef = "";
  private shut = false;
  private seq = 0;
  private readonly handlers = new Map<string, Listen[]>();
  private readonly joinWatch: Array<(m: RoomMember) => void> = [];
  private readonly leaveWatch: Array<(id: string) => void> = [];
  private readonly helloWatch: Array<(from: string) => void> = [];
  private readonly stateWatch: Array<(s: RoomState) => void> = [];
  readonly members = new Map<string, RoomMember>();   // who is here (presence), not counting me
  private readonly missing = new Map<string, number>(); // members not seen since a drop: when they went missing
  private readonly lastSeq = new Map<string, number>(); // "from|event" -> newest seq applied (latest-wins)
  private readonly seenRel = new Map<string, Set<number>>(); // from -> reliable seqs already delivered
  private readonly offsets = new Map<string, { min: number; at: number; smooth: number; used: number }>();
  private readonly pending: Pending[] = [];
  private readonly leftAt = new Map<string, number>();   // who left, when: their late messages are not a return
  private acks = new Map<string, number[]>();         // to -> seqs to ack
  private readonly waiting = new Map<string, Record<string, unknown>>();   // over budget: event -> newest payload
  private readonly waitingRel: Array<{ event: string; payload: Record<string, unknown> }> = [];
  private tokens = BURST;
  private tokenAt = now();
  state: RoomState = "connecting";
  /** Round trip to the Realtime server, ms (from the heartbeats; 0 until the first answer). */
  rtt = 0;
  /** How many messages this page sent, and dropped for the budget (for tests and the indicator). */
  readonly stats = { sent: 0, merged: 0, received: 0, resent: 0, dup: 0 };
  get connected(): boolean { return this.state === "live"; }
  private readonly topic: string;
  private presentDone: (() => void) | null = null;
  private presentWait: Promise<void> | null = null;
  // resolves once the room has said who is here (or after `ms`, whichever is first)
  readonly present = (ms = 2500): Promise<void> => this.presentWait ??= new Promise((res) => {
    const t = window.setTimeout(() => { this.presentWait = null; res(); }, ms);
    this.presentDone = () => { window.clearTimeout(t); this.presentWait = null; res(); };
  });
  private readonly online = (): void => { if (this.state === "reconnecting") this.reopen(0); };
  private readonly offline = (): void => { if (this.ws) this.drop(); };

  // watch: only see who is here (the map counting the raiders in a zone), never be counted
  constructor(readonly name: string, readonly me: RoomMember, readonly watch = false) {
    this.topic = `realtime:od-${name}`;
    if (!watch) this.me.nv = NET_VERSION;
    addEventListener("online", this.online); addEventListener("offline", this.offline);
    this.pump = window.setInterval(() => this.tick(), 100);
    this.open();
  }

  on(event: string, f: Handler, opt: { latest?: boolean } = {}): void { const l = this.handlers.get(event) ?? []; l.push({ f, latest: !!opt.latest }); this.handlers.set(event, l); }
  onJoin(f: (m: RoomMember) => void): void { this.joinWatch.push(f); }
  onLeave(f: (id: string) => void): void { this.leaveWatch.push(f); }
  /** Someone (re)joined and asks for everyone's state: send your full state. */
  onHello(f: (from: string) => void): void { this.helloWatch.push(f); }
  onState(f: (s: RoomState) => void): void { this.stateWatch.push(f); }
  /** Nobody else is here: callers can send less. */
  get alone(): boolean { return this.members.size === 0; }
  /** The co-op host: the lowest stable id among the ones given (default: everyone here and me). */
  host(ids: Iterable<string> = [this.me.id, ...this.members.keys()]): string { let h = ""; for (const id of ids) if (!h || id < h) h = id; return h || this.me.id; }

  // To everyone else in the room (never back to me). Over the send budget, the newest of each event waits its turn.
  send(event: string, payload: Record<string, unknown>): void {
    if (this.shut || this.watch) return;
    if (!this.take()) { if (this.waiting.has(event)) this.stats.merged++; this.waiting.delete(event); this.waiting.set(event, payload); return; }
    this.out(event, payload);
  }
  /** An event that must arrive (a hit, a kill, a seat change): acked and resent; `to` limits who must ack. */
  sendReliable(event: string, payload: Record<string, unknown>, to?: string): void {
    if (this.shut || this.watch) return;
    const body = { ...payload, ...(to ? { _to: to } : {}) };
    if (!this.take()) { this.waitingRel.push({ event, payload: body }); return; }
    this.outReliable(event, body, to);
  }
  // What the others see of me (name, look, party): kept up to date in presence.
  track(meta: Partial<RoomMember>): void {
    Object.assign(this.me, meta);
    this.push("presence", { type: "presence", event: "track", payload: this.me });
  }
  /** When `msg` was sent, by its sender's clock (seconds): snapshot times for net.ts Track (exact between two
   *  messages of one sender, whatever the network did to them). A message without a clock (an older client): when it
   *  came, on the same scale (remoteNow). */
  stamp(from: string, msg: Record<string, unknown>): number {
    const c = Number(msg._c);
    return msg._c !== undefined && Number.isFinite(c) ? c / 1000 : this.remoteNow(from);
  }
  /** The sender's clock now, as far as can be told (seconds): the render clock for their snapshots. It follows the
   *  estimated offset gently (at most 10% faster or slower than real time), so a better estimate never jumps. */
  remoteNow(from: string): number {
    const o = this.offsets.get(from), t = now();
    if (!o) return t / 1000;
    const step = Math.max(0, t - o.used) * 0.1;
    o.smooth += Math.max(-step, Math.min(step, o.min - o.smooth)); o.used = t;
    return (t - o.smooth) / 1000;
  }
  /** When `msg` (from `from`) was sent, by this page's clock in seconds (performance.now() / 1000). */
  when(from: string, msg: Record<string, unknown>): number {
    const c = Number(msg._c), o = this.offsets.get(from);
    if (!Number.isFinite(c) || !o) return now() / 1000;
    return Math.min(now(), c + o.min) / 1000;
  }
  close(): void {
    if (this.shut) return;
    this.shut = true;
    this.setState("closed");
    window.clearInterval(this.beat); window.clearInterval(this.pump); window.clearTimeout(this.retryTimer); window.clearTimeout(this.joinTimer);
    removeEventListener("online", this.online); removeEventListener("offline", this.offline);
    const ws = this.ws; this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) { try { this.push("phx_leave", {}, ws); } catch { /* closing */ } ws.close(); }
  }

  // ---- the socket ----
  private setState(s: RoomState): void {
    if (this.state === s) return;
    this.state = s;
    for (const f of this.stateWatch) { try { f(s); } catch (e) { console.error(e); } }
  }
  private open(): void {
    if (!config || this.shut) return;
    if (this.state !== "connecting") this.setState("reconnecting");
    let ws: WebSocket;
    try { ws = new WebSocket(`${config.url}?apikey=${encodeURIComponent(config.key)}&vsn=1.0.0`); }
    catch { this.reopen(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.joinRef = String(++this.ref);
      ws.send(JSON.stringify({ topic: this.topic, event: "phx_join", ref: this.joinRef, join_ref: this.joinRef,
        payload: { config: { broadcast: { self: false, ack: false }, presence: { key: this.me.id }, private: false }, access_token: config!.key } }));
      window.clearTimeout(this.joinTimer);
      this.joinTimer = window.setTimeout(() => { if (this.ws === ws && this.state !== "live") this.drop(); }, JOIN_WAIT_MS);
      window.clearInterval(this.beat); this.beatAsked = 0;
      this.beat = window.setInterval(() => this.heartbeat(ws), BEAT_MS);
    };
    ws.onmessage = (m: MessageEvent<string>) => this.receive(ws, m.data);
    ws.onclose = () => { if (this.ws === ws) this.drop(); };
    ws.onerror = () => { /* onclose follows */ };
  }
  private heartbeat(ws: WebSocket): void {
    if (ws !== this.ws || ws.readyState !== WebSocket.OPEN) return;
    if (this.beatAsked && now() - this.beatAsked > BEAT_WAIT_MS) { this.drop(); return; }
    if (this.beatAsked) return;
    this.beatRef = String(++this.ref); this.beatAsked = now();
    ws.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: this.beatRef, join_ref: null }));
  }
  /** The connection is gone (closed, silent, the channel's error, offline): keep the members a while, reconnect. */
  private drop(): void {
    const ws = this.ws; this.ws = null;
    window.clearInterval(this.beat); window.clearTimeout(this.joinTimer); this.beatAsked = 0;
    if (ws) { ws.onclose = null; ws.onmessage = null; try { ws.close(); } catch { /* gone */ } }
    if (this.shut) return;
    const t = now() / 1000;
    for (const k of this.members.keys()) if (!this.missing.has(k)) this.missing.set(k, t);
    this.setState("reconnecting");
    this.reopen();
  }
  private reopen(ms?: number): void {
    if (this.shut) return;
    window.clearTimeout(this.retryTimer);
    if (this.ws) { const ws = this.ws; this.ws = null; ws.onclose = null; try { ws.close(); } catch { /* gone */ } }
    const wait = ms ?? Math.min(10000, 400 * 2 ** this.retry) * (0.75 + Math.random() * 0.5);
    this.retry = Math.min(this.retry + 1, 6);
    this.setState("reconnecting");
    if (typeof navigator !== "undefined" && navigator.onLine === false && ms === undefined) return;   // (the "online" event reopens)
    this.retryTimer = window.setTimeout(() => this.open(), wait);
  }
  private receive(ws: WebSocket, data: string): void {
    if (ws !== this.ws) return;
    let msg: { topic: string; event: string; payload: Record<string, unknown>; ref?: string | null };
    try { msg = JSON.parse(data) as typeof msg; } catch { return; }
    if (msg.topic === "phoenix" && msg.event === "phx_reply") {
      if (msg.ref && msg.ref === this.beatRef && this.beatAsked) { const r = now() - this.beatAsked; this.rtt = this.rtt ? this.rtt * 0.6 + r * 0.4 : r; this.beatAsked = 0; }
      return;
    }
    if (msg.topic !== this.topic) return;
    if (msg.event === "phx_reply") {
      const ok = (msg.payload as { status?: string }).status === "ok";
      if (msg.ref === this.joinRef) {
        window.clearTimeout(this.joinTimer);
        if (!ok) { this.drop(); return; }
        if (this.state !== "live") {
          this.retry = 0;
          this.setState("live");
          if (!this.watch) { this.track({}); this.out("_hello", {}); }
          // a quick first heartbeat: the round trip for the indicator
          window.setTimeout(() => this.heartbeat(ws), 300);
        }
      }
    } else if (msg.event === "phx_error" || msg.event === "phx_close") {
      if (this.state === "live" || msg.event === "phx_error") this.drop();
    } else if (msg.event === "broadcast") {
      const p = msg.payload as { event?: string; payload?: Record<string, unknown> };
      const body = p.payload, from = typeof body?._f === "string" ? body._f : "";
      if (!p.event || !body || !from || from === this.me.id) return;
      // (a message still on its way when its sender left: dropped, or it would bring them back as a ghost)
      const left = this.leftAt.get(from);
      if (left !== undefined) { if (now() - left < 8000) return; this.leftAt.delete(from); }
      this.stats.received++;
      this.clockFrom(from, body);
      if (p.event === "_ak") { this.acked(from, body); return; }
      if (p.event === "_hello") { for (const f of this.helloWatch) { try { f(from); } catch (e) { console.error(e); } } return; }
      if (p.event === "_rx") { const inner = body.p as Record<string, unknown> | undefined; if (typeof body.e === "string" && inner) this.deliver(body.e, { ...inner, _f: from }, from); return; }
      this.deliver(p.event, body, from);
    } else if (msg.event === "presence_state") {
      const was = new Set(this.members.keys());
      this.members.clear();
      for (const [k, v] of Object.entries(msg.payload)) this.addMember(k, v, was.has(k));
      // members who were here before the drop and are not back: gone (the rest were never away)
      for (const k of was) if (!this.members.has(k)) this.gone(k);
      this.missing.clear();
      this.presentDone?.(); this.presentDone = null;
    } else if (msg.event === "presence_diff") {
      const d = msg.payload as { joins?: Record<string, unknown>; leaves?: Record<string, unknown> };
      for (const k of Object.keys(d.leaves ?? {})) if (!(d.joins && k in d.joins) && this.members.has(k)) this.gone(k);
      for (const [k, v] of Object.entries(d.joins ?? {})) this.addMember(k, v, false);
    }
  }
  private gone(k: string): void {
    this.members.delete(k); this.missing.delete(k); this.offsets.delete(k); this.leftAt.set(k, now());
    for (const [key] of this.lastSeq) if (key.startsWith(k + "|")) this.lastSeq.delete(key);
    for (const q of this.pending) q.need.delete(k);
    for (const f of this.leaveWatch) { try { f(k); } catch (e) { console.error(e); } }
  }
  private deliver(event: string, body: Record<string, unknown>, from: string): void {
    const q = Number(body._q), rel = Number(body._r);
    if (Number.isFinite(rel) && body._r !== undefined) {
      const to = typeof body._to === "string" ? body._to : "";
      if (!to || to === this.me.id) { const l = this.acks.get(from) ?? []; l.push(rel); this.acks.set(from, l); }
      let seen = this.seenRel.get(from);
      if (!seen) { seen = new Set(); this.seenRel.set(from, seen); }
      if (seen.has(rel)) { this.stats.dup++; return; }
      seen.add(rel); if (seen.size > 400) seen.delete(seen.values().next().value!);
    }
    const list = this.handlers.get(event);
    if (!list) return;
    for (const h of list) {
      if (h.latest && Number.isFinite(q) && body._q !== undefined) {
        const key = from + "|" + event, last = this.lastSeq.get(key);
        // (a sender whose seq starts again, a reloaded tab, is far below: taken as new)
        if (last !== undefined && q <= last && last - q < 100000) { this.stats.dup++; return; }
        this.lastSeq.set(key, q);
      }
      try { h.f(body, from); } catch (e) { console.error(e); }
    }
  }
  private clockFrom(from: string, body: Record<string, unknown>): void {
    const c = Number(body._c);
    if (!Number.isFinite(c) || body._c === undefined) return;
    const o = now() - c, t = now(), cur = this.offsets.get(from);
    // the smallest gap is the truest (no queueing in it); it creeps up slowly so a clock change is followed
    if (!cur) this.offsets.set(from, { min: o, at: t, smooth: o, used: t });
    else { const crept = cur.min + (t - cur.at) * 0.002; cur.min = Math.min(crept, o); cur.at = t; }
  }
  private acked(from: string, body: Record<string, unknown>): void {
    const mine = (body.a as Record<string, number[]> | undefined)?.[this.me.id];
    if (!Array.isArray(mine)) return;
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i]!;
      if (mine.includes(q.id)) { q.need.delete(from); if (!q.need.size) this.pending.splice(i, 1); }
    }
  }
  private addMember(key: string, v: unknown, quiet: boolean): void {
    if (key === this.me.id || !key) return;
    const meta = (v as { metas?: Array<Record<string, unknown>> }).metas?.at(-1);
    if (!meta) return;
    const m: RoomMember = { ...(meta as RoomMember), id: key, name: String(meta.name ?? "Player") };
    const fresh = !this.members.has(key) && !quiet;
    this.members.set(key, m); this.leftAt.delete(key);
    this.missing.delete(key);
    if (fresh) for (const f of this.joinWatch) { try { f(m); } catch (e) { console.error(e); } }
  }
  // ---- sending ----
  private take(): boolean {
    const t = now();
    this.tokens = Math.min(BURST, this.tokens + (t - this.tokenAt) / 1000 * RATE); this.tokenAt = t;
    if (this.tokens < 1 || this.waiting.size || this.waitingRel.length) return false;   // (what waits goes first)
    this.tokens--; return true;
  }
  private out(event: string, payload: Record<string, unknown>, extra: Record<string, unknown> = {}): void {
    if (this.push("broadcast", { type: "broadcast", event, payload: { ...payload, ...extra, _f: this.me.id, _v: NET_VERSION, _q: ++this.seq, _c: netClock() } })) this.stats.sent++;
  }
  private outReliable(event: string, body: Record<string, unknown>, to?: string): void {
    const id = this.seq + 1;   // (the seq out() gives it)
    // who must ack: the one it is for, else everyone here who speaks this version
    const need = new Set<string>();
    for (const [k, m] of this.members) if ((!to || k === to) && Number(m.nv) >= NET_VERSION) need.add(k);
    this.out(event, body, { _r: id });
    if (need.size) this.pending.push({ id, event, payload: body, need, tries: 0, next: now() + RESEND_MS });
  }
  private tick(): void {
    const t = now();
    // members missing for too long after a drop: gone
    for (const [k, since] of this.missing) if (t / 1000 - since > GRACE_S) this.gone(k);
    if (this.state !== "live") return;
    // the send budget: what waited goes first (reliable, then the newest of each event)
    this.tokens = Math.min(BURST, this.tokens + (t - this.tokenAt) / 1000 * RATE); this.tokenAt = t;
    while (this.tokens >= 1 && this.waitingRel.length) { const w = this.waitingRel.shift()!; this.tokens--; this.outReliable(w.event, w.payload, typeof w.payload._to === "string" ? w.payload._to : undefined); }
    for (const [event, payload] of [...this.waiting]) { if (this.tokens < 1) break; this.tokens--; this.waiting.delete(event); this.out(event, payload); }
    // acks, in one message
    if (this.acks.size) { const a = Object.fromEntries(this.acks); this.acks = new Map(); this.out("_ak", { a }); this.tokens--; }
    // resends of what was not acked
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i]!;
      if (t < q.next) continue;
      for (const k of q.need) if (!this.members.has(k)) q.need.delete(k);
      if (!q.need.size || q.tries >= RESEND_TRIES) { this.pending.splice(i, 1); continue; }
      q.tries++; q.next = t + RESEND_MS * (1 + q.tries * 0.5);
      this.stats.resent++;
      this.out("_rx", { e: q.event, p: { ...q.payload, _r: q.id } });
    }
  }
  private push(event: string, payload: object, ws = this.ws): boolean {
    if (!ws || ws.readyState !== WebSocket.OPEN || (this.state !== "live" && event !== "phx_leave")) return false;
    try { ws.send(JSON.stringify({ topic: this.topic, event, payload, ref: String(++this.ref), join_ref: this.joinRef })); return true; } catch { return false; }
  }
}

// Reads config.json's realtime block (the pages that are not the map read it themselves).
export async function loadRoomConfig(): Promise<void> {
  try {
    const r = await fetch("config.json");
    if (r.ok) { const c = await r.json() as { realtime?: RoomConfig }; if (c.realtime?.url && c.realtime.key) setRoomConfig(c.realtime); }
  } catch { /* no rooms */ }
}
