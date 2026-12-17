import { dir8, drawClip, type Sprites } from "../kian.js";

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
  get row(): number { return (this.travel + (this.reverse ? 4 : 0)) % 8; }
  // the cycle (0..1) moving forward with distance whichever way you face (which leg leads a moving kick)
  get cycles(): number { return (this.reverse ? wrap(4 - this.phase) : this.phase) / 8; }
  advance(dx: number, dy: number, facing: number, running: boolean): void {
    const travel = dir8(dx-dy, (dx+dy)/2);
    if (travel === null) return;
    this.travel = travel;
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
export function selectLayers(m: Motion) {
  const {gait,moving,running,armed,facing} = m;
  const gap = wrap(gait.travel-m.facing);
  const sideways = moving && (gap === 2 || gap === 6);
  const lower = sideways ? (running ? "rush" : "side") : moving ? running ? "fastlegs" : "legs" : "feet";
  // The last three source rows are mirrors, so their lateral direction is inverted.
  const backwards = (gap === 6) !== (facing > 4);
  const leg = moving ? Math.floor(sideways && backwards ? wrap(4-gait.phase) : gait.phase) : 0;
  const punching = !armed && m.jab >= 0 && m.jab < .5;
  const upper = armed ? m.action === "pistolreload" ? "load" : m.action === "pistolfire" ? "flash" : "ready"
    : punching ? "jab" : moving ? running ? "dash" : "stride" : "rest";
  const arm = upper === "ready" ? Math.floor(m.now*6)%8 : armed ? m.frame : punching ? m.jab*18 : leg;
  // Original ankle-to-waist displacement in the 448px source cells.
  const a = leg*Math.PI/4, b = gait.row*Math.PI/4;
  const x = sideways ? 0 : (running ? 4 : 5)*Math.sin(a), y = !sideways && running ? -7 : 0;
  const z = sideways ? -9-(running ? 10 : 5)*Math.cos(2*a) : running ? -14+27*Math.cos(2*a) : -10+7*Math.sin(a)**2;
  const k = moving ? .5647*294/448*586/(626*215.2) : 0;
  return { lower:"layer"+lower, upper:"layer"+upper, leg, arm, row:moving && !sideways ? gait.row : facing,
    face:punching ? m.jabRow : facing, x:k*(x*Math.cos(b)-y*Math.sin(b)),
    y:k*(-.1835*(x*Math.sin(b)+y*Math.cos(b))-.983*z) };
}
export function drawLayers(ctx:CanvasRenderingContext2D,s:Sprites,m:Motion,x:number,y:number,h:number): boolean {
  const p = selectLayers(m);
  if (![p.lower,p.upper].every(n=>s.clips?.[n]?.naturalWidth && (!s.wear || s.masks?.[n]?.naturalWidth))) return false;
  drawClip(ctx,s,p.lower,p.row,p.leg,x,y,h);
  drawClip(ctx,s,p.upper,p.face,p.arm,x+h*p.x,y+h*p.y,h);
  return true;
}
