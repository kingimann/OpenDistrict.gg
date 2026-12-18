import type { Floor, TableWorld } from "./casinoFloor.js";
import { paintInterior } from "./casinoInterior.js";
import { paintChair } from "./casinoChairs.js";
import { pool } from "./sceneDepth.js";
import { paintCast, castPortrait, spritesOf as castSprites, paintDressed, dressedPortrait, actEnd, type Act, type Who } from "./casinoCast.js";
import { SitFigure, SIT_SECONDS } from "./casinoSit.js";

type Pen=CanvasRenderingContext2D;
type XY=[number,number];
type Seat={name:string;seat:number;you:boolean};
type Participant=Seat & {sat:number;leaving:boolean;reach:number;act?:Act|null};
type Geometry={x:number;y:number;u:number;v:number;sin:number;cos:number;dist:number};
const surfaces=new WeakMap<HTMLElement,Geometry>();
const clamp=(n:number,a=0,b=1)=>Math.max(a,Math.min(n,b));
const smooth=(v:number)=>clamp(v)**2*(3-2*clamp(v));
const mix=(a:number,b:number,f:number)=>a+(b-a)*f;
function at(r:Geometry,x:number,y:number):XY{
  const dy=(y-.5)*r.v, p=1/(1-r.sin*dy/r.dist);
  return [r.x+(x-.5)*r.u*p,r.y+dy*r.cos*p];
}
// Inverse of the 3D felt transform. This is also used by the deal and toss paths.
export function fractionAt(node:HTMLElement,x:number,y:number):XY{
  const r=surfaces.get(node);
  if(!r){const a=node.getBoundingClientRect();return [(x-a.left)/a.width,(y-a.top)/a.height];}
  const dy=(y-r.y)/(r.cos+(y-r.y)*r.sin/r.dist);
  return [(x-r.x)*(1-dy*r.sin/r.dist)/r.u+.5,dy/r.v+.5];
}
function gold(g:Pen,x:number,w:number,tones:string[]){
  const grad=g.createLinearGradient(x,0,x+w,0);
  tones.forEach((c,i)=>grad.addColorStop(i/(tones.length-1),c));return grad;
}
function disc(g:Pen,x:number,y:number,w:number,h:number,c:string|CanvasGradient){
  g.fillStyle=c;g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fill();
}
function label(g:Pen,x:number,y:number,name:string,col:string,size:number){
  g.save();g.font="600 "+size+"px system-ui,sans-serif";g.textAlign="center";g.textBaseline="middle";
  const width=Math.min(10*size,g.measureText(name).width)+1.45*size;
  g.fillStyle="#0d0917e8";g.strokeStyle=col+"78";g.lineWidth=1;
  g.beginPath();g.roundRect(x-width/2,y-size*.9,width,1.8*size,size*.85);g.fill();g.stroke();
  g.fillStyle=col;g.fillText(name,x,y,10*size);g.restore();
}
function plinth(g:Pen,r:Geometry,rl:boolean){
  const {x,y,u}=r;
  const brass=["#71371d","#ffb24b","#ffe6a0","#ac6525","#fbce76","#773819"];
  const wood=["#170e1a","#562524","#9f4b32","#502024","#241221","#130d13"];
  pool(g,x,y+u*.19,u*.64,u*.24,"8,1,13",.99);
  for(const side of [-1,1]){
    const px=x+side*u*(rl?.304:.215),py=at(r,.5,rl?.89:.87)[1]+u*.115,rad=u*.076;
    pool(g,px,py,rad*2.6,rad*.67,"4,3,11",.92);
    const fill=gold(g,px-rad,rad*2,wood),trim=gold(g,px-rad,rad*2,brass);
    g.fillStyle=fill;g.fillRect(px-rad*.76,py-u*.26,rad*1.52,u*.26);
    for(let j=-6;j<=6;j++){
      g.fillStyle="#de996533";g.fillRect(px+rad*j*.111,py-u*.216,1.1,u*.213);
    }
    for(const [dy,k,ink] of [[.05,1,fill],[0,1,trim],[-.08,.97,fill],[-.18,.85,trim],[-.24,.8,fill],[-.29,.8,trim]] as const)
      disc(g,px,py+rad*dy,rad*k,rad*k*.24,ink);
  }
  // Continuous extruded leather apron. The curve follows the artwork's rail.
  const path=(off:number,shrink=0)=>{
    g.beginPath();
    const to=(a:number,b:number)=>{const [px,py]=at(r,.5+(a-.5)*(1-shrink),b);g.lineTo(px,py+u*off);};
    if(rl){
      for(let j=0;j<4;j++)for(let i=0;i<=14;i++){
        const a=(j+i/14)*Math.PI/2;
        to((j===0||j===3?.904:.096)+.079*Math.cos(a),(j<2?.793:.207)+.170*Math.sin(a));
      }
    }else{
      to(.026,.22);to(.045,.13);to(.084,.067);to(.915,.067);to(.959,.119);to(.974,.22);
      for(let i=0;i<=88;i++){
        const a=Math.PI*i/88;
        to(.5+.474*Math.cos(a),.324+.625*Math.sin(a));
      }
    }
    g.closePath();
  };
  const fill=gold(g,x-u*.48,u*.96,["#090a16","#38202a","#732f28","#3b1924","#622b29","#190f1c","#090918"]);
  const rim=gold(g,x-u*.48,u*.96,brass);
  for(const [f,ink] of [[.059,"#140b13"],[.054,rim],[.05,fill],[.027,rim],[.024,"#101021"],[.014,"#253448"],[.009,"#080c17"],[.002,"#12172a"]] as const){
    path(f,f>.027?.018:0);g.fillStyle=ink;g.fill();
  }
}
// The dealer behind the table: the game's 3D character (casinoCast.ts), facing the players, in the motion the table
// cues (dealing, paying, sweeping, the ball's launch), else standing. Drawn once, on the back layer, so the felt and the
// rail stand in front of her. (Owner, 2026-12-18: no drawn arms, the same dealer at blackjack and roulette.)
function dealer(g:Pen,r:Geometry,t:number,act:Act|null){
  const [x,y]=at(r,.5,.095),s=r.u/735;
  // (in the wardrobe's house uniform while you are dressed by it: casinoCast.ts paintDressed)
  g.save();g.translate(x,y);g.scale(s,s);
  if(!paintDressed(g,{npc:"dealer"},0,0,74,206,t,act)){
    const sp=castSprites({npc:"dealer"});
    if(sp)paintCast(g,sp,0,0,74,206,t,act);
  }
  g.restore();
}
function patrons(g:Pen,s:TableWorld,key:string,w:number,h:number,time:number){
  const a=s.art;
  function person(skin:string,x:number,y:number,height:number,dir:number,walk:boolean,phase:number,id?:string,name?:string){
    if(x<-80||x>w+80)return;
    const k=height/175;
    pool(g,x+height*.12,y+1,height*.38,height*.075,"10,2,18",.85);
    // (a player: their own character; the house's people: the game's 3D characters; nothing while neither is loaded)
    if(id)s.person(g,id,x,y,dir,walk,phase,height);else s.npc?.(g,skin,x,y,dir,walk,phase,height);
    if(name)label(g,x,y+10,name,"#ffdf9d",clamp(height*.092,9,13));
  }
  const height=Math.min(h*.18,w*.137);
  // (no house NPCs walking or standing behind the table, owner: "remove the npc in the background"; only real players on
  // the same floor, from their network poses, appear here)
  const [tx,ty]=s.anchor;
  let n=0;
  for(const peer of s.people){
    if(peer.table)continue;
    const dx=peer.x-tx,dy=peer.y-ty,watch=peer.watching===key;
    if(!watch&&(Math.abs(dx)>490||Math.abs(dy)>405))continue;
    const slot=watch?n++:0;
    const x=watch?w*.5+(slot%2?1:-1)*Math.min(w*.306,h*.54)*(1-.19*Math.floor(slot/2)):
       w*.5+w*clamp(dx/980,-.465,.465);
    const y=watch?h*((key.startsWith("rl")?.259:.344)+.015*(slot%2)):h*(.296+clamp(dy/400,-1,1)*.063);
    person(watch?"lady":"silver",x,y,height*(watch?1.02:.85),watch?(x<w/2?1:7):(peer.dir+7)%8,peer.moving,peer.moving?peer.phase:time*.5,peer.id,peer.name);
  }
}
const css=`
#casino.od-room {display:block;position:fixed;inset:0;isolation:isolate;overflow:hidden;background:#160e16;z-index:8}
#casino.od-room [hidden]{display:none!important}
#casino.od-room canvas.od-layer{position:absolute;top:0;left:0;width:100%;height:100%;pointer-events:none;z-index:0}
#casino.od-room canvas.od-near{z-index:2}
#casino.od-room .cs-top{position:absolute;inset:0 0 auto;display:flex;align-items:center;padding:clamp(7px,1.5vh,17px) clamp(9px,1.6vw,25px);gap:12px;z-index:6;background:linear-gradient(#0d0813de,#0d081354,transparent);pointer-events:none}
#casino.od-room .cs-top>*{pointer-events:auto}
#casino.od-room .cs-top h1{font-size:clamp(14px,1.45vw,23px);color:#ffde9a;text-shadow:0 2px 5px #120708}
#casino.od-room .cs-top small{font-size:clamp(9px,.78vw,12px);margin-top:3px;color:#f2e4d3}
#casino.od-room .cs-top button,.od-close{cursor:pointer;display:grid;place-items:center;color:#ffe3b7;border:1px solid #e1bb6d80;background:#100e1cdb;box-shadow:0 3px 12px #09051855}
#casino.od-room .cs-top button:hover,.od-close:hover{background:#4f3132}
#casino.od-room .cs-top .cs-cash{background:#100c15d9;border-color:#f3ca7d59}
#casino.od-room .cs-top .cs-cash b{color:#9df6c1}
#casino.od-room .cs-top .cs-leave{display:none}
#casino.od-room .cs-top .cs-back{border-radius:50%}
#casino.od-room .cs-top .cs-back::after{display:none}
#casino.od-room .od-seat{margin-left:auto;border-radius:10px;min-height:39px;padding:5px 15px;font:700 13px system-ui}
#casino.od-room .od-seat:not([hidden])+.cs-cash{margin-left:0}
#casino.od-room .cs-table,#casino.od-room .rl-stage {position:absolute;margin:0;z-index:1;max-width:none;max-height:none;will-change:transform;transform-origin:50% 50%;box-sizing:border-box;aspect-ratio:auto}
#casino.od-room .rl-stage{transform-origin:50% 47.008547%}
#casino.od-room .cs-table:before{filter:none}
#casino.od-room .cs-table .cs-card img{box-shadow:0 2px 0 #bfb299,0 4px 0 #eedfcc,3px 8px 10px #0a021355;border-radius:7%}
#casino.od-room .cs-card{margin-left:calc(var(--cw)*-.46)}
#casino.od-room .cs-card:first-child{margin-left:0}
#casino.od-room .cs-dealer{top:22%}
#casino.od-room .cs-seat.many{--cw:calc(var(--od-unit)*.054)}
#casino.od-room .cs-hand{padding:2px 3px;gap:2px}
#casino.od-room .cs-tag {transform:translate(-50%,0);font-weight:700}
#casino.od-room .cs-tag i,#casino.od-room .cs-tag b,#casino.od-room .cs-total,
#casino.od-room .cs-res {font-size:clamp(10px,calc(var(--od-unit)*.022),19px);white-space:nowrap}
#casino.od-room .cs-tag b{max-width:calc(var(--od-unit)*.14);text-overflow:ellipsis;overflow:hidden}
#casino.od-room .cs-total{min-width:1.4em;padding:.1em .32em}
#casino.od-room .cs-tag b{padding:.13em .4em}
#casino.od-room .cs-msg,#casino.od-room .rl-banner{font-size:clamp(13px,calc(var(--od-unit)*.035),32px);padding:.34em .59em}
#casino.od-room .cs-bar{position:absolute;bottom:0;left:0;right:0;z-index:5;align-items:center;gap:clamp(5px,.68vw,12px);padding:10px 9px max(10px,env(safe-area-inset-bottom));background:linear-gradient(transparent,#0b0712b8 22%,#0b0816fa);color:white}
#casino.od-room .cs-bar .cs-chip{width:clamp(36px,min(4.45vw,6.45vh),62px);height:clamp(36px,min(4.45vw,6.45vh),62px);filter:drop-shadow(1px 4px 3px #07030ac9)}
#casino.od-room .cs-chip.on{outline:2px solid #ffda76;outline-offset:2px}
#casino.od-room .cs-btn{font-size:clamp(12px,1vw,15px);font-weight:700;min-width:70px;background:#191725f5;border:1px solid #d6bd93a3;border-radius:10px;padding:11px 15px;min-height:40px}
#casino.od-room .cs-btn.go{background:linear-gradient(#ffe6a6,#e0aa54);color:#281607;border-color:#ffdf9b}
#casino.od-room .cs-btn:disabled{opacity:.56}
#casino.od-room .cs-note,#casino.od-room .cs-wait{color:#f2ded0;text-shadow:0 1px 3px #050116;line-height:1.3}
#casino.od-room .cs-wait{font-size:clamp(12px,1.1vw,18px)}
#casino.od-room .cs-note{font-size:clamp(10px,.85vw,14px)}
#casino.od-room .od-close {position:absolute;right:2.6%;bottom:19%;border-radius:18px;padding:8px 14px;min-height:36px;z-index:4;font:600 12px system-ui}
#casino.od-room .od-close[aria-pressed=true]{background:#41303c;border-color:#f6ce79}
@media(max-width:700px){
#casino.od-room .cs-top{gap:7px}#casino.od-room .cs-top .cs-cash{padding:6px 8px}
#casino.od-room .cs-top .cs-cash b{font-size:14px}#casino.od-room .cs-top .cs-cash small{font-size:8px}
#casino.od-room .cs-top h1{font-size:13px;letter-spacing:.09em}#casino.od-room .cs-top h1 small{letter-spacing:.1em}
#casino.od-room .cs-top .od-seat{padding:4px 7px;font-size:12px}
#casino.od-room .cs-btn{font-size:12px;min-width:50px;min-height:38px;padding:6px 9px}
#casino.od-room .cs-bar{gap:7px 6px;padding:9px 5px max(7px,env(safe-area-inset-bottom))}
#casino.od-room .cs-table .cs-tag b,#casino.od-room .cs-table .cs-tag i,#casino.od-room .cs-table .cs-total {font-size:calc(var(--od-unit)*.028)}
#casino.od-room .cs-bar .cs-chip{width:39px;height:39px}
#casino.od-room .od-close{bottom:23%}
}
@media(max-height:520px){
#casino.od-room .cs-top{padding:4px 8px}
#casino.od-room .cs-cash{padding:3px 10px}
#casino.od-room .cs-cash small,#casino.od-room .cs-note{display:none}
#casino.od-room .cs-bar{padding:3px 4px;gap:6px}
#casino.od-room .cs-btn{min-height:34px;min-width:46px;padding:5px 11px}
#casino.od-room .cs-bar .cs-chip{width:35px;height:35px}
}
@media(prefers-reduced-motion:reduce){#casino.od-room *{animation-duration:.001ms!important;transition-duration:.001ms!important}}
`;
export type TableRoom={destroy():void;exit():Promise<void>;roster(seats:Seat[],own:number|null):void};
export function openRoom(root:HTMLElement,floor:Floor,key:string,join?:()=>void):TableRoom{
  if(!document.getElementById("od-depth-style")){
    const el=document.createElement("style");el.id="od-depth-style";el.textContent=css;document.head.append(el);
  }
  const rl=key.startsWith("rl"),count=rl?6:5;
  root.classList.add("od-room");
  const bg=document.createElement("canvas"),fg=document.createElement("canvas");
  bg.className="od-layer";fg.className="od-layer od-near";
  bg.ariaHidden=fg.ariaHidden="true";
  const g=bg.getContext("2d",{alpha:false})!,p=fg.getContext("2d")!;
  root.prepend(bg);root.append(fg);
  const closer=document.createElement("button");closer.type="button";closer.className="od-close";
  const take=document.createElement("button");take.type="button";take.className="od-seat";take.textContent="Take a seat";take.hidden=true;
  const back=root.querySelector<HTMLButtonElement>(".cs-back");
  if(back){back.title="Return to floor";back.setAttribute("aria-label","Return to floor");}
  root.querySelector(".cs-cash")?.before(take);
  take.onclick=()=>{take.disabled=true;join?.();};
  root.append(closer);
  const reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
  let raf=0,begin=0,last=0,w=0,h=0,dpr=0,zoom=0,tableZoom=0,desired=0,depart=0,off=false;
  let finish:(()=>void)|undefined;
  let dealerAct:Act|null=null,seatNo:number|null=null;
  const figures=new Map<string,HTMLCanvasElement>();
  const sitters=new Map<string,SitFigure>();   // (each seat's figure sitting down or getting up, casinoSit.ts)
  const people=new Map<number,Participant>();
  const updateBtn=()=>{closer.textContent=desired?"Table view":rl?"Betting layout":"Cards up close";closer.setAttribute("aria-pressed",String(!!desired));};
  closer.onclick=()=>{desired=1-desired;updateBtn();};updateBtn();
  function roster(seats:Seat[],own:number|null){
    if(off||depart)return;
    seatNo=own;
    take.hidden=own!==null||!join;
    take.textContent=seats.length>=count?"Table full":"Take a seat";
    take.disabled=seats.length>=count;
    for(const guest of people.values())guest.leaving=true;
    for(const a of seats){
      // each seat in its own chair, the same one as on the floor (seat 1 is chair 0, the floor's stool 0: the right-hand
      // end, nearest the camera; owner, "he doesnt sit at the right chair as in game vs if your not at the table"). No
      // turning the table round to put you in the middle: everyone at the table sees everyone in the same place.
      const k=a.seat-1;
      if(!Number.isInteger(k)||k<0||k>=count)continue;
      const guest=people.get(k);
      if(guest?.name===a.name){guest.leaving=false;guest.you=own===a.seat;continue;}
      people.set(k,{...a,you:own===a.seat,leaving:false,sat:reduce||(!a.you&&last-begin<.9)?1:0,reach:-10});
    }
  }
  const listen=(e:Event)=>{
    const m=(e as CustomEvent).detail;
    if(e.type==="od-seats"){roster(m.seats,m.own);return;}
    if(m.action==="zoom"){zoom=m.value;return;}
    if(reduce)return;
    const guest=people.get(rl?(seatNo??0)-1:m.value);
    // (blackjack: timed to the chip clip of art/casino/anim/motion.json that plays at the same moment, 30 frames a
    // second: the dealer's reach starts on frame 2 of a win, 11 of a loss, 42 of a surrender, and lasts 35 frames)
    const reach=(clip:string,frame:number):Act=>({clip,start:last+frame/30,span:35/30});
    if(m.action==="bet"&&guest){guest.reach=last;guest.act={clip:"pushlight",start:last,span:.8};}
    if(m.action==="surrender"){
      if(guest){guest.reach=last;guest.act={clip:"surrender",start:last+2/30,span:34/30,hold:1.25,back:.45};}
      dealerAct=reach("pushheavy",42);
    }
    if(m.action==="deal"&&!(dealerAct?.clip==="pushlight"&&last<actEnd(dealerAct)))dealerAct={clip:"pushlight",start:last,span:.62};
    // (roulette: the ball leaves her hand 0.7 s after the cue, on the push's fifth frame)
    if(m.action==="launch")dealerAct={clip:"pushlight",start:last,span:1.3};
    if(m.action==="pay"){
      if(rl){
        // (the cue comes as the camera leaves the wheel: she moves once the table is back in view, a second later)
        dealerAct={clip:m.value?"pushmedium":"pushheavy",start:last+1,span:1.17};
        if(m.value&&guest)guest.act={clip:"victory",start:last+1.2,span:.9,hold:.9,back:.5};
      }else{
        if(m.result==="win")dealerAct=reach("pushmedium",2);
        else if(m.result==="loss")dealerAct=reach("pushheavy",11);
        else if(m.result==="part")dealerAct=reach("pushheavy",42);
        if(guest&&(m.result==="win"||m.result==="loss"))
          guest.act={clip:m.result==="win"?"victory":"defeat",start:last+.15,span:.9,hold:.9,back:.5};
      }
    }
  };
  root.addEventListener("od-play",listen);root.addEventListener("od-seats",listen);
  let node:HTMLElement|null=null;
  let lastTransform="";
  function repaint(now:number){
    if(off)return;
    const s=floor.scene(),a=s.art;
    const t=now/1000;
    const dt=last?clamp(t-last,0,.08):0;last=t;
    const px=Math.min(devicePixelRatio||1,2,2500/innerWidth,2100/innerHeight);
    if(innerWidth!==w||innerHeight!==h||dpr!==px){
      w=innerWidth;h=innerHeight;dpr=px;
      for(const layer of [bg,fg]){layer.width=Math.round(w*px);layer.height=Math.round(h*px);}
      for(const ctx of [g,p]){ctx.scale(px,px);ctx.imageSmoothingQuality="high";}
    }
    p.clearRect(0,0,w,h);
    paintInterior(g,w,h,a,s.floor,reduce?0:t);
    if(!begin)begin=performance.now()/1000;
    const entry=reduce?1:smooth((t-begin)/.75);
    const exit=depart?smooth((t-depart-SIT_SECONDS*.8)/.36):0;   // (the table goes once you are up and stepping away)
    const main=entry*(1-exit);
    const time=reduce?0:t;
    patrons(g,s,key,w,h,time);
    tableZoom+=((desired&&!zoom?1:0)-tableZoom)*(reduce?1:1-Math.exp(-10*dt));
    const detail=tableZoom*(1-zoom);
    const narrow=w/h<.92,short=h<500;
    const span=Math.min(w*(rl?.784:.715),h*(rl?1.24:.953))*(short?.92:1);
    const u=span*(.79+.21*main)*(1+detail*(narrow?(rl?.93:.40):(rl?.29:.16))+zoom*.69);
    const v=u*(rl?1120/2400:1058/1400),angle=((rl?40:47)+13*(1-main)-detail*29-zoom*13)*Math.PI/180;
    const r:Geometry={x:w/2+u*(zoom*.25-(rl?detail*.188:0)),y:h*(narrow?.455:short?.465:.46)+h*(1-main)*.044,u,v,dist:u*2.13,sin:Math.sin(angle),cos:Math.cos(angle)};
    node??=root.querySelector<HTMLElement>(rl?".rl-stage":".cs-table");
    if(node){
      surfaces.set(node,r);
      const transform="translate(-50%,"+(rl?"-47.008547%":"-50%")+") perspective("+r.dist+"px) rotateX("+angle+"rad)";
      const mark=[transform,r.x,r.y].join();
      if(mark!==lastTransform){
        node.style.width=u*(rl?1.2:1)+"px";node.style.height=v*(rl?1872/1120:1)+"px";
        node.style.left=r.x+"px";node.style.top=r.y+"px";node.style.transform=transform;
        node.style.setProperty("--od-unit",u+"px");node.style.setProperty("--cw",u*(narrow?.085:.074)+"px");
        lastTransform=mark;
      }
    }
    dealer(g,r,t,dealerAct);plinth(g,r,rl);
    const points:Array<[number,number,number]>=rl?[[.996,.53,-1],[.818,.957,-.28],[.617,.957,-.12],[.416,.957,0],[.207,.957,.28],[.004,.53,1]]:
       [[.961,.525,-1],[.795,.862,-.54],[.5,.954,0],[.205,.862,.54],[.039,.525,1]];
    for(let i=0;i<count;i++){
      const [tx,ty,face]=points[i]!,side=Math.abs(face)>.89;
      const unit=u*(rl?.182:.218)*(side?.95:1);
      const [cx,cy]=at(r,tx,ty);
      const x=cx-face*unit*(side?.255:rl?.07:.18);
      const y=cy+unit*(side?.194:rl?.459:.456);
      const person=people.get(i);
      if(person){
        const leave=person.leaving||(!!depart&&person.you);
        // (you sit down once the table has started to come into view, and get up before it leaves: casinoSit.ts)
        const maySit=!person.you||t-begin>.3;
        if(leave||maySit)person.sat=reduce?(leave?0:1):clamp(person.sat+(leave?-1:1)*dt/SIT_SECONDS);
        if(leave&&!person.sat&&!depart)people.delete(i);
      }
      const who=people.get(i);
      const row=side?(face>0?2:6):Math.abs(face)>.24?(face>0?3:5):4;
      // (a player in the live room is their own figure even before their pose says which table they sit at)
      const id=who?.you?null:(s.people.find(n=>n.name===who?.name&&n.table===key)??s.people.find(n=>n.name===who?.name))?.id;
      // One figure a seat, the game's 3D character: you and the players in the room in their own look, a seated guest
      // who is not in the room as one of the house's people, all on the live rig (their clothes included), as on the floor.
      let portrait:HTMLCanvasElement|undefined,move=null as ReturnType<SitFigure["move"]>;
      if(who){
        const look=id===undefined?null:s.lookOf?.(id);
        const cast:Who|null=id===undefined?{npc:"guest:"+who.name}:look?{id,...look}:null;
        // (on the live rig, as the floor draws the seated: the seated portrait in its act, a new pose each frame; the sit
        // and the rise from the same rig. The wardrobe's own drawing only while the rig's pictures load: owner, the
        // figure stood at the stool instead of sitting on it)
        const sp=cast?castSprites(cast):null;
        let dressedFig:HTMLCanvasElement|undefined;
        if(!sp&&cast){
          const k0=who.name+":"+(who.you?1:0);
          let dcv=figures.get(k0);
          if(!dcv){dcv=document.createElement("canvas");figures.set(k0,dcv);}
          dressedFig=dressedPortrait(dcv,cast,row,t,who.act);
        }
        if(sp||dressedFig){
          const k=who.name+":"+(who.you?1:0);
          if(dressedFig)portrait=dressedFig;
          else{
            let cv=figures.get(k+":3d");
            if(!cv){cv=document.createElement("canvas");figures.set(k+":3d",cv);}
            portrait=castPortrait(cv,sp!,row,t,who.act);
          }
          // walking up to the chair and lowering onto it, or rising and stepping away (owner: "the animation where
          // player sits down and gets up at the casino table isnt there")
          if(who.sat<1&&!reduce&&sp){
            let fig=sitters.get(k);
            if(!fig){fig=new SitFigure();sitters.set(k,fig);}
            move=fig.move(sp,face,row,who.sat,!(who.leaving||(!!depart&&who.you)),true,t);
          }else sitters.delete(k);
        }else if(id!==undefined)portrait=s.portrait(id,row);
      }
      const sit=who?smooth(who.sat):1;
      const reach=who&&!reduce?Math.sin(Math.PI*clamp((t-who.reach)/.53)):0;
      p.save();p.translate(x,y);
      // (no yellow glow or ring marks you: owner, "remove the yellow glowing thing following my character")
      paintChair(p,a,face,unit,who?.name??null,!!who?.you,sit,time,reach,portrait,move);
      p.restore();
      if(who&&rl&&!zoom&&detail<.2&&y+unit*.43<h-(short?46:91)){
        label(p,x,y+unit*.415,who.you?"You":who.name,who.you?"#ffd073":"#ffefd2",clamp(unit*.078,9,13));
      }
    }
    if(depart&&t-depart>SIT_SECONDS*.8+.34){finish?.();finish=undefined;}
    raf=requestAnimationFrame(repaint);
  }
  repaint(performance.now());
  // who sits in which chair here, for the browser tests (tests/browser/casino_seat.js): chair i is the floor's stool i
  (root as HTMLElement&{roomState?:()=>unknown}).roomState=()=>({count,seat:seatNo,
    chairs:[...people].map(([i,a])=>({i,seat:a.seat,name:a.name,you:a.you,sat:+a.sat.toFixed(2),sitting:!!sitters.get(a.name+":"+(a.you?1:0))}))});
  return {roster,exit(){
    if(reduce||off||seatNo===null)return Promise.resolve();
    desired=0;zoom=0;depart=performance.now()/1000;
    return new Promise<void>(ok=>{finish=ok;});
  },destroy(){
    off=true;cancelAnimationFrame(raf);finish?.();delete (root as HTMLElement&{roomState?:unknown}).roomState;
    root.removeEventListener("od-seats",listen);root.removeEventListener("od-play",listen);
    bg.remove();fg.remove();closer.remove();take.remove();root.classList.remove("od-room");
  }};
}
