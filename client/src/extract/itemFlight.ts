import type { ReleasePoint } from "./handActions.js";

type Projection = (x:number,y:number)=>[number,number];

// Cosmetic example. The caller supplies world coordinates and owns collisions,
// item counts and landing events. The grip position is captured once at release.
export class ItemFlight {
  private elapsed = 0;
  private sx: number;
  private sy: number;
  private spin: number;
  private clock: number;
  constructor(private release: ReleasePoint, project: Projection, unit: number,
              private endX: number, private endY: number) {
    const [x,y] = project(release.playerX,release.playerY);
    this.sx = (release.x-x)/unit; this.sy = (release.y-y)/unit;
    this.clock = release.kind==="toss" ? .55 : .82;
    this.spin = (Math.sin(release.row*Math.PI/4)<0 ? -1:1) * Math.PI * (release.kind==="toss" ? 1.5 : 3.5);
  }
  advance(dt:number):boolean {
    this.elapsed += Math.max(0,dt);
    return this.elapsed < this.clock+1.35;
  }
  draw(ctx:CanvasRenderingContext2D, project:Projection, unit:number):void {
    const r = this.release;
    const [x0,y0] = project(r.playerX,r.playerY);
    const [x1,y1] = project(this.endX,this.endY);
    const t = Math.min(this.elapsed/this.clock,1), after=Math.max(0,this.elapsed-this.clock);
    const spin = this.spin*t+(this.spin-Math.sign(this.spin)*Math.PI*.5)*.05*Math.min(1,after/.18);
    const arc = 4*t*(1-t)*(r.kind==="toss"?.37:.73);
    const bounce = after<.19 ? 4*after/.19*(1-after/.19)*.085 :
        after<.29 ? .024*4*(after-.19)/.1*(1-(after-.19)/.1) : 0;
    const x = x0+(x1-x0)*t+this.sx*unit*(1-t), ground=y0+(y1-y0)*t;
    const y = ground+(this.sy*(1-t)-.041*t-arc-bounce)*unit;
    const stretch = Math.max(.5,1-(ground-y)/unit*.45);
    ctx.save();ctx.globalAlpha*=Math.min(1,(this.clock+1.35-this.elapsed)/.32);
    ctx.fillStyle="rgba(18,16,24,"+(.43*stretch)+")";
    ctx.beginPath();ctx.ellipse(x,ground,.064*stretch*unit,.022*stretch*unit,0,0,Math.PI*2);ctx.fill();
    ctx.translate(x,y);ctx.rotate(r.rotation+spin);
    const iw=r.item.naturalWidth,ih=r.item.naturalHeight,k=.124*unit/Math.max(1,iw,ih);
    ctx.drawImage(r.item,-iw*k/2,-ih*k/2,iw*k,ih*k);ctx.restore();
  }
}
