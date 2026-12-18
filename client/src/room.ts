// A live room for players in the same place at the same time (owner, 2026-12-16: "improve the multiplayer", "all of
// them"; 2026-12-18: "improve the multiplayer network, rewrite what you need make sure everything works properly"):
// co-op zombie runs, the shared extraction yard, duels, the casino floor, the city map. Built on Supabase Realtime's
// Broadcast and Presence (the same Phoenix-channels WebSocket protocol as realtime.ts): what one player sends reaches
// the others in the room straight away, with no database write. Nothing that is worth money travels this way: kills,
// loot, buys and cash stay the server's (each player's own requests); a room only carries where people are and what
// they do, so a lost or forged message costs nothing but a picture.
//
// The shared netcode every scene uses (net.ts holds the pieces that do not need the socket):
// * an envelope on every message: _f (sender, as before), _v (the protocol), _s (this page's session), _q (the
//   sender's sequence number in it) and _c (the sender's clock, ms). Older clients ignore the new fields; a message
//   without them is read as before.
// * versions: presence carries `nv` (protocol) and the page's build (netupdate.ts). A member on a newer protocol tells
//   this page to update (onNewer, and "_update", which this page also sends once to each older member); a member on
//   an older one is `stale`: the scenes keep it a guest and do not take its world (zombie host).
// * per-sender clock offsets (the smallest one-way gap seen, so jitter does not move it): `when(from, msg)` says when
//   a message was sent, by this page's clock, for snapshot interpolation (net.ts Track).
// * latest-wins events (on(..., {latest: true})) drop anything older than what was already applied.
// * reliable events (sendReliable): acked in batches, resent with capped backoff until acked, for as long as the peer
//   is here or may come back (PARTED_S after its connection dropped), de-duplicated by (sender, session, seq), and
//   coalesced per entity when given a key. Clients before version 2 get the first copy under the plain event name
//   and never see the resends (they go as "_rx"), so they cannot apply a hit twice; they are not waited for.
// * a connection state machine: connecting -> live -> reconnecting (backoff with jitter, a heartbeat that must be
//   answered, the channel's own errors, the browser's offline/online) -> live, and closed. Members are kept through a
//   short drop (GRACE_S) and only reported gone if they are still missing once the room is back.
// * "hello" on every (re)join: everyone already here answers through onHello (the callers send their full state), so
//   late joiners and returning players see everyone at once.
// * a send budget (token bucket): Realtime counts messages per second for the whole project. Over budget, a newer
//   message of the same event replaces the waiting one; reliable ones wait their turn.
// * who is who (server/migrations/108_server_authority.sql, owner 2026-12-18: "I want the server to have final say on
//   everything"): Realtime believes any id and name a page announces. A signed-in page puts a short-lived token from
//   the API in its presence (`pt`: POST /api/ac/presence, an HMAC of the player id and its expiry); every page asks the
//   API which of the tokens it sees are good and whose (POST /api/ac/presence_check), and marks a member that claims an
//   account (an id "p123") without a good token of that account and that name as `unverified`, its name shown with
//   "(unverified)". The limit: this shows impersonation, it cannot stop a page from announcing itself; and Broadcast
//   messages carry only the sender's self-declared id, so a forged page that copies a real player's id is caught by its
//   missing token in presence, not message by message. A member is marked only once the API has answered (a page that
//   cannot reach it marks nobody), and guests (ids that claim no account) are never marked.

import { ownBuild } from "./updater.js";
import * as Api from "./api.js";

