// The people in vehicles (the OpenDistrict Garage pack: client/art/outfit8/rides.js, DistrictRides): the player at the
// wheel of the white sedan (getting in by the south-west door and out again, steering, the seat belt) or on a bicycle
// (pedalling from the distance ridden), and the drivers and cyclists in the street's traffic, all drawn by the same
// live wardrobe rig as everyone on foot, in what they wear. There is no baked rider art: when the rig cannot load,
// the walk draws the vehicle empty and the character beside it (walkgame.ts).
//
// Both scripts and the decoded pictures are shared by every trip. A trip waits up to 2.4 s for them before it settles
// on the empty vehicles for the rest of that trip (a slow download cannot change actors halfway through getting in);
// the next trip tries again. A draw that fails or throws also drops that trip back to the empty vehicles.
import { loadWardrobe } from "./npclooks.js";

type Canvas = CanvasRenderingContext2D;
export type RideLook = Readonly<Record<string, number>>;
export type TwoWheeler = "bicycle" | "motorbike" | "scooter";
export interface LiveRides {
  ready: Promise<void>;
  drawBike(c: Canvas, look: RideLook, row: number, x: number, y: number, scale: number, turns: number, model?: TwoWheeler): boolean;
  drawEnter(c: Canvas, look: RideLook, frame: number, x: number, y: number, scale: number): boolean;
  drawSedan(c: Canvas, look: RideLook, row: number, x: number, y: number, scale: number, time: number, moving: boolean): boolean;
}
// One trip's rider: false from a draw means "not drawn" (the host draws the empty vehicle then).
export interface Rider {
  drawBike(c: Canvas, row: number, x: number, y: number, k: number, turns: number): boolean;
  drawEnter(c: Canvas, frame: number, x: number, y: number, k: number): boolean;
  drawSedan(c: Canvas, row: number, x: number, y: number, k: number, t: number, moving: boolean): boolean;
}
// The getting-in sequence: 24 frames at 18 a second, the car heading south-west (row 7); played backwards to get out.
export const ENTER_FRAMES = 24, ENTER_FPS = 18;
// The scale rides.js takes for the sedan is the old fleet's (the sedan's south-east view 446 px across); its own
// sheet's view is 454 px across. A car of `len` metres along the street spans its footprint's diamond, (len + 1.8)
// TW / 2 across, as the street's car pictures do.
export const SEDAN_FIT = 446 / 454;
export const carScale = (TW: number, len = 4.2): number => (len + 1.8) * TW / 2 / 446;

const host = globalThis as typeof globalThis & { DistrictRides?: LiveRides };

// The riders are drawn on a scratch canvas kept in main memory (willReadFrequently: painted by the CPU), then copied
// onto the scene in one draw: the rig's many clipped layers are cheap there, and slow on a canvas the GPU paints
// (and very slow where that GPU is emulated). `box` is the area round (x, y) the drawing may cover, in the scene's
// pixels; `draw` paints with the same arguments at its own (x, y).
let scratch: CanvasRenderingContext2D | null = null;
export function offscreen(c: Canvas, x: number, y: number, box: readonly [number, number, number, number], draw: (g: Canvas, x: number, y: number) => boolean): boolean {
  const m = c.getTransform(), d = Math.hypot(m.a, m.b) || 1;
  if (m.b || m.c) return draw(c, x, y);   // (a turned scene: straight on)
  if (!scratch) scratch = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
  const g = scratch;
  if (!g) return draw(c, x, y);
  const w = Math.ceil((box[2] - box[0]) * d), h = Math.ceil((box[3] - box[1]) * d);
  if (w < 1 || h < 1 || w > 4096 || h > 4096) return draw(c, x, y);
  if (g.canvas.width < w || g.canvas.height < h) { g.canvas.width = Math.max(w, g.canvas.width); g.canvas.height = Math.max(h, g.canvas.height); }
  g.setTransform(1, 0, 0, 1, 0, 0);
  g.clearRect(0, 0, w, h);
  g.setTransform(d, 0, 0, d, -box[0] * d, -box[1] * d);
  g.globalAlpha = c.globalAlpha;
  let ok = false;
  try { ok = draw(g, 0, 0); }
  finally { g.globalAlpha = 1; }
  if (!ok) return false;
  c.save();
  c.globalAlpha = 1;
  c.drawImage(g.canvas, 0, 0, w, h, x + box[0], y + box[1], w / d, h / d);
  c.restore();
  return true;
}
// The traffic's riders, drawn once and kept: a passing driver sits still at the wheel (one picture a car and
// direction), a cyclist's pedals take 12 steps a turn (12 pictures); each kept at the scene's size in 3 % steps (made
// again when the zoom moves past one), and let go a second and a half after it was last drawn.
const kept = new Map<string, { c: HTMLCanvasElement; used: number }>();
const STEP = Math.log(1.03);
let swept = 0;
export function keptSprite(c: Canvas, key: string, x: number, y: number, k: number, boxOf: (k: number) => readonly [number, number, number, number],
  draw: (g: Canvas, x: number, y: number, k: number) => boolean): boolean {
  const m = c.getTransform(), d = Math.abs(m.a) || 1, now = performance.now();
  if (m.b || m.c || !(k > 0)) return draw(c, x, y, k);
  if (now - swept > 1000) { swept = now; for (const [id, e] of kept) if (now - e.used > 1500) kept.delete(id); }
  const q = Math.round(Math.log(k * d) / STEP), kq = Math.exp(q * STEP) / d;   // (the scale it is kept at)
  const id = `${key}:${q}:${d}`;
  let e = kept.get(id);
  if (!e) {
    const box = boxOf(kq), w = Math.ceil((box[2] - box[0]) * d), h = Math.ceil((box[3] - box[1]) * d);
    if (w < 1 || h < 1 || w > 4096 || h > 4096) return draw(c, x, y, k);
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const g = cv.getContext("2d", { willReadFrequently: true });
    if (!g) return draw(c, x, y, k);
    g.setTransform(d, 0, 0, d, -box[0] * d, -box[1] * d);
    if (!draw(g, 0, 0, kq)) return false;
    e = { c: cv, used: now };
    kept.set(id, e);
  }
  e.used = now;
  const box = boxOf(kq), f = k / kq;   // (within 1.5 % of the size asked)
  c.drawImage(e.c, x + box[0] * f, y + box[1] * f, e.c.width / d * f, e.c.height / d * f);
  return true;
}
// The areas the renderer's pictures cover round their ground point, for a scale: the sedan's 512 x 448 cell about its
// pivot (256, 270) at k * SEDAN_FIT, with room for the driver getting in; a two-wheeler and its rider.
export const sedanBox = (k: number): [number, number, number, number] => { const s = k * 446 / 454; return [-270 * s, -290 * s, 270 * s, 190 * s]; };
export const bikeBox = (k: number): [number, number, number, number] => { const s = k * 1.035; return [-190 * s, -340 * s, 190 * s, 70 * s]; };
let shared: Promise<LiveRides | null> | undefined;
let live: LiveRides | null = null;

