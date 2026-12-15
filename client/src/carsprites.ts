// The owner's vehicle pictures (client/art/vehicles, from the Starter Batch: tools/assets/starter_vehicles.py), drawn
// standing on a footprint in any scene that uses interior.ts's projection (the rooms, the walk). A picture is scaled
// so its width spans the footprint's diamond on the screen and its wheels sit on the footprint's front corner: so it
// is the size of the footprint it is given, whatever the zoom, never stretched (its own proportions kept).
import { P } from "./interior.js";

export type Face = "lr" | "ul" | "ll" | "ur";   // where the nose points on the screen: +x, -x, +y, -y
interface Pic { id: string; file: string; model: string; face: Face; colour: string; w: number; h: number; im?: HTMLImageElement }
let pics: Pic[] = [];
let loading: Promise<void> | null = null;

export function loadCars(base = "art/vehicles/"): Promise<void> {
  if (!loading) {
    loading = fetch(new URL(base + "vehicles.json", document.baseURI).href).then((r) => r.json()).then((j: { vehicles: Pic[] }) => {
      pics = j.vehicles;
      for (const p of pics) {
        const im = new Image();
        im.decoding = "async";
        im.src = new URL(base + p.file, document.baseURI).href;
        p.im = im;
      }
    }).catch(() => { pics = []; });
  }
  return loading;
}

// The pictures that face that way (optionally of one model), for a choice by seed.
export function carsFacing(face: Face, model?: string): string[] {
  return pics.filter((p) => p.face === face && (!model || p.model === model)).map((p) => p.id);
}
// One facing that way, picked by a number (the same car for the same number).
export function pickCar(face: Face, seed: number, model?: string): string | null {
  const l = carsFacing(face, model);
  return l.length ? l[Math.abs(Math.floor(seed)) % l.length]! : null;
}

// Draws car `id` standing on the floor box x0..x1 by y0..y1 (lifted by `z` tiles, a car on a lift). False when the
// picture is not known or not loaded yet (the caller draws its stand-in).
export function drawCar(ctx: CanvasRenderingContext2D, id: string, x0: number, y0: number, x1: number, y1: number, z = 0, alpha = 1): boolean {
  const p = pics.find((q) => q.id === id);
  if (!p?.im || !p.im.complete || !p.im.naturalWidth) return false;
  const left = P(x0, y1, z)[0], right = P(x1, y0, z)[0], [, bottom] = P(x1, y1, z);
  const w = right - left, h = w * p.h / p.w;
  // a soft shadow on the floor under it
  const [cx, cy] = P((x0 + x1) / 2, (y0 + y1) / 2, 0);
  ctx.save();
  ctx.globalAlpha *= 0.3 * alpha;
  ctx.fillStyle = "#000";
  ctx.beginPath(); ctx.ellipse(cx, cy, w * 0.42, w * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(p.im, left, bottom - h + w * 0.015, w, h);   // (the wheels' contact a hair above the picture's edge)
  ctx.restore();
  return true;
}
