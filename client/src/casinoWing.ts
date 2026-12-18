// Architectural shell, drawn once into the cached isometric room.
// The glass shares one continuous skyline behind the columns.
export function paintWing(g: CanvasRenderingContext2D, H: number, accent: string): void {
  const q = Math.SQRT1_2, v = Math.sqrt(.75), start = 268, length = H - start;
  const bays = Math.max(3, Math.round((length - 54) / 324)), pitch = (length - 54) / bays;
  const gold = ["#703311","#d98926","#fff4b0","#efa23c","#8c4811","#ffd567","#8f4616"];
  type Ink = string | CanvasGradient;
  const rect = (x:number,y:number,w:number,h:number,c:Ink) => { g.fillStyle=c; g.fillRect(x,y,w,h); };
  const grad = (x:number,y:number,w:number,h:number,...cols:string[]) => {
    const m=g.createLinearGradient(x,y,x+w,y+h);
    cols.forEach((c,i)=>m.addColorStop(i/(cols.length-1),c));
    return m;
  };
  const glow = (x:number,y:number,r:number,c:string) => {
    const m=g.createRadialGradient(x,y,0,x,y,r);
    m.addColorStop(0,c); m.addColorStop(1,c.slice(0,7)+"00");
    rect(x-r,y-r,2*r,2*r,m);
  };
  const poly = (c:Ink,...xy:number[]) => {
    g.beginPath(); g.moveTo(xy[0]!,xy[1]!);
    for(let i=2;i<xy.length;i+=2)g.lineTo(xy[i]!,xy[i+1]!);
    g.closePath();g.fillStyle=c;g.fill();
  };
  // Constant X or Y plane, with the local horizontal axis following the wall.
  const wall = (x:number,y:number,z:number,front=false) => {
    g.save(); g.transform(front?q:-q,q*.5,0,v,(x-y)*q,(x+y)*q*.5-z*v);
  };
  function deck(z:number) { g.save(); g.transform(q,q*.5,-q,q*.5,0,-z*v); }
  const strip=(x:number,y:number,w:number,h:number) => rect(x,y,w,h,grad(x,y,0,h,...gold));
  function facet(x:number,y:number,a:number,b:number,c:Ink){
    poly(c,x-a,y,x,y-b,x+a,y,x,y+b);
  }
  g.save();
  // Recessed front panels under the two open edges of the cutaway.
  for(const front of [false,true]){
    const w=front?1648:length+48;
    wall(front?-24:1624,front?H+24:start-24,0,front);
    rect(0,0,w,70,grad(0,0,0,70,"#090b11",front?"#311e20":"#241820","#0b0b11","#181620"));
    strip(0,0,w,7); strip(0,10,w,2.5); strip(0,55,w,4);
    rect(0,61,w,2,"#734725");
    const cell=w/Math.round(w/224);
    for(let x=cell/2;x<w;x+=cell){
      const a=cell*.5-8;
      g.strokeStyle="#895536";g.lineWidth=1;
      g.beginPath();g.roundRect(x-a,17,2*a,33,4);g.stroke();
      facet(x,33,40,12,"#71472d");facet(x,33,37,11,"#211820");
      for(const s of [-1,1])poly("#c4944a",x+s*9,31,x+s*9,35,x+s*(a-9),33);
      facet(x,33,10,11,grad(x,22,0,22,...gold));facet(x,33,5,6,"#352320");
      facet(x,33,3,4,accent);
    }
    g.restore();
  }
  deck(0);
  const cap=grad(-24,start-24,1648,length+48,"#754626","#302025","#875128","#241a20","#af7641","#342528");
  rect(1599.5,start-24,24.5,length+48,cap);
  rect(-24,H-.5,1648,24.5,cap);
  for(const d of [0,5,19]){
    const w=d===0?3:1.5;
    rect(1600+d,start-24,w,length+24+d,"#e6b65f");
    rect(-24,H+d,1624+d+w,w,"#ffe192");
  }
  // Cool window light grazes the inner marble. The pillars interrupt the light.
  for(let i=0;i<bays;i++){
    const y=start+27+pitch*i;
    const light=grad(0,y,160,0,"#96cfff47","#81c6ff10","#81c6ff00");
    poly(light,1,y+18,1,y+pitch-19,164,y+pitch-87,164,y-50);
  }
  rect(0,start,68,length,grad(0,0,68,0,"#050515ee","#0b061700"));
  g.restore();

  wall(0,start,300);
  rect(0,0,length,300,grad(0,0,0,300,"#1d1219","#553022","#291618","#120d14"));
  g.save();
  g.beginPath();g.rect(8,21,length-16,206);g.clip();
  rect(0,21,length,206,grad(0,21,0,206,"#070c2d","#213a69","#555f9d","#ff9280","#41284a"));
  let seed=3613;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=0;i<length*.13;i++){
    const x=rand()*length,y=35+rand()*88;
    rect(x,y,1+rand(),1.7,"#fff6e296");
  }
  const moon=27+pitch*.68;
  glow(moon,106,87,"#ffe5cf84");glow(moon,106,33,"#ffeac9dd");
  g.beginPath();g.arc(moon,106,13,0,Math.PI*2);g.fillStyle="#fff3cd";g.fill();
  // A deterministic night district, from distant silhouettes to lit offices.
  for(let layer=0;layer<3;layer++){
    for(let x=-7;x<length;){
      const w=14+rand()*(21+layer*13), y=92+layer*33+rand()*61;
      const c=["#444978","#222950","#111933"][layer]!;
      rect(x,y,w,230-y,c);rect(x,y,w*.24,230-y,"#8296da2a");
      if(rand()>.46){
        rect(x+w*.22,y-8,w*.56,8,c);rect(x+w*.35,y-12,w*.3,5,c);
        rect(x+w*.5,y-22,1,12,c);rect(x+w*.5-1,y-23,3,2,"#ff8595");
      }
      const warm=rand()>.6;
      for(let j=4;j<w-4;j+=6)for(let k=y+5;k<223;k+=7){
        if(rand()>.56)rect(x+j,k,3.4,3,warm?(rand()>.3?"#fbba79":"#fff1bc"):(rand()>.35?"#84c9fa":"#4985bb"));
      }
      x+=w+1;
    }
  }
  rect(0,25,length,204,grad(0,25,0,202,"#0b0e32c7","#1b2e5900","#111b3b1c","#040a21ae"));
  g.restore();
  for(let i=0;i<bays;i++){
    const x=27+pitch*i,w=pitch/2-12;
    g.save();g.translate(x+pitch/2,0);
    // Reflections on the inside face of each pane.
    poly("#caf4ff14",-w,52,-w+26,38,27,224,-14,224);
    poly("#caecff13",-w+37,38,-w+42,38,53,224,43,224);
    for(const s of [-1,1]){
      const k=w*s*.54;
      rect(k-3,71,6,155,"#110e24");rect(k-1.5,71,1.3,155,"#f9c166");
    }
    // Metal transom and fanlight tracery.
    const arch=()=>{
      g.moveTo(-w,81);g.bezierCurveTo(-w,16,w,16,w,81);
    };
    g.beginPath();arch();g.lineTo(w,16);g.lineTo(-w,16);g.closePath();
    g.fillStyle="#141119";g.fill();
    g.beginPath();arch();
    g.strokeStyle=grad(-w,0,w*2,0,...gold);g.lineWidth=8;g.stroke();
    g.beginPath();arch();g.lineTo(-w,81);g.closePath();g.clip();
    for(let j=-6;j<=6;j++){
      const t=j/6;
      poly(grad(0,26,0,55,"#a8682a","#ffde83"),-3,82,3,82,260*t+2,16+50*t*t,260*t-2,16+50*t*t);
    }
    g.restore();
    const mid=x+pitch/2;
    rect(mid-w,80,w*2,6,"#281b24");strip(mid-w,79,w*2,4);
    facet(mid,81,22,19,grad(mid-18,0,38,0,...gold));facet(mid,82,12,11,"#171731");
    facet(mid,82,6,7,accent);
    rect(mid-w,223,w*2,62,grad(mid-w,0,w*2,0,"#311716","#6c3520","#331817"));
    for(const dx of [-5,0,5]){
      poly("#c88439",mid+dx,278,mid+dx*5,244,mid+dx*4,244,mid+dx*.7,278);
    }
    rect(mid-w+9,245,w*2-18,1,"#dda768");rect(mid-w+9,277,w*2-18,1,"#bb712a");
  }
  strip(0,7,length,12);strip(0,22,length,3);strip(0,222,length,12);strip(0,235,length,3);strip(0,283,length,11);
  g.restore();
  // The cut end and upper reveal give the wall actual thickness.
  wall(-24,H,300,true);
  rect(0,0,25,300,grad(0,0,25,0,"#211620","#704228","#29171a"));strip(0,5,25,16);strip(0,279,25,14);
  g.restore();
  deck(300);
  rect(-24,start,25,length,grad(-24,0,25,0,"#986839","#4c3020","#bf8643","#ffcf68"));
  g.restore();
  for(let i=0;i<=bays;i++){
    const y=start+27+pitch*i;
    // A stepped pier with a genuine return face, fluting and marble shaft.
    wall(0,y+21,300,true);
    rect(0,0,14,300,grad(0,0,14,0,"#593120","#1c1420"));
    for(const top of [0,258])strip(0,top,14,42);
    g.restore();
    deck(300);
    rect(-3,y-23,18,46,grad(0,y-22,0,44,...gold));
    g.restore();
    wall(13,y,300);
    const brass=grad(-24,0,48,0,...gold);
    rect(-21,0,42,300,brass);rect(-18,40,36,219,grad(-18,0,36,0,"#0a1118","#414139","#0e1922","#0a0b10"));
    for(const j of [-13,13])rect(j,40,1,219,"#c09a5c");
    for(const flip of [false,true]){
      g.save();if(flip){g.translate(0,300);g.scale(1,-1)}
      rect(-25,0,50,40,brass);
      strip(-28,0,56,8);strip(-26,9,52,4);strip(-25,35,50,6);
      for(let k=-4;k<=4;k++)poly("#5f3419",k*5-1.5,13,k*5+1.5,13,k*4,34);
      g.restore();
    }
    glow(0,136,110,"#ffad2787");glow(0,136,63,"#ff801ab9");
    facet(0,136,22,68,brass);
    rect(-14,102,28,68,"#7f400d");rect(-11,104,22,64,grad(-11,0,22,0,"#ffc43a","#fffbc0","#fffed9","#ffb81a"));
    for(const j of [-7,7])rect(j,104,1.7,64,"#d97a1d");
    for(const j of [96,168])strip(-17,j,34,8);
    glow(0,136,42,"#ffdd6bd0");
    g.restore();
    deck(.1);glow(26,y,114,"#ffc25254");g.restore();
  }
  g.restore();
}
