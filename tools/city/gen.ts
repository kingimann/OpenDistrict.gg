// The made-up city (owner, 2026-12-18: "I was thinking to make a fake map. Same style but fake"). This draws a whole
// fictional city ahead of time, from a fixed seed, in the shapes the map already reads: roads (lines with a kind,
// a name and a one-way flag), areas (water, parks, land use, plazas, parking) and buildings, each building a lot a
// player can buy, with a made-up street address. Nothing in it is a real place, a real address or a real home: the
// street names, district names and numbers come from the word lists below, and the city sits in an empty stretch of
// the Atlantic (see "Where the city is"). The same seed and size always give the same city, to the last decimal, so
// the database can be loaded again at any time and the tests can check it.
//
// Run with Deno (no packages): `deno run tools/city/gen.ts [--seed 1] [--width 8000] [--height 6400] [--sql]`.
// With --sql it prints the SQL that loads the city (city_import_batch() of migration 106, in batches), else a summary.
// tools/city/load.sh pipes it into psql.
//
// How it is drawn, in order:
//   1. A plan in metres, (u, v): u east, v north, the city's centre at (0, 0). Every road is a straight line in the plan
//      along u or along v, so where two roads meet is exactly a point both of them have: junctions are shared vertices,
//      the way OpenStreetMap ways share nodes, and the page's road graph (walking, routes, the street life) joins them.
//   2. Big roads every 600-750 m (the "superblocks" between them), an expressway along the west and north edges, a
//      coast with a sea to the east, a river that winds through one row of superblocks to the sea, crossed by bridges.
//   3. Each superblock gets a district (downtown by the river mouth, the docks along the coast, industry up the river,
//      an old town across from downtown, a big park, a midtown ring, suburbs beyond), and the district decides its
//      local streets (spacing, kind, alleys) and how its blocks are cut into lots and what stands on them.
//   4. Streets are cut where they would run into the river, the sea or the park; pieces that end up joined to nothing
//      are dropped, so every road is reachable from every other (tests: tools/city/gen_test.ts).
//   5. The plan is bent a little (a smooth warp of a few tens of metres) so the grid reads as a city, not graph paper,
//      and turned into longitude and latitude. The warp is one function of the plan point, so shared vertices stay
//      shared, and it is gentle enough that a straight building edge stays within centimetres of where it was.

export interface Options {
  seed: number;
  width: number;    // metres, west to east, sea included
  height: number;   // metres, south to north
}

export const DEFAULTS: Options = { seed: 1, width: 8000, height: 6400 };

// ---- Where the city is
// Longitude -79.40 is Toronto's: the game's clocks (shops' hours, day and night on the street) go by a place's
// longitude (street_hour in migration 025), so a city on Toronto's meridian keeps the time of day players have now.
// Latitude 31.00 on that meridian is open Atlantic, about 190 km off the coast of Georgia: no real place is near, and
// the slippy-map tiles there hold nothing else. Plan metres become degrees by the local scale (an equirectangular
// approximation, good to a few centimetres over a few kilometres).
export const ORIGIN = { lon: -79.4, lat: 31.0 };
const M_PER_DEG_LAT = 110574;
const M_PER_DEG_LON = 111320 * Math.cos((ORIGIN.lat * Math.PI) / 180);
export function toLonLat(x: number, y: number): [number, number] {
  return [round7(ORIGIN.lon + x / M_PER_DEG_LON), round7(ORIGIN.lat + y / M_PER_DEG_LAT)];
}
const round7 = (v: number): number => Math.round(v * 1e7) / 1e7;

// ---- Randomness: a hash of the seed and the thing's own coordinates, so changing one district never reshuffles
// another (and the same seed gives the same city).
function hash32(...parts: number[]): number {
  let h = 2166136261 >>> 0;
  for (const p of parts) {
    let v = Math.floor(p * 1000) | 0;
    for (let i = 0; i < 4; i++) {
      h ^= v & 255;
      h = Math.imul(h, 16777619) >>> 0;
      v >>>= 8;
    }
  }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12; h = Math.imul(h, 0x297a2d39) >>> 0; h ^= h >>> 15;
  return h >>> 0;
}
function rnd(seed: number, ...parts: number[]): number {
  return hash32(seed, ...parts) / 4294967296;
}

// ---- Words (our own; tests/brand_check.py runs over every street and district name the city has)
const STREET_A = ["Alder", "Ashby", "Barrow", "Bellmere", "Birchwood", "Blackthorn", "Bramley", "Brindle", "Calder", "Carrick",
  "Chandler", "Clover", "Copperfield", "Corran", "Cowley", "Danby", "Dunmore", "Elmstead", "Fallow", "Farrier", "Fenwick",
  "Foxley", "Galloway", "Garnet", "Glenholm", "Greaves", "Halyard", "Harrow", "Hawthorne", "Heron", "Hollis", "Ingram",
  "Juniper", "Kestrel", "Kinloch", "Larch", "Lindell", "Lowry", "Mallow", "Marlow", "Meadowbank", "Merrick", "Millward",
  "Netherby", "Norwood", "Oakley", "Orchard", "Osier", "Pembury", "Pennant", "Quarry", "Rainham", "Ravel", "Redfern",
  "Rookwood", "Rowan", "Saltire", "Sedge", "Selwyn", "Sorrel", "Starling", "Stonecroft", "Sutter", "Tamsin", "Tanner",
  "Teasel", "Thistle", "Tolland", "Tullow", "Umber", "Vellum", "Wadley", "Warren", "Wexcombe", "Whinfell", "Wickham",
  "Willowby", "Winslade", "Wren", "Yarrow"];
