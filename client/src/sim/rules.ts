// The rules of a zombie run and of fights, shared by the page (extract/game.ts) and the game server (gameserver/):
// weapons, the pistol, the truck's goods and barricades, waves and spawning, kill pay, what blocks a shot.
import { N, RAIL_Y, type Kind, type Item, type MapId, type Obj } from "./world.js";
import { WAVE_FROM } from "./zedTypes.js";

export interface Weapon { id: string; label: string; icon: string; price: number; damage: number; reach: number; arc: number }
export const WEAPONS: Weapon[] = [
  { id: "fists", label: "Fists", icon: "👊", price: 0, damage: 22, reach: 1.2, arc: 1.2 },
  { id: "knuckles", label: "Brass knuckles", icon: "🥊", price: 150, damage: 32, reach: 1.2, arc: 1.2 },
  { id: "bat", label: "Baseball bat", icon: "🏏", price: 400, damage: 42, reach: 1.55, arc: 1.6 },
  { id: "pipe", label: "Lead pipe", icon: "🔧", price: 650, damage: 55, reach: 1.5, arc: 1.4 },
  { id: "axe", label: "Fire axe", icon: "🪓", price: 1100, damage: 80, reach: 1.6, arc: 1.5 },
];
export interface Good { id: string; label: string; icon: string; price: number; about: string; kind: "item" | "build"; hp?: number; w?: number; d?: number }
export const GOODS: Good[] = [
  { id: "bandage", label: "Bandage", icon: "🩹", price: 60, about: "+30 health (key 1)", kind: "item" },
  { id: "medkit", label: "Medkit", icon: "🧰", price: 180, about: "Full health (key 2)", kind: "item" },
  { id: "drink", label: "Energy drink", icon: "🥤", price: 100, about: "Faster for 20 s (key 3)", kind: "item" },
  { id: "wood", label: "Wooden barricade", icon: "🪵", price: 90, about: "Blocks zombies until they break it", kind: "build", hp: 160, w: 2, d: 0.48 },
  { id: "metal", label: "Metal barricade", icon: "🧱", price: 260, about: "Much tougher", kind: "build", hp: 480, w: 2, d: 0.48 },
  { id: "spikes", label: "Spike strip", icon: "📍", price: 140, about: "Hurts zombies that cross it", kind: "build", hp: 1, w: 2, d: 0.48 },
];
export interface Build { id: number; kind: "wood" | "metal" | "spikes"; x: number; y: number; w: number; d: number; hp: number; max: number; solid: boolean; hitT: number }
export const WAVE_BREAK_S = 45;      // between waves: time to get to the supply truck and loot (owner: "give time inbetween rounds")
export const FIRST_BREAK_S = 15;     // before the first
// spawning (owner: "delay some zombies so all of them dont spawn at the same time so the player has a fighting chance"):
// in small groups with a pause between, and never more than so many up at once
export const SPAWN = { group: [2, 4] as [number, number], inGroupS: 0.9, pauseS: [5, 8] as [number, number], aliveBase: 3, alivePerWave: 1, aliveMax: 14 };
// The pistol (owner: "add the gun, cause its hard to kill zombies with no gun"): bought at the supply truck, fired the
// way you face (left click) at the first zombie in line within range (a little aim help), walls stop the shot; up
// close it strikes with the butt instead (no ammo); R reloads, G (the "swap" key, controls.ts) switches between it and your melee weapon.
// where a shot leaves the gun, measured on the pistol art (tools: the cyan light on the gun in pistolhold, walk, run and
// fire, all alike): for each facing row, sheet pixels right of and above the feet (the figure stands about 221 px tall),
// pushed a little further along the barrel. Facing the camera or away, the gun is in front of or behind the body.
export const GUN = { price: 500, mag: 12, damage: 45, range: 9, help: 0.42, cooldown: 0.28, reloadS: 1.0, ammoPrice: 40, ammoBox: 24, bash: 30, bashReach: 1.05 };
export const KILL_CASH = (wave: number): number => 10 + wave * 3;
// what stashes, cars, rooms and bodies hold in zombie mode (owner: "i cant loot in zombie mode, search buildings or see
// my inventory"): taken all at once when searched; empty ones fill again as the waves go on
export const ZLOOT: Array<Omit<Item, "id">> = [
  { label: "Cash", value: 40, kg: 0, icon: "💵", rarity: "common" }, { label: "Cash", value: 90, kg: 0, icon: "💵", rarity: "uncommon" },
  { label: "Bandage", value: 0, kg: 0, icon: "🩹", rarity: "common" }, { label: "Medkit", value: 0, kg: 0, icon: "🧰", rarity: "rare" },
  { label: "Energy drink", value: 0, kg: 0, icon: "🥤", rarity: "uncommon" }, { label: "Ammo", value: 12, kg: 0, icon: "📦", rarity: "uncommon" },
  { label: "Brass knuckles", value: 0, kg: 0, icon: "🥊", rarity: "rare" }, { label: "Baseball bat", value: 0, kg: 0, icon: "🏏", rarity: "epic" },
];
export const ZLOOT_W = [26, 10, 22, 6, 12, 16, 5, 3];
export const RESTOCK = 0.4;          // of the empty stashes, refilled when a wave starts
export const SEARCH_S = 1.2;
export const FIND_R = 8, FLARE_R = 15;   // you have found the way out within FIND_R; its flare shows within FLARE_R
export const BODY_S = 90;             // a fallen zombie lies this long (search its pockets)          // searching a stash before it opens (on the server raid)

