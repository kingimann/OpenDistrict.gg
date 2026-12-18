// Matchmaking (owner, 2026-12-18: "Possible to do match making?", then "Yes for extraction and zombies"): players who
// choose Find match in the zombie or extraction lobby connect to /mm and wait in a queue per mode and map. The server
// groups them (a party stays together), up to the mode's cap; a group goes to a short lobby where everyone readies up,
// then all of them get the same private room and start together (zombies: a match on this server keyed by the room;
// extraction: the live yard of that name, joinroom.ts). Strangers never drop into a running match: only a lobby that
// has not started takes more players.
// * A full group forms at once. Otherwise, once the oldest has waited FILL_S, whoever is waiting (two or more) forms a
//   group; anyone who has waited FILL_S may also start now with whoever is there (alone too).
// * The lobby lasts LOBBY_S, or GO_S once everyone in it is ready.
// Protocol (JSON over the WebSocket):
//   page -> {t:"q", v:1, token, mode:"waves"|"extract", map, party?, size?}   (size: how many are in the party; the
//             group holds that many seats, so party members who queue a moment apart are never split)   then {t:"ready"}, {t:"start"}, {t:"cancel"}
//   server -> {t:"q", state:"searching", waited, found, need, canStart}   while searching (each second)
//             {t:"lobby", id, players:[{name, level, ready, you}], need, left, going}   in the lobby (each second)
//             {t:"go", room, mode, map}   then the socket closes;   {t:"err", code, msg} on a refusal
// All numbers are settings, not decisions (MM below).
import type { Api } from "./api.ts";
import type { WsLike } from "./lobby.ts";

export type QMode = "waves" | "extract";
export const MM = { v: 1, cap: { waves: 4, extract: 6 } as Record<QMode, number>, FILL_S: 30, LOBBY_S: 20, GO_S: 3, MAX_TICKETS: 3000 };
const MAPS: Record<QMode, string[]> = { waves: ["yard", "farm", "arena"], extract: ["yard", "farm"] };

export interface QSock { send(t: string): void; close(code?: number, reason?: string): void }
export class Ticket {
  ready = false;
  group: Group | null = null;
  gone = false;
  constructor(readonly id: string, readonly name: string, readonly level: number, readonly mode: QMode, readonly map: string, readonly party: number, readonly sock: QSock, readonly since: number, readonly partySize = 1) {}
}
export class Group {
  going = false;
  constructor(readonly id: string, readonly mode: QMode, readonly map: string, readonly tickets: Ticket[], public until: number) {}
}

export class Matchmaker {
  readonly tickets = new Map<string, Ticket>();   // player id -> ticket
  readonly groups = new Map<string, Group>();
  private timer = 0;
  private lastSend = 0;
  constructor(readonly opt: { api: Api | null; dev: boolean; now?: () => number; log?: (m: string) => void; room?: () => string }) {}
  now(): number { return this.opt.now ? this.opt.now() : performance.now() / 1000; }
  private log(m: string): void { this.opt.log?.(m); }
  private roomId(): string { return this.opt.room ? this.opt.room() : "mm" + crypto.randomUUID().replace(/-/g, "").slice(0, 10); }
  start(): void { this.timer = setInterval(() => this.step(), 250) as unknown as number; }
  stop(): void { clearInterval(this.timer); }

  /** Counts for the lobbies' "N searching" (no names). */
  stats(): Record<QMode, { searching: number; lobby: number }> {
    const s = { waves: { searching: 0, lobby: 0 }, extract: { searching: 0, lobby: 0 } };
    for (const t of this.tickets.values()) s[t.mode][t.group ? "lobby" : "searching"]++;
    return s;
  }

  connect(ws: WsLike): void {
    let ticket: Ticket | null = null, hello = false;
    const sock: QSock = { send: (t) => { if (ws.readyState === 1) ws.send(t); }, close: (c, r) => { try { ws.close(c, r); } catch { /* gone */ } } };
    const refuse = (code: string, msg: string): void => { sock.send(JSON.stringify({ t: "err", code, msg })); setTimeout(() => sock.close(4001, code), 50); };
    const helloTimer = setTimeout(() => { if (!hello) refuse("hello", "say hello"); }, 10000);
    ws.addEventListener("message", async (e) => {
      let msg: Record<string, unknown> | null;
      try { msg = typeof e.data === "string" && e.data.length < 4096 ? JSON.parse(e.data) : null; } catch { return; }
      if (!msg || typeof msg !== "object") return;
      if (!hello) {
        if (msg.t !== "q") return;
        hello = true; clearTimeout(helloTimer);
        try { ticket = await this.admit(msg, sock); } catch (err) { refuse("refused", (err as Error).message); }
        return;
      }
      if (!ticket || ticket.gone) return;
      if (msg.t === "ready") this.ready(ticket);
      else if (msg.t === "start") this.startNow(ticket);
      else if (msg.t === "cancel") { this.leave(ticket); sock.close(1000, "cancelled"); }
    });
    ws.addEventListener("close", () => { clearTimeout(helloTimer); if (ticket && !ticket.gone) this.leave(ticket); });
  }

