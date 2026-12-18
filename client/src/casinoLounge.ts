// The lounge sofa's sitting down and getting up (the casino's tables use the casino motion pack instead: casinoSit.ts).
// Sitting down at a casino seat and getting up again (owner, 2026-12-18: "the animation where player sits down and
// gets up at the casino table isnt there"). There is no sitting clip in the 3D character's pack, so it is made from the
// clips the model has (art/people/<body>-walk, -stand and -tocrouch): the last steps to the chair, a turn to face the
// table, then the stand-to-crouch clip lowers the hips onto the cushion, where the seated figure of casinoChairs.ts
// (the model cut at the hips) takes over. Getting up is the same played backwards: the crouch rises to standing, a turn,
// and a step away. One timeline for the floor (casinoFloor.ts) and the table view (casinoRoom.ts), for you and for the
// other players. Changes of action and direction fade through blend.ts, and the crouch's frames are cross-faded, so the
// 6-frame clip moves smoothly over the 0.8 s.
import { Blend } from "./blend.js";
import { dir8, drawClip, pose, sideOfRow, type Sprites } from "./kian.js";
import type { ChairMove } from "./casinoChairs.js";

/** How long sitting down takes, and getting up (seconds). */
export const SIT_SECONDS = 0.8;
const WALK = 0.34;      // the share of the timeline spent on the last steps, when the figure walks in (the table view)
const LOWER = 0.88;     // the crouch is done here; the seated figure fades in over the end
const STRIDE = 40;      // how far to the side the last steps start, in the chair's units (casinoChairs.ts)
const clamp = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (v: number): number => clamp(v) ** 2 * (3 - 2 * clamp(v));

/** Where a figure is at k (0: standing, 1: seated) on the way down, or (played backwards) on the way up. */
export interface SitStep { walking: boolean; side: number; fwd: number; crouch: number; seat: number }
export function sitStep(k: number, walkIn: boolean): SitStep {
  const w = walkIn ? clamp(k / WALK) : 1, from = walkIn ? WALK : 0;
  const crouch = smooth((k - from) / (LOWER - from));
  return { walking: walkIn && w < 1, side: STRIDE * (1 - smooth(w)), fwd: 24 - 14 * crouch, crouch, seat: smooth((k - .72) / .28) };
}
/** The side the last steps come from, for a chair facing `face` (-1 .. 1, casinoChairs.ts): the camera's side. */
export function sideSign(face: number): number { return Math.sin(Math.min(1, Math.max(-1, face)) * Math.PI / 2) * .43 < -.001 ? -1 : 1; }
/** The row a figure walks in (sitting down: toward the chair; getting up: away from it). */
export function walkRow(face: number, down: boolean): number {
  const a = Math.min(1, Math.max(-1, face)) * Math.PI / 2, s = sideSign(face) * (down ? -1 : 1);
  return dir8(s * Math.cos(a), s * Math.sin(a) * .43) ?? 0;
}
/** Where the feet are on the screen at k, from the chair's cushion, for a chair `size` tall (casinoChairs.ts paintChair). */
export function feetAt(face: number, size: number, k: number, walkIn: boolean): [number, number] {
  const a = Math.min(1, Math.max(-1, face)) * Math.PI / 2, u = Math.sin(a), v = Math.cos(a), st = sitStep(k, walkIn), l = sideSign(face);
  const sc = size / 175;
  return [(st.fwd * u + st.side * l * v) * sc, (51 - st.fwd * v * .48 + st.side * l * u * .43) * sc];
}

/** One figure's sitting or rising pictures: a 168 x 252 cell, feet at (84, 237), 228 tall (as casinoCast.ts castPortrait). */
export class SitFigure {
  readonly im = document.createElement("canvas");
  private blend = new Blend();
  constructor() { this.im.width = 168; this.im.height = 252; }
  /** The pose at k for a chair facing `face`, the seated figure facing `row`; null while the pictures load. */
  move(sp: Sprites, face: number, row: number, k: number, down: boolean, walkIn: boolean, t: number, q0?: number): ChairMove | null {
    const st = sitStep(k, walkIn);
    const c = this.im.getContext("2d")!;
    c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, 168, 252); c.imageSmoothingQuality = "high";
    const H = 228, top = 237 - H;
    const drew = this.blend.draw(c, 84, 237, H, (g) => {
      if (st.walking) {
        const r = walkRow(face, down), { img, w } = pose(sp, true, r, sideOfRow(r, 0), t * 8 / .9, t, H);
        g.drawImage(img, 84 - w / 2, top, w, H);
        return "walk:" + r;
      }
      const im = sp.clips?.["tocrouch"];
      if (im?.naturalWidth) {
        // the crouch's frames, the one after cross-faded in, so six frames read as one movement
        const n = Math.max(1, Math.round(im.naturalWidth / 294)), f = st.crouch * (n - 1), f0 = Math.floor(f), mix = f - f0;
        drawClip(g, sp, "tocrouch", row, f0, 84, top, H);
        if (mix > .02 && f0 + 1 < n) { const a = g.globalAlpha; g.globalAlpha = a * mix; drawClip(g, sp, "tocrouch", row, f0 + 1, 84, top, H); g.globalAlpha = a; }
      } else {
        const img = sp.stand8?.[row] ?? sp.still[0];
        if (!img) return null;
        const w = sp.w8 ? H * sp.w8 / sp.h : H * sp.w / sp.h;
        g.drawImage(img, 84 - w / 2, top, w, H);
      }
      return "sit:" + row;
    });
    return drew ? { im: this.im, side: st.side * sideSign(face), fwd: st.fwd, crouch: st.crouch, seat: st.seat, q0 } : null;
  }
}
