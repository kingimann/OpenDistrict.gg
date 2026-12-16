// A live room for players in the same place at the same time (owner, 2026-12-16: "improve the multiplayer", "all of
// them"): co-op zombie runs, the shared extraction yard, the city map. Built on Supabase Realtime's Broadcast and
// Presence (the same Phoenix-channels WebSocket protocol as realtime.ts): what one player sends reaches the others in
// the room straight away, with no database write. Nothing that is worth money travels this way: kills, loot, buys and
// cash stay the server's (each player's own requests); a room only carries where people are and what they do, so a
// lost or forged message costs nothing but a picture.
//
// Messages are small and few (Realtime counts messages per second for the whole project): callers send their state a
// few times a second while it changes and once in a while when it does not.

export interface RoomConfig { url: string; key: string }
export interface RoomMember { id: string; name: string; [k: string]: unknown }
type Handler = (payload: Record<string, unknown>, from: string) => void;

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

export class Room {
  private ws: WebSocket | null = null;
  private ref = 0;
  private joinRef = "";
  private beat = 0;
  private retry = 800;
  private shut = false;
  private readonly handlers = new Map<string, Handler[]>();
  private readonly joinWatch: Array<(m: RoomMember) => void> = [];
  private readonly leaveWatch: Array<(id: string) => void> = [];
  readonly members = new Map<string, RoomMember>();   // who is here (presence), not counting me
  connected = false;
  private readonly topic: string;
  private presentDone: (() => void) | null = null;
  // resolves once the room has said who is here (or after `ms`, whichever is first)
  readonly present = (ms = 2500): Promise<void> => new Promise((res) => { const t = window.setTimeout(res, ms); this.presentDone = () => { window.clearTimeout(t); res(); }; });

  // watch: only see who is here (the map counting the raiders in a zone), never be counted
  constructor(readonly name: string, readonly me: RoomMember, readonly watch = false) {
    this.topic = `realtime:od-${name}`;
    this.open();
  }

  on(event: string, f: Handler): void { const l = this.handlers.get(event) ?? []; l.push(f); this.handlers.set(event, l); }
  onJoin(f: (m: RoomMember) => void): void { this.joinWatch.push(f); }
  onLeave(f: (id: string) => void): void { this.leaveWatch.push(f); }

  // To everyone else in the room (never back to me).
  send(event: string, payload: Record<string, unknown>): void {
    this.push("broadcast", { type: "broadcast", event, payload: { ...payload, _f: this.me.id } });
  }
  // What the others see of me (name, look, party): kept up to date in presence.
  track(meta: Partial<RoomMember>): void {
    Object.assign(this.me, meta);
    this.push("presence", { type: "presence", event: "track", payload: this.me });
  }
  close(): void {
    this.shut = true;
    window.clearInterval(this.beat);
    const ws = this.ws; this.ws = null;
    if (ws && ws.readyState <= WebSocket.OPEN) { try { this.push("phx_leave", {}, ws); } catch { /* closing */ } ws.close(); }
  }

  private open(): void {
    if (!config || this.shut) return;
    const ws = new WebSocket(`${config.url}?apikey=${encodeURIComponent(config.key)}&vsn=1.0.0`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 800;
      this.joinRef = String(++this.ref);
      ws.send(JSON.stringify({ topic: this.topic, event: "phx_join", ref: this.joinRef, join_ref: this.joinRef,
        payload: { config: { broadcast: { self: false, ack: false }, presence: { key: this.me.id }, private: false }, access_token: config!.key } }));
      this.beat = window.setInterval(() => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ topic: "phoenix", event: "heartbeat", payload: {}, ref: String(++this.ref), join_ref: null })); }, 25000);
    };
    ws.onmessage = (m: MessageEvent<string>) => {
      let msg: { topic: string; event: string; payload: Record<string, unknown> };
      try { msg = JSON.parse(m.data) as typeof msg; } catch { return; }
      if (msg.topic !== this.topic) return;
      if (msg.event === "phx_reply" && (msg.payload as { status?: string }).status === "ok" && !this.connected) {
        this.connected = true; if (!this.watch) this.track({});
      } else if (msg.event === "broadcast") {
        const p = msg.payload as { event?: string; payload?: Record<string, unknown> };
        const body = p.payload, from = typeof body?._f === "string" ? body._f : "";
        if (!p.event || !body || !from || from === this.me.id) return;
        for (const f of this.handlers.get(p.event) ?? []) f(body, from);
      } else if (msg.event === "presence_state") {
        this.members.clear();
        for (const [k, v] of Object.entries(msg.payload)) this.addMember(k, v);
        this.presentDone?.(); this.presentDone = null;
      } else if (msg.event === "presence_diff") {
        const d = msg.payload as { joins?: Record<string, unknown>; leaves?: Record<string, unknown> };
        for (const k of Object.keys(d.leaves ?? {})) if (!(d.joins && k in d.joins) && this.members.delete(k)) for (const f of this.leaveWatch) f(k);
        for (const [k, v] of Object.entries(d.joins ?? {})) this.addMember(k, v);
      }
    };
    ws.onclose = () => {
      window.clearInterval(this.beat);
      this.connected = false;
      if (this.ws !== ws || this.shut) return;
      for (const k of [...this.members.keys()]) { this.members.delete(k); for (const f of this.leaveWatch) f(k); }
      window.setTimeout(() => { if (this.ws === ws && !this.shut) this.open(); }, this.retry);
      this.retry = Math.min(this.retry * 2, 15000);
    };
  }

  private addMember(key: string, v: unknown): void {
    if (key === this.me.id) return;
    const meta = (v as { metas?: Array<Record<string, unknown>> }).metas?.at(-1);
    if (!meta) return;
    const m: RoomMember = { ...(meta as RoomMember), id: key, name: String(meta.name ?? "Player") };
    const fresh = !this.members.has(key);
    this.members.set(key, m);
    if (fresh) for (const f of this.joinWatch) f(m);
  }

  private push(event: string, payload: object, ws = this.ws): void {
    if (!ws || ws.readyState !== WebSocket.OPEN || (!this.connected && event !== "phx_leave")) return;
    ws.send(JSON.stringify({ topic: this.topic, event, payload, ref: String(++this.ref), join_ref: this.joinRef }));
  }
}

// Reads config.json's realtime block (the pages that are not the map read it themselves).
export async function loadRoomConfig(): Promise<void> {
  try {
    const r = await fetch("config.json");
    if (r.ok) { const c = await r.json() as { realtime?: RoomConfig }; if (c.realtime?.url && c.realtime.key) setRoomConfig(c.realtime); }
  } catch { /* no rooms */ }
}
