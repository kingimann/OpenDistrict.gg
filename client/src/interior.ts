import { boundCode } from "./controls.js";
import { Blend } from "./blend.js";
import { cast, footLight, pool, sunPanes, wallShade } from "./sceneDepth.js";
// Inside a place, in 2.5D: an isometric room drawn on a canvas (floor, two back walls, furniture as solid boxes), the
// player's own character walking where they tap (around the furniture), staff behind the counters, and things to use
// (a counter, an ATM, a desk) that the character walks up to first. The rooms are drawn here, from shapes: no pictures
// of real places. What happens at each thing is the caller's (onUse): the server decides everything, as before.
import { sprites, npcSprites, dir8, sideOfRow, pose, type KianLook, type NpcBody, type Sprites } from "./kian.js";
import { drawWalker, houseLook, myWardrobeLook, loadWardrobe } from "./npclooks.js";

// ---- a room: its size in floor tiles, what stands in it, who works there, and what can be used
export interface Thing {
  x: number; y: number; w: number; d: number; h: number; z?: number;   // a box on the floor, in tiles (h: up)
  top: string; side?: string; front?: string;                          // its colours (side and front default to darker top)
  glass?: boolean;                                                     // see-through (a counter screen)
  solid?: boolean;                                                     // in the way of walking (default true)
  use?: string | undefined;                                            // tap it to use it: the code given to onUse
  label?: string | undefined;                                          // shown over it when it can be used
  ref?: number | undefined;                                            // which one (a counter's window), for the caller
  stand?: [number, number] | undefined;                                // where the character stands to use it
  paint?: (ctx: CanvasRenderingContext2D, r: Room) => void;           // extra drawing on top of the box
  bare?: boolean;                                                      // no box: only paint (a rope, a lamp)
  note?: string | undefined;                                           // what it says when used (a notice, a display)
}
// People are the game's own characters (kian.ts: the man and the woman), staff with a name badge.
export interface Staff { x: number; y: number; look: KianLook; name: string; role: string; badge?: string; badgeCol?: string; stand?: [number, number] }
// Other customers: they walk from stop to stop and wait a while at each.
export interface Visitor { look: KianLook; name: string; stops: Array<[number, number]>; wait: [number, number] }
// Someone in the room the player can talk to: staff (by their place in room.staff) or a customer (in room.visitors).
export interface Who { kind: "staff" | "visitor"; index: number; name: string; role: string }
export interface Room {
  name: string; kind: string; w: number; d: number; wallH: number;
  floor: [string, string]; wall: string; wallLow: string; trim: string;
  things: Thing[]; staff: Staff[]; visitors?: Visitor[];
  door: [number, number];                                              // the entrance, on the front edge
  start?: [number, number];                                            // where the player appears (default: inside the door)
  walls?: (ctx: CanvasRenderingContext2D, r: Room) => void;           // signs, windows: drawn on the back walls
  floorArt?: (ctx: CanvasRenderingContext2D, r: Room) => void;        // rugs, light pools: drawn on the floor
  over?: (ctx: CanvasRenderingContext2D, r: Room, now: number) => void;   // what hangs from above (lamps)
}

// ---- projection: floor tile (x, y) at height z to the screen
let TW = 64, TH = 32, ZH = 34, OX = 0, OY = 0;
// another scene's camera (walkgame.ts uses the same drawing helpers)
export function setView(tw: number, th: number, zh: number, ox: number, oy: number): void { TW = tw; TH = th; ZH = zh; OX = ox; OY = oy; }
// Draws with a model's own units: 1 of them is k tiles (a street drawing, streetart.ts, inside a room); kz squashes
// its height as well (the street's cars are drawn tall for their length: true to life they are a third as high).
export function scaled(k: number, fn: () => void, kz = 1): void {
  const keep = [TW, TH, ZH] as const;
  TW *= k; TH *= k; ZH *= k * kz;
  try { fn(); } finally { [TW, TH, ZH] = keep; }
}
// the current camera (room builders size text and glows by it)
export const view = (): { TW: number; TH: number; ZH: number } => ({ TW, TH, ZH });
export function P(x: number, y: number, z = 0): [number, number] {
  return [OX + (x - y) * TW / 2, OY + (x + y) * TH / 2 - z * ZH];
}
function unP(sx: number, sy: number): [number, number] {
  const a = (sx - OX) / (TW / 2), b = (sy - OY) / (TH / 2);
  return [(a + b) / 2, (b - a) / 2];
}
// Draw in the plane of a back wall: the wall along y = 0 (u along x) or along x = 0 (u along y); v is height.
export function onWall(ctx: CanvasRenderingContext2D, wall: "back" | "left", draw: () => void): void {
  ctx.save();
  const [x0, y0] = P(0, 0, 0);
  if (wall === "back") ctx.transform(TW / 2, TH / 2, 0, -ZH, x0, y0);
  else ctx.transform(-TW / 2, TH / 2, 0, -ZH, x0, y0);
  draw();
  ctx.restore();
}
export function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1, 7), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
  return "#" + c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}
export function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}
export function box(ctx: CanvasRenderingContext2D, t: Thing): Path2D {
  const z0 = t.z ?? 0, z1 = z0 + t.h, x1 = t.x + t.w, y1 = t.y + t.d;
  const top = t.top, side = t.side ?? shade(top, -0.22), front = t.front ?? shade(top, -0.38);
  ctx.save();
  if (t.glass) ctx.globalAlpha = 0.32;
  if (t.bare) {
    ctx.restore();
    // nothing drawn; one that can be used is still tapped by its box's outline (a car, a dance floor)
    const h = new Path2D();
    if (t.use) {
      const pts = [P(t.x, t.y, z1), P(x1, t.y, z1), P(x1, t.y, z0), P(x1, y1, z0), P(t.x, y1, z0), P(t.x, y1, z1)];
      pts.forEach(([x, y], i) => (i ? h.lineTo(x, y) : h.moveTo(x, y)));
      h.closePath();
    }
    return h;
  }
  // the face toward the viewer on the right (x = x1) and on the left (y = y1), then the top
  poly(ctx, [P(x1, t.y, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, t.y, z1)]);
  ctx.fillStyle = front; ctx.fill();
  if (!t.glass) wallShade(ctx, P(x1, y1, z0), P(x1, y1, z1), P(x1, t.y, z0), true);
  poly(ctx, [P(t.x, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(t.x, y1, z1)]);
  ctx.fillStyle = side; ctx.fill();
  if (!t.glass) wallShade(ctx, P(x1, y1, z0), P(x1, y1, z1), P(t.x, y1, z0));
  poly(ctx, [P(t.x, t.y, z1), P(x1, t.y, z1), P(x1, y1, z1), P(t.x, y1, z1)]);
  ctx.fillStyle = top; ctx.fill();
  if (t.w * TW > 7 && t.d * TW > 7) {
    const sheen = ctx.createLinearGradient(...P(t.x, y1, z1), ...P(x1, t.y, z1));
    sheen.addColorStop(0, "rgba(255,241,211,.19)"); sheen.addColorStop(1, "rgba(22,41,72,.09)");
    ctx.fillStyle = sheen; ctx.fill();
    ctx.lineJoin = "round";
    ctx.strokeStyle = t.glass ? "#fff" : "rgba(11,24,42,.25)"; ctx.lineWidth = 0.95; ctx.stroke();
    line(ctx, [P(t.x, y1, z1), P(x1, y1, z1), P(x1, t.y, z1)], "rgba(255,245,216,.58)", Math.min(1.6, TW * 0.018));
    if (t.h * ZH > 10) line(ctx, [P(x1, y1, z1), P(x1, y1, z0)], "rgba(255,245,218,.23)", 1);
  }
  ctx.restore();
  const hull = new Path2D();
  [P(t.x, t.y, z1), P(x1, t.y, z1), P(x1, t.y, z0), P(x1, y1, z0), P(t.x, y1, z0), P(t.x, y1, z1)]
    .forEach(([x, y], i) => (i ? hull.lineTo(x, y) : hull.moveTo(x, y)));
  hull.closePath();
  return hull;
}

// ---- walking: a grid of half tiles, A* round what is solid, then straightened where the way is clear
const CELL = 0.5;
function blocked(r: Room): Uint8Array {
  const gw = Math.round(r.w / CELL), gd = Math.round(r.d / CELL), g = new Uint8Array(gw * gd);
  for (let j = 0; j < gd; j++) for (let i = 0; i < gw; i++) {
    const cx = (i + 0.5) * CELL, cy = (j + 0.5) * CELL;
    if (cx < 0.4 || cy < 0.4) { g[j * gw + i] = 1; continue; }   // keep off the back walls
    for (const t of r.things) {
      if (t.solid === false) continue;
      if (cx > t.x - 0.2 && cx < t.x + t.w + 0.2 && cy > t.y - 0.2 && cy < t.y + t.d + 0.2) { g[j * gw + i] = 1; break; }
    }
    for (const s of r.staff) if (Math.abs(cx - s.x) < 0.45 && Math.abs(cy - s.y) < 0.45) g[j * gw + i] = 1;
  }
  return g;
}
function findPath(r: Room, g: Uint8Array, from: [number, number], to: [number, number]): Array<[number, number]> | null {
  const gw = Math.round(r.w / CELL), gd = Math.round(r.d / CELL);
  const cell = (p: [number, number]): number => {
    const i = Math.max(0, Math.min(gw - 1, Math.floor(p[0] / CELL))), j = Math.max(0, Math.min(gd - 1, Math.floor(p[1] / CELL)));
    return j * gw + i;
  };
  let goal = cell(to);
  if (g[goal]) {   // tapped on something solid: the nearest free cell to it
    let best = -1, bd = 1e9;
    for (let k = 0; k < g.length; k++) {
      if (g[k]) continue;
      const dx = (k % gw + 0.5) * CELL - to[0], dy = (Math.floor(k / gw) + 0.5) * CELL - to[1], d = dx * dx + dy * dy;
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) return null;
    goal = best;
    to = [(goal % gw + 0.5) * CELL, (Math.floor(goal / gw) + 0.5) * CELL];
  }
  const start = cell(from);
  const came = new Int32Array(g.length).fill(-1), cost = new Float64Array(g.length).fill(Infinity);
  const open: number[] = [start];
  cost[start] = 0;
  const hx = (k: number): number => Math.hypot(k % gw - goal % gw, Math.floor(k / gw) - Math.floor(goal / gw));
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (cost[open[i]!]! + hx(open[i]!) < cost[open[bi]!]! + hx(open[bi]!)) bi = i;
    const k = open.splice(bi, 1)[0]!;
    if (k === goal) break;
    const i = k % gw, j = Math.floor(k / gw);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= gw || nj >= gd) continue;
      const n = nj * gw + ni;
      if (g[n] || (di && dj && (g[j * gw + ni] || g[nj * gw + i]))) continue;
      const c = cost[k]! + (di && dj ? 1.414 : 1);
      if (c < cost[n]!) { cost[n] = c; came[n] = k; if (!open.includes(n)) open.push(n); }
    }
  }
  if (came[goal]! < 0 && goal !== start) return null;
  const cells: number[] = [];
  for (let k = goal; k !== start && k >= 0; k = came[k]!) cells.push(k);
  const pts: Array<[number, number]> = cells.reverse().map((k) => [(k % gw + 0.5) * CELL, (Math.floor(k / gw) + 0.5) * CELL]);
  pts[pts.length - 1] = to;
  // straighten: skip points while the straight line stays clear
  const clear = (a: [number, number], b: [number, number]): boolean => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 3));
    for (let s = 1; s < n; s++) if (g[cell([a[0] + (b[0] - a[0]) * s / n, a[1] + (b[1] - a[1]) * s / n])]) return false;
    return true;
  };
  const out: Array<[number, number]> = [];
  let at = from;
  for (let k = 0; k < pts.length; k++) {
    if (k === pts.length - 1 || !clear(at, pts[k + 1]!)) { out.push(pts[k]!); at = pts[k]!; }
  }
  return out;
}

