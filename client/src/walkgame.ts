import { boundCode } from "./controls.js";
import { Blend } from "./blend.js";
import { cast, footLight, pool } from "./sceneDepth.js";
// The walk as a mini-game (server: migration 075): while the player walks somewhere, a pop-up shows the walk in 2.5D,
// a street drawn from shapes (no pictures of real places) that is different every trip: the neighbourhood's look, the
// weather, day or night (the player's own clock), the shops and what happens on the way all come from the trip. The
// character walks at the trip's real pace (the server's timing: the game neither speeds it nor slows it); the player
// walks with WASD or the arrows (Shift runs; a drag on a touch screen), as in the other modes, and uses what comes up with E: coins,
// dropped cash, a lost wallet to hand in, a tourist who needs directions, a dog to pet (the server checks each and
// pays it: POST /api/travel/claim), and dodges puddles and road works. (Umbrellas wait for their own art.)
import { P, setView, box, poly, shade, disc, cyl, leaves, line, ft, fy, fx, spritesFor, fpx, type Thing } from "./interior.js";
import { dir8, sideOfRow, pose, npcSprites, type KianLook, type Sprites } from "./kian.js";
import { drawWalker, houseLook, myWardrobeLook, loadWardrobe } from "./npclooks.js";
import * as Art from "./streetart.js";
import { loadObjects, drawObject, objectDef, preloadObjects, pixelsPerMetre, PLAYER_HEIGHT } from "./objects.js";
import { loadCars, pickCar, drawCar, carInfo, drawSheet, sheetScale } from "./carsprites.js";
import { playerRider, loadRides, ridesNow, keptSprite, sedanBox, bikeBox, carScale, SEDAN_FIT, ENTER_FRAMES, ENTER_FPS, type Rider, type RideLook } from "./rideArt.js";
import { loadEffects, drawWreck, preloadWrecks } from "./vehicleEffects.js";

// The trips the scene shows: on foot, and (owner: "apply all" of the unused animations) at the wheel of a car or on a
// bicycle (rideArt.ts: the player on the wardrobe's live rig): the same street and camera, the vehicle steered down
// the road with the same keys.
export const SCENE_MODES = new Set(["walk", "car", "bicycle"]);

export interface WalkHooks {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  look(): KianLook;
  wardrobeLook?(): WardrobeLook;   // a confirmed full outfit (synchronous); else what the page's inventory says you wear
  // the player's full confirmed look at the wheel or on the bike (read each frame, so a change of clothes shows at
  // once); default: the same look as on foot (wardrobeLook, else what the page's inventory says you wear)
  rideLook?(): Readonly<Record<string, number>> | null | undefined;
  onCash(cash: number): void;
  message(err: unknown): string;
  hour?(): number;   // the time of day to show (default: the player's own clock)
}
interface WalkEvent { i: number; kind: string; at: number; side: "left" | "right"; amount: number }
interface Walk {
  trip: number | null; mode: string; to: string; length: number; departAt: string; arriveAt: string; now: string;
  style: number; weather: "clear" | "rain" | "fog"; seed: number; streets: string[]; events: WalkEvent[]; claimed: number[];
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// a seeded random stream (the same street every time the same trip is shown)
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// six neighbourhoods: their buildings, colours, what is on the pavement
const STYLES = [
  { name: "Brick terraces", walls: ["#8c4a3a", "#9a5844", "#7d3f33", "#a3664c"], trim: "#e8dcc8", h: [2.4, 3.6], pave: ["#b9b2a6", "#aaa398"], trees: 0.5, shops: 0.55, gap: 0 },
  { name: "Downtown", walls: ["#5d6b7c", "#748294", "#3f4a58", "#8a96a3"], trim: "#c9d4de", h: [4.5, 7.5], pave: ["#c4c4c0", "#b4b4b0"], trees: 0.2, shops: 0.8, gap: 0 },
  { name: "Pastel high street", walls: ["#e4b8a6", "#b8d4c4", "#e8d49a", "#b9c6e4", "#d8b4d4"], trim: "#fbf6ee", h: [2.2, 3.2], pave: ["#d8d0c0", "#ccc4b4"], trees: 0.35, shops: 0.9, gap: 0 },
  { name: "Old warehouses", walls: ["#6e6258", "#7d6a52", "#5c5650", "#8a7a60"], trim: "#3a3632", h: [2.6, 4.2], pave: ["#8e8a84", "#807c76"], trees: 0.15, shops: 0.25, gap: 0.15 },
  { name: "Leafy suburb", walls: ["#e8e0d0", "#d4c4a8", "#c8d8e0", "#e0ccc0"], trim: "#ffffff", h: [1.6, 2.4], pave: ["#c8c4b8", "#bcb8ac"], trees: 0.9, shops: 0.1, gap: 0.5 },
  { name: "Old town", walls: ["#c9a46a", "#b88a5a", "#d4b88a", "#a8784e"], trim: "#5a3a24", h: [2.6, 3.8], pave: ["#9c8e7c", "#8e8270"], trees: 0.3, shops: 0.6, gap: 0 },
];
const AWNINGS = ["#b33a3a", "#2f6b4a", "#2c4a6e", "#c9a84a", "#6a3d7a", "#d07a2a"];
const SHOP_WORDS = [["Corner", "Little", "Sunny", "Green", "Golden", "Blue", "Old", "Market", "Harbour", "Maple"],
  ["Bakery", "Books", "Grocer", "Café", "Barber", "Florist", "Deli", "Hardware", "Laundry", "Records", "Pharmacy", "Tailor"]];
const DOG_COLS = ["#b07a44", "#2a2420", "#e8dcc0", "#8a5a30", "#c9a46a", "#6a6a6a"];
const CAR_COLS = ["#c0392b", "#2c3e50", "#ecf0f1", "#27ae60", "#f1c40f", "#8e44ad", "#7f8c8d", "#d35400", "#1f6fb2"];

const BUILDINGS: Record<string, string[]> = {
  "Brick terraces": ["buildings.apartment", "buildings.storefront", "buildings.restaurant", "buildings.apartment"],
  "Downtown": ["buildings.office", "buildings.bank", "buildings.clinic", "buildings.office"],
  "Pastel high street": ["buildings.storefront", "buildings.restaurant", "buildings.storefront", "buildings.bank"],
  "Old warehouses": ["buildings.warehouse", "buildings.garage", "buildings.factory", "buildings.warehouse"],
  "Leafy suburb": ["buildings.apartment", "buildings.storefront", "buildings.clinic", "buildings.apartment"],
  "Old town": ["buildings.bank", "buildings.restaurant", "buildings.apartment", "buildings.storefront"],
};

// The scale: screen pixels per metre (up; a metre along the floor is cos 30° of it across, sin 30° down), and the
// scales of the drawn models (1 of their units, in metres): buildings, vehicles, tall street furniture, small things
const U_PX = 20, BK = 3, VK = 2.6, FK = 1.7, SK = 1.25;

// The street's layout across (y), in metres (the world unit; the player is 1.75 m tall): the buildings' fronts on
// their lots, a 3.4 m pavement (the player's two lanes), the kerb, a parking lane (2.4 m), two traffic lanes (3.3 m
// each, one way: the art shows cars driving this way), the far pavement (3 m), then a park or a square.
const Y_WALL = 3, LANE: Record<"left" | "right", number> = { left: 4.0, right: 5.5 }, Y_KERB = 6.4, Y_ROAD0 = 6.55;
const Y_PARK = Y_ROAD0 + 1.2, Y_LANE1 = Y_ROAD0 + 2.4 + 1.65, Y_LANE2 = Y_ROAD0 + 2.4 + 3.3 + 1.65, Y_ROAD1 = Y_ROAD0 + 2.4 + 6.6;
const Y_FAR = Y_ROAD1 + 3;   // the far pavement's back edge

// Depth order for things with footprints (see the frame): a topological sort of "stands behind", only between things
// whose screen spans overlap; otherwise nearer (x + y) is later.
function depthOrder<T extends { x0: number; x1: number; y0: number; y1: number }>(items: T[]): T[] {
  const n = items.length;
  const key = items.map((t) => t.x0 + t.x1 + t.y0 + t.y1);
  const behind = (a: T, b: T): boolean => a.x1 <= b.x0 + 1e-6 || a.y1 <= b.y0 + 1e-6;
  const sx0 = items.map((t) => t.x0 - t.y1), sx1 = items.map((t) => t.x1 - t.y0);
  const after: number[][] = items.map(() => []), need = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (sx1[i]! < sx0[j]! || sx1[j]! < sx0[i]!) continue;   // apart on the screen: no matter
    const ib = behind(items[i]!, items[j]!), jb = behind(items[j]!, items[i]!);
    if (ib && !jb) { after[i]!.push(j); need[j]!++; }
    else if (jb && !ib) { after[j]!.push(i); need[i]!++; }
  }
  const out: T[] = [], done = new Array<boolean>(n).fill(false);
  for (let step = 0; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && need[i] === 0 && (pick < 0 || key[i]! < key[pick]!)) pick = i;
    if (pick < 0) { for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || key[i]! < key[pick]!)) pick = i; }   // a cycle: nearest-later
    done[pick] = true; out.push(items[pick]!);
    for (const j of after[pick]!) need[j]!--;
  }
  return out;
}

let open: { close(): void; trip: number } | null = null;
export const walkOpen = (): number | null => open?.trip ?? null;
export function closeWalk(): void { open?.close(); }

