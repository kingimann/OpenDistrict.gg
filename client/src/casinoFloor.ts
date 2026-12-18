import { CASINO_TIPS, rotateTips, stageHTML, startStage } from "./loadstage.js";
import { pool } from "./sceneDepth.js";
// The casino floor (owner, 2026-12-17: "build a casino where users can walk around and join tables and leave"), from
// the owner's walkable-casino pack (art/casino/floor; the pack's world.js, walk.js and lobby.js, typed and joined
// here). A 1600 x 1200 room seen from above at an angle: walk with WASD or the arrows (Shift runs), click the floor to
// walk around the furniture, E (or the prompt) to use what is near. The blackjack and roulette tables open the
// casino's real games (casino.ts); leaving one puts you back on the floor where you stood. The cashier has the floor
// directory and the prize wheel; the bar, the piano, the lounge sofa and the reels are for fun (no money).
// Other players: everyone on the floor is in one live room (room.ts, Supabase Realtime): each page sends where its
// player is a few times a second while walking, and draws the others where they say they are, with their names.
// Nothing worth money goes through the room.
import type { Room } from "./room.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Pt = [number, number];
interface Prop { kind: string; x: number; y: number; w: number; h: number; z: number }
interface Person { skin: string; x: number; y: number; dir: number; pose: string; id: number; phase?: number; moving?: boolean }
interface Area { id: string; title: string; action: string; tx: number; ty: number; fronts: number[][]; hit: number[][]; dir: number }
interface Walker { x: number; y: number; dir: number; phase: number; moving?: boolean; skin: string }
interface Patrol extends Walker { waypoints: Pt[]; step: number; wait: number; path: Pt[]; blocked?: number }
interface Guest extends Walker { tx: number; ty: number; rest: boolean; remote: true; name: string; table: string; seen: number; sit?: boolean }
export interface FloorHooks {
  table(t: TableDef): void;                   // sit down at a table: its game opens (the floor hides itself first)
  occupancy(t: TableDef): { names: string[]; max: number } | null;   // who sits there, from the server (for the sign over it)
  // draws a person in the game's own look (the player's character, or another player's from the live room); false:
  // not ready yet (the pack's figure is drawn meanwhile). id null: you.
  paint(g: CanvasRenderingContext2D, id: string | null, x: number, y: number, dir: number, moving: boolean, phase: number, h: number): boolean;
  wheel(): void;                              // the prize wheel
  map(): void;                                // leave the casino
  inventory(): void;                          // open your inventory (I, or the bag button)
  busy(): boolean;                            // something is open over the floor (the inventory): no walking
  heroReady?(): boolean;                      // your own character's pictures are loaded (the floor waits for them)
  name: string;
  room: Room | null;
}
export interface Floor { show(): void; hide(): void; setCash(n: number): void; visible(): boolean; seat(n: number | null): void }

const art = (p: string): string => new URL(`art/casino/floor/${p}`, document.baseURI).href;
const TAU = Math.PI * 2, clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(v, b));
// the hall: the pack's room with its band of table carpets (y 290-650) three times, one row of tables each
const ROWS = 3, BAND = 360, SHIFT = (ROWS - 1) * BAND;
const W = 1600, H = 1200 + SHIFT, LIMITS = [33, 286, 1567, 1156 + SHIFT] as const, SPAWN: Pt = [800, 598];
const low = (y: number): number => (y > 650 ? y + SHIFT : y);   // (the pack's lower room, moved down below the rows)
// every table on the floor: the game's own (casino.ts plays them), a row each of a blackjack and a roulette table
export interface TableDef { key: string; kind: "blackjack" | "roulette"; id: number; name: string; stakes: string; x: number; y: number; seats: Pt[] }
export const TABLES: TableDef[] = [];
{
  const bj = [["Corner table", "$5 to $500"], ["Main floor", "$25 to $2,500"], ["High rollers", "$100 to $5,000"]];
  const rl = [["Roulette", "$5 to $1,000 a spot"], ["Roulette", "$5 to $1,000 a spot"], ["High stakes roulette", "$100 to $10,000 a spot"]];
  for (let k = 0; k < ROWS; k++) {
    const y = 594 + k * BAND;
    // the seats, from the dealer's left (the right as you look at the table) to the dealer's right
    TABLES.push({ key: `bj:${k + 1}`, kind: "blackjack", id: k + 1, name: bj[k]![0]!, stakes: bj[k]![1]!, x: 450, y,
      seats: [2, 1, 0, -1, -2].map((j): Pt => [450 + j * 62, y + 34 - Math.abs(j) * 9]) });
    TABLES.push({ key: `rl:${k + 1}`, kind: "roulette", id: k + 1, name: rl[k]![0]!, stakes: rl[k]![1]!, x: 1150, y,
      seats: [2.5, 1.5, 0.5, -0.5, -1.5, -2.5].map((j): Pt => [1150 + j * 56, y + 30]) });
  }
}

// ---- the room: props (bottom-centred, painted by z against feet), solid footprints, people, places to use ----
function buildWorld() {
  const props: Prop[] = [], obstacles: number[][] = [], people: Person[] = [], areas: Area[] = [];
  const solid = (x: number, y: number, hx: number, hy: number): void => { obstacles.push([x, y, hx, hy]); };
  const prop = (kind: string, x: number, y: number, w: number, h: number, hx = 0, hy = 0, dy = 0, z = y): void => { props.push({ kind, x, y, w, h, z }); if (hx) solid(x, y + dy, hx, hy); };
  const person = (skin: string, x: number, y: number, dir: number, pose = "", id = 0): void => { people.push({ skin, x, y, dir, pose, id }); };
  const zone = (id: string, title: string, action: string, tx: number, ty: number, fronts: number[][], hit: number[][], dir = 4): void => { areas.push({ id, title, action, tx, ty, fronts, hit, dir }); };
  [57, 516, 1084, 1543].forEach((x) => prop("palm", x, 294, 138, 155, 26, 14, -5));
  person("dealer", 274, 232, 0, "staff"); person("ruby", 1324, 232, 0, "staff");
  prop("window", 275.5, 268, 413, 68, 0, 0, 0, 263); prop("counter", 1324.5, 268, 413, 68, 0, 0, 0, 263);
  zone("cashier", "Cashier", "Directory and the prize wheel", 274, 321, [[274, 291, 189, 76]], [[69, 65, 410, 218]]);
  zone("bar", "Bar", "Order a drink", 1325, 321, [[1325, 291, 189, 76]], [[1120, 65, 410, 218]]);
  for (const t of TABLES) {
    const side = t.kind === "roulette" ? 1 : 0, { x, y } = t;
    prop(t.kind, x, y, side ? 326 : 296, side ? 156 : 164, side ? 155 : 139, 49, -59, y - 11);
    person("dealer", x, y - 132, 0, "dealer", side); solid(x, y - 120, 26, 18);
    for (const [X, Y] of t.seats) prop("stool", X, Y, 46, 52, 17, 9, -6);
    zone(t.key, `${t.name} · ${t.stakes}`, "Sit down", x, y + 65, [[x, y + 62, side ? 220 : 200, 62], [x + (side ? -1 : 1) * 175, y - 20, 60, 70]], [[x - (side ? 164 : 149), y - 168, side ? 328 : 298, 225]]);
  }
  for (let k = 0; k < ROWS; k++) for (let side = 0; side < 2; side++) {
    const X = side ? 1495 : 105, Y = 481 + k * BAND, id = "slots" + (2 * k + side);
    prop("slots", X, Y, 162, 131, 76, 20, -17, Y - 1);
    zone(id, "Slot machines", "Spin the reels (for fun)", X, Y + 55, [[X, Y, 121, 88]], [[X - 84, Y - 132, 168, 144]]);
  }
  for (let side = 0; side < 2; side++) {
    prop("palm", side ? 1045 : 555, low(884), 139, 156, 26, 15, -2); prop("palm", side ? 1541 : 59, low(877), 127, 143, 23, 15, -2);
    prop("lamp", side ? 1496 : 104, low(1090), 61, 147, 17, 12, -6); prop("lamp", side ? 1066 : 534, low(1090), 61, 147, 17, 12, -6);
    for (const y of [791, 914, 1037, 1160]) prop("brass", side ? 963 : 637, low(y), 48, 64, 13, 6, -4);
    solid(side ? 963 : 637, low(974), 6, 188);
  }
  prop("piano", 256, low(996), 186, 203, 85, 53, -60, low(991)); prop("stool", 256, low(1033), 52, 59, 19, 10, -5);
  zone("piano", "Grand piano", "Play music", 256, low(1064), [[256, low(978), 134, 131]], [[162, low(793), 190, 250], [201, low(1077), 201, 36]]);
  prop("sofa", 1274, low(953), 224, 159, 102, 32, -37, low(944)); prop("drinks", 1274, low(1049), 83, 85, 34, 21, -18);
  zone("lounge", "Cocktail lounge", "Sit down", 1274, low(970), [[1274, low(936), 156, 111]], [[1160, low(795), 230, 169], [1230, low(965), 88, 88], [1197, low(1077), 205, 36]]);
  prop("pn", 301, low(1113), 195, 36); prop("ls", 1299, low(1113), 195, 36);
  person("gold", 1418, 329, 4, "still"); person("violet", 356, 317, 4, "still");
  zone("entrance", "Main entrance", "Leave the casino", 800, low(1114), [[800, low(1160), 137, 79]], [[670, low(1108), 260, 90]], 0);
  // the house's own guests, walking their rounds
  const patrols: Array<{ skin: string; waypoints: Pt[] }> = [
    { skin: "gold", waypoints: [[245, 342], [640, 360], [700, 760], [700, 1120], [760, 1500], [700, 1120], [640, 700], [379, 385]] },
    { skin: "silver", waypoints: [[1392, 340], [960, 350], [900, 800], [900, 1250], [1081, low(955)], [1118, low(1112)], [1370, low(1111)], [900, 1250], [960, 360]] },
  ];
  return { props, obstacles, people, areas, patrols };
}

