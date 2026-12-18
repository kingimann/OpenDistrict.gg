// Tests of the city generator (tools/city/gen.ts): `deno test tools/city/gen_test.ts`.
// * the same seed gives the same city, to the byte; another seed gives another city;
// * the roads are one network: every road shares a junction with the rest (a walk can reach any street from any other);
// * no two buildings overlap, and no building stands on a road;
// * the city is as big as the area players use now (see docs/CITY.md: at least 30 km2 of land and 20,000 lots).
import { generate, toSql } from "./gen.ts";

function assert(c: boolean, what: string): void {
  if (!c) throw new Error(what);
}
async function digest(s: string): Promise<string> {
  const h = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

const city = generate();

Deno.test("the same seed gives the same city", async () => {
  const a = await digest(toSql(city)), b = await digest(toSql(generate()));
  assert(a === b, "two runs differ");
  const c = await digest(toSql(generate({ seed: 2 })));
  assert(a !== c, "seed 2 gave the same city");
});

Deno.test("every road is joined to the network", () => {
  const parent = new Map<string, string>();
  const find = (k: string): string => { let r = k; while (parent.get(r) !== r) r = parent.get(r)!; parent.set(k, r); return r; };
  const key = (p: [number, number]): string => `${p[0].toFixed(6)},${p[1].toFixed(6)}`;
  const node = (k: string): void => { if (!parent.has(k)) parent.set(k, k); };
  for (const r of city.plan.roads) {
    const ks = r.pts.map(key);
    ks.forEach(node);
    for (let i = 1; i < ks.length; i++) parent.set(find(ks[i]!), find(ks[0]!));
  }
  const roots = new Set(city.plan.roads.map((r) => find(key(r.pts[0]!))));
  assert(roots.size === 1, `${roots.size} separate road networks`);
  // and a junction is a vertex of both roads: count roads that touch another at a shared vertex
  const seen = new Map<string, number>();
  for (const r of city.plan.roads) for (const p of new Set(r.pts.map(key))) seen.set(p, (seen.get(p) ?? 0) + 1);
  const alone = city.plan.roads.filter((r) => !r.pts.some((p) => (seen.get(key(p)) ?? 0) > 1));
  assert(alone.length === 0, `${alone.length} roads share no junction`);
});

Deno.test("no two buildings overlap and none stands on a road", () => {
  type Box = { id: number; x0: number; y0: number; x1: number; y1: number };
  const boxes: Box[] = city.plan.lots.map((l) => ({ id: l.id, x0: Math.min(...l.ring.map((p) => p[0])), y0: Math.min(...l.ring.map((p) => p[1])),
    x1: Math.max(...l.ring.map((p) => p[0])), y1: Math.max(...l.ring.map((p) => p[1])) }));
  // footprints are rectangles or Ls inside their lot's rectangle; lots of a block never overlap, so boxes must not either
  // (an L's box is its lot's part it fills, so a box test is exact for this generator's shapes)
  const cell = 100, grid = new Map<string, Box[]>();
  for (const b of boxes) for (let i = Math.floor(b.x0 / cell); i <= Math.floor(b.x1 / cell); i++) for (let j = Math.floor(b.y0 / cell); j <= Math.floor(b.y1 / cell); j++) {
    const k = `${i},${j}`; (grid.get(k) ?? grid.set(k, []).get(k)!).push(b);
  }
  let overlaps = 0;
  for (const list of grid.values()) for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
    const p = list[a]!, q = list[b]!;
    if (Math.min(p.x1, q.x1) - Math.max(p.x0, q.x0) > 0.01 && Math.min(p.y1, q.y1) - Math.max(p.y0, q.y0) > 0.01) overlaps++;
  }
  assert(overlaps === 0, `${overlaps} overlapping buildings`);
  // roads: every plan segment is along u or v; a building box must not be crossed by one
  let onRoad = 0;
  for (const r of city.plan.roads) for (let i = 1; i < r.pts.length; i++) {
    const [a, b] = [r.pts[i - 1]!, r.pts[i]!];
    const x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]);
    for (let ci = Math.floor(x0 / cell); ci <= Math.floor(x1 / cell); ci++) for (let cj = Math.floor(y0 / cell); cj <= Math.floor(y1 / cell); cj++) {
      for (const q of grid.get(`${ci},${cj}`) ?? []) if (x0 < q.x1 && x1 > q.x0 && y0 < q.y1 && y1 > q.y0) onRoad++;
    }
  }
  assert(onRoad === 0, `${onRoad} building and road crossings`);
});

Deno.test("the city is big enough", () => {
  const km2 = (city.width * city.height) / 1e6;
  assert(km2 >= 45, `only ${km2} km2 in all`);
  assert(city.lots.length >= 20000, `only ${city.lots.length} lots`);
  const cats = new Set(city.lots.map((l) => l.category));
  for (const c of ["house", "apartment", "retail", "restaurant", "office", "hotel", "nightclub", "complex", "casino", "warehouse", "factory"]) {
    assert(cats.has(c), `no ${c}`);
  }
  assert(city.lots.every((l) => l.street === null || /^[A-Z][a-z]+ [A-Z][a-z]+$/.test(l.street)), "a street name is not two words");
  const addr = new Set(city.lots.filter((l) => l.street).map((l) => `${l.number} ${l.street}`));
  assert(addr.size === city.lots.filter((l) => l.street).length, "two lots share an address");
});
