// This solver is shared by the stock sheets and the wardrobe. All distances
// are in 336 x 504 rig pixels, with a ground pivot at (168,474).
export type LegArt={layer: HTMLCanvasElement; ax:number; knee:number; footX:number}
export type Point=[number,number]
export const strideLength=184
export function lowStep(cycle:number,side:number) {
  // There are two short double-support periods. The planted foot travels
  // backward at exactly the rate the actor travels forward in the world.
  const stance=.54,t=((cycle+(side>0?.5:0)+.02)%1+1)%1
  if(t<=stance)return {offset:strideLength*(stance/2-t),lift:0,planted:true}
  const r=(t-stance)/(1-stance),b=Math.sin(Math.PI*r)
  // Match the velocity of the planted foot on both sides of the handoff.
  return {offset:strideLength*(stance/2-t+r*r*(3-2*r)),lift:20*b*b,planted:false}
}
export function lowRoot(face:number,cycle:number,moving:boolean,depth:number){
  const a=face*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
  const wave=Math.sin(Math.PI*2*cycle)
  return {x:(-27*u+ (moving?4*wave*v:0))*depth,
          y:(61+3*Math.abs(v)+(moving?3.4*Math.cos(Math.PI*4*cycle):1.35*wave))*depth}
}
export function lowJoints(q:LegArt,s:number,j:number,travel:number,gait:number,moving:boolean,depth:number,dx:number,dy:number){
  const a=j*Math.PI/4,u=Math.sin(a),v=Math.cos(a)
  const b=travel*Math.PI/4,m=Math.hypot(Math.sin(b),2*Math.cos(b))
  const tx=Math.sin(b)/m,tz=2*Math.cos(b)/m
  const step=lowStep(gait,s)
  const sideStep=Math.abs(Math.sin(b-a))
  const inc=moving?step.offset*(1-.34*sideStep):0,lift=moving?step.lift:0
  const forward=s*(j===3?1:-1)
  const stagger=(moving?4+12*sideStep:23)*Math.pow(u,7)*depth
  const spread=depth*s*(5+(3+(moving?4*sideStep:0))*Math.abs(v))
  const shoeX=q.footX+spread+forward*stagger+tx*inc
  const shoeY=439+tz*inc*.5-lift+(s*1.6*v+forward*5*u)*depth
  const hip:Point=[q.ax+dx,305+dy+s*3*u*depth]
  const ankle:Point=[shoeX,shoeY]
  // Solve in a shallow sagittal plane. Project the outward knee axis only
  // after bending, so the front and rear rows keep separate kneecaps.
  const fore=(shoeX-hip[0])*u+(tz*inc+forward*8*depth)*v
  const drop=Math.max(18,134-dy-lift)
  const span=Math.max(1,Math.hypot(fore,drop))
  const flex=Math.sqrt(Math.max(0,67*67-Math.min(67,span*.5)**2))
  const push=flex*drop/span,up=flex*fore/span
  const bow=depth*(Math.abs(v)*s*(j===0||j===4?21:13)+u*3)
  const knee:Point=[(ankle[0]+hip[0])*.5+push*u+bow+(q.knee-(q.ax+q.footX)/2)*(1-depth),
    (hip[1]+439-lift)*.5-up+.5*tz*inc*.5+v*push*.24-2*depth]
  return {hip,knee,ankle,lift,planted:!moving||step.planted}
}
// The source images already contain finished pants, wear masks and footwear.
// Draw them between anchors with rounded joins and a separate rigid shoe.
export function paintBentLeg(g:CanvasRenderingContext2D,q:LegArt,hip:Point,knee:Point,ankle:Point,roll:number,sideView:boolean,back:boolean,far:boolean,depth:number) {
 const art=q.layer,w=sideView?26:24
 function section(A:Point,B:Point,srcX:number,srcY:number,endX:number,endY:number,thigh:boolean){
   const x=B[0]-A[0],y=B[1]-A[1],len=Math.max(.1,Math.hypot(x,y))
   const dx=endX-srcX,dy=endY-srcY,axis=Math.hypot(dx,dy)
   const t=thigh?12:14, bot=thigh?15:6
   g.save();g.translate(...A);g.rotate(Math.atan2(-x,y))
   g.beginPath();g.roundRect(-w,-t,w*2,len+t+bot,Math.min(19,(len+t+bot)/2));g.clip()
   // Preserve the widths of fabric folds as the leg turns toward the viewer.
   const sy=(len+t+bot)/(axis+(thigh?22:20))
   g.translate(0,-t);g.scale(1,sy);g.translate(0,thigh?10:13)
   g.rotate(Math.atan2(dx,dy))
   g.drawImage(art,0,0,336,thigh?405:431,-srcX,-srcY,336,thigh?405:431)
   g.restore()
 }
 function roundedCap(P:Point,cx:number,cy:number,r:number){
   g.save();g.translate(...P);g.beginPath();g.ellipse(0,0,r,r*.92,0,0,Math.PI*2);g.clip()
   g.drawImage(art,cx-14,cy-15,28,30,-r,-r,r*2,r*2)
   g.restore()
 }
 const thigh=()=>section(hip,knee,q.ax,305,q.knee,372,true)
 const shin=()=>section(knee,ankle,q.knee,372,q.footX,439,false)
 if(back){thigh();shin()}else{shin();thigh()}
 // A rounded piece of the same fabric closes the inside seam at deep flexion.
 roundedCap(knee,q.knee,373,(sideView?20:18)*(.75+.25*depth))
 // Fill the trouser cuff at the ankle before the shoe is drawn, without
 // shearing the shoe to match the shin's rotation.
 roundedCap([ankle[0],ankle[1]-7],q.footX,416,sideView?18:17)
 g.save();g.translate(...ankle);g.rotate(roll)
 g.drawImage(art,q.footX-68,430,136,59,-68,-9,136,59)
 g.restore()
}
