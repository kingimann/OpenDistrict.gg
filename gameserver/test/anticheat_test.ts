// The game server's part in the anti-cheat (server/migrations/108 and 116): it replays fights with money on them from
// the database's facts and the player's moves and settles only what the replay says; and it reports the inputs it
// refused, per player, in batches. The API is a stand-in that records what it was asked.
import { Lobby, type WsLike } from "../src/lobby.ts";
import { settleFight, replay } from "../src/fight.ts";
import type { Api, SignalReport } from "../src/api.ts";
import { PROTOCOL } from "../../client/src/sim/protocol.ts";
import combat from "../../client/data/combat.json" with { type: "json" };
import { buildFight, type FightData, type FightSetup, type Move } from "../../client/src/combat/setup.ts";
import { createBattle, apply, current } from "../../client/src/combat/sim.ts";
import { decide, decideSimple } from "../../client/src/combat/ai.ts";

function assert(c: unknown, m: string): asserts c { if (!c) throw new Error(m); }
const flush = (): Promise<void> => new Promise((r) => setTimeout(r, 0));
const data = combat as unknown as FightData;

const me = { name: "Tester", stats: { strength: 14, defense: 12, agility: 12, endurance: 13, stamina: 12 }, equipped: ["hoodie", "jeans", "sneakers"],
  condition: { hoodie: 100, jeans: 80, sneakers: 100 }, carried: [{ code: "bandage", qty: 2 }, { code: "water", qty: 1 }, { code: "cap", qty: 1 }], effects: [], healthShare: 1 };
const setupOf = (seed: number, mode: FightSetup["mode"] = "duel", layout = 1): FightSetup => ({ v: 1, seed, mode, layout, opponent: "thug", style: null, near: false, match: true, me });

/** The page's side: the battle built from the facts, the player's moves chosen by a plain policy, recorded as view.ts does. */
function play(s: FightSetup, giveUpAt = -1): { moves: Move[]; result: string; blows: number; hits: number } {
  const f = buildFight(data, s);
  const b = createBattle(data, f.specs, f.obstacles.map((o) => [o.x, o.y]), f.size, f.seed);
  const moves: Move[] = []; let applied = 0;
  for (let i = 0; i < 4000 && b.winner === null; i++) {
    const u = current(b);
    if (u.control === "ai") { apply(b, data, decide(b, data)); applied++; continue; }
    const a = moves.length === giveUpAt ? { type: "surrender" as const, unit: u.id } : decideSimple(b, data);
    moves.push({ n: applied, a: structuredClone(a) }); apply(b, data, a); applied++;
  }
  const you = b.units.find((x) => x.control === "player")!;
  return { moves, result: b.winner === you.team ? "won" : you.surrendered ? "surrendered" : "lost", blows: you.blows, hits: you.hits };
}

Deno.test("fight replay: the same facts and moves give the same fight, in every mode", () => {
  let won = 0, lost = 0;
  for (const mode of ["duel", "tag", "outnumbered", "laststand"] as const) for (let seed = 1; seed <= 12; seed++) {
    const s = setupOf(seed * 7919, mode, seed % 6), p = play(s), r = replay(s, p.moves);
    assert(r.result === p.result && r.blows === p.blows && r.hits === p.hits, `${mode} seed ${seed}: page ${p.result} ${p.blows}/${p.hits}, replay ${r.result} ${r.blows}/${r.hits}`);
    if (p.result === "won") won++; else lost++;
  }
  assert(won > 0 && lost > 0, `both outcomes happen (${won} won, ${lost} lost)`);
});

Deno.test("fight replay: a surrender, moves cut short, a forged move", () => {
  const s = setupOf(4242), give = play(s, 2);
  assert(replay(s, give.moves).result === "surrendered", "a surrender replays as one");
  const p = play(s);
  assert(replay(s, p.moves.slice(0, Math.max(1, p.moves.length - 3))).result === "unfinished", "moves that stop short: unfinished");
  const forged = structuredClone(p.moves); forged[0] = { n: forged[0]!.n, a: { type: "attack", unit: "you", target: "npc" } };
  const r = replay(s, forged);
  assert(r.result === "invalid", `an attack from across the arena is not allowed (${r.result})`);
  const theirs = structuredClone(p.moves); theirs[0] = { n: theirs[0]!.n, a: { type: "end", unit: "npc" } };
  assert(replay(s, theirs).result === "invalid", "a move for the opponent is refused");
});

/** The game API as the game server sees it for fights: the facts, and what it is asked to settle. */
class FightApi {
  setup: FightSetup; status = "open"; ended: Record<string, unknown> | null = null; tokens: string[] = [];
  constructor(s: FightSetup) { this.setup = s; }
  fight<T>(token: string, act: string, body: Record<string, unknown>): Promise<T> {
    this.tokens.push(token);
    if (act === "setup") return Promise.resolve({ status: this.status, setup: this.setup } as T);
    this.ended = body;
    return Promise.resolve({ fight: body.fight, result: body.result, refund: body.result === "won" ? 50 : 0, line: `settled ${body.result}` } as T);
  }
}

