// Unit tests of a raid on the game server (mode "raid"; 103_raid_authority.sql): a search is timed where the raider
// stands and only then unlocks the stash; walking away locks it again; a stash out of reach, a body that never fell and
// a search that walks off are refused; getting out takes EXTRACT_S in the raid's own way out; the clock ends it as a
// death; blows between raiders are decided here (reach, arc, cooldown, parties, lag compensation) and a knockout by a
// raider is the only death settled. The API is a stand-in that records what the server settles.
import { Match, Player, RAID, type Sock } from "../src/match.ts";
import type { Api, SettleAct } from "../src/api.ts";
import { REACH, EXTRACT_S, PUNCH } from "../../client/src/sim/world.ts";
import { SEARCH_S } from "../../client/src/sim/rules.ts";
import { JAB_IMPACT, meleeSwing, SWING_IMPACT } from "../../client/src/sim/combat.ts";
import { stashBox } from "../../client/src/sim/collide.ts";
import { TICK_HZ, type Input } from "../../client/src/sim/protocol.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
class Clock { t = 100; now = (): number => this.t; }
class FakeSock implements Sock { out: Array<Record<string, unknown>> = []; send(t: string): void { this.out.push(JSON.parse(t)); } close(): void { /* */ } }
/** The game API as the game server sees it: every settlement recorded, answered as the database would. */
class FakeApi {
  configured = true;
  calls: Array<{ token: string; act: SettleAct; body: Record<string, unknown> }> = [];
  kind = "yard"; seed = 0; leftS = 360;
  call<T>(_m: string, path: string): Promise<T> {
    if (path === "/api/inv/me") return Promise.resolve({ cash: 0, me: { items: [{ slot: -6, kind: "baseball_bat", qty: 1 }], speed: 1 } } as T);
    return Promise.resolve({} as T);
  }
  settle<T>(token: string, act: SettleAct, body: Record<string, unknown>): Promise<T> {
    this.calls.push({ token, act, body });
    const r: Record<string, unknown> =
      act === "raid" ? { mode: "raid", kind: this.kind, state: "on", seed: this.seed, leftS: this.leftS, stashes: Array.from({ length: 44 }, (_, i) => ({ n: i + 1, inv: 1000 + i + 1 })), bodies: [] }
      : act === "open" ? { inv: 1000 + Number(body.spot), count: 2 }
      : act === "body" ? { inv: 5000 + Number(body.zombie), count: 1 }
      : act === "end" ? { state: body.out ? "out" : body.died ? "dead" : "lost", finds: [], line: "" }
      : {};
    return Promise.resolve(r as T);
  }
  of(act: SettleAct): Array<Record<string, unknown>> { return this.calls.filter((c) => c.act === act).map((c) => c.body); }
}
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
async function setup(n = 1, kind = "yard"): Promise<{ m: Match; c: Clock; api: FakeApi; ps: Player[]; socks: FakeSock[] }> {
  const c = new Clock(), api = new FakeApi(); api.kind = kind;
  const m = new Match({ mode: "raid", map: "yard", key: "public", api: api as unknown as Api, now: c.now }, 1);
  m.zs.length = 0;   // (no wanderers unless a test brings one)
  (m as unknown as { respawnT: number }).respawnT = -1e9;
  const ps: Player[] = [], socks: FakeSock[] = [];
  for (let i = 0; i < n; i++) { const s = new FakeSock(), p = new Player(`p${i + 1}`, `P${i + 1}`, 0, `tok${i + 1}`, 100 + i); m.join(p, s); ps.push(p); socks.push(s); }
  await flush(); await flush();
  return { m, c, api, ps, socks };
}
const run = (m: Match, c: Clock, s: number): void => { for (let i = 0; i < Math.round(s * TICK_HZ); i++) { c.t += 1 / TICK_HZ; m.step(); } };
let seq = 0;
const inp = (o: Partial<Input>): Input => ({ s: ++seq, dt: 1 / 30, mx: 0, my: 0, ...o });
// (each event comes with every snapshot until acknowledged: counted once by its id)
const evs = (s: FakeSock, kind: string): unknown[][] => [...new Map(s.out.flatMap((m) => (m.ev as unknown[][] | undefined) ?? []).filter((e) => e[1] === kind).map((e) => [e[0], e])).values()];
/** Stands the player just beside stash spot n (outside its box, within the page's REACH). */
function beside(m: Match, p: Player, n: number): void { const b = stashBox(m.stashes[n - 1]!); p.x = b.x + b.w / 2; p.y = b.y + b.d + 0.45; }