// The same walking for any floor (the street: walkgame.ts): A* on half-metre cells of the box x0..x1, y0..y1, round
// what `free` says one cannot stand on, then straightened where the way is clear. A tap on something solid walks to
// the nearest free cell to it. Null when there is no way.
export function pathOn(free: (x: number, y: number) => boolean, x0: number, y0: number, x1: number, y1: number,
  from: [number, number], to: [number, number]): Array<[number, number]> | null {
  const gw = Math.max(1, Math.round((x1 - x0) / CELL)), gd = Math.max(1, Math.round((y1 - y0) / CELL));
  const g = new Uint8Array(gw * gd);
  for (let j = 0; j < gd; j++) for (let i = 0; i < gw; i++) g[j * gw + i] = free(x0 + (i + 0.5) * CELL, y0 + (j + 0.5) * CELL) ? 0 : 1;
  const cell = (p: [number, number]): number => {
    const i = Math.max(0, Math.min(gw - 1, Math.floor((p[0] - x0) / CELL))), j = Math.max(0, Math.min(gd - 1, Math.floor((p[1] - y0) / CELL)));
    return j * gw + i;
  };
  const centre = (k: number): [number, number] => [x0 + (k % gw + 0.5) * CELL, y0 + (Math.floor(k / gw) + 0.5) * CELL];
  let goal = cell(to);
  if (g[goal] || !free(to[0], to[1])) {
    let best = -1, bd = 1e9;
    for (let k = 0; k < g.length; k++) {
      if (g[k]) continue;
      const [cx, cy] = centre(k), d = (cx - to[0]) ** 2 + (cy - to[1]) ** 2;
      if (d < bd) { bd = d; best = k; }
    }
    if (best < 0) return null;
    goal = best;
    to = centre(goal);
  }
  const start = cell(from);
  g[start] = 0;   // (wherever the walker stands now counts as free)
  const came = new Int32Array(g.length).fill(-1), cost = new Float64Array(g.length).fill(Infinity), shut = new Uint8Array(g.length);
  const open: number[] = [start];
  cost[start] = 0;
  const hx = (k: number): number => Math.hypot(k % gw - goal % gw, Math.floor(k / gw) - Math.floor(goal / gw));
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (cost[open[i]!]! + hx(open[i]!) < cost[open[bi]!]! + hx(open[bi]!)) bi = i;
    const k = open.splice(bi, 1)[0]!;
    if (k === goal) break;
    shut[k] = 1;
    const i = k % gw, j = Math.floor(k / gw);
    for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
      if (!di && !dj) continue;
      const ni = i + di, nj = j + dj;
      if (ni < 0 || nj < 0 || ni >= gw || nj >= gd) continue;
      const n = nj * gw + ni;
      if (g[n] || shut[n] || (di && dj && (g[j * gw + ni] || g[nj * gw + i]))) continue;
      const c = cost[k]! + (di && dj ? 1.414 : 1);
      if (c < cost[n]!) { cost[n] = c; came[n] = k; if (!open.includes(n)) open.push(n); }
    }
  }
  if (came[goal]! < 0 && goal !== start) return null;
  const cells: number[] = [];
  for (let k = goal; k !== start && k >= 0; k = came[k]!) cells.push(k);
  const pts: Array<[number, number]> = cells.reverse().map(centre);
  if (pts.length) pts[pts.length - 1] = to; else pts.push(to);
  const clear = (a: [number, number], b: [number, number]): boolean => {
    const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (CELL / 3));
    for (let q = 1; q < n; q++) if (g[cell([a[0] + (b[0] - a[0]) * q / n, a[1] + (b[1] - a[1]) * q / n])]) return false;
    return true;
  };
  const out: Array<[number, number]> = [];
  let at = from;
  for (let k = 0; k < pts.length; k++) {
    if (k === pts.length - 1 || !clear(at, pts[k + 1]!)) { out.push(pts[k]!); at = pts[k]!; }
  }
  return out;
}

// ---- drawing helpers for detail: faces of the two visible planes, tops, round things
export function fx(ctx: CanvasRenderingContext2D, x: number, y0: number, y1: number, z0: number, z1: number, col: string): void {
  poly(ctx, [P(x, y0, z0), P(x, y1, z0), P(x, y1, z1), P(x, y0, z1)]); ctx.fillStyle = col; ctx.fill();
}
export function fy(ctx: CanvasRenderingContext2D, y: number, x0: number, x1: number, z0: number, z1: number, col: string): void {
  poly(ctx, [P(x0, y, z0), P(x1, y, z0), P(x1, y, z1), P(x0, y, z1)]); ctx.fillStyle = col; ctx.fill();
}
export function ft(ctx: CanvasRenderingContext2D, x0: number, y0: number, x1: number, y1: number, z: number, col: string): void {
  poly(ctx, [P(x0, y0, z), P(x1, y0, z), P(x1, y1, z), P(x0, y1, z)]); ctx.fillStyle = col; ctx.fill();
}
// a floor circle of radius r (tiles) at height z, as the screen ellipse
export function disc(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, r: number, col: string | CanvasGradient): void {
  const [sx, sy] = P(x, y, z);
  ctx.beginPath(); ctx.ellipse(sx, sy, r * TW / Math.SQRT2, r * TH / Math.SQRT2, 0, 0, Math.PI * 2);
  ctx.fillStyle = col; ctx.fill();
}
export function cyl(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, z0: number, z1: number, col: string): void {
  const [ax, ay] = P(x, y, z0), [, by] = P(x, y, z1), rx = r * TW / Math.SQRT2, ry = r * TH / Math.SQRT2;
  const g = ctx.createLinearGradient(ax - rx, 0, ax + rx, 0);
  g.addColorStop(0, shade(col, -0.12)); g.addColorStop(0.22, shade(col, 0.20)); g.addColorStop(0.46, col);
  g.addColorStop(0.85, shade(col, -0.38)); g.addColorStop(1, shade(col, -0.23));
  ctx.beginPath(); ctx.ellipse(ax, ay, rx, ry, 0, 0, Math.PI); ctx.lineTo(ax - rx, by); ctx.ellipse(ax, by, rx, ry, 0, Math.PI, 0, true); ctx.closePath();
  ctx.fillStyle = g; ctx.fill();
  ctx.beginPath(); ctx.ellipse(ax, by, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = shade(col, 0.15); ctx.fill();
  if (rx > 3) {
    ctx.save(); ctx.strokeStyle = "rgba(255,246,221,.52)"; ctx.lineWidth = Math.min(1.5, rx * 0.16); ctx.stroke();
    ctx.restore();
  }
}
export function leaves(ctx: CanvasRenderingContext2D, x: number, y: number, z: number, r: number, col: string, seed = 1): void {
  let a = seed * 9301 + 49297;
  const rnd = (): number => ((a = (a * 9301 + 49297) % 233280) / 233280);
  const [cx, cy] = P(x, y, z), R = r * TW / Math.SQRT2;
  for (let i = 0; i < 16; i++) {
    const ang = rnd() * Math.PI * 2, d = rnd() * R * 0.75, up = -rnd() * R * 0.9;
    ctx.beginPath();
    ctx.ellipse(cx + Math.cos(ang) * d, cy + up + Math.sin(ang) * d * 0.5, R * (0.28 + rnd() * 0.2), R * (0.2 + rnd() * 0.15), ang, 0, Math.PI * 2);
    const sun = -Math.cos(ang) * 0.105 - Math.sin(ang) * 0.055 + (-up / R - 0.44) * 0.26;
    ctx.fillStyle = shade(col, (rnd() - 0.65) * 0.34 + sun); ctx.fill();
  }
}
export function line(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, col: string, w: number): void {
  ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = col; ctx.lineWidth = w * TH / 32; ctx.lineCap = "round"; ctx.stroke();
}
export const unit = (): number => TH / 32;

// ---- the scene
export interface Scene {
  close(): void; say(text: string): void; staffSay(i: number, text: string): void; sayAs(who: Who, text: string): void;
  release(who: Who): void;   // a customer the player was talking to goes on their way
  where(): { x: number; y: number; walking: boolean };
  walkTo?(t: Thing): void;   // walk the player up to a thing and use it there, as a tap on it does
}
export interface SceneHooks {
  // a confirmed full outfit (synchronous); without it, the outfit the page's inventory says you wear (npclooks.ts)
  wardrobeLook?(): WardrobeLook;
  look: KianLook;
  onUse(code: string, thing: Thing): void;
  onTalk(who: Who): void;
  onLeave(): void;
  onFloor?(x: number, y: number): boolean;   // a tap on the floor: true when the caller took it (placing furniture), else the player walks there
  floorOnly?(): boolean;                      // true: every tap is a tap on the floor (placing furniture over a rug)
}

// The characters' pictures, made once for each look (the same two bodies serve everyone).
const spriteCache = new Map<string, Promise<Sprites>>();
export function spritesFor(look: KianLook): Promise<Sprites> {
  const key = JSON.stringify(look);
  let p = spriteCache.get(key);
  if (!p) { p = sprites(look, 220); spriteCache.set(key, p); p.catch(() => spriteCache.delete(key)); }
  return p;
}
// The two passers-by in their own jackets (kian.ts npcSprites), at the same size as spritesFor's people.
export const npcSpritesFor = (name: NpcBody): Promise<Sprites> => npcSprites(name, 220);
// About a third of the customers (by their name: the same ones every visit) wear one of them, a man the varsity
// jacket and a woman the bomber jacket; the rest look as the room has them.
const visitorBody = (v: Visitor): NpcBody | null =>
  [...v.name].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7) % 3 === 0 ? (v.look.body === 1 ? "bomber-female" : "varsity-male") : null;

