// The inventory (server migrations 032, 067): a grid, rob-run style. Things take up cells (a laptop 2×1, a backpack
// 2×2) and can be turned (R while dragging, or the right-click menu). Your pockets are one section of the grid (the
// hotbar); each worn thing with room (a hoodie, a jacket, jeans, a backpack) adds a section of its own. What you
// wear sits beside it, and a container on the other side when you open one (a store's shelves, things on
// the ground, a robbed person's pockets). Drag things between slots and panels: with a mouse, press and drag; on a
// touch screen, hold for a moment, then drag; where it would land lights up, green if it fits. Double-click or
// double-tap moves a thing across in one go (or puts on / takes off what you can wear). Right-click (or a long press
// that is not dragged) opens a menu: split a stack, turn, use or wear, drop. "Half" moves half a stack; drop on the
// Ground panel beside the inventory (its own window: what lies on the ground where you stand) to leave it there.
// The page only shows and asks: every move is one request the server checks (reach, slot, weight, price).
//
// The hotbar (migration 036; owner: "show the inventory bar at the bottom middle like minecraft does"): the first 9
// slots (6 on a phone) along the bottom of the map, always there. Number keys 1-9 or the mouse wheel over the bar pick
// a slot, so does a tap; tapping (or pressing the number of) the picked slot again uses what is in it: food and drink
// are eaten (energy back), clothes and bags are put on. Things drag between the bar and the open inventory. Above
// the slots: health, food, water (server 057) and energy (they run down; low energy or health slows walking).
import type { InvView, Inventory, InvItem, InvSection, ItemKind } from "./generated/messages.js";
import { ask } from "./ui.js";
import { loadCatalog, pieceArt, loadWardrobe, wardrobe, outfitOf as wardrobeOutfit, drawPerson } from "./npclooks.js";
import { outfitPresets, knownPresets, previewId, setPreview, previewLookOf } from "./outfitPresets.js";
import { show as showFigure, lookOf, type Look, type Who } from "./figures.js";
import { Kian, CLIP_SECONDS, LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS, cleanLook, randomLook, sameLook, myLook, loadMyLook,
  setMyLook, pose, type KianLook, type Sprites } from "./kian.js";
import { spritesFor } from "./interior.js";
import { keyOf as boundKey, keyLabel, isKey } from "./controls.js";

// The vitals above the hotbar (server 057): health, food, water and energy.
const VITAL_ICON: Record<string, string> = {
  health: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>',
  hunger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 21V3c-2.2 1.4-3.5 4-3.5 7.5 0 2 1.4 3 3.5 3"/></svg>',
  thirst: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/></svg>',
  energy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/></svg>',
};
type Post = <T>(path: string, body: unknown) => Promise<T>;
interface Deps {
  post: Post;
  toast: (text: string, tone?: boolean | "good" | "bad") => void;
  message: (e: unknown) => string;
  onCash: (cash: number, dirtyCash: number) => void;
  // who the player is, for their figure beside what they wear (same name, same face)
  who?: () => { name: string; level: number } | null;
  get?: <T>(path: string) => Promise<T>;
  // other pages (a fight, a raid) share the inventory: they may take over "use" (true: handled), refuse changes for
  // now (a reason), and hear every new view (what is carried, how fast that lets the player move)
  onUse?: (it: InvItem, k: ItemKind) => boolean | Promise<boolean>;
  locked?: (path: string) => string | null;
  onView?: (v: InvView) => void;
  // a tap on one of your things: true when the page took it (a fight uses it as the turn's item)
  onPick?: (it: InvItem, k: ItemKind) => boolean;
  // the weapon slots beside the hotbar (Primary -6, Secondary -7): a scene that fights with them takes a tap on one (it
  // swaps, as its swap key does) and tells the bar which is in hand with hands(); without it the bar keeps its own
  onHand?: (i: 0 | 1) => void;
}
// What the hotbar shows in a weapon slot, and what a scene tells it (which is in hand, the pistol's loaded rounds).
export interface HandsState { active: 0 | 1; mag?: number | null; magMax?: number; reloading?: boolean }
export interface Selected { slot: number; kind: string; qty: number; label: string; icon: string; use: string | null; equip: string | null; weightG: number; w: number; h: number; src: string | null }
export interface InvApi {
  open: (target?: { inv?: number; venue?: number }) => Promise<void>; close: () => void; peek: () => Promise<void>; hide: () => void; shown: () => boolean;
  selected: () => Selected | null;                           // the thing in the picked hotbar cell
  dropOne: (slot: number) => Promise<number | null>;          // one of it onto the ground (the server's drop): the ground's id
  pickUp: (kind: string) => Promise<boolean>;                 // one of that kind back off the ground into your pockets
  hands: (s: HandsState) => void;
}

// What the player wears, as the figure's clothes (owner: "can you preview the users character in inventory"). Each
// worn thing changes the look; an empty slot shows the plain clothes underneath (a white tee, grey shorts, bare feet).
function outfitOf(me: Inventory, skin: string): Partial<Look> {
  const worn = (slot: number): string | undefined => me.items.find((i) => i.slot === slot)?.kind;
  const head = worn(-1), body = worn(-2), legs = worn(-3), feet = worn(-4), back = worn(-5), hands = worn(-6);
  const o: Partial<Look> = { top: "#e4e0d6", sleeve: "short", legs: "shorts", legCol: "#6a6a72", hat: null, headphones: false, bag: false };
  if (head === "cap") o.hat = "cap";
  if (head && /headphone/.test(head)) o.headphones = true;
  if (body === "hoodie") { o.top = "#4a5a72"; o.sleeve = "long"; }
  if (body === "jacket") { o.top = "#7a6440"; o.sleeve = "long"; }
  if (legs === "jeans") { o.legs = "jeans"; o.legCol = "#2e3a52"; }
  if (legs === "cargo_pants") { o.legs = "trousers"; o.legCol = "#5a5a3e"; }
  o.shoe = feet ? "#efefea" : skin;   // bare feet
  if (back || hands) o.bag = true;
  return o;
}

const EQUIP: Array<[number, string, string]> = [[-1, "head", "Head"], [-2, "body", "Body"], [-3, "legs", "Legs"],
  [-4, "feet", "Feet"], [-5, "back", "Back"], [-6, "hands", "Primary"], [-7, "hands", "Secondary"]];   // (089: two in the hands)

