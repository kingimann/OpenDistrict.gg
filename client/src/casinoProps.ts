// Furniture in floor-world units. Low-frequency art is cached at 3x. Reel strips
// and their lights share exactly the same projected plane as the cabinet glass.
type FixturePen = CanvasRenderingContext2D;
type FixturePaint = string | CanvasGradient;
type FixturePoint = [number, number, number];
const fixtureU = Math.SQRT1_2, fixtureV = fixtureU / 2, fixtureZ = Math.sqrt(3) / 2;
const fixtureCache = new Map<string, { art: HTMLImageElement | undefined; canvas: HTMLCanvasElement }>();
const fixtureXY = ([x,y,z]: FixturePoint): [number, number] => [(x-y)*fixtureU, (x+y)*fixtureV-z*fixtureZ];

function fixtureGradient(g: FixturePen, x: number, y: number, u: number, v: number, ...stops: string[]): CanvasGradient {
  const c = g.createLinearGradient(x,y,u,v);
  stops.forEach((color,k) => c.addColorStop(k/(stops.length-1),color));
  return c;
}
function fixturePolygon(g: FixturePen, fill: FixturePaint, points: FixturePoint[], stroke?: FixturePaint, width=0.7): void {
  g.beginPath();
  for (const p of points) g.lineTo(...fixtureXY(p));
  g.closePath(); g.fillStyle = fill; g.fill();
  if (stroke) { g.strokeStyle = stroke; g.lineWidth = width; g.stroke(); }
}
function fixtureOrb(g: FixturePen, x: number, y: number, r: number, ...colors: string[]): void {
  const fill = g.createRadialGradient(x-r*.34,y-r*.42,0,x,y,r);
  colors.forEach((color,i) => fill.addColorStop(i/(colors.length-1),color));
  g.beginPath(); g.arc(x,y,r,0,2*Math.PI); g.fillStyle = fill; g.fill();
}
function fixtureFace(g: FixturePen, y: number): void {
  g.transform(fixtureU,fixtureV,0,fixtureZ,-y*fixtureU,y*fixtureV);
}
const fixtureGold = ["#622f15","#e9a54d","#fff0ac","#ce7a32","#672d19","#f8bc61","#81371b"];

function fixturePost(g: FixturePen): void {
  for (const [r,z,h] of [[10,0,2],[8,2,2],[6,4,1],[4,5,3],[2.6,8,29],[4,37,2.3],[3.3,39,2]] as const) {
    const edge = fixtureGradient(g,-r,0,r,0,...fixtureGold);
    for (const at of [z,z+h]) {
      g.beginPath(); g.ellipse(0,-at,r,r/2,0,0,Math.PI*2);
      g.fillStyle = edge; g.fill();
      if (at===z) g.fillRect(-r,-z-h,2*r,h);
      else { g.strokeStyle = "#ffce7c"; g.lineWidth=.5; g.stroke(); }
    }
  }
  fixtureOrb(g,0,-42.5,5.5,"#fffce5","#ffe291","#ea9f44","#89431e","#612d14","#efb053");
}
function fixtureRope(g: FixturePen): void {
  const span = 123*fixtureU;
  g.lineCap="round";
  for (const [dy,r,c] of [[.8,6,"#3b0c1b"],[0,5,"#8e1029"],[-.7,3.5,"#ce233b"],[-1.5,1,"#ff8f68"]] as const) {
    g.beginPath(); g.moveTo(0,-38+dy);
    g.quadraticCurveTo(-span/2,-38+dy+span/4+35,-span,-38+dy+span/2);
    g.strokeStyle=c; g.lineWidth=r; g.stroke();
  }
  for(const end of [false,true]) {
    g.save(); g.translate(end?-span:0, -38+(end?span/2:0)); g.rotate(end?.30:2.23);
    g.fillStyle=fixtureGradient(g,0,-3.2,0,3.2,...fixtureGold); g.fillRect(0,-3.2,8,6.4); g.restore();
  }
}