const STREET_B_LOCAL = ["Street", "Lane", "Place", "Row", "Close", "Terrace", "Walk", "Mews", "Court", "Crescent"];
const STREET_B_BIG = ["Avenue", "Road", "Boulevard", "Parkway", "Way"];
export const CITY_NAME = "Port Calder";

// ---- Kinds
export type District = "downtown" | "midtown" | "suburb" | "industrial" | "docks" | "oldtown" | "park" | "sea";
interface Style {
  du: number; dv: number;         // local street spacing (metres between centrelines)
  street: string; street2: string; // local street kinds (every third line gets street2)
  alleys: boolean;
  landuse: string;
}
const STYLE: Record<District, Style> = {
  downtown: { du: 115, dv: 95, street: "tertiary", street2: "tertiary", alleys: true, landuse: "commercial" },
  midtown: { du: 170, dv: 105, street: "residential", street2: "tertiary", alleys: true, landuse: "residential" },
  suburb: { du: 230, dv: 92, street: "residential", street2: "residential", alleys: false, landuse: "residential" },
  industrial: { du: 250, dv: 190, street: "unclassified", street2: "unclassified", alleys: false, landuse: "industrial" },
  docks: { du: 210, dv: 150, street: "unclassified", street2: "service", alleys: false, landuse: "industrial" },
  oldtown: { du: 85, dv: 72, street: "residential", street2: "living_street", alleys: false, landuse: "retail" },
  park: { du: 0, dv: 0, street: "pedestrian", street2: "pedestrian", alleys: false, landuse: "park" },
  sea: { du: 0, dv: 0, street: "service", street2: "service", alleys: false, landuse: "water" },
};
// half the width of a road (centreline to kerb), for setting lots back from it
const HALF: Record<string, number> = {
  motorway: 14, primary: 11, secondary: 9.5, tertiary: 8, residential: 6.5, unclassified: 6.5, living_street: 5,
  service: 3.5, pedestrian: 3,
};

// ---- Output
export interface Road { id: number; kind: string; name: string | null; oneway: number; pts: number[] }   // lon, lat, ...
export interface Area { id: number; kind: string; name: string | null; rings: number[][] }
export interface Lot {
  id: number; category: string; street: string | null; number: string | null; levels: number; district: string;
  forSale: boolean; ring: number[];
}
export interface DistrictShape { id: number; name: string; kind: District; ring: number[] }
export interface Poi { id: number; kind: string; name: string; lon: number; lat: number }
export interface City {
  name: string; seed: number; width: number; height: number;
  bounds: [number, number, number, number];   // west, south, east, north (degrees)
  centre: [number, number];
  roads: Road[]; areas: Area[]; lots: Lot[]; districts: DistrictShape[]; pois: Poi[];
  // the plan, for the tests: roads as plan polylines with their junction vertices, buildings as plan rectangles
  plan: { roads: Array<{ id: number; pts: Array<[number, number]> }>; lots: Array<{ id: number; ring: Array<[number, number]> }> };
}

// ---- A line of the plan: constant u (runs north-south) or constant v (runs east-west), from a to b along the other
// axis. Pieces are what is left after cutting at the river, the sea and the park.
interface Line {
  id: number;
  axis: "u" | "v";     // "u": u = c, the line runs along v
  c: number;
  a: number; b: number;
  kind: string;
  name: string | null;
  bridge: boolean;     // may cross the river
  oneway: number;
}
interface Piece { line: Line; a: number; b: number; cuts: number[] }

