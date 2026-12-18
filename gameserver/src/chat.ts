// Live chat, carried by the game server (owner, 2026-12-18: better chat, "a chat filter and moderation", and the server
// has the final say on what is sent). Pages connect to /chat; nothing a page says about itself is believed:
//   * who a socket is comes from the player's session token, asked of the game API (gs_hello), the same way the match
//     server admits a player (api.ts);
//   * every line is checked here first (the limits below, a mute this server already knows about, the length) and
//     then by the database's judge (POST /api/ac/chat/gs_send with the game server's secret and the player's token:
//     the filter, the mute, strikes and automatic mutes, and the write that keeps it for history and reports;
//     server/migrations/109_chat.sql). Only a line the judge accepted goes out, and only to the channel's members;
//   * party lines and direct messages are sent through the API with the player's token (/api/ac/chat/send: the same
//     judge, stored in party_chat and direct_messages), then fanned out to the party's or the two players' sockets;
//   * a moderator's delete (chat.delete) goes through the API with their token and is then taken off every page at
//     once; deletes made elsewhere (the Staff panel) are read from the staff log every DEL_POLL_MS and taken off too.
// Channels:
//   global            everyone connected (a slower limit: one line per globalGapSeconds)
//   local             players near you on the city map, by where the database has them (gs_where, every
//                     WHERE_POLL_MS); a player the database has no position for hears and is heard by everyone in the
//                     same room (the page's scene: "map", "casino" ...)
//   party             your party (the database says who is in it)
//   dm:<id>           a friend (the database's rules: friends only, not blocked)
//   match:<id>        a zombie run or raid on this server (you must be in that match: asked of the lobby, read only)
//   table:bj:<id>, table:rl:<id>   a casino table you sit at (asked of the database)
// Protocol (JSON text frames):
//   page -> {t:"hello", v:1, token, room?}   {t:"say", ch, text, n?}   {t:"join", ch}   {t:"leave", ch}
//           {t:"room", room}   {t:"prefs", showProfanity}   {t:"del", id, reason}   {t:"ping"}
//   server -> {t:"welcome", you:{id, name, role, perms, guest, guestLine?}, muted:{until, line}|null, limits}
//             {t:"msg", m:{id, ch, from:{id, name, role}, body, at, peer?}, n?}   (n: the sender's own line, echoed)
//             {t:"no", n?, code, line, until?}   (a line refused: the filter's reason, "slow", "muted" ...)
//             {t:"joined", ch, lines}   {t:"del", id}   {t:"muted", until, line}   {t:"pong"}   {t:"err", code, msg}
// Every limit is a setting in the database (chat.*), read at each hello; the numbers in CHAT are only the defaults.
import type { Api } from "./api.ts";
import type { WsLike } from "./lobby.ts";

export interface ChatLimits { maxLength: number; globalGapSeconds: number; localPer10s: number; partyPer10s: number; dmPer10s: number; floodStrikeAfter: number; localMetres: number; history: number }
export const CHAT = {
  v: 1, MAX_CONNS: 5000, HELLO_MS: 10000, FRAME_MAX: 4096, MATCH_HISTORY: 50, WHERE_POLL_MS: 10000, DEL_POLL_MS: 3000,
  MUTE_RECHECK_MS: 30000, INFLIGHT_MAX: 3,
  limits: { maxLength: 200, globalGapSeconds: 8, localPer10s: 5, partyPer10s: 5, dmPer10s: 6, floodStrikeAfter: 4, localMetres: 500, history: 50 } as ChatLimits,
};

/** What the database says about a socket's player (gs_hello). */
export interface ChatHello { id: number; name: string; role: string | null; perms?: string[]; guest: boolean; guestLine?: string | null; showProfanity: boolean; party: number | null; muted: { until: string; line: string } | null; limits?: Partial<ChatLimits> }
/** The judge's answer for a live line (gs_send) or a party / direct message (send). */
export interface ChatVerdict { ok: boolean; code?: string; line?: string | Record<string, unknown>; until?: string; muted?: string; id?: string; body?: string; masked?: string | null; at?: string; name?: string; role?: string | null; to?: number[] }

