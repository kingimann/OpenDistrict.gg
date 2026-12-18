// Raid zones (owner: "I want random parts of the map that's highlighted that you can raid", "I don't want a house or
// place I want a neighborhood or an area to be highlighted"): every day a few neighbourhoods around you light up on
// the city map. Each is an area a few blocks across with a name and a danger; raiding one takes you into that
// neighbourhood (its streets, alleys and buildings). They are laid out from the day and the map grid alone, so every
// player sees the same zones, and they change at midnight (UTC).
export interface RaidZone {
  id: number;            // the zone (its grid cell and the day): seeds its neighbourhood
  name: string;
  lon: number; lat: number;
  radius: number;        // metres (the outline wanders around it)
  danger: number;        // 1-3
  rarity: Rarity;        // how rare (owner: "there should be very common to rare raids"): its size, danger and what is inside
  shape: number[];       // the outline: 16 radius factors around the centre
  ring?: Array<[number, number]>;   // a city zone: the block it covers exactly ([lon, lat] around it; migration 115)
  ends: number;          // when it changes (ms since 1970)
}

export type Rarity = "common" | "uncommon" | "rare" | "legendary";
// each tier: how likely (of 1000), its colour, its size (metres), its danger, the label on the map
export const RARITY: Record<Rarity, { odds: number; col: [number, number, number]; size: [number, number]; danger: [number, number]; label: string }> = {
  common: { odds: 540, col: [190, 198, 208], size: [200, 280], danger: [1, 1], label: "Common" },
  uncommon: { odds: 290, col: [67, 209, 122], size: [260, 340], danger: [1, 2], label: "Uncommon" },
  rare: { odds: 130, col: [74, 168, 255], size: [330, 420], danger: [2, 3], label: "Rare" },
  legendary: { odds: 40, col: [243, 201, 105], size: [420, 520], danger: [3, 3], label: "Very rare" },
};
const CELL = 0.012;      // the grid (degrees of latitude; longitude scaled by the latitude): about 1.3 km
const CHANCE = 3;        // one cell in this many has a zone
const FIRST = ["Canal", "Iron", "Old", "North", "Dock", "Mill", "Rose", "Market", "Copper", "Station", "Harbour", "Ash", "Union", "King's", "Chapel", "Foundry"];
const LAST = ["Quarter", "Yards", "Heights", "Row", "Flats", "Side", "Gardens", "Point", "Works", "Lanes", "Commons", "End"];

function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) { h ^= v | 0; h = Math.imul(h, 16777619); h ^= h >>> 13; }
  return h >>> 0;
}

// The zones within about `km` of a point today.
export function zonesNear(lon: number, lat: number, km = 3, now = Date.now()): RaidZone[] {
  const day = Math.floor(now / 86400000), ends = (day + 1) * 86400000;
  const k = Math.cos(lat * Math.PI / 180), cl = CELL / Math.max(0.2, k);
  const ci = Math.floor(lon / cl), cj = Math.floor(lat / CELL), reach = Math.ceil(km / 1.3);
  const out: RaidZone[] = [];
  for (let dj = -reach; dj <= reach; dj++) for (let di = -reach; di <= reach; di++) {
    const i = ci + di, j = cj + dj, h = hash(i, j, day);
    if (h % CHANCE !== 0) continue;
    const r = (x: number): number => (hash(h, x) % 1000) / 1000;
    const zlon = (i + 0.2 + r(1) * 0.6) * cl, zlat = (j + 0.2 + r(2) * 0.6) * CELL;
    let roll = hash(h, 7) % 1000, rarity: Rarity = "common";
    for (const t of ["common", "uncommon", "rare", "legendary"] as Rarity[]) { if (roll < RARITY[t].odds) { rarity = t; break; } roll -= RARITY[t].odds; }
    const T = RARITY[rarity];
    out.push({
      id: hash(i, j, day) % 2000000000, name: `${FIRST[hash(h, 3) % FIRST.length]} ${LAST[hash(h, 4) % LAST.length]}`, rarity,
      lon: zlon, lat: zlat, radius: Math.round(T.size[0] + r(5) * (T.size[1] - T.size[0])), danger: T.danger[0] + (hash(h, 6) % (T.danger[1] - T.danger[0] + 1)),
      shape: Array.from({ length: 16 }, (_, n) => 0.78 + r(10 + n) * 0.34), ends,
    });
  }
  return out;
}

// Metres between two points (small distances).
export function metresTo(a: [number, number], b: [number, number]): number {
  const k = Math.cos(a[1] * Math.PI / 180);
  return Math.hypot((b[0] - a[0]) * 111320 * k, (b[1] - a[1]) * 110540);
}

/** Whether [lon, lat] stands inside a zone: its block when it has one (city zones), else its square (raid zones are
 *  squares: `radius` metres from the centre on both axes). */
export function insideZone(z: RaidZone, at: [number, number]): boolean {
  if (z.ring && z.ring.length > 2) {
    let inside = false;
    for (let i = 0, j = z.ring.length - 1; i < z.ring.length; j = i++) {
      const [xi, yi] = z.ring[i]!, [xj, yj] = z.ring[j]!;
      if ((yi > at[1]) !== (yj > at[1]) && at[0] < ((xj - xi) * (at[1] - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  return Math.max(metresTo([at[0], z.lat], [z.lon, z.lat]), metresTo([z.lon, at[1]], [z.lon, z.lat])) <= z.radius;
}