export function generate(opts: Partial<Options> = {}): City {
  const o: Options = { ...DEFAULTS, ...opts };
  const S = o.seed, W = o.width, H = o.height;
  const X0 = -W / 2, X1 = W / 2, Y0 = -H / 2, Y1 = H / 2;

  // the expressway (west and north), the grid of big roads inside it, the coast
  const uH = X0 + 340, vH = Y1 - 330;
  const uMin = uH + 170, vMax = vH - 170, vMin = Y0 + 260;
  const coast0 = X1 - 950;
  const coast = (v: number): number => coast0 + 150 * Math.sin(v / 640 + S) + 55 * Math.sin(v / 205 + 2 * S);

  const uLines: number[] = [uMin];
  while (true) {
    const next = uLines[uLines.length - 1]! + 640 + rnd(S, 11, uLines.length) * 120;
    if (next > coast0 - 120) break;
    uLines.push(Math.round(next));
  }
  const vLines: number[] = [vMin];
  while (true) {
    const next = vLines[vLines.length - 1]! + 600 + rnd(S, 12, vLines.length) * 130;
    if (next > vMax - 420) break;
    vLines.push(Math.round(next));
  }
  vLines.push(vMax);

  // the river: through the middle of one row of superblocks, south of the centre, widening to the sea
  let riverRow = 0, best = Infinity;
  for (let k = 0; k + 1 < vLines.length; k++) {
    const mid = (vLines[k]! + vLines[k + 1]!) / 2, d = Math.abs(mid + H * 0.13);
    if (d < best) { best = d; riverRow = k; }
  }
  const rv0 = vLines[riverRow]!, rv1 = vLines[riverRow + 1]!, rMid = (rv0 + rv1) / 2;
  const rWidth = (u: number): number => 58 + 52 * Math.min(1, Math.max(0, (u - uMin) / (coast0 - uMin)));
  const rAmp = Math.max(0, Math.min(170, (rv1 - rv0) / 2 - 55 - 72));
  const river = (u: number): number => rMid + rAmp * Math.sin(u / 780 + 0.7 + S) + 18 * Math.sin(u / 230 + S);

  // ---- districts of the superblocks
  const downtown = { u: coast0 - 900, v: rv1 + 430 };
  const parkAt = { u: downtown.u - 250, v: downtown.v + 1350 };
  interface Super { i: number; j: number; u0: number; u1: number; v0: number; v1: number; kind: District; name: string }
  const supers: Super[] = [];
  const uEdges = [...uLines, coast0 + 400];
  let parkSuper: Super | null = null, parkBest = Infinity;
  for (let i = 0; i + 1 < uEdges.length; i++) {
    for (let j = 0; j + 1 < vLines.length; j++) {
      const u0 = uEdges[i]!, u1 = uEdges[i + 1]!, v0 = vLines[j]!, v1 = vLines[j + 1]!;
      const uc = (u0 + u1) / 2, vc = (v0 + v1) / 2;
      const d = Math.hypot(uc - downtown.u, vc - downtown.v);
      const seaShare = (u1 - Math.max(u0, Math.min(u1, coast(vc)))) / (u1 - u0);
      let kind: District;
      if (seaShare > 0.72) kind = "sea";
      else if (j === riverRow) kind = uc < (uMin + coast0) / 2 - 400 ? "industrial" : d < 1500 ? "oldtown" : "midtown";
      else if (i >= uEdges.length - 3 && j < riverRow) kind = "docks";
      else if (d < 950) kind = "downtown";
      else if (j < riverRow && uc < uMin + 1700) kind = "industrial";
      else if (d < 2100) kind = "midtown";
      else kind = "suburb";
      const sp: Super = { i, j, u0, u1, v0, v1, kind, name: "" };
      supers.push(sp);
      const pd = Math.hypot(uc - parkAt.u, vc - parkAt.v);
      if (kind !== "sea" && kind !== "docks" && j > riverRow && pd < parkBest) { parkBest = pd; parkSuper = sp; }
    }
  }
  if (parkSuper) parkSuper.kind = "park";
  const SUBURBS = ["Oakhollow", "Briar Heights", "Westmere", "Ashgrove", "Hollins Green", "Thornbury", "Wrenfield", "Marrowdale"];
  for (const sp of supers) {
    const uc = (sp.u0 + sp.u1) / 2, vc = (sp.v0 + sp.v1) / 2;
    const ang = Math.atan2(vc - downtown.v, uc - downtown.u);
    sp.name = sp.kind === "downtown" ? "Calder Centre" : sp.kind === "docks" ? "Saltmarsh Docks"
      : sp.kind === "oldtown" ? "Old Quay" : sp.kind === "park" ? "Calder Park"
      : sp.kind === "industrial" ? (vc > rv0 ? "Ironbridge" : "Kilnworth")
      : sp.kind === "midtown" ? (vc > downtown.v ? "Larkspur" : vc > rv0 ? "Fennwick" : "Southgate")
      : sp.kind === "sea" ? "Calder Bay"
      : SUBURBS[Math.floor(((ang + Math.PI) / (2 * Math.PI)) * SUBURBS.length) % SUBURBS.length]!;
  }

  // ---- lines
  const lines: Line[] = [];
  const usedNames = new Set<string>();
  let nameN = 0;
  const nameFor = (big: boolean, salt: number): string => {
    const B = big ? STREET_B_BIG : STREET_B_LOCAL;
    for (let t = 0; t < 400; t++) {
      const a = STREET_A[hash32(S, 21, salt, t) % STREET_A.length]!, b = B[hash32(S, 22, salt, t) % B.length]!;
      const n = `${a} ${b}`;
      if (!usedNames.has(n)) { usedNames.add(n); return n; }
    }
    return `${STREET_A[nameN++ % STREET_A.length]} ${big ? "Road" : "Street"} ${nameN}`;
  };
  const add = (l: Omit<Line, "id">): Line => { const x = { ...l, id: lines.length + 1 }; lines.push(x); return x; };

  // the expressway
  add({ axis: "u", c: uH, a: Y0, b: vH, kind: "motorway", name: "Calder Expressway", bridge: true, oneway: 0 });
  add({ axis: "v", c: vH, a: uH, b: coast(vH) - 40, kind: "motorway", name: "Northern Expressway", bridge: true, oneway: 0 });
  // the big roads: u-lines from the south edge to the expressway, v-lines from the expressway to the coast
  uLines.forEach((u, k) => {
    const kind = k % 2 === 0 ? "primary" : "secondary";
    add({ axis: "u", c: u, a: vMin, b: vH, kind, name: nameFor(true, 1000 + k), bridge: k % 2 === 0 || k === uLines.length - 1, oneway: 0 });
  });
  vLines.forEach((v, k) => {
    const kind = k === riverRow + 1 ? "primary" : k % 2 === 0 ? "secondary" : "primary";
    add({ axis: "v", c: v, a: uH, b: coast(v) + 200, kind, name: nameFor(true, 2000 + k), bridge: false, oneway: 0 });
  });

  // local streets and alleys, superblock by superblock
  interface Cell { u0: number; u1: number; v0: number; v1: number; sides: [Line, Line, Line, Line]; sp: Super; alley: Line | null; split: "u" | "v" | null }
  const cells: Cell[] = [];
  const bigU = new Map<number, Line>(), bigV = new Map<number, Line>();
  for (const l of lines) if (l.kind !== "motorway") (l.axis === "u" ? bigU : bigV).set(l.c, l);
  for (const sp of supers) {
    if (sp.kind === "sea") continue;
    const st = STYLE[sp.kind];
    const eastLine = bigU.get(sp.u1) ?? null;
    const u1 = eastLine ? sp.u1 : Math.min(sp.u1, coast((sp.v0 + sp.v1) / 2) + 300);
    if (sp.kind === "park") {
      // footpaths across the park, from the middle of each side
      const um = Math.round((sp.u0 + sp.u1) / 2 - 60), vm = Math.round((sp.v0 + sp.v1) / 2 - 40);
      add({ axis: "u", c: um, a: sp.v0, b: sp.v1, kind: "pedestrian", name: null, bridge: false, oneway: 0 });
      add({ axis: "v", c: vm, a: sp.u0, b: sp.u1, kind: "pedestrian", name: null, bridge: false, oneway: 0 });
      continue;
    }
    const nu = Math.max(1, Math.round((u1 - sp.u0) / st.du)), nv = Math.max(1, Math.round((sp.v1 - sp.v0) / st.dv));
    const us: number[] = [sp.u0], vs: number[] = [sp.v0];
    for (let k = 1; k < nu; k++) us.push(Math.round(sp.u0 + ((u1 - sp.u0) * k) / nu));
    for (let k = 1; k < nv; k++) vs.push(Math.round(sp.v0 + ((sp.v1 - sp.v0) * k) / nv));
    us.push(u1); vs.push(sp.v1);
    const uL: Line[] = [bigU.get(sp.u0)!], vL: Line[] = [bigV.get(sp.v0)!];
    for (let k = 1; k < us.length - 1; k++) {
      uL.push(add({ axis: "u", c: us[k]!, a: sp.v0, b: sp.v1, kind: k % 3 === 0 ? st.street2 : st.street, name: nameFor(false, sp.i * 1000 + sp.j * 50 + k), bridge: false, oneway: 0 }));
    }
    for (let k = 1; k < vs.length - 1; k++) {
      vL.push(add({ axis: "v", c: vs[k]!, a: sp.u0, b: u1, kind: k % 3 === 0 ? st.street2 : st.street, name: nameFor(false, sp.i * 1000 + sp.j * 50 + 25 + k), bridge: false, oneway: 0 }));
    }
    // the east edge of a superblock on the coast: a waterfront road
    uL.push(eastLine ?? add({ axis: "u", c: u1, a: sp.v0, b: sp.v1, kind: "unclassified", name: nameFor(false, sp.i * 1000 + sp.j * 50 + 49), bridge: false, oneway: 0 }));
    vL.push(bigV.get(sp.v1)!);
    for (let a = 0; a + 1 < us.length; a++) {
      for (let b = 0; b + 1 < vs.length; b++) {
        const cu0 = us[a]!, cu1 = us[a + 1]!, cv0 = vs[b]!, cv1 = vs[b + 1]!;
        let alley: Line | null = null, split: "u" | "v" | null = null;
        if (st.alleys && Math.max(cu1 - cu0, cv1 - cv0) > 80) {
          if (cu1 - cu0 >= cv1 - cv0) { split = "v"; alley = add({ axis: "v", c: Math.round((cv0 + cv1) / 2), a: cu0, b: cu1, kind: "service", name: null, bridge: false, oneway: 0 }); }
          else { split = "u"; alley = add({ axis: "u", c: Math.round((cu0 + cu1) / 2), a: cv0, b: cv1, kind: "service", name: null, bridge: false, oneway: 0 }); }
        }
        cells.push({ u0: cu0, u1: cu1, v0: cv0, v1: cv1, sides: [uL[a]!, uL[a + 1]!, vL[b]!, vL[b + 1]!], sp, alley, split });
      }
    }
  }

  // ---- where nothing may be built or run: the river (with its banks), the sea (with its shore), the park
  const park = parkSuper;
  const inRiver = (u: number, v: number, m: number): boolean => Math.abs(v - river(u)) < rWidth(u) / 2 + m;
  const inSea = (u: number, v: number, m: number): boolean => u > coast(v) - m;
  const inPark = (u: number, v: number, m: number): boolean =>
    !!park && u > park.u0 + m && u < park.u1 - m && v > park.v0 + m && v < park.v1 - m;
  const roadOk = (l: Line, u: number, v: number): boolean => {
    if (inSea(u, v, l.kind === "motorway" ? 30 : 14)) return false;
    if (!l.bridge && inRiver(u, v, 12)) return false;
    if (l.kind !== "pedestrian" && inPark(u, v, 1)) return false;
    return true;
  };
  const pieces: Piece[] = [];
  for (const l of lines) {
    let start: number | null = null;
    const step = 2;
    for (let t = l.a; ; t = Math.min(l.b, t + step)) {
      const [u, v] = l.axis === "u" ? [l.c, t] : [t, l.c];
      const ok = roadOk(l, u, v);
      if (ok && start === null) start = t;
      if ((!ok || t >= l.b) && start !== null) {
        const end = ok ? t : t - step;
        if (end - start > 4) pieces.push({ line: l, a: start, b: end, cuts: [] });
        start = null;
      }
      if (t >= l.b) break;
    }
  }
  // junctions: where a u piece and a v piece cross (or one ends on the other), a vertex of both
  const us = pieces.filter((p) => p.line.axis === "u"), vs = pieces.filter((p) => p.line.axis === "v");
  vs.sort((a, b) => a.line.c - b.line.c);
  const parent = pieces.map((_, i) => i);
  const index = new Map<Piece, number>(pieces.map((p, i) => [p, i]));
  const find = (i: number): number => { while (parent[i] !== i) { parent[i] = parent[parent[i]!]!; i = parent[i]!; } return i; };
  const EPS = 1e-6;
  for (const p of us) {
    // v pieces whose c lies in [p.a, p.b] (binary search on the sorted list)
    let lo = 0, hi = vs.length;
    while (lo < hi) { const m = (lo + hi) >> 1; if (vs[m]!.line.c < p.a - EPS) lo = m + 1; else hi = m; }
    for (let k = lo; k < vs.length && vs[k]!.line.c <= p.b + EPS; k++) {
      const q = vs[k]!;
      if (p.line.c < q.a - EPS || p.line.c > q.b + EPS) continue;
      p.cuts.push(q.line.c);
      q.cuts.push(p.line.c);
      const a = find(index.get(p)!), b = find(index.get(q)!);
      if (a !== b) parent[a] = b;
    }
  }
  // keep the network that holds the most road; drop pieces joined to nothing else
  const size = new Map<number, number>();
  pieces.forEach((p, i) => { const r = find(i); size.set(r, (size.get(r) ?? 0) + (p.b - p.a)); });
  let main = -1, mainLen = -1;
  for (const [r, n] of size) if (n > mainLen) { mainLen = n; main = r; }
  const kept = pieces.filter((_, i) => find(i) === main);

  // ---- the warp and degrees
  const warp = (u: number, v: number): [number, number] => [
    u + 16 * Math.sin(v / 330 + S) + 9 * Math.sin((u + v) / 560 + 2 * S),
    v + 13 * Math.sin(u / 290 + 3 * S) + 7 * Math.sin((u - v) / 640 + S),
  ];
  const deg = (u: number, v: number): [number, number] => { const [x, y] = warp(u, v); return toLonLat(x, y); };
  const flat = (pts: Array<[number, number]>): number[] => { const out: number[] = []; for (const [u, v] of pts) out.push(...deg(u, v)); return out; };

  const city: City = {
    name: CITY_NAME, seed: S, width: W, height: H,
    bounds: [...toLonLat(X0, Y0), ...toLonLat(X1, Y1)] as [number, number, number, number],
    centre: toLonLat(...warp(downtown.u, downtown.v)),
    roads: [], areas: [], lots: [], districts: [], pois: [],
    plan: { roads: [], lots: [] },
  };

  // roads: the piece's ends and junctions, with points every 30 m between so the warp's bend shows
  let roadId = 0;
  for (const p of kept) {
    const ts = [...new Set([p.a, ...p.cuts.filter((t) => t > p.a + EPS && t < p.b - EPS), p.b])].sort((a, b) => a - b);
    const plan: Array<[number, number]> = [];
    const at = (t: number): [number, number] => (p.line.axis === "u" ? [p.line.c, t] : [t, p.line.c]);
    for (let k = 0; k < ts.length; k++) {
      plan.push(at(ts[k]!));
      if (k + 1 < ts.length) {
        const gap = ts[k + 1]! - ts[k]!, n = Math.floor(gap / 30);
        for (let s = 1; s < n; s++) plan.push(at(ts[k]! + (gap * s) / n));
      }
    }
    roadId++;
    city.roads.push({ id: roadId, kind: p.line.kind, name: p.line.name, oneway: p.line.oneway, pts: flat(plan) });
    city.plan.roads.push({ id: roadId, pts: plan.filter((q) => ts.includes(p.line.axis === "u" ? q[1] : q[0])) });
  }

  // ---- areas
  const pierAt: Array<[number, number, string]> = [];
  let areaId = 0;
  const addArea = (kind: string, name: string | null, rings: Array<Array<[number, number]>>): void => {
    areaId++;
    city.areas.push({ id: areaId, kind, name, rings: rings.map((r) => flat(densify(r, 40))) });
  };
  // woods and grass outside the grid, the expressway's verges
  addArea("wood", null, [[[X0, Y0], [uH - 30, Y0], [uH - 30, Y1], [X0, Y1]]]);
  addArea("wood", null, [[[uH - 30, vH + 30], [coast0 + 600, vH + 30], [coast0 + 600, Y1], [uH - 30, Y1]]]);
  addArea("grass", null, [[[uH - 30, Y0], [uMin, Y0], [uMin, vH + 30], [uH - 30, vH + 30]]]);
  addArea("grass", null, [[[uMin, vMax], [coast0 + 600, vMax], [coast0 + 600, vH + 30], [uMin, vH + 30]]]);
  addArea("grass", null, [[[uMin, Y0], [coast0 + 600, Y0], [coast0 + 600, vMin], [uMin, vMin]]]);
  // land use of each superblock
  for (const sp of supers) {
    if (sp.kind === "sea") continue;
    const u1 = Math.min(sp.u1, coast0 + 400);
    addArea(sp.kind === "park" ? "park" : STYLE[sp.kind].landuse, sp.kind === "park" ? sp.name : null,
      [[[sp.u0, sp.v0], [u1, sp.v0], [u1, sp.v1], [sp.u0, sp.v1]]]);
  }
  if (park) {
    const pu = park.u0 + (park.u1 - park.u0) * 0.68, pv = park.v0 + (park.v1 - park.v0) * 0.66;
    const ring: Array<[number, number]> = [];
    for (let k = 0; k < 36; k++) {
      const a = (k / 36) * Math.PI * 2, r = 1 + 0.18 * Math.sin(3 * a + S);
      ring.push([pu + Math.cos(a) * 95 * r, pv + Math.sin(a) * 60 * r]);
    }
    addArea("water", "Calder Pond", [ring]);
  }
  // the river, and a beach along the shore north of downtown, then the sea over everything east of the coast
  {
    const north: Array<[number, number]> = [], south: Array<[number, number]> = [];
    for (let u = X0 - 20; u <= coast0 + 520; u += 25) {
      north.push([u, river(u) + rWidth(u) / 2]);
      south.push([u, river(u) - rWidth(u) / 2]);
    }
    addArea("water", "Calder River", [[...south, ...north.reverse()]]);
    const shore: Array<[number, number]> = [], sand: Array<[number, number]> = [];
    for (let v = downtown.v + 500; v <= vH - 40; v += 20) { shore.push([coast(v) + 6, v]); sand.push([coast(v) - 32, v]); }
    if (shore.length > 2) addArea("sand", null, [[...shore, ...sand.reverse()]]);
    const sea: Array<[number, number]> = [];
    const piers = new Set<number>();
    pierAt.length = 0;
    for (let v = Y0 - 60; v <= Y1 + 60; v += 20) {
      // piers off the docks: the coast steps out and back (the sea's outline goes round them)
      const sp = supers.find((s) => s.kind === "docks" && v > s.v0 + 60 && v < s.v1 - 60);
      const pierN = Math.floor((v - Y0) / 160);
      if (sp && (v - Y0) % 160 < 20 && !piers.has(pierN) && rnd(S, 31, pierN) < 0.75) {
        piers.add(pierN);
        const c = coast(v);
        sea.push([c, v], [c + 170, v], [c + 170, v + 42], [c, v + 42]);
        pierAt.push([c, v, sp.name]);
        v += 40;
        continue;
      }
      sea.push([coast(v), v]);
    }
    sea.push([X1 + 60, Y1 + 60], [X1 + 60, Y0 - 60]);
    addArea("water", "Calder Bay", [sea]);
  }

  // ---- lots and buildings
  const lotCount = { n: 0 };
  const numbers = new Map<string, Set<number>>();
  const addressOf = (line: Line, pos: number, odd: boolean): { street: string | null; number: string | null } => {
    if (!line.name) return { street: null, number: null };
    const set = numbers.get(line.name) ?? new Set<number>();
    numbers.set(line.name, set);
    let n = 2 * Math.max(1, Math.round((pos - line.a) / 9)) + (odd ? 1 : 0);
    while (set.has(n)) n += 2;
    set.add(n);
    return { street: line.name, number: String(n) };
  };
  const lotOk = (r: Array<[number, number]>): boolean => {
    const test = (u: number, v: number): boolean => !inRiver(u, v, 6) && !inSea(u, v, 8) && !inPark(u, v, -2);
    for (let k = 0; k < r.length; k++) {
      const [u, v] = r[k]!, [u2, v2] = r[(k + 1) % r.length]!;
      for (let s = 0; s < 4; s++) if (!test(u + ((u2 - u) * s) / 4, v + ((v2 - v) * s) / 4)) return false;
    }
    return true;
  };
  const addLot = (ring: Array<[number, number]>, category: string, levels: number, district: string, addr: { street: string | null; number: string | null }): void => {
    if (!lotOk(ring)) return;
    lotCount.n++;
    city.lots.push({ id: lotCount.n, category, street: addr.street, number: addr.number, levels, district, forSale: true, ring: flat(ring) });
    city.plan.lots.push({ id: lotCount.n, ring });
  };
  let casinos = 0;
  for (const cell of cells) {
    const sp = cell.sp, kind = sp.kind;
    const [w, e, s, n] = cell.sides;
    const h = (salt: number): number => rnd(S, 41, cell.u0, cell.v0, salt);
    const x0 = cell.u0 + HALF[w.kind]! + 2.5, x1 = cell.u1 - HALF[e.kind]! - 2.5;
    const y0 = cell.v0 + HALF[s.kind]! + 2.5, y1 = cell.v1 - HALF[n.kind]! - 2.5;
    if (x1 - x0 < 16 || y1 - y0 < 16) continue;
    // some blocks are not built on: a small park, a plaza, a car park, the cemetery
    const roll = h(1);
    const blockRing: Array<[number, number]> = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
    if ((kind === "suburb" || kind === "midtown") && roll < 0.04) { addArea("park", null, [blockRing]); continue; }
    if (kind === "suburb" && sp.i === 1 && sp.j === Math.max(0, riverRow - 1) && roll < 0.5) { addArea("cemetery", null, [blockRing]); continue; }
    if (kind === "downtown" && roll < 0.07) { addArea("pedestrian", null, [blockRing]); continue; }
    if ((kind === "downtown" || kind === "oldtown") && roll > 0.94) { addArea("parking", null, [blockRing]); continue; }
    // the block in rows of lots facing its two long sides (and the alley between them, when there is one)
    const along: "u" | "v" = x1 - x0 >= y1 - y0 ? "u" : "v";
    const rows: Array<{ lo: number; hi: number; face: Line; faceLo: boolean }> = [];
    const mid = along === "u" ? (y0 + y1) / 2 : (x0 + x1) / 2;
    const gap = cell.alley ? HALF.service! + 1.5 : 0.5;
    if (along === "u") {
      rows.push({ lo: y0, hi: mid - gap, face: s, faceLo: true }, { lo: mid + gap, hi: y1, face: n, faceLo: false });
    } else {
      rows.push({ lo: x0, hi: mid - gap, face: w, faceLo: true }, { lo: mid + gap, hi: x1, face: e, faceLo: false });
    }
    const [a0, a1] = along === "u" ? [x0, x1] : [y0, y1];
    rows.forEach((row, ri) => {
      const depth = row.hi - row.lo;
      if (depth < 8) return;
      const [fmin, fmax] = kind === "suburb" ? [17, 24] : kind === "midtown" ? [9, 22] : kind === "oldtown" ? [6.5, 12]
        : kind === "downtown" ? [18, 36] : [36, 75];
      let t = a0, k = 0;
      while (a1 - t > fmin * 0.8) {
        let f = fmin + h(100 + ri * 300 + k) * (fmax - fmin);
        if (a1 - t - f < fmin * 0.8) f = a1 - t;
        // a lot: [t, t+f] along the street, [lo, hi] deep; the building inside it
        const lot = { a: t, b: t + f };
        const pos = (lot.a + lot.b) / 2;
        const addr = addressOf(row.face, pos, ri === 0);
        const q = h(200 + ri * 300 + k);
        // depth from the street: d = 0 at the kerb side of the row
        const rect = (s0: number, s1: number, d0: number, d1: number): Array<[number, number]> => {
          // s along the street, d away from it
          const D0 = row.faceLo ? row.lo + d0 : row.hi - d1, D1 = row.faceLo ? row.lo + d1 : row.hi - d0;
          return along === "u" ? [[s0, D0], [s1, D0], [s1, D1], [s0, D1]] : [[D0, s0], [D1, s0], [D1, s1], [D0, s1]];
        };
        const ell = (s0: number, s1: number, d0: number, d1: number, ws: number, wd: number, right: boolean): Array<[number, number]> => {
          // an L: the main body plus a wing behind it on one side
          const pts: Array<[number, number]> = right
            ? [[s0, d0], [s1, d0], [s1, d1 + wd], [s1 - ws, d1 + wd], [s1 - ws, d1], [s0, d1]]
            : [[s0, d0], [s1, d0], [s1, d1], [s0 + ws, d1], [s0 + ws, d1 + wd], [s0, d1 + wd]];
          return pts.map(([sa, da]) => {
            const D = row.faceLo ? row.lo + da : row.hi - da;
            return (along === "u" ? [sa, D] : [D, sa]) as [number, number];
          });
        };
        const fix = (r: Array<[number, number]>): Array<[number, number]> => ccw(r);
        if (kind === "suburb") {
          const side = 2 + h(300 + k) * 1.5, front = 4.5 + h(400 + k) * 3.5;
          const bd = Math.min(depth - front - 4, 9 + q * 5);
          if (bd > 6 && f - 2 * side > 7) {
            const apt = h(500 + k) < 0.12;
            if (!apt && h(600 + k) < 0.35 && depth - front - bd > 8) {
              addLot(fix(ell(lot.a + side, lot.b - side, front, front + bd, (f - 2 * side) * 0.45, 4 + q * 3, h(700 + k) < 0.5)), "house", 1 + (q > 0.6 ? 1 : 0), sp.name, addr);
            } else {
              addLot(fix(rect(lot.a + side, lot.b - side, front, front + (apt ? Math.min(depth - front - 3, bd + 6) : bd))), apt ? "apartment" : "house",
                apt ? 2 + Math.floor(q * 2) : 1 + (q > 0.55 ? 1 : 0), sp.name, addr);
            }
          }
        } else if (kind === "midtown" || kind === "oldtown") {
          const side = kind === "oldtown" ? 0.4 : 0.6 + q * 1.2, front = kind === "oldtown" ? 0.5 + q : 1.5 + q * 3;
          const bd = Math.min(depth - front - 2, (kind === "oldtown" ? 10 : 12) + q * 10);
          const r2 = h(800 + k);
          const cat = (row.face.kind === "primary" || row.face.kind === "secondary") && r2 < 0.55
            ? (r2 < 0.3 ? "retail" : r2 < 0.45 ? "restaurant" : "office")
            : r2 < 0.42 ? "apartment" : r2 < 0.78 ? "house" : r2 < 0.88 ? "retail" : r2 < 0.95 ? "restaurant" : "office";
          if (bd > 6 && f - 2 * side > 4) {
            addLot(fix(rect(lot.a + side, lot.b - side, front, front + bd)), cat,
              cat === "house" ? 2 + Math.floor(q * 2) : cat === "apartment" ? 3 + Math.floor(q * 5) : 2 + Math.floor(q * 3), sp.name, addr);
          }
        } else if (kind === "downtown") {
          const dist = Math.hypot(pos - downtown.u, cell.v0 - downtown.v);
          const r2 = h(900 + k);
          let cat = r2 < 0.34 ? "office" : r2 < 0.5 ? "retail" : r2 < 0.64 ? "apartment" : r2 < 0.72 ? "hotel"
            : r2 < 0.83 ? "restaurant" : r2 < 0.89 ? "nightclub" : "complex";
          if (casinos < 2 && dist < 450 && f > 28 && r2 > 0.6) { cat = "casino"; casinos++; }
          const tall = Math.max(0, 1 - dist / 1000);
          addLot(fix(rect(lot.a + 0.8, lot.b - 0.8, 0.8, depth - 0.8)), cat, Math.round(4 + tall * 30 * (0.4 + q * 0.6)), sp.name, addr);
        } else {
          // industry and the docks: sheds in yards, now and then a yard of parked lorries
          const side = 4 + q * 6, front = 6 + q * 8;
          const bd = Math.min(depth - front - 5, 30 + q * 40);
          const r2 = h(1000 + k);
          if (bd > 12 && f - 2 * side > 14) {
            addLot(fix(rect(lot.a + side, lot.b - side, front, front + bd)), r2 < (kind === "docks" ? 0.75 : 0.55) ? "warehouse" : "factory",
              1 + Math.floor(q * 2), sp.name, addr);
            if (r2 > 0.8 && depth - front - bd > 14) {
              const pr = rect(lot.a + side, lot.b - side, front + bd + 3, depth - 3);
              if (lotOk(pr)) addArea("parking", null, [pr]);
            }
          }
        }
        t += f;
        k++;
      }
    });
  }
  // a long shed on each pier (on the pier, so not checked against the sea)
  for (const [c, v, name] of pierAt) {
    const ring: Array<[number, number]> = [[c + 18, v + 7], [c + 158, v + 7], [c + 158, v + 35], [c + 18, v + 35]];
    lotCount.n++;
    city.lots.push({ id: lotCount.n, category: "warehouse", street: null, number: null, levels: 1, district: name, forSale: true, ring: flat(ring) });
    city.plan.lots.push({ id: lotCount.n, ring });
  }
  // a casino is guaranteed downtown (the game's casino is a building like any other here)
  if (casinos === 0) {
    const big = city.lots.filter((l) => l.district === "Calder Centre").sort((a, b) => b.levels - a.levels)[0];
    if (big) big.category = "casino";
  }

  // ---- districts (one shape per superblock; the database joins those of a name) and points of interest
  let dId = 0;
  for (const sp of supers) {
    if (sp.kind === "sea") continue;
    const u1 = Math.min(sp.u1, coast0 + 400);
    city.districts.push({ id: ++dId, name: sp.name, kind: sp.kind, ring: flat(densify([[sp.u0, sp.v0], [u1, sp.v0], [u1, sp.v1], [sp.u0, sp.v1]], 60)) });
  }
  // where new players start: a midtown junction north of the river, near downtown
  const spawnPlan: [number, number] = [downtown.u - 600, downtown.v + 250];
  let spawn = spawnPlan, sd = Infinity;
  for (const r of city.plan.roads) for (const p of r.pts) { const d = Math.hypot(p[0] - spawnPlan[0], p[1] - spawnPlan[1]); if (d < sd) { sd = d; spawn = p; } }
  const [slon, slat] = deg(...spawn);
  city.pois.push({ id: 1, kind: "spawn", name: CITY_NAME, lon: slon, lat: slat });
  return city;
}

