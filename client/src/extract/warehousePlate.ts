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

const K = Math.SQRT1_2;
export const PLATE = { w: 1120, d: 1040, lw: 1600, lh: 1140, unit: 70, boundary: [50, 52, 1095, 1015] as const };
export const PLATE_W = PLATE.w / PLATE.unit, PLATE_D = PLATE.d / PLATE.unit;

// the plate's camera: a world point to the logical picture
export function plateProject(x: number, y: number, z = 0): [number, number] {
  return [800 + K * (x - 560) - K * (y - 520), 665 + 0.5 * (K * (x - 560) + K * (y - 520)) - 0.8660254 * z];
}

// the walk bounds (manifest "obstacles"): key, centre x, centre y, width (along its yaw), length, yaw in degrees.
// Fixed ones always; of the movable ones only the pallets (drawn as props, the boxed one is a stash spot): the carts and
// forklifts move (warehouseHandling.ts keeps their colliders).
type Ob = [string, number, number, number, number, number];
const FIXED: Ob[] = [
  ["grocery", 148, 124, 210, 54, 0], ["grocery", 371, 124, 210, 54, 0], ["rack", 682, 128, 210, 54, 0], ["rack", 906, 128, 210, 54, 0],
  ["cone", 530, 104, 26, 26, 0], ["cone", 555, 104, 26, 26, 0], ["cone", 515, 942, 26, 26, 0], ["cone", 544, 942, 26, 26, 0],
  ["drums", 1047, 126, 84, 48, 0], ["drums", 375, 932, 84, 48, 0], ["barrier", 153, 951, 104, 22, 0],
  ["post", 1095, 1020, 21, 21, 0], ["post", 24, 1021, 21, 21, 0],
];
const MOVABLE: Ob[] = [
  ["pallet", 858, 485, 58, 58, 0], ["pallet", 960, 864, 58, 58, 0], ["empty", 813, 870, 58, 58, 0],
];
// the fixed walk bounds and pallets in plate world units (centre x, centre y, width along x, length along y), for the
// handling module's own collision (its carts and forklifts against the room)
export const PLATE_BLOCKS: Array<{ key: string; x: number; y: number; w: number; h: number }> = [...FIXED, ...MOVABLE].map(([key, x, y, w, h]) => ({ key, x, y, w, h }));
// what each stands for in the game (its height there: what blocks a shot, what a zombie can see over)
const KIND: Record<string, string> = { grocery: "rack", rack: "rack", cone: "pallet", drums: "drums", barrier: "pallet", post: "barrel", pallet: "crates", empty: "pallet", cart: "bench", forklift: "forklift", tines: "pallet" };

export interface PlateBox { x: number; y: number; w: number; d: number; kind: string }
// every collider in room tiles (relative to the room's corner): the walls round the floor and the obstacles; a turned
// rectangle becomes a row of small boxes along it
export function plateColliders(): PlateBox[] {
  const u = PLATE.unit, [bx0, by0, bx1, by1] = PLATE.boundary, out: PlateBox[] = [];
  out.push({ x: -0.3, y: -0.3, w: PLATE_W + 0.6, d: by0 / u + 0.3, kind: "iwall" }, { x: -0.3, y: -0.3, w: bx0 / u + 0.3, d: PLATE_D + 0.6, kind: "iwall" },
    { x: bx1 / u, y: -0.3, w: PLATE_W - bx1 / u + 0.3, d: PLATE_D + 0.6, kind: "iwall" }, { x: -0.3, y: by1 / u, w: PLATE_W + 0.6, d: PLATE_D - by1 / u + 0.3, kind: "iwall" });
  for (const [key, cx, cy, w, h, yaw] of [...FIXED, ...MOVABLE]) {
    const kind = KIND[key] ?? "crates";
    if (!yaw) { out.push({ x: (cx - w / 2) / u, y: (cy - h / 2) / u, w: w / u, d: h / u, kind }); continue; }
    const a = yaw * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), n = Math.max(1, Math.ceil(w / (h * 0.6)));
    // each piece: a slice w/n long, h wide; its axis-aligned box trimmed a little so the corners do not stick out
    const seg = w / n, side = (seg * Math.abs(ca) + h * Math.abs(sa) + seg * Math.abs(sa) + h * Math.abs(ca)) / 2 * 0.78;
    for (let i = 0; i < n; i++) {
      const t = -w / 2 + seg * (i + 0.5), px = cx + t * ca, py = cy + t * sa;
      out.push({ x: (px - side / 2) / u, y: (py - side / 2) / u, w: side / u, d: side / u, kind });
    }
  }
  return out;
}

// the stash spots on what the plate shows (room tiles, in the server's order for this room: shelf, shelf, crate,
// locker): the grocery shelves, the box racking, the boxed pallet by the forklift, the fuse cabinets on the wall by the
// door. Each one's box is a thin strip on the face you search from, so it does not overlap the obstacle itself.
export const PLATE_SPOTS: Array<[number, number, "shelf" | "crate" | "locker", string, { x: number; y: number; w: number; d: number }, number]> = (() => {
  const u = PLATE.unit, strip = (cx: number, w: number, y1: number): { x: number; y: number; w: number; d: number } => ({ x: (cx - w / 2) / u + 0.1, y: y1 / u + 0.01, w: w / u - 0.2, d: 0.12 });
  const s1 = strip(148, 210, 151), s2 = strip(682, 210, 155), s3 = strip(858, 58, 514), s4 = { x: 50 / u + 0.01, y: 362 / u, w: 0.1, d: 64 / u };
  const mid = (b: { x: number; y: number; w: number; d: number }): [number, number] => [b.x + b.w / 2, b.y + b.d / 2];
  return [[...mid(s1), "shelf", "Shelves", s1, 1.5], [...mid(s2), "shelf", "Racking", s2, 1.6], [...mid(s3), "crate", "Boxed pallet", s3, 0.9], [...mid(s4), "locker", "Wall cabinet", s4, 1.4]];
})();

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
