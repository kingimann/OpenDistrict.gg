// Tactical combat, the simulation (owner, 2026-12-15: "chess combined with RPG combat ... entirely turn-based").
// Pure rules and state: no DOM, no drawing, no timers, no randomness. The same functions can run on the server later
// (server-authoritative combat); the page only renders what they return (combat/view.ts) and animates the events.
//
// * A battle is a square board (rules.board, 8) with blocked tiles and any number of units on teams (1v1 now; the state
//   and turn order already take NvN, player- or AI-controlled units).
// * Units act one at a time in initiative order (agility). An activation has rules.apPerTurn action points (2): a move
//   (up to the unit's move range, 8 directions), an attack (at most rules.attacksPerTurn per activation), defend or use
//   an item each cost 1. The activation ends when its points are spent or the player ends it.
// * Combat values come from the unit's stats (the player's trained stats), its equipped items and its active effects,
//   through combat.json (client/data): nothing is the same for every unit unless their stats and kit are.
// * Damage is deterministic: attack, lowered by the target's defence and armour and by defending (rules.defend); every hit takes health.

export type StatKey = "strength" | "defense" | "agility" | "endurance" | "stamina";
export const STAT_KEYS: readonly StatKey[] = ["strength", "defense", "agility", "endurance", "stamina"];
export const STAT_LABEL: Record<StatKey, string> = { strength: "Strength", defense: "Defence", agility: "Agility", endurance: "Endurance", stamina: "Stamina" };
type Stats = Partial<Record<StatKey, number>>;

export interface WeaponDef { attack: number; range: number; ability: string; abilityLabel: string; needsSight?: boolean | undefined }
export interface ItemDef {
  label: string; icon?: string | undefined; slot?: string | undefined; test?: boolean | undefined;
  armour?: number | undefined; move?: number | undefined; stats?: Stats | undefined;
  weapon?: WeaponDef | undefined;
  use?: { heal?: number | undefined; stamina?: number | undefined } | undefined;
}
export interface EffectDef { label: string; stats?: Stats | undefined; damageMult?: number | undefined }
export interface Rules {
  board: number; apPerTurn: number; movesPerTurn: number; attacksPerTurn: number;
  health: { base: number; perEndurance: number };
  // the battle's energy (from the Stamina stat): an attack and a move cost it, Rest and a new turn give it back
  stamina: { base: number; perStamina: number; regenPerTurn: number; attackCost: number; moveCost: number; restGain: number };
  attack: { base: number; perStrength: number };
  defense: { perDefense: number; perArmour: number; scale: number };
  move: { base: number; perAgility: number; max: number };
  initiative: { perAgility: number };
  defend: { damageMult: number; staminaRegen: number };
  // a shove 1 to 3 tiles back: costs[i] is the energy for i + 1 tiles (combat.json)
  push?: { costs: number[]; slamDamage: number; slamPerTile: number } | undefined;
  statLevelCap: number;
}
// How an AI fights (combat.json styles; ai.ts): what it values when it weighs a move. aggression: hurting the enemy;
// caution: its own health and not standing where it will be hit; energy: keeping its energy up; positioning: being at
// its preferred distance (kite: as far as its weapon reaches, else next to them); lookahead: think of the enemy's best
// answer before choosing (the smarter fighters); healAt: the share of health below which it heals.
export interface StyleDef {
  label: string; about: string; aggression: number; caution: number; energy: number; positioning: number;
  kite?: boolean | undefined; lookahead: boolean; healAt: number;
  // how far below its best idea a choice may be and still be picked now and then (in score points): the fight goes a
  // different way each time, never into a plainly bad move
  variety?: number | undefined;
}
export interface CombatData {
  rules: Rules; fists: WeaponDef & { label: string }; items: Record<string, ItemDef>; effects: Record<string, EffectDef>;
  styles?: Record<string, StyleDef> | undefined;
}

// What a unit brings to a battle: who it is, its stats (levels 1..100), what it wears and carries, its effects.
export interface FighterSpec {
  id: string; name: string; team: number; control: "player" | "ai";
  look: { body: number };
  stats: Record<StatKey, number>;
  equipped: string[];                              // item codes worn or held (bonuses count only for these)
  condition?: Record<string, number> | undefined;  // each worn or held thing's condition, 0 (broken) to 100 (085)
  carried: Array<{ code: string; qty: number }>;   // consumables in the pockets (each a usable action)
  effects: string[];                               // active effects (combat.json effects), e.g. starving
  style?: string | undefined;                      // how an AI unit fights (combat.json styles; ai.ts)
  health?: number | undefined;                     // health at the start (the maximum when not given)
  at: [number, number];
}