  async admit(h: Record<string, unknown>, sock: QSock): Promise<Ticket> {
    if (h.v !== MM.v) throw new Error("reload the page: matchmaking has changed");
    const mode = (["waves", "extract"] as const).find((m) => m === h.mode);
    if (!mode) throw new Error("which mode?");
    const map = MAPS[mode].find((m) => m === h.map) ?? "yard";
    if (this.tickets.size >= MM.MAX_TICKETS) throw new Error("matchmaking is full: try again in a minute");
    const token = String(h.token ?? "");
    let id: string, name: string, level = 1, party = 0;
    if (this.opt.dev) {
      const m = /^dev:([a-z0-9_-]{1,24}):(.{1,24})$/i.exec(token);
      if (!m) throw new Error("sign in to find a match");
      id = "p" + m[1]; name = m[2]!; party = Number(h.party) || 0;
    } else {
      const me = await this.opt.api!.me(token).catch(() => { throw new Error("the game could not check who you are: try again"); });
      if (!me) throw new Error("sign in to find a match");
      id = `p${me.id}`; name = me.username; level = me.level ?? 1;
      if (h.party) { try { party = (await this.opt.api!.call<{ party: { id: number } | null }>("GET", "/api/party/status", undefined, token)).party?.id ?? 0; } catch { party = 0; } }
    }
    // (the same player again, from another tab: the newer one takes the place)
    const old = this.tickets.get(id);
    if (old) { this.leave(old); old.sock.send(JSON.stringify({ t: "err", code: "elsewhere", msg: "you are searching in another tab" })); old.sock.close(4002, "elsewhere"); }
    const size = party ? Math.max(1, Math.min(MM.cap[mode], Math.floor(Number(h.size) || 1))) : 1;
    const t = new Ticket(id, name, level, mode, map, party, sock, this.now(), size);
    this.tickets.set(id, t);
    this.log(`queue ${mode}/${map}: ${name}${party ? ` (party ${party})` : ""}`);
    this.match(mode, map);
    // (everyone in this queue sees the new count at once)
    if (!t.group) for (const o of this.waiting(mode, map)) this.send(o);
    return t;
  }

  leave(t: Ticket): void {
    if (t.gone) return;
    t.gone = true;
    if (this.tickets.get(t.id) === t) this.tickets.delete(t.id);
    const g = t.group;
    if (g) {
      g.tickets.splice(g.tickets.indexOf(t), 1);
      if (!g.tickets.length) this.groups.delete(g.id);
      else for (const o of g.tickets) this.send(o);
    }
  }
  ready(t: Ticket): void {
    const g = t.group;
    if (!g || g.going) return;
    t.ready = true;
    if (g.tickets.every((o) => o.ready)) { g.going = true; g.until = Math.min(g.until, this.now() + MM.GO_S); }
    for (const o of g.tickets) this.send(o);
  }
  /** Start with whoever is waiting (alone too), once this player has waited FILL_S. */
  startNow(t: Ticket): void {
    if (t.group || this.now() - t.since < MM.FILL_S) return;
    const g = this.form(t.mode, t.map, this.waiting(t.mode, t.map), MM.cap[t.mode], t);
    if (g && g.tickets.length === 1) { g.going = true; g.until = this.now(); this.step(); }
  }

