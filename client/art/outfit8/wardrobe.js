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
      const j=angle|0,s=[0,.71,1,.71,0][j],x=9*s,w=18+24*s;
      const slide=grad(0,-30,0,-14,'#90a4b1','#49627a','#273648','#162738');
      box(-6,-17,13,24,3,'#283645',ink);
      box(x-w/2,-29,w,17,3,slide,'#132131');
      line(x-w/2+3,-26,x+w/2-3,-26,1.8,'#9aafbf');
      if (s>.1) {
       box(x+w/2-5,-27,7,12,2,'#eb9e3f','#633e24');
       box(x+w/2,-25,2,8,1,'#ffd19a');
       for(let i=0;i<3;i++)line(x-w/2+4+3*i,-22,x-w/2+4+3*i,-17,1,'#8da2b4')
      }
      if (j===0||j===4){
       const d=j===0?1:-1;
       oval(d,-21,7,8,j===0?'#eb9e3f':'#455a72',ink);
       oval(d,-21,4,5,j===0?'#372f2a':'#202d3a');
      }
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
globalThis.drawExpression=function drawExpression(g,H,j,expression,skin,patch){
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
   else {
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
globalThis.Wardrobe=(()=>{
const anchors=[[[150,144,107,193,258],[148,143,111,192,258],[147,136,111,183,258],[144,138,110,190,258],[150,140,108,192,258]],[[151,132,113,189,236],[154,128,125,193,236],[167,128,140,194,236],[151,149,118,190,235],[150,147,112,188,234]],[[150,134,107,193,251],[145,130,111,190,251],[151,125,123,189,251],[146,127,105,187,251],[148,129,106,193,251]],[[150,128,114,185,229],[149,128,119,185,229],[161,125,139,194,228],[152,125,125,189,226],[150,128,114,186,228]],[[150,130,109,191,261],[149,127,110,194,260],[157,119,124,192,260],[150,119,110,189,259],[150,120,110,190,261]],[[150,132,110,190,249],[158,132,118,200,249],[173,129,136,201,248],[154,129,122,199,247],[149,143,111,189,249]],[[151,134,106,196,260],[148,130,112,194,260],[150,127,120,184,260],[149,124,109,192,259],[149,125,106,193,260]],[[150,128,106,193,251],[155,128,118,194,250],[159,130,121,182,250],[152,140,113,190,249],[150,140,107,193,252]],[[150,126,108,192,251],[146,123,111,191,250],[150,119,124,185,250],[151,117,109,188,248],[150,119,110,190,249]],[[149,114,113,187,220],[150,115,117,188,220],[156,117,127,183,221],[151,117,118,185,221],[150,116,116,184,220]],[[150,130,109,191,250],[149,127,114,189,250],[150,121,118,185,249],[149,121,109,185,249],[149,121,109,191,249]],[[150,119,112,188,220],[152,119,121,189,220],[152,119,125,182,221],[152,117,121,188,221],[150,119,113,187,221]],[[150,131,111,189,240],[141,128,109,185,240],[148,122,120,183,239],[149,124,113,186,238],[149,127,109,189,239]],[[150,128,111,188,232],[151,126,122,190,232],[159,126,122,185,232],[154,139,118,184,232],[150,140,113,187,232]],[[150,136,107,193,261],[149,132,115,193,261],[160,128,128,194,260],[153,130,114,192,260],[150,132,107,193,260]],[[151,121,109,192,236],[155,119,117,195,236],[165,120,130,195,236],[155,129,111,188,234],[150,133,109,190,235]]];
const order=['S','SE','E','NE','N','NW','W','SW'];
const base=globalThis.DISTRICT_ASSETS||new URL('assets/',document.currentScript.src||document.baseURI).href
const create=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16))
const opts=(s)=>[['Original',null],...s.split(' ').map(x=>[x.split('-')[0],'#'+x.split('-')[1]])]
const dye=opts('Ink-282934 Graphite-545a63 Fog-abb2b1 Ivory-eee0c8 Wheat-b99061 Rust-c96032 Cherry-a52d39 Rose-e3949b Gold-dea538 Olive-858344 Pine-28573e Mint-8ebfa4 Teal-1d8b95 Sky-65a8db Marine-354f83 Indigo-494071 Violet-8964a5 Plum-763956 Cocoa-6b4537 Sand-d8bd88')
const colors={topColor:dye,legColor:dye,shoeColor:dye,hatColor:dye,bagColor:dye,gloveColor:dye,hairColor:opts('Onyx-241f22 Espresso-472d29 Auburn-823d2b Copper-b6532b Chestnut-84583f Honey-cd9147 Blonde-e2bd78 Platinum-e6d8bd Silver-afa9a8 Snow-ece7db Lavender-86699d Cyan-358c99 Pink-c36588 Bordeaux-6f233e Seafoam-60b7a1 Midnight-243551 Lilac-d2a1d3'),skin:opts('Porcelain-ffdbbd Peach-f9bc89 Golden-e4a168 Almond-c58652 Bronze-ab683f Chestnut-894f32 Mocha-693f2b Umber-4a2c23')}
const limits={taser:2,cuffs:2,wear:4,body:2,head:8,top:13,legs:13,hat:10,shoes:9,gloves:4,glasses:5,bag:9,fabric:32,legFabric:22,hatTrim:5,bagTrim:5,lens:5,gloveTrim:3,shoeTrim:3}
for(const k in colors)limits[k]=colors[k].length
function clean(input){
 const out={}
 for(const k in limits){let n=input&&input[k];out[k]=Number.isInteger(n)&&n>=0&&n<limits[k]?n:0}

 // Individual garment levels survive every pose and cached piece.
 for(const key of ['shirtWear','pantsWear','shoeWear']){
  if(Number.isInteger(input?.[key]))out[key]=Math.max(0,Math.min(3,input[key]))
 }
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
const ready=Promise.all(Array.from({length:16},async(_,k)=>{
 const [image,map]=await Promise.all([load(k+'.webp'),load(k+'.png')])
 let canvas=create(1500,600),ctx=canvas.getContext('2d')
 ctx.drawImage(map,0,0)
 let ids=ctx.getImageData(0,0,1500,600).data
 let mask=new Uint8Array(900000)
 for(let i=0;i<mask.length;i++)mask[i]=ids[4*i]
 sprites[k]={image,mask}
}))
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
  if(upper){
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
   if(trim===1){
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
 const marks=row===0&&o.hairColor>=14?globalThis.districtDyeMarks(k,j):null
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
   const l=.29*d[i]+.58*d[i+1]+.13*d[i+2],n=norm[id]||90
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
 function makeFace(expr){
   if(faces.has(expr))return faces.get(expr)
   const head=canvas(),g=head.getContext('2d')
   g.save();g.translate(neckX,179)
 g.scale(mult,mult);g.translate(-hx,-hy)
 g.save()
 if(!hd&&o.hat)hatClip(g,H,j,o.hat)
 const patch=piece(H,j,0,o)
 g.drawImage(patch,0,0)
 if(expr!=='neutral')drawExpression(g,H,j,expr,colors.skin[o.skin][1],patch)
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
  const panel=upper(T,4,topLook)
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
 const result={fore,upperShade,makeFace,lips,torso,legs,flat,arm:upperTex,palm,sx,ex,wx,tw,legParts,neckX,skin}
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
    if(pull>0){
      g.save()
      g.globalAlpha*=pull
      g.lineCap='round'
      for(const [a,b,color,width] of [[shoulder,elbow,R.upperShade,20],[elbow,wrist,R.fore,17]]){
        g.strokeStyle=color;g.lineWidth=width
        g.beginPath();g.moveTo(...a);g.lineTo(...b);g.stroke()
      }
      g.restore()
    }
    bone(g,R.arm,[R.sx,211],[R.ex,257],shoulder,elbow,19,9,23,sign)
    bone(g,R.arm,[R.ex,257],[R.wx,293],elbow,wrist,10,-4,23,sign)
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
    // Interpolating the grip angle avoids an atan2 wrap as the palm crosses the elbow.
    const start=clamp(Math.atan2(e0-x0,y0-246),-1.4,1.4)
    g.rotate(off?mix(start,tilt-.72*u+.68*s*v,reach):start+tilt*.45)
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
 [.112, 113,.54, -25, 48, 92,  0,35,-13,146,-49,122],
 [.153, 132,.66,  -9, 39, 74, -9,35, 55,157, 73,122],
 [.192, 168,.86,   0,  2, 90,-41,40,100,190,136,179],
 [.248, 197,1.09,  0,-39,127,-95,95,124,229,166,240],
 [.313, 203,1.33,  0,-67,164,-128,157,134,227,175,240],
 [.382, 177,1.54,  0,-73,166,-137,194,133,182,177,185],
 [.440, 119,1.70,  0,-74,130,-130,170,132,102,175,93],
 [.491,  64,1.72,  0,-73, 76,-124,128,123,47,157,17],
 [.529,  33,1.52,  0,-73, 29,-125, 83,103,21,143,17],
 [.565,  42,1.45,  0,-75, 30,-135, 45, 99,26,139,17],
 [.600,  36,1.476, 0,-76, 30,-139, 36, 96,22,136,17],
 [.659,  36,1.476, 0,-76, 30,-139, 36, 96,22,136,17],
 [.727,  49,1.22, -6,-63, 28,-125, 36, 81,44,114,17],
 [.783,  85,1.01,-12,-27, 24, -91, 36, 62,84, 91,46],
 [.835, 108,.78, -20, 14, 48, -42, 36, 43,119,82,91],
 [.885, 120,.52, -22, 45, 82,  -8, 35, 29,135,48,99],
 [.950, 168,.14,  -8, 23, 94,   0, 35,  9,127,15,89],
 [1,    182,0,     0,  0,102,   0, 35,  0,122, 0,84]
]
function recordGripMuzzle(g,j){
 // Local barrel center on the muzzle face. Read the final camera and hand transform.
 const m=g.getTransform(), x=[1,25.91,32,25.91,-1][j], y=-21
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
 const prop=armed?'pistol':(['axe','knuckles','pipe','bat'].includes(movement?.weapon)?movement.weapon:null)
 const down=band(.484,.587,.669,.799)
 const reload=armed&&Number.isFinite(movement?.reload)?clamp(movement.reload,0,1):0
 const fire=armed&&!reload&&Number.isFinite(movement?.fire)?clamp(movement.fire,0,1):0
 const kick=(rangeEase(fire,0,.17)-rangeEase(fire,.17,.71))*down
 const settle=pulse(fire,.82,.18)*down
 const draw=(rangeEase(reload,.015,.28)-rangeEase(reload,.69,.975))*down
 const reachMag=(rangeEase(reload,.05,.25)-rangeEase(reload,.7,.99))*down
 const dropMag=(rangeEase(reload,.23,.44)-rangeEase(reload,.46,.67))*down
 const insert=pulse(reload,.69,.067)*down
 const wave=crawl==null?0:Math.sin(crawl*Math.PI*2)
 const pull=crawl==null?0:Math.cos(crawl*Math.PI*2)
 const h=at(1)+breath*1.6+pull*pull*4,angle=at(2)-breath*.022-.028*wave*wave,center=at(3)+3*wave-3*kick
 function drawStroke(point,advance,raise=0){
  const d=project(advance,raise),z=project(0,0)
  point[0]+=d[0]-z[0];point[1]+=d[1]-z[1]
 }
 const depth=.32+.29*fold
 const project=(f,z)=>[168+u*f,474-z+depth*v*f]
 const pelvis=project(center,h)
 const forward=Math.sin(angle),rise=Math.cos(angle)
 const fx=u*forward,fy=rise-depth*v*forward
 const roll=side>.999?0:Math.atan2(fx,fy)
 const c=Math.cos(roll),s=Math.sin(roll)
 const axialScale=side>.999?fy:Math.hypot(fx,fy)
 const spine=(x,y)=>[pelvis[0]+c*x-s*y*axialScale,pelvis[1]+s*x+c*y*axialScale]
 const collar=spine(R.neckX-168,-114)
 function torso(){
   if(Math.abs(axialScale)<.005)return
   g.save();g.translate(...pelvis);g.rotate(roll);g.scale(1,axialScale);g.translate(-168,-292)
   g.save();g.beginPath();g.ellipse(168,294,R.tw*.49,20,0,0,6.29);g.clip()
   g.drawImage(R.legs,75,281,190,38,75,281,190,38);g.restore()
   g.drawImage(R.torso,0,0);g.restore()
 }
 function head(){
   const brace=band(.432,.522,.536,.599)
   g.save()
   g.translate(collar[0],collar[1]+Math.max(v,0)*fold*34+8*brace)
   g.rotate(u*(angle*.37+.19*brace-.075*plant));g.scale(1,1-(.075+side*.14)*fold)
   g.translate(-R.neckX,-178);g.drawImage(R.makeFace(p>.477&&p<.553&&expr==='neutral'?'blink':expr),0,0);g.restore()
 }
 function leg(which){
   const q=R.legParts[which<0?0:1],adj=which*near
   const lift=band(.172,.31,.425,.55)
   const bend=band(.011,.111,.128,.191)+band(.82,.889,.899,.995)
   const knee=project(at(4)+adj*(6*speed+15*recover+3*bend),at(5)+adj*(10*speed+10*recover+4*bend)+7*plant)
   const ankle=project(at(6)+adj*(7*speed+24*recover-12*bend),at(7)+adj*(19*lift+8*band(.46,.51,.514,.58))+16*plant*u)
   if(crawl!=null){
    const beat=lowStep(crawl,-which)
    const tuck=(beat.offset+51)/102
    drawStroke(knee,tuck*52,3+beat.lift*.32)
    drawStroke(ankle,beat.offset*.58+17,beat.lift*.53)
    knee[0]+=which*tuck*28*side;knee[1]+=adj*7*tuck
   }
   const hip=project(center,h-13+13*fold)
   hip[0]+=q.ax-168
   knee[0]+=mix(q.knee-168,which*(R.tw*.246+4)*side,set)+which*side*(11*bend+6*recover)
   ankle[0]+=q.footX-168+which*side*(6*set+12*fold)
   hip[1]+=adj*5*u*set;knee[1]+=adj*8*u*set;ankle[1]+=adj*6*u*set
   const toe=band(.145,.34,.72,.91)
   const pitch=u*(1.11*toe+.24*speed+.20*recover)-which*Math.max(0,v)**3*fold*.86
   g.save()
   bone(g,q.layer,[q.ax,305],[q.knee,372],hip,knee,13,13,j===2?38:34)
   bone(g,q.layer,[q.knee,372],[q.footX,439],knee,ankle,15,8,j===2?38:34)
   if(j===0)ankle[1]-=fold*6
   g.translate(...ankle);g.rotate(pitch);g.scale(1,1-.25*fold*side);g.drawImage(q.layer,q.footX-71,431,142,51,-71,-8,142,51)
   g.restore()
 }
 // One solved pivot for the firing hand and magazine well, also while crawling.
 const aimTurn=u*(.13*speed+.34*v*down-.34*kick+.05*settle-.49*draw-.05*insert)
 const gunX=168+u*(202+5*wave-12*kick-20*draw)+[-45,8,0,45,82][j]
 const gunY=474+v*77-30+2*wave-6*kick+1.2*settle-12*draw-3*insert-12*Math.max(0,-v)
 function arm(which){
   const other=which!==near,sign=which*v>0
   const lateral=which*(j===3?mix(v,-v,reach):v)
   const shoulder=spine(lateral*(R.tw*.5+1),-84)
   shoulder[1]+=which*near*reach*u*11
   const w=project(at(10)-(other?8:0)*reach,at(11)+(other?8:-3)*speed)
   const e=project(at(8)-(other?9:0)*reach,at(9)+(other?6:-4)*speed)
   const spread=armed?47:73+12*plant
   const stretch=band(.18,.27,.66,.78)
   const outward=armed?24:1
   e[0]+=lateral*(59+7*reach)+u*stretch*(other?20:27)
   e[1]+=u*stretch*(other?-8:7)-Math.max(0,-v)*reach*13
   w[0]+=lateral*mix(67,spread+outward,reach)+u*stretch*((other?19:39)+11*plant)
   w[1]+=reach*(Math.max(0,v)*(12-16*band(.43,.477,.512,.551))-Math.max(0,-v)*48)
   w[1]+=which*near*u*(9*reach-5*plant)
   e[1]+=which*near*u*(12*reach-4*plant)
   if(j===1&&!other){
    e[1]+=17*stretch
    w[1]+=22*stretch
   }
   if(crawl!=null){
    const beat=lowStep(crawl,which)
    const reachDist=beat.offset*(128/184)
    drawStroke(e,.73*reachDist-8,.52*beat.lift)
    drawStroke(w,reachDist-9-(j===0?14:0),.61*beat.lift+(j===0?6:0))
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
       e[0]+=down*(u*(11-10*kick-15*draw)+[4,38,0,8,8][j])
       e[1]-=down*(2*kick+3*draw)
     }else{
       // Brace between steps. During a reload the free hand pulls the
       // magazine down and in, then reseats it at the moving grip.
       const brace=(crawl==null?(j===0||j===4?.29:.56):.16)*down
       w[0]=mix(w[0],gunX-10*u+near*v*5,brace)
       w[1]=mix(w[1],gunY+8,brace)
       const mx=gunX-24*Math.sin(aimTurn)-45*u*dropMag+58*v*dropMag
       const my=gunY+23*Math.cos(aimTurn)+13*dropMag-6*insert
       w[0]=mix(w[0],mx,reachMag);w[1]=mix(w[1],my,reachMag)
       e[0]+=reachMag*(15*u+15*v+[-42,0,0,0,67][j]);e[1]+=reachMag*4
     }
   }else if(prop&&!other){
     w[0]=mix(w[0],168+u*(164+7*wave)+[-83,0,0,46,80][j],down*.8)
     w[1]=mix(w[1],474+v*66-24,down*.8)
   }
   g.save();g.lineCap='round'
   for(const [x,y,c,d] of [[shoulder,e,R.upperShade,21],[e,w,R.fore,18]]){
     g.strokeStyle=c;g.lineWidth=d;g.beginPath();g.moveTo(...x);g.lineTo(...y);g.stroke()
   }
   bone(g,R.arm,[R.sx,211],[R.ex,257],shoulder,e,19,9,23,sign)
   bone(g,R.arm,[R.ex,257],[R.wx,293],e,w,10,-2,23,sign)
   g.translate(...w)
   if(armed&&other&&reload>.18&&reload<.74){
     g.save();g.rotate(aimTurn-.26*u*dropMag)
     g.globalAlpha*=rangeEase(reload,.18,.25)-rangeEase(reload,.66,.74)
     g.fillStyle='#293848';g.fillRect(-7,-33,14,38)
     g.fillStyle='#8194a6';g.fillRect(-4,-32,7,32)
     g.fillStyle='#efa64a';g.fillRect(-6,-34,12,5);g.restore()
   }
   if(prop&&!other)lowWeapon(g,prop,j,p,aimTurn)
   const hand=clamp(Math.atan2(e[0]-w[0],Math.max(7,w[1]-e[1])),-1.5,1.5)
   g.rotate(hand);g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20);g.restore()
 }
 leg(-near);leg(near)
 if(j!==0)arm(-near)
 torso()
 if(j>=3)arm(near)
 head()
 if(j===0)arm(-near)
 if(j<3)arm(near)
}

// These upper-body clips keep the same distance-driven gait as the other actions.
// The clothed sleeve and glove come from the actor's current skeleton. The
// shoulder -> elbow and elbow -> hand tracks use [outward, down, forward] axes.
clip("stow","Stow weapon",10,30)
clip("draw","Draw weapon",11,30)
clip("carry","Carry weapon",12,12,true)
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
     lowWeapon(g,'knuckles',j,p,0)
   }else if(act.weapon==='axe'){
     lowWeapon(g,'axe',j,p,0,true)
   }else drawToy(g,act.weapon,j,p)
 }
 g.restore()
}

