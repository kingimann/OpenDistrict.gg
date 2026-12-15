// Inside a place, in 2.5D: an isometric room drawn on a canvas (floor, two back walls, furniture as solid boxes), the
// player's own character walking where they tap (around the furniture), staff behind the counters, and things to use
// (a counter, an ATM, a desk) that the character walks up to first. The rooms are drawn here, from shapes: no pictures
// of real places. What happens at each thing is the caller's (onUse): the server decides everything, as before.
import { sprites, type KianLook, type Sprites } from "./kian.js";
import { figure, type Who } from "./figures.js";

// ---- a room: its size in floor tiles, what stands in it, who works there, and what can be used
export interface Thing {
  x: number; y: number; w: number; d: number; h: number; z?: number;   // a box on the floor, in tiles (h: up)
  top: string; side?: string; front?: string;                          // its colours (side and front default to darker top)
  glass?: boolean;                                                     // see-through (a counter screen)
  solid?: boolean;                                                     // in the way of walking (default true)
  use?: string;                                                        // tap it to use it: the code given to onUse
  label?: string;                                                      // shown over it when it can be used
  stand?: [number, number];                                            // where the character stands to use it
  paint?: (ctx: CanvasRenderingContext2D, r: Room) => void;           // extra drawing on top of the box
}
export interface Staff { x: number; y: number; who: Who; label?: string }
export interface Room {
  name: string; kind: string; w: number; d: number; wallH: number;
  floor: [string, string]; wall: string; wallLow: string; trim: string;
  things: Thing[]; staff: Staff[];
  door: [number, number];                                              // the entrance, on the front edge
  walls?: (ctx: CanvasRenderingContext2D, r: Room) => void;           // signs, windows: drawn on the back walls
}