// This page's presence token (one for every room), fetched again before it runs out.
let myToken: { pt: string; exp: number; id: string } | null = null;
let myTokenWait: Promise<string | null> | null = null;
function presenceToken(id: string): Promise<string | null> {
  if (!/^p[0-9]+$/.test(id) || !Api.signedIn()) return Promise.resolve(null);
  if (myToken && myToken.id === id && myToken.exp * 1000 - Date.now() > 120000) return Promise.resolve(myToken.pt);
  return myTokenWait ??= Api.post<{ token: string; exp: number; id: string }>("/api/ac/presence", {})
    .then((r) => { myToken = { pt: r.token, exp: r.exp, id: r.id }; return r.id === id ? r.token : null; })
    .catch(() => null).finally(() => { myTokenWait = null; });
}
// What the API said of tokens seen in rooms (shared by every room on the page).
const verdicts = new Map<string, { ok: boolean; id: string | null; name: string | null }>();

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
// 3: the session in the envelope, builds in presence, "_update", reliable events kept until acked. (A test may set
// globalThis.__odNetVersion before the page loads, to play an older client: tests/browser/netsync.js.)
export const NET_VERSION: number = Number((globalThis as { __odNetVersion?: number }).__odNetVersion) || 3;
/** The oldest version that acks reliable events (and so is waited for). */
const ACK_VERSION = 2;
const BEAT_MS = 15000;        // heartbeat: Realtime drops a socket after 60 s without one
const BEAT_WAIT_MS = 10000;   // no answer to a heartbeat by then: the socket is dead, reconnect
const JOIN_WAIT_MS = 10000;   // no answer to the join by then: try again
const GRACE_S = 10;           // members are kept this long through a drop of the connection
const RESEND_MS = 450, RESEND_MAX_MS = 2000;   // resends back off to every 2 s, and never give up while the peer may come back
const PARTED_S = 30;          // a player whose connection dropped (presence left) is still owed its reliable events this long
const PENDING_MAX = 600;      // reliable events waiting for acks, at most (coalesced per entity before that)
const RATE = 20, BURST = 40;  // messages a second per room (sustained, burst)
const now = (): number => performance.now();
/** This page's clock for envelopes, ms (an epoch-like number, so two pages are close to begin with). */
export const netClock = (): number => Math.round(performance.timeOrigin + performance.now());

