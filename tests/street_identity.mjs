// The page and the server agree on who people are (server/migrations/108_server_authority.sql): for every person the
// page puts on a street, the server's street_name_of, street_mood_of and street_is_officer say the same name, mood and
// officer as the page draws. Prints one JSON line per person for tests/anticheat_plus_test.sh to compare in SQL.
// Usage: node tests/street_identity.mjs <unix ms>
import { Street } from "../client/dist/street.js";
const now = Number(process.argv[2] || Date.now());
const n = 2 ** 17, tx = 36632, ty = 47836;
const x0 = tx / n, y = (ty + 0.5) / n, step = 0.1 / n;
const pts = new Float64Array(40);
for (let i = 0; i < 20; i++) { pts[i * 2] = x0 + i * step; pts[i * 2 + 1] = y; }
const info = () => ({ buildings: 40, busy: 14, condition: 80, area: "commercial" });
const seen = new Map();
for (let k = 0; k < 120; k++) {
  const s = new Street(); s.setRoads([{ k: "residential", o: 0, pts }]);
  for (const p of s.people([x0, y - step, x0 + 20 * step, y + step], now - k * 30000, 2000, info)) {
    if (p.kind !== "walker" && p.kind !== "police") continue;
    // (locals take their mood from now: only compare those drawn at `now`)
    if (p.id.includes("/L") && k > 0) continue;
    seen.set(p.id, { id: p.id, kind: p.kind, name: p.name, mood: p.mood });
  }
}
for (const v of seen.values()) console.log(JSON.stringify(v));
