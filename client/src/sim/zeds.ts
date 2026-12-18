// The zombies (and guards): seeing, chasing, the wind-up and the strike, the stalker's lunge, barricades, getting
// unstuck and found again, keeping apart. Shared by the page (solo, and the old co-op host) and the game server, which
// runs every zombie of a match. The caller provides who they go for, what a strike does, and the clock.
import { N, R, rectDist, roomAt, Z, type Door } from "./world.js";
import { PROFILE, type ZedType } from "./zedTypes.js";
import type { Injury } from "./injury.js";
import type { Build } from "./rules.js";
import { resolveIn, clearShotIn, type Scene } from "./collide.js";
import { NAV } from "./nav.js";

export type ZedState = "wander" | "chase" | "windup" | "stunned" | "dead";
export const ZSTATE: ZedState[] = ["wander", "chase", "windup", "stunned", "dead"];
export interface SimZed extends Injury {
  headless?: number; woundBy?: string;
  near?: number | undefined; nearT?: number; id: number; x: number; y: number; hp: number; row: number; walked: number; state: ZedState;
  t: number; cd: number; dir: [number, number]; kb: { x: number; y: number; t: number }; hitT: number; stuckT: number; lx: number; ly: number; max?: number; tgt?: Build | null; paid?: boolean; shoveT?: number; tx?: number; ty?: number; guard?: boolean;
  shotCd?: number; shotT?: number; aim?: boolean; cuff?: number; warnT?: number; tase?: boolean;
}
/** The zombie numbers in force (Z, toughened each wave; guards' own in places). */
export type ZedTuning = typeof Z;
export interface Target { x: number; y: number; id: string; alive: boolean }