// ---- walking: footprints with clearance, sliding along furniture, a visibility graph round its corners ----
function navigation(obstacles: number[][], people: Person[]) {
  const [left, top, right, bottom] = LIMITS;
  const blocks = obstacles.map(([x, y, w, h]) => [x! - w! - 14, y! - h! - 10, x! + w! + 14, y! + h! + 10] as number[]);
  for (const n of people) if (n.pose === "still") blocks.push([n.x - 24, n.y - 14, n.x + 24, n.y + 14]);
  const allowed = (x: number, y: number): boolean => {
    if (x < left || x > right || y < top || y > bottom) return false;
    for (const b of blocks) if (x > b[0]! && x < b[2]! && y > b[1]! && y < b[3]!) return false;
    return true;
  };
  function clear(x: number, y: number, tx: number, ty: number): boolean {
    if (!allowed(tx, ty)) return false;
    for (const b of blocks) {
      let l = 0, r = 1;
      for (let k = 0; k < 2; k++) {
        const p = k ? y : x, d = k ? ty - y : tx - x;
        if (Math.abs(d) < 1e-7) { if (p <= b[k]! || p >= b[k + 2]!) { r = 0; break; } }
        else { const a = (b[k]! - p) / d, c = (b[k + 2]! - p) / d; l = Math.max(l, Math.min(a, c)); r = Math.min(r, Math.max(a, c)); }
      }
      if (l < r - 1e-8) return false;
    }
    return true;
  }
  const nodes: Pt[] = [];
  for (const b of blocks) for (let i = 0; i < 4; i++) {
    const x = b[(i & 1) ? 2 : 0]! + ((i & 1) ? 2 : -2), y = b[(i & 2) ? 3 : 1]! + ((i & 2) ? 2 : -2);
    if (allowed(x, y)) nodes.push([x, y]);
  }
  const dist = (p: Pt, q: Pt): number => Math.hypot(p[0] - q[0], (p[1] - q[1]) / 0.72);
  const links = nodes.map((p) => nodes.map((q) => (clear(p[0], p[1], q[0], q[1]) ? dist(p, q) : Infinity)));
  function route(x: number, y: number, tx: number, ty: number): Pt[] {
    tx = clamp(tx, left, right); ty = clamp(ty, top, bottom);
    if (!allowed(tx, ty)) {
      let best = Infinity, pt: Pt | null = null;
      for (const b of blocks) for (const q of [[b[0]! - 1, ty], [b[2]! + 1, ty], [tx, b[1]! - 1], [tx, b[3]! + 1]] as Pt[]) if (allowed(q[0], q[1])) {
        const d = dist(q, [tx, ty]) + 0.025 * dist(q, [x, y]);
        if (d < best) { best = d; pt = q; }
      }
      if (!pt) return [];
      [tx, ty] = pt;
    }
    const dest: Pt = [tx, ty];
    if (clear(x, y, tx, ty)) return [dest];
    const start: Pt = [x, y], n = nodes.length, via = new Int32Array(n).fill(-1), closed = new Uint8Array(n);
    const cost = nodes.map((p) => (clear(x, y, p[0], p[1]) ? dist(start, p) : Infinity)), h = nodes.map((p) => dist(p, dest));
    for (;;) {
      let at = -1, best = Infinity;
      for (let i = 0; i < n; i++) if (!closed[i] && cost[i]! + h[i]! < best) { best = cost[i]! + h[i]!; at = i; }
      if (at < 0) return [];
      if (clear(nodes[at]![0], nodes[at]![1], tx, ty)) { const path: Pt[] = [dest]; for (let j = at; j >= 0; j = via[j]!) path.unshift(nodes[j]!); return path; }
      closed[at] = 1;
      for (let i = 0; i < n; i++) { const alt = cost[at]! + links[at]![i]!; if (alt < cost[i]!) { cost[i] = alt; via[i] = at; } }
    }
  }
  function advance(who: { x: number; y: number }, dx: number, dy: number): void {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 3));
    for (let i = 0; i < n; i++) {
      const X = who.x + dx / n, Y = who.y + dy / n;
      if (allowed(X, Y)) { who.x = X; who.y = Y; } else if (allowed(X, who.y)) who.x = X; else if (allowed(who.x, Y)) who.y = Y;
    }
  }
  return { route, advance, allowed, clear };
}