  private waiting(mode: QMode, map: string): Ticket[] {
    return [...this.tickets.values()].filter((t) => !t.group && t.mode === mode && t.map === map).sort((a, b) => a.since - b.since);
  }
  /** Seats a set of players takes: a party holds as many as it says it has (its members may still be on their way). */
  seats(ts: Ticket[]): number {
    let n = 0; const parties = new Map<number, { here: number; size: number }>();
    for (const t of ts) {
      if (!t.party) { n++; continue; }
      const p = parties.get(t.party) ?? { here: 0, size: 1 }; p.here++; p.size = Math.max(p.size, t.partySize); parties.set(t.party, p);
    }
    for (const p of parties.values()) n += Math.max(p.here, p.size);
    return n;
  }
  /** The waiting players in blocks (a party is one block), oldest first. */
  private blocks(ts: Ticket[]): Ticket[][] {
    const out: Ticket[][] = [], byParty = new Map<number, Ticket[]>();
    for (const t of ts) {
      if (!t.party) { out.push([t]); continue; }
      const b = byParty.get(t.party);
      if (b) b.push(t); else { const nb = [t]; byParty.set(t.party, nb); out.push(nb); }
    }
    return out;
  }
  /** A group of up to `cap` from the waiting blocks, oldest first (`must` is in it), into a lobby. */
  /** Who would go together: blocks oldest first (`must`'s first), as many as fit in `cap` seats. */
  private pick(ts: Ticket[], cap: number, must?: Ticket): Ticket[] {
    const pick: Ticket[] = [];
    const bl = this.blocks(ts);
    if (must) { const mb = bl.find((b) => b.includes(must)); if (mb) { bl.splice(bl.indexOf(mb), 1); bl.unshift(mb); } }
    // a whole group if blocks can make one (the oldest first, then the next oldest that fit: a party of four and two
    // singles rather than three singles leaving the party out), else as many as fit, oldest first
    const head = bl.slice(0, 1), rest = bl.slice(1, 40);
    const full = (got: Ticket[][], i: number): Ticket[][] | null => {
      const n = this.seats(got.flat());
      if (n === cap) return got;
      for (let j = i; j < rest.length; j++) if (this.seats([...got.flat(), ...rest[j]!]) <= cap) { const r = full([...got, rest[j]!], j + 1); if (r) return r; }
      return null;
    };
    const whole = head.length && this.seats(head[0]!) <= cap ? full(head, 0) : null;
    if (whole) return whole.flat();
    for (const b of bl) if (this.seats([...pick, ...b]) <= cap) pick.push(...b);
    return pick;
  }
  private form(mode: QMode, map: string, ts: Ticket[], cap: number, must?: Ticket): Group | null {
    const pick = this.pick(ts, cap, must);
    if (!pick.length) return null;
    const g = new Group(this.roomId(), mode, map, pick, this.now() + MM.LOBBY_S);
    for (const t of pick) { t.group = g; t.ready = false; }
    this.groups.set(g.id, g);
    this.log(`lobby ${g.id} ${mode}/${map}: ${pick.map((t) => t.name).join(", ")}`);
    for (const t of pick) this.send(t);
    return g;
  }
  /** Groups whoever can be grouped in one queue. */
  match(mode: QMode, map: string): void {
    const cap = MM.cap[mode];
    // first, into lobbies of this queue that have not started and have room
    for (const g of this.groups.values()) {
      if (g.mode !== mode || g.map !== map || g.going) continue;
      for (const b of this.blocks(this.waiting(mode, map))) {
        // (a party member whose party is here has a seat held; anyone else needs a free one)
        if (this.seats([...g.tickets, ...b]) > cap) continue;
        for (const t of b) { t.group = g; t.ready = false; g.tickets.push(t); }
        g.until = Math.max(g.until, this.now() + 8);   // (a moment to ready up)
        for (const o of g.tickets) this.send(o);
      }
    }
    // then full groups, then (after FILL_S) whoever is there
    for (;;) {
      const w = this.waiting(mode, map);
      if (!w.length) return;
      const full = this.seats(this.pick(w, cap, w[0])) >= cap;   // (a whole group can be made, with the oldest in it)
      const longEnough = w.length >= 2 && this.now() - w[0]!.since >= MM.FILL_S;
      if (!full && !longEnough) return;
      if (!this.form(mode, map, w, cap, w[0])) return;
    }
  }

  step(): void {
    const now = this.now();
    const queues = new Set<string>();
    for (const t of this.tickets.values()) if (!t.group) queues.add(`${t.mode}|${t.map}`);
    for (const q of queues) { const [mode, map] = q.split("|") as [QMode, string]; this.match(mode, map); }
    for (const g of [...this.groups.values()]) {
      if (now < g.until) continue;
      this.groups.delete(g.id);
      this.log(`go ${g.id} ${g.mode}/${g.map}: ${g.tickets.length} players`);
      for (const t of g.tickets) {
        t.gone = true;
        if (this.tickets.get(t.id) === t) this.tickets.delete(t.id);
        t.sock.send(JSON.stringify({ t: "go", room: g.id, mode: g.mode, map: g.map }));
        const s = t.sock; setTimeout(() => s.close(1000, "go"), 200);
      }
    }
    if (now - this.lastSend >= 1) { this.lastSend = now; for (const t of this.tickets.values()) this.send(t); }
  }

  send(t: Ticket): void {
    const now = this.now(), g = t.group;
    if (!g) {
      const found = this.waiting(t.mode, t.map).length;
      t.sock.send(JSON.stringify({ t: "q", state: "searching", waited: Math.floor(now - t.since), found, need: MM.cap[t.mode], canStart: now - t.since >= MM.FILL_S }));
      return;
    }
    t.sock.send(JSON.stringify({ t: "lobby", id: g.id, need: MM.cap[g.mode], left: Math.max(0, Math.ceil(g.until - now)), going: g.going,
      players: g.tickets.map((o) => ({ name: o.name, level: o.level, ready: o.ready, you: o === t })) }));
  }
}
