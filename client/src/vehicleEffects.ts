// Wrecked cars at the kerb (the Garage pack's vehicle-effects.js, DistrictFleet: damage, soot and broken lamps laid
// over a volume sheet, clipped to the car): burnt out and still smoking, or crashed. Loaded once, as a classic script;
// until it is in (or if it fails) a wreck is not drawn as one (the caller draws the parked car).
import { sheetImage, sheetMeta } from "./carsprites.js";

interface Fleet { draw(ctx: CanvasRenderingContext2D, image: HTMLImageElement, meta: object, dir: number, x: number, y: number, scale: number, opts: object): boolean }
const host = globalThis as typeof globalThis & { DistrictFleet?: Fleet };
let loading: Promise<Fleet | null> | null = null;
let fleet: Fleet | null = null;

export function loadEffects(): Promise<Fleet | null> {
  loading ??= new Promise<Fleet | null>((done) => {
    if (host.DistrictFleet) { fleet = host.DistrictFleet; done(fleet); return; }
    const el = document.createElement("script");
    el.src = new URL("art/volume/vehicle-effects.js", document.baseURI).href;
    el.onload = () => { fleet = host.DistrictFleet ?? null; done(fleet); };
    el.onerror = () => { el.remove(); loading = null; done(null); };
    document.head.append(el);
  });
  return loading;
}

// the smoke rising from a burnt-out engine: 24 frames at 10 a second, 6 a row, each 336 px with its foot at (144, 280)
const SMOKE = { w: 336, h: 336, px: 144, py: 280, cols: 6, count: 24, fps: 10 };
let smoke: HTMLImageElement | null = null;
export function preloadWrecks(): void {
  sheetImage("sedan");
  if (!smoke) { smoke = new Image(); smoke.decoding = "async"; smoke.src = new URL("art/volume/smoke.webp", document.baseURI).href; }
}

// A wreck's look does not change with time (burnt out and crashed have no live flames), so each (kind, row) is laid
// over the sheet once at the size it is drawn (again when the zoom changes it), then copied 1:1: the effects cost
// about 3 ms a draw, and scaling a big canvas down every frame costs as much again.
const CW = 768, CH = 672, CX = 384, CY = 420;   // (room round the car for the soot and the marks)
const made = new Map<string, { c: HTMLCanvasElement; k: number }>();
function wreckPicture(kind: "burnt" | "crashed", row: number, k: number): HTMLCanvasElement | null {
  const key = `${kind}:${row}`, had = made.get(key);
  if (had && Math.abs(had.k / k - 1) < 0.02) return had.c;
  const im = sheetImage("sedan"), meta = sheetMeta("sedan");
  if (!fleet || !im || !meta) return null;
  const c = had?.c ?? document.createElement("canvas");
  c.width = Math.ceil(CW * k); c.height = Math.ceil(CH * k);
  const g = c.getContext("2d");
  if (!g) return null;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = "high";
  if (!fleet.draw(g, im, meta, row, CX * k, CY * k, k, { key: "sedan", stage: kind, time: 0, shadow: false })) return null;
  made.set(key, { c, k });
  return c;
}

// A wrecked sedan facing `row`, its ground point at (x, y), k screen pixels a sheet pixel (t: seconds). False until
// the effects and the sheet are in.
export function drawWreck(ctx: CanvasRenderingContext2D, kind: "burnt" | "crashed", row: number, x: number, y: number, k: number, t: number): boolean {
  // (made at the canvas's own pixels: the scene draws with the device pixel ratio's scale)
  const dk = k * (ctx.getTransform().a || 1), r = ((row % 8) + 8) % 8, pic = wreckPicture(kind, r, dk), meta = sheetMeta("sedan");
  if (!pic || !meta) return false;
  ctx.drawImage(pic, x - CX * k, y - CY * k, pic.width * k / dk, pic.height * k / dk);
  if (kind === "burnt" && smoke?.complete && smoke.naturalWidth) {
    const engine = meta.rig["engine"] as [number, number, number] | undefined;
    if (engine) {
      const a = r * Math.PI / 4, C = Math.cos(a), S = Math.sin(a), [ex, ey, ez] = engine;
      const u = (ex * C - ey * S) * meta.scale, v = (-0.5 * (ex * S + ey * C) - 0.866025404 * ez) * meta.scale;
      const f = Math.floor(t * SMOKE.fps) % SMOKE.count, s = k * 0.9;
      ctx.save();
      ctx.globalAlpha *= 0.85;
      ctx.drawImage(smoke, (f % SMOKE.cols) * SMOKE.w, Math.floor(f / SMOKE.cols) * SMOKE.h, SMOKE.w, SMOKE.h,
        x + u * k - SMOKE.px * s, y + v * k - SMOKE.py * s, SMOKE.w * s, SMOKE.h * s);
      ctx.restore();
    }
  }
  return true;
}
