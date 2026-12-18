import { drawClip, type Sprites } from "../kian.js";
import { drawLayers, selectLayers, sideOf, wrap, type Motion } from "./layers.js";
import { hasSheet, needSheet, rootOffset } from "./poseSheets.js";

// full: the local player's whole-body extras (crouch-walking every way, getting up off the ground); peers keep the rest
type LowMotion = Motion & { poseCycle?: number; held?: string; full?: boolean };
// The whole-body extra drawn last by drawLowPose or drawProne ("" when none): the caller names its blend state by it.
let extra = "";
export const lowPoseKey = (): string => extra;
const clamp = (v: number) => Math.min(1, Math.max(0, v));
const landing = .615; // same contact time as game.ts, including hold-on-landing

// Whole-body sheets handle contact with the ground. Split sheets are needed
// for an aimed weapon or strike while the crouched legs follow another row.
function paint(
  ctx: CanvasRenderingContext2D, s: Sprites, key: string, row: number,
  phase: number, x: number, top: number, h: number, loop = false
): boolean {
  if (!needSheet(s, key)) return false;
  const n = Math.max(1, Math.round(s.clips![key]!.naturalWidth / 294));
  const frame = loop ? Math.floor((phase - Math.floor(phase))*n) : Math.round(clamp(phase)*(n-1));
  return drawClip(ctx, s, key, row, frame, x, top, h);
}

// Hip Y/Z of the six transition cells. The seated pelvis shifts rearwards.
const drop = [[0,177],[4.1584,171.7164],[13.6669,156.6862],[24.3481,135.4251],[34.234,111.3799],[36,104]] as const;

export function crouchRoot(m: LowMotion, depth: number,
  cycle = m.poseCycle ?? (m.gait.advanced ? m.gait.phase/8 : m.now*1.6)) {
  const stepping = depth >= .99 && m.moving;
  const row = stepping ? m.gait.row : selectLayers(m).face;
  const leg = stepping ? Math.floor(wrap(8*cycle)) : depth < .99 ? Math.round(depth*5) : 0;
  const a = leg * Math.PI / 4;
  const [back,z] = drop[depth < .99 ? leg : 5]!;
  const offset = stepping ? rootOffset(row,-5*Math.sin(a),36,106-3*Math.cos(2*a))
    : rootOffset(row,0,back,z);
  return { row, leg, offset };
}

function splitCrouch(
  g: CanvasRenderingContext2D, s: Sprites, m: LowMotion,
  x: number, top: number, h: number, depth: number, cycle: number
): boolean {
  const p = selectLayers(m);
  const stepping = depth >= .99 && m.moving;
  const key = depth < .99 ? "layertocrouch" : stepping ? "layerduck" : "layercrouch";
  if (depth < .99) needSheet(s, key);
  const end = m.moving ? "layerduck" : "layercrouch";
  if (key !== end) needSheet(s, end);
  const upper = m.armed || p.upper === "layerjab" ? p.upper : "layerrest";
  if (!needSheet(s, key) || !hasSheet(s, upper)) return false;
  const { row, leg, offset } = crouchRoot(m, depth, cycle);
  drawClip(g, s, key, row, leg, x, top, h);
  return drawClip(g, s, upper, p.face, p.arm, x+h*offset.x, top+h*offset.y, h);
}

export function drawLowPose(
  g: CanvasRenderingContext2D, s: Sprites, m: LowMotion, x: number,
  top: number, h: number, crouch: number, dive: number
): boolean {
  extra = "";
  if (dive >= 0 && dive <= 1 && !(dive === 0 && crouch > 0)) {
    // The dive sheet finishes prone. The controller can hold that exact
    // frame or recover through the reversed, planted knee-drop sheet.
    const flight = dive <= landing;
    const drawn = flight
      ? paint(g,s,"dive",m.facing,dive/landing,x,top,h)
      : paint(g,s,"toprone",m.facing,(1-dive)/(1-landing),x,top,h);
    if (flight) needSheet(s, "toprone");
    if (drawn) return true;
    if (!flight && paint(g,s,"dive",m.facing,1,x,top,h)) return true;
    return drawLayers(g,s,m,x,top,h);
  }
  if (crouch <= 0) return drawLayers(g,s,m,x,top,h);
  const d = clamp(crouch);
  // Network peers report the travel row but may not publish a stride clock.
  const cycle = m.poseCycle ?? (m.gait.advanced ? m.gait.phase/8 : m.now*1.6);
  // Crouch-walking, settled and with nothing else to do: one whole-body sheet for each way round the facing
  // (forward, back, the body's left and right; the pistol's own set when it is out). A shot, a reload or a jab
  // keeps the split layers below, which can aim the arms over the crouched legs.
  if (m.full && d >= .99 && m.moving && !m.action && !(m.jab >= 0 && m.jab < .5)) {
    const side = sideOf(m.gait.travel - m.facing);
    const key = (m.armed ? "pistol" : "") + "crouchwalk" + side;
    if (paint(g,s,key,m.facing,m.gait.cycles,x,top,h,true)) { extra = key; return true; }
  }
  if (m.full && d > 0) for (const n of ["","back","left","right"]) needSheet(s, (m.armed ? "pistol" : "") + "crouchwalk" + n);
  const split = m.armed || (m.jab >= 0 && m.jab < .5) || (m.moving && m.gait.row !== m.facing);
  if (split && splitCrouch(g,s,m,x,top,h,d,cycle)) return true;
  if (d < .99) {
    const drawn = paint(g,s,"tocrouch",m.facing,d,x,top,h);
    needSheet(s, m.moving ? "duck" : "crouch");
    if (drawn) return true;
  }
  const key = m.moving ? "duck" : "crouch";
  if (paint(g,s,key,m.facing,m.moving ? cycle : m.now*.5,x,top,h,true)) return true;
  if (hasSheet(s,"tocrouch")) return paint(g,s,"tocrouch",m.facing,d,x,top,h);
  return drawLayers(g,s,m,x,top,h);
}

