// Collision and lines of sight, shared by the page and the game server. Exact: each solid thing is a box or a circle
// and every body a circle that slides along them; rooms keep you inside their walls, the yard inside its edge.
import { N, R, roomAt, stashArt, artSize, type Obj, type Stash } from "./world.js";
import { shotStopper, type Build } from "./rules.js";

export interface Box { x: number; y: number; w: number; d: number }
/** What stands in the scene: the solid things, the stashes, what the players have built (arrays kept up to date in place). */
export interface Scene { solids: Obj[]; stashes: Stash[]; builds: Build[] }

export const stashBox = (st: Stash): Box => {
  if (st.box) return st.box;
  const art = stashArt(st.kind, st.id), [w, d] = art ? artSize(art) : [0.6, 0.5];
  return { x: st.x - Math.max(0.6, w) / 2, y: st.y - Math.max(0.5, d) / 2, w: Math.max(0.6, w), d: Math.max(0.5, d) };
};

/** A circle of radius `rad` at (px, py) pushed out of every box and circle it overlaps. */
export function resolveIn(sc: Scene, px: number, py: number, rad = R): [number, number] {
  let x = px, y = py;
  const pushOut = (o: Box): void => {
    const qx = Math.max(o.x, Math.min(x, o.x + o.w)), qy = Math.max(o.y, Math.min(y, o.y + o.d));
    const dx = x - qx, dy = y - qy, d = Math.hypot(dx, dy);
    if (d >= rad) return;
    if (d > 1e-6) { x = qx + dx / d * rad; y = qy + dy / d * rad; return; }
    const l = x - o.x, rg = o.x + o.w - x, t = y - o.y, bt = o.y + o.d - y, m = Math.min(l, rg, t, bt);
    if (m === l) x = o.x - rad; else if (m === rg) x = o.x + o.w + rad; else if (m === t) y = o.y - rad; else y = o.y + o.d + rad;
  };
  for (let pass = 0; pass < 3; pass++) {
    for (const o of sc.solids) {
      if (o.x - rad > x || o.x + o.w + rad < x || o.y - rad > y || o.y + o.d + rad < y) continue;
      if (o.round) {
        const cx = o.x + o.w / 2, cy = o.y + o.d / 2, rr = Math.min(o.w, o.d) / 2 + rad, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
        if (d < rr && d > 1e-6) { x = cx + dx / d * rr; y = cy + dy / d * rr; }
      } else pushOut(o);
    }
    for (const st of sc.stashes) if (!(st.secret && !st.found)) pushOut(stashBox(st));
    for (const bd of sc.builds) if (bd.solid && bd.hp > 0) pushOut(bd);
    const rm = roomAt(px, py);
    if (rm) { x = Math.max(rm.x + rad, Math.min(rm.x + rm.w - rad, x)); y = Math.max(rm.y + rad, Math.min(rm.y + rm.d - rad, y)); }
    else { x = Math.max(rad, Math.min(N - rad, x)); y = Math.max(rad, Math.min(N - rad, y)); }
  }
  return [x, y];
}

/** Something a shot cannot pass at (x, y): a tall thing or a barricade. */
export const shotBlockedAt = (sc: Scene, x: number, y: number): boolean =>
  sc.solids.some((o) => shotStopper(o) && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.d)
  || sc.builds.some((b) => b.solid && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.d);

/** Nothing tall between two points (the same walls and shelves that stop shots), and the same room. */
export function clearShotIn(sc: Scene, x0: number, y0: number, x1: number, y1: number): boolean {
  const L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / 0.2);
  for (let i = 1; i < n; i++) {
    const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
    if (shotBlockedAt(sc, x, y)) return false;
  }
  return roomAt(x0, y0) === roomAt(x1, y1);
}

/** How far along (gx, gy) from (x0, y0) a shot travels before something stops it (at most `range`); as the pistol tests. */
export function shotReach(sc: Scene, x0: number, y0: number, gx: number, gy: number, range: number): number {
  for (let t = 0.4; t < range; t += 0.1) if (shotBlockedAt(sc, x0 + gx * t, y0 + gy * t)) return t;
  return range;
}
