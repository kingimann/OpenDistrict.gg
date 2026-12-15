// The game's object art (client/art/objects, from the OpenDistrict asset library; docs/ASSETS.md): a registry of
// sprites with their foot anchor, scale, footprint (floor tiles: what they cover, for collision and depth order), what
// can be done with them and where they belong; and one way to place them in any 2.5D scene (the street, the walk, a
// bank, a shop, a flat, a workplace), in the projection the scenes share (interior.ts: P).
//
//   await loadObjects();                          // once (the registry; pictures load as they are first drawn)
//   const box = footprintOf("props.bench", x, y); // where it stands, for depth order and walking round it
//   drawObject(ctx, "props.bench", x, y, view);   // false until its picture has loaded (draw a stand-in then)
import { P } from "./interior.js";

export interface ObjectDef {
  file: string; w: number; h: number;
  anchor: [number, number];               // the foot point in the picture: the front corner of its footprint
  fit: "width" | "height"; size: number;  // scaled to its footprint's width on screen, or to `size` character heights
  footprint: [number, number];            // floor tiles: along x, across y
  solid: boolean;
  interact: string | null;                // "sit", "search", "use", "buy", "enter"...
  places: string[];                       // "street", "bank", "store", "apartment", "workplace"
  faces: string;                          // which way the picture looks (camera directions)
}
export interface View { TW: number; TH: number; ZH: number }
export interface Box { x0: number; x1: number; y0: number; y1: number }

const CHARACTER = 1.95;   // a character's height in ZH units (the scenes draw people this tall)
let defs: Record<string, ObjectDef> | null = null;
let loading: Promise<void> | null = null;
let base = "art/objects/";
const pictures = new Map<string, HTMLImageElement>();

export function loadObjects(from = "art/objects/"): Promise<void> {
  if (loading) return loading;
  base = from;
  loading = fetch(base + "objects.json").then((r) => r.json()).then((j: { objects: Record<string, ObjectDef> }) => { defs = j.objects; })
    .catch(() => { loading = null; });
  return loading;
}
export const objectDef = (id: string): ObjectDef | null => defs?.[id] ?? null;
export const objectIds = (place?: string): string[] => Object.keys(defs ?? {}).filter((k) => !place || defs![k]!.places.includes(place));

function picture(d: ObjectDef): HTMLImageElement | null {
  let im = pictures.get(d.file);
  if (!im) {
    im = new Image();
    im.decoding = "async";
    im.src = base + d.file;
    pictures.set(d.file, im);
  }
  return im.complete && im.naturalWidth > 0 ? im : null;
}

// The floor an object covers when it stands centred on (x, y) (or `size`, to stretch it over another footprint).
export function footprintOf(id: string, x: number, y: number, size?: [number, number]): Box {
  const d = objectDef(id);
  const [fw, fd] = size ?? d?.footprint ?? [0.4, 0.4];
  return { x0: x - fw / 2, x1: x + fw / 2, y0: y - fd / 2, y1: y + fd / 2 };
}

// Draws object `id` standing centred on floor point (x, y). `size` stretches it over another footprint (a building
// over the plot it stands on); `flip` mirrors it (only for objects that look the same both ways). False when it is not
// known or its picture has not loaded yet.
export function drawObject(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, v: View,
  opt: { size?: [number, number]; flip?: boolean; alpha?: number } = {}): boolean {
  const d = objectDef(id);
  if (!d) return false;
  const im = picture(d);
  if (!im) return false;
  const [fw, fd] = opt.size ?? d.footprint;
  const s = d.fit === "width" ? ((fw + fd) * v.TW / 2) / d.w : (d.size * CHARACTER * v.ZH) / d.h;
  const [fx, fy] = P(x + fw / 2, y + fd / 2);   // the footprint's front corner: where the picture's foot point goes
  const w = d.w * s, h = d.h * s;
  ctx.save();
  if (opt.alpha !== undefined) ctx.globalAlpha *= opt.alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  if (opt.flip) {
    ctx.translate(fx, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(im, -(d.w - d.anchor[0]) * s, fy - d.anchor[1] * s, w, h);
  } else {
    ctx.drawImage(im, fx - d.anchor[0] * s, fy - d.anchor[1] * s, w, h);
  }
  ctx.restore();
  return true;
}

// Every picture of the objects for a place, started loading (so a scene opens with them ready).
export function preloadObjects(place: string): void {
  for (const id of objectIds(place)) picture(defs![id]!);
}