Deno.test("raid: the raid is read from the database; one from another map is refused", async () => {
  const { ps: [p] } = await setup();
  assert(p!.rinfo && p!.rinfo.inv.size === 44, "the raid's stashes are known");
  assert(p!.rinfo.exit, "its way out is picked from its seed");
  const o = await setup(1, "farm");
  run(o.m, o.c, 0.2);
  assert(!o.ps[0]!.rinfo && o.ps[0]!.raid === 0, "a farm raid is not played in the yard");
  assert(evs(o.socks[0]!, "msg").length === 1, "and the raider is told");
});

Deno.test("raid: a search takes SEARCH_S standing by the stash, then the server unlocks it", async () => {
  const { m, c, api, ps: [p], socks: [s] } = await setup(); seq = 0;
  beside(m, p!, 1);
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 1 }] })] });
  run(m, c, SEARCH_S - 0.2); await flush();
  assert(api.of("open").length === 0, "not before the search is done");
  run(m, c, 0.3); await flush();
  assert(api.of("open").length === 1 && api.of("open")[0]!.spot === 1 && api.of("open")[0]!.raid === 100, "unlocked once, for this raid and spot");
  run(m, c, 0.1);
  const u = evs(s!, "unlock")[0]?.[2] as { n: number; inv: number } | undefined;
  assert(u?.n === 1 && u.inv === 1001, "the page is told which inventory opens");
  // searched once: it opens again at once
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 1 }] })] }); await flush();
  assert(api.of("open").length === 2, "a searched stash opens again without the wait");
});

Deno.test("raid: a stash out of reach, an unknown spot, or walking off is refused", async () => {
  const { m, c, api, ps: [p], socks: [s] } = await setup(); seq = 0;
  beside(m, p!, 1);
  p!.y += REACH + RAID.reachSlack + 0.5;   // (too far)
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 1 }] })] });
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 99 }, { k: "search", n: 0 }] })] });
  run(m, c, SEARCH_S + 0.5); await flush();
  assert(api.of("open").length === 0 && p!.rejected.reach >= 3, "nothing opened from across the yard");
  // a far stash by its number, from beside another one
  beside(m, p!, 1);
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 17 }] })] });
  run(m, c, SEARCH_S + 0.5); await flush();
  assert(api.of("open").length === 0, "the stash you are not at stays shut");
  // starting by the stash, then walking away
  beside(m, p!, 1);
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 1 }] })] });
  for (let i = 0; i < 12; i++) { c.t += 1 / 30; m.input(p!, { i: [inp({ mx: 0, my: 1 })] }); m.step(); }
  run(m, c, SEARCH_S); await flush();
  assert(api.of("open").length === 0, "walking off calls the search off");
  assert(evs(s!, "search").length >= 1, "and the page is told");
});

Deno.test("raid: walking away from an open stash locks it again", async () => {
  const { m, c, api, ps: [p] } = await setup(); seq = 0;
  beside(m, p!, 1);
  m.input(p!, { i: [inp({ a: [{ k: "search", n: 1 }] })] });
  run(m, c, SEARCH_S + 0.2); await flush();
  assert(p!.opened, "held open");
  p!.y += REACH + RAID.leaveSlack + 1;
  run(m, c, 0.1); await flush();
  assert(!p!.opened && api.of("close").length === 1, "locked again (gs_close)");
});

Deno.test("raid: getting out takes EXTRACT_S in the raid's own way out; the clock ends it as a death", async () => {
  const { m, c, api, ps: [p, q] } = await setup(2);
  const z = p!.rinfo!.exit!;
  p!.x = z.x; p!.y = z.y;
  run(m, c, EXTRACT_S - 0.5); await flush();
  assert(api.of("end").length === 0, "not yet");
  p!.x = z.x + z.r + 2; run(m, c, 1); p!.x = z.x;   // (stepping out starts it again)
  run(m, c, EXTRACT_S - 0.5); await flush();
  assert(api.of("end").length === 0, "stepping out resets the count");
  run(m, c, 0.7); await flush();
  const e = api.calls.find((x) => x.act === "end");
  assert(e && e.body.out === true && e.body.died === false && e.token === "tok1", "out, settled for that raider");
  // the other way out is not this raid's
  const other = m.zones.find((x) => x !== q!.rinfo!.exit)!;
  q!.x = other.x; q!.y = other.y;
  run(m, c, EXTRACT_S + 1); await flush();
  assert(!q!.over, "a way out that is shut this raid gets you nowhere");
  // the clock
  q!.rinfo!.endsAt = c.t + 0.2;
  run(m, c, 0.5); await flush();
  const e2 = api.calls.filter((x) => x.act === "end" && x.token === "tok2");
  assert(e2.length === 1 && e2[0]!.body.died === true && q!.over, "out of time is dead");
});