const CSS = `
#cf { position: fixed; inset: 0; z-index: 5; background: #0e0b11; color: #fff3dc; font: 15px/1.4 "Segoe UI", system-ui, sans-serif; user-select: none; touch-action: none; overflow: hidden; }
#cf[hidden] { display: none; }
#cf canvas.cf-room { display: block; width: 100%; height: 100%; outline: none; }
#cf button { font: inherit; cursor: pointer; display: flex; justify-content: center; align-items: center; gap: 9px; color: inherit; border: 1px solid #c89a5699;
  background: linear-gradient(150deg, #152023f5, #111419fa); padding: 0 16px; min-height: 44px; border-radius: 26px; box-shadow: 0 3px 11px #02030464, inset 0 1px 0 #ffffff18; font-weight: 600; }
#cf button:hover, #cf button:focus-visible { background: #293438; border-color: #f7d895; outline: none; }
#cf svg { color: #f7d895; width: 21px; height: 21px; fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; flex: none; }
.cf-top { position: absolute; inset: calc(env(safe-area-inset-top) + 14px) 16px auto 16px; display: flex; justify-content: space-between; align-items: center; pointer-events: none; gap: 8px; }
.cf-top > div { display: flex; gap: 8px; align-items: center; } .cf-top button { pointer-events: auto; font-size: 14px; }
#cf .round { width: 44px; padding: 0; } #cf button[aria-pressed=true] { background: #234441; border-color: #e2c883; }
.cf-cash { pointer-events: auto; padding: 6px 14px; border-radius: 14px; background: #101619e6; border: 1px solid #c89a5699; text-align: right; }
.cf-cash small { display: block; font-size: 10px; letter-spacing: .16em; color: #c5b89d; text-transform: uppercase; } .cf-cash b { color: #7fe39a; font-size: 16px; }
.cf-foot { position: absolute; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 18px); display: flex; flex-direction: column; align-items: center; gap: 9px; pointer-events: none; max-width: 98%; }
.cf-line, .cf-notice, #cf .cf-prompt { background: linear-gradient(#151d20f7, #0f1218f7); font-size: 13px; display: flex; align-items: center; gap: 8px; min-height: 42px; border-radius: 24px; padding: 8px 18px; border: 1px solid #d4af6c7d; white-space: nowrap; }
.cf-notice { color: #f7d895; font-weight: 600; } #cf .cf-prompt { pointer-events: auto; min-height: 48px; font-size: 15px; background: #192223; border-color: #f7d895; color: #ffefca; }
#cf kbd { font: 600 12px/1 system-ui; border: 1px solid #ebcf9355; border-bottom-width: 2px; border-radius: 5px; background: #fff4d712; padding: 3px 6px; color: #f7d895; }
#cf .cf-prompt kbd { background: linear-gradient(#ffe6b2, #e1b467); color: #281a0d; }
.cf-veil { position: absolute; inset: 0; background: #070911a8; backdrop-filter: blur(6px); display: flex; align-items: center; justify-content: center; z-index: 4; }
.cf-veil[hidden], .cf-foot [hidden] { display: none !important; }
.cf-box { width: min(440px, 94vw); padding: 24px; border: 1px solid #c89a5699; border-radius: 22px; background: linear-gradient(145deg, #1a2729, #11151c); position: relative; max-height: 92dvh; overflow-y: auto; }
.cf-box small.cf-brand { font: bold 10px system-ui; letter-spacing: .25em; text-transform: uppercase; color: #c5b89d; }
.cf-box h2 { font: 600 27px/1.1 Georgia, serif; color: #ffe0a3; margin: 8px 40px 12px 0; } .cf-box p { color: #ddd6ca; font-size: 14px; margin: 10px 0 14px; line-height: 1.55; }
#cf .cf-x { position: absolute; right: 14px; top: 14px; width: 40px; min-height: 40px; padding: 0; font: 400 24px/1 system-ui; color: #f7d895; }
.cf-opts { display: grid; gap: 7px; } #cf .cf-opts button { border-radius: 11px; box-shadow: none; background: #ffffff06; justify-content: space-between; border-color: #fbdb9e30; min-height: 50px; text-align: left; }
.cf-opts button span { color: #e6c990; font-size: 12px; text-align: right; } .cf-opts button:disabled { opacity: .92; cursor: default; }
.cf-tip { display: none; position: absolute; pointer-events: none; font-size: 13px; white-space: nowrap; background: #101619ed; border: 1px solid #c89a5699; color: #f7d895; padding: 6px 12px; border-radius: 8px; }
.cf-boot[hidden] { display: none; }
#hotbar, #vitals { display: none !important; }   /* (the casino: the inventory opens from the bag button; no hotbar over the floor) */
#inv, #inv-ground { z-index: 30; }
.cf-boot { position: absolute; inset: 0; display: grid; place-content: center; background: radial-gradient(#143036, #08090c); font: 600 19px Georgia, serif; color: #f7d895; letter-spacing: .1em; z-index: 10; }
.cf-mobile { display: none; }
@media (pointer: coarse), (max-width: 690px) { .cf-mobile { display: inline; } .cf-desk, #cf .cf-prompt kbd { display: none; } .cf-top button { font-size: 12px; } .cf-cash b { font-size: 14px; } }`;

const SKINS = ["player", "lady", "silver", "gold", "violet", "ruby", "dealer"];
const SEATED = ["player", "lady", "silver", "violet"];

