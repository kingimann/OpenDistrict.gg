export interface Injury {missing?:number; pop?:{bit:number;at:number}}
type Pose=Injury & {row:number;walked:number;state:string;t:number;hitT:number;shoveT?:number}
export function detach(z:Injury, bit:number, at:number){
  if(![1,2,4,8,16].includes(bit)||((z.missing??0)&bit)) return false
  z.missing=(z.missing??0)|bit
  z.pop={bit,at}
  return true
}
type Pt=[number,number]
// Paint and hit-test identical projected segments in back-to-front order.
export function rig(c:CanvasRenderingContext2D|null,heads:CanvasImageSource,z:Pose,t:number,mx=Infinity,my=Infinity){
  const mask=z.missing??0, a=z.row*Math.PI/4, u=Math.sin(a),v=Math.cos(a)
  const crawl=(mask&12)===12, limp=!crawl&&!!(mask&12), dead=z.state==='dead'
  const phase=z.walked*(limp?9:5), step=Math.sin(phase), bob=dead?0:Math.sin(t*4)*2
  const fall=dead?Math.min(1,z.t*2.1)**2:0
  const strike=dead?0:z.state==='windup'?-0.35:Math.max(0,1-(t-(z.shoveT??-5))*3)
  const recoil=dead?0:Math.max(0,1-(t-z.hitT)*4)
  const hip=crawl?16:limp?57+14*step:73+3*Math.cos(2*phase)
  const lean=(crawl?51:11)+strike*23-recoil*17, shoulder=hip+(crawl?15:41)+bob
  const p=(x:number,f:number,h:number):Pt=>[x*v+f*u,-h+.28*(f*v-x*u)]
  let hit=-1
  c?.save()
  if(c&&dead){c.translate(0,-20*fall);c.rotate((u<0?-1:1)*fall*1.54);c.scale(.79+.21*(1-fall),1-.29*fall)}
  function segment(A:Pt,B:Pt,w:number,color:string,part:number){
    const [x,y]=A, dx=B[0]-x,dy=B[1]-y
    if(!c){
      const q=Math.min(1,Math.max(0,((mx-x)*dx+(my-y)*dy)/(dx*dx+dy*dy||1)))
      if(Math.hypot(mx-x-q*dx,my-y-q*dy)<=w/2+1) hit=part
      return
    }
    c.lineCap='round'
    for(const [offset,width,paint] of [[0,w+2,'#241e2d'],[0,w,color],[-w*.13,w*.55,'#ffffff18']] as const){
      c.beginPath();c.moveTo(x+offset,y);c.lineTo(B[0]+offset,B[1]+.01);c.lineWidth=width;c.strokeStyle=paint;c.stroke()
    }
  }
  const green='#829971',shirt='#633f65',pants='#394054'
  function leg(s:number){
    const b=s<0?4:8
    if(mask&b)return
    const swing=limp?0:s*step*22, foot=p(s*16,swing,9+Math.max(0,s*Math.cos(phase))*9)
    const knee=p(s*16,12+swing*.4,hip*.58)
    segment(p(s*11,0,hip),knee,21,pants,b)
    segment(knee,foot,17,pants,b)
    segment(foot,[foot[0]+u*13,foot[1]+v*4],17,'#503936',b)
  }
  function arm(s:number){
    const b=s<0?1:2
    if(mask&b)return
    const start=p(s*21,lean,shoulder), elbow=p(s*31,lean+8,shoulder-(crawl?11:26)+strike*15)
    const hand=p(s*36,lean+30+step*s*17+strike*27,crawl?10:shoulder-34+strike*36+step*s*9)
    segment(start,elbow,18,shirt,b);segment(elbow,hand,14,green,b);segment(hand,hand,20,green,b)
  }
  const near=u>0?-1:1
  if(Math.abs(u)>.5||v<0)arm(-near)
  leg(-near);leg(near)
  segment(p(0,0,hip),p(0,lean,shoulder-5),43,shirt,0)
  if(Math.abs(u)<=.5&&v>=0)arm(-near)
  if(v<0)arm(near)
  const head=p(0,lean+(crawl?33:7),shoulder+(crawl?21:45))
  if(!(mask&16)){
    if(c)c.drawImage(heads,0,z.row*96,96,96,head[0]-48,head[1]-48,96,96)
    else if(Math.hypot(mx-head[0],my-head[1])<35)hit=16
  }
  if(v>=0)arm(near)
  c?.restore()
  if(c&&z.pop){
    const b=z.pop.bit,q=(t-z.pop.at)/.65,s=b===1||b===4?-1:1
    if(q>=0&&q<1){
      c.save();c.globalAlpha*=Math.min(1,4*(1-q))
      c.translate((b===16?head[0]:s*22)+s*q*87,-(b===16?-head[1]:b<4?shoulder:hip)*(1-q*q)-120*q*(1-q))
      c.rotate(s*q*5)
      if(b===16)c.drawImage(heads,0,z.row*96,96,96,-48,-48,96,96)
      else {segment([0,-18],[0,5],18,b<4?shirt:pants,b);segment([0,6],[6,26],16,b<4?green:pants,b);segment([6,26],[13,26],17,b<4?green:'#503936',b)}
      c.restore()
    }
  }
  return hit
}
