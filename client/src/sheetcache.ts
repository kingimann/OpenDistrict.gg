// One cell of a big sprite sheet, drawn small: the vehicle sheets are 2048 x 896 (eight 512 x 448 views), and drawing
// a cell of one scaled down every frame is slow where the browser cannot keep the whole sheet on the GPU (it is
// resampled from main memory each time). So each cell is cut out once at the size it is drawn on the canvas's own
// pixels (again when the zoom changes that by more than a few per cent), as a small ImageBitmap, and copied from
// there.
// The cuts are made from the sheet's file (a Blob), not its <img>: a cut from an <img> decodes the whole sheet on the
// main thread whenever the browser has dropped its decoded copy, which while zooming (a new cut every few per cent)
// was a 100-300 ms hitch. From a Blob the decode happens off the main thread. While a cell's cut at the new size is
// being made, the nearest cut it already has is drawn scaled (a few per cent off for a frame or two, which does not
// show); only a cell that has none yet is drawn from the sheet.
const STEP = Math.log(1.03);
interface Cut { bmp: ImageBitmap | null; w: number; h: number; used: number; cell: string; q: number }
const cuts = new Map<string, Cut>();
const cells = new Map<string, Map<number, Cut>>();   // a cell's cuts by size step
const busy = new Set<string>();                        // cells with a cut being made (one at a time each)
const ids = new WeakMap<HTMLImageElement, number>();
const files = new WeakMap<HTMLImageElement, { src: string; blob: Blob | null; done: boolean }>();
let nextId = 1, clock = 0;
const MAX = 160;

function forget(k: string, c: Cut): void {
  c.bmp?.close(); cuts.delete(k);
  const m = cells.get(c.cell);
  if (m) { m.delete(c.q); if (!m.size) cells.delete(c.cell); }
}
function evict(): void {
  if (cuts.size <= MAX) return;
  const old = [...cuts.entries()].filter(([, c]) => c.bmp).sort((a, b) => a[1].used - b[1].used).slice(0, cuts.size - MAX + 16);
  for (const [k, c] of old) forget(k, c);
}
// The sheet's file, fetched once (from the HTTP cache: the <img> loaded it). Null while it comes, or when it cannot.
function file(im: HTMLImageElement): { blob: Blob | null; done: boolean } {
  const src = im.currentSrc || im.src;
  let f = files.get(im);
  if (!f || f.src !== src) {
    const g = { src, blob: null as Blob | null, done: typeof fetch !== "function" };
    files.set(im, g);
    if (!g.done) fetch(src).then((r) => (r.ok ? r.blob() : null)).then((b) => { g.blob = b; g.done = true; }, () => { g.done = true; });
    f = g;
  }
  return f;
}

export function drawCell(ctx: CanvasRenderingContext2D, im: HTMLImageElement, sx: number, sy: number, sw: number, sh: number,
  dx: number, dy: number, dw: number, dh: number): void {
  const m = ctx.getTransform();
  if (m.b || m.c || typeof createImageBitmap !== "function" || dw <= 0 || dh <= 0) { ctx.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh); return; }
  const d = Math.abs(m.a), tw = dw * d;
  // (sizes in 3 % steps: a zoom that moves a little keeps its cut)
  const q = Math.round(Math.log(Math.max(1, tw)) / STEP);
  let id = ids.get(im);
  if (!id) { id = nextId++; ids.set(im, id); }
  const cell = `${id}:${sx}:${sy}`, key = `${cell}:${q}`;
  let cut = cuts.get(key);
  const have = cells.get(cell);
  if (!cut && !busy.has(cell)) {
    // (the first cut of a cell is made at once, from the file if it has come, else from the <img> as before: until
    // then the cell is drawn from the whole sheet, the slow way; a new size of a cell that has a cut waits for the
    // file to come, the nearest cut standing in meanwhile; a file that could not be fetched: from the <img>)
    const f = file(im);
    if (f.done || !have || ![...have.values()].some((c) => c.bmp)) {
      const w = Math.max(1, Math.round(Math.exp(q * STEP))), h = Math.max(1, Math.round(w * sh / sw));
      const c: Cut = { bmp: null, w, h, used: 0, cell, q };
      cut = c;
      cuts.set(key, c);
      let m2 = cells.get(cell);
      if (!m2) cells.set(cell, (m2 = new Map()));
      m2.set(q, c);
      busy.add(cell);
      // (from the file when there is one: decoded off the main thread; else from the <img> as before)
      (f.blob ? createImageBitmap(f.blob, sx, sy, sw, sh, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" })
        : createImageBitmap(im, sx, sy, sw, sh, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" }))
        .then((b) => { if (cuts.get(key) === c) c.bmp = b; else b.close(); evict(); },
          () => { if (cuts.get(key) === c) forget(key, c); })   // (failed: drawn from the sheet)
        .finally(() => busy.delete(cell));
    }
  }
  if (cut) cut.used = ++clock;
  let use = cut?.bmp ? cut : null;
  if (!use) {
    // the nearest size this cell already has
    const m2 = cells.get(cell);   // (as `have`, plus a cut just started)
    if (m2) for (const c of m2.values()) if (c.bmp && (!use || Math.abs(c.q - q) < Math.abs(use.q - q))) use = c;
    if (use) use.used = clock;
  }
  if (use) ctx.drawImage(use.bmp!, dx, dy, dw, dh);
  else ctx.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh);
}
