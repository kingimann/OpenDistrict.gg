// Tactical combat rules (client/src/combat/sim.ts, ai.ts), run on the built client: node tests/combat_sim_test.mjs
// (after tools/build_client.sh). No browser: the simulation has no DOM.
import { readFileSync } from 'node:fs';
const sim = await import('../client/dist/combat/sim.js');
const { decide } = await import('../client/dist/combat/ai.js');
const data = JSON.parse(readFileSync(new URL('../client/data/combat.json', import.meta.url)));
let pass = 0, fail = 0;
const ok = (got, want, name) => { const g = JSON.stringify(got), w = JSON.stringify(want); if (g === w) { pass++; console.log('  pass ', name); } else { fail++; console.log('  FAIL ', name, 'got', g, 'want', w); } };
const spec = (o) => ({ id: 'a', name: 'A', team: 0, control: 'player', look: { body: 0 }, stats: { strength: 10, defense: 10, agility: 10, endurance: 10, stamina: 10 }, equipped: [], carried: [], effects: [], at: [1, 6], ...o });

// values come from stats, equipment and effects
const base = sim.derive(spec({}), data);
ok([base.maxHealth, base.attack, base.move, base.armour, base.range], [74, 6, 2, 0, 1], 'bare fists: health, attack, move from stats');
const kit = sim.derive(spec({ equipped: ['baseball_bat', 'jacket', 'sneakers'] }), data);
ok([kit.attack, kit.armour, kit.move, kit.weaponLabel, kit.ability], [16, 9, 3, 'Baseball bat', 'swing'], 'a bat adds attack and an ability, a jacket armour, sneakers a tile');
ok(sim.derive(spec({ carried: [{ code: 'baseball_bat', qty: 1 }] }), data).attack, 6, 'a weapon only carried, not held, gives nothing');
ok(sim.derive(spec({ stats: { strength: 60, defense: 10, agility: 10, endurance: 60, stamina: 10 } }), data).maxHealth > base.maxHealth, true, 'trained endurance gives more health');
ok(sim.derive(spec({ effects: ['starving'] }), data).stats.strength, 1, 'starving takes strength away');
ok(sim.derive(spec({ equipped: ['slingshot'] }), data).range, 4, 'a slingshot reaches 4 tiles');

// a battle: initiative, AP, moves, blocking, the attack rules, the turn passing by itself
const mk = (o1 = {}, o2 = {}, obst = []) => sim.createBattle(data, [spec(o1), spec({ id: 'b', name: 'B', team: 1, control: 'ai', at: [6, 1], ...o2 })], obst);
let b = mk({ stats: { strength: 10, defense: 10, agility: 30, endurance: 10, stamina: 10 } });
ok([sim.current(b).id, sim.current(b).ap], ['a', 2], 'the more agile goes first, with 2 AP');
ok(sim.moves(b, 'a').has('3,6'), true, 'a tile in range is a move');
ok(sim.moves(b, 'a').has('6,6'), false, 'beyond the move range is not');
b = mk({}, {}, [[2, 6], [2, 5], [2, 7]]);
ok(sim.moves(b, 'a').has('3,6'), false, 'cannot walk through a wall');
b = mk();
sim.apply(b, data, { type: 'move', unit: 'a', to: [3, 6] });
ok([sim.unit(b, 'a').x, sim.current(b).ap], [3, 1], 'a move costs 1 AP');
ok(sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' }), 'no target there', 'cannot hit someone out of reach');
const ev = sim.apply(b, data, { type: 'defend', unit: 'a' });
ok([ev.at(-1).t, sim.current(b).id, sim.current(b).ap], ['turn', 'b', 2], 'spending the last AP ends the turn by itself');
// adjacent: deterministic damage, preview = result, one attack per activation, defend halves
b = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3], equipped: ['jacket'] });
const pv = sim.preview(b, data, 'a', 'b');
const before = { hp: sim.unit(b, 'b').hp, ar: sim.unit(b, 'b').armour };
const e2 = sim.apply(b, data, { type: 'attack', unit: 'a', target: 'b' });
ok([e2[0].damage, sim.unit(b, 'b').hp, sim.unit(b, 'b').armour], [pv.damage, pv.hpAfter, pv.armourAfter], 'the preview is exactly what happens');
ok(pv.toArmour, Math.min(before.ar, pv.damage), 'armour soaks the damage first');
ok(sim.check(b, data, { type: 'attack', unit: 'a', target: 'b' }), 'already attacked this turn', 'one attack per activation');
const b2 = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3] }), b3 = mk({ at: [3, 3], equipped: ['pipe'] }, { at: [4, 3] });
sim.unit(b3, 'b').defending = true;
ok(sim.preview(b3, data, 'a', 'b').damage, Math.max(1, Math.round(sim.preview(b2, data, 'a', 'b').damage * 0.5)), 'defending halves the damage');
// items
b = mk({ carried: [{ code: 'bandage', qty: 1 }] }); sim.unit(b, 'a').hp = 20;
sim.apply(b, data, { type: 'item', unit: 'a', code: 'bandage' });
ok([sim.unit(b, 'a').hp, sim.unit(b, 'a').carried.length], [35, 0], 'a bandage heals 15 and is used up');
// the NPC plays by the same rules to the end
for (const [o, name] of [['thug', 'thug'], ['bruiser', 'bruiser'], ['slinger', 'slingshot']]) {
  const op = data.opponents[o];
  b = sim.createBattle(data, [spec({ control: 'ai', equipped: ['hoodie', 'jeans', 'pipe'], carried: [{ code: 'bandage', qty: 1 }] }), spec({ id: 'b', name: op.name, team: 1, control: 'ai', at: [6, 1], stats: op.stats, equipped: op.equipped, carried: op.carried })], [[3, 2], [4, 5], [2, 4]]);
  let steps = 0;
  while (b.winner === null && steps < 500) { sim.apply(b, data, decide(b, data)); steps++; }
  ok(b.winner !== null, true, `two NPCs fight to the end (vs ${name}: team ${b.winner} wins in ${b.round} rounds)`);
}
console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
