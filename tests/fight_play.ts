// Plays a fight with money on it the way the page does, from the facts the database gave (FightSetup on stdin): the
// battle built by client/src/combat/setup.ts, the opponents by ai.ts, the player's own moves by the same AI (it wins
// now and then against an opponent matched to it), recorded as view.ts records them. Prints {moves, result, blows, hits}: what the game server should
// get to replay (tests/anticheat_plus_test.sh). Run: deno run --config gameserver/deno.json tests/fight_play.ts
import combat from "../client/data/combat.json" with { type: "json" };
import { buildFight, type FightData, type FightSetup, type Move } from "../client/src/combat/setup.ts";
import { createBattle, apply, current } from "../client/src/combat/sim.ts";
import { decide } from "../client/src/combat/ai.ts";

const data = combat as unknown as FightData;
const setup = JSON.parse(new TextDecoder().decode(await new Response(Deno.stdin.readable).arrayBuffer())) as FightSetup;
const f = buildFight(data, setup);
const b = createBattle(data, f.specs, f.obstacles.map((o) => [o.x, o.y]), f.size, f.seed);
const moves: Move[] = [];
let applied = 0;
for (let i = 0; i < 4000 && b.winner === null; i++) {
  const u = current(b);
  if (u.control === "ai") { apply(b, data, decide(b, data)); applied++; continue; }
  const a = decide(b, data);   // (the NPCs' own AI, for the player too: it wins now and then)
  moves.push({ n: applied, a: structuredClone(a) }); apply(b, data, a); applied++;
}
const you = b.units.find((x) => x.control === "player")!;
console.log(JSON.stringify({ moves, result: b.winner === you.team ? "won" : you.surrendered ? "surrendered" : "lost", blows: you.blows, hits: you.hits }));