// Three sections taken from the original faceplate are the front, angled
// button console and upright glass respectively. Source coordinates stay in px.
function fixtureGlass(g: FixturePen): void {
  fixtureFace(g,16); g.translate(-81,-145); g.scale(162/446,88/215);
}
function fixtureBank(g: FixturePen, img: HTMLImageElement): void {
  fixturePolygon(g,"#201017",[[-81,16,117],[80,16,117],[80,16,55],[-80,16,55]]);
  fixturePolygon(g,"#201017",[[-81,16,57],[80,16,57],[80,32,43],[-81,32,43]]);
  fixturePolygon(g,"#201017",[[-79,32,44],[80,32,44],[80,32,2],[-79,32,2]]);
  const side = fixtureGradient(g,39,0,82,0,"#100e18","#4e302d","#271b21","#0d0c13","#372121");
  fixturePolygon(g,side,[[80,32,0],[80,-32,0],[80,-32,117],[80,16,117],[80,16,57],[80,32,44]],"#843e1c");
  const brass = fixtureGradient(g,35,0,81,0,...fixtureGold);
  for(const [h,deep] of [[1,31],[7,30],[110,16],[115,16]] as const)
    fixturePolygon(g,brass,[[80,deep,h],[80,-32,h],[80,-32,h+2],[80,deep,h+2]]);
  for (const y of [-30,-27,12,16])
    fixturePolygon(g,brass,[[80,y,8],[80,y-1.8,8],[80,y-1.8,110],[80,y,110]]);
  fixturePolygon(g,"#082f36",[[80,-8,95],[80,8,60],[80,-8,21],[80,-24,60]],brass,1.8);
  fixturePolygon(g,brass,[[80,-8,81],[80,1,59],[80,-8,38],[80,-17,59]]);
  fixturePolygon(g,"#481e1a",[[80,-8,71],[80,-4,59],[80,-8,47],[80,-12,59]]);
  // Fluted bronze hoods, with a brighter rolled lip on the near edge.
  const roof = [[-27,117],[-23,126],[-16,134],[-9,141],[0,143],[9,141],[16,134],[23,126],[27,117]] as const;
  for(const x of [-54,0,54]) {
    const rise = x===0 ? 2 : 0;
    for (let i=1;i<roof.length;i++) {
      const [a,z] = roof[i-1]!, [b,w] = roof[i]!;
      const [lx,ly]=fixtureXY([x+a,-32,z]), [rx,ry]=fixtureXY([x+a,16,z]);
      const metal=fixtureGradient(g,lx,ly,rx,ry,"#411e18","#9c541e","#d6913e","#733313","#ea9943");
      fixturePolygon(g,metal,[[x+a,-32,z+rise],[x+b,-32,w+rise],[x+b,16,w+rise],[x+a,16,z+rise]],"#512011",.75);
      if (i>4) {
        fixturePolygon(g,"rgba(38,12,23,"+((i-4)*.16)+")",[[x+a,-32,z+rise],[x+b,-32,w+rise],[x+b,16,w+rise],[x+a,16,z+rise]]);
      }
      for (const y of [-32,11]) fixturePolygon(g,brass,[[x+a,y,z+rise],[x+b,y,w+rise],[x+b,y+2.4,w+rise],[x+a,y+2.4,z+rise]]);
      fixturePolygon(g,"#421d13",[[x+a,16,115],[x+b,16,115],[x+b,16,w+rise],[x+a,16,z+rise]],"#713515");
    }
  }
  g.save(); fixtureFace(g,32); g.drawImage(img,0,255,446,115,-81,-44,162,44); g.restore();
  for(const y of [30,32]) fixturePolygon(g,brass,[[80,y,5],[80,y-1,5],[80,y-1,44],[80,y,44]]);
  g.save(); g.transform(fixtureU,fixtureV,-16*fixtureU,16*fixtureV+13*fixtureZ,...fixtureXY([0,16,57]));
  g.drawImage(img,0,215,446,40,-81,0,162,1); g.fillStyle="#ffe49c20"; g.fillRect(-79,0,158,1); g.restore();
  g.save(); fixtureGlass(g);
  g.drawImage(img,0,0,458,215,0,0,458,215);
  const gloss = fixtureGradient(g,0,22,106,215,"#ffffff00","#fffad31a","#ffffff00","#fff0b818","#ffffff00");
  for (const x of [37,178,318]) {
    g.fillStyle=gloss; g.fillRect(x,147,96,64);
  }
  g.restore();
}
function fixtureReels(g: FixturePen, img: HTMLImageElement, clock: number, age: number): void {
  g.save(); fixtureGlass(g);
  const spin=age>=0 && age<2.45;
  for (let i=0;i<3;i++) {
    const x=[37,178,318][i]!;
    for (let k=0;k<5;k++) {
      const d=k-2, t=spin?age*15:clock*2.7;
      const lum = Math.pow(.5+.5*Math.cos(t-1.28*k+i),3);
      if(lum<.035) continue;
      g.globalAlpha=lum;
      fixtureOrb(g,x+48+d*20,102+d*d*2.7,spin?21:15,"#fffde3","#ffed97b0","#ff813300");
      g.globalAlpha=1;
    }
    if (!spin) continue;
    for(let k=0;k<3;k++) {
      const progress = Math.min(1,age/(1.34+i*.27+k*.28));
      if (progress===1) continue;
      const y=150, width=30, height=60, left=x+k*33;
      const shift = (12+i*3+k*3)*(1-(1-progress)**1.55);
      g.save(); g.beginPath(); g.rect(left,y,width,height); g.clip();
      for (let j=-1;j<=0;j++) {
        const reel=(k+j+15-Math.floor(shift)%3)%3;
        g.drawImage(img,x+33*reel,y,width,height,left,y+height*(j+shift%1),width,height+1);
      }
      g.fillStyle=fixtureGradient(g,0,y,0,y+height,"#45160491","#fff8db33","#fffced40","#fff8db33","#39120288");
      g.fillRect(left,y,width,height); g.restore();
    }
  }
  g.restore();
}

