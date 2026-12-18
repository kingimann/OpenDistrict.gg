// Looking from the back of the lift, through two independently sliding brass
// doors. The host supplies the same eight-way avatar as the casino floor.
type LiftInk = string | CanvasGradient;
type LiftPen = CanvasRenderingContext2D;
type LiftImages = Record<string,HTMLImageElement>;
type LiftRider = (g:LiftPen,x:number,y:number,row:number,walking:boolean,phase:number,height:number)=>void;
type LiftCache = {key:string;box:HTMLCanvasElement;doors:HTMLCanvasElement;halls:HTMLCanvasElement[]};
const liftCache = new WeakMap<LiftImages,LiftCache>();
const liftName = ["GRAND HALL","SAPPHIRE GARDEN","CROWN SALON"];
const liftColors = [
  ["#ffbf66","#791029","#ae243a","#45091d"],
  ["#74eeff","#12456a","#226a8a","#0c2445"],
  ["#e5acff","#521566","#813a90","#301345"]
] as const;
const liftGold = ["#49251b","#bc7431","#ffdc83","#fff5bb","#b06735","#613116","#e4ab54"];
const liftBrass = ["#3f2014","#9c5724","#ffc15a","#bd782c","#4b2619"];
const liftEase=(a:number,b:number,t:number)=>{
  const k=Math.min(1,Math.max(0,(t-a)/(b-a)));
  return k*k*(3-2*k);
};
function liftTools(c:LiftPen){
  const r=(x:number,y:number,w:number,h:number,ink:LiftInk)=>{c.fillStyle=ink;c.fillRect(x,y,w,h);};
  const g=(x:number,y:number,dx:number,dy:number,...colors:string[])=>{
    const p=c.createLinearGradient(x,y,x+dx,y+dy);
    colors.forEach((v,i)=>p.addColorStop(i/(colors.length-1),v));return p;
  };
  const o=(x:number,y:number,a:number,b:number,ink:LiftInk)=>{
    c.fillStyle=ink;c.beginPath();c.ellipse(x,y,a,b,0,0,Math.PI*2);c.fill();
  };
  const path=(xy:number[])=>{c.beginPath();for(let j=0;j<xy.length;j+=2)c.lineTo(xy[j]!,xy[j+1]!);};
  const p=(ink:LiftInk,...xy:number[])=>{path(xy);c.fillStyle=ink;c.closePath();c.fill();};
  const l=(ink:LiftInk,w:number,...xy:number[])=>{path(xy);c.strokeStyle=ink;c.lineWidth=w;c.stroke();};
  const k=(x:number,y:number,w:number,h:number,ink:LiftInk)=>p(ink,x-w,y,x,y-h,x+w,y,x,y+h);
  const b=(x:number,y:number,w:number,h:number,ink:string)=>{
    c.save();c.translate(x,y);c.scale(w,h);
    const bloom=c.createRadialGradient(0,0,0,0,0,1);
    bloom.addColorStop(0,ink);bloom.addColorStop(1,ink.slice(0,7)+"00");
    r(-1,-1,2,2,bloom);c.restore();
  };
  const rail=(x:number,y:number,w:number,h:number)=>r(x,y,w,h,g(x,y,0,h,...liftGold));
  const bar=(x:number,y:number,w:number,h:number)=>r(x,y,w,h,g(x,y,w,0,...liftGold));
  return {r,g,o,p,l,k,b,rail,bar};
}
function liftCanvas(w:number,h:number,s:number,top:number):[HTMLCanvasElement,LiftPen]{
  const im=document.createElement("canvas");
  im.width=Math.ceil(w*s);im.height=Math.ceil(h*s);
  const c=im.getContext("2d")!;
  c.scale(im.width/w,im.height/h);c.translate(w/2,-top);
  c.imageSmoothingQuality="high";
  return [im,c];
}
// Keep taps, badges and signs out of the cabin artwork. The indicator, car
// lights, doors and figure need independent clocks during a ride.
function liftCabin(w:number,s:number){
  const [im,c]=liftCanvas(w,900,s,0);
  const {r,g,o,p,l,k,b,rail,bar}=liftTools(c);
  const side=w*.5;
  r(-side,0,w,900,g(0,0,0,900,"#1b0e18","#54201f","#28111b","#0c0c16"));
  // Deep wood side walls in perspective. Repeated upright ribs grow towards
  // the viewer, while the handrail and the ceiling approach the vanishing point.
  for(const sign of [-1,1]){
    c.save();c.scale(sign,1);
    r(256,0,side,900,g(285,0,Math.max(360,side-285),0,"#180f18","#54261c","#341426","#160e1c"));
    for(let x=310;x<side+300;){
      const d=68+(x-300)*.19;
      r(x,0,d,866,g(x,0,d,0,"#180c12","#3d1716","#59251d","#421c17","#250e0f"));
      for(let i=0;i<7;i++)r(x+8+d*.125*i,0,.9,866,i%2?"#120b1640":"#eb7c3b14");
      bar(x-4,0,8,836);r(x+6,0,1,830,"#e89d48");r(x+d-9,0,1.4,850,"#bc6432");
      x+=d;
    }
    for(const [y,a,h,ink] of [[62,-.35,20,"#28111b"],[72,-.35,4,"#edac59"],[87,-.37,3,"#be6339"],
      [545,.21,5,"#b26e35"],[564,.22,12,"#49201a"],[578,.22,5,"#dfa144"],[621,.29,5,"#ffcb78"]] as const){
      l(ink,h,295,y,side,y+(side-295)*a);
    }
    // Carved central panel and brass guard rail.
    r(307,73,211,525,g(305,0,220,0,"#130d17","#24262c","#1c2129","#13141e","#13101a"));
    for(const dx of [0,7,13])l(dx===7?"#5f351d":"#ca8036",dx===0?4:1,315+dx,616,315+dx,76+dx,507-dx,21+dx,507-dx,675);
    for(const x of [337,486]){
      r(x,91,2,505,"#68432c");
      for(const y of [117,519])k(x,y,6,19,g(x-6,0,12,0,...liftGold));
    }
    const m=412;
    const bronze=g(m-67,0,134,0,...liftGold);
    for(const y of [131,477]){k(m,y,55,44,bronze);k(m,y,51,41,"#19151b");}
    r(349,134,126,343,bronze);r(354,138,116,335,g(354,0,116,0,"#452519","#130e16","#542616"));
    bar(360,150,6,305);bar(458,150,6,305);
    if(sign===1){
      r(366,159,92,288,g(366,135,91,320,"#130f16","#34202a","#1b1723"));
      for(const x of [372,452])for(const y of [167,439]){
        o(x,y,3,3,bronze);l("#291610",1,x-2,y-2,x+2,y+2);
      }
      for(let i=0;i<3;i++){
        const y=388-84*i;
        o(m,y,36,36,g(m,y-36,0,72,"#13060c","#512a1a","#e7a653"));
        o(m,y,31,31,g(m,y-31,0,62,...liftGold));
        o(m,y,27,27,"#100d1c");
      }
    }else{
      // Ribbed opal glass with pierced brass crown and foot.
      r(367,164,90,265,g(367,0,90,0,"#b96329","#ffe39e","#fffce3","#ffe79b","#c16621"));
      for(let i=-3;i<=3;i++)r(m+i*12,164,1.6,265,"#a85a2357");
      for(const flip of [-1,1]){
        c.save();c.translate(m,flip===1?161:430);c.scale(1,flip);
        for(let i=-3;i<=3;i++)p(g(0,0,0,52,...liftBrass),i*13-9,0,i*13+9,0,i*14,59-Math.abs(i)*10);
        rail(-49,0,98,8);rail(-49,12,98,3);
        c.restore();
      }
      b(m,292,135,222,"#ffe59966");
    }
    // Distant repeats of the Deco light fixtures.
    for(let x=612;x<side+54;x+=236){
      k(x,300,78,263,g(x-74,0,148,0,...liftBrass));k(x,300,68,245,"#0a111d");
      bar(x-42,138,84,320);r(x-31,147,62,300,g(x-31,0,62,0,"#b15c29","#fff7b4","#c9792d"));
      for(let i=-1;i<=1;i++)r(x+i*17,147,3,300,"#713616");
      rail(x-54,133,108,12);rail(x-52,447,104,12);b(x,285,173,290,"#f19e423b");
    }
    const end=side+8, dy=(end-302)*.15;
    for(const [off,color,width] of [[11,"#100918c6",22],[3,"#59210f",17],[0,"#bd793a",13],[-3,"#ffda83",5],[-6,"#fefdc7",1.5]] as const){
      l(color,width,302,571+off,end,571+dy+off);
    }
    for(let x=341;x<end;x+=164)bar(x,572+(x-302)*.15,14,22);
    c.restore();
  }
  // Inlaid stone floor and central sunburst medallion.
  p(g(0,658,0,242,"#180f1a","#392329","#1e1923","#0a0d1c"),-301,659,301,659,1110,900,-1110,900);
  for(const sign of [-1,1]){
    c.save();c.scale(sign,1);
    for(let i=0;i<9;i++)l(i===7?"#fbbe62":"#915f394e",i===7?2:1,43*i,662,i*138,900);
    for(const [y,h] of [[645,10],[655,3],[665,3]] as const)l("#a46031",h,301,y,1122,y+243);
    b(429,715,183,62,"#ffa33932");
    c.restore();
  }
  for(const y of [690,738,821])l("#fae2a334",1,-side,y,side,y);
  o(0,817,378,101,"#160b0e");o(0,817,372,99,g(-373,0,746,0,...liftGold));
  o(0,817,364,96,"#120f1c");o(0,817,341,89,"#ae6836");o(0,817,336,87,"#261829");
  c.save();c.translate(0,817);c.scale(1,.26);
  for(let j=0;j<64;j++){
    c.rotate(Math.PI/32);
    p(j%2?"#86502e":"#df9d51",0,330,-15,284,0,173,15,284);
    if(j%2===0)k(0,352,8,8,"#e2944d");
  }
  o(0,0,214,214,"#d08b45");o(0,0,209,209,"#130e1c");
  c.restore();
  // Deep stepped doorframe with reveal faces and twin threshold channels.
  r(-302,14,604,647,"#281219");r(-287,21,574,625,"#0e0a11");
  for(const sign of [-1,1]){
    c.save();c.scale(sign,1);
    bar(277,34,25,630);bar(267,97,9,559);
    p(g(248,0,24,0,...liftBrass),249,128,268,110,268,658,249,647);
    l("#f8c269",2,251,128,251,647);
    bar(256,129,3,522);
    c.restore();
  }
  rail(-304,11,608,17);
  rail(-277,108,554,13);
  rail(-266,121,532,9);
  p(g(0,644,0,22,...liftGold),-251,644,251,644,303,665,-303,665);
  for(const y of [647,653,660]){const a=255+(y-647)*2.89;l("#3c1c16",2,-a,y,a,y);}
  r(-302,25,604,82,g(0,22,0,83,"#3f1e1a","#9a5225","#35131d"));
  for(const sideSign of [-1,1]){
    c.save();c.scale(sideSign,1);
    for(let i=0;i<5;i++)p(i%2?"#9e5c29":"#d69941",104,68,300,30+i*16,300,37+i*16);
    c.restore();
  }
  const plaque=(a:number,y:number,h:number,ink:LiftInk)=>p(ink,-a+28,y,a-28,y,a,y+h/2,a-28,y+h,-a+28,y+h,-a,y+h/2);
  plaque(235,20,96,"#190d16");plaque(232,23,90,g(-232,0,464,0,...liftGold));plaque(226,27,82,"#100e19");
  plaque(221,31,74,"#75391d");plaque(219,33,70,"#0e101a");
  return im;
}
function liftDoors(s:number){
  const [im,c]=liftCanvas(500,516,s,129);
  const {r,g,o,p,l,k,b,rail,bar}=liftTools(c);
  for(const side of [-1,1]){
    c.save();c.scale(side,1);
    r(0,129,250,516,g(0,0,250,0,"#44221a","#bf7833","#de9d57","#b78146","#e9aa56","#7b401c","#532719"));
    const sheen=g(0,136,22,510,"#3b190b7f","#fff49f25","#ffdc8505","#1c0c1170");
    r(0,129,250,516,sheen);
    // Brushed bronze highlights.
    for(let i=0;i<260;i++)r(i,129,.48,516,i%3?"#ffde991a":"#2f150e35");
    bar(2,129,6,516);bar(226,129,12,516);
    r(17,147,197,475,g(0,147,0,475,"#34161a","#f0c064","#603617","#ffdb80"));
    r(20,150,191,469,g(20,0,191,0,"#261522","#39312e","#242129","#443127","#1f1721"));
    for(let j=0;j<4;j++){
      const x=27+j*7;
      l(j===0?"#e6a859":"#825932",j?1.5:3,x,607,x,157+j*16,202-j*7,190+j*12,202-j*7,607);
    }
    for(const j of [0,1,2]){
      const y=588-j*11;
      l("#d6944c",2,42,y,116,y-55,191,y);
    }
    for(let j=0;j<9;j++){
      const a=(j-4)*.302;
      const radius=j%2===0?171:141;
      const dx=radius*Math.sin(a),dy=radius*Math.cos(a);
      p(g(0,195,0,178,"#fadc81","#a46029","#6b3f21"),0,335,dx-8,335-dy,dx+7,335-dy,3,335);
      l("#ffe499",1,0,335,dx-8,335-dy);
    }
    for(let i=0;i<2;i++){const d=152+i*12;
      c.beginPath();c.arc(0,335,d,-Math.PI/2,.65);
      c.strokeStyle=i===0?"#edb461":"#8f5629";c.lineWidth=i?1:5;c.stroke();
    }
    for(const y of [177,602])k(115,y,22,15,g(94,y,42,0,...liftGold));
    for(let i=0;i<3;i++)k(0,335,144-11*i,125-10*i,i===1?"#271728":g(0,218,0,246,...liftGold));
    k(0,335,117,97,g(-126,0,265,0,"#120d1b","#102024","#201822"));
    o(0,335,57,57,g(0,278,0,114,...liftGold));o(0,335,52,52,"#140e1b");
    k(0,335,32,45,g(0,294,0,67,...liftGold));k(0,335,19,30,"#251823");k(0,335,13,20,"#ffe59c");
    b(0,335,52,63,"#ffac3c50");
    rail(0,625,249,13);r(0,129,2.8,516,"#0c070f");r(3,129,1.3,516,"#fffac5");
    c.restore();
  }
  return im;
}
function liftHall(s:number,art:LiftImages,index:number){
  const [im,c]=liftCanvas(500,516,s,129);
  const {r,g,o,p,l,k,b,rail,bar}=liftTools(c);
  const pal=liftColors[index]??liftColors[0];
  r(-250,129,500,516,g(0,129,0,275,"#131629","#243764","#947799","#301c2b"));
  let seed=427;
  const rand=()=>((seed=Math.imul(seed,1664525)+1013904223|0)>>>0)/4294967296;
  for(let i=0;i<170;i++)r(rand()*500-250,129+rand()*123,1.4,1.4,"#fff9df6f");
  b(53,182,97,95,"#fff8e351");o(53,182,15,15,"#fff1d5");
  for(let i=0;i<2;i++){
    for(let x=-250;x<250;){
      const w=18+rand()*45,top=202+rand()*85+46*i;
      r(x,top,w,388-top,i?"#1d1b30":"#302646");
      for(let j=x+4;j<x+w-3;j+=6)for(let y=top+4;y<380;y+=7)
        if(rand()>.57)r(j,y,3.5,3,rand()>.63?"#ffcf97":"#9eb5e7");
      x+=w;
    }
  }
  for(let x=-250;x<=250;x+=50)bar(x,129,4,255);
  rail(-250,199,500,4);
  r(-250,357,500,65,"#402019");rail(-250,357,500,9);rail(-250,404,500,7);
  for(let i=-5;i<6;i++)k(i*48,384,17,9,"#c6823a");
  r(-250,411,500,244,g(0,411,0,234,"#1a1525","#46323a","#131021"));
  for(let i=0;i<6;i++)l("#bb915761",1,-250,413+6*i*i,250,413+6*i*i);
  for(let i=-7;i<=7;i++)l("#bb915761",1,i*44,412,i*106,656);
  p("#d69a4c",-64,411,64,411,244,645,-244,645);
  p(g(0,411,0,240,pal[3],pal[1],pal[2],pal[1]),-60,411,60,411,237,645,-237,645);
  for(let i=0;i<5;i++){
    const y=420+22*i+7*i*i,dx=52+(y-420)*.64;
    k(0,y,dx,dx*.29,"#ffcd6f99");k(0,y,dx-7,dx*.29-3,pal[3]);k(0,y,dx-18,dx*.29-8,pal[1]);
  }
  for(const sign of [-1,1]){
    c.save();c.scale(sign,1);
    p(g(133,0,72,0,pal[3],pal[2],pal[3],pal[1],pal[3]),80,129,163,247,128,405,250,405,250,129);
    l("#c68946",4,79,129,162,247,127,405);rail(154,240,39,13);
    if(art.floor?.naturalWidth)c.drawImage(art.floor,721,5,101,390,176,122,73,293);
    b(213,255,96,105,"#fbb13c63");
    b(218,418,88,28,"#ef933253");
    const prop=index===2?"sofa":index===1?"palm":sign===1?"slots":"palm", im=art[prop];
    if(im?.naturalWidth){
      const ph=prop==="sofa"?132:180,pw=ph*im.naturalWidth/im.naturalHeight;
      b(206,472,142,28,"#040411ba");
      c.drawImage(im,202-pw/2,468-ph,pw,ph);
    }
    c.restore();
  }
  r(-250,129,500,516,g(0,129,0,516,"#06122d12","#130c2447","#1f091836","#180f27a4"));
  return im;
}
export function paintLift(g:LiftPen,w:number,h:number,from:number,to:number,progress:number,time:number,
  art:LiftImages,person:LiftRider):void {
  if(w<1||h<1)return;
  const W=Math.max(866,900*w/h), s=Math.min(1.5,2200/W,Math.max(.72,g.canvas.height/900));
  const key=Math.round(W*10)+"|"+Math.round(s*1000)+"|"+(art.floor?.naturalWidth??0);
  let cache=liftCache.get(art);
  if(!cache||cache.key!==key){
    cache={key,box:liftCabin(W,s),doors:liftDoors(s),halls:[]};
    liftCache.set(art,cache);
  }
  const a=Math.max(0,Math.min(1,progress));
  const door=1-liftEase(.174,.365,a)+liftEase(.635,.825,a);
  const arrival=a>=.5;
  const level=arrival?to:from;
  const sign=to<from?-1:1;
  const travel=liftEase(.362,.639,a);
  const indicator=Math.round(from+(to-from)*travel);
  const accent=(liftColors[indicator]??liftColors[0])[0];
  const shine=liftEase(.36,.42,a)*(1-liftEase(.59,.65,a));
  const bob=Math.sin(travel*Math.PI*2)*sign*3.2;
  const lens=1+.022*Math.sin(Math.PI*a);
  const {r,b,o,p,k}=liftTools(g);
  g.save();
  g.translate(w/2,h/2);g.scale(w/W*lens,h/900*lens);g.translate(0,-450+bob);
  g.drawImage(cache.box,-W/2,0,W,900);
  g.save();g.beginPath();g.rect(-250,129,500,516);g.clip();
  if(door>0){
    const hall=cache.halls[level]??=liftHall(s,art,level);
    g.drawImage(hall,-250,129,500,516);
    b(0,630,175*door,106,accent+"34");
  }
  if(door<1){
    const x=door*250, im=cache.doors;
    for(const side of [-1,1]){
      const src=side===1?im.width*.5:0;
      const dx=side===1?x:-x-250;
      g.drawImage(im,src,0,im.width*.5,im.height,dx,129,250,516);
      const cx=side*x;
      const grad=g.createLinearGradient(cx,0,cx-side*37,0);
      grad.addColorStop(0,"#12060ea6");grad.addColorStop(1,"#12060e00");
      if(door>0)r(cx,129,-side*Math.min(37,x),516,grad);
    }
    // Ceiling lights passing over the brushed metal.
    if(shine>0){
      const y=sign>0?100+612*travel:712-612*travel;
      b(0,y,339,64,"#fff2ad24");
      b(0,335,110,96,accent+"42");
    }
  }
  g.restore();
  for(const side of [-1,1]){
    const x=side*249;
    b(x,397,53,370,"#1308148b");
  }
  b(0,140,270,52,"#150a11a6");
  b(-412,299,173,254,"#ffc75c37");
  b(0,604,260,86,"#01051544");
  g.save(); g.globalAlpha*=.3+.7*door;
  b(0,697,314,97,accent+"28");
  g.restore();
  // Illuminated destination buttons and rolling enamel indicator.
  g.textAlign="center";g.textBaseline="middle";
  for(let j=0;j<3;j++){
    const y=388-84*j, on=j===to, ink=(liftColors[j]??liftColors[0])[0];
    if(on){
      b(412,y,67,64,ink+"60");
      o(412,y,26,26,ink);o(412,y,23,23,"#201622");
    }
    g.fillStyle=on?ink:"#b49a72";
    g.save(); g.translate(412,y+1); g.scale(Math.min(1.5,W*h/(900*w)),1);
    g.font="700 27px Georgia,serif";g.fillText(String(j+1),0,0);
    g.restore();
  }
  const wide=W*h/(900*w);
  const name=liftName[indicator]??"FLOOR "+String(indicator+1);
  const num=String(indicator+1).padStart(2,"0");
  g.save();g.translate(0,68);
  if(wide>1.42){
    g.scale(wide,1);
    g.fillStyle="#fff4cf";g.font="700 32px Georgia,serif";
    g.fillText(num,0,-12);
    g.fillStyle=accent;g.font="700 15px Georgia,serif";
    g.fillText(name,0,17,266/wide);
  } else {
    g.scale(1,1/wide);
    g.fillStyle="#fff4cf";g.font="700 40px Georgia,serif";
    g.fillText(num,-119,1);
    r(-69,-20,1.8,40,"#c18d53");
    g.fillStyle=accent;g.font="bold 21px Georgia,serif";
    g.fillText(name,46,1,205);
  }
  g.restore();
  if(a<.69){
    for(let i=0;i<2;i++){
      const x=174,y=68+sign*(7-i*14);
      const alpha=.56+.44*Math.sin(6*time-i*1.25);
      g.save();g.globalAlpha*=alpha;
      p(accent,x-10,y+sign*4,x,y-sign*4,x+10,y+sign*4,x+10,y+sign*10,x,y+sign*2,x-10,y+sign*10);
      g.restore();
    }
  }else{
    k(174,68,10,14,accent);b(174,68,37,35,accent+"55");
  }
  // Walk down the runner, plant both feet during acceleration, pivot to look
  // out through the doors, then take the reverse path into the destination.
  const walkIn=liftEase(-.036,.258,a), walkOut=liftEase(.762,1.034,a);
  const depth=walkIn-walkOut;
  const y=485+depth*315, height=239+depth*161;
  const walking=(a<.24||a>.774);
  const turn=Math.round(4*liftEase(.492,.709,a));
  const phase=(.25+walkIn*2.5+walkOut*2.5)%1;
  g.save();g.translate(0,y);g.scale(wide,1);
  // At narrow aspect ratios keep the rider's original width and foot pivot.
  b(0,5,height*.34,height*.073,"#050314c8");
  b(0,4,height*.22,height*.039,"#050314e3");
  person(g,0,0,turn,walking,phase,height);
  g.restore();
  const shade=g.createLinearGradient(0,0,0,900);
  shade.addColorStop(0,"#08061138");shade.addColorStop(.15,"#08061100");
  shade.addColorStop(.82,"#08061100");shade.addColorStop(1,"#08061169");
  r(-W/2,0,W,900,shade);
  g.restore();
}
