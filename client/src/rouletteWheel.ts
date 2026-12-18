import { pool } from "./sceneDepth.js";
// The roulette wheel's motion, from the owner's roulette pack (art/casino/roulette; the pack's wheel/motion.mjs, typed).
// Presentation only: the server picks the number and this turns the rotor and runs the ball to that pocket. Units are
// the wheel's own 1024 px square, seconds since the ball is released, and clockwise radians from 12 o'clock.
export const ORDER = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const SPIN_SECONDS = 6.8;
export const SETTLE = 5.55;   // the ball is in its pocket
export interface WheelImages { bowl: HTMLImageElement; rotor: HTMLImageElement; spindle: HTMLImageElement; light?: HTMLImageElement; ball: HTMLImageElement; glow?: HTMLImageElement }
export interface WheelState { rotation: number; ballAngle: number; radius: number; ballX: number; ballY: number; bounce: number; pocketAngle: number; highlight: number; settled: boolean; stopped: boolean }

const TURN = Math.PI * 2;
const clamp = (x: number, min = 0, max = 1): number => Math.max(min, Math.min(x, max));
const blend = (a: number, b: number, t: number): number => { const k = clamp((t - a) / (b - a)); return k * k * (3 - 2 * k); };
const arc = (a: number, b: number, t: number): number => { const p = clamp((t - a) / (b - a)); return 4 * p * (1 - p); };
const wrap = (x: number): number => ((x % TURN) + TURN) % TURN;

export function sample(number: number, elapsed: number, previousAngle = 0): WheelState {
  const id = ORDER.indexOf(number);
  const t = clamp(elapsed, 0, SPIN_SECONDS), start = wrap(previousAngle), target = Math.max(0, id) * TURN / 37;
  const travel = TURN * 3 + wrap(-target - start);
  const rotation = start + travel * (1 - Math.pow(1 - t / SPIN_SECONDS, 1.96));
  const release = 0.723, slip = TURN * 11 + release - start - target;
  const collisions = 0.073 * arc(4.04, 4.3, t) - 0.093 * arc(4.31, 4.65, t) + 0.062 * arc(4.8, 5.03, t) - 0.035 * arc(5.04, 5.26, t) + 0.018 * arc(5.26, 5.46, t);
  const ballAngle = rotation + target + slip * (1 - clamp(t / SETTLE)) ** 2 + collisions;
  const drop = blend(3.62, 4.82, t);
  const bounce = 20 * arc(4.1, 4.35, t) + 16 * arc(4.64, 4.86, t) + 9 * arc(5.02, 5.28, t) + 3 * arc(5.29, 5.48, t);
  const radius = 431 - 110 * drop - 84 * blend(4.67, 5.21, t) + bounce * 0.67 - 9 * arc(5.16, 5.33, t) + 4 * arc(5.33, 5.54, t);
  return { rotation, ballAngle, radius, ballX: 512 + Math.sin(ballAngle) * radius, ballY: 512 - Math.cos(ballAngle) * radius,
    bounce, pocketAngle: rotation + target, highlight: blend(5.55, 5.81, t), settled: t >= SETTLE, stopped: t >= SPIN_SECONDS };
}

// the wheel drawn centred at (x, y), `size` wide; elapsed below zero is the wheel at rest with no ball
export function drawWheel(g: CanvasRenderingContext2D, im: WheelImages, number: number, elapsed: number, x: number, y: number, size: number, previousAngle = 0, ball = true): WheelState {
  const p = sample(number, elapsed, previousAngle);
  g.save(); g.translate(x, y); g.scale(size / 1024, size / 1024);
  const draw = (i: HTMLImageElement, a = 0): void => { g.save(); g.rotate(a); g.drawImage(i, -512, -512, 1024, 1024); g.restore(); };
  // Separate the lip of the hardwood case from its footprint on the felt.
  // The parent camera foreshortens this plane, leaving the front apron visible.
  const disk=(r:number,cy:number,ink:string|CanvasGradient)=>{
    g.beginPath();g.arc(0,cy,r,0,TURN);g.fillStyle=ink;g.fill();
  };
  const bevel=g.createLinearGradient(-500,0,500,0);
  ["#321118","#ad5525","#582116","#2e1212","#85421f","#311117"].forEach((c,j)=>bevel.addColorStop(j/5,c));
  pool(g,19,35,609,571,"3,4,13",.92);
  disk(501,23,"#1a0710");disk(501,19,"#9f602a");disk(501,15,bevel);
  disk(501,4,"#cd8b36");disk(501,1,"#3e1610");
  g.translate(0,-14);
  draw(im.bowl);draw(im.rotor,p.rotation);
  const glint=g.createLinearGradient(-320,-290,360,340);
  glint.addColorStop(0,"#fff5ae40");glint.addColorStop(.35,"#fff3c000");
  glint.addColorStop(.69,"#0b092000");glint.addColorStop(1,"#16061465");
  disk(497,0,glint);
  pool(g,12,16,169,139,"10,8,19",.62,.42);
  const brass=g.createLinearGradient(-52,0,52,0);
  ["#8f4918","#ffe5a1","#c7630f","#63371a","#d18538"].forEach((c,j)=>brass.addColorStop(j/4,c));
  disk(58,4,"#784016");disk(53,-3,brass);disk(45,-18,brass);
  g.save();g.translate(0,-47);draw(im.spindle,p.rotation);
  pool(g,-22,-28,42,20,"255,243,188",.46,-.57);
  g.restore();
  if(im.light?.naturalWidth)draw(im.light);
  if(p.highlight&&elapsed>=0){
    g.save();g.globalAlpha*=p.highlight;
    if(im.glow?.naturalWidth)draw(im.glow,p.pocketAngle);
    else {
      g.rotate(p.pocketAngle);g.lineWidth=4;g.strokeStyle="#fff1a9";g.fillStyle="#ffca3a36";
      const a=Math.PI/37;
      g.beginPath();g.arc(0,0,359,-Math.PI/2-a,-Math.PI/2+a);
      g.arc(0,0,202,-Math.PI/2+a,-Math.PI/2-a,true);g.closePath();g.fill();g.stroke();
      pool(g,0,-290,42,140,"255,213,98",.37);
    }
    g.restore();
  }
  if (elapsed >= 0 && ball) {
    const prev = sample(number, elapsed - 0.009, previousAngle);
    const bx = p.ballX - 512, by = p.ballY - 512;
    pool(g, bx + 4 + p.bounce * 0.39, by + 7 + p.bounce * 0.56, 24 + p.bounce * 0.51, 24 + p.bounce * 0.41, "8,5,17", 0.83);
    g.save(); g.fillStyle = "rgba(12,6,10,.37)";
    g.beginPath(); g.arc(bx + 2 + p.bounce * 0.33, by + 4 + p.bounce * 0.48, 15, 0, TURN); g.fill();
    if (elapsed < 4.6) { g.save(); g.globalAlpha *= 0.15; g.drawImage(im.ball, prev.ballX - 533, prev.ballY - 533, 42, 42); g.restore(); }
    const d = 46 + p.bounce * 0.34;
    g.drawImage(im.ball,bx-d/2,by-d*.83-p.bounce*.75,d,d*1.42);
    g.restore();
  }
  g.restore();
  return p;
}
