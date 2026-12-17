import { drawClip, type Sprites } from "../kian.js"
import { drawLayers, selectLayers, type Motion } from "./layers.js"
import { lowRoot, lowJoints, paintBentLeg, type LegArt } from "./crouch.js"
import { drawStockDive } from "./stockDive.js"

const artHeight=626*215.2/586
type LowMotion=Motion & {poseCycle?:number}
type LegSet={legs:HTMLCanvasElement;parts:[LegArt,LegArt]}
const cache=new WeakMap<Sprites,{tag:string; source:unknown; views:Map<number,LegSet>}>()
function sheet(){
  return Object.assign(document.createElement('canvas'),{width:336,height:504})
}
function trousers(s:Sprites,row:number){
  const tag=JSON.stringify(s.wear||null)
  let item=cache.get(s)
  if(!item||item.tag!==tag||item.source!==s.clips?.layerfeet){
    item={tag,source:s.clips?.layerfeet,views:new Map()}
    cache.set(s,item)
  }
  const hit=item.views.get(row)
  if(hit)return hit
  const base=sheet(),g=base.getContext('2d')!
  drawClip(g,s,'layerfeet',row,0,168,474-604*2*artHeight/626,artHeight*2)
  const profile=row===2,diag=row===1||row===3
  function leg(side:number):LegArt{
    const layer=sheet(),q=layer.getContext('2d')!
    if(!profile){
      const edge=side<0?0:336
      q.beginPath();q.moveTo(edge,272);q.lineTo(168,272);q.lineTo(168,311)
      q.lineTo(diag?170:168,367);q.lineTo(diag?170:168,424)
      q.lineTo(diag?173:168,442);q.lineTo(diag?178:168,477);q.lineTo(edge,488)
      q.closePath();q.clip()
    }
    q.drawImage(base,0,0)
    return {layer,ax:profile?168:168+side*(diag?19:23),
      knee:profile?172:diag?170+side*22:168+side*27,footX:profile?169:diag?170+side*22:168+side*31}
  }
  const result:LegSet={legs:base,parts:[leg(-1),leg(1)]}
  item.views.set(row,result)
  return result
}

export function drawLowPose(g:CanvasRenderingContext2D,s:Sprites,m:LowMotion,x:number,top:number,h:number,crouch:number,dive:number):boolean {
  if(dive>=0&&dive<=1&&!(dive===0&&crouch>0))return drawStockDive(g,s,m,x,top,h,crouch,dive)
  if(crouch<=0)return drawLayers(g,s,m,x,top,h)
  const d=Math.min(1,crouch),p=selectLayers(m),face=p.face
  const row=face>4?8-face:face,flip=face>4?-1:1
  const travel=flip<0?(8-m.gait.travel)%8:m.gait.travel
  const gait=m.moving?(m.poseCycle??m.gait.cycles):(m.now*.5)%1
  const guarding=!m.armed&&(p.upper==='layerrest'||p.upper==='layerstride'||p.upper==='layerdash')
  const upper=guarding?'layerjab':p.upper
  if(!['layerfeet',upper].every(k=>s.clips?.[k]?.naturalWidth&&(!s.wear||s.masks?.[k]?.naturalWidth)))return false
  const R=trousers(s,row),b=lowRoot(row,gait,m.moving,d)
  const unit=h/(2*artHeight)
  g.save();g.translate(x,top+604*h/626);g.scale(flip*unit,unit);g.translate(-168,-474)
  g.save();g.translate(b.x,b.y);g.beginPath();g.ellipse(168,304,row===2?33:48,25,0,0,Math.PI*2);g.clip()
  g.drawImage(R.legs,0,0);g.restore()
  function leg(sign:number){
    const q=R.parts[sign<0?0:1],joint=lowJoints(q,sign,row,travel,gait,m.moving,d,b.x,b.y)
    const roll=joint.lift*.007*Math.sin(travel*Math.PI/4)
    paintBentLeg(g,q,joint.hip,joint.knee,joint.ankle,roll,row===2,row>=3,sign!==(row===3?1:-1),d)
  }
  const near=row>=3?1:-1
  leg(-near);leg(near)
  // Join the hip seams under the hem. The upper art keeps its own aim row.
  g.save();g.translate(b.x,b.y);g.beginPath();g.ellipse(168,300,row===2?31:44,17,0,0,Math.PI*2);g.clip()
  g.drawImage(R.legs,0,0);g.restore()
  const fwd=Math.sin(row*Math.PI/4)*d
  g.translate(168+b.x+7*fwd,294+b.y);g.rotate((m.armed?.18:.25)*fwd);g.translate(-168,-294)
  drawClip(g,s,upper,row,guarding?Math.round(d*2):p.arm,168,474-604*2*artHeight/626,artHeight*2)
  g.restore()
  return true
}

// Enter prone through a controlled knee drop. The reverse movement pushes up
// to the same low stance or to standing, without translating the actor.
export function drawProne(g:CanvasRenderingContext2D,s:Sprites,m:LowMotion,x:number,top:number,h:number,mode:string,phase:number,entryCrouch=0):boolean {
  const p=Math.max(0,Math.min(1,phase)),low=Math.max(0,Math.min(1,entryCrouch))
  if(mode==='crawl'||mode==='prone')return drawStockDive(g,s,m,x,top,h,0,.615,mode==='crawl'?p:null,mode==='crawl'?0:Math.sin(p*Math.PI*2))
  const k=mode==='getup'?1-p:p
  if(k<=.00001)return drawLowPose(g,s,{...m,moving:false},x,top,h,low,-1)
  const start=1-.12*low
  const eased=k*k*(3-2*k)
  return drawStockDive(g,s,{...m,moving:false},x,top,h,0,start+(.615-start)*eased)
}