// how tall each kind of thing stands (tiles): what blocks a shot, what a zombie can see over, how it is drawn
export const HEIGHT: Partial<Record<Kind, number>> = { kiosk: 1.8, iwall: 2.6, rack: 2.2, bench: 0.9, desk: 0.8, cabinet: 1.4, plant: 1.2, warehouse: 3.2, office: 4.6, container: 1.3, tank: 2.8, boxcar: 1.9, shed: 2.3, wall: 1.6, fence: 2, forklift: 1.7, lamp: 3.4, car: 1.1, crates: 1.2, skip: 0.9, dock: 0.9, generator: 1, drums: 0.9, tyres: 0.9, barrel: 0.9, pallet: 0.75 };
// something a shot (or a zombie's look) cannot pass: tall, and not a lamp post, bollard or fence
export const shotStopper = (o: Obj): boolean => (HEIGHT[o.kind] ?? 1) > 0.8 && o.kind !== "lamp" && o.kind !== "bollard" && o.kind !== "fence";
// each wave tougher: health, speed and damage of a walker at wave w (from the base Z)
export const TOUGH = { hpPerWave: 0.25, speedPerWave: 0.08, speedMax: 3.5, damagePerWave: 1, damageMax: 34,
  runnerFrom: WAVE_FROM.runner, bruteFrom: WAVE_FROM.brute };
export function toughen(zz: { hp: number; chase: number; damage: number }, base: { hp: number; chase: number; damage: number }, w: number): void {
  zz.hp = Math.round(base.hp * (1 + TOUGH.hpPerWave * (w - 1)));
  zz.chase = Math.min(TOUGH.speedMax, base.chase + TOUGH.speedPerWave * w);
  zz.damage = Math.min(TOUGH.damageMax, base.damage + TOUGH.damagePerWave * (w - 1));
}
// where zombies come from: the gaps in the fence and wall, and along the edges
export const spawnEdges = (map: MapId): Array<[number, number]> => map === "arena" ? [[12, 9], [22, 9], [32, 9], [35, 14], [35, 22], [35, 30], [30, 35], [22, 35], [14, 35], [9, 30], [9, 22], [9, 14]] : map === "farm" ? [[21, 0.8], [N - 0.8, 35], [0.8, 20], [30, 0.8], [N - 0.8, 10], [0.8, 40], [30, N - 0.8], [10, N - 0.8], [N - 0.8, 20], [0.8, 30]] : [[21.5, 0.8], [0.8, 31], [N - 0.8, RAIL_Y], [8, 0.8], [36, 0.8], [0.8, 8], [0.8, 40], [N - 0.8, 30], [12, N - 0.8], [32, N - 0.8]];
// zombie mode's yard: no ways out, the supply truck (a solid kiosk) and where you start beside it
export function wavesSetup(map: MapId, objs: Obj[], spawn: [number, number]): void {
  const [kx, ky, sx, sy] = map === "farm" ? [14.5, 21.8, 16, 21.0] : map === "arena" ? [20.7, 21.3, 22, 23.8] : [13.6, 14.6, 14.9, 17.2];
  objs.push({ x: kx, y: ky, w: 2.6, d: 1.4, kind: "kiosk" as Kind, seed: 999, solid: true }); spawn[0] = sx; spawn[1] = sy;
}
export type { Item };
