// Tactical combat, the NPC's decisions. decide() weighs every action it may take by its play style (below);
// decideSimple() is the first, plain-priority NPC, kept as a fallback and a yardstick for the tests.
//
// The simple NPC: one action at a time, through the same check() and apply() as the player, so
// an AI unit has exactly the player's rules, action points, stats and kit (combat/sim.ts). Deterministic: the same
// battle gives the same choice. Plain priorities for now (a later AI can score whole turns):
//   1. a blow that finishes someone, if one is in reach;
//   2. badly hurt with something to heal: heal; out of breath with something to drink and a blow to come: drink;
//   3. attack the enemy it would hurt most;
//   4. walk to a tile it can hit someone from (keeping a point to hit with), else as close as it can get;
//   5. an enemy close: defend; else end the turn.
// Energy: no blow and no step without it; short of it, it drinks (if it carries something) or rests.
import { type Action, type Battle, type CombatData, type StyleDef, type Unit, current, dist, moves, preview, targets, unit, check, walkSteps, apply } from "./sim.js";

export function decideSimple(b: Battle, data: CombatData): Action {
  const u = current(b);
  const enemies = b.units.filter((t) => t.alive && t.team !== u.team);
  const canHit = u.attacks < data.rules.attacksPerTurn;
  const heal = u.carried.find((c) => (data.items[c.code]?.use?.heal ?? 0) > 0);
  const drink = u.carried.find((c) => (data.items[c.code]?.use?.stamina ?? 0) > 0 && !(data.items[c.code]?.use?.heal));
  if (u.ap < 1 || !enemies.length) return { type: "end", unit: u.id };
  const E = data.rules.stamina;
  const inReachAny = canHit ? targets(b, u.id) : [];
  // out of breath with someone to hit: a drink, else rest (energy for the blow next)
  if (inReachAny.length && u.stamina < E.attackCost) {
    if (drink) return { type: "item", unit: u.id, code: drink.code };
    if (u.ap === data.rules.apPerTurn) return { type: "rest", unit: u.id };   // (resting takes the whole turn)
  }
  const inReach = u.stamina >= E.attackCost ? inReachAny : [];
  // 1. finish someone
  for (const t of inReach) if (preview(b, data, u.id, t.id).lethal) return { type: "attack", unit: u.id, target: t.id };
  // 2. heal when badly hurt; drink before a blow when out of breath
  if (heal && u.hp < u.d.maxHealth * 0.35) return { type: "item", unit: u.id, code: heal.code };
  // 3. hit whoever it hurts most (then the weakest)
  if (inReach.length) {
    const best = [...inReach].sort((a, c) => preview(b, data, u.id, c.id).toHealth - preview(b, data, u.id, a.id).toHealth || a.hp - c.hp)[0]!;
    return { type: "attack", unit: u.id, target: best.id };
  }
  // 4. move: to where it can strike (with a point left for the blow), else nearer
  // how far on foot (round walls and crates) to the nearest enemy; a straight-line measure would leave it stuck
  // behind a crate, never stepping sideways to get round it
  const near = (x: number, y: number): number => Math.min(...enemies.map((t) => walkSteps(b, x, y, t.x, t.y)));
  const here = near(u.x, u.y);
  let pick: [number, number] | null = null, score = -Infinity;
  for (const [k, path] of moves(b, u.id, data.rules.movesPerTurn)) {
    const [x, y] = k.split(",").map(Number) as [number, number];
    const d = near(x, y);
    const strike = canHit && u.ap >= 2 && enemies.some((t) => dist(x, y, t.x, t.y) <= u.d.range);
    const s = (strike ? 1000 : 0) - Math.min(d, 99) * 10 - path.length;   // (a shorter walk when it is as good)
    if (s > score) { score = s; pick = [x, y]; }
  }
  if (pick && (score >= 1000 - 100 || near(pick[0], pick[1]) < here)) {
    const a: Action = { type: "move", unit: u.id, to: pick };
    if (!check(b, data, a)) return a;
  }
  // too tired to walk up: rest
  if (u.ap === data.rules.apPerTurn && u.stamina < E.moveCost + E.attackCost && u.stamina < u.d.maxStamina) return { type: "rest", unit: u.id };
  // 5. heal a little if it can, brace if someone is close, else wait
  if (heal && u.hp < u.d.maxHealth * 0.7) return { type: "item", unit: u.id, code: heal.code };
  if (!u.defending && enemies.some((t) => dist(u.x, u.y, t.x, t.y) <= unit(b, t.id).d.move + unit(b, t.id).d.range)) return { type: "defend", unit: u.id };
  return { type: "end", unit: u.id };
}

