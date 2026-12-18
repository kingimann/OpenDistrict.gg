// The owner's driven vehicles (the "OpenDistrict-Fleet" and "OpenDistrict-Drivers" packs, client/art/vehicles/fleet
// and /drivers): a white sedan seen from 8 directions with a driver in it (a varsity man or a bomber-jacket woman), the
// driver's own motion in the cabin (hands on the wheel, 12 frames), getting in (the Drivers pack: 24 frames, seen
// heading SW; played backwards to get out), a bicycle pedalled by the same two riders (8 frames each way), and the
// sedan wrecked: burnt out (with smoke) or crashed (dented, glass on the road). Used by the walk (walkgame.ts) when the
// trip is by car or by bicycle. Every sheet shares one frame: 674 x 482 with the ground point at (316, 426); the
// directions are S, SE, E, NE, N, NW, W, SW on the screen (dir8's rows). Pictures load once, on first use.

export type Outfit = "varsity" | "bomber";
export const DIRS = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"] as const;
// (the packs' anchor, (316, 426), is under the front wheels; the footprint's middle, where the game puts a vehicle, is
// about 55 px above it: measured against the walk's lanes)
const FW = 674, FH = 482, PX = 316, PY = 371;
// where the driver's cabin sits in each direction's frame, and its cell in the cabin sheet (4 x 3, 12 frames at 6 fps)
const CABIN: Record<string, [number, number, number, number]> = {
  S: [240, 230, 151, 76], SE: [309, 179, 130, 110], E: [294, 210, 84, 50], NE: [374, 186, 68, 53],
  N: [244, 252, 143, 63], NW: [190, 186, 68, 53], W: [254, 210, 84, 50], SW: [188, 174, 140, 120],
};
// the engine's spot in each direction's frame (where smoke rises from a wreck)
const ENGINE: Record<string, [number, number]> = { S: [316, 348], SE: [431, 295], E: [473, 226], NE: [482, 181], N: [316, 148], NW: [150, 181], W: [159, 226], SW: [201, 295] };
export const ENTER_FRAMES = 24, ENTER_FPS = 18;
const PEDAL = { w: 240, h: 280, px: 120, py: 221, frames: 8 };
const SMOKE = { w: 336, h: 336, px: 144, py: 280, cols: 6, count: 24, fps: 10 };

const pics = new Map<string, HTMLImageElement>();
function pic(path: string): HTMLImageElement {
  let im = pics.get(path);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = new URL("art/vehicles/" + path, document.baseURI).href;
    pics.set(path, im);
  }
  return im;
}
const ready = (im: HTMLImageElement): boolean => im.complete && im.naturalWidth > 0;

// Starts loading what a trip will draw (so the first frames have it).
export function preloadFleet(mode: "car" | "bicycle", outfit: Outfit): void {
  if (mode === "bicycle") { pic(`fleet/bicycle-${outfit}-pedal.webp`); return; }
  pic(`fleet/sedan-${outfit}.webp`); pic(`drivers/sedan-${outfit}-enter.webp`);
  for (const d of DIRS) pic(`fleet/cabin/sedan-${d}-${outfit}.webp`);
}
export function preloadWrecks(): void { for (const n of ["burnt", "empty", "crashed", "dented"]) pic(`fleet/sedan-${n}.webp`); pic("fleet/smoke.webp"); }

// The scale for a car of `len` metres along the street in the walk's 2:1 projection, TW pixels a tile: the sedan's
// picture facing SE (446 px across) spans its footprint's diamond, about (len + 1.8) * TW / 2.
export const carScale = (TW: number, len = 4.2): number => (len + 1.8) * TW / 2 / 446;

function frameOf(ctx: CanvasRenderingContext2D, im: HTMLImageElement, row: number, x: number, y: number, k: number): void {
  const col = row % 4, r = Math.floor(row / 4);
  ctx.drawImage(im, col * FW, r * FH, FW, FH, x - PX * k, y - PY * k, FW * k, FH * k);
}