// Our own small line drawings for things (24 x 24, stroked).
export const ICON: Record<string, string> = {
  // weapons and the padded vest (085): held in the hands, worn on the body
  knuckles: "M5 10h14v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3zM5 10V8a1.5 1.5 0 0 1 3 0v2M8 10V7a1.5 1.5 0 0 1 3 0v3M11 10V7a1.5 1.5 0 0 1 3 0v3M14 10V8a1.5 1.5 0 0 1 3 0v2",
  bat: "M4 20l2 0 11-11a3 3 0 0 0-4-4L4 16zM4 20l-1 1",
  pipe: "M5 19L19 5M4 18l2 2M18 4l2 2",
  slingshot: "M12 21v-8M12 13L7 4M12 13l5-9M7 4c2 3 8 3 10 0",
  vest: "M8 3l4 2 4-2 3 3v15H5V6zM5 11h14M12 5v16",
  cap: "M4 15c0-5 3.5-8 8-8s8 3 8 8H4zM4 15h17l-2 2H4z",
  hoodie: "M8 4l4 3 4-3 4 4-2 3v9H6v-9L4 8zM10 4c0 2 1 3 2 3s2-1 2-3M10 14h4",
  jacket: "M8 4l4 2 4-2 4 4-2 3v9h-5V8M11 20H6v-9L4 8l4-4M11 8v12M8 13h2M14 13h2",
  jeans: "M7 3h10l1 18h-4l-2-12-2 12H6zM7 6h10",
  cargo: "M7 3h10l1 18h-4l-2-12-2 12H6zM7 6h10M7 12h3v3H7zM14 12h3v3h-3z",
  shoes: "M3 16v-4l5-1 3 2h4l6 2v3H3zM3 16h18",
  backpack: "M7 7a5 5 0 0 1 10 0v13H7zM9 12h6v4H9zM10 4V3h4v1",
  backpack2: "M6 7a6 6 0 0 1 12 0v14H6zM8 11h8v5H8zM10 3h4M6 14H4v5h2M18 14h2v5h-2",
  duffel: "M3 10h18v9H3zM8 10V7h8v3M3 13h18",
  bottle: "M10 2h4v3l1.5 2v14h-7V7L10 5zM8.5 11h7",
  can: "M7 5h10v15H7zM7 8h10M7 17h10M10 3h4",
  sandwich: "M3 15l9-9 9 9zM3 15v3h18v-3M6 15h12",
  card: "M3 6.5h18v11H3zM3 10h18M6 14.5h4M14.5 14.5h3",
  ccard: "M3 6.5h18v11H3zM3 10h18M6 14h3M13 14.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0M16 14.5a1.5 1.5 0 1 0 3 0a1.5 1.5 0 1 0-3 0",
  bandage: "M4.5 14.5l10-10a3 3 0 0 1 4.2 4.2l-10 10a3 3 0 0 1-4.2-4.2zM9 10l5 5M10.5 12h.01M12 10.5h.01M12 13.5h.01M13.5 12h.01",
  firstaid: "M4 7h16v13H4zM9 7V4.5h6V7M12 10.5v6M9 13.5h6",
  chips: "M6 3h12l-1 18H7zM9 9l6 6M15 9l-6 6",
  bar: "M3 9h18v6H3zM7 9v6M11 9v6",
  wallet: "M3 7h16v12H3zM3 7l13-3v3M15 12h6v4h-6z",
  watch: "M9 3h6v4H9zM9 17h6v4H9zM7 7h10v10H7zM12 10v2l1.5 1.5",
  necklace: "M5 4c0 8 3 12 7 12s7-4 7-12M12 16v2M10 18h4l-2 3z",
  headphones: "M4 15v-3a8 8 0 0 1 16 0v3M4 14h3v6H4zM17 14h3v6h-3z",
  laptop: "M5 5h14v10H5zM2 18h20l-2-3H4z",
  screwdriver: "M14 3l7 7-3 1-5-5zM13 6l-9 9 2 3 3 2 9-9",
  lockpick: "M4 20l9-9M13 11l2-5 3 1-1 3 3 1-2 4zM4 20l2-1",
  torch: "M8 3h8l-1 6H9zM9 9h6v12H9zM12 13v3",
  // money (migration 040): a stack of banknotes; dirty cash a rolled wad with a band
  cash: "M3 7h18v10H3zM6 10h1M17 14h1M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
  dirty: "M4 9a8 4 0 0 1 16 0v6a8 4 0 0 1 -16 0zM4 9a8 4 0 0 0 16 0M10 7v10M14 7v10",
  // phones (session 2's migration 033_phone_items: phone_1 .. phone_4)
  phone1: "M8 2h8v9H8zM7 12h10v10H7zM10 4h4v5h-4zM9 15h6M9 18h6",
  phone2: "M7 2h10v20H7zM9 4h6v6H9zM9 13h2M13 13h2M9 16h2M13 16h2M9 19h2M13 19h2",
  phone3: "M6 2h12v20H6zM8 5h8v12H8zM11 19h2",
  phone4: "M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM10 20h4",
  // the gas station's (migration 078)
  coffee: "M5 8h11v8a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 10h2a2 2 0 0 1 0 4h-2M8 3v3M11 3v3M14 3v3",
  slushie: "M7 7h10l-1.5 14h-7zM6 7h12M12 7l2-5M9 12h6",
  hotdog: "M3 13a9 4 0 0 0 18 0M4 12c2-2 14-2 16 0M6 12c3 1 9 1 12 0",
  candy: "M7 8h10v8H7zM7 12H3l2-2M3 12l2 2M17 12h4l-2-2M21 12l-2 2",
  donut: "M12 4a8 8 0 1 0 0.01 0zM12 9.5a2.5 2.5 0 1 0 0.01 0zM7 8l1 1M16 7l-1 1M17 14l-1-.5M8 16l1-1",
  jerky: "M5 6c4-2 10 0 14 3l-2 9c-4-2-8-3-12-2zM8 9l6 2M7 13l6 2",
  scratch: "M4 5h16v14H4zM7 9h4v4H7zM13 9h4v4h-4zM8 16h8",
  lighter: "M8 9h8v12H8zM9 9V6h3v3M13 4c1 1.5 1 3-.5 4M8 13h8",
  shades: "M3 10h7v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2zM14 10h7v4a2 2 0 0 1-2 2h-3a2 2 0 0 1-2-2zM10 11h4",
  freshener: "M12 3v4M8 7h8l-1 4 3 3-6 7-6-7 3-3z",
  // what turns up on a raid (086)
  wire: "M4 12a8 4 0 1 0 16 0a8 4 0 1 0 -16 0M7 12a5 2.5 0 1 0 10 0a5 2.5 0 1 0 -10 0M20 12l2 4",
  plug: "M10 2h4v5h-4zM9 7h6v4H9zM11 11h2v8l-1 3-1-3z",
  drill: "M3 7h12v5H3zM15 8.5h6M6 12l-1 9h5l1-9M9 15h2",
  battery: "M3 8h18v12H3zM6 5h3v3H6zM15 5h3v3h-3zM6 13h3M15 13h3M16.5 11.5v3",
  tape: "M12 7a5 5 0 1 0 0.01 0zM12 10a2 2 0 1 0 0.01 0zM17 12h4v3h-5",
  wrench: "M14 4a4 4 0 0 0 5 5l-9 9a2 2 0 0 1-3-3l9-9zM16 4l1 2 2 1",
  grinder: "M3 10h11v4H3zM14 12a4 4 0 1 0 8 0a4 4 0 1 0 -8 0M7 14v5h3v-5",
  gloves: "M7 21v-8L5 9l2-1 2 3V4h2v7V3h2v8V4h2v8l2-3 2 1-3 6v5z",
  keycard: "M5 3h14v18H5zM9 6h6M8 13h8v4H8zM12 8.5v2",
  envelope: "M3 6h18v12H3zM3 6l9 7 9-7M14 15h4",
  bundle: "M4 8h16v9H4zM4 11h16M10 8v9M14 8v9M6 5h12",
  goldbar: "M6 9h12l3 8H3zM8 9l1-3h6l1 3M3 17h18",
  ring: "M12 9a5.5 5.5 0 1 0 0.01 0zM9 4h6l-3 5z",
  // zombie runs (088): the pistol and its rounds
  pistol: "M3 8h15l1 3h-6l-1 2h-2l-1 4H5l1-6H3zM13 11v2",
  ammo: "M7 20V9l1.5-4L10 9v11zM11 20V9l1.5-4L14 9v11zM15 20V9l1.5-4L18 9v11zM6 20h13",
};
// Use the item ID where available. Several pieces share a legacy icon name.
const ITEM_ART: Readonly<Record<string,string>> = {
  "cash": "cash",
  "dirty": "dirty_cash",
  "card": "debit_card",
  "ccard": "credit_card",
  "cap": "cap",
  "hoodie": "hoodie",
  "jacket": "jacket",
  "jeans": "jeans",
  "cargo": "cargo_pants",
  "shoes": "sneakers",
  "backpack": "small_backpack",
  "backpack2": "large_backpack",
  "duffel": "duffel",
  "vest": "riot_vest",
  "bottle": "water",
  "can": "soda",
  "sandwich": "sandwich",
  "chips": "chips",
  "bar": "energy_bar",
  "bandage": "bandage",
  "firstaid": "first_aid",
  "coffee": "coffee",
  "slushie": "slushie",
  "hotdog": "hot_dog",
  "candy": "candy_bar",
  "donut": "donut",
  "jerky": "jerky",
  "scratch": "scratch_card",
  "wallet": "wallet",
  "watch": "watch",
  "necklace": "necklace",
  "headphones": "headphones",
  "laptop": "laptop",
  "knuckles": "brass_knuckles",
  "bat": "baseball_bat",
  "phone1": "phone_1",
  "phone2": "phone_2",
  "pipe": "pipe",
  "phone3": "phone_3",
  "pistol": "pistol",
  "slingshot": "slingshot",
  "ammo": "ammo_9mm",
  "phone4": "phone_4",
  "screwdriver": "screwdriver",
  "lockpick": "lockpick",
  "torch": "flashlight",
  "lighter": "lighter",
  "shades": "sunglasses",
  "freshener": "air_freshener",
  "wire": "copper_wire",
  "dumbbells": "dumbbells",
  "img:car/spark_plug": "spark_plugs",
  "books": "study_books",
  "drill": "power_drill",
  "img:car/battery": "car_battery",
  "tape": "duct_tape",
  "wrench": "wrench_set",
  "grinder": "angle_grinder",
  "gloves": "work_gloves",
  "keycard": "keycard",
  "envelope": "cash_envelope",
  "bundle": "cash_bundle",
  "goldbar": "gold_bar",
  "ring": "diamond_ring",
  "img:computer/cpu": "computer_cpu",
  "img:computer/graphics_card": "computer_graphics_card",
  "img:computer/motherboard": "computer_motherboard",
  "img:computer/ram": "computer_ram",
  "img:computer/ssd": "computer_ssd",
  "img:computer/hard_drive": "computer_hard_drive",
  "img:computer/m2_ssd": "computer_m2_ssd",
  "img:computer/power_supply": "computer_power_supply",
  "img:computer/heatsink": "computer_heatsink",
  "img:computer/cooling_fan": "computer_cooling_fan",
  "img:computer/ethernet_cable": "computer_ethernet_cable",
  "img:computer/usb_drive": "computer_usb_drive",
  "img:computer/computer_case": "computer_computer_case",
  "img:computer/keyboard": "computer_keyboard",
  "img:computer/mouse": "computer_mouse",
  "img:computer/monitor": "computer_monitor",
  "img:car/tire": "car_tire",
  "img:car/radiator": "car_radiator",
  "img:car/engine": "car_engine",
  "img:car/alternator": "car_alternator",
  "img:car/starter_motor": "car_starter_motor",
  "img:car/turbocharger": "car_turbocharger",
  "img:car/disc_brake": "car_disc_brake",
  "img:car/coilover": "car_coilover",
  "img:car/steering_wheel": "car_steering_wheel",
  "img:car/headlamp": "car_headlamp",
  "img:car/oil_filter": "car_oil_filter",
  "img:car/muffler": "car_muffler",
  "img:car/transmission": "car_transmission",
  "img:car/fuel_can": "car_fuel_can",
  "img:drugs/painkillers": "drugs_painkillers",
  "img:drugs/antibiotics": "drugs_antibiotics",
  "img:drugs/ointment": "drugs_ointment",
  "img:drugs/medicine_jar": "drugs_medicine_jar",
  "img:drugs/sleeping_tablets": "drugs_sleeping_tablets",
  "img:drugs/cough_syrup": "drugs_cough_syrup",
  "img:drugs/medicine_vial": "drugs_medicine_vial",
  "img:drugs/inhaler": "drugs_inhaler",
  "img:drugs/cannabis_leaf": "drugs_cannabis_leaf",
  "img:drugs/cannabis_flower": "drugs_cannabis_flower",
  "img:drugs/hashish": "drugs_hashish",
  "img:drugs/mushrooms": "drugs_mushrooms",
  "img:drugs/pressed_tablet": "drugs_pressed_tablet",
  "img:drugs/foil_packet": "drugs_foil_packet",
  "img:drugs/white_powder": "drugs_white_powder",
  "img:drugs/blue_crystals": "drugs_blue_crystals"
};
const ITEM_IDS = new Set(["cash", "dirty_cash", "debit_card", "credit_card", "cap", "hoodie", "jacket", "jeans", "cargo_pants", "sneakers", "running_shoes", "small_backpack", "large_backpack", "duffel", "riot_vest", "water", "soda", "sandwich", "chips", "energy_bar", "bandage", "first_aid", "coffee", "slushie", "hot_dog", "candy_bar", "donut", "jerky", "scratch_card", "wallet", "watch", "necklace", "headphones", "laptop", "brass_knuckles", "baseball_bat", "phone_1", "phone_2", "pipe", "phone_3", "pistol", "slingshot", "ammo_9mm", "phone_4", "screwdriver", "lockpick", "flashlight", "lighter", "sunglasses", "air_freshener", "copper_wire", "dumbbells", "spark_plugs", "study_books", "power_drill", "car_battery", "duct_tape", "wrench_set", "angle_grinder", "work_gloves", "keycard", "cash_envelope", "cash_bundle", "gold_bar", "diamond_ring", "wd_hat", "wd_top", "wd_legs", "wd_shoes", "computer_cpu", "computer_graphics_card", "computer_motherboard", "computer_ram", "computer_ssd", "computer_hard_drive", "computer_m2_ssd", "computer_power_supply", "computer_heatsink", "computer_cooling_fan", "computer_ethernet_cable", "computer_usb_drive", "computer_computer_case", "computer_keyboard", "computer_mouse", "computer_monitor", "car_tire", "car_radiator", "car_engine", "car_alternator", "car_starter_motor", "car_turbocharger", "car_disc_brake", "car_coilover", "car_steering_wheel", "car_headlamp", "car_oil_filter", "car_muffler", "car_transmission", "car_fuel_can", "drugs_painkillers", "drugs_antibiotics", "drugs_ointment", "drugs_medicine_jar", "drugs_sleeping_tablets", "drugs_cough_syrup", "drugs_medicine_vial", "drugs_inhaler", "drugs_cannabis_leaf", "drugs_cannabis_flower", "drugs_hashish", "drugs_mushrooms", "drugs_pressed_tablet", "drugs_foil_packet", "drugs_white_powder", "drugs_blue_crystals"]);
// The 3D render of a thing (art/stock3d/icons), or null for one without (a found piece of clothing, a line icon)
export function iconSrc(code: string, id?: string): string | null {
  const key = id && ITEM_IDS.has(id) ? id : Object.hasOwn(ITEM_ART, code) ? ITEM_ART[code] : undefined;
  return key && !code.startsWith("wd:") ? `art/stock3d/icons/${key}.webp` : null;
}
const icon = (code: string, id?: string): string => {
  const key = id && ITEM_IDS.has(id) ? id : Object.hasOwn(ITEM_ART, code) ? ITEM_ART[code] : undefined;
  if (key && !code.startsWith("wd:")) {
    return `<img class="it-img" src="art/stock3d/icons/${key}.webp" alt="" draggable="false" loading="lazy">`;
  }
  return code.startsWith("wd:") ? pieceArt(code.slice(3)) || icon("hoodie")   // (a found piece of clothing: its own picture, 091)
    : code.startsWith("img:") ? `<img class="it-img" src="art/items/pack/${code.slice(4).replace(/[^a-z0-9_/]/g, "")}.webp" alt="" draggable="false" loading="lazy">`   // (094: a picture from the owner's item pack)
    : `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[code] ?? "M5 5h14v14H5z"}"/></svg>`;
};
// A found piece of clothing (091) shows as itself: its name, its picture from the wardrobe, its rarity's colour.
const RARITY_TIER = ["common", "uncommon", "rare", "epic"];
type Shown = ItemKind & { tier?: string };
function shownKind(k: ItemKind | undefined, it: InvItem | undefined): Shown | undefined {
  if (!k || !it?.look) return k;
  return { ...k, label: it.name ?? k.label, icon: `wd:${it.look}`, tier: RARITY_TIER[it.rarity ?? 0] ?? "common" };
}
// a stack of money shows its amount ($25k), not a count
const isMoney = (kind: string): boolean => kind === "cash" || kind === "dirty_cash";
const amount = (n: number): string => (n >= 10000 ? `$${Math.round(n / 1000)}k` : n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `$${n}`);
const kg = (g: number): string => (g / 1000).toFixed(g < 10000 ? 1 : 0).replace(/\.0$/, "") + " kg";
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

// ---- the grid (server 067): a thing's slot is its top-left cell; each section is its own grid
const cellsOf = (sec: InvSection): number => sec.cols * sec.rows;
const secOf = (inv: Inventory, slot: number): InvSection | undefined =>
  inv.sections.find((q) => slot >= q.offset && slot < q.offset + cellsOf(q));
