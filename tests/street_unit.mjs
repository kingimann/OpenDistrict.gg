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
// people last longer, and someone you deal with does not disappear
{
  const s = new Street(); s.setRoads([{ k: "residential", o: 0, pts }]);
  const box = [x0, y - step, x0 + 20 * step, y + step];
  const first = s.people(box, noon, 500, info).filter((p) => p.kind === "walker" && !/\/L\d$/.test(p.id));
  const keep = first[0];
  s.pin(keep.id, noon + 400000);
  const later = s.people(box, noon + 300000, 500, info);   // 5 minutes on: past 3 minutes of life and a window
  const again = later.find((p) => p.id === keep.id);
  ok([!!again, again?.alpha], [true, 1], "someone pinned (talking, robbing, following) is still there 5 minutes on, fully drawn");
  ok(later.some((p) => p.id === first[1]?.id), false, "and the others of their time have gone");
  // someone held (their panel open) stands still, then walks on from where they stopped
  const t0 = noon + 10000;
  const who = s.people(box, t0, 500, info).find((p) => p.kind === "walker");
  s.hold(who.id, t0);
  const held = s.people(box, t0 + 200000, 500, info).find((p) => p.id === who.id);
  ok([!!held, held && Math.abs(held.x - who.x) < 1e-12, held && Math.abs(held.y - who.y) < 1e-12], [true, true, true], "someone you are talking to stands still for as long as it takes");
  s.release(who.id, t0 + 200000);
  const after = s.people(box, t0 + 203000, 500, info).find((p) => p.id === who.id);
  const metres = after ? Math.hypot(after.x - who.x, after.y - who.y) * 40075016.686 * Math.cos(43.65 * Math.PI / 180) : -1;
  ok([!!after, metres > 1 && metres < 10], [true, true], `then walks on from there, no jump (${metres.toFixed(1)} m in 3 s)`);
  const born = Math.floor(noon / 30000);
  const mid = s.people(box, noon + 150000, 500, info);
  ok(mid.some((p) => p.id.split("/")[2] === String(born)), true, "a passer-by is still out after 2.5 minutes (they last 3)");
}
// a grid of streets (5 x 5, crossing at shared points) over a 3 x 3 block of tiles: people walk to places along it
{
  const g = 1 / n / 4, gx = (tx - 1) / n, gy = (ty - 1) / n, N = 13;
  const grid = [];
  for (let i = 0; i < N; i++) {
    const h = new Float64Array(N * 2), v = new Float64Array(N * 2);
    for (let j = 0; j < N; j++) { h[j * 2] = gx + j * g; h[j * 2 + 1] = gy + i * g; v[j * 2] = gx + i * g; v[j * 2 + 1] = gy + j * g; }
    grid.push({ k: "residential", o: 0, pts: h }, { k: "residential", o: 0, pts: v });
  }
  const mpu = 40075016.686 * Math.cos(43.65 * Math.PI / 180);
  const box = [tx / n, ty / n, (tx + 1) / n, (ty + 1) / n];
  const s = new Street(); s.setRoads(grid);
  const onGraph = (p) => {   // metres from the nearest street of the grid
    const fx = (p.x - gx) / g, fy = (p.y - gy) / g;
    return Math.min(Math.abs(fx - Math.round(fx)), Math.abs(fy - Math.round(fy))) * g * mpu;
  };
  const atNode = (p) => Math.hypot((p.x - gx) / g - Math.round((p.x - gx) / g), (p.y - gy) / g - Math.round((p.y - gy) / g)) * g * mpu;
  const t0 = noon + 27000;
  // everyone out with at least 2.5 minutes to go (born in the last window or this one), and the locals
  const watch = s.people(box, t0, 500, info).filter((p) => p.kind === "walker" && p.mood !== "drunk" && p.born >= Math.floor(t0 / 30000) - 1 && p.alpha === 1);
  let off = 0, uturns = 0, jumps = 0, kept = 0;
  const last = new Map(watch.map((p) => [p.id, p]));
  for (let t = 1; t <= 120; t++) {
    const now = s.people(box, t0 + t * 1000, 500, info);
    for (const [id, before] of last) {
      const p = now.find((q) => q.id === id);
      if (!p) continue;
      if (t === 120) kept++;
      if (onGraph(p) > 6) off++;   // they keep to the pavement, 3-5.5 m off the middle
      if (Math.hypot(p.x - before.x, p.y - before.y) * mpu > 6) jumps++;
      // turning right back only where streets meet (a dead end or a junction), never in the middle of a block
      if (Math.cos(p.heading - before.heading) < -0.9 && atNode(p) > 8 && atNode(before) > 8) uturns++;
      last.set(id, p);
    }
  }
  ok(watch.length > 2, true, `people to watch on the grid (${watch.length})`);
  ok(kept, watch.length, "everyone watched keeps the same id in view for 2 minutes");
  ok(off, 0, "every step is on a street");
  ok(jumps, 0, "nobody jumps");
  ok(uturns, 0, "nobody turns back in the middle of a block");
  // gang turf: members in the gang's colour hang around there
  const s2 = new Street(); s2.setRoads(grid);
  s2.addTurf([{ id: "a:0", name: "The Salt Herons", colour: "#3fc1c9", turf: [[Math.floor(tx / 8), Math.floor(ty / 8)]] }]);
  let gang = 0, colour = true;
  for (let k = 0; k < 20; k++) for (const p of s2.people(box, noon + k * 30000, 500, info)) if (p.kind === "gang") { gang++; colour &&= p.look.top === "#3fc1c9" && p.gang?.name === "The Salt Herons"; }
  ok([gang > 0, colour], [true, true], `gang members on their turf, in their colour (${gang} seen)`);
  // a police report: the caller has a phone over them and officers arrive at the place when due
  const s3 = new Street(); s3.setRoads(grid);
  const caller = s3.people(box, noon, 500, info).find((p) => p.kind === "walker");
  const at = { x: gx + 6 * g, y: gy + 6 * g };
  s3.setReport({ id: 7, x: at.x, y: at.y, ped: caller.id, from: noon, due: noon + 25000 });
  const early = s3.people(box.map((v, i) => v + (i < 2 ? -1 : 1) / n), noon + 2000, 500, info);
  ok(early.find((p) => p.id === caller.id)?.calling, true, "the caller shows a phone");
  // the server's officers (033): drawn along the route it gave, by its times
  s3.setUnits([{ id: 1, kind: "car", name: "Officer Quill", state: "responding", pts: [gx, gy + 6 * g, at.x, at.y], depart: noon, arrive: noon + 25000 }]);
  const unit = (t) => s3.people(box.map((v, i) => v + (i < 2 ? -1 : 1) / n), t, 500, info).find((p) => p.id === "unit:1");
  const far0 = Math.hypot(unit(noon + 1000).x - at.x, unit(noon + 1000).y - at.y) * mpu, far1 = Math.hypot(unit(noon + 26000).x - at.x, unit(noon + 26000).y - at.y) * mpu;
  ok([unit(noon + 26000).kind, far0 > 100, far1 < 1], ["car", true, true], `police come along the server's route to the reported place (${far0.toFixed(0)} m away, then ${far1.toFixed(1)} m)`);
  s3.setUnits([]);
  ok(unit(noon + 30000), undefined, "and are gone when the server says so");
}
if (fail) process.exit(1);