Deno.test("fight settlement: the replay's result is settled, never the page's claim", async () => {
  // a fight the player lost, sent as if it were won (the page's claim is not even read: only the moves)
  let seed = 1, p = play(setupOf(seed));
  while (p.result !== "lost" && seed < 200) p = play(setupOf(++seed));
  assert(p.result === "lost", "found a lost fight");
  const api = new FightApi(setupOf(seed));
  const r = await settleFight(api as unknown as Api, { token: "tok1", fight: 9, moves: p.moves, result: "won" });
  assert(r.status === 200 && api.ended?.result === "lost", `settled as lost (${JSON.stringify(api.ended)})`);
  assert(api.ended?.blows === p.blows && api.ended?.hits === p.hits, "with the blows and hits of the replay");
  assert(api.tokens.every((t) => t === "tok1"), "always with the player's own token");
  // a won fight is settled as won
  let s2 = 1, w = play(setupOf(s2));
  while (w.result !== "won" && s2 < 200) w = play(setupOf(++s2));
  const api2 = new FightApi(setupOf(s2));
  await settleFight(api2 as unknown as Api, { token: "tok2", fight: 10, moves: w.moves });
  assert(api2.ended?.result === "won", "a real win is a win");
  // garbage and a finished fight
  assert((await settleFight(api2 as unknown as Api, { token: "tok2", fight: 10, moves: "x" })).status === 400, "moves must be a list");
  assert((await settleFight(api2 as unknown as Api, { fight: 10, moves: [] })).status === 401, "a token is needed");
  api2.status = "won";
  assert((await settleFight(api2 as unknown as Api, { token: "tok2", fight: 10, moves: w.moves })).status === 409, "a fight already over is not settled twice");
  // moves that stop short: a loss
  const api3 = new FightApi(setupOf(s2));
  await settleFight(api3 as unknown as Api, { token: "tok3", fight: 11, moves: w.moves.slice(0, 2) });
  assert(api3.ended?.result === "lost", "a fight left unfinished is a loss");
});

// ---- refused inputs, reported

class FakeWs implements WsLike {
  readyState = 1; out: Array<Record<string, unknown>> = []; closed: number | null = null;
  private on: Record<string, Array<(e: { data: unknown }) => void>> = {};
  send(d: string): void { this.out.push(JSON.parse(d)); }
  close(code?: number): void { this.closed = code ?? 1000; this.readyState = 3; for (const f of this.on.close ?? []) f({ data: null }); }
  addEventListener(t: string, f: (e: { data: unknown }) => void): void { (this.on[t] ??= []).push(f); }
  say(m: Record<string, unknown>): void { for (const f of this.on.message ?? []) f({ data: JSON.stringify(m) }); }
}
class SignalApi {
  configured = true; sent: SignalReport[][] = []; down = false;
  me(token: string): Promise<{ id: number; username: string } | null> { const n = Number(token.replace("tok", "")); return Promise.resolve(n ? { id: n, username: `P${n}` } : null); }
  call<T>(): Promise<T> { return Promise.resolve({ party: null, cash: 0, me: { items: [], speed: 1 } } as T); }
  settle<T>(): Promise<T> { return Promise.resolve({} as T); }
  drops(): Promise<never[]> { return Promise.resolve([]); }
  signals(r: SignalReport[]): Promise<number> { if (this.down) return Promise.reject(new Error("unreachable")); this.sent.push(structuredClone(r)); return Promise.resolve(r.length); }
}
async function join(l: Lobby, n: number): Promise<FakeWs> {
  const ws = new FakeWs(); l.connect(ws);
  ws.say({ t: "hello", v: PROTOCOL, token: `tok${n}`, mode: "waves", map: "yard" });
  for (let i = 0; i < 5; i++) await flush();
  return ws;
}

Deno.test("signals: refused inputs since the last report go to the database, per player, once", async () => {
  const api = new SignalApi(), l = new Lobby({ api: api as unknown as Api, dev: false, dropPollMs: 0, signalPollMs: 0 });
  await join(l, 1); await join(l, 2);
  const m = [...l.matches.values()][0]!;
  assert(await l.pollSignals() === 0 && api.sent.length === 0, "nothing refused: nothing sent");
  const p1 = m.players.get("p1")!, p2 = m.players.get("p2")!;
  p1.rejected.speed = 7; p1.rejected.fire = 2; p1.inputs = 300;
  assert(await l.pollSignals() === 1, "one report");
  const r = api.sent[0]![0]!;
  assert(r.id === "p1" && r.speed === 7 && r.fire === 2 && r.reach === 0 && r.match === m.id, `the counts and the match (${JSON.stringify(r)})`);
  assert(await l.pollSignals() === 0 && (api.sent.length as number) === 1, "the same counts are not sent twice");
  p1.rejected.speed = 9; p2.rejected.reach = 6;
  await l.pollSignals();
  const last = api.sent.at(-1)!;
  assert(last.length === 2 && last.find((x) => x.id === "p1")!.speed === 2 && last.find((x) => x.id === "p2")!.reach === 6, "only what is new, for each player");
  // the API down: kept, and sent with the next report
  api.down = true; p2.rejected.fire = 11;
  assert(await l.pollSignals() === 0, "nothing sent while the API is down");
  api.down = false; p2.rejected.fire = 12;
  await l.pollSignals();
  assert(api.sent.at(-1)!.find((x) => x.id === "p2")!.fire === 12, "the next report carries everything since the last one sent");
  l.stop();
});