// its size where it is: in a player's grid its own (turned or not); a container shows each thing in one cell
const shownDims = (inv: Inventory, it: InvItem): [number, number] => (inv.kind === "player" && it.slot >= 0 ? [it.w, it.h] : [1, 1]);
function fitsAt(inv: Inventory, slot: number, w: number, h: number, ignore: number | null): boolean {
  const sec = secOf(inv, slot);
  if (!sec) return false;
  if (inv.kind !== "player") return !inv.items.some((i) => i.slot === slot && i.slot !== ignore);
  const c = (slot - sec.offset) % sec.cols, r = Math.floor((slot - sec.offset) / sec.cols);
  if (c + w > sec.cols || r + h > sec.rows) return false;
  return !inv.items.some((i) => {
    if (i.slot === ignore || i.slot < sec.offset || i.slot >= sec.offset + cellsOf(sec)) return false;
    const oc = (i.slot - sec.offset) % sec.cols, or = Math.floor((i.slot - sec.offset) / sec.cols);
    return c < oc + i.w && oc < c + w && r < or + i.h && or < r + h;
  });
}
function firstFit(inv: Inventory, w: number, h: number, ignore: number | null): number | null {
  for (const sec of inv.sections) for (let i = 0; i < cellsOf(sec); i++) if (fitsAt(inv, sec.offset + i, w, h, ignore)) return sec.offset + i;
  return null;
}
// the thing covering a cell (its top-left may be elsewhere)
function covering(inv: Inventory, slot: number): InvItem | undefined {
  const sec = secOf(inv, slot);
  if (!sec || inv.kind !== "player") return inv.items.find((i) => i.slot === slot);
  const c = (slot - sec.offset) % sec.cols, r = Math.floor((slot - sec.offset) / sec.cols);
  return inv.items.find((i) => {
    if (i.slot < sec.offset || i.slot >= sec.offset + cellsOf(sec)) return false;
    const oc = (i.slot - sec.offset) % sec.cols, or = Math.floor((i.slot - sec.offset) / sec.cols);
    return c >= oc && c < oc + i.w && r >= or && r < or + i.h;
  });
}

// A worn or held thing's condition (085): a bar along its bottom when it is not new, red when broken.
function condBar(k: ItemKind, it: InvItem): string {
  const c = it.cond ?? 100;
  if (!k.equip || c >= 100) return "";
  return `<s class="inv-cond${c <= 0 ? " broken" : ""}" style="--c:${c}"><span style="width:${Math.max(4, c)}%"></span></s>`;
}
function condText(k: ItemKind, it: InvItem): string {
  const c = it.cond ?? 100;
  return !k.equip || c >= 100 ? "" : c <= 0 ? " · broken" : ` · ${c}% condition`;
}