interface Pending { id: number; event: string; payload: Record<string, unknown>; need: Set<string>; tries: number; next: number; key?: string | undefined }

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
  private readonly parted = new Map<string, number>();   // who left, when: still owed reliable events for PARTED_S
  private readonly told = new Set<string>();             // older clients already asked to update
  /** This page's session: a reloaded tab starts its sequence numbers again, under a new session. */
  readonly session = Math.random().toString(36).slice(2, 8);
  private readonly newerWatch: Array<(m: RoomMember) => void> = [];
  private acks = new Map<string, Map<number, number>>();   // to -> seq -> how many more times to ack it (an ack is sent three times: a lost ack costs a resend)
  private readonly waiting = new Map<string, Record<string, unknown>>();   // over budget: event -> newest payload
  private readonly waitingRel: Array<{ event: string; payload: Record<string, unknown>; key?: string | undefined }> = [];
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
    if (!watch) { this.me.nv = NET_VERSION; this.me.bv = ownBuild(); }
    addEventListener("online", this.online); addEventListener("offline", this.offline);
    this.pump = window.setInterval(() => this.tick(), 100);
    this.open();
    if (!watch) this.refreshToken();
  }
  // my token in my presence, now and again before it runs out
  private tokenTimer = 0;
  private refreshToken(): void {
    void presenceToken(this.me.id).then((pt) => { if (pt && !this.shut && pt !== this.me.pt) this.track({ pt }); });
    window.clearTimeout(this.tokenTimer);
    if (!this.shut) this.tokenTimer = window.setTimeout(() => this.refreshToken(), 10 * 60000);
  }
  // ---- who is who ----
  private readonly toCheck = new Set<string>();
  private checkTimer = 0;
  private readonly verifyWatch: Array<(m: RoomMember) => void> = [];
  /** A member was found verified or not (m.verified, m.unverified). */
  onVerify(f: (m: RoomMember) => void): void { this.verifyWatch.push(f); }
  /** Whether a member is known to be who they claim (true), known not to be (false), or not known yet (null). */
  verifiedOf(id: string): boolean | null { const m = this.members.get(id); return m ? (m.verified === true ? true : m.unverified === true ? false : null) : null; }
  // A member's claim against what the API said of its token; asks the API when it has not said yet.
  private judge(key: string, m: RoomMember): void {
    if (!/^p[0-9]+$/.test(key)) return;   // a guest claims no account
    const pt = typeof m.pt === "string" ? m.pt : "";
    const claimed = String(m.claimed ?? m.name);
    // no token yet: a page that just joined fetches its own; judged once it has had a few seconds to say it
    if (!pt && !m.tokenWait) {
      m.tokenWait = true;
      window.setTimeout(() => { const now = this.members.get(key); if (now === m && !this.shut) this.judge(key, m); }, 4000);
      return;
    }
    const v = pt ? verdicts.get(pt) : { ok: false, id: null, name: null };
    if (!v) { this.toCheck.add(pt); window.clearTimeout(this.checkTimer); this.checkTimer = window.setTimeout(() => void this.check(), 250); return; }
    if (!Api.signedIn() && !pt) return;   // (signed out: nothing can be asked, nobody is marked)
    const good = v.ok && v.id === key && (v.name ?? "") === claimed;
    m.claimed = claimed;
    m.verified = good; m.unverified = !good;
    m.name = good ? claimed : `${claimed} (unverified)`;
    for (const f of this.verifyWatch) { try { f(m); } catch (e) { console.error(e); } }
  }
  private async check(): Promise<void> {
    const tokens = [...this.toCheck].filter((t) => t && !verdicts.has(t)).slice(0, 60);
    this.toCheck.clear();
    if (!tokens.length || !Api.signedIn()) return;
    try {
      const r = await Api.post<{ checked: Array<{ token: string; ok: boolean; id: string | null; name: string | null }> }>("/api/ac/presence_check", { tokens });
      for (const c of r.checked) verdicts.set(c.token, { ok: c.ok, id: c.id, name: c.name });
    } catch { return; }   // the API is not there: nobody is marked
    for (const [k, m] of this.members) if (typeof m.pt === "string" && tokens.includes(m.pt)) this.judge(k, m);
  }

  on(event: string, f: Handler, opt: { latest?: boolean } = {}): void { const l = this.handlers.get(event) ?? []; l.push({ f, latest: !!opt.latest }); this.handlers.set(event, l); }
  onJoin(f: (m: RoomMember) => void): void { this.joinWatch.push(f); }
  onLeave(f: (id: string) => void): void { this.leaveWatch.push(f); }
  /** Someone (re)joined and asks for everyone's state: send your full state. */
  onHello(f: (from: string) => void): void { this.helloWatch.push(f); }
  onState(f: (s: RoomState) => void): void { this.stateWatch.push(f); }
  /** A member runs a newer protocol than this page (or says so with "_update"): this page should reload. */
  onNewer(f: (m: RoomMember) => void): void { this.newerWatch.push(f); }
  /** A member's protocol version (0: an old client that does not say). */
  versionOf(id: string): number { const m = this.members.get(id); return m ? Number(m.nv) || 0 : NET_VERSION; }
  /** A member on an older protocol than this page: a guest only, never trusted with the shared world. */
  stale(id: string): boolean { return this.versionOf(id) < NET_VERSION; }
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
  /** An event that must arrive (a hit, a kill, a seat change): acked and resent (backing off to every 4 s) until it
   *  is, for as long as the peer is here or may come back; `to` limits who must ack. `key` coalesces: a newer event
   *  with the same event, key and target replaces one still waiting for its ack (the latest state of one entity). */
  sendReliable(event: string, payload: Record<string, unknown>, to?: string, key?: string): void {
    if (this.shut || this.watch) return;
    const body = { ...payload, ...(to ? { _to: to } : {}) };
    if (key !== undefined) {
      for (let i = this.pending.length - 1; i >= 0; i--) { const q = this.pending[i]!; if (q.key === key && q.event === event && q.payload._to === body._to) { this.pending.splice(i, 1); this.stats.merged++; } }
      for (let i = this.waitingRel.length - 1; i >= 0; i--) { const w = this.waitingRel[i]!; if (w.key === key && w.event === event && w.payload._to === body._to) { this.waitingRel.splice(i, 1); this.stats.merged++; } }
    }
    if (!this.take()) { this.waitingRel.push({ event, payload: body, key }); return; }
    this.outReliable(event, body, to, key);
  }
  /** Reliable events still waiting for an ack (tests and the indicator). */
  get unacked(): number { return this.pending.length + this.waitingRel.length; }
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
    window.clearTimeout(this.tokenTimer); window.clearTimeout(this.checkTimer);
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
      if (p.event === "_update") { if (Number(body.nv) > NET_VERSION && (!body.to || body.to === this.me.id)) for (const f of this.newerWatch) { try { f(this.members.get(from) ?? { id: from, name: "", nv: Number(body.nv) }); } catch (e) { console.error(e); } } return; }
      if (p.event === "_hello") { for (const f of this.helloWatch) { try { f(from); } catch (e) { console.error(e); } } return; }
      if (p.event === "_rx") { const inner = body.p as Record<string, unknown> | undefined; if (typeof body.e === "string" && inner) this.deliver(body.e, { ...inner, _f: from, _s: body._s }, from); return; }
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
    const m = this.members.get(k);
    this.members.delete(k); this.missing.delete(k); this.offsets.delete(k); this.leftAt.set(k, now());
    // (their reliable events stay owed a while: a dropped connection comes back, and gets them then)
    if (m && Number(m.nv) >= ACK_VERSION) this.parted.set(k, now()); else for (const q of this.pending) q.need.delete(k);
    for (const [key] of this.lastSeq) if (key.startsWith(k + "|")) this.lastSeq.delete(key);
    for (const f of this.leaveWatch) { try { f(k); } catch (e) { console.error(e); } }
  }
  private deliver(event: string, body: Record<string, unknown>, from: string): void {
    const q = Number(body._q), rel = Number(body._r), who = from + "|" + (typeof body._s === "string" ? body._s : "");
    if (Number.isFinite(rel) && body._r !== undefined) {
      const to = typeof body._to === "string" ? body._to : "";
      if (!to || to === this.me.id) { const l = this.acks.get(from) ?? new Map<number, number>(); l.set(rel, 3); this.acks.set(from, l); }
      let seen = this.seenRel.get(who);
      if (!seen) { seen = new Set(); this.seenRel.set(who, seen); if (this.seenRel.size > 64) this.seenRel.delete(this.seenRel.keys().next().value!); }
      if (seen.has(rel)) { this.stats.dup++; return; }
      seen.add(rel); if (seen.size > 4000) seen.delete(seen.values().next().value!);
    }
    const list = this.handlers.get(event);
    if (!list) return;
    for (const h of list) {
      if (h.latest && Number.isFinite(q) && body._q !== undefined) {
        const key = who + "|" + event, last = this.lastSeq.get(key);
        // (a reloaded tab is a new session, with its own numbers)
        if (last !== undefined && q <= last) { this.stats.dup++; return; }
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
    // (two pages under one id: the one whose token the API vouched for, else the newest)
    const metas = (v as { metas?: Array<Record<string, unknown>> }).metas ?? [];
    const meta = [...metas].reverse().find((x) => typeof x.pt === "string" && verdicts.get(x.pt)?.ok && verdicts.get(x.pt)?.id === key) ?? metas.at(-1);
    if (!meta) return;
    const m: RoomMember = { ...(meta as RoomMember), id: key, name: String(meta.name ?? "Player") };
    this.judge(key, m);
    const fresh = !this.members.has(key) && !quiet;
    if (this.parted.delete(key)) for (const q of this.pending) if (q.need.has(key)) q.next = 0;   // (back: what they missed, now)
    this.members.set(key, m); this.leftAt.delete(key);
    this.missing.delete(key);
    // versions: a newer member means this page is out of date; an older one is asked (once) to update. Clients from
    // before version 3 have no handler for "_update" and ignore it (their own pages find the new build on reload).
    const nv = Number(m.nv) || 0;
    if (!this.watch && nv > NET_VERSION) for (const f of this.newerWatch) { try { f(m); } catch (e) { console.error(e); } }
    if (!this.watch && nv < NET_VERSION && !this.told.has(key)) { this.told.add(key); this.out("_update", { nv: NET_VERSION, to: key }); }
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
    if (this.push("broadcast", { type: "broadcast", event, payload: { ...payload, ...extra, _f: this.me.id, _v: NET_VERSION, _s: this.session, _q: ++this.seq, _c: netClock() } })) this.stats.sent++;
  }
  private outReliable(event: string, body: Record<string, unknown>, to?: string, key?: string): void {
    const id = this.seq + 1;   // (the seq out() gives it)
    // who must ack: the one it is for (here, or dropped a moment ago and coming back), else everyone here who acks
    const need = new Set<string>();
    for (const [k, m] of this.members) if ((!to || k === to) && Number(m.nv) >= ACK_VERSION) need.add(k);
    for (const k of this.parted.keys()) if (!to || k === to) need.add(k);
    this.out(event, body, { _r: id });
    if (!need.size) return;
    this.pending.push({ id, event, payload: body, need, tries: 0, next: now() + RESEND_MS, key });
    if (this.pending.length > PENDING_MAX) { this.pending.shift(); console.warn("room: too many unacked events, the oldest dropped"); }
  }
  private tick(): void {
    const t = now();
    // members missing for too long after a drop: gone; players gone long enough are owed nothing more
    for (const [k, since] of this.missing) if (t / 1000 - since > GRACE_S) this.gone(k);
    for (const [k, at] of this.parted) if (t - at > PARTED_S * 1000) { this.parted.delete(k); for (const q of this.pending) q.need.delete(k); }
    if (this.state !== "live") return;
    // the send budget: what waited goes first (reliable, then the newest of each event)
    this.tokens = Math.min(BURST, this.tokens + (t - this.tokenAt) / 1000 * RATE); this.tokenAt = t;
    while (this.tokens >= 1 && this.waitingRel.length) { const w = this.waitingRel.shift()!; this.tokens--; this.outReliable(w.event, w.payload, typeof w.payload._to === "string" ? w.payload._to : undefined, w.key); }
    for (const [event, payload] of [...this.waiting]) { if (this.tokens < 1) break; this.tokens--; this.waiting.delete(event); this.out(event, payload); }
    // acks, in one message
    if (this.acks.size) {
      const a: Record<string, number[]> = {};
      for (const [to, l] of this.acks) { a[to] = [...l.keys()]; for (const [id, n] of l) { if (n <= 1) l.delete(id); else l.set(id, n - 1); } if (!l.size) this.acks.delete(to); }
      this.out("_ak", { a }); this.tokens--;
    }
    // resends of what was not acked
    for (let i = this.pending.length - 1; i >= 0; i--) {
      const q = this.pending[i]!;
      if (t < q.next) continue;
      // (owed only to who is here, or dropped and may come back: truly gone, they get the snapshot when they rejoin)
      for (const k of q.need) if (!this.members.has(k) && !this.missing.has(k) && !this.parted.has(k)) q.need.delete(k);
      if (!q.need.size) { this.pending.splice(i, 1); continue; }
      q.tries++; q.next = t + Math.min(RESEND_MAX_MS, RESEND_MS * 1.5 ** q.tries);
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