/** The game API as the chat needs it. ApiChat is the real one; tests use a stand-in. */
export interface ChatBackend {
  hello(token: string): Promise<ChatHello | null>;
  send(token: string, channel: string, text: string): Promise<ChatVerdict>;
  relay(token: string, kind: "party" | "dm", to: number | null, text: string): Promise<ChatVerdict>;
  strike(token: string, kind: string): Promise<{ muted: { until: string; line: string } | null }>;
  member(token: string, channel: string): Promise<boolean>;
  remove(token: string, id: string, reason: string): Promise<{ ok: boolean; line?: string }>;
  where(ids: string[]): Promise<Record<string, [number, number]>>;
  deleted(after: number | null): Promise<{ ids: string[]; last: number }>;
}

/** The real backend: /api/ac/chat/* (both servers forward it to the database with the body; 109). */
export class ApiChat implements ChatBackend {
  constructor(readonly api: Api) {}
  private gs<T>(name: string, body: Record<string, unknown>, token: string): Promise<T> { return this.api.call<T>("POST", `/api/ac/chat/${name}`, { ...body, gs: this.api.cfg.secret }, token); }
  async hello(token: string): Promise<ChatHello | null> {
    try { return await this.gs<ChatHello>("gs_hello", {}, token); }
    catch (e) { if ((e as { status?: number }).status === 401) return null; throw e; }
  }
  send(token: string, channel: string, text: string): Promise<ChatVerdict> { return this.gs("gs_send", { channel, text }, token); }
  relay(token: string, kind: "party" | "dm", to: number | null, text: string): Promise<ChatVerdict> { return this.api.call("POST", "/api/ac/chat/send", { kind, to, text }, token); }
  strike(token: string, kind: string): Promise<{ muted: { until: string; line: string } | null }> { return this.gs("gs_strike", { kind }, token); }
  async member(token: string, channel: string): Promise<boolean> { return !!(await this.gs<{ member?: boolean }>("gs_member", { channel }, token)).member; }
  remove(token: string, id: string, reason: string): Promise<{ ok: boolean; line?: string }> { return this.api.call("POST", "/api/ac/staff/act", { action: "delete_message", message: id, reason }, token); }
  async where(ids: string[]): Promise<Record<string, [number, number]>> { return (await this.gs<{ where?: Record<string, [number, number]> }>("gs_where", { ids }, "")).where ?? {}; }
  async deleted(after: number | null): Promise<{ ids: string[]; last: number }> { const r = await this.gs<{ ids?: string[]; last?: number }>("gs_deleted", after === null ? {} : { after }, ""); return { ids: r.ids ?? [], last: Number(r.last) || 0 }; }
}

/** For GAMESERVER_DEV=1 (no API): tokens "dev:<id>:<name>", every line accepted, nothing kept. */
export class DevChat implements ChatBackend {
  private seq = 0;
  hello(token: string): Promise<ChatHello | null> {
    const m = /^dev:([0-9]{1,9}):(.{1,24})$/.exec(token);
    return Promise.resolve(m ? { id: Number(m[1]), name: m[2]!, role: null, guest: false, showProfanity: false, party: null, muted: null } : null);
  }
  send(_t: string, _c: string, text: string): Promise<ChatVerdict> { return Promise.resolve({ ok: true, id: `c${++this.seq}`, body: text, masked: null, at: new Date().toISOString() }); }
  relay(): Promise<ChatVerdict> { return Promise.resolve({ ok: false, code: "dev", line: "party and direct messages need the game API" }); }
  strike(): Promise<{ muted: null }> { return Promise.resolve({ muted: null }); }
  member(): Promise<boolean> { return Promise.resolve(false); }
  remove(): Promise<{ ok: boolean }> { return Promise.resolve({ ok: false }); }
  where(): Promise<Record<string, [number, number]>> { return Promise.resolve({}); }
  deleted(): Promise<{ ids: string[]; last: number }> { return Promise.resolve({ ids: [], last: 0 }); }
}

export interface ChatSock { send(t: string): void; close(code?: number, reason?: string): void }
/** A line as this server holds it: the words and the masked words, so each reader gets what they chose to see. */
interface Line { id: string; ch: string; from: { id: number; name: string; role: string | null }; body: string; masked: string | null; at: string }

