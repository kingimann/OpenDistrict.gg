// Which map the game is on (server migration 106): the real-world map (OpenStreetMap, streamed in as players walk) or
// the made-up city, Port Calder, drawn ahead of time. The page asks once at the start (GET /api/places/city/world)
// and again when the server says the map changed (a "map.source" event). With the city:
// * the open area is the city's box (playarea.ts), so the view stays on it and nothing outside can be gone to;
// * the map never asks for pieces of the world and the "Loading this area" hint never shows (map.ts setCityMode);
// * search shows only what is in the city (no real streets or cities, no world search);
// * the attribution line names the city instead of OpenStreetMap (none of its data is shown).
import * as Api from "./api.js";
import { setPlayArea, inPlay } from "./playarea.js";
import type { GameMap } from "./map.js";
import type { RaidZone } from "./raidzones.js";
import { isModeKind, type ModePlace } from "./modeplaces.js";

export interface CityDistrict { id: number; name: string; kind: string; lon: number; lat: number }
export interface CityRaid { id: number; name: string; lon: number; lat: number; radius: number; rarity: string; danger: number; ring?: Array<[number, number]> | null }
export interface CityWorld {
  source: "osm" | "city";
  editor?: boolean;
  city: { name: string; bbox: [number, number, number, number]; centre: [number, number]; districts: CityDistrict[]; raids: CityRaid[];
    modes?: ModePlace[] } | null;   // the casino, the quarantine zone and the yard (migration 111; an older server: none)
}

let world: CityWorld = { source: "osm", city: null };
export function currentWorld(): CityWorld { return world; }
export function isCity(): boolean { return world.source === "city" && world.city !== null; }

// Asks the server which map (a failure keeps the real-world map, as before this existed).
export async function loadWorld(map: GameMap): Promise<CityWorld> {
  try {
    world = await Api.get<CityWorld>("/api/places/city/world");
  } catch {
    world = { source: "osm", city: null };
  }
  if (isCity()) {
    const c = world.city!;
    setPlayArea(c.name, c.bbox);
    map.setCityMode(true, c.districts);
    const foot = document.getElementById("attribution");
    if (foot) {
      const dot = foot.querySelector("#live-dot");
      foot.textContent = ` ${c.name}: a made-up city, every street and address in it fictional`;
      if (dot) foot.prepend(dot);
    }
  }
  return world;
}

// The owner's raid zones (the editor's "raid zone" places), lit up like the day's zones and kept all the time.
export function cityRaidZones(): RaidZone[] {
  if (!isCity()) return [];
  const ends = (Math.floor(Date.now() / 86400000) + 1) * 86400000;
  return world.city!.raids.map((r) => ({
    id: 2000000000 + r.id, name: r.name, lon: r.lon, lat: r.lat, radius: r.radius, danger: Math.max(1, Math.min(3, r.danger)),
    rarity: (["common", "uncommon", "rare", "legendary"].includes(r.rarity) ? r.rarity : "common") as RaidZone["rarity"],
    ...(r.ring && r.ring.length > 2 ? { ring: r.ring } : {}),
    shape: Array.from({ length: 16 }, (_, n) => 0.86 + 0.12 * Math.sin(n * 1.7 + r.id)), ends,
  }));
}

// The city's mode places (migration 111): the three main destinations, wherever the map looks.
export function cityModePlaces(): ModePlace[] {
  if (!isCity()) return [];
  return (world.city!.modes ?? []).filter((m) => isModeKind(m.kind) && Number.isFinite(m.lon) && Number.isFinite(m.lat));
}

// A search hit the player may see: in the city, only what is in it.
export function showHit(lon: number, lat: number): boolean {
  return !isCity() || inPlay(lon, lat);
}

// Whether the signed-in player may edit the city (asked again after signing in: the first answer came before).
export async function editorFlag(): Promise<boolean> {
  try {
    return !!(await Api.get<CityWorld>("/api/places/city/world")).editor;
  } catch {
    return false;
  }
}

// The roles system's answer for the signed-in player (GET /api/ac/staff/status: role and perms); [] when not staff.
export async function staffPerms(): Promise<string[]> {
  try {
    return (await Api.get<{ perms?: string[] }>("/api/ac/staff/status")).perms ?? [];
  } catch {
    return [];
  }
}
