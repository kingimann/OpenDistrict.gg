// A playable demo of the walk mini-game (client/walk.html) with no server: a stand-in for /api/travel/walk and
// /api/travel/claim that makes a street, its events and their rewards here. Pick the street's look, the time of day
// and the weather, then walk; the game itself is walkgame.ts, unchanged.
import { openWalk, walkOpen } from "./walkgame.js";

const KINDS = ["coin", "cash", "wallet", "tourist", "dog", "bin", "item", "busker", "puddle", "works", "pigeons"];
const STREETS = ["Maple Avenue", "King Street", "Harbour Road", "Elm Lane", "Market Street", "Queen's Walk", "Mill Road"];
const ITEMS = ["old phone", "pair of sunglasses", "bus pass", "lighter", "scratch card", "watch"];
let cash = 0, round = 0;

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const val = (id: string): string => $<HTMLSelectElement>(id).value;
function pick<T>(a: T[]): T { return a[Math.floor(Math.random() * a.length)]!; }

interface DemoEvent { i: number; kind: string; at: number; side: "left" | "right"; amount: number }
interface DemoWalk { events: DemoEvent[] }

function makeWalk(minutes: number, style: number, weather: string, mode: string): DemoWalk & Record<string, unknown> {
  const now = Date.now(), n = mode === "walk" ? 10 + Math.floor(minutes * 5) : 0;   // (finds on foot only, as the server)
  const events: DemoEvent[] = Array.from({ length: n }, (_, i) => ({
    i, kind: pick(KINDS), at: 0.04 + ((i + Math.random() * 0.6) / n) * 0.9, side: Math.random() < 0.5 ? "left" : "right",
    amount: 1 + Math.floor(Math.random() * 20),
  }));
  const a = Math.floor(Math.random() * STREETS.length);
  return {
    trip: ++round, mode, to: "the Corner Store", length: Math.round(minutes * (mode === "car" ? 3600 : mode === "bicycle" ? 1800 : 900)),   // a street about as long as the walk
    departAt: new Date(now).toISOString(), arriveAt: new Date(now + minutes * 60000).toISOString(), now: new Date(now).toISOString(),
    style: style < 0 ? Math.floor(Math.random() * 6) : style,
    weather: weather === "any" ? pick(["clear", "clear", "rain", "fog"]) : weather,
    seed: Math.floor(Math.random() * 2 ** 31), streets: [STREETS[a]!, STREETS[(a + 3) % STREETS.length]!], events, claimed: [],
  };
}

let current: DemoWalk | null = null;
function claim(i: number): { line: string; cash: number; item?: string | null } {
  const e = current?.events.find((x) => x.i === i);
  if (!e) throw new Error("Nothing there.");
  let got = 0, item: string | null = null, line: string;
  switch (e.kind) {
    case "coin": got = 1 + (e.amount % 4); line = `You picked up $${got} in loose change.`; break;
    case "cash": got = 5 + e.amount; line = `A note on the ground: $${got}!`; break;
    case "wallet": got = 20 + e.amount * 2; line = `You handed in a lost wallet. The owner gave you $${got}.`; break;
    case "tourist": got = 5 + (e.amount % 10); line = `You gave a tourist directions. They tipped you $${got}.`; break;
    case "dog": line = "You petted a very good dog."; break;
    case "bin": item = Math.random() < 0.5 ? pick(ITEMS) : null; line = item ? `You found a ${item} in the bin.` : "Nothing but rubbish."; break;
    case "item": item = pick(ITEMS); line = `You found a ${item}.`; break;
    default: line = "Nothing happens.";
  }
  cash += got;
  $("cash").textContent = `$${cash}`;
  return { line, cash, item };
}

function start(): void {
  if (walkOpen()) return;
  const time = val("time");
  const walk = makeWalk(Number(val("len")), Number(val("style")), val("weather"), $("mode") ? val("mode") : "walk");
  current = walk;
  void openWalk({
    get: async <T>() => walk as unknown as T,
    post: async <T>(_path: string, body: unknown) => claim((body as { i: number }).i) as unknown as T,
    look: () => ({ body: Number(val("body")) }),
    onCash: () => undefined,
    message: (err) => (err instanceof Error ? err.message : String(err)),
    hour: () => (time === "day" ? 13 : time === "dusk" ? 19 : time === "night" ? 23 : new Date().getHours()),
  });
}
$("go").addEventListener("click", start);
document.addEventListener("keydown", (e) => { if (e.key === "Enter" && !walkOpen()) start(); });
start();
