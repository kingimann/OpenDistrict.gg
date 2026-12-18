// The warehouse's carts and forklifts (owner's "OpenDistrict-Prone-and-Handling" pack, its warehouse module: drivable
// forklifts and pushable carts). The room is drawn from the clear plate (warehousePlate.ts: the empty bay), so these
// are drawn over it here and move on the client only (nobody else sees a cart move; nothing is sent).
//
// The pack's world is the plate's (1120 x 1040 units, x right, y down, z up) and its sprites are drawn for its front
// camera at one logical pixel a unit; the plate's isometric camera is the same camera turned 45 degrees, so a sprite is
// drawn at the plate's own scale and a heading d (the pack's: S, SE, E, NE, N, NW, W, SW = 0..7, forward = (sin, cos)
// of d * 45 degrees) shows its row (d + 7) % 8 (the manifest's rowOffset -1). That row is also the screen direction.
//
// Collision is the pack's own (handling.js): turned rectangles, separating axes, the room's fixed walk bounds and the
// pallets as boxes. A cart is pushed from its handle 55 units behind its centre; a forklift is driven from its seat.
import { PLATE_BLOCKS, plateProject, type PlateView } from "./warehousePlate.js";

export type HaulKind = "cart" | "lift";
export interface Haul { kind: HaulKind; x: number; y: number; d: number; v: number; skin: string }
interface Body { kind: string; x: number; y: number; d: number; w?: number; h?: number }
interface Box { x: number; y: number; w: number; l: number; u: number; v: number }

export const DIRS = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"] as const;
const sin = (d: number): number => Math.sin(d * Math.PI / 4), cos = (d: number): number => Math.cos(d * Math.PI / 4);
const shift = (o: { x: number; y: number; d: number }, f: number, r = 0): { x: number; y: number } => ({ x: o.x + sin(o.d) * f + cos(o.d) * r, y: o.y + cos(o.d) * f - sin(o.d) * r });
function box(o: { x: number; y: number; d?: number }, w: number, l: number, f = 0, d = o.d ?? 0): Box {
  const { x, y } = shift({ x: o.x, y: o.y, d }, f);
  return { x, y, w: w / 2, l: l / 2, u: sin(d), v: cos(d) };
}
function hit(a: Box, b: Box): boolean {
  for (const c of [a, b]) for (const [u, v] of [[c.u, c.v], [c.v, -c.u]] as Array<[number, number]>) {
    const extent = (t: Box): number => Math.abs(t.u * u + t.v * v) * t.l + Math.abs(t.v * u - t.u * v) * t.w;
    if (Math.abs((a.x - b.x) * u + (a.y - b.y) * v) >= extent(a) + extent(b) - 0.01) return false;
  }
  return true;
}
function shape(o: Body): Box[] {
  if (o.kind === "lift") return [box(o, 72, 136), box(o, 43, 59, 97.5)];   // (the body, and the tines in front)
  if (o.kind === "cart") return [box(o, 39, 68)];
  if (o.kind === "actor") return [box(o, 26, 26, 0, 0)];
  return [box(o, o.w ?? 10, o.h ?? 10, 0, 0)];
}
const HANDLE = 55, REACH = 52, B = [50, 52, 1095, 1015] as const;   // (the handle behind a cart's centre; how near to grab; the walls)
const outside = (a: Box): boolean => {
  const e = Math.abs(a.u) * a.l + Math.abs(a.v) * a.w, f = Math.abs(a.v) * a.l + Math.abs(a.u) * a.w;
  return a.x - e < B[0] || a.x + e > B[2] || a.y - f < B[1] || a.y + f > B[3];
};

export class Handling {
  // the staged plate's vehicles, where the pictures had them (a red cart, a loaded blue one, two forklifts)
  objects: Haul[] = [
    { kind: "cart", x: 318, y: 485, d: 6, v: 0, skin: "red-empty" }, { kind: "cart", x: 180, y: 723, d: 1, v: 0, skin: "blue-loaded" },
    { kind: "lift", x: 756, y: 485, d: 2, v: 0, skin: "" }, { kind: "lift", x: 640, y: 846, d: 3, v: 0, skin: "" },
  ];
  blocks: Body[] = PLATE_BLOCKS.map((b) => ({ kind: "fixed", x: b.x, y: b.y, d: 0, w: b.w, h: b.h }));
  actor = { x: 0, y: 0, d: 0, distance: 0, moving: false };
  active: Haul | null = null;
  private cooldown = 0; private lastTurn = 0;