interface Body {
  cycle?: number; running?: boolean;   // (strides walked, a walk stride 1.28 and a sprint 3.36; sprinting: the live rig's poses)
  x: number; y: number; side: number; row: number; path: Array<[number, number]>; walked: number; spr: Sprites | null;
  phase: number; moving?: boolean; said?: string; saidAt?: number; badge?: string | undefined; badgeCol?: string | undefined; speed: number;
  stops?: Array<[number, number]>; stop?: number; waitUntil?: number; wait?: [number, number];
  who?: Who; stand?: [number, number] | undefined; hit?: [number, number, number, number];   // (x, y, w, h on the screen)
}

export function openScene(host: HTMLElement, room: Room, hooks: SceneHooks): Scene {
  const cv = document.createElement("canvas");
  cv.className = "in-canvas";
  host.appendChild(cv);
  const ctx = cv.getContext("2d")!;
  const grid = blocked(room);
  void loadWardrobe();   // (the live rig: everyone in the wardrobe once it is in, scene-playback)
  const body = (x: number, y: number, look: KianLook, extra: Partial<Body> = {}, alt: NpcBody | null = null): Body => {
    const b: Body = { x, y, side: 0, row: 0, path: [], walked: 0, spr: null, phase: Math.random() * 10, speed: 2.8, ...extra };
    void (alt ? npcSpritesFor(alt) : spritesFor(look)).then((s) => { b.spr = s; }).catch(() => undefined);
    return b;
  };
  const me = body(room.start?.[0] ?? room.door[0], room.start?.[1] ?? room.door[1] - 0.7, hooks.look);
  let goal: Thing | null = null, talkTo: Body | null = null;
  const staff = room.staff.map((s, i) => body(s.x, s.y, s.look, { badge: s.badge, badgeCol: s.badgeCol, stand: s.stand, who: { kind: "staff", index: i, name: s.name, role: s.role } }));
  const visitors = (room.visitors ?? []).map((v, i) => {
    const b = body(v.stops[0]![0], v.stops[0]![1], v.look, { stops: v.stops, stop: 0, wait: v.wait, speed: 1.6, who: { kind: "visitor", index: i, name: v.name, role: "Customer" } }, visitorBody(v));
    b.waitUntil = performance.now() + 1500 + i * 2500;
    return b;
  });
  let hover: Thing | null = null, bubble = "", bubbleAt = 0, raf = 0, last = performance.now(), dpr = 1, alive = true;
  let hulls: Array<{ t: Thing; p: Path2D }> = [];
  let narrow = false, roomOX = 0, viewW = 0, camX = 0, hookAt = 0, follow = true;
  // how far the camera may go: not much past the room's ends
  const clampCam = (c: number): number => {
    const half = Math.max(0, (room.w + room.d) * TW / 4 - viewW / 2 + TW * 0.4), mid = -(room.d - room.w) * TW / 4;
    return Math.max(mid - half, Math.min(mid + half, c));
  };

  function fit(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = host.clientWidth, H = host.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    const spanX = (room.w + room.d) / 2, spanY = (room.w + room.d) / 4 + room.wallH * 34 / 64;
    // a narrow (phone) screen: closer, and the camera follows the character from side to side
    narrow = W / H < 0.8;
    const s = (narrow ? Math.min((W * 1.3) / spanX, (H * 0.62) / spanY) : Math.min((W * 0.94) / spanX, (H * 0.86) / spanY)) / 64;
    TW = 64 * s; TH = 32 * s; ZH = 34 * s;
    OX = W / 2 + (room.d - room.w) * TW / 4;
    roomOX = OX; viewW = W;
    OY = (H - (room.w + room.d) * TH / 2 + room.wallH * ZH) / 2 + H * 0.02;
    if (narrow) OY = Math.min(OY, H * 0.07 + room.wallH * ZH);   // a phone: up top, clear of the counter's sheet
  }
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(host);

  function walkTo(b: Body, p: [number, number]): boolean {
    const path = findPath(room, grid, [b.x, b.y], p);
    if (!path) return false;
    b.path = path;
    return true;
  }
  function thingAt(sx: number, sy: number): Thing | null {
    for (let i = hulls.length - 1; i >= 0; i--) {
      const h = hulls[i]!;
      if (h.t.use && ctx.isPointInPath(h.p, sx * dpr, sy * dpr)) return h.t;
    }
    return null;
  }
  // a tap walks (or uses what was tapped); a drag looks round the room (where it does not all fit: a phone)
  // the person drawn at a point on the screen (the one in front, when two overlap)
  function personAt(sx: number, sy: number): Body | null {
    let best: Body | null = null;
    for (const b of [...staff, ...visitors]) {
      const h = b.hit;
      if (!h || sx < h[0] || sx > h[0] + h[2] || sy < h[1] || sy > h[1] + h[3]) continue;
      if (!best || b.x + b.y > best.x + best.y) best = b;
    }
    return best;
  }
  // walk up to someone: their counter for staff, else the free spot beside them nearest the player
  function walkUpTo(b: Body): void {
    let spot: [number, number] | null = b.stand ?? null;
    if (!spot) {
      const dx = me.x - b.x, dy = me.y - b.y, d = Math.hypot(dx, dy) || 1;
      spot = [b.x + dx / d * 0.75, b.y + dy / d * 0.75];
    }
    if (b.stops) { b.path = []; b.waitUntil = Infinity; }   // a customer stops to talk
    if (walkTo(me, spot)) { goal = null; talkTo = b; }
  }
  // ---- moving as in the other modes (owner: "when i go inside stores or visit places for sale or for rent i want to
  // move around with wasd no more point to click to move, thats only for the map now"): WASD or the arrows walk,
  // Shift runs, E uses what is in reach (or talks, or leaves at the door); a drag on a touch screen is the stick.
  // A click or tap still works on what is in reach (a shortcut for E), and on the floor while placing furniture.
  const pressed = new Set<string>();
  let press: { id: number; x: number; y: number } | null = null, stick: { x: number; y: number; run: boolean; ox: number; oy: number } | null = null;
  const GW = Math.round(room.w / CELL), GD = Math.round(room.d / CELL);
  const atDoor = (x: number, y: number): boolean => y > room.d - 0.45 && Math.abs(x - room.door[0]) < 0.9;
  function freeAt(x: number, y: number): boolean {
    if (atDoor(x, y)) return y < room.d + 0.6;   // (out through the door)
    if (x < 0.25 || y < 0.25 || x > room.w - 0.25 || y > room.d - 0.25) return false;
    const i = Math.floor(x / CELL), j = Math.floor(y / CELL);
    if (i < 0 || j < 0 || i >= GW || j >= GD) return false;
    if (grid[j * GW + i]) return false;
    for (const b of visitors) if (Math.hypot(b.x - x, b.y - y) < 0.42) return false;
    return true;
  }
  const REACH = 1.0;
  type Near = { kind: "thing"; t: Thing } | { kind: "person"; b: Body } | { kind: "door" };
  let near: Near | null = null;
  const standOf = (t: Thing): [number, number] => t.stand ?? [t.x + t.w / 2, t.y + t.d + 0.6];
  const edgeDist = (t: Thing): number => Math.hypot(Math.max(t.x - me.x, 0, me.x - (t.x + t.w)), Math.max(t.y - me.y, 0, me.y - (t.y + t.d)));
  function nearest(): Near | null {
    let best: Near | null = null, bd = Infinity;
    for (const t of room.things) {
      if (!t.use) continue;
      const [sx, sy] = standOf(t), d = Math.min(Math.hypot(sx - me.x, sy - me.y), edgeDist(t) + 0.35);
      if (d < REACH && d < bd) { bd = d; best = { kind: "thing", t }; }
    }
    for (const b of [...staff, ...visitors]) {
      const st = b.stand, d = Math.min(Math.hypot(b.x - me.x, b.y - me.y) - 0.4, st ? Math.hypot(st[0] - me.x, st[1] - me.y) : Infinity);
      if (d < REACH && d < bd) { bd = d; best = { kind: "person", b }; }
    }
    if (!best && me.y > room.d - 1.1 && Math.abs(me.x - room.door[0]) < 1.1) best = { kind: "door" };
    return best;
  }
  function talkWith(b: Body): void {
    const toB = (b.x - b.y) - (me.x - me.y);
    if (Math.abs(toB) > 0.05) { me.side = toB > 0 ? 0 : 1; if (b.stops) b.side = toB > 0 ? 1 : 0; }
    face(me, b.x - me.x, b.y - me.y);
    if (b.stops) { b.path = []; b.waitUntil = Infinity; face(b, me.x - b.x, me.y - b.y); }
    hooks.onTalk(b.who!);
  }
  function useThing(t: Thing): void {
    const cx = t.x + t.w / 2, cy = t.y + t.d / 2;
    if (Math.hypot(cx - me.x, cy - me.y) > 0.05) face(me, cx - me.x, cy - me.y);
    hooks.onUse(t.use!, t);
  }
  function interact(): void {
    const n = near ?? nearest();
    if (!n) return;
    if (n.kind === "door") hooks.onLeave();
    else if (n.kind === "person") talkWith(n.b);
    else useThing(n.t);
  }
  if (!document.getElementById("in-wasd-css")) {
    const st = document.createElement("style"); st.id = "in-wasd-css";
    st.textContent = `.in-prompt, .in-keys { position: absolute; left: 50%; transform: translateX(-50%); white-space: nowrap; color: #f4f7fb;
  background: linear-gradient(160deg, rgba(40,50,64,.82), rgba(18,24,33,.86)); border: 1px solid rgba(255,255,255,.16); border-radius: 999px; }   /* (no live blur over the moving room) */
.in-prompt { bottom: calc(22px + env(safe-area-inset-bottom)); padding: 8px 18px; font: 700 14px system-ui, sans-serif; cursor: pointer; box-shadow: 0 12px 30px rgba(0,0,0,.35); }
.in-prompt[hidden] { display: none; }
.in-prompt kbd { display: inline-block; min-width: 18px; padding: 0 5px; margin-right: 6px; border-radius: 5px; background: #ffd27a; color: #17130a; font: 800 11px system-ui; text-align: center; }
.in-keys { top: 12px; padding: 5px 12px; font: 12px system-ui, sans-serif; color: #c9d1da; pointer-events: none; transition: opacity .6s; }
.in-keys b { color: #fff; } .in-keys.fade { opacity: 0; }
@media (hover: none) and (pointer: coarse) { .in-prompt kbd { display: none; } .in-prompt::before { content: "👆 "; } }`;
    document.head.appendChild(st);
  }
  if (getComputedStyle(host).position === "static") host.style.position = "relative";
  // (for tests that walk with the keys: the next turn on the way to a point on the screen, round the counters)
  (host as HTMLElement & { route?: (sx: number, sy: number) => [number, number] }).route = (sx, sy) => {
    const goalAt = unP(sx, sy), path = findPath(room, grid, [me.x, me.y], [Math.max(0.3, Math.min(room.w - 0.3, goalAt[0])), Math.max(0.3, Math.min(room.d - 0.3, goalAt[1]))]);
    const next = path?.find((q) => Math.hypot(q[0] - me.x, q[1] - me.y) > 0.35) ?? null;
    if (!next || (path && next === path[path.length - 1])) return [sx, sy];
    const [nx, ny] = P(next[0], next[1]);
    return [nx, ny];
  };
  const promptEl = document.createElement("div");
  promptEl.className = "in-prompt"; promptEl.hidden = true;
  host.appendChild(promptEl);
  // (on click, not on the press: a press would open a sheet under the finger, and the same tap would then land on it)
  promptEl.addEventListener("pointerdown", (e) => { e.stopPropagation(); });
  promptEl.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); interact(); });
  const tip = document.createElement("div");
  tip.className = "in-keys";
  tip.innerHTML = matchMedia("(hover: none) and (pointer: coarse)").matches ? "Drag to walk · tap the prompt to use" : "<b>WASD</b> move · <b>Shift</b> run · <b>E</b> use, talk";
  host.appendChild(tip);
  window.setTimeout(() => tip.classList.add("fade"), 6000);
  // a click (or tap) on what is in reach uses it; anything else: no walking there
  function tapAt(sx: number, sy: number): void {
    if (hooks.floorOnly?.()) {
      const [fx_, fy_] = unP(sx, sy);
      if (fx_ >= 0 && fy_ >= 0 && fx_ <= room.w && fy_ <= room.d) hooks.onFloor?.(fx_, fy_);
      return;
    }
    const who = personAt(sx, sy);
    if (who) { if (Math.hypot(who.x - me.x, who.y - me.y) < REACH + 0.9 || (who.stand && Math.hypot(who.stand[0] - me.x, who.stand[1] - me.y) < REACH)) talkWith(who); else say("Walk up to them first (E to talk)"); return; }
    const t = thingAt(sx, sy);
    if (t) { if (near?.kind === "thing" && near.t === t || edgeDist(t) < REACH) useThing(t); else say("Walk over to it first (E to use)"); return; }
    const [x, y] = unP(sx, sy);
    if (x < 0 || y < 0 || x > room.w || y > room.d) return;
    hooks.onFloor?.(x, y);   // (placing furniture)
  }
  function say(text: string): void { bubble = text; bubbleAt = performance.now(); }
  cv.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.pointerType !== "mouse" && !hooks.floorOnly?.()) { press = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
    const r = cv.getBoundingClientRect();
    tapAt(e.clientX - r.left, e.clientY - r.top);
  });
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect();
    if (press && e.pointerId === press.id) {
      const dx = e.clientX - press.x, dy = e.clientY - press.y, d = Math.hypot(dx, dy);
      if (d > 10 || stick) stick = { x: dx / 42, y: dy / 42, run: d > 70, ox: press.x - r.left, oy: press.y - r.top };
      return;
    }
    hover = thingAt(e.clientX - r.left, e.clientY - r.top);
    cv.style.cursor = hover || personAt(e.clientX - r.left, e.clientY - r.top) ? "pointer" : "default";
  });
  cv.addEventListener("pointerup", (e) => {
    if (!press || e.pointerId !== press.id) return;
    if (!stick) { const r = cv.getBoundingClientRect(); tapAt(press.x - r.left, press.y - r.top); }
    press = stick = null;
  });
  cv.addEventListener("pointercancel", () => { press = stick = null; });
  const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"];
  const typing = (e: KeyboardEvent): boolean => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable); };
  const onKey = (e: KeyboardEvent): void => {
    if (!alive || e.altKey || e.metaKey || e.ctrlKey || typing(e) || !cv.isConnected || !cv.offsetParent) return;
    const code = boundCode(e);   // (the player's own keys: controls.ts)
    if (MOVE_KEYS.includes(code)) { e.preventDefault(); pressed.add(code); return; }
    if (code === "KeyE" && !e.repeat) { e.preventDefault(); interact(); }
  };
  const onKeyUp = (e: KeyboardEvent): void => { pressed.delete(boundCode(e)); };
  const keysOff = (): void => { pressed.clear(); press = stick = null; };
  document.addEventListener("keydown", onKey);
  document.addEventListener("keyup", onKeyUp);
  window.addEventListener("blur", keysOff);
  const down = (...codes: string[]): number => (codes.some((c) => pressed.has(c)) ? 1 : 0);
  // walks the player by the keys (or the stick); true while they are steering
  function steer(dt: number): boolean {
    let sx = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"), sy = down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp");
    if (stick) { sx = stick.x; sy = stick.y; }
    const mag = Math.hypot(sx, sy);
    me.moving = false; me.running = false;
    if (mag < 0.15) return false;
    me.path = []; goal = null; talkTo = null; follow = true;
    // a step on the 2:1 screen back to the floor: x = (u + 2v) / 2, y = (2v - u) / 2
    let dx = (sx + 2 * sy) / 2, dy = (2 * sy - sx) / 2;
    const n = Math.hypot(dx, dy) || 1, run = !!down("ShiftLeft", "ShiftRight") || !!stick?.run;
    const v = (run ? 4.4 : 2.8) * Math.min(1, mag);
    dx = dx / n * v * dt; dy = dy / n * v * dt;
    face(me, dx, dy);
    const ox = me.x, oy = me.y;
    for (const a of [0, 0.6, -0.6, 1.1, -1.1, 1.57, -1.57, 1.95, -1.95]) {   // (round a corner or a stool: the step turned a little either way)
      const c = Math.cos(a), si = Math.sin(a), tx = dx * c - dy * si, ty = dx * si + dy * c, k = a ? 0.85 : 1;
      if (freeAt(me.x + tx * k, me.y + ty * k)) { me.x += tx * k; me.y += ty * k; break; }
      if (!a && freeAt(me.x + dx, me.y) && Math.abs(dx) > Math.abs(dy) * 0.5) { me.x += dx; break; }
      if (!a && freeAt(me.x, me.y + dy) && Math.abs(dy) > Math.abs(dx) * 0.5) { me.y += dy; break; }
    }
    const travelled = Math.hypot(me.x - ox, me.y - oy);
    me.walked += travelled * (run ? 1.1 : 1);
    me.running = run;
    me.cycle = (me.cycle ?? 0) + travelled / (run ? 3.36 : 1.28);
    me.moving = me.x !== ox || me.y !== oy;
    if (me.y > room.d + 0.3) { keysOff(); hooks.onLeave(); }   // walked out of the door
    return true;
  }

  // turns b toward a step of (dx, dy) on the floor (one of 8 ways on the screen, and the old left or right)
  function face(b: Body, dx: number, dy: number): void {
    const r = dir8(dx - dy, (dx + dy) / 2);
    if (r === null) return;
    b.row = r; b.side = sideOfRow(r, b.side);
  }
  function move(b: Body, dt: number): void {
    let left = b.speed * dt;
    while (left > 0 && b.path.length) {
      const [tx, ty] = b.path[0]!;
      const dx = tx - b.x, dy = ty - b.y, d = Math.hypot(dx, dy);
      if (d > 0.01) face(b, dx, dy);
      b.cycle = (b.cycle ?? 0) + Math.min(d, left) / 1.28;
      if (d <= left) { b.x = tx; b.y = ty; b.path.shift(); left -= d; } else { b.x += dx / d * left; b.y += dy / d * left; left = 0; }
      b.walked += b.speed * dt;
    }
  }
  function step(dt: number, now: number): void {
    if (me.path.length) follow = true;
    steer(dt);
    move(me, dt);
    if (!me.path.length && goal) {
      const g = goal;
      goal = null;
      if (g.use === "leave") { hooks.onLeave(); return; }
      if (g.use) {
        const cx = g.x + g.w / 2, cy = g.y + g.d / 2;
        if (Math.hypot(cx - me.x, cy - me.y) > 0.05) face(me, cx - me.x, cy - me.y);
        hooks.onUse(g.use, g);
      }
    }
    if (!me.path.length && talkTo) {   // arrived beside them: face each other and talk
      const b = talkTo;
      talkTo = null;
      const toB = (b.x - b.y) - (me.x - me.y);
      if (Math.abs(toB) > 0.05) { me.side = toB > 0 ? 0 : 1; if (b.stops) b.side = toB > 0 ? 1 : 0; }
      face(me, b.x - me.x, b.y - me.y);
      if (b.stops) face(b, me.x - b.x, me.y - b.y);
      hooks.onTalk(b.who!);
    }
    for (const v of visitors) {
      // stopped to talk, and the player has walked off: on their way again
      if (v.waitUntil === Infinity && talkTo !== v && Math.hypot(v.x - me.x, v.y - me.y) > 2) v.waitUntil = now + 800;
      move(v, dt);
      if (v.path.length || now < (v.waitUntil ?? 0)) continue;
      if (v.waitUntil !== -1) {   // arrived (or done waiting): on to the next stop
        v.stop = ((v.stop ?? 0) + 1) % v.stops!.length;
        walkTo(v, v.stops![v.stop]!);
        v.waitUntil = -1;
      } else {
        const [a, b] = v.wait!;
        v.waitUntil = now + (a + Math.random() * (b - a)) * 1000;
      }
    }
  }

  function drawRoom(): void {
    const W = cv.width / dpr, H = cv.height / dpr;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#243043"); bg.addColorStop(1, "#090f19");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    const [cx, cy] = P(room.w / 2, room.d / 2);
    pool(ctx, cx + 0.78 * TW, cy + 0.85 * TH, (room.w + room.d) * TW * 0.34, (room.w + room.d) * TH * 0.34, "1,5,13", 0.90);
    // the floor slab's edge (the cut-away front), then the tiles, with a faint vein across each
    const e = 0.35;
    poly(ctx, [P(room.w, 0, 0), P(room.w, room.d, 0), P(room.w, room.d, -e), P(room.w, 0, -e)]);
    ctx.fillStyle = "#2a2622"; ctx.fill();
    poly(ctx, [P(0, room.d, 0), P(room.w, room.d, 0), P(room.w, room.d, -e), P(0, room.d, -e)]);
    ctx.fillStyle = "#38322c"; ctx.fill();
    fx(ctx, room.w, 0, room.d, -0.29, 0, "#334456");
    fy(ctx, room.d, 0, room.w, -0.29, 0, "#4b5e70");
    line(ctx, [P(0, room.d, -0.075), P(room.w, room.d, -0.075), P(room.w, 0, -0.075)], "rgba(239,211,156,.7)", 1.2);
    const floor = [P(0, 0), P(room.w, 0), P(room.w, room.d), P(0, room.d)];
    ctx.save(); poly(ctx, floor); ctx.clip();
    ctx.fillStyle = shade(room.floor[0], -0.23); ctx.fill();
    for (let j = 0; j < room.d; j++) for (let i = 0; i < room.w; i++) {
      poly(ctx, [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]);
      ctx.fillStyle = room.floor[(i + j) & 1]!; ctx.fill();
      ctx.strokeStyle = "rgba(90,80,70,.18)"; ctx.lineWidth = 0.6; ctx.stroke();
      line(ctx, [P(i + 0.025, j + 0.99), P(i + 0.025, j + 0.025), P(i + 0.99, j + 0.025)], "rgba(255,247,219,.18)", 0.83);
      const r = ((i * 73 + j * 151) % 97) / 97;
      ctx.beginPath();
      ctx.moveTo(...P(i + 0.1, j + r * 0.8 + 0.1));
      ctx.quadraticCurveTo(...P(i + 0.5, j + 0.5 + (r - 0.5) * 0.6), ...P(i + 0.9, j + 0.9 - r * 0.7));
      ctx.strokeStyle = "rgba(120,110,95,.16)"; ctx.lineWidth = 0.8; ctx.stroke();
    }
    // the door mat
    const [dx] = room.door;
    poly(ctx, [P(dx - 0.9, room.d - 0.9), P(dx + 0.9, room.d - 0.9), P(dx + 0.9, room.d), P(dx - 0.9, room.d)]);
    ctx.fillStyle = "#4a2a26"; ctx.fill();
    for (let k = 1; k < 6; k++) {
      ctx.beginPath(); ctx.moveTo(...P(dx - 0.9 + k * 0.3, room.d - 0.85)); ctx.lineTo(...P(dx - 0.9 + k * 0.3, room.d - 0.05));
      ctx.strokeStyle = "rgba(0,0,0,.25)"; ctx.lineWidth = 1; ctx.stroke();
    }
    room.floorArt?.(ctx, room);
    ctx.restore();
    // walls: the left one (x = 0) and the back one (y = 0), with a lower band and a trim
    const wallFace = (pts: Array<[number, number]>, col: string | CanvasGradient): void => { poly(ctx, pts); ctx.fillStyle = col; ctx.fill(); };
    const [lx0, ly0] = P(0, room.d, room.wallH), [lx1] = P(0, 0, room.wallH);
    const lg = ctx.createLinearGradient(lx0, ly0, lx1, ly0);
    lg.addColorStop(0, shade(room.wall, -0.16)); lg.addColorStop(1, shade(room.wall, -0.06));
    wallFace([P(0, 0, 0), P(0, room.d, 0), P(0, room.d, room.wallH), P(0, 0, room.wallH)], lg);
    wallFace([P(0, 0, 0), P(0, room.d, 0), P(0, room.d, 1), P(0, 0, 1)], shade(room.wallLow, -0.1));
    const [bx0] = P(0, 0, 0), [bx1] = P(room.w, 0, 0);
    const bgr = ctx.createLinearGradient(bx0, 0, bx1, 0);
    bgr.addColorStop(0, room.wall); bgr.addColorStop(1, shade(room.wall, -0.05));
    wallFace([P(0, 0, 0), P(room.w, 0, 0), P(room.w, 0, room.wallH), P(0, 0, room.wallH)], bgr);
    wallFace([P(0, 0, 0), P(room.w, 0, 0), P(room.w, 0, 1), P(0, 0, 1)], room.wallLow);
    // panels on the lower band, a skirting board, the dado rail and a crown moulding
    for (let u = 0.25; u + 0.75 <= room.w; u += 1) wallRect(ctx, "back", u, 0.22, 0.75, 0.6, "rgba(0,0,0,0)", "rgba(255,230,190,.16)");
    for (let u = 0.25; u + 0.75 <= room.d; u += 1) wallRect(ctx, "left", u, 0.22, 0.75, 0.6, "rgba(0,0,0,0)", "rgba(255,230,190,.12)");
    wallFace([P(0, 0, 0), P(room.w, 0, 0), P(room.w, 0, 0.12), P(0, 0, 0.12)], shade(room.wallLow, -0.3));
    wallFace([P(0, 0, 0), P(0, room.d, 0), P(0, room.d, 0.12), P(0, 0, 0.12)], shade(room.wallLow, -0.38));
    ctx.strokeStyle = room.trim; ctx.lineWidth = Math.max(1.5, TH / 12);
    ctx.beginPath(); ctx.moveTo(...P(0, room.d, 1)); ctx.lineTo(...P(0, 0, 1)); ctx.lineTo(...P(room.w, 0, 1)); ctx.stroke();
    wallFace([P(0, 0, room.wallH - 0.16), P(room.w, 0, room.wallH - 0.16), P(room.w, 0, room.wallH), P(0, 0, room.wallH)], shade(room.wall, 0.25));
    wallFace([P(0, 0, room.wallH - 0.16), P(0, room.d, room.wallH - 0.16), P(0, room.d, room.wallH), P(0, 0, room.wallH)], shade(room.wall, 0.05));
    // the walls' tops (thickness)
    const t = 0.25;
    wallFace([P(-t, -t, room.wallH), P(room.w, -t, room.wallH), P(room.w, 0, room.wallH), P(0, 0, room.wallH), P(0, room.d, room.wallH), P(-t, room.d, room.wallH)], "#d9d2c4");
    // Finish both cut ends, with a dark reveal behind each cap.
    fx(ctx, room.w, -t, 0, 0, room.wallH, "#455767");
    fy(ctx, room.d, -t, 0, 0, room.wallH, "#627586");
    line(ctx, [P(0, room.d, room.wallH), P(0, 0, room.wallH), P(room.w, 0, room.wallH)], "#fff1cf", 1.5);
    for (const face of ["left", "back"] as const) onWall(ctx, face, () => {
      const len = face === "back" ? room.w : room.d;
      const rim = ctx.createLinearGradient(0, 0, 0, room.wallH);
      rim.addColorStop(0, "#0b182759"); rim.addColorStop(0.46, "#121e3205");
      rim.addColorStop(0.90, "#ffdf931e"); rim.addColorStop(1, "#05183545");
      ctx.fillStyle = rim; ctx.fillRect(0, 0, len, room.wallH - 0.16);
      const seam = ctx.createLinearGradient(0, 0, 1.3, 0);
      seam.addColorStop(0, "#0a192d54"); seam.addColorStop(1, "#0a192d00");
      ctx.fillStyle = seam; ctx.fillRect(0, 0, 1.3, room.wallH - 0.16);
      ctx.fillStyle = "#ffefbd99"; ctx.fillRect(0, 1.03, len, 0.018);
    });
    const sunlight: Pane[] = [];
    panes.set(ctx, sunlight);
    try { room.walls?.(ctx, room); } finally { panes.delete(ctx); }
    // Clip all projections to the floor, including furniture by the cutaway.
    ctx.save(); poly(ctx, floor); ctx.clip();
    const light = ctx.createLinearGradient(...P(0, room.d * 0.85), ...P(room.w, 0));
    light.addColorStop(0, "rgba(255,221,146,.16)"); light.addColorStop(1, "rgba(22,42,70,.21)");
    ctx.fillStyle = light; ctx.fillRect(0, 0, W, H);
    for (const isLeft of [false, true]) {
      // Use local floor axes so the corner shadow remains parallel to the skirting.
      ctx.save(); ctx.transform(TW / 2, TH / 2, -TW / 2, TH / 2, OX, OY);
      const edge = ctx.createLinearGradient(0, 0, isLeft ? 1 : 0, isLeft ? 0 : 1);
      edge.addColorStop(0, "#06102766"); edge.addColorStop(0.34, "#13233c29"); edge.addColorStop(1, "#13233c00");
      ctx.fillStyle = edge; ctx.fillRect(0, 0, room.w, room.d); ctx.restore();
    }
    for (const win of sunlight) sunPanes(ctx, P, ...win);
    for (const th of room.things) {
      if (th.bare || (th.z ?? 0) > 0 || th.glass || th.h <= 0.05) continue;
      cast(ctx, P, th.x, th.y, th.w, th.d, th.h);
    }
    for (const b of [...staff, ...visitors, me]) if (b.spr) footLight(ctx, ...P(b.x, b.y), TW * 0.28, 0.85);
    ctx.restore();
  }

  type Item = { x: number; y: number; w: number; d: number; z: number; draw: () => void };
  // each person blends from one action or direction to the next (blend.ts)
  const blends = new WeakMap<Body, Blend>();
  // The wardrobe (npclooks.ts, the OD Wardrobe pack): once its live rig is in, you are drawn in what you wear (a host
  // look first, else the inventory's), the staff in the house uniform and the customers in their own clothes, on live
  // walk, sprint and idle poses; until then everyone is the 3D character.
  function fitOf(b: Body): WardrobeLook | null {
    const mine = hooks.wardrobeLook?.() ?? myWardrobeLook(hooks.look.body ?? 0);
    if (!mine) return null;
    if (b === me) return mine;
    const w = b.who;
    if (!w) return null;
    const seed = [...(room.name + ":" + w.name)].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7);
    return houseLook(`in:${room.name}:${w.kind}:${w.index}`, w.kind === "staff" ? "staff" : "civilian", seed);
  }
  function drawBody(b: Body, now: number): void {
    const [sx, sy] = P(b.x, b.y);
    const s = b.spr;
    if (!s) return;
    const h = ZH * 1.95, top = sy - h + TH * 0.06;
    const walking = b.path.length > 0 || !!b.moving;
    const { img, w: wi } = pose(s, walking, b.row, b.side, b.walked / 0.16, now / 1000 + b.phase, h);
    const w = h * s.w / s.h;   // (the body's own width, for the badge and the tap box)
    let bl = blends.get(b);
    if (!bl) { bl = new Blend(); blends.set(b, bl); }
    const fit = fitOf(b);
    bl.draw(ctx, sx, sy, h, (c) => {
      if (fit && drawWalker(c, fit, b.row, walking, !!b.running, b.cycle ?? 0, now / 1000 + b.phase, sx, sy, h * 0.97, b === me ? undefined : b)) return `fit-${walking ? (b.running ? "run" : "walk") : "idle"}:${b.row}`;
      c.drawImage(img, sx - wi / 2, top, wi, h); return `${walking ? "walk" : "idle"}:${b.row}`;
    });
    b.hit = [sx - w * 0.32, top + h * 0.04, w * 0.64, h * 0.96];
    if (b.badge) {   // a name badge on the chest, and a lanyard
      const bw = Math.max(10, h * 0.11), bh = bw * 0.62, bx = sx + w * 0.06, by = top + h * 0.4;
      ctx.strokeStyle = b.badgeCol ?? "#2b5ea8"; ctx.lineWidth = Math.max(1, h * 0.008);
      ctx.beginPath(); ctx.moveTo(sx - w * 0.06, top + h * 0.3); ctx.lineTo(bx + bw / 2, by); ctx.lineTo(sx + w * 0.16, top + h * 0.3); ctx.stroke();
      ctx.fillStyle = "#f7f4ec"; ctx.fillRect(bx, by, bw, bh);
      ctx.fillStyle = b.badgeCol ?? "#2b5ea8"; ctx.fillRect(bx, by, bw, bh * 0.32);
    }
  }
  function tag(x: number, y: number, text: string, col: string): void {
    ctx.font = `600 ${Math.max(11, Math.round(TH * 0.36))}px system-ui, sans-serif`;
    const w = ctx.measureText(text).width + 14, h = Math.max(18, TH * 0.6);
    ctx.fillStyle = "rgba(14,16,20,.86)";
    ctx.beginPath(); ctx.roundRect(x - w / 2, y - h, w, h, h / 2); ctx.fill();
    ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#f2ead8"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, x, y - h / 2 + 0.5);
  }

  function frame(now: number): void {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    step(dt, now);
    if (narrow) {   // keep the character near the middle (unless the player is looking round by dragging)
      if (follow) camX += (clampCam(-(me.x - me.y) * TW / 2) - camX) * Math.min(1, dt * 4);
      OX = roomOX + camX;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRoom();
    // everything that stands, in drawing order: a box is behind another when it ends before the other begins, and
    // of two that overlap on the floor the lower goes first (a screen on a counter)
    const items: Item[] = [];
    const nh: Array<{ t: Thing; p: Path2D }> = [];
    const labels: Array<() => void> = [];
    for (const t of room.things) items.push({ x: t.x, y: t.y, w: t.w, d: t.d, z: t.z ?? 0, draw: () => {
      const p = box(ctx, t); t.paint?.(ctx, room);
      if (t.use) nh.push({ t, p });
      if (t.use && (hover === t || (near?.kind === "thing" && near.t === t) || (!me.path.length && Math.hypot((t.stand?.[0] ?? 0) - me.x, (t.stand?.[1] ?? 0) - me.y) < 0.5))) {
        const [lx, ly] = P(t.x + t.w / 2, t.y + t.d / 2, (t.z ?? 0) + t.h);
        labels.push(() => tag(lx, ly - 10, t.label ?? t.use!, "#c9a84a"));
      }
    } });
    for (const b of [...staff, ...visitors, me]) items.push({ x: b.x - 0.2, y: b.y - 0.2, w: 0.4, d: 0.4, z: 0, draw: () => drawBody(b, now) });
    const behind = (a: Item, b: Item): boolean => a.x + a.w <= b.x + 1e-6 || a.y + a.d <= b.y + 1e-6;
    const overlap = (a: Item, b: Item): boolean => !behind(a, b) && !behind(b, a);
    items.sort((a, b) => (overlap(a, b) && a.z !== b.z) ? a.z - b.z : (a.x + a.w / 2 + a.y + a.d / 2) - (b.x + b.w / 2 + b.y + b.d / 2));
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      const a = items[i]!, b = items[j]!;
      if ((behind(b, a) && !behind(a, b)) || (overlap(a, b) && b.z < a.z)) { items.splice(j, 1); items.splice(i, 0, b); }
    }
    for (const it of items) it.draw();
    hulls = nh;
    // for tests: where each usable thing and the character are on the screen (as the map's data-places)
    if (now - hookAt > 150) {
      hookAt = now;
      host.dataset.things = JSON.stringify(nh.map(({ t }) => {
        const [sx, sy] = P(t.x + t.w / 2, t.y + t.d / 2, (t.z ?? 0) + t.h * 0.6);
        const [gx, gy] = P(...standOf(t));   // (where one stands to use it: tests walk there with the keys)
        return { use: t.use, label: t.label ?? t.use, x: Math.round(sx), y: Math.round(sy), gx: Math.round(gx), gy: Math.round(gy) };
      }));
      host.dataset.people = JSON.stringify([...staff, ...visitors].filter((b) => b.hit).map((b) => ({ name: b.who!.name, role: b.who!.role, x: Math.round(b.hit![0] + b.hit![2] / 2), y: Math.round(b.hit![1] + b.hit![3] * 0.45),
        g: (([gx, gy]) => [Math.round(gx), Math.round(gy)])(P(...(b.stand ?? [Math.min(room.w - 0.5, b.x + 0.7), Math.max(0.6, Math.min(room.d - 0.8, b.y + 0.7))]))) })));
      const [msx, msy] = P(me.x, me.y);
      host.dataset.me = JSON.stringify({ x: +me.x.toFixed(2), y: +me.y.toFixed(2), sx: Math.round(msx), sy: Math.round(msy), walking: me.path.length > 0 || !!me.moving, near: near ? (near.kind === "thing" ? near.t.use : near.kind) : null });
    }
    room.over?.(ctx, room, now);
    for (const l of labels) l();
    near = nearest();
    const covered = !!host.parentElement?.querySelector(".vi-sheet:not([hidden])");   // (a conversation or a counter's sheet is up: no prompt over it)
    const ptxt = !near || covered ? "" : near.kind === "door" ? "Leave" : near.kind === "person" ? `Talk to ${near.b.who!.name}` : (near.t.label ?? near.t.use!);
    if (promptEl.dataset.t !== ptxt) { promptEl.dataset.t = ptxt; promptEl.innerHTML = ptxt ? `<kbd>E</kbd> ${ptxt.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)}` : ""; promptEl.hidden = !ptxt; }
    if (stick) {
      const m = Math.max(1, Math.hypot(stick.x, stick.y));
      ctx.fillStyle = "rgba(7,4,17,.37)"; ctx.strokeStyle = "rgba(255,239,196,.54)"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 48, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,241,204,.7)"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(stick.ox + 32 * stick.x / m, stick.oy + 32 * stick.y / m, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    for (const b of [...staff, ...visitors]) if (b.said && now - (b.saidAt ?? 0) < 4500) { const [sx, sy] = P(b.x, b.y, 2.75); tag(sx, sy, b.said, "#c9a84a"); }
    if (bubble && now - bubbleAt < 4000) {
      const [bx, by] = P(me.x, me.y, 2.75);
      tag(bx, by, bubble, "#7fb2ff");
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    close(): void {
      alive = false; cancelAnimationFrame(raf); ro.disconnect(); cv.remove(); promptEl.remove(); tip.remove();
      document.removeEventListener("keydown", onKey); document.removeEventListener("keyup", onKeyUp); window.removeEventListener("blur", keysOff);
    },
    say(text: string): void { bubble = text; bubbleAt = performance.now(); },
    staffSay(i: number, text: string): void { const b = staff[i]; if (b) { b.said = text; b.saidAt = performance.now(); } },
    sayAs(who: Who, text: string): void {
      const b = (who.kind === "staff" ? staff : visitors)[who.index];
      if (b) { b.said = text; b.saidAt = performance.now(); }
    },
    release(who: Who): void {
      const b = who.kind === "visitor" ? visitors[who.index] : undefined;
      if (b) b.waitUntil = performance.now() + 1200;
    },
    where: () => ({ x: me.x, y: me.y, walking: me.path.length > 0 || !!me.moving }),
    walkTo(t: Thing): void { talkTo = null; if (walkTo(me, t.stand ?? [t.x + t.w / 2, t.y + t.d + 0.6])) goal = t; },
  };
}

