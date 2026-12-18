// Weapon use is a visual upper layer. The live lower gait stays in control of feet.
import { drawClip, ensureClips, type Sprites } from "../kian.js";
import { selectLayers, type Motion } from "./layers.js";
import { crouchRoot } from "./lowPose.js";
import { needSheet, hasSheet } from "./poseSheets.js";
import { contacts } from "./handContacts.js";

export type HandPose = {
  mode: "stow" | "draw" | "carry" | "overthrow" | "toss";
  weapon: string; phase: number; row: number; item?: HTMLImageElement | undefined;
};

const keyFor = (id: string) => ["bat","pistol","pipe","knuckles","axe","fists"].includes(id) ? id : "fists";
const isThrow = (id: string): id is "overthrow"|"toss" => id === "overthrow" || id === "toss";
const warming = new WeakMap<Sprites, Set<string>>();

export function warmHands(s: Sprites, id: string): void {
  if (!isThrow(id)) { needSheet(s, "hand"+keyFor(id)); return; }
  needSheet(s, "hand"+id+"1");
  needSheet(s, "hand"+id+"2");
  let active = warming.get(s);
  if (!active) { active = new Set(); warming.set(s,active); }
  const mask = "hand"+id+"mask";
  if (!active.has(mask) && !s.clips?.[mask]?.naturalWidth && typeof document !== "undefined") {
    active.add(mask);
    void ensureClips(s,[mask]).catch(()=>undefined).finally(()=>active.delete(mask));
  }
}

export function handReady(s: Sprites, hand: HandPose): boolean {
  const mode = hand.mode;
  warmHands(s,isThrow(mode) ? mode : hand.weapon);
  if (!isThrow(mode)) return hasSheet(s,"hand"+keyFor(hand.weapon));
  return hasSheet(s,"hand"+mode+"1") && hasSheet(s,"hand"+mode+"2") && !!s.clips?.["hand"+mode+"mask"]?.naturalWidth;
}

// A small alpha tile lets a new item sit behind fingers, sleeves or the head.
// Only the player's item is masked. The world canvas is never erased.
let grip: HTMLCanvasElement | null = null;
function held(ctx: CanvasRenderingContext2D, item: HTMLImageElement, mask: HTMLImageElement,
              row: number, frame: number, x: number, y: number, angle: number, k: number): void {
  if (!grip) { grip = document.createElement("canvas"); grip.width = grip.height = 126; }
  const g = grip.getContext("2d")!;
  g.setTransform(3,0,0,3,63,63); g.clearRect(-21,-21,42,42);
  g.save(); g.rotate(angle);
  const f = 26/Math.max(1,item.naturalWidth,item.naturalHeight), w = item.naturalWidth*f, h = item.naturalHeight*f;
  g.drawImage(item,-w/2,-h/2,w,h);
  g.restore(); g.save(); g.globalCompositeOperation="destination-out";
  g.drawImage(mask,frame*42,row*42,42,42,-21,-21,42,42);
  g.restore();
  ctx.drawImage(grip,x-21*k,y-21*k,42*k,42*k);
}

export function drawHands(ctx: CanvasRenderingContext2D | null, s: Sprites, m: Motion, x: number,
    top: number, h: number, crouch: number, hand: HandPose): [number,number,number] | null {
  const p = selectLayers(m), row=hand.row&7, ph=Math.min(1,Math.max(0,hand.phase));
  const low = crouch>0 ? crouchRoot(m,crouch) : null;
  const lower = !low ? p.lower : crouch<.99 ? "layertocrouch" : m.moving ? "layerduck" : "layercrouch";
  const leg = low?.leg ?? p.leg, travel=low?.row ?? p.row;
  const off=low?.offset??p;
  const k=h*586/(626*215.2);
  const ax=x+h*off.x, ay=top+h*off.y;
  // Same anchor and camera as kian.drawClip and the previous Volume sprites.
  const foot=ay+h*604/626;
  const mode=hand.mode, throwing=isThrow(mode);
  let col=Math.round(10*(mode==="stow"?ph:mode==="draw"?1-ph:0));
  let key="hand"+keyFor(hand.weapon);
  const result:[number,number,number]=[ax,foot,0];
  let frame=0,release=1;
  if(throwing) {
    const n=mode==="overthrow"?26:21;
    release=mode==="overthrow"?.56:.60;
    frame=ph<release ? Math.min(Math.round((n-1)*release)-1,Math.round(ph*(n-1))) : Math.round(ph*(n-1));
    col=frame%13;
    key="hand"+mode+(frame<13?"1":"2");
    const socket=contacts[s.body==="female"?"female":"male"][mode][row*n+frame]!;
    result[0]=ax+(socket[0]-147)*k;
    result[1]=foot+(socket[1]-236.9)*k;
    result[2]=socket[2];
  }
  if(!ctx) return result;
  if(!needSheet(s,lower) || !needSheet(s,key)) return null;
  drawClip(ctx,s,lower,travel,leg,x,top,h);
  drawClip(ctx,s,key,row,col,ax,ay,h);
  if(throwing && ph<release && hand.item?.naturalWidth) {
    const mask=s.clips?.["hand"+mode+"mask"];
    if(mask?.naturalWidth) held(ctx,hand.item,mask,row,frame,result[0],result[1],result[2],k);
  }
  return result;
}
