// Smooth changes between a character's animations (owner: "make the animations transitions more smooth"). A character
// is drawn into a small canvas of its own each frame; when what it is doing changes (idle to walk, walk to run, standing
// to crouching, a punch, a turn to another of the 8 directions), the last frame it showed fades out under the new one
// over a moment, instead of the picture jumping. The sheets stay as they are; this only blends two frames.
//
// Use: const blend = new Blend(); then each frame
//   blend.draw(ctx, feetX, feetY, height, (c) => { ...draw on c exactly as on the scene...; return "walk:" + row; });
// The callback names what it drew (the action and the direction): a new name starts a fade. It returns null when it
// drew nothing.

/** How long a change takes to fade (seconds); a turn on the spot is quicker than a change of action. */
export const BLEND_SECONDS = 0.14, TURN_SECONDS = 0.09, SOFT_SECONDS = 0.22;

interface Box { ox: number; oy: number; w: number; h: number }

export class Blend {
  private next = document.createElement("canvas");
  private cur = document.createElement("canvas");
  private prev = document.createElement("canvas");
  private state = "";
  private fadeFrom = -1;
  private fadeLen = BLEND_SECONDS;
  private soft = false;   // (a true cross-fade: the new pose fades in over the old one)
  private curBox: Box = { ox: 0, oy: 0, w: 0, h: 0 };
  private prevBox: Box = { ox: 0, oy: 0, w: 0, h: 0 };

  /** Draws the character, fading from its last action when it changed; true when it drew anything. */
  draw(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, paint: (c: CanvasRenderingContext2D) => string | null): boolean {
    const now = performance.now() / 1000;
    // the scene's scale (device pixels and zoom), so the little canvas is as sharp as the scene
    const m = ctx.getTransform(), s = Math.min(2, Math.max(0.25, Math.hypot(m.a, m.b)));   // (at most twice the scene unit: zoomed in on a sharp screen it was up to 4x, 16 times the pixels for every character, owner: "the game lags")
    const w = Math.ceil(h * 2.2), hh = Math.ceil(h * 1.7), ox = w / 2, oy = hh - h * 0.35;   // (room for a lunge, a fall, a gun)
    const pw = Math.ceil(w * s), ph = Math.ceil(hh * s);
    if (this.next.width !== pw || this.next.height !== ph) { this.next.width = pw; this.next.height = ph; }
    const c = this.next.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, pw, ph);
    c.setTransform(s, 0, 0, s, (ox - x) * s, (oy - y) * s);   // (the callback draws at the scene's coordinates)
    const state = paint(c);
    c.setTransform(1, 0, 0, 1, 0, 0);
    if (state === null) return false;
    const box: Box = { ox, oy, w, h: hh };
    if (state !== this.state) {
      // the frame on screen until now fades out; but a change that comes while a fade is still young (turning
      // through several directions, a stride that flips state) keeps the fade it has, so nothing restarts and flickers
      if (this.state && (this.fadeFrom < 0 || now - this.fadeFrom > this.fadeLen * 0.6)) {
        [this.prev, this.cur] = [this.cur, this.prev];
        this.prevBox = this.curBox;
        this.fadeFrom = now;
        this.fadeLen = this.state.split(":")[0] === state.split(":")[0] ? TURN_SECONDS : BLEND_SECONDS;   // (a turn)
        // out of a hand action (a throw, drawing or putting away a weapon: handActions.ts) into the body's own pose, whose
        // arms and torso sit differently: the new pose fades in over the old, so the hand-over does not snap (owner: "it
        // skips a frame after going back to holding his weapon")
        this.soft = this.state.startsWith("hand-") && !state.startsWith("hand-");
        if (this.soft) this.fadeLen = SOFT_SECONDS;
      }
      this.state = state;
    }
    // this frame becomes the current one
    [this.cur, this.next] = [this.next, this.cur];
    this.curBox = box;
    const k = this.fadeFrom < 0 ? 1 : Math.min(1, (now - this.fadeFrom) / this.fadeLen);
    const keep = ctx.globalAlpha;
    if (k < 1) {
      // the old frame fades out behind the new one (only where the new pose does not cover it); the new one is always
      // drawn solid, so the character never dims or flickers (owner: "the character is flashy and flickery")
      const b = this.prevBox;
      if (this.soft) {
        // the old pose stays solid underneath until the new one, rising quickly, covers it
        const e = k * k * (3 - 2 * k);
        ctx.globalAlpha = keep * (1 - e);
        ctx.drawImage(this.prev, x - b.ox, y - b.oy, b.w, b.h);
        ctx.globalAlpha = keep * Math.min(1, 0.25 + e);
        ctx.drawImage(this.cur, x - ox, y - oy, w, hh);
        ctx.globalAlpha = keep;
        return true;
      }
      ctx.globalAlpha = keep * (1 - k) * 0.7;
      ctx.drawImage(this.prev, x - b.ox, y - b.oy, b.w, b.h);
      ctx.globalAlpha = keep;
    }
    ctx.drawImage(this.cur, x - ox, y - oy, w, hh);
    return true;
  }

  private tick = 0;
  /** For a character whose state is known before it is drawn (zombies): while nothing is changing it is painted straight
   *  onto the scene, and only every third frame through the little canvas (which keeps the snapshot a change fades
   *  from, at most two frames old); a change and its fade go the full way. Saves a canvas clear and copy per character
   *  per frame (owner: "the game lags"). */
  drawKnown(ctx: CanvasRenderingContext2D, x: number, y: number, h: number, state: string, paint: (c: CanvasRenderingContext2D) => void): boolean {
    const now = performance.now() / 1000;
    const settled = state === this.state && (this.fadeFrom < 0 || now - this.fadeFrom >= this.fadeLen);
    if (settled && (++this.tick % 3) !== 0) { paint(ctx); return true; }
    return this.draw(ctx, x, y, h, (c) => { paint(c); return state; });
  }

  /** Forget the last frame (a teleport, a new scene): the next change does not fade. */
  reset(): void { this.state = ""; this.fadeFrom = -1; }
}