export class ChatConn {
  room = "map";
  pos: [number, number] | null = null;
  readonly joined = new Set<string>();
  mutedUntil = 0; mutedLine = ""; mutedChecked = 0;
  inflight = 0;
  private chain: Promise<void> = Promise.resolve();
  readonly sent: Record<string, number[]> = {};     // kind -> times of accepted sends (ms)
  readonly floods: number[] = [];                    // times of "slow" refusals (ms)
  constructor(readonly sock: ChatSock, readonly token: string, readonly me: ChatHello, public showProfanity: boolean) {}
  get pid(): number { return this.me.id; }
  can(perm: string): boolean { return !!this.me.perms?.includes(perm); }
  out(m: Record<string, unknown>): void { this.sock.send(JSON.stringify(m)); }
  /** One line at a time per socket, in the order sent. */
  queue(f: () => Promise<void>): void { this.chain = this.chain.then(f, f).catch(() => {}); }
}

const metres = (a: [number, number], b: [number, number]): number => {
  const r = Math.PI / 180, dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
};
const minutesLine = (until: number, now: number): string => { const m = Math.max(1, Math.ceil((until - now) / 60000)); return `You are muted for ${m} minute${m === 1 ? "" : "s"}`; };

export class Chat {
  readonly conns = new Set<ChatConn>();
  private readonly byPlayer = new Map<number, Set<ChatConn>>();
  private readonly matchLog = new Map<string, Line[]>();
  private readonly gone = new Set<string>();         // ids taken off already (a delete told twice goes out once)
  limits: ChatLimits = { ...CHAT.limits };
  private delAfter: number | null = null;
  private timers: number[] = [];
  private polling = { where: false, del: false };
  constructor(readonly opt: { backend: ChatBackend; matchHas?: (match: string, pid: string) => boolean; now?: () => number; log?: (m: string) => void }) {}
  now(): number { return this.opt.now ? this.opt.now() : Date.now(); }
  private log(m: string): void { this.opt.log?.(m); }
  start(): void {
    this.timers.push(setInterval(() => void this.pollWhere(), CHAT.WHERE_POLL_MS) as unknown as number);
    this.timers.push(setInterval(() => void this.pollDeleted(), CHAT.DEL_POLL_MS) as unknown as number);
    void this.pollDeleted();
  }
  stop(): void { for (const t of this.timers) clearInterval(t); this.timers = []; }
  stats(): { conns: number; players: number } { return { conns: this.conns.size, players: this.byPlayer.size }; }

  connect(ws: WsLike): void {
    let conn: ChatConn | null = null, hello = false;
    const sock: ChatSock = { send: (t) => { if (ws.readyState === 1) ws.send(t); }, close: (c, r) => { try { ws.close(c, r); } catch { /* gone */ } } };
    const refuse = (code: string, msg: string): void => { sock.send(JSON.stringify({ t: "err", code, msg })); setTimeout(() => sock.close(4001, code), 50); };
    const helloTimer = setTimeout(() => { if (!hello) refuse("hello", "say hello"); }, CHAT.HELLO_MS);
    ws.addEventListener("message", async (e) => {
      let msg: Record<string, unknown> | null;
      try { msg = typeof e.data === "string" && e.data.length <= CHAT.FRAME_MAX ? JSON.parse(e.data) : null; } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (msg.t === "ping") { sock.send(JSON.stringify({ t: "pong" })); return; }
      if (!hello) {
        if (msg.t !== "hello") return;
        hello = true; clearTimeout(helloTimer);
        try { conn = await this.admit(msg, sock); } catch (err) { refuse("refused", (err as Error).message); }
        return;
      }
      if (conn) this.handle(conn, msg);
    });
    ws.addEventListener("close", () => { clearTimeout(helloTimer); if (conn) this.drop(conn); });
  }

