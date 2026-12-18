// Unit tests of the authoritative match: movement held to real time, the fire-rate and reach checks, forged hits,
// zombies, kills and waves, reconnecting, and the tick's cost. deno task test (gameserver/deno.json).
import { Match, Player, type Sock } from "../src/match.ts";
import { GUN } from "../../client/src/sim/rules.ts";
import { WALK } from "../../client/src/sim/world.ts";
import { TICK_HZ, type Input } from "../../client/src/sim/protocol.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
class Clock { t = 100; now = (): number => this.t; }
class FakeSock implements Sock { out: Array<Record<string, unknown>> = []; closed = false; send(t: string): void { this.out.push(JSON.parse(t)); } close(): void { this.closed = true; } }
function setup(n = 1): { m: Match; c: Clock; ps: Player[]; socks: FakeSock[] } {
  const c = new Clock();
  const m = new Match({ mode: "waves", map: "yard", key: "public", api: null, now: c.now }, 1);
  const ps: Player[] = [], socks: FakeSock[] = [];
  for (let i = 0; i < n; i++) { const s = new FakeSock(), p = new Player(`p${i + 1}`, `P${i + 1}`, 0, "dev", 0); m.join(p, s); ps.push(p); socks.push(s); }
  return { m, c, ps, socks };
}
const run = (m: Match, c: Clock, s: number): void => { for (let i = 0; i < Math.round(s * TICK_HZ); i++) { c.t += 1 / TICK_HZ; m.step(); } };
let seq = 0;
const inp = (o: Partial<Input>): Input => ({ s: ++seq, dt: 1 / 30, mx: 0, my: 0, ...o });
const evs = (s: FakeSock, kind: string): unknown[][] => s.out.flatMap((m) => (m.ev as unknown[][] | undefined) ?? []).filter((e) => e[1] === kind);

Deno.test("movement follows inputs at walking speed, through the shared collision", () => {
  const { m, c, ps: [p] } = setup(); seq = 0;
  m.breakT = 999;
  const x0 = p!.x, y0 = p!.y;
  for (let i = 0; i < 30; i++) { c.t += 1 / 30; m.input(p!, { i: [inp({ mx: 1, my: 0 })] }); }   // one second to the right (screen)
  const d = Math.hypot(p!.x - x0, p!.y - y0);
  assert(d > WALK * 0.9 && d <= WALK * 1.001, `walked ${d.toFixed(3)} tiles in 1 s (walk ${WALK})`);
});

Deno.test("a speed hack (inputs faster than real time) is held to real time", () => {
  const { m, c, ps: [p] } = setup(); seq = 0;
  m.breakT = 999;
  c.t += 0.1;
  const x0 = p!.x, y0 = p!.y;
  // 3 seconds of inputs sent within a tenth of a second
  m.input(p!, { i: Array.from({ length: 90 }, () => inp({ mx: 1, my: 0, dt: 1 / 30 })) });
  const d = Math.hypot(p!.x - x0, p!.y - y0);
  assert(d <= WALK * 0.3 + 1e-6, `moved only what 0.3 s allows: ${d.toFixed(3)}`);
  assert(p!.rejected.speed > 0, "the excess was counted");
  // dt claims above the cap or a stick longer than 1 change nothing either
  c.t += 1; const x1 = p!.x, y1 = p!.y;
  m.input(p!, { i: [inp({ mx: 50, my: 0, dt: 5 })] });
  assert(Math.hypot(p!.x - x1, p!.y - y1) <= WALK * 0.1 + 1e-6, "one input moves at most 0.1 s at walking pace");
});

Deno.test("the fire rate is the server's: ten shots in one frame fire once", () => {
  const { m, c, ps: [p] } = setup(); seq = 0;
  run(m, c, 0.2);
  p!.gunOut = true; p!.mag = 12;
  c.t += 0.5;
  m.input(p!, { i: [inp({ a: Array.from({ length: 10 }, () => ({ k: "fire" as const, gx: 1, gy: 0 })) })] });
  assert(p!.mag === 11, `one round fired, mag ${p!.mag}`);
  assert(p!.rejected.fire >= 7, "the rest refused");
  // after the cooldown of player time (inputs covering it), the next shot goes
  for (let i = 0; i < 9; i++) { c.t += 1 / 30; m.input(p!, { i: [inp({})] }); }
  m.input(p!, { i: [inp({ a: [{ k: "fire", gx: 1, gy: 0 }] })] });
  assert((p!.mag as number) === 10, `second shot after ${GUN.cooldown}s: mag ${p!.mag}`);
});

