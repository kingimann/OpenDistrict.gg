import {lowStep} from './crouch.js'
import { drawClip, type Sprites } from "../kian.js";
import { drawLayers, type Motion } from "./layers.js";

// Units are the pixels of a 294px source cell. Forward and height are in the
// diver's own vertical plane. The movement controller owns ground translation.
type Point = [number, number];
const artHeight = 626 * 215.2 / 586;
const frames: CanvasRenderingContext2D[] = [];
function part(i:number, s:Sprites, name:string, row:number) {
  const g = frames[i] ??= Object.assign(document.createElement("canvas"),{width:294,height:294}).getContext("2d")!;
  g.clearRect(0,0,294,294);
  drawClip(g,s,name,row,0,147,236.9-604*artHeight/626,artHeight);
  return g.canvas;
}
// Phase, pelvis height, pitch, hip offset, knee and ankle forward/height,
// elbow and hand forward/height. The two hands catch before the chest lands.
const keys=[
 [0,84,0,0,0,50,0,18,0,104,0,71],
 [.103,54,.49,-12,21,44,0,18,-5,77,-24,56],
 [.16,76,.79,0,9,44,-16,18,44,94,66,111],
 [.246,106,1.085,0,-25,84,-54,70,60,128,86,133],
 [.321,111,1.34,0,-32,101,-63,96,67,125,97,130],
 [.41,83,1.60,0,-34,86,-67,98,66,83,96,76],
 [.478,41,1.78,0,-33,54,-62,73,64,36,92,17],
 [.516,21,1.72,0,-32,35,-61,53,63,18,88,11],
 [.545,15,1.56,0,-33,19,-65,36,62,12,90,10],
 [.582,18,1.53,0,-34,15,-68,16,63,14,91,10],
 [.652,17,1.53,0,-34,14,-68,13,62,14,90,10],
 [.722,21,1.27,-2,-34,13,-66,13,35,22,53,10],
 [.802,44,.99,-8,-14,14,-47,16,32,34,43,10],
 [.877,57,.65,-12,20,35,-5,18,23,57,39,45],
 [.952,79,.16,-3,11,48,0,18,6,99,11,69],
 [1,84,0,0,0,50,0,18,0,104,0,71]
];
const clamp=(p:number)=>Math.max(0,Math.min(1,p));
const mix=(a:number,b:number,k:number)=>a+(b-a)*k;
const hermite=(p:number)=>p*p*(3-2*p);
function sample(p:number){
  let i=1;
  while(i<keys.length-1&&p>keys[i]![0]!)i++;
  const a=keys[i-1]!,b=keys[i]!,prev=keys[Math.max(0,i-2)]!,next=keys[Math.min(keys.length-1,i+1)]!;
  const dt=b[0]!-a[0]!,t=(p-a[0]!)/dt;
  const tangent=(l:number,r:number)=>l*r>0 ? 2*l*r/(l+r) : 0;
  return (n:number)=>{
    const delta=b[n]!-a[n]!,v=delta/dt;
    const va=tangent((a[n]!-prev[n]!)/(a[0]!-prev[0]!||1),v);
    const vb=tangent(v,(next[n]!-b[n]!)/(next[0]!-b[0]!||1));
    return a[n]!+delta*hermite(t)+dt*t*(1-t)*(va*(1-t)-vb*t);
  };
}
export function drawStockDive(ctx:CanvasRenderingContext2D,s:Sprites,m:Motion,x:number,top:number,h:number,crouch:number,dive:number,crawl:number|null=null,breath=0):boolean{
  if(dive<=0||dive>=1)return drawLayers(ctx,s,m,x,top,h);
  if(!["layerfeet","layerrest",...(m.armed?["layerready"]:[])].every(n=>s.clips?.[n]?.naturalWidth&&(!s.wear||s.masks?.[n]?.naturalWidth)))return false;
  const facing=m.facing, row=facing>4?8-facing:facing;
  const u=Math.sin(row*Math.PI/4),v=Math.cos(row*Math.PI/4),front=row<2,axial=row===0||row===4;
  const at=sample(dive);
  const ease=(a:number,b:number)=>hermite(clamp((dive-a)/(b-a)));
  const flat=ease(.11,.34)-ease(.7,.955),flight=ease(.14,.29)-ease(.482,.60);
  const entry=ease(0,.11)-ease(.88,1),dip=crouch*(1-entry);
  const shift=crawl===null?0:Math.sin(2*Math.PI*crawl); const height=at(1)-31*dip+breath+shift*shift*1.5, pitch=at(2)+.32*dip-.037*breath,forward=at(3)-12*dip+shift*1.55;
  const st=Math.sin(pitch),ct=Math.cos(pitch);
  const project=(side:number,f:number,z:number):Point=>[v*side+u*f,-z+(.17+.38*flat)*v*f-.18*u*side-7*flat*Math.abs(v)];
  const spine=(length:number,side=0)=>project(side,forward+length*st,height+length*ct);
  const pelvis=spine(0),collar=spine(52);
  const face=part(0,s,"layerrest",row),trunk=part(1,s,"layerrest",front?0:4);
  const jeans=part(2,s,"layerfeet",2),sleeve=part(3,s,"layerrest",0);
  const gun=m.armed?part(4,s,"layerready",2):null;
  const endLeg=part(5,s,"layerfeet",axial?row:2);
  const toes=row===0?16:15;
  ctx.save();
  ctx.translate(x,top+604*h/626);ctx.scale((facing>4?-1:1)*h/artHeight,h/artHeight);
  // A segment rotates around its own origin. Round ends cover the seam at a
  // flexed joint without dragging the shoe, fist or next segment with it.
  function segment(src:HTMLCanvasElement,sx:number,sy:number,sw:number,sh:number,a:Point,b:Point,width:number,pad:number){
    const dx=b[0]-a[0],dy=b[1]-a[1],length=Math.hypot(dx,dy);
    ctx.save();ctx.translate(...a);ctx.rotate(Math.atan2(-dx,dy));
    ctx.beginPath();ctx.roundRect(-width*.5,-pad,width,length+pad*2,width*.45);ctx.clip();
    ctx.drawImage(src,sx,sy,sw,sh,-width*.5,-pad,width,length+2*pad);
    ctx.restore();
  }
  function leg(side:number){
    const z=side*flight;
    const hip=spine(-2,side*11);
    const knee=project(side*(14+flat*10),at(4)-z*6+16*dip,at(5)+z*5-7*dip);
    const ankle=project(side*(16+flat*16),at(6)-9*z,at(7)+z*9);

    if(crawl!==null){
      const step=lowStep(crawl,-side),tuck=(step.offset+51)/102
      knee[0]+=26*tuck*u+side*14*tuck*v
      knee[1]+=13*tuck*v-step.lift*.19
      ankle[0]+=u*(step.offset*.27+9)
      ankle[1]+=v*(step.offset*.27+9)*.55-step.lift*.31
    }
    const upper=()=>segment(jeans,136,165,25,29,hip,knee,24,10);
    const lower=()=>segment(jeans,137,182,24,34,knee,ankle,23,10);
    const boot=()=>{
      ctx.save();ctx.translate(...ankle);ctx.rotate(u*(flat*1.24+.26*flight));
      if(axial){
        if(row===0){
          ctx.translate(0,-9*flat);
          ctx.rotate(side*.24*flat);
        }
        const offset=side*toes;
        ctx.drawImage(endLeg,147+offset-15,213,30,30,-15,-6,30,30);
      }else ctx.drawImage(endLeg,129,213,46,31,-19,-6,46,31);
      ctx.restore();
    };
    if(front){boot();lower();upper()}else{upper();lower();boot()}
  }
  function body(){
    const dx=collar[0]-pelvis[0],dy=collar[1]-pelvis[1];
    const w=49-u*13;
    ctx.save();ctx.translate(...pelvis);
    ctx.rotate(axial?0:Math.atan2(dx,-dy));
    const length=Math.max(26,Math.hypot(dx,dy));
    ctx.beginPath();ctx.roundRect(-w*.5,-length-1,w,length+6,9);ctx.clip();
    ctx.drawImage(trunk,128,105,38,44,-w*.5,-length-1,w,length+6);
    ctx.restore();
  }
  function head(){
    const base=spine(51);
    const pivot:Point=[base[0]+u*flat,base[1]+flat*(v>0?18*v:-1)];
    ctx.save();ctx.translate(...pivot);
    ctx.rotate(u*Math.min(.63,pitch*.41));ctx.scale(1,1-(row===4?.36:row===0?.247:.19)*flat);
    ctx.drawImage(face,80,0,132,101,-67,-99,132,101);
    ctx.restore();
  }
  function arm(side:number){
    const far=side>0;
    const offset=flight*side;
    const start=spine(35,side*23);
    const ready=m.armed?1-ease(.045,.24)+ease(.777,.966):0;
    const elbow=project(side*32,mix(at(8)+offset*4,forward+22,ready),mix(at(9)+offset*4,height+18,ready));
    const hand=project(side*mix(37+flat*9,9,ready),mix(at(10)+offset*4+9*u*flat,forward+54,ready),mix(at(11)+offset*4-7*flight*u,height+28,ready));
    if(crawl!==null){
      const step=lowStep(crawl,side)
      const motion=step.offset*(64/184)-3-(m.armed&&row===0&&!far?12:0)
      hand[0]+=u*motion;hand[1]+=v*motion*.55-step.lift*.29
      elbow[0]+=u*motion*.67;elbow[1]+=v*motion*.37-step.lift*.24
    }
    const base=s.body==='female'?3:0;
    if(row===4){
      elbow[1]-=7*flat;
      hand[1]-=15*flat;
    }
    segment(sleeve,107+base,134,16,27,elbow,hand,16,7);
    segment(sleeve,115+base,111,19,19,start,elbow,20,7);
    ctx.save();ctx.translate(...hand);
    if(gun&&!far){
      ctx.rotate(.34*v*flat-.03);
      ctx.scale(1-.27*Math.abs(v),1);
      ctx.drawImage(gun,198,95,47,48,-10,-24,47,48);
    }
    ctx.beginPath();ctx.arc(0,0,10,0,2*Math.PI);ctx.clip();
    ctx.drawImage(sleeve,100+base,154,24,24,-12,-12,24,24);
    ctx.restore();
  }
  function waistband(){
    const hw=23-u*6;
    ctx.save();ctx.translate(...pelvis);
    ctx.rotate(axial?0:u*Math.min(pitch,1.57));
    ctx.beginPath();ctx.ellipse(0,1,hw,12,0,0,2*Math.PI);ctx.clip();
    ctx.drawImage(jeans,133,144,28,20,-hw,-11,2*hw,24);
    ctx.restore();
  }
  if(front){leg(1);leg(-1);waistband()}
  if(!axial)arm(1);
  if(row===4){arm(1);arm(-1)}
  body();
  if(row===0)arm(1);
  if(row<2)arm(-1);
  head();
  if(row===2||row===3)arm(-1);
  if(!front){waistband();leg(1);leg(-1)}
  ctx.restore();
  return true;
}
