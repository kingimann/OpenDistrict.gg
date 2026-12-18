// Unit tests of the shared simulation (client/src/sim): the same yard everywhere, collision, the headshot rule, hits
// with limb loss, the zombie step, waves' zombie types. deno task test.
import { buildYard, setScene, R, Z } from "../../client/src/sim/world.ts";
import { resolveIn, clearShotIn, shotReach, type Scene } from "../../client/src/sim/collide.ts";
import { applyHit, meleeHits, meleeSwing, shotPick } from "../../client/src/sim/combat.ts";
import { newZombie, stepZeds, type SimZed } from "../../client/src/sim/zeds.ts";
import { chooseZed, resolveHeadshot, HEADLESS_SECONDS } from "../../client/src/sim/zedTypes.ts";
import { groundDir, stepDistance } from "../../client/src/sim/player.ts";
import { wavesSetup, WEAPONS } from "../../client/src/sim/rules.ts";
import { NavField } from "../../client/src/sim/nav.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
const yard = (): { sc: Scene; spawn: [number, number] } => {
  setScene("yard"); const y = buildYard(12345); wavesSetup("yard", y.objs, y.spawn);
  return { sc: { solids: y.objs.filter((o) => o.solid && o.w > 0.01 && o.d > 0.01), stashes: y.stashes, builds: [] }, spawn: y.spawn };
};

Deno.test("the same seed builds the same yard (the page and the server agree on every wall)", () => {
  const a = yard(), b = yard();
  assert(JSON.stringify(a.sc.solids.map((o) => [o.x, o.y, o.w, o.d])) === JSON.stringify(b.sc.solids.map((o) => [o.x, o.y, o.w, o.d])), "same solids");
  assert(a.sc.solids.some((o) => o.kind === "kiosk"), "the supply truck is there");
});

Deno.test("collision: a body inside a box is pushed out to its edge; nothing passes through walls", () => {
  const { sc } = yard();
  const box = sc.solids.find((o) => !o.round && o.w > 1 && o.d > 1 && o.x > 2 && o.y > 2)!;
  const [x, y] = resolveIn(sc, box.x + 0.3, box.y + box.d / 2);
  assert(!(x > box.x && x < box.x + box.w && y > box.y && y < box.y + box.d), "out of the box");
  assert(Math.abs(x - (box.x - R)) < 1e-6 || Math.abs(y - (box.y - R)) < 1e-6 || Math.abs(y - (box.y + box.d + R)) < 1e-6 || Math.abs(x - (box.x + box.w + R)) < 1e-6, "at the edge, a radius off");
  const wall = sc.solids.find((o) => o.kind === "warehouse" && o.w > 3)!;
  assert(shotReach(sc, wall.x - 1, wall.y + wall.d / 2, 1, 0, 9) < 1.2, "a shot at a warehouse wall stops at it");
  assert(!clearShotIn(sc, wall.x - 1, wall.y + wall.d / 2, wall.x + wall.w + 1, wall.y + wall.d / 2), "no line of fire through it");
});

Deno.test("movement: a step covers the same ground in every direction; sprint and crouch change it", () => {
  const d = [[1, 0], [0, 1], [-1, 0], [0, -1], [0.7071, 0.7071]].map(([sx, sy]) => { const g = groundDir(sx!, sy!); const dist = stepDistance({ sprinting: false, prone: false, crouch: 0, speed: 1, boost: false }, g.m, 1); return [g.tx * dist, g.ty * dist]; });
  const ground = d.map(([x, y]) => Math.hypot(x!, y!));
  assert(Math.max(...ground) - Math.min(...ground) < 1e-3, `ground speeds ${ground.map((s) => s.toFixed(3))}`);
  const st = { sprinting: true, prone: false, crouch: 0, speed: 1, boost: false };
  assert(stepDistance(st, 1, 1) > stepDistance({ ...st, sprinting: false }, 1, 1) && stepDistance({ ...st, sprinting: false, crouch: 1 }, 1, 1) < stepDistance({ ...st, sprinting: false }, 1, 1), "sprint faster, crouch slower");
});