Deno.test("hits are decided by the server: a forged hit on a zombie behind you does nothing; a real aimed shot hits", () => {
  const { m, c, ps: [p], socks: [s] } = setup(); seq = 0;
  m.breakT = 999;
  p!.gunOut = true; p!.mag = 12;
  const front = m.addZombie("walker", p!.x + 3, p!.y), back = m.addZombie("walker", p!.x - 3, p!.y);
  front.state = back.state = "stunned"; front.t = back.t = 99;
  run(m, c, 0.1);
  const hp0 = back.hp;
  c.t += 0.5;
  m.input(p!, { i: [inp({ a: [{ k: "fire", gx: 1, gy: 0, z: back.id, part: 16 }] })] });   // claims the zombie behind, in the head
  assert(back.hp === hp0 && !(back.missing! & 16), "the zombie behind is untouched");
  assert(front.hp < front.max!, "the shot went where it was aimed: the zombie in front");
  run(m, c, 0.1);
  assert(new Set(evs(s!, "hit").map((e) => e[0])).size === 1, "one hit marker event");
});

Deno.test("reach: a punch from too far, a revive from across the yard, a build far away are refused", () => {
  const { m, c, ps: [p, q] } = setup(2); seq = 0;
  m.breakT = 999;
  p!.gunOut = false; p!.primary = null; p!.second = null;
  const z = m.addZombie("walker", p!.x + 3, p!.y); z.state = "stunned"; z.t = 99;
  c.t += 1;
  m.input(p!, { i: [inp({ a: [{ k: "punch", gx: 1, gy: 0 }] })] });
  run(m, c, 0.5);
  assert(z.hp === z.max, "out of reach: no damage");
  q!.hp = 0; q!.downUntil = c.t + 25; q!.x = p!.x + 10;
  m.input(p!, { i: [inp({ a: [{ k: "revive", id: q!.id }] })] });
  run(m, c, 3);
  assert(q!.downUntil > 0, "not picked up from 10 tiles away");
  m.input(p!, { i: [inp({ a: [{ k: "build", kind: "wood", x: p!.x + 15, y: p!.y, rot: 0 }] })] });
  assert(m.builds.length === 0, "no barricade 15 tiles away");
});

Deno.test("zombies chase and hurt players; kills pay once; the wave clears and the next starts", () => {
  const { m, c, ps: [p], socks: [s] } = setup(); seq = 0;
  m.breakT = 0.01;
  run(m, c, 0.1);
  assert(m.wave === 1 && m.waveLeft === 6, `wave 1 of 6: ${m.wave} ${m.waveLeft}`);
  p!.hp = 1e6;
  run(m, c, 30);
  assert(m.zs.length > 0, "zombies came");
  assert(p!.hp < 1e6 || m.zs.some((z) => Math.hypot(z.x - p!.x, z.y - p!.y) < 6), "they came for the player");
  // finish every zombie as the player
  p!.hp = 1e6;
  for (let k = 0; k < 40 && (m.waveLeft > 0 || m.spawnQ > 0); k++) {
    for (const z of m.zs) if (z.state !== "dead") { z.x = p!.x + 0.8; z.y = p!.y; z.state = "stunned"; z.t = 9; p!.punchT = -9; p!.kickT = -9; p!.rootUntil = 0; p!.gunOut = false;
      for (let i = 0; i < 12 && (z.state as string) !== "dead"; i++) { c.t += 1; m.input(p!, { ea: Math.max(0, ...s!.out.flatMap((x) => ((x.ev as unknown[][] | undefined) ?? []).map((e) => e[0] as number))), i: [inp({ a: [{ k: "kick", gx: 1, gy: 0 }] })] }); run(m, c, 0.5); z.x = p!.x + 0.8; z.y = p!.y; } }
    p!.hp = 1e6; run(m, c, 1);
    const seen = evs(s!, "kill").concat(evs(s!, "hurt"), evs(s!, "hit")).map((e) => e[0] as number);   // (as a page does: say what arrived)
    m.input(p!, { ea: Math.max(0, ...s!.out.flatMap((x) => ((x.ev as unknown[][] | undefined) ?? []).map((e) => e[0] as number))), i: [] }); void seen;
  }
  const kills = [...new Map(evs(s!, "kill").map((e) => [e[0], e])).values()];
  assert(kills.length === 6 && p!.kills === 6, `six kills paid once each: ${kills.length} events, ${p!.kills} kills`);
  assert(new Set(kills.map((k) => (k[2] as { z: number }).z)).size === 6, "each zombie once");
  run(m, c, 1);
  assert(m.breakT > 0, "wave cleared: the break");
  run(m, c, 46);
  assert((m.wave as number) === 2, `wave 2 began: ${m.wave}`);
});

