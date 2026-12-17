// All light footprints use the same 2:1 plane and tile units as the walkable surface.
// Nothing in this module changes a hit box, sprite pivot or camera matrix.
import { P, ft, fx, fy, poly, onWall, box, type Thing } from "../interior.js";

type Ctx = CanvasRenderingContext2D;
type Footprint = { x: number; y: number; w: number; d: number };

// Transform the gradient as well as its boundary. Clipping a circular glow to an
// ellipse instead leaves a hard chord across the path at the front and back.
export function pool(c: Ctx, px: number, py: number, rx: number, ry: number, rgb: string, intensity: number): void {
  c.save();
  c.translate(px, py); c.scale(rx, ry);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  g.addColorStop(0, `rgba(${rgb},${intensity})`);
  g.addColorStop(0.45, `rgba(${rgb},${intensity * 0.5})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g; c.fillRect(-1, -1, 2, 2); c.restore();
}

// Positive X, negative Y world displacement projects down and right. The cast
// gets longer with height and softens outwards, the tight base stays anchored.
export function cast(c: Ctx, tile: number, b: Footprint, height: number, rounded = false): void {
  const {x,y,w,d} = b;
  if (height < 0.04 || w < 0.01 || d < 0.01) return;
  const dx = Math.min(2.2, height * 0.56), dy = -dx * 0.19;
  if (rounded) {
    const [cx, cy] = P(x + w / 2, y + d / 2);
    const r = tile * Math.max(w, d) * 0.46;
    pool(c, cx, cy, r, r / 2, "3,10,20", 0.61);
    c.save(); c.translate(cx, cy); c.rotate(0.32);
    pool(c, dx * tile * 0.3, 0, r + dx * tile * 0.4, r * 0.55, "8,15,28", 0.42);
    c.restore();
    return;
  }
  const u = x + w, v = y + d;
  for (const pad of [0.055, 0.01, -0.025]) {
    const k = 1 + pad * 1.4;
    poly(c, [P(x,y-pad), P(x+dx*k,y+dy*k-pad), P(u+dx*k+pad,y+dy*k-pad),
      P(u+dx*k+pad,v+dy*k+pad), P(u,v+pad), P(x,v+pad)]);
    c.fillStyle = "rgba(7,16,31,.105)"; c.fill();
  }
  ft(c, x-0.08, y-0.08, u+0.08, v+0.08, 0, "rgba(3,8,16,.10)");
  ft(c, x-0.035, y-0.035, u+0.035, v+0.035, 0, "rgba(3,8,16,.21)");
}

export function actorShadow(c: Ctx, tile: number, x: number, y: number, height = 1): void {
  const [px, py] = P(x,y);
  c.save(); c.translate(px,py); c.rotate(0.32);
  pool(c, tile * 0.27 * height, 0, tile * (0.23 + 0.25 * height), tile * 0.14, "5,10,22", 0.51);
  c.restore();
}

export function hazard(c: Ctx, x: number, y: number, length: number, width: number, vertical = false): void {
  const [ox, oy] = P(x,y), [ax,ay] = P(x+1,y), [bx,by] = P(x,y+1);
  c.save(); c.transform(ax-ox,ay-oy,bx-ox,by-oy,ox,oy);
  if (vertical) c.transform(0,1,1,0,0,0);
  c.beginPath(); c.rect(0,0,length,width); c.clip();
  c.fillStyle = "#212d37"; c.fillRect(0,0,length,width);
  c.fillStyle = "#ecb83c"; c.beginPath();
  for (let s = -0.4; s < length; s += 0.36) {
    c.moveTo(s,0); c.lineTo(s+0.18,0); c.lineTo(s+0.18+width,width); c.lineTo(s+width,width);
  }
  c.fill(); c.restore();
}

// World-locked shafts of light through the steel window frames.
export function panes(c: Ctx, x: number, y: number, span: number, length: number, power: number): void {
  const [px,py] = P(x,y), [ax,ay] = P(x+1,y-0.19), [bx,by] = P(x,y+1);
  c.save(); c.transform(ax-px,ay-py,bx-px,by-py,px,py);
  const g = c.createLinearGradient(0,0,length,0);
  g.addColorStop(0, "rgba(255,248,203,.48)"); g.addColorStop(0.6,"rgba(255,247,198,.22)"); g.addColorStop(1,"rgba(255,249,207,.03)");
  c.fillStyle = g; c.globalAlpha *= power;
  for (let i=0; i<3; i++) for (let j=0; j<4; j++) c.fillRect(length*i/3,span*j/4,length*0.31,span*0.224);
  c.restore();
}

// The static combat set is baked once at the current device resolution on
// resize. Seeded patina stays in place during movement and targeting.
export function paintAlley(c: Ctx, n: number, tile: number, h: number): void {
  const k = n / 8;
  let seed = 27;
  const rand = (): number => ((seed = Math.imul(1664525,seed) + 1013904223 >>> 0) / 4294967296);
  const windows = [0.41, 2.29*k, n-2.07];
  for (const wall of ["left","back"] as const) onWall(c, wall, () => {
    const rect = (x: number, z: number, w: number, d: number, fill: string): void => { c.fillStyle = fill; c.fillRect(x,z,w,d); };
    rect(0,0,n,h,"#402c2c");
    for (let j=0;j<10;j++) for (let i=j%2 ? -0.2 : 0;i<n;i+=0.4) {
      const a=Math.max(i,0), b=Math.min(i+0.38,n);
      if (b<=a) continue;
      const q=rand()*16;
      rect(a,j*0.15,b-a,0.139,`rgb(${108+q},${58+q},${46+q})`);
      rect(a,j*0.15+0.123,b-a,0.012,"rgba(255,205,145,.22)");
    }
    const shade = c.createLinearGradient(0,0,0,h);
    shade.addColorStop(0,"rgba(8,19,33,.8)"); shade.addColorStop(0.5,"rgba(22,33,44,.04)"); shade.addColorStop(1,"rgba(6,16,31,.47)");
    c.fillStyle=shade; c.fillRect(0,0,n,h);
    for (const z of [0, h-0.1]) {
      rect(0,z,n,0.1,"#1c2c3e"); rect(0,z+0.075,n,0.026,"#586e7d");
    }
    for (const u of [0,n-0.14,n*0.53]) {
      rect(u,0,0.14,h,"#142438"); rect(u+0.02,0.03,0.08,h-0.07,"#324759"); rect(u+0.02,0.03,0.018,h-0.07,"#8296a1");
      for (const z of [0.08,1.3]) rect(u,z,0.14,0.05,"#647789");
    }
    if (wall==="left") {
      for (const u of windows) {
        rect(u,0.54,1.63,0.82,"#19293c"); rect(u-0.035,0.54,1.7,0.035,"#879fad");
        for(let i=0;i<4;i++) for (let j=0;j<3;j++) rect(u+0.06+0.39*i,0.61+0.24*j,0.348,0.20,["#aac5dc","#d8ecf5","#f7fbfc"][j]!);
      }
      for (const z of [0.22,0.35]) {
        rect(0.1,z-0.04,n-0.2,0.09,"#152232"); rect(0.1,z,n-0.2,0.057,"#667585"); rect(0.1,z+0.04,n-0.2,0.019,"#afbcc4");
        for(let i=0.3;i<n-0.1;i+=0.8) rect(i,z-0.015,0.05,0.083,"#283948");
      }
    } else {
      for (const [u,w] of [[0.44,2.92*k],[n-2.55,1.69]] as const) {
        rect(u,0,w,1.21,"#152231");
        for(let j=0;j<14;j++) {
          rect(u+0.09,j*0.076+0.023,w-0.18,0.069,j<3?"#435266":"#566a7c");
          rect(u+0.09,j*0.076+0.074,w-0.18,0.017,"#82919b");
        }
        for(let i=0;i<3;i++) {
          rect(u+0.15+i*(w-0.24)/3,0.78,(w-0.42)/3,0.145,"#182b3c");
          rect(u+0.18+i*(w-0.24)/3,0.81,(w-0.61)/3,0.084,"#b3dbe6");
        }
        rect(u+w*0.15,1.22,w*0.7,0.124,"#0f1725"); rect(u+w*0.17,1.24,w*0.66,0.054,"#fffadd");
        for(const a of [u,u+w-0.08]) for (let j=0;j<4;j++) rect(a,0.1+j*0.16,0.08,0.083,"#e6ac2f");
      }
      rect(n*0.54+0.19,0.38,0.48,0.57,"#192535");rect(n*0.54+0.22,0.42,0.4,0.49,"#546475");
      for(let i=0;i<4;i++) rect(n*0.54+0.29,0.7+i*0.04,0.26,0.019,"#192535");
      rect(n*0.54+0.31,0.49,0.05,0.064,"#58eca0");
    }
  });
  ft(c,-0.12,-0.12,n,0,h,"#5b7183"); ft(c,-0.12,0,0,n,h,"#415666");
  fx(c,n,0,n,-0.25,0,"#172433"); fy(c,n,0,n,-0.25,0,"#273847");
  ft(c,0,0,n,n,0,"#303d49");
  const [ox,oy]=P(0,0);
  c.save(); c.transform(tile/2,tile/4,-tile/2,tile/4,ox,oy);
  for(let y=0;y<n;y++) for(let x=0;x<n;x++) {
    const v=rand()*10+((x+y)%2)*10;
    c.fillStyle=`rgb(${87+v},${100+v},${111+v})`; c.fillRect(x,y,0.992,0.992);
    c.fillStyle="rgba(234,244,246,.22)";c.fillRect(x,y,0.983,0.013);c.fillRect(x,y,0.013,0.983);
  }
  for (let i=0;i<80*n*n;i++) {
    c.fillStyle=i%2?"rgba(12,22,34,.15)":"rgba(243,222,185,.15)";
    c.fillRect(rand()*(n-0.03),rand()*(n-0.03),0.005+rand()*0.025,0.013);
  }
  for(const a of [0,1]) {
    const g=c.createLinearGradient(0,0,a,1-a);
    g.addColorStop(0,"rgba(3,11,22,.67)");g.addColorStop(0.32,"rgba(6,14,29,.28)");g.addColorStop(1,"rgba(7,17,33,0)");
    c.fillStyle=g;c.fillRect(0,0,n,n);
  }
  c.restore();
  for (const u of windows) panes(c,0.6,u+0.22,1.55,3.45,0.73);
  for (const u of [1.9*k, n-1.7]) {
    const [px,py]=P(u,0.75); pool(c,px,py,tile*1.24,tile*0.61,"255,218,155",0.18);
  }
  for (const a of [0, n-0.25]) {
    ft(c,0.2,a+0.09,n-0.2,a+0.14,0,"rgba(255,190,49,.86)");
    ft(c,a+0.09,0.2,a+0.14,n-0.2,0,"rgba(255,190,49,.86)");
  }
  for(let i=0;i<n;i++) ft(c,i+0.2,n/2-0.034,i+0.8,n/2+0.034,0,"rgba(255,222,132,.7)");
  hazard(c,0.45,0,2.9*k,0.15);hazard(c,n-2.55,0,1.69,0.15);
  for(const [a,b] of [[n-2.72,1.28],[1.22,n-2.78]] as const) {
    ft(c,a,b,a+0.48,b+0.48,0,"#8895a1");ft(c,a+0.022,b+0.022,a+0.46,b+0.46,0,"#233341");
    for(let i=0;i<6;i++)ft(c,a+0.05+0.066*i,b+0.04,a+0.084+0.066*i,b+0.44,0,"#596b78");
  }
}

export function packingCrate(c: Ctx, x: number, y: number, w: number, h: number, z: number): void {
  const u=x+w,v=y+w;
  box(c,{x,y,w,d:w,h,z,top:"#bf8b52",side:"#ac713c",front:"#855130"} as Thing);
  for(let j=1;j<4;j++) ft(c,x+w*j/4,y,x+w*j/4+0.013,v,z+h,"#704329");
  for(const f of [0.055,h-0.085]) {
    fy(c,v,x,u,z+f,z+f+0.035,"#684629");fx(c,u,y,v,z+f,z+f+0.035,"#512e21");
    fy(c,v,x,u,z+f+0.03,z+f+0.064,"#dfa761");fx(c,u,y,v,z+f+0.03,z+f+0.064,"#b17942");
  }
  for (const f of [0.105,w-0.16]) {
    fy(c,v,x+f,x+f+0.055,z,z+h,"#384451");fx(c,u,y+f,y+f+0.055,z,z+h,"#27323c");
    ft(c,x+f,y,x+f+0.055,v,z+h,"#657581");ft(c,x,y+f,u,y+f+0.055,z+h,"#657581");
  }
  fy(c,v,x+w*0.42,x+w*0.62,z+h*0.42,z+h*0.65,"#ffe8bc");
}
