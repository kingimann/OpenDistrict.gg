// Live game events over Server-Sent Events (GET /api/stream): the browser's EventSource keeps the stream open and
// reconnects by itself, sending the last event id it saw so nothing is missed. Signing in or out reopens the stream
// (the token decides whether the player's private events come too).
import { apiUrl, getToken } from "./api.js";
import type { GameEvent, StreamHello } from "./generated/messages.js";

export class LiveEvents {
  private source: EventSource | null = null;
  private lastId = "";
  private readonly listeners: Array<(e: GameEvent) => void> = [];
  private readonly stateListeners: Array<(connected: boolean) => void> = [];

  onEvent(f: (e: GameEvent) => void): void {
    this.listeners.push(f);
  }
  onState(f: (connected: boolean) => void): void {
    this.stateListeners.push(f);
  }

  // (Re)opens the stream with the current token. After a reopen, events after the last one seen are replayed.
  open(): void {
    this.source?.close();
    const params = new URLSearchParams();
    const token = getToken();
    if (token) params.set("token", token);
    if (this.lastId) params.set("after", this.lastId);
    const q = params.toString();
    const es = new EventSource(apiUrl("/api/stream") + (q ? "?" + q : ""));
    this.source = es;
    es.addEventListener("hello", (m) => {
      const hello = JSON.parse((m as MessageEvent<string>).data) as StreamHello;
      if (!this.lastId) this.lastId = String(hello.after);
      for (const f of this.stateListeners) f(true);
    });
    es.onmessage = (m: MessageEvent<string>) => {
      if (m.lastEventId) this.lastId = m.lastEventId;
      const ev = JSON.parse(m.data) as GameEvent;
      for (const f of this.listeners) f(ev);
    };
    es.onerror = () => {
      for (const f of this.stateListeners) f(false);
      // EventSource retries by itself unless the server refused (then readyState is CLOSED): retry later ourselves
      if (es.readyState === EventSource.CLOSED && this.source === es) {
        window.setTimeout(() => this.source === es && this.open(), 5000);
      }
    };
  }
}