// The combat values of a unit, worked out from its spec.
export interface Derived {
  stats: Record<StatKey, number>;      // effective: trained + items + effects
  maxHealth: number; maxStamina: number; armour: number;
  attack: number; damageFactor: number; move: number; range: number; initiative: number;
  ability: string; abilityLabel: string; weaponLabel: string; needsSight: boolean;
  bonuses: Array<{ from: string; text: string }>;   // what each item and effect adds (for the UI)
}

export interface Unit {
  id: string; name: string; team: number; control: "player" | "ai"; look: { body: number };
  spec: FighterSpec; d: Derived;
  x: number; y: number; facing: number;   // facing: 0..7 on the screen (kian.ts rows), for the picture
  hp: number; stamina: number; armour: number;
  ap: number; moved: number; rested: boolean; attacks: number;
  defending: boolean; alive: boolean; surrendered: boolean;
  blows: number; hits: number;   // blows landed and taken this battle (what wears weapons and clothing, 085)
  carried: Array<{ code: string; qty: number }>;
}

export interface Battle {
  size: number; blocked: boolean[]; units: Unit[];
  order: string[]; turn: number; round: number;
  winner: number | null; log: string[];
  lastHit?: number | undefined;   // the round of the last blow that landed (the AI grows impatient without one)
  seed: number;                   // the battle's own dice: the NPCs vary their choices by it (the same seed, the same fight)
}

export type Action =
  | { type: "move"; unit: string; to: [number, number] }
  | { type: "attack"; unit: string; target: string }
  | { type: "push"; unit: string; target: string; power?: number | undefined }   // shove someone next to you 1-3 tiles straight back
  | { type: "defend"; unit: string }
  | { type: "rest"; unit: string }
  | { type: "item"; unit: string; code: string }
  | { type: "end"; unit: string }
  | { type: "surrender"; unit: string };   // the unit's whole side gives up (at any time, not only on its turn)

export type BattleEvent =
  | { t: "move"; unit: string; path: Array<[number, number]> }
  | { t: "attack"; unit: string; target: string; ability: string; damage: number; toArmour: number; toHealth: number; tired: boolean; killed: boolean }
  | { t: "defend"; unit: string }
  | { t: "push"; unit: string; target: string; to: [number, number] | null; slam: number; killed: boolean; tiles: number }
  | { t: "rest"; unit: string; energy: number }
  | { t: "item"; unit: string; code: string; heal: number; stamina: number }
  | { t: "turn"; unit: string; round: number }
  | { t: "surrender"; unit: string; team: number }
  | { t: "over"; winner: number };

// "Rook moves" but "You move": the player's own fighter is called You when not signed in
const says = (u: { name: string }, verb: string, plain = verb.replace(/es$/, "").replace(/s$/, "")): string => `${u.name} ${u.name === "You" ? plain : verb}`;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const sign = (v: number): string => (v > 0 ? `+${v}` : `${v}`);

// ---- the values of a unit

