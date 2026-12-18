import { pool } from "./sceneDepth.js";
import { drawCell } from "./sheetcache.js";
// The game's object art (client/art/objects, from the OpenDistrict asset library; docs/ASSETS.md): a registry of
// sprites with their foot anchor, scale, footprint (floor tiles: what they cover, for collision and depth order), what
// can be done with them and where they belong; and one way to place them in any 2.5D scene (the street, the walk, a
// bank, a shop, a flat, a workplace), in the projection the scenes share (interior.ts: P).
//
//   await loadObjects();                          // once (the registry; pictures load as they are first drawn)
//   const box = footprintOf("props.bench", x, y); // where it stands, for depth order and walking round it
//   drawObject(ctx, "props.bench", x, y, view);   // false until its picture has loaded (draw a stand-in then)
import { P } from "./interior.js";

// World units are metres (the player is 1.75 m tall): a scene's view says how many screen pixels a metre is (TW/2
// across along the floor's x, TH/2 down; ZH up).
export interface ObjectDef {
  cast?: { file:string; w:number; h:number };
  file: string; w: number; h: number;
  anchor: [number, number];               // the foot point in the picture: the front corner of its ground diamond
  fit: "ground" | "height"; height: number | null;   // scaled so its ground diamond is `ground`, or to `height` metres
  ground: [number, number];               // the picture's ground diamond in metres (x along, y across): its visual base
  footprint: [number, number];            // the physical footprint (collision, depth order), metres, centred like it
  solid: boolean;
  interact: string | null;                // "sit", "search", "use", "buy", "enter"...
  places: string[];                       // "street", "bank", "store", "apartment", "workplace"
  faces: string;                          // which way the picture looks (camera directions)
  views: string[];                        // the directions there is art for (no faked views)
  flags: string[];                        // what the art cannot do
  // a vehicle's eight directions (the Garage pack's volume sheets, art/volume): a cols x 2 sheet of w x h cells, rows
  // S, SE, E, NE, N, NW, W, SW; `pivot` is the ground point under the vehicle in a cell, `anchor` where the single
  // picture's foot point falls in the SE cell (so the SE view stands exactly where the picture stood), `shadow` the
  // matching sheet of shadows (half-size cells, drawn 3x round the footprint's middle, as `cast`). Drawn in place of `file`.
  sheet?: { file: string; shadow?: string; w: number; h: number; cols: number; pivot: [number, number]; anchor: [number, number] };
}
export interface View { TW: number; TH: number; ZH: number }
export interface Box { x0: number; x1: number; y0: number; y1: number }

export const PLAYER_HEIGHT = 1.75;   // metres: everything is measured against the player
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

