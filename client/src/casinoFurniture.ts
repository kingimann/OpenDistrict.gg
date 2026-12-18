// Double pedestals and seats use the room's 2:1 projection. A cached body
// contains the rails and felt. The rotor and ball have separate bearings.
type CasinoPiece = { image: HTMLCanvasElement; x: number; y: number; textureMask: number };
const casinoBodyCache = new WeakMap<Record<string, HTMLImageElement>, Map<string,CasinoPiece>>();
const casinoFloorAxis = Math.SQRT1_2, casinoZ = Math.sqrt(3)/2;
const casinoWheelX = (554-1200)*330/2320;
type CasinoInk = string|CanvasGradient;

function makeCasinoPiece(kind: string, art: Record<string,HTMLImageElement>, textureMask:number): CasinoPiece {
  const chair=kind==="stool", drinks=kind==="drinks", bj=kind==="blackjack";
  const w=chair?54:drinks?84:366, h=chair?64:drinks?90:240, x=w/2, y=chair?48:drinks?74:158;
  const image=document.createElement("canvas"), k=3;
  image.width=w*k; image.height=h*k;
  const c=image.getContext("2d")!;
  c.setTransform(k,0,0,k,k*x,k*y);
  c.imageSmoothingQuality="high";
  c.lineJoin="round";
  const S=casinoFloorAxis, Z=casinoZ;
  const gradient=(x1:number,y1:number,x2:number,y2:number,...colors:string[])=>{
    const m=c.createLinearGradient(x1,y1,x2,y2);
    colors.forEach((v,i)=>m.addColorStop(i/(colors.length-1),v));
    return m;
  };
  const plane=(z:number)=>c.transform(S,S/2,-S,S/2,0,-z*Z);
  const polished=["#633112","#c67b28","#fff2b5","#f0ad47","#b46b29","#573014","#764116","#d89434","#61300f"];
  const wood=["#501e19","#9a4629","#693126","#492420","#3d191a","#25121a","#471b17"];
  function disk(px:number,py:number,r:number,fill:CasinoInk,stroke?:CasinoInk,line=1) {
    c.fillStyle=fill;c.beginPath();c.ellipse(px,py,r,r*.5,0,0,Math.PI*2);c.fill();
    if(stroke){c.strokeStyle=stroke;c.lineWidth=line;c.stroke()}
  }
  // Only the near half of a cylinder is visible below the top face.
  function barrel(px:number,py:number,r:number,bottom:number,top:number,colors:string[],cap:string){
    const lo=py-Z*bottom, hi=py-Z*top;
    c.fillStyle=gradient(px-r,0,px+r,0,...colors);
    c.beginPath();c.ellipse(px,lo,r,r/2,0,0,Math.PI);
    c.ellipse(px,hi,r,r/2,0,Math.PI,0,true);c.closePath();c.fill();
    disk(px,hi,r,cap);
  }
  function plinth(px:number,py:number){
    const band=(r:number,z0:number,z1:number,palette:string[],cap:string)=>barrel(px,py,r,z0,z1,palette,cap);
    band(35.8,0,4,["#2d1b1c","#513127","#190e18"],"#492423");
    band(35.4,3.8,6.4,polished,"#a96930");
    band(33.8,6.1,9.3,wood,"#4d2420");
    band(31.9,9,10.3,polished,"#4e291f");
    band(28.5,10,14,polished,"#47211d");
    band(27.1,13.8,15.9,polished,"#311316");
    band(26.2,15.6,54,wood,"#3f1e1e");
    for(let j=0;j<18;j++) {
      const a=(j+.5)*Math.PI/18, sx=px+26*Math.cos(a), sy=py+13*Math.sin(a);
      c.fillStyle="#230e17cb";c.fillRect(sx-.9,sy-54*Z,Math.max(.35,2.5*Math.sin(a)),38.4*Z);
      c.fillStyle="#ffc2697f";c.fillRect(sx-.95,sy-52*Z,.84,36*Z);
    }
    // Shade the uprights below the overhang without occluding the base rings.
    const shade=gradient(0,py-40*Z,0,py-3*Z,"#0e0514cf","#1e0d1800");
    c.fillStyle=shade;c.fillRect(px-26,py-43*Z,52,40*Z);
    band(27.5,44,45.6,polished,"#35171d");
    band(30,45.4,50,wood,"#32171c");
    band(32,49,51,polished,"#613423");
  }
  if(drinks) {
    const band=(r:number,z0:number,z1:number,palette:string[],cap:string)=>barrel(0,0,r,z0,z1,palette,cap);
    band(19.6,0,2.6,wood,"#593625");
    band(19.3,2.2,4.8,polished,"#c48336");
    band(17.1,4.1,5.4,polished,"#e7a04a");
    band(14,5.2,6.5,polished,"#9f5923");
    band(11.2,6.2,7.9,polished,"#855527");
    band(8.7,7.5,10.6,polished,"#a97832");
    band(6.4,10,33,polished,"#bb7e2a");
    band(8.1,31,34,polished,"#7c401e");
    band(12.2,33.8,37.9,wood,"#583720");
    band(16,37.4,40,polished,"#623f2c");
    band(36.6,39.7,40.7,polished,"#1c444850");
    const Y=-45*Z;
    c.fillStyle=gradient(-37,0,37,0,"#799585","#e9ffdf","#8ca6a5","#416e68","#22434a","#86ab9e");
    c.beginPath();c.ellipse(0,Y+4,37,18.5,0,0,Math.PI);
    c.ellipse(0,Y,37,18.5,0,Math.PI,0,true);c.fill();
    disk(0,Y,37,gradient(-35,Y-5,28,Y+5,"#235356cd","#4d928fc8","#254952e2","#1b3335df"),"#fcd277",.86);
    disk(0,Y,35.4,"#16152033","#99fff699",.53);
    c.save();c.clip();
    c.fillStyle=gradient(-26,Y-12,27,Y+9,"#fefbad05","#fefbad46","#d4ead402","#f4fcf22e","#f4fcf205");
    c.fillRect(-37,Y-19,74,38);
    const tex=art.drinks;
    const glass=(reflection:boolean)=>{
      c.save();c.translate(-37,Y-3.9);c.scale(74/450,(reflection?-1:1)*74/450);c.translate(0,-165);
      // Clip out the original marble stand, preserving the two garnished drinks.
      c.beginPath();c.moveTo(84,2);c.lineTo(202,2);c.lineTo(203,80);c.lineTo(176,89);
      c.lineTo(155,116);c.lineTo(156,151);c.quadraticCurveTo(198,169,156,177);
      c.quadraticCurveTo(93,172,145,152);c.lineTo(145,115);c.lineTo(126,93);c.lineTo(84,80);c.closePath();
      c.moveTo(231,-1);c.lineTo(360,-1);c.lineTo(349,87);c.lineTo(317,93);c.lineTo(317,118);
      c.quadraticCurveTo(315,135,292,146);c.lineTo(292,157);c.quadraticCurveTo(345,180,281,180);
      c.quadraticCurveTo(236,171,284,157);c.lineTo(284,145);c.quadraticCurveTo(252,132,260,97);
      c.lineTo(258,81);c.lineTo(232,76);c.closePath();
      c.clip();
      if(reflection)c.globalAlpha=.26;
      c.drawImage(tex!,0,0,450,460);
      c.restore();
    };
    if(tex?.naturalWidth)glass(true);
    c.restore();
    disk(-11.5,Y-3,5.2,"#14242e9d");disk(11.8,Y-2.7,5.2,"#14242e80");
    if(tex?.naturalWidth)glass(false);
    return {image,x,y,textureMask};
  }
  if(chair) {
    const band=(r:number,z0:number,z1:number,palette:string[],cap:string)=>barrel(0,0,r,z0,z1,palette,cap);
    band(15,0,1.7,wood,"#563126");
    band(14.8,1.5,3.6,polished,"#bb7035");
    band(12.2,3.1,4.5,polished,"#64371a");
    band(10,4.1,6,polished,"#99542a");
    band(7.3,5.6,9.2,polished,"#a07540");
    band(5.3,9,30,polished,"#d29341");
    c.save();plane(14.8);
    for(const a of [Math.PI/5,Math.PI/5+2.094,Math.PI/5+4.188]){
      c.strokeStyle="#b46d2f";c.lineWidth=2;c.beginPath();c.moveTo(3*Math.cos(a),3*Math.sin(a));
      c.lineTo(15*Math.cos(a),15*Math.sin(a));c.stroke();
    }
    c.restore();
    for(const [off,col,r] of [[1.4,"#462116",2],[.6,"#bb7936",2],[.2,"#ffe4a0",.78]] as const){
      c.beginPath();c.ellipse(0,off-14.8*Z,15.2,7.6,0,0,Math.PI*2);
      c.strokeStyle=col;c.lineWidth=r;c.stroke();
    }
    band(7,25,29.2,polished,"#452313");
    band(13,28,30.3,wood,"#55271e");
    band(19.4,29.7,32.2,polished,"#93511c");
    band(20.5,32.1,34,["#551b17","#ad6930","#5b3018"],"#702925");
    band(21.3,33.6,40,["#7f1e25","#bf343a","#901a27","#611426","#3b101b"],"#95121e");
    for(let i=1;i<10;i++){
      const a=i*Math.PI/10;
      c.fillStyle="#efb068";c.beginPath();c.arc(Math.cos(a)*20.9,Math.sin(a)*10.55-31.7,.69,0,Math.PI*2);c.fill();
    }
    const velvet=c.createRadialGradient(-6,-38,0,-2,-35,23);
    velvet.addColorStop(0,"#e4444b");velvet.addColorStop(.59,"#c62535");velvet.addColorStop(1,"#7b1426");
    disk(0,-40.2*Z,21.25,velvet,"#f5844b",.85);
    c.setLineDash([1.65,1.35]);disk(0,-40.6*Z,18.6,"#0000","#f9c374",.59);
    return {image,x,y,textureMask};
  }

  const leg=bj?83:95;
  for(const pos of [-leg,leg]) plinth(pos*S,pos*S/2);
  const hw=bj?151:165, hd=bj?70:74;
  const outline:Array<[number,number]>=[];
  function arc(cx:number,cy:number,rx:number,ry:number,from:number,to:number,n=20){
    for(let j=0;j<=n;j++){
      const a=(from+(to-from)*j/n)*Math.PI;
      outline.push([cx+Math.cos(a)*rx,cy+Math.sin(a)*ry]);
    }
  }
  if(bj) {
    arc(-126,-54,25,16,1,1.5);
    for(let x0=-60;x0<=60;x0+=5)outline.push([x0,-70+3.3*Math.exp(-x0*x0/1100)]);
    arc(126,-54,25,16,1.5,2);
    arc(0,-27.3,151,97.3,0,1,96);
  }else{
    arc(-137,-46,28,28,1,1.5);arc(137,-46,28,28,1.5,2);
    arc(137,46,28,28,0,.5);arc(-137,46,28,28,.5,1);
  }
  const screen=outline.map(([a,b])=>[(a-b)*S,(a+b)*S/2] as const);
  const extreme=(dir:number)=>screen.reduce((idx,p,i)=>p[0]*dir>screen[idx]![0]*dir?i:idx,0);
  const right=extreme(1),left=extreme(-1), visible=screen.slice(right,left+1);
  const apron=gradient(screen[left]![0],0,screen[right]![0],0,
    "#492020","#a24f32","#763024","#632221","#2a1118","#451718","#230f17");
  const brass=gradient(screen[left]![0],0,screen[right]![0],0,
    "#985120","#f9c571","#ffde93","#d79745","#955220","#734422","#ba7b2f","#83471f");
  const leather=gradient(screen[left]![0],0,screen[right]![0],0,
    "#2f3947","#526371","#38445a","#1c2531","#111621","#151923","#202939");
  function edge(z0:number,z1:number,scale0:number,scale1:number,paint:CasinoInk){
    c.beginPath();
    for(const [x0,y0] of visible)c.lineTo(x0*scale0,y0*scale0-z0*Z);
    for(let i=visible.length-1;i>=0;i--){const [x0,y0]=visible[i]!;c.lineTo(x0*scale1,y0*scale1-z1*Z)}
    c.closePath();c.fillStyle=paint;c.fill();
  }
  function surface(z:number,scale:number,color:CasinoInk){
    c.beginPath();
    for(const [x0,y0] of screen)c.lineTo(x0*scale,y0*scale-z*Z);
    c.closePath();c.fillStyle=color;c.fill();
  }
  // Step the padded rail out from the apron. Each bevel has a different
  // support radius so the gold profile catches light from the left.
  surface(46,.93,"#281518");
  edge(46,50,.929,.95,"#33171b");
  edge(48.8,61,.95,.95,apron);
  edge(49,50.6,.95,.951,brass);
  edge(59.8,63,.95,.986,"#29131a");
  edge(61,63.3,.976,.989,brass);
  edge(63,66,.986,1,"#100f1a");
  edge(65,73.3,1,.998,leather);
  edge(65.2,66.4,1,1,brass);
  surface(73,.999,"#24303b");
  c.save();plane(73);
  const tex=bj?art.bjTop:art.rlTop, ready=!!tex?.naturalWidth;
  if(ready) {
    if(bj) c.drawImage(tex!,39,56,1322,951,-hw,-hd,hw*2,hd*2);
    else c.drawImage(tex!,40,40,2320,1040,-hw,-hd,hw*2,hd*2);
  }else{
    c.save();c.scale(.944,.89);c.beginPath();
    for(const [a,b] of outline)c.lineTo(a,b);
    c.closePath();c.fillStyle="#056448";c.fill();c.strokeStyle="#dcb665";c.lineWidth=1;c.stroke();c.restore();
  }
  c.beginPath();for(const [a,b] of outline)c.lineTo(a,b);c.closePath();
  c.strokeStyle=bj?"#8ca0ab":"#e9b858";c.lineWidth=1.15;c.stroke();
  c.clip();
  c.fillStyle=gradient(-hw,3,hw,3,"#ffffdb23","#ffffff02","#0806202b");c.fillRect(-hw,-hd,2*hw,2*hd);
  c.restore();

  function chips(a:number,b:number,n:number,pigment:string){
    const u=(a-b)*S,v=(a+b)*S/2;
    disk(u+2,v-73*Z+1,5.8,"#0e10187e");
    for(let j=0;j<n;j++){
      const z=73.3+j*1.54;
      barrel(u,v,4.35,z,z+1.36,[pigment,pigment,"#ffffff",pigment,pigment,"#fff5d9",pigment,"#291924"],pigment);
    }
    disk(u,v-Z*(73.1+n*1.54),3,"#f5edd9",pigment,.9);
  }
  if(bj) {
    c.save();plane(73.3);
    if(art.bets?.naturalWidth) c.drawImage(art.bets,-117,-16,234,79);
    const shoe=gradient(70,-49,112,-19,"#0b0911","#172634","#0b111b");
    c.translate(90,-34);c.rotate(.21);
    c.fillStyle=shoe;c.fillRect(-14,-15,28,32);
    c.fillStyle="#fff1de";c.fillRect(-11,-15,22,28);c.fillStyle="#242c48";c.fillRect(-11,-17,22,28);
    c.strokeStyle="#bd9e56";c.lineWidth=.8;c.strokeRect(-9,-15,18,24);
    c.beginPath();c.moveTo(0,-13);c.lineTo(8,-3);c.lineTo(0,7);c.lineTo(-8,-3);c.closePath();c.stroke();
    c.restore();
    chips(-45,-40,4,"#db323f");chips(-54,-44,7,"#eab43e");chips(44,-41,3,"#eab43e");
  }else{
    chips(9,24,3,"#d84a4d");chips(82,2,1,"#1e998d");chips(126,-17,3,"#e8ae2c");
    chips(30,-27,2,"#d13c4a");chips(50,43,4,"#273559");
    const u=casinoWheelX*S,v=casinoWheelX*S/2;
    disk(u+3,v-73*Z+2,63.5,"#09111187");
    barrel(u,v,61.9,73.1,78.3,wood,"#321716");
    barrel(u,v,62.5,78.2,80,polished,"#2e181b");
    c.save();plane(80);c.translate(casinoWheelX,0);
    if(art.bowl?.naturalWidth)c.drawImage(art.bowl,-63.6,-63.6,127.2,127.2);
    c.restore();
  }
  return {image,x,y,textureMask};
}

