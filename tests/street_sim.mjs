// Ten minutes of street life on real streets (tests/fixtures/street_toronto.json: Kensington Market, Toronto, from
// OpenStreetMap), watched every second, counting what should never happen:
//   U-turns      someone turning right back anywhere but at a dead end
//   off-street   a step more than a pavement's width from any street
//   in-building  someone standing inside a building's outline
//   wrong-side   a car on a two-way street on the wrong side of the middle (Toronto drives on the right)
//   against      a car going against a one-way street
//   jumps        a move between two seconds faster than they could go
//   tailgating   a car less than 4 m behind another in its lane (going the same way), away from junctions
// `node tests/street_sim.mjs` prints the counts and fails unless all are 0; `--minutes 3` for a shorter run.
import { readFileSync } from "node:fs";
import { Street } from "../client/dist/street.js";

const fx = JSON.parse(readFileSync(new URL("./fixtures/street_toronto.json", import.meta.url)));
const minutes = Number(process.argv[process.argv.indexOf("--minutes") + 1]) || 10;
const X = (lon) => (lon + 180) / 360;
const Y = (lat) => { const s = Math.sin((lat * Math.PI) / 180); return 0.5 - Math.log((1 + s) / (1 - s)) / (4 * Math.PI); };
const lat0 = 43.656, mpu = 40075016.686 * Math.cos((lat0 * Math.PI) / 180);
const lines = fx.lines.map((l) => ({ k: l.k, o: l.o, pts: Float64Array.from(l.pts.flatMap(([lo, la]) => [X(lo), Y(la)])) }));
const buildings = fx.buildings.map((b) => b.map(([lo, la]) => [X(lo), Y(la)]));

// lookups: road segments and buildings by 25 m cell
const CELL = 25 / mpu;
const grid = new Map();
const put = (x, y, v) => { const k = `${Math.floor(x / CELL)}/${Math.floor(y / CELL)}`; let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(v); };
lines.forEach((l, li) => {
  for (let i = 0; i + 3 < l.pts.length; i += 2) {
    const n = Math.ceil(Math.hypot(l.pts[i + 2] - l.pts[i], l.pts[i + 3] - l.pts[i + 1]) / CELL) + 1;
    for (let s = 0; s <= n; s++) put(l.pts[i] + ((l.pts[i + 2] - l.pts[i]) * s) / n, l.pts[i + 1] + ((l.pts[i + 3] - l.pts[i + 1]) * s) / n, ["r", li, i / 2]);
  }
});
buildings.forEach((b, bi) => {
  const xs = b.map((p) => p[0]), ys = b.map((p) => p[1]);
  for (let x = Math.min(...xs); x <= Math.max(...xs) + CELL; x += CELL) for (let y = Math.min(...ys); y <= Math.max(...ys) + CELL; y += CELL) put(x, y, ["b", bi]);
});
const near = (x, y) => {
  const out = [], cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) for (const v of grid.get(`${cx + dx}/${cy + dy}`) ?? []) out.push(v);
  return out;
};
// the nearest street segment: [metres, line, segment, signed side (+ right of the way the line's points go)]
const nearestRoad = (x, y, driving) => {
  let best = [Infinity, -1, -1, 0];
  for (const v of near(x, y)) {
    if (v[0] !== "r") continue;
    const l = lines[v[1]];
    if (driving && /^(footway|path|pedestrian|steps|cycleway|construction)$/.test(l.k)) continue;
    const i = v[2] * 2, ax = l.pts[i], ay = l.pts[i + 1], bx = l.pts[i + 2], by = l.pts[i + 3];
    const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy || 1e-30;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
    const d = Math.hypot(x - ax - dx * t, y - ay - dy * t) * mpu;
    if (d < best[0]) best = [d, v[1], v[2], Math.sign((x - ax) * -dy + (y - ay) * dx)];
  }
  return best;
};
const inside = (x, y, poly) => {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};
const inBuilding = (x, y) => near(x, y).some((v) => v[0] === "b" && inside(x, y, buildings[v[1]]));
// dead ends: road points only one street touches, at its end (for cars, counting only streets cars may use)
const CAR = /^(motorway|motorway_link|trunk|trunk_link|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|road)$/;
const ptKey = (l, i) => `${l.pts[i].toFixed(9)},${l.pts[i + 1].toFixed(9)}`;
const deadEndsFor = (use) => {
  const ends = new Map(), touches = new Map();
  for (const l of lines.filter((l) => use(l.k))) {
    for (const i of [0, l.pts.length - 2]) ends.set(ptKey(l, i), (ends.get(ptKey(l, i)) ?? 0) + 1);
    for (let i = 0; i < l.pts.length; i += 2) touches.set(ptKey(l, i), (touches.get(ptKey(l, i)) ?? 0) + 1);
  }
  return { list: [...ends].filter(([k, n]) => n === 1 && touches.get(k) === 1).map(([k]) => k.split(",").map(Number)), touches };
};
const onFoot = deadEndsFor((k) => !/^(motorway|trunk|motorway_link|trunk_link|construction)$/.test(k)), byCar = deadEndsFor((k) => CAR.test(k));
const touches = onFoot.touches;
const junctions = [...touches].filter(([, n]) => n > 1).map(([k]) => k.split(",").map(Number));
const nearJunction = (x, y) => junctions.some(([a, b]) => Math.hypot(a - x, b - y) * mpu < 9);
const nearDeadEnd = (x, y, driving) => (driving ? byCar : onFoot).list.some(([a, b]) => Math.hypot(a - x, b - y) * mpu < 15);