Deno.test("snapshots are deltas from what the player acknowledged; events are resent until acknowledged", () => {
  const { m, c, ps: [p], socks: [s] } = setup(); seq = 0;
  m.breakT = 999;
  for (let i = 0; i < 6; i++) { const z = m.addZombie("walker", 5 + i, 5); z.state = "dead"; z.t = 0; }
  run(m, c, 0.2);
  const first = s!.out.filter((x) => x.t === "s").at(-1)!;
  assert((first.z as unknown[]).length === 6 && first.base === 0, "full until acknowledged");
  m.input(p!, { ack: first.n as number, i: [] });
  run(m, c, 0.2);
  const next = s!.out.filter((x) => x.t === "s").at(-1)!;
  assert(next.base === first.n && (next.z as unknown[]).length === 0, `then only what changed (${(next.z as unknown[]).length} rows)`);
  m.event(p!, "msg", { text: "hello" });
  run(m, c, 0.2);
  const withEv = s!.out.filter((x) => x.t === "s" && (x.ev as unknown[][] | undefined)?.some((e) => e[1] === "msg"));
  assert(withEv.length >= 2, "resent while unacknowledged");
  const id = (withEv[0]!.ev as unknown[][]).find((e) => e[1] === "msg")![0] as number;
  m.input(p!, { ea: id, i: [] }); s!.out.length = 0;
  run(m, c, 0.3);
  assert(!s!.out.some((x) => (x.ev as unknown[][] | undefined)?.some((e) => e[1] === "msg")), "not after the acknowledgement");
});

Deno.test("a dropped player comes back to the same state", () => {
  const { m, c, ps: [p] } = setup(2); seq = 0;
  m.breakT = 999;
  p!.hp = 57; p!.kills = 3; const x = p!.x;
  m.leave(p!, false);
  run(m, c, 5);
  const s2 = new FakeSock();
  m.join(new Player("p1", "P1", 0, "dev", 0), s2);
  const w = s2.out.find((o) => o.t === "welcome") as { you: { hp: number; kills: number; x: number } };
  assert(w.you.hp === 57 && w.you.kills === 3 && Math.abs(w.you.x - x) < 0.01, "same health, kills and place");
  assert(m.players.size === 2, "still two players");
});

Deno.test("tick cost: 4 players and 30 zombies", () => {
  const { m, c, ps } = setup(4); seq = 0;
  m.breakT = 999;
  for (let i = 0; i < 30; i++) m.addZombie(i % 5 === 0 ? "runner" : "walker", 4 + (i % 10) * 3.6, 4 + Math.floor(i / 10) * 12);
  for (const p of ps) { p.hp = 1e9; }
  const t0 = performance.now(); let frames = 0;
  for (let i = 0; i < 600; i++) {
    c.t += 1 / TICK_HZ;
    for (const p of ps) m.input(p, { i: [inp({ mx: Math.sin(i / 20), my: Math.cos(i / 25), dt: 1 / TICK_HZ })] });
    m.step(); frames++;
  }
  const ms = (performance.now() - t0) / frames, st = m.stats() as { tickMs: { p50: number; p95: number; max: number } };
  console.log(`  tick with 4 players, ${m.zs.filter((z) => z.state !== "dead").length} zombies: ${ms.toFixed(3)} ms average (inputs included), step p50 ${st.tickMs.p50} p95 ${st.tickMs.p95} max ${st.tickMs.max} ms`);
  assert(st.tickMs.p95 < 5, `p95 under 5 ms (${st.tickMs.p95})`);
});
