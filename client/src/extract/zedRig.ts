export interface Injury {missing?:number; pop?:{bit:number;at:number}}
type Pose=Injury & {row:number;walked:number;state:string;t:number;hitT:number;shoveT?:number}
export function detach(z:Injury, bit:number, at:number){
  if(![1,2,4,8,16].includes(bit)||((z.missing??0)&bit)) return false
  z.missing=(z.missing??0)|bit
  z.pop={bit,at}
  return true
}
type Pt=[number,number]

// The same joints drive the silhouette, costume, and detached pieces. Bake each small
// painted part once at double resolution; a crowd reuses it through every animation.
// The cache only depends on fixed costume choices and the eight camera angles.
type Cut = "torso" | "sleeve" | "forearm" | "hand" | "thigh" | "shin" | "boot";
type Material = [string,string,string,string];
const denim: Material = ["#252b38","#485365","#343c4d","#202632"];
const plum: Material = ["#603b59","#915a84","#72486e","#482f49"];
const skin: Material = ["#70865d","#acc297","#8ba67f","#576f53"];
const leather: Material = ["#47312c","#83594a","#633f35","#352527"];
const pieces = new Map<string, HTMLCanvasElement>();
const lengths: Record<Cut,number> = {torso:36,sleeve:26,forearm:20,thigh:32,shin:30,hand:0,boot:0};
const pad: Record<Cut,number> = {torso:23,sleeve:11,forearm:9,thigh:12,shin:11,hand:13,boot:24};

