// A player's movement, shared by the page (it predicts its own player) and the game server (which decides where every
// player is): the screen-direction input to a ground direction, the speed for the stance, and the walk in small steps
// that slide along whatever is in the way. Also the dive's push-off and glide.
import { WALK, SPRINT } from "./world.js";
import { resolveIn, type Scene } from "./collide.js";

/** The input (screen x right, y down; length up to 1) as a unit ground direction and how hard it is pushed. */
export function groundDir(sx: number, sy: number): { tx: number; ty: number; m: number } {
  const m = Math.hypot(sx, sy);
  if (m <= 1e-9) return { tx: 0, ty: 0, m: 0 };
  const nx = sx / Math.max(1, m), ny = sy / Math.max(1, m);
  let tx = nx + ny * 2, ty = -nx + ny * 2;   // the same speed in every screen direction (screen x: tx - ty; y: (tx + ty) / 2)
  const tm = Math.hypot(tx, ty); tx /= tm; ty /= tm;
  return { tx, ty, m };
}
export interface Stance { sprinting: boolean; prone: boolean; crouch: number; speed: number; boost: boolean }
/** How far one step of `dt` seconds goes (tiles). */
export const stepDistance = (s: Stance, m: number, dt: number): number =>
  (s.sprinting ? SPRINT : WALK) * (s.prone ? .27 : 1 - .48 * s.crouch) * s.speed * Math.min(1, m) * dt * (s.boost ? 1.3 : 1);
/** Walk `dist` along (tx, ty) from (x, y) in steps of at most 0.08, sliding along the scene. */
export function walkFrom(sc: Scene, x: number, y: number, tx: number, ty: number, dist: number): [number, number] {
  const n = Math.max(1, Math.ceil(dist / 0.08));
  for (let k = 0; k < n; k++) [x, y] = resolveIn(sc, x + tx * dist / n, y + ty * dist / n);
  return [x, y];
}
/** The ground direction a facing row (0-7, the screen's 8 directions) points. */
export function rowVector(row: number): [number, number] {
  const angle = row * Math.PI / 4, fx = Math.sin(angle), fy = Math.cos(angle);
  const dx = fx + 2 * fy, dy = 2 * fy - fx, norm = Math.hypot(dx, dy);
  return [dx / norm, dy / norm];
}
export const DIVE = { seconds: 1.2, distance: 2.35 };
/** The dive's travelled share (0-1) at its progress q (0-1): a squat, the push-off, the brake into the landing. */
export function divePath(q: number): number { const t = Math.min(1, Math.max(0, (q - .095) / .51)); return t * t * (3 - 2 * t); }
/** The fastest a player can legitimately go (tiles a second): the movement check's ceiling. */
export const MAX_SPEED = SPRINT * 1.3;
