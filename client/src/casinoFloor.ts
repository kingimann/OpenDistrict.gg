import {paintLift} from "./casinoLift.js";
import { paintChair, paintStool } from "./casinoChairs.js";
import { SIT_DOWN_SECONDS, STAND_UP_SECONDS, IDLE_SECONDS, sitClip, drawSeated, standFeet, facingChair } from "./casinoSit.js";
import { SitFigure, SIT_SECONDS } from "./casinoLounge.js";
import { spritesOf as castSprites } from "./casinoCast.js";
import { drawClip } from "./kian.js";
import { paintWing } from "./casinoWing.js";
import { paintTable } from "./casinoFurniture.js";
import { drawCell } from "./sheetcache.js";
import { paintCasinoProp } from "./casinoProps.js";
import { CASINO_TIPS, rotateTips, stageHTML, startStage } from "./loadstage.js";
import { pool } from "./sceneDepth.js";
import { ACTIONS, isKey, keyName, keyOf, type Action } from "./controls.js";
import { buildLevels, LEVELS, BAND, composeFloor, elevator, type TableDef, type Level, type Listing } from "./casinoLevels.js";
export type { TableDef, Listing } from "./casinoLevels.js";
// Each level has its own geometry, navigation graph and guest list. The host keeps
// handling games and payments. Walking uses the original keyboard and touch controls.
import type { Room } from "./room.js";
import { Track, netBadge } from "./net.js";
import type { KianLook } from "./kian.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Pt = [number, number];
interface Prop { kind: string; x: number; y: number; w: number; h: number; z: number }
interface Person { skin: string; x: number; y: number; dir: number; pose: string; id: number; phase?: number; moving?: boolean }
interface Area { id: string; title: string; action: string; tx: number; ty: number; fronts: number[][]; hit: number[][]; dir: number }
interface Walker { x: number; y: number; dir: number; phase: number; moving?: boolean; skin: string }
interface Patrol extends Walker { waypoints: Pt[]; step: number; wait: number; path: Pt[]; blocked?: number }
interface Guest extends Walker { tx: number; ty: number; rest: boolean; remote: true; name: string; table: string; seen: number; sit?: boolean; watching?:string; perch?: Perch | null; track: Track; sent: number; catchUp?: boolean; via?: Pt[] }
// Taking a stool at a table on the floor (casinoSit.ts): the last steps to the spot just past the stool, a turn to face
// the table, then lowering onto it (k 0 to 1); getting up is k back to 0, then the steps back to where they came from.
// (hold: the turn waits there, facing the table, until the server has said which seat is yours, at the latest by then)
interface Perch { key: string; idx: number; stool: Pt; spot: Pt; k: number; phase: "walk" | "turn" | "sit" | "up" | "away"; since: number; back?: Pt | undefined; route?: Pt[]; hold?: number | undefined }
export interface FloorHooks {
  playerReady?:Promise<void>;
  table(t: TableDef, watch?:boolean): void;                   // sit down at a table: its game opens (the floor hides itself first)
  occupancy(t: TableDef): { names: string[]; max: number; seats?: Array<{ seat: number; name: string }> } | null;   // who sits there, from the server (for the sign over it; seats: by seat number, when known)
  // who sits at which seat of a table, asked of the server now (the floor's stool for you is the seat the server will
  // give you: the lowest free one); null when it could not say
  seats?(t: TableDef): Promise<Array<{ seat: number; name: string }> | null>;
  // take a seat at a table now (the server's seat number), before the walk to its stool; null when it could not
  join?(t: TableDef): Promise<number | null>;
  // draws a person in the game's own look (the player's character, or another player's from the live room); false:
  // not ready yet (the pack's figure is drawn meanwhile). id null: you.
  paint(g: CanvasRenderingContext2D, id: string | null, x: number, y: number, dir: number, moving: boolean, phase: number, h: number, running?: boolean): boolean;
  wheel(): void;                              // the prize wheel
  map(): void;                                // leave the casino
  inventory(): void;                          // open your inventory (I, or the bag button)
  busy(): boolean;                            // something is open over the floor (the inventory): no walking
  heroReady?(): boolean;
  paintNpc?(g: CanvasRenderingContext2D, skin: string, x: number, y: number, dir: number, moving: boolean, phase: number, h: number): boolean;   // the house's people, drawn like you                      // your own character's pictures are loaded (the floor waits for them)
  name: string;
  room: Room | null;
  // a player's own look (id null: you), for the table's 3D figures (casinoCast.ts); dressed: wearing found clothes
  lookOf?(id: string | null): { lk: KianLook; dressed: boolean; o?: string[] } | null;
}
export interface Bystander {
  id:string; name:string; x:number; y:number; moving:boolean; phase:number; dir:number; table:string; watching:string;
}
export interface TableWorld {
  floor:number; art:Record<string,HTMLImageElement>;
  anchor:[number,number]; people:Bystander[]; portrait:(id:string|null,row:number)=>HTMLCanvasElement|undefined;
  person:FloorHooks["paint"]; name:string;
  // the house's people (dealers, guests, a seated player who is not in the live room), drawn like you: the game's
  // characters in wardrobe outfits (owner: no pack stand-ins); false/undefined while not ready
  npc?:FloorHooks["paintNpc"]; npcPortrait:(key:string,row:number)=>HTMLCanvasElement|undefined;
  lookOf?:FloorHooks["lookOf"];
}
export interface Floor {
  focus(key:string):Promise<void>; scene():TableWorld;
  directoryData(bj?: Listing[], roulette?: Listing[]): void;
  locate(key: string): void;
  show(): void; hide(): void; setCash(n: number): void; visible(): boolean; seat(n: number | null): void }