  valid(o: Body, skip: Haul | null = null): boolean {
    const parts = shape(o);
    if (parts.some(outside)) return false;
    for (const s of [...this.blocks, ...this.objects]) {
      if (s === skip || s === o) continue;
      for (const p of parts) for (const q of shape(s)) if (hit(p, q)) return false;
    }
    return true;
  }
  handle(o: Haul): { x: number; y: number } { return shift(o, -HANDLE); }
  // what you would take hold of from where you stand: a cart's handle, a forklift's cab
  target(): Haul | null {
    if (this.active) return this.active;
    let best: Haul | null = null, dist = Infinity;
    for (const a of this.objects) {
      const h = a.kind === "cart" ? this.handle(a) : a, k = Math.hypot(this.actor.x - h.x, this.actor.y - h.y) - (a.kind === "lift" ? 40 : 0);
      if (k < dist && k < REACH) { best = a; dist = k; }
    }
    return best;
  }
  // E: take hold / let go (a forklift: climb in, climb out to a clear side). A message when it cannot.
  interact(): string | null {
    const o = this.active;
    if (!o) {
      const t = this.target();
      if (!t) return null;
      if (t.kind === "cart" && !this.valid({ kind: "actor", ...this.handle(t), d: 0 }, t)) return "The handle is blocked";
      this.active = t; this.cooldown = 0; this.lastTurn = 0; t.v = 0; this.follow();
      return null;
    }
    if (o.kind === "lift") {
      let dest: { x: number; y: number } | null = null;
      for (const [f, r] of [[0, -62], [0, 62], [-43, -62], [-43, 62], [-98, 0]] as Array<[number, number]>) {
        const p = shift(o, f, r);
        if (this.valid({ kind: "actor", ...p, d: 0 })) { dest = p; break; }
      }
      if (!dest) return "No room to climb out here";
      this.actor.x = dest.x; this.actor.y = dest.y;
    }
    o.v = 0; this.active = null; this.actor.moving = false;
    return null;
  }
  private follow(): void {
    const o = this.active;
    if (!o) return;
    Object.assign(this.actor, o.kind === "cart" ? this.handle(o) : { x: o.x, y: o.y }, { d: o.d });
  }
  private setPose(o: Haul, x: number, y: number, d: number): boolean {
    const next = { ...o, x, y, d: (d + 8) % 8 };
    if (!this.valid(next, o)) return false;
    if (next.kind === "cart" && !this.valid({ kind: "actor", ...this.handle(next), d: 0 }, o)) return false;
    Object.assign(o, next); this.follow();
    return true;
  }
  // input: a cart, the way to push (a world vector, the game's WASD); a forklift, x turns and y < 0 drives on
  update(elapsed: number, x: number, y: number): void {
    let rest = Math.min(0.15, Math.max(elapsed, 0));
    while (rest > 0) { const dt = Math.min(0.01, rest); this.step(dt, x, y); rest -= dt; }
  }
  private step(dt: number, x: number, y: number): void {
    this.cooldown -= dt;
    const o = this.active;
    if (!o) return;
    const last = { x: o.x, y: o.y };
    this.actor.moving = false;
    if (o.kind === "lift") {
      const turn = Math.sign(x);
      if (turn && (this.lastTurn !== turn || this.cooldown <= 0)) { this.setPose(o, o.x, o.y, o.d - turn); this.cooldown = 0.175; }
      this.lastTurn = turn;
      const end = -y * (y > 0 ? 118 : 205), dv = (y ? 390 : 710) * dt;
      o.v += Math.max(-dv, Math.min(dv, end - o.v));
      if (Math.abs(o.v) < 0.5 && !y) o.v = 0;
      if (o.v) { const t = shift(o, o.v * dt); if (!this.setPose(o, t.x, t.y, o.d)) o.v = 0; }
    } else if (x || y) {
      const row = (Math.round(Math.atan2(x, y) * 4 / Math.PI) + 8) % 8, speed = o.skin.endsWith("loaded") ? 100 : 137;
      if (o.d !== row) {
        const k = (row - o.d + 8) % 8;
        if (this.cooldown <= 0) {
          if (!this.setPose(o, o.x, o.y, o.d + (k > 4 ? -1 : 1))) {
            // no room to turn: roll back a little first
            const back = shift(o, -speed * dt * 0.65);
            if (this.setPose(o, back.x, back.y, o.d)) this.cooldown = -1;
            else this.setPose(o, o.x, o.y, o.d + (k > 4 ? 1 : -1));
            return;
          }
          this.cooldown = 0.065;
        }
      } else {
        const t = shift(o, speed * dt);
        this.setPose(o, t.x, t.y, row);
      }
    }
    const moved = Math.hypot(o.x - last.x, o.y - last.y);
    this.actor.distance += moved; this.actor.moving = moved > 1e-5;
  }
  // circles along each vehicle (plate units: centre and radius) for the game's own collider list
  circles(o: Haul): Array<[number, number, number]> {
    return o.kind === "cart" ? [-17, 17].map((f) => { const p = shift(o, f); return [p.x, p.y, 19] as [number, number, number]; })
      : [-44, 0, 44, 92].map((f, i) => { const p = shift(o, f); return [p.x, p.y, i === 3 ? 22 : 34] as [number, number, number]; });
  }
}