// ---- projection: floor tile (x, y) at height z to the screen
let TW = 64, TH = 32, ZH = 34, OX = 0, OY = 0;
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
function poly(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
}
export function box(ctx: CanvasRenderingContext2D, t: Thing): Path2D {
  const z0 = t.z ?? 0, z1 = z0 + t.h, x1 = t.x + t.w, y1 = t.y + t.d;
  const top = t.top, side = t.side ?? shade(top, -0.22), front = t.front ?? shade(top, -0.38);
  ctx.save();
  if (t.glass) ctx.globalAlpha = 0.32;
  // the face toward the viewer on the right (x = x1) and on the left (y = y1), then the top
  poly(ctx, [P(x1, t.y, z0), P(x1, y1, z0), P(x1, y1, z1), P(x1, t.y, z1)]);
  ctx.fillStyle = front; ctx.fill();
  poly(ctx, [P(t.x, y1, z0), P(x1, y1, z0), P(x1, y1, z1), P(t.x, y1, z1)]);
  ctx.fillStyle = side; ctx.fill();
  poly(ctx, [P(t.x, t.y, z1), P(x1, t.y, z1), P(x1, y1, z1), P(t.x, y1, z1)]);
  ctx.fillStyle = top; ctx.fill();
  ctx.strokeStyle = t.glass ? "rgba(255,255,255,.9)" : "rgba(0,0,0,.18)";
  ctx.lineWidth = 1;
  ctx.stroke();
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

// ---- the scene
export interface Scene { close(): void; say(text: string): void; where(): { x: number; y: number; walking: boolean } }
export interface SceneHooks {
  look: KianLook;
  onUse(code: string, thing: Thing): void;
  onLeave(): void;
}
function svgImage(svg: string): HTMLImageElement {
  const im = new Image();
  im.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  return im;
}

export function openScene(host: HTMLElement, room: Room, hooks: SceneHooks): Scene {
  const cv = document.createElement("canvas");
  cv.className = "in-canvas";
  host.appendChild(cv);
  const ctx = cv.getContext("2d")!;
  const grid = blocked(room);
  let spr: Sprites | null = null;
  void sprites(hooks.look, 220).then((s) => { spr = s; }).catch(() => undefined);
  const staffArt = room.staff.map((s) => svgImage(figure({ ...s.who, pose: "idle" }, 220).svg));
  const me = { x: room.door[0], y: room.door[1] - 0.7, side: 0, path: [] as Array<[number, number]>, goal: null as Thing | null, walked: 0 };
  let hover: Thing | null = null, bubble = "", bubbleAt = 0, raf = 0, last = performance.now(), dpr = 1, alive = true;
  let hulls: Array<{ t: Thing; p: Path2D }> = [];
  let narrow = false, roomOX = 0, viewW = 0, camX = 0;

  function fit(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = host.clientWidth, H = host.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    // the room's diamond plus its walls, fitted with a margin
    const spanX = (room.w + room.d) / 2, spanY = (room.w + room.d) / 4 + room.wallH * 34 / 64;
    // a narrow (phone) screen: closer, and the camera follows the character from side to side
    narrow = W / H < 0.8;
    const s = (narrow ? Math.min((W * 1.6) / spanX, (H * 0.62) / spanY) : Math.min((W * 0.94) / spanX, (H * 0.86) / spanY)) / 64;
    TW = 64 * s; TH = 32 * s; ZH = 34 * s;
    OX = W / 2 + (room.d - room.w) * TW / 4;
    roomOX = OX; viewW = W;
    OY = (H - (room.w + room.d) * TH / 2 + room.wallH * ZH) / 2 + H * 0.02;
  }
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(host);

  function walkTo(p: [number, number], goal: Thing | null): void {
    const path = findPath(room, grid, [me.x, me.y], p);
    if (!path) return;
    me.path = path;
    me.goal = goal;
  }
  function thingAt(sx: number, sy: number): Thing | null {
    for (let i = hulls.length - 1; i >= 0; i--) {
      const h = hulls[i]!;
      if (h.t.use && ctx.isPointInPath(h.p, sx * dpr, sy * dpr)) return h.t;
    }
    return null;
  }
  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect(), sx = e.clientX - r.left, sy = e.clientY - r.top;
    const t = thingAt(sx, sy);
    if (t) {
      walkTo(t.stand ?? [t.x + t.w / 2, t.y + t.d + 0.6], t);
      return;
    }
    const [x, y] = unP(sx, sy);
    if (y > room.d + 0.3 && Math.abs(x - room.door[0]) < 1.2) { walkTo([room.door[0], room.d - 0.3], null); me.goal = { use: "leave" } as Thing; return; }
    if (x < 0 || y < 0 || x > room.w || y > room.d) return;
    walkTo([x, y], null);
  });
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect();
    hover = thingAt(e.clientX - r.left, e.clientY - r.top);
    cv.style.cursor = hover ? "pointer" : "default";
  });

  function step(dt: number): void {
    const speed = 2.8;   // tiles a second
    let left = speed * dt;
    while (left > 0 && me.path.length) {
      const [tx, ty] = me.path[0]!;
      const dx = tx - me.x, dy = ty - me.y, d = Math.hypot(dx, dy);
      const sxd = (dx - dy);   // the screen's left and right
      if (Math.abs(sxd) > 0.01) me.side = sxd > 0 ? 0 : 1;
      if (d <= left) { me.x = tx; me.y = ty; me.path.shift(); left -= d; } else { me.x += dx / d * left; me.y += dy / d * left; left = 0; }
      me.walked += speed * dt;
    }
    if (!me.path.length && me.goal) {
      const g = me.goal;
      me.goal = null;
      if (g.use === "leave") { hooks.onLeave(); return; }
      if (g.use) {
        const cx = g.x + g.w / 2, cy = g.y + g.d / 2;
        if (Math.abs((cx - cy) - (me.x - me.y)) > 0.05) me.side = (cx - cy) > (me.x - me.y) ? 0 : 1;
        hooks.onUse(g.use, g);
      }
    }
  }

  function drawRoom(): void {
    const W = cv.width / dpr, H = cv.height / dpr;
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, "#14171d"); bg.addColorStop(1, "#0b0d11");
    ctx.fillStyle = bg; ctx.fillRect(0, 0, W, H);
    // floor slab edge (the cut-away front), then the tiles
    const e = 0.35;
    poly(ctx, [P(room.w, 0, 0), P(room.w, room.d, 0), P(room.w, room.d, -e), P(room.w, 0, -e)]);
    ctx.fillStyle = "#2a2622"; ctx.fill();
    poly(ctx, [P(0, room.d, 0), P(room.w, room.d, 0), P(room.w, room.d, -e), P(0, room.d, -e)]);
    ctx.fillStyle = "#38322c"; ctx.fill();
    for (let j = 0; j < room.d; j++) for (let i = 0; i < room.w; i++) {
      poly(ctx, [P(i, j), P(i + 1, j), P(i + 1, j + 1), P(i, j + 1)]);
      ctx.fillStyle = room.floor[(i + j) & 1]!; ctx.fill();
    }
    // the door mat
    const [dx] = room.door;
    poly(ctx, [P(dx - 0.9, room.d - 0.9), P(dx + 0.9, room.d - 0.9), P(dx + 0.9, room.d), P(dx - 0.9, room.d)]);
    ctx.fillStyle = "#5a2f2a"; ctx.fill();
    // walls: the left one (x = 0) and the back one (y = 0), with a darker lower band and a trim
    const wallFace = (pts: Array<[number, number]>, col: string): void => { poly(ctx, pts); ctx.fillStyle = col; ctx.fill(); };
    wallFace([P(0, 0, 0), P(0, room.d, 0), P(0, room.d, room.wallH), P(0, 0, room.wallH)], shade(room.wall, -0.1));
    wallFace([P(0, 0, 0), P(0, room.d, 0), P(0, room.d, 1), P(0, 0, 1)], shade(room.wallLow, -0.1));
    wallFace([P(0, 0, 0), P(room.w, 0, 0), P(room.w, 0, room.wallH), P(0, 0, room.wallH)], room.wall);
    wallFace([P(0, 0, 0), P(room.w, 0, 0), P(room.w, 0, 1), P(0, 0, 1)], room.wallLow);
    ctx.strokeStyle = room.trim; ctx.lineWidth = Math.max(1.5, TH / 12);
    ctx.beginPath(); ctx.moveTo(...P(0, room.d, 1)); ctx.lineTo(...P(0, 0, 1)); ctx.lineTo(...P(room.w, 0, 1)); ctx.stroke();
    // the walls' tops (thickness)
    const t = 0.25;
    wallFace([P(-t, -t, room.wallH), P(room.w, -t, room.wallH), P(room.w, 0, room.wallH), P(0, 0, room.wallH), P(0, room.d, room.wallH), P(-t, room.d, room.wallH)], "#d9d2c4");
    room.walls?.(ctx, room);
    // a soft light from above
    const [cx, cy] = P(room.w / 2, room.d / 2);
    const light = ctx.createRadialGradient(cx, cy - TH * 2, TH, cx, cy, TW * (room.w + room.d) / 3);
    light.addColorStop(0, "rgba(255,240,210,.10)"); light.addColorStop(1, "rgba(0,0,0,.22)");
    ctx.fillStyle = light;
    poly(ctx, [P(0, 0), P(room.w, 0), P(room.w, room.d), P(0, room.d)]); ctx.fill();
  }

  type Item = { x: number; y: number; w: number; d: number; draw: () => void };
  function drawPerson(x: number, y: number, img: CanvasImageSource | null, iw: number, ih: number, label?: string, k = 1): void {
    const [sx, sy] = P(x, y);
    ctx.fillStyle = "rgba(0,0,0,.28)";
    ctx.beginPath(); ctx.ellipse(sx, sy, TW * 0.24, TH * 0.24, 0, 0, Math.PI * 2); ctx.fill();
    const h = ZH * 1.95 * k, w = h * iw / ih;
    if (img) ctx.drawImage(img, sx - w / 2, sy - h + TH * 0.06, w, h);
    if (label) tag(sx, sy - h - 6, label, "#c9a84a");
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
    step(dt);
    if (narrow) {   // keep the character near the middle, without showing much past the room's ends
      const want = -(me.x - me.y) * TW / 2, half = (room.w + room.d) * TW / 4 - viewW / 2 + TW * 0.4;
      const lo = -half - (room.d - room.w) * TW / 4, hi = half - (room.d - room.w) * TW / 4;
      camX += (Math.max(lo, Math.min(hi, want)) - camX) * Math.min(1, dt * 4);
      OX = roomOX + camX;
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawRoom();
    // everything that stands, in drawing order: a box is behind another when it ends before the other begins
    const items: Item[] = [];
    const nh: Array<{ t: Thing; p: Path2D }> = [];
    for (const t of room.things) items.push({ x: t.x, y: t.y, w: t.w, d: t.d, draw: () => {
      const p = box(ctx, t); t.paint?.(ctx, room);
      nh.push({ t, p });
      if (t.use && (hover === t || (!me.path.length && Math.hypot((t.stand?.[0] ?? 0) - me.x, (t.stand?.[1] ?? 0) - me.y) < 0.5))) {
        const [lx, ly] = P(t.x + t.w / 2, t.y + t.d / 2, (t.z ?? 0) + t.h);
        tag(lx, ly - 10, t.label ?? t.use, "#c9a84a");
      }
    } });
    room.staff.forEach((s, i) => items.push({ x: s.x - 0.2, y: s.y - 0.2, w: 0.4, d: 0.4, draw: () => {
      const im = staffArt[i]!;
      drawPerson(s.x, s.y, im.complete ? im : null, 120, 234, undefined, 1.22);
    } }));
    items.push({ x: me.x - 0.2, y: me.y - 0.2, w: 0.4, d: 0.4, draw: () => {
      let img: CanvasImageSource | null = null, iw = 1, ih = 1;
      if (spr) {
        const set = me.path.length ? spr.walk[me.side]! : spr.idle[me.side]!;
        const f = me.path.length ? Math.floor(me.walked / 0.16) % set.length : Math.floor(now / 1000 * spr.idleFps) % set.length;
        img = set[f] ?? spr.still[me.side]!;
        iw = spr.w; ih = spr.h;
      }
      drawPerson(me.x, me.y, img, iw, ih);
    } });
    const behind = (a: Item, b: Item): boolean => a.x + a.w <= b.x + 1e-6 || a.y + a.d <= b.y + 1e-6;
    // a simple ordering: by front corner, then fixed where one is plainly behind another
    items.sort((a, b) => (a.x + a.w / 2 + a.y + a.d / 2) - (b.x + b.w / 2 + b.y + b.d / 2));
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
      if (behind(items[j]!, items[i]!) && !behind(items[i]!, items[j]!)) { const t = items[j]!; items.splice(j, 1); items.splice(i, 0, t); }
    }
    for (const it of items) it.draw();
    hulls = nh;
    // the place's name and a speech line
    if (bubble && now - bubbleAt < 4000) {
      const [bx, by] = P(me.x, me.y, 2.75);
      tag(bx, by, bubble, "#7fb2ff");
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  return {
    close(): void { alive = false; cancelAnimationFrame(raf); ro.disconnect(); cv.remove(); },
    say(text: string): void { bubble = text; bubbleAt = performance.now(); },
    where: () => ({ x: me.x, y: me.y, walking: me.path.length > 0 }),
  };
}

// ---- the rooms: one per kind, the same shapes everywhere (only the name on the wall changes)
function wallText(ctx: CanvasRenderingContext2D, wall: "back" | "left", u: number, v: number, text: string, size: number, col: string): void {
  onWall(ctx, wall, () => {
    ctx.save();
    ctx.translate(u, v);
    ctx.scale(1, -1);
    ctx.font = `700 ${size}px Georgia, serif`;
    ctx.scale(1, 1);
    ctx.fillStyle = col; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.scale(0.42 / size, 0.42 / size);
    ctx.fillText(text, 0, 0);
    ctx.restore();
  });
}
function wallRect(ctx: CanvasRenderingContext2D, wall: "back" | "left", u: number, v: number, w: number, h: number, col: string, stroke?: string): void {
  onWall(ctx, wall, () => {
    ctx.fillStyle = col; ctx.fillRect(u, v, w, h);
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 0.04; ctx.strokeRect(u, v, w, h); }
  });
}