// A ring's points with extra ones every `step` metres along each edge (so a long edge bends with the warp).
function densify(r: Array<[number, number]>, step: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  for (let k = 0; k < r.length; k++) {
    const [u, v] = r[k]!, [u2, v2] = r[(k + 1) % r.length]!;
    const n = Math.max(1, Math.ceil(Math.hypot(u2 - u, v2 - v) / step));
    for (let s = 0; s < n; s++) out.push([u + ((u2 - u) * s) / n, v + ((v2 - v) * s) / n]);
  }
  return out;
}

// A ring turned counter-clockwise (in the plan, v up), so every footprint winds the same way.
function ccw(r: Array<[number, number]>): Array<[number, number]> {
  let a = 0;
  for (let k = 0; k < r.length; k++) { const [x, y] = r[k]!, [x2, y2] = r[(k + 1) % r.length]!; a += x * y2 - x2 * y; }
  return a >= 0 ? r : [...r].reverse();
}

// ---- SQL: the city as calls of city_import_batch(jsonb) (migration 106), a few thousand features each
export function toSql(c: City): string {
  const out: string[] = [];
  const q = (v: unknown): string => "$city$" + JSON.stringify(v) + "$city$";
  out.push(`-- ${c.name}: generated by tools/city/gen.ts (seed ${c.seed}, ${c.width} x ${c.height} m). Do not edit by hand.`);
  out.push(`SELECT city_import_begin(${q({ name: c.name, seed: c.seed, bounds: c.bounds, centre: c.centre, width: c.width, height: c.height })}::jsonb);`);
  const batch = <T>(key: string, list: T[], map: (x: T) => unknown, n: number): void => {
    for (let i = 0; i < list.length; i += n) out.push(`SELECT city_import_batch(${q({ [key]: list.slice(i, i + n).map(map) })}::jsonb);`);
  };
  batch("districts", c.districts, (d) => ({ i: d.id, n: d.name, k: d.kind, g: d.ring }), 200);
  batch("areas", c.areas, (a) => ({ i: a.id, k: a.kind, n: a.name, g: a.rings }), 500);
  batch("roads", c.roads, (r) => ({ i: r.id, k: r.kind, n: r.name, o: r.oneway, g: r.pts }), 1000);
  batch("lots", c.lots, (l) => ({ i: l.id, c: l.category, s: l.street, h: l.number, l: l.levels, d: l.district, f: l.forSale, g: l.ring }), 2000);
  batch("pois", c.pois, (p) => ({ i: p.id, k: p.kind, n: p.name, g: [p.lon, p.lat] }), 500);
  out.push(`SELECT city_import_end();`);
  return out.join("\n") + "\n";
}

export function summary(c: City): Record<string, unknown> {
  const cats: Record<string, number> = {};
  for (const l of c.lots) cats[l.category] = (cats[l.category] ?? 0) + 1;
  const kinds: Record<string, number> = {};
  for (const r of c.roads) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  const names = new Set(c.districts.map((d) => d.name));
  return { name: c.name, seed: c.seed, size_m: [c.width, c.height], bounds: c.bounds, roads: c.roads.length, roadKinds: kinds,
    areas: c.areas.length, lots: c.lots.length, categories: cats, districts: [...names] };
}

if (import.meta.main) {
  const args = Deno.args;
  const num = (flag: string, d: number): number => { const i = args.indexOf(flag); return i >= 0 ? Number(args[i + 1]) : d; };
  const c = generate({ seed: num("--seed", DEFAULTS.seed), width: num("--width", DEFAULTS.width), height: num("--height", DEFAULTS.height) });
  if (args.includes("--sql")) {
    const enc = new TextEncoder();
    Deno.stdout.writeSync(enc.encode(toSql(c)));
  } else {
    console.log(JSON.stringify(summary(c), null, 2));
  }
}
