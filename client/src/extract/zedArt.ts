import type { ZedType } from "./zedTypes.js";

export type Pt=[number,number]

// The same joints drive the silhouette, costume, and detached pieces. Bake each small
// painted part once at double resolution; a crowd reuses it through every animation.
// The cache only depends on fixed costume choices and the eight camera angles.
export type Cut = "torso" | "sleeve" | "forearm" | "hand" | "thigh" | "shin" | "boot";
type Material = [string,string,string,string];
const jeans: Material = ["#252b38","#485365","#343c4d","#202632"];
const violet: Material = ["#603b59","#915a84","#72486e","#482f49"];
const flesh: Material = ["#70865d","#acc297","#8ba67f","#576f53"];
const hide: Material = ["#47312c","#83594a","#633f35","#352527"];
const black:Material=["#17202c","#404856","#2b3241","#121725"];
const metal:Material=["#222b3a","#737f8c","#455267","#192433"];
const rusty:Material=["#922638","#ed5e56","#c63034","#711e32"];
const orange:Material=["#ab4513","#ff923c","#ec5b1b","#9a3213"];
const yellow:Material=["#9e641c","#fcd774","#e5a23f","#864822"];
const teal:Material=["#103138","#397072","#1d4a50","#112331"];
const pale:Material=["#497780","#c1ded7","#84bfc5","#557d8a"];
const wrap:Material=["#796755","#ffedc4","#d7cab3","#8e8177"];
type Outfit={top:Material;pants:Material;skin:Material;boot:Material};
const clothes:Record<ZedType,Outfit>={
  walker:{top:violet,pants:jeans,skin:flesh,boot:hide},
  runner:{top:rusty,pants:black,skin:flesh,boot:rusty},
  worker:{top:orange,pants:jeans,skin:flesh,boot:yellow},
  brute:{top:metal,pants:black,skin:flesh,boot:black},
  stalker:{top:teal,pants:black,skin:flesh,boot:black},
  crawler:{top:pale,pants:pale,skin:flesh,boot:wrap}
};
type Ink=string|CanvasGradient;
function dress(g:CanvasRenderingContext2D,type:ZedType,kind:Cut,part:number,u:number,v:number,
  cloth:(n:number,m:Material,x?:number)=>CanvasGradient,
  fill:(p:string,c:Ink,rim?:string,size?:number)=>void,
  stroke:(p:string,c:string,size?:number)=>void,
  round:(x:number,y:number,w:number,h:number,m:Material)=>void,
  oval:(x:number,y:number,w:number,h:number,p:Ink,a?:number)=>void):boolean {
  const {top,pants,skin}=clothes[type], heavy=type==="brute";
  const stripe=(y:number,m:Material,h:number,w:number)=>{
    g.save();g.translate(0,y);g.scale(w/10,h/4);
    fill('M-10 0 Q-2 3 10 0 V4 Q-1 7 -10 4 Z',cloth(10,m),'#13172440',.5);
    g.restore();
  };
  const reflective=(y:number,w:number)=> {
    stripe(y,yellow,6,w);
    stripe(y+1.3,['#c5bb5f','#fdffda','#e6e6ae','#99976c'],2.9,w+.1);
  };
  if(kind==="torso") {
    oval(0,38,21,11,cloth(21,pants));
    const panel=(fn:()=>void)=>{
      g.save();g.translate(u*11,0);g.scale(Math.max(.37,Math.abs(v))*(v<-.2?-1:1),1);fn();g.restore();
    };
    fill("M-21 3 Q-21 -11 -6 -12 Q13 -14 21 -2 Q22 3 20 16 L21 37 Q19 45 0 45 Q-20 45 -21 37 L-20 14 Z",cloth(21,top));
    if(type==="brute"){
      fill('M-22 -1 L-6 -9 H10 L23 0 L21 14 L18 18 L20 35 L12 40 H-12 L-21 33 L-19 18 L-23 13 Z',cloth(23,black));
      for(let n=0;n<3;n++){
        g.save();g.translate(0,n*7);
        fill('M-19 12 L0 16 L19 12 L18 20 L0 24 L-18 20 Z',cloth(20,metal));
        stroke('M-15 14 L0 17 L13 14','#ebf7fc5c',1.2);
        g.restore();
      }
      panel(()=>{
        fill('M-20 0 L-12 -8 L12 -8 L20 0 L16 14 L0 18 L-16 14 Z',cloth(19,metal),'#1d2637',1.6);
        stroke('M-14 1 L-11 9 L0 12 L11 9 L14 1','#273242',3);
        stroke('M-10 7 L0 10 L10 7','#deab68',1.8);
        stroke('M-14 0 L-10 6 M-9 2 L-7 4','#eff6f774',1.1);
      });
      stripe(32,black,6,21);
      for(const x of [-11,0,11]){g.save();g.translate(x,35);
        fill('M-4 -2 H4 V7 H-4Z',cloth(5,metal),'#172131',1.7);stroke('M-2 1 H2','#222838',1.7);g.restore();}
    }else if(type==="runner"){
      stripe(35,black,4,21);
      panel(()=>{
        fill('M-19 -2 L0 7 L19 -2 L19 9 L0 18 L-19 9 Z',cloth(20,wrap));
        fill('M-18 5 L0 13 L18 5 L18 8 L0 16 L-18 8Z',cloth(18,rusty),'',0);
        stroke('M-15 16 L-9 28 M-11 17 L-7 23','#602638',2.1);
        fill('M-9 32 L-4 26 L-3 31 L4 27 L0 34Z','#632339');
      });
    }else if(type==="worker"){
      panel(()=>{
        for(const x of [-1,1]){
          g.save();g.scale(x,1);
          stroke('M8 30 Q9 12 14 -8','#ffc52e',7.5);
          stroke('M8 30 Q9 12 14 -8','#eff7cf',3.5);
          g.restore();
        }
        if(v>0)stroke('M0 -5 V37','#8a360f',1.9);
      });
      reflective(22,21);reflective(30,21);stripe(38,black,4,21);
      panel(()=>{if(v<-.1)return;
        fill('M3 7 H15 V17 L8 20 L3 17Z','#eb6a2d');
        stroke('M4 10 H14','#a94017',2);
        oval(9,9,1.3,1.3,'#e4e5be');
        stroke('M-15 16 L-9 20 M-12 14 L-9 16','#8c361c',1.6);
      });
    }else if(type==="stalker"){
      fill('M-21 -3 Q-5 -15 20 -6 L17 8 L3 19 L-19 10Z',cloth(20,black));
      panel(()=>{
        fill('M-18 -4 L0 6 L18 -4 L16 7 L0 14 L-16 7 Z',cloth(18,teal));
        stroke('M-18 7 L0 14 V42','#0b232a',2.1);
        stroke('M-9 8 L-9 18 M8 8 L8 19','#74b6af',1.5);
        oval(-9,19,1.2,2,'#c1e5d3');oval(8,20,1.2,2,'#c1e5d3');
        stroke('M16 22 L7 31 M-16 22 L-7 31','#0a2b35',3.5);
        stroke('M17 22 L8 31 M-17 22 L-8 31','#569595',1.3);
      });
      fill('M-21 35 Q-3 41 21 35 L22 47 L16 44 L13 53 L0 45 L-12 48 L-11 41 L-19 45 Z',cloth(23,teal));
    }else{
      for(let j=0;j<5;j++) for(let i=0;i<5;i++)
        oval(i*7-15+(j%2)*3,j*7+4,.9,1.4,'#255c7e75',.55);
      panel(()=>{
        stroke('M-16 -6 L0 10 L16 -6','#c5ebe0',4.4);
        stroke('M-16 -6 L0 10 L16 -6','#427681',1.4);
        fill('M-3 15 L10 13 L12 21 L-1 23 Z','#eceddf');
        stroke('M0 18 L8 17 M1 20 L4 19.5','#518597',1.3);
      });
      fill('M-21 32 Q-2 38 21 32 L20 47 L16 43 L8 51 L2 48 L-5 53 L-12 45 L-22 48 Z',cloth(22,pale));
    }
    oval(0,-6,14,6,'#0f172a99');
    fill("M-9 -14 Q0 -18 9 -14 L9 -7 Q8 -1 0 -1 Q-8 -1 -9 -7 Z",cloth(9,skin));
    stroke("M-13 -6 Q-2 4 13 -6","#ffffff44",1.6);
    return true;
  }
  if(kind==="sleeve"){
    const arm=type==="runner"||type==="crawler"?skin:type==="worker"?jeans:top;
    fill('M-9 1 Q-9 -9 0 -9 Q10 -8 9 1 L8 25 Q0 30 -8 25 Z',cloth(9,arm));
    round(0,25,7,7,arm);
    if(heavy){
      fill('M-13 0 L-9 -9 Q0 -15 10 -8 L13 5 L11 15 L0 19 L-12 13Z',cloth(14,metal),'#171f2d',1.5);
      stroke('M-9 1 Q-6 -8 5 -8','#c7d7e677',1.7);
      stripe(10,black,4,12);stripe(20,metal,4,10);
    } else if(type==="crawler"||type==="runner"){
      fill('M-10 2 Q-8 -9 0 -9 Q9 -9 10 2 L10 12 L5 11 L2 15 L-2 12 L-9 14 Z',cloth(10,top));
      stripe(5,type==="runner"?wrap:pale,3,10);
      oval(-5,19,1.6,2.9,'#24543886',.45);
    }else if(type==="worker"){
      reflective(13,10);
      fill('M-9 0 Q-7 -8 0 -8 Q7 -7 9 0 L10 7 Q1 12 -10 7 Z',cloth(10,top));
    }else {
      stripe(17,black,4,9);stripe(21,teal,3,9);
      stroke('M-5 1 L-2 10 M-2 1 L0 6','#102b37',1.3);
    }
    return true;
  }
  if(kind==="forearm"){
    fill('M-7 -1 Q0 -5 7 -1 Q8 8 5.3 20 Q0 22 -5.3 20 Q-8 8 -7 -1',cloth(7.6,skin));
    if(heavy){
      fill('M-9 -3 Q0 -6 10 -3 L9 17 L4 21 L-8 19 Z',cloth(10,metal));
      stripe(1,black,4,10);stripe(13,black,4,9);
      stroke('M-5 6 L-4 10','#f0b352',2.4);
    }else if(type==="worker"){
      fill('M-8 -2 Q0 -6 8 -2 L7 17 H-7Z',cloth(9,jeans));stripe(10,yellow,7,8);
    }else if(type==="runner"){
      stripe(12,wrap,5,7);stripe(14,rusty,1.5,7);
    }else if(type==="stalker"){
      for(let i=0;i<4;i++){g.save();g.rotate(i%2?.1:-.1);stripe(i*4,i%2?black:teal,5,8);g.restore();}
    }else{
      if(part===1){stripe(10,wrap,6,7);stroke('M-3 14 H3','#386b99',1.9);}
      else {stripe(2,pale,3,8);oval(1,11,2.4,1.6,'#3d614869');}
    }
    return true;
  }
  if(kind==="hand"&&(heavy||type==="worker"||type==="stalker")){
    const glove=heavy?black:type==="worker"?yellow:teal;
    round(0,-1,10.1,10.2,glove);
    for (const dx of [-5,0,5]) round(dx,5.7-Math.abs(dx)*0.21,3.6,4.6,type==="stalker"?skin:glove);
    const thumb=(part===1?1:-1)*(v<0?-1:1);
    round(thumb*7,-1,4.2,5.8,glove);stripe(-5,heavy?metal:black,3,8);
    return true;
  }
  if(kind==="thigh"){
    fill('M-10 0 Q-9 -9 0 -9 Q10 -9 10 0 L9 32 Q9 40 0 40 Q-9 40 -9 32 Z',cloth(10.4,pants));
    if(type==="runner"){
      stroke('M-7 6 V22','#edcbae',2.6);stripe(20,rusty,4,10);
      round(0,31,8.4,8.3,skin);
    }else if(type==="worker"||heavy){
      stripe(13,heavy?metal:black,5,10);
      fill('M-9 6 H5 L6 19 L-8 20 Z',cloth(9,heavy?metal:jeans));
      stroke('M-8 10 H4','#172432',1.4);
      oval(-1,9,1,1,'#bac6ca');
    }else stroke('M-8 5 V27','#4b7581',1.8);
    return true;
  }
  if(kind==="shin"){
    const mat=type==="runner"?skin:pants;
    fill('M-8 0 Q0 -4 8 0 Q10 13 7 26 L6 30 H-6 L-7 26 Q-10 14 -8 0 Z',cloth(9.1,mat));
    if(type==="runner"){
      stripe(13,wrap,9,9);stripe(15,rusty,2,9);
    }else if(heavy){
      if(v>-.05){
        g.save();g.translate(u*4,0);
        fill('M-8 1 L-4 -7 H4 L8 1 L6 11 L0 14 L-7 10 Z',cloth(8,metal));
        stroke('M-5 3 L0 6 L5 3','#212c3a',2);g.restore();
      }
      stripe(14,metal,4,9);
    }else if(type==="worker")reflective(13,9);
    else{stripe(11,teal,5,9);stripe(18,teal,3,9);}
    return true;
  }
  return false;
}

