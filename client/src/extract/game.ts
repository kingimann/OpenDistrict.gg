import { ItemFlight } from "./itemFlight.js";
import { THROW, throwable, throwSpec } from "./throwables.js";
import type { HandsState, Selected } from "../inventory.js";
import { drawJump } from "./jumpPose.js";
import { warmBaseJump } from "./baseJump.js";
import { HandActions, requestThrow, type ThrowRequest } from "./handActions.js";
import { drawHands, warmHands, handReady, type HandPose } from "./handSheets.js";
import { proneMuzzle } from "./proneArms.js";
import { Blend } from "../blend.js";
import { flashOffset } from "./muzzle.js";
import { cast, pool, actorShadow, hazard, panes, packingCrate } from "./sceneDepth.js";
import { PLATE, PLATE_W, PLATE_D, PLATE_SPOTS, plateColliders, plateProject, preloadPlate, plateReady, drawPlate, occluded, type PlateView } from "./warehousePlate.js";
import { Handling, preloadHandling, drawCart, drawLift, drawPallet, rowOf, type Haul } from "./warehouseHandling.js";
import { needSheet } from "./poseSheets.js";
import { PROFILE, TYPES, HEADLESS_SECONDS, WAVE_FROM, resolveHeadshot, chooseZed, type ZedType } from "./zedTypes.js";
import { rig, detach, type Injury } from "./zedRig.js";
import { showLevelUp, type Unlock } from "../levelup.js";
import { Gait, VisualGait, drawBodySheet, drawLayers, layers, playerAim, selectLayers, sideOf } from "./layers.js";
// Extraction mode (owner, 2026-12-16: "i want to do an extraction, where the user can move with wasd", "improve
// collisions, layers, and add more detail", "bigger map", "the items user finds from extraction they should have option
// to keep or sell", "you see the inventory you have in the regular map thats the same inventory i want user to use",
// "make it so i can punch and add npcs as placeholders for zombies. they can push me", "if they die they lose all there
// inventory"). Real time: a 44 x 44 industrial yard at night; walk with WASD or the arrows (Shift to sprint; a joystick
// on a touch screen), punch with the left mouse button, search stashes with E. Signed in, the raid is the server's (086):
// stashes open in the game's own inventory beside yours, weight slows you as on the map, and when you get out you keep
// or sell each find; not getting out loses the finds; dying loses everything you carry. A guest gets a local raid bag.
// The same directional zombie rig drives motion, injuries and hit testing for all six types.
//
// Collisions are exact: each solid thing is a box or a circle and every body a circle that slides along them. Layers:
// what stands is drawn in a back-to-front order of footprints (a topological sort); when something tall hides you,
// your outline shows through. Drawn with the rooms' 2:1 projection and helpers (interior.ts), the player's own
// character and 8-way walk and combat clips (kian.ts), the owner's car pictures (carsprites.ts).
import { setView, P, box, ft, fx, fy, cyl, disc, line, spritesFor, type Thing } from "../interior.js";
import { dir8, pose, drawClip, CLIP_INFO, ensureClips, zombieSprites, setWear, type Sprites, type KianLook } from "../kian.js";
import { wearFromCondition, type Wear } from "../wear.js";
import { loadCars, pickCar, drawCar } from "../carsprites.js";
import { loadObjects, drawObject } from "../objects.js";
import { loadWardrobe, houseLook, drawPerson, rigDraw, wardrobe, outfitOf, hasMotion, type NpcRole } from "../npclooks.js";
import { composeWardrobeLook, type StyleProfile } from "../wardrobeBridge.js";
import { play, soundState, setSfx, setMusic } from "../sound.js";
import { Callouts } from "../callouts.js";
import { drawLowPose, drawProne, lowPoseKey } from "./lowPose.js";
import { drawMovingKick } from "./kickPose.js";
import { ACTIONS, keyLabel, keyName, keyOf, reserved, resetKeys, setKey, translate, type Action } from "../controls.js";
import type { Room as LiveRoom } from "../room.js";
import { Track, netBadge } from "../net.js";
import { setSafe, watchUpdates, updateWanted } from "../netupdate.js";

const N = 44;                 // the yard: N x N tiles
const RAID_S = 6 * 60;        // the raid clock
const EXTRACT_S = 5;          // seconds in a zone to get out
const REVEAL_S = 0.55;        // a stash shows one more thing every this many seconds while you search it
const BAG_SLOTS = 12;         // what the raid bag holds
const CARRY_KG = 20;          // carried easily up to this (slowing a little as it fills) ...
const MAX_KG = 32;            // ... overloaded beyond it: slow, no sprint; at this, a crawl
const WALK = 3.2, SPRINT = 5.4;   // tiles a second, empty-handed
const R = 0.26;               // the player's footprint radius (tiles)
const REACH = 1.25;           // how near a stash must be to search it
// Zombies (owner: "add npcs as placeholders for zombies. they can push me", "dont over crowd it with zombies, enough
// where i can manage"): a few at a time, slower than you; up close one winds up and shoves you back, and it hurts.
// Punch with the left mouse button (or F on a keyboard, the fist button on a touch screen): three punches drop one.
// Your health runs out and you die: on a server raid you lose everything you have on you.
const Z = { count: 5, walk: 0.8, chase: 2.3, see: 7, lose: 11, hp: 60, reach: 0.8, windup: 0.4, cooldown: 1.4, shove: 1.5, damage: 9, respawnS: 40, r: 0.28 };
const ME_HP = 100;
const PUNCH = { cooldown: 0.45, reach: 1.2, arc: 1.2, damage: 22, shove: 1.3, impact: 0.13 };
// the kick (right mouse button, or Q; with the pistol out these are the gun butt instead): as quick to throw as a punch, longer, harder, a bigger shove; a beat to recover
const KICK = { cooldown: 0.7, reach: 1.45, arc: 1.0, damage: 34, shove: 2.3, impact: 4 / 12, still: 0.3 };   // (the kick clip: 9 frames at 12 fps, the blow on frame 4)

type Kind = "wall" | "fence" | "warehouse" | "container" | "car" | "crates" | "barrel" | "pallet" | "skip" | "lamp" | "tyres" | "forklift" | "drums"
  | "office" | "tank" | "boxcar" | "dock" | "generator" | "shed" | "bollard" | "iwall" | "rack" | "bench" | "desk" | "cabinet" | "plant" | "kiosk" | "prop";
interface Obj { flat?: boolean; x: number; y: number; w: number; d: number; kind: Kind; col?: string; seed: number; car?: string | null; round?: boolean; solid: boolean; tall?: boolean; low?: boolean; enter?: boolean; prop?: string; fade?: boolean; ph?: number; plate?: boolean }
type Rarity = "common" | "uncommon" | "rare" | "epic";
interface Item { id: number; label: string; value: number; kg: number; icon: string; rarity: Rarity }
type StashKind = "crate" | "locker" | "bag" | "safe" | "toolbox" | "car" | "shelf" | "desk" | "cabinet";
const STASH_KINDS: StashKind[] = ["crate", "locker", "bag", "safe", "toolbox", "car", "shelf", "desk", "cabinet"];
// box: what you search it at (a car: the whole car), else a small box at (x, y)
interface Stash { id: number; x: number; y: number; kind: StashKind; label: string; items: Item[]; revealed: number; box?: { x: number; y: number; w: number; d: number } | undefined; secret?: boolean; found?: boolean }
interface Zone { x: number; y: number; r: number; name: string }

const RARITY: Record<Rarity, { col: string; label: string }> = {
  common: { col: "#9aa0a6", label: "Common" }, uncommon: { col: "#5fd08a", label: "Uncommon" }, rare: { col: "#4aa3ff", label: "Rare" }, epic: { col: "#b07cff", label: "Epic" },
};
const POOL: Record<StashKind | "zombie", Array<Omit<Item, "id">>> = {
  crate: [{ label: "Copper wire", value: 40, kg: 3, icon: "🧵", rarity: "common" }, { label: "Spark plugs", value: 25, kg: 0.5, icon: "🔩", rarity: "common" },
    { label: "Power drill", value: 85, kg: 2.5, icon: "🛠️", rarity: "uncommon" }, { label: "Bottle of water", value: 2, kg: 0.6, icon: "💧", rarity: "common" },
    { label: "Car battery", value: 120, kg: 14, icon: "🔋", rarity: "uncommon" }, { label: "Duct tape", value: 6, kg: 0.3, icon: "🩶", rarity: "common" }],
  toolbox: [{ label: "Wrench set", value: 70, kg: 4, icon: "🔧", rarity: "uncommon" }, { label: "Screwdriver", value: 12, kg: 0.3, icon: "🪛", rarity: "common" },
    { label: "Angle grinder", value: 160, kg: 3, icon: "⚙️", rarity: "rare" }, { label: "Work gloves", value: 8, kg: 0.2, icon: "🧤", rarity: "common" }],
  locker: [{ label: "Wristwatch", value: 120, kg: 0.1, icon: "⌚", rarity: "uncommon" }, { label: "Headphones", value: 60, kg: 0.3, icon: "🎧", rarity: "uncommon" },
    { label: "Bandage", value: 10, kg: 0.1, icon: "🩹", rarity: "common" }, { label: "Cash", value: 75, kg: 0.05, icon: "💵", rarity: "uncommon" }, { label: "Keycard", value: 300, kg: 0.05, icon: "💳", rarity: "rare" }],
  bag: [{ label: "Wallet", value: 45, kg: 0.2, icon: "👛", rarity: "common" }, { label: "Phone", value: 90, kg: 0.2, icon: "📱", rarity: "uncommon" },
    { label: "Energy bar", value: 4, kg: 0.1, icon: "🍫", rarity: "common" }, { label: "Cash", value: 40, kg: 0.05, icon: "💵", rarity: "common" }, { label: "Sunglasses", value: 25, kg: 0.1, icon: "🕶️", rarity: "common" }],
  safe: [{ label: "Gold bars", value: 700, kg: 12, icon: "🧈", rarity: "epic" }, { label: "Gold necklace", value: 260, kg: 0.2, icon: "📿", rarity: "rare" },
    { label: "Cash bundle", value: 400, kg: 1, icon: "💰", rarity: "rare" }, { label: "Laptop", value: 220, kg: 2, icon: "💻", rarity: "rare" }, { label: "Diamond ring", value: 900, kg: 0.05, icon: "💍", rarity: "epic" }],
  car: [{ label: "Wallet", value: 45, kg: 0.2, icon: "👛", rarity: "common" }, { label: "Sunglasses", value: 25, kg: 0.1, icon: "🕶️", rarity: "common" },
    { label: "Car battery", value: 120, kg: 14, icon: "🔋", rarity: "uncommon" }, { label: "Cash", value: 60, kg: 0.05, icon: "💵", rarity: "uncommon" }, { label: "Headphones", value: 60, kg: 0.3, icon: "🎧", rarity: "uncommon" }],
  shelf: [{ label: "Copper wire", value: 40, kg: 3, icon: "🧵", rarity: "common" }, { label: "Power drill", value: 85, kg: 2.5, icon: "🛠️", rarity: "uncommon" },
    { label: "Wrench set", value: 70, kg: 4, icon: "🔧", rarity: "uncommon" }, { label: "Angle grinder", value: 160, kg: 3, icon: "⚙️", rarity: "rare" }, { label: "Spark plugs", value: 25, kg: 0.5, icon: "🔩", rarity: "common" }],
  desk: [{ label: "Laptop", value: 220, kg: 2, icon: "💻", rarity: "rare" }, { label: "Wallet", value: 45, kg: 0.2, icon: "👛", rarity: "common" },
    { label: "Keycard", value: 300, kg: 0.05, icon: "💳", rarity: "rare" }, { label: "Headphones", value: 60, kg: 0.3, icon: "🎧", rarity: "uncommon" }],
  zombie: [{ label: "Wallet", value: 45, kg: 0.2, icon: "👛", rarity: "common" }, { label: "Wristwatch", value: 120, kg: 0.1, icon: "⌚", rarity: "uncommon" },
    { label: "Cash", value: 40, kg: 0.05, icon: "💵", rarity: "common" }, { label: "Work gloves", value: 8, kg: 0.2, icon: "🧤", rarity: "common" }, { label: "Keycard", value: 300, kg: 0.05, icon: "💳", rarity: "rare" }],
  cabinet: [{ label: "Cash", value: 90, kg: 0.1, icon: "💵", rarity: "uncommon" }, { label: "Keycard", value: 300, kg: 0.05, icon: "💳", rarity: "rare" },
    { label: "Gold necklace", value: 260, kg: 0.2, icon: "📿", rarity: "rare" }, { label: "Cash bundle", value: 400, kg: 1, icon: "💰", rarity: "rare" }],
};
const kgText = (kg: number): string => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${Math.round(kg * 10) / 10} kg`);
// how fast the load lets you go (a share of your speed), and whether you can sprint
export function loadFactor(kg: number): { f: number; sprint: boolean; label: string } {
  if (kg <= CARRY_KG) return { f: 1 - 0.3 * kg / CARRY_KG, sprint: true, label: kg > CARRY_KG * 0.7 ? "Heavy" : "Light" };
  const over = Math.min(1, (kg - CARRY_KG) / (MAX_KG - CARRY_KG));
  return { f: Math.max(0.2, 0.62 - 0.42 * over), sprint: false, label: "Overloaded" };
}

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- the yard (owner: "bigger map", "add more detail to the map"): 44 x 44 tiles in areas: warehouses (north west), a
// container yard on gravel with a rail line to a tunnel (north east), a car park (south west), an office, a loading dock
// and fuel tanks (south east), and two roads crossing in the middle. Three ways out: the north gate, a hole in the west
// fence and the rail tunnel in the east wall.
type Decor = { x: number; y: number; kind: "puddle" | "crack" | "weed" | "oil" | "drain" | "litter" | "skid" | "arrow" | "leaves" | "mud"; s: number };
// The pack pictures the yard uses (client/art/objects: roadside, tools/assets/roadside; city, tools/assets/city): the
// registry's footprint (metres, x along and y across: laid out before the registry has loaded) and real height.
const RS: Record<string, [number, number, number]> = {
  fuel_pump: [0.86, 0.56, 1.76], canopy: [5, 2.6, 3.25], fuel_sign: [1.28, 0.24, 3.4], soda_machine: [1, 0.74, 1.93], snacks_machine: [1, 0.74, 1.93],
  water_machine: [1, 0.74, 1.93], ice_chest: [1.62, 0.8, 1.07], concrete_block: [2, 0.52, 0.85], hazard_block: [2, 0.52, 0.85], road_block: [2, 0.52, 0.85],
  staff_locker: [0.85, 0.56, 1.85], tools_locker: [0.85, 0.56, 1.85], medical_locker: [0.85, 0.56, 1.85], parcel_locker: [0.85, 0.56, 1.85],
  cargo_crate: [1.1, 0.92, 0.86], supply_crate: [1.1, 0.92, 0.86], freight_crate: [1.1, 0.92, 0.86], toolbox: [0.54, 0.32, 0.38],
  checkout: [2, 0.86, 1.42], grocery_shelf: [1.8, 0.54, 1.85], hardware_shelf: [1.8, 0.54, 1.85], pharmacy_shelf: [1.8, 0.54, 1.85], pallet: [1.4, 1, 0.18],
};
const CITY: Record<string, [number, number, number]> = {
  safe: [0.55, 0.42, 0.8], duffel: [0.8, 0.42, 0.4], backpack: [0.55, 0.42, 0.6], filing_cabinet: [0.77, 0.68, 1.3], toolbox: [0.55, 0.42, 0.4],
  medical_box: [0.55, 0.42, 0.4], weapon_crate: [1.32, 0.42, 0.5],
};
// a picture's registry id and size: "rs:<name>" (Roadside) or "city:<name>" (City Kit; a stash's picture has an _open
// twin it switches to once searched)
const artId = (a: string, open = false): string => a.startsWith("rs:") ? `props.rs_${a.slice(3)}` : `city.${a.slice(5)}${a.slice(5) in CITY && a !== "city:filing_cabinet" ? (open ? "_open" : "_closed") : ""}`;
const artSize = (a: string): [number, number, number] => (a.startsWith("rs:") ? RS[a.slice(3)] : CITY[a.slice(5)]) ?? [0.6, 0.5, 0.6];
// the picture a stash is drawn with (none: a plain box), picked by its id so every player sees the same one
function stashArt(kind: string, id: number): string | null {
  const pick = (a: string[]): string => a[id % a.length]!;
  return kind === "locker" ? pick(["rs:staff_locker", "rs:tools_locker", "rs:medical_locker", "rs:parcel_locker"]) : kind === "crate" ? pick(["rs:cargo_crate", "rs:supply_crate", "rs:freight_crate", "city:weapon_crate"])
    : kind === "toolbox" ? pick(["city:toolbox", "city:medical_box"]) : kind === "shelf" ? pick(["rs:hardware_shelf", "rs:grocery_shelf", "rs:pharmacy_shelf"])
    : kind === "safe" ? "city:safe" : kind === "bag" ? pick(["city:duffel", "city:backpack"]) : kind === "cabinet" ? "city:filing_cabinet" : null;
}
// The City Kit's ground (art/objects/city/ground.json): surfaces seen straight from above, laid on the floor, a texture
// every `meters`; decals the same way, once.
let groundDefs: Record<string, { file: string; kind: string; meters: number }> | null = null;
const groundPics = new Map<string, HTMLImageElement>();
function loadGround(): Promise<void> {
  return fetch("art/objects/city/ground.json").then((r) => r.json()).then((j) => { groundDefs = j as typeof groundDefs; }).catch(() => undefined);
}
function groundPic(id: string): HTMLImageElement | null {
  if (id.startsWith("d:") || id.startsWith("edge:")) {   // the District kit's tiles (2 m) and edges (their own folder)
    let im = groundPics.get(id);
    if (!im) { im = new Image(); im.decoding = "async"; im.src = id.startsWith("d:") ? `art/district/tiles/${id.slice(2)}.webp` : `art/district/edges/${id.slice(5)}.webp`; groundPics.set(id, im); }
    return im.complete && im.naturalWidth > 0 ? im : null;
  }
  const d = groundDefs?.[id];
  if (!d) return null;
  let im = groundPics.get(id);
  if (!im) { im = new Image(); im.decoding = "async"; im.src = `art/objects/city/${d.file}`; groundPics.set(id, im); }
  return im.complete && im.naturalWidth > 0 ? im : null;
}
// the surface at a tile (as groundAt's colours: the street, the roads, gravel, the car park, concrete, the rooms' floors)
function surfaceAt(x: number, y: number): string | null {
  if (MAP === "farm") return farmSurface(x, y);
  if (MAP === "arena") return inArena(x, y) ? ((Math.floor(x / 2) * 7 + Math.floor(y / 2) * 13) % 11 === 0 ? "cracked_asphalt" : "concrete") : null;
  if (MAP === "district") {
    if (x >= N + 4) { const rm = SCENE.rooms.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.d); return rm ? rm.floor : null; }
    if (x < -3 || y < -3 || x >= N + 3 || y >= N + 3) return null;
    if (inRoad(x, y)) return ((Math.floor(x / 2) * 7 + Math.floor(y / 2) * 13) % 6) === 0 ? "cracked_asphalt" : "asphalt";
    return inWalk(x, y) ? "sidewalk" : (x + y) % 9 === 0 ? "cracked_asphalt" : "concrete";
  }
  if (MAP === "place") { const b = blueprintOf(PLACE.kind); return x >= PX0 && x < PX0 + b.w && y >= PY0 && y < PY0 + b.d ? b.floor : y >= PY0 + b.d && y < PY0 + b.d + 3 && x >= PX0 - 2 && x < PX0 + b.w + 2 ? "sidewalk" : null; }
  const block = ((Math.floor(x / 2) * 7 + Math.floor(y / 2) * 13) % 6) === 0;
  if (x >= N + 4) {
    const rm = ROOMS.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.d);
    return !rm ? null : rm.floor === "carpet" ? "shop_tiles" : rm.floor === "wood" ? "wood_floor" : "warehouse_floor";
  }
  if (x < 0 || y < 0 || x >= N || y >= N) return x < -2 || y < -2 || x >= N + 2 || y >= N + 2 ? "grass" : "cracked_asphalt";
  if ((y >= ROAD_EW[0] && y < ROAD_EW[1]) || (x >= ROAD_NS[0] && x < ROAD_NS[1])) return block ? "cracked_asphalt" : "asphalt";
  if (inYard(x, y)) return "gravel";
  if (inLot(x, y)) return block ? "cracked_asphalt" : "asphalt";
  return "concrete";
}
// ---- Maps (owner: "so what do you need to create different types of maps"): the yard, and the countryside built from
// the District kit (client/art/district). Every map has the server's stash spots in the same order and kinds (086, 087:
// 18 spots, 6 cars, the 7 rooms' insides): only where they stand differs, so a new map needs no server change.
export type MapId = "yard" | "farm" | "arena" | "place" | "district";
let MAP: MapId = "yard";
// ---- Exploring a place on the city map (owner: "making the map clickable ... user click places explore it, find
// stuff"; chose: walk inside; loot, hidden secrets, danger, jobs and people). A place's inside is laid out from its
// kind (a store, a bank, a garage, a hospital, a police station, an office, a black market), the same for every visit
// to it (seeded by its id). It is a raid on the server like the yard (086): its stash spots take the server's spots of
// the same kind (a shop's shelves, a bank's safes, an office's desks), so what you carry out the door is yours. Guards
// patrol and chase you: caught, you lose what you found there (never what you came in with). Some places hide a stash
// you only notice up close; someone inside may ask a favour (find their keys) and tell you where it is.
export interface PlaceRef { id: number; kind: string; name: string; open: boolean }
let PLACE: PlaceRef = { id: 0, kind: "shop", name: "", open: true };
interface Blueprint {
  w: number; d: number; floor: string; split: number;   // the building (metres), its floor, the wall between the front and the back room (y)
  door: number;                                         // where the front door is (x)
  spots: Array<[number, number, number]>;               // [server spot n (1-44), x, y]
  secret: [number, number, number];                     // the hidden stash: [n, x, y]
  props: Array<[string, number, number, Partial<Obj>?]>;   // pictures (registry id; DP or RS sizes), standing on [x, y]
  cars?: Array<[number, number]>;                       // cars you can search [x, y] (their spot n come from the car spots, 19-24)
  guards: Array<[number, number]>; npc: [number, number]; who: string; role: string; lines: { hi: string; keys: string; thanks: string; tip: string; after: string };
}
// the server's spots by kind (086 raid_spots, 087): shelves 25 26 43, desks 33 34 37, cabinet 35, safes 4 15 36,
// toolboxes 8 9 14 29 30, lockers 2 7 12 18 28 31 38, crates 1 5 10 11 16 27 39 41 42 44, bags 3 6 13 17 40, cars 19-24 32
const BLUEPRINTS: Record<string, Blueprint> = {
  store: { w: 14, d: 10, floor: "shop_tiles", split: 3.6, door: 7,
    spots: [[25, 3, 5.6], [26, 7, 5.6], [43, 11, 5.6], [1, 2, 1.5], [5, 3.6, 1.5], [4, 12.6, 1.4], [2, 9.2, 1.2], [3, 6.4, 2.4]],
    secret: [17, 1.2, 2.8], props: [["rs:checkout", 11.6, 8.3], ["city.vending", 1.0, 8.6], ["city.fridge", 13.2, 8.5], ["city.metal_rack", 6.8, 0.6]],
    guards: [[11.6, 6.6]], npc: [4.6, 8.4], who: "Ava", role: "a regular",
    lines: { hi: "This place? The owner keeps the good stuff out back. Hey, I dropped my keys somewhere in here. Find them for me?", keys: "Still nothing? They're in here somewhere.",
      thanks: "My keys! Thanks. Tell you what: there's a loose board in the back corner. Nobody knows about it.", tip: "Mind the clerk. He doesn't like people in the back.", after: "Good luck back there." } },
  bank: { w: 16, d: 11, floor: "shop_tiles", split: 3.8, door: 8,
    spots: [[4, 5, 1.3], [15, 8, 1.3], [36, 11, 1.3], [33, 2.6, 8.4], [34, 13.4, 8.4], [35, 14.6, 5.4], [37, 2.4, 5.4]],
    secret: [13, 14.6, 2.6], props: [["rs:checkout", 6, 6.4], ["rs:checkout", 10, 6.4], ["city.plant", 1.2, 9.8], ["city.plant", 14.8, 9.8], ["city.bench", 8, 9.4]],
    guards: [[3.2, 4.6], [12.8, 7.6]], npc: [5, 9.4], who: "Mr. Lee", role: "a nervous customer",
    lines: { hi: "Two guards, cameras everywhere... I lost my keys by the desks. Could you look? I can't go back there.", keys: "Anything? They were on a red ring.",
      thanks: "You found them! Listen, the vault has an old deposit box in the far corner. They never check it.", tip: "The guards swap at the counters. Watch them.", after: "I never saw you." } },
  gas: { w: 12, d: 9, floor: "shop_tiles", split: 3.2, door: 6,
    spots: [[25, 3, 5], [26, 7, 5], [1, 2, 1.4], [5, 3.6, 1.4], [8, 9.6, 1.2], [3, 6, 2.2]],
    secret: [17, 10.8, 2.4], props: [["rs:checkout", 9.6, 7.4], ["rs:ice_chest", 1.4, 7.6], ["rs:soda_machine", 11, 5.6]],
    guards: [[9.8, 5.6]], npc: [3.6, 7.6], who: "Sam", role: "a trucker",
    lines: { hi: "Coffee's awful. Say, my keys fell out somewhere in here. Help me find them?", keys: "No keys yet? I've got a long drive.",
      thanks: "Lifesaver. The night guy stashes cash behind the boxes in the storeroom. Back right.", tip: "The cashier keeps an eye on the storeroom door.", after: "Drive safe." } },
  garage: { w: 16, d: 11, floor: "warehouse_floor", split: 3.6, door: 8,
    spots: [[8, 2, 1.3], [9, 4, 1.3], [29, 6, 1.3], [2, 12.6, 1.2], [7, 14, 1.2], [1, 14.4, 8.6]],
    secret: [15, 9.6, 2.4], cars: [[3.4, 6.8], [7.4, 6.8]], props: [["city.workbench", 12, 5.4], ["city.tyres", 11.4, 9.6], ["city.oil_barrel", 1.2, 9.8]],
    guards: [[12.4, 4.6]], npc: [13.6, 9.2], who: "Rico", role: "a mechanic",
    lines: { hi: "We're closed for walk-ins. ...Fine. I lost my keys under one of these cars, can you look?", keys: "Check around the cars and the toolboxes.",
      thanks: "Got 'em! The boss hides a box under the workbench in the back. Don't say I told you.", tip: "The other guy guards the cars like his kids.", after: "Get out before the boss is back." } },
  hospital: { w: 16, d: 11, floor: "shop_tiles", split: 3.8, door: 8,
    spots: [[2, 1.6, 1.2], [7, 3.0, 1.2], [12, 13, 1.2], [25, 9, 1.3], [33, 4, 7.6], [35, 14.6, 6]],
    secret: [6, 14.6, 2.6], props: [["district.reception", 4, 7.4], ["city.hospital_bed", 6.2, 1.6], ["city.hospital_bed", 10.6, 1.6], ["district.medicine-cart", 12.4, 6.4], ["district.waiting-seats", 12, 9.6], ["district.wheelchair", 1.4, 9.4]],
    guards: [[12.4, 4.8]], npc: [10, 9.4], who: "Nurse Kim", role: "a nurse on a break",
    lines: { hi: "Visiting hours are over. Oh, wait, have you seen my locker keys? I dropped them somewhere here.", keys: "Please, the ward will lock me out without them.",
      thanks: "Thank you! There's a stash of the good painkillers in the far corner of the ward. Old supply nobody counts.", tip: "Security walks the ward every few minutes.", after: "Stay quiet back there." } },
  police: { w: 16, d: 11, floor: "warehouse_floor", split: 3.8, door: 8,
    spots: [[4, 6, 1.3], [15, 9, 1.3], [1, 2, 1.4], [5, 12, 1.4], [2, 1.4, 6], [7, 1.4, 7.4], [12, 14.6, 6], [18, 14.6, 7.4], [33, 5, 8], [34, 11, 8]],
    secret: [17, 14.6, 2.4], props: [["district.reception", 8, 6.4], ["city.bench", 3, 9.8], ["city.plant", 14.8, 9.8]],
    guards: [[3.6, 4.8], [12.6, 4.8], [8, 5.4]], npc: [12.4, 9.6], who: "Dex", role: "an informant",
    lines: { hi: "Bad place to be, friend. They took my keys at the desk and lost them. Find them and I'll make it worth it.", keys: "Evidence room, desks, lockers... they're somewhere.",
      thanks: "Nice. There's an evidence box they forgot in the back corner. Nobody's signed for it in years.", tip: "Three on shift. Don't let the desk one see you go back.", after: "You never met me." } },
  office: { w: 14, d: 10, floor: "wood_floor", split: 3.6, door: 7,
    spots: [[33, 3, 6], [34, 7, 6], [37, 11, 6], [35, 1.4, 1.4], [36, 12.6, 1.4], [2, 4.4, 1.2], [25, 8, 1.3]],
    secret: [13, 2.6, 2.6], props: [["city.bookcase", 6, 0.5], ["city.bookcase", 10, 0.5], ["city.plant", 13, 8.8], ["city.chair", 3, 7]],
    guards: [[11.4, 4.8]], npc: [5, 8.6], who: "Priya", role: "a student",
    lines: { hi: "Working late? Me too. I lost my keys around the desks, would you help?", keys: "Maybe under the desks or by the cabinets?",
      thanks: "Thank you! The old cabinet in the back has a false bottom. Everyone forgets it.", tip: "The janitor locks the back room at night.", after: "See you around." } },
  black: { w: 14, d: 10, floor: "warehouse_floor", split: 3.6, door: 7,
    spots: [[1, 2, 1.4], [5, 4, 1.4], [10, 6, 1.4], [11, 9, 6], [3, 3, 6.4], [6, 11.6, 1.3], [4, 12.6, 6.4]],
    secret: [16, 12.6, 2.6], props: [["city.weapon_crate_closed", 7.4, 6.4], ["city.pallet_stack", 1.2, 8.6], ["city.chemical_drums", 12.8, 8.6]],
    guards: [[2.6, 6.4], [9.6, 4.6], [12, 7.4]], npc: [9.4, 8.8], who: "Vee", role: "a fixer",
    lines: { hi: "You're new. Everything here has a price. I lost my keys in this dump, find them and I'll share something.", keys: "Look in the crates. Carefully.",
      thanks: "Smart. The real stash is behind the drums in the back corner.", tip: "These guys shoot first. Well, punch first.", after: "Come back when you're richer." } },
};
const blueprintOf = (kind: string): Blueprint => BLUEPRINTS[["shop", "food", "pawn", "phone", "bikes"].includes(kind) ? "store" : kind === "bank" ? "bank" : kind === "gas" ? "gas"
  : ["garage", "cars", "chop"].includes(kind) ? "garage" : kind === "hospital" ? "hospital" : kind === "police" ? "police" : kind === "black" ? "black" : "office"]!;
const PX0 = 4, PY0 = 4;   // where the building stands in the scene
const placeSeed = (): number => (PLACE.id * 2654435761) >>> 0;
const hasSecret = (): boolean => placeSeed() % 10 < 7;
// ---- Raiding a neighbourhood (owner: "random parts of the map that's highlighted that you can raid", "a neighborhood or
// an area", "allow user to raid solo or with a party"): a raid zone on the city map (raidzones.ts) is a neighbourhood:
// two streets crossing, four blocks of buildings (the near ones seen from behind), alleys behind them, parked cars,
// four buildings you can walk into (their insides: the place blueprints above), police on the streets, a passer-by
// with a favour, a hidden stash. Its stash spots share out the server's 44 by kind (cars on the street, crates and bags
// in the alleys, each inside's own), so it is a raid on the server like the yard: what you carry out is yours.
export interface DistrictRef { id: number; name: string; danger: number; rarity?: "common" | "uncommon" | "rare" | "legendary" }
let DISTRICT: DistrictRef = { id: 0, name: "", danger: 1 };
// what a zone's rarity gives inside: buildings you can walk into, alley stashes, the hidden stash's odds (of 10)
const D_TIER = { common: { inside: 2, alley: 8, secret: 3 }, uncommon: { inside: 3, alley: 12, secret: 5 }, rare: { inside: 4, alley: 16, secret: 8 }, legendary: { inside: 4, alley: 16, secret: 10 } };
const dTier = (): typeof D_TIER.common => D_TIER[DISTRICT.rarity ?? "uncommon"];
const districtSeed = (): number => (DISTRICT.id * 2246822519) >>> 0;
type Spot = [number, number, StashKind, string, { x: number; y: number; w: number; d: number }?];
const SCENE: { spots: Spot[]; guards: Array<[number, number]>; rooms: Room[]; npc: { x: number; y: number; who: string; role: string; lines: Blueprint["lines"] } | null } = { spots: [], guards: [], rooms: [], npc: null };
const roomsNow = (): Room[] => (MAP === "district" ? SCENE.rooms : ROOMS);
const ROAD_A = 20, ROAD_B = 24;   // the roads: x and y from 20 to 24 (a crossing in the middle), pavements 2 m either side
const inRoad = (x: number, y: number): boolean => (x >= ROAD_A && x < ROAD_B) || (y >= ROAD_A && y < ROAD_B);
const inWalk = (x: number, y: number): boolean => !inRoad(x, y) && ((x >= ROAD_A - 2 && x < ROAD_B + 2) || (y >= ROAD_A - 2 && y < ROAD_B + 2));
export const MAP_NAMES: Record<MapId, { raid: string; waves: string }> = {
  yard: { raid: "Night shift · the yard", waves: "Hold the yard" }, farm: { raid: "Dusk · the countryside", waves: "Hold the farm" }, arena: { raid: "The arena", waves: "Hold the arena" }, place: { raid: "Exploring", waves: "Hold the place" }, district: { raid: "Raiding", waves: "Hold the streets" },
};
// the District and City Kit pictures the farm uses: footprint (metres, x along, y across) and real height
const DP: Record<string, [number, number, number]> = {
  "district.barn": [8, 6, 5], "district.garage": [5, 5, 3.5], "district.garden-shed": [2.5, 2, 2.4], "district.cabin": [5, 4, 4], "district.tractor": [3.6, 2, 2.4],
  "district.hay": [1.6, 1.6, 1.2], "district.water-tower": [2.5, 2.5, 6], "district.swings": [3, 1.6, 2.2], "district.pool": [2.4, 2.4, 0.4], "district.planter": [1.4, 0.8, 0.8],
  "district.tent": [2.5, 2, 1.6], "district.army-tent": [4, 3, 2.4], "district.logs": [2.2, 1, 0.7], "district.stump": [1, 1, 0.6], "district.rocks": [1.8, 1.4, 1],
  "district.bush": [1.2, 1.2, 1.1], "district.tall-grass": [1.2, 1.2, 0.8], "district.bridge": [2, 4, 0.8], "district.pier": [2.5, 4, 0.4], "district.rowboat": [1.4, 3.6, 0.6],
  "district.watchtower": [2.5, 2.5, 5], "district.mooring-post": [0.6, 0.6, 0.7], "district.wood-fence": [0.3, 2.5, 1.2],
  "city.house": [6, 5, 5], "city.campfire": [1.2, 1.2, 0.6], "city.picnic_table": [2, 1.8, 0.9], "city.oak": [0.66, 0.66, 5], "city.maple": [0.66, 0.66, 5],
  "city.fir": [0.66, 0.66, 5.5], "city.dead_tree": [0.66, 0.66, 4], "city.cherry": [0.66, 0.66, 5], "city.flower_bed": [1.9, 0.74, 0.6],
  "city.vending": [1, 0.8, 1.9], "city.fridge": [0.9, 0.8, 1.9], "city.metal_rack": [2, 0.7, 2], "city.plant": [0.64, 0.64, 1.1], "city.bench": [2, 0.6, 0.9],
  "city.workbench": [2, 0.88, 1.2], "city.tyres": [1.6, 0.8, 0.9], "city.oil_barrel": [0.76, 0.76, 1], "city.hospital_bed": [1.1, 2, 0.9], "city.bookcase": [1.42, 0.38, 2],
  "city.chair": [0.62, 0.62, 1], "city.weapon_crate_closed": [1.32, 0.42, 0.5], "city.pallet_stack": [1.2, 1, 1.2], "city.chemical_drums": [1.6, 1.6, 1.2],
  "district.reception": [2.4, 1.2, 1.2], "district.medicine-cart": [0.9, 0.6, 1], "district.waiting-seats": [0.6, 1.8, 0.9], "district.wheelchair": [0.7, 1, 1],
};
// the farm's stash spots: the yard's kinds in the server's order (crate, locker, bag, safe, crate, bag, locker, toolbox,
// toolbox, crate, crate, locker, bag, toolbox, safe, crate, bag, locker)
const FARM_SPOTS: Array<[number, number]> = [[25.5, 31.0], [30.5, 36.8], [15.5, 8.0], [36.0, 9.6], [41.6, 36.6], [27.8, 13.2], [6.0, 39.6], [23.8, 43.0],
  [13.5, 12.5], [42.0, 21.0], [2.5, 20.5], [14.8, 33.0], [6.0, 17.5], [39.8, 18.0], [8.4, 36.1], [32.0, 3.5], [18.5, 21.5], [24.0, 20.0]];
// its cars you can search (their boxes: along y), and where each room's door is outside (ROOMS' order) and how far
// back out of it you come
const FARM_CARS: Array<[number, number]> = [[22.6, 28.2], [22.6, 37.6], [37.4, 29.6], [17.6, 36.6], [17.6, 28.4], [17.6, 15.0]];
const FARM_OUT: Array<[number, number, number]> = [[32, 33.95, 0.35], [27, 42.45, 0.35], [11, 35.95, 0.35], [4, 39.45, 0.35], [35.2, 42.2, 0], [41.0, 42.2, 0], [16.7, 41.15, 0]];
// the farm's water, in 2 m cells: a lake in the north west, a river across the middle (y 24 to 26); its two bridges and
// the pier stand over it (no collision there)
const waterCell = (i: number, j: number): boolean => {
  const cx = i * 2 + 1, cy = j * 2 + 1;
  return ((cx - 6) / 8) ** 2 + ((cy - 6) / 7) ** 2 < 1 || (j === 12 && cx > -4 && cx < N + 4);
};
const FARM_DRY: Array<{ x: number; y: number; w: number; d: number }> = [{ x: 20, y: 23, w: 2, d: 4 }, { x: 36, y: 23, w: 2, d: 4 }, { x: 9.75, y: 7, w: 2.5, d: 4 }];
const farmWater = (x: number, y: number): boolean => waterCell(Math.floor(x / 2), Math.floor(y / 2));
const farmTrack = (x: number, y: number): boolean => (x >= 20 && x < 22) || (y >= 34 && y < 36 && x >= 22);
function farmSurface(x: number, y: number): string | null {
  if (x >= N + 4) return null;
  if (x < 0 || y < 0 || x >= N || y >= N) return "d:grass";
  if (farmTrack(x, y)) return "dirt";
  if (x >= 23 && y >= 27) return "gravel";
  if (x < 19 && y >= 28) return "d:garden";
  if (Math.hypot(x - 25, y - 9) < 5.5) return "dirt";
  return "d:grass";
}
function farmGround(x: number, y: number): string | null {
  if (x >= N + 4) return null;
  if (farmTrack(x, y)) return "#5a4a36";
  return (x + y) % 2 ? "#3d5a32" : "#40603a";
}
// the stash spots, in the order the server fills them (086 raid_spots)
const SPOTS: Array<[number, number, Stash["kind"], string]> = [
  [11.2, 9.0, "crate", "Crate"], [9.7, 15.9, "locker", "Locker"], [2.0, 15.8, "bag", "Holdall"], [17.7, 4.6, "safe", "Safe"],
  [26.0, 2.2, "crate", "Crate"], [33.2, 7.8, "bag", "Holdall"], [41.6, 4.6, "locker", "Locker"], [25.5, 10.6, "toolbox", "Toolbox"],
  [14.6, 14.6, "toolbox", "Toolbox"], [31.5, 16.3, "crate", "Crate"], [4.0, 21.2, "crate", "Crate"], [16.9, 26.5, "locker", "Locker"],
  [7.5, 28.2, "bag", "Holdall"], [29.0, 35.4, "toolbox", "Toolbox"], [25.4, 29.9, "safe", "Safe"], [36.2, 35.0, "crate", "Crate"],
  [12.5, 42.4, "bag", "Holdall"], [42.9, 25.0, "locker", "Locker"],
];
// cars you can search (glovebox and boot): their bays in the car park (as buildYard lays them out)
const CAR_SPOTS: Array<[number, number]> = [[23, 0], [23, 2], [30, 1], [30, 4], [37, 0], [37, 3]];
// Rooms: the inside of a building or container you can walk into, placed off to the east of the yard (x >= 60). Walls:
// tall at the back, low at the front (so you see in). outside: where you stand at its door in the yard; inside: where
// you come in; exit: the door back out; things: what is in it (relative); spots: its stashes (relative).
interface Room { name: string; x: number; y: number; w: number; d: number; floor: string; wall: string; outside: [number, number]; outBack?: number;
  inside: [number, number]; exit: [number, number]; from?: string; lights: Array<[number, number]>;
  things: Array<[Kind, number, number, number, number, Partial<Obj>?]>; spots: Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]>;
  plate?: boolean }
const ROOMS: Room[] = [
  // the warehouse: drawn from the pre-rendered plates (warehousePlate.ts), its floor as big as the plate's (16 x 14.86
  // tiles, so below the other rooms), its colliders and stash spots from the plate's manifest; the door is the steel
  // door in the window wall
  { name: "warehouse", x: 60, y: 52, w: PLATE_W, d: PLATE_D, floor: "concrete", wall: "#5d6670", outside: [3.9, 8.45], inside: [1.55, 7.43], exit: [0.95, 7.43], lights: [],
    things: [], plate: true,
    spots: PLATE_SPOTS.map(([x, y, k, l, b]): [number, number, StashKind, string, { x: number; y: number; w: number; d: number }] => [x, y, k, l, b]) },
  { name: "workshop", x: 60, y: 15, w: 10, d: 8, floor: "concrete", wall: "#566158", outside: [3.83, 15.45], inside: [1.5, 7.2], exit: [1.5, 7.6], lights: [[3, 3], [7, 4]],
    things: [["bench", 0.3, 0.3, 4, 0.8], ["car", 5.5, 2.5, 3.6, 1.8], ["tyres", 0.5, 4, 0.9, 0.9, { round: true }], ["drums", 8.3, 0.4, 1.4, 0.8], ["generator", 3, 5.6, 1.6, 1]],
    spots: [[1.5, 1.45, "toolbox", "Toolbox"], [3.6, 1.45, "toolbox", "Toolbox"], [9.4, 6.8, "locker", "Locker"], [7.3, 3.4, "car", "Car"]] },
  { name: "office", x: 60, y: 27, w: 10, d: 8, floor: "carpet", wall: "#4b5563", outside: [28, 29.45], outBack: 0.4, inside: [5, 7.2], exit: [5, 7.6], lights: [[2.5, 2.5], [7.5, 2.5], [5, 5.5]],
    things: [["desk", 1, 1.2, 1.6, 0.8], ["desk", 4.2, 1.2, 1.6, 0.8], ["desk", 7.4, 1.2, 1.6, 0.8], ["desk", 1, 4.2, 1.6, 0.8], ["cabinet", 9.1, 3.5, 0.6, 1.6], ["cabinet", 0.2, 6.2, 1.6, 0.6], ["plant", 8.8, 6.8, 0.6, 0.6, { round: true }]],
    spots: [[1.8, 2.35, "desk", "Desk"], [5.0, 2.35, "desk", "Desk"], [8.6, 4.3, "cabinet", "Filing cabinet"], [8.6, 0.5, "safe", "Safe"]] },
  { name: "security booth", x: 60, y: 39, w: 4, d: 4, floor: "carpet", wall: "#3f4a5a", outside: [19.3, 1.75], outBack: 0, inside: [3.2, 3.2], exit: [3.6, 3.6], lights: [[2, 2]],
    things: [["desk", 0.3, 0.3, 1.8, 0.8], ["cabinet", 3.2, 0.3, 0.6, 1.2]],
    spots: [[1.2, 1.45, "desk", "Desk"], [3.4, 1.9, "locker", "Locker"]] },
  { name: "container", x: 66, y: 39, w: 6, d: 2.4, floor: "wood", wall: "#c08a2c", outside: [40.6, 3.6], outBack: 0, inside: [5.3, 1.8], exit: [5.75, 1.8], from: "36.6,3", lights: [[3, 1.2]],
    things: [["crates", 0.2, 0.15, 0.9, 0.9], ["crates", 1.2, 0.15, 0.9, 0.9], ["pallet", 3.2, 0.15, 1.2, 1.0]],
    spots: [[2.65, 0.45, "crate", "Crate"], [4.9, 0.45, "bag", "Holdall"]] },
  { name: "container", x: 66, y: 43, w: 6, d: 2.4, floor: "wood", wall: "#2f6b8f", outside: [40.6, 12.0], outBack: 0, inside: [5.3, 1.8], exit: [5.75, 1.8], from: "36.6,11.4", lights: [[3, 1.2]],
    things: [["crates", 0.2, 0.15, 0.9, 0.9], ["drums", 1.3, 0.15, 1.4, 0.8]],
    spots: [[3.2, 0.45, "crate", "Crate"], [4.4, 0.45, "crate", "Crate"]] },
  { name: "trailer", x: 66, y: 47, w: 6, d: 2.4, floor: "wood", wall: "#d6d1c4", outside: [35.05, 34.5], outBack: 0.1, inside: [5.3, 1.8], exit: [5.75, 1.8], lights: [[3, 1.2]],
    things: [["rack", 0.2, 0.15, 3, 0.6], ["pallet", 4.2, 0.15, 1.2, 1.0]],
    spots: [[1.6, 1.05, "shelf", "Shelves"], [3.7, 0.45, "crate", "Crate"]] },
];
const rectDist = (b: { x: number; y: number; w: number; d: number }, x: number, y: number): number => Math.hypot(Math.max(b.x - x, 0, x - (b.x + b.w)), Math.max(b.y - y, 0, y - (b.y + b.d)));
const roomAt = (x: number, y: number): Room | null => (x < N + 4 ? null : roomsNow().find((r) => x >= r.x - 0.5 && x <= r.x + r.w + 0.5 && y >= r.y - 0.5 && y <= r.y + r.d + 0.5) ?? null);
interface Door { x: number; y: number; to: [number, number]; label: string }
// a place's stash spots in the server's order: its own where the blueprint puts them (the hidden one too), every
// other one far away (never reached, never drawn)
const SPOT_KIND: string[] = ["crate", "locker", "bag", "safe", "crate", "bag", "locker", "toolbox", "toolbox", "crate", "crate", "locker", "bag", "toolbox", "safe", "crate", "bag", "locker",
  "car", "car", "car", "car", "car", "car", "shelf", "shelf", "crate", "locker", "toolbox", "toolbox", "locker", "car", "desk", "desk", "cabinet", "safe", "desk", "locker", "crate", "bag", "crate", "crate", "shelf", "crate",
  // (093: 45 to 84, so every building of a raided neighbourhood has its own things to search)
  "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "cabinet", "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "safe", "shelf", "crate", "locker", "bag", "desk", "car", "shelf", "crate", "safe", "cabinet", "shelf", "crate", "locker", "bag", "desk", "safe", "shelf", "crate", "safe", "crate", "crate", "crate"];
function placeSpots(): Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]> {
  const b = blueprintOf(PLACE.kind), at = new Map<number, [number, number]>();
  for (const [n, x, y] of b.spots) at.set(n, [PX0 + x, PY0 + y]);
  if (hasSecret()) at.set(b.secret[0], [PX0 + b.secret[1], PY0 + b.secret[2]]);
  const cars = (b.cars ?? []).map(([x, y]) => ({ x: PX0 + x - 0.9, y: PY0 + y - 1.7, w: 1.8, d: 3.4 }));
  return SPOT_KIND.map((k, i): [number, number, StashKind, string, { x: number; y: number; w: number; d: number }?] => {
    const n = i + 1, label = k === "secret" ? "Stash" : k[0]!.toUpperCase() + k.slice(1);
    if (k === "car" && n >= 19 && n <= 24 && cars[n - 19]) { const c = cars[n - 19]!; return [c.x + 0.9, c.y + 1.7, "car", "Car", c]; }
    const p = at.get(n);
    return p ? [p[0], p[1], k as StashKind, n === b.secret[0] ? "hidden stash" : label] : [-300 - n * 3, -300, k as StashKind, label];
  });
}
// every stash spot in the server's order (086 raid_spots 1-18, then 087's: the cars, then each room's)
function allSpots(): Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]> {
  const out: Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]> = SPOTS.map((q, i) => (MAP === "farm" ? [FARM_SPOTS[i]![0], FARM_SPOTS[i]![1], q[2], q[3]] : [...q]));
  if (MAP === "place") return placeSpots();
  if (MAP === "arena") return SPOT_KIND.map((k, i) => [-300 - i * 3, -300, k as StashKind, k]);
  if (MAP === "district") return SCENE.spots;
  if (MAP === "farm") for (const [x, y] of FARM_CARS) out.push([x + 0.9, y + 1.7, "car", "Car", { x, y, w: 1.8, d: 3.4 }]);
  else for (const [y, k] of CAR_SPOTS) { const x = 2.3 + k! * 2.9; out.push([x + 0.9, y! + 1.7, "car", "Car", { x, y: y!, w: 1.8, d: 3.4 }]); }
  for (const rm of ROOMS) for (const [ox, oy, k, l, b] of rm.spots) {
    if (b) out.push([rm.x + ox, rm.y + oy, k, l, { x: rm.x + b.x, y: rm.y + b.y, w: b.w, d: b.d }]);
    else if (k === "car") { const c = rm.things.find((t) => t[0] === "car")!; out.push([rm.x + c[1] + c[3] / 2, rm.y + c[2] + c[4] / 2, "car", l, { x: rm.x + c[1], y: rm.y + c[2], w: c[3], d: c[4] }]); }
    else out.push([rm.x + ox, rm.y + oy, k, l]);
  }
  return out;
}
const ROAD_EW: [number, number] = [16.5, 19.5], ROAD_NS: [number, number] = [18.5, 21.5], RAIL_Y = 14.8;
const inYard = (x: number, y: number): boolean => x >= 22.5 && y <= 13.8;      // the container yard's gravel
const inLot = (x: number, y: number): boolean => x <= 17.2 && y >= 21;         // the car park
// what the ground is at a tile: the street outside, the roads, gravel, the car park's tarmac, concrete slabs
const shadeCol = (hex: string): string => { const n = parseInt(hex.slice(1), 16); const f = (v: number): string => Math.min(255, Math.round(v * 0.82 + 20)).toString(16).padStart(2, "0"); return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`; };
function groundAt(x: number, y: number): string | null {
  if (MAP === "farm" && x < N + 4) return farmGround(x, y);
  if (MAP === "arena") return inArena(x, y) ? ((x + y) % 2 ? "#3c3f44" : "#404348") : null;
  if (MAP === "place" || MAP === "district") return surfaceAt(x, y) ? ((x + y) % 2 ? "#3b3f46" : "#3f434a") : null;
  const v = (x * 7 + y * 13) % 5 === 0, alt = (x + y) % 2 === 1;
  if (x >= N + 4) {
    const rm = ROOMS.find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.d);
    if (!rm) return null;
    return rm.floor === "carpet" ? (alt ? "#3a3f4a" : "#3d4250") : rm.floor === "wood" ? (y % 2 ? "#5a4030" : "#634634") : (v ? "#4a4d52" : alt ? "#43464b" : "#46494e");
  }
  if (x < 0 || y < 0 || x >= N || y >= N) return x < -2 || y < -2 || x >= N + 2 || y >= N + 2 ? (alt ? "#1c211c" : "#1f241e") : (alt ? "#2a2c2f" : "#2c2e31");
  if ((y >= ROAD_EW[0] && y < ROAD_EW[1]) || (x >= ROAD_NS[0] && x < ROAD_NS[1])) return v ? "#2f3134" : alt ? "#2a2c2f" : "#2c2e31";
  if (inYard(x, y)) return v ? "#4a463f" : alt ? "#3f3b35" : "#433f38";
  if (inLot(x, y)) return v ? "#303236" : alt ? "#2d2f33" : "#2f3135";
  return v ? "#3a3d40" : alt ? "#33363a" : "#36393d";
}
function buildYard(seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
  const objs: Obj[] = [];
  let s = 1;
  const add = (x: number, y: number, w: number, d: number, kind: Kind, extra: Partial<Obj> = {}): void => { objs.push({ x, y, w, d, kind, seed: s++, solid: true, ...extra }); };
  if (MAP === "place") return buildPlace(objs, add, seed);
  if (MAP === "district") return buildDistrict(objs, add, seed);
  if (MAP === "arena") return buildArena(objs, add);
  const farm = MAP === "farm" ? layFarm(add) : null;
  // the edge: a chain-link fence north and west, a wall south and east; gaps where the ways out are
  if (!farm) for (let i = 0; i < N; i++) {
    if (!(i >= 20 && i <= 23)) add(i, 0, 1, 0.25, "fence");
    if (!(i >= 30 && i <= 32)) add(0, i, 0.25, 1, "fence");
    add(i, N - 0.25, 1, 0.25, "wall");
    if (!(i >= 13 && i <= 15)) add(N - 0.25, i, 0.25, 1, "wall");
  }
  if (!farm) {
  const cont = ["#a33a2c", "#2f6b8f", "#3f7a4a", "#c08a2c", "#6b4a7a", "#8a8f96"];
  // north west: warehouses, a forklift, crates and a skip
  add(3, 3, 7, 5, "warehouse", { col: "#5d6670" }); add(3, 10, 6, 5, "warehouse", { col: "#566158" }); add(12, 3, 5, 6, "warehouse", { col: "#6b5a4c" });
  add(13, 11, 1.2, 2.2, "forklift"); add(10.4, 10.4, 0.9, 0.9, "crates"); add(10.2, 5.6, 1.2, 1.2, "pallet"); add(9.8, 13.6, 2, 1.2, "skip");
  add(2.2, 9.0, 0.7, 0.7, "barrel", { round: true }); add(15.6, 10.2, 0.7, 0.7, "barrel", { round: true }); add(11.6, 1.6, 0.9, 0.9, "tyres", { round: true });
  add(17.3, 1.0, 1.6, 1.6, "shed");   // the gatehouse
  // north east: rows of containers on gravel, some stacked two high, with aisles between
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) {
    if ((r === 1 && k === 2) || (r === 2 && k === 0)) continue;
    add(24 + k * 4.2, 3 + r * 2.8, 3.6, 1.2, "container", { col: cont[(r * 4 + k) % cont.length]!, tall: (r + k * 3) % 3 === 0 });
  }
  add(41.2, 9.6, 1.2, 3.4, "container", { col: cont[3]! }); add(23.2, 12.6, 0.9, 0.9, "crates"); add(39.6, 1.4, 1.4, 0.8, "drums");
  // the rail line and a wagon on it, to the tunnel in the east wall
  add(26.5, RAIL_Y - 0.6, 5.5, 1.2, "boxcar");
  // the roads: lamps at the crossing; bollards along the car park
  for (let k = 0; k < 6; k++) add(2.6 + k * 2.6, 20.4, 0.24, 0.24, "bollard", { round: true });
  // south west: the car park, three rows of bays
  for (const y of [23, 30, 37]) for (let k = 0; k < 5; k++) if ((k * 7 + y) % 5 !== 1) add(2.3 + k * 2.9, y, 1.8, 3.4, "car");
  add(15.8, 33.4, 0.9, 0.9, "tyres", { round: true }); add(2.4, 41.6, 2, 1.2, "skip");
  // south east: the office, the loading dock with two trailers backed onto it, fuel tanks behind a fence, a generator
  add(24, 23, 8, 6, "office"); add(33, 22, 9, 7, "warehouse", { col: "#5b5466" }); add(33, 29, 9, 1.3, "dock");
  add(34.4, 30.3, 1.3, 3.8, "container", { col: "#d6d1c4" }); add(38.6, 30.3, 1.3, 3.8, "container", { col: "#2f6b8f" });
  add(36.2, 37.2, 2.6, 2.6, "tank", { round: true }); add(39.6, 37.2, 2.6, 2.6, "tank", { round: true });
  for (let i = 35; i < 43; i++) if (i !== 38) add(i, 35.8, 1, 0.25, "fence");
  add(29.4, 36.3, 1.6, 1, "generator"); add(24.6, 38.6, 2, 1.2, "skip"); add(31, 31.2, 1.2, 1.2, "pallet"); add(27.6, 41.4, 1.4, 0.8, "drums");
  add(23.2, 31.8, 0.7, 0.7, "barrel", { round: true }); add(30.6, 39.6, 0.7, 0.7, "barrel", { round: true });
  // lamps along the roads and in each area
  for (const [x, y] of [[17.6, 15.6], [22.4, 15.6], [17.6, 20.4], [22.4, 20.4], [1.0, 13.4], [42.2, 20.4], [9.6, 27.0], [9.6, 34.4], [30.0, 21.2],
    [11.0, 2.2], [30.0, 1.2], [1.2, 24.0], [42.6, 33.0], [30.0, 42.6], [36.5, 9.9], [1.2, 6.0]]) add(x! - 0.12, y! - 0.12, 0.24, 0.24, "lamp", { round: true });
  // the North Fuel forecourt in front of the office (south east): pumps under a canopy (walk under it: it fades; only
  // its two posts stop you), the price sign, vending machines and an ice chest, concrete blocks off the road
  const prop = (id: string, cx: number, cy: number, extra: Partial<Obj> = {}): void => { const [w, d] = RS[id]!; add(cx - w / 2, cy - d / 2, w, d, "prop", { prop: id, ...extra }); };
  prop("canopy", 27.5, 32.6, { solid: false, fade: true });
  for (const px of [25.565, 29.435]) add(px - 0.115, 32.4, 0.23, 0.4, "prop");   // (its posts: solid, drawn by the canopy)
  prop("fuel_pump", 26.7, 32.6); prop("fuel_pump", 28.3, 32.6); prop("fuel_sign", 23.6, 30.6);
  prop("soda_machine", 30.1, 29.45); prop("snacks_machine", 31.2, 29.45); prop("ice_chest", 24.0, 29.5); prop("road_block", 23.0, 34.6);
  }
  for (const o of objs) if (o.kind === "car") o.car = pickCar(o.w > o.d ? "lr" : "ll", o.seed * 13);
  const r = rng(seed);
  let id = 1;
  const stash = (x: number, y: number, kind: Stash["kind"], label: string): Stash => {
    const pool = POOL[kind], n = 3 + Math.floor(r() * 3), items: Item[] = [];
    for (let k = 0; k < n; k++) { const p = pool[Math.floor(r() * pool.length)]!; items.push({ ...p, id: id++ }); }
    return { id: id++, x, y, kind, label, items, revealed: 0 };
  };
  // a guest's yard has half the stashes (the server's raid fills them all)
  // the inside of the buildings and containers you can walk into: rooms of their own, laid out away from the yard
  const doors: Door[] = [];
  for (const [ri, rm] of ROOMS.entries()) {
    const { x, y, w, d } = rm, fo = farm ? FARM_OUT[ri]! : null, outside: [number, number] = fo ? [fo[0], fo[1]] : rm.outside, back = fo ? fo[2] : rm.outBack ?? 0.35;
    if (rm.plate) for (const b of plateColliders()) add(x + b.x, y + b.y, b.w, b.d, b.kind as Kind, { plate: true });   // (drawn by the plate)
    else {
    add(x, y - 0.2, w, 0.2, "iwall", { col: rm.wall }); add(x - 0.2, y - 0.2, 0.2, d + 0.2, "iwall", { col: rm.wall });
    add(x - 0.2, y + d, w + 0.4, 0.2, "iwall", { col: rm.wall, low: true }); add(x + w, y - 0.2, 0.2, d + 0.2, "iwall", { col: rm.wall, low: true });
    }
    for (const [k, ox, oy, ow, od, extra] of rm.things) add(x + ox, y + oy, ow, od, k, extra ?? {});
    const what = farm ? ["barn", "garage", "farmhouse", "shed", "container", "container", "trailer"][ri]! : rm.name;
    doors.push({ x: outside[0], y: outside[1], to: [x + rm.inside[0], y + rm.inside[1]], label: `Go into the ${what}` });
    doors.push({ x: x + rm.exit[0], y: y + rm.exit[1], to: [outside[0], outside[1] + back], label: "Go back out" });
  }
  for (const o of objs) if (o.kind === "container" && ROOMS.some((rm) => rm.from === `${o.x},${o.y}`)) o.enter = true;
  const stashes: Stash[] = allSpots().map(([x, y, k, l, b], i) => { const st = stash(x, y, k, l); if (b) st.box = b; if (i % 2 && i < 18) st.items = []; return st; });
  if (farm) {
    const fr = rng(4242), decor: Decor[] = [];
    for (let k = 0; k < 90; k++) { const x = 1 + fr() * (N - 2), y = 1 + fr() * (N - 2); if (!farmWater(x, y)) decor.push({ x, y, kind: (["leaves", "mud", "leaves", "puddle"] as const)[k % 4]!, s: 0.5 + fr() * 0.7 }); }
    return { objs, stashes, zones: farm.zones, spawn: farm.spawn, decor, doors };
  }
  const zones: Zone[] = [{ x: 21.5, y: 1.2, r: 1.6, name: "North gate" }, { x: 1.2, y: 31, r: 1.5, name: "Fence hole" }, { x: N - 1.2, y: RAIL_Y, r: 1.5, name: "Rail tunnel" }];
  const decor: Decor[] = [];
  const kinds = ["puddle", "crack", "weed", "oil", "crack", "weed", "litter", "litter"] as const;
  for (let k = 0; k < 220; k++) decor.push({ x: 1 + r() * (N - 2), y: 1 + r() * (N - 2), kind: kinds[Math.floor(r() * kinds.length)]!, s: 0.4 + r() * 0.8 });
  for (const [x, y] of [[20, 12], [20, 26], [8, 18], [31, 18], [40, 18], [20, 38]]) decor.push({ x: x!, y: y!, kind: "drain", s: 1 });
  // tyre marks on the roads, arrows painted on them (s: which way), weeds along the walls and fences
  for (let k = 0; k < 14; k++) decor.push({ x: 2 + r() * (N - 4), y: ROAD_EW[0] + 0.4 + r() * 2.2, kind: "skid", s: 0.6 + r() * 0.8 });
  for (let k = 0; k < 8; k++) decor.push({ x: ROAD_NS[0] + 0.4 + r() * 2.2, y: 2 + r() * (N - 4), kind: "skid", s: -(0.6 + r() * 0.8) });
  for (const [x, y, d] of [[8, 17.3, 1], [33, 18.7, 3], [19.3, 8, 2], [20.7, 30, 4]]) decor.push({ x: x!, y: y!, kind: "arrow", s: d! });
  for (let k = 0; k < 60; k++) { const t = r() * N, side = Math.floor(r() * 4); decor.push({ x: side === 0 ? t : side === 1 ? 0.5 + r() * 0.4 : side === 2 ? t : N - 0.6 - r() * 0.3, y: side === 0 ? 0.5 + r() * 0.4 : side === 2 ? N - 0.6 - r() * 0.3 : t, kind: "weed", s: 0.5 + r() * 0.7 }); }
  return { objs, stashes, zones, spawn: [41.6, 42.3], decor, doors };
}

// A place's inside (MAP "place"): its walls (tall at the back, low at the front so you see in, a gap for the front
// door and between the rooms), its furniture, its stashes; the way out is the front door.
// The arena (owner, 2026-12-17: "make an arena thats just a flat ground. with a shop in the middle"): zombie mode on an
// open square of concrete inside a low wall, a floodlight in each corner; the supply truck stands in the middle and the
// zombies come in over every side. Nothing to hide behind.
const ARENA = { x0: 8, y0: 8, x1: 36, y1: 36 };
const inArena = (x: number, y: number): boolean => x >= ARENA.x0 && x < ARENA.x1 && y >= ARENA.y0 && y < ARENA.y1;
function buildArena(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
  const { x0, y0, x1, y1 } = ARENA;
  for (let i = x0; i < x1; i++) { add(i, y0 - 0.3, 1, 0.3, "wall"); add(i, y1, 1, 0.3, "wall"); }
  for (let i = y0; i < y1; i++) { add(x0 - 0.3, i, 0.3, 1, "wall"); add(x1, i, 0.3, 1, "wall"); }
  for (const [x, y] of [[x0 + 1.2, y0 + 1.2], [x1 - 1.2, y0 + 1.2], [x0 + 1.2, y1 - 1.2], [x1 - 1.2, y1 - 1.2]] as Array<[number, number]>) add(x - 0.12, y - 0.12, 0.24, 0.24, "lamp", { round: true });
  return { objs, stashes: [], zones: [], spawn: [22, 23.8], decor: [], doors: [] };
}
function buildPlace(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void, seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
  const b = blueprintOf(PLACE.kind), x0 = PX0, y0 = PY0, x1 = x0 + b.w, y1 = y0 + b.d, wall = "#5b6472";
  add(x0, y0 - 0.2, b.w, 0.2, "iwall", { col: wall }); add(x0 - 0.2, y0 - 0.2, 0.2, b.d + 0.2, "iwall", { col: wall });
  add(x1, y0 - 0.2, 0.2, b.d + 0.2, "iwall", { col: wall, low: true });
  add(x0 - 0.2, y1, b.door - 0.9 + 0.2, 0.2, "iwall", { col: wall, low: true }); add(x0 + b.door + 0.9, y1, b.w - b.door - 0.9 + 0.2, 0.2, "iwall", { col: wall, low: true });
  // the wall between the rooms, a doorway in it (left of the middle)
  const gap = Math.round(b.w * 0.42);
  add(x0, y0 + b.split, gap - 0.8, 0.18, "iwall", { col: wall, low: true }); add(x0 + gap + 0.8, y0 + b.split, b.w - gap - 0.8, 0.18, "iwall", { col: wall, low: true });
  for (const [id, x, y, extra] of b.props) {
    const art = id.startsWith("rs:") ? id.slice(3) : id, [w, d, h] = id.startsWith("rs:") ? RS[art]! : DP[id]!;
    add(x0 + x - w / 2, y0 + y - d / 2, w, d, "prop", { prop: art, ph: h, ...(extra ?? {}) });
  }
  for (const [x, y] of b.cars ?? []) add(x0 + x - 0.9, y0 + y - 1.7, 1.8, 3.4, "car");
  // the person inside stands still: a collider where they are (drawn as a person)
  add(x0 + b.npc[0] - 0.25, y0 + b.npc[1] - 0.25, 0.5, 0.5, "prop", { round: true });
  for (const o of objs) if (o.kind === "car") o.car = pickCar(o.w > o.d ? "lr" : "ll", o.seed * 13);
  const r = rng(seed);
  let id = 1;
  const stashes: Stash[] = allSpots().map(([x, y, kind, label, box]) => {
    const pool = POOL[kind], n = 3 + Math.floor(r() * 3), items: Item[] = [];
    for (let k = 0; k < n; k++) { const q = pool[Math.floor(r() * pool.length)]!; items.push({ ...q, id: id++ }); }
    const st: Stash = { id: id++, x, y, kind, label, items, revealed: 0 };
    if (box) st.box = box;
    if (label === "hidden stash") st.secret = true;
    return st;
  });
  const decor: Decor[] = [];
  for (let k = 0; k < 18; k++) decor.push({ x: x0 + 0.6 + r() * (b.w - 1.2), y: y0 + 0.6 + r() * (b.d - 1.2), kind: k % 3 ? "litter" : "crack", s: 0.4 + r() * 0.5 });
  return { objs, stashes, zones: [{ x: x0 + b.door, y: y1 + 1.0, r: 0.9, name: "Front door" }], spawn: [x0 + b.door, y1 - 0.8], decor, doors: [] };
}

// The neighbourhood (MAP "district"). Buildings: [registry id, footprint w, d, height, x, y (centre), front: "s" (toward
// the camera, the far blocks) or "n" (the near blocks, seen from behind), the blueprint inside or ""]
const D_BUILD: Array<[string, number, number, number, number, number, "s" | "n", string]> = [
  ["city.diner", 6, 4, 6, 5.5, 15.6, "s", "food"], ["city.bank", 8, 5, 8, 13.6, 15.1, "s", "bank"],
  ["city.pawn_shop", 5, 4, 6, 29.6, 15.6, "s", "pawn"], ["city.clinic", 6, 5, 8, 36.6, 15.1, "s", "hospital"],
  // (the near block: sharp front-facing pictures, their doors on the side you see; owner: "make sure nothing is blurry")
  ["city.house", 6, 5, 6, 4.9, 28.9, "s", "black"], ["city.supermarket", 10, 6, 8, 13.2, 29.4, "s", "shop"],
  ["city.laundromat", 5, 4, 5, 29.4, 28.4, "s", "shop"], ["city.brick_flats", 7, 5, 10, 37, 28.9, "s", "office"],
];
function buildDistrict(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void, seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
  const r0 = rng(districtSeed()), doors: Door[] = [];
  // the server's spots by kind, handed out as the neighbourhood asks for them
  const pools = new Map<string, number[]>();
  SPOT_KIND.forEach((k, i) => { const l = pools.get(k) ?? []; l.push(i + 1); pools.set(k, l); });
  const spots: Spot[] = SPOT_KIND.map((k, i) => [-300 - i * 3, -300, k as StashKind, k[0]!.toUpperCase() + k.slice(1)]);
  const take = (kind: string, x: number, y: number, label?: string, box?: { x: number; y: number; w: number; d: number }): boolean => {
    const n = pools.get(kind)?.shift();
    if (!n) return false;
    spots[n - 1] = [x, y, kind as StashKind, label ?? (kind[0]!.toUpperCase() + kind.slice(1)), ...(box ? [box] : [])] as Spot;
    return true;
  };
  const put = (id: string, cx: number, cy: number, w: number, d: number, h: number, extra: Partial<Obj> = {}): void => add(cx - w / 2, cy - d / 2, w, d, "prop", { prop: id, ph: h, ...extra });
  // the hidden stash first (a safe, in an alley corner), when this neighbourhood has one
  const secretAt: [number, number] = [[2.2, 2.4], [41.6, 2.6], [2.4, 41.4], [41.4, 41.6]][districtSeed() % 4] as [number, number];
  const secret = districtSeed() % 10 < dTier().secret && take("safe", secretAt[0], secretAt[1], "hidden stash");
  // buildings; the four you can walk into get a door on the street side and an inside off to the east
  SCENE.rooms = []; SCENE.guards = [];
  let ri = 0;
  // (every building can be walked into and searched: owner, "in the raids majority of the buildings i cant loot")
  const enter = D_BUILD.filter((q) => q[7]).map((q) => q[0]);
  for (const [id, w, d, h, cx, cy, front, inside] of D_BUILD) {
    put(id, cx, cy, w, d, h, { fade: true });
    if (!inside || !enter.includes(id)) continue;
    const bp = blueprintOf(inside), rx = 62 + (ri % 2) * 20, ry = 2 + Math.floor(ri / 2) * 14,   // (the insides: two columns, off to the east)
      outside: [number, number] = [cx, front === "s" ? cy + d / 2 + 0.55 : cy - d / 2 - 0.55];
    const rm: Room = { name: id.replace(/^city\.|^district\.|-rear$/g, "").replace(/_/g, " "), x: rx, y: ry, w: bp.w, d: bp.d, floor: bp.floor, wall: "#5b6472", outside,
      inside: [bp.door, bp.d - 1.2], exit: [bp.door, bp.d - 0.4], lights: [[bp.w / 2, bp.d / 2]], things: [], spots: [] };
    SCENE.rooms.push(rm);
    // its walls (tall at the back, low at the front), the wall between its rooms, its furniture, its stashes, its guards
    const wall = rm.wall, x1 = rx + bp.w, y1 = ry + bp.d, gap = Math.round(bp.w * 0.42);
    add(rx, ry - 0.2, bp.w, 0.2, "iwall", { col: wall }); add(rx - 0.2, ry - 0.2, 0.2, bp.d + 0.2, "iwall", { col: wall });
    add(x1, ry - 0.2, 0.2, bp.d + 0.2, "iwall", { col: wall, low: true }); add(rx - 0.2, y1, bp.w + 0.4, 0.2, "iwall", { col: wall, low: true });
    add(rx, ry + bp.split, gap - 0.8, 0.18, "iwall", { col: wall, low: true }); add(rx + gap + 0.8, ry + bp.split, bp.w - gap - 0.8, 0.18, "iwall", { col: wall, low: true });
    for (const [pid, px, py, extra] of bp.props) {
      const art = pid.startsWith("rs:") ? pid.slice(3) : pid, [pw, pd, ph] = pid.startsWith("rs:") ? RS[art]! : DP[pid]!;
      add(rx + px - pw / 2, ry + py - pd / 2, pw, pd, "prop", { prop: art, ph, ...(extra ?? {}) });
    }
    for (const [cxx, cyy] of bp.cars ?? []) { const box = { x: rx + cxx - 0.9, y: ry + cyy - 1.7, w: 1.8, d: 3.4 }; add(box.x, box.y, box.w, box.d, "car"); take("car", box.x + 0.9, box.y + 1.7, "Car", box); }
    for (const [n, sx, sy] of bp.spots) take(SPOT_KIND[n - 1]!, rx + sx, ry + sy);
    for (const [gx, gy] of bp.guards) SCENE.guards.push([rx + gx, ry + gy]);
    doors.push({ x: outside[0], y: outside[1], to: [rx + rm.inside[0], ry + rm.inside[1]], label: `Go into the ${rm.name}` });
    doors.push({ x: rx + rm.exit[0], y: ry + rm.exit[1], to: [outside[0], outside[1] + (front === "s" ? 0.5 : -0.5)], label: "Back out to the street" });
    ri++;
  }
  // parked cars along the kerbs (you can search them)
  for (const [x, y, along] of [[3, 20.1, 1], [8.4, 20.1, 1], [13.8, 20.1, 1], [27.4, 22.1, 1], [33, 22.1, 1], [20.1, 31, 0]] as Array<[number, number, number]>) {
    const box = along ? { x, y, w: 3.4, d: 1.8 } : { x, y, w: 1.8, d: 3.4 };
    add(box.x, box.y, box.w, box.d, "car");
    take("car", box.x + box.w / 2, box.y + box.d / 2, "Car", box);
  }
  // the alleys behind the buildings: skips, crates and bags to search
  for (const [x, y] of [[4, 9.5], [12, 10.5], [30, 9.5], [38, 10.5], [6, 36], [14, 37.5], [31, 36.5], [39, 38]] as Array<[number, number]>) add(x - 1, y - 0.6, 2, 1.2, "skip");
  for (const [k, x, y] of ([["crate", 7, 6], ["crate", 15, 7], ["crate", 33, 6], ["crate", 40.5, 7], ["crate", 3, 37.6], ["crate", 17, 39.5], ["crate", 34, 39], ["crate", 41, 36.6],
    ["bag", 9.5, 9], ["bag", 35.5, 11.6], ["bag", 10, 40.2], ["bag", 28, 40], ["toolbox", 27.6, 8], ["toolbox", 16, 34.6], ["locker", 42.2, 12], ["locker", 2, 12.4]] as Array<[string, number, number]>).slice(0, dTier().alley)) take(k, x, y);
  // the street: lamps at the corners, trees along the pavements, a bus stop, benches, a hydrant
  for (const [x, y] of [[18.6, 18.6], [25.4, 18.6], [18.6, 25.4], [25.4, 25.4], [9, 18.7], [34, 25.3], [18.7, 34], [25.3, 9]] as Array<[number, number]>) add(x - 0.12, y - 0.12, 0.24, 0.24, "lamp", { round: true });
  for (const [x, y] of [[2, 18.8], [16, 18.8], [28, 18.8], [41, 18.8], [2, 25.2], [41, 25.2], [18.8, 4], [25.2, 40]] as Array<[number, number]>) put(r0() < 0.5 ? "city.oak" : "city.maple", x, y, 0.66, 0.66, 5);
  put("city.bench", 30.5, 18.9, 2, 0.6, 0.9); put("city.bench", 11, 25.2, 2, 0.6, 0.9);
  put("city.plant", 25.6, 14, 0.64, 0.64, 1.1);
  // a passer-by at the bus stop: their keys are in one of the alley stashes; they know where the hidden stash is
  SCENE.npc = { x: 27, y: 25.4, who: ["Jules", "Omar", "Tess", "Bo"][districtSeed() % 4]!, role: "waiting for the bus", lines: {
    hi: `${DISTRICT.name}? Rough at night. I dropped my keys out back somewhere in the alleys. Find them for me?`, keys: "Try the bins and crates behind the shops.",
    thanks: "My keys! Thanks. Listen: there's a stash hidden in one of the alley corners. Look for the glint.", tip: "The police walk the main street. Use the alleys.", after: "Stay out of the light." } };
  add(SCENE.npc.x - 0.25, SCENE.npc.y - 0.25, 0.5, 0.5, "prop", { round: true });
  // police on the streets: more the more dangerous the zone
  for (const [x, y] of ([[10, 19.2], [30, 24.8], [19.2, 10], [24.8, 34], [36, 19.2]] as Array<[number, number]>).slice(0, 1 + DISTRICT.danger)) SCENE.guards.push([x, y]);
  SCENE.spots = spots;
  for (const o of objs) if (o.kind === "car") o.car = pickCar(o.w > o.d ? "lr" : "ll", o.seed * 13);
  const r = rng(seed);
  let sid = 1;
  const stashes: Stash[] = spots.map(([x, y, kind, label, box]) => {
    const pool = POOL[kind], n = 3 + Math.floor(r() * 3), items: Item[] = [];
    for (let k = 0; k < n; k++) { const q = pool[Math.floor(r() * pool.length)]!; items.push({ ...q, id: sid++ }); }
    const st: Stash = { id: sid++, x, y, kind, label, items, revealed: 0 };
    if (box) st.box = box;
    if (label === "hidden stash") st.secret = true;
    return st;
  });
  void secret;
  const decor: Decor[] = [];
  for (let k = 0; k < 120; k++) { const x = 1 + r() * (N - 2), y = 1 + r() * (N - 2); decor.push({ x, y, kind: (["litter", "crack", "puddle", "oil", "litter"] as const)[k % 5]!, s: 0.4 + r() * 0.7 }); }
  for (const [x, y] of [[21, 12], [23, 32], [10, 21], [34, 23]] as Array<[number, number]>) decor.push({ x, y, kind: "drain", s: 1 });
  // the ways out: two of the four road ends; you come in at another
  const ends: Array<[number, number, string]> = [[0.9, 22, "West end"], [43.1, 22, "East end"], [22, 0.9, "North end"], [22, 43.1, "South end"]];
  const o = districtSeed() % 4, zones: Zone[] = [ends[(o + 1) % 4]!, ends[(o + 2) % 4]!].map(([x, y, name]) => ({ x, y, r: 1.4, name }));
  const sp = ends[o]!, spawn: [number, number] = [sp[0] === 0.9 ? 2 : sp[0] === 43.1 ? 42 : sp[0], sp[1] === 0.9 ? 2 : sp[1] === 43.1 ? 42 : sp[1]];
  return { objs, stashes, zones, spawn, decor, doors };
}

// The countryside (MAP "farm"): a lake with a pier (north west), a river across the middle with two bridges, a campsite
// and a forest north of it; a farmyard (barn, garage, tractor, hay, containers) and a farmhouse (shed, trailer, garden)
// south of it. Ways out: the jetty, the north track and the east track. Laid out the same for every player.
function layFarm(add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void): { zones: Zone[]; spawn: [number, number] } {
  const taken: Array<{ x: number; y: number; w: number; d: number }> = [];
  const put = (id: string, cx: number, cy: number, extra: Partial<Obj> = {}): void => {
    const [w, d, h] = DP[id]!;
    add(cx - w / 2, cy - d / 2, w, d, "prop", { prop: id, ph: h, ...extra });
    taken.push({ x: cx - w / 2, y: cy - d / 2, w, d });
  };
  // the water: colliders row by row (invisible; drawn by the ground pass), but under the bridges and the pier
  for (let y = 0; y < N; y++) {
    let run = -1;
    for (let x = 0; x <= N; x++) {
      const wet = x < N && farmWater(x + 0.5, y + 0.5) && !FARM_DRY.some((b) => x + 0.5 > b.x && x + 0.5 < b.x + b.w && y + 0.5 > b.y && y + 0.5 < b.y + b.d);
      if (wet && run < 0) run = x;
      if (!wet && run >= 0) { add(run, y, x - run, 1, "prop", { col: "water" }); run = -1; }
    }
  }
  // (bridges and the pier are walked on: drawn with the ground, under everyone; owner: "the bridge isnt layered properly")
  put("district.bridge", 21, 25, { solid: false, flat: true }); put("district.bridge", 37, 25, { solid: false, flat: true });
  put("district.pier", 11, 9, { solid: false, flat: true }); put("district.rowboat", 8.4, 8.6); put("district.mooring-post", 12.7, 10.2);
  // north: the campsite either side of the track, the forest with a cabin and a hunting tower
  put("district.tent", 16, 6); put("district.tent", 16.5, 10.6); put("district.army-tent", 25.5, 6.5); put("city.campfire", 26, 11);
  put("district.logs", 24, 12.5); put("city.picnic_table", 29.5, 10.5);
  put("district.cabin", 36, 7); put("district.watchtower", 40.5, 15.5);
  // south: the farmyard
  put("district.barn", 32, 30.5); put("district.water-tower", 41.5, 30); put("district.garage", 27, 39.5); put("district.tractor", 34, 38.5);
  put("district.hay", 38, 38); put("district.hay", 39.8, 38); put("district.hay", 38.9, 40);
  add(31.2, 41.6, 3.6, 1.2, "container", { col: "#3f7a4a", enter: true }); add(37.0, 41.6, 3.6, 1.2, "container", { col: "#a33a2c", enter: true });
  taken.push({ x: 31.2, y: 41.6, w: 9.4, d: 1.2 });
  // the farmhouse, its shed, the trailer, the garden
  put("city.house", 11, 33); put("district.garden-shed", 4, 38); add(12.5, 40.5, 3.8, 1.3, "container", { col: "#d6d1c4", enter: true }); taken.push({ x: 12.5, y: 40.5, w: 3.8, d: 1.3 });
  put("district.swings", 6.5, 41.5); put("district.pool", 6.5, 28.6); put("district.planter", 4.4, 31.2); put("district.planter", 4.4, 33.4); put("city.flower_bed", 13.4, 37.2);
  // the cars you can search, lamps
  for (const [x, y] of FARM_CARS) { add(x, y, 1.8, 3.4, "car"); taken.push({ x, y, w: 1.8, d: 3.4 }); }
  for (const [x, y] of [[27.7, 33.9], [36.3, 36.4], [10.0, 36.4], [22.5, 27.6], [26.8, 9.6], [19.5, 8.0], [22.5, 22.4]] as Array<[number, number]>) { add(x - 0.12, y - 0.12, 0.24, 0.24, "lamp", { round: true }); taken.push({ x: x - 0.5, y: y - 0.5, w: 1, d: 1 }); }
  // keep clear: the stash spots, the doors, the ways out and the spawn, the tracks
  for (const [x, y] of FARM_SPOTS) taken.push({ x: x - 1, y: y - 1, w: 2, d: 2 });
  for (const [x, y] of FARM_OUT) taken.push({ x: x - 1.2, y: y - 1.2, w: 2.4, d: 2.4 });
  for (const [x, y] of [[11, 7.6], [21, 1.2], [N - 1.2, 35], [21, 43.2], [16, 21]] as Array<[number, number]>) taken.push({ x: x - 2, y: y - 2, w: 4, d: 4 });
  const clear = (x: number, y: number, r: number): boolean => !farmWater(x, y) && !farmTrack(x, y) && x > 0.6 && y > 0.6 && x < N - 0.6 && y < N - 0.6
    && !taken.some((b) => x > b.x - r && x < b.x + b.w + r && y > b.y - r && y < b.y + b.d + r);
  // trees, bushes, rocks, stumps, tall grass: the forest thick, the meadow and the edges thinner (a fixed scatter)
  const fr = rng(777);
  const scatter = (ids: string[], n: number, x0: number, y0: number, x1: number, y1: number, r: number): void => {
    for (let k = 0, tries = 0; k < n && tries < n * 30; tries++) {
      const x = x0 + fr() * (x1 - x0), y = y0 + fr() * (y1 - y0), id = ids[Math.floor(fr() * ids.length)]!;
      if (!clear(x, y, r)) continue;
      put(id, x, y, id === "district.tall-grass" ? { solid: false } : {}); k++;
    }
  };
  scatter(["city.fir", "city.fir", "city.oak", "city.maple", "city.dead_tree"], 26, 29, 1, 43.5, 22.5, 1.1);
  scatter(["district.bush", "district.rocks", "district.stump", "district.tall-grass"], 14, 29, 1, 43.5, 22.5, 0.6);
  scatter(["city.oak", "city.maple", "city.cherry"], 8, 1, 13, 19, 23, 1.2);
  scatter(["district.bush", "district.tall-grass", "district.tall-grass", "district.rocks", "district.logs"], 12, 1, 12, 19, 23, 0.6);
  scatter(["city.fir", "city.oak"], 10, 1, 27, 19, 43.5, 1.2);
  scatter(["city.oak", "city.fir", "district.bush"], 10, 23, 27, 43.5, 43.5, 1.0);
  return {
    zones: [{ x: 11, y: 7.6, r: 1.2, name: "Jetty" }, { x: 21, y: 1.2, r: 1.6, name: "North track" }, { x: N - 1.2, y: 35, r: 1.5, name: "East track" }],
    spawn: [21, 43.2],
  };
}

// The raid on the server (086), signed in: the server rolls every stash, a stash opens in the game's own inventory
// (the same grid, hotbar and drag and drop as on the map), what you carry is what you wear and weight slows you as
// there; getting out you keep or sell each find; not getting out loses the finds, dying loses everything.
export interface RaidFind { slot: number; kind: string; label: string; icon: string; price: number; sell: number; weightG: number }
export interface ShopGood { code: string; label: string; icon: string; price: number; qty: number }
export interface RaidStart { raid: number; seed: number; left: number; stashes: Array<{ inv: number; n: number; kind: string; label: string; count: number }>;
  mode?: string; cash?: number; shop?: ShopGood[]; builds?: Record<string, number> }
// (090) what a raid's end or a kill earned: XP, the level and its title, whether it went up, where it stands
export interface XpGain { xp?: number; xpTotal?: number; level?: number; levelTitle?: string; levelUp?: boolean; xpFloor?: number; xpNext?: number; unlocked?: Unlock[] }
export interface RaidEnd extends XpGain { state: string; finds: RaidFind[]; line: string }
export interface RaidServer {
  start(): Promise<RaidStart>;
  open(inv?: number): Promise<void>;       // a stash beside your inventory; nothing: your inventory alone
  close(): void;
  isOpen(): boolean;
  speed(): number;                         // how fast what you carry lets you move (1: full speed)
  carry(): string;                         // "4.2 kg / 12 kg"
  onStash(f: (inv: number, count: number) => void): void;
  end(raid: number, out: boolean, died?: boolean): Promise<RaidEnd>;
  cash(raid: number, sell: number[]): Promise<{ line: string; cash: number }>;
  body(raid: number, zombie: number): Promise<{ inv: number; count: number }>;   // a fallen zombie's pockets (087)
  icon(code: string): string;              // an inventory icon (svg)
  worn?(): { shirt?: number | undefined; pants?: number | undefined; shoes?: number | undefined } | null;   // what you wear: each thing's condition
  outfit?(): string[];                     // the wardrobe pieces you wear (091, the OD Wardrobe pack): their art IDs
  // a zombie run (088): real cash for kills, the truck's real goods, ammo out of your pockets, healing from your hotbar
  mode?: "raid" | "waves";
  money?(): number | null; holding?(): string | null; second?(): string | null; ammoHeld?(): number; onHeal?(f: (k: { health: number; restore: number; code: string }) => void): void;
  onConsume?(f: (k: { code: string; use: string | null }) => void): void;   // eating, drinking or bandaging up (any mode): the animation
  kill?(raid: number, wave: number): Promise<{ pay: number; cash: number } & XpGain>;
  buy?(raid: number, code: string): Promise<{ line: string; cash: number }>;
  build?(raid: number, kind: string): Promise<{ cash: number; price: number }>;
  repair?(raid: number, cost: number): Promise<{ cash: number; cost: number }>;
  load?(raid: number, n: number): Promise<{ used: number; ammo: number }>;
  // throwing (C): the thing in the picked hotbar cell; one of it to the ground where you stand (it leaves the inventory:
  // the ground's id); one of a kind back off that ground into your pockets
  selected?(): Selected | null; throwOne?(slot: number): Promise<number | null>; pickUp?(kind: string): Promise<boolean>;
  // the weapon slots beside the hotbar (inventory.ts): which hand is out and the pistol's rounds; a tap on one of them
  hands?(s: HandsState): void; onHand?(f: (i: 0 | 1) => void): void;
}
export interface ExtractHooks { look: KianLook; name: string; onClose(): void; onDone?(result: { extracted: boolean; loot: Item[] }): void; server?: RaidServer | null; mode?: "raid" | "waves" | "duel"; sandbox?: boolean;
  // multiplayer (owner: "improve the multiplayer"): the live room this scene shares (room.ts), the yard's shared seed, your party
  room?: LiveRoom | null; roomSeed?: string; party?: number;
  map?: MapId;   // which map (the yard unless "farm")
  place?: PlaceRef;   // exploring a place on the city map (its inside: MAP "place")
  district?: DistrictRef;   // raiding a neighbourhood (a raid zone on the city map: MAP "district")
  // The wardrobe (the OD Wardrobe pack): the latest confirmed look, even when all clothing slots are empty. Keep this
  // getter synchronous; rebuild the look on inventory or profile changes. Without it, the found clothes you wear
  // (server.outfit()) dress you, and wearing none you are the 3D character.
  wardrobeLook?(): WardrobeLook;
  onLobby?(): void }   // zombie mode: back to its lobby (another map or mode)
// ---- zombie mode's shop: weapons (your punch hits harder and further), items, and base parts (all configurable)
interface Weapon { id: string; label: string; icon: string; price: number; damage: number; reach: number; arc: number }
const WEAPONS: Weapon[] = [
  { id: "fists", label: "Fists", icon: "👊", price: 0, damage: 22, reach: 1.2, arc: 1.2 },
  { id: "knuckles", label: "Brass knuckles", icon: "🥊", price: 150, damage: 32, reach: 1.2, arc: 1.2 },
  { id: "bat", label: "Baseball bat", icon: "🏏", price: 400, damage: 42, reach: 1.55, arc: 1.6 },
  { id: "pipe", label: "Lead pipe", icon: "🔧", price: 650, damage: 55, reach: 1.5, arc: 1.4 },
  { id: "axe", label: "Fire axe", icon: "🪓", price: 1100, damage: 80, reach: 1.6, arc: 1.5 },
];
interface Good { id: string; label: string; icon: string; price: number; about: string; kind: "item" | "build"; hp?: number; w?: number; d?: number }
const GOODS: Good[] = [
  { id: "bandage", label: "Bandage", icon: "🩹", price: 60, about: "+30 health (key 1)", kind: "item" },
  { id: "medkit", label: "Medkit", icon: "🧰", price: 180, about: "Full health (key 2)", kind: "item" },
  { id: "drink", label: "Energy drink", icon: "🥤", price: 100, about: "Faster for 20 s (key 3)", kind: "item" },
  { id: "wood", label: "Wooden barricade", icon: "🪵", price: 90, about: "Blocks zombies until they break it", kind: "build", hp: 160, w: 2, d: 0.48 },
  { id: "metal", label: "Metal barricade", icon: "🧱", price: 260, about: "Much tougher", kind: "build", hp: 480, w: 2, d: 0.48 },
  { id: "spikes", label: "Spike strip", icon: "📍", price: 140, about: "Hurts zombies that cross it", kind: "build", hp: 1, w: 2, d: 0.48 },
];
interface Build { id: number; kind: "wood" | "metal" | "spikes"; x: number; y: number; w: number; d: number; hp: number; max: number; solid: boolean; hitT: number }
const WAVE_BREAK_S = 45;      // between waves: time to get to the supply truck and loot (owner: "give time inbetween rounds")
const FIRST_BREAK_S = 15;     // before the first
// spawning (owner: "delay some zombies so all of them dont spawn at the same time so the player has a fighting chance"):
// in small groups with a pause between, and never more than so many up at once
const SPAWN = { group: [2, 4] as [number, number], inGroupS: 0.9, pauseS: [5, 8] as [number, number], aliveBase: 3, alivePerWave: 1, aliveMax: 14 };
// The pistol (owner: "add the gun, cause its hard to kill zombies with no gun"): bought at the supply truck, fired the
// way you face (left click) at the first zombie in line within range (a little aim help), walls stop the shot; up
// close it strikes with the butt instead (no ammo); R reloads, G (the "swap" key, controls.ts) switches between it and your melee weapon.
// where a shot leaves the gun, measured on the pistol art (tools: the cyan light on the gun in pistolhold, walk, run and
// fire, all alike): for each facing row, sheet pixels right of and above the feet (the figure stands about 221 px tall),
// pushed a little further along the barrel. Facing the camera or away, the gun is in front of or behind the body.
const GUN_AT: Array<[number, number]> = [[-5.47,112.74],[55.49,120.84],[83.95,143.41],[63.22,167.23],[5.47,178.34],[-55.49,170.25],[-83.95,147.68],[-63.22,123.86]];
const FIG_PX = 229.89;
const GUN = { price: 500, mag: 12, damage: 45, range: 9, help: 0.42, cooldown: 0.28, reloadS: 1.0, ammoPrice: 40, ammoBox: 24, bash: 30, bashReach: 1.05 };
const KILL_CASH = (wave: number): number => 10 + wave * 3;
// what stashes, cars, rooms and bodies hold in zombie mode (owner: "i cant loot in zombie mode, search buildings or see
// my inventory"): taken all at once when searched; empty ones fill again as the waves go on
const ZLOOT: Array<Omit<Item, "id">> = [
  { label: "Cash", value: 40, kg: 0, icon: "💵", rarity: "common" }, { label: "Cash", value: 90, kg: 0, icon: "💵", rarity: "uncommon" },
  { label: "Bandage", value: 0, kg: 0, icon: "🩹", rarity: "common" }, { label: "Medkit", value: 0, kg: 0, icon: "🧰", rarity: "rare" },
  { label: "Energy drink", value: 0, kg: 0, icon: "🥤", rarity: "uncommon" }, { label: "Ammo", value: 12, kg: 0, icon: "📦", rarity: "uncommon" },
  { label: "Brass knuckles", value: 0, kg: 0, icon: "🥊", rarity: "rare" }, { label: "Baseball bat", value: 0, kg: 0, icon: "🏏", rarity: "epic" },
];
const ZLOOT_W = [26, 10, 22, 6, 12, 16, 5, 3];
const RESTOCK = 0.4;          // of the empty stashes, refilled when a wave starts
const SEARCH_S = 1.2;
const FIND_R = 8, FLARE_R = 15;   // you have found the way out within FIND_R; its flare shows within FLARE_R
const BODY_S = 90;             // a fallen zombie lies this long (search its pockets)          // searching a stash before it opens (on the server raid)

export function openExtraction(host: HTMLElement, hooks: ExtractHooks): { close(): void; ready: Promise<void> } {
  injectStyles();
  // a profile beyond the body (face, hair, beard) or a host look: the player is drawn in the wardrobe from the start
  const lookFields = hooks.look as Record<string, number | undefined>;
  const hasProfile = !!hooks.wardrobeLook ||
    ["head", "hairColor", "beard", "beardColor", "cut"].some((key) => lookFields[key] !== undefined);
  // one live rig for both default and dressed characters (player-playback)
  const playerAppearance = loadWardrobe();
  // in a room, everyone builds the same yard (the room's seed); alone, a new one each time
  MAP = hooks.district ? "district" : hooks.place ? "place" : hooks.map === "farm" ? "farm" : hooks.map === "arena" && hooks.mode === "waves" ? "arena" : "yard";
  if (hooks.place) PLACE = hooks.place;
  if (hooks.district) DISTRICT = hooks.district;
  const seedOf = (t: string): number => { let h = 2166136261; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 16777619); } return Math.abs(h) % 2 ** 31; };
  const { objs, stashes, zones, spawn, decor, doors } = buildYard(hooks.room ? seedOf(hooks.roomSeed ?? "yard") : Math.floor(Math.random() * 2 ** 31));
  // ---- zombie mode (owner, 2026-12-16: "do a zombie mode, where its endless zombie waves, where you can go to shop to buy
  // weapons, items, and build a base. and you earn money by killing zombies"): the same yard, no stashes, rooms or
  // ways out; waves that keep coming, harder each time; cash for each kill (this mode's own, for this game) spent at
  // the supply truck on weapons, items and base parts you place yourself
  const waves = hooks.mode === "waves";
  // a duel (owner: "keep going"): the yard with nothing but the players in the room: no zombies, loot, clock or raid;
  // everyone is fair game, a knockout puts you back in after a moment, and the room keeps score
  const duel = hooks.mode === "duel";
  const room = hooks.room ?? null;
  const ZZ = { ...Z };
  if (MAP === "place" || MAP === "district") Object.assign(ZZ, { see: 3.5, lose: 7, chase: 2.0, damage: 12 });   // (guards: they notice you close by, and give up sooner)
  if (duel) { zones.length = 0; stashes.length = 0; }
  if (waves) {
    zones.length = 0;
    const [kx, ky, sx, sy] = MAP === "farm" ? [14.5, 21.8, 16, 21.0] : MAP === "arena" ? [20.7, 21.3, 22, 23.8] : [13.6, 14.6, 14.9, 17.2];
    objs.push({ x: kx, y: ky, w: 2.6, d: 1.4, kind: "kiosk", seed: 999, solid: true }); spawn[0] = sx; spawn[1] = sy;
  }
  const builds: Build[] = [];
  const localMovement = true;   // (the motion pack's crouch and dive, in every mode: raids, zombie runs, co-op and duels; owner: "all modes")
  const K = (a: Action): string => keyLabel(keyOf(a));   // (the player's own keys, controls.ts)
  const HELP = (localMovement ? `${K("crouch")} crouch · ${K("prone")} prone · ${K("dive")} dive · ${K("jump")} jump · ${hooks.server ? `${K("throw")} throw · ` : ""}${waves || hooks.server ? `${K("swap")} swap · ` : ""}` : "") + (hooks.mode === "duel" ? "WASD move · Shift sprint · left click punch · right click kick · knock the others out" : waves ? "WASD move · Shift sprint · left click punch / shoot · right click kick · E search, shop, doors · 1-5 hotbar · R reload · I inventory"
    : "WASD or arrows to move · Shift to sprint · E to search · left click to punch · right click to kick · find the way out before the clock runs out")   // what you have built: barricades (solid, zombies break them) and spike strips
  const solids = objs.filter((o) => o.solid && o.w > 0.01 && o.d > 0.01);
  const stashBox = (st: Stash): { x: number; y: number; w: number; d: number } => {
    if (st.box) return st.box;
    const art = stashArt(st.kind, st.id), [w, d] = art ? artSize(art) : [0.6, 0.5];
    return { x: st.x - Math.max(0.6, w) / 2, y: st.y - Math.max(0.5, d) / 2, w: Math.max(0.6, w), d: Math.max(0.5, d) };
  };

  // ---- collision: the player's circle pushed out of every box and circle it overlaps (it slides along them)
  function resolve(px: number, py: number, rad = R): [number, number] {
    let x = px, y = py;
    const pushOut = (o: { x: number; y: number; w: number; d: number }): void => {
      const qx = Math.max(o.x, Math.min(x, o.x + o.w)), qy = Math.max(o.y, Math.min(y, o.y + o.d));
      const dx = x - qx, dy = y - qy, d = Math.hypot(dx, dy);
      if (d >= rad) return;
      if (d > 1e-6) { x = qx + dx / d * rad; y = qy + dy / d * rad; return; }
      const l = x - o.x, rg = o.x + o.w - x, t = y - o.y, bt = o.y + o.d - y, m = Math.min(l, rg, t, bt);
      if (m === l) x = o.x - rad; else if (m === rg) x = o.x + o.w + rad; else if (m === t) y = o.y - rad; else y = o.y + o.d + rad;
    };
    for (let pass = 0; pass < 3; pass++) {
      for (const o of solids) {
        if (o.x - rad > x || o.x + o.w + rad < x || o.y - rad > y || o.y + o.d + rad < y) continue;
        if (o.round) {
          const cx = o.x + o.w / 2, cy = o.y + o.d / 2, rr = Math.min(o.w, o.d) / 2 + rad, dx = x - cx, dy = y - cy, d = Math.hypot(dx, dy);
          if (d < rr && d > 1e-6) { x = cx + dx / d * rr; y = cy + dy / d * rr; }
        } else pushOut(o);
      }
      for (const st of stashes) if (!(st.secret && !st.found)) pushOut(stashBox(st));
      for (const bd of builds) if (bd.solid && bd.hp > 0) pushOut(bd);
      const rm = roomAt(px, py);
      if (rm) { x = Math.max(rm.x + rad, Math.min(rm.x + rm.w - rad, x)); y = Math.max(rm.y + rad, Math.min(rm.y + rm.d - rad, y)); }
      else { x = Math.max(rad, Math.min(N - rad, x)); y = Math.max(rad, Math.min(N - rad, y)); }
    }
    return [x, y];
  }

  const root = document.createElement("div");
  root.className = "xr";
  root.dataset.mode = hooks.mode ?? "raid";
  // Use the same inventory renders in shop tiles, local loot and hotbar.
  const stockIds: Readonly<Record<string, string>> = {
    "Ammo": "ammo_9mm",
    "Angle grinder": "angle_grinder",
    "Bandage": "bandage",
    "Baseball bat": "baseball_bat",
    "Bottle of water": "water",
    "Brass knuckles": "brass_knuckles",
    "Car battery": "car_battery",
    "Cash": "cash",
    "Cash bundle": "cash_bundle",
    "Copper wire": "copper_wire",
    "Diamond ring": "diamond_ring",
    "Duct tape": "duct_tape",
    "Energy bar": "energy_bar",
    "Energy drink": "energy_drink",
    "Gold bars": "gold_bar",
    "Gold necklace": "necklace",
    "Headphones": "headphones",
    "Keycard": "keycard",
    "Laptop": "laptop",
    "Medkit": "first_aid",
    "Phone": "phone_3",
    "Power drill": "power_drill",
    "Screwdriver": "screwdriver",
    "Spark plugs": "spark_plugs",
    "Sunglasses": "sunglasses",
    "Wallet": "wallet",
    "Work gloves": "work_gloves",
    "Wrench set": "wrench_set",
    "Wristwatch": "watch",
    "knuckles": "brass_knuckles",
    "bat": "baseball_bat",
    "pipe": "pipe",
    "axe": "axe",
    "bandage": "bandage",
    "medkit": "first_aid",
    "drink": "energy_drink",
    "wood": "wood",
    "metal": "metal",
    "spikes": "spikes",
    "pistol": "pistol",
    "ammo": "ammo_9mm",
    "gun": "pistol"
  };
  const missingStock = new Set<string>();
  function stockImage(id:string, fallback:string, size=30):string {
    const asset = Object.hasOwn(stockIds,id) ? stockIds[id] : undefined;
    if (!asset || missingStock.has(asset)) return fallback;
    const alt = fallback.replace(/[&<>"']/g, "");
    return `<img data-stock="${asset}" src="art/stock3d/icons/${asset}.webp" alt="${alt}" draggable="false" width="${size}" height="${size}" style="vertical-align:middle;object-fit:contain;pointer-events:none">`;
  }
  root.addEventListener("error", e => {
    const img=e.target;
    if (img instanceof HTMLImageElement && img.dataset.stock) {
      missingStock.add(img.dataset.stock);
      img.replaceWith(document.createTextNode(img.alt));
    }
  }, true);
  root.innerHTML = `<canvas></canvas>
    <header class="xr-top"><div class="xr-title"><b>${hooks.mode === "waves" ? "Zombie mode" : hooks.mode === "duel" ? "Duel" : "Extraction"}</b><span>${hooks.mode === "waves" ? MAP_NAMES[hooks.map === "farm" ? "farm" : hooks.map === "arena" ? "arena" : "yard"].waves : hooks.mode === "duel" ? "Fists only · first to knock the others out" : (hooks.district ? `Raiding · ${hooks.district.name.replace(/[<>&"]/g, "")} ${"★".repeat(hooks.district.danger)}` : hooks.place ? `Exploring · ${hooks.place.name.replace(/[<>&"]/g, "")}` : MAP_NAMES[hooks.map === "farm" ? "farm" : "yard"].raid)}</span><em class="xr-mp" id="xr-mp" hidden></em></div>
      <div class="xr-clock" id="xr-clock">6:00</div><div class="xr-talk" id="xr-talk" hidden></div>
      <button type="button" class="xr-x xr-pausebtn" id="xr-pause" aria-label="Pause">❚❚</button><button type="button" class="xr-x" id="xr-close" aria-label="Leave">×</button></header>
    <div class="xr-bag" id="xr-bag"${hooks.mode === "waves" || hooks.mode === "duel" ? " hidden" : ""}></div><div class="xr-wave" id="xr-wave"${hooks.mode === "waves" || hooks.mode === "duel" ? "" : " hidden"}></div><div class="xr-shop" id="xr-shop" hidden></div><div class="xr-zbar" id="xr-zbar"${hooks.mode === "waves" ? "" : " hidden"}></div><div class="xr-zinv" id="xr-zinv" hidden></div><div class="xr-banner" id="xr-banner" hidden></div><div class="xr-break" id="xr-break" hidden></div><div class="xr-test" id="xr-test"${hooks.sandbox ? "" : " hidden"}></div>
    <div class="xr-compass" id="xr-compass"></div>
    <div class="xr-prompt" id="xr-prompt" hidden></div>
    <div class="xr-help${hooks.server || hooks.mode === "waves" ? " top" : ""}" id="xr-help">${HELP}</div>
    <div class="xr-loot" id="xr-loot" hidden></div>
    <div class="xr-stick" id="xr-stick"><i></i></div><button type="button" class="xr-use" id="xr-use">E</button><button type="button" class="xr-fist" id="xr-fist" aria-label="Punch">👊</button><button type="button" class="xr-kick" id="xr-kick" aria-label="Kick">🦶</button><button type="button" class="xr-swap" id="xr-swap" aria-label="Swap weapon" hidden>⇄</button><button type="button" class="xr-throw" id="xr-throw" aria-label="Throw"${hooks.server ? "" : " hidden"}>Throw</button>
    <div class="xr-zoom"><button type="button" id="xr-zin" aria-label="Zoom in">+</button><button type="button" id="xr-zout" aria-label="Zoom out">−</button></div>
    <div class="xr-hp" id="xr-hp"><span>Health</span><div><i></i></div><b></b></div><canvas class="xr-mini" id="xr-mini" width="150" height="150"></canvas>
    <div class="xr-over" id="xr-over" hidden></div><div class="xr-pause" id="xr-pausemenu" hidden></div>`;
  host.appendChild(root);
  const cv = root.querySelector("canvas")!, sceneCtx = cv.getContext("2d")!;
  let ctx = sceneCtx;   // (swapped for a moment while a character is drawn through its blend: blended() below)
  const $ = (id: string): HTMLElement => root.querySelector<HTMLElement>("#" + id)!;

  const gaitState = new Gait(), visual = new VisualGait();
  const me = { x: spawn[0], y: spawn[1], row: 4, walking: false, walked: 0, sprinting: false };
  [me.x, me.y] = resolve(me.x, me.y);
  const heads = new Image();
  heads.src = 'art/people/zed-heads.png';
  let spr: Sprites | null = null, zspr: Sprites | null = null;   // (zspr: only the zombie death sheet, for an intact walker)
  // ---- you and the zombies
  let hp = ME_HP, punchT = -9, kickT = -9, kickRow = 2, hurtT = -9, deadT = 0;
  let meAct: { clip: string; t0: number; fps: number; frames: number; row: number } | null = null;
  // Only full-body actions need to plant both feet.
  let rootUntil = 0, syncT = 0;
  // ---- kicks on the move (the owner's Motion pack: "keep WASD input live during kicks"): a kick has its own clock
  // and a locked aim and never owns the movement: you keep walking or running through it (kickPose.ts draws the legs
  // carrying on under the strike). The blow lands at half extension.
  const STRIKE_RATE = { walk: 28, run: 32 };
  let strike: { t0: number; gait: "walk" | "run"; row: number; lead: number } | null = null;
  const striking = (t: number): boolean => !!strike && t >= strike.t0 && t - strike.t0 < 16 / STRIKE_RATE[strike.gait];
  // crouch (slower, no sprint) and the dolphin dive (2.35 tiles over 1.2 s, then up again): lowPose.ts draws them
  let low = false, crouch = 0, wasMovingKick = false;
  // (directed: a movement key or the stick chose it; the direction is locked once the squat ends, the wardrobe pack's
  // eight-way dive: bridge/dive-direction.patch)
  let dive: { t: number; row: number; dx: number; dy: number; path: number; distance: number; directed: boolean; entry: ReturnType<typeof diveEntry> } | null = null;
  const diveDuration = 1.2;
  // The jump (the owner's Jump pack: jumpPose.ts, baseJump.ts): 0.8 s of animation over the ground. The controller keeps
  // moving you with the usual walls, speed, combat and carrying rules; nothing vaults, dodges or attacks in the air.
  // jump is the clip's progress 0-1, or -1; jumpId tells others a new jump from the same one continuing.
  const jumpDuration = .8;
  let jump = -1, jumpId = 0;
  function stopJump(): void {
    if (jump < 0) return;
    jump = -1;
    netT = 1.2;   // (tell the others at once)
  }
  // prone (the owner's Prone and Handling pack): X lowers you onto your front (or, during a dive, catches the landing at
  // 61.5% of the clip); moving then crawls at 27% of walking speed, facing the way you crawl. X again gets up to
  // standing, Z (crouch) up to a crouch. Once settled, you can hold a weapon or aim, fire and reload a pistol. The dive and both transitions stay locked.
  const landing = .615;
  let holdLanding = false;
  let ground: { stage: "lowdown" | "prone" | "getup"; t: number; entry: number } | null = null;
  let crawlCycle = 0;   // (the crawl's limb cycle, 0-1, advanced by the distance crawled)
  function groundPose(): { mode: "lowdown" | "prone" | "getup" | "crawl"; phase: number; entry: number } | null {
    if (!ground || hp <= 0) return null;
    const moving = ground.stage === "prone" && me.walking;
    return { mode: moving ? "crawl" : ground.stage, phase: moving ? crawlCycle : ground.t, entry: ground.entry };
  }
  function lieFlat(): void { ground = { stage: "prone", t: 0, entry: 0 }; crawlCycle = 0; low = false; crouch = 0; }
  // the callouts: recorded voices for a headshot, a double and a reload (callouts.ts)
  const voices = new Callouts();
  // aiming with the mouse (owner: "aiming with mouse and moving around with wasd is better", "the problem i have is
  // character has to stop and shoot"): you face the pointer while WASD moves you; with no mouse (touch, keys only),
  // the way you walk
  let mouseS: [number, number] | null = null;
  let pointerRow: number | undefined;
  function mouseAim() {
    if (!mouseS) return null;
    const sample=playerAim(mouseS[0],mouseS[1],W,H,TW,lowGunReady() ? .22 : .6,pointerRow);
    if(sample)pointerRow=sample.row;
    return sample;
  }
  const aimVec = () => mouseAim()?.vector ?? null;
  const aimRow = () => mouseAim()?.row ?? null;
  const ROOT = { kick: .75, swing: .75, bash: .75 };
  // the clothes' wear on your figure (wear.ts): a raid shows the condition of what you wear (the server's); zombie mode
  // keeps its own, a little worse with every shove and dirtier wave by wave
  const runWear = { shirt: 0, pants: 0, shoes: 0, dirt: 0 };
  let wearAt = 0;
  // (re-wearing the clothes recolours whole sheets and drops every cached cell: wear shows in steps, and a run of
  // shoves is put on once, a moment later; owner: "the game lags")
  const WEAR_STEP = 20, WEAR_WAIT = 1500;
  const stepW = (v: number): number => Math.round(v / WEAR_STEP) * WEAR_STEP;
  let dressTimer = 0, dressing = false, dressAgain = false;
  function dressMe(now = false): void {
    if (!spr) return;
    if (!now) { if (!dressTimer) dressTimer = window.setTimeout(() => { dressTimer = 0; dressMe(true); }, WEAR_WAIT); return; }
    if (dressing) { dressAgain = true; return; }
    let w: Wear | null = null;
    if (waves) w = { dirt: stepW(runWear.dirt), shirt: { damage: stepW(runWear.shirt) }, pants: { damage: stepW(runWear.pants) }, shoes: { damage: stepW(runWear.shoes) } };
    else { const c = srv?.worn?.(); if (c) { w = wearFromCondition(c); for (const k of ["shirt", "pants", "shoes"] as const) { const p = w?.[k]; if (p?.damage !== undefined) p.damage = stepW(p.damage); } } }
    dressing = true;
    void setWear(spr, w).catch(() => undefined).finally(() => { dressing = false; if (dressAgain) { dressAgain = false; dressMe(true); } });
  }
  // A prone player keeps the existing pistol, ammo, range, hit and cooldown logic.
  // During the dive and either posture transition no weapon action can begin.
  function lowGunReady(): boolean { return ground?.stage === "prone" && !dive && waves && hasGun && gunOut; }
  function pistolAllowed(): boolean {
    return waves && hasGun && gunOut && !over && alive && hp > 0 && !downedUntil && jump < 0 && !dive && (!ground || lowGunReady())
      && !menuOpen && !placing && !shopOpen() && $("xr-zinv").hidden && !srv?.isOpen();
  }
  // Eating or drinking a particular thing (the owner's "items in hand" pack: art/people/<body>-use_<item>.webp, 9 frames,
  // the bite or sip on frame 4; and the found clothes' use_<item> motions): its own clip, else the generic eat, drink or
  // bandage. Water and the sandwich have no sheet of their own on the bare body (the generic drink and eat are theirs).
  const ITEM_CLIPS: Readonly<Record<string, readonly [string, "eat" | "drink"]>> = {
    water: ["use_water", "drink"], soda: ["use_soda", "drink"], coffee: ["use_coffee", "drink"], slushie: ["use_slushie", "drink"],
    energy_drink: ["use_energy_drink", "drink"], drink: ["use_energy_drink", "drink"],
    sandwich: ["use_sandwich", "eat"], chips: ["use_chips", "eat"], energy_bar: ["use_energy_bar", "eat"], hot_dog: ["use_hot_dog", "eat"],
    candy_bar: ["use_candy_bar", "eat"], donut: ["use_donut", "eat"], jerky: ["use_jerky", "eat"] };
  const ITEM_SHEETS = ["use_soda", "use_coffee", "use_slushie", "use_energy_drink", "use_chips", "use_energy_bar", "use_hot_dog", "use_candy_bar", "use_donut", "use_jerky"];
  let itemSheets: Promise<void> | null = null;
  function loadItemClips(): Promise<void> {
    const s = spr;
    if (!s) return Promise.resolve();
    return itemSheets ??= ensureClips(s, ITEM_SHEETS).then(() => { s.wearK = undefined; if (spr === s) dressMe(true); }).catch(() => undefined);   // (and their wear masks)
  }
  function useClip(code: string, use: string | null): string {
    const it = ITEM_CLIPS[code];
    const generic = it?.[1] ?? (use === "drink" ? "drink" : use === "eat" ? "eat" : "bandage");
    if (!it) return generic;
    if ((myOutfit() && hasMotion(it[0])) || spr?.clips?.[it[0]]) return it[0];
    void loadItemClips();   // (next time)
    return generic;
  }
  const act = (clip: string, fps: number, frames = 9): void => {
    if (jump >= 0 || dive || (ground && !(lowGunReady() && (clip === "pistolfire" || clip === "pistolreload")))) return; meAct = { clip, t0: performance.now() / 1000, fps, frames, row: gunRow(me.row) }; room?.send("a", { c: clip, f: fps, n: frames, r: gunRow(me.row) }); };
  let face = 0;   // the row the punch faces
  const kb = { x: 0, y: 0, t: 0 };   // being shoved: a push that fades over kb.t seconds
  interface Zed extends Injury {
    headless?: number; woundBy?: string;
    near?: number | undefined; nearT?: number; id: number; x: number; y: number; hp: number; row: number; walked: number; state: "wander" | "chase" | "windup" | "stunned" | "dead";
    t: number; cd: number; dir: [number, number]; kb: { x: number; y: number; t: number }; hitT: number; stuckT: number; lx: number; ly: number; body?: Stash; max?: number; tgt?: Build | null; paid?: boolean; shoveT?: number; tx?: number; ty?: number; guard?: boolean;
    shotCd?: number; shotT?: number; aim?: boolean; cuff?: number; warnT?: number; tase?: boolean; ip?: Track }   // (police: their gun and the cuffs; tase: the taser out, close up)
  const zs: Zed[] = [];
  let zid = 0, respawnT = 0;
  const zr = rng(Math.floor(Math.random() * 2 ** 31));
  const floats: Array<{ x: number; y: number; text: string; col: string; t: number }> = [];
  function newZombie(typeId: ZedType, x: number, y: number, wander = false): Zed {
    const spec = PROFILE[typeId], life = Math.round(ZZ.hp * spec.hp);
    return { typeId, strike: spec.attack, missing: typeId === "crawler" ? 12 : 0, id: ++zid, x, y,
      hp: life, max: life, row: 0, walked: 0, state: wander ? "wander" : "chase",
      t: wander ? zr() * 3 : 0, cd: 0, dir: wander ? [zr() - .5, zr() - .5] : [0, 0],
      kb: { x: 0, y: 0, t: 0 }, hitT: -10, stuckT: 0, lx: x, ly: y };
  }
  function spawnZed(farFrom: [number, number]): void {
    for (let tries = 0; tries < 60; tries++) {
      const x = 2 + zr() * (N - 4), y = 2 + zr() * (N - 4);
      if (Math.hypot(x - farFrom[0], y - farFrom[1]) < 12) continue;
      const [rx, ry] = resolve(x, y, ZZ.r);
      if (Math.hypot(rx - x, ry - y) > 0.01) continue;   // (not inside something)
      zs.push(newZombie(chooseZed(zr()), x, y, true));
      return;
    }
  }
  // a place: the person inside (owner: "jobs and people"): they talk; their favour is to find their keys (in one of the
  // stashes); in return they tell you where the hidden stash is (or warn you about the guards)
  const npc = MAP === "district" && SCENE.npc ? (() => {
    const mine = stashes.filter((q) => q.x > 0 && q.x < N && !q.secret && q.kind !== "car");
    return { ...SCENE.npc!, state: 0, row: 4, keysIn: mine.length ? mine[districtSeed() % mine.length]! : null as Stash | null };
  })() : MAP === "place" ? (() => {
    const bp = blueprintOf(PLACE.kind), mine = stashes.filter((q) => q.x > 0 && !q.secret && q.kind !== "car");
    return { x: PX0 + bp.npc[0], y: PY0 + bp.npc[1], who: bp.who, role: bp.role, lines: bp.lines, state: PLACE.open ? 0 : -1, row: 4,
      keysIn: mine.length ? mine[placeSeed() % mine.length]! : null as Stash | null };
  })() : null;
  const npcSpr: { s: Sprites | null } = { s: null };
  if (npc) void spritesFor({ body: (MAP === "district" ? districtSeed() : placeSeed()) % 2 } as KianLook).then((s2) => { npcSpr.s = s2; }).catch(() => undefined);
  const guardSpr: Array<Sprites | null> = [null, null];
  // (their gear, the owner's body sheets: a baton swing for a strike, the taser up close, the cuffs while arresting you)
  // (their clothes recoloured to a uniform through the sheets' wear masks, which say which pixels are shirt or trousers)
  const guardGear: Array<Record<string, { im: HTMLImageElement; mask: HTMLImageElement; cv?: HTMLCanvasElement; rows: Set<number> }>> = [{}, {}];
  if (MAP === "place" || MAP === "district") for (const b2 of [0, 1]) void spritesFor({ body: b2 } as KianLook).then(async (s2) => {
    guardSpr[b2] = s2;
    const gear = ["baton", "taser", "cuffs"], tmp: Sprites = { ...s2, clips: {} };
    await ensureClips(tmp, [...gear, ...gear.map((g) => g + "-wear")]);
    for (const g of gear) { const im = tmp.clips?.[g], mask = tmp.clips?.[g + "-wear"]; if (im) (s2.clips ??= {})[g] = im; if (im && mask) guardGear[b2]![g] = { im, mask, rows: new Set() }; }
  }).catch(() => undefined);
  const nearNpc = (): boolean => !!npc && npc.state >= 0 && Math.hypot(npc.x - me.x, npc.y - me.y) < 1.4;
  function talk(): void {
    if (!npc) return;
    const sec = stashes.find((q) => q.secret);
    let line = npc.lines.hi, btns = `<button type="button" class="xr-gold" data-talk="help">I'll look for them</button><button type="button" class="xr-ghost" data-talk="bye">Not now</button>`;
    if (npc.state === 1) { line = npc.lines.keys; btns = `<button type="button" class="xr-ghost" data-talk="bye">I'll keep looking</button>`; }
    else if (npc.state === 2) {
      npc.state = 3;
      if (sec && !sec.found) { sec.found = true; line = npc.lines.thanks; flash("A hidden stash: look for the glint"); }
      else line = `Thanks! ${npc.lines.tip}`;
      btns = `<button type="button" class="xr-gold" data-talk="bye">Thanks</button>`; play("ok");
    } else if (npc.state === 3) { line = npc.lines.after; btns = `<button type="button" class="xr-ghost" data-talk="bye">Bye</button>`; }
    const el = $("xr-talk");
    el.innerHTML = `<div class="xr-talkbox"><b>${npc.who}</b><small>${npc.role}</small><p>${line}</p><div class="xr-btns">${btns}</div></div>`;
    el.hidden = false;
  }
  // the server's raid: its stashes take the yard's stash spots in order; a spot it does not fill stays empty
  let srv: RaidServer | null = hooks.server ?? null, raidId = 0;
  const srvStash = new Map<Stash, { inv: number; count: number }>(), searched = new Set<Stash>();
  let searching: { st: Stash; t: number } | null = null;
  const startRaid = srv ? srv.start().then((r) => {
    if (waves && r.mode !== "waves") {
      // (a server without zombie runs started an ordinary raid: end it, and play this run as a guest does)
      const s0 = srv!; srv = null; void s0.end(r.raid, false).catch(() => undefined);
      for (const st of stashes) { st.items = zr() < 0.75 ? zroll(1 + Math.floor(zr() * 3)) : []; st.revealed = 0; }
      return;
    }
    raidId = r.raid; clock = r.left; pickExit(r.seed);
    if (r.mode === "waves") { shopGoods = r.shop ?? []; buildPrice = r.builds ?? {}; if (r.cash !== undefined) cash = r.cash; }
    stashes.forEach((st, i) => {
      const q = r.stashes.find((x) => x.n === i + 1);
      st.items = []; st.revealed = 0;
      if (q) { st.kind = (STASH_KINDS.includes(q.kind as StashKind) ? q.kind : "crate") as StashKind; st.label = q.label; srvStash.set(st, { inv: q.inv, count: q.count }); }
    });
    srv!.onStash((inv, count) => { for (const [, v] of srvStash) if (v.inv === inv) v.count = count; });
  }).catch(() => { srv = null; }) : Promise.resolve();
  if (!waves && !duel && MAP !== "place" && MAP !== "district") for (let k = 0; k < ZZ.count; k++) spawnZed(spawn);
  if (MAP === "district") for (const [gx, gy] of SCENE.guards) zs.push({ id: ++zid, x: gx, y: gy, hp: ZZ.hp, max: ZZ.hp, row: 0, walked: 0, state: "wander", t: zr() * 3, cd: 0, dir: [0, 0], kb: { x: 0, y: 0, t: 0 }, hitT: -9, stuckT: 0, lx: gx, ly: gy, guard: true });
  // a place: its guards in place of zombies (one more when it is closed: you broke in), on their rounds
  if (MAP === "place") {
    const bp = blueprintOf(PLACE.kind), posts = PLACE.open ? bp.guards : [...bp.guards, [bp.w * 0.5, bp.split - 1.6] as [number, number]];
    for (const [gx, gy] of posts) zs.push({ id: ++zid, x: PX0 + gx, y: PY0 + gy, hp: ZZ.hp, max: ZZ.hp, row: 0, walked: 0, state: "wander", t: zr() * 3, cd: 0, dir: [0, 0], kb: { x: 0, y: 0, t: 0 }, hitT: -9, stuckT: 0, lx: PX0 + gx, ly: PY0 + gy, guard: true });
  }
  const ready = Promise.all([spritesFor(hooks.look).then(async (cached) => {
    // The look cache is shared with interiors. Keep mutable clothing state local to this raid.
    await playerAppearance;
    const s: Sprites = { ...cached, clips: { ...cached.clips }, masks: { ...cached.masks },
      src8: cached.src8 && { ...cached.src8 }, wearK: undefined };
    await ensureClips(s, [...layers, "run", "search", "shoved", "batswing", "pipeswing", "bandage", "drink", "eat", "walkx", "walkkick1", "walkkick5", "runkick1", "runkick5", "pistolwalk", "pistolrun", ...(hooks.mode === "waves" ? ["pistolhold", "pistolfire", "pistolreload", "pistolbash"] : [])]).catch(() => undefined);
    spr = s;
    warmBaseJump(s);
    dressMe(true);
    warmHands(s, heldWeapon());
    warmHands(s, weapon.id);
    if (waves) warmHands(s, "pistol");
    if (waves || srv) setTimeout(() => void loadItemClips(), 2500);   // the item clips, after the rest
  }).catch(() => undefined),
    zombieSprites(220, ["shamble", "death", "dead"]).then(async (s) => { zspr = s; await setWear(s, { damage: 45, dirt: 80 }).catch(() => undefined); }).catch(() => undefined),
    loadCars().catch(() => undefined), loadObjects().catch(() => undefined), loadGround(), startRaid]).then(() => undefined);
  const bag: Item[] = [];
  const bagKg = (): number => bag.reduce((t, i) => t + i.kg, 0);
  let open: { st: Stash; t: number } | null = null, inZone: { z: Zone; t: number } | null = null;
  let clock = RAID_S, over = false, alive = true, last = performance.now(), raf = 0;
  const keys = new Set<string>();
  const stick = { x: 0, y: 0, on: false };
  // The dive's direction (the eight-way dolphin dive): the movement keys or the stick first, then the aim, then the way
  // you face. During the squat (the first 114 ms) a key pressed just after Dive, or the second key of a diagonal, still
  // sets it; once you launch, turning the mouse or letting go of a key cannot steer it. The game's own 1.2 s dive,
  // collision and root motion carry you.
  function diveInput(): number | null {
    if (stick.on && Math.hypot(stick.x, stick.y) > .15) return dir8(stick.x, stick.y);
    const sx = Number(keys.has("d") || keys.has("arrowright")) - Number(keys.has("a") || keys.has("arrowleft"));
    const sy = Number(keys.has("s") || keys.has("arrowdown")) - Number(keys.has("w") || keys.has("arrowup"));
    return dir8(sx, sy);
  }
  function diveVector(row: number): { row: number; dx: number; dy: number } {
    // Invert the same isometric projection used for walking, then normalize in world space.
    const angle = row * Math.PI / 4, fx = Math.sin(angle), fy = Math.cos(angle);
    const dx = fx + 2 * fy, dy = 2 * fy - fx, norm = Math.hypot(dx, dy);
    return { row, dx: dx / norm, dy: dy / norm };
  }
  // stride-dive: the incoming leg cycle, stride, sprint blend, travel and crouch carry into the dive's first frames
  function diveEntry(row: number) {
    // Sample the last displayed pose before faceDive changes the travel row and before the next simulation tick
    // clears walk and sprint weights.
    const previous = motion(performance.now() / 1000);
    const pose = previous.gait as Gait & { speed?: number; legStride?: number; footTravel?: number };
    return {
      low: crouch, active: previous.moving, stepAt: -1, runAt: -1,
      diveGait: pose.cycles, diveRun: previous.moving ? pose.speed ?? Number(previous.running) : 0,
      diveStride: pose.legStride ?? Number(previous.moving),
      diveTravel: previous.moving ? pose.footTravel ?? pose.travel : row
    };
  }
  function diveBlend(q: NonNullable<typeof dive>) {
    const e = q.entry;
    // If a direction first arrived during the squat, start from rest. Match the ordinary acceleration envelopes
    // without moving the actor.
    const ramp = (start: number, seconds: number): number => {
      if (start < 0) return 0;
      const t = Math.max(0, Math.min(1, (q.t - start) * diveDuration / seconds));
      return t * t * (3 - 2 * t);
    };
    return { diveGait: e.diveGait, diveTravel: e.active ? e.diveTravel : q.row,
      diveRun: e.active ? e.diveRun : ramp(e.runAt, .15),
      diveStride: e.active ? e.diveStride : ramp(e.stepAt, .105) };
  }
  function faceDive(row: number): void {
    me.row = gaitState.travel = row;
    // Retire backward walking without changing the current lead foot.
    if (gaitState.reverse) { gaitState.phase = 8 * gaitState.cycles; gaitState.reverse = false; }
  }
  function completeDiveInput(): void {
    const q = dive;
    if (!q || q.t >= .095 || q.path > 0) return;
    // During the squat, accept a direction pressed just after Dive, or the second key of a diagonal. Never retarget
    // on release or in flight.
    const row = diveInput();
    if (row === null) return;
    const gap = Math.abs(q.row - row);
    if (q.directed && (q.row % 2 !== 0 || (gap !== 1 && gap !== 7))) return;
    Object.assign(q, diveVector(row), { directed: true });
    faceDive(row);
  }
  let W = 0, H = 0, dpr = 1, TW = 64;

  // ---- input
  function posture(action: "z" | "x" | "b" | "j"): void {
    if (jump >= 0 || !localMovement || !alive || over || hp <= 0 || placing || open || (waves && (shopOpen() || !$("xr-zinv").hidden)) || srv?.isOpen() || searching || strike || kb.t > 0) return;
    const now = performance.now() / 1000;
    if (now < rootUntil || now - kickT < .75 || now - punchT < .5) return;
    if (action === "j") {
      // not while low, diving, down, reloading or firing, hurt, busy with an item, a swap or a throw, or talking
      if (low || crouch > 0 || dive || ground || downedUntil || reviving || meAct || menuOpen || paused ||
          now < reloadUntil || now - lastShot < .3 || now - hurtT < .5 || !$("xr-talk").hidden ||
          (hands.pose && hands.pose.mode !== "carry")) return;
      jump = 0;
      jumpId++;
      netT = 1.2;
      return;
    }
    if (dive) { if (action === "x") holdLanding = true; return; }   // (X in the air: stay down when you land)
    if (ground) {
      // down: X stands up, Z comes up to a crouch (B does nothing); not while still going down or getting up
      if (ground.stage === "prone" && action !== "b" && now >= reloadUntil && now - lastShot > .12) { ground = { stage: "getup", t: 0, entry: action === "z" ? 1 : 0 }; me.walking = false; me.sprinting = false; }
      return;
    }
    if (action === "z") { low = !low; return; }
    if (now < reloadUntil || now - lastShot < .3 || meAct) return;
    if (action === "x") { ground = { stage: "lowdown", t: 0, entry: crouch }; me.walking = false; me.sprinting = false; low = false; crouch = 0; return; }
    holdLanding = false;
    const intent = diveInput(), row = intent ?? aimRow() ?? me.row;
    const factor = srv ? srv.speed() : loadFactor(bagKg()).f;
    dive = { t: 0, ...diveVector(row), path: 0, distance: 2.35 * factor, directed: intent !== null, entry: diveEntry(row) };
    faceDive(row); me.walking = false; me.sprinting = false; low = false;
  }
  if (localMovement) {
    const controls = document.createElement("div");
    controls.className = "xr-posture";
    for (const key of ["z", "x", "b", "j"] as const) {
      const button = document.createElement("button"); button.type = "button";
      button.textContent = key === "z" ? "Crouch" : key === "x" ? "Prone" : key === "j" ? "Jump" : "Dive";
      button.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); posture(key); controls.classList.remove("open"); });
      controls.append(button);
    }
    // (on a phone the four fold into one button, owner: "majority of that screen is ui")
    const more = document.createElement("button"); more.type = "button"; more.className = "xr-pmore"; more.textContent = "Moves"; more.setAttribute("aria-label", "Crouch, prone, dive, jump");
    more.addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); controls.classList.toggle("open"); });
    controls.prepend(more);
    root.append(controls);
  }
  const onKey = (e: KeyboardEvent, down: boolean): void => {
    const tk = translate(keyName(e));   // (the player's own keys: controls.ts)
    if (tk === null) return;
    const k = tk;
    if (localMovement && down && (k === "z" || k === "x" || k === "b" || k === "j") && !e.ctrlKey && !e.altKey && !e.metaKey && !menuOpen) { e.preventDefault(); if (!e.repeat) posture(k); return; }
    if (menuOpen) { if (down && !e.repeat && (k === "escape" || k === "p")) closeMenu(); e.preventDefault(); return; }
    if (down && !e.repeat && !over && (k === "p" || (k === "escape" && !open && !placing && !(waves && shopOpen()) && !srv?.isOpen()))) { e.preventDefault(); openMenu(); return; }
    if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift", "e", "escape", "f"].includes(k) || (tk !== e.key.toLowerCase() && !reserved(k))) e.preventDefault();
    if (down) keys.add(k); else keys.delete(k);
    if (dive && down && !e.repeat && ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) completeDiveInput();
    if (waves && down && !e.repeat) {
      if (srv && /^[1-9]$/.test(k)) { /* (signed in: the shared hotbar's own keys) */ }
      else if (k === "1") useItem("bandage"); else if (k === "2") useItem("medkit"); else if (k === "3") useItem("drink");
      else if (k === "4" && jump < 0 && !srv) { gunOut = false; play("click"); }
      else if (k === "5" && jump < 0 && hasGun && !srv) { gunOut = true; play("click"); }
      else if ((k === "i" || k === "tab") && !srv) { e.preventDefault(); const el = $("xr-zinv"); if (el.hidden) drawZinv(); else el.hidden = true; }
      else if (k === "n" && breakT > 0 && !sandbox) { if (guest()) room!.sendReliable("cmd", { t: "ready" }, hostId()); else breakT = 0.01; }
      else if (k === "t" && placing) placing.rot = !placing.rot;
      else if (k === "r") reload();
      else if (k === "g" && !e.ctrlKey && !e.altKey && !e.metaKey) toggleWeapon();
      else if (k === "escape") { if (placing) { placing = null; flash("Cancelled"); } else if (shopOpen()) closeShop(); }
    }
    if (!waves && srv && down && !e.repeat && k === "g" && !e.ctrlKey && !e.altKey && !e.metaKey) swapHands();   // (a raid: the weapon slots too)
    if (down && !e.repeat && k === "c" && !e.ctrlKey && !e.altKey && !e.metaKey) throwHeld();   // (the Throw key: one job, controls.ts)
    if (down && !e.repeat && k === "e") use();
    if (down && !e.repeat && (k === "i" || k === "tab") && srv && !over && !(waves && shopOpen())) { e.preventDefault(); if (srv.isOpen()) srv.close(); else void srv.open(); }
    if (down && k === "escape" && open) closeLoot();
    if (down && !e.repeat && k === "f" && open) takeAll();   // (attacks are the mouse buttons only, owner: one job per key)
  };
  // ---- touch control icons (owner: "improve the ui"): drawn line icons, one style for every button
  const ICO: Record<string, string> = {
    gun: '<circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v5M12 16.5v5M2.5 12h5M16.5 12h5"/><circle cx="12" cy="12" r="1.2" fill="currentColor"/>',
    fist: '<path d="M7.5 11V8a1.6 1.6 0 0 1 3.2 0v2.5M10.7 9.5V7.2a1.6 1.6 0 0 1 3.2 0v3M13.9 9.6V8.3a1.6 1.6 0 0 1 3.2 0V14a6.5 6.5 0 0 1-6.5 6.5h-.7a6 6 0 0 1-5-2.7l-1.7-2.6a1.6 1.6 0 0 1 2.6-1.8l1.4 1.8V11"/>',
    melee: '<path d="M14.5 3.5l6 6-9.5 9.5-6-6z"/><path d="M8 16l-4.5 4.5"/>',
    kick: '<path d="M8 3v8.5L4.5 15v3.5h11l4-1.6v-2.4l-7-2.2V3z"/><path d="M4.5 18.5h15"/>',
    bash: '<path d="M12 3l1.8 5.2L19 7l-3.2 4.3L20 15l-5.3-.4L13 20l-1.8-5.1L6 16.5l2.6-4.6L4 9l5.4-.3z"/>',
    reload: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4v4.5H15"/>',
    use: '<path d="M9 11.5V5.2a1.6 1.6 0 0 1 3.2 0V10m0-.8a1.6 1.6 0 0 1 3.2 0v1.6m0-.8a1.6 1.6 0 0 1 3.2 0V15a6 6 0 0 1-6 6h-1.2a5 5 0 0 1-4-2.1l-2.8-4a1.6 1.6 0 0 1 2.5-2l1.9 2.1"/>',
    throw: '<path d="M4 19c2.5-8 8.5-12.5 15.5-12.5"/><path d="M15.5 3l4 3.5-4 3.5"/><circle cx="5" cy="19" r="1.6" fill="currentColor"/>',
    swap: '<path d="M6 8h12.5l-3.5-3.5M18 16H5.5L9 19.5"/>',
    moves: '<circle cx="12" cy="4.5" r="2"/><path d="M12 7.5v6l-3.5 7M12 13.5l3.5 7M7.5 10.5h9"/>',
  };
  const ico = (k: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${ICO[k] ?? ""}</svg>`;
  $("xr-use").innerHTML = ico("use") + "<b>E</b>";
  $("xr-use").dataset["l"] = "Use"; $("xr-throw").dataset["l"] = "Throw"; $("xr-swap").dataset["l"] = "Swap"; $("xr-kick").dataset["l"] = "Kick";
  $("xr-throw").innerHTML = ico("throw");
  $("xr-swap").innerHTML = ico("swap");
  $("xr-kick").innerHTML = ico("kick");
  $("xr-fist").innerHTML = ico("fist") + '<em class="xr-ammo"></em>';
  root.querySelector<HTMLElement>(".xr-pmore")?.insertAdjacentHTML("afterbegin", ico("moves"));
  // ---- zoom (owner: "allow user to zoom in and out too", "while playing zombie mode and the other modes"): the wheel,
  // + and - (or = and _), a pinch, or the buttons; ZOOM.min to ZOOM.max, kept for next time
  const ZOOM = { min: 0.55, max: 1.8, key: "ow.xr.zoom" };
  let zoomK = (() => { try { const v = Number(localStorage.getItem(ZOOM.key)); return v >= ZOOM.min && v <= ZOOM.max ? v : 1; } catch { return 1; } })();
  function setZoom(k: number): void {
    zoomK = Math.max(ZOOM.min, Math.min(ZOOM.max, k));
    try { localStorage.setItem(ZOOM.key, zoomK.toFixed(3)); } catch { /* private mode */ }
  }
  cv.addEventListener("wheel", (e) => { e.preventDefault(); setZoom(zoomK * Math.exp(-e.deltaY * 0.0012)); }, { passive: false });
  const pinch = new Map<number, [number, number]>();
  let pinchD = 0;
  cv.addEventListener("pointerdown", (e) => { if (e.pointerType === "touch") pinch.set(e.pointerId, [e.clientX, e.clientY]); });
  cv.addEventListener("pointermove", (e) => {
    if (!pinch.has(e.pointerId)) return;
    pinch.set(e.pointerId, [e.clientX, e.clientY]);
    if (pinch.size !== 2) return;
    const [a, b] = [...pinch.values()], d = Math.hypot(a![0] - b![0], a![1] - b![1]);
    if (pinchD > 0) setZoom(zoomK * d / pinchD);
    pinchD = d;
  });
  const unpinch = (e: PointerEvent): void => { pinch.delete(e.pointerId); pinchD = 0; };
  cv.addEventListener("pointerup", unpinch); cv.addEventListener("pointercancel", unpinch);
  $("xr-zin").addEventListener("click", () => setZoom(zoomK * 1.2));
  $("xr-zout").addEventListener("click", () => setZoom(zoomK / 1.2));
  const zoomKeys = (e: KeyboardEvent): void => {
    if ((e.target as HTMLElement)?.closest?.("input, textarea") || menuOpen) return;
    const zk = translate(keyName(e));
    if (zk === "+" || zk === "=") setZoom(zoomK * 1.15);
    else if (zk === "-" || zk === "_") setZoom(zoomK / 1.15);
  };
  window.addEventListener("keydown", zoomKeys);
  const kd = (e: KeyboardEvent): void => onKey(e, true), ku = (e: KeyboardEvent): void => onKey(e, false);
  window.addEventListener("keydown", kd); window.addEventListener("keyup", ku);
  const blur = (): void => keys.clear();
  window.addEventListener("blur", blur);
  const stEl = $("xr-stick"), knob = stEl.querySelector("i")!;
  stEl.addEventListener("pointerdown", (e) => { stick.on = true; stEl.setPointerCapture(e.pointerId); moveStick(e); });
  stEl.addEventListener("pointermove", (e) => { if (stick.on) moveStick(e); });
  const stickUp = (): void => { stick.on = false; stick.x = stick.y = 0; knob.style.transform = ""; };
  stEl.addEventListener("pointerup", stickUp); stEl.addEventListener("pointercancel", stickUp);
  function moveStick(e: PointerEvent): void {
    const r = stEl.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2;
    let dx = (e.clientX - cx) / (r.width / 2), dy = (e.clientY - cy) / (r.height / 2);
    const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
    stick.x = dx; stick.y = dy;
    if (dive) completeDiveInput();
    knob.style.transform = `translate(${dx * 28}px, ${dy * 28}px)`;
  }
  // (pointerdown, as the other touch buttons: a tap's click can be swallowed on a phone)
  $("xr-use").addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); use(); });
  $("xr-prompt").addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); use(); });   // (the prompt itself: tap it)
  // The fire button is an aim stick (owner: "improve the ui so it's easier to play"): a tap fires at the nearest zombie,
  // guard or rival in range (else the way you face); a drag aims, shown as a line from you, and letting go fires.
  let aimTouch: { id: number; x0: number; y0: number; moved: boolean } | null = null;
  const fistEl = $("xr-fist");
  const AIM_K = 3.2, AIM_DEAD = 14;
  function nearestTarget(): [number, number] | null {
    const reach = gunOut ? GUN.range : Math.max(weapon.reach, KICK.reach) + 0.6;
    let best: [number, number] | null = null, bd = Infinity;
    for (const z of zs) {
      if (z.state === "dead") continue;
      const d = Math.hypot(z.x - me.x, z.y - me.y);
      if (d < bd && d <= reach) { bd = d; best = [z.x, z.y]; }
    }
    for (const pr of foes()) {
      const d = Math.hypot(pr.x - me.x, pr.y - me.y);
      if (d < bd && d <= reach) { bd = d; best = [pr.x, pr.y]; }
    }
    return best;
  }
  function fireAt(screen: [number, number] | null): void {
    const keep = mouseS;
    mouseS = screen;
    try { punch(); } finally { mouseS = keep && aimTouch ? keep : null; pointerRow = undefined; }
  }
  fistEl.addEventListener("pointerdown", (e) => {
    e.preventDefault(); e.stopPropagation();
    fistEl.setPointerCapture(e.pointerId);
    aimTouch = { id: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false };
  });
  fistEl.addEventListener("pointermove", (e) => {
    if (!aimTouch || e.pointerId !== aimTouch.id) return;
    const dx = e.clientX - aimTouch.x0, dy = e.clientY - aimTouch.y0;
    if (Math.hypot(dx, dy) < AIM_DEAD) return;
    aimTouch.moved = true;
    const r = cv.getBoundingClientRect(), [px, py] = P(me.x, me.y);
    mouseS = [px - r.left * 0 + dx * AIM_K, py - TW * 0.55 + dy * AIM_K];   // (the aim, from your chest)
    fistEl.style.transform = `translate(${Math.max(-26, Math.min(26, dx * .35))}px, ${Math.max(-26, Math.min(26, dy * .35))}px)`;
  });
  const fistUp = (e: PointerEvent): void => {
    if (!aimTouch || e.pointerId !== aimTouch.id) return;
    const t = aimTouch; aimTouch = null; fistEl.style.transform = "";
    if (t.moved && mouseS) { fireAt(mouseS); mouseS = null; return; }
    const tgt = nearestTarget();
    if (tgt) { const [sx, sy] = P(tgt[0], tgt[1]); fireAt([sx, sy - TW * 0.55]); } else fireAt(null);
  };
  fistEl.addEventListener("pointerup", fistUp);
  fistEl.addEventListener("pointercancel", (e) => { if (aimTouch && e.pointerId === aimTouch.id) { aimTouch = null; fistEl.style.transform = ""; mouseS = null; } });
  // touch: the kick (with the pistol out, the gun butt) and the swap between the two weapons (G on a keyboard)
  $("xr-kick").addEventListener("pointerdown", (e) => {
    e.preventDefault();
    if (lowGunReady()) reload(); else punch(undefined, undefined, "kick");
  });
  $("xr-swap").addEventListener("pointerdown", (e) => { e.preventDefault(); toggleWeapon(); });
  $("xr-throw").addEventListener("pointerdown", (e) => { e.preventDefault(); e.stopPropagation(); throwHeld(); });
  // ---- the pause menu (owner: "add pause menu when user is playing solo"): Esc, P or the pause button. Alone, the world
  // stops (zombies, guards, your figure); a raid on the server keeps its clock (the server's), and says so. With
  // others in the scene it is a menu only: the game goes on.
  let menuOpen = false, paused = false;
  const solo = (): boolean => !duel && [...peers.values()].filter((q) => fresh(q)).length === 0;
  const pauseStopsClock = (): boolean => !(srv && raidId && !waves && !(srv as { give?: unknown }).give);
  function drawMenu(): void {
    const snd = soundState(), alone = solo();
    $("xr-pausemenu").innerHTML = `<div class="xr-pbox" role="dialog" aria-label="Paused">
      <h2>${alone ? "Paused" : "Menu"}</h2>
      <p class="xr-pnote">${!alone ? "Others are in this game with you, so it keeps going while this is open." : pauseStopsClock() ? "Everything has stopped. Take your time." : "Everything has stopped, but the raid clock keeps running on the server."}</p>
      <button type="button" class="xr-gold" data-p="resume">Resume</button>
      <div class="xr-prow"><span>Sound effects</span><button type="button" class="xr-tog${snd.sfx ? " on" : ""}" data-p="sfx">${snd.sfx ? "On" : "Off"}</button></div>
      <div class="xr-prow"><span>Music</span><button type="button" class="xr-tog${snd.music ? " on" : ""}" data-p="music">${snd.music ? "On" : "Off"}</button></div>
      <div class="xr-prow"><span>Zoom</span><span class="xr-pz"><button type="button" data-p="zout" aria-label="Zoom out">−</button><b>${Math.round(zoomK * 100)}%</b><button type="button" data-p="zin" aria-label="Zoom in">+</button></span></div>
      <details class="xr-pkeys"${keysOpen ? " open" : ""}><summary>Controls</summary>
        <p>Click a key, then press the one you want. Arrow keys, Esc and 1-9 keep their jobs.</p>
        <div class="xr-binds">${ACTIONS.filter((x) => localMovement || (x.a !== "crouch" && x.a !== "dive" && x.a !== "jump" && x.a !== "prone")).map((x) => `<div class="xr-bind"><span>${x.label}</span><button type="button" data-bind="${x.a}" class="${binding === x.a ? "wait" : ""}">${binding === x.a ? "Press a key…" : keyLabel(keyOf(x.a))}</button></div>`).join("")}</div>
        <button type="button" class="xr-ghost xr-reset" data-p="resetkeys">Reset to defaults</button>
      </details>
      <button type="button" class="xr-ghost" data-p="leave">Leave</button>
    </div>`;
  }
  // rebinding: the next key pressed (caught before the game sees it) becomes the action's key; Esc leaves it
  let binding: Action | null = null, keysOpen = false;
  const catchKey = (e: KeyboardEvent): void => {
    if (!binding) return;
    e.preventDefault(); e.stopImmediatePropagation();
    const k = keyName(e);
    if (k !== "escape") {
      if (reserved(k)) { flash(`${keyLabel(k)} is kept for the game`); return; }
      setKey(binding, k);
    }
    binding = null; window.removeEventListener("keydown", catchKey, true);
    drawMenu();
  };
  function openMenu(): void {
    if (menuOpen || over) return;
    menuOpen = true; paused = solo(); keys.clear();
    if (srv?.isOpen()) srv.close();
    drawMenu(); $("xr-pausemenu").hidden = false; play("click");
    const hb = document.getElementById("hotbar"); if (hb) hb.style.visibility = "hidden";   // (the shared hotbar sits over the scene)
  }
  function closeMenu(): void {
    if (!menuOpen) return;
    menuOpen = false; paused = false; last = performance.now();
    $("xr-pausemenu").hidden = true;
    if (binding) { binding = null; window.removeEventListener("keydown", catchKey, true); }
    const hb = document.getElementById("hotbar"); if (hb) hb.style.visibility = "";
  }
  $("xr-pause").addEventListener("click", () => (menuOpen ? closeMenu() : openMenu()));
  $("xr-pausemenu").addEventListener("toggle", (e) => { if ((e.target as HTMLElement).classList?.contains("xr-pkeys")) keysOpen = (e.target as HTMLDetailsElement).open; }, true);
  $("xr-pausemenu").addEventListener("click", (e) => {
    const bk = (e.target as HTMLElement).closest<HTMLElement>("[data-bind]");
    if (bk) {
      binding = bk.dataset.bind as Action; keysOpen = true;
      window.addEventListener("keydown", catchKey, true);
      drawMenu(); return;
    }
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-p]");
    if (!b) { if (e.target === $("xr-pausemenu")) closeMenu(); return; }
    const a = b.dataset.p;
    if (a === "resume") closeMenu();
    else if (a === "sfx") { setSfx(!soundState().sfx); drawMenu(); }
    else if (a === "music") { setMusic(!soundState().music); drawMenu(); }
    else if (a === "zin") { setZoom(zoomK * 1.2); drawMenu(); }
    else if (a === "zout") { setZoom(zoomK / 1.2); drawMenu(); }
    else if (a === "leave") { closeMenu(); $("xr-close").click(); }
    else if (a === "resetkeys") { resetKeys(); keysOpen = true; drawMenu(); }
  });
  $("xr-close").addEventListener("click", () => {
    // leaving a server raid part way loses what you found: ask first
    if (live() && !over) {
      $("xr-over").innerHTML = `<div class="xr-overbox won"><h2>Leave the run?</h2><p>You held out to wave ${wave} with ${kills} kill${kills === 1 ? "" : "s"}. You keep what you found (or sell it); the cash you earned is already yours.</p>
        <div class="xr-btns"><button type="button" class="xr-ghost" data-x="stay">Stay</button><button type="button" class="xr-gold" data-x="leaverun">Leave the run</button></div></div>`;
      $("xr-over").hidden = false;
      return;
    }
    if (srv && raidId && !over) {
      $("xr-over").innerHTML = `<div class="xr-overbox lost"><h2>Leave the raid?</h2><p>You lose everything you found in this raid.</p>
        <div class="xr-btns"><button type="button" class="xr-ghost" data-x="stay">Stay</button><button type="button" class="xr-gold" data-x="quit">Leave the raid</button></div></div>`;
      $("xr-over").hidden = false;
      return;
    }
    hooks.onClose();
  });

  const emptyStash = (s: Stash): boolean => (srv ? (srvStash.get(s)?.count ?? 0) === 0 : s.items.length === 0);
  const nearStash = (): Stash | null => {
    let best: Stash | null = null, bd = REACH;
    for (const s of stashes) if (!emptyStash(s) && !(s.secret && !s.found)) { const b = stashBox(s), d = rectDist(b, me.x, me.y) + 0.35; if (d < bd) { bd = d; best = s; } }
    return best;
  };
  // a door in reach (into a building or a container, or back out)
  const nearDoor = (): Door | null => {
    let best: Door | null = null, bd = 0.95;
    for (const d of doors) { const q = Math.hypot(d.x - me.x, d.y - me.y); if (q < bd) { bd = q; best = d; } }
    return best;
  };
  // a fallen zombie in reach whose pockets are not known to be empty
  const bodyOf = (z: Zed): Stash => (z.body ??= { id: 100000 + z.id, x: z.x, y: z.y, kind: "bag", label: "Body", items: [], revealed: 0 });
  const nearBody = (): Zed | null => {
    let best: Zed | null = null, bd = 1.1;
    for (const z of zs) {
      if (z.state !== "dead" || z.t < 0.8) continue;
      if (z.body && ((srv && srvStash.has(z.body) && srvStash.get(z.body)!.count === 0) || (!srv && z.body.items.length === 0 && localSeen.has(z.body) && searching?.st !== z.body))) continue;
      const q = Math.hypot(z.x - me.x, z.y - me.y); if (q < bd) { bd = q; best = z; }
    }
    return best;
  };
  const localSeen = new Set<Stash>();
  const bodyLoot = (st: Stash): void => {
    if (localSeen.has(st)) return;
    localSeen.add(st);
    const pool = POOL.zombie, n = 1 + Math.floor(zr() * 3);
    for (let k = 0; k < n; k++) st.items.push({ ...pool[Math.floor(zr() * pool.length)]!, id: 200000 + st.id * 10 + k });
  };
  let fadeT = -9;
  // the way out (owner: "make it hard to find extraction point"): one of the exits is open each raid, the others are
  // shut; nothing points at it until you have seen it yourself (within FIND_R); its flare shows from a little further
  let timedOut = false, found = MAP === "place" || MAP === "district";   // (a place: the front door is where you came in)
  function pickExit(seed: number): void { if (!zones.length) return; const keep = zones[Math.abs(seed) % zones.length]!; zones.splice(0, zones.length, keep); }
  pickExit(Math.floor(Math.random() * 1000));
  function goThrough(d: Door): void {
    [me.x, me.y] = resolve(d.to[0], d.to[1]);
    fadeT = performance.now() / 1000; play("open");
    if (open) closeLoot();
    if (srv?.isOpen()) srv.close();
    searching = null;
  }
  const nearDowned = (): Peer | null => [...peers.values()].find((q) => q.down && !q.dead && friendly(q) && fresh(q) && Math.hypot(q.x - me.x, q.y - me.y) < 1.3) ?? null;
  function use(): void {
    if (over || hp <= 0 || jump >= 0 || dive || ground) return;
    if (haulUse()) return;   // (a warehouse cart or forklift: take hold, let go)
    if (pickLoose()) return;   // (a thrown thing that missed, lying here)
    if (nearNpc() && !searching && !srv?.isOpen()) { talk(); return; }
    const dn = nearDowned();
    if (dn) { reviving = { id: dn.id, t: 0 }; act("search", 8); play("open"); return; }
    if (waves) {
      if (shopOpen()) { closeShop(); return; }
      if (nearKiosk()) { drawShop(); play("open"); return; }
      const bd = nearRepair();
      if (bd) {
        const need = Math.ceil((bd.max - bd.hp) / 4), pay = Math.min(need, cash);
        if (pay <= 0) { play("no"); flash("No cash to repair it"); return; }
        if (live()) { void srv!.repair!(raidId, pay).then((r) => { cash = r.cash; bd.hp = Math.min(bd.max, bd.hp + r.cost * 4); room?.send("bhp", { id: bd.id, hp: bd.hp }); play("coin"); }).catch((e2: unknown) => flash(e2 instanceof Error ? e2.message : String(e2))); return; }
        cash -= pay; bd.hp = Math.min(bd.max, bd.hp + pay * 4); play("coin"); return;
      }
      if (live()) { /* the doors, bodies and stashes below, as on a raid */ }
      else {
      const dr = nearDoor(), st0 = nearStash();
      if (dr && (!st0 || Math.hypot(dr.x - me.x, dr.y - me.y) <= rectDist(stashBox(st0), me.x, me.y) + 0.35)) { goThrough(dr); return; }
      if (searching) return;
      const zb = nearBody();
      if (zb && !st0) { const st = bodyOf(zb); if (!localSeen.has(st)) { localSeen.add(st); st.items = zr() < 0.6 ? zroll(1 + Math.floor(zr() * 2)) : []; } searching = { st, t: 0 }; play("open"); act("search", 8); return; }
      if (st0) { searching = { st: st0, t: 0 }; play("open"); act("search", 8); }
      return;
      }
    }
    {
      const d = nearDoor(), st = nearStash();
      if (d && !open && !srv?.isOpen() && (!st || Math.hypot(d.x - me.x, d.y - me.y) <= rectDist(stashBox(st), me.x, me.y) + 0.35)) { goThrough(d); return; }
    }
    {
      const zb = nearBody();
      if (zb && !nearStash() && !open && !srv?.isOpen() && !searching) {
        const st = bodyOf(zb);
        if (srv) { if (srvStash.has(st)) void srv.open(srvStash.get(st)!.inv); else { searching = { st, t: 0 }; play("open"); act("search", 8); } }
        else { bodyLoot(st); open = { st, t: 0 }; play("open"); drawLoot(); }
        return;
      }
    }
    if (srv) {
      if (srv.isOpen()) { srv.close(); return; }
      if (searching) return;
      const s = nearStash();
      if (!s) return;
      if (searched.has(s)) void srv.open(srvStash.get(s)!.inv);
      else { searching = { st: s, t: 0 }; play("open"); act("search", 8); }
      return;
    }
    if (open) { closeLoot(); return; }
    const s = nearStash();
    if (s) { open = { st: s, t: 0 }; play("open"); drawLoot(); }
  }

  // ---- the loot window: the stash's things (shown one by one while you search) and your bag; tap to move one
  function drawLoot(): void {
    const el = $("xr-loot");
    if (!open) { el.hidden = true; return; }
    const s = open.st;
    const tile = (it: Item, where: "stash" | "bag"): string => `<button type="button" class="xr-item" data-${where}="${it.id}" style="--rc:${RARITY[it.rarity].col}" title="${it.label} · ${RARITY[it.rarity].label} · $${it.value} · ${kgText(it.kg)}">
      <span class="xr-ic">${stockImage(it.label,it.icon)}</span><b>${it.label}</b><small>$${it.value}</small><em>${kgText(it.kg)}</em></button>`;
    const hidden = Math.max(0, s.items.length - s.revealed);
    const full = bag.length >= BAG_SLOTS, kg = bagKg(), lf = loadFactor(kg);
    el.innerHTML = `<div class="xr-lootbox">
      <header><b>${s.label}</b><span>${hidden ? `<i class="xr-spin"></i> Searching… ${s.revealed}/${s.items.length}` : s.items.length ? "Take what you want" : "Empty"}</span>
        <button type="button" class="xr-lx" data-lclose aria-label="Close">×</button></header>
      <div class="xr-lcols">
        <section><h5>In the ${s.label.toLowerCase()}</h5><div class="xr-grid">${s.items.slice(0, s.revealed).map((it) => tile(it, "stash")).join("")}${Array.from({ length: hidden }, () => '<div class="xr-item unknown"><span class="xr-ic">?</span></div>').join("")}${!s.items.length ? '<p class="xr-empty">Nothing left.</p>' : ""}</div></section>
        <section><h5>Raid bag <small>${bag.length}/${BAG_SLOTS} · $${bag.reduce((t, i) => t + i.value, 0)}</small></h5>
          ${weightBar(kg, lf)}
          <div class="xr-grid bag">${bag.map((it) => tile(it, "bag")).join("")}${Array.from({ length: BAG_SLOTS - bag.length }, () => '<div class="xr-item free"></div>').join("")}</div></section>
      </div>
      <footer><button type="button" class="xr-gold" data-ltakeall ${s.revealed && s.items.length && !full ? "" : "disabled"}>Take all <kbd>F</kbd></button><span>${full ? '<b class="xr-full">Bag full: leave something to make room</b>' : "Tap a thing to take it; tap one in your bag to leave it here. Heavy things slow you down."}</span><button type="button" class="xr-ghost" data-lclose>Close <kbd>E</kbd></button></footer></div>`;
    el.hidden = false;
  }
  function weightBar(kg: number, lf: { f: number; label: string }): string {
    const pct = Math.min(100, kg / MAX_KG * 100), mark = CARRY_KG / MAX_KG * 100;
    return `<div class="xr-weight ${lf.label === "Overloaded" ? "over" : lf.label === "Heavy" ? "heavy" : ""}"><div class="xr-wbar"><span style="width:${pct}%"></span><i style="left:${mark}%"></i></div>
      <small>${kgText(kg)} / ${CARRY_KG} kg · ${lf.label} · speed ${Math.round(lf.f * 100)}%</small></div>`;
  }
  $("xr-loot").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-lclose]")) { closeLoot(); return; }
    if (t.closest("[data-ltakeall]")) { takeAll(); return; }
    const a = t.closest<HTMLElement>("[data-stash]"), b = t.closest<HTMLElement>("[data-bag]");
    if (!open) return;
    if (a) {
      const id = Number(a.dataset.stash), s = open.st, i = s.items.findIndex((x) => x.id === id);
      if (i < 0 || i >= s.revealed) return;
      if (bag.length >= BAG_SLOTS) { play("no"); flash("Bag full: leave something first"); return; }
      bag.push(s.items.splice(i, 1)[0]!); s.revealed--;
      play("coin"); drawLoot(); drawBag();
    } else if (b) {
      const id = Number(b.dataset.bag), i = bag.findIndex((x) => x.id === id);
      if (i < 0) return;
      const it = bag.splice(i, 1)[0]!, s = open.st;
      s.items.splice(s.revealed, 0, it); s.revealed++;
      play("click"); drawLoot(); drawBag();
    }
  });
  function takeAll(): void {
    if (!open) return;
    const s = open.st;
    while (s.revealed > 0 && bag.length < BAG_SLOTS) { bag.push(s.items.shift()!); s.revealed--; }
    play("coin"); drawLoot(); drawBag();
  }
  function closeLoot(): void { if (!open) return; open = null; play("close"); drawLoot(); }

  // ---- the loop (other actors, zombies later, would move here too, through the same resolve())
  function step(dt: number): void {
    if (over) return;
    if (waves) { if (guest()) { drawWaveHud(); drawBreak(); } else stepWaves(dt); if (live() && (syncT += dt) > 0.5) { syncT = 0; syncHeld(); } }
    else if (!duel) { if (srv?.holding && (syncT += dt) > 0.5) { syncT = 0; syncHeld(); } clock -= dt; if (clock <= 0) { clock = 0; timedOut = true; finish(false, MAP !== "place" && MAP !== "district"); return; } }   // (owner: "if time runs out they die. and lose everything")
    let sx = 0, sy = 0;
    if (keys.has("w") || keys.has("arrowup")) sy -= 1;
    if (keys.has("s") || keys.has("arrowdown")) sy += 1;
    if (keys.has("a") || keys.has("arrowleft")) sx -= 1;
    if (keys.has("d") || keys.has("arrowright")) sx += 1;
    if (stick.on) { sx = stick.x; sy = stick.y; }
    if (jump >= 0) {
      jump += dt / jumpDuration;
      if (jump >= 1 || hp <= 0 || downedUntil || kb.t > 0 || performance.now() / 1000 < rootUntil) stopJump();
    }
    if (hp <= 0) { dive = null; ground = null; holdLanding = false; low = false; crouch = 0; strike = null; }
    const stepClock = performance.now() / 1000;
    if (strike && !striking(stepClock)) strike = null;
    if (!wasMovingKick && hp > 0 && stepClock - kickT < .75 && Math.hypot(sx, sy) > .15) {
      // a step pressed during a standing kick picks up the same strike
      const gait = keys.has("shift") ? "run" : "walk", progress = Math.min(1, (stepClock - kickT) / .75);
      strike = { gait, lead: 1, row: kickRow, t0: stepClock - progress * 16 / STRIKE_RATE[gait] };
      wasMovingKick = true;
    }
    crouch = Math.min(1, Math.max(0, crouch + (low ? 1 : -1) * dt / .26));
    if (ground) {
      if (ground.stage === "prone") ground.t = (ground.t + dt * .5) % 1;   // (lying still: the breath)
      else {
        // going down or getting up stays planted
        sx = 0; sy = 0;
        ground.t = Math.min(1, ground.t + dt / (ground.stage === "lowdown" ? .52 : .56));
        if (ground.t >= 1) {
          if (ground.stage === "lowdown") lieFlat();
          else { crouch = ground.entry; low = crouch === 1; ground = null; }
        }
      }
    }
    if (dive) {
      // push off after the squat, brake into the landing and get up in place; X during it (holdLanding) settles at the
      // landing instead: a late X reverses only the recovery, never the forward push
      const q = dive;
      if (!q.entry.active && q.directed && q.t < .095) {
        if (q.entry.stepAt < 0) q.entry.stepAt = q.t;
        const sprint = keys.has("shift") || (stick.on && Math.hypot(stick.x, stick.y) > .9);
        if (sprint && q.entry.runAt < 0 && q.entry.low < .01 &&
            (srv ? q.distance >= 2.35 * .75 : loadFactor(bagKg()).sprint)) q.entry.runAt = q.t;
      }
      q.t = holdLanding ? q.t > landing ? Math.max(landing, q.t - dt / diveDuration) : Math.min(landing, q.t + dt / diveDuration)
        : Math.min(1, q.t + dt / diveDuration);
      const t = Math.min(1, Math.max(0, (q.t - .095) / .51)), path = t * t * (3 - 2 * t);
      const distance = q.distance * (path - q.path), n = Math.max(1, Math.ceil(distance / .075));
      for (let i = 0; i < n; i++) [me.x, me.y] = resolve(me.x + q.dx * distance / n, me.y + q.dy * distance / n);
      q.path = path; me.row = q.row; sx = 0; sy = 0;
      if (holdLanding && q.t === landing) { dive = null; holdLanding = false; lieFlat(); }
      else if (q.t >= 1) dive = null;
    }
    if (hp <= 0 || performance.now() / 1000 < rootUntil) { sx = 0; sy = 0; }   // (a swing plays in place: no sliding)
    // shoved: the push carries you (and slides along what you hit)
    if (kb.t > 0) {
      const f = Math.min(dt, kb.t) / 0.25;
      const n2 = Math.max(1, Math.ceil(Math.hypot(kb.x, kb.y) * f / 0.08));
      for (let k = 0; k < n2; k++) [me.x, me.y] = resolve(me.x + kb.x * f / n2, me.y + kb.y * f / n2);
      kb.t -= dt;
    }
    if (reviving) {
      const q = peers.get(reviving.id);
      if (!q || !q.down || me.walking || hp <= 0 || Math.hypot(q.x - me.x, q.y - me.y) > 1.6) reviving = null;
      else if ((reviving.t += dt) >= REVIVE_S) { room?.sendReliable("revive", { to: q.id }, q.id); flash(`You picked up ${q.name}`); play("ok"); reviving = null; }
    }
    if (downedUntil && performance.now() / 1000 >= downedUntil) { downedUntil = 0; if (!over) finish(false, true); }
    if (guest()) followZeds(dt); else stepZeds(dt);
    netTick(dt);
    if (over) return;
    if (haulStep(dt, sx, sy)) { sx = 0; sy = 0; }   // (holding a cart or driving a forklift: the keys are its)
    const m = Math.hypot(sx, sy);
    me.walking = m > 0.15;
    if (me.walking) {
      if (open) closeLoot();   // walking off closes the stash
      if (searching) searching = null;
      if (meAct && (meAct.clip === "search" || meAct.clip === "bandage" || meAct.clip === "drink" || meAct.clip === "eat" || meAct.clip.startsWith("use_") || meAct.clip === "shoved")) meAct = null;
      if (srv?.isOpen()) srv.close();
      const nx = sx / Math.max(1, m), ny = sy / Math.max(1, m);
      let tx = nx + ny * 2, ty = -nx + ny * 2;   // the same speed in every screen direction (screen x: tx - ty; y: (tx + ty) / 2)
      const tm = Math.hypot(tx, ty); tx /= tm; ty /= tm;
      const lf = srv ? { f: srv.speed(), sprint: srv.speed() >= 0.75, label: "" } : loadFactor(bagKg());
      me.sprinting = !ground && (keys.has("shift") || (stick.on && m > 0.9)) && lf.sprint && crouch < .01;   // (Shift, or the stick pushed to its edge; not crouched or prone)
      const dist = (me.sprinting ? SPRINT : WALK) * (ground ? .27 : 1 - .48 * crouch) * lf.f * Math.min(1, m) * dt * (performance.now() / 1000 < boostUntil ? 1.3 : 1);
      const ox = me.x, oy = me.y;
      const n = Math.max(1, Math.ceil(dist / 0.08));
      for (let k = 0; k < n; k++) [me.x, me.y] = resolve(me.x + tx * dist / n, me.y + ty * dist / n);
      const dx = me.x-ox, dy = me.y-oy;
      me.walked += Math.hypot(dx,dy);
      me.walking = Math.hypot(dx,dy) > 1e-6;
      gaitState.advance(dx,dy,(ground && !lowGunReady() ? null : aimRow()) ?? dir8(sx,sy) ?? me.row,me.sprinting);
      // Keep the crawl cycle distance-driven while the pistol tracks the pointer.
      const r = ground ? (lowGunReady() ? aimRow() : null) ?? (me.walking ? gaitState.travel : me.row) : strike?.row ?? aimRow() ?? dir8(sx, sy); if (r !== null) me.row = r;
      if (ground) crawlCycle = (crawlCycle + Math.hypot((dx - dy) * .5, (dx + dy) * .5) * 454 / (.56 * 1.95) / 128) % 1;
    } else { me.sprinting = false; const ar = dive?.row ?? (ground && !lowGunReady() ? me.row : strike?.row ?? aimRow()); if (ar !== null && performance.now() / 1000 >= rootUntil) me.row = ar; }
    if (searching) {
      searching.t += dt;
      if (searching.t >= SEARCH_S && waves && !live()) { const st = searching.st; searching = null; zloot(st); }
      else if (searching.t >= SEARCH_S) {
        const st = searching.st; searching = null; searched.add(st); play("click");
        if (npc && st === npc.keysIn && npc.state === 1) { npc.state = 2; flash(`You found ${npc.who}'s keys! Take them back.`); play("ok"); }
        const zb = zs.find((z) => z.body === st);
        if (zb && srv && !srvStash.has(st)) {
          // a body: the server rolls what was in its pockets, then it opens like any stash
          void srv.body(raidId, zb.id).then((r) => { srvStash.set(st, { inv: r.inv, count: r.count }); if (r.count) void srv?.open(r.inv); else flash("Nothing on this one."); })
            .catch((e: unknown) => flash(e instanceof Error ? e.message : String(e)));
        } else if (srvStash.has(st)) void srv?.open(srvStash.get(st)!.inv);
      }
    }
    if (open) {
      const s = open.st;
      if (s.revealed < s.items.length) {
        open.t += dt;
        if (open.t >= REVEAL_S) { open.t = 0; s.revealed++; play("click"); drawLoot(); }
      }
    }
    const z = zones.find((q) => Math.hypot(q.x - me.x, q.y - me.y) < q.r);
    if (z) { inZone = inZone?.z === z ? { z, t: inZone.t + dt } : { z, t: 0 }; if (inZone.t >= EXTRACT_S) finish(true); }
    else inZone = null;
  }

  // ---- the police (owner: "i want police to try to arrest me, give them guns too"): on a district's streets and in a
  // police station. Seen, they shout and chase; with a clear line from COP.near to COP.far tiles they stop, aim and
  // fire their pistols (better close up, harder in a more dangerous district); right next to you they cuff you, and if
  // you stay that long you are arrested (the raid ends as caught). Get away or hit them to break free.
  const COP = { near: 2.2, far: 7, aimS: 0.55, every: [1.3, 0.7] as [number, number], hit: [0.62, 0.045] as [number, number],
    damage: 6 + 2 * (MAP === "district" ? DISTRICT.danger : 1), see: 7, lose: 11, cuffAt: 1.05, breakAt: 1.6, cuffS: 1.8, shout: 6, taseAt: 3.6 };
  let arrested = false;
  const isCop = (z: Zed): boolean => !!z.guard && ((MAP === "district" && z.x < N + 4) || (MAP === "place" && PLACE.kind === "police"));
  // nothing tall between two points (the same walls and shelves that stop your own shots)
  function clearShot(x0: number, y0: number, x1: number, y1: number): boolean {
    const L = Math.hypot(x1 - x0, y1 - y0), n = Math.ceil(L / 0.2);
    for (let i = 1; i < n; i++) {
      const x = x0 + (x1 - x0) * i / n, y = y0 + (y1 - y0) * i / n;
      if (solids.some((o) => (HEIGHT[o.kind] ?? 1) > 0.8 && o.kind !== "lamp" && o.kind !== "bollard" && o.kind !== "fence" && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.d)
          || builds.some((b) => b.solid && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.d)) return false;
    }
    return roomAt(x0, y0) === roomAt(x1, y1);
  }
  // One officer's moment while after you; true when it took the moment (no walking this step).
  function copStep(z: Zed, dt: number, d: number, dx: number, dy: number, via: boolean): boolean {
    if (z.state !== "chase") return false;
    const now = performance.now() / 1000;
    if (now - (z.warnT ?? -99) > COP.shout) { z.warnT = now; floats.push({ x: z.x, y: z.y - 0.3, text: d < 2.5 ? "STOP! You're under arrest!" : "POLICE! STOP!", col: "#8fb4ff", t: now }); }
    const face = (): void => { const r = dir8(dx - dy, (dx + dy) / 2); if (r !== null) z.row = r; };
    // the cuffs: right next to you
    if (!via && d < COP.cuffAt + (z.cuff ? COP.breakAt - COP.cuffAt : 0)) {
      z.aim = false; face();
      if (!z.cuff) { z.cuff = 0.001; flash("The police are cuffing you: get away or fight!"); play("no"); }
      z.cuff += dt;
      if (z.cuff >= COP.cuffS && !arrested && hp > 0 && !over) {
        arrested = true; flash("Arrested!"); play("no");
        setTimeout(() => { if (!over) finish(false, false); }, 1100);
      }
      return true;
    }
    z.cuff = 0;
    // the gun: a clear line, not too near, not too far
    z.shotCd = Math.max(0, (z.shotCd ?? COP.aimS) - dt);
    if (!via && d >= COP.near && d <= COP.far && clearShot(z.x, z.y, me.x, me.y)) {
      face();
      z.tase = d < COP.taseAt;   // (close up the gun they draw is the taser: how it looks, the same shot)
      if (!z.aim) { z.aim = true; z.shotCd = Math.max(z.shotCd, COP.aimS); }
      if (z.shotCd <= 0 && hp > 0 && !over) {
        z.shotCd = COP.every[0] + Math.random() * COP.every[1]; z.shotT = now;
        const hit = Math.random() < Math.max(0.12, COP.hit[0] - COP.hit[1] * d) * (me.sprinting && me.walking ? 0.7 : 1);
        const ang = Math.atan2(dy, dx) + (hit ? 0 : (Math.random() < 0.5 ? -1 : 1) * (0.12 + Math.random() * 0.15));
        const reach = hit ? d : d + 2.5;
        tracers.push({ x0: z.x, y0: z.y, row: z.row, x1: z.x + Math.cos(ang) * reach, y1: z.y + Math.sin(ang) * reach, t: now, zid: z.id, ...(z.tase ? { zap: true } : {}) });
        play("shot");
        if (hit) { hurtMe(dx / d * 0.35, dy / d * 0.35, COP.damage); if (hp <= 0) arrested = true; }
      }
      return true;
    }
    z.aim = false;
    return false;
  }

  // ---- the way to you (owner: "make the zombies navigation better. they get stuck and lost, i gotta find them"): a
  // flow field over the outdoor map in half-tile cells: how many steps from where you stand, round everything solid
  // (walls, containers, water, barricades, stashes). A zombie follows it downhill, so it walks round a building and
  // through the gap instead of pushing into the wall; up close with nothing between, it walks straight at you. Worked
  // out again when you move into another cell (at most NAV.everyS), and the walls again when a barricade goes up or down.
  const NAV = { cell: 0.5, everyS: 0.25, clearAt: 3, stuckS: 10, lostAt: 14 };
  const NW = Math.ceil((N + 2) / NAV.cell), NOFF = 1;   // (cells from -1 to N + 1)
  const navBlocked = new Uint8Array(NW * NW), navDist = new Int32Array(NW * NW).fill(-1);
  let navWalls = "", navFrom = -1, navAt = -9;
  const navCell = (x: number, y: number): number => {
    const cx = Math.floor((x + NOFF) / NAV.cell), cy = Math.floor((y + NOFF) / NAV.cell);
    return cx < 0 || cy < 0 || cx >= NW || cy >= NW ? -1 : cy * NW + cx;
  };
  function navBuildWalls(): void {
    navBlocked.fill(0);
    const pad = ZZ.r + 0.06;   // (a zombie's whole width: no path through a gap it cannot pass)
    const mark = (o: { x: number; y: number; w: number; d: number }): void => {
      for (let cy = Math.max(0, Math.floor((o.y - pad + NOFF) / NAV.cell)); cy <= Math.min(NW - 1, Math.floor((o.y + o.d + pad + NOFF) / NAV.cell)); cy++)
        for (let cx = Math.max(0, Math.floor((o.x - pad + NOFF) / NAV.cell)); cx <= Math.min(NW - 1, Math.floor((o.x + o.w + pad + NOFF) / NAV.cell)); cx++) {
          const mx = cx * NAV.cell - NOFF + NAV.cell / 2, my = cy * NAV.cell - NOFF + NAV.cell / 2;
          if (mx > o.x - pad && mx < o.x + o.w + pad && my > o.y - pad && my < o.y + o.d + pad) navBlocked[cy * NW + cx] = 1;
        }
    };
    for (const o of solids) if (o.x < N + 2 && o.y < N + 2) mark(o);
    for (const st of stashes) if (!(st.secret && !st.found) && st.x < N + 2) mark(stashBox(st));
    for (const bd of builds) if (bd.solid && bd.hp > 0) mark(bd);
    navFrom = -1;
  }
  function navUpdate(): void {
    const walls = builds.filter((b) => b.solid && b.hp > 0).map((b) => `${b.x},${b.y}`).join(";");
    if (walls !== navWalls || !navWalls.length && navFrom < 0 && navAt < 0) { navWalls = walls; navBuildWalls(); }
    const t = performance.now() / 1000, from = me.x < N + 2 ? navCell(me.x, me.y) : -1;
    if (from < 0 || (from === navFrom && t - navAt < 2) || t - navAt < NAV.everyS) return;
    navFrom = from; navAt = t;
    navDist.fill(-1);
    const q = new Int32Array(NW * NW); let head = 0, tail = 0;
    navDist[from] = 0; q[tail++] = from;
    while (head < tail) {
      const c = q[head++]!, cx = c % NW, cy = (c - cx) / NW, dd = navDist[c]! + 1;
      for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
        if (!ox && !oy) continue;
        const nx = cx + ox, ny = cy + oy;
        if (nx < 0 || ny < 0 || nx >= NW || ny >= NW) continue;
        const n = ny * NW + nx;
        if (navDist[n]! >= 0 || navBlocked[n]) continue;
        if (ox && oy && (navBlocked[cy * NW + nx] || navBlocked[ny * NW + cx])) continue;   // (no cutting corners)
        navDist[n] = dd; q[tail++] = n;
      }
    }
  }
  // which way to go from (x, y): toward the neighbouring cell nearest you; null when there is no way (or no field)
  function navDir(x: number, y: number): [number, number] | null {
    const c = navCell(x, y);
    if (c < 0) return null;
    let best = navDist[c]! >= 0 ? navDist[c]! : 1e9, bx = 0, by = 0;
    const cx = c % NW, cy = (c - cx) / NW;
    for (let oy = -1; oy <= 1; oy++) for (let ox = -1; ox <= 1; ox++) {
      const nx = cx + ox, ny = cy + oy;
      if ((!ox && !oy) || nx < 0 || ny < 0 || nx >= NW || ny >= NW) continue;
      const v = navDist[ny * NW + nx]!;
      if (v >= 0 && v < best) { best = v; bx = nx; by = ny; }
    }
    if (best >= 1e9 || (bx === 0 && by === 0 && best === navDist[c])) return null;
    const tx = bx * NAV.cell - NOFF + NAV.cell / 2 - x, ty = by * NAV.cell - NOFF + NAV.cell / 2 - y, m = Math.hypot(tx, ty);
    return m > 1e-6 ? [tx / m, ty / m] : null;
  }
  const onScreen = (x: number, y: number): boolean => { const [sx, sy] = P(x, y); return sx > -40 && sx < W + 40 && sy > -80 && sy < H + 40; };

  // Lock the heading on windup so a player can sidestep the attack.
  function prepareStrike(z: Zed, dx: number, dy: number, target: Build | null): void {
    z.state = "windup";
    z.tgt = target;
    if (z.guard) { z.t = ZZ.windup; return; }
    const spec = PROFILE[z.typeId ?? "walker"];
    z.t = spec.windup; z.charge = 0; z.strike = spec.attack;
    const d = Math.max(.001, Math.hypot(dx, dy));
    z.dir = [dx / d, dy / d];
    z.row = dir8(dx - dy, (dx + dy) / 2) ?? z.row;
    z.stuckT = 0;
  }
  // Only the last third of a stalker windup carries it forward. Collision
  // resolution also applies to the lunge, including barricades and room walls.
  function lunge(z: Zed, from: number, to: number, distance: number): void {
    const ramp = (p: number) => Math.max(0, (p - .64) / .36) ** 2;
    let travel = Math.min(.72 * (ramp(to) - ramp(from)), distance - ZZ.r - R);
    while (travel > 0) {
      const step = Math.min(.075, travel);
      [z.x, z.y] = resolve(z.x + step * z.dir[0], z.y + step * z.dir[1], ZZ.r);
      travel -= step;
    }
  }

  function stepZeds(dt: number): void {
    if (waves || MAP === "farm" || MAP === "yard" || MAP === "arena") navUpdate();
    // what you wear can change on a raid (the inventory): look again now and then
    if (!waves && srv?.worn && (wearAt += dt) > 2) { wearAt = 0; dressMe(); }
    const now = performance.now() / 1000;
    for (const z of zs) {
      if (z.state === "dead") { z.t += dt; continue; }
      if (!z.guard && z.headless !== undefined) {
        z.headless = Math.max(0, z.headless - dt);
        if (z.headless === 0) { finishZed(z, z.woundBy ?? myId); continue; }
      }
      const spec = PROFILE[z.typeId ?? "walker"];
      const reach = z.guard ? ZZ.reach : spec.reach;
      z.cd = Math.max(0, z.cd - dt);
      if (z.kb.t > 0) {
        const f = Math.min(dt, z.kb.t) / 0.25;
        [z.x, z.y] = resolve(z.x + z.kb.x * f, z.y + z.kb.y * f, ZZ.r);
        z.kb.t -= dt;
      }
      const T = targetOf(z);
      let dx = T.x - z.x, dy = T.y - z.y, d = Math.hypot(dx, dy), via = false;
      {
        // you are somewhere else (a room, or out of one): it heads for the door and comes through
        const zrm = roomAt(z.x, z.y), mrm = roomAt(T.x, T.y);
        if (zrm !== mrm) {
          const door = zrm ? doors.find((dd) => dd.label === "Go back out" && roomAt(dd.x, dd.y) === zrm) : doors.find((dd) => roomAt(dd.to[0], dd.to[1]) === mrm);
          if (door) {
            if (Math.hypot(door.x - z.x, door.y - z.y) < 0.75) [z.x, z.y] = resolve(door.to[0], door.to[1], ZZ.r);
            dx = door.x - z.x; dy = door.y - z.y; d = Math.max(1e-3, Math.hypot(dx, dy)); via = true;
          }
        }
      }
      if (z.state === "stunned") { z.t -= dt; if (z.t <= 0) z.state = "chase"; continue; }
      if (z.state === "windup") {
        z.t = Math.max(0, z.t - dt);
        const charge = z.charge ?? 0;
        z.charge = 1 - z.t / (z.guard ? ZZ.windup : spec.windup);
        if (z.strike === "lunge" && !z.tgt && !via && !((z.missing ?? 0) & 12)) {
          lunge(z, charge, z.charge, d);
          dx = T.x - z.x; dy = T.y - z.y; d = Math.hypot(dx, dy);
        }
        if (z.t <= 0) {
          const arms = (z.missing ?? 0) & 3, bd = z.tgt;
          z.tgt = null; z.state = "chase"; z.shoveT = now;
          z.cd = (z.guard ? ZZ.cooldown : spec.cooldown) * (arms === 3 ? 1.7 : arms ? 1.35 : 1);
          const damage = z.guard ? ZZ.damage : Math.round(ZZ.damage * spec.damage);
          const fac = (dx * z.dir[0] + dy * z.dir[1]) / Math.max(d, .001);
          if (bd) {
            if (bd.hp > 0 && rectDist(bd, z.x, z.y) < reach + .3) hitBuild(bd, damage * 2);
          } else if (!via && T.alive && d < (z.strike === "lunge" ? 1.03 : reach + .35) &&
                     roomAt(z.x, z.y) === roomAt(T.x, T.y) && (z.guard ||
                      (fac > (z.strike === "sweep" ? -.25 : .2) && clearShot(z.x, z.y, T.x, T.y)))) {
            const push = (z.guard ? 1 : spec.push) / Math.max(d, .001);
            strikeAt(T, dx * push, dy * push, damage);
          }
        }
        continue;
      }
      const cop = isCop(z), see = cop ? COP.see : ZZ.see, lose = cop ? COP.lose : ZZ.lose;   // (police watch the street: they spot you further off)
      if (T.alive && (d < see || (z.state === "chase" && d < lose))) z.state = "chase";
      else if (z.state === "chase") { z.state = "wander"; z.t = 0; }
      if (cop && T.id === myId && copStep(z, dt, d, dx, dy, via)) continue;
      else if (cop) { z.aim = false; z.cuff = 0; }
      let vx = 0, vy = 0, sp = 0;
      if (z.state === "chase") {
        if (!via && d < reach && z.cd <= 0 && (z.guard || clearShot(z.x, z.y, T.x, T.y))) {
          prepareStrike(z, dx, dy, null); continue;
        }
        if (d > reach * .7 || (!z.guard && !clearShot(z.x, z.y, T.x, T.y))) {
          vx = dx / Math.max(.001, d); vy = dy / Math.max(.001, d); sp = ZZ.chase * spec.speed;
        }
        const plain = d < NAV.clearAt && clearShot(z.x, z.y, T.x, T.y);
        const nd = !via && T.id === myId && !plain && z.x < N + 2 ? navDir(z.x, z.y) : null;
        // stuck on something: sidestep for a moment (even on the path: a corner it shaves)
        if (z.stuckT > 0) { vx = z.dir[0]; vy = z.dir[1]; z.stuckT -= dt; }
        else if (nd) { vx = nd[0]; vy = nd[1]; }
        // lost (zombie mode): off screen and no nearer for NAV.stuckS, it finds its way back toward you (still off screen)
        const tnow = performance.now() / 1000;
        if (z.near === undefined || d < z.near - 0.5) { z.near = d; z.nearT = tnow; }
        else if (waves && !guest() && tnow - (z.nearT ?? tnow) > NAV.stuckS && d > NAV.lostAt && !onScreen(z.x, z.y)) {
          for (let k = 0; k < 12; k++) {
            const a = zr() * Math.PI * 2, r = NAV.lostAt * (0.75 + zr() * 0.35), [nx2, ny2] = resolve(T.x + Math.cos(a) * r, T.y + Math.sin(a) * r, ZZ.r);
            if (!onScreen(nx2, ny2) && navDist[navCell(nx2, ny2)]! >= 0) { z.x = nx2; z.y = ny2; break; }
          }
          z.near = undefined; z.nearT = tnow;
        }
      } else {
        z.t -= dt;
        if (z.t <= 0) { const a = zr() * Math.PI * 2; z.dir = zr() < 0.35 ? [0, 0] : [Math.cos(a), Math.sin(a)]; z.t = 1.5 + zr() * 2.5; }
        vx = z.dir[0]; vy = z.dir[1]; sp = ZZ.walk * spec.speed;
      }
      const lost = (z.missing??0)&12;
      if (z.typeId !== "crawler") sp *= lost === 12 ? .29 : lost ? .57 : 1;
      if (z.headless !== undefined) sp *= .86;
      if (sp > 0 && (vx || vy)) {
        const ox = z.x, oy = z.y, n2 = Math.max(1, Math.ceil(sp * dt / 0.08));
        for (let k = 0; k < n2; k++) [z.x, z.y] = resolve(z.x + vx * sp * dt / n2, z.y + vy * sp * dt / n2, ZZ.r);
        const moved = Math.hypot(z.x - ox, z.y - oy);
        z.walked += moved;
        const sxv = (vx - vy), syv = (vx + vy) / 2, r = dir8(sxv, syv); if (r !== null) z.row = r;
        const wall = z.state === "chase" && moved < sp * dt * 0.5 ? builds.find((bd) => bd.solid && bd.hp > 0 && rectDist(bd, z.x, z.y) < ZZ.r + 0.25) : undefined;
        if (wall && z.cd <= 0) { prepareStrike(z, vx, vy, wall); continue; }
        if (z.state === "chase" && moved < sp * dt * 0.25 && z.stuckT <= 0) { const a = Math.atan2(vy, vx) + (zr() < 0.5 ? 1.6 : -1.6); z.dir = [Math.cos(a), Math.sin(a)]; z.stuckT = 0.7; }
        if (z.state === "wander" && moved < sp * dt * 0.25) z.t = 0;
      }
    }
    // they keep apart from each other and from you
    for (const a of zs) {
      if (a.state === "dead") continue;
      for (const b of zs) {
        if (b === a || b.state === "dead") continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
        if (d < ZZ.r * 2 && d > 1e-4) { const push = (ZZ.r * 2 - d) / 2; [a.x, a.y] = resolve(a.x - dx / d * push, a.y - dy / d * push, ZZ.r); [b.x, b.y] = resolve(b.x + dx / d * push, b.y + dy / d * push, ZZ.r); }
      }
      const dx = me.x - a.x, dy = me.y - a.y, d = Math.hypot(dx, dy);
      if (d < ZZ.r + R && d > 1e-4) { const push = ZZ.r + R - d; [a.x, a.y] = resolve(a.x - dx / d * push, a.y - dy / d * push, ZZ.r); }
    }
    // the dead fade away; a new one turns up now and then, far from you, while there are fewer than ZZ.count
    for (let i = zs.length - 1; i >= 0; i--) if (zs[i]!.state === "dead" && zs[i]!.t > BODY_S) zs.splice(i, 1);   // (the body lies a while: search it)
    if (!waves && !duel && MAP !== "place" && MAP !== "district" && zs.filter((z) => z.state !== "dead").length < ZZ.count + Math.min(4, peers.size * 2)) { respawnT += dt; if (respawnT >= ZZ.respawnS) { respawnT = 0; spawnZed([me.x, me.y]); } }
    void now;
  }
  let downs = 0, knockouts = 0;
  const DUEL_BACK_S = 3;
  function respawn(): void {
    if (over) return;
    const a = Math.random() * Math.PI * 2, r = 3 + Math.random() * 5;
    [me.x, me.y] = resolve(spawn[0] + Math.cos(a) * r, spawn[1] + 3 + Math.sin(a) * r);
    hp = ME_HP; hpShown = -1; deadT = 0; killedBy = ""; meAct = null; kb.t = 0;
    flash("Back in!"); play("ok"); room?.send("s", stateMsg());
  }
  let killedBy = "", downedUntil = 0, reviving: { id: string; t: number } | null = null;
  const DOWN_S = 25, REVIVE_S = 2.5, REVIVE_HP = 40;
  function hurtMe(nx: number, ny: number, dmg = ZZ.damage, by = ""): void {
    if (hp <= 0 || over) return;
    if (!god) hp = Math.max(0, hp - dmg);
    kb.x = nx * ZZ.shove; kb.y = ny * ZZ.shove; kb.t = 0.25;
    stopJump();   // (a blow ends the jump)
    hurtT = performance.now() / 1000;
    if (!ground && !dive && spr?.clips?.shoved) { me.row = dir8(-(nx - ny), -(nx + ny) / 2) ?? me.row; act("shoved", 12); }   // (staggering back, facing the zombie)
    if (waves) { const k = (["shirt", "pants", "shoes"] as const)[Math.floor(zr() * 3)]!; runWear[k] = Math.min(100, runWear[k] + 6); runWear.dirt = Math.min(100, runWear.dirt + 3); dressMe(); }
    floats.push({ x: me.x, y: me.y, text: god ? "0" : `-${dmg}`, col: "#ff6b5e", t: hurtT });
    play("no");
    if (searching) searching = null;
    if (srv?.isOpen()) srv.close();
    if (open) closeLoot();
    if (hp <= 0) {
      deadT = hurtT; killedBy = by;
      // co-op (owner: "keep going"): with a friend up, you go down instead; they can pick you up before the time runs out
      if (!by && [...peers.values()].some((q) => friendly(q) && !q.dead && !q.down && fresh(q))) {
        downedUntil = hurtT + DOWN_S; flash(`You're down! A teammate can pick you up (${DOWN_S} s)`); room?.send("s", stateMsg()); return;
      }
      if (by) flash(`${by} knocked you out`);
      if (duel) { downs++; room?.send("s", stateMsg()); setTimeout(respawn, DUEL_BACK_S * 1000); return; }
      if (MAP === "place" || MAP === "district") { flash("Caught! They throw you out"); setTimeout(() => { if (!over) finish(false, false); }, 1300); return; }   // (a place: caught loses what you found here, not everything)
      room?.send("s", stateMsg()); setTimeout(() => { if (!over) finish(false, true); }, 1300);
    }
  }
  // ---- zombie mode: waves, cash, the shop, building
  let wave = 0, waveLeft = 0, breakT = FIRST_BREAK_S, cash = 0, kills = 0, boostUntil = 0, buildId = 0;
  let weapon: Weapon = WEAPONS[0]!;
  let hasGun = false, gunOut = false, mag = 0, ammo = 0, reloadUntil = 0, lastShot = -9;
  // All eight view rows carry a weapon. Quantizing the visual row does not change the shot vector.
  function gunRow(row: number): number { return row; }
  const tracers: Array<{ x0: number; y0: number; row: number; x1: number; y1: number; t: number; pid?: string; zid?: number; zap?: boolean }> = [];
  // the way you face, on the ground
  const facingVec = (): [number, number] => { const a = me.row * Math.PI / 4, sx = Math.sin(a), sy = Math.cos(a); const gx = sx / 2 + sy, gy = -sx / 2 + sy, m = Math.hypot(gx, gy); return [gx / m, gy / m]; };
  // Kill credit transfers only on actual death. A shot that finishes a
  // headless enemy takes priority over the earlier, nonlethal headshot.
  function finishZed(z: Zed, by: string): void {
    if (z.state === "dead") return;
    z.state = "dead"; z.hp = 0; z.t = 0; z.tgt = null;
    delete z.headless; delete z.woundBy;
    if (by === myId) killed(z);
    else if (!z.paid) {
      z.paid = true;
      if (waves) waveLeft = Math.max(0, waveLeft - 1);
      room?.sendReliable("kill", { id: z.id, by }, by);
      const l = credited.get(by) ?? []; l.push(z.id); if (l.length > 80) l.shift(); credited.set(by, l);
    }
  }
  function confirmHead(z: Zed, survived: boolean): void {
    headshot(z);
    if (survived) floats.push({ x: z.x, y: z.y, text: "Still moving!", col: "#ffd27a", t: performance.now() / 1000 });
  }
  function hitZed(z: Zed, dmg: number, shove: number, stun: number, col: string, kbT = 0.2, from: [number, number] = [me.x, me.y], by = myId, part = 0): void {
    if (z.state === "dead" || !(dmg > 0)) return;
    if (z.guard) part = 0;
    // Ignore a stale second head hit from the same co-op frame.
    if (part === 16 && ((z.missing ?? 0) & 16)) return;
    const dx = z.x - from[0], dy = z.y - from[1], d = Math.max(1e-3, Math.hypot(dx, dy));
    z.hitT = performance.now() / 1000;
    if (by === myId) markHit(part === 16 ? "head" : dmg >= z.hp ? "kill" : "hit");   // (the crosshair's hit marker)
    if (guest()) {
      if (part !== 16) floats.push({ x: z.x, y: z.y, text: `-${dmg}`, col, t: z.hitT });
      room!.sendReliable("hit", { id: z.id, part, dmg, sh: shove, st: stun, kt: kbT, ax: +from[0].toFixed(2), ay: +from[1].toFixed(2) }, hostId());
      return;
    }
    if (detach(z, part, z.hitT) && part === 16) {
      const remaining = resolveHeadshot(z.hp, zr());
      dmg = z.hp - remaining;
      if (remaining > 0) {
        z.headless = HEADLESS_SECONDS; z.woundBy = by;
        stun = Math.min(.32, stun);
      }
      if (by === myId) confirmHead(z, remaining > 0);
      else room?.sendReliable("zh", { id: z.id, by, alive: remaining > 0 }, by);
    } else if (by === myId) floats.push({ x: z.x, y: z.y, text: `-${dmg}`, col, t: z.hitT });
    z.hp -= dmg;
    z.tgt = null; z.charge = 0;
    z.kb = { x: dx / d * shove, y: dy / d * shove, t: kbT };
    if (z.hp <= 0) finishZed(z, by);
    else { z.state = "stunned"; z.t = stun; if (z.cuff) { z.cuff = 0; flash("You broke free!"); } }
  }
  function reload(): void {
    const now = performance.now() / 1000;
    if (!pistolAllowed() || now < reloadUntil || mag >= GUN.mag) return;
    if (ammo <= 0) { flash("Out of ammo: buy more at the supply truck"); play("no"); return; }
    reloadUntil = now + GUN.reloadS; act("pistolreload", 9 / GUN.reloadS); play("click"); voices.reload(now);
    if (live()) {
      const want = Math.min(GUN.mag - mag, ammo);
      void srv!.load!(raidId, want).then((r) => { setTimeout(() => { mag += r.used; ammo = r.ammo; play("click"); }, Math.max(0, reloadUntil * 1000 - performance.now())); }).catch(() => { reloadUntil = 0; });
      return;
    }
    setTimeout(() => { const n = Math.min(GUN.mag - mag, ammo); mag += n; ammo -= n; play("click"); }, GUN.reloadS * 1000);
  }
  // the butt of the gun (right click, or Q, with the pistol out): a short swing at whatever is just in front
  function gunBash(): void {
    const now = performance.now() / 1000;
    if (now < reloadUntil || now - lastShot < GUN.cooldown) return;
    me.row = aimRow() ?? me.row;
    const target = aimVec();
    const [gx, gy] = target ?? facingVec();
    lastShot = now; act("pistolbash", 12); play("click"); rootUntil = now + ROOT.bash; me.walking = false;
    const close = zs.filter((z) => z.state !== "dead" && Math.hypot(z.x - me.x, z.y - me.y) < GUN.bashReach + ZZ.r && ((z.x - me.x) * gx + (z.y - me.y) * gy) > 0.2)
      .sort((a, b) => Math.hypot(a.x - me.x, a.y - me.y) - Math.hypot(b.x - me.x, b.y - me.y))[0];
    setTimeout(() => {
      if (close && close.state !== "dead" && Math.hypot(close.x - me.x, close.y - me.y) < GUN.bashReach + ZZ.r + 0.3) { hitZed(close, GUN.bash, 1.4, 0.6, "#ffd27a"); play("coin"); }
      else if (hitPlayers(gx, gy, GUN.bashReach, 1.2, GUN.bash, 1.4)) play("coin");
    }, 4 / 12 * 1000);
  }
  function fireGun(): void {
    if (!pistolAllowed()) return;
    const now = performance.now() / 1000;
    if (now < reloadUntil || now - lastShot < GUN.cooldown) return;
    // Keep directional assistance for touch controls.
    me.row = aimRow() ?? me.row;
    const target = aimVec();
    let [gx, gy] = target ?? facingVec();
    let picked: Zed | undefined, part=0, front=-Infinity;
    if(mouseS) for(const z of zs){
      if(z.state==="dead" || z.guard) continue;
      const [px,py]=P(z.x,z.y), scale=TW*.56*1.9*PROFILE[z.typeId ?? "walker"].size/200;
      const x=(mouseS[0]-px)/scale, y=(mouseS[1]-py)/scale;
      if(py<front || Math.abs(x)>170 || y < -225 || y>70) continue;
      const hit=rig(null,heads,z,now,x,y);
      if(hit<0) continue;
      const dx=z.x-me.x,dy=z.y-me.y,d=Math.hypot(dx,dy);
      if(d<.001 || d>GUN.range) continue;
      picked=z; part=hit; front=py; gx=dx/d; gy=dy/d;
    }
    // (owner: "improve the aiming. i missing so much") the pointer on a figure's drawn body (feet to head, a little
    // either side) aims at that figure: the ground under the pointer is behind it, so aiming there missed
    let onBody: Zed | null = null, onFoe: Peer | null = null, frontY = -Infinity;
    if (mouseS) {
      const hh = TW * 0.56 * 1.95, half = TW * 0.32;
      const over = (x: number, y: number): boolean => { const [px, py] = P(x, y); return mouseS![0] > px - half && mouseS![0] < px + half && mouseS![1] > py - hh - 6 && mouseS![1] < py + 8; };
      for (const z of zs) if (z.state !== "dead" && Math.hypot(z.x - me.x, z.y - me.y) <= GUN.range && over(z.x, z.y)) { const py = P(z.x, z.y)[1]; if (py > frontY) { frontY = py; onBody = z; onFoe = null; } }
      for (const pr of foes()) if (Math.hypot(pr.x - me.x, pr.y - me.y) <= GUN.range && over(pr.x, pr.y)) { const py = P(pr.x, pr.y)[1]; if (py > frontY) { frontY = py; onFoe = pr; onBody = null; } }
      const aimAt = picked ?? onBody ?? onFoe;
      if (aimAt) { const dx = aimAt.x - me.x, dy = aimAt.y - me.y, d = Math.hypot(dx, dy); if (d > 0.001) { gx = dx / d; gy = dy / d; } }
    }
    if (mag <= 0) { reload(); return; }
    mag--; lastShot = now; play("shot");
    act("pistolfire", 16);
    // the first zombie in line (within the aim help), unless something solid is in the way first
    let best: Zed | null = null, bt = GUN.range;
    for (const z of zs) {
      if (z.state === "dead") continue;
      const dx = z.x - me.x, dy = z.y - me.y, t = dx * gx + dy * gy;
      if (t <= 0 || t > bt) continue;
      const off = Math.abs(dx * gy - dy * gx);
      if (z !== picked && z !== onBody && off > ZZ.r + (target ? 0.22 + t * Math.tan(GUN.help * 0.5) : 0.1 + t * Math.tan(GUN.help))) continue;
      best = z; bt = t;
    }
    let end = bt;
    for (let t = 0.4; t < bt; t += 0.1) {
      const x = me.x + gx * t, y = me.y + gy * t;
      if (solids.some((o) => (HEIGHT[o.kind] ?? 1) > 0.8 && o.kind !== "lamp" && o.kind !== "bollard" && o.kind !== "fence" && x > o.x && x < o.x + o.w && y > o.y && y < o.y + o.d) || builds.some((b) => b.solid && x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.d)) { end = t; best = null; break; }
    }
    // another player in line first (extraction)
    let foe: Peer | null = null;
    for (const pr of foes()) {
      const dx = pr.x - me.x, dy = pr.y - me.y, t = dx * gx + dy * gy;
      if (t <= 0 || t > (best ? bt : end)) continue;
      if (pr !== onFoe && Math.abs(dx * gy - dy * gx) > R + 0.1 + t * Math.tan(GUN.help)) continue;
      foe = pr; end = t; best = null;
    }
    // from the gun as it is drawn (GUN_AT, by the row you face)
    const tx = foe ? foe.x : best ? best.x : me.x + gx * end, ty = foe ? foe.y : best ? best.y : me.y + gy * end;
    tracers.push({ x0: me.x, y0: me.y, row: gunRow(me.row), x1: tx, y1: ty, t: now });
    room?.send("shot", { r: gunRow(me.row), x: +tx.toFixed(2), y: +ty.toFixed(2) });
    if (foe) hurtPeer(foe, GUN.damage, gx, gy, 0.5);
    if (best) {
      const hit=best===picked?part:0;
      hitZed(best,hit && hit!==16?10:GUN.damage,0.5,0.3,"#ff9f43",0.2,[me.x,me.y],myId,hit);
    }
    if (best || foe) play(hitMark?.kind === "hit" ? "hit" : "kill");   // (a tick under the shot: the marker's sound)
    if (mag <= 0 && ammo > 0) setTimeout(reload, 250);
  }
  // A headshot (owner: "when player gets headshot can you show it, and have a voice say it"): HEADSHOT across the
  // screen and over the one you hit, and an announcer's voice (the browser's own speech; quiet when sound is off).
  // Another within HS_CHAIN_S makes it a double, then a triple.
  const HS_CHAIN_S = 3;
  let hsAt = -99, hsChain = 0;
  function headshot(z: Zed): void {
    const t = performance.now() / 1000;
    hsChain = t - hsAt < HS_CHAIN_S ? Math.min(3, hsChain + 1) : 1; hsAt = t;
    const word = hsChain === 3 ? "Triple headshot!" : hsChain === 2 ? "Double headshot!" : "Headshot!";
    floats.push({ x: z.x, y: z.y - 0.6, text: "HEADSHOT", col: "#ff4d4d", t });
    let el = root.querySelector<HTMLElement>(".xr-hs");
    if (!el) { el = document.createElement("div"); el.className = "xr-hs"; el.setAttribute("aria-live", "polite"); root.append(el); }
    el.textContent = word.replace("!", "").toUpperCase();
    el.classList.remove("on"); void el.offsetWidth; el.classList.add("on");
    voices.headshot(t);
  }
  const owned = new Set<string>(["fists"]);
  const kit: Record<string, number> = { bandage: 0, medkit: 0, drink: 0 };
  let placing: { good: Good; rot: boolean } | null = null, mouseW: [number, number] | null = null;
  const BEST_KEY = MAP === "farm" ? "openwar.zombies.best.farm" : MAP === "arena" ? "openwar.zombies.best.arena" : "openwar.zombies.best";   // (the best wave, per map)
  const best = (): number => { try { return Number(localStorage.getItem(BEST_KEY) ?? 0) || 0; } catch { return 0; } };
  // where zombies come from: the gaps in the fence and wall, and along the edges
  const EDGE: Array<[number, number]> = MAP === "arena" ? [[12, 9], [22, 9], [32, 9], [35, 14], [35, 22], [35, 30], [30, 35], [22, 35], [14, 35], [9, 30], [9, 22], [9, 14]] : MAP === "farm" ? [[21, 0.8], [N - 0.8, 35], [0.8, 20], [30, 0.8], [N - 0.8, 10], [0.8, 40], [30, N - 0.8], [10, N - 0.8], [N - 0.8, 20], [0.8, 30]] : [[21.5, 0.8], [0.8, 31], [N - 0.8, RAIL_Y], [8, 0.8], [36, 0.8], [0.8, 8], [0.8, 40], [N - 0.8, 30], [12, N - 0.8], [32, N - 0.8]];
  function zroll(n: number): Item[] {
    const out: Item[] = [], tot = ZLOOT_W.reduce((a, b) => a + b, 0);
    for (let k = 0; k < n; k++) { let r = zr() * tot, i = 0; while (r > ZLOOT_W[i]!) { r -= ZLOOT_W[i]!; i++; } out.push({ ...ZLOOT[i]!, id: 300000 + Math.floor(zr() * 1e9) }); }
    return out;
  }
  function restock(share: number): void { for (const st of stashes) if (!st.items.length && zr() < share) { st.items = zroll(1 + Math.floor(zr() * 3)); st.revealed = 0; searched.delete(st); } }
  // taking what was found: each thing to where it goes (cash, the kit, ammo, a weapon)
  function zloot(st: Stash): void {
    const got: string[] = [];
    for (const it of st.items) {
      if (it.label === "Cash") cash += it.value;
      else if (it.label === "Bandage") kit.bandage = (kit.bandage ?? 0) + 1;
      else if (it.label === "Medkit") kit.medkit = (kit.medkit ?? 0) + 1;
      else if (it.label === "Energy drink") kit.drink = (kit.drink ?? 0) + 1;
      else if (it.label === "Ammo") ammo += it.value;
      else { const w = WEAPONS.find((x) => x.label === it.label); if (w) { if (owned.has(w.id)) { cash += Math.round(w.price / 3); it.label = `${w.label} (sold, $${Math.round(w.price / 3)})`; } else { owned.add(w.id); if (weapon.id === "fists") weapon = w; } } }
      got.push(`${it.icon} ${it.label}${it.label === "Cash" ? ` $${it.value}` : it.label === "Ammo" ? ` ×${it.value}` : ""}`);
    }
    st.items = []; st.revealed = 0;
    if (got.length) { flash(`Found: ${got.join(" · ")}`); play("coin"); floats.push({ x: st.x, y: st.y, text: got.length > 1 ? `+${got.length} things` : got[0]!, col: "#7fe39a", t: performance.now() / 1000 }); }
    else { flash("Nothing here"); play("click"); }
  }
  const TOUGH = { hpPerWave: 0.25, speedPerWave: 0.08, speedMax: 3.5, damagePerWave: 1, damageMax: 34,
    runnerFrom: WAVE_FROM.runner, bruteFrom: WAVE_FROM.brute };
  function toughen(w: number): void {
    ZZ.hp = Math.round(Z.hp * (1 + TOUGH.hpPerWave * (w - 1)));
    ZZ.chase = Math.min(TOUGH.speedMax, Z.chase + TOUGH.speedPerWave * w);
    ZZ.damage = Math.min(TOUGH.damageMax, Z.damage + TOUGH.damagePerWave * (w - 1));
  }
  function waveZed(x: number, y: number): Zed {
    return newZombie(chooseZed(zr(), wave), x, y);
  }
  function startWave(): void {
    wave++;
    if (wave > 1) restock(RESTOCK);
    toughen(wave);
    ZZ.see = 999; ZZ.lose = 999;
    waveLeft = 4 + wave * 2;
    spawnQ = waveLeft; spawnT = 0;
    flash(`Wave ${wave}: ${waveLeft} zombies`); play("no");
    const news = wave === WAVE_FROM.crawler ? " · watch for low crawlers" : wave === WAVE_FROM.stalker ? " · stalkers can lunge" : wave === TOUGH.runnerFrom ? " · runners are coming: fast and fragile" : wave === TOUGH.bruteFrom ? " · brutes are coming: slow, huge, they hit hard" : wave > 1 ? " · they're tougher now" : "";
    banner(`Wave ${wave}`, `${waveLeft} zombies are coming${news}`, "start");
    runWear.dirt = Math.min(100, runWear.dirt + 6); dressMe();
  }
  let spawnQ = 0, spawnT = 0, groupLeft = 0;
  // ---- the test zone (owner: "give me a demo scene with everything so i can test everything out"): zombie mode with
  // everything bought, no waves until asked, and a panel to spawn zombies, heal, not die and wear the clothes
  const sandbox = waves && !!hooks.sandbox;
  let god = false;
  if (sandbox) {
    cash = 99999; for (const w of WEAPONS) owned.add(w.id); weapon = WEAPONS.find((w) => w.id === "axe")!;
    hasGun = true; gunOut = true; mag = GUN.mag; ammo = 300; kit.bandage = 10; kit.medkit = 10; kit.drink = 10; breakT = 0;
  }
  function spawnNear(n: number): void {
    for (let k = 0; k < n; k++) {
      const a = zr() * Math.PI * 2, r = 5 + zr() * 3, [x, y] = resolve(me.x + Math.cos(a) * r, me.y + Math.sin(a) * r, ZZ.r);
      // In the sandbox, +1 followed by +5 shows each type once.
      zs.push(newZombie(TYPES[zid % TYPES.length]!, x, y));
    }
  }
  // Test-zone actions let artists check the rig without using inventory or sending game events.
  let flight: ItemFlight | null = null;
  const samples = new Map<string, HTMLImageElement>();
  if (sandbox) for(const key of ["soda","water"]) {
    const image = new Image();
    image.src = new URL("art/stock3d/icons/"+key+".webp",document.baseURI).href;
    samples.set(key,image);
  }
  function tryFlight(kind:"overthrow"|"toss"):void {
    const item=samples.get(kind==="overthrow"?"soda":"water");
    if (!item?.naturalWidth) { flash("Loading throw item"); return; }
    const ok=requestThrow({item, kind, onRelease: r => {
      const d=kind==="overthrow"?4:2.15;
      flight=new ItemFlight(r,P,TW,r.playerX+r.aim[0]*d,r.playerY+r.aim[1]*d);
    }});
    if (!ok) flash("Stand or crouch with your hands free to act");
  }
  function drawTest(): void {
    if (!sandbox) return;
    const b = (id: string, label: string, on = false): string => `<button type="button" data-t="${id}" class="${on ? "on" : ""}">${label}</button>`;
    $("xr-test").innerHTML = `<b data-tfold>Test zone <i>▾</i></b>${b("one", "+1 zombie")}${b("five", "+5 zombies")}${b("wave", "Next wave")}${b("kill", "Kill all")}${b("heal", "Heal")}${b("god", god ? "Can't die: on" : "Can't die: off", god)}${b("wear", "Wear clothes")}${b("new", "New clothes")}${b("cash", "+$10,000")}${b("overthrow", "Throw can")}${b("toss", "Toss bottle")}`;
  }
  $("xr-test").addEventListener("click", (e) => {
    if ((e.target as HTMLElement).closest("[data-tfold]")) { $("xr-test").classList.toggle("open"); return; }
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
    if (!t) return;
    if (sandbox && (t === "overthrow" || t === "toss")) { tryFlight(t); return; }
    if (guest() && (t === "one" || t === "five" || t === "wave")) { room!.sendReliable("cmd", { t }, hostId()); return; }
    if (t === "one") spawnNear(1);
    else if (t === "five") spawnNear(5);
    else if (t === "wave") startWave();
    else if (t === "kill") { for (const z of zs) if (z.state !== "dead") { z.hp = 0; z.state = "dead"; z.t = 0; killed(z); } }
    else if (t === "heal") { hp = ME_HP; hpShown = -1; }
    else if (t === "god") god = !god;
    else if (t === "wear") { runWear.shirt = Math.min(100, runWear.shirt + 25); runWear.pants = Math.min(100, runWear.pants + 25); runWear.shoes = Math.min(100, runWear.shoes + 25); runWear.dirt = Math.min(100, runWear.dirt + 25); dressMe(); }
    else if (t === "new") { runWear.shirt = runWear.pants = runWear.shoes = runWear.dirt = 0; dressMe(); }
    else if (t === "cash") { cash += 10000; (srv as unknown as { give?: (n: number) => void } | null)?.give?.(10000); }
    play("click"); drawTest();
  });
  drawTest();
  if (waves && !srv) for (const st of stashes) { st.items = zr() < 0.75 ? zroll(1 + Math.floor(zr() * 3)) : []; st.revealed = 0; }
  // ---- a signed-in zombie run (088): what you hold, your ammo and cash are your real inventory's
  let shopGoods: ShopGood[] = [], buildPrice: Record<string, number> = {};
  const live = (): boolean => waves && !!srv && raidId > 0;
  const HELD: Record<string, string> = { brass_knuckles: "knuckles", baseball_bat: "bat", pipe: "pipe" };
  // two in the hands (089): the primary and the secondary; the swap key (G) swaps which one is out
  let useSecond = false, heldNames: [string, string] = ["", ""];
  function syncHeld(): void {
    if (!live() && !(srv?.holding && !waves)) return;   // (a raid too: the weapon slots beside the hotbar, melee only)
    const p = srv!.holding?.() ?? null, q = srv!.second?.() ?? null;   // (cash comes from the server's answers: the inventory's copy can be older)
    // (an empty slot is your bare hands: with no secondary, the swap key puts the primary away and you fight with your fists, owner)
    const h = useSecond ? q : p;
    ammo = srv!.ammoHeld?.() ?? 0;
    hasGun = waves && (p === "pistol" || q === "pistol"); gunOut = waves && h === "pistol";
    weapon = WEAPONS.find((w) => w.id === (h ? HELD[h] : undefined)) ?? WEAPONS[0]!;
    const name = (c: string | null): string => c === "pistol" ? "Pistol" : c ? (WEAPONS.find((w) => w.id === HELD[c])?.label ?? c.replace(/_/g, " ")) : "Fists";
    heldNames = [name(p), name(q)];
    syncHands();
  }
  // the weapon slots beside the hotbar (inventory.ts): which one is out, the pistol's rounds (told when they change)
  let handsSent = "";
  function syncHands(): void {
    if (!srv?.hands) return;
    const st: HandsState = { active: useSecond ? 1 : 0, mag: waves ? mag : null, magMax: GUN.mag, reloading: performance.now() / 1000 < reloadUntil };
    const key = `${st.active}|${st.mag}|${st.reloading}`;
    if (key !== handsSent) { handsSent = key; srv.hands(st); }
  }
  srv?.onHand?.((i) => { if ((i === 1) !== useSecond) swapHands(); });
  function toggleWeapon(): void {
    if (jump >= 0) return;
    if (live()) swapHands();
    else if (hasGun) { gunOut = !gunOut; flash(gunOut ? `Pistol out: ${mag}/${GUN.mag}, ${ammo} spare` : `${weapon.label} in hand`); play("click"); }
  }
  function swapHands(): void {
    if (jump >= 0) return;
    if (!live() && !(srv?.holding && !waves)) return;
    const p = srv!.holding?.() ?? null, q = srv!.second?.() ?? null;
    if (!p && !q) { flash("Nothing in your hands: put weapons in Primary and Secondary (inventory)"); return; }
    useSecond = !useSecond; syncHeld(); play("click");
    flash(`${useSecond ? "Secondary" : "Primary"}: ${heldNames[useSecond ? 1 : 0]}${gunOut ? ` (${mag}/${GUN.mag}, ${ammo} spare)` : ""}`);
  }
  srv?.onHeal?.((k) => { if (!waves || hp <= 0) return; const add = k.code === "first_aid" ? ME_HP : Math.max(10, (k.health || 0) * 2 + (k.restore || 0)); hp = Math.min(ME_HP, hp + add); hpShown = -1; if (!srv?.onConsume) act(useClip(k.code, null), 7); floats.push({ x: me.x, y: me.y, text: `+${Math.min(add, ME_HP)}`, col: "#7fe39a", t: performance.now() / 1000 }); });
  srv?.onConsume?.((k) => { if (hp <= 0 || over) return; const c = useClip(k.code, k.use); act(c, c === "bandage" ? 7 : 8); });
  function stepWaves(dt: number): void {
    // spikes hurt what crosses them
    for (const bd of builds) if (bd.kind === "spikes" && bd.hp > 0) for (const z of zs) {
      if (z.state === "dead" || rectDist(bd, z.x, z.y) > 0.05) continue;
      z.hp -= 18 * dt; z.hitT = performance.now() / 1000;
      if (z.hp <= 0) finishZed(z, z.woundBy ?? myId);
    }
    const alive = zs.filter((z) => z.state !== "dead").length, cap = Math.min(SPAWN.aliveMax, SPAWN.aliveBase + SPAWN.alivePerWave * wave);
    if (spawnQ > 0 && alive < cap) {
      spawnT -= dt;
      if (spawnT <= 0) {
        groupLeft--;
        if (groupLeft <= 0) { groupLeft = SPAWN.group[0] + Math.floor(zr() * (SPAWN.group[1] - SPAWN.group[0] + 1)); spawnT = SPAWN.pauseS[0] + zr() * (SPAWN.pauseS[1] - SPAWN.pauseS[0]); }
        else spawnT = SPAWN.inGroupS + zr() * 0.6;
        const [ex, ey] = EDGE[Math.floor(zr() * EDGE.length)]!, [x, y] = resolve(ex + (zr() - 0.5) * 2, ey + (zr() - 0.5) * 2, ZZ.r);
        zs.push(waveZed(x, y));
        spawnQ--;
      }
    }
    if (!sandbox && wave > 0 && waveLeft <= 0 && spawnQ <= 0 && breakT <= 0) {
      breakT = WAVE_BREAK_S; if (!live()) cash += 50 + wave * 10;
      flash(`Wave ${wave} cleared! Next wave in ${WAVE_BREAK_S} s: shop at the supply truck (E) and loot`); play("ok");
      banner(`Wave ${wave} cleared!`, `${kills} kill${kills === 1 ? "" : "s"} so far${live() ? "" : ` · +$${50 + wave * 10}`} · shop and loot before the next wave`, "clear");
    }
    if (breakT > 0) { breakT -= dt; if (breakT <= 0) { breakT = 0; startWave(); } }
    drawWaveHud();
    drawBreak();
  }
  // (the zombies whose kill was credited to me: a kill the host repeats, or its snapshot lists, is never paid twice)
  const paidIds = new Set<number>();
  function killed(z: Zed): void {
    if (!waves || z.paid || paidIds.has(z.id)) return;
    z.paid = true; paidIds.add(z.id); kills++; waveLeft = Math.max(0, waveLeft - 1);
    if (live()) {
      void srv!.kill!(raidId, Math.max(1, wave)).then((r) => {
        cash = r.cash; floats.push({ x: z.x, y: z.y, text: `+$${r.pay}`, col: "#7fe39a", t: performance.now() / 1000 });
        if (r.xp) { gainXp(r); floats.push({ x: z.x + 0.35, y: z.y - 0.35, text: `+${r.xp} XP`, col: "#9fe7e0", t: performance.now() / 1000 + 0.12 }); }
        if (r.levelUp) banner("Level up!", `Level ${r.level}${r.levelTitle ? `: ${r.levelTitle}` : ""}${r.unlocked?.length ? ` · ${r.unlocked.length} new unlock${r.unlocked.length === 1 ? "" : "s"}` : ""}`, "clear");
      }).catch(() => undefined);
      return;
    }
    const pay = KILL_CASH(wave); cash += pay;
    floats.push({ x: z.x, y: z.y, text: `+$${pay}`, col: "#7fe39a", t: performance.now() / 1000 + 0.15 });
  }
  function hitBuild(bd: Build, dmg: number): void {
    bd.hp = Math.max(0, bd.hp - dmg); bd.hitT = performance.now() / 1000; play("click");
    if (bd.hp <= 0) { builds.splice(builds.indexOf(bd), 1); flash(`A ${bd.kind === "metal" ? "metal" : "wooden"} barricade broke!`); }
  }
  // the supply truck: within reach, E opens the shop (it works mid-wave too: at your own risk)
  const kiosk = objs.find((o) => o.kind === "kiosk");
  const nearKiosk = (): boolean => !!kiosk && rectDist(kiosk, me.x, me.y) < 1.1;
  const nearRepair = (): Build | null => builds.find((bd) => bd.kind !== "spikes" && bd.hp < bd.max && rectDist(bd, me.x, me.y) < 0.9) ?? null;
  function drawShop(): void {
    const el = $("xr-shop");
    if (live()) {
      const btn = (g: ShopGood): string => `<button type="button" class="xr-good" data-rbuy="${g.code}" ${cash < g.price ? "disabled" : ""}><span>${g.code === "pistol" ? stockImage("pistol","🔫") : srv!.icon(g.icon)}</span><b>${g.label}${g.qty > 1 ? ` × ${g.qty}` : ""}</b><small>$${g.price}</small><em>into your pockets</em></button>`;
      el.innerHTML = `<div class="xr-shopbox"><header><b>Supply truck</b><span class="xr-cash">$${cash}</span><button type="button" class="xr-lx" data-sclose aria-label="Close">×</button></header>
        <p class="xr-note">Real things for your real cash; what you buy goes in your inventory. Hold a weapon in your hands slot to fight with it (the pistol shoots).</p>
        <div class="xr-goods">${shopGoods.map(btn).join("")}</div>
        <h5>Build your base <small>paid in cash; click where it goes (${K("rotate")} turns it, Esc cancels)</small></h5><div class="xr-goods">${GOODS.filter((g) => g.kind === "build").map((g) => `<button type="button" class="xr-good" data-buyg="${g.id}" ${cash < (buildPrice[g.id] ?? g.price) ? "disabled" : ""}><span>${stockImage(g.id,g.icon)}</span><b>${g.label}</b><small>$${buildPrice[g.id] ?? g.price}</small><em>${g.about}</em></button>`).join("")}</div></div>`;
      el.hidden = false;
      return;
    }
    const wbtn = (w: Weapon): string => owned.has(w.id) ? `<button type="button" class="xr-good${weapon.id === w.id ? " on" : ""}" data-equip="${w.id}"><span>${stockImage(w.id,w.icon)}</span><b>${w.label}</b><small>${weapon.id === w.id ? "In hand" : "Owned: tap to hold"}</small><em>${w.damage} dmg</em></button>`
      : `<button type="button" class="xr-good" data-buyw="${w.id}" ${cash < w.price ? "disabled" : ""}><span>${stockImage(w.id,w.icon)}</span><b>${w.label}</b><small>$${w.price}</small><em>${w.damage} dmg · reach ${w.reach}</em></button>`;
    const gbtn = (g: Good): string => `<button type="button" class="xr-good" data-buyg="${g.id}" ${cash < g.price ? "disabled" : ""}><span>${stockImage(g.id,g.icon)}</span><b>${g.label}</b><small>$${g.price}</small><em>${g.about}${g.kind === "item" ? ` · have ${kit[g.id] ?? 0}` : ""}</em></button>`;
    el.innerHTML = `<div class="xr-shopbox"><header><b>Supply truck</b><span class="xr-cash">$${cash}</span><button type="button" class="xr-lx" data-sclose aria-label="Close">×</button></header>
      <h5>Weapons</h5><div class="xr-goods">${WEAPONS.slice(1).map(wbtn).join("")}</div>
      <h5>Firearms</h5><div class="xr-goods">${hasGun
        ? `<button type="button" class="xr-good${gunOut ? " on" : ""}" data-gun><span>${stockImage("pistol","🔫")}</span><b>Pistol</b><small>${gunOut ? "In hand" : "Owned: tap to hold"}</small><em>${mag}/${GUN.mag} loaded · ${ammo} spare · ${K("swap")} to switch</em></button>
           <button type="button" class="xr-good" data-ammo ${cash < GUN.ammoPrice ? "disabled" : ""}><span>${stockImage("ammo","📦")}</span><b>Ammo × ${GUN.ammoBox}</b><small>$${GUN.ammoPrice}</small><em>${ammo} spare</em></button>`
        : `<button type="button" class="xr-good" data-buygun ${cash < GUN.price ? "disabled" : ""}><span>${stockImage("pistol","🔫")}</span><b>Pistol</b><small>$${GUN.price}</small><em>${GUN.damage} dmg · ${GUN.mag} rounds · range ${GUN.range}</em></button>`}</div>
      <h5>Items</h5><div class="xr-goods">${GOODS.filter((g) => g.kind === "item").map(gbtn).join("")}</div>
      <h5>Build your base <small>buy one, then click where it goes (${K("rotate")} turns it, Esc cancels)</small></h5><div class="xr-goods">${GOODS.filter((g) => g.kind === "build").map(gbtn).join("")}</div></div>`;
    el.hidden = false;
  }
  const shopOpen = (): boolean => !$("xr-shop").hidden;
  function closeShop(): void { $("xr-shop").hidden = true; }
  $("xr-shop").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-sclose]")) { closeShop(); return; }
    const eq = t.closest<HTMLElement>("[data-equip]")?.dataset.equip, bw = t.closest<HTMLElement>("[data-buyw]")?.dataset.buyw, bg = t.closest<HTMLElement>("[data-buyg]")?.dataset.buyg;
    const rb = t.closest<HTMLElement>("[data-rbuy]")?.dataset.rbuy;
    if (rb && live()) { void srv!.buy!(raidId, rb).then((r) => { cash = r.cash; flash(r.line); play("coin"); syncHeld(); drawShop(); }).catch((e2: unknown) => { flash(e2 instanceof Error ? e2.message : String(e2)); play("no"); }); return; }
    if (bg && live()) { const g = GOODS.find((x) => x.id === bg)!; if (cash < (buildPrice[g.id] ?? g.price)) return; placing = { good: { ...g, price: buildPrice[g.id] ?? g.price }, rot: false }; closeShop(); flash(`Click where the ${g.label.toLowerCase()} goes (${K("rotate")} turns it, Esc cancels)`); return; }
    if (t.closest("[data-buygun]") && !hasGun && cash >= GUN.price) { cash -= GUN.price; hasGun = true; gunOut = true; mag = GUN.mag; ammo = GUN.ammoBox; play("coin"); }
    else if (t.closest("[data-gun]")) { gunOut = !gunOut; play("click"); }
    else if (t.closest("[data-ammo]") && cash >= GUN.ammoPrice) { cash -= GUN.ammoPrice; ammo += GUN.ammoBox; play("coin"); }
    else if (eq) { weapon = WEAPONS.find((w) => w.id === eq)!; gunOut = false; play("click"); }
    else if (bw) { const w = WEAPONS.find((x) => x.id === bw)!; if (cash >= w.price) { cash -= w.price; owned.add(w.id); weapon = w; gunOut = false; play("coin"); } }
    else if (bg) {
      const g = GOODS.find((x) => x.id === bg)!;
      if (cash < g.price) return;
      if (g.kind === "item") { cash -= g.price; kit[g.id] = (kit[g.id] ?? 0) + 1; play("coin"); }
      else { placing = { good: g, rot: false }; closeShop(); flash(`Click where the ${g.label.toLowerCase()} goes (${K("rotate")} turns it, Esc cancels)`); return; }
    }
    drawShop();
  });
  function useItem(id: string): void {
    if (jump >= 0 || dive || ground || !waves || (kit[id] ?? 0) <= 0 || hp <= 0 || over) return;
    if ((id === "bandage" || id === "medkit") && hp >= ME_HP) { flash("You are at full health"); return; }
    kit[id]!--;
    act(id === "drink" ? useClip("energy_drink", "drink") : "bandage", id === "drink" ? 8 : 7);
    if (id === "bandage") hp = Math.min(ME_HP, hp + 30);
    else if (id === "medkit") hp = ME_HP;
    else boostUntil = performance.now() / 1000 + 20;
    floats.push({ x: me.x, y: me.y, text: id === "drink" ? "Fast!" : `+${id === "medkit" ? "full" : 30}`, col: "#7fe39a", t: performance.now() / 1000 });
    play("coin"); hpShown = -1;
  }
  // where the mouse is on the ground (for placing what you build)
  function groundAtScreen(sx: number, sy: number): [number, number] {
    const ox = W / 2 - (me.x - me.y) * TW / 2, oy = H * 0.56 - (me.x + me.y) * TW / 4;
    const a = (sx - ox) / (TW / 2), b = (sy - oy) / (TW / 4);
    return [(a + b) / 2, (b - a) / 2];
  }
  function placeBox(): Build | null {
    if (!placing || !mouseW) return null;
    const g = placing.good, w = placing.rot ? g.d! : g.w!, d = placing.rot ? g.w! : g.d!;
    const x = Math.round((mouseW[0] - w / 2) * 4) / 4, y = Math.round((mouseW[1] - d / 2) * 4) / 4;
    return { id: 0, kind: g.id as Build["kind"], x, y, w, d, hp: g.hp!, max: g.hp!, solid: g.id !== "spikes", hitT: -9 };
  }
  function placeOk(b: Build): boolean {
    if (b.x < 0.5 || b.y < 0.5 || b.x + b.w > N - 0.5 || b.y + b.d > N - 0.5) return false;
    if (Math.hypot(b.x + b.w / 2 - me.x, b.y + b.d / 2 - me.y) > 6) return false;
    const over2 = (o: { x: number; y: number; w: number; d: number }): boolean => o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.d && o.y + o.d > b.y;
    if (solids.some(over2) || builds.some(over2)) return false;
    if (b.solid && (rectDist(b, me.x, me.y) < R || zs.some((z) => z.state !== "dead" && rectDist(b, z.x, z.y) < ZZ.r))) return false;
    return true;
  }
  function place(): void {
    const b = placeBox();
    if (!b || !placing) return;
    if (!placeOk(b)) { play("no"); flash("Can't build there: clear ground, near you"); return; }
    if (cash < placing.good.price) { placing = null; return; }
    if (live()) {
      const kind = placing.good.id; b.id = newBuildId(); builds.push(b); room?.sendReliable("bd", { b });
      void srv!.build!(raidId, kind).then((r) => { cash = r.cash; play("coin"); }).catch((e2: unknown) => { builds.splice(builds.indexOf(b), 1); flash(e2 instanceof Error ? e2.message : String(e2)); play("no"); });
      if (cash - placing.good.price < placing.good.price) placing = null;
      return;
    }
    cash -= placing.good.price; b.id = newBuildId(); builds.push(b); room?.sendReliable("bd", { b }); play("coin");
    if (cash < placing.good.price) placing = null;   // (keep placing while you can pay)
  }
  // ---- zombie mode's hotbar (bottom middle): your health, your weapons and items, tap or 1-5; and the inventory (I)
  let zbarHtml = "";
  function drawZbar(): void {
    if (srv) { $("xr-zbar").hidden = true; return; }
    const reloading = performance.now() / 1000 < reloadUntil;
    const slot = (key: string, icon: string, label: string, n: string, on: boolean, act2: string, dis = false): string =>
      `<button type="button" class="xr-zslot${on ? " on" : ""}" data-zuse="${act2}" ${dis ? "disabled" : ""} title="${label}"><u>${key}</u><span>${stockImage(act2 === "melee" ? weapon.id : act2,icon,26)}</span><b>${n}</b></button>`;
    const html = `<div class="xr-zhp"><i style="width:${hp / ME_HP * 100}%"></i><span>❤ ${Math.max(0, Math.round(hp))}</span></div><div class="xr-zslots">`
      + slot("1", "🩹", "Bandage: +30 health", String(kit.bandage ?? 0), false, "bandage", !(kit.bandage ?? 0))
      + slot("2", "🧰", "Medkit: full health", String(kit.medkit ?? 0), false, "medkit", !(kit.medkit ?? 0))
      + slot("3", "🥤", "Energy drink: faster for 20 s", String(kit.drink ?? 0), false, "drink", !(kit.drink ?? 0))
      + slot("4", weapon.icon, weapon.label, "", !gunOut, "melee")
      + slot("5", "🔫", hasGun ? "Pistol" : "Pistol (buy at the supply truck)", hasGun ? `${mag}/${ammo}${reloading ? "…" : ""}` : "", gunOut, "gun", !hasGun)
      + `</div>`;
    if (html !== zbarHtml) { zbarHtml = html; $("xr-zbar").innerHTML = html; }
  }
  $("xr-zbar").addEventListener("click", (e) => {
    const u = (e.target as HTMLElement).closest<HTMLElement>("[data-zuse]")?.dataset.zuse;
    if (!u || jump >= 0) return;
    if (u === "melee") gunOut = false; else if (u === "gun") { if (hasGun) gunOut = true; } else useItem(u);
    play("click");
  });
  function drawZinv(): void {
    const el = $("xr-zinv"), pct = (n: number): string => `${Math.max(0, 100 - Math.round(n))}%`;
    el.innerHTML = `<div class="xr-shopbox"><header><b>Inventory</b><span class="xr-cash">$${cash}</span><button type="button" class="xr-lx" data-zclose aria-label="Close">×</button></header>
      <h5>Health</h5><div class="xr-zhp big"><i style="width:${hp / ME_HP * 100}%"></i><span>❤ ${Math.max(0, Math.round(hp))} / ${ME_HP}</span></div>
      <h5>Weapons <small>tap to hold</small></h5><div class="xr-goods">${WEAPONS.filter((w) => owned.has(w.id)).map((w) => `<button type="button" class="xr-good${!gunOut && weapon.id === w.id ? " on" : ""}" data-zequip="${w.id}"><span>${stockImage(w.id,w.icon)}</span><b>${w.label}</b><small>${!gunOut && weapon.id === w.id ? "In hand" : ""}</small><em>${w.damage} damage · reach ${w.reach}</em></button>`).join("")}
        ${hasGun ? `<button type="button" class="xr-good${gunOut ? " on" : ""}" data-zequip="gun"><span>${stockImage("pistol","🔫")}</span><b>Pistol</b><small>${gunOut ? "In hand" : ""}</small><em>${mag}/${GUN.mag} loaded · ${ammo} spare</em></button>` : ""}</div>
      <h5>Items <small>tap to use</small></h5><div class="xr-goods">${GOODS.filter((g) => g.kind === "item").map((g) => `<button type="button" class="xr-good" data-zitem="${g.id}" ${(kit[g.id] ?? 0) ? "" : "disabled"}><span>${stockImage(g.id,g.icon)}</span><b>${g.label} × ${kit[g.id] ?? 0}</b><em>${g.about}</em></button>`).join("")}</div>
      <h5>Clothes</h5><p class="xr-note">Shirt ${pct(runWear.shirt)} · Trousers ${pct(runWear.pants)} · Shoes ${pct(runWear.shoes)} · they get dirtier and tear as the waves hit you</p>
      <p class="xr-note">Kills ${kills} · wave ${wave} · best wave ${best()}</p></div>`;
    el.hidden = false;
  }
  $("xr-zinv").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("[data-zclose]")) { $("xr-zinv").hidden = true; return; }
    const q = t.closest<HTMLElement>("[data-zequip]")?.dataset.zequip, it = t.closest<HTMLElement>("[data-zitem]")?.dataset.zitem;
    if (jump >= 0 && (q || it)) return;   // (nothing changes hands in the air)
    if (q === "gun") gunOut = true; else if (q) { weapon = WEAPONS.find((w) => w.id === q)!; gunOut = false; }
    if (it) useItem(it);
    if (q || it) { play("click"); drawZinv(); }
  });
  let waveHtml = "";
  function drawWaveHud(): void {
    drawZbar();
    const alive = zs.filter((z) => z.state !== "dead").length;
    const html = `<b>${wave ? `Wave ${wave}` : "Get ready"}</b><span>${breakT > 0 ? `Next wave in ${Math.ceil(breakT)} s` : `${waveLeft} zombie${waveLeft === 1 ? "" : "s"} left`}</span>`
      + `<span class="xr-cash">$${cash}</span><small>${live() ? `<u>${useSecond ? "2nd" : "1st"}</u> ` : ""}${gunOut ? `🔫 Pistol ${mag}/${GUN.mag} · ${ammo} spare${performance.now() / 1000 < reloadUntil ? " · reloading" : ""}` : `${weapon.icon} ${weapon.label}`}${srv ? "" : ` · 🩹${kit.bandage} 🧰${kit.medkit} 🥤${kit.drink}`} · kills ${kills}${live() ? ` · <i>${K("swap")}: ${heldNames[useSecond ? 0 : 1]}</i>` : ""}</small>`;
    const aux = $("xr-kick"), reloadKey = lowGunReady();
    const auxLabel = reloadKey ? "Reload" : gunOut ? "Pistol bash" : "Kick";
    if (aux.getAttribute("aria-label") !== auxLabel) {
      aux.setAttribute("aria-label", auxLabel);
      aux.title = auxLabel;
      aux.innerHTML = ico(reloadKey ? "reload" : gunOut ? "bash" : "kick"); aux.dataset["l"] = reloadKey ? "Reload" : gunOut ? "Bash" : "Kick";
    }
    if (html !== waveHtml) {
      waveHtml = html; $("xr-wave").innerHTML = html;
      $("xr-fist").innerHTML = ico(gunOut ? "gun" : weapon.id === "fists" ? "fist" : "melee") + `<em class="xr-ammo">${gunOut ? `${mag}<i>/${ammo}</i>` : ""}</em>`;
      ($("xr-swap") as HTMLElement).hidden = !(live() ? (srv!.holding?.() || srv!.second?.()) : hasGun);
    }
  }
  function drawBuild(bd: Build, now: number): void {
    const hit = now / 1000 - bd.hitT < 0.15;
    {
      const f0 = bd.hp / bd.max, id = `city.${bd.kind === "spikes" ? "spike_strip" : bd.kind === "metal" ? "metal_barricade" : "wood_barricade"}_${f0 > 0.5 || bd.kind === "spikes" ? "whole" : "damaged"}`;
      if (drawObject(ctx, id, bd.x + bd.w / 2, bd.y + bd.d / 2, { TW, TH: TW / 2, ZH: TW * 0.56 }, { flip: bd.d > bd.w, ...(hit ? { alpha: 0.6 } : {}) })) {
        if (f0 < 1 && bd.kind !== "spikes") { const [hx, hy] = P(bd.x + bd.w / 2, bd.y + bd.d / 2, 1.5), w = TW * 0.6; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(hx - w / 2, hy, w, 4); ctx.fillStyle = f0 > 0.5 ? "#7fe39a" : f0 > 0.25 ? "#ffd27a" : "#e0584c"; ctx.fillRect(hx - w / 2, hy, w * f0, 4); }
        return;
      }
    }
    if (bd.kind === "spikes") {
      ft(ctx, bd.x, bd.y, bd.x + bd.w, bd.y + bd.d, 0.01, "#3a3d42");
      for (let i = 0; i < 6; i++) for (let j = 0; j < 3; j++) { const sx = bd.x + 0.12 + i * (bd.w - 0.24) / 5, sy = bd.y + 0.15 + j * (bd.d - 0.3) / 2; line(ctx, [P(sx - 0.05, sy, 0.02), P(sx, sy, 0.25), P(sx + 0.05, sy, 0.02)], "#c9ccd0", 1.5); }
      return;
    }
    const metal = bd.kind === "metal", f = bd.hp / bd.max;
    if (metal) {
      box(ctx, { x: bd.x, y: bd.y, w: bd.w, d: bd.d, h: 1.1, top: hit ? "#ffffff" : "#7c8288", side: "#6a7076", front: "#5a6066" } as Thing);
      for (let k = 1; k < 4; k++) { const u = k / 4; if (bd.w > bd.d) fy(ctx, bd.y + bd.d + 0.002, bd.x + bd.w * u - 0.02, bd.x + bd.w * u + 0.02, 0.05, 1.05, "#4a4e54"); else fx(ctx, bd.x + bd.w + 0.002, bd.y + bd.d * u - 0.02, bd.y + bd.d * u + 0.02, 0.05, 1.05, "#4a4e54"); }
    } else {
      // planks across two posts, with nails
      const along = bd.w > bd.d;
      for (const t of [0.12, 0.88]) { const px = along ? bd.x + bd.w * t - 0.06 : bd.x, py = along ? bd.y : bd.y + bd.d * t - 0.06; box(ctx, { x: px, y: py, w: along ? 0.12 : bd.w, d: along ? bd.d : 0.12, h: 1.1, top: "#5a3e24" } as Thing); }
      for (let k = 0; k < 3; k++) { const z = 0.2 + k * 0.32; if (f < 0.34 && k === 2) continue; box(ctx, { x: along ? bd.x : bd.x + 0.05, y: along ? bd.y + 0.05 : bd.y, w: along ? bd.w : bd.w - 0.1, d: along ? bd.d - 0.1 : bd.d, h: 0.22, z, top: hit ? "#ffffff" : k % 2 ? "#a07a4a" : "#b98a52" } as Thing); }
    }
    if (f < 1) { const [hx, hy] = P(bd.x + bd.w / 2, bd.y + bd.d / 2, 1.5), w = TW * 0.6; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(hx - w / 2, hy, w, 4); ctx.fillStyle = f > 0.5 ? "#7fe39a" : f > 0.25 ? "#ffd27a" : "#e0584c"; ctx.fillRect(hx - w / 2, hy, w * f, 4); }
  }
  // ---- the round banners and the break's countdown (owner: "show the user when round is over", "show the timer")
  let bannerTimer = 0;
  function banner(title: string, sub: string, kind: "start" | "clear"): void {
    const el = $("xr-banner");
    el.className = `xr-banner ${kind}`; el.innerHTML = `<b>${title}</b><span>${sub}</span>`; el.hidden = false;
    clearTimeout(bannerTimer); bannerTimer = window.setTimeout(() => { el.hidden = true; }, kind === "clear" ? 3800 : 2400);
  }
  let breakHtml = "";
  function drawBreak(): void {
    const el = $("xr-break");
    const on = waves && !sandbox && breakT > 0 && !over;
    const html = on ? `<small>${wave ? `Next: wave ${wave + 1}` : "Wave 1"}</small><b>${Math.floor(breakT / 60)}:${String(Math.ceil(breakT % 60) === 60 ? 0 : Math.ceil(breakT % 60)).padStart(2, "0")}</b><span>Shop at the supply truck, loot, build</span><button type="button" data-ready>Ready <kbd>N</kbd></button>` : "";
    if (html !== breakHtml) { breakHtml = html; el.innerHTML = html; el.hidden = !on; el.classList.toggle("low", breakT > 0 && breakT <= 5); }
  }
  $("xr-wave").addEventListener("click", (e) => {
    if (!(e.target as HTMLElement).closest("[data-copylink]")) return;
    const url = location.href;
    void navigator.clipboard?.writeText(url).then(() => flash("Invite link copied: send it to a friend"), () => flash(url));
  });
  $("xr-break").addEventListener("click", (e) => { if ((e.target as HTMLElement).closest("[data-ready]") && breakT > 0) { if (guest()) room!.sendReliable("cmd", { t: "ready" }, hostId()); else breakT = 0.01; play("click"); } });
  function gameOver(): void {
    over = true; closeShop(); placing = null;
    const b = best(), isBest = wave > b;
    try { if (isBest) localStorage.setItem(BEST_KEY, String(wave)); } catch { /* not kept */ }
    play("no");
    $("xr-over").innerHTML = `<div class="xr-overbox lost"><h2>Overrun</h2><p>You held out to <b>wave ${wave}</b> with ${kills} kill${kills === 1 ? "" : "s"}.</p>
      <p>${isBest ? "A new best!" : `Your best: wave ${Math.max(b, wave)}.`}</p>
      <div class="xr-btns"><button type="button" class="xr-gold" data-x="again">Play again</button>${hooks.onLobby ? `<button type="button" class="xr-ghost" data-x="lobby">Change map or mode</button>` : ""}<button type="button" class="xr-ghost" data-x="leave">Leave</button></div></div>`;
    $("xr-over").hidden = false;
  }

  // ---- punching: towards where you clicked (or the way you face), a short arc in front; it lands a beat later
  // ---- multiplayer (owner, 2026-12-16: "improve the multiplayer", "all of them"): the others in this room (room.ts)
  // Each player sends where they are and what they do; the room's host (the lowest id here) keeps the zombies, the
  // waves and the barricades' health and sends them out five times a second; the others draw them and send the host
  // their blows. A kill is credited to whoever landed the last blow, who claims its pay from the server themselves.
  // In extraction, other players are fair game (PvP) unless they are in your party; in zombie mode everyone is on
  // the same side.
  interface Peer {
    id: string; name: string; body: number; party: number; x: number; y: number; tx: number; ty: number; row: number;
    walking: boolean; sprinting: boolean; walked: number; gun: boolean; held?: string; hp: number; dead: boolean; seen: number;
    act: { clip: string; t0: number; fps: number; frames: number; row: number } | null; hurtT: number; deadT: number; mineT?: number; down?: boolean; ko?: number; downs?: number;
    jump?: { serial: number; at: number; travel: number; gait: number } | undefined;   // (their jump: began at, by my clock)
    crouch?: number; diveT0?: number | undefined; gait?: Gait;   // (crouched 0-1; when their dive began, by my clock)
    ip: Track;   // (where they were, from their snapshots: drawn a little in the past, net.ts)
    hs?: number | undefined;   // (they are the co-op host, for this many seconds: hostId)
    diveHold?: boolean; prone?: { stage: "lowdown" | "prone" | "getup"; t0: number; entry: number } | undefined;   // (staying down after the dive; lying down, by my clock)
  }
  const GROUND_STAGES = ["lowdown", "prone", "getup"] as const;
  const groundS = (stage: "lowdown" | "prone" | "getup"): number => stage === "lowdown" ? .52 : stage === "getup" ? .56 : 2;   // (how long each stage takes; prone: one breath)
  const peers = new Map<string, Peer>();
  const myId = room?.me.id ?? "me", myParty = hooks.party ?? 0, myBody = (hooks.look as { body?: number }).body ?? 0;
  const PEER_GONE_S = 6;
  // (while my own connection is coming back, nobody is heard: they are kept longer, the room says when they left)
  const fresh = (pr: Peer): boolean => performance.now() / 1000 - pr.seen < (room && room.state !== "live" && room.members.has(pr.id) ? PEER_GONE_S + 12 : PEER_GONE_S);
  const friendly = (pr: Peer): boolean => waves || (!duel && myParty > 0 && pr.party === myParty);
  const foes = (): Peer[] => (waves ? [] : [...peers.values()].filter((pr) => !pr.dead && fresh(pr) && !friendly(pr)));
  // The co-op host (it runs the zombies, the wave, the damage; the others follow its word). Sticky: whoever is host
  // stays host while they are here and up, so a player who joins late never takes over a world they do not have: whoever
  // has run the world for 5 s or more (alone or not) beats a newcomer; among equals the lowest id wins (two players
  // starting together agree within a message or two, and the one who gives way stops claiming).
  // With no claim (the host left or went down), the lowest stable id among the players who are up. Older clients do
  // not claim (no "hs"): they are ranked by id, as before.
  let hostTenure = 0;
  function hostId(): string {
    const cands: Array<{ id: string; claim: number }> = [];
    if (!(over || hp <= 0)) cands.push({ id: myId, claim: hostTenure });
    // (a player on an older protocol is a guest only, until they have updated: netupdate.ts)
    for (const pr of peers.values()) if (!pr.dead && fresh(pr) && !room?.stale(pr.id)) cands.push({ id: pr.id, claim: pr.hs ?? 0 });
    if (!cands.length) return myId;
    const tier = (c: { claim: number }): number => c.claim >= 5 ? 2 : 1;
    const top = Math.max(...cands.map(tier));
    let h = "";
    for (const c of cands) if (tier(c) === top && (!h || c.id < h)) h = c.id;
    return h;
  }
  const guest = (): boolean => !!room && room.state !== "closed" && peers.size > 0 && hostId() !== myId;
  const newBuildId = (): number => 1 + Math.floor(Math.random() * 1e9);
  // the nearest player a zombie can go for (you, or another here who is up)
  function targetOf(z: Zed): { x: number; y: number; id: string; alive: boolean } {
    let best = { x: me.x, y: me.y, id: myId, alive: hp > 0 && !over }, bd = best.alive ? Math.hypot(me.x - z.x, me.y - z.y) : Infinity;
    for (const pr of peers.values()) {
      if (pr.dead || pr.down || !fresh(pr)) continue;
      const d = Math.hypot(pr.x - z.x, pr.y - z.y);
      if (d < bd) { bd = d; best = { x: pr.x, y: pr.y, id: pr.id, alive: true }; }
    }
    return best;
  }
  function strikeAt(t: { id: string }, nx: number, ny: number, dmg = ZZ.damage): void {
    if (t.id === myId) { hurtMe(nx, ny, dmg); return; }
    const pr = peers.get(t.id); if (pr) pr.hurtT = performance.now() / 1000;
    room?.sendReliable("hurt", { to: t.id, nx: +nx.toFixed(3), ny: +ny.toFixed(3), dmg }, t.id);
  }
  // another player hit by you (extraction): they take it on their side
  function hurtPeer(pr: Peer, dmg: number, nx: number, ny: number, shove: number): void {
    const t = performance.now() / 1000;
    pr.hurtT = t; pr.mineT = t; floats.push({ x: pr.x, y: pr.y, text: `-${dmg}`, col: "#ff9f43", t });
    if (dmg > 0) markHit(pr.hp <= dmg ? "kill" : "hit");
    room?.sendReliable("pvp", { to: pr.id, dmg, nx: +(nx * shove / Math.max(0.01, ZZ.shove)).toFixed(3), ny: +(ny * shove / Math.max(0.01, ZZ.shove)).toFixed(3) }, pr.id);
  }
  function hitPlayers(gx: number, gy: number, reach: number, arc: number, dmg: number, shove: number): boolean {
    let any = false;
    for (const pr of foes()) {
      const dx = pr.x - me.x, dy = pr.y - me.y, d = Math.hypot(dx, dy);
      if (d > reach + R || d < 1e-4) continue;
      if (Math.acos(Math.max(-1, Math.min(1, (dx * gx + dy * gy) / d))) > arc / 2 + 0.25) continue;
      hurtPeer(pr, dmg, dx / d, dy / d, shove); any = true;
    }
    return any;
  }
  // what the others see of me
  const stateMsg = (): Record<string, unknown> => ({ ...(hostTenure > 0 ? { hs: Math.floor(hostTenure) } : {}), x: +me.x.toFixed(2), y: +me.y.toFixed(2), r: gunRow(me.row), w: me.walking ? 1 : 0, sp: me.sprinting ? 1 : 0,
    ...(jump >= 0 ? { jp: +jump.toFixed(3), ji: jumpId, jt: gaitState.travel, jg: +gaitState.cycles.toFixed(3),
      ...(!gunOut && weapon.id !== "fists" ? { held: weapon.id } : {}) } : {}),   // (the jump: older clients ignore these)
    g: gunOut ? 1 : 0, ...(low || crouch > 0 ? { c: +crouch.toFixed(1) } : {}), ...(dive ? { dv: +dive.t.toFixed(2), ...(holdLanding ? { dh: 1 } : {}) } : {}),
    ...(ground ? { pr: GROUND_STAGES.indexOf(ground.stage) + 1, ...(!gunOut && weapon.id !== "fists" ? { held:weapon.id } : {}), ...(ground.stage !== "prone" ? { pt: +ground.t.toFixed(2) } : {}), ...(ground.entry > 0 ? { pe: +ground.entry.toFixed(1) } : {}) } : {}), hp: Math.round(hp), d: (hp <= 0 && !downedUntil) || over ? 1 : 0, dn: downedUntil ? 1 : 0, ...(duel ? { k: knockouts, dw: downs } : {}), n: room?.me.name ?? hooks.name, b: myBody, p: myParty });
  function peerOf(id: string, p: Record<string, unknown>): Peer {
    let pr = peers.get(id);
    if (!pr) {
      const x = Number(p.x ?? me.x), y = Number(p.y ?? me.y);
      pr = { id, name: String(p.n ?? room?.members.get(id)?.name ?? "Player"), body: Number(p.b ?? 0), party: Number(p.p ?? 0), x, y, tx: x, ty: y, row: 0,
        walking: false, sprinting: false, walked: 0, gun: false, hp: ME_HP, dead: false, seen: performance.now() / 1000, act: null, hurtT: -9, deadT: 0, ip: new Track(0.12, 0.25, 4, 12) };
      pr.ip.reset(x, y, room ? room.remoteNow(id) : performance.now() / 1000);
      peers.set(id, pr);
      loadPeerSprites(pr.body);
      if (!pr.dead) flash(`${pr.name} is here${friendly(pr) ? "" : waves ? "" : myParty ? " (not in your party: watch out)" : " (watch out)"}`);
    }
    return pr;
  }
  // the others' pictures: the same two bodies as everyone (mine when they share my body)
  const peerSpr = new Map<number, Sprites | null>();
  // (with the split-body layers: the crouch, dive and prone poses are drawn from them, lowPose.ts)
  function loadPeerSprites(body: number): void {
    if (body === myBody || peerSpr.has(body)) return;
    peerSpr.set(body, null);
    void spritesFor({ ...(hooks.look as object), body } as unknown as KianLook).then(async (sp) => {
      await ensureClips(sp, [...layers, "run", "walkx", "walkpunch1", "walkpunch5", "walkkick1", "walkkick5", "runpunch1", "runpunch5", "runkick1", "runkick5", "pistolwalk", "pistolrun", "pistolhold", "pistolfire", "pistolbash", "batswing", "pipeswing", "shoved", "bandage", "drink", "eat"]).catch(() => undefined);
      peerSpr.set(body, sp);
      warmBaseJump(sp);
    }).catch(() => undefined);
  }
  // a newer build (version.json, or players here on a newer protocol): the page reloads itself when it is safe, never
  // mid-wave in zombie mode (between waves, or once the run is over) nor mid-raid (netupdate.ts)
  watchUpdates(room);
  setSafe(() => over || (waves ? wave === 0 || breakT > 0 : raidId === 0 && hp > 0 && !open));
  if (room) {
    // the connection to the live room (net.ts): signal bars, "Reconnecting…" while it is away
    netBadge(room, $("xr-mp").parentElement!, "margin-left:8px;font-style:normal");
    room.track({ body: myBody, party: myParty });
    room.onJoin(() => room.send("s", stateMsg()));
    // someone (re)joined and asks for everyone's state: mine, and the host's world in full
    room.onHello(() => { room.send("s", stateMsg()); zT = 1; fullT = 9; });
    room.onJoin(() => { zT = 1; fullT = 9; });
    room.onState((st) => { if (st === "live") { lastSent = ""; netT = 9; zT = 1; fullT = 9; } });
    room.onLeave((id) => { const pr = peers.get(id); if (pr) { peers.delete(id); flash(`${pr.name} left`); } });
    room.on("s", (p, from) => {
      const pr = peerOf(from, p), t = performance.now() / 1000;
      pr.seen = t; pr.tx = Number(p.x); pr.ty = Number(p.y); pr.ip.push(room.stamp(from, p), pr.tx, pr.ty);
      const hs = Number(p.hs); pr.hs = p.hs !== undefined && Number.isFinite(hs) && hs >= 0 ? hs : undefined; pr.row = Number(p.r) || 0; pr.walking = !!p.w; pr.sprinting = !!p.sp; pr.gun = !!p.g; pr.held = WEAPONS.find(w => w.id === p.held)?.id ?? "fists";
      pr.name = String(p.n ?? pr.name); pr.party = Number(p.p ?? 0);
      const hpNow = Number(p.hp ?? ME_HP); if (hpNow < pr.hp) pr.hurtT = t; pr.hp = hpNow;
      const down = !!p.dn; if (down && !pr.down) { pr.deadT = t; if (friendly(pr)) flash(`${pr.name} is down! Get to them and press E`); } pr.down = down;
      const dead = !!p.d; if (dead && !pr.dead) { pr.deadT = t; if (!waves && t - (pr.mineT ?? -9) < 3) { knockouts++; flash(`You knocked out ${pr.name}`); play("ok"); } } pr.dead = dead;
      pr.ko = Number(p.k ?? 0); pr.downs = Number(p.dw ?? 0);
      // their jump (absent from older clients: no jump)
      const jp = Number(p.jp), serial = Number(p.ji);
      if (jp >= 0 && jp < 1 && Number.isSafeInteger(serial) && !pr.down && !pr.dead && p.dv === undefined && !p.pr) {
        const travel = Number(p.jt) & 7, gait = Math.min(1, Math.max(0, Number(p.jg) || 0));
        if (pr.jump?.serial !== serial) pr.jump = { serial, at: t - jp * jumpDuration, gait, travel };
        else { pr.jump.gait = gait; pr.jump.travel = travel; }   // (the same jump: its clock is never reset by a late packet)
      } else pr.jump = undefined;
      pr.crouch = Number(p.c ?? 0);
      if (p.dv !== undefined) { if (pr.diveT0 === undefined) pr.diveT0 = t - Number(p.dv) * diveDuration; } else if (pr.diveT0 !== undefined && t - pr.diveT0 > diveDuration) pr.diveT0 = undefined;
      pr.diveHold = !!p.dh;
      // lying down (the Prone pack): 1 going down, 2 prone (crawling when they move), 3 getting up
      const stage = GROUND_STAGES[Number(p.pr ?? 0) - 1];
      if (!stage) pr.prone = undefined;
      else {
        if (pr.prone?.stage !== stage) pr.prone = { stage, t0: t - Number(p.pt ?? 0) * groundS(stage), entry: Number(p.pe ?? 0) };
        pr.diveT0 = undefined; pr.diveHold = false;
      }
      // (too far to glide, they went through a door: the track snaps, net.ts)
    }, { latest: true });
    room.on("a", (p, from) => {
      const pr = peers.get(from); if (!pr) return;
      pr.row = Number.isInteger(Number(p.r)) ? Number(p.r) & 7 : pr.row; pr.seen = performance.now() / 1000;
      const sp = pr.body === myBody ? spr : peerSpr.get(pr.body);
      if (sp && String(p.c).startsWith("use_") && !sp.clips?.[String(p.c)]) void ensureClips(sp, [String(p.c)]).catch(() => undefined);   // (an item clip: loaded when first seen)
      pr.act = { clip: String(p.c), t0: performance.now() / 1000 + Number(p.w ?? 0), fps: Number(p.f) || 12, frames: Number(p.n) || 9, row: pr.row };
    });
    room.on("shot", (p, from) => {
      const pr = peers.get(from); if (!pr) return;
      tracers.push({ x0: pr.x, y0: pr.y, row: Number(p.r) || 0, x1: Number(p.x), y1: Number(p.y), t: performance.now() / 1000, pid: from });
      play("shot");
    });
    room.on("revive", (p, from) => {
      if (p.to !== myId || !downedUntil || over) return;
      downedUntil = 0; hp = REVIVE_HP; hpShown = -1; deadT = 0; killedBy = "";
      flash(`${peers.get(from)?.name ?? "A teammate"} picked you up`); play("ok"); room!.send("s", stateMsg());
    });
    room.on("hurt", (p) => { if (p.to === myId) hurtMe(Number(p.nx) || 0, Number(p.ny) || 0, Math.min(40, Number(p.dmg) || ZZ.damage)); });
    room.on("pvp", (p, from) => {
      if (p.to !== myId || waves) return;
      const pr = peers.get(from);
      if (!pr || friendly(pr) || Math.hypot(pr.x - me.x, pr.y - me.y) > GUN.range + 2) return;   // (only from someone who could have)
      hurtMe(Number(p.nx) || 0, Number(p.ny) || 0, Math.min(90, Math.max(1, Number(p.dmg) || 1)), pr.name);
    });
    room.on("hit", (p, from) => {
      if (guest()) return;
      const z = zs.find((q) => q.id === Number(p.id)); if (!z || z.state === "dead") return;
      hitZed(z, Math.min(120, Math.max(0, Number(p.dmg) || 0)), Number(p.sh) || 0, Number(p.st) || 0.4, "#fff", Number(p.kt) || 0.2, [Number(p.ax), Number(p.ay)], from, Number(p.part)||0);
    });
    room.on("zh", (p, from) => {
      if (from !== hostId() || p.by !== myId) return;
      const z = zs.find(q => q.id === Number(p.id));
      if (z && !z.guard) confirmHead(z, p.alive === true);
    });
    room.on("kill", (p, from) => {
      if (from !== hostId() || p.by !== myId) return;
      const z = zs.find((q) => q.id === Number(p.id)) ?? ({ id: Number(p.id), x: me.x, y: me.y } as Zed);
      if (hitMark && hitMark.kind === "hit" && performance.now() / 1000 - hitMark.t < 0.4) markHit("kill");   // (the host's word: your hit killed it)
      killed(z);
    });
    room.on("bd", (p) => { const b = p.b as Build | undefined; if (b && typeof b.id === "number" && !builds.some((q) => q.id === b.id)) builds.push({ ...b, hitT: -9 }); });
    room.on("bhp", (p) => { const b = builds.find((q) => q.id === Number(p.id)); if (b) b.hp = Math.min(b.max, Number(p.hp) || 0); });
    room.on("cmd", (p) => {
      if (guest()) return;
      const t = String(p.t);
      if (t === "ready" && breakT > 0) breakT = 0.01;
      else if (sandbox && t === "one") spawnNear(1);
      else if (sandbox && t === "five") spawnNear(5);
      else if (sandbox && t === "wave") startWave();
    });
    // the host's world: zombies, the wave, the barricades
    room.on("z", (p, from) => {
      if (from !== hostId()) return;
      const t = performance.now() / 1000, seen = new Set<number>(), sent = room.stamp(from, p);
      for (const row of (p.z as number[][] | undefined) ?? []) {
        const [id, x100, y100, h, sc, r, mx] = row as [number, number, number, number, number, number, number];
        const X = x100 / 100, Y = y100 / 100, st = ZSTATE[sc] ?? "chase";
        let z = zs.find((q) => q.id === id);
        if (!z) { z = { id, x: X, y: Y, hp: h, max: mx, row: r, walked: 0, state: st, t: st === "dead" ? 1 : 0, cd: 0, dir: [0, 0], kb: { x: 0, y: 0, t: 0 }, hitT: -9, stuckT: 0, lx: X, ly: Y }; zs.push(z); }
        // The first eight fields keep their old layout for legacy readers.
        // Relative durations avoid depending on synchronized browser clocks.
        const mask = (row[7] ?? 0) & 31;
        const typeId = TYPES[row[8] ?? 0] ?? "walker", spec = PROFILE[typeId];
        const guard = row[8] === -1 || MAP === "place" || MAP === "district";
        const first = z.tx === undefined;
        z.guard = guard; z.typeId = typeId; z.strike = spec.attack;
        if (st === "windup") {
          const windup = guard ? ZZ.windup : spec.windup;
          z.t = row[9] === undefined ? (z.state === st ? z.t : windup) : Math.min(windup, Math.max(0, row[9] / 1000));
          z.charge = 1 - z.t / windup;
          if (row[12] !== undefined && row[13] !== undefined) z.dir = [row[12] / 100, row[13] / 100];
        } else if (st === "dead" && z.state !== st) z.t = 0;
        else if (st === "stunned") z.t = Math.max(0, (row[9] ?? 0) / 1000);
        if (row[11] !== undefined && row[11] >= 0) z.shoveT = t - row[11] / 1000;
        else if (row[11] === undefined && z.state === "windup" && st === "chase") z.shoveT = t;
        z.state = st;
        if (h < z.hp && st !== "dead") z.hitT = t;
        if (first || guard) z.missing = guard ? 0 : mask;
        else {
          z.missing = (z.missing ?? 0) & mask;
          for (const b of [1,2,4,8,16]) if (mask & b) detach(z, b, t);
        }
        if (!guard && (mask & 16) && st !== "dead") {
          z.headless = Math.min(HEADLESS_SECONDS, Math.max(0, (row[10] ?? 0) / 1000));
          const credit = (p.credits as Record<string, unknown> | undefined)?.[id];
          z.woundBy = typeof credit === "string" ? credit : from;
        } else { delete z.headless; delete z.woundBy; }
        z.hp = h; z.max = mx; z.row = r; z.tx = X; z.ty = Y;
        if (!z.ip) { z.ip = new Track(0.16, 0.3, 3, 8); z.ip.reset(z.x, z.y, sent - 0.25); }
        z.ip.push(sent, X, Y);
        zid = Math.max(zid, id);
        seen.add(id);
      }
      for (let i = zs.length - 1; i >= 0; i--) if (!seen.has(zs[i]!.id)) zs.splice(i, 1);
      if (waves) {
        const w = Number(p.w) || 0, b = Number(p.b) || 0;
        if (w > wave) {
          wave = w;
          toughen(wave);
          flash(`Wave ${wave}`); play("no"); banner(`Wave ${wave}`, `${Number(p.l) || 0} zombies are coming`, "start");
        }
        if (breakT <= 0 && b > 0 && wave > 0) { flash(`Wave ${wave} cleared! Shop and loot before the next one`); play("ok"); banner(`Wave ${wave} cleared!`, "shop and loot before the next wave", "clear"); }
        breakT = b; waveLeft = Number(p.l) || 0; spawnQ = Number(p.q) || 0;
      }
      // the kills the host credited to me: any whose word I missed are paid now (once: paidIds)
      const mine = (p.kc as Record<string, unknown> | undefined)?.[myId];
      if (Array.isArray(mine)) for (const id of mine) if (typeof id === "number" && !paidIds.has(id)) killed(zs.find((q) => q.id === id) ?? ({ id, x: me.x, y: me.y } as Zed));
      for (const b of (p.B as Build[] | undefined) ?? []) if (!builds.some((q) => q.id === b.id)) builds.push({ ...b, hitT: -9 });
      const bh = new Map(((p.bh as number[][] | undefined) ?? []).map(([id, h]) => [id!, h!]));
      for (let i = builds.length - 1; i >= 0; i--) {
        const b = builds[i]!, h = bh.get(b.id);
        if (h === undefined) { if (p.B) builds.splice(i, 1); continue; }
        if (h < b.hp) b.hitT = t;
        b.hp = h;
      }
    }, { latest: true });
  }
  const ZSTATE: Zed["state"][] = ["wander", "chase", "windup", "stunned", "dead"];
  // a guest's zombies: where the host last said, glided to; the wind-up and the fall play out here
  function followZeds(dt: number): void {
    const rn = room ? room.remoteNow(hostId()) : performance.now() / 1000;   // (the host's clock: its snapshots' times)
    for (const z of zs) {
      if (z.ip && !z.ip.empty) {
        const ox = z.x, oy = z.y, at = z.ip.at(rn);
        z.x = at.x; z.y = at.y;
        z.walked += Math.hypot(z.x - ox, z.y - oy);
      } else if (z.tx !== undefined && z.ty !== undefined) {
        const k = Math.min(1, dt * 9), ox = z.x, oy = z.y;
        z.x += (z.tx - z.x) * k; z.y += (z.ty - z.y) * k;
        z.walked += Math.hypot(z.x - ox, z.y - oy);
      }
      if (z.headless !== undefined) z.headless = Math.max(0, z.headless - dt);
      if (z.state === "windup") {
        z.t = Math.max(0, z.t - dt);
        z.charge = 1 - z.t / (z.guard ? ZZ.windup : PROFILE[z.typeId ?? "walker"].windup);
      }
      else if (z.state === "dead") z.t += dt;
    }
  }
  let netT = 0, zT = 0, fullT = 0, lastSent = "", mpShown = -1, lastHost = "";
  const credited = new Map<string, number[]>();   // (the host: the zombies whose kill it credited to each player)
  function netTick(dt: number): void {
    if (!room) return;
    const t = performance.now() / 1000;
    for (const pr of [...peers.values()]) {
      if (!fresh(pr)) { peers.delete(pr.id); continue; }
      const ox = pr.x, oy = pr.y, at = pr.ip.at(room.remoteNow(pr.id));
      pr.x = at.x; pr.y = at.y;
      pr.walked += Math.hypot(pr.x - ox, pr.y - oy);
      if (pr.act && t - pr.act.t0 > pr.act.frames / pr.act.fps) pr.act = null;
    }
    // the host changed (the old one left, or went down): a new host carries on from the zombies as last heard (their
    // places, health, the wave), sending the whole world at once; the others follow the new host's word
    const h = peers.size ? hostId() : myId;
    if (h !== lastHost) {
      if (h === myId && lastHost && lastHost !== myId) {
        for (const z of zs) { if (z.ip) { const at = z.ip.at(room.remoteNow(lastHost)); z.x = at.x; z.y = at.y; } delete z.tx; delete z.ty; delete z.ip; z.lx = z.x; z.ly = z.y; z.stuckT = 0; }
        zT = 1; fullT = 3;
        if (waves && peers.size) flash("You are the host now");
      } else if (h !== myId) for (const z of zs) delete z.ip;   // (a new host's clock: its own snapshots)
      lastHost = h;
      lastSent = ""; netT = 9;   // (the claim goes out at once)
    }
    hostTenure = h === myId ? hostTenure + dt : 0;
    // my state: often while it changes, now and then while it does not (alone in the room: only now and then)
    netT += dt;
    const moving = me.walking || !!strike || !!dive || !!ground;
    if (netT >= (room.alone ? 2.5 : jump >= 0 || dive || (ground && ground.stage !== "prone") ? 0.1 : moving ? 0.2 : 1.2)) {
      const m = stateMsg(), key = JSON.stringify(m);
      if (key !== lastSent || netT >= 1.2) { room.send("s", m); lastSent = key; netT = 0; }
    }
    // the host: the world, five times a second (the barricades in full now and then, for anyone who just came)
    if (!guest() && peers.size) {
      zT += dt; fullT += dt;
      if (zT >= 0.25) {
        zT = 0;
        // (the full world every 2.5 s, and at once for anyone who joins or comes back: it corrects whatever a guest
        // missed, the kills credited to each player included)
        const full = fullT >= 2.5; if (full) fullT = 0;
        room.send("z", {
          z: zs.map((z) => [
            z.id, Math.round(z.x * 100), Math.round(z.y * 100), Math.ceil(Math.max(0, z.hp)),
            ZSTATE.indexOf(z.state), z.row, z.max ?? ZZ.hp, z.missing ?? 0,
            z.guard ? -1 : TYPES.indexOf(z.typeId ?? "walker"),
            z.state === "windup" || z.state === "stunned" ? Math.round(z.t * 1000) : 0,
            Math.round((z.headless ?? 0) * 1000),
            z.shoveT !== undefined && t - z.shoveT < .9 ? Math.round((t - z.shoveT) * 1000) : -1,
            ...(z.state === "windup" ? [Math.round(z.dir[0] * 100), Math.round(z.dir[1] * 100)] : [])
          ]),
          credits: Object.fromEntries(zs.filter(z => z.woundBy).map(z => [z.id, z.woundBy])),
          ...(full && credited.size ? { kc: Object.fromEntries(credited) } : {}),
          w: wave, l: waveLeft, b: +breakT.toFixed(1), q: spawnQ, bh: builds.map((b) => [b.id, Math.round(b.hp)]),
          ...(full ? { B: builds.map((b) => ({ ...b, hitT: 0 })) } : {}),
        });
      }
    }
    const n = peers.size;
    if (n !== mpShown) { mpShown = n; const el = $("xr-mp"); el.hidden = n === 0; el.textContent = `👥 ${n + 1} here`; }
  }
  // another player, drawn like me (their clip, else walking, running, the pistol), with their name over them
  // Other players and zombies blend from one action or direction to the next (blend.ts, owner: "smoother animations for
  // all game modes"): each is drawn through its own blend, which fades the last frame when its state changes.
  const blends = new WeakMap<object, Blend>();
  function blended(who: object, x: number, y: number, state: string, draw: () => void): void {
    let b = blends.get(who);
    if (!b) { b = new Blend(); blends.set(who, b); }
    const [px, py] = P(x, y), keep = ctx;
    b.drawKnown(keep, px, py, TW * 0.56 * 1.95, state, (c) => { ctx = c; try { draw(); } finally { ctx = keep; } });
  }
  function peerState(pr: Peer, now: number): string {
    const t = now / 1000, a = pr.act && t >= pr.act.t0 && t - pr.act.t0 < pr.act.frames / pr.act.fps ? pr.act.clip : "";
    const what = pr.dead || pr.down ? "down" : peerJump(pr, t) >= 0 ? "jump" : pr.prone ? "prone" : pr.crouch ? "low" : a || (pr.walking ? (pr.sprinting ? "run" : "walk") : "idle");
    return `${what}${pr.gun ? "-gun" : ""}:${pr.row}`;
  }
  // how far through their jump another player is (0-1), or -1
  function peerJump(pr: Peer, t: number): number {
    const k = pr.jump ? (t - pr.jump.at) / jumpDuration : -1;
    return k >= 0 && k < 1 && !pr.dead && !pr.down ? k : -1;
  }
  function zedState(z: Zed, now: number): string {
    const t = now / 1000, moving = z.state === "chase" || (z.state === "wander" && (z.dir[0] || z.dir[1]) !== 0);
    const what = z.state === "dead" ? "dead" : z.state === "windup" || t - (z.shoveT ?? -9) < 0.4 ? "shove" : t - z.hitT < 0.5 ? "hurt" : moving ? "walk" : "idle";
    return `${what}:${z.row}`;
  }
  // A peer's look on the rig: the compact look in their presence (wl: their accepted outfit's art IDs and profile;
  // o alone from an older copy), else the basics for their body (never older art). Cached per peer while unchanged.
  const peerLooks = new Map<string, { key: string; look: WardrobeLook }>();
  function peerLook(pr: Peer): WardrobeLook | null {
    const w = wardrobe();
    if (!w) return null;
    const m = room?.members.get(pr.id) as { o?: unknown; wl?: Record<string, unknown> } | undefined;
    const wl = m?.wl && typeof m.wl === "object" ? m.wl : null;
    const raw = Array.isArray(wl?.o) ? wl!.o : Array.isArray(m?.o) ? m!.o : [];
    const ids = (raw as unknown[]).filter((x): x is string => typeof x === "string").slice(0, 5);
    const num = (v: unknown): number | undefined => (typeof v === "number" && Number.isInteger(v) ? v : undefined);
    const profile = { body: num(wl?.b) ?? pr.body, skin: num(wl?.s), head: num(wl?.h), hairColor: num(wl?.hc), cut: num(wl?.c), beard: num(wl?.bd), beardColor: num(wl?.bc) };
    const key = JSON.stringify([ids, profile]);
    const hit = peerLooks.get(pr.id);
    if (hit?.key === key) return hit.look;
    const clean: StyleProfile = {};
    for (const [k, v] of Object.entries(profile)) if (v !== undefined) (clean as Record<string, number>)[k] = v;
    const look = composeWardrobeLook(w, clean, ids);
    peerLooks.set(pr.id, { key, look });
    return look;
  }
  function drawPeer(pr: Peer, now: number): void {
    const [px, py] = P(pr.x, pr.y), t = now / 1000;
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    const h = TW * 0.56 * 1.95, top = py - h + TW * 0.03, sp = pr.body === myBody ? spr : peerSpr.get(pr.body) ?? null;
    const a = pr.act && sp && !sp.clips?.[pr.act.clip] && pr.act.clip.startsWith("use_") ? { ...pr.act, clip: ITEM_CLIPS[pr.act.clip.slice(4)]?.[1] ?? "eat" } : pr.act;   // (its generic until loaded)
    const pjump = peerJump(pr, t);
    const pdive0 = pr.diveT0 !== undefined ? Math.min(pr.diveHold ? landing : 9, (t - pr.diveT0) / diveDuration) : -1;
    // what they wear (their presence: the wardrobe pieces from their accepted inventory) dresses them as it dresses you
    const plook = peerLook(pr);
    if (plook) {
      const gun = pr.gun ? "pistol" : "", q = pr.prone, k = q ? Math.min(1, (t - q.t0) / groundS(q.stage)) : 0;
      const crawling = q?.stage === "prone" && pr.walking;
      const [key, ph]: [string, number] = pr.dead || pr.down ? ["death", (t - pr.deadT) / 1.1]
        : pr.jump && pjump >= 0 ? [gun + (pr.walking && pr.sprinting ? "runjump" : "jump"), pjump]
        : q ? [gun + (crawling ? "crawl" : q.stage), crawling ? (pr.walked / 1.1) % 1 : q.stage === "prone" ? (t / 2.2) % 1 : k]
        : pdive0 >= 0 && pdive0 <= 1 ? [gun + "dive", pdive0]
        : a && t >= a.t0 && hasMotion(a.clip) && t - a.t0 < a.frames / a.fps ? [a.clip, (t - a.t0) * a.fps / Math.max(1, a.frames - 1)]
        : pr.crouch ? [gun + (pr.walking ? "crouchwalk" : "crouchidle"), pr.walking ? (pr.walked / 1.1) % 1 : (t / 2.6) % 1]
        : pr.walking ? [gun + (pr.sprinting ? "run" : "walk"), (pr.walked / (pr.sprinting ? 3.36 : 1.28)) % 1]
        : pr.gun ? ["pistolhold", (t / 2) % 1] : ["idle", (t / 2.6) % 1];
      if (drawPerson(ctx, plook, key, key === a?.clip ? a.row : pr.row, ph, px, py, h, false, undefined, pr)) { nameTag(); return; }
    }
    if (pr.jump && pjump >= 0 && drawJump(ctx, sp, px, py, h, pjump, pr.row, pr.jump.travel, pr.jump.gait, pr.walking,
      Number(pr.sprinting), pr.gun ? "pistol" : pr.held ?? "fists")) {
      const air = Math.max(0, Math.min(1, (pjump * 24 - 5) / 14));
      nameTag(.96 * h * air * (1 - air));   // (the name rises with them)
      return;
    }
    const pdive = pr.diveT0 !== undefined ? Math.min(pr.diveHold ? landing : 9, (t - pr.diveT0) / diveDuration) : -1;
    if (sp && !pr.dead && !pr.down && pr.prone) {
      // prone or crawling: the same stock low-pose code as mine; the crawl's limbs run on the distance they glide
      const g = pr.gait ??= new Gait(); g.travel = pr.row;
      const q = pr.prone, k = Math.min(1, (t - q.t0) / groundS(q.stage));
      const crawling = q.stage === "prone" && pr.walking;
      const mode = crawling ? "crawl" : q.stage, phase = crawling ? (pr.walked / Math.SQRT2 * 454 / (.56 * 1.95) / 128) % 1 : q.stage === "prone" ? (t * .5) % 1 : k;
      if (drawProne(ctx, sp, { gait: g, facing: pr.row, moving: pr.walking, running: false, armed: pr.gun, held:pr.held ?? "fists", now: t, action: a?.clip, frame: a ? Math.max(0,(t-a.t0)*a.fps) : 0, jab: 9, jabRow: pr.row },
        px, top, h, mode, phase, q.entry)) { nameTag(); return; }
    }
    if (sp && !pr.dead && !pr.down && (pr.crouch || (pdive >= 0 && pdive <= 1))) {
      const g = pr.gait ??= new Gait(); g.travel = pr.row;
      if (drawLowPose(ctx, sp, { gait: g, facing: pr.row, moving: pr.walking, running: false, armed: pr.gun, now: t, action: undefined, frame: 0, jab: 9, jabRow: pr.row },
        px, top, h, pr.crouch ?? 0, pdive >= 0 && pdive <= 1 ? pdive : -1)) { nameTag(); return; }
    }
    if (pr.dead || pr.down || !sp) figure(sp, px, py, h, pr.row, pr.walking && !pr.dead && !pr.down, pr.walked, now, -1, pr.dead || pr.down ? t - pr.deadT : -1, t - pr.hurtT, false);
    else if (a && t >= a.t0 && sp.clips?.[a.clip] && drawClip(ctx, sp, a.clip, a.row, (t - a.t0) * a.fps, px, top, h)) { /* drawn */ }
    else if (pr.walking && pr.gun && sp.clips?.[pr.sprinting ? "pistolrun" : "pistolwalk"]) drawClip(ctx, sp, pr.sprinting ? "pistolrun" : "pistolwalk", pr.row, (pr.walked / (pr.sprinting ? 0.42 : 0.16)) % 8, px, top, h, true);
    else if (pr.walking && pr.sprinting && sp.clips?.run) drawClip(ctx, sp, "run", pr.row, (pr.walked / 0.42) % 8, px, top, h, true);
    else if (pr.walking && sp.clips?.walkx) drawClip(ctx, sp, "walkx", pr.row, (pr.walked / 0.16) % 8, px, top, h, true);
    else if (pr.gun && sp.clips?.pistolhold) drawClip(ctx, sp, "pistolhold", pr.row, (t * 6) % 8, px, top, h, true);
    else figure(sp, px, py, h, pr.row, false, pr.walked, now, -1, -1, t - pr.hurtT, false);
    nameTag();
    // the name: green for a friend, red for anyone who can hurt you; their health when it is down
    function nameTag(lift = 0): void {
    ctx.save(); ctx.translate(0, -lift);
    const fr = friendly(pr);
    ctx.font = `800 ${Math.max(10, TW * 0.15)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const label2 = pr.dead ? `${pr.name} (out)` : pr.down ? `${pr.name}: down, press E` : pr.name, w = ctx.measureText(label2).width + 10;
    ctx.fillStyle = "rgba(8,10,14,.75)"; ctx.beginPath(); ctx.roundRect(px - w / 2, top - 18, w, 15, 7); ctx.fill();
    ctx.fillStyle = pr.dead ? "#9a968d" : pr.down && fr ? "#ffd27a" : fr ? "#9fe0b4" : "#ff8a7e"; ctx.fillText(label2, px, top - 10.5);
    if (pr.down && reviving?.id === pr.id) { const f = Math.min(1, reviving.t / REVIVE_S); ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.arc(px, top + h * 0.45, 13, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = "#7fe39a"; ctx.beginPath(); ctx.arc(px, top + h * 0.45, 13, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
    if (!pr.dead && pr.hp < ME_HP) { const bw = TW * 0.5; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(px - bw / 2, top - 1, bw, 3); ctx.fillStyle = fr ? "#5fd08a" : "#e0584c"; ctx.fillRect(px - bw / 2, top - 1, bw * Math.max(0, pr.hp) / ME_HP, 3); }
    ctx.restore();
    }
  }
  function punch(dirX?: number, dirY?: number, kind: "punch" | "kick" = "punch"): void {
    if (jump >= 0 || dive || strike || performance.now()/1000 < rootUntil) return;
    if (ground) {
      if (kind === "punch" && lowGunReady()) fireGun();
      return;
    }
    if (waves && gunOut) { if (!over && hp > 0) { if (kind === "punch") fireGun(); else gunBash(); } return; }   // (no fists or feet with the pistol out)
    const now = performance.now() / 1000, A = kind === "kick" ? KICK : { ...PUNCH, damage: weapon.damage, reach: weapon.reach, arc: weapon.arc };
    if (over || hp <= 0 || now - punchT < PUNCH.cooldown || now - kickT < (kind === "kick" ? KICK.cooldown : 0.45)) return;
    // the aim on the ground: where you clicked (a screen direction), else the way you face; a zombie close to that
    // line within reach is turned to (a little help)
    let aim: [number, number];
    const target = aimVec();
    if (target) aim = target;
    else if (dirX !== undefined && dirY !== undefined && Math.hypot(dirX, dirY) > 1e-3) { const a = dirX / (TW / 2), b = dirY / (TW / 4); aim = [(a + b) / 2, (b - a) / 2]; }
    else { const a = me.row * Math.PI / 4, sxv = Math.sin(a), syv = Math.cos(a); aim = [sxv / 2 + syv, -sxv / 2 + syv]; }
    let am = Math.hypot(aim[0], aim[1]); aim = [aim[0] / am, aim[1] / am];
    let best: Zed | null = null, bestA = 0.6;   // (about 35° either side of where you face)
    for (const z of zs) {
      if (z.state === "dead") continue;
      const dx = z.x - me.x, dy = z.y - me.y, d = Math.hypot(dx, dy);
      if (d > A.reach + ZZ.r + 0.2 || d < 1e-4) continue;
      const ang = Math.acos(Math.max(-1, Math.min(1, (dx * aim[0] + dy * aim[1]) / d)));
      if (ang < bestA) { bestA = ang; best = z; }
    }
    if (best && !target) { const dx = best.x - me.x, dy = best.y - me.y; am = Math.hypot(dx, dy); aim = [dx / am, dy / am]; }
    const r = target ? aimRow() : dir8(aim[0] - aim[1], (aim[0] + aim[1]) / 2); if (r !== null) me.row = r;
    face = me.row;
    const swing = kind === "punch" && weapon.id !== "fists" && weapon.id !== "knuckles" && spr?.clips?.[weapon.id === "pipe" ? "pipeswing" : "batswing"] ? (weapon.id === "pipe" ? "pipeswing" : "batswing") : null;
    const gait: "walk" | "run" = me.sprinting ? "run" : "walk";
    if (kind === "kick") {
      low = false;
      kickT = now; kickRow = me.row;
      const lead = gaitState.cycles < .5 ? 5 : 1;
      const moving = me.walking || stick.on || ["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].some((k) => keys.has(k));
      wasMovingKick = moving;
      if (moving) {
        strike = { t0: now, gait, row: me.row, lead };
        room?.send("a", { c: gait + "kick" + lead, f: STRIKE_RATE[gait], n: 16, r: me.row });
      } else room?.send("a", { c: "kick", f: CLIP_INFO.kick.fps, n: CLIP_INFO.kick.frames, r: me.row });
    }
    if (kind === "kick") { /* (above) */ }
    else if (swing) { act(swing, 12); punchT = now - 1; rootUntil = now + ROOT.swing; }
    else { punchT = now; room?.send("a", { c: "punch", f: 18, n: 9, r: me.row }); }
    if (swing) { me.walking = false; me.sprinting = false; }
    const impact = swing ? 4 / 12 : kind === "punch" ? 4 / 18 : strike ? 8 / STRIKE_RATE[gait] : A.impact;
    if (searching) searching = null;
    play("click");
    setTimeout(() => {
      const [gx, gy] = aim;
      let hit = false;
      for (const z of zs) {
        if (z.state === "dead") continue;
        const dx = z.x - me.x, dy = z.y - me.y, d = Math.hypot(dx, dy);
        if (d > A.reach + ZZ.r || d < 1e-4) continue;
        if (Math.acos(Math.max(-1, Math.min(1, (dx * gx + dy * gy) / d))) > A.arc / 2 + 0.25) continue;
        hit = true;
        hitZed(z, A.damage, A.shove, kind === "kick" ? 0.9 : 0.55, kind === "kick" ? "#ff9f43" : "#ffd27a", kind === "kick" ? 0.32 : 0.25);
      }
      if (hitPlayers(gx, gy, A.reach, A.arc, A.damage, A.shove)) hit = true;
      if (hit) play("coin");
    }, impact * 1000);
  }
  cv.addEventListener("pointermove", (e) => {
    const r = cv.getBoundingClientRect();
    mouseW = groundAtScreen(e.clientX - r.left, e.clientY - r.top);
    if (e.pointerType === "mouse") mouseS = [e.clientX - r.left, e.clientY - r.top];
  });
  cv.addEventListener("pointerleave", () => { mouseS = null; pointerRow=undefined; });
  cv.addEventListener("pointerdown", (e) => {
    if (placing) {
      const r = cv.getBoundingClientRect(); mouseW = groundAtScreen(e.clientX - r.left, e.clientY - r.top);
      if (e.button === 2) { placing = null; flash("Cancelled"); } else place();
      return;
    }
    if ((e.button !== 0 && e.button !== 2) || e.pointerType === "touch") return;
    const bounds = cv.getBoundingClientRect();
    mouseS = [e.clientX-bounds.left,e.clientY-bounds.top];
    const av = aimVec();
    if (av) punch(av[0] - av[1], (av[0] + av[1]) / 2, e.button === 2 ? "kick" : "punch");   // (the aim, as a screen direction)
    else punch(undefined, undefined, e.button === 2 ? "kick" : "punch");
  });
  // On touch, release one short tap to aim and shoot. A second finger or a
  // drag invalidates the shot so pinch zoom never spends a round.
  let shotTap: { id: number; x: number; y: number; at: number } | null = null;
  cv.addEventListener("pointerdown", e => {
    if (e.pointerType !== "touch") return;
    shotTap = pinch.size === 1 && lowGunReady() && pistolAllowed()
      ? { id:e.pointerId, x:e.clientX, y:e.clientY, at:performance.now() } : null;
  });
  cv.addEventListener("pointermove", e => {
    if (shotTap?.id === e.pointerId && Math.hypot(e.clientX - shotTap.x, e.clientY - shotTap.y) > 14) shotTap = null;
  });
  cv.addEventListener("pointercancel", () => { shotTap = null; });
  cv.addEventListener("pointerup", e => {
    const tap = shotTap;
    if (!tap || tap.id !== e.pointerId) return;
    shotTap = null;
    if (performance.now() - tap.at > 450 || !lowGunReady() || !pistolAllowed()) return;
    const box = cv.getBoundingClientRect();
    mouseS = [e.clientX-box.left, e.clientY-box.top];
    try { punch(); } finally { mouseS = null; pointerRow=undefined; }
  });
  cv.addEventListener("contextmenu", (e) => e.preventDefault());

  // ---- the crosshair and hit markers (owner: "add crosshair and hit markers too"): with a mouse, the pointer over the
  // scene is a game reticle drawn where the mouse is (mouseS, the point mouseAim() turns into the shot), and the
  // system cursor is hidden there; over a panel, a menu, the shop or the bag, or with the game paused, over or while
  // placing something, the normal cursor comes back. It opens up while you move, sprint and right after a shot or a
  // swing, closes in while you stand still or crouch, and turns red over an enemy you could reach (a pistol's range, a
  // blow's reach). Fists and melee weapons get a smaller, softer ring. Touch screens never see it (the stick and the
  // buttons aim there). A hit you land flashes four ticks round it: white, red and bigger for a kill, gold for a head.
  let touchy = false, xBloom = 0, xHot = 0, xShown = false;
  let hitMark: { t: number; kind: "hit" | "kill" | "head" } | null = null;
  cv.addEventListener("pointerdown", (e) => { touchy = e.pointerType === "touch"; });
  cv.addEventListener("pointermove", (e) => { if (e.pointerType === "mouse") touchy = false; });
  // a hit of yours: the marker (a kill or a headshot outranks a plain hit landing at the same moment)
  const MARK_RANK = { hit: 0, kill: 1, head: 2 } as const;
  function markHit(kind: "hit" | "kill" | "head"): void {
    const t = performance.now() / 1000;
    if (hitMark && t - hitMark.t < 0.06 && MARK_RANK[hitMark.kind] > MARK_RANK[kind]) kind = hitMark.kind;
    hitMark = { t, kind };
  }
  const xArmed = (): boolean => waves && hasGun && gunOut;
  // whether the pointer is on an enemy's drawn figure within reach of what you hold (the same figure box fireGun aims by)
  function xOnEnemy(sx: number, sy: number): boolean {
    const hh = TW * 0.56 * 1.95, half = TW * 0.32;
    const reach = xArmed() ? GUN.range : Math.max(weapon.reach, KICK.reach) + ZZ.r + 0.2;
    const on = (x: number, y: number): boolean => {
      if (Math.hypot(x - me.x, y - me.y) > reach) return false;
      const [px, py] = P(x, y); return sx > px - half && sx < px + half && sy > py - hh - 6 && sy < py + 8;
    };
    return zs.some((z) => z.state !== "dead" && on(z.x, z.y)) || foes().some((pr) => on(pr.x, pr.y));
  }
  function drawCrosshair(dt: number): void {
    const t = performance.now() / 1000;   // (the clock the shots and hits are stamped with; a frame's own time can be behind it)
    const show = !!mouseS && !touchy && alive && !over && hp > 0 && !downedUntil && !handsUI();
    if (show !== xShown) { xShown = show; cv.style.cursor = show ? "none" : ""; }
    if (!show || !mouseS) return;
    const [sx, sy] = mouseS, armed = xArmed();
    // the spread: 0 (still, crouched or lying down) to about 1 (sprinting, or just fired)
    const moving = me.walking ? (me.sprinting && crouch < .01 ? 0.75 : 0.35) : 0;
    const kick = armed ? Math.max(0, 1 - (t - lastShot) / 0.3) * 0.7 : Math.max(0, 1 - (t - Math.max(punchT, kickT)) / 0.35) * 0.45;
    const want = Math.max(0, Math.min(1.2, moving + (dive ? 0.8 : 0) + kick - (ground || crouch > 0.5 ? 0.2 : 0)));
    xBloom += (want - xBloom) * (1 - Math.exp(-(want > xBloom ? 30 : 10) * dt));
    xHot += ((xOnEnemy(sx, sy) ? 1 : 0) - xHot) * (1 - Math.exp(-20 * dt));
    const mix = (a: number, b: number): number => Math.round(a + (b - a) * xHot);
    const col = `rgb(${mix(255, 255)},${mix(255, 84)},${mix(255, 72)})`;
    const c = ctx;
    c.save(); c.setTransform(dpr, 0, 0, dpr, 0, 0); c.lineCap = "round";
    const stroke = (paint: () => void, w: number, colour: string, alpha = 1): void => {
      c.globalAlpha = alpha; c.strokeStyle = "rgba(0,0,0,.55)"; c.lineWidth = w + 2; c.beginPath(); paint(); c.stroke();
      c.strokeStyle = colour; c.lineWidth = w; c.beginPath(); paint(); c.stroke(); c.globalAlpha = 1;
    };
    if (armed) {
      // four short lines round a gap, and a dot in the middle
      const gap = 4 + xBloom * 9 + (ground || crouch > 0.5 ? -1 : 0), len = 6;
      stroke(() => { for (const [ux, uy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) { c.moveTo(sx + ux * gap, sy + uy * gap); c.lineTo(sx + ux * (gap + len), sy + uy * (gap + len)); } }, 1.6, col);
    } else {
      // fists and melee: a small, softer ring
      const r = 5 + xBloom * 4;
      stroke(() => c.arc(sx, sy, r, 0, Math.PI * 2), 1.3, col, 0.8);
    }
    c.fillStyle = "rgba(0,0,0,.6)"; c.beginPath(); c.arc(sx, sy, 2, 0, Math.PI * 2); c.fill();
    c.fillStyle = col; c.beginPath(); c.arc(sx, sy, 1.1, 0, Math.PI * 2); c.fill();
    // the hit marker: four diagonal ticks that pop out and fade
    if (hitMark) {
      const big = hitMark.kind !== "hit", life = big ? 0.3 : 0.18, age = t - hitMark.t;
      if (age > life) hitMark = null;
      else {
        const k = Math.max(0, age) / life, pop = 1 + 0.45 * Math.min(1, Math.max(0, 1 - age / 0.06)), r0 = (big ? 7 : 6) * pop + (armed ? xBloom * 3 : 0), len = (big ? 8 : 6) * pop;
        const mc = hitMark.kind === "head" ? "#ffd24a" : hitMark.kind === "kill" ? "#ff3b30" : "#ffffff";
        stroke(() => { for (const [ux, uy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) { const d = Math.SQRT1_2; c.moveTo(sx + ux * d * r0, sy + uy * d * r0); c.lineTo(sx + ux * d * (r0 + len), sy + uy * d * (r0 + len)); } }, big ? 2.4 : 2, mc, 1 - k * k);
      }
    }
    c.restore();
  }

  function fit(): void {
    const r = root.getBoundingClientRect();
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    TW = Math.max(54, Math.min(96, Math.min(W, H * 1.6) / 11)) * zoomK;
    setView(TW, TW / 2, TW * 0.56, W / 2 - (me.x - me.y) * TW / 2, H * 0.56 - (me.x + me.y) * TW / 4);
  }
  const plateStash = (s: Stash): boolean => !!plateRoom && s.kind !== "car" && inPlate(s.x, s.y);
  const near = (x: number, y: number, pad = 3): boolean => {
    const rm = roomAt(me.x, me.y);
    if (rm) return x >= rm.x - 1 && x <= rm.x + rm.w + 1 && y >= rm.y - 1 && y <= rm.y + rm.d + 1;
    return x < N + 4 && Math.abs(x - me.x) + Math.abs(y - me.y) < 17 / Math.min(1, zoomK) + pad;   // (zoomed out: more of the yard)
  };

  // back to front: a is behind b when its footprint ends before b's starts along x or along y (ties by the middle)
  interface Drawn { x0: number; y0: number; x1: number; y1: number; draw: () => void; tall?: boolean; h?: number; key?: object }
  // how tall each kind stands (tiles): what can hide you
  const HEIGHT: Partial<Record<Kind, number>> = { kiosk: 1.8, iwall: 2.6, rack: 2.2, bench: 0.9, desk: 0.8, cabinet: 1.4, plant: 1.2, warehouse: 3.2, office: 4.6, container: 1.3, tank: 2.8, boxcar: 1.9, shed: 2.3, wall: 1.6, fence: 2, forklift: 1.7, lamp: 3.4, car: 1.1, crates: 1.2, skip: 0.9, dock: 0.9, generator: 1, drums: 0.9, tyres: 0.9, barrel: 0.9, pallet: 0.75 };
  // whether a thing's picture (its footprint raised to its height) covers a screen rectangle
  // fading what is in front of you: how far round you to keep clear (tiles across, in front), how faint, how quick
  const SEE = { side: 1.3, front: 0.9, alpha: 0.22, speed: 7 };
  const seeFade = new Map<object, number>();
  let seeAt = 0, outlineWeight = 0;
  function overlapsScreen(i: Drawn, sx0: number, sy0: number, sx1: number, sy1: number): boolean {
    const h = i.h ?? 0;
    const pts = [P(i.x0, i.y0, 0), P(i.x1, i.y0, 0), P(i.x0, i.y1, 0), P(i.x1, i.y1, 0), P(i.x0, i.y0, h), P(i.x1, i.y0, h), P(i.x0, i.y1, h), P(i.x1, i.y1, h)];
    const xs = pts.map((q) => q[0]), ys = pts.map((q) => q[1]);
    return Math.min(...xs) < sx1 && Math.max(...xs) > sx0 && Math.min(...ys) < sy1 && Math.max(...ys) > sy0;
  }
  function order(items: Drawn[]): Drawn[] {
    const behind = (a: Drawn, b: Drawn): boolean => {
      const ab = a.x1 <= b.x0 + 0.001 || a.y1 <= b.y0 + 0.001, ba = b.x1 <= a.x0 + 0.001 || b.y1 <= a.y0 + 0.001;
      if (ab !== ba) return ab;
      return a.x0 + a.x1 + a.y0 + a.y1 < b.x0 + b.x1 + b.y0 + b.y1;
    };
    const out: Drawn[] = [], seen = new Set<Drawn>(), busy = new Set<Drawn>();
    const visit = (a: Drawn): void => {
      if (seen.has(a) || busy.has(a)) return;
      busy.add(a);
      for (const b of items) if (b !== a && behind(b, a)) visit(b);
      busy.delete(a); seen.add(a); out.push(a);
    };
    for (const a of items) visit(a);
    return out;
  }

  // Intensity for a fixture and its reflection on the ground must agree.
  const lampPower = (seed: number, now: number): number =>
    (0.95 + 0.05 * Math.sin(now / 145 + seed)) * (seed % 5 === 0 ? 1 - 0.32 * Math.pow(Math.max(0, Math.sin(now / 60 + seed)), 8) : 1);

  function sceneLights(now: number): void {
    const inside = roomAt(me.x, me.y);
    for (const o of objs) {
      if (o.plate || !near(o.x + o.w / 2, o.y + o.d / 2, Math.max(o.w,o.d) + 4)) continue;
      const u = o.x + o.w / 2, v = o.y + o.d / 2, edge = o.y + o.d;
      if (o.kind === "iwall" && !o.low && o.d > 3 && o.d > o.w) {
        for (let i=0; i+2.38<o.d; i+=2.45) panes(ctx, o.x+o.w+0.85, o.y+i+0.5, 1.87, 3.15, 0.43);
      } else if (o.kind === "warehouse") {
        hazard(ctx, o.x+0.3*o.w,edge,0.4*o.w,0.17);
        const [px,py] = P(u,edge+0.9);
        pool(ctx,px,py,TW*2.2,TW*1.1,"255,222,151",0.2);
      } else if (o.kind === "lamp") {
        const [px,py] = P(u+0.45,v+0.43);
        const intensity = lampPower(o.seed, now);
        pool(ctx,px,py,TW*2.65,TW*1.325,"255,207,142",0.22*intensity);
        pool(ctx,px,py,TW*1.2,TW*0.6,"255,235,183",0.09*intensity);
      } else if (o.kind === "kiosk") {
        const [px,py] = P(o.x+0.9,edge+0.65);
        pool(ctx,px,py,TW*1.4,TW*0.7,"255,202,115",0.25);
      } else if (o.prop === "city.campfire") {
        const [px,py] = P(u,v);
        pool(ctx,px,py,TW*1.65,TW*0.825,"255,116,51",0.3 + 0.05*Math.sin(now/105));
      }
    }
    if (inside && !inside.plate) {
      for (const [ox,oy] of inside.lights) {
        const [px,py]=P(inside.x+ox,inside.y+oy);
        pool(ctx,px,py,TW*2.55,TW*1.275,"192,226,255",0.22 + Math.sin(now/380+ox)*0.009);
      }
      if (inside.name === "warehouse") {
        const {x,y,w,d} = inside;
        ft(ctx,x+0.27,y+0.2,x+0.32,y+d-0.2,0,"#edb642");
        ft(ctx,x+w-0.32,y+0.2,x+w-0.27,y+d-0.2,0,"#edb642");
        for (let i=0;i<d-0.9;i++) ft(ctx,x+w*0.5,y+i+0.18,x+w*0.5+0.06,y+i+0.8,0,"#d6d4b9");
        hazard(ctx,x+0.23,y+d-0.23,w-0.46,0.18);
      }
    }
  }

  function sceneShadows(): void {
    for (const o of objs) {
      if (o.flat || o.plate || (o.kind === "prop" && !o.prop) || !near(o.x+o.w/2, o.y+o.d/2, Math.max(o.w,o.d)+3)) continue;
      const height = o.low ? 0.3 : o.ph ?? (o.prop ? RS[o.prop]?.[2] : HEIGHT[o.kind]) ?? 1;
      if (/^city\.(oak|maple|fir|cherry)$/.test(o.prop ?? "")) {
        // The collision footprint is only the trunk. Give the canopy a broader,
        // feathered projection, shifted away from the trunk by the light angle.
        const [x,y] = P(o.x+o.w/2+1.53,o.y+o.d/2-0.29);
        pool(ctx,x,y,TW*1.28,TW*0.64,"12,25,33",0.38);
        cast(ctx,TW,o,2.7,true);
        continue;
      }
      const round = o.round || o.kind === "lamp" || o.kind === "bollard" || o.kind === "plant" ||
        o.kind === "car" || o.kind === "forklift" || /tree|bush|rock|stump|shrub|grass|barrel|plant/.test(o.prop ?? "");
      cast(ctx,TW,o,height*(o.tall ? 2 : 1),round);
    }
    for (const s of stashes) if (s.kind !== "car" && (!s.secret || s.found) && near(s.x,s.y) && !plateStash(s)) {
      const art = stashArt(s.kind,s.id);
      cast(ctx,TW,stashBox(s),art ? artSize(art)[2] : 0.6,s.kind === "bag");
    }
    for (const b of builds) if (near(b.x,b.y)) cast(ctx,TW,b,b.solid ? 1.1 : 0.12);
    actorShadow(ctx,TW,me.x,me.y,ground || dive || hp<=0 ? 0.22 : 1-crouch*0.38);
    for (const z of zs) if (near(z.x,z.y) && z.state !== "dead") actorShadow(ctx,TW,z.x,z.y);
    for (const p of peers.values()) if (near(p.x,p.y)) actorShadow(ctx,TW,p.x,p.y,p.dead || p.down || p.prone ? 0.22 : 1 - (p.crouch ?? 0)*0.38);
    if (npc && npc.state>=0) actorShadow(ctx,TW,npc.x,npc.y);
  }

  // ---- the warehouse plate (warehousePlate.ts): on while you are in the plated room and its pictures are in. The yard
  // is the night shift, so the night picture.
  const PLATE_NIGHT = true;
  preloadPlate(PLATE_NIGHT);
  let plateRoom: Room | null = null;
  const platedRoom = (): Room | null => { const r = roomAt(me.x, me.y); return r?.plate && (MAP === "yard" || MAP === "farm") && plateReady(PLATE_NIGHT) ? r : null; };
  const inPlate = (x: number, y: number): boolean => !!plateRoom && x >= plateRoom.x && x <= plateRoom.x + plateRoom.w && y >= plateRoom.y && y <= plateRoom.y + plateRoom.d;
  // where the plate's logical (0, 0) is on the screen and how many screen pixels a logical pixel is: the room's corner
  // is the plate's world corner, a tile is PLATE.unit world units
  function plateView(rm: Room): PlateView {
    const k = TW / (2 * Math.SQRT1_2 * PLATE.unit), [sx, sy] = P(rm.x, rm.y), [u0, v0] = plateProject(0, 0);
    return { ox: sx - k * u0, oy: sy - k * v0, k };
  }
  // an actor in the plated room: drawn behind the racks and vehicles in front of it (the height map); ghost: how
  // faintly its hidden part still shows (you can find yourself behind a rack)
  function behindPlate(x: number, y: number, draw: () => void, ghost = 0): void {
    if (!plateRoom || !inPlate(x, y)) { draw(); return; }
    const [fx, fy] = P(x, y), hidden = occluded(ctx, dpr, plateView(plateRoom), fx, fy, TW, draw, ghost);
    // mostly hidden (yourself or a friend): the ring round the feet, as behind the yard's buildings
    if (ghost > 0 && hidden > 0.45) {
      ctx.save(); ctx.strokeStyle = "rgba(255,210,122,.7)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(fx, fy, TW * 0.26, TW * 0.13, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
  }

  // ---- the warehouse's carts and forklifts (warehouseHandling.ts; owner's Prone-and-Handling pack): the clear plate is
  // the empty bay, so they are drawn here and handled on this client only. E at a cart's handle takes hold of it (WASD
  // pushes it, the body sheet's cartpush plays), E at a forklift's cab climbs in (W / S drive on and back, A / D turn);
  // E again lets go. Each one is a row of round colliders in the game's list, moved with it.
  const haulRoom = MAP === "yard" || MAP === "farm" ? ROOMS.find((r) => r.plate) ?? null : null;
  const haul = haulRoom ? new Handling() : null;
  const haulSolids = new Map<Haul, Obj[]>();
  if (haul && haulRoom) {
    preloadHandling();
    for (const o of haul.objects) {
      const cs = haul.circles(o).map((): Obj => ({ x: -999, y: -999, w: 0.5, d: 0.5, kind: (o.kind === "lift" ? "forklift" : "bench") as Kind, seed: 0, solid: true, round: true, plate: true }));
      haulSolids.set(o, cs); solids.push(...cs);
    }
  }
  const haulTile = (u: number): number => u / PLATE.unit;
  // a vehicle or pallet behind the plate's racks: tested as a figure standing at its lowest point on the screen (the
  // plate's rule is for an upright figure; at its centre the front of a long thing would be cut off below its "feet")
  const behindLow = (x: number, y: number, r: number, draw: () => void, ghost = 0): void => behindPlate(x + r * 0.7, y + r * 0.7, draw, ghost);
  function syncHaul(): void {
    if (!haul || !haulRoom) return;
    for (const o of haul.objects) haul.circles(o).forEach(([x, y, r], i) => {
      const q = haulSolids.get(o)![i]!, park = haul.active === o && o.kind === "lift";   // (the one you sit in: not in your way)
      q.w = q.d = 2 * haulTile(r); q.x = park ? -999 : haulRoom.x + haulTile(x - r); q.y = park ? -999 : haulRoom.y + haulTile(y - r);
    });
  }
  syncHaul();
  // you stand by (or hold) a cart or forklift: what E does there
  function haulTarget(): Haul | null {
    if (!haul || !haulRoom || over || hp <= 0 || roomAt(me.x, me.y) !== haulRoom) return null;
    if (!haul.active) { haul.actor.x = (me.x - haulRoom.x) * PLATE.unit; haul.actor.y = (me.y - haulRoom.y) * PLATE.unit; }
    return haul.target();
  }
  function haulUse(): boolean {
    if (!haul || dive || ground || (!haul.active && !haulTarget())) return false;
    const was = haul.active, msg = haul.interact();
    if (msg) { flash(msg); play("no"); return true; }
    if (was && !haul.active) { me.x = haulRoom!.x + haulTile(haul.actor.x); me.y = haulRoom!.y + haulTile(haul.actor.y); }
    if (haul.active && spr) needSheet(spr, "cartpush");
    play(haul.active ? "open" : "click"); syncHaul();
    return true;
  }
  // one step holding it: the keys move the vehicle and you with it (true: the step's walking is taken)
  function haulStep(dt: number, sx: number, sy: number): boolean {
    if (!haul?.active || !haulRoom) return false;
    if (over || hp <= 0 || roomAt(me.x, me.y) !== haulRoom) { haul.active.v = 0; haul.active = null; syncHaul(); return false; }
    const o = haul.active;
    if (o.kind === "cart") {
      const m = Math.hypot(sx, sy);
      let tx = 0, ty = 0;
      if (m > 0.15) { const nx = sx / Math.max(1, m), ny = sy / Math.max(1, m); tx = nx + ny * 2; ty = -nx + ny * 2; const tm = Math.hypot(tx, ty); tx /= tm; ty /= tm; }
      haul.update(dt, tx, ty);
    } else haul.update(dt, Math.abs(sx) > 0.3 ? Math.sign(sx) : 0, Math.abs(sy) > 0.3 ? Math.sign(sy) : 0);
    me.x = haulRoom.x + haulTile(haul.actor.x); me.y = haulRoom.y + haulTile(haul.actor.y); me.row = rowOf(o.d);
    me.walking = false; me.sprinting = false;
    syncHaul();
    return true;
  }
  // what the draw list gets: each vehicle and pallet (behind the plate's racks where they stand behind them); the one
  // you hold is drawn with you (the pusher, or the driver in the seat), so you are never drawn apart from it
  function haulItems(items: Drawn[], now: number): void {
    if (!haul || !haulRoom || !near(haulRoom.x + haulRoom.w / 2, haulRoom.y + haulRoom.d / 2, Math.max(haulRoom.w, haulRoom.d))) return;
    const pv = plateView(haulRoom), T = (u: number, v: number): [number, number] => [haulRoom.x + haulTile(u), haulRoom.y + haulTile(v)];
    for (const [kind, u, v] of [["pallet", 858, 485], ["pallet", 960, 864], ["empty", 813, 870]] as Array<["pallet" | "empty", number, number]>) {
      const [x, y] = T(u, v);
      items.push({ x0: x - 0.4, y0: y - 0.4, x1: x + 0.4, y1: y + 0.4, draw: () => behindLow(x, y, haulTile(29), () => drawPallet(ctx, pv, kind, u, v)), h: 0.75 });
    }
    for (const o of haul.objects) {
      if (o === haul.active) continue;
      const [x, y] = T(o.x, o.y), r = haulTile(o.kind === "lift" ? 60 : 30);
      items.push({ x0: x - r, y0: y - r, x1: x + r, y1: y + r, draw: () => behindLow(x, y, haulTile(o.kind === "lift" ? 110 : 34), () => o.kind === "lift" ? drawLift(ctx, pv, o, null) : drawCart(ctx, pv, o)), tall: o.kind === "lift", h: o.kind === "lift" ? 1.7 : 0.9, key: o });
    }
    void now;
  }
  // you with what you hold (null: not holding anything); the pusher is the body sheet's cartpush (8 frames a stride of
  // 56 units), in front of the cart when you face away and behind its basket when you face the camera
  function haulMe(now: number): (() => void) | null {
    const o = haul?.active;
    if (!o || !haulRoom) return null;
    const pv = plateView(haulRoom), r = rowOf(o.d);
    if (o.kind === "lift") { const body = ((hooks.look as { body?: number }).body ?? 0) ? "lady" : "player"; return () => drawLift(ctx, pv, o, body); }
    const [px, py] = P(me.x, me.y), h = TW * 0.56 * 1.95;
    const body = (): void => {
      if (spr && needSheet(spr, "cartpush")) {
        ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
        drawClip(ctx, spr, "cartpush", r, haul!.actor.moving || haul!.actor.distance % 56 > 1 ? (haul!.actor.distance / 56 * 8) % 8 : 0, px, py - h + TW * 0.03, h, true);
      } else drawMe(now);
    };
    const front = r === 0 || r === 1 || r === 7;   // (facing the camera: the cart is in front of you)
    return () => { if (front) { body(); drawCart(ctx, pv, o); } else { drawCart(ctx, pv, o); body(); } };
  }

  function frame(now: number): void {
    if (!alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) step(dt);
    else if (!pauseStopsClock() && !waves && !duel && !over) { clock -= dt; if (clock <= 0) { clock = 0; timedOut = true; closeMenu(); finish(false, MAP !== "place" && MAP !== "district"); } }
    fit();
    // The camera now reflects this tick's motion. Sample release once here,
    // independent of how often occlusion or the ghost pass redraws the player.
    if (!paused) {
      const planted = !!dive || !!ground || !!downedUntil || hp <= 0 || over || now/1000 < rootUntil || kb.t > 0;
      visual.step(dt, gaitState, me.walking, me.sprinting && crouch < .01, planted);
      if (flight && !flight.advance(dt)) flight = null;
      stepThrows(dt);
      stepHands(dt, now / 1000);
      syncHands();
    }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = "#07090c"; ctx.fillRect(0, 0, W, H);
    // the ground: tarmac slabs, painted lines and bays, cracks, puddles, oil, weeds
    // (outside the yard: the street and the verge, so the edge is not a void)
    const x0 = Math.floor(me.x - 16), x1 = Math.ceil(me.x + 16), y0 = Math.floor(me.y - 16), y1 = Math.ceil(me.y + 16);
    plateRoom = platedRoom();
    {
      // the City Kit's surfaces (a plain colour until they load), then the night laid over them
      const [ox, oy] = P(0, 0);
      ctx.save(); ctx.transform(TW / 2, TW / 4, -TW / 2, TW / 4, ox, oy);
      for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) if (near(x, y) && !(plateRoom && inPlate(x + 0.5, y + 0.5))) {
        const sid = surfaceAt(x, y), im = sid ? groundPic(sid) : null;
        if (im) { const m = sid!.startsWith("d:") ? 2 : groundDefs![sid!]!.meters, sw = im.naturalWidth / m, u = ((x % m) + m) % m, v = ((y % m) + m) % m; ctx.drawImage(im, u * sw, v * sw, sw, sw, x - 0.01, y - 0.01, 1.02, 1.02); }
        else { const g = groundAt(x, y); if (g) { ctx.fillStyle = g; ctx.fillRect(x, y, 1, 1); } }
      }
      ctx.restore();
      if (MAP === "farm") {
        // each 2 m water cell: open water, or its shore on the sides that meet land (edges/water-<flags>: 1 y-1, 2 x+1,
        // 4 y+1, 8 x-1); the picture's (256, 256) on the cell's centre, 512 px across two metres' diamond (2 TW)
        const sc = (2 * TW) / 512;
        for (let j = Math.floor(y0 / 2) - 1; j <= Math.ceil(y1 / 2); j++) for (let i = Math.floor(x0 / 2) - 1; i <= Math.ceil(x1 / 2); i++) {
          if (!waterCell(i, j) || !near(i * 2 + 1, j * 2 + 1, 3)) continue;
          const f = (waterCell(i, j - 1) ? 0 : 1) | (waterCell(i + 1, j) ? 0 : 2) | (waterCell(i, j + 1) ? 0 : 4) | (waterCell(i - 1, j) ? 0 : 8);
          const im = groundPic(`edge:water-${f}`), [cx, cy] = P(i * 2 + 1, j * 2 + 1);
          if (im) ctx.drawImage(im, cx - 256 * sc, cy - 256 * sc, 512 * sc, 640 * sc);
          else { ctx.fillStyle = "#1f4f66"; ft(ctx, i * 2, j * 2, i * 2 + 2, j * 2 + 2, 0, "#1f4f66"); }
        }
      }
      // Cool indirect light on asphalt and stone, brighter reflected light indoors.
      const inRoom = roomAt(me.x,me.y) || MAP === "place";
      ctx.fillStyle = inRoom ? "rgba(18,35,53,.19)" : MAP === "farm" ? "rgba(14,23,39,.25)" : "rgba(12,28,47,.33)";
      ctx.fillRect(0, 0, W, H);
      // the warehouse's pre-rendered plate: its floor, walls, racks and vehicles in one picture, lined up with the
      // tiles (its world corner on the room's corner)
      if (plateRoom) { const pv = plateView(plateRoom); drawPlate(ctx, pv.ox + pv.k * plateProject(0, 0)[0], pv.oy + pv.k * plateProject(0, 0)[1], pv.k, PLATE_NIGHT); }
    }
    // a City Kit decal flat on the ground, centred on (x, y), `size` metres, turned in quarter turns
    const decal = (id: string, x: number, y: number, size: number, turn: number, alpha = 1): boolean => {
      const im = groundPic(id);
      if (!im) return false;
      const [cx, cy] = P(x, y);
      ctx.save(); ctx.globalAlpha *= alpha; ctx.transform(TW / 2, TW / 4, -TW / 2, TW / 4, cx, cy); ctx.rotate(turn * Math.PI / 2);
      ctx.drawImage(im, -size / 2, -size / 2, size, size); ctx.restore();
      return true;
    };
    drawLoose();
    for (const z of zs) if (z.state === "dead" && near(z.x, z.y)) decal(z.id % 2 ? "blood_pool" : "blood_spatter", z.x, z.y, 1.5, z.id % 4, Math.max(0, Math.min(1, z.t * 2, 1 - Math.max(0, z.t - (BODY_S - 2)) / 2)) * 0.8);
    if (MAP === "district") {
      const seg2 = (a: number, b: number, c: number, d: number, col: string, w: number, dash = 0): void => {
        ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash ? [TW * dash, TW * dash] : []);
        const [p1x, p1y] = P(a, b), [p2x, p2y] = P(c, d); ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
      };
      seg2(0, 22, ROAD_A - 1.5, 22, "rgba(240,210,90,.55)", 2, 0.5); seg2(ROAD_B + 1.5, 22, N, 22, "rgba(240,210,90,.55)", 2, 0.5);
      seg2(22, 0, 22, ROAD_A - 1.5, "rgba(240,210,90,.55)", 2, 0.5); seg2(22, ROAD_B + 1.5, 22, N, "rgba(240,210,90,.55)", 2, 0.5);
      ctx.setLineDash([]);
      for (let k = 0; k < 6; k++) { ft(ctx, ROAD_A + 0.25 + k * 0.62, ROAD_B + 0.2, ROAD_A + 0.6 + k * 0.62, ROAD_B + 1.3, 0.002, "rgba(240,240,230,.4)"); ft(ctx, ROAD_A + 0.25 + k * 0.62, ROAD_A - 1.3, ROAD_A + 0.6 + k * 0.62, ROAD_A - 0.2, 0.002, "rgba(240,240,230,.4)"); }
    }
    if (MAP === "yard") {
    // the roads' edges and middle lines, the car park's bays, zebra lines at the crossing, the rail line
    const seg = (a: number, b: number, c: number, d: number, col: string, w: number, dash = 0): void => {
      if (!near((a + c) / 2, (b + d) / 2, Math.abs(c - a) + Math.abs(d - b))) return;
      ctx.strokeStyle = col; ctx.lineWidth = w; ctx.setLineDash(dash ? [TW * dash, TW * dash] : []);
      const [p1x, p1y] = P(a, b), [p2x, p2y] = P(c, d); ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
    };
    seg(1, 18, N - 1, 18, "rgba(230,200,90,.45)", 2, 0.45); seg(20, 1, 20, N - 1, "rgba(230,200,90,.45)", 2, 0.45);
    for (const y of ROAD_EW) seg(1, y, N - 1, y, "rgba(235,235,225,.22)", 1.5);
    for (const x of ROAD_NS) seg(x, 1, x, N - 1, "rgba(235,235,225,.22)", 1.5);
    ctx.setLineDash([]);
    for (let k = 0; k < 5; k++) { ft(ctx, ROAD_NS[0] + 0.3 + k * 0.6, ROAD_EW[1] + 0.2, ROAD_NS[0] + 0.6 + k * 0.6, ROAD_EW[1] + 1.2, 0.002, "rgba(240,240,230,.28)"); }
    for (const y of [23, 30, 37]) for (let k = 0; k <= 5; k++) seg(1.75 + k * 2.9, y - 0.1, 1.75 + k * 2.9, y + 3.6, "rgba(240,240,230,.3)", 1.5);
    for (const y of [RAIL_Y - 0.35, RAIL_Y + 0.35]) seg(22.5, y, N, y, "#8a8f96", 2);
    for (let x = 22.6; x < N; x += 0.5) if (near(x, RAIL_Y)) ft(ctx, x, RAIL_Y - 0.5, x + 0.18, RAIL_Y + 0.5, 0.001, "#3b2f26");
    for (const y of [RAIL_Y - 0.35, RAIL_Y + 0.35]) seg(22.5, y, N, y, "#9aa0a6", 2);
    // hazard stripes along the dock's edge, a STOP line at the gate
    hazard(ctx,33,30.35,9,0.25);
    ft(ctx, 20, 2.4, 23, 2.6, 0.002, "rgba(240,240,230,.4)");
    }
    for (const d of decor) {
      if (!near(d.x, d.y)) continue;
      const turn = Math.floor(d.x * 3 + d.y * 7) % 4;
      if (d.kind === "leaves" && decal("leaves", d.x, d.y, 1.4 * d.s, turn, 0.6)) continue;
      if (d.kind === "mud" && decal("mud_patch", d.x, d.y, 1.6 * d.s, turn, 0.55)) continue;
      if (d.kind === "leaves" || d.kind === "mud") continue;
      if (d.kind === "puddle" && decal("puddle", d.x, d.y, 1.6 * d.s, turn, 0.4)) continue;
      if (d.kind === "oil" && decal("oil", d.x, d.y, 1.4 * d.s, turn, 0.8)) continue;
      if (d.kind === "crack" && decal("crack", d.x, d.y, 1.5 * d.s, turn, 0.7)) continue;
      if (d.kind === "litter" && decal(turn % 2 ? "litter" : "paper", d.x, d.y, 1.1 * d.s, turn, 0.5)) continue;
      if (d.kind === "drain" && decal(turn % 2 ? "drain" : "manhole", d.x, d.y, 1, 0, 0.9)) continue;
      if (d.kind === "skid" && decal("skid", d.x + (d.s > 0 ? Math.abs(d.s) : 0), d.y + (d.s > 0 ? 0 : Math.abs(d.s)), 2 * Math.abs(d.s), d.s > 0 ? 0 : 1, 0.6)) continue;
      const [px, py] = P(d.x, d.y);
      if (d.kind === "puddle") { ctx.fillStyle = "rgba(255,225,160,.07)"; ctx.beginPath(); ctx.ellipse(px + TW * 0.1 * d.s, py - TW * 0.03, TW * 0.15 * d.s, TW * 0.05 * d.s, 0, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "rgba(70,100,130,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.45 * d.s, TW * 0.2 * d.s, 0, 0, Math.PI * 2); ctx.fill(); ctx.strokeStyle = "rgba(160,190,220,.25)"; ctx.lineWidth = 1; ctx.stroke(); }
      else if (d.kind === "oil") { ctx.fillStyle = "rgba(10,10,14,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.3 * d.s, TW * 0.13 * d.s, 0.3, 0, Math.PI * 2); ctx.fill(); }
      else if (d.kind === "skid") { const along = d.s > 0, L = Math.abs(d.s) * 2.2; for (const off of [-0.18, 0.18]) line(ctx, along ? [P(d.x, d.y + off), P(d.x + L * 0.5, d.y + off + 0.15), P(d.x + L, d.y + off + 0.05)] : [P(d.x + off, d.y), P(d.x + off + 0.15, d.y + L * 0.5), P(d.x + off + 0.05, d.y + L)], "rgba(10,10,12,.35)", 2.5); }
      else if (d.kind === "arrow") {
        // pointing +x, -x, +y or -y along the road
        const dir = [[1, 0], [-1, 0], [0, 1], [0, -1]][d.s - 1]!, [ax, ay] = dir as [number, number], [nx, ny] = [-ay, ax];
        const pt = (u: number, v: number): [number, number] => P(d.x + ax * u + nx * v, d.y + ay * u + ny * v);
        ctx.fillStyle = "rgba(235,235,225,.3)"; ctx.beginPath();
        for (const [u, v] of [[-0.8, -0.12], [0.2, -0.12], [0.2, -0.35], [0.8, 0], [0.2, 0.35], [0.2, 0.12], [-0.8, 0.12]] as Array<[number, number]>) { const [qx, qy] = pt(u, v); ctx.lineTo(qx, qy); }
        ctx.closePath(); ctx.fill();
      }
      else if (d.kind === "drain") { ft(ctx, d.x - 0.3, d.y - 0.3, d.x + 0.3, d.y + 0.3, 0.003, "#1d1f22"); for (let k = 1; k < 4; k++) ft(ctx, d.x - 0.3 + k * 0.15, d.y - 0.28, d.x - 0.27 + k * 0.15, d.y + 0.28, 0.004, "#3a3d42"); }
      else if (d.kind === "litter") { ctx.fillStyle = ["#c9c2b0", "#8a5a3a", "#b33a2c", "#6d8f9a"][Math.floor(d.s * 10) % 4]!; ctx.fillRect(px - 3 * d.s, py - 1.5, 6 * d.s, 3); }
      else if (d.kind === "crack") line(ctx, [P(d.x, d.y), P(d.x + 0.3 * d.s, d.y + 0.1), P(d.x + 0.45 * d.s, d.y + 0.35 * d.s), P(d.x + 0.7 * d.s, d.y + 0.4 * d.s)], "rgba(15,15,18,.55)", 1.2);
      else { ctx.strokeStyle = "#3f6b3a"; ctx.lineWidth = 1.5; for (let k = -2; k <= 2; k++) { ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px + k * 2.5, py - 6 + Math.abs(k) * 1.5); ctx.stroke(); } }
    }
    if (MAP === "arena") {
      // Surface paint only. Leave the full square open for movement and building.
      for (const a of [ARENA.x0+0.45,ARENA.x1-0.52]) {
        ft(ctx,a,ARENA.y0+0.46,a+0.07,ARENA.y1-0.46,0,"#ecb343");
        ft(ctx,ARENA.x0+0.46,a,ARENA.x1-0.46,a+0.07,0,"#ecb343");
      }
      for (const a of [19.25,24.68]) for (const b of [19.97,23.97]) {
        const x = a<22 ? a : a-0.84, y = b<22 ? b : b-0.84;
        ft(ctx,x,b,x+0.91,b+0.07,0,"rgba(242,236,206,.72)");
        ft(ctx,a,y,a+0.07,y+0.91,0,"rgba(242,236,206,.72)");
      }
      for(let k=0; k<26; k++) if(k<10 || k>=16) {
        ft(ctx,21.96,9+k,22.04,9.55+k,0,"rgba(255,207,110,.72)");
        ft(ctx,9+k,21.96,9.55+k,22.04,0,"rgba(255,207,110,.72)");
      }
      hazard(ctx,20.7,21.09,2.6,0.2);
    }
    // Walkable bridge / pier art receives shadows too. Keep water-only colliders invisible.
    for (const o of objs) if (o.flat && near(o.x+o.w/2,o.y+o.d/2,Math.max(o.w,o.d))) drawObj(o,now);
    sceneLights(now);
    sceneShadows();
    for (const z of zones) {
      const zd = Math.hypot(z.x - me.x, z.y - me.y);
      if (zd < FIND_R && !roomAt(me.x, me.y)) found = true;
      if (zd > FLARE_R) continue;
      // a green flare smoking above it: what you spot from a distance
      { const [sx, sy] = P(z.x, z.y, 0); for (let k = 0; k < 6; k++) { const t2 = (now / 1400 + k / 6) % 1; ctx.fillStyle = `rgba(90,255,150,${0.22 * (1 - t2)})`; ctx.beginPath(); ctx.arc(sx + Math.sin(t2 * 6 + k) * 6, sy - t2 * TW * 3, 6 + t2 * 14, 0, Math.PI * 2); ctx.fill(); } }
      const pulse = 0.5 + 0.5 * Math.sin(now / 300);
      ctx.beginPath();
      for (let k = 0; k <= 32; k++) { const a = k / 32 * Math.PI * 2; const [px, py] = P(z.x + Math.cos(a) * z.r, z.y + Math.sin(a) * z.r); if (k) ctx.lineTo(px, py); else ctx.moveTo(px, py); }
      ctx.fillStyle = `rgba(60,220,120,${0.12 + 0.08 * pulse})`; ctx.fill();
      ctx.strokeStyle = `rgba(90,255,150,${0.5 + 0.4 * pulse})`; ctx.lineWidth = 2.5; ctx.stroke();
      const [fxp, fyp] = P(z.x, z.y, 0.1), g = ctx.createRadialGradient(fxp, fyp, 0, fxp, fyp, TW * 1.6);
      g.addColorStop(0, `rgba(90,255,150,${0.3 + 0.2 * pulse})`); g.addColorStop(1, "rgba(90,255,150,0)");
      ctx.fillStyle = g; ctx.fillRect(fxp - TW * 1.6, fyp - TW * 1.6, TW * 3.2, TW * 3.2);
    }
    const items: Drawn[] = [];
    for (const o of objs) if (o.w > 0.01 && o.d > 0.01 && near(o.x + o.w / 2, o.y + o.d / 2, Math.max(o.w, o.d))) {
      if (o.col === "water") continue;
      if (o.flat) continue;   // (walked on: under the sorted things)
      if (o.plate) continue;  // (part of the warehouse plate)
    const h = o.prop ? o.ph ?? RS[o.prop]![2] : (HEIGHT[o.kind] ?? 1) * (o.tall ? 2 : 1);
      items.push({ x0: o.x, y0: o.y, x1: o.x + o.w, y1: o.y + o.d, draw: () => drawObj(o, now), tall: h >= 1.25 && o.kind !== "lamp" && !(o.fade && (o.ph ?? 0) <= 3), h, key: o });
    }
    for (const s of stashes) if (near(s.x, s.y) && s.kind !== "car" && !(s.secret && !s.found)) { const b = stashBox(s), art = stashArt(s.kind, s.id), sh = art ? artSize(art)[2] : 0.6; items.push({ x0: b.x, y0: b.y, x1: b.x + b.w, y1: b.y + b.d, draw: () => drawStash(s, now), tall: sh >= 1.25 && !plateStash(s), h: sh }); }
    for (const bd of builds) if (near(bd.x, bd.y)) items.push({ x0: bd.x, y0: bd.y, x1: bd.x + bd.w, y1: bd.y + bd.d, draw: () => drawBuild(bd, now), tall: bd.solid, h: bd.solid ? 1.1 : 0.2 });
    const held = haulMe(now), hc = haul?.active && haulRoom ? [haulRoom.x + haulTile(haul.active.x), haulRoom.y + haulTile(haul.active.y)] : null, hr = hc ? haulTile(haul!.active!.kind === "lift" ? 60 : 30) : 0;
    const meItem: Drawn = hc ? { x0: Math.min(me.x - 0.2, hc[0]! - hr), y0: Math.min(me.y - 0.2, hc[1]! - hr), x1: Math.max(me.x + 0.2, hc[0]! + hr), y1: Math.max(me.y + 0.2, hc[1]! + hr), draw: () => behindLow(hc[0]!, hc[1]!, Math.max(hr * 1.4, Math.hypot(me.x - hc[0]!, me.y - hc[1]!)), held!, 0.38) }
      : { x0: me.x - 0.2, y0: me.y - 0.2, x1: me.x + 0.2, y1: me.y + 0.2, draw: () => behindPlate(me.x, me.y, () => drawMe(now), 0.38) };
    items.push(meItem);
    haulItems(items, now);
    for (const z of zs) if (near(z.x, z.y)) items.push({ x0: z.x - 0.2, y0: z.y - 0.2, x1: z.x + 0.2, y1: z.y + 0.2, draw: () => behindPlate(z.x, z.y, () => (z.guard ? drawZed(z, now) : blended(z, z.x, z.y, zedState(z, now), () => drawZed(z, now)))) });
    for (const pr of peers.values()) if (near(pr.x, pr.y)) items.push({ x0: pr.x - 0.2, y0: pr.y - 0.2, x1: pr.x + 0.2, y1: pr.y + 0.2, draw: () => behindPlate(pr.x, pr.y, () => blended(pr, pr.x, pr.y, peerState(pr, now), () => drawPeer(pr, now)), 0.2) });
    if (npc && npc.state >= 0) items.push({ x0: npc.x - 0.2, y0: npc.y - 0.2, x1: npc.x + 0.2, y1: npc.y + 0.2, draw: () => drawNpc(now) });
    const sorted = order(items);
    // what stands in front of you fades (owner: "improve the layering and what the character can see, hide building and
    // stuff so player can navigate map better"): anything tall drawn after you whose picture covers the space around
    // you (your figure and a margin each side and in front) eases down to SEE.alpha, and back up when you move on
    const [vpx, vpy] = P(me.x, me.y), vh = TW * 0.56 * 1.95, meAt = sorted.indexOf(meItem);
    const win: [number, number, number, number] = [vpx - TW * SEE.side, vpy - vh * 1.15, vpx + TW * SEE.side, vpy + TW * SEE.front];
    const seeStep = Math.min(1, (now - (seeAt || now)) / 1000 * SEE.speed); seeAt = now;
    sorted.forEach((i, n) => {
      if (!i.key) return;
      const hides = n > meAt && !!i.tall && overlapsScreen(i, win[0], win[1], win[2], win[3]);
      const a0 = seeFade.get(i.key) ?? 1, a = a0 + ((hides ? SEE.alpha : 1) - a0) * seeStep;
      if (Math.abs(a - 1) < 0.01) seeFade.delete(i.key); else seeFade.set(i.key, a);
    });
    for (const i of sorted) {
      const a = i.key ? seeFade.get(i.key) : undefined;
      if (a === undefined) { i.draw(); continue; }
      ctx.save(); ctx.globalAlpha *= a; i.draw(); ctx.restore();
    }
    // hidden behind something tall drawn after you: your outline shows through
    const after = sorted.slice(sorted.indexOf(meItem) + 1);
    const [mpx, mpy] = P(me.x, me.y), mh = TW * 0.56 * 1.95;
    const covered=after.some((i) => i.tall && overlapsScreen(i, mpx - TW * 0.2, mpy - mh, mpx + TW * 0.2, mpy));
    outlineWeight+=(Number(covered)-outlineWeight)*(1-Math.exp(-18*dt));
    if (outlineWeight>.012 && !held) {
      ctx.save(); ctx.globalAlpha = 0.38*outlineWeight; drawMe(now); ctx.restore();
      ctx.save(); ctx.globalAlpha=outlineWeight; ctx.strokeStyle = "rgba(255,210,122,.7)"; ctx.lineWidth = 2; ctx.beginPath(); ctx.ellipse(mpx, mpy, TW * 0.26, TW * 0.13, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
    }
    if (flight) flight.draw(ctx, P, TW);
    for (const j of thrown) j.flight?.draw(ctx, P, TW);
    // placing something: its outline where it would go, green if it can, red if not
    if (placing) {
      const b = placeBox();
      if (b) { const ok = placeOk(b); ft(ctx, b.x, b.y, b.x + b.w, b.y + b.d, 0.02, ok ? "rgba(93,255,154,.35)" : "rgba(255,90,78,.35)"); if (b.solid) box(ctx, { x: b.x, y: b.y, w: b.w, d: b.d, h: 1.1, top: ok ? "rgba(93,255,154,.3)" : "rgba(255,90,78,.3)", glass: true } as Thing); }
    }
    // the cars you can search: a glint over the roof, the search ring
    for (const s of stashes) if (s.kind === "car" && near(s.x, s.y)) {
      const empty = emptyStash(s), [gx, gy] = P(s.x, s.y, 1.5);
      if ((srv || waves) && searching?.st === s) { const f = Math.min(1, searching.t / SEARCH_S); ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.arc(gx, gy, 11, 0, Math.PI * 2); ctx.stroke(); ctx.strokeStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(gx, gy, 11, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke(); }
      else if (!empty && !(srv ? searched.has(s) : s.revealed)) { const gl = 0.5 + 0.5 * Math.sin(now / 250 + s.id); ctx.fillStyle = `rgba(255,230,140,${0.4 + 0.5 * gl})`; ctx.beginPath(); ctx.arc(gx, gy, 3 + gl * 2, 0, Math.PI * 2); ctx.fill(); }
    }
    // zombie mode, the last few of a wave: an arrow at the screen's edge for each one out of sight
    if (waves && wave > 0) {
      const left = zs.filter((z) => z.state !== "dead" && !z.guard);
      if (left.length > 0 && left.length <= 4 && spawnQ === 0) {
        const [mx2, my2] = P(me.x, me.y, 0.6);
        for (const z of left) {
          const [zx, zy] = P(z.x, z.y, 0.6);
          if (zx > 20 && zx < W - 20 && zy > 70 && zy < H - 20) continue;
          const a = Math.atan2(zy - my2, zx - mx2), ex = Math.cos(a), ey = Math.sin(a);
          const k = Math.min((W / 2 - 34) / Math.max(1e-3, Math.abs(ex)), (H / 2 - 54) / Math.max(1e-3, Math.abs(ey)));
          const ax = W / 2 + ex * k, ay = H / 2 + ey * k;
          ctx.save(); ctx.translate(ax, ay); ctx.rotate(a);
          ctx.fillStyle = "rgba(255,70,60,.92)"; ctx.strokeStyle = "rgba(0,0,0,.6)"; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.moveTo(14, 0); ctx.lineTo(-8, -10); ctx.lineTo(-3, 0); ctx.lineTo(-8, 10); ctx.closePath(); ctx.stroke(); ctx.fill();
          ctx.restore();
          ctx.font = "800 11px system-ui"; ctx.textAlign = "center"; ctx.fillStyle = "#ffd0cc";
          ctx.fillText(`${Math.round(Math.hypot(z.x - me.x, z.y - me.y) * 2)} m`, ax - ex * 26, ay - ey * 26 + 4);
        }
      }
    }
    // the pistol's shots: a flash at the muzzle and a thin, short streak that leaves it
    for (let i = tracers.length - 1; i >= 0; i--) {
      const tr = tracers[i]!, age = now / 1000 - tr.t;
      if (age > 0.12) { tracers.splice(i, 1); continue; }
      const hh = TW * 0.56 * 1.95, k = hh / FIG_PX, [g0x, g0y] = GUN_AT[tr.row]!, who = tr.pid ? peers.get(tr.pid) ?? { x: tr.x0, y: tr.y0 } : tr.zid ? zs.find((q) => q.id === tr.zid) ?? { x: tr.x0, y: tr.y0 } : me, [fx0, fy0] = P(who.x, who.y);   // (on the gun as they move)
      // The local rig exposes the projected barrel, including movement and recoil.
      const recoilPhase = Math.max(0, Math.min(1, age * 16 / 8));
      const remoteProne = tr.pid && peers.get(tr.pid)?.prone?.stage === "prone";
      const offset = remoteProne ? proneMuzzle(tr.row, recoilPhase)
        : tr.pid || tr.zid ? { x: g0x / FIG_PX, y: -g0y / FIG_PX }
        : fitFlash ? { x: fitFlash[0], y: fitFlash[1] }
        : ground?.stage === "prone" ? proneMuzzle(me.row, recoilPhase)
        : flashOffset(motion(now / 1000), crouch);
      const ax = fx0 + hh * offset.x, ay = fy0 + hh * offset.y;
      const ra = tr.row * Math.PI / 4, ux = Math.sin(ra), uy = Math.cos(ra) * .5;
      // the streak: thin, from the barrel to where the shot ended, at the gun's height
      const [ex0, ey0] = P(tr.x1, tr.y1), ex = ex0, ey = ey0 - g0y * k, L = Math.hypot(ex - ax, ey - ay);
      if (tr.zap && L > 4) {   // a taser's darts: a crackling blue-white line out to where they landed
        ctx.strokeStyle = `rgba(170,215,255,${0.95 * (1 - age / 0.12)})`; ctx.lineWidth = 1.6; ctx.lineCap = "round"; ctx.lineJoin = "round";
        const nx = -(ey - ay) / L, ny = (ex - ax) / L, seg = Math.max(3, Math.round(L / 9));
        ctx.beginPath(); ctx.moveTo(ax, ay);
        for (let q = 1; q < seg; q++) { const j = (Math.random() - 0.5) * TW * 0.12; ctx.lineTo(ax + (ex - ax) * q / seg + nx * j, ay + (ey - ay) * q / seg + ny * j); }
        ctx.lineTo(ex, ey); ctx.stroke();
        if (age < 0.08) { const g = ctx.createRadialGradient(ex, ey, 0, ex, ey, TW * 0.22); g.addColorStop(0, "rgba(220,240,255,.9)"); g.addColorStop(1, "rgba(90,150,255,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ex, ey, TW * 0.22, 0, Math.PI * 2); ctx.fill(); }
        continue;
      }
      if (L > 4) {
        const head = Math.min(1, age / 0.025), tail = Math.min(head, (age / 0.12) ** 0.7);   // (out from the barrel at once, then drawn in toward the hit)
        ctx.strokeStyle = `rgba(255,226,150,${0.7 * (1 - age / 0.12)})`; ctx.lineWidth = 1.2; ctx.lineCap = "round";
        ctx.beginPath(); ctx.moveTo(ax + (ex - ax) * tail, ay + (ey - ay) * tail); ctx.lineTo(ax + (ex - ax) * head, ay + (ey - ay) * head); ctx.stroke();
      }
      if (age < 0.05) { const g = ctx.createRadialGradient(ax, ay, 0, ax, ay, TW * 0.3); g.addColorStop(0, "rgba(255,240,180,.95)"); g.addColorStop(1, "rgba(255,180,60,0)"); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(ax, ay, TW * 0.3, 0, Math.PI * 2); ctx.fill(); }
    }
    // numbers that float up off a blow
    const tn = now / 1000;
    for (let i = floats.length - 1; i >= 0; i--) {
      const f = floats[i]!, age = tn - f.t;
      if (age > 0.9) { floats.splice(i, 1); continue; }
      const [fx2, fy2] = P(f.x, f.y, 2.1 + age * 1.2);
      ctx.globalAlpha = 1 - age / 0.9; ctx.font = `900 ${Math.max(13, TW * 0.22)}px system-ui`; ctx.textAlign = "center"; ctx.lineWidth = 3; ctx.strokeStyle = "rgba(0,0,0,.7)";
      ctx.strokeText(f.text, fx2, fy2); ctx.fillStyle = f.col; ctx.fillText(f.text, fx2, fy2); ctx.globalAlpha = 1;
    }
    for (const z of zones) if (Math.hypot(z.x - me.x, z.y - me.y) < FIND_R + 2) { const [lx, ly] = P(z.x, z.y, 1.9); label(lx, ly, inZone?.z === z ? `Extracting… ${Math.ceil(EXTRACT_S - inZone.t)}` : `EXTRACT · ${z.name}`, "#5dff9a"); }
    const [mx, my] = P(me.x, me.y, 0.8), dark = ctx.createRadialGradient(mx, my, TW * 2.4, mx, my, TW * 8);
    dark.addColorStop(0, "rgba(5,7,12,0)"); dark.addColorStop(1, "rgba(4,12,26,.61)");
    ctx.fillStyle = dark; ctx.fillRect(0, 0, W, H);
    // hurt: the screen's edge flashes red; low on health it stays a little red
    const ht = tn - hurtT, low = hp > 0 && hp < 35 ? 0.18 + 0.08 * Math.sin(tn * 4) : 0;
    if ((ht >= 0 && ht < 0.5) || low > 0 || hp <= 0) {
      const a = Math.max(low, ht < 0.5 ? 0.5 * (1 - ht / 0.5) : 0, hp <= 0 ? 0.45 : 0);
      const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.3, W / 2, H / 2, Math.max(W, H) * 0.7);
      g.addColorStop(0, "rgba(180,20,20,0)"); g.addColorStop(1, `rgba(180,20,20,${a})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    const fd = tn - fadeT;
    if (fd >= 0 && fd < 0.4) { ctx.fillStyle = `rgba(0,0,0,${1 - fd / 0.4})`; ctx.fillRect(0, 0, W, H); }
    drawHp(); drawMini();
    hud();
    if (srv) drawBag();
    drawCrosshair(dt);
  }

  // ---- text and marks painted on a face: "y" is the face toward the lower left (at y), "x" the one toward the lower
  // right (at x, read from its front corner); u, z in tiles along the face and up
  function onFace(face: "x" | "y", fx0: number, fy0: number, z: number, paint: (c: CanvasRenderingContext2D) => void): void {
    const o = P(fx0, fy0, z), u = face === "y" ? P(fx0 + 1, fy0, z) : P(fx0, fy0 - 1, z), v = P(fx0, fy0, z - 1);
    ctx.save(); ctx.translate(o[0], o[1]);
    ctx.transform((u[0] - o[0]) / 100, (u[1] - o[1]) / 100, (v[0] - o[0]) / 100, (v[1] - o[1]) / 100, 0, 0);
    paint(ctx); ctx.restore();
  }
  function faceText(face: "x" | "y", fx0: number, fy0: number, z: number, text: string, size: number, col: string, weight = 800): void {
    onFace(face, fx0, fy0, z, (c) => { c.font = `${weight} ${size * 100}px system-ui, sans-serif`; c.textBaseline = "top"; c.fillStyle = col; c.fillText(text, 0, 0); });
  }
  const NAMES = ["NORTHLINE", "KESTREL & CO", "HARBOR SUPPLY", "DELTA FREIGHT", "OPEN STORAGE"];
  const TAGS = ["#e0584c", "#5fd08a", "#4aa3ff", "#ffd27a", "#c77dff"];

  function drawObj(o: Obj, now: number): void {
    const T = (top: string, h: number, z = 0, extra: Partial<Thing> = {}): void => { box(ctx, { x: o.x, y: o.y, w: o.w, d: o.d, h, z, top, ...extra } as Thing); };
    const B = (x: number, y: number, w: number, d: number, h: number, z: number, top: string, side?: string, front?: string): void => {
      box(ctx, { x, y, w, d, h, z, top, ...(side ? { side } : {}), ...(front ? { front } : {}) } as Thing);
    };
    const x1 = o.x + o.w, y1 = o.y + o.d;
    const swap = o.kind === "skip" ? "city.skip" : o.kind === "barrel" ? "city.oil_barrel" : o.kind === "generator" ? "city.generator" : o.kind === "plant" ? "city.plant"
      : o.kind === "crates" && o.w < 1.2 ? "city.crates_small" : o.kind === "pallet" && o.w <= 1.3 ? "city.pallet" : null;
    if (swap && o.w >= o.d && drawObject(ctx, swap, o.x + o.w / 2, o.y + o.d / 2, { TW, TH: TW / 2, ZH: TW * 0.56 })) return;
    if (o.kind === "prop") {
      if (!o.prop) return;   // (a collider drawn by another prop)
      // a roof you walk under (the canopy) fades while you, or anyone near you, are under or behind it
      // (a building fades the same way when you are behind it: further, the taller it is)
      const reach = (o.ph ?? 0) > 3 ? (o.ph ?? 0) * 0.75 : 1.2;
      const under = o.fade && (o.ph ?? 0) <= 3 && [me, ...peers.values()].some((q) => q.x > o.x - reach && q.x < x1 + 0.3 && q.y > o.y - reach * 1.3 && q.y < y1 + 0.3);
      if (!drawObject(ctx, o.prop.includes(".") ? o.prop : `props.rs_${o.prop}`, o.x + o.w / 2, o.y + o.d / 2, { TW, TH: TW / 2, ZH: TW * 0.56 }, under ? { alpha: 0.32 } : {})) T("#6d7378", Math.min(1, o.ph ?? RS[o.prop]![2]));
      return;
    }
    switch (o.kind) {
      case "wall": {
        T("#4f4a46", 1.6, 0, { side: "#45403c", front: "#3b3734" });
        // brick courses, a coping on top, now and then a tag
        const along = o.w > o.d;
        for (let k = 1; k < 6; k++) { if (along) fy(ctx, y1 + 0.002, o.x, x1, k * 0.27, k * 0.27 + 0.02, "rgba(0,0,0,.18)"); else fx(ctx, x1 + 0.002, o.y, y1, k * 0.27, k * 0.27 + 0.02, "rgba(0,0,0,.18)"); }
        B(o.x - 0.02, o.y - 0.02, o.w + 0.04, o.d + 0.04, 0.1, 1.6, "#6a645e");
        if (o.seed % 6 === 0) {
          // a tag sprayed on it: a word, outlined, at a slant
          const col = TAGS[o.seed % TAGS.length]!, word = ["RUN", "ZED", "OD", "EXIT", "KNG", "OW", "GO"][o.seed % 7]!;
          const tag = (c: CanvasRenderingContext2D): void => { c.rotate(-0.08); c.font = `italic 900 ${Math.min(40, Math.floor(110 / word.length))}px system-ui, sans-serif`; c.textBaseline = "top"; c.lineWidth = 7; c.strokeStyle = "rgba(10,10,12,.85)"; c.strokeText(word, 0, 6); c.fillStyle = col; c.fillText(word, 0, 6); };
          if (along) onFace("y", o.x + 0.12, y1 + 0.003, 1.3, tag); else onFace("x", x1 + 0.003, y1 - 0.45, 1.3, tag);
        }
        return;
      }
      case "fence": {
        T("#55595f", 0.35);
        const along = o.w > o.d, a = along ? o.x : o.y, c = along ? o.y + o.d / 2 : o.x + o.w / 2;
        const p = (u: number, z: number): [number, number] => (along ? P(u, c, z) : P(c, u, z));
        // the mesh (diamonds), the post, rails top and bottom, barbed wire on top
        ctx.strokeStyle = "rgba(170,180,190,.32)"; ctx.lineWidth = 1;
        for (let k = 0; k < 4; k++) {
          ctx.beginPath();
          const [ax, ay] = p(a + k * 0.25, 0.35), [bx, by] = p(a + k * 0.25 + 0.25, 2.0), [cx, cy] = p(a + k * 0.25 + 0.25, 0.35), [dx, dy] = p(a + k * 0.25, 2.0);
          ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.moveTo(cx, cy); ctx.lineTo(dx, dy); ctx.stroke();
        }
        cyl(ctx, ...(along ? [a, c] : [c, a]) as [number, number], 0.045, 0, 2.15, "#7c8288");
        line(ctx, [p(a, 2.0), p(a + 1, 2.0)], "#8a9096", 1.6); line(ctx, [p(a, 0.38), p(a + 1, 0.38)], "#6d7378", 1.2);
        ctx.strokeStyle = "rgba(190,195,200,.55)"; ctx.lineWidth = 1; ctx.beginPath();
        for (let k = 0; k <= 8; k++) { const [qx, qy] = p(a + k / 8, 2.12 + (k % 2) * 0.08); if (k) ctx.lineTo(qx, qy); else ctx.moveTo(qx, qy); }
        ctx.stroke();
        return;
      }
      case "warehouse": {
        const col = o.col ?? "#5d6670";
        T(col, 3.2);
        // corrugated cladding on both faces
        for (let u = o.x + 0.25; u < x1; u += 0.25) fy(ctx, y1 + 0.001, u, u + 0.03, 0.3, 3.1, "rgba(0,0,0,.09)");
        for (let u = o.y + 0.25; u < y1; u += 0.25) fx(ctx, x1 + 0.001, u, u + 0.03, 0.3, 3.1, "rgba(0,0,0,.11)");
        fy(ctx, y1 + 0.002, o.x, x1, 0, 0.3, "#3a3d42"); fx(ctx, x1 + 0.002, o.y, y1, 0, 0.3, "#34373c");   // a concrete plinth
        // the roller door: its frame, slats, a hazard strip at its foot
        const d0 = o.x + o.w * 0.3, d1 = o.x + o.w * 0.7;
        fy(ctx, y1 + 0.002, d0 - 0.08, d1 + 0.08, 0, 2.15, "#2a2d31");
        fy(ctx, y1 + 0.003, d0, d1, 0, 2, "#4a4f56");
        for (let k = 1; k < 10; k++) fy(ctx, y1 + 0.004, d0, d1, k * 0.2, k * 0.2 + 0.025, "#373b41");
        for (let k = 0; k < 8; k++) fy(ctx, y1 + 0.005, d0 + k * (d1 - d0) / 8, d0 + (k + 0.5) * (d1 - d0) / 8, 0, 0.12, k % 2 ? "#1d1f22" : "#e8b23a");
        // a side door with its lit lamp, a sign board with the firm's name
        fy(ctx, y1 + 0.003, o.x + o.w * 0.08, o.x + o.w * 0.08 + 0.7, 0, 1.6, "#2f3a48");
        fy(ctx, y1 + 0.004, o.x + o.w * 0.08 + 0.55, o.x + o.w * 0.08 + 0.62, 0.75, 0.85, "#c9ccd0");
        fy(ctx, y1 + 0.004, o.x + o.w * 0.08 + 0.15, o.x + o.w * 0.08 + 0.55, 1.85, 1.95, "#ffe6a8");
        const sw = Math.min(o.w * 0.5, 3.4), s0 = o.x + (o.w - sw) / 2;
        fy(ctx, y1 + 0.004, s0, s0 + sw, 2.35, 2.85, "#1d2330");
        faceText("y", s0 + 0.12, y1 + 0.005, 2.78, NAMES[o.seed % NAMES.length]!, 0.3, "#e8dcc0");
        // Weather stripping, light catching the top lip of each slat, small panes.
        for (let k=1;k<10;k++) fy(ctx,y1,d0,d1,k*0.2+0.026,k*0.2+0.043,"#8797a3");
        for (let i=0;i<3;i++) {
          const lo=d0+(d1-d0)*(0.065+i*0.305), hi=lo+(d1-d0)*0.256;
          fy(ctx,y1,lo,hi,1.46,1.7,"#172334"); fy(ctx,y1,lo+0.035,hi-0.035,1.5,1.66,"#adcdda");
          fy(ctx,y1,lo+0.035,hi-0.035,1.605,1.66,"#dbedf4");
        }
        const [dx,dy]=P((d0+d1)/2,y1,2.18);
        fy(ctx,y1,d0+0.15,d1-0.15,2.1,2.24,"#132232");
        fy(ctx,y1,d0+0.22,d1-0.22,2.13,2.19,"#fff5d0");
        pool(ctx,dx,dy,TW*1.03,TW*0.7,"255,233,170",0.18);
        // windows high on the right face, a downpipe at the corner
        for (let k = 0; k < Math.floor(o.d / 1.6); k++) fx(ctx, x1 + 0.003, o.y + 0.5 + k * 1.6, o.y + 1.4 + k * 1.6, 2.2, 2.7, (o.seed + k) % 3 ? "#1d2330" : "#ffd98a");
        fx(ctx, x1 + 0.004, y1 - 0.18, y1 - 0.1, 0, 3.2, "#2c2f34");
        // the roof: a parapet, skylights and vents
        B(o.x, o.y, o.w, 0.1, 0.18, 3.2, shadeCol(col)); B(o.x, y1 - 0.1, o.w, 0.1, 0.18, 3.2, shadeCol(col));
        B(o.x, o.y, 0.1, o.d, 0.18, 3.2, shadeCol(col)); B(x1 - 0.1, o.y, 0.1, o.d, 0.18, 3.2, shadeCol(col));
        for (let k = 0; k < Math.floor(o.w / 2); k++) ft(ctx, o.x + 0.6 + k * 2, o.y + 0.8, o.x + 1.4 + k * 2, y1 - 0.8, 3.205, "rgba(140,170,200,.22)");
        B(o.x + o.w - 1.4, o.y + 0.6, 0.7, 0.7, 0.35, 3.2, "#7c8288"); cyl(ctx, o.x + 1.1, y1 - 1, 0.22, 3.2, 3.55, "#8a9096");
        return;
      }
      case "container": {
        const col = o.col ?? "#a33a2c", along = o.w > o.d, levels = o.tall ? 2 : 1;
        for (let lv = 0; lv < levels; lv++) {
          const z = lv * 1.3, c = lv ? shadeCol(col) : col;
          B(o.x, o.y, o.w, o.d, 1.3, z, c);
          // Closely spaced pressed ribs catch the same light on roof and wall.
          for (let k=1;k<16;k++) {
            const a=o.x+k*o.w/16, b=o.y+k*o.d/16;
            if (along) {
              ft(ctx,a,o.y+0.08,a+0.042,y1-0.08,z+1.301,"rgba(6,14,30,.22)");
              ft(ctx,a+0.042,o.y+0.08,a+0.07,y1-0.08,z+1.301,"rgba(255,240,209,.23)");
              fy(ctx,y1,a+0.04,a+0.068,z+0.08,z+1.2,"rgba(255,236,214,.18)");
            } else {
              ft(ctx,o.x+0.08,b,x1-0.08,b+0.042,z+1.301,"rgba(6,14,30,.22)");
              ft(ctx,o.x+0.08,b+0.042,x1-0.08,b+0.07,z+1.301,"rgba(255,240,209,.23)");
              fx(ctx,x1,b+0.04,b+0.068,z+0.08,z+1.2,"rgba(255,236,214,.18)");
            }
          }
          // corrugation, a rail along the top, the doors at the end with their lock bars, its number
          for (let k = 1; k < 16; k++) {
            if (along) fy(ctx, y1 + 0.001, o.x + k * o.w / 16, o.x + k * o.w / 16 + 0.04, z + 0.08, z + 1.22, "rgba(0,0,0,.16)");
            else fx(ctx, x1 + 0.001, o.y + k * o.d / 16, o.y + k * o.d / 16 + 0.04, z + 0.08, z + 1.22, "rgba(0,0,0,.18)");
          }
          if (along) {
            fy(ctx, y1 + 0.002, o.x, x1, z + 1.2, z + 1.3, "rgba(0,0,0,.25)");
            fx(ctx, x1 + 0.002, o.y + 0.05, y1 - 0.05, z + 0.05, z + 1.25, "rgba(0,0,0,.12)");
            for (const f of [0.3, 0.45, 0.6, 0.75]) fx(ctx, x1 + 0.003, o.y + o.d * f, o.y + o.d * f + 0.03, z + 0.1, z + 1.2, "#2a2a2a");
            fx(ctx, x1 + 0.003, o.y + o.d * 0.5 - 0.01, o.y + o.d * 0.5 + 0.01, z + 0.05, z + 1.25, "rgba(0,0,0,.4)");
            faceText("y", o.x + 0.3, y1 + 0.004, z + 1.1, `OWCU ${1000 + (o.seed * 37) % 9000}`, 0.2, "rgba(255,255,255,.55)", 700);
          } else {
            fx(ctx, x1 + 0.002, o.y, y1, z + 1.2, z + 1.3, "rgba(0,0,0,.25)");
            for (const f of [0.3, 0.45, 0.6, 0.75]) fy(ctx, y1 + 0.003, o.x + o.w * f, o.x + o.w * f + 0.03, z + 0.1, z + 1.2, "#2a2a2a");
            faceText("x", x1 + 0.004, y1 - 0.3, z + 1.1, `OWCU ${1000 + (o.seed * 37) % 9000}`, 0.2, "rgba(255,255,255,.55)", 700);
          }
          for (const u of [o.x,x1-0.12]) for(const v of [o.y,y1-0.12]) {
            ft(ctx,u,v,u+0.12,v+0.12,z+1.302,"#84837d");
            disc(ctx,u+0.06,v+0.06,z+1.303,0.042,"#232c38");
          }
          for (const f of [0.3,0.45,0.6,0.75]) {
            const a=o.x+o.w*f, b=o.y+o.d*f;
            if (along) fx(ctx,x1,b+0.013,b+0.04,z+0.11,z+1.19,"#b9b5a7");
            else fy(ctx,y1,a+0.013,a+0.04,z+0.11,z+1.19,"#b9b5a7");
          }
        }
        // one you can walk into: its doors stand open, a dim light inside
        if (o.enter) {
          if (along) { fx(ctx, x1 + 0.005, o.y + 0.08, y1 - 0.08, 0.06, 1.18, "#0d0e10"); fx(ctx, x1 + 0.006, o.y + 0.25, o.y + 0.45, 0.06, 0.5, "rgba(255,210,140,.18)"); }
          else { fy(ctx, y1 + 0.005, o.x + 0.08, x1 - 0.08, 0.06, 1.18, "#0d0e10"); fy(ctx, y1 + 0.006, o.x + 0.25, o.x + 0.5, 0.06, 0.5, "rgba(255,210,140,.18)"); }
        }
        return;
      }
      case "car": if (!o.car) o.car = pickCar(o.w > o.d ? "lr" : "ll", o.seed * 13);   // (the pictures load after the yard is laid out)
        if (!o.car || !drawCar(ctx, o.car, o.x, o.y, o.x + o.w, o.y + o.d)) T("#6d7378", 0.8); return;
      case "crates": {
        const crate = (x: number, y: number, w: number, d: number, h: number, z: number, c: string): void => {
          B(x, y, w, d, h, z, c);
          for (let k = 1; k < 3; k++) { fy(ctx, y + d + 0.002, x, x + w, z + k * h / 3, z + k * h / 3 + 0.02, "rgba(0,0,0,.25)"); fx(ctx, x + w + 0.002, y, y + d, z + k * h / 3, z + k * h / 3 + 0.02, "rgba(0,0,0,.25)"); }
          onFace("y", x, y + d + 0.003, z + h, (cx) => { cx.strokeStyle = "rgba(60,35,15,.55)"; cx.lineWidth = 5; cx.beginPath(); cx.moveTo(4, 4); cx.lineTo(w * 100 - 4, h * 100 - 4); cx.stroke(); });
          fy(ctx, y + d + 0.003, x, x + 0.05, z, z + h, "rgba(0,0,0,.25)"); fy(ctx, y + d + 0.003, x + w - 0.05, x + w, z, z + h, "rgba(0,0,0,.25)");
        };
        crate(o.x, o.y, o.w, o.d, 0.7, 0, "#b98a52"); crate(o.x + 0.12, o.y + 0.12, o.w - 0.25, o.d - 0.25, 0.5, 0.7, "#c79a60");
        return;
      }
      case "barrel": {
        const cx = o.x + o.w / 2, cy = o.y + o.d / 2, rr = o.w / 2, c = o.seed % 3 === 0 ? "#3f7a4a" : o.seed % 2 ? "#2f6b8f" : "#a33a2c";
        cyl(ctx, cx, cy, rr, 0, 0.9, c);
        for (const z of [0.22, 0.62]) cyl(ctx, cx, cy, rr + 0.008, z, z + 0.05, "rgba(0,0,0,.35)");
        disc(ctx, cx, cy, 0.9, rr, shadeCol(c)); disc(ctx, cx, cy, 0.901, rr * 0.82, c); disc(ctx, cx + rr * 0.4, cy, 0.902, rr * 0.12, "#2a2a2a");
        return;
      }
      case "tyres": for (let k = 0; k < 4; k++) { cyl(ctx, o.x + o.w / 2, o.y + o.d / 2, o.w / 2, k * 0.22, k * 0.22 + 0.2, "#1e1f22"); cyl(ctx, o.x + o.w / 2, o.y + o.d / 2, o.w / 2 + 0.005, k * 0.22 + 0.08, k * 0.22 + 0.11, "#2c2d31"); disc(ctx, o.x + o.w / 2, o.y + o.d / 2, k * 0.22 + 0.2, o.w / 4, "#0d0e10"); } return;
      case "drums": for (let k = 0; k < 2; k++) {
        const cx = o.x + 0.35 + k * 0.7, cy = o.y + 0.4;
        cyl(ctx, cx, cy, 0.3, 0, 0.85, "#c08a2c"); cyl(ctx, cx, cy, 0.305, 0.3, 0.34, "rgba(0,0,0,.3)"); disc(ctx, cx, cy, 0.85, 0.3, "#d8a03c");
        onFace("y", cx - 0.12, cy + 0.31, 0.62, (c) => { c.fillStyle = "#1d1f22"; c.beginPath(); c.moveTo(12, 0); c.lineTo(24, 12); c.lineTo(12, 24); c.lineTo(0, 12); c.closePath(); c.fill(); c.fillStyle = "#e8b23a"; c.font = "900 16px system-ui"; c.fillText("!", 9, 4); });
      } return;
      case "pallet": {
        B(o.x, o.y, o.w, o.d, 0.15, 0, "#a07a4a");
        for (let k = 0; k < 3; k++) fy(ctx, y1 + 0.002, o.x + 0.1 + k * (o.w - 0.3) / 2, o.x + 0.2 + k * (o.w - 0.3) / 2, 0.02, 0.1, "#3a2a1a");
        B(o.x + 0.15, o.y + 0.15, o.w - 0.3, o.d - 0.3, 0.6, 0.15, "#d6d1c4");
        // cling film: a sheen and the straps
        fy(ctx, y1 - 0.15 + 0.003, o.x + 0.25, o.x + 0.4, 0.2, 0.7, "rgba(255,255,255,.18)");
        fy(ctx, y1 - 0.15 + 0.003, o.x + o.w / 2 - 0.03, o.x + o.w / 2 + 0.03, 0.15, 0.75, "#2a6b8f"); fx(ctx, x1 - 0.15 + 0.003, o.y + o.d / 2 - 0.03, o.y + o.d / 2 + 0.03, 0.15, 0.75, "#2a6b8f");
        return;
      }
      case "skip": {
        B(o.x, o.y, o.w, o.d, 0.9, 0, "#2c2c2c", "#d9a62c", "#c0911f");
        B(o.x - 0.04, o.y - 0.04, o.w + 0.08, o.d + 0.08, 0.08, 0.9, "#b8861c");
        ft(ctx, o.x + 0.1, o.y + 0.1, x1 - 0.1, y1 - 0.1, 0.92, "#1a1a1a");
        B(o.x + 0.3, o.y + 0.25, 0.5, 0.4, 0.2, 0.85, "#6b4a2a"); B(o.x + 1.0, o.y + 0.5, 0.6, 0.3, 0.15, 0.85, "#7c8288");
        faceText("y", o.x + 0.3, y1 + 0.004, 0.62, "SKIP HIRE", 0.2, "#1d1f22");
        return;
      }
      case "forklift": {
        const x=o.x, y=o.y;
        // Low carriage, visible tyres and a cutaway cab behind the lift rails.
        for (const u of [x+0.14,x1-0.26]) {
          B(u,y-0.02,0.12,0.74,0.046,0.09,"#87959d");
          B(u,y+0.43,0.1,0.14,1.92,0.08,"#38434e");
          fx(ctx,u+0.1,y+0.47,y+0.51,0.19,1.96,"#97a3a7");
        }
        for (const h of [0.2,0.42,1.89]) B(x+0.21,y+0.45,o.w-0.42,0.11,0.085,h,"#505965");
        B(x,y+0.55,o.w,o.d-0.55,0.56,0.2,"#e9ab24","#d48716","#c48412");
        B(x+0.02,y1-0.38,o.w-0.04,0.39,0.24,0.76,"#f0b228");
        B(x+0.09,y+0.76,o.w-0.18,1.12,0.09,0.74,"#202e3b");
        B(x+0.32,y+1.21,o.w-0.64,0.48,0.12,0.84,"#354554");
        B(x+0.32,y+1.62,o.w-0.64,0.1,0.36,0.94,"#23303d");
        cyl(ctx,x+0.59,y+0.92,0.035,0.83,1.1,"#293342");
        disc(ctx,x+0.59,y+0.92,1.11,0.19,"#192633");
        for (const u of [x+0.08,x1-0.14]) for (const v of [y+0.93,y1-0.3])
          B(u,v,0.068,0.068,0.93,0.76,"#394958");
        B(x+0.03,y+0.83,o.w-0.06,1.2,0.085,1.64,"#364452");
        for (let i=0;i<5;i++) ft(ctx,x+0.13,y+0.97+i*0.18,x1-0.1,y+1.06+i*0.18,1.73,"#20303d");
        for (const v of [y+0.86,y+1.85]) {
          onFace("x",x1+0.012,v,0.25,c=>{
            for (const [r,col] of [[26,"#111820"],[19,"#2d3744"],[13,"#849097"],[8,"#d59721"],[4,"#24303c"]] as const) {
              c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.fillStyle=col; c.fill();
            }
          });
        }
        fy(ctx,y1,x+0.12,x1-0.12,0.25,0.42,"#273644");
        for(let i=0;i<5;i++) fy(ctx,y1,x+0.24,x1-0.24,0.45+i*0.055,0.48+i*0.055,"#283338");
        for (const u of [x+0.1,x1-0.27]) fy(ctx,y1+0.012,u,u+0.17,0.81,0.91,"#a52d21");
        const [bx, by] = P(o.x + o.w / 2, o.y + 1.65, 1.72), fl = (Math.sin(now / 160) + 1) / 2;
        ctx.fillStyle = `rgba(255,150,40,${0.5 + fl * 0.5})`; ctx.beginPath(); ctx.arc(bx, by, 3, 0, Math.PI * 2); ctx.fill();
        return;
      }
      case "office": {
        T("#4b5563", 4.2);
        const lit = (k: number): string => ((o.seed * 31 + k * 17) % 7 < 3 ? "#ffd98a" : "#1d2330");
        // floors: a band between them; windows with frames; a glass lobby with a canopy
        for (let fl = 1; fl < 4; fl++) { fy(ctx, y1 + 0.001, o.x, x1, fl * 1.2 + 0.25, fl * 1.2 + 0.32, "#3d4550"); fx(ctx, x1 + 0.001, o.y, y1, fl * 1.2 + 0.25, fl * 1.2 + 0.32, "#363d47"); }
        for (let fl = 0; fl < 3; fl++) for (let k = 0; k < 6; k++) { if (fl === 0 && (k === 2 || k === 3)) continue; fy(ctx, y1 + 0.002, o.x + 0.35 + k * 1.25, o.x + 1.2 + k * 1.25, 0.55 + fl * 1.2, 1.35 + fl * 1.2, "#2a3038"); fy(ctx, y1 + 0.003, o.x + 0.4 + k * 1.25, o.x + 1.15 + k * 1.25, 0.6 + fl * 1.2, 1.3 + fl * 1.2, lit(fl * 6 + k)); }
        for (let fl = 0; fl < 3; fl++) for (let k = 0; k < 4; k++) { fx(ctx, x1 + 0.002, o.y + 0.35 + k * 1.4, o.y + 1.25 + k * 1.4, 0.55 + fl * 1.2, 1.35 + fl * 1.2, "#2a3038"); fx(ctx, x1 + 0.003, o.y + 0.4 + k * 1.4, o.y + 1.2 + k * 1.4, 0.6 + fl * 1.2, 1.3 + fl * 1.2, lit(fl * 4 + k + 40)); }
        fy(ctx, y1 + 0.003, o.x + 2.85, o.x + 5.1, 0, 1.3, "#7fb8d8"); fy(ctx, y1 + 0.004, o.x + 3.95, o.x + 4.0, 0, 1.3, "#2a3038");
        B(o.x + 2.6, y1, 2.8, 0.9, 0.1, 1.45, "#2f3640");
        cyl(ctx, o.x + 2.75, y1 + 0.8, 0.05, 0, 1.45, "#9aa0a6"); cyl(ctx, o.x + 5.25, y1 + 0.8, 0.05, 0, 1.45, "#9aa0a6");
        faceText("y", o.x + 2.75, y1 + 0.905, 1.53, "OPEN DISTRICT LOGISTICS", 0.13, "#ffd27a");
        // the roof: parapet, plant with fans, an antenna with a red light
        B(o.x, o.y, o.w, 0.12, 0.2, 4.2, "#5a6472"); B(o.x, y1 - 0.12, o.w, 0.12, 0.2, 4.2, "#5a6472"); B(o.x, o.y, 0.12, o.d, 0.2, 4.2, "#5a6472"); B(x1 - 0.12, o.y, 0.12, o.d, 0.2, 4.2, "#5a6472");
        for (const [ax, ay, aw, ad] of [[1, 1, 1.2, 1], [4.5, 2.5, 1.6, 1.2], [2.2, 3.6, 1, 1]] as Array<[number, number, number, number]>) {
          B(o.x + ax, o.y + ay, aw, ad, 0.5, 4.2, "#8a8f96"); disc(ctx, o.x + ax + aw / 2, o.y + ad / 2 + ay, 4.71, Math.min(aw, ad) * 0.35, "#3a3d42");
          const sp = now / 200 + ax; line(ctx, [P(o.x + ax + aw / 2 + Math.cos(sp) * 0.3, o.y + ay + ad / 2 + Math.sin(sp) * 0.3, 4.72), P(o.x + ax + aw / 2 - Math.cos(sp) * 0.3, o.y + ay + ad / 2 - Math.sin(sp) * 0.3, 4.72)], "#6d7378", 2);
        }
        cyl(ctx, x1 - 1, o.y + 1, 0.03, 4.2, 6, "#9aa0a6");
        const [ax2, ay2] = P(x1 - 1, o.y + 1, 6), bl = Math.sin(now / 400) > 0.6;
        if (bl) { ctx.fillStyle = "rgba(255,60,50,.95)"; ctx.beginPath(); ctx.arc(ax2, ay2, 3.5, 0, Math.PI * 2); ctx.fill(); }
        return;
      }
      case "tank": {
        const cx = o.x + o.w / 2, cy = o.y + o.d / 2, rr = o.w / 2;
        // a concrete base, the drum, bands, a domed top, a ladder, pipes and a hazard diamond
        cyl(ctx, cx, cy, rr + 0.15, 0, 0.2, "#5a5e64");
        cyl(ctx, cx, cy, rr, 0.2, 2.8, "#c9ccd0");
        for (const z of [0.9, 1.6, 2.3]) cyl(ctx, cx, cy, rr + 0.01, z, z + 0.06, "#9aa0a6");
        disc(ctx, cx, cy, 2.8, rr, "#dadde0"); disc(ctx, cx, cy, 2.95, rr * 0.6, "#e4e6e8"); disc(ctx, cx, cy, 3.02, rr * 0.18, "#9aa0a6");
        const lx = cx + rr * 0.72, ly = cy + rr * 0.7;
        line(ctx, [P(lx - 0.1, ly, 0.2), P(lx - 0.1, ly, 2.95)], "#5a5e64", 1.5); line(ctx, [P(lx + 0.1, ly - 0.05, 0.2), P(lx + 0.1, ly - 0.05, 2.95)], "#5a5e64", 1.5);
        for (let z = 0.4; z < 2.9; z += 0.25) line(ctx, [P(lx - 0.1, ly, z), P(lx + 0.1, ly - 0.05, z)], "#5a5e64", 1.2);
        line(ctx, [P(cx - rr * 0.2, cy + rr, 0.5), P(cx - rr * 0.2, cy + rr + 0.6, 0.5), P(cx - rr * 0.2, cy + rr + 0.6, 0)], "#6d7378", 3);
        onFace("y", cx - 0.35, cy + rr + 0.02, 2.1, (c) => { c.fillStyle = "#fff"; c.beginPath(); c.moveTo(20, 0); c.lineTo(40, 20); c.lineTo(20, 40); c.lineTo(0, 20); c.closePath(); c.fill(); c.strokeStyle = "#c0392b"; c.lineWidth = 4; c.stroke(); c.fillStyle = "#c0392b"; c.font = "900 22px system-ui"; c.fillText("3", 13, 9); });
        faceText("y", cx - 0.5, cy + rr + 0.02, 1.4, "DIESEL", 0.28, "#b33a2c", 900);
        return;
      }
      case "boxcar": {
        // two bogies (wheels on the rails), the frame, the body with its ribs and sliding door, a ladder, its mark
        for (const bx of [o.x + 0.5, x1 - 1.5]) { B(bx, o.y + 0.15, 1, o.d - 0.3, 0.25, 0.05, "#1d1f22"); for (const wx of [bx + 0.2, bx + 0.8]) disc(ctx, wx, y1 - 0.15, 0.15, 0.13, "#2a2a2a"); }
        B(o.x - 0.15, o.y + 0.1, o.w + 0.3, o.d - 0.2, 0.08, 0.3, "#1d1f22");
        B(o.x, o.y, o.w, o.d, 1.5, 0.38, "#7a3b2a", "#6b3324", "#5c2c1f");
        for (let k = 1; k < 12; k++) fy(ctx, y1 + 0.002, o.x + k * o.w / 12, o.x + k * o.w / 12 + 0.04, 0.42, 1.84, "rgba(0,0,0,.22)");
        fy(ctx, y1 + 0.003, o.x + o.w * 0.38, o.x + o.w * 0.62, 0.42, 1.8, "#4a2219"); fy(ctx, y1 + 0.004, o.x + o.w * 0.37, o.x + o.w * 0.63, 1.8, 1.84, "#2a2a2a");
        faceText("y", o.x + 0.25, y1 + 0.004, 1.7, "OW RAIL 4120", 0.2, "rgba(255,255,255,.6)");
        for (let z = 0.5; z < 1.8; z += 0.22) fx(ctx, x1 + 0.003, o.y + 0.15, o.y + 0.45, z, z + 0.03, "#2a2a2a");
        B(x1, o.y + o.d / 2 - 0.08, 0.2, 0.16, 0.12, 0.4, "#2a2a2a");
        return;
      }
      case "dock": {
        T("#5a5e64", 0.9);
        fy(ctx, y1 + 0.002, o.x, x1, 0.72, 0.9, "#e8b23a");
        for (let k = 1; k < 9; k++) fy(ctx, y1 + 0.003, o.x + k - 0.12, o.x + k + 0.12, 0.1, 0.6, "#1d1f22");
        for (let k = 0; k < 3; k++) ft(ctx, o.x + 0.6 + k * 3, o.y + 0.1, o.x + 2.2 + k * 3, y1 - 0.1, 0.901, "#4a4e54");   // dock levellers
        return;
      }
      case "generator": {
        B(o.x, o.y, o.w, o.d, 1, 0, "#5f7a4a", "#4f6a3c", "#435a33");
        for (let k = 0; k < 4; k++) fy(ctx, y1 + 0.002, o.x + 0.2, x1 - 0.2, 0.25 + k * 0.18, 0.3 + k * 0.18, "#2c3a24");
        disc(ctx, o.x + 0.3, o.y + 0.3, 1.01, 0.08, "#2a2a2a"); cyl(ctx, o.x + 0.3, o.y + 0.3, 0.06, 1, 1.5, "#3a3d42");
        fx(ctx, x1 + 0.003, o.y + 0.2, o.y + 0.5, 0.5, 0.75, "#1d1f22"); fx(ctx, x1 + 0.004, o.y + 0.25, o.y + 0.32, 0.6, 0.66, Math.sin(now / 300) > 0 ? "#5fd08a" : "#2a4a32");
        line(ctx, [P(x1, o.y + 0.7, 0.3), P(x1 + 0.6, o.y + 0.9, 0), P(x1 + 1.4, o.y + 0.6, 0)], "#1a1a1a", 2);
        return;
      }
      case "shed": {
        T("#3f4a5a", 2.2);
        fy(ctx, y1 + 0.002, o.x + 0.2, o.x + 1.05, 1.0, 1.75, "#2a3038"); fy(ctx, y1 + 0.003, o.x + 0.25, o.x + 1.0, 1.05, 1.7, "#ffd98a");
        fx(ctx, x1 + 0.002, o.y + 0.3, o.y + 1.2, 0, 1.6, "#2a3340"); fx(ctx, x1 + 0.003, o.y + 1.05, o.y + 1.12, 0.75, 0.85, "#c9ccd0");
        B(o.x - 0.1, o.y - 0.1, o.w + 0.2, o.d + 0.2, 0.12, 2.2, "#2a2f37");
        faceText("y", o.x + 0.2, y1 + 0.004, 0.85, "SECURITY", 0.18, "#e8dcc0");
        // the gate's barrier arm, raised, striped
        const bx = x1 + 0.2, by = y1 - 0.2;
        cyl(ctx, bx, by, 0.09, 0, 1, "#d6d1c4");
        for (let k = 0; k < 6; k++) line(ctx, [P(bx + k * 0.4, by, 1 + k * 0.22), P(bx + (k + 1) * 0.4, by, 1 + (k + 1) * 0.22)], k % 2 ? "#e8e8e8" : "#c0392b", 4);
        return;
      }
      case "bollard": cyl(ctx, o.x + o.w / 2, o.y + o.d / 2, 0.11, 0, 0.8, "#d9a62c"); cyl(ctx, o.x + o.w / 2, o.y + o.d / 2, 0.115, 0.55, 0.65, "#1d1f22"); disc(ctx, o.x + o.w / 2, o.y + o.d / 2, 0.8, 0.11, "#e8b23a"); return;
      case "kiosk": {
        // Shop van. The cab has its own roofline and the counter recess has a
        // shaded interior so the lit hatch reads clearly against concrete.
        const x=o.x, y=o.y, cab=x1-0.76;
        B(x+0.05,y+0.035,o.w-0.1,o.d-0.07,0.22,0.22,"#1b2935");
        B(x,y,cab-x,o.d,1.38,0.36,"#dbe1df","#e0d9c6","#839198");
        B(cab,y+0.05,0.76,o.d-0.1,1.02,0.36,"#477698","#356583","#294c6b");
        B(cab-0.025,y+0.025,0.805,o.d-0.05,0.06,1.38,"#527b9b");
        fx(ctx,x1,y+0.135,y1-0.135,0.825,1.31,"#14283b");
        fx(ctx,x1,y+0.18,y1-0.18,0.885,1.265,"#6289a1");
        fx(ctx,x1,y+0.18,y1-0.18,1.17,1.265,"#95bed1");
        fy(ctx,y1-0.05,cab+0.085,x1-0.085,0.82,1.31,"#15293b");
        fy(ctx,y1-0.05,cab+0.125,x1-0.125,0.875,1.265,"#6a9bb4");
        fy(ctx,y1-0.05,cab+0.125,x1-0.125,1.16,1.265,"#9dc1d1");
        fy(ctx,y1-0.05,cab+0.11,cab+0.26,0.72,0.765,"#14283b");
        for(let i=0; i<3; i++) fx(ctx,x1,y+0.44,y1-0.44,0.46+i*0.085,0.516+i*0.085,"#132333");
        for(const u of [y+0.15,y1-0.35]) {
          fx(ctx,x1,u,u+0.2,0.55,0.71,"#fbdfa0"); fx(ctx,x1,u,u+0.2,0.49,0.54,"#ee952e");
        }
        B(x1-0.02,y,0.1,o.d,0.13,0.26,"#485a6b");
        fy(ctx,y1,x,cab,0.44,0.57,"#bc4b38");
        for (const wx of [x+0.4,x1-0.38]) {
          onFace("y",wx,y1+0.02,0.23,c=>{
            for(const [r,col] of [[24,"#151d26"],[17,"#303e4c"],[12,"#92a0a6"],[6,"#3e505f"]] as const) {
              c.beginPath(); c.arc(0,0,r,0,Math.PI*2); c.fillStyle=col; c.fill();
            }
          });
        }
        B(x+0.35,y+0.35,0.59,0.61,0.07,1.74,"#8798a0");
        for (let i=0;i<5;i++) ft(ctx,x+0.41+i*0.1,y+0.43,x+0.465+i*0.1,y+0.88,1.815,"#344658");
        fy(ctx,y1,x+0.2,x+1.6,0.75,1.53,"#152230");
        fy(ctx,y1,x+0.25,x+1.55,0.8,1.46,"#63432f");
        for (let j=0;j<2;j++) {
          const shelf=0.81+j*0.29;
          fy(ctx,y1,x+0.26,x+1.54,shelf,shelf+0.036,"#ce9f66");
          for(let i=0;i<6;i++) {
            const u=x+0.31+i*0.206, h=0.155+0.06*((i+j)%2);
            fy(ctx,y1,u,u+0.135,shelf+0.036,shelf+h,["#a66437","#819e82","#bc5039","#8499b1"][(i+j)%4]!);
            fy(ctx,y1,u+0.02,u+0.115,shelf+0.09,shelf+0.123,"#efd5a6");
          }
        }
        fy(ctx,y1,x+0.28,x+1.52,1.38,1.43,"#fff5c4");
        B(x+0.15,y1,1.5,0.35,0.065,0.75,"#b99262");
        B(x+0.15,y1,1.5,0.47,0.06,1.6,"#b83b32");
        // the sign board under the awning, and its name centred on it, sized to fit inside the board (owner: "fix the text
        // on supplies truck": the letters ran off the bottom of a board shorter than they were)
        fy(ctx,y1+0.47,x+0.15,x+1.65,1.33,1.61,"#8f2924");
        fy(ctx,y1+0.471,x+0.19,x+1.61,1.355,1.585,"#a5332c");
        onFace("y",x+0.15,y1+0.473,1.61,(c)=>{
          const bw=150, bh=28;   // the board, in the face's units (100 a tile): 1.5 wide, 0.28 high
          c.font="900 100px system-ui, sans-serif"; c.textAlign="center"; c.textBaseline="middle";
          const m=c.measureText("SUPPLIES"), k=Math.min((bw*0.84)/m.width,(bh*0.68)/72);
          c.translate(bw/2,bh/2); c.scale(k,k);
          c.fillStyle="rgba(60,10,8,.55)"; c.fillText("SUPPLIES",3,5);
          c.fillStyle="#fff5e7"; c.fillText("SUPPLIES",0,0);
        });
        const [lx,ly]=P(x+0.94,y1+0.22,1.13);
        pool(ctx,lx,ly,TW*0.74,TW*0.53,"255,199,115",0.34);
        return;
      }
      case "iwall": {
        // inside walls: tall at the back, a low sill at the front so you see in
        const h = o.low ? 0.3 : 2.6, col = o.col ?? "#5d6670";
        T(col, h, 0, { side: shadeCol(col), front: shadeCol(shadeCol(col)) });
        if (!o.low) {
          if (o.w > o.d) { for (let u = o.x + 0.25; u < x1; u += 0.25) fy(ctx, y1 + 0.001, u, u + 0.03, 0.2, 2.5, "rgba(0,0,0,.08)"); fy(ctx, y1 + 0.002, o.x, x1, 0, 0.18, "rgba(0,0,0,.25)"); }
          else { for (let u = o.y + 0.25; u < y1; u += 0.25) fx(ctx, x1 + 0.001, u, u + 0.03, 0.2, 2.5, "rgba(0,0,0,.08)"); fx(ctx, x1 + 0.002, o.y, y1, 0, 0.18, "rgba(0,0,0,.25)"); }
        }
        if (!o.low) {
          const along = o.w > o.d, L=along ? o.w : o.d;
          const face = (u:number,v:number,a:number,b:number,color:string): void => {
            if (along) fy(ctx,y1,o.x+u,o.x+v,a,b,color);
            else fx(ctx,x1,o.y+u,o.y+v,a,b,color);
          };
          face(0,L,2.42,2.6,"#203045"); face(0,L,2.53,2.57,"#647a89");
          face(0,L,0.15,0.22,"#617684");
          for (let i=0;i+2.38<L;i+=2.45) {
            face(i+0.08,i+0.22,0,2.53,"#17293a"); face(i+0.1,i+0.17,0.02,2.53,"#526779");
            if (!along) {
              face(i+0.3,i+2.37,1.56,2.4,"#172432");
              for(let j=0;j<4;j++) for(let k=0;k<3;k++) {
                const u=i+0.37+j*0.5, z=1.61+k*0.25;
                face(u,u+0.438,z,z+0.211,["#97b5c9","#bddceb","#edf9ff"][k]!);
              }
            } else {
              face(i+0.4,i+2.25,2.24,2.41,"#152435");
              face(i+0.47,i+2.18,2.28,2.34,"#f1faff");
            }
          }
        }
        return;
      }
      case "rack": {
        // shelving: four uprights, three shelves of boxes
        const H = 2.2;
        for (const [ux, uy] of [[o.x, o.y], [x1 - 0.08, o.y], [o.x, y1 - 0.08], [x1 - 0.08, y1 - 0.08]] as Array<[number, number]>) B(ux, uy, 0.08, 0.08, H, 0, "#d06a2c");
        for (const z of [0.15, 0.85, 1.55]) {
          B(o.x, o.y, o.w, o.d, 0.06, z, "#3a6aa0");
          const along = o.w > o.d, L = along ? o.w : o.d;
          for (let k = 0; k + 0.6 < L; k += 0.75) {
            const c = ["#b98a52", "#c79a60", "#8a6234", "#d6d1c4"][(o.seed + k * 4 + z * 10) % 4 | 0]!;
            if (((o.seed * 3 + k * 7 + z * 5) | 0) % 5 === 0) continue;
            if (along) B(o.x + k + 0.08, o.y + 0.1, 0.55, o.d - 0.2, 0.45, z + 0.06, c); else B(o.x + 0.1, o.y + k + 0.08, o.w - 0.2, 0.55, 0.45, z + 0.06, c);
            const a=along ? o.x+k+0.08 : o.x+0.1, b=along ? o.y+0.1 : o.y+k+0.08;
            const u=along ? a+0.55 : x1-0.1, v=along ? y1-0.1 : b+0.55;
            ft(ctx,a+0.21,b,a+0.29,v,z+0.512,"rgba(255,218,155,.69)");
            fy(ctx,v,a+0.21,a+0.29,z+0.39,z+0.51,"#dfb679");
            fy(ctx,v,a+0.08,a+0.25,z+0.18,z+0.29,"#f4ebce");
            fx(ctx,u,b+0.11,b+0.28,z+0.18,z+0.29,"#cfc6b2");
          }
        }
        return;
      }
      case "bench": {
        B(o.x, o.y, o.w, o.d, 0.08, 0.82, "#8a6234");
        for (const [ux, uy] of [[o.x + 0.05, o.y + 0.05], [x1 - 0.13, o.y + 0.05], [o.x + 0.05, y1 - 0.13], [x1 - 0.13, y1 - 0.13]] as Array<[number, number]>) B(ux, uy, 0.08, 0.08, 0.82, 0, "#3a3d42");
        B(o.x + 0.3, o.y + 0.15, 0.6, 0.4, 0.15, 0.9, "#b33a2c"); B(o.x + 1.5, o.y + 0.2, 0.3, 0.3, 0.3, 0.9, "#6d7378");   // a vice, a tool case
        fy(ctx, o.y + 0.002, o.x + 0.2, x1 - 0.2, 1.2, 2.2, "#2a2d31");   // the pegboard on the wall behind
        for (let k = 0; k < 8; k++) fy(ctx, o.y + 0.003, o.x + 0.4 + k * 0.45, o.x + 0.5 + k * 0.45, 1.5 + (k % 3) * 0.2, 1.9 + (k % 3) * 0.2, "#9aa0a6");
        return;
      }
      case "desk": {
        B(o.x, o.y, o.w, o.d, 0.06, 0.74, "#6b4a2a");
        B(o.x + 0.05, o.y + 0.05, 0.4, o.d - 0.1, 0.74, 0, "#5a3e24");
        B(x1 - 0.1, o.y + 0.05, 0.05, o.d - 0.1, 0.74, 0, "#3a2a1a");
        B(o.x + o.w * 0.45, o.y + 0.1, 0.5, 0.06, 0.38, 0.8, "#1d1f22");   // a monitor
        fy(ctx, o.y + 0.161, o.x + o.w * 0.45 + 0.04, o.x + o.w * 0.45 + 0.46, 0.84, 1.14, "#4aa3ff");
        B(o.x + o.w * 0.3, o.y + 0.35, 0.4, 0.15, 0.02, 0.8, "#2a2a2a");
        return;
      }
      case "cabinet": {
        T("#7c8288", 1.4);
        const along = o.w > o.d, n = Math.max(1, Math.round((along ? o.w : o.d) / 0.55));
        for (let k = 0; k < n; k++) for (let dz = 0; dz < 3; dz++) {
          if (along) { fy(ctx, y1 + 0.002, o.x + k * o.w / n + 0.04, o.x + (k + 1) * o.w / n - 0.04, 0.1 + dz * 0.43, 0.48 + dz * 0.43, "#6d7378"); fy(ctx, y1 + 0.003, o.x + (k + 0.4) * o.w / n, o.x + (k + 0.6) * o.w / n, 0.4 + dz * 0.43, 0.43 + dz * 0.43, "#c9ccd0"); }
          else { fx(ctx, x1 + 0.002, o.y + k * o.d / n + 0.04, o.y + (k + 1) * o.d / n - 0.04, 0.1 + dz * 0.43, 0.48 + dz * 0.43, "#5f656b"); fx(ctx, x1 + 0.003, o.y + (k + 0.4) * o.d / n, o.y + (k + 0.6) * o.d / n, 0.4 + dz * 0.43, 0.43 + dz * 0.43, "#c9ccd0"); }
        }
        return;
      }
      case "plant": {
        const cx = o.x + o.w / 2, cy = o.y + o.d / 2;
        cyl(ctx, cx, cy, 0.22, 0, 0.45, "#8a5a3a");
        for (let k = 0; k < 7; k++) { const a = k * 0.9; line(ctx, [P(cx, cy, 0.45), P(cx + Math.cos(a) * 0.3, cy + Math.sin(a) * 0.3, 1.1 + (k % 3) * 0.12)], "#3f7a4a", 4); }
        return;
      }
      case "lamp": {
        const cx = o.x + o.w / 2, cy = o.y + o.d / 2;
        cyl(ctx, cx, cy, 0.12, 0, 0.25, "#4a4e54");
        cyl(ctx, cx, cy, 0.055, 0.25, 3.4, "#3a3e44");
        line(ctx, [P(cx, cy, 3.3), P(cx + 0.45, cy + 0.45, 3.45)], "#3a3e44", 3);
        box(ctx, { x: cx + 0.3, y: cy + 0.32, w: 0.32, d: 0.22, h: 0.08, z: 3.42, top: "#2a2d31" } as Thing);
        const [lx,ly]=P(cx+0.45,cy+0.43,3.4), fl=lampPower(o.seed,now);
        pool(ctx,lx,ly,TW*0.62,TW*0.58,"255,218,143",0.39*fl);
        pool(ctx,lx,ly,TW*0.22,TW*0.19,"255,236,174",0.73*fl);
        fy(ctx,cy+0.541,cx+0.32,cx+0.6,3.421,3.475,"#fff4cf");
        fx(ctx,cx+0.621,cy+0.33,cy+0.53,3.421,3.475,"#ffe6aa");
        // a moth or two
        for (let k = 0; k < 2; k++) { const t2 = now / 300 + k * 2 + o.seed; ctx.fillStyle = "rgba(255,240,200,.8)"; ctx.fillRect(lx + Math.cos(t2) * 10, ly + 6 + Math.sin(t2 * 1.7) * 6, 1.5, 1.5); }
        return;
      }
    }
  }
  function drawStash(s: Stash, now: number): void {
    if (plateStash(s)) {
      // (on the plate's shelves: only the search ring, the glint and the open mark, at the height of what you search)
      const h = PLATE_SPOTS.find((q) => Math.abs(plateRoom!.x + q[0] - s.x) < 0.01 && Math.abs(plateRoom!.y + q[1] - s.y) < 0.01)?.[5] ?? 1, empty = emptyStash(s);
      if ((srv || waves) && searching?.st === s) {
        const [gx, gy] = P(s.x, s.y, h + 0.3), f = Math.min(1, searching.t / SEARCH_S);
        ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.arc(gx, gy, 11, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(gx, gy, 11, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
      } else if (srv ? !empty && !searched.has(s) : !empty && s.revealed < s.items.length) {
        const [gx, gy] = P(s.x, s.y, h), gl = 0.5 + 0.5 * Math.sin(now / 250 + s.id);
        ctx.fillStyle = `rgba(255,230,140,${0.4 + 0.5 * gl})`; ctx.beginPath(); ctx.arc(gx, gy, 3 + gl * 2, 0, Math.PI * 2); ctx.fill();
      }
      if (open?.st === s) { const [gx, gy] = P(s.x, s.y, h + 0.2); ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(gx, gy, 8, 0, Math.PI * 2); ctx.stroke(); }
      return;
    }
    const b = stashBox(s);
    const col = s.kind === "safe" ? "#4a4f57" : s.kind === "locker" ? "#5b6f86" : s.kind === "bag" ? "#3b4a2f" : s.kind === "toolbox" ? "#b33a2c"
      : s.kind === "shelf" ? "#3a6aa0" : s.kind === "desk" ? "#5a3e24" : s.kind === "cabinet" ? "#8a9096" : "#8a6234";
    const h = stashArt(s.kind, s.id) ? artSize(stashArt(s.kind, s.id)!)[2] : s.kind === "locker" ? 1.5 : s.kind === "safe" ? 0.8 : s.kind === "bag" ? 0.35 : s.kind === "toolbox" ? 0.4 : s.kind === "shelf" ? 0.35 : s.kind === "desk" ? 0.7 : s.kind === "cabinet" ? 1.2 : 0.6;
    const empty = emptyStash(s), art = stashArt(s.kind, s.id);
    // The set uses the same timber and straps as the combat set while art loads.
    const opened = empty || (srv ? searched.has(s) : s.revealed > 0);   // (searched: a box, bag or safe stands open)
    if (!art || !drawObject(ctx, artId(art, opened), s.x, s.y, { TW, TH: TW / 2, ZH: TW * 0.56 }, empty ? { alpha: 0.55 } : {})) {
      if (s.kind === "desk") {
        // Small cash desk on the original stash footprint. The upper drawer
        // stays ajar after searching, including after the last item is taken.
        const {x,y,w,d}=b, front=y+d, wood=empty ? "#5a5047" : "#95683c";
        box(ctx,{x,y,w,d,h:h-0.065,top:wood} as Thing);
        for (let k=0;k<3;k++) {
          const z=0.068+0.182*k, offset=k===2 && opened ? 0.13 : 0;
          box(ctx,{x:x+0.026,y:front-0.01,w:w-0.052,d:0.024+offset,h:0.158,z,top:wood} as Thing);
          fy(ctx,front+offset+0.014,x+0.2,x+w-0.2,z+0.08,z+0.113,"#cabd9f");
          if(offset) ft(ctx,x+0.055,front,x+w-0.055,front+offset-0.02,z+0.16,"#211917");
        }
        box(ctx,{x:x-0.018,y:y-0.018,w:w+0.036,d:d+0.036,h:0.065,z:h-0.065,top:empty?"#756453":"#c69459"} as Thing);
        ft(ctx,x+0.07,y+0.1,x+0.26,y+0.35,h+0.01,"#e3dbc7");
        for (let i=0;i<3;i++) ft(ctx,x+0.1,y+0.16+i*0.052,x+0.225,y+0.175+i*0.052,h+0.012,"#7e8487");
      } else if (!empty && s.kind === "crate" && Math.abs(b.w-b.d) < 0.02) packingCrate(ctx,b.x,b.y,b.w,h,0);
      else box(ctx, { x: b.x, y: b.y, w: b.w, d: b.d, h, top: empty ? "#3a3a3a" : col } as Thing);
    }
    if ((srv || waves) && searching?.st === s) {
      const [gx, gy] = P(s.x, s.y, h + 0.55), f = Math.min(1, searching.t / SEARCH_S);
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.arc(gx, gy, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(gx, gy, 11, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    } else if (srv ? !empty && !searched.has(s) : !empty && s.revealed < s.items.length) {
      const [gx, gy] = P(s.x, s.y, h + 0.35), gl = 0.5 + 0.5 * Math.sin(now / 250 + s.id);
      ctx.fillStyle = `rgba(255,230,140,${0.4 + 0.5 * gl})`; ctx.beginPath(); ctx.arc(gx, gy, 3 + gl * 2, 0, Math.PI * 2); ctx.fill();
    }
    if (open?.st === s) { const [gx, gy] = P(s.x, s.y, h + 0.5); ctx.strokeStyle = "#ffd27a"; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(gx, gy, 8, 0, Math.PI * 2); ctx.stroke(); }
  }
  function motion(t: number) {
    const raw = !!ground || !!dive || !!strike;
    return { gait:raw ? gaitState : visual, facing:gunRow(me.row), moving:raw ? me.walking : visual.moving,
      running:raw ? me.sprinting : visual.running, armed:gunOut,
      now:t, action:meAct?.clip, frame:meAct ? (t-meAct.t0)*meAct.fps : 0, jab:t-punchT, jabRow:face };
  }
  const meBlend = new Blend();
  let mePose = "";   // (the blend state drawn last: tests)
  const hands = new HandActions();
  const heldWeapon = (): string => gunOut ? "pistol" : weapon.id;
  const handsBusy = (t: number): boolean => !alive || over || hp <= 0 || !!downedUntil || jump >= 0 || !!ground || !!dive ||
    !!reviving || !!searching || !!strike || kb.t > 0 || t < rootUntil || t < reloadUntil ||
    t - punchT < .5 || t - kickT < .75 || t - hurtT < .5 ||
    !!(meAct && t - meAct.t0 < meAct.frames / meAct.fps);
  function handsUI(): boolean {
    return paused || menuOpen || !!placing || !!open || !!srv?.isOpen() || shopOpen() ||
      !$("xr-zinv").hidden || !$("xr-talk").hidden || !$("xr-over").hidden;
  }
  function throwItem(e: CustomEvent<ThrowRequest>): void {
    if (e.defaultPrevented || !spr || !root.isConnected || !W || !H || handsBusy(performance.now()/1000) || handsUI()) return;
    const aim = mouseAim();
    if (hands.request(e.detail, heldWeapon(), aim?.row ?? me.row, aim?.vector ?? facingVec())) {
      e.preventDefault(); // requestThrow reports acceptance to the caller
      warmHands(spr, e.detail.kind);
    }
  }
  // ---- throwing (owner: "how do i throw items"): the Throw key (C) throws one of what is in the picked hotbar cell, if
  // it can be thrown (throwables.ts), at the crosshair: the throw animation (handActions.ts), the flight (itemFlight.ts).
  // One leaves your inventory as it leaves the hand (the server's drop, or the guest's own ground); a hit on a zombie, a guard or a
  // rival does a little damage and staggers them (the host decides for zombies: a guest sends it as any hit); a miss
  // lies where it landed, to be picked up again (E).
  interface Thrown { label: string; kind: string; img: HTMLImageElement; dmg: number; flight: ItemFlight | null; age: number; clock: number;
    ex: number; ey: number; zed: Zed | null; foe: Peer | null; ok: boolean | null; why: string; landed: boolean }
  interface Loose { x: number; y: number; kind: string; label: string; img: HTMLImageElement; t: number; busy?: boolean }
  const thrown: Thrown[] = [], loose: Loose[] = [];
  const throwPics = new Map<string, HTMLImageElement>();
  function throwPic(src: string): HTMLImageElement {
    let im = throwPics.get(src);
    if (!im) { im = new Image(); im.decoding = "async"; im.src = new URL(src, document.baseURI).href; throwPics.set(src, im); }
    return im;
  }
  let lastSel = "";
  function warmThrow(): void {   // (the picked thing's picture, ready before the key is pressed)
    const sel = srv?.selected?.();
    if (sel?.src && sel.src !== lastSel) { lastSel = sel.src; throwPic(sel.src); }
    root.classList.toggle("xr-canthrow", !!sel && throwable(sel));   // (the Throw button shows only for something you can throw)
  }
  function throwHeld(): void {
    const server = srv;
    if (!server?.selected || !server.throwOne) return;
    const t = performance.now() / 1000;
    if (handsBusy(t) || handsUI() || thrown.some((j) => !j.flight)) { play("no"); return; }   // (busy, a menu up, or one still in the hand)
    const sel: Selected | null = server.selected();
    if (!sel) { flash("Pick something in your hotbar to throw it"); play("no"); return; }
    if (!throwable(sel) || !sel.src) { flash(`You can't throw the ${sel.label.toLowerCase()}`); play("no"); return; }
    const img = throwPic(sel.src);
    if (!img.complete || !img.naturalWidth) { flash("Getting ready to throw…"); return; }
    const spec = throwSpec(sel);
    // where: the crosshair's spot on the ground, no further than the arm throws it (nearer: there), else straight ahead
    const v = aimVec() ?? facingVec();
    let tx = me.x + v[0] * spec.range * .7, ty = me.y + v[1] * spec.range * .7;
    if (mouseS && mouseW) {
      const dx = mouseW[0] - me.x, dy = mouseW[1] - me.y, d = Math.hypot(dx, dy);
      if (d > 1e-3) { const k = Math.max(THROW.minRange, Math.min(spec.range, d)) / d; tx = me.x + dx * k; ty = me.y + dy * k; }
    }
    const job: Thrown = { label: sel.label, kind: sel.kind, img, dmg: spec.damage, flight: null, age: 0, clock: spec.anim === "toss" ? .55 : .82,
      ex: tx, ey: ty, zed: null, foe: null, ok: null, why: "", landed: false };
    const ok = requestThrow({ item: img, kind: spec.anim, onRelease: (r) => {
      // what is in the way at the moment it leaves the hand: the first zombie, guard or rival near the line
      const ax = r.playerX, ay = r.playerY, lx = job.ex - ax, ly = job.ey - ay, L = Math.max(1e-3, Math.hypot(lx, ly));
      let bestT = 2;
      const along = (x: number, y: number, rad: number): number | null => {
        const u = ((x - ax) * lx + (y - ay) * ly) / (L * L);
        if (u < 0 || u > 1.08) return null;
        return Math.hypot(ax + lx * u - x, ay + ly * u - y) <= THROW.hitRadius + rad ? u : null;
      };
      for (const z of zs) { if (z.state === "dead") continue; const u = along(z.x, z.y, ZZ.r); if (u !== null && u < bestT) { bestT = u; job.zed = z; job.foe = null; } }
      for (const pr of foes()) { const u = along(pr.x, pr.y, R); if (u !== null && u < bestT) { bestT = u; job.foe = pr; job.zed = null; } }
      const hit = job.zed ?? job.foe;
      if (hit) { job.ex = hit.x; job.ey = hit.y; job.clock *= Math.max(.35, Math.min(1, Math.hypot(hit.x - ax, hit.y - ay) / L)); }
      job.flight = new ItemFlight(r, P, TW, job.ex, job.ey);
      play("click");
      // one of it leaves the inventory as it leaves the hand (signed in: the server's drop to the ground where you stand)
      server.throwOne!(sel.slot).then(() => { job.ok = true; }, (e: unknown) => { job.ok = false; job.why = e instanceof Error ? e.message : String(e); });
    }, onCancel: (released) => { if (!released) { const i = thrown.indexOf(job); if (i >= 0) thrown.splice(i, 1); } } });   // (stopped before it left the hand: nothing thrown, nothing taken)
    if (!ok) { play("no"); return; }
    thrown.push(job);
  }
  function stepThrows(dt: number): void {
    for (let i = thrown.length - 1; i >= 0; i--) {
      const j = thrown[i]!;
      if (!j.flight) continue;
      j.age += dt;
      const alive = j.flight.advance(dt);
      if (!j.landed && j.age >= j.clock && j.ok !== null) {
        j.landed = true;
        if (!j.ok) { flash(`Couldn't throw it: ${j.why}`); play("no"); thrown.splice(i, 1); continue; }
        const z = j.zed && j.zed.state !== "dead" && Math.hypot(j.zed.x - j.ex, j.zed.y - j.ey) < THROW.hitRadius + ZZ.r + .4 ? j.zed : null;
        const pr = !z && j.foe && !j.foe.dead && Math.hypot(j.foe.x - j.ex, j.foe.y - j.ey) < THROW.hitRadius + R + .4 ? j.foe : null;
        if (z) { hitZed(z, j.dmg, THROW.shove, THROW.stagger, "#9fd8ff", .25); play("coin"); }
        else if (pr) { const dx = pr.x - me.x, dy = pr.y - me.y, d = Math.max(1e-3, Math.hypot(dx, dy)); hurtPeer(pr, j.dmg, dx / d, dy / d, THROW.shove); play("coin"); }
        else j.zed = j.foe = null;
      }
      // a miss settles on the ground once it has bounced, and lies there to be picked up
      if (j.landed && !j.zed && !j.foe && j.age >= j.clock + .3) {
        const [x, y] = resolve(j.ex, j.ey, 0.08);
        loose.push({ x, y, kind: j.kind, label: j.label, img: j.img, t: performance.now() / 1000 });
        thrown.splice(i, 1); continue;
      }
      if (!alive) thrown.splice(i, 1);
    }
    const now = performance.now() / 1000;
    for (let i = loose.length - 1; i >= 0; i--) if (now - loose[i]!.t > THROW.groundSeconds) loose.splice(i, 1);
    warmThrow();
  }
  function nearLoose(): Loose | null {
    let best: Loose | null = null, bd = THROW.pickupReach;
    for (const l of loose) { const d = Math.hypot(l.x - me.x, l.y - me.y); if (d < bd && !l.busy) { bd = d; best = l; } }
    return best;
  }
  function pickLoose(): boolean {
    const l = nearLoose();
    if (!l || !srv?.pickUp || searching) return false;
    l.busy = true; act("search", 8); play("open");
    srv.pickUp(l.kind).then((got) => {
      loose.splice(loose.indexOf(l), 1);
      flash(got ? `Picked up the ${l.label.toLowerCase()}` : "Someone else picked that up");
    }, (e: unknown) => { l.busy = false; flash(e instanceof Error ? e.message : String(e)); play("no"); });
    return true;
  }
  function drawLoose(): void {
    for (const l of loose) {
      if (!near(l.x, l.y) || !l.img.naturalWidth) continue;
      const [x, y] = P(l.x, l.y), iw = l.img.naturalWidth, ih = l.img.naturalHeight, k = .124 * TW / Math.max(1, iw, ih);
      ctx.save();
      ctx.fillStyle = "rgba(18,16,24,.42)"; ctx.beginPath(); ctx.ellipse(x, y, .07 * TW, .024 * TW, 0, 0, Math.PI * 2); ctx.fill();
      ctx.translate(x, y - ih * k * .38); ctx.rotate(((l.kind.length * 37) % 9 - 4) * .12);
      ctx.drawImage(l.img, -iw * k / 2, -ih * k / 2, iw * k, ih * k);
      ctx.restore();
      if (nearLoose() === l) { ctx.save(); ctx.strokeStyle = "rgba(255,210,122,.75)"; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, TW * .16, TW * .08, 0, 0, Math.PI * 2); ctx.stroke(); ctx.restore(); }
    }
  }
  // Renderer-space contacts are converted back to CSS pixels, before DPR scaling.
  function renderHand(hand: HandPose, t: number, fit: WardrobeLook | null, px: number, py: number, h: number,
                      paint: boolean): [number, number, number] | null {
    // dressed in the wardrobe: its own carry, draw, stow, overhand throw and toss, with the item at its hand socket
    const r = fit && wardrobe();
    if (fit && r?.motions[hand.mode]) {
      const mv: WardrobeMovement = {
        moving: visual.moving, travel: visual.footTravel, gait: visual.cycles, run: visual.speed,
        stride: visual.legStride, breath: (t / 2.6) % 1,
        low: crouch, lead: 1, distanceDriven: true, weapon: hand.weapon, item: hand.item, itemSize: 52
      };
      // (painted: at its shown size, rigDraw; measured only: the full frame, for the hand's socket)
      const fr = paint ? rigDraw(ctx, dressed(fit), hand.row & 7, hand.mode, hand.phase, true, mv, px, py, h)
        : (fitFrame.actionSocket = null, r.animate(fitFrame, dressed(fit), (hand.row & 7) as WardrobeDirection, hand.mode, hand.phase, true, "auto", mv), fitFrame);
      const scale = h / 428;
      const socket = fr?.actionSocket;
      if (socket) return [px + (socket[0] - 294) * scale, py + (socket[1] - 474) * scale, socket[2]];
      if (paint) return [px, py, 0];
    }
    return spr && drawHands(paint ? ctx : null, spr, { ...motion(t), facing: hand.row },
      px, py - h + TW*.03, h, crouch, hand);
  }
  function stepHands(dt: number, t: number): void {
    const id = heldWeapon();
    if (!spr || handsBusy(t)) { hands.reset(id); return; }
    if (handsUI()) return; // play inventory changes when the overlay is dismissed
    const actor = spr;
    const fit = myOutfit();
    hands.step(dt, id, me.row, visual.moving ? visual.cycles : (t / 2.6) % 1, (hand) => {
      const [x, y] = P(me.x, me.y), h = TW * .56 * 1.95;
      return renderHand(hand, t, fit, x, y, h, false) ?? [x, y - h*.56, 0];
    }, me.x, me.y, (hand) => !!(fit && hasMotion(hand.mode)) || handReady(actor, hand));
  }
  function drawMe(now: number): void {
    // Downsample the entire outfit consistently, including the occlusion pass.
    ctx.save();
    ctx.imageSmoothingEnabled=true;
    ctx.imageSmoothingQuality="medium";
    try { drawPlayerPose(now); } finally { ctx.restore(); }
  }
  function drawPlayerPose(now: number): void {
    const [px, py] = P(me.x, me.y);
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    const h = TW * 0.56 * 1.95;
    const tn2 = now / 1000;
    if (meAct && tn2 - meAct.t0 >= meAct.frames / meAct.fps) meAct = null;
    const fit = myOutfit();
    const prone = groundPose();
    fitFlash = null;
    // drawn through a blend (blend.ts): a change of action or direction fades from the last frame instead of jumping
    let early = false;
    meBlend.draw(ctx, px, py, h, (c) => { const k = paintMe(c); mePose = k ?? ""; return k; });
    function paintMe(c: CanvasRenderingContext2D): string | null {
      // a throw or a weapon swap (handActions.ts) has the hands: drawn first, through the same blend
      if (hands.pose && !handsBusy(tn2)) {
        const keep = ctx; ctx = c;
        try { if (renderHand(hands.pose, tn2, fit, px, py, h, true)) return `hand-${hands.pose.mode}:${hands.pose.row}`; } finally { ctx = keep; }
      }
      // dressed in the wardrobe (the OD Wardrobe pack): one resolved look for every pose, the jump, crouch, dive,
      // lowering, prone, crawl and getting up included (drawOutfit); the 3D character's poses below otherwise
      const fk = fit ? drawOutfit(fit, tn2, px, py, h, c) : null;
      if (fk) { if (jump >= 0 || dive || prone || crouch > 0) early = true; return fk; }
      // the jump (jumpPose.ts): the base character's jump layers; one pose a frame, with its own blend state
      if (hp > 0 && jump >= 0 && drawJump(c, spr, px, py, h, jump, me.row,
        visual.footTravel, visual.cycles, visual.moving, visual.speed, gunOut ? "pistol" : weapon.id)) {
        early = true; return `jump${gunOut ? "-gun" : ""}:${me.row}`;
      }
      if (hp > 0 && spr) {
        const drawTop = py - h + TW * .03;
        if (prone && drawProne(c, spr, { ...motion(tn2), facing: me.row, held:weapon.id, full: true }, px, drawTop, h, prone.mode, prone.phase, prone.entry)) { early = true; return `prone-${prone.mode}${gunOut ? "-gun" : ""}${lowPoseKey() ? "-" + lowPoseKey() : ""}:${me.row}`; }
        if (strike && striking(tn2) && drawMovingKick(c, spr, { ...motion(tn2), facing: strike.row }, px, drawTop, h, (tn2 - strike.t0) * STRIKE_RATE[strike.gait] / 16, strike.lead)) { early = true; return `strike:${strike.row}`; }
        if ((dive || (crouch > 0 && !strike && (!meAct || meAct.clip === "pistolfire" || meAct.clip === "pistolreload"))) &&
            drawLowPose(c, spr, { ...motion(tn2), full: true }, px, drawTop, h, crouch, dive?.t ?? -1)) { early = true; return `${dive ? "dive" : "low"}${lowPoseKey() ? "-" + lowPoseKey() : ""}:${dive ? dive.row : me.row}`; }
        const split = !meAct || meAct.clip === "pistolfire" || meAct.clip === "pistolreload";
        // facing off the way you walk (the mouse aims), or firing or reloading on the move: a whole-body sheet when one
        // fits (layers.ts bodySheet), else the split layers just below
        const bodyKey = split && !wasMovingKick && !(tn2 - kickT < .75) ? drawBodySheet(c, spr, motion(tn2), px, drawTop, h) : null;
        if (bodyKey) { early = true; return bodyKey; }
        if (split && (wasMovingKick || me.walking || tn2-kickT >= .75) &&
            drawLayers(c,spr,motion(tn2),px,py-h+TW*.03,h)) { early = true; return `layers-${me.walking ? (me.sprinting ? "run" : "walk") : "stand"}${gunOut ? "-gun" : ""}:${me.row}`; }
        if (meAct && !(me.walking && split) && spr.clips?.[meAct.clip] && drawClip(c, spr, meAct.clip, split ? gunRow(me.row) : meAct.row, (tn2 - meAct.t0) * meAct.fps, px, py - h + TW * 0.03, h)) return `${meAct.clip}:${split ? gunRow(me.row) : meAct.row}`;
        if (me.walking && gunOut && spr.clips?.[me.sprinting ? "pistolrun" : "pistolwalk"]) { drawClip(c, spr, me.sprinting ? "pistolrun" : "pistolwalk", gunRow(me.row), gaitState.phase, px, py - h + TW * 0.03, h); return `${me.sprinting ? "pistolrun" : "pistolwalk"}:${gunRow(me.row)}`; }
        if (me.walking && me.sprinting && spr.clips?.run && !(tn2 - punchT < 0.5) && !(tn2 - kickT < 0.75)) { drawClip(c, spr, "run", me.row, (me.walked / 0.42) % 8, px, py - h + TW * 0.03, h, true); return `run:${me.row}`; }
        if (me.walking && !me.sprinting && spr.clips?.walkx && !(tn2 - punchT < 0.5) && !(tn2 - kickT < 0.75)) { drawClip(c, spr, "walkx", me.row, (me.walked / 0.16) % 8, px, py - h + TW * 0.03, h, true); return `walk:${me.row}`; }
        if (gunOut && !me.walking && spr.clips?.pistolhold && !(tn2 - kickT < 0.75)) { drawClip(c, spr, "pistolhold", gunRow(me.row), (tn2 * 6) % 8, px, py - h + TW * 0.03, h, true); return `pistolhold:${gunRow(me.row)}`; }
        figure(spr, px, py, h, me.row, me.walking, me.walked, now, (tn2 - punchT), -1, tn2 - hurtT, false, tn2 - kickT, "", c);
        return `${tn2 - kickT < 0.75 ? "kick" : tn2 - punchT < 0.5 ? "punch" : tn2 - hurtT < 0.5 ? "hurt" : me.walking ? "walk" : "idle"}:${me.row}`;
      }
      figure(spr, px, py, h, me.row, me.walking, me.walked, now, (tn2 - punchT), hp <= 0 ? tn2 - deadT : -1, tn2 - hurtT, false, tn2 - kickT, "", c);
      return `${hp <= 0 ? "dead" : me.walking ? "walk" : "idle"}:${me.row}`;
    }
    if (early) return;
    // weighed down: a sweat drop over the head
    if (me.walking && (srv ? srv.speed() < 0.75 : loadFactor(bagKg()).label === "Overloaded")) { ctx.fillStyle = "#9fd0ff"; ctx.beginPath(); ctx.arc(px + TW * 0.14, py - h - 4 - (now / 60) % 6, 3, 0, Math.PI * 2); ctx.fill(); }
  }
  // ---- the wardrobe (the OD Wardrobe pack, client/art/outfit8): the clothes you wear dress you. One resolved look is
  // used for standing, the jump, crouching, the dive, lowering, prone, crawling and getting up (the pistol motions with
  // the "pistol" prefix), so the hair, face and gear stay on through every transition. A host look (hooks.wardrobeLook)
  // wins; otherwise what you wear is read from the server's accepted view once a second. Wearing nothing the wardrobe
  // draws (and no profile beyond the body), you are the 3D character, as before.
  let fitIds: string[] = [], fitAt = -1e9, fitKey = "", fitSent = -1e9;
  const lk0 = hooks.look as Record<string, number | undefined>;
  const basicsCache: WardrobeLook[] = [];
  const basicsLook = (w: WardrobeRuntime, body: 0 | 1): WardrobeLook => (basicsCache[body] ??= w.basics(body));
  // Keep the original contact frame, then use the last two frame intervals to settle smoothly instead of pinning the
  // last pose for a whole tick (player-playback).
  function actionPhase(age: number, fps: number, frames: number): number {
    const f = Math.max(0, age * fps), last = Math.max(1, frames - 1);
    if (f <= last - 1) return f / last;
    const remaining = Math.max(0, (last + 1 - f) * .5);
    return 1 - remaining * remaining / last;
  }
  function myOutfit(): WardrobeLook | null {
    const w = wardrobe();
    if (hooks.wardrobeLook) return w ? w.clean(hooks.wardrobeLook()) : null;
    const t = performance.now();
    if (t - fitAt > 1000) {
      fitAt = t; fitIds = srv?.outfit?.() ?? [];
      if (fitIds.length) void loadWardrobe();
      // what the others draw you in (a compact look in the room's presence: the accepted outfit's art IDs and the
      // profile), sent when it changes and again every 20 s for anyone who joined late
      const key = fitIds.join(",");
      if (room && (key !== fitKey || t - fitSent > 20000)) {
        fitKey = key; fitSent = t;
        const wl: Record<string, unknown> = { o: fitIds, b: lk0.body === 1 ? 1 : 0 };
        for (const [f, n] of [["skin", "s"], ["head", "h"], ["hairColor", "hc"], ["cut", "c"], ["beard", "bd"], ["beardColor", "bc"]] as const) if (lk0[f] !== undefined) wl[n] = lk0[f];
        room.track({ o: fitIds, wl });
      }
    }
    const lk = lookFields;
    const outfit = outfitOf(fitIds, lk.body ?? 0, lk.skin ?? 0);
    if (!w) return null;
    // Keep bare inventory slots on the same rig as the equipped character (the basics for your body).
    const base = outfit ?? basicsLook(w, lk.body === 1 ? 1 : 0);
    if (!hasProfile) return base;
    return w.clean({ ...base, skin: lk.skin ?? base.skin, head: lk.head ?? base.head,
      hairColor: lk.hairColor ?? base.hairColor, cut: lk.cut, beard: lk.beard, beardColor: lk.beardColor });
  }
  // the house's people (a place's person and guards, a neighbourhood's police) are drawn in the wardrobe while you are
  const houseDressed = (): boolean => !!myOutfit();
  // One canvas per local player. Use the actual garment rig at the live gait phase, independently of the shooting,
  // kick, reload or crouch clock: a new pose every display frame.
  const fitFrame = document.createElement("canvas") as HTMLCanvasElement & { wardrobeMuzzle?: [number, number] | null; actionSocket?: [number, number, number] | null };
  let fitFlash: [number, number] | null = null;
  // the clothes' wear (wear.ts, the server's condition or this run's own) as the wardrobe's wear levels
  function dressed(look: WardrobeLook): WardrobeLook {
    const wear = spr?.wear;
    const level = (part: "shirt" | "pants" | "shoes"): number => {
      const d = wear?.[part];
      return Math.round(Math.max(d?.damage ?? wear?.damage ?? 0, .72 * (d?.dirt ?? wear?.dirt ?? 0)) * .03);
    };
    return wear ? { ...look, shirtWear: level("shirt"), pantsWear: level("pants"), shoeWear: level("shoes") } : look;
  }
  function drawOutfit(look: WardrobeLook, t: number, px: number, py: number, h: number, out: CanvasRenderingContext2D = ctx): string | null {
    const renderer = wardrobe();
    if (!renderer) return null;
    const prone = groundPose(), raw = !!dive || !!prone || !!strike;
    const moving = hp > 0 && (raw ? me.walking : visual.moving);
    const gait = raw ? gaitState.cycles : visual.cycles;
    let key = "idle", ph = (t / 2.6) % 1, row = me.row;
    // walking one way and facing (aiming) another: the wardrobe's left, right and back motions (layers.ts sideOf)
    const side = moving ? sideOf(gaitState.travel - me.row) : "";
    const gun = gunOut ? "pistol" : "";
    if (hp <= 0) { key = "death"; ph = (t - deadT) / 1.1; }
    else if (jump >= 0) { key = gun + (visual.moving && visual.running ? "runjump" : "jump"); ph = jump; }
    else if (prone) { key = gun + prone.mode; ph = prone.mode === "prone" ? (t / 2.2) % 1 : prone.phase; }
    else if (dive) { key = gun + "dive"; row = dive.row; ph = dive.t; }
    else if (meAct && hasMotion(meAct.clip)) {
      const firing = meAct.clip === "pistolfire" || meAct.clip === "pistolreload";
      key = moving && meAct.clip === "pistolreload" ? (me.sprinting ? "pistolrunreload" : "pistolwalkreload") : meAct.clip;
      ph = actionPhase(t - meAct.t0, meAct.fps, meAct.frames);
      row = firing ? gunRow(me.row) : meAct.row;
    } else if (strike && striking(t)) {
      key = strike.gait + "kick"; row = strike.row;
      ph = (t - strike.t0) * STRIKE_RATE[strike.gait] / 16;
    } else if (t - kickT < .75 && !wasMovingKick) { key = "kick"; ph = (t - kickT) / .75; row = kickRow; }
    else if (t - punchT < .5) { key = moving ? (me.sprinting ? "runpunch" : "walkpunch") : "punch"; ph = (t - punchT) / .5; row = face; }
    else if (t - hurtT < .5) { key = "hurt"; ph = (t - hurtT) / .5; }
    else if (crouch > 0) { key = gun + (moving ? "crouchwalk" + side : "crouchidle"); ph = moving ? gait : ph; }
    else if (moving) { key = gun + (me.sprinting ? "run" : "walk") + side; ph = gait; }
    else if (gunOut) key = "pistolhold";
    // (a strafe or retreat the wardrobe lacks: the forward motion, whose legs still follow the travel)
    if (side && key.endsWith(side) && !renderer.motions[key]) key = key.slice(0, -side.length);
    if (!renderer.motions[key]) return null;
    const f = rigDraw(out, dressed(look), row & 7, key, Math.max(0, Math.min(ph, 1)), true, {
      travel: raw ? gaitState.travel : visual.footTravel, moving, gait, run: raw ? Number(me.sprinting) : visual.speed,
      ...(!raw ? { stride: visual.legStride, breath: (t / 2.6) % 1 } : {}),
      lead: strike?.lead ?? 1, low: prone?.entry ?? crouch, distanceDriven: true,
      ...(dive ? { diveDirection: (dive.row & 7) as WardrobeDirection, low: dive.entry.low, ...diveBlend(dive) } : {}),
      ...(!gunOut ? { weapon: weapon.id } : {}),
      ...(lowGunReady() && meAct?.clip === "pistolfire" ? { fire: actionPhase(t - meAct.t0, meAct.fps, meAct.frames) } : {}),
      ...(lowGunReady() && meAct?.clip === "pistolreload" ? { reload: actionPhase(t - meAct.t0, meAct.fps, meAct.frames) } : {})
    }, px, py, h);
    if (!f) return null;
    if (f.wardrobeMuzzle) {
      const [mx, my] = f.wardrobeMuzzle;
      fitFlash = [(mx - f.feetX) / 428, (my - f.feetY) / 428];
    }
    return `fit-${key}:${row & 7}`;
  }
  // a figure: the punch (its clip, or a lunge), the fall, a red flash when hurt; zombies tinted green and slumped
  const scratch = document.createElement("canvas"), sctx = scratch.getContext("2d")!;
  function figure(sp: Sprites | null, px: number, py: number, h: number, row: number, walking: boolean, walked: number, now: number,
                  sincePunch: number, sinceDeath: number, sinceHurt: number, zombie: boolean, sinceKick = -1, tint = "", out: CanvasRenderingContext2D = ctx): void {
    const top = py - h + TW * 0.03;
    const paint = (c: CanvasRenderingContext2D, ox: number, oy: number): void => {
      if (!sp) { c.fillStyle = zombie ? "#6f8f4a" : "#e8692a"; c.beginPath(); c.arc(ox, oy + h * 0.5, TW * 0.15, 0, Math.PI * 2); c.fill(); return; }
      if (sinceDeath >= 0 && sp.clips?.death && drawClip(c, sp, "death", row, Math.min(CLIP_INFO.death.frames - 1, sinceDeath * CLIP_INFO.death.fps), ox, oy, h)) return;
      if (sinceKick >= 0 && sinceKick < CLIP_INFO.kick.frames / CLIP_INFO.kick.fps && sp.clips?.kick && drawClip(c, sp, "kick", kickRow, sinceKick * CLIP_INFO.kick.fps, ox, oy, h)) return;
      if (sincePunch >= 0 && sincePunch < 0.5 && sp.clips?.punch && drawClip(c, sp, "punch", row, sincePunch * 18, ox, oy, h)) return;
      if (sinceHurt >= 0 && sinceHurt < 0.5 && sp.clips?.hurt && drawClip(c, sp, "hurt", row, sinceHurt * CLIP_INFO.hurt.fps, ox, oy, h)) return;
      const { img, w } = pose(sp, walking, row, row >= 5 ? 1 : 0, walked / 0.16, now / 1000, h);
      // no punch clip: a lunge the way you face
      const lunge = sincePunch >= 0 && sincePunch < 0.3 ? Math.sin(sincePunch / 0.3 * Math.PI) * TW * 0.18 : sinceKick >= 0 && sinceKick < 0.5 ? Math.sin(sinceKick / 0.5 * Math.PI) * TW * 0.28 : 0, a = row * Math.PI / 4;
      if (sinceDeath >= 0) { c.save(); c.translate(ox, oy + h); c.rotate(Math.min(1, sinceDeath * 3) * Math.PI / 2 * (row >= 5 ? -1 : 1)); c.drawImage(img, -w / 2, -h, w, h); c.restore(); return; }
      c.drawImage(img, ox - w / 2 + Math.sin(a) * lunge, oy + Math.cos(a) * lunge * 0.5, w, h);
    };
    if (!zombie && !tint && !(sinceHurt >= 0 && sinceHurt < 0.18)) { paint(out, px, top); return; }
    // drawn off to the side, then tinted: green and dark for a zombie, red for a moment when hurt
    const W2 = Math.ceil(h * 1.4), H2 = Math.ceil(h * 1.25);
    if (scratch.width < W2 || scratch.height < H2) { scratch.width = W2; scratch.height = H2; }
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalCompositeOperation = "source-over"; sctx.clearRect(0, 0, scratch.width, scratch.height);
    paint(sctx, W2 / 2, H2 - h - h * 0.12);
    sctx.globalCompositeOperation = "source-atop";
    sctx.fillStyle = sinceHurt >= 0 && sinceHurt < 0.18 ? "rgba(255,60,50,.55)" : tint || "rgba(70,120,50,.55)";
    sctx.fillRect(0, 0, scratch.width, scratch.height);
    out.drawImage(scratch, 0, 0, W2, H2, px - W2 / 2, top - (H2 - h - h * 0.12), W2, H2);
  }
  // the person inside a place: turned toward you when you are near, a marker over their head (! a favour to ask, ✓ done)
  function drawNpc(now: number): void {
    if (!npc) return;
    const [px, py] = P(npc.x, npc.y), h = TW * 0.56 * 1.95, d = Math.hypot(me.x - npc.x, me.y - npc.y);
    if (d < 4) { const [mx, my] = P(me.x, me.y); npc.row = dir8(mx - px, my - py) ?? npc.row; }
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    // dressed in the wardrobe when you are (one model for you and the people around you), else the 3D character
    const nl = houseDressed() ? houseLook(`npc:${MAP}:${(MAP === "district" ? districtSeed() : placeSeed())}`, "civilian", (MAP === "district" ? districtSeed() : placeSeed()) ^ 0x5bd1e995) : null;
    if (!nl || !drawPerson(ctx, nl, "idle", npc.row, (now / 2600) % 1, px, py, h, false, undefined, npc)) figure(npcSpr.s, px, py, h, npc.row, false, 0, now, -1, -1, -1, false);
    const mark = npc.state === 0 ? "!" : npc.state === 2 ? "?" : npc.state === 1 ? "…" : "";
    if (mark) { ctx.font = `900 ${Math.max(14, TW * 0.26)}px system-ui`; ctx.textAlign = "center"; ctx.fillStyle = "#4fd1c5"; ctx.fillText(mark, px, py - h - 6 + Math.sin(now / 300) * 2); }
    label(px, py - h - (mark ? 26 : 10), npc.who, "#e8fbf8");
  }
  // A guard's gear clip (a body sheet) in uniform: the sheet's shirt and trousers recoloured navy (one row of the sheet
  // made the first time it is drawn); without its mask, tinted the way figure() tints the fallback guard
  function gearSheet(body: number, clip: string, row: number): Sprites | null {
    const q = guardGear[body]?.[clip];
    if (!q) return null;
    if (!q.cv) { q.cv = document.createElement("canvas"); q.cv.width = q.im.naturalWidth; q.cv.height = q.im.naturalHeight; Object.assign(q.cv, { naturalWidth: q.cv.width }); }
    if (!q.rows.has(row)) {
      q.rows.add(row);
      const W3 = q.cv.width, H3 = 294, y = row * H3, g = q.cv.getContext("2d", { willReadFrequently: true })!;
      const m = document.createElement("canvas"); m.width = W3; m.height = H3;
      const mg = m.getContext("2d", { willReadFrequently: true })!; mg.imageSmoothingEnabled = false; mg.drawImage(q.mask, 0, y, W3, H3, 0, 0, W3, H3);
      g.drawImage(q.im, 0, y, W3, H3, 0, y, W3, H3);
      const px = g.getImageData(0, y, W3, H3), d = px.data, md = mg.getImageData(0, 0, W3, H3).data;
      for (let i = 0; i < d.length; i += 4) {
        const id = Math.round(md[i]! / 85);
        if (!d[i + 3] || (id !== 1 && id !== 2)) continue;
        const l = (d[i]! * 0.26 + d[i + 1]! * 0.57 + d[i + 2]! * 0.17) / 255;
        const [r, gg, b] = id === 1 ? [62, 92, 168] : [34, 40, 64];
        d[i] = r * l * 1.6; d[i + 1] = gg * l * 1.6; d[i + 2] = b * l * 1.6;
      }
      g.putImageData(px, 0, y);
    }
    return { walk: [], idle: [], still: [], h: 0, w: 0, idleFps: 0, clips: { [clip]: q.cv as unknown as HTMLImageElement } };
  }
  function gearClip(sp: Sprites, clip: string, row: number, frame: number, px: number, py: number, h: number, body = 0): void {
    const uni = gearSheet(body, clip, ((row % 8) + 8) % 8);
    if (uni && drawClip(ctx, uni, clip, row, frame, px, py - h + TW * 0.03, h)) return;
    const top = py - h + TW * 0.03, W2 = Math.ceil(h * 1.4), H2 = Math.ceil(h * 1.25), oy = H2 - h - h * 0.12;
    if (scratch.width < W2 || scratch.height < H2) { scratch.width = W2; scratch.height = H2; }
    sctx.setTransform(1, 0, 0, 1, 0, 0); sctx.globalCompositeOperation = "source-over"; sctx.clearRect(0, 0, scratch.width, scratch.height);
    drawClip(sctx, sp, clip, row, frame, W2 / 2, oy, h);
    sctx.globalCompositeOperation = "source-atop"; sctx.fillStyle = "rgba(20,40,130,.55)"; sctx.fillRect(0, 0, scratch.width, scratch.height);
    sctx.globalCompositeOperation = "source-over";
    ctx.drawImage(scratch, 0, 0, W2, H2, px - W2 / 2, top - oy, W2, H2);
  }
  function drawZed(z: Zed, now: number): void {
    const [px, py] = P(z.x, z.y), t = now / 1000;
    if (z.guard) {   // a guard: a person (no zombie rig); "!" when they have seen you
      const sp = guardSpr[z.id % 2] ?? null, h = TW * 0.56 * 1.95, moving = z.state === "chase" || (z.state === "wander" && (z.dir[0] || z.dir[1]) !== 0);
      ctx.save(); ctx.globalAlpha = z.state === "dead" ? Math.max(0, 1 - Math.max(0, z.t - (BODY_S - 2)) / 2) : 1;
      ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
      const since = t - z.hitT, shove = t - (z.shoveT ?? -9);
      // their gear (the body sheets, in the uniform's blue): a strike is a baton swing
      // (wound back through the wind-up, the blow as it lands), the taser held up close, the cuffs while arresting you
      const cop = isCop(z);
      const gear: [string, number] | null = z.state === "dead" ? null : z.state === "windup" ? ["baton", (ZZ.windup - z.t) / ZZ.windup * 3.5]
        : shove < 0.4 ? ["baton", 3.5 + shove / 0.4 * 5.4] : since >= 0 && since < 0.5 ? null
        : cop && z.cuff ? ["cuffs", Math.min(1, z.cuff / COP.cuffS) * 8.99] : cop && z.tase && (z.aim || t - (z.shotT ?? -9) < 0.3) ? ["taser", t - (z.shotT ?? -9) < 0.3 ? 4 + (t - z.shotT!) / 0.3 * 4.9 : (t * 3) % 4] : null;
      // dressed in the wardrobe when you are: the police in the pack's police uniform, guards in field kit; a strike is
      // a punch (wound back through the wind-up), the cuffs a push, the taser the pistol's hold and fire
      const role: NpcRole = MAP === "district" && z.x < N + 4 ? "police" : "guard";
      const gl = houseDressed() ? houseLook(`g:${MAP}:${z.id}`, role, (MAP === "district" ? districtSeed() : placeSeed()) ^ (z.id * 7919)) : null;
      const [wkey, wph] = z.state === "dead" ? ["death", Math.min(1, z.t / 1.1)] : z.state === "windup" ? ["punch", Math.min(0.45, (ZZ.windup - z.t) / ZZ.windup * 0.45)]
        : shove < 0.4 ? ["punch", 0.45 + shove / 0.4 * 0.55] : since >= 0 && since < 0.5 ? ["hurt", since / 0.5]
        : z.cuff ? ["pushlight", (t / 0.9) % 1] : t - (z.shotT ?? -9) < 0.3 ? ["pistolfire", (t - z.shotT!) / 0.3] : z.aim ? ["pistolhold", (t / 2) % 1]
        : moving ? [z.state === "chase" ? "run" : "walk", (z.walked / (z.state === "chase" ? 3.36 : 1.28)) % 1] : ["idle", (t / 2.6) % 1];
      if (gl && drawPerson(ctx, gl, wkey as string, z.row, wph as number, px, py, h, false, undefined, z)) { /* drawn */ }
      else if (gear && sp?.clips?.[gear[0]]) gearClip(sp, gear[0], z.row, gear[1], px, py, h, z.id % 2);
      else figure(sp, px, py, h, z.row, moving, z.walked, now, z.state === "windup" ? (ZZ.windup - z.t) * 0.6 : t - (z.shoveT ?? -9) < 0.4 ? t - z.shoveT! : -1, z.state === "dead" ? z.t : -1, t - z.hitT, false, -1, "rgba(20,40,130,.55)");   // (a uniform: a dark blue tint)
      if (z.state !== "dead") {
        ctx.font = `800 ${Math.max(9, TW * 0.13)}px system-ui`; ctx.textAlign = "center"; ctx.fillStyle = "rgba(255,120,110,.95)"; ctx.fillText(MAP === "district" && z.x < N + 4 ? "POLICE" : "GUARD", px, py - h - 4);
        if (z.state === "chase" || z.state === "windup") { ctx.fillStyle = "#ff5a4e"; ctx.font = `900 ${Math.max(14, TW * 0.26)}px system-ui`; ctx.fillText("!", px, py - h - 18); }
        if (z.hp < ZZ.hp) { const w = TW * 0.5; ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(px - w / 2, py - h - 2, w, 4); ctx.fillStyle = "#e0584c"; ctx.fillRect(px - w / 2, py - h - 2, w * z.hp / ZZ.hp, 4); }
        if (z.cuff) {   // being cuffed: a bar over your head that fills until you are arrested
          const [mx, my] = P(me.x, me.y), w = TW * 0.9, f = Math.min(1, z.cuff / COP.cuffS);
          ctx.fillStyle = "rgba(0,0,0,.65)"; ctx.fillRect(mx - w / 2, my - h - 24, w, 7); ctx.fillStyle = "#8fb4ff"; ctx.fillRect(mx - w / 2, my - h - 24, w * f, 7);
          ctx.font = `800 ${Math.max(9, TW * 0.13)}px system-ui`; ctx.fillStyle = "#cfe0ff"; ctx.fillText("ARRESTING", mx, my - h - 28);
        }
      }
      ctx.restore();
      return;
    }
    const fade = z.state === "dead" ? Math.max(0, 1 - Math.max(0, z.t - (BODY_S - 2)) / 2) : 1;
    ctx.save(); ctx.globalAlpha = fade;
    ctx.fillStyle = "rgba(0,0,0,.35)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.22, TW * 0.11, 0, 0, Math.PI * 2); ctx.fill();
    const spec = PROFILE[z.typeId ?? "walker"];
    const scale = TW * .56 * 1.9 * spec.size / 200;
    const mask = z.missing ?? 0;
    const h = scale * ((mask & 12) === 12 ? (mask & 16 ? 54 : 94) : mask & 16 ? 139 : 200);
    // dying (owner: "the way zombies die i dont like"): an intact walker (the art's own plum-shirt zombie) plays the
    // death sheet (it crumples, 9 frames in its direction), then lies in the dead pose until the body fades. Every
    // other type (its own costume) and any zombie that lost a limb or its head keeps the jointed rig, which buckles at
    // the knees and tips over (zedRig.ts): the sheet would change its clothes or put the limb back. One actor is only
    // ever drawn one way per frame.
    if (z.state === "dead" && !mask && (z.typeId ?? "walker") === "walker" && zspr?.clips?.death) {
      const hh = TW * 0.56 * 1.9 * spec.size, top = py - hh + TW * 0.03;
      const frames = 9, fps = 10, f = z.t * fps;   // (the sheet's own pace: 0.9 s to the ground)
      if (f < frames - 0.5 || !zspr.clips.dead) drawClip(ctx, zspr, "death", z.row, Math.min(frames - 1, f), px, top, hh);
      else drawClip(ctx, zspr, "dead", z.row, 0, px, top, hh);
    } else {
      ctx.save(); ctx.translate(px, py); ctx.scale(scale, scale);
      rig(ctx, heads, z, t); ctx.restore();
    }
    if (z.state === "dead" && z.body && searching?.st === z.body) {
      const [gx, gy] = P(z.x, z.y, 0.9), f = Math.min(1, searching.t / SEARCH_S);
      ctx.lineWidth = 4; ctx.strokeStyle = "rgba(0,0,0,.5)"; ctx.beginPath(); ctx.arc(gx, gy, 11, 0, Math.PI * 2); ctx.stroke();
      ctx.strokeStyle = "#ffd27a"; ctx.beginPath(); ctx.arc(gx, gy, 11, -Math.PI / 2, -Math.PI / 2 + f * Math.PI * 2); ctx.stroke();
    } else if (z.state === "dead" && z.t > 0.8 && !(z.body && srvStash.get(z.body)?.count === 0)) {
      const [gx, gy] = P(z.x, z.y, 0.7), gl = 0.5 + 0.5 * Math.sin(now / 250 + z.id);
      ctx.fillStyle = `rgba(255,230,140,${0.3 + 0.4 * gl})`; ctx.beginPath(); ctx.arc(gx, gy, 2.5 + gl * 1.5, 0, Math.PI * 2); ctx.fill();
    }
    if (z.state === "windup") { ctx.fillStyle = "#ff5a4e"; ctx.font = `900 ${Math.max(14, TW * 0.26)}px system-ui`; ctx.textAlign = "center"; ctx.fillText("!", px, py - h - 6); }
    else if (z.state === "chase") { ctx.fillStyle = "rgba(255,90,78,.8)"; ctx.beginPath(); ctx.arc(px, py - h - 8, 3, 0, Math.PI * 2); ctx.fill(); }
    if (z.state !== "dead" && z.hp < (z.max ?? ZZ.hp)) { const w = TW * 0.5 * (spec.size); ctx.fillStyle = "rgba(0,0,0,.6)"; ctx.fillRect(px - w / 2, py - h - 2, w, 4); ctx.fillStyle = (mask & 16) ? "#f4ad3e" : z.typeId === "brute" ? "#b53a2e" : "#e0584c"; ctx.fillRect(px - w / 2, py - h - 2, w * z.hp / (z.max ?? ZZ.hp), 4); }
    ctx.restore();
  }
  function label(x: number, y: number, text: string, col: string): void {
    ctx.font = `800 ${Math.max(11, TW * 0.17)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    const w = ctx.measureText(text).width + 16;
    ctx.fillStyle = "rgba(8,10,14,.8)"; ctx.beginPath(); ctx.roundRect(x - w / 2, y - 11, w, 22, 11); ctx.fill();
    ctx.fillStyle = col; ctx.fillText(text, x, y + 0.5);
  }

  let hpShown = -1;
  function drawHp(): void {
    if (hp === hpShown) return;
    hpShown = hp;
    const el = $("xr-hp");
    (el.querySelector("i") as HTMLElement).style.width = `${hp / ME_HP * 100}%`;
    el.querySelector("b")!.textContent = `${hp}`;
    el.classList.toggle("low", hp < 35);
  }
  // the minimap (owner: "an improved mini map"): a round radar centred on you, turned to the camera (screen up is up
  // on the radar too, so WASD reads the same on both), the yard drawn once at 10 px a tile, then over it the zombies
  // near you (red), the others (teammates blue, rivals red), stashes not yet searched, the way out once found (a green
  // flag) and the supply truck in zombie mode; what is off the radar sits on its rim with an arrow. It pulls out a
  // little while you sprint.
  const mini = $("xr-mini") as HTMLCanvasElement, mctx = mini.getContext("2d")!;
  let miniBase: HTMLCanvasElement | null = null, miniR = 10.5;
  const MB = 10;   // base bitmap pixels per tile
  function drawMini(): void {
    if (!miniBase) {
      miniBase = document.createElement("canvas"); miniBase.width = N * MB; miniBase.height = N * MB;
      const b = miniBase.getContext("2d")!, S = MB, W = N * MB;
      b.fillStyle = "#23272d"; b.fillRect(0, 0, W, W);
      const road = "#4b5159";
      if (MAP === "district") {
        b.fillStyle = road; b.fillRect(ROAD_A * S, 0, (ROAD_B - ROAD_A) * S, W); b.fillRect(0, ROAD_A * S, W, (ROAD_B - ROAD_A) * S);
      } else if (MAP === "farm") {
        b.fillStyle = "#22362a"; b.fillRect(0, 0, W, W);
        b.fillStyle = "#4d4334"; b.fillRect(20 * S, 0, 2 * S, W); b.fillRect(22 * S, 34 * S, W, 2 * S);
      } else b.fillStyle = road, b.fillRect(0, ROAD_EW[0] * S, W, (ROAD_EW[1] - ROAD_EW[0]) * S);
      if (MAP === "yard") b.fillRect(ROAD_NS[0] * S, 0, (ROAD_NS[1] - ROAD_NS[0]) * S, W);
      for (const o of objs) {
        if (o.kind === "lamp" || o.kind === "bollard" || (o.kind === "prop" && !o.prop && o.col !== "water") || o.ph !== undefined && o.ph >= 4 && o.w < 1) continue;
        const x = o.x * S, y = o.y * S, w = Math.max(1.5, o.w * S), d = Math.max(1.5, o.d * S);
        if (o.col === "water") { b.fillStyle = "#1d3a45"; b.fillRect(x, y, w, d); continue; }
        const wall = o.kind === "wall" || o.kind === "fence" || o.kind === "iwall";
        b.fillStyle = wall ? "#8b929b" : o.kind === "container" ? (o.col ?? "#777") : o.kind === "car" ? "#555c65" : "#3b4149";
        if (o.round) { b.beginPath(); b.arc(x + o.w * S / 2, y + o.d * S / 2, Math.max(1, o.w * S / 2), 0, Math.PI * 2); b.fill(); }
        else {
          b.fillRect(x, y, w, d);
          if (!wall && o.kind !== "car" && o.w * o.d > 4) { b.strokeStyle = "rgba(160, 170, 182, .35)"; b.lineWidth = 1; b.strokeRect(x + .5, y + .5, w - 1, d - 1); }
        }
        if (o.kind === "container") { b.fillStyle = "rgba(20, 23, 28, .35)"; b.fillRect(x, y, w, d); }
      }
    }
    // the canvas at the screen's pixel density
    const dpr = Math.min(2, window.devicePixelRatio || 1), size = mini.clientWidth || 150, px = Math.round(size * dpr);
    if (mini.width !== px) { mini.width = px; mini.height = px; }
    const c = size / 2, rim = c - 2;
    miniR += ((me.sprinting ? 15 : 10.5) - miniR) * 0.06;   // (a subtle pull out while sprinting)
    const k = rim / miniR, R2 = Math.SQRT1_2;
    const toR = (x: number, y: number): [number, number] => { const dx = x - me.x, dy = y - me.y; return [c + (dx - dy) * R2 * k, c + (dx + dy) * R2 * k]; };
    const m = mctx;
    m.setTransform(dpr, 0, 0, dpr, 0, 0);
    m.clearRect(0, 0, size, size);
    m.save();
    m.beginPath(); m.arc(c, c, rim, 0, Math.PI * 2); m.clip();
    m.fillStyle = "#15181c"; m.fillRect(0, 0, size, size);
    m.save();
    m.translate(c, c); m.rotate(Math.PI / 4); m.scale(k, k); m.translate(-me.x, -me.y);
    m.imageSmoothingEnabled = true;
    m.drawImage(miniBase, 0, 0, N, N);
    m.restore();
    // a soft vignette towards the rim
    const vg = m.createRadialGradient(c, c, rim * 0.55, c, c, rim);
    vg.addColorStop(0, "rgba(10, 12, 15, 0)"); vg.addColorStop(1, "rgba(10, 12, 15, .55)");
    m.fillStyle = vg; m.fillRect(0, 0, size, size);
    const inside = (x: number, y: number, pad = 0): boolean => Math.hypot(x - c, y - c) <= rim - pad;
    const dot = (x: number, y: number, r: number, fill: string): void => {
      m.beginPath(); m.arc(x, y, r, 0, Math.PI * 2); m.fillStyle = fill; m.fill();
      m.lineWidth = 1.2; m.strokeStyle = "rgba(8, 10, 13, .85)"; m.stroke();
    };
    for (const st of stashes) if (st.x > 0 && !(st.secret && !st.found) && !emptyStash(st) && !(srv ? searched.has(st) : st.revealed)) {
      const [x, y] = toR(st.x, st.y); if (!inside(x, y, 2)) continue;
      m.fillStyle = "#ffd27a"; m.fillRect(x - 2, y - 2, 4, 4); m.strokeStyle = "rgba(8, 10, 13, .8)"; m.lineWidth = 1; m.strokeRect(x - 2, y - 2, 4, 4);
    }
    for (const z of zs) if (z.state !== "dead" && Math.hypot(z.x - me.x, z.y - me.y) < ZZ.lose) { const [x, y] = toR(z.x, z.y); if (inside(x, y, 2)) dot(x, y, 3, "#ff4f45"); }
    for (const pr of peers.values()) { const [x, y] = toR(pr.x, pr.y); if (inside(x, y, 3)) dot(x, y, 3.6, friendly(pr) ? "#5fb4ff" : "#ff6a5e"); }
    // markers that stay on the radar: inside it where they are, else on the rim with an arrow pointing out to them
    const marker = (wx: number, wy: number, col: string, draw: (x: number, y: number) => void): void => {
      let [x, y] = toR(wx, wy);
      const edge = rim - 11;
      if (!inside(x, y, 11)) {
        const a = Math.atan2(y - c, x - c);
        x = c + Math.cos(a) * edge; y = c + Math.sin(a) * edge;
        m.save(); m.translate(c + Math.cos(a) * (rim - 3), c + Math.sin(a) * (rim - 3)); m.rotate(a);
        m.beginPath(); m.moveTo(2, 0); m.lineTo(-4, -4); m.lineTo(-4, 4); m.closePath(); m.fillStyle = col; m.fill();
        m.restore();
      }
      draw(x, y);
    };
    if (found) for (const z of zones) {
      const [zx, zy] = toR(z.x, z.y);
      if (inside(zx, zy, 4)) { m.beginPath(); m.arc(zx, zy, Math.max(4, z.r * R2 * k), 0, Math.PI * 2); m.fillStyle = "rgba(93, 255, 154, .22)"; m.fill(); }
      marker(z.x, z.y, "#5dff9a", (x, y) => {
        m.beginPath(); m.arc(x, y, 7.5, 0, Math.PI * 2); m.fillStyle = "#1f6b40"; m.fill(); m.lineWidth = 1.5; m.strokeStyle = "#0b0d10"; m.stroke();
        m.fillStyle = "#e9fff1"; m.fillRect(x - 2.6, y - 4.2, 1.4, 8.4);
        m.beginPath(); m.moveTo(x - 1.2, y - 4.2); m.lineTo(x + 4, y - 2.4); m.lineTo(x - 1.2, y - 0.6); m.closePath(); m.fillStyle = "#5dff9a"; m.fill();
      });
    }
    if (waves && kiosk) marker(kiosk.x + kiosk.w / 2, kiosk.y + kiosk.d / 2, "#ffd27a", (x, y) => {
      m.beginPath(); m.arc(x, y, 7.5, 0, Math.PI * 2); m.fillStyle = "#6b5018"; m.fill(); m.lineWidth = 1.5; m.strokeStyle = "#0b0d10"; m.stroke();
      m.fillStyle = "#ffe3a0"; m.font = "800 10px Inter, system-ui, sans-serif"; m.textAlign = "center"; m.textBaseline = "middle"; m.fillText("$", x, y + 0.5);
    });
    // you: an arrow the way you face, over a soft glow
    const [fx2, fy2] = facingVec(), fa = Math.atan2((fx2 - fy2) * R2, -(fx2 + fy2) * R2);
    const glow = m.createRadialGradient(c, c, 1, c, c, 14);
    glow.addColorStop(0, "rgba(255, 255, 255, .28)"); glow.addColorStop(1, "rgba(255, 255, 255, 0)");
    m.fillStyle = glow; m.fillRect(c - 14, c - 14, 28, 28);
    m.save(); m.translate(c, c); m.rotate(fa);
    m.beginPath(); m.moveTo(0, -8); m.lineTo(6, 6); m.lineTo(0, 3); m.lineTo(-6, 6); m.closePath();
    m.lineJoin = "round"; m.lineWidth = 2.5; m.strokeStyle = "#0b0d10"; m.stroke(); m.fillStyle = "#ffffff"; m.fill();
    m.restore();
    m.restore();
    // the rim, and north on it (the yard's north: up and to the right, the camera looks across the yard)
    m.beginPath(); m.arc(c, c, rim, 0, Math.PI * 2); m.lineWidth = 3; m.strokeStyle = "rgba(8, 10, 13, .9)"; m.stroke();
    m.beginPath(); m.arc(c, c, rim - 1.5, 0, Math.PI * 2); m.lineWidth = 1; m.strokeStyle = "rgba(255, 255, 255, .22)"; m.stroke();
    const [nx, ny] = [c + R2 * (rim - 8), c - R2 * (rim - 8)];
    m.beginPath(); m.arc(nx, ny, 6.5, 0, Math.PI * 2); m.fillStyle = "rgba(14, 16, 20, .92)"; m.fill();
    m.fillStyle = "#e8ecf0"; m.font = "800 8.5px Inter, system-ui, sans-serif"; m.textAlign = "center"; m.textBaseline = "middle"; m.fillText("N", nx, ny + 0.5);
  }
  let duelHtml = "";
  const esc = (t: string): string => t.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);
  function hud(): void {
    const m = Math.floor(clock / 60), s = Math.floor(clock % 60);
    const c = $("xr-clock"); c.textContent = `${m}:${String(s).padStart(2, "0")}`; c.classList.toggle("low", clock < 60);
    if (duel) {
      c.textContent = "Duel"; c.classList.remove("low");
      $("xr-compass").innerHTML = `<i class="q">⚔️</i><span><b>${knockouts} knockout${knockouts === 1 ? "" : "s"}</b>down ${downs} time${downs === 1 ? "" : "s"}</span>`;
      const pr = $("xr-prompt");
      if (hp <= 0) { pr.hidden = false; pr.textContent = "Knocked out: back in a moment"; } else pr.hidden = true;
      const rows = [{ name: `${room?.me.name ?? hooks.name} (you)`, ko: knockouts, dw: downs }, ...[...peers.values()].map((q) => ({ name: q.name, ko: q.ko ?? 0, dw: q.downs ?? 0 }))].sort((a, b) => b.ko - a.ko || a.dw - b.dw);
      const html = `<b>Duel</b>${peers.size ? "" : `<span>Waiting for someone: send them the link</span><button type="button" class="xr-copy" data-copylink>Copy invite link</button>`}${rows.map((r) => `<span>${esc(r.name)} · ${r.ko} KO · ${r.dw} down</span>`).join("")}`;
      if (html !== duelHtml) { duelHtml = html; $("xr-wave").innerHTML = html; }
      return;
    }
    if (waves) {
      c.textContent = wave ? `Wave ${wave}` : "Ready"; c.classList.remove("low");
      $("xr-compass").innerHTML = `<i class="q">🧟</i><span><b>Zombie mode</b>best: wave ${best()}</span>`;
      const pr = $("xr-prompt"), bd = nearRepair();
      if (placing) { pr.hidden = false; pr.innerHTML = `Placing: ${placing.good.label} · click to build · <kbd>R</kbd> turn · <kbd>Esc</kbd> cancel`; }
      else if (shopOpen() || ((ground || dive || jump >= 0) && !downedUntil)) pr.hidden = true;   // (down or diving: nothing to use)
      else if (nearKiosk()) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Shop at the supply truck`; }
      else if (bd) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Repair ($${Math.ceil((bd.max - bd.hp) / 4)})`; }
      else if (searching) { pr.hidden = false; pr.textContent = `Searching the ${searching.st.label.toLowerCase()}…`; }
      else if (downedUntil) { pr.hidden = false; pr.textContent = `You're down: a teammate can pick you up · ${Math.max(0, Math.ceil(downedUntil - performance.now() / 1000))} s`; }
      else if (reviving) { pr.hidden = false; pr.textContent = `Picking up ${peers.get(reviving.id)?.name ?? "them"}…`; }
      else if (nearDowned()) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Pick up ${nearDowned()!.name}`; }
      else if (nearLoose()) { pr.hidden = false; pr.innerHTML = `<kbd>${K("use")}</kbd> Pick up the ${esc(nearLoose()!.label.toLowerCase())}`; }
      else { const dr = nearDoor(), st2 = nearStash(), zb = nearBody();
        if (dr && (!st2 || Math.hypot(dr.x - me.x, dr.y - me.y) <= rectDist(stashBox(st2), me.x, me.y) + 0.35)) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> ${dr.label}`; }
        else if (st2) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Search the ${st2.label.toLowerCase()}`; }
        else if (zb) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Search the body`; }
        else pr.hidden = true; }
      return;
    }
    const inRoom = roomAt(me.x, me.y);
    const exitDoor = inRoom ? doors.find((d) => d.label === "Go back out" && roomAt(d.x, d.y) === inRoom) : undefined;
    const z = exitDoor ? { q: { x: exitDoor.x, y: exitDoor.y, r: 0, name: "Way out" }, d: Math.hypot(exitDoor.x - me.x, exitDoor.y - me.y) }
      : zones.map((q) => ({ q, d: Math.hypot(q.x - me.x, q.y - me.y) })).sort((a, b) => a.d - b.d)[0]!;
    const [ax, ay] = P(z.q.x, z.q.y), [bx, by] = P(me.x, me.y);
    mini.style.visibility = inRoom ? "hidden" : "visible";
    $("xr-compass").innerHTML = exitDoor || found ? `<i style="transform:rotate(${Math.atan2(ay - by, ax - bx) * 180 / Math.PI}deg)">➜</i><span><b>${z.q.name}</b>${Math.round(z.d * 1.5)} m</span>`
      : `<i class="q">?</i><span><b>Find the way out</b>one exit is open: look for the green flare</span>`;
    for (const q of stashes) if (q.secret && !q.found && Math.hypot(q.x - me.x, q.y - me.y) < 1.3) { q.found = true; flash("You notice something hidden here…"); play("ok"); }
    const pr = $("xr-prompt"), st2 = nearStash(), dr = nearDoor(), body = nearBody(), dn = nearDowned();
    if (open || ((ground || dive || jump >= 0) && !inZone && !downedUntil)) pr.hidden = true;
    else if (downedUntil) { pr.hidden = false; pr.textContent = `You're down: your party can pick you up · ${Math.max(0, Math.ceil(downedUntil - performance.now() / 1000))} s`; }
    else if (reviving) { pr.hidden = false; pr.textContent = `Picking up ${peers.get(reviving.id)?.name ?? "them"}…`; }
    else if (dn) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Pick up ${dn.name}`; }
    else if (nearLoose() && !srv?.isOpen()) { pr.hidden = false; pr.innerHTML = `<kbd>${K("use")}</kbd> Pick up the ${esc(nearLoose()!.label.toLowerCase())}`; }
    else if (haul?.active) { pr.hidden = false; pr.innerHTML = haul.active.kind === "lift" ? `<kbd>W</kbd><kbd>S</kbd> drive · <kbd>A</kbd><kbd>D</kbd> turn · <kbd>E</kbd> Climb out` : `<kbd>WASD</kbd> push · <kbd>E</kbd> Let go of the cart`; }
    else if (haulTarget() && !searching && !srv?.isOpen()) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> ${haulTarget()!.kind === "lift" ? "Drive the forklift" : "Push the cart"}`; }
    else if (nearNpc() && !searching && !srv?.isOpen()) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Talk to ${npc!.who}`; }
    else if (dr && !srv?.isOpen() && !searching && (!st2 || Math.hypot(dr.x - me.x, dr.y - me.y) <= rectDist(stashBox(st2), me.x, me.y) + 0.35)) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> ${dr.label}`; }
    else if (body && !st2 && !srv?.isOpen() && !searching) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> Search the body`; }
    else if (inZone) { pr.hidden = false; pr.textContent = `Hold on… out in ${Math.ceil(EXTRACT_S - inZone.t)}`; }
    else if (srv && searching) { pr.hidden = false; pr.textContent = `Searching the ${searching.st.label.toLowerCase()}…`; }
    else if (srv?.isOpen()) pr.hidden = true;
    else if (st2) { pr.hidden = false; pr.innerHTML = `<kbd>E</kbd> ${(srv ? searched.has(st2) : st2.revealed) ? "Open" : "Search"} the ${st2.label.toLowerCase()}`; }
    else pr.hidden = true;
  }
  let bagHtml = "";
  function drawBag(): void {
    if (srv) {
      const sp = Math.round(srv.speed() * 100);
      const html = `<h5>Carrying <small>${srv.carry()}</small></h5><p class="xr-carry ${sp < 75 ? "over" : sp < 100 ? "heavy" : ""}">${sp >= 100 ? "Full speed" : `Weighed down · speed ${sp}%`}</p><p class="xr-keys"><b>I</b> inventory · <b>1–9</b> hotbar</p>`;
      if (html !== bagHtml) { bagHtml = html; $("xr-bag").innerHTML = html; }
      return;
    }
    const total = bag.reduce((t, l) => t + l.value, 0), kg = bagKg();
    $("xr-bag").innerHTML = `<h5>Raid bag <small>${bag.length}/${BAG_SLOTS} · $${total}</small></h5>${weightBar(kg, loadFactor(kg))}<div>${Array.from({ length: BAG_SLOTS }, (_, i) => bag[i] ? `<span style="--rc:${RARITY[bag[i]!.rarity].col}" title="${bag[i]!.label} ($${bag[i]!.value}, ${kgText(bag[i]!.kg)})">${bag[i]!.icon}</span>` : "<span></span>").join("")}</div>`;
  }
  let flashTimer = 0;
  function flash(text: string): void {
    const pr = $("xr-help"); pr.textContent = text; pr.classList.add("hot");
    clearTimeout(flashTimer); flashTimer = window.setTimeout(() => { pr.classList.remove("hot"); pr.textContent = HELP; }, 2200);
  }
  function finish(extracted: boolean, died = false): void {
    voices.close();
    if (live()) { const b2 = best(); try { if (wave > b2) localStorage.setItem(BEST_KEY, String(wave)); } catch { /* not kept */ } void finishRaid(extracted, died); return; }
    if (waves) { gameOver(); return; }
    if (srv && raidId) { void finishRaid(extracted, died); return; }
    over = true; open = null; inZone = null; drawLoot();
    play(extracted ? "coin" : "no");
    const total = bag.reduce((t, l) => t + l.value, 0);
    $("xr-over").innerHTML = `<div class="xr-overbox ${extracted ? "won" : "lost"}"><h2>${extracted ? "Extracted" : died && timedOut ? "Out of time" : died ? "You died" : "Missing in action"}</h2>
      <p>${extracted ? `You got out with ${bag.length} thing${bag.length === 1 ? "" : "s"} (${kgText(bagKg())}), worth about $${total}.` : died ? (timedOut ? "Time ran out before you found the way out. Everything in the bag is lost." : `${killedBy ? `${killedBy} knocked you out` : "The zombies got you"}. Everything in the bag is lost.`) : "The raid clock ran out before you got out. Everything in the bag is lost."}</p>
      ${extracted && bag.length ? `<ul>${bag.map((l) => `<li style="--rc:${RARITY[l.rarity].col}">${l.icon} ${l.label} <small>$${l.value}</small></li>`).join("")}</ul>` : ""}
      <p class="xr-note">Playing as a guest: sign in and what you find goes into your real inventory.</p>
      <div class="xr-btns"><button type="button" class="xr-gold" data-x="again">${waves ? "Play again" : "Raid again"}</button>${hooks.onLobby ? `<button type="button" class="xr-ghost" data-x="lobby">Change map or mode</button>` : ""}<button type="button" class="xr-ghost" data-x="leave">Leave</button></div></div>`;
    $("xr-over").hidden = false;
    hooks.onDone?.({ extracted, loot: [...bag] });
  }
  // ---- the end of a server raid: out, keep or sell each find (selling also makes room in a full inventory)
  let finds: RaidFind[] = [];
  const selling = new Set<number>();
  const money = (n: number): string => `$${n.toLocaleString("en-US")}`;
  // (090) the XP a run earned: its kills' (zombie mode) and its end's, shown at the end with the level bar
  let runXp = 0, lastXp: XpGain | null = null, runLevelUp = false, luShown = false, luKnown = false;
  const runUnlocked: Unlock[] = [];
  // an XP answer: its XP, and on a level up what it unlocked (092), kept for the end of the run
  function gainXp(r: XpGain): void {
    if (!r.xp) return;
    runXp += r.xp; lastXp = r;
    if (r.levelUp) {
      runLevelUp = true; play("ok"); if (r.unlocked) luKnown = true;
      for (const u of r.unlocked ?? []) if (!runUnlocked.some((x) => x.kind === u.kind && x.name === u.name)) runUnlocked.push(u);
      // shown here: the map need not show it again (app.ts showLevel)
      if (r.level) { try { localStorage.setItem(`ow.lvlseen.${hooks.name}`, String(r.level)); } catch { /* private mode */ } }
    }
  }
  function xpLine(): string {
    const g = lastXp;
    if (!runXp || !g || g.level === undefined) return "";
    const span = Math.max(1, (g.xpNext ?? 0) - (g.xpFloor ?? 0)), into = Math.max(0, Math.min(span, (g.xpTotal ?? 0) - (g.xpFloor ?? 0)));
    // the level-up card over the end screen, once (what the run's level ups unlocked)
    if (runLevelUp && !luShown) { luShown = true; const lv = g.level, t = g.levelTitle ?? ""; setTimeout(() => showLevelUp(lv, t, runUnlocked, null, undefined, luKnown), 700); }
    const un = runUnlocked.length ? `<div class="xr-unl">Unlocked: ${runUnlocked.slice(0, 6).map((u) => `<span>${u.name.replace(/[&<>"']/g, "")}</span>`).join("")}${runUnlocked.length > 6 ? `<span>+${runUnlocked.length - 6} more</span>` : ""}</div>` : "";
    return `<div class="xr-xp${runLevelUp ? " up" : ""}"><b>+${runXp} XP</b>${runLevelUp ? "<em>Level up!</em>" : ""}<span>Level ${g.level}${g.levelTitle ? ` · ${g.levelTitle}` : ""}</span><i><u style="width:${Math.round(into / span * 100)}%"></u></i></div>${un}`;
  }
  async function finishRaid(extracted: boolean, died: boolean): Promise<void> {
    over = true; searching = null; inZone = null; srv!.close();
    const box = (cls: string, body: string): void => { $("xr-over").innerHTML = `<div class="xr-overbox ${cls}">${body}</div>`; $("xr-over").hidden = false; };
    box("", "<h2>…</h2><p>Settling up…</p>");
    let r: RaidEnd;
    try { r = await srv!.end(raidId, extracted, died); } catch (e) { box("lost", `<h2>Something went wrong</h2><p>${e instanceof Error ? e.message : String(e)}</p>${endBtns()}`); return; }
    play(r.state === "out" ? "coin" : "no");
    gainXp(r);
    hooks.onDone?.({ extracted: r.state === "out", loot: [] });
    if (r.state !== "out") { box("lost", `<h2>${arrested ? "Arrested" : r.state === "dead" ? (timedOut ? "Out of time" : "You died") : "Missing in action"}</h2>${arrested ? "<p>The police took you in. What you found here was taken as evidence.</p>" : ""}<p>${timedOut && r.state === "dead" ? "Time ran out before you found the way out. " : ""}${r.line}</p>${xpLine()}${endBtns()}`); return; }
    finds = r.finds; selling.clear();
    drawCashout(r.line);
  }
  function drawCashout(line: string): void {
    const total = finds.filter((f) => selling.has(f.slot)).reduce((t, f) => t + f.sell, 0);
    $("xr-over").innerHTML = `<div class="xr-overbox won wide"><h2>Extracted</h2><p>${finds.length ? line : "You got out, empty-handed."}</p>${xpLine()}
      ${finds.length ? `<div class="xr-finds">${finds.map((f) => `<div class="xr-find${selling.has(f.slot) ? " sell" : ""}"><span class="xr-fic">${srv!.icon(f.icon)}</span>
          <b>${f.label}<small>${(f.weightG / 1000).toFixed(1)} kg · worth ${money(f.price)}</small></b>
          <div class="xr-seg"><button type="button" data-keep="${f.slot}" class="${selling.has(f.slot) ? "" : "on"}">Keep</button><button type="button" data-sell="${f.slot}" class="${selling.has(f.slot) ? "on" : ""}">Sell ${money(f.sell)}</button></div></div>`).join("")}</div>
        <p class="xr-note">What you keep stays in your inventory. Inventory full? Sell things here to make room.</p>
        <div class="xr-btns"><button type="button" class="xr-ghost" data-x="sellall">Sell all</button><button type="button" class="xr-ghost" data-x="keepall">Keep all</button>
          <button type="button" class="xr-gold" data-x="cash">${total ? `Sell for ${money(total)}, keep the rest` : "Keep everything"}</button></div>` : endBtns()}</div>`;
    $("xr-over").hidden = false;
  }
  const endBtns = (): string => `<div class="xr-btns"><button type="button" class="xr-gold" data-x="again">${waves ? "Play again" : "Raid again"}</button>${hooks.onLobby ? `<button type="button" class="xr-ghost" data-x="lobby">Change map or mode</button>` : ""}<button type="button" class="xr-ghost" data-x="leave">Leave</button></div>`;
  $("xr-over").addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const keep = t.closest<HTMLElement>("[data-keep]"), sell = t.closest<HTMLElement>("[data-sell]");
    if (keep) { selling.delete(Number(keep.dataset.keep)); play("click"); drawCashout(""); return; }
    if (sell) { selling.add(Number(sell.dataset.sell)); play("click"); drawCashout(""); return; }
    const x = t.closest<HTMLElement>("[data-x]")?.dataset.x;
    if (x === "sellall") { for (const f of finds) selling.add(f.slot); drawCashout(""); }
    else if (x === "keepall") { selling.clear(); drawCashout(""); }
    else if (x === "cash") {
      void srv!.cash(raidId, [...selling]).then((r) => {
        play(r.cash ? "coin" : "click");
        $("xr-over").innerHTML = `<div class="xr-overbox won"><h2>Done</h2><p>${r.line}</p>${endBtns()}</div>`;
      }).catch((err: unknown) => flash(err instanceof Error ? err.message : String(err)));
    } else if (x === "stay") { $("xr-over").hidden = true; }
    else if (x === "quit") { $("xr-over").hidden = true; finish(false); }
    else if (x === "leaverun") { $("xr-over").hidden = true; finish(true); }
    else if (x === "again") { close(); openExtraction(host, hooks); } else if (x === "leave") hooks.onClose(); else if (x === "lobby") (hooks.onLobby ?? hooks.onClose)();
  });

  $("xr-talk").addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-talk]")?.dataset.talk;
    if (!t || !npc) return;
    if (t === "help" && npc.state === 0) { npc.state = 1; flash(`Find ${npc.who}'s keys: search the place`); }
    $("xr-talk").hidden = true;
  });
  drawBag();
  window.addEventListener("opendistrict:throw", throwItem);
  raf = requestAnimationFrame(frame);
(root as HTMLElement & { state?: () => unknown }).state = () => ({ jump: jump >= 0 ? jump : null, crouch, prone: groundPose(), crawl: groundPose()?.mode === "crawl", crawlCycle, holdLanding, sprinting: me.sprinting, gunOut, dive: dive?.t ?? -1, kicking: !!strike, x: me.x, y: me.y, row: me.row, moveRow: gaitState.travel, legs: selectLayers(motion(performance.now() / 1000)).row, upper: selectLayers(motion(performance.now() / 1000)).upper, phase: gaitState.phase, aim: aimVec(), clock, bag: bag.length, kg: bagKg(), over, open: open?.st.label ?? null, raid: raidId, hp, zombies: zs.map((z) => ({ x: +z.x.toFixed(2), y: +z.y.toFixed(2), hp: z.hp, state: z.state, type: z.typeId, strike: z.strike, missing: z.missing ?? 0, headless: z.headless ?? 0 })), searching: !!searching, invOpen: !!srv?.isOpen(), speed: srv?.speed() ?? null, revealed: open?.st.revealed ?? 0, inZone: inZone?.t ?? 0, act: meAct?.clip ?? null, kickT, shots: tracers.map((t) => +Math.hypot(t.x1 - t.x0, t.y1 - t.y0).toFixed(2)), hostId: hostId(), myId, unacked: room?.unacked ?? 0, update: updateWanted(), zids: zs.filter((z) => z.state !== "dead").map((z) => [z.id, Math.ceil(z.hp), z.missing ?? 0]), credited: paidIds.size, peers: [...peers.values()].map((p) => ({ name: p.name, x: +p.x.toFixed(2), y: +p.y.toFixed(2), hp: p.hp, dead: p.dead, jump: peerJump(p, performance.now() / 1000) })), host: !guest(), wave, kills, cash, waveLeft, downed: downedUntil > 0, knockouts, downs, roomName: room?.name ?? null, thrown: thrown.length, loose: loose.map((l) => ({ kind: l.kind, x: +l.x.toFixed(2), y: +l.y.toFixed(2) })), useSecond, weapon: weapon.id, mag });
  (root as HTMLElement & { hurt?: (n: number) => void }).hurt = (n) => { hurtMe(0, 0, n); };   // (tests)
  (root as HTMLElement & { headshot?: () => void }).headshot = () => { const z = zs.find((q) => q.state !== "dead"); if (z) headshot(z); };   // (tests)
  (root as HTMLElement & { teleport?: (x: number, y: number) => void }).teleport = (x, y) => { [me.x, me.y] = resolve(x, y); };   // (tests)
  (root as HTMLElement & { setClock?: (t: number) => void }).setClock = (t) => { clock = t; };   // (tests)
  (root as HTMLElement & { give?: (n: number) => void }).give = (n) => { cash += n; };   // (tests)
  (root as HTMLElement & { pose?: () => string }).pose = () => mePose;   // (tests)
  (root as HTMLElement & { gun?: () => unknown }).gun = () => ({ hasGun, gunOut, mag, ammo });   // (tests)
  (root as HTMLElement & { waves?: () => unknown }).waves = () => ({ wave, cash, kills, waveLeft, breakT, weapon: weapon.id, kit: { ...kit }, builds: builds.map((b) => ({ kind: b.kind, hp: b.hp })), alive: zs.filter((z) => z.state !== "dead").length, hp });   // (tests)
  (root as HTMLElement & { skipBreak?: () => void }).skipBreak = () => { if (breakT > 0) breakT = 0.01; };   // (tests)
  (root as HTMLElement & { calm?: () => void }).calm = () => { for (let i = zs.length - 1; i >= 0; i--) if (zs[i]!.state !== "dead") zs.splice(i, 1); respawnT = -1e9; };   // (tests)
  (root as HTMLElement & { scene?: () => unknown }).scene = () => ({ map: MAP, district: DISTRICT, rooms: SCENE.rooms.map((r) => r.name), doors: doors.length, guards: zs.filter((z) => z.guard).length, stashes: stashes.filter((q) => q.x > 0 && q.x < N + 40).length });   // (tests)
  (root as HTMLElement & { killAll?: () => void }).killAll = () => { for (const z of zs) if (z.state !== "dead") { z.hp = 0; z.state = "dead"; z.t = 0; } };   // (tests)
  // (tests) the zombies, and where each stands on the screen (its feet)
  (root as HTMLElement & { zeds?: () => unknown }).zeds = () => zs.filter((z) => z.state !== "dead").map((z) => { const [sx, sy] = P(z.x, z.y); return { id: z.id, x: z.x, y: z.y, hp: z.hp, sx, sy, h: TW * 0.56 * 1.9 * PROFILE[z.typeId ?? "walker"].size, type: z.typeId ?? null, missing: z.missing ?? 0, headless: z.headless ?? 0, state: z.state }; });
  // (tests) hit a zombie through the host's own path: part 0 the body, 1/2 arms, 4/8 legs, 16 the head (the survival roll)
  (root as HTMLElement & { zedHit?: (id: number, part: number, dmg?: number) => void }).zedHit = (id, part, dmg = 10) => { const z = zs.find((q) => q.id === id); if (z) hitZed(z, dmg, 0.2, 0.3, "#ff9f43", 0.2, [me.x, me.y], myId, part); };
  (root as HTMLElement & { zombieAt?: (x: number, y: number, type?: ZedType) => void }).zombieAt = (x, y, type) => { if (type && PROFILE[type]) { const z = newZombie(type, x, y, true); z.t = 9; z.dir = [0, 0]; zs.push(z); return; } zs.push({ id: ++zid, x, y, hp: ZZ.hp, row: 0, walked: 0, state: "wander", t: 9, cd: 0, dir: [0, 0], kb: { x: 0, y: 0, t: 0 }, hitT: -9, stuckT: 0, lx: x, ly: y }); };   // (tests)
  // (tests) every stash and way out reachable on foot from the start; stashes not inside anything
  (root as HTMLElement & { check?: () => unknown }).check = () => {
    const G = 0.25, n = Math.ceil(80 / G), free = (i: number, j: number): boolean => { const x = (i + 0.5) * G, y = (j + 0.5) * G, [rx, ry] = resolve(x, y); return Math.hypot(rx - x, ry - y) < 1e-6; };
    const seen = new Uint8Array(n * n), q: number[] = [];
    const si = Math.floor(spawn[0] / G), sj = Math.floor(spawn[1] / G); seen[sj * n + si] = 1; q.push(si, sj);
    for (const d of doors) { const a = Math.floor(d.to[0] / G), b = Math.floor(d.to[1] / G); if (!seen[b * n + a] && free(a, b)) { seen[b * n + a] = 1; q.push(a, b); } }
    while (q.length) { const j = q.pop()!, i = q.pop()!; for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const a = i + di!, b = j + dj!; if (a < 0 || b < 0 || a >= n || b >= n || seen[b * n + a]) continue; if (!free(a, b)) continue; seen[b * n + a] = 1; q.push(a, b); } }
    const reach = (x: number, y: number, r: number): boolean => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (seen[j * n + i] && Math.hypot((i + 0.5) * G - x, (j + 0.5) * G - y) < r) return true; return false; };
    const inside = (st: Stash): boolean => { const b = stashBox(st); return solids.some((o) => o.x < b.x + b.w && o.x + o.w > b.x && o.y < b.y + b.d && o.y + o.d > b.y); };
    const reachBox = (b: { x: number; y: number; w: number; d: number }): boolean => { for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (seen[j * n + i] && rectDist(b, (i + 0.5) * G, (j + 0.5) * G) + 0.35 < REACH) return true; return false; };
    return { stashes: stashes.map((st, k) => ({ k: k + 1, at: [st.x, st.y], reach: reachBox(stashBox(st)), inside: st.kind !== "car" && inside(st) })).filter((x) => !x.reach || x.inside),
      zones: zones.map((z) => ({ name: z.name, reach: reach(z.x, z.y, z.r) })).filter((z) => !z.reach), spawnFree: free(si, sj),
      doors: doors.map((d) => ({ label: d.label, at: [d.x, d.y], reach: reach(d.x, d.y, 0.95), toFree: (() => { const [rx, ry] = resolve(d.to[0], d.to[1]); return Math.hypot(rx - d.to[0], ry - d.to[1]) < 0.05; })() })).filter((d) => !d.reach || !d.toFree), stashCount: stashes.length };
  };
  root.dataset.ready = "1";
  function close(): void {
    voices.close();
    room?.close();
    alive = false; cancelAnimationFrame(raf); srv?.close();
    window.removeEventListener("opendistrict:throw", throwItem);
    hands.reset(heldWeapon());
    window.removeEventListener("keydown", kd); window.removeEventListener("keyup", ku); window.removeEventListener("keydown", zoomKeys); window.removeEventListener("blur", blur);
    root.remove();
  }
  return { close, ready };
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
.xr { position: fixed; inset: 0; z-index: 60; background: #07090c; color: #f2ead8; font: 14px/1.35 system-ui, -apple-system, "Segoe UI", sans-serif; user-select: none; -webkit-user-select: none; overflow: hidden; touch-action: none; }
.xr > canvas:first-child { position: absolute; inset: 0; width: 100%; height: 100%; display: block; }
.xr [hidden] { display: none !important; }
.xr kbd { display: inline-block; min-width: 18px; padding: 0 5px; border-radius: 5px; background: #ffd27a; color: #17130a; font: 800 11px system-ui; text-align: center; }
.xr-top { position: absolute; left: 0; right: 0; top: 0; display: flex; align-items: center; gap: 12px; padding: 10px 14px; background: linear-gradient(rgba(8,10,14,.85), rgba(8,10,14,0)); }
.xr-title b { font-size: 16px; margin-right: 8px; } .xr-title span { color: #b9b2a2; font-size: 12px; }
.xr-copy { margin-top: 4px; justify-self: end; border: 0; border-radius: 8px; padding: 5px 10px; background: #d4a843; color: #17130a; font: 800 12px system-ui; cursor: pointer; }
.xr-mp { margin-left: 10px; font: 700 11px system-ui; font-style: normal; color: #9fe0b4; background: rgba(95,208,138,.14); border: 1px solid rgba(95,208,138,.35); border-radius: 99px; padding: 2px 8px; }
.xr-clock { margin: 0 auto; font: 800 22px ui-monospace, Menlo, monospace; padding: 3px 14px; border-radius: 10px; background: rgba(8,10,14,.75); border: 1px solid rgba(255,255,255,.12); }
.xr-clock.low { color: #ff7a6e; border-color: rgba(255,90,79,.6); animation: xrp 1s infinite; }
@keyframes xrp { 50% { opacity: .55; } }
.xr-x { width: 36px; height: 36px; border: 0; border-radius: 50%; background: rgba(255,255,255,.12); color: inherit; font-size: 20px; cursor: pointer; }
.xr-bag { position: absolute; right: 12px; top: 60px; width: 156px; background: rgba(8,10,14,.82); border: 1px solid rgba(255,255,255,.1); border-radius: 12px; padding: 8px; }
.xr-bag h5 { margin: 0 0 6px; font-size: 12px; } .xr-bag h5 small { color: #e8cf7a; margin-left: 4px; }
.xr-bag > div:last-child { display: grid; grid-template-columns: repeat(4, 32px); gap: 4px; margin-top: 6px; }
.xr-bag span { height: 32px; border-radius: 7px; background: rgba(255,255,255,.06); display: grid; place-items: center; font-size: 17px; box-shadow: inset 0 -2px 0 var(--rc, transparent); }
.xr-weight { display: grid; gap: 3px; }
.xr-wbar { position: relative; height: 7px; border-radius: 4px; background: rgba(255,255,255,.08); overflow: visible; }
.xr-wbar span { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, #5fd08a, #9fe0a0); transition: width .3s; }
.xr-wbar i { position: absolute; top: -3px; bottom: -3px; width: 2px; background: #e8cf7a; }
.xr-weight.heavy .xr-wbar span { background: linear-gradient(90deg, #e8b23a, #f0c860); }
.xr-weight.over .xr-wbar span { background: linear-gradient(90deg, #e2483d, #ff7a6e); }
.xr-weight small { font-size: 10px; color: #b9b2a2; } .xr-weight.over small { color: #ff8a7e; font-weight: 700; }
.xr-compass { position: absolute; left: 12px; top: 60px; display: flex; align-items: center; gap: 8px; background: rgba(8,10,14,.82); border: 1px solid rgba(90,255,150,.35); border-radius: 12px; padding: 6px 10px; }
.xr-compass i { font-style: normal; font-size: 20px; color: #5dff9a; display: inline-block; }
.xr-compass span { display: grid; font-size: 12px; color: #cfc7b5; } .xr-compass b { color: #5dff9a; font-size: 12px; }
.xr-prompt { position: absolute; left: 50%; bottom: 96px; transform: translateX(-50%); background: rgba(8,10,14,.85); border: 1px solid rgba(255,210,122,.5); border-radius: 99px; padding: 7px 16px; font-weight: 700; }
.xr-prompt kbd { margin-right: 6px; }
@media (pointer: coarse) { .xr-prompt { cursor: pointer; } .xr-prompt kbd { display: none; } .xr-prompt::before { content: "👆 "; } .xr-use, .xr-fist, .xr-kick, .xr-swap { z-index: 2; touch-action: none; } }
.xr-help { position: absolute; left: 50%; bottom: 18px; transform: translateX(-50%); font-size: 12px; color: #b9b2a2; background: rgba(8,10,14,.7); padding: 5px 12px; border-radius: 99px; white-space: nowrap; max-width: 92vw; overflow: hidden; text-overflow: ellipsis; }
.xr-hp { position: absolute; left: 14px; top: 118px; width: 150px; font: 700 11px system-ui; color: #d8d0bf; }
.xr-hp span { display: block; margin-bottom: 3px; letter-spacing: .06em; text-transform: uppercase; font-size: 10px; color: #9a968d; }
.xr-hp div { height: 8px; border-radius: 4px; background: rgba(255,255,255,.1); overflow: hidden; }
.xr-hp i { display: block; height: 100%; background: linear-gradient(90deg, #c0392b, #e0584c); transition: width .2s; }
.xr-hp b { position: absolute; right: 0; top: 0; font-size: 11px; }
.xr-hp.low i { background: #ff3b2f; animation: xr-pulse .8s infinite; } @keyframes xr-pulse { 50% { opacity: .5; } }
.xr-mini { position: absolute; left: 14px; top: 152px; width: 150px; height: 150px; border-radius: 10px; opacity: .92; }
.xr-fist { position: absolute; right: 100px; bottom: 30px; width: 64px; height: 64px; border-radius: 50%; border: 0; background: #e0584c; font-size: 26px; display: none; }
@media (pointer: coarse) { .xr-fist { display: block; } }
.xr-compass i.q { transform: none !important; font-style: normal; font-weight: 900; color: #ffd27a; }
.xr-wave { position: absolute; right: 14px; top: 62px; width: 230px; padding: 10px 12px; border-radius: 12px; background: rgba(14,16,21,.88); border: 1px solid rgba(255,255,255,.1); display: grid; gap: 2px; }
.xr-wave b { font-size: 16px; color: #ff8a7e; } .xr-wave span { font-size: 12px; color: #d8d0bf; } .xr-wave small { font-size: 11px; color: #9a968d; }
.xr-cash { font: 800 18px system-ui !important; color: #7fe39a !important; }
.xr-shop { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(94vw, 720px); max-height: 86vh; overflow: auto; z-index: 5; }
.xr-shopbox { background: #14171d; border: 1px solid rgba(212,168,67,.4); border-radius: 16px; padding: 14px 16px; box-shadow: 0 18px 50px rgba(0,0,0,.6); }
.xr-shopbox header { display: flex; align-items: center; gap: 12px; } .xr-shopbox header b { font: 700 20px Georgia, serif; } .xr-shopbox header .xr-cash { margin-left: auto; }
.xr-shopbox h5 { margin: 12px 0 6px; color: #d9cfae; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; } .xr-shopbox h5 small { text-transform: none; letter-spacing: 0; color: #9a968d; font-weight: 400; }
.xr-goods { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; }
.xr-good { display: grid; grid-template-columns: 34px 1fr; grid-template-rows: auto auto auto; column-gap: 8px; text-align: left; padding: 8px; border-radius: 10px; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.04); color: #f2ead8; cursor: pointer; }
.xr-good span { grid-row: 1 / 4; font-size: 26px; align-self: center; } .xr-good b { font-size: 13px; } .xr-good small { color: #7fe39a; font-weight: 700; font-size: 12px; } .xr-good em { font-style: normal; font-size: 11px; color: #9a968d; }
.xr-good:disabled { opacity: .45; cursor: not-allowed; } .xr-good.on { border-color: #d4a843; background: rgba(212,168,67,.12); }
.xr-good:hover:not(:disabled) { border-color: rgba(212,168,67,.6); }
.xr-zbar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: grid; gap: 4px; justify-items: center; }
.xr-zhp { position: relative; width: 300px; height: 14px; border-radius: 7px; background: rgba(0,0,0,.6); overflow: hidden; border: 1px solid rgba(255,255,255,.12); }
.xr-zhp i { position: absolute; inset: 0 auto 0 0; background: linear-gradient(90deg, #c0392b, #e0584c); }
.xr-zhp span { position: relative; display: block; text-align: center; font: 800 10px/14px system-ui; color: #fff; text-shadow: 0 1px 2px #000; }
.xr-zhp.big { width: 100%; height: 18px; } .xr-zhp.big span { line-height: 18px; font-size: 12px; }
.xr-zslots { display: flex; gap: 4px; padding: 4px; border-radius: 12px; background: rgba(13,15,18,.88); border: 1px solid rgba(255,255,255,.1); }
.xr-zslot { position: relative; width: 52px; height: 52px; border-radius: 8px; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.05); color: #f2ead8; cursor: pointer; display: grid; place-items: center; padding: 0; }
.xr-zslot span { font-size: 24px; line-height: 1; } .xr-zslot u { position: absolute; left: 4px; top: 2px; font: 700 9px system-ui; text-decoration: none; color: #9a968d; }
.xr-zslot b { position: absolute; right: 4px; bottom: 2px; font: 800 10px system-ui; color: #ffd27a; } .xr-zslot.on { border-color: #d4a843; box-shadow: 0 0 0 2px #d4a843 inset; }
.xr-zslot:disabled { opacity: .4; cursor: default; }
.xr-zinv { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%); width: min(94vw, 640px); max-height: 86vh; overflow: auto; z-index: 5; }
.xr-test { max-height: max(132px,calc(100% - 330px)); overflow-y:auto; box-sizing:border-box; position: absolute; left: 14px; top: 312px; width: 150px; display: grid; gap: 4px; padding: 8px; border-radius: 12px; background: rgba(14,16,21,.9); border: 1px solid rgba(212,168,67,.35); }
.xr-test b { font: 800 12px system-ui; color: #ffd27a; letter-spacing: .04em; }
.xr-test button { border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #f2ead8; border-radius: 8px; padding: 5px 8px; font: 600 12px system-ui; cursor: pointer; text-align: left; }
.xr-test button.on { border-color: #5fd08a; color: #9fe0b4; } .xr-test button:hover { border-color: rgba(212,168,67,.6); }
.xr-banner { position: absolute; left: 50%; top: 30%; transform: translate(-50%, -50%); text-align: center; pointer-events: none; z-index: 4; animation: xr-pop .35s ease-out; }
.xr-banner b { display: block; font: 900 clamp(34px, 6vw, 64px) system-ui; letter-spacing: .02em; text-shadow: 0 4px 24px rgba(0,0,0,.8); }
.xr-banner span { display: block; margin-top: 6px; font: 600 15px system-ui; color: #e8dcc0; text-shadow: 0 2px 8px rgba(0,0,0,.9); }
.xr-banner.start b { color: #ff6b5e; } .xr-banner.clear b { color: #7fe39a; }
@keyframes xr-pop { from { transform: translate(-50%, -50%) scale(.7); opacity: 0; } to { transform: translate(-50%, -50%) scale(1); opacity: 1; } }
.xr-break { position: absolute; left: 50%; top: 96px; transform: translateX(-50%); display: grid; justify-items: center; gap: 2px; padding: 8px 18px 10px; border-radius: 14px; background: rgba(14,16,21,.9); border: 1px solid rgba(127,227,154,.45); z-index: 3; }
.xr-break small { font: 700 11px system-ui; letter-spacing: .08em; text-transform: uppercase; color: #9fe0b4; }
.xr-break b { font: 900 34px ui-monospace, monospace; color: #fff; line-height: 1; } .xr-break.low b { color: #ff8a7e; }
.xr-break span { font: 12px system-ui; color: #b9b2a2; }
.xr-break button { margin-top: 4px; border: 0; border-radius: 8px; padding: 5px 14px; background: #7fe39a; color: #0f2a18; font: 800 12px system-ui; cursor: pointer; } .xr-break kbd { font: 700 10px system-ui; opacity: .7; }
.xr-help.top { bottom: auto; top: 62px; }
.xr-carry { margin: 4px 0 2px; font-size: 12px; color: #9fe0b4; } .xr-carry.heavy { color: #ffd27a; } .xr-carry.over { color: #ff8a7e; }
.xr-keys { margin: 0; font-size: 11px; color: #9a968d; } .xr-keys b { color: #e8dcc0; }
.xr-overbox.wide { width: min(94vw, 560px); }
.xr-finds { display: grid; gap: 6px; max-height: 46vh; overflow: auto; margin: 10px 0; text-align: left; }
.xr-find { display: grid; grid-template-columns: 40px 1fr auto; gap: 10px; align-items: center; padding: 6px 8px; border-radius: 10px; background: rgba(255,255,255,.05); border: 1px solid rgba(255,255,255,.08); }
.xr-find.sell { border-color: rgba(212,168,67,.6); background: rgba(212,168,67,.1); }
.xr-fic .it-img { width: 34px; height: 34px; object-fit: contain; }
.xr-fic svg { width: 30px; height: 30px; fill: none; stroke: #e8dcc0; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.xr-find b { font-size: 13px; } .xr-find b small { display: block; font-weight: 400; color: #9a968d; font-size: 11px; }
.xr-seg { display: flex; border-radius: 8px; overflow: hidden; border: 1px solid rgba(255,255,255,.15); }
.xr-seg button { border: 0; border-radius: 0; padding: 6px 10px; background: transparent; color: #b9b2a2; font: 600 12px system-ui; cursor: pointer; }
.xr-seg button.on { background: #d4a843; color: #1a1408; }
.xr-help.hot { color: #ffe3a3; border: 1px solid rgba(255,210,122,.5); }
.xr-loot { position: absolute; left: 50%; top: 50%; transform: translate(-50%, -46%); width: min(94vw, 740px); z-index: 3; }
.xr-lootbox { background: rgba(12,14,19,.96); border: 1px solid rgba(255,210,122,.35); border-radius: 16px; box-shadow: 0 24px 60px rgba(0,0,0,.6); overflow: hidden; }
.xr-lootbox header { display: flex; align-items: center; gap: 10px; padding: 10px 14px; background: rgba(255,210,122,.08); border-bottom: 1px solid rgba(255,255,255,.07); }
.xr-lootbox header b { font-size: 16px; } .xr-lootbox header span { color: #cfc7b5; font-size: 12px; display: flex; align-items: center; gap: 6px; }
.xr-lx { margin-left: auto; width: 30px; height: 30px; border: 0; border-radius: 50%; background: rgba(255,255,255,.1); color: inherit; font-size: 18px; cursor: pointer; }
.xr-spin { width: 12px; height: 12px; border: 2px solid rgba(255,210,122,.3); border-top-color: #ffd27a; border-radius: 50%; animation: xrs .7s linear infinite; display: inline-block; }
@keyframes xrs { to { transform: rotate(360deg); } }
.xr-lcols { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; padding: 12px 14px; }
.xr-lcols h5 { margin: 0 0 8px; font-size: 12px; color: #d9cfae; } .xr-lcols h5 small { color: #e8cf7a; margin-left: 6px; }
.xr-lcols .xr-weight { margin-bottom: 8px; }
.xr-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px; }
.xr-item { position: relative; aspect-ratio: 1; display: grid; justify-items: center; align-content: center; gap: 1px; border: 1px solid rgba(255,255,255,.1); border-radius: 10px;
  background: linear-gradient(180deg, rgba(255,255,255,.07), rgba(255,255,255,.02)); box-shadow: inset 0 -3px 0 var(--rc, transparent); color: inherit; padding: 4px 2px; cursor: pointer; font: inherit; }
.xr-item:hover { border-color: var(--rc, rgba(255,255,255,.3)); background: rgba(255,255,255,.1); }
.xr-item .xr-ic { font-size: 22px; line-height: 1; } .xr-item b { font-size: 10px; line-height: 1.1; text-align: center; } .xr-item small { font-size: 10px; color: #e8cf7a; }
.xr-item em { position: absolute; top: 3px; right: 5px; font-style: normal; font-size: 9px; color: #9aa0a6; }
.xr-item.unknown { cursor: default; } .xr-item.unknown .xr-ic { color: #6b6658; font-weight: 800; animation: xrp 1s infinite; }
.xr-item.free { cursor: default; background: rgba(255,255,255,.02); border-style: dashed; }
.xr-empty { grid-column: 1 / -1; color: #8e887a; font-size: 12px; margin: 6px 0; }
.xr-lootbox footer { display: flex; align-items: center; gap: 10px; padding: 10px 14px; border-top: 1px solid rgba(255,255,255,.07); }
.xr-lootbox footer span { flex: 1; font-size: 12px; color: #b9b2a2; text-align: center; } .xr-full { color: #ff8a7e; }
.xr-stick { position: absolute; left: 22px; bottom: 60px; width: 110px; height: 110px; border-radius: 50%; background: rgba(255,255,255,.06); border: 2px solid rgba(255,255,255,.15); display: none; }
.xr-stick i { position: absolute; left: 50%; top: 50%; width: 46px; height: 46px; margin: -23px 0 0 -23px; border-radius: 50%; background: rgba(255,255,255,.25); }
.xr-use { position: absolute; right: 26px; bottom: 76px; width: 64px; height: 64px; border-radius: 50%; border: 0; background: #ffd27a; color: #17130a; font: 800 20px system-ui; display: none; }
@media (pointer: coarse) { .xr-stick, .xr-use { display: block; } .xr-help { display: none; } }
@media (max-width: 600px) { .xr-lcols { grid-template-columns: 1fr; } }
.xr-kick, .xr-swap { position: absolute; border: 0; border-radius: 50%; display: none; color: #fff; }
.xr-kick { right: 96px; bottom: 120px; width: 52px; height: 52px; background: #b4572f; font-size: 22px; }
.xr-swap { right: 30px; bottom: 236px; width: 44px; height: 44px; background: rgba(255,255,255,.16); font: 800 20px system-ui; }
.xr-throw { position: absolute; right: 172px; bottom: 64px; width: 54px; height: 54px; border: 0; border-radius: 50%; display: none; color: #fff; background: #3f7fa8; font: 800 12px system-ui; touch-action: none; z-index: 2; }
.xr-test b i { font-style: normal; display: none; }
@media (pointer: coarse) { .xr-kick { display: block; } .xr-swap:not([hidden]) { display: block; } .xr-throw:not([hidden]) { display: block; } }
/* a phone (owner: "to much going on mobile"): smaller, fewer, and nothing under the thumbs */
@media (max-width: 600px) {
  .xr-top { padding: 6px 10px; gap: 8px; }
  .xr-title span { display: none; } .xr-title b { font-size: 14px; }
  .xr-clock { font-size: 15px; padding: 2px 10px; }
  .xr-x { width: 32px; height: 32px; font-size: 18px; }
  .xr[data-mode="waves"] .xr-compass { display: none; }
  .xr-compass { top: 46px; padding: 4px 8px; } .xr-compass i { font-size: 16px; }
  .xr-hp { top: 50px; width: 96px; } .xr-hp span { display: none; } .xr-hp b { top: -14px; font-size: 10px; }
  .xr[data-mode="raid"] .xr-hp { top: 106px; }
  .xr-mini { top: 66px; width: 84px; height: 84px; opacity: .85; }
  .xr[data-mode="raid"] .xr-mini { top: 120px; }
  .xr-wave { top: 46px; right: 8px; width: auto; max-width: 160px; padding: 5px 9px; gap: 0; text-align: right; }
  .xr-wave b { font-size: 13px; } .xr-wave span { font-size: 11px; } .xr-wave small { font-size: 10px; } .xr-wave small i { display: none; }
  .xr-break { top: 168px; padding: 6px 12px 8px; }
  .xr-prompt { bottom: 214px; max-width: 70vw; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 13px; padding: 6px 12px; }
  .xr-compass { left: 10px; right: 10px; } .xr-compass span { font-size: 11px; }
  .xr-bag { top: 100px; right: 8px; width: auto; padding: 5px 8px; } .xr-bag h5 { margin: 0; font-size: 11px; }
  .xr-bag > div:not(:first-child), .xr-bag p { display: none; }
  .xr-test { top: 160px; width: auto; padding: 5px 8px; gap: 3px; }
  .xr-test b { cursor: pointer; font-size: 11px; } .xr-test b i { display: inline; }
  .xr-test:not(.open) button { display: none; }
  .xr-test button { padding: 4px 7px; font-size: 11px; }
  .xr-stick { left: 14px; bottom: 96px; width: 100px; height: 100px; }
  .xr-use { right: 22px; bottom: 170px; width: 54px; height: 54px; font-size: 18px; }
  .xr-fist { right: 22px; bottom: 96px; width: 62px; height: 62px; }
  .xr-kick { right: 94px; bottom: 100px; width: 48px; height: 48px; font-size: 20px; }
  .xr-swap { right: 88px; bottom: 166px; width: 40px; height: 40px; font-size: 18px; }
  .xr-throw { right: 146px; bottom: 150px; width: 46px; height: 46px; font-size: 11px; }
  body:has(.xr) #hotbar { bottom: calc(10px + env(safe-area-inset-bottom, 0px)); }
  body:has(.xr) #vitals { bottom: calc(76px + env(safe-area-inset-bottom, 0px)); }   /* (above the hotbar, clear of the touch buttons on the right) */
  body:has(.xr) #hotbar .slot { width: 40px; height: 40px; }
  /* (the weapon slots in the same row as the hotbar, under the touch buttons: a little smaller to fit a phone) */
  body:has(.xr) #hotbar { left: 6px; right: 6px; }
  body:has(.xr) #hotbar .slot { width: 36px; height: 36px; } body:has(.xr) #hotbar .grid.g { grid-template-columns: repeat(var(--cols), 36px); grid-auto-rows: 36px; }
  body:has(.xr) #hotbar .hb-row { flex-wrap: nowrap; gap: 6px; } body:has(.xr) #hotbar .hb-hand { width: 38px; height: 36px; }
}
.xr-over { position: absolute; inset: 0; display: grid; place-items: center; background: rgba(4,6,9,.6); z-index: 4; }
.xr-overbox { width: min(90%, 420px); text-align: center; padding: 22px; border-radius: 18px; background: #14171d; border: 2px solid #5dff9a; }
.xr-overbox.lost { border-color: #ff5a4f; }
.xr-overbox h2 { margin: 0 0 8px; font-size: 28px; color: #5dff9a; letter-spacing: .04em; } .xr-overbox.lost h2 { color: #ff7a6e; }
.xr-overbox ul { list-style: none; padding: 0; margin: 10px 0; text-align: left; display: grid; gap: 4px; max-height: 40vh; overflow: auto; }
.xr-overbox li { background: rgba(255,255,255,.05); border-radius: 8px; padding: 5px 9px; box-shadow: inset 3px 0 0 var(--rc, transparent); } .xr-overbox li small { color: #e8cf7a; float: right; }
.xr-note { color: #8e887a; font-size: 12px; }
.xr-btns { display: flex; gap: 8px; justify-content: center; margin-top: 12px; }
.xr-gold, .xr-ghost { border: 0; border-radius: 10px; padding: 9px 16px; font: 700 14px system-ui; cursor: pointer; }
.xr-gold { background: #d4a843; color: #17130a; } .xr-gold:disabled { opacity: .4; cursor: default; } .xr-ghost { background: rgba(255,255,255,.1); color: #f2ead8; }
/* Glass (owner: picked "Glass", "apply that to the other menus"): the HUD's panels frosted and rounded, a teal accent */
.xr { font-family: "Inter", "Segoe UI", system-ui, sans-serif; color: #f4f7fb; }
.xr-bag, .xr-wave, .xr-test, .xr-break, .xr-clock, .xr-prompt, .xr-shopbox, .xr-lootbox, .xr-overbox, .xr-mp, .xr-goal, .xr-hint {
  background: rgba(24, 30, 40, 0.55) !important; border: 1px solid rgba(255, 255, 255, 0.16) !important; -webkit-backdrop-filter: blur(18px) saturate(1.35); backdrop-filter: blur(18px) saturate(1.35);
  box-shadow: 0 20px 50px rgba(0, 0, 0, 0.35), inset 0 1px 0 rgba(255, 255, 255, 0.12); }
.xr-shopbox, .xr-lootbox, .xr-overbox { border-radius: 22px !important; }
.xr-bag, .xr-wave, .xr-test, .xr-break { border-radius: 16px !important; }
.xr-clock, .xr-prompt { border-radius: 999px !important; }
.xr-overbox h2 { letter-spacing: -0.01em; }
.xr-overbox:not(.lost) { box-shadow: 0 0 0 2px rgba(93, 255, 154, 0.55), 0 20px 50px rgba(0, 0, 0, 0.35) !important; }
.xr-overbox.lost { box-shadow: 0 0 0 2px rgba(255, 90, 79, 0.55), 0 20px 50px rgba(0, 0, 0, 0.35) !important; }
.xr-shopbox header b { font: 700 20px "Inter", "Segoe UI", system-ui, sans-serif; letter-spacing: -0.01em; }
.xr-shopbox h5 { color: #9fe7e0; }
.xr-good { border-radius: 14px !important; background: rgba(255, 255, 255, 0.07) !important; border: 1px solid rgba(255, 255, 255, 0.12) !important; }
.xr-good:hover:not(:disabled) { border-color: rgba(79, 209, 197, 0.6) !important; }
.xr-good.on { border-color: #4fd1c5 !important; background: rgba(79, 209, 197, 0.16) !important; }
.xr-lootbox header { background: rgba(255, 255, 255, 0.05) !important; }
.xr-gold, .xr-ghost { border-radius: 999px !important; font-family: "Inter", "Segoe UI", system-ui, sans-serif !important; }
.xr-gold { background: #4fd1c5 !important; color: #052a26 !important; }
.xr-ghost { background: rgba(255, 255, 255, 0.1) !important; border: 1px solid rgba(255, 255, 255, 0.16) !important; }
.xr-x { background: rgba(255, 255, 255, 0.14) !important; -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
.xr-mini { border-radius: 50% !important; border: 0; box-shadow: 0 6px 18px rgba(0, 0, 0, .45); opacity: .96 !important; }
.xr-hp div { border-radius: 999px !important; }
.xr-hp i { background: linear-gradient(90deg, #ff5d73, #ff8a6a) !important; }
.xr-good span svg, .xr-fic svg { width: 26px; height: 26px; fill: none; stroke: #fff; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
.xr-talk { position: fixed; left: 50%; bottom: 130px; transform: translateX(-50%); z-index: 6; width: min(92vw, 460px); }
.xr-talkbox { padding: 14px 16px; border-radius: 20px; background: rgba(24,30,40,.62); border: 1px solid rgba(255,255,255,.18); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); box-shadow: 0 20px 50px rgba(0,0,0,.35); }
.xr-talkbox b { font-size: 16px; } .xr-talkbox small { margin-left: 8px; color: #9fe7e0; } .xr-talkbox p { margin: 8px 0 4px; color: #e6edf5; line-height: 1.45; }
.xr-talkbox .xr-btns { justify-content: flex-start; margin-top: 8px; }
.xr-xp { display: grid; grid-template-columns: auto 1fr; align-items: center; gap: 4px 10px; margin: 10px auto 4px; max-width: 360px; padding: 10px 14px; border-radius: 16px; background: rgba(79,209,197,.12); border: 1px solid rgba(79,209,197,.4); text-align: left; }
.xr-xp b { font-size: 18px; color: #7fe3da; } .xr-xp em { font-style: normal; justify-self: end; font-weight: 800; color: #052a26; background: #f3c969; padding: 2px 10px; border-radius: 999px; font-size: 12px; animation: xr-pop .6s ease-out; }
.xr-pausebtn { font-size: 12px !important; letter-spacing: -1px; margin-right: 6px; }
.xr-pause { position: absolute; inset: 0; z-index: 60; display: grid; place-items: center; background: rgba(4, 6, 10, .55);
  -webkit-backdrop-filter: blur(6px) saturate(.8); backdrop-filter: blur(6px) saturate(.8); animation: xr-pin .18s ease-out; }
.xr-pause[hidden] { display: none; }
@keyframes xr-pin { from { opacity: 0; } }
.xr-pbox { width: min(360px, calc(100% - 32px)); display: flex; flex-direction: column; gap: 10px; padding: 22px 20px 18px; border-radius: 20px;
  background: linear-gradient(160deg, rgba(40,52,68,.86), rgba(18,24,33,.92)); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 24px 60px rgba(0,0,0,.5);
  color: #eef3f8; font-family: Inter, 'Segoe UI', system-ui, sans-serif; text-align: left; }
.xr-pbox h2 { margin: 0; font-size: 26px; font-weight: 900; letter-spacing: .02em; text-align: center; }
.xr-pnote { margin: 0 0 4px; font-size: 13px; color: #9fb0c2; text-align: center; }
.xr-pbox > button { width: 100%; padding: 12px; border-radius: 12px; font: 800 15px system-ui, sans-serif; cursor: pointer; }
.xr-prow { display: flex; align-items: center; justify-content: space-between; padding: 8px 12px; border-radius: 12px; background: rgba(255,255,255,.05); font-size: 14px; font-weight: 600; }
.xr-tog { min-width: 56px; padding: 6px 10px; border-radius: 999px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #9fb0c2; font: 700 13px system-ui, sans-serif; cursor: pointer; }
.xr-tog.on { background: #4fd1c5; color: #08221f; border-color: transparent; }
.xr-pz { display: flex; align-items: center; gap: 8px; } .xr-pz b { min-width: 46px; text-align: center; }
.xr-pz button { width: 32px; height: 32px; border-radius: 10px; border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.06); color: #eef3f8; font: 700 18px system-ui, sans-serif; cursor: pointer; }
.xr-pkeys { font-size: 12px; color: #9fb0c2; padding: 4px 2px; } .xr-pkeys summary { cursor: pointer; font-weight: 700; color: #cfe0ee; } .xr-pkeys p { margin: 6px 0 0; line-height: 1.5; }
/* crouch, prone, dive and jump (touch): over the movement stick, clear of the hotbar along the bottom; on a phone a column
   beside the stick */
.xr-posture { display: none; position: absolute; bottom: 182px; left: 18px; gap: 6px; z-index: 2; touch-action: none; }
.xr-posture button { min-height: 38px; padding: 0 10px; border: 1px solid #ffffff40; border-radius: 12px; background: #17212be6; color: white; font: 600 13px system-ui; }
@media (pointer: coarse) { .xr-posture { display: flex; } }
@media (pointer: coarse) and (max-width: 600px) {
  .xr-posture { left: 120px; bottom: 98px; flex-direction: column; gap: 4px; }
  .xr-posture button { min-height: 34px; min-width: 54px; padding: 0 5px; font-size: 12px; }
}
.xr-pbox { max-height: calc(100% - 40px); overflow: auto; }
.xr-binds { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 10px; margin-top: 8px; }
.xr-bind { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-size: 12px; color: #cfe0ee; }
.xr-bind button { min-width: 58px; padding: 5px 8px; border-radius: 8px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.07); color: #fff; font: 700 12px system-ui, sans-serif; cursor: pointer; }
.xr-bind button.wait { background: #ffd27a; color: #2a1e00; border-color: transparent; }
.xr-reset { width: 100%; margin-top: 10px; padding: 8px; border-radius: 10px; font: 700 12px system-ui, sans-serif; cursor: pointer; }
/* the HUD over the moving scene without a live blur (a backdrop blur is redone every frame over a canvas that changes
   every frame: costly on many graphics chips; owner: "the game lags"); frosted-looking solid glass instead. Menus that
   are opened over the paused or still scene keep the real blur. */
.xr :is(.xr-clock, .xr-wave, .xr-test, .xr-zoom, .xr-radar, .xr-swap, .xr-hud, .xr-top),
body:has(.xr) :is(#vitals, #hotbar .hb-slots, #hotbar .hb-hands) {
  -webkit-backdrop-filter: none !important; backdrop-filter: none !important;
  background: linear-gradient(160deg, rgba(40, 50, 64, .82), rgba(18, 24, 33, .86)) !important; }
/* ---- phones (owner: "clear up the ui on mobile"): every control its own place, nothing over anything else.
   Left: the stick, the posture buttons in a 2 x 2 block above it. Right: fire in the corner, kick, E, throw and swap in
   an arc round it. Vitals at the top right under the wave card. Zoom by pinching (no buttons). Hotbar cells smaller. */
@media (pointer: coarse) and (max-width: 600px) {
  .xr .xr-zoom { display: none !important; }
  .xr .xr-stick { left: 14px; bottom: 74px; width: 104px; height: 104px; }
  .xr .xr-posture { left: 12px; bottom: 186px; display: grid; grid-template-columns: repeat(2, 54px); gap: 5px; flex-direction: unset; }
  .xr .xr-posture button { min-height: 30px; min-width: 0; width: 54px; padding: 0 4px; font-size: 11px; border-radius: 10px; }
  .xr .xr-fist { right: 14px; bottom: 74px; width: 64px; height: 64px; }
  .xr .xr-kick { right: 88px; bottom: 70px; width: 46px; height: 46px; font-size: 19px; }
  .xr .xr-use { right: 18px; bottom: 148px; width: 54px; height: 54px; font-size: 18px; }
  .xr .xr-throw { right: 82px; bottom: 128px; width: 46px; height: 46px; font-size: 11px; }
  .xr .xr-swap { right: 142px; bottom: 76px; width: 38px; height: 38px; font-size: 17px; }
  body:has(.xr) #vitals { left: auto !important; right: 10px !important; top: 150px !important; bottom: auto !important; width: 112px !important; padding: 6px 8px !important; gap: 3px !important; }
  body:has(.xr) #vitals .hb-vital { gap: 5px; }
  body:has(.xr) #vitals .hb-vital b { display: none; }
  body:has(.xr) #hotbar .grid.g { grid-template-columns: repeat(var(--cols), 36px) !important; grid-auto-rows: 36px !important; gap: 3px !important; }
  body:has(.xr) #hotbar .hb-hands .hb-hand { width: 38px !important; height: 38px !important; }
}
/* minimal phone HUD: the scene first */
.xr-pmore { display: none; }
@media (pointer: coarse) and (max-width: 600px) {
  .xr .xr-pmore { display: block; grid-column: 1 / -1; }
  .xr .xr-posture:not(.open) button:not(.xr-pmore) { display: none; }
  .xr .xr-posture { bottom: 186px; }
  .xr .xr-posture.open .xr-pmore { opacity: .75; }
  .xr:not(.xr-canthrow) .xr-throw { display: none !important; }
  .xr:has(#xr-prompt[hidden]) .xr-use { display: none !important; }
  .xr .xr-top { padding-top: 6px; padding-bottom: 6px; }
  .xr .xr-title b { display: none; }
  .xr .xr-mini { width: 70px; height: 70px; top: 66px; opacity: .8; }
  .xr .xr-wave { max-width: 132px; padding: 4px 8px; background: rgba(14, 16, 21, .6) !important; }
  .xr .xr-wave small, .xr .xr-wave .xr-cash + small { display: none; }
  .xr .xr-wave b { font-size: 12px; } .xr .xr-wave span { font-size: 10px; } .xr .xr-wave .xr-cash { font-size: 13px; }
  body:has(.xr) #vitals { right: auto !important; left: 12px !important; top: 142px !important; width: 70px !important; padding: 3px 5px !important; gap: 2px !important;
    background: rgba(14, 16, 21, .45) !important; border-color: transparent !important; }
  body:has(.xr) #vitals .hb-vital svg, body:has(.xr) #vitals .hb-vital > :first-child:not(.bar) { width: 8px !important; height: 8px !important; }
  body:has(.xr) #vitals .bar { height: 3px !important; }
  body:has(.xr) #hotbar { background: rgba(13, 15, 18, .55) !important; }
  .xr .xr-test { top: 196px !important; }
}
/* touch controls, the look (owner: "improve the ui"): see-through glass rounds with a fine light ring and line icons;
   the fire button bigger, with its ammo; a slim stick; the hotbar slots floating over the scene */
@media (pointer: coarse) {
  .xr :is(.xr-use, .xr-fist, .xr-kick, .xr-swap, .xr-throw, .xr-pmore) {
    display: grid; place-items: center; padding: 0; color: #fff; border: 1.5px solid rgba(255, 255, 255, .3);
    background: radial-gradient(circle at 50% 35%, rgba(255, 255, 255, .16), rgba(12, 16, 24, .42) 70%);
    box-shadow: 0 8px 20px rgba(0, 0, 0, .32), inset 0 1px 0 rgba(255, 255, 255, .28);
    transition: transform .08s ease, background .08s ease; -webkit-tap-highlight-color: transparent; }
  .xr :is(.xr-use, .xr-fist, .xr-kick, .xr-swap, .xr-throw):active, .xr .xr-pmore:active { transform: scale(.92); background: radial-gradient(circle at 50% 35%, rgba(255, 255, 255, .3), rgba(12, 16, 24, .5) 70%); }
  .xr :is(.xr-use, .xr-fist, .xr-kick, .xr-swap, .xr-throw) svg { width: 46%; height: 46%; filter: drop-shadow(0 1px 2px rgba(0, 0, 0, .5)); }
  .xr .xr-fist { border: 2px solid rgba(255, 112, 96, .95); background: radial-gradient(circle at 50% 35%, rgba(255, 120, 100, .38), rgba(120, 20, 14, .45) 72%); }
  .xr .xr-fist svg { width: 50%; height: 50%; }
  .xr .xr-ammo { position: absolute; top: -10px; left: 50%; transform: translateX(-50%); font: 800 11px/1 Inter, system-ui, sans-serif; font-style: normal; color: #fff;
    background: rgba(10, 12, 16, .78); border: 1px solid rgba(255, 255, 255, .2); border-radius: 999px; padding: 3px 7px; white-space: nowrap; }
  .xr .xr-ammo:empty { display: none; }
  .xr .xr-ammo i { font-style: normal; opacity: .55; font-weight: 700; }
  .xr .xr-use { border-color: rgba(255, 214, 122, .95); background: radial-gradient(circle at 50% 35%, rgba(255, 214, 122, .4), rgba(90, 60, 10, .45) 72%); position: absolute; }
  .xr .xr-use b { position: absolute; right: 4px; top: 3px; font: 800 10px/1 Inter, system-ui, sans-serif; color: #ffe2a0; }
  .xr .xr-throw { border-color: rgba(120, 190, 255, .85); }
  .xr :is(.xr-use, .xr-kick, .xr-swap, .xr-throw)[data-l]::after { content: attr(data-l); position: absolute; top: calc(100% + 3px); left: 50%; transform: translateX(-50%);
    font: 700 9.5px/1 Inter, system-ui, sans-serif; letter-spacing: .02em; color: rgba(255, 255, 255, .85); text-shadow: 0 1px 3px #000; white-space: nowrap; pointer-events: none; }
  .xr :is(.xr-use, .xr-kick, .xr-swap, .xr-throw) { overflow: visible; }
  .xr .xr-pmore { justify-self: start; display: inline-flex !important; gap: 6px; align-items: center; width: auto !important; min-height: 34px; padding: 0 12px 0 9px !important; border-radius: 999px !important;
    font: 700 12px Inter, system-ui, sans-serif !important; }
  .xr .xr-pmore svg { width: 16px; height: 16px; }
  .xr .xr-posture button:not(.xr-pmore) { border: 1.5px solid rgba(255, 255, 255, .26); background: rgba(12, 16, 24, .5); border-radius: 12px; font-weight: 700; }
  .xr .xr-stick { background: radial-gradient(circle, rgba(255, 255, 255, .05) 55%, rgba(255, 255, 255, .12) 70%, transparent 71%); border: 1.5px solid rgba(255, 255, 255, .22); box-shadow: inset 0 0 18px rgba(0, 0, 0, .25); }
  .xr .xr-stick i { background: radial-gradient(circle at 50% 35%, rgba(255, 255, 255, .55), rgba(255, 255, 255, .22)); border: 1.5px solid rgba(255, 255, 255, .5); box-shadow: 0 4px 12px rgba(0, 0, 0, .35); }
  body:has(.xr) #hotbar { background: transparent !important; border-color: transparent !important; box-shadow: none !important; }
  body:has(.xr) #hotbar .grid.g .slot, body:has(.xr) #hotbar .hb-hand { background: rgba(12, 16, 24, .42) !important; border: 1px solid rgba(255, 255, 255, .16) !important; border-radius: 10px !important; }
  body:has(.xr) #hotbar .thing b { text-shadow: 0 1px 3px #000; }
  .xr .xr-hp div { height: 6px; border-radius: 99px; background: rgba(0, 0, 0, .45); overflow: hidden; } .xr .xr-hp i { border-radius: 99px; }
  .xr .xr-wave { border-radius: 14px; border: 1px solid rgba(255, 255, 255, .14); box-shadow: 0 6px 18px rgba(0, 0, 0, .3); }
}
@media (pointer: coarse) and (max-width: 380px) {
  body:has(.xr) #hotbar .grid.g { grid-template-columns: repeat(var(--cols), 31px) !important; grid-auto-rows: 31px !important; gap: 2px !important; }
  body:has(.xr) #hotbar .hb-hands .hb-hand { width: 33px !important; height: 33px !important; }
  body:has(.xr) #hotbar { padding: 4px !important; }
}
/* the pause menu in glass (owner: "upgrade the pause menu to be glass"): the game shows through, blurred, behind a
   frosted panel with a light edge and a sheen; its rows, toggles and keys are glass too */
.xr-pause { background: radial-gradient(120% 90% at 50% 40%, rgba(10, 14, 22, .18), rgba(4, 6, 10, .5));
  -webkit-backdrop-filter: blur(10px) saturate(1.1); backdrop-filter: blur(10px) saturate(1.1); }
.xr-pbox { position: relative; width: min(380px, calc(100% - 32px)); padding: 24px 22px 20px; border-radius: 26px; overflow: auto;
  background: linear-gradient(155deg, rgba(255, 255, 255, .16), rgba(255, 255, 255, .05) 45%, rgba(255, 255, 255, .03));
  border: 1px solid rgba(255, 255, 255, .26);
  box-shadow: 0 30px 80px rgba(0, 0, 0, .45), inset 0 1px 0 rgba(255, 255, 255, .35), inset 0 -1px 0 rgba(255, 255, 255, .06);
  -webkit-backdrop-filter: blur(28px) saturate(1.6); backdrop-filter: blur(28px) saturate(1.6); animation: xr-glass-in .22s cubic-bezier(.2, .9, .3, 1); }
.xr-pbox::before { content: ""; position: absolute; inset: 0; border-radius: inherit; pointer-events: none;
  background: linear-gradient(115deg, rgba(255, 255, 255, .14), transparent 32%, transparent 70%, rgba(255, 255, 255, .05)); }
@keyframes xr-glass-in { from { opacity: 0; transform: translateY(8px) scale(.97); } }
.xr-pbox h2 { text-shadow: 0 2px 14px rgba(0, 0, 0, .35); }
.xr-pnote { color: rgba(236, 244, 250, .72); }
.xr-prow { background: rgba(255, 255, 255, .08); border: 1px solid rgba(255, 255, 255, .12); box-shadow: inset 0 1px 0 rgba(255, 255, 255, .1); }
.xr-pbox .xr-gold { box-shadow: 0 8px 24px rgba(212, 168, 67, .35), inset 0 1px 0 rgba(255, 255, 255, .45); }
.xr-pbox .xr-ghost { background: rgba(255, 255, 255, .1) !important; border: 1px solid rgba(255, 255, 255, .22) !important; color: #f4f8fb;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .18); }
.xr-pbox .xr-ghost:hover, .xr-prow button:hover, .xr-bind button:hover { background: rgba(255, 255, 255, .18) !important; }
.xr-tog, .xr-pz button, .xr-bind button { background: rgba(255, 255, 255, .1); border: 1px solid rgba(255, 255, 255, .22); color: #f4f8fb;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, .15); }
.xr-tog.on { background: rgba(79, 209, 197, .85); color: #062420; border-color: rgba(255, 255, 255, .3); }
.xr-pkeys { color: rgba(236, 244, 250, .7); } .xr-pkeys summary { color: #f4f8fb; }
.xr-pkeys[open] { padding: 10px 12px; border-radius: 14px; background: rgba(255, 255, 255, .06); border: 1px solid rgba(255, 255, 255, .1); }
.xr-bind { color: #eaf2f8; }
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .xr-pbox { background: rgba(28, 36, 48, .94); } }
@media (prefers-reduced-transparency: reduce) { .xr-pbox { background: rgba(28, 36, 48, .96); } }
.xr-zoom { position: absolute; right: 14px; bottom: 120px; z-index: 12; display: flex; flex-direction: column; border-radius: 12px; overflow: hidden;
  background: rgba(20,26,36,.72); border: 1px solid rgba(255,255,255,.12); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.xr-zoom button { width: 40px; height: 40px; border: 0; background: none; color: #e8f3f2; font: 700 22px/1 system-ui, sans-serif; cursor: pointer; }
.xr-zoom button + button { border-top: 1px solid rgba(255,255,255,.1); }
.xr-zoom button:hover { background: rgba(255,255,255,.08); }
.xr-hs { position: absolute; left: 50%; top: 26%; transform: translate(-50%, -50%) scale(.6); pointer-events: none; opacity: 0; z-index: 30;
  font: 900 clamp(30px, 6vw, 64px)/1 Inter, 'Segoe UI', system-ui, sans-serif; letter-spacing: .08em; color: #fff; white-space: nowrap;
  -webkit-text-stroke: 2px #b3001b; text-shadow: 0 0 18px rgba(255,40,60,.85), 0 4px 0 #6b0010; }
.xr-hs.on { animation: xr-hs 1.25s cubic-bezier(.2,1.4,.4,1) forwards; }
@keyframes xr-hs { 0% { opacity: 0; transform: translate(-50%, -50%) scale(1.8) rotate(-6deg); } 12% { opacity: 1; transform: translate(-50%, -50%) scale(1) rotate(-3deg); }
  75% { opacity: 1; transform: translate(-50%, -50%) scale(1.04) rotate(-3deg); } 100% { opacity: 0; transform: translate(-50%, -62%) scale(.96) rotate(-3deg); } }
.xr-unl { max-width: 360px; margin: 6px auto; display: flex; flex-wrap: wrap; gap: 5px; justify-content: center; align-items: center; font-size: 12px; font-weight: 800; color: #f3c969; } .xr-unl span { font-weight: 600; color: #eef3f8; background: rgba(255,255,255,.08); padding: 3px 8px; border-radius: 999px; }
.xr-xp span { grid-column: 1 / -1; font-size: 12px; color: #cfe9e6; } .xr-xp i { grid-column: 1 / -1; height: 6px; border-radius: 999px; background: rgba(255,255,255,.12); overflow: hidden; }
.xr-xp i u { display: block; height: 100%; background: linear-gradient(90deg, #4fd1c5, #9fe7e0); border-radius: 999px; transition: width .8s ease-out; }
.xr-xp.up { border-color: #f3c969; box-shadow: 0 0 24px rgba(243,201,105,.25); } @keyframes xr-pop { 0% { transform: scale(.4); } 70% { transform: scale(1.15); } 100% { transform: scale(1); } }
.xr kbd { background: #4fd1c5 !important; color: #052a26 !important; border-radius: 6px !important; }
`;
  document.head.appendChild(s);
}
