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
  const dark=shade(base,-.48), trim='#323234', web='#454547', silver='#c3c0ac';
  const shadow='rgba(22,16,19,.32)', shine='rgba(255,248,224,.35)';
  const accent=['','#f3bc61','#dd9a49','#e2b16c','#e1b561','#928765','#f3ecda','#e2dac8','#7ed6be'][type];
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
    g.save();g.setLineDash([1,3]);stroke(d,1,shine);g.restore();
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
    g.restore()
  }
  if(type===3||type===4||type===7)satchel();
  else backpack();
  g.restore();
};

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
  globalThis.drawEyewear = function drawEyewear(g,k,j,style) {
    if (!rims[style] || !style || j===4 || !anchors[k]) return;
    const [l,r,y0,n,f,y1,p,y2,a,b,c,d,e,h,u,v] = anchors[k];
    const round=style===1, shade=style===3, pilot=style===4;
    const [outer,inner,shine]=rims[style];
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
      const shades=shade?['#192332','#29445c','#76a6b8']:pilot?['#392432','#6d3a30','#e29241']:['rgba(65,45,65,.16)','rgba(160,215,233,.07)','rgba(255,241,196,.12)'];
      shades.forEach((col,i)=>tint.addColorStop(i*.5,col));
      g.fillStyle=tint;g.fill();
      stroke(outer,width+.35);stroke(inner,width*.55);g.save();g.clip();
      g.fillStyle=shade||pilot?'rgba(244,251,255,.17)':'rgba(245,252,255,.23)';
      g.beginPath();g.moveTo(-w*.55,-ht);g.lineTo(w*.12,-ht);
      g.lineTo(-w*1.08,ht*.5);g.lineTo(-w*1.1,-ht*.3);g.fill();
      if(shade||pilot) {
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
      // A chunky, brightly colored plastic space toy.
      const facing=Math.max(0,Math.min(4,angle|0)),side=[0,.71,1,.71,0][facing];
      const offset=side*9,w=18+24*side;
      const cyan=grad(0,-31,0,-11,'#7cfff2','#31b2c4','#28708d');
      box(-6,-17,13,24,4,cyan,ink);
      box(offset-w/2,-31,w,20,7,cyan,ink);
      box(offset-w/2+5,-27,w-10,6,3,cream);
      const edge=facing<2?1:-1;
      if(side>.1)box(offset+w/2-7,-29,9,16,3,orange,ink);
      if(side<1) {
        const cap=offset+edge*(w/2-8);
        oval(cap,-21,8-3*side,9.6,facing<2?orange:'#2a8898',ink);
        oval(cap,-22,5-2*side,6,facing<2?'#ffdf77':'#64dfdc');
        oval(cap-1,-25,2,1.5,gloss);
      }
      if(side>.1)oval(offset-5,-18,3,3,orange,ink);
      break;
    }
  }
  g.restore();
};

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
    g.restore();
  };
})();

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

