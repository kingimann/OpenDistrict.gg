import type { Sprites } from "../kian.js";
import { drawBaseJump } from "./baseJump.js";

// The jump (the owner's Jump pack), drawn from the base character's split jump layers (baseJump.ts). px and py are the
// ground contact; the renderer supplies the lift exactly once. phase 0-1 over the 0.8 s clip; facing and travel are rows.
export function drawJump(ctx: CanvasRenderingContext2D, s: Sprites | null,
  px: number, py: number, h: number, phase: number, facing: number, travel: number, gait: number,
  moving: boolean, run: number, weapon: string): boolean {
  return !!s && drawBaseJump(ctx, s, px, py, h, phase, facing, travel, gait, moving, run, weapon);
}