export function derive(spec: FighterSpec, data: CombatData, extraEffects: string[] = []): Derived {
  const R = data.rules;
  const add: Record<StatKey, number> = { strength: 0, defense: 0, agility: 0, endurance: 0, stamina: 0 };
  const bonuses: Derived["bonuses"] = [];
  let armour = 0, move = 0, weapon: (WeaponDef & { label: string }) | null = null;
  for (const code of spec.equipped) {
    const it = data.items[code];
    if (!it || !it.slot) continue;   // only things worn or held count, and only known ones
    // worn things give less as they wear (40 % of their bonus at the last scrap, all of it new); broken: nothing
    const cond = spec.condition?.[code] ?? 100;
    if (cond <= 0) { bonuses.push({ from: it.label, text: "broken: no use until replaced" }); continue; }
    const f = 0.4 + 0.6 * Math.min(100, cond) / 100;
    const part = (v: number): number => (v > 0 ? Math.max(1, Math.round(v * f)) : v);   // (a drawback stays whole)
    const parts: string[] = [];
    if (it.armour) { const a = part(it.armour); armour += a; parts.push(`${sign(a)} armour`); }
    if (it.move) { move += it.move; parts.push(`${sign(it.move)} move`); }
    for (const k of STAT_KEYS) if (it.stats?.[k]) { const v = part(it.stats[k]!); add[k] += v; parts.push(`${sign(v)} ${STAT_LABEL[k].toLowerCase()}`); }
    if (it.weapon && !weapon) { const at = part(it.weapon.attack); weapon = { ...it.weapon, attack: at, label: it.label }; parts.push(`${sign(at)} attack, range ${it.weapon.range}`); }
    if (cond < 100) parts.push(`${cond}% condition`);
    if (parts.length) bonuses.push({ from: it.label, text: parts.join(", ") });
  }
  for (const e of [...spec.effects, ...extraEffects]) {
    const ef = data.effects[e];
    if (!ef) continue;
    const parts: string[] = [];
    for (const k of STAT_KEYS) if (ef.stats?.[k]) { add[k] += ef.stats[k]!; parts.push(`${sign(ef.stats[k]!)} ${STAT_LABEL[k].toLowerCase()}`); }
    if (parts.length) bonuses.push({ from: ef.label, text: parts.join(", ") });
  }
  const stats = {} as Record<StatKey, number>;
  for (const k of STAT_KEYS) stats[k] = clamp(Math.round((spec.stats[k] ?? 1) + add[k]), 1, R.statLevelCap);
  const w = weapon ?? data.fists;
  return {
    stats,
    maxHealth: Math.round(R.health.base + R.health.perEndurance * stats.endurance),
    maxStamina: Math.round(R.stamina.base + R.stamina.perStamina * stats.stamina),
    armour,
    attack: Math.round(R.attack.base + R.attack.perStrength * stats.strength + w.attack),
    // defence and armour both lower every hit; armour is not a pool, so every hit hurts (owner, 2026-12-16)
    damageFactor: R.defense.scale / (R.defense.scale + R.defense.perDefense * stats.defense + (R.defense.perArmour ?? 0) * armour),
    move: clamp(R.move.base + Math.floor(R.move.perAgility * stats.agility) + move, 1, R.move.max),
    range: w.range,
    initiative: R.initiative.perAgility * stats.agility,
    ability: w.ability, abilityLabel: w.abilityLabel, weaponLabel: weapon ? weapon.label : data.fists.label,
    needsSight: !!w.needsSight,
    bonuses,
  };
}

// ---- making a battle

// `size`: the arena's side in tiles (small alleys to big warehouses; rules.board when not given).
// `seed`: the battle's dice for the NPCs' variety (a page passes a fresh one each fight; tests keep 1, a server would
// keep it to replay the fight).
export function createBattle(data: CombatData, specs: FighterSpec[], obstacles: Array<[number, number]>, size = data.rules.board, seed = 1): Battle {
  const blocked = new Array<boolean>(size * size).fill(false);
  for (const [x, y] of obstacles) if (x >= 0 && y >= 0 && x < size && y < size) blocked[y * size + x] = true;
  const units: Unit[] = specs.map((s) => {
    const d = derive(s, data);
    return {
      id: s.id, name: s.name, team: s.team, control: s.control, look: s.look, spec: s, d,
      x: s.at[0], y: s.at[1], facing: s.team === 0 ? 3 : 7,
      hp: clamp(Math.round(s.health ?? d.maxHealth), 1, d.maxHealth), stamina: d.maxStamina, armour: d.armour,
      ap: 0, moved: 0, rested: false, attacks: 0, blows: 0, hits: 0, defending: false, alive: true, surrendered: false, carried: s.carried.filter((c) => c.qty > 0 && data.items[c.code]?.use).map((c) => ({ ...c })),
    };
  });
  for (const u of units) blocked[u.y * size + u.x] = false;   // never a unit standing in a wall
  // initiative: the more agile first; on a tie, the lower team (the player's side), then the order given
  const order = units.map((u, i) => ({ u, i })).sort((a, b) => b.u.d.initiative - a.u.d.initiative || a.u.team - b.u.team || a.i - b.i).map((o) => o.u.id);
  const b: Battle = { size, blocked, units, order, turn: 0, round: 1, winner: null, log: [], seed: Math.floor(seed) >>> 0 };
  const first = unit(b, order[0]!);
  b.log.push(`Round 1. ${first.name} ${first.name === "You" ? "go" : "goes"} first.`);
  startTurn(b, data);
  return b;
}

