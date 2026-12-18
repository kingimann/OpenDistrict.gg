// Table-height view. The hall is static except for the practical lights.
// Cache the separate back wall, reflections, carpet and club fixtures as one
// backdrop. Walking guests are drawn over this by the table camera.
type InteriorInk = string | CanvasGradient;
type TableRoomArt = Record<string, HTMLImageElement>;
interface InteriorCache {
  image: HTMLCanvasElement;
  key: string;
  glows: Array<[number, number, number]>;
}
const interiorCache = new WeakMap<TableRoomArt, InteriorCache>();
const interiorProps = ["floor", "counter", "palm", "slots", "lamp", "sofa", "drinks", "brass"];

function roomBloom(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, tint: string): void {
  c.save();
  c.translate(x, y);
  c.scale(rx, ry);
  const p = c.createRadialGradient(0, 0, 0, 0, 0, 1);
  p.addColorStop(0, tint); p.addColorStop(1, tint.slice(0, 7) + "00");
  c.fillStyle = p;
  c.fillRect(-1, -1, 2, 2);
  c.restore();
}

function interiorArt(art: TableRoomArt, floor: number, W: number, pw: number, ph: number, key: string): InteriorCache {
  const image = document.createElement("canvas");
  image.width = pw; image.height = ph;
  const c = image.getContext("2d", {alpha:false})!;
  const glows: InteriorCache["glows"] = [];
  c.scale(pw / W, ph / 900);
  c.translate(W / 2, 0);
  c.imageSmoothingQuality = "high";
  const half = W / 2, phone = W < 840;
  const H = 900, base = 191, vp = -254;
  const velvet = floor === 1 ? ["#0c233f","#185076","#1c6490","#23718a","#8fdeec"] :
    floor === 2 ? ["#281139","#57266a","#702e7d","#833f8f","#e5a4fd"] :
    ["#311522","#6a1b30","#952333","#b93041","#ffb987"];
  const gem = velvet[4]!;
  const brass = ["#5b260d","#cc721e","#fff3b8","#e9af4e","#996124","#ffe998","#95531e"];
  const rect = (x:number, y:number, w:number, h:number, ink:InteriorInk) => {
    c.fillStyle=ink; c.fillRect(x,y,w,h);
  };
  const grad = (x:number, y:number, dx:number, dy:number, ...inks:string[]) => {
    const g=c.createLinearGradient(x,y,x+dx,y+dy);
    inks.forEach((ink,i)=>g.addColorStop(i/(inks.length-1),ink));
    return g;
  };
  const poly = (ink:InteriorInk,...pts:number[]) => {
    c.beginPath();
    for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i]!,pts[i+1]!);
    c.closePath(); c.fillStyle=ink; c.fill();
  };
  const line = (ink:InteriorInk, width:number, ...pts:number[]) => {
    c.beginPath();
    for(let i=0;i<pts.length;i+=2)c.lineTo(pts[i]!,pts[i+1]!);
    c.lineWidth=width; c.strokeStyle=ink; c.stroke();
  };
  const jewel = (x:number,y:number,w:number,h:number,ink:InteriorInk)=>poly(ink,x-w,y,x,y-h,x+w,y,x,y+h);
  const rail = (x:number,y:number,w:number,h:number) => rect(x,y,w,h,grad(x,y,0,h,...brass));
  const shadow = (x:number,y:number,w:number,h:number)=>roomBloom(c,x,y,w,h,"#040412ed");
  const glow = (x:number,y:number,w:number,h:number,tint:string)=>roomBloom(c,x,y,w,h,tint);
  const imageOf = (k:string,x:number,y:number,h:number,opacity=1) => {
    const im=art[k]; if(!im?.naturalWidth)return;
    const w=h*im.naturalWidth/im.naturalHeight;
    c.save(); c.globalAlpha=opacity;
    c.drawImage(im,x-w/2,y-h,w,h);
    c.restore();
  };
  let seed=90429;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  // Rear skyline behind a three-bay window. The gold glazing bars sit in
  // front of the whole view, keeping the buildings continuous between bays.
  const win=Math.min(259,half*.49);
  const pier=win+22;
  const outer=win+Math.min(376, Math.max(219, (half-win)*.664));
  rect(-half,0,W,H,"#110e1b");
  c.save(); c.beginPath(); c.rect(-half,-2,W,base); c.clip();
  rect(-half,-2,W,base+4,grad(0,-14,0,220,"#08122b","#143564","#505397","#dd746a","#543352"));
  const moon=win*.51;
  glow(moon,33,74,74,"#ffdbbf70");
  glow(moon,33,30,30,"#fff4cf97");
  c.beginPath();c.arc(moon,33,14,0,2*Math.PI);c.fillStyle="#ffeace";c.fill();
  for(let i=0;i<W/6;i++)rect((rand()-.5)*W,rand()*74,1.5,1.5,"#ecfaff97");
  for(let band=0;band<3;band++){
    for(let x=-half;x<half;){
      const w=12+rand()*(23+band*15);
      const tower=rand()>.86;
      const top=(tower?18:56)+band*36+rand()*(tower?27:35);
      const hue=["#394270","#23274b","#10192d"][band]!;
      rect(x,top,w,base-top,hue);
      rect(x,top,w*.31,base-top,"#687aa636");
      if(tower||rand()>.75){
        rect(x+4,top-4,w-7,4,hue);
        rect(x+w*.4,top-8,w*.36,6,hue);
        rect(x+w*.5,top-18,1,11,hue);
        rect(x+w*.5-1,top-19,3,2,"#ff5078");
      }
      const warm=rand()>.54;
      for(let i=x+3;i<x+w-4;i+=5)for(let j=top+4;j<167;j+=5.5)if(rand()>.55){
        rect(i,j,2.8,2.4,warm?rand()>.42?"#ffca91":"#fff0bd":rand()>.37?"#95cced":"#4a85be");
      }
      x+=w+1;
    }
  }
  rect(-half,0,W,base,grad(0,0,0,base,"#080d2f56","#14132700","#0f193936","#0c0c1fd9"));
  for(let i=0;i<W*.33;i++){
    const x=(rand()-.5)*W,y=120+rand()*41;
    const col=rand()>.5?"#ffc55d":"#63d6ff";
    glow(x,y,5,4,col+"69");rect(x-1,y,2,1.5,col);
  }
  c.restore();
  // Reflections on the glazing and the brass window transom.
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    poly("#fffce80c",0,0,31,0,147,151,98,151);
    poly("#c5f5ff11",142,0,149,0,246,151,230,151);
    for(const k of [0,.34,.7,.986]){
      const x=win*k;
      rect(x-4,0,8,152,"#140f1a"); rect(x-2.2,0,4,152,grad(x-2,0,4,0,"#a77134","#d4a24f","#593118"));
    }
    for(const y of [19,134]){rect(0,y,win,4,"#180e19");rect(0,y,win,1,"#ac743a");}
    for(let i=0;i<4;i++){
      const x=win*(i*.25);
      line("#eabc6563",1.2,x,134,x+win/8,112,x+win/4,134);
    }
    rect(0,151,win+20,42,grad(0,151,0,38,"#301926","#623223","#2b1720","#170e1c"));
    rail(0,148,win+10,7); rail(0,185,win+10,3);
    for(let i=0;i<6;i++){
      const x=(i+.5)*win/6;
      jewel(x,169,win/12-3,11,"#ae7037");jewel(x,169,win/12-5,9,"#291627");jewel(x,169,3,6,"#db9248");
    }
    // Drapery. Long folds stretch from the top corners to gold tiebacks.
    const edge=win, tie=win-15, curtain=Math.min(win*.44,93);
    c.save(); c.beginPath(); c.moveTo(edge-curtain,-4);
    c.quadraticCurveTo(edge-curtain*.65,67,tie,90); c.quadraticCurveTo(tie-18,132,tie-22,184);
    c.lineTo(edge+11,184);c.lineTo(edge+11,-4);c.closePath();c.clip();
    rect(edge-curtain,0,curtain+18,185,velvet[0]!);
    for(let i=0;i<8;i++){
      const u=i/8, x=edge-curtain*(1-u);
      const ink=grad(x,0,curtain*.22,0,velvet[0]!,velvet[2]!,velvet[1]!,velvet[0]!);
      c.beginPath();c.moveTo(x,0);c.quadraticCurveTo(x+12,64,tie+20*u,89);
      c.quadraticCurveTo(tie-19+u*45,138,tie-22+u*47,190);
      c.lineTo(tie-14+u*47,190);c.quadraticCurveTo(tie-9+u*45,138,tie+4+20*u,89);
      c.quadraticCurveTo(x+31,64,x+17,0);c.closePath();
      c.fillStyle=ink;c.fill();c.strokeStyle="#0d071856";c.lineWidth=1.3;c.stroke();
    }
    c.restore();
    c.beginPath();c.moveTo(edge-curtain,0);c.quadraticCurveTo(edge-curtain*.65,67,tie,90);
    c.quadraticCurveTo(tie-18,132,tie-22,184);c.strokeStyle="#de9951";c.lineWidth=3;c.stroke();
    rail(tie-5,86,23,8);
    for(const k of [3,7])line("#ecb85a",2,tie-4,90,tie-k-7,114+k,tie-k-11,120+k);
    c.restore();
  }
  // The two side bars have a shallow return. Shelf and grille crops deliberately
  // stop below their signs, so no graphics or lettering are stamped on the room.
  function bar(side:number){
    c.save(); c.scale(side,1);
    const x=pier+15,w=outer-pier-33,b=base-25;
    rect(x,-1,w,base+1,grad(x,20,w,0,"#301313","#693121","#28171d"));
    const src=art.floor;
    if(src?.naturalWidth){
      c.save();c.translate(x,0);
      if(side===-1){c.translate(w,0);c.scale(-1,1);}
      c.drawImage(src,side===1?1680:106,160,610,143,0,4,w,104);
      c.restore();
    }
    rect(x,0,w,105,grad(x,0,w,0,"#14071e7a","#180d1438","#58120f18","#04061c83"));
    for(const h of [0,101])rail(x,h,w,6);
    rect(x,113,w,base-113,grad(x,0,w,0,"#3d1c17","#673322","#391918","#30141a"));
    const trim=art.counter;
    if(trim?.naturalWidth)c.drawImage(trim,x,118,w,base-118);
    const lip=grad(x,b,w,0,"#986241","#f1b864","#faefb4","#be723b","#613821");
    poly("#0d060d",x-10,108,x+w,108,x+w+14,119,x-10,119);
    poly(grad(0,104,0,16,"#7e4830","#341523","#4e181b"),x,104,x+w,104,x+w+14,116,x-11,116);
    rect(x-11,115,w+25,4,lip);rect(x-11,120,w+25,3,"#080511");
    rail(x,184,w,4);shadow(x+w/2,base-1,w*.68,10);
    // The end alcoves step back under the arcade.
    rect(outer+14,0,half-outer+9,160,grad(0,0,0,160,"#15132900","#3018313b","#0e102194"));
    rect(outer+14,160,half-outer+9,31,"#271821");
    rail(outer+14,160,half-outer+8,5);rail(outer+14,185,half-outer+10,4);
    for(let p=outer+73;p<half;p+=73){
      rect(p,0,5,162,"#25151a");rect(p,0,1,162,"#c1894a");
    }
    c.restore();
  }
  bar(-1);bar(1);
  // Mirror the far wall into the polished marble, beneath the joints.
  rect(-half,base,W,H-base,grad(0,base,0,H-base,"#141229","#352235","#201a2d","#302033","#0e0b17"));
  c.save();c.translate(-half,base*2);c.scale(1,-1);c.globalAlpha=.27;
  c.drawImage(image,0,0,pw,base*ph/H,0,0,W,base);c.restore();
  rect(-half,base,W,base+1,grad(0,base,0,base,"#21112848","#261c2d65","#271b30e4","#261b30"));
  const rows=[base,218,251,291,340,399,474,570,699,871,1110];
  const tile=Math.min(110,Math.max(68,half*.14));
  for(let j=1;j<rows.length;j++){
    const a=rows[j-1]!,b=rows[j]!;
    const s=(a-vp)/(base-vp),t=(b-vp)/(base-vp);
    for(let k=-Math.ceil(half/tile);k<half/tile;k++){
      const l=k*tile,r=l+tile;
      poly((k+j)%2===0?"#05051a3e":"#fff6d108",l*s,a,r*s,a,r*t,b,l*t,b);
      line("#0f0a1d7d",1.8,l*t,b,l*s,a,r*s,a);
      line("#dbad803d",.85,l*t+1,b,l*s+1,a+1,r*s,a+1);
      jewel(l*s,a,4*s,2*s,"#cb8d507e");
    }
  }
  for(let j=0;j<430;j++){
    const x=rand()*W-half,y=base+rand()*(H-base),d=rand()*66;
    line("#ffe7db0a",.8,x,y,x+d*.41,y+d*.18,x+.63*d,y+d*.19,x+d,y+d*.35);
  }
  glow(0,232,win*1.12,181,"#4275ed4d");
  for(const side of [-1,1]){
    for(const x of [pier,outer]){
      glow(side*x,224,98,126,"#ffad483f");
      glow(side*x,234,19,98,"#ffe19163");
      glow(side*x,227,7,72,"#ffe8923a");
    }
  }
  // Elliptical salon rug with curved gold piping, set in front of the aisle.
  const rugW=Math.min(half*.9,775), rugH=371;
  c.save(); c.translate(0,678);
  const oval=(w:number,h:number,color:InteriorInk)=>{
    c.fillStyle=color; c.beginPath(); c.ellipse(0,0,w,h,0,0,2*Math.PI); c.fill();
  };
  oval(rugW+10,rugH+5,"#0d061bb8");
  oval(rugW+5,rugH+2,"#170b17");
  oval(rugW,rugH,grad(-rugW,0,rugW*2,0,...brass));
  oval(rugW-5,rugH-3,velvet[0]!);
  oval(rugW-10,rugH-6,"#cc9542");
  oval(rugW-12,rugH-7,"#111123");
  const num=Math.round(rugW/3.5);
  for(let j=0;j<num;j++){
    const a=2*Math.PI*j/num;
    const x=(rugW-29)*Math.cos(a), y=(rugH-16)*Math.sin(a);
    c.save();c.translate(x,y);c.scale(1,.56);c.rotate(a);
    jewel(0,0,11,j%5===0?9:6,j%5===0?"#ffdf96":"#ab6a39");
    jewel(0,0,6,3,velvet[0]!);c.restore();
  }
  oval(rugW-44,rugH-24,"#dc9c4b");
  oval(rugW-46,rugH-25,velvet[0]!);
  oval(rugW-53,rugH-29,"#d78f4f");
  oval(rugW-56,rugH-31,grad(0,-335,0,480,velvet[1]!,velvet[3]!,velvet[2]!,velvet[1]!));
  c.clip();
  for(let j=-10;j<11;j++){
    const y=46*j, d=43;
    for(let i=-11;i<=11;i++){
      const x=i*d*2;
      line("#13071856",2.1,x-d,y,x,y-23,x+d,y,x,y+23,x-d,y);
      line("#f6c18026",1,x-d,y+1,x,y-22,x+d,y+1,x,y+24,x-d,y+1);
      jewel(x,y,9,5,"#d986462a");
      jewel(x,y,6,3,"#4e1c4526");
      jewel(x-d,y,3,1.8,"#f1b66f89");
    }
  }
  const halo=c.createRadialGradient(0,-130,25,0,-130,690);
  halo.addColorStop(0,"#1704158c"); halo.addColorStop(.65,"#1e112615");halo.addColorStop(1,"#19091861");
  oval(rugW,rugH,halo);
  c.restore();
  shadow(0,573,rugW*.88,267);
  rect(-half,0,W,295,grad(0,0,0,295,"#03052177","#05071333","#0a061b05"));
  // Black marble fluted piers with stepped metal plinths and illuminated lamps.
  for(const side of [-1,1]){
    for(const x0 of [pier,outer]){
      const x=x0*side,y=base+9;
      if(x0>half+35)continue;
      shadow(x,y,63,13);shadow(x,y+4,41,6);
      c.save();c.translate(x,y);
      const src=art.floor;
      if(src?.naturalWidth)c.drawImage(src,721,5,101,390,-31,-259,62,259);
      else{
        rect(-30,-259,60,259,grad(-30,0,60,0,...brass));
        rect(-24,-255,48,235,grad(-24,0,48,0,"#211520","#1e2830","#160f16"));
        rect(-10,-133,20,50,"#ffe99d");rail(-30,-24,60,24);
      }
      rail(-32,-4,64,4);c.restore();
      glow(x,61,124,158,"#ff9f1e45");glow(x,61,44,65,"#ffce5978");
      glows.push([x,61,110]);
    }
    if(!phone){
      const p=side*(pier+49);
      shadow(p,219,56,13); imageOf("palm",p,219,123);
    }
  }
  // Lounge seating, soft contact shadows and stanchions frame the aisle.
  for(const side of [-1,1]){
    const x=side*half;
    if(!phone){
      const edge=Math.min(71,half*.09);
      const center=x-side*edge;
      shadow(center,278,138,27);
      glow(center,274,155,94,side===1?"#ff9a6144":"#fc5a4c32");
      if(side===-1)imageOf("slots",center,274,158);
      else{
        imageOf("sofa",center,269,114);
        shadow(center-11,296,61,11);imageOf("drinks",center-11,297,77);
      }
    }
    const lampX=side*(half-34);
    shadow(lampX,455,79,15);
    glow(lampX,441,157,126,"#ffb9424e");
    imageOf("lamp",lampX,451,phone?126:164);
    glow(lampX,phone?349:320,84,104,"#ffc04270");
    glows.push([lampX,phone?349:320,111]);
    const potX=side*(half+4);
    shadow(potX,706,136,31);
    imageOf("palm",potX,705,phone?151:244);
    if(!phone){
      const poleX=side*(half-Math.min(68,half*.087));
      shadow(poleX,530,45,10);imageOf("brass",poleX,530,89);
      shadow(poleX,763,72,17);imageOf("brass",poleX,768,128);
      for(const [ink,width,off] of [["#290914",14,3],["#840f23",11,0],["#e23642",4,-3],["#ffca7c99",1,-6]] as const){
        c.beginPath();c.moveTo(poleX,463+off);c.bezierCurveTo(poleX-side*18,535+off,poleX-side*22,698+off,poleX,668+off);
        c.lineWidth=width;c.strokeStyle=ink;c.stroke();
      }
      for(const [u,v,s] of [[poleX,463,12],[poleX,666,15]] as const){
        const clasp=grad(u-s,v,2*s,0,...brass);
        c.fillStyle=clasp;c.beginPath();c.ellipse(u,v,s,s*.43,0,0,Math.PI*2);c.fill();
        jewel(u,v,s*.33,s*.34,"#693d21");
      }
    }
  }
  const vignette=c.createRadialGradient(0,377,190,0,377,half+200);
  vignette.addColorStop(0,"#0406160f");vignette.addColorStop(.58,"#06051523");vignette.addColorStop(1,"#030513a8");
  rect(-half,0,W,H,vignette);
  rect(-half,0,W,H,grad(0,0,0,H,"#06081866","#100e1d22","#140b1e13","#130f2112","#07071692"));
  return {image,key,glows};
}

export function paintInterior(g: CanvasRenderingContext2D, w:number, h:number, art:TableRoomArt, floor:number, time:number):void {
  if(w<1||h<1)return;
  const scale=Math.min(1.5, Math.max(1,g.canvas.width/w),1920/w,1200/h);
  const pw=Math.max(1,Math.round(w*scale)), ph=Math.max(1,Math.round(h*scale));
  const W=Math.max(200,w*900/h);
  const key=pw+"/"+ph+"/"+floor+"/"+interiorProps.map(k=>art[k]?.naturalWidth||0).join(",");
  let cache=interiorCache.get(art);
  if(!cache||cache.key!==key){
    cache=interiorArt(art,floor,W,pw,ph,key);
    interiorCache.set(art,cache);
  }
  g.drawImage(cache.image,0,0,w,h);
  g.save();g.translate(w/2,0);g.scale(w/W,h/900);
  for(const [x,y,r] of cache.glows){
    g.globalAlpha=.07+.028*Math.sin(time*1.5+x*.045)+.018*Math.sin(time*.91+y*.05);
    roomBloom(g,x,y,r,r*1.12,"#ffcc52e9");
  }
  g.restore();
}
