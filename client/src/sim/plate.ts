// The walk-in warehouse's geometry (the depth plate's colliders and stash spots), pure: shared by the page
// (extract/warehousePlate.ts draws it) and the game server.
const K = Math.SQRT1_2;
export const PLATE = { w: 1120, d: 1040, lw: 1600, lh: 1140, unit: 70, boundary: [50, 52, 1095, 1015] as const };
export const PLATE_W = PLATE.w / PLATE.unit, PLATE_D = PLATE.d / PLATE.unit;

// the plate's camera: a world point to the logical picture
export function plateProject(x: number, y: number, z = 0): [number, number] {
  return [800 + K * (x - 560) - K * (y - 520), 665 + 0.5 * (K * (x - 560) + K * (y - 520)) - 0.8660254 * z];
}

// the walk bounds (manifest "obstacles"): key, centre x, centre y, width (along its yaw), length, yaw in degrees.
// Fixed ones always; of the movable ones only the pallets (drawn as props, the boxed one is a stash spot): the carts and
// forklifts move (warehouseHandling.ts keeps their colliders).
type Ob = [string, number, number, number, number, number];
const FIXED: Ob[] = [
  ["grocery", 148, 124, 210, 54, 0], ["grocery", 371, 124, 210, 54, 0], ["rack", 682, 128, 210, 54, 0], ["rack", 906, 128, 210, 54, 0],
  ["cone", 530, 104, 26, 26, 0], ["cone", 555, 104, 26, 26, 0], ["cone", 515, 942, 26, 26, 0], ["cone", 544, 942, 26, 26, 0],
  ["drums", 1047, 126, 84, 48, 0], ["drums", 375, 932, 84, 48, 0], ["barrier", 153, 951, 104, 22, 0],
  ["post", 1095, 1020, 21, 21, 0], ["post", 24, 1021, 21, 21, 0],
];
const MOVABLE: Ob[] = [
  ["pallet", 858, 485, 58, 58, 0], ["pallet", 960, 864, 58, 58, 0], ["empty", 813, 870, 58, 58, 0],
];
// the fixed walk bounds and pallets in plate world units (centre x, centre y, width along x, length along y), for the
// handling module's own collision (its carts and forklifts against the room)
export const PLATE_BLOCKS: Array<{ key: string; x: number; y: number; w: number; h: number }> = [...FIXED, ...MOVABLE].map(([key, x, y, w, h]) => ({ key, x, y, w, h }));
// what each stands for in the game (its height there: what blocks a shot, what a zombie can see over)
const KIND: Record<string, string> = { grocery: "rack", rack: "rack", cone: "pallet", drums: "drums", barrier: "pallet", post: "barrel", pallet: "crates", empty: "pallet", cart: "bench", forklift: "forklift", tines: "pallet" };

export interface PlateBox { x: number; y: number; w: number; d: number; kind: string }
// every collider in room tiles (relative to the room's corner): the walls round the floor and the obstacles; a turned
// rectangle becomes a row of small boxes along it
export function plateColliders(): PlateBox[] {
  const u = PLATE.unit, [bx0, by0, bx1, by1] = PLATE.boundary, out: PlateBox[] = [];
  out.push({ x: -0.3, y: -0.3, w: PLATE_W + 0.6, d: by0 / u + 0.3, kind: "iwall" }, { x: -0.3, y: -0.3, w: bx0 / u + 0.3, d: PLATE_D + 0.6, kind: "iwall" },
    { x: bx1 / u, y: -0.3, w: PLATE_W - bx1 / u + 0.3, d: PLATE_D + 0.6, kind: "iwall" }, { x: -0.3, y: by1 / u, w: PLATE_W + 0.6, d: PLATE_D - by1 / u + 0.3, kind: "iwall" });
  for (const [key, cx, cy, w, h, yaw] of [...FIXED, ...MOVABLE]) {
    const kind = KIND[key] ?? "crates";
    if (!yaw) { out.push({ x: (cx - w / 2) / u, y: (cy - h / 2) / u, w: w / u, d: h / u, kind }); continue; }
    const a = yaw * Math.PI / 180, ca = Math.cos(a), sa = Math.sin(a), n = Math.max(1, Math.ceil(w / (h * 0.6)));
    // each piece: a slice w/n long, h wide; its axis-aligned box trimmed a little so the corners do not stick out
    const seg = w / n, side = (seg * Math.abs(ca) + h * Math.abs(sa) + seg * Math.abs(sa) + h * Math.abs(ca)) / 2 * 0.78;
    for (let i = 0; i < n; i++) {
      const t = -w / 2 + seg * (i + 0.5), px = cx + t * ca, py = cy + t * sa;
      out.push({ x: (px - side / 2) / u, y: (py - side / 2) / u, w: side / u, d: side / u, kind });
    }
  }
  return out;
}

// the stash spots on what the plate shows (room tiles, in the server's order for this room: shelf, shelf, crate,
// locker): the grocery shelves, the box racking, the boxed pallet by the forklift, the fuse cabinets on the wall by the
// door. Each one's box is a thin strip on the face you search from, so it does not overlap the obstacle itself.
export const PLATE_SPOTS: Array<[number, number, "shelf" | "crate" | "locker", string, { x: number; y: number; w: number; d: number }, number]> = (() => {
  const u = PLATE.unit, strip = (cx: number, w: number, y1: number): { x: number; y: number; w: number; d: number } => ({ x: (cx - w / 2) / u + 0.1, y: y1 / u + 0.01, w: w / u - 0.2, d: 0.12 });
  const s1 = strip(148, 210, 151), s2 = strip(682, 210, 155), s3 = strip(858, 58, 514), s4 = { x: 50 / u + 0.01, y: 362 / u, w: 0.1, d: 64 / u };
  const mid = (b: { x: number; y: number; w: number; d: number }): [number, number] => [b.x + b.w / 2, b.y + b.d / 2];
  return [[...mid(s1), "shelf", "Shelves", s1, 1.5], [...mid(s2), "shelf", "Racking", s2, 1.6], [...mid(s3), "crate", "Boxed pallet", s3, 0.9], [...mid(s4), "locker", "Wall cabinet", s4, 1.4]];
})();