export const unit = (b: Battle, id: string): Unit => b.units.find((u) => u.id === id)!;
export const current = (b: Battle): Unit => unit(b, b.order[b.turn]!);
const at = (b: Battle, x: number, y: number): Unit | undefined => b.units.find((u) => u.alive && u.x === x && u.y === y);
const inside = (b: Battle, x: number, y: number): boolean => x >= 0 && y >= 0 && x < b.size && y < b.size;
export const isBlocked = (b: Battle, x: number, y: number): boolean => !inside(b, x, y) || b.blocked[y * b.size + x]!;
// Chebyshev distance: a king's moves (diagonals count as one step)
export const dist = (ax: number, ay: number, bx: number, by: number): number => Math.max(Math.abs(ax - bx), Math.abs(ay - by));

function startTurn(b: Battle, data: CombatData): void {
  const u = current(b);
  u.ap = data.rules.apPerTurn;
  u.attacks = 0;
  u.moved = 0;
  u.rested = false;
  u.defending = false;   // defending lasts until the unit's own next turn
  u.stamina = Math.min(u.d.maxStamina, u.stamina + data.rules.stamina.regenPerTurn);
}

// ---- what a unit can do

// The tiles a unit can walk to this activation, each with its path: up to its move range in steps of one tile in any
// of eight directions, never through a wall or anyone, and never cutting the corner of a wall. None once it has made
// its moves for the turn (rules.movesPerTurn; `limit` is passed by the rules, the AI asks without it to plan).
export function moves(b: Battle, id: string, limit = Infinity): Map<string, Array<[number, number]>> {
  const u = unit(b, id);
  const out = new Map<string, Array<[number, number]>>();
  if (u.moved >= limit || (limit !== Infinity && u.rested)) return out;   // (no walking after resting this turn)
  const seen = new Map<string, number>([[`${u.x},${u.y}`, 0]]);
  let frontier: Array<{ x: number; y: number; path: Array<[number, number]> }> = [{ x: u.x, y: u.y, path: [] }];
  for (let step = 1; step <= u.d.move && frontier.length; step++) {
    const next: typeof frontier = [];
    for (const f of frontier) {
      // straight steps first, so a straight path is preferred to a zigzag of the same length
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as Array<[number, number]>) {
        const x = f.x + dx, y = f.y + dy, k = `${x},${y}`;
        if (seen.has(k) || isBlocked(b, x, y) || at(b, x, y)) continue;
        if (dx && dy && (isBlocked(b, f.x + dx, f.y) || isBlocked(b, f.x, f.y + dy))) continue;   // no corner cutting
        seen.set(k, step);
        const path: Array<[number, number]> = [...f.path, [x, y]];
        out.set(k, path);
        next.push({ x, y, path });
      }
    }
    frontier = next;
  }
  return out;
}

// Steps from one tile to another on foot (8 directions, round walls, no corner cutting; other people in the way
// count as walls, except whoever stands on the goal): Infinity when there is no way.
export function walkSteps(b: Battle, fx: number, fy: number, tx: number, ty: number): number {
  if (fx === tx && fy === ty) return 0;
  const seen = new Set<string>([`${fx},${fy}`]);
  let frontier: Array<[number, number]> = [[fx, fy]];
  for (let step = 1; frontier.length && step <= b.size * b.size; step++) {
    const next: Array<[number, number]> = [];
    for (const [x0, y0] of frontier) for (const [dx, dy] of DIRS) {
      const x = x0 + dx, y = y0 + dy, k = `${x},${y}`;
      if (seen.has(k) || isBlocked(b, x, y)) continue;
      if (dx && dy && (isBlocked(b, x0 + dx, y0) || isBlocked(b, x0, y0 + dy))) continue;
      if (x === tx && y === ty) return step;
      if (at(b, x, y)) continue;
      seen.add(k); next.push([x, y]);
    }
    frontier = next;
  }
  return Infinity;
}
const DIRS: Array<[number, number]> = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

// A clear line from one tile to another (no wall on the tiles between), for weapons that need to see.
export function sight(b: Battle, x0: number, y0: number, x1: number, y1: number): boolean {
  const n = dist(x0, y0, x1, y1);
  for (let i = 1; i < n; i++) {
    const x = Math.round(x0 + (x1 - x0) * i / n), y = Math.round(y0 + (y1 - y0) * i / n);
    if (isBlocked(b, x, y)) return false;
  }
  return true;
}

