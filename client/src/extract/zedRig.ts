import { paintHead, paintPart } from "./zedArt.js";
import { PROFILE, type ZedType, type ZedStrike } from "./zedTypes.js";

export interface Injury {
  missing?: number;
  pop?: { bit: number; at: number };
  typeId?: ZedType;
  strike?: ZedStrike;
  charge?: number;
}
type Pose = Injury & { row:number; walked:number; state:string; t:number; hitT:number; shoveT?:number };
type Pt = [number, number];
type Vec = [number, number, number];
type Cut = "torso" | "sleeve" | "forearm" | "hand" | "thigh" | "shin" | "boot";

export function detach(z: Injury, bit: number, at: number) {
  if (![1,2,4,8,16].includes(bit) || ((z.missing ?? 0) & bit)) return false;
  z.missing = (z.missing ?? 0) | bit;
  z.pop = {bit, at};
  return true;
}

const smooth = (a:number, b:number, x:number) => {
  const q = Math.min(1, Math.max(0,(x-a)/(b-a)));
  return q*q*(3-2*q);
};

// Joint coordinates are lateral, forward and up, in the character's frame.
// The pole is a preferred bend direction. It keeps elbows outside the ribs
// and knees forward, even when one of the bones points at the camera.
function bend(A:Vec, B:Vec, pole:Vec, upper:number, lower:number):Vec {
  let x = B[0]-A[0], y = B[1]-A[1], z = B[2]-A[2];
  let d = Math.hypot(x,y,z) || .001;
  x/=d; y/=d; z/=d;
  if (d > upper+lower-.2) {
    d = upper+lower-.2;
    B[0] = A[0]+x*d; B[1] = A[1]+y*d; B[2] = A[2]+z*d;
  }
  const along = (d*d+upper*upper-lower*lower)/(2*d);
  const dp = x*pole[0] + y*pole[1] + z*pole[2];
  const a = pole[0]-x*dp, b = pole[1]-y*dp, c = pole[2]-z*dp;
  const k = Math.sqrt(Math.max(0, upper*upper-along*along))/Math.max(.001,Math.hypot(a,b,c));
  return [A[0]+x*along+a*k,A[1]+y*along+b*k,A[2]+z*along+c*k];
}

