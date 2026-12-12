// Web Mercator (EPSG:3857) as web maps use it: the world is a square from 0 to 1 in x (west to east) and y (north to
// south); zoom z makes it 256 * 2^z pixels across. Tiles use the same numbering as OpenStreetMap's slippy map tiles.

export const TILE = 256;
const MAX_LAT = 85.05112878;

export const lonToX = (lon: number): number => (lon + 180) / 360;
export function latToY(lat: number): number {
  const c = (Math.max(-MAX_LAT, Math.min(MAX_LAT, lat)) * Math.PI) / 180;
  return (1 - Math.log(Math.tan(c) + 1 / Math.cos(c)) / Math.PI) / 2;
}
export const xToLon = (x: number): number => x * 360 - 180;
export const yToLat = (y: number): number => (Math.atan(Math.sinh(Math.PI * (1 - 2 * y))) * 180) / Math.PI;

// The box of tile (z, x, y) in degrees: [west, south, east, north].
export function tileBox(z: number, x: number, y: number): [number, number, number, number] {
  const n = 2 ** z;
  return [xToLon(x / n), yToLat((y + 1) / n), xToLon((x + 1) / n), yToLat(y / n)];
}

// Points of a flat [lon, lat, lon, lat, ...] array projected to world units, in place order.
export function project(flat: number[]): Float64Array {
  const out = new Float64Array(flat.length);
  for (let i = 0; i + 1 < flat.length; i += 2) {
    out[i] = lonToX(flat[i]!);
    out[i + 1] = latToY(flat[i + 1]!);
  }
  return out;
}

// Is (x, y) inside the ring (even-odd rule)? The ring is a flat [x, y, ...] array.
export function inRing(r: Float64Array, x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
    const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

export interface Bounds {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export function boundsOf(rings: Float64Array[]): Bounds {
  const b = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const r of rings) {
    for (let i = 0; i + 1 < r.length; i += 2) {
      const x = r[i]!, y = r[i + 1]!;
      if (x < b.minX) b.minX = x;
      if (x > b.maxX) b.maxX = x;
      if (y < b.minY) b.minY = y;
      if (y > b.maxY) b.maxY = y;
    }
  }
  return b;
}
