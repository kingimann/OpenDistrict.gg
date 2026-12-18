import { chipDepth } from "./sceneDepth.js";
import { fractionAt } from "./casinoRoom.js";

// The chip layer shares the CSS plane of the felt. The dealer, chairs and
// guests are upright in the room, so this layer sends them timed cues.
export type Pos = 0 | 1 | 2 | 3 | 4;
type Point = [number, number];
type Sample = [number, number, number, number, number, number]; // frame, x, y, diameter, opacity, lift
type Track = Array<Sample | null>;
interface Clip { n: number; a: Track; b: Track | null }
interface Motion { fps: number; stackStep: number; tray: Point; bet: Point; clips: Record<string, Clip> }
interface Flight {
  pos: Pos; start: number; duration: number;
  render: (seconds:number)=>void;
  finish: (land:boolean)=>void;
}
const art = (p: string): string => new URL(`art/casino/${p}`, document.baseURI).href;
const VALUES = [5, 25, 100, 500, 1000];
const PIGMENT:Record<number,string>={5:"#bb3446",25:"#079778",100:"#192238",500:"#7546ae",1000:"#d59a22"};
const COLS=12, TILE=96, SETTLED=23, DIAMETER=.064;
// Read from the 1400 x 1058 texture. Index 2 is the near chair.
export const BET: Point[] = [[.814,.511],[.628,.748],[.5,.782],[.372,.748],[.186,.511]];
const HAND: Point[] = [[.95,.51],[.79,.82],[.55,.93],[.21,.82],[.05,.51]];
const PAD = { l: .17, r: .17, t: .2, b: .32 };
const clamp01 = (t:number):number=>Math.max(0,Math.min(1,t));
const smooth = (t:number):number=>clamp01(t)**2*(3-2*clamp01(t));
const mix = (a:number,b:number,t:number):number=>a+(b-a)*t;
const between=(a:Point,b:Point,t:number):Point=>[mix(a[0],b[0],t),mix(a[1],b[1],t)];

// The stack is a bounded visual representation. The host owns the exact stake.
export function chipsOf(amount: number): number[] {
  const out: number[] = [];
  let left = Math.round(amount);
  for (const v of [...VALUES].reverse()) while (left >= v && out.length < 12) { out.push(v); left -= v; }
  if (!out.length && amount > 0) out.push(5);
  return out;
}

export class Stage {
  private cv=document.createElement("canvas");
  private ctx=this.cv.getContext("2d")!;
  private motion: Motion | null = null;
  private sheets=new Map<number, HTMLImageElement>();
  private flat=new Map<number, HTMLImageElement>();
  private stacks:number[][]=[[],[],[],[],[]];
  private amounts=[0,0,0,0,0];
  private flights=new Set<Flight>();
  private readonly reduce=matchMedia("(prefers-reduced-motion: reduce)").matches;
  private loader=new AbortController();
  private raf=0;
  private disposed=false;
  private observer=new ResizeObserver(()=>this.invalidate());
  private detach=new MutationObserver(()=>{if(!this.table.isConnected||!this.cv.isConnected)this.dispose();});
  private width=0;
  private height=0;