// Velvet, a curved shell, separately piped cushions and rounded armrests.
function fixtureLounge(g: FixturePen, img: HTMLImageElement): void {
  const brass=fixtureGradient(g,-102,0,104,0,...fixtureGold,...fixtureGold);
  for(const x of [-99,99]) for(const y of [-32,33]) {
    const [u,v]=fixtureXY([x,y,0]);
    g.fillStyle=fixtureGradient(g,u-5,v,u+5,v,...fixtureGold);
    g.beginPath(); g.roundRect(u-5,v-13,10,14,4); g.fill();
    fixtureOrb(g,u,v-8,6,"#fffbd0","#e6a23a","#853c1a","#451910");
  }
  fixturePolygon(g,"#420f1a",[[106,43,10],[106,-42,10],[106,-42,72],[106,43,37]]);
  fixturePolygon(g,"#450a19",[[108,-45,69],[108,-25,69],[108,-25,11],[108,-45,11]]);
  fixturePolygon(g,brass,[[108,-45,69],[108,-42,69],[108,-42,11],[108,-45,11]]);
  fixturePolygon(g,brass,[[111,43,14],[111,-34,14],[111,-34,9],[111,43,9]]);
  g.save(); fixtureFace(g,43);
  g.fillStyle=fixtureGradient(g,0,-30,0,-10,"#300a1a","#941023","#4b0b14");
  g.fillRect(-106,-31,212,21);
  g.fillStyle=fixtureGradient(g,-110,0,110,0,...fixtureGold); g.fillRect(-106,-14,212,5);
  g.fillStyle="#ffd485"; g.fillRect(-106,-14,212,.8);
  g.restore();
  fixturePolygon(g,brass,[[106,43,9],[106,-42,9],[106,-42,14],[106,43,14]]);
  const crest=(x:number):number=>96-27*(x/108)**2;
  for(let x=-108;x<108;x+=4) {
    fixturePolygon(g,brass,[[x,-45,crest(x)],[x+4,-45,crest(x+4)],[x+4,-25,crest(x+4)],[x,-25,crest(x)]],brass);
  }
  g.save(); fixtureFace(g,-25);
  g.beginPath(); g.moveTo(-108,-25); g.lineTo(-108,-69); g.quadraticCurveTo(0,-123,108,-69); g.lineTo(108,-25); g.closePath();
  g.fillStyle="#680b1c"; g.fill(); g.strokeStyle=fixtureGradient(g,-108,0,108,0,...fixtureGold); g.lineWidth=5; g.stroke();
  g.strokeStyle="#ffde91"; g.lineWidth=.75; g.stroke();
  g.save(); g.clip();
  // Reuse the central unoccluded patch of the old velvet texture.
  for(let i=-1;i<=1;i++) {
    g.save(); g.translate(i*82,0); if(i!==0)g.scale(-1,1);
    g.drawImage(img,152,61,145,83,-41.1,-94,82.2,59); g.restore();
  }
  g.fillStyle=fixtureGradient(g,0,-95,0,-29,"#ec2d3e33","#880e1d00","#1c0416b0"); g.fillRect(-108,-95,216,66);
  g.restore();
  g.drawImage(img,176,0,106,49,-18,-106,36,17);
  g.restore();

  function arm(x:number):void {
    const roll=(y:number):number=>53+19*((43-y)/76)**2;
    const colors=["#731021","#b91831","#fb6d66","#e83d43","#b71025","#7e0e20","#560917","#390819"];
    for(let y=-33;y<43;y+=4) {
      fixturePolygon(g,"#530e1e",[[x+11,y,14],[x+11,y+4,14],[x+11,y+4,roll(y+4)],[x+11,y,roll(y)]],"#510c1e");
      for(let i=0;i<8;i++) {
        const edge=(a:number,b:number):FixturePoint=>[x-11*Math.cos(a*Math.PI/8),b,roll(b)+10*Math.sin(a*Math.PI/8)];
        const color=colors[i]!;
        fixturePolygon(g,color,[edge(i,y),edge(i+1,y),edge(i+1,y+4),edge(i,y+4)],color);
      }
    }
    if (x>0) {
      for (const y of [-31,-28,36,39]) fixturePolygon(g,brass,[[x+11,y,14],[x+11,y+1,14],[x+11,y+1,roll(y)],[x+11,y,roll(y)]]);
      for (let i=0;i<10;i++) {
        const y=-26+6.5*i;
        fixtureOrb(g,...fixtureXY([x+11,y,roll(y)-4]),.9,"#ffdf80","#bd6736","#5c2414");
      }
    }
    for (const u of [x+9,x+11]) {
      const ridge=u===x+11?0:3;
      g.beginPath();
      for(let y=-33;y<=43;y+=4) g.lineTo(...fixtureXY([u,y,roll(y)+ridge]));
      g.strokeStyle=brass; g.lineWidth=ridge?1:2; g.stroke();
    }
    g.save(); fixtureFace(g,43);
    g.fillStyle=fixtureGradient(g,x-12,0,x+12,0,...fixtureGold);
    g.beginPath(); g.roundRect(x-12,-64,24,55,[12,12,4,4]); g.fill();
    g.fillStyle=fixtureGradient(g,x-10,0,x+10,0,"#540b1c","#9e1626","#430b18");
    g.beginPath(); g.roundRect(x-9,-61,18,48,[9,9,3,3]); g.fill();
    fixtureOrb(g,x,-52,4,"#fff9ca","#f1bc56","#c27524","#57250e");
    g.fillStyle="#f1b965"; g.beginPath(); g.moveTo(x,-44); g.lineTo(x+2,-35); g.lineTo(x,-18); g.lineTo(x-2,-35); g.fill();
    g.restore();
  }
  arm(-100);
  fixturePolygon(g,"#390615",[[-91,-25,29],[91,-25,29],[91,43,29],[-91,43,29]]);
  for(const x of [-60,0,60]) {
    g.save(); fixtureFace(g,44);
    g.beginPath(); g.roundRect(x-29.7,-40,59.4,15,4);
    g.fillStyle=fixtureGradient(g,0,-40,0,-25,"#e3464b","#a6142a","#500818"); g.fill();
    g.strokeStyle="#440714"; g.lineWidth=1; g.stroke(); g.restore();
    g.save(); g.transform(fixtureU,fixtureV,-fixtureU,fixtureV,0,-40*fixtureZ);
    g.beginPath(); g.roundRect(x-29.8,-25,59.6,69,4);
    g.fillStyle=fixtureGradient(g,0,-25,0,44,"#520615","#9b0d22","#c31a30","#d92739","#ec434c"); g.fill();
    g.strokeStyle="#4c0615"; g.lineWidth=1.5; g.stroke(); g.clip();
    g.globalAlpha=.28; g.drawImage(img,179,154,93,35,x-30,-25,60,69); g.globalAlpha=1;
    g.fillStyle=fixtureGradient(g,x-30,0,x+30,0,"#54041186","#680c1600","#ff73531f","#65091400","#3f040f98"); g.fill();
    g.beginPath(); g.roundRect(x-28.5,-24,57,66,4); g.strokeStyle="#ff9b8269"; g.lineWidth=1.3; g.stroke();
    g.restore();
  }
  arm(100);
}

