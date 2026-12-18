import { CASINO_TIPS, rotateTips, stageHTML, startStage } from "./loadstage.js";
import { pool } from "./sceneDepth.js";
import { buildLevels, LEVELS, BAND, composeFloor, elevator, type TableDef, type Level, type Listing } from "./casinoLevels.js";
export type { TableDef, Listing } from "./casinoLevels.js";
// Each level has its own geometry, navigation graph and guest list. The host keeps
// handling games and payments. Walking uses the original keyboard and touch controls.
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
export interface Floor {
  directoryData(bj?: Listing[], roulette?: Listing[]): void;
  locate(key: string): void;
  show(): void; hide(): void; setCash(n: number): void; visible(): boolean; seat(n: number | null): void }

const art = (p: string): string => new URL(`art/casino/floor/${p}`, document.baseURI).href;
const TAU = Math.PI * 2, clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(v, b));
const W = 1600, SPAWN: Pt = [800, 586];
function buildWorld(TABLES: TableDef[], ROWS: number, level: Level) {
  const low = (y: number): number => y > 650 ? y + (ROWS - 1) * BAND : y;
  const props: Prop[] = [], obstacles: number[][] = [], people: Person[] = [], areas: Area[] = [];
  const solid = (x: number, y: number, hx: number, hy: number): void => { obstacles.push([x, y, hx, hy]); };
  const prop = (kind: string, x: number, y: number, w: number, h: number, hx = 0, hy = 0, dy = 0, z = y): void => { props.push({ kind, x, y, w, h, z }); if (hx) solid(x, y + dy, hx, hy); };
  const person = (skin: string, x: number, y: number, dir: number, pose = "", id = 0): void => { people.push({ skin, x, y, dir, pose, id }); };
  const zone = (id: string, title: string, action: string, tx: number, ty: number, fronts: number[][], hit: number[][], dir = 4): void => { areas.push({ id, title, action, tx, ty, fronts, hit, dir }); };
  [71, 516, 1084, 1529].forEach((x) => prop("palm", x, 294, 138, 155, 26, 14, -5));
  person("dealer", 274, 232, 0, "staff"); person("ruby", 1324, 232, 0, "staff");
  prop("window", 275.5, 268, 413, 68, 0, 0, 0, 263); prop("counter", 1324.5, 268, 413, 68, 0, 0, 0, 263);
  zone("cashier", "Cashier", "Directory and the prize wheel", 274, 321, [[274, 291, 189, 76]], [[69, 65, 410, 218]]);
  zone("lift", "Elevator", "Choose floor", 800, 317, [[800, 307, 149, 61]], [[653, 165, 294, 143]]);
  zone("bar", "Bar", "Order a drink", 1325, 321, [[1325, 291, 189, 76]], [[1120, 65, 410, 218]]);
  for (const t of TABLES) {
    const side = t.kind === "roulette" ? 1 : 0, { x, y } = t;
    prop(t.kind, x, y, side ? 326 : 296, side ? 156 : 164, side ? 155 : 139, 49, -59, y - 11);
    person("dealer", x, y - 132, 0, "dealer", side); solid(x, y - 120, 26, 18);
    for (const [X, Y] of t.seats) prop("stool", X, Y, 46, 52, 17, 9, -6);
    zone(t.key, `${t.name} · ${t.stakes}`, "Sit down", x, y + 65, [[x, y + 62, side ? 220 : 200, 62], [x + (x > 800 ? -1 : 1) * 175, y - 20, 60, 70]], [[x - (side ? 164 : 149), y - 168, side ? 328 : 298, 225]]);
  }
  for (let k = 0; k < ROWS; k++) for (let side = 0; side < 2; side++) {
    const X = side ? 1495 : 105, Y = 481 + k * BAND, id = "slots" + (2 * k + side);
    if (level.feature === "garden" && (side + k) % 2 === 1) {
      prop("palm", X, Y - 8, 146, 172, 28, 18, -3);
      prop("lamp", X - 45, Y + 87, 58, 136, 15, 10, -4);
      prop("lamp", X + 45, Y + 87, 58, 136, 15, 10, -4);
      continue;
    }
    if (level.feature === "lounge") {
      prop("sofa", X, Y + 20, 164, 116, 76, 25, -28);
      prop("drinks", X, Y + 93, 70, 72, 29, 18, -14);
      person(side ? "silver" : "violet", X, Y + 9, 0, "seat");
      continue;
    }
    prop("slots", X, Y, 162, 131, 76, 20, -17, Y - 1);
    zone(id, "Slot machines", "Spin the reels (for fun)", X, Y + 55, [[X, Y, 121, 88]], [[X - 84, Y - 132, 168, 144]]);
  }
  for (let side = 0; side < 2; side++) {
    prop("palm", side ? 1045 : 555, low(884), 139, 156, 26, 15, -2); prop("palm", side ? 1535 : 65, low(877), 127, 143, 23, 15, -2);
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
  if (level.feature === "garden") {
    for (const x of [233,1367]) for (let k=0;k<ROWS;k++)
      prop("palm", x, 626 + k*BAND, 115, 129, 18, 14, -2);
  }
  if (level.feature === "lounge") {
    for (const x of [659,941]) prop("lamp", x, 385, 61, 147, 17, 12, -6);
  }
  zone("entrance", level === LEVELS[0] ? "Main entrance" : "Elevator", level === LEVELS[0] ? "Leave the casino" : "Choose floor", 800, low(1114), [[800, low(1160), 137, 79]], [[670, low(1108), 260, 90]], 0);
  // the house's own guests, walking their rounds
  const patrols: Array<{ skin: string; waypoints: Pt[] }> = [
    { skin: "gold", waypoints: [[245, 342], [640, 360], [700, 630], [760, low(1067)], [900, low(830)], [640, 700], [379, 385]] },
    { skin: "silver", waypoints: [[1240, 339], [960, 350], [900, low(800)], [1090, low(955)], [1118, low(1112)], [1370, low(1111)], [900, low(790)], [960, 360]] },
    { skin: level.feature === "lounge" ? "lady" : "ruby", waypoints: [[613, low(754)], [324, low(745)], [430, low(1060)], [514, low(810)], [1010, low(745)], [1160, low(783)]] },
  ];
  return { props, obstacles, people, areas, patrols };
}

// ---- walking: footprints with clearance, sliding along furniture, a visibility graph round its corners ----
function navigation(obstacles: number[][], people: Person[], height: number) {
  const [left, top, right, bottom] = [33,286,1567,height-44] as const;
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

const originalCSS = `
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

const CSS = originalCSS + `
#cf .cf-veil { touch-action: pan-y; }
#cf .cf-floor { transition:border-color .45s ease; }
#cf .cf-floor span { transition:background-color .45s ease; }
@media (prefers-reduced-motion:reduce) { #cf .cf-floor, #cf .cf-floor span { transition:none; } }
#cf .cf-box { width: min(505px, 92vw); box-sizing: border-box; max-height: 89dvh; scrollbar-color: #aa7a43 #17181d; overscroll-behavior: contain; touch-action: pan-y; }
#cf .cf-opts button { font-size:14px; padding:10px 15px; }
#cf .cf-opts button:hover, #cf .cf-opts button:focus-visible { background:#e2bb6720; border-color:#eac9809c; }
#cf .cf-opts button:disabled { opacity:.65 }
#cf .cf-opts button b { font-weight:600; }
#cf .cf-opts button span { min-width:76px; line-height:1.28; }
#cf .cf-opts section { display:grid; gap:6px; margin-bottom:7px; }
#cf .cf-opts h3 { margin:3px 0; font:bold 11px system-ui; text-transform:uppercase; letter-spacing:.13em; }
#cf .cf-opts button[data-selected] { border-color:var(--accent); }
#cf .cf-floor { position:absolute; top:calc(env(safe-area-inset-top) + 16px); left:50%; transform:translateX(-50%); min-height:47px; border-radius:13px; padding:3px 14px 3px 5px; background:linear-gradient(145deg,#192126f7,#10121af7); border-color:var(--accent); }
#cf .cf-floor span { border-radius:8px; background:var(--accent); color:#221924; display:flex; font:bold 17px Georgia, serif; align-items:center; justify-content:center; width:35px; height:35px; }
#cf .cf-floor b { font:600 15px Georgia, serif; letter-spacing:.035em; color:#fff2d7; }
#cf .cf-floor svg { width:15px; color:var(--accent); }
#cf .cf-notice { max-width:94vw; box-sizing:border-box; white-space:normal; }
@media (max-width:940px) {
#cf .cf-top { inset-inline:8px;top:calc(env(safe-area-inset-top) + 8px) }
#cf .cf-floor { top:calc(env(safe-area-inset-top) + 68px); font-size:12px; min-height:37px; padding:2px 12px 2px 4px; }
#cf .cf-floor span { width:29px;height:29px; }
#cf .cf-floor b { font-size:14px }
#cf .cf-top button { padding:0 10px; font-size:13px; }
#cf button.cf-prompt { white-space:normal; max-width:93vw; }
}
@media (max-width:590px) {
#cf .cf-top > div { gap:4px; }
#cf .cf-top button { width:39px; height:41px; padding:0; min-height:41px; gap:0; border-radius:11px; }
#cf .cf-top .cf-label {display:none}
#cf .cf-cash { padding:3px 7px; min-width:50px; }
#cf .cf-cash small {font-size:8px}
#cf .cf-cash b { font-size:12px }
#cf .cf-box { padding:16px; }
#cf .cf-opts button { padding:8px 10px; font-size:13px; }
}
@media (max-height:520px) and (min-width:591px) {
  #cf .cf-top {top:6px}
  #cf .cf-top .cf-label, #cf .cf-line {display:none}
  #cf .cf-top button {min-height:36px;width:36px;padding:0}
  #cf .cf-floor {top:6px;min-height:36px}
  #cf .cf-floor b {font-size:13px}
  #cf .cf-foot {bottom:4px}
  #cf .cf-prompt {min-height:36px;font-size:12px}
}
@media (max-height:520px) and (min-width:591px) and (max-width:820px) {
  #cf .cf-floor {left:103px;transform:none;max-width:calc(100vw - 390px)}
  #cf .cf-floor b {font-size:12px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
  #cf .cf-cash {padding:3px 7px;max-width:91px}
  #cf .cf-cash b {font-size:12px}
  #cf .cf-cash small {font-size:8px;white-space:nowrap;letter-spacing:.08em}
}
#cf .cf-line,#cf .cf-notice,#cf .cf-prompt {box-sizing:border-box}
#cf .cf-foot {width:min(96vw,820px)}
@media(max-width:590px){#cf button.cf-prompt,#cf .cf-notice{padding:5px 10px;font-size:12px;line-height:1.25}}
@media(max-width:377px) { #cf .cf-top button { width:33px; } #cf .cf-top > div {gap:3px} #cf .cf-cash {padding-inline:4px} }
`;

const SKINS = ["player", "lady", "silver", "gold", "violet", "ruby", "dealer"];
const SEATED = ["player", "lady", "silver", "violet"];

export function mountFloor(hooks: FloorHooks): Floor {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  const host = document.createElement("div"); host.id = "cf";
  host.innerHTML = `<canvas class="cf-room" tabindex="0" aria-label="The casino floor: arrow keys or WASD to walk, E to use what is near, M for the directory"></canvas>
    <div class="cf-top"><div><button data-cf="map" aria-label="Back to the map"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg><span class="cf-label">Map</span></button>
      <button data-cf="guide" aria-label="Directory (M)"><svg viewBox="0 0 24 24"><path d="m2 5 7-3 6 3 7-3v17l-7 3-6-3-7 3zM9 2v17m6-14v17"/></svg><span class="cf-label">Directory</span></button></div>
      <div><div class="cf-cash"><small>Cash on you</small><b data-cf-cash>…</b></div>
      <button class="round" data-cf="bag" aria-label="Inventory (I)"><svg viewBox="0 0 24 24"><path d="M6 8h12l-1 13H7zM9 8V6a3 3 0 0 1 6 0v2"/></svg></button>
      <button class="round" data-cf="sound" aria-label="Music and sounds" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/><path data-cf-waves d="m17 10 5 5m0-5-5 5"/></svg></button>
      <button class="round" data-cf="zoom" aria-label="Change the view (Z)"><svg viewBox="0 0 24 24"><circle cx="10" cy="10" r="7"/><path d="m15 15 6 6M7 10h6m-3-3v6"/></svg></button>
      <button class="round" data-cf="look" aria-label="Choose your look"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.3"/><path d="M3 21a9 8 0 0 1 18 0Z"/></svg></button></div></div>
    <button class="cf-floor" data-cf="floors" aria-label="Choose floor (L)"><span></span><b></b><svg viewBox="0 0 20 20"><path d="M4 8l6-5 6 5M4 12l6 5 6-5"/></svg></button>
    <div class="cf-foot"><div class="cf-notice" role="status" hidden></div><button class="cf-prompt" hidden><kbd>E</kbd><span></span></button>
      <div class="cf-line"><span class="cf-desk"><kbd>W A S D</kbd> move &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>E</kbd> use &nbsp; <kbd>I</kbd> inventory &nbsp; <kbd>M</kbd> tables &nbsp; <kbd>L</kbd> elevator</span><span class="cf-mobile">Drag to walk</span></div></div>
    <div class="cf-tip"></div>
    <section class="cf-veil" role="dialog" aria-modal="true" aria-labelledby="cf-panel-title" hidden><div class="cf-box"><small class="cf-brand">OpenDistrict / Casino</small><h2 id="cf-panel-title"></h2><button class="cf-x" aria-label="Close">×</button><p></p><div class="cf-opts"></div></div></section>
    <div class="cf-boot" role="status"><div class="ls-casino"><div class="ls-title">CASINO</div><div class="ls-sub">Opening the floor…</div>${stageHTML("casino", "casino")}<div class="ls-line"><i></i></div><div class="ls-tip"></div></div></div>`;
  document.body.append(host);
  const q = <T extends HTMLElement>(s: string): T => host.querySelector<T>(s)!;
  startStage(q(".cf-boot .ls-stage")); rotateTips(q(".cf-boot .ls-tip"), CASINO_TIPS);   // (the boot screen: loadstage.ts)
  const canvas = q<HTMLCanvasElement>("canvas.cf-room"), g = canvas.getContext("2d", { alpha: false })!;
  const notice = q(".cf-notice"), prompt = q<HTMLButtonElement>(".cf-prompt"), line = q(".cf-line"), tip = q(".cf-tip"), veil = q(".cf-veil");
  const listings = new Map<string, Listing>();
  const received = new Set<string>();
  let building = buildLevels(listings, received);
  let index = 0, {level, tables: TABLES, rows: ROWS} = building[index]!;
  let SHIFT = (ROWS-1)*BAND, H = 1200 + SHIFT, world = buildWorld(TABLES, ROWS, level);
  let nav = navigation(world.obstacles, world.people, H);
  const low = (y: number) => y > 650 ? y + SHIFT : y;
  let floorArt: HTMLCanvasElement | HTMLImageElement | undefined;
  let cachedGoal: Area | null = null, cachedRoute: Pt[] = [], cacheX = 0, cacheY = 0;
  let riding = false, arriveAt = -10, waypoint: Area | null = null;
  const liftHUD = q<HTMLButtonElement>(".cf-floor");
  function badge(): void {
    liftHUD.querySelector("span")!.textContent = String(index + 1).padStart(2, "0");
    liftHUD.querySelector("b")!.textContent = level.name;
    liftHUD.setAttribute("aria-label", level.name + ", floor " + (index + 1) + ". Choose floor (L)");
    host.style.setProperty("--accent", level.accent);
  }
  badge();
  const I: Record<string, HTMLImageElement> = {}, sounds: Record<string, HTMLAudioElement> = {}, pressed = new Set<string>();
  let skin = "player";
  try { const v = localStorage.getItem("od.casino.look"); if (v && ["player", "lady"].includes(v)) skin = v; } catch { /* default */ }
  const hero = { x: SPAWN[0], y: SPAWN[1], skin, dir: 0, phase: 0, moving: false };
  const cam = { x: 800, y: 0, k: 1, zoom: 2 };
  const spawnGuests = (): Patrol[] => world.patrols.map(({ skin: s, waypoints }, i) => ({ skin: s, waypoints, x: waypoints[0]![0], y: waypoints[0]![1], dir: i * 2, phase: 0, step: 0, wait: i * 0.81 + 0.3, path: [] }));
  let patrols = spawnGuests();
  let dest = Object.fromEntries(world.areas.map((a) => [a.id, a])) as Record<string, Area>;
  let w = 0, h = 0, dpr = 1, clock = 0, was = 0, soundOn = false, moved = false, ready = false, shown = true, panelOpen = false;
  let path: Pt[] = [], target: Area | null = null, near: Area | null = null, chair: { x: number; y: number; dir: number } | null = null, hover: Area | null = null;
  let press: { id: number; x: number; y: number; pt: Pt } | null = null, stick: { x: number; y: number; run: boolean; ox: number; oy: number } | null = null;
  let noticeUntil = 0, slotTime = -100, slotId: string | null = null, serving: { name: string; color: string; end: number } | null = null, lastTick = -1;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const keysOff = (): void => { pressed.clear(); stick = press = null; };
  const cancel = (): void => { path = []; target = null; };
  // Whole floor is the entry view. Leave the controls their own space, and
  // keep the brass perimeter and the outermost leaves inside all four edges.
  let topSpace=70, bottomSpace=74;
  function camera(dt: number, reset = false): void {
    const roomH = Math.max(80,h-topSpace-bottomSpace);
    const fit = Math.max(.01,Math.min((w-16)/(W+32),roomH/(H+28)));
    const base = Math.max(fit,Math.min(Math.max(w/1600,h/1040),Math.max(w/682,h/1330),h/474));
    const want = [base,base*1.37,fit][cam.zoom]!;
    const follow = reset || reduce ? 1 : 1 - Math.exp(-9*dt);
    cam.k += (want-cam.k)*follow;
    if (Math.abs(want-cam.k)<1e-5) cam.k=want;
    const a=w/(2*want), b=roomH/(2*want);
    const centerX=a>=W/2?W/2:clamp(hero.x,a,W-a);
    const centerY=b>=H/2?H/2:clamp(hero.y-Math.min(cam.zoom===0?115:50,b*.29),b,H-b);
    cam.x+=(centerX-cam.x)*follow;
    cam.y+=(centerY+(bottomSpace-topSpace)/(2*want)-cam.y)*follow;
  }
  function resize(): void {
    if(transition&&(w!==innerWidth||h!==innerHeight))finishBlend();
    w=Math.max(1,innerWidth); h=Math.max(1,innerHeight);
    dpr=Math.min(devicePixelRatio||1,2,2650/w,2120/h);
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    topSpace=Math.ceil(Math.max(q(".cf-top").getBoundingClientRect().bottom,liftHUD.getBoundingClientRect().bottom))+13;
    bottomSpace=Math.ceil(parseFloat(getComputedStyle(q(".cf-foot")).bottom)||0)+60;
    backdrop=null;
    camera(0,true);
    if(ready&&shown)paint();
  }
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

  // Cache at most one surface per level in the current three-level building.
  // On a return ride the simulator never needs to re-tint 4.3 million pixels.
  const surfaces=new Map<string,{rows:number,art:HTMLCanvasElement|HTMLImageElement}>();
  function surface(l:Level=level,rows=ROWS):HTMLCanvasElement|HTMLImageElement {
    const hit=surfaces.get(l.id);
    if(hit?.rows===rows)return hit.art;
    const art=composeFloor(I.floor!,l,rows);
    if(surfaces.size>=3 && !hit) surfaces.delete(surfaces.keys().next().value!);
    surfaces.set(l.id,{rows,art});
    return art;
  }
  function chooseLevel(next: number, preserve = false): void {
    const oldShift = SHIFT;
    const src = building[next]!;
    index = next; level = src.level; TABLES = src.tables; ROWS = src.rows;
    SHIFT = (ROWS - 1) * BAND; H = 1200 + SHIFT;
    stand(); keysOff(); cancel(); hero.moving = false; slotId = null; waypoint = near = hover = null;
    world = buildWorld(TABLES, ROWS, level); nav = navigation(world.obstacles, world.people, H);
    patrols = spawnGuests();
    dest = Object.fromEntries(world.areas.map(a => [a.id, a]));
    tip.style.display = "none";
    if (preserve && hero.y > 650 + Math.min(SHIFT,oldShift)) {
      // Keep the lower lounge anchored when a server adds a row. When a
      // row disappears, a guest in that aisle returns to the retained aisle.
      hero.y = Math.max(650 + SHIFT, hero.y + SHIFT - oldShift);
    }
    if (!preserve || !nav.allowed(hero.x, hero.y)) Object.assign(hero, {x: 800, y: 438, dir: 0});
    guests.clear(); lastSent = ""; badge();
    if (I.floor?.naturalWidth) floorArt = surface();
    if (ready) { camera(0,true); if(!riding)status(); announce(1); }
  }
  // Crossfade two registered views. The old room stays at full opacity while the
  // next surface is built. One animation clock owns the ride and the opening.
  let transition: {old: HTMLCanvasElement; elapsed:number; duration:number; onEnd:()=>void} | null = null;
  function capture(): HTMLCanvasElement | null {
    if(!ready||!shown||reduce||!canvas.width||!canvas.height)return null;
    const old=document.createElement("canvas");
    old.width=canvas.width;old.height=canvas.height;
    old.getContext("2d",{alpha:false})!.drawImage(canvas,0,0);
    return old;
  }
  function finishBlend():void {
    const prev=transition; transition=null;
    if(prev){prev.old.width=prev.old.height=1;prev.onEnd()}
  }
  function ride(next: number, destination?: string): void {
    if(next<0||next>=building.length||riding||!shown)return;
    const mark=()=>{
      waypoint=destination?dest[destination]??null:null;
      if(waypoint)toast("Follow the gold route to "+TABLES.find(t=>t.key===destination)!.name,3);
    };
    if(next===index){stand();mark();return}
    finishBlend();
    const old=capture();
    riding=true;keysOff();cancel();sfx("chip");hero.moving=false;noticeUntil=0;
    prompt.hidden=line.hidden=notice.hidden=true;
    chooseLevel(next); arriveAt=clock;
    const done=()=>{riding=false;mark();sfx("cashier",.26);status()};
    if(!old){done();return}
    transition={old,elapsed:0,duration:.84,onEnd:done};
  }
  function locate(key: string): void {
    const next=building.findIndex(b=>b.tables.some(t=>t.key===key));
    if(next<0 || atTable===key) return;
    if(next!==index) chooseLevel(next);
    const area=dest[key];if(!area)return;
    Object.assign(hero,{x:area.tx,y:area.ty,dir:area.dir,moving:false});atTable=key;lastSent="";
    if(ready) {camera(0,true);announce(1)}
  }
  function directoryData(bj?: Listing[], rl?: Listing[]): void {
    let dirty = false;
    for (const [kind, result] of [["bj",bj],["rl",rl]] as const) {
      if (!result) continue;
      if (!received.has(kind)) { received.add(kind); dirty=true; }
      const fresh = new Set(result.map(t=>kind+":"+t.id));
      for (const k of listings.keys()) if(k.startsWith(kind+":") && !fresh.has(k)){ listings.delete(k);dirty = true; }
      for (const t of result) {
        const key = kind + ":" + t.id, old = listings.get(key);
        if (!old || old.name!==t.name || old.seats!==t.seats || old.min!==t.min || old.max!==t.max) dirty=true;
        listings.set(key,t);
      }
    }
    if(!dirty)return;
    const prior = building[index]!.tables;
    building=buildLevels(listings, received);
    if(JSON.stringify(prior)!==JSON.stringify(building[index]!.tables)) {
      const old=(!transition && ROWS!==building[index]!.rows) ? capture() : null;
      chooseLevel(index,true);
      if(old) transition={old,elapsed:0,duration:.46,onEnd:()=>{}};
    }
    if (pendingTable) locate(pendingTable);
  }
  let pendingTable = "";

  // ---- the other players, from the live room ----
  const guests = new Map<string, Guest>();
  function setGuest(id: string, p: Record<string, unknown>): void {
    if ((p.level ?? LEVELS[0]!.id) !== level.id) { guests.delete(id); return; }
    let x = Number(p.x), y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const seat = !!p.seat, table = typeof p.t === "string" ? p.t : "";
    let s = String(p.s ?? "player"); if (!SKINS.includes(s)) s = "player"; if (seat && !SEATED.includes(s)) s = "player";
    let dir = Number(p.d); if (!Number.isInteger(dir) || dir < 0 || dir > 7) dir = 0;
    const tbl = TABLES.find((t) => t.key === table), st = Number(p.st);
    if (table && !tbl) { guests.delete(id); return; }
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
    const m = { level: level.id, x: Math.round(hero.x), y: Math.round(hero.y), d: hero.dir, s: hero.skin, seat: chair ? 1 : 0, t: atTable, st: mySeat ?? 0, n: hooks.name };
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
    prompt.hidden = !show || clock < noticeUntil;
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
    if(transition){
      transition.elapsed+=dt;
      if(transition.elapsed>=transition.duration)finishBlend();
    }
    patrols.forEach((p, i) => {
      if (p.wait > 0) { p.wait -= dt; p.moving = false; return; }
      if (!p.path.length) { p.step = (p.step + 1) % p.waypoints.length; const wp = p.waypoints[p.step]!; p.path = nav.route(p.x, p.y, wp[0], wp[1]); if (!p.path.length) { p.wait = 1; return; } }
      const [x, y] = p.path[0]!, d = Math.hypot(x - p.x, y - p.y) || 1, px = p.x + (x - p.x) / d * 21, py = p.y + (y - p.y) / d * 15;
      if (Math.hypot(px - hero.x, (py - hero.y) / 0.7) < 43) { p.moving = false; if ((p.blocked = (p.blocked ?? 0) + dt) > 1.45) { p.blocked = 0; p.path = []; p.wait = 0.3; } return; }
      p.blocked = 0; move(p, dt, p.path, 60 + i * 4);
      if (!p.path.length) p.wait = 1.2 + ((p.step * 7 + i) % 4) * 0.76;
    });
    if (riding || hooks.busy() || panelOpen) { keysOff(); hero.moving = false; announce(dt); return; }
    const key = (a: string, b: string): number => +(pressed.has(a) || pressed.has(b));
    let mx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"), my = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
    if (stick) { mx = stick.x; my = stick.y; }
    const running = !!key("ShiftLeft", "ShiftRight") || !!stick?.run;
    if (mx || my) { stand(); cancel(); }
    if (!chair) move(hero, dt, path, running ? 269 : 156, mx, my);
    if (target && !path.length) { const a = target; target = null; hero.moving = false; hero.dir = a.dir; if (Math.hypot(hero.x - a.tx, hero.y - a.ty) < 3) interact(a); }
    if (waypoint && nearest()?.id === waypoint.id) waypoint = null;
    camera(dt); status(); announce(dt);
  }
  function go(area: Area | null, x = area?.tx ?? hero.x, y = area?.ty ?? hero.y): void {
    stand(); keysOff(); path = nav.route(hero.x, hero.y, x, y); target = path.length ? area : null;
    if (area && !path.length && Math.hypot(hero.x - area.tx, hero.y - area.ty) < 3) interact(area);
    noticeUntil = 0; hover = null; tip.style.display = "none";
  }
  function stand(): void { if (!chair) return; Object.assign(hero, chair); chair = null; hero.moving = false; }
  let veilAnimation:Animation|null=null;
  function closePanel(): void {
    panelOpen=false;keysOff();cancel();status();canvas.focus({preventScroll:true});
    veilAnimation?.cancel();
    if(reduce) {veil.hidden=true;return}
    veil.style.pointerEvents="none";veil.inert=true;
    veilAnimation=veil.animate([{opacity:1},{opacity:0}],{duration:145,easing:"ease-out"});
    veilAnimation.onfinish=()=>{if(!panelOpen)veil.hidden=true;};
  }
  function panel(title: string, desc: string, list: Array<[string, string, () => void, boolean?]>): void {
    panelOpen = true; keysOff(); cancel(); tip.style.display = "none";
    veil.querySelector("h2")!.textContent = title; veil.querySelector("p")!.textContent = desc;
    const opts = veil.querySelector(".cf-opts")!; opts.replaceChildren();
    for (const [name, detail, fn, off] of list) {
      const b = document.createElement("button"), a = document.createElement("b"), e = document.createElement("span");
      a.textContent = name; e.textContent = detail; b.append(a, e); b.disabled = !!off;
      b.onclick = () => { closePanel(); fn(); }; opts.append(b);
    }
    veilAnimation?.cancel();veil.inert=false;veil.style.pointerEvents="";
    veil.hidden=false;
    if(!reduce)veilAnimation=veil.animate([{opacity:0},{opacity:1}],{duration:135,easing:"ease-out"});
    q(".cf-box").scrollTop = 0; (veil.querySelector(".cf-x") as HTMLElement).focus({ preventScroll: true }); status();
  }
  function lifts(): void {
    panel("Elevator", "Choose your destination.", building.map(({level: l, tables}, i) =>
      [String(i+1).padStart(2,"0")+"   "+l.name, i===index ? "You are here" : tables.length+" tables  "+(i>index ? "↑" : "↓"), () => ride(i), i===index]));
    veil.querySelectorAll<HTMLButtonElement>(".cf-opts button").forEach((b,i) => {
      b.querySelector("b")!.style.color = LEVELS[i]!.accent;
      if(i===index)b.dataset.selected="true";
    });
  }
  function directory(from = ""): void {
    panel(from === "cashier" ? "Cashier" : "Table directory", "Choose a table to mark the route. For another floor, the lift takes you there first.", []);
    const opts = veil.querySelector(".cf-opts")!;
    const option = (parent: Element, title: string, fine: string, action: ()=>void): void => {
      const b = document.createElement("button"), l = document.createElement("b"), r = document.createElement("span");
      l.textContent=title; r.textContent=fine; b.append(l,r); b.onclick=()=>{closePanel();action()};parent.append(b);
    };
    if(from==="cashier")option(opts,"Prize wheel","One free spin daily",()=>hooks.wheel());
    if(from==="entrance")option(opts,"Leave the casino","Back to map",()=>hooks.map());
    building.forEach(({level: l,tables},i) => {
      const block=document.createElement("section"), head=document.createElement("h3");
      head.style.color=l.accent;
      head.textContent=String(i+1).padStart(2,"0")+"   "+l.name+(i===index?"   ·   here":"");
      block.append(head); opts.append(block);
      for(const t of tables) {
        const o=hooks.occupancy(t), n=o?.names.length ?? 0, total=o?.max??t.seats.length;
        const full=!!o&&n>=total, label=t.kind==="blackjack"?"Blackjack":"Roulette";
        const title=t.name.toLowerCase().includes(label.toLowerCase())?t.name:label+" · "+t.name;
        option(block,title,t.stakes+(t.spin ? " · "+t.spin : "")+" · "+(full?"Full":o?(total-n)+" open":"—"), ()=>ride(i,t.key));
      }
    });
  }
  function interact(area: Area | null): void {
    if (panelOpen || !shown || riding || hooks.busy()) return;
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
    else if (id === "lift" || (id === "entrance" && index > 0)) lifts();
    else if (id === "entrance") directory("entrance");
    else if (id === "piano") { setSound(!soundOn); toast(soundOn ? "Now playing  ·  Midnight Suite" : "Music paused"); }
    else if (id === "lounge") {
      if (Math.abs(hero.x - area.tx) > 22 || Math.abs(hero.y - area.ty) > 32) { toast("Walk up to the sofa first."); return; }
      chair = { x: hero.x, y: hero.y, dir: hero.dir }; hero.x = 1274; hero.y = low(946); hero.dir = 0; sfx("felt");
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
    if (riding || panelOpen || !ready || hooks.busy()) return;
    const a = b.dataset.cf;
    if (a === "map") hooks.map(); else if (a === "bag") { keysOff(); hooks.inventory(); } else if (a === "floors") lifts(); else if (a === "guide") directory(); else if (a === "sound") setSound(!soundOn); else if (a === "zoom") zoom(); else if (a === "look") look();
  });
  prompt.onclick = () => interact(near);
  veil.addEventListener("click", (e) => { if (e.target === veil) closePanel(); });
  (veil.querySelector(".cf-x") as HTMLElement).onclick = closePanel;
  const commands = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
  addEventListener("keydown", (e) => {
    if (!ready || !shown || riding || e.altKey || e.metaKey || e.ctrlKey) return;
    if (hooks.busy()) { keysOff(); return; }
    if (e.code === "KeyI" && !panelOpen && !e.repeat) { keysOff(); hooks.inventory(); return; }
    if (e.code === "Escape") { if (panelOpen) closePanel(); else { cancel(); stand(); waypoint=null; } return; }

    if (panelOpen) {
      if (e.key === "Tab") {
        const tabs = [...veil.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const at = tabs.findIndex(el => el === document.activeElement);
        if (tabs.length) {
          e.preventDefault();
          tabs[(at + tabs.length + (e.shiftKey ? -1 : 1)) % tabs.length]?.focus();
        }
      }
      return;
    }
    if (commands.includes(e.code)) { e.preventDefault(); pressed.add(e.code); return; }
    if (e.repeat) return;
    if (e.code === "KeyE") interact(near); else if (e.code === "KeyZ") zoom(); else if (e.code === "KeyM") directory(); else if(e.code==="KeyL") lifts();
  });
  addEventListener("keyup", (e) => pressed.delete(e.code)); addEventListener("blur", keysOff);
  document.addEventListener("visibilitychange", () => { was = 0; keysOff(); if (document.hidden) Object.values(sounds).forEach((a) => a.pause()); else if (soundOn && shown) setSound(true); });
  canvas.onpointerdown = (e) => { if (!ready || riding || panelOpen || hooks.busy() || e.button !== 0 || !e.isPrimary) return; canvas.setPointerCapture(e.pointerId); press = { id: e.pointerId, x: e.clientX, y: e.clientY, pt: worldPoint(e.clientX, e.clientY) }; };
  canvas.onpointermove = (e) => {
    if (panelOpen || !ready || riding) return;
    if (press && e.pointerId === press.id && e.pointerType !== "mouse") {
      const dx = e.clientX - press.x, dy = e.clientY - press.y, d = Math.hypot(dx, dy);
      if (d > 10 || stick) { cancel(); stick = { x: dx / 42, y: dy / 42, run: d > 70, ox: press.x, oy: press.y }; tip.style.display = "none"; }
      return;
    }
    if (e.pointerType !== "mouse") return;
    const pt = worldPoint(e.clientX, e.clientY); hover = signAt(e.clientX,e.clientY) ?? pick(pt[0],pt[1]) ?? null;
    canvas.style.cursor = hover ? "pointer" : "default"; tip.style.display = hover && !signAt(e.clientX,e.clientY) ? "block" : "none";
    if (hover) { tip.textContent = hover.title; tip.style.left = `${Math.max(8, Math.min(w - tip.offsetWidth - 8, e.clientX + 14))}px`; tip.style.top = `${Math.max(8, e.clientY - 42)}px`; }
  };
  canvas.onpointerleave = () => { tip.style.display = "none"; hover = null; };
  canvas.onpointerup = (e) => {
    if (press && e.pointerId === press.id) {
      const tap= !stick && Math.hypot(e.clientX-press.x,e.clientY-press.y)<9;
      const point = press.pt;
      press = stick = null;
      if(tap && !panelOpen && !riding && !hooks.busy()){
        const area=signAt(e.clientX,e.clientY)??pick(...point);
        if(area?.id==="lift") lifts();
        else if(area && near===area) interact(area);
        else if(!area && (point[0]<0||point[0]>W||point[1]<0||point[1]>H)) return;
      }
    }
  };
  canvas.onpointercancel = keysOff;
  let resizeFrame=0;
  addEventListener("resize",()=>{
    resize();
    cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>resize());
  });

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
    // (no glow, ring or marker follows you: owner, "remove the yellow glowing thing following my character")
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
    if (k === "brass" && y < low(1159)) for (const [col, size, off] of [["#3c1020", 9, 2], ["#a11429", 6, 0], ["#eb6457", 1.5, -2]] as Array<[string, number, number]>) {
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
  let backdrop:HTMLCanvasElement|null=null;
  // Cache the dark patterned surround. Only the floor and the live signs animate.
  function surround():void{
    if(!backdrop){
      backdrop=document.createElement("canvas");
      backdrop.width=canvas.width;backdrop.height=canvas.height;
      const b=backdrop.getContext("2d",{alpha:false})!;
      b.scale(dpr,dpr);
      const size=Math.max(w,h)*.67;
      const vignette=b.createRadialGradient(w/2,h*.46,0,w/2,h*.46,size);
      vignette.addColorStop(0,"#283032");vignette.addColorStop(.5,"#102024");vignette.addColorStop(1,"#070c12");
      b.fillStyle=vignette;b.fillRect(0,0,w+1,h+1);
      const d=66;
      b.strokeStyle="#e9c08410";b.lineWidth=.8;
      b.beginPath();
      for(let j=-1;j<=h/d+1;j++)for(let i=-1;i<=w/(d*2)+1;i++){
        const x=i*2*d+(j%2)*d, y=j*d;
        for(const a of [.33,.58,.84,1]){
          b.moveTo(x,y);b.lineTo(x+d*a,y-d*a);b.lineTo(x,y-d*2*a);b.lineTo(x-d*a,y-d*a);b.closePath();
        }
      }
      b.stroke();
      for(const k of [-1,1]){
        const x=w/2+k*w*.365;
        const gold=b.createRadialGradient(x,0,0,x,0,h*.89);
        gold.addColorStop(0,"#e9ac5650");gold.addColorStop(.31,"#ecc06f14");gold.addColorStop(1,"#ecc06f00");
        b.fillStyle=gold;b.fillRect(0,0,w+1,h+1);
      }
    }
    g.drawImage(backdrop,0,0,w,h);
  }
  function rim(left:number,top:number,width:number,height:number):void{
    g.save();
    const gold=g.createLinearGradient(0,top,0,top+height);
    for(const [t,c] of [[0,"#ffde95"],[.08,"#885937"],[.5,"#eac37c"],[.86,"#724a2d"],[1,"#ffda91"]] as const)gold.addColorStop(t,c);
    g.lineWidth=1.3;g.strokeStyle=gold;
    g.strokeRect(left-3,top-3,width+6,height+6);
    g.lineWidth=.7;g.strokeStyle="#b68b5577";g.strokeRect(left-6,top-6,width+12,height+12);
    for(const x of [left-3,left+width+3])for(const y of [top-3,top+height+3]){
      diamond(x,y,6,"#daba7f");diamond(x,y,3,"#5e351a");
    }
    g.restore();
  }

  // The overview uses the unused margins for the same table names and limits.
  // In follow mode the existing labels stay above their tables.
  const signs:Array<{x:number;y:number;hw:number;hh:number;key:string}>=[];
  function signAt(px:number,py:number):Area|undefined {
    const card=signs.find(s=>Math.abs(px-s.x)<=s.hw && Math.abs(py-s.y)<=s.hh);
    return card?dest[card.key]:undefined;
  }
  function signsLayout(){
    const width=W*cam.k,height=H*cam.k;
    const left=w/2-cam.x*cam.k,top=h/2-cam.y*cam.k;
    const roomX=Math.min(left,w-left-width),roomY=Math.min(top-topSpace,h-bottomSpace-top-height);
    const wide=roomX>=195 && BAND*cam.k>=76;
    const tall=!wide&&roomY>86&&ROWS<=2&&w>=305;
    return {width,height,left,top,wide,tall};
  }
  function drawSigns(layout:ReturnType<typeof signsLayout>):void{
    signs.length=0;
    const {wide,tall,left,top,width,height}=layout;
    if(!wide&&!tall)return;
    for(const table of TABLES){
      const side=table.x<800?-1:1, first=table.y<604+BAND;
      const edge=side<0?left:left+width,margin=side<0?edge:w-edge;
      const x=wide?edge+side*margin*.50:w*(side<0?.25:.75);
      const y=wide?top+(table.y-64)*cam.k:first?(topSpace+top)/2:(h-bottomSpace+top+height)/2;
      const hw=wide?Math.min(156,margin*.398):Math.min(w*.25-7,133);
      const hh=wide?Math.min(62,BAND*cam.k*.415):33;
      const active=hover?.id===table.key||waypoint?.id===table.key||near?.id===table.key;
      const taken=hooks.occupancy(table), max=taken?.max??table.seats.length, seated=taken?.names.length??0;
      const accent=active?"#fff0bc":level.accent, isFull=seated>=max;
      const small=tall||hh<53;
      const scale=small?1:Math.min(1.12,hw/116);
      g.save();g.translate(x,y);
      if(wide){
        const stop=edge-x+side*12;
        const a=-side*hw;
        g.beginPath();g.moveTo(a,0);g.lineTo(stop,0);
        g.lineWidth=1;g.strokeStyle=accent+"82";g.stroke();
        diamond(stop,0,5,accent);
      }
      const inset=small?8:13;
      g.beginPath();
      g.moveTo(-hw+inset,-hh); g.lineTo(hw-inset,-hh); g.lineTo(hw,-hh+inset);
      g.lineTo(hw,hh-inset);g.lineTo(hw-inset,hh);g.lineTo(-hw+inset,hh);g.lineTo(-hw,hh-inset);g.lineTo(-hw,-hh+inset);g.closePath();
      g.fillStyle=active?"#223138f5":"#081217d8";g.fill();
      g.lineWidth=active?1.6:1;g.strokeStyle=accent+(active?"ff":"82");g.stroke();
      g.textAlign="center";g.textBaseline="middle";
      const text=(s:string,y:number,font:string,color:string)=>{
        g.fillStyle=color;g.font=font;g.fillText(s,0,y,2*hw-14);
      };
      const game=table.kind==="roulette"?"ROULETTE":"BLACKJACK";
      const title=table.name;
      const available=taken ? isFull?"Full":(max-seated)+" open" : "Checking";
      const price=table.stakes.replace(" to "," – ").replace(" a spot"," / spot").replace(" a spin"," / spin");
      if(small){
        text(game+"   ·   "+available,-18,"600 10px system-ui",isFull?"#ff8a7e":accent);
        text(title,0,"bold 15px Georgia,serif","#fff3d9");
        text(price,18,"12px system-ui","#e2ded0");
      }else{
        text(game,-hh*.64,"600 "+(11*scale)+"px system-ui",accent);
        text(title,-hh*.19,"bold "+(21*scale)+"px Georgia,serif","#fff2d6");
        text(price,hh*.235,"500 "+(13*scale)+"px system-ui","#dfdfda");
        text(available,hh*.664,"600 "+(11*scale)+"px system-ui",isFull?"#ff9182":"#98d9bf");
        for(const side of [-1,1])diamond(side*hw*.83,0,4.5,accent);
      }
      g.restore();signs.push({x,y,hw,hh,key:table.key});
    }
  }
  function paint(): void {
    g.setTransform(dpr,0,0,dpr,0,0);
    surround();
    const layout=signsLayout();
    rim(layout.left,layout.top,layout.width,layout.height);
    g.imageSmoothingQuality="high";
    g.save(); g.translate(w / 2, h / 2); g.scale(cam.k, cam.k); g.translate(-cam.x, -cam.y);
    g.beginPath();g.rect(0,0,W,H);g.clip();
    if(floorArt)g.drawImage(floorArt,0,0,W,H);
    const tDoor=clamp(1-(clock-arriveAt-.31)/.69,0,1);
    elevator(g,level,index,reduce?0:tDoor*tDoor*(3-2*tDoor));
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

    if (waypoint && (cachedGoal !== waypoint || Math.hypot(cacheX - hero.x, cacheY - hero.y) > 10)) {
      cachedGoal = waypoint; cacheX = hero.x; cacheY = hero.y;
      cachedRoute = nav.route(hero.x, hero.y, waypoint.tx, waypoint.ty);
    }
    const guide = waypoint ? cachedRoute : path;
    if (guide.length) {
      g.save(); g.beginPath(); g.moveTo(hero.x, hero.y); for (const [x, y] of guide) g.lineTo(x, y);
      g.lineWidth = 3.2 / cam.k; g.setLineDash([1, 11 / cam.k]); g.lineCap = "round"; g.lineDashOffset = reduce ? 0 : -clock * 18; g.strokeStyle = "#ffdf83f0"; g.stroke(); g.restore();
      const [x, y] = guide[guide.length - 1]!, d = 3 * Math.sin(6 * clock); oval(x, y, 18 + d, 9 + d / 2, "#f6da8533", "#ffe59e", 1.9); diamond(x, y - 3, 6, "#ffeca8");
    }
    for (const n of actors) if (n.pose !== "staff" && n.pose !== "seat" && !(n === hero && chair)) {
      pool(g, n.x + 18, n.y + 6, 42, 11, "12,5,26", 0.53, 0.26);
      shadow(n.x, n.y + 1, 26, 9);
    }
    const layers: any[] = (world.props.filter((p) => !flat.has(p.kind)) as any[]).concat(actors)
      .sort((a, b) => (a.z ?? (a.pose === "seat" ? a.y + 8 : a.y)) - (b.z ?? (b.pose === "seat" ? b.y + 8 : b.y)));
    for (const l of layers) if (l.kind) furniture(l); else actor(l);
    if(!layout.wide&&!layout.tall) for (const t of TABLES) {
      const o = hooks.occupancy(t), n = o?.names.length ?? 0, max = o?.max ?? t.seats.length, top = t.y - 236;
      g.font = "700 15px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const a = t.name, b2 = `${t.stakes} · ${n ? `${n}/${max} seated` : o ? "empty" : "checking"}`, tw = Math.max(g.measureText(a).width, g.measureText(b2).width * 0.86) + 24;
      g.fillStyle = "rgba(10,12,16,.82)"; g.strokeStyle = n >= max ? "#e0584c" : n ? "#4fd1c5" : "#d4a843"; g.lineWidth = 2;
      g.beginPath(); g.roundRect(t.x - tw / 2, top - 22, tw, 44, 12); g.fill(); g.stroke();
      g.fillStyle = "#ffe0a3"; g.fillText(a, t.x, top - 8);
      g.font = "600 13px system-ui, sans-serif"; g.fillStyle = n >= max ? "#ff9f93" : n ? "#9fe9dc" : "#d8cfbf"; g.fillText(b2, t.x, top + 10);
    }
    g.restore();
    drawSigns(layout);
    if(transition) {
      const {old,elapsed,duration}=transition;
      const a=clamp(elapsed/duration,0,1);
      g.save();g.globalAlpha=1-a*a*(3-2*a);
      g.drawImage(old,0,0,w,h);g.restore();
    }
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
    if(I.floor?.naturalWidth) floorArt = surface();
    // (the floor opens once your own character can be drawn, so you never appear first as the pack's stand-in; at
    // most 6 s, then it opens anyway)
    const t0 = performance.now();
    await new Promise<void>((ok) => { const wait = (): void => { if (!hooks.heroReady || hooks.heroReady() || performance.now() - t0 > 6000) ok(); else window.setTimeout(wait, 60); }; wait(); });
    ready = true; resize(); q(".cf-boot").hidden = true; status();
    // Warm the next two levels separately as the browser finds spare time.
    if(I.floor?.naturalWidth && "requestIdleCallback" in window) {
      for(const item of building.filter(b=>b.level!==level).slice(0,2)) {
        window.requestIdleCallback(()=>{
          const current=building.find(b=>b.level.id===item.level.id);
          if(current&&shown&&!hero.moving&&!transition)surface(current.level,current.rows);
        });
      }
    }
    try { if (localStorage.getItem("od.casino.music") === "1") toast("Tap the speaker for music"); } catch { /* fine */ }
    canvas.focus({ preventScroll: true });
  });
  requestAnimationFrame(tick);

  return {
    directoryData, locate(key: string): void {pendingTable=key; locate(key);},
    // back on the floor where you stood (in front of the table you left)
    show(): void {
      pendingTable = ""; shown = true; host.hidden = false; atTable = ""; mySeat = null; lastSent = ""; keysOff(); cancel(); was = 0;
      if (ready) { resize(); status(); }
      if (soundOn) setSound(true);
      canvas.focus({ preventScroll: true });
    },
    hide(): void { finishBlend(); shown = false; host.hidden = true; keysOff(); cancel(); Object.values(sounds).forEach((a) => a.pause()); },
    setCash(n: number): void { const el = host.querySelector("[data-cf-cash]"); if (el) el.textContent = `$${Math.round(n).toLocaleString("en-US")}`; },
    visible: () => shown,
    seat(n: number | null): void { mySeat = n; lastSent = ""; },
  };
}
