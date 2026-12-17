import { drawClip, type Sprites } from "../kian.js";
import { drawLayers, type Motion } from "./layers.js";
import { hasSheet, needSheet } from "./poseSheets.js";

// Each lead and each viewing angle has its own planted foot. The animated
// root already carries the weight shift, so no extra screen-space jump.
export function drawMovingKick(
  ctx: CanvasRenderingContext2D, s: Sprites, m: Motion, x: number, top: number, h: number,
  phase: number, lead: number
): boolean {
  if (phase <= .03 || phase >= .97) return drawLayers(ctx, s, m, x, top, h);
  const name = (m.running ? "runkick" : "walkkick") + (lead === 5 ? "5" : "1");
  const clip = needSheet(s, name) ? name : "kick";
  if (!hasSheet(s, clip)) return drawLayers(ctx, s, m, x, top, h);
  const last = Math.max(0, Math.round(s.clips![clip]!.naturalWidth / 294) - 1);
  return drawClip(ctx, s, clip, m.facing, Math.round(phase * last), x, top, h);
}