  async admit(h: Record<string, unknown>, sock: ChatSock): Promise<ChatConn> {
    if (h.v !== CHAT.v) throw new Error("reload the page: chat has changed");
    if (this.conns.size >= CHAT.MAX_CONNS) throw new Error("chat is full: try again in a minute");
    const token = String(h.token ?? "");
    if (!token) throw new Error("sign in to chat");
    const me = await this.opt.backend.hello(token).catch(() => { throw new Error("chat could not check who you are: try again"); });
    if (!me || !me.id) throw new Error("sign in to chat");
    if (me.limits) this.limits = { ...this.limits, ...Object.fromEntries(Object.entries(me.limits).filter(([, v]) => Number.isFinite(Number(v))).map(([k, v]) => [k, Number(v)])) };
    const c = new ChatConn(sock, token, me, !!me.showProfanity);
    c.room = cleanRoom(h.room) ?? "map";
    if (me.muted) { c.mutedUntil = Date.parse(me.muted.until) || 0; c.mutedLine = me.muted.line; c.mutedChecked = this.now(); }
    this.conns.add(c);
    let set = this.byPlayer.get(c.pid); if (!set) { set = new Set(); this.byPlayer.set(c.pid, set); } set.add(c);
    c.out({ t: "welcome", v: CHAT.v, you: { id: me.id, name: me.name, role: me.role, perms: me.perms ?? [], guest: me.guest, ...(me.guestLine ? { guestLine: me.guestLine } : {}) },
      muted: c.mutedUntil > this.now() ? { until: new Date(c.mutedUntil).toISOString(), line: minutesLine(c.mutedUntil, this.now()) } : null, limits: this.limits, showProfanity: c.showProfanity });
    return c;
  }

  drop(c: ChatConn): void {
    this.conns.delete(c);
    const set = this.byPlayer.get(c.pid);
    if (set) { set.delete(c); if (!set.size) this.byPlayer.delete(c.pid); }
  }

  handle(c: ChatConn, msg: Record<string, unknown>): void {
    if (msg.t === "say") {
      const ch = String(msg.ch ?? ""), text = String(msg.text ?? ""), n = typeof msg.n === "number" || typeof msg.n === "string" ? msg.n : undefined;
      c.queue(() => this.say(c, ch, text, n));
    } else if (msg.t === "join") void this.join(c, String(msg.ch ?? ""));
    else if (msg.t === "leave") c.joined.delete(String(msg.ch ?? ""));
    else if (msg.t === "room") { const r = cleanRoom(msg.room); if (r) c.room = r; }
    else if (msg.t === "prefs") c.showProfanity = !!msg.showProfanity;   // (what this player sees, nobody else)
    else if (msg.t === "del") void this.remove(c, String(msg.id ?? ""), String(msg.reason ?? ""));
  }

  /** Whether a sender may say one more line of this kind now (and counts it). */
  private allow(c: ChatConn, kind: string): boolean {
    const now = this.now(), L = this.limits;
    const [cap, win] = kind === "global" ? [1, L.globalGapSeconds * 1000] : kind === "party" ? [L.partyPer10s, 10000] : kind === "dm" ? [L.dmPer10s, 10000] : [L.localPer10s, 10000];
    const list = (c.sent[kind] ??= []);
    while (list.length && now - list[0]! >= win) list.shift();
    if (list.length >= cap) return false;
    list.push(now);
    return true;
  }
  private async flooded(c: ChatConn): Promise<void> {
    const now = this.now();
    c.floods.push(now);
    while (c.floods.length && now - c.floods[0]! > 60000) c.floods.shift();
    if (c.floods.length < this.limits.floodStrikeAfter) return;
    c.floods.length = 0;
    try {
      const r = await this.opt.backend.strike(c.token, "spam");
      if (r.muted) this.setMuted(c, Date.parse(r.muted.until), r.muted.line);
    } catch (e) { this.log(`chat strike: ${(e as Error).message}`); }
  }
  private setMuted(c: ChatConn, until: number, line: string): void {
    for (const o of this.byPlayer.get(c.pid) ?? [c]) {
      o.mutedUntil = until; o.mutedLine = line; o.mutedChecked = this.now();
      o.out({ t: "muted", until: new Date(until).toISOString(), line: minutesLine(until, this.now()) });
    }
  }