export const iconSvg = (code: string): string => icon(code);
export function setupInventory(deps: Deps): InvApi {
  void loadCatalog();
  let kinds = new Map<string, ItemKind>();
  let view: InvView | null = null;
  let half = false;
  let nearby: Array<{ id: number; label: string; kind?: string }> = [];
  // the map page has these; another page gets them made
  const made = (id: string, label: string, role?: string): HTMLElement => {
    let el = document.getElementById(id);
    if (!el) {
      el = document.createElement("div");
      el.id = id; el.hidden = true; el.setAttribute("aria-label", label);
      if (role) el.setAttribute("role", role);
      document.body.appendChild(el);
    }
    return el;
  };
  const bar = made("hotbar", "Hotbar: 1-9 to pick, again to use");
  // health, food, water and energy: their own panel on the left (owner: "seperate health, hunger, thirst and energy UI
  // from inventory hot bar, put it on the left hand side")
  const vitals = made("vitals", "Health, food, water and energy");
  const root = made("inv", "Inventory", "dialog");
  // the ground near you: a panel of its own beside the inventory (owner: "i want ground to be a seperate UI from inventory")
  const gp = made("inv-ground", "Things on the ground near you", "region");
  gp.classList.add("inv-drop");
  gp.dataset.drop = "ground";
  let picked = 0;
  try {
    picked = Number(localStorage.getItem("openwar.hotbar") ?? 0) || 0;
  } catch {
    // no storage: start at the first slot
  }
  // which weapon slot is in hand (0: Primary, 1: Secondary); a scene that fights sets it (hands()), else it is kept here
  let hands: HandsState = { active: 0 };
  try { hands.active = localStorage.getItem("openwar.hand") === "1" ? 1 : 0; } catch { /* no storage */ }
  const phone = window.matchMedia("(max-width: 640px)");
  const barSize = (): number => (view ? barOf(view.me).cols : 6);   // the pockets' first row is the hotbar

  async function loadKinds(): Promise<void> {
    if (kinds.size) return;
    try {
      const r = await deps.post<{ kinds: ItemKind[] }>("/api/inv/kinds", {});
      kinds = new Map(r.kinds.map((k) => [k.code, k]));
    } catch {
      // try again next time
    }
  }

  // A worn place (head, body, ... secondary) beside the figure: its name shows while it is empty.
  function cell(inv: Inventory, slot: number, label = ""): string {
    const it = inv.items.find((i) => i.slot === slot);
    const k = shownKind(it ? kinds.get(it.kind) : undefined, it);
    const money = !!it && isMoney(it.kind);
    const tip = k ? (money ? `${k.label}: $${it!.qty.toLocaleString("en-US")}` : `${k.label}${it!.qty > 1 ? ` × ${it!.qty}` : ""} · ${kg(k.weightG * it!.qty)}${it!.price != null ? ` · $${it!.price}` : ""}`) : label;
    return `<div class="slot${slot < 0 ? " eq" : ""}${it ? " full" : ""}" data-inv="${inv.kind === "player" ? "me" : inv.id}" data-slot="${slot}" data-label="${esc(label)}"${it ? ` aria-label="${esc(tip)}"` : ` title="${esc(tip)}"`}>
      ${it && k ? `<div class="thing${money ? " money" : ""}" data-tier="${tierOf(k)}" data-kind="${it.kind}" data-inv="${inv.kind === "player" ? "me" : inv.id}" data-slot="${slot}" data-w="${it.w}" data-h="${it.h}" data-rot="${it.rot ? 1 : 0}">${icon(k.icon, k.code)}${money ? `<b>${amount(it.qty)}</b>` : it.qty > 1 ? `<b>${it.qty}</b>` : ""}${it.price != null ? `<i>$${it.price}</i>` : ""}${condBar(k, it)}</div>`
        : `<span>${esc(label)}</span>`}</div>`;
  }

  // A section as a grid: its cells, and on top of them the things, each spanning its size.
  // (mark: the pockets in the open inventory, their first row numbered as the hotbar it is)
  function gridHtml(inv: Inventory, sec: InvSection, hotbar = false, mark = false): string {
    const key = inv.kind === "player" ? "me" : String(inv.id);
    let html = "";
    for (let i = 0; i < cellsOf(sec); i++) {
      const c = i % sec.cols, r = Math.floor(i / sec.cols), slot = sec.offset + i;
      const hb = hotbar || (mark && r === 0);
      html += `<div class="slot${hb ? ` hb${hotbar && i === picked ? " picked" : ""}` : ""}" data-inv="${key}" data-slot="${slot}" style="grid-column:${c + 1};grid-row:${r + 1}">${hb ? `<u>${i + 1}</u>` : ""}</div>`;
    }
    for (const it of inv.items) {
      if (it.slot < sec.offset || it.slot >= sec.offset + cellsOf(sec)) continue;
      const k = shownKind(kinds.get(it.kind), it);
      if (!k) continue;
      const [w, h0] = shownDims(inv, it), h = Math.min(h0, sec.rows - Math.floor((it.slot - sec.offset) / sec.cols)), i = it.slot - sec.offset, c = i % sec.cols, r = Math.floor(i / sec.cols);
      const money = isMoney(it.kind);
      const tip = money ? `${k.label}: $${it.qty.toLocaleString("en-US")}` : `${k.label}${it.qty > 1 ? ` × ${it.qty}` : ""} · ${kg(k.weightG * it.qty)} · ${it.w}×${it.h}${it.price != null ? ` · $${it.price}` : ""}${condText(k, it)}`;
      const pick = hotbar && picked >= i && picked < i + w ? " picked" : "";
      html += `<div class="thing${money ? " money" : ""}${w > 1 || h > 1 ? " big" : ""}${it.rot && w !== h ? " rot" : ""}${pick}" data-kind="${it.kind}" data-inv="${key}" data-slot="${it.slot}" data-tier="${tierOf(k)}"
        data-w="${it.w}" data-h="${it.h}" data-rot="${it.rot ? 1 : 0}" aria-label="${esc(tip)}" style="grid-column:${c + 1} / span ${w};grid-row:${r + 1} / span ${h}">${hotbar || (w * h === 1 && k.label.length > 12) ? "" : `<em class="nm">${esc(k.label)}</em>`}${icon(k.icon, k.code)}${money ? `<b>${amount(it.qty)}</b>` : it.qty > 1 ? `<b>${it.qty}</b>` : ""}${it.price != null ? `<i>$${it.price}</i>` : ""}${condBar(k, it)}</div>`;
    }
    return `<div class="grid g" data-inv="${key}" data-off="${sec.offset}" data-cols="${sec.cols}" data-rows="${sec.rows}" style="--cols:${sec.cols}">${html}</div>`;
  }
  // a thing's value tier, for the colour strip on its cell (the Tactical look: owner, "first one"): by its price
  const tierOf = (k: Shown): string => k.tier ?? (isMoney(k.code) ? "cash" : k.price >= 1000 ? "epic" : k.price >= 250 ? "rare" : k.price >= 60 ? "uncommon" : "common");
  const pocketsOf = (me: Inventory): InvSection => me.sections[0] ?? { offset: 0, cols: 6, rows: 1, equip: null, label: "Pockets" };
  const barOf = (me: Inventory): InvSection => ({ ...pocketsOf(me), rows: 1 });   // (096: the pockets have 3 rows; the hotbar is the first)

  // ---- the hotbar
  let nameTimer = 0;
  function renderBar(): void {
    if (!view) {
      bar.hidden = true; vitals.hidden = true;
      return;
    }
    const me = view.me, n = barSize(), energy = Math.max(0, Math.min(100, view.energy ?? 100));
    picked = Math.max(0, Math.min(n - 1, picked));
    const slow = (view.energySpeed ?? 1) < 0.995;
    const vit = (view as unknown as { vitals?: { health: number; hunger: number; thirst: number; healing?: boolean } }).vitals;
    const meter = (k: string, label: string, v: number, note: string): string => `<div class="hb-vital ${k}${v < 25 ? " low" : ""}" title="${label} ${v} of 100${note}">
        ${VITAL_ICON[k]}<span class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></span><b>${Math.round(v)}</b></div>`;
    vitals.innerHTML = `${vit ? meter("health", "Health", vit.health, vit.health < 100 ? (vit.healing ? ": healing" : ": eat and drink to heal") : "")
        + meter("hunger", "Food", vit.hunger, vit.hunger < 25 ? ": hungry, eat something" : "")
        + meter("thirst", "Water", vit.thirst, vit.thirst < 25 ? ": thirsty, drink something" : "") : ""}
        ${meter("energy", "Energy", energy, slow ? `: tired, walking at ${Math.round((view.energySpeed ?? 1) * 100)}%` : "")}`;
    vitals.hidden = false;
    bar.innerHTML = `<div class="hb-name" id="hb-name"></div>
      <div class="hb-row"><div class="hb-slots">${gridHtml(me, barOf(me), true)}</div><div class="hb-hands" role="group" aria-label="Weapons">${handsHtml()}</div></div>`;
    bar.dataset.energy = String(energy);
    bar.hidden = false;
  }
  // ---- the weapon slots (owner: "add two hotbars that shows the players primary weapon and secondary"): Primary (-6)
  // and Secondary (-7) beside the hotbar, each its thing's picture and name (an empty one: your bare hands), the pistol's
  // rounds, the one in hand lit; the swap key's label on them. A tap picks that one (the swap key does the same).
  const HANDS_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 13V6.5a1.5 1.5 0 0 1 3 0V12M11 11V5a1.5 1.5 0 0 1 3 0v6M14 11V6a1.5 1.5 0 0 1 3 0v7.5c0 4-2.5 6.5-6 6.5-2.6 0-4-1.3-5.4-3.4L4 14.2a1.5 1.5 0 0 1 2.5-1.6L8 14.5"/></svg>';
  let handsShown = "";
  function handsHtml(): string {
    if (!view) return "";
    const me = view.me, key = keyLabel(boundKey("swap"));
    const spare = me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).reduce((t, i) => t + i.qty, 0);
    const html = ([[-6, "Primary"], [-7, "Secondary"]] as const).map(([slot, role], n) => {
      const it = me.items.find((i) => i.slot === slot), k = it ? shownKind(kinds.get(it.kind), it) : undefined;
      const name = k ? k.label : "Hands", on = hands.active === n;
      const gun = it?.kind === "pistol";
      const mag = gun && hands.mag != null ? `${hands.mag}/${hands.magMax ?? 12}${hands.reloading ? "…" : ""}` : "";
      const tip = gun ? ` (${mag ? `${mag} loaded, ` : ""}${spare} spare)` : "";
      return `<button type="button" class="hb-hand${on ? " on" : ""}${k ? "" : " empty"}" data-hand="${n}" title="${role}: ${esc(name)}${tip}${on ? " · in hand" : ` · ${key} or tap to hold`}" aria-pressed="${on}">
        <u>${role === "Primary" ? "1st" : "2nd"}</u>${gun ? `<i class="am">${mag || `×${spare}`}</i>` : ""}<span class="hi">${k ? icon(k.icon, k.code) : HANDS_SVG}</span><em>${esc(name)}${gun && mag ? `<s> · ${spare}</s>` : ""}</em></button>`;
    }).join("");
    return `<kbd class="hb-key" title="${key}: swap weapons">${esc(key)}</kbd>${html}`;
  }
  function renderHands(): void {
    const box = bar.querySelector<HTMLElement>(".hb-hands");
    if (!box) return;
    const html = handsHtml();
    if (html !== handsShown || !box.firstChild) { handsShown = html; box.innerHTML = html; }
  }
  function setHands(s: HandsState): void {
    hands = { ...s };
    renderHands();
  }
  function tapHand(i: 0 | 1): void {
    if (deps.onHand) { deps.onHand(i); return; }
    if (hands.active === i) return;
    hands = { ...hands, active: i };
    try { localStorage.setItem("openwar.hand", String(i)); } catch { /* not remembered */ }
    renderHands();
  }
  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>(".hb-hand");
    if (b) { e.preventDefault(); tapHand(b.dataset.hand === "1" ? 1 : 0); }
  });
  // on the map (no scene to fight in), the swap key lights the other one; a scene with its own swap tells hands() instead
  document.addEventListener("keydown", (e) => {
    if (deps.onHand || !view || bar.hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !isKey(e, "swap")) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]"))) return;
    tapHand(hands.active === 1 ? 0 : 1);
  });
  // ---- for the scenes that throw things (extract/game.ts): the picked cell's thing, one of it to the ground and back
  function selected(): Selected | null {
    if (!view) return null;
    const it = covering(view.me, picked), k = it ? kinds.get(it.kind) : undefined;
    if (!it || !k) return null;
    return { slot: it.slot, kind: it.kind, qty: it.qty, label: shownKind(k, it)!.label, icon: k.icon, use: k.use ?? null, equip: k.equip ?? null,
      weightG: k.weightG, w: it.w, h: it.h, src: it.look ? null : iconSrc(k.icon, k.code) };
  }
  async function dropOne(slot: number): Promise<number | null> {
    const r = await send("/api/inv/drop", { slot, qty: 1 }, true);
    return ground?.id ?? r?.other?.id ?? null;
  }
  async function pickUp(kind: string): Promise<boolean> {
    if (!view) return false;
    if (!ground) await loadGround();
    const it = ground?.items.find((i) => i.kind === kind);
    if (!ground || !it) return false;
    const k = kinds.get(kind), w = it.w || 1, h = it.h || 1;
    const stack = view.me.items.find((i) => i.kind === kind && i.slot >= 0 && i.qty < (k?.stackMax ?? 1));
    const to = stack?.slot ?? firstFit(view.me, w, h, null);
    if (to === null) throw new Error("no room in your pockets for that");
    await send("/api/inv/move", { from: { inv: ground.id, slot: it.slot }, to: { inv: "me", slot: to }, qty: 1 }, true);
    return true;
  }
  function showName(): void {
    const it = view ? covering(view.me, picked) : undefined, k = shownKind(it ? kinds.get(it.kind) : undefined, it);
    const el = document.getElementById("hb-name");
    if (!el) return;
    el.textContent = k ? `${k.label}${it!.qty > 1 ? ` × ${it!.qty}` : ""}${k.use ? ` · tap again to ${k.use}` : k.equip ? " · tap again to wear" : ""}` : "";
    el.classList.toggle("on", !!k);
    window.clearTimeout(nameTimer);
    nameTimer = window.setTimeout(() => el.classList.remove("on"), 2200);
  }
  function pick(i: number): void {
    if (!view) return;
    if (i >= barSize()) return;
    if (i === picked) {
      const it = covering(view.me, i);
      if (it) void send("/api/inv/use", { slot: it.slot });
      return;
    }
    picked = i;
    try {
      localStorage.setItem("openwar.hotbar", String(i));
    } catch {
      // not remembered: fine
    }
    renderBar();
    showName();
  }

  // on the map: how much slower the load makes you walk (nothing at full speed)
  function hud(me: Inventory): void {
    const speed = me.speed ?? 1, badge = document.getElementById("inv-speed");
    if (badge) badge.textContent = speed >= 0.995 ? "" : `${Math.round(speed * 100)}%`;
    document.getElementById("btn-inv")?.setAttribute("title", `Inventory (I): ${kg(me.weightG)} of ${kg(me.carryG ?? 0)}${speed >= 0.995 ? "" : `, walking at ${Math.round(speed * 100)}%`}`);
  }

  // ---- Kian
  let kian: Kian | null = null, kianReady = false, kianFailed = false, styling = false, raf = 0, last = 0, q = 0;
  const current = (): KianLook => myLook() ?? cleanLook({});
  async function startKian(): Promise<void> {
    if (kian || kianFailed) return;
    try {
      kian = new Kian();
      kian.canvas.className = "kian-canvas";
      kian.canvas.setAttribute("role", "img");
      kian.canvas.setAttribute("aria-label", "Your character");
      const [look] = await Promise.all([deps.get ? loadMyLook(deps.get) : Promise.resolve(current()), kian.ready()]);
      kian.set(look, "idle");
      kian.render(0);
      kianReady = true;
      if (view && !root.hidden) drawDoll(view.me);
    } catch {
      kianFailed = true;   // keep the drawn figure
      kian?.destroy(); kian = null;
    }
  }
  function animate(): void {
    if (raf) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const tick = (t: number): void => {
      raf = 0;
      if (!kian || !kian.canvas.isConnected || root.hidden) return;
      if (!reduce && !dragging()) { q = (q + Math.min(t - (last || t), 75) / 1000 / CLIP_SECONDS.idle) % 1; kian.render(q); }
      last = t;
      raf = requestAnimationFrame(tick);
    };
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  function setLook(l: KianLook): void {
    if (sameLook(l, current())) return;
    setMyLook(l, deps.post, (e) => deps.toast("Your look was not saved: " + deps.message(e), "bad"));
    kian?.set(current(), "idle");
    kian?.render(q);
    if (styling) syncStyle();
  }
  function styleHtml(): string {
    const l = current();
    const sel = (k: string, opts: string[]): string => `<label><span>${esc(LOOK_LABEL[k] ?? k)}</span><select data-look="${k}">${
      opts.map((o, i) => `<option value="${i}"${l[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    return `<div class="inv-style" id="inv-style-panel">
        <div class="picks">${Object.entries(LOOK_PARTS).map(([k, o]) => sel(k, o)).join("")}</div>${looksHtml()}</div>`;
  }
  // The pack's 100 looks in 15 collections (art/outfit8/outfits.json): a look is only previewed on you (you see it here
  // and in the casino, this session); what you wear, and what others see, still comes from your inventory.
  let lookCat = "";
  function looksHtml(): string {
    const all = knownPresets();
    if (!all) { void outfitPresets().then((l) => { if (l.length && styling && view && !root.hidden) render(); }); return ""; }
    if (!all.length) return "";
    const cats = [...new Set(all.map((l) => l.category))], on = previewId();
    if (!cats.includes(lookCat)) lookCat = all.find((l) => l.id === on)?.category ?? cats[0]!;
    const body = (current() as unknown as { body?: number }).body ?? 0;
    return `<div class="inv-looks"><h5>Looks <small>${all.length} in ${cats.length} collections · a preview only you see</small></h5>
        <select data-looks-cat aria-label="Collection">${cats.map((c) => `<option${c === lookCat ? " selected" : ""}>${esc(c)}</option>`).join("")}</select>
        <div class="inv-looks-grid">${all.filter((l) => l.category === lookCat).map((l) => `<button type="button" class="ghost small${l.id === on ? " on" : ""}" data-outfit="${esc(l.id)}" aria-pressed="${l.id === on}" title="Preview ${esc(l.name)}">
          <span class="pcs">${l.items.slice(0, 3).map((id) => pieceArt(id, body)).join("")}</span><b>${esc(l.name)}</b></button>`).join("")}</div>
        ${on ? `<button type="button" class="ghost small" data-outfit="">Back to what you wear</button>` : ""}</div>`;
  }
  function syncStyle(): void {
    const l = current();
    root.querySelectorAll<HTMLSelectElement>("select[data-look]").forEach((s) => { s.value = String(l[s.dataset.look!] ?? 0); });
  }

  // ---- the ground (the server's "On the ground" container where you stand): its own panel, like a loot screen's
  // vicinity list. Drag a thing onto it to drop it, drag or Shift-click one off it to pick it up. With a container or
  // shop open on a narrow screen (and on a phone) it folds to a small "Ground (n)" tab; a tap opens it.
  let ground: Inventory | null = null, groundWant: boolean | null = null;
  // (in the game menu, whose side list takes room, an empty ground folds under 1600 px too: the bigger cells get it)
  const groundMin = (): boolean => (groundWant !== null ? !groundWant : phone.matches || window.innerWidth < 1360 || (!!view?.other && window.innerWidth < 1600)
    || (!!root.closest("#gm") && window.innerWidth < 1600 && !ground?.items.length));
  async function loadGround(): Promise<void> {
    try {
      const r = await deps.post<{ containers: Array<{ id: number; label: string; kind?: string }> }>("/api/inv/near", {});
      nearby = r.containers.filter((c) => c.kind !== "ground");
      const g = r.containers.find((c) => c.kind === "ground");
      ground = g ? ((await deps.post<InvView>("/api/inv/open", { inv: g.id })).other ?? null) : null;
      if (ground && ground.kind !== "ground") ground = null;
    } catch {
      // an older server: no ground panel contents
    }
  }
  function renderGround(): void {
    if (!view || root.hidden) { gp.hidden = true; return; }
    if (root.parentElement && gp.previousElementSibling !== root) root.after(gp);   // (in the game window too: beside it, not in it)
    const n = ground?.items.length ?? 0, min = groundMin();
    // (its cells are one thing each, numbered in a line: shown six to a row, so they fit the panel)
    gp.classList.toggle("min", min);
    gp.innerHTML = `<button type="button" class="gp-head" id="gp-toggle" aria-expanded="${!min}" title="${min ? "Show" : "Fold"} what is on the ground">
        <span>Ground</span><b>${n}</b><small>${min ? "show" : "near you"}</small></button>
      <div class="gp-body">${ground?.sections.length ? ground.sections.map((q) => gridHtml(ground!, { ...q, cols: Math.min(q.cols, 6), rows: Math.ceil(cellsOf(q) / Math.min(q.cols, 6)) })).join("") : `<div class="gp-empty">${"<i></i>".repeat(12)}</div>`}
        <p class="gp-hint">${n ? "Drag your things here to drop them · drag or Shift-click to pick up" : "Nothing on the ground here. Drag things here to drop them."}</p>
        ${n ? '<button type="button" class="ghost small" id="gp-takeall">Pick up all</button>' : ""}</div>`;
    gp.hidden = false;
  }

  function render(): void {
    if (!view) return;
    hud(view.me);
    renderBar();
    const me = view.me, other = view.other;
    const w = me.weightG, c = me.carryG ?? 1, speed = me.speed ?? 1;
    const pct = Math.min(100, Math.round((w / c) * 100));
    const who = deps.who?.(), worn = me.items.filter((i) => i.slot < 0).length;
    const pockets = me.sections.find((q) => !q.equip) ?? pocketsOf(me), bags = me.sections.filter((q) => q !== pockets);
    // the worn thing a section belongs to (its card shows its picture)
    const wornFor = (q: InvSection): Shown | undefined => {
      const at = EQUIP.filter(([, e]) => e === q.equip).map(([s]) => s), it = me.items.find((i) => at.includes(i.slot));
      return shownKind(it ? kinds.get(it.kind) : undefined, it);
    };
    const cells = bags.reduce((n, q) => n + cellsOf(q), 0);
    const tip = matchMedia("(pointer: coarse)").matches ? "Hold, then drag to move · hold still for more (turn, split, drop)" : "Drag to move · <kbd>Shift</kbd>-click to send it across · hover and press <kbd>1</kbd>-<kbd>9</kbd> for the hotbar, <kbd>Q</kbd> to drop · <kbd>R</kbd> while dragging turns it · right-click for more";
    const name = who ? `<b>${esc(who.name)}</b><small>Level ${who.level} · ${worn}/7 worn</small>` : "";
    // (owner: the loot-style layout of four mockups, "character preview smaller", "i want the pocket to be right side
    // too"): on the left only you, a small figure between what you wear; on the right the pockets and then each
    // container you wear, each its own titled card. Style makes the figure big, with the look choices under it.
    let html = `<div class="inv-head"><h2>Inventory</h2>
        <div class="inv-weight" title="What you carry and the most you can"><div class="bar"><i style="width:${pct}%" class="${pct > 50 ? "slow" : ""}"></i></div>
          <span>${kg(w)} / ${kg(c)} · ${speed >= 0.995 ? "full speed" : `walking at ${Math.round(speed * 100)}%`}</span></div>
        <button type="button" class="ghost small${half ? " on" : ""}" id="inv-half" aria-pressed="${half}" title="Move half a stack">Half</button>
        <button type="button" class="ghost icon small" id="inv-close" aria-label="Close" title="Close">×</button></div>
      <div class="inv-body${other ? " two" : ""}${styling ? " styling" : ""}">
        <section class="inv-me"><h4 class="inv-colhead">You <small>${worn}/7 worn</small></h4>
          <div class="doll-wrap">
            <div class="eqs">${EQUIP.slice(0, 3).map(([s, , l]) => cell(me, s, l)).join("")}</div>
            <figure class="doll${styling ? " styling" : ""}">
              <button type="button" class="ghost small${styling ? " on" : ""}" id="inv-style" aria-pressed="${styling}" title="Change how your character looks">${styling ? "Done" : "Style"}</button>
              <div id="inv-doll"></div><figcaption id="inv-doll-name">${name}</figcaption></figure>
            <div class="eqs">${EQUIP.slice(3).map(([s, , l]) => cell(me, s, l)).join("")}</div></div>
          ${styling ? `<h4 class="inv-colhead look">Your look <small>saved as you change it</small></h4>${styleHtml()}` : ""}</section>
        <section class="inv-bag"><h4 class="inv-colhead">What you carry <small>pockets${bags.length ? ` + ${bags.length} container${bags.length > 1 ? "s" : ""}` : ""} · ${cells + cellsOf(pockets)} slots</small></h4>
          <div class="inv-secs"><div class="inv-sec card pockets"><h5><span>${esc(pockets.label)}</span><em>top row is your hotbar</em><small>${pockets.cols}×${pockets.rows}</small></h5>${gridHtml(me, pockets, false, true)}</div>${bags.map((q) => {
            const k = wornFor(q);
            return `<div class="inv-sec card"><h5>${k ? icon(k.icon) : ""}<span>${esc(q.label)}</span><small>${q.cols}×${q.rows}</small></h5>${gridHtml(me, q)}</div>`;
          }).join("")}</div>
          ${bags.length ? "" : '<p class="inv-none">Wear a hoodie, jeans or a backpack for more room: each adds a container here.</p>'}</section>`;
    const foot = `<div class="inv-foot"><p class="inv-tip">${tip}</p><p class="inv-line" id="inv-line">${esc(view.line ?? "")}</p></div>`;
    if (other) {
      const st = other.store;
      const lvl = st ? Math.round((st.priceLevel - 1) * 100) : 0;
      html += `<section class="inv-other"><h3>${esc(other.label)}${other.kind === "shop" ? ' <small>drag to buy</small>' : ""}</h3>
          ${st ? `<p class="inv-store"><span class="tag ${esc(st.tier)}">${esc(st.tierLabel)}</span>
            <span class="${lvl < 0 ? "good" : lvl > 0 ? "bad" : ""}">${lvl === 0 ? "usual prices" : `prices ${lvl > 0 ? "+" : ""}${lvl}%`}</span>
            · buys back at ${Math.round(st.buyback * 100)}%${st.deal ? ` · <b class="deal">Deal: ${esc(st.deal.label)} −${Math.round(st.deal.off * 100)}%</b>` : ""}</p>` : ""}
          ${other.sections.map((q) => gridHtml(other, q)).join("")}
          ${other.kind !== "shop" ? '<button type="button" class="gold small" id="inv-takeall">Take all</button>' : ""}</section>`;
    }
    html += foot;
    if (!other && nearby.length) {
      html += `<section class="inv-near"><h3>Nearby</h3>${nearby.map((c) => `<button type="button" class="ghost small" data-open="${c.id}">${esc(c.label)}</button>`).join("")}</section>`;
    }
    html += `</div>`;
    root.innerHTML = html;
    drawDoll(me);
    renderGround();
  }

  // The player's character, Kian (kian.ts): one canvas kept across redraws (moved into each new panel, so there is
  // one WebGL context however often the panel is drawn), playing the idle loop while the inventory is open. Until the
  // art has loaded (or if it cannot), the drawn figure dressed in what they wear stands in.
  function drawDoll(me: Inventory): void {
    const box = document.getElementById("inv-doll");
    const who = deps.who?.();
    if (!box || !who) return;
    // wearing found clothes (091): the preview is drawn with the wardrobe in them (owner: "if user changes clothes,
    // have it change in character preview"), in your own body and skin; else Kian as before
    // a look previewed from the Style panel (only you see it; nothing is worn or granted)
    if (previewId()) {
      const lk = current() as unknown as { body?: number; skin?: number };
      const look = previewLookOf(lk.body ?? 0, lk.skin ?? 0);
      if (look) { drawWardrobeDoll(box, look); return; }
      void Promise.all([loadWardrobe(), outfitPresets()]).then(() => { if (view && !root.hidden && previewLookOf(lk.body ?? 0, lk.skin ?? 0)) drawDoll(view.me); });
    }
    const pieces = me.items.filter((i) => i.slot <= -1 && i.slot >= -4 && i.look).map((i) => i.look!);
    if (pieces.length) {
      if (!wardrobe()) void loadWardrobe().then((w) => { if (w && view && !root.hidden) drawDoll(view.me); });
      const lk = current() as unknown as { body?: number; skin?: number };
      const look = wardrobeOutfit(pieces, lk.body ?? 0, lk.skin ?? 0);
      if (look) {
        drawWardrobeDoll(box, look);
        return;
      }
    }
    // not wearing found clothes: drawn with the very sprites the game draws you with (interior.ts spritesFor, the 3D
    // character sheets) in your look, idle and facing you (owner: "character preview doesnt reflect what the character
    // looks like": it used the older layered figure). Your look is loaded once if it is not known yet.
    if (!lookAsked && deps.get && !myLook()) { lookAsked = true; void loadMyLook(deps.get).then(() => { if (view && !root.hidden) drawDoll(view.me); }).catch(() => undefined); }
    drawSpriteDoll(box, current());
  }
  let lookAsked = false;
  // The game's own character in the preview: one canvas, the idle loop, redrawn while it is on the page.
  let spCanvas: HTMLCanvasElement | null = null, spRaf = 0, spKey = "", spSpr: Sprites | null = null;
  function drawSpriteDoll(box: HTMLElement, look: KianLook): void {
    if (!spCanvas) { spCanvas = document.createElement("canvas"); spCanvas.className = "kian-canvas wd-doll"; spCanvas.setAttribute("role", "img"); spCanvas.setAttribute("aria-label", "Your character"); }
    if (spCanvas.parentElement !== box) box.replaceChildren(spCanvas);
    box.classList.add("kian");
    const key = JSON.stringify(look);
    if (key !== spKey) { spKey = key; void spritesFor(look).then((sp) => { if (spKey === key) spSpr = sp; }).catch(() => undefined); }
    const tick = (t: number): void => {
      spRaf = 0;
      if (!spCanvas || !spCanvas.isConnected || root.hidden) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1), r = spCanvas.getBoundingClientRect();
      const cw = Math.max(60, Math.round(r.width || 125)), ch = Math.max(120, Math.round(r.height || 250));
      if (spCanvas.width !== cw * dpr || spCanvas.height !== ch * dpr) { spCanvas.width = cw * dpr; spCanvas.height = ch * dpr; }
      const ctx = spCanvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.ellipse(cw / 2, ch * 0.93, cw * 0.17, ch * 0.025, 0, 0, Math.PI * 2); ctx.fill();
      if (spSpr) {
        const h = ch * 0.86, { img, w } = pose(spSpr, false, 0, 0, 0, dragging() ? 0 : t / 1000, h);
        ctx.drawImage(img, cw / 2 - w / 2, ch * 0.93 - h, w, h);
      }
      spRaf = requestAnimationFrame(tick);
    };
    if (!spRaf) spRaf = requestAnimationFrame(tick);
  }

  // The wardrobe preview: one canvas, idle and facing you, redrawn while it is on the page.
  let wdCanvas: HTMLCanvasElement | null = null, wdRaf = 0, wdLook: Parameters<typeof drawPerson>[1] | null = null;
  function drawWardrobeDoll(box: HTMLElement, look: Parameters<typeof drawPerson>[1]): void {
    if (!wdCanvas) { wdCanvas = document.createElement("canvas"); wdCanvas.className = "kian-canvas wd-doll"; wdCanvas.setAttribute("role", "img"); wdCanvas.setAttribute("aria-label", "Your character"); }
    if (wdCanvas.parentElement !== box) box.replaceChildren(wdCanvas);
    box.classList.add("kian");
    wdLook = look;
    const tick = (t: number): void => {
      wdRaf = 0;
      if (!wdCanvas || !wdCanvas.isConnected || root.hidden || !wdLook) return;
      // (the size is the stylesheet's, like the other preview: small, so the whole bag fits; owner: "make the character preview smaller")
      const dpr = Math.min(2, window.devicePixelRatio || 1), r = wdCanvas.getBoundingClientRect();
      const cw = Math.max(60, Math.round(r.width || 125)), ch = Math.max(120, Math.round(r.height || 250));
      if (wdCanvas.width !== cw * dpr || wdCanvas.height !== ch * dpr) { wdCanvas.width = cw * dpr; wdCanvas.height = ch * dpr; }
      const ctx = wdCanvas.getContext("2d")!;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
      ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.beginPath(); ctx.ellipse(cw / 2, ch * 0.93, cw * 0.17, ch * 0.025, 0, 0, Math.PI * 2); ctx.fill();
      drawPerson(ctx, wdLook, "idle", 0, (t / 2600) % 1, cw / 2, ch * 0.93, ch * 0.8);
      wdRaf = requestAnimationFrame(tick);
    };
    if (!wdRaf) wdRaf = requestAnimationFrame(tick);
  }

  // Mend a worn thing (085): the price first, then pay and it is as good as new.
  async function mend(slot: number, label: string): Promise<void> {
    try {
      const q = await deps.post<{ cost: number; cond: number }>("/api/empire/repair", { slot, quote: true });
      if (!(await ask(`Mend your ${label.toLowerCase()}?`, `It is at ${q.cond}%. Mending it costs $${q.cost.toLocaleString("en-US")}.`, `Mend for $${q.cost.toLocaleString("en-US")}`))) return;
      const r = await deps.post<{ line: string }>("/api/empire/repair", { slot });
      deps.toast(r.line, "good");
      await send("/api/inv/me", {});
    } catch (err) {
      deps.toast(deps.message(err), "bad");
    }
  }
  // (rethrow: a scene's own request, which hears the refusal itself; the answer is returned)
  async function send(path: string, body: unknown, rethrow = false): Promise<InvView | null> {
    const no = deps.locked?.(path);
    if (no) { if (rethrow) throw new Error(no); deps.toast(no, "bad"); return null; }
    if (path === "/api/inv/use" && deps.onUse && view) {
      const it = view.me.items.find((i) => i.slot === (body as { slot: number }).slot), k = it ? kinds.get(it.kind) : undefined;
      if (it && k && (await deps.onUse(it, k))) return null;
    }
    try {
      const r = await deps.post<InvView>(path, body);
      // the ground has its own panel: an answer about it (a drop, a pick-up) updates that, not the open side
      if (r.other?.kind === "ground" && view?.other?.id !== r.other.id) { ground = r.other; r.other = null; }
      // keep the container open across moves into the player's own slots
      if (!r.other && view?.other) {
        r.other = view.other.id === r.me.id ? null : (await deps.post<InvView>("/api/inv/open", { inv: view.other.id }).catch(() => ({ other: null } as unknown as InvView))).other;
      }
      view = r;
      deps.onView?.(r);
      deps.onCash(r.cash, r.dirtyCash);
      render();
      if (r.line && !rethrow) deps.toast(r.line, "good");
      return r;
    } catch (err) {
      if (path === "/api/inv/move") await resync();   // (it was shown moved already)
      if (rethrow) throw err;
      const line = document.getElementById("inv-line");
      if (line) line.textContent = deps.message(err);
      return null;
    }
  }

  const invOf = (key: string): Inventory | null => (key === "me" ? view?.me ?? null : view?.other && String(view.other.id) === key ? view.other
    : ground && String(ground.id) === key ? ground : null);
  const keyOf = (inv: Inventory): string => (inv.kind === "player" ? "me" : String(inv.id));

  function move(fromInv: string, fromSlot: number, toInv: string, toSlot: number, all = false, rot?: boolean, n?: number): void {
    const src = invOf(fromInv)?.items.find((i) => i.slot === fromSlot);
    if (!src) return;
    // off a store's shelf one at a time (each is paid for); otherwise the whole stack, or half of it
    const qty = n ?? (invOf(fromInv)?.kind === "shop" ? 1 : !all && half && src.qty > 1 ? Math.ceil(src.qty / 2) : src.qty);
    optimistic(fromInv, fromSlot, toInv, toSlot, qty, rot);
    void send("/api/inv/move", { from: { inv: fromInv === "me" ? "me" : Number(fromInv), slot: fromSlot },
      to: { inv: toInv === "me" ? "me" : Number(toInv), slot: toSlot }, qty, ...(rot === undefined || rot === src.rot ? {} : { rot }) });
  }

  // The move shown at once, before the server answers (its answer then replaces the view; a refusal puts it back):
  // between your own cells, to a worn place and to and from a container, never off a store's shelf (that is a buy)
  function optimistic(fromInv: string, fromSlot: number, toInv: string, toSlot: number, qty: number, rot?: boolean): void {
    if (!view) return;
    const from = invOf(fromInv), to = invOf(toInv);
    if (!from || !to || from.kind === "shop" || to.kind === "shop") return;
    const src = from.items.find((i) => i.slot === fromSlot);
    if (!src || qty <= 0) return;
    const there = to.items.find((i) => i.slot === toSlot && !(to === from && i.slot === fromSlot));
    if (there && (there.kind !== src.kind)) return;   // (a swap or a refusal: let the server say)
    const moved = { ...src, slot: toSlot, qty, ...(rot === undefined ? {} : { rot }) };
    if (rot !== undefined && rot !== src.rot) { moved.w = src.h; moved.h = src.w; }
    if (qty >= src.qty) from.items = from.items.filter((i) => i !== src); else src.qty -= qty;
    if (there) there.qty += qty; else to.items = [...to.items, moved];
    render();
  }
  // a refused move: back to what the server has
  async function resync(): Promise<void> {
    try { view = await deps.post<InvView>(view?.other ? "/api/inv/open" : "/api/inv/me", view?.other ? { inv: view.other.id } : {}); render(); } catch { /* the next answer fixes it */ }
  }

  // Double-click or Shift-click: across to the other side (or on/off when it can be worn)
  function quick(fromInv: string, fromSlot: number): void {
    if (!view) return;
    const src = invOf(fromInv)?.items.find((i) => i.slot === fromSlot);
    if (!src) return;
    const k = kinds.get(src.kind);
    let target: Inventory | null = null, slot: number | null = null;
    if (fromInv === "me" && fromSlot >= 0 && k?.equip) {
      target = view.me;
      slot = EQUIP.find(([, e]) => e === k.equip)![0];
      if (k.equip === "hands" && view.me.items.some((i) => i.slot === -6) && !view.me.items.some((i) => i.slot === -7)) slot = -7;   // (the primary is taken: the secondary)
    } else {
      target = fromInv === "me" ? (fromSlot < 0 ? view.me : view.other) : view.me;
      if (!target) return;
      const free = (inv: Inventory): number | null => {
        const same = inv.items.find((i) => i.slot >= 0 && i.kind === src.kind && i.qty < (k?.stackMax ?? 1) && !(inv === invOf(fromInv) && i.slot === fromSlot));
        if (same) return same.slot;
        const ign = inv === invOf(fromInv) ? fromSlot : null;
        return firstFit(inv, src.w, src.h, ign) ?? (src.w !== src.h && inv.kind === "player" ? firstFit(inv, src.h, src.w, ign) : null);
      };
      slot = free(target);
      // no room in the grid for it, but it can be worn and that place is free: put it on (a backpack off the shelf)
      const wear = k?.equip ? EQUIP.find(([, e]) => e === k.equip)?.[0] : undefined;
      if (slot === null && target === view.me && wear !== undefined && !view.me.items.some((i) => i.slot === wear)) slot = wear;
    }
    if (target === null || slot === null) {
      const line = document.getElementById("inv-line");
      if (line) line.textContent = "No room for it.";
      return;
    }
    // off a store's shelf: one at a time
    if (invOf(fromInv)?.kind === "shop") {
      void send("/api/inv/move", { from: { inv: Number(fromInv), slot: fromSlot }, to: { inv: "me", slot }, qty: 1 });
      return;
    }
    move(fromInv, fromSlot, keyOf(target), slot, true);
  }

  // ---- dragging (pointer events: mouse, pen and touch alike)
  const dragging = (): boolean => !!drag?.armed;
  interface Target { inv: string; slot: number; ok: boolean }
  let drag: { inv: string; slot: number; el: HTMLElement; ghost: HTMLElement | null; x: number; y: number; id: number; timer: number; armed: boolean;
    w: number; h: number; rot: boolean; gx: number; gy: number; target: Target | null; sx: number; sy: number; touch: boolean } | null = null;
  let lastTap = { at: 0, key: "" };
  let barTap: number | null = null;   // a press on a hotbar slot that has not become a drag (a tap: pick or use)
  const down = (host: HTMLElement) => (e: PointerEvent): void => {
    if (e.button > 0) return;
    const hbHit = host === bar ? (e.target as HTMLElement).closest<HTMLElement>(".slot, .thing") : null;
    if (hbHit) {
      e.preventDefault();
      // a thing lying over several cells: the cell under the finger
      const w = hbHit.classList.contains("thing") ? Number(hbHit.dataset.w) || 1 : 1, r = hbHit.getBoundingClientRect();
      barTap = Number(hbHit.dataset.slot) + Math.max(0, Math.min(w - 1, Math.floor((e.clientX - r.left) / (r.width / w))));
    }
    const thing = (e.target as HTMLElement).closest<HTMLElement>(".thing");
    if (!thing?.dataset.inv) return;
    e.preventDefault();
    menuClose();
    // a page that takes taps on your things (a fight: use it as the turn's item)
    if (host === root && deps.onPick && view && thing.dataset.inv === "me") {
      const it = view.me.items.find((i) => i.slot === Number(thing.dataset.slot)), k = it ? kinds.get(it.kind) : undefined;
      if (it && k && deps.onPick(it, k)) return;
    }
    const key = `${thing.dataset.inv}/${thing.dataset.slot}`;
    const now = performance.now();
    // Shift-click (as in Minecraft): straight across, onto you, or into the other side, without dragging
    if (e.shiftKey && host !== bar) { quick(thing.dataset.inv!, Number(thing.dataset.slot)); return; }
    if (host !== bar && now - lastTap.at < 350 && lastTap.key === key) {
      lastTap = { at: 0, key: "" };
      quick(thing.dataset.inv!, Number(thing.dataset.slot));
      return;
    }
    lastTap = { at: now, key };
    // where in the thing it was picked up (in cells), so it lands where it is shown
    const w = Number(thing.dataset.w) || 1, h = Number(thing.dataset.h) || 1, r = thing.getBoundingClientRect();
    const shownW = thing.closest(".grid.g[data-inv='me']") ? w : 1, shownH = thing.closest(".grid.g[data-inv='me']") ? h : 1;
    const gx = Math.max(0, Math.min(shownW - 1, Math.floor((e.clientX - r.left) / (r.width / shownW))));
    const gy = Math.max(0, Math.min(shownH - 1, Math.floor((e.clientY - r.top) / (r.height / shownH))));
    drag = { inv: thing.dataset.inv!, slot: Number(thing.dataset.slot), el: thing, ghost: null, x: e.clientX, y: e.clientY, id: e.pointerId, timer: 0,
      armed: e.pointerType === "mouse", w, h, rot: thing.dataset.rot === "1", gx, gy, target: null, sx: e.clientX, sy: e.clientY, touch: e.pointerType !== "mouse" };
    // touch: hold a moment before it lifts (so a quick swipe is not a drag); held still longer, the menu opens
    if (!drag.armed) drag.timer = window.setTimeout(() => { if (drag) { drag.armed = true; barTap = null; lift(drag.x, drag.y); } }, 130);
    host.setPointerCapture(e.pointerId);
  };
  root.addEventListener("pointerdown", down(root));
  bar.addEventListener("pointerdown", down(bar));
  gp.addEventListener("pointerdown", down(gp));
  // the ghost's cell and the gap between cells: the grid's own (the cells grow with the screen, style.css --cellmax),
  // measured when it lifts from the grid it leaves (or the pockets, for a worn thing or the hotbar)
  let CELL = 64, GAP = 4;
  const PITCH = (): number => CELL + GAP;
  function sizeGhost(): void {
    if (!drag?.ghost) return;
    drag.ghost.style.width = `${drag.w * CELL + (drag.w - 1) * GAP}px`;
    drag.ghost.style.height = `${drag.h * CELL + (drag.h - 1) * GAP}px`;
    drag.ghost.style.setProperty("--cell", `${CELL}px`);
    drag.ghost.classList.toggle("rot", drag.rot && drag.w !== drag.h);
  }
  function lift(x: number, y: number): void {
    if (!drag || drag.ghost) return;
    const g = drag.el.cloneNode(true) as HTMLElement;
    g.className = "ghost-thing" + (drag.el.classList.contains("money") ? " money" : "");
    g.removeAttribute("style");
    const grid = drag.el.closest<HTMLElement>(".grid.g:not(#hotbar *)") ?? root.querySelector<HTMLElement>(".grid.g[data-inv='me']");
    const cell = grid?.querySelector<HTMLElement>(":scope > .slot");
    if (grid && cell) {
      CELL = cell.getBoundingClientRect().width || CELL;
      GAP = parseFloat(getComputedStyle(grid).columnGap) || 0;
    }
    document.body.appendChild(g);
    drag.ghost = g;
    drag.el.classList.add("lifted");
    sizeGhost();
    place(x, y);
  }
  // Where it would land: in a player's grid, the cells it would cover (green if it fits, red if not); onto a thing of
  // the same kind, that stack; otherwise the cell (a worn slot, a container's cell) or the Ground panel.
  interface Foot { grid: HTMLElement; c: number; r: number; w: number; h: number }
  function aim(x: number, y: number): { target: Target | null; foot: Foot | null; over: HTMLElement | null } {
    const none = { target: null, foot: null, over: null };
    if (!drag || !view) return none;
    const el = document.elementFromPoint(x, y) as HTMLElement | null;
    const hit = el?.closest<HTMLElement>(".slot, .thing, .inv-drop");
    if (!hit) return none;
    if (hit.classList.contains("inv-drop")) return { target: null, foot: null, over: hit };
    const toKey = hit.dataset.inv!, to = invOf(toKey), from = invOf(drag.inv);
    if (!to || !from) return none;
    const src = from.items.find((i) => i.slot === drag!.slot);
    // onto a thing: a stack of the same kind takes it
    if (hit.classList.contains("thing")) {
      const t = to.items.find((i) => i.slot === Number(hit.dataset.slot));
      if (t && src && t.kind === src.kind && !(toKey === drag.inv && t.slot === drag.slot) && t.qty < (kinds.get(t.kind)?.stackMax ?? 1)) {
        return { target: { inv: toKey, slot: t.slot, ok: true }, foot: null, over: hit };
      }
    }
    const slot = Number(hit.dataset.slot);
    if (slot < 0 || !hit.closest(".grid.g")) return { target: { inv: toKey, slot, ok: true }, foot: null, over: hit };   // worn
    const grid = hit.closest<HTMLElement>(".grid.g")!;
    if (to.kind !== "player") {
      const at = hit.classList.contains("thing") ? Number(hit.dataset.slot) : slot;
      return { target: { inv: toKey, slot: at, ok: true }, foot: null, over: hit };
    }
    // the cell under the pointer, less where in the thing it was picked up
    const off = Number(grid.dataset.off), cols = Number(grid.dataset.cols), rows = Number(grid.dataset.rows);
    const gr = grid.getBoundingClientRect(), pitchX = gr.width / cols, pitchY = gr.height / rows;
    const c0 = Math.floor((x - gr.left) / pitchX) - drag.gx, r0 = Math.floor((y - gr.top) / pitchY) - drag.gy;
    const c = Math.max(0, Math.min(cols - 1, c0)), r = Math.max(0, Math.min(rows - 1, r0));
    const top = off + r * cols + c;
    const whole = !src || from.kind === "shop" ? false : !(half && src.qty > 1);
    const ok = c0 >= 0 && r0 >= 0 && fitsAt(to, top, drag.w, drag.h, whole && toKey === drag.inv ? drag.slot : null);
    return { target: { inv: toKey, slot: top, ok }, foot: { grid, c, r, w: Math.min(drag.w, cols - c), h: Math.min(drag.h, rows - r) }, over: null };
  }
  // The ghost follows the pointer by transform, once a frame; where it would land is worked out again only when the
  // pointer is over a different cell (the old way rebuilt the footprint on every mouse event, which stuttered)
  let dragRaf = 0, lastAim = "", footEl: HTMLElement | null = null, overEl: HTMLElement | null = null;
  function place(x: number, y: number, force = false): void {
    if (!drag?.ghost) return;
    drag.ghost.style.transform = `translate3d(${x - drag.gx * PITCH() - CELL / 2}px, ${y - drag.gy * PITCH() - CELL / 2}px, 0) scale(1.06)`;
    drag.ghost.hidden = true;
    const under = document.elementFromPoint(x, y) as HTMLElement | null;
    drag.ghost.hidden = false;
    const cellKey = `${Math.floor(x / (CELL / 2))},${Math.floor(y / (CELL / 2))},${drag.w}x${drag.h},${under?.closest(".slot, .thing, .inv-drop")?.getAttribute("data-slot") ?? "-"}`;
    if (!force && cellKey === lastAim) return;
    lastAim = cellKey;
    const a = aim(x, y);
    drag.target = a.target;
    if (overEl !== a.over) { overEl?.classList.remove("over"); overEl = a.over; overEl?.classList.add("over"); }
    if (a.foot) {
      // the cells it would cover, over what is there: green if it fits, red if not
      if (!footEl) footEl = document.createElement("div");
      footEl.className = `foot ${a.target?.ok ? "fit" : "nofit"}`;
      footEl.style.gridColumn = `${a.foot.c + 1} / span ${a.foot.w}`;
      footEl.style.gridRow = `${a.foot.r + 1} / span ${a.foot.h}`;
      if (footEl.parentElement !== a.foot.grid) a.foot.grid.appendChild(footEl);
    } else footEl?.remove();
  }
  const moveTo = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.armed) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) {   // a swipe, not a hold
        barTap = null;
        end();
      }
      return;
    }
    if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) {
      barTap = null;
      lift(e.clientX, e.clientY);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    if (!dragRaf) dragRaf = requestAnimationFrame(() => { dragRaf = 0; if (drag) place(drag.x, drag.y); });
  };
  root.addEventListener("pointermove", moveTo);
  gp.addEventListener("pointermove", moveTo);
  bar.addEventListener("pointermove", moveTo);
  function end(): void {
    if (!drag) return;
    window.clearTimeout(drag.timer);
    if (dragRaf) { cancelAnimationFrame(dragRaf); dragRaf = 0; }
    drag.ghost?.remove();
    drag.el.classList.remove("lifted");
    overEl?.classList.remove("over"); overEl = null; footEl?.remove(); lastAim = "";
    document.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
    document.querySelectorAll(".foot").forEach((n) => n.remove());
    drag = null;
  }
  // R while dragging turns it (a thing wider than tall, or taller than wide)
  function turn(): void {
    if (!drag?.ghost || drag.w === drag.h) return;
    [drag.w, drag.h] = [drag.h, drag.w];
    [drag.gx, drag.gy] = [Math.min(drag.gy, drag.w - 1), Math.min(drag.gx, drag.h - 1)];
    drag.rot = !drag.rot;
    sizeGhost();
    place(drag.x, drag.y, true);
  }

  // ---- the right-click menu: split a stack, turn, use or wear, drop
  let menu: HTMLElement | null = null;
  function menuClose(): void {
    menu?.remove();
    menu = null;
  }
  function openMenu(thing: HTMLElement, x: number, y: number): void {
    menuClose();
    if (!view) return;
    const key = thing.dataset.inv!, inv = invOf(key), slot = Number(thing.dataset.slot);
    const it = inv?.items.find((i) => i.slot === slot), k = shownKind(it ? kinds.get(it.kind) : undefined, it);
    if (!inv || !it || !k) return;
    const shop = inv.kind === "shop", mine = key === "me";
    const rows: string[] = [`<header>${esc(k.label)}${it.qty > 1 ? ` × ${isMoney(it.kind) ? `$${it.qty.toLocaleString("en-US")}` : it.qty}` : ""}<small>${it.w}×${it.h} · ${kg(k.weightG * it.qty)}</small></header>`];
    if (it.qty > 1 && !shop) {
      const d = Math.floor(it.qty / 2);
      rows.push(`<form class="inv-split" data-split><label>Split off <input type="number" name="n" min="1" max="${it.qty - 1}" value="${d}" aria-label="How many"></label>
        <input type="range" min="1" max="${it.qty - 1}" value="${d}" aria-label="How many"><button type="submit" class="gold small">Split</button></form>`);
    }
    if (mine && slot >= 0 && it.w !== it.h) rows.push(`<button type="button" data-m="turn">Turn</button>`);
    if (mine && slot >= 0 && k.use) rows.push(`<button type="button" data-m="use">${esc(k.use.charAt(0).toUpperCase() + k.use.slice(1))}</button>`);
    if (mine && k.equip) rows.push(`<button type="button" data-m="wear">${slot < 0 ? "Take off" : "Wear"}</button>`);
    // mending (085): worn and held things wear in fights; a broken one can only be replaced
    if (mine && k.equip && (it.cond ?? 100) < 100) rows.push((it.cond ?? 100) > 0 ? `<button type="button" data-m="repair">Mend (${it.cond}%)</button>` : `<p class="inv-broken">Broken: buy a new one</p>`);
    if (!mine || view.other) rows.push(`<button type="button" data-m="quick">${shop ? `Buy for $${it.price ?? "?"}` : mine ? "Move across" : "Take"}</button>`);
    if (mine) rows.push(`<button type="button" data-m="drop" class="bad">Drop</button>`);
    if (rows.length < 2) return;
    menu = document.createElement("div");
    menu.className = "inv-menu";
    menu.innerHTML = rows.join("");
    document.body.appendChild(menu);
    const r = menu.getBoundingClientRect();
    menu.style.left = `${Math.min(x, window.innerWidth - r.width - 8)}px`;
    menu.style.top = `${Math.min(y, window.innerHeight - r.height - 8)}px`;
    const range = menu.querySelector<HTMLInputElement>("input[type=range]"), num = menu.querySelector<HTMLInputElement>("input[name=n]");
    range?.addEventListener("input", () => { if (num) num.value = range.value; });
    num?.addEventListener("input", () => { if (range) range.value = num.value; });
    menu.querySelector("form")?.addEventListener("submit", (e) => {
      e.preventDefault();
      const n = Math.max(1, Math.min(it.qty - 1, Math.floor(Number(num?.value) || 1)));
      const at = firstFit(inv, it.w, it.h, null);
      menuClose();
      if (at === null) {
        const line = document.getElementById("inv-line");
        if (line) line.textContent = "No room to split it.";
        return;
      }
      move(key, slot, key, at, false, undefined, n);
    });
    menu.addEventListener("click", (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-m]");
      if (!b) return;
      const m = b.dataset.m;
      menuClose();
      if (m === "turn") move(key, slot, key, slot, true, !it.rot);
      else if (m === "use") void send("/api/inv/use", { slot });
      else if (m === "wear" || m === "quick") quick(key, slot);
      else if (m === "drop") void send("/api/inv/drop", { slot, qty: it.qty });
      else if (m === "repair") void mend(slot, k.label);
    });
  }
  const onMenu = (e: MouseEvent): void => {
    const thing = (e.target as HTMLElement).closest<HTMLElement>(".thing");
    if (!thing?.dataset.inv) return;
    e.preventDefault();
    end();
    openMenu(thing, e.clientX, e.clientY);
  };
  root.addEventListener("contextmenu", onMenu);
  gp.addEventListener("contextmenu", onMenu);
  bar.addEventListener("contextmenu", onMenu);
  document.addEventListener("pointerdown", (e) => { if (menu && !menu.contains(e.target as Node)) menuClose(); }, true);
  const up = (e: PointerEvent): void => {
    if (barTap !== null && !drag?.ghost) {
      const i = barTap;
      barTap = null;
      end();
      pick(i);
      return;
    }
    barTap = null;
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    const lifted = !!d.ghost;
    if (d.ghost) d.ghost.hidden = true;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".slot, .thing, .inv-drop");
    const a = lifted ? aim(e.clientX, e.clientY) : null;
    end();
    // a touch held and let go without moving: the menu (what right-click does with a mouse)
    if (lifted && d.touch && Math.hypot(e.clientX - d.sx, e.clientY - d.sy) < 8) {
      openMenu(d.el, e.clientX, e.clientY);
      return;
    }
    if (!lifted || !under) return;
    if (under.classList.contains("inv-drop")) {
      if (d.inv !== "me") return;
      const src = view?.me.items.find((i) => i.slot === d.slot);
      void send("/api/inv/drop", { slot: d.slot, qty: half && src && src.qty > 1 ? Math.ceil(src.qty / 2) : src?.qty });
      return;
    }
    const t = a?.target;
    if (!t) return;
    if (!t.ok) {
      const line = document.getElementById("inv-line");
      if (line) line.textContent = "It does not fit there.";
      return;
    }
    if (t.inv === d.inv && t.slot === d.slot) {
      if (d.rot !== (invOf(d.inv)?.items.find((i) => i.slot === d.slot)?.rot ?? false)) move(d.inv, d.slot, t.inv, t.slot, true, d.rot);   // turned where it is
      return;
    }
    move(d.inv, d.slot, t.inv, t.slot, false, d.rot);
  };
  root.addEventListener("pointerup", up);
  gp.addEventListener("pointerup", up);
  gp.addEventListener("pointercancel", end);
  bar.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", end);
  bar.addEventListener("pointercancel", () => {
    barTap = null;
    end();
  });
  // the wheel over the bar steps through it (over the map the wheel still zooms)
  bar.addEventListener("wheel", (e) => {
    if (!view) return;
    e.preventDefault();
    const n = barSize();
    if (n < 1) return;
    picked = (picked + (e.deltaY > 0 ? 1 : -1) + n) % n;
    try {
      localStorage.setItem("openwar.hotbar", String(picked));
    } catch {
      // not remembered
    }
    renderBar();
    showName();
  }, { passive: false });

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const th = t.closest<HTMLElement>(".thing[data-inv='me']");
    if (th && deps.onPick && view) {
      const it = view.me.items.find((i) => i.slot === Number(th.dataset.slot)), k = it ? kinds.get(it.kind) : undefined;
      if (it && k && deps.onPick(it, k)) return;
    }
    if (t.closest("#inv-close")) close();
    else if (t.closest("#inv-half")) {
      half = !half;
      render();
    } else if (t.closest("#inv-takeall") && view?.other) void send("/api/inv/take", { inv: view.other.id });
    else if (t.closest("[data-open]")) void open({ inv: Number(t.closest<HTMLElement>("[data-open]")!.dataset.open) });
    else if (t.closest("#inv-style")) {
      styling = !styling;
      render();
    } else if (t.closest("[data-outfit]")) {
      setPreview(t.closest<HTMLElement>("[data-outfit]")!.dataset.outfit ?? null);
      render();
    } else if (t.closest("[data-preset]")) {
      const name = t.closest<HTMLElement>("[data-preset]")!.dataset.preset!;
      setLook(name ? cleanLook(PRESETS[name]) : randomLook());
    }
  });
  root.addEventListener("change", (e) => {
    const c = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-looks-cat]");
    if (c) { lookCat = c.value; render(); return; }
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-look]");
    if (s) setLook({ ...current(), [s.dataset.look!]: Number(s.value) });
  });
  // what the pointer is over in the open inventory (for the keys below)
  let hovered: HTMLElement | null = null;
  root.addEventListener("pointerover", (e) => { hovered = (e.target as HTMLElement).closest<HTMLElement>(".thing[data-inv]"); });
  root.addEventListener("pointerleave", () => { hovered = null; });
  gp.addEventListener("pointerover", (e) => { hovered = (e.target as HTMLElement).closest<HTMLElement>(".thing[data-inv]"); });
  gp.addEventListener("pointerleave", () => { hovered = null; });
  // ---- the hover card: what a thing is, before you pick it up (mouse and pen; a finger gets the long-press menu)
  const tipEl = document.createElement("div");
  tipEl.className = "inv-tip-card"; tipEl.hidden = true; tipEl.setAttribute("role", "tooltip");
  document.body.appendChild(tipEl);
  let tipFor: HTMLElement | null = null, tipTimer = 0;
  const TIER_NAME: Record<string, string> = { common: "Common", uncommon: "Uncommon", rare: "Rare", epic: "Epic", cash: "Money" };
  const WORN: Record<string, string> = { head: "Head", hat: "Head", top: "Body", body: "Body", legs: "Legs", bottom: "Legs", feet: "Feet", shoes: "Feet", back: "Back", bag: "Back", hand: "Hand", hands: "Hands" };
  const kindLine = (k: Shown, it: InvItem): string => isMoney(it.kind) ? (it.kind === "dirty_cash" ? "Dirty · launder it before you spend it" : "Clean · spend it anywhere")
    : k.use === "eat" ? "Food" : k.use === "drink" ? "Drink" : k.health > 0 ? "Medical" : k.use ? `Usable · ${k.use}`
    : k.carryG > 0 ? "Bag" : k.equip ? `Wearable · ${WORN[k.equip] ?? k.equip}` : k.pockets > 0 ? "Bag" : "Item";
  function tipHtml(thing: HTMLElement): string | null {
    const key = thing.dataset.inv!, inv = invOf(key), slot = Number(thing.dataset.slot);
    const it = inv?.items.find((i) => i.slot === slot), k = shownKind(it ? kinds.get(it.kind) : undefined, it);
    if (!inv || !it || !k) return null;
    const tier = tierOf(k), money = isMoney(it.kind);
    const rows: Array<[string, string]> = [];
    if (money) rows.push(["Amount", `$${it.qty.toLocaleString("en-US")}`]);
    else {
      if (it.qty > 1) rows.push(["Stack", `${it.qty}${k.stackMax > 1 ? ` of ${k.stackMax}` : ""}`]);
      rows.push(["Weight", it.qty > 1 ? `${kg(k.weightG * it.qty)} (${kg(k.weightG)} each)` : kg(k.weightG)]);
      rows.push(["Size", `${it.w}×${it.h}`]);
    }
    const fx: string[] = [];
    if (k.hunger > 0) fx.push(`<span class="fx hunger">+${k.hunger} hunger</span>`);
    if (k.thirst > 0) fx.push(`<span class="fx thirst">+${k.thirst} thirst</span>`);
    if (k.health > 0) fx.push(`<span class="fx health">+${k.health} health</span>`);
    if (!fx.length && k.restore > 0) fx.push(`<span class="fx">+${k.restore} ${k.use === "drink" ? "thirst" : k.use === "eat" ? "hunger" : "energy"}</span>`);
    if (k.pockets > 0) fx.push(`<span class="fx">+${k.pockets} pocket slots</span>`);
    if (k.carryG > 0) fx.push(`<span class="fx">Carry +${kg(k.carryG)}</span>`);
    if (k.equip && it.cond != null && it.cond < 100) rows.push(["Condition", it.cond <= 0 ? `<span class="bad">Broken</span>` : `${it.cond}%`]);
    if (it.price != null) rows.push(["Price", `$${it.price.toLocaleString("en-US")}`]);
    else if (!money && k.price > 0) rows.push(["Value", `$${(k.price * it.qty).toLocaleString("en-US")}${it.qty > 1 ? ` ($${k.price} each)` : ""}`]);
    const mine = key === "me", shop = inv.kind === "shop";
    const hint = shop ? "Drag to you or right-click to buy" : mine && slot >= 0 && k.use ? `Right-click to ${k.use} · drag to move` : mine && k.equip && slot >= 0 ? "Drag onto your body to wear · right-click for more" : mine && slot < 0 ? "Worn · drag it off to take it off" : "Drag to move · right-click for more";
    return `<header data-tier="${tier}"><b>${esc(k.label)}</b><small><i>${TIER_NAME[tier] ?? tier}</i> · ${esc(kindLine(k, it))}</small></header>
      ${fx.length ? `<div class="fxs">${fx.join("")}</div>` : ""}
      <dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join("")}</dl>
      <p class="hint">${hint}</p>`;
  }
  function tipPlace(x: number, y: number): void {
    const r = tipEl.getBoundingClientRect(), pad = 14;
    let left = x + pad, top = y + pad;
    if (left + r.width > innerWidth - 6) left = x - r.width - pad;
    if (top + r.height > innerHeight - 6) top = y - r.height - pad;
    tipEl.style.left = `${Math.max(6, left)}px`; tipEl.style.top = `${Math.max(6, top)}px`;
  }
  function tipHide(): void { clearTimeout(tipTimer); tipFor = null; tipEl.hidden = true; }
  const tipZones = [root, gp, bar];
  for (const z of tipZones) {
    z.addEventListener("pointerover", (e) => {
      if (e.pointerType === "touch") return;
      const t = (e.target as HTMLElement).closest<HTMLElement>(".thing[data-inv]");
      if (t === tipFor) return;
      tipHide();
      if (!t || dragging() || menu) return;
      tipFor = t;
      const x = e.clientX, y = e.clientY;
      tipTimer = window.setTimeout(() => {
        if (tipFor !== t || !t.isConnected || dragging() || menu) return;
        const html = tipHtml(t);
        if (!html) return;
        tipEl.innerHTML = html; tipEl.hidden = false; tipPlace(x, y);
      }, 220);
    });
    z.addEventListener("pointermove", (e) => {
      if (!tipFor) return;
      if (dragging() || menu) { tipHide(); return; }
      if (!tipEl.hidden) tipPlace(e.clientX, e.clientY);
    });
    z.addEventListener("pointerout", (e) => {
      const to = (e.relatedTarget as HTMLElement | null)?.closest?.(".thing[data-inv]");
      if (tipFor && to !== tipFor) tipHide();
    });
    z.addEventListener("pointerdown", tipHide);
    z.addEventListener("contextmenu", tipHide);
  }
  window.addEventListener("wheel", tipHide, { passive: true });
  window.addEventListener("keydown", tipHide);
  gp.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("#gp-toggle")) { groundWant = groundMin(); renderGround(); }
    else if (t.closest("#gp-takeall") && ground) void send("/api/inv/take", { inv: ground.id });
  });
  window.addEventListener("resize", () => { if (!root.hidden && !drag) renderGround(); });
  // Quick grabs over a thing, as in Minecraft: 1-9 put it in that hotbar cell (the pockets' first row), Q drops one,
  // Ctrl+Q the whole stack
  function hoverKey(e: KeyboardEvent): boolean {
    if (root.hidden || !view || !hovered?.isConnected || drag?.ghost || e.metaKey || e.altKey) return false;
    const inv = hovered.dataset.inv!, slot = Number(hovered.dataset.slot), it = invOf(inv)?.items.find((i) => i.slot === slot);
    if (!it) return false;
    if (/^[1-9]$/.test(e.key) && !e.ctrlKey) {
      const i = Number(e.key) - 1, row = barOf(view.me);
      if (i >= row.cols) return false;
      const at = row.offset + i;
      if (inv === "me" && slot === at) return true;
      if (!fitsAt(view.me, at, it.w, it.h, inv === "me" ? slot : null)) {
        const same = view.me.items.find((x) => x.slot === at && x.kind === it.kind);
        if (!same) { const line = document.getElementById("inv-line"); if (line) line.textContent = `Hotbar ${i + 1} is taken.`; return true; }
      }
      if (invOf(inv)?.kind === "shop") void send("/api/inv/move", { from: { inv: Number(inv), slot }, to: { inv: "me", slot: at }, qty: 1 });
      else move(inv, slot, "me", at, true);
      return true;
    }
    if ((e.key === "q" || e.key === "Q") && inv === "me") {
      void send("/api/inv/drop", { slot, qty: e.ctrlKey ? it.qty : 1 });
      return true;
    }
    return false;
  }
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && menu) { menuClose(); return; }
    if (!(e.target as HTMLElement | null)?.closest?.("input, textarea, select") && hoverKey(e)) { e.preventDefault(); e.stopPropagation(); return; }
    if (e.key === "Escape" && !root.hidden) close();
    if ((e.key === "r" || e.key === "R") && drag?.ghost) {
      e.preventDefault();
      turn();
      return;
    }
    // 1-9 pick a hotbar slot (the picked one again: use it); not while typing or with a dialog up
    const t = e.target as HTMLElement | null;
    if (!view || bar.hidden || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
    if (t && (t.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]"))) return;
    const i = Number(e.key) - 1;
    if (i >= barSize()) return;
    e.preventDefault();
    pick(i);
  });
  phone.addEventListener("change", () => renderBar());

  function close(): void {
    tipHide();
    root.hidden = true;
    gp.hidden = true;
    end();
    menuClose();
  }

  async function open(target?: { inv?: number; venue?: number }): Promise<void> {
    await loadKinds();
    try {
      view = target ? await deps.post<InvView>("/api/inv/open", target) : await deps.post<InvView>("/api/inv/me", {});
      groundWant = null;
      if (view.other?.kind === "ground") { ground = view.other; view.other = null; }   // (the ground opens in its own panel)
      await loadGround();
    } catch (err) {
      deps.toast(deps.message(err), true);
      return;
    }
    deps.onView?.(view);
    deps.onCash(view.cash, view.dirtyCash);
    root.hidden = false;
    render();
  }
  // the map's badge and the hotbar, without opening anything
  async function peek(): Promise<void> {
    try {
      const r = await deps.post<InvView>("/api/inv/me", {});
      await loadKinds();
      if (root.hidden || !view) view = r;
      else view = { ...r, other: view.other };
      deps.onView?.(view);
      hud(r.me);
      renderBar();
    } catch {
      // an older server, or not signed in
    }
  }
  // energy runs down: look again now and then (cheap: one small request)
  window.setInterval(() => {
    if (view && root.hidden && !document.hidden) void peek();
  }, 60000);
  function hide(): void {
    view = null;
    bar.hidden = true; vitals.hidden = true;
    close();
  }
  return { open, close, peek, hide, shown: () => !root.hidden, selected, dropOne, pickUp, hands: setHands };
}