// Stand sprites. Atlas rows contain heads, upper bodies with hands and lower bodies.
globalThis.Wardrobe=(()=>{
const anchors=[[[150,144,107,193,258],[148,143,111,192,258],[147,136,111,183,258],[144,138,110,190,258],[150,140,108,192,258]],[[151,132,113,189,236],[154,128,125,193,236],[167,128,140,194,236],[151,149,118,190,235],[150,147,112,188,234]],[[150,134,107,193,251],[145,130,111,190,251],[151,125,123,189,251],[146,127,105,187,251],[148,129,106,193,251]],[[150,128,114,185,229],[149,128,119,185,229],[161,125,139,194,228],[152,125,125,189,226],[150,128,114,186,228]],[[150,130,109,191,261],[149,127,110,194,260],[157,119,124,192,260],[150,119,110,189,259],[150,120,110,190,261]],[[150,132,110,190,249],[158,132,118,200,249],[173,129,136,201,248],[154,129,122,199,247],[149,143,111,189,249]],[[151,134,106,196,260],[148,130,112,194,260],[150,127,120,184,260],[149,124,109,192,259],[149,125,106,193,260]],[[150,128,106,193,251],[155,128,118,194,250],[159,130,121,182,250],[152,140,113,190,249],[150,140,107,193,252]],[[150,126,108,192,251],[146,123,111,191,250],[150,119,124,185,250],[151,117,109,188,248],[150,119,110,190,249]],[[149,114,113,187,220],[150,115,117,188,220],[156,117,127,183,221],[151,117,118,185,221],[150,116,116,184,220]],[[150,130,109,191,250],[149,127,114,189,250],[150,121,118,185,249],[149,121,109,185,249],[149,121,109,191,249]],[[150,119,112,188,220],[152,119,121,189,220],[152,119,125,182,221],[152,117,121,188,221],[150,119,113,187,221]],[[150,131,111,189,240],[141,128,109,185,240],[148,122,120,183,239],[149,124,113,186,238],[149,127,109,189,239]],[[150,128,111,188,232],[151,126,122,190,232],[159,126,122,185,232],[154,139,118,184,232],[150,140,113,187,232]],[[150,136,107,193,261],[149,132,115,193,261],[160,128,128,194,260],[153,130,114,192,260],[150,132,107,193,260]],[[151,121,109,192,236],[155,119,117,195,236],[165,120,130,195,236],[155,129,111,188,234],[150,133,109,190,235]]];
const order=['S','SE','E','NE','N','NW','W','SW'];
const base=globalThis.DISTRICT_ASSETS||new URL('assets/',document.currentScript.src||document.baseURI).href
const create=(w,h)=>Object.assign(document.createElement('canvas'),{width:w,height:h})
const rgb=s=>[1,3,5].map(i=>parseInt(s.slice(i,i+2),16))
const opts=(s)=>[['Original',null],...s.split(' ').map(x=>[x.split('-')[0],'#'+x.split('-')[1]])]
const dye=opts('Ink-282934 Graphite-545a63 Fog-abb2b1 Ivory-eee0c8 Wheat-b99061 Rust-c96032 Cherry-a52d39 Rose-e3949b Gold-dea538 Olive-858344 Pine-28573e Mint-8ebfa4 Teal-1d8b95 Sky-65a8db Marine-354f83 Indigo-494071 Violet-8964a5 Plum-763956 Cocoa-6b4537 Sand-d8bd88')
const colors={topColor:dye,legColor:dye,shoeColor:dye,hatColor:dye,bagColor:dye,gloveColor:dye,hairColor:opts('Onyx-241f22 Espresso-472d29 Auburn-823d2b Copper-b6532b Chestnut-84583f Honey-cd9147 Blonde-e2bd78 Platinum-e6d8bd Silver-afa9a8 Snow-ece7db Lavender-86699d Cyan-358c99 Pink-c36588'),skin:opts('Porcelain-ffdbbd Peach-f9bc89 Golden-e4a168 Almond-c58652 Bronze-ab683f Chestnut-894f32 Mocha-693f2b Umber-4a2c23')}
const limits={wear:4,body:2,head:8,top:9,legs:9,hat:6,shoes:9,gloves:4,glasses:5,bag:9,fabric:8,legFabric:8}
for(const k in colors)limits[k]=colors[k].length
function clean(input){
 const out={}
 for(const k in limits){let n=input&&input[k];out[k]=Number.isInteger(n)&&n>=0&&n<limits[k]?n:0}

 if(input?.hat==null)out.hat=out.head===0?out.body+1:hatsFor[out.head]
 if(input?.shoes==null)out.shoes=out.legs===8?0:out.legs+1
 if(input?.gloves==null)out.gloves=handsFor[out.top]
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
function piece(k,j,row,o){
 const [start,h]=range[row], fabric=row===1?o.fabric:row===2?o.legFabric:0
 const values=row===0?[o.hairColor,o.hatColor,o.skin]:row===1?[o.topColor,o.gloveColor,o.skin]:[o.legColor,o.shoeColor,o.skin]
 const key=[k,j,row,o.wear,fabric,...values].join(':')
 if(cache.has(key))return cache.get(key)
 const {image,mask}=sprites[k],c=create(300,h),g=c.getContext('2d')
 g.drawImage(image,j*300,start,300,h,0,0,300,h)
 if(o.wear||fabric||values.some(Boolean)){
 const img=g.getImageData(0,0,300,h),d=img.data
 const palette=channel.map(name=>name&&o[name]?rgb(colors[name][o[name]][1]):null),pat=fabric?pattern(fabric):null
 const norm=[0,[71,70,67,59,49,48,57,57,42,40,104,100,60,62,158,169][k],166, [47,136,0,0,0,0,152,147,0,0,0,0,80,80,56,56][k],
 [51,124,122,122,79,79,77,77,42,42,91,91,64,64,64,64][k],k>=14?149:51,[45,76,160,155,42,43,50,57,94,96,86,86,65,65,145,145][k], [57,138,55,55,83,83,137,137,53,53,87,87,74,75,152,152][k]]
 for(let y=0;y<h;y++)for(let x=0;x<300;x++){
  let i=(y*300+x)*4
  if(!d[i+3])continue
  let id=mask[(y+start)*1500+j*300+x],color=palette[id]
  if(color){
   const l=.29*d[i]+.58*d[i+1]+.13*d[i+2],n=norm[id]||90
   const p=Math.min(1,Math.pow(l/n,.84)),b=Math.max(0,(l-n)/(265-n))
   for(let a=0;a<3;a++)d[i+a]=color[a]*p+(255-color[a])*b
  }
  if(o.wear&&(id===4||id===6||id===7)){
    // Position scuffs on the garment, so their placement follows each bone.
    const hash=Math.abs(Math.sin(Math.floor(x/2)*79+Math.floor(y/2)*253.5)*199)
    const grain=hash-Math.floor(hash),factor=o.wear/3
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
 if(cache.size>=90)cache.delete(cache.keys().next().value)
 cache.set(key,c)
 return c
}
const hatsFor=[1,0,0,3,0,0,4,5],handsFor=[1,0,0,0,2,0,1,3,0]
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
function canvas(){return create(336,504)}
function crop(c,x,y,w,h){let result=create(w,h);result.getContext('2d').drawImage(c,-x,-y);return result}
function skeleton(o,j){
 let hash=JSON.stringify(o)+j
 if(rigs.has(hash))return rigs.get(hash)
 const f=o.body,h=o.head,hd=(h===0&&(o.hat===(f?2:1))||h===3&&o.hat===3||h===6&&o.hat===4||h===7&&o.hat===5)
 const H=2*(hd?h:([1,1,2,4,4,5,4,1][h]))+f,T=2*(o.top===8?1:o.top)+f,L=2*(o.legs===8?5:o.legs)+f
 const [hx,hy]=anchors[H][j],[nx,ny,l,r,m]=anchors[T][j],tw=r-l
 const ox=168-(r+l)*.5,neckX=ox+nx
 let torso=canvas(),head=canvas(),pack=canvas(),flat=canvas()
 let g=head.getContext('2d')
 g.save();g.translate(neckX,179)
 const mult=Math.min(1.06,148/hy)
 g.scale(mult,mult);g.translate(-hx,-hy)
 g.save()
 if(!hd&&o.hat)hatClip(g,H,j,o.hat)
 g.drawImage(piece(H,j,0,o),0,0);g.restore()
 if(!hd&&o.hat)wearHat(g,H,j,o.hat,o)
 drawEyewear(g,H,j,o.glasses);g.restore()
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
 const result={head,torso,legs,flat,arm:upperTex,palm,sx,ex,wx,tw,legParts,neckX,skin}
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
function pose(g,o,j,mode,p){
 const R=skeleton(o,j),a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
 const run=mode.includes('run'),walk=run||mode.includes('walk')||mode==='strafe'||mode==='retreat'
 const ready=mode.startsWith('pistol'),fist=mode.endsWith('punch'),kick=mode.endsWith('kick')
 const swing=mode==='batswing'||mode==='pipeswing',sling=mode==='slingshot'
 const fall=mode==='death',idle=mode==='idle',stand=mode==='stand'
 const e=gesturePose(mode,p,j,-1),theta=p*tau*(walk&&(kick||fist)?1.5:1),t=Math.cos(theta),sn=Math.sin(theta)
 const thrust=pulse(p,.5,.31),recoil=pulse(p,.25,.2),wind=pulse(p,.24,.22),rise=pulse(p,.41,.29)
 const drop=fall?Math.min(1,p*1.6)**2:0
 const sideway=mode==='strafe',fw=sideway?v:mode==='retreat'?-u:u
 let sway=walk?4*sn*v:0,dip=e?e.dip:walk?(run?-4:1)+(run?8:4)*Math.cos(2*theta):idle||ready?1.9*Math.cos(theta):0
 let lean=e?e.lean:walk?(run?.105:.027)*u:0,head=e?e.head:0
 if(fist||swing)lean+=u*(.13*thrust-.12*wind)
 if(kick)lean-=.18*u*thrust
 if(ready&&mode==='pistolfire')lean-=.08*u*recoil
 if(fall){dip=31*Math.sin(drop*Math.PI);lean=-.21*Math.sin(drop*Math.PI)}
 g.save()
 if(fall){
  g.translate(168+drop*115+Math.sin(Math.PI*drop)*38,474-drop*53);g.rotate(-drop*Math.PI/2);g.scale(1-drop*.36,1-drop*.455);g.translate(-168,-474)
 }
 function doHead(){
   g.save();transform(g,lean,sway,dip)
   g.translate(R.neckX,178);g.rotate(head);g.translate(-R.neckX,-178)
   g.drawImage(R.head,0,0);g.restore()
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
   let hip=[168+s*h*Math.abs(v)+sway,305+dip],dx=fw*stride*(run?65:45),dz=(sideway?-u:v)*stride*(run?11:9)
   let ankle=[q.footX+dx,439+dz-lift*(run?51:22)],bend=lift*(run?36:17)+Math.max(0,dip)*.67
   let knee=[(hip[0]+ankle[0])/2+bend*u+(q.knee-(q.ax+q.footX)/2)*.55+s*dip*.34*Math.abs(v),(hip[1]+ankle[1])/2-bend*.2]
   let pitch=(walk?lift*.35:0)*u
   if(kick&&s===-1){
    let r=rise*.62+thrust*.38
    knee=[knee[0]+u*r*56+v*10*r,knee[1]-r*89]
    ankle=[ankle[0]*(1-thrust)+(168+111*u-12*v)*thrust,ankle[1]-thrust*139-28*rise]
    pitch=-thrust*.55*u
   }
   g.save()
   const off=s===1&&j===2
   if(off)g.globalAlpha=.99
   bone(g,q.layer,[q.ax,305],[q.knee,372],hip,knee,8,12,j===2?39:33)
   bone(g,q.layer,[q.knee,372],[q.footX,439],knee,ankle,14,7,j===2?39:33)
   g.translate(...ankle);g.rotate(pitch)
   g.drawImage(q.layer,q.footX-71,431,142,51,-71,-8,142,51);g.restore()
 }
 if(!idle&&!stand&&!walk&&!kick&&dip<4&&!fall)g.drawImage(R.legs,0,0)
 else if(!idle&&!stand){
   if(j===3||j===4){leg(-1);leg(1)}else{leg(1);leg(-1)}
   g.save();g.beginPath();g.ellipse(168+sway,296+dip,R.tw*.49,18,0,0,6.29);g.clip();g.drawImage(R.legs,65,281,205,34,65+sway,281+dip,205,34);g.restore()
 }
 const near=j===3?1:-1
 function arm(s){
   let fwd=s===near?-1:1,other=(s!==near)
   const shoulder=[168+s*(R.tw*.5+1)*v,208]
   let wx=168+s*67*v,wy=308,ex=168+s*59*v,ey=260
   let item=null,turn=0,propAngle=0
   if(walk){
     let phase=s*t,amount=run?44:35
     ex+=phase*amount*fw*.64;wx+=phase*amount*fw
     ey-=Math.abs(phase)*5;wy-=Math.abs(phase)*(run?25:8)
     if(run){wx+=32*u;wy-=23+phase*22;ex-=11*u}
     wy+=v*phase*8
   }
   if(e){
     let move=gesturePose(mode,p,j,s);[ex,ey,wx,wy]=move.arm;item=move.prop
     if(item==='bottle')propAngle=-.9*u*Math.sin(p*Math.PI)
   }
   if(fist||kick||swing||sling){
     let push=thrust*(other?.25:1),guard=Math.min(1,rise+thrust)
     if(!other&&(swing||sling))item=sling?'sling':mode==='batswing'?'bat':'pipe'
     ex=ex*(1-guard)+(168+s*46*v+42*u*push)*guard
     ey-=guard*(other?16:40)
     wx+=(168+s*27*v+101*u-wx)*push-wind*55*u
     wy-=guard*(other?65:102)
     if(kick){wx-=u*push*109;wy+=26*guard}
     if(swing){propAngle=(-.8*wind+1.65*thrust)*u+v*(thrust-.4);wx-=push*37*u;wy+=20*guard}
     if(sling&&other){wx=168+u*12;wy=220;ex=168+s*64*v-23*u;ey=232}
   }
   if(ready){
     const reload=mode==='pistolreload'?thrust:0,hit=mode==='pistolbash'?thrust:0
     const fire=mode==='pistolfire'?recoil:0
     if(!other)item='pistol'
     ex=168+s*42*v+(other?18:28)*u;ey=246-14*hit
     wx=168+s*8*v+u*(74+29*hit-33*reload-10*fire-(other?15:0))
     wy=219+(other?9:0)+reload*(other?47:24)-fire*7+hit*6+(walk?sn*3:0)
     propAngle=(reload*.4-fire*.23)*u
   }
   if(fall){wx-=drop*35;wy-=drop*37}
   let elbow=[ex,ey],wrist=[wx,wy]
   g.save();transform(g,lean,sway,dip)
   const sign=s*v>0
   bone(g,R.arm,[R.sx,211],[R.ex,257],shoulder,elbow,19,9,23,sign)
   bone(g,R.arm,[R.ex,257],[R.wx,293],elbow,wrist,10,-4,23,sign)
   g.save();g.translate(wx,wy);g.rotate(propAngle);if(item)drawToy(g,item,j,p);g.restore()
   g.translate(wx,wy);g.rotate(clamp(Math.atan2(ex-wx,wy-ey),-1.4,1.4));g.scale(sign?-1:1,1);g.drawImage(R.palm,-21,-20);g.restore()
 }
 const rear=j>=3
 if(j!==0)arm(-near)
 g.save();transform(g,lean,sway,dip);g.drawImage(R.torso,0,0);g.restore()
 if(rear)arm(near)
 doHead()
 if(j===0)arm(-near)
 if(!rear)arm(near)
 g.restore()
}
function animate(c,input,dir,mode,phase,raw=false){
 const o=clean(input),d=((dir%8)+8)%8,j=d>4?8-d:d
 c.width=raw?588:336;c.height=raw?588:504
 const g=c.getContext('2d')
 const zoom=raw?1:mode==='death'?.73:mode.endsWith('kick')?.86:mode==='batswing'||mode==='pipeswing'?.83:1
 g.translate(c.width/2,474);g.scale((d>4?-1:1)*zoom,zoom);g.translate(-168,-474)
 pose(g,o,j,mode,clamp(phase,0,1))
 return c
}
function motionSheet(input,key){
 const m=motions[key],c=create(m.frames*m.width,8*m.height),g=c.getContext('2d'),tmp=canvas()
 g.imageSmoothingQuality='high'
 for(let j=0;j<8;j++)for(let i=0;i<m.frames;i++){
  animate(tmp,input,j,key,i/(m.loop?m.frames:m.frames-1),m.width===294)
  g.drawImage(tmp,m.width*i,m.height*j,m.width,m.height)
 }
 return c
}
function draw(c,o,d=0){return animate(c,o,d,'stand',0)}

const catalog=[{"id":"top-0-original","slot":"top","name":"Original","style":"Varsity / Bomber","values":{"top":0,"topColor":0,"fabric":0}},{"id":"top-0-night-shift","slot":"top","name":"Night shift","style":"Varsity / Bomber","values":{"top":0,"topColor":1,"fabric":0}},{"id":"top-0-brush-camo","slot":"top","name":"Brush camo","style":"Varsity / Bomber","values":{"top":0,"topColor":10,"fabric":1}},{"id":"top-0-cherry-check","slot":"top","name":"Cherry check","style":"Varsity / Bomber","values":{"top":0,"topColor":7,"fabric":2}},{"id":"top-0-sea-spray","slot":"top","name":"Sea spray","style":"Varsity / Bomber","values":{"top":0,"topColor":13,"fabric":3}},{"id":"top-0-speedway","slot":"top","name":"Speedway","style":"Varsity / Bomber","values":{"top":0,"topColor":15,"fabric":4}},{"id":"top-0-ash-fleck","slot":"top","name":"Ash fleck","style":"Varsity / Bomber","values":{"top":0,"topColor":2,"fabric":5}},{"id":"top-0-wildflower","slot":"top","name":"Wildflower","style":"Varsity / Bomber","values":{"top":0,"topColor":17,"fabric":7}},{"id":"legs-0-original","slot":"legs","name":"Original","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":0,"legFabric":0}},{"id":"legs-0-midnight","slot":"legs","name":"Midnight","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":1,"legFabric":0}},{"id":"legs-0-woodland","slot":"legs","name":"Woodland","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":11,"legFabric":1}},{"id":"legs-0-tattersall","slot":"legs","name":"Tattersall","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":5,"legFabric":2}},{"id":"legs-0-indigo","slot":"legs","name":"Indigo","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":16,"legFabric":0}},{"id":"legs-0-granite","slot":"legs","name":"Granite","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":2,"legFabric":5}},{"id":"legs-0-honeycomb","slot":"legs","name":"Honeycomb","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":15,"legFabric":6}},{"id":"legs-0-summer","slot":"legs","name":"Summer","style":"Cargos / Cuffed jeans","values":{"legs":0,"legColor":13,"legFabric":7}},{"id":"bag-1-original","slot":"bag","name":"Original","style":"Daypack","values":{"bag":1,"bagColor":0}},{"id":"bag-1-jet","slot":"bag","name":"Jet","style":"Daypack","values":{"bag":1,"bagColor":1}},{"id":"bag-1-clay","slot":"bag","name":"Clay","style":"Daypack","values":{"bag":1,"bagColor":6}},{"id":"bag-1-wine","slot":"bag","name":"Wine","style":"Daypack","values":{"bag":1,"bagColor":18}},{"id":"bag-1-amber","slot":"bag","name":"Amber","style":"Daypack","values":{"bag":1,"bagColor":9}},{"id":"bag-1-ranger","slot":"bag","name":"Ranger","style":"Daypack","values":{"bag":1,"bagColor":11}},{"id":"bag-1-ocean","slot":"bag","name":"Ocean","style":"Daypack","values":{"bag":1,"bagColor":13}},{"id":"bag-1-cobalt","slot":"bag","name":"Cobalt","style":"Daypack","values":{"bag":1,"bagColor":15}},{"id":"head-1-original","slot":"head","name":"Original","style":"Quiff / Bun","values":{"head":1,"hairColor":0}},{"id":"head-1-raven","slot":"head","name":"Raven","style":"Quiff / Bun","values":{"head":1,"hairColor":1}},{"id":"head-1-espresso","slot":"head","name":"Espresso","style":"Quiff / Bun","values":{"head":1,"hairColor":2}},{"id":"head-1-copper","slot":"head","name":"Copper","style":"Quiff / Bun","values":{"head":1,"hairColor":4}},{"id":"head-1-golden","slot":"head","name":"Golden","style":"Quiff / Bun","values":{"head":1,"hairColor":7}},{"id":"head-1-silver","slot":"head","name":"Silver","style":"Quiff / Bun","values":{"head":1,"hairColor":9}},{"id":"head-1-orchid","slot":"head","name":"Orchid","style":"Quiff / Bun","values":{"head":1,"hairColor":11}},{"id":"head-1-lagoon","slot":"head","name":"Lagoon","style":"Quiff / Bun","values":{"head":1,"hairColor":12}},{"id":"top-1-original","slot":"top","name":"Original","style":"Stripe tee","values":{"top":1,"topColor":0,"fabric":0}},{"id":"top-1-night-shift","slot":"top","name":"Night shift","style":"Stripe tee","values":{"top":1,"topColor":1,"fabric":0}},{"id":"top-1-brush-camo","slot":"top","name":"Brush camo","style":"Stripe tee","values":{"top":1,"topColor":10,"fabric":1}},{"id":"top-1-cherry-check","slot":"top","name":"Cherry check","style":"Stripe tee","values":{"top":1,"topColor":7,"fabric":2}},{"id":"top-1-sea-spray","slot":"top","name":"Sea spray","style":"Stripe tee","values":{"top":1,"topColor":13,"fabric":3}},{"id":"top-1-speedway","slot":"top","name":"Speedway","style":"Stripe tee","values":{"top":1,"topColor":15,"fabric":4}},{"id":"top-1-ash-fleck","slot":"top","name":"Ash fleck","style":"Stripe tee","values":{"top":1,"topColor":2,"fabric":5}},{"id":"top-1-wildflower","slot":"top","name":"Wildflower","style":"Stripe tee","values":{"top":1,"topColor":17,"fabric":7}},{"id":"legs-1-original","slot":"legs","name":"Original","style":"Cargo shorts","values":{"legs":1,"legColor":0,"legFabric":0}},{"id":"legs-1-midnight","slot":"legs","name":"Midnight","style":"Cargo shorts","values":{"legs":1,"legColor":1,"legFabric":0}},{"id":"legs-1-woodland","slot":"legs","name":"Woodland","style":"Cargo shorts","values":{"legs":1,"legColor":11,"legFabric":1}},{"id":"legs-1-tattersall","slot":"legs","name":"Tattersall","style":"Cargo shorts","values":{"legs":1,"legColor":5,"legFabric":2}},{"id":"legs-1-indigo","slot":"legs","name":"Indigo","style":"Cargo shorts","values":{"legs":1,"legColor":16,"legFabric":0}},{"id":"legs-1-granite","slot":"legs","name":"Granite","style":"Cargo shorts","values":{"legs":1,"legColor":2,"legFabric":5}},{"id":"legs-1-honeycomb","slot":"legs","name":"Honeycomb","style":"Cargo shorts","values":{"legs":1,"legColor":15,"legFabric":6}},{"id":"legs-1-summer","slot":"legs","name":"Summer","style":"Cargo shorts","values":{"legs":1,"legColor":13,"legFabric":7}},{"id":"bag-2-original","slot":"bag","name":"Original","style":"Expedition pack","values":{"bag":2,"bagColor":0}},{"id":"bag-2-jet","slot":"bag","name":"Jet","style":"Expedition pack","values":{"bag":2,"bagColor":1}},{"id":"bag-2-clay","slot":"bag","name":"Clay","style":"Expedition pack","values":{"bag":2,"bagColor":6}},{"id":"bag-2-wine","slot":"bag","name":"Wine","style":"Expedition pack","values":{"bag":2,"bagColor":18}},{"id":"bag-2-amber","slot":"bag","name":"Amber","style":"Expedition pack","values":{"bag":2,"bagColor":9}},{"id":"bag-2-ranger","slot":"bag","name":"Ranger","style":"Expedition pack","values":{"bag":2,"bagColor":11}},{"id":"bag-2-ocean","slot":"bag","name":"Ocean","style":"Expedition pack","values":{"bag":2,"bagColor":13}},{"id":"bag-2-cobalt","slot":"bag","name":"Cobalt","style":"Expedition pack","values":{"bag":2,"bagColor":15}},{"id":"head-2-original","slot":"head","name":"Original","style":"Curls / Ponytail","values":{"head":2,"hairColor":0}},{"id":"head-2-raven","slot":"head","name":"Raven","style":"Curls / Ponytail","values":{"head":2,"hairColor":1}},{"id":"head-2-espresso","slot":"head","name":"Espresso","style":"Curls / Ponytail","values":{"head":2,"hairColor":2}},{"id":"head-2-copper","slot":"head","name":"Copper","style":"Curls / Ponytail","values":{"head":2,"hairColor":4}},{"id":"head-2-golden","slot":"head","name":"Golden","style":"Curls / Ponytail","values":{"head":2,"hairColor":7}},{"id":"head-2-silver","slot":"head","name":"Silver","style":"Curls / Ponytail","values":{"head":2,"hairColor":9}},{"id":"head-2-orchid","slot":"head","name":"Orchid","style":"Curls / Ponytail","values":{"head":2,"hairColor":11}},{"id":"head-2-lagoon","slot":"head","name":"Lagoon","style":"Curls / Ponytail","values":{"head":2,"hairColor":12}},{"id":"top-2-original","slot":"top","name":"Original","style":"Hoodie","values":{"top":2,"topColor":0,"fabric":0}},{"id":"top-2-night-shift","slot":"top","name":"Night shift","style":"Hoodie","values":{"top":2,"topColor":1,"fabric":0}},{"id":"top-2-brush-camo","slot":"top","name":"Brush camo","style":"Hoodie","values":{"top":2,"topColor":10,"fabric":1}},{"id":"top-2-cherry-check","slot":"top","name":"Cherry check","style":"Hoodie","values":{"top":2,"topColor":7,"fabric":2}},{"id":"top-2-sea-spray","slot":"top","name":"Sea spray","style":"Hoodie","values":{"top":2,"topColor":13,"fabric":3}},{"id":"top-2-speedway","slot":"top","name":"Speedway","style":"Hoodie","values":{"top":2,"topColor":15,"fabric":4}},{"id":"top-2-ash-fleck","slot":"top","name":"Ash fleck","style":"Hoodie","values":{"top":2,"topColor":2,"fabric":5}},{"id":"top-2-wildflower","slot":"top","name":"Wildflower","style":"Hoodie","values":{"top":2,"topColor":17,"fabric":7}},{"id":"legs-2-original","slot":"legs","name":"Original","style":"Track pants","values":{"legs":2,"legColor":0,"legFabric":0}},{"id":"legs-2-midnight","slot":"legs","name":"Midnight","style":"Track pants","values":{"legs":2,"legColor":1,"legFabric":0}},{"id":"legs-2-woodland","slot":"legs","name":"Woodland","style":"Track pants","values":{"legs":2,"legColor":11,"legFabric":1}},{"id":"legs-2-tattersall","slot":"legs","name":"Tattersall","style":"Track pants","values":{"legs":2,"legColor":5,"legFabric":2}},{"id":"legs-2-indigo","slot":"legs","name":"Indigo","style":"Track pants","values":{"legs":2,"legColor":16,"legFabric":0}},{"id":"legs-2-granite","slot":"legs","name":"Granite","style":"Track pants","values":{"legs":2,"legColor":2,"legFabric":5}},{"id":"legs-2-honeycomb","slot":"legs","name":"Honeycomb","style":"Track pants","values":{"legs":2,"legColor":15,"legFabric":6}},{"id":"legs-2-summer","slot":"legs","name":"Summer","style":"Track pants","values":{"legs":2,"legColor":13,"legFabric":7}},{"id":"bag-3-original","slot":"bag","name":"Original","style":"Crossbody","values":{"bag":3,"bagColor":0}},{"id":"bag-3-jet","slot":"bag","name":"Jet","style":"Crossbody","values":{"bag":3,"bagColor":1}},{"id":"bag-3-clay","slot":"bag","name":"Clay","style":"Crossbody","values":{"bag":3,"bagColor":6}},{"id":"bag-3-wine","slot":"bag","name":"Wine","style":"Crossbody","values":{"bag":3,"bagColor":18}},{"id":"bag-3-amber","slot":"bag","name":"Amber","style":"Crossbody","values":{"bag":3,"bagColor":9}},{"id":"bag-3-ranger","slot":"bag","name":"Ranger","style":"Crossbody","values":{"bag":3,"bagColor":11}},{"id":"bag-3-ocean","slot":"bag","name":"Ocean","style":"Crossbody","values":{"bag":3,"bagColor":13}},{"id":"bag-3-cobalt","slot":"bag","name":"Cobalt","style":"Crossbody","values":{"bag":3,"bagColor":15}},{"id":"top-3-original","slot":"top","name":"Original","style":"Flannel","values":{"top":3,"topColor":0,"fabric":0}},{"id":"top-3-night-shift","slot":"top","name":"Night shift","style":"Flannel","values":{"top":3,"topColor":1,"fabric":0}},{"id":"top-3-brush-camo","slot":"top","name":"Brush camo","style":"Flannel","values":{"top":3,"topColor":10,"fabric":1}},{"id":"top-3-cherry-check","slot":"top","name":"Cherry check","style":"Flannel","values":{"top":3,"topColor":7,"fabric":2}},{"id":"top-3-sea-spray","slot":"top","name":"Sea spray","style":"Flannel","values":{"top":3,"topColor":13,"fabric":3}},{"id":"top-3-speedway","slot":"top","name":"Speedway","style":"Flannel","values":{"top":3,"topColor":15,"fabric":4}},{"id":"top-3-ash-fleck","slot":"top","name":"Ash fleck","style":"Flannel","values":{"top":3,"topColor":2,"fabric":5}},{"id":"top-3-wildflower","slot":"top","name":"Wildflower","style":"Flannel","values":{"top":3,"topColor":17,"fabric":7}},{"id":"legs-3-original","slot":"legs","name":"Original","style":"Denim and boots","values":{"legs":3,"legColor":0,"legFabric":0}},{"id":"legs-3-midnight","slot":"legs","name":"Midnight","style":"Denim and boots","values":{"legs":3,"legColor":1,"legFabric":0}},{"id":"legs-3-woodland","slot":"legs","name":"Woodland","style":"Denim and boots","values":{"legs":3,"legColor":11,"legFabric":1}},{"id":"legs-3-tattersall","slot":"legs","name":"Tattersall","style":"Denim and boots","values":{"legs":3,"legColor":5,"legFabric":2}},{"id":"legs-3-indigo","slot":"legs","name":"Indigo","style":"Denim and boots","values":{"legs":3,"legColor":16,"legFabric":0}},{"id":"legs-3-granite","slot":"legs","name":"Granite","style":"Denim and boots","values":{"legs":3,"legColor":2,"legFabric":5}},{"id":"legs-3-honeycomb","slot":"legs","name":"Honeycomb","style":"Denim and boots","values":{"legs":3,"legColor":15,"legFabric":6}},{"id":"legs-3-summer","slot":"legs","name":"Summer","style":"Denim and boots","values":{"legs":3,"legColor":13,"legFabric":7}},{"id":"bag-4-original","slot":"bag","name":"Original","style":"Sling","values":{"bag":4,"bagColor":0}},{"id":"bag-4-jet","slot":"bag","name":"Jet","style":"Sling","values":{"bag":4,"bagColor":1}},{"id":"bag-4-clay","slot":"bag","name":"Clay","style":"Sling","values":{"bag":4,"bagColor":6}},{"id":"bag-4-wine","slot":"bag","name":"Wine","style":"Sling","values":{"bag":4,"bagColor":18}},{"id":"bag-4-amber","slot":"bag","name":"Amber","style":"Sling","values":{"bag":4,"bagColor":9}},{"id":"bag-4-ranger","slot":"bag","name":"Ranger","style":"Sling","values":{"bag":4,"bagColor":11}},{"id":"bag-4-ocean","slot":"bag","name":"Ocean","style":"Sling","values":{"bag":4,"bagColor":13}},{"id":"bag-4-cobalt","slot":"bag","name":"Cobalt","style":"Sling","values":{"bag":4,"bagColor":15}},{"id":"head-4-original","slot":"head","name":"Original","style":"Undercut / Pixie","values":{"head":4,"hairColor":0}},{"id":"head-4-raven","slot":"head","name":"Raven","style":"Undercut / Pixie","values":{"head":4,"hairColor":1}},{"id":"head-4-espresso","slot":"head","name":"Espresso","style":"Undercut / Pixie","values":{"head":4,"hairColor":2}},{"id":"head-4-copper","slot":"head","name":"Copper","style":"Undercut / Pixie","values":{"head":4,"hairColor":4}},{"id":"head-4-golden","slot":"head","name":"Golden","style":"Undercut / Pixie","values":{"head":4,"hairColor":7}},{"id":"head-4-silver","slot":"head","name":"Silver","style":"Undercut / Pixie","values":{"head":4,"hairColor":9}},{"id":"head-4-orchid","slot":"head","name":"Orchid","style":"Undercut / Pixie","values":{"head":4,"hairColor":11}},{"id":"head-4-lagoon","slot":"head","name":"Lagoon","style":"Undercut / Pixie","values":{"head":4,"hairColor":12}},{"id":"top-4-original","slot":"top","name":"Original","style":"Biker jacket","values":{"top":4,"topColor":0,"fabric":0}},{"id":"top-4-night-shift","slot":"top","name":"Night shift","style":"Biker jacket","values":{"top":4,"topColor":1,"fabric":0}},{"id":"top-4-brush-camo","slot":"top","name":"Brush camo","style":"Biker jacket","values":{"top":4,"topColor":10,"fabric":1}},{"id":"top-4-cherry-check","slot":"top","name":"Cherry check","style":"Biker jacket","values":{"top":4,"topColor":7,"fabric":2}},{"id":"top-4-sea-spray","slot":"top","name":"Sea spray","style":"Biker jacket","values":{"top":4,"topColor":13,"fabric":3}},{"id":"top-4-speedway","slot":"top","name":"Speedway","style":"Biker jacket","values":{"top":4,"topColor":15,"fabric":4}},{"id":"top-4-ash-fleck","slot":"top","name":"Ash fleck","style":"Biker jacket","values":{"top":4,"topColor":2,"fabric":5}},{"id":"top-4-wildflower","slot":"top","name":"Wildflower","style":"Biker jacket","values":{"top":4,"topColor":17,"fabric":7}},{"id":"legs-4-original","slot":"legs","name":"Original","style":"Ripped jeans","values":{"legs":4,"legColor":0,"legFabric":0}},{"id":"legs-4-midnight","slot":"legs","name":"Midnight","style":"Ripped jeans","values":{"legs":4,"legColor":1,"legFabric":0}},{"id":"legs-4-woodland","slot":"legs","name":"Woodland","style":"Ripped jeans","values":{"legs":4,"legColor":11,"legFabric":1}},{"id":"legs-4-tattersall","slot":"legs","name":"Tattersall","style":"Ripped jeans","values":{"legs":4,"legColor":5,"legFabric":2}},{"id":"legs-4-indigo","slot":"legs","name":"Indigo","style":"Ripped jeans","values":{"legs":4,"legColor":16,"legFabric":0}},{"id":"legs-4-granite","slot":"legs","name":"Granite","style":"Ripped jeans","values":{"legs":4,"legColor":2,"legFabric":5}},{"id":"legs-4-honeycomb","slot":"legs","name":"Honeycomb","style":"Ripped jeans","values":{"legs":4,"legColor":15,"legFabric":6}},{"id":"legs-4-summer","slot":"legs","name":"Summer","style":"Ripped jeans","values":{"legs":4,"legColor":13,"legFabric":7}},{"id":"bag-5-original","slot":"bag","name":"Original","style":"Tactical pack","values":{"bag":5,"bagColor":0}},{"id":"bag-5-jet","slot":"bag","name":"Jet","style":"Tactical pack","values":{"bag":5,"bagColor":1}},{"id":"bag-5-clay","slot":"bag","name":"Clay","style":"Tactical pack","values":{"bag":5,"bagColor":6}},{"id":"bag-5-wine","slot":"bag","name":"Wine","style":"Tactical pack","values":{"bag":5,"bagColor":18}},{"id":"bag-5-amber","slot":"bag","name":"Amber","style":"Tactical pack","values":{"bag":5,"bagColor":9}},{"id":"bag-5-ranger","slot":"bag","name":"Ranger","style":"Tactical pack","values":{"bag":5,"bagColor":11}},{"id":"bag-5-ocean","slot":"bag","name":"Ocean","style":"Tactical pack","values":{"bag":5,"bagColor":13}},{"id":"bag-5-cobalt","slot":"bag","name":"Cobalt","style":"Tactical pack","values":{"bag":5,"bagColor":15}},{"id":"head-5-original","slot":"head","name":"Original","style":"Spikes / Double buns","values":{"head":5,"hairColor":0}},{"id":"head-5-raven","slot":"head","name":"Raven","style":"Spikes / Double buns","values":{"head":5,"hairColor":1}},{"id":"head-5-espresso","slot":"head","name":"Espresso","style":"Spikes / Double buns","values":{"head":5,"hairColor":2}},{"id":"head-5-copper","slot":"head","name":"Copper","style":"Spikes / Double buns","values":{"head":5,"hairColor":4}},{"id":"head-5-golden","slot":"head","name":"Golden","style":"Spikes / Double buns","values":{"head":5,"hairColor":7}},{"id":"head-5-silver","slot":"head","name":"Silver","style":"Spikes / Double buns","values":{"head":5,"hairColor":9}},{"id":"head-5-orchid","slot":"head","name":"Orchid","style":"Spikes / Double buns","values":{"head":5,"hairColor":11}},{"id":"head-5-lagoon","slot":"head","name":"Lagoon","style":"Spikes / Double buns","values":{"head":5,"hairColor":12}},{"id":"top-5-original","slot":"top","name":"Original","style":"Basketball jersey","values":{"top":5,"topColor":0,"fabric":0}},{"id":"top-5-night-shift","slot":"top","name":"Night shift","style":"Basketball jersey","values":{"top":5,"topColor":1,"fabric":0}},{"id":"top-5-brush-camo","slot":"top","name":"Brush camo","style":"Basketball jersey","values":{"top":5,"topColor":10,"fabric":1}},{"id":"top-5-cherry-check","slot":"top","name":"Cherry check","style":"Basketball jersey","values":{"top":5,"topColor":7,"fabric":2}},{"id":"top-5-sea-spray","slot":"top","name":"Sea spray","style":"Basketball jersey","values":{"top":5,"topColor":13,"fabric":3}},{"id":"top-5-speedway","slot":"top","name":"Speedway","style":"Basketball jersey","values":{"top":5,"topColor":15,"fabric":4}},{"id":"top-5-ash-fleck","slot":"top","name":"Ash fleck","style":"Basketball jersey","values":{"top":5,"topColor":2,"fabric":5}},{"id":"top-5-wildflower","slot":"top","name":"Wildflower","style":"Basketball jersey","values":{"top":5,"topColor":17,"fabric":7}},{"id":"legs-5-original","slot":"legs","name":"Original","style":"Basketball shorts","values":{"legs":5,"legColor":0,"legFabric":0}},{"id":"legs-5-midnight","slot":"legs","name":"Midnight","style":"Basketball shorts","values":{"legs":5,"legColor":1,"legFabric":0}},{"id":"legs-5-woodland","slot":"legs","name":"Woodland","style":"Basketball shorts","values":{"legs":5,"legColor":11,"legFabric":1}},{"id":"legs-5-tattersall","slot":"legs","name":"Tattersall","style":"Basketball shorts","values":{"legs":5,"legColor":5,"legFabric":2}},{"id":"legs-5-indigo","slot":"legs","name":"Indigo","style":"Basketball shorts","values":{"legs":5,"legColor":16,"legFabric":0}},{"id":"legs-5-granite","slot":"legs","name":"Granite","style":"Basketball shorts","values":{"legs":5,"legColor":2,"legFabric":5}},{"id":"legs-5-honeycomb","slot":"legs","name":"Honeycomb","style":"Basketball shorts","values":{"legs":5,"legColor":15,"legFabric":6}},{"id":"legs-5-summer","slot":"legs","name":"Summer","style":"Basketball shorts","values":{"legs":5,"legColor":13,"legFabric":7}},{"id":"bag-6-original","slot":"bag","name":"Original","style":"Medical pack","values":{"bag":6,"bagColor":0}},{"id":"bag-6-jet","slot":"bag","name":"Jet","style":"Medical pack","values":{"bag":6,"bagColor":1}},{"id":"bag-6-clay","slot":"bag","name":"Clay","style":"Medical pack","values":{"bag":6,"bagColor":6}},{"id":"bag-6-wine","slot":"bag","name":"Wine","style":"Medical pack","values":{"bag":6,"bagColor":18}},{"id":"bag-6-amber","slot":"bag","name":"Amber","style":"Medical pack","values":{"bag":6,"bagColor":9}},{"id":"bag-6-ranger","slot":"bag","name":"Ranger","style":"Medical pack","values":{"bag":6,"bagColor":11}},{"id":"bag-6-ocean","slot":"bag","name":"Ocean","style":"Medical pack","values":{"bag":6,"bagColor":13}},{"id":"bag-6-cobalt","slot":"bag","name":"Cobalt","style":"Medical pack","values":{"bag":6,"bagColor":15}},{"id":"top-6-original","slot":"top","name":"Original","style":"Tactical vest","values":{"top":6,"topColor":0,"fabric":0}},{"id":"top-6-night-shift","slot":"top","name":"Night shift","style":"Tactical vest","values":{"top":6,"topColor":1,"fabric":0}},{"id":"top-6-brush-camo","slot":"top","name":"Brush camo","style":"Tactical vest","values":{"top":6,"topColor":10,"fabric":1}},{"id":"top-6-cherry-check","slot":"top","name":"Cherry check","style":"Tactical vest","values":{"top":6,"topColor":7,"fabric":2}},{"id":"top-6-sea-spray","slot":"top","name":"Sea spray","style":"Tactical vest","values":{"top":6,"topColor":13,"fabric":3}},{"id":"top-6-speedway","slot":"top","name":"Speedway","style":"Tactical vest","values":{"top":6,"topColor":15,"fabric":4}},{"id":"top-6-ash-fleck","slot":"top","name":"Ash fleck","style":"Tactical vest","values":{"top":6,"topColor":2,"fabric":5}},{"id":"top-6-wildflower","slot":"top","name":"Wildflower","style":"Tactical vest","values":{"top":6,"topColor":17,"fabric":7}},{"id":"legs-6-original","slot":"legs","name":"Original","style":"Field trousers","values":{"legs":6,"legColor":0,"legFabric":0}},{"id":"legs-6-midnight","slot":"legs","name":"Midnight","style":"Field trousers","values":{"legs":6,"legColor":1,"legFabric":0}},{"id":"legs-6-woodland","slot":"legs","name":"Woodland","style":"Field trousers","values":{"legs":6,"legColor":11,"legFabric":1}},{"id":"legs-6-tattersall","slot":"legs","name":"Tattersall","style":"Field trousers","values":{"legs":6,"legColor":5,"legFabric":2}},{"id":"legs-6-indigo","slot":"legs","name":"Indigo","style":"Field trousers","values":{"legs":6,"legColor":16,"legFabric":0}},{"id":"legs-6-granite","slot":"legs","name":"Granite","style":"Field trousers","values":{"legs":6,"legColor":2,"legFabric":5}},{"id":"legs-6-honeycomb","slot":"legs","name":"Honeycomb","style":"Field trousers","values":{"legs":6,"legColor":15,"legFabric":6}},{"id":"legs-6-summer","slot":"legs","name":"Summer","style":"Field trousers","values":{"legs":6,"legColor":13,"legFabric":7}},{"id":"bag-7-original","slot":"bag","name":"Original","style":"Gym duffel","values":{"bag":7,"bagColor":0}},{"id":"bag-7-jet","slot":"bag","name":"Jet","style":"Gym duffel","values":{"bag":7,"bagColor":1}},{"id":"bag-7-clay","slot":"bag","name":"Clay","style":"Gym duffel","values":{"bag":7,"bagColor":6}},{"id":"bag-7-wine","slot":"bag","name":"Wine","style":"Gym duffel","values":{"bag":7,"bagColor":18}},{"id":"bag-7-amber","slot":"bag","name":"Amber","style":"Gym duffel","values":{"bag":7,"bagColor":9}},{"id":"bag-7-ranger","slot":"bag","name":"Ranger","style":"Gym duffel","values":{"bag":7,"bagColor":11}},{"id":"bag-7-ocean","slot":"bag","name":"Ocean","style":"Gym duffel","values":{"bag":7,"bagColor":13}},{"id":"bag-7-cobalt","slot":"bag","name":"Cobalt","style":"Gym duffel","values":{"bag":7,"bagColor":15}},{"id":"top-7-original","slot":"top","name":"Original","style":"Work jacket","values":{"top":7,"topColor":0,"fabric":0}},{"id":"top-7-night-shift","slot":"top","name":"Night shift","style":"Work jacket","values":{"top":7,"topColor":1,"fabric":0}},{"id":"top-7-brush-camo","slot":"top","name":"Brush camo","style":"Work jacket","values":{"top":7,"topColor":10,"fabric":1}},{"id":"top-7-cherry-check","slot":"top","name":"Cherry check","style":"Work jacket","values":{"top":7,"topColor":7,"fabric":2}},{"id":"top-7-sea-spray","slot":"top","name":"Sea spray","style":"Work jacket","values":{"top":7,"topColor":13,"fabric":3}},{"id":"top-7-speedway","slot":"top","name":"Speedway","style":"Work jacket","values":{"top":7,"topColor":15,"fabric":4}},{"id":"top-7-ash-fleck","slot":"top","name":"Ash fleck","style":"Work jacket","values":{"top":7,"topColor":2,"fabric":5}},{"id":"top-7-wildflower","slot":"top","name":"Wildflower","style":"Work jacket","values":{"top":7,"topColor":17,"fabric":7}},{"id":"legs-7-original","slot":"legs","name":"Original","style":"Utility pants","values":{"legs":7,"legColor":0,"legFabric":0}},{"id":"legs-7-midnight","slot":"legs","name":"Midnight","style":"Utility pants","values":{"legs":7,"legColor":1,"legFabric":0}},{"id":"legs-7-woodland","slot":"legs","name":"Woodland","style":"Utility pants","values":{"legs":7,"legColor":11,"legFabric":1}},{"id":"legs-7-tattersall","slot":"legs","name":"Tattersall","style":"Utility pants","values":{"legs":7,"legColor":5,"legFabric":2}},{"id":"legs-7-indigo","slot":"legs","name":"Indigo","style":"Utility pants","values":{"legs":7,"legColor":16,"legFabric":0}},{"id":"legs-7-granite","slot":"legs","name":"Granite","style":"Utility pants","values":{"legs":7,"legColor":2,"legFabric":5}},{"id":"legs-7-honeycomb","slot":"legs","name":"Honeycomb","style":"Utility pants","values":{"legs":7,"legColor":15,"legFabric":6}},{"id":"legs-7-summer","slot":"legs","name":"Summer","style":"Utility pants","values":{"legs":7,"legColor":13,"legFabric":7}},{"id":"bag-8-original","slot":"bag","name":"Original","style":"Hydration pack","values":{"bag":8,"bagColor":0}},{"id":"bag-8-jet","slot":"bag","name":"Jet","style":"Hydration pack","values":{"bag":8,"bagColor":1}},{"id":"bag-8-clay","slot":"bag","name":"Clay","style":"Hydration pack","values":{"bag":8,"bagColor":6}},{"id":"bag-8-wine","slot":"bag","name":"Wine","style":"Hydration pack","values":{"bag":8,"bagColor":18}},{"id":"bag-8-amber","slot":"bag","name":"Amber","style":"Hydration pack","values":{"bag":8,"bagColor":9}},{"id":"bag-8-ranger","slot":"bag","name":"Ranger","style":"Hydration pack","values":{"bag":8,"bagColor":11}},{"id":"bag-8-ocean","slot":"bag","name":"Ocean","style":"Hydration pack","values":{"bag":8,"bagColor":13}},{"id":"bag-8-cobalt","slot":"bag","name":"Cobalt","style":"Hydration pack","values":{"bag":8,"bagColor":15}},{"id":"hat-1-original","slot":"hat","name":"Original","style":"Cap","values":{"hat":1,"hatColor":0}},{"id":"hat-1-jet","slot":"hat","name":"Jet","style":"Cap","values":{"hat":1,"hatColor":1}},{"id":"hat-1-clay","slot":"hat","name":"Clay","style":"Cap","values":{"hat":1,"hatColor":6}},{"id":"hat-1-wine","slot":"hat","name":"Wine","style":"Cap","values":{"hat":1,"hatColor":18}},{"id":"hat-1-amber","slot":"hat","name":"Amber","style":"Cap","values":{"hat":1,"hatColor":9}},{"id":"hat-1-ranger","slot":"hat","name":"Ranger","style":"Cap","values":{"hat":1,"hatColor":11}},{"id":"hat-1-ocean","slot":"hat","name":"Ocean","style":"Cap","values":{"hat":1,"hatColor":13}},{"id":"hat-1-cobalt","slot":"hat","name":"Cobalt","style":"Cap","values":{"hat":1,"hatColor":15}},{"id":"hat-2-original","slot":"hat","name":"Original","style":"Beanie","values":{"hat":2,"hatColor":0}},{"id":"hat-2-jet","slot":"hat","name":"Jet","style":"Beanie","values":{"hat":2,"hatColor":1}},{"id":"hat-2-clay","slot":"hat","name":"Clay","style":"Beanie","values":{"hat":2,"hatColor":6}},{"id":"hat-2-wine","slot":"hat","name":"Wine","style":"Beanie","values":{"hat":2,"hatColor":18}},{"id":"hat-2-amber","slot":"hat","name":"Amber","style":"Beanie","values":{"hat":2,"hatColor":9}},{"id":"hat-2-ranger","slot":"hat","name":"Ranger","style":"Beanie","values":{"hat":2,"hatColor":11}},{"id":"hat-2-ocean","slot":"hat","name":"Ocean","style":"Beanie","values":{"hat":2,"hatColor":13}},{"id":"hat-2-cobalt","slot":"hat","name":"Cobalt","style":"Beanie","values":{"hat":2,"hatColor":15}},{"id":"hat-3-original","slot":"hat","name":"Original","style":"Bucket","values":{"hat":3,"hatColor":0}},{"id":"hat-3-jet","slot":"hat","name":"Jet","style":"Bucket","values":{"hat":3,"hatColor":1}},{"id":"hat-3-clay","slot":"hat","name":"Clay","style":"Bucket","values":{"hat":3,"hatColor":6}},{"id":"hat-3-wine","slot":"hat","name":"Wine","style":"Bucket","values":{"hat":3,"hatColor":18}},{"id":"hat-3-amber","slot":"hat","name":"Amber","style":"Bucket","values":{"hat":3,"hatColor":9}},{"id":"hat-3-ranger","slot":"hat","name":"Ranger","style":"Bucket","values":{"hat":3,"hatColor":11}},{"id":"hat-3-ocean","slot":"hat","name":"Ocean","style":"Bucket","values":{"hat":3,"hatColor":13}},{"id":"hat-3-cobalt","slot":"hat","name":"Cobalt","style":"Bucket","values":{"hat":3,"hatColor":15}},{"id":"hat-4-original","slot":"hat","name":"Original","style":"Field helmet","values":{"hat":4,"hatColor":0}},{"id":"hat-4-jet","slot":"hat","name":"Jet","style":"Field helmet","values":{"hat":4,"hatColor":1}},{"id":"hat-4-clay","slot":"hat","name":"Clay","style":"Field helmet","values":{"hat":4,"hatColor":6}},{"id":"hat-4-wine","slot":"hat","name":"Wine","style":"Field helmet","values":{"hat":4,"hatColor":18}},{"id":"hat-4-amber","slot":"hat","name":"Amber","style":"Field helmet","values":{"hat":4,"hatColor":9}},{"id":"hat-4-ranger","slot":"hat","name":"Ranger","style":"Field helmet","values":{"hat":4,"hatColor":11}},{"id":"hat-4-ocean","slot":"hat","name":"Ocean","style":"Field helmet","values":{"hat":4,"hatColor":13}},{"id":"hat-4-cobalt","slot":"hat","name":"Cobalt","style":"Field helmet","values":{"hat":4,"hatColor":15}},{"id":"hat-5-original","slot":"hat","name":"Original","style":"Snapback","values":{"hat":5,"hatColor":0}},{"id":"hat-5-jet","slot":"hat","name":"Jet","style":"Snapback","values":{"hat":5,"hatColor":1}},{"id":"hat-5-clay","slot":"hat","name":"Clay","style":"Snapback","values":{"hat":5,"hatColor":6}},{"id":"hat-5-wine","slot":"hat","name":"Wine","style":"Snapback","values":{"hat":5,"hatColor":18}},{"id":"hat-5-amber","slot":"hat","name":"Amber","style":"Snapback","values":{"hat":5,"hatColor":9}},{"id":"hat-5-ranger","slot":"hat","name":"Ranger","style":"Snapback","values":{"hat":5,"hatColor":11}},{"id":"hat-5-ocean","slot":"hat","name":"Ocean","style":"Snapback","values":{"hat":5,"hatColor":13}},{"id":"hat-5-cobalt","slot":"hat","name":"Cobalt","style":"Snapback","values":{"hat":5,"hatColor":15}},{"id":"gloves-1-original","slot":"gloves","name":"Original","style":"Fingerless","values":{"gloves":1,"gloveColor":0}},{"id":"gloves-1-jet","slot":"gloves","name":"Jet","style":"Fingerless","values":{"gloves":1,"gloveColor":1}},{"id":"gloves-1-clay","slot":"gloves","name":"Clay","style":"Fingerless","values":{"gloves":1,"gloveColor":6}},{"id":"gloves-1-wine","slot":"gloves","name":"Wine","style":"Fingerless","values":{"gloves":1,"gloveColor":18}},{"id":"gloves-1-amber","slot":"gloves","name":"Amber","style":"Fingerless","values":{"gloves":1,"gloveColor":9}},{"id":"gloves-1-ranger","slot":"gloves","name":"Ranger","style":"Fingerless","values":{"gloves":1,"gloveColor":11}},{"id":"gloves-1-ocean","slot":"gloves","name":"Ocean","style":"Fingerless","values":{"gloves":1,"gloveColor":13}},{"id":"gloves-1-cobalt","slot":"gloves","name":"Cobalt","style":"Fingerless","values":{"gloves":1,"gloveColor":15}},{"id":"gloves-2-original","slot":"gloves","name":"Original","style":"Leather","values":{"gloves":2,"gloveColor":0}},{"id":"gloves-2-jet","slot":"gloves","name":"Jet","style":"Leather","values":{"gloves":2,"gloveColor":1}},{"id":"gloves-2-clay","slot":"gloves","name":"Clay","style":"Leather","values":{"gloves":2,"gloveColor":6}},{"id":"gloves-2-wine","slot":"gloves","name":"Wine","style":"Leather","values":{"gloves":2,"gloveColor":18}},{"id":"gloves-2-amber","slot":"gloves","name":"Amber","style":"Leather","values":{"gloves":2,"gloveColor":9}},{"id":"gloves-2-ranger","slot":"gloves","name":"Ranger","style":"Leather","values":{"gloves":2,"gloveColor":11}},{"id":"gloves-2-ocean","slot":"gloves","name":"Ocean","style":"Leather","values":{"gloves":2,"gloveColor":13}},{"id":"gloves-2-cobalt","slot":"gloves","name":"Cobalt","style":"Leather","values":{"gloves":2,"gloveColor":15}},{"id":"gloves-3-original","slot":"gloves","name":"Original","style":"Work gloves","values":{"gloves":3,"gloveColor":0}},{"id":"gloves-3-jet","slot":"gloves","name":"Jet","style":"Work gloves","values":{"gloves":3,"gloveColor":1}},{"id":"gloves-3-clay","slot":"gloves","name":"Clay","style":"Work gloves","values":{"gloves":3,"gloveColor":6}},{"id":"gloves-3-wine","slot":"gloves","name":"Wine","style":"Work gloves","values":{"gloves":3,"gloveColor":18}},{"id":"gloves-3-amber","slot":"gloves","name":"Amber","style":"Work gloves","values":{"gloves":3,"gloveColor":9}},{"id":"gloves-3-ranger","slot":"gloves","name":"Ranger","style":"Work gloves","values":{"gloves":3,"gloveColor":11}},{"id":"gloves-3-ocean","slot":"gloves","name":"Ocean","style":"Work gloves","values":{"gloves":3,"gloveColor":13}},{"id":"gloves-3-cobalt","slot":"gloves","name":"Cobalt","style":"Work gloves","values":{"gloves":3,"gloveColor":15}},{"id":"shoes-1-original","slot":"shoes","name":"Original","style":"Retro","values":{"shoes":1,"shoeColor":0}},{"id":"shoes-1-jet","slot":"shoes","name":"Jet","style":"Retro","values":{"shoes":1,"shoeColor":1}},{"id":"shoes-1-clay","slot":"shoes","name":"Clay","style":"Retro","values":{"shoes":1,"shoeColor":6}},{"id":"shoes-1-wine","slot":"shoes","name":"Wine","style":"Retro","values":{"shoes":1,"shoeColor":18}},{"id":"shoes-1-amber","slot":"shoes","name":"Amber","style":"Retro","values":{"shoes":1,"shoeColor":9}},{"id":"shoes-1-ranger","slot":"shoes","name":"Ranger","style":"Retro","values":{"shoes":1,"shoeColor":11}},{"id":"shoes-1-ocean","slot":"shoes","name":"Ocean","style":"Retro","values":{"shoes":1,"shoeColor":13}},{"id":"shoes-1-cobalt","slot":"shoes","name":"Cobalt","style":"Retro","values":{"shoes":1,"shoeColor":15}},{"id":"shoes-2-original","slot":"shoes","name":"Original","style":"Runners","values":{"shoes":2,"shoeColor":0}},{"id":"shoes-2-jet","slot":"shoes","name":"Jet","style":"Runners","values":{"shoes":2,"shoeColor":1}},{"id":"shoes-2-clay","slot":"shoes","name":"Clay","style":"Runners","values":{"shoes":2,"shoeColor":6}},{"id":"shoes-2-wine","slot":"shoes","name":"Wine","style":"Runners","values":{"shoes":2,"shoeColor":18}},{"id":"shoes-2-amber","slot":"shoes","name":"Amber","style":"Runners","values":{"shoes":2,"shoeColor":9}},{"id":"shoes-2-ranger","slot":"shoes","name":"Ranger","style":"Runners","values":{"shoes":2,"shoeColor":11}},{"id":"shoes-2-ocean","slot":"shoes","name":"Ocean","style":"Runners","values":{"shoes":2,"shoeColor":13}},{"id":"shoes-2-cobalt","slot":"shoes","name":"Cobalt","style":"Runners","values":{"shoes":2,"shoeColor":15}},{"id":"shoes-3-original","slot":"shoes","name":"Original","style":"High tops","values":{"shoes":3,"shoeColor":0}},{"id":"shoes-3-jet","slot":"shoes","name":"Jet","style":"High tops","values":{"shoes":3,"shoeColor":1}},{"id":"shoes-3-clay","slot":"shoes","name":"Clay","style":"High tops","values":{"shoes":3,"shoeColor":6}},{"id":"shoes-3-wine","slot":"shoes","name":"Wine","style":"High tops","values":{"shoes":3,"shoeColor":18}},{"id":"shoes-3-amber","slot":"shoes","name":"Amber","style":"High tops","values":{"shoes":3,"shoeColor":9}},{"id":"shoes-3-ranger","slot":"shoes","name":"Ranger","style":"High tops","values":{"shoes":3,"shoeColor":11}},{"id":"shoes-3-ocean","slot":"shoes","name":"Ocean","style":"High tops","values":{"shoes":3,"shoeColor":13}},{"id":"shoes-3-cobalt","slot":"shoes","name":"Cobalt","style":"High tops","values":{"shoes":3,"shoeColor":15}},{"id":"shoes-4-original","slot":"shoes","name":"Original","style":"Work boots","values":{"shoes":4,"shoeColor":0}},{"id":"shoes-4-jet","slot":"shoes","name":"Jet","style":"Work boots","values":{"shoes":4,"shoeColor":1}},{"id":"shoes-4-clay","slot":"shoes","name":"Clay","style":"Work boots","values":{"shoes":4,"shoeColor":6}},{"id":"shoes-4-wine","slot":"shoes","name":"Wine","style":"Work boots","values":{"shoes":4,"shoeColor":18}},{"id":"shoes-4-amber","slot":"shoes","name":"Amber","style":"Work boots","values":{"shoes":4,"shoeColor":9}},{"id":"shoes-4-ranger","slot":"shoes","name":"Ranger","style":"Work boots","values":{"shoes":4,"shoeColor":11}},{"id":"shoes-4-ocean","slot":"shoes","name":"Ocean","style":"Work boots","values":{"shoes":4,"shoeColor":13}},{"id":"shoes-4-cobalt","slot":"shoes","name":"Cobalt","style":"Work boots","values":{"shoes":4,"shoeColor":15}},{"id":"shoes-5-original","slot":"shoes","name":"Original","style":"Biker boots","values":{"shoes":5,"shoeColor":0}},{"id":"shoes-5-jet","slot":"shoes","name":"Jet","style":"Biker boots","values":{"shoes":5,"shoeColor":1}},{"id":"shoes-5-clay","slot":"shoes","name":"Clay","style":"Biker boots","values":{"shoes":5,"shoeColor":6}},{"id":"shoes-5-wine","slot":"shoes","name":"Wine","style":"Biker boots","values":{"shoes":5,"shoeColor":18}},{"id":"shoes-5-amber","slot":"shoes","name":"Amber","style":"Biker boots","values":{"shoes":5,"shoeColor":9}},{"id":"shoes-5-ranger","slot":"shoes","name":"Ranger","style":"Biker boots","values":{"shoes":5,"shoeColor":11}},{"id":"shoes-5-ocean","slot":"shoes","name":"Ocean","style":"Biker boots","values":{"shoes":5,"shoeColor":13}},{"id":"shoes-5-cobalt","slot":"shoes","name":"Cobalt","style":"Biker boots","values":{"shoes":5,"shoeColor":15}},{"id":"shoes-6-original","slot":"shoes","name":"Original","style":"Court shoes","values":{"shoes":6,"shoeColor":0}},{"id":"shoes-6-jet","slot":"shoes","name":"Jet","style":"Court shoes","values":{"shoes":6,"shoeColor":1}},{"id":"shoes-6-clay","slot":"shoes","name":"Clay","style":"Court shoes","values":{"shoes":6,"shoeColor":6}},{"id":"shoes-6-wine","slot":"shoes","name":"Wine","style":"Court shoes","values":{"shoes":6,"shoeColor":18}},{"id":"shoes-6-amber","slot":"shoes","name":"Amber","style":"Court shoes","values":{"shoes":6,"shoeColor":9}},{"id":"shoes-6-ranger","slot":"shoes","name":"Ranger","style":"Court shoes","values":{"shoes":6,"shoeColor":11}},{"id":"shoes-6-ocean","slot":"shoes","name":"Ocean","style":"Court shoes","values":{"shoes":6,"shoeColor":13}},{"id":"shoes-6-cobalt","slot":"shoes","name":"Cobalt","style":"Court shoes","values":{"shoes":6,"shoeColor":15}},{"id":"shoes-7-original","slot":"shoes","name":"Original","style":"Field boots","values":{"shoes":7,"shoeColor":0}},{"id":"shoes-7-jet","slot":"shoes","name":"Jet","style":"Field boots","values":{"shoes":7,"shoeColor":1}},{"id":"shoes-7-clay","slot":"shoes","name":"Clay","style":"Field boots","values":{"shoes":7,"shoeColor":6}},{"id":"shoes-7-wine","slot":"shoes","name":"Wine","style":"Field boots","values":{"shoes":7,"shoeColor":18}},{"id":"shoes-7-amber","slot":"shoes","name":"Amber","style":"Field boots","values":{"shoes":7,"shoeColor":9}},{"id":"shoes-7-ranger","slot":"shoes","name":"Ranger","style":"Field boots","values":{"shoes":7,"shoeColor":11}},{"id":"shoes-7-ocean","slot":"shoes","name":"Ocean","style":"Field boots","values":{"shoes":7,"shoeColor":13}},{"id":"shoes-7-cobalt","slot":"shoes","name":"Cobalt","style":"Field boots","values":{"shoes":7,"shoeColor":15}},{"id":"shoes-8-original","slot":"shoes","name":"Original","style":"Utility boots","values":{"shoes":8,"shoeColor":0}},{"id":"shoes-8-jet","slot":"shoes","name":"Jet","style":"Utility boots","values":{"shoes":8,"shoeColor":1}},{"id":"shoes-8-clay","slot":"shoes","name":"Clay","style":"Utility boots","values":{"shoes":8,"shoeColor":6}},{"id":"shoes-8-wine","slot":"shoes","name":"Wine","style":"Utility boots","values":{"shoes":8,"shoeColor":18}},{"id":"shoes-8-amber","slot":"shoes","name":"Amber","style":"Utility boots","values":{"shoes":8,"shoeColor":9}},{"id":"shoes-8-ranger","slot":"shoes","name":"Ranger","style":"Utility boots","values":{"shoes":8,"shoeColor":11}},{"id":"shoes-8-ocean","slot":"shoes","name":"Ocean","style":"Utility boots","values":{"shoes":8,"shoeColor":13}},{"id":"shoes-8-cobalt","slot":"shoes","name":"Cobalt","style":"Utility boots","values":{"shoes":8,"shoeColor":15}},{"id":"glasses-1-round","slot":"glasses","name":"Round","style":"Round","values":{"glasses":1}},{"id":"glasses-2-square","slot":"glasses","name":"Square","style":"Square","values":{"glasses":2}},{"id":"glasses-3-shades","slot":"glasses","name":"Shades","style":"Shades","values":{"glasses":3}},{"id":"glasses-4-aviator","slot":"glasses","name":"Aviator","style":"Aviator","values":{"glasses":4}}]
const index=new Map(catalog.map(it=>[it.id,it]))
const empty={head:{head:1,hairColor:0},top:{top:8,fabric:0,topColor:0},legs:{legs:8,legColor:0,legFabric:0},hat:{hat:0,hatColor:0},bag:{bag:0,bagColor:0},shoes:{shoes:0,shoeColor:0},gloves:{gloves:0,gloveColor:0},glasses:{glasses:0}}
function equip(input,id){
 const item=index.get(id)
 if(!item)throw new RangeError('Unknown wardrobe ID '+id)
 return {...clean(input),...item.values}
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

function sheet(o){
 const out=create(168,2016),g=out.getContext('2d'),temp=create(336,504)
 g.imageSmoothingQuality='high'
 for(let i=0;i<8;i++)g.drawImage(draw(temp,o,i),0,i*252,168,252)
 return out
}
return {skeleton,bone,ready,draw,animate,motions,motionSheet,canRun:true,colors,clean,sheet,order,limits,catalog,equip,remove,restore,basics}
})()
