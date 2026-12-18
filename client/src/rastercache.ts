// A cache of the map's static layers (areas, roads, buildings, arrows, road names) drawn into small bitmaps ("raster
// tiles"), so a frame only copies bitmaps instead of drawing every outline again (docs/MAP_SPEED.md).
//
// Raster tiles are SIZE x SIZE CSS pixels on the grid of a render zoom `rz`: tile (i, j) covers world x from
// i * SIZE / (TILE * 2^rz) to (i + 1) * SIZE / (TILE * 2^rz), likewise y. While the view only pans, the same tiles are
// copied at a new offset and only tiles coming into view are drawn. While the zoom changes (a pinch, the wheel, an
// animation), the tiles of the last settled zoom are scaled; once the zoom has been still for SETTLE_MS, tiles are
// drawn for the new zoom, nearest the middle first, a few per frame, over the old ones scaled. Data changes mark the
// tiles over the changed box stale: they are drawn again (a few per frame) and shown as they were meanwhile.
//
// The map supplies `render(ctx, rz, box)`, which draws the static layers for world box [x0, y0, x1, y1] at render zoom
// rz into a context already set so world units are scaled by TILE * 2^rz CSS pixels with (x0, y0) at the top left.
import { TILE } from "./geo.js";

export const SIZE = 256;          // CSS pixels per raster tile side
const SETTLE_MS = 160;            // the zoom must be still this long before tiles are drawn for it
const BUDGET_MS = 6;              // drawing stale or replacement tiles: at most about this long per frame
const POOL_MAX = 8;               // spare bitmaps kept for reuse

type Box = [number, number, number, number];
export type StaticRender = (ctx: CanvasRenderingContext2D, rz: number, box: Box) => void;

interface RTile {
  key: string;
  rz: number;
  i: number;
  j: number;
  canvas: HTMLCanvasElement;
  version: number;     // the data version it was drawn from
  dpr: number;
  used: number;
}

export interface FrameView {
  cx: number;          // the view's middle, world units
  cy: number;
  zoom: number;
  width: number;       // CSS pixels
  height: number;
  dpr: number;
  now: number;         // performance.now()
  moving?: boolean;    // a pinch or a fly under way: the bitmaps are only scaled, none drawn, until it settles
}

export class RasterCache {
  private readonly tiles = new Map<string, RTile>();
  private readonly pool: HTMLCanvasElement[] = [];
  private version = 0;
  // stale boxes since a tile was drawn: a tile drawn before `version` is stale only if one of these covers it
  private readonly changes: Array<{ v: number; box: Box | null }> = [];
  private rz = NaN;              // the render zoom tiles are drawn for now
  private lastZoom = NaN;
  private zoomChanged = 0;
  private clock = 0;
  // for measuring (the bench) and tests
  rendered = 0;

  constructor(private readonly render: StaticRender, private readonly background: string) {}

  // A count that moves on whenever the data under any tile changes (a frame kept from before is stale then).
  get dataVersion(): number { return this.version; }

  // The data under world box `box` changed (null: everywhere, e.g. colours by owner).
  invalidate(box: Box | null = null): void {
    this.version++;
    this.changes.push({ v: this.version, box });
    if (this.changes.length > 400) {
      // too many to track: everything older is simply stale
      this.changes.length = 0;
      this.changes.push({ v: this.version, box: null });
    }
  }

  // Drops every tile (the canvas size or the device pixel ratio changed).
  clear(): void {
    for (const t of this.tiles.values()) this.release(t.canvas);
    this.tiles.clear();
  }

