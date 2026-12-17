import { dir8, drawClip, type Sprites } from "../kian.js";

import { hasSheet, needSheet, rootOffset } from "./poseSheets.js";

export const layers = ["feet","side","rush","legs","fastlegs","rest","stride","dash","jab","ready","flash","load"].map(n => "layer"+n);
export const wrap = (phase: number): number => (phase % 8 + 8) % 8;

// Rows live in screen space. Combat uses an unquantized unit vector on the isometric ground.
export function pointer(dx: number, dy: number) {
  if (Math.hypot(dx,dy) < 4) return null;
  const x = dx + 2*dy, y = -dx + 2*dy, length = Math.hypot(x,y);
  return { row: dir8(dx,dy)!, vector: [x/length,y/length] as [number,number] };
}

export class Gait {
  travel = 0;
  phase = 0;
  reverse = false;
  advanced = false;
  get row(): number { return (this.travel + (this.reverse ? 4 : 0)) % 8; }
  // the cycle (0..1) moving forward with distance whichever way you face (which leg leads a moving kick)
  get cycles(): number { return (this.reverse ? wrap(4 - this.phase) : this.phase) / 8; }
  advance(dx: number, dy: number, facing: number, running: boolean): void {
    const travel = dir8(dx-dy, (dx+dy)/2);
    if (travel === null) return;
    this.travel = travel;
    this.advanced = true;
    const gap = wrap(travel-facing);
    const reverse = gap > 2 && gap < 6;
    // Opposite heading plus reversed time keeps the same leg supporting the body.
    if (reverse !== this.reverse) this.phase = wrap(4-this.phase);
    this.reverse = reverse;
    this.phase = wrap(this.phase + (reverse ? -1 : 1)*Math.hypot(dx,dy)/(running ? .42 : .16));
  }
}

export interface Motion {
  gait: Gait; facing: number; moving: boolean; running: boolean; armed: boolean;
  now: number; action: string | undefined; frame: number; jab: number; jabRow: number;
}
// Sample the exact hip translation used when baking the 8-frame lower rigs.
// Angular terms are evaluated at the discrete frame, never between two cells.
function join(lower: string, row: number, frame: number) {
  const a = frame * Math.PI / 4;
  const fast = lower === "layerrush" || lower === "layerfastlegs" || lower === "layerfastback";
  const lateral = lower === "layerside" || lower === "layerrush";
  const walk = lower === "layerlegs";
  if (lower === "layerfeet") return { x: 0, y: 0 };
  const x = -(lateral ? 7 : walk ? 6 : 4) * Math.sin(a);
  const z = fast ? 163 - 10 * Math.cos(2*a - .56*Math.PI) : (walk ? 167 : 162) - 5*Math.cos(2*a);
  return rootOffset(row, x, 0, z);
}

export function selectLayers(m: Motion) {
  const { gait, moving, running, armed, facing } = m;
  const gap = wrap(gait.travel - facing);
  const sideways = moving && (gap === 2 || gap === 6);
  const retreat = moving && !sideways && gait.reverse;
  const lower = !moving ? "layerfeet" : sideways ? (running ? "layerrush" : "layerside")
    : retreat ? (running ? "layerfastback" : "layerback") : (running ? "layerfastlegs" : "layerlegs");
  // All eight angles are unique. To traverse left, reverse the lateral foot
  // cycle, with no texture reflection and no change to the aiming arm.
  const cycle = gait.cycles * 8;
  const leg = moving ? Math.floor(sideways && gap === 6 ? wrap(4 - cycle) : cycle) : 0;
  const row = moving && !sideways ? gait.row : facing;
  const punching = !armed && m.jab >= 0 && m.jab < .5;
  const upper = armed ? m.action === "pistolreload" ? "layerload" : m.action === "pistolfire" ? "layerflash" : "layerready"
    : punching ? "layerjab" : moving ? running ? "layerdash" : "layerstride" : "layerrest";
  const arm = upper === "layerready" ? Math.floor(m.now * 6) % 8 : armed ? m.frame
    : punching ? m.jab * 18 : retreat ? Math.floor(gait.phase) : leg;
  return { lower, upper, leg, arm, row, face: punching ? m.jabRow : facing, ...join(lower, row, leg) };
}

export function drawLayers(ctx: CanvasRenderingContext2D, s: Sprites, m: Motion, x: number, y: number, h: number): boolean {
  const p = selectLayers(m);
  if (!hasSheet(s, p.upper)) return false;
  if (!needSheet(s, p.lower)) {
    // Preserve the old reversed gait while the dedicated retreat sheet decodes.
    if (p.lower !== "layerback" && p.lower !== "layerfastback") return false;
    p.lower = m.running ? "layerfastlegs" : "layerlegs";
    if (!hasSheet(s, p.lower)) return false;
    p.leg = Math.floor(m.gait.phase);
    Object.assign(p, join(p.lower, p.row, p.leg));
  }
  drawClip(ctx, s, p.lower, p.row, p.leg, x, y, h);
  return drawClip(ctx, s, p.upper, p.face, p.arm, x + h*p.x, y + h*p.y, h);
}
