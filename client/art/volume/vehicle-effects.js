/* OpenDistrict · Canvas 2D vehicle layers. Works as a classic script or a side-effect import. */
(function (root) {
  'use strict';
  const TAU = 2 * Math.PI, { sin, cos, abs, max, min } = Math;
  const severity = { clean: 0, dented: 1, crashed: 2, smoking: 3, burning: 4, burnt: 5 };
  const fract = n => n - Math.floor(n);
  const seed = n => fract(sin(n*143.32 + 8.63)*22033.124);
  const rgba = (color, a) => 'rgba(' + color + ',' + a + ')';
  function oval(c, x, y, w, h, col, angle=0) {
    c.beginPath(); c.ellipse(x,y,w,h,angle,0,TAU); c.fillStyle=col; c.fill();
  }
  function path(c,points,color,width) {
    c.beginPath(); c.moveTo(...points[0]);
    for (let i=1;i<points.length;i++) c.lineTo(...points[i]);
    c.lineWidth=width; c.lineJoin='round'; c.lineCap='round'; c.strokeStyle=color; c.stroke();
  }
  function haze(c,x,y,r,color,alpha) {
    const g=c.createRadialGradient(x,y,0,x,y,r);
    g.addColorStop(0,rgba(color,alpha)); g.addColorStop(.48,rgba(color,.42*alpha)); g.addColorStop(1,rgba(color,0));
    c.fillStyle=g; c.fillRect(x-r,y-r,2*r,2*r);
  }
  function damage(c, at, size, n, destroyed) {
    const [X,Y]=at;
    c.save(); c.translate(X,Y); c.rotate((seed(n)-.5)*1.1);
    c.scale(size/50,size/67);
    haze(c,0,0,68,'35,20,13',.59);haze(c,-6,-7,32,'10,15,23',.58);
    for(let i=0;i<5;i++) {
      const v=i*17+n, y=24*seed(v+6)-12;
      const x=-34+25*seed(v+7), q=16+48*seed(v+8);
      const pts=[[x,y],[x+q*.32,y-2],[x+q*.48,y+3],[x+q,y+1-6*seed(v+12)]];
      path(c,pts,destroyed?'#b05f335e':'#e4e0d67f',2.2+seed(v)*1.3);
      path(c,pts.map(([a,b])=>[a,b-1.6]),'#151820df',1.5+seed(v)*1.8);
    }
    for(let i=0;i<19;i++) {
      const x=(seed(n+i*9)-.5)*82,y=(seed(n+i*9+1)-.5)*47;
      oval(c,x,y,.8+2*seed(n+i),.65+seed(n+i*13),i%3?'#1b1723a9':'#d686515e');
    }
    c.restore();
  }
  function flatTire(c,P,wheel,sine,cosine) {
    const [wx,wy,r]=wheel;
    // Only touch the visible side. The outer hub is slightly beyond the axle point.
    if (wx*sine>1 || (abs(sine)<.1 && wy*cosine>0)) return;
    const [X,Y]=P([wx+(wx?Math.sign(wx)*r*.34:0),wy,r]);
    const half=max(9,r*abs(sine)),H=.86*r;
    c.save();c.translate(X,Y);
    // Projected wheel plane has an oblique contact patch on diagonal views.
    const shear=abs(sine)>.15 ? .5*cosine/sine : 0;
    c.transform(1,shear*.47,0,1,0,0);
    oval(c,0,H*.81,half*.87,H*.255,'#171825');
    oval(c,0,H*.70,half*.74,H*.24,'#353645');
    path(c,[[-half*.59,H*.77],[0,H*.71],[half*.59,H*.77]],'#121722',max(1.5,r*.065));
    if(abs(sine)>.25){
      path(c,[[-half*.59,-H*.27],[-half*.7,H*.04],[-half*.56,H*.27],[-half*.7,H*.44]],'#100f19',2.8);
      path(c,[[half*.59,H*.22],[half*.45,H*.38],[half*.63,H*.51]],'#100f19',2.3);
    }
    c.restore();
  }
  function smoke(c,point,t,fire,scale,trail=false) {
    c.save();c.translate(...point);c.scale(scale,scale);
    const N=trail?6:16;
    // The seed is per particle, independent of display refresh rate.
    for(let i=0;i<N;i++){
      const p=fract(t*(trail?.89:fire?.55:.43)+i*.618);
      const f=sin(Math.PI*p), a=(trail?.17:fire?.64:.48)*f;
      const x=(seed(i*7)-.5)*(25+59*p)+p*36+sin(p*8+i)*p*14;
      const y=-p*(trail?87:fire?213:160)-(fire?41:0);
      const rad=(trail?9:15)+(trail?15:41)*p;
      const k=(fire?26:68)+Math.floor(seed(i)*42+27*p);
      haze(c,x,y,rad,[k,k+3,k+10].join(','),a);
      oval(c,x+rad*.24,y,rad*.53,rad*.47,rgba([k,k+4,k+11].join(','),a*.29));
    }
    c.restore();
  }
  function fire(c,point,t,scale) {
    c.save();c.translate(...point);c.scale(scale,scale);
    haze(c,0,-29,102,'255,112,24',.5+.09*sin(20*t));
    for(let i=0;i<10;i++){
      const x=(seed(i+16)-.5)*72,y=2-16*seed(i);
      const h=(33+68*seed(7*i))*(.9+sin(t*11+i*3)*.15);
      const w=9+seed(i*5)*16, flick=sin(t*10+i)*15,tip=x+flick+10;
      const grad=c.createLinearGradient(x,y,x,y-h);
      grad.addColorStop(0,'#fff4a8');grad.addColorStop(.31,'#ffca32');grad.addColorStop(.68,'#ff6615');grad.addColorStop(1,'#ff410364');
      c.beginPath();c.moveTo(x-w,y);
      c.bezierCurveTo(x-w*1.4,y-h*.48,tip-w,y-h*.64,tip,y-h);
      c.bezierCurveTo(tip+w*.25,y-h*.51,x+w*1.2,y-h*.36,x+w,y);
      c.quadraticCurveTo(x,y+8,x-w,y);c.fillStyle=grad;c.fill();
    }
    for(let i=1;i<11;i++){
      const p=fract(t*.96+seed(i)*2),x=sin(i*26)*32+p*30;
      path(c,[[x,-50-p*84],[x+1,-54-p*84]],rgba('255,205,86',1-p),1.9);
    }
    c.restore();
  }
  function flare(c,pt,r,color,a) {
    if (a<=0) return;
    const [x,y]=pt; haze(c,x,y,r,color,.78*a);
    oval(c,x,y,r*.2,r*.116,rgba(color,a));oval(c,x,y,r*.079,r*.058,rgba('255,252,227',a));
  }
  // One re-used transparent scratch surface for source-atop marks.
  let scratch;
  function buffer(w,h) {
    if (!scratch) {
      const el=typeof OffscreenCanvas==='function'?new OffscreenCanvas(w,h):document.createElement('canvas');
      scratch=el.getContext('2d');
    }
    if(scratch.canvas.width!==w)scratch.canvas.width=w;
    if(scratch.canvas.height!==h)scratch.canvas.height=h;
    scratch.setTransform(1,0,0,1,0,0); scratch.clearRect(0,0,w,h);
    return scratch;
  }
  function draw(ctx,image,meta,dir,x,y,scale=1,opts={}) {
    if(!ctx||!image||!meta?.rig||scale<=0||image.complete===false||image.naturalWidth===0)return false;
    const w=meta.width,h=meta.height,s=meta.scale,[cx,cy]=meta.pivot;
    const d=((Math.round(dir)%8)+8)%8,a=d*TAU/8,C=cos(a),S=sin(a);
    const P=([x,y,z])=>[x*C-y*S,-.5*(x*S+y*C)-.866025404*z];
    const rig=meta.rig, lamps=rig.lights||[], wheels=rig.wheels||[];
    const cut=[d%4*w,Math.floor(d/4)*h,w,h];
    const level=severity[opts.stage]||0,t=Number.isFinite(opts.time)?opts.time:0;
    const ruined=level===5, burns=level===4;
    const lights=ruined?'broken':opts.headlights||'off';
    const flat=opts.flat===true?0:Number.isInteger(opts.flat)?opts.flat:-1;
    const [low,high]=meta.bounds;
    const half=max(abs(low[0]),abs(high[0])),L=high[1]-low[1];
    const size=max(.48,min(1.5,half/110));
    const engine=rig.engine||[0,low[1]*.7,high[2]*.55], heat=P(engine);
    const behind=engine[0]*S+engine[1]*C>1;
    const vehicle=opts.key||meta.key||'';
    const bike=lamps.length===1 && wheels.length===2;
    const rider=bike||['speedboat','rowboat','tractor','forklift','digger'].includes(vehicle);
    const protect=rig.driver && (C>.1 || rider);
    const face=protect ? P([rig.driver[0],rig.driver[1]-9,rig.driver[2]+(rider?65:47)]) : null;
    function fx(){
      if(level===3||burns)smoke(ctx,heat,t,burns,size);
      if(burns)fire(ctx,heat,t,size);
    }
    ctx.save();
    try {
      ctx.translate(x,y);ctx.scale(scale*s,scale*s);
      if(opts.shadow!==false){
        // Use the matching exported shadow layer separately if available.
        ctx.save();ctx.scale(1,.5);ctx.rotate(-a);
        oval(ctx,0,0,half*.9,L*.47,'#08101c37');ctx.restore();
      }
      if(lights==='on'){
        for(const q of lamps) {
          const [u,v]=P([q[0],q[1],0]);
          ctx.save();ctx.translate(u,v);ctx.scale(1,.5);ctx.rotate(-a);
          const g=ctx.createLinearGradient(0,0,0,283*size);
          g.addColorStop(0,'rgba(255,242,170,.28)');g.addColorStop(1,'rgba(255,247,193,0)');
          ctx.beginPath();ctx.moveTo(-11,0);ctx.lineTo(-92*size,283*size);ctx.lineTo(92*size,283*size);ctx.lineTo(11,0);ctx.closePath();
          ctx.fillStyle=g;ctx.fill();ctx.restore();
        }
      }
      if(behind||bike)fx();
      if(opts.exhaust&&rig.exhaust&&!ruined&&C>0)smoke(ctx,P(rig.exhaust),t,false,size*.75,true);
      const marked=level>0||flat>=0||lights==='broken'||lights==='off';
      if(!marked)ctx.drawImage(image,...cut,-cx/s,-cy/s,w/s,h/s);
      else {
        const c=buffer(w,h);c.save();
        try {
          c.drawImage(image,...cut,0,0,w,h);c.translate(cx,cy);c.scale(s,s);
          c.globalCompositeOperation='source-atop';
          if(level>0){
            c.save();
            // Fade gently across a visible occupant instead of cutting a hole in the roof.
            if(ruined) {
              c.fillStyle='rgba(34,30,36,.81)';
              if(face){
                const [u,v]=face;
                const g=c.createRadialGradient(u,v,5,u,v,rider?59:43);
                g.addColorStop(0,'rgba(34,30,36,.22)');
                g.addColorStop(.46,'rgba(34,30,36,.56)');
                g.addColorStop(1,'rgba(34,30,36,.81)');
                c.fillStyle=g;
              }
              c.fillRect(-cx/s,-cy/s,w/s,h/s);
              for(let i=0;i<19;i++){
                const q=P([(seed(i+3)-.5)*half*1.74,(seed(i+11)-.5)*L,high[2]*.75]);
                const fade=face?min(1,Math.hypot(q[0]-face[0],q[1]-face[1])/(120*size)):1;
                haze(c,...q,(44+seed(i+2)*70)*size,i%4?'11,14,20':'129,57,26',.61*fade*fade);
              }
            }
            const side=S>.001?-1:1;
            const fender=[side*half*.8,low[1]*.6,engine[2]*.74];
            const quarter=[side*half*.83,high[1]*.64,engine[2]*.68];
            const broad=Math.abs(S)<.35;
            const nearest=broad&&C<0?quarter:fender;
            damage(c,P(nearest),size*40,9,ruined);
            if(level>=2){
              damage(c,P(quarter),size*44,22,ruined);
              if(!behind)damage(c,heat,size*66,77,ruined);
              damage(c,P([side*.88*half,0,engine[2]*.74]),size*54,51,ruined);
            }
            if(level>=3&&!behind)haze(c,...heat,101*size,'26,17,17',.66);
            c.restore();
          }
          if(flat>=0 && wheels[flat])flatTire(c,P,wheels[flat],S,C);
          if(C>.1&&lights!=='on')for(const q of lamps) {
            const [u,v]=P(q),r=13*size;
            oval(c,u,v,r*C,r*.54,lights==='broken'?'#202631':'#28334850',-.4*S);
            if(lights==='broken')path(c,[[u-r*.46,v-4],[u+1,v-1],[u-1,v+2],[u+r*.45,v+5]],'#8092a8',1.5);
          }
        } finally { c.restore(); }
        ctx.drawImage(c.canvas,-cx/s,-cy/s,w/s,h/s);
      }
      if(lights==='on' && C>-.05)for(const q of lamps)flare(ctx,P(q),size*47,'255,243,175',C>.1?1:.52);
      if(!ruined && !bike && opts.hazards && fract(t*1.65)<.51)for(const q of lamps){
        const p=C>0?q:[q[0],high[1]-7,q[2]*.88];
        flare(ctx,P(p),size*39,'255,119,6',.98);
      }
      if(!ruined&&opts.beacon&&rig.beacon){
        const [bx,by,bz]=rig.beacon;
        const narrow=abs(bx)>10||['digger','forklift','tractor','fishing_boat'].includes(vehicle);
        const amber=narrow||vehicle==='tow_truck';
        const seq=fract(t*2.52);
        for(const sign of [-1,1]){
          const pulse=(seq<.5)===(sign===1);
          flare(ctx,P([bx+sign*(narrow?4:36),by,bz]),44*size,
            amber?'255,158,20':sign<0?'255,46,32':'42,156,255',pulse?.98:.13);
        }
      }
      if(!behind&&!bike)fx();
      if(opts.exhaust&&rig.exhaust&&!ruined&&C<=0)smoke(ctx,P(rig.exhaust),t,false,size*.75,true);
      return true;
    } finally {ctx.restore();}
  }
  root.DistrictFleet={draw};
})(globalThis);
