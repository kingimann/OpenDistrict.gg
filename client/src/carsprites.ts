// The street's cars (the OpenDistrict Garage pack's volume renders: client/art/volume/sheets, eight directions in a
// 4 x 2 sheet each, rows S, SE, E, NE, N, NW, W, SW), drawn standing on a footprint in any scene that uses
// interior.ts's projection (the rooms, the walk, the yards). A car is scaled so its frame's width spans the
// footprint's diamond on the screen and its wheels sit on the footprint's front corner: so it is the size of the
// footprint it is given, whatever the zoom, never stretched (its own proportions kept). Each car keeps the frame its
// old single picture had (art/volume/cars.json: w x h at `origin` in its cell), so it stands where it stood.
import { P } from "./interior.js";
import { drawCell } from "./sheetcache.js";

export type Face = "lr" | "ul" | "ll" | "ur";   // where the nose points on the screen: +x, -x, +y, -y
interface Pic { id: string; model: string; face: Face; colour: string; sheet: string; w: number; h: number; origin: [number, number] }
export interface Sheet { key: string; pivot: [number, number]; scale: number; width: number; height: number; bounds: number[][]; rig: Record<string, unknown> }
export const CELL_W = 512, CELL_H = 448;
export const FACE_ROW: Record<Face, number> = { lr: 1, ur: 3, ul: 5, ll: 7 };
let pics: Pic[] = [];
let sheets: Record<string, Sheet> = {};
let loading: Promise<void> | null = null;
let base = "art/volume/";
const images = new Map<string, HTMLImageElement>();

export function loadCars(from = "art/volume/"): Promise<void> {
  if (!loading) {
    base = from;
    const json = <T>(f: string): Promise<T> => fetch(new URL(base + f, document.baseURI).href).then((r) => r.json() as Promise<T>);
    loading = Promise.all([json<{ vehicles: Pic[] }>("cars.json"), json<{ assets: Record<string, Sheet> }>("vehicles.json")]).then(([c, v]) => {
      pics = c.vehicles;
      sheets = v.assets;
      for (const p of pics) sheetImage(p.sheet);
    }).catch(() => { pics = []; loading = null; });
  }
  return loading;
}
// A sheet's picture (started loading on first ask); null until it has loaded.
export function sheetImage(key: string): HTMLImageElement | null {
  let im = images.get(key);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = new URL(`${base}sheets/${key}.webp`, document.baseURI).href;
    images.set(key, im);
  }
  return im.complete && im.naturalWidth > 0 ? im : null;
}

// The pictures that face that way (optionally of one model), for a choice by seed. (A taxi only when asked for: a
// parked car or a yard's is anyone's.)
export function carsFacing(face: Face, model?: string): string[] {
  return pics.filter((p) => p.face === face && (model ? p.model === model : p.model !== "taxi")).map((p) => p.id);
}
// One facing that way, picked by a number (the same car for the same number).
export function pickCar(face: Face, seed: number, model?: string): string | null {
  const l = carsFacing(face, model);
  return l.length ? l[Math.abs(Math.floor(seed)) % l.length]! : null;
}
export const carInfo = (id: string): { model: string; colour: string; sheet: string; row: number } | null => {
  const p = pics.find((q) => q.id === id);
  return p ? { model: p.model, colour: p.colour, sheet: p.sheet, row: FACE_ROW[p.face] } : null;
};

// Where car `id` stands on the floor box x0..x1 by y0..y1 (lifted `z` tiles): its sheet's row, the screen point its
// ground pivot goes to, and the scale (screen pixels a sheet pixel). Null when it is not known.
export function carPlace(id: string, x0: number, y0: number, x1: number, y1: number, z = 0): { sheet: string; row: number; gx: number; gy: number; k: number; w: number } | null {
  const p = pics.find((q) => q.id === id), s = p && sheets[p.sheet];
  if (!p || !s) return null;
  const left = P(x0, y1, z)[0], right = P(x1, y0, z)[0], [, bottom] = P(x1, y1, z);
  const w = right - left, k = w / p.w, top = bottom - p.h * k + w * 0.015;   // (the wheels' contact a hair above the frame's edge)
  return { sheet: p.sheet, row: FACE_ROW[p.face], gx: left + (s.pivot[0] - p.origin[0]) * k, gy: top + (s.pivot[1] - p.origin[1]) * k, k, w };
}

// One cell of sheet `key` (row 0..7), its ground pivot at (gx, gy), k screen pixels a sheet pixel. False until loaded.
export function drawSheet(ctx: CanvasRenderingContext2D, key: string, row: number, gx: number, gy: number, k: number, alpha = 1): boolean {
  const im = sheetImage(key), s = sheets[key];
  if (!im || !s) return false;
  const r = ((row % 8) + 8) % 8;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  drawCell(ctx, im, (r % 4) * CELL_W, Math.floor(r / 4) * CELL_H, CELL_W, CELL_H, gx - s.pivot[0] * k, gy - s.pivot[1] * k, CELL_W * k, CELL_H * k);
  ctx.restore();
  return true;
}
// A sheet's record in the volume registry (art/volume/vehicles.json: its pivot, scale, bounds and rig).
export const sheetMeta = (key: string): Sheet | null => sheets[key] ?? null;
// A sheet's vehicle scale: sheet pixels a centimetre (the pack's own).
export const sheetScale = (key: string): number | null => sheets[key]?.scale ?? null;

// Draws car `id` standing on the floor box x0..x1 by y0..y1 (lifted by `z` tiles, a car on a lift). False when the
// car is not known or its sheet not loaded yet (the caller draws its stand-in). `over` paints in the car's place
// instead of its sheet (a driver's cabin): it gets the same placement.
export function drawCar(ctx: CanvasRenderingContext2D, id: string, x0: number, y0: number, x1: number, y1: number, z = 0, alpha = 1,
  over?: (gx: number, gy: number, k: number, row: number) => boolean): boolean {
  const at = carPlace(id, x0, y0, x1, y1, z);
  if (!at || !sheetImage(at.sheet)) return false;
  // a soft shadow on the floor under it
  const [cx, cy] = P((x0 + x1) / 2, (y0 + y1) / 2, 0);
  ctx.save();
  ctx.globalAlpha *= 0.3 * alpha;
  ctx.fillStyle = "#000";
  ctx.beginPath(); ctx.ellipse(cx, cy, at.w * 0.42, at.w * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  if (over && alpha === 1 && over(at.gx, at.gy, at.k, at.row)) return true;
  return drawSheet(ctx, at.sheet, at.row, at.gx, at.gy, at.k, alpha);
}
