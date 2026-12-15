// Route finding in the browser (docs/MOVEMENT.md): a walking graph from the road polylines the map has loaded, and A*
// over it. The server does not trust the result: it checks the route starts where the player is, stays on streets and
// reaches the destination, then times and prices it itself (migration 016, travel_start).
//
// Roads come as polylines in world units (Web Mercator, 0..1). Ways that meet in OpenStreetMap share a point, so equal
// points join the graph; a junction point that the map's simplification dropped from a straight road is rebuilt by
// joining each road end to the nearest road within a few metres.

import { latToY, lonToX, xToLon, yToLat } from "./geo.js";

export interface RoutePlan {
  points: number[];   // flat lon, lat pairs, from the start to the destination
  meters: number;
  into: boolean;      // it ends with a leg from the street into the destination building
}

const EARTH = 40075016.686;     // metres around the equator
const JOIN_M = 4;               // road ends this close to another road are joined to it
const ATTACH_M = 120;           // the start and the destination may be this far from a street
const DOOR_M = 140;             // a leg into or out of a building at either end (travel.door_m on the server: 150)
const ON_ROAD_M = 6;            // an end this near a street is on it: no leg
const SERVER_ROAD_M = 14;       // the server counts a point this near a road as on it (travel.road_m: 15)

// A building's door: the point of its outline nearest a street (sampled every couple of metres along the outline),
// with that street point. So a walk out of or into a building goes through its front, not across its neighbours.
function doorOf(ring: Float64Array, grid: SegmentGrid, mPerUnit: number): { x: number; y: number; road: { s: Segment; x: number; y: number }; m: number } | null {
  let best: { x: number; y: number; road: { s: Segment; x: number; y: number }; m: number } | null = null;
  const step = 2 / mPerUnit;
  for (let i = 0; i + 3 < ring.length; i += 2) {
    const ax = ring[i]!, ay = ring[i + 1]!, bx = ring[i + 2]!, by = ring[i + 3]!;
    const len = Math.hypot(bx - ax, by - ay), k = Math.max(1, Math.ceil(len / step));
    for (let j = 0; j <= k; j++) {
      const x = ax + (bx - ax) * j / k, y = ay + (by - ay) * j / k;
      const hit = grid.nearest(x, y, ATTACH_M / mPerUnit);
      if (hit && (!best || hit.d2 < best.m * best.m / (mPerUnit * mPerUnit))) best = { x, y, road: hit, m: Math.sqrt(hit.d2) * mPerUnit };
    }
  }
  return best;
}

interface Graph {
  xs: number[];
  ys: number[];
  adj: number[][];   // neighbour node indexes
  key: Map<string, number>;
}

const keyOf = (x: number, y: number): string => `${Math.round(x * 134217728)}:${Math.round(y * 134217728)}`;

function node(g: Graph, x: number, y: number): number {
  const k = keyOf(x, y);
  let i = g.key.get(k);
  if (i === undefined) {
    i = g.xs.length;
    g.key.set(k, i);
    g.xs.push(x);
    g.ys.push(y);
    g.adj.push([]);
  }
  return i;
}

function link(g: Graph, a: number, b: number): void {
  if (a === b) return;
  g.adj[a]!.push(b);
  g.adj[b]!.push(a);
}

interface Segment {
  line: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
  stops?: Array<{ t: number; n: number }>;   // nodes added on it (junctions rebuilt, the start, the destination)
}

// The point of segment s nearest (x, y), and its squared distance (world units).
function nearestOn(s: Segment, x: number, y: number): { x: number; y: number; d2: number } {
  const dx = s.bx - s.ax, dy = s.by - s.ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - s.ax) * dx + (y - s.ay) * dy) / len2)) : 0;
  const px = s.ax + dx * t, py = s.ay + dy * t;
  return { x: px, y: py, d2: (px - x) ** 2 + (py - y) ** 2 };
}

// A grid of segments for nearest-road lookups.
class SegmentGrid {
  private readonly cells = new Map<string, Segment[]>();
  constructor(private readonly cell: number) {}
  add(s: Segment): void {
    const x0 = Math.floor(Math.min(s.ax, s.bx) / this.cell), x1 = Math.floor(Math.max(s.ax, s.bx) / this.cell);
    const y0 = Math.floor(Math.min(s.ay, s.by) / this.cell), y1 = Math.floor(Math.max(s.ay, s.by) / this.cell);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const k = `${x}:${y}`;
      const list = this.cells.get(k);
      if (list) list.push(s);
      else this.cells.set(k, [s]);
    }
  }
  // The nearest segment within `radius` (world units) of (x, y), skipping `skipLine`.
  nearest(x: number, y: number, radius: number, skipLine = -1): { s: Segment; x: number; y: number; d2: number } | null {
    let best: { s: Segment; x: number; y: number; d2: number } | null = null;
    const r = Math.ceil(radius / this.cell);
    const cx = Math.floor(x / this.cell), cy = Math.floor(y / this.cell);
    for (let i = cx - r; i <= cx + r; i++) for (let j = cy - r; j <= cy + r; j++) {
      for (const s of this.cells.get(`${i}:${j}`) ?? []) {
        if (s.line === skipLine) continue;
        const p = nearestOn(s, x, y);
        if (p.d2 <= radius * radius && (!best || p.d2 < best.d2)) best = { s, ...p };
      }
    }
    return best;
  }
}