const art = (p: string): string => new URL(`art/casino/floor/${p}`, document.baseURI).href;
const TAU = Math.PI * 2, clamp = (v: number, a: number, b: number): number => Math.max(a, Math.min(v, b));
const W = 1600, SPAWN: Pt = [800, 586];
// The simulation and room messages always use ground coordinates. Only the
// camera, depth ordering, directional rows and pointer conversion use projection.
const U=Math.SQRT1_2, V=U/2, Z=Math.sqrt(.75), BACK=268;
const project=(x:number,y:number,z=0):Pt=>[(x-y)*U,(x+y)*V-z*Z];
function bounds(height:number){
  const left=(-height-52)*U, right=(W-BACK+52)*U;
  const top=(BACK-55)*V-300*Z-18, bottom=(W+height+55)*V+70*Z+12;
  return {left,top,width:right-left,height:bottom-top};
}
const tableKind=(k:string)=>k==="blackjack"||k==="roulette";
const centerY=(p:Prop)=>p.y-(tableKind(p.kind)?59:({slots:17,sofa:37,drinks:15,piano:60} as Record<string,number>)[p.kind]??0);
function backPlane(g:CanvasRenderingContext2D){
  g.transform(U,V,0,300*Z/BACK,-BACK*U,BACK*V-300*Z);
}
function buildWorld(TABLES: TableDef[], ROWS: number, level: Level) {
  const low = (y: number): number => y > 650 ? y + (ROWS - 1) * BAND : y;
  const props: Prop[] = [], obstacles: number[][] = [], people: Person[] = [], areas: Area[] = [];
  const solid = (x: number, y: number, hx: number, hy: number): void => { obstacles.push([x, y, hx, hy]); };
  const prop = (kind: string, x: number, y: number, w: number, h: number, hx = 0, hy = 0, dy = 0, z = y): void => { props.push({ kind, x, y, w, h, z }); if (hx) solid(x, y + dy, hx, hy); };
  const person = (skin: string, x: number, y: number, dir: number, pose = "", id = 0): void => { people.push({ skin, x, y, dir, pose, id }); };
  const zone = (id: string, title: string, action: string, tx: number, ty: number, fronts: number[][], hit: number[][], dir = 4): void => { areas.push({ id, title, action, tx, ty, fronts, hit, dir:dir===4?3:7 }); };
  [71, 516, 1084, 1529].forEach((x) => prop("palm", x, 294, 138, 155, 26, 14, -5));
  person("dealer", 274, 232, 0, "staff"); person("ruby", 1324, 232, 0, "staff");
  prop("window", 275.5, 268, 413, 68, 0, 0, 0, 263); prop("counter", 1324.5, 268, 413, 68, 0, 0, 0, 263);
  zone("cashier", "Cashier", "Directory and the prize wheel", 274, 321, [[274, 291, 189, 76]], [[69, 65, 410, 218]]);
  zone("lift", "Elevator", "Choose floor", 800, 317, [[800, 307, 149, 61]], [[653, 165, 294, 143]]);
  zone("bar", "Bar", "Order a drink", 1325, 321, [[1325, 291, 189, 76]], [[1120, 65, 410, 218]]);
  for (const t of TABLES) {
    const side = t.kind === "roulette" ? 1 : 0, { x, y } = t;
    prop(t.kind, x, y, side ? 326 : 296, side ? 156 : 164, side ? 155 : 139, 49, -59, y - 11);
    person("dealer", x, y - 153, 7, "dealer", side); solid(x, y - 148, 23, 14);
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
  // (no one standing about by the walls, and one house guest walking his rounds instead of three: owner, "maybe reduce
  // the amount npcs", the casino lagged)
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
  const dist = (p: Pt, q: Pt): number => Math.hypot(p[0] - q[0], (p[1] - q[1]));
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
#hotbar { display: none !important; }   /* (the casino: the inventory opens from the bag button; no hotbar over the floor) */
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
  const st = document.createElement("style"); st.textContent = CSS+`
  #cf .cf-foot:has(.cf-watch:not([hidden])) {display:flex;flex-direction:row;align-items:center;justify-content:center;gap:8px}
  #cf .cf-watch:not([hidden]){display:flex;align-items:center;pointer-events:auto;padding:11px 15px;gap:6px;min-height:45px;background:#21182bfa;border:1px solid #dfb571c7;color:#ffdd9b;font:700 14px system-ui;border-radius:18px;cursor:pointer}
  #cf .cf-top,#cf .cf-floor,#cf .cf-foot {transition:opacity .2s}
  #cf.cf-zooming :is(.cf-top,.cf-floor,.cf-foot,.cf-tip){opacity:0;pointer-events:none}
  @media(max-width:590px){#cf .cf-watch kbd{display:none}#cf .cf-watch:not([hidden]){padding:6px 11px;font-size:12px;min-height:38px}}
  @media(prefers-reduced-motion:reduce){#cf .cf-top,#cf .cf-floor,#cf .cf-foot{transition:none}}`; document.head.append(st);
  const host = document.createElement("div"); host.id = "cf";
  host.innerHTML = `<canvas class="cf-room" tabindex="0" aria-label="The casino floor: arrow keys or WASD to walk, E to use what is near, M for the directory"></canvas>
    <div class="cf-top"><div><button data-cf="map" aria-label="Back to the map"><svg viewBox="0 0 24 24"><path d="M15 6l-6 6 6 6"/></svg><span class="cf-label">Map</span></button></div>
      <div><div class="cf-cash"><small>Cash on you</small><b data-cf-cash>…</b></div>
      <button class="round" data-cf="sound" aria-label="Music and sounds" aria-pressed="false"><svg viewBox="0 0 24 24"><path d="M3 9h4l5-5v16l-5-5H3z"/><path data-cf-waves d="m17 10 5 5m0-5-5 5"/></svg></button>
      <button class="round" data-cf="look" aria-label="Choose your look"><svg viewBox="0 0 24 24"><circle cx="12" cy="7" r="4.3"/><path d="M3 21a9 8 0 0 1 18 0Z"/></svg></button></div></div>
    <div class="cf-floor" role="status" aria-label="This floor" style="pointer-events:none"><span></span><b></b></div>
    <div class="cf-foot"><div class="cf-notice" role="status" hidden></div><button class="cf-prompt" hidden><kbd>E</kbd><span></span></button>
      <button class="cf-watch" type="button" hidden><kbd>V</kbd> Watch</button><div class="cf-line"><span class="cf-desk"><kbd>W A S D</kbd> move &nbsp; <kbd>Shift</kbd> run &nbsp; <kbd>E</kbd> use &nbsp; <kbd>I</kbd> inventory </span><span class="cf-mobile">Drag to walk · Pinch to zoom</span></div></div>
    <div class="cf-tip"></div>
    <section class="cf-veil" role="dialog" aria-modal="true" aria-labelledby="cf-panel-title" hidden><div class="cf-box"><small class="cf-brand">OpenDistrict / Casino</small><h2 id="cf-panel-title"></h2><button class="cf-x" aria-label="Close">×</button><p></p><div class="cf-opts"></div></div></section>
    <div class="cf-boot" role="status"><div class="ls-casino"><div class="ls-title">CASINO</div><div class="ls-sub">Opening the floor…</div>${stageHTML("casino", "casino")}<div class="ls-line"><i></i></div><div class="ls-tip"></div></div></div>`;
  document.body.append(host);
  const q = <T extends HTMLElement>(s: string): T => host.querySelector<T>(s)!;
  startStage(q(".cf-boot .ls-stage")); rotateTips(q(".cf-boot .ls-tip"), CASINO_TIPS);   // (the boot screen: loadstage.ts)
  // the connection to the live room (net.ts): signal bars, "Reconnecting…" while it is away
  netBadge(hooks.room, host, "position:absolute;left:18px;top:calc(env(safe-area-inset-top) + 70px);z-index:3");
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
  const watchBtn=q<HTMLButtonElement>(".cf-watch");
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
  // The local rig has a longer stride at sprint speed (casino-expanded-playback). Leave the host's original step sounds,
  // network updates and guest movement untouched.
  let heroSprint = false, heroCycle = 0;
  const hero = { x: SPAWN[0], y: SPAWN[1], skin, dir: 0, phase: 0, moving: false };
  const cam = { x: 800, y: 0, k: 1, zoom: 0 };   // (opens close on you, following you, as the other modes do; Z or the zoom for the whole floor)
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
  // your own zoom on top of the view (owner: "allow user to zoom in and out"): the wheel, + and -, a pinch, the buttons
  let userZoom=1;
  const setZoom=(z:number):void=>{userZoom=Math.max(.55,Math.min(1.5,z));};   // (zoom in no further than half again the usual view)
  let focusTarget:TableDef|undefined, returning=false;
  let focusDone:(()=>void)|undefined, focusAt=0;
  let focusFrom={x:0,y:0,k:1};
  function focus(key:string):Promise<void>{
    const t=TABLES.find(t=>t.key===key);
    if(!t||!shown||!ready||reduce)return Promise.resolve();
    focusTarget=t;focusAt=clock;focusFrom={...cam};riding=true;
    keysOff();cancel();hero.moving=false;stand();waypoint=near=null;
    host.classList.add("cf-zooming");
    return new Promise(ok=>{focusDone=ok});
  }
  function pushIn():void {
    if(!focusTarget)return;
    const t=focusTarget;
    const a=clamp((clock-focusAt)/.56,0,1), f=a*a*(3-2*a);
    const [x,y]=project(t.x,t.y-48,66);
    cam.k=focusFrom.k+(Math.min(w/436,h/280)-focusFrom.k)*f;
    cam.x=focusFrom.x+(x-focusFrom.x)*f;cam.y=focusFrom.y+(y-focusFrom.y)*f;
    if(a===1&&focusDone){const done=focusDone;focusDone=undefined;done();}
  }
  const portraits=new Map<string,{time:number;im:HTMLCanvasElement}>();
  function portrait(id:string|null,row:number):HTMLCanvasElement|undefined{
    const key=JSON.stringify([id,row]);
    const saved=portraits.get(key);
    if(saved&&clock-saved.time<3)return saved.im;
    const im=document.createElement('canvas');im.width=168;im.height=252;
    const c=im.getContext('2d')!;
    if(!hooks.paint(c,id,84,237,row,false,0,228))return saved?.im;
    if(portraits.size>48)portraits.delete(portraits.keys().next().value!);
    portraits.set(key,{time:clock,im});return im;
  }
  function npcPortrait(skin:string,row:number):HTMLCanvasElement|undefined{
    const key=JSON.stringify(["npc",skin,row]);
    const saved=portraits.get(key);
    if(saved)return saved.im;
    const im=document.createElement('canvas');im.width=168;im.height=252;
    if(!hooks.paintNpc?.(im.getContext('2d')!,skin,84,237,row,false,0,228))return undefined;
    if(portraits.size>48)portraits.delete(portraits.keys().next().value!);
    portraits.set(key,{time:clock,im});return im;
  }
  function scene():TableWorld {
    const t=TABLES.find(t=>t.key===atTable);
    const people=Array.from(guests,([id,n])=>({id,name:n.name,x:n.x,y:n.y,moving:!!n.moving,phase:n.phase,dir:n.dir,table:n.table,watching:n.watching??""}));
    return {floor:index,anchor:t?[t.x,t.y]:[hero.x,hero.y],people,art:I,portrait,person:hooks.paint,name:hooks.name,npc:hooks.paintNpc,npcPortrait,lookOf:hooks.lookOf};
  }

  function camera(dt: number, reset = false): void {
    if(focusTarget){pushIn();return;}
    const roomH = Math.max(80,h-topSpace-bottomSpace);
    const rect=bounds(H);
    const fit=Math.max(.01,Math.min((w-10)/rect.width,roomH/rect.height));
    const base=Math.max(fit*1.65,Math.min(Math.max(w/1260,h/1020),h/550));
    const want=[base,base*1.48,fit][cam.zoom]!*userZoom;
    const follow=reset||reduce?1:1-Math.exp(-8*dt);
    cam.k+=(want-cam.k)*follow;
    const [a,b]=project(hero.x,hero.y,60);
    const whole=cam.zoom===2&&userZoom<=1.05;   // (zoomed in from the whole floor: follow the player)
    const cx=whole?rect.left+rect.width/2:a;
    const cy=whole?rect.top+rect.height/2:b;
    cam.x+=(cx-cam.x)*follow;
    cam.y+=(cy+(bottomSpace-topSpace)/(2*want)-cam.y)*follow;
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
  const worldPoint = (x:number,y:number,z=0):Pt=>{
    const a=(x-w/2)/cam.k+cam.x,b=(y-h/2)/cam.k+cam.y+z*Z;
    return [(a+2*b)*U,(2*b-a)*U];
  };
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
  const surfaces=new Map<string,{key:string,art:HTMLCanvasElement}>();
  // The floor, its lighting, the building shell and solid cast shadows are
  // static. Bake them into one high-density surface per occupied level.
  function surface(l:Level=level,rows=ROWS):HTMLCanvasElement {
    const hit=surfaces.get(l.id);
    const tables=building.find(b=>b.level===l)!.tables;
    const key=rows+"|"+tables.map(t=>t.key+"@"+t.x+"x"+t.y+"/"+t.seats.length).join("|");
    if(hit?.key===key)return hit.art;
    const src=composeFloor(I.floor!,l,rows),height=1200+(rows-1)*BAND,rect=bounds(height);
    const scene=buildWorld(tables,rows,l);
    const scale=Math.min(1.6,4000/rect.width,3400/rect.height);
    const art=document.createElement("canvas");
    art.width=Math.ceil(scale*rect.width);art.height=Math.ceil(scale*rect.height);
    const c=art.getContext("2d")!;
    c.scale(art.width/rect.width,art.height/rect.height);c.translate(-rect.left,-rect.top);
    c.imageSmoothingQuality="high";
    const ratio=src.width/W;
    c.save();c.transform(U,V,-U,V,0,0);
    c.beginPath();c.rect(0,BACK,W,height-BACK);c.clip();
    c.drawImage(src,0,BACK*ratio,src.width,src.height-BACK*ratio,0,BACK,W,height-BACK);
    for(const [ax,ay,bx,by] of [[0,0,190,0],[0,BACK,0,420],[W,0,W-138,0],[0,height,0,height-100]] as const){
      const d=c.createLinearGradient(ax,ay,bx,by);
      d.addColorStop(0,"#040118a3");d.addColorStop(.32,"#09051a4b");d.addColorStop(1,"#12052100");
      c.fillStyle=d;c.fillRect(0,BACK,W,height-BACK);
    }
    for(let j=BACK+100;j<height;j+=336)pool(c,40,j,480,185,"84,141,248",.19,-.28);
    for(const x of [41,514,1086,1559]){
      pool(c,x,307,110,243,"255,166,55",.32);
      pool(c,x,292,25,140,"255,242,169",.38);
    }
    for(const p of scene.props){
      const {x,kind:k,w:width}=p,y=centerY(p);
      if(k==="pn"||k==="ls"){if(I[k])c.drawImage(I[k]!,x-width/2,y-p.h,width,p.h);continue;}
      if(k==="window"||k==="counter")continue;
      if(tableKind(k))pool(c,x-37,y,320,226,"255,191,98",.23);
      if(k==="lamp")pool(c,x,y,177,162,"255,175,54",.45);
      if(k==="slots")pool(c,x,y+44,160,118,"255,100,106",.36);
      const w0=width*(k==="palm"?.25:.58),h0=tableKind(k)?85:k==="sofa"||k==="piano"?62:k==="slots"?39:width*.23;
      pool(c,x+15,y+11,w0*1.28,h0*1.48,"8,1,19",.86,.1);
      pool(c,x,y,w0,h0,"8,1,16",.88);
      if(k==="lamp"||k==="palm")pool(c,x+40,y+10,86,18,"7,1,17",.73,.25);
    }
    c.restore();
    paintWing(c,height,l.accent);
    // Rear arcade, projected onto a vertical plane with actual returns on the
    // cornice, column capitals, and the ends of both service counters.
    const face=(x:number,y:number,z:number,w:number,h:number,ink:string)=>{
      c.save();c.transform(U,V,0,Z,...project(x,y,z));c.fillStyle=ink;c.fillRect(0,0,w,h);c.restore();
    };
    const end=(x:number,y:number,z:number,w:number,h:number,ink:string)=>{
      c.save();c.transform(-U,V,0,Z,...project(x,y,z));c.fillStyle=ink;c.fillRect(0,0,w,h);c.restore();
    };
    const cap=(x:number,y:number,z:number,w:number,d:number,ink:string)=>{
      c.save();c.transform(U,V,-U,V,...project(x,y,z));c.fillStyle=ink;c.fillRect(0,0,w,d);c.restore();
    };
    c.save();backPlane(c);
    c.drawImage(src,0,0,src.width,BACK*ratio,0,0,W,BACK);
    c.restore();
    end(W,BACK-30,300,31,300,"#241327");
    for(const x of [0,9,24])end(W,BACK-30+x,300,2,300,"#c17931");
    cap(-8,BACK-36,300,W+17,45,"#754529");
    cap(-8,BACK-33,300,W+17,35,"#241727");
    cap(-8,BACK-14,300,W+17,4,"#b6834a");
    face(-8,BACK+9,300,W+17,8,"#5d321c");
    face(-8,BACK+9,300,W+17,2,"#ffe498");
    face(-8,BACK+9,294,W+17,2,"#ffb93d");
    for(const x of [40,514,1086,1560]){
      end(x+29,BACK,287,16,287,"#683118");
      end(x+29,BACK+7,287,2,287,"#d98126");
      c.save();c.translate(-16*U,16*V);backPlane(c);
      c.drawImage(src,(x-29)*ratio,0,58*ratio,BACK*ratio,x-29,0,58,BACK);
      c.restore();
      cap(x-29,BACK+1,300,58,15,"#764627");
      cap(x-29,BACK+11,300,58,4,"#ffe694");
      const [px,py]=project(x,BACK+22,163);
      pool(c,px,py,86,119,"255,185,51",.3);
      pool(c,px,py,26,54,"255,232,149",.67);
    }
    for(const [x,skin,k] of [[275,"dealer","window"],[1325,"ruby","counter"]] as const){
      const [u,v]=project(x,276,28);
      // (drawn like you, with the game's own 3D character; nothing until it is loaded)
      hooks.paintNpc?.(c,skin,u,v+6,0,false,0,118);
      end(x+205,268,64,32,64,"#4c1d19");
      face(x-205,300,64,410,64,"#341418");
      c.save();c.transform(U,V,0,Z,...project(x-205,300,64));
      if(I[k])c.drawImage(I[k]!,0,0,410,64);
      c.restore();
      cap(x-207,270,64,414,33,"#ae6b2c");
      cap(x-204,271,64,408,29,"#301526");
      cap(x-207,301,64,414,3,"#ffc56e");
      for(const dx of [-146,128])cap(x+dx,279,65,33,13,"#b58754");
    }
    if(surfaces.size>=3&&!hit)surfaces.delete(surfaces.keys().next().value!);
    surfaces.set(l.id,{key,art});
    return art;
  }
  function chooseLevel(next: number, preserve = false): void {
    const oldShift = SHIFT;
    const src = building[next]!;
    index = next; level = src.level; TABLES = src.tables; ROWS = src.rows;
    SHIFT = (ROWS - 1) * BAND; H = 1200 + SHIFT;
    stand(); keysOff(); cancel(); lastStride.delete(hero); turnState.delete(hero); hero.moving = false; slotId = null; waypoint = near = hover = null;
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
  const skip=document.createElement("button");
  skip.type="button";skip.className="cf-skip";skip.textContent="Skip ride";skip.hidden=true;
  skip.style.cssText="position:absolute;right:14px;bottom:18px;z-index:14;background:#120c19e8;color:#ffe4b2;border:1px solid #e9c471aa;border-radius:20px;padding:10px 17px;cursor:pointer;font:600 13px system-ui";
  host.append(skip);skip.onclick=()=>{if(transition?.lift)finishBlend()};
  let transition: {lift?:[number,number];old: HTMLCanvasElement; elapsed:number; duration:number; onEnd:()=>void} | null = null;
  function capture(): HTMLCanvasElement | null {
    if(!ready||!shown||reduce||!canvas.width||!canvas.height)return null;
    const old=document.createElement("canvas");
    old.width=canvas.width;old.height=canvas.height;
    old.getContext("2d",{alpha:false})!.drawImage(canvas,0,0);
    return old;
  }
  let rideCanvas:HTMLCanvasElement|null=null;
  function finishBlend():void {
    rideCanvas=null;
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
    watchBtn.hidden=prompt.hidden=line.hidden=notice.hidden=true;
    const from=index;
    chooseLevel(next); arriveAt=clock+3.02;
    const done=()=>{host.classList.remove("cf-zooming");skip.hidden=true;riding=false;arriveAt=Math.min(clock,arriveAt);mark();sfx("cashier",.26);status()};
    if(!old){done();return}
    host.classList.add("cf-zooming");skip.hidden=false;
    transition={lift:[from,next],old,elapsed:0,duration:3.25,onEnd:done};
  }
  function locate(key: string): void {
    const next=building.findIndex(b=>b.tables.some(t=>t.key===key));
    if(next<0 || atTable===key) return;
    if(next!==index) chooseLevel(next);
    const area=dest[key];if(!area)return;
    Object.assign(hero,{x:area.tx,y:area.ty,dir:area.dir,moving:false});atTable=key;lastSent="";
    // (back at your table after a reload: on a stool there, so leaving the table gets you up from it)
    const t=TABLES.find(t=>t.key===key),i=t?freeStool(t):-1;
    heroPerch=i<0||reduce?null:perchAt(key,i,1,"sit");pendingSit=null;
    if(heroPerch)[hero.x,hero.y]=heroPerch.spot;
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
  // (net.ts Track: each one drawn a little in the past, between the poses they sent, so uneven packets do not stutter;
  // sitting down and getting up always play out here, walking to the stool at walking pace, unless they were already
  // seated when you first saw them)
  const guests = new Map<string, Guest>();
  const nowS = (): number => performance.now() / 1000;
  // players who just got up (name -> until when, clock): the occupancy roster still lists them for a poll or two, and
  // must not put a stand-in on the stool they left (owner: "for a split second there is still someone sitting there")
  const stoodUp = new Map<string, number>();
  let drawnStandIns: string[] = [];   // (the roster's stand-ins drawn last frame, "table#stool:name": for the tests)
  // the stool of a seat number (seat 1 is stool 0): the same everywhere, the floor and the table view (casinoRoom.ts)
  const stoolOfSeat = (t: TableDef, seat: number): number => Number.isInteger(seat) && seat >= 1 && seat <= t.seats.length ? seat - 1 : -1;
  function setGuest(id: string, p: Record<string, unknown>): void {
    if ((p.level ?? LEVELS[0]!.id) !== level.id) { guests.delete(id); return; }
    let x = Number(p.x), y = Number(p.y);
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    const seat = !!p.seat, table = typeof p.t === "string" ? p.t : "";
    let s = String(p.s ?? "player"); if (!SKINS.includes(s)) s = "player"; if (seat && !SEATED.includes(s)) s = "player";
    let dir = Number(p.d); if (!Number.isInteger(dir) || dir < 0 || dir > 7) dir = 0;
    const tbl = TABLES.find((t) => t.key === table), st = Number(p.st);
    let watching=typeof p.watch==="string"&&TABLES.some(t=>t.key===p.watch)?p.watch:"";
    if (table && !tbl) { guests.delete(id); return; }
    const name = String(p.n ?? guests.get(id)?.name ?? "").slice(0, 24);
    // the same account on another tab or device (an older copy of the game may join under another id): not a second you
    if (name && name === hooks.name) { guests.delete(id); return; }
    // the stool they sit on: their seat at the table once the server gave one (st), the one they walked up to (sf,
    // "key#index") before that
    const [sfKey, sfIdx] = typeof p.sf === "string" ? p.sf.split("#") : [];
    const sfTbl = TABLES.find((t) => t.key === sfKey), sfAt = Number(sfIdx);
    const seatAt = tbl ? stoolOfSeat(tbl, st) : -1;
    const on = tbl && seatAt >= 0 ? { t: tbl, i: seatAt }
      : sfTbl && Number.isInteger(sfAt) && sfTbl.seats[sfAt] ? { t: sfTbl, i: sfAt } : null;
    if (seat) { x = 1274; y = low(946); }
    else if (!on && !nav.allowed(x, y)) return;
    let r = guests.get(id);
    const fresh = !r;
    if (fresh) warm(id);
    if (!r) { r = { x, y, phase: 0, remote: true, tx: x, ty: y, rest: false, dir, skin: s, name, table: "", seen: clock, track: new Track(.13, .25, 260, 320), sent: dir }; (r as Guest & { id: string }).id = id; guests.set(id, r); r.track.reset(x, y, remoteNow(id)); }
    const P = r.perch;
    if (on) {   // sitting at a table: walk to the stool and sit down (already seated when they were there before you came)
      const stool = on.t.seats[on.i]!;
      if (!P || P.stool !== stool || P.phase === "away") {
        const onStoolNow = !!P && (P.phase === "turn" || P.phase === "sit") && P.k > 0;
        r.perch = perchAt(on.t.key, on.i, fresh ? 1 : 0, fresh ? "sit" : "walk");
        if (fresh && r.perch) [r.x, r.y] = r.perch.spot;
        // (from another stool: up from it and round to the new one, never a jump; owner, "in multiplayer the player just
        // teleports to his seat")
        else if (r.perch) {
          const out = onStoolNow ? approach(P!, P!.stool[0], P!.stool[1] + 60).reverse() : [], from = out.at(-1) ?? [r.x, r.y];
          if (onStoolNow) [r.x, r.y] = P!.spot;
          r.perch.route = [...out, ...approach(r.perch, from[0], from[1])];
        }
      } else if (P.phase === "up") P.phase = "sit";
      stoodUp.delete(name);
      watching = ""; dir = 3;
    } else if (P && P.phase !== "away") {   // got up: rise from the stool, then walk back to where they are
      if (P.phase === "walk") r.perch = null;   // (changed their mind on the way: just walk on)
      else { if (P.phase !== "up") { P.phase = "up"; P.since = clock; } stoodUp.set(name, clock + 8); }
    }
    if (!seat) r.track.push(hooks.room ? hooks.room.stamp(id, p) : nowS(), x, y);
    if (seat || (fresh && !r.perch)) { r.x = x; r.y = y; r.track.reset(x, y, remoteNow(id)); }
    Object.assign(r, { skin: s, rest: seat, tx: x, ty: y, sent: dir, table: on ? on.t.key : table, watching, sit: !!r.perch && r.perch.phase !== "away", seen: clock, name });
  }
  // (their snapshots are stamped with their own clock: Room.stamp; drawn by it, Room.remoteNow)
  const remoteNow = (id: string): number => hooks.room ? hooks.room.remoteNow(id) : nowS();
  // the server has the final word on who sits where: a seated player whose stool disagrees with the table's own seat
  // list (their pose missed, or late) moves to the server's seat (checked once a second)
  let seatCheck = 0;
  function serverSeats(): void {
    if (clock - seatCheck < 1) return;
    seatCheck = clock;
    for (const t of TABLES) {
      const o = hooks.occupancy(t);
      if (!o?.seats) continue;
      for (const r of guests.values()) {
        const P = r.perch, at = o.seats.find((a) => a.name === r.name);
        if (!at || !P || P.key !== t.key || P.phase !== "sit" || P.k < 1) continue;
        const i = stoolOfSeat(t, at.seat);
        if (i >= 0 && i !== P.idx && ![...guests.values()].some((q) => q !== r && q.perch?.key === t.key && q.perch.idx === i && q.perch.phase !== "away")) { const next = perchAt(t.key, i, 1, "sit"); if (next) { r.perch = next; [r.x, r.y] = next.spot; } }
      }
    }
  }
  function animateGuests(dt: number): void {
    serverSeats();
    for (const [id, r] of guests) {
      const t = remoteNow(id);
      // (no word for a while: gone; the live room keeps them through a short drop of the connection)
      if (clock - r.seen > (hooks.room?.members.has(id) ? 20 : 12)) { guests.delete(id); continue; }
      const P = r.perch;
      if (P && (P.phase === "turn" || P.phase === "sit" || P.phase === "up")) {   // (on the stool: only the sitting moves)
        [r.x, r.y] = P.spot; r.moving = false; r.dir = P.phase === "turn" ? facingChair(SEAT_ROW) : SEAT_ROW; stepPerch(P, dt);
        const gone = (P.phase as Perch["phase"]) === "away";   // (stepPerch moves it on)
        // (then they walk back round their stool and on to where they really are by now, legs moving)
        if (gone) { r.perch = null; r.catchUp = true; const at = r.track.at(t); r.via = approach(P, at.x, at.y).reverse(); }
        r.sit = !gone;
        continue;
      }
      if (P && P.phase === "walk") {   // the last steps round to the stool, at walking pace (as you walk them: perchHero)
        const to = P.route?.[0] ?? P.spot, dx = to[0] - r.x, dy = to[1] - r.y, d = Math.hypot(dx, dy), step = 156 * dt;
        if (d > 420) { [r.x, r.y] = P.spot; P.route = []; }
        if (d <= step + .01 || d > 420) {
          [r.x, r.y] = d > 420 ? P.spot : to;
          if (P.route?.length && d <= 420) { P.route.shift(); continue; }
          r.moving = false; P.phase = "turn"; P.since = clock; r.dir = SEAT_ROW;
        }
        else { r.x += dx / d * step; r.y += dy / d * step; r.moving = true; r.dir = face(dx, dy, r.dir); r.phase += step / 72; }
        continue;
      }
      if (P) r.perch = null;
      const ox = r.x, oy = r.y, at = r.track.at(t);
      if (r.catchUp) {   // (off the stool, behind where they are: walk there a little quicker than they walk, round the stools first)
        const to = r.via?.[0], tx = to ? to[0] : at.x, ty = to ? to[1] : at.y;
        const dx = tx - r.x, dy = ty - r.y, d = Math.hypot(dx, dy), step = (to ? 156 : 230) * dt;
        if (d > 420) { r.x = at.x; r.y = at.y; r.catchUp = false; r.via = []; }
        else if (d <= step) { r.x = tx; r.y = ty; if (to) r.via!.shift(); else r.catchUp = false; }
        else { r.x += dx / d * step; r.y += dy / d * step; }
      } else { r.x = at.x; r.y = at.y; r.via = []; }
      const d = Math.hypot(r.x - ox, r.y - oy), speed = Math.hypot(r.track.vx, r.track.vy);
      r.moving = !r.rest && (speed > 12 || !!r.catchUp) && d > 0.05; r.phase += d / 72;
      // (facing: where they walk while they walk, the way they said they face when they stop)
      r.dir = r.catchUp && d > 0.05 ? face(r.x - ox, r.y - oy, r.dir) : r.moving ? face(r.track.vx, r.track.vy, r.dir) : r.sent;
    }
  }
  // ---- sitting down at a table and getting up (casinoSit.ts), for you and the others ----
  const SEAT_FACE = .53, SEAT_SIZE = 92, SEAT_ROW = 3, SEAT_H = 120;   // (seated figures as tall as they walk, 120)
  // where the feet stand as the sitting starts (and after the rise), on the ground: the casino motion pack's standing
  // place, just in front of the stool toward the table, facing the stool (casinoSit.ts standFeet)
  function spotOf(stool: Pt): Pt {
    const [cx, cy] = project(stool[0], stool[1], 36), [fx, fy] = standFeet(SEAT_ROW, SEAT_H);
    const a = (cx + fx) / U, b = (cy + fy) / V;
    return [(a + b) / 2, (b - a) / 2];
  }
  function perchAt(key: string, idx: number, k: number, phase: Perch["phase"]): Perch | null {
    const stool = TABLES.find((t) => t.key === key)?.seats[idx];
    if (!stool) return null;
    return { key, idx, stool, spot: spotOf(stool), k, phase, since: clock };
  }
  function stepPerch(P: Perch, dt: number): void {
    if (P.phase === "turn" && clock - P.since > .14 && !(P.hold && clock < P.hold)) P.phase = "sit";
    else if (P.phase === "sit") P.k = reduce ? 1 : Math.min(1, P.k + dt / SIT_DOWN_SECONDS);
    else if (P.phase === "up") { P.k = reduce ? 0 : Math.max(0, P.k - dt / STAND_UP_SECONDS); if (P.k <= 0) { P.phase = "away"; P.since = clock; } }
  }
  // (the 3D figures and their crouch load ahead, so the sitting is there the first time: casinoCast.ts)
  const warm = (id: string | null): void => { const look = hooks.lookOf?.(id); if (look) castSprites({ id, ...look }); };
  const onStool = (P: Perch | null | undefined): boolean => !!P && (P.phase === "sit" || P.phase === "up");
  // the stool the server will give you: the lowest free seat (099/101 'join'), by what is known of who sits where
  function takenStools(t: TableDef): Set<number> {
    const taken = new Set<number>();
    for (const r of guests.values()) if (r.perch && r.perch.key === t.key && r.perch.phase !== "away" && r.perch.phase !== "up") taken.add(r.perch.idx);
    const o = hooks.occupancy(t), live = liveNames();
    if (o?.seats) { for (const a of o.seats) if (a.name !== hooks.name && !stoodUp.has(a.name)) { const i = stoolOfSeat(t, a.seat); if (i >= 0) taken.add(i); } }
    else if (o) {
      let j = 0;
      for (const n of o.names) {
        if (n === hooks.name || stoodUp.has(n) || live.has(n)) continue;
        while (taken.has(j)) j++;
        taken.add(j++);
      }
    }
    return taken;
  }
  function freeStool(t: TableDef): number {
    const taken = takenStools(t);
    for (let i = 0; i < t.seats.length; i++) if (!taken.has(i)) return i;
    return -1;
  }
  // the names of the players in the live room (theirs is their own figure, never a roster stand-in)
  function liveNames(): Set<string> {
    const out = new Set<string>([hooks.name]);
    for (const r of guests.values()) if (r.name) out.add(r.name);
    for (const m of hooks.room?.members.values() ?? []) if (m.name) out.add(String(m.name));
    return out;
  }
  // your stool moved to `i` (the server's seat, or a better guess): still on your feet, walk round to it from where you
  // are (never a jump: owner, "in multiplayer the player just teleports to his seat"); already sitting (the answer came
  // very late), be there
  function retarget(i: number): void {
    const P = heroPerch;
    if (!P || P.idx === i) return;
    const next = perchAt(P.key, i, 0, "walk");
    if (!next) return;
    next.back = P.back; next.hold = P.hold;
    if (P.phase === "walk" || P.phase === "turn" || (P.phase === "sit" && P.k <= 0)) next.route = approach(next, hero.x, hero.y);
    else { next.phase = P.phase; next.k = P.k; next.since = P.since; [hero.x, hero.y] = next.spot; }
    heroPerch = next; lastSent = ""; netT = 1;
  }
  // the way round to the front of a stool (its table side, where one sits down from) from (x, y): out in front of the
  // row to the gap beside the stool, through it, and the last step across to the stool. The stools at the ends of the
  // row are gone round by the row's open end, the others through the gap on the side one comes from, midway between
  // the two stools (owner: he walked between and through the stools to the table edge). Behind the row already: only
  // the last step. Played backwards, the way back out after getting up.
  function approach(P: Perch, x: number, y: number): Pt[] {
    const t = TABLES.find((t) => t.key === P.key), [sx, sy] = P.stool;
    if (!t || y < sy - 12) return [];
    let right: Pt | undefined, left: Pt | undefined;   // (the neighbours on the screen's right, larger x, and left)
    for (const q of t.seats) {
      if (q[0] > sx + 1 && (!right || q[0] < right[0])) right = q;
      if (q[0] < sx - 1 && (!left || q[0] > left[0])) left = q;
    }
    const side = !right ? 1 : !left ? -1 : x < sx - 4 ? -1 : 1, by = side > 0 ? right : left;
    const gx = by ? (sx + by[0]) / 2 : sx + side * 40, front = Math.max(sy, by?.[1] ?? sy) + 40, back = Math.min(sy, by?.[1] ?? sy) - 21;
    return [[gx, front], [gx, back]];
  }
  let heroPerch: Perch | null = null, pendingSit: { tbl: TableDef; watch: boolean } | null = null;
  // your own: walk the last steps (round to the front of your stool, at walking pace), turn, sit; the table opens as you settle (its camera
  // push lands as you reach the seat); back from the table, you get up and step back to where you stood
  function perchHero(dt: number): void {
    const P = heroPerch;
    if (!P) return;
    if (P.phase === "walk" || P.phase === "away") {
      const to = P.route?.[0] ?? (P.phase === "walk" ? P.spot : P.back ?? P.spot), dx = to[0] - hero.x, dy = to[1] - hero.y, d = Math.hypot(dx, dy), step = 156 * dt;
      if (d <= step + .01) {
        [hero.x, hero.y] = to;
        if (P.route?.length) { P.route.shift(); return; }
        hero.moving = false;
        if (P.phase === "walk") { P.phase = "turn"; P.since = clock; hero.dir = facingChair(SEAT_ROW); } else heroPerch = null;
      } else {
        // (the walk's own cycle, as you walk anywhere: the legs move, no sliding there; owner, "he slides")
        hero.x += dx / d * step; hero.y += dy / d * step; hero.moving = true; hero.dir = face(dx, dy, hero.dir); hero.phase += step / 72; heroCycle += step / 72;
        if (Math.floor(hero.phase * 2) !== lastTick) { lastTick = Math.floor(hero.phase * 2); sfx("step" + (lastTick % 2 + 1), 0.18); }
      }
      return;
    }
    [hero.x, hero.y] = P.spot; hero.moving = false; hero.dir = P.phase === "turn" ? facingChair(SEAT_ROW) : SEAT_ROW;
    stepPerch(P, dt);
    if ((P.phase as Perch["phase"]) === "away" && !P.back) heroPerch = null;
    // (the table opens once the sit has played out on the floor: never cut away in the middle of it)
    if (pendingSit && P.phase === "sit" && P.k >= 1) { const q = pendingSit; pendingSit = null; hooks.table(q.tbl, q.watch); }
  }
  const room = hooks.room;
  let netT = 0, lastSent = "", atTable = "", mySeat: number | null = null, lastPhase = "", lastAnnounce = 0;
  if (room) {
    room.on("pose", (p, from) => setGuest(from, p), { latest: true });
    room.onLeave((id) => guests.delete(id));
    // someone came (or came back): everyone's pose at once, so they see who is here
    room.onJoin(() => { lastSent = ""; netT = 1; });
    room.onHello(() => { lastSent = ""; netT = 1; });
    room.onState((st) => { if (st === "live") { lastSent = ""; netT = 1; } });
    // (a tab in the background runs no frames: the others still hear from you, about once a second)
    window.setInterval(() => { if (performance.now() - lastAnnounce > 1500) announce(1); }, 1000);
  }
  function announce(dt: number): void {
    if (!room) return;
    netT += dt;
    const phase = heroPerch ? heroPerch.phase : "";
    const m = { level: level.id, x: Math.round(hero.x), y: Math.round(hero.y), d: hero.dir, s: hero.skin, seat: chair ? 1 : 0, t: mySeat==null?"":atTable, watch:mySeat==null?atTable:"", st: mySeat ?? 0, n: hooks.name,
      sf: heroPerch && (heroPerch.phase === "turn" || heroPerch.phase === "sit") ? heroPerch.key + "#" + heroPerch.idx : "" };
    const key = JSON.stringify(m);
    // a change of the sitting (down, seated, up) goes at once; movement at most every 0.15 s; nothing new, every 3 s
    const now = phase !== lastPhase && key !== lastSent;
    if (now || (key !== lastSent && netT >= 0.15) || netT >= 3) {
      if (!room.alone || netT >= 3 || now) { room.send("pose", m); lastSent = key; netT = 0; lastPhase = phase; lastAnnounce = performance.now(); }
    }
  }

  function face(dx:number,dy:number,previous:number):number {
    const angle=Math.atan2(dx-dy,(dx+dy)*.5)*4/Math.PI;
    const delta=(angle-previous+12)%8-4;
    return Math.abs(delta)<.5+4/45?previous:(Math.round(angle)+8)%8;
  }
  // Avoid an idle flash when keyboard, joystick, or remote samples briefly
  // produce zero displacement. This grace period never advances the feet.
  const lastStride=new WeakMap<Walker,number>();
  const turnState=new WeakMap<Walker,{row:number;pending:number;since:number}>();
  function drawRow(n:Walker,walking:boolean):number {
    const s=turnState.get(n);
    if(!walking||!s){
      if(walking)turnState.set(n,{row:n.dir,pending:n.dir,since:clock});
      else turnState.delete(n);
      return n.dir;
    }
    // A released chord must not commit an unfinished turn during idle grace.
    if(!n.moving){s.pending=s.row;s.since=clock;return s.row;}
    if(s.pending!==n.dir){s.pending=n.dir;s.since=clock;}
    // Key chords rarely change atomically. Ignore fleeting intermediate
    // diagonals in the display only, without delaying motion or networking.
    if(clock-s.since>=.036)s.row=n.dir;
    return s.row;
  }
  function isWalking(n:Walker):boolean {
    if(n.moving){lastStride.set(n,clock);return true;}
    return clock-(lastStride.get(n)??-1)<.078;
  }
  function move(p: Walker, dt: number, steps: Pt[], speed: number, mx = 0, my = 0): void {
    const ox = p.x, oy = p.y;
    if (mx || my) {
      const a=mx+2*my,b=2*my-mx;
      const step=speed*dt*Math.min(1,Math.hypot(mx,my))/Math.hypot(a,b);
      nav.advance(p,a*step,b*step);
    }
    else if (steps.length) {
      let left = speed * dt;
      while (steps.length && left > 1e-6) {
        const [tx, ty] = steps[0]!, dx = tx - p.x, dy = ty - p.y, dist = Math.hypot(dx, dy);
        if (dist <= left + 1e-5) { p.x = tx; p.y = ty; left -= dist; steps.shift(); } else { p.x += dx / dist * left; p.y += dy / dist * left; left = 0; }
      }
    }
    const dx = p.x - ox, dy = p.y - oy, d = Math.hypot(dx, dy);
    p.moving = d > 1e-4;
    if (p.moving) {
      if (p === hero) heroCycle += d / (heroSprint ? 123 : 72);
      p.dir = face(dx,dy,p.dir); p.phase += d / 72;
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
  // the house's people (the walking guests, the dealers, the cashier and the bartender): walk up and press E to talk
  const NPC_NAME: Record<string, string> = { gold: "Goldie", silver: "Mr. Silver", violet: "Violet", ruby: "Ruby", dealer: "The dealer", lady: "Lady", player: "A guest" };
  const NPC_LINES: Record<string, string[]> = {
    gold: ["Feeling lucky tonight?", "The roulette wheel's been running hot.", "I only bet what's in my pocket. Smart, right?"],
    silver: ["Blackjack pays three to two here. Not bad.", "Stand on seventeen. Always.", "Thirty years I've played these tables."],
    violet: ["Have you tried the high rollers on the third floor?", "The piano player's gone home. You could play!", "I love the lights in here."],
    ruby: ["What can I get you? The bar's always open.", "Tip your dealer, they remember faces.", "Big night upstairs in the Crown Salon."],
    dealer: ["Take a seat when you're ready.", "Place your bets.", "Good luck at the table."],
    lady: ["Lovely evening, isn't it?"], player: ["Good luck!"],
  };
  const npcList = (): any[] => [...world.people.filter((n: any) => n.pose !== "seat"), ...patrols];
  function npcNear(): any | null {
    let best: any = null, bd = 74;
    for (const n of npcList()) { const d = Math.hypot(n.x - hero.x, (n.y - hero.y) / 0.72); if (d < bd) { bd = d; best = n; } }
    return best;
  }
  function talk(n: any): void {
    const lines = NPC_LINES[n.skin] ?? NPC_LINES["player"]!;
    n.said = lines[Math.floor(Math.random() * lines.length)]; n.saidAt = clock;
    if ("wait" in n) { n.wait = Math.max(n.wait ?? 0, 3.6); n.moving = false; }
    const a = Math.atan2(hero.y - n.y, hero.x - n.x), b = Math.atan2(n.y - hero.y, n.x - hero.x);
    const row = (ang: number): number => ((Math.round((Math.PI / 2 - ang) / (Math.PI / 4)) % 8) + 8) % 8;
    n.dir = row(a); hero.dir = row(b);
  }
  let npcClose: any = null;
  const seatsAsked = new Map<string, number>();
  function status(): void {
    near = chair || heroPerch ? null : nearest();
    npcClose = !near && !chair ? npcNear() : null;
    const show = !panelOpen && !heroPerch && !!(chair || near || npcClose) && !target && !path.length;
    prompt.hidden = !show || clock < noticeUntil;
    const table=TABLES.find(t=>t.key===near?.id);
    // (standing at a table: who sits in which seat, now and then, so its stand-ins sit where they really are)
    if(table&&hooks.seats&&shown&&clock-(seatsAsked.get(table.key)??-9)>4){seatsAsked.set(table.key,clock);void hooks.seats(table);}
    const occ=table?hooks.occupancy(table):null;
    const full=!!occ && occ.names.length>=occ.max;
    watchBtn.hidden=prompt.hidden||!table||full;
    if (show) {
      let label = chair ? "Stand up" : near ? `${near.action}  ·  ${near.title}` : `Talk  ·  ${NPC_NAME[npcClose.skin] ?? "Guest"}`;
      if(table&&full)label="Watch · "+table.name+" · Full";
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
    if(focusTarget)pushIn();
    perchHero(dt);
    if (lounge) { lounge.k = Math.max(0, Math.min(1, lounge.k + (lounge.down ? 1 : -1) * dt / SIT_SECONDS)); if (!lounge.down && lounge.k <= 0) stand(); }
    if (riding || hooks.busy() || panelOpen) { keysOff(); hero.moving = false; announce(dt); return; }
    const key = (a: string, b: string): number => +(pressed.has(a) || pressed.has(b));
    let mx = key("KeyD", "ArrowRight") - key("KeyA", "ArrowLeft"), my = key("KeyS", "ArrowDown") - key("KeyW", "ArrowUp");
    if (stick) { mx = stick.x; my = stick.y; }
    const running = !!key("ShiftLeft", "ShiftRight") || !!stick?.run;
    heroSprint = running;
    if ((mx || my) && heroPerch?.phase === "away") heroPerch = null;   // (stepping back from the stool: you can walk off)
    if (mx || my) { rise(); cancel(); toSofa = null; }
    if (toSofa) walkSofa(dt);
    else if (!chair && !heroPerch) move(hero, dt, path, running ? 269 : 156, mx, my);
    if (target && !path.length) { const a = target; target = null; hero.moving = false; hero.dir = a.dir; if (Math.hypot(hero.x - a.tx, hero.y - a.ty) < 3) interact(a); }
    if (waypoint && nearest()?.id === waypoint.id) waypoint = null;
    camera(dt); status(); announce(dt);
  }
  function go(area: Area | null, x = area?.tx ?? hero.x, y = area?.ty ?? hero.y): void {
    stand(); keysOff(); waypoint=null; path = nav.route(hero.x, hero.y, x, y); target = path.length ? area : null;
    if (area && !path.length && Math.hypot(hero.x - area.tx, hero.y - area.ty) < 3) interact(area);
    noticeUntil = 0; hover = null; tip.style.display = "none";
  }
  function stand(): void { lounge = null; if (!chair) return; Object.assign(hero, chair); chair = null; hero.moving = false; }
  // the lounge's sofa: lowering onto it and getting up again, as at the tables (casinoSit.ts); rise() is you getting up
  let lounge: { k: number; down: boolean; from: Pt; fig: SitFigure } | null = null;
  let toSofa: Pt | null = null;
  function sitSofa(): void {
    chair = { x: hero.x, y: hero.y, dir: hero.dir }; lounge = reduce ? null : { k: 0, down: true, from: [hero.x, hero.y], fig: new SitFigure() };
    hero.x = 1274; hero.y = low(946); hero.dir = 0; sfx("felt"); status();
  }
  function walkSofa(dt: number): void {
    const to = toSofa!, dx = to[0] - hero.x, dy = to[1] - hero.y, d = Math.hypot(dx, dy), step = 156 * dt;
    if (d <= step + .01) { [hero.x, hero.y] = to; hero.moving = false; toSofa = null; sitSofa(); return; }
    hero.x += dx / d * step; hero.y += dy / d * step; hero.moving = true; hero.dir = face(dx, dy, hero.dir); hero.phase += step / 72;
  }
  function rise(): void { if (!chair) return; if (reduce || !lounge) stand(); else lounge.down = false; }
  function paintLounge(x: number, y: number): boolean {
    const L = lounge, look = hooks.lookOf?.(null), sp = look ? castSprites({ id: null, ...look }) : null;
    const m = L && sp ? L.fig.move(sp, 0, 0, L.k, L.down, false, clock) : null;
    if (!L || !m) return false;
    const [fx, fy] = project(...L.from), [hx, hy] = project(hero.x, hero.y), e = m.crouch;
    const px = x + (fx - hx) * (1 - e), py = y + (fy - hy) * (1 - e) - 40 * e, q = (120 - 8 * e) / 228;
    g.drawImage(m.im, px - 84 * q, py - 237 * q, 168 * q, 252 * q);
    return true;
  }
  // seated on the sofa: the 3D character with its knees bent (the crouch's last frame), you and the others alike;
  // false while its pictures load (then the older standing figure is drawn there)
  function paintSofa(id: string | null, x: number, y: number): boolean {
    const look = hooks.lookOf?.(id), sp = look ? castSprites({ id, ...look }) : null, im = sp?.clips?.["tocrouch"];
    if (!sp || !im?.naturalWidth) return false;
    return drawClip(g, sp, "tocrouch", 0, Math.round(im.naturalWidth / 294) - 1, x, y - 40 - 112, 112);
  }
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
    panel(from === "cashier" ? "Cashier" : "Table directory", "Choose a table to mark the route. For another floor, walk to the elevator first.", []);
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
        option(block,title,t.stakes+(t.spin ? " · "+t.spin : "")+" · "+(full?"Full":o?(total-n)+" open":"—"), ()=>{
          if(i===index){ride(i,t.key);return;}
          waypoint=dest["lift"]??null;   // (no riding from here: walk to the elevator and pick the floor)
          toast(`Walk to the elevator and take it to ${String(i+1).padStart(2,"0")} ${l.name}.`,3.2);
        });
      }
    });
  }
  function interact(area: Area | null, watch=false): void {
    if (panelOpen || !shown || riding || hooks.busy()) return;
    if (chair) { rise(); return; }
    if (heroPerch) return;   // (sitting down or getting up: a moment)
    if (!area) { const n = npcNear(); if (n) { talk(n); return; } toast("Walk up to a table, the bar or the elevator, then press E."); return; }
    keysOff(); cancel(); noticeUntil = 0; hero.moving = false;
    const id = area.id;
    const tbl = TABLES.find((t) => t.key === id);
    if (tbl) {
      const o = hooks.occupancy(tbl);
      if (o && o.names.length >= o.max) watch=true;
      sfx("felt"); atTable = id; mySeat = null; lastSent = ""; announce(1);
      // taking a seat: walk round to a free stool and sit down on it, the table opening as you settle (watching: no seat)
      const i = watch || reduce ? -1 : freeStool(tbl);
      heroPerch = i < 0 ? null : perchAt(id, i, 0, "walk");
      if (heroPerch) { heroPerch.route = approach(heroPerch, hero.x, hero.y); pendingSit = { tbl, watch }; } else hooks.table(tbl,watch);
      // the seat itself, from the server now: the stool you walk to is the seat it gives you (the one the table view
      // shows you in, and the others see you on), so the sitting down waits for its answer, facing the table, for at
      // most 4 s. (Without the hook: the stool of the lowest free seat, by who sits where.)
      if (heroPerch && hooks.join) {
        heroPerch.hold = clock + 4;
        void hooks.join(tbl).then((seat) => {
          if (heroPerch?.key !== id) return;
          const j = seat == null ? -1 : stoolOfSeat(tbl, seat);
          if (j >= 0) retarget(j);
          if (heroPerch) heroPerch.hold = 0;
        });
      } else if (heroPerch) void hooks.seats?.(tbl).then(() => { if (heroPerch?.key === id && (heroPerch.phase === "walk" || heroPerch.phase === "turn")) { const j = freeStool(tbl); if (j >= 0) retarget(j); } });
    }
    else if (id === "bar") panel("House drinks", "A drink on the house for your walk.", ([["Cherry fizz", "#f34754"], ["Citrus cooler", "#ffb931"], ["Mint spritz", "#6bf4cd"]] as Array<[string, string]>).map(([name, color]) => [name, "Order", () => { sfx("glass"); serving = { name, color, end: clock + 16 }; toast(`${name} served`); }]));
    else if (id === "cashier") { sfx("cashier"); directory("cashier"); }
    else if (id === "lift" || (id === "entrance" && index > 0)) lifts();
    else if (id === "entrance") directory("entrance");
    else if (id === "piano") { setSound(!soundOn); toast(soundOn ? "Now playing  ·  Midnight Suite" : "Music paused"); }
    else if (id === "lounge") {
      // (the last steps up to the sofa first, then down onto it)
      if (Math.abs(hero.x - area.tx) > 22 || Math.abs(hero.y - area.ty) > 32) { if (reduce) toast("Walk up to the sofa first."); else toSofa = [area.tx, area.ty]; return; }
      sitSofa();
    } else if (id.startsWith("slots")) { if (slotId === id && clock - slotTime < 2.2) return; slotId = id; slotTime = clock; hero.dir = 3; sfx("cashier"); }
    status();
  }
  function pick(sx:number,sy:number):Area|undefined {
    // Pick the raised planes first. A point on a tabletop is never treated as
    // a click on the exposed carpet behind it.
    for(const t of TABLES){
      for(const z of [72,49,22,0]){
        const [x,y]=worldPoint(sx,sy,z);
        if(Math.abs(x-t.x)<(t.kind==="roulette"?166:152)&&Math.abs(y-t.y+59)<(z<40?49:74))return dest[t.key];
      }
      for(const [x,y] of t.seats){
        const [u,v]=worldPoint(sx,sy,35);
        if(Math.hypot(u-x,v-y)<28)return dest[t.key];
      }
    }
    const [x,y]=worldPoint(sx,sy);
    const wallX=x-y+BACK,wallZ=(BACK-y)*U/Z;
    if(wallZ>=-20 && wallZ<301){
      if(wallX>580 && wallX<1020)return dest.lift;
      if(wallX>58 && wallX<492)return dest.cashier;
      if(wallX>1108 && wallX<1542)return dest.bar;
    }
    for(const p of world.props){
      const k=p.kind;
      if(k!=="slots"&&k!=="piano"&&k!=="sofa"&&k!=="drinks")continue;
      const slot=k==="slots";
      if(k==="sofa" && p.w<200 || k==="drinks" && p.w<80)continue;
      for(let z=0;z<=(slot?154:k==="piano"?116:78);z+=18){
        const [a,b]=worldPoint(sx,sy,z);
        if(Math.abs(a-p.x)<p.w/2+3 && Math.abs(b-centerY(p))<(slot?30:60))
          return slot?dest["slots"+(2*Math.round((p.y-481)/BAND)+(p.x>800?1:0))]:dest[k==="piano"?k:"lounge"];
      }
    }
    if(y>=BACK && y<317){
      if(Math.abs(x-800)<155)return dest.lift;
      if(Math.abs(x-275)<208)return dest.cashier;
      if(Math.abs(x-1325)<208)return dest.bar;
    }
    return y>H-92&&y<=H&&Math.abs(x-800)<133?dest.entrance:undefined;
  }
  function look(): void {
    panel("Your look", "How the others see you on the floor.", ([["Teal jacket", "player"], ["Red blazer", "lady"]] as Array<[string, string]>).map(([name, id]) => [name, hero.skin === id ? "Wearing" : "Choose", () => {
      hero.skin = id; lastSent = ""; try { localStorage.setItem("od.casino.look", id); } catch { /* fine */ }
    }]));
  }
  const zoom = (): void => { cam.zoom = (cam.zoom + 1) % 3; userZoom = 1; toast(["Room view", "Closer view", "Whole floor"][cam.zoom]!, 1.2); };
  host.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-cf]"); if (!b) return;
    if (riding || panelOpen || !ready || hooks.busy()) return;
    const a = b.dataset.cf;
    if (a === "map") hooks.map(); else if (a === "bag") { keysOff(); hooks.inventory(); } else if (a === "floors") lifts(); else if (a === "guide") directory(); else if (a === "sound") setSound(!soundOn); else if (a === "zoom") zoom(); else if (a === "zin") setZoom(userZoom * 1.25); else if (a === "zout") setZoom(userZoom / 1.25); else if (a === "look") look();
  });
  prompt.onclick = () => interact(near);
  watchBtn.onclick = () => interact(near,true);
  veil.addEventListener("click", (e) => { if (e.target === veil) closePanel(); });
  (veil.querySelector(".cf-x") as HTMLElement).onclick = closePanel;
  const commands = ["KeyW", "KeyA", "KeyS", "KeyD", "ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"];
  // the player's own key bindings (controls.ts), as in the other modes: each bound key does its one action (its code
  // here is the default key's, which the casino is written against); a key bound to no action does nothing, but V
  // (watch a table you stand at), Escape, Tab and Enter, when they are not bound to something else
  const ACT: Array<[Action, string]> = [["up", "KeyW"], ["down", "KeyS"], ["left", "KeyA"], ["right", "KeyD"], ["sprint", "ShiftLeft"],
    ["use", "KeyE"], ["inventory", "KeyI"], ["zoomin", "Equal"], ["zoomout", "Minus"]];
  const codeOf = (e: KeyboardEvent): string => {
    for (const [a, c] of ACT) if (isKey(e, a)) return c;
    const k = keyName(e);
    if (ACTIONS.some((x) => keyOf(x.a) === k)) return "";   // (bound to an action the casino has no use for)
    if (k === "v") return "KeyV";
    return e.code === "Escape" || e.code === "Tab" || e.code === "Enter" ? e.code : "";
  };
  addEventListener("keydown", (raw) => {
    const code = codeOf(raw);
    const e = { code, key: raw.key, repeat: raw.repeat, altKey: raw.altKey, metaKey: raw.metaKey, ctrlKey: raw.ctrlKey, shiftKey: raw.shiftKey, preventDefault: () => raw.preventDefault() } as unknown as KeyboardEvent;
    if(shown&&transition?.lift&&(raw.key==="Escape"||raw.key==="Enter"||raw.code==="Space")&&!raw.repeat){raw.preventDefault();finishBlend();return;}
    if (!ready || !shown || riding || e.altKey || e.metaKey || e.ctrlKey) return;
    // the inventory open: its own key (or Esc) closes it again (owner: "i cant close inventory in casino after i open it")
    if (hooks.busy()) { keysOff(); if (!e.repeat && (e.code === "KeyI" || e.code === "Escape")) { e.preventDefault(); hooks.inventory(); } return; }
    if(e.code==="KeyV"&&!panelOpen&&!e.repeat&&!watchBtn.hidden){e.preventDefault();interact(near,true);return;}
    if (e.code === "KeyI" && !panelOpen && !e.repeat) { keysOff(); hooks.inventory(); return; }
    if (e.code === "Escape") { if (panelOpen) closePanel(); else { cancel(); rise(); waypoint=null; } return; }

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
    if (e.code === "KeyE") interact(near);   // (the elevator: walk up to it and press E; no shortcut, owner)
    else if (e.code === "Equal") setZoom(userZoom * 1.15); else if (e.code === "Minus") setZoom(userZoom / 1.15);
  });
  addEventListener("keyup", (e) => { pressed.delete(codeOf(e)); pressed.delete(e.code); }); addEventListener("blur", keysOff);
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
    hover = signAt(e.clientX,e.clientY) ?? pick(e.clientX,e.clientY) ?? null;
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
        const area=signAt(e.clientX,e.clientY)??pick(e.clientX,e.clientY);
        if(area?.id==="lift") { if(near===area) lifts(); else toast("Walk up to the elevator, then press E.",1.6); }
        else if(area && near===area) interact(area);
        else if(!area && (point[0]<0||point[0]>W||point[1]<BACK||point[1]>H)) return;
        // (no click or tap to walk, owner: "remove point to click move from casino": WASD, or the drag stick)
        else if(area) toast("Walk up to it (WASD or drag), then press E.", 1.6);
        else void point;
      }
    }
  };
  // pointerup may open an overlay under the finger. Consume the duplicate
  // synthesized touch click so it cannot also activate a destination.
  canvas.addEventListener("touchend",e=>{if(e.cancelable)e.preventDefault();},{passive:false});
  canvas.onpointercancel = keysOff;
  canvas.addEventListener("wheel",(e)=>{ if(!ready||panelOpen)return; e.preventDefault(); setZoom(userZoom*Math.exp(-e.deltaY*0.0015)); },{passive:false});
  // a pinch with two fingers zooms (and is never a walk)
  const fingers=new Map<number,[number,number]>(); let pinch0=0, zoom0=1;
  canvas.addEventListener("pointerdown",(e)=>{ if(e.pointerType==="mouse")return; fingers.set(e.pointerId,[e.clientX,e.clientY]); if(fingers.size===2){ const [a,b]=[...fingers.values()]; pinch0=Math.hypot(a![0]-b![0],a![1]-b![1]); zoom0=userZoom; press=stick=null; } });
  canvas.addEventListener("pointermove",(e)=>{ if(!fingers.has(e.pointerId))return; fingers.set(e.pointerId,[e.clientX,e.clientY]); if(fingers.size===2&&pinch0>0){ const [a,b]=[...fingers.values()]; setZoom(zoom0*Math.hypot(a![0]-b![0],a![1]-b![1])/pinch0); press=stick=null; } });
  const lift=(e:PointerEvent):void=>{ fingers.delete(e.pointerId); if(fingers.size<2)pinch0=0; };
  canvas.addEventListener("pointerup",lift); canvas.addEventListener("pointercancel",lift);
  let resizeFrame=0;
  addEventListener("resize",()=>{
    resize();
    cancelAnimationFrame(resizeFrame);
    resizeFrame=requestAnimationFrame(()=>resize());
  });

  // ---- painting ----
  const standIns=new Map<string,object>();   // (a roster stand-in's kept pose, npclooks.ts)
  const standInActor=(name:string):object=>{let o=standIns.get(name);if(!o){o={};standIns.set(name,o);}return o;};
  function oval(x: number, y: number, rx: number, ry: number, fill: string | null, edge?: string, lw = 1): void { g.beginPath(); g.ellipse(x, y, rx, ry, 0, 0, TAU); if (fill) { g.fillStyle = fill; g.fill(); } if (edge) { g.strokeStyle = edge; g.lineWidth = lw; g.stroke(); } }
  function diamond(x: number, y: number, r: number, c: string): void { g.beginPath(); g.moveTo(x, y - r); g.lineTo(x + 0.72 * r, y); g.lineTo(x, y + r); g.lineTo(x - 0.72 * r, y); g.closePath(); g.fillStyle = c; g.fill(); }
  // soft glows and shadows: each colour's radial gradient painted once into a small picture, then stretched where it
  // is needed (a new gradient for every glow every frame was a large share of the casino's drawing)
  const glowArt = new Map<string, HTMLCanvasElement>();
  function glowSprite(key: string, stops: Array<[number, string]>): HTMLCanvasElement {
    let cv = glowArt.get(key);
    if (cv) return cv;
    cv = document.createElement("canvas"); cv.width = cv.height = 128;
    const c = cv.getContext("2d")!, p = c.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [o, col] of stops) p.addColorStop(o, col);
    c.fillStyle = p; c.fillRect(0, 0, 128, 128); glowArt.set(key, cv);
    return cv;
  }
  function halo(x: number, y: number, r: number, col: string, stretch = 1): void {
    g.drawImage(glowSprite("h" + col, [[0, col], [1, col.slice(0, 7) + "00"]]), x - r, y - r * stretch, r * 2, r * 2 * stretch);
  }
  function shadow(x: number, y: number, a: number, b: number): void {
    // (the gradient ran from 0.12 to 1.26 of the size: drawn over 2.52 of it so its outer edge lands in the same place)
    const sp = glowSprite("shadow", [[0, "#060211b0"], [0.1, "#060211b0"], [0.6, "#07031566"], [1, "#05031000"]]);
    g.drawImage(sp, x - 1.26 * a, y - 1.26 * b, 2.52 * a, 2.52 * b);
  }
  function actor(n: any): void {
    const { x, y, pose } = n, me = n === hero, relax = (me && chair) || n.rest;
    const walking=!relax&&isWalking(n);
    const dir=drawRow(n,walking);
    if (n.remote && !relax) oval(x, y, 23, 10, "#66f6e71c", "#85e4d6", 1.5);
    // (no glow, ring or marker follows you: owner, "remove the yellow glowing thing following my character")
    g.save();
    if (!me && pose !== "staff" && Math.abs(hero.x - x) < 44 && y > hero.y && y - hero.y < 72) g.globalAlpha = 0.52;
    const own = me || n.remote;   // (you and the other players: the game's own characters, as on the map and in raids)
    if (own && !relax && hooks.paint(g, me ? null : n.id, x, y, dir, walking, me ? heroCycle : n.phase, 120, me && heroSprint)) { /* drawn */ }
    else if (me && relax && lounge && (lounge.k < 1 || !lounge.down) && paintLounge(x, y)) { /* sitting down on the sofa, or getting up */ }
    else if (own && relax && paintSofa(me ? null : n.id, x, y)) { /* on the sofa */ }
    else if (own && relax && hooks.paint(g, me ? null : n.id, x, y - 40, 0, false, 0, 112)) { /* on the sofa */ }
    // (the house's people on a sofa or a seat: the game's own 3D character, as you sit there; nothing while it loads,
    // never the old pack's figures, which are gone: owner, 2026-12-18, "delete all old 2d assets")
    else if (!own && (pose === "seat" || relax)) hooks.paintNpc?.(g, String(n.skin), x, y - 40, 0, false, 0, 112);
    else if (!own) hooks.paintNpc?.(g, String(n.skin), x, pose === "dealer" ? y - 18 : y, dir, walking, n.phase ?? 0, 120);
    g.restore();
    if (n.said && clock - (n.saidAt ?? -9) < 3.6) {   // what they said to you
      g.font = "600 13px system-ui, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      const t = String(n.said), tw = g.measureText(t).width + 18, by = y - 142;
      g.fillStyle = "rgba(10,14,18,.88)"; g.beginPath(); g.roundRect(x - tw / 2, by - 13, tw, 26, 13); g.fill();
      g.strokeStyle = "#d9b36a"; g.lineWidth = 1; g.stroke(); g.fillStyle = "#f6efe1"; g.fillText(t, x, by + 0.5);
    }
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
      vignette.addColorStop(0,"#292037");vignette.addColorStop(.5,"#141325");vignette.addColorStop(1,"#070916");
      b.fillStyle=vignette;b.fillRect(0,0,w+1,h+1);
      const d=66;
      b.strokeStyle="#b2a1bd0b";b.lineWidth=.8;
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
        gold.addColorStop(0,"#d78a5929");gold.addColorStop(.31,"#ecc06f0c");gold.addColorStop(1,"#ecc06f00");
        b.fillStyle=gold;b.fillRect(0,0,w+1,h+1);
      }
    }
    g.drawImage(backdrop,0,0,w,h);
  }
  const signs:Array<{x:number;y:number;hw:number;hh:number;key:string}>=[];
  function signAt(px:number,py:number):Area|undefined {
    const card=signs.find(s=>Math.abs(px-s.x)<=s.hw && Math.abs(py-s.y)<=s.hh);
    return card?dest[card.key]:undefined;
  }
  function drawSigns():void {
    signs.length=0;if(focusTarget)return;
    for(const t of TABLES){
      const focus=hover?.id===t.key||near?.id===t.key||waypoint?.id===t.key;
      if(!focus&&(cam.zoom===2&&cam.k<.29||cam.zoom!==2))continue;
      const [u,v]=project(t.x,t.y-145,141);
      const x=w/2+(u-cam.x)*cam.k,y=h/2+(v-cam.y)*cam.k-15;
      const occupied=hooks.occupancy(t), n=occupied?.names.length??0, max=occupied?.max??t.seats.length;
      const sz=focus?13:clamp(cam.k*23,10,12),hh=focus?21:11;
      g.font="600 "+sz+"px system-ui,sans-serif";
      const hw=Math.min(Math.max(g.measureText(t.name).width/2+12,focus?88:0),110);
      if(x<hw||x>w-hw||y<hh||y>h-hh)continue;
      g.save();g.textAlign="center";g.textBaseline="middle";
      g.fillStyle="#100e1bf2";g.strokeStyle=n>=max?"#ef7860":n?"#74e9db":level.accent;g.lineWidth=1.15;
      g.beginPath();g.roundRect(x-hw,y-hh,2*hw,hh*2,8);g.fill();g.stroke();
      g.fillStyle="#fff0ce";g.fillText(t.name,x,y-(focus?8:0),hw*2-12);
      if(focus){
        g.font="11px system-ui,sans-serif";g.fillStyle=level.accent;
        g.fillText(t.stakes+" · "+(occupied?n+"/"+max+" seated":"checking"),x,y+9,hw*2-10);
      }
      signs.push({x,y,hw,hh,key:t.key});g.restore();
    }
  }
  const fade=new WeakMap<Prop,number>();
  let lastPaint=0;
  // The floor is one big picture (up to 4000 x 3400). Drawn and resampled in high quality every frame it was the casino's
  // main cost on a sharp screen (owner: "npc animations lag in casino"). It is kept at screen resolution for a region
  // around the camera and copied 1:1 each frame; rebuilt when the camera leaves the region or after a zoom settles.
  let fc:{cv:HTMLCanvasElement;k:number;x0:number;y0:number;ww:number;wh:number;art:CanvasImageSource}|null=null;
  let lastK=0,kStill=0;
  function drawFloor(art:CanvasImageSource,r:{left:number;top:number;width:number;height:number}):void{
    const k=cam.k,S=k*dpr,zooming=lastK>0&&Math.abs(k-lastK)/k>.0015;
    lastK=k; kStill=zooming?0:kStill+1;
    const vw=w/k,vh=h/k,vx=cam.x-vw/2,vy=cam.y-vh/2;
    const fits=fc&&fc.art===art&&Math.abs(fc.k-k)/k<.004&&vx>=fc.x0&&vy>=fc.y0&&vx+vw<=fc.x0+fc.ww&&vy+vh<=fc.y0+fc.wh;
    if(fits){blit(vx,vy,S);return;}
    if(zooming||kStill<3){   // (mid-zoom: a quick draw; the cache is made once the zoom settles)
      g.save();g.imageSmoothingQuality="low";g.drawImage(art,r.left,r.top,r.width,r.height);g.restore();return;
    }
    const m=.18,x0=vx-vw*m,y0=vy-vh*m,ww=vw*(1+2*m),wh=vh*(1+2*m);
    const cv=fc?.cv??document.createElement("canvas");
    const pw=Math.ceil(ww*S),ph=Math.ceil(wh*S);
    if(cv.width!==pw||cv.height!==ph){cv.width=pw;cv.height=ph;}
    const c=cv.getContext("2d")!;
    c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,pw,ph);
    c.imageSmoothingQuality="high";
    c.setTransform(S,0,0,S,-x0*S,-y0*S);
    c.drawImage(art,r.left,r.top,r.width,r.height);
    fc={cv,k,x0,y0,ww:pw/S,wh:ph/S,art};
    blit(vx,vy,S);
  }
  // only the part on screen, in device pixels at whole-pixel offsets: a plain copy, no resampling
  function blit(vx:number,vy:number,S:number):void{
    const f=fc!,sx=Math.round((vx-f.x0)*S),sy=Math.round((vy-f.y0)*S);
    const dw=Math.min(Math.round(w*dpr),f.cv.width-sx),dh=Math.min(Math.round(h*dpr),f.cv.height-sy);
    if(dw<=0||dh<=0)return;
    g.save();g.setTransform(1,0,0,1,0,0);g.imageSmoothingEnabled=false;
    g.drawImage(f.cv,sx,sy,dw,dh,0,0,dw,dh);
    g.restore();
  }
  function paint(): void {
    const ease=reduce?1:1-Math.exp(-15*Math.max(0,clock-lastPaint));
    lastPaint=clock;
    g.setTransform(dpr,0,0,dpr,0,0);
    surround();
    g.imageSmoothingQuality="high";
    g.save();g.translate(w/2,h/2);g.scale(cam.k,cam.k);g.translate(-cam.x,-cam.y);
    const r=bounds(H);
    if(floorArt)drawFloor(floorArt,r);
    const tDoor=clamp(1-(clock-arriveAt-.31)/.69,0,1);
    g.save();backPlane(g);g.beginPath();g.rect(590,160,420,108);g.clip();
    elevator(g,level,index,reduce?0:tDoor*tDoor*(3-2*tDoor));g.restore();
    if(waypoint&&(cachedGoal!==waypoint||Math.hypot(cacheX-hero.x,cacheY-hero.y)>10)){
      cachedGoal=waypoint;cacheX=hero.x;cacheY=hero.y;
      cachedRoute=nav.route(hero.x,hero.y,waypoint.tx,waypoint.ty);
    }
    const guide=waypoint?cachedRoute:path;
    if(guide.length){
      g.save();g.beginPath();g.moveTo(...project(hero.x,hero.y));
      for(const [x,y] of guide)g.lineTo(...project(x,y));
      g.lineWidth=3.2/cam.k;g.setLineDash([1,11/cam.k]);g.lineCap="round";
      g.lineDashOffset=reduce?0:-clock*18;g.strokeStyle="#ffdf83f0";g.stroke();g.restore();
      const [x,y]=project(...guide[guide.length-1]!), d=3*Math.sin(6*clock);
      oval(x,y,18+d,9+d/2,"#f6da8533","#ffe59e",1.9);diamond(x,y-3,6,"#ffeca8");
    }
    const actors:any[]=[...world.people.filter(n=>n.pose!=="staff"),...patrols,...guests.values(),hero];
    const [hx,hy]=project(hero.x,hero.y);
    const layers:{depth:number;draw:()=>void}[]=[];
    // The far end of a long table may be farther from the camera than the
    // person behind it. Resolve by footprint before sorting by ground depth.
    function depth(x:number,y:number){
      let d=x+y;
      for(const t of TABLES){
        const cy=t.y-59;
        if(Math.abs(x-t.x)<(t.kind==="roulette"?171:157)&&Math.abs(y-cy)<225){
          if(y>cy+40)d=Math.max(d,t.x+cy+1);
          if(y<cy-40)d=Math.min(d,t.x+cy-1);
        }
      }
      return d;
    }
    // Physical chairs and seated bodies share a single depth pass. The
    // room pose takes precedence over the polling roster when both arrive.
    const occupied=new Set<string>();
    const stoolKey=(x:number,y:number)=>x+","+y;
    // (a player on a stool, P: their own 3D figure, sitting down or getting up while k is short of 1, casinoSit.ts)
    const seatActor=(x:number,y:number,name:string,id?:string|null,P?:Perch)=>{
      const key=stoolKey(x,y);
      if(occupied.has(key))return;
      occupied.add(key);
      const [a,b]=project(x,y,36);
      layers.push({depth:depth(x,y),draw:()=>{
        // (the stool with its back fades in over the plain stool as they arrive, and out as they walk off)
        const fade=!P||onStool(P)?1:P.phase==="turn"?Math.min(1,(clock-P.since)/.14):1-Math.min(1,(clock-P.since)/.2);
        if(fade<1){const [sx,sy]=project(x,y);g.save();g.translate(sx,sy);paintTable(g,"stool",I,reduce?0:clock);g.restore();}
        if(fade<=0)return;
        g.save();g.translate(a,b);
        if(P&&!onStool(P)){g.globalAlpha*=fade;paintChair(g,I,SEAT_FACE,SEAT_SIZE,null,false,1,clock,0);g.restore();return;}
        // the seated figure on the live rig, in their own clothes, between the stool's cushion and its back: sitting
        // down, seated (breathing), getting up (the casino motion pack, casinoSit.ts); a roster stand-in as one of the
        // house's people; just the stool while their look loads
        const lk=P||id!==undefined?hooks.lookOf?.(id??null):null;
        const sp=P||id!==undefined?(lk?castSprites({id:id??null,...lk}):null):castSprites({npc:"guest:"+name});
        const look=sp?.rig??null;
        const c=P?sitClip(P.k,P.phase):{key:"seated_idle",phase:0};
        if(c.key==="seated_idle")c.phase=(clock/IDLE_SECONDS+(x*.013))%1;
        paintStool(g,SEAT_FACE,SEAT_SIZE,"base");
        if(look)drawSeated(g,look,SEAT_ROW,c.key,c.phase,0,0,SEAT_H,P??standInActor(name));
        paintStool(g,SEAT_FACE,SEAT_SIZE,"rail");
        g.restore();
      }});
    };
    if(heroPerch&&heroPerch.phase!=="walk")seatActor(...heroPerch.stool,hooks.name,null,heroPerch);
    for(const n of guests.values())if(n.perch&&n.perch.phase!=="walk")seatActor(...n.perch.stool,n.name,(n as Guest&{id:string}).id,n.perch);
    // the seated players the server lists who are not in the live room: one of the house's figures in their seat (at
    // their seat number when known). Never for you, for a player in the live room (their own figure shows them), or
    // for one who just got up (the roster lags a poll behind)
    const live=liveNames();drawnStandIns=[];
    for(const k of [...stoodUp.keys()])if(stoodUp.get(k)!<clock)stoodUp.delete(k);
    for(const t of TABLES){
      const o=hooks.occupancy(t);if(!o)continue;
      const list=o.seats??o.names.map(name=>({seat:0,name}));
      let j=0;
      for(const {seat,name} of list){
        if(live.has(name)||stoodUp.has(name))continue;
        let i=stoolOfSeat(t,seat);
        if(i<0||occupied.has(stoolKey(...t.seats[i]!))){while(t.seats[j]&&occupied.has(stoolKey(...t.seats[j]!)))j++;i=j++;}
        const spot=t.seats[i];if(spot){seatActor(...spot,name);drawnStandIns.push(t.key+"#"+i+":"+name);}
      }
    }
    // (people off the screen are not drawn: their feet more than a figure's height outside the view)
    const vx0=cam.x-w/2/cam.k-160,vx1=cam.x+w/2/cam.k+160,vy0=cam.y-h/2/cam.k-60,vy1=cam.y+h/2/cam.k+260;
    for(const n of actors){
      if(onStool(n===hero?heroPerch:n.perch))continue;
      const [x,y]=project(n.x,n.y);
      if(n!==hero&&(x<vx0||x>vx1||y<vy0||y>vy1))continue;
      if(n.pose!=="dealer"&&n.pose!=="seat"&&!(n===hero&&chair)){
        pool(g,x+20,y+6,44,10,"9,4,24",.66,.26);
        shadow(x,y+1,26,9);
      }
      layers.push({depth:depth(n.x,n.y),draw:()=>{
        g.save();g.translate(x-n.x,y-n.y);actor(n);g.restore();
      }});
    }
    for(const p of world.props){
      const k=p.kind;
      if(k==="window"||k==="counter"||k==="pn"||k==="ls")continue;
      if(k==="stool"&&occupied.has(stoolKey(p.x,p.y)))continue;
      const y0=centerY(p),[x,y]=project(p.x,y0);
      const d=depth(p.x,y0);
      layers.push({depth:d,draw:()=>{
        g.save();g.translate(x,y);
        const blocks=!chair&&d>depth(hero.x,hero.y)&&Math.abs(x-hx)<p.w*.38+8&&
          y-hy<(tableKind(k)?52:p.h-58)&&y>hy-13&&k!=="stool";
        const old=fade.get(p)??1,a=old+((blocks ? .65 : 1)-old)*ease;
        fade.set(p,a);g.globalAlpha=a>.995?1:a;
        if(tableKind(k)||k==="stool"||k==="drinks"){
          paintTable(g,k,I,reduce?0:clock);
        }else if(k==="lamp"||k==="palm"){
          if(k==="lamp")halo(0,-p.h+24,108,"#ffbd464d");
          // (from a copy at the size it is shown, sheetcache.ts: the lamp's picture is over twice that size, and drawn
          // straight from it every frame it was resampled through a mipmap each time, ~3 ms a lamp in software)
          const im=I[k];if(im?.naturalWidth)drawCell(g,im,0,0,im.naturalWidth,im.naturalHeight,-p.w/2,-p.h,p.w,p.h);
        }else{
          if(k==="sofa")g.scale(p.w/224,p.w/224);
          if(k==="brass"&&p.y<low(1159))paintCasinoProp(g,"rope",I,clock,100);
          const slot="slots"+(2*Math.round((p.y-481)/BAND)+(p.x>800?1:0));
          paintCasinoProp(g,k,I,reduce?0:clock,slot===slotId?clock-slotTime:100);
          if(k==="piano"&&soundOn&&!reduce){
            for(let j=0;j<3;j++){
              const a=(clock*.57+j*.35)%1;
              g.globalAlpha=Math.sin(Math.PI*a);g.fillStyle="#ffdc72";g.font="23px Georgia";
              g.fillText("♫",38+15*Math.sin(5*a+j),-120-77*a);
            }
          }
        }
        g.restore();
      }});
    }
    layers.sort((a,b)=>a.depth-b.depth);for(const l of layers)l.draw();
    g.restore();drawSigns();
    if(transition) {
      const {old,elapsed,duration}=transition;
      const a=clamp(elapsed/duration,0,1);
      if(transition.lift){
        if(a<.105)g.drawImage(old,0,0,w,h);
        const m=clamp(Math.min(a,1-a)/.105,0,1);
        // Fade the finished cabin as a single layer, including doors and avatar.
        if(!rideCanvas||rideCanvas.width!==canvas.width||rideCanvas.height!==canvas.height){
          rideCanvas=document.createElement("canvas");rideCanvas.width=canvas.width;rideCanvas.height=canvas.height;
        }
        const b=rideCanvas.getContext("2d")!;b.setTransform(dpr,0,0,dpr,0,0);b.imageSmoothingQuality="high";
        paintLift(b,w,h,transition.lift[0],transition.lift[1],a,clock,I,(ctx,x,y,dir,walk,phase,height)=>{
          hooks.paint(ctx,null,x,y,dir,walk,phase,height);
        });
        g.save();g.globalAlpha=m*m*(3-2*m);g.drawImage(rideCanvas,0,0,w,h);g.restore();
      }else{
        g.save();g.globalAlpha=1-a*a*(3-2*a);
        g.drawImage(old,0,0,w,h);g.restore();
      }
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
  const images = ["floor", "bets", "counter", "drinks", "lamp", "ls", "palm", "piano", "pn", "slots", "sofa", "window"]
    .map((k) => [k, `hall/${k}.webp`]);
  images.push(["bjTop","../table.webp"],["rlTop","../roulette/table-base.webp"],["bowl","../roulette/wheel/bowl.webp"],["rotor","../roulette/wheel/rotor.webp"],["spindle","../roulette/wheel/spindle.webp"]);
  for (const k of ["cashier", "chip", "felt", "glass", "lounge", "payout", "step1", "step2"]) { const a = new Audio(art(`audio/${k}.mp3`)); a.preload = k === "lounge" ? "none" : "auto"; sounds[k] = a; }
  const loaded=Promise.all(images.map(([k, url]) => new Promise<void>((ok) => { const im = new Image(); im.onload = im.onerror = () => { if(im.naturalWidth) I[k!] = im; ok(); }; im.src = art(url!); })));
  const dressed=hooks.playerReady?Promise.race([hooks.playerReady.catch(()=>{}),new Promise<void>(ok=>setTimeout(ok,3600))]):null;
  void Promise.all([loaded,dressed]).then(async () => {
    // (the floor opens once your own character can be drawn, so you never appear first as the pack's stand-in; at
    // most 6 s, then it opens anyway)
    const t0 = performance.now();
    await new Promise<void>((ok) => { const wait = (): void => { if (!hooks.heroReady || hooks.heroReady() || performance.now() - t0 > 6000) ok(); else window.setTimeout(wait, 60); }; wait(); });
    if(I.floor?.naturalWidth) floorArt = surface();   // (after the characters load, so the cashier and the bartender in the cached wall are the game's own)
    ready = true; resize(); q(".cf-boot").hidden = true; status(); warm(null);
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
  // what the floor shows of the others and of you, for the browser tests (tests/browser/netsync.js)
  (host as HTMLElement & { netState?: () => unknown }).netState = () => ({
    me: { x: Math.round(hero.x), y: Math.round(hero.y), seat: mySeat, table: atTable, perch: heroPerch ? { key: heroPerch.key, idx: heroPerch.idx, phase: heroPerch.phase, k: +heroPerch.k.toFixed(2) } : null,
      // (where your feet are on the screen, and the walk's place in its cycle: the tests see the legs move)
      moving: !!hero.moving, dir: hero.dir, cycle: +heroCycle.toFixed(3), screen: ((p: Pt): Pt => [Math.round(w / 2 + (p[0] - cam.x) * cam.k), Math.round(h / 2 + (p[1] - cam.y) * cam.k)])(project(hero.x, hero.y)) },
    guests: [...guests.entries()].map(([id, r]) => ({ id, name: r.name, x: Math.round(r.x), y: Math.round(r.y), moving: !!r.moving, dir: r.dir, perch: r.perch ? { key: r.perch.key, idx: r.perch.idx, phase: r.perch.phase, k: +r.perch.k.toFixed(2) } : null })),
    standIns: drawnStandIns, level: level.id, room: hooks.room ? { state: hooks.room.state, rtt: Math.round(hooks.room.rtt), members: hooks.room.members.size, ...hooks.room.stats } : null,
  });

  return {
    directoryData,focus,scene, locate(key: string): void {pendingTable=key; locate(key);},
    // back on the floor where you stood (in front of the table you left)
    show(): void {
      returning=!!focusTarget;focusTarget=undefined;focusDone?.();focusDone=undefined;
      riding=false;host.classList.remove("cf-zooming");
      pendingTable = ""; shown = true; host.hidden = false; atTable = ""; mySeat = null; lastSent = ""; keysOff(); cancel(); was = 0;
      // back from the table: get up from your stool and step back to where you stood in front of the table
      pendingSit=null;
      if(heroPerch&&heroPerch.phase!=="away"){const a=dest[heroPerch.key];heroPerch.phase="up";heroPerch.back=a?[a.tx,a.ty]:undefined;heroPerch.route=a?approach(heroPerch,a.tx,a.ty).reverse():[];[hero.x,hero.y]=heroPerch.spot;}
      if(ready){
        const before={...cam};resize();status();
        if(returning&&!reduce){Object.assign(cam,before);paint();}
      }
      if (soundOn) setSound(true);
      canvas.focus({ preventScroll: true });
    },
    hide(): void { if(heroPerch&&heroPerch.phase!=="up"&&heroPerch.phase!=="away"){heroPerch.k=1;heroPerch.phase="sit";[hero.x,hero.y]=heroPerch.spot;} finishBlend(); shown = false; host.hidden = true; keysOff(); cancel(); Object.values(sounds).forEach((a) => a.pause()); },
    setCash(n: number): void { const el = host.querySelector("[data-cf-cash]"); if (el) el.textContent = `$${Math.round(n).toLocaleString("en-US")}`; },
    visible: () => shown,
    // the server's seat at the table you sat at: your stool on the floor is that seat's (owner: "he doesnt sit at the
    // right chair as in game vs if your not at the table"); watching: no stool
    seat(n:number|null):void{
      mySeat=n;
      const t=TABLES.find(t=>t.key===atTable);
      if(t&&n!=null){const i=stoolOfSeat(t,n);if(i>=0){if(heroPerch&&heroPerch.key===t.key)retarget(i);else if(!reduce){heroPerch=perchAt(t.key,i,1,"sit");if(heroPerch)[hero.x,hero.y]=heroPerch.spot;}}}
      else if(t&&n==null&&heroPerch&&heroPerch.key===t.key&&heroPerch.phase!=="up"&&heroPerch.phase!=="away"){heroPerch=null;const a=dest[t.key];if(a)Object.assign(hero,{x:a.tx,y:a.ty,dir:a.dir});}
      lastSent="";announce(1);
    },
  };
}