// The enemies a unit could attack from where it stands.
export function targets(b: Battle, id: string): Unit[] {
  const u = unit(b, id);
  return b.units.filter((t) => t.alive && t.team !== u.team && dist(u.x, u.y, t.x, t.y) <= u.d.range
    && (!u.d.needsSight || sight(b, u.x, u.y, t.x, t.y)));
}

export interface Preview { damage: number; toArmour: number; toHealth: number; hpAfter: number; armourAfter: number; lethal: boolean; tired: boolean; staminaCost: number }
// What an attack would do, worked out exactly as apply() will (damage is deterministic).
export function preview(b: Battle, data: CombatData, id: string, targetId: string): Preview {
  const u = unit(b, id), t = unit(b, targetId), R = data.rules;
  const tired = false;   // (no tired blows any more: without the energy there is no blow, check() says so)
  let raw = u.d.attack * t.d.damageFactor;
  if (t.defending) raw *= R.defend.damageMult;
  const damage = Math.max(1, Math.round(raw));
  const toArmour = 0, toHealth = damage;   // (armour lowers the hit in damageFactor; it soaks nothing whole)
  return { damage, toArmour, toHealth, hpAfter: Math.max(0, t.hp - toHealth), armourAfter: t.armour - toArmour, lethal: t.hp - toHealth <= 0, tired, staminaCost: R.stamina.attackCost };
}

// Where a push of `power` tiles would send them (straight away from the pusher, tile by tile), and, when a wall,
// cover or someone stops them short, the slam they take (rules.push.slamDamage plus slamPerTile for each tile of push
// left over; less when they are defending). to is null when they do not move at all.
export interface PushPreview { to: [number, number] | null; tiles: number; slam: number; into: string; lethal: boolean }
export function pushPreview(b: Battle, data: CombatData, id: string, targetId: string, power = 1): PushPreview {
  const u = unit(b, id), t = unit(b, targetId), P = data.rules.push;
  const dx = Math.sign(t.x - u.x), dy = Math.sign(t.y - u.y);
  let x = t.x, y = t.y, tiles = 0, into = "";
  for (let i = 0; i < power; i++) {
    const nx = x + dx, ny = y + dy;
    const other = b.units.find((o) => o.alive && o.id !== t.id && o.x === nx && o.y === ny);
    const wall = nx < 0 || ny < 0 || nx >= b.size || ny >= b.size;
    if (wall || isBlocked(b, nx, ny) || other) { into = wall ? "the wall" : other ? (other.name === "You" ? "you" : other.name) : "the cover"; break; }
    x = nx; y = ny; tiles++;
  }
  const left = power - tiles;
  const slam = left > 0 ? Math.max(1, Math.round(((P?.slamDamage ?? 0) + (P?.slamPerTile ?? 0) * (left - 1)) * (t.defending ? data.rules.defend.damageMult : 1))) : 0;
  return { to: tiles ? [x, y] : null, tiles, slam, into, lethal: slam > 0 && t.hp - slam <= 0 };
}