export function mountFloor(hooks: FloorHooks): Floor {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  const host = document.createElement("div"); host.id = "cf";
  host.innerHTML = `<canvas class="cf-room" tabindex="0" aria-label="The casino floor: arrow keys or WASD to walk, E to use what is near, M for the directory"></canvas>
    <div class="cf-top"><div><button data-cf="map" aria-label="Back to the map"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg>Map</button>
      <button data-cf="guide"><svg viewBox="0 0 24 24"><path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17"/></svg>Directory</button></div>
      <div><div class="cf-cash"><small>Cash on you</small><b data-cf-cash>…</b></div>
      <button class="round" data-cf="bag" aria-label="Inventory (I)"><svg viewBox="0 0 24 24"><path d="M6 8h12l-1 13H7zM9 8V6a3 3 0 0 1 6 0v2"/></svg></button>
      <button class="round" data-cf="sound" aria-label="Music and sounds" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/><path data-cf-waves d="m17 10 5 5m0-5-5 5"/></svg></button>
      <button class="round" data-cf="zoom" aria-label="Change the view (Z)"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg></button>
      <button class="round" data-cf="look" aria-label="Choose your look"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.3"/><path d="M3 21a9 8 0 0 1 18 0Z"/></svg></button></div></div>
    <div class="cf-foot"><div class="cf-notice" role="status" hidden></div><button class="cf-prompt" hidden><kbd>E</kbd><span></span></button>
      <div class="cf-line"><span class="cf-desk"><kbd>W A S D</kbd> move &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>E</kbd> use &nbsp; <kbd>I</kbd> inventory &nbsp; <kbd>M</kbd> tables</span><span class="cf-mobile">Drag to walk</span></div></div>
    <div class="cf-tip"></div>
    <section class="cf-veil" role="dialog" aria-modal="true" hidden><div class="cf-box"><small class="cf-brand">OpenDistrict / Casino</small><h2></h2><button class="cf-x" aria-label="Close">×</button><p></p><div class="cf-opts"></div></div></section>
    <div class="cf-boot" role="status"><div class="ls-casino"><div class="ls-title">CASINO</div><div class="ls-sub">Opening the floor…</div>${stageHTML("casino", "casino")}<div class="ls-line"><i></i></div><div class="ls-tip"></div></div></div>`;
  document.body.append(host);
  const q = <T extends HTMLElement>(s: string): T => host.querySelector<T>(s)!;
  startStage(q(".cf-boot .ls-stage")); rotateTips(q(".cf-boot .ls-tip"), CASINO_TIPS);   // (the boot screen: loadstage.ts)
  const canvas = q<HTMLCanvasElement>("canvas.cf-room"), g = canvas.getContext("2d", { alpha: false })!;
  const notice = q(".cf-notice"), prompt = q<HTMLButtonElement>(".cf-prompt"), line = q(".cf-line"), tip = q(".cf-tip"), veil = q(".cf-veil");
  const world = buildWorld(), nav = navigation(world.obstacles, world.people);
  const I: Record<string, HTMLImageElement> = {}, sounds: Record<string, HTMLAudioElement> = {}, pressed = new Set<string>();
  let skin = "player";
  try { const v = localStorage.getItem("od.casino.look"); if (v && ["player", "lady"].includes(v)) skin = v; } catch { /* default */ }
  const hero = { x: SPAWN[0], y: SPAWN[1], skin, dir: 0, phase: 0, moving: false };
  const cam = { x: 800, y: 0, k: 1, zoom: 0 };
  const patrols: Patrol[] = world.patrols.map(({ skin: s, waypoints }, i) => ({ skin: s, waypoints, x: waypoints[0]![0], y: waypoints[0]![1], dir: i * 2, phase: 0, step: 0, wait: i * 0.81 + 0.3, path: [] }));
  const dest = Object.fromEntries(world.areas.map((a) => [a.id, a])) as Record<string, Area>;
  let w = 0, h = 0, dpr = 1, clock = 0, was = 0, soundOn = false, moved = false, ready = false, shown = true, panelOpen = false;
  let path: Pt[] = [], target: Area | null = null, near: Area | null = null, chair: { x: number; y: number; dir: number } | null = null, hover: Area | null = null;
  let press: { id: number; x: number; y: number; pt: Pt } | null = null, stick: { x: number; y: number; run: boolean; ox: number; oy: number } | null = null;
  let noticeUntil = 0, slotTime = -100, slotId: string | null = null, serving: { name: string; color: string; end: number } | null = null, lastTick = -1;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const keysOff = (): void => { pressed.clear(); stick = press = null; };
  const cancel = (): void => { path = []; target = null; };
  function camera(dt: number, reset = false): void {
    const min = Math.min(w / W, h / 1200), base = Math.min(Math.max(w / 1600, h / 1040), Math.max(w / 682, h / 1330), h / 474);
    const want = [base, base * 1.37, min][cam.zoom]!, smooth = reset || reduce ? 1 : 1 - Math.exp(-9 * dt);
    cam.k += (want - cam.k) * smooth;
    const a = w / (cam.k * 2), b = h / (cam.k * 2);
    const cx = hero.x, cy = hero.y - (cam.zoom === 0 ? Math.min(161, b * 0.385) : Math.min(56, b * 0.17));
    cam.x = a >= 800 ? 800 : clamp(cam.x + (cx - cam.x) * smooth, a, 1600 - a);
    cam.y = b >= H / 2 ? H / 2 : clamp(cam.y + (cy - cam.y) * smooth, b, H - b);
  }
  function resize(): void { w = innerWidth; h = innerHeight; dpr = Math.min(devicePixelRatio || 1, 2, 2650 / w, 2120 / h); canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); camera(0, true); }
  const worldPoint = (x: number, y: number): Pt => [(x - w / 2) / cam.k + cam.x, (y - h / 2) / cam.k + cam.y];
  function toast(m: string, sec = 2.3): void { notice.textContent = m; noticeUntil = clock + sec; notice.hidden = false; }
  function sfx(name: string, v = 0.4): void { const a = sounds[name]; if (!soundOn || !a) return; a.volume = v; a.currentTime = 0; void a.play().catch(() => {}); }
  function setSound(on: boolean): void {
    const a = sounds.lounge; if (!a) return;
    soundOn = on; q("[data-cf=sound]").setAttribute("aria-pressed", String(on));
    q("[data-cf-waves]").setAttribute("d", on ? "M16 8q4 4 0 8M19 5q7 7 0 14" : "m17 10 5 5m0-5-5 5");
    if (on) { a.volume = 0.34; a.loop = true; void a.play().catch(() => {}); } else Object.values(sounds).forEach((s) => s.pause());
    try { localStorage.setItem("od.casino.music", on ? "1" : "0"); } catch { /* fine */ }
  }

  // ---- the other players, from the live room ----
  const guests = new Map<string, Guest>();
  function setGuest(id: string, p: Record<string, unknown>): void {
    let x = Number(p.x), y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const seat = !!p.seat, table = typeof p.t === "string" ? p.t : "";
    let s = String(p.s ?? "player"); if (!SKINS.includes(s)) s = "player"; if (seat && !SEATED.includes(s)) s = "player";
    let dir = Number(p.d); if (!Number.isInteger(dir) || dir < 0 || dir > 7) dir = 0;
    const tbl = TABLES.find((t) => t.key === table), st = Number(p.st);
    if (seat) { x = 1274; y = low(946); }
    else if (tbl) {   // at a table: on their stool, facing the dealer (just behind the stool, so it hides their legs)
      const at = tbl.seats[Math.max(0, Math.min(tbl.seats.length - 1, (Number.isInteger(st) && st > 0 ? st : 1) - 1))]!;
      x = at[0]; y = at[1] - 5; dir = 4;
    }
    else if (!nav.allowed(x, y)) return;
    let r = guests.get(id);
    if (!r) { r = { x, y, phase: 0, remote: true, tx: x, ty: y, rest: false, dir, skin: s, name: "", table: "", seen: clock }; (r as Guest & { id: string }).id = id; guests.set(id, r); }
    if (seat || r.rest || Math.hypot(x - r.x, y - r.y) > 260) { r.x = x; r.y = y; }
    if (tbl && r.table !== table) { r.x = x; r.y = y; }   // (sitting down: straight onto the stool)
    Object.assign(r, { skin: s, rest: seat, tx: x, ty: y, dir, table, sit: !!tbl, seen: clock, name: String(p.n ?? r.name).slice(0, 24) });
    // the same account on another tab or device (an older copy of the game may join under another id): not a second you
    if (r.name && r.name === hooks.name) guests.delete(id);
  }
  function animateGuests(dt: number): void {
    for (const [id, r] of guests) {
      if (clock - r.seen > 12) { guests.delete(id); continue; }   // (no word for a while: gone)
      const f = 1 - Math.exp(-21 * dt), dx = (r.tx - r.x) * f, dy = (r.ty - r.y) * f;
      if (r.table || nav.clear(r.x, r.y, r.x + dx, r.y + dy)) { r.x += dx; r.y += dy; } else { r.x = r.tx; r.y = r.ty; }
      const d = Math.hypot(dx, dy / 0.72); r.moving = !r.rest && d > 0.12; r.phase += d / 72;
    }
  }
  const room = hooks.room;
  let netT = 0, lastSent = "", atTable = "", mySeat: number | null = null;
  if (room) {
    room.on("pose", (p, from) => setGuest(from, p));
    room.onLeave((id) => guests.delete(id));
    room.onJoin(() => { lastSent = ""; });
  }
  function announce(dt: number): void {
    if (!room) return;
    netT += dt;
    const m = { x: Math.round(hero.x), y: Math.round(hero.y), d: hero.dir, s: hero.skin, seat: chair ? 1 : 0, t: atTable, st: mySeat ?? 0, n: hooks.name };
    const key = JSON.stringify(m);
    if ((key !== lastSent && netT >= 0.15) || netT >= 3) { room.send("pose", m); lastSent = key; netT = 0; }
  }

  const face = (dx: number, dy: number): number => (Math.round(Math.atan2(dx, dy / 0.72) * 4 / Math.PI) + 8) % 8;
  function move(p: Walker, dt: number, steps: Pt[], speed: number, mx = 0, my = 0): void {
    const ox = p.x, oy = p.y;
    if (mx || my) { const mag = Math.max(1, Math.hypot(mx, my)); nav.advance(p, mx / mag * speed * dt, my / mag * speed * dt * 0.72); }
    else if (steps.length) {
      let left = speed * dt;
      while (steps.length && left > 1e-6) {
        const [tx, ty] = steps[0]!, dx = tx - p.x, dy = ty - p.y, dist = Math.hypot(dx, dy / 0.72);
        if (dist <= left + 1e-5) { p.x = tx; p.y = ty; left -= dist; steps.shift(); } else { p.x += dx / dist * left; p.y += dy / dist * left; left = 0; }
      }
    }
    const dx = p.x - ox, dy = p.y - oy, d = Math.hypot(dx, dy / 0.72);
    p.moving = d > 1e-4;
    if (p.moving) {
      p.dir = face(dx, dy); p.phase += d / 72;
      if (p === hero) { moved = true; if (Math.floor(p.phase * 2) !== lastTick) { lastTick = Math.floor(p.phase * 2); sfx("step" + (lastTick % 2 + 1), 0.18); } }
    }
  }
  function nearest(): Area | null {
    let best = Infinity, found: Area | null = null;
    for (const a of world.areas) for (const [x, y, hw, hh] of a.fronts) {
      const dx = Math.abs(hero.x - x!), dy = Math.abs(hero.y - y!);
      if (dx <= hw! && dy <= hh!) { const c = dx / hw! + dy / hh!; if (c < best) { best = c; found = a; } }
    }
    return found;
  }
  function status(): void {
    near = chair ? null : nearest();
    const show = !panelOpen && !!(chair || near) && !target && !path.length;
    prompt.hidden = !show;
    if (show) {
      let label = chair ? "Stand up" : `${near!.action}  ·  ${near!.title}`;
      if (near?.id === "piano") label = soundOn ? "Pause music  ·  Grand piano" : "Play music  ·  Grand piano";
      const span = prompt.querySelector("span")!; if (span.textContent !== label) span.textContent = label;
    }
    line.hidden = show || moved || clock > 12 || panelOpen || noticeUntil > clock;
    notice.hidden = clock >= noticeUntil || panelOpen;
  }
  function update(dt: number): void {
    clock += dt; animateGuests(dt);
    patrols.forEach((p, i) => {
      if (p.wait > 0) { p.wait -= dt; p.moving = false; return; }
      if (!p.path.length) { p.step = (p.step + 1) % p.waypoints.length; const wp = p.waypoints[p.step]!; p.path = nav.route(p.x, p.y, wp[0], wp[1]); if (!p.path.length) { p.wait = 1; return; } }
      const [x, y] = p.path[0]!, d = Math.hypot(x - p.x, y - p.y) || 1, px = p.x + (x - p.x) / d * 21, py = p.y + (y - p.y) / d * 15;
      if (Math.hypot(px - hero.x, (py - hero.y) / 0.7) < 43) { p.moving = false; if ((p.blocked = (p.blocked ?? 0) + dt) > 1.45) { p.blocked = 0; p.path = []; p.wait = 0.3; } return; }
      p.blocked = 0; move(p, dt, p.path, 60 + i * 4);
      if (!p.path.length) p.wait = 1.2 + ((p.step * 7 + i) % 4) * 0.76;
    });
    const key = (a: string, b: string): number => +(pressed.has(a) || pressed.has(b));
    let mx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"), my = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
    if (stick) { mx = stick.x; my = stick.y; }
    const running = !!key("ShiftLeft", "ShiftRight") || !!stick?.run;
    if (mx || my) { stand(); cancel(); }
    if (!chair) move(hero, dt, path, running ? 269 : 156, mx, my);
    if (target && !path.length) { const a = target; target = null; hero.moving = false; hero.dir = a.dir; if (Math.hypot(hero.x - a.tx, hero.y - a.ty) < 3) interact(a); }
    camera(dt); status(); announce(dt);
  }
  function go(area: Area | null, x = area?.tx ?? hero.x, y = area?.ty ?? hero.y): void {
    stand(); keysOff(); path = nav.route(hero.x, hero.y, x, y); target = path.length ? area : null;
    if (area && !path.length && Math.hypot(hero.x - area.tx, hero.y - area.ty) < 3) interact(area);
    noticeUntil = 0; hover = null; tip.style.display = "none";
  }
  function stand(): void { if (!chair) return; Object.assign(hero, chair); chair = null; hero.moving = false; }
  function closePanel(): void { panelOpen = false; veil.hidden = true; keysOff(); cancel(); status(); canvas.focus({ preventScroll: true }); }
  function panel(title: string, desc: string, list: Array<[string, string, () => void, boolean?]>): void {
    panelOpen = true; keysOff(); cancel(); tip.style.display = "none";
    veil.querySelector("h2")!.textContent = title; veil.querySelector("p")!.textContent = desc;
    const opts = veil.querySelector(".cf-opts")!; opts.replaceChildren();
    for (const [name, detail, fn, off] of list) {
      const b = document.createElement("button"), a = document.createElement("b"), e = document.createElement("span");
      a.textContent = name; e.textContent = detail; b.append(a, e); b.disabled = !!off;
      b.onclick = () => { closePanel(); fn(); }; opts.append(b);
    }
    veil.hidden = false; (veil.querySelector(".cf-x") as HTMLElement).focus({ preventScroll: true }); status();
  }
  // the directory: every table, who sits there and where it is (walk there yourself: owner, "move only with wasd")
  function directory(from = ""): void {
    const where = (t: TableDef): string => `${["front", "middle", "back"][Math.round((t.y - 594) / BAND)] ?? ""} row, ${t.kind === "blackjack" ? "left" : "right"}`;
    const list: Array<[string, string, () => void, boolean?]> = TABLES.map((t) => {
      const o = hooks.occupancy(t), n = o?.names.length ?? 0, max = o?.max ?? t.seats.length;
      return [`${t.name} · ${t.stakes}`, `${n ? `${n}/${max} seated` : "empty: play alone"} · ${where(t)}`, () => {}, true];
    });
    panel(from === "cashier" ? "Cashier" : "Floor directory", from === "cashier" ? "Welcome to the OpenDistrict casino. Your daily spin is on the prize wheel. Every table is on the floor: sit at an empty one to play alone." : "Every table on the floor. Sit at an empty one to play alone, or join the others at theirs.", [
      ...(from === "cashier" ? [["Prize wheel", "A free spin every day", () => hooks.wheel()] as [string, string, () => void]] : []),
      ...list,
      ...(from === "entrance" ? [["Leave the casino", "Back to the map", () => hooks.map()] as [string, string, () => void]] : []),
    ]);
  }
  function interact(area: Area | null): void {
    if (panelOpen || !shown) return;
    if (chair) { stand(); return; }
    if (!area) { toast("Walk closer, or pick a stop in the directory."); return; }
    keysOff(); cancel(); noticeUntil = 0; hero.moving = false;
    const id = area.id;
    const tbl = TABLES.find((t) => t.key === id);
    if (tbl) {
      const o = hooks.occupancy(tbl);
      if (o && o.names.length >= o.max) { toast(`${tbl.name} is full. Try another table.`); return; }
      sfx("felt"); atTable = id; mySeat = null; lastSent = ""; announce(1); hooks.table(tbl);
    }
    else if (id === "bar") panel("House drinks", "A drink on the house for your walk.", ([["Cherry fizz", "#f34754"], ["Citrus cooler", "#ffb931"], ["Mint spritz", "#6bf4cd"]] as Array<[string, string]>).map(([name, color]) => [name, "Order", () => { sfx("glass"); serving = { name, color, end: clock + 16 }; toast(`${name} served`); }]));
    else if (id === "cashier") { sfx("cashier"); directory("cashier"); }
    else if (id === "entrance") directory("entrance");
    else if (id === "piano") { setSound(!soundOn); toast(soundOn ? "Now playing  ·  Midnight Suite" : "Music paused"); }
    else if (id === "lounge") {
      if (Math.abs(hero.x - area.tx) > 22 || Math.abs(hero.y - area.ty) > 32) { toast("Walk up to the sofa first."); return; }
      chair = { x: hero.x, y: hero.y, dir: hero.dir }; hero.x = 1274; hero.y = 946; hero.dir = 0; sfx("felt");
    } else if (id.startsWith("slots")) { if (slotId === id && clock - slotTime < 2.2) return; slotId = id; slotTime = clock; hero.dir = 4; sfx("cashier"); }
    status();
  }
  const pick = (x: number, y: number): Area | undefined => world.areas.find((a) => a.hit.some(([X, Y, Wd, Ht]) => x >= X! && x <= X! + Wd! && y >= Y! && y <= Y! + Ht!));
  function look(): void {
    panel("Your look", "How the others see you on the floor.", ([["Teal jacket", "player"], ["Red blazer", "lady"]] as Array<[string, string]>).map(([name, id]) => [name, hero.skin === id ? "Wearing" : "Choose", () => {
      hero.skin = id; lastSent = ""; try { localStorage.setItem("od.casino.look", id); } catch { /* fine */ }
    }]));
  }
  const zoom = (): void => { cam.zoom = (cam.zoom + 1) % 3; toast(["Room view", "Closer view", "Whole floor"][cam.zoom]!, 1.2); };
  host.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cf]"); if (!b) return;
    const a = b.dataset.cf;
    if (a === "map") hooks.map(); else if (a === "bag") { keysOff(); hooks.inventory(); } else if (a === "guide") directory(); else if (a === "sound") setSound(!soundOn); else if (a === "zoom") zoom(); else if (a === "look") look();
  });
  prompt.onclick = () => interact(near);
  veil.addEventListener("click", (e) => { if (e.target === veil) closePanel(); });
  (veil.querySelector(".cf-x") as HTMLElement).onclick = closePanel;
  const commands = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
  addEventListener("keydown", (e) => {
    if (!ready || !shown || e.altKey || e.metaKey || e.ctrlKey) return;
    if (hooks.busy()) { keysOff(); return; }
    if (e.code === "KeyI" && !panelOpen && !e.repeat) { keysOff(); hooks.inventory(); return; }
    if (e.code === "Escape") { if (panelOpen) closePanel(); else { cancel(); stand(); } return; }
    if (panelOpen) return;
    if (commands.includes(e.code)) { e.preventDefault(); pressed.add(e.code); return; }
    if (e.repeat) return;
    if (e.code === "KeyE") interact(near); else if (e.code === "KeyZ") zoom(); else if (e.code === "KeyM") directory();
  });
  addEventListener("keyup", (e) => pressed.delete(e.code)); addEventListener("blur", keysOff);
  document.addEventListener("visibilitychange", () => { was = 0; keysOff(); if (document.hidden) Object.values(sounds).forEach((a) => a.pause()); else if (soundOn && shown) setSound(true); });
  canvas.onpointerdown = (e) => { if (!ready || panelOpen || e.button !== 0 || !e.isPrimary) return; canvas.setPointerCapture(e.pointerId); press = { id: e.pointerId, x: e.clientX, y: e.clientY, pt: worldPoint(e.clientX, e.clientY) }; };
  canvas.onpointermove = (e) => {
    if (panelOpen || !ready) return;
    if (press && e.pointerId === press.id && e.pointerType !== "mouse") {
      const dx = e.clientX - press.x, dy = e.clientY - press.y, d = Math.hypot(dx, dy);
      if (d > 10 || stick) { cancel(); stick = { x: dx / 42, y: dy / 42, run: d > 70, ox: press.x, oy: press.y }; tip.style.display = "none"; }
      return;
    }
    if (e.pointerType !== "mouse") return;
    const pt = worldPoint(e.clientX, e.clientY); hover = pick(pt[0], pt[1]) ?? null;
    canvas.style.cursor = hover ? "pointer" : "default"; tip.style.display = hover ? "block" : "none";
    if (hover) { tip.textContent = hover.title; tip.style.left = `${Math.max(8, Math.min(w - tip.offsetWidth - 8, e.clientX + 14))}px`; tip.style.top = `${Math.max(8, e.clientY - 42)}px`; }
  };
  canvas.onpointerleave = () => { tip.style.display = "none"; hover = null; };
  canvas.onpointerup = (e) => {
    if (press && e.pointerId === press.id) {
      press = stick = null;   // (no click or tap to walk: WASD, or the drag stick on a touch screen)
    }
  };
  canvas.onpointercancel = keysOff;
  addEventListener("resize", resize);

  // ---- painting ----
  function oval(x: number, y: number, rx: number, ry: number, fill: string | null, edge?: string, lw = 1): void { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } if (edge) { g.strokeStyle = edge; g.lineWidth = lw; g.stroke(); } }
  function diamond(x: number, y: number, r: number, c: string): void { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + 0.72 * r, y); g.lineTo(x, y + r); g.lineTo(x - 0.72 * r, y); g.closePath(); g.fillStyle = c; g.fill(); }
  function halo(x: number, y: number, r: number, col: string, stretch = 1): void {
    g.save(); g.translate(x, y); g.scale(1, stretch);
    const p = g.createRadialGradient(0, 0, 0, 0, 0, r); p.addColorStop(0, col); p.addColorStop(1, col.slice(0, 7) + "00");
    g.fillStyle = p; g.fillRect(-r, -r, r * 2, r * 2); g.restore();
  }
  function shadow(x: number, y: number, a: number, b: number): void {
    g.save(); g.translate(x, y); g.scale(a, b);
    const p = g.createRadialGradient(0, 0, 0.12, 0, 0, 1.26); p.addColorStop(0, "#060211b0"); p.addColorStop(0.64, "#07031566"); p.addColorStop(1, "#05031000");
    g.fillStyle = p; g.fillRect(-1.3, -1.3, 2.6, 2.6); g.restore();
  }
  // walking sheets: 12 columns (0-3 idle, 4-11 a stride) by 8 directions, 136 x 208 cells, feet at (68, 192)
  const rig = (n: { skin: string; dir: number }, x: number, y: number, s: number, f: number): void => { const im = I[n.skin]; if (im) g.drawImage(im, f * 136, n.dir * 208, 136, 208, x - 34 * s, y - 96 * s, 68 * s, 104 * s); };
  function actor(n: any): void {
    const { x, y, pose } = n, me = n === hero, relax = (me && chair) || n.rest;
    const phase = n.moving ? 4 + (Math.floor(n.phase * 8) % 8) : Math.floor(clock * 2 + x % 3) % 4;
    const s = me ? 1.15 : pose === "staff" ? 0.95 : 1.025;
    if (n.remote && !relax) oval(x, y, 23, 10, "#66f6e71c", "#85e4d6", 1.5);
    if (me && !relax) { halo(x, y, 43, "#ffde774f", 0.5); oval(x, y, 26, 11, "#ffcc3720", "#36170eac", 4); oval(x, y, 26, 11, null, "#ffe392", 1.9); }
    g.save();
    if (!me && pose !== "staff" && Math.abs(hero.x - x) < 44 && y > hero.y && y - hero.y < 72) g.globalAlpha = 0.52;
    const own = me || n.remote;   // (you and the other players: the game's own characters, as on the map and in raids)
    if (own && !relax && hooks.paint(g, me ? null : n.id, x, y, n.dir, !!n.moving, n.phase, n.sit ? 104 : 120)) { /* drawn */ }
    else if (own && relax && hooks.paint(g, me ? null : n.id, x, y - 40, 0, false, 0, 112)) { /* on the sofa */ }
    else if (pose === "seat" || relax) {
      const scale = relax ? 1.15 : 0.95, seatY = relax ? y - 65 : y - 44, sprite = I["seat-" + n.skin];
      if (sprite) g.drawImage(sprite, x - 42 * scale, seatY - 72 * scale, 84 * scale, 108 * scale); else rig(n, x, y - 8, 0.95, phase);
    } else if (!n.remote && !me) rig(n, x, y, s, phase);   // (another player whose picture is still loading: nothing, not the pack's stand-in)
    g.restore();
    if (n.remote && n.name) {
      const top = y - (relax ? 160 : 118);
      g.font = "700 13px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const label = n.name, tw = g.measureText(label).width + 14;
      g.fillStyle = "rgba(10,14,16,.8)"; g.beginPath(); g.roundRect(x - tw / 2, top - 10, tw, 20, 10); g.fill();
      g.fillStyle = "#9fe9dc"; g.fillText(label, x, top);
    }
    if (me) {
      const v = y - (relax ? 151 : 117) + Math.sin(clock * 3.7) * 2;
      halo(x, v, 22, "#f8bc3560"); diamond(x, v, 12, "#451c0d"); diamond(x, v, 10, "#fff5bf"); diamond(x, v, 7, "#e9ab33"); diamond(x, v, 3.1, "#fdfbbe");
      if (serving && clock < serving.end) {
        const dx = x + 25, dy = y - (relax ? 89 : 51) + Math.sin(clock * 4) * 2;
        g.fillStyle = "#fff1d5"; g.fillRect(dx - 1, dy - 5, 2, 9); oval(dx, dy + 4, 5, 1.5, "#ffe9bf");
        g.beginPath(); g.moveTo(dx - 9, dy - 12); g.lineTo(dx + 9, dy - 12); g.lineTo(dx, dy - 3); g.closePath(); g.fillStyle = serving.color; g.fill(); g.strokeStyle = "#ffe6be"; g.lineWidth = 1; g.stroke();
        oval(dx + 7, dy - 12, 3, 3, "#ffbd47");
      }
    }
  }
  function reel(x: number, y: number, wd: number, ht: number): void {
    const id = "slots" + (2 * Math.round((y - 481) / BAND) + (x > 800 ? 1 : 0)), t = id === slotId ? clock - slotTime : 100;
    for (let i = 0; i < 3; i++) {
      const cx = x + (i - 1) * wd * 0.305, cy = y - ht * 0.51, fade = (1 + Math.sin(clock * 3.5 + x + y + i * 2)) * 0.5;
      halo(cx, y - ht * 0.84, 22 + fade * 7, "#ffab344e", 0.85); oval(cx, y - ht * 0.7, 1.9, 1.8, fade > 0.5 ? "#fff9a5" : "#e3348d");
      if (t < 2.45 && I.slots) {
        const stop = 1.32 + i * 0.36, r = 12, ry = 26;
        g.save(); g.beginPath(); g.rect(cx - 17, cy - 11, 34, 22); g.clip();
        for (let j = 0; j < 3; j++) {
          const m = clamp(t / stop, 0, 1), o = (Math.round(9 + 2 * i + j) * (1 - (1 - m) ** 1.47)) % 1;
          for (let a = -1; a < 2; a++) g.drawImage(I.slots, ((j + 1) % 3) * 139 + 92, 153, 30, 56, cx - 17 + j * 11.5, cy - ry / 2 + ry * (o + a), r, ry);
        }
        g.restore();
      }
    }
  }
  function furniture(p: Prop): void {
    const { x, y, w: wd, h: ht, kind: k } = p, im = I[k];
    g.save();
    if (y > hero.y && Math.abs(x - hero.x) < wd * 0.52 + 10 && y - ht < hero.y - 22 && k !== "window" && k !== "counter" && !chair) g.globalAlpha = 0.53;
    if (k === "lamp") halo(x, y - ht + 25, 120, "#ffc44944");
    if (k === "brass" && y < 1159) for (const [col, size, off] of [["#3c1020", 9, 2], ["#a11429", 6, 0], ["#eb6457", 1.5, -2]] as Array<[string, number, number]>) {
      g.strokeStyle = col; g.lineWidth = size; g.beginPath(); g.moveTo(x, y - 43 + off); g.bezierCurveTo(x - 17, y + 12 + off, x - 17, y + 43 + off, x, y + 80 + off); g.stroke();
    }
    if (im) g.drawImage(im, x - wd / 2, y - ht, wd, ht);
    if (k === "blackjack" && I.bets) g.drawImage(I.bets, x - 117, y - ht + 7, 234, 73);
    if (k === "roulette") { const a = clock * 1.97, cx = x - wd * 0.276, cy = y - ht + 31.4, px = cx + 46 * Math.sin(a), py = cy - 23 * Math.cos(a); oval(px, py + 1, 3.2, 2.3, "#1c0c19"); oval(px, py, 2.4, 2.15, "#fff5dc"); }
    if (k === "slots") reel(x, y, wd, ht);
    if (k === "piano" && soundOn) for (let j = 0; j < 3; j++) {
      const t = (clock * 0.57 + j * 0.35) % 1, X = x + 45 + 15 * Math.sin(5 * t + j), Y = y - 130 - 77 * t;
      g.globalAlpha = Math.sin(Math.PI * t); oval(X, Y, 5, 3, "#ffdc72"); g.fillStyle = "#ffdc72"; g.fillRect(X + 3, Y - 16, 2, 16); g.fillRect(X + 3, Y - 16, 8, 3);
    }
    g.restore();
  }
  const flat = new Set(["bj", "rt", "pn", "ls"]);
  function paint(): void {
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#100d13"; g.fillRect(0, 0, w, h);
    g.save(); g.translate(w / 2, h / 2); g.scale(cam.k, cam.k); g.translate(-cam.x, -cam.y);
    if (I.floor) {
      const k = I.floor.naturalWidth / 1600;   // (the art's pixels a world unit)
      g.drawImage(I.floor, 0, 0, 1600 * k, 650 * k, 0, 0, 1600, 650);
      for (let r = 1; r < ROWS; r++) g.drawImage(I.floor, 0, 290 * k, 1600 * k, BAND * k, 0, 650 + (r - 1) * BAND, 1600, BAND);
      g.drawImage(I.floor, 0, 650 * k, 1600 * k, 550 * k, 0, 650 + SHIFT, 1600, 550);
    }
    // Brass inlays at joins between carpet runs. These are painted flush and do not block movement.
    for (let row = 1; row < ROWS; row++) {
      const y = 650 + (row - 1) * BAND;
      const inlay = g.createLinearGradient(0, y - 11, 0, y + 11);
      inlay.addColorStop(0, "#190f1b00"); inlay.addColorStop(0.34, "#130a18b8");
      inlay.addColorStop(0.41, "#d4a356"); inlay.addColorStop(0.47, "#f5d987");
      inlay.addColorStop(0.52, "#775235"); inlay.addColorStop(0.58, "#3e2822");
      inlay.addColorStop(0.67, "#140918a0"); inlay.addColorStop(1, "#190f1b00");
      g.fillStyle = inlay; g.fillRect(0, y - 11, 1600, 22);
      for (const x of [207, 609, 800, 991, 1393]) {
        diamond(x, y, 12, "#3a211a"); diamond(x, y, 9, "#c59852"); diamond(x, y, 5, "#712133");
      }
    }
    // The room's illumination stays fixed to the floor, even while panning between table rows.
    const walls = g.createLinearGradient(0, 0, 1600, 0);
    walls.addColorStop(0, "#090a204a"); walls.addColorStop(0.18, "#090a2000");
    walls.addColorStop(0.5, "#e8ab570c"); walls.addColorStop(0.82, "#090a2000"); walls.addColorStop(1, "#090a204a");
    g.fillStyle = walls; g.fillRect(0, 0, 1600, 1200 + SHIFT);
    for (const x of [39, 514, 1086, 1560]) {
      halo(x, 117, 98, "#ffe49823", 1.23);
      pool(g, x, 276, 116, 55, "255,188,96", 0.23);
    }
    for (const t of TABLES) {
      pool(g, t.x - 14, t.y - 32, 252, 152, "255,183,73", 0.18);
      pool(g, t.x + 26, t.y - 16, 219, 85, "12,5,22", 0.78);
    }
    const actors: any[] = [...world.people, ...patrols, ...guests.values(), hero];
    for (const p of world.props) {
      const { kind: k, x, y, w: wd, h: ht } = p;
      if (flat.has(k)) { if (I[k]) g.drawImage(I[k]!, x - wd / 2, y - ht, wd, ht); continue; }
      if (k === "counter" || k === "window") continue;
      const a = ({ roulette: 37, blackjack: 38, slots: 11, palm: 7, lamp: 7, brass: 7, piano: 24, sofa: 22 } as Record<string, number>)[k] ?? 6;
      shadow(x + 2, y - a, wd * (k === "palm" ? 0.25 : 0.56), a * 1.53 + 6);
      if (k === "lamp") halo(x, y - 6, 91, "#ffba4358", 0.55);
      if (k === "slots") {
        const pulse = 0.86 + Math.sin(clock * 3.5 + x + y) * 0.14;
        pool(g, x - 46, y + 16, 72, 39, "237,62,132", 0.28 * pulse);
        pool(g, x + 38, y + 16, 80, 41, "255,167,68", 0.28 * pulse);
      }
    }
    if (path.length) {
      g.save(); g.beginPath(); g.moveTo(hero.x, hero.y); for (const [x, y] of path) g.lineTo(x, y);
      g.lineWidth = 3.2 / cam.k; g.setLineDash([1, 11 / cam.k]); g.lineCap = "round"; g.lineDashOffset = -clock * 18; g.strokeStyle = "#fff1bbaf"; g.stroke(); g.restore();
      const [x, y] = path[path.length - 1]!, d = 3 * Math.sin(6 * clock); oval(x, y, 18 + d, 9 + d / 2, "#f6da8533", "#ffe59e", 1.9); diamond(x, y - 3, 6, "#ffeca8");
    }
    for (const n of actors) if (n.pose !== "staff" && n.pose !== "seat" && !(n === hero && chair)) {
      pool(g, n.x + 18, n.y + 6, 42, 11, "12,5,26", 0.53, 0.26);
      shadow(n.x, n.y + 1, 26, 9);
    }
    const layers: any[] = (world.props.filter((p) => !flat.has(p.kind)) as any[]).concat(actors)
      .sort((a, b) => (a.z ?? (a.pose === "seat" ? a.y + 8 : a.y)) - (b.z ?? (b.pose === "seat" ? b.y + 8 : b.y)));
    for (const l of layers) if (l.kind) furniture(l); else actor(l);
    for (const t of TABLES) {
      const o = hooks.occupancy(t), n = o?.names.length ?? 0, max = o?.max ?? t.seats.length, top = t.y - 236;
      g.font = "700 15px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const a = t.name, b2 = `${t.stakes} · ${n ? `${n}/${max} seated` : "empty"}`, tw = Math.max(g.measureText(a).width, g.measureText(b2).width * 0.86) + 24;
      g.fillStyle = "rgba(10,12,16,.82)"; g.strokeStyle = n >= max ? "#e0584c" : n ? "#4fd1c5" : "#d4a843"; g.lineWidth = 2;
      g.beginPath(); g.roundRect(t.x - tw / 2, top - 22, tw, 44, 12); g.fill(); g.stroke();
      g.fillStyle = "#ffe0a3"; g.fillText(a, t.x, top - 8);
      g.font = "600 13px system-ui, sans-serif"; g.fillStyle = n >= max ? "#ff9f93" : n ? "#9fe9dc" : "#d8cfbf"; g.fillText(b2, t.x, top + 10);
    }
    g.restore();
    if (stick) { const mag = Math.max(1, Math.hypot(stick.x, stick.y)); oval(stick.ox, stick.oy, 48, 48, "#0704115e", "#ffefc48a", 1.8); oval(stick.ox + 32 * stick.x / mag, stick.oy + 32 * stick.y / mag, 20, 20, "#fff1ccb3", "#ffffff", 1.5); }
  }
  function tick(time: number): void {
    const dt = was ? Math.min(0.064, (time - was) / 1000) : 0; was = time;
    if (ready && shown) { update(dt); paint(); }
    else if (ready) { clock += dt; animateGuests(dt); announce(dt); }   // (at a table: the others still see where you are)
    requestAnimationFrame(tick);
  }
  // ---- loading ----
  const images = ["floor", "bets", "bj", "blackjack", "brass", "counter", "drinks", "lamp", "ls", "palm", "piano", "pn", "roulette", "rt", "slots", "sofa", "stool", "window"]
    .map((k) => [k, `hall/${k}.webp`]).concat([...SKINS.map((k) => [k, `people/${k}.webp`]), ...SEATED.map((k) => [`seat-${k}`, `people/seat-${k}.webp`])]);
  for (const k of ["cashier", "chip", "felt", "glass", "lounge", "payout", "step1", "step2"]) { const a = new Audio(art(`audio/${k}.mp3`)); a.preload = k === "lounge" ? "none" : "auto"; sounds[k] = a; }
  void Promise.all(images.map(([k, url]) => new Promise<void>((ok) => { const im = new Image(); im.onload = im.onerror = () => { I[k!] = im; ok(); }; im.src = art(url!); }))).then(async () => {
    // (the floor opens once your own character can be drawn, so you never appear first as the pack's stand-in; at
    // most 6 s, then it opens anyway)
    const t0 = performance.now();
    await new Promise<void>((ok) => { const wait = (): void => { if (!hooks.heroReady || hooks.heroReady() || performance.now() - t0 > 6000) ok(); else window.setTimeout(wait, 60); }; wait(); });
    ready = true; resize(); q(".cf-boot").hidden = true; status(); paint();
    try { if (localStorage.getItem("od.casino.music") === "1") toast("Tap the speaker for music"); } catch { /* fine */ }
    canvas.focus({ preventScroll: true });
  });
  requestAnimationFrame(tick);

  return {
    // back on the floor where you stood (in front of the table you left)
    show(): void {
      shown = true; host.hidden = false; atTable = ""; mySeat = null; lastSent = ""; keysOff(); cancel(); was = 0;
      if (ready) { resize(); status(); }
      if (soundOn) setSound(true);
      canvas.focus({ preventScroll: true });
    },
    hide(): void { shown = false; host.hidden = true; keysOff(); cancel(); Object.values(sounds).forEach((a) => a.pause()); },
    setCash(n: number): void { const el = host.querySelector("[data-cf-cash]"); if (el) el.textContent = `$${Math.round(n).toLocaleString("en-US")}`; },
    visible: () => shown,
    seat(n: number | null): void { mySeat = n; lastSent = ""; },
  };
}