// ---- the rooms: one per kind, the same shapes everywhere (only the name on the wall changes)
export function wallText(ctx: CanvasRenderingContext2D, wall: "back" | "left", u: number, v: number, text: string, size: number, col: string, font = "Georgia, serif", weight = 700): void {
  onWall(ctx, wall, () => {
    ctx.translate(u, v);
    ctx.scale(wall === "left" ? -1 : 1, -1);   // (along the left wall, u runs right to left on the screen: read it the right way round)
    ctx.scale(size / 40, size / 40);
    ctx.font = `${weight} 40px ${font}`;
    ctx.fillStyle = col; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(text, 0, 0);
  });
}
export function wallRect(ctx: CanvasRenderingContext2D, wall: "back" | "left", u: number, v: number, w: number, h: number, col: string | CanvasGradient, stroke?: string): void {
  onWall(ctx, wall, () => {
    ctx.fillStyle = col; ctx.fillRect(u, v, w, h);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 0.04; ctx.strokeRect(u, v, w, h); }
  });
}
type Pane = ["left" | "back", number, number, number, number];
const panes = new WeakMap<CanvasRenderingContext2D, Pane[]>();
// a window on a wall: sky, the frame, the bars and the sill
export function wallWindow(ctx: CanvasRenderingContext2D, wall: "back" | "left", u: number, v: number, w: number, h: number): void {
  panes.get(ctx)?.push([wall, u, v, w, h]);
  onWall(ctx, wall, () => {
    ctx.fillStyle = "#06132860"; ctx.fillRect(u - 0.085, v - 0.16, w + 0.19, h + 0.21);
    ctx.fillStyle = "#253b4c"; ctx.fillRect(u - 0.07, v - 0.06, w + 0.14, h + 0.13);
    const g = ctx.createLinearGradient(0, v + h, 0, v);
    g.addColorStop(0, "#5c90ae"); g.addColorStop(0.61, "#d7eef8"); g.addColorStop(1, "#ffe6a9");
    ctx.fillStyle = g; ctx.fillRect(u, v, w, h);
    ctx.fillStyle = "rgba(255,255,255,.35)";
    ctx.beginPath(); ctx.moveTo(u + w * 0.15, v + h); ctx.lineTo(u + w * 0.45, v + h); ctx.lineTo(u + w * 0.1, v); ctx.lineTo(u, v); ctx.lineTo(u, v + h * 0.4); ctx.fill();
    ctx.strokeStyle = "#f4efe4"; ctx.lineWidth = 0.07; ctx.strokeRect(u, v, w, h);
    ctx.lineWidth = 0.04;
    ctx.beginPath(); ctx.moveTo(u + w / 2, v); ctx.lineTo(u + w / 2, v + h); ctx.moveTo(u, v + h * 0.55); ctx.lineTo(u + w, v + h * 0.55); ctx.stroke();
    ctx.fillStyle = "#e9e2d2"; ctx.fillRect(u - 0.08, v - 0.08, w + 0.16, 0.08);
  });
}
const pick = (code: number): KianLook => ({ body: code });

