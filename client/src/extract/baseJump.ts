import { drawClip, type Sprites } from "../kian.js";
import { hasSheet, needSheet } from "./poseSheets.js";

// Each page is at most 3822px wide. Two pages hold the 25 samples, including
// both end poses. Heights are relative to the fixed ground contact in pixels.
const sheets = ["jumplegs1", "jumpbody1", "jumplegs2", "jumpbody2", "jumpgrips"];
const carry = ["bat", "pipe", "axe", "knuckles"];
export function warmBaseJump(s: Sprites): void {
  for (const name of sheets) needSheet(s, name);
}
const load = [[0,0],[-2.688,-7.169],[-7.329,-19.543],[-8.735,-23.292],[-4.078,-10.875]] as const;
const land = [[-6.511,-15.982],[-10.91,-26.78],[-7.617,-18.696],[-2.596,-6.372],[0,0]] as const;
const radians = Math.PI/4;
const unit = 586/(626*215.2);
const clamp = (x:number)=>Math.max(0,Math.min(1,x));

export function drawBaseJump(ctx:CanvasRenderingContext2D, s:Sprites, px:number, py:number, h:number, phase:number,
  facing:number, travel:number, gait:number, moving:boolean, run:number, weapon:string):boolean {
  const p = clamp(phase), raw = p*24, frame = Math.round(raw);
  const page = frame<13?1:2, col = frame<13?frame:frame-13;
  const q = clamp((raw-5)/14), lift = 4*q*(1-q);
  const top = py - h*(604/626 + .24*lift);
  // Travel may be a fractional row during a turn. Keep the lower body
  // within one octant of the torso during strafes and backward jumps.
  const head = Math.round(facing)&7;
  const gap = (Math.round(travel)-head+8)&7;
  const turn = !moving || gap===0 || gap===4 ? 0 : gap<4 ? 1 : -1;
  const legs = (head+turn+8)&7;
  const grip = carry.indexOf(weapon);
  const ready = weapon==="pistol";
  const lower = "jumplegs"+page;
  const upper = ready?"layerready":grip>=0?"jumpgrips":"jumpbody"+page;
  const armFrame = ready?Math.round(7*p):grip>=0?grip:col;
  const [forward,rise] = frame<5?load[frame]!:frame>19?land[frame-20]!:[0,0];
  let ax=px+h*unit*forward*Math.sin(legs*radians);
  let ay=top+h*unit*(forward*Math.cos(legs*radians)*.390731-rise*.920505);
  const legsReady=needSheet(s,lower), bodyReady=needSheet(s,upper);
  if (!legsReady || !bodyReady) {
    // Use the already decoded layers during the first cold load, preserving
    // height, grip and direction. Never draw a partial character.
    const ll=moving?(run>.5?"layerfastlegs":"layerlegs"):"layerfeet";
    const up=bodyReady?upper:ready?"layerready":grip>=0?"hand"+weapon:"layerrest";
    if(!hasSheet(s,ll)||!hasSheet(s,up))return false;
    const f=moving?Math.floor(((gait%1+1)%1)*8):0;
    drawClip(ctx,s,ll,legs,f,px,top,h);
    return drawClip(ctx,s,up,head,bodyReady?armFrame:0,px,top+h*(moving?.02:0),h);
  }
  drawClip(ctx,s,lower,legs,col,px,top,h);
  if(ready||grip>=0) {
    // Pivot the entire grip about the pelvis. The hand and weapon never
    // separate, even while facing sideways relative to the jump.
    const tilt = Math.sin(head*radians)*(-rise*.0055+.067*lift);
    const center = ay+h*(604/626-96*unit*.920505);
    ctx.save();ctx.translate(ax,center);ctx.rotate(tilt);
    const ok=drawClip(ctx,s,upper,head,armFrame,0,ay-center,h);
    ctx.restore();return ok;
  }
  return drawClip(ctx,s,upper,head,armFrame,ax,ay,h);
}