// ---- the pictures
const pics = new Map<string, HTMLImageElement>();
function img(path: string): HTMLImageElement | null {
  let im = pics.get(path);
  if (!im) { im = new Image(); im.decoding = "async"; im.src = `art/warehouse/handling/${path}`; pics.set(path, im); }
  return im.complete && im.naturalWidth > 0 ? im : null;
}
export function preloadHandling(): void {
  for (const r of DIRS) { img(`cart/red-empty-${r}.webp`); img(`cart/blue-loaded-${r}.webp`); for (const l of ["back", "front", "forks"]) img(`lift/${r}-${l}.webp`); }
  for (const f of ["drivers/drive-player.webp", "drivers/drive-lady.webp", "depot/pallet.webp", "depot/empty.webp"]) img(f);
}
const at = (view: PlateView, x: number, y: number): [number, number] => { const [u, v] = plateProject(x, y); return [view.ox + view.k * u, view.oy + view.k * v]; };
export const rowOf = (d: number): number => (d + 7) % 8;

// a cart (logical 120 x 128, pivot 60, 96: its centre on the floor)
export function drawCart(c: CanvasRenderingContext2D, view: PlateView, o: Haul): void {
  const im = img(`cart/${o.skin}-${DIRS[rowOf(o.d)]}.webp`);
  if (!im) return;
  const [sx, sy] = at(view, o.x, o.y), k = view.k;
  c.drawImage(im, sx - 60 * k, sy - 96 * k, 120 * k, 128 * k);
}
// a forklift (logical 320 x 280, pivot 160, 191) in its layers, with its driver in the seat (the pack's driver sheet:
// one column, eight rows of 96 x 112, the hips at 48, 72)
const SEAT: Array<[number, number]> = [[160, 133.306], [154.343, 134.478], [152, 137.306], [154.343, 140.135], [160, 141.306], [165.657, 140.135], [168, 137.306], [165.657, 134.478]];
export function drawLift(c: CanvasRenderingContext2D, view: PlateView, o: Haul, driver: "player" | "lady" | null): void {
  const r = rowOf(o.d), name = DIRS[r], [sx, sy] = at(view, o.x, o.y), k = view.k;
  const ox = sx - 160 * k, oy = sy - 191 * k;
  const layer = (l: string): void => { const im = img(`lift/${name}-${l}.webp`); if (im) c.drawImage(im, ox, oy, 320 * k, 280 * k); };
  const seat = (): void => {
    const im = driver ? img(`drivers/drive-${driver}.webp`) : null;
    if (!im) return;
    const [hx, hy] = SEAT[r]!;
    c.drawImage(im, 0, r * 224, 192, 224, ox + (hx - 48) * k, oy + (hy - 72) * k, 96 * k, 112 * k);
  };
  // facing away (NE, N, NW) the forks are behind the cab
  const back = r >= 3 && r <= 5;
  if (back) layer("forks");
  layer("back"); seat(); layer("front");
  if (!back) layer("forks");
}
// a pallet from the depot sheet (the boxed one or the empty one), standing where the plate's manifest has it
const DEPOT = { pallet: [68, 92, 34, 74], empty: [68, 52, 34, 30] } as const;
export function drawPallet(c: CanvasRenderingContext2D, view: PlateView, kind: "pallet" | "empty", x: number, y: number): void {
  const im = img(`depot/${kind}.webp`);
  if (!im) return;
  const [w, h, px, py] = DEPOT[kind], [sx, sy] = at(view, x, y), k = view.k;
  c.drawImage(im, sx - px * k, sy - py * k, w * k, h * k);
}
