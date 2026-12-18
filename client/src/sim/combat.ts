// Hits: who a punch, kick, swing or shot reaches, and what a hit does to a zombie (damage, the shove and stun, limbs
// and the head coming off, the headless few seconds). Shared by the page and the game server, which decides every hit
// of a server-run match.
import { R } from "./world.js";
import { detach } from "./injury.js";
import { HEADLESS_SECONDS, resolveHeadshot } from "./zedTypes.js";
import type { SimZed } from "./zeds.js";

export interface HitResult { dmg: number; head: boolean; survived: boolean; dead: boolean }

/**
 * A hit on a zombie as the one who runs the zombies applies it: `part` is the rig's part (16 the head, 1-8 a limb, 0 the
 * body). The head comes off once: then a survival roll (resolveHeadshot) leaves it walking headless for a few seconds.
 * The caller finishes it (finishZed) when `dead`. Null: no effect (already dead, a stale second head hit).
 */
export function applyHit(z: SimZed, dmg: number, shove: number, stun: number, kbT: number, from: [number, number], by: string, part: number, now: number, rand: () => number): HitResult | null {
  if (z.state === "dead" || !(dmg > 0)) return null;
  if (z.guard) part = 0;
  if (part === 16 && ((z.missing ?? 0) & 16)) return null;
  const dx = z.x - from[0], dy = z.y - from[1], d = Math.max(1e-3, Math.hypot(dx, dy));
  z.hitT = now;
  let head = false, survived = false;
  if (detach(z, part, z.hitT) && part === 16) {
    const remaining = resolveHeadshot(z.hp, rand());
    dmg = z.hp - remaining;
    head = true; survived = remaining > 0;
    if (remaining > 0) {
      z.headless = HEADLESS_SECONDS; z.woundBy = by;
      stun = Math.min(.32, stun);
    }
  }
  z.hp -= dmg;
  z.tgt = null; z.charge = 0;
  z.kb = { x: dx / d * shove, y: dy / d * shove, t: kbT };
  const dead = z.hp <= 0;
  if (!dead) { z.state = "stunned"; z.t = stun; }
  return { dmg, head, survived, dead };
}

/**
 * The clip a melee attack plays, shared by the page and the game server so both keep the same clock: any held weapon
 * but fists and knuckles swings (the axe and bat share the bat's timing, with their own artwork), else null (a jab or
 * a kick). A swing lands at frame 4 of 12 and roots the swinger; a jab lands at frame 4 of 18.
 */
export function meleeSwing(kind: "punch" | "kick", weapon: string): "pipeswing" | "batswing" | null {
  if (kind !== "punch" || weapon === "fists" || weapon === "knuckles") return null;
  return weapon === "pipe" ? "pipeswing" : "batswing";
}
export const SWING_IMPACT = 4 / 12, JAB_IMPACT = 4 / 18;

/** The zombie a swing turns to: the nearest in angle (within about 35° of the aim) and within reach. */
export function meleeAssist<Zd extends SimZed>(zs: Zd[], x: number, y: number, aim: [number, number], reach: number, zr: number): Zd | null {
  let best: Zd | null = null, bestA = 0.6;
  for (const z of zs) {
    if (z.state === "dead") continue;
    const dx = z.x - x, dy = z.y - y, d = Math.hypot(dx, dy);
    if (d > reach + zr + 0.2 || d < 1e-4) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, (dx * aim[0] + dy * aim[1]) / d)));
    if (ang < bestA) { bestA = ang; best = z; }
  }
  return best;
}

/** Everyone a swing's arc reaches at the moment of the blow. */
export function meleeHits<T extends { x: number; y: number }>(targets: T[], x: number, y: number, g: [number, number], reach: number, arc: number, radius: number): T[] {
  const out: T[] = [];
  for (const z of targets) {
    const dx = z.x - x, dy = z.y - y, d = Math.hypot(dx, dy);
    if (d > reach + radius || d < 1e-4) continue;
    if (Math.acos(Math.max(-1, Math.min(1, (dx * g[0] + dy * g[1]) / d))) > arc / 2 + 0.25) continue;
    out.push(z);
  }
  return out;
}

/**
 * The first zombie in a shot's line within `range` (a little aim help: wider with a pointer aim, `assisted`), or the
 * one the pointer is on (`sure`). The caller then stops it at the first wall (collide.shotReach).
 */
export function shotPick<Zd extends SimZed>(zs: Zd[], x: number, y: number, g: [number, number], range: number, help: number, zr: number, assisted: boolean, sure: ReadonlyArray<Zd | null>): { z: Zd | null; t: number } {
  let best: Zd | null = null, bt = range;
  for (const z of zs) {
    if (z.state === "dead") continue;
    const dx = z.x - x, dy = z.y - y, t = dx * g[0] + dy * g[1];
    if (t <= 0 || t > bt) continue;
    const off = Math.abs(dx * g[1] - dy * g[0]);
    if (!sure.includes(z) && off > zr + (assisted ? 0.22 + t * Math.tan(help * 0.5) : 0.1 + t * Math.tan(help))) continue;
    best = z; bt = t;
  }
  return { z: best, t: bt };
}
export { R };