  // Draws the view's static layers on `ctx` (its transform is reset here). Returns true while tiles are still to be
  // drawn (stale, or for a new zoom): the caller should ask for another frame.
  draw(ctx: CanvasRenderingContext2D, v: FrameView): boolean {
    const start = performance.now();
    if (v.zoom !== this.lastZoom) {
      this.lastZoom = v.zoom;
      this.zoomChanged = v.now;
    }
    let pending = false;
    // While the zoom moves (a pinch, a fly, the wheel) the bitmaps are only scaled: nothing is drawn until it has been
    // still for SETTLE_MS, then the bitmaps are drawn sharp for the new zoom.
    const moving = !!v.moving || v.now - this.zoomChanged < SETTLE_MS;
    if (Number.isNaN(this.rz)) this.rz = v.zoom;
    else if (v.zoom !== this.rz) {
      if (!moving) this.rz = v.zoom;   // settled: tiles drawn for exactly this zoom (sharp)
      else pending = true;             // come back to draw it sharp once it settles
    }
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = this.background;
    ctx.fillRect(0, 0, Math.round(v.width * v.dpr), Math.round(v.height * v.dpr));

    const need = this.cover(this.rz, v);
    // the tiles of the settled zoom that are missing or stale, nearest the middle first
    const todo: Array<{ i: number; j: number; d: number; t: RTile | undefined }> = [];
    for (const { i, j, d } of need) {
      const t = this.tiles.get(`${this.rz}/${i}/${j}`);
      if (!t || t.dpr !== v.dpr || this.stale(t)) todo.push({ i, j, d, t });
    }
    todo.sort((a, b) => a.d - b.d);
    // Missing places show another zoom's tiles still here, scaled, meanwhile. Only when there is nothing at all to show
    // (the first map) is every tile drawn at once; otherwise as many as fit in this frame's time, at least one, so a
    // zoom never stalls a frame.
    const missing = need.some(({ i, j }) => !this.tiles.has(`${this.rz}/${i}/${j}`));
    // the nearest other zoom with tiles in view (one only: each layer is a full-screen copy)
    const other = missing ? [...new Set([...this.tiles.values()].map((t) => t.rz))].filter((z) => z !== this.rz)
      .sort((a, b) => Math.abs(a - this.rz) - Math.abs(b - this.rz)).find((z) => this.inView(z, v)) : undefined;
    const others = other === undefined ? [] : [other];
    const shown = need.length > todo.length || todo.some((w) => w.t) || others.length > 0;
    let done = 0;
    for (const w of todo) {
      // moving: nothing drawn (places not yet drawn show the background until it settles), unless nothing at all shows
      if (shown && (moving || (done > 0 && performance.now() - start > BUDGET_MS))) {
        pending = true;
        break;
      }
      this.renderTile(this.rz, w.i, w.j, v.dpr, w.t);
      done++;
    }
    for (const z of others) this.blit(ctx, z, v, false);
    this.blit(ctx, this.rz, v, true);
    this.trim(need.length);
    return pending;
  }

  // Whether any cached tile of zoom rz is in the view.
  private inView(rz: number, v: FrameView): boolean {
    return this.cover(rz, v).some(({ i, j }) => this.tiles.has(`${rz}/${i}/${j}`));
  }

