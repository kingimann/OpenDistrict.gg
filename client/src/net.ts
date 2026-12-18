// The netcode pieces that sit on top of a live room (room.ts): smoothing another player's (or a zombie's) movement
// from the snapshots they send, and the small connection indicator every scene shows.
//
// Track: snapshot interpolation with a jitter buffer. Each snapshot is stamped with when it was sent, by this page's
// clock (Room.when, from the sender's clock and the estimated offset). The figure is drawn DELAY seconds in the past,
// between the two snapshots around that moment, so late or uneven packets do not show as stutter; past the newest
// snapshot it carries on along the last velocity for at most EXTRAPOLATE seconds, then waits. A position far from
// where it was drawn (a door, a respawn, a lift) snaps instead of sliding across the room.
import type { Room, RoomState } from "./room.js";

interface Snap { t: number; x: number; y: number }
export class Track {
  private snaps: Snap[] = [];
  /** Where it was drawn last (what at() returned). */
  x = 0; y = 0;
  /** Its velocity at that moment (units a second), for the walk cycle and the facing. */
  vx = 0; vy = 0;
  // delay: how far in the past it is drawn; extrapolate: how long it carries on past the newest snapshot; snapAt: a
  // move this long between two snapshots jumps; maxSpeed: no faster than this when carrying on (units a second)
  constructor(readonly delay = 0.12, readonly extrapolate = 0.25, readonly snapAt = Infinity, readonly maxSpeed = Infinity) {}
  get empty(): boolean { return !this.snaps.length; }
  /** The newest snapshot's time (0: none). */
  get last(): number { return this.snaps.at(-1)?.t ?? 0; }
  /** A snapshot sent at `t` (seconds, this page's clock). Older than the newest: ignored. */
  // the network's jitter, measured: how unevenly snapshots arrive against when they were sent (seconds)
  private lag = NaN; private jitter = 0;
  private drawn: { tx: number; ty: number; vx: number; vy: number; ox: number; oy: number; at: number } | null = null;
  /** How far in the past it is drawn now: at least `delay`, more on an uneven connection (at most 0.35 s). */
  get delayNow(): number { return Math.min(0.35, Math.max(this.delay, this.jitter * 2.5 + 0.04)); }
  push(t: number, x: number, y: number): void {
    const s = this.snaps, l = s.at(-1);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const lagNow = performance.now() / 1000 - t;
    if (Number.isFinite(lagNow)) {
      if (!Number.isFinite(this.lag)) this.lag = lagNow;
      const dev = Math.abs(lagNow - this.lag);
      this.lag += (lagNow - this.lag) * 0.1;
      this.jitter += (dev - this.jitter) * (dev > this.jitter ? 0.25 : 0.05);
    }
    if (l && t <= l.t) { if (t > l.t - 1e-4) { l.x = x; l.y = y; } return; }
    if (!l) { this.x = x; this.y = y; }
    else if (Math.hypot(x - l.x, y - l.y) > this.snapAt) { this.snaps = []; this.x = x; this.y = y; this.vx = this.vy = 0; this.drawn = null; }
    this.snaps.push({ t, x, y });
    if (this.snaps.length > 32) this.snaps.splice(0, this.snaps.length - 32);
  }
  /** Jump straight to a place (a reset): no sliding. `t` on the same clock as the snapshots. */
  reset(x: number, y: number, t: number): void { this.snaps = [{ t, x, y }]; this.x = x; this.y = y; this.vx = this.vy = 0; this.drawn = null; }
  /** Where to draw it at `now` (seconds, this page's clock). */
  at(now: number): { x: number; y: number } {
    const s = this.snaps;
    if (!s.length) return { x: this.x, y: this.y };
    const rt = now - this.delayNow;
    let x: number, y: number;
    if (rt <= s[0]!.t) { x = s[0]!.x; y = s[0]!.y; this.vx = this.vy = 0; }
    else {
      let i = s.length - 1;
      while (i > 0 && s[i - 1]!.t > rt) i--;
      const b = s[i]!;
      if (rt >= b.t) {
        // past the newest: along the last velocity, for a little while
        const a = s[s.length - 2], dt = a ? b.t - a.t : 0;
        let vx = a && dt > 1e-3 ? (b.x - a.x) / dt : 0, vy = a && dt > 1e-3 ? (b.y - a.y) / dt : 0;
        const sp = Math.hypot(vx, vy); if (sp > this.maxSpeed) { vx *= this.maxSpeed / sp; vy *= this.maxSpeed / sp; }
        const ahead = Math.min(rt - b.t, this.extrapolate);
        // (stood still for a while: no velocity to carry; past the limit it holds where it got to, never back)
        const still = dt > 0.6;
        x = b.x + (still ? 0 : vx * ahead); y = b.y + (still ? 0 : vy * ahead);
        this.vx = still || ahead >= this.extrapolate ? 0 : vx; this.vy = still || ahead >= this.extrapolate ? 0 : vy;
      } else {
        const a = s[i - 1]!, k = (rt - a.t) / Math.max(1e-4, b.t - a.t);
        x = a.x + (b.x - a.x) * k; y = a.y + (b.y - a.y) * k;
        this.vx = (b.x - a.x) / Math.max(1e-3, b.t - a.t); this.vy = (b.y - a.y) / Math.max(1e-3, b.t - a.t);
        while (s.length > 2 && s[1]!.t < rt) s.shift();
      }
    }
    // what is drawn eases to where it should be when a late snapshot moves the target, instead of jumping (a real
    // jump, past snapAt, was handled in push)
    // (only the jump is eased: ordinary movement is not delayed)
    const d = this.drawn;
    if (d && now > d.at) {
      const dt = now - d.at, ex = d.tx + d.vx * dt, ey = d.ty + d.vy * dt, jx = x - ex, jy = y - ey, jump = Math.hypot(jx, jy);
      let ox = d.ox, oy = d.oy;
      if (jump > 1e-3 && jump < this.snapAt) { ox -= jx; oy -= jy; }
      const k = Math.exp(-dt * 14); ox *= k; oy *= k;
      this.drawn = { tx: x, ty: y, vx: this.vx, vy: this.vy, ox, oy, at: now };
      x += ox; y += oy;
    } else this.drawn = { tx: x, ty: y, vx: this.vx, vy: this.vy, ox: 0, oy: 0, at: now };
    this.x = x; this.y = y;
    return { x, y };
  }
}