export function dir8(dx: number, dy: number): number | null {
  if (Math.abs(dx) + Math.abs(dy) < 1e-6) return null;
  return (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;
}

export function newZombie(ZZ: ZedTuning, id: number, typeId: ZedType, x: number, y: number, rand: () => number, wander = false): SimZed {
  const spec = PROFILE[typeId], life = Math.round(ZZ.hp * spec.hp);
  return { typeId, strike: spec.attack, missing: typeId === "crawler" ? 12 : 0, id, x, y,
    hp: life, max: life, row: 0, walked: 0, state: wander ? "wander" : "chase",
    t: wander ? rand() * 3 : 0, cd: 0, dir: wander ? [rand() - .5, rand() - .5] : [0, 0],
    kb: { x: 0, y: 0, t: 0 }, hitT: -10, stuckT: 0, lx: x, ly: y };
}

// Lock the heading on windup so a player can sidestep the attack.
export function prepareStrike(ZZ: ZedTuning, z: SimZed, dx: number, dy: number, target: Build | null): void {
  z.state = "windup";
  z.tgt = target;
  if (z.guard) { z.t = ZZ.windup; return; }
  const spec = PROFILE[z.typeId ?? "walker"];
  z.t = spec.windup; z.charge = 0; z.strike = spec.attack;
  const d = Math.max(.001, Math.hypot(dx, dy));
  z.dir = [dx / d, dy / d];
  z.row = dir8(dx - dy, (dx + dy) / 2) ?? z.row;
  z.stuckT = 0;
}
// Only the last third of a stalker windup carries it forward. Collision
// resolution also applies to the lunge, including barricades and room walls.
export function lunge(sc: Scene, ZZ: ZedTuning, z: SimZed, from: number, to: number, distance: number): void {
  const ramp = (p: number) => Math.max(0, (p - .64) / .36) ** 2;
  let travel = Math.min(.72 * (ramp(to) - ramp(from)), distance - ZZ.r - R);
  while (travel > 0) {
    const step = Math.min(.075, travel);
    [z.x, z.y] = resolveIn(sc, z.x + step * z.dir[0], z.y + step * z.dir[1], ZZ.r);
    travel -= step;
  }
}

export interface ZedHooks<Zd extends SimZed> {
  now: number;                   // seconds
  rand(): number;
  waves: boolean;                // zombie mode: everyone sees you, the lost are brought back
  selfId: string;                // who "you" are (the page's player; the server: "")
  doors: Door[];
  target(z: Zd): Target;
  strike(t: Target, nx: number, ny: number, dmg: number): void;
  hitBuild(bd: Build, dmg: number): void;
  finish(z: Zd, by: string): void;
  navDir(t: Target, x: number, y: number): [number, number] | null;
  reaches(t: Target, x: number, y: number): boolean;
  onScreen(x: number, y: number): boolean;   // (seen by a player: a lost zombie is moved only where nobody sees it)
  bodies: Array<{ x: number; y: number }>;    // the players they keep off
  cop?: { is(z: Zd): boolean; see: number; lose: number; step(z: Zd, dt: number, d: number, dx: number, dy: number, via: boolean): boolean };
}

export function stepZeds<Zd extends SimZed>(sc: Scene, ZZ: ZedTuning, zs: Zd[], dt: number, h: ZedHooks<Zd>): void {
  const now = h.now;
  const res = (x: number, y: number, r?: number): [number, number] => resolveIn(sc, x, y, r);
  const clear = (x0: number, y0: number, x1: number, y1: number): boolean => clearShotIn(sc, x0, y0, x1, y1);
    for (const z of zs) {
      if (z.state === "dead") { z.t += dt; continue; }
      if (!z.guard && z.headless !== undefined) {
        z.headless = Math.max(0, z.headless - dt);
        if (z.headless === 0) { h.finish(z, z.woundBy ?? h.selfId); continue; }
      }
      const spec = PROFILE[z.typeId ?? "walker"];
      const reach = z.guard ? ZZ.reach : spec.reach;
      z.cd = Math.max(0, z.cd - dt);
      if (z.kb.t > 0) {
        const f = Math.min(dt, z.kb.t) / 0.25;
        [z.x, z.y] = res(z.x + z.kb.x * f, z.y + z.kb.y * f, ZZ.r);
        z.kb.t -= dt;
      }
      const T = h.target(z);
      let dx = T.x - z.x, dy = T.y - z.y, d = Math.hypot(dx, dy), via = false;
      {
        // you are somewhere else (a room, or out of one): it heads for the door and comes through
        const zrm = roomAt(z.x, z.y), mrm = roomAt(T.x, T.y);
        if (zrm !== mrm) {
          const door = zrm ? h.doors.find((dd) => dd.label === "Go back out" && roomAt(dd.x, dd.y) === zrm) : h.doors.find((dd) => roomAt(dd.to[0], dd.to[1]) === mrm);
          if (door) {
            if (Math.hypot(door.x - z.x, door.y - z.y) < 0.75) [z.x, z.y] = res(door.to[0], door.to[1], ZZ.r);
            dx = door.x - z.x; dy = door.y - z.y; d = Math.max(1e-3, Math.hypot(dx, dy)); via = true;
          }
        }
      }
      if (z.state === "stunned") { z.t -= dt; if (z.t <= 0) z.state = "chase"; continue; }
      if (z.state === "windup") {
        z.t = Math.max(0, z.t - dt);
        const charge = z.charge ?? 0;
        z.charge = 1 - z.t / (z.guard ? ZZ.windup : spec.windup);
        if (z.strike === "lunge" && !z.tgt && !via && !((z.missing ?? 0) & 12)) {
          lunge(sc, ZZ, z, charge, z.charge, d);
          dx = T.x - z.x; dy = T.y - z.y; d = Math.hypot(dx, dy);
        }
        if (z.t <= 0) {
          const arms = (z.missing ?? 0) & 3, bd = z.tgt;
          z.tgt = null; z.state = "chase"; z.shoveT = now;
          z.cd = (z.guard ? ZZ.cooldown : spec.cooldown) * (arms === 3 ? 1.7 : arms ? 1.35 : 1);
          const damage = z.guard ? ZZ.damage : Math.round(ZZ.damage * spec.damage);
          const fac = (dx * z.dir[0] + dy * z.dir[1]) / Math.max(d, .001);
          if (bd) {
            if (bd.hp > 0 && rectDist(bd, z.x, z.y) < reach + .3) h.hitBuild(bd, damage * 2);
          } else if (!via && T.alive && d < (z.strike === "lunge" ? 1.03 : reach + .35) &&
                     roomAt(z.x, z.y) === roomAt(T.x, T.y) && (z.guard ||
                      (fac > (z.strike === "sweep" ? -.25 : .2) && clear(z.x, z.y, T.x, T.y)))) {
            const push = (z.guard ? 1 : spec.push) / Math.max(d, .001);
            h.strike(T, dx * push, dy * push, damage);
          }
        }
        continue;
      }
      const cop = !!h.cop && h.cop.is(z), see = cop ? h.cop!.see : ZZ.see, lose = cop ? h.cop!.lose : ZZ.lose;   // (police watch the street: they spot you further off)
      if (T.alive && (d < see || (z.state === "chase" && d < lose))) z.state = "chase";
      else if (z.state === "chase") { z.state = "wander"; z.t = 0; }
      if (cop && T.id === h.selfId && h.cop!.step(z, dt, d, dx, dy, via)) continue;
      else if (cop) { z.aim = false; z.cuff = 0; }
      let vx = 0, vy = 0, sp = 0;
      if (z.state === "chase") {
        if (!via && d < reach && z.cd <= 0 && (z.guard || clear(z.x, z.y, T.x, T.y))) {
          prepareStrike(ZZ, z, dx, dy, null); continue;
        }
        if (d > reach * .7 || (!z.guard && !clear(z.x, z.y, T.x, T.y))) {
          vx = dx / Math.max(.001, d); vy = dy / Math.max(.001, d); sp = ZZ.chase * spec.speed;
        }
        const plain = d < NAV.clearAt && clear(z.x, z.y, T.x, T.y);
        const nd = !via && !plain && z.x < N + 2 ? h.navDir(T, z.x, z.y) : null;
        // stuck on something: sidestep for a moment (even on the path: a corner it shaves)
        if (z.stuckT > 0) { vx = z.dir[0]; vy = z.dir[1]; z.stuckT -= dt; }
        else if (nd) { vx = nd[0]; vy = nd[1]; }
        // lost (zombie mode): off screen and no nearer for NAV.stuckS, it finds its way back toward you (still off screen)
        const tnow = now;
        if (z.near === undefined || d < z.near - 0.5) { z.near = d; z.nearT = tnow; }
        else if (h.waves && tnow - (z.nearT ?? tnow) > NAV.stuckS && d > NAV.lostAt && !h.onScreen(z.x, z.y)) {
          for (let k = 0; k < 12; k++) {
            const a = h.rand() * Math.PI * 2, r = NAV.lostAt * (0.75 + h.rand() * 0.35), [nx2, ny2] = res(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r, ZZ.r);
            if (!h.onScreen(nx2, ny2) && h.reaches(T, nx2, ny2)) { z.x = nx2; z.y = ny2; break; }
          }
          z.near = undefined; z.nearT = tnow;
        }
      } else {
        z.t -= dt;
        if (z.t <= 0) { const a = h.rand() * Math.PI * 2; z.dir = h.rand() < 0.35 ? [0, 0] : [Math.cos(a), Math.sin(a)]; z.t = 1.5 + h.rand() * 2.5; }
        vx = z.dir[0]; vy = z.dir[1]; sp = ZZ.walk * spec.speed;
      }
      const lost = (z.missing??0)&12;
      if (z.typeId !== "crawler") sp *= lost === 12 ? .29 : lost ? .57 : 1;
      if (z.headless !== undefined) sp *= .86;
      if (sp > 0 && (vx || vy)) {
        const ox = z.x, oy = z.y, n2 = Math.max(1, Math.ceil(sp * dt / 0.08));
        for (let k = 0; k < n2; k++) [z.x, z.y] = res(z.x + vx * sp * dt / n2, z.y + vy * sp * dt / n2, ZZ.r);
        const moved = Math.hypot(z.x - ox, z.y - oy);
        z.walked += moved;
        const sxv = (vx - vy), syv = (vx + vy) / 2, r = dir8(sxv, syv); if (r !== null) z.row = r;
        const wall = z.state === "chase" && moved < sp * dt * 0.5 ? sc.builds.find((bd) => bd.solid && bd.hp > 0 && rectDist(bd, z.x, z.y) < ZZ.r + 0.25) : undefined;
        if (wall && z.cd <= 0) { prepareStrike(ZZ, z, vx, vy, wall); continue; }
        if (z.state === "chase" && moved < sp * dt * 0.25 && z.stuckT <= 0) { const a = Math.atan2(vy, vx) + (h.rand() < 0.5 ? 1.6 : -1.6); z.dir = [Math.cos(a), Math.sin(a)]; z.stuckT = 0.7; }
        if (z.state === "wander" && moved < sp * dt * 0.25) z.t = 0;
      }
    }
    // they keep apart from each other and from the players
    for (const a of zs) {
      if (a.state === "dead") continue;
      for (const b of zs) {
        if (b === a || b.state === "dead") continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < ZZ.r * 2 && d > 1e-4) { const push = (ZZ.r * 2 - d) / 2; [a.x, a.y] = res(a.x - dx / d * push, a.y - dy / d * push, ZZ.r); [b.x, b.y] = res(b.x + dx / d * push, b.y + dy / d * push, ZZ.r); }
      }
      for (const me of h.bodies) {
        const dx = me.x - a.x, dy = me.y - a.y, d = Math.hypot(dx, dy);
        if (d < ZZ.r + R && d > 1e-4) { const push = ZZ.r + R - d; [a.x, a.y] = res(a.x - dx / d * push, a.y - dy / d * push, ZZ.r); }
      }
    }
}