const pieces = new Map<string, HTMLCanvasElement>();
const lengths: Record<Cut,number> = {torso:36,sleeve:26,forearm:20,thigh:32,shin:30,hand:0,boot:0};
const pad: Record<Cut,number> = {torso:27,sleeve:15,forearm:13,thigh:14,shin:13,hand:15,boot:26};

function costume(kind:Cut, part:number, row:number, type:ZedType):HTMLCanvasElement {
  // Stripes stay on the same arm; the exposed knee and patch face the viewer only from the front.
  const {pants:denim,top:plum,skin,boot:leather}=clothes[type];
  const angle = kind === "sleeve" || kind === "forearm" || kind === "thigh" ? 0 : row;
  const key = type + "/" + kind + "/" + part + "/" + angle;
  let sheet = pieces.get(key);
  if (sheet) return sheet;
  const l = lengths[kind], r = pad[kind], a = angle * Math.PI / 4;
  const u = Math.sin(a), v = Math.cos(a);
  sheet = document.createElement("canvas");
  sheet.width = 4*r; sheet.height = 2*(l+2*r);
  const g = sheet.getContext("2d")!;
  g.setTransform(2,0,0,2,2*r,2*r);
  g.lineJoin = "round"; g.lineCap = "round";
  type Paint = string|CanvasGradient;
  function cloth(radius:number, colors:Material, x=0) {
    const grad=g.createLinearGradient(x-radius,0,x+radius,0);
    grad.addColorStop(0,colors[0]); grad.addColorStop(0.26,colors[1]);
    grad.addColorStop(0.57,colors[2]); grad.addColorStop(1,colors[3]);
    return grad;
  }
  function fill(d:string, paint:Paint, rim="#100d224d", line=0.85) {
    const p = new Path2D(d);
    g.fillStyle=paint; g.fill(p);
    if(line) { g.lineWidth=line;g.strokeStyle=rim;g.stroke(p); }
  }
  function stroke(d:string, paint:string, width=1) {
    g.lineWidth=width;g.strokeStyle=paint;g.stroke(new Path2D(d));
  }
  function oval(x:number,y:number,rx:number,ry:number,paint:Paint,angle=0) {
    g.beginPath();g.ellipse(x,y,rx,ry,angle,0,Math.PI*2);g.fillStyle=paint;g.fill();
  }
  function round(x:number,y:number,rx:number,ry:number,colors:Material) {
    const light = g.createRadialGradient(x-rx*.28,y-ry*.35,0,x,y,Math.max(rx,ry)*1.08);
    light.addColorStop(0,colors[1]);light.addColorStop(.65,colors[2]);light.addColorStop(1,colors[3]);
    oval(x,y,rx,ry,light);
  }
  if (type!=="walker" && dress(g,type,kind,part,u,v,cloth,fill,stroke,round,oval)) {
    // Individually painted equipment on the same limb socket.
  } else if (kind==="torso") {
    // Shoulder at zero, hips at 36. The back has its own rip and no patch.
    oval(0,38,21,11,cloth(21,denim));
    fill("M-21 1 Q-20 -11 -6 -12 Q12 -14 20 -3 Q22 2 20 16 L21 37 Q19 45 0 45 Q-20 45 -21 37 L-20 14 Z",cloth(21,plum));
    stroke("M-20 36 Q-1 44 20 36","#44273e",1.7);
    stroke("M-20 34 Q-1 42 20 34","#ffffff2b",0.86);
    oval(u*4,-6,13,6,"#3c243ebb");
    fill("M-9 -14 Q0 -18 9 -14 L9 -7 Q8 -1 0 -1 Q-8 -1 -9 -7 Z",cloth(9,skin));
    stroke("M-12 -6 Q-2 4 12 -6","#a06a90",1.6);
    g.save();
    g.translate(10*u,2);
    if (v<0) g.scale(-1,1);
    g.scale(Math.max(0.42,Math.abs(v)),1);
    fill("M-17 4 L-9 7 L-6 11 L-2 12 L6 20 L-6 15 L-10 14 L-12 10 Z","#39233c");
    stroke("M-16 6 L-10 14 L-6 16 L5 21","#ad719355",0.92);
    g.restore();
    if (v>0.5) {
      g.save();g.translate(v*11+u*11,32);g.rotate(-0.13);g.scale(v,1);
      fill("M-5 -4 H5 V4 H-5 Z","#ab7650","#4a2b36");
      for (const side of [-3,3]) stroke("M-4 "+side+" h1 M-1 "+side+" h1 M2 "+side+" h1","#f0d29d",1.05);
      g.restore();
    }
  } else if (kind==="sleeve") {
    round(0,25,7,7,skin);
    fill("M-9 1 Q-9 -9 0 -9 Q9 -9 9 1 L9.7 23 Q1 27 -9.7 23 Z",cloth(10,plum));
    stroke("M-9 22 Q-1 25 9 22","#452940",1.4);
    stroke("M-8 20 Q0 23 8 20","#cc9cba67");
    stroke("M-6 0 Q-5 -5 1 -6","#ebb9d645",1.55);
  } else if (kind==="forearm") {
    fill("M-7 -1 Q0 -5 7 -1 Q8 8 5.3 20 Q0 22 -5.3 20 Q-8 8 -7 -1",cloth(7.6,skin),"#17202c37",0.65);
    if (part===1) {
      for(let i=0;i<3;i++){
        g.save();g.translate(0,i*4.2);g.rotate(i===0?0.09:-0.09);
        const color:Material=i===1?["#946033","#ce9a62","#aa774f","#87573a"]:["#ae854e","#ffecba","#e7cd99","#af894f"];
        fill("M-7.6 0 Q0 2.5 7.6 0 L7.3 4 Q0 7 -7.4 4 Z",cloth(8,color),"#37233252",0.57);
        g.restore();
      }
    } else {
      oval(-3,6,1.55,2.45,"#4b603c7f",-0.18);
      oval(0,10,.8,1,"#4b603c73");
    }
  } else if (kind==="hand") {
    const thumb=(part===1?1:-1)*(v<0?-1:1);
    round(0,-0.6,9.0,9.6,skin);
    for (const dx of [-4.2,0,4.2]) round(dx,5.7-Math.abs(dx)*0.21,3.3,4.1,skin);
    round(thumb*6.4,-0.45,4.0,5.5,skin);
  } else if (kind==="thigh") {
    fill("M-10 0 Q-9 -9 0 -9 Q10 -9 10 0 L9 32 Q9 40 0 40 Q-9 40 -9 32 Z",cloth(10.4,denim));
    stroke("M-8 4 L-7 26","#b7c5dc38",0.84);
    stroke("M-7 27 Q-4 29 5 29","#151e303b",1.4);
  } else if(kind==="shin") {
    fill("M-8 0 Q0 -4 8 0 Q10 13 7 26 L6 30 H-6 L-7 26 Q-10 14 -8 0 Z",cloth(9.1,denim),"#1721344d",0.7);
    stroke("M-6 8 L-6 19","#bac6db2b",1);
    stroke("M-7 22 Q0 24 7 22","#131b2b",1.5);
    if(part===8 && v>0.52 && type==="walker"){
      const cx=u*6;
      oval(cx,-1,7*v,4.9,"#281b2b",-0.22);
      round(cx,-1.1,6*v,3.8,skin);
      stroke("M-5 3 L-3 4 M3 3 L6 2","#b09c8380",0.9);
    }
  } else {
    // Boot soles stay parallel to the floor and rotate with the eight projected toe offsets.
    const x=13*u, y=4*v;
    const shoe=(offset:number, color:Paint)=>{
      g.beginPath();g.moveTo(-8,offset);g.lineTo(x-8,y+offset);
      g.ellipse(x,y+offset,8,6,0,0,2*Math.PI);g.moveTo(x+8,y+offset);
      g.lineTo(8,offset);g.ellipse(0,offset,8,6,0,0,2*Math.PI);g.fillStyle=color;g.fill();
      g.beginPath();g.lineWidth=13;g.moveTo(0,offset);g.lineTo(x,y+offset);g.strokeStyle=color;g.stroke();
    };
    shoe(3.5,"#211c24"); shoe(1.6,type==="runner"?"#e4ddbd":"#47302d"); shoe(-0.3,cloth(9+Math.abs(x/2),leather,x/2));
    round(0,-3.5,8.1,7.8,leather);
    stroke("M-7 -7 Q0 -4 7 -7","#392327",2.2);
    if(v>=-0.01) {
      round(x,-0.4+y,7.7,5.7,leather);
      for(let i=0;i<3;i++){
        const cx=x*(0.2+i*0.16), cy=-5+2.25*i+y*0.28;
        g.save();g.translate(cx,cy);g.rotate(-u*0.79);stroke("M-4 0 Q0 1.5 4 0",type==="runner"?"#fff5da":"#362327",1.13);g.restore();
      }
    }
  }
  pieces.set(key,sheet);
  return sheet;
}