Deno.test("raid: blows between raiders are the server's: reach, cooldown, parties, lag compensation; a knockout kills", async () => {
  const { m, c, api, ps: [a, b, f], socks: [sa, sb] } = await setup(3); seq = 0;
  a!.party = 7; f!.party = 7;   // (a and f together; b alone)
  // time passing for everyone, a's inputs covering it (a's own clock is what its cooldowns are counted in)
  const idle = (sec: number): void => { for (let i = 0; i < Math.round(sec * TICK_HZ); i++) { c.t += 1 / TICK_HZ; m.input(a!, { i: [inp({})] }); m.step(); } };
  const swing = (k: "punch" | "kick", gx: number, gy: number, n = 1, rt?: number): void => { m.input(a!, { ...(rt !== undefined ? { rt } : {}), i: [inp({ a: Array.from({ length: n }, () => ({ k, gx, gy })) })] }); };
  idle(0.5);
  const place = (): void => { a!.x = 20; a!.y = 30; b!.x = 21; b!.y = 30; f!.x = 20; f!.y = 31; b!.kb.t = 0; };
  place(); idle(0.1);
  const hp0 = b!.hp;
  swing("punch", 1, 0, 10);   // (ten swings in one frame)
  idle(1.2);
  const dealt = hp0 - b!.hp;
  assert(dealt > 0 && dealt <= 55, `one blow landed (${dealt})`);
  assert(evs(sa!, "phit").length === 1 && evs(sb!, "hurt").some((e) => (e[2] as { by?: string }).by === "P1"), "the hitter sees it land, the hit one is told who");
  // from too far, and the wrong way
  place(); b!.x = 20 + PUNCH.reach + 1.4; idle(0.1);
  const hp1 = b!.hp;
  swing("punch", 1, 0); idle(1.2);
  place(); idle(0.1);
  swing("punch", -1, 0); idle(1.2);
  assert(b!.hp === hp1, `out of reach or behind: no harm (${hp1} -> ${b!.hp})`);
  // the same party
  const hpf = f!.hp;
  place(); idle(0.1);
  swing("kick", 0, 1); idle(1.2);
  assert(f!.hp === hpf, "a party member is never hurt");
  // lag compensation: b was in reach on the tick a saw, then stepped away (out of reach now)
  place(); idle(0.2);
  const seen = m.tick; b!.x = 22.9; idle(0.05);
  const hp2 = b!.hp;
  swing("punch", 1, 0, 1, seen); idle(0.6);
  assert(b!.hp < hp2, `the blow lands where a saw b (${hp2} -> ${b!.hp})`);
  // and with no rewind it would not have: b out of reach where the server has b now
  place(); b!.x = 22.9; idle(1.2);
  const hp3 = b!.hp;
  swing("punch", 1, 0, 1, m.tick); idle(1.2);
  assert(b!.hp === hp3, "out of reach now and then: no harm");
  // a knockout by a raider is death, settled by the server (never "down", even with someone to pick b up)
  place(); b!.hp = 5; idle(0.1);
  swing("punch", 1, 0); idle(1.2); await flush();
  const e = api.calls.find((x) => x.act === "end" && x.token === "tok2");
  assert(b!.dead && !b!.downUntil && e?.body.died === true, "b died, and the server settled it");
});

Deno.test("raid: a held weapon swings on the page's clock (frame 4 of 12, rooted); fists jab sooner", async () => {
  const { m, c, ps: [a, b] } = await setup(2); seq = 0;
  const idle = (sec: number): void => { for (let i = 0; i < Math.round(sec * TICK_HZ); i++) { c.t += 1 / TICK_HZ; m.input(a!, { i: [inp({})] }); m.step(); } };
  const place = (): void => { a!.x = 20; a!.y = 30; b!.x = 21; b!.y = 30; b!.kb.t = 0; };
  idle(0.5); place(); idle(0.1);
  assert(a!.weapon().id === "bat" && meleeSwing("punch", "bat") === "batswing", "a raider starts with the bat");
  const hp0 = b!.hp;
  m.input(a!, { i: [inp({ a: [{ k: "punch", gx: 1, gy: 0 }] })] });
  idle((JAB_IMPACT + SWING_IMPACT) / 2);
  assert(b!.hp === hp0, "a swing has not landed at the jab's frame");
  assert(a!.pt < a!.rootUntil, "the swinger is rooted through the swing");
  idle(SWING_IMPACT);
  assert(b!.hp < hp0, `the swing lands by its own frame (${hp0} -> ${b!.hp})`);
  idle(1.2);
  // bare fists: no swing, the jab's frame
  a!.primary = null; place(); idle(0.1);
  const hp1 = b!.hp;
  m.input(a!, { i: [inp({ a: [{ k: "punch", gx: 1, gy: 0 }] })] });
  idle(JAB_IMPACT + 2 / TICK_HZ);
  assert(b!.hp < hp1, `a jab lands by frame 4 of 18 (${hp1} -> ${b!.hp})`);
});