  constructor(private table:HTMLElement) {
    this.cv.className="cs-stage";
    this.cv.setAttribute("aria-hidden","true");
    this.cv.style.cssText=`position:absolute;pointer-events:none;left:${-PAD.l*100}%;top:${-PAD.t*100}%;width:${(1+PAD.l+PAD.r)*100}%;height:${(1+PAD.t+PAD.b)*100}%;z-index:0`;
    table.prepend(this.cv);
    for(let node:Node|null=table;node;node=node.parentNode)this.detach.observe(node,{childList:true});
    this.observer.observe(table);
    this.resize();
    for(const v of VALUES)this.flat.set(v,this.image(`chips/${v}.webp`));
    // The optional atlas is supplied by complete game installs. Local previews
    // use the same endpoints with time-based arcs and no JSON dependency.
    if(/^https?:$/.test(location.protocol))void this.load();
  }
  private image(path:string):HTMLImageElement{
    const im=new Image();im.decoding="async";
    im.onload=()=>this.invalidate();
    im.src=art(path);
    return im;
  }
  private async load():Promise<void>{
    try {
      const r=await fetch(art("anim/motion.json"),{signal:this.loader.signal});
      if(!r.ok)return;
      const m=await r.json() as Motion;
      if(this.disposed||!m?.clips||!(m.fps>0&&m.fps<=240)||!(m.stackStep>0&&m.stackStep<.02)
        ||!Array.isArray(m.tray)||!Array.isArray(m.bet))return;
      this.motion=m;
      this.invalidate();
    } catch { /* Local motion remains available. */ }
  }
  private resize():void{
    if(this.disposed)return;
    // A projected DOMRect already contains foreshortening. Using it here would
    // apply perspective twice and move the stacks during a camera change.
    const width=this.table.offsetWidth,height=this.table.offsetHeight;
    if(this.width===width&&this.height===height)return;
    this.width=width;this.height=height;
    if(!this.width||!this.height)return;
    const w=this.width*(1+PAD.l+PAD.r),h=this.height*(1+PAD.t+PAD.b);
    const dpr=Math.min(2,devicePixelRatio||1,3200/w,2800/h);
    this.cv.width=Math.round(w*dpr);this.cv.height=Math.round(h*dpr);
    const sx=this.cv.width/w,sy=this.cv.height/h;
    this.ctx.setTransform(sx,0,0,sy,this.width*PAD.l*sx,this.height*PAD.t*sy);
    this.ctx.imageSmoothingQuality="high";
  }
  dispose():void{
    if(this.disposed)return;
    this.disposed=true;
    this.loader.abort();this.detach.disconnect();this.observer.disconnect();
    cancelAnimationFrame(this.raf);this.raf=0;
    for(const im of [...this.sheets.values(),...this.flat.values()])im.onload=null;
    this.sheets.clear();this.flat.clear();
    for(const f of this.flights)f.finish(false);
    this.flights.clear();
    this.cv.remove();this.cv.width=this.cv.height=0;
  }
  frac(el:Element):Point{
    if(!el.isConnected)return [...HAND[2]!];
    const r=el.getBoundingClientRect();
    return fractionAt(this.table,r.left+r.width/2,r.top+r.height/2);
  }
  seat(_guests:Array<string|null>,_player:boolean):void { /* Handled by the room. */ }
  // (result, with pay and surrender: which chip clip plays, so the dealer and the seat move with it)
  private cue(action:"bet"|"pay"|"surrender",pos:Pos,result?:"win"|"push"|"loss"|"part"):void {
    this.table.dispatchEvent(new CustomEvent("od-play",{bubbles:true,detail:{action,value:pos,result}}));
  }
  private replace(pos:Pos):void{
    for(const f of this.flights)if(f.pos===pos){this.flights.delete(f);f.finish(false);}
  }
  set(pos:Pos,amount:number):void{
    this.replace(pos);this.amounts[pos]=amount;this.stacks[pos]=chipsOf(amount);this.invalidate();
  }
  amount(pos:Pos):number{return this.amounts[pos]!;}
  busy():boolean{return this.flights.size>0;}
  private run(pos:Pos,duration:number,render:Flight["render"],land?:()=>void):Promise<void>{
    if(this.disposed)return Promise.resolve();
    if(this.reduce){land?.();this.invalidate();return Promise.resolve();}
    return new Promise<void>((resolve)=>{
      this.flights.add({pos,start:performance.now(),duration,render,finish:(done)=>{if(done)land?.();resolve();}});
      this.invalidate();
    });
  }
  private invalidate():void{
    if(this.raf||this.disposed)return;
    this.raf=requestAnimationFrame((now)=>{
      this.raf=0;
      if(!this.cv.isConnected){this.dispose();return;}
      this.resize();
      const c=this.ctx;
      c.save();c.resetTransform();c.clearRect(0,0,this.cv.width,this.cv.height);c.restore();
      for(const f of this.flights)if(now-f.start>=f.duration*1000){this.flights.delete(f);f.finish(true);}
      const step=this.motion?.stackStep??.0057;
      this.stacks.forEach((st,i)=>{
        const [x,y]=BET[i]!;
        st.forEach((v,k)=>this.chip(v,SETTLED,x,y-Math.min(k,11)*step,DIAMETER,1,0));
      });
      for(const f of this.flights)f.render(Math.max(0,(now-f.start)/1000));
      if(this.flights.size)this.invalidate();
    });
  }
  // Linear interpolation of authored coordinates preserves the timing of the
  // atlas frames at variable display refresh rates.
  private sample(track:Track,f:number):Sample|null{
    const i=Math.floor(f),a=track[i],b=track[i+1];
    if(!a)return null;
    if(!b)return a;
    const u=f-i;
    return [u<.5?a[0]:b[0],mix(a[1],b[1],u),mix(a[2],b[2],u),mix(a[3],b[3],u),mix(a[4],b[4],u),mix(a[5]??0,b[5]??0,u)];
  }
  private travel(value:number,start:Point,end:Point,t:number,returning:boolean,m:Motion|null):void{
    const clip=m?.clips[returning?"clear":"bet"];
    if(m&&clip?.a?.length){
      const f=returning?24*t:1+23*t,s=this.sample(clip.a,f);
      if(s){
        const [fr,x,y,d,a,lift]=s;
        const src=returning?m.bet:m.tray,dst=returning?m.tray:m.bet;
        const k=1-Math.pow(1-clamp01(returning?t:t*1.3),1.52);
        this.chip(value,fr,x+mix(start[0]-src[0],end[0]-dst[0],k),y+mix(start[1]-src[1],end[1]-dst[1],k),d,a,lift);
        return;
      }
    }
    const k=1-(1-t)**2;
    const [x,y]=between(start,end,k);
    const ar=clamp01(t/.79),lift=(4*ar*(1-ar)+(t>.79?.11*Math.sin((t-.79)*Math.PI/.21):0))*(returning ? .026 : .083);
    const fade=returning?1-smooth((t-.8)/.2):smooth(t/.11);
    this.chip(value,(returning?24:0)+Math.round(t*23),x+.015*Math.sin(Math.PI*k),y-lift,DIAMETER*(1+lift),fade,lift);
  }
  toss(pos:Pos,value:number,from?:Point):Promise<void>{
    if(this.disposed)return Promise.resolve();
    this.cue("bet",pos);
    const m=this.motion,step=m?.stackStep??.0057,st=this.stacks[pos]!;
    const pending=Array.from(this.flights).filter(f=>f.pos===pos).length;
    const k=Math.min(st.length+pending,11);
    const start=pos===2?HAND[2]!:from??HAND[pos]!;
    const end:Point=[BET[pos]![0],BET[pos]![1]-k*step];
    const duration=m?.clips.bet ? 24/m.fps : .55;
    return this.run(pos,duration,(t)=>this.travel(value,start,end,t/duration,false,m),()=>{
      this.amounts[pos]!+=value;
      if(this.stacks[pos]!.length>=12)this.stacks[pos]=chipsOf(this.amounts[pos]!);
      else this.stacks[pos]!.push(value);
    });
  }
  clear(pos:Pos,to?:Point):Promise<void>{
    this.replace(pos);
    const st=this.stacks[pos]!,m=this.motion;
    this.stacks[pos]=[];this.amounts[pos]=0;
    if(!st.length){this.invalidate();return Promise.resolve();}
    const step=m?.stackStep??.0057,duration=m?.clips.clear ? 24/m.fps : .42;
    return this.run(pos,duration+(st.length-1)*.04,t=>{
      st.forEach((v,i)=>{
        const elapsed=t-(st.length-1-i)*.04;
        if(elapsed>=duration)return;
        const start:Point=[BET[pos]![0],BET[pos]![1]-step*i];
        if(elapsed<=0)this.chip(v,SETTLED,...start,DIAMETER,1,0);
        else this.travel(v,start,to??HAND[pos]!,elapsed/duration,true,m);
      });
    });
  }
  settle(pos:Pos,staked:number,payout:number,surrender=false):Promise<void>{
    if(this.disposed)return Promise.resolve();
    this.replace(pos);
    const st=this.stacks[pos]!.length?this.stacks[pos]!:chipsOf(staked);
    this.stacks[pos]=[];this.amounts[pos]=0;
    if(!st.length)return Promise.resolve();
    const back=Math.min(payout,staked),profit=Math.max(0,payout-staked),house=Math.max(0,staked-back);
    this.cue(surrender?"surrender":"pay",pos,!back?"loss":house?"part":profit?"win":"push");
    const a=back&&house?chipsOf(back):st,b=chipsOf(profit || (back ? house : 0));
    const m=this.motion,clip=m?.clips[!back?"loss":house?"surrender":"win"];
    const step=m?.stackStep??.0057,bet=BET[pos]!,hand=HAND[pos]!;
    if(m&&clip?.a?.length&&clip.n>0&&(!b.length||clip.b?.length)){
      const offset=!profit&&!house&&clip.n>44?44:0;
      return this.run(pos,(clip.n-offset)/m.fps,t=>{
        const track=(chips:number[],tr:Track,home:boolean):void=>{
          const sample=this.sample(tr,t*m.fps+offset);
          if(!sample)return;
          const [fr,x,y,d,alpha,lift]=sample;
          const near=clamp01((y-.2)/(m.bet[1]-.2));
          const center:Point=[x+(bet[0]-m.bet[0])*near,y+(bet[1]-m.bet[1])*near];
          const q=home?clamp01((y-m.bet[1])/.2):0;
          const [px,py]=between([center[0],home&&y>m.bet[1]?bet[1]:center[1]],hand,q);
          chips.forEach((v,k)=>this.chip(v,fr,px,py-step*k,d,alpha,lift));
        };
        track(a,clip.a,!!back);
        if(b.length)track(b,clip.b!,!!profit);
      });
    }
    // Collect losses at the tray, slide a second stack beside a win, then
    // push both toward the same chair. A surrender splits the stack in two.
    const tray:Point=[.5+(2-pos)*.043,.203];
    const sign=pos<2?-1:1;
    const slide=(stack:number[],start:Point,end:Point,t:number,off:boolean):void=>{
      const k=smooth(t),[x,y]=between(start,end,k);
      const fade=off?1-smooth((t-.82)/.18):smooth(t/.13);
      stack.forEach((v,i)=>this.chip(v,48+Math.round(23*k),x,y-i*step,DIAMETER,fade,0));
    };
    const wait=profit ? .57 : .07;
    return this.run(pos,wait+.59,t=>{
      const q=(t-wait)/.59;
      slide(a,bet,back?hand:tray,q,true);
      if(!b.length)return;
      const beside:Point=[bet[0]+sign*.076,bet[1]-.019];
      if(!profit)slide(b,bet,tray,q,true);
      else if(t<wait)slide(b,tray,beside,t/wait,false);
      else slide(b,beside,[hand[0]+sign*.039,hand[1]],q,true);
    });
  }
  private chip(value:number,frame:number,x:number,y:number,width:number,alpha:number,lift=0):void{
    if(!(alpha>0&&width>0&&this.width&&this.height))return;
    if(this.motion&&!this.sheets.has(value))this.sheets.set(value,this.image(`anim/chips/${value}.webp`));
    const s=this.sheets.get(value),flat=this.flat.get(value),g=this.ctx,size=width*this.width;
    g.save();g.translate(x*this.width,y*this.height);
    g.globalAlpha=.58*clamp01(alpha)*(1-clamp01(lift*8)*.73);
    chipDepth(g,Math.max(0,lift)*this.width*.24,Math.max(0,lift)*this.height,size);
    g.globalAlpha=clamp01(alpha);
    const r=size*.45;
    const color=PIGMENT[value]??"#dba340";
    // Draw the front edges separately so the side of a stack shows each
    // denomination, including the ivory edge inserts, in the tilted view.
    g.fillStyle=color;g.beginPath();g.arc(0,size*.064,r,0,Math.PI*2);g.fill();
    g.beginPath();g.arc(0,size*.033,r,0,Math.PI);g.lineWidth=size*.071;
    g.setLineDash([size*.104,size*.201]);g.strokeStyle="#ffeed1";g.stroke();
    g.setLineDash([]);g.strokeStyle="#08041459";g.stroke();
    if(s?.naturalWidth&&s.naturalHeight>Math.floor(frame/COLS)*TILE){
      g.drawImage(s,(frame%COLS)*TILE,Math.floor(frame/COLS)*TILE,TILE,TILE,-size/2,-size/2,size,size);
    }else{
      if(frame!==SETTLED){
        const f=(frame%24)/23;
        g.rotate(f*Math.PI*2);g.scale(1,1-.27*Math.sin(Math.PI*f));
      }
      if(flat?.naturalWidth)g.drawImage(flat,-r,-r,2*r,2*r);
      else{
        g.fillStyle=color;
        g.beginPath();g.arc(0,0,r,0,Math.PI*2);g.fill();
        g.strokeStyle="#fff2d5";g.lineWidth=r*.17;g.setLineDash([r*.32,r*.38]);
        g.beginPath();g.arc(0,0,r*.87,0,Math.PI*2);g.stroke();
        g.fillStyle="#fff5dd";g.beginPath();g.arc(0,0,r*.59,0,Math.PI*2);g.fill();
        g.fillStyle="#25162a";g.font=`bold ${r*.67}px system-ui`;g.textAlign="center";g.textBaseline="middle";g.fillText(String(value),0,0,r*1.04);
      }
    }
    g.restore();
  }
}