function costume(kind:Cut, part:number, row:number):HTMLCanvasElement {
  // Stripes stay on the same arm; the exposed knee and patch face the viewer only from the front.
  const angle = kind === "sleeve" || kind === "forearm" || kind === "thigh" ? 0 : row;
  const key = kind + "/" + part + "/" + angle;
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
  if (kind==="torso") {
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
    if(part===8 && v>0.52){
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
    shoe(3.5,"#291e23"); shoe(1.6,"#47302d"); shoe(-0.3,cloth(9+Math.abs(x/2),leather,x/2));
    round(0,-3.5,8.1,7.8,leather);
    stroke("M-7 -7 Q0 -4 7 -7","#392327",2.2);
    if(v>=-0.01) {
      round(x,-0.4+y,7.7,5.7,leather);
      for(let i=0;i<3;i++){
        const cx=x*(0.2+i*0.16), cy=-5+2.25*i+y*0.28;
        g.save();g.translate(cx,cy);g.rotate(-u*0.79);stroke("M-4 0 Q0 1.5 4 0","#362327",1.13);g.restore();
      }
    }
  }
  pieces.set(key,sheet);
  return sheet;
}

function paintPart(c:CanvasRenderingContext2D, a:Pt, b:Pt, kind:Cut, part:number, row:number) {
  const sheet=costume(kind,part,row), r=pad[kind];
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

// Paint and hit-test identical projected segments in back-to-front order.
export function rig(c:CanvasRenderingContext2D|null,heads:CanvasImageSource,z:Pose,t:number,mx=Infinity,my=Infinity){
  const mask=z.missing??0, a=z.row*Math.PI/4, u=Math.sin(a),v=Math.cos(a)
  const crawl=(mask&12)===12, limp=!crawl&&!!(mask&12), dead=z.state==='dead'
  const phase=z.walked*(limp?9:5), step=Math.sin(phase), bob=dead?0:Math.sin(t*4)*2
  // a death: the knees go first (a quick sink), then the body tips over, eased, with a small bounce as it lands
  const td=dead?z.t:0, buckle=dead?Math.min(1,td/0.22):0, tip=dead?Math.min(1,Math.max(0,(td-0.12)/0.5)):0
  const fall=dead?(1-(1-tip)**3)-Math.max(0,Math.sin(Math.min(1,Math.max(0,(td-0.62)/0.22))*Math.PI))*0.06:0
  const strike=dead?0:z.state==='windup'?-0.35:Math.max(0,1-(t-(z.shoveT??-5))*3)
  const recoil=dead?0:Math.max(0,1-(t-z.hitT)*4)
  const hip=crawl?16:limp?57+14*step:73+3*Math.cos(2*phase)
  const lean=(crawl?51:11)+strike*23-recoil*17, shoulder=hip+(crawl?15:41)+bob
  const p=(x:number,f:number,h:number):Pt=>[x*v+f*u,-h+.28*(f*v-x*u)]
  let hit=-1
  c?.save()
  if(c&&dead){c.translate(0,-14*fall);c.translate(0,-22);c.rotate((u<0?-1:1)*fall*1.5);c.translate(0,22);c.scale(.8+.2*(1-fall),(1-.16*buckle)*(1-.22*fall))}
  function segment(A:Pt,B:Pt,w:number,kind:Cut,part:number){
    const [x,y]=A, dx=B[0]-x,dy=B[1]-y
    if(!c){
      const q=Math.min(1,Math.max(0,((mx-x)*dx+(my-y)*dy)/(dx*dx+dy*dy||1)))
      if(Math.hypot(mx-x-q*dx,my-y-q*dy)<=w/2+1) hit=part
      return
    }
    if(kind==="torso") {
      if (!(mask&16)) {
        // The neck flexes independently of the leaning torso. It is recessed behind the collar.
        const chin=p(0,lean+(crawl?33:7),shoulder+(crawl?21:45))
        const nx=B[0],ny=B[1]-7
        const neck=c.createLinearGradient(nx-8,ny,nx+8,ny)
        neck.addColorStop(0,"#677659");neck.addColorStop(.28,"#83976e");neck.addColorStop(1,"#465942")
        c.lineCap="round";c.strokeStyle=neck;c.lineWidth=16
        c.beginPath();c.moveTo(nx,ny);c.lineTo(...chin);c.stroke()
      }
      paintPart(c,B,A,kind,part,z.row)
    }
    else paintPart(c,A,B,kind,part,z.row)
  }
  function leg(s:number){
    const b=s<0?4:8
    if(mask&b)return
    const swing=limp?0:s*step*22, foot=p(s*16,swing,9+Math.max(0,s*Math.cos(phase))*9)
    const knee=p(s*16,12+swing*.4,hip*.58)
    segment(p(s*11,0,hip),knee,21,"thigh",b)
    segment(knee,foot,17,"shin",b)
    segment(foot,[foot[0]+u*13,foot[1]+v*4],17,"boot",b)
  }
  function arm(s:number){
    const b=s<0?1:2
    if(mask&b)return
    const start=p(s*21,lean,shoulder), elbow=p(s*31,lean+8,shoulder-(crawl?11:26)+strike*15)
    const hand=p(s*36,lean+30+step*s*17+strike*27,crawl?10:shoulder-34+strike*36+step*s*9)
    segment(start,elbow,18,"sleeve",b);segment(elbow,hand,14,"forearm",b);segment(hand,hand,20,"hand",b)
  }
  const near=u>0?-1:1
  if(Math.abs(u)>.5||v<0)arm(-near)
  leg(-near);leg(near)
  segment(p(0,0,hip),p(0,lean,shoulder-5),43,"torso",0)
  if(Math.abs(u)<=.5&&v>=0)arm(-near)
  if(v<0)arm(near)
  const head=p(0,lean+(crawl?33:7),shoulder+(crawl?21:45))
  if(!(mask&16)){
    if(c)c.drawImage(heads,0,z.row*96,96,96,head[0]-48,head[1]-48,96,96)
    else if(Math.hypot(mx-head[0],my-head[1])<35)hit=16
  }
  if(v>=0)arm(near)
  c?.restore()
  if(c&&z.pop){
    const b=z.pop.bit,q=(t-z.pop.at)/.65,s=b===1||b===4?-1:1
    if(q>=0&&q<1){
      c.save();c.globalAlpha*=Math.min(1,4*(1-q))
      c.translate((b===16?head[0]:s*22)+s*q*87,-(b===16?-head[1]:b<4?shoulder:hip)*(1-q*q)-120*q*(1-q))
      c.rotate(s*q*5)
      if(b===16)c.drawImage(heads,0,z.row*96,96,96,-48,-48,96,96)
      else {segment([0,-18],[0,5],18,b<4?"sleeve":"thigh",b);segment([0,6],[6,26],16,b<4?"forearm":"shin",b);segment([6,26],[13,26],17,b<4?"hand":"boot",b)}
      c.restore()
    }
  }
  return hit
}