  async say(c: ChatConn, ch: string, raw: string, n?: unknown): Promise<void> {
    const no = (code: string, line: string, extra: Record<string, unknown> = {}): void => c.out({ t: "no", ...(n !== undefined ? { n } : {}), code, line, ...extra });
    const now = this.now();
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) return no("empty", "Write something first.");
    if (text.length > this.limits.maxLength && !ch.startsWith("dm:") && ch !== "party") return no("long", `At most ${this.limits.maxLength} characters.`);
    if (c.me.guest) return no("guest", c.me.guestLine || "Create an account to chat");
    // a mute this server knows about: refused here, and asked again every MUTE_RECHECK_MS (a moderator may lift it)
    if (c.mutedUntil > now && now - c.mutedChecked < CHAT.MUTE_RECHECK_MS) return no("muted", minutesLine(c.mutedUntil, now), { until: new Date(c.mutedUntil).toISOString() });
    const kind = ch === "global" ? "global" : ch === "local" ? "local" : ch === "party" ? "party" : /^dm:\d{1,18}$/.test(ch) ? "dm"
      : /^match:[a-z0-9_-]{1,40}$/i.test(ch) || /^table:(bj|rl):\d{1,9}$/.test(ch) ? "match" : "";
    if (!kind) return no("channel", "Which chat?");
    if (kind === "match" && !c.joined.has(ch)) return no("channel", "You are not in that match.");
    if (c.inflight >= CHAT.INFLIGHT_MAX || !this.allow(c, kind)) {
      no("slow", kind === "global" ? `Global chat: one message every ${this.limits.globalGapSeconds} seconds.` : "Slow down a little.");
      return this.flooded(c);
    }
    c.inflight++;
    let v: ChatVerdict;
    try {
      v = kind === "party" || kind === "dm" ? await this.opt.backend.relay(c.token, kind, kind === "dm" ? Number(ch.slice(3)) : null, text)
        : await this.opt.backend.send(c.token, ch, text);
    } catch (e) {
      const status = (e as { status?: number }).status;
      no(status === 429 ? "slow" : "error", status && status < 500 ? (e as Error).message : "Chat could not send that: try again.");
      return;
    } finally { c.inflight--; }
    if (!v.ok) {
      if (v.until && (v.code === "muted" || v.muted)) {
        const until = Date.parse(v.until);
        if (until) { this.setMuted(c, until, v.muted ?? String(v.line ?? "")); }
      } else if (v.code === "muted") c.mutedChecked = this.now();
      return no(v.code ?? "blocked", String(v.line ?? "That message was not sent."), v.until ? { until: v.until } : {});
    }
    c.mutedUntil = 0;
    if (kind === "party" || kind === "dm") return this.fanRelay(c, ch, kind, v, n);
    const line: Line = { id: String(v.id), ch, from: { id: c.pid, name: v.name ?? c.me.name, role: v.role ?? c.me.role }, body: String(v.body ?? text), masked: v.masked ?? null, at: String(v.at ?? new Date().toISOString()) };
    if (kind === "match") { const log = this.matchLog.get(ch) ?? []; log.push(line); if (log.length > CHAT.MATCH_HISTORY) log.shift(); this.matchLog.set(ch, log); }
    for (const o of this.members(c, ch)) o.out({ t: "msg", m: this.view(o, line), ...(o === c && n !== undefined ? { n } : {}) });
  }

  /** Who hears a line on a live channel. */
  members(from: ChatConn, ch: string): ChatConn[] {
    if (ch === "global") return [...this.conns];
    if (ch === "local") {
      const R = this.limits.localMetres;
      return [...this.conns].filter((o) => o === from || (o.room === from.room && (!o.pos || !from.pos || metres(o.pos, from.pos) <= R)));
    }
    return [...this.conns].filter((o) => o === from || o.joined.has(ch));
  }
  private view(o: ChatConn, l: Line): Record<string, unknown> {
    return { id: l.id, ch: l.ch, from: l.from, body: !o.showProfanity && l.masked ? l.masked : l.body, at: l.at, ...(l.from.id === o.pid ? { mine: true } : {}) };
  }
  private fanRelay(c: ChatConn, ch: string, kind: "party" | "dm", v: ChatVerdict, n: unknown): void {
    const sent = (typeof v.line === "object" && v.line ? v.line : {}) as Record<string, unknown>;
    const line: Line = { id: String(sent.id ?? ""), ch: kind === "party" ? "party" : ch, from: { id: c.pid, name: c.me.name, role: c.me.role }, body: String(v.body ?? ""), masked: v.masked ?? null, at: String(sent.at ?? new Date().toISOString()) };
    const peer = kind === "dm" ? (sent.peer as { id: number; name: string } | undefined) ?? { id: Number(ch.slice(3)), name: "" } : null;
    for (const pid of v.to ?? [c.pid]) {
      for (const o of this.byPlayer.get(Number(pid)) ?? []) {
        // (a direct message's channel is the other player, seen from each end)
        const m = this.view(o, peer ? { ...line, ch: o.pid === c.pid ? `dm:${peer.id}` : `dm:${c.pid}` } : line);
        if (peer) m.peer = o.pid === c.pid ? peer : { id: c.pid, name: c.me.name };
        o.out({ t: "msg", m, ...(o === c && n !== undefined ? { n } : {}) });
      }
    }
  }

  async join(c: ChatConn, ch: string): Promise<void> {
    let ok = false;
    const m = /^match:([a-z0-9_-]{1,40})$/i.exec(ch);
    if (m) ok = !!this.opt.matchHas?.(m[1]!, `p${c.pid}`);
    else if (/^table:(bj|rl):\d{1,9}$/.test(ch)) { try { ok = await this.opt.backend.member(c.token, ch); } catch { ok = false; } }
    if (!ok) { c.out({ t: "no", code: "join", ch, line: "You are not in that match." }); return; }
    c.joined.add(ch);
    c.out({ t: "joined", ch, lines: (this.matchLog.get(ch) ?? []).map((l) => this.view(c, l)) });
  }

  /** A moderator's delete, through the API with their token (chat.delete, the rank rule, a reason). */
  async remove(c: ChatConn, id: string, reason: string): Promise<void> {
    if (!/^[cpd]\d{1,18}$/.test(id)) return;
    if (!c.can("chat.delete")) { c.out({ t: "no", code: "staff", line: "Staff only." }); return; }
    try {
      const r = await this.opt.backend.remove(c.token, id, reason);
      if (r.ok) this.takeOff([id]); else c.out({ t: "no", code: "del", line: r.line ?? "Could not delete that." });
    } catch (e) { c.out({ t: "no", code: "del", line: (e as Error).message }); }
  }
  /** Lines off every page (and out of the match history). */
  takeOff(ids: string[]): number {
    let n = 0;
    for (const id of ids) {
      if (this.gone.has(id)) continue;
      this.gone.add(id); n++;
      for (const [ch, log] of this.matchLog) { const i = log.findIndex((l) => l.id === id); if (i >= 0) { log.splice(i, 1); this.matchLog.set(ch, log); } }
      for (const o of this.conns) o.out({ t: "del", id });
    }
    if (this.gone.size > 5000) { const keep = [...this.gone].slice(-2000); this.gone.clear(); for (const k of keep) this.gone.add(k); }
    return n;
  }

  async pollDeleted(): Promise<number> {
    if (this.polling.del) return 0;
    this.polling.del = true;
    try {
      const r = await this.opt.backend.deleted(this.delAfter);
      const first = this.delAfter === null;
      this.delAfter = Math.max(this.delAfter ?? 0, r.last);
      return first ? 0 : this.takeOff(r.ids);
    } catch (e) { this.log(`chat deletes: ${(e as Error).message}`); return 0; }
    finally { this.polling.del = false; }
  }
  async pollWhere(): Promise<void> {
    if (this.polling.where || !this.conns.size) return;
    this.polling.where = true;
    try {
      const ids = [...this.byPlayer.keys()].map((id) => `p${id}`);
      const w = await this.opt.backend.where(ids);
      for (const c of this.conns) { const p = w[`p${c.pid}`]; c.pos = p && p.length === 2 ? [Number(p[0]), Number(p[1])] : null; }
    } catch (e) { this.log(`chat positions: ${(e as Error).message}`); }
    finally { this.polling.where = false; }
  }
  /** Forget matches that ended (their history). */
  prune(alive: (match: string) => boolean): void { for (const ch of this.matchLog.keys()) { const m = /^match:(.+)$/.exec(ch); if (m && !alive(m[1]!)) this.matchLog.delete(ch); } }
}

function cleanRoom(r: unknown): string | null {
  const s = String(r ?? "");
  return /^[a-z0-9:_-]{1,40}$/i.test(s) ? s : null;
}