// The sedan with its driver, facing `row`, its ground point at (x, y) on the screen, k screen pixels a picture pixel;
// the cabin's motion runs while `moving` (t: seconds). False when the picture has not loaded yet.
export function drawSedan(ctx: CanvasRenderingContext2D, outfit: Outfit, row: number, x: number, y: number, k: number, t: number, moving: boolean): boolean {
  const base = pic(`fleet/sedan-${outfit}.webp`);
  if (!ready(base)) return false;
  frameOf(ctx, base, row, x, y, k);
  const d = DIRS[row]!, cab = pic(`fleet/cabin/sedan-${d}-${outfit}.webp`), [cx, cy, cw, ch] = CABIN[d]!;
  if (ready(cab)) {
    const f = moving ? Math.floor(t * 6) % 12 : 0;
    ctx.drawImage(cab, (f % 4) * cw, Math.floor(f / 4) * ch, cw, ch, x + (cx - PX) * k, y + (cy - PY) * k, cw * k, ch * k);
  }
  return true;
}

// Getting in (frame 0 .. 23; backwards to get out), the car heading SW. False until loaded.
export function drawEnter(ctx: CanvasRenderingContext2D, outfit: Outfit, frame: number, x: number, y: number, k: number): boolean {
  const im = pic(`drivers/sedan-${outfit}-enter.webp`);
  if (!ready(im)) return false;
  const f = Math.max(0, Math.min(ENTER_FRAMES - 1, Math.floor(frame)));
  ctx.drawImage(im, (f % 6) * FW, Math.floor(f / 6) * FH, FW, FH, x - PX * k, y - PY * k, FW * k, FH * k);
  return true;
}

// The bicycle and its rider, facing `row`, pedalling by `turn` (the pedals' turns so far; still when not moving).
export function drawBike(ctx: CanvasRenderingContext2D, outfit: Outfit, row: number, x: number, y: number, k: number, turn: number): boolean {
  const im = pic(`fleet/bicycle-${outfit}-pedal.webp`);
  if (!ready(im)) return false;
  const f = Math.floor(turn * PEDAL.frames) % PEDAL.frames;
  // (by the cell's own anchor, between the wheels)
  ctx.drawImage(im, f * PEDAL.w, row * PEDAL.h, PEDAL.w, PEDAL.h, x - PEDAL.px * k, y - PEDAL.py * k, PEDAL.w * k, PEDAL.h * k);
  return true;
}

// A wrecked sedan left at the kerb: burnt out and still smoking, or crashed (dented, glass about it).
export function drawWreck(ctx: CanvasRenderingContext2D, kind: "burnt" | "crashed", row: number, x: number, y: number, k: number, t: number): boolean {
  const base = pic(`fleet/sedan-${kind === "burnt" ? "burnt" : "empty"}.webp`);
  if (!ready(base)) return false;
  frameOf(ctx, base, row, x, y, k);
  if (kind === "crashed") {
    for (const o of ["dented", "crashed"]) { const im = pic(`fleet/sedan-${o}.webp`); if (ready(im)) frameOf(ctx, im, row, x, y, k); }
    return true;
  }
  const sm = pic("fleet/smoke.webp");
  if (ready(sm)) {
    const f = Math.floor(t * SMOKE.fps) % SMOKE.count, [ex, ey] = ENGINE[DIRS[row]!]!, s = k * 0.9;
    ctx.save();
    ctx.globalAlpha *= 0.85;
    ctx.drawImage(sm, (f % SMOKE.cols) * SMOKE.w, Math.floor(f / SMOKE.cols) * SMOKE.h, SMOKE.w, SMOKE.h,
      x + (ex - PX) * k - SMOKE.px * s, y + (ey - PY) * k - SMOKE.py * s, SMOKE.w * s, SMOKE.h * s);
    ctx.restore();
  }
  return true;
}
