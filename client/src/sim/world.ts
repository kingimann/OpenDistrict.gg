// The scene's ground truth, shared by the browser (extract/game.ts) and the game server (gameserver/): the maps
// (the yard, the farm, the arena, a place, a district), their solid things, stashes, rooms and doors, and the
// constants of movement and combat. Pure: no DOM, no canvas, no clock; the same seed builds the same yard everywhere.
import { PLATE_W, PLATE_D, PLATE_SPOTS, plateColliders } from "./plate.js";
// the car picture for a parked car (carsprites.ts in the page; none on the server: only the look depends on it)
let pickCar: (face: "lr" | "ll", seed: number) => string | null = () => null;
export function setCarPicker(f: (face: "lr" | "ll", seed: number) => string | null): void { pickCar = f; }
export const N = 44;                 // the yard: N x N tiles
export const RAID_S = 6 * 60;        // the raid clock
export const EXTRACT_S = 5;          // seconds in a zone to get out
export const REVEAL_S = 0.55;        // a stash shows one more thing every this many seconds while you search it
export const BAG_SLOTS = 12;         // what the raid bag holds
export const CARRY_KG = 20;          // carried easily up to this (slowing a little as it fills) ...
export const MAX_KG = 32;            // ... overloaded beyond it: slow, no sprint; at this, a crawl
export const WALK = 3.2, SPRINT = 5.4;   // tiles a second, empty-handed
export const R = 0.26;               // the player's footprint radius (tiles)
export const REACH = 1.25;           // how near a stash must be to search it
// Zombies (owner: "add npcs as placeholders for zombies. they can push me", "dont over crowd it with zombies, enough
// where i can manage"): a few at a time, slower than you; up close one winds up and shoves you back, and it hurts.
// Punch with the left mouse button (or F on a keyboard, the fist button on a touch screen): three punches drop one.
// Your health runs out and you die: on a server raid you lose everything you have on you.
export const Z = { count: 5, walk: 0.8, chase: 2.3, see: 7, lose: 11, hp: 60, reach: 0.8, windup: 0.4, cooldown: 1.4, shove: 1.5, damage: 9, respawnS: 40, r: 0.28 };
export const ME_HP = 100;
export const PUNCH = { cooldown: 0.45, reach: 1.2, arc: 1.2, damage: 22, shove: 1.3, impact: 0.13 };
// the kick (right mouse button, or Q; with the pistol out these are the gun butt instead): as quick to throw as a punch, longer, harder, a bigger shove; a beat to recover
export const KICK = { cooldown: 0.7, reach: 1.45, arc: 1.0, damage: 34, shove: 2.3, impact: 4 / 12, still: 0.3 };   // (the kick clip: 9 frames at 12 fps, the blow on frame 4)

export type Kind = "wall" | "fence" | "warehouse" | "container" | "car" | "crates" | "barrel" | "pallet" | "skip" | "lamp" | "tyres" | "forklift" | "drums"
  | "office" | "tank" | "boxcar" | "dock" | "generator" | "shed" | "bollard" | "iwall" | "rack" | "bench" | "desk" | "cabinet" | "plant" | "kiosk" | "prop";
export interface Obj { flat?: boolean; x: number; y: number; w: number; d: number; kind: Kind; col?: string; seed: number; car?: string | null; round?: boolean; solid: boolean; tall?: boolean; low?: boolean; enter?: boolean; prop?: string; fade?: boolean; ph?: number; plate?: boolean }
export type Rarity = "common" | "uncommon" | "rare" | "epic";
export interface Item { id: number; label: string; value: number; kg: number; icon: string; rarity: Rarity }
export type StashKind = "crate" | "locker" | "bag" | "safe" | "toolbox" | "car" | "shelf" | "desk" | "cabinet";
export const STASH_KINDS: StashKind[] = ["crate", "locker", "bag", "safe", "toolbox", "car", "shelf", "desk", "cabinet"];
// box: what you search it at (a car: the whole car), else a small box at (x, y)
export interface Stash { id: number; x: number; y: number; kind: StashKind; label: string; items: Item[]; revealed: number; box?: { x: number; y: number; w: number; d: number } | undefined; secret?: boolean; found?: boolean }
export interface Zone { x: number; y: number; r: number; name: string }