// Why an action cannot be done now, or null when it can.
export function check(b: Battle, data: CombatData, a: Action): string | null {
  if (b.winner !== null) return "the battle is over";
  const u = b.units.find((x) => x.id === a.unit);
  if (!u || !u.alive) return "no such fighter";
  if (a.type === "surrender") return null;
  if (current(b).id !== u.id) return "it is not their turn";
  if (a.type === "end") return null;
  if (u.ap < 1) return "no action points left";
  if (a.type === "move") {
    if (u.moved >= data.rules.movesPerTurn) return "already moved this turn";
    if (u.rested) return "you rested this turn: no moving";
    if (u.stamina < data.rules.stamina.moveCost) return "not enough energy to move: rest first";
    if (!moves(b, u.id).has(`${a.to[0]},${a.to[1]}`)) return "cannot move there";
  } else if (a.type === "attack") {
    if (u.attacks >= data.rules.attacksPerTurn) return "already attacked this turn";
    if (u.stamina < data.rules.stamina.attackCost) return "not enough energy to attack: rest first";
    if (!targets(b, u.id).some((t) => t.id === a.target)) return "no target there";
  } else if (a.type === "push") {
    const P = data.rules.push;
    if (!P) return "no pushing here";
    const t = b.units.find((x) => x.id === a.target);
    if (!t || !t.alive || t.team === u.team) return "push whom?";
    if (dist(u.x, u.y, t.x, t.y) !== 1) return "get next to them to push";
    const pw = a.power ?? 1;
    if (!Number.isInteger(pw) || pw < 1 || pw > P.costs.length) return "push how hard?";
    if (u.stamina < P.costs[pw - 1]!) return `not enough energy for that push: ${P.costs[pw - 1]} needed`;
  } else if (a.type === "rest") {
    // resting takes the whole turn (owner, 2026-12-16): not after moving, attacking, defending or an item, and it ends
    // the turn
    if (u.moved > 0) return "you moved this turn: no resting";
    if (u.ap < data.rules.apPerTurn) return "resting takes your whole turn";
    if (u.stamina >= u.d.maxStamina) return "you are not tired";
  } else if (a.type === "item") {
    if (!u.carried.some((c) => c.code === a.code && c.qty > 0)) return "not carrying that";
    // nothing to gain from it now (full health for a bandage, full energy for a drink): not wasted
    const use = data.items[a.code]?.use;
    if (!((use?.heal ?? 0) > 0 && u.hp < u.d.maxHealth) && !((use?.stamina ?? 0) > 0 && u.stamina < u.d.maxStamina)) return "that would do nothing now";
  }
  return null;
}

