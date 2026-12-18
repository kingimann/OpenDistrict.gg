// One cell of a big sprite sheet, drawn small: the vehicle sheets are 2048 x 896 (eight 512 x 448 views), and drawing
// a cell of one scaled down every frame is slow where the browser cannot keep the whole sheet on the GPU (it is
// resampled from main memory each time). So each cell is cut out once at the size it is drawn on the canvas's own
// pixels (again when the zoom changes that by more than a few per cent), as a small ImageBitmap, and copied from
// there. Until a cut is ready (it is made off the main thread) the cell is drawn from the sheet as before.
const STEP = Math.log(1.03);
interface Cut { bmp: ImageBitmap | null; w: number; h: number; used: number }
const cuts = new Map<string, Cut>();
const ids = new WeakMap<HTMLImageElement, number>();
let nextId = 1, clock = 0;
const MAX = 160;

function evict(): void {
  if (cuts.size <= MAX) return;
  const old = [...cuts.entries()].filter(([, c]) => c.bmp).sort((a, b) => a[1].used - b[1].used).slice(0, cuts.size - MAX + 16);
  for (const [k, c] of old) { c.bmp?.close(); cuts.delete(k); }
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
  const key = `${id}:${sx}:${sy}:${q}`;
  let cut = cuts.get(key);
  if (!cut) {
    const w = Math.max(1, Math.round(Math.exp(q * STEP))), h = Math.max(1, Math.round(w * sh / sw));
    cut = { bmp: null, w, h, used: 0 };
    cuts.set(key, cut);
    const c = cut;
    createImageBitmap(im, sx, sy, sw, sh, { resizeWidth: w, resizeHeight: h, resizeQuality: "high" })
      .then((b) => { if (cuts.get(key) === c) c.bmp = b; else b.close(); evict(); }, () => undefined);   // (failed: drawn from the sheet)
  }
  cut.used = ++clock;
  if (cut.bmp) ctx.drawImage(cut.bmp, dx, dy, dw, dh);
  else ctx.drawImage(im, sx, sy, sw, sh, dx, dy, dw, dh);
}
