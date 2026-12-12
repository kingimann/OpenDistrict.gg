// Live game events through Supabase Realtime (when OpenWar runs on Supabase, there is no long-running server to hold an
// event stream). The database broadcasts every new event (migration 008): public ones on the topic "openwar", a
// player's own on their private topic (Player.channel). This is a small client of Realtime's WebSocket protocol
// (Phoenix channels, vsn 1.0.0): join each topic, send a heartbeat every 25 seconds, reconnect with a growing delay.
// Our own code, written from Supabase's Realtime protocol documentation; no supabase-js.
import type { GameEvent } from "./generated/messages.js";

export interface RealtimeConfig {
  url: string;   // wss://<project>.supabase.co/realtime/v1/websocket
  key: string;   // the project's publishable (anon) key: public by design
}

interface PhxMessage {
  topic: string;
  event: string;
  payload: { type?: string; event?: string; payload?: unknown; status?: string };
  ref: string | null;
}

export class RealtimeEvents {
  private ws: WebSocket | null = null;
  private ref = 0;
  private heartbeat = 0;
  private retry = 1000;
  private topics: string[] = ["openwar"];
  private readonly listeners: Array<(e: GameEvent) => void> = [];
  private readonly stateListeners: Array<(connected: boolean) => void> = [];

  constructor(private readonly cfg: RealtimeConfig) {}

  onEvent(f: (e: GameEvent) => void): void {
    this.listeners.push(f);
  }
  onState(f: (connected: boolean) => void): void {
    this.stateListeners.push(f);
  }

  // Listens to the public topic and, when signed in, the player's own (`channel`, "" for none).
  open(channel = ""): void {
    this.topics = channel ? ["openwar", channel] : ["openwar"];
    this.close();
    const ws = new WebSocket(`${this.cfg.url}?apikey=${encodeURIComponent(this.cfg.key)}&vsn=1.0.0`);
    this.ws = ws;
    ws.onopen = () => {
      this.retry = 1000;
      for (const t of this.topics) {
        this.send(ws, `realtime:${t}`, "phx_join", {
          config: { broadcast: { self: false, ack: false }, presence: { key: "" }, private: false },
          access_token: this.cfg.key,
        });
      }
      this.heartbeat = window.setInterval(() => this.send(ws, "phoenix", "heartbeat", {}), 25000);
    };
    ws.onmessage = (m: MessageEvent<string>) => {
      let msg: PhxMessage;
      try {
        msg = JSON.parse(m.data) as PhxMessage;
      } catch {
        return;
      }
      if (msg.event === "phx_reply" && msg.payload.status === "ok" && msg.topic === "realtime:openwar") {
        for (const f of this.stateListeners) f(true);
      } else if (msg.event === "broadcast" && msg.payload.payload) {
        const ev = msg.payload.payload as GameEvent;
        if (ev && typeof ev.kind === "string") for (const f of this.listeners) f(ev);
      }
    };
    ws.onclose = () => {
      window.clearInterval(this.heartbeat);
      for (const f of this.stateListeners) f(false);
      if (this.ws === ws) {
        window.setTimeout(() => this.ws === ws && this.open(this.topics[1] ?? ""), this.retry);
        this.retry = Math.min(this.retry * 2, 30000);
      }
    };
  }

  private close(): void {
    const old = this.ws;
    this.ws = null;
    window.clearInterval(this.heartbeat);
    if (old && old.readyState <= WebSocket.OPEN) old.close();
  }

  private send(ws: WebSocket, topic: string, event: string, payload: object): void {
    if (ws.readyState !== WebSocket.OPEN) return;
    const ref = String(++this.ref);
    ws.send(JSON.stringify({ topic, event, payload, ref, join_ref: topic === "phoenix" ? null : ref }));
  }
}