// ---- play styles (owner, 2026-12-16: "create different play styles, make the npc smarter in these battles")
//
// The styled NPC lists every action the rules allow it now (each step, each blow, defend, rest, each item, wait),
// tries each on a copy of the battle and scores the result by its style. A style with lookahead also tries every
// answer the enemy could give and keeps the worst for itself, so it does not walk into a beating or waste a blow it
// cannot follow up (a two-ply search: one action a turn keeps that small). The scoring never looks at anything a
// player could not see. Deterministic: ties go to the first action listed.

const FALLBACK: StyleDef = { label: "Tactician", about: "", aggression: 1, caution: 1, energy: 1, positioning: 1, lookahead: true, healAt: 0.4 };

export function styleOf(u: Unit, data: CombatData): StyleDef {
  return data.styles?.[u.spec.style ?? ""] ?? data.styles?.tactician ?? FALLBACK;
}

// Every action the rules allow the unit in turn now.
export function legalActions(b: Battle, data: CombatData): Action[] {
  const u = current(b), out: Action[] = [];
  const add = (a: Action): void => { if (!check(b, data, a)) out.push(a); };
  for (const t of targets(b, u.id)) add({ type: "attack", unit: u.id, target: t.id });
  for (const t of b.units) if (t.alive && t.team !== u.team && dist(u.x, u.y, t.x, t.y) === 1)
    for (let pw = 1; pw <= (data.rules.push?.costs.length ?? 0); pw++) add({ type: "push", unit: u.id, target: t.id, power: pw });
  for (const c of u.carried) add({ type: "item", unit: u.id, code: c.code });
  add({ type: "defend", unit: u.id });
  add({ type: "rest", unit: u.id });
  for (const k of moves(b, u.id, data.rules.movesPerTurn).keys()) { const [x, y] = k.split(",").map(Number) as [number, number]; add({ type: "move", unit: u.id, to: [x, y] }); }
  out.push({ type: "end", unit: u.id });
  return out;
}

const copy = (b: Battle): Battle => structuredClone(b);

// How good a battle is for `team`, by a style: health (theirs and ours), energy, distance, and the blow coming.
function score(b: Battle, data: CombatData, team: number, st: StyleDef): number {
  if (b.winner !== null) return b.winner === team ? 100000 : -100000;
  const mine = b.units.filter((u) => u.team === team && u.alive), foes = b.units.filter((u) => u.team !== team && u.alive);
  let v = 0;
  // a fight that drags on makes everyone keener to finish it (no stand-offs of two careful fighters)
  const press = 1 + Math.max(0, b.round - 8) / 8;
  // every fighter counts, the knocked out too (as beaten: no health, no energy). Leaving them out made knocking one
  // of two enemies out look like a loss, and team fights stalled with everyone refusing the winning blow.
  for (const u of b.units.filter((x) => x.team === team)) v += u.alive ? st.caution * 100 * u.hp / u.d.maxHealth + st.energy * 25 * u.stamina / u.d.maxStamina : 0;
  for (const f of b.units.filter((x) => x.team !== team)) v += press * st.aggression * 120 * (f.alive ? 1 - f.hp / f.d.maxHealth : 1.5) - (f.alive ? 8 * f.stamina / f.d.maxStamina : 0);
  const E = data.rules.stamina;
  for (const u of mine) {
    const near = foes.map((f) => ({ f, d: walkSteps(b, u.x, u.y, f.x, f.y) })).sort((a, c) => a.d - c.d)[0];
    if (!near) continue;
    const d = Math.min(near.d, 30);
    // where it wants to stand: a kiter anywhere from two tiles off to as far as its weapon reaches; others next to them
    const off = st.kite && u.d.range > 1 ? (d < 2 ? 2 - d : d > u.d.range ? d - u.d.range : 0) : Math.max(0, d - 1);
    v -= st.positioning * press * press * 6 * off;   // (grows quickly in a long stand-off: someone has to step in)
    // a blow it would take on the enemy's next turn, standing here
    for (const f of foes) {
      const reach = dist(f.x, f.y, u.x, u.y) <= f.d.range;
      if (reach && f.stamina >= E.attackCost) {
        const dmg = Math.max(1, Math.round(f.d.attack * u.d.damageFactor * (u.defending ? data.rules.defend.damageMult : 1)));
        v -= st.caution * 100 * dmg / u.d.maxHealth * 0.35;
      }
    }
    // and one it could deal on its own next turn
    for (const f of foes) {
      if (dist(u.x, u.y, f.x, f.y) <= u.d.range && u.stamina >= E.attackCost) v += press * st.aggression * 100 * Math.min(f.hp, u.d.attack * f.d.damageFactor) / f.d.maxHealth * 0.35;
    }
  }
  return v;
}