export function paintCasinoProp(g: CanvasRenderingContext2D, kind: string, art: Record<string,HTMLImageElement>, clock: number, age: number): void {
  const textured = kind==="slots" || kind==="sofa" || kind==="piano";
  const img = textured ? art[kind] : undefined;
  if (textured && !img?.naturalWidth) return;
  const [x,y,w,h]: [number,number,number,number]=kind==="slots" ? [-86,-166,176,214] :
    kind==="sofa" ? [-118,-138,236,200] :
    kind==="piano" ? [-112,-164,224,248] :
    kind==="brass" ? [-13,-51,26,60] : [-93,-44,98,58];
  let cached=fixtureCache.get(kind);
  if(!cached || cached.art!==img) {
    const canvas=document.createElement("canvas");
    canvas.width=w*3; canvas.height=h*3;
    const c=canvas.getContext("2d")!;
    c.scale(3,3); c.translate(-x,-y); c.lineJoin="round"; c.imageSmoothingQuality="high";
    if(kind==="slots") fixtureBank(c,img!);
    else if(kind==="sofa") fixtureLounge(c,img!);
    else if(kind==="piano") fixturePiano(c,img!);
    else if(kind==="brass") fixturePost(c);
    else if(kind==="rope") fixtureRope(c);
    else return;
    cached={canvas,art:img}; fixtureCache.set(kind,cached);
  }
  g.drawImage(cached.canvas,x,y,w,h);
  if(kind==="slots") fixtureReels(g,img!,clock,age);
}