export function paintPart(c:CanvasRenderingContext2D, a:Pt, b:Pt, kind:Cut, part:number, row:number, type:ZedType) {
  const sheet=costume(kind,part,row,type), r=pad[kind];
  if (kind==="hand" || kind==="boot") {
    c.drawImage(sheet,a[0]-r,a[1]-r,r*2,r*2);
    return;
  }
  // Only stretch along the projected bone. The width and the two hit-test endpoints stay fixed.
  const dx=b[0]-a[0], dy=b[1]-a[1], length=Math.hypot(dx,dy);
  c.save();
  c.translate(a[0],a[1]);c.rotate(Math.atan2(-dx,dy));
  if (kind==="forearm") {
    // The reach can triple during a shove. Map both skin endpoints exactly onto the wrist and elbow.
    const scale=Math.max(0.4,length/lengths.forearm);
    c.drawImage(sheet,-r,-r*scale,r*2,sheet.height*0.5*scale);
  } else c.drawImage(sheet,-r,-r,r*2,length+2*r);
  c.restore();
}

// The head and headgear share one pivot, including when a head is detached.
// Cache per source so an asset reload never returns the previous sheet.
const portraits = new WeakMap<CanvasImageSource, Map<string,HTMLCanvasElement>>();
export function paintHead(c:CanvasRenderingContext2D,heads:CanvasImageSource,row:number,x:number,y:number,type:ZedType):void{
  const valid=!!heads && (heads as HTMLImageElement).naturalWidth!==0;
  let atlas=portraits.get(heads);
  if (!atlas) { atlas=new Map(); if(heads) portraits.set(heads,atlas); }
  const id=type+":"+row+(valid?"":"_standin");
  let pic=atlas.get(id);
  if (!pic) {
    pic=document.createElement("canvas"); pic.width=192; pic.height=192;
    const g=pic.getContext("2d")!;
    g.setTransform(2,0,0,2,96,96);
    g.lineJoin="round"; g.lineCap="round";
    const turn=Math.min(row,8-row), v=Math.cos(turn*Math.PI/4), u=Math.sin(turn*Math.PI/4);
    const center=turn===0||turn===4?0:turn===1?1:-2;
    const ramp=(x:number,w:number,...colors:string[])=>{
      const m=g.createLinearGradient(x,0,x+w,0);
      const vals=row<=4?colors:colors.reverse();
      vals.forEach((s,j)=>m.addColorStop(j/(vals.length-1),s));
      return m;
    };
    const draw=(d:string,color:string|CanvasGradient,border="#17122578",size=1)=>{
      const path=new Path2D(d);g.fillStyle=color;g.fill(path);
      if(size){g.strokeStyle=border;g.lineWidth=size;g.stroke(path);}
    };
    const line=(d:string,color:string|CanvasGradient,size=1)=>{
      g.lineWidth=size;g.strokeStyle=color;g.stroke(new Path2D(d));
    };
    const oval=(cx:number,cy:number,w:number,h:number,color:string|CanvasGradient,rot=0)=>{
      g.fillStyle=color;g.beginPath();g.ellipse(cx,cy,w,h,rot,0,2*Math.PI);g.fill();
    };
    const flip=()=>{if(row>4)g.scale(-1,1);};
    const hood=type==="stalker";
    if(hood) {
      oval(center,-2,34,37,"#111a23");
      oval(center,19,32,19,"#0f222d");
    }
    if(valid){
      g.save();if(type==="worker"||type==="brute"){g.beginPath();g.rect(-34,-14,68,58);g.clip();}
      g.drawImage(heads,0,row*96,96,96,-48,-48,96,96);
      g.restore();
    }else{
      g.save();flip();
      oval(0,1,26,33,ramp(-26,52,"#839970","#b7cb97","#91a774","#53604a"));
      if(turn<=2){
        const f=Math.max(.28,v),x=22*u;
        g.save();g.translate(x,12);g.scale(f,1);
        for(const s of [-1,1]) {
          oval(s*10,0,8,7,"#311e31");oval(s*10,1,2,3,"#fff2aa");
        }
        oval(0,15,9,4,"#29192b");g.restore();
      }
      g.restore();
    }
    g.save();flip();g.translate(center,0);
    if(type==="runner"){
      const band=ramp(-28,56,"#943045","#f16457","#e53436","#781734");
      if(turn>=2){
        g.save();g.translate(-24*u,-9+v*6);
        draw('M0 1 Q-11 1 -17 9 L-11 8 L-12 13 Q-5 9 3 5 Z',band);
        draw('M-2 3 Q-7 14 -4 23 L1 20 L4 23 L5 2 Z',band);
        g.restore();
      }
      draw('M-26 -12 Q-6 -6 25 -12 L26 -4 Q0 4 -26 -3 Z',band);
      line('M-25 -9 Q-6 -4 25 -9','#ffc996',1.8);
      line('M-18 -8 L-12 -7.4','#fffadd',1.6);
      if(turn>=2){
        oval(-23*u,-6,6,5,band);line('M'+(-23*u-3)+' -8 l5 3','#ff9076',1.4);
      }
    }else if(type==="brute"){
      const metal=ramp(-34,68,"#202638","#697585","#394456","#273347","#101628");
      const edge=ramp(-34,68,"#171d2a","#525c6b","#28313f","#122033");
      draw('M-32 5 Q-36 -37 -7 -39 Q33 -43 31 -3 L31 1 Q-3 -4 -32 5 Z',metal);
      line('M-26 -16 Q-19 -36 3 -35','#d6eaf75c',1.8);
      line('M-28 -11 L-21 -9 M-14 -27 L-6 -31','#e6f3fa6e',1.6);
      draw('M-32 1 L-32 -5 Q2 -12 32 -5 L33 1 Q1 -1 -32 5 Z',edge);
      if(turn<=2){
        const cx=turn===0?0:turn===1?10:23;
        g.save();g.translate(cx,0);g.scale(turn===2?.48:turn===1?.86:1,1);
        draw('M-28 0 Q0 -4 28 0 L28 13 L23 22 Q0 27 -23 22 L-28 15 Z',ramp(-27,54,'#345267aa','#86b9c531','#46717b40','#0f304175'),'#17263a',2.3);
        line('M-24 3 Q0 -1 24 3 M-23 7 L-22 14 L-17 19','#deffff9b',1.6);
        line('M5 1 L1 6 L5 6 L-1 12 M3 7 L9 10','#c6faffae',.9);
        line('M15 3 L11 9 M19 3 L17 6','#e0ffff66',2.7);
        g.restore();
      } else {
        draw('M-32 -2 Q0 -16 30 -1 L31 18 Q1 28 -30 18 Z',metal);
        line('M-28 13 Q0 21 29 13','#101822',4);
        line('M-20 13 Q-13 15 -4 15.5','#839599',1.4);
        for(let s=0;s<3;s++)line('M'+(8+s*5)+' 5 v4','#151e2e',2.7);
      }
      for(const side of turn===0||turn===4?[-1,1]:[-1]){
        g.save();g.translate(side*(29-14*u),7);g.scale(side*(.72+.42*u),1);
        draw('M-5 -13 Q4 -17 8 -10 L9 10 Q8 20 0 21 L-6 18 L-8 -4 Z',edge);
        draw('M-5 -3 L3 -5 L6 0 L5 9 L-1 15 L-5 12 Z',metal);
        oval(-1,-7,3,3,'#192435');oval(-1,-7.8,1.7,1.4,'#abb0ac');
        line('M-3 5 L3 3','#d59151',2.2);
        g.restore();
      }
    }else if(type==="worker"){
      const crown=ramp(-32,64,'#a85814','#ffcb4e','#f8aa17','#d7840c','#a54f0b');
      const bright=ramp(-25,50,'#cb7a18','#ffed9b','#ffcb36','#df8a08');
      draw('M-31 -3 Q-31 -40 -2 -40 Q30 -40 30 -4 L31 0 Q0 9 -31 1 Z',crown);
      line('M-26 -15 Q-18 -35 -3 -35','#fff7b174',2.1);
      g.save();g.translate(11*u,0);g.scale(1-.48*u,1);
      draw('M-7 -13 L-6 -37 Q-6 -43 0 -43 Q6 -43 6 -38 L8 -13 Q2 -10 -7 -13 Z',bright,'#b57212',1.1);
      line('M-4 -37 L-4 -17','#ffe58f',1.5);
      g.restore();
      if(turn<3){
        g.save();g.translate(u*17,0);g.scale(1-.33*u,1);
        draw('M-11 -17 H11 V0 H-11Z','#b37117');
        draw('M-10 -15 H10 V-2 H-10Z','#30323c');
        draw('M-7 -13 H7 V-5 H-7Z',ramp(-7,14,'#d8ab48','#fffbd5','#fdea9d'));
        line('M-5 -11 H5','#fff8e0',2);
        g.restore();
      }
      draw('M-32 -4 Q-9 2 31 -5 Q34 -4 34 1 Q1 10 -31 2 Z',bright);
      if(turn<3){
        g.save();g.translate(8*u,0);
        draw('M-31 -1 Q-4 5 28 -2 L32 2 Q30 10 1 10 Q-25 9 -31 1 Z',crown);
        line('M-28 1 Q0 11 29 1','#ffe48b',1.6);
        g.restore();
      } else line('M-16 0 Q-5 2 10 0','#96500f',3);
      line('M-24 -12 L-17 -15 M-20 -10 L-15 -13','#80421b87',1.6);
    }else if(hood){
      const weave=ramp(-35,70,'#0e333c','#356566','#204452','#16313f','#101b2d');
      const cord=ramp(-28,56,'#35646b','#64aca6','#2e666d','#143640');
      const outer='M-30 25 Q-41 -1 -30 -25 Q-26 -39 -10 -42 L6 -44 Q36 -36 35 2 L31 23 L37 31 Q15 46 2 38 L-4 43 Q-13 38 -34 34 Z';
      const aperture=turn===0?'M-26 14 Q-23 1 1 -10 Q22 -2 25 15 Q25 29 0 35 Q-25 33 -26 14 Z':turn===1?'M-10 14 Q-7 3 14 -10 Q26 -6 29 14 Q28 30 14 34 Q-8 33 -10 14 Z':'M17 -2 L33 -9 L34 20 L23 30 L16 24 Z';
      const silhouette=new Path2D(outer);
      if(turn<=2)silhouette.addPath(new Path2D(aperture));
      g.fillStyle=weave;g.fill(silhouette,'evenodd');
      line(outer,'#0d222d',1.25);
      line('M-29 -14 Q-27 -35 -8 -38 M-30 -7 L-31 2','#6bb5b576',1.6);
      if(turn<=2){
        line(aperture,'#091e29',4);line(aperture,cord,1.8);
        g.save();g.clip(new Path2D(aperture));
        const shadow=g.createLinearGradient(0,-2,0,19);shadow.addColorStop(0,'#08121ced');shadow.addColorStop(1,'#001a2255');
        g.fillStyle=shadow;g.fillRect(-39,-11,80,52);
        const pairs=turn===0?[[-10,14],[10,14]]:turn===1?[[10,14],[25,9]]:[[26,10]];
        for(const [ex,ey] of pairs as [number,number][]){
          const light=g.createRadialGradient(ex,ey,0,ex,ey,8);light.addColorStop(0,'#6fffffdd');light.addColorStop(1,'#2cdddd00');
          oval(ex,ey,8,8,light);oval(ex,ey,2,2.55,'#affffd');
        }
        g.restore();
      }else {
        line('M'+(-u*23)+' -41 q9 22 5 30 t-6 29','#0c2b33',1.9);
      }
      line('M-30 25 Q-22 33 -6 36 M-20 34 L-12 38','#569392aa',1.9);
    }else if(type==="crawler"){
      const linen=ramp(-28,56,'#7d817d','#f7eed6','#d9d4b6','#aaa48e','#86877a');
      draw('M-27 -11 Q-13 -29 0 -29 Q23 -29 27 -9 L23 -5 Q0 -13 -25 -4 Z',linen);
      draw('M-26 -19 Q-3 -21 25 -9 L25 -2 Q-1 -10 -25 -10 Z',linen);
      draw('M-26 -9 Q-4 -3 24 -13 L28 -5 Q2 7 -25 -1 Z',linen);
      line('M-20 -7 Q-3 -2 22 -10 M-16 -17 L2 -14','#fffbe2',1.4);
      if(turn<=1){
        g.save();g.translate(turn===0?-11:9,4);g.rotate(-.18);
        draw('M-10 -5 L10 -5 L11 14 L6 19 L-9 16 Z',linen);
        line('M-8 -2 L8 0 M-9 9 L8 12','#907f70',1.3);
        line('M-9 1 L8 3 M-9 13 L6 15','#fff4d1',1.15);
        line('M-4 7 L0 7 M-2 5 V9','#557b92',1.8);
        g.restore();
      }
      if(turn===2||turn===3){
        draw('M-26 -6 L-18 -4 Q-26 17 -18 29 L-25 23 L-28 28 Q-32 11 -26 -6',linen);
        line('M-24 -3 Q-29 10 -25 17','#fff2d5',1.6);
      }
    }
    g.restore();atlas.set(id,pic);
  }
  c.drawImage(pic,x-48,y-48,96,96);
}