Deno.test("the headshot rule: once, a survival roll, never more health", () => {
  assert(resolveHeadshot(100, 0.5) === 0, "a roll above the chance kills");
  assert(resolveHeadshot(100, 0.1) === 25, "a lucky roll leaves a quarter");
  assert(resolveHeadshot(1, 0.01) === 0, "nearly dead stays dead");
  const z = newZombie({ ...Z }, 1, "walker", 5, 5, () => 0.5) as SimZed;
  const r1 = applyHit(z, 45, 0.5, 0.3, 0.2, [4, 5], "p1", 16, 0, () => 0.05)!;
  assert(r1.head && r1.survived && z.headless === HEADLESS_SECONDS && (z.missing! & 16), "the head comes off, it walks on headless");
  assert(applyHit(z, 45, 0.5, 0.3, 0.2, [4, 5], "p1", 16, 0, () => 0.05) === null, "a second head hit is ignored");
  const z2 = newZombie({ ...Z }, 2, "walker", 5, 5, () => 0.5) as SimZed;
  applyHit(z2, 10, 0.5, 0.3, 0.2, [4, 5], "p1", 4, 0, Math.random);
  assert((z2.missing! & 4) && z2.hp === z2.max! - 10, "a leg shot takes the leg and 10 health");
});

Deno.test("hit detection: the arc and reach of a swing; the first zombie along a shot", () => {
  const targets = [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 3, y: 0 }];
  const hits = meleeHits(targets, 0, 0, [1, 0], 1.2, 1.2, 0.28);
  assert(hits.length === 1 && hits[0] === targets[0], "only the one in front, within reach");
  const zs = [newZombie({ ...Z }, 1, "walker", 3, 0, () => 0.5), newZombie({ ...Z }, 2, "walker", 6, 0, () => 0.5), newZombie({ ...Z }, 3, "walker", -2, 0, () => 0.5)];
  const pick = shotPick(zs, 0, 0, [1, 0], 9, 0.42, 0.28, true, []);
  assert(pick.z?.id === 1, "the nearest in line");
});

Deno.test("melee clips: every held weapon but fists and knuckles swings; the axe shares the bat's clock", () => {
  const want: Record<string, string | null> = { fists: null, knuckles: null, bat: "batswing", pipe: "pipeswing", axe: "batswing" };
  for (const w of WEAPONS) assert(meleeSwing("punch", w.id) === want[w.id], `${w.id}: ${meleeSwing("punch", w.id)}`);
  assert(WEAPONS.every((w) => meleeSwing("kick", w.id) === null), "a kick is never a swing");
});

Deno.test("zombies: a walker chases the player and strikes; wave types open up by wave", () => {
  const { sc, spawn } = yard();
  const ZZ = { ...Z, see: 999, lose: 999 };
  const z = newZombie(ZZ, 1, "walker", spawn[0] + 3, spawn[1], () => 0.5);
  const me = { x: spawn[0], y: spawn[1] };
  const nav = new NavField(Z.r);
  let struck = 0;
  for (let i = 0; i < 300 && !struck; i++) {
    nav.update(sc, me.x, me.y, i / 30);
    stepZeds(sc, ZZ, [z], 1 / 30, { now: i / 30, rand: () => 0.5, waves: true, selfId: "", doors: [], target: () => ({ x: me.x, y: me.y, id: "p", alive: true }),
      strike: () => { struck++; }, hitBuild: () => {}, finish: () => {}, navDir: (_t, x, y) => nav.dir(x, y), reaches: (_t, x, y) => nav.reaches(x, y), onScreen: () => true, bodies: [me] });
  }
  assert(struck > 0, "it reached the player and struck");
  assert(chooseZed(0.01, 1) !== "brute" && chooseZed(0.01, 6) === "brute", "brutes from wave 6");
});