// The windup reaches the target at the damage tick. Follow-through and
// recovery run off the same hit timestamp on both local and remote actors.
export function rig(c:CanvasRenderingContext2D|null,heads:CanvasImageSource,z:Pose,t:number,mx=Infinity,my=Infinity) {
  const type = z.typeId ?? "walker", profile = PROFILE[type];
  const mask=z.missing??0, row=z.row, a=row*Math.PI/4, u=Math.sin(a), v=Math.cos(a);
  const crawl=(mask&12)===12, limp=!crawl&&!!(mask&12), dead=z.state==="dead";
  const move = crawl ? "snatch" : z.strike ?? profile.attack;
  const wind = z.state==="windup";
  const charge = wind ? z.charge ?? (1-z.t/profile.windup) : 0;
  const age = t-(z.shoveT??-10);
  const recovery = move==="slam"?.75:move==="rake"?.37:move==="lunge"?.60:.49;
  const live = !dead && age>=0 && age<recovery && z.state!=="stunned";
  const drive = wind ? smooth(move==="slam"?.62:move==="sweep"?.48:.52,1,charge) : 0;
  const settle = live ? 1-smooth(.12,recovery,age) : 0;
  const settleIn = live ? smooth(.003,Math.min(.135,recovery*.27),age) : 0;
  const load = smooth(0,.5,charge)*(1-drive), reach = drive + settle*(1-settleIn);
  const follow = settle*settleIn, active = load+reach+follow;
  const arc = wind ? 4*drive*(1-drive) : 0;
  const phase=z.walked*(limp?8.7:crawl?7:type==="brute"?4.1:5.2);
  const step=Math.cos(phase), passing=-Math.sin(phase);
  const breath=dead?0:Math.sin(3.8*t+.6*phase)*(type==="brute"?2.2:1.45);
  const recoil=dead?0:1-smooth(0,.27,Math.abs(t-z.hitT));
  // a death (ours, kept from the motion work): the knees go first (a quick sink), then the body tips over, eased,
  // with a small bounce as it lands; a crawler (no legs) just flattens
  const td=dead?z.t:0, buckle=dead&&!crawl?Math.min(1,td/0.22):0, tip=dead?Math.min(1,Math.max(0,(td-0.12)/0.5)):0;
  const fall=!dead?0:crawl?smooth(.015,.53,td):(1-(1-tip)**3)-Math.max(0,Math.sin(Math.min(1,Math.max(0,(td-0.62)/0.22))*Math.PI))*0.06;
  // A one-armed zombie attacks with its remaining hand.
  const near=u>.001?-1:1;
  const side=Math.abs(u)>.5;
  const lead=(mask&2)?-1:(mask&1)?1:side?near:move==="sweep"?-1:1;
  const headless=!!(mask&16);
  // Body channels. A shift of the hips never changes the feet's ground positions.
  let drop=0, root=0, pitch=0, twist=0, roll=0;
  switch(move) {
    case "shove":
      drop=8*load+4*reach+6*follow; root=-6*load+13*reach+10*follow;
      pitch=-13*load+12*reach+16*follow; break;
    case "rake":
      drop=14*load+3*reach+11*follow; root=-5*load+13*reach+14*follow;
      pitch=-7*load+11*reach+14*follow; twist=lead*(-13*load+13*reach+16*follow);
      roll=lead*(9*load-7*reach-12*follow); break;
    case "slam":
      drop=11*load-11*arc+23*reach+26*follow; root=-6*load+9*reach+13*follow;
      pitch=-18*load+17*reach+21*follow; break;
    case "sweep":
      drop=5*load+9*reach+8*follow; root=-8*load+8*reach+10*follow;
      twist=lead*(-17*load+11*reach+18*follow); roll=lead*(8*load-5*reach-9*follow);
      pitch=-11*load+5*reach+10*follow; break;
    case "lunge":
      drop=20*load+7*reach+14*follow; root=-12*load+26*reach+29*follow;
      pitch=-11*load+18*reach+16*follow; roll=lead*(-3*load+4*reach); break;
    case "snatch":
      drop=3*load+3*reach-6*follow; root=-9*load+17*reach-5*follow;
      pitch=-7*load+2*reach; twist=lead*(-6*load+7*reach-6*follow);
      roll=lead*(4*load-3*reach); break;
  }
  const pelvis = crawl?16-drop:limp?55+11*step-.65*drop:70-2.5*Math.cos(phase*2)-drop;
  const sway = (headless ? Math.sin(9*t)*4 : 0) + step*(crawl?5:2)*(1-active)+roll;
  const lean = root+(crawl?44:type==="stalker"?18:type==="runner"?15:10)+pitch-16*recoil;
  const shoulder = pelvis+(crawl?16:Math.sqrt(Math.max(345,43*43-(lean-root)**2-sway*sway)))+breath;
  const p = (x:number,f:number,h:number):Pt => [x*v+f*u,-h+.28*(f*v-x*u)];
  const project=(a:Vec):Pt=>p(...a);
  const head = p(1.35*sway,lean+(crawl?27:7+.32*pitch),shoulder+(crawl?26:43-.18*Math.max(0,pitch)));
  let hit=-1;
  c?.save();
  if(c&&dead){
    if(crawl){
      c.translate(0,-4*fall); c.rotate((u<0?-1:1)*fall*.12); c.scale(1-.18*fall,1-.57*fall);
    } else {
      c.translate(0,-14*fall); c.translate(0,-22); c.rotate((u<0?-1:1)*fall*1.5); c.translate(0,22);
      c.scale(.8+.2*(1-fall),(1-.16*buckle)*(1-.22*fall));
    }
  }
  // Use the exact same screen-space endpoints and occlusion order for damage.
  function segment(A:Pt,B:Pt,w:number,kind:Cut,part:number) {
    const dx=B[0]-A[0],dy=B[1]-A[1];
    if(!c){
      const q=Math.min(1,Math.max(0,((mx-A[0])*dx+(my-A[1])*dy)/(dx*dx+dy*dy||1)));
      if(Math.hypot(mx-A[0]-q*dx,my-A[1]-q*dy)<=w/2+1)hit=part;
    } else if(kind==="torso"){
      if(!headless){
        const x=B[0],y=B[1]-7, neck=c.createLinearGradient(x-8,y,x+8,y);
        neck.addColorStop(0,"#677659");neck.addColorStop(.28,"#83976e");neck.addColorStop(1,"#465942");
        c.lineCap="round";c.strokeStyle=neck;c.lineWidth=16;
        c.beginPath();c.moveTo(x,y);c.lineTo(...head);c.stroke();
      }
      paintPart(c,B,A,kind,part,row,type);
    } else paintPart(c,A,B,kind,part,row,type);
  }
  function leg(s:number) {
    const bit=s<0?4:8;
    if(mask&bit)return;
    const foot:Vec=[s*(limp?7:16),limp?0:s*step*21,8+Math.max(0,s*passing)*(limp?5:10)*(1-active)];
    const start:Vec=[s*11,root,pelvis];
    const knee=bend(start,[...foot],[s*.24,1,.1],36,35);
    const ankle=project(foot), hinge=project(knee);
    segment(project(start),hinge,21,"thigh",bit);
    segment(hinge,ankle,17,"shin",bit);
    segment(ankle,[ankle[0]+u*12,ankle[1]+v*4],18,"boot",bit);
  }
  function arm(s:number) {
    const bit=s<0?1:2;
    if(mask&bit)return;
    const primary=s===lead, span=type==="brute"?23:20;
    const start:Vec=[sway+s*Math.sqrt(span*span-twist*twist),lean+s*twist,shoulder+s*roll*.6];
    // Wrist goals are offsets from the outside of the shoulder, in character
    // space. A windup, contact pose and follow-through form each stroke.
    let x=0,y=0,h=0;
    if(move==="shove"){
      x=8*load-4*reach+2*follow; y=10*load+53*reach+43*follow; h=-14*load+5*reach-11*follow;
    } else if(move==="rake"&&primary){
      x=34*load-26*reach-42*follow; y=-13*load+45*reach+24*follow+15*arc; h=23*load-5*reach-25*follow;
    } else if(move==="sweep"&&primary){
      x=41*load-12*reach-49*follow; y=-24*load+51*reach+12*follow+13*arc; h=-14*load-10*reach-7*follow;
    } else if(move==="rake"||move==="sweep"){
      x=-7*load+19*reach+14*follow; y=31*load-21*reach-28*follow; h=-25*load-34*reach-21*follow;
    } else if(move==="slam"){
      x=12*load-6*reach-10*follow+11*arc; y=-6*load+39*reach+23*follow+26*arc;
      h=48*load-34*reach-45*follow+14*arc;
    } else if(move==="lunge"){
      x=23*load-8*reach-14*follow; y=-35*load+51*reach+44*follow; h=-18*load+(primary?6:-7)*reach-19*follow;
    } else if(primary){
      x=18*load-8*reach-20*follow; y=1*load+47*reach+17*follow;
      h=13*load-15*reach-10*follow+14*arc;
    } else {
      x=13*active; y=12*load-27*reach+5*follow; h=(8-shoulder)*active;
    }
    const natural=1-active;
    x+=natural*(crawl?10:12);
    y+=natural*(crawl?13+step*s*22:22+step*s*17);
    h+=natural*(crawl?8-shoulder+Math.max(0,-s*passing)*9:-34+step*s*8);
    const wrist:Vec=[start[0]+s*x,start[1]+y,Math.max(6,start[2]+h)];
    // The lunge sweeps both arms behind the back. Give it a more lateral
    // bend pole so the elbows stay on the same side throughout the arc.
    const pole:Vec=crawl?[s*1.3,-.46,.1]:move==="lunge"?[s,-.7,-.2]:[s*.83,-.64,-.82];
    const elbow=bend(start,wrist,pole,29,25);
    const A=project(start),B=project(elbow),C=project(wrist);
    segment(A,B,18,"sleeve",bit);segment(B,C,14,"forearm",bit);segment(C,C,20,"hand",bit);
  }
  if(side||v<0)arm(-near);
  leg(-near);leg(near);
  segment(p(0,root,pelvis),p(sway,lean,shoulder-5),type==="brute"?47:43,"torso",0);
  const faceDown=crawl&&!side&&v>=0;
  if(faceDown)arm(-near);
  if(v<0||faceDown)arm(near);
  if(!headless){
    if(c)paintHead(c,heads,row,head[0],head[1],type);
    else {
      const radius=type==="stalker"?39:type==="worker"||type==="brute"?37:35;
      if(Math.hypot(mx-head[0],my-head[1])<radius)hit=16;
    }
  }
  if(!side&&v>=0&&!faceDown)arm(-near);
  if(v>=0&&!faceDown)arm(near);
  c?.restore();

  if(c&&z.pop){
    const b=z.pop.bit,q=(t-z.pop.at)/.65,s=b===1||b===4?-1:1;
    if(q>=0&&q<1){
      c.save();c.globalAlpha*=Math.min(1,4*(1-q));
      c.translate((b===16?head[0]:s*22)+s*q*87,-(b===16?-head[1]:b<4?shoulder:pelvis)*(1-q*q)-120*q*(1-q));
      c.rotate(s*q*5);
      if(b===16)paintHead(c,heads,row,0,0,type);
      else {
        segment([0,-18],[0,5],18,b<4?"sleeve":"thigh",b);
        segment([0,6],[6,26],16,b<4?"forearm":"shin",b);
        segment([6,26],[13,26],17,b<4?"hand":"boot",b);
      }
      c.restore();
    }
  }
  return hit;
}