export function bankRoom(name: string): Room {
  const wood = "#7a5234", dark = "#5a3a24", marble = "#e4ded2", gold = "#c9a84a", navy = "#24324a";
  const plant = (x: number, y: number, seed: number): Thing => ({ x: x - 0.25, y: y - 0.25, w: 0.5, d: 0.5, h: 0.5, top: "#8a6a4a", bare: true,
    paint: (ctx) => { cyl(ctx, x, y, 0.24, 0, 0.42, "#b08a62"); disc(ctx, x, y, 0.42, 0.2, "#3a2a1c"); leaves(ctx, x, y, 0.85, 0.42, "#3f8a4a", seed); } });
  const counter = (x: number, i: number): Thing[] => [
    { x, y: 1.7, w: 2.2, d: 0.7, h: 1.0, top: wood, side: wood, front: shade(wood, -0.25), use: "teller", label: `Window ${i + 1}`, ref: i, stand: [x + 1.1, 3.0],
      paint: (ctx) => {
        // two sunk panels on the front and a brass kick plate
        for (const k of [0, 1]) fy(ctx, 2.4, x + 0.15 + k * 1.05, x + 1.0 + k * 1.05, 0.2, 0.85, shade(wood, -0.12));
        fy(ctx, 2.4, x, x + 2.2, 0, 0.1, "#a88a3c");
        fx(ctx, x + 2.2, 1.7, 2.4, 0.2, 0.85, shade(wood, -0.35));
      } },
    { x: x - 0.04, y: 1.66, w: 2.28, d: 0.8, h: 0.07, z: 1.0, top: marble, side: "#cfc8ba", front: "#bdb6a8", solid: false },
    // the teller's screen (its back to us) and a bell on the counter
    { x: x + 0.75, y: 1.72, w: 0.7, d: 0.08, h: 0.42, z: 1.15, top: "#2b2f36", side: "#22252b", front: "#1a1c21", solid: false,
      paint: () => undefined },
    { x: x + 0.98, y: 1.82, w: 0.24, d: 0.1, h: 0.08, z: 1.07, top: "#2b2f36", solid: false },
    { x: x + 1.7, y: 2.2, w: 0.12, d: 0.12, h: 0.1, z: 1.07, top: gold, bare: true, solid: false,
      paint: (ctx) => { disc(ctx, x + 1.76, 2.26, 1.07, 0.09, "#6b5a2a"); cyl(ctx, x + 1.76, 2.26, 0.07, 1.08, 1.13, gold); } },
    // the glass with its brass frame, and the window's number hanging above
    { x: x + 0.1, y: 1.92, w: 2.0, d: 0.06, h: 0.95, z: 1.07, top: "#bfe3f5", glass: true, solid: false },
    { x: x + 0.1, y: 1.92, w: 2.0, d: 0.06, h: 0.05, z: 2.02, top: gold, solid: false },
    { x: x + 0.85, y: 1.9, w: 0.5, d: 0.08, h: 0.28, z: 2.3, top: navy, side: navy, front: shade(navy, -0.3), solid: false,
      paint: (ctx) => {
        const [sx, sy] = P(x + 1.1, 1.98, 2.44);
        ctx.fillStyle = gold; ctx.font = `700 ${Math.round(TH * 0.42)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        ctx.fillText(String(i + 1), sx, sy);
        line(ctx, [P(x + 1.1, 1.94, 2.58), P(x + 1.1, 1.94, 3)], "#888", 1);
      } },
  ];
  const chair = (x: number, y: number, col: string, backY: boolean): Thing[] => [
    { x, y, w: 0.5, d: 0.5, h: 0.08, z: 0.38, top: col, solid: true },
    { x: x + 0.22, y: y + 0.22, w: 0.06, d: 0.06, h: 0.38, top: "#555", solid: false },
    backY ? { x, y, w: 0.5, d: 0.08, h: 0.5, z: 0.46, top: col, solid: false } : { x, y, w: 0.08, d: 0.5, h: 0.5, z: 0.46, top: col, solid: false },
  ];
  const things: Thing[] = [
    ...counter(2, 0), ...counter(4.4, 1), ...counter(6.8, 2),
    // behind the counter: filing cabinets with drawers, and a cash trolley
    { x: 0.45, y: 0.3, w: 0.8, d: 0.55, h: 1.35, top: "#8f969e",
      paint: (ctx) => { for (let k = 0; k < 3; k++) { fy(ctx, 0.85, 0.52, 1.18, 0.12 + k * 0.42, 0.48 + k * 0.42, "#7d848c"); fy(ctx, 0.85, 0.75, 0.95, 0.38 + k * 0.42, 0.42 + k * 0.42, "#c9ccd0"); } } },
    { x: 1.3, y: 0.3, w: 0.8, d: 0.55, h: 1.35, top: "#8f969e",
      paint: (ctx) => { for (let k = 0; k < 3; k++) { fy(ctx, 0.85, 1.37, 2.03, 0.12 + k * 0.42, 0.48 + k * 0.42, "#7d848c"); fy(ctx, 0.85, 1.6, 1.8, 0.38 + k * 0.42, 0.42 + k * 0.42, "#c9ccd0"); } } },
    { x: 1.4, y: 0.35, w: 0.5, d: 0.4, h: 0.22, z: 1.35, top: "#e8e6e0", solid: false,
      paint: (ctx) => { ft(ctx, 1.48, 0.42, 1.82, 0.68, 1.58, "#ffffff"); } },
    // the ATM on the left wall: a lit header, the screen, keys and a card slot
    { x: 0.25, y: 4.0, w: 0.55, d: 0.9, h: 1.85, top: "#3b4552", side: "#2c343e", front: "#222931", use: "atm", label: "ATM", stand: [1.4, 4.45],
      paint: (ctx) => {
        fx(ctx, 0.8, 4.0, 4.9, 1.6, 1.85, "#2f7fd0");
        fx(ctx, 0.8, 4.12, 4.78, 1.08, 1.5, "#0f2233");
        fx(ctx, 0.8, 4.17, 4.73, 1.12, 1.46, "#58c4ff");
        fx(ctx, 0.8, 4.22, 4.6, 1.33, 1.4, "#c8ecff");
        fx(ctx, 0.8, 4.22, 4.5, 1.2, 1.25, "#9fdcff");
        for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) fx(ctx, 0.81, 4.2 + c * 0.13, 4.3 + c * 0.13, 0.78 + r * 0.08, 0.84 + r * 0.08, "#9aa4ae");
        fx(ctx, 0.81, 4.62, 4.78, 0.9, 0.94, "#0b0d10");
        fx(ctx, 0.81, 4.15, 4.8, 0.55, 0.6, "#0b0d10");
      } },
    // the loans desk: a top, a modesty panel, a screen, a keyboard, papers, a lamp and a name plate
    { x: 7.6, y: 5.6, w: 1.9, d: 0.8, h: 0.72, top: shade(wood, -0.1), side: dark, front: shade(dark, -0.2), use: "loans", label: "Loans & credit", stand: [8.85, 7.15],
      paint: (ctx) => { fy(ctx, 6.4, 7.75, 9.35, 0.12, 0.6, shade(dark, 0.1)); } },
    { x: 7.55, y: 5.55, w: 2.0, d: 0.9, h: 0.06, z: 0.72, top: "#8f6440", side: "#6f4b2f", front: "#5e3f27", solid: false },
    { x: 8.3, y: 5.7, w: 0.6, d: 0.08, h: 0.4, z: 0.86, top: "#2b2f36", side: "#22252b", front: "#1a1c21", solid: false },
    { x: 8.52, y: 5.78, w: 0.16, d: 0.1, h: 0.08, z: 0.78, top: "#2b2f36", solid: false },
    { x: 8.25, y: 5.95, w: 0.6, d: 0.2, h: 0.03, z: 0.78, top: "#3a3e45", solid: false },
    { x: 7.75, y: 5.85, w: 0.4, d: 0.5, h: 0.02, z: 0.78, top: "#f6f4ee", solid: false,
      paint: (ctx) => { for (let k = 0; k < 4; k++) line(ctx, [P(7.8, 5.95 + k * 0.08, 0.81), P(8.08, 5.95 + k * 0.08, 0.81)], "#aab", 0.6); } },
    { x: 9.1, y: 5.7, w: 0.2, d: 0.2, h: 0.5, z: 0.78, top: gold, bare: true, solid: false,
      paint: (ctx) => {
        cyl(ctx, 9.2, 5.8, 0.08, 0.78, 0.81, "#2b2b2b");
        line(ctx, [P(9.2, 5.8, 0.81), P(9.2, 5.8, 1.15), P(9.05, 5.95, 1.25)], "#2b2b2b", 2);
        cyl(ctx, 9.05, 5.95, 0.1, 1.12, 1.24, "#2f6b4a");
      } },
    { x: 8.95, y: 6.22, w: 0.4, d: 0.1, h: 0.08, z: 0.78, top: gold, side: navy, front: navy, solid: false },
    ...chair(8.3, 4.75, "#2f3a4f", true),
    ...chair(7.75, 6.8, "#7a2f35", false),
    // the queue: brass posts with a rope that sags between them
    ...[3.2, 5.6, 8.0].map((x): Thing => ({ x, y: 3.7, w: 0.14, d: 0.14, h: 0.9, top: gold, bare: true,
      paint: (ctx) => { disc(ctx, x + 0.07, 3.77, 0, 0.16, "#8a7030"); cyl(ctx, x + 0.07, 3.77, 0.045, 0, 0.88, gold); disc(ctx, x + 0.07, 3.77, 0.92, 0.07, "#e8cf7a"); } })),
    { x: 3.3, y: 3.74, w: 4.8, d: 0.06, h: 0.06, z: 0.78, top: "#8c1f2a", bare: true, solid: false,
      paint: (ctx) => {
        for (const [a, b] of [[3.27, 5.67], [5.67, 8.07]] as Array<[number, number]>) {
          const [x0, y0] = P(a, 3.77, 0.82), [x1, y1] = P(b, 3.77, 0.82), [mx, my] = P((a + b) / 2, 3.77, 0.55);
          ctx.beginPath(); ctx.moveTo(x0, y0); ctx.quadraticCurveTo(mx, my, x1, y1);
          ctx.strokeStyle = "#8c1f2a"; ctx.lineWidth = 3.2 * unit(); ctx.stroke();
        }
      } },
    // a bench by the left wall, a water cooler, a leaflet stand, a bin
    { x: 0.55, y: 6.3, w: 0.65, d: 1.8, h: 0.1, z: 0.36, top: "#6b4a30", side: "#5a3d27", front: "#4a3220", use: "rest", label: "Bench", stand: [1.6, 7.2] },
    ...[[0.62, 6.38], [1.08, 6.38], [0.62, 7.98], [1.08, 7.98]].map(([x, y]): Thing => ({ x: x!, y: y!, w: 0.06, d: 0.06, h: 0.36, top: "#333", solid: false })),
    { x: 0.5, y: 6.3, w: 0.1, d: 1.8, h: 0.5, z: 0.46, top: "#6b4a30", side: "#5a3d27", front: "#4a3220", solid: false },
    { x: 0.35, y: 5.2, w: 0.45, d: 0.45, h: 0.95, top: "#e8e8e4", side: "#d4d4cf", front: "#c4c4bf", use: "water", label: "Water cooler", stand: [1.3, 5.45],
      paint: (ctx) => { cyl(ctx, 0.575, 5.425, 0.17, 0.95, 1.4, "#8fd0f0"); fx(ctx, 0.8, 5.3, 5.38, 0.62, 0.7, "#3a8fd0"); fx(ctx, 0.8, 5.47, 5.55, 0.62, 0.7, "#d04a3a"); } },
    { x: 10.2, y: 4.4, w: 0.5, d: 0.7, h: 1.4, top: "#3b3f46", use: "leaflets", label: "Leaflets", stand: [9.7, 5.5],
      paint: (ctx) => {
        const cols = ["#d9a441", "#4a8fd0", "#58a86a", "#c85a5a"];
        for (let r = 0; r < 2; r++) for (let c = 0; c < 2; c++) fy(ctx, 5.1, 10.24 + c * 0.22, 10.42 + c * 0.22, 0.75 + r * 0.32, 1.0 + r * 0.32, cols[r * 2 + c]!);
      } },
    { x: 9.65, y: 6.55, w: 0.3, d: 0.3, h: 0.45, top: "#555", bare: true,
      paint: (ctx) => { cyl(ctx, 9.8, 6.7, 0.14, 0, 0.42, "#6d7378"); disc(ctx, 9.8, 6.7, 0.42, 0.11, "#2a2c30"); } },
    plant(1.0, 2.9, 3), plant(10.4, 3.2, 7), plant(0.8, 8.6, 11), plant(10.4, 8.4, 5),
  ];
  return {
    name, kind: "bank", w: 11, d: 9, wallH: 3,
    floor: ["#e8e2d6", "#d3cbba"], wall: "#ece5d5", wallLow: "#6e4d33", trim: gold,
    things,
    staff: [
      { x: 3.1, y: 1.05, look: pick(1), name: "Maya", role: "Teller", badge: "teller", stand: [3.1, 3.0] },
      { x: 5.5, y: 1.05, look: pick(0), name: "Theo", role: "Teller", badge: "teller", stand: [5.5, 3.0] },
      { x: 7.9, y: 1.05, look: pick(1), name: "Priya", role: "Teller", badge: "teller", stand: [7.9, 3.0] },
      { x: 8.55, y: 5.18, look: pick(1), name: "Ruth", role: "Banker", badge: "banker", badgeCol: "#a8862c", stand: [8.85, 7.15] },
      { x: 6.9, y: 8.35, look: pick(0), name: "Dez", role: "Security", badge: "security", badgeCol: "#333" },
    ],
    visitors: [
      { look: pick(0), name: "Marcus", stops: [[7.9, 3.05], [1.4, 4.45], [1.55, 7.2]], wait: [4, 8] },
      { look: pick(1), name: "Lena", stops: [[1.55, 6.9], [5.6, 3.1], [9.9, 5.6]], wait: [5, 9] },
    ],
    door: [5.5, 9],
    floorArt: (ctx) => {
      // a long rug from the door to the counter: navy with a gold border
      ft(ctx, 4.55, 4.0, 6.45, 8.05, 0, "#6b2230");
      ft(ctx, 4.65, 4.1, 6.35, 7.95, 0, gold);
      ft(ctx, 4.72, 4.17, 6.28, 7.88, 0, "#7d2a38");
      for (let k = 0; k < 4; k++) ft(ctx, 5.35, 4.6 + k * 0.85, 5.65, 4.9 + k * 0.85, 0, "rgba(201,168,74,.55)");
      // a pool of light by the loans desk
      for (const [x, y] of [[8.55, 6.0] as [number, number]]) {
        const [sx, sy] = P(x, y);
        const g = ctx.createRadialGradient(sx, sy, 0, sx, sy, TW * 1.1);
        g.addColorStop(0, "rgba(255,236,190,.22)"); g.addColorStop(1, "rgba(255,236,190,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(sx, sy, TW * 1.1, TH * 1.1, 0, 0, Math.PI * 2); ctx.fill();
      }
    },
    walls: (ctx) => {
      // the name, lit by two little spotlights
      wallRect(ctx, "back", 3.2, 2.0, 4.6, 0.72, navy, gold);
      wallText(ctx, "back", 5.5, 2.36, name.toUpperCase(), 0.36, "#ecdca8");
      for (const u of [3.9, 7.1]) onWall(ctx, "back", () => {
        ctx.fillStyle = "#2b2b2b"; ctx.fillRect(u - 0.06, 2.78, 0.12, 0.1);
        const g = ctx.createLinearGradient(0, 2.78, 0, 2.2);
        g.addColorStop(0, "rgba(255,240,200,.35)"); g.addColorStop(1, "rgba(255,240,200,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(u - 0.05, 2.78); ctx.lineTo(u + 0.05, 2.78); ctx.lineTo(u + 0.5, 2.1); ctx.lineTo(u - 0.5, 2.1); ctx.fill();
      });
      // the vault door: steel, bolts round the rim, a wheel and hinges
      onWall(ctx, "back", () => {
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.95, 0, Math.PI * 2); ctx.fillStyle = "#5d656e"; ctx.fill();
        const g = ctx.createRadialGradient(9.8, 1.5, 0.1, 10, 1.25, 0.85);
        g.addColorStop(0, "#c3cad1"); g.addColorStop(1, "#8a939c");
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.84, 0, Math.PI * 2); ctx.fillStyle = g; ctx.fill();
        for (let a = 0; a < 12; a++) { ctx.beginPath(); ctx.arc(10 + Math.cos(a / 12 * Math.PI * 2) * 0.72, 1.25 + Math.sin(a / 12 * Math.PI * 2) * 0.72, 0.045, 0, Math.PI * 2); ctx.fillStyle = "#6d7680"; ctx.fill(); }
        ctx.lineWidth = 0.06; ctx.strokeStyle = "#4d545c";
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.32, 0, Math.PI * 2); ctx.stroke();
        for (let a = 0; a < 3; a++) { const r = a / 3 * Math.PI; ctx.beginPath(); ctx.moveTo(10 + Math.cos(r) * 0.45, 1.25 + Math.sin(r) * 0.45); ctx.lineTo(10 - Math.cos(r) * 0.45, 1.25 - Math.sin(r) * 0.45); ctx.stroke(); }
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.1, 0, Math.PI * 2); ctx.fillStyle = "#3d434a"; ctx.fill();
        ctx.fillStyle = "#4d545c"; ctx.fillRect(9.0, 0.85, 0.16, 0.2); ctx.fillRect(9.0, 1.45, 0.16, 0.2);
      });
      // the rates board and opening hours
      wallRect(ctx, "back", 0.4, 1.45, 1.6, 1.05, "#1d2430", gold);
      wallText(ctx, "back", 1.2, 2.32, "TODAY'S RATES", 0.13, gold, "system-ui, sans-serif");
      for (let k = 0; k < 4; k++) { wallRect(ctx, "back", 0.55, 1.6 + k * 0.17, 0.75, 0.06, "rgba(230,230,230,.7)"); wallRect(ctx, "back", 1.55, 1.6 + k * 0.17, 0.3, 0.06, "#6fd38a"); }
      // a clock above the counter, framed pictures and tall windows on the left wall
      onWall(ctx, "back", () => {
        ctx.beginPath(); ctx.arc(9.0, 2.45, 0.28, 0, Math.PI * 2); ctx.fillStyle = "#f7f3ea"; ctx.fill();
        ctx.lineWidth = 0.05; ctx.strokeStyle = gold; ctx.stroke();
        const t = new Date(), hr = (t.getHours() % 12 + t.getMinutes() / 60) / 12 * Math.PI * 2, mn = t.getMinutes() / 60 * Math.PI * 2;
        ctx.strokeStyle = "#222"; ctx.lineWidth = 0.035;
        ctx.beginPath(); ctx.moveTo(9, 2.45); ctx.lineTo(9 + Math.sin(hr) * 0.14, 2.45 + Math.cos(hr) * 0.14); ctx.moveTo(9, 2.45); ctx.lineTo(9 + Math.sin(mn) * 0.21, 2.45 + Math.cos(mn) * 0.21); ctx.stroke();
      });
      wallWindow(ctx, "left", 2.0, 1.2, 1.4, 1.5);
      wallWindow(ctx, "left", 6.4, 1.2, 1.4, 1.5);
      // a painting between the windows: hills and a sun, in a gold frame
      onWall(ctx, "left", () => {
        ctx.fillStyle = gold; ctx.fillRect(4.15, 1.4, 1.5, 1.05);
        ctx.fillStyle = "#e9d9b0"; ctx.fillRect(4.22, 1.47, 1.36, 0.91);
        ctx.fillStyle = "#7aa36a"; ctx.beginPath(); ctx.moveTo(4.22, 1.47); ctx.quadraticCurveTo(4.7, 2.0, 5.1, 1.75); ctx.quadraticCurveTo(5.4, 1.6, 5.58, 1.9); ctx.lineTo(5.58, 1.47); ctx.fill();
        ctx.fillStyle = "#4f7a52"; ctx.beginPath(); ctx.moveTo(4.22, 1.47); ctx.quadraticCurveTo(4.9, 1.75, 5.58, 1.55); ctx.lineTo(5.58, 1.47); ctx.fill();
        ctx.beginPath(); ctx.arc(5.25, 2.12, 0.11, 0, Math.PI * 2); ctx.fillStyle = "#e8a24a"; ctx.fill();
      });
      // a security camera high in the corner
      onWall(ctx, "back", () => { ctx.fillStyle = "#e8e6e0"; ctx.fillRect(0.15, 2.6, 0.32, 0.14); ctx.fillStyle = "#222"; ctx.fillRect(0.42, 2.62, 0.06, 0.1); ctx.fillStyle = "#e33"; ctx.fillRect(0.2, 2.66, 0.03, 0.03); });
    },
  };
}
// A font size that follows the zoom, rounded to half a pixel: a zoom back and forth reuses the sizes the canvas has
// already laid glyphs out at, instead of a new size every frame of it (invisible at a quarter of a pixel).
export const fpx = (v: number): number => Math.round(v * 2) / 2;
