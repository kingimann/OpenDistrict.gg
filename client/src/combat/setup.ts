// A fight with money on it, set up and replayed the same way by the page and by the game server (owner, 2026-12-18:
// "I want the server to have final say on everything"; server/migrations/108_server_authority.sql). The database
// starts the fight and gives its facts (FightSetup: a seed it picked, the mode, the arena, the opponent and the player
// as the database knows them: trained stats, what they wear and how worn, what they carry, health and effects). From
// those facts buildFight makes the battle; the page plays it (view.ts, which records the player's moves) and the game
// server (gameserver/src/fight.ts) runs replayFight on the moves: the same createBattle, the same AI (ai.ts decide, by
// the seed) and the same rules (sim.ts apply). Nothing here reads the DOM, a clock or Math.random, so the replay is
// the fight, to the blow. The result the game server settles is the replay's, never the page's.
import { STAT_KEYS, apply, check, createBattle, current, derive, type Action, type Battle, type CombatData, type FighterSpec, type StatKey } from "./sim.js";
import { decide } from "./ai.js";

export interface Opponent { name: string; look: { body: number }; style?: string; stats: Record<StatKey, number>; equipped: string[]; carried: Array<{ code: string; qty: number }> }
export type FightData = CombatData & { opponents: Record<string, Opponent>; allies?: Record<string, Opponent> };
export type Mode = "duel" | "tag" | "outnumbered" | "laststand";
export interface Place { x: number; y: number; kind: "crate" | "crates" | "barrel" | "bin" | "barrier" | "cone" }
/** The player as the database read them when the fight started (108's fight_facts). */
export interface FightMe {
  name: string; stats: Record<StatKey, number>; equipped: string[]; condition: Record<string, number>;
  carried: Array<{ code: string; qty: number }>; effects: string[]; healthShare: number; body?: number;
}
export interface FightSetup { v: number; seed: number; mode: Mode; layout: number; opponent: string; style?: string | null; near?: boolean; match?: boolean; me: FightMe }
/** One of the player's moves, with how many actions (anyone's) had been done before it. */
export interface Move { n: number; a: Action }

// Arenas (owner, 2026-12-16: "bigger and smaller arenas"): a side of 6 to 12 tiles, each with its own cover. The
// fighters start in the two far corners (team 0 bottom left, team 1 top right), so cover must keep clear of those.
const o = (x: number, y: number, kind: Place["kind"]): Place => ({ x, y, kind });
export const LAYOUTS: Array<{ name: string; size: number; obstacles: Place[] }> = [
  { name: "Tight alley", size: 6, obstacles: [o(2, 2, "crates"), o(3, 3, "bin"), o(1, 3, "barrel")] },
  { name: "Back alley", size: 8, obstacles: [o(3, 2, "crates"), o(4, 5, "bin"), o(2, 4, "barrel"), o(5, 3, "crate"), o(6, 6, "cone")] },
  { name: "Loading yard", size: 8, obstacles: [o(2, 2, "crate"), o(2, 5, "crates"), o(5, 2, "crates"), o(5, 5, "crate"), o(3, 4, "barrel"), o(4, 3, "bin")] },
  { name: "Car park", size: 10, obstacles: [o(3, 3, "barrier"), o(4, 3, "barrier"), o(5, 6, "barrier"), o(6, 6, "barrier"), o(1, 4, "cone"), o(8, 5, "cone"), o(7, 2, "barrel"), o(2, 7, "barrel")] },
  { name: "Warehouse", size: 12, obstacles: [o(3, 3, "crates"), o(3, 4, "crate"), o(3, 7, "crates"), o(3, 8, "crate"), o(8, 3, "crate"), o(8, 4, "crates"), o(8, 7, "crate"), o(8, 8, "crates"), o(5, 5, "barrel"), o(6, 6, "barrel"), o(5, 10, "bin"), o(10, 5, "bin")] },
  { name: "Open street", size: 8, obstacles: [] },
];

