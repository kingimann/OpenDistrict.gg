// Street life without a browser (client/dist/street.js): cars keep to the way one-way roads go, people may walk either
// way, and the same tile at the same time gives the same people.
import { Street } from "../client/dist/street.js";
let fail = 0;
const ok = (got, want, what) => { const pass = JSON.stringify(got) === JSON.stringify(want); if (!pass) fail++; console.log(`  ${pass ? "pass" : "FAIL"}  ${what}${pass ? "" : `: got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`); };
// world units at zoom 17 around Toronto; a straight east-west street, one-way eastwards, made of many points
const n = 2 ** 17, tx = 36632, ty = 47836;
const x0 = tx / n, y = (ty + 0.5) / n, step = 0.1 / n;
const pts = new Float64Array(40);
for (let i = 0; i < 20; i++) { pts[i * 2] = x0 + i * step; pts[i * 2 + 1] = y; }
const lines = [{ k: "residential", o: 1, pts }];
const info = () => ({ buildings: 30, busy: 10, condition: 80, area: "commercial" });
const noon = Date.UTC(2026, 5, 10, 16, 30);   // 12:30 in Toronto by longitude
let cars = 0, wrong = 0, walkersBack = 0;
for (let k = 0; k < 40; k++) {
  const s = new Street(); s.setRoads(lines);
  for (const p of s.people([x0, y - step, x0 + 20 * step, y + step], noon + k * 30000 + 5000, 500, info)) {
    if (p.kind === "traffic" || p.kind === "car") { cars++; if (Math.cos(p.heading) < 0.9) wrong++; }
    if (p.kind === "walker" && Math.cos(p.heading) < -0.9) walkersBack++;
  }
}
console.log(`  (${cars} cars seen)`);
ok(cars > 0, true, "cars drive on the street");
ok(wrong, 0, "every car goes the way the one-way street goes");
ok(walkersBack > 0, true, "people on foot walk it both ways");
lines[0] = { k: "residential", o: -1, pts };
let back = 0, fwd = 0;
for (let k = 0; k < 40; k++) {
  const s = new Street(); s.setRoads(lines);
  for (const p of s.people([x0, y - step, x0 + 20 * step, y + step], noon + k * 30000 + 5000, 500, info)) {
    if (p.kind === "traffic") { if (Math.cos(p.heading) < -0.9) back++; else fwd++; }
  }
}
ok([back > 0, fwd], [true, 0], "a street one-way against its points: cars all go the other way");
const a = new Street(), b = new Street(); a.setRoads(lines); b.setRoads(lines);
const pa = a.people([x0, y - step, x0 + 20 * step, y + step], noon, 500, info).map((p) => [p.id, p.x.toFixed(12)]);
const pb = b.people([x0, y - step, x0 + 20 * step, y + step], noon, 500, info).map((p) => [p.id, p.x.toFixed(12)]);
ok(pa, pb, "the same tile and time give the same people in the same places");
if (fail) process.exit(1);