  // The raster tiles of render zoom rz that cover the view, with their distance from its middle (in tiles).
  private cover(rz: number, v: FrameView): Array<{ i: number; j: number; d: number }> {
    const s = TILE * 2 ** rz, k = 2 ** (v.zoom - rz);   // world -> CSS px at rz; rz px -> screen px
    const pcx = v.cx * s, pcy = v.cy * s;              // the middle in rz pixels
    const hw = v.width / 2 / k, hh = v.height / 2 / k;
    const i0 = Math.floor((pcx - hw) / SIZE), i1 = Math.floor((pcx + hw) / SIZE);
    const j0 = Math.floor((pcy - hh) / SIZE), j1 = Math.floor((pcy + hh) / SIZE);
    const out: Array<{ i: number; j: number; d: number }> = [];
    const n = (s / SIZE);   // tiles across the world at rz
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        if (j < 0 || j >= Math.ceil(n) || i < 0 || i >= Math.ceil(n)) continue;
        out.push({ i, j, d: Math.hypot(i + 0.5 - pcx / SIZE, j + 0.5 - pcy / SIZE) });
      }
    }
    return out;
  }

  private stale(t: RTile): boolean {
    if (t.version === this.version) return false;
    const s = TILE * 2 ** t.rz;
    const x0 = (t.i * SIZE) / s, y0 = (t.j * SIZE) / s, x1 = ((t.i + 1) * SIZE) / s, y1 = ((t.j + 1) * SIZE) / s;
    for (let k = this.changes.length - 1; k >= 0; k--) {
      const c = this.changes[k]!;
      if (c.v <= t.version) break;
      if (!c.box || (c.box[0] <= x1 && c.box[2] >= x0 && c.box[1] <= y1 && c.box[3] >= y0)) return true;
    }
    // nothing changed under it: it is as good as new
    t.version = this.version;
    return false;
  }

  private renderTile(rz: number, i: number, j: number, dpr: number, old: RTile | undefined): void {
    const px = Math.round(SIZE * dpr);
    let canvas = old && old.dpr === dpr ? old.canvas : this.pool.pop();
    if (!canvas) canvas = document.createElement("canvas");
    if (canvas.width !== px || canvas.height !== px) {
      canvas.width = px;
      canvas.height = px;
    }
    if (old && old.canvas !== canvas) this.release(old.canvas);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const s = TILE * 2 ** rz;
    const box: Box = [(i * SIZE) / s, (j * SIZE) / s, ((i + 1) * SIZE) / s, ((j + 1) * SIZE) / s];
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = this.background;
    ctx.fillRect(0, 0, SIZE, SIZE);
    ctx.save();
    ctx.beginPath();
    ctx.rect(0, 0, SIZE, SIZE);
    ctx.clip();
    this.render(ctx, rz, box);
    ctx.restore();
    const key = `${rz}/${i}/${j}`;
    this.tiles.set(key, { key, rz, i, j, canvas, version: this.version, dpr, used: ++this.clock });
    this.rendered++;
  }

  // Copies the cached tiles of zoom rz over the view, scaled to the view's zoom. At their own zoom they land on whole
  // device pixels (sharp, no seams between them).
  private blit(ctx: CanvasRenderingContext2D, rz: number, v: FrameView, touch: boolean): void {
    const s = TILE * 2 ** rz, k = 2 ** (v.zoom - rz);
    const size = SIZE * k * v.dpr;                                   // a tile's side on the canvas, device pixels
    // the canvas position of rz pixel 0 (world x 0), device pixels
    let ox = (v.width / 2 - v.cx * s * k) * v.dpr, oy = (v.height / 2 - v.cy * s * k) * v.dpr;
    const exact = Math.abs(k - 1) < 1e-9;
    if (exact) {
      ox = Math.round(ox);
      oy = Math.round(oy);
    }
    ctx.imageSmoothingEnabled = !exact;
    const W = v.width * v.dpr, H = v.height * v.dpr;
    const i0 = Math.floor(-ox / size), i1 = Math.floor((W - ox) / size);
    const j0 = Math.floor(-oy / size), j1 = Math.floor((H - oy) / size);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const t = this.tiles.get(`${rz}/${i}/${j}`);
        if (!t) continue;
        if (touch) t.used = ++this.clock;
        const x = ox + i * size, y = oy + j * size;
        if (exact) ctx.drawImage(t.canvas, x, y);
        // scaled: a hair larger, so no gap shows between neighbours
        else ctx.drawImage(t.canvas, x, y, size + 0.5, size + 0.5);
      }
    }
  }

  // Keeps about twice the view's tiles; the least recently drawn go first (their bitmaps are reused).
  private trim(visible: number): void {
    const max = Math.max(24, visible * 2 + 8);
    if (this.tiles.size <= max) return;
    const list = [...this.tiles.values()].sort((a, b) => a.used - b.used);
    for (let n = 0; n < list.length && this.tiles.size > max; n++) {
      const t = list[n]!;
      this.tiles.delete(t.key);
      this.release(t.canvas);
    }
  }

  private release(c: HTMLCanvasElement): void {
    if (this.pool.length < POOL_MAX) this.pool.push(c);
    else {
      // Safari keeps a canvas's memory until it is collected unless it is shrunk
      c.width = 0;
      c.height = 0;
    }
  }

  // The render zoom bitmaps are drawn for now.
  get zoom(): number {
    return this.rz;
  }

  // The bitmaps' pixels in bytes (cached and spare).
  get bytes(): number {
    let n = 0;
    for (const t of this.tiles.values()) n += t.canvas.width * t.canvas.height * 4;
    for (const c of this.pool) n += c.width * c.height * 4;
    return n;
  }

  get size(): number {
    return this.tiles.size;
  }
}