function pose(g,o,j,mode,p,expression,movement=null){
 const act=actionAt(mode,p,movement,j)
 const food=intake(mode,p),expr=expressionAt(mode,p,expression,food)
 const R=skeleton(o,j),a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
 const low=mode.includes('crouch')
 const depth=clamp(movement?.low??(low?(mode.endsWith('crouch')?ease(p):1):0),0,1)
 const reloading=mode.startsWith("pistol")&&mode.endsWith("reload")
 const run=mode.includes('run')||!!(act&&movement?.moving&&movement?.run>.5),walk=run||mode.includes('walk')||mode==='strafe'||mode==='retreat'||!!movement?.moving
 const ready=mode.startsWith('pistol'),fist=mode.endsWith('punch'),kick=mode.endsWith('kick')
 const swing=mode==='batswing'||mode==='pipeswing',sling=mode==='slingshot'
 const fall=mode==='death',idle=mode==='idle'&&!depth,stand=mode==='stand'&&!depth
 if(mode.endsWith('crawl'))return divePose(g,R,j,.615,expr,ready,0,p,movement)
 if(mode.endsWith('lowdown')||mode.endsWith('getup')){
   const k=mode.endsWith('getup')?1-p:p
   if(k<=.00001)return pose(g,o,j,depth?(ready?'pistolcrouchidle':'crouchidle'):(ready?'pistolhold':'stand'),0,expression,{low:depth,gait:0,moving:false})
   const start=1-.12*depth
   return divePose(g,R,j,start+(.615-start)*ease(k),expr,ready,0,null,movement)
 }
 if(mode.endsWith('dive')||mode.endsWith('prone')){
  const prone=mode.endsWith('prone')
  if(!prone&&movement?.low>0&&p<.105){
   const down=clamp(movement.low,0,1)
   const enter=p/.105
   return pose(g,o,j,ready?'pistolcrouchidle':'crouchidle',0,expression,{low:down+(1-down)*ease(enter),gait:0,moving:false})
  }
  if(!prone&&(p===0||p===1))return pose(g,o,j,ready?'pistolhold':'stand',0,expression)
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
 const air=movingKick?Math.sin(Math.PI*clamp((p-.085)/.80,0,1))**1.4:0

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
  dip=(food.drink?-1:4)*a+(food.drink?0:1.3*food.hold*Math.sin(p*49))
  lean=u*lift*.47*a
 }
 if(fist||swing)lean+=u*(.13*thrust-.12*wind)
 if(kick)lean-=u*(.095*chamber+.135*extend)
 if(movingKick){
   dip=Math.max(-18,dip-(15+8*speed)*air)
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
   if(depth>0&&!kick){
     paintBentLeg(g,q,hip,knee,ankle,pitch,j===2,j>=3,s!==(j===3?1:-1),depth)
     g.restore();return
   }
   const off=s===1&&j===2
   if(off)g.globalAlpha=.99
   bone(g,q.layer,[q.ax,305],[q.knee,372],hip,knee,8,12,j===2?39:33)
   bone(g,q.layer,[q.knee,372],[q.footX,439],knee,ankle,14,7,j===2?39:33)
   g.translate(...ankle);g.rotate(pitch)
   g.drawImage(q.layer,q.footX-71,431,142,51,-71,-8,142,51);g.restore()
 }
 if(!idle&&!stand&&!walk&&!kick&&dip<4&&!fall&&depth<=0)g.drawImage(R.legs,0,0)
 else if(!idle&&!stand){
   if(depth){
    g.save();g.translate(sway,dip);g.beginPath();g.ellipse(168,303,R.tw*.51,23,0,0,6.29);g.clip();g.drawImage(R.legs,0,0);g.restore()
   }
   if(j===3||j===4){leg(-1);leg(1)}else{leg(1);leg(-1)}
   g.save();g.beginPath();g.ellipse(168+sway,296+dip,R.tw*.49,18,0,0,6.29);g.clip();g.drawImage(R.legs,65,281,205,34,65+sway,281+dip,205,34);g.restore()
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
     ey-=Math.abs(phase)*5;wy-=Math.abs(phase)*(8+17*speed)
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
   if(fist||kick||swing||sling){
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
     const job=actionPose(act,s,near,j,shoulder,[ex,ey,wx,wy],sn*gaitGain,walk,depth)
     ;[ex,ey,wx,wy]=job.xy;propAngle=job.turn
   }
   if(fall){wx-=drop*35;wy-=drop*37}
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
   let elbow=[ex,ey],wrist=[wx,wy]
   g.save();transform(g,lean,sway,dip)
   if(food||act){
     g.lineCap='round'
     for(const [a,b,color,width] of [[shoulder,elbow,R.upperShade,20],[elbow,wrist,R.fore,17]]){
       g.strokeStyle=color;g.lineWidth=width;g.beginPath();g.moveTo(...a);g.lineTo(...b);g.stroke()
     }
   }
   const sign=s*v>0
   bone(g,R.arm,[R.sx,211],[R.ex,257],shoulder,elbow,19,9,23,sign)
   bone(g,R.arm,[R.ex,257],[R.wx,293],elbow,wrist,10,-4,23,sign)
   g.save();g.translate(wx,wy);g.rotate(propAngle)
   if(item==='pistol')recordGripMuzzle(g,j)
   if(item)drawToy(g,item,j,p)
   g.restore()
   if(act&&!other){
     g.save();g.translate(wx,wy);actionProp(g,act,movement,j,propAngle,p);g.restore()
   }
   if(mealProp){
     const {code,turn,grip,show}=mealProp
     g.save();g.translate(wx,wy);g.rotate(turn);g.globalAlpha*=show
     g.translate(0,-grip);drawMeal(g,code,p,j);g.restore()
   }
   g.translate(wx,wy);if(food)g.scale(.87,.87);g.rotate(clamp(Math.atan2(ex-wx,wy-ey),-1.4,1.4));g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20);g.restore()
 }
 const rear=j>=3
 const drawNear=j===3&&act?.key&&(p<.09||p>.87)?1:near
 if(j!==0)arm(-drawNear)
 g.save();transform(g,lean,sway,dip);g.drawImage(R.torso,0,0);g.restore()
 // Use the depth of the active hand on its arc. The face stays in front
 // during the pass by the temple. The back of the head never hides the windup.
 const beforeHead=rear?!(j===3&&mode==='overthrow'&&p>=.09&&p<.5):mode==='overthrow'&&p>.35&&p<.59&&(j===1||j===2)
 if(beforeHead)arm(drawNear)
 doHead()
 if(j===0)arm(-near)
 if(!beforeHead)arm(drawNear)
 g.restore()
}
function animate(c,input,dir,mode,phase,raw=false,expression="auto",movement=null){
 const o=clean(input),d=((dir%8)+8)%8,j=d>4?8-d:d
 c.width=raw?588:336;c.height=raw?588:504
 c.wardrobeMuzzle=null
 c.actionSocket=null
 const g=c.getContext('2d')
 const zoom=raw?1:(mode==='overthrow'||mode==='toss')?.76:(/(dive|prone|crawl|lowdown|getup)$/.test(mode))?.62:mode==='death'?.73:mode.endsWith('kick')?.86:mode==='batswing'||mode==='pipeswing'?.83:1
 const shift=raw?0:mode.endsWith('lowdown')?ease(phase):mode.endsWith('getup')?1-ease(phase):
  mode.endsWith('dive')?rangeEase(phase,.18,.49)-rangeEase(phase,.75,.95):mode.endsWith('prone')||mode.endsWith('crawl')?1:0
 g.translate(c.width/2,474-57*shift);g.scale((d>4?-1:1)*zoom,zoom);g.translate(-168,-474)
 // Mirror BOTH the travel row and the lateral command on west-facing sprites.
 const relative=mode.endsWith('right')?-2:mode.endsWith('left')?2:mode.endsWith('back')?4:0
 let mv=movement
 if(relative||movement?.travel!=null){
   const travel=movement?.travel??((d+relative+8)%8)
   mv={...movement,travel:d>4?(8-travel)%8:travel}
 }
 pose(g,o,j,mode,clamp(phase,0,1),expression,mv)
 return c
}
function motionSheet(input,key,expression="auto"){
 const m=motions[key],c=create(m.frames*m.width,8*m.height),g=c.getContext('2d'),tmp=canvas()
 g.imageSmoothingQuality='high'
 for(let j=0;j<8;j++)for(let i=0;i<m.frames;i++){
  animate(tmp,input,j,key,i/(m.loop?m.frames:m.frames-1),m.width===294,expression)
  g.drawImage(tmp,m.width*i,m.height*j,m.width,m.height)
 }
 return c
}
function draw(c,o,d=0,expression='auto'){return animate(c,o,d,'stand',0,false,expression)}
function portrait(look,expression='neutral',d=0){
 const j=d>4?8-d:d
 const c=create(180,180),g=c.getContext('2d')
 if(d>4){g.translate(180,0);g.scale(-1,1)}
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
 }
]
const index=new Map(catalog.map(it=>[it.id,it]))
const empty={taser:{taser:0},cuffs:{cuffs:0},head:{head:1,hairColor:0},top:{top:8,fabric:0,topColor:0},legs:{legs:8,legColor:0,legFabric:0},hat:{hat:0,hatColor:0,hatTrim:0},bag:{bag:0,bagColor:0,bagTrim:0},shoes:{shoes:0,shoeColor:0,shoeTrim:0},gloves:{gloves:0,gloveColor:0,gloveTrim:0},glasses:{glasses:0,lens:0}}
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
return {skeleton,bone,roles,uniform,drawKit,ready,draw,animate,expressions,pantry,portrait,motions,motionSheet,canRun:true,colors,clean,sheet,order,limits,catalog,equip,remove,restore,basics}
})()
