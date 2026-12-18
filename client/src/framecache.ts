// A full-screen layer kept from the last frame (owner: "low frame rate everywhere"). Some scenes redraw every frame
// while only a small part of the picture moves (the city map's character idling or walking with the view still): the
// rest (copying the map's bitmaps, the greyed-out locked land and its glowing border, raid zones, places) is the same
// as the frame before. While a frame's key is the same as the last frame's, that part is drawn once into this layer
// and then copied, one drawImage a frame; a new key (the view moved, the data changed) draws straight onto the canvas
// as before, so panning and zooming cost what they did.
export class FrameCache {
  static readonly SETTLE = 4;
  private cv: HTMLCanvasElement | null = null;
  private key = "";    // what the layer holds ("": nothing usable)
  private last = "";   // the last frame's key
  private same = 0;    // frames in a row it has been the same
  // Draws `paint` onto ctx (whose canvas is w x h CSS pixels at dpr), through the layer when `key` (non-empty) is the
  // same as the last few frames'. `paint` draws as on the canvas itself and returns whether what it drew may be kept (false
  // while it is still filling in, e.g. bitmaps still to draw).
  draw(ctx: CanvasRenderingContext2D, key: string, w: number, h: number, dpr: number, paint: (c: CanvasRenderingContext2D) => boolean): void {
    // (kept once the key has held for a few frames: a pan or a zoom, with a still frame or two between its steps,
    // draws straight on as before, without making a layer it would throw away)
    this.same = key !== "" && key === this.last ? this.same + 1 : 0;
    this.last = key;
    const still = this.same >= FrameCache.SETTLE;
    // (a frame still filling in, e.g. bitmaps still to draw, is not kept, and the count starts again)
    if (!still) { this.key = ""; if (!paint(ctx)) this.same = 0; return; }
    const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
    if (this.key !== key || !this.cv || this.cv.width !== pw || this.cv.height !== ph) {
      if (!this.cv) this.cv = document.createElement("canvas");
      if (this.cv.width !== pw || this.cv.height !== ph) { this.cv.width = pw; this.cv.height = ph; }
      const c = this.cv.getContext("2d");
      if (!c) { this.key = ""; paint(ctx); return; }
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, pw, ph);
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (paint(c)) this.key = key;
      else { this.key = ""; this.same = 0; }
    }
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = "copy";   // (the layer is the whole picture under what moves: it replaces the canvas)
    ctx.drawImage(this.cv, 0, 0);
    ctx.restore();
  }
  // Frees the layer (the scene is hidden).
  drop(): void { this.cv = null; this.key = ""; this.last = ""; this.same = 0; }
}