/** The connection indicator: signal bars by the round trip, "Reconnecting…" while the room is away. */
export function netBadge(room: Room | null, parent: HTMLElement, style = ""): HTMLElement | null {
  if (!room) return null;
  if (!document.getElementById("od-net-style")) {
    const s = document.createElement("style"); s.id = "od-net-style";
    s.textContent = `.od-net{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:99px;background:rgba(8,10,14,.62);
      border:1px solid rgba(255,255,255,.14);color:#e8eef5;font:700 11px system-ui;pointer-events:none;white-space:nowrap}
      .od-net i{display:inline-flex;align-items:flex-end;gap:1.5px;height:10px}.od-net i b{width:3px;border-radius:1px;background:rgba(255,255,255,.25)}
      .od-net i b:nth-child(1){height:4px}.od-net i b:nth-child(2){height:7px}.od-net i b:nth-child(3){height:10px}
      .od-net[data-q="3"] i b{background:#6fe39a}.od-net[data-q="2"] i b:nth-child(-n+2){background:#f2cf5b}.od-net[data-q="1"] i b:nth-child(1){background:#f07a5b}
      .od-net[data-s="reconnecting"],.od-net[data-s="connecting"]{border-color:#f2a35b;color:#ffd2a6}
      .od-net[data-s="reconnecting"] i b{animation:od-net-p 1s infinite alternate}@keyframes od-net-p{to{opacity:.25}}`;
    document.head.append(s);
  }
  const el = document.createElement("span");
  el.className = "od-net"; el.setAttribute("role", "status"); el.style.cssText = style;
  el.innerHTML = `<i aria-hidden="true"><b></b><b></b><b></b></i><span></span>`;
  parent.append(el);
  const text = el.querySelector("span")!;
  const show = (s: RoomState = room.state): void => {
    const q = s !== "live" ? 0 : !room.rtt ? 3 : room.rtt < 160 ? 3 : room.rtt < 400 ? 2 : 1;
    el.dataset.s = s; el.dataset.q = String(q);
    const label = s === "live" ? (room.rtt ? `${Math.round(room.rtt)} ms` : "Online") : s === "closed" ? "Offline" : s === "connecting" ? "Connecting…" : "Reconnecting…";
    if (text.textContent !== label) text.textContent = label;
    el.title = s === "live" ? `Connected to the live room${room.rtt ? ` · ${Math.round(room.rtt)} ms` : ""}` : label;
  };
  room.onState((s) => show(s));
  const iv = window.setInterval(() => { if (!el.isConnected) { window.clearInterval(iv); return; } show(); }, 1000);
  show();
  return el;
}
