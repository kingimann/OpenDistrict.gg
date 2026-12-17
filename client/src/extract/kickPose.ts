import { drawClip, type Sprites } from "../kian.js";
import { drawLayers, selectLayers, type Motion } from "./layers.js";

// Both kick sheets have a long planted section. Use the live step for the
// contacts and carry just the knee lift, strike and recoil through a short hop.
// The game owns ground travel and the shadow. This only changes the pose.
export function drawMovingKick(
  ctx: CanvasRenderingContext2D, s: Sprites, m: Motion, x: number, top: number, h: number,
  phase: number, lead: number
): boolean {
  const u = (phase - .125) / .75;
  if (u <= 0 || u >= 1) return drawLayers(ctx, s, m, x, top, h);

  const available = (name: string) => s.clips?.[name]?.naturalWidth && (!s.wear || s.masks?.[name]?.naturalWidth);
  const moving = (m.running ? "runkick" : "walkkick") + (lead === 5 ? 5 : 1);
  const clip = available(moving) ? moving : "kick";
  if (!available(clip)) return drawLayers(ctx, s, m, x, top, h);

  // The compact sheet (including the female stock body) has 9 frames instead
  // of 17. Its extension is frame 4. Both strikes peak at phase .5.
  const compact = clip === "kick";
  const frame = Math.round(compact ? 1 + 6 * u : 4 + 8 * u);
  const mirror = compact && lead === 5;
  const row = mirror ? (8 - m.facing) % 8 : m.facing;
  const arc = 4 * u * (1 - u);
  const lift = (m.running ? .15 : .115) * arc;

  // Match the torso's lean and bob at the two handoffs. The kick has its own
  // lean at full extension. Pivot at the feet, never around the cell centre.
  const contact = (1 - arc) ** 2;
  const step = selectLayers(m);
  const tilt = (m.running ? .1 : -.02) * Math.sin(m.facing * Math.PI / 4) * contact;
  ctx.save();
  ctx.translate(x + h * step.x * contact, top + h * (1 + step.y * contact - lift));
  ctx.rotate(tilt);
  if (mirror) ctx.scale(-1, 1);
  const drawn = drawClip(ctx, s, clip, row, frame, 0, -h, h);
  ctx.restore();
  return drawn;
}
