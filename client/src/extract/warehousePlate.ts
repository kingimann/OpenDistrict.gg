// The warehouse you walk into, drawn from pre-rendered "depth" plates (owner, 2026-12-17: the game is moving to a
// pre-rendered isometric look; this room is the reference). client/art/warehouse holds the clear set's isometric
// view (the empty bay: no vehicles or cargo baked in; the carts, forklifts and pallets are drawn and driven by
// warehouseHandling.ts from the owner's Prone-and-Handling pack, art/warehouse/handling): a day and a night picture (3200 x 2280, logical 1600 x 1140) and a height map
// (one grey level per world unit of height above the floor). warehouse.json there is its manifest; the obstacle
// records below mirror it.
//
// The plate's world is 1120 x 1040 units (x right, y down the map, z up). Its isometric camera is the game's own 2:1
// projection (a world step along x goes K right and K/2 down, along y K left and K/2 down), so a room tile is simply
// UNIT world units and the picture is drawn scaled by k = TW / (2 K UNIT) screen pixels per logical plate pixel.
// UNIT = 70 makes the room 16 x 14.86 tiles; the game's figures then stand about as tall against the racks and doors
// as the study's own sample character.
//
// Occlusion (the manifest's rule): an actor at feet (fx, fy) on the screen is a vertical figure, so its height at screen
// row y is (fy - y) / (0.866 k) world units. A pixel of the figure is hidden when the height map there is more than
// 1.7 units above that.

export { PLATE, PLATE_W, PLATE_D, plateProject, PLATE_BLOCKS, plateColliders, PLATE_SPOTS, type PlateBox } from "../sim/plate.js";
import { PLATE, plateProject } from "../sim/plate.js";

// ---- the pictures: loaded once on first use; the height map read into a byte array once (at logical size)
let pics: { day?: HTMLImageElement; night?: HTMLImageElement } = {};
let zmap: Uint8Array | null = null, zLoading = false;
function pic(which: "day" | "night"): HTMLImageElement | null {
  let im = pics[which];
  if (!im) { im = new Image(); im.decoding = "async"; im.src = `art/warehouse/iso-${which}.webp`; pics = { ...pics, [which]: im }; }
  return im.complete && im.naturalWidth > 0 ? im : null;
}
function loadZ(): void {
  if (zmap || zLoading) return;
  zLoading = true;
  const im = new Image();
  im.onload = () => {
    const c = document.createElement("canvas"); c.width = PLATE.lw; c.height = PLATE.lh;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.imageSmoothingEnabled = false; g.drawImage(im, 0, 0, PLATE.lw, PLATE.lh);
    const src = g.getImageData(0, 0, PLATE.lw, PLATE.lh).data, out = new Uint8Array(PLATE.lw * PLATE.lh);
    for (let i = 0; i < out.length; i++) out[i] = src[i * 4]!;
    zmap = out;
  };
  im.onerror = () => { zLoading = false; };
  im.src = "art/warehouse/iso-z.png";
}
// start loading (when the yard opens, so the room is ready by the time you walk in)
export function preloadPlate(night: boolean): void { pic(night ? "night" : "day"); loadZ(); }
// ready to draw: the picture and the height map are in
export function plateReady(night: boolean): boolean { return !!pic(night ? "night" : "day") && !!zmap; }

// The plate drawn with its world corner (0, 0, 0) at the screen point (sx, sy), k screen pixels per logical pixel.
export function drawPlate(c: CanvasRenderingContext2D, sx: number, sy: number, k: number, night: boolean): void {
  const im = pic(night ? "night" : "day");
  if (!im) return;
  const [u0, v0] = plateProject(0, 0);
  c.save(); c.imageSmoothingEnabled = true; c.imageSmoothingQuality = "high";
  c.drawImage(im, sx - k * u0, sy - k * v0, PLATE.lw * k, PLATE.lh * k);
  c.restore();
}