Deno.test("raid: a body needs a zombie the server saw fall, by you; a timed search; then it opens", async () => {
  const { m, c, api, ps: [p] } = await setup(); seq = 0;
  run(m, c, 0.2);
  const z = m.addZombie("walker", p!.x + 0.8, p!.y);
  m.input(p!, { i: [inp({ a: [{ k: "search", z: z.id }, { k: "body", z: 999 }] })] });   // (alive; never existed)
  run(m, c, SEARCH_S + 0.3); await flush();
  assert(api.of("body").length === 0, "no pockets on the living or the made-up");
  z.state = "dead"; z.hp = 0; z.t = 2;
  m.input(p!, { i: [inp({ a: [{ k: "search", z: z.id }] })] });
  run(m, c, SEARCH_S + 0.3); await flush();
  assert(api.of("body").length === 1 && api.of("body")[0]!.zombie === z.id, "then searched, once");
});

Deno.test("raid: leaving gives it up; dropping out while calm loses the finds, never counts as out", async () => {
  const { m, c, api, ps: [p, q] } = await setup(2); seq = 0;
  m.input(p!, { i: [inp({ a: [{ k: "leave" }] })] }); await flush();
  const e = api.calls.find((x) => x.act === "end" && x.token === "tok1");
  assert(e?.body.out === false && e.body.died === false, "left: neither out nor dead");
  m.leave(q!, true);
  run(m, c, 0.2); c.t += 20; run(m, c, 0.1); await flush();
  const e2 = api.calls.find((x) => x.act === "end" && x.token === "tok2");
  assert(e2?.body.out === false && e2.body.died === false, "dropped while calm: the finds are lost");
  // a raid has no pistol, truck or barricades
  const { m: m2, ps: [r] } = await setup(1);
  r!.mag = 12; r!.gunOut = true;
  m2.input(r!, { i: [inp({ a: [{ k: "fire", gx: 1, gy: 0 }, { k: "build", kind: "wood", x: r!.x + 1, y: r!.y, rot: 0 }] })] });
  assert(r!.mag === 12 && r!.rejected.fire === 2 && m2.builds.length === 0, "no shots, no building on a raid");
});

Deno.test("raid: the yard's wanderers are the server's and come back", async () => {
  const c = new Clock(), api = new FakeApi();
  const m = new Match({ mode: "raid", map: "yard", key: "public", api: api as unknown as Api, now: c.now }, 2);
  assert(m.zs.length > 0 && m.zs.every((z) => z.state === "wander"), "wanderers from the start");
  for (const z of m.zs) { z.state = "dead"; z.hp = 0; }
  run(m, c, 100);
  assert(m.zs.some((z) => z.state !== "dead"), "a new one turns up");
});

Deno.test("raid: the farm is played on the farm's own layout (its stashes and ways out)", async () => {
  const c = new Clock(), api = new FakeApi(); api.kind = "farm"; api.seed = 5;
  const m = new Match({ mode: "raid", map: "farm", key: "public", api: api as unknown as Api, now: c.now }, 3);
  m.zs.length = 0;
  const s = new FakeSock(), p = new Player("p1", "P1", 0, "tok1", 7);
  m.join(p, s); await flush(); await flush();
  assert(p.rinfo && p.rinfo.kind === "farm" && m.zones.includes(p.rinfo.exit!), "a farm raid, its way out one of the farm's");
  beside(m, p, 3); seq = 0;
  m.input(p, { i: [inp({ a: [{ k: "search", n: 3 }] })] });
  run(m, c, SEARCH_S + 0.2); await flush();
  assert(api.of("open").length === 1 && api.of("open")[0]!.spot === 3, "a farm stash searched and unlocked");
});