// The seed's own dice (mulberry32): where each fighter starts, the same on the page and on the server.
function dice(seed: number): () => number {
  let a = (seed ^ 0x5bd1e995) >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// An opponent scaled to the player: its own shape of stats (the bruiser strong and slow, Sal quick) at the player's
// overall level; no weapon when the player fights with their fists; then its strength nudged so its blow lands within
// one point of the player's, and its endurance so its health is near theirs. Clothing (armour) is kept.
export function matched(data: FightData, o: Opponent, me: FighterSpec, on = true): Opponent {
  if (!on) return o;
  const keys = STAT_KEYS;
  const avg = (s: Record<StatKey, number>): number => keys.reduce((t, k) => t + s[k], 0) / keys.length;
  const mine = avg(me.stats), theirs = Math.max(1, avg(o.stats));
  const stats = {} as Record<StatKey, number>;
  for (const k of keys) stats[k] = Math.max(1, Math.min(100, Math.round(mine * o.stats[k] / theirs)));
  const armed = me.equipped.some((c) => data.items[c]?.weapon);
  const equipped = armed ? o.equipped : o.equipped.filter((c) => !data.items[c]?.weapon);
  const out: Opponent = { ...o, stats, equipped };
  const spec = (s: Record<StatKey, number>): FighterSpec => ({ id: "x", name: "x", team: 1, control: "ai", look: o.look, stats: s, equipped, carried: [], effects: [], at: [0, 0] });
  const mineD = derive(me, data);
  for (let i = 0; i < 200; i++) {
    const d = derive(spec(out.stats), data);
    if (d.attack > mineD.attack + 1 && out.stats.strength > 1) out.stats.strength--;
    else if (d.attack < mineD.attack - 1 && out.stats.strength < 100) out.stats.strength++;
    else if (d.maxHealth > mineD.maxHealth + 4 && out.stats.endurance > 1) out.stats.endurance--;
    else if (d.maxHealth < mineD.maxHealth - 4 && out.stats.endurance < 100) out.stats.endurance++;
    else break;
  }
  return out;
}

// A free tile near a corner spot (within two tiles, not in cover, not taken), picked with `r`.
export function spotNear(x: number, y: number, n: number, taken: Array<[number, number]>, blocked: Place[], r: () => number): [number, number] {
  const free = (a: number, c: number): boolean => a >= 0 && c >= 0 && a < n && c < n && !blocked.some((p) => p.x === a && p.y === c) && !taken.some(([p, q]) => p === a && q === c);
  const options: Array<[number, number]> = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (free(x + dx, y + dy)) options.push([x + dx, y + dy]);
  const pick = options.length ? options[Math.floor(r() * options.length) % options.length]! : [x, y] as [number, number];
  taken.push(pick);
  return pick;
}

/** The fighters, the arena and the seed of a fight, from its facts. `me` may override the facts (a practice fight with
 *  the test panel's kit, which has no money on it); a fight with money on it uses the facts alone. */
export function buildFight(data: FightData, s: FightSetup, me?: FightMe): { specs: FighterSpec[]; obstacles: Place[]; size: number; seed: number; title: string } {
  const lay = LAYOUTS[Math.max(0, Math.min(LAYOUTS.length - 1, Math.floor(s.layout) || 0))]!, n = lay.size;
  const kit = me ?? s.me;
  const mode: Mode = (["duel", "tag", "outnumbered", "laststand"] as Mode[]).includes(s.mode) ? s.mode : "duel";
  const oppKey = data.opponents[s.opponent] ? s.opponent : "thug";
  const near = !!s.near && mode === "duel";
  const on = s.match !== false;
  const mine: FighterSpec = { id: "you", name: kit.name, team: 0, control: "player", look: { body: kit.body === 1 ? 1 : 0 }, stats: kit.stats, equipped: kit.equipped,
    condition: kit.condition, carried: kit.carried, effects: kit.effects, at: [1, n - 2] };
  const opp = matched(data, data.opponents[oppKey]!, mine, on);
  const style = s.style && data.styles?.[s.style] ? s.style : opp.style;
  const npc: FighterSpec = { id: "npc", name: opp.name, team: 1, control: "ai", look: opp.look, ...(style ? { style } : {}), stats: opp.stats, equipped: opp.equipped,
    carried: opp.carried, effects: [], at: near ? [2, n - 3] : [n - 2, 1] };
  const specs: FighterSpec[] = [mine, npc];
  if (mode === "tag" || mode === "outnumbered") {
    const k2 = oppKey === "thug" ? "rookie" : "thug", o2 = matched(data, data.opponents[k2]!, mine, on);
    specs.push({ id: "npc2", name: o2.name, team: 1, control: "ai", look: o2.look, ...(o2.style ? { style: o2.style } : {}), stats: o2.stats, equipped: o2.equipped, carried: o2.carried, effects: [], at: [n - 3, 0] });
  }
  if (mode === "tag") {
    const al = matched(data, data.allies?.mo ?? data.opponents.thug!, mine, on);
    specs.push({ id: "ally", name: al.name, team: 0, control: "ai", look: al.look, ...(al.style ? { style: al.style } : {}), stats: al.stats, equipped: al.equipped, carried: al.carried, effects: [], at: [0, n - 3] });
  }
  if (kit.healthShare < 1) mine.health = Math.max(1, Math.round(derive(mine, data).maxHealth * kit.healthShare));
  if (mode === "laststand") for (const sp of specs) sp.health = Math.max(1, Math.round(Math.min(derive(sp, data).maxHealth * 0.5, sp.health ?? Infinity)));
  if (!near) {
    const taken: Array<[number, number]> = [], r = dice(s.seed);
    for (const sp of specs) sp.at = spotNear(sp.at[0], sp.at[1], n, taken, lay.obstacles, r);
  }
  const foes = specs.filter((x) => x.team === 1).map((x) => x.name).join(" & ");
  return { specs, obstacles: lay.obstacles, size: n, seed: Math.floor(s.seed) >>> 0, title: `${lay.name} · vs ${foes}` };
}

export interface Replay { result: "won" | "lost" | "surrendered" | "unfinished" | "invalid"; blows: number; hits: number; rounds: number; why?: string }
/** The fight played again from its facts and the player's moves: who won, and the blows the player landed and took. */
export function replayFight(data: FightData, s: FightSetup, moves: Move[], maxSteps = 5000): Replay {
  const f = buildFight(data, s);
  const b: Battle = createBattle(data, f.specs, f.obstacles.map((p) => [p.x, p.y]), f.size, f.seed);
  let done = 0, next = 0;
  const me = (): Battle["units"][number] | undefined => b.units.find((u) => u.control === "player");
  const out = (result: Replay["result"], why?: string): Replay => ({ result, blows: me()?.blows ?? 0, hits: me()?.hits ?? 0, rounds: b.round, ...(why ? { why } : {}) });
  for (let step = 0; step < maxSteps && b.winner === null; step++) {
    const m = moves[next];
    if (m && m.n === done) {
      // the player's move at this point: it must be theirs to make, and legal now
      const u = b.units.find((x) => x.id === m.a?.unit);
      if (!u || u.control !== "player") return out("invalid", "a move for someone else");
      const why = check(b, data, m.a);
      if (why) return out("invalid", why);
      apply(b, data, m.a);
      done++; next++;
      continue;
    }
    if (m && m.n < done) return out("invalid", "moves out of order");
    if (current(b).control === "ai") { apply(b, data, decide(b, data)); done++; continue; }
    return out("unfinished", "the player stopped before the fight was over");
  }
  if (b.winner === null) return out("unfinished", "too long");
  const team = me()?.team ?? 0;
  const gaveUp = b.units.some((u) => u.team === team && u.surrendered);
  return out(b.winner === team ? "won" : gaveUp ? "surrendered" : "lost");
}