export async function openWalk(h: WalkHooks): Promise<void> {
  closeWalk();
  let w: Walk;
  try {
    w = await h.get<Walk>("/api/travel/walk");
  } catch (err) {
    return;
  }
  if (!w.trip || document.getElementById("visit")) return;   // (not over a place the player is inside)
  injectStyles();
  // by car or by bicycle: the player at the wheel or on the bike is drawn by the wardrobe's rig (rideArt.ts), in the
  // same look as on foot; the renderer is waited for (2.4 s at most) before the scene starts
  const ride: "car" | "bicycle" | null = w.mode === "car" ? "car" : w.mode === "bicycle" ? "bicycle" : null;
  const playerLook = (): RideLook => h.rideLook?.() ?? h.wardrobeLook?.() ?? myWardrobeLook(h.look().body ?? 0) ?? h.look();
  const riderReady = ride ? playerRider(playerLook) : null;
  let rider: Rider | null = null;
  void loadRides();   // (the drivers and cyclists in the traffic: drawn once it is in)
  void loadEffects();   // (the wrecks' damage and smoke)
  // the asset library's pictures (objects.ts): drawn where loaded; the drawn stand-ins until then
  await loadObjects().catch(() => undefined);
  void loadCars();   // the owner's car pictures (both ways along the street); the drawn cars until they load
  preloadObjects("street");
  const recv = performance.now();
  const depart = recv + (Date.parse(w.departAt) - Date.parse(w.now)), arrive = recv + (Date.parse(w.arriveAt) - Date.parse(w.now));
  const progress = (): number => Math.max(0, Math.min(1, (performance.now() - depart) / Math.max(1, arrive - depart)));

  // (riding: no finds to pick up on the way: the server only has them for a walk)
  preloadWrecks();

  // ---- the pop-up
  const root = document.createElement("div");
  root.id = "walkgame";
  // laid out as zombie mode and extraction (owner: "you see how the camera style and movement is for zombie mode,
  // thats how i want it"): the street fills the screen, the camera on the player, the HUD in glass over it
  root.innerHTML = `<div class="wg-box" role="dialog" aria-label="Walking">
    <div class="wg-stage" id="wg-stage">
      <header class="wg-head"><div class="wg-title"><b>${w.mode === "walk" ? "Walking" : w.mode === "car" ? "Driving" : w.mode === "bicycle" ? "Cycling" : "On the way"}</b><span>to ${esc(w.to)}</span><small id="wg-sub"></small></div>
        <div class="wg-clock" id="wg-clock">0:00</div>
        <button type="button" class="wg-x" id="wg-close" aria-label="Close" title="Close (you keep walking)">×</button></header>
      <div class="wg-keys">${ride ? `<b>WASD</b> steer · <b>Shift</b> ${ride === "car" ? "put your foot down" : "pedal hard"} · scroll zoom · <b>Esc</b> close` : `<b>WASD</b> move · <b>Shift</b> sprint · <b>E</b> pick up, talk · scroll zoom · <b>Esc</b> close`}</div>
      <div class="wg-touchkeys">${ride ? "Drag to steer (further to go faster)" : "Drag to walk (further to run) · tap the prompt to pick up or talk"}</div>
      <div class="wg-sign" id="wg-sign"></div>
      <div class="wg-panel"><b>${ride === "car" ? "The drive" : ride === "bicycle" ? "The ride" : "The walk"}</b><div class="wg-bar"><i id="wg-bar"></i></div><div class="wg-score" id="wg-score"></div></div>
      <div class="wg-toast" id="wg-toast"></div>
      <div class="wg-prompt" id="wg-prompt" hidden></div>
      <div class="wg-zoom"><button type="button" id="wg-zin" aria-label="Zoom in" title="Zoom in">+</button><button type="button" id="wg-zout" aria-label="Zoom out" title="Zoom out">−</button></div></div>
  </div>`;
  document.body.appendChild(root);
  const stage = root.querySelector<HTMLElement>("#wg-stage")!;
  const cv = document.createElement("canvas");
  stage.prepend(cv);
  const ctx = cv.getContext("2d")!;
  const style = STYLES[w.style % STYLES.length]!;
  const R = rng(w.seed);
  const hour = h.hour?.() ?? new Date().getHours();
  const night = hour < 6 || hour >= 20, dusk = !night && (hour >= 18 || hour < 7);
  // the street's length in metres (a stage, not the real trip): longer for a car or a bike, which go further in a minute
  const L = ride === "car" ? Math.max(240, Math.min(1400, w.length / 3)) : ride === "bicycle" ? Math.max(160, Math.min(800, w.length / 5)) : Math.max(60, Math.min(320, w.length / 7));
  const xOf = (p: number): number => 3 + p * (L - 6);

  // ---- the street, made once from the trip's seed
  // the buildings: each on its own lot (its footprint from the art, never stretched), an alley or a yard between
  // Every picture is drawn at most a little bigger than it was painted (never blown up, never blurred): one whose
  // pixels per metre fall short at this scale gives way to a drawing (sharp at any size), on the same metres.
  const DPR = Math.min(2, window.devicePixelRatio || 1);
  const sharp = (id: string | null): boolean => { const d = id ? objectDef(id) : null; return !!d && pixelsPerMetre(d) * 1.2 >= U_PX * DPR; };
  interface Bld { id: string; art: boolean; x: number; w: number; d: number; h: number; col: string; shop: string | null; awning: string; lit: boolean[];
    front: "balcony" | "escape" | null; roof: Array<{ dx: number; kind: "tank" | "ac" | "chimney" }> }
  const blds: Bld[] = [];
  const kinds = BUILDINGS[style.name] ?? BUILDINGS["Brick terraces"]!;
  for (let x = -30; x < L + 30;) {
    const id = kinds[Math.floor(R() * kinds.length)]!, art = sharp(id), d = objectDef(id);
    // the drawn ones: 3 m storeys, 7 to 13 m fronts, 10 m deep
    const [bw, bd] = art && d ? d.footprint : [7 + Math.floor(R() * 4) * 2, 10];
    const bh = art && d ? d.height ?? 10 : (style.h[0]! + R() * (style.h[1]! - style.h[0]!)) * BK;
    const shop = R() < style.shops ? `${SHOP_WORDS[0]![Math.floor(R() * 10)]!} ${SHOP_WORDS[1]![Math.floor(R() * 12)]!}` : null;
    const roof: Bld["roof"] = [];
    for (let q = Math.floor(R() * 3); q > 0; q--) roof.push({ dx: 0.3 + R() * (bw / BK - 0.8), kind: style.h[1]! > 4 ? (R() < 0.4 ? "tank" : "ac") : (R() < 0.6 ? "chimney" : "ac") });
    blds.push({ id, art, x, w: bw, d: bd, h: bh, col: style.walls[Math.floor(R() * style.walls.length)]!, shop, awning: AWNINGS[Math.floor(R() * AWNINGS.length)]!,
      lit: Array.from({ length: 60 }, () => R() < 0.55), roof,
      front: style.name === "Old warehouses" && R() < 0.5 ? "escape" : bh > 3 * BK && R() < 0.35 ? "balcony" : null });
    x += bw + 1.2 + R() * (1.5 + style.gap * 6);   // an alley; wider gaps (gardens, yards) on the quiet streets
  }
  interface Prop { x: number; y: number; kind: "lamp" | "tree" | "bin" | "hydrant" | "bench" | "meter" | "stop" | "booth" | "news" | "rack" | "signpost" | "planter" | "tlight" | "stopsign" | "oneway" | "cat"; seed: number }
  const props: Prop[] = [];
  // the kerb's furniture stands 0.5 m in from the kerb, the shop side's 0.5 m out from the walls: the middle is clear
  const KERBSIDE = Y_KERB - 0.5, WALLSIDE = Y_WALL + 0.45;
  for (let x = -24; x < L + 24; x += 14) props.push({ x: x + R() * 2, y: KERBSIDE, kind: "lamp", seed: 0 });
  for (let x = -20; x < L + 20; x += 4 + R() * 6) {
    const r = R();
    if (r < style.trees * 0.6) props.push({ x, y: KERBSIDE - 0.1, kind: "tree", seed: Math.floor(R() * 100) });
    else if (r < style.trees * 0.6 + 0.12) props.push({ x, y: KERBSIDE, kind: "bin", seed: 0 });
    else if (r < style.trees * 0.6 + 0.2) props.push({ x, y: KERBSIDE, kind: "hydrant", seed: 0 });
    else if (r < style.trees * 0.6 + 0.26) props.push({ x, y: WALLSIDE, kind: "bench", seed: 0 });
    else if (r < style.trees * 0.6 + 0.36 && style.shops > 0.3) props.push({ x, y: KERBSIDE, kind: "meter", seed: 0 });
    else if (r < style.trees * 0.6 + 0.42) props.push({ x, y: WALLSIDE, kind: R() < 0.5 ? "planter" : "news", seed: Math.floor(R() * 100) });
    else if (r < style.trees * 0.6 + 0.46) props.push({ x, y: KERBSIDE, kind: "rack", seed: 0 });
  }
  // a bus stop, a phone booth, a street sign: one or two of each along the way
  for (let k = 0; k < Math.max(1, Math.floor(L / 90)); k++) {
    props.push({ x: 12 + R() * (L - 24), y: KERBSIDE - 0.3, kind: "stop", seed: 0 });
    props.push({ x: 12 + R() * (L - 24), y: WALLSIDE + 0.1, kind: "booth", seed: 0 });
  }
  for (let x = 18; x < L; x += 36 + R() * 14) props.push({ x, y: KERBSIDE, kind: "signpost", seed: 0 });
  for (let k = 0; k < 2; k++) props.push({ x: 8 + R() * (L - 16), y: KERBSIDE + 0.1, kind: "oneway", seed: 1 });
  // cats on doorsteps, now and then
  for (let k = 0; k < 1 + Math.floor(R() * 3); k++) props.push({ x: 6 + R() * (L - 12), y: Y_WALL + 0.2, kind: "cat", seed: Math.floor(R() * 100) });
  // the far side: trees and benches along the far pavement, lamps facing ours
  for (let x = -22; x < L + 22; x += 7 + R() * 5) {
    if (R() < 0.35 + style.trees * 0.6) props.push({ x, y: Y_FAR - 0.9, kind: "tree", seed: Math.floor(R() * 100) });
    else if (R() < 0.5) props.push({ x, y: Y_FAR - 0.6, kind: "bench", seed: 0 });
  }
  for (let x = -17; x < L + 24; x += 14) props.push({ x: x + R() * 2, y: Y_ROAD1 + 0.5, kind: "lamp", seed: 1 });   // seed 1: the far side's
  // crossings over the road, manholes, cars parked along the kerb
  const crossings: number[] = [];
  for (let x = 16 + R() * 10; x < L + 16; x += 34 + R() * 20) crossings.push(x);
  // the crossings: traffic lights downtown and on busy streets, stop signs on quiet ones
  const lights = style.shops >= 0.5;
  for (const cx of crossings) {
    props.push({ x: cx - 2.6, y: Y_KERB - 0.35, kind: lights ? "tlight" : "stopsign", seed: 0 });
    props.push({ x: cx + 2.6, y: Y_ROAD1 + 0.4, kind: lights ? "tlight" : "stopsign", seed: 1 });
  }
  const manholes: Array<[number, number]> = [];
  for (let x = -20; x < L + 20; x += 8 + R() * 14) manholes.push([x, Y_ROAD0 + 3 + R() * 5.5]);
  interface Parked { x: number; col: string; kind: "car" | "van" | "taxi"; wreck?: "burnt" | "crashed" }
  const parked: Parked[] = [];
  for (let x = -20; x < L + 20; x += 6 + R() * 2) {   // bays of 6 m; none by a crossing
    if (crossings.some((c) => Math.abs(c - x) < 7) || R() < 0.55) continue;
    parked.push({ x, col: CAR_COLS[Math.floor(R() * CAR_COLS.length)]!, kind: R() < 0.15 ? "van" : R() < 0.08 ? "taxi" : "car" });
  }
  // now and then a wreck at the kerb (vehicleEffects.ts): burnt out and smoking, or crashed with glass on the road (from a
  // stream of its own, so the rest of the street is as it was for the trip)
  {
    const RW = rng(w.seed ^ 0x5eed);
    for (let k = 0; k < Math.max(1, Math.round(L / 300)); k++) {
      if (RW() < 0.45 || !parked.length) continue;
      const pc = parked[Math.floor(RW() * parked.length)]!;
      if (pc.x > xOf(0) + 12) { pc.kind = "car"; pc.wreck = RW() < 0.5 ? "burnt" : "crashed"; }
    }
  }
  // (for tests: where the wrecks are)
  const wreckAt = (): string => JSON.stringify(parked.filter((pc) => pc.wreck).map((pc) => ({ x: +pc.x.toFixed(1), kind: pc.wreck })));
  // a car trip starts at the kerb, in a bay of its own
  if (ride === "car") for (let k = parked.length - 1; k >= 0; k--) if (Math.abs(parked[k]!.x - xOf(0)) < 7) parked.splice(k, 1);
  // traffic: cars, taxis, vans, buses and bikes on the road (a cyclist keeps to the kerb side of its lane; the cars
  // behind it wait, as for any car ahead)
  interface Car { x: number; dir: 1 | -1; speed: number; col: string; bus: boolean; kind: "car" | "taxi" | "van" | "bus" | "bike"; spr: number; id: number; pedal: number }
  const cars: Car[] = [];
  let carIds = 0;
  const laneY = (c: Car): number => (c.spr % 2 ? Y_LANE2 : Y_LANE1) + (c.kind === "bike" ? (c.spr % 2 ? 0.8 : -0.8) : 0);
  interface Ped { x: number; y: number; dir: 1 | -1; speed: number; spr: Sprites | null; walked: number; umbrella: string | null; sprK: number; dog: string | null;
    stopUntil: number; said: string; saidAt: number; hit: [number, number, number, number] | null; shop?: boolean }
  const peds: Ped[] = [];
  // the passers-by: the two bodies, a man in a varsity jacket and a woman in a bomber jacket (kian.ts npcSprites; she
  // only has side steps, so she is window shopping: slowly along the shop fronts, facing them)
  const pedSprites: Array<Sprites | null> = [null, null, null, null];
  void spritesFor({ body: 0 }).then((s) => { pedSprites[0] = s; }).catch(() => undefined);
  void spritesFor({ body: 1 }).then((s) => { pedSprites[1] = s; }).catch(() => undefined);
  void npcSprites("varsity-male", 220).then((s) => { pedSprites[2] = s; }).catch(() => undefined);
  void npcSprites("bomber-female", 220).then((s) => { pedSprites[3] = s; }).catch(() => undefined);
  const SHOPPER = 3;
  let mySpr: Sprites | null = null;
  void loadWardrobe();   // (the live rig: you and the passers-by in the wardrobe once it is in, scene-playback)
  let playerCycle = 0;   // (strides walked: a walk stride 1.28, a sprint 3.36)
  void spritesFor(h.look()).then((s) => { mySpr = s; }).catch(() => undefined);

  // ---- the events on the way (the server's), and the player
  interface Ev extends WalkEvent { x: number; y: number; done: boolean; hit: boolean; spr: number; flyAt: number }
  const claimed = new Set(w.claimed);
  const evs: Ev[] = w.events.filter((e) => e.kind !== "cyclist").map((e) => ({ ...e, x: xOf(e.at), y: LANE[e.side], done: claimed.has(e.i), hit: false, spr: e.i % 2, flyAt: 0 }));
  // the player walks where they like (the keys, or a tapped spot): on the pavements, and over the road at a crossing
  // as in a shop or the bank (interior.ts): tap where to go and the player walks there round what is in the way;
  // tap a person or a thing and they walk up to it. The same pace as indoors.
  // As in the other modes (extraction, zombies, the casino floor): WASD or the arrows walk, Shift runs, E uses what is
  // in reach; on a touch screen a drag is the stick (further to run). No tap or click to walk.
  const me = { x: xOf(0), y: LANE.right, walked: 0, face: 0, row: 0, moving: false, running: false };
  // the vehicle, when riding: its heading (radians on the ground: 0 along the street), speed (m/s, back is negative),
  // the time it was got into (a car: the Drivers pack's getting in, then the keys), the pedals' turns, the last bump
  const veh = { head: 0, v: 0, enterAt: 0, exitAt: 0, pedal: 0, bumpAt: 0 };
  const VEH = ride === "car" ? { len: 4.2, wid: 1.8, top: 13, boost: 19, acc: 5, brake: 9, turn: 1.9 }
    : { len: 1.7, wid: 0.6, top: 5.5, boost: 8, acc: 2.6, brake: 5, turn: 3.2 };
  if (ride === "car") { me.y = Y_LANE1 - 0.6; veh.head = Math.PI / 2; me.row = 7; }   // pulled out of its bay, nosed into the road (heading SW, as it is got into)
  else if (ride === "bicycle") { me.y = Y_ROAD0 + 2.75; me.row = 1; }        // just outside the parked cars, along the street
  const WALK = 2.8, RUN = 5.2;   // m/s: walking as indoors, running as in the yard (the server's walk.max_speed is above both)
  const pressed = new Set<string>();
  let press: { id: number; x: number; y: number } | null = null, stick: { x: number; y: number; run: boolean; ox: number; oy: number } | null = null;
  let found = 0, items = 0, dodged = 0, bumps = 0, said = "", saidAt = 0, raf = 0, last = performance.now(), dpr = 1, alive = true, arrivedAt = 0;
  const say = (t: string): void => { said = t; saidAt = performance.now(); };
  const toast = (t: string, good = true): void => {
    const el = root.querySelector<HTMLElement>("#wg-toast")!;
    el.textContent = t; el.className = "wg-toast show" + (good ? "" : " bad");
    window.setTimeout(() => { el.className = "wg-toast"; }, 2600);
  };
  const score = (): void => {
    root.querySelector("#wg-score")!.innerHTML = `<span>Found</span><b>$${found}</b><span>Items</span><b>${items}</b><span>Dodged</span><b>${dodged}</b><span>Bumps</span><b>${bumps}</b>`;
  };
  score();
  const sub = root.querySelector<HTMLElement>("#wg-sub")!;
  sub.textContent = `${style.name} · ${night ? "night" : dusk ? "dusk" : "day"}${w.weather !== "clear" ? " · " + w.weather : ""}`;

  // ---- traffic and passers-by: made off screen ahead or behind, gone once far away
  // two-way traffic: the near lane drives along +x, the far lane back (the owner's car pictures show both ways)
  function newCar(x: number, lane = Math.floor(Math.random() * 2)): Car {
    const r = Math.random(), dir: 1 | -1 = lane % 2 ? -1 : 1;
    // (cyclists once the rig that draws them is in)
    const kind: Car["kind"] = r < 0.08 ? "bus" : r < 0.2 ? "taxi" : r < 0.32 ? "van" : r < 0.38 && ridesNow() ? "bike" : "car";
    return { x, dir, speed: kind === "bus" ? 6 + Math.random() * 2 : kind === "bike" ? 4.6 + Math.random() * 1.6 : 7 + Math.random() * 5,   // m/s
      col: kind === "taxi" ? "#f2c230" : kind === "bus" ? "#c0392b" : CAR_COLS[Math.floor(Math.random() * CAR_COLS.length)]!,
      bus: kind === "bus", kind, spr: lane % 2, id: carIds++, pedal: Math.random() };
  }
  function newPed(x: number): Ped {
    const dir: 1 | -1 = Math.random() < 0.6 ? -1 : 1;
    const sprK = Math.floor(Math.random() * 4), shopper = sprK === SHOPPER;
    return { x, y: shopper ? LANE.left - 0.4 : (Math.random() < 0.5 ? LANE.left - 0.25 : LANE.right + 0.3) + (Math.random() - 0.5) * 0.2, dir,
      speed: shopper ? 0.55 + Math.random() * 0.2 : 1.1 + Math.random() * 0.5,
      spr: null, sprK, walked: Math.random() * 3,
      umbrella: null,   // (umbrellas wait for their own art)
      dog: Math.random() < 0.18 ? DOG_COLS[Math.floor(Math.random() * DOG_COLS.length)]! : null, stopUntil: 0, said: "", saidAt: 0, hit: null };
  }
  function spawn(dt: number): void {
    const busy = style.shops * 1.0 + 0.25;
    if (Math.random() < dt * (0.9 + busy)) {
      const c = newCar(0); c.x = me.x + (c.dir > 0 ? -34 : 44) / Math.min(1, zoom);
      if (!cars.some((o) => o.spr % 2 === c.spr % 2 && Math.abs(o.x - c.x) < 12)) cars.push(c);   // room to come in
    }
    if (peds.length < MAX_PEDS && Math.random() < dt * busy * 0.3) { const q = newPed(0); q.x = me.x + (q.dir < 0 ? 34 : -22) / Math.min(1, zoom); peds.push(q); }
  }
  for (let k = 0; k < 6; k++) { const c = newCar(me.x - 30 + k * 11 + Math.random() * 3, k % 2); cars.push(c); }
  // a few passers-by, not a crowd: 2 on a quiet street to 5 on a busy one, about the screen at a time
  const MAX_PEDS = Math.round(2 + style.shops * 3);
  for (let k = 0; k < MAX_PEDS; k++) peds.push(newPed(me.x - 16 + Math.random() * 46));

  // ---- the camera
  // true isometric (30°), as the art is drawn: U screen pixels per metre up; a metre along x is (cos 30°, sin 30°)·U
  let TW = 52, TH = 30, ZH = 30, W = 0, H = 0, OX = 0, OY = 0;
  const ZMIN = 1.4, ZMAX = 4.2;   // (as close as zombie mode: the player about 110 px tall at the start)
  let zoom = (() => { try { return Number(localStorage.getItem("ow.walkzoom2")) || 3; } catch { return 3; } })();
  // draws with a model's own units: 1 of them is k metres (the drawings below were made at that scale)
  function scaled(k: number, fn: () => void, kz = 1): void {
    const keep = [TW, TH, ZH];
    TW *= k; TH *= k; ZH *= k * kz;
    setView(TW, TH, ZH, OX, OY);
    try { fn(); } finally { [TW, TH, ZH] = keep as [number, number, number]; setView(TW, TH, ZH, OX, OY); }
  }
  function fit(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    const s = Math.max(0.55, Math.min(1.25, Math.min(W / 900, H / 520))) * (W < 500 ? 1.15 : 1);
    void s;
    // 2:1, as the owner's car pictures and the rooms are drawn (a floor metre about as long on screen as before);
    // the player's zoom (the wheel, a pinch, the + and - buttons) scales it all
    TW = 2 * U_PX * zoom * 0.8944; TH = TW / 2; ZH = U_PX * zoom;
  }
  // ---- zoom: 0.55 (more of the street) to 1.8 (close up), remembered in this browser
  function setZoom(z: number): void {
    zoom = Math.max(ZMIN, Math.min(ZMAX, z));
    try { localStorage.setItem("ow.walkzoom2", String(zoom)); } catch { /* private mode */ }
    fit();
  }
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  root.querySelector("#wg-zin")!.addEventListener("click", () => setZoom(zoom * 1.2));
  root.querySelector("#wg-zout")!.addEventListener("click", () => setZoom(zoom / 1.2));
  cv.addEventListener("wheel", (e) => { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  // a pinch with two fingers
  const touches = new Map<number, { x: number; y: number }>();
  let pinch0 = 0, zoom0 = 1;
  cv.addEventListener("pointerdown", (e) => { touches.set(e.pointerId, { x: e.clientX, y: e.clientY }); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch0 = Math.hypot(a!.x - b!.x, a!.y - b!.y); zoom0 = zoom; } });
  cv.addEventListener("pointermove", (e) => {
    if (!touches.has(e.pointerId)) return;
    touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (touches.size === 2 && pinch0 > 0) { const [a, b] = [...touches.values()]; setZoom(zoom0 * Math.hypot(a!.x - b!.x, a!.y - b!.y) / pinch0); }
  });
  const lift = (e: PointerEvent): void => { touches.delete(e.pointerId); if (touches.size < 2) pinch0 = 0; };
  cv.addEventListener("pointerup", lift); cv.addEventListener("pointercancel", lift);
  // the screen point of the character stays a little left of the middle, so more of the way ahead shows
  // the camera follows the player, centred, easing after them as in zombie mode
  const cam = { x: NaN, y: NaN };
  const camera = (dt = 0): void => {
    // (riding, it looks ahead of the vehicle, the further the faster)
    const lead = ride ? Math.min(1, W / 900) : 0;   // (less on a narrow screen)
    const tx = me.x + Math.cos(veh.head) * veh.v * 0.45 * lead, ty = me.y + Math.sin(veh.head) * veh.v * 0.2 * lead;
    if (Number.isNaN(cam.x)) { cam.x = tx; cam.y = ty; }
    const k = dt ? 1 - Math.exp(-dt * (ride ? 4 : 8)) : 1;
    cam.x += (tx - cam.x) * k; cam.y += (ty - cam.y) * k;
    const cx = cam.x, cy = cam.y;
    OX = W * 0.5 - (cx - cy) * TW / 2; OY = H * 0.56 - (cx + cy) * TH / 2;
    setView(TW, TH, ZH, OX, OY);
  };

  // ---- input: WASD / the arrows / the drag stick to walk, E (or the prompt) to use what is in reach
  const hits: Array<{ e: Ev; x: number; y: number; r: number }> = [];
  const REACH = 1.8;
  const USABLE = new Set(["coin", "cash", "wallet", "tourist", "dog", "bin", "item", "busker", "pigeons"]);
  const LABEL: Record<string, string> = { coin: "Pick up the coins", cash: "Pick up the cash", wallet: "Pick up the wallet", tourist: "Give directions",
    dog: "Pet the dog", bin: "Search the bin", item: "Pick it up", busker: "Listen to the busker", pigeons: "Shoo the pigeons" };
  type Near = { kind: "ev"; e: Ev; d: number } | { kind: "ped"; q: Ped; d: number };
  let near: Near | null = null;
  function nearest(): Near | null {
    let best: Near | null = null;
    for (const e of evs) {
      if (e.done || !USABLE.has(e.kind) || (e.kind === "pigeons" && e.flyAt)) continue;
      const d = Math.hypot(e.x - me.x, e.y - me.y);
      if (d <= REACH && (!best || d < best.d)) best = { kind: "ev", e, d };
    }
    if (!best) for (const q of peds) {
      const d = Math.hypot(q.x - me.x, q.y - me.y);
      if (d <= 1.5 && (!best || d < best.d)) best = { kind: "ped", q, d };
    }
    return best;
  }
  function talk(q: Ped): void {
    turn(q.x - me.x, q.y - me.y);
    q.dir = q.x > me.x ? -1 : 1;
    q.said = PED_LINES[Math.floor(Math.random() * PED_LINES.length)]!; q.saidAt = performance.now(); q.shop = false;
    q.stopUntil = performance.now() + 3500;
  }
  function interact(): void {
    if (ride) return;   // (nothing to pick up from the road)
    const n = near ?? nearest();
    if (!n) return;
    if (n.kind === "ped") talk(n.q); else { turn(n.e.x - me.x, n.e.y - me.y); void use(n.e); }
  }
  function pedAt(sx: number, sy: number): Ped | null {
    let best: Ped | null = null;
    for (const q of peds) {
      const h = q.hit;
      if (h && sx >= h[0] && sx <= h[0] + h[2] && sy >= h[1] && sy <= h[1] + h[3] && (!best || q.x + q.y > best.x + best.y)) best = q;
    }
    return best;
  }
  // a click or tap on something in reach uses it (a shortcut for E); anything further off: walk up to it first
  function tapAt(x: number, y: number): void {
    if (ride) return;
    for (const hh of hits) if (Math.hypot(x - hh.x, y - hh.y) < hh.r) { if (Math.hypot(hh.e.x - me.x, hh.e.y - me.y) <= REACH) void use(hh.e); else toast("Walk up to it first (E to use)", false); return; }
    const q = pedAt(x, y);
    if (q && Math.hypot(q.x - me.x, q.y - me.y) <= 1.5) talk(q);
  }
  const promptEl = root.querySelector<HTMLElement>("#wg-prompt")!;
  // (on click, not on the press: a press would open a sheet under the finger, and the same tap would then land on it)
  promptEl.addEventListener("pointerdown", (e) => { e.stopPropagation(); });
  promptEl.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); interact(); });
  cv.addEventListener("pointermove", (e) => {
    if (press && e.pointerId === press.id && e.pointerType !== "mouse") {
      const dx = e.clientX - press.x, dy = e.clientY - press.y, d = Math.hypot(dx, dy);
      if (d > 10 || stick) stick = { x: dx / 42, y: dy / 42, run: d > 70, ox: press.x - cv.getBoundingClientRect().left, oy: press.y - cv.getBoundingClientRect().top };
      return;
    }
    const r = cv.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
    cv.style.cursor = hits.some((hh) => Math.hypot(x - hh.x, y - hh.y) < hh.r) || pedAt(x, y) ? "pointer" : "default";
  });
  cv.addEventListener("pointerdown", (e) => {
    if (!e.isPrimary || e.button !== 0) return;
    if (e.pointerType !== "mouse") { press = { id: e.pointerId, x: e.clientX, y: e.clientY }; return; }
    const r = cv.getBoundingClientRect();
    tapAt(e.clientX - r.left, e.clientY - r.top);
  });
  const release = (e: PointerEvent): void => {
    if (!press || e.pointerId !== press.id) return;
    if (!stick) { const r = cv.getBoundingClientRect(); tapAt(press.x - r.left, press.y - r.top); }
    press = stick = null;
  };
  cv.addEventListener("pointerup", release); cv.addEventListener("pointercancel", () => { press = stick = null; });
  const MOVE_KEYS = ["KeyW", "KeyA", "KeyS", "KeyD", "ShiftLeft"];
  const keys = (e: KeyboardEvent): void => {
    if (e.altKey || e.metaKey || e.ctrlKey) return;
    if (e.key === "Escape") { close(); return; }
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
    const code = boundCode(e);   // (the player's own keys: controls.ts)
    if (MOVE_KEYS.includes(code)) { e.preventDefault(); pressed.add(code); return; }
    if (code === "KeyE" && !e.repeat) { e.preventDefault(); interact(); }
  };
  const keyUp = (e: KeyboardEvent): void => { pressed.delete(boundCode(e)); };
  const keysOff = (): void => { pressed.clear(); press = stick = null; };
  document.addEventListener("keydown", keys);
  document.addEventListener("keyup", keyUp);
  window.addEventListener("blur", keysOff);

  // ---- using what comes up: the server says yes (and pays) or no
  const PAYS = new Set(["coin", "cash", "wallet", "tourist", "dog", "bin", "item"]);
  async function use(e: Ev, arrived = false): Promise<void> {
    if (e.done) return;
    if (!PAYS.has(e.kind)) {
      if (e.kind === "busker") say("♪ Nice tune! ♪");
      else if (e.kind === "pigeons") { e.flyAt = performance.now(); say("Shoo!"); }
      return;
    }
    if (!arrived && Math.hypot(e.x - me.x, e.y - me.y) > REACH + 0.4) return;   // (walk up to it first)
    try {
      if (e.kind === "bin") say("Let's have a look…");
      const r = await h.post<{ line: string; cash: number; item?: string | null }>("/api/travel/claim", { trip: w.trip, i: e.i });
      e.done = true;
      if (r.item) items++;
      if (e.kind !== "dog" && e.kind !== "bin" && e.kind !== "item") found += Number((r.line.match(/\$(\d+)/) ?? [])[1] ?? 0);
      h.onCash(r.cash);
      toast(r.line);
      say(e.kind === "dog" ? "Who's a good dog?" : e.kind === "tourist" ? "Two blocks that way!" : e.kind === "wallet" ? "I'll hand this in."
        : e.kind === "bin" ? (r.item ? "Score!" : "Yuck.") : "Lucky!");
      score();
    } catch (err) {
      toast(h.message(err), false);
      if (/already done/.test(h.message(err))) e.done = true;
    }
  }

  // ---- drawing
  const sx = (x: number, y: number, z = 0): [number, number] => P(x, y, z);
  function sky(): void {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (night) { g.addColorStop(0, "#070b18"); g.addColorStop(1, "#141b2e"); }
    else if (dusk) { g.addColorStop(0, "#3b3a6a"); g.addColorStop(0.6, "#d4826a"); g.addColorStop(1, "#f0c48a"); }
    else if (w.weather === "rain") { g.addColorStop(0, "#5f6b78"); g.addColorStop(1, "#9aa4ae"); }
    else { g.addColorStop(0, "#6fa8dc"); g.addColorStop(1, "#cfe6f5"); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  function ground(x0: number, x1: number): void {
    // behind the buildings: yards and alleys, continuous to the top of the picture (no sky down at street level)
    const yard = style.trees >= 0.5 ? (night ? "#1f3324" : "#6a9a56") : (night ? "#2c2e33" : shade(style.pave[1]!, -0.18));
    ft(ctx, x0 - 40, Y_WALL - 60, x1 + 40, Y_WALL, 0, yard);
    for (const b of blds) if (b.x < x1 + 20 && b.x + b.w > x0 - 20) {   // a fence at the back of each lot
      line(ctx, [sx(b.x - 0.6, Y_WALL - b.d - 0.6, 0.9), sx(b.x + b.w + 0.6, Y_WALL - b.d - 0.6, 0.9)], night ? "#3a3632" : "#8a7a64", 2);
    }
    // the road: asphalt, a parking lane's line, the dashed lane line, the kerbs
    ft(ctx, x0 - 20, Y_ROAD0, x1 + 20, Y_ROAD1, 0, night ? "#24262b" : "#3d4046");
    // Tyre runs, darker at the curbs. Stay in road space while the camera scrolls.
    ctx.save(); ctx.transform(TW / 2, TH / 2, -TW / 2, TH / 2, OX, OY);
    const asphalt = ctx.createLinearGradient(0, Y_ROAD0, 0, Y_ROAD1);
    for (const [t, c] of [[0, "#101929c9"], [0.06, "#0d162d24"], [0.31, "#58708914"], [0.48, "#a4b6ca30"], [0.86, "#68809921"], [1, "#101d32a0"]] as const) asphalt.addColorStop(t, c);
    ctx.fillStyle = asphalt; ctx.fillRect(x0 - 20, Y_ROAD0, x1 - x0 + 40, Y_ROAD1 - Y_ROAD0);
    for (const lane of [Y_LANE1, Y_LANE2]) for (const dy of [-0.76, 0.76]) {
      const off = lane + dy;
      const wear = ctx.createLinearGradient(0, off - 0.36, 0, off + 0.36);
      wear.addColorStop(0, "#0f142800"); wear.addColorStop(0.5, "#07122542"); wear.addColorStop(1, "#0f142800");
      ctx.fillStyle = wear; ctx.fillRect(x0 - 20, off - 0.36, x1 - x0 + 40, 0.72);
    }
    ctx.restore();
    ft(ctx, x0 - 20, Y_ROAD0 + 2.38, x1 + 20, Y_ROAD0 + 2.48, 0.002, "#d8d4c4");
    for (let x = Math.floor(x0 / 6) * 6 - 18; x < x1 + 20; x += 6) ft(ctx, x, Y_ROAD0 + 5.65, x + 3, Y_ROAD0 + 5.8, 0.002, "#e8e2c8");
    for (let x = Math.floor(x0 / 6) * 6 - 18; x < x1 + 20; x += 6) ft(ctx, x - 0.05, Y_ROAD0 + 0.2, x + 0.05, Y_ROAD0 + 2.38, 0.002, "rgba(216,212,196,.7)");   // the bays
    fy(ctx, Y_ROAD0, x0 - 20, x1 + 20, -0.15, 0, "#6d6d68");
    ft(ctx, x0 - 20, Y_KERB, x1 + 20, Y_ROAD0, 0, "#cfcac0");
    ft(ctx, x0 - 20, Y_WALL, x1 + 20, Y_KERB, 0, night ? "#354458" : "#647283");
    ft(ctx, x0 - 20, Y_ROAD1 + 0.15, x1 + 20, Y_FAR, 0, night ? "#354458" : "#647283");
    // the near pavement in 1 m slabs, the far pavement, then a park (leafy streets) or a square
    for (let x = Math.floor(x0) - 20; x < x1 + 20; x++) for (let j = 0; j < 3; j++) {
      const y0 = Y_WALL + j * (Y_KERB - Y_WALL) / 3;
      ft(ctx, x + 0.02, y0 + 0.02, x + 0.98, y0 + (Y_KERB - Y_WALL) / 3 - 0.02, 0, style.pave[(x + j) & 1]!);
      if (TW > 26) line(ctx, [sx(x + 0.04, y0 + 1.08), sx(x + 0.04, y0 + 0.04), sx(x + 0.98, y0 + 0.04)], "#fff3db32", 0.85);
    }
    ft(ctx, x0 - 20, Y_ROAD1, x1 + 20, Y_ROAD1 + 0.15, 0, "#cfcac0");
    for (let x = Math.floor(x0) - 20; x < x1 + 20; x++) for (let j = 0; j < 3; j++) {
      ft(ctx, x + 0.02, Y_ROAD1 + 0.15 + j * 0.95 + 0.02, x + 0.98, Y_ROAD1 + 0.15 + (j + 1) * 0.95 - 0.02, 0, shade(style.pave[(x + j) & 1]!, -0.05));
    }
    const verge = style.trees >= 0.3 ? (night ? "#1f3324" : "#5f8f4e") : (night ? "#2a2a2e" : shade(style.pave[1]!, -0.12));
    ft(ctx, x0 - 20, Y_FAR, x1 + 30, Y_FAR + 40, 0, verge);
    // Continue the paving past the rail, so the foreground reads as an adjoining yard.
    if (style.trees < 0.3) {
      for (let x = Math.floor(x0 / 3) * 3 - 18; x < x1 + 30; x += 3) {
        line(ctx, [sx(x, Y_FAR), sx(x, Y_FAR + 40)], "#1425333d", 1.05);
        line(ctx, [sx(x + 0.045, Y_FAR), sx(x + 0.045, Y_FAR + 40)], "#fff0d130", 0.8);
      }
      for (let y = Y_FAR; y < Y_FAR + 40; y += 3) line(ctx, [sx(x0 - 20, y), sx(x1 + 30, y)], "#1425333b", 1.1);
      ft(ctx, x0 - 20, Y_FAR + 0.14, x1 + 30, Y_FAR + 0.27, 0.005, "#c3984e");
    }
    if (style.trees >= 0.3) for (let x = Math.floor(x0 / 4) * 4 - 20; x < x1 + 20; x += 4) ft(ctx, x, Y_FAR + 0.3, x + 3.4, Y_FAR + 0.8, 0.01, night ? "#16261a" : "#4a7a3c");   // a hedge
    for (let x = Math.floor(x0 / 2) * 2 - 20; x < x1 + 20; x += 2) {
      line(ctx, [sx(x, Y_FAR + 0.1, 0), sx(x, Y_FAR + 0.1, 0.9)], "#222f3a", 2.1);
      line(ctx, [sx(x, Y_FAR + 0.1, 0.69), sx(x, Y_FAR + 0.1, 0.83)], "#f3c365", 2.2);
    }   // a railing
    line(ctx, [sx(x0 - 20, Y_FAR + 0.1, 0.9), sx(x1 + 20, Y_FAR + 0.1, 0.9)], "#3a3d42", 1.5);
    for (const c of crossings) if (c > x0 - 25 && c < x1 + 25) {   // a zebra crossing, 4 m wide
      for (let y = Y_ROAD0 + 0.3; y < Y_ROAD1 - 0.3; y += 1) ft(ctx, c - 2, y, c + 2, y + 0.5, 0.005, night ? "#9a9a92" : "#ecebe4");
    }
    for (const [mx, my] of manholes) if (mx > x0 - 20 && mx < x1 + 20) {
      disc(ctx, mx, my, 0.004, 0.39, "#181f2b");
      disc(ctx, mx, my, 0.005, 0.35, "#697581");
      disc(ctx, mx, my, 0.006, 0.29, "#303a48");
      for (const dx of [-0.14, 0, 0.14]) line(ctx, [sx(mx + dx, my - 0.17), sx(mx + dx, my + 0.17)], "#697581", 1);
    }
    // Directional shade from the facade, skylight in the alleys and golden pools by open businesses.
    ctx.save(); ctx.transform(TW / 2, TH / 2, -TW / 2, TH / 2, OX, OY);
    const edge = ctx.createLinearGradient(0, Y_WALL, 0, Y_WALL + 2.8);
    edge.addColorStop(0, "#0b192c99"); edge.addColorStop(0.35, "#12223b45"); edge.addColorStop(1, "#182f5100");
    for (const b of blds) if (b.x < x1 + 10 && b.x + b.w > x0 - 10) {
      ctx.fillStyle = edge; ctx.fillRect(b.x, Y_WALL, b.w, 2.8);
      if (night || dusk) pool(ctx, b.x + b.w / 2, Y_WALL + 0.35, b.shop ? b.w * 0.68 : 2.6, 2.7, "255,193,99", b.shop ? 0.6 : 0.41);
      if (!night && b.shop) {
        ctx.fillStyle = "#19274339"; ctx.fillRect(b.x + 1.1, Y_WALL, b.w - 0.35, 1.18);
      }
    }
    ctx.restore();
    const sun = night ? 0.41 : w.weather === "clear" ? 1 : 0.61;
    for (const pp of props) if (pp.x > x0 - 8 && pp.x < x1 + 12) {
      const pole = pp.kind === "lamp" || pp.kind === "tree" || pp.kind === "signpost" || pp.kind === "tlight" || pp.kind === "stopsign";
      const width = pole ? 0.15 : pp.kind === "bench" ? 1.24 : pp.kind === "stop" ? 3.28 : 0.48;
      const depth = pole ? 0.15 : 0.46;
      cast(ctx, P, pp.x - width / 2, pp.y - depth / 2, width, depth, pole ? 3.4 : 1.05, sun);
      if (pp.kind === "tree") pool(ctx, ...sx(pp.x + 2.2, pp.y - 0.31), TW * 1.45, TH * 1.2, "10,25,39", 0.51 * sun);
    }
    for (const c of parked) if (c.x > x0 - 7 && c.x < x1 + 6) cast(ctx, P, c.x - 1.94, Y_PARK - 0.81, 3.88, 1.62, 1.38, sun);
    for (const c of cars) if (c.x > x0 - 10 && c.x < x1 + 10) {
      const len = carLen(c.kind, c.spr, c.col);
      if (c.kind === "bike") cast(ctx, P, c.x - len * 0.4, laneY(c) - 0.15, len * 0.8, 0.3, 1.2, sun);
      else cast(ctx, P, c.x - len * 0.46, laneY(c) - 0.85, len * 0.92, 1.7, 1.48, sun);
    }
    if (night || dusk) for (const pp of props) if (pp.kind === "lamp" && pp.x > x0 - 20 && pp.x < x1 + 20) scaled(FK, () => Art.lampPool(A(performance.now()), pp.x / FK, pp.y / FK, pp.seed ? -0.55 : 0.55));
    // the moving cars' headlight beams on the road ahead of them
    if (night || dusk) for (const c of cars) if (c.x > x0 - 10 && c.x < x1 + 10) {
      if (c.kind !== "bike") Art.beam(A(performance.now()), c.x + c.dir * carLen(c.kind, c.spr, c.col) / 2, laneY(c), c.dir, 9, 0.8);
    }
    if (w.weather === "rain") {   // wet: a sheen on the pavement
      ft(ctx, x0 - 20, Y_WALL, x1 + 20, Y_KERB, 0, "rgba(160,190,220,.12)");
      ft(ctx, x0 - 20, Y_ROAD0, x1 + 20, Y_ROAD1, 0, "rgba(140,170,210,.10)");
    }
  }

  function building(B: Bld): void {
    // its lot: a paved forecourt to the pavement, a fence at the back (in ground())
    ft(ctx, B.x - 0.6, Y_WALL - B.d - 0.6, B.x + B.w + 0.6, Y_WALL, 0, night ? "#2a2c30" : shade(style.pave[1]!, -0.06));
    if (B.art && drawObject(ctx, B.id, B.x + B.w / 2, Y_WALL - B.d / 2, { TW, TH, ZH })) return;
    // drawn: a model at 1:BK (a storey of 0.85 is 2.55 m), on the same metres
    scaled(BK, () => {
      const b = { ...B, x: B.x / BK, w: B.w / BK, d: B.d / BK, h: B.h / BK }, YW = Y_WALL / BK;
      const depot = style.name === "Old warehouses";
      const top = depot ? (b.col.charCodeAt(2) % 2 === 0 ? "#995949" : "#748594") : b.col;
      box(ctx, { x: b.x, y: YW - b.d, w: b.w, d: b.d - 0.02, h: b.h, top: shade(top, -0.25), side: top, front: shade(top, -0.2) } as Thing);
      // The parapet stands proud of a recessed roof. Bolted corner uprights wrap the two visible walls.
      const right = b.x + b.w, steel = depot ? "#314051" : shade(top, -0.38);
      ft(ctx, b.x + 0.075, YW - b.d + 0.07, right - 0.075, YW - 0.1, b.h, depot ? "#47586b" : shade(top, -0.4));
      for (let x = b.x + 0.28; x < right - 0.08; x += 0.3) line(ctx, [sx(x, YW - b.d + 0.07, b.h), sx(x, YW - 0.1, b.h)], "#0c162d3b", 1);
      fy(ctx, YW, b.x, right, 0, 0.13, steel); fx(ctx, right, YW - b.d, YW, 0, 0.13, steel);
      for (const x of [b.x + 0.02, right - 0.08]) fy(ctx, YW, x, x + 0.06, 0, b.h, steel);
      for (let y = YW - 0.045; y >= YW - b.d; y -= depot ? 0.34 : 1.2) {
        fx(ctx, right, y - 0.02, y, 0, b.h, "#101e334d");
        fx(ctx, right, y, y + 0.014, 0, b.h, "#ffe7c22e");
      }
      for (let j = 1.16; j < b.h; j += 0.85) {
        fy(ctx, YW, b.x, right, j - 0.036, j, "#101d3038");
        fx(ctx, right, YW - b.d, YW, j - 0.036, j, "#101d3038");
      }
      for (const pipeY of [YW - b.d * 0.8, YW - b.d * 0.25]) {
        cyl(ctx, right + 0.028, pipeY, 0.041, 0, b.h - 0.08, "#8190a0");
        for (let z = 0.27; z < b.h; z += 0.84) cyl(ctx, right + 0.028, pipeY, 0.051, z, z + 0.036, "#34404d");
      }
      // a cornice, windows on the upper floors, the ground floor: a shop front with an awning, or a door
      fy(ctx, YW - 0.02, b.x, b.x + b.w, b.h - 0.16, b.h, style.trim);
      const floors = Math.max(1, Math.floor((b.h - 1.2) / 0.85));
      let k = 0;
      for (let f = 0; f < floors; f++) for (let c = 0; c < Math.max(1, Math.round(b.w / 0.9)); c++) {
        const wx = b.x + 0.25 + c * (b.w - 0.3) / Math.max(1, Math.round(b.w / 0.9));
        const z = 1.31 + f * 0.85;
        if (z + 0.58 > b.h - 0.16) continue;
        const lit = night || dusk ? b.lit[k++ % 60] : false;
        fy(ctx, YW, wx - 0.035, wx + 0.455, z - 0.04, z + 0.58, "#253349");
        fy(ctx, YW, wx, wx + 0.42, z, z + 0.55, lit ? "#f5bd6f" : night ? "#1c2333" : "#7598ae");
        fy(ctx, YW, wx, wx + 0.42, z + 0.24, z + 0.49, lit ? "#ffe9a1" : night ? "#293752" : "#aac9dc");
        fy(ctx, YW, wx + 0.196, wx + 0.221, z, z + 0.55, "#354355");
        fy(ctx, YW, wx, wx + 0.42, z + 0.23, z + 0.258, "#354355");
        if (lit) pool(ctx, ...sx(wx + 0.21, YW, z + 0.28), TW * 0.33, ZH * 0.57, "255,190,95", 0.31);
        fy(ctx, YW - 0.01, wx - 0.03, wx + 0.45, z - 0.05, z, style.trim);
      }
      const front = B.front;
      if (front === "balcony") for (let f = 1; f < floors; f += 2) {
        const z = 1.3 + f * 0.85;
        box(ctx, { x: b.x + 0.3, y: YW - 0.02, w: b.w - 0.6, d: 0.35, h: 0.05, z, top: style.trim } as Thing);
        for (let q = b.x + 0.35; q < b.x + b.w - 0.3; q += 0.18) line(ctx, [sx(q, YW + 0.32, z), sx(q, YW + 0.32, z + 0.35)], "#3a3632", 1);
        line(ctx, [sx(b.x + 0.3, YW + 0.32, z + 0.35), sx(b.x + b.w - 0.3, YW + 0.32, z + 0.35)], "#3a3632", 1.5);
      }
      if (front === "escape") for (let f = 1; f < floors + 1; f++) {
        const z = 1.1 + f * 0.85, ex0 = b.x + b.w * 0.55;
        if (z + 0.3 >= b.h) continue;
        ft(ctx, ex0, YW, ex0 + 0.9, YW + 0.3, z, "#2a2a2c");
        line(ctx, [sx(ex0, YW, z + 0.28), sx(ex0, YW + 0.3, z + 0.28), sx(ex0 + 0.9, YW + 0.3, z + 0.28), sx(ex0 + 0.9, YW, z + 0.28)], "#1f2c3b", 1.55);
        for (let i = 0; i <= 6; i++) {
          const x = ex0 + i * 0.15;
          line(ctx, [sx(x, YW + 0.3, z), sx(x, YW + 0.3, z + 0.28)], "#213142", 1.1);
        }
        line(ctx, [sx(ex0 + (f % 2 ? 0.1 : 0.8), YW + 0.15, z), sx(ex0 + (f % 2 ? 0.8 : 0.1), YW + 0.15, z - 0.85)], "#2a2a2c", 1.5);
      }
      for (const it of B.roof) {
        if (it.kind === "tank") { cyl(ctx, b.x + it.dx, YW - b.d * 0.6, 0.3, b.h, b.h + 0.7, "#8a6a4a"); for (const lx of [-0.2, 0.2]) line(ctx, [sx(b.x + it.dx + lx, YW - b.d * 0.6, b.h), sx(b.x + it.dx + lx, YW - b.d * 0.6, b.h - 0.01)], "#333", 1); }
        else if (it.kind === "ac") box(ctx, { x: b.x + it.dx, y: YW - b.d * 0.7, w: 0.45, d: 0.45, h: 0.3, z: b.h, top: "#c4c8cc" } as Thing);
        else box(ctx, { x: b.x + it.dx, y: YW - b.d * 0.8, w: 0.25, d: 0.25, h: 0.55, z: b.h, top: shade(b.col, -0.3), side: shade(b.col, -0.1), front: shade(b.col, -0.35) } as Thing);
      }
      if (b.shop) {
        fy(ctx, YW - 0.01, b.x + 0.15, b.x + b.w - 0.15, 0.1, 0.95, night ? "#f0d9a0" : "#b8d4e4");
        fy(ctx, YW - 0.01, b.x + b.w * 0.42, b.x + b.w * 0.58, 0, 0.95, shade(b.col, -0.45));
        // the awning, stripes and all, leaning over the pavement
        const a0 = sx(b.x + 0.05, YW, 1.15), a1 = sx(b.x + b.w - 0.05, YW, 1.15), a2 = sx(b.x + b.w - 0.05, YW + 0.5, 0.95), a3 = sx(b.x + 0.05, YW + 0.5, 0.95);
        poly(ctx, [a0, a1, a2, a3]); ctx.fillStyle = b.awning; ctx.fill();
        for (let s = 0; s < b.w; s += 0.5) {
          poly(ctx, [sx(b.x + s, YW, 1.15), sx(b.x + s + 0.25, YW, 1.15), sx(b.x + s + 0.25, YW + 0.5, 0.95), sx(b.x + s, YW + 0.5, 0.95)]);
          ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fill();
        }
        // the shop's name over the door
        const [nx, ny] = sx(b.x + b.w / 2, YW - 0.01, 1.32);
        ctx.save(); ctx.translate(nx, ny); ctx.transform(1, 0.5, 0, 1, 0, 0);
        ctx.font = `700 ${fpx(Math.max(8, TH * 0.28))}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
        if (night || dusk) { ctx.restore(); Art.neon(A(performance.now()), b.x + b.w / 2, YW - 0.01, b.shop, b.awning); }
        else { ctx.fillStyle = "#2a2420"; ctx.fillText(b.shop, 0, 0); ctx.restore(); }
      } else {
        const mid = b.x + b.w / 2, half = depot ? 0.71 : 0.24;
        fy(ctx, YW, mid - half - 0.06, mid + half + 0.06, 0, 1.03, "#233143");
        fy(ctx, YW, mid - half, mid + half, 0, 0.92, depot ? "#667887" : shade(b.col, -0.46));
        if (depot) {
          for (let z = 0.05; z < 0.92; z += 0.085) {
            fy(ctx, YW, mid - half, mid + half, z, z + 0.019, "#34445b");
            fy(ctx, YW, mid - half, mid + half, z + 0.019, z + 0.03, "#cbd3d8");
          }
          for (const x of [mid - half - 0.16, mid + half + 0.09]) {
            fy(ctx, YW, x, x + 0.07, 0, 0.55, "#f9b435");
            for (const z of [0.14, 0.36]) fy(ctx, YW, x, x + 0.07, z, z + 0.08, "#233143");
          }
        } else {
          fy(ctx, YW, mid - 0.18, mid + 0.18, 0.41, 0.84, night ? "#ffd883" : "#7091a8");
          fy(ctx, YW, mid + 0.16, mid + 0.19, 0.28, 0.39, "#d2be8d");
        }
        fy(ctx, YW, mid - 0.19, mid + 0.19, 0.96, 1, "#ffdf92");
        pool(ctx, ...sx(mid, YW, 0.96), TW * 0.45, ZH * 0.72, "255,197,107", night || dusk ? 0.62 : 0.24);
      }
    });
  }


  const A = (now: number): Art.Art => ({ ctx, TW, TH, ZH, night, dusk, now });
  const lampKind: Art.LampKind = style.name === "Downtown" ? "modern" : style.name === "Brick terraces" || style.name === "Old town" || style.name === "Pastel high street" ? "classic" : "simple";
  const treeKind = (seed: number): Art.TreeKind => style.name === "Leafy suburb" ? (seed % 3 === 0 ? "blossom" : seed % 3 === 1 ? "pine" : "round")
    : style.name === "Pastel high street" && seed % 2 ? "blossom" : style.name === "Downtown" && seed % 3 === 0 ? "pine" : "round";
  // the road's lights: 9 s green, 2 s amber, 9 s red (the same for every crossing), and the pavement's opposite
  const roadLight = (now: number): "red" | "amber" | "green" => { const t = (now / 1000) % 20; return t < 9 ? "green" : t < 11 ? "amber" : "red"; };
  const PROP_ART: Partial<Record<Prop["kind"], (p: Prop) => string>> = {
    lamp: () => (lampKind === "classic" ? "props.double_lamp" : "props.streetlight"),
    tree: (p) => (treeKind(p.seed) === "pine" ? "props.pine" : p.seed % 3 === 0 ? "props.tree_small" : "props.tree"),
    bin: () => "props.trash_can", hydrant: () => "props.hydrant", tlight: () => "props.traffic_light",
    stopsign: () => "props.stop_sign", stop: () => "props.bus_shelter", news: () => "props.newspaper_box",
    planter: (p) => (p.seed % 2 ? "props.flower_planter" : "props.planter"), bench: () => "props.bench", rack: () => "props.bollards",
  };
  const propArt = (p: Prop): string | null => PROP_ART[p.kind]?.(p) ?? null;
  function prop(p: Prop, now: number): void {
    const art = propArt(p);
    if (art && sharp(art) && drawObject(ctx, art, p.x, p.y, { TW, TH, ZH })) return;
    // drawn, as a model: tall street furniture at 1:FK, small things at 1:SK
    const k = p.kind === "lamp" || p.kind === "tree" || p.kind === "tlight" || p.kind === "stopsign" || p.kind === "oneway" || p.kind === "signpost" || p.kind === "stop" ? FK : SK;
    scaled(k, () => drawnProp({ ...p, x: p.x / k, y: p.y / k }, now));
  }
  function drawnProp(p: Prop, now: number): void {
    if (p.kind === "tlight") { Art.trafficLight(A(now), p.x, p.y, roadLight(now)); return; }
    if (p.kind === "stopsign") { Art.stopSign(A(now), p.x, p.y); return; }
    if (p.kind === "oneway") { Art.oneWay(A(now), p.x, p.y, p.seed); return; }
    if (p.kind === "cat") { Art.cat(A(now), p.x, p.y, 0.02, ["#2a2420", "#d08a3a", "#8a8a8a", "#f2ede0"][p.seed % 4]!, now / 1000 + p.seed, p.seed % 2 ? 1 : -1); return; }
    if (p.kind === "signpost") {
      const f = Math.max(0, Math.min(0.999, (p.x - 3) / (L - 6)));
      const nm = w.streets.length ? w.streets[Math.floor(f * w.streets.length)]! : "";
      if (nm) { Art.nameSign(A(now), p.x, p.y, nm); return; }
    }
    if (p.kind === "lamp") { Art.lamp(A(now), p.x, p.y, lampKind, p.seed ? -0.55 : 0.55); return; }   // the arm over the road
    if (p.kind === "tree") { Art.tree(A(now), p.x, p.y, treeKind(p.seed), p.seed, style.name === "Old warehouses" ? "#6a7a4a" : "#3f8a4a"); return; }
    if (p.kind === "bin") {
      cyl(ctx, p.x, p.y, 0.15, 0, 0.5, "#3d5a40");
    } else if (p.kind === "hydrant") {
      cyl(ctx, p.x, p.y, 0.08, 0, 0.35, "#c0392b"); disc(ctx, p.x, p.y, 0.38, 0.09, "#e05a4a");
    } else if (p.kind === "meter") {
      cyl(ctx, p.x, p.y, 0.03, 0, 0.75, "#555b62"); box(ctx, { x: p.x - 0.07, y: p.y - 0.05, w: 0.14, d: 0.1, h: 0.2, z: 0.75, top: "#9aa4ae" } as Thing);
    } else if (p.kind === "rack") {
      for (let k = 0; k < 3; k++) line(ctx, [sx(p.x - 0.4 + k * 0.4, p.y, 0), sx(p.x - 0.4 + k * 0.4, p.y, 0.4), sx(p.x - 0.4 + k * 0.4, p.y + 0.25, 0.4), sx(p.x - 0.4 + k * 0.4, p.y + 0.25, 0)], "#6d7378", 2);
    } else if (p.kind === "planter") {
      box(ctx, { x: p.x - 0.35, y: p.y - 0.15, w: 0.7, d: 0.3, h: 0.35, top: "#6b4a30" } as Thing);
      leaves(ctx, p.x, p.y, 0.5, 0.35, "#4f9a4a", p.seed);
    } else if (p.kind === "news") {
      box(ctx, { x: p.x - 0.18, y: p.y - 0.15, w: 0.36, d: 0.3, h: 0.7, top: AWNINGS[p.seed % AWNINGS.length]! } as Thing);
      fy(ctx, p.y + 0.15, p.x - 0.12, p.x + 0.12, 0.45, 0.62, "#f2ede0");
    } else if (p.kind === "booth") {
      box(ctx, { x: p.x - 0.3, y: p.y - 0.3, w: 0.6, d: 0.6, h: 1.9, top: "#b33a3a", side: "#9c2f2f", front: "#862828" } as Thing);
      fy(ctx, p.y + 0.3, p.x - 0.22, p.x + 0.22, 0.3, 1.55, night ? "#f0e0a8" : "#bcd6e6");
    } else if (p.kind === "stop") {
      // a bus shelter: a glass back, a roof, a bench and the stop's sign
      box(ctx, { x: p.x - 1.2, y: p.y - 0.55, w: 2.4, d: 0.05, h: 1.6, top: "#bfe3f5", glass: true, solid: false } as Thing);
      box(ctx, { x: p.x - 1.3, y: p.y - 0.65, w: 2.6, d: 0.8, h: 0.08, z: 1.6, top: "#3a4048" } as Thing);
      box(ctx, { x: p.x - 0.8, y: p.y - 0.45, w: 1.6, d: 0.25, h: 0.06, z: 0.4, top: "#6d7378" } as Thing);
      cyl(ctx, p.x + 1.5, p.y + 0.1, 0.03, 0, 2, "#3a4048");
      const [bx, by] = sx(p.x + 1.5, p.y + 0.1, 2.05);
      ctx.fillStyle = "#2f7fd0"; ctx.beginPath(); ctx.arc(bx, by, TW * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `700 ${fpx(Math.max(7, TH * 0.24))}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("BUS", bx, by);
    } else if (p.kind === "signpost") {
      cyl(ctx, p.x, p.y, 0.03, 0, 1.9, "#3a3d42");
      const [bx, by] = sx(p.x, p.y, 1.9);
      ctx.fillStyle = "#1f5f3a"; ctx.fillRect(bx - TW * 0.32, by - TH * 0.22, TW * 0.64, TH * 0.3);
      ctx.strokeStyle = "#e8efe8"; ctx.lineWidth = 1; ctx.strokeRect(bx - TW * 0.32, by - TH * 0.22, TW * 0.64, TH * 0.3);
    } else {
      box(ctx, { x: p.x - 0.5, y: p.y - 0.1, w: 1, d: 0.3, h: 0.08, z: 0.32, top: "#7a5234" } as Thing);
      box(ctx, { x: p.x - 0.5, y: p.y - 0.12, w: 1, d: 0.05, h: 0.35, z: 0.4, top: "#6b4a30" } as Thing);
    }
    void now;
  }
  // each person blends from one action or direction to the next (blend.ts); `who` keeps their own blend
  const blends = new WeakMap<object, Blend>();
  // The wardrobe (npclooks.ts, the OD Wardrobe pack): once its live rig is in, you walk in what you wear and the
  // passers-by in their own clothes from it, on live walk, sprint and idle poses; until then everyone is the 3D character.
  const houseIds = new WeakMap<object, number>();
  const actorKeys = new Map<string, object>();
  const actorKey = (k: string): object => { let o = actorKeys.get(k); if (!o) { o = {}; actorKeys.set(k, o); } return o; };
  let houseNext = 0;
  function fitOf(who: object | undefined, key?: string): WardrobeLook | null {
    const mine = h.wardrobeLook?.() ?? myWardrobeLook(h.look().body ?? 0);
    if (!mine || (!who && !key)) return null;
    if (who === me) return mine;
    let id = key ?? "";
    if (!key && who) { let n = houseIds.get(who); if (n === undefined) { n = houseNext++; houseIds.set(who, n); } id = `ped:${n}`; }
    const seed = [...(w.seed + ":" + id)].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 7);
    return houseLook(`walk:${w.seed}:${id}`, "civilian", seed);
  }
  function person(x: number, y: number, s: Sprites | null, walking: boolean, side: number, walked: number, now: number, scale = 1, row = side ? 6 : 2, who?: object, key?: string): void {
    const [px, py] = sx(x, y);
    if (s) footLight(ctx, px, py, TW * 0.28 * scale, night ? 0.6 : 1);
    if (!s) return;
    const hh = ZH * PLAYER_HEIGHT * scale;   // the player's 1.75 m, as the library's scale
    const fit = fitOf(who, key);
    const paint = (c: CanvasRenderingContext2D): string => {
      const player = who === me;
      if (fit && drawWalker(c, fit, row, walking, player && me.running, player ? playerCycle : walked / 1.28, now / 1000, px, py, hh * 0.97, player ? undefined : who ?? actorKey(key ?? ""))) return `fit-${walking ? "walk" : "idle"}:${row}`;
      const { img, w: ww } = pose(s, walking, row, side, walked / 0.16, now / 1000, hh);
      c.drawImage(img, px - ww / 2, py - hh, ww, hh);
      return `${walking ? "walk" : "idle"}:${row}`;
    };
    if (!who) { paint(ctx); return; }
    let bl = blends.get(who);
    if (!bl) { bl = new Blend(); blends.set(who, bl); }
    bl.draw(ctx, px, py, hh, paint);
  }
  function eventArt(e: Ev, now: number): void {
    const [ex, ey] = sx(e.x, e.y);
    const near = !e.done && PAYS.has(e.kind) && Math.hypot(e.x - me.x, e.y - me.y) < 2.2;
    let hitY = ey - TH * 0.3, r = TW * 0.45;
    if (e.kind === "coin" && !e.done) {
      for (let k = 0; k < 3; k++) disc(ctx, e.x + k * 0.12 - 0.12, e.y + (k % 2) * 0.1, 0.01, 0.09, "#d9b23a");
      const gl = (Math.sin(now / 200 + e.i) + 1) / 2;
      ctx.fillStyle = `rgba(255,250,200,${0.4 + gl * 0.6})`; ctx.beginPath(); ctx.arc(ex, ey - TH * 0.15, 2 + gl * 3, 0, Math.PI * 2); ctx.fill();
    } else if (e.kind === "cash" && !e.done) {
      ft(ctx, e.x - 0.18, e.y - 0.1, e.x + 0.18, e.y + 0.1, 0.01, "#5fa85f");
      ft(ctx, e.x - 0.08, e.y - 0.05, e.x + 0.08, e.y + 0.05, 0.012, "#8fd08f");
    } else if (e.kind === "bin" && drawObject(ctx, "props.dumpster", e.x, e.y, { TW, TH, ZH }, { alpha: e.done ? 0.8 : 1 })) {
      hitY = ey - ZH * 0.5;
      if (!e.done && Math.hypot(e.x - me.x, e.y - me.y) < 3) bubble(ex, ey - ZH * 1.6, "Search");
    } else if (e.kind === "bin") {
      // a big wheelie bin by the wall: lid open once searched
      box(ctx, { x: e.x - 0.28, y: e.y - 0.22, w: 0.56, d: 0.44, h: 0.85, top: "#2f5a3a", side: "#3d6b48", front: "#2a4f33" } as Thing);
      if (e.done) box(ctx, { x: e.x - 0.3, y: e.y - 0.3, w: 0.6, d: 0.1, h: 0.45, z: 0.85, top: "#244a2e" } as Thing);
      else box(ctx, { x: e.x - 0.3, y: e.y - 0.24, w: 0.6, d: 0.48, h: 0.06, z: 0.85, top: "#244a2e" } as Thing);
      for (const dx of [-0.35, 0.32]) { const [gx, gy] = sx(e.x + dx, e.y + 0.25); ctx.fillStyle = "#d8d0b8"; ctx.beginPath(); ctx.ellipse(gx, gy, TW * 0.07, TH * 0.05, 0.3, 0, Math.PI * 2); ctx.fill(); }
      hitY = ey - ZH * 0.5;
      if (!e.done && Math.hypot(e.x - me.x, e.y - me.y) < 3) bubble(ex, ey - ZH * 1.4, "Search");
    } else if (e.kind === "item" && !e.done) {
      // a paper bag or a little box someone dropped, with a glint
      box(ctx, { x: e.x - 0.14, y: e.y - 0.1, w: 0.28, d: 0.2, h: 0.24, top: "#c9a46a", side: "#b88a5a", front: "#a8784e" } as Thing);
      const gl = (Math.sin(now / 180 + e.i * 2) + 1) / 2;
      ctx.fillStyle = `rgba(255,255,220,${0.3 + gl * 0.7})`;
      const [gx, gy] = sx(e.x + 0.1, e.y, 0.3);
      ctx.beginPath(); ctx.moveTo(gx, gy - 6); ctx.lineTo(gx + 1.5, gy - 1.5); ctx.lineTo(gx + 6, gy); ctx.lineTo(gx + 1.5, gy + 1.5); ctx.lineTo(gx, gy + 6);
      ctx.lineTo(gx - 1.5, gy + 1.5); ctx.lineTo(gx - 6, gy); ctx.lineTo(gx - 1.5, gy - 1.5); ctx.fill();
    } else if (e.kind === "wallet" && !e.done) {
      box(ctx, { x: e.x - 0.15, y: e.y - 0.1, w: 0.3, d: 0.2, h: 0.06, top: "#6b3f24" } as Thing);
    } else if (e.kind === "tourist" || e.kind === "busker") {
      person(e.x, e.y + 0.1, pedSprites[e.spr] ?? null, false, 1, 0, now, 1, 0, undefined, `ev:${e.i}`);
      hitY = ey - ZH; r = TW * 0.6;
      if (e.kind === "tourist" && !e.done) {
        const [mx, my] = sx(e.x - 0.25, e.y, 1.25);
        ctx.fillStyle = "#f4ecd0"; ctx.fillRect(mx - TW * 0.12, my - TH * 0.18, TW * 0.24, TH * 0.3);
        ctx.strokeStyle = "#7aa36a"; ctx.lineWidth = 1; ctx.strokeRect(mx - TW * 0.12, my - TH * 0.18, TW * 0.24, TH * 0.3);
        bubble(ex, ey - ZH * 2.2, "?");
      }
      if (e.kind === "busker") {
        disc(ctx, e.x + 0.45, e.y + 0.2, 0.01, 0.16, "#3a2a1c");
        const [gx, gy] = sx(e.x + 0.2, e.y + 0.1, 0.9);
        ctx.fillStyle = "#b8742a"; ctx.beginPath(); ctx.ellipse(gx, gy, TW * 0.09, TH * 0.16, 0.5, 0, Math.PI * 2); ctx.fill();
        if (Math.hypot(e.x - me.x, e.y - me.y) < 3) { ctx.fillStyle = "#f2ead8"; ctx.font = `${fpx(Math.max(12, TH * 0.5))}px serif`; ctx.fillText(now % 1000 < 500 ? "♪" : "♫", ex + TW * 0.3, ey - ZH * 2 - (now % 1000) / 60); }
      }
    } else if (e.kind === "dog") {
      // a dog waiting by the wall with its lead tied to a post, wagging
      Art.dog(A(now), e.x, e.y, DOG_COLS[e.i % DOG_COLS.length]!, false, now / 1000, e.x > me.x ? -1 : 1, 1.15);
      const [bx, by] = sx(e.x, e.y, 0.4);
      hitY = by; if (!e.done) bubble(bx, by - TH * 1.1, "♥");
    } else if (e.kind === "puddle") {
      const [px, py] = sx(e.x, e.y);
      ctx.fillStyle = "rgba(90,130,170,.55)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.5, TH * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(220,235,250,.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(px, py, TW * (0.2 + (now / 900 % 1) * 0.3), TH * (0.12 + (now / 900 % 1) * 0.18), 0, 0, Math.PI * 2); ctx.stroke();
    } else if (e.kind === "works" && drawObject(ctx, "props.barrier", e.x, e.y - 0.05, { TW, TH, ZH })) {
      drawObject(ctx, "props.cone", e.x - 0.75, e.y + 0.05, { TW, TH, ZH });
      drawObject(ctx, "props.cone", e.x + 0.75, e.y + 0.05, { TW, TH, ZH });
    } else if (e.kind === "works") {
      for (const dx of [-0.6, 0, 0.6]) {
        const [cx, cy] = sx(e.x + dx, e.y);
        ctx.fillStyle = "#e8692a"; ctx.beginPath(); ctx.moveTo(cx, cy - ZH * 0.55); ctx.lineTo(cx + TW * 0.1, cy); ctx.lineTo(cx - TW * 0.1, cy); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillRect(cx - TW * 0.05, cy - ZH * 0.32, TW * 0.1, ZH * 0.07);
      }
      box(ctx, { x: e.x - 0.7, y: e.y - 0.04, w: 1.4, d: 0.08, h: 0.12, z: 0.45, top: "#f0c020", side: "#d0a010", front: "#b08a10" } as Thing);
    } else if (e.kind === "pigeons") {
      if (!e.flyAt && Math.abs(e.x - me.x) < 1.5) e.flyAt = now;
      const t = e.flyAt ? (now - e.flyAt) / 1000 : 0;
      for (let k = 0; k < 6; k++) {
        const ox = (k - 2.5) * 0.22, oy = (k % 3) * 0.14 - 0.14;
        Art.pigeon(A(now), e.x + ox + t * 1.8 * (k % 2 ? 1 : -0.6), e.y + oy - t * 0.6, t * (1.6 + k * 0.25), t ? now / 1000 + k : 0, k % 2 ? 1 : -1,
          !t && Math.sin(now / 300 + k * 1.7) > 0.6);
      }
    }
    if (near) {   // a ring: tap me
      ctx.strokeStyle = `rgba(232,207,122,${0.5 + 0.5 * Math.sin(now / 250)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(ex, ey, TW * 0.42, TH * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (!e.done && (PAYS.has(e.kind) || e.kind === "busker" || e.kind === "pigeons")) hits.push({ e, x: ex, y: hitY, r });
  }
  // a vehicle on the road (moving) or parked at the kerb
  const CARS = ["vehicles.sedan", "vehicles.suv", "vehicles.pickup"];
  const carArt = (kind: string, spr: number, col: string): string =>
    kind === "taxi" ? "vehicles.taxi" : kind === "van" ? "vehicles.van" : kind === "bus" ? (spr ? "vehicles.box_truck" : "vehicles.ambulance")
      : CARS[(col.charCodeAt(2) + spr) % CARS.length]!;
  // the street's cars (carsprites.ts, the Garage pack's volume sheets): cars and taxis, either way along the street
  const PIC_L = 4.2, PIC_W = 1.8;   // (a touch under a real sedan: the pictures are chunky cartoon cars)
  const BIKE_L = 1.7, BIKE_W = 0.6;
  // (a car's model by its seed: the same car each frame; a taxi is the taxi)
  const picFor = (kind: string, seed: number, dir: number): string | null =>
    kind === "taxi" ? pickCar(dir > 0 ? "lr" : "ul", 0, "taxi") : kind === "car" ? pickCar(dir > 0 ? "lr" : "ul", Math.imul(seed + 1, 2654435761) >>> 7) : null;
  const carLen = (kind: string, spr: number, col: string): number => {
    if (kind === "bike") return BIKE_L;
    if (kind === "car" || kind === "taxi") return PIC_L;
    const id = carArt(kind, spr, col);
    return sharp(id) ? objectDef(id)!.footprint[0] : (kind === "bus" ? 3.4 : kind === "van" ? 2.1 : 1.75) * VK;
  };
  const vbox = (kind: string, spr: number, col: string): [number, number] => {
    const d = objectDef(carArt(kind, spr, col));
    if (kind === "bike") return [BIKE_L, BIKE_W];
    if (kind === "car" || kind === "taxi") return [PIC_L, PIC_W];
    return d && sharp(carArt(kind, spr, col)) ? [d.footprint[0], d.footprint[1]] : [carLen(kind, spr, col), 0.95 * VK];
  };
  // the traffic's drivers and cyclists (rideArt.ts): the wardrobe's rig, each in their own clothes from the catalogue
  // (the same person for the same car); only the white sedan and the bicycle are fitted with one: the other cars
  // drive by with nobody seen at the wheel, as traffic does. A driver holds the wheel straight (the traffic keeps to
  // its lane), so each is a kept picture (rideArt.ts keptSprite). A draw that fails turns the riders off for the trip.
  let trafficRiders = true, ridersDrawn = 0;
  const driverLook = (id: number): RideLook | null => houseLook(`walk:${w.seed}:car:${id}`, "civilian", (w.seed ^ Math.imul(id + 1, 2654435761)) >>> 0);
  function trafficRider(draw: (api: NonNullable<ReturnType<typeof ridesNow>>, look: RideLook) => boolean, id: number): boolean {
    const api = ridesNow(), look = trafficRiders && api ? driverLook(id) : null;
    if (!api || !look) return false;
    ctx.save();
    try { if (draw(api, look)) { ridersDrawn++; return true; } trafficRiders = false; }
    catch { trafficRiders = false; }
    finally { ctx.restore(); }
    return false;
  }
  // a cyclist in the traffic, its ground point at (x, y), as tall as the player on a bike
  function cyclist(c: Car, x: number, y: number, now: number): void {
    const [bx, by] = sx(x, y), row = c.dir > 0 ? 1 : 5, kb = ZH * PLAYER_HEIGHT * 1.02 / 235;
    const step = Math.floor(c.pedal * 12) % 12;   // (12 steps a turn of the pedals)
    if (trafficRider((api, look) => keptSprite(ctx, `bike:${c.id}:${row}:${step}`, bx, by, kb, bikeBox, (g, gx, gy, k) => api.drawBike(g, look, row, gx, gy, k, step / 12)), c.id)) return;
    // (until the rig is in, or without it: the bicycle on its own, its rider walking it)
    drawSheet(ctx, "bicycle", row, bx, by, 1.035 * kb / (sheetScale("bicycle") ?? 1.77));
    void now;
  }
  function vehicle(x: number, y: number, dir: number, kind: string, col: string, moving: boolean, spr: number, now: number, driver?: number, seed = 0): void {
    const pic = picFor(kind, seed, dir);
    // (a white sedan on the move: its driver at the wheel, in its own cabin, in the car's place)
    const fitted = pic && moving && driver !== undefined && carInfo(pic)?.sheet === "sedan";
    if (pic && drawCar(ctx, pic, x - PIC_L / 2, y - PIC_W / 2, x + PIC_L / 2, y + PIC_W / 2, 0, 1, fitted
      ? (gx, gy, k, row) => trafficRider((api, look) => keptSprite(ctx, `car:${driver}:${row}`, gx, gy, k / SEDAN_FIT, sedanBox, (g, x2, y2, kk) => api.drawSedan(g, look, row, x2, y2, kk, 0, false)), driver!)
      : undefined)) return;
    const id = carArt(kind, spr, col), d = objectDef(id);
    if (d && sharp(id) && drawObject(ctx, id, x, y, { TW, TH, ZH }, { row: dir > 0 ? 1 : 5 })) {   // centred on its lane, either way
      return;
    }
    // drawn, as a model at 1:VK (its y is the lane-side edge of a 0.95-wide car)
    // (a street car's roof is 1.32 of its units up: made 1.5 m, beside the 1.75 m people, its length kept)
    scaled(VK, () => Art.vehicle(A(now), x / VK, y / VK - 0.475, dir, kind as Art.VehicleKind, col, moving), 1.5 / (1.32 * VK));
  }
  function bubble(x: number, y: number, t: string): void {
    ctx.font = `700 ${fpx(Math.max(12, TH * 0.42))}px system-ui, sans-serif`;
    const w2 = ctx.measureText(t).width + 14, h2 = Math.max(20, TH * 0.62);
    ctx.fillStyle = "rgba(14,16,20,.88)"; ctx.beginPath(); ctx.roundRect(x - w2 / 2, y - h2, w2, h2, h2 / 2); ctx.fill();
    ctx.strokeStyle = "#c9a84a"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#f2ead8"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(t, x, y - h2 / 2 + 0.5);
  }
  function weather(now: number): void {
    if (w.weather === "rain") {
      ctx.strokeStyle = "rgba(200,215,235,.45)"; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 140; k++) {
        const x = ((k * 97 + now * 0.35) % (W + 60)) - 30, y = ((k * 53 + now * 0.9) % (H + 40)) - 20;
        ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 12);
      }
      ctx.stroke();
    } else if (w.weather === "fog") {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(220,224,230,.65)"); g.addColorStop(0.5, "rgba(220,224,230,.25)"); g.addColorStop(1, "rgba(220,224,230,.45)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    const atmospheric = ctx.createLinearGradient(0, 0, W * 0.42, H);
    atmospheric.addColorStop(0, night ? "#12244d6e" : dusk ? "#e9956152" : "#fbe6bf33");
    atmospheric.addColorStop(0.57, night ? "#0e1d4057" : dusk ? "#5428401d" : "#d8deee03");
    atmospheric.addColorStop(1, night ? "#050e26a3" : dusk ? "#1320404d" : "#12233a26");
    ctx.fillStyle = atmospheric; ctx.fillRect(0, 0, W, H);
  }

  // ---- walking: where one can stand, what is in the way
  const SOLID = new Set(["lamp", "tree", "bin", "hydrant", "bench", "meter", "stop", "booth", "signpost", "tlight", "stopsign", "planter", "news", "rack", "oneway"]);
  function free(x: number, y: number): boolean {
    if (x < -20 || x > L + 20) return false;
    const near = y >= Y_WALL + 0.3 && y <= Y_KERB - 0.15, far = y >= Y_ROAD1 + 0.15 && y <= Y_FAR - 0.25;
    const road = y > Y_KERB - 0.15 && y < Y_ROAD1 + 0.15 && crossings.some((c) => Math.abs(x - c) < 1.8);
    if (!near && !far && !road) return false;
    for (const pp of props) {
      if (!SOLID.has(pp.kind) || Math.abs(pp.x - x) > 3) continue;
      const id = propArt(pp), fp = id && sharp(id) ? objectDef(id)?.footprint : null;
      const hw = (fp ? fp[0] / 2 : pp.kind === "stop" ? 1.3 * FK : pp.kind === "bench" ? 0.5 * SK : 0.15) + 0.2;
      const hd = (fp ? fp[1] / 2 : pp.kind === "stop" ? 0.4 * FK : pp.kind === "bench" ? 0.15 * SK : 0.15) + 0.2;
      if (Math.abs(pp.x - x) < hw && Math.abs(pp.y - y) < hd) return false;
    }
    for (const e of evs) if ((e.kind === "works" || e.kind === "bin") && Math.abs(e.x - x) < (e.kind === "works" ? 1 : 0.75) && Math.abs(e.y - y) < 0.5) return false;
    return true;
  }
  const PED_LINES = ["Nice day for it.", "Mind the puddles!", "You're not from round here, are you?", "Have you tried the bakery? Best rolls in town.",
    "Busy today.", "Sorry, can't stop!", "Lovely dog, isn't it?", "They're digging up the road again.", "Evening!", "Watch your wallet round here."];
  function turn(dx: number, dy: number): void {
    const r = dir8(dx - dy, (dx + dy) / 2);   // the step on the screen (2:1)
    if (r !== null) { me.row = r; me.face = sideOfRow(r, me.face); }
  }
  const down = (...codes: string[]): number => (codes.some((c) => pressed.has(c)) ? 1 : 0);
  function move(dt: number): void {
    // the screen direction (as the other modes): right/left and up/down on the screen, turned into the street's metres
    let sx = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"), sy = down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp");
    if (stick) { sx = stick.x; sy = stick.y; }
    const mag = Math.hypot(sx, sy);
    me.moving = mag > 0.15;
    me.running = me.moving && (!!down("ShiftLeft", "ShiftRight") || !!stick?.run);
    if (!me.moving) return;
    // a step on the 2:1 screen (u = x - y, v = (x + y) / 2) back to the ground: x = (u + 2v) / 2, y = (2v - u) / 2
    let dx = (sx + 2 * sy) / 2, dy = (2 * sy - sx) / 2;
    const n = Math.hypot(dx, dy) || 1;
    const speed = (me.running ? RUN : WALK) * Math.min(1, mag);
    dx = dx / n * speed * dt; dy = dy / n * speed * dt;
    turn(dx, dy);
    // slide along what is in the way (each axis on its own), as in the yard
    const ox = me.x, oy = me.y;
    // (and round a thin post or a bench: the step turned a little either way, so one slips past instead of sticking)
    for (const a of [0, 0.6, -0.6, 1.1, -1.1, 1.57, -1.57, 1.95, -1.95]) {
      const c = Math.cos(a), si = Math.sin(a), tx = dx * c - dy * si, ty = dx * si + dy * c, k = a ? 0.85 : 1;
      if (free(me.x + tx * k, me.y + ty * k)) { me.x += tx * k; me.y += ty * k; break; }
      if (!a && free(me.x + dx, me.y) && Math.abs(dx) > Math.abs(dy) * 0.5) { me.x += dx; break; }
      if (!a && free(me.x, me.y + dy) && Math.abs(dy) > Math.abs(dx) * 0.5) { me.y += dy; break; }
    }
    const travelled = Math.hypot(me.x - ox, me.y - oy);
    me.walked += travelled * (me.running ? 1.15 : 1);
    playerCycle += travelled / (me.running ? 3.36 : 1.28);
    if (me.x === ox && me.y === oy) me.moving = false;
  }

  // ---- riding: the vehicle on the road, steered toward where the keys (or the stick) point on the screen
  // its footprint on the ground, as a box along the street or across it (by its heading)
  // (the box round it turned: continuous as it turns)
  const vehBox = (x: number, y: number, head = veh.head): [number, number, number, number] => {
    const c = Math.abs(Math.cos(head)), si = Math.abs(Math.sin(head));
    const hx = (c * VEH.len + si * VEH.wid) / 2, hy = (si * VEH.len + c * VEH.wid) / 2;
    return [x - hx, x + hx, y - hy, y + hy];
  };
  // how far a footprint is over the kerbs (a car starts nosed out of its bay, over the kerb: it may only get better)
  const overKerb = (b0: number, b1: number): number => Math.max(0, Y_ROAD0 + 0.15 - b0) + Math.max(0, b1 - (Y_ROAD1 - 0.15));
  // what a vehicle may not drive into: the kerbs, the parked cars, the traffic (its footprint at x, y)
  function rideFree(x: number, y: number): boolean {
    const [a0, a1, b0, b1] = vehBox(x, y), [, , c0, c1] = vehBox(me.x, me.y);
    if (a0 < -20 || a1 > L + 20 || overKerb(b0, b1) > overKerb(c0, c1) + 1e-6) return false;
    const hit = (cx: number, cy: number, len: number, wd: number): boolean => a1 > cx - len / 2 && a0 < cx + len / 2 && b1 > cy - wd / 2 && b0 < cy + wd / 2;
    for (const pc of parked) if (Math.abs(pc.x - x) < 8 && hit(pc.x, Y_PARK, ...vbox(pc.kind, 0, pc.col))) return false;
    for (const c of cars) if (Math.abs(c.x - x) < 10 && hit(c.x, laneY(c), ...vbox(c.kind, c.spr, c.col))) return false;
    return true;
  }
  // (getting in waits for its picture: 4 s at most)
  const entering = (now: number): boolean => ride === "car" && (veh.enterAt ? now - veh.enterAt < ENTER_FRAMES / ENTER_FPS * 1000 + 150 : now - recv < 4000);
  function rideMove(dt: number, now: number): void {
    if (!ride) return;
    if (veh.exitAt || entering(now)) { veh.v = 0; me.moving = false; return; }
    // the keys steer by the road: D on down the street, A back, W and S across it (to the shops' side and the far side);
    // the drag stick by the screen, as walking does (the screen's step turned into metres)
    let gx = down("KeyD", "ArrowRight") - down("KeyA", "ArrowLeft"), gy = down("KeyS", "ArrowDown") - down("KeyW", "ArrowUp");
    if (stick) { gx = (stick.x + 2 * stick.y) / 2; gy = (2 * stick.y - stick.x) / 2; }
    const mag = Math.min(1, Math.hypot(gx, gy)), boost = !!down("ShiftLeft", "ShiftRight") || !!stick?.run;
    if (mag > 0.15) {
      const want = Math.atan2(gy, gx);
      let diff = want - veh.head;
      while (diff > Math.PI) diff -= 2 * Math.PI;
      while (diff < -Math.PI) diff += 2 * Math.PI;
      // pointing back the way it goes: brake (and once stopped, back up); else steer that way and go
      if (Math.abs(diff) > 2.3) veh.v = veh.v > 0.3 ? Math.max(0, veh.v - VEH.brake * dt) : Math.max(-3, veh.v - VEH.acc * 0.6 * dt);
      else {
        // (a car turns with its speed, as a car does; a bike turns where it stands)
        const rate = VEH.turn * (ride === "car" ? Math.min(1, 0.45 + Math.abs(veh.v) / 5) : 1);
        veh.head += Math.max(-rate * dt, Math.min(rate * dt, diff));
        const top = (boost ? VEH.boost : VEH.top) * mag * Math.max(0.35, Math.cos(diff));
        veh.v = veh.v < top ? Math.min(top, veh.v + VEH.acc * dt) : Math.max(top, veh.v - VEH.brake * 0.5 * dt);
      }
    } else veh.v = Math.sign(veh.v) * Math.max(0, Math.abs(veh.v) - VEH.brake * 0.45 * dt);   // rolling to a stop
    const dx = Math.cos(veh.head) * veh.v * dt, dy = Math.sin(veh.head) * veh.v * dt;
    const ox = me.x, oy = me.y;
    if (rideFree(me.x + dx, me.y + dy)) { me.x += dx; me.y += dy; }
    else if (rideFree(me.x + dx, me.y)) { me.x += dx; veh.head *= 0.9; }   // (scraping along the kerb: straightens up)
    else {
      if (Math.abs(veh.v) > 2.5 && now - veh.bumpAt > 1200) { veh.bumpAt = now; bumps++; score(); say(ride === "car" ? "Whoa!" : "Oof!"); }
      veh.v = 0;
    }
    const d = Math.hypot(me.x - ox, me.y - oy);
    me.walked += d; veh.pedal += d / 2.1;   // (a turn of the pedals: about 2 m)
    me.moving = d > 1e-4;
    // the picture's direction: the heading as a step on the 2:1 screen
    const r = dir8(Math.cos(veh.head) - Math.sin(veh.head), (Math.cos(veh.head) + Math.sin(veh.head)) / 2);
    if (r !== null) me.row = r;
  }

  // Without the rig (it did not load in time, or a draw failed): the vehicle empty, and the player's character beside
  // it: walking up to the driver's door and gone in as the door would close (and back out on arrival), or walking
  // the bike. (No baked people: everyone is the rig, or the plain character until it is in.)
  const emptySedan = (row: number, mx: number, my: number, k: number): boolean => drawSheet(ctx, "sedan", row, mx, my, k * SEDAN_FIT);
  function besideCar(now: number, f: number): void {
    // the driver's door is on the car's near side (heading SW, row 7: toward the camera's right): from 2 m out to the
    // door, facing it, and gone in (faded) over the last quarter of the frames
    const t = Math.max(0, Math.min(1, f / (ENTER_FRAMES - 1)));
    const out = 1.2 + 0.9 * (1 - t), ax = Math.cos(veh.head), ay = Math.sin(veh.head);
    const px = me.x + ay * out + ax * 0.3, py = me.y - ax * out + ay * 0.3;
    ctx.save();
    ctx.globalAlpha *= 1 - Math.max(0, (t - 0.75) / 0.25);
    person(px, py, mySpr, t > 0.02 && t < 0.9, 1, f * 0.25, now, 1, 5, me);
    ctx.restore();
  }
  // the player's car or bike (rideArt.ts), its ground point where the player is: getting in, then at the wheel
  function rideArt(now: number): void {
    const [mx, my] = sx(me.x, me.y);
    // a soft shadow on the road under it, and the gold ring that marks the player
    ctx.save();
    ctx.globalAlpha = 0.28; ctx.fillStyle = "#000";
    const rw = ride === "car" ? TW * 1.2 : TW * 0.45;
    ctx.beginPath(); ctx.ellipse(mx, my, rw, rw * 0.42, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
    ctx.strokeStyle = "rgba(232,207,122,.75)"; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.ellipse(mx, my, rw * 1.08, rw * 0.46, 0, 0, Math.PI * 2); ctx.stroke();
    let drawn = false;
    if (ride === "car") {
      const k = carScale(TW, VEH.len);
      // getting in (the frame), or out (backwards); the empty car and the character at its door without the rig
      const door = (f: number): boolean => rider?.drawEnter(ctx, f, mx, my, k) || (emptySedan(7, mx, my, k) && (besideCar(now, f), true));
      if (veh.exitAt) drawn = door(ENTER_FRAMES - 1 - (now - veh.exitAt) / 1000 * ENTER_FPS);
      else if (entering(now)) {
        if (!veh.enterAt) { if (door(0)) { veh.enterAt = now + 450; drawn = true; } }
        else drawn = door(Math.max(0, (now - veh.enterAt) / 1000 * ENTER_FPS));
      }
      if (!drawn) drawn = !!rider?.drawSedan(ctx, me.row, mx, my, k, now / 1000, me.moving) || emptySedan(me.row, mx, my, k);
      if (!drawn) vehicle(me.x, me.y, Math.cos(veh.head) >= 0 ? 1 : -1, "car", "#ecf0f1", me.moving, 0, now);   // (until the pictures load)
    } else {
      // the bike's rider stands about as tall as the people on the pavement (the old sheet's 235 px figure); the
      // pedals turn with the distance ridden (and stay where they are when it stops)
      const kb = ZH * PLAYER_HEIGHT * 1.02 / 235;
      drawn = !!rider?.drawBike(ctx, me.row, mx, my, kb, veh.pedal);
      if (!drawn) {
        // the bike on its own, and the player walking it beside
        drawSheet(ctx, "bicycle", me.row, mx, my, 1.035 * kb / (sheetScale("bicycle") ?? 1.77));
        const sd = (me.row + 2) % 8 < 4 ? 0.55 : -0.55;
        person(me.x - Math.sin(veh.head) * sd, me.y + Math.cos(veh.head) * sd, mySpr, me.moving, me.face, me.walked, now, 1, me.row, me);
      }
    }
    const [tx, ty] = sx(me.x, me.y, (ride === "car" ? 2.7 : 2.0) + Math.sin(now / 300) * 0.05);
    ctx.fillStyle = "#e8cf7a"; ctx.beginPath(); ctx.moveTo(tx - 6, ty - 8); ctx.lineTo(tx + 6, ty - 8); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill();
  }

  function frame(now: number): void {
    if (!alive) return;
    const dt = Math.min(0.1, (now - last) / 1000);   // (a slow frame still moves the player the right distance)
    last = now;
    const p = progress();
    if (ride) rideMove(dt, now); else move(dt);
    // traffic and passers-by, made as the view moves along
    spawn(dt);
    // each car keeps its distance from the one ahead in its lane (slowing to its pace)
    for (const c of cars) {
      let gap = Infinity, ahead: Car | null = null;
      for (const o of cars) {
        if (o === c || o.dir !== c.dir || o.spr % 2 !== c.spr % 2) continue;   // the car ahead in the same lane
        const d = (o.x - c.x) * c.dir;
        if (d > 0 && d < gap) { gap = d; ahead = o; }
      }
      const need = (carLen(c.kind, c.spr, c.col) + (ahead ? carLen(ahead.kind, ahead.spr, ahead.col) : 0)) / 2 + 2;   // 2 m bumper to bumper
      let v = ahead && gap < need + 4 ? Math.min(c.speed, gap < need ? 0 : ahead.speed) : c.speed;
      // the player's car or bike in its lane, ahead of it: it waits behind (or slows to its pace)
      if (ride) {
        const [a0, a1, b0, b1] = vehBox(me.x, me.y), ly = laneY(c), wd = vbox(c.kind, c.spr, c.col)[1] / 2;
        const d = (c.dir > 0 ? a0 : -a1) - c.dir * c.x - carLen(c.kind, c.spr, c.col) / 2;   // its nose to the vehicle's tail
        if (b1 > ly - wd && b0 < ly + wd && d > -1 && d < 8) v = Math.min(v, d < 2 ? 0 : Math.max(0, veh.v * c.dir));
      }
      // at a red (or amber) light, or for the player on the crossing, stop before it
      const onRoad = !ride && me.y > Y_KERB && me.y < Y_ROAD1;
      for (const cx of crossings) {
        if (!(lights && roadLight(now) !== "green") && !(onRoad && Math.abs(me.x - cx) < 3)) continue;
        const half = carLen(c.kind, c.spr, c.col) / 2, stopAt = cx - c.dir * 3, d = (stopAt - c.x) * c.dir;   // its nose 3 m short
        if (d > 0 && d < half + 6) v = Math.min(v, Math.max(0, d - half) * 1.5);
      }
      c.x += c.dir * v * dt;
      if (c.kind === "bike") c.pedal += v * dt / 2.1;   // (a turn of the pedals: about 2 m, as the player's)
    }
    for (const q of peds) {
      if (now <= q.stopUntil) continue;
      q.x += q.dir * q.speed * dt; q.walked += q.speed * dt;
      if (q.sprK === SHOPPER && Math.random() < dt * 0.12) { q.stopUntil = now + 1800 + Math.random() * 2600; q.shop = true; }   // a look in a window
    }
    for (let k = cars.length - 1; k >= 0; k--) if (Math.abs(cars[k]!.x - me.x) > 46 / Math.min(1, zoom)) cars.splice(k, 1);
    for (let k = peds.length - 1; k >= 0; k--) if (peds[k]!.x < me.x - 26 / Math.min(1, zoom) || peds[k]!.x > me.x + 40 / Math.min(1, zoom)) peds.splice(k, 1);
    // a puddle walked through splashes (once); walked round, it counts as dodged once the player is past it
    for (const e of evs) {
      if (e.hit || e.kind !== "puddle") continue;
      if (Math.abs(e.x - me.x) < 0.6 && Math.abs(e.y - me.y) < 0.45) { e.hit = true; bumps++; say("Splash!"); score(); }
      else if (me.x > e.x + 1 && Math.abs(e.y - me.y) < 3) { e.hit = true; dodged++; score(); }
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera(dt);
    sky();
    const span = Math.max(14, (W + H * 2) / TW + 6), x0 = me.x - span, x1 = me.x + span;   // (more of the street when zoomed out)
    ground(x0, x1);
    // puddles first (on the ground), then everything standing, back to front
    hits.length = 0;
    for (const e of evs) if (e.kind === "puddle" && e.x > x0 && e.x < x1) eventArt(e, now);
    // the buildings: left to right (side by side along x, the one further along is nearer)
    for (const b of blds) if (b.x + b.w > x0 - 20 && b.x < x1 + 20) building(b);
    // Everything standing, in depth order: each has its footprint on the ground (x0..x1 along, y0..y1 across); one is
    // drawn before another when it ends before the other begins in x or y (it stands behind), as in the rooms. Only
    // things whose pictures can overlap on the screen are compared; ties keep the nearer-is-later order.
    type It = { x0: number; x1: number; y0: number; y1: number; d: () => void };
    const items: It[] = [];
    const add = (x0: number, x1: number, y0: number, y1: number, d: () => void): void => { items.push({ x0, x1, y0, y1, d }); };
    for (const pp of props) if (pp.x > x0 - 12 && pp.x < x1 + 12) {
      const fp = propArt(pp) && sharp(propArt(pp)) ? objectDef(propArt(pp)!)?.footprint : null;
      const [hw, hd] = fp ? [fp[0] / 2, fp[1] / 2] : pp.kind === "stop" ? [1.3 * FK, 0.4 * FK] : pp.kind === "bench" ? [0.5 * SK, 0.15 * SK] : pp.kind === "booth" ? [0.3 * SK, 0.3 * SK] : pp.kind === "planter" || pp.kind === "rack" ? [0.4 * SK, 0.15 * SK] : [0.15, 0.15];
      add(pp.x - hw, pp.x + hw, pp.y - hd, pp.y + hd, () => {
        // things in front of the character (a tree on the kerb) fade, so it is never hidden
        const fade = pp.y > me.y && pp.y < Y_ROAD0 && Math.abs(pp.x - me.x) < 2 && (pp.kind === "tree" || pp.kind === "lamp" || pp.kind === "stop" || pp.kind === "tlight" || pp.kind === "signpost");
        if (fade) ctx.globalAlpha = 0.35;
        prop(pp, now);
        ctx.globalAlpha = 1;
      });
    }
    for (const e of evs) if (e.kind !== "puddle" && e.x > x0 - 2 && e.x < x1) {
      const hw = e.kind === "works" ? 0.9 : e.kind === "bin" ? 0.65 : e.kind === "pigeons" ? 0.6 : 0.22;
      add(e.x - hw, e.x + hw, e.y - 0.2, e.y + 0.2, () => eventArt(e, now));
    }
    for (const q of peds) {
      add(q.x - 0.18, q.x + 0.18, q.y - 0.18, q.y + 0.18, () => {
        // (stopped: facing the player who spoke to them, or the shop window they are looking in)
        person(q.x, q.y, pedSprites[q.sprK] ?? null, now > q.stopUntil, q.dir > 0 ? 0 : 1, q.walked, now, 1, now > q.stopUntil ? (q.dir > 0 ? 1 : 5) : q.shop ? 3 : 0, q);
        const [qx, qy] = sx(q.x, q.y), hh = ZH * PLAYER_HEIGHT;
        q.hit = [qx - hh * 0.25, qy - hh, hh * 0.5, hh];
        if (q.said && now - q.saidAt < 3200) { const [bx, by] = sx(q.x, q.y, 2.3); bubble(bx, by, q.said); }
        if (q.umbrella) {
          const [ux, uy] = sx(q.x, q.y, 2.15);
          ctx.fillStyle = q.umbrella; ctx.beginPath(); ctx.ellipse(ux, uy, TW * 0.34, TH * 0.3, 0, Math.PI, 0); ctx.fill();
          ctx.strokeStyle = shade(q.umbrella, -0.3); ctx.lineWidth = 1; ctx.stroke();
          line(ctx, [[ux, uy], sx(q.x, q.y, 1.3)], "#333", 1.2);
        }
      });
      if (q.dog) {   // walked on a lead, a little behind and toward the kerb
        const dx = q.x - q.dir * 0.8, dy = q.y + 0.35;
        add(dx - 0.25, dx + 0.25, dy - 0.1, dy + 0.1, () => {
          Art.dog(A(now), dx, dy, q.dog!, true, q.walked, q.dir, 0.75);
          const [cx, cy] = Art.dogCollar(A(now), dx, dy, q.dir, 0.75), [hx, hy] = sx(q.x, q.y + 0.05, 0.8);
          ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo((hx + cx) / 2, Math.max(hy, cy) + 6, cx, cy); ctx.stroke();
        });
      }
    }
    // vehicles: their footprints from the art (vbox), centred on the parking lane or their traffic lane
    for (const pc of parked) if (pc.x > x0 - 12 && pc.x < x1 + 12) {
      const [len, wd] = vbox(pc.kind, 0, pc.col);
      const pd = (Math.floor(pc.x * 7) % 2) ? 1 : -1;   // parked either way round
      add(pc.x - len / 2, pc.x + len / 2, Y_PARK - wd / 2, Y_PARK + wd / 2, () => {
        if (pc.wreck && drawWreck(ctx, pc.wreck, pd > 0 ? 1 : 5, ...sx(pc.x, Y_PARK), carScale(TW, PIC_L) * SEDAN_FIT, now / 1000)) return;
        vehicle(pc.x, Y_PARK, pd, pc.kind, pc.col, false, 0, now, undefined, Math.floor(pc.x * 13));
      });
    }
    for (const c of cars) {
      const [len, wd] = vbox(c.kind, c.spr, c.col), y = laneY(c);   // the near lane +x, the far lane -x
      add(c.x - len / 2, c.x + len / 2, y - wd / 2, y + wd / 2, () => c.kind === "bike" ? cyclist(c, c.x, y, now) : vehicle(c.x, y, c.dir, c.kind, c.col, true, c.spr, now, c.id, c.id));
    }
    if (ride) {
      const [b0x, b1x, b0y, b1y] = vehBox(me.x, me.y);
      add(b0x, b1x, b0y, b1y, () => rideArt(now));
    } else add(me.x - 0.2, me.x + 0.2, me.y - 0.2, me.y + 0.2, () => {
      // the player: a gold ring at the feet and a marker overhead, so they stand out in a crowd
      const [mx, my] = sx(me.x, me.y);
      ctx.strokeStyle = "rgba(232,207,122,.9)"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(mx, my, TW * 0.3, TH * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
      person(me.x, me.y, mySpr, me.moving, me.face, me.walked, now, 1, me.row, me);
      const [tx, ty] = sx(me.x, me.y, 2.05 + Math.sin(now / 300) * 0.05);
      ctx.fillStyle = "#e8cf7a"; ctx.beginPath(); ctx.moveTo(tx - 6, ty - 8); ctx.lineTo(tx + 6, ty - 8); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill();
    });
    ridersDrawn = 0;
    for (const it of depthOrder(items)) it.d();
    weather(now);
    if (said && now - saidAt < 2200) { const [bx, by] = sx(me.x, me.y, ride === "car" ? 2.2 : 2.4); bubble(bx, by, said); }
    // what is in reach: the E prompt (tap it on a touch screen)
    near = ride ? null : nearest();
    const ptxt = near ? (near.kind === "ped" ? "Talk" : LABEL[near.e.kind] ?? "Use") : "";
    if (promptEl.dataset.t !== ptxt) { promptEl.dataset.t = ptxt; promptEl.innerHTML = ptxt ? `<kbd>E</kbd> ${esc(ptxt)}` : ""; promptEl.hidden = !ptxt; }
    if (stick) {   // the drag stick
      const m = Math.max(1, Math.hypot(stick.x, stick.y));
      ctx.fillStyle = "rgba(7,4,17,.37)"; ctx.strokeStyle = "rgba(255,239,196,.54)"; ctx.lineWidth = 1.8;
      ctx.beginPath(); ctx.arc(stick.ox, stick.oy, 48, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = "rgba(255,241,204,.7)"; ctx.strokeStyle = "#fff"; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.arc(stick.ox + 32 * stick.x / m, stick.oy + 32 * stick.y / m, 20, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    // the street sign and the bar
    const st = w.streets.length ? w.streets[Math.min(w.streets.length - 1, Math.floor(p * w.streets.length))]! : "";
    const sign = root.querySelector<HTMLElement>("#wg-sign")!;
    if (sign.textContent !== st) { sign.textContent = st; sign.hidden = !st; }
    root.querySelector<HTMLElement>("#wg-bar")!.style.width = (p * 100).toFixed(1) + "%";
    const left = Math.max(0, (arrive - now) / 1000);
    const clk = left > 0 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, "0")}` : "Here";
    const clockEl = root.querySelector<HTMLElement>("#wg-clock")!;
    if (clockEl.textContent !== clk) clockEl.textContent = clk;
    const line2 = left > 0 ? `${left >= 60 ? Math.ceil(left / 60) + " min" : Math.ceil(left) + " s"} to go` : "You're here!";
    if (!sub.dataset.left || sub.dataset.left !== line2) { sub.dataset.left = line2; sub.textContent = `${style.name} · ${night ? "night" : dusk ? "dusk" : "day"}${w.weather !== "clear" ? " · " + w.weather : ""}`; }
    // stage hooks for tests
    if (Math.floor(now / 150) !== Math.floor((now - dt * 1000) / 150)) {
      stage.dataset.events = JSON.stringify(hits.map((hh) => ({ i: hh.e.i, kind: hh.e.kind, x: Math.round(hh.x), y: Math.round(hh.y) })));
      const [msx, msy] = sx(me.x, me.y);
      stage.dataset.me = JSON.stringify({ x: +me.x.toFixed(2), y: +me.y.toFixed(2), sx: Math.round(msx), sy: Math.round(msy), p: +p.toFixed(3), walking: me.moving, near: near ? (near.kind === "ev" ? near.e.kind : "person") : null,
        ride, speed: +veh.v.toFixed(1), row: me.row, entering: entering(now) });
      // (for tests: where on the screen a spot 8 m further along the pavement is)
      const [ax, ay] = sx(me.x + 8, LANE.right);
      stage.dataset.ahead = JSON.stringify({ x: Math.round(ax), y: Math.round(ay) });
      if (!stage.dataset.wrecks) stage.dataset.wrecks = wreckAt();
      // (and the traffic: its kinds, and how many drivers and cyclists the rig drew in this frame)
      stage.dataset.traffic = JSON.stringify({ kinds: cars.map((c) => c.kind), near: cars.filter((c) => Math.abs(c.x - me.x) < 9).map((c) => c.kind), riders: ridersDrawn, on: trafficRiders });
    }
    if (p >= 1) {
      if (!arrivedAt) {
        arrivedAt = now; say("Made it!"); toast(`You arrived at ${w.to}.`);
        if (ride === "car" && !entering(now)) { veh.exitAt = now; veh.v = 0; me.row = 7; }   // getting out (the getting in, backwards)
      }
      else if (now - arrivedAt > 2500) { close(); return; }
    }
    raf = requestAnimationFrame(frame);
  }
  if (!riderReady) raf = requestAnimationFrame(frame);
  else {
    // (the loading wait counts toward the four seconds getting in may take, and the trip's clock runs on)
    const loading = document.createElement("div");
    loading.className = "wg-toast show";
    loading.textContent = "Loading rider…";
    stage.append(loading);
    void riderReady.then((r) => {
      loading.remove();
      if (!alive) return;
      rider = r;
      stage.dataset.rider = r ? "live" : "empty";
      last = performance.now();
      raf = requestAnimationFrame(frame);
    });
  }

  function close(): void {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    document.removeEventListener("keydown", keys);
    document.removeEventListener("keyup", keyUp);
    window.removeEventListener("blur", keysOff);
    root.remove();
    open = null;
  }
  root.querySelector("#wg-close")!.addEventListener("click", close);
  open = { close, trip: w.trip };
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement("style");
  st.textContent = `
#walkgame { position: fixed; inset: 0; z-index: 60; background: #07090c; color: #f4f7fb; font: 14px/1.35 "Inter", "Segoe UI", system-ui, sans-serif;
  user-select: none; -webkit-user-select: none; overflow: hidden; touch-action: none; animation: wgIn .2s ease-out; }
@keyframes wgIn { from { opacity: 0; } }
#walkgame .wg-box, #walkgame .wg-stage { position: absolute; inset: 0; }
#walkgame .wg-stage canvas { position: absolute; inset: 0; display: block; }
#walkgame .wg-head { position: absolute; left: 0; right: 0; top: 0; z-index: 2; display: flex; align-items: center; gap: 12px; padding: 10px 14px;
  padding-top: calc(10px + env(safe-area-inset-top)); background: linear-gradient(rgba(8,10,14,.85), rgba(8,10,14,0)); }
#walkgame .wg-title { flex: 1 1 0; min-width: 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#walkgame .wg-title b { font-size: 16px; margin-right: 8px; } #walkgame .wg-title span { color: #dfe6ee; font-size: 13px; margin-right: 8px; }
#walkgame .wg-title small { color: #b9b2a2; font-size: 12px; }
#walkgame .wg-clock { flex: none; font: 800 22px ui-monospace, Menlo, monospace; padding: 3px 16px; }
#walkgame .wg-head::after { content: ""; flex: 1 1 0; }
#walkgame .wg-x { position: absolute; right: 14px; top: calc(10px + env(safe-area-inset-top)); width: 36px; height: 36px; border: 0; border-radius: 50%;
  background: rgba(255,255,255,.12); color: inherit; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
#walkgame .wg-keys, #walkgame .wg-touchkeys { position: absolute; left: 50%; top: calc(58px + env(safe-area-inset-top)); transform: translateX(-50%); z-index: 2; white-space: nowrap;
  font-size: 12px; color: #c9d1da; padding: 5px 12px; border-radius: 999px; }
#walkgame .wg-keys b { color: #fff; }
#walkgame .wg-touchkeys { display: none; }
#walkgame .wg-panel { position: absolute; right: 14px; top: calc(62px + env(safe-area-inset-top)); z-index: 2; width: 200px; padding: 10px 12px; border-radius: 16px; }
#walkgame .wg-panel > b { display: block; font-size: 14px; color: #9fe7e0; margin-bottom: 6px; }
#walkgame .wg-score { display: grid; grid-template-columns: 1fr auto; gap: 2px 8px; margin-top: 8px; font-size: 12px; color: #c9d1da; }
#walkgame .wg-score b { color: #5dff9a; text-align: right; }
#walkgame .wg-bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.1); overflow: hidden; }
#walkgame .wg-bar i { display: block; height: 100%; background: linear-gradient(90deg, #4fd1c5, #5dff9a); }
#walkgame .wg-sign { position: absolute; top: calc(62px + env(safe-area-inset-top)); left: 14px; z-index: 2; padding: 6px 12px; border-radius: 6px; background: #1f5f3a; color: #fff;
  font: 700 13px system-ui, sans-serif; border: 2px solid #e8efe8; box-shadow: 0 2px 8px rgba(0,0,0,.4); }
#walkgame .wg-sign[hidden] { display: none; }
#walkgame .wg-zoom { position: absolute; right: 14px; bottom: calc(14px + env(safe-area-inset-bottom)); z-index: 2; display: flex; flex-direction: column; border-radius: 14px; overflow: hidden; }
#walkgame .wg-zoom button { width: 42px; height: 40px; border: 0; background: none; color: #f4f7fb; font: 600 20px/1 system-ui, sans-serif; cursor: pointer; }
#walkgame .wg-zoom button + button { border-top: 1px solid rgba(255,255,255,.14); }
#walkgame .wg-zoom button:hover { background: rgba(255,255,255,.1); }
#walkgame .wg-prompt { position: absolute; left: 50%; bottom: calc(40px + env(safe-area-inset-bottom)); transform: translateX(-50%); z-index: 3; padding: 8px 18px;
  border-radius: 999px; font-weight: 700; cursor: pointer; white-space: nowrap; }
#walkgame .wg-prompt[hidden] { display: none; }
#walkgame kbd { display: inline-block; min-width: 18px; padding: 0 5px; margin-right: 6px; border-radius: 5px; background: #ffd27a; color: #17130a; font: 800 11px system-ui; text-align: center; }
#walkgame .wg-toast { position: absolute; left: 50%; bottom: calc(96px + env(safe-area-inset-bottom)); transform: translate(-50%, 20px); opacity: 0; z-index: 3; padding: 9px 16px;
  border-radius: 999px; background: rgba(20,23,29,.95); border: 1px solid #7fd39a; color: #c8f0d4; font-size: 14px; transition: .25s; pointer-events: none; }
#walkgame .wg-toast.show { opacity: 1; transform: translate(-50%, 0); }
#walkgame .wg-toast.bad { border-color: #ef8a7a; color: #f6c4ba; }
/* glass, as zombie mode's HUD */
#walkgame .wg-clock, #walkgame .wg-keys, #walkgame .wg-touchkeys, #walkgame .wg-panel, #walkgame .wg-zoom, #walkgame .wg-prompt {
  /* (no live blur: the street moves every frame, and a backdrop blur is redone each frame over it; frosted-looking
     solid glass instead, as zombie mode's HUD and the casino's vitals) */
  background: linear-gradient(160deg, rgba(40, 50, 64, .82), rgba(18, 24, 33, .86)); border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.12); }
#walkgame .wg-clock { border-radius: 999px; }
@media (hover: none) and (pointer: coarse) {
  #walkgame .wg-keys { display: none; } #walkgame .wg-touchkeys { display: block; }
  #walkgame .wg-prompt kbd { display: none; } #walkgame .wg-prompt::before { content: "👆 "; }
}
@media (max-width: 640px) {
  #walkgame .wg-head { padding: 6px 10px; gap: 8px; } #walkgame .wg-title span, #walkgame .wg-title small { display: none; } #walkgame .wg-title b { font-size: 14px; }
  #walkgame .wg-clock { font-size: 15px; padding: 2px 10px; }
  #walkgame .wg-panel { width: 140px; padding: 8px 10px; } #walkgame .wg-panel > b { font-size: 12px; }
  #walkgame .wg-touchkeys { top: auto; bottom: calc(90px + env(safe-area-inset-bottom)); font-size: 11px; }
}`;
  document.head.appendChild(st);
}