// Splits segment s at (x, y): a node there, linked in order along the segment with its ends and every other node
// already added on it (so the start and the destination on one segment are joined directly). The node's index.
function attach(g: Graph, s: Segment, x: number, y: number): number {
  const p = node(g, x, y);
  const dx = s.bx - s.ax, dy = s.by - s.ay, len2 = dx * dx + dy * dy;
  const t = len2 > 0 ? ((x - s.ax) * dx + (y - s.ay) * dy) / len2 : 0;
  s.stops = [...(s.stops ?? []), { t, n: p }].sort((a, b) => a.t - b.t);
  const chain = [node(g, s.ax, s.ay), ...s.stops.map((q) => q.n), node(g, s.bx, s.by)];
  for (let i = 0; i + 1 < chain.length; i++) if (!g.adj[chain[i]!]!.includes(chain[i + 1]!)) link(g, chain[i]!, chain[i + 1]!);
  return p;
}

// The walking route from `from` to `to` (degrees) over `lines`, or null when the loaded streets do not connect them.
// `into`: `to` is a building to walk into (the route ends there, not on the street outside).
// `fromRing` / `toRing`: the outline (world units) of the building the walk starts in / goes into, when known: the
// route then goes through the building's door (the outline's point nearest a street) rather than straight across.
export function findRoute(lines: Array<{ k: string; pts: Float64Array }>, from: [number, number], to: [number, number],
                          maxMeters: number, into = false, fromRing: Float64Array | null = null, toRing: Float64Array | null = null): RoutePlan | null {
  const mPerUnit = EARTH * Math.cos((from[1] * Math.PI) / 180);
  const g: Graph = { xs: [], ys: [], adj: [], key: new Map() };
  const grid = new SegmentGrid(40 / mPerUnit);
  const segs: Segment[] = [];
  lines.forEach((l, li) => {
    let prev = -1;
    for (let i = 0; i + 1 < l.pts.length; i += 2) {
      const n = node(g, l.pts[i]!, l.pts[i + 1]!);
      if (prev >= 0) {
        link(g, prev, n);
        const s = { line: li, ax: l.pts[i - 2]!, ay: l.pts[i - 1]!, bx: l.pts[i]!, by: l.pts[i + 1]! };
        segs.push(s);
        grid.add(s);
      }
      prev = n;
    }
  });
  // road ends that stop at another road's side (the junction point simplified away)
  lines.forEach((l, li) => {
    if (l.pts.length < 4) return;
    for (const i of [0, l.pts.length - 2]) {
      const x = l.pts[i]!, y = l.pts[i + 1]!;
      const n = node(g, x, y);
      if (g.adj[n]!.length > 1) continue;
      const hit = grid.nearest(x, y, JOIN_M / mPerUnit, li);
      if (hit) link(g, n, attach(g, hit.s, hit.x, hit.y));
    }
  });
  const fx = lonToX(from[0]), fy = latToY(from[1]), tx = lonToX(to[0]), ty = latToY(to[1]);
  // out through the door of the building we are in (when that door is by a street the server counts it on), and in
  // through the destination's door
  const outDoor = fromRing ? doorOf(fromRing, grid, mPerUnit) : null;
  const useOut = outDoor && outDoor.m <= SERVER_ROAD_M && Math.hypot(outDoor.x - fx, outDoor.y - fy) * mPerUnit <= DOOR_M ? outDoor : null;
  const inDoor = into && toRing ? doorOf(toRing, grid, mPerUnit) : null;
  const useIn = inDoor && Math.hypot(inDoor.x - inDoor.road.x, inDoor.y - inDoor.road.y) * mPerUnit <= DOOR_M ? inDoor : null;
  const a = useOut ? { ...useOut.road, d2: 0 } : grid.nearest(fx, fy, ATTACH_M / mPerUnit);
  const b = useIn ? { ...useIn.road, d2: 0 } : grid.nearest(tx, ty, ATTACH_M / mPerUnit);
  if (!a || !b) return null;
  const start = attach(g, a.s, a.x, a.y);
  const goal = attach(g, b.s, b.x, b.y);
  const path = astar(g, start, goal, (maxMeters * 1.05) / mPerUnit);
  if (!path) return null;
  // From where the player stands (inside a building after walking into one, or on a street) to the street, along
  // it, and (with `into`) from the street into the destination building. The server checks each leg (068).
  const points: number[] = [];
  const add = (lon: number, lat: number): void => {
    const n = points.length;
    if (n >= 2 && Math.abs(points[n - 2]! - lon) < 2e-7 && Math.abs(points[n - 1]! - lat) < 2e-7) return;
    points.push(lon, lat);
  };
  add(from[0], from[1]);
  let meters = 0;
  let sx0 = fx, sy0 = fy;
  if (useOut) {   // inside to the door
    meters += Math.hypot(useOut.x - fx, useOut.y - fy) * mPerUnit;
    add(round7(xToLon(useOut.x)), round7(yToLat(useOut.y)));
    sx0 = useOut.x; sy0 = useOut.y;
  }
  meters += Math.hypot(g.xs[start]! - sx0, g.ys[start]! - sy0) * mPerUnit;
  let px = g.xs[start]!, py = g.ys[start]!;
  add(round7(xToLon(px)), round7(yToLat(py)));
  for (const i of path) {
    const x = g.xs[i]!, y = g.ys[i]!;
    meters += Math.hypot(x - px, y - py) * mPerUnit;
    px = x;
    py = y;
    add(round7(xToLon(x)), round7(yToLat(y)));
  }
  let walkIn = false;
  if (useIn) {
    // to the door; then inside, when the door is by the street (the server allows one leg off the streets at the end)
    meters += Math.hypot(useIn.x - px, useIn.y - py) * mPerUnit;
    add(round7(xToLon(useIn.x)), round7(yToLat(useIn.y)));
    walkIn = true;
    const inside = Math.hypot(tx - useIn.x, ty - useIn.y) * mPerUnit;
    if (useIn.m <= SERVER_ROAD_M && inside > 1 && inside <= DOOR_M) { meters += inside; add(round7(to[0]), round7(to[1])); }
  } else {
    const last = Math.hypot(tx - px, ty - py) * mPerUnit;
    walkIn = into && last > ON_ROAD_M && last <= DOOR_M;
    if (walkIn) {
      meters += last;
      add(round7(to[0]), round7(to[1]));
    }
  }
  // a route needs two points: standing on the street the destination is on
  if (points.length < 4) add(round7(xToLon(px)) + 3e-7, round7(yToLat(py)));
  return { points, meters, into: walkIn };
}