export const RARITY: Record<Rarity, { col: string; label: string }> = {
  common: { col: "#9aa0a6", label: "Common" }, uncommon: { col: "#5fd08a", label: "Uncommon" }, rare: { col: "#4aa3ff", label: "Rare" }, epic: { col: "#b07cff", label: "Epic" },
};
export const POOL: Record<StashKind | "zombie", Array<Omit<Item, "id">>> = {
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
export const kgText = (kg: number): string => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${Math.round(kg * 10) / 10} kg`);
// how fast the load lets you go (a share of your speed), and whether you can sprint
export function loadFactor(kg: number): { f: number; sprint: boolean; label: string } {
  if (kg <= CARRY_KG) return { f: 1 - 0.3 * kg / CARRY_KG, sprint: true, label: kg > CARRY_KG * 0.7 ? "Heavy" : "Light" };
  const over = Math.min(1, (kg - CARRY_KG) / (MAX_KG - CARRY_KG));
  return { f: Math.max(0.2, 0.62 - 0.42 * over), sprint: false, label: "Overloaded" };
}

export function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- the yard (owner: "bigger map", "add more detail to the map"): 44 x 44 tiles in areas: warehouses (north west), a
// container yard on gravel with a rail line to a tunnel (north east), a car park (south west), an office, a loading dock
// and fuel tanks (south east), and two roads crossing in the middle. Three ways out: the north gate, a hole in the west
// fence and the rail tunnel in the east wall.
export type Decor = { x: number; y: number; kind: "puddle" | "crack" | "weed" | "oil" | "drain" | "litter" | "skid" | "arrow" | "leaves" | "mud"; s: number };
// The pack pictures the yard uses (client/art/objects: roadside, tools/assets/roadside; city, tools/assets/city): the
// registry's footprint (metres, x along and y across: laid out before the registry has loaded) and real height.
export const RS: Record<string, [number, number, number]> = {
  fuel_pump: [0.86, 0.56, 1.76], canopy: [5, 2.6, 3.25], fuel_sign: [1.28, 0.24, 3.4], soda_machine: [1, 0.74, 1.93], snacks_machine: [1, 0.74, 1.93],
  water_machine: [1, 0.74, 1.93], ice_chest: [1.62, 0.8, 1.07], concrete_block: [2, 0.52, 0.85], hazard_block: [2, 0.52, 0.85], road_block: [2, 0.52, 0.85],
  staff_locker: [0.85, 0.56, 1.85], tools_locker: [0.85, 0.56, 1.85], medical_locker: [0.85, 0.56, 1.85], parcel_locker: [0.85, 0.56, 1.85],
  cargo_crate: [1.1, 0.92, 0.86], supply_crate: [1.1, 0.92, 0.86], freight_crate: [1.1, 0.92, 0.86], toolbox: [0.54, 0.32, 0.38],
  checkout: [2, 0.86, 1.42], grocery_shelf: [1.8, 0.54, 1.85], hardware_shelf: [1.8, 0.54, 1.85], pharmacy_shelf: [1.8, 0.54, 1.85], pallet: [1.4, 1, 0.18],
};
export const CITY: Record<string, [number, number, number]> = {
  safe: [0.55, 0.42, 0.8], duffel: [0.8, 0.42, 0.4], backpack: [0.55, 0.42, 0.6], filing_cabinet: [0.77, 0.68, 1.3], toolbox: [0.55, 0.42, 0.4],
  medical_box: [0.55, 0.42, 0.4], weapon_crate: [1.32, 0.42, 0.5],
};
// a picture's registry id and size: "rs:<name>" (Roadside) or "city:<name>" (City Kit; a stash's picture has an _open
// twin it switches to once searched)
export const artId = (a: string, open = false): string => a.startsWith("rs:") ? `props.rs_${a.slice(3)}` : `city.${a.slice(5)}${a.slice(5) in CITY && a !== "city:filing_cabinet" ? (open ? "_open" : "_closed") : ""}`;
export const artSize = (a: string): [number, number, number] => (a.startsWith("rs:") ? RS[a.slice(3)] : CITY[a.slice(5)]) ?? [0.6, 0.5, 0.6];
// the picture a stash is drawn with (none: a plain box), picked by its id so every player sees the same one
export function stashArt(kind: string, id: number): string | null {
  const pick = (a: string[]): string => a[id % a.length]!;
  return kind === "locker" ? pick(["rs:staff_locker", "rs:tools_locker", "rs:medical_locker", "rs:parcel_locker"]) : kind === "crate" ? pick(["rs:cargo_crate", "rs:supply_crate", "rs:freight_crate", "city:weapon_crate"])
    : kind === "toolbox" ? pick(["city:toolbox", "city:medical_box"]) : kind === "shelf" ? pick(["rs:hardware_shelf", "rs:grocery_shelf", "rs:pharmacy_shelf"])
    : kind === "safe" ? "city:safe" : kind === "bag" ? pick(["city:duffel", "city:backpack"]) : kind === "cabinet" ? "city:filing_cabinet" : null;
}
// the surface at a tile (as groundAt's colours: the street, the roads, gravel, the car park, concrete, the rooms' floors)
export function surfaceAt(x: number, y: number): string | null {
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
export let MAP: MapId = "yard";
/** Which map the scene is (and the place or district it is of): set before building the yard. */
export function setScene(map: MapId, place?: PlaceRef, district?: DistrictRef): void { MAP = map; if (place) PLACE = place; if (district) DISTRICT = district; }
// ---- Exploring a place on the city map (owner: "making the map clickable ... user click places explore it, find
// stuff"; chose: walk inside; loot, hidden secrets, danger, jobs and people). A place's inside is laid out from its
// kind (a store, a bank, a garage, a hospital, a police station, an office, a black market), the same for every visit
// to it (seeded by its id). It is a raid on the server like the yard (086): its stash spots take the server's spots of
// the same kind (a shop's shelves, a bank's safes, an office's desks), so what you carry out the door is yours. Guards
// patrol and chase you: caught, you lose what you found there (never what you came in with). Some places hide a stash
// you only notice up close; someone inside may ask a favour (find their keys) and tell you where it is.
export interface PlaceRef { id: number; kind: string; name: string; open: boolean }
export let PLACE: PlaceRef = { id: 0, kind: "shop", name: "", open: true };
export interface Blueprint {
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
export const BLUEPRINTS: Record<string, Blueprint> = {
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
export const blueprintOf = (kind: string): Blueprint => BLUEPRINTS[["shop", "food", "pawn", "phone", "bikes"].includes(kind) ? "store" : kind === "bank" ? "bank" : kind === "gas" ? "gas"
  : ["garage", "cars", "chop"].includes(kind) ? "garage" : kind === "hospital" ? "hospital" : kind === "police" ? "police" : kind === "black" ? "black" : "office"]!;
export const PX0 = 4, PY0 = 4;   // where the building stands in the scene
export const placeSeed = (): number => (PLACE.id * 2654435761) >>> 0;
export const hasSecret = (): boolean => placeSeed() % 10 < 7;
// ---- Raiding a neighbourhood (owner: "random parts of the map that's highlighted that you can raid", "a neighborhood or
// an area", "allow user to raid solo or with a party"): a raid zone on the city map (raidzones.ts) is a neighbourhood:
// two streets crossing, four blocks of buildings (the near ones seen from behind), alleys behind them, parked cars,
// four buildings you can walk into (their insides: the place blueprints above), police on the streets, a passer-by
// with a favour, a hidden stash. Its stash spots share out the server's 44 by kind (cars on the street, crates and bags
// in the alleys, each inside's own), so it is a raid on the server like the yard: what you carry out is yours.
export interface DistrictRef { id: number; name: string; danger: number; rarity?: "common" | "uncommon" | "rare" | "legendary" }
export let DISTRICT: DistrictRef = { id: 0, name: "", danger: 1 };
// what a zone's rarity gives inside: buildings you can walk into, alley stashes, the hidden stash's odds (of 10)
export const D_TIER = { common: { inside: 2, alley: 8, secret: 3 }, uncommon: { inside: 3, alley: 12, secret: 5 }, rare: { inside: 4, alley: 16, secret: 8 }, legendary: { inside: 4, alley: 16, secret: 10 } };
export const dTier = (): typeof D_TIER.common => D_TIER[DISTRICT.rarity ?? "uncommon"];
export const districtSeed = (): number => (DISTRICT.id * 2246822519) >>> 0;
export type Spot = [number, number, StashKind, string, { x: number; y: number; w: number; d: number }?];
export const SCENE: { spots: Spot[]; guards: Array<[number, number]>; rooms: Room[]; npc: { x: number; y: number; who: string; role: string; lines: Blueprint["lines"] } | null } = { spots: [], guards: [], rooms: [], npc: null };
export const roomsNow = (): Room[] => (MAP === "district" ? SCENE.rooms : ROOMS);
export const ROAD_A = 20, ROAD_B = 24;   // the roads: x and y from 20 to 24 (a crossing in the middle), pavements 2 m either side
export const inRoad = (x: number, y: number): boolean => (x >= ROAD_A && x < ROAD_B) || (y >= ROAD_A && y < ROAD_B);
export const inWalk = (x: number, y: number): boolean => !inRoad(x, y) && ((x >= ROAD_A - 2 && x < ROAD_B + 2) || (y >= ROAD_A - 2 && y < ROAD_B + 2));
export const MAP_NAMES: Record<MapId, { raid: string; waves: string }> = {
  yard: { raid: "Night shift · the yard", waves: "Hold the yard" }, farm: { raid: "Dusk · the countryside", waves: "Hold the farm" }, arena: { raid: "The arena", waves: "Hold the arena" }, place: { raid: "Exploring", waves: "Hold the place" }, district: { raid: "Raiding", waves: "Hold the streets" },
};
// the District and City Kit pictures the farm uses: footprint (metres, x along, y across) and real height
export const DP: Record<string, [number, number, number]> = {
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
export const FARM_SPOTS: Array<[number, number]> = [[25.5, 31.0], [30.5, 36.8], [15.5, 8.0], [36.0, 9.6], [41.6, 36.6], [27.8, 13.2], [6.0, 39.6], [23.8, 43.0],
  [13.5, 12.5], [42.0, 21.0], [2.5, 20.5], [14.8, 33.0], [6.0, 17.5], [39.8, 18.0], [8.4, 36.1], [32.0, 3.5], [18.5, 21.5], [24.0, 20.0]];
// its cars you can search (their boxes: along y), and where each room's door is outside (ROOMS' order) and how far
// back out of it you come
export const FARM_CARS: Array<[number, number]> = [[22.6, 28.2], [22.6, 37.6], [37.4, 29.6], [17.6, 36.6], [17.6, 28.4], [17.6, 15.0]];
export const FARM_OUT: Array<[number, number, number]> = [[32, 33.95, 0.35], [27, 42.45, 0.35], [11, 35.95, 0.35], [4, 39.45, 0.35], [35.2, 42.2, 0], [41.0, 42.2, 0], [16.7, 41.15, 0]];
// the farm's water, in 2 m cells: a lake in the north west, a river across the middle (y 24 to 26); its two bridges and
// the pier stand over it (no collision there)
export const waterCell = (i: number, j: number): boolean => {
  const cx = i * 2 + 1, cy = j * 2 + 1;
  return ((cx - 6) / 8) ** 2 + ((cy - 6) / 7) ** 2 < 1 || (j === 12 && cx > -4 && cx < N + 4);
};
export const FARM_DRY: Array<{ x: number; y: number; w: number; d: number }> = [{ x: 20, y: 23, w: 2, d: 4 }, { x: 36, y: 23, w: 2, d: 4 }, { x: 9.75, y: 7, w: 2.5, d: 4 }];
export const farmWater = (x: number, y: number): boolean => waterCell(Math.floor(x / 2), Math.floor(y / 2));
export const farmTrack = (x: number, y: number): boolean => (x >= 20 && x < 22) || (y >= 34 && y < 36 && x >= 22);
export function farmSurface(x: number, y: number): string | null {
  if (x >= N + 4) return null;
  if (x < 0 || y < 0 || x >= N || y >= N) return "d:grass";
  if (farmTrack(x, y)) return "dirt";
  if (x >= 23 && y >= 27) return "gravel";
  if (x < 19 && y >= 28) return "d:garden";
  if (Math.hypot(x - 25, y - 9) < 5.5) return "dirt";
  return "d:grass";
}
export function farmGround(x: number, y: number): string | null {
  if (x >= N + 4) return null;
  if (farmTrack(x, y)) return "#5a4a36";
  return (x + y) % 2 ? "#3d5a32" : "#40603a";
}
// the stash spots, in the order the server fills them (086 raid_spots)
export const SPOTS: Array<[number, number, Stash["kind"], string]> = [
  [11.2, 9.0, "crate", "Crate"], [9.7, 15.9, "locker", "Locker"], [2.0, 15.8, "bag", "Holdall"], [17.7, 4.6, "safe", "Safe"],
  [26.0, 2.2, "crate", "Crate"], [33.2, 7.8, "bag", "Holdall"], [41.6, 4.6, "locker", "Locker"], [25.5, 10.6, "toolbox", "Toolbox"],
  [14.6, 14.6, "toolbox", "Toolbox"], [31.5, 16.3, "crate", "Crate"], [4.0, 21.2, "crate", "Crate"], [16.9, 26.5, "locker", "Locker"],
  [7.5, 28.2, "bag", "Holdall"], [29.0, 35.4, "toolbox", "Toolbox"], [25.4, 29.9, "safe", "Safe"], [36.2, 35.0, "crate", "Crate"],
  [12.5, 42.4, "bag", "Holdall"], [42.9, 25.0, "locker", "Locker"],
];
// cars you can search (glovebox and boot): their bays in the car park (as buildYard lays them out)
export const CAR_SPOTS: Array<[number, number]> = [[23, 0], [23, 2], [30, 1], [30, 4], [37, 0], [37, 3]];
// Rooms: the inside of a building or container you can walk into, placed off to the east of the yard (x >= 60). Walls:
// tall at the back, low at the front (so you see in). outside: where you stand at its door in the yard; inside: where
// you come in; exit: the door back out; things: what is in it (relative); spots: its stashes (relative).
export interface Room { name: string; x: number; y: number; w: number; d: number; floor: string; wall: string; outside: [number, number]; outBack?: number;
  inside: [number, number]; exit: [number, number]; from?: string; lights: Array<[number, number]>;
  things: Array<[Kind, number, number, number, number, Partial<Obj>?]>; spots: Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]>;
  plate?: boolean }
export const ROOMS: Room[] = [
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
export const rectDist = (b: { x: number; y: number; w: number; d: number }, x: number, y: number): number => Math.hypot(Math.max(b.x - x, 0, x - (b.x + b.w)), Math.max(b.y - y, 0, y - (b.y + b.d)));
export const roomAt = (x: number, y: number): Room | null => (x < N + 4 ? null : roomsNow().find((r) => x >= r.x - 0.5 && x <= r.x + r.w + 0.5 && y >= r.y - 0.5 && y <= r.y + r.d + 0.5) ?? null);
export interface Door { x: number; y: number; to: [number, number]; label: string }
// a place's stash spots in the server's order: its own where the blueprint puts them (the hidden one too), every
// other one far away (never reached, never drawn)
export const SPOT_KIND: string[] = ["crate", "locker", "bag", "safe", "crate", "bag", "locker", "toolbox", "toolbox", "crate", "crate", "locker", "bag", "toolbox", "safe", "crate", "bag", "locker",
  "car", "car", "car", "car", "car", "car", "shelf", "shelf", "crate", "locker", "toolbox", "toolbox", "locker", "car", "desk", "desk", "cabinet", "safe", "desk", "locker", "crate", "bag", "crate", "crate", "shelf", "crate",
  // (093: 45 to 84, so every building of a raided neighbourhood has its own things to search)
  "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "cabinet", "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "safe", "shelf", "crate", "locker", "bag", "desk", "car", "shelf", "crate", "safe", "cabinet", "shelf", "crate", "locker", "bag", "desk", "safe", "shelf", "crate", "safe", "crate", "crate", "crate"];
export function placeSpots(): Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]> {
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
export function allSpots(): Array<[number, number, StashKind, string, { x: number; y: number; w: number; d: number }?]> {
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
export const ROAD_EW: [number, number] = [16.5, 19.5], ROAD_NS: [number, number] = [18.5, 21.5], RAIL_Y = 14.8;
export const inYard = (x: number, y: number): boolean => x >= 22.5 && y <= 13.8;      // the container yard's gravel
export const inLot = (x: number, y: number): boolean => x <= 17.2 && y >= 21;         // the car park
// what the ground is at a tile: the street outside, the roads, gravel, the car park's tarmac, concrete slabs
export const shadeCol = (hex: string): string => { const n = parseInt(hex.slice(1), 16); const f = (v: number): string => Math.min(255, Math.round(v * 0.82 + 20)).toString(16).padStart(2, "0"); return `#${f(n >> 16)}${f((n >> 8) & 255)}${f(n & 255)}`; };
export function groundAt(x: number, y: number): string | null {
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
export function buildYard(seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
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
export const ARENA = { x0: 8, y0: 8, x1: 36, y1: 36 };
export const inArena = (x: number, y: number): boolean => x >= ARENA.x0 && x < ARENA.x1 && y >= ARENA.y0 && y < ARENA.y1;
export function buildArena(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
  const { x0, y0, x1, y1 } = ARENA;
  for (let i = x0; i < x1; i++) { add(i, y0 - 0.3, 1, 0.3, "wall"); add(i, y1, 1, 0.3, "wall"); }
  for (let i = y0; i < y1; i++) { add(x0 - 0.3, i, 0.3, 1, "wall"); add(x1, i, 0.3, 1, "wall"); }
  for (const [x, y] of [[x0 + 1.2, y0 + 1.2], [x1 - 1.2, y0 + 1.2], [x0 + 1.2, y1 - 1.2], [x1 - 1.2, y1 - 1.2]] as Array<[number, number]>) add(x - 0.12, y - 0.12, 0.24, 0.24, "lamp", { round: true });
  return { objs, stashes: [], zones: [], spawn: [22, 23.8], decor: [], doors: [] };
}
export function buildPlace(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void, seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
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
export const D_BUILD: Array<[string, number, number, number, number, number, "s" | "n", string]> = [
  ["city.diner", 6, 4, 6, 5.5, 15.6, "s", "food"], ["city.bank", 8, 5, 8, 13.6, 15.1, "s", "bank"],
  ["city.pawn_shop", 5, 4, 6, 29.6, 15.6, "s", "pawn"], ["city.clinic", 6, 5, 8, 36.6, 15.1, "s", "hospital"],
  // (the near block: sharp front-facing pictures, their doors on the side you see; owner: "make sure nothing is blurry")
  ["city.house", 6, 5, 6, 4.9, 28.9, "s", "black"], ["city.supermarket", 10, 6, 8, 13.2, 29.4, "s", "shop"],
  ["city.laundromat", 5, 4, 5, 29.4, 28.4, "s", "shop"], ["city.brick_flats", 7, 5, 10, 37, 28.9, "s", "office"],
];
export function buildDistrict(objs: Obj[], add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void, seed: number): { objs: Obj[]; stashes: Stash[]; zones: Zone[]; spawn: [number, number]; decor: Decor[]; doors: Door[] } {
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
export function layFarm(add: (x: number, y: number, w: number, d: number, kind: Kind, extra?: Partial<Obj>) => void): { zones: Zone[]; spawn: [number, number] } {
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