function script(src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = src;
    el.addEventListener("load", () => resolve(), { once: true });
    el.addEventListener("error", () => { el.remove(); reject(new Error(src)); }, { once: true });
    document.head.append(el);
  });
}
async function load(): Promise<LiveRides> {
  if (!host.DistrictRides) {
    // (the wardrobe the scene's people use: loaded once for the page, by npclooks)
    if (!await loadWardrobe()) throw new Error("Missing Wardrobe");
    if (!host.DistrictRides) await script(new URL("art/outfit8/rides.js", document.baseURI).href);
  }
  const api = host.DistrictRides;
  if (!api?.ready || !api.drawBike || !api.drawEnter || !api.drawSedan) throw new Error("Missing DistrictRides");
  await api.ready;
  return api;
}
// Starts loading (once for the page; again after a failure, on the next call).
export function loadRides(): Promise<LiveRides | null> {
  shared ??= load().then((api) => { live = api; return api; }, () => { shared = undefined; return null; });
  return shared;
}
// The renderer once it is in (for the traffic, drawn as it comes), else null.
export const ridesNow = (): LiveRides | null => live;

// The player's rider for one trip: `current` is read at each draw (the same confirmed look as on foot, so a change of
// clothes while riding shows at once). Null when the renderer is not in within 2.4 s, or failed: the empty vehicles.
export async function playerRider(current: () => RideLook): Promise<Rider | null> {
  let timer = 0;
  const budget = new Promise<null>((done) => { timer = window.setTimeout(() => done(null), 2400); });
  const api = await Promise.race([loadRides(), budget]);
  window.clearTimeout(timer);
  if (!api) return null;
  let active = true;
  function paint(c: Canvas, draw: (look: RideLook) => boolean): boolean {
    if (!active) return false;
    c.save();
    try { active = draw(current()); }
    catch { active = false; }
    finally { c.restore(); }
    return active;
  }
  return {
    drawBike: (c, row, x, y, k, turns) => paint(c, (look) => offscreen(c, x, y, bikeBox(k), (g, gx, gy) => api.drawBike(g, look, row, gx, gy, k, turns))),
    // (the fractional frame kept: the renderer places the actor between its key poses)
    drawEnter: (c, frame, x, y, k) => paint(c, (look) => offscreen(c, x, y, sedanBox(k), (g, gx, gy) => api.drawEnter(g, look, Math.min(ENTER_FRAMES - 1, Math.max(0, frame)), gx, gy, k))),
    drawSedan: (c, row, x, y, k, t, moving) => paint(c, (look) => offscreen(c, x, y, sedanBox(k), (g, gx, gy) => api.drawSedan(g, look, row, gx, gy, k, t, moving))),
  };
}
