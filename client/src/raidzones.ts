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
  shape: number[];       // the outline: 16 radius factors around the centre
  ends: number;          // when it changes (ms since 1970)
}

const CELL = 0.012;      // the grid (degrees of latitude; longitude scaled by the latitude): about 1.3 km
const CHANCE = 5;        // one cell in this many has a zone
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
    out.push({
      id: hash(i, j, day) % 2000000000, name: `${FIRST[hash(h, 3) % FIRST.length]} ${LAST[hash(h, 4) % LAST.length]}`,
      lon: zlon, lat: zlat, radius: Math.round(280 + r(5) * 170), danger: 1 + (hash(h, 6) % 3),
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
