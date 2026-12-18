/* Direction-specific bag shapes. Torso coordinates run from -114 (neck) to 0 (waist).
   Draw these onto the character's transparent canvas before compositing the head. */
globalThis.drawBag = function drawBag(g, angle, look, anchor) {
  const type = look.bag|0;
  if(type<1 || type>8 || angle<0 || angle>4) return;
  const defaults = [null,'#447495','#718054','#a9683b','#485264','#565c45','#338b83','#985045','#466675'];
  const tint = globalThis.Wardrobe.colors.bagColor[look.bagColor||0];
  const base = tint && tint[1] || defaults[type];
  const scale = Math.max(.79,Math.min(1.13,anchor.width / [90,80,67,80,90][angle]));
  g.save();
  g.transform(scale,0,(anchor.x-anchor.neckX)/114,(anchor.y-anchor.neckY)/114,anchor.x,anchor.y);
  g.lineCap='round';
  g.lineJoin='round';
  function shade(color,f) {
    const n = parseInt(color.slice(1),16);
    return 'rgb('+[16,8,0].map(function(i){
      const p = n>>i & 255;
      return Math.round(f < 0 ? p * (1+f) : p + (255-p)*f);
    }).join(',')+')';
  }
  
  // Harness, side pouch and back all use a single set of materials.
  const detail=look.bagTrim|0;
  const [trim,web,silver,thread]=[
    ['#323234','#454547','#c3c0ac',''],
    ['#4b2b21','#814626','#ffdc87','#db9f44'],
    ['#292b25','#414738','#cfc9b7','#ef7c3e'],
    ['#171f29','#373b40','#eeeadd','#f5dc48'],
    ['#213343','#364d72','#e0fbff','#86dfec']
  ][detail]||['#323234','#454547','#c3c0ac',''];
  const dark=shade(base,-.48);
  const shadow='rgba(22,16,19,.32)', shine='rgba(255,248,224,.35)';
  const accent=thread||['','#f3bc61','#dd9a49','#e2b16c','#e1b561','#928765','#f3ecda','#e2dac8','#7ed6be'][type];
  function textile(color,x,y,w,h,contrast) {
    const grad=g.createLinearGradient(x+w*.22,y,x+w*.48,y+h);
    const d=contrast||0;
    grad.addColorStop(0,shade(color,.18+d));
    grad.addColorStop(.17,shade(color,.04+d));
    grad.addColorStop(.52,shade(color,d));
    grad.addColorStop(.88,shade(color,d-.16));
    grad.addColorStop(1,shade(color,d-.33));
    return grad;
  }
  function stroke(d,w,col) {
    g.beginPath();g.moveTo(d[0],d[1]);
    for(let i=2;i<d.length;) {
      if(Array.isArray(d[i])){g.bezierCurveTo(...d[i++]);}
      else g.lineTo(d[i++],d[i++]);
    }
    g.strokeStyle=col;g.lineWidth=w;g.stroke();
  }
  function panel(x,y,w,h,r,fill,edge) {
    r=Math.min(w/2,h/2,r);
    const b=x+w,t=y+h;
    g.beginPath();g.moveTo(x+r,y);g.lineTo(b-r,y);
    g.arcTo(b,y,b,t,r);g.lineTo(b,t-r);g.arcTo(b,t,x,t,r);
    g.lineTo(x+r,t);g.arcTo(x,t,x,y,r);g.lineTo(x,y+r);g.arcTo(x,y,b,y,r);
    g.closePath();g.fillStyle=fill;g.fill();
    if(edge){g.lineWidth=1;g.strokeStyle=edge;g.stroke()}
  }
  function pad(x,y,w,h,r,d,color) {
    panel(x,y+2,w,h,r,shadow);
    panel(x,y,w,h,r,textile(color||base,x,y,w,h,d),shadow);
  }
  function tag(x,y,w=6,h=7) {
    panel(x-w/2,y-h/2,w,h,1.5,textile(accent,x,y-h/2,w,h,.04),shadow)
  }
  function pull(x,y,len=7) {
    panel(x-1.7,y,4,len,1.5,trim);
    panel(x-1,y,2.2,len-1,1,silver);
    panel(x-.5,y+2,1,len*.4,.5,trim);
  }
  function zipper(x,y,w) {
    stroke([x,y+1,x+w,y+1],3,shine);stroke([x,y,x+w,y],2.4,dark);
    pull(x+w*.72,y,6);
  }
  function band(d,w=10,color=base) {
    g.save();g.translate(.5,1.6);stroke(d,w+2,shadow);g.restore();
    stroke(d,w+1,shade(color,-.54));
    stroke(d,w,shade(color,-.18));
    stroke(d,w*.67,shade(color,-.04));
    if(detail){
      g.save();
      stroke(d,w*.65,web);
      if(detail===1){g.setLineDash([2,4]);stroke(d,1.2,silver)}
      if(detail===2){stroke(d,w*.24,thread)}
      if(detail===3){g.setLineDash([7,9]);stroke(d,w*.45,thread)}
      if(detail===4){stroke(d,w*.5,thread);stroke(d,w*.23,web)}
      g.restore();
    }else{g.save();g.setLineDash([1,3]);stroke(d,1,shine);g.restore()}
  }
  function clip(x,y,r=0) {
    g.save();g.translate(x,y);g.rotate(r);
    panel(-6,-4.5,12,10,2.2,trim,shadow);
    panel(-4.2,-2.5,8.4,5.5,1.3,shade(base,.06));
    stroke([-3.7,-4,3.7,-4],1.2,silver);
    stroke([-3,1,3,1],2,trim);g.restore();
  }

  // Pack front, local origin at the centre of the bag. Squash for a rear three-quarter view.
  const packSize=[[0,0],[66,82],[72,96],[],[],[74,83],[70,78],[],[50,85]][type];
  // Decoration is inset inside the rounded silhouette. Keep the central
  // medical patch visible, including when the pack rotates into profile.
  function trimBag(w,h,side=false){
    if(!detail)return;
    const X=w*(side?.28:type===6?.36:.30), Y=h*.32;
    if(detail===1){
      const lower=Y*.91;
      for(const s of [-1,1]){
        panel(X*s-3,-Y,6,2*Y,2,web,shadow);
        for(const u of [-1,1]){
          panel(X*s-4,lower*u-3,8,6,2,thread,trim);
          panel(X*s-3,lower*u-2,6,2,1,silver);
          panel(X*s-1,lower*u,2,1.7,.7,trim);
        }
      }
      g.save();g.setLineDash([2,3]);
      stroke([-X+5,lower,X-5,lower],1.3,silver);g.restore();
    }else if(detail===2){
      for(const s of [-1,1]){
        const x=X*s, y=Y*.22;
        panel(x-3,-Y-2,6,2*Y+4,2,web,shadow);
        panel(x-1.3,-Y-1,2.6,2*Y+2,1,thread);
        panel(x-4.5,y-4,9,9,1.5,trim,shadow);
        panel(x-3,y-2,6,3,1,silver);
        stroke([x-2,y+2,x+2,y+2],1.3,thread);
      }
    }else if(detail===3){
      const y=h*.24, a=w*.33;
      panel(-a-2,y-4,a*2+4,8,3,trim,shadow);
      for(let i=-2;i<=2;i++){
        const x=i*a*.39;
        stroke([x-a*.1,y-2.3,x+a*.05,y,x-a*.1,y+2.3],Math.min(2.7,a*.18),thread);
      }
    }else if(detail===4){
      const f=type===6 && !side;
      const l=f?Y*.73:-Y*.79, r=f?Y*.96:Y*.8;
      const N=f||h<56?1:3;
      for(let i=0;i<N;i++){
        const a=l+(r-l)*i/N,b=l+(r-l)*(i+1)/N;
        for(const s of [-1,1]){
          const line=[X*s,a,-X*s,b];
          stroke(line,4,trim);stroke(line,1.9,thread);
          panel(s*X-2,a-2,4,4,1.9,silver,trim);
          if(i===N-1)panel(s*X-2,b-2,4,4,1.9,silver,trim);
        }
      }
    }
  }
  function pack() {
    const W=packSize[0], H=packSize[1], x=-W/2,y=-H/2;
    const radius=type===5?9:type===6?13:20;
    stroke([-10,y+3,[-12,y-9,12,y-9,10,y+3]],4.8,dark);
    stroke([-7,y-4,7,y-4],1.2,shine);
    for (const s of [-1,1]) {
      if(type===2 || type===5 || type===6) {
        const sx=s<0?x-7:-x-3;
        pad(sx,3,10,29,4,-.15);panel(sx,7,10,5,1,dark)
      }
    }
    pad(x,y,W,H,radius,-.13);
    pad(x+2,y+1,W-4,H-5,radius,.02);
    if(type===1) {
      panel(x+5,y+6,W-10,H-14,17,textile(base,x,y,W,H,-.04),dark);
      stroke([x+7,y+21,[x+8,y+4,-x-13,y-1,-x-7,y+20]],1.6,shine);
      pull(-x-6,y+16,8);
      g.save();g.translate(0,-16);g.rotate(.7854);panel(-6,-6,12,12,2,accent,shadow);
      stroke([-3,0,3,0],1.4,dark);g.restore();
      pad(x+6,0,W-12,32,8,.08);zipper(x+10,7,W-20);
      panel(x+9,29,W-18,5,2,dark);
    } else if(type===2) {
      pad(x+6,y+4,W-12,39,10,.10);
      pad(x+8,-5,W-16,42,8,-.02);
      zipper(x+11,8,W-22);
      for(let s of [-1,1]) {
        panel(s*20-4,y+6,8,H-14,2,web);
        clip(s*20,-9);
      }
      pad(x-3,y-3,W+6,20,9,.01,'#8e7961');
      for(let s of [-1,1])panel(s*20-4,y-4,8,22,2,trim);
      tag(0,-19,12,6);
    } else if(type===5) {
      for(let k=0;k<4;k++){
        const Y=y+9+k*8;
        panel(x+5,Y,W-10,5,1,dark);
        for(let p=x+6;p<=-x-10;p+=11)panel(p,Y-.4,9,4,1,shade(base,.07));
      }
      pad(-15,y+6,30,14,2,-.27);tag(0,y+13,14,4);
      for(let s of [-1,1]){
        const X=(s<0?x+4:2);
        pad(X,2,W/2-6,33,4,-.03);
        pad(X,1,W/2-6,12,3,.05);panel(X+12,8,7,14,1,dark);
        clip(X+15,17)
      }
    } else if(type===6) {
      pad(x+4,y+4,W-8,H-10,10,.05);zipper(x+10,y+12,W-20);
      // Medical kit with a stitched pulse patch and reflective piping.
      panel(-21,-14,42,27,5,'#f4f0de',shadow);
      stroke([-16,2,-9,2,-5,-10,1,9,6,-3,9,2,16,2],2.7,dark);
      panel(x+6,20,W-12,5,2,accent);
    } else {
      pad(x+6,y+5,W-12,H-15,15,-.07);
      for(let k=0;k<3;k++){
        const Y=y+18+14*k;
        stroke([-13,Y,13,Y+14],2.5,dark);stroke([-13,Y+14,13,Y],2.5,dark);
      }
      panel(-10,25,20,3,1,accent);pull(20,-20,8)
    }
    trimBag(W,H);
  }
  function edgeBehind(x,y,w,h){
    // Render the entire side pouch before placing it behind the torso.
    const target=g;
    const temp=typeof document==='undefined' ? new target.canvas.constructor(156,236) : document.createElement('canvas');
    temp.width=156;temp.height=236;
    g=temp.getContext('2d');
    g.scale(2,2);g.translate(78,114);g.lineCap='round';g.lineJoin='round';
    packEdge(x,y,w,h);
    g=target;
    g.drawImage(temp,-78,-114,78,118);
  }
  function packEdge(x,y,w,h) {
    pad(x,y+1,w,h,Math.min(w*.48,13),-.15);
    pad(x+3,y+3,w*.59,h-7,10,-.02);
    stroke([x+w*.57,y+6,[x+w*.87,y+10,x+w*.83,y+h-14,x+w*.77,y+h-6]],2,dark);
    pull(x+w*.71,y+14);
    if(type===2){
      pad(x+2,y-1,w-6,18,9,-.04,'#8e7961');
      panel(x+w*.3,y+2,6,13,2,trim);
    }
    if(type!==8) {
      pad(x+1,y+h*.54,w-6,h*.39,6,.03);
      panel(x+2,y+h*.62,w-7,5,1,type===6?accent:dark);
    } else panel(x+4,y+h*.68,w-9,4,2,accent);
    if(detail){
      g.save();g.translate(x+w*.46,y+h*.73);
      trimBag(w*.85,h*.35,true);g.restore();
    }
  }
  function harness() {
    const w=type===2||type===5?12:type===8?8:10;
    if(angle===0) {
      for(let s of [-1,1]){
        g.save();g.scale(s,1);
        band([26,-105,[34,-104,26,-79,30,-61],[32,-49,37,-45,43,-37]],w);
        clip(32,-55,-.35);stroke([33,-51,45,-34],5,dark);
        g.restore();
      }
      if(type===2||type===5||type===8) {
        band([-29,-67,[0,-64,4,-64,29,-67]],5,web);clip(1,-65);
      }
      if(type===8){
        stroke([-28,-100,[-9,-92,-29,-58,-17,-50]],3.5,accent);
        panel(-20,-52,5,9,2,dark);
      }
    } else if(angle===1) {
      band([21,-103,[35,-102,31,-71,39,-55]],w-3);
      band([-30,-104,[-7,-104,0,-69,-14,-49],[-17,-45,-19,-40,-20,-37]],w);
      clip(-10,-56,.35);stroke([-12,-50,-22,-36],5,dark);
      if(type===2||type===5||type===8) {
        band([-7,-69,14,-65,36,-66],5,web);clip(19,-66)
      }
      if(type===8) {
        stroke([-20,-101,[5,-97,-8,-62,3,-52]],3.5,accent);
        panel(1,-53,5,9,2,dark);
      }
    } else if(angle===2) {
      band([-32,-86,[-22,-121,25,-109,14,-66],11,-48],w);
      clip(14,-58,.15);stroke([12,-55,7,-36],5,dark);
      if(type===8)stroke([1,-101,[26,-100,12,-63,24,-57]],3.5,accent);
    } else if(angle===3){
      band([-2,-97,[4,-106,19,-109,25,-101]],w)
    }
  }
  function backpack() {
    const W=packSize[0],H=packSize[1],Y=-56;
    if(angle===1||angle===2){
      // Let the near shoulder naturally occlude the distant edge.
      g.save();g.globalCompositeOperation='destination-over';
      const w=type===8?22:type===2?41:type===5?38:33;
      edgeBehind(angle===2?-29-w:-37-w,Y-H/2,w+4,H);
      g.restore();
    }
    harness();
    if(angle===4||angle===3) {
      g.save();g.translate(angle===3?-35:0,Y);
      if(angle===3) {
        packEdge(W*.20,-H/2,30,H);
        g.transform(.74,.025,0,1,0,0);
      }
      pack();g.restore();
    }
  }
  function satchel() {
    const sling=type===4, gym=type===7, W=sling?47:gym?78:54,H=sling?28:gym?43:42;
    if(angle===0){
      band([30,-104,[16,-76,-14,-44,-39,-12]],sling?11:9);
      clip(9,-73,.64)
    }
    if(angle===1){
      band([22,-104,[28,-83,-9,-44,-17,-18]],9);clip(13,-76,.55)
    }
    if(angle===2){
      band([-24,-99,[2,-115,26,-100,19,-64],sling?24:10,sling?-51:-15],9)
    }
    if(angle===3){
      band([-37,-98,[-22,-88,-8,-40,28,-16]],9);clip(-19,-74,-.62)
    }
    if(angle===4) {
      band([-28,-104,[6,-54,24,-27,40,-17]],9);clip(-7,-72,-.55)
    }
    const pos=sling?[[0,-53,1],[6,-56,.92],[31,-51,.55],[43,-48,.44],[0,0,0]]:
       gym?[[-36,8,.66],[-29,5,.91],[-3,6,1],[30,5,.95],[42,6,.6]]:
       [[-32,-8,.84],[-24,-8,1],[-3,-7,.93],[31,-7,.78],[40,-9,.52]];
    let [x,y,s]=pos[angle];
    if(!s)return;
    g.save();
    if(sling&&angle===3)g.globalCompositeOperation='destination-over';
    g.translate(x,y);
    g.rotate(sling?-.58*(3-angle)/3:(angle-2)*-.04);
    g.scale(s,1);
    if(gym){
      stroke([-17,-10,[-20,-37,22,-37,17,-10]],6,web)
      pad(-W/2,-H/2,W,H,18,-.04);
      pad(-W/2+3,-H/2+6,16,H-10,8,-.12);
      zipper(-19,-14,42);
      for(let sx of [-15,17])panel(sx-4,-H/2,8,H,3,web)
      panel(-9,-4,19,5,1,accent)
    }else if(sling){
      pad(-W/2,-H/2,W,H,11,.01);zipper(-16,-4,32);tag(-10,4,8,3)
    }else{
      pad(-W/2,-H/2,W,H,6,-.11);
      pad(-W/2-1,-H/2-1,W+2,H*.53,6,.03);
      for(let sx of [-14,14]){
        panel(sx-4,-H/2,8,H*.79,2,dark);
        clip(sx,1)
      }
      tag(0,-12,9,4)
    }
    trimBag(W,H);
    g.restore()
  }
  if(type===3||type===4||type===7)satchel();
  else backpack();
  g.restore();
};

;
// Coordinates are local to each unmirrored source view.
// Front centers, near/far three-quarter centers, profile center,
// front temple span, three-quarter ear, profile ear, back temple tip.
(() => {
  const anchors = [
    [132,170,96,160,191,95,194,98,107,195,122,95,146,93,183,93],
    [132,171,88,162,193,88,200,88,112,190,133,91,180,88,0,0],
    [134,173,82,153,186,81,198,81,110,195,110,81,147,79,183,79],
    [134,170,87,162,190,87,199,87,112,192,134,91,166,91,178,90],
    [133,169,81,157,186,80,194,79,111,190,118,78,147,78,175,78],
    [131,169,90,169,200,90,214,90,114,187,151,93,185,90,191,89],
    [133,171,83,159,189,82,191,82,110,194,119,83,144,81,183,81],
    [129,171,87,162,196,87,193,87,110,191,127,89,158,88,0,0],
    [133,168,79,155,183,78,190,78,110,190,118,76,142,76,186,76],
    [130,170,71,154,187,72,193,73,112,188,118,72,145,71,180,71],
    [133,170,82,163,192,83,191,83,110,193,121,81,141,79,174,81],
    [132,169,76,161,192,75,193,78,114,187,122,79,147,76,0,0],
    [135,169,86,154,181,85,192,85,111,192,115,83,147,84,177,84],
    [132,169,87,157,189,87,193,87,113,188,130,91,168,87,192,87],
    [133,170,90,157,188,89,200,88,111,191,117,83,153,83,189,83],
    [134,169,81,165,193,79,203,78,115,189,136,82,161,81,185,81]
  ];
  const rims = [
    [],
    ['#342127','#885e49','#fcd799'],
    ['#1d2330','#4a5460','#acc2c9'],
    ['#111720','#34384b','#d3dddc'],
    ['#683e20','#cc9145','#ffe093']
  ];
  globalThis.drawEyewear = function drawEyewear(g,k,j,style,o) {
    if (!rims[style] || !style || j===4 || !anchors[k]) return;
    const [l,r,y0,n,f,y1,p,y2,a,b,c,d,e,h,u,v] = anchors[k];
    const round=style===1, shade=style===3, pilot=style===4;
    const custom=[
      null,
      ['#65384b','#e49c91','#ffe1d1','#6a2a54','#bc6287','#ffccb9'],
      ['#142c54','#75aace','#e3fbff','#142954','#226bb9','#91efff'],
      ['#53301d','#ce903e','#fff2b2','#421b1b','#a04c26','#ffbd53'],
      ['#072f3c','#51ad9b','#b9ffef','#0e333f','#158679','#92efd1']
    ][o&&o.lens];
    const [outer,inner,shine]=custom||rims[style];
    const width = pilot?1.9:round?2.2:3.15;
    g.save();
    g.lineJoin='round'; g.lineCap='round';
    function stroke(col,w) { g.strokeStyle=col; g.lineWidth=w;g.stroke(); }
    function wire(x,y,X,Y,w) {
      g.beginPath();g.moveTo(x,y);g.quadraticCurveTo((x+X)/2,Math.min(y,Y)-1.5,X,Y);
      stroke(outer,w);
      g.save();g.translate(0,-.45);stroke(inner,w*.45);g.restore();
    }
    if(j===3) {
      if(u) wire(u,v,u+(k%2?6:10),v-2,width);
      g.restore();return;
    }
    const y=[y0,y1,y2][j], lx=j===0?l:j===1?n:p+2, rx=j===0?r:j===1?f:p+2;
    const halfWidth=round?14.2:pilot?16.6:16.1;
    const delta=rx-lx;
    const lw=j===2?7.3:j===1?Math.min(halfWidth-1,delta*.47):Math.min(halfWidth,delta*.425);
    const rw=j===1?Math.min(delta*.319,9.7):lw;
    const rise=round?0:-2.9;
    if(j===0) {
      wire(a,y-3,lx-lw+2,y+rise,width+.5);
      wire(b,y-3,rx+rw-2,y+rise,width+.5);
    } else if(j===1) wire(c,d,lx-lw+2,y+rise,width+.65);
    else wire(e,h,lx-lw+2,y+rise,width+.75);
    if(j<2){
      wire(lx+lw-1,y-1,rx-rw+1,y-1,width);
      if(pilot) wire(lx+lw-4,y-10,rx-rw+3,y-10,width*.72);
    }
    function lens(x,w,flip) {
      g.save();g.translate(x,y);
      const ht=round?14.4:pilot?14.8:shade?12.7:13.15;
      const dir=flip?-1:1;
      g.beginPath();
      if(round) g.ellipse(0,0,w,ht,0,0,Math.PI*2);
      else if(pilot) {
        g.moveTo(-dir*w,-3);
        g.bezierCurveTo(-dir*w,-ht, -dir*w*.55,-ht, dir*w*.15,-ht);
        g.bezierCurveTo(dir*w,-ht,dir*w*1.22,-2,dir*w*.86,5);
        g.bezierCurveTo(dir*w*.34,ht+4,-dir*w*.5,ht+3,-dir*w*.85,ht*.5);
        g.quadraticCurveTo(-w*dir,3,-dir*w,-3);
      } else {
        g.moveTo(-w,-ht+4);
        g.quadraticCurveTo(-w,-ht,-w*.65,-ht);
        g.quadraticCurveTo(0,-ht-1,w*.7,-ht);
        g.quadraticCurveTo(w,-ht,w,-ht+5);
        g.lineTo(w*.87,ht*.52);
        g.quadraticCurveTo(w*.83,ht,w*.47,ht);
        g.lineTo(-w*.47,ht);
        g.quadraticCurveTo(-w*.83,ht,-w*.87,ht*.52);
      }
      g.closePath();
      const tint=g.createLinearGradient(0,-ht,0,ht);
      const shades=custom ? custom.slice(3).map((c,i)=>c+(shade||pilot?'ff':i===0?'ac':i===1?'67':'49')) : shade?['#192332','#29445c','#76a6b8']:pilot?['#392432','#6d3a30','#e29241']:['rgba(65,45,65,.16)','rgba(160,215,233,.07)','rgba(255,241,196,.12)'];
      shades.forEach((col,i)=>tint.addColorStop(i*.5,col));
      g.fillStyle=tint;g.fill();
      stroke(outer,width+.35);stroke(inner,width*.55);g.save();g.clip();
      g.fillStyle=shade||pilot?'rgba(244,251,255,.17)':'rgba(245,252,255,.23)';
      g.beginPath();g.moveTo(-w*.55,-ht);g.lineTo(w*.12,-ht);
      g.lineTo(-w*1.08,ht*.5);g.lineTo(-w*1.1,-ht*.3);g.fill();
      if(custom && (o.lens===4||o.lens===2)) {
        g.beginPath();g.moveTo(-w,-ht*.28);g.quadraticCurveTo(w*.3,ht*.28,w,-ht*.14);
        stroke('rgba(235,255,253,.36)',1.9);
      }
      if(shade||pilot||custom) {
        g.beginPath();g.moveTo(w*.42,-ht);g.lineTo(-w*.92,ht*.65);stroke('rgba(237,248,253,.29)',1.3);
      }
      g.restore();

      g.beginPath();g.moveTo(-w*.44,-ht+.28);g.quadraticCurveTo(-w*.22,-ht-.4,w*.04,-ht+.03);
      stroke(shine,.85);
      if(!pilot && !round){
        g.fillStyle=shine;g.beginPath();g.arc(-dir*w,-5,.9,0,2*Math.PI);g.fill();
      }
      g.restore();
    }
    if(j<2) lens(rx,rw,true);
    lens(lx,lw,false);
    g.restore();
  };
})();

;
// Small wardrobe props in palm-local coordinates. The caller draws the hand last.
globalThis.drawToy = function drawToy(g, type, angle, phase) {
  if (!type) return;
  g.save();
  g.lineCap='round';g.lineJoin='round';
  const ink='rgba(45,30,29,.55)',gloss='rgba(255,255,245,.6)';
  function grad(x,y,X,Y,...stops) {
    const p=g.createLinearGradient(x,y,X,Y);
    stops.forEach((c,i)=>p.addColorStop(i/(stops.length-1),c));
    return p;
  }
  function paint(c,s,w) {
    if(c){g.fillStyle=c;g.fill()}
    if(s){g.strokeStyle=s;g.lineWidth=w||1.1;g.stroke()}
  }
  function oval(x,y,w,h,c,s) {
    g.beginPath();g.ellipse(x,y,w,h,0,0,2*Math.PI);paint(c,s);
  }
  function box(x,y,w,h,r,c,s) {
    const X=x+w,Y=y+h;
    g.beginPath();g.moveTo(x+r,y);g.lineTo(X-r,y);g.quadraticCurveTo(X,y,X,y+r);
    g.lineTo(X,Y-r);g.quadraticCurveTo(X,Y,X-r,Y);g.lineTo(x+r,Y);g.quadraticCurveTo(x,Y,x,Y-r);
    g.lineTo(x,y+r);g.quadraticCurveTo(x,y,x+r,y);g.closePath();paint(c,s);
  }
  function path(pts,c,s,w) {
    g.beginPath();g.moveTo(pts[0],pts[1]);
    for(let i=2;i<pts.length;i+=2)g.lineTo(pts[i],pts[i+1]);
    if(c)g.closePath();paint(c,s,w);
  }
  function line(x,y,X,Y,w,c){path([x,y,X,Y],null,c,w)}
  const cream='#fff4d7', orange='#f69c33', jade='#158b90';
  const metal=grad(-6,0,6,0,'#556271','#d6e1df','#a2b1b9','#596577','#434d5c');
  const wood=grad(-9,0,9,0,'#975733','#e1a65c','#ffd996','#c58549','#794124');
  switch(type){
    case 'bottle': {
      const aqua=grad(-10,0,10,0,'#207ca1','#8ae3eb','#46bdd6','#137ca1');
      box(-6,-35,12,11,3,aqua,ink);
      box(-7,-40,14,7,2,grad(-7,0,7,0,'#204968','#4483aa','#183654'),ink);
      line(-4,-38,3,-38,1.3,gloss);
      box(-10,-30,20,33,7,aqua,ink);
      box(-10,-23,20,13,2,grad(-10,0,10,0,'#d2ded4','#fffdeb','#cadfda'));
      path([-1,-22,3,-17,3,-15,1,-13,-2,-13,-4,-16],jade);
      line(-6,-27,-6,-20,2.6,gloss);
      break;
    }
    case 'food': {
      g.translate(0,-20);
      g.rotate(-.13);
      box(-17,3,34,10,5,grad(0,3,0,14,'#ffdc87','#b85820'),ink);
      box(-19,-3,38,10,5,'#804032',ink);
      path([-18,-3,17,-4,16,0,6,0,2,5,-6,0,-17,0], '#ffc43c','#bf712d');
      box(-17,-7,34,5,2,'#e15439',ink);
      path([-20,-6,-15,-11,14,-11,20,-6,15,-4,10,-6,4,-3,-3,-5,-9,-3,-14,-6], '#80ba43','#4f7a2f');
      g.beginPath();g.moveTo(-18,-8);g.bezierCurveTo(-18,-25,18,-25,18,-8);
      g.quadraticCurveTo(0,-5,-18,-8);paint(grad(0,-21,0,-7,'#ffd984','#e99c3c','#b85b26'),ink);
      for(const p of [[-11,-13],[-6,-16],[-2,-12],[3,-17],[8,-13],[12,-11]])oval(p[0],p[1],1.3,.75,cream);
      break;
    }
    case 'bandage': {
      g.translate(0,-20);g.rotate(.18);
      path([4,4,19,3,21,17,10,20,-1,14], '#d2bc96',ink);
      box(-15,-12,30,26,7,grad(-15,0,15,0,'#baa483','#faf0d3','#fcf5df','#c6af8a'),ink);
      for(let y=3;y<11;y+=4)line(-11,y,11,y,1,'rgba(93,69,44,.22)');
      oval(0,-11,15,7,cream,ink);
      oval(0,-11,11,5,null,'#d1b992');oval(0,-11,6,3,'#81634d','#c6aa84');
      line(5,-3,5,5,2.7,jade);line(1,1,9,1,2.7,jade);
      break;
    }
    case 'bat': {
      g.beginPath();g.moveTo(-4,9);g.lineTo(-4,-25);
      g.bezierCurveTo(-4,-38,-10,-48,-10,-67);g.bezierCurveTo(-10,-77,10,-77,10,-67);
      g.bezierCurveTo(10,-48,4,-38,4,-25);g.lineTo(4,9);g.closePath();paint(wood,ink);
      line(-5,-68,-4,-54,2,gloss);
      line(-6,-47,6,-47,3,'#aa4337');line(-6,-51,6,-51,1.4,'#aa4337');
      box(-5,-22,10,33,3,'#4c4450',ink);
      for(let y=-20;y<7;y+=5)line(-4,y,4,y+2,1.3,'#8c7c7a');
      box(-7,9,14,5,2,wood,ink);break;
    }
    case 'pipe': {
      box(-6,-70,12,80,3,metal,ink);
      box(-8,-71,16,9,2,metal,ink);
      oval(0,-70,8,2.5,'#9eabb6',ink);oval(0,-70,5,1.5,'#364350');
      line(-5,-59,5,-59,2,'#84909b');
      line(-5,-43,5,-46,1.5,'#788594');
      box(-6,-24,12,20,1,'#b25930',ink);line(-5,-20,5,-20,2,orange);
      break;
    }
    case 'sling': {
      const band=grad(-15,0,15,0,'#964825','#ffc677','#995b36');
      path([-15,-34,-6,-30,6,-30,15,-34],null,'#a54b34',3.1);
      box(-6,-33,12,6,2,'#593c35',ink);
      const branch=[-15,-36,-11,-25,0,-15,11,-25,15,-36];
      path(branch,null,ink,9.7);path(branch,null,band,7.6);
      box(-5,-18,10,27,4,wood,ink);
      for(const s of [-1,1])box(s*14-5,-38,10,7,2,jade,ink);
      break;
    }
    case 'pistol': {
      const mirror=g.getTransform(),west=mirror.a*mirror.d<mirror.b*mirror.c;
      const row=west?(8-angle)%8:angle
      g.save()
      if(west)g.scale(-1,1)
      g.imageSmoothingQuality='high'
      g.drawImage(globalThis.DistrictSidearm,0,576*row,912,576,-76,-56,152,96)
      g.restore()
      break;
    }
  }
  g.restore();
};

;
// Authored shoulder-relative gestures in local 3D coordinates. A segment is
// [outward, down, forward]. Its projected length changes with camera angle.
globalThis.gesturePose=(()=>{
  const idle=[.20,1,-.04,.05,1,.13];
  const key=(at,lean,dip,head,near=idle,far=near,twist=0)=>[at,lean,dip,head,near,far,twist];
  const rest=key(0,0,0,0),end=key(1,0,0,0);
  const brace=[.18,.77,.70,-.13,-.69,.96];
  const lift=[.77,.43,.48,.47,-.91,.45];
  const up=[1,-.07,.80,.22,-1,.70];
  const hip=[.62,.94,-.14,-.73,.48,.43];
  const guard=[.19,.28,.9,-.23,-.97,.22];
  const knees=[.12,.9,.45,-.25,.82,.51];
  const spread=[.78,.44,-.52,.82,.38,.5];
  const reach=[.02,.46,1,-.14,.33,1];
  const mouth=[.04,.21,.95,-.62,-.71,.33];
  const support=[.1,.89,.39,-1,-.3,.91];
  const aside=[.32,.84,-.72,-.14,.68,.68];
  const shoveStart=[.56,.56,-.32,-.18,-.56,1];
  function push(f){
    const extend=[-.12,.095,1,-.3,-.17,1];
    const stop=[-.10,.2,1,-.25,-.37,1];
    const load=.17+.17*f;
    return [
      rest,key(load,-.19*f,4+15*f,-.08,shoveStart,shoveStart,-f*.03),
      key(load+.13,.035,6+9*f,.015,guard,brace),
      key(load+.24,.05+.24*f,4+3*f,-.04,f>.6?extend:stop,f<.4?brace:stop),
      key(load+.31,.055+.2*f,5+4*f,-.025,stop,f<.4?brace:stop),
      key(.82,.045*f,3+5*f,0,brace,brace),end
    ]
  }
  const clips={
    block:[rest,key(.24,.04,8,.01,brace,brace),key(.48,-.11,17,.04,guard,[.2,.42,.96,-.57,-.87,.24]),key(.72,-.06,14,.06,guard,[.2,.5,.9,-.54,-.87,.24]),key(1,-.06,14,.06,guard,[.2,.5,.9,-.54,-.87,.24])],
    hurt:[rest,key(.12,-.21,4,-.12,[.66,.7,-.38,.73,.13,.6],aside,-.07),key(.37,.16,13,.15,[.4,.9,.18,-1,-.43,.27],support,.055),key(.61,.18,17,.11,[.24,.9,.13,-1,-.4,.34],support,.06),end],
    surrender:[rest,key(.26,.045,6,.06,lift,[.75,.5,.12,.79,-.68,.15]),key(.56,-.046,2,.05,up,[.87,.15,.56,.4,-1,.62]),key(.77,-.025,1,.02,up,up),key(1,-.025,1,.02,up,up)],
    victory:[rest,key(.14,.17,17,.04,shoveStart,hip,.05),key(.3,.035,5,-.08,lift,hip,.08),key(.53,-.11,0,-.16,[.71,-.65,.74,.17,-1,.48],hip,.07),key(.68,-.08,3,-.07,[.96,-.02,.60,.12,-1,.55],hip,.04),key(.86,-.12,0,-.14,[.7,-.63,.76,.21,-1,.5],hip,.055),key(1,-.12,0,-.14,[.7,-.63,.76,.21,-1,.5],hip,.055)],
    defeat:[rest,key(.16,.05,6,.07,aside,aside),key(.46,.3,36,.16,[.23,.93,-.3,-.02,.93,-.42],knees,-.06),key(.71,.23,31,.16,[.16,.93,-.22,0,.98,-.23],knees,-.04),key(.9,.3,38,.22,[.18,.93,-.3,0,1,-.26],knees,-.05),key(1,.3,38,.22,[.18,.93,-.3,0,1,-.26],knees,-.05)],
    rest:[rest,key(.17,.17,19,.1,knees,knees),key(.31,.28,25,.19,knees,knees),key(.46,.19,18,.07,knees,knees),key(.63,.29,26,.17,knees,knees),key(.82,.16,17,.06,knees,knees),end],
    search:[rest,key(.17,.19,32,.12,knees,aside),key(.32,.31,51,.19,[.23,.75,.84,.32,.68,.74],knees,-.04),key(.51,.35,54,.14,reach,knees,.045),key(.66,.26,53,.16,[-.3,.6,.78,-.45,.57,.53],knees,.04),key(.8,.16,36,.07,brace,aside,-.03),end],
    eat:[rest,key(.15,.055,5,.08,brace,support),key(.29,.09,6,.12,mouth,support),key(.4,.065,5,.06,[.15,.56,.93,-.51,-.73,.43],support),key(.57,.11,7,.12,mouth,support),key(.68,.08,5,.06,mouth,support),key(.84,.03,4,.04,brace,support),end],
    drink:[rest,key(.18,.035,3,.04,brace,hip),key(.37,-.025,1,-.035,mouth,hip),key(.6,-.135,0,-.18,[.21,-.14,1,-.7,-.61,.35],hip),key(.73,-.105,0,-.13,[.15,-.08,1,-.66,-.61,.32],hip),key(.86,0,3,.035,brace,hip),end],
    bandage:[rest,key(.16,.085,4,.16,support,brace),...Array.from({length:5},(_,i)=>key(.26+i*.132,.115,6,.21,i%2?[0,1,.14,-1,-.56,.76]:[0,.94,.54,-.95,.13,.57],[.09,.9,.46,-.88,-.29,.7])),end],
    shoved:[rest,key(.15,-.33,5,-.12,[.45,.48,.98,.61,-.24,1],reach,-.045),key(.33,-.24,21,-.13,spread,[.72,.21,1,.95,.1,.6],-.09),key(.54,-.11,25,.03,[.8,.49,-.4,.8,.45,.19],aside,.055),key(.73,.095,12,.11,brace,knees,.02),end],
    pushlight:push(.25),pushmedium:push(.62),pushheavy:push(1)
  };
  const prop={eat:'food',drink:'bottle',bandage:'bandage'};
  function unit(a,i){
    const d=Math.hypot(a[i],a[i+1],a[i+2]);
    return [a[i]/d,a[i+1]/d,a[i+2]/d]
  }
  return function gesturePose(mode,phase,angle,s){
    if(!Object.prototype.hasOwnProperty.call(clips,mode))return null;
    const keys=clips[mode], t=Math.min(1,Math.max(0,phase));
    let j=1;
    while(j<keys.length-1&&keys[j][0]<t)j++;
    const A=keys[j-1],B=keys[j],p=(t-A[0])/(B[0]-A[0]),f=p*p*(3-2*p);
    const mix=(a,b)=>a+(b-a)*f, val=i=>mix(A[i],B[i]);
    const theta=angle*Math.PI/4,c=Math.cos(theta),z=Math.sin(theta),idx=s<0?4:5;
    // For arms raised beside the head, fan the elbows around the silhouette.
    // In profile the near fist comes forward, the far one reaches back.
    function vector(key,i){
      const seg=key[idx],r=unit(seg,i);
      if(z<.2 || (mode!=='surrender'&&!(mode==='victory'&&s<0)) || seg[3]<0 || seg[4]>=-.4)return r;
      const side=angle===2;
      let horizontal=side?-s:(angle===1?s:-s);
      let y=i?(side?-.67:-.93):(side?-.015:.03);
      if(mode==='victory'&&seg[1]<-.35) y=i?(side?-.68:-.90):(side?-.42:-.61);
      else if(seg[1]>.25)y=i?-.63:.45;
      const x=horizontal*Math.sqrt(1-y*y);
      return [x*c*s,y,x*z];
    }
    const arm=[];
    let x=168+s*45*c,y=208;
    for(let i=0;i<6;i+=3){
      const a=vector(A,i),b=vector(B,i);
      const X=s*mix(a[0],b[0]),Y=mix(a[1],b[1]),Z=mix(a[2],b[2]);
      const length=(i===0?57:58)/Math.hypot(X,Y,Z);
      x+=(X*c+Z*z)*length;
      y+=Y*length;
      arm.push(x,y)
    }
    const out={arm,lean:val(1)*z+val(6)*c,dip:val(2),head:val(3)*z+val(6)*c*.55};
    if(s<0&&prop[mode]&&t>=.09&&t<.93)out.prop=prop[mode];
    return out
  }
})();

;
// Hat anchors are in each original head's 300 px wide local space.
// Each entry sets crown center x, half-width, forehead and crown top.
(() => {
  const fit = {
    2:[[150,62,46,-7],[141,63,45,-8],[145,62,45,-8],[143,62,45,-8],[149,63,46,-7]],
    3:[[150,58,49,-4],[150,58,49,-4],[155,57,49,-4],[150,60,49,-4],[150,58,49,-4]],
    4:[[150,63,44,-8],[144,64,43,-8],[149,62,42,-8],[142,62,42,-8],[150,64,44,-8]],
    5:[[150,58,53,0],[161,58,53,0],[171,57,53,0],[166,60,53,0],[150,58,53,0]],
    8:[[149,54,43,-6],[140,56,42,-6],[147,55,42,-6],[145,57,42,-6],[149,54,43,-6]],
    9:[[148,62,35,-9],[143,62,36,-9],[146,61,36,-9],[142,62,36,-9],[150,61,35,-9]],
   10:[[149,57,46,-6],[146,58,46,-6],[146,56,46,-6],[145,57,46,-6],[150,57,46,-6]],
   11:[[150,58,39,-7],[150,63,38,-7],[148,60,40,-7],[151,63,40,-7],[150,58,39,-7]]
  };
  const defaultTints=['','#38583e','#da6a27','#d28a21','#5b6042','#252e50'];
  globalThis.hatClip = function hatClip(g,k,j,hat) {
    if(!hat||!fit[k])return;
    const [x,w,y]=fit[k][j];
    const pony=k===5&&j>0&&j<4;
    const left=[10,23,26,26,22][j],right=[10,5,0,10,22][j];
    g.beginPath();
    if(pony){
      g.moveTo(0,96);
      g.lineTo(x-w-28,80);
      g.bezierCurveTo(x-w-25,47,x-w-14,32,x-w+10,y-8);
    } else {
      g.moveTo(0,y+53);g.lineTo(x-w-20,y+53);
      g.bezierCurveTo(x-w-12,y+left+10,x-w+5,y+left+6,x-w+5,y+left-3);
    }
    g.lineTo(x-w*.73,y-10);g.lineTo(x+w*.73,y-10);
    g.lineTo(x+w-5,y+right-3);g.bezierCurveTo(x+w-5,y+right+6,x+w+12,y+right+10,x+w+20,y+53);g.lineTo(300,y+53);
    g.lineTo(300,430);g.lineTo(0,430);g.closePath();g.clip();
  };
  globalThis.wearHat=function wearHat(g,k,j,hat,o) {
    if(!hat||!fit[k])return;
    const [x,w,y,t]=fit[k][j];
    const swatch=globalThis.Wardrobe.colors.hatColor[o.hatColor];
    const base=parseInt(((swatch&&swatch[1])||defaultTints[hat]).slice(1),16);
    const reverse=hat===5,view=reverse?4-j:j,mirror=reverse?-1:1;
    const shade=f=>'rgb('+[16,8,0].map(n=>{const c=(base>>n)&255;return Math.round(f<0?c*(1+f):c+(255-c)*f)}).join(',')+')';
    const grad=(x0,y0,x1,y1,...v)=>{
      const a=g.createLinearGradient(x0,y0,x1,y1);
      v.forEach((s,i)=>a.addColorStop(i/(v.length-1),shade(s)));return a;
    };
    function line(c,r,...pts){
      g.beginPath();g.moveTo(pts[0],pts[1]);
      for(let i=2;i<pts.length;){
        const p=pts[i];
        if(Array.isArray(p)){i++;if(p.length===4)g.quadraticCurveTo(...p);else g.bezierCurveTo(...p);}
        else {g.lineTo(pts[i],pts[i+1]);i+=2}
      }
      if(c){g.fillStyle=c;g.closePath();g.fill()}
      if(r){g.strokeStyle=r[0];g.lineWidth=r[1];g.stroke()}
    }
    function disc(x,y,w,h,color){
      g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);g.fillStyle=color;g.fill();
    }
    const alpha='rgba(0,0,0,.15)',shine='rgba(255,246,231,.2)';
    g.save();g.translate(x,y);g.scale(w/60,(y-t)/53);
    g.lineCap='round';g.lineJoin='round';
    // Interpolate cap line around the forehead, temple and nape.
    const rims=[ [17,-4,-4,17],[25,7,-8,7],[29,26,0,-1],[29,34,28,12],[24,31,31,24] ];
    function rim(u){
      const [a,b,c,d]=rims[j],s=(u+60)/120,q=1-s;
      return q*q*q*a+3*q*q*s*b+3*q*s*s*c+s*s*s*d;
    }
    function band(padding,h,offset,paint,border){
      const r=60+padding,arc=[];
      for(let i=-60;i<=60;i+=6)arc.push(i/60*(r-(hat===3?10:1)),rim(i)+offset-h);
      arc.push([r+1,rim(60)+offset-h*.28,r,rim(60)+offset-1]);
      for(let i=60;i>=-60;i-=6)arc.push(i/60*r,rim(i)+offset);
      arc.push([-r-1,rim(-60)+offset-h*.54,-r+(hat===3?10:1),rim(-60)+offset-h]);
      line(paint,border,...arc);
    }
    function dome(){
      const right=rim(60),left=rim(-60);
      const shape=[-60,left,[-59,-28,-36,-53,0,-53],[38,-53,60,-25,60,right]];
      for(let i=60;i>=-60;i-=5)shape.push(i,rim(i));
      line(grad(-32,-55,12,29,.24,.11,-.03,-.18,-.41),[shade(-.31),.72],...shape);
      g.save();g.clip();
      g.globalAlpha*=.58;line(grad(-60,-17,60,-17,-.46,.13,.04,-.08,-.61),null,-66,-60,66,-60,66,38,-66,38);
      g.restore();
    }
    function bill(){
      if(view===4)return;
      g.save();g.scale(mirror,1);
      const at=a=>rim(mirror*a);
      const paint=grad(-20,-12,8,23,.17,.06,-.22,-.57);
      if(view===0) {
        const low=at(0);
        line(shade(-.64),null,-54,at(-53),[-44,at(-32)-12,-17,low-6,0,low-4],[21,low-6,44,at(30)-10,54,at(53)],[20,low+2,-19,low+2,-54,at(-53)]);
        line(paint,[shade(-.48),.8],-58,at(-58),[-54,at(-58)-11,-26,low-15,0,low-14],[30,low-14,54,at(58)-9,58,at(58)],[25,low-11,-16,low-9,-58,at(-58)]);
        line(null,[shine,1],-47,at(-53)-6,[-17,low-18,23,low-17,48,at(53)-5]);
      } else if(view===1) {
        line(shade(-.62),null,-1,at(-1),[67,at(48)-30,79,at(56)-6],[71,at(55)+6,52,at(53)+4],[30,at(24),13,at(12)+6,-1,at(-1)]);
        line(paint,[shade(-.42),.94],-8,at(-8)-2,[17,at(18)-7,45,at(41)-22,69,at(55)-13],[79,at(55)-9,79,at(55)-5,74,at(55)-1],[57,at(55)-9,41,at(36)-2,15,at(9)+3],[4,at(1)+5,-4,at(-7)+2,-8,at(-8)-2]);
        line(null,[shine,1],7,at(4)-2,[34,at(29)-11,54,at(47)-17,68,at(55)-10]);
      } else if(view===2) {
        line(shade(-.63),null,18,at(18),[54,at(54)-18,88,at(56)-8],[91,at(56)+1,68,at(56)+7,54,at(55)+6],27,at(23)+3);
        line(paint,[shade(-.48),.8],15,at(15)-3,[37,at(31)-4,58,at(56)-11,77,at(58)-11],[86,at(60)-11,86,at(60)-9,86,at(60)-6],[77,at(60)-8,50,at(50)+6,30,at(30)+4],[23,at(24)+5,18,at(18)+2,15,at(15)-3]);
      } else {
        line(grad(58,-10,73,16,.2,-.2,-.53),[shade(-.36),.75],48,at(50)-22,[64,at(55)-28,83,at(60)-19,77,at(60)-10],[74,at(60)-4,64,at(60)-2,55,at(60)],48,at(50)-22);
      }
      g.restore();
    }
    // Curved trims follow rim() and inherit the measured head pose.
    // Place cap trims below the bill and strap in drawing order.
    function trimHat(){
      const style=o.hatTrim|0;
      if(!style)return;
      const baseY=hat===2?-9:hat===3?-21:hat===4?-13:-19;
      const span=hat===3?48:hat===2?58:53;
      function at(u){return rim(u*60/span)+baseY}
      function arc(c,dy,w){
        const pts=[];
        for(let i=-10;i<=10;i++){
          const u=span*i*.1;
          pts.push(u,at(u)+dy);
        }
        line(null,[c,w],...pts);
      }
      if(style===1){
        const gold=g.createLinearGradient(-span,0,span,0);
        ['#9a5d28','#ffe695','#e5ae4b','#ffeaa5','#a76831'].forEach((c,i)=>gold.addColorStop(i*.25,c));
        arc('#58382a',.5,4.6);arc(gold,0,3.2);
        if(view===0||view===1){
          const p=view?mirror*span*.62:0;
          g.save();g.translate(p,at(p)-(hat===2?0:4));
          g.rotate(Math.atan((at(p+1)-at(p-1))*.5));
          g.scale(view?.73:1,1);
          line('#422a2d',['#eac268',1.7],0,-10,10,-6,8,4,0,10,-8,4,-10,-6);
          line('#f7c859',null,0,-7,5,0,0,6,-5,0);
          line('#fff4c3',null,0,-7,0,4,-5,0);
          for(let side of [-1,1])disc(side*14,2,1.9,1.9,'#f6c664');
          g.restore();
        }
      }else if(style===2){
        arc('#3b2030',0,10);
        arc('#fff4d6',-.5,8);
        arc('#d7423c',.5,4);
      }else if(style===3){
        arc(shade(-.45),0,11);
        arc('#faebce',-6,1.5);arc('#faebce',6,1.5);
        const step=span*.2;
        for(let i=-4;i<=4;i++){
          const u=step*i;
          line(i%2?'#d66b51':'#ffebc8',null,u,at(u)-5,u+step*.48,at(u+step*.48),u,at(u)+5,u-step*.48,at(u-step*.48));
          disc(u,at(u),1.4,1.5,shade(-.32));
        }
      }else if(style===4){
        arc('#202d34',0,10);arc('#c5ed52',0,7);
        arc('#f2fff7',-.4,3);
        for(let i=-4;i<=4;i++){
          const u=i*span*.2;
          line(null,['#28343d',2.4],u-1,at(u-1)+3,u+1,at(u+1)-3);
        }
      }
    }
    function buttonCap() {
      const shift=mirror*[0,39,64,-39,0][view];
      disc(0,-52,7,3.4,grad(0,-55,0,-49,.19,-.23,-.45));
      if(view===3)bill();
      dome();
      for(let a of [shift-61,shift,shift+61]) if(Math.abs(a)<57) {
        const yB=rim(a)-6;
        line(null,[alpha,1.4],0,-52,[a*.74,-46,a,-12,a,yB]);
        line(null,['rgba(255,255,225,.15)',.7],1,-52,[a*.74+1,-46,a+1,-12,a+1,yB]);
      }
      band(0,6,-.6,grad(-60,0,60,0,-.4,-.16,-.31,-.22,-.5),[shade(-.49),.65]);
      trimHat();
      if(view>=3) {
        const cx=view===4?0:-mirror*40, hy=rim(cx)-7, hw=view===4?21:14;
        g.save();g.translate(cx,hy);g.rotate(view===4?0:mirror*.15);
        line('#322524',[shade(-.5),1.2],-hw,0,[-hw,-21,hw,-21,hw,0]);
        line(null,[shade(.12),.9],-hw-2,0,[-hw-2,-24,hw+2,-24,hw+2,0]);
        line(shade(-.18),[shade(-.49),.8],-hw,-3,hw,-3,hw,5,-hw,5);
        for(let i=-2;i<=2;i++)disc(hw*i*.32,1,1.24,1.24,shade(-.65));
        g.restore();
      } else bill();
    }
    function knit() {
      dome();
      const cuff=grad(-60,-17,60,22,-.18,.18,.08,-.07,-.32,-.48);
      band(2.6,23,3,cuff,[shade(-.43),.9]);
      for(let a=-55;a<60;a+=7) {
        const r=rim(a), end=a*.98;
        line(null,['rgba(46,21,11,.13)',1.7],a*.27,-51+Math.abs(a)*.09,[a*.75,-45+Math.abs(a)*.29,a*.91,-33+r*.62,end,r-21]);
        line(null,[alpha,1.5],a*1.02,r-19,[a*1.07,r-10,a*1.035,r+2]);
        line(null,['rgba(255,247,200,.22)',1.2],a*1.02+2,r-19,[a*1.07+2,r-10,a*1.035+2,r+1]);
      }
      band(2.25,1.9,-18.3,shine,null);
    }
    function bucket(){
      const shape=[-56,rim(-60)-9,-49,-27,[-46,-48,-40,-51,-2,-51],[31,-51,44,-48,48,-30],56,rim(60)-9,0,rim(0)-13];
      line(grad(-53,-25,50,-6,-.25,.15,.06,-.14,-.35),[shade(-.34),1],...shape);
      line(null,[shine,1.2],-45,-36,[-31,-49,37,-43,44,-36]);
      band(-1,9,-11,grad(-56,0,56,0,-.54,-.25,-.34,-.55),null);
      for(let s of [-1,1]) {
        line(shade(-.55),null,74*s,rim(60*s),[68*s,rim(60*s)+10,53*s,rim(60*s)+11],48*s,rim(46*s)-6);
      }
      const arc=[-74,rim(-60)+1,[-70,rim(-60)-10,-56,rim(-60)-16,-54,rim(-60)-15]];
      for(let u=-60;u<=60;u+=5)arc.push(.9*u,rim(u)-15);
      arc.push([59,rim(60)-15,73,rim(60)-4,74,rim(60)+1]);
      for(let u=60;u>=-60;u-=5)arc.push(1.24*u,rim(u)+2);
      line(grad(-36,-16,-25,34,.15,-.02,-.32,-.5),[shade(-.36),1.3],...arc);
      for(let i=1;i<=3;i++){
        const seam=[];
        for(let u=-60;u<=60;u+=5)seam.push(u*(1.22-i*.078),rim(u)+2-i*4);
        line(null,[alpha,.8],...seam);
      }
    }
    function field() {
      dome();band(3.1,9,4,grad(-18,-5,4,28,.12,-.13,-.36,-.64),[shade(-.45),1]);
      band(2.5,1.8,-2.1,shine,null);
      for(const p of [[-49,49],[-27],[0],[33],[-46,46]][j]){
        const r=rim(p)-10;
        disc(p,r,4.5,4.4,shade(-.48));disc(p,r-1,3.6,3.5,shade(-.11));disc(p-.3,r-2,2.4,1.3,shade(.11));
      }
    }
    if(hat===1||hat===5)buttonCap();
    if(hat===2)knit();
    if(hat===3)bucket();
    if(hat===4)field();
    if(hat>=2&&hat<=4)trimHat();
    g.restore();
  };
})();

;
// The boot and its matching ankle are a pair. For each source row and view,
// measure the contact line, left and right ankle centres and the original hip span.
;(()=>{
const foot=
[[[420,136,200,86],[422,138,191,81],[424,158,158,72],[424,141,187,80],[423,135,202,84]],
[[433,135,202,76],[433,134,181,68],[434,151,151,54],[434,138,183,72],[435,134,202,76]],
[[422,137,200,86],[422,136,188,79],[424,158,158,66],[423,140,188,82],[424,135,200,87]],
[[431,135,202,71],[430,135,187,66],[432,151,151,55],[432,134,180,64],[433,135,200,72]],
[[417,136,200,82],[418,138,189,84],[420,158,158,68],[420,137,182,79],[421,136,201,80]],
[[423,137,200,80],[423,137,190,82],[425,159,159,65],[425,139,186,77],[425,136,200,78]],
[[416,134,201,90],[417,136,190,82],[418,160,160,64],[418,137,183,83],[419,136,203,87]],
[[425,137,200,87],[425,132,186,76],[427,157,157,61],[427,138,188,77],[427,136,199,86]],
[[406,134,200,84],[406,135,189,80],[406,155,155,61],[406,136,183,79],[406,135,201,80]],
[[411,134,203,74],[411,130,187,71],[411,155,155,56],[411,134,185,67],[411,134,202,68]],
[[415,135,201,82],[415,135,187,75],[418,158,158,67],[419,136,185,76],[421,135,202,82]],
[[419,129,206,76],[418,127,187,68],[420,158,158,57],[422,132,186,67],[423,131,206,74]],
[[419,137,202,78],[420,135,189,76],[420,155,155,63],[420,135,183,73],[421,136,202,80]],
[[423,132,203,77],[423,128,187,68],[425,153,153,63],[425,138,178,66],[426,134,204,74]],
[[423,136,200,86],[423,135,188,78],[425,157,157,66],[425,137,187,78],[425,135,200,86]],
[[424,133,203,83],[423,133,191,78],[425,152,152,65],[425,129,184,77],[425,132,204,81]]]
const clamp=(x,a,b)=>Math.min(Math.max(x,a),b)
function calibrated(k,j,T){
  const [y,x1,x2,w]=foot[k][j], scale=foot[T][j][3]/w
  return [y,168+(x1-168)*scale,168+(x2-168)*scale]
}
function sock(g,x,y,j,far,scale,color){
  const forward=Math.sin(j*Math.PI/4), right=far?1:-1
  const height=474-y-(far&&(j===1||j===3)?4:0)
  const dx=forward*32+right*(j===0||j===4?2:0)
  const toeY=height-(j===3?9:1)
  g.save()
  g.translate(x,y)
  g.scale(scale,1)
  // Curved ankle, instep, toe and heel are one continuous silhouette.
  g.beginPath()
  g.moveTo(-15,0);g.quadraticCurveTo(-18,-4,15,0)
  if(j===0||j===4){
    const wide=j===0?22:18
    g.bezierCurveTo(15,14,wide,18,wide,31)
    g.bezierCurveTo(wide,height,10,height,0,height)
    g.bezierCurveTo(-13,height,-wide,height,-wide,31)
    g.bezierCurveTo(-wide,18,-15,11,-15,0)
  }else{
    g.bezierCurveTo(16,8,13,toeY*.4,dx+10,toeY*.53)
    g.bezierCurveTo(dx+23,toeY*.63,dx+22,toeY,dx+10,toeY)
    g.lineTo(0,height);g.bezierCurveTo(-25,height,-16,height*.70,-15,0)
  }
  g.closePath()
  const grad=g.createLinearGradient(-8,1,6,height)
  for(const [f,v] of [[0,'#a29e97'],[.13,'#dedbd1'],[.58,'#f7f3e8'],[.86,'#dfdbd0'],[1,'#b4b0a7']])grad.addColorStop(f,v)
  g.fillStyle=grad;g.fill();g.clip()
  if(color){g.globalAlpha=.68;g.fillStyle=color;g.fillRect(-25,-5,94,height+8);g.globalAlpha=1}
  g.lineCap='round'
  for(let i=0;i<2;i++){
    g.strokeStyle=i?'#3b4058':'#6a7586';g.lineWidth=2.5
    g.beginPath();g.moveTo(-19,4+i*4);g.quadraticCurveTo(0,7+i*4,18,4+i*4);g.stroke()
  }
  g.strokeStyle='rgba(99,107,122,.28)';g.lineWidth=1
  if(j===0){
    g.beginPath();g.moveTo(-22,height-10);g.quadraticCurveTo(0,height-18,22,height-10);g.stroke()
  }else{
    g.beginPath();g.moveTo(-19,height-15);g.quadraticCurveTo(1,height-18,11,height);g.stroke()
  }
  if(far){g.fillStyle='rgba(15,13,20,.13)';g.fillRect(-25,-5,94,height+8)}
  g.restore()
}
globalThis.fitShoes=function fitShoes(sourceCanvas,shoesCanvas,j,socks,options={}){
  const {L=0,S=0,T=L}=options
  const out=document.createElement('canvas')
  out.width=336;out.height=504
  const g=out.getContext('2d')
  if(!socks&&L===S){g.drawImage(sourceCanvas,0,0);return out}
  const [legY,l,r]=calibrated(L,j,T)
  const [shoeStart,left,right]=calibrated(S,j,T)
  const bootY=shoeStart+([0,4,5,7,8,9,13].includes(S)?2:1)
  const same=j===2
  const x=(l+r)/2, X=(left+right)/2
  const join=socks?432:Math.round(bootY*.79+legY*.21)
  const seam=legY-([10,11].includes(L)?7:2)
  g.drawImage(sourceCanvas,0,0,336,365,0,0,336,365)
  // Only the bottom of the shin changes length when changing boot height.
  g.drawImage(sourceCanvas,0,365,336,seam-365,0,365,336,join-365)
  if(socks){
    const scale=clamp(foot[T][j][3]/[82,77,63,76,82][j],.85,1.18)
    if(!same)sock(g,j===3?l:r,join,j,j===1||j===3,scale,options.sockColor)
    sock(g,j===3?r:l,join,j,false,scale,options.sockColor)
  }else{
    const sx=same?1:clamp((r-l)/(right-left),.85,1.17)
    g.drawImage(shoesCanvas,0,bootY,336,474-bootY,x-X*sx,join,336*sx,474-join)
  }
  return out
}
})();

;
// Head atlas coordinates before the neck transform. Each view has two eye
// centers (one in profile), an eye line and a mouth center.
(() => {
const marks=[
 [[132,170,95,151,121],[161,191,95,179,120],[194,0,95,200,119]],
 [[132,171,88,152,111],[162,193,87,180,110],[200,0,87,208,111]],
 [[134,173,82,154,106],[154,186,80,173,105],[197,0,81,205,106]],
 [[134,170,87,152,109],[162,190,88,177,110],[199,0,87,204,110]],
 [[133,169,81,151,106],[157,187,80,174,105],[193,0,79,201,104]],
 [[131,169,90,150,113],[169,200,90,184,114],[214,0,90,220,113]],
 [[134,171,83,152,107],[160,188,82,178,106],[191,0,82,200,106]],
 [[129,171,87,151,109],[162,196,87,181,109],[193,0,87,200,109]],
 [[133,167,78,150,102],[155,183,77,172,102],[190,0,77,198,101]],
 [[130,170,70,150,94],[154,187,71,173,95],[193,0,72,201,96]],
 [[133,170,82,151,106],[163,192,82,182,105],[191,0,82,198,105]],
 [[132,169,76,151,99],[162,192,74,179,97],[193,0,77,200,101]],
 [[135,169,85,152,108],[154,181,84,171,107],[192,0,84,200,108]],
 [[132,169,87,150,109],[157,189,87,175,109],[193,0,88,201,109]],
 [[133,169,90,151,114],[157,188,89,175,113],[200,0,88,206,111]],
 [[134,169,80,152,102],[165,193,79,180,100],[203,0,78,210,99]]
];
globalThis.districtDyeMarks=(k,j)=>marks[k]?.[j]
globalThis.faceMouth=function faceMouth(H,j){
 const row=marks[H]||marks[0],m=row[j];
 return m?[m[3],m[4]]:[j===3?row[1][3]:150,row[0][4]];
};
const pixels=new WeakMap();
const expressions=new Set(['happy','angry','sad','surprised','hurt','sleepy','blink','bite','chew','sip','scared']);
function shade(rgb,f){
 return 'rgb('+rgb.map(v=>Math.round(Math.min(255,v*f))).join(',')+')'
}
globalThis.drawExpression=function drawExpression(g,H,j,expression,skin,patch,bareJaw=false){
 const mark=marks[H]?.[j];
 if(!mark||!expressions.has(expression))return;
 const [lx,rx,ey,mx,my]=mark,girl=H%2===1,profile=j===2;
 const complex=skin?[1,3,5].map(i=>parseInt(skin.slice(i,i+2),16)):[246,169,102];
 let raw=patch&&pixels.get(patch);
 if(!raw&&patch?.getContext){
   raw=patch.getContext('2d').getImageData(0,0,300,160).data;
   pixels.set(patch,raw);
 }
 function tone(x,y){
   if(!raw)return complex;
   const k=(Math.round(y)*300+Math.round(x))*4;
   if(raw[k+3]<160)return complex;
   return [raw[k],raw[k+1],raw[k+2]];
 }
 // Sample the bridge and the mid cheek to preserve the chosen complexion.
 const bridge=tone(profile?lx-5:(lx+rx)/2,profile?(girl?ey+9:ey-6):ey-7);
 const cheek=tone(profile?lx-5:lx+4,ey+13);
 const mood=expression;
 const happy=mood==='happy', shocked=mood==='surprised', sore=mood==='hurt', sad=mood==='sad', panic=mood==='scared', angry=mood==='angry', sleepy=mood==='sleepy', shut=sleepy||mood==='blink';
 const mouthOpen=shocked||panic||sore||happy||mood==='bite';
 const tint='#371e1e';
 g.save();
 g.globalCompositeOperation='source-atop';
 g.lineCap='round';g.lineJoin='round';
 function oval(x,y,w,h,c,a=1){
   g.save();g.globalAlpha*=a;g.fillStyle=c;g.beginPath();g.ellipse(x,y,w,h,0,0,2*Math.PI);g.fill();g.restore()
 }
 function curve(x,y,cx,cy,x2,y2,w,color){
   g.lineWidth=w;g.strokeStyle=color;g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(cx,cy,x2,y2);g.stroke()
 }
 function cover(x,y,w,h,col){
   const r=Math.min(h,w)*.88;
   g.save();
   g.beginPath();g.moveTo(x-w+r,y-h);g.arcTo(x+w,y-h,x+w,y+h,r);g.arcTo(x+w,y+h,x-w,y+h,r);
   g.arcTo(x-w,y+h,x-w,y-h,r);g.arcTo(x-w,y-h,x+w,y-h,r);g.closePath();
   g.fillStyle=col;g.fill();g.strokeStyle=col;
   for(const b of [1,2,3]){
     g.globalAlpha*=b===1?.48:.61;g.lineWidth=b;g.stroke()
   }
   g.restore()
 }
 function eye(x,side){
   const far=j===1&&side>0;
   const dir=-side;
   const scale=profile?.66:far?.68:1;
   const w=(girl?8.6:7.6)*scale;
   const h=H===2?11.9:11.1;
   const plate=far?bridge.map(q=>q*.96):bridge;
   const skinPaint=g.createLinearGradient(x,ey-h,x,ey+h+2);
   skinPaint.addColorStop(0,shade(plate,.98));skinPaint.addColorStop(1,shade(cheek,far?.96:1));
   if(shut||sore||happy){
     const lash=girl&&!far;
     cover(x+(lash?side*2.4:0),ey,w+(lash?3.9:1.1),h+.6,skinPaint);
     if(lash)cover(x+side*(profile?7:10),ey-5,5.6,5.2,skinPaint);
     if(sore){
       const a=x+w*dir*.7,b=x-w*dir;
       curve(b,ey-4,x,ey-2.6,a,ey+1,3.4,tint);
       curve(b,ey+6,x,ey+2,a,ey+1,3.4,tint)
     }else{
       const y=ey+(sleepy?4:2);
       curve(x-w,y,x,y+(happy?-9:5),x+w,y,3.3,'#241b1c');
       if(lash)curve(x+side*w*.7,y+1,x+side*(w+2),y+1,x+side*(w+4),y-2,2.4,tint);
     }
   }
   if(!shut&&!sore&&!happy){
     const startled=shocked||panic;
     const ew=scale*(girl?7.05:5.98)*(startled?1.14:1),eh=startled?11.1:angry?9.45:10.45;
     const glossy=g.createRadialGradient(x-1.8,ey-5,1,x,ey-4,eh*1.2);
     glossy.addColorStop(0,startled?'#3d2428':'#503b35');
     glossy.addColorStop(1,'#1b1418');
     oval(x,ey,ew,eh,glossy);
     oval(x-1.2,ey-4.2,(startled?2.5:1.65)*scale,startled?2.96:1.9,'#fff9e2',startled?.96:.70);
     if(startled)oval(x+1.9,ey+5,1.1*scale,1.4,'#bfa09e',.79)
   }
   if(angry||sore||sad||panic){
     const worry=sad||panic;
     const middle=profile?x-1:x+(girl?0:-dir*2.2);
     const by=ey-(H===2?22:H===12?18:H===11?21:H===7?18:20);
     const hair=girl?[56,33,32]:tone(middle,by-1);
     const color=shade(hair,.81);
     const span=(girl?10.4:11.85)*(far?.66:profile?.63:1);
     const tuck=girl&&side<0&&H!==11&&H!==7?(profile?1:j===1?.81:.58):far?.08:0;
     const edge=middle+side*span*(1-tuck),inner=middle-side*span;
     const fill=shade(bridge,far?.951:.977);
     // Follow the curved arch so that the outer brow still meets the hairline.
     const floor=by+(H===2&&!j?.5:0);
     g.save();
     if((girl&&side<0&&H!==7)||far||profile){
       const slope=profile?.52:j===1?.65:1;
       const trim=H===11?10:H===9?6.9:H===5?3:j===1?2.3:3.6;
       const left=girl&&side<0&&H!==7?x-(profile?2:trim):x-27;
       const right=profile?x+5.1:far?x+(girl?3.55:5.25):x+27;
       g.beginPath();g.moveTo(left+slope*10,by-10);g.lineTo(right-3,by-10);g.lineTo(right+3.6,by+14);g.lineTo(left-slope*14,by+14);g.closePath();g.clip()
     }
     const outer=edge+side*(girl?.7:1.1);
     const top=by-(girl?1:2.4);
     const reach=inner-side*(girl?.2:-1);
     curve(reach,floor,middle,top-5,outer,floor+(girl?1.5:2.8),girl?8:11.2,fill);
     if(!girl)oval(middle,top+1,span*.94,5.5,fill);
     const ax=edge-side,ay=by+(worry?5.9:-2), bx=inner+side, bey=by+(worry?-2:7.5);
     const weight=girl?3.3:6.9;
     curve(ax,ay,middle,by-1,bx,bey,weight,color);
     if(!girl)curve(ax,ay-1,middle,by-2,bx,bey-1,weight*.48,'rgba(255,225,185,.11)');
     g.restore();
   }
   if(sad&&(side<0||profile)){
      const x0=x-w*.73,y0=ey+8.6;
      g.fillStyle='#8cdcf5';g.beginPath();g.moveTo(x0,y0);g.bezierCurveTo(x0-8,y0+13,x0+7,y0+13,x0,y0);g.fill();
      oval(x0-.6,y0+6,1.1,1.5,'white',.86)
   }
   if(happy){
     oval(x,ey+12,w*1.25,4.3,'#ff6471',.18)
   }
 }
 eye(lx,-1);
 if(rx)eye(rx,1);
 if(mood!=='blink'){
   g.save();
   g.translate(mx-(profile?1:0),my+(!girl?1:0));
   g.scale(profile?.36:j===1?.80:1,1);
   const lip=shade(tone(mx-(profile?6:j===1?14:16),my),1.005);
   if(girl)cover(0,0,profile?16:14,4.4,lip);
   else if(!bareJaw) {
     // Inner lip opening sits just below the moustache.
     const fill=shade(cheek,.97);
     g.fillStyle=fill;
     g.beginPath();g.moveTo(-16.1,-5.2);g.quadraticCurveTo(0,-2.4,16.1,-5.2);
     g.bezierCurveTo(18,1.5,12,6,0,6);g.bezierCurveTo(-12,6,-18,1.5,-16.1,-5.2);g.fill();
     curve(-15,-4.9,0,-2.6,15,-4.9,1.15,'rgba(67,30,13,.21)')
   }
   if(profile)g.rotate(-.22);
   if(mouthOpen){
     const h=shocked?7.8:happy?6.8:6.35, a=shocked?7.7:panic?11.1:sore?10:happy?12.4:9.5;
     g.save();
     g.fillStyle='#481c1d';g.beginPath();
     if(happy){
       g.moveTo(-a,-3.4);g.quadraticCurveTo(0,-1.4,a,-3.4);g.bezierCurveTo(a*.66,10,-a*.66,10,-a,-3.4)
     }else if(sore||panic){
       g.moveTo(-a,2.9);g.bezierCurveTo(-a,-8,a,-8,a,2.9);g.quadraticCurveTo(0,1,-a,2.9);
     }else g.ellipse(0,0,a,h,0,0,Math.PI*2);
     g.closePath();g.fill();g.strokeStyle="#57212a";g.lineWidth=1.3;g.stroke();g.clip();
     if(!sore)oval(1,h+1,a*.84,h*.73,'#ee7c77');
     if(happy||sore||mood==='bite'){
       g.fillStyle='#fff2df';g.fillRect(-a,-h,a*2,h+(happy||sore?0:-3.3));
     }
     g.restore()
   }else if(mood==='chew'){
     curve(-6,.3,-2,3.8,3,.1,2.5,tint);
     curve(5,-2,8,0,6,2,1.7,'#713c28');
     oval(-13,-.4,5,3.2,'#f87762',.21)
   }else if(mood==='sip'||sleepy){
     oval(0,.4,sleepy?4:3.1,sleepy?4.9:3.4,'#421e20');
   }else{
     curve(-9,2.1,0,sad?-5.8:-1,9,angry?.4:2.1,2.8,'#542926')
   }
   g.restore()
 }
 if(panic){
   const bx=lx-14,by=ey-20;
   g.fillStyle='#a2ecfe';g.beginPath();g.moveTo(bx,by-7);g.bezierCurveTo(bx-14,by+12,bx+7,by+15,bx,by-7);g.fill();oval(bx-3,by+3,1.4,2,'#fff',.9)
 }
 g.restore()
};
})();

;
// The contact point at the lips is (0,0). The caller rotates the prop as a unit
// and places the hand at (0,mealGrip(code)). Never erase pixels on the underlying face.
(() => {
  const grips = {
    water:40, soda:36, coffee:37, slushie:45, energy_drink:39,
    sandwich:32, chips:23, chips_bag:43, energy_bar:34, hot_dog:36,
    candy_bar:34, donut:33, jerky:33
  };
  const paths = new Map();
  const size = {M:2,L:2,Q:4,C:6,Z:0};
  function commands(d) {
    let cached = paths.get(d);
    if (cached) return cached;
    const t = d.trim().split(/\s+/);
    cached = [];
    for (let i=0; i<t.length;) {
      const op=t[i++], n=size[op];
      if(n==null) throw new Error('Invalid path command '+op);
      cached.push([op,...t.slice(i,i+n).map(Number)]);
      i+=n;
    }
    paths.set(d,cached);
    return cached;
  }
  globalThis.mealGrip = code => Object.prototype.hasOwnProperty.call(grips,code) ? grips[code] : 32;
  globalThis.drawMeal = function drawMeal(g,code,phase=0,angle=0) {
    if (!Object.prototype.hasOwnProperty.call(grips,code)) return;
    const bite=phase>=.70?2:phase>=.40?1:0;
    const consumed=Math.max(0,Math.min(1,(phase-.36)/.34));
    const ink='rgba(53,34,27,.67)', light='rgba(255,255,246,.73)', shade='rgba(69,27,15,.28)';
    g.save();
    g.lineJoin='round';g.lineCap='round';
    function paint(fill,stroke,width=1.2) {
      if(fill) {g.fillStyle=fill;g.fill()}
      if(stroke) {g.strokeStyle=stroke;g.lineWidth=width;g.stroke()}
    }
    function shape(d,fill,stroke,width) {
      g.beginPath();
      for (const [op,x,y,a,b,r,s] of commands(d)) {
        if(op==='M')g.moveTo(x,y);
        else if(op==='L')g.lineTo(x,y);
        else if(op==='Q')g.quadraticCurveTo(x,y,a,b);
        else if(op==='C')g.bezierCurveTo(x,y,a,b,r,s);
        else g.closePath();
      }
      paint(fill,stroke,width);
    }
    function line(d,stroke,width=1.3){shape(d,null,stroke,width)}
    function oval(x,y,w,h,fill,stroke,width) {
      g.beginPath();g.ellipse(x,y,w,h,0,0,Math.PI*2);paint(fill,stroke,width)
    }
    function box(x,y,w,h,r,fill,stroke,width){
      const u=x+w,v=y+h;
      g.beginPath();g.moveTo(x+r,y);g.lineTo(u-r,y);g.quadraticCurveTo(u,y,u,y+r);
      g.lineTo(u,v-r);g.quadraticCurveTo(u,v,u-r,v);g.lineTo(x+r,v);
      g.quadraticCurveTo(x,v,x,v-r);g.lineTo(x,y+r);g.quadraticCurveTo(x,y,x+r,y);
      g.closePath();paint(fill,stroke,width);
    }
    function grad(x,y,X,Y,...colors) {
      const p=g.createLinearGradient(x,y,X,Y);
      colors.forEach((c,i)=>p.addColorStop(i/(colors.length-1),c));return p;
    }
    function horiz(r,...colors){return grad(-r,0,r,0,...colors)}
    function vert(a,b,...colors){return grad(0,a,0,b,...colors)}
    // An inward scallop at the contact point. A later bite takes a larger piece.
    function cut(type) {
      if(!bite) return;
      const edge = type==='triangle'
        ? 'M -45 -12 L -13 -12 L -12 7 Q -10 12 -6 11 Q -4 15 0 12 Q 5 14 6 10 Q 11 10 11 6 L 13 -12 L 45 -12'
        : type==='bar'
        ? 'M -45 -12 L -18 -12 L -16 3 Q -12 8 -8 5 Q -5 10 -1 7 Q 3 11 6 6 Q 11 8 14 3 L 15 -12 L 45 -12'
        : 'M -45 -12 L -12 -12 L -11 2 Q -11 7 -7 6 Q -4 11 0 8 Q 4 11 8 6 Q 12 6 12 2 L 13 -12 L 45 -12';
      const dx=bite===2 ? -1.5 : 0,dy=bite===2?(type==='triangle'?5:4.5):0;
      g.translate(dx,dy);
      shape(edge+' L 45 80 L -45 80 Z');g.clip();
      g.translate(-dx,-dy);
      return () => {
        g.save();
        g.translate(dx,dy);
        const ridge=type==='triangle'
          ? 'M -11 9 Q -10 12 -6 11 Q -4 15 0 12 Q 5 14 6 10 Q 10 10 11 8'
          : 'M -10 5 Q -9 7 -7 6 Q -4 11 0 8 Q 4 11 8 6 Q 10 6 11 5';
        line(ridge,type==='triangle'?'#e4a456':'#ffdf95',3.2);
        line(ridge,type==='triangle'?'#b26a32':'#b4534b',1.2);
        g.restore();
      };
    }
    const silver=horiz(14,'#77808c','#eaeeeb','#fbfff9','#c4ced1','#77808d');
    switch(code) {
      case 'water': {
        const glass=horiz(12,'#5889a4','#bce4ef','#e4fafa','#9cd1df','#4584a5');
        const body='M -6 2 L 6 2 L 6 10 C 6 14 12 14 12 21 L 12 47 Q 12 54 7 53 Q 3 56 0 53 Q -3 56 -7 53 Q -12 54 -12 47 L -12 21 C -12 14 -6 14 -6 10 Z';
        shape(body,glass,'#365c78');
        g.save();g.clip();
        const at=17+22*consumed;
        g.translate(0,at);
        shape('M -14 1 Q -9 -2 0 0 Q 8 2 14 -1 L 14 44 L -14 44 Z',
          horiz(12,'#187db5','#54cfef','#2fb5e8','#137dc1','#116fa6'));
        line('M -14 1 Q -9 -2 0 0 Q 8 2 14 -1','#b9f9fa',1.35);
        oval(6,6,1.3,1.6,light);oval(2,4,.9,1.1,light);g.restore();
        for(const y of [21,40,45]){g.save();g.translate(0,y);line('M -10 0 Q 0 4 10 0','#195c8322',2.5);line('M -10 0 Q 0 4 10 0',light,.85);g.restore()}
        shape('M -12 24 Q 0 27 12 24 L 12 36 Q 0 39 -12 36 Z',horiz(12,'#2995a0','#7ee1ce','#57c9db','#198eab'),'#135e83',.7);
        shape('M -11 30 C -2 35 2 24 11 28 L 11 32 C 2 28 -3 39 -11 33 Z','#ecfffb');
        line('M -4 12 Q -9 16 -9 19 M -9 23 L -9 34 M -9 40 L -9 46',light,2.4);
        box(-7,5,14,3,1,'#147ab8','#20547b',.8);
        oval(0,2,6.5,2.2,glass,'#2c6279',1);oval(0,1.8,4.3,1.1,'#286180');
        break;
      }
      case 'soda': case 'energy_drink': {
        const boost=code==='energy_drink',h=boost?52:45;
        const colors=boost?['#111a20','#465066','#2a3143','#171b2b','#111424']:['#ae2134','#fa6753','#ee382f','#c32532','#8e1933'];
        g.scale(boost?.89:1,h/45);
        oval(0,41,11,3.7,silver,ink);
        shape('M -11 3 L 11 3 L 13 8 L 13 39 Q 13 44 0 43 Q -13 44 -13 39 L -13 8 Z',horiz(13,...colors),ink);
        if(boost){
          shape('M -13 13 L -5 9 L -9 19 L 3 10 L 0 19 L 13 10 L 13 15 L 3 23 L 7 14 L -13 29 Z',
            horiz(13,'#71b40b','#d4ff45','#8edf18'));
          shape('M -13 31 L 0 20 L -3 29 L 13 18 L 13 22 L -11 38 L -6 28 Z','#85cc14');
          line('M -5 10 L -11 16 M 13 25 L 1 34','#dbff7e',1);
        } else {
          shape('M -13 21 C -4 25 5 6 13 13 L 13 23 C 4 17 -2 35 -13 29 Z','#fff4cf');
          line('M -12 32 C -1 36 6 19 12 26','#ffb454',1.8);
          oval(-3,13,2.5,2.4,'#ffc165');oval(2,10,1.4,1.4,'#ffe7ba');
          oval(4,33,2,2,'#ffc96d');oval(9,31,1.1,1.1,'#fff9ca');
        }
        line('M -10 9 L -10 36','rgba(255,255,255,.31)',2.1);
        oval(0,3.3,11.4,3.4,silver,'#5a5661',1);
        oval(-1,2.5,4,1.65,'#34303d');oval(3,4.1,2.9,1.4,'#c2c9c8','#727481',.8);
        break;
      }
      case 'coffee': {
        shape('M -14 6 L 14 6 L 10 45 Q 0 49 -10 45 Z',horiz(14,'#b5a78d','#fffff0','#eadcc2','#b79e78'),ink);
        shape('M -14 15 Q 0 19 14 15 L 12 36 Q 0 40 -12 36 Z',horiz(14,'#804323','#de9858','#b06c33','#713918'),ink,.9);
        line('M -12 18 Q 0 22 12 18 M -10 34 Q 0 38 10 34','#f7c785',1);
        oval(0,27,6.5,6.6,'#f8d992');
        shape('M 1 22 C -5 21 -7 32 -2 31 C 0 27 -2 25 1 22 M 3 23 C 0 25 2 28 0 32 C 6 31 6 24 3 23','#70402c');
        box(-16,5,32,6,2,horiz(16,'#312531','#685554','#302432','#251d22'),ink);
        box(-14,2,28,6,2,'#463538',ink);
        oval(0,3,13.5,3.1,'#786360','#2b2329');oval(0,2.5,4,1.3,'#241e25');
        line('M -12 4 Q -9 6 -6 5 M -14 7 L -7 8',light,1);
        break;
      }
      case 'slushie': {
        line('M 0 1 L 4 8 L 1 28','#923254',4.6);
        line('M 0 1 L 4 8 L 1 28','#ff7fa2',3.1);
        line('M 0 1 L 3 6 M 3 9 L 3 12','#ffede3',1.8);
        const body='M -15 23 L 15 23 L 11 54 Q 0 58 -11 54 Z';
        shape(body,horiz(15,'#72a7b6','#d6f6ff','#b4dfeb','#76a5bb'),ink);
        g.save();g.clip();
        line('M 2 21 L -2 48','#e4809c',3);
        g.translate(0,consumed*15);
        shape('M -16 21 Q -10 19 0 23 Q 10 25 16 21 L 16 58 L -16 58 Z',horiz(15,'#235295','#22d4ee','#00a3c9','#246bb1'));
        shape('M -16 38 Q -4 42 4 32 Q 10 29 16 31 L 16 60 L -16 60 Z',horiz(15,'#b12367','#ff699b','#ef2e69','#ac2065'));
        line('M -12 40 Q -4 43 4 35 Q 10 31 13 32','#ffc1e8',1.3);
        g.restore();
        shape('M -15 23 C -15 6 15 6 15 23 Z','#cefbffab','#43829c');
        g.save();g.clip();g.translate(0,consumed*10);
        shape('M -14 23 Q -13 15 -7 16 Q -4 11 2 16 Q 7 14 10 18 Q 13 18 14 24 L -14 25 Z',
          vert(13,24,'#5be6ff','#228dd4'));
        g.restore();
        line('M -11 18 Q -9 14 -5 14 M -10 29 L -8 48',light,2.3);
        box(-16,22,32,4,2,'#d5f7f9','#37738d',1.1);
        break;
      }
      case 'sandwich': {
        const edge=cut('triangle');
        shape('M -24 23 L -3 13 L 24 23 L 24 32 Q 24 36 20 36 L -20 36 Q -24 36 -24 32 Z',
          vert(20,36,'#a76429','#f2be6a','#ce702a'),'#875023');
        box(-23,25,46,7,3,'#ffedb4','#dba155',.8);
        shape('M -24 23 L 24 22 L 24 27 L 10 28 L 2 33 L -3 28 L -24 27 Z','#ffb619','#b55c16',1);
        shape('M -24 22 Q -26 27 -19 27 L -9 26 Q -5 29 2 26 Q 4 24 7 26 Q 12 30 22 25 Q 25 23 22 21 Z','#d5533e','#a73d28',1);
        shape('M -24 18 L 24 18 L 27 22 Q 26 26 19 24 Q 13 21 10 25 Q 5 27 0 23 Q -4 22 -8 25 Q -12 27 -18 23 Q -31 26 -24 18 Z',
          vert(17,26,'#d9ef4c','#70ae20','#478020'),'#4a791e');
        shape('M -24 16 L 0 1 L 24 16 L 24 21 Q 22 24 0 23 Q -23 24 -24 21 Z',
          vert(15,23,'#c16b2d','#f9bd64','#c0702b'),'#9e541e');
        shape('M -23 15 L -3 1 Q 0 -1 3 1 L 23 15 Q 27 19 21 19 L -21 19 Q -26 19 -23 15 Z',
          vert(1,19,'#ffefb2','#fff8cc','#ffd780'),'#b77438');
        line('M -17 15 L -1 3 L 2 3 L 16 13','#fffce1',2.4);
        oval(-9,13,1.6,1.1,'#e9b563');oval(6,10,1,1,'#e6ae52');oval(11,15,1.4,.8,'#edb558');
        if(edge)edge();
        break;
      }
      case 'chips_bag': {
        shape('M -21 10 Q 0 2 21 10 L 20 42 L -20 42 Z','#7d2324',ink);
        for(const [x,y,rot] of [[-10,12,-.39],[0,8,.15],[11,11,.55]].slice(0,3-bite)){
          g.save();g.translate(x,y);g.rotate(rot);
          oval(0,0,7,9,vert(-9,9,'#fff6aa','#ffcd42','#ec8c17'),'#af5812',.9);
          line('M -4 -5 Q -1 -8 2 -6','#fff7c9',1.3);g.restore();
        }
        shape('M -23 8 L -17 12 L -11 10 L -4 13 L 2 11 L 9 13 L 16 10 L 22 9 Q 19 30 22 51 L -22 51 Q -19 32 -23 8 Z',
          horiz(23,'#a61d2d','#f7482d','#ed3f22','#c2291c','#8a191b'),ink);
        shape('M -21 25 Q -9 12 10 17 L 20 19 L 20 40 Q 0 49 -21 39 Z',
          horiz(20,'#f0a421','#ffec7e','#ffc238','#ef9c13'));
        oval(-4,29,11,7,'#e78419','#bc5516',1);
        shape('M -9 29 C -8 19 12 18 13 31 Q 6 41 -9 29 Z',
          vert(21,35,'#fff8b0','#ffbc28'),'#d17b16',1.1);
        line('M -4 26 Q 3 22 8 26','#fff7cc',2.1);
        line('M -18 16 L -17 36 M -18 44 L -19 47',light,2);
        line('M -21 47 L 21 47',shade,1.8);
        line('M -20 49 L 20 49','#f55c2f',1);
        break;
      }
      case 'chips': {
        if(bite===2)break;
        cut('round');
        shape('M -10 12 Q -8 0 2 0 C 15 0 16 20 5 25 Q -3 29 -12 18 Q -12 15 -10 12 Z',
          grad(-10,1,10,24,'#fff8ac','#ffd637','#e98913'),'#af5b15');
        line('M -6 14 Q 1 11 6 16 M -3 9 Q 2 7 8 11 M -5 18 Q 0 17 4 20','#d48618',1.2);
        line('M -8 11 Q -6 3 1 3','#fff8c8',2);
        break;
      }
      case 'jerky': {
        cut('bar');
        shape('M -13 8 L -5 4 L 1 13 L 2 28 L 10 40 L -4 42 L -10 32 L -13 19 Z',
          horiz(14,'#722e23','#c6653c','#72271c'),'#6d2a1c');
        line('M -10 11 L -7 26 M -6 7 L -3 16','#ed9861',1.4);
        shape('M -3 1 L 4 0 L 12 4 L 10 13 L 14 22 L 9 33 L 11 39 L 1 43 L -4 38 L -6 29 L -4 13 Z',
          grad(-6,0,12,0,'#873224','#cb6540','#9d3a1e','#70211a'),'#612818');
        line('M -1 6 L 1 14 L -2 23 L -1 29 M 4 3 L 6 12 L 4 17 L 7 23 L 3 34','#ef9860',1.5);
        line('M 8 6 L 7 16 L 10 22 L 7 29 M 2 18 L 1 23 L 3 30','#67221d',1.4);
        break;
      }
      case 'energy_bar': case 'candy_bar': {
        const oat=code==='energy_bar';
        cut('bar');
        if(oat) {
          box(-11,.5,22,35,3,horiz(11,'#b35523','#f5b75e','#db863e','#a64525'),ink);
          for(let j=0;j<5;j++)for(let i=0;i<3;i++){
            const a=(3*j+i)*7;
            oval(-7+i*6.7+(j%2)*1.5,j*4.3+3,1.6+a%3*.4,1.6,['#ffdfa0','#ffe6af','#85442b','#fbd77e','#b44b23'][a%5],shade,.55);
          }
        }else{
          box(-12,0,24,36,3,'#59251d',ink);
          for(const x of [-11,1])for(const y of [1,12]) {
            box(x,y,10,10,2,vert(y,y+10,'#be744b','#91442b','#74331e'),'#4e2119',.9);
            lineAt(x,y);
          }
        }
        function lineAt(x,y){g.save();g.translate(x,y);line('M 2 6 L 2 2 L 7 2','#df9e6d',1.1);g.restore()}
        shape('M -14 18 L -9 21 L -1 16 L 6 20 L 14 15 L 13 32 L -13 32 Z',silver,'#776c72',.85);
        const wrap=oat?horiz(14,'#087076','#36d9bc','#0baa99','#00565c'):horiz(14,'#4b236b','#bd68d8','#9035ae','#4a1f6c');
        shape('M -14 21 L -9 25 L -2 20 L 5 25 L 14 19 L 13 39 L 15 47 L -15 47 L -13 41 Z',wrap,ink);
        shape('M -13 30 L 13 25 L 13 31 L -13 36 Z',oat?'#f8eb96':'#ffe2ad');
        line('M -11 25 L -10 39 M -12 45 L 12 45',light,1.2);
        break;
      }
      case 'hot_dog': {
        cut('bar');
        shape('M -13 8 Q -7 -1 5 2 Q 20 3 19 19 L 18 30 Q 17 45 5 45 Q -18 45 -18 30 L -18 20 Q -17 12 -13 8 Z',
          horiz(19,'#c46921','#ffdc86','#eea739','#ffc060','#a74c1a'),'#894324');
        box(-9,0,18,42,9,horiz(9,'#952926','#f36744','#d73723','#8b241e'),'#8e3623');
        shape('M -7 7 Q -18 6 -19 23 Q -19 42 -7 43 L -5 38 L -6 15 Z',
          horiz(17,'#e48229','#ffdc87','#fdac4a'),'#bd611e',1.2);
        line('M -11 11 Q -16 16 -15 26 M 11 10 Q 15 13 15 18','#ffe5a6',2.4);
        line('M -2 4 C -12 10 13 10 4 16 Q -9 20 -1 23 Q 11 28 1 30 Q -8 32 -2 37','#912c1c',5);
        line('M -2 4 C -12 10 13 10 4 16 Q -9 20 -1 23 Q 11 28 1 30 Q -8 32 -2 37','#ffd134',3.4);
        break;
      }
      case 'donut': {
        const edge=cut('round');
        // Punch the hole by clipping the pastry, keeping the character underneath intact.
        g.beginPath();g.rect(-25,-2,50,48);g.moveTo(6,19);g.ellipse(0,19,6,5,0,0,2*Math.PI,true);g.clip('evenodd');
        oval(0,21,22,20,vert(1,42,'#ffeeaa','#cc6b2e','#ffbd58','#b95621'),'#843b22');
        oval(0,18,22,18,vert(0,36,'#ffe288','#ffb860','#dc7c2f'),'#984022');
        shape('M -21 16 C -19 -3 14 -6 20 12 C 24 18 17 20 20 23 Q 21 29 15 28 Q 11 27 9 31 Q 6 35 2 31 Q -1 28 -5 32 Q -11 35 -13 29 Q -21 31 -19 24 Q -24 21 -21 16 Z',
          vert(0,34,'#ffb7d2','#ff79aa','#f15587'),'#b54664',1);
        oval(0,17,7.7,6.7,'#b85626','#b53b61',1);
        line('M -16 11 Q -12 5 -7 5 M 1 3 Q 6 3 10 6 M -5 23 Q 0 27 5 23',light,2.2);
        line('M -15 17 L -12 14 M -5 8 L -3 10 M 11 23 L 15 23 M 3 29 L 6 28','#ffffa6',2.2);
        line('M 12 10 L 15 14 M 0 8 L 4 7 M -11 21 L -9 23','#52e6dc',2.2);
        line('M 11 18 L 14 17 M -16 24 L -14 27 M -5 28 L -2 28','#974169',2.2);
        if(edge)edge();
        break;
      }
    }
    g.restore();
  };
})();

;
// Hat anchors are in each original head's 300 px wide local space.
// Each entry sets crown center x, half-width, forehead and crown top.
(() => {
  const fit = {
    2:[[150,62,46,-7],[141,63,45,-8],[145,62,45,-8],[143,62,45,-8],[149,63,46,-7]],
    3:[[150,58,49,-4],[150,58,49,-4],[155,57,49,-4],[150,60,49,-4],[150,58,49,-4]],
    4:[[150,63,44,-8],[144,64,43,-8],[149,62,42,-8],[142,62,42,-8],[150,64,44,-8]],
    5:[[150,58,53,0],[161,58,53,0],[171,57,53,0],[166,60,53,0],[150,58,53,0]],
    8:[[149,54,43,-6],[140,56,42,-6],[147,55,42,-6],[145,57,42,-6],[149,54,43,-6]],
    9:[[148,62,35,-9],[143,62,36,-9],[146,61,36,-9],[142,62,36,-9],[150,61,35,-9]],
   10:[[149,57,46,-6],[146,58,46,-6],[146,56,46,-6],[145,57,46,-6],[150,57,46,-6]],
   11:[[150,58,39,-7],[150,63,38,-7],[148,60,40,-7],[151,63,40,-7],[150,58,39,-7]]
  };
  // These use the same forehead mounts as the standard headwear. All detail and
  // trim are drawn in local helmet coordinates before the full head is posed.
  globalThis.uniformHat = function uniformHat(g,H,j,hat,o) {
    if (!fit[H] || hat<6 || hat>9) return;
    const [x,w,y,t]=fit[H][j];
    const color = o.hatColor>0 && globalThis.Wardrobe.colors.hatColor[o.hatColor]?.[1];
    const base=parseInt((color || ['#263956','#224261','#f3af25','#c32b34'][hat-6]).slice(1),16);
    const ink='#161d2c', glow='#fff8dc69', shadow='#0d0f1f66', silver='#d6e3e4', gold='#f6ca6c';
    const tint=f=>'rgb('+[16,8,0].map(i=>{const v=(base>>i)&255;return Math.round(f<0?v*(1+f):v+(255-v)*f)}).join(',')+')';
    const gr=(x1,y1,x2,y2,...stops)=>{
      const grad=g.createLinearGradient(x1,y1,x2,y2);
      stops.forEach((s,i)=>grad.addColorStop(i/(stops.length-1),typeof s==='number'?tint(s):s));
      return grad;
    };
    function draw(paint,edge,width,...pts){
      g.beginPath();g.moveTo(pts[0],pts[1]);
      for(let i=2;i<pts.length;){
        const p=pts[i++];
        if(!Array.isArray(p))g.lineTo(p,pts[i++]);
        else if(p.length===4)g.quadraticCurveTo(...p);
        else g.bezierCurveTo(...p);
      }
      if(paint){g.closePath();g.fillStyle=paint;g.fill()}
      if(edge){g.strokeStyle=edge;g.lineWidth=width;g.stroke()}
    }
    const line=(c,r,...p)=>draw(null,c,r,...p);
    function dot(x,y,rx,ry,c,edge=null,width=1){
      g.beginPath();g.ellipse(x,y,rx,ry,0,0,Math.PI*2);g.fillStyle=c;g.fill();
      if(edge){g.strokeStyle=edge;g.lineWidth=width;g.stroke()}
    }
    const arcs=[[16,-5,-5,16],[23,6,-9,6],[26,25,-2,-2],[26,32,26,11],[22,31,31,22]];
    function rim(u){
      const [a,b,c,d]=arcs[j],s=Math.max(0,Math.min(1,(u+60)/120)),q=1-s;
      return q*q*q*a+3*q*q*s*b+3*q*s*s*c+s*s*s*d;
    }
    function ribbon(low,height,fill,stroke,half=62,top=half,shift=0) {
      const p=[];
      for(let i=-60;i<=60;i+=4)p.push(i*top/60,rim(i)+low-height);
      for(let i=60;i>=-60;i-=4)p.push(i*half/60+shift,rim(i)+low);
      draw(fill,stroke,1,...p);
    }
    function crown(wide=61,peak=-53){
      const p=[-wide,rim(-60),[-wide,-27,-45,peak,0,peak],[46,peak,wide,-26,wide,rim(60)]];
      for(let i=60;i>=-60;i-=5)p.push(i*wide/60,rim(i));
      draw(gr(-35,peak,25,24,.32,.12,0,-.24,-.53),tint(-.55),1.2,...p);
      g.save();g.clip();
      draw(gr(-61,0,61,0,'#080b2359','#fffad01c','#00000000','#03061778'),null,0,-80,-70,80,-70,80,42,-80,42);
      g.restore();
    }
    function badge(kind){
      if(j>2)return;
      const bx=[0,39,kind===7?55:58][j];
      const by=rim(bx)-(kind===8?18:kind===6?23:22);
      g.save();g.translate(bx,by);g.rotate([0,-.16,-.17][j]);g.scale([1,.82,.28][j],1);
      if(kind===6){
        const brass=gr(-8,-12,9,14,'#fff6bf','#d59a48','#ffd86a','#ac641e');
        draw(brass,'#211809',1.5,-13,-10,-5,-12,0,-15,5,-12,13,-10,12,2,[12,10,0,15],[-12,10,-12,2]);
        draw('#173255','#ffeeac',1,-9,-7,0,-11,9,-7,8,2,[7,7,0,11],[-9,6,-9,1]);
        const star=[];for(let i=0;i<10;i++){const a=i*Math.PI/5,r=i%2?3.7:7.5;star.push(Math.sin(a)*r,-Math.cos(a)*r)}
        draw(gold,null,0,...star);dot(0,0,2,2,'#fff8c3');
      }
      if(kind===7){
        dot(0,0,16,16,ink);
        dot(0,0,14,14,'#f4fbf9','#28cec1',2);
        draw('#078f95',null,0,-4,-10,4,-10,4,-4,10,-4,10,4,4,4,4,10,-4,10,-4,4,-10,4,-10,-4,-4,-4);
      }
      if(kind===8){
        draw('#45291d',ink,1,-18,-11,-9,-20,0,-23,9,-20,18,-11,17,9,[0,20,-17,9]);
        draw('#a52824','#ffdc76',2,-14,-9,-8,-16,0,-19,8,-16,14,-9,13,7,[0,15,-13,7]);
        draw('#fff4c0',null,0,-7,3,[-10,-3,-3,-5,-5,-10],[-1,-9,0,-5,0,-5],[4,-9,3,-14,3,-14],[14,-4,9,9,0,8],[-5,8,-7,3]);
        draw('#f09820',null,0,-3,6,[-4,2,1,1,1,-4],[8,5,2,10,-3,6]);
      }
      g.restore();
    }
    function officer(){
      const a=rim(-60),b=rim(60);
      const edge=j===0?-58:-54;
      draw(gr(-55,-50,37,13,.25,.1,0,-.19,-.52),tint(-.52),1.4,
        -59,a-3,-70,a-25,[-83,-37,-41,edge,0,edge],[47,edge,82,-32,70,b-25],59,b-3,0,rim(0)-4);
      draw(gr(-4,edge,0,-28,.23,.05,-.19),tint(-.37),1,
        -69,a-29,[-66,-50,-21,edge,0,edge],[47,edge,68,-35,69,b-29],[34,rim(26)-44,-33,rim(-27)-43,-69,a-29]);
      line('#cee6ff55',1.4,-65,a-26,[0,rim(0)-58,65,b-26]);
      ribbon(1,16,gr(-60,-20,59,0,'#0b0d18','#303746','#181e2a','#080b14'),ink,61,63);
      ribbon(-6,3,gr(-60,0,60,0,'#986738','#ffe6a9',gold,'#bf8838'),null,62,62);
      for(const px of [[-52,52],[-19],[18],[51],[]][j]){
        dot(px,rim(px)-5,4,4,gold,'#5f4c2f');dot(px-1,rim(px)-6,1.3,1.3,'#fff7d7');
      }
      if(j===3){
        draw('#111923',ink,1,57,rim(57)-5,[67,-3,78,2,80,7],[70,4,63,9,58,rim(57)]);
        line('#657180',1,61,4,[73,-1,78,6]);
      }
      if(j<3){
        const a=[-53,-12,20][j],b=[52,83,88][j],d=[0,1,-1][j],r=rim(a);
        draw(gr(a,d-9,b,d+14,'#293445','#0c131e','#3e4956','#070d17'),ink,1.5,
          a,r,[a+7,d-13,b-18,d-13,b,d-3],[b+3,d+4,b-4,d+7,b-10,d+6],[(a+b)/2,d-1,a+9,r+4,a,r]);
        line('#d3e6f982',1.4,a+6,r-2,[(a+b)/2,d-13,b-6,d-2]);
      }
      badge(6);
    }
    function medic(){
      const rear=[0,-51,-62,-41,0][j];
      if(j===1||j===2){
        draw(tint(-.1),tint(-.45),1,rear+4,12,rear-13,31,rear-20,19,rear-12,10);
      }
      crown(62,-50);
      for(const n of [-51,-33,30,49]){
        line(shadow,1,n*.4,-46,[n*.95,-33,n,rim(n)-4]);
        line('#eaffff2b',1.25,n*.4+2,-46,[n*.95+2,-33,n+2,rim(n)-4]);
      }
      ribbon(1,15,gr(-60,0,60,0,-.24,.12,-.04,-.37),tint(-.56));
      ribbon(-3,2,'#40c8bc',null);
      if(j>=2){
        const r=rim(rear)-4;
        draw(tint(-.21),tint(-.58),1,rear,r,rear-12,r+15,rear-4,r+16,rear+1,r+6,rear+7,r+19,rear+12,r+15);
        dot(rear,r,7,6,tint(.05),tint(-.41));
      }
      badge(7);
    }
    function fire(){
      const offset=[0,-5,-9,-6,0][j];
      crown(63,-53);
      for(const k of [-38,0,38]){
        const px=k*.5+[0,13,27,13,0][j];
        line(tint(-.44),8,px*.22,-52,[k*.98,-46,k+1,rim(k)-9]);
        line(tint(.24),5,px*.22-1,-53,[k*.98-1,-46,k,rim(k)-9]);
      }
      ribbon(4,17,ink,tint(-.54),65,64);
      for(let u=-49;u<60;u+=24){
        draw('#fbf57b','#fffdda',.8,u-7,rim(u-7)-10,u+7,rim(u+7)-10,u+7,rim(u+7)-4,u-7,rim(u-7)-4);
      }
      ribbon(8,7,ink,'#263039',76,70,offset);
      ribbon(5,10,gr(-50,-4,47,12,.19,.35,0,-.27),tint(-.48),76,65,offset);
      badge(8);
    }
    function boxing(){
      crown(64,-53);
      const shell=gr(-55,-17,51,14,-.25,.28,0,-.15,-.53);
      const a=rim(-60),b=rim(60);
      if(j!==0){
        const edge=[0,-20,18,50,65][j];
        const base=rim(edge);
        draw(shell,tint(-.58),1.4,-62,a-14,[-74,a+58,-51,72],[edge-12,82,edge,67],edge,base-10);
        line(ink,4,-59,60,[-24,89,edge-3,66]);
        if(j>1){
          const l=[0,0,-54,-29,0][j];
          draw('#20212c',ink,1,l-6,9,l+6,9,l+8,73,l-8,73);
          for(let k=9;k<=60;k+=13){
            line('#d2d7d6',2.4,l-8,k,l+8,k+9);line('#e2e6dc',2,l+8,k,l-8,k+9);
          }
        }
      }
      ribbon(7,31,shell,tint(-.54),64,61);
      ribbon(7,3,ink,null,64,64);
      ribbon(-20,2,glow,null);
      for(const px of [[-54,54],[-40],[-1],[35],[-54,54]][j]){
        const wide=j===0||j===4?14:23;
        const center=[46,46,47,46,46][j];
        g.save();g.translate(px,center);g.scale(wide/22,1);
        draw(gr(-13,-36,13,28,.23,.03,-.17,-.42),ink,1.7,-17,-37,[-24,-24,-25,4,-19,19],[-16,34,8,35,17,24],[25,9,23,-24,16,-36],[-1,-45,-17,-37]);
        line(glow,2,-16,14,[-24,-25,-10,-33]);
        dot(0,-1,13,17,tint(-.46));dot(0,-1,10,13,ink,'#331520');
        for(let n=-1;n<=1;n++)line('#684a4c',1.4,n*4-1,-7,n*4+1,6);
        g.restore();
      }
      if(j<2){
        const px=j===0?0:36,py=rim(px)-9;
        g.save();g.translate(px,py);g.rotate(-j*.2);g.scale(j===1?.75:1,1);
        draw('#f5e7d3',ink,1,-15,-8,15,-8,15,8,-15,8);
        for(const k of [-8,-2,4])draw('#272d39',null,0,k-3,4,k+1,-4,k+5,-4,k+1,4);
        g.restore();
      }
    }
    g.save();g.translate(x,y);g.scale(w/60,(y-t)/53);g.lineJoin='round';g.lineCap='round';
    [officer,medic,fire,boxing][hat-6]();
    g.restore();
  };
})();

;
// Side seams and cuffs authored in the five local views of each source patch.
// Draw these while the garment is still flat so trim follows knees and ankles.
;(()=>{
 const seams=[
  [[111,104,101,193,196,197],[127,121,112],[165,160,153],[175,178,181],[110,103,101,190,195,197]],
  [[112,104,98,188,195,201],[126,117,108],[165,157,147],[175,176,178],[111,103,97,189,195,202]]
 ];
 const cuffs=[
  [[94,148,208],[96,148,203],[122,185],[95,147,201],[91,149,207]],
  [[87,149,213],[92,150,208],[116,182],[83,137,195],[84,149,214]]
 ];
 const hem=[
  [[92,149,207],[95,155,203],[111,190],[94,139,205],[92,150,208]],
  [[88,149,211],[93,156,209],[111,192],[95,147,210],[88,150,211]]
 ];
 globalThis.uniformLegs=function uniformLegs(g,k,j,o){
   if(o.legs<9||o.legs>12||j<0||j>4)return;
   const f=k%2, police=o.legs===9, medic=o.legs===10, fire=o.legs===11, ring=o.legs===12;
   const waist=ring?(f?20:50):(f?36:61), end=ring?(f?103:124):(f?163:168);
   const drop=Math.max(0,1-(o.wear||0)*.085);
   const navy='#151e32',shadow='#0c1120',gold='#ffd56c',red='#bd2036';
   function gradient(a,b,colors){
     const grad=g.createLinearGradient(a,0,b,0);
     colors.forEach((c,i)=>grad.addColorStop(i/(colors.length-1),c));return grad
   }
   function arc(x,y,u,v,z,w,color,width){
     g.strokeStyle=color;g.lineWidth=width;
     g.beginPath();g.moveTo(x,y);g.quadraticCurveTo(u,v,z,w);g.stroke()
   }
   function patch(x,y,w,h,r,c){
     g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);
     g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath();g.fillStyle=c;g.fill()
   }
   g.save();
   g.globalCompositeOperation='source-atop';
   g.lineCap='butt';
   const edges=(ring?hem:cuffs)[f][j];
   const side=j===2;
   const top=seams[f][j];
   // Preserve the waist and seams of the supplied cloth. Reduce the relief of
   // the workwear knee pieces under the pressed trousers.
   for(let i=1;i<edges.length;i++){
     const a=edges[i-1],b=edges[i],mid=(a+b)/2;
     g.save();g.beginPath();g.rect(a,waist-1,b-a,end-waist+1);g.clip();
     g.globalAlpha=(police?.83:medic?.49:ring?.78:.18)*drop;
     g.fillStyle=gradient(a,b,fire?['#6e4228','#dbab6d','#eec480','#a0734a','#614227']:
       ring?['#131421','#262637','#343446','#191926','#070813']:
       ['#0c1728','#1f3451','#304966','#1c2b45','#0c1629']);
     g.fillRect(a,waist-1,b-a,end-waist+1);
     g.restore();
     if(police){
       const tilt=i===1?5:-4;
       arc(mid+tilt,waist+12,mid+1,115,mid-2,end-1,'#0b142949',2.9);
       arc(mid+tilt-1,waist+12,mid,115,mid-3,end-1,'#c9e2ff40',1.1);
       g.fillStyle='#102039bb';g.fillRect(a,end,b-a,10);
     }
     if(medic||fire){
       let sy=fire?(f?147:151):(f?143:148);
       const silver=gradient(a,b,['#676f7d','#dbe7e4','#fffef0','#cad9d8','#728089']);
       const tape=gradient(a,b,fire?['#90711a','#f7dc3c','#fff667','#efd623','#99822d']:['#066268','#0ebdb7','#51e9e2','#048e94','#17484e']);
       g.save();g.globalAlpha=drop;
       for(const [dy,col,width] of [[0,shadow,18],[0,tape,15],[0,silver,7],[-3,'#ffffffe0',.85],[7,'#fffad484',1]]){
         arc(a,sy+dy,mid,sy+5+dy,b,sy+dy,col,width)
       }
       if(fire){g.fillStyle='#282933b3';g.fillRect(a,end,b-a,10)}
       g.restore()
     }
   }
   // Vertical piping is visible on both sides in front and back views.
   for(let n=0;n<top.length;n+=3){
     let [x,c,b]=top.slice(n,n+3);
     if(ring){
       const sideX=[[111,188],[123],[152],[178],[111,188]][j][n/3];
       x=sideX;c=x+(n>0||j===3?4:side?0:-5);b=c+(c-x)*.64;
     }
     const y1=ring?end-8:end;
     function stripe(col,w,off=0){arc(x+off,waist-2,c+off,(waist+y1)/2,b+off,y1,col,w)}
     g.save();g.globalAlpha=drop;
     if(police){stripe(shadow,8);stripe('#547eb2',5.6);stripe('#a7d6f5',1.25,-1.45)}
     if(ring){stripe(gold,14);stripe(red,11);stripe('#ff8075',1.3,-3.5)}
     if(medic||fire){
       arc(x,waist,c,76,(c+x)*0.5,96,'#28190f63',1.6);
       const size=f?(side?28:(j===0||j===4)?16:23):side?32:(j===0||j===4)?22:32;
       const yy=f?68:88,xx=f?(c+x)/2-size*.5:[[99,179],[110],[153],[168],[97,181]][j][n/3];
       const flap=fire?'#80512d':'#1e344c',base=fire?'#ab7948':'#273e5b';
       patch(xx-1,yy+2,size+2,33,3,'#0d132678');
       patch(xx,yy,size,32,2,base);
       patch(xx+2,yy+11,size-4,18,2,flap);
       patch(xx+2,yy+11,size-5,17,2,base);
       patch(xx,yy,size,10,2,flap);
       patch(xx+.7,yy+.8,size-1.4,6.8,1.4,fire?'#c7975c':'#385170');
       patch(xx+size/2-1.3,yy+3,2.6,2.6,1.3,'#171c27');
       if(medic){
         patch(xx+size*.5-5,yy+15,10,10,2,'#118f99');
         g.fillStyle='#e3fffa';g.fillRect(xx+size*.5-1,yy+16.5,2,7);g.fillRect(xx+size*.5-3.5,yy+19,7,2);
       }
     }
     g.restore()
   }
   if(ring){
     // Elastic waist, piping, gold token and a pair of curved satin hems.
     g.globalAlpha=drop;
     g.fillStyle=gradient(102,199,['#6f1429','#ea3544','#ca1a31','#721527']);
     g.fillRect(90,waist-1,128,16);
     g.fillStyle=gold;g.fillRect(90,waist+12,128,2.7);
     g.fillStyle='#5a182870';
     for(let x=92;x<206;x+=4)g.fillRect(x,waist,1,10);
     if(j===0||j===1){
       const mid=j===0?150:169;
       patch(mid-10,waist,20,14,2,gold);patch(mid-8,waist+1,16,11,1,shadow);
       g.fillStyle=gold;g.beginPath();g.moveTo(mid,waist+2);g.lineTo(mid+5,waist+6);g.lineTo(mid,waist+11);g.lineTo(mid-5,waist+6);g.fill()
     }
     for(let i=1;i<edges.length;i++){
       const a=edges[i-1],b=edges[i],mid=(a+b)*.5;
       const slope=(j===1||j===3)?((i===1)?4:-4):0;
       const y=end-(f?15:14.5),h=(j===2?2:6);
       for(const [dy,col,w] of [[0,'#8c162d',18],[0,red,15.3],[-6,gold,2.6],[5,gold,2.3],[1,'#f35450',1]]){
         arc(a,y+dy-slope/2,mid,y+dy+h,b,y+dy+slope/2,col,w)
       }
     }
   }
   g.restore()
 }
})();

;
// Fitted service workwear. Coordinates are local to each 300 x 210 upper-body sprite.
// Details are part of the cloth before the rig extracts the moving arms.
globalThis.uniformTop=function uniformTop(g,k,j,o){
 if(o.top<9||o.top>12)return
 const f=k%2, police=o.top===9, med=o.top===10, fire=o.top===11, sport=o.top===12
 const ivory='#faf5df'
 g.save()
 g.globalCompositeOperation='source-atop'
 g.globalAlpha*=1-.065*(o.wear||0)
 g.lineJoin='round';g.lineCap='round'
 function path(a){
  g.beginPath()
  for(let i=0;i<a.length;i+=2)if(i===0)g.moveTo(a[i],a[i+1]);else g.lineTo(a[i],a[i+1])
 }
 function poly(color,...a){path(a);g.closePath();g.fillStyle=color;g.fill()}
 function line(color,w,...a){path(a);g.strokeStyle=color;g.lineWidth=w;g.stroke()}
 function dot(x,y,r,color){g.fillStyle=color;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
 function badge(x,y,scale,squash,angle,arm=false){
   g.save();g.translate(x,y);g.rotate(angle);g.scale(scale*squash,scale)
   poly('#060d1d8f',-9,-6,0,-9,9,-6,8,4,5,9,0,12,-5,9,-8,4)
   poly('#f2bd49',-8,-7,0,-9,8,-7,7,3,4,7,0,10,-4,7,-7,3)
   poly(arm?'#233b62':'#c5802a',-6.5,-5.5,0,-7.3,6.5,-5.5,5.5,3,0,8,-5.5,3)
   line('#ffe399',1.2,-6,-6,0,-8,6,-6)
   poly('#ffe59a',0,-5,1.6,-1.6,5.5,-1.4,2.4,1.4,3.5,5.2,0,3.2,-3.5,5.2,-2.4,1.4,-5.5,-1.4,-1.6,-1.6)
   dot(0,0,1.55,arm?'#799abb':'#2c4a70')
   g.restore()
 }
 function pulse(x,y,scale,squash,angle){
   g.save();g.translate(x,y);g.rotate(angle);g.scale(scale*squash,scale)
   dot(0,.9,10.8,'#053642a8');dot(0,0,10,ivory);dot(0,0,8.5,'#087273')
   line('#fffdf3',1.8,-8,0,-4,0,-2,-4.8,1.3,5,3.5,-1.7,4.5,0,8,0)
   g.restore()
 }
 if(sport){
   // At profile the nearer arm covers most of the lower shirt.
   if(j===2) {
     const gap=f?[135,165]:[136,163]
     g.beginPath();g.rect(0,0,gap[0],210);g.rect(gap[1],0,300-gap[1],210);g.clip()
   }
   // Inset side panels, opposing satin piping, and a two-tone bout waistband.
   const [l,r,h,mid,fw]=[
    [[109,191,150,150,1],[114,189,150,164,.82],[119,185,149,191,.36],[110,178,149,137,.78],[109,191,150,149,1]],
    [[112,188,121,150,1],[121,189,121,165,.82],[125,182,122,186,.36],[121,176,122,139,.78],[113,187,122,150,1]]
   ][f][j]
   for(const side of [-1,1]){
     if((j===1&&side===1)||(j===3&&side===-1))continue
     const x=side<0?l:j===3?r-5:r, n=-side, inset=f?11:9
     const y=h-(f?37:52),top=x+n*(j===2?2:j===3?15:inset)
     poly('#151f31dd',top,y,x+n*(j===2?7:18),h-7,x,h,x+n*5,h-27)
     line('#f7ce78',2,top,y,x+n*(j===2?7:18),h-7)
   }
   const b=f?10:13
   poly('#151d2d',l+1,h-b-2,mid,h-b+1,r-1,h-b-2,r+1,h+3,l-1,h+3)
   line('#e3ae44',2,l+1,h-b-1,mid,h-b+2,r-1,h-b-1)
   line('#d5a54d',1.3,l,h-2,mid,h+1,r,h-2)
   if(j<2){
     const x=mid,y=h-(f?4:5)
     poly('#e1b258',x-11*fw,y-5,x+11*fw,y-5,x+10*fw,y+5,x-10*fw,y+5)
     poly('#282736',x-5*fw,y-3,x-1*fw,y,x-4*fw,y+3,x+5*fw,y,x+1*fw,y)
   }
   if(j!==2){
     const y=(j<2?f?74:87:f?64:72)
     g.save();g.translate(mid,y);g.transform(fw,j===1?.08:j===3?-.08:0,0,f?.86:1,0,0)
     // Layered athletic chevrons.
     poly('#172638e8',-22,-8,0,1,22,-8,19,4,0,15,-19,4)
     poly('#fbeabc',-22,-11,0,-2,22,-11,21,-5,0,5,-21,-5)
     poly('#e3ad47',-16,0,0,7,16,0,14,5,0,12,-14,5)
     g.restore()
   }
   g.restore();return
 }
 // Torso boundaries, zipper, back/front patch center, shoulder level, lower hem,
 // then each sleeve center at the shoulder and at the cuff.
 const [l,r,z,m,u,h,sleeves]=[
  [[107,193,150,150,58,164,[[102,80,38],[198,219,38]]],
   [122,195,170,164,58,164,[[110,98,42],[190,211,27]]],
   [124,199,195,181,59,164,[[149,156,48]]],
   [112,187,0,140,57,163,[[117,101,24],[186,201,42]]],
   [106,194,0,150,56,163,[[102,79,37],[198,221,37]]]],
  [[111,189,152,152,41,140,[[107,83,36],[195,215,36]]],
   [123,198,175,167,42,140,[[115,101,39],[191,212,28]]],
   [129,202,198,187,43,139,[[153,157,43]]],
   [110,185,0,137,45,138,[[117,97,23],[183,202,39]]],
   [108,192,0,150,44,139,[[105,82,36],[195,217,36]]]]
 ][f][j]
 const front=j<2,back=j>2
 // Sewn reflective tape wraps around the panel. The three grades model the fabric's
 // dark stitched edge, fluorescent binding, and the retroreflective silver center.
 function tape(a,w){
   g.save();g.lineCap="butt"
   line('#0d1a1e75',w+2,...a)
   line(fire?'#f9dc31':'#a9decb',w,...a)
   line(fire?'#edeeda':'#f3f6e7',w*.43,...a)
   line('#ffffff53',w*.14,...a)
   g.restore()
 }
 g.save()
 if(j===2){
   g.beginPath();g.rect(0,0,127,210);g.rect(f?171:170,0,130,210);g.clip()
 }else if(j===1){
   path([128,55,190,55,196,100,198,169,117,169,123,112]);g.closePath();g.clip()
 }else if(j===3){
   path([113,45,175,45,167,87,182,167,112,167]);g.closePath();g.clip()
 }
 const belt=h-(f?8:9)
 if(police){
   poly('#0d1420e9',l-1,belt-7,m,belt-5,r+1,belt-7,r+1,belt+7,m,belt+8,l-1,belt+7)
   line('#60708c',1,l,belt-6,m,belt-4,r,belt-6)
   for(let x=l+7;x<r-3;x+=24)line('#35485d',3.8,x,belt-6,x,belt+6)
   if(front){
     poly('#b4b3a5',z-8,belt-4,z+8,belt-4,z+8,belt+5,z-8,belt+5)
     poly('#1c2634',z-5,belt-2,z+5,belt-2,z+5,belt+3,z-5,belt+3)
     line('#dad9cd',1.5,z,belt,z+5,belt)
   }
   if(front){
     const x=j===0?z-23:z-19,y=u+17
     line('#0e192e',7,x-8,y,x+8,y)
     line('#ffdf8a',2.9,x-7,y,x+7,y)
     badge(j===0?175:j===1?(f?185:184):191,u+24,.99,j===1?.68:1,j===1?-.06:0)
     for(const s of [-1,1]){
       const x1=z+s*(j===0?17:13)
       line('#101b32',5,x1,u+5,x1+s*14,u-1)
       dot(x1,u+5,1.5,'#efd085')
     }
   }else if(back){
     g.save();g.translate(m,u+32);g.scale(j===3?.74:1,1)
     poly('#0d182ae3',-30,-9,30,-9,30,9,-30,9)
     line('#52627c',1,-29,-8,29,-8)
     for(const s of [-1,1])for(let i=0;i<2;i++)line('#b6cde0',2.1,s*12,-2+i*4,s*24,-2+i*4)
     badge(0,0,.72,1,0)
     g.restore()
   }
 }else{
   const y=h-(f?19:21),cap=u+(f?38:42)
   tape([l-1,y-1,m,y+2,r+1,y-1],fire?12:9)
   tape([l,cap-1,m,cap+2,r,cap-1],fire?10:7)
   if(front||j===2){
     const x=j===0?z:j===1?z-1:z-2, slope=j===0?0:j===1?4:7
     line(fire?'#684327':'#074e56',5,x-slope,u+11,x,cap+1,x+1,h-2)
     line(fire?'#eed5a6':'#98d8ca',1.2,x-slope-1,u+11,x-1,cap+1,x,h-2)
     if(fire&&front)for(let i=0;i<3;i++){
       const bx=x-(i===0?slope*.4:0),by=u+22+i*(f?23:25)
       line('#47382a',5,bx-6,by,bx+6,by)
       line('#d8c39e',2,bx-2,by,bx+4,by)
     }
     if(med&&front)pulse(j===0?175:j===1?(f?185:184):191,u+22,.93,j===1?.7:1,0)
     if(front){
       const x=j===0?z-23:z-19
       line('#14262bba',5,x-8,u+15,x+8,u+15)
       line(ivory,2,x-6,u+15,x+6,u+15)
     }
   }else{
     const y1=u+18
     if(fire){
       const span=(r-l)*.32
       for(const side of [-1,1])tape([m+side*span,y1-9,m+side*(span-6),cap-2],9)
       poly('#423b33',m-15,y1-6,m+15,y1-6,m+15,y1+7,m-15,y1+7)
       for(let i=-1;i<=1;i++)line('#f5dc79',2,m+7*i-2,y1+3,m+7*i+2,y1-3)
     }else pulse(m,y1,1.48,j===3?.78:1,0)
   }
 }
 g.restore()
 // Shoulder patches and cuffs follow the sleeve angle for both source bodies.
 for(const [a,b,w] of sleeves){
   if(w<29&&police)continue
   const x=(y)=>a+(b-a)*(y-u)/(h-u-16)
   const angle=-Math.atan2(b-a,h-u-16)
   const ax=x(u+25)+(j===0||j===4?(a<150?3:-3):0),ay=u+25
   const band=(y,wide)=>{
    const dx=(w*.47)*Math.cos(angle),dy=(w*.47)*Math.sin(angle)
    if(w<29){
      const start=j===1?r+1:l-1
      tape([start,y+(j===1?0:1),x(y)+(j===1?16:-16),y-4],wide)
    }else tape([x(y)-dx,y-dy,x(y),y+1.5,x(y)+dx,y+dy],wide)
   }
   if(police){
     badge(ax,ay,1.02,j===0||j===4?.78:1,angle,true)
     line('#7a98b9',2,ax-6,ay+12,ax,ay+15,ax+6,ay+12)
   }else{
     band(h-(f?24:31),fire?10:8)
     if(fire&&w>28)band(u+23,10)
     else if(med&&w>28)pulse(ax,ay,.95,j===0||j===4?.78:1,angle)
   }
 }
 g.restore()
}

// Stand sprites. Atlas rows contain heads, upper bodies with hands and lower bodies.
// These contours live in the native 300 x 160, five-view head atlas. The
// lower seam traces the temples, ears and nape, clear of the expression rig.
;(()=>{
 const forms=[
  {cx:151,rx:49,ears:[100,202],
   seam:'M70 79L96 79 Q104 76 106 88 L112 88 Q112 62 123 53.6 L182 53 Q193 64 192 88 L196 88 Q197 78 201 79 L230 79',
   dome:'M106 95 C97 56 102 16 151 16 C198 16 205 56 196 95',
   buzz:'M98 80 C91 37 112 12 150 12 C190 12 212 39 202 80 L194 80 L191 61 L183 55 L181 42 Q151 40 121 42 L119 55 L111 61 L107 80Z'},
  {cx:145,rx:52,ears:[103],
   seam:'M70 85L90 85 Q97 74 108 77 Q115 79 117 89 L128 89 Q126 65 139 52 L191 52 Q195 55 195 66 L195 69 L230 69',
   dome:'M99 95 C84 50 99 15 146 15 C182 15 197 36 195.4 69 L196 95',
   buzz:'M92 80 C83 39 105 11 144 11 Q186 10 196 46 Q182 39 140 42 L137 54 L126 60 L121 80Z'},
  {cx:150,rx:56,ears:[148],
   seam:'M70 130L134 130 Q142 123 139 106 C123 85 151 64 162 89 L172 89 Q178 64 187 53.5 L202 53 L202 50 L230 50',
   dome:'M141 125 C111 120 94 97 94 66 C94 33 116 15 149 15 C181 15 196 28 202 54 L203 90 L176 125',
   buzz:'M138 119 C108 113 90 98 90 64 C90 29 118 11 149 11 Q191 11 202 42 L187 42 L180 54 L169 59 L163 80 Q133 65 133 103Z'},
  {cx:144,rx:55,ears:[172],
   seam:'M70 130 L142 130 Q156 124 160 102 C161 81 181 67 183 89 L190 89 Q194 69 197 54 L230 54',
   dome:'M130 127 C108 115 90 98 90 66 C90 32 111 15 143 15 C180 15 197 31 198 57 L198 115 L164 131',
   buzz:'M108 114 Q86 92 86 64 C86 32 106 11 144 11 Q189 10 199 47 L193 55 L186 60 L183 78 Q159 67 157 98 Q149 111 108 114Z'},
  {cx:148,rx:52,ears:[94,202],
   seam:'M70 79L95 79 Q99 94 106 104 Q121 125 149 124 Q173 125 190 104 Q198 89 201 79 L230 79',
   dome:'M104 104 C79 45 103 16 147 16 C193 16 216 48 192 104 Q176 125 148 125 Q120 124 104 104',
   buzz:'M103 101 C76 51 100 12 147 12 C193 12 221 44 193 101 Q178 114 148 114 Q120 114 103 101Z'}
 ]
 const sat=t=>Math.max(0,Math.min(1,t))
 const smooth=t=>sat(t)**2*(3-2*sat(t))
 const col=h=>h&&[1,3,5].map(i=>parseInt(h.slice(i,i+2),16))
 const masks=[]
 function geom(j){
   if(masks[j])return masks[j]
   const f=forms[j],c=Object.assign(document.createElement('canvas'),{width:160,height:134})
   const g=c.getContext('2d',{willReadFrequently:true})
   g.translate(-70,0)
   const mask=path=>{
     g.clearRect(70,0,160,134)
     g.fill(new Path2D(path))
     const d=g.getImageData(0,0,160,134).data
     return Uint8Array.from({length:160*134},(_,i)=>d[i*4+3])
   }
   return masks[j]={area:mask(f.seam+' L230 0 L70 0Z'),dome:mask(f.dome+'Z'),buzz:mask(f.buzz)}
 }
 const cache=new WeakMap()
 globalThis.styleHairPatch=(patch,H,j,o)=>{
   const cut=o.cut
   if(H!==2||!cut||cut>4)return patch
   let entries=cache.get(patch)
   if(!entries)cache.set(patch,entries=[])
   if(entries[cut])return entries[cut]
   const c=Object.assign(document.createElement('canvas'),{width:300,height:patch.height})
   const g=c.getContext('2d',{willReadFrequently:true})
   g.drawImage(patch,0,0)
   const img=g.getImageData(70,0,160,134),d=img.data
   const {area,dome,buzz}=geom(j)
   const {cx,rx,ears}=forms[j]
   const {skin,hairColor}=globalThis.Wardrobe.colors
   const skinRGB=col(skin[o.skin]?.[1]),hairRGB=col(hairColor[o.hairColor]?.[1])
   let seed=9753
   const rnd=()=>((seed=seed*16807%2147483647)/2147483647)
   for(let i=0;i<area.length;i++){
     if(!area[i])continue
     const x=i%160+70.5,y=Math.floor(i/160)+.5,k=i*4
     const buzzed=(cut===2||cut===4)?buzz[i]/255:0
     const a=Math.max(dome[i]/255,buzzed)
     const amount=area[i]/255,alpha=a*amount+(1-amount)*d[k+3]/255
     d[k+3]=alpha*255
     if(!a)continue
     let mix=a*amount/alpha
     // Feather the join between the forehead lighting and the temple,
     // without softening the atlas silhouette or the original eyebrows.
     if(j<3&&x>[111,125,173][j]&&x<[188,191,199][j]&&y>49&&y<86&&d[k+3]>248){
       const offset=(x<=[150,170,191,199][j]?1:-1)
       for(let n=1;n<=3;n++){
         if(area[i+n*offset]<240||area[i+160*n]<240){
           mix*=.44+.22*(n-1)
           break
         }
       }
     }
     const u=(x-cx)/rx,v=(y-70)/56,z=Math.sqrt(Math.max(0,1-u*u-v*v))
     const noise=rnd()+rnd()-1
     const highlight=Math.exp(-((u+.38)**2+(v+.69)**2)*28)
     let light=1.036-.104*u-.176*v-.113*v*v-.16*(1-z)-.18*Math.pow(Math.max(v,0),1.3)+.06*highlight
     for(const e of ears)light-=.18*Math.exp(-((x-e)**2/220+(y-92)**2/150))
     // Preserve the soft key light across each temple.
     if(j<4){
       const tx=[110,125,173,189][j]+.012*(74-y)**2
       light+=[.045,.062,.097,.108][j]*Math.exp(-((x-tx)**2/93+(y-66)**2/540))
     }
     if(j===2)light+=.085*Math.exp(-((x-193)**2/197+(y-52)**2/199))
     if(j===4)light-=.08*smooth((y-95)/24)
     const lum=Math.min(255,245*light)*.29+light*114.8
     const diff=Math.min(1,Math.pow(lum/166,.84)),spec=Math.max(0,(lum-166)/99)
     const back=[0,0,smooth((150-x)/23),smooth((189-x)/25),1][j]
     const drop=back*(1-.2*u*u)
     const fade=cut===4?1-smooth((y-41-12*drop)/31):1-smooth((y-55-17*drop)/(29+12*drop))
     const hlight=.93*light+.52*(light-.9)+.18*noise
     const shadow=Math.max(.19,Math.min(1,hlight)),gloss=.36*Math.max(0,hlight-1)
     const opacity=buzzed*fade*(.945+.05*noise)
     for(let l=0;l<3;l++){
       const s=skinRGB?skinRGB[l]*diff+(255-skinRGB[l])*spec:Math.min(255,[245,173,114][l]*light+highlight*9)
       const h=hairRGB?hairRGB[l]*shadow+(255-hairRGB[l])*gloss:[97,69,62][l]*hlight
       const weight=mix<1&&amount===1&&Math.abs(s-d[k+l])>20?1:mix
       d[k+l]+=(s*(1-opacity)+h*opacity+3*noise-d[k+l])*weight
     }
   }
   g.putImageData(img,70,0)
   if(cut===3||cut===4)top(g,j,cut,hairRGB||[97,69,62])
   entries[cut]=c
   return c
 }
 function top(g,j,cut,color){
   const lit=(level,spec=0)=>'rgb('+color.map(v=>Math.round(v*level+(255-v)*spec)).join(',')+')'
   const {cx}=forms[j],theta=j*Math.PI/4,s=Math.sin(theta),c=Math.cos(theta)
   if(cut===3){
     // Swept locks follow one ridge over the crown and down to the nape.
     const locks=[]
     for(let i=0;i<11;i++){
       const t=.94-i*.304,dx=Math.sin(t),up=Math.cos(t)
       const far=(j===1&&t<0)||(j===3&&t>0)
       const x=cx+dx*(far?51:j===3?45:s*52)+Math.cos(t*18)*c*1.4,y=69-52*up
       const angle=j===4?0:Math.atan2((far?1:s)*dx,up)
       const w=11.8+3*Math.abs(c)+.75*Math.sin(i*3.8)-6*smooth((-t-1.67)/.6)
       const h=(18+4*Math.max(0,dx)-2*Math.max(-dx,0)-7*smooth((-t-1.84)/.5))*(1+.13*Math.cos(i*1.45))
       if((t<0&&j===0)||(t<-.98&&j===1)||(t>.8&&j===3)||(t>.08&&j===4))continue
       locks.push({x,y,angle,w,h:Math.min(h,(y-1)/Math.max(.05,up+.4*dx*s)),z:j===4?-t:c*dx,t})
     }
     g.save();g.beginPath()
     for(const p of locks)g.lineTo(p.x,p.y)
     g.strokeStyle=lit(.58);g.lineWidth=13;g.lineJoin='round';g.stroke();g.restore()
     for(const {x,y,angle,w,h,t} of locks.sort((a,b)=>a.z-b.z)){
       g.save()
       g.translate(x,y);g.rotate(angle)
       const lean=-(1.14*s+.28*Math.cos(t*10))*w
       const r=w*.72
       const shape=new Path2D()
       shape.moveTo(-w,0)
       shape.bezierCurveTo(-w,-h*.46,lean-w*.15,-h*.72,lean,-h)
       shape.bezierCurveTo(lean+w*.37,-h*.79,w*1.09,-h*.75,w,-1)
       shape.bezierCurveTo(w*.84,r,-w*.8,r,-w,0)
       const l=1-.14*Math.sin(angle)-.21*Math.max(0,-t-.68)
       const grad=g.createRadialGradient(-.27*w,-.42*h,0,0,-.33*h,h*.92)
       grad.addColorStop(0,lit(1*l,.155))
       grad.addColorStop(.4,lit(l,.06))
       grad.addColorStop(.72,lit(.75*l))
       grad.addColorStop(1,lit(.43*l))
       g.shadowColor='#230f0b80';g.shadowBlur=2;g.shadowOffsetY=2
       g.fillStyle=grad;g.fill(shape)
       g.shadowColor='transparent'
       g.clip(shape)
       const edge=g.createLinearGradient(-w,0,w,0)
       edge.addColorStop(0,'#190e10a0');edge.addColorStop(.32,'#fff2dc09')
       edge.addColorStop(.62,'#190e1000');edge.addColorStop(1,'#190e1077')
       g.fillStyle=edge;g.fill(shape)
       g.lineCap='round'
       for(let a=-.63;a<.9;a+=.29){
         g.beginPath();g.moveTo(w*a,r*.8);g.bezierCurveTo(w*a*1.3,-h*.5,lean*.97+w*a*.33,-h*.65,lean,-h)
         g.strokeStyle=a<.06?'#fff8ee1c':'#1b070e1a';g.lineWidth=a<.06?1.3:1.8;g.stroke()
       }
       g.restore()
     }
     return
   }
   // A tight curly crown with an open temple and a blended, clipped side.
   const locks=[]
   for(let row=0;row<5;row++){
     const n=[1,6,12,16,20][row]
     for(let i=0;i<n;i++){
       const t=(i+(row%2)*.5)*Math.PI*2/n,angle=t-theta
       const a=row*.217+.039*Math.sin(93*i+row)
       const dx=Math.sin(a)*Math.sin(angle),depth=Math.sin(a)*Math.cos(angle)
       const x=cx+dx*(j%2?57:55),y=10.6+56*(1-Math.cos(a))+Math.sin(i*13.73+row*5)*2.05+(row===4?Math.max(0,-Math.cos(t))*3:0)
       const r=8.85+1.1*Math.sin(i*7.41+row)
       locks.push({x,y:Math.max(y,r+.4),r,depth:depth+.16*Math.sin(i*9+row)})
     }
   }
   g.save()
   for(const {x,y,r,depth} of locks.sort((a,b)=>a.depth-b.depth)){
     const f=1-.14*(x-cx)/48-.1*(y-21)/21
     const grad=g.createRadialGradient(x-r*.29,y-r*.47,r*.08,x,y,r*1.09)
     grad.addColorStop(0,lit(f,.125));grad.addColorStop(.43,lit(f,.05));grad.addColorStop(.79,lit(f*.88));grad.addColorStop(1,lit(f*.67))
     g.fillStyle=grad;g.shadowColor='#210d0b88';g.shadowBlur=3;g.shadowOffsetY=2
     g.beginPath();g.arc(x,y,r,0,2*Math.PI);g.fill()
   }
   g.restore()
 }
})();

;// Lower-face landmarks in each artist's atlas, before the rig's neck transform.
// Each triplet gives the near cheek, far cheek and visible chin depth from the lips.
;(() => {
 const fit=[
  [[105,195,23],[122,200,24],[159,202,25],[190,200,23]],
  [[112,190,21],[133,202,20],[175,210,20]],
  [[106,196,28],[116,196,28],[162,209,28],[183,201,28]],
  [[115,188,20],[133,196,19],[174,206,19],[180,197,19]],
  [[109,192,23],[123,196,23],[161,204,25],[185,196,21]],
  [[115,186,19],[150,208,18],[198,223,18]],
  [[108,193,26],[124,196,27],[157,204,27],[190,199,26]],
  [[111,189,19],[129,201,20],[162,202,19]],
  [[111,189,24],[122,192,23],[160,200,24],[190,199,21]],
  [[111,188,20],[126,198,19],[164,203,18],[181,196,19]],
  [[106,193,25],[126,199,27],[154,202,27],[184,196,23]],
  [[115,186,21],[142,199,21],[177,203,21]],
  [[108,193,23],[119,190,24],[161,203,23],[186,197,21]],
  [[113,187,19],[131,198,19],[169,203,18]],
  [[107,194,23],[122,198,23],[165,212,24],[197,204,20]],
  [[113,189,19],[132,200,19],[175,212,18]]
 ];
 const original=['594038','64403a','543834','543734','432f28','513530','46332c','573932','282425','302b2c','b65128','b34236','48332d','53403c','b68b49','dca65c'];
 const skinCache=new WeakMap();
 const clamp=v=>Math.min(1,Math.max(0,v));
 const ramp=v=>{v=clamp(v);return v*v*(3-2*v)};
 const mix=(a,b,t)=>a+(b-a)*t;
 const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16));
 // Recover the jaw under the original sculpted beard. Match the actual mid-cheek
 // sample after dyeing and wear. The old alpha silhouette still defines the jaw.
 function jaw(g,H,j,patch,mx,my,L,R,D,expr){
   let layer=skinCache.get(patch);
   if(!layer){
     const off=document.createElement('canvas');
     off.width=132;off.height=56;
     const ctx=off.getContext('2d'),frame=ctx.createImageData(132,56);
     const x0=Math.round(L-28),y0=my-20;
     const sx=j===3?R-3:mx-[28,26,19][j];
     const color=patch.getContext('2d').getImageData(sx-1,my-13,3,3).data;
     const base=[0,1,2].map(c=>Array.from({length:9},(_,p)=>color[4*p+c]).sort((a,b)=>a-b)[4]);
     const cx=(L+R)/2,rad=(R-L)/2;
     const crown=[-10,-8,-10,-9,-9,-9,-9,-9][H>>1];
     for(let v=0;v<56;v++)for(let u=0;u<132;u++){
       const X=x0+u+.5,y=v-19.5,x=X-mx;
       const near=X-L,far=R-X;
       let opacity=1,lum=1;
       if(j<3){
         const top=crown+(j===2?1:0);
         const nx=(x-[0,2,3][j])/[8.4,8,6][j];
         const side=ramp((Math.abs(nx)-.45)/.62);
         const upper=top+(1-side)*(H===2?1.1:.8);
         const mask=ramp((y-upper+3)/3);
         const taper=j===0?Math.min(near,far):near;
         const earEdge=j===0?0:j===1?-.25:-3.5*ramp((y+1)/5);
         const sideEdge=ramp((taper-earEdge+1.15)/1.6);
         const sideburn=ramp((y+14)/6)*ramp((16-taper)/6);
         opacity=Math.max(mask,sideburn)*sideEdge;
         if(j===1)opacity*=ramp((far+4)/3);
         if(j===2)opacity*=ramp((far+6)/3);
         const aspect=(X-cx+rad*.13)/rad;
         const corner=Math.pow(Math.abs(aspect),2.8);
         const down=clamp((y+12)/(D+12));
         lum=1.015-.073*down-.263*down**2.7-.124*corner-.078*corner*down;
         if(j===1)lum-=.08*ramp((y-4)/16)*ramp((-x-14)/15);
         if(j===2){
           const depth=clamp((X-L+2)/(R-L));
           lum=1.014-.061*down-.255*down**2.4-.13*(1-depth)**3-.045*depth**3-.15*ramp((y-1)/14)*(1-depth);
         }
         const ear=ramp((6-taper)/7);
         lum-=.136*ear*(1-ramp((y-4)/16));
         // Include a transitional nose shadow and a soft specular on the chin.
         const nose=Math.exp(-nx*nx*.67 - ((y-top)/4)**2);
         lum-=.225*nose;
         const chin=(x+3)/(j===2?7:13);
         lum+=.067*Math.exp(-chin*chin-((y-9)/6.2)**2);
         if(j===0)opacity*=ramp((Math.min(near,far)+1.25)/1.5);
       }else{
         const t=clamp((y+1)/D);
         const edge=[7,7,14,6,5,9,9,7][H>>1];
         const drift=[21,17,15,22,22,14,16,17][H>>1];
         const border=L-mix(0,edge,ramp((y+4)/10))-(drift-edge)*t**2;
         opacity=ramp((X-border+1.6)/2.2)*ramp((y+15)/6);
         lum=.993-.33*ramp((y+12)/(D+12))-.135*ramp((R-X)/18);
       }
       if(!opacity)continue;
       const hash=Math.sin(u*149.2+v*318.9)*4321.01;
       const grain=(hash-Math.floor(hash)-.5)*3;
       const idx=(v*132+u)*4;
       for(let i=0;i<3;i++)frame.data[idx+i]=base[i]*lum**[.92,1.10,1.18][i]+grain;
       frame.data[idx+3]=255*opacity;
     }
     ctx.putImageData(frame,0,0);
     layer={off,x0,y0};
     skinCache.set(patch,layer);
   }
   g.save();g.globalCompositeOperation='source-atop';
   g.drawImage(layer.off,layer.x0,layer.y0);
   if(j<3){
     // Reuse the existing lip rig for open mouths, chewing and speech.
     if(expr!=='neutral'&&expr!=='blink'&&expr!=='auto'){
       g.beginPath();g.rect(mx-[20,17,7][j],my-8,[40,34,14][j],19);g.clip();
       globalThis.drawExpression(g,H,j,expr,null,patch,true);
     }else{
       g.translate(mx-(j===2?1:0),my+.7);g.scale([1,.84,.355][j],1);
       if(j===2)g.rotate(-.20);
       g.lineCap='round';
       const smile=(y,h,w,col)=>{
         g.beginPath();g.moveTo(-12,y);g.bezierCurveTo(-7,h,7,h,12,y);
         g.lineWidth=w;g.strokeStyle=col;g.stroke()
       };
       smile(.2,7,4,'#72301d34');smile(.75,7.1,2.1,'#ffe6ad8a');
       smile(-.6,5.5,2.75,'#4d271f');smile(-1,5,.85,'#32191b');
     }
   }
   g.restore()
 }
 // Recolor only the original sculpt's cheek and chin material. The narrow
 // exposed edges under the ears are also visible from directly behind.
 const maps=new WeakMap();
 function originalDye(g,H,j,o,sprite,expr,patch){
   const id=o.beard|0;
   if(!sprite||H%2)return;
   const rear=j===4;
   const back=[null,[4,40,148],null,[4,36,150],[2,33,149],[5,38,150],[2,34,150],[2,38,150]][H>>1];
   if(rear&&!back)return;
   const [mx,my]=globalThis.faceMouth(H,j);
   const [left,right]=fit[H][j]||[100,200];
   const y0=my-18;
   let directions=maps.get(sprite);
   if(!directions){directions=[];maps.set(sprite,directions)}
   if(!directions[j]){
     const temp=document.createElement('canvas');
     temp.width=144;temp.height=51;
     const ctx=temp.getContext('2d');
     ctx.drawImage(sprite.image,300*j+84,y0,144,51,0,0,144,51);
     const raw=ctx.getImageData(0,0,144,51).data;
     const out=[];
     const norm=[71,67,49,57,42,104,60,158][H>>1];
     for(let v=0;v<51;v++)for(let u=0;u<144;u++){
       const X=84+u,y=v-18,x=X-mx,k=4*(v*144+u);
       if(!raw[k+3])continue;
       const index=1500*(y0+v)+300*j+X;
       const hair=sprite.mask[index]===1;
       if(rear){
         const [start,half,center]=back;
         if(y<start||Math.abs(X-center)<half-.043*y*y-.22*y)continue;
       }else{
         if(y<-9&&X>left+12&&(j!==0||X<right-7))continue;
         const under=j===3?24:j===2?8:j===1?5:1;
         if(X<left-under*ramp((y+4)/10)-1||X>right+2)continue;
         if(j===1&&X<left+(H===10?-6:H===4?2:5)&&y>10)continue;
         if(j===1&&H===4&&X<left+.38*Math.max(0,y))continue;
         if(j===3&&H===14&&X<left-9-.33*y)continue;
         if(j===2&&y<-7&&X>mx-10)continue;
         if(j<3){
           const width=[1,.83,.38][j],lip=(x+(j===2?1:0))/width;
           if(Math.abs(lip)<14&&y>=-1.1-1.0*(lip/14)**2&&y<=6)continue;
         }
       }
       const lum=.29*raw[k]+.58*raw[k+1]+.13*raw[k+2];
       // Some antialiased edge pixels are classed as skin in the source map.
       // Blend those pixels into the dyed hair instead of leaving a dark seam.
       const edge=H===14||H===10?0:ramp((97-lum)/32);
       if(!hair&&!(H===8&&j===0&&y>4)&&
          ![-1,1,-1500,1500].some(step=>sprite.mask[index+step]===1))continue;
       if(!hair&&!edge)continue;
       const pigment=hair?1:edge;
       out.push(k,Math.min(1,Math.pow(lum/norm,.84)),Math.max(0,(lum-norm)/(265-norm)),pigment);
     }
     directions[j]={out,ctx,temp};
   }
   const {out,ctx,temp}=directions[j];
   const img=ctx.createImageData(144,51);
   const palette=globalThis.Wardrobe.colors;
   const shade=rgb(palette.hairColor[o.beardColor||o.hairColor||0]?.[1]||'#'+original[H]);
   const skin=rgb(palette.skin[o.skin||0]?.[1]||'#eda872');
   const show=rear&&id?(id===2?.43:id>=6?1:0):1;
   for(let i=0;i<out.length;i+=4){
     const k=out[i],p=out[i+1],b=out[i+2];
     for(let a=0;a<3;a++)img.data[k+a]=mix(skin[a]*.61,shade[a]*p+(255-shade[a])*b,show);
     img.data[k+3]=255*out[i+3];
   }
   ctx.putImageData(img,0,0);
   g.save();g.globalCompositeOperation='source-atop';
   g.drawImage(temp,84,y0);
   if(j<3&&expr!=='neutral'&&expr!=='blink'&&expr!=='auto'){
     g.beginPath();g.rect(mx-[20,17,7][j],my-8,[40,34,14][j],19);g.clip();
     globalThis.drawExpression(g,H,j,expr,palette.skin[o.skin][1],patch);
   }
   g.restore()
 }
 globalThis.styleFacialHair=function styleFacialHair(g,H,j,o,patch,expr,sprite){
   const id=o.beard|0;
   if(!id&&!o.beardColor)return;
   if(j===4||!id){
     originalDye(g,H,j,o,sprite,expr,patch);
     return;
   }
   if(!fit[H]?.[j])return;
   const [L,R,D]=fit[H][j],female=H%2;
   const [mx,my]=globalThis.faceMouth(H,j);
   if(!female)jaw(g,H,j,patch,mx,my,L,R,D,expr);
   if(id===1||j===3&&(id===3||id===4||id===5))return;
   const hair=globalThis.Wardrobe.colors.hairColor[o.beardColor||o.hairColor||0];
   const tint=rgb(hair?.[1]||'#'+original[H]);
   const c=(f,gloss=0,a=1)=>'rgba('+tint.map((v,i)=>Math.round(v*f+([255,238,200][i]-v)*gloss)).join(',')+','+a+')';
   const light=hair?.[1]?1:.94;
   const whiskers=id!==6&&j!==3;
   const full=id>=8,long=id===9,strap=id===6,stubble=id===2;
   const profile=j===2,rear=j===3;
   const x0=rear?(L+R)/2-3:mx;
   const l=L-x0,r=R-x0,mid=[-.8,-6,-11,1][j];
   const w=[1,.84,.385,0][j];
   const low=D+(long?(rear?16:26):full?(rear?7:11):1);
   g.save();g.translate(x0,my);
   g.lineCap='round';g.lineJoin='round';
   function gradient(x,y,X,Y,...stops){
     const p=g.createLinearGradient(x,y,X,Y);
     stops.forEach((s,i)=>p.addColorStop(i/(stops.length-1),s));return p;
   }
   function fill(paint){g.fillStyle=paint;g.fill()}
   function edge(paint,width){g.lineWidth=width;g.strokeStyle=paint;g.stroke()}
   function shadow(size,amount){
     g.save();g.globalCompositeOperation='source-atop';
     fill('rgba(38,15,12,'+amount+')');
     edge('rgba(46,21,17,'+amount*.4+')',size);
     g.restore()
   }
   function glow(x,y,rx,ry,col){
     g.save();g.translate(x,y);g.scale(rx,ry);
     const halo=g.createRadialGradient(0,0,0,0,0,1);
     halo.addColorStop(0,col);halo.addColorStop(1,'rgba(0,0,0,0)');
     g.fillStyle=halo;g.fillRect(-1,-1,2,2);
     g.restore()
   }
   function comb(x,y,cx,cy,ex,ey,b,shine){
     g.beginPath();g.moveTo(x,y);
     g.quadraticCurveTo(cx,cy,ex,ey);g.quadraticCurveTo(cx-b,cy+1,x,y);
     fill(shine?c(1,.23,shine):c(.34,0,.28))
   }
   // Directional fill, highlights and a soft rolled edge beneath the jaw.
   function sculpt(top,bottom,center,side,hard){
     g.save();
     if(hard)g.globalCompositeOperation='source-atop';
     shadow(3,.16);
     fill(gradient(-6,top,1,bottom,
       c(light,.018),c(.99,.023),c(.91,.008),c(.73),c(.47)));
     g.clip();
     edge(c(.32,0,.12),4.3);edge(c(.38,0,.22),1.75);
     glow(center-7,top+(bottom-top)*.42,side*.73,(bottom-top)*.47,c(1,.21,.49));
     glow(center+side*.98,bottom*.55,side*.87,bottom*.84,c(.26,0,.49));
     glow(center-side*1.1,bottom*.59,side*.8,bottom*.92,c(.21,0,.36));
     glow(center,bottom+2,side,.32*bottom,c(.33,0,.3));
     if(full){
       // Overlapping locks follow the turn of the chin.
       for(const dir of [-1,1]){
         const span=dir<0?center-l:r-center;
         if(span<8)continue;
         for(let t=1;t<=2;t++){
           const x=center+dir*span*(t===1?.28:.59),y=bottom-(t===1?2:7);
           const base=x-dir*span*.195;
           glow(x-2,y-13,span*.43,21,c(1,.26,.24));
           comb(x+dir*4,y-25,x+dir*4,y-5,base,y+1,dir*6,0);
           comb(x-4,y-30,x-3,y-11,base-1,y,2.5,.26);
         }
       }
       comb(center-4,13,center-7,low-7,center+3,low-3,4,.27);
       glow(center,11,12,6,c(.21,0,.27));
     }
     g.restore()
   }
   function beard(){
     const rise=strap?8:stubble?3:full?-5:0;
     const left=[-17,-15,-6,0][j],right=[17,12,5,0][j];
     const inner=strap?D-7:full?(expr==='surprised'||expr==='happy'?10:8):10;
     const outer=profile||rear?l-2:l;
     const near=full?l-1:outer;
     const tip=rear?l-10:mid;
     const far=profile?r+(full?2:0):r;
     const start=female?-10:-17;
     g.beginPath();g.moveTo(l,start);
     if(rear){
       g.bezierCurveTo(l+4,-7,r-4,-1,r,2+rise);
     }else{
       const thickness=strap?3:full?10:6;
       const a=left-(strap?3:full?1:4);
       if(strap){
         g.bezierCurveTo(l+4,6,l+8,inner-1,mid,inner);
         if(!profile){
           g.bezierCurveTo(r-9,inner-1,r-3,7,r,j===0?start:2);
         }
       }else{
         g.bezierCurveTo(l+thickness,-13,l+thickness-1,2+rise,a,4+rise);
         g.bezierCurveTo(a,-1,a+1,-4,left+2,-5);
         g.bezierCurveTo(left,-1,left-1,inner-1,profile?-2:-6,inner);
         if(!profile){
           if(id===7){
             g.lineTo(-4,inner-3);g.quadraticCurveTo(0,inner-2,4,inner-3);g.lineTo(6,inner);
           }else g.quadraticCurveTo(0,inner+1,6,inner);
           g.bezierCurveTo(right-1,inner-1,right+2,1,right-1,-4);
         }
       }
       if(profile){
         g.quadraticCurveTo(r-1,inner+1,far,inner-1);
       }else if(!strap){
         const edgeX=j===0?r:r+.4;
         const endY=j===0?start:1;
         g.quadraticCurveTo(right+3,-3,right+(j===0?4:2),4+rise);
         if(j===0)g.bezierCurveTo(r-thickness,2+rise,r-thickness,-11,edgeX,endY);
         else g.quadraticCurveTo(r-.75,2+rise,edgeX,endY);
       }
     }
     const bottomRight=profile?far+1:far;
     const reach=Math.min((far-tip)*.73,long?24:full?30:35);
     if(j===0)g.lineTo(far+.4,-4);
     if(rear){
       g.bezierCurveTo(r+1,low*.6,l-2,low-.5,tip,low);
       g.quadraticCurveTo(l-19,low-4,l-12,low*.45);
       g.bezierCurveTo(l-11,5,l+2,6,l,start);
     }else if(long){
       g.bezierCurveTo(bottomRight+2,low*.46,far-3,low*.72,tip+reach,low*.77);
       g.quadraticCurveTo(tip+reach-4,low*.88,tip+reach*.49,low*.9);
       g.quadraticCurveTo(tip+4,low+3,tip-3,low);
       g.quadraticCurveTo(tip-9,low,tip-12,low-5);
       g.quadraticCurveTo(tip-19,low-5,tip-23,low-12);
       g.bezierCurveTo(near,low*.61,near-4,low*.31,l,-5);g.lineTo(l,start);
     }else{
       g.bezierCurveTo(bottomRight+.85,low*.57,tip+reach,low,tip,low);
       g.bezierCurveTo(near+6,low,near-2,low*.52,l,-4);g.lineTo(l,start);
     }
     g.closePath();
     if(stubble){
       g.save();g.globalCompositeOperation='source-atop';
       fill(gradient(0,-12,0,D,c(1,0,.18),c(.89,0,.40),c(.56,0,.61)));
       g.clip();
       let seed=4417;
       const rand=()=>((seed=seed*16807%2147483647)/2147483647);
       g.beginPath();
       for(let y=-11;y<D;y+=2.2)for(let x=l-10;x<r;x+=2.15){
         const a=x+rand()*2.1,b=y+rand()*2.05;
         g.moveTo(a,b);g.lineTo(a-.5*(a-mid)/35,b+.43+rand()*.6);
       }
       edge(c(.54,0,.37),.92);
       g.restore();
     }else sculpt(-8,low,tip,Math.max(16,(r-l)*.49),!full);
   }
   function goatee(){
     const ht=D+6;
     g.beginPath();g.moveTo(-16,-3);
     g.bezierCurveTo(-10,2,-18,11,-5,11);
     g.quadraticCurveTo(0,6,5,11);
     g.bezierCurveTo(18,11,10,2,16,-3);
     g.bezierCurveTo(23,7,17,ht-1,1,ht);
     g.bezierCurveTo(-9,ht-1,-22,ht-8,-16,-3);
     g.closePath();sculpt(0,ht,-2,20,false);
   }
   function moustache(){
     const curl=id===4,thick=full||id===3||curl;
     const lift={surprised:3.4,scared:2.4,hurt:2.4,bite:3,happy:1.8,sad:1.8,angry:1.35,sleepy:1.4,sip:1.1,chew:1.4}[expr]||0;
     g.save();g.translate(0,-lift-(curl?.9:0));
     g.scale(1,1-lift*.08);
     for(let side of [1,-1]){
       if(profile&&side===1)continue;
       g.save();g.scale(side,1);
       if(j===1&&side===1)g.scale(.84,1);
       if(profile)g.scale(1.65,1);
       g.beginPath();g.moveTo(-.7,-5.5);
       if(curl){
         g.bezierCurveTo(5,-12,13,-6,17,-2);
         g.bezierCurveTo(24,4,29,-.7,25,-4);
         g.bezierCurveTo(24,-5,21,-3.7,22,-1.4);
         g.bezierCurveTo(19,-3.6,21,-7.6,25,-7);
         g.bezierCurveTo(34,-5,30,8,20,7);
         g.bezierCurveTo(13,7,5,-2,-.7,-1.4);
       }else if(thick){
         g.bezierCurveTo(8,-10,17,-7,21,2.9);
         g.bezierCurveTo(15,-.4,6,-2,-.7,-1.7);
       }else{
         g.bezierCurveTo(8,-8,15,-8,17,-2);
         g.bezierCurveTo(14,-3,6,-3.8,-.7,-2.7);
       }
       g.closePath();
       if(!stubble)shadow(1.4,.18);
       fill(gradient(1,-8,1,curl?6:2,
         c(.72,.014),c(1,.028),c(.85),c(.49)));
       g.clip();
       glow(7,-5,12,3,c(1,.25,.56));
       if(curl)glow(23,1,9,5,c(1,.21,.57));
       if(thick)comb(1,-5,7,-8,16,-2,1.6,.33);
       g.restore()
     }
     g.restore()
   }
   if(stubble||id>=6)beard();
   if(whiskers){
     g.save();g.translate(profile?-1:0,0);
     g.scale(w,1);
     if(profile)g.rotate(-.12);
     if(id===5){
       g.save();
       if(profile)g.transform(1.35,0,-.39,1,-1,0);
       else if(j===1)g.transform(1,0,-.12,1,0,0);
       goatee();g.restore();
     }
     if(stubble)g.globalAlpha=.41;
     moustache();
     g.restore()
   }
   g.restore()
 };
})();

;globalThis.Wardrobe=(()=>{
// A single wrist axis joins the hand to its own sleeve. Keep the painted cloth,
// turning its curved source into a straight texture along each bone only once.
function fitArm(tex,hand,top,gloves,sx,ex,wx) {
 const bare=[1,3,5,6,8,12].includes(top);
 const src=tex.getContext('2d').getImageData(0,0,336,504).data;
 const straight=create(52,112),g=straight.getContext('2d'),im=g.createImageData(52,112),d=im.data;
 const wristEnd=([285,286,284,283,285,286,288,280,286,280,280,280,286])[top]||284
 const lerp=(a,b,t)=>a+(b-a)*t;
 const palm=hand.getContext('2d').getImageData(0,0,42,39),P=palm.data
 const sk=(v)=>Math.max(0,Math.min(1,v))
 // A native glove's dark edge must not show once it has been taken off.
 const raw=bare&&!gloves;
 for(let row=0;row<112;row++){
   let y=row<=62?Math.round(lerp(198,256,row/62)):Math.round(lerp(256,wristEnd,sk((row-62)/38)))
   const mid=y<=256?lerp(sx,ex,(y-211)/45):lerp(ex,wx,(y-256)/37)
   // A narrow sleeve can lie on either side of the projected joint.
   // The shoulder cap may also start a few rows below the first sample.
   // Find opaque cloth or skin before stretching it over the arm.
   let origin=y*336,l=Math.round(mid),r=l
   if(src[4*(origin+l)+3]<30){
     const center=l,dy=y<256?336:-336
     search: for(let offset=0;offset<=12;offset++){
       const line=origin+dy*offset
       for(let i=0;i<=23;i++){
         const x=src[4*(line+center-i)+3]>70?center-i:
                 src[4*(line+center+i)+3]>70?center+i:-1
         if(x>=0){origin=line;l=r=x;break search}
       }
     }
   }
   while(l>60&&src[4*(origin+l-1)+3]>105)l--
   while(r<142&&src[4*(origin+r+1)+3]>105)r++
   if(row<55)r=Math.min(r,Math.round(mid+(bare?14:17)))
   let half=Math.max(9,Math.min((r-l+1)*.5,18.5))
   if(row<12)half=Math.min(half,16*Math.sqrt(1-((row-12)/12)**2))
   if(row>90)half=lerp(half,bare?12.5:14.3,sk((row-90)/11))
   for(let x=0;x<52;x++){
      const alpha=sk(half+.5-Math.abs(x-25.5));if(alpha<.01)continue
      const fract=sk((x-25.5)/Math.max(1,2*half)+.5),at=(origin+Math.round(lerp(l,r,fract)))*4
      const dst=4*(row*52+x),sample=(3*42+Math.round(lerp(11,30,fract)))*4;
      for(let k=0;k<3;k++)d[dst+k]=lerp(src[at+k],P[sample+k],raw?sk((row-85)/18)*.82:0);
      d[dst+3]=255*alpha;
   }
 }
 g.putImageData(im,0,0)
 // Keep the original palm pixels, feather only the join behind the wrist.
 for(let y=0;y<7;y++)for(let x=0;x<42;x++){
   const i=(42*y+x)*4
   P[i+3]*=sk(y/(gloves?3:7))
 }
 hand.getContext('2d').putImageData(palm,0,0)
 return straight
}
function jointAngle(elbow,hand){
 return Math.atan2(elbow[0]-hand[0],hand[1]-elbow[1])
}
function dressedArm(g,R,shoulder,elbow,hand,mirror){
 const tex=R.seam
 const angle=jointAngle(elbow,hand),ul=Math.hypot(elbow[0]-shoulder[0],elbow[1]-shoulder[1]),ll=Math.hypot(hand[0]-elbow[0],hand[1]-elbow[1])
 g.save();g.translate(...shoulder);g.rotate(jointAngle(shoulder,elbow));g.scale(mirror?-1:1,1)
 const w=R.slim?14:16
 g.beginPath();g.roundRect(-20,-14,40,ul+14+w,[17,17,w,w]);g.clip()
 g.drawImage(tex,0,0,52,62,-26,-14,52,14+ul)
 g.drawImage(tex,0,61,52,7,-26,ul-.5,52,w+2);g.restore()
 g.save();g.translate(...elbow);g.rotate(angle);g.scale(mirror?-1:1,1)
 g.beginPath();g.roundRect(-18,-w,36,Math.max(w+2,ll+w-5),[w,w,11,11]);g.clip()
 // Rounded elbow and continuous forearm end several pixels inside the palm.
 g.drawImage(tex,0,58,52,5,-26,-w,52,w+1.3)
 g.drawImage(tex,0,62,52,41,-26,0,52,Math.max(4,ll-10))
 if(ll>14)g.drawImage(tex,0,101,52,5,-26,ll-11,52,8)
 g.restore()
}

const anchors=[[[150,144,107,193,258],[148,143,111,192,258],[147,136,111,183,258],[144,138,110,190,258],[150,140,108,192,258]],[[151,132,113,189,236],[154,128,125,193,236],[167,128,140,194,236],[151,149,118,190,235],[150,147,112,188,234]],[[150,134,107,193,251],[145,130,111,190,251],[151,125,123,189,251],[146,127,105,187,251],[148,129,106,193,251]],[[150,128,114,185,229],[149,128,119,185,229],[161,125,139,194,228],[152,125,125,189,226],[150,128,114,186,228]],[[150,130,109,191,261],[149,127,110,194,260],[157,119,124,192,260],[150,119,110,189,259],[150,120,110,190,261]],[[150,132,110,190,249],[158,132,118,200,249],[173,129,136,201,248],[154,129,122,199,247],[149,143,111,189,249]],[[151,134,106,196,260],[148,130,112,194,260],[150,127,120,184,260],[149,124,109,192,259],[149,125,106,193,260]],[[150,128,106,193,251],[155,128,118,194,250],[159,130,121,182,250],[152,140,113,190,249],[150,140,107,193,252]],[[150,126,108,192,251],[146,123,111,191,250],[150,119,124,185,250],[151,117,109,188,248],[150,119,110,190,249]],[[149,114,113,187,220],[150,115,117,188,220],[156,117,127,183,221],[151,117,118,185,221],[150,116,116,184,220]],[[150,130,109,191,250],[149,127,114,189,250],[150,121,118,185,249],[149,121,109,185,249],[149,121,109,191,249]],[[150,119,112,188,220],[152,119,121,189,220],[152,119,125,182,221],[152,117,121,188,221],[150,119,113,187,221]],[[150,131,111,189,240],[141,128,109,185,240],[148,122,120,183,239],[149,124,113,186,238],[149,127,109,189,239]],[[150,128,111,188,232],[151,126,122,190,232],[159,126,122,185,232],[154,139,118,184,232],[150,140,113,187,232]],[[150,136,107,193,261],[149,132,115,193,261],[160,128,128,194,260],[153,130,114,192,260],[150,132,107,193,260]],[[151,121,109,192,236],[155,119,117,195,236],[165,120,130,195,236],[155,129,111,188,234],[150,133,109,190,235]]];
const order=['S','SE','E','NE','N','NW','W','SW'];
const base=globalThis.DISTRICT_ASSETS||new URL('assets/',document.currentScript.src||document.baseURI).href
const create=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16))
const opts=(s)=>[['Original',null],...s.split(' ').map(x=>[x.split('-')[0],'#'+x.split('-')[1]])]
const dye=opts('Ink-282934 Graphite-545a63 Fog-abb2b1 Ivory-eee0c8 Wheat-b99061 Rust-c96032 Cherry-a52d39 Rose-e3949b Gold-dea538 Olive-858344 Pine-28573e Mint-8ebfa4 Teal-1d8b95 Sky-65a8db Marine-354f83 Indigo-494071 Violet-8964a5 Plum-763956 Cocoa-6b4537 Sand-d8bd88')
const colors={topColor:dye,legColor:dye,shoeColor:dye,hatColor:dye,bagColor:dye,gloveColor:dye,hairColor:opts('Onyx-241f22 Espresso-472d29 Auburn-823d2b Copper-b6532b Chestnut-84583f Honey-cd9147 Blonde-e2bd78 Platinum-e6d8bd Silver-afa9a8 Snow-ece7db Lavender-86699d Cyan-358c99 Pink-c36588 Bordeaux-6f233e Seafoam-60b7a1 Midnight-243551 Lilac-d2a1d3'),skin:opts('Porcelain-ffdbbd Peach-f9bc89 Golden-e4a168 Almond-c58652 Bronze-ab683f Chestnut-894f32 Mocha-693f2b Umber-4a2c23')}
const limits={beard:10,beardColor:18,cut:5,taser:2,cuffs:2,wear:4,body:2,head:8,top:13,legs:13,hat:10,shoes:9,gloves:4,glasses:5,bag:9,fabric:48,legFabric:30,hatTrim:5,bagTrim:5,lens:5,gloveTrim:4,shoeTrim:3}
for(const k in colors)limits[k]=colors[k].length
function clean(input){
 const out={}
 for(const k in limits){let n=input&&input[k];out[k]=Number.isInteger(n)&&n>=0&&n<limits[k]?n:0}

 // Individual garment levels survive every pose and cached piece.
 for(const key of ['shirtWear','pantsWear','shoeWear']){
  if(Number.isInteger(input?.[key]))out[key]=Math.max(0,Math.min(3,input[key]))
 }
 if(out.body||out.head!==1)out.cut=0
 if(input?.hat==null)out.hat=out.head===0?out.body+1:hatsFor[out.head]
 if(input?.shoes==null)out.shoes=out.legs>=9?[5,7,8,6][out.legs-9]:out.legs===8?0:out.legs+1
 if(input?.gloves==null)out.gloves=handsFor[out.top]??0
 return out
}
const channel=[null,'hairColor','skin','hatColor','topColor','gloveColor','legColor','shoeColor']
const sprites=[],cache=new Map()
function load(f){
 const image=new Image()
 image.src=(globalThis.DistrictEmbedded||{})[f]||base+f
 return image.decode().then(()=>image)
}
const sidearm=new Image()
sidearm.src='data:image/png;base64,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AGxOrV5f//yHfvK/x8/9238exWLyW8+RB+6KesvxXNYZi51+7jf/Yv3zs6dPxc7dezIeEQCzygwkAJmoJcTga9/89qjVqjmMZnr9l//9p123mYkEICtmIAEYus98/G/jhmc8J/G+QqG0HpG9ZiM7PfEpNw1tbOPsofvvGOj4WrXW876//pP3bHU4ANBFQAKQids+c/P65ycfeyQiIg4/eF9ErEVkvV6NWq3aMyL3XvWE7Ac5ZiqVy0FYLhf7HtuMx09/7K/isUcORUTEgXtuX79/fmExgxECMOsEJAC5KBRKUVldjlq1GsVSaT0kZzEckzRjMikk+808AkCWnAMJQCa27di14THl+bVZslq1GruvuFY8JqhUarGyUln/Ok08mn0EICsCEoDMpInIpe2746prbhjBaCbbykol5lK8bYtHALI0l/cAAJhOX/GOdzYiIlaXl6PeWNuRtTBXiEcffjgiIkrlhSiX52Nh28aRuXPnxsdMg/13f37DY7bv2BG1SiWq1bVZyafd9Oz1y58UCoX1gPyDX/s57/EADJ0ZSAAy8Re//+6eAVMqL8TStp2p4pF258+di2K5HKVSuecx4hGArAhIADKTFJHNeCyWF/IY0lToF5HiEYAsCUgAMvW3739PW9Ds3HOleByCZkS2+pPf+iXxCECmvNEAMFJPuelLG9c88WkDPcY5kMmOP3owjj9ywHs5ACPjOpAAjFS9VotDD9wVhWL79Q0HjcpZc/zRg21fNy5tTAQAoyQgARgLRx66N/H2WQvLzlAEgHEiIAHIRb1W65qFTHLkoXtj5eKFEYwof8sXzqQ6zuwjAHmxiQ4AAACpCEgAAABSEZAAAACkIiABAABIRUACAACQioAEAAAgFQEJAABAKgISAACAVAQkAAAAqQhIAAAAUhGQAAAApCIgAQAASEVAAgAAkIqABAAAIJVS3gMAYHr93scPNpqfnzl5PCIifuZHvyu38UyjP7/jQiMiYueepfXbXnnt3FxuAwJgqglIADJTr9fXP280Gn2OZLOa3+NGfYMDAWAILGEFIDOFQmH9Y25uLj78F3+S95Cmzv/zX3780vc41j8AICveZgDITLFYXP/40J//cd7DmVq//DP/OkqlWP8AgKx4mwEgM9XV1fXPHz54f44jmV733/25iIhYXcl5IADMBAEJQGbOnT29/nl5fjEqq8s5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'
globalThis.DistrictSidearm=sidearm
const ready=Promise.all([sidearm.decode(),...Array.from({length:16},async(_,k)=>{
 const [image,map]=await Promise.all([load(k+'.webp'),load(k+'.png')])
 let canvas=create(1500,600),ctx=canvas.getContext('2d')
 ctx.drawImage(map,0,0)
 let ids=ctx.getImageData(0,0,1500,600).data
 let mask=new Uint8Array(900000)
 for(let i=0;i<mask.length;i++)mask[i]=ids[4*i]
 sprites[k]={image,mask}
})])
const texture=[]
function pattern(id){
 if(texture[id])return texture[id]
 let tile=create(80,80),g=tile.getContext('2d'),seed=567
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const dark='rgba(9,14,20,.34)', light='rgba(255,248,220,.35)'
 function dot(x,y,r,c){g.fillStyle=c;g.beginPath();g.arc(x,y,r,0,Math.PI*2);g.fill()}
 if(id===1||id===5)for(let i=0;i<(id===1?42:320);i++){
  let x=rand()*80,y=rand()*80,c=[dark,light,'#00000055','#cbd8c033'][i%4]
  for(let q=0;q<(id===1?6:1);q++){let r=id===1?rand()*4+2:rand()*1.1+.25
  x+=rand()*8-4;y+=rand()*7-3;for(let a of [-80,0,80])for(let b of [-80,0,80])dot(x+a,y+b,r,c)}
 }
 if(id===2)for(let x=0;x<80;x+=20){g.fillStyle=dark;g.fillRect(x,0,6,80);g.fillRect(0,x,80,6);g.fillStyle=light;g.fillRect(x+10,0,1,80);g.fillRect(0,x+10,80,1)}
 if(id===4)for(let x=-80;x<160;x+=16){g.strokeStyle=dark;g.lineWidth=6;g.beginPath();g.moveTo(x,0);g.lineTo(x-80,80);g.stroke()}
 for(let y=-10;y<100;y+=10)for(let x=-10+(y%20?5:0);x<100;x+=10){
 if(id===3)dot(x,y,1.7,light)
 if(id===6){g.strokeStyle=dark;g.lineWidth=.8;g.beginPath();for(let q=0;q<=6;q++){let t=q*Math.PI/3;g.lineTo(x+5.9*Math.sin(t),y+6.5*Math.cos(t))}g.stroke()}
 if(id===7&&y%20===0&&(x+(y%40===0?10:0))%20===0){
 for(let q=0;q<5;q++)dot(x+3*Math.sin(q*1.257),y+3*Math.cos(q*1.257),2,'#fff2d5be')
 dot(x,y,1.6,'#e5ae43')}
 }
 return texture[id]=g.getImageData(0,0,80,80).data
}
const range=[[0,160],[160,210],[370,230]]
// Details are painted once in the local space of the source garment. The
// original material masks, highlights and wear are applied in piece() before
// skinning. The same swatch is reused by the front and rear sleeve bones.
function sew(k,j,row,o,fabric,h,mask,start) {
 const [,ny,l,r,belt]=anchors[k][j],wide=(r-l)/84,upper=row===1
 const mat=fabric-8,trim=upper?o.gloveTrim:o.shoeTrim
 const base=upper?o.topColor:o.legColor
 const ink='#161b29',cream='#fff3d9',gold='#ffd878',cyan='#5cfff5',ruby='#cc2e4d'
 const dark='rgba(14,20,30,.58)',shade='rgba(6,12,25,.28)',soft='rgba(255,245,229,.42)'
 const accent=[3,4,8,9,12,14,20].includes(base)?ink:cream
 const detail=[7,18,8,6].includes(base)?gold:[10,5,20,19].includes(base)?'#fc9146':[1,16,2].includes(base)?cyan:ruby
 const art=create(300,h),ctx=art.getContext('2d')
 const line=(color,t,...a)=>{ctx.strokeStyle=color;ctx.lineWidth=t;ctx.beginPath();ctx.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)ctx.lineTo(a[i],a[i+1]);ctx.stroke()}
 const shape=(color,...a)=>{ctx.fillStyle=color;ctx.beginPath();ctx.moveTo(a[0],a[1]);for(let i=2;i<a.length;i+=2)ctx.lineTo(a[i],a[i+1]);ctx.closePath();ctx.fill()}
 const rect=(color,x,y,w,h)=>{ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
 const disc=(color,x,y,r)=>{ctx.fillStyle=color;ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fill()}
 const band=(y,depth,color)=>rect(color,-125,y,250,depth)
 const stripes=(y,gap,width,color)=>{for(;y<175;y+=gap)band(y,width,color)}
 const pair=draw=>{for(let sign of [-1,1]){ctx.save();ctx.scale(sign,1);draw(sign);ctx.restore()}}
 const pocket=(x,y,w,t)=>{rect(shade,x,y,w,t);shape(dark,x,y,x+w,y,x+w,y+5,x+w/2,y+10,x,y+5);line(soft,1.3,x,y+5,x+w/2,y+10,x+w,y+5);disc(gold,x+w/2,y+5,1.5)}
 const star=(x,y,r,c)=>{let p=[];for(let a=0;a<10;a++){let b=Math.PI*a/5,t=a%2?r*.46:r;p.push(x+Math.sin(b)*t,y-Math.cos(b)*t)}shape(c,...p)}
 const check=(x,y,w,rows,cols,first,other)=>{for(let i=0;i<rows;i++)for(let t=0;t<cols;t++)rect((i+t)%2?other:first,x+t*w,y+i*w,w,w)}
 const bind=(x,y,t,col=gold)=>{line(ink,6,x,y,x,t);line(col,2,x,y,x,t);rect(col,x-2.6,y,5,7)}
 const crest=(x,y,r,c)=>{shape(c,x-r,y-r,x+r,y-r,x+r,y+2,x,y+r+3,x-r,y+2);star(x,y-1,r*.84,c===gold?ink:gold)}
 const rib=(y,c)=>{band(y,11,dark);band(y+1,2.5,c);band(y+6,2.5,c)}
 const quilt=()=>{for(let x=-240;x<240;x+=28){line(shade,2,x,0,x+145,145);line(soft,1,x+2,0,x+147,145);line(shade,2,x,0,x-145,145)}}
 const button=(x,y,c=gold)=>{disc(ink,x,y+1,2.9);disc(c,x,y,2)}
 const across=(front,rear)=>{if(j===2)return;ctx.save();ctx.translate([0,18,0,-19,0][j],0);ctx.scale(j===1||j===3?.74:1,1);if(j<2)front();else if(rear)rear();ctx.restore()}
 if(mat>=0){
  ctx.save()
  ctx.translate((l+r)/2,upper?ny-96:belt-200)
  ctx.scale(wide,(upper?(belt-ny)/114:(430-belt)/182))
  if(upper?mat>=24:mat>=14){

   // The swatch is drawn before the original fold highlights, dirt, and limb
   // transforms. 114 units from neck to belt, 182 units from belt to sole.
   ctx.lineJoin='round';ctx.lineCap='round'
   const ice='#e0f5ff',sun='#ffb638',red='#f34b45',night='#101627',bone='#fff8e9'
   const curve=(color,width,x,y,...a)=>{
    ctx.beginPath();ctx.moveTo(x,y)
    for(let n=0;n<a.length;n+=4)ctx.quadraticCurveTo(a[n],a[n+1],a[n+2],a[n+3])
    ctx.lineWidth=width;ctx.strokeStyle=color;ctx.stroke()
   }
   const wash=(y,depth,...colors)=>{
    const g=ctx.createLinearGradient(0,y,0,y+depth)
    colors.forEach((c,n)=>g.addColorStop(n/(colors.length-1),c));return g
   }
   const ring=(x,y,r,w,c)=>{
    ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.strokeStyle=c;ctx.lineWidth=w;ctx.stroke()
   }
   const petal=(x,y,r,color)=>{
    for(let n=0;n<5;n++){
     const a=n*Math.PI*.4
     disc(color,x+Math.sin(a)*r*.53,y-Math.cos(a)*r*.53,r*.51)
    }
    disc(gold,x,y,r*.32)
   }
   const starboard=(x,y,s,c)=>{
    ctx.save();ctx.translate(x,y);ctx.scale(s,s)
    ring(0,-12,4,3.4,c);line(c,4,0,-8,0,14);line(c,3.6,-8,-4,8,-4)
    curve(c,4,-13,4,0,22,13,4)
    pair(()=>shape(c,17,0,15,10,8,4));ctx.restore()
   }
   const spar=(x,y,X,Y,r)=>{
    ctx.save();ctx.translate(x,y);ctx.rotate(Math.atan2(Y-y,X-x));const d=Math.hypot(X-x,Y-y)
    line(bone,r*1.7,0,0,d,0)
    for(const u of [0,d])for(const v of [-.78,.78])disc(bone,u,v*r,r)
    ctx.restore()
   }
   // The moving arms sample the straight-on atlas at both angles. Keep
   // embroidery clear of the inset cuffs and the edge of the torso mask.
   const sleeve=paint=>{
    if(j===0||j===4)pair(()=>{ctx.save();ctx.translate(52,17);ctx.rotate(-.21);paint();ctx.restore()})
    else{
     const side=j===1?-1:1
     ctx.save()
     ctx.translate([0,-42,-5,39][j],19)
     ctx.scale(side,1)
     ctx.rotate([0,-.16,.03,-.21][j])
     paint();ctx.restore()
    }
   }
   if(upper){
    switch(mat){

     case 32: { // Karate wrap, stitched piping, gold rank bars and brush crest
      const belt=base===1?'#9d2639':night
      const mon=(x,y,s)=>{
       disc(bone,x,y,s);disc(red,x,y,s*.81)
       ctx.save();ctx.translate(x,y);ctx.scale(s/20,s/20)
       shape(ink,-16,11,-5,-8,-2,-4,4,-16,18,11)
       shape(ice,-3,-4,4,-16,11,-3,5,-6,3,-2)
       line(gold,2.7,-12,8,13,8);ctx.restore()
      }
      band(83,14,belt);band(85,1.5,soft);band(94,1.3,soft)
      sleeve(()=>{
       for(const y of [55,60])line(dark,1.5,-15,y,15,y)
       line(red,4,-16,66,16,66);line(bone,2,-16,69,16,69)
      })
      across(()=>{
       shape(night,-21,-6,21,-6,0,42)
       for(const a of [[21,1,-6,50],[-21,1,24,84]]){
        line(ink,15,...a);line(bone,10,...a);line(shade,2,...a)
       }
       mon(-23,44,12)
       line(belt,9,-4,88,-21,109);line(belt,10,3,90,11,113)
       rect(belt,-10,81,20,16);line(soft,2,-6,83,5,95)
       for(let n=0;n<3;n++)line(gold,1.8,4+n,101+3*n,11+n,99+3*n)
      },()=>{line(shade,2,0,8,0,82);mon(0,43,24)})
      break
     }
     case 33: { // Offset chef closure, checked cuffs and folded scarf
      const scarf=base===7?gold:'#db2841'
      band(96,12,night);band(97,2,cream)
      sleeve(()=>{check(-20,55,6,3,7,night,bone);line(ink,3,-19,55,18,55)})
      across(()=>{
       shape(shade,-29,15,27,15,24,94,-26,94)
       line(night,2,-24,95,-24,20,24,20,24,95)
       pair(()=>{
        for(const y of [34,52,70,87]){
         disc(ink,14,y,4);disc(bone,13,y-1,1.35)
        }
        shape(scarf,0,14,28,0,20,20,6,26,12,47,2,41,-1,26)
       })
       disc('#79152b',0,22,6);line(scarf,7,-5,20,5,23)
      },()=>{
       shape(scarf,-28,4,28,4,0,29)
       line(cream,2,-24,8,0,26,24,8)
       // Crossed fork and kitchen spoon
       line(accent,4,-15,75,12,43)
       disc(accent,12,43,8)
       line(accent,4,16,75,-8,48)
       for(let d of [-4,0,4])line(accent,2.5,-15+d,41-d,-8+d,49-d)
       line(accent,3,-12,53,-4,45)
      })
      break
     }
     case 34: { // Orbital mission suit
      const shell='#26364d',rim='#bac5cb',flare='#ff7d32'
      band(-20,40,shell);band(18,5,ice);band(23,3,flare)
      band(82,15,shell);band(84,3,rim)
      sleeve(()=>{
       for(let y of [46,53,60,67]){rect(shell,-18,y,36,4);rect(rim,-18,y,36,1.6)}
       disc(shell,0,25,13);ring(0,25,12,2,cream)
       disc(flare,0,25,7);line(ice,2,-10,30,10,20)
      })
      across(()=>{
       pair(()=>{
        line(ink,11,26,6,30,41,29,72,21,88)
        line(rim,5,26,6,30,41,29,72,21,88)
        disc(night,28,72,8);ring(28,72,6,2,ice);disc(flare,28,72,3)
       })
       rect(shell,-22,35,44,36);rect(rim,-19,38,38,29)
       rect(night,-16,41,32,13);line(cyan,2,-13,48,-6,48,-3,43,2,51,5,47,12,47)
       for(let n=0;n<4;n++)disc([red,gold,ice,night][n],-12+8*n,60,3)
       rect(rim,-11,82,22,13);rect(shell,-7,85,14,7)
      },()=>{
       disc(shell,0,53,27);ring(0,53,25,2,ice)
       disc(flare,0,53,15)
       curve(bone,3,16,40,36,34,13,51,-34,84,-26,65,-24,61,-16,56)
       star(-14,38,6,gold);star(14,66,4,ice)
      })
      break
     }
     case 35: { // Baseball club pinstripes and stitched 11
      const thread=base===7?night:ruby
      for(let x=-55;x<=55;x+=11)rect(shade,x,0,1.6,110)
      band(99,5,thread);band(105,2,cream)
      const number=(x,y,s)=>{
       ctx.save();ctx.translate(x,y);ctx.scale(s,s)
       // Symmetric block numerals stay readable on the mirrored west views.
       pair(()=>{
        for(const [c,w] of [[night,13],[bone,9],[thread,5]]){
         rect(c,14-w/2,-19,w,38)
         for(const top of [-18,18])rect(c,9-w/2,top-w/2,w+10,w)
        }
       })
       ctx.restore()
      }
      across(()=>{
       line(thread,4,-3,10,-3,99)
       for(let y=21;y<98;y+=15)button(-3,y,cream)
       number(21,49,.48)
       disc(cream,-23,42,12);ring(-23,42,11,2,night)
       for(let s of [-1,1])curve(ruby,2,-23+s*7,34,-23+s*1,42,-23+s*7,50)
      },()=>{number(0,58,1);curve(thread,5,-28,26,0,15,28,26)})
      break
     }
     case 36: { // Sheepskin pilot jacket with exposed pile
      const fur=wash(0,46,'#cfab75','#fff0ce','#e8c184','#946446')
      band(93,11,'#e6c792');band(91,3,'#65371e')
      sleeve(()=>{
       rect('#dfbf88',-19,67,38,18);rect('#673820',-19,66,38,3)
       line('#c99155',2,-2,4,-2,64)
       rect('#643523',-10,16,20,23);rect(gold,-7,19,14,3);rect('#ab7641',-7,25,12,12)
      })
      across(()=>{
       pair(()=>{
        shape(fur,10,-8,37,3,40,24,30,21,23,44,8,35)
        for(let t=0;t<7;t++)disc('#f2d49e',11+t*2,33+t*1.5,3.5)
        line('#deb87f',3,15,44,14,89)
        line(ink,6,32,61,20,82);line(gold,2,32,61,20,82)
       })
       rect('#643523',12,17,24,7);rect(gold,18,16,9,9);rect(ink,20,18,5,5)
      },()=>{
       shape(fur,-37,0,37,0,25,28,0,37,-25,28)
       pair(()=>line('#d8a46c',2.4,36,25,19,44,17,91))
       for(let n=0;n<3;n++)pair(()=>line(gold,3,10,52+n*6,34-4*n,46+n*6))
       disc(ink,0,56,12);star(0,56,10,gold)
      })
      break
     }
     case 37: { // Harlequin satin waistcoat with a crowned spade
      const pip=(x,y,r,c)=>{
       disc(c,x-r*.45,y,r*.55);disc(c,x+r*.45,y,r*.55)
       shape(c,x-r,y,x,y-r*1.5,x+r,y,x,y+r*.2)
       shape(c,x,y-r*.4,x+r*.47,y+r,x-r*.47,y+r)
      }
      sleeve(()=>{
       rect('#f6e7d3',-22,-20,44,111);rect(night,-22,25,44,11);rect(gold,-22,28,44,4)
       line(ink,2,-19,67,18,67);disc(ink,0,75,4);disc(gold,0,75,2.4)
      })
      for(let x=-31;x<36;x+=16)for(let y=7;y<94;y+=22){
       const u=x+(y%4===3?0:8);shape(shade,u-8,y,u,y-11,u+8,y,u,y+11)
      }
      across(()=>{
       pair(()=>{
        shape(night,10,1,35,4,29,19,34,25,9,64,14,20)
        line(gold,2,32,7,26,19,30,25,10,61)
        line(gold,3,14,80,33,75)
        pip(24,59,8,gold)
       })
       ctx.save();ctx.translate(23,38);ctx.rotate(.18)
       rect(cream,-8,-10,16,20);shape(ruby,-6,0,0,-8,6,0,0,8);ctx.restore()
      },()=>{
       shape(gold,-22,19,-10,28,0,12,10,28,22,19,16,38,-16,38)
       disc(ruby,0,29,4);line(cream,3,-16,39,16,39);pip(0,68,21,night);pip(0,68,16,gold)
       line(gold,3,-37,91,0,99,37,91)
      })
      break
     }
     case 38: { // Tiger team knit
      const tiger=(y,s)=>{
       ctx.save();ctx.translate(0,y);ctx.scale(s,s)
       pair(()=>{
        disc(night,24,-21,11);disc('#ffc042',24,-21,7)
        shape(night,0,-30,24,-23,35,0,29,18,0,34)
        shape('#ff9b21',0,-26,20,-21,32,0,25,15,0,30)
        shape(night,20,-20,10,-7,24,-14,30,-7,12,-4,31,1,29,9,14,7,25,16,9,14)
        shape(cream,4,2,11,8,22,10,18,23,0,29,0,18)
        shape(night,3,3,19,-3,14,5,8,7);disc(gold,11,3,2.3)
       })
       shape(night,-6,-28,6,-28,0,-5);shape(night,-8,11,8,11,0,19)
       line(night,2,-6,23,0,19,6,23)
       ctx.restore()
      }
      sleeve(()=>{for(let y=2;y<72;y+=17){shape(night,-19,y,9,y+6,-19,y+10);shape(sun,18,y+5,0,y+12,18,y+16)}})
      rib(97,sun);across(()=>tiger(63,.89),()=>tiger(58,1))
      break
     }
     case 39: { // Split-fountain rock show print
      const bolt=()=>{
       disc('#f43779',0,59,29)
       for(let y of [35,48,61,74])rect(night,-31,y,62,3)
       shape(night,0,16,31,16,10,48,26,48,-23,100,-9,66,-28,66)
       shape(gold,3,20,23,20,2,52,18,52,-15,88,-2,61,-19,61)
       star(-25,23,8,cyan);star(24,85,6,cyan)
      }
      sleeve(()=>{line(cyan,5,-18,23,16,23);line('#fc3379',5,-18,31,16,31)})
      across(bolt,bolt);break
     }
     case 24: { // Satin souvenir jacket, crane over red sun
      const silk=wash(0,107,'#f7e1ac','#ffeec9','#e6b270')
      pair(()=>{
       if(j===0||j===4)shape(silk,36,4,110,4,110,106,47,106,40,37)
       if(j===0||j===4)line(sun,2,35,7,40,40,43,91)
      })
      sleeve(()=>{
       if(j>0&&j<4)rect(silk,-16,-2,33,87)
       line('#a6613d',8,0,0,0,75);line('#ffcc70',4,0,0,0,75)
       for(let n of [15,38,61]){disc(ink,0,n,8);petal(0,n,6.5,red)}
      })
      rib(99,gold)
      across(()=>{
       pair(()=>{
        curve(gold,2.1,14,61,31,51,27,27)
        shape('#81ccb2',20,51,16,38,22,43,24,48)
        shape('#81ccb2',26,44,37,37,35,43,29,48)
        petal(22,34,9,'#ff7d80');petal(31,25,5.4,cream)
        line(ink,5,22,72,33,89);line(gold,2,21,72,32,89)
       })
      },()=>{
       disc('#db3741',0,49,31);ring(0,49,31,1.8,gold)
       for(let y of [29,35,67,73]){
        const x=y<40?-36:11
        line(gold,2.7,x,y,x+24,y)
       }
       // Folded feathers, extended neck and a long pointed bill.
       shape(cream,-28,71,-14,51,-33,20,-16,27,-6,40,1,49,11,44,31,15,29,34,19,50,5,59,-8,61)
       shape('#d6bba1',-16,28,-10,47,-25,32,-14,49,1,55)
       shape('#efc69f',28,27,13,50,4,54,8,45)
       shape(ink,-32,20,-21,25,-14,39,-26,28,-22,37)
       shape(ink,32,12,30,29,23,38,26,26,18,33)
       curve(cream,5,0,55,23,57,18,40,16,33,25,37)
       disc(cream,24,37,4.5);disc(red,24,34.5,3.3)
       shape(gold,26,36,39,41,26,39);disc(ink,25,37,1.4)
       line(gold,1.5,-6,59,-21,79);line(gold,1.5,-4,60,-15,82)
       petal(27,80,6,'#ff8481');petal(-30,58,5,'#ffbcb7')
      })
      break
     }
     case 25: { // Expedition down jacket, rolled seams and welded zips
      band(-14,43,night);band(26,3,ice)
      for(let y=29;y<100;y+=19){
       band(y,19,wash(y,19,'#090f276d','#ffffff4a','#fffafa12','#0a122215','#070b239e'))
       band(y+17,2,'#12193099')
      }
      band(103,11,night);band(103,2,ice)
      sleeve(()=>{
       disc(night,0,27,12);ring(0,27,10.3,1.4,ice)
       shape(ice,-8,31,-2,21,1,27,4,24,8,31)
       line(sun,3,-6,36,6,36)
      })
      across(()=>{
       bind(0,7,109,sun)
       pair(()=>{
        line(night,5,18,68,30,90);line(ice,1.8,18,68,30,90);rect(sun,16,68,5,7)
       })
       shape(ice,11,24,18,11,24,20,28,15,34,24);line(sun,2,13,30,31,30)
       rect(night,-32,39,23,7);rect(sun,-29,40,6,8)
      },()=>{
       shape(night,-37,25,-27,39,-2,49,22,40,37,25)
       line(ice,2,-30,34,-2,46,26,35)
       shape(ice,-16,32,-4,13,2,24,7,18,16,32)
       shape(sun,-8,32,-4,23,1,32)
      })
      break
     }
     case 26: { // Naval reefer, braided cuff ranks and a double row of brass
      band(93,7,dark);band(107,2,gold)
      sleeve(()=>{
       for(let y of [56,62,69])line(gold,y===69?5:2.6,-18,y,18,y)
       star(0,44,8,gold)
       rect(night,-10,-8,20,13);rect(gold,-10,-8,20,4)
      })
      across(()=>{
       shape(night,-27,-2,27,-2,17,29,-12,55)
       shape(cream,-15,0,15,0,1,30)
       shape('#b52d3e',-5,6,5,6,3,13,5,24,-1,36,-5,23,-3,12)
       shape('rgba(9,19,32,.33)',-36,36,18,14,18,110,-36,110)
       line(gold,1.7,19,23,19,94)
       pair(()=>{
        shape(night,13,-3,35,11,24,18,33,23,0,46,11,18)
        line(gold,2,30,11,21,19,31,23,1,46)
        line(night,8,27,6,50,11);line(gold,4,27,6,50,11)
        for(let y of [46,64,82]){
         disc(night,14,y+1,5);disc('#d79025',14,y,4.4);disc(gold,14,y-1,3.6);disc(cream,13,y-2,1.4)
         line(gold,1.3,18,y,23,y-1)
        }
       })
       rect(night,-13,91,26,11);rect(gold,-10,92,20,9);rect(ink,-6,94,12,5)
      },()=>{
       line(night,4,0,11,0,93);line(soft,1,2,11,2,93)
       shape(night,-35,2,35,2,29,19,0,26,-29,19)
       line(gold,2,-31,14,0,22,31,14)
       starboard(0,49,.9,gold)
       rect(night,-26,85,52,11);line(gold,1.8,-24,87,24,87);button(-21,91);button(21,91)
      })
      break
     }
     case 27: { // Bones printed on the upper arm and both forearms
      sleeve(()=>{
       spar(0,7,0,37,4.7);spar(-5,51,-4,76,2.8);spar(5,51,4,76,2.8)
      })
      across(()=>{
       pair(()=>{
        curve(bone,5.3,4,27,20,12,32,24)
        for(let n=0;n<5;n++){
         let y=34+10*n,w=31-Math.abs(n-2)*2
         curve(bone,5.4,4,y,w-6,y-10,w,y+4)
        }
        curve(bone,5.4,3,72,15,85,27,87)
       })
       shape(bone,-5,26,5,26,3,55,0,69,-3,55)
      },()=>{
       // A skull below the hood, crossed bones on the pocket line.
       spar(-21,77,21,95,3.6);spar(21,77,-21,95,3.6)
       disc(bone,0,47,23);rect(bone,-14,58,28,14)
       pair(()=>{
        disc(night,10,48,7.2);line(night,2.4,6,67,6,73)
        shape(night,2,54,6,60,1,60)
       })
       line(night,2.4,0,67,0,74)
      })
      break
     }
     case 28: { // Pit lane jacket, roundels, checkered sleeve inserts
      const flash=base===9?red:sun
      band(95,14,night);band(98,3,flash)
      sleeve(()=>{
       rect(night,-13,-18,26,83);check(-11,-1,7.4,8,3,cream,night)
       rect(flash,-13,58,26,6);line(cream,2,-14,-9,-14,65)
      })
      const badge=(x,y,s)=>{
       ctx.save();ctx.translate(x,y);ctx.scale(s,s)
       disc(night,0,0,26);disc(cream,0,0,23)
       ctx.transform(1,0,-.13,1,0,0)
       ring(0,-7,6.5,6.6,night);ring(0,6.8,7.4,6.6,night)
       ctx.restore()
      }
      across(()=>{
       pair(()=>{
        shape(cream,13,0,34,2,27,43,32,80,34,95,19,95,13,59)
        line(flash,4,12,4,15,60,21,95)
        line(night,2,10,5,13,60,19,95)
       })
       rect(night,-36,25,25,13);rect(flash,-33,28,17,3);rect(cream,-33,33,12,2)
       badge(23,42,.57)
       check(-31,77,6,2,3,night,cream)
      },()=>{
       rect(night,-16,4,32,91);rect(cream,-12,4,24,91);rect(flash,-5,4,10,91)
       pair(()=>{
        for(let t=0;t<3;t++)line(cream,4,20,47+t*7,39-3*t,40+t*7)
       })
       badge(0,51,1.09)
      })
      break
     }
     case 29: { // Western shirt with scalloped contrast yoke and red roses
      const leather=wash(0,61,'#f8dd99','#e7bf7e','#ba703a')
      const rose=(x,y)=>{
       curve('#416246',3,x,y,x+9,y+12,x-5,y+15)
       shape('#387553',x+2,y+9,x+12,y+3,x+10,y+10,x+2,y+12)
       petal(x,y,8,'#c92b36');curve('#ff8881',2.1,x-3,y+3,x-7,y-6,x+1,y-4,x+5,y-3,x+2,y+1)
      }
      sleeve(()=>{
       rect(leather,-15,48,30,10);rect(ink,-15,48,30,2);disc(cream,2,54,3)
      })
      across(()=>{
       pair(()=>{
        shape(leather,9,0,40,1,42,28,31,29,22,42,11,31)
        line(cream,2,11,31,22,42,31,29,42,28)
        shape(ink,12,1,27,7,11,19)
        curve(gold,2.2,35,30,34,46,21,46,13,46,15,59)
        rose(24,28)
        for(let y=20;y<108;y+=23)button(11,y,cream)
        line(gold,1.6,9,19,9,112)
       })
      },()=>{
       shape(leather,-44,0,44,0,44,29,28,27,0,50,-28,27,-44,29)
       line(cream,2.4,-44,29,-28,27,0,50,28,27,44,29)
       pair(()=>{
        curve(cream,5,8,53,32,53,35,34)
        shape(cream,0,47,16,47,14,58,9,65,5,81,0,85)
        shape(ink,5,56,13,53,11,60,7,62)
        disc(ink,2.8,78,2)
        rose(24,20)
       })
      })
      break
     }
     case 30: { // Slatted sunset, silhouetted palm trees and breakers
      const sunset=()=>{
       ctx.save();ctx.translate(0,11);ctx.scale(.9,.9)
       disc(wash(20,63,'#fff696','#ffb043','#ff7640','#ed366d','#9e56cd'),0,53,31)
       for(let y of [50,58,66,74])rect(ink,-31,y,62,2.4)
       for(let [x,y,s] of [[-15,38,1],[15,51,.75]]){
        ctx.save();ctx.translate(x,y);ctx.scale(x<0?s:-s,s)
        curve(night,4,-7,39,4,14,0,0)
        for(let a of [-2,-1.3,-.56,.25,1.1,1.8]){
         ctx.save();ctx.rotate(a);shape(night,0,2,-4,-5,-3,-12,4,-18,1,-11,3,-10,1,-7,3,-5);ctx.restore()
        }
        ctx.restore()
       }
       for(let n=0;n<3;n++){
        let y=75+n*6
        curve([ice,'#58dcd4','#6cadfd'][n],3.5,-32,y,-23,y-6,-16,y,-7,y+6,0,y,9,y-6,16,y,23,y+6,32,y)
       }
       ctx.restore()
      }
      across(sunset,sunset);break
     }
     case 31: { // Sailor shirt, silk square collar and neckerchief
      const navy='#152953'
      sleeve(()=>{rect(navy,-20,27,40,12);rect(cream,-20,31,40,3)})
      across(()=>{
       pair(()=>{
        shape(navy,15,-4,42,6,10,49,0,51)
        line(cream,2,33,1,6,42,1,43)
        line(cream,1.8,28,0,5,34)
        shape('#d33745',2,56,24,89,13,85,8,97,-1,60)
        line('#ff7769',1.8,3,60,14,83)
       })
       shape(red,-15,56,0,61,15,56,7,68,-6,68)
       rect(gold,-8,65,16,5)
      },()=>{
       shape(navy,-39,3,39,3,30,55,-30,55)
       for(let t of [0,5])line(cream,2,-34+t,5,-27+t,51-t,27-t,51-t,34-t,5)
       starboard(0,25,1,cream)
      })
      break
     }
    }
   }else{
    // Leg motifs turn with the near seam. At a side view the same
    // side-on pattern is sampled twice, once for each animated leg.
    const panels=paint=>pair(sign=>{
     if(j===2&&sign===1)return
     const off=j===2?-4:[39,42,0,42,39][j]+sign*[0,13,0,-13,0][j]
     const center=j===2?2:22+sign*[0,3,0,-3,0][j]
     paint(off,center,sign)
    })
    switch(mat){

     case 18: { // Drawstring gi with a cotton ankle binding
      band(1,6,dark);band(104,5,shade);band(109,7,bone);band(117,3,red)
      panels((x,c)=>{
       line(dark,3,x-6,6,x-10,57,x-4,102);line(soft,2,x-3,6,x-7,57,x-1,102)
       rect(night,x-15,16,14,20);disc(red,x-8,24,5);line(gold,2,x-13,32,x-3,32)
      })
      across(()=>{pair(()=>line(bone,3,0,4,5,9,7,26));disc(ink,0,4,4)})
      break
     }
     case 19: { // Woven kitchen check
      for(let x=-72;x<65;x+=9)rect(shade,x,0,5,130)
      for(let y=0;y<130;y+=9)band(y,5,shade)
      check(-72,0,9,15,16,'#ffffff30','#11142442')
      band(0,7,ink);band(109,5,ink);band(114,2,ruby)
      panels((x,c)=>{line(ink,4,x,0,x-1,110);line(cream,1,x,0,x-1,110)})
      break
     }
     case 20: { // Pressure seals and articulated guards
      for(let y of [6,42,98]){band(y,11,ink);band(y+3,4,ice);band(y+8,2,'#ff7d32')}
      panels((x,c)=>{
       rect(night,x-10,14,19,25);rect(ice,x-7,18,13,15);rect('#ff7d32',x-7,19,13,6)
       shape(ink,c-15,59,c-8,52,c+10,52,c+16,59,c+16,79,c+8,86,c-8,86,c-15,79)
       rect('#8a9aaa',c-11,58,23,22)
       for(let y=62;y<=76;y+=6)line(ice,2,c-7,y,c+8,y)
      })
      break
     }
     case 21: { // Baseball piping and stirrups
      for(let x=-55;x<=55;x+=11)rect(shade,x,0,1.6,90)
      band(0,8,ink);band(89,27,bone);band(88,5,ink)
      for(let y of [96,103])band(y,4,base===7?night:ruby)
      panels((x,c)=>{
       line(ink,5,x-2,3,x,63,x+4,120);line(cream,2,x-2,3,x,63,x+4,120)
       if(j===4)line(ink,2,c-11,9,c+11,9)
      })
      break
     }
     case 14: { // Gold braid and outside-seam buttons
      band(0,7,night)
      panels((x,center)=>{
       line(night,11,x-3,0,x,52,x+2,128)
       line(gold,4,x-4,0,x-1,52,x+1,128)
       line(sun,1.6,x,0,x+3,52,x+5,128)
       for(let y of [12,23,34])button(x-4,y)
       if(j===0||j===4)line(soft,1.5,center,19,center+6,119)
      })
      break
     }
     case 15: { // Jointed bones on the joggers
      panels((x,c)=>{
       spar(c,15,c+3,51,5.5)
       disc(bone,c+3,65,6)
       spar(c-2,79,c,111,3.3);spar(c+8,79,c+7,111,3.3)
      })
      break
     }
     case 16: { // Racing check panels and kneecaps
      band(0,6,night);band(111,12,night);band(112,4,cream)
      panels((x,c)=>{
       ctx.save();ctx.translate(x-2,1);ctx.rotate(-.064)
       rect(night,-10,0,20,111);rect(base===9?red:sun,-9,0,3,110)
       check(-6,0,6.5,8,2,cream,night);check(-6,71,6.5,6,2,cream,night)
       ctx.restore()
       shape(night,c-16,51,c-4,45,c+18,52,c+14,75,c+1,80,c-13,72)
       line(cream,4,c-11,53,c+4,59,c+14,54)
       line(base===9?red:sun,4,c-10,61,c+4,67,c+13,62)
      })
      break
     }
     case 17: { // Inlaid suede and floral stitching
      panels((x,c)=>{
       const tan=wash(8,110,'#ffcf7f','#a45a2b','#dc9750','#845436')
       shape(tan,x-8,0,x+11,0,x+16,126,x-10,126,x-5,80,x-13,52,x-7,26)
       line(cream,1.8,x-8,0,x-7,26,x-13,52,x-5,80,x-10,126)
       curve(gold,2,x-1,12,x-16,34,x,47,x+7,54,x,66)
       petal(x-4,41,7,'#b5263d')
       for(let y of [86,96,106])line(gold,2,x-6,y,x+2,y+5,x+9,y)
       if(j===4)line(gold,2,c-11,12,c,19,c+11,12)
      })
      break
     }
    }
   }
  } else if(upper){
   // All around the cloth, including the sleeves and side panels.
   switch(mat){
    case 0: band(102,5,dark);band(104,1.5,gold);break
    case 1: pair(()=>{rect(cream,39,0,70,122);rect(dark,39,91,70,4)});band(104,8,dark);break
    case 2: for(let x=-100;x<101;x+=9)line(soft,1.1,x,0,x*1.08,125);break
    case 3: rib(98,cream);pair(()=>{rect(cream,43,0,75,98);rect(detail,43,37,75,5);rect(ink,43,46,75,4)});break
    case 4: shape(dark,-120,0,70,0,-60,122,-120,122);line(accent,5,73,0,-57,122);line(detail,3,81,0,-49,122);break
    case 5: band(36,29,ink);check(-120,38,8,3,30,cream,ink);break
    case 6: for(const y of [34,77]){band(y,16,'#dbfc36');band(y+4,8,'#e0ebe7');band(y+10,2,shade)}break
    case 7: band(0,62,cream);stripes(6,11,2,shade);band(62,44,shade);break
    case 8: band(22,15,dark);band(79,10,ink);band(91,15,dark);break
    case 9: shape(ink,-102,15,0,45,102,15,102,32,0,62,-102,32);line(cream,5,-102,19,0,49,102,19);line(detail,3,-102,29,0,59,102,29);rib(102,cream);break
    case 10: pair(()=>{rect(ink,31,0,32,125);rect(cream,31,0,4,125)});rib(101,cream);break
    case 11: stripes(5,36,17,accent);stripes(25,36,4,detail);break
    case 12: band(5,21,'#e8dcc2');band(32,4,shade);band(32,1.5,gold);band(96,2,gold);break
    case 13: stripes(0,24,11,shade);stripes(6,24,1.4,soft);for(let x=-96;x<=96;x+=24){rect(shade,x,0,11,115);rect(soft,x+6,0,1.4,115)}break
    case 14: quilt();rib(98,accent);break
    case 15: stripes(9,13,5,accent);band(96,6,ruby);break
    case 16:
     for(let y=20;y<120;y+=31)for(let x=-65;x<66;x+=39){
      ctx.save();ctx.translate(x+(y%2?18:0),y);ctx.rotate(.26)
      line(ink,2,0,0,2,11)
      for(let q=-2;q<=2;q++){ctx.save();ctx.rotate(q*1.15);shape(cream,0,0,4,-5,0,-10,-1,-4);ctx.restore()}
      ctx.restore()
     }break
    case 17: band(0,19,accent);band(38,4,detail);band(46,3,accent);break
    case 18: stripes(9,17,4,dark);stripes(13,17,2,soft);band(0,14,'#dfd0b9');rib(101,ink);break
    case 19: band(6,26,dark);band(32,4,cream);band(36,3,'#f6cf48');band(90,3,soft);break
    case 20: band(-6,31,'#d9c0a2');rib(98,'#c58c53');pair(()=>{rect(dark,44,28,37,26);rect('#ff8a44',46,29,6,20)});break
    case 21: pair(()=>{rect(shade,39,0,55,125);rect(cream,40,38,62,7);rect(detail,40,48,62,5)});rib(94,accent);break
    case 22: shape(shade,-94,-5,36,-5,-37,125,-94,125);band(98,8,ink);break
    case 23: quilt();band(42,10,ink);band(46,3,cyan);band(89,9,ink);band(92,3,detail);break
   }
   across(()=>{
    if(mat<=2){
     shape('#fffaf1',-21,-5,21,-5,0,72)
     pair(()=>{
      shape(mat===1?dark:ink,19,0,33,15,22,22,29,26,0,78,11,30)
      line(mat===0?gold:soft,1.5,20,2,12,30,0,77)
      shape('#dedacf',0,15,18,1,11,28)
     })
     if(mat===2)shape(ruby,-7,9,7,9,3,20,5,48,0,59,-5,48,-3,20)
     else {pair(()=>shape(mat===0?ink:ruby,0,16,13,11,12,24,0,19));disc(mat===0?gold:ink,0,17,3)}
     if(mat===1){for(let y of [36,47,57])button(0,y,ink);rect('#ece6ce',-31,53,14,7)}
     else{shape(cream,19,46,24,40,26,44,31,39,33,46);rect(ink,17,46,18,4)}
     button(0,78);button(0,93)
    }
    switch(mat){
     case 3: crest(21,37,11,ink);for(let y=22;y<105;y+=19)button(0,y);break
     case 4: line(cream,3,-12,0,-13,49);line(cream,3,12,0,11,41);star(24,54,9,detail);break
     case 6: pair(()=>{rect('#dffc32',14,1,11,85);rect('#eff3dd',17,1,5,85)});bind(0,13,107,ink);break
     case 7: pair(()=>{rect(ink,18,0,10,79);button(23,42)});rect('#343643',-29,47,58,63);pocket(-19,55,38,23);break
     case 8: pair(()=>{line(ink,10,26,0,19,82);line(soft,1.5,25,3,19,83);pocket(4,42,19,31);rect('#ccc7b4',17,32,9,6)});rect(gold,-10,80,20,7);break
     case 9: bind(0,7,111,cream);star(21,35,7,cream);break
     case 10: crest(0,48,22,ink);break
     case 11: case 17: pair(()=>shape(accent,0,12,21,0,14,30));rect(accent,-4,10,8,27);button(0,28,ink);crest(20,42,7,ink);break
     case 12: pair(()=>{shape('#f7e6cc',22,0,37,16,15,32,0,22);pocket(13,41,20,23)});break
     case 13: pocket(-31,33,21,22);break
     case 14: for(let x=-38;x<40;x+=19)shape(x===0?detail:accent,x-9,58,x,42,x+9,58,x,74);break
     case 15: shape(ruby,-18,6,0,21,18,6,0,32);break
     case 18: bind(0,0,110,accent);pair(()=>pocket(10,64,20,25));break
     case 19: bind(0,3,108,'#ffd638');line(ink,5,9,53,29,46);line(cream,2,9,52,29,45);break
     case 20: crest(22,42,10,ink);button(-20,32);button(-20,43);break
     case 21: line(cream,6,-42,15,-3,58,39,15);line(detail,4,-42,27,-3,70,39,27);bind(0,5,98,ink);break
     case 22: line(ink,9,-17,7,25,96);line(gold,2,-17,7,25,96);pair(()=>button(24,27));break
     case 23: pair(()=>{line(ink,13,25,0,22,71,10,100);line(cyan,3,23,0,20,71,8,100)});crest(0,43,9,ink);break
    }
   },()=>{
    switch(mat){
     case 0: case 1: case 2: line(shade,1.5,0,5,0,110);break
     case 3: star(0,48,30,cream);star(0,48,20,detail);break
     case 6: rect(ink,-26,43,52,20);line('#dffc32',4,-18,59,0,48,18,59);break
     case 7: case 8: case 23: pair(()=>line(ink,9,26,4,-23,102));rect(gold,-7,41,14,10);break
     case 10: case 20: star(0,48,25,accent);break
     case 21: line(cream,6,-41,21,0,61,41,21);line(detail,4,-41,31,0,71,41,31);break
    }
   })
  } else {
   // Trouser seams and side pockets rotate around each leg.
   const off=[0,11,20,11,0][j]
   if(mat===1)for(let x=-68;x<68;x+=9)rect(soft,x,0,1.4,155)
   if(mat===2){band(111,15,soft);band(112,2,dark)}
   if(mat===4||mat===11){for(let y of [88,107]){band(y,9,mat===4?'#cdf340':ink);band(y+3,3,cream)}}
   if(mat===5)band(61,7,dark)
   if(mat===7||mat===10){rib(49,cream);band(1,6,ink)}
   if(mat===10)for(let y=8;y<48;y+=12)for(let x=-96;x<94;x+=28)line(y===20?cream:dark,4,x,y,x+8,y-5,x+14,y,x+24,y+2,x+28,y)
   if(mat===12){band(23,8,shade);band(87,5,dark);band(96,3,soft)}
   if(mat===13){for(let y=55;y<88;y+=7){band(y,4,dark);band(y+1,1,soft)}}
   pair(sign=>{
    if(j===2&&sign===1)return
    let x=j===2?-2:36-sign*off
    if([0,6,7,8,13].includes(mat)){
     rect(mat===0?ink:mat===8?'#efe2c9':accent,x-4,0,mat===8?3:6,147)
     if(mat===6||mat===7)rect(accent,x-11,0,3,147)
     if(mat===13)rect(detail,x-9,0,3,147)
     if(mat===0)rect(soft,x,0,1.6,147)
    }
    if([4,5,9,11,12].includes(mat)){
     pocket(x-12,mat===9?18:32,23,mat===9?23:30)
     if(mat===5||mat===12)rect('#faa144',x-8,45,5,14)
    }
    if(mat===3){
     let pos=sign>0?44:76
     rect(sign>0?soft:dark,10,pos,22,24)
     for(let x=12;x<33;x+=5){rect(cream,x,pos+1,2.5,1);rect(cream,x,pos+22,2.5,1)}
    }
    if(mat===8){rect(soft,9,36,18,3);rect(soft,8,43,13,2)}
    if(j>=3&&[1,2,3,8].includes(mat))pocket(9,9,23,21)
   })
  }
  ctx.restore()
 }
 const result=[mat>=0?ctx.getImageData(0,0,300,h).data:null,null]
 if(!trim)return result
 ctx.clearRect(0,0,300,h)
 // Use the precise hand or sole mask bounds for each source atlas angle.
 const mid=(l+r)*.5
 for(let n=0;n<(j===2?1:2);n++){
  let ax=300,ay=h,bx=0,by=0
  for(let y=100;y<h;y++)for(let x=0;x<300;x++){
   if(j!==2&&Number(x>mid)!==n)continue
   if(mask[(y+start)*1500+j*300+x]!== (upper?5:7))continue
   ax=Math.min(ax,x);ay=Math.min(ay,y);bx=Math.max(bx,x);by=Math.max(by,y)
  }
  if(bx<=ax||by<=ay)continue
  ctx.save();ctx.translate((ax+bx)*.5,ay);ctx.scale((bx-ax)/40,(by-ay)/48)
  ctx.beginPath();ctx.rect(-20,0,41,49);ctx.clip()
  if(upper){
   let type=o.gloves
   if(trim===3){
    band(1,8,ink);band(3,2,type===3?'#ffca52':cream)
    if(type===1){line(cream,3,-19,12,-3,19,18,12);line(cream,2,-19,17,-3,24,18,17)}
    else if(type===2){for(let x=-12;x<=12;x+=8){disc(ink,x,20,3.8);disc('#687183',x-1,19,1.9)}}
    else {band(12,10,'#ffc641');band(15,4,'#fff6ba')}
   }else if(trim===1){
    band(4,6,type===2?gold:cream)
    if(type===2){for(let x=-10;x<=10;x+=10)line(soft,2,x,14,x*.8,30)}
    if(type===1)line(ink,5,-17,16,-3,31,14,16)
    if(type===3){band(15,10,ink);band(19,4,'#ffb33a')}
   }else{
    band(2,9,ink);band(6,2,gold)
    if(type===1)check(-22,16,7,2,7,cream,ink)
    if(type===2)for(let x=-10;x<=10;x+=10)disc(ink,x,24,3)
    if(type===3){line(cream,4,-18,15,0,23,18,15);line(gold,4,-18,22,0,30,18,22)}
   }
  }else{
   let type=o.shoes,leather=[1,4,5,7,8].includes(type)
   band(39,10,leather?ink:cream)
   band(39,2,leather?soft:ink)
   if(trim===1){
    if(type===1){band(19,8,ink);rect(gold,-8,21,16,4)}
    if(type===2){line(ink,7,-22,30,-9,19,3,24,20,7);line(cream,3,-22,30,-9,19,3,24,20,7)}
    if(type===3){band(5,8,cream);star(0,21,8,gold)}
    if(type===4){band(27,12,'#626a74');band(28,2,'#c1c8cf')}
    if(type===6){for(let x=-9;x<=12;x+=10)line(ink,4,x-6,27,x+3,14)}
    if(type===7){band(20,12,dark);for(let y=5;y<=19;y+=5)line(cream,2,-9,y,9,y+3)}
   }else{
    if(type===1){band(-1,29,cream);for(let y=7;y<30;y+=7)disc(ink,10,y,2)}
    if(type===2){band(26,10,ink);band(31,5,'#e8fb60');line(cream,5,-20,6,19,23)}
    if(type===3)check(-24,7,8,3,7,cream,ink)
    if(type===5){for(let y of [7,18]){band(y,6,ink);rect(gold,-7,y-1,13,8);rect(ink,-4,y+1,7,4)}}
    if(type===6){band(-1,12,cream);band(18,4,'#317266');band(32,4,cream)}
    if(type===8){band(5,9,'#f1fd38');band(8,4,cream);band(28,11,ink)}
   }
  }
  ctx.restore()
 }
 result[1]=ctx.getImageData(0,0,300,h).data
 return result
}

function piece(k,j,row,o){
 const [start,h]=range[row], fabric=row===1?o.fabric:row===2?o.legFabric:0
 const values=row===0?[o.hairColor,o.hatColor,o.skin]:row===1?[o.topColor,o.gloveColor,o.skin]:[o.legColor,o.shoeColor,o.skin]
 const style=row===1?o.top:row===2?o.legs:0
 const key=[k,j,row,style,o.wear,o.shirtWear,o.pantsWear,o.shoeWear,fabric,row===2?o.shoeTrim:row===1?o.gloveTrim:0,...values].join(':')
 if(cache.has(key))return cache.get(key)
 const {image,mask}=sprites[k],c=create(300,h),g=c.getContext('2d')
 g.drawImage(image,j*300,start,300,h,0,0,300,h)
 if(style>=9||o.shoeTrim||o.gloveTrim||o.wear||o.shirtWear||o.pantsWear||o.shoeWear||fabric||values.some(Boolean)){
 const img=g.getImageData(0,0,300,h),d=img.data
 const palette=channel.map(name=>name&&o[name]?rgb(colors[name][o[name]][1]):null),pat=fabric&&fabric<8?pattern(fabric):null
 const motif=(fabric>=8||row===1&&o.gloveTrim||row===2&&o.shoeTrim)?sew(k,j,row,o,fabric,h,mask,start):null
 const marks=row===0&&o.hairColor>0?globalThis.districtDyeMarks(k,j):null
 const norm=[0,[71,70,67,59,49,48,57,57,42,40,104,100,60,62,158,169][k],166, [47,136,0,0,0,0,152,147,0,0,0,0,80,80,56,56][k],
 [51,124,122,122,79,79,77,77,42,42,91,91,64,64,64,64][k],k>=14?149:51,[45,76,160,155,42,43,50,57,94,96,86,86,65,65,145,145][k], [57,138,55,55,83,83,137,137,53,53,87,87,74,75,152,152][k]]
 if(row===1&&o.top>=9&&!o.topColor)palette[4]=rgb(['#233c61','#198485','#ba894e','#a82938'][o.top-9])
 if(row===2&&o.legs>=9&&!o.legColor)palette[6]=rgb(['#24344e','#22384a','#b98d58','#2a2939'][o.legs-9])
 for(let y=0;y<h;y++)for(let x=0;x<300;x++){
  let i=(y*300+x)*4
  if(!d[i+3])continue
  let id=mask[(y+start)*1500+j*300+x],color=palette[id]
  if(id===1&&marks){
   const [eye,other,ey,mx,my]=marks
   if((Math.abs(y-ey)<=13&&(Math.abs(x-eye)<14||Math.abs(x-other)<14))||
      (k%2&&Math.abs(y-my)<=10&&Math.abs(x-mx)<=16))color=null
  }
  if(row===1&&(k===10||k===11)&&id===4&&d[i]>d[i+1]+20&&d[i+1]>d[i+2]+15){id=2;color=palette[2]}
  const material=motif&&(id===(row===1?4:6)||id===(row===1?5:7))?motif[id===(row===1?4:6)?0:1]:null
  if(material&&material[i+3]){
   const blend=material[i+3]/255,base=color||[d[i],d[i+1],d[i+2]]
   color=[0,1,2].map(a=>base[a]*(1-blend)+material[i+a]*blend)
  }
  if(color){
   const lit=.29*d[i]+.58*d[i+1]+.13*d[i+2],n=norm[id]||90
   const l=id===6&&(k===4||k===5)&&(fabric===23||fabric===24||fabric===29)&&lit>n?n+(lit-n)*.12:lit
   const p=Math.min(1,Math.pow(l/n,.84)),b=Math.max(0,(l-n)/(265-n))
   for(let a=0;a<3;a++)d[i+a]=color[a]*p+(255-color[a])*b
  }
  const level=(id===4?o.shirtWear:id===6?o.pantsWear:id===7?o.shoeWear:0)??o.wear
  if(level){
    // Position scuffs on the garment, so their placement follows each bone.
    const hash=Math.abs(Math.sin(Math.floor(x/2)*79+Math.floor(y/2)*253.5)*199)
    const grain=hash-Math.floor(hash),factor=level/3
    const patch=Math.sin(x*.081+y*.13)*Math.sin(x*.156-y*.03)*.42+.44+grain*.28
    const stain=clamp((patch-.83+factor*.44)*.87,0,.75)
    const wearMark=(Math.sin(y*.72+.14*x+.6*Math.sin(.25*x))>.8&&patch>1.12-factor*.34)
    for(let a=0;a<3;a++){
     const soot=d[i+a]*[.58,.46,.37][a]
     d[i+a]=(d[i+a]*(1-stain)+stain*soot)*(wearMark?.46:1)+(wearMark?grain*46:grain*factor*9)
    }
  }
  if(pat&&(id===4||id===6)){
   let t=(y%80*80+(x+j*14)%80)*4,p=pat[t+3]/255*.83
   for(let a=0;a<3;a++)d[i+a]=d[i+a]*(1-p)+p*pat[t+a]
  }
 }
 g.putImageData(img,0,0)
 }
 if(row===1&&style>=9&&Math.floor(k/2)===(style===12?5:7))uniformTop(g,k,j,o)
 if(row===2&&style>=9&&Math.floor(k/2)===(style===12?5:7))uniformLegs(g,k,j,o)
 if(cache.size>=90)cache.delete(cache.keys().next().value)
 cache.set(key,c)
 return c
}
const hatsFor=[1,0,0,3,0,0,4,5],handsFor=[1,0,0,0,2,0,1,3,0,3,3,3,0]
const baseLooks={hat:0,gloves:0,shoes:0,head:1,top:8,legs:8}
const rigs=new Map()
const clamp=(n,a,b)=>Math.max(a,Math.min(b,n))
const tau=2*Math.PI
const motions={}
function clip(key,name,frames=9,fps=12,loop=false){
 const small=key==='walk'||key==='idle'
 motions[key]={name,frames,fps,loop,width:small?168:294,height:small?252:294}
}
// Timings are measured in display frames at 30 Hz. Sample with an arbitrary
// continuous phase. Only the controller advances the ground position.
const JUMP = Object.freeze({seconds:.8, toe:5/24, peak:.5, land:19/24, height:102.72, anchor:[147,319]})
for(const [id,name] of [['jump','Jump'],['runjump','Running jump'],['pistoljump','Sidearm · Jump'],['pistolrunjump','Sidearm · Running jump']]){
 clip(id,name,25,30)
 Object.assign(motions[id],{height:376,anchorX:147,anchorY:319,duration:.8})
}
function jumpHeight(phase){
 const t=clamp((24*phase-5)/14,0,1)
 return 4*JUMP.height*t*(1-t)
}
function jumpSample(mode,p,j,mv){
 const f=p*24,travel=mv?.travel??j,a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
 const moving=mv?.moving??mode.includes('run'),run=moving?clamp(mv?.run??1,0,1):0
 const speed=moving?(.52+.48*run)*clamp(mv?.stride??1,0,1):0
 const tx=moving?Math.sin(travel*Math.PI/4):u,ty=moving?Math.cos(travel*Math.PI/4):v
 const mix=(x,y,w)=>x+(y-x)*w, ramp=(a,b)=>ease((f-a)/(b-a))
 const hermite=(x,y,m,n,t)=>mix(x,y,t*t*(3-2*t))+t*(t-1)*((t-1)*m+t*n)
 const blend=ramp(0,3.85)*(1-ramp(19,24))
 const pre=30-11*speed, land=34-8*speed,velocity=4*JUMP.height/14
 // Ground compression curves meet the ballistic section at the same velocity.
 const down=f<=2.6?pre*ramp(0,2.6):f<5?hermite(pre,-4,0,-velocity*2.4,(f-2.6)/2.4)
   :f<=19?-4:f<21.25?hermite(-4,land,velocity*2.25,0,(f-19)/2.25):land*(1-ramp(21.25,24))
 const compression=Math.max(0,down)/34, rise=ramp(4.6,11.8)*(1-ramp(12.4,19))
 const lift=jumpHeight(p), set=ramp(0,2.7)*(1-ramp(2.7,6.8)),brace=ramp(16.8,21)*(1-ramp(21,24))
 const pump=ramp(2.9,8.8)*(1-ramp(12.1,19.9)), hover=ramp(6.5,12.7)*(1-ramp(14,19))
 const tilt=(.185*set+.21*brace)*u+(.037+.111*speed)*tx*pump
 const twist=-(set*.14+brace*.18)*u-.063*tx*pump
 const shift=-10*u*(set+brace)+4*tx*pump
 const near=j===3?1:-1
 const lead=(mv?.lead===5?1:near)
 const weapon=mode.startsWith('pistol')?'pistol':mv?.weapon??'fists'
 return {mix,blend,tilt,twist,shift,lift,down,moving,run,weapon,
   legs(q,s,hip,knee,ankle,pitch){
    const front=s===lead
    // Sweep the trailing heel back a little later than the leading knee.
    const k=front?rise:hover
    // Carry the rear plant through the launch and the leading plant
    // through touchdown. The free foot starts its swing before each one.
    const launch=ramp(.6,3.2)*(1-ramp(5,9))
    const catchStep=ramp(14.3,19)*(1-ramp(21,24))
    const sweep=t=>49*Math.tanh(t*.54)
    const fold=front?(47+19*speed)*k+speed*24*launch
                    :(26+3*speed)*k+speed*25*catchStep
    const push=front?(14+37*speed)*k+speed*(29*launch+sweep(20.42-f)*catchStep)
                    :-(35+26*speed)*k+speed*(sweep(3.6-f)*launch-28*catchStep)
    const toe=(front?.24:.57)*k+(.14+.12*speed)*(ramp(3,5)-ramp(5,8))
    const high=fold+Math.max(0,-down)+5*toe
    const along=tx*push,depth=ty*push
    const foot=[q.footX+along+s*4*Math.abs(v)*k,439-high+depth*.24]
    // Solve a two-link leg in the vertical plane. Project the bend toward
    // the front of the character, even on a backward or sideways takeoff.
    const z=clamp(439-high-hip[1],42,134),r=Math.max(1,Math.hypot(z,push))
    const bend=Math.sqrt(Math.max(0,67*67-r*r*.25))
    const spread=(5*compression+6*k)*s*Math.abs(v)
    const targetX=(foot[0]+hip[0])*.5+u*bend*z/r+spread
    const targetY=(foot[1]+hip[1])*.5-bend*push/r*(tx*u+ty*v)+v*bend*.15
    const amount=moving?blend:Math.max(blend,ramp(0,1.1)*(1-ramp(22.2,24)))
    return [[mix(knee[0],targetX,amount),mix(knee[1],targetY,amount)],
       [mix(ankle[0],foot[0],amount),mix(ankle[1],foot[1],amount)],mix(pitch,u*toe,amount)]
   },
   arm(s,data){
     const [ex,ey,wx,wy]=data
     if(weapon!=='fists'){
       // The two-hand aim and the item's grip stay in one local space.
       const tuck=weapon==='pistol'?12:8
       const dx=-tuck*u*(pump+set*.6+brace*.7)
       const dy=-9*pump+5*(set+brace)
       return [ex+dx*.55,ey+dy*.6,wx+dx,wy+dy]
     }
     const ahead=s!==lead
     const counter=ahead?1:-1
     const a=-.79*set-.39*brace+pump*mix(.34,counter*.98,speed)+hover*.11
     const b=-.37*set+.74*brace+pump*(ahead?1.59:1.16-speed*1.54)+hover*.19
     const open=(set*.12+brace*.29+pump*(.83-.49*speed))
     const side=s*(1+open*1.8)
     const x=168+s*51*v+tx*51*Math.sin(a)+side*11*v
     const y=207+51*Math.cos(a)+ty*Math.sin(a)*11
     const X=x+tx*49*Math.sin(b)+s*v*(open*17-2)
     const Y=y+49*Math.cos(b)+ty*Math.sin(b)*10-(ahead?16:8)*pump-16*pump*(1-speed)
     const gain=Math.max(blend,ramp(0,2)*(1-ramp(21,24)))
     return [mix(ex,x,gain),mix(ey,y,gain),mix(wx,X,gain),mix(wy,Y,gain)]
   }
 }
}

// Local origin is the centre of the grip. Positive x runs along the blade.
function paintKnife(g,id) {
  if (id !== 'pocket_knife' && id !== 'hunting_knife' && id !== 'combat_knife') return;
  g.save();
  g.lineCap='round';
  g.lineJoin='round';
  const ink='#0a101b', white='#f7ffff';
  function grad(x1,y1,x2,y2,...colors) {
    const gr=g.createLinearGradient(x1,y1,x2,y2);
    colors.forEach((c,i)=>gr.addColorStop(i/(colors.length-1),c));
    return gr;
  }
  // A coordinate pair draws a line, a group of four or six draws a curve.
  function path(fill,stroke,w,x,y,...points) {
    g.beginPath();
    g.moveTo(x,y);
    for(let i=0;i<points.length;++i) {
      const p=points[i];
      if(typeof p==='number') g.lineTo(p,points[++i]);
      else if(p.length===4) g.quadraticCurveTo(...p);
      else g.bezierCurveTo(...p);
    }
    if(fill) { g.closePath();g.fillStyle=fill;g.fill(); }
    if(stroke){g.strokeStyle=stroke;g.lineWidth=w;g.stroke();}
  }
  const face=(c,...p)=>path(c,null,0,...p);
  const line=(c,w,...p)=>path(null,c,w,...p);
  function disc(x,y,r,c) {
    g.beginPath();
    g.arc(x,y,r,0,Math.PI*2);
    g.fillStyle=c;g.fill();
  }
  function pin(x,y,r,brass=false,slot=false) {
    const rim=brass?'#64301a':'#1b2838';
    disc(x,y+.32,r+.22,brass?'#eea45f':'#b2c8cf');
    disc(x,y,r+.25,rim);
    disc(x,y,r-.14,grad(x-r*.5,y-r,x+r*.5,y+r,
          ...(brass?['#fffbb5','#efb566','#8d501e','#fad475']:['#ffffff','#aac1cc','#486270','#d5e8ed'])));
    line(brass?'#ffefb0':white,.42,x-r*.65,y-r*.45,[x-r*.28,y-r*.95,x+r*.33,y-r*.65]);
    if(slot){
      disc(x,y,.53*r,rim);
      line('#9bafbf',.38,x-.55*r,y+.33*r,x+.55*r,y-.33*r);
    }
  }

  if(id==='pocket_knife') {
    // Satin silver, a nail nick and the folded metal liner.
    const blade=[13,-6,21,-8,44,-8.3,[58,-8.3,68,-3.6],
      [61,4.2,52.2,6.2,43.8,6.7],27,7,24.5,5,13,5];
    path(grad(20,4,58,-9,'#8197aa','#f3f8fc','#acbecc','#e1eff5','#8499ac'),ink,1.8,...blade);
    face('#738b9e',21,-7.2,45,-7.55,[55,-7.6,65.9,-3.8],47,-5.25,21,-5);
    face(grad(26,-1,54,5,'#627a91','#96adbe','#637b90','#b2cad6','#7091a6'),
      22,-.2,48,-.5,[59,-.8,67,-3.5],[58,5.8,44,6.4],27.3,6.65,24.5,4.75,22,4.75);
    face('#eafaff',26,4.75,43.5,4.5,[58,4,67,-3.5],[58.8,5.65,44,6.15],27.4,6.45);
    face('#ffffff77',28,-7.23,34,-7.34,41,4.7,35.8,4.86);
    line(white,.63,23,-6.98,45,-7.32,[55.5,-7.2,64,-4.42]);
    line('#efffff',.51,26,-.16,48,-.55,[59,-.8,65.5,-3]);
    line('#3a5065',.86,25,-7,26.9,5.9);
    face('#f3fdff',33,-2.52,[40,-6.5,52,-2.86],[44,-1.74,33,-2.52]);
    face('#223549',32.6,-3.04,[40.9,-7.53,52.3,-3.34],[44.7,-2.37,32.6,-3.04]);
    line('#91a8b3',.38,35.9,-3.87,[42,-5.45,48.2,-3.92]);
    path(grad(0,4,0,9,'#364656','#96adbc','#3f5364'),ink,1.55,
      -22,-1,20,-2,21.6,3.6,[21.5,9.2,15.5,9.2],-16,9.2,[-23,9.2,-22,-1]);
    line('#cbe0eb',.65,-16,8.23,15.1,8.23,[19.8,8.3,20.35,5.1]);
    // Rounded cherry enamel scales.
    path(grad(0,-9.5,0,8.4,'#fda184','#f33c2e','#d6162a','#8f1026','#500e25'),ink,1.75,
      -15,-9.3,13.4,-9.3,[24,-9.3,24,7.5,13.5,7.5],-15,7.5,[-26.9,7.5,-26.9,-9.3,-15,-9.3]);
    face(grad(-16,-3,15,1,'#bc1532','#fd4832','#ed2727','#ab122b'),
      -16,-6.9,12,-6.75,[19.7,-6.45,18.2,3.5,12.7,4.5],-15,4.8,[-23,4.8,-22,-6.4,-16,-6.9]);
    face('#ffffff20',-9.4,-7.1,-4.8,-7.1,1.6,4.7,-3.2,4.7);
    line('#ffaf88',1,-20,-5.62,[-18.55,-7.71,-14.8,-7.7],11.25,-7.7);
    line('#fff1cb',.63,-13.8,-7.64,-5.7,-7.64);
    line('#ff7570',.57,-13.5,5.8,12,5.8);
    disc(13.1,-.7,5.19,'#720f25');
    pin(13.1,-.7,4.1,false,true);
    pin(-15.75,-.8,2.2);
  }

  if(id==='hunting_knife') {
    const brass=grad(0,-13,0,14,'#6c391b','#ffdb89','#a05927','#ffbd58','#61371b');
    const blade=[19,-10.2,57.5,-10.6,[72,-4.6,95,-10.8],
      [83,5.2,73.5,11.1,54.2,11.9],31,11.9,[29.8,7.7,25.8,8.8],18.7,9.3];
    path(grad(28,13,76,-15,'#687383','#ccd2d3','#f2f4ee','#b4bec8','#f2fbfe','#7c93a0'),ink,1.9,...blade);
    // Polished clipped point and long, swept lower bevel.
    face('#738796',22,-9.5,57.5,-9.8,52.4,-6.25,22,-6.16);
    face(grad(56,-9,84,-4,'#e8f2f4','#8aa0ab','#dae5e7','#627885'),
      52.4,-6.25,57.6,-9.8,[72,-4,93.47,-9.68],[76,-3.76,66,-3.8],61,-3.8);
    line('#fffde5',.79,24,-9.1,57.17,-9.55,[71.9,-3.9,90.22,-8.74]);
    line(white,.62,25.8,-6.03,52.25,-6.48,61.7,-3.7,[77,-3.34,91.9,-8.9]);
    face(grad(31,8,74,-5,'#596976','#a1adb4','#657e8c','#c8d9de','#778e9e'),
      31,-1.06,57,-1.1,[78.6,-.55,93.6,-9.93],[79.9,9.66,54.2,11.25],31.6,11.24);
    face(grad(40,8,77,0,'#fffbe4','#dfeced','#fafff9','#d3e5eb'),
      31.55,8.05,52.8,7.9,[77,7.6,93.6,-9.93],[80.25,9.62,54,11.17],31.61,11.17);
    line(white,.7,33,10.83,54.2,10.85,[77.64,9.25,89.55,-5.2]);
    line('#f5ffff',.6,31.6,-1.2,57,-1.2,[78.2,-.7,90.4,-8.08]);
    face('#ffffff4f',36,-8.9,43.2,-9,53.46,10.61,46.8,10.67);
    face('#ffffff80',34,-8.95,34.9,-8.95,45.5,10.5,44.4,10.5);
    face('#596978',20.95,-9,24,-9.23,26.11,8.04,20.7,8.2);
    line('#32434f',.88,29,-8.84,31.4,10.6);
    line('#fff4d6',.58,29.9,-8.67,32.2,9.74);
    // Full tang, warm carved walnut, brass fittings.
    path(grad(0,-8,0,9,'#da8851','#844123','#ac5325','#56281e','#2d1921'),ink,1.85,
      -22.7,-6.1,[-15,-9.5,-3,-10.3,6.1,-8.7],18,-7.6,18,8.63,
      [5.3,5.7,-4,5.65,-16.4,9.63],[-22.5,10.1,-22.7,8.8]);
    line('#e9c190',1,-17.4,-6.98,[-6.8,-9.55,3.34,-8.61],15.4,-7.16);
    line('#da9e67',.74,-16.1,8.01,[-.8,3.5,14.35,6.82]);
    face('#f69c4f77',-17.3,-5.26,[-4.9,-8.05,12.2,-5.6],[2,-5.67,-9.53,-1.5,-17,-3.15]);
    line('#5a2d1c',.78,-16,-3.94,[-6.5,-6,4.3,-6.47,14.78,-4.6]);
    line('#d78648',.58,-16,-1.47,[-2,-1.68,-5,-5.4,13.4,-3.25]);
    line('#4d241c',.88,-15,2.9,[-6.26,2.11,-1.51,-5.94,13.94,-1.59]);
    line('#df8449',.6,-15.5,4.17,[-.8,3.13,-3.9,-4,14.5,1.26]);
    line('#974624',1,-14.77,5.55,[-3.9,2.55,-1.3,.17,14.1,3.07]);
    pin(-9.2,-.32,1.95,true);
    pin(7.21,-.8,1.95,true);
    path(brass,ink,1.6,-23.7,-4.1,[-23,-6.5,-17.3,-7.78],-15.16,9.54,
      [-21.82,12.3,-23,8.6],-24,1.83);
    line('#ffde8f',1,-22.68,-3.3,[-21.88,-5.4,-18.47,-6.24],-16.7,8.84);
    line('#542717',.83,-19.87,-5.5,-18.5,7.7);
    line('#ffe298',.65,-19,-5.47,-17.6,7.42);
    path(brass,ink,1.65,13.3,-8.33,17.34,-8,17.3,8.13,13.58,8.15);
    line('#fff0ac',.73,14.64,-7.41,14.8,7.09);
    path(brass,ink,1.78,15.83,-8.62,[15.7,-13.99,20.4,-14.41],24.43,-14.41,
      [25.63,-13,22.8,-10.5],22.7,8.24,[22.63,12.33,26.3,14.77],
      [26.54,17.1,21.55,16.33],[16.08,14.44,16.1,8.14]);
    line('#ffde91',1.08,17.4,-6.72,17.54,8.84,[17.94,13.5,22.48,14.92]);
    line('#fff2aa',.89,17.63,-10.76,[18.35,-13.32,22.94,-12.81]);
    line('#753917',.7,21.42,-9.74,21.18,8.33,[21.47,12.12,23.49,13.55]);
  }

  if(id==='combat_knife') {
    // Graphite flats, angular grind, bright leading edge.
    const blade=[19,-10,29,-10,30,-8.56,32,-8.56,33,-10,35,-10,36,-8.56,38,-8.56,
      39,-10,41,-10,42,-8.56,44,-8.56,45,-10,74.3,-10,89,-7.12,71.38,11,
      28.39,11,27.12,8.56,19,8.56];
    path(grad(31,5,77,-9,'#2d3d4d','#677887','#304151','#4b5f70','#1b2b38'),ink,1.83,...blade);
    face('#14222e',22,-7.76,72.28,-7.76,87.53,-6.96,68.57,-4.76,23,-4.7);
    line('#9bb5c1',.91,45.63,-9.04,74.27,-9.04,86.42,-6.96);
    for(let x=29.3;x<44;x+=6) line('#8ba2ac',.62,x,-7.84,x+3.17,-7.84,x+4,-9.12);
    face(grad(45,-2,58,14,'#182434','#344856','#152533'),28.25,3,64.87,3,71.1,10.5,28.7,10.53);
    face('#8396a4',64.47,3.1,87.55,-6.44,71.35,10.24);
    face('#415966',64.47,3.1,87.55,-6.44,70.86,7.15);
    face('#dcf7ff',29.07,8.5,70.45,8.25,87.55,-6.44,71,10.33,29.07,10.33);
    line(white,.52,31.01,10.07,70.91,9.97,85.8,-4.63);
    line('#b0c5ca',.57,29.27,3.06,64.31,3.06,85.68,-5.99);
    face('#10222e',28.87,-2.59,67.68,-2.59,62.92,.43,31.03,.43);
    line('#75959e',.47,31.12,.51,63.16,.51,67.25,-2.24);
    face('#33cecb',29.85,-2.03,45.26,-2.03,42.37,-.35,31,-.35);
    line(ink,1.2,26,-8.97,28.78,9.44);
    line('#6d8293',.7,25,-8.9,27.23,7.34);
    // Knurled rubber grip and anodized trim.
    path(grad(0,-9,0,10,'#65717a','#293944','#0b1823','#2f3b4a'),ink,1.89,
      -24,-6.42,-20.32,-9.49,-13.28,-9.49,-10.44,-8.46,16.73,-8.46,16.73,8.93,
      12.53,8.93,9.05,6.96,-10.11,7.15,-14.19,9.84,-21.47,9.84,-24,6.72);
    line('#839da9',.87,-22.41,-5.96,-19.85,-8.22,-14.11,-8.22,-10.41,-7.17,15.19,-7.17);
    path('#27c7c1',ink,1,-15.7,-9.23,-12.38,-8.91,-12.38,8.34,-15.7,9.6);
    line('#acf2dc',.76,-14.68,-8.55,-14.68,-.1);
    pin(-19.83,.15,2.58,false,true);
    for(let i=0;i<5;i++) {
      const x=-10.3+i*4.6;
      face('#13222f',x,-6.06,x+3.5,-6.06,x+2.51,-.8,x+4.22,5.83,x+.72,5.83,x-1.06,-.8);
      line('#657c89',.66,x+3.5,-5.93,x+2.51,-.8,x+4.22,5.45);
      line('#344c60',.62,x+.45,-5.62,x-.43,-.87);
    }
    path('#39c4be',ink,1.21,12.49,-8.31,16,-8.12,16,8.47,12.49,8.47);
    line('#c1fff5',.8,13.54,-7.44,13.54,-.8);
    path(grad(17,-14,23,14,'#9baebe','#354856','#1a2c37','#536e79','#17242e'),ink,1.93,
      16,-10.2,18,-14.24,23.7,-14.24,23.7,-11.96,22.29,-9.71,22.29,8.55,
      25.74,12.3,25.74,15.5,19.52,15.5,16,10.65);
    line('#a3c1c9',.87,17.4,-9.69,18.95,-13.14,22.6,-13.14);
    line('#779ca8',.79,17.39,-6.55,17.39,9.7,20.7,14.11,24.14,14.11);
    line('#132430',1.29,20.88,-6.17,20.88,8.32,23.28,11.44);
    face('#50f3df',18.86,-5.7,20.27,-5.7,20.27,3.1,18.86,5.39);
  }
  g.restore();
}

// Each track uses the same 24 Hz clock as damage resolution. The final
// pose is the next idle or movement sample, not an extra cooldown frame.
// frame, lateral reach, forward reach, hand height, blade yaw, pitch, lean, compression
const bladeTracks={
 pocket_knife:[
  [0,62,50,262,.32,-.62,0,0],
  [1.4,90,19,221,1.04,-.92,-.084,6],
  [3,41,99,228,-.12,-.19,.15,7],
  [4.6,1,58,270,-.82,.36,.158,11],
  [6.5,33,44,277,-.09,.02,.054,5],
  [9,62,50,262,.32,-.62,0,0]
 ],
 hunting_knife:[
  [0,62,50,262,.32,-.62,0,0],
  [2.7,75,-15,260,.1,-.13,-.14,11],
  [4.25,57,75,237,-.12,-.2,.112,9],
  [5,50,106,218,-.04,-.245,.205,6],
  [5.8,49,101,221,-.03,-.23,.20,6],
  [8.6,67,26,248,.24,-.35,.004,8],
  [12,62,50,262,.32,-.62,0,0]
 ],
 combat_knife:[
  [0,62,50,262,.32,-.62,0,0],
  [2.3,11,54,258,-.69,-.21,-.054,9],
  [3.7,-21,45,251,-1.16,-.18,-.11,16],
  [6,46,103,212,.085,-.32,.189,6],
  [7.8,116,55,188,1.15,-.44,.118,-1],
  [9.6,121,23,217,1.22,-.24,.042,3],
  [12,83,35,260,.63,-.39,-.04,4],
  [14,62,50,262,.32,-.62,0,0]
 ]
}
const bladeNames=['pocket_knife','hunting_knife','combat_knife']
for(const [i,id] of bladeNames.entries()){
 const n=bladeTracks[id].at(-1)[0]
 clip(id,['Pocket knife · Slash','Hunting knife · Thrust','Combat knife · Backhand'][i],n+1,24)
 Object.assign(motions[id],{impact:[3,5,6][i],duration:n/24})
}
clip('knifeready','Knife · Carry',8,6,true)
clip('knifedraw','Knife · Draw',11,30)
clip('knifestow','Knife · Stow',10,30)
function bladeKey(id,t){
 const a=bladeTracks[id],f=t*a.at(-1)[0]
 let k=1
 while(k<a.length-1&&f>a[k][0])k++
 const L=a[k-1],R=a[k],P=a[k-2]||L,Q=a[k+1]||R
 const h=R[0]-L[0],q=(f-L[0])/h
 return L.map((n,i)=>{
  const v0=L===P?0:(R[i]-P[i])*h/(R[0]-P[0]),v1=R===Q?0:(Q[i]-L[i])*h/(Q[0]-L[0])
  return n+(R[i]-n)*q*q*(3-2*q)+q*(q-1)*((q-1)*v0+q*v1)
 })
}
// Project the grip and blade from the character's own forward/right/up basis.
// The depth component of a thrust is foreshortened towards the camera.
function knifePoseAt(mode,phase,mv,j){
 const attack=bladeNames.includes(mode)
 const swap=mode==='knifestow'||mode==='knifedraw'||mode==='draw'||mode==='stow'
 const valid=attack||mode==='knifeready'||mode==='carry'||swap||mode.endsWith('jump')
 const id=attack?mode:mv?.weapon??'pocket_knife'
 if(!valid||!bladeNames.includes(id)||(!attack&&mode!=='knifeready'&&!mode.startsWith('knife')&&!mv?.weapon))return null
 const t=attack?phase:0,stow=swap?(mode.endsWith('draw')?1-phase:phase):0
 const [f,l,z,y,yaw,pitch,tilt,dip]=bladeKey(id,t)
 const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a),near=j===3?1:-1
 const w=ease(stow/.87),wind=Math.sin(stow*Math.PI)
 const brace=rangeEase(t,.015,.30)-rangeEase(t,.66,1), mix=(a,b,t)=>a+(b-a)*t
 const b=(mv?.moving?1:0)*(mv?.stride??1)
 const bob=3.8*b*Math.sin((mv?.gait??0)*tau)*(1-brace)
 const head=-tilt*.62*u+near*v*(l-62)*.0013
 return {id,head,lean:tilt*u+(l-62)*.0016*near*v+.046*u*wind,dip:dip+4*wind,shift:tilt*23*u+(l-62)*.115*near*v,
  arm(s,shoulder,depth,rest){
    const held=s===near
    let across=held?mix(l,55,w)+9*wind:43+brace*15
    let forward=held?mix(z,11,w)+7*wind:53-20*brace
    let yy=held?mix(y,287,w)-9*wind+bob:236+14*brace-bob
    yy-=depth*(held?14:5)
    // Solve a two-link elbow in 3-D against a downward and outward pole.
    const width=Math.abs(v)>.01?Math.abs(shoulder[0]-168)/Math.abs(v):53
    let rx=across-width, ry=yy-208, rz=forward
    const len=Math.hypot(rx,ry,rz)||1, d=Math.min(len,107.8)
    rx/=len;ry/=len;rz/=len
    const pole=held?[.43+.30*brace,1,-.58]:[1.1,1,-.28],dot=pole[0]*rx+pole[1]*ry+pole[2]*rz
    const ex=pole[0]-dot*rx,ey=pole[1]-dot*ry,ez=pole[2]-dot*rz
    const k=Math.sqrt(Math.max(0,54*54-d*d/4))/(Math.hypot(ex,ey,ez)||1)
    const pt=(x,y,z)=>[shoulder[0]+x*s*v+z*u,208+.976*y+.205*(z*v-x*s*u)]
    const elbow=pt(rx*d*.5+ex*k,ry*d*.5+ey*k,rz*d*.5+ez*k)
    const hand=pt(rx*d,ry*d,rz*d)
    const loose=rangeEase(stow,.73,1)
    return [...elbow,...hand].map((n,i)=>mix(n,rest[i],loose))
  },
  paint(g){
   if(stow>=.88)return
   const sideYaw=yaw*near,alpha=mix(pitch,.91,w)
   const x=Math.sin(a+sideYaw)*Math.cos(alpha), y=.955*Math.sin(alpha)+.245*Math.cos(a+sideYaw)*Math.cos(alpha)
   const foreshorten=Math.hypot(x,y)
   const sx=(.46+.54*Math.min(1,foreshorten))*(1-.15*w)
   // A blade pointing directly at the camera would otherwise disappear
   // and reverse orientation in a single frame as its axis crosses zero.
   const angle=j===0?1.67+1.11*yaw-1.38*alpha:
     j===4?-.92-yaw*.90+.28*alpha:Math.atan2(y,x)
   const shrink=1-rangeEase(stow,.54,.88)
   g.save()
   g.rotate(angle)
   g.scale(sx*shrink,.90*shrink)
   paintKnife(g,id)
   g.restore()
  }}
}

clip('idle','Breathing',8,3,true);clip('walk','Walk',8,9,true);clip('run','Run',8,13,true)
clip('punch','Punch');clip('kick','Kick');clip('block','Defend');clip('hurt','Hurt',8,15)
for(let key of ['light','medium','heavy'])clip('push'+key,'Push · '+key,9,key==='light'?15:key==='heavy'?10:12)
clip('shoved','Stumble');clip('search','Search',9,8);clip('rest','Rest',9,6);clip('drink','Drink',9,8);clip('eat','Eat',9,8);clip('bandage','Bandage',9,7)
clip('surrender','Surrender');clip('victory','Victory',9,10);clip('defeat','Defeat',9,10);clip('death','Fall',12,12)
clip('pistolhold','Sidearm · hold',8,6,true);clip('pistolwalk','Sidearm · walk',8,9,true);clip('pistolrun','Sidearm · run',8,13,true)
clip('pistolfire','Sidearm · fire',9,16);clip('pistolreload','Sidearm · reload',9,9);clip('pistolbash','Sidearm · bash')
clip('batswing','Bat swing');clip('pipeswing','Pipe swing');clip('slingshot','Slingshot')
for(const a of ['walk','run'])for(const b of ['punch','kick'])clip(a+b,(a==='walk'?'Walking ':'Running ')+b,12,14)
clip('strafe','Sidestep',8,9,true);clip('retreat','Retreat',8,9,true)
clip('pistolwalkreload','Walk and reload',16,16)
clip('pistolrunreload','Run and reload',16,16)
for(const prefix of ['','pistol']){
 const name=prefix?'Sidearm · ':''
 clip(prefix+'crouch',name+'Lower to crouch',11,38)
 clip(prefix+'crouchidle',name+'Crouched',12,6,true)
 clip(prefix+'crouchwalk',name+'Crouch walk',16,24,true)
 for(const [suffix,label] of [['left','left'],['right','right'],['back','backward']])
  clip(prefix+'crouchwalk'+suffix,name+'Crouch '+label,16,24,true)
 clip(prefix+'dive',name+'Dolphin dive and recover',37,30)
 clip(prefix+'prone',name+'Prone',12,6,true)
 clip(prefix+'lowdown',name+'Lower to prone',17,30)
 clip(prefix+'pronecycle',name+'Prone sequence',88,20,true)
 clip(prefix+'getup',name+'Get up from prone',18,30)
 clip(prefix+'crawl',name+'Prone crawl',18,22,true)
 for(const speed of ['walk','run']){
  for(const [dir,desc] of [['left','left'],['right','right'],['back','backwards']])
   clip(prefix+speed+dir,name+(speed==='walk'?'Walk ':'Run ')+desc,12,speed==='run'?20:15,true)
 }
}
for(const speed of ['walk','run'])clip(speed+'kick',speed==='walk'?'Walking kick':'Running kick',17,speed==='walk'?28:32)
const pantry={
 water:['Bottle of water','drink',1.2],soda:['Can of soda','drink',.95],coffee:['Coffee','drink',.48],slushie:['Slushie','drink',.06],energy_drink:['Energy drink','drink',1.05],
 sandwich:['Sandwich','eat',.18],chips:['Bag of chips','eat',.22],energy_bar:['Energy bar','eat',.28],hot_dog:['Hot dog','eat',.21],candy_bar:['Candy bar','eat',.3],donut:['Donut','eat',.13],jerky:['Beef jerky','eat',.45]
}
const expressions=['auto','neutral','happy','angry','sad','surprised','scared','hurt','sleepy','blink','bite','chew','sip']
for(const [code,[name,kind]] of Object.entries(pantry))clip('use_'+code,(kind==='eat'?'Eat':'Drink')+' · '+name,17,9)
const ease=x=>{x=clamp(x,0,1);return x*x*(3-2*x)}
const rangeEase=(p,a,b)=>ease((p-a)/(b-a))
function intake(mode,p){
 const code=mode.startsWith('use_')?mode.slice(4):mode==='eat'?'sandwich':mode==='drink'?'water':''
 if(!Object.prototype.hasOwnProperty.call(pantry,code))return null
 const [,kind,tilt]=pantry[code],drink=kind==='drink'
 const first=rangeEase(p,.115,.315)-rangeEase(p,.4,.518)
 const second=rangeEase(p,.532,.645)-rangeEase(p,.71,.88)
 const sip=rangeEase(p,.13,.345)-rangeEase(p,.704,.88)
 const amount=drink?sip:first+second
 const hold=rangeEase(p,.012,.18)-rangeEase(p,.82,.987)
 let face='neutral'
 if(drink&&p>.29&&p<.74)face='sip'
 if(!drink&&p>.264&&p<.89)face=first>.93||second>.92?'bite':(Math.cos(p*65)<.3?'chew':'happy')
 if(p>=.79&&p<.972&&face==='neutral')face='happy'
 return {code,drink,tilt,amount,hold,face}
}
function expressionAt(mode,p,choice,food){
 if(expressions.includes(choice)&&choice!=='auto')return choice
 if(food)return food.face
 if(bladeNames.includes(mode))return p>.085&&p<.74?'angry':'neutral'
 if(mode==='idle'&&p>.49&&p<.545)return 'blink'
 if(mode==='hurt'||mode==='shoved')return p<.8?'hurt':'neutral'
 if(mode==='victory')return 'happy'
 if(mode==='surrender')return 'scared'
 if(mode==='death')return p>.32?'blink':'hurt'
 if(mode==='defeat')return 'sad'
 if(mode==='rest')return 'sleepy'
 if(mode.endsWith('punch')||mode.endsWith('kick')||mode.startsWith('push')||mode==='block')return p>.08&&p<.9?'angry':'neutral'
 return 'neutral'
}

function canvas(){return create(336,504)}
function crop(c,x,y,w,h){let result=create(w,h);result.getContext('2d').drawImage(c,-x,-y);return result}
function skeleton(o,j){
 let hash=JSON.stringify(o)+j
 if(rigs.has(hash))return rigs.get(hash)
 const f=o.body,h=o.head,hd=!o.hatTrim&&(h===0&&(o.hat===(f?2:1))||h===3&&o.hat===3||h===6&&o.hat===4||h===7&&o.hat===5)
 const H=2*(hd?h:([1,1,2,4,4,5,4,1][h]))+f,T=2*(o.top>=9?(o.top===12?5:7):o.top===8?1:o.top)+f,L=2*(o.legs>=9?(o.legs===12?5:7):o.legs===8?5:o.legs)+f
 const [hx,hy]=anchors[H][j],[nx,ny,l,r,m]=anchors[T][j],tw=r-l
 const ox=168-(r+l)*.5,neckX=ox+nx
 let torso=canvas(),head=canvas(),pack=canvas(),flat=canvas()
 let g=head.getContext('2d')
 const mult=Math.min(1.06,148/hy)
 const mouth=faceMouth(H,j),lips=[neckX+(mouth[0]-hx)*mult,179+(mouth[1]-hy)*mult]
 const faces=new Map()
 const headArt=o.cut&&H===2?globalThis.styleHairPatch(piece(H,j,0,o),H,j,o):piece(H,j,0,o)
 function makeFace(expr){
   if(faces.has(expr))return faces.get(expr)
   const head=canvas(),g=head.getContext('2d')
   g.save();g.translate(neckX,179)
 g.scale(mult,mult);g.translate(-hx,-hy)
 g.save()
 if(!hd&&o.hat)hatClip(g,H,j,o.hat)
 const patch=headArt
 g.drawImage(patch,0,0)
 if(expr!=='neutral')drawExpression(g,H,j,expr,colors.skin[o.skin][1],patch)
 if(o.beard||o.beardColor)globalThis.styleFacialHair(g,H,j,o,patch,expr,sprites[H])
 g.restore()
 if(o.hat>=6)uniformHat(g,H,j,o.hat,o);else if(!hd&&o.hat)wearHat(g,H,j,o.hat,o)
 drawEyewear(g,H,j,o.glasses,o);g.restore()
 if(faces.size>=6)faces.delete(faces.keys().next().value)
 faces.set(expr,head);return head
 }
 const skin=colors.skin[o.skin][1]||'#eca05c'
 function lower(i,v){
  let [,,ll,rr,mm]=anchors[i][j],c=canvas(),z=c.getContext('2d')
  z.translate(168,292);z.scale(tw/(rr-ll),182/(430-mm))
  z.drawImage(piece(i,j,2,v),-(rr+ll)*.5,200-mm)
  return c
 }
 let legs=lower(L,o.legs===8?{...o,legColor:2,legFabric:0}:o)
 const S=2*Math.max(0,o.shoes-1)+f
 if((!o.shoes||L!==S)&&typeof fitShoes==='function')legs=fitShoes(legs,lower(S,o),j,!o.shoes,{T,L,S})
 const legData=legs.getContext('2d').getImageData(0,0,336,504).data
 function legMid(y){
   let best=168,len=0
   if(j===2)return 168
   for(let x=110;x<230;x++){
    if(legData[4*(y*336+x)+3]<50){let k=x;while(k<230&&legData[4*(y*336+k)+3]<50)k++
    if(x>110&&k<230&&k-x>len&&Math.abs((x+k)/2-168)<34){best=Math.round((x+k)/2);len=k-x}
    x=k}
   }
   return best
 }
 let split=legMid(410)
 const topLook=o.top===8?{...o,topColor:4,fabric:0}:o
 function upper(idx,angle,look){
  const [,,lt,rt,belt]=anchors[idx][angle],n=anchors[idx][angle][1],c=canvas(),z=c.getContext('2d')
  z.translate(168-(lt+rt)*.5,292);z.scale(1,114/(belt-n));z.drawImage(piece(idx,angle,1,look),0,96-belt)
  if(o.top===8&&idx===T){
   z.resetTransform();let img=z.getImageData(0,0,336,504),d=img.data
   for(let y=188;y<292;y++)for(let x=95;x<244;x++){
    let k=(y*336+x)*4;if(!d[k+3]||d[k]>d[k+2]*1.35)continue
    let b=231-20*Math.pow((x-168)/60,2)-12*Math.pow((y-239)/50,2)
    d[k]=b+8;d[k+1]=b+3;d[k+2]=b-5
   }
   z.putImageData(img,0,0)
  }
  return c
 }
 let full=upper(T,j,topLook)
 g=flat.getContext('2d')
 let neck=g.createLinearGradient(0,172,0,192);neck.addColorStop(0,'#743820');neck.addColorStop(1,skin)
 g.fillStyle=neck;g.fillRect(neckX-(f?12:16),164,f?24:32,32)
 g.drawImage(full,0,0)
 // Trace the shoulder seams and the waistband. Central panel is retained behind the arm.
 g=torso.getContext('2d')
 g.save();g.beginPath()
 const dl=tw*.5,front=j===0||j===4
 let xl=168-dl,xr=168+dl
 g.moveTo(neckX-34,152);g.lineTo(neckX+34,152)
 g.lineTo(xr+(j===2?9:2),203);g.lineTo(xr+(j===2?5:0),258);g.lineTo(xr+2,281);g.lineTo(xr+2,294);g.lineTo(xl-2,294);g.lineTo(xl-2,281);g.lineTo(xl-(j===2?3:0),257);g.lineTo(xl-2,204);g.closePath();g.clip();g.drawImage(flat,0,0);g.restore()

 if(j===2 || j===1 || j===3){
  // Restore the garment behind the moving sleeve using a swatch from its back panel.
  const panel=upper(T,4,topLook.fabric>=32&&topLook.fabric<=47&&topLook.fabric!==33?{...topLook,fabric:0}:topLook)
  g.save();g.globalCompositeOperation='source-atop'
  const start=j===2?xl+5:j===1?xl:xr-24,end=j===2?xr-9:j===1?xl+23:xr
  g.beginPath();g.moveTo(start,211);g.lineTo(end,214);g.lineTo(end+2,293);g.lineTo(start-3,293);g.closePath();g.clip()
  g.drawImage(panel,144,209,46,83,start-4,209,end-start+8,83);g.restore()
 }
 belt(g,o,j,tw);belt(flat.getContext("2d"),o,j,tw)
 drawBag(g,j,o,{x:168,y:292,neckX,neckY:178,width:tw})
 if(o.bag){
  let z=flat.getContext('2d')
  drawBag(z,j,o,{x:168,y:292,neckX,neckY:178,width:tw})
 }
 // Sample the cloth on a straight sleeve, using the frontal view to recover the far arm.
 let sleeve=upper(T,0,topLook)
 const spine=[[117,103,98],[118,104,97],[117,103,98],[128,112,106],[118,103,101],[122,105,101],[116,102,98],[120,106,102],[116,103,99],[123,110,105],[117,103,102],[123,108,104],[117,102,98],[120,106,104],[116,103,100],[119,104,101]][T]
 const [sx,ex,wx]=spine
 const gloveIndex=([1,0,4,7][o.gloves])*2+f
 const handImage=upper(gloveIndex,0,o)
 let palm=crop(handImage,76,291,46,48)
 // Infer the wrist and fingertips from the actual hand's alpha bounds.
 const hd0=handImage.getContext('2d').getImageData(68,276,62,91).data
 let end=0,mx=0,count=0
 for(let y=0;y<91;y++)for(let x=0;x<62;x++)if(hd0[(y*62+x)*4+3]>127){end=y+276;if(y>23){mx+=x+68;count++}}
 let px=Math.round(mx/(count||1))||100
 palm=crop(handImage,px-21,end-37,42,39)
 // Source arm extends from shoulder pivot through elbow to the wrist.
 let upperTex=canvas(),z=upperTex.getContext('2d')
 z.beginPath();z.moveTo(65,202);z.lineTo(sx+5,192);z.lineTo(sx+16,209);z.lineTo(ex+18,252);z.lineTo(wx+17,294);z.lineTo(65,294);z.closePath();z.clip();z.drawImage(sleeve,0,0)
 const legParts=[]
 for(const side of [-1,1]){
  let layer=canvas(),q=layer.getContext('2d'),ax=168,footX=0
  if(j!==2){
   let hip=168+side*tw*.25
   q.beginPath();q.moveTo(side<0?30:300,278);q.lineTo(168,278);q.lineTo(168,308);q.lineTo(split,381);q.lineTo(split,435);q.lineTo(split+Math.sin(j*Math.PI/4)*15,451);q.lineTo(split+Math.sin(j*Math.PI/4)*18,494);q.lineTo(side<0?30:300,494);q.closePath();q.clip()
   ax=hip
  }
  q.drawImage(legs,0,0)

  const pixels=q.getImageData(0,0,336,504),data=pixels.data
  // Remove toe slivers belonging to the other shoe.
  let seen=new Uint8Array(336*504),biggest=[]
  for(let i=336*275;i<seen.length;i++){
   if(seen[i]||data[i*4+3]<32)continue
   let queue=[i];seen[i]=1
   for(let k=0;k<queue.length;k++)for(let n of [queue[k]-1,queue[k]+1,queue[k]-336,queue[k]+336])if(!seen[n]&&data[n*4+3]>=32){queue.push(n);seen[n]=1}
   if(queue.length<120)for(let n of queue)data[n*4+3]=0
  }
  q.putImageData(pixels,0,0)
  function center(y,back){
    let l=335,r=0
    for(let x=45;x<292;x++)if(data[4*(y*336+x)+3]>120){l=Math.min(l,x);r=Math.max(r,x)}
    return l<r?(l+r)*.5:back
  }
  footX=center(434,ax)
  legParts.push({layer,ax,knee:center(371,ax),footX})
 }
 const dyeAt=(px,py)=>{
   const shade=sleeve.getContext('2d').getImageData(px-13,py-3,26,6).data
   let r=0,g=0,b=0,n=0
   for(let k=0;k<shade.length;k+=4)if(shade[k+3]>200){r+=shade[k];g+=shade[k+1];b+=shade[k+2];n++}
   return n?'rgb('+[r,g,b].map(a=>Math.round(a/n)).join(',')+')':skin
 }
 const fore=dyeAt(wx,275),upperShade=dyeAt(sx,219)
 const result={hasPack:!!o.bag,seam:fitArm(upperTex,palm,o.top,o.gloves,sx,ex,wx),slim:[1,3,5,6,8,12].includes(o.top),fore,upperShade,makeFace,lips,torso,legs,flat,arm:upperTex,palm,sx,ex,wx,tw,legParts,neckX,skin}
 if(rigs.size>=12)rigs.delete(rigs.keys().next().value)
 rigs.set(hash,result);return result
}
function bone(g,img,from,to,a,b,top,btm,w,flip=false){
 const x=to[0]-from[0],y=to[1]-from[1],dx=b[0]-a[0],dy=b[1]-a[1]
 const base=Math.hypot(x,y),length=Math.hypot(dx,dy)
 g.save();g.translate(a[0],a[1]);g.rotate(Math.atan2(-dx,dy));g.scale(flip?-1:1,Math.max(.16,length/base))

 const rr=Math.min(17,w*.75,Math.max(1,(base+top+btm)*.35)),y1=-top,y2=base+btm
 g.beginPath();g.moveTo(-w+rr,y1);g.arcTo(w,y1,w,y2,rr);g.arcTo(w,y2,-w,y2,rr);g.arcTo(-w,y2,-w,y1,rr);g.arcTo(-w,y1,w,y1,rr);g.closePath();g.clip();g.rotate(Math.atan2(x,y));g.drawImage(img,-from[0],-from[1]);g.restore()
}
function transform(g,lean,dx,dy){
 g.translate(168+dx,292+dy);g.rotate(lean);g.translate(-168,-292)
}
const pulse=(p,at,w)=>Math.max(0,1-Math.abs(p-at)/w)**2*(3-2*Math.max(0,1-Math.abs(p-at)/w))
// Coordinates are in the same untransformed 336 x 504 space as pose().
// Call once at each arm's normal draw depth, using the torso's transform.
function reloadHands(g,R,j,p,near,sn,walk,headX,pass='both'){
  const u=Math.sin(j*Math.PI/4),v=Math.cos(j*Math.PI/4)
  function ease(a,b){
    const t=clamp((p-a)/(b-a),0,1)
    return t*t*(3-2*t)
  }
  const mix=(a,b,t)=>a+(b-a)*t
  const pull=ease(.015,.265)*(1-ease(.766,.996))
  const reach=ease(.045,.215)*(1-ease(.745,.952))
  const drop=ease(.227,.447)*(1-ease(.496,.69))
  const press=ease(.64,.698)*(1-ease(.698,.77))
  const bob=walk?3*sn:0
  const tilt=(-.41*u+.12*near*v)*pull-.09*u*press
  const gx=168+mix(near*8*v+74*u,near*(j===4?25:12)*v+55*u,pull)
  const gy=219+bob-4*pull-4*press
  const gripX=gx-26*Math.sin(tilt),gripY=gy+26*Math.cos(tilt)
  function arm(s){
    const off=s!==near,sign=s*v>0
    const shoulder=[168+s*(R.tw*.5+1)*v,208]
    const x0=168+s*8*v+u*(off?59:74),y0=219+(off?9:0)+bob
    const e0=168+s*42*v+(off?18:28)*u
    const wx=off?mix(x0,mix(gripX,168+s*(j===4?66:28)*v+56*u,drop),reach):gx
    const wy=off?mix(y0,mix(gripY,287+bob*.3,drop)-press*3,reach):gy
    const ex=e0+pull*(s*6*v-u*(off?3:16))+drop*(off?(j===4?-12:7*u):0)
    const ey=246+(off?10*reach+drop*5:3*pull)+bob*.5*pull
    const elbow=[ex,ey],wrist=[wx,wy]
    g.save()
    dressedArm(g,R,shoulder,elbow,wrist,sign)
    g.translate(wx,wy)
    if(!off){
      g.save();g.rotate(tilt);drawToy(g,'pistol',j,p);g.restore()
    }else if(p>.19&&p<.726){
      // The insert follows the supporting palm. Its tip is hidden by the gun hand at seating.
      g.save()
      g.rotate(tilt+(j===4?-.19:.18*u-.22*s*v)*drop)
      g.globalAlpha*=ease(.19,.237)*(1-ease(.676,.726))
      const metal=g.createLinearGradient(-7,0,7,0)
      metal.addColorStop(0,'#24384b');metal.addColorStop(.57,'#55728b');metal.addColorStop(1,'#18273a')
      g.fillStyle=metal;g.strokeStyle='#1b2530';g.lineWidth=1.8
      g.fillRect(-6.5,-35,13,40);g.strokeRect(-6.5,-35,13,40)
      g.fillStyle='#ec952b';g.fillRect(-5.8,-34,11.6,4)
      g.fillStyle='#69e3df';g.fillRect(-5.8,-27,11.6,3)
      g.restore()
    }
    g.rotate(jointAngle(elbow,wrist))
    g.scale(sign?-1:1,1)
    g.drawImage(R.palm,-21,-20)
    g.restore()
  }
  if(pass!=='near')arm(-near)
  if(pass!=='far')arm(near)
}

// Root translation belongs to the collision controller. Poses below are local to its feet.
"use strict";
const strideLength = 184;
function lowStep(cycle, side) {
    // There are two short double-support periods. The planted foot travels
    // backward at exactly the rate the actor travels forward in the world.
    const stance = .54, t = ((cycle + (side > 0 ? .5 : 0) + .02) % 1 + 1) % 1;
    if (t <= stance)
        return { offset: strideLength * (stance / 2 - t), lift: 0, planted: true };
    const r = (t - stance) / (1 - stance), b = Math.sin(Math.PI * r);
    // Match the velocity of the planted foot on both sides of the handoff.
    return { offset: strideLength * (stance / 2 - t + r * r * (3 - 2 * r)), lift: 20 * b * b, planted: false };
}
function lowRoot(face, cycle, moving, depth, gain=Number(moving), breath=undefined) {
    const a = face * Math.PI / 4, u = Math.sin(a), v = Math.cos(a);
    const wave = Math.sin(Math.PI * 2 * cycle);
    const inhale = breath == null ? wave : Math.sin(breath * 2 * Math.PI);
    return { x: (-27 * u + gain * 4 * wave * v) * depth,
        y: (61 + 3 * Math.abs(v) + gain * 3.4 * Math.cos(Math.PI * 4 * cycle) + (1-gain) * 1.35 * inhale) * depth };
}
function lowJoints(q, s, j, travel, gait, moving, depth, dx, dy, gain=Number(moving)) {
    const a = j * Math.PI / 4, u = Math.sin(a), v = Math.cos(a);
    const b = travel * Math.PI / 4, m = Math.hypot(Math.sin(b), 2 * Math.cos(b));
    const tx = Math.sin(b) / m, tz = 2 * Math.cos(b) / m;
    const step = lowStep(gait, s);
    const sideStep = Math.abs(Math.sin(b - a));
    const inc = step.offset * (1 - .34 * sideStep) * gain, lift = step.lift * gain;
    const forward = s * (j === 3 ? 1 : -1);
    const stagger = (23 + gain * (12 * sideStep - 19)) * Math.pow(u, 7) * depth;
    const spread = depth * s * (5 + (3 + (gain * 4 * sideStep)) * Math.abs(v));
    const shoeX = q.footX + spread + forward * stagger + tx * inc;
    const shoeY = 439 + tz * inc * .5 - lift + (s * 1.6 * v + forward * 5 * u) * depth;
    const hip = [q.ax + dx, 305 + dy + s * 3 * u * depth];
    const ankle = [shoeX, shoeY];
    // Solve in a shallow sagittal plane. Project the outward knee axis only
    // after bending, so the front and rear rows keep separate kneecaps.
    const fore = (shoeX - hip[0]) * u + (tz * inc + forward * 8 * depth) * v;
    const drop = Math.max(18, 134 - dy - lift);
    const span = Math.max(1, Math.hypot(fore, drop));
    const flex = Math.sqrt(Math.max(0, 67 * 67 - Math.min(67, span * .5) ** 2));
    const push = flex * drop / span, up = flex * fore / span;
    const bow = depth * (Math.abs(v) * s * (j === 0 || j === 4 ? 21 : 13) + u * 3);
    const knee = [(ankle[0] + hip[0]) * .5 + push * u + bow + (q.knee - (q.ax + q.footX) / 2) * (1 - depth),
        (hip[1] + 439 - lift) * .5 - up + .5 * tz * inc * .5 + v * push * .24 - 2 * depth];
    return { hip, knee, ankle, lift, planted: !moving || step.planted };
}
// The source images already contain finished pants, wear masks and footwear.
// Draw them between anchors with rounded joins and a separate rigid shoe.
function paintBentLeg(g, q, hip, knee, ankle, roll, sideView, back, far, depth) {
    const art = q.layer, w = sideView ? 26 : 24;
    function section(A, B, srcX, srcY, endX, endY, thigh) {
        const x = B[0] - A[0], y = B[1] - A[1], len = Math.max(.1, Math.hypot(x, y));
        const dx = endX - srcX, dy = endY - srcY, axis = Math.hypot(dx, dy);
        const t = thigh ? 12 : 14, bot = thigh ? 15 : 6;
        g.save();
        g.translate(...A);
        g.rotate(Math.atan2(-x, y));
        g.beginPath();
        g.roundRect(-w, -t, w * 2, len + t + bot, Math.min(19, (len + t + bot) / 2));
        g.clip();
        // Preserve the widths of fabric folds as the leg turns toward the viewer.
        const sy = (len + t + bot) / (axis + (thigh ? 22 : 20));
        g.translate(0, -t);
        g.scale(1, sy);
        g.translate(0, thigh ? 10 : 13);
        g.rotate(Math.atan2(dx, dy));
        g.drawImage(art, 0, 0, 336, thigh ? 405 : 431, -srcX, -srcY, 336, thigh ? 405 : 431);
        g.restore();
    }
    function roundedCap(P, cx, cy, r) {
        g.save();
        g.translate(...P);
        g.beginPath();
        g.ellipse(0, 0, r, r * .92, 0, 0, Math.PI * 2);
        g.clip();
        g.drawImage(art, cx - 14, cy - 15, 28, 30, -r, -r, r * 2, r * 2);
        g.restore();
    }
    const thigh = () => section(hip, knee, q.ax, 305, q.knee, 372, true);
    const shin = () => section(knee, ankle, q.knee, 372, q.footX, 439, false);
    if (back) {
        thigh();
        shin();
    }
    else {
        shin();
        thigh();
    }
    // A rounded piece of the same fabric closes the inside seam at deep flexion.
    roundedCap(knee, q.knee, 373, (sideView ? 20 : 18) * (.75 + .25 * depth));
    // Fill the trouser cuff at the ankle before the shoe is drawn, without
    // shearing the shoe to match the shin's rotation.
    roundedCap([ankle[0], ankle[1] - 7], q.footX, 416, sideView ? 18 : 17);
    g.save();
    g.translate(...ankle);
    g.rotate(roll);
    g.drawImage(art, q.footX - 68, 430, 136, 59, -68, -9, 136, 59);
    g.restore();
}

// The room controller owns root translation. Joint keys remain local to the feet.
// Each sample gives phase, pelvis height, forward pitch, pelvic shift, then 
// forward distance and elevation for knee, ankle, elbow and wrist respectively.
const diveKeys8=[
 [0,    182,0,     0,  0,102,  0,35,  0,122,  0, 84],
 [.055, 154,.24, -13, 29, 96,  0,35,-12,115,-32, 80],
 [.089, 124,.427,-22, 42, 95,  0,35,-15,135,-42, 94],
 [.112, 113,.54, -25, 48, 92,  0,35, -9,146,-31,109],
 [.132, 118,.598,-19, 46, 85, -3,35, 13,153,  9,112],
 [.153, 132,.66,  -9, 39, 74, -9,35, 42,157, 56,120],
 [.173, 151,.751, -4, 21, 79,-23,36, 73,174, 97,145],
 [.192, 168,.86,   0,  2, 90,-41,40,100,190,136,179],
 [.220, 186,.982,  0,-21,108,-71,68,115,211,154,217],
 [.248, 197,1.09,  0,-39,127,-95,95,124,229,166,240],
 [.313, 203,1.33,  0,-67,164,-128,157,134,227,175,240],
 [.346, 195,1.435, 0,-73,178,-137,180,135,208,177,218],
 [.382, 177,1.54,  0,-73,166,-137,194,133,182,177,185],
 [.440, 119,1.70,  0,-74,130,-130,170,132,102,175,93],
 [.465,  91,1.737,0,-75,103,-128,137,132,75,161,47],
 [.491,  64,1.72,  0,-73, 76,-124,128,123,47,157,17],
 [.511,  43,1.611,0,-76,60,-131,104,98,33,143,17],
 [.529,  33,1.52,  0,-73, 29,-125, 83,103,21,143,17],
 [.565,  42,1.45,  0,-75, 30,-135, 45, 99,26,139,17],
 [.582,  38,1.455,0,-75,31,-139,36, 94,25,144,17],
 // Ease into the shared prone pose, then start to press up through the elbows.
 // Keep both wrists and ankles planted through the entire weight transfer.
 [.600,36.5,1.471, 0,-76, 30,-139, 36, 96,22.6,136,17],
 [.615,  36,1.476, 0,-76, 30,-139, 36, 96,22,136,17],
 [.659,  38,1.452, 0,-76, 30,-139, 36, 96,25,136,17],
 [.727,  49,1.22, -6,-63, 28,-125, 36, 81,44,114,17],
 [.783,  85,1.01,-12,-27, 24, -91, 36, 62,84, 91,46],
 [.835, 108,.78, -20, 14, 48, -42, 36, 43,119,82,91],
 [.885, 120,.52, -22, 45, 82,  -8, 35, 29,135,48,99],
 [.950, 168,.14,  -8, 23, 94,   0, 35,  9,127,15,89],
 [1,    182,0,     0,  0,102,   0, 35,  0,122, 0,84]
]
function recordGripMuzzle(g,j){
 // Local barrel center on the muzzle face. Read the final camera and hand transform.
 const m=g.getTransform(),[x,y]=[[0.0, -14.6932], [40.2586, -17.8425], [56.9342, -25.4457], [40.2586, -33.0489], [0.0, -36.1982], [-40.2586, -33.0489], [-56.9342, -25.4457], [-40.2586, -17.8425]][j]
 g.canvas.wardrobeMuzzle=[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]
}
function lowWeapon(g,weapon,j,p,turn,upright=false){
 const u=Math.sin(j*Math.PI/4),v=Math.cos(j*Math.PI/4)
 g.save()
 if(weapon==='pistol'){
   g.rotate(turn);recordGripMuzzle(g,j)
   drawToy(g,'pistol',j,p)
 }else if(weapon==='knuckles'){
   g.strokeStyle='#bd8137';g.lineWidth=4
   g.beginPath();g.moveTo(-13,-11);g.lineTo(13,-11);g.stroke()
   for(let x=-12;x<=12;x+=8){
    g.beginPath();g.arc(x,-15,4.3,0,6.2832);g.stroke()
   }
 }else{
   if(!upright){
     g.rotate([-1.12,1.84,1.47,1.03,1.16][j])
     g.scale(.91,.54+.35*u)
   }
   if(weapon==='axe'){
     g.lineCap='round'
     g.beginPath();g.moveTo(0,13);g.lineTo(0,-67)
     g.strokeStyle='#593821';g.lineWidth=10;g.stroke();g.strokeStyle='#ce8d54';g.lineWidth=7;g.stroke()
     g.beginPath();g.moveTo(-9,-67);g.lineTo(11,-67);g.lineTo(22,-74)
     g.quadraticCurveTo(28,-58,21,-48);g.lineTo(8,-54);g.lineTo(-9,-54)
     g.closePath();g.fillStyle='#697c92';g.strokeStyle='#182c43';g.lineWidth=2;g.fill();g.stroke()
     g.beginPath();g.moveTo(21,-71);g.quadraticCurveTo(25,-58,21,-51);g.strokeStyle='#d7e6e7';g.lineWidth=4;g.stroke()
   }else drawToy(g,weapon,j,p)
 }
 g.restore()
}
// Draw the hem and sock in their own limb frames. A small fabric swatch
// under each joint closes the inside of a deeply bent knee or ankle.
function groundLeg(g,q,hip,knee,ankle,pitch,j,weight,shoe){
 const wide=j===2, art=q.layer
 function section(A,B,x0,y0,x1,y1,thigh){
   const d=Math.hypot(B[0]-A[0],B[1]-A[1])
   const top=thigh?12:5,bot=3,w=thigh?(wide?30:26):21
   g.save();g.translate(...A);g.rotate(jointAngle(A,B))
   g.beginPath();g.roundRect(-w,-top,2*w,d+top+bot,[Math.min(14,(d+top+bot)*.35),Math.min(14,(d+top+bot)*.35),Math.min(9,d*.35),Math.min(9,d*.35)]);g.clip()
   g.scale(1,Math.max(.14,d/Math.hypot(x1-x0,y1-y0)))
   g.rotate(Math.atan2(x1-x0,y1-y0));g.translate(-x0,-y0)
   const y=thigh?280:369
   g.drawImage(art,0,y,336,thigh?101:67,0,y,336,thigh?101:67)
   g.restore()
 }
 function join(C,x,y,r){
   g.save();g.translate(...C)
   g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.clip()
   g.drawImage(art,x-9,y-3,18,6,-r,-r,r*2,r*2)
   g.restore()
 }
 join(hip,q.ax,318,wide?27:22)
 join(knee,q.knee,379,wide?18:17)
 join(ankle,q.footX,420,14)
 section(knee,ankle,q.knee,372,q.footX,439,false)
 section(hip,knee,q.ax,305,q.knee,372,true)
 g.save();g.translate(...ankle);g.rotate(pitch)
 g.scale(1,1-.13*weight*Math.abs(Math.cos(j*Math.PI/4)))
 const toeWidth=[24,47,55,49,24][j]
 g.drawImage(shoe.layer,shoe.footX-23,433,toeWidth+23,46,-23,-6,toeWidth+23,46)
 g.restore()
}
function divePose(g,R,j,p,expr,armed,breath,crawl=null,movement=null){
 const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a),side=Math.abs(v),near=j===3?1:-1
 const keys=diveKeys8
 let i=1;while(i<keys.length-1&&p>keys[i][0])i++
 const A=keys[i-1],B=keys[i],C=keys[Math.max(0,i-2)],D=keys[Math.min(keys.length-1,i+1)]
 const dt=B[0]-A[0],k=clamp((p-A[0])/dt,0,1)
 // Time-weighted monotone tangents prevent overshoot below the ground plane.
 function slope(a,b,c,n){
    if(a===b||b===c)return 0
    const h=b[0]-a[0],l=c[0]-b[0],x=(b[n]-a[n])/h,y=(c[n]-b[n])/l
    return x*y>0?3*(h+l)/((h+2*l)/x+(2*h+l)/y):0
 }
 const at=n=>A[n]+(B[n]-A[n])*ease(k)+dt*k*(1-k)*((1-k)*slope(C,A,B,n)-k*slope(A,B,D,n))
 const mix=(x,y,t)=>x+(y-x)*t
 const band=(a,b,c,d)=>rangeEase(p,a,b)-rangeEase(p,c,d)
 const fold=band(.09,.36,.698,.946),speed=band(.15,.304,.44,.565),reach=band(.11,.32,.73,.953)
 const set=band(.016,.107,.881,.995),recover=band(.67,.795,.814,.899),plant=band(.46,.527,.725,.854)
 const prop=armed?'pistol':carried(movement?.weapon)?movement.weapon:null
 const down=band(.484,.587,.669,.799)
 const reload=armed&&Number.isFinite(movement?.reload)?clamp(movement.reload,0,1):0
 const fire=armed&&!reload&&Number.isFinite(movement?.fire)?clamp(movement.fire,0,1):0
 const kick=(rangeEase(fire,0,.17)-rangeEase(fire,.17,.71))*down
 const settle=pulse(fire,.82,.18)*down
 const draw=(rangeEase(reload,.015,.28)-rangeEase(reload,.69,.975))*down
 const reachMag=(rangeEase(reload,.05,.25)-rangeEase(reload,.7,.99))*down
 const dropMag=(rangeEase(reload,.23,.44)-rangeEase(reload,.46,.67))*down
 const insert=pulse(reload,.69,.067)*down
 const gain=crawl==null?0:clamp(movement?.crawlGain??1,0,1)
 const wave=crawl==null?0:gain*Math.sin(crawl*Math.PI*2)
 const pull=crawl==null?0:gain*Math.cos(crawl*Math.PI*2)
 // Raise the hips during flight, then reach forward before bracing.
 // The pelvis path stays local. Only the controller translates the root.
 const flight=band(.144,.302,.382,.493)
 const reachOut=band(.149,.29,.414,.503)
 // Keep the landing, hold, crawl and both sides of the get-up on one set
 // of contacts. The map moves the body. A planted limb cancels that exact
 // projected travel until its own eased, lifted return stroke.
 const prone=band(.492,.599,.656,.79)
 const cycle=crawl??0
 const travel=(movement?.travel??j)*Math.PI/4
 const tx=Math.sin(travel),ty=Math.cos(travel),norm=Math.hypot(tx,2*ty)
 const sway=gain*Math.sin(cycle*2*Math.PI-.3)
 const inhale=crawl==null?breath:(1-gain)*Math.sin((movement?.breath??0)*Math.PI*2)
 const shift=3*wave-3*kick
 const h=at(1)+flight*18+prone*(-4+1.35*inhale+3*wave*wave+11*Math.max(0,v)**4)
 const angle=at(2)-prone*(.274-.135*side+.024*inhale-.032*pull*pull)
 const center=at(3)+shift
 function stroke(which){
   const beat=lowStep(cycle,which),d=beat.offset*(128/strideLength)
   return {x:gain*d*tx/norm,y:gain*d*ty/norm,z:gain*beat.lift,
           draw:gain*(.5+d*Math.cos(travel-a)/76)}
 }
 const endView=side**6
 const depth=.32+.29*fold+(.095-.035*v)*endView*fold-prone*(.116+.32*Math.max(0,-v)**5)
 const project=(f,z)=>[168+u*f,474-z+depth*v*f]
 const entry=movement?.entry,blend=entry?rangeEase(p,0,.17):1
 const pair=(dst,src,w)=>{for(let n=0;n<2;n++)dst[n]=mix(src[n],dst[n],w)}
 const pelvis=project(center,h)
 pelvis[0]+=5*sway*v;pelvis[1]+=sway*u*1.5
 if(entry){
   pair(pelvis,entry.pelvis,blend)
   // Momentum carries the hips forward while the support knee compresses.
   const glide=(24+19*entry.speed)*(rangeEase(p,0,.088)-rangeEase(p,.088,.211))
   pelvis[0]+=glide*u;pelvis[1]+=glide*.22*v
 }
 const forward=Math.sin(angle),rise=Math.cos(angle)
 const fx=u*forward,fy=rise-depth*v*forward
 const tilt=side>.999?0:Math.atan2(fx,fy)
 const roll=entry?mix(entry.roll,tilt,rangeEase(p,0,.122)):tilt
 const c=Math.cos(roll),s=Math.sin(roll)
 const axialScale=mix(1,side>.999?fy:Math.hypot(fx,fy),blend)
 const spine=(x,y)=>[pelvis[0]+c*x-s*y*axialScale,pelvis[1]+s*x+c*y*axialScale]
 const collar=spine(R.neckX-168,-114)
 function torso(){
   // Preserve the thickness of the shirt as the chest turns edge-on.
   // Its center follows the anatomical line, even as the axis crosses zero.
   const thick=Math.max(0,1-Math.abs(axialScale)/.35)
   const projected=(axialScale<0?-1:1)*Math.hypot(axialScale,.18*thick*thick)
   g.save();g.translate(...pelvis);g.rotate(roll)
   g.translate(0,57*(projected-axialScale));g.scale(1,projected);g.translate(-168,-292)
   g.save();g.beginPath();g.ellipse(168,294,R.tw*.49,20,0,0,6.29);g.clip()
   g.drawImage(R.legs,75,281,190,38,75,281,190,38);g.restore()
   if(j===3&&prone>0&&!R.hasPack){
     // Hide the sliver of the standing arm at the back of the original tee.
     g.beginPath();g.rect(168-R.tw*.5+4*prone,0,250,294);g.clip()
   }
   g.drawImage(R.torso,0,0);g.restore()
 }
 function head(){
   const brace=band(.432,.522,.536,.599)
   g.save()
   const from=movement?.fromCrouch||0
   const headPitch=mix(entry?entry.roll+entry.head:0,u*(angle*.37+.19*brace-.075*plant-prone*(.17+.015*inhale+.018*wave)),blend)
   const lean=u*(armed?.29:.395),nx=R.neckX-168
   const x0=168-27*u+Math.cos(lean)*nx+Math.sin(lean)*114
   const y0=292+61+3*side+Math.sin(lean)*nx-Math.cos(lean)*114
   g.translate(mix(collar[0]+prone*(9*u+2*pull*v),x0,from),mix(collar[1]+Math.max(v,0)*fold*34+8*brace+prone*(5-11*v+26*Math.max(0,v)**6),y0,from))
   g.rotate(mix(headPitch,lean-u*(armed?.265:.34),from));g.scale(1,1-.022*fold-prone*(.215*side+.018))
   g.translate(-R.neckX,-178);g.drawImage(R.makeFace(expr),0,0);g.restore()
 }
 function leg(which){
   const q=R.legParts[which<0?0:1],adj=which*near
   const lift=band(.172,.31,.425,.55)
   const bend=band(.011,.111,.128,.191)+band(.82,.889,.899,.995)
   const knee=project(at(4)+adj*(6*speed+15*recover+3*bend),at(5)+adj*(10*speed+10*recover+4*bend)+7*plant)
   const ankle=project(at(6)+adj*(7*speed+24*recover-12*bend),at(7)+adj*(19*lift+8*band(.46,.51,.514,.58))+16*plant*u)
   const hip=project(center,h-13+13*fold)
   hip[0]+=q.ax-168
   knee[0]+=mix(q.knee-168,which*(R.tw*.246+4)*side,set)+which*side*(11*bend+6*recover)
   ankle[0]+=q.footX-168+which*side*(6*set+12*fold)
   hip[1]+=adj*5*u*set;knee[1]+=adj*8*u*set;ankle[1]+=adj*6*u*set
   const toe=band(.145,.34,.72,.91)
   let pitch=u*(1.11*toe+.24*speed+.20*recover)-which*Math.max(0,v)**3*fold*.72+which*Math.max(0,-v)**3*fold*.52
   if(prone>0){
     const step=stroke(-which)
     // The inside knee folds out, the opposite foot pushes off the toe.
     const legWidth=(j===2?0:side)*(R.tw*.21)
     const hx=pelvis[0]-7*u+which*legWidth,hy=pelvis[1]+adj*8*u
     const kx=168-66*u+which*side*(39+step.draw*29)+step.x
     const ky=474-28-v*36+adj*u*(9+step.draw*7)+step.y-step.z*.35
     const ax=168-130*u+which*side*(46+step.draw*14)+step.x+(j===2?adj*9:0)
     const ay=474-45-v*71+adj*10*u+step.y-step.z*.68-13*u**6
     // Keep the raised knee outside the hip silhouette when viewed diagonally.
     const bow=(j===1||j===3)?adj*step.draw:0
     pair(hip,[hx,hy],1-prone)
     pair(knee,[kx-which*side*6*step.draw,ky+bow*16],1-prone)
     pair(ankle,[ax,ay+bow*7],1-prone)
     pitch=mix(pitch,[-which*1.74,1.3,1.43,.84,-which*.88][j]+u*step.z*.009,prone)
   }
   g.save()
   const source=entry?.legs[which]
   if(source){
     const foot=which===entry.plant
     const legMix=rangeEase(p,.007,foot?.195:.216)
     const footMix=rangeEase(p,foot?.090:0,foot?.23:.2)
     pair(hip,source.hip,blend)
     hip[0]+=pelvis[0]-mix(entry.pelvis[0],project(center,h)[0],blend)
     hip[1]+=pelvis[1]-mix(entry.pelvis[1],project(center,h)[1],blend)
     pair(ankle,source.ankle,footMix)
     pair(knee,source.knee,legMix)
     const push=rangeEase(p,0,.09)-rangeEase(p,.09,.219)
     const drive=foot?11:28+6*entry.speed
     knee[0]+=drive*u*push;knee[1]-=push*(foot?-8:11)
     if(!foot)ankle[1]-=push*(9+9*entry.speed)
     pitch=mix(source.pitch,pitch,footMix)+u*push*(foot?.12:.31)
   }
   if(j===0)ankle[1]-=fold*6
   // The far shoe in a standing diagonal is occluded by the other foot.
   // Reuse the full shoe from the same pair once they separate.
   groundLeg(g,q,hip,knee,ankle,pitch,j,fold,(j===1||j===3)&&fold>.05?R.legParts[1]:q)
   g.restore()
 }
 // One solved pivot for the firing hand and magazine well, also while crawling.
 const aimTurn=u*(.13*speed+.34*v*down-.34*kick+.05*settle-.49*draw-.05*insert)
 const gunX=168+u*(202+5*wave-12*kick-20*draw)+[-45,8,0,45,82][j]+prone*[-5,-5,-9,-11,5][j]
 const gunY=474+v*77-30+2*wave-6*kick+1.2*settle-12*draw-3*insert-12*Math.max(0,-v)+prone*[13,6,0,3,0][j]
 function arm(which,sleeveOnly=false,handOnly=false){
   const other=which!==near,sign=which*v>0
   const lateral=which*(j===3?mix(v,-v,reach):v)
   const shoulder=spine(lateral*(R.tw*.5+1),-84)
   shoulder[1]+=which*near*reach*u*11
   const w=project(at(10)+reachOut*44-(other?8:0)*reach,at(11)+(other?8:-3)*speed+flight*15)
   const e=project(at(8)+reachOut*28-(other?9:0)*reach,at(9)+(other?6:-4)*speed+flight*16)
   const spread=(armed?47:73+12*plant)-reachOut*(armed?9:21)
   const stretch=band(.18,.27,.66,.78)
   const outward=armed?24:1
   e[0]+=lateral*(59+7*reach)+u*stretch*(other?20:27)
   e[1]+=u*stretch*(other?-8:7)-Math.max(0,-v)*reach*13
   w[0]+=lateral*mix(67,spread+outward,reach)+u*stretch*((other?19:39)+11*plant)
   w[1]+=reach*(Math.max(0,v)*(12-28*band(.43,.477,.512,.551))-Math.max(0,-v)*48)
   if(v<-.99){
     // Foreshorten the projected reach rather than cropping wrists on takeoff.
     const cap=armed?55:prop&&!other&&bladeNames.includes(prop)?86:26
     w[1]=cap+Math.log1p(Math.exp((w[1]-cap)/10))*10
     e[1]-=flight*6
   }
   if(armed&&j===2&&!other)w[0]-=reachOut*45
   w[1]+=which*near*u*(9*reach-5*plant)
   e[1]+=which*near*u*(12*reach-4*plant)
   if(j===1&&!other){
    e[1]+=17*stretch
    w[1]+=22*stretch
   }
   if(prone>0){
     const armSide=j===4?-which:which,step=stroke(armSide)
     const ex=168+84*u+armSide*side*(j===4?98:90)
     const ey=474-24+v*30+(other?-1:1)*u*9
     const wx=168+155*u+armSide*side*(j===4?79:66)
     const wy=474-24+v*82+(other?-1:1)*u*8-(j===4?25:0)
     const brace=armed&&!other
     const stride=brace ? .20 : 1
     const load=(other?-1:1)*pull
     const sx=pelvis[0]+u*(76+7*load)+armSide*side*R.tw*.44
     const sy=pelvis[1]-30+v*40+u*(other?-8:8)+load*4+prone*(j===4?37:0)
     pair(shoulder,[sx,sy],1-prone)
     pair(e,[ex+stride*step.x,ey+stride*(step.y-.52*step.z)],1-prone)
     pair(w,[wx+step.x,wy+step.y-.88*step.z],1-prone)
   }
   if(armed){
    const ready=1-band(.038,.242,.754,.972)
    const w0=spine(which*8*v+u*(other?59:74),-73+(other?9:0))
    const e0=spine(which*42*v+u*(other?18:28),-46)
    for(let n=0;n<2;n++){w[n]=mix(w[n],w0[n],ready);e[n]=mix(e[n],e0[n],ready)}
   }
   if(armed){
     if(!other){
       w[0]=mix(w[0],gunX,down);w[1]=mix(w[1],gunY,down)
       e[0]+=down*(u*(11-10*kick-15*draw)+[4,38,0,8,8][j])+prone*[0,-4,12,-11,0][j]
       e[1]-=down*(2*kick+3*draw)
     }else{
       // Brace between steps. During a reload the free hand pulls the
       // magazine down and in, then reseats it at the moving grip.
       const brace=(mix(j===0||j===4?.29:.56,0,gain))*down
       w[0]=mix(w[0],gunX-10*u+near*v*5,brace)
       w[1]=mix(w[1],gunY+8,brace)
       const mx=gunX-24*Math.sin(aimTurn)-45*u*dropMag+36*v*dropMag
       const my=gunY+23*Math.cos(aimTurn)+13*dropMag-6*insert
       w[0]=mix(w[0],mx,reachMag);w[1]=mix(w[1],my,reachMag)
       e[0]+=reachMag*(15*u+15*v+[-45,0,0,0,30][j]);e[1]+=reachMag*4
     }
   }else if(prop&&!other){
     w[0]=mix(w[0],168+u*(164+7*wave)+[-83,0,0,46,80][j],down*.8)
     w[1]=mix(w[1],474+v*66-24,down*.8)
     // Fold the lead elbow in flight to keep long tools clear of the landing
     // hand. Reserve room beyond the wrist for the entire head or blade.
     if(prop!=='knuckles'){
       const limit=prop==='sling'?404:377
       const bend=8*Math.log1p(Math.exp((w[0]-limit)/8))
       w[0]-=bend
       e[0]-=.48*bend
       e[1]+=.18*bend
     }
   }
   g.save();g.lineCap='round'
   if(entry){
     const arm=entry.arms[which],a=rangeEase(p,0,armed?.174:.154)
     pair(shoulder,arm.shoulder,blend);pair(e,arm.e,a);pair(w,arm.w,a)
   }
   if(!handOnly){
     if(prone>0){
       g.save();g.translate(...e);g.rotate(jointAngle(e,w));g.beginPath();g.arc(0,0,R.slim?13:15,0,Math.PI*2);g.clip()
       g.drawImage(R.seam,10,66,32,5,-16,-16,32,32);g.restore()
     }
     dressedArm(g,R,shoulder,e,w,sign)
   }
   if(sleeveOnly){g.restore();return}
   g.translate(...w)
   if(armed&&other&&reload>.18&&reload<.74){
     g.save();g.rotate(aimTurn-.26*u*dropMag)
     g.globalAlpha*=rangeEase(reload,.18,.25)-rangeEase(reload,.66,.74)
     g.fillStyle='#293848';g.fillRect(-7,-33,14,38)
     g.fillStyle='#8194a6';g.fillRect(-4,-32,7,32)
     g.fillStyle='#efa64a';g.fillRect(-6,-34,12,5);g.restore()
   }
   if(prop&&!other){
     if(bladeNames.includes(prop)){
       g.save();g.rotate([2.83,.25,-.12,-.37,-.4][j]);g.scale(.78,.85);paintKnife(g,prop);g.restore()
     }else if(prop!=='knuckles')lowWeapon(g,prop,j,p,entry&&armed?mix(entry.roll,aimTurn,blend):aimTurn)
   }
   const hand=jointAngle(e,w)
   g.rotate(hand);g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20)
   if(!other&&prop==='knuckles')ringGrip(g)
   g.restore()
 }
 // From behind, the far elbow can pass the waist on a deep pull.
 const elbowBehind=j===3&&p>.45&&p<.855
 if(elbowBehind)arm(-near)
 if(j===4&&entry){leg(-1);leg(1)}else{leg(-near);leg(near)}
 if(j!==0&&!elbowBehind)arm(-near)
 const behind=j===3&&entry&&armed&&p<.147
 if(j===4||behind)arm(near)
 torso()
 if(j===3&&!behind)arm(near)
 // Both shoulders live under the head. Preserve foreground grips and pistols.
 const under=p>.45&&p<.855
 if(under&&j===0)arm(-near)
 if(under&&j<3)arm(near,!!prop)
 head()
 if(!under&&j===0)arm(-near)
 if(j<3&&(!under||prop))arm(near,false,under)
}

// These upper-body clips keep the same distance-driven gait as the other actions.
// The clothed sleeve and glove come from the actor's current skeleton. The
// shoulder -> elbow and elbow -> hand tracks use [outward, down, forward] axes.
clip("stow","Stow weapon",10,30)
clip("draw","Draw weapon",11,30)
clip("carry","Carry weapon",12,12,true)
clip("axeswing","Fire axe · Overhand",30,60)
clip("knucklepunch","Brass knuckles · Jab",26,60)
const handWeapons=['knuckles','bat','pipe','axe','sling']
function carried(id){return handWeapons.includes(id)||bladeNames.includes(id)}
// Reach is measured from the shoulder. Pelvis and travel are left on the
// existing gait clock. The active arm returns to the same grip it started in.
const strokes={
 // phase / forward / lateral / wrist Y / pitch / torso weight
 bat:[[0,67,54,255,1.03,0],[.19,7,84,205,-.49,-.1],[.32,-20,84,187,-1.26,-.14],[.5,91,36,207,1.31,.16],[.65,78,-12,233,2.05,.13],[.82,69,23,260,1.68,.035],[1,67,54,255,1.03,0]],
 axe:[[0,67,54,255,1.03,0],[.14,49,77,206,.46,-.05],[.30,15,90,142,-.51,-.15],[.39,55,83,148,.13,-.08],[.5,96,56,208,1.26,.16],[.59,88,52,260,1.92,.215],[.75,71,55,273,1.64,.10],[1,67,54,255,1.03,0]],
 pipe:[[0,67,54,255,1.03,0],[.20,-6,63,258,-.83,-.08],[.35,9,81,237,-.09,-.12],[.5,101,46,220,1.49,.14],[.63,94,19,200,1.76,.11],[.78,66,27,218,1.29,.05],[1,67,54,255,1.03,0]],
 knuckles:[[0,61,39,218,0,0],[.24,23,56,225,0,-.09],[.48,101,26,201,0,.16],[.55,101,25,201,0,.14],[.76,44,42,221,0,.02],[1,61,39,218,0,0]],
 sling:[[0,67,54,255,1.03,0],[.19,78,44,212,.18,.03],[.43,97,34,201,.02,-.02],[.55,100,33,199,0,.015],[.63,94,37,205,.1,.02],[1,67,54,255,1.03,0]]
}
function ringGrip(g,amount=1){
 if(amount<=0)return
 g.save();g.globalAlpha*=amount;g.lineWidth=4;g.lineCap="round"
 g.translate(0,6);g.strokeStyle='#7c441c';g.beginPath();g.moveTo(-13,-4);g.lineTo(13,-4);g.stroke()
 for(let x=-11.4;x<=12;x+=7.6){
   g.beginPath();g.arc(x,0,4,0,Math.PI*2);g.lineWidth=3.7;g.strokeStyle='#835221';g.stroke()
   g.lineWidth=2.1;g.strokeStyle='#e9ac4e';g.stroke()
   g.beginPath();g.arc(x,0,4,3.8,5.75);g.strokeStyle='#fff0a6';g.lineWidth=1.1;g.stroke()
 }
 g.restore()
}
function weaponStroke(id,p,j,s,near,job,depth){
 const [_,forward,out,y,turn]=actionSample(strokes[id],p)
 const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a),lead=near===s
 const weight=rangeEase(p,0,.22)-rangeEase(p,.73,1)
 const target=[168+s*out*v+u*forward,y+v*(forward-60)*.22-6*depth]
 let rot=(j===0?-1:1)*turn*(.53+.47*u)+s*v*.22
 if(!lead){
   // The free arm counterbalances, or pulls and releases the sling pouch.
   if(id==='sling'){
    const draw=rangeEase(p,.08,.46)-rangeEase(p,.50,.59)
    target[0]=168+v*s*(16+17*draw)+u*(forward-12-71*draw)
    target[1]=y-27+9*draw
   }else{target[0]=168+s*46*v+u*(27-20*weight);target[1]=219+24*depth}
 }
 const elbowSide=s*(63+9*weight)*v
 const ex=168+elbowSide+u*(lead?forward*.43-9:6),ey=(208+target[1])*.5+Math.max(6,34-.26*Math.max(0,forward-18))
 return {xy:job.xy.map((x,k)=>x+([ex,ey,...target][k]-x)*weight),turn:job.turn+(rot-job.turn)*weight}
}
clip("overthrow","Overhand throw",26,30)
clip("toss","Underhand toss",21,30)
const actionTracks=(()=>{
 const loose=[.22,1,0,.17,1,.06], brace=[.2,.9,.3,-.55,-.4,.91]
 // Phase, body pitch, load, head, roll, wrist rotation, throwing arm, counter-arm.
 const rest=t=>[t,0,0,0,0,0,...loose,...loose]
 const k=(at,b,l,h,t,r,a,s)=>[at,b,l,h,t,r,...a,...s]
 return {
  overthrow:[
   rest(0),
   k(.12,.035,6,.03,-.016,.12, [.34,.9,.12,.12,.18,.91],brace),
   k(.29,-.077,9,.065,-.054,-.27, [.78,.44,-.64,.62,-.71,-.68],[.26,.55,.64,.07,-.45,.98]),
   k(.41,-.164,10,.115,-.080,-.91, [.77,-.04,-.97,.24,-.96,-.78],[.33,.32,.91,-.13,-.25,1]),
   k(.47,-.067,5,.037,-.061,-.89, [.92,-.15,-.13,.43,-.88,-.61],[.27,.55,.81,-.33,-.51,1]),
   k(.515,.048,-1,-.047,-.01,-.43, [.76,-.28,.66,.56,-.8,.27],[.34,.79,.39,-.68,-.17,.82]),
   k(.56,.184,1,-.13,.05,.34, [.39,-.1,1,.18,-.28,.99],[.29,.86,-.68,-.31,.48,.91]),
   k(.625,.245,10,-.145,.087,.87, [.07,.51,1,-.52,.26,.94],[.51,.93,-.95,.04,.93,.28]),
   k(.755,.175,12,-.097,.048,.45, [-.05,.91,.59,-.52,.78,.59],[.31,1,-.68,.15,1,-.3]),
   k(.90,.02,1,-.03,-.01,.01,[.21,1,.01,.12,1,-.18],[.19,1,-.08,.12,1,.11]),
   rest(1)
  ],
  toss:[
   rest(0),
   k(.14,.04,4,.017,-.009,.19, [.27,.9,.31,.18,.67,.75],brace),
   k(.32,.095,15,-.025,-.032,-.58, [.35,.78,-.66,.18,.79,-.69],[.25,.69,.81,-.28,-.12,1]),
   k(.4,.06,17,-.011,-.043,-.81, [.27,.7,-.82,.14,.72,-.91],[.32,.63,1,-.08,-.09,1]),
   k(.50,.009,10,-.021,-.02,-.16, [.15,1,.23,.14,.99,-.24],[.37,.9,.21,-.15,.17,1]),
   k(.60,.083,1,-.105,.026,.58, [.3,.51,1,.13,-.29,.94],[.31,1,-.58,.28,1,.04]),
   k(.695,.118,2,-.105,.044,.93, [.34,.26,1,.1,-.71,.87],[.29,.87,-.67,.02,1,-.13]),
   k(.84,.047,3,-.039,.018,.43, [.26,.87,.59,.07,.14,.99],[.19,1,-.11,.14,1,-.29]),
   rest(1)
  ]
 }
})()
function actionSample(keys,p){
 let i=1
 while(i<keys.length-1&&keys[i][0]<p)i++
 const a=keys[i-1],b=keys[i],h=b[0]-a[0],q=clamp((p-a[0])/h,0,1)
 // Monotone cubic interpolation lets the wrist accelerate through release.
 function tangent(i,n){
  if(i===0||i===keys.length-1)return 0
  const A=keys[i-1],B=keys[i],C=keys[i+1]
  const v=(B[n]-A[n])/(B[0]-A[0]),w=(C[n]-B[n])/(C[0]-B[0])
  return w*v<=0?0:2*v*w/(v+w)
 }
 return a.map((v,n)=>v+(b[n]-v)*ease(q)+q*(1-q)*h*((1-q)*tangent(i-1,n)-q*tangent(i,n)))
}
function actionAt(mode,p,mv,j){
 const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
 if(mode==='toss'||mode==='overthrow'){
   const key=actionSample(actionTracks[mode],p),release=mode==='toss'?.60:.56
   return {key,weight:rangeEase(p,0,.14)-rangeEase(p,.835,1),released:p>=release,
     lean:key[1]*u+key[4]*v,dip:key[2],head:key[3]*u-key[4]*v*.62}
 }
 if(mode!=='stow'&&mode!=='draw'&&mode!=='carry')return null
 const weapon=mv?.weapon||(mode==='carry'?'bat':'pistol')
 const stow=mode==='stow'?p:mode==='draw'?1-p:0,shift=ease(stow)
 const pull=rangeEase(stow,.045,.44)-rangeEase(stow,.49,.955)
 // Release the grip into the current stride. A throw can now follow the
 // pocket motion on the very next frame, using the same two wrist positions.
 const loose=rangeEase(stow,.69,1)
 return {weapon,stow,shift,pull,loose,lean:(.071*shift*u-.022*pull*v)*(1-loose),
   dip:(4.3*shift+2.3*pull)*(1-loose),head:.042*pull*u*(1-loose)}
}
// Project fixed-length 3D segments into the same camera as the clothing plates.
function actionPose(act,s,near,j,shoulder,rest,sn,walk,depth){
 const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a),lead=s===near
 const mix=(x,y,t)=>x+(y-x)*t
 if(act.key){
  const pose=act.key,start=lead?6:12,points=[]
  let [x,y]=shoulder
  for(let i=start;i<start+6;i+=3){
    const scale=(i===start?54:53)/Math.hypot(pose[i],pose[i+1],pose[i+2])
    x+=(s*pose[i]*v+pose[i+2]*u)*scale
    y+=(pose[i+1]*.978+.198*(pose[i+2]*v-s*pose[i]*u))*scale
    points.push(x,y)
  }
  // Keep the throwing elbow outside the head silhouette when the arm is high.
  if(lead){
   const high=rangeEase(205-points[3],0,50)
   if(j===1){
     // Foreshortening through the release point in a front three-quarter view.
     const pass=rangeEase(pose[0],.469,.526)-rangeEase(pose[0],.526,.580)
     points[2]-=high*18
     points[3]+=pass*43
     points[1]+=pass*11
   }
   if(j===3){
     points[2]+=high*3
     points[3]+=high*9
   }
   if(j===4)points[2]+=high*23
   points[0]-=high*11*Math.abs(v)*u
  }
  return {xy:points.map((n,i)=>mix(rest[i],n,act.weight)),turn:pose[5]*u+s*v*.20}
 }
 const {weapon,shift,pull}=act,gun=weapon==='pistol',brass=weapon==='knuckles'
 const bob=walk?sn*3:0
 let from=rest
 if(gun)from=[168+s*42*v+(lead?28:18)*u,246,168+s*8*v+u*(lead?74:59),219+(lead?0:9)+bob]
 else if(weapon!=='fists'){
   if(lead){
    from=brass?[168+s*44*v+23*u,255,168+s*39*v+61*u,218+bob]
       :[168+s*54*v+10*u,257+bob*.4,168+s*54*v+67*u,255+bob-6*depth]
   }else from=[168+s*53*v+18*u,254,168+s*(brass?37:42)*v+48*u,(brass?226:246)-6*depth+bob*.7]
 }
 // Every weapon reaches the identical belt pose. A rapid second change can
 // start from here without jumping the free hand or moving the hip root.
 const target=lead?[168+s*63*v-24*u,252,168+s*54*v+16*u,288-depth*22]
     :[168+s*50*v+11*u,259,168+s*42*v+46*u,253]
 const xy=from.map((x,i)=>mix(x,target[i],shift))
 xy[0]+=pull*(s*12*v-7*u);xy[1]-=pull*7
 xy[2]+=pull*(s*11*v+8*u);xy[3]-=pull*(lead?10:6)
 let turn=gun?.93*u*shift-.19*pull*u:brass?.12*s*v:u*(1.03+shift*.49)+s*v*(.22+.39*shift)
 return {xy:xy.map((x,i)=>mix(x,rest[i],act.loose)),turn}
}
function actionProp(g,act,mv,j,turn,p){
 g.save()
 if(act.key){
   const size=Number.isFinite(mv?.itemSize)?clamp(mv.itemSize,4,160):52
   g.rotate(turn)
   g.translate(0,-Math.min(20,size*.245))
   const m=g.getTransform(),mirror=m.a*m.d-m.b*m.c<0
   // Report the item's exact centre and its rotation in output canvas pixels.
   g.canvas.actionSocket=[m.e,m.f,Math.atan2(-m.c,m.d)]
   if(!act.released){
     if(mirror)g.scale(-1,1)
     const item=mv?.item,w=item?.naturalWidth??item?.videoWidth??item?.width,h=item?.naturalHeight??item?.videoHeight??item?.height
     if(w&&h){
       const scale=size/Math.max(w,h)
       g.drawImage(item,-w*scale/2,-h*scale/2,w*scale,h*scale)
     }else{g.scale(size/46,size/46);g.translate(0,18);drawToy(g,'bottle',j,p)}
   }
 }else if(act.weapon!=='fists'&&act.stow<.91){
   const hide=rangeEase(act.stow,.54,.91)
   g.rotate(turn)
   // The grip disappears last, beneath the glove, as the item is pocketed.
   g.beginPath();g.rect(-108,-115*(1-hide),216,140*(1-hide));g.clip()
   if(act.weapon==='pistol'){
     recordGripMuzzle(g,j);drawToy(g,'pistol',j,p)
   }else if(act.weapon==='knuckles'){
     // Brass is painted over the fingers after the palm.
   }else if(act.weapon==='axe'){
     lowWeapon(g,'axe',j,p,0,true)
   }else drawToy(g,act.weapon,j,p)
 }
 g.restore()
}

function pose(g,o,j,mode,p,expression,movement=null,capture=null){
 const active=mode==='axeswing'?'axe':mode==='knucklepunch'?'knuckles':mode==='slingshot'?'sling':movement?.weapon
 const strike=mode==='batswing'?(active==='axe'?'axe':'bat'):mode==='pipeswing'?'pipe':mode==='axeswing'?'axe':
   mode==='slingshot'?'sling':mode.endsWith('punch')&&active==='knuckles'?'knuckles':null
 const held=carried(active)&&/^(stand|idle|walk|run|crouch|kick|strafe|retreat)/.test(mode)&&!mode.endsWith('punch')
 const blade=knifePoseAt(held?'carry':mode,p,movement,j)
 const jump=mode.endsWith('jump')?jumpSample(mode,p,j,movement):null
 if(jump){
   const gun=jump.weapon==='pistol'
   const carry=jump.weapon!=='fists'&&!gun
   const base=carry?'carry':(gun?'pistol':'')+(jump.moving?(jump.run>.5?'run':'walk'):(gun?'hold':'idle'))
   const phase=movement?.gait??p
   if((p===0||p===1)&&(!carry||typeof actionAt==='function'))
     return pose(g,o,j,base,phase,expression,movement)
   g.translate(0,-jump.lift)
   movement={...movement,moving:jump.moving,run:jump.run,low:0,weapon:jump.weapon}
 }
 const act=blade?null:actionAt(strike||held||jump&&jump.weapon!=='fists'&&jump.weapon!=='pistol'?'carry':mode,p,strike?{...movement,weapon:strike}:movement,j)
 if(strike)act.lean+=actionSample(strokes[strike],p)[5]*Math.sin(j*Math.PI/4)
 const food=intake(mode,p),expr=expressionAt(mode,p,expression,food)
 const R=skeleton(o,j),a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
 const low=mode.includes('crouch')
 const depth=clamp(movement?.low??(low?(mode.endsWith('crouch')?ease(p):1):0),0,1)
 const reloading=mode.startsWith("pistol")&&mode.endsWith("reload")
 const run=!!(blade&&movement?.moving&&movement?.run>.5)||mode.includes('run')||!!(act&&movement?.moving&&movement?.run>.5),walk=run||mode.includes('walk')||mode==='strafe'||mode==='retreat'||!!movement?.moving
 const ready=mode.startsWith('pistol'),fist=mode.endsWith('punch'),kick=mode.endsWith('kick')
 const swing=mode==='batswing'||mode==='pipeswing',sling=mode==='slingshot'
 const fall=mode==='death',idle=mode==='idle'&&!depth,stand=mode==='stand'&&!depth
 if(mode.endsWith('crawl'))return divePose(g,R,j,.615,expr,ready,0,p,movement)
 if(mode.endsWith('lowdown')||mode.endsWith('getup')){
   const k=mode.endsWith('getup')?1-p:p
   if(k<=.00001&&bladeNames.includes(movement?.weapon))return pose(g,o,j,'knifeready',0,expression,movement)
   if(k<=.00001)return pose(g,o,j,depth?(ready?'pistolcrouchidle':'crouchidle'):(ready?'pistolhold':'stand'),0,expression,{...movement,low:depth,gait:0,moving:false})
   const start=1-.12*depth
   return divePose(g,R,j,start+(.615-start)*ease(k),expr,ready,0,null,{...movement,fromCrouch:depth*(1-rangeEase(k,0,.42))})
 }
 if(mode.endsWith('dive')||mode.endsWith('prone')){
  const prone=mode.endsWith('prone')
  if(!prone&&p<.26&&Number.isFinite(movement?.diveGait)&&(movement.diveStride??1)>0){
   // Re-evaluate the same stride solver, without painting a second character.
   // Preserve the planted foot and let the trailing foot roll off the toe.
   const r=clamp(movement.diveRun??0,0,1),stride=clamp(movement.diveStride??1,0,1)
   const start=movement.diveGait
   const from=(ready?'pistol':'')+(r>.5?'run':'walk')
   const base={...movement,travel:movement.diveTravel??j,run:r,moving:true,stride,gait:start}
   if(p===0)return pose(g,o,j,from,start,expression,base)
   const entry={arms:{},legs:{},speed:r}
   pose(g,o,j,from,start,expression,base,entry)
   entry.plant=entry.legs[-1].ankle[1]>=entry.legs[1].ankle[1]?-1:1
   return divePose(g,R,j,p,expr,ready,0,null,{...movement,entry})
  }
  if(!prone&&movement?.low>0&&p<.105){
   const down=clamp(movement.low,0,1)
   const enter=p/.105
   if(bladeNames.includes(movement.weapon))return pose(g,o,j,'knifeready',0,expression,{...movement,low:down+(1-down)*ease(enter)})
   return pose(g,o,j,ready?'pistolcrouchidle':'crouchidle',0,expression,{...movement,low:down+(1-down)*ease(enter),gait:0,moving:false})
  }
  if(!prone&&(p===0||p===1)&&bladeNames.includes(movement?.weapon))return pose(g,o,j,'knifeready',0,expression,movement)
  if(!prone&&(p===0||p===1))return pose(g,o,j,ready?'pistolhold':'stand',0,expression,movement)
  return divePose(g,R,j,prone?.615:p,expr,ready,prone?Math.sin(p*tau):0,null,movement)
 }
 const lead=movement?.lead===5?1:-1
 const speed=clamp(movement?.run??(run?1:0),0,1)
 // The travel clock retains the planted foot as the local controller eases
 // torso lean, stride amplitude and arm swing in and out of motion.
 const gaitGain=walk?clamp(movement?.stride??1,0,1):0
 const breathing=movement?.breath!=null?1.9*Math.cos(movement.breath*tau):0
 const gait=movement?.gait??(p*(walk&&reloading&&run?2:walk&&fist?1.5:1))
 const e=food?null:gesturePose(mode,p,j,-1),theta=gait*tau,t=Math.cos(theta),sn=Math.sin(theta)
 // Project the actual ground direction independently of the shoulder row.
 const row=movement?.travel??(j+(mode.endsWith('left')?2:mode.endsWith('right')?-2:mode.endsWith('back')?4:0))
 const rad=row*Math.PI/4
 const travelX=Math.sin(rad),travelY=Math.cos(rad)
 const movingKick=kick&&walk
 const chamber=rangeEase(p,.025,.34)-rangeEase(p,.72,.99)
 const extend=rangeEase(p,.27,.49)-rangeEase(p,.53,.78)
 const air=movingKick?Math.sin(Math.PI*clamp((p-.085)/.80,0,1))**2:0

 const thrust=pulse(p,.5,.31),recoil=pulse(p,.25,.2),wind=pulse(p,.24,.22),rise=pulse(p,.41,.29)
 const drop=fall?Math.min(1,p*1.6)**2:0
 const sideway=mode==='strafe',fw=sideway&&!movement?v:mode==='retreat'&&!movement?-u:travelX
 let sway=walk?4*sn*v:0,dip=e?e.dip:walk?1-5*speed+(4+4*speed)*Math.cos(2*theta):idle||ready||low?1.9*Math.cos(theta):0
 let lean=e?e.lean:walk?(.027+.078*speed)*travelX:0,head=e?e.head:0
 if(movement?.stride!=null&&!e&&!fall){
  sway*=gaitGain
  lean*=gaitGain
  dip=dip*gaitGain+breathing*(1-gaitGain)
 }
 if(food){
  const a=food.amount
  const lift=food.drink?-.12: .07
  head=u*lift*a+v*.045*(food.drink?-1:1)*a
  const swallow=food.drink?(rangeEase(p,.34,.45)-rangeEase(p,.45,.55)+rangeEase(p,.55,.61)-rangeEase(p,.61,.70)):0
  head-=(.024*u+.006*v)*swallow
  dip=(food.drink?-1:4)*a+(food.drink?-1.65*swallow:1.3*food.hold*Math.sin(p*49))
  lean=u*lift*.47*a
 }
 if(!strike&&(fist||swing))lean+=u*(.13*thrust-.12*wind)
 if(kick)lean-=u*(.095*chamber+.135*extend)
 if(movingKick){
   // Transfer the weight to the kick. Do not add the sprint's vertical
   // bounce on top of its airborne phase, especially with tall headwear.
   dip=dip*(1-.88*air)-(13+3*speed)*air
   sway-=u*6*extend
 }
 if(depth){
   const root=lowRoot(j,gait,walk,depth,gaitGain,movement?.breath)
   sway=sway*(1-depth)+root.x
   dip=dip*(1-depth)+root.y
   lean+=u*(ready?.29:.395)*depth
   head-=u*(ready?.265:.34)*depth
 }
 if(act){
   lean+=act.lean
   head+=act.head
   dip+=act.dip*(1-.4*depth)*(1-.53*gaitGain)
   if(act.weapon==='pistol'){
     lean-=u*.105*depth*(1-act.shift)
     head+=u*.075*depth*(1-act.shift)
   }
 }
 if(jump){
   sway=sway*(1-jump.blend)+jump.shift
   dip=jump.down+dip*(1-jump.blend)
   head=jump.twist
   lean=lean*(1-jump.blend)+jump.tilt
 }
 if(blade){
   lean+=blade.lean;head+=blade.head;dip+=blade.dip;sway+=blade.shift
 }
 if((mode==='knifeready'||mode==='carry')&&!walk&&depth<=0){
   const b=movement?.breath??p
   dip+=2.3*Math.sin(tau*b)
   head+=.014*Math.sin(tau*b-.23)
   lean+=.008*(u+.23*v)*Math.sin(tau*b+.6)
 }
 if(ready&&mode==='pistolfire')lean-=.08*u*recoil
 if(fall){dip=31*Math.sin(drop*Math.PI);lean=-.21*Math.sin(drop*Math.PI)}
 g.save()
 if(fall){
  g.translate(168+drop*115+Math.sin(Math.PI*drop)*38,474-drop*53);g.rotate(-drop*Math.PI/2);g.scale(1-drop*.36,1-drop*.455);g.translate(-168,-474)
 }
 function doHead(){
   g.save();transform(g,lean,sway,dip)
   g.translate(R.neckX,178);g.rotate(head);g.translate(-R.neckX,-178)
   g.drawImage(R.makeFace(expr),0,0);g.restore()
 }
 if(stand||idle){
   g.drawImage(R.legs,0,0)
   if(o.gloves===handsFor[o.top]){
     g.save();transform(g,0,0,dip);g.drawImage(R.flat,0,0);g.restore();doHead()
     g.restore();return
   }
 }
 function leg(s){
   const q=R.legParts[s===-1?0:1],h=R.tw*.25
   let stride=walk?(s===-1?1:-1)*(s*sn>0?t:Math.asin(t)*2/Math.PI):0, lift=walk?Math.max(0,s*sn):0
   const lateral=walk?Math.abs(Math.sin(rad-a)):0
   // A planted boot travels linearly under the hips. Only the returning foot lifts.
   const span=(45+20*speed)*(1-.30*depth)*(1-.25*lateral)
   if(walk&&movement?.distanceDriven){
     // Shorter ground contact at sprint speed, with an airborne return.
     const cycle=(340+240*speed)*(1-.28*depth)
     const contact=2*span/cycle
     const local=((gait+(s===1?.5:0)-.25+1.5)%1)-.5
     if(Math.abs(local)<=contact*.5){stride=-2*local/contact;lift=0}
     else{
       const r=(local-contact*.5+1)%1/(1-contact)
       stride=-Math.cos(r*Math.PI);lift=Math.sin(r*Math.PI)
     }
   }
   if(walk&&!movement?.distanceDriven){
     const a=Math.abs(stride)
     if(a>.77){const f=(a-.77)/.23;stride=Math.sign(stride)*(.77+.23*f*(1+f-f*f))}
     if(lift<.31){const f=lift/.31;lift*=f*(2-f)}
   }
   stride*=gaitGain
   lift*=gaitGain
   const sideStep=(sideway&&!movement?-u:travelY)
   let hip=[168+s*h*Math.abs(v)+sway,305+dip],dx=fw*stride*span,dz=sideStep*stride*span*.50
   let ankle=[q.footX+dx,439+dz-lift*(22+29*speed)*(1-.33*depth)],bend=lift*(17+19*speed)+Math.max(0,dip)*.67
   if(depth){
     ankle[0]-=s*u*18*depth
     ankle[1]-=s*v*6*depth
   }
   let knee=[(hip[0]+ankle[0])/2+bend*u+(q.knee-(q.ax+q.footX)/2)*.55+s*dip*.34*Math.abs(v),(hip[1]+ankle[1])/2-bend*.2]
   let pitch=(walk?lift*.35:0)*u
   if(depth){
    knee[0]+=depth*(u*12+s*Math.abs(v)*6)
    knee[1]-=depth*(12+9*s+7*lift)
   }
   if(depth){
    const joint=lowJoints(q,s,j,row,gait,walk,depth,sway,dip,gaitGain)
    const blend=walk?rangeEase(depth,0,.82):1
    hip=joint.hip
    for(let axis=0;axis<2;axis++){
      knee[axis]+=(joint.knee[axis]-knee[axis])*blend
      ankle[axis]+=(joint.ankle[axis]-ankle[axis])*blend
    }
    pitch+=(joint.lift*.008*travelX-pitch)*blend
   }
   if(jump){
     ;[knee,ankle,pitch]=jump.legs(q,s,hip,knee,ankle,pitch)
   }
   if(blade&&!walk&&!depth){
     knee[0]+=Math.max(0,blade.dip)*1.22*u
     ankle[0]=q.footX
   }
   if(kick){
    const lerp=(x,y,w)=>x+(y-x)*w
    if(s===lead){
     const h0=hip[1]
     knee=[lerp(knee[0],hip[0]+u*(54+12*extend)+s*5*v,chamber),lerp(knee[1],h0-13-15*extend+v*15,chamber)]
     ankle=[lerp(ankle[0],hip[0]+u*(26+109*extend)+6*s*v,chamber),lerp(ankle[1],h0+44-82*extend+v*(10+23*extend),chamber)]
     pitch=lerp(pitch,u*(.36-.98*extend),chamber)
    }else if(movingKick){
     // The trailing leg tucks under the body during the travelling kick.
     const pull=air
     ankle=[lerp(ankle[0],hip[0]-64*travelX,pull),lerp(ankle[1],hip[1]+80-19*speed-15*travelY,pull)]
     knee=[lerp(knee[0],hip[0]+10*u-4*travelX,pull),lerp(knee[1],hip[1]+58-12*speed,pull)]
     pitch=lerp(pitch,.82*travelX,pull)
    }
   }
   g.save()
   if(capture){capture.legs[s]={hip,knee,ankle,pitch};g.restore();return}
   if((depth>0||jump)&&!kick){
     paintBentLeg(g,q,hip,knee,ankle,pitch,j===2,j>=3,s!==(j===3?1:-1),jump?jump.blend:depth)
     g.restore();return
   }
   const off=s===1&&j===2
   if(off)g.globalAlpha=.99
   bone(g,q.layer,[q.ax,305],[q.knee,372],hip,knee,8,12,j===2?39:33)
   bone(g,q.layer,[q.knee,372],[q.footX,439],knee,ankle,14,7,j===2?39:33)
   g.translate(...ankle);g.rotate(pitch)
   g.drawImage(q.layer,q.footX-71,431,142,51,-71,-8,142,51);g.restore()
 }
 if(!jump&&!blade&&!idle&&!stand&&!walk&&!kick&&dip<4&&!fall&&depth<=0)g.drawImage(R.legs,0,0)
 else if(!idle&&!stand){
   if(depth&&!capture){
    g.save();g.translate(sway,dip);g.beginPath();g.ellipse(168,303,R.tw*.51,23,0,0,6.29);g.clip();g.drawImage(R.legs,0,0);g.restore()
   }
   if(j===3||j===4){leg(-1);leg(1)}else{leg(1);leg(-1)}
   if(!capture){g.save();g.beginPath();g.ellipse(168+sway,296+dip,R.tw*.49,18,0,0,6.29);g.clip();g.drawImage(R.legs,65,281,205,34,65+sway,281+dip,205,34);g.restore()}
 }
 const near=j===3&&!act?.key?1:-1
 function arm(s){
   if(reloading){
     g.save();transform(g,lean,sway,dip)
     reloadHands(g,R,j,p,near,sn*gaitGain,walk,R.neckX,s===near?'near':'far')
     g.restore();return
   }
   let fwd=s===near?-1:1,other=(s!==near)
   const shoulder=[168+s*(R.tw*.5+1)*v,208]
   let wx=168+s*67*v,wy=308,ex=168+s*59*v,ey=260
   let item=null,turn=0,propAngle=0
   if(walk){
     let phase=s*t*gaitGain,amount=35+9*speed
     ex+=phase*amount*fw*.64;wx+=phase*amount*fw
     const pump=Math.hypot(phase,.10)-.10;ey-=pump*5;wy-=pump*(8+17*speed)
     wx+=32*u*speed*gaitGain;wy-=(23*gaitGain+phase*22)*speed;ex-=11*u*speed*gaitGain
     wy+=v*phase*8
   }
   if(e){
     let move=gesturePose(mode,p,j,s);[ex,ey,wx,wy]=move.arm;item=move.prop
     if(item==='bottle')propAngle=-.9*u*Math.sin(p*Math.PI)
   }
   if(depth&&!ready){
     ex+=(168+s*58*v+2*u-ex)*depth;ey+=(252-ey)*depth
     wx+=(168+s*40*v+56*u-wx)*depth;wy+=(253+(s!==(j===3?1:-1)?12:0)-wy)*depth
   }
   if(!strike&&(fist||kick||swing||sling)){
     let push=thrust*(other?.25:1),guard=Math.min(1,rise+thrust)
     if(!other&&(swing||sling))item=sling?'sling':mode==='batswing'?'bat':'pipe'
     ex=ex*(1-guard)+(168+s*46*v+42*u*push)*guard
     ey-=guard*(other?16:40)
     wx+=(168+s*27*v+101*u-wx)*push-wind*55*u
     wy-=guard*(other?65:102)
     if(kick){
       const b=chamber
       ex+=(168+s*52*v+(other?-30:10)*u-ex)*b
       ey+=(252-ey)*b
       wx+=(168+s*38*v+(other?-37:56)*u-wx)*b
       wy+=(other?264-wy:218-wy)*b
     }
     if(swing){propAngle=(-.8*wind+1.65*thrust)*u+v*(thrust-.4);wx-=push*37*u;wy+=20*guard}
     if(sling&&other){wx=168+u*12;wy=220;ex=168+s*64*v-23*u;ey=232}
   }
   if(ready){
     const reload=mode==='pistolreload'?thrust:0,hit=mode==='pistolbash'?thrust:0
     const fire=mode==='pistolfire'?recoil:0
     if(!other)item='pistol'
     ex=168+s*42*v+(other?18:28)*u;ey=246-14*hit
     wx=168+s*8*v+u*(74+29*hit-33*reload-10*fire-(other?15:0))
     wy=219+(other?9:0)+reload*(other?47:24)-fire*7+hit*6+sn*3*gaitGain
     propAngle=(reload*.4-fire*.23)*u
   }
   if(act){
     let job=actionPose(act,s,near,j,shoulder,[ex,ey,wx,wy],sn*gaitGain,walk,depth)
     if(strike)job=weaponStroke(strike,p,j,s,near,job,depth)
     ;[ex,ey,wx,wy]=job.xy;propAngle=job.turn
   }
   if(blade){
     ;[ex,ey,wx,wy]=blade.arm(s,shoulder,depth,[ex,ey,wx,wy])
   }
   if(fall){wx-=drop*35;wy-=drop*37}
   if(jump){
     ;[ex,ey,wx,wy]=jump.arm(s,[ex,ey,wx,wy])
   }
   let mealProp=null
   if(food){
     const {amount,hold,code,tilt,drink}=food
     const grab=s<0,packet=!grab&&code==='chips',weight=hold
     const both=!grab&&['sandwich','hot_dog'].includes(code)
     const hX=R.neckX+(R.lips[0]-R.neckX)*Math.cos(head)-(R.lips[1]-178)*Math.sin(head)
     const hY=178+(R.lips[0]-R.neckX)*Math.sin(head)+(R.lips[1]-178)*Math.cos(head)
     const turn=grab?-(.18*v+tilt*u)*(drink?(.52+.48*rangeEase(p,.33,.54)):1)*amount:-.08*v
     const grip=mealGrip(packet?"chips_bag":code)+(drink?3:4)
     let atX=hX-Math.sin(turn)*grip,atY=hY+Math.cos(turn)*grip
     if(both){atX+=18*v+7*u;atY+=6}
     if(grab||packet||both){
       let readyX=168+(grab?-32:33)*v+58*u,readyY=packet?269:246
       if(grab&&code==='chips'){
         const dipIn=pulse(p,.177,.076)+pulse(p,.518,.094)
         readyX+=(168+23*v+64*u-readyX)*dipIn;readyY-=16*dipIn
       }
       const amt=packet?0:amount
       wx+=(readyX+(atX-readyX)*amt-wx)*weight
       wy+=(readyY+(atY-readyY)*amt-wy)*weight
       const out=s*(59+3*amt)*v
       ex+=(168+out+u*(29+22*amt)-ex)*weight
       ey+=(261-amt*(drink?24:19)+(packet?9:0)-ey)*weight
       if((grab||packet)&&p>.028&&p<.954){
         const show=rangeEase(p,.03,.1)-rangeEase(p,.884,.952)
         mealProp={code:packet?'chips_bag':code,turn,grip,show}
       }
     }else{wx-=v*s*13*weight;wy-=weight*8}
   }
   if(capture){
     const ca=Math.cos(lean),sa=Math.sin(lean)
     const project=(x,y)=>[168+sway+(x-168)*ca-(y-292)*sa,292+dip+(x-168)*sa+(y-292)*ca]
     capture.arms[s]={e:project(ex,ey),w:project(wx,wy),shoulder:project(...shoulder)}
     return
   }
   let elbow=[ex,ey],wrist=[wx,wy]
   g.save();transform(g,lean,sway,dip)
   const sign=s*v>0
   dressedArm(g,R,shoulder,elbow,wrist,sign)
   g.save();g.translate(wx,wy);g.rotate(propAngle)
   if(item==='pistol')recordGripMuzzle(g,j)
   if(item)drawToy(g,item,j,p)
   if(blade&&!other)blade.paint(g)
   g.restore()
   if(act&&!other){
     if(strike==='sling'){
       const draw=rangeEase(p,.08,.46)-rangeEase(p,.50,.59)
       const endX=168-v*s*(16+17*draw)+u*(actionSample(strokes.sling,p)[1]-12-71*draw)
       g.save();g.globalAlpha=rangeEase(p,0,.20)-rangeEase(p,.62,.92);g.strokeStyle='#7e4534';g.lineWidth=2.6
       for(const dx of [-14,14]){g.beginPath();g.moveTo(wx+dx,wy-34);g.lineTo(endX,wy-27+9*draw);g.stroke()}g.restore()
     }
     g.save();g.translate(wx,wy);actionProp(g,act,movement,j,propAngle,p);g.restore()
   }
   if(mealProp){
     const {code,turn,grip,show}=mealProp
     g.save();g.translate(wx,wy);g.rotate(turn);g.globalAlpha*=show
     g.translate(0,-grip);drawMeal(g,code,p,j);g.restore()
   }
   g.translate(wx,wy);if(food)g.scale(.87,.87);g.rotate(jointAngle(elbow,wrist));g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20)
   if(act?.weapon==='knuckles'&&!other)ringGrip(g,1-rangeEase(act.stow,.54,.91))
   g.restore()
 }
 if(capture){
   capture.pelvis=[168+sway,292+dip];capture.roll=lean;capture.head=head
   arm(-1);arm(1);g.restore();return
 }
 const rear=j>=3
 const drawNear=j===3&&act?.key&&(p<.09||p>.87)?1:near
 // Aiming away places both hands in front of the chest, behind the back.
 const hiddenGrip=j===4 || (j===3&&(ready||act?.weapon==='pistol'||food))
 if(j!==0)arm(-drawNear)
 if(hiddenGrip)arm(drawNear)
 g.save();transform(g,lean,sway,dip);g.drawImage(R.torso,0,0);g.restore()
 // Use the depth of the active hand on its arc. The face stays in front
 // during the pass by the temple. The back of the head never hides the windup.
 const beforeHead=rear?!(j===3&&mode==='overthrow'&&p>=.09&&p<.5):mode==='overthrow'&&p>.35&&p<.59&&(j===1||j===2)
 if(beforeHead&&!hiddenGrip)arm(drawNear)
 doHead()
 if(j===0)arm(-near)
 if(!beforeHead&&!hiddenGrip)arm(drawNear)
 g.restore()
}
function animate(c,input,dir,mode,phase,raw=false,expression="auto",movement=null){
 if(mode.endsWith('walkdive')||mode.endsWith('rundive')){
   const cue=diveCue(mode,phase),armed=mode.startsWith('pistol')
   if(cue.approach){
     mode=(armed?'pistol':'')+(cue.run?'run':'walk')
     phase=cue.gait
     movement={moving:true,run:+cue.run,gait:phase,stride:1,distanceDriven:true,...movement}
   }else{
     mode=armed?'pistoldive':'dive';phase=cue.phase
     movement={diveStride:1,diveRun:+cue.run,diveGait:cue.contact,distanceDriven:true,...movement}
   }
 }
 // (the casino's seated clips: seatAnimate, beside the seat motion below)
 if(Object.hasOwn(seatClipSet,mode))return seatAnimate(c,input,dir,mode,phase,raw,expression,movement)
 if(Object.hasOwn(layers,mode)){
   const action=layerAction(mode,clamp(phase,0,1),movement)
   mode=action.mode;phase=action.phase;movement=action.movement
 }
 if(mode.endsWith('dive')&&Number.isInteger(movement?.diveDirection))dir=movement.diveDirection
 const o=clean(input),d=((dir%8)+8)%8,j=d>4?8-d:d
 // Use the same resolved identity, weapon and facing for the complete cycle.
 // A standalone preview of the individual clips. Gameplay can drive them separately.
 if(mode.endsWith('pronecycle')){
   const prefix=mode.startsWith('pistol')?'pistol':'', t=clamp(phase,0,1)*4.4
   if(t<.34){mode=prefix?'pistolhold':'stand';phase=0}
   else if(t<1.04){mode=prefix+'lowdown';phase=(t-.34)/.7}
   else if(t<1.5){mode=prefix+'prone';phase=(t-1.04)/.46}
   else if(t<2.8){
     mode=prefix+'crawl';const f=(t-1.5)/1.3;phase=2*f%1
     movement={...movement,crawlGain:rangeEase(f,0,.14)-rangeEase(f,.86,1)}
   }else if(t<3.37){mode=prefix+'prone';phase=(t-2.8)/.57}
   else if(t<4.11){mode=prefix+'getup';phase=(t-3.37)/.74}
   else {mode=prefix?'pistolhold':'stand';phase=0}
 }
 const isJump=mode.endsWith('jump')
 const width=raw?588:336,height=raw?(isJump?752:588):504
 if(c.width!==width)c.width=width
 if(c.height!==height)c.height=height
 c.wardrobeMuzzle=null
 c.actionSocket=null
 c.seatSocket=null;c.chipSocket=null
 const g=c.getContext('2d')
 if(g.canvas===c){
   if(g.reset)g.reset()
   else {g.resetTransform();g.clearRect(0,0,width,height)}
 }
 const transition=mode.endsWith('lowdown')?phase:mode.endsWith('getup')?1-phase:null
 const wide=transition==null?(mode.endsWith('dive')?rangeEase(phase,.006,.26)-rangeEase(phase,.765,.99):1):rangeEase(transition,.05,.65)
 const zoom=raw?1:movement?.viewScale!=null?movement.viewScale:isJump?.8:(mode==='overthrow'||mode==='toss')?.76:(/(dive|prone|crawl|lowdown|getup)$/.test(mode))?1-.38*wide:mode==='death'?.73:mode.endsWith('kick')?.86:mode==='batswing'||mode==='pipeswing'?.83:1
 const shift=raw?0:mode.endsWith('lowdown')?ease(phase):mode.endsWith('getup')?1-ease(phase):
  mode.endsWith('dive')?rangeEase(phase,.18,.49)-rangeEase(phase,.75,.95):mode.endsWith('prone')||mode.endsWith('crawl')?1:0
 g.translate(c.width/2,raw&&isJump?638:474-57*shift);g.scale((d>4?-1:1)*zoom,zoom);g.translate(-168,-474)
 // Mirror BOTH the travel row and the lateral command on west-facing sprites.
 const relative=mode.endsWith('right')?-2:mode.endsWith('left')||mode==='strafe'?2:mode.endsWith('back')||mode==='retreat'?4:0
 let mv=movement
 if(relative||movement?.travel!=null){
   const travel=movement?.travel??((d+relative+8)%8)
   mv={...movement,travel:d>4?(8-travel)%8:travel}
 }
 if(mv?.diveTravel!=null&&d>4)mv={...mv,diveTravel:(8-mv.diveTravel)%8}
 pose(g,o,j,mode,clamp(phase,0,1),expression,mv)
 return c
}
// Pose interpolation runs on elapsed time. Display samples are spaced at 60 Hz.
const playbackFPS=60
// Match the actual 1.2 second dive. Sample and apply world displacement once.
motions.dive.duration=motions.pistoldive.duration=1.2
function diveTrack(direction,phase,distance=1){
 const row=((Math.round(direction)%8)+8)%8,angle=row*Math.PI/4
 const path=rangeEase(phase,.095,.605)
 const snap=x=>Math.abs(x)<1e-9?0:x
 return {row,path,x:snap(Math.sin(angle)*distance*path),y:snap(Math.cos(angle)*distance*path)}
}
function timing(key){
 if(key==='flow'||key==='armedflow')return {seconds:8,loop:true,period:8,frames:480,fps:60}
 const m=motions[key]
 if(!m)throw RangeError('Unknown animation '+key)
 const seconds=m.frames/playbackFPS
 return {seconds,loop:m.loop,period:seconds+(m.loop?0:.45),frames:m.frames,fps:playbackFPS}
}
function sampleTime(key,seconds){
 const info=timing(key),t=Math.max(0,seconds),phase=Math.min(1,t%info.period/info.seconds)
 if(key==='flow'||key==='armedflow'){
   // Integrate the acceleration curve so a new action never restarts a step.
   const x=t%8,armed=key==='armedflow'
   const ramp=(a,b)=>rangeEase(x,a,b)
   const area=(a,b)=>{const u=clamp((x-a)/(b-a),0,1);return (b-a)*u*u*u*(1-.5*u)+Math.max(0,x-b)}
   const stride=ramp(.35,.69)-ramp(7.02,7.52),run=ramp(1.9,2.33)-ramp(5.48,5.92)
   const gait=(.25+9/8*(area(.35,.69)-area(7.02,7.52))+.5*(area(1.9,2.33)-area(5.48,5.92)))%1
   const movement={gait,stride,run,breath:x*3/8,moving:true,viewScale:.91}
   const actions=armed?[[2.54,'pistolfire'],[3.51,'pistolrunreload'],[5.99,'pistolfire']]:[[2.58,'runpunch'],[4.15,'runkick'],[6.02,'walkpunch']]
   for(const [start,mode] of actions){
     const f=(x-start)/timing(mode).seconds
     if(f>=0&&f<1)return {mode,phase:f,movement}
   }
   return {mode:(armed?'pistol':'')+(run>.5?'run':'walk'),phase:gait,movement}
 }
 // Moving strikes and reloads recover into locomotion instead of pausing the legs.
 const travel=/^(?:pistol)?(walk|run)(punch|kick|reload)$/.exec(key)
 if(travel){
   const run=travel[1]==='run',gait=t*(run?13:9)/8%1
   const movement={gait,moving:true,stride:1,run:+run,viewScale:key.endsWith('kick')?.86:1}
   if(phase>=1)return {mode:(key.startsWith('pistol')?'pistol':'')+travel[1],phase:gait,movement}
   return {mode:key,phase,movement}
 }
 return {mode:key,phase,movement:null}
}
function playAt(canvas,look,dir,key,seconds,raw=false,expression='auto'){
 const f=sampleTime(key,seconds)
 return animate(canvas,look,dir,f.mode,f.phase,raw,expression,f.movement)
}
// One clock per actor. Keep the locomotion phase independent of the new
// action's timer when switching between compatible clips.
function createPlayback(){
 let prev=null,blend=null,launch=null
 function stride(){
   if(!prev||prev.walk<=0)return null
   return {diveGait:prev.gait,diveRun:prev.speed,diveStride:prev.walk,diveTravel:(prev.dir+prev.travel+8)%8,breath:prev.breath}
 }
 const params=k=>{
  if(k==='idle'||k==='pistolhold')return {speed:0,walk:0,travel:0,scale:1}
  if(!/^(?:pistol)?(?:walk|run)(?:left|right|back|punch|kick|reload)?$/.test(k)&&k!=='strafe'&&k!=='retreat')return null
  return {speed:+k.includes('run'),walk:1,travel:k.endsWith('left')||k==='strafe'?2:k.endsWith('right')?-2:k.endsWith('back')||k==='retreat'?4:0,scale:k.endsWith('kick')?.86:1}
 }
 function draw(c,look,d,key,t,raw=false,expression='auto'){
   const target=params(key),f=sampleTime(key,t),armed=key.startsWith('pistol')
   if(key==='dive'||key==='pistoldive'){
     if(prev&&prev.armed===armed)launch=stride()
     if(t>=timing(key).period)launch=null
     prev=blend=null
     return animate(c,look,d,key,f.phase,raw,expression,launch)
   }
   launch=null
   if(!target){prev=blend=null;return animate(c,look,d,f.mode,f.phase,raw,expression,f.movement)}
   if(!prev||prev.armed!==armed||(key===prev.key&&t<prev.time)){
     prev={key,time:t,armed,gait:t*(9+4*target.speed)/8%1,breath:t*3/8%1,...target};blend=null
   }
   const change=prev.key!==key,dt=change?0:t-prev.time
   if(change)blend={...prev,at:t,delta:((target.travel-prev.travel+12)%8)-4}
   const level=blend?rangeEase(t-blend.at,0,.18):1
   const val=k=>blend?blend[k]+(target[k]-blend[k])*level:target[k]
   const speed=val('speed'),walk=val('walk'),scale=val('scale')
   const travel=blend?blend.travel+blend.delta*level:target.travel
   const gait=(prev.gait+dt*((9+4*speed)*walk+(9+4*prev.speed)*prev.walk)/16)%1
   const breath=(prev.breath+dt*3/8)%1
   prev={key,time:t,dir:d,armed,gait,breath,speed,walk,travel,scale}
   if(level===1)blend=null
   const moving=walk>0||target.walk>0
   const mode=!target.walk&&moving?(armed?'pistolwalk':'walk'):f.mode
   const mv={moving,stride:walk,run:speed,travel:(d+travel+8)%8,viewScale:scale,gait,breath}
   return animate(c,look,d,mode,moving?f.phase:breath,raw,expression,mv)
 }
 return {draw,stride,reset(){prev=blend=launch=null}}
}

// Keep gameplay normalized phases separate from display samples. The shot clock,
// world displacement and hit windows continue to be owned by the controller.
const layers={
 pistolwalkfire:['walk','fire'], pistolrunfire:['run','fire'],
 pistolcrouchfire:['crouch','fire'],pistolcrouchreload:['crouch','reload'],
 pistolpronefire:['prone','fire'],pistolpronereload:['prone','reload'],
 pistolcrawlfire:['crawl','fire'],pistolcrawlreload:['crawl','reload']
}
for(const [key,[stance,action]] of Object.entries(layers)){
 const label={walk:'Walk',run:'Run',crouch:'Crouch',prone:'Prone',crawl:'Crawl'}[stance]
 clip(key,label+' and '+action,action==='fire'?34:60,60)
}
function layerAction(key,p,mv){
 const [stance,action]=layers[key],low=stance==='crouch'
 const horizontal=stance==='prone'||stance==='crawl',moving=stance==='walk'||stance==='run'
 const dt=(motions[key].frames/60)*p
 if(horizontal){
  const gait=mv?.gait??dt/(stance==='crawl'?18/22:2)
  return {mode:'pistol'+stance,phase:gait%1,movement:{...mv,[action]:p}}
 }
 const run=stance==='run'
 return {mode:'pistol'+action,phase:p,movement:{moving,low:low?1:0,run:+run,stride:+moving,breath:dt*3/8,gait:dt*(run?13:9)/8,...mv}}
}
// ---- Seated at a casino table: the casino motion pack (OpenDistrict casino motion, frames/motion/actor.js) ----
// Eight clips, 60 Hz: sit_down, seated_idle (loops), stand_up, place_bet, tap_table, wave_flat, small_cheer, slump
// (ends lowered). seatTrack() is the pack's own pose(): for a clip and a normalised time, the turn (in 45 degree
// steps), the hip's distance from the seat and its height, the trunk's bend, nod, roll, breath and shrug, and both
// wrists, in the pack's units (pixels of its 672 x 1008 frame: X the actor's left, F toward the felt, Z up from the
// floor under the seat). seatPose() puts that on this rig, in every outfit: hips and feet at half the pack's scale
// (the pack's chair art drawn at half its size then has its gold seat marker on c.seatSocket), the knees solved for
// this rig's thigh and shin, the trunk and head from the rig's own torso and face at the pack's bend, and the elbows
// and wrists placed from the shoulders. The pack's five cameras are the rig's five drawn angles (front, three-quarter,
// side, back three-quarter, back), its camera height too (the floor foreshortened to .24); the far side mirrors, as
// every motion here. The frame's feet point (width / 2, 474) is the floor under the middle of the seat.
const seatClips=['sit_down','seated_idle','stand_up','place_bet','tap_table','wave_flat','small_cheer','slump']
const seatClipSet=Object.fromEntries(seatClips.map(k=>[k,1]))
seatClips.forEach((k,i)=>clip(k,'Casino · '+['Sit down','Seated idle','Stand up','Place a bet','Tap the table','Wave flat','Small cheer','Disappointed slump'][i],[114,168,84,108,66,78,90,114][i],60,i===1))
// half the pack's scale; the seat contact's height on that scale; the rig's hip height seated and standing; the floor's
// foreshortening; the share of the pack's shoulder-to-hand offsets kept (across, forward, up: this rig's trunk is longer)
const SEAT={k:.5,contact:85,sit:104,stand:169,depth:.24,arm:[.55,.56,.64]}
function seatKeys(keys,t){
 const mix=(a,b,f)=>a+(b-a)*f,sm=f=>(f=clamp(f,0,1),f*f*(3-2*f))
 let i=1;while(i<keys.length-1&&t>keys[i][0])i++
 const l=keys[Math.max(i-2,0)],a=keys[i-1],b=keys[i],r=keys[Math.min(i+1,keys.length-1)],d=b[0]-a[0],q=clamp((t-a[0])/d,0,1)
 function slope(p,a,b,n){if(p===a||b===a)return 0;const x=(a[n]-p[n])/(a[0]-p[0]),y=(b[n]-a[n])/(b[0]-a[0]);return x*y>0?2*x*y/(x+y):0}
 return a.slice(1).map((v,n)=>mix(v,b[n+1],sm(q))+d*q*(1-q)*((1-q)*slope(l,a,b,n+1)-q*slope(a,b,r,n+1)))
}
function seatTrack(action,phase){
 const {sin,cos,PI}=Math,ramp=(t,a,b)=>ease((t-a)/(b-a))
 let t=clamp(phase,0,1),angle=0,hip=0,h=205,bend=.075,nod=.02,roll=0,breath=0,shrug=0,grip=0,expr='neutral',tap=0
 let L=[70,85,263],R=[-70,85,263],push=0,reach=0,palm=0
 if(action===0||action===2){
  if(action===0)[angle,hip,h,bend,nod,push]=seatKeys([[0,4,146,351,0,.055,0],[.2,2,146,347,.04,.045,.05],[.4,0,146,351,0,0,0],[.6,0,102,308,.32,.18,.55],[.8,0,34,236,.40,.23,1],[.923,0,0,205,.19,.11,.8],[1,0,0,205,.075,.02,0]],t)
  else [hip,h,bend,nod,push]=seatKeys([[0,0,205,.075,.02,0],[.2,7,205,.31,.19,.83],[.4,43,231,.49,.28,1],[.6,109,292,.34,.12,.8],[.8,144,346,.055,-.02,.19],[1,146,351,0,0,0]],t)
  const high=clamp((h-205)/146,0,1)
  const hand=seatKeys([[0,70,85,263],[.3,81,120,257],[.65,101,166,276],[1,114,160,303]],high)
  hand[1]+=push*18;hand[2]-=push*10;hand[0]-=push*7
  L=hand.slice();R=[-hand[0],hand[1],hand[2]]
  const step=sin(PI*angle/4)
  L[1]+=32*step;R[1]-=43*step;roll=-.035*step
  palm=high
 }
 if(action===1){
  const u=t*2*PI;breath=3.2*sin(u);bend+=.012*sin(u);nod+=.037*sin(u);roll=.035*sin(u)*(1-cos(u));shrug=-1.7*sin(u)
  if(t>.706&&t<.758)expr='blink'
 }
 if(action===3){
  [bend,nod,...R]=seatKeys([[0,.075,.02,-70,85,263],[.25,.19,.15,-82,143,344],[.44,.34,.19,-71,249,332],[.5,.37,.19,-62,266,317],[.59,.37,.18,-62,266,317],[.75,.23,.12,-98,172,356],[1,.075,.02,-70,85,263]],t)
  reach=ramp(t,.02,.43)-ramp(t,.6,.96)
  grip=ramp(t,0,.13)-ramp(t,.48,.6)
 }
 if(action===4){
  [bend,nod,...R]=seatKeys([[0,.075,.02,-70,85,263],[1/3,.225,.12,-93,196,359],[.57,.26,.17,-88,216,338],[2/3,.27,.18,-85,222,320],[.79,.22,.15,-90,199,348],[1,.075,.02,-70,85,263]],t)
  tap=ramp(t,.23,.6)-ramp(t,.7,.97);reach=ramp(t,0,.31)-ramp(t,.77,1)
 }
 if(action===5){
  [bend,nod,...R]=seatKeys([[0,.075,.02,-70,85,263],[.22,.175,.059,-132,170,337],[1/3,.21,.05,-141,201,346],[.5,.21,.037,-65,222,346],[2/3,.20,.042,32,218,346],[.82,.145,.065,-61,155,327],[1,.075,.02,-70,85,263]],t)
  reach=ramp(t,.02,.25)-ramp(t,.72,.98)
 }
 if(action===6){
  let x,f,z
  ;[bend,nod,shrug,x,f,z]=seatKeys([[0,.075,.02,0,70,85,263],[.13,.16,.135,6,90,92,289],[1/3,-.085,-.125,16,152,109,420],[.48,-.05,-.085,11,142,104,380],[2/3,-.11,-.155,15,155,101,440],[.8,-.04,-.09,4,134,113,360],[1,.075,.02,0,70,85,263]],t)
  const b=ramp(t,.06,.26)-ramp(t,.76,.99);L=[x,f,z];R=[-x,f+13*b,z-15*b];grip=b;roll=b*.047
  if(b>.5)expr='happy'
 }
 if(action===7){
  let x,f,z
  ;[bend,nod,shrug,x,f,z]=seatKeys([[0,.075,.02,0,70,85,263],[.14,.022,-.022,5,73,86,264],[1/3,.205,.255,-7,83,107,263],[2/3,.48,.79,-16,85,150,242],[.85,.466,.748,-15,85,152,240],[1,.42,.70,-13,84,148,245]],t)
  L=[x,f,z];R=[-x,f,z];palm=ramp(t,.31,.67)*.64;roll=-.09*ramp(t,.2,.75)
  if(t>.2)expr='sad'
 }
 return {hip,h,angle,bend,nod,roll,shrug,L,R,breath,palm,reach,grip,expr,tap,action,t}
}
// j: the camera (0 front .. 4 back, already unmirrored by the caller). Returns the seat contact and the carried chip
// stack's place (place_bet, until it is let go), in this frame's untransformed pixels.
function seatPose(g,o,j,action,t,expression){
 const {sin,cos,PI,abs,max,hypot,atan2,sqrt}=Math
 const P=seatTrack(action,t)
 // The body faces the camera's row plus the turn. A row past the back draws mirrored: the same scene seen from the
 // other side (camera, turn and the actor's sides all mirrored), so the hand that bets stays the right one.
 let cam=j*PI/4,A=P.angle,flip=false
 const row=((Math.round(j+A)%8)+8)%8
 if(row>4){flip=true;cam=-cam;A=-A}
 const jb=flip?8-row:row,R=skeleton(o,jb),hs=flip?-1:1
 g.save()
 if(flip){g.translate(168,0);g.scale(-1,1);g.translate(-168,0)}
 const D=SEAT.depth,th=cam+A*PI/4,cu=sin(th),cv=cos(th),ca=sin(cam),cb=cos(cam),vb=cos(jb*PI/4)
 const scr=(X,F,Z)=>[168+X*cb+F*ca,474+D*(F*cb-X*ca)-Z]            // the floor under the seat at (168, 474)
 const dsc=(x,f,z)=>[x*cv+f*cu,D*(f*cv-x*cu)-z]                     // a step in the body's own frame
 const add=(a,b)=>[a[0]+b[0],a[1]+b[1]]
 const k=SEAT.k,H=SEAT.sit+(P.h-205)*(SEAT.stand-SEAT.sit)/146,hipF=P.hip*k
 const pivot=scr(0,hipF,H)
 // the trunk: the rig's torso turned about the hips at the pack's bend, shortened as it leans toward the camera
 const sb=sin(P.bend),cbn=cos(P.bend),sx=sb*cu,sy=D*sb*cv-cbn
 const roll=atan2(sx,-sy),axial=hypot(sx,sy)*(1+(P.breath*.5+P.shrug*.27)/97)
 const tor=(x,y)=>{const dx=x-168,dy=(y-305)*axial;return [pivot[0]+dx*cos(roll)-dy*sin(roll),pivot[1]+dx*sin(roll)+dy*cos(roll)]}
 // the legs: thigh and shin solved in the body's own upright plane, the feet planted (the pack keeps both shoes down)
 const ankleF=(146-P.hip)*k,dz=H-35,dd=max(1,hypot(ankleF,dz)),q=dd/2,y=sqrt(max(0,67*67-q*q))
 const kneeF=(ankleF*q+dz*y)/dd,kneeZ=H+(-dz*q+ankleF*y)/dd
 const high=clamp((P.h-205)/146,0,1)
 function leg(s){
  const qq=R.legParts[s<0?0:1],side=X=>[0,-D*X*cu]
  const hip=add(add(pivot,[qq.ax-168,0]),side(s*20))
  const knee=add(add(add(pivot,dsc(0,kneeF,kneeZ-H)),[(qq.knee-168)*(1.05+.08*sin(PI*high)),0]),side(s*23))
  const ankle=add(add(add(pivot,dsc(0,ankleF,35-H)),[qq.footX-168,0]),side(s*24))
  paintBentLeg(g,qq,hip,knee,ankle,0,jb===2,jb>=3,s!==(jb===3?1:-1),1-high)
 }
 const near=jb===3?1:-1
 let chip=null
 function arm(s){
  // the pack's own side for this side of the (possibly mirrored) drawing, and its shoulder, elbow and wrist
  const ps=s*hs,w=o.body?.91:1,hand=(ps===1?P.L:P.R).slice(),armReach=ps===1?0:P.reach
  const Sp=[ps*77*w,P.hip+sin(P.bend)*156,P.h+cos(P.bend)*156+P.breath+P.shrug]
  const Ep=[ps*(97*w+12*P.grip+14*(1-high)-18*armReach),
   (P.hip-8+19*sin(P.bend))+((P.hip+hand[1])*.46-(P.hip-8+19*sin(P.bend)))*armReach+37*P.grip,
   (P.h+57+4*high+P.shrug+P.breath*.5)+((hand[2]-10)-(P.h+57+4*high+P.shrug+P.breath*.5))*armReach+49*P.grip]
  const M=SEAT.arm,rel=p=>dsc(hs*(p[0]-Sp[0])*M[0],(p[1]-Sp[1])*M[1],(p[2]-Sp[2])*M[2])
  const shoulder=tor(168+s*(R.tw*.5+1)*vb,208)
  shoulder[1]-=(P.shrug+P.breath)*.5
  const elbow=add(shoulder,rel(Ep)),wrist=add(shoulder,rel(hand))
  if(action===6){elbow[0]+=s*cv*9.5*P.grip;elbow[1]-=4.5*P.grip}
  const sign=s*vb>0
  dressedArm(g,R,shoulder,elbow,wrist,sign)
  g.save();g.translate(...wrist);g.rotate(jointAngle(elbow,wrist));g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20);g.restore()
  // (place_bet: the stack rides under the betting hand until it is let go, as the pack's chips overlay)
  if(action===3&&ps===-1&&t<.5){chip=[wrist[0]+16*cu,wrist[1]+13+3.8*cv,flip]}
 }
 if(jb===3||jb===4){leg(-1);leg(1)}else{leg(1);leg(-1)}
 if(jb!==0)arm(-near)
 if(jb===4)arm(near)
 // the seat of the trousers, then the shirt over it
 g.save();g.translate(pivot[0]-168,pivot[1]-305);g.beginPath();g.ellipse(168,297,R.tw*.49,19,0,0,6.29);g.clip()
 g.drawImage(R.legs,65,279,205,36,65,279,205,36);g.restore()
 g.save();g.translate(...pivot);g.rotate(roll);g.scale(1,axial);g.translate(-168,-305);g.drawImage(R.torso,0,0);g.restore()
 // the head at the neck: the pack's nod and roll; a nod toward the camera dips and foreshortens it
 const expr=expression!=='auto'&&expressions.includes(expression)?expression:P.expr
 const neck=tor(R.neckX,178)
 neck[1]-=(P.breath+P.shrug*.55)*.5-cv*max(0,P.nod)*20
 g.save();g.translate(...neck);g.rotate(roll+P.nod*cu+P.roll*cv);g.scale(1,1-.2*abs(cv)*max(0,P.nod))
 g.translate(-R.neckX,-178);g.drawImage(R.makeFace(expr),0,0);g.restore()
 if(jb===0)arm(-near)
 if(jb!==4)arm(near)
 g.restore()
 if(chip&&chip[2])chip[0]=336-chip[0]
 return {seat:[168,474-SEAT.contact],chip:chip&&[chip[0],chip[1]],row:flip?8-jb:jb}
}
function seatAnimate(c,input,dir,mode,phase,raw=false,expression='auto',movement=null){
 const o=clean(input),d=((dir%8)+8)%8,j=d>4?8-d:d,mirror=d>4
 const width=raw?588:336,height=raw?588:504
 if(c.width!==width)c.width=width
 if(c.height!==height)c.height=height
 c.wardrobeMuzzle=null;c.actionSocket=null;c.seatSocket=null;c.chipSocket=null
 const g=c.getContext('2d')
 if(g.canvas===c){if(g.reset)g.reset();else{g.resetTransform();g.clearRect(0,0,width,height)}}
 const zoom=movement?.viewScale!=null?movement.viewScale:1
 const T=(x,y)=>[width/2+(mirror?-1:1)*zoom*(x-168),474+zoom*(y-474)]
 g.save();g.translate(width/2,474);g.scale((mirror?-1:1)*zoom,zoom);g.translate(-168,-474)
 const out=seatPose(g,o,j,seatClips.indexOf(mode),clamp(mode==='seated_idle'?phase-Math.floor(phase):phase,0,1),expression)
 g.restore()
 // where the seat contact (the chair's gold marker) and the carried chips are, in this frame's own pixels
 c.seatSocket=T(...out.seat)
 if(out.chip)c.chipSocket=T(...out.chip)
 return c
}
// All new player clips go through the same registration and rate checks.
for(const pre of ['', 'pistol']){
 const suffix=pre?' with pistol':''
 clip(pre+'walkdive','Walk into dolphin dive'+suffix,126,60)
 clip(pre+'rundive','Run into dolphin dive'+suffix,117,60)
}
function diveCue(key,phase){
 const run=key.endsWith('rundive'),moving=run||key.endsWith('walkdive')
 const lead=moving?(run?45:54):0,total=lead+72
 const time=clamp(phase,0,1)*total
 // Contact just ahead of the hips. The preview chooses opposite plant
 // feet to illustrate that either leg can carry the transition.
 const contact=run?.695:.193
 const gait=contact+(time-lead)*(run?13:9)/480
 return {moving,run,lead,frames:total,gait:((gait%1)+1)%1,contact,
   approach:time<lead-1e-8,phase:clamp((time-lead)/72,0,1)}
}
function assertMotionRates(){
 for(const [key,m] of Object.entries(motions)){
   if(m.fps!==60||timing(key).fps!==60||m.frames!==timing(key).frames||
      !Number.isInteger(m.frames)||m.frames<2||m.directions.length!==8||
      m.directions.some((v,i)=>v!==order[i]))throw Error('Expected 8 directions at 60 FPS for '+key)
 }
 return true
}

const directions=Object.freeze([...order])
for(const m of Object.values(motions)){
 const seconds=m.duration??m.frames/m.fps
 // The number of samples per clip is integral. Never advance an authored
 // 8-frame stride by 60 source frames per second.
 const frames=Math.max(2,Math.round(seconds*playbackFPS))
 if(m.impact!=null){
   m.impactPhase=m.impact/(m.frames-1)
   m.impact=Math.round(m.impactPhase*(frames-1))
 }
 const jump=m.height===376
 // A compatibility sheet keeps all samples on eight rows. Limit GPU size
 // even on long sequences. Full detail is always available via motionPage.
 const size=Math.min(294,Math.floor(8192/frames),Math.floor(Math.sqrt(12000000/(8*frames*(jump?376/294:1)))))
 const height=jump?Math.round(size*376/294):size
 Object.assign(m,{directions,frames,fps:playbackFPS,duration:seconds,width:size,height,
    anchorX:size*.5,anchorY:height*(jump?319/376:237/294)})
}
// Enforce the rate at registration time too, so the next character or
// animation inherits the same playback policy.
assertMotionRates()
for(const m of Object.values(motions))Object.freeze(m)
Object.freeze(motions)
function renderFrame(out,look,dir,key,index,raw=true,expression='auto'){
 const m=timing(key)
 if(!Number.isInteger(index)||index<0||index>=m.frames)throw RangeError('Frame outside '+key)
 if(!Number.isInteger(dir)||dir<0||dir>7)throw RangeError('Use a direction from 0 through 7')
 // Cycles never duplicate their first pose at the seam. A one-shot includes
 // its landing/recovery, even when the host uses a shorter event clock.
 const cue=key.endsWith('dive')?diveCue(key,0):null
 const t=cue?.moving?(index<cue.lead?index/60:cue.lead/60+(index-cue.lead)*1.2/71):(index/(m.loop?m.frames:m.frames-1))*m.seconds
 return playAt(out,look,dir,key,t,raw,expression)
}
function pageLayout(key){
 const m=timing(key),jump=key.endsWith('jump'),columns=12
 return {key,fps:playbackFPS,frames:m.frames,loop:m.loop,directions,columns,
    width:294,height:jump?376:294,anchorX:147,anchorY:jump?319:237,
    pages:Math.ceil(m.frames/columns)}
}
function atlas(input,key,start,count,w,h,expression){
 const c=create(count*w,8*h),g=c.getContext('2d'),tmp=canvas()
 g.imageSmoothingQuality='high'
 for(let j=0;j<8;j++)for(let i=0;i<count;i++){
  renderFrame(tmp,input,j,key,start+i,true,expression)
  g.drawImage(tmp,w*i,h*j,w,h)
 }
 return c
}
function motionPage(input,key,page=0,expression='auto'){
 const m=pageLayout(key)
 if(!Number.isInteger(page)||page<0||page>=m.pages)throw RangeError('Invalid animation page')
 const start=m.columns*page
 return atlas(input,key,start,Math.min(m.columns,m.frames-start),m.width,m.height,expression)
}
function motionSheet(input,key,expression='auto'){
 const m=motions[key]
 if(!m)throw RangeError('Unknown motion '+key)
 return atlas(input,key,0,m.frames,m.width,m.height,expression)
}

function draw(c,o,d=0,expression='auto'){return animate(c,o,d,'stand',0,false,expression)}
function portrait(look,expression='neutral',d=0){
 const j=d>4?8-d:d
 const c=create(180,180),g=c.getContext('2d')
 if(d>4){g.translate(180,0);g.scale(-1,1)}
 if(look.beard>=8){g.translate(90,0);g.scale(.84,.84);g.translate(-90,0)}
 g.drawImage(skeleton(clean(look),j).makeFace(expression==='auto'?'neutral':expression),-78,0)
 return c
}

// Equipment here is an appearance choice. The host inventory owns entitlement.
const roles=['Police','Paramedic','Firefighter','Ring fighter']
function uniform(body,index){
 const i=typeof index==='string'?roles.indexOf(index):index
 if(!Number.isInteger(i)||i<0||i>=4)throw RangeError('Unknown uniform')
 return clean({...basics(body),head:[1,2,4,1][i],top:9+i,legs:9+i,hat:6+i,shoes:[5,7,8,6][i],
    gloveColor:[1,13,2,7][i],gloves:[2,1,3,2][i],bag:i===1?6:0,shoeColor:[1,2,1,7][i],taser:i===0?1:0,cuffs:i===0?1:0,skin:0})
}
function drawKit(g,kind){
 g.save();g.lineJoin='round';g.lineCap='round'
 const rect=(x,y,w,h,r,c)=>{
  g.beginPath();g.moveTo(x+r,y);g.arcTo(x+w,y,x+w,y+h,r);g.arcTo(x+w,y+h,x,y+h,r);g.arcTo(x,y+h,x,y,r);g.arcTo(x,y,x+w,y,r);g.closePath()
  g.fillStyle=c;g.fill()
 }
 if(kind==='taser'){
  rect(-10,-14,20,29,4,'#121a25');rect(-8,-13,16,25,3,'#465365')
  rect(-6.5,-15,13,25,3,'#f5b325');rect(-6,-14,12,2,1,'#ffe47d')
  rect(-10,4,20,7,2,'#283242');rect(-9,5,18,1,1,'#65747f')
  g.fillStyle='#2a2e38';g.beginPath();for(let [x,y] of [[0,-11],[-4,-4],[-1,-4],[-3,3],[4,-6],[1,-6],[4,-11]])g.lineTo(x,y);g.closePath();g.fill()
 }else{
  g.strokeStyle='#22303a';g.lineWidth=4;g.beginPath();g.moveTo(-4,-7);g.lineTo(4,6);g.stroke()
  g.strokeStyle='#e8eef2';g.lineWidth=1.6;g.stroke()
  for(const [x,y] of [[-5,-6],[5,5]]){
    for(let [w,s] of [[5,'#182536'],[3.4,'#a6bdca'],[1.5,'#f2fcff']]){
       g.strokeStyle=s;g.lineWidth=w;g.beginPath();g.ellipse(x,y,6,7,-.44,0,6.29);g.stroke()
    }
    rect(x-3,y+3,6,5,1,'#8199ae');rect(x-.7,y+4,1.5,2,.6,'#22303e')
  }
 }
 g.restore()
}
function belt(g,o,j,tw){
 if(!o.taser&&!o.cuffs)return
 g.save();g.translate(168,283);g.scale(tw/88,1)
 g.fillStyle='#172434';g.fillRect(-44,-4,88,11)
 g.fillStyle='#364153';g.fillRect(-43,-2,86,2)
 if(j<2){g.fillStyle='#a8afae';g.fillRect(j===0?-7:16,-2,14,7)}
 for(const [slot,coord] of [['taser',[-26,-9,4,28,null]],['cuffs',[26,36,null,-32,-25]]]){
   if(!o[slot]||coord[j]===null)continue
   g.save();g.translate(coord[j],4);g.rotate(slot==='taser'?-.09:-.15)
   g.scale(.88,.88);drawKit(g,slot);g.restore()
 }
 g.restore()
}

const catalog=[
 {
  "id": "top-0-original",
  "slot": "top",
  "name": "Original",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-0-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-0-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-0-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-0-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-0-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-0-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-0-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Varsity / Bomber",
  "values": {
   "top": 0,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-0-original",
  "slot": "legs",
  "name": "Original",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-0-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-0-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-0-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-0-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-0-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-0-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-0-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Cargos / Cuffed jeans",
  "values": {
   "legs": 0,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-1-original",
  "slot": "bag",
  "name": "Original",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 0
  }
 },
 {
  "id": "bag-1-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 1
  }
 },
 {
  "id": "bag-1-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 6
  }
 },
 {
  "id": "bag-1-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 18
  }
 },
 {
  "id": "bag-1-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 9
  }
 },
 {
  "id": "bag-1-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 11
  }
 },
 {
  "id": "bag-1-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 13
  }
 },
 {
  "id": "bag-1-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Daypack",
  "values": {
   "bag": 1,
   "bagColor": 15
  }
 },
 {
  "id": "head-1-original",
  "slot": "head",
  "name": "Original",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 0
  }
 },
 {
  "id": "head-1-raven",
  "slot": "head",
  "name": "Raven",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 1
  }
 },
 {
  "id": "head-1-espresso",
  "slot": "head",
  "name": "Espresso",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 2
  }
 },
 {
  "id": "head-1-copper",
  "slot": "head",
  "name": "Copper",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 4
  }
 },
 {
  "id": "head-1-golden",
  "slot": "head",
  "name": "Golden",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 7
  }
 },
 {
  "id": "head-1-silver",
  "slot": "head",
  "name": "Silver",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 9
  }
 },
 {
  "id": "head-1-orchid",
  "slot": "head",
  "name": "Orchid",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 11
  }
 },
 {
  "id": "head-1-lagoon",
  "slot": "head",
  "name": "Lagoon",
  "style": "Quiff / Bun",
  "values": {
   "head": 1,
   "hairColor": 12
  }
 },
 {
  "id": "top-1-original",
  "slot": "top",
  "name": "Original",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-1-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-1-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-1-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-1-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-1-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-1-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-1-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Stripe tee",
  "values": {
   "top": 1,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-1-original",
  "slot": "legs",
  "name": "Original",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-1-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-1-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-1-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-1-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-1-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-1-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-1-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Cargo shorts",
  "values": {
   "legs": 1,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-2-original",
  "slot": "bag",
  "name": "Original",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 0
  }
 },
 {
  "id": "bag-2-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 1
  }
 },
 {
  "id": "bag-2-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 6
  }
 },
 {
  "id": "bag-2-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 18
  }
 },
 {
  "id": "bag-2-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 9
  }
 },
 {
  "id": "bag-2-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 11
  }
 },
 {
  "id": "bag-2-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 13
  }
 },
 {
  "id": "bag-2-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Expedition pack",
  "values": {
   "bag": 2,
   "bagColor": 15
  }
 },
 {
  "id": "head-2-original",
  "slot": "head",
  "name": "Original",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 0
  }
 },
 {
  "id": "head-2-raven",
  "slot": "head",
  "name": "Raven",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 1
  }
 },
 {
  "id": "head-2-espresso",
  "slot": "head",
  "name": "Espresso",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 2
  }
 },
 {
  "id": "head-2-copper",
  "slot": "head",
  "name": "Copper",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 4
  }
 },
 {
  "id": "head-2-golden",
  "slot": "head",
  "name": "Golden",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 7
  }
 },
 {
  "id": "head-2-silver",
  "slot": "head",
  "name": "Silver",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 9
  }
 },
 {
  "id": "head-2-orchid",
  "slot": "head",
  "name": "Orchid",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 11
  }
 },
 {
  "id": "head-2-lagoon",
  "slot": "head",
  "name": "Lagoon",
  "style": "Curls / Ponytail",
  "values": {
   "head": 2,
   "hairColor": 12
  }
 },
 {
  "id": "top-2-original",
  "slot": "top",
  "name": "Original",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-2-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-2-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-2-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-2-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-2-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-2-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-2-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Hoodie",
  "values": {
   "top": 2,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-2-original",
  "slot": "legs",
  "name": "Original",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-2-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-2-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-2-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-2-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-2-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-2-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-2-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Track pants",
  "values": {
   "legs": 2,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-3-original",
  "slot": "bag",
  "name": "Original",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 0
  }
 },
 {
  "id": "bag-3-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 1
  }
 },
 {
  "id": "bag-3-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 6
  }
 },
 {
  "id": "bag-3-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 18
  }
 },
 {
  "id": "bag-3-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 9
  }
 },
 {
  "id": "bag-3-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 11
  }
 },
 {
  "id": "bag-3-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 13
  }
 },
 {
  "id": "bag-3-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Crossbody",
  "values": {
   "bag": 3,
   "bagColor": 15
  }
 },
 {
  "id": "top-3-original",
  "slot": "top",
  "name": "Original",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-3-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-3-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-3-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-3-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-3-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-3-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-3-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Flannel",
  "values": {
   "top": 3,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-3-original",
  "slot": "legs",
  "name": "Original",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-3-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-3-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-3-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-3-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-3-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-3-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-3-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Denim and boots",
  "values": {
   "legs": 3,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-4-original",
  "slot": "bag",
  "name": "Original",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 0
  }
 },
 {
  "id": "bag-4-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 1
  }
 },
 {
  "id": "bag-4-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 6
  }
 },
 {
  "id": "bag-4-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 18
  }
 },
 {
  "id": "bag-4-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 9
  }
 },
 {
  "id": "bag-4-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 11
  }
 },
 {
  "id": "bag-4-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 13
  }
 },
 {
  "id": "bag-4-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Sling",
  "values": {
   "bag": 4,
   "bagColor": 15
  }
 },
 {
  "id": "head-4-original",
  "slot": "head",
  "name": "Original",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 0
  }
 },
 {
  "id": "head-4-raven",
  "slot": "head",
  "name": "Raven",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 1
  }
 },
 {
  "id": "head-4-espresso",
  "slot": "head",
  "name": "Espresso",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 2
  }
 },
 {
  "id": "head-4-copper",
  "slot": "head",
  "name": "Copper",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 4
  }
 },
 {
  "id": "head-4-golden",
  "slot": "head",
  "name": "Golden",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 7
  }
 },
 {
  "id": "head-4-silver",
  "slot": "head",
  "name": "Silver",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 9
  }
 },
 {
  "id": "head-4-orchid",
  "slot": "head",
  "name": "Orchid",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 11
  }
 },
 {
  "id": "head-4-lagoon",
  "slot": "head",
  "name": "Lagoon",
  "style": "Undercut / Pixie",
  "values": {
   "head": 4,
   "hairColor": 12
  }
 },
 {
  "id": "top-4-original",
  "slot": "top",
  "name": "Original",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-4-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-4-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-4-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-4-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-4-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-4-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-4-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Biker jacket",
  "values": {
   "top": 4,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-4-original",
  "slot": "legs",
  "name": "Original",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-4-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-4-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-4-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-4-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-4-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-4-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-4-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Ripped jeans",
  "values": {
   "legs": 4,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-5-original",
  "slot": "bag",
  "name": "Original",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 0
  }
 },
 {
  "id": "bag-5-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 1
  }
 },
 {
  "id": "bag-5-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 6
  }
 },
 {
  "id": "bag-5-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 18
  }
 },
 {
  "id": "bag-5-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 9
  }
 },
 {
  "id": "bag-5-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 11
  }
 },
 {
  "id": "bag-5-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 13
  }
 },
 {
  "id": "bag-5-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Tactical pack",
  "values": {
   "bag": 5,
   "bagColor": 15
  }
 },
 {
  "id": "head-5-original",
  "slot": "head",
  "name": "Original",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 0
  }
 },
 {
  "id": "head-5-raven",
  "slot": "head",
  "name": "Raven",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 1
  }
 },
 {
  "id": "head-5-espresso",
  "slot": "head",
  "name": "Espresso",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 2
  }
 },
 {
  "id": "head-5-copper",
  "slot": "head",
  "name": "Copper",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 4
  }
 },
 {
  "id": "head-5-golden",
  "slot": "head",
  "name": "Golden",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 7
  }
 },
 {
  "id": "head-5-silver",
  "slot": "head",
  "name": "Silver",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 9
  }
 },
 {
  "id": "head-5-orchid",
  "slot": "head",
  "name": "Orchid",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 11
  }
 },
 {
  "id": "head-5-lagoon",
  "slot": "head",
  "name": "Lagoon",
  "style": "Spikes / Double buns",
  "values": {
   "head": 5,
   "hairColor": 12
  }
 },
 {
  "id": "top-5-original",
  "slot": "top",
  "name": "Original",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-5-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-5-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-5-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-5-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-5-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-5-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-5-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Basketball jersey",
  "values": {
   "top": 5,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-5-original",
  "slot": "legs",
  "name": "Original",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-5-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-5-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-5-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-5-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-5-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-5-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-5-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Basketball shorts",
  "values": {
   "legs": 5,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-6-original",
  "slot": "bag",
  "name": "Original",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 0
  }
 },
 {
  "id": "bag-6-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 1
  }
 },
 {
  "id": "bag-6-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 6
  }
 },
 {
  "id": "bag-6-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 18
  }
 },
 {
  "id": "bag-6-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 9
  }
 },
 {
  "id": "bag-6-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 11
  }
 },
 {
  "id": "bag-6-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 13
  }
 },
 {
  "id": "bag-6-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Medical pack",
  "values": {
   "bag": 6,
   "bagColor": 15
  }
 },
 {
  "id": "top-6-original",
  "slot": "top",
  "name": "Original",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-6-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-6-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-6-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-6-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-6-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-6-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-6-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Tactical vest",
  "values": {
   "top": 6,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-6-original",
  "slot": "legs",
  "name": "Original",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-6-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-6-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-6-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-6-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-6-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-6-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-6-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Field trousers",
  "values": {
   "legs": 6,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-7-original",
  "slot": "bag",
  "name": "Original",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 0
  }
 },
 {
  "id": "bag-7-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 1
  }
 },
 {
  "id": "bag-7-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 6
  }
 },
 {
  "id": "bag-7-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 18
  }
 },
 {
  "id": "bag-7-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 9
  }
 },
 {
  "id": "bag-7-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 11
  }
 },
 {
  "id": "bag-7-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 13
  }
 },
 {
  "id": "bag-7-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Gym duffel",
  "values": {
   "bag": 7,
   "bagColor": 15
  }
 },
 {
  "id": "top-7-original",
  "slot": "top",
  "name": "Original",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "id": "top-7-night-shift",
  "slot": "top",
  "name": "Night shift",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 1,
   "fabric": 0
  }
 },
 {
  "id": "top-7-brush-camo",
  "slot": "top",
  "name": "Brush camo",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 10,
   "fabric": 1
  }
 },
 {
  "id": "top-7-cherry-check",
  "slot": "top",
  "name": "Cherry check",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 7,
   "fabric": 2
  }
 },
 {
  "id": "top-7-sea-spray",
  "slot": "top",
  "name": "Sea spray",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 13,
   "fabric": 3
  }
 },
 {
  "id": "top-7-speedway",
  "slot": "top",
  "name": "Speedway",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 15,
   "fabric": 4
  }
 },
 {
  "id": "top-7-ash-fleck",
  "slot": "top",
  "name": "Ash fleck",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 2,
   "fabric": 5
  }
 },
 {
  "id": "top-7-wildflower",
  "slot": "top",
  "name": "Wildflower",
  "style": "Work jacket",
  "values": {
   "top": 7,
   "topColor": 17,
   "fabric": 7
  }
 },
 {
  "id": "legs-7-original",
  "slot": "legs",
  "name": "Original",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "id": "legs-7-midnight",
  "slot": "legs",
  "name": "Midnight",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 1,
   "legFabric": 0
  }
 },
 {
  "id": "legs-7-woodland",
  "slot": "legs",
  "name": "Woodland",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 11,
   "legFabric": 1
  }
 },
 {
  "id": "legs-7-tattersall",
  "slot": "legs",
  "name": "Tattersall",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 5,
   "legFabric": 2
  }
 },
 {
  "id": "legs-7-indigo",
  "slot": "legs",
  "name": "Indigo",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 16,
   "legFabric": 0
  }
 },
 {
  "id": "legs-7-granite",
  "slot": "legs",
  "name": "Granite",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 2,
   "legFabric": 5
  }
 },
 {
  "id": "legs-7-honeycomb",
  "slot": "legs",
  "name": "Honeycomb",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 15,
   "legFabric": 6
  }
 },
 {
  "id": "legs-7-summer",
  "slot": "legs",
  "name": "Summer",
  "style": "Utility pants",
  "values": {
   "legs": 7,
   "legColor": 13,
   "legFabric": 7
  }
 },
 {
  "id": "bag-8-original",
  "slot": "bag",
  "name": "Original",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 0
  }
 },
 {
  "id": "bag-8-jet",
  "slot": "bag",
  "name": "Jet",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 1
  }
 },
 {
  "id": "bag-8-clay",
  "slot": "bag",
  "name": "Clay",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 6
  }
 },
 {
  "id": "bag-8-wine",
  "slot": "bag",
  "name": "Wine",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 18
  }
 },
 {
  "id": "bag-8-amber",
  "slot": "bag",
  "name": "Amber",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 9
  }
 },
 {
  "id": "bag-8-ranger",
  "slot": "bag",
  "name": "Ranger",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 11
  }
 },
 {
  "id": "bag-8-ocean",
  "slot": "bag",
  "name": "Ocean",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 13
  }
 },
 {
  "id": "bag-8-cobalt",
  "slot": "bag",
  "name": "Cobalt",
  "style": "Hydration pack",
  "values": {
   "bag": 8,
   "bagColor": 15
  }
 },
 {
  "id": "hat-1-original",
  "slot": "hat",
  "name": "Original",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 0
  }
 },
 {
  "id": "hat-1-jet",
  "slot": "hat",
  "name": "Jet",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 1
  }
 },
 {
  "id": "hat-1-clay",
  "slot": "hat",
  "name": "Clay",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 6
  }
 },
 {
  "id": "hat-1-wine",
  "slot": "hat",
  "name": "Wine",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 18
  }
 },
 {
  "id": "hat-1-amber",
  "slot": "hat",
  "name": "Amber",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 9
  }
 },
 {
  "id": "hat-1-ranger",
  "slot": "hat",
  "name": "Ranger",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 11
  }
 },
 {
  "id": "hat-1-ocean",
  "slot": "hat",
  "name": "Ocean",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 13
  }
 },
 {
  "id": "hat-1-cobalt",
  "slot": "hat",
  "name": "Cobalt",
  "style": "Cap",
  "values": {
   "hat": 1,
   "hatColor": 15
  }
 },
 {
  "id": "hat-2-original",
  "slot": "hat",
  "name": "Original",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 0
  }
 },
 {
  "id": "hat-2-jet",
  "slot": "hat",
  "name": "Jet",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 1
  }
 },
 {
  "id": "hat-2-clay",
  "slot": "hat",
  "name": "Clay",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 6
  }
 },
 {
  "id": "hat-2-wine",
  "slot": "hat",
  "name": "Wine",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 18
  }
 },
 {
  "id": "hat-2-amber",
  "slot": "hat",
  "name": "Amber",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 9
  }
 },
 {
  "id": "hat-2-ranger",
  "slot": "hat",
  "name": "Ranger",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 11
  }
 },
 {
  "id": "hat-2-ocean",
  "slot": "hat",
  "name": "Ocean",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 13
  }
 },
 {
  "id": "hat-2-cobalt",
  "slot": "hat",
  "name": "Cobalt",
  "style": "Beanie",
  "values": {
   "hat": 2,
   "hatColor": 15
  }
 },
 {
  "id": "hat-3-original",
  "slot": "hat",
  "name": "Original",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 0
  }
 },
 {
  "id": "hat-3-jet",
  "slot": "hat",
  "name": "Jet",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 1
  }
 },
 {
  "id": "hat-3-clay",
  "slot": "hat",
  "name": "Clay",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 6
  }
 },
 {
  "id": "hat-3-wine",
  "slot": "hat",
  "name": "Wine",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 18
  }
 },
 {
  "id": "hat-3-amber",
  "slot": "hat",
  "name": "Amber",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 9
  }
 },
 {
  "id": "hat-3-ranger",
  "slot": "hat",
  "name": "Ranger",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 11
  }
 },
 {
  "id": "hat-3-ocean",
  "slot": "hat",
  "name": "Ocean",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 13
  }
 },
 {
  "id": "hat-3-cobalt",
  "slot": "hat",
  "name": "Cobalt",
  "style": "Bucket",
  "values": {
   "hat": 3,
   "hatColor": 15
  }
 },
 {
  "id": "hat-4-original",
  "slot": "hat",
  "name": "Original",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 0
  }
 },
 {
  "id": "hat-4-jet",
  "slot": "hat",
  "name": "Jet",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 1
  }
 },
 {
  "id": "hat-4-clay",
  "slot": "hat",
  "name": "Clay",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 6
  }
 },
 {
  "id": "hat-4-wine",
  "slot": "hat",
  "name": "Wine",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 18
  }
 },
 {
  "id": "hat-4-amber",
  "slot": "hat",
  "name": "Amber",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 9
  }
 },
 {
  "id": "hat-4-ranger",
  "slot": "hat",
  "name": "Ranger",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 11
  }
 },
 {
  "id": "hat-4-ocean",
  "slot": "hat",
  "name": "Ocean",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 13
  }
 },
 {
  "id": "hat-4-cobalt",
  "slot": "hat",
  "name": "Cobalt",
  "style": "Field helmet",
  "values": {
   "hat": 4,
   "hatColor": 15
  }
 },
 {
  "id": "hat-5-original",
  "slot": "hat",
  "name": "Original",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 0
  }
 },
 {
  "id": "hat-5-jet",
  "slot": "hat",
  "name": "Jet",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 1
  }
 },
 {
  "id": "hat-5-clay",
  "slot": "hat",
  "name": "Clay",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 6
  }
 },
 {
  "id": "hat-5-wine",
  "slot": "hat",
  "name": "Wine",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 18
  }
 },
 {
  "id": "hat-5-amber",
  "slot": "hat",
  "name": "Amber",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 9
  }
 },
 {
  "id": "hat-5-ranger",
  "slot": "hat",
  "name": "Ranger",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 11
  }
 },
 {
  "id": "hat-5-ocean",
  "slot": "hat",
  "name": "Ocean",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 13
  }
 },
 {
  "id": "hat-5-cobalt",
  "slot": "hat",
  "name": "Cobalt",
  "style": "Snapback",
  "values": {
   "hat": 5,
   "hatColor": 15
  }
 },
 {
  "id": "gloves-1-original",
  "slot": "gloves",
  "name": "Original",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 0
  }
 },
 {
  "id": "gloves-1-jet",
  "slot": "gloves",
  "name": "Jet",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 1
  }
 },
 {
  "id": "gloves-1-clay",
  "slot": "gloves",
  "name": "Clay",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 6
  }
 },
 {
  "id": "gloves-1-wine",
  "slot": "gloves",
  "name": "Wine",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 18
  }
 },
 {
  "id": "gloves-1-amber",
  "slot": "gloves",
  "name": "Amber",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 9
  }
 },
 {
  "id": "gloves-1-ranger",
  "slot": "gloves",
  "name": "Ranger",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 11
  }
 },
 {
  "id": "gloves-1-ocean",
  "slot": "gloves",
  "name": "Ocean",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 13
  }
 },
 {
  "id": "gloves-1-cobalt",
  "slot": "gloves",
  "name": "Cobalt",
  "style": "Fingerless",
  "values": {
   "gloves": 1,
   "gloveColor": 15
  }
 },
 {
  "id": "gloves-2-original",
  "slot": "gloves",
  "name": "Original",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 0
  }
 },
 {
  "id": "gloves-2-jet",
  "slot": "gloves",
  "name": "Jet",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 1
  }
 },
 {
  "id": "gloves-2-clay",
  "slot": "gloves",
  "name": "Clay",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 6
  }
 },
 {
  "id": "gloves-2-wine",
  "slot": "gloves",
  "name": "Wine",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 18
  }
 },
 {
  "id": "gloves-2-amber",
  "slot": "gloves",
  "name": "Amber",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 9
  }
 },
 {
  "id": "gloves-2-ranger",
  "slot": "gloves",
  "name": "Ranger",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 11
  }
 },
 {
  "id": "gloves-2-ocean",
  "slot": "gloves",
  "name": "Ocean",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 13
  }
 },
 {
  "id": "gloves-2-cobalt",
  "slot": "gloves",
  "name": "Cobalt",
  "style": "Leather",
  "values": {
   "gloves": 2,
   "gloveColor": 15
  }
 },
 {
  "id": "gloves-3-original",
  "slot": "gloves",
  "name": "Original",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 0
  }
 },
 {
  "id": "gloves-3-jet",
  "slot": "gloves",
  "name": "Jet",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 1
  }
 },
 {
  "id": "gloves-3-clay",
  "slot": "gloves",
  "name": "Clay",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 6
  }
 },
 {
  "id": "gloves-3-wine",
  "slot": "gloves",
  "name": "Wine",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 18
  }
 },
 {
  "id": "gloves-3-amber",
  "slot": "gloves",
  "name": "Amber",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 9
  }
 },
 {
  "id": "gloves-3-ranger",
  "slot": "gloves",
  "name": "Ranger",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 11
  }
 },
 {
  "id": "gloves-3-ocean",
  "slot": "gloves",
  "name": "Ocean",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 13
  }
 },
 {
  "id": "gloves-3-cobalt",
  "slot": "gloves",
  "name": "Cobalt",
  "style": "Work gloves",
  "values": {
   "gloves": 3,
   "gloveColor": 15
  }
 },
 {
  "id": "shoes-1-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-1-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-1-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-1-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-1-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-1-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-1-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-1-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Retro",
  "values": {
   "shoes": 1,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-2-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-2-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-2-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-2-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-2-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-2-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-2-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-2-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Runners",
  "values": {
   "shoes": 2,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-3-original",
  "slot": "shoes",
  "name": "Original",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-3-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-3-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-3-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-3-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-3-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-3-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-3-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "High tops",
  "values": {
   "shoes": 3,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-4-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-4-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-4-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-4-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-4-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-4-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-4-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-4-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Work boots",
  "values": {
   "shoes": 4,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-5-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-5-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-5-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-5-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-5-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-5-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-5-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-5-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Biker boots",
  "values": {
   "shoes": 5,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-6-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-6-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-6-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-6-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-6-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-6-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-6-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-6-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Court shoes",
  "values": {
   "shoes": 6,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-7-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-7-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-7-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-7-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-7-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-7-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-7-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-7-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Field boots",
  "values": {
   "shoes": 7,
   "shoeColor": 15
  }
 },
 {
  "id": "shoes-8-original",
  "slot": "shoes",
  "name": "Original",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 0
  }
 },
 {
  "id": "shoes-8-jet",
  "slot": "shoes",
  "name": "Jet",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 1
  }
 },
 {
  "id": "shoes-8-clay",
  "slot": "shoes",
  "name": "Clay",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 6
  }
 },
 {
  "id": "shoes-8-wine",
  "slot": "shoes",
  "name": "Wine",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 18
  }
 },
 {
  "id": "shoes-8-amber",
  "slot": "shoes",
  "name": "Amber",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 9
  }
 },
 {
  "id": "shoes-8-ranger",
  "slot": "shoes",
  "name": "Ranger",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 11
  }
 },
 {
  "id": "shoes-8-ocean",
  "slot": "shoes",
  "name": "Ocean",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 13
  }
 },
 {
  "id": "shoes-8-cobalt",
  "slot": "shoes",
  "name": "Cobalt",
  "style": "Utility boots",
  "values": {
   "shoes": 8,
   "shoeColor": 15
  }
 },
 {
  "id": "glasses-1-round",
  "slot": "glasses",
  "name": "Round",
  "style": "Round",
  "values": {
   "glasses": 1
  }
 },
 {
  "id": "glasses-2-square",
  "slot": "glasses",
  "name": "Square",
  "style": "Square",
  "values": {
   "glasses": 2
  }
 },
 {
  "id": "glasses-3-shades",
  "slot": "glasses",
  "name": "Shades",
  "style": "Shades",
  "values": {
   "glasses": 3
  }
 },
 {
  "id": "glasses-4-aviator",
  "slot": "glasses",
  "name": "Aviator",
  "style": "Aviator",
  "values": {
   "glasses": 4
  }
 },
 {
  "slot": "top",
  "id": "top-9-original",
  "style": "Police top",
  "name": "Original",
  "values": {
   "top": 9,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "slot": "legs",
  "id": "legs-9-original",
  "style": "Police bottoms",
  "name": "Original",
  "values": {
   "legs": 9,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "slot": "hat",
  "id": "hat-6-original",
  "style": "Police headgear",
  "name": "Original",
  "values": {
   "hat": 6,
   "hatColor": 0
  }
 },
 {
  "slot": "top",
  "id": "top-10-original",
  "style": "Paramedic top",
  "name": "Original",
  "values": {
   "top": 10,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "slot": "legs",
  "id": "legs-10-original",
  "style": "Paramedic bottoms",
  "name": "Original",
  "values": {
   "legs": 10,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "slot": "hat",
  "id": "hat-7-original",
  "style": "Paramedic headgear",
  "name": "Original",
  "values": {
   "hat": 7,
   "hatColor": 0
  }
 },
 {
  "slot": "top",
  "id": "top-11-original",
  "style": "Firefighter top",
  "name": "Original",
  "values": {
   "top": 11,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "slot": "legs",
  "id": "legs-11-original",
  "style": "Firefighter bottoms",
  "name": "Original",
  "values": {
   "legs": 11,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "slot": "hat",
  "id": "hat-8-original",
  "style": "Firefighter headgear",
  "name": "Original",
  "values": {
   "hat": 8,
   "hatColor": 0
  }
 },
 {
  "slot": "top",
  "id": "top-12-original",
  "style": "Ring fighter top",
  "name": "Original",
  "values": {
   "top": 12,
   "topColor": 0,
   "fabric": 0
  }
 },
 {
  "slot": "legs",
  "id": "legs-12-original",
  "style": "Ring fighter bottoms",
  "name": "Original",
  "values": {
   "legs": 12,
   "legColor": 0,
   "legFabric": 0
  }
 },
 {
  "slot": "hat",
  "id": "hat-9-original",
  "style": "Ring fighter headgear",
  "name": "Original",
  "values": {
   "hat": 9,
   "hatColor": 0
  }
 },
 {
  "id": "police-taser",
  "name": "Taser",
  "style": "Taser",
  "slot": "taser",
  "values": {
   "taser": 1
  }
 },
 {
  "id": "police-cuffs",
  "name": "Handcuffs",
  "style": "Handcuffs",
  "slot": "cuffs",
  "values": {
   "cuffs": 1
  }
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-ink",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 1
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-marine",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 15
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-ivory",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 4
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-plum",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 18
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-pine",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 11
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-cherry",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 7
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-graphite",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 2
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-indigo",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 16
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-cocoa",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 19
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Satin tuxedo",
  "id": "top-district-satin-tuxedo-gold",
  "values": {
   "top": 4,
   "fabric": 8,
   "topColor": 9
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-ink",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 1
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-marine",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 15
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-ivory",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 4
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-plum",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 18
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-pine",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 11
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-cherry",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 7
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-graphite",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 2
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-indigo",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 16
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-cocoa",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 19
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Croupier vest",
  "id": "top-district-croupier-vest-gold",
  "values": {
   "top": 7,
   "fabric": 9,
   "topColor": 9
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-ink",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 1
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-marine",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 15
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-ivory",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 4
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-plum",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 18
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-pine",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 11
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-cherry",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 7
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-graphite",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 2
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-indigo",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 16
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-cocoa",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 19
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Pinstripe suit",
  "id": "top-district-pinstripe-suit-gold",
  "values": {
   "top": 7,
   "fabric": 10,
   "topColor": 9
  },
  "collection": "Casino"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-marine",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 15
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-cherry",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 7
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-pine",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 11
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-rust",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 6
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-ink",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 1
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-gold",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 9
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-indigo",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 16
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-plum",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 18
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-sky",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 14
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Letterman jacket",
  "id": "top-district-letterman-jacket-ivory",
  "values": {
   "top": 0,
   "fabric": 11,
   "topColor": 4
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-cherry",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 7
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-teal",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 13
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-sky",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 14
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-rose",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 8
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-gold",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 9
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-mint",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 12
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-indigo",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 16
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-violet",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 17
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-ivory",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 4
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Split hoodie",
  "id": "top-district-split-hoodie-ink",
  "values": {
   "top": 2,
   "fabric": 12,
   "topColor": 1
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Checker tee",
  "id": "top-district-checker-tee-ink",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 1
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Checker tee",
  "id": "top-district-checker-tee-indigo",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 16
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Checker tee",
  "id": "top-district-checker-tee-plum",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 18
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Checker tee",
  "id": "top-district-checker-tee-graphite",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 2
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Checker tee",
  "id": "top-district-checker-tee-teal",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 13
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Checker tee",
  "id": "top-district-checker-tee-cherry",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 7
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Checker tee",
  "id": "top-district-checker-tee-marine",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 15
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Checker tee",
  "id": "top-district-checker-tee-violet",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 17
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Checker tee",
  "id": "top-district-checker-tee-pine",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 11
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Checker tee",
  "id": "top-district-checker-tee-fog",
  "values": {
   "top": 1,
   "fabric": 13,
   "topColor": 3
  },
  "collection": "Streetwear"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-olive",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 10
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-wheat",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 5
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-pine",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 11
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-graphite",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 2
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-ink",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 1
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-sand",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 20
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-marine",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 15
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-fog",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 3
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-rust",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 6
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Signal jacket",
  "id": "top-district-signal-jacket-gold",
  "values": {
   "top": 7,
   "fabric": 14,
   "topColor": 9
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-cocoa",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 19
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-rust",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 6
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-olive",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 10
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-pine",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 11
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-wheat",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 5
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-sand",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 20
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-marine",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 15
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-plum",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 18
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-ink",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 1
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Workshop overalls",
  "id": "top-district-workshop-overalls-ivory",
  "values": {
   "top": 3,
   "fabric": 15,
   "topColor": 4
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Utility harness",
  "id": "top-district-utility-harness-olive",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 10
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Utility harness",
  "id": "top-district-utility-harness-wheat",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 5
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Utility harness",
  "id": "top-district-utility-harness-pine",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 11
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Utility harness",
  "id": "top-district-utility-harness-graphite",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 2
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Utility harness",
  "id": "top-district-utility-harness-ink",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 1
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Utility harness",
  "id": "top-district-utility-harness-sand",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 20
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Utility harness",
  "id": "top-district-utility-harness-marine",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 15
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Utility harness",
  "id": "top-district-utility-harness-fog",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 3
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Utility harness",
  "id": "top-district-utility-harness-rust",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 6
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Utility harness",
  "id": "top-district-utility-harness-gold",
  "values": {
   "top": 7,
   "fabric": 16,
   "topColor": 9
  },
  "collection": "Workwear"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Track jacket",
  "id": "top-district-track-jacket-cherry",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 7
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Track jacket",
  "id": "top-district-track-jacket-teal",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 13
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Track jacket",
  "id": "top-district-track-jacket-sky",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 14
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Track jacket",
  "id": "top-district-track-jacket-rose",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 8
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Track jacket",
  "id": "top-district-track-jacket-gold",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 9
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Track jacket",
  "id": "top-district-track-jacket-mint",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 12
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Track jacket",
  "id": "top-district-track-jacket-indigo",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 16
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Track jacket",
  "id": "top-district-track-jacket-violet",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 17
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Track jacket",
  "id": "top-district-track-jacket-ivory",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 4
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Track jacket",
  "id": "top-district-track-jacket-ink",
  "values": {
   "top": 0,
   "fabric": 17,
   "topColor": 1
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-marine",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 15
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-cherry",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 7
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-pine",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 11
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-rust",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 6
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-ink",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 1
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-gold",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 9
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-indigo",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 16
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-plum",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 18
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-sky",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 14
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Courtside jersey",
  "id": "top-district-courtside-jersey-ivory",
  "values": {
   "top": 5,
   "fabric": 18,
   "topColor": 4
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-marine",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 15
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-cherry",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 7
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-pine",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 11
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-rust",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 6
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-ink",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 1
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-gold",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 9
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-indigo",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 16
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-plum",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 18
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-sky",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 14
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Rugby shirt",
  "id": "top-district-rugby-shirt-ivory",
  "values": {
   "top": 1,
   "fabric": 19,
   "topColor": 4
  },
  "collection": "Club sport"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-marine",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 15
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-cherry",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 7
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-pine",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 11
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-rust",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 6
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-ink",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 1
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-gold",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 9
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-indigo",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 16
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-plum",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 18
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-sky",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 14
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Fleece lined denim",
  "id": "top-district-fleece-lined-denim-ivory",
  "values": {
   "top": 3,
   "fabric": 20,
   "topColor": 4
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-cocoa",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 19
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-rust",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 6
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-olive",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 10
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-pine",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 11
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-wheat",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 5
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-sand",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 20
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-marine",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 15
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-plum",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 18
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-ink",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 1
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Lumberjack plaid",
  "id": "top-district-lumberjack-plaid-ivory",
  "values": {
   "top": 3,
   "fabric": 21,
   "topColor": 4
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-ivory",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 4
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-rose",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 8
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-mint",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 12
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-sand",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 20
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-sky",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 14
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-fog",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 3
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-violet",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 17
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-ink",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 1
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-plum",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 18
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Diamond knit",
  "id": "top-district-diamond-knit-teal",
  "values": {
   "top": 2,
   "fabric": 22,
   "topColor": 13
  },
  "collection": "Heritage"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-ivory",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 4
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-rose",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 8
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-mint",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 12
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-sand",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 20
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-sky",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 14
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-fog",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 3
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-violet",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 17
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-ink",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 1
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-plum",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 18
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Mariner tee",
  "id": "top-district-mariner-tee-teal",
  "values": {
   "top": 1,
   "fabric": 23,
   "topColor": 13
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Palm tank",
  "id": "top-district-palm-tank-cherry",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 7
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Palm tank",
  "id": "top-district-palm-tank-teal",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 13
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Palm tank",
  "id": "top-district-palm-tank-sky",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 14
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Palm tank",
  "id": "top-district-palm-tank-rose",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 8
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Palm tank",
  "id": "top-district-palm-tank-gold",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 9
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Palm tank",
  "id": "top-district-palm-tank-mint",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 12
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Palm tank",
  "id": "top-district-palm-tank-indigo",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 16
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Palm tank",
  "id": "top-district-palm-tank-violet",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 17
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Palm tank",
  "id": "top-district-palm-tank-ivory",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 4
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Palm tank",
  "id": "top-district-palm-tank-ink",
  "values": {
   "top": 5,
   "fabric": 24,
   "topColor": 1
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Resort polo",
  "id": "top-district-resort-polo-ivory",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 4
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Resort polo",
  "id": "top-district-resort-polo-rose",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 8
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Resort polo",
  "id": "top-district-resort-polo-mint",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 12
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Resort polo",
  "id": "top-district-resort-polo-sand",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 20
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Resort polo",
  "id": "top-district-resort-polo-sky",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 14
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Resort polo",
  "id": "top-district-resort-polo-fog",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 3
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Resort polo",
  "id": "top-district-resort-polo-violet",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 17
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Resort polo",
  "id": "top-district-resort-polo-ink",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 1
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Resort polo",
  "id": "top-district-resort-polo-plum",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 18
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Resort polo",
  "id": "top-district-resort-polo-teal",
  "values": {
   "top": 1,
   "fabric": 25,
   "topColor": 13
  },
  "collection": "Coast"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-olive",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 10
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-wheat",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 5
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-pine",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 11
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-graphite",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 2
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-ink",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 1
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-sand",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 20
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-marine",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 15
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-fog",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 3
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-rust",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 6
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Quilted parka",
  "id": "top-district-quilted-parka-gold",
  "values": {
   "top": 2,
   "fabric": 26,
   "topColor": 9
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Storm shell",
  "id": "top-district-storm-shell-cherry",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 7
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Storm shell",
  "id": "top-district-storm-shell-teal",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 13
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Storm shell",
  "id": "top-district-storm-shell-sky",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 14
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Rose",
  "style": "Storm shell",
  "id": "top-district-storm-shell-rose",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 8
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Storm shell",
  "id": "top-district-storm-shell-gold",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 9
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Mint",
  "style": "Storm shell",
  "id": "top-district-storm-shell-mint",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 12
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Storm shell",
  "id": "top-district-storm-shell-indigo",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 16
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Storm shell",
  "id": "top-district-storm-shell-violet",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 17
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Storm shell",
  "id": "top-district-storm-shell-ivory",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 4
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Storm shell",
  "id": "top-district-storm-shell-ink",
  "values": {
   "top": 7,
   "fabric": 27,
   "topColor": 1
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Cocoa",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-cocoa",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 19
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-rust",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 6
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Olive",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-olive",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 10
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-pine",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 11
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Wheat",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-wheat",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 5
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Sand",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-sand",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 20
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-marine",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 15
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-plum",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 18
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-ink",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 1
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Flight jacket",
  "id": "top-district-flight-jacket-ivory",
  "values": {
   "top": 0,
   "fabric": 28,
   "topColor": 4
  },
  "collection": "All weather"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-ink",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 1
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-indigo",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 16
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-plum",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 18
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-graphite",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 2
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-teal",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 13
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-cherry",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 7
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-marine",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 15
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-violet",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 17
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-pine",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 11
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Moto leathers",
  "id": "top-district-moto-leathers-fog",
  "values": {
   "top": 4,
   "fabric": 29,
   "topColor": 3
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-marine",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 15
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-cherry",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 7
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-pine",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 11
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Rust",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-rust",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 6
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-ink",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 1
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Gold",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-gold",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 9
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-indigo",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 16
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-plum",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 18
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Sky",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-sky",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 14
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Ivory",
  "style": "Asymmetric jacket",
  "id": "top-district-asymmetric-jacket-ivory",
  "values": {
   "top": 4,
   "fabric": 30,
   "topColor": 4
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Ink",
  "style": "Neon rig",
  "id": "top-district-neon-rig-ink",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 1
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Indigo",
  "style": "Neon rig",
  "id": "top-district-neon-rig-indigo",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 16
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Plum",
  "style": "Neon rig",
  "id": "top-district-neon-rig-plum",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 18
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Graphite",
  "style": "Neon rig",
  "id": "top-district-neon-rig-graphite",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 2
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Teal",
  "style": "Neon rig",
  "id": "top-district-neon-rig-teal",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 13
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Cherry",
  "style": "Neon rig",
  "id": "top-district-neon-rig-cherry",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 7
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Marine",
  "style": "Neon rig",
  "id": "top-district-neon-rig-marine",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 15
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Violet",
  "style": "Neon rig",
  "id": "top-district-neon-rig-violet",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 17
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Pine",
  "style": "Neon rig",
  "id": "top-district-neon-rig-pine",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 11
  },
  "collection": "After dark"
 },
 {
  "slot": "top",
  "name": "Fog",
  "style": "Neon rig",
  "id": "top-district-neon-rig-fog",
  "values": {
   "top": 4,
   "fabric": 31,
   "topColor": 3
  },
  "collection": "After dark"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-ink",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-marine",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ivory",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-ivory",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 4
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-plum",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-pine",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-cherry",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-graphite",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Satin seam trousers",
  "id": "legs-district-satin-seam-trousers-indigo",
  "values": {
   "legs": 2,
   "legFabric": 8,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-ink",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-marine",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ivory",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-ivory",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 4
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-plum",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-pine",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-cherry",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-graphite",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Pinstripe slacks",
  "id": "legs-district-pinstripe-slacks-indigo",
  "values": {
   "legs": 3,
   "legFabric": 9,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cocoa",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-cocoa",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 19
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rust",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-rust",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 6
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Olive",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-olive",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 10
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-pine",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Wheat",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-wheat",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 5
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-sand",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-marine",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Cuffed chinos",
  "id": "legs-district-cuffed-chinos-plum",
  "values": {
   "legs": 0,
   "legFabric": 10,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-marine",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-cherry",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-pine",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rust",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-rust",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 6
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-ink",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Gold",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-gold",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 9
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-indigo",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Patchwork denim",
  "id": "legs-district-patchwork-denim-plum",
  "values": {
   "legs": 4,
   "legFabric": 11,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Olive",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-olive",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 10
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Wheat",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-wheat",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 5
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-pine",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-graphite",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-ink",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-sand",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-marine",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Fog",
  "style": "Signal cargos",
  "id": "legs-district-signal-cargos-fog",
  "values": {
   "legs": 6,
   "legFabric": 12,
   "legColor": 3
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cocoa",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-cocoa",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 19
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rust",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-rust",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 6
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Olive",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-olive",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 10
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-pine",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Wheat",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-wheat",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 5
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-sand",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-marine",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Tool trousers",
  "id": "legs-district-tool-trousers-plum",
  "values": {
   "legs": 7,
   "legFabric": 13,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-cherry",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Teal",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-teal",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 13
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sky",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-sky",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 14
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rose",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-rose",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 8
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Gold",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-gold",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 9
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Mint",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-mint",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 12
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-indigo",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Violet",
  "style": "Twin stripe joggers",
  "id": "legs-district-twin-stripe-joggers-violet",
  "values": {
   "legs": 2,
   "legFabric": 14,
   "legColor": 17
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-marine",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-cherry",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-pine",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rust",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-rust",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 6
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-ink",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Gold",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-gold",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 9
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-indigo",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Courtside shorts",
  "id": "legs-district-courtside-shorts-plum",
  "values": {
   "legs": 5,
   "legFabric": 15,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-marine",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-cherry",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-pine",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rust",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-rust",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 6
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-ink",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Gold",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-gold",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 9
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-indigo",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Selvedge denim",
  "id": "legs-district-selvedge-denim-plum",
  "values": {
   "legs": 3,
   "legFabric": 16,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ivory",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-ivory",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 4
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rose",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-rose",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 8
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Mint",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-mint",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 12
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-sand",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sky",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-sky",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 14
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Fog",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-fog",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 3
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Violet",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-violet",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 17
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Trail shorts",
  "id": "legs-district-trail-shorts-ink",
  "values": {
   "legs": 1,
   "legFabric": 17,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-cherry",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Teal",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-teal",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 13
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sky",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-sky",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 14
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Rose",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-rose",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 8
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Gold",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-gold",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 9
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Mint",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-mint",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 12
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-indigo",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Violet",
  "style": "Wave shorts",
  "id": "legs-district-wave-shorts-violet",
  "values": {
   "legs": 5,
   "legFabric": 18,
   "legColor": 17
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Olive",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-olive",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 10
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Wheat",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-wheat",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 5
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-pine",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-graphite",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-ink",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-sand",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-marine",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Fog",
  "style": "Alpine trousers",
  "id": "legs-district-alpine-trousers-fog",
  "values": {
   "legs": 6,
   "legFabric": 19,
   "legColor": 3
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Olive",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-olive",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 10
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Wheat",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-wheat",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 5
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Pine",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-pine",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 11
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-graphite",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-ink",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Sand",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-sand",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 20
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-marine",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Fog",
  "style": "Flight pants",
  "id": "legs-district-flight-pants-fog",
  "values": {
   "legs": 7,
   "legFabric": 20,
   "legColor": 3
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Ink",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-ink",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 1
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Indigo",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-indigo",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 16
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Plum",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-plum",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 18
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Graphite",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-graphite",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 2
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Teal",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-teal",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 13
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Cherry",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-cherry",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 7
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Marine",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-marine",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 15
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "legs",
  "name": "Violet",
  "style": "Moto pants",
  "id": "legs-district-moto-pants-violet",
  "values": {
   "legs": 2,
   "legFabric": 21,
   "legColor": 17
  },
  "collection": "Trousers and shorts"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-ink",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Marine",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-marine",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 15
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ivory",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-ivory",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 4
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Plum",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-plum",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 18
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-pine",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Penny loafers",
  "id": "shoes-district-penny-loafers-cherry",
  "values": {
   "shoes": 1,
   "shoeTrim": 1,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Spats",
  "id": "shoes-district-spats-ink",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Marine",
  "style": "Spats",
  "id": "shoes-district-spats-marine",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 15
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ivory",
  "style": "Spats",
  "id": "shoes-district-spats-ivory",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 4
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Plum",
  "style": "Spats",
  "id": "shoes-district-spats-plum",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 18
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Spats",
  "id": "shoes-district-spats-pine",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Spats",
  "id": "shoes-district-spats-cherry",
  "values": {
   "shoes": 1,
   "shoeTrim": 2,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-cherry",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Teal",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-teal",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 13
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sky",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-sky",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 14
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Rose",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-rose",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 8
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Gold",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-gold",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 9
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Mint",
  "style": "Dash runners",
  "id": "shoes-district-dash-runners-mint",
  "values": {
   "shoes": 2,
   "shoeTrim": 1,
   "shoeColor": 12
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Olive",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-olive",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 10
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Wheat",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-wheat",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 5
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-pine",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Graphite",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-graphite",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 2
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-ink",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sand",
  "style": "Trail runners",
  "id": "shoes-district-trail-runners-sand",
  "values": {
   "shoes": 2,
   "shoeTrim": 2,
   "shoeColor": 20
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Marine",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-marine",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 15
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-cherry",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-pine",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Rust",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-rust",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 6
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-ink",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Gold",
  "style": "Basketball highs",
  "id": "shoes-district-basketball-highs-gold",
  "values": {
   "shoes": 3,
   "shoeTrim": 1,
   "shoeColor": 9
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-ink",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Indigo",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-indigo",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 16
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Plum",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-plum",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 18
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Graphite",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-graphite",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 2
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Teal",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-teal",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 13
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Checker high tops",
  "id": "shoes-district-checker-high-tops-cherry",
  "values": {
   "shoes": 3,
   "shoeTrim": 2,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cocoa",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-cocoa",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 19
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Rust",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-rust",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 6
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Olive",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-olive",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 10
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-pine",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Wheat",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-wheat",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 5
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sand",
  "style": "Steel toe boots",
  "id": "shoes-district-steel-toe-boots-sand",
  "values": {
   "shoes": 4,
   "shoeTrim": 1,
   "shoeColor": 20
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-ink",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Marine",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-marine",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 15
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ivory",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-ivory",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 4
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Plum",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-plum",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 18
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-pine",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Buckle boots",
  "id": "shoes-district-buckle-boots-cherry",
  "values": {
   "shoes": 5,
   "shoeTrim": 2,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Cherry",
  "style": "Court classics",
  "id": "shoes-district-court-classics-cherry",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 7
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Teal",
  "style": "Court classics",
  "id": "shoes-district-court-classics-teal",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 13
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sky",
  "style": "Court classics",
  "id": "shoes-district-court-classics-sky",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 14
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Rose",
  "style": "Court classics",
  "id": "shoes-district-court-classics-rose",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 8
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Gold",
  "style": "Court classics",
  "id": "shoes-district-court-classics-gold",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 9
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Mint",
  "style": "Court classics",
  "id": "shoes-district-court-classics-mint",
  "values": {
   "shoes": 6,
   "shoeTrim": 1,
   "shoeColor": 12
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ivory",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-ivory",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 4
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Rose",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-rose",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 8
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Mint",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-mint",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 12
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sand",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-sand",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 20
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sky",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-sky",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 14
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Fog",
  "style": "Tennis trainers",
  "id": "shoes-district-tennis-trainers-fog",
  "values": {
   "shoes": 6,
   "shoeTrim": 2,
   "shoeColor": 3
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Olive",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-olive",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 10
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Wheat",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-wheat",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 5
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-pine",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Graphite",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-graphite",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 2
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-ink",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sand",
  "style": "Ranger boots",
  "id": "shoes-district-ranger-boots-sand",
  "values": {
   "shoes": 7,
   "shoeTrim": 1,
   "shoeColor": 20
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Olive",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-olive",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 10
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Wheat",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-wheat",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 5
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Pine",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-pine",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 11
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Graphite",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-graphite",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 2
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Ink",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-ink",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 1
  },
  "collection": "Footwear"
 },
 {
  "slot": "shoes",
  "name": "Sand",
  "style": "Signal boots",
  "id": "shoes-district-signal-boots-sand",
  "values": {
   "shoes": 8,
   "shoeTrim": 2,
   "shoeColor": 20
  },
  "collection": "Footwear"
 },
 {
  "slot": "gloves",
  "name": "Cherry",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-cherry",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 7
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Teal",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-teal",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 13
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Sky",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-sky",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 14
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Rose",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-rose",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 8
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Gold",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-gold",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 9
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Mint",
  "style": "Cycle mitts",
  "id": "gloves-district-cycle-mitts-mint",
  "values": {
   "gloves": 1,
   "gloveTrim": 1,
   "gloveColor": 12
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Ink",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-ink",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 1
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Indigo",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-indigo",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 16
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Plum",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-plum",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 18
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Graphite",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-graphite",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 2
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Teal",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-teal",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 13
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Cherry",
  "style": "Stunt mitts",
  "id": "gloves-district-stunt-mitts-cherry",
  "values": {
   "gloves": 1,
   "gloveTrim": 2,
   "gloveColor": 7
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Ink",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-ink",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 1
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Marine",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-marine",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 15
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Ivory",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-ivory",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 4
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Plum",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-plum",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 18
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Pine",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-pine",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 11
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Cherry",
  "style": "Piped gloves",
  "id": "gloves-district-piped-gloves-cherry",
  "values": {
   "gloves": 2,
   "gloveTrim": 1,
   "gloveColor": 7
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Cocoa",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-cocoa",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 19
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Rust",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-rust",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 6
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Olive",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-olive",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 10
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Pine",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-pine",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 11
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Wheat",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-wheat",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 5
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Sand",
  "style": "Driving gloves",
  "id": "gloves-district-driving-gloves-sand",
  "values": {
   "gloves": 2,
   "gloveTrim": 2,
   "gloveColor": 20
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Olive",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-olive",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 10
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Wheat",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-wheat",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 5
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Pine",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-pine",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 11
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Graphite",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-graphite",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 2
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Ink",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-ink",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 1
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Sand",
  "style": "Rigger gloves",
  "id": "gloves-district-rigger-gloves-sand",
  "values": {
   "gloves": 3,
   "gloveTrim": 1,
   "gloveColor": 20
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Marine",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-marine",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 15
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Cherry",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-cherry",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 7
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Pine",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-pine",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 11
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Rust",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-rust",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 6
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Ink",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-ink",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 1
  },
  "collection": "Gloves"
 },
 {
  "slot": "gloves",
  "name": "Gold",
  "style": "Rescue gloves",
  "id": "gloves-district-rescue-gloves-gold",
  "values": {
   "gloves": 3,
   "gloveTrim": 2,
   "gloveColor": 9
  },
  "collection": "Gloves"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Crest cap",
  "id": "hat-district-crest-cap-ink",
  "values": {
   "hat": 1,
   "hatTrim": 1,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Marine",
  "style": "Crest cap",
  "id": "hat-district-crest-cap-marine",
  "values": {
   "hat": 1,
   "hatTrim": 1,
   "hatColor": 15
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ivory",
  "style": "Crest cap",
  "id": "hat-district-crest-cap-ivory",
  "values": {
   "hat": 1,
   "hatTrim": 1,
   "hatColor": 4
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Plum",
  "style": "Crest cap",
  "id": "hat-district-crest-cap-plum",
  "values": {
   "hat": 1,
   "hatTrim": 1,
   "hatColor": 18
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Pine",
  "style": "Crest cap",
  "id": "hat-district-crest-cap-pine",
  "values": {
   "hat": 1,
   "hatTrim": 1,
   "hatColor": 11
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Marine",
  "style": "Pit lane cap",
  "id": "hat-district-pit-lane-cap-marine",
  "values": {
   "hat": 1,
   "hatTrim": 2,
   "hatColor": 15
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Cherry",
  "style": "Pit lane cap",
  "id": "hat-district-pit-lane-cap-cherry",
  "values": {
   "hat": 1,
   "hatTrim": 2,
   "hatColor": 7
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Pine",
  "style": "Pit lane cap",
  "id": "hat-district-pit-lane-cap-pine",
  "values": {
   "hat": 1,
   "hatTrim": 2,
   "hatColor": 11
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rust",
  "style": "Pit lane cap",
  "id": "hat-district-pit-lane-cap-rust",
  "values": {
   "hat": 1,
   "hatTrim": 2,
   "hatColor": 6
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Pit lane cap",
  "id": "hat-district-pit-lane-cap-ink",
  "values": {
   "hat": 1,
   "hatTrim": 2,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ivory",
  "style": "Alpine beanie",
  "id": "hat-district-alpine-beanie-ivory",
  "values": {
   "hat": 2,
   "hatTrim": 3,
   "hatColor": 4
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rose",
  "style": "Alpine beanie",
  "id": "hat-district-alpine-beanie-rose",
  "values": {
   "hat": 2,
   "hatTrim": 3,
   "hatColor": 8
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Mint",
  "style": "Alpine beanie",
  "id": "hat-district-alpine-beanie-mint",
  "values": {
   "hat": 2,
   "hatTrim": 3,
   "hatColor": 12
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Sand",
  "style": "Alpine beanie",
  "id": "hat-district-alpine-beanie-sand",
  "values": {
   "hat": 2,
   "hatTrim": 3,
   "hatColor": 20
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Sky",
  "style": "Alpine beanie",
  "id": "hat-district-alpine-beanie-sky",
  "values": {
   "hat": 2,
   "hatTrim": 3,
   "hatColor": 14
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Reflective beanie",
  "id": "hat-district-reflective-beanie-ink",
  "values": {
   "hat": 2,
   "hatTrim": 4,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Indigo",
  "style": "Reflective beanie",
  "id": "hat-district-reflective-beanie-indigo",
  "values": {
   "hat": 2,
   "hatTrim": 4,
   "hatColor": 16
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Plum",
  "style": "Reflective beanie",
  "id": "hat-district-reflective-beanie-plum",
  "values": {
   "hat": 2,
   "hatTrim": 4,
   "hatColor": 18
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Graphite",
  "style": "Reflective beanie",
  "id": "hat-district-reflective-beanie-graphite",
  "values": {
   "hat": 2,
   "hatTrim": 4,
   "hatColor": 2
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Teal",
  "style": "Reflective beanie",
  "id": "hat-district-reflective-beanie-teal",
  "values": {
   "hat": 2,
   "hatTrim": 4,
   "hatColor": 13
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Cocoa",
  "style": "Crest bucket",
  "id": "hat-district-crest-bucket-cocoa",
  "values": {
   "hat": 3,
   "hatTrim": 1,
   "hatColor": 19
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rust",
  "style": "Crest bucket",
  "id": "hat-district-crest-bucket-rust",
  "values": {
   "hat": 3,
   "hatTrim": 1,
   "hatColor": 6
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Olive",
  "style": "Crest bucket",
  "id": "hat-district-crest-bucket-olive",
  "values": {
   "hat": 3,
   "hatTrim": 1,
   "hatColor": 10
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Pine",
  "style": "Crest bucket",
  "id": "hat-district-crest-bucket-pine",
  "values": {
   "hat": 3,
   "hatTrim": 1,
   "hatColor": 11
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Wheat",
  "style": "Crest bucket",
  "id": "hat-district-crest-bucket-wheat",
  "values": {
   "hat": 3,
   "hatTrim": 1,
   "hatColor": 5
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Cherry",
  "style": "Track bucket",
  "id": "hat-district-track-bucket-cherry",
  "values": {
   "hat": 3,
   "hatTrim": 2,
   "hatColor": 7
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Teal",
  "style": "Track bucket",
  "id": "hat-district-track-bucket-teal",
  "values": {
   "hat": 3,
   "hatTrim": 2,
   "hatColor": 13
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Sky",
  "style": "Track bucket",
  "id": "hat-district-track-bucket-sky",
  "values": {
   "hat": 3,
   "hatTrim": 2,
   "hatColor": 14
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rose",
  "style": "Track bucket",
  "id": "hat-district-track-bucket-rose",
  "values": {
   "hat": 3,
   "hatTrim": 2,
   "hatColor": 8
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Gold",
  "style": "Track bucket",
  "id": "hat-district-track-bucket-gold",
  "values": {
   "hat": 3,
   "hatTrim": 2,
   "hatColor": 9
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Olive",
  "style": "Rescue helmet",
  "id": "hat-district-rescue-helmet-olive",
  "values": {
   "hat": 4,
   "hatTrim": 4,
   "hatColor": 10
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Wheat",
  "style": "Rescue helmet",
  "id": "hat-district-rescue-helmet-wheat",
  "values": {
   "hat": 4,
   "hatTrim": 4,
   "hatColor": 5
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Pine",
  "style": "Rescue helmet",
  "id": "hat-district-rescue-helmet-pine",
  "values": {
   "hat": 4,
   "hatTrim": 4,
   "hatColor": 11
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Graphite",
  "style": "Rescue helmet",
  "id": "hat-district-rescue-helmet-graphite",
  "values": {
   "hat": 4,
   "hatTrim": 4,
   "hatColor": 2
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Rescue helmet",
  "id": "hat-district-rescue-helmet-ink",
  "values": {
   "hat": 4,
   "hatTrim": 4,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Marine",
  "style": "Pilot helmet",
  "id": "hat-district-pilot-helmet-marine",
  "values": {
   "hat": 4,
   "hatTrim": 2,
   "hatColor": 15
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Cherry",
  "style": "Pilot helmet",
  "id": "hat-district-pilot-helmet-cherry",
  "values": {
   "hat": 4,
   "hatTrim": 2,
   "hatColor": 7
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Pine",
  "style": "Pilot helmet",
  "id": "hat-district-pilot-helmet-pine",
  "values": {
   "hat": 4,
   "hatTrim": 2,
   "hatColor": 11
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rust",
  "style": "Pilot helmet",
  "id": "hat-district-pilot-helmet-rust",
  "values": {
   "hat": 4,
   "hatTrim": 2,
   "hatColor": 6
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Pilot helmet",
  "id": "hat-district-pilot-helmet-ink",
  "values": {
   "hat": 4,
   "hatTrim": 2,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Cherry",
  "style": "Crest snapback",
  "id": "hat-district-crest-snapback-cherry",
  "values": {
   "hat": 5,
   "hatTrim": 1,
   "hatColor": 7
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Teal",
  "style": "Crest snapback",
  "id": "hat-district-crest-snapback-teal",
  "values": {
   "hat": 5,
   "hatTrim": 1,
   "hatColor": 13
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Sky",
  "style": "Crest snapback",
  "id": "hat-district-crest-snapback-sky",
  "values": {
   "hat": 5,
   "hatTrim": 1,
   "hatColor": 14
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Rose",
  "style": "Crest snapback",
  "id": "hat-district-crest-snapback-rose",
  "values": {
   "hat": 5,
   "hatTrim": 1,
   "hatColor": 8
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Gold",
  "style": "Crest snapback",
  "id": "hat-district-crest-snapback-gold",
  "values": {
   "hat": 5,
   "hatTrim": 1,
   "hatColor": 9
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Ink",
  "style": "Reflective snapback",
  "id": "hat-district-reflective-snapback-ink",
  "values": {
   "hat": 5,
   "hatTrim": 4,
   "hatColor": 1
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Indigo",
  "style": "Reflective snapback",
  "id": "hat-district-reflective-snapback-indigo",
  "values": {
   "hat": 5,
   "hatTrim": 4,
   "hatColor": 16
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Plum",
  "style": "Reflective snapback",
  "id": "hat-district-reflective-snapback-plum",
  "values": {
   "hat": 5,
   "hatTrim": 4,
   "hatColor": 18
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Graphite",
  "style": "Reflective snapback",
  "id": "hat-district-reflective-snapback-graphite",
  "values": {
   "hat": 5,
   "hatTrim": 4,
   "hatColor": 2
  },
  "collection": "Headwear"
 },
 {
  "slot": "hat",
  "name": "Teal",
  "style": "Reflective snapback",
  "id": "hat-district-reflective-snapback-teal",
  "values": {
   "hat": 5,
   "hatTrim": 4,
   "hatColor": 13
  },
  "collection": "Headwear"
 },
 {
  "slot": "bag",
  "name": "Cocoa",
  "style": "Brass daypack",
  "id": "bag-district-brass-daypack-cocoa",
  "values": {
   "bag": 1,
   "bagTrim": 1,
   "bagColor": 19
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Rust",
  "style": "Brass daypack",
  "id": "bag-district-brass-daypack-rust",
  "values": {
   "bag": 1,
   "bagTrim": 1,
   "bagColor": 6
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Olive",
  "style": "Brass daypack",
  "id": "bag-district-brass-daypack-olive",
  "values": {
   "bag": 1,
   "bagTrim": 1,
   "bagColor": 10
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Pine",
  "style": "Brass daypack",
  "id": "bag-district-brass-daypack-pine",
  "values": {
   "bag": 1,
   "bagTrim": 1,
   "bagColor": 11
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Wheat",
  "style": "Brass daypack",
  "id": "bag-district-brass-daypack-wheat",
  "values": {
   "bag": 1,
   "bagTrim": 1,
   "bagColor": 5
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Olive",
  "style": "Trail pack",
  "id": "bag-district-trail-pack-olive",
  "values": {
   "bag": 2,
   "bagTrim": 2,
   "bagColor": 10
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Wheat",
  "style": "Trail pack",
  "id": "bag-district-trail-pack-wheat",
  "values": {
   "bag": 2,
   "bagTrim": 2,
   "bagColor": 5
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Pine",
  "style": "Trail pack",
  "id": "bag-district-trail-pack-pine",
  "values": {
   "bag": 2,
   "bagTrim": 2,
   "bagColor": 11
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Graphite",
  "style": "Trail pack",
  "id": "bag-district-trail-pack-graphite",
  "values": {
   "bag": 2,
   "bagTrim": 2,
   "bagColor": 2
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ink",
  "style": "Trail pack",
  "id": "bag-district-trail-pack-ink",
  "values": {
   "bag": 2,
   "bagTrim": 2,
   "bagColor": 1
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ink",
  "style": "Brass crossbody",
  "id": "bag-district-brass-crossbody-ink",
  "values": {
   "bag": 3,
   "bagTrim": 1,
   "bagColor": 1
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Marine",
  "style": "Brass crossbody",
  "id": "bag-district-brass-crossbody-marine",
  "values": {
   "bag": 3,
   "bagTrim": 1,
   "bagColor": 15
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ivory",
  "style": "Brass crossbody",
  "id": "bag-district-brass-crossbody-ivory",
  "values": {
   "bag": 3,
   "bagTrim": 1,
   "bagColor": 4
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Plum",
  "style": "Brass crossbody",
  "id": "bag-district-brass-crossbody-plum",
  "values": {
   "bag": 3,
   "bagTrim": 1,
   "bagColor": 18
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Pine",
  "style": "Brass crossbody",
  "id": "bag-district-brass-crossbody-pine",
  "values": {
   "bag": 3,
   "bagTrim": 1,
   "bagColor": 11
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Cherry",
  "style": "Glacier sling",
  "id": "bag-district-glacier-sling-cherry",
  "values": {
   "bag": 4,
   "bagTrim": 4,
   "bagColor": 7
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Teal",
  "style": "Glacier sling",
  "id": "bag-district-glacier-sling-teal",
  "values": {
   "bag": 4,
   "bagTrim": 4,
   "bagColor": 13
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Sky",
  "style": "Glacier sling",
  "id": "bag-district-glacier-sling-sky",
  "values": {
   "bag": 4,
   "bagTrim": 4,
   "bagColor": 14
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Rose",
  "style": "Glacier sling",
  "id": "bag-district-glacier-sling-rose",
  "values": {
   "bag": 4,
   "bagTrim": 4,
   "bagColor": 8
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Gold",
  "style": "Glacier sling",
  "id": "bag-district-glacier-sling-gold",
  "values": {
   "bag": 4,
   "bagTrim": 4,
   "bagColor": 9
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Olive",
  "style": "Field pack",
  "id": "bag-district-field-pack-olive",
  "values": {
   "bag": 5,
   "bagTrim": 2,
   "bagColor": 10
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Wheat",
  "style": "Field pack",
  "id": "bag-district-field-pack-wheat",
  "values": {
   "bag": 5,
   "bagTrim": 2,
   "bagColor": 5
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Pine",
  "style": "Field pack",
  "id": "bag-district-field-pack-pine",
  "values": {
   "bag": 5,
   "bagTrim": 2,
   "bagColor": 11
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Graphite",
  "style": "Field pack",
  "id": "bag-district-field-pack-graphite",
  "values": {
   "bag": 5,
   "bagTrim": 2,
   "bagColor": 2
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ink",
  "style": "Field pack",
  "id": "bag-district-field-pack-ink",
  "values": {
   "bag": 5,
   "bagTrim": 2,
   "bagColor": 1
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Marine",
  "style": "Signal medic pack",
  "id": "bag-district-signal-medic-pack-marine",
  "values": {
   "bag": 6,
   "bagTrim": 3,
   "bagColor": 15
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Cherry",
  "style": "Signal medic pack",
  "id": "bag-district-signal-medic-pack-cherry",
  "values": {
   "bag": 6,
   "bagTrim": 3,
   "bagColor": 7
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Pine",
  "style": "Signal medic pack",
  "id": "bag-district-signal-medic-pack-pine",
  "values": {
   "bag": 6,
   "bagTrim": 3,
   "bagColor": 11
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Rust",
  "style": "Signal medic pack",
  "id": "bag-district-signal-medic-pack-rust",
  "values": {
   "bag": 6,
   "bagTrim": 3,
   "bagColor": 6
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ink",
  "style": "Signal medic pack",
  "id": "bag-district-signal-medic-pack-ink",
  "values": {
   "bag": 6,
   "bagTrim": 3,
   "bagColor": 1
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Cherry",
  "style": "Club duffel",
  "id": "bag-district-club-duffel-cherry",
  "values": {
   "bag": 7,
   "bagTrim": 3,
   "bagColor": 7
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Teal",
  "style": "Club duffel",
  "id": "bag-district-club-duffel-teal",
  "values": {
   "bag": 7,
   "bagTrim": 3,
   "bagColor": 13
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Sky",
  "style": "Club duffel",
  "id": "bag-district-club-duffel-sky",
  "values": {
   "bag": 7,
   "bagTrim": 3,
   "bagColor": 14
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Rose",
  "style": "Club duffel",
  "id": "bag-district-club-duffel-rose",
  "values": {
   "bag": 7,
   "bagTrim": 3,
   "bagColor": 8
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Gold",
  "style": "Club duffel",
  "id": "bag-district-club-duffel-gold",
  "values": {
   "bag": 7,
   "bagTrim": 3,
   "bagColor": 9
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Ink",
  "style": "Ice hydration pack",
  "id": "bag-district-ice-hydration-pack-ink",
  "values": {
   "bag": 8,
   "bagTrim": 4,
   "bagColor": 1
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Indigo",
  "style": "Ice hydration pack",
  "id": "bag-district-ice-hydration-pack-indigo",
  "values": {
   "bag": 8,
   "bagTrim": 4,
   "bagColor": 16
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Plum",
  "style": "Ice hydration pack",
  "id": "bag-district-ice-hydration-pack-plum",
  "values": {
   "bag": 8,
   "bagTrim": 4,
   "bagColor": 18
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Graphite",
  "style": "Ice hydration pack",
  "id": "bag-district-ice-hydration-pack-graphite",
  "values": {
   "bag": 8,
   "bagTrim": 4,
   "bagColor": 2
  },
  "collection": "Bags"
 },
 {
  "slot": "bag",
  "name": "Teal",
  "style": "Ice hydration pack",
  "id": "bag-district-ice-hydration-pack-teal",
  "values": {
   "bag": 8,
   "bagTrim": 4,
   "bagColor": 13
  },
  "collection": "Bags"
 },
 {
  "slot": "glasses",
  "name": "Rose quartz",
  "style": "Round frames",
  "id": "glasses-district-round-frames-rose-quartz",
  "values": {
   "glasses": 1,
   "lens": 1
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Polar blue",
  "style": "Round frames",
  "id": "glasses-district-round-frames-polar-blue",
  "values": {
   "glasses": 1,
   "lens": 2
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Amber smoke",
  "style": "Round frames",
  "id": "glasses-district-round-frames-amber-smoke",
  "values": {
   "glasses": 1,
   "lens": 3
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Jade mirror",
  "style": "Round frames",
  "id": "glasses-district-round-frames-jade-mirror",
  "values": {
   "glasses": 1,
   "lens": 4
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Rose quartz",
  "style": "Square frames",
  "id": "glasses-district-square-frames-rose-quartz",
  "values": {
   "glasses": 2,
   "lens": 1
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Polar blue",
  "style": "Square frames",
  "id": "glasses-district-square-frames-polar-blue",
  "values": {
   "glasses": 2,
   "lens": 2
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Amber smoke",
  "style": "Square frames",
  "id": "glasses-district-square-frames-amber-smoke",
  "values": {
   "glasses": 2,
   "lens": 3
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Jade mirror",
  "style": "Square frames",
  "id": "glasses-district-square-frames-jade-mirror",
  "values": {
   "glasses": 2,
   "lens": 4
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Rose quartz",
  "style": "Shades",
  "id": "glasses-district-shades-rose-quartz",
  "values": {
   "glasses": 3,
   "lens": 1
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Polar blue",
  "style": "Shades",
  "id": "glasses-district-shades-polar-blue",
  "values": {
   "glasses": 3,
   "lens": 2
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Amber smoke",
  "style": "Shades",
  "id": "glasses-district-shades-amber-smoke",
  "values": {
   "glasses": 3,
   "lens": 3
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Jade mirror",
  "style": "Shades",
  "id": "glasses-district-shades-jade-mirror",
  "values": {
   "glasses": 3,
   "lens": 4
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Rose quartz",
  "style": "Aviators",
  "id": "glasses-district-aviators-rose-quartz",
  "values": {
   "glasses": 4,
   "lens": 1
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Polar blue",
  "style": "Aviators",
  "id": "glasses-district-aviators-polar-blue",
  "values": {
   "glasses": 4,
   "lens": 2
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Amber smoke",
  "style": "Aviators",
  "id": "glasses-district-aviators-amber-smoke",
  "values": {
   "glasses": 4,
   "lens": 3
  },
  "collection": "Eyewear"
 },
 {
  "slot": "glasses",
  "name": "Jade mirror",
  "style": "Aviators",
  "id": "glasses-district-aviators-jade-mirror",
  "values": {
   "glasses": 4,
   "lens": 4
  },
  "collection": "Eyewear"
 },
 {
  "slot": "head",
  "name": "Bordeaux",
  "style": "Quiff / Bun",
  "id": "head-district-quiff-bun-bordeaux",
  "values": {
   "head": 1,
   "hairColor": 14
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Seafoam",
  "style": "Quiff / Bun",
  "id": "head-district-quiff-bun-seafoam",
  "values": {
   "head": 1,
   "hairColor": 15
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Midnight",
  "style": "Quiff / Bun",
  "id": "head-district-quiff-bun-midnight",
  "values": {
   "head": 1,
   "hairColor": 16
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Lilac",
  "style": "Quiff / Bun",
  "id": "head-district-quiff-bun-lilac",
  "values": {
   "head": 1,
   "hairColor": 17
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Bordeaux",
  "style": "Curls / Ponytail",
  "id": "head-district-curls-ponytail-bordeaux",
  "values": {
   "head": 2,
   "hairColor": 14
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Seafoam",
  "style": "Curls / Ponytail",
  "id": "head-district-curls-ponytail-seafoam",
  "values": {
   "head": 2,
   "hairColor": 15
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Midnight",
  "style": "Curls / Ponytail",
  "id": "head-district-curls-ponytail-midnight",
  "values": {
   "head": 2,
   "hairColor": 16
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Lilac",
  "style": "Curls / Ponytail",
  "id": "head-district-curls-ponytail-lilac",
  "values": {
   "head": 2,
   "hairColor": 17
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Bordeaux",
  "style": "Undercut / Pixie",
  "id": "head-district-undercut-pixie-bordeaux",
  "values": {
   "head": 4,
   "hairColor": 14
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Seafoam",
  "style": "Undercut / Pixie",
  "id": "head-district-undercut-pixie-seafoam",
  "values": {
   "head": 4,
   "hairColor": 15
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Midnight",
  "style": "Undercut / Pixie",
  "id": "head-district-undercut-pixie-midnight",
  "values": {
   "head": 4,
   "hairColor": 16
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Lilac",
  "style": "Undercut / Pixie",
  "id": "head-district-undercut-pixie-lilac",
  "values": {
   "head": 4,
   "hairColor": 17
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Bordeaux",
  "style": "Spikes / Double buns",
  "id": "head-district-spikes-double-buns-bordeaux",
  "values": {
   "head": 5,
   "hairColor": 14
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Seafoam",
  "style": "Spikes / Double buns",
  "id": "head-district-spikes-double-buns-seafoam",
  "values": {
   "head": 5,
   "hairColor": 15
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Midnight",
  "style": "Spikes / Double buns",
  "id": "head-district-spikes-double-buns-midnight",
  "values": {
   "head": 5,
   "hairColor": 16
  },
  "collection": "Hair"
 },
 {
  "slot": "head",
  "name": "Lilac",
  "style": "Spikes / Double buns",
  "id": "head-district-spikes-double-buns-lilac",
  "values": {
   "head": 5,
   "hairColor": 17
  },
  "collection": "Hair"
 },
 {
  "id": "top-studio-32-15",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Marine",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-7",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Cherry",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-11",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Pine",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-1",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Ink",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-13",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Teal",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-18",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Plum",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-16",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Indigo",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-32-19",
  "slot": "top",
  "style": "Crane souvenir jacket",
  "name": "Cocoa",
  "values": {
   "top": 0,
   "fabric": 32,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-14",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Sky",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-6",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Rust",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-9",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Gold",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-13",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Teal",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-7",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Cherry",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-12",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Mint",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 12
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-17",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Violet",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 17
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-33-3",
  "slot": "top",
  "style": "Glacier puffer",
  "name": "Fog",
  "values": {
   "top": 2,
   "fabric": 33,
   "topColor": 3
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-15",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Marine",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-1",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Ink",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-7",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Cherry",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-11",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Pine",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-18",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Plum",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-4",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Ivory",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-2",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Graphite",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-34-19",
  "slot": "top",
  "style": "Admiral pea coat",
  "name": "Cocoa",
  "values": {
   "top": 7,
   "fabric": 34,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-1",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Ink",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-16",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Indigo",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-18",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Plum",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-11",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Pine",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-15",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Marine",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-7",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Cherry",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-2",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Graphite",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-35-17",
  "slot": "top",
  "style": "Skeleton hoodie",
  "name": "Violet",
  "values": {
   "top": 2,
   "fabric": 35,
   "topColor": 17
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-7",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Cherry",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-6",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Rust",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-15",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Marine",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-13",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Teal",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-9",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Gold",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-11",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Pine",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-16",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Indigo",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-36-1",
  "slot": "top",
  "style": "Grand Prix jacket",
  "name": "Ink",
  "values": {
   "top": 4,
   "fabric": 36,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-19",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Cocoa",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-15",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Marine",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-7",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Cherry",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-11",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Pine",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-13",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Teal",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-1",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Ink",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-18",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Plum",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-37-6",
  "slot": "top",
  "style": "Rodeo pearl snap",
  "name": "Rust",
  "values": {
   "top": 3,
   "fabric": 37,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-13",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Teal",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-15",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Marine",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-18",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Plum",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-16",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Indigo",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-1",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Ink",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-11",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Pine",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-2",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Graphite",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-38-17",
  "slot": "top",
  "style": "Sunset surf tank",
  "name": "Violet",
  "values": {
   "top": 5,
   "fabric": 38,
   "topColor": 17
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-4",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Ivory",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-14",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Sky",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-12",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Mint",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 12
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-8",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Rose",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 8
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-3",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Fog",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 3
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-20",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Sand",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 20
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-9",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Gold",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-39-13",
  "slot": "top",
  "style": "Sailor collar tee",
  "name": "Teal",
  "values": {
   "top": 1,
   "fabric": 39,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-15",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Marine",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-1",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Ink",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-7",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Cherry",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-11",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Pine",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-18",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Plum",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-4",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Ivory",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-2",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Graphite",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-22-19",
  "slot": "legs",
  "style": "Admiral trousers",
  "name": "Cocoa",
  "values": {
   "legs": 3,
   "legFabric": 22,
   "legColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-1",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Ink",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-16",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Indigo",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-18",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Plum",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-11",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Pine",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-15",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Marine",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-7",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Cherry",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-2",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Graphite",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-23-17",
  "slot": "legs",
  "style": "Skeleton joggers",
  "name": "Violet",
  "values": {
   "legs": 2,
   "legFabric": 23,
   "legColor": 17
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-7",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Cherry",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-6",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Rust",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-15",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Marine",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-13",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Teal",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-9",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Gold",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-11",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Pine",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-16",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Indigo",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-24-1",
  "slot": "legs",
  "style": "Grand Prix leathers",
  "name": "Ink",
  "values": {
   "legs": 2,
   "legFabric": 24,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-19",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Cocoa",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-15",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Marine",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-7",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Cherry",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-11",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Pine",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-13",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Teal",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-1",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Ink",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-18",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Plum",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-25-6",
  "slot": "legs",
  "style": "Rodeo jeans",
  "name": "Rust",
  "values": {
   "legs": 0,
   "legFabric": 25,
   "legColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-4",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Ivory",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-1",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Ink",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-15",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Marine",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-7",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Cherry",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-11",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Pine",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-3",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Fog",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 3
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-16",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Indigo",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-40-19",
  "slot": "top",
  "style": "Dojo wrap gi",
  "name": "Cocoa",
  "values": {
   "top": 7,
   "fabric": 40,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-4",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Ivory",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-1",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Ink",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-7",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Cherry",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-13",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Teal",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-15",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Marine",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-11",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Pine",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-19",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Cocoa",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-41-18",
  "slot": "top",
  "style": "Bistro chef coat",
  "name": "Plum",
  "values": {
   "top": 7,
   "fabric": 41,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-4",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Ivory",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-6",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Rust",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-1",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Ink",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-14",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Sky",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-13",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Teal",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-15",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Marine",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-16",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Indigo",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-42-9",
  "slot": "top",
  "style": "Orbital pressure suit",
  "name": "Gold",
  "values": {
   "top": 2,
   "fabric": 42,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-4",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Ivory",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-7",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Cherry",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-15",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Marine",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-11",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Pine",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-14",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Sky",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-9",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Gold",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-1",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Ink",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-43-13",
  "slot": "top",
  "style": "Ballpark jersey",
  "name": "Teal",
  "values": {
   "top": 5,
   "fabric": 43,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-19",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Cocoa",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-6",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Rust",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-1",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Ink",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-11",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Pine",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-15",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Marine",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-18",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Plum",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-5",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Wheat",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 5
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-44-7",
  "slot": "top",
  "style": "Shearling rider",
  "name": "Cherry",
  "values": {
   "top": 4,
   "fabric": 44,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-7",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Cherry",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-1",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Ink",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-11",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Pine",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-18",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Plum",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-15",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Marine",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-16",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Indigo",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-13",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Teal",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-45-19",
  "slot": "top",
  "style": "King of cards waistcoat",
  "name": "Cocoa",
  "values": {
   "top": 4,
   "fabric": 45,
   "topColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-1",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Ink",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-9",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Gold",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-6",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Rust",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-11",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Pine",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-15",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Marine",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-18",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Plum",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-13",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Teal",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-46-4",
  "slot": "top",
  "style": "Tiger club hoodie",
  "name": "Ivory",
  "values": {
   "top": 2,
   "fabric": 46,
   "topColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-1",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Ink",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-16",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Indigo",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-15",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Marine",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-18",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Plum",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-11",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Pine",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-7",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Cherry",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-13",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Teal",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "top-studio-47-2",
  "slot": "top",
  "style": "Electric tour tee",
  "name": "Graphite",
  "values": {
   "top": 1,
   "fabric": 47,
   "topColor": 2
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-4",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Ivory",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-1",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Ink",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-15",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Marine",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-7",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Cherry",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-11",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Pine",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-3",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Fog",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 3
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-16",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Indigo",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-26-19",
  "slot": "legs",
  "style": "Dojo drawstring pants",
  "name": "Cocoa",
  "values": {
   "legs": 0,
   "legFabric": 26,
   "legColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-4",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Ivory",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-1",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Ink",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-7",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Cherry",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-13",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Teal",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-15",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Marine",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-11",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Pine",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-19",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Cocoa",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 19
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-27-18",
  "slot": "legs",
  "style": "Bistro check trousers",
  "name": "Plum",
  "values": {
   "legs": 3,
   "legFabric": 27,
   "legColor": 18
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-4",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Ivory",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-6",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Rust",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 6
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-1",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Ink",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-14",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Sky",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-13",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Teal",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-15",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Marine",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-16",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Indigo",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 16
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-28-9",
  "slot": "legs",
  "style": "Orbital insulated pants",
  "name": "Gold",
  "values": {
   "legs": 6,
   "legFabric": 28,
   "legColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-4",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Ivory",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 4
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-7",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Cherry",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 7
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-15",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Marine",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 15
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-11",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Pine",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 11
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-14",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Sky",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 14
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-9",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Gold",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 9
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-1",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Ink",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 1
  },
  "collection": "Studio"
 },
 {
  "id": "legs-studio-29-13",
  "slot": "legs",
  "style": "Ballpark pinstripes",
  "name": "Teal",
  "values": {
   "legs": 2,
   "legFabric": 29,
   "legColor": 13
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-1",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Ink",
  "values": {
   "gloves": 1,
   "gloveColor": 1,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-2",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Graphite",
  "values": {
   "gloves": 1,
   "gloveColor": 2,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-4",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Ivory",
  "values": {
   "gloves": 1,
   "gloveColor": 4,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-6",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Rust",
  "values": {
   "gloves": 1,
   "gloveColor": 6,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-7",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Cherry",
  "values": {
   "gloves": 1,
   "gloveColor": 7,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-11",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Pine",
  "values": {
   "gloves": 1,
   "gloveColor": 11,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-13",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Teal",
  "values": {
   "gloves": 1,
   "gloveColor": 13,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-1-15",
  "slot": "gloves",
  "style": "Track fingerless",
  "name": "Marine",
  "values": {
   "gloves": 1,
   "gloveColor": 15,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-1",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Ink",
  "values": {
   "gloves": 2,
   "gloveColor": 1,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-2",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Graphite",
  "values": {
   "gloves": 2,
   "gloveColor": 2,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-4",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Ivory",
  "values": {
   "gloves": 2,
   "gloveColor": 4,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-6",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Rust",
  "values": {
   "gloves": 2,
   "gloveColor": 6,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-7",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Cherry",
  "values": {
   "gloves": 2,
   "gloveColor": 7,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-11",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Pine",
  "values": {
   "gloves": 2,
   "gloveColor": 11,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-13",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Teal",
  "values": {
   "gloves": 2,
   "gloveColor": 13,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-2-15",
  "slot": "gloves",
  "style": "Armored gloves",
  "name": "Marine",
  "values": {
   "gloves": 2,
   "gloveColor": 15,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-1",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Ink",
  "values": {
   "gloves": 3,
   "gloveColor": 1,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-2",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Graphite",
  "values": {
   "gloves": 3,
   "gloveColor": 2,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-4",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Ivory",
  "values": {
   "gloves": 3,
   "gloveColor": 4,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-6",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Rust",
  "values": {
   "gloves": 3,
   "gloveColor": 6,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-7",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Cherry",
  "values": {
   "gloves": 3,
   "gloveColor": 7,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-11",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Pine",
  "values": {
   "gloves": 3,
   "gloveColor": 11,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-13",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Teal",
  "values": {
   "gloves": 3,
   "gloveColor": 13,
   "gloveTrim": 3
  },
  "collection": "Studio"
 },
 {
  "id": "gloves-studio-3-15",
  "slot": "gloves",
  "style": "Padded work gloves",
  "name": "Marine",
  "values": {
   "gloves": 3,
   "gloveColor": 15,
   "gloveTrim": 3
  },
  "collection": "Studio"
 }
]
const index=new Map(catalog.map(it=>[it.id,it]))
const empty={taser:{taser:0},cuffs:{cuffs:0},head:{head:1,hairColor:0,cut:0},top:{top:8,fabric:0,topColor:0},legs:{legs:8,legColor:0,legFabric:0},hat:{hat:0,hatColor:0,hatTrim:0},bag:{bag:0,bagColor:0,bagTrim:0},shoes:{shoes:0,shoeColor:0,shoeTrim:0},gloves:{gloves:0,gloveColor:0,gloveTrim:0},glasses:{glasses:0,lens:0}}
function equip(input,id){
 const item=index.get(id)
 if(!item)throw new RangeError('Unknown wardrobe ID '+id)
 return {...clean(input),...empty[item.slot],...item.values}
}
function remove(input,slot){
 if(!Object.prototype.hasOwnProperty.call(empty,slot))throw new RangeError('Unknown slot '+slot)
 return {...clean(input),...empty[slot]}
}
function basics(body=0){return clean({...baseLooks,body})}
// Restore only the requested slot from an earlier saved appearance.
function restore(input,slot,previous){
 if(!Object.prototype.hasOwnProperty.call(empty,slot))throw new RangeError('Unknown slot '+slot)
 const next=clean(input),saved=clean(previous)
 for(const k of Object.keys(empty[slot]))next[k]=saved[k]
 return next
}

function sheet(o,exp="auto"){
 const out=create(168,2016),g=out.getContext('2d'),temp=create(336,504)
 g.imageSmoothingQuality='high'
 for(let i=0;i<8;i++)g.drawImage(draw(temp,o,i,exp),0,i*252,168,252)
 return out
}
return {seatTrack,seatClips,assertMotionRates,diveCue,renderFrame,motionPage,pageLayout,diveTrack,playbackFPS,playAt,sampleTime,timing,createPlayback,JUMP,jumpHeight,skeleton,bone,roles,uniform,drawKit,ready,draw,animate,expressions,pantry,portrait,motions,motionSheet,canRun:true,colors,clean,sheet,order,limits,catalog,equip,remove,restore,basics}
})()