export function drawProne(
  g: CanvasRenderingContext2D, s: Sprites, m: LowMotion, x: number, top: number,
  h: number, mode: string, phase: number, entryCrouch = 0
): boolean {
  extra = "";
  const moving = mode === "crawl";
  const carry = m.held && ["axe","bat","pipe","knuckles"].includes(m.held) ? m.held : "";
  // Getting up to standing: the pack's own get-up (off the front, through a knee, to the feet), the pistol's when it
  // is out. Getting up to a crouch keeps the knee-drop played backward. Loaded while lying down, ready to stand.
  if (m.full) {
    const up = m.armed ? "pistolgetup" : "getup";
    if (mode === "getup" && entryCrouch < .5 && paint(g,s,up,m.facing,clamp(phase),x,top,h)) { extra = up; return true; }
    if (mode === "prone" || mode === "crawl") needSheet(s, up);
  }
  if (m.armed) {
    const ready = "pistolprone";
    const reached = moving || mode === "prone";
    const action = m.action === "pistolfire" ? "pronefire" : m.action === "pistolreload" ? "pronereload" : "";
    // Start loading on the way down. Each full action can also play alone
    // while a moving character's lower-body layer is still decoding.
    if (!reached) {
      const k = mode === "getup" ? 1 - clamp(phase) : clamp(phase);
      const available = paint(g,s,entryCrouch >= .5 ? "pistolcrouchdown" : "pistollowdown",m.facing,k,x,top,h);
      for (const n of [ready,"pronefire","pistolcrawl","pronereload"]) needSheet(s,n);
      if (available) return true;
    } else {
      if (action) {
        const at = clamp(m.frame / 8);
        if (moving) {
          const upper = action + "top";
          const cap = needSheet(s,upper), legs = needSheet(s,"pronelegs");
          if (cap && legs) {
            const back = m.facing >= 3 && m.facing <= 5;
            if (back) paint(g,s,upper,m.facing,at,x,top,h);
            paint(g,s,"pronelegs",m.facing,phase,x,top,h,true);
            if (!back) paint(g,s,upper,m.facing,at,x,top,h);
            return true;
          }
        }
        if (paint(g,s,action,m.facing,at,x,top,h)) return true;
      }
      if (moving && paint(g,s,"pistolcrawl",m.facing,phase,x,top,h,true)) {
        for (const n of ["pronelegs","pronefiretop","pronereloadtop"]) needSheet(s,n);
        return true;
      }
      if (paint(g,s,ready,m.facing,phase,x,top,h,true)) return true;
    }
  } else if (carry) {
    if (moving && paint(g,s,carry+"crawl",m.facing,phase,x,top,h,true)) { extra = carry+"crawl"; return true; }
    const ready = needSheet(s,carry+"prone");
    needSheet(s,carry+"crawl");
    if (ready && (mode === "prone" || moving)) { extra = carry+"prone"; return paint(g,s,carry+"prone",m.facing,phase,x,top,h,true); }
  }
  if (mode === "prone" || mode === "crawl") {
    if (paint(g,s,mode,m.facing,phase,x,top,h,true)) return true;
    if (mode === "crawl" && paint(g,s,"prone",m.facing,0,x,top,h,true)) return true;
    for (const name of ["toprone","crouchtoprone","dive"]) {
      if (hasSheet(s,name)) return paint(g,s,name,m.facing,1,x,top,h);
    }
  } else {
    const k = mode === "getup" ? 1 - clamp(phase) : clamp(phase);
    const key = entryCrouch >= .5 ? "crouchtoprone" : "toprone";
    const drawn = paint(g,s,key,m.facing,k,x,top,h);
    needSheet(s,"prone");
    if (drawn) return true;
    if (mode === "getup" && paint(g,s,"prone",m.facing,0,x,top,h)) return true;
  }
  return drawLayers(g,s,m,x,top,h);
}
