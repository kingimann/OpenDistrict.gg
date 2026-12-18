// Coordinates relative to the center of the stool cushion. Two chair layers
// put the far piping behind the occupant and the curved back in front of them.
type ChairPen=CanvasRenderingContext2D;
type ChairFill=string|CanvasGradient;
type ChairXY=[number,number];
type ChairPair={base:HTMLCanvasElement;rail:HTMLCanvasElement};
const chairFrames=new Map<number,ChairPair>();
function seatGradient(c:ChairPen,x:number,y:number,u:number,v:number,...colors:string[]) {
  const g=c.createLinearGradient(x,y,u,v);
  colors.forEach((col,i)=>g.addColorStop(i/(colors.length-1),col));
  return g;
}
function seatOval(c:ChairPen,x:number,y:number,a:number,b:number,f:ChairFill,edge?:ChairFill,w=1){
  c.beginPath();c.ellipse(x,y,a,b,0,0,2*Math.PI);
  c.fillStyle=f;c.fill();
  if(edge){c.lineWidth=w;c.strokeStyle=edge;c.stroke();}
}
function seatGlow(c:ChairPen,x:number,y:number,w:number,h:number,...col:string[]){
  c.save();c.translate(x,y);c.scale(w,h);
  const m=c.createRadialGradient(0,0,0,0,0,1);
  col.forEach((v,i)=>m.addColorStop(i/(col.length-1),v));
  c.fillStyle=m;c.fillRect(-1,-1,2,2);c.restore();
}
function seatUnit(angle:number):ChairPair{
  const key=Math.round(angle*30);
  const found=chairFrames.get(key);
  if(found)return found;
  const create=()=>{
    const q=document.createElement('canvas');q.width=354;q.height=438;
    const cx=q.getContext('2d')!;cx.scale(3,3);cx.translate(59,61);cx.lineJoin=cx.lineCap='round';return cx;
  };
  const g=create(),f=create();
  const brass=['#492116','#bf7031','#ffdb8a','#fff4c9','#e0a65b','#996228','#6c3819','#ae6829','#ffc85d','#452423'];
  const wood=['#260d17','#8e4126','#78311e','#401518','#371010','#6a231a','#1f0914'];
  const velvet=['#480720','#a1112e','#bd2037','#9f102a','#670722','#541027','#83112f','#470b20'];
  function disk(r:number,y:number,h:number,colors:string[],top:string){
    g.fillStyle=seatGradient(g,-r,0,r,0,...colors);
    g.beginPath();g.ellipse(0,y+h,r,r*.435,0,0,Math.PI);
    g.ellipse(0,y,r,r*.435,0,Math.PI,0,true);g.closePath();g.fill();
    seatOval(g,0,y,r,r*.435,top);
  }
  seatGlow(g,1,56,58,26,'#0b0412ed','#0e0417bf','#0b041200');
  disk(30,51,5,wood,'#471f19');disk(30,49,2.4,brass,'#c67d39');
  disk(27,46,3,wood,'#74351e');disk(24,44,3,brass,'#b07832');
  disk(20,42,3,brass,'#603017');disk(15,40,3,brass,'#bf6a2c');
  disk(12,15,25,wood,'#692e24');
  for(let k=-4;k<=4;k++){
    const x=Math.sin(k*.31)*12;
    g.fillStyle='#210d15';g.fillRect(x-.85,13,1.6,26);
    g.fillStyle='#de874a';g.fillRect(x-.65,15,.58,23);
  }
  disk(15,36,3,brass,'#d8974b');
  for(const x of [-1,1]){
    g.save();g.transform(x,.13,0,1,0,0);
    g.fillStyle=seatGradient(g,0,28,0,34,...brass);g.fillRect(12,28,17,5);
    g.restore();
  }
  for(const [y,v,width] of [[32,'#4d1a12',5],[31,'#b2732d',4],[30,'#ffd270',1.45]] as const){
    g.beginPath();g.ellipse(0,y,30,13,0,0,2*Math.PI);g.strokeStyle=v;g.lineWidth=width;g.stroke();
  }
  disk(17,17,4,brass,'#3c110c');disk(30,13,4,wood,'#bc532c');
  seatGlow(g,0,18,33,19,'#0f0312c4','#1c08145d','#22112100');
  disk(39,10,4,wood,'#a4512e');disk(40,8,2.8,brass,'#bc723c');
  disk(41,0,9,velvet,'#900421');
  const pad=g.createRadialGradient(-10,-8,4,0,0,42);
  ['#eb3d49','#c51f37','#ae0d2b','#700723'].forEach((col,n)=>pad.addColorStop(n/3,col));
  seatOval(g,0,0,41,17.9,pad,seatGradient(g,-42,0,42,0,...brass),1.6);
  seatOval(g,0,0,37.8,16,'#00000000','#ff816680',.8);
  for(let i=0;i<15;i++){
    const t=(i+.5)*Math.PI/15;
    seatOval(g,40.6*Math.cos(t),4+17.8*Math.sin(t),1.1,1.2,'#5e1e15');
    seatOval(g,40.6*Math.cos(t),3.6+17.8*Math.sin(t),.83,.83,'#ffca69');
  }
  const a=key/30;
  const pos=(u:number,t:number,r=44):ChairXY=>[r*Math.sin(u-a),r*.48*Math.cos(u-a)+10-(53-13*Math.pow(u/1.074,2))*t];
  const rail=(ctx:ChairPen,lo:number,hi:number,fore:boolean)=>{
    if(hi-lo<.001)return;
    const curve=(start:number,end:number,t:number,r=44,move=false)=>{
      const n=Math.ceil(Math.abs(end-start)*23);
      for(let i=0;i<=n;i++){
        const p=pos(start+(end-start)*i/n,t,r);if(!i&&move)ctx.moveTo(...p);else ctx.lineTo(...p);
      }
    };
    const band=(start:number,end:number,t:number,b:number,ink:ChairFill,stroke:string)=>{
      ctx.beginPath();curve(start,end,t,44,true);curve(end,start,b);ctx.closePath();
      ctx.fillStyle=ink;ctx.fill();ctx.strokeStyle=stroke;ctx.lineWidth=1;ctx.stroke();
    };
    const gold=seatGradient(ctx,-45,0,45,0,...brass);
    band(lo,hi,1,0,gold,'#351422');
    const red=seatGradient(ctx,-46,0,46,0,...velvet);
    band(lo,hi,.945,.083,red,'#4e0a1b');
    ctx.save();ctx.clip();
    for(let i=-8;i<=8;i++){
      const s=i*.168;
      const x=pos(s,.51);
      for(const sign of [-1,1]){
        ctx.beginPath();ctx.moveTo(...pos(s+sign*.3,1));
        ctx.lineTo(...x);ctx.lineTo(...pos(s-sign*.3,0));
        ctx.strokeStyle='#47031959';ctx.lineWidth=1.6;ctx.stroke();
        ctx.save();ctx.translate(0,.74);ctx.strokeStyle='#ff897842';ctx.lineWidth=.7;ctx.stroke();ctx.restore();
      }
      if(i%2===0){
        seatGlow(ctx,x[0],x[1],5,6,'#290017a0','#3b0b1700');
        seatOval(ctx,x[0],x[1],1.23,1.34,'#e69747','#4e1312',.5);
        seatOval(ctx,x[0]-.26,x[1]-.51,.78,.66,'#ffedb7');
      }
    }
    const gloss=seatGradient(ctx,0,-32,0,30,'#ff8b663b','#ff786021','#55021008','#1f041684');
    ctx.fillStyle=gloss;ctx.fillRect(-56,-66,112,104);ctx.restore();
    for(const [z,color,l] of [[.05,gold,1.9],[.15,'#e5755794',.8],[.904,'#ff96826e',.8],[.964,gold,1.4]] as const){
      ctx.beginPath();curve(lo,hi,z,44,true);ctx.strokeStyle=color;ctx.lineWidth=l;ctx.stroke();
    }
    ctx.beginPath();curve(lo,hi,1,44,true);curve(hi,lo,1,36);ctx.closePath();
    ctx.fillStyle=seatGradient(ctx,-45,0,45,0,'#67152a','#e34950','#be1637','#7f0a22','#c21e30','#671328');ctx.fill();
    ctx.strokeStyle=gold;ctx.lineWidth=1;ctx.stroke();
    for(const u of [lo,hi]){
      if(Math.abs(Math.abs(u)-1.074)>.0001)continue;
      const b=pos(u,.08),t=pos(u,1);
      ctx.beginPath();ctx.moveTo(...b);ctx.lineTo(...t);
      ctx.strokeStyle='#56281c';ctx.lineWidth=4;ctx.stroke();
      ctx.strokeStyle=gold;ctx.lineWidth=2;ctx.stroke();
      seatOval(ctx,t[0],t[1],2.7,2.7,'#e8b24b','#68261b',.8);
      seatOval(ctx,t[0]-.3,t[1]-1,1.5,.96,'#ffedb7');
    }
    if(fore&&lo<-.2&&hi>.2){
      const [x,y]=pos(0,.49);
      const k=Math.cos(a);
      ctx.save();ctx.translate(x,y);ctx.scale(k,1);
      seatOval(ctx,0,0,11,11,'#290d1d',gold,1.6);
      ctx.fillStyle=gold;ctx.beginPath();ctx.moveTo(0,-8);ctx.lineTo(5,0);ctx.lineTo(0,8);
      ctx.lineTo(-5,0);ctx.closePath();ctx.fill();ctx.restore();
    }
  };
  const l=-1.074,h=1.074,t=l> a-Math.PI/2?l:a-Math.PI/2,b=h<a+Math.PI/2?h:a+Math.PI/2;
  rail(g,l,t,false);rail(g,b,h,false);rail(f,t,b,true);
  const result={base:g.canvas,rail:f.canvas};
  if(chairFrames.size>=20)chairFrames.delete(chairFrames.keys().next().value!);
  chairFrames.set(key,result);return result;
}
type ChairCloth={top:string;pants:string;feet:string;hand:string;forearm:string};
const seatPalette=new WeakMap<HTMLCanvasElement,ChairCloth>();
function chairLook(p:HTMLCanvasElement):ChairCloth{
  const prev=seatPalette.get(p);if(prev)return prev;
  const c=p.getContext('2d')!;
  let cloth:ChairCloth={top:'#cc5328',pants:'#30263c',feet:'#e4d5bf',hand:'#f1bc82',forearm:'#f1bc82'};
  try{
    const d=c.getImageData(0,0,p.width,p.height).data;
    const sample=(Y:number,portion:number,backup:string)=>{
      const y=Math.round(Y*p.height/252);
      let l=0,r=p.width-1;
      while(l<r&&d[(y*p.width+l)*4+3]!<210)l++;
      while(l<r&&d[(y*p.width+r)*4+3]!<210)r--;
      const k=4*(y*p.width+Math.round(l+(r-l)*portion));
      if(l===r||d[k+3]!<150)return backup;
      return 'rgb('+d[k]+','+d[k+1]+','+d[k+2]+')';
    };
    const w=p.width,profile=(()=>{
      const r=Math.floor(145*p.height/252);
      let n=0;for(let x=0;x<w;x++)if(d[(r*w+x)*4+3]!>204)n++;
      return n/w<.258;
    })();
    const hand=sample(156,profile ? .49 : .069,cloth.hand);
    cloth={top:sample(116,.5,cloth.top),pants:sample(184,.37,cloth.pants),feet:sample(228,.32,cloth.feet),
           hand,forearm:sample(143,profile ? .44 : .062,hand)};
  }catch{/* A cross-origin portrait can still be drawn in a normal browser canvas. */}
  seatPalette.set(p,cloth);return cloth;
}
function chairLink(c:ChairPen,a:ChairXY,b:ChairXY,r0:number,r1:number,col:string,light=1){
  const dx=b[0]-a[0],dy=b[1]-a[1],len=Math.hypot(dx,dy);
  if(len<.04)return;
  c.save();c.translate(...a);c.rotate(Math.atan2(dy,dx));
  c.beginPath();c.arc(0,0,r0,Math.PI/2,Math.PI*1.5);c.lineTo(len,-r1);
  c.arc(len,0,r1,-Math.PI/2,Math.PI/2);c.closePath();
  c.fillStyle=col;c.fill();
  const r=(r0+r1)*.5;
  c.fillStyle=seatGradient(c,0,-r,0,r,'#3811263c','#ffde9438','#ffdb7500','#3f112535','#10091b95');
  c.fill();
  if(light!==1){c.fillStyle='rgba(8,3,15,'+(1-light)+')';c.fill();}
  c.restore();
}
// The portrait is the seated person's 3D figure, upright in a 168×252 cell (feet at 84, 237), facing the dealer
// (casinoCast.ts castPortrait, or the floor's portraits): drawn from the hips up on the cushion, its own arms and
// motions included; only the legs under the chair are posed here. No portrait yet: the empty chair.
// Sitting down and getting up (casinoSit.ts): `move` is the whole standing or crouching figure on its way, feet on the
// floor `fwd` toward the table and `side` across from the cushion, drawn `q0` (then the seated scale) times the cell;
// the seated figure fades in over it as `seat` reaches 1.
export interface ChairMove { im:HTMLCanvasElement; side:number; fwd:number; crouch:number; seat:number; q0?:number|undefined }
export function paintChair(g:CanvasRenderingContext2D, art:Record<string,HTMLImageElement>, face:number,
                           size:number, guest:string|null, local:boolean, sit:number, time:number, act:number,
                           portrait?:HTMLCanvasElement, move?:ChairMove|null):void {
  if(!(size>0))return;
  const angle=Math.min(1,Math.max(-1,face))*Math.PI/2;
  const fade=move?Math.max(0,Math.min(1,move.seat)):1;
  const chair=seatUnit(angle),s=move?1:Math.max(0,Math.min(1,sit)),reach=Math.max(0,Math.min(1,act));
  const u=Math.sin(angle),v=Math.cos(angle),side=Math.abs(u),sign=u>=0?1:-1;
  const scale=size/175;
  g.save();g.scale(scale,scale);g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  const render=(img:HTMLCanvasElement)=>g.drawImage(img,-59,-61,118,146);
  if(guest===null){render(chair.base);render(chair.rail);g.restore();return;}
  let hash=17;
  for(let i=0;i<guest.length;i++)hash=(hash*31+guest.charCodeAt(i))>>>0;
  // (owner, 2026-12-18: the game's 3D character in every seat, its own arms and motions; no drawn arms, no old sheets)
  const cloth=portrait?chairLook(portrait):{top:'#30263c',pants:'#30263c',feet:'#271525',hand:'#efb77a',forearm:'#efb77a'};
  const beat=Math.sin(time*2.33+hash%41)*.91;
  // Flex the knees as the pelvis drops onto the cushion. Both shoes remain
  // planted in the same spot for the entire approach and rise.
  const fold=s*Math.PI/2;
  const rise=37*Math.cos(fold),shift=36*(1-Math.sin(fold));
  const bend=Math.sin(s*Math.PI),lean=bend*10+9*reach;
  const bow=bend*7+reach*2;
  g.save();g.translate(shift*u,-shift*v*.48);
  const hipY=-6-rise;
  const tx=u*lean,ty=hipY+beat-v*lean*.37+bow;
  const limb=(dir:number,shift:number,z:number):ChairXY=>[dir*v+shift*u,dir*u*.43-shift*v*.48+z];
  const legs=(dir:number,dark:number)=>{
    const hip=limb(dir*10,0,hipY);
    const knee=limb(dir*13,40-shift,6-8*s);
    const ankle=limb(dir*14,34-shift,47);
    const tip=limb(dir*14,49-shift,51);
    seatGlow(g,ankle[0]+u*8,ankle[1]+7-v*5,17,5,'#130816be','#0e041530','#10041100');
    chairLink(g,[ankle[0],ankle[1]+4],[tip[0],tip[1]+1.5],8,7,'#2c1e22',dark);
    chairLink(g,ankle,tip,8.6,6.7,cloth.feet,dark);
    chairLink(g,knee,ankle,10,8.3,cloth.pants,dark);
    chairLink(g,hip,knee,12,10.2,cloth.pants,dark);
  };
  const sideFit=side>.72;
  const keep=g.globalAlpha,seated=keep*Math.min(1,2*fade);
  g.globalAlpha=seated;
  if(portrait&&!sideFit&&fade>0){legs(-sign,.7);legs(sign,.87);}
  g.restore();
  // on the way down or up: the whole figure, standing or crouching on the floor just past the cushion (so the stool
  // stands in front of its legs), until the seated figure has faded in over it
  if(move&&fade<1&&move.im.width){
    const q0=move.q0??.804,q=q0+(.804-q0)*move.crouch;
    const fx=move.fwd*u+move.side*v,fy=51-move.fwd*v*.48+move.side*u*.43;
    g.save();g.globalAlpha=keep*Math.min(1,2*(1-fade));
    seatGlow(g,fx+u*4,fy+2,24,7,'#130816be','#0e041530','#10041100');
    g.drawImage(move.im,fx-84*q,fy-237*q,168*q,252*q);
    g.restore();
  }
  g.globalAlpha=keep;
  render(chair.base);
  g.globalAlpha=seated;
  g.save();g.translate(shift*u,-shift*v*.48);
  if(portrait&&portrait.width&&portrait.height&&fade>0){
    if(sideFit){legs(-sign,.71);legs(sign,1);}
    seatGlow(g,-shift*u,1+shift*v*.48,32,15,'#18071ade','#10031472','#19071100');
    seatOval(g,0,hipY-2,18-4*side,10,cloth.pants);
    // The upright figure, cut at the hips onto the cushion: head, body and both arms are the model's own.
    g.save();g.translate(tx*.55,ty+2);
    g.rotate(u*(.038+reach*.096+bend*.117));
    const q=.804;
    g.scale(q,q*(1-.042*bend*v));
    const end=side>.9?-18:-4;
    g.beginPath();g.rect(-84,-200,168,200+end);g.clip();
    g.drawImage(portrait,-84,-160,168,252);g.restore();
  }
  g.restore();g.globalAlpha=keep;render(chair.rail);
  g.restore();
}
// One layer of the floor's stool, for a seated figure drawn between them (casinoFloor.ts, the casino motion pack's
// sit on the live rig: casinoSit.ts): "base" (the cushion, column and the far piping) under the figure, "rail" (the
// curved back toward the camera) over it. The cushion's centre is at (0, 0).
export function paintStool(g:CanvasRenderingContext2D, face:number, size:number, layer:"base"|"rail"):void {
  if(!(size>0))return;
  const chair=seatUnit(Math.min(1,Math.max(-1,face))*Math.PI/2),scale=size/175;
  g.save();g.scale(scale,scale);g.imageSmoothingEnabled=true;g.imageSmoothingQuality='high';
  g.drawImage(layer==="base"?chair.base:chair.rail,-59,-61,118,146);g.restore();
}
