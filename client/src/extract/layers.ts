import { dir8, drawClip, type Sprites } from "../kian.js";

import { hasSheet, needSheet, rootOffset } from "./poseSheets.js";

export const layers = ["feet","side","rush","legs","fastlegs","rest","stride","dash","jab","ready","flash","load"].map(n => "layer"+n);
export const wrap = (phase: number): number => (phase % 8 + 8) % 8;

// Rows live in screen space. Combat uses an unquantized unit vector on the isometric ground.
// fit() locks the player to this screen point. It is invariant to the
// simulation step, even if the camera matrix still belongs to the last frame.
export function playerAim(mx:number,my:number,w:number,h:number,tile:number,z:number,previous?:number) {
  return pointer(mx-w/2,my-h*.56+z*tile*.56,previous);
}
export function pointer(dx: number, dy: number, previous?:number) {
  if (Math.hypot(dx,dy) < 4) return null;
  const x = dx + 2*dy, y = -dx + 2*dy, length = Math.hypot(x,y);
  // A four-degree buffer on either side of a sector boundary applies only
  // to sprite choice. Projectiles still use the precise unit ground vector.
  const angle=Math.atan2(dx,dy)*4/Math.PI;
  const keep=previous!==undefined && Math.abs(wrap(angle-previous+4)-4)<.5+4/45;
  return { row: keep ? previous! : dir8(dx,dy)!, vector: [x/length,y/length] as [number,number] };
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

const smooth = (x: number) => x*x*(3 - 2*x);

// Only the local presentation follows this clock. Physics, aim, attacks and
// networking keep the original distance-based Gait, including its support foot.
export class VisualGait extends Gait {
  private weight = 0;
  private sprint = 0;
  private previous = 0;
  private displayed = 2;
  private leaving = false;
  private from = 2;
  private plant = 2;
  private landing = 0;
  private vx = 0;
  private vy = 1;
  private startX = 0;
  private startY = 1;
  private turn = 1;
  // The feet can change direction under a steady torso. Opposite directions
  // pass through a short stance, without rotating the aim through 180 degrees.
  get footTravel(): number { return wrap(Math.atan2(this.vx, this.vy) * 4 / Math.PI); }
  get footGain(): number { return Math.min(1, Math.hypot(this.vx, this.vy)); }
  get legStride(): number { return this.stride * this.footGain; }
  get stride(): number { return smooth(this.weight); }
  get speed(): number { return smooth(this.sprint); }
  get moving(): boolean { return this.weight > 0; }
  get running(): boolean { return this.speed > .52 && this.stride > .45; }

  step(dt: number, raw: Gait, moving: boolean, running: boolean, interrupt = false): void {
    const elapsed = Math.max(0, dt);
    const cycle = 8 * raw.cycles;
    // This delta is continuous across reverse and phase wrapping.
    const distance = wrap(cycle - this.previous + 4) - 4;
    this.previous = cycle;
    const rad = raw.travel * Math.PI / 4;
    const x = Math.sin(rad), y = Math.cos(rad);
    if (interrupt || this.weight === 0) this.turn = 1;
    else if (raw.travel !== this.travel) {
      this.startX = this.vx; this.startY = this.vy; this.turn = 0;
    }
    this.turn = Math.min(1, this.turn + elapsed / .108);
    const w = smooth(this.turn);
    this.vx = this.startX * (1 - w) + x * w;
    this.vy = this.startY * (1 - w) + y * w;
    if (interrupt) {
      this.weight = this.sprint = 0;
      this.leaving = false;
      this.displayed = 2 + 4*Math.round((cycle - 2) / 4);
    } else if (moving) {
      this.leaving = false;
      this.displayed = wrap(this.displayed + distance);
      this.weight = Math.min(1, this.weight + elapsed/.105);
    } else if (this.weight > 0) {
      if (!this.leaving) {
        this.leaving = true;
        this.from = this.displayed;
        // Cells 2 and 6 have the smallest shoe separation and neutral arm swing.
        this.plant = 2 + 4*Math.floor(this.from/4);
        this.landing = this.weight;
      }
      this.weight = Math.max(0, this.weight - elapsed / .14);
      this.displayed = this.plant + (this.from - this.plant)*smooth(this.weight/this.landing);
    }
    this.sprint = !interrupt && moving && running ? Math.min(1,this.sprint + elapsed/.15)
      : Math.max(0,this.sprint - elapsed/.115);
    this.reverse = raw.reverse;
    this.travel = raw.travel;
    this.advanced = raw.advanced;
    this.phase = this.reverse ? wrap(4 - this.displayed) : this.displayed;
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
  const baseSample = sideways && gap === 6 ? wrap(4 - cycle) : cycle;
  const visual = gait instanceof VisualGait ? gait : null;
  // On a turn, choose a single baked stance near the support foot.
  const support = 2 + 4*Math.floor(baseSample/4);
  const sample = visual ? support + (baseSample-support)*visual.legStride : baseSample;
  const leg = moving ? visual ? Math.round(sample) % 8 : Math.floor(sample) : 0;
  const row = moving && !sideways ? gait.row : facing;
  const punching = !armed && m.jab >= 0 && m.jab < .5;
  const upper = armed ? m.action === "pistolreload" ? "layerload" : m.action === "pistolfire" ? "layerflash" : "layerready"
    : punching ? "layerjab" : moving ? running ? "layerdash" : "layerstride" : "layerrest";
  const arm = upper === "layerready" ? Math.floor(m.now * 6) % 8 : armed ? m.frame
    : punching ? m.jab * 18 : retreat ? Math.floor(gait.phase) : leg;
  const offset = join(lower, row, leg);
  if (visual) {
    // Move only the torso anchor. A single lower-body cell stays sharp, and
    // the correction stays in the overlap at the belt of the two layers.
    const walk = sideways ? "layerside" : retreat ? "layerback" : "layerlegs";
    const fast = sideways ? "layerrush" : retreat ? "layerfastback" : "layerfastlegs";
    const a = join(walk, row, sample), b = join(fast, row, sample);
    const breath = upper === "layerrest" ? .0025*Math.sin(2.42*m.now) : 0;
    for (const k of ["x","y"] as const) {
      const sink = visual.stride * (1 - visual.legStride) * .009;
      const target = (a[k] + (b[k] - a[k])*visual.speed)*visual.legStride + (k === "y" ? breath + sink : 0);
      offset[k] += Math.max(-.014, Math.min(.014, target - offset[k]));
    }
  }
  // (the fractional frames, for frame blending in drawClip: the legs' place in the stride, the ready arm's breath)
  const legF = moving ? ((visual ? sample : baseSample) % 8 + 8) % 8 : 0, armF = upper === "layerready" ? (m.now * 6) % 8 : arm;
  return { lower, upper, leg, arm, legF, armF, row, face: punching ? m.jabRow : facing, ...offset };
}

// Whole-body sheets for moving one way while facing (aiming) another. The strafe and retreat sheets are unarmed, so
// with the pistol out the split layers below keep the aimed gun over the sideways or backward legs; the pistol's own
// whole-body sheets cover firing and reloading on the move straight ahead (walkshoot, runshoot, walkreload,
// runreload). Anything else (diagonals, a punch, another action) is left to the layers: one owner per pose.
export type Side = "" | "left" | "right" | "back";
// gap: the travel row less the facing row (0..7). Two rows round is a strafe: travel = facing + 2 is the body's own
// left (as the "left" sheets, e.g. crouchwalkleft); three to five rows is backward.
export function sideOf(gap: number): Side {
  const g = wrap(Math.round(gap));
  return g === 2 ? "left" : g === 6 ? "right" : g >= 3 && g <= 5 ? "back" : "";
}
const STRAFE = ["strafeleft","straferight","walkback","runstrafeleft","runstraferight","runback"];
const SHOOT = ["walkshoot","runshoot","walkreload","runreload"];
export function bodySheet(m: Motion): { key: string; row: number; frame: number } | null {
  if (!m.moving) return null;
  const side = sideOf(m.gait.travel - m.facing);
  if (m.armed) {
    const act = m.action === "pistolfire" ? "shoot" : m.action === "pistolreload" ? "reload" : "";
    if (side || !act) return null;
    return { key: (m.running ? "run" : "walk") + act, row: m.facing, frame: Math.max(0, m.frame) };
  }
  if (!side || m.action || (m.jab >= 0 && m.jab < .5)) return null;
  const key = side === "back" ? (m.running ? "runback" : "walkback") : (m.running ? "runstrafe" : "strafe") + side;
  // the cycle grows with distance whichever way the body faces (a retreat runs its own sheet forward)
  return { key, row: m.facing, frame: wrap(m.gait.cycles * 8) };
}
// Draws bodySheet()'s pick; its blend state, or null (nothing to draw, or the sheet is still loading).
export function drawBodySheet(ctx: CanvasRenderingContext2D, s: Sprites, m: Motion, x: number, y: number, h: number): string | null {
  if (!m.moving) return null;
  // (the family, so the next change is ready; the strafes once the body first faces off its path)
  if (m.armed || wrap(m.gait.travel - m.facing) !== 0) for (const n of m.armed ? SHOOT : STRAFE) needSheet(s, n);
  const p = bodySheet(m);
  if (!p || !needSheet(s, p.key)) return null;
  return drawClip(ctx, s, p.key, p.row, p.frame, x, y, h) ? `${p.key}:${p.row}` : null;
}

export function drawLayers(ctx: CanvasRenderingContext2D, s: Sprites, m: Motion, x: number, y: number, h: number): boolean {
  const p = selectLayers(m);
  if (!hasSheet(s, p.upper)) return false;
  let swapped = false;
  if (!needSheet(s, p.lower)) {
    swapped = true;
    // Preserve the old reversed gait while the dedicated retreat sheet decodes.
    if (p.lower !== "layerback" && p.lower !== "layerfastback") return false;
    p.lower = m.running ? "layerfastlegs" : "layerlegs";
    if (!hasSheet(s, p.lower)) return false;
    p.leg = Math.floor(m.gait.phase);
    Object.assign(p, join(p.lower, p.row, p.leg));
  }
  drawClip(ctx, s, p.lower, p.row, swapped ? p.leg : p.legF, x, y, h, true);
  return drawClip(ctx, s, p.upper, p.face, p.upper === "layerready" ? p.armF : p.arm, x + h*p.x, y + h*p.y, h, p.upper === "layerready");
}