function picture(d: {file:string}): HTMLImageElement | null {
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
export function footprintOf(id: string, x: number, y: number): Box {
  const d = objectDef(id);
  const [fw, fd] = d?.footprint ?? [0.4, 0.4];
  return { x0: x - fw / 2, x1: x + fw / 2, y0: y - fd / 2, y1: y + fd / 2 };
}
// The ground the picture covers (its visual base), centred on (x, y): bigger than the footprint for a tree's crown.
export function groundOf(id: string, x: number, y: number): Box {
  const d = objectDef(id);
  const [gw, gd] = d?.ground ?? [0.4, 0.4];
  return { x0: x - gw / 2, x1: x + gw / 2, y0: y - gd / 2, y1: y + gd / 2 };
}
// The picture's scale (screen pixels per picture pixel) in a view.
export function scaleOf(d: ObjectDef, v: View): number {
  return d.fit === "ground" ? (d.ground[0] * v.TW / 2) / Math.max(1, d.anchor[0]) : ((d.height ?? 1) * v.ZH) / d.h;
}

// How sharp a picture is: its own pixels per metre (at the scale its registry entry sets). Drawn with more screen
// pixels per metre than this it is blown up and blurs: scenes use another drawing then (see walkgame's sharp()).
export function pixelsPerMetre(d: ObjectDef): number {
  return d.fit === "ground" ? d.anchor[0] / (d.ground[0] * Math.cos(Math.PI / 6)) : d.h / (d.height ?? 1);
}

// Draws object `id` standing centred on floor point (x, y), at its own size (never stretched), with a soft contact
// shadow on the ground under it. False when it is not known or its picture has not loaded yet. A vehicle with a sheet
// can face any of its eight `row`s (default SE, as its single picture; `flip` is its mirror row).
export function drawObject(ctx: CanvasRenderingContext2D, id: string, x: number, y: number, v: View,
  opt: { flip?: boolean; alpha?: number; shadow?: boolean; row?: number } = {}): boolean {
  const d = objectDef(id);
  if (!d) return false;
  if (d.sheet) return drawSheetObject(ctx, d, d.sheet, x, y, v, opt);
  const im = picture(d);
  if (!im) return false;
  const [fw, fd] = d.ground;
  const s = scaleOf(d, v);
  if (opt.shadow !== false) {
    const cast = d.cast && picture(d.cast);
    if (cast && d.cast) {
      const [cx, cy] = P(x, y);
      const w = d.cast.w * s, h = d.cast.h * s;
      ctx.save();
      ctx.globalAlpha *= opt.alpha ?? 1;
      ctx.translate(cx,cy);
      if (opt.flip) ctx.scale(-1,1);
      ctx.drawImage(cast, -w/2, -h/2, w, h);
      ctx.restore();
    } else {
      // Match the footprint, including a long rack or car, without depending on transparent image padding.
      const [sw, sd] = d.footprint;
      const [cx, cy] = P(x, y);
      const radius = Math.max(0.16, sw, sd);
      const reach = Math.min(radius, s * d.h / v.ZH * 0.48);
      ctx.save(); ctx.globalAlpha *= opt.alpha ?? 1;
      ctx.transform(v.TW / 2, v.TH / 2, -v.TW / 2, v.TH / 2, cx, cy);
      pool(ctx, reach * 0.43, -reach * 0.06, sw * 0.72 + reach * 0.52, sd * 0.73 + 0.07, "12,25,48", 0.30);
      pool(ctx, 0, 0, sw * 0.77 + 0.075, sd * 0.77 + 0.075, "5,12,24", 0.53);
      ctx.restore();
    }
  }
  const [fx, fy] = P(x + fw / 2, y + fd / 2);   // the ground diamond's front corner: where the picture's foot point goes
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

function drawSheetObject(ctx: CanvasRenderingContext2D, d: ObjectDef, sh: NonNullable<ObjectDef["sheet"]>, x: number, y: number, v: View,
  opt: { flip?: boolean; alpha?: number; shadow?: boolean; row?: number }): boolean {
  const im = picture(sh);
  if (!im) return false;
  let row = (((opt.row ?? 1) % 8) + 8) % 8;
  if (opt.flip) row = (8 - row) % 8;
  const s = scaleOf(d, v), [fw, fd] = d.ground, col = row % sh.cols, r = Math.floor(row / sh.cols);
  const alpha = opt.alpha ?? 1;
  const [cx, cy] = P(x, y);
  const shadow = opt.shadow !== false && sh.shadow ? picture({ file: sh.shadow }) : null;
  if (shadow) {
    const cw = sh.w / 2, ch = sh.h / 2;
    ctx.save();
    ctx.globalAlpha *= alpha;
    drawCell(ctx, shadow, col * cw, r * ch, cw, ch, cx - cw * 1.5 * s, cy - ch * 1.5 * s, cw * 3 * s, ch * 3 * s);
    ctx.restore();
  }
  // the ground pivot: where the SE cell's foot point lands on the ground diamond's front corner (as the picture's did)
  const [fx, fy] = P(x + fw / 2, y + fd / 2);
  const gx = fx - (sh.anchor[0] - sh.pivot[0]) * s, gy = fy - (sh.anchor[1] - sh.pivot[1]) * s;
  ctx.save();
  if (alpha !== 1) ctx.globalAlpha *= alpha;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  drawCell(ctx, im, col * sh.w, r * sh.h, sh.w, sh.h, gx - sh.pivot[0] * s, gy - sh.pivot[1] * s, sh.w * s, sh.h * s);
  ctx.restore();
  return true;
}

// Every picture of the objects for a place, started loading (so a scene opens with them ready).
export function preloadObjects(place: string): void {
  for (const id of objectIds(place)) if (!id.startsWith("city.") && !id.startsWith("props.rs_") && !id.startsWith("district.")) { const d = defs![id]!; picture(d.sheet ?? d); }   // (not the packs: 160+ pictures)
}
