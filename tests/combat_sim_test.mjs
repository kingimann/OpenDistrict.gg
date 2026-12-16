// Tactical combat rules (client/src/combat/sim.ts, ai.ts), run on the built client: node tests/combat_sim_test.mjs
// (after tools/build_client.sh). No browser: the simulation has no DOM.
import { readFileSync } from 'node:fs';
const sim = await import('../client/dist/combat/sim.js');
const { decide, decideSimple, legalActions } = await import('../client/dist/combat/ai.js');
const data = JSON.parse(readFileSync(new URL('../client/data/combat.json', import.meta.url)));
let pass = 0, fail = 0;
const ok = (got, want, name) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { pass++; console.log('  pass ', name); } else { fail++; console.log('  FAIL ', name, 'got', g, 'want', w); } };
const spec = (o) => ({ id: 'a', name: 'A', team: 0, control: 'player', look: { body: 0 }, stats: { strength: 10, defense: 10, agility: 10, endurance: 10, stamina: 10 }, equipped: [], carried: [], effects: [], at: [1, 6], ...o });

// values come from stats, equipment and effects
const base = sim.derive(spec({}), data);
ok([base.maxHealth, base.attack, base.move, base.armour, base.range], [54, 10, 1, 0, 1], 'bare fists: health and attack from stats, one tile a move');
const kit = sim.derive(spec({ equipped: ['baseball_bat', 'jacket', 'sneakers'] }), data);
ok([kit.attack, kit.armour, kit.move, kit.weaponLabel, kit.ability], [20, 9, 1, 'Baseball bat', 'swing'], 'a bat adds attack and an ability, a jacket armour; still one tile a move');
ok(sim.derive(spec({ carried: [{ code: 'baseball_bat', qty: 1 }] }), data).attack, 10, 'a weapon only carried, not held, gives nothing');
ok(sim.derive(spec({ stats: { strength: 60, defense: 10, agility: 10, endurance: 60, stamina: 10 } }), data).maxHealth > base.maxHealth, true, 'trained endurance gives more health');
ok(sim.derive(spec({ effects: ['starving'] }), data).stats.strength, 1, 'starving takes strength away');
ok(sim.derive(spec({ equipped: ['slingshot'] }), data).range, 4, 'a slingshot reaches 4 tiles');