const s = new Street();
s.setRoads(lines);
if (s.setBuildings) s.setBuildings(buildings.map((b) => ({ rings: [Float64Array.from(b.flat())], minX: Math.min(...b.map((p) => p[0])), maxX: Math.max(...b.map((p) => p[0])),
  minY: Math.min(...b.map((p) => p[1])), maxY: Math.max(...b.map((p) => p[1])) })));
const n17 = 2 ** 17, t16 = fx.tiles;
const box = [t16[0] / 65536, t16[1] / 65536, (t16[0] + 2) / 65536, (t16[1] + 2) / 65536];
const pad = 60 / mpu;   // count only people well inside the area (the streets beyond are not in the fixture)
const watched = [box[0] + pad, box[1] + pad, box[2] - pad, box[3] - pad];
const info = () => ({ buildings: 40, busy: 12, condition: 70, area: "commercial" });
const t0 = Date.UTC(2026, 5, 10, 17, 0);   // 1 pm in Toronto
const count = { people: 0, cars: 0, uturns: 0, offStreet: 0, inBuilding: 0, wrongSide: 0, against: 0, jumps: 0, tailgating: 0 };
const last = new Map();
const debug = {};
const seen = new Set();
const examples = {};
const note = (k, p) => { count[k]++; (examples[k] ??= []).length < 3 && examples[k].push(`${p.id} ${p.kind} at ${(p.y).toFixed(7)},${(p.x).toFixed(7)}`); };
for (let sec = 0; sec < minutes * 60; sec++) {
  const now = t0 + sec * 1000;
  const people = s.people(box, now, 5000, info);
  const ids = new Set();
  for (const p of people) {
    ids.add(p.id);
    if (p.alpha < 0.99 || p.x < watched[0] || p.x > watched[2] || p.y < watched[1] || p.y > watched[3]) { last.delete(p.id); continue; }
    const driving = p.kind === "car" || p.kind === "traffic";
    if (!seen.has(p.id)) { seen.add(p.id); count[driving ? "cars" : "people"]++; }
    const [d, li, seg, side] = nearestRoad(p.x, p.y, driving);
    if (d > (driving ? 4 : 11)) note("offStreet", p);
    if (!driving && inBuilding(p.x, p.y)) {
      note("inBuilding", p);
      if (process.env.STREET_SIM_DEBUG) { const k = lines[li]?.k ?? "?"; (debug["in a building, by " + k] ??= []).push(+d.toFixed(1)); }
    }
    if (driving && li >= 0 && !nearJunction(p.x, p.y)) {   // crossing a junction, the nearest street may be the other one
      const l = lines[li], i = seg * 2;
      const along = Math.cos(p.heading - Math.atan2(l.pts[i + 3] - l.pts[i + 1], l.pts[i + 2] - l.pts[i]));
      if (l.o !== 0 && Math.sign(along) !== l.o && Math.abs(along) > 0.7) {
        note("against", p);
        if (process.env.STREET_SIM_DEBUG) (debug["against " + l.k] ??= []).push(+d.toFixed(1));
      }
      // on a two-way street: right of the way they go
      if (l.o === 0 && d > 0.6 && Math.abs(along) > 0.7 && side * Math.sign(along) < 0) note("wrongSide", p);
    }
    const before = last.get(p.id);
    if (before) {
      const moved = Math.hypot(p.x - before.x, p.y - before.y) * mpu;
      if (moved > (driving ? 16 : 4.5)) {
        note("jumps", p);
        if (process.env.STREET_SIM_DEBUG) (debug["jump " + p.kind + " " + (lines[li]?.k ?? "?")] ??= []).push(+moved.toFixed(1));
      }
      if (p.mood !== "drunk" && Math.cos(p.heading - before.heading) < -0.9 && moved > 0.3 && !nearDeadEnd(p.x, p.y, driving)) note("uturns", p);
    }
    last.set(p.id, { x: p.x, y: p.y, heading: p.heading });
  }
  for (const k of last.keys()) if (!ids.has(k)) last.delete(k);
  const cars = people.filter((p) => (p.kind === "car" || p.kind === "traffic") && p.alpha >= 0.99 && p.x > watched[0] && p.x < watched[2] && p.y > watched[1] && p.y < watched[3]);
  for (const a of cars) {
    if (nearJunction(a.x, a.y)) continue;
    for (const b of cars) {
      if (a === b || Math.cos(a.heading - b.heading) < 0.9) continue;
      const dx = (b.x - a.x) * mpu, dy = (b.y - a.y) * mpu, ahead = dx * Math.cos(a.heading) + dy * Math.sin(a.heading);
      if (ahead > 0 && ahead < 4 && Math.abs(-dx * Math.sin(a.heading) + dy * Math.cos(a.heading)) < 1.5) note("tailgating", a);
    }
  }
}
console.log(`  ${minutes} minutes, ${count.people} people and ${count.cars} cars watched`);
let bad = 0;
for (const k of ["uturns", "offStreet", "inBuilding", "wrongSide", "against", "jumps", "tailgating"]) {
  bad += count[k];
  console.log(`  ${count[k] === 0 ? "pass" : "FAIL"}  ${k}: ${count[k]}${examples[k] ? "  e.g. " + examples[k].join("; ") : ""}`);
}
if (process.env.STREET_SIM_DEBUG) for (const [k, v] of Object.entries(debug)) { v.sort((a, b) => a - b); console.log(`  ${k}: ${v.length}, metres ${v[0]}-${v[v.length - 1]}, median ${v[v.length >> 1]}`); }
if (bad) process.exit(1);
