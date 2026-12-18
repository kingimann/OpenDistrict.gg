// OpenDistrict | vehicle occupants. Load after the matching wardrobe.js.
(function(){
'use strict';
const rootURL=new URL('rides/',document.currentScript?.src||document.baseURI);
const images=new Map(), pending=[];
function loadRideImage(file){
 if(!images.has(file)){
  const image=new Image();
  image.src=globalThis.DistrictRideEmbedded?.[file] || new URL(file,rootURL).href;
  images.set(file,image); pending.push(image.decode());
 }
 return images.get(file);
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

// Draw in the same 336 by 504 coordinate space as the on-foot rig. All joint
// targets are transformed back from the vehicle and stay anchored as it turns.
function resolveLook(input) {
  const obj = input || {}, W=globalThis.Wardrobe;
  if (Object.keys(obj).every(k=>k==='body')) return W.clean({body:obj.body===1?1:0,head:1,hat:0,top:1,topColor:obj.body===1?13:6,legs:3,legColor:1,shoes:1,shoeColor:4,gloves:0});
  return W.clean({...W.basics(obj.body===1?1:0),...obj});
}
function paintRider(g,input,row,pose) {
 const look=resolveLook(input), mirror=row>4?-1:1, j=row>4?8-row:row;
 const R=globalThis.Wardrobe.skeleton(look,j);
 const a=j*Math.PI*.25, u=Math.sin(a), v=Math.cos(a);
 const {hip:[x,y],s}=pose, lean=(pose.lean||0)*mirror, ca=Math.cos(lean),sa=Math.sin(lean);
 const norm=([px,py])=>[(px-x)*mirror/s,(py-y)/s];
 const spin=(x,y)=>[ca*x-sa*y,sa*x+ca*y];
 const contacts=pose.hands?.map(norm),soles=pose.feet?.map(norm);
 const ride=pose.mode==='ride',sit=pose.mode==='drive';
 g.save();g.imageSmoothingEnabled=true;g.imageSmoothingQuality='medium';g.translate(x,y);g.scale(s*mirror,s);
 function arm(i){
   const side=j===0||j===4?(i?1:-1):i?-1:1;
   const sh=spin(side*(R.tw*.5+1)*v,-84+(i?1:-1)*u*8);
   const hand=contacts?.[i]||[62*side*v+10*u,13];
   const dx=hand[0]-sh[0],dy=hand[1]-sh[1];
   const reach=Math.hypot(dx,dy);
   const bend=Math.max(7,Math.sqrt(Math.max(0,60*60-reach*reach*.25))*.65);
   const elbow=[sh[0]+dx*.46-bend*u*.58+side*19*v,sh[1]+dy*.46+bend*(.55+.33*u)];
   const flip=side*v>0;
   dressedArm(g,R,sh,elbow,hand,flip);
   g.save();g.translate(...hand);g.rotate(jointAngle(elbow,hand));g.scale(flip?-1:1,1);
   g.drawImage(R.palm,-21,-20);g.restore();
 }
 function leg(i){
   if(!soles)return;
   const side=j===0||j===4?(i?1:-1):i?-1:1;
   const q=R.legParts[side*v>0?1:0],hip=[side*R.tw*.25*v,8+(i?1:-1)*u*5];
   const sole=soles[i], angle=(pose.roll?.[i]||0)*mirror;
   const ankle=[sole[0]+33*Math.sin(angle)-u*5,sole[1]-33*Math.cos(angle)];
   const dx=ankle[0]-hip[0],dy=ankle[1]-hip[1];
   const r=Math.hypot(dx,dy), bend=Math.sqrt(Math.max(0,79**2-r*r*.25));
   const knee=pose.knees?norm(pose.knees[i]):[
     hip[0]+dx*.50+u*bend*(ride?1.01:.77)+v*side*(ride?15:4),
     hip[1]+dy*.47+(ride?19*v:6*v)-u*bend*dx/Math.max(r,60)*.8
   ];
   paintBentLeg(g,q,hip,knee,ankle,angle,j===2,j>2,i===0,1);
 }
 function torso(){
   g.save();g.rotate(lean);g.drawImage(R.torso,-168,-292);g.restore();
 }
 function face(){
   g.save();g.rotate(lean);g.translate(R.neckX-168,-114);g.rotate(mirror*(pose.tilt||0));
   g.drawImage(R.makeFace(pose.expression||'neutral'),-R.neckX,-178);g.restore()
 }
 function seat(){
   if(!soles)return;
   g.save();g.beginPath();g.ellipse(0,9,R.tw*.49,21,0,0,Math.PI*2);g.clip();
   g.drawImage(R.legs,-168,-292);g.restore();
 }
 if(pose.layer!=='front'){
    leg(0);if(j!==0)arm(0);
 }
 if(pose.layer!=='back'){
    if(j===4)arm(1);
    seat();leg(1);torso();
    if(j===0)arm(0);
    if(j!==4)arm(1);
    face();
 }
 g.restore();
}

// Geometry, cell scale, and pivot are from the 30-degree world model export.
// Attachment coordinates in centimetres. Axes point right, rearward, up.
// Motorized foot anchors refer to boots. Move the sole down to its peg or floorboard.
const rideModels={
 bicycle:{image:loadRideImage('bicycle.webp'),scale:1.7748079299926758,pivot:326.9689025878906,
   saddle:[0,20,99],grip:[28,-26,103],foot:[14,7,31],wheel:[54,34],crank:15,lean:.314},
 motorbike:{image:loadRideImage('motorbike.webp'),scale:1.7809765338897705,pivot:311.7613525390625,
   saddle:[0,14,85],grip:[28,-40,101],foot:[25,3,36],sole:[0,-8],wheel:[68,31],crank:0,lean:.285},
 scooter:{image:loadRideImage('scooter.webp'),scale:1.8559627532958984,pivot:321.4061584472656,
   saddle:[0,19,82],grip:[28,-33,108],foot:[14,-8,36],sole:[-6,-10],wheel:[61,24],crank:0,lean:.157}
};
function drawBike(g,look,row,x,y,k,turn,model='bicycle'){
 if(!Object.hasOwn(rideModels,model)||!Number.isInteger(row)||!Number.isFinite(turn)||!(k>0))return false;
 const m=rideModels[model];
 if(!m.image.naturalWidth)return false;
 row=(row%8+8)%8;
 const a=row*Math.PI/4,u=Math.sin(a),v=Math.cos(a);
 const P=([x,y,z])=>[x*v-y*u,-.5*(x*u+y*v)-.866025404*z];
 const t=turn*Math.PI*2,axis=P([0,m.foot[1],m.foot[2]]),[l,r]=m.wheel;
 const hands=[],feet=[],roll=[],far=row===0||row===4?-1:Math.sign(u);
 for(const side of [far,-far]){
    hands.push(P([side*m.grip[0],m.grip[1],m.grip[2]]));
    const q=side>0?t+Math.PI:t;
    feet.push(P([side*m.foot[0],m.foot[1]+(m.sole?.[0]||0)-m.crank*Math.cos(q),m.foot[2]+(m.sole?.[1]||0)-m.crank*Math.sin(q)]));
    roll.push(m.crank ? .14*u*Math.cos(q+.35) : 0);
 }
 const sway=m.crank?1.5*Math.sin(t):.3*Math.sin(t),lift=m.crank?1.12*Math.sin(2*t-.4):.35*Math.sin(t);
 const hip=P([sway,m.saddle[1],m.saddle[2]+4+lift]);
 const pose={hip,s:.405,lean:u*m.lean+.014*Math.sin(2*t),tilt:-u*m.lean*.87+.012*Math.cos(2*t+.23),hands,feet,roll,mode:'ride'};
 function pedal(i){
    if(!m.crank)return;
    const q=feet[i];
    g.save();g.lineCap='round';
    g.strokeStyle='#252934';g.lineWidth=3.2;g.beginPath();g.moveTo(...axis);g.lineTo(...q);g.stroke();
    g.strokeStyle='#767e89';g.lineWidth=1.3;g.stroke();
    g.translate(...q);g.rotate(roll[i]);g.fillStyle='#161c27';g.fillRect(-6,0,12,3.2);g.fillStyle='#d59744';g.fillRect(-4,1,8,1.4);
    g.restore();
 }
 g.save();g.translate(x,y);g.scale(1.035*k,1.035*k);
 const endOn=row===0||row===4;
 if(!endOn){pedal(0);paintRider(g,look,row,{...pose,layer:'back'});}
 const w=512/m.scale,h=448/m.scale;
 function shell(){g.drawImage(m.image,(row%4)*512,Math.floor(row/4)*448,512,448,-w/2,-m.pivot/m.scale,w,h)}
 shell();
 if(endOn){pedal(0);paintRider(g,look,row,{...pose,layer:'back'});}
 // The host advances a turn every 2.1 metres. Project rim markers independently
 // of crank speed so powered two-wheelers keep their feet planted on the pegs.
 if(Math.abs(u)>.1)for(const wheel of [-l,l]){
   const theta=turn*210/r+(wheel<0?1.7:0),rad=r*(m.crank ? .68 : .57);
   const p=P([-Math.sign(u)*(m.crank?2:4),wheel-rad*Math.cos(theta),r-rad*Math.sin(theta)]);
   g.save();g.translate(...p);g.rotate(theta*Math.sign(u));g.fillStyle=m.crank?'#ffdaa2':'#d4dbdf';
   g.fillRect(-1.9,-.9,3.8,1.8);g.restore();
 }
 pedal(1);paintRider(g,look,row,{...pose,layer:'front'});
 // At either end both knees flank the wheel. Restore the near fork,
 // handlebar console and tail over the rider in their own depth order.
 if(endOn){
   const [half,top]=row===0?
     (m.crank?[8,-75]:model==='scooter'?[24,-80]:[18,-71]):
     (m.crank?[6,-65]:model==='scooter'?[30,-70]:[17,-61]);
   g.save();g.beginPath();g.rect(-half,top,half*2,145);g.clip();shell();g.restore();
 }
 g.restore();return true;
}

// Volumetric sedan from world.json. Its 512 × 448 render cells use a
// 30 degree orthographic camera and centimetres to vehicle pixels.
// The original road anchor remains a ground point, independent of the roof.
const sedanRenderer = (() => {
 const path = d => new Path2D(d);
 const W=512,H=448,px=256,py=270.123779;
 const carFit=446/454; // Alpha bounds of the diagonal, including the bumpers
 const glass = [
   path('M190 169 L322 169 L331 232 L181 232 Z'),
   path('M243 185 L335 138 L381 194 L271 248 Z'),
   path('M251 181 L292 181 L336 220 L332 228 L254 228 Z'),
   path('M304 173 L333 158 L376 182 L312 217 Z'),
   path('M191 198 L321 198 L331 260 L181 260 Z'),
   path('M208 173 L179 158 L136 182 L200 217 Z'),
   path('M261 181 L220 181 L176 220 L180 228 L258 228 Z'),
   path('M269 185 L177 138 L131 194 L241 248 Z')
 ];
 // The seat, rim and shoulders are projected together. The roofline hides
 // the crown in profile, and the dashboard covers the bottom of the wheel.
 const config=[
   [296,187.4,.301,296,220.4,16.4,11.7,0],
   [312,173.6,.294,331,200,14,10.8,-.49],
   [280,189.7,.273,314,219.2,5.7,13,.31],
   [327,174,.261,354,184,6,10,.54],
   [215,204,.275,216,238,14,8,0],
   [183,176.5,.28,154,184,6,10,-.54],
   [224,191.6,.287,190,219.2,5.7,13,-.31],
   [229,196.1,.301,208,222.8,14,10.8,.46]
 ];
 const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
 const mix=(a,b,f)=>a+(b-a)*f;
 // The visible back, cushion and headrest are rendered from the same
 // upholstery mesh as both GLBs. Each view pivots at the headrest centre.
 const upholstery=loadRideImage('seat.webp');
 function seat(g,d,x,y,k=1,light=.87){
   const a=k/3;
   g.save();g.globalAlpha*=light;
   g.drawImage(upholstery,(d&3)*352,(d>>2)*280,352,280,x-176*a,y-60*a,352*a,280*a);
   g.restore();
 }
 // Match the driver to the window crop. Project the front row spacing of
 // 80 cm with the same orthographic camera for both headrests.
 const rowCenter=[[256,187.4],[284,184.5],[263,192],[301,182],[256,221],[208,181],[243,191],[197,183]];
 function rowSeat(g,d,side){
    const a=d*Math.PI/4, [x,y]=rowCenter[d],z=side*40*1.00580978;
    const foreground=(side<0&&d>=2&&d<=4)||(side>0&&(d===4||d===5));
    const shade=foreground?1:.79-.09*side*Math.sin(a);
    seat(g,d,x+z*Math.cos(a),y-z*.5*Math.sin(a),1.00580978,shade)
 }
 function wheelPoint(d,a){
   const [,,,x,y,rx,ry,r]=config[d], u=rx*Math.cos(a),v=ry*Math.sin(a);
   return [x+u*Math.cos(r)-v*Math.sin(r),y+u*Math.sin(r)+v*Math.cos(r)];
 }
 function steering(g,d,angle,front=false){
   const [,,,x,y,rx,ry,r]=config[d];
   g.save();g.translate(x,y);g.rotate(r);
   const grade=g.createLinearGradient(0,-ry,0,ry);
   grade.addColorStop(0,'#3f5363');grade.addColorStop(.55,'#182737');grade.addColorStop(1,'#0a101b');
   if(!front){
     g.fillStyle='#0f1a25';g.beginPath();g.moveTo(-5,0);g.lineTo(5,0);g.lineTo(10,17);g.lineTo(-11,17);g.closePath();g.fill();
     g.lineWidth=3.7;g.strokeStyle='#09121b';g.beginPath();g.ellipse(0,0,rx,ry,0,0,Math.PI*2);g.stroke();
     g.lineWidth=2.1;g.strokeStyle=grade;g.stroke();g.lineWidth=.67;g.strokeStyle='#a8b5ba';g.beginPath();g.ellipse(0,0,rx,ry+.5,0,3.85,5.59);g.stroke();
   }else{
     g.lineWidth=3.6;g.strokeStyle='#0e1823';g.beginPath();g.ellipse(0,0,rx,ry,0,.27,Math.PI-.27);g.stroke();
   }
   g.scale(rx/16,ry/16);g.rotate(angle);
   g.strokeStyle='#132231';g.lineWidth=4;g.lineCap='round';
   g.beginPath();g.moveTo(-15,-2);g.lineTo(0,2);g.lineTo(15,-2);g.moveTo(0,2);g.lineTo(0,14);g.stroke();
   g.strokeStyle='#8ea7b8';g.lineWidth=1;g.stroke();
   g.fillStyle='#0e1923';g.beginPath();g.ellipse(0,0,7.7,6.6,0,0,Math.PI*2);g.fill();
   g.fillStyle='#324655';g.beginPath();g.ellipse(0,0,6,5,0,0,Math.PI*2);g.fill();
   g.fillStyle='#c7d3d8';g.fillRect(-2,-1,4,1.6);g.restore()
 }
 function seatPose(d,angle,bob){
   const [hx,hy,s]=config[d],lean=(d===7||d===6?-.04:d===2||d===1?.04:0)+.058*angle;
   let a=wheelPoint(d,Math.PI+.41+angle),b=wheelPoint(d,-.41+angle);
   if(d===6||d===5||d===1)[a,b]=[b,a];
   return {hip:[hx-lean*182*s,hy+182*s+bob],s,lean,tilt:angle*.13,hands:[a,b],mode:'drive'};
 }
 function seated(g,input,d,angle,t,moving,f){
   const [x,y,s,wx,wy]=config[d],W=globalThis.Wardrobe,o=resolveLook(input);
   const mir=d>4?-1:1,j=d>4?8-d:d,R=W.skeleton(o,j);
   const away=j>=3,side=j===2,oblique=j===1||j===3;
   const rock=moving?Math.sin(t*3.3)*.25+Math.sin(t*6.9)*.16:0;
   const entering=f!=null&&f<23,slide=entering?1-smooth((f-16)/3):0;
   const sink=entering?2.2*smooth((f-16)/3)*(1-smooth((f-19)/4)):0;
   const lean=angle*.072-.05*slide,headX=x+angle*2.2+4*slide,headY=y+rock+sink+slide*1.5;
   const neckY=headY+17.5*s/.294,bs=s*1.29;
   const torsoX=headX-(oblique||side?2.6:0)*mir;
   const beltY=neckY+32, reach=oblique?10:side?2:14;
   const handL=wheelPoint(d,Math.PI+.42+angle),handR=wheelPoint(d,-.42+angle);
   const farHand=(mir>0?handR:handL),nearHand=(mir>0?handL:handR);
   const contact=side||away&&oblique?
       [wheelPoint(d,-1.2+angle),wheelPoint(d,2.59+angle*.7)]:
       [farHand,nearHand];
   if(entering){
     const release=smooth((f-16)/6),p=knot(f);
     contact[1]=[mix(p[10],contact[1][0],release),mix(p[11],contact[1][1],release)];
   }
   if(d===6||d===5)contact[1]=wheelPoint(d,.55+angle*.7);
   const shoulders=[[torsoX+reach*mir,neckY+4.8-(oblique?3:0)],[torsoX-reach*mir,neckY+4.8+(oblique?3:0)]];
   function arm(i){
     const h=contact[i],q=shoulders[i],a=bs*.89,el=[mix(q[0],h[0],.51)+mir*(i?-4:2),Math.max(q[1],h[1])+7.4];
     if(side||away){el[0]=q[0]+mir*12;el[1]=q[1]+9}
     const v=p=>[p[0]/a,p[1]/a];
     g.save();g.scale(a,a);dressedArm(g,R,v(q),v(el),v(h),i===0);g.restore();
   }
   function glove(i){
     const h=contact[i];g.save();g.translate(...h);g.rotate(i?.36:-.36);g.scale((i?1:-1)*s*.90,s*.89);g.drawImage(R.palm,-21,-20);g.restore();
   }
   if(j===4||j===3){steering(g,d,angle);if(j===3){arm(0);glove(0)}}
   if(!away)arm(0);
   g.save();g.translate(torsoX,neckY-1);g.scale(mir*bs,bs);g.rotate(mir*lean);g.drawImage(R.torso,-R.neckX,-177);g.restore();
   if(!away){
      // Belt crosses the driver's outside shoulder, below the chin.
      const dx=d===7?1:d===1?.7:1;
      g.save();g.beginPath();g.moveTo(torsoX+dx*10,neckY+1);g.lineTo(torsoX-10,beltY);g.lineWidth=3;g.strokeStyle='#162332';g.stroke();
      g.lineWidth=.7;g.strokeStyle='#677887';g.stroke();g.restore();
   }
   if(j!==4){arm(1);if(!away)steering(g,d,angle);glove(0);glove(1)}
   g.save();g.translate(headX,headY);g.rotate(.12*angle+rock*.008+slide*.02);g.scale(mir*s,s*.947);
   const blink=moving&&t%4.85>4.68&&t%4.85<4.78;
   g.drawImage(R.makeFace(blink?'blink':'neutral'),-R.neckX,-111);
   g.restore();
 }
 function interior(g,d){
   const [hx,hy]=config[d];
   g.save();g.clip(glass[d]);
   const tint=g.createLinearGradient(0,hy-22,0,hy+44);
   tint.addColorStop(0,'#0a141e');tint.addColorStop(.53,'#1a2b3b');tint.addColorStop(1,'#121c2a');
   g.fillStyle=tint;g.fillRect(116,111,280,166);
   // Positive local X is the driver. Only the nearer backrest may
   // obscure the actor, and only on the passenger or rear side.
   if(d!==2&&d!==3&&d!==4)rowSeat(g,d,-1);
   if(d!==4&&d!==5)rowSeat(g,d,1);
   g.restore();
   // Cover the baked steering hardware in the secondary front pane.
   if(d===2||d===6){
    g.save();if(d===6){g.translate(512,0);g.scale(-1,1)}
    const pane=path('M306 115 L355 149 L355 191 L351 207 L306 169 Z');
    g.clip(pane);const shade=g.createLinearGradient(0,120,0,210);
    shade.addColorStop(0,'#354e64');shade.addColorStop(1,'#16283b');
    g.fillStyle=shade;g.fillRect(301,105,60,130);
    g.fillStyle='#a7cbdf18';g.fill(path('M306 131 L349 182 L349 193 L306 139Z'));g.restore()
   }
 }
 function dashboard(g,d,angle){
   g.save();g.clip(glass[d]);
   const layer=(shape,fill,stroke)=>{g.fillStyle=fill;g.fill(shape);g.strokeStyle=stroke;g.lineWidth=1.4;g.stroke(shape)};
   if(d===0||d===1||d===7){
     g.save();if(d===1){g.translate(512,0);g.scale(-1,1)}
     const dash=d===0?path('M174 224 Q209 219 255 222 Q318 219 345 224 L345 241 L170 241Z'):
       path('M117 180 Q163 206 205 221 L249 240 L249 266 L125 228 Z');
     layer(dash,'#162434','#496072');g.restore();
     if(d===0){
       g.fillStyle='#111d28';g.fillRect(254,167,3,8);
       layer(path('M244 173H268Q270 173 270 175V178Q270 180 268 180H244Q242 180 242 178V175Q242 173 244 173Z'),'#0a141f','#344557');
       g.fillStyle='#61788a';g.fillRect(245,175,22,2);
     }
   }else if(d===2||d===6){
     g.fillStyle='#182636';g.fillRect(160,225,195,14)
   }
   g.restore()
 }
 function reflections(g,d){
   const [x,y]=config[d],rear=d>=3&&d<=5;
   g.save();g.clip(glass[d]);
   if(d===2||d===3||d===4)rowSeat(g,d,-1);
   if(d===4||d===5)rowSeat(g,d,1);
   if(d===4){
     g.fillStyle='#101d2a';g.fill(path('M177 249 Q255 243 334 249 L334 275 L177 275Z'));
     g.strokeStyle='#324457';g.lineWidth=.95;g.stroke(path('M177 249 Q255 243 334 249'));
   }
   const shade=g.createLinearGradient(x,y-22,x,y+38);
   shade.addColorStop(0,'rgba(9,25,46,.58)');shade.addColorStop(.42,'rgba(64,118,161,.15)');shade.addColorStop(1,'rgba(8,25,43,.31)');
   g.fillStyle=shade;g.fillRect(120,125,280,145);
   if(d>=2&&d<=5){g.fillStyle=d===2||d===3?'#11233859':'#1f395133';g.fillRect(120,125,280,145)}
   const sign=d===1?-1:1;
   g.globalAlpha*=.092;g.fillStyle='#ddf0ff';g.beginPath();
   for(const [a,w] of [[-31,11],[-16,2],[62,6]]){
    const u=x+sign*a;g.moveTo(u-sign*72,y+50);g.lineTo(u+sign*23,y-52);g.lineTo(u+sign*(w+23),y-52);g.lineTo(u+sign*(w-72),y+50);g.closePath()
   }
   g.fill();g.restore()
 }
 // A single continuous track, reversed verbatim on exit. At each knot:
 // source frame, waist, scale, bend, head angle, far foot, near foot, near hand.
 const approach=[
   [0,354,266,.362, .00, .00,340,329,365,336,370,265],
   [2,352,268,.362,-.10,-.04,340,329,365,336,366,266],
   [5,379,273,.361,-.12,-.06,352,338,390,345,391,274],
   [7,375,273,.355,-.18,-.07,339,324,390,345,385,268],
   [9,348,265,.344,-.33,-.03,300,302,372,319,367,262],
   [11,316,260,.330,-.39, .02,274,291,340,310,339,263],
   [13,286,254,.314,-.25, .09,244,288,309,299,306,263],
   [15,254,251,.300,-.13, .08,223,281,267,289,276,254],
   [17,236,252,.301,-.07, .04,208,282,240,287,265,242],
   [19,231.19,250.58,.301,-.04,0,208,282,240,287,247,235],
   [22,231.19,250.58,.301,-.04,0,208,282,240,287,234,224]
 ];
 function knot(f){
   let i=0;while(i<approach.length-2&&approach[i+1][0]<f)i++;
   const a=approach[Math.max(0,i-1)],b=approach[i],c=approach[i+1],d=approach[Math.min(i+2,approach.length-1)];
   const span=c[0]-b[0],u=Math.max(0,Math.min(1,(f-b[0])/span)),v=1-u;
   return b.map((y,j)=>{
     const m=y===a[j]||y===c[j]?0:span*(c[j]-a[j])/(c[0]-a[0]);
     const n=y===c[j]||c[j]===d[j]?0:span*(d[j]-y)/(d[0]-b[0]);
     return mix(y,c[j],smooth(u))+u*v*(v*m-u*n);
   });
 }
 // The hinge remains at the A pillar. Perspective changes the apparent door
 // width and the slope of its windows. Both hand and handle share this transform.
 // Pivot at the front crease. The silver grip in sedan.glb is centred
 // at [93.3,76,18] centimetres. Project that same point into the SW cell.
 const carScale=1.00580978,diagonal=carScale*Math.SQRT1_2;
 const grip=[px+(93.3-18)*diagonal,py+(93.3+18)*diagonal*.5-76*carScale*Math.sqrt(.75)];
 const hingeX=251,hingeY=253;
 function handlePosition(open){
   const [a,b]=hinge(open),r=grip[0]-hingeX;
   return [hingeX+a*r,grip[1]+b*r];
 }
 const doorOutline=path('M251 253 L282 182 L312 166 L322 219 L326 231 L326 269 L258 304 L252 301 Z');
 const doorPanel=path('M251 253 L319 219 L326 231 L326 269 L258 304 L252 301Z');
 const doorPane=path('M255 248 L283 183 L310 170 L317 217Z');
 // The hinge axis stays vertical. Project the moving panel's base into
 // the same 2:1 camera, starting 45 degrees from horizontal in world space.
 function hinge(open) {
   const theta=-Math.PI/4+open*1.644;
   return [Math.SQRT2*Math.cos(theta),.5+.5*Math.SQRT2*Math.sin(theta)];
 }
 function door(g,im,open){
   const [a,b]=hinge(open);
   g.save();
   g.translate(hingeX,hingeY);g.transform(a,b,0,1,0,0);g.translate(-hingeX,-hingeY);
   g.lineJoin='round';
   g.strokeStyle='#343947';g.lineWidth=1+3*open;g.stroke(doorOutline);
   g.save();g.clip(doorPane);g.fillStyle='rgba(38,62,85,.49)';g.fillRect(248,160,91,97);
   g.fillStyle='rgba(168,210,238,.13)';g.fill(path('M245 238 L305 164 L316 170 L256 241Z'));g.restore();
   g.lineWidth=2;g.strokeStyle='#1c202a';g.stroke(doorPane);
   g.save();g.clip(doorPanel);g.drawImage(im,3*W+246,H+213,87,98,246,213,87,98);
   // The lip, handle, mounting pocket and door paint travel as one piece.
   // Rebuild only the paint below the fixed mirror, clear of the grip.
   g.save();g.translate(hingeX,hingeY);g.transform(1,-.5,0,1,0,0);
   g.drawImage(im,3*W+290,H+232,1,20,0,-1.5,33,20);
   g.restore();
   g.restore();g.restore();
   g.save();
   g.clip(path('M255 244 L259 237 L265 236 L276 242 L277 249 L272 253 L267 253 L257 248Z'));
   g.drawImage(im,3*W+250,H+231,31,27,250,231,31,27);g.restore();
 }
 function aperture(g){
   g.save();g.clip(doorOutline);
   const dark=g.createLinearGradient(266,171,310,299);dark.addColorStop(0,'#27384b');dark.addColorStop(.63,'#111a28');dark.addColorStop(1,'#060e1c');
   g.fillStyle=dark;g.fillRect(242,160,90,152);
   seat(g,7,296,205,1.1,.93);g.fillStyle='#314353';
   g.fill(path('M270 264 Q291 258 317 242 L324 258 L281 277 Z'));
   g.strokeStyle='#657686';g.lineWidth=2.2;g.stroke(path('M255 296 L327 260'));
   g.strokeStyle='#0c1423';g.lineWidth=6;g.stroke(doorOutline);g.restore();
 }
 function entering(g,im,look,f) {
   const open=smooth((f-1.4)/5.2)*(1-smooth((f-15.6)/7.4));
   const [,hx,hy,s,lean,tilt,lx,ly,rx,ry,nx,ny]=knot(f);
   const seated=seatPose(7,0,0),u=smooth((f-7)/6),v=smooth((f-16)/6);
   // Release the handle once the latch moves. The arm folds as the driver
   // steps around the latch, then reaches for the steering column.
   const release=smooth((f-4.05)/1.72),reach=smooth((f-12.9)/3.4);
   const [gripX,gripY]=handlePosition(open);
   const hold=smooth(f/1.4)*(1-release);
   const palmX=mix(mix(hx-17,hx-37,release),gripX,hold);
   const palmY=mix(hy-6-u*20,gripY,hold);
   const hand0=[mix(palmX,seated.hands[0][0],reach),mix(palmY,seated.hands[0][1],reach)];
   const hand1=[mix(nx,seated.hands[1][0],v),mix(ny,seated.hands[1][1],v)];
   // The torso eases down onto the cushion and recovers as the latch seats.
   const settle=smooth((f-16)/3)*(1-smooth((f-19)/4));
   const pose={hip:[hx,hy+2.2*settle],s,lean,tilt:tilt+.038*settle,hands:[hand0,hand1],feet:[[lx,ly],[rx,ry]],mode:'enter'};
   if(open>0){
     g.save();g.globalAlpha*=smooth(open*7);aperture(g);g.restore();
     g.save();g.fillStyle='rgba(5,12,21,'+(.18*open)+')';g.beginPath();g.ellipse(297,313+open*23,56*open,11,.3,0,Math.PI*2);g.fill();g.restore();
     if(f<6.35){g.save();g.globalAlpha*=smooth(open*26);door(g,im,open);g.restore();}
   }
   if(f<12){g.save();g.fillStyle='rgba(4,13,24,'+(.25*(1-smooth((f-7)/5)))+')';g.beginPath();g.ellipse((lx+rx)/2,(ly+ry)/2,33,9,0,0,Math.PI*2);g.fill();g.restore();}
   // The roof pillar hides the driver as they duck into the footwell.
   g.save();
   if(f>7) {
     const mask=new Path2D(glass[7]);mask.addPath(doorOutline);
     
     // The open side of the door remains clear of the B pillar as the actor steps in.
     if(f<14) {
       const side=301+45*smooth((f-11)/3);
       mask.addPath(path('M'+side+' 178 L321 141 L435 141 L435 358 L322 358 L'+side+' 277Z'));
     }
     g.clip(mask);
   }
   paintRider(g,look,7,pose);
   g.restore();
   if(open>0&&f>=6.35){g.save();g.globalAlpha*=smooth(open*26);door(g,im,open);g.restore();}
 }
 function render(g,look,d,x,y,k,t,moving,f){
   const im=loadRideImage('sedan.webp');
   if(!im||!im.naturalWidth||!(k>0))return false;
   g.save();
   try{
     g.translate(x,y);g.scale(k*carFit,k*carFit);g.translate(-px,-py);
     g.imageSmoothingEnabled=true;g.imageSmoothingQuality="medium";
     g.drawImage(im,(d%4)*W,(d>>2)*H,W,H,0,0,W,H);
     interior(g,d);
     const angle=moving ? .23*Math.sin(t*2.75)+.115*Math.sin(t*4.8) : 0;
     if(f!=null&&f<17){g.save();g.clip(glass[d]);steering(g,d,angle);g.restore();}
     if(f!=null&&f<17)entering(g,im,look,f);
     else{
       g.save();g.clip(glass[d]);seated(g,look,d,angle,t,moving,f);g.restore();
     }
     if(f!=null&&f>=17&&f<23){
       const open=1-smooth((f-15.6)/7.4);
       g.save();g.globalAlpha*=smooth(open*7);aperture(g);g.restore();g.save();g.globalAlpha*=smooth(open*26);door(g,im,open);g.restore();
       g.save();g.fillStyle='rgba(5,12,21,'+(.18*open)+')';g.beginPath();g.ellipse(297,313+open*23,56*open,11,.3,0,Math.PI*2);g.fill();g.restore();
     }
     dashboard(g,d,angle);reflections(g,d);
   }finally{g.restore();}
   return true;
 }
 return render;
})();
function drawSedan(g,look,row,x,y,k,t,moving) {
 return sedanRenderer(g,look,((row%8)+8)%8,x,y,k,t,moving,null);
}
function drawEnter(g,look,floatingFrame,x,y,k) {
 return sedanRenderer(g,look,7,x,y,k,0,false,Math.max(0,Math.min(23,floatingFrame)));
}

loadRideImage('sedan.webp');
const ready=Promise.all([globalThis.Wardrobe.ready,...pending]).then(()=>undefined);
globalThis.DistrictRides=Object.freeze({ready,drawBike,drawSedan,drawEnter});
})();