// Does an action: changes the battle and returns what happened, in order (for the animation and the history).
// Spending the last action point ends the activation by itself.
export function apply(b: Battle, data: CombatData, a: Action): BattleEvent[] {
  const why = check(b, data, a);
  if (why) throw new Error(why);
  const u = unit(b, a.unit), ev: BattleEvent[] = [];
  if (a.type === "surrender") {
    for (const x of b.units) if (x.team === u.team && x.alive) { x.alive = false; x.surrendered = true; x.defending = false; }
    ev.push({ t: "surrender", unit: u.id, team: u.team });
    b.log.push(`${u.name === "You" ? "You surrender" : `${u.name} surrenders`}.`);
    const won = winner(b);
    if (won !== null) { b.winner = won; ev.push({ t: "over", winner: won }); b.log.push(won === 0 ? "Victory." : "Defeat."); }
    else if (!current(b).alive) ev.push(...nextTurn(b, data));
    return ev;
  }
  if (a.type === "end") {
    b.log.push(`${says(u, "ends")} the turn.`);
    return [...ev, ...nextTurn(b, data)];
  }
  if (a.type === "move") {
    const path = moves(b, u.id).get(`${a.to[0]},${a.to[1]}`)!;
    const [lx, ly] = path.length > 1 ? path[path.length - 2]! : [u.x, u.y];
    u.facing = facingOf(a.to[0] - lx, a.to[1] - ly, u.facing);
    u.x = a.to[0]; u.y = a.to[1];
    u.ap -= 1; u.moved += 1;
    u.stamina -= data.rules.stamina.moveCost;
    ev.push({ t: "move", unit: u.id, path });
    b.log.push(`${says(u, "moves")} ${path.length} tile${path.length === 1 ? "" : "s"}.`);
  } else if (a.type === "attack") {
    const t = unit(b, a.target), p = preview(b, data, u.id, t.id);
    u.facing = facingOf(t.x - u.x, t.y - u.y, u.facing);
    t.facing = facingOf(u.x - t.x, u.y - t.y, t.facing);
    u.stamina -= p.staminaCost;
    t.armour = p.armourAfter;
    t.hp = p.hpAfter;
    u.ap -= 1; u.attacks += 1;
    u.blows += 1; t.hits += 1;
    b.lastHit = b.round;
    if (t.hp <= 0) { t.alive = false; t.defending = false; }
    ev.push({ t: "attack", unit: u.id, target: t.id, ability: u.d.ability, damage: p.damage, toArmour: p.toArmour, toHealth: p.toHealth, tired: p.tired, killed: !t.alive });
    const verb = u.d.abilityLabel.toLowerCase();
    b.log.push(`${says(u, verb + (verb.endsWith("h") ? "es" : "s"), verb)} ${t.name === "You" ? "you" : t.name} for ${p.damage}${p.toArmour ? ` (${p.toArmour} on armour)` : ""}${p.tired ? ", tired" : ""}.${t.alive ? "" : ` ${t.name === "You" ? "You are" : `${t.name} is`} down.`}`);
  } else if (a.type === "push") {
    const pw = a.power ?? 1, t = unit(b, a.target), p = pushPreview(b, data, u.id, t.id, pw);
    u.facing = facingOf(t.x - u.x, t.y - u.y, u.facing);
    u.stamina -= data.rules.push!.costs[pw - 1]!;
    u.ap -= 1;
    if (p.to) { t.x = p.to[0]; t.y = p.to[1]; }
    if (p.slam) { t.hits += 1; t.hp = Math.max(0, t.hp - p.slam); if (t.hp <= 0) { t.alive = false; t.defending = false; } b.lastHit = b.round; }
    ev.push({ t: "push", unit: u.id, target: t.id, to: p.to, slam: p.slam, killed: !t.alive, tiles: p.tiles });
    const them = t.name === "You" ? "you" : t.name;
    const back = p.tiles ? `${p.tiles} tile${p.tiles === 1 ? "" : "s"} back` : "";
    b.log.push(!p.slam ? `${says(u, "pushes", "push")} ${them} ${back}.`
      : `${says(u, "shoves", "shove")} ${them} ${back ? back + " " : ""}into ${p.into}: ${p.slam} damage.${t.alive ? "" : ` ${t.name === "You" ? "You are" : `${t.name} is`} down.`}`);
  } else if (a.type === "rest") {
    const got = Math.min(data.rules.stamina.restGain, u.d.maxStamina - u.stamina);
    u.stamina += got;
    u.ap = 0; u.rested = true;   // (the turn ends below)
    ev.push({ t: "rest", unit: u.id, energy: got });
    b.log.push(`${says(u, "catches", "catch")} ${u.name === "You" ? "your" : "their"} breath: +${got} energy.`);
  } else if (a.type === "defend") {
    u.defending = true;
    u.stamina = Math.min(u.d.maxStamina, u.stamina + data.rules.defend.staminaRegen);
    u.ap -= 1;
    ev.push({ t: "defend", unit: u.id });
    b.log.push(`${says(u, "braces", "brace")} to defend.`);
  } else if (a.type === "item") {
    const c = u.carried.find((x) => x.code === a.code)!, def = data.items[a.code]!;
    const heal = Math.min(def.use?.heal ?? 0, u.d.maxHealth - u.hp), sta = Math.min(def.use?.stamina ?? 0, u.d.maxStamina - u.stamina);
    u.hp += heal; u.stamina += sta;
    c.qty -= 1;
    if (c.qty <= 0) u.carried = u.carried.filter((x) => x.qty > 0);
    u.ap -= 1;
    ev.push({ t: "item", unit: u.id, code: a.code, heal, stamina: sta });
    b.log.push(`${says(u, "uses", "use")} ${def.label.toLowerCase()}${heal ? `: +${heal} health` : ""}${sta ? `${heal ? "," : ":"} +${sta} energy` : ""}.`);
  }
  const won = winner(b);
  if (won !== null) {
    b.winner = won;
    ev.push({ t: "over", winner: won });
    b.log.push(won === 0 ? "Victory." : "Defeat.");
    return ev;
  }
  if (u.ap <= 0) ev.push(...nextTurn(b, data));
  return ev;
}

function winner(b: Battle): number | null {
  const teams = new Set(b.units.filter((u) => u.alive).map((u) => u.team));
  return teams.size === 1 ? [...teams][0]! : null;
}

function nextTurn(b: Battle, data: CombatData): BattleEvent[] {
  for (let k = 0; k < b.order.length; k++) {
    b.turn += 1;
    if (b.turn >= b.order.length) { b.turn = 0; b.round += 1; b.log.push(`Round ${b.round}.`); }
    if (current(b).alive) break;
  }
  startTurn(b, data);
  return [{ t: "turn", unit: current(b).id, round: b.round }];
}

// One of the 8 screen directions for a step on the board (the board is drawn 2:1 like the rooms: +x is down-right,
// +y down-left). Rows as kian.ts: S, SE, E, NE, N, NW, W, SW.
export function facingOf(dx: number, dy: number, keep: number): number {
  const sx = dx - dy, sy = (dx + dy) / 2;
  if (!sx && !sy) return keep;
  return (Math.round(Math.atan2(sx, sy) / (Math.PI / 4)) + 8) % 8;
}