// a battle: initiative, AP, moves, blocking, the attack rules, the turn passing by itself
const mk = (o1 = {}, o2 = {}, obst = []) => sim.createBattle(data, [spec(o1), spec({ id: 'b', name: 'B', team: 1, control: 'ai', at: [6, 1], ...o2 })], obst);
let b = mk({ stats: { strength: 10, defense: 10, agility: 30, endurance: 10, stamina: 10 } });
ok([sim.current(b).id, sim.current(b).ap], ['a', 1], 'the more agile goes first, with one action (rules.apPerTurn 1)');
ok([...sim.moves(b, 'a').keys()].sort(), ['0,5', '0,6', '0,7', '1,5', '1,7', '2,5', '2,6', '2,7'], 'a move is one tile, in any of 8 directions');
ok(sim.moves(b, 'a').has('3,6'), false, 'two tiles away is not one move');
b = mk({}, {}, [[2, 6]]);
ok(sim.moves(b, 'a').has('2,6'), false, 'cannot walk into a wall');
b = mk();
const mv = sim.apply(b, data, { type: 'move', unit: 'a', to: [2, 6] });
ok([sim.unit(b, 'a').x, mv.at(-1).t, sim.current(b).id], [2, 'turn', 'b'], 'one move ends the turn (one action a turn)');
ok(sim.check(b, data, { type: 'move', unit: 'a', to: [3, 6] }), 'it is not their turn', 'no second move');
b = mk();
ok(sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' }), 'no target there', 'cannot hit someone out of reach');
const ev = sim.apply(b, data, { type: 'defend', unit: 'a' });
ok([ev.at(-1).t, sim.current(b).id, sim.current(b).ap], ['turn', 'b', 1], 'defending ends the turn too');
// adjacent: deterministic damage, preview = result, one attack per activation, defend halves
b = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3], equipped: ['jacket'] });
const pv = sim.preview(b, data, 'a', 'b');
const before = { hp: sim.unit(b, 'b').hp, ar: sim.unit(b, 'b').armour };
const e2 = sim.apply(b, data, { type: 'attack', unit: 'a', target: 'b' });
ok([e2[0].damage, sim.unit(b, 'b').hp, sim.unit(b, 'b').armour], [pv.damage, pv.hpAfter, pv.armourAfter], 'the preview is exactly what happens');
ok([pv.toArmour, pv.toHealth > 0], [0, true], 'every hit takes health (armour does not soak it)');
const bare = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3] });
ok(sim.preview(bare, data, 'a', 'b').damage > pv.damage, true, 'armour lowers the damage of each hit');
ok([sim.current(b).id, sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' })], ['b', 'it is not their turn'], 'an attack ends the turn');
const b2 = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3] }), b3 = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3] });
sim.unit(b3, 'b').defending = true;
ok(sim.preview(b3, data, 'a', 'b').damage, Math.max(1, Math.round(sim.preview(b2, data, 'a', 'b').damage * data.rules.defend.damageMult)), 'defending cuts the damage (rules.defend)');
// the NPC walks round a crate in its way (the straight line would not get shorter)
b = sim.createBattle(data, [spec({ at: [2, 5], control: 'ai' }), spec({ id: 'b', name: 'B', team: 1, control: 'ai', at: [5, 2] })], [[3, 2], [4, 5], [2, 4], [5, 3]]);
while (sim.current(b).id !== 'b') sim.apply(b, data, { type: 'end', unit: sim.current(b).id });
const from = [sim.unit(b, 'b').x, sim.unit(b, 'b').y];
const step = (() => { for (let k = 0; k < 4 && sim.current(b).id === 'b'; k++) { const a = decide(b, data); sim.apply(b, data, a); if (a.type === 'move') return a.to; } return null; })();
ok(step !== null && sim.walkSteps(b, step[0], step[1], 2, 5) < sim.walkSteps(b, from[0], from[1], 2, 5) + 0, true, 'the NPC steps round the crate, nearer on foot');
// energy: a move and an attack cost it; without it there is no move and no blow; Rest gives it back
const E = data.rules.stamina;
b = mk({ at: [3, 3] }, { at: [4, 3] });
const e0 = sim.unit(b, 'a').stamina;
sim.apply(b, data, { type: 'attack', unit: 'a', target: 'b' });
ok(sim.unit(b, 'a').stamina, e0 - E.attackCost, 'an attack costs energy');
b = mk({ at: [3, 3] }, { at: [5, 3] });
sim.apply(b, data, { type: 'move', unit: 'a', to: [4, 4] });
ok(sim.unit(b, 'a').stamina, sim.unit(b, 'a').d.maxStamina - E.moveCost, 'a move costs energy');
b = mk({ at: [3, 3] }, { at: [4, 3] }); sim.unit(b, 'a').stamina = E.attackCost - 1;
ok([sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' }), sim.check(b, data, { type: 'move', unit: 'a', to: [3, 4] }) === null],
  ['not enough energy to attack: rest first', true], 'too tired to hit (a step still possible)');
sim.unit(b, 'a').stamina = E.moveCost - 1;
ok(sim.check(b, data, { type: 'move', unit: 'a', to: [3, 4] }), 'not enough energy to move: rest first', 'too tired to walk');
sim.apply(b, data, { type: 'rest', unit: 'a' });
ok(sim.unit(b, 'a').stamina, E.moveCost - 1 + E.restGain, 'Rest gives energy back (the next turn adds its own)');
b = mk({ at: [3, 3] }, { at: [4, 3] });
let blows = 0;
for (let k = 0; k < 20; k++) { const u = sim.current(b); if (u.id === 'a') { if (!sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' })) { sim.apply(b, data, { type: 'attack', unit: 'a', target: 'b' }); blows++; } else sim.apply(b, data, { type: 'end', unit: 'a' }); } else sim.apply(b, data, { type: 'end', unit: 'b' }); if (b.winner !== null) break; }
ok(blows < 10, true, `no spamming: without resting, ${blows} blows in 10 turns`);
// no wasting an item that would do nothing
ok(sim.check(mk({ carried: [{ code: 'bandage', qty: 1 }] }), data, { type: 'item', unit: 'a', code: 'bandage' }), 'that would do nothing now', 'no bandage at full health');
// no resting at full energy
ok(sim.check(mk(), data, { type: 'rest', unit: 'a' }), 'you are not tired', 'no resting when energy is full');
// a turn has a move or a rest, not both
b = mk({ at: [3, 3] }, { at: [6, 6] }); sim.unit(b, 'a').stamina = 20;
sim.apply(b, data, { type: 'move', unit: 'a', to: [3, 4] });
ok(sim.check(b, data, { type: 'rest', unit: 'a' }), 'it is not their turn', 'no resting after a move (the move ended the turn)');
b = mk({ at: [3, 3] }, { at: [6, 6] }); sim.unit(b, 'a').stamina = 20;
const re = sim.apply(b, data, { type: 'rest', unit: 'a' });
ok([re.map((e) => e.t), sim.current(b).id], [['rest', 'turn'], 'b'], 'resting ends the turn');
b = mk({ at: [3, 3] }, { at: [4, 3] }); sim.unit(b, 'a').stamina = 40;
sim.apply(b, data, { type: 'defend', unit: 'a' });
ok(sim.check(b, data, { type: 'rest', unit: 'a' }), 'it is not their turn', 'no resting after defending (it ended the turn)');
b = mk({ at: [3, 3] }, { at: [4, 3] }); sim.unit(b, 'a').stamina = 40;
sim.apply(b, data, { type: 'attack', unit: 'a', target: 'b' });
ok(sim.check(b, data, { type: 'rest', unit: 'a' }), 'it is not their turn', 'no resting after attacking (it ended the turn)');
// the NPC rests when it is out of breath next to someone
b = mk({ at: [3, 3] }, { at: [4, 3] });
while (sim.current(b).id !== 'b') sim.apply(b, data, { type: 'end', unit: sim.current(b).id });
sim.unit(b, 'b').stamina = 0;
ok(decide(b, data).type, 'rest', 'the NPC rests when too tired to hit');
// items
b = mk({ carried: [{ code: 'bandage', qty: 1 }] }); sim.unit(b, 'a').hp = 20;
sim.apply(b, data, { type: 'item', unit: 'a', code: 'bandage' });
ok([sim.unit(b, 'a').hp, sim.unit(b, 'a').carried.length], [35, 0], 'a bandage heals 15 and is used up');
// surrender: at any time, the side that gives up loses
b = mk();
while (sim.current(b).id !== 'b') sim.apply(b, data, { type: 'end', unit: sim.current(b).id });
const se = sim.apply(b, data, { type: 'surrender', unit: 'a' });
ok([se.map((e) => e.t), b.winner, sim.unit(b, 'a').surrendered], [['surrender', 'over'], 1, true], 'surrendering (even on their turn) loses the fight');
ok(sim.check(b, data, { type: 'end', unit: 'b' }), 'the battle is over', 'nothing more after a surrender');
// the NPC plays by the same rules to the end
for (const [o, name] of [['thug', 'thug'], ['bruiser', 'bruiser'], ['slinger', 'slingshot']]) {
  const op = data.opponents[o];
  b = sim.createBattle(data, [spec({ control: 'ai', equipped: ['hoodie', 'jeans', 'pipe'], carried: [{ code: 'bandage', qty: 1 }] }), spec({ id: 'b', name: op.name, team: 1, control: 'ai', at: [6, 1], stats: op.stats, equipped: op.equipped, carried: op.carried })], [[3, 2], [4, 5], [2, 4]]);
  let steps = 0;
  while (b.winner === null && steps < 500) { sim.apply(b, data, decide(b, data)); steps++; }
  ok(b.winner !== null, true, `two NPCs fight to the end (vs ${name}: team ${b.winner} wins in ${b.round} rounds)`);
}
// ---- play styles and the smarter NPC
const LAYS = [[[3, 2], [4, 5], [2, 4], [5, 3], [6, 6]], [[3, 3], [4, 3], [1, 2], [6, 5], [5, 6]], [[2, 2], [2, 5], [5, 2], [5, 5], [3, 4], [4, 3]], []];
const fighter = (id, team, style, at, kit = ['hoodie', 'jeans', 'pipe']) => spec({ id, name: id, team, control: 'ai', style, at, equipped: kit, carried: [{ code: 'bandage', qty: 1 }, { code: 'water', qty: 1 }] });
// play a fight: `brainA` for team 0, `brainB` for team 1
function fight(sa, sb, lay, brainA, brainB, swap = false) {
  // (both sides the same kit; a kiter's match is fought with slingshots, the weapon the style is for)
  const kit = sa === 'kiter' || sb === 'kiter' ? ['hoodie', 'jeans', 'slingshot'] : undefined;
  const A = fighter('A', 0, sa, swap ? [6, 1] : [1, 6], kit), B = fighter('B', 1, sb, swap ? [1, 6] : [6, 1], kit);
  const bt = sim.createBattle(data, [A, B], lay);
  let n = 0;
  while (bt.winner === null && n < 400) { const u = sim.current(bt); sim.apply(bt, data, (u.team === 0 ? brainA : brainB)(bt, data)); n++; }
  return { winner: bt.winner, rounds: bt.round };
}
for (const style of Object.keys(data.styles)) {
  let wins = 0, losses = 0, draws = 0, rounds = 0;
  for (const lay of LAYS) for (const swap of [false, true]) {
    const r1 = fight(style, null, lay, decide, decideSimple, swap); r1.winner === 0 ? wins++ : r1.winner === 1 ? losses++ : draws++; rounds += r1.rounds;
    const r2 = fight(null, style, lay, decideSimple, decide, swap); r2.winner === 1 ? wins++ : r2.winner === 0 ? losses++ : draws++; rounds += r2.rounds;
  }
  console.log(`      ${style}: vs the simple NPC, same kit: ${wins} won, ${losses} lost, ${draws} unfinished, ${(rounds / 16).toFixed(1)} rounds a fight`);
  if (['tactician', 'defender', 'kiter'].includes(style)) ok(wins > losses, true, `the ${style} beats the simple NPC more often than not`);
  ok(draws, 0, `the ${style}'s fights all end`);
}
// a style changes what the NPC does in the same spot
{
  const at = (style, kit) => { const bt = sim.createBattle(data, [spec({ at: [3, 3] }), fighter('B', 1, style, [3, 5], kit)], []); while (sim.current(bt).id !== 'B') sim.apply(bt, data, { type: 'end', unit: sim.current(bt).id }); return { bt, a: decide(bt, data) }; };
  const br = at('brawler').a, ki = at('kiter', ['hoodie', 'jeans', 'slingshot']).a;
  ok(br.type === 'move' && br.to[1] < 5, true, 'a brawler two tiles off closes in');
  ok(ki.type === 'attack', true, 'a kiter in range shoots instead of closing in');
  const { bt: low } = at('coward'); sim.unit(low, 'B').hp = Math.round(sim.unit(low, 'B').d.maxHealth * 0.5);
  ok(decide(low, data).type, 'item', 'a coward at half health patches itself up');
}
// it never picks something the rules forbid, and it is quick
{
  let bad = 0, worst = 0;
  for (const style of Object.keys(data.styles)) for (const lay of LAYS) {
    const bt = sim.createBattle(data, [fighter('A', 0, style, [1, 6]), fighter('B', 1, style, [6, 1])], lay);
    for (let k = 0; k < 60 && bt.winner === null; k++) { const t0 = performance.now(); const a = decide(bt, data); worst = Math.max(worst, performance.now() - t0); if (sim.check(bt, data, a)) { bad++; break; } sim.apply(bt, data, a); }
  }
  ok(bad, 0, 'every choice is allowed by the rules');
  ok(worst < 150, true, `quick enough (slowest choice ${worst.toFixed(1)} ms)`);
}
// ---- push: one tile straight back; into a wall, cover or someone: a slam
{
  const PU = data.rules.push;
  let bt = mk({ at: [3, 3] }, { at: [4, 3] });
  const e0 = sim.unit(bt, 'a').stamina, hp0 = sim.unit(bt, 'b').hp;
  ok(sim.pushPreview(bt, data, 'a', 'b').to, [5, 3], 'a push sends them one tile straight back');
  const pe = sim.apply(bt, data, { type: 'push', unit: 'a', target: 'b' });
  ok([sim.unit(bt, 'b').x, sim.unit(bt, 'b').hp, sim.unit(bt, 'a').stamina, pe.at(-1).t], [5, hp0, e0 - PU.costs[0], 'turn'], 'pushed back, unhurt; it costs energy and ends the turn');
  bt = mk({ at: [3, 3] }, { at: [4, 4] });
  ok(sim.pushPreview(bt, data, 'a', 'b').to, [5, 5], 'diagonally too');
  bt = mk({ at: [6, 3] }, { at: [7, 3] });
  const pw = sim.pushPreview(bt, data, 'a', 'b');
  sim.apply(bt, data, { type: 'push', unit: 'a', target: 'b' });
  ok([pw.to, pw.into, sim.unit(bt, 'b').x, sim.unit(bt, 'b').hp], [null, 'the wall', 7, hp0 - PU.slamDamage], 'against the wall: they slam into it');
  // harder pushes go farther and cost more
  bt = mk({ at: [1, 3] }, { at: [2, 3] });
  ok([1, 2, 3].map((pw) => sim.pushPreview(bt, data, 'a', 'b', pw).to), [[3, 3], [4, 3], [5, 3]], 'a push of 1, 2 or 3 tiles');
  sim.apply(bt, data, { type: 'push', unit: 'a', target: 'b', power: 3 });
  ok([sim.unit(bt, 'b').x, sim.unit(bt, 'a').stamina], [5, e0 - PU.costs[2]], 'the hardest push costs the most energy');
  // cut short by the wall: they stop at it and slam, harder the more push was left
  bt = mk({ at: [4, 3] }, { at: [5, 3] });
  const p3 = sim.pushPreview(bt, data, 'a', 'b', 3);
  ok([p3.to, p3.tiles, p3.slam, p3.into], [[7, 3], 2, PU.slamDamage, 'the wall'], 'three tiles of push, two of room: two back, then a slam');
  bt = mk({ at: [6, 3] }, { at: [7, 3] });
  ok(sim.pushPreview(bt, data, 'a', 'b', 3).slam, PU.slamDamage + 2 * PU.slamPerTile, 'no room at all: the full push goes into the slam');
  bt = mk({ at: [3, 3] }, { at: [4, 3] }); sim.unit(bt, 'a').stamina = PU.costs[1];
  ok([sim.check(bt, data, { type: 'push', unit: 'a', target: 'b', power: 2 }), sim.check(bt, data, { type: 'push', unit: 'a', target: 'b', power: 3 })], [null, `not enough energy for that push: ${PU.costs[2]} needed`], 'only the pushes you have the energy for');
  bt = mk({ at: [3, 3] }, { at: [4, 3] }, [[5, 3]]);
  ok(sim.pushPreview(bt, data, 'a', 'b').into, 'the cover', 'into cover: a slam too');
  bt = mk({ at: [3, 3] }, { at: [5, 3] });
  ok(sim.check(bt, data, { type: 'push', unit: 'a', target: 'b' }), 'get next to them to push', 'only someone next to you');
  bt = mk({ at: [3, 3] }, { at: [4, 3] }); sim.unit(bt, 'a').stamina = PU.costs[0] - 1;
  ok(sim.check(bt, data, { type: 'push', unit: 'a', target: 'b' }), `not enough energy for that push: ${PU.costs[0]} needed`, 'not without the energy');
  // the NPC uses it when it is the right thing: too tired to hit (12 energy: a blow costs 15, a push 10) and its enemy
  // against the wall on 5 health: the slam finishes them
  bt = sim.createBattle(data, [spec({ at: [7, 3] }), fighter('B', 1, 'brawler', [6, 3])], []);
  while (sim.current(bt).id !== 'B') sim.apply(bt, data, { type: 'end', unit: sim.current(bt).id });
  sim.unit(bt, 'B').stamina = 12; sim.unit(bt, 'a').hp = 5;
  ok([decide(bt, data).type, decide(bt, data).target], ['push', 'a'], 'the NPC shoves a tired-out enemy into the wall to finish them');
  // and in ordinary fights the NPCs push now and then
  let pushes = 0, actions = 0;
  for (const st of Object.keys(data.styles)) for (const lay of LAYS) {
    const f2 = sim.createBattle(data, [fighter('A', 0, st, [1, 6]), fighter('B', 1, 'brawler', [6, 1])], lay);
    for (let k = 0; k < 400 && f2.winner === null; k++) { const a = decide(f2, data); actions++; if (a.type === 'push') pushes++; sim.apply(f2, data, a); }
  }
  console.log(`      in 20 NPC fights: ${pushes} pushes in ${actions} actions`);
  ok(pushes > 0, true, 'NPCs use Push in their fights');
}
// ---- wear (085): worn things give less as they wear; broken, nothing
{
  const fresh = sim.derive(spec({ equipped: ['baseball_bat', 'jacket'] }), data);
  const worn = sim.derive(spec({ equipped: ['baseball_bat', 'jacket'], condition: { baseball_bat: 50, jacket: 50 } }), data);
  const broken = sim.derive(spec({ equipped: ['baseball_bat', 'jacket'], condition: { baseball_bat: 0, jacket: 0 } }), data);
  ok([worn.attack < fresh.attack, worn.armour < fresh.armour, worn.attack > broken.attack], [true, true, true], 'a worn bat hits softer and a worn jacket guards less');
  ok([broken.weaponLabel, broken.armour, broken.attack], ['Fists', 0, sim.derive(spec({}), data).attack], 'broken: the bat is no use (fists) and the jacket gives nothing');
  // blows and hits are counted for the wear
  const bt = mk({ at: [3, 3] }, { at: [4, 3] });
  sim.apply(bt, data, { type: 'attack', unit: 'a', target: 'b' });
  ok([sim.unit(bt, 'a').blows, sim.unit(bt, 'b').hits], [1, 1], 'blows landed and hits taken are counted');
}
// ---- variety: the same fight goes differently with another seed, and exactly the same with the same one
{
  const play = (seed) => {
    const bt = sim.createBattle(data, [fighter('A', 0, 'tactician', [1, 6]), fighter('B', 1, 'brawler', [6, 1])], LAYS[0], 8, seed);
    const moves = [];
    for (let k = 0; k < 16 && bt.winner === null; k++) { const a = decide(bt, data); moves.push(a.type + (a.to ? a.to.join('') : '') + (a.target ?? '')); sim.apply(bt, data, a); }
    return moves.join(' ');
  };
  const runs = new Set(); for (let seed = 1; seed <= 12; seed++) runs.add(play(seed * 7919));
  console.log(`      12 seeds: ${runs.size} different openings`);
  ok(runs.size >= 6, true, 'the NPC plays the same fight differently with different seeds');
  ok(play(4242), play(4242), 'and the same seed gives the same fight (a fight can be replayed)');
}
// ---- arenas of any size, and team modes (2v2, 1v2)
for (const n of [6, 8, 10, 12]) {
  const bt = sim.createBattle(data, [fighter('A', 0, 'tactician', [1, n - 2]), fighter('B', 1, 'brawler', [n - 2, 1])], [], n);
  ok([bt.size, sim.moves(bt, 'A', 1).size > 0, sim.isBlocked(bt, n, 0), sim.isBlocked(bt, n - 1, 0)], [n, true, true, false], `an arena of ${n} x ${n}`);
  let k = 0; while (bt.winner === null && k < 600) { sim.apply(bt, data, decide(bt, data)); k++; }
  ok(bt.winner !== null, true, `a fight on ${n} x ${n} ends (round ${bt.round})`);
}
for (const [name, teams] of [['tag team (2v2)', [[0, 'tactician'], [0, 'tactician'], [1, 'brawler'], [1, 'coward']]], ['outnumbered (1v2)', [[0, 'tactician'], [1, 'brawler'], [1, 'coward']]]]) {
  const n = 10, spots = { 0: [[1, n - 2], [0, n - 3]], 1: [[n - 2, 1], [n - 3, 0]] }, used = { 0: 0, 1: 0 };
  const specs = teams.map(([t, st], i) => fighter('U' + i, t, st, spots[t][used[t]++]));
  const bt = sim.createBattle(data, specs, [[3, 3], [6, 6]], n);
  let k = 0; while (bt.winner === null && k < 800) { sim.apply(bt, data, decide(bt, data)); k++; }
  ok([bt.winner !== null, bt.order.length], [true, teams.length], `${name}: every fighter takes turns and the fight ends (round ${bt.round}, team ${bt.winner} wins)`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);