export function paintTable(g:CanvasRenderingContext2D,kind:string,art:Record<string,HTMLImageElement>,clock:number):void {
  if(kind!=="blackjack"&&kind!=="roulette"&&kind!=="stool"&&kind!=="drinks")return;
  let cache=casinoBodyCache.get(art);
  if(!cache)casinoBodyCache.set(art,cache=new Map());
  let body=cache.get(kind);
  // The felt, the wheel bowl and the cards can arrive on different frames.
  const bj=kind==="blackjack", textureMask=kind==="stool"?0:kind==="drinks"?(art.drinks?.naturalWidth?1:0):
    ((bj?art.bjTop:art.rlTop)?.naturalWidth?1:0)+((bj?art.bets:art.bowl)?.naturalWidth?2:0);
  if(!body||body.textureMask!==textureMask){
    body=makeCasinoPiece(kind,art,textureMask);cache.set(kind,body);
  }
  g.drawImage(body.image,-body.x,-body.y,body.image.width/3,body.image.height/3);
  if(kind!=="roulette")return;
  const S=casinoFloorAxis;
  g.save();
  g.translate(casinoWheelX*S,casinoWheelX*S/2-casinoZ*79);
  g.save();g.transform(S,S/2,-S,S/2,0,0);
  g.rotate(-clock*1.16);
  if(art.rotor?.naturalWidth)drawSpun(g,art.rotor,63);
  g.restore();
  const a=clock*2.61;
  const x=49*Math.cos(a), y=24.5*Math.sin(a);
  g.fillStyle="#210d1ab0";g.beginPath();g.ellipse(x+1,y+1,3,1.7,0,0,Math.PI*2);g.fill();
  g.fillStyle="#fff3d7";g.beginPath();g.arc(x,y-1,2.25,0,Math.PI*2);g.fill();
  g.fillStyle="#ca7c31";g.fillRect(-3,-8,6,8);g.fillStyle="#ffdd76";g.fillRect(-2.4,-8,1.6,7);
  g.translate(0,-7);g.transform(S,S/2,-S,S/2,0,0);g.rotate(-clock*1.16);
  if(art.spindle?.naturalWidth)drawSpun(g,art.spindle,62);
  g.restore();
}
// The wheel's rotor and spindle turn every frame: drawn from their 768 px pictures, each frame resampled them from
// 768 px to about 100 (owner: "i lag a lot in it"). Now from a copy made once at about the size they are shown on the
// canvas, turned like the picture was. While the zoom moves the copy it has is drawn (scaled a little for a moment); a
// copy at the new size is made once the size has held for a moment, not on every step of a zoom.
const spunCache=new WeakMap<HTMLImageElement,{q:number;cv:HTMLCanvasElement;want:number;since:number}>();
const SPUN_SETTLE_MS=180;
function spunCopy(im:HTMLImageElement,q:number):HTMLCanvasElement|null{
  const side=Math.min(im.naturalWidth,Math.ceil(Math.pow(1.04,q)));
  const cv=document.createElement("canvas");cv.width=cv.height=side;
  const c=cv.getContext("2d");
  if(!c)return null;
  c.imageSmoothingQuality="high";
  // (halved in steps from the full picture: a single big step down drops detail)
  let src:CanvasImageSource=im, sw=im.naturalWidth;
  while(sw/2>side*1.5){const h=Math.ceil(sw/2),t=document.createElement("canvas");t.width=t.height=h;const tc=t.getContext("2d")!;tc.imageSmoothingQuality="high";tc.drawImage(src,0,0,h,h);src=t;sw=h;}
  c.drawImage(src,0,0,side,side);
  return cv;
}
function drawSpun(g:CanvasRenderingContext2D,im:HTMLImageElement,r:number):void{
  // (its largest stretch on the canvas: the same whichever way it has turned)
  const m=g.getTransform(), T=m.a*m.a+m.b*m.b+m.c*m.c+m.d*m.d, D=m.a*m.d-m.b*m.c;
  const px=2*r*Math.sqrt((T+Math.sqrt(Math.max(0,T*T-4*D*D)))/2);
  // (a few per cent steps, never below the shown size: drawn a little smaller, as sharp as before)
  const q=Math.ceil(Math.log(Math.max(8,px))/Math.log(1.04)), now=performance.now();
  let e=spunCache.get(im);
  if(!e){
    const cv=spunCopy(im,q);
    if(!cv){g.drawImage(im,-r,-r,2*r,2*r);return;}
    e={q,cv,want:q,since:now};spunCache.set(im,e);
  }else if(e.q!==q){
    if(e.want!==q){e.want=q;e.since=now;}
    else if(now-e.since>=SPUN_SETTLE_MS){const cv=spunCopy(im,q);if(cv){e.cv=cv;e.q=q;}}
  }else e.want=q;
  g.drawImage(e.cv,-r,-r,2*r,2*r);
}