export function bankRoom(name: string): Room {
  const wood = "#7a5234", marble = "#d8d2c6";
  const plant = (x: number, y: number): Thing[] => [
    { x, y, w: 0.5, d: 0.5, h: 0.45, top: "#8a6a4a", solid: true },
    { x: x + 0.05, y: y + 0.05, w: 0.4, d: 0.4, h: 0.55, z: 0.45, top: "#3f7a45", side: "#2f6236", front: "#25502b", solid: false },
  ];
  const things: Thing[] = [
    // the counter, in three windows, with glass above
    ...[2, 4.4, 6.8].flatMap((x, i): Thing[] => [
      { x, y: 1.7, w: 2.2, d: 0.7, h: 1.05, top: marble, side: wood, front: shade(wood, -0.25), use: "teller", label: `Window ${i + 1}`, stand: [x + 1.1, 3.0] },
      { x: x + 0.1, y: 1.85, w: 2.0, d: 0.08, h: 0.9, z: 1.05, top: "#bfe3f5", glass: true, solid: false },
    ]),
    // the vault door's frame behind the counter, and a filing cabinet
    { x: 0.4, y: 0.3, w: 0.8, d: 0.5, h: 1.3, top: "#8f969e" },
    // the ATM on the left wall
    { x: 0.25, y: 4.0, w: 0.55, d: 0.9, h: 1.75, top: "#3b4552", side: "#2c343e", front: "#222931", use: "atm", label: "ATM", stand: [1.4, 4.45],
      paint: (ctx) => { poly(ctx, [P(0.8, 4.12, 1.15), P(0.8, 4.78, 1.15), P(0.8, 4.78, 1.55), P(0.8, 4.12, 1.55)]); ctx.fillStyle = "#58c4ff"; ctx.fill(); } },
    // the loans desk, a chair for the banker and one for the customer
    { x: 7.6, y: 5.6, w: 1.9, d: 0.8, h: 0.78, top: "#8a603d", use: "loans", label: "Loans & savings", stand: [8.55, 7.1] },
    { x: 8.25, y: 4.45, w: 0.6, d: 0.45, h: 0.5, top: "#2f3a4f" },
    { x: 8.25, y: 4.45, w: 0.6, d: 0.1, h: 0.7, z: 0.5, top: "#2f3a4f", solid: false },
    // the queue: posts with a rope
    ...[3.2, 5.6, 8.0].map((x): Thing => ({ x, y: 3.7, w: 0.14, d: 0.14, h: 0.9, top: "#c9a84a", side: "#a8893a", front: "#8a7030" })),
    { x: 3.3, y: 3.74, w: 4.8, d: 0.06, h: 0.06, z: 0.78, top: "#8c1f2a", solid: false },
    // a bench by the left wall, plants in the corners
    { x: 0.5, y: 6.4, w: 0.7, d: 1.8, h: 0.42, top: "#6b4a30" },
    ...plant(1.5, 0.35), ...plant(10.2, 2.6), ...plant(0.45, 8.4),
  ];
  return {
    name, kind: "bank", w: 11, d: 9, wallH: 3,
    floor: ["#e6e0d3", "#cfc7b6"], wall: "#e9e2d2", wallLow: "#6e4d33", trim: "#c9a84a",
    things,
    staff: [
      { x: 3.1, y: 1.05, who: { id: "teller-1", role: "staff", mood: "happy", job: "office", top: "#2c4a6e" } },
      { x: 7.9, y: 1.05, who: { id: "teller-2", role: "staff", mood: "busy", job: "office", top: "#2c4a6e" } },
      { x: 8.55, y: 5.15, who: { id: "banker", role: "staff", mood: "happy", job: "office", top: "#3b3b44" } },
    ],
    door: [5.5, 9],
    walls: (ctx) => {
      wallRect(ctx, "back", 3.2, 2.0, 4.6, 0.75, "#24324a", "#c9a84a");
      wallText(ctx, "back", 5.5, 2.38, name.toUpperCase(), 22, "#e8d9a8");
      // the vault door: a round steel door on the back wall
      onWall(ctx, "back", () => {
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.85, 0, Math.PI * 2); ctx.fillStyle = "#9aa3ac"; ctx.fill();
        ctx.lineWidth = 0.06; ctx.strokeStyle = "#5d656e"; ctx.stroke();
        ctx.beginPath(); ctx.arc(10.0, 1.25, 0.25, 0, Math.PI * 2); ctx.fillStyle = "#6d7680"; ctx.fill();
        for (let a = 0; a < 6; a++) { ctx.beginPath(); ctx.moveTo(10, 1.25); ctx.lineTo(10 + Math.cos(a) * 0.55, 1.25 + Math.sin(a) * 0.55); ctx.stroke(); }
      });
      // tall windows on the left wall, a clock on the back wall
      for (const u of [2.2, 6.6]) wallRect(ctx, "left", u, 1.25, 1.3, 1.45, "#9cc6e0", "#f4efe4");
      onWall(ctx, "back", () => {
        ctx.beginPath(); ctx.arc(1.2, 2.3, 0.3, 0, Math.PI * 2); ctx.fillStyle = "#f7f3ea"; ctx.fill();
        ctx.lineWidth = 0.05; ctx.strokeStyle = "#333"; ctx.stroke();
        ctx.beginPath(); ctx.moveTo(1.2, 2.3); ctx.lineTo(1.2, 2.5); ctx.moveTo(1.2, 2.3); ctx.lineTo(1.35, 2.3); ctx.stroke();
      });
    },
  };
}