// The style's choice: every legal action tried, with the enemy's best answer when the style looks ahead.
// The style's choice, with a little variety (owner, 2026-12-16: "goes the same way everytime, moves the same way
// everytime"): among the actions within the style's `variety` of its best, one picked by the battle's dice, the better
// ones more often. Never one that loses the fight or misses a knock-out it could have had; the same seed and battle
// give the same choice (a fight can be replayed).
export function decide(b: Battle, data: CombatData): Action {
  const ranked = rank(b, data);
  const best = ranked[0];
  if (!best) return { type: "end", unit: current(b).id };
  const margin = styleOf(current(b), data).variety ?? 6;
  if (margin <= 0 || !Number.isFinite(best.v) || best.v >= 90000) return best.a;   // (a sure win, a forced heal: no dice)
  const pool = ranked.filter((r) => r.v >= best.v - margin && r.v > -90000 && (r.a.type !== "end" || r === best));
  if (pool.length < 2) return best.a;
  const weights = pool.map((r) => 1 + (r.v - (best.v - margin)));
  const total = weights.reduce((t, w) => t + w, 0);
  let roll = dice(b) * total;
  for (let i = 0; i < pool.length; i++) { roll -= weights[i]!; if (roll <= 0) return pool[i]!.a; }
  return best.a;
}
// A number in [0, 1) from the battle's seed and where the fight is (the same moment, the same number).
function dice(b: Battle): number {
  let h = (b.seed ^ Math.imul(b.round, 0x9e3779b1) ^ Math.imul(b.turn + 1, 0x85ebca6b) ^ Math.imul(b.log.length + 7, 0xc2b2ae35)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d); h = Math.imul(h ^ (h >>> 15), 0x846ca68b); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
// Every action with its value, best first (decide's reasoning, for tests and tuning).
export function rank(b: Battle, data: CombatData): Array<{ a: Action; v: number }> {
  const u = current(b), st = styleOf(u, data), team = u.team;
  if (!data.styles) return [{ a: decideSimple(b, data), v: 0 }];
  // hurt and carrying something that heals: heal (every style has its line)
  const heal = u.carried.find((c) => (data.items[c.code]?.use?.heal ?? 0) > 0);
  if (heal && u.hp < u.d.maxHealth * st.healAt && !check(b, data, { type: "item", unit: u.id, code: heal.code })) {
    const kill = targets(b, u.id).some((t) => !check(b, data, { type: "attack", unit: u.id, target: t.id }) && preview(b, data, u.id, t.id).lethal);
    if (!kill) return [{ a: { type: "item", unit: u.id, code: heal.code }, v: Infinity }];
  }
  const out: Array<{ a: Action; v: number }> = [];
  for (const a of legalActions(b, data)) {
    const after = copy(b);
    apply(after, data, a);
    let v: number;
    // impatience: when nobody has landed a blow for a few rounds, a careful fighter stops waiting for the other to
    // step in first (each thinking the other will is how two of them stare at each other for ever) and goes for it
    const stalled = b.round - (b.lastHit ?? 1) >= 6;
    if (st.lookahead && !stalled && after.winner === null && current(after).team !== team) {
      // the enemy's answer: what a sensible fighter would do for itself (not simply the worst for us, which makes a
      // fighter too timid to ever close in); then how that leaves us, by our own style
      const them = current(after).team;
      let reply: Battle | null = null, rv = -Infinity;
      for (const r of legalActions(after, data)) {
        const next = copy(after);
        apply(next, data, r);
        const x = score(next, data, them, FALLBACK);
        if (x > rv) { rv = x; reply = next; }
      }
      v = score(reply ?? after, data, team, st);
    } else v = score(after, data, team, st);
    if (a.type === "end") v -= 3;   // (waiting only when nothing is better)
    // bracing when nobody can reach you next turn is a wasted turn
    if (a.type === "defend" && !b.units.some((f) => f.alive && f.team !== team && dist(f.x, f.y, u.x, u.y) <= f.d.range)) v -= 6 * (1 + Math.max(0, b.round - 8) / 8);
    out.push({ a, v });
  }
  // best first; a stable sort keeps the listed order on a tie
  return out.sort((x, y) => y.v - x.v);
}
