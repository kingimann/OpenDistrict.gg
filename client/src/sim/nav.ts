// The way to a player (owner: "make the zombies navigation better. they get stuck and lost, i gotta find them"): a
// flow field over the outdoor map in half-tile cells: how many steps from where the player stands, round everything
// solid (walls, containers, water, barricades, stashes). A zombie follows it downhill, so it walks round a building and
// through the gap instead of pushing into the wall. Worked out again when the player moves into another cell (at most
// NAV.everyS), and the walls again when a barricade goes up or down. Shared by the page and the game server (one field
// per player there).
import { N } from "./world.js";
import { stashBox, type Box, type Scene } from "./collide.js";

export const NAV = { cell: 0.5, everyS: 0.25, clearAt: 3, stuckS: 10, lostAt: 14 };
const NW = Math.ceil((N + 2) / NAV.cell), NOFF = 1;   // (cells from -1 to N + 1)

export class NavField {
  readonly blocked = new Uint8Array(NW * NW);
  readonly dist = new Int32Array(NW * NW).fill(-1);
  private walls = "";
  private from = -1;
  private at = -9;
  private readonly q = new Int32Array(NW * NW);
  /** pad: a zombie's radius (no path through a gap it cannot pass) */
  constructor(readonly pad: number) {}
  cell(x: number, y: number): number {
    const cx = Math.floor((x + NOFF) / NAV.cell), cy = Math.floor((y + NOFF) / NAV.cell);
    return cx < 0 || cy < 0 || cx >= NW || cy >= NW ? -1 : cy * NW + cx;
  }
  /** a way from (x, y) to the field's player is known */
  reaches(x: number, y: number): boolean { return this.dist[this.cell(x, y)]! >= 0; }
  private buildWalls(sc: Scene): void {
    this.blocked.fill(0);
    const pad = this.pad + 0.06;
    const mark = (o: Box): void => {
      for (let cy = Math.max(0, Math.floor((o.y - pad + NOFF) / NAV.cell)); cy <= Math.min(NW - 1, Math.floor((o.y + o.d + pad + NOFF) / NAV.cell)); cy++)
        for (let cx = Math.max(0, Math.floor((o.x - pad + NOFF) / NAV.cell)); cx <= Math.min(NW - 1, Math.floor((o.x + o.w + pad + NOFF) / NAV.cell)); cx++) {
          const mx = cx * NAV.cell - NOFF + NAV.cell / 2, my = cy * NAV.cell - NOFF + NAV.cell / 2;
          if (mx > o.x - pad && mx < o.x + o.w + pad && my > o.y - pad && my < o.y + o.d + pad) this.blocked[cy * NW + cx] = 1;
        }
    };
    for (const o of sc.solids) if (o.x < N + 2 && o.y < N + 2) mark(o);
    for (const st of sc.stashes) if (!(st.secret && !st.found) && st.x < N + 2) mark(stashBox(st));
    for (const bd of sc.builds) if (bd.solid && bd.hp > 0) mark(bd);
    this.from = -1;
  }
  /** The field toward (px, py) at time t (seconds). */
  update(sc: Scene, px: number, py: number, t: number): void {
    const walls = sc.builds.filter((b) => b.solid && b.hp > 0).map((b) => `${b.x},${b.y}`).join(";");
    if (walls !== this.walls || !this.walls.length && this.from < 0 && this.at < 0) { this.walls = walls; this.buildWalls(sc); }
    const from = px < N + 2 ? this.cell(px, py) : -1;
    if (from < 0 || (from === this.from && t - this.at < 2) || t - this.at < NAV.everyS) return;
    this.from = from; this.at = t;
    const dist = this.dist, blocked = this.blocked, q = this.q;
    dist.fill(-1);
    let head = 0, tail = 0;
    dist[from] = 0; q[tail++] = from;
    while (head < tail) {
      const c = q[head++]!, cx = c % NW, cy = (c - cx) / NW, dd = dist[c]! + 1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = cx + ox, ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= NW || ny >= NW) continue;
        const n = ny * NW + nx;
        if (dist[n]! >= 0 || blocked[n]) continue;
        if (ox && oy && (blocked[cy * NW + nx] || blocked[ny * NW + cx])) continue;   // (no cutting corners)
        dist[n] = dd; q[tail++] = n;
      }
    }
  }
  /** which way to go from (x, y): toward the neighbouring cell nearest the player; null when there is no way (or no field) */
  dir(x: number, y: number): [number, number] | null {
    const c = this.cell(x, y), dist = this.dist;
    if (c < 0) return null;
    let best = dist[c]! >= 0 ? dist[c]! : 1e9, bx = 0, by = 0;
    const cx = c % NW, cy = (c - cx) / NW;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= NW || ny >= NW) continue;
      const v = dist[ny * NW + nx]!;
      if (v >= 0 && v < best) { best = v; bx = nx; by = ny; }
    }
    if (best >= 1e9 || (bx === 0 && by === 0 && best === dist[c])) return null;
    const tx = bx * NAV.cell - NOFF + NAV.cell / 2 - x, ty = by * NAV.cell - NOFF + NAV.cell / 2 - y, m = Math.hypot(tx, ty);
    return m > 1e-6 ? [tx / m, ty / m] : null;
  }
}
