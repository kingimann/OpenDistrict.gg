import { drawClip, type Sprites } from "../kian.js";
import { drawLayers, selectLayers, type Motion } from "./layers.js";

// Work in the stock sheets' 294px cells. drawClip applies the player's wear
// and handles sheets with different frame counts before the joints are posed.
const cellH = 626 * 215.2 / 586;
let scratch: CanvasRenderingContext2D | undefined;
function cell(s: Sprites, name: string, row: number, frame: number): HTMLCanvasElement {
  const c = scratch ??= Object.assign(document.createElement("canvas"), { width:294, height:294 }).getContext("2d")!;
  c.clearRect(0,0,294,294);
  drawClip(c,s,name,row,frame,147,236.9-604*cellH/626,cellH);
  return c.canvas;
}

export function drawLowPose(ctx:CanvasRenderingContext2D,s:Sprites,m:Motion,x:number,top:number,h:number,crouch:number,dive:number):boolean {
  const diving = dive >= 0 && dive <= 1;
  if ((!diving || dive===0 || dive===1) && crouch <= 0) return drawLayers(ctx,s,m,x,top,h);
  const ease = (lo:number, hi:number) => {
    const t=Math.max(0, Math.min(1, (dive-lo)/(hi-lo)));
    return t*t*(3-2*t);
  };
  const p=selectLayers(m);
  const reach=diving && dive>.055 && dive<.94;
  const guard=!m.armed && !m.moving && p.upper==="layerrest" && crouch>0;
  const upper=guard ? "layerjab" : p.upper;
  const lower=reach ? "layerfeet" : p.lower;
  const required=reach ? [lower,"layerrest","layerready","layerjab"] : [lower,upper];
  if (!required.every(n=>s.clips?.[n]?.naturalWidth && (!s.wear || s.masks?.[n]?.naturalWidth))) return false;

  const row=reach ? m.facing : p.face, a=row*Math.PI/4, u=Math.sin(a), v=Math.cos(a);
  const fold = ease(.065,.305)*(1-ease(.66,.91));
  const extend = ease(.14,.345)*(1-ease(.66,.875));
  const spring = ease(0,.11)*(1-ease(.11,.225)) + ease(.675,.88)*(1-ease(.88,1));
  const bend = diving ? spring+crouch*(1-ease(0,.11)+ease(.88,1)) : crouch;
  const lift = 63*(dive<.30 ? ease(.14,.30) : 1-ease(.30,.52));
  const land = ease(.43,.52)*(1-ease(.52,.63));
  const hipX = -12*u*bend, hipY=32*bend+(row===0?11:56-Math.abs(v)*11)*extend-lift+5*land;
  const dx=reach?0:p.x*cellH, dy=reach?0:p.y*cellH;
  ctx.save();
  ctx.translate(x,top+604*h/626-89.9*h/cellH);
  ctx.scale(h/cellH,h/cellH);
  ctx.translate(hipX,hipY);

  // Fold the thigh and shin in opposite directions around the moving knee.
  // The sole keeps the original position and walk-cycle phase throughout.
  const legs=cell(s,lower,reach?row:p.row,reach?0:p.leg);
  ctx.save();
  const pitch = extend*(1.49+.15*land);
  const lx=-u*Math.sin(pitch), ly=Math.cos(pitch)-(row===0?.72:.48)*v*Math.sin(pitch);
  const angle=Math.abs(u)>.01?Math.atan2(-lx,ly):0;
  ctx.transform(Math.cos(angle),Math.sin(angle),lx,ly,0,0);
  let sy=114, tx=0, ty=sy-147;
  function strip(end:number, toX:number, toY:number) {
    ctx.save();
    ctx.transform(1,0,(toX-tx)/(end-sy),(toY-ty)/(end-sy),tx,ty);
    const pad=sy>=154 && sy<218 ? 3.5*Math.abs(u)*bend : 0;
    if (pad) ctx.drawImage(legs,0,sy,294,end-sy+1,-147-pad,0,294,end-sy+1);
    ctx.drawImage(legs,0,sy,294,end-sy+1,-147+pad,0,294,end-sy+1);
    ctx.restore();
    sy=end; tx=toX; ty=toY;
  }
  strip(154,0,7);
  strip(174,23*u*bend,27-11*bend);
  strip(182,27*u*bend,35-15*bend);
  strip(189,27*u*bend,42-18*bend);
  strip(197,24*u*bend,50-22*bend);
  strip(218,-hipX,71-32*bend);
  strip(264,-hipX,117-32*bend);
  ctx.restore();

  ctx.translate(dx,dy);
  if (!reach) {
    ctx.rotate(.30*u*bend);
    ctx.drawImage(cell(s,upper,row,guard?Math.floor(3.9*crouch):p.arm),-147,-147);
  } else {
    // Foreshorten along travel on the front and back rows. The head and
    // reaching arm are rigid pieces so the face and weapon stay readable.
    const tilt=fold*(1.35+.16*land)+.30*bend;
    const fx=u*Math.sin(tilt), fy=-Math.cos(tilt)+.46*v*Math.sin(tilt);
    const roll=Math.abs(u)>.01?Math.atan2(fx,-fy):0;
    const axial = row===0 || row===4;
    ctx.save();
    if (axial) {
      ctx.translate(0,row===0 ? 39*fold : 0);
      ctx.scale(1.4,1-.14*fold);
    } else {
      ctx.transform(Math.cos(roll),Math.sin(roll),-fx,-fy,0,0);
    }
    ctx.beginPath();
    ctx.roundRect(-17,-50,34,59,8);
    ctx.clip();
    ctx.drawImage(cell(s,"layerready",row,0),131,130,32,21,-17,-52,34,59);
    ctx.restore();

    const drawHead=()=>{
      ctx.save();
      ctx.translate(fx*63,axial ? -77+(row===0?120:13)*fold : fy*52-25+8*v*fold);
      ctx.rotate(u*(.44*fold+.24*bend+.18*land));
      ctx.scale(1,1-.14*Math.abs(v)*fold);
      ctx.drawImage(cell(s,"layerrest",row,0),76,0,142,99,-71,-61,142,99);
      ctx.restore();
    };
    if (!axial) drawHead();
    // Use the side view of the outstretched forearm. Its sleeve supplies
    // the shoulder seam. Project it twice only when both hands are visible.
    for (const side of axial ? [-1,1] : [Math.sign(u)]) {
      const gun=m.armed && (!axial || side===-v);
      const arm=cell(s,gun?"layerready":"layerjab",2,gun?0:4);
      ctx.save();
      if (axial) {
        ctx.translate(side*(15+12*fold),-32+(row===0?52:6)*fold);
        ctx.scale(side,1);
        ctx.rotate(row===0 ? 1.18+.03*fold : 1.18-2.48*fold);
        ctx.scale(.60+.23*fold,1);
      } else {
        ctx.translate(fx*27,fy*30+fold*13);
        ctx.scale(side*(1+.11*fold)*(.42+.58*Math.abs(u)),1);
        const swing=ease(.055,.17)*(1-ease(.81,.94));
        ctx.rotate(.51*v*fold+(m.armed ? 0 : 1.49*(1-swing)));
      }
      ctx.beginPath();
      ctx.roundRect(0,gun ? -9 : -7,105,22,11);
      ctx.rect(gun ? 50 : 53,-21,55,43);
      ctx.clip();
      ctx.drawImage(arm,147,98,103,46,0,-19,103,46);
      ctx.restore();
    }
    if (axial) drawHead();
  }
  ctx.restore();
  return true;
}