const round7 = (v: number): number => Math.round(v * 1e7) / 1e7;

// A* with straight-line distance; null when the goal cannot be reached within `limit` (world units).
function astar(g: Graph, start: number, goal: number, limit: number): number[] | null {
  const n = g.xs.length;
  const dist = new Float64Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const gx = g.xs[goal]!, gy = g.ys[goal]!;
  const h = (i: number): number => Math.hypot(g.xs[i]! - gx, g.ys[i]! - gy);
  const heap: Array<[number, number]> = [];
  const push = (f: number, i: number): void => {
    heap.push([f, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p]![0] <= heap[k]![0]) break;
      [heap[p], heap[k]] = [heap[k]!, heap[p]!];
      k = p;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length > 0) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let m = k;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === k) break;
        [heap[m], heap[k]] = [heap[k]!, heap[m]!];
        k = m;
      }
    }
    return top;
  };
  dist[start] = 0;
  push(h(start), start);
  while (heap.length > 0) {
    const [f, i] = pop();
    if (i === goal) break;
    if (f - h(i) > dist[i]! + 1e-15) continue;
    for (const j of g.adj[i]!) {
      const d = dist[i]! + Math.hypot(g.xs[j]! - g.xs[i]!, g.ys[j]! - g.ys[i]!);
      if (d < dist[j]! && d <= limit) {
        dist[j] = d;
        came[j] = i;
        push(d + h(j), j);
      }
    }
  }
  if (!isFinite(dist[goal]!)) return null;
  const path: number[] = [];
  for (let i = goal; i !== -1; i = came[i]!) path.push(i);
  return path.reverse();
}

// Seconds and price the server will set (the same formula as travel_start), for the travel sheet.
export function estimate(meters: number, mode: { speedMps: number; minSeconds: number; baseCost: number; perKmCost: number }):
  { seconds: number; cost: number } {
  return {
    seconds: Math.max(mode.minSeconds, meters / mode.speedMps),
    cost: Math.round(mode.baseCost + (mode.perKmCost * meters) / 1000),
  };
}

export function durationText(seconds: number): string {
  if (seconds < 60) return `${Math.max(1, Math.round(seconds))} s`;
  const m = Math.floor(seconds / 60), s = Math.round(seconds % 60);
  if (m < 60) return s ? `${m} min ${s} s` : `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function distanceText(meters: number): string {
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(meters < 10000 ? 1 : 0)} km`;
}

// Straight-line distance in metres between two [lon, lat] points.
export function metersBetween(a: [number, number], b: [number, number]): number {
  const k = Math.PI / 180;
  const x = (b[0] - a[0]) * k * Math.cos(((a[1] + b[1]) / 2) * k), y = (b[1] - a[1]) * k;
  return Math.hypot(x, y) * 6371008.8;
}