// ---- an actor drawn behind what stands in front of it. draw() paints the figure on c as usual. Where the height map
// says the plate is in front, the figure's pixels are put back to what was there before (nothing else is touched):
// the region is copied before and after drawing, the "after" copy has the hidden pixels cut out (a mask built from
// the height map at this feet position), and the two are laid back. ghost > 0 shows the hidden part faintly.
let bgC: HTMLCanvasElement | null = null, fgC: HTMLCanvasElement | null = null, maskC: HTMLCanvasElement | null = null, maskData: ImageData | null = null;
const scratch = (cv: HTMLCanvasElement | null, w: number, h: number): HTMLCanvasElement => {
  const c = cv ?? document.createElement("canvas");
  if (c.width < w || c.height < h) { c.width = Math.max(c.width, w); c.height = Math.max(c.height, h); }
  return c;
};
export interface PlateView { ox: number; oy: number; k: number }   // the plate's logical (0, 0) on screen (CSS px) and its scale
// Returns how much of the figure's core (a column over the feet, a figure's width and height) is hidden, 0 to 1.
export function occluded(c: CanvasRenderingContext2D, dpr: number, view: PlateView, fx: number, fy: number, tw: number, draw: () => void, ghost = 0): number {
  const z = zmap;
  if (!z) { draw(); return 0; }
  const cv = c.canvas, half = tw * 1.0, up = tw * 1.75, down = tw * 0.4;
  const dx0 = Math.max(0, Math.floor((fx - half) * dpr)), dy0 = Math.max(0, Math.floor((fy - up) * dpr));
  const dx1 = Math.min(cv.width, Math.ceil((fx + half) * dpr)), dy1 = Math.min(cv.height, Math.ceil((fy + down) * dpr));
  const w = dx1 - dx0, h = dy1 - dy0;
  if (w <= 0 || h <= 0) { draw(); return 0; }
  // a quick look first, every few device pixels: a figure in front of everything (most of them, most frames) is drawn
  // straight away without building the mask (owner: "the game lags")
  {
    const zk0 = 0.8660254 * view.k, step = Math.max(2, Math.round(dpr * 2));
    let any = false;
    for (let j = 0; j < h && !any; j += step) {
      const y = (dy0 + j + 0.5) / dpr, v = Math.floor((y - view.oy) / view.k);
      if (v < 0 || v >= PLATE.lh) continue;
      const limit = (fy - y) / zk0 + 1.7, base = v * PLATE.lw;
      for (let i = 0; i < w; i += step) {
        const u = Math.floor(((dx0 + i + 0.5) / dpr - view.ox) / view.k);
        if (u >= 0 && u < PLATE.lw && z[base + u]! > limit) { any = true; break; }
      }
    }
    if (!any) { draw(); return 0; }
  }
  // the mask: per device pixel of the region, whether the plate there stands taller than the figure at that row
  if (!maskData || maskData.width !== w || maskData.height !== h) maskData = new ImageData(w, h);
  const m = maskData.data, cols = new Int32Array(w), zk = 0.8660254 * view.k;
  for (let i = 0; i < w; i++) { const u = Math.floor(((dx0 + i + 0.5) / dpr - view.ox) / view.k); cols[i] = u >= 0 && u < PLATE.lw ? u : -1; }
  let hidden = 0, core = 0, coreHidden = 0;
  const cx0 = (fx - tw * 0.2) * dpr - dx0, cx1 = (fx + tw * 0.2) * dpr - dx0, cy0 = (fy - tw * 1.05) * dpr - dy0, cy1 = (fy - tw * 0.05) * dpr - dy0;
  for (let j = 0; j < h; j++) {
    const y = (dy0 + j + 0.5) / dpr, v = Math.floor((y - view.oy) / view.k), limit = (fy - y) / zk + 1.7, row = j * w * 4, inCore = j >= cy0 && j < cy1;
    if (v < 0 || v >= PLATE.lh) { for (let i = 0; i < w; i++) m[row + i * 4 + 3] = 0; continue; }
    const base = v * PLATE.lw;
    for (let i = 0; i < w; i++) {
      const u = cols[i]!, q = u >= 0 && z[base + u]! > limit;
      m[row + i * 4 + 3] = q ? 255 : 0;
      if (q) hidden++;
      if (inCore && i >= cx0 && i < cx1) { core++; if (q) coreHidden++; }
    }
  }
  if (!hidden) { draw(); return 0; }
  bgC = scratch(bgC, w, h); fgC = scratch(fgC, w, h); maskC = scratch(maskC, w, h);
  const bg = bgC.getContext("2d")!, fg = fgC.getContext("2d")!, mk = maskC.getContext("2d")!;
  bg.clearRect(0, 0, w, h); bg.drawImage(cv, dx0, dy0, w, h, 0, 0, w, h);
  draw();
  mk.clearRect(0, 0, maskC.width, maskC.height); mk.putImageData(maskData, 0, 0);
  fg.globalCompositeOperation = "copy"; fg.drawImage(cv, dx0, dy0, w, h, 0, 0, w, h);
  fg.globalCompositeOperation = "destination-out"; fg.drawImage(maskC, 0, 0, w, h, 0, 0, w, h);
  fg.globalCompositeOperation = "source-over";
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
  c.drawImage(bgC, 0, 0, w, h, dx0, dy0, w, h);
  c.restore();
  if (ghost > 0) { c.save(); c.globalAlpha *= ghost; draw(); c.restore(); }
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
  c.drawImage(fgC, 0, 0, w, h, dx0, dy0, w, h);
  c.restore();
  return core ? coreHidden / core : 0;
}