// Grand piano. The same curved rim defines the bent sides, cast-iron plate
// and raised lid, whose hinge runs down the left side of the instrument.
function fixturePiano(g: FixturePen, img: HTMLImageElement): void {
  type Plan = [number,number];
  const rim: Plan[]=[[-86,26],[-86,-23],[-85,-30],[-82,-37],[-77,-43],[-70,-48],[-59,-52],[-46,-54],[-33,-55],[-21,-54],[-10,-52],[0,-48],[9,-42],[18,-35],[27,-31],[39,-28],[54,-26],[62,-24],[70,-21],[76,-17],[81,-11],[84,-5],[86,4],[86,26]];
  const at=(h:number):FixturePoint[]=>rim.map(([x,y])=>[x,y,h]);
  const gold=fixtureGradient(g,-95,0,100,0,...fixtureGold,...fixtureGold);
  const black=fixtureGradient(g,-90,0,75,0,"#15151e","#3f2b2e","#110e16","#46312e","#16151a","#332828","#141217");
  const glint=fixtureGradient(g,-100,0,98,5,"#695354","#f7d493","#80675b","#ebcd93","#372423","#f9e3b4","#746365");
  function line(a:FixturePoint,b:FixturePoint,color:FixturePaint,width:number):void {
    g.beginPath(); g.moveTo(...fixtureXY(a)); g.lineTo(...fixtureXY(b));
    g.strokeStyle=color; g.lineWidth=width; g.stroke();
  }
  function horizontal(y:number,z:number,left:number,right:number,d:number,h:number,color:FixturePaint):void {
    fixturePolygon(g,color,[[left,y,z],[right,y,z],[right,y+d,z+h],[left,y+d,z+h]]);
  }
  function shadow(x:number,y:number,r:number,opacity:number):void {
    g.save(); g.translate(...fixtureXY([x,y,0])); g.scale(1,.5);
    const shade=g.createRadialGradient(0,0,0,0,0,r); shade.addColorStop(0,"rgba(18,5,17,"+opacity+")"); shade.addColorStop(1,"#12051100");
    g.fillStyle=shade; g.fillRect(-r,-r,2*r,2*r); g.restore();
  }
  shadow(0,0,99,.62);
  for (let i=0;i<8;i++) fixturePolygon(g,"#0a020d0c",rim.map(([x,y])=>[x+19+i*2,y+7+i,0]));

  for(const [x,y] of [[-42,-42],[-75,42],[75,42]] as Plan[]) {
    shadow(x,y,14,.85);
    const [u,v]=fixtureXY([x,y,0]);
    const sheen=fixtureGradient(g,u-7,v,u+7,v,"#15131b","#796154","#241a1c","#16141a","#634439");
    const cap=fixtureGradient(g,u-8,v,u+8,v,...fixtureGold);
    fixtureOrb(g,u,v-3,3.8,"#fffce3","#ffd36f","#b46b2b","#49210f");
    g.beginPath(); g.moveTo(u-8,v-40); g.lineTo(u+8,v-40); g.lineTo(u+4,v-7); g.lineTo(u-4,v-7); g.closePath();
    g.fillStyle=sheen; g.fill(); g.strokeStyle="#0b080d"; g.lineWidth=.8; g.stroke();
    g.fillStyle=cap; g.fillRect(u-5.1,v-9,10.2,3); g.fillRect(u-9.5,v-42,19,6);
    g.fillStyle="#d9994b"; g.fillRect(u-1,v-36,1,27);
    g.beginPath(); g.moveTo(u-8,v-36); g.lineTo(u+8,v-36); g.lineTo(u,v-30); g.closePath(); g.fillStyle=cap; g.fill();
  }
  shadow(0,38,19,.68);
  for(const x of [-10,0,10]) {
    line([x,32,47],[x,32,7],"#0d0a0f",5.5);
    line([x,33,47],[x,33,7],gold,2);
    line([x*.8,32,6],[x,47,4],"#5b2a17",4.5);
    line([x*.8,32,6],[x,47,4],"#e7a850",3.6);
    line([x*.8,32,7],[x,47,5],"#fff1ae",1);
  }
  horizontal(36,6,-15,15,0,5,black);
  horizontal(36,10,-15,15,0,1,gold);
  // Lenticular highlights around the bent rim and the gilt lower molding.
  function sides(bottom:FixturePoint[],top:FixturePoint[],color:FixturePaint):void {
    for(let i=1;i<rim.length;i++) fixturePolygon(g,color,[bottom[i-1]!,bottom[i]!,top[i]!,top[i-1]!],color,.45);
    const j=rim.length-1;
    fixturePolygon(g,color,[bottom[0]!,bottom[j]!,top[j]!,top[0]!],color,.45);
  }
  sides(at(46),at(70),black);
  sides(at(47),at(48.5),gold);
  sides(at(68),at(70),glint);
  const harp=fixtureGradient(g,-55,-109,7,-36,"#30100a","#582814","#b96120","#efac42","#a65f27","#f6c45b");
  fixturePolygon(g,harp,at(70),black,4);
  g.save();g.clip();
  for(let x=-78;x<76;x+=2) {
    const y=-51+Math.max(0,(x+30)*.39);
    line([x,21,70],[x-5,y,70.2],"#452011",1.15);
    line([x+.45,21,70.5],[x-4.55,y,70.4],"#ffdf89",.45);
  }
  horizontal(14,70,-81,81,4,0,"#98131b");
  for(const x of [-60,-24,18,54]) {
    line([x,20,71],[x-18,-51,71],"#672b10",4);
    line([x-1,20,72],[x-19,-51,72],"#ffcf6c",3);
  }
  g.fillStyle=fixtureGradient(g,12,-94,10,-43,"#190917de","#210e1435","#47120b00");
  g.fillRect(-85,-110,175,93);
  g.restore();
  fixturePolygon(g,"#00000000",at(71),gold,1.8);

  // Keybed, fallboard, ebony raised accidentals and rounded cheeks.
  horizontal(26,46,-86,86,29,0,black);
  horizontal(55,46,-86,86,0,5,black);
  horizontal(55,47,-86,86,0,1,gold);
  horizontal(26,50,-86,86,29,0,black);
  horizontal(26,52,-86,86,0,18,black);
  horizontal(26,57,-86,86,0,1.2,gold);
  horizontal(26,69,-86,86,0,1.8,glint);
  const pitch=146/52;
  const ivory=fixtureGradient(g,-19.1,-36.35,-26.73,-21.08,"#966f59","#f0d4b4","#fff7dc","#fffbec");
  for(let n=0;n<52;n++) {
    const x=-73+n*pitch;
    horizontal(54,50,x,x+pitch-.18,0,3,"#c8976b");
    horizontal(27,53,x,x+pitch-.18,27,0,ivory);
  }
  for(let n=0;n<51;n++) if([0,2,3,5,6].includes(n%7)) {
    const x=-73+(n+1)*pitch;
    horizontal(43,53,x-.86,x+.86,0,2.5,"#170e12");
    horizontal(27,55.5,x-.86,x+.86,16,0,"#07060d");
    line([x-.7,28,55.6],[x-.7,42,55.6],"#735956",.4);
  }
  for(const x of [-86,74]) {
    const profile:Plan[]=[[26,70],[29,69],[33,62],[39,58],[45,57],[54,57],[55,55],[55,46]];
    const cheek=fixtureGradient(g,...fixtureXY([x,26,70]),...fixtureXY([x,55,46]),"#0c0d12","#4c3b3c","#211c1e","#52413a","#17171e");
    fixturePolygon(g,black,[[x+12,26,46],...profile.map(([y,z]):FixturePoint=>[x+12,y,z])],black);
    fixturePolygon(g,black,[[x,26,46],...profile.map(([y,z]):FixturePoint=>[x,y,z])],black);
    for(let i=1;i<profile.length;i++) {
      const [y,z]=profile[i-1]!, [b,c]=profile[i]!;
      horizontal(y,z,x,x+12,b-y,c-z,cheek);
      line([x+11.5,y,z],[x+11.5,b,c],glint,.9);
      line([x+1,y,z],[x+1,b,c],"#c58b4d",.6);
    }
    horizontal(55,47,x,x+12,0,1,gold);
  }
  // The lid opens through 25 degrees. Tilting the whole perimeter keeps
  // the prop stick aligned and preserves the grand piano's asymmetry.
  const hinge=(x:number,y:number,dz=0):FixturePoint=>[-86+(x+86)*Math.cos(.44),y,72+(x+86)*Math.sin(.44)+dz];
  line([73,9,70],hinge(57,11),"#120c0d",4);
  line([72,9,70],hinge(56,11),"#eeb768",1.4);
  const edge=(z:number):FixturePoint[]=>rim.map(([x,y])=>hinge(x,y,z));
  sides(edge(0),edge(6),black);
  sides(edge(1),edge(3),gold);
  const varnish=fixtureGradient(g,-63,-100,79,-48,"#191620","#332a2e","#674436","#bf804f","#412d29","#1a171e","#302128","#17171e","#423033");
  fixturePolygon(g,varnish,edge(6),glint,1);
  line(hinge(-85,18,6),hinge(84,18,6),"#0a080d",1.2);
  line(hinge(-85,17,6),hinge(84,17,6),"#d4aa7577",.6);
  g.save(); fixtureFace(g,27);
  g.beginPath();g.moveTo(-41,-70);g.lineTo(-36,-82);g.quadraticCurveTo(0,-98,36,-82);g.lineTo(41,-70);g.closePath();
  g.fillStyle="#191419";g.fill();g.strokeStyle="#eaba5f";g.lineWidth=1.25;g.stroke();g.clip();
  g.drawImage(img,117,176,184,55,-41,-90,82,21);g.restore();
}
