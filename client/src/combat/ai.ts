// Tactical combat, the NPC's decisions: one action at a time, through the same check() and apply() as the player, so
// an AI unit has exactly the player's rules, action points, stats and kit (combat/sim.ts). Deterministic: the same
// battle gives the same choice. Plain priorities for now (a later AI can score whole turns):
//   1. a blow that finishes someone, if one is in reach;
//   2. badly hurt with something to heal: heal; out of breath with something to drink and a blow to come: drink;
//   3. attack the enemy it would hurt most;
//   4. walk to a tile it can hit someone from (keeping a point to hit with), else as close as it can get;
//   5. an enemy close: defend; else end the turn.
// Energy: no blow and no step without it; short of it, it drinks (if it carries something) or rests.
import { type Action, type Battle, type CombatData, current, dist, moves, preview, targets, unit, check, walkSteps } from "./sim.js";

export function decide(b: Battle, data: CombatData): Action {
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
