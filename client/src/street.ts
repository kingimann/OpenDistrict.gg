// Street life, phase 1 (docs/STREET_LIFE.md): pedestrians and police walking the streets, simulated in the browser.
//
// Everything is derived from (zoom-17 tile, 30-second window) and the road data, never from Math.random, so every
// player looking at the same street at the same moment sees the same people on the same paths in the same moods, at no
// cost to the server. A person is born in one window and walks for two, so two generations overlap and nobody pops.

const EARTH = 40075016.686;     // metres around the equator
export const STREET_Z = 17;     // people are seeded per tile of this zoom
const WINDOW_MS = 30000;        // a new generation per tile every window
const LIFE_MS = 180000;         // and each walks for this long (owner: people should last longer)
const GENS = LIFE_MS / WINDOW_MS;   // generations out at once; each spawns 2/GENS of the old numbers, so as many are out
const PIN_MS = 120000;          // someone you deal with stays at least this long after the last time
const FADE_MS = 2500;
const PER_TILE = 3.2;           // walkers per tile per window at the busiest hour in an ordinary street
const POLICE_PER_TILE = 0.07;   // police on foot per tile per window (later: the district's police level)
const CARS_PER_TILE = 0.025;    // police cars per tile per window
// the emergency services (owner, 2026-12-16: "add firefighter, paramedics to the map"): crews on foot and their
// engines and ambulances, per tile per window; about two in five are on a call (lights flashing)
const FIREFIGHTERS_PER_TILE = 0.012, PARAMEDICS_PER_TILE = 0.016, FIRETRUCKS_PER_TILE = 0.008, AMBULANCES_PER_TILE = 0.012;
const ON_A_CALL = 0.4;
const TRAFFIC_PER_TILE = 0.9;   // ordinary cars per tile per window at the busiest hour
const LOCALS = 2;               // the first walkers of a tile are its locals: the same people (id, name) all day
const GANG_PER_TILE = 0.2;      // gang groups per turf tile per window (night: 1.8 times); about one group out per 2-3 turf tiles by day
const TURF_NIGHT_WALKERS = 0.45;   // at night ordinary people keep off gang turf: this share of them are out there
const SCARE_M = 90;             // people this near a crime run from it

// A gang (server: street_gangs): its turf is zoom-14 tiles; its members hang around there in groups, in its colour.
export interface Gang {
  id: string;
  name: string;
  colour: string;
}
// An officer after the player, from the server: a route (world units, flat x, y) and when they set out and arrive
// along it (ms, this page's clock).
export interface Unit {
  id: number;
  kind: "foot" | "car";
  name: string;
  state: string;
  pts: number[];
  depart: number;
  arrive: number;
}

// The point a fraction t of the way along a polyline, and which way it goes there.
function along(pts: number[], t: number): { x: number; y: number; heading: number } {
  let total = 0;
  for (let i = 2; i < pts.length; i += 2) total += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
  let want = total * t;
  for (let i = 2; i < pts.length; i += 2) {
    const dx = pts[i]! - pts[i - 2]!, dy = pts[i + 1]! - pts[i - 1]!, d = Math.hypot(dx, dy);
    if (want <= d || i === pts.length - 2) {
      const f = d > 0 ? Math.min(1, want / d) : 1;
      return { x: pts[i - 2]! + dx * f, y: pts[i - 1]! + dy * f, heading: Math.atan2(dy, dx) };
    }
    want -= d;
  }
  return { x: pts[0] ?? 0, y: pts[1] ?? 0, heading: 0 };
}

// A police report the player has open (server: police_reports): officers head to (x, y) to be there at `due`.
export interface Report {
  id: number;
  x: number;
  y: number;
  ped: string | null;     // who called it in (a phone shows over them)
  from: number;           // ms since 1970: when the page learnt of it
  due: number;
}

export type Mood = "happy" | "busy" | "tired" | "angry" | "scared" | "drunk";
export type PersonKind = "walker" | "police" | "car" | "traffic" | "gang"   // car: a police car; traffic: anyone's car
  | "firefighter" | "paramedic" | "firetruck" | "ambulance";                   // the emergency services (owner, 2026-12-16)
// on wheels (keeps to the road), and the emergency crews on foot (walk a beat round their station, like police)
export const isVehicle = (k: PersonKind): boolean => k === "car" || k === "traffic" || k === "firetruck" || k === "ambulance";
export const isCrew = (k: PersonKind): boolean => k === "firefighter" || k === "paramedic";

export interface Look {
  skin: string;
  hair: string;
  top: string;
  hat: string | null;
  bag: boolean;
}

export interface Person {
  id: string;
  kind: PersonKind;
  x: number;            // world units
  y: number;
  heading: number;      // radians, screen space (y down)
  alpha: number;        // fading in and out
  mood: Mood;
  look: Look;
  name: string;
  line: string;
  born: number;         // the 30-second window they set out in
  gang?: Gang;          // a gang member's gang
  calling?: boolean;    // on the phone to the police about the player
  responding?: boolean; // police on their way to a report
  chase?: boolean;      // police after the player: lights on
  unit?: boolean;       // one of the server's officers (not a person you can deal with)
}

// What the map knows about a tile of zoom STREET_Z, for how many people are out there.
export interface TileInfo {
  buildings: number;    // buildings with their centre in the tile
  busy: number;         // of which shops, offices, restaurants, bars, hotels, malls
  condition: number;    // average condition, 0-100 (bills, migration 021)
  area: string | null;  // land use at the tile's centre (residential, commercial, industrial, park, water ...)
  ready?: boolean;      // its building outlines are loaded (false: nobody is put there yet)
}

// ---- deterministic randomness

function hash(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return h >>> 0;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return (): number => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length]!;

// ---- who they are (our own word lists; no real people)

const FIRST = ["Ada", "Ben", "Cleo", "Dev", "Eli", "Fay", "Gus", "Hana", "Ivo", "Jun", "Kit", "Lena", "Milo", "Nia",
  "Otto", "Pia", "Ravi", "Sol", "Tess", "Uma", "Vic", "Wren", "Yara", "Zed", "Ari", "Bo", "Cass", "Dina", "Ezra", "Lou",
  "Mara", "Noor", "Omar", "Rosa", "Sami", "Theo", "Ines", "Jade", "Kofi", "Luca"];
const SUR_A = ["Bran", "Cor", "Dal", "Fen", "Gar", "Hal", "Kes", "Lor", "Mor", "Pell", "Quin", "Ros", "Sten", "Tal",
  "Var", "Wex", "Ash", "Brook", "Cald", "Dun", "Ell", "Hart", "Ock", "Rid"];
const SUR_B = ["by", "dale", "er", "ford", "ley", "man", "ner", "ridge", "ton", "well", "wick", "son", "more", "field",
  "holt", "stead"];
const SKIN = ["#f1d3b8", "#e2b48e", "#c98e62", "#a86c45", "#7b4a2c", "#5a3720"];
const HAIR = ["#1c1712", "#3b2a1c", "#6b4a2b", "#a07a45", "#cfb27a", "#8c8c8c", "#e8e4dc", "#7a2e1d"];
const TOPS = ["#3a5a8c", "#8c3a3a", "#3a7a5a", "#7a6a3a", "#5a3a7a", "#2f2f35", "#b0a89a", "#c46a2a", "#2a6a7a",
  "#6a6a72", "#9a2f5a", "#d0c070"];
const HATS = ["#2a2a2e", "#6b4a2b", "#8c3a3a", "#c9c2b0"];

const LINES: Record<Mood, string[]> = {
  happy: ["Lovely day for a walk, isn't it?", "Just got good news. Nothing's going to spoil it.",
    "This neighbourhood's on the up, you know.", "Have a good one!"],
  busy: ["Sorry, can't stop, I'm late.", "Got a meeting across town in ten minutes.",
    "Busy, busy. Ask someone else.", "Walk and talk if you must."],
  tired: ["Long shift. Going home to sleep.", "Is it Friday yet?", "Hm? Sorry, miles away.",
    "Three jobs and still short on rent."],
  angry: ["What are you looking at?", "Rent went up again. Unbelievable.", "Mind your own business.",
    "Somebody keyed my car last night. If I find them..."],
  scared: ["I don't like this street after dark.", "Did you see that guy back there?",
    "Keep your wallet in your front pocket round here.", "I'm just going home. Please."],
  drunk: ["Best night ever! Where's the party?", "I love this city. I love you. Who are you?",
    "Which way's home? Any way's fine.", "One more round. Just one."],
};
const GANG_LINES = ["This is {gang} ground. You lost?", "Keep walking.", "You buying or just looking?",
  "Nobody comes through here without us knowing.", "Got a problem?"];
const FIRE_LINES = ["Mind yourself, we're on a call.", "Check your smoke alarms, yeah?", "Quiet shift so far. Don't jinx it.",
  "If you smell gas, call us. Don't be a hero.", "Station's round the corner if you ever need us.", "Long night. Kettle's on back at the station."];
const MEDIC_LINES = ["Everyone all right here?", "If you're hurt, get yourself to a hospital.", "Drink some water, it's a long day.",
  "We've had three calls this hour. Busy one.", "Stay safe out there. We'd rather not meet you at work.", "First aid kits save lives. Carry one."];
const POLICE_LINES = ["Keep it moving.", "Evening. Everything all right here?", "Stay out of trouble.",
  "We're keeping an eye on this block.", "Seen anything suspicious, you let us know."];

// Busy hours by local time (0-23), as a share of the busiest.
const HOURLY = [0.16, 0.1, 0.07, 0.05, 0.05, 0.1, 0.25, 0.5, 0.8, 0.8, 0.75, 0.85, 1.0, 0.95, 0.85, 0.8, 0.85, 0.95,
  1.0, 0.9, 0.7, 0.5, 0.35, 0.25];
// (residential was 1: the owner found streets of houses too empty next to Kensington, 2026-12-12; homes are where
// people come and go from, a little under the shopping streets)
const AREA_FACTOR: Record<string, number> = { commercial: 1.7, retail: 1.9, residential: 1.7, industrial: 0.4,
  park: 0.8, grass: 0.6, wood: 0.25, cemetery: 0.25, sand: 0.4, railway: 0.2, water: 0 };
// Where people can walk: not motorways, and not the ramps onto them.
const NO_WALK = new Set(["motorway", "trunk", "motorway_link", "trunk_link"]);

export function localHour(lon: number, nowMs: number): number {
  const h = (nowMs / 3600000 + lon / 15) % 24;
  return h < 0 ? h + 24 : h;
}

// A person's mood is the server's (server/migrations/108_server_authority.sql street_mood_of): drawn from their id and
// a time block (a passer-by's own window; a local's street.mood_block_s, 30 minutes), weighted by the local hour where
// they are, with the same hash the server ported (FNV-1a and mulberry32 above), so the dot on the map is the mood the
// server plays them with. (It used to weigh the map tile's shops and upkeep too, which the server cannot see: a page
// could then claim any mood. The hour alone is the same on both sides.)
const MOOD_BLOCK_S = 1800;
const MOODS: Mood[] = ["happy", "busy", "tired", "angry", "scared", "drunk"];
export function serverMood(id: string, nowMs: number): Mood {
  const parts = id.split("/");
  const tail = parts[2]?.startsWith("L") ? parts[2] : parts[3] ?? "";
  if (tail.startsWith("g") || tail.startsWith("p")) return "busy";
  const tx = Number(parts[0]);
  const atS = parts[2]?.startsWith("L") ? nowMs / 1000 : Number(parts[2]) * (WINDOW_MS / 1000);
  const block = Math.floor(atS / MOOD_BLOCK_S);
  const lon = ((tx + 0.5) / 2 ** STREET_Z) * 360 - 180;
  const hour = localHour(lon, atS * 1000);
  const late = hour >= 22 || hour < 4, work = hour >= 7 && hour < 19;
  const w = [3, work ? 3.5 : 1, late || hour < 8 ? 3 : 1.2, 0.8, late ? 1.6 : 0.5, late ? 2 : 0];
  let x = rng(hash(`${id}#mood#${block}`))() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < 6; i++) { x -= w[i]!; if (x < 0) return MOODS[i]!; }
  return "happy";
}
// An officer on foot in a tile and window: only where the server's draw puts one (108: street_is_officer, setting
// street.police_share = POLICE_PER_TILE x 2/GENS), under the id tile/window/p0 the server checks.
const POLICE_SHARE = POLICE_PER_TILE * 2 / GENS;
export function officerHere(tx: number, ty: number, born: number): boolean {
  return rng(hash(`${tx}/${ty}/${born}#police`))() < POLICE_SHARE;
}

const SPEED: Record<Mood, number> = { happy: 1.0, busy: 1.25, tired: 0.8, angry: 1.1, scared: 1.3, drunk: 0.7 };

// ---- the road graph people walk on

interface Line {
  k: string;
  o: number;            // 1 traffic only along pts, -1 only against, 0 both (migration 024)
  pts: Float64Array;
}

interface Path {
  pts: number[];        // flat x, y in world units
  cum: number[];        // metres from the start at each point
  sides: number[];      // per segment: the pavement offset in metres (+ right of the direction of travel)
  kM: number[];         // metres and the "effort" to get there (turns cost more), for slowing round corners
  kE: number[];
  opts: number[];       // the line they actually follow: each point moved onto the pavement or into the lane, with
                        // mitred corners, so the move from one street's side to the next is smooth
}

const keyOf = (x: number, y: number): string => `${Math.round(x * 134217728)}:${Math.round(y * 134217728)}`;

export class Street {
  private lines: Line[] = [];
  private source: unknown = null;
  // road points by place (junctions are points shared by several lines), and by tile of zoom STREET_Z
  private nodes = new Map<string, Array<[number, number]>>();
  private byTile = new Map<string, Array<[number, number]>>();
  private readonly paths = new Map<string, { path: Path; seen: number }>();
  private last: Person[] = [];
  private readonly turf = new Map<string, Gang>();          // zoom-14 tile "x/y" -> its gang
  private report: Report | null = null;
  private scares: Array<{ x: number; y: number; at: number }> = [];

  // Gang turf as the server gave it (zoom-14 tiles); kept, so turf further away stays known.
  addTurf(gangs: Array<Gang & { turf: number[][] }>): void {
    for (const g of gangs) for (const t of g.turf) this.turf.set(`${t[0]}/${t[1]}`, { id: g.id, name: g.name, colour: g.colour });
    if (this.turf.size > 4000) this.turf.clear();
  }
  turfAt(x: number, y: number): Gang | null {
    return this.turf.get(`${Math.floor(x * 16384)}/${Math.floor(y * 16384)}`) ?? null;
  }
  setReport(r: Report | null): void {
    if (r && this.report && this.report.id === r.id) return;
    this.report = r;
  }
  // The player, when wanted (070): people near a wanted player keep their distance and look nervous; the more stars, the
  // wider the berth. Gang members and police do not.
  private wary: { x: number; y: number; stars: number } | null = null;
  setWary(x: number, y: number, stars: number): void {
    this.wary = stars > 0 ? { x, y, stars } : null;
  }
  private keepAway(out: Person[]): void {
    const w = this.wary;
    if (!w || w.stars < 2) return;
    const mpu = EARTH * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * w.y))));
    const r = 14 + 6 * w.stars;   // metres
    for (const p of out) {
      if (p.kind !== "walker" || this.pins.get(p.id)?.holdSince != null) continue;
      const dx = p.x - w.x, dy = p.y - w.y, d = Math.hypot(dx, dy) * mpu;
      if (d > r || d < 0.01) continue;
      const step = Math.min(3, (r - d) * 0.25) / mpu;   // a step or two aside, not off the street
      p.x += (dx / (d / mpu)) * step;
      p.y += (dy / (d / mpu)) * step;
      p.mood = "scared";
    }
  }
  // A crime at (x, y): people nearby run from it.
  scare(x: number, y: number, now: number): void {
    this.scares = this.scares.filter((s) => now - s.at < LIFE_MS).slice(-4);
    this.scares.push({ x, y, at: now });
  }

  // The road lines to walk on (GameMap.roadLines()); rebuilt only when they change.
  setRoads(lines: Line[]): void {
    if (lines === this.source) return;
    this.source = lines;
    this.lines = lines;
    this.nodes.clear();
    this.byTile.clear();
    // paths already walked stay as they are (more streets loading must not send anyone somewhere else mid-walk)
    const n = 2 ** STREET_Z;
    lines.forEach((l, li) => {
      for (let i = 0; i + 1 < l.pts.length; i += 2) {
        const x = l.pts[i]!, y = l.pts[i + 1]!;
        const k = keyOf(x, y);
        let at = this.nodes.get(k);
        if (!at) this.nodes.set(k, (at = []));
        at.push([li, i / 2]);
        const tk = `${Math.floor(x * n)}/${Math.floor(y * n)}`;
        let t = this.byTile.get(tk);
        if (!t) this.byTile.set(tk, (t = []));
        t.push([li, i / 2]);
        // a long straight street (few points: a quiet residential one) also starts people in every tile it crosses,
        // from its point before the crossing; before this, tiles of houses with no road point in them stayed empty
        if (i + 3 < l.pts.length) {
          const x2 = l.pts[i + 2]!, y2 = l.pts[i + 3]!;
          const steps = Math.ceil((Math.hypot(x2 - x, y2 - y) * n) / 0.25);
          let last = tk;
          for (let s = 1; s < steps; s++) {
            const f = s / steps, k2 = `${Math.floor((x + (x2 - x) * f) * n)}/${Math.floor((y + (y2 - y) * f) * n)}`;
            if (k2 === last) continue;
            last = k2;
            if (k2 === `${Math.floor(x2 * n)}/${Math.floor(y2 * n)}`) continue;   // that tile gets the next point itself
            let t2 = this.byTile.get(k2);
            if (!t2) this.byTile.set(k2, (t2 = []));
            t2.push([li, i / 2]);
          }
        }
      }
    });
    // the same order for everyone whatever order the tiles arrived in
    for (const t of this.byTile.values()) {
      t.sort((a, b) => {
        const la = this.lines[a[0]]!.pts, lb = this.lines[b[0]]!.pts;
        return la[a[1] * 2]! - lb[b[1] * 2]! || la[a[1] * 2 + 1]! - lb[b[1] * 2 + 1]! || a[1] - b[1];
      });
    }
  }

  // Building outlines (world units), so nobody walks through one: routes avoid paths that run through a building (a
  // covered passage) and people keep to the edge of the street where buildings stand close.
  private bGrid = new Map<number, Array<{ minX: number; minY: number; maxX: number; maxY: number; rings: Float64Array[] }>>();
  private bSource: unknown = null;
  private readonly blocked = new Map<string, boolean>();   // street stretches that run through a building
  setBuildings(list: Array<{ minX: number; minY: number; maxX: number; maxY: number; rings: Float64Array[] }>): void {
    if (list === this.bSource) return;
    this.bSource = list;
    this.bGrid.clear();
    this.blocked.clear();
    for (const b of list) {
      for (let x = Math.floor(b.minX * B_CELL); x <= Math.floor(b.maxX * B_CELL); x++) {
        for (let y = Math.floor(b.minY * B_CELL); y <= Math.floor(b.maxY * B_CELL); y++) {
          const k = x * B_CELL + y;
          let a = this.bGrid.get(k);
          if (!a) this.bGrid.set(k, (a = []));
          a.push(b);
        }
      }
    }
  }
  inBuilding(x: number, y: number): boolean {
    const list = this.bGrid.get(Math.floor(x * B_CELL) * B_CELL + Math.floor(y * B_CELL));
    if (!list) return false;
    for (const b of list) {
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) continue;
      let inside = false;
      for (const r of b.rings) {
        for (let i = 0, j = r.length - 2; i < r.length; j = i, i += 2) {
          const xi = r[i]!, yi = r[i + 1]!, xj = r[j]!, yj = r[j + 1]!;
          if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
        }
      }
      if (inside) return true;
    }
    return false;
  }
  // Whether the stretch from a to b, moved `off` metres to its right, runs into a building.
  private hits(ax: number, ay: number, bx: number, by: number, off: number, mpu: number): boolean {
    if (this.bGrid.size === 0) return false;
    const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy), l = len || 1e-12;
    const ox = (-dy / l) * (off / mpu), oy = (dx / l) * (off / mpu);
    const n = Math.max(1, Math.ceil((len * mpu) / 3));
    for (let i = 0; i <= n; i++) if (this.inBuilding(ax + (dx * i) / n + ox, ay + (dy * i) / n + oy)) return true;
    return false;
  }

  get roadCount(): number {
    return this.lines.length;
  }

  // The people in the box [x0, y0, x1, y1] (world units) at `now` (ms since 1970), nearest the centre first, at most
  // `cap`. `info` describes a tile (it is called once per tile per window).
  people(box: [number, number, number, number], now: number, cap: number, info: (tx: number, ty: number) => TileInfo): Person[] {
    const n = 2 ** STREET_Z;
    const tx0 = Math.floor(box[0] * n), ty0 = Math.floor(box[1] * n);
    const tx1 = Math.floor(box[2] * n), ty1 = Math.floor(box[3] * n);
    const cx = (tx0 + tx1) / 2, cy = (ty0 + ty1) / 2;
    const tiles: Array<[number, number]> = [];
    for (let tx = tx0; tx <= tx1; tx++) for (let ty = ty0; ty <= ty1; ty++) tiles.push([tx, ty]);
    tiles.sort((a, b) => Math.hypot(a[0] - cx, a[1] - cy) - Math.hypot(b[0] - cx, b[1] - cy));
    const out: Person[] = [];
    const w = Math.floor(now / WINDOW_MS);
    this.driving = [];
    // a pin goes when it has run out, and (for someone who stood still a while) when they would have gone anyway
    for (const [k, v] of this.pins) {
      if (v.until < now && v.holdSince === null && now > v.born * WINDOW_MS + LIFE_MS + v.delay) this.pins.delete(k);
    }
    for (const [tx, ty] of tiles) {
      if (out.length >= cap) break;
      const starts = this.byTile.get(`${tx}/${ty}`);
      if (!starts || starts.length === 0) continue;
      const ti = info(tx, ty);
      if (ti.ready === false) continue;
      const borns = new Set<number>();
      for (let b = w - GENS + 1; b <= w; b++) borns.add(b);
      // older generations someone is still dealing with
      for (const [id, v] of this.pins) if (id.startsWith(`${tx}/${ty}/`)) borns.add(v.born);
      for (const born of borns) this.spawn(tx, ty, born, now, starts, ti, out, cap);
    }
    this.follow(now);
    this.respond(now, out);
    this.flee(now, out);
    this.keepAway(out);
    // forget paths not drawn for a while
    if (this.paths.size > 600) {
      for (const [k, v] of this.paths) if (now - v.seen > 5000) this.paths.delete(k);
    }
    this.last = out;
    return out;
  }

  // Keeps a person out (and walking, then waiting at the end of their way) until `until` (ms since 1970), whatever
  // their age: someone the player is talking to, robbing or following never disappears.
  // `holdSince`: they stopped to deal with the player then; `delay`: how long they have stood still in all, so they
  // walk on from where they stopped instead of jumping ahead.
  private readonly pins = new Map<string, { born: number; until: number; holdSince: number | null; delay: number }>();
  pin(id: string, until: number): void {
    const p = this.last.find((x) => x.id === id);
    const had = this.pins.get(id);
    const born = p?.born ?? had?.born;
    if (born === undefined) return;
    this.pins.set(id, { born, until: Math.max(until, had?.until ?? 0), holdSince: had?.holdSince ?? null, delay: had?.delay ?? 0 });
  }
  // They stop where they are (talking to the player, being robbed) until released.
  hold(id: string, now: number): void {
    this.pin(id, now + PIN_MS);
    const v = this.pins.get(id);
    if (v && v.holdSince === null) v.holdSince = now;
  }
  release(id: string, now: number): void {
    const v = this.pins.get(id);
    if (!v || v.holdSince === null) return;
    v.delay += now - v.holdSince;
    v.holdSince = null;
    v.until = Math.max(v.until, now + PIN_MS);
  }
  pinFor(id: string, now: number): void {
    this.pin(id, now + PIN_MS);
  }

  // The line someone follows (world units, flat x, y), for the route overlay (?routes=1).
  routeOf(p: Person): number[] | null {
    for (const [k, v] of this.paths) if (k.startsWith(`${p.id}@`)) return v.path.opts;
    if (p.unit) return this.units.find((u) => `unit:${u.id}` === p.id)?.pts ?? null;
    if (p.kind === "gang") return this.paths.get(p.id.slice(0, -1))?.path.opts ?? null;
    return null;
  }

  drawn(): readonly Person[] {
    return this.last;
  }

  // A person drawn now, by id (to follow them), or null.
  find(id: string): Person | null {
    return this.last.find((p) => p.id === id) ?? null;
  }

  // The person drawn nearest the world point (x, y) within `radius` world units, or null.
  // `cars`: ordinary traffic counts too (a tap on a car selects it; a mouse over one shows nothing).
  personAt(x: number, y: number, radius: number, cars = false): Person | null {
    let best: Person | null = null, bd = radius;
    for (const p of this.last) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= bd && p.alpha > 0.3 && (cars || p.kind !== "traffic")) {
        best = p;
        bd = d;
      }
    }
    return best;
  }

  private spawn(tx: number, ty: number, born: number, now: number, starts: Array<[number, number]>, info: TileInfo,
    out: Person[], cap: number): void {
    const n = 2 ** STREET_Z;
    const lon = ((tx + 0.5) / n) * 360 - 180;
    const lat = (Math.atan(Math.sinh(Math.PI * (1 - (2 * (ty + 0.5)) / n))) * 180) / Math.PI;
    const metresPerUnit = EARTH * Math.cos((lat * Math.PI) / 180);
    const hour = localHour(lon, born * WINDOW_MS);
    const r = rng(hash(`${tx}/${ty}/${born}`));
    const area = info.area ? AREA_FACTOR[info.area] ?? 1 : 1.3;   // no land use mapped: most often streets of homes
    const crowd = Math.min(1.6, 0.35 + info.buildings / 18 + info.busy / 10);
    const cond = info.condition < 35 ? 0.5 : info.condition < 55 ? 0.8 : 1;
    const want = PER_TILE * HOURLY[Math.floor(hour) % 24]! * area * crowd * cond;
    const share = 2 / GENS;   // each generation brings its part of the people out on the street
    const gang = this.turf.get(`${Math.floor(tx / 8)}/${Math.floor(ty / 8)}`) ?? null;
    const night = hour >= 21 || hour < 5;
    const walkers = Math.floor(want * share * (gang && night ? TURF_NIGHT_WALKERS : 1) + r());
    r();   // (the old roll for an officer, kept so everything drawn after it stays the same)
    const police = officerHere(tx, ty, born) ? 1 : 0;
    const cars = r() < CARS_PER_TILE * share ? 1 : 0;
    const crews: PersonKind[] = [];
    if (r() < FIREFIGHTERS_PER_TILE * share) crews.push("firefighter", "firefighter");   // they go about in pairs
    if (r() < PARAMEDICS_PER_TILE * share) crews.push("paramedic", "paramedic");
    if (r() < FIRETRUCKS_PER_TILE * share) crews.push("firetruck");
    if (r() < AMBULANCES_PER_TILE * share) crews.push("ambulance");
    const traffic = Math.floor(TRAFFIC_PER_TILE * share * HOURLY[Math.floor(hour) % 24]! * Math.min(1.4, area) * Math.min(1.3, crowd) + r());
    const realAge = now - born * WINDOW_MS;
    if (realAge < 0) return;
    const kinds: PersonKind[] = [];
    for (let i = 0; i < walkers; i++) kinds.push("walker");
    for (let i = 0; i < police; i++) kinds.push("police");
    for (let i = 0; i < cars; i++) kinds.push("car");
    for (let i = 0; i < traffic; i++) kinds.push("traffic");
    kinds.push(...crews);
    if (gang && r() < GANG_PER_TILE * share * (night ? 1.8 : 1)) this.spawnGang(tx, ty, born, now, starts, gang, metresPerUnit, out, cap);
    for (let i = 0; i < kinds.length; i++) {
      if (out.length >= cap) return;
      const kind = kinds[i]!;
      // a local is out in every other window (so never twice at once) under the id the server remembers
      const local = kind === "walker" && i < LOCALS;
      if (local && born % GENS !== 0) continue;   // one of each local out at a time
      const id = local ? `${tx}/${ty}/L${i}` : kind === "police" ? `${tx}/${ty}/${born}/p0` : `${tx}/${ty}/${born}/${i}`;
      const pinned = this.pins.get(id);
      if (pinned !== undefined && pinned.born !== born) continue;   // a local being dealt with: that one is out, not the next
      const mine = pinned !== undefined && pinned.born === born;
      const held = mine && (pinned.until >= now || pinned.holdSince !== null);
      // their own time: less the time they stood still for the player
      const age = mine ? (pinned.holdSince ?? now) - born * WINDOW_MS - pinned.delay : realAge;
      if (age > LIFE_MS && !held) continue;
      const alpha = held ? 1 : Math.min(1, age / FADE_MS, (LIFE_MS - age) / FADE_MS);
      const pr = rng(hash(id));
      const pathR = local ? rng(hash(`${id}@${born}`)) : pr;   // a local walks a new way each time
      if (kind === "walker") (local ? pathR : pr)();   // (the draw the mood used to take: looks and paths stay the same)
      const mood: Mood = kind === "walker" ? serverMood(id, now) : "busy";
      const driving = isVehicle(kind);
      const look: Look = {
        skin: pick(pr, SKIN), hair: pick(pr, HAIR),
        top: kind === "police" ? "#1d2f5c" : kind === "car" ? "#e9edf2" : kind === "traffic" ? pick(pr, CAR_PAINT)
          : kind === "firefighter" ? "#2b2b2b" : kind === "paramedic" ? "#2e7d4f" : kind === "firetruck" ? "#c62828" : kind === "ambulance" ? "#f4f4f2" : pick(pr, TOPS),
        hat: kind === "police" ? "#111a33" : kind === "firefighter" ? "#f0c23a" : isCrew(kind) || driving ? null : pr() < 0.22 ? pick(pr, HATS) : null,
        bag: (kind === "walker" && pr() < 0.3) || kind === "paramedic",
      };
      const name = kind === "car" ? "Police patrol" : kind === "traffic" ? "" : kind === "firetruck" ? "Fire engine" : kind === "ambulance" ? "Ambulance"
        : `${pick(pr, FIRST)} ${pick(pr, SUR_A)}${pick(pr, SUR_B)}`;
      const line = kind === "walker" ? pick(pr, LINES[mood]) : kind === "firefighter" || kind === "firetruck" ? pick(pr, FIRE_LINES)
        : kind === "paramedic" || kind === "ambulance" ? pick(pr, MEDIC_LINES) : pick(pr, POLICE_LINES);
      const onCall = (isCrew(kind) || kind === "firetruck" || kind === "ambulance") && pr() < ON_A_CALL;
      const speed = driving ? (onCall ? 9 : 6) + pr() * 5 : kind === "police" || isCrew(kind) ? (onCall ? 2.2 : 1.3) : (1.2 + pr() * 0.4) * SPEED[mood];
      const pathKey = `${id}@${born}`;
      let cached = this.paths.get(pathKey);
      if (!cached) {
        const path = this.walk(local ? pathR : pr, starts, speed * (LIFE_MS / 1000) + 20, kind, metresPerUnit);
        if (!path) continue;
        cached = { path, seen: now };
        this.paths.set(pathKey, cached);
      }
      cached.seen = now;
      let along = (age / 1000) * speed;
      if (mood === "drunk") along -= Math.abs(Math.sin(age / 900)) * 1.5;   // stop and sway now and then
      // at the end of their way early (a dead end, the edge of the streets loaded): they go in, or park, and fade
      const end = cached.path.kE[cached.path.kE.length - 1]!;
      let shown = alpha;
      if (!held && along > end) {
        shown = Math.min(alpha, 1 - (along - end) / (speed * (FADE_MS / 1000)));
        if (shown <= 0) continue;
      }
      const at = place(cached.path, along, metresPerUnit, mood === "drunk" ? Math.sin(age / 700) * 0.8 : 0);
      const person: Person = { id, kind, x: at.x, y: at.y, heading: at.heading, alpha: shown, mood, look, name, line, born, ...(onCall ? { responding: true } : {}) };
      out.push(person);
      if (driving) this.driving.push({ p: person, path: cached.path, along, mpu: metresPerUnit });
    }
  }

  // Cars keep their distance: one closing on another in its lane falls back (smoothly: the gap it keeps grows and
  // shrinks at walking pace), so they queue instead of driving through each other.
  private driving: Array<{ p: Person; path: Path; along: number; mpu: number }> = [];
  private readonly lag = new Map<string, { m: number; at: number }>();
  private follow(now: number): void {
    const cars = this.driving;
    // where each is shown to start with: its gap from last time, shrinking gently as it moves off
    const lag = new Map<Person, number>(), was = new Map<Person, number>();
    for (const a of cars) {
      const had = this.lag.get(a.p.id);
      const dt = had ? Math.min(1, (now - had.at) / 1000) : 1;
      const m = had ? Math.max(0, had.m - 3 * dt) : 0;
      was.set(a.p, had ? had.m + 12 * dt : 12);   // the most it can fall back by now (braking)
      lag.set(a.p, m);
      if (m > 0.01) {
        const at = place(a.path, Math.max(0, a.along - m), a.mpu, 0);
        [a.p.x, a.p.y, a.p.heading] = [at.x, at.y, at.heading];
      }
    }
    // then anyone too close behind another in its lane falls back; a few rounds, as one falling back can bring the
    // next one up behind it
    for (let round = 0; round < 8; round++) {
      let changed = false;
      for (const a of cars) {
        const ca = Math.cos(a.p.heading), sa = Math.sin(a.p.heading);
        let need = 0;
        for (const b of cars) {
          if (b === a || Math.cos(b.p.heading - a.p.heading) < 0.7) continue;
          const dx = (b.p.x - a.p.x) * a.mpu, dy = (b.p.y - a.p.y) * a.mpu;
          const ahead = dx * ca + dy * sa, across = Math.abs(-dx * sa + dy * ca);
          if (ahead > 0 && ahead < FOLLOW_M && across < 1.8) need = Math.max(need, FOLLOW_M - ahead);
        }
        if (need > 0.01) {
          const m = Math.min(lag.get(a.p)! + need, was.get(a.p)!, a.along);
          if (m > lag.get(a.p)! + 0.01) {
            lag.set(a.p, m);
            changed = true;
            const at = place(a.path, Math.max(0, a.along - m), a.mpu, 0);
            [a.p.x, a.p.y, a.p.heading] = [at.x, at.y, at.heading];
          }
        }
      }
      if (!changed) break;
    }
    for (const a of cars) {
      const m = lag.get(a.p)!;
      if (m > 0.01 || this.lag.has(a.p.id)) this.lag.set(a.p.id, { m, at: now });
    }
    if (this.lag.size > 2000) for (const [k, v] of this.lag) if (now - v.at > 10000) this.lag.delete(k);
  }

  // A gang group: 2-4 members hanging around one spot of their turf, slowly moving along, in the gang's colour.
  private spawnGang(tx: number, ty: number, born: number, now: number, starts: Array<[number, number]>, gang: Gang,
    mpu: number, out: Person[], cap: number): void {
    const gid = `${tx}/${ty}/${born}/g`;
    const gr = rng(hash(gid));
    const members = 2 + Math.floor(gr() * 3);
    let cached = this.paths.get(gid);
    if (!cached) {
      const path = this.walk(gr, starts, 70, "walker", mpu);
      if (!path) return;
      cached = { path, seen: now };
      this.paths.set(gid, cached);
    }
    cached.seen = now;
    for (let j = 0; j < members && out.length < cap; j++) {
      const id = `${gid}${j}`;
      const pinned = this.pins.get(id);
      const held = pinned !== undefined && (pinned.until >= now || pinned.holdSince !== null);
      const age = pinned ? (pinned.holdSince ?? now) - born * WINDOW_MS - pinned.delay : now - born * WINDOW_MS;
      if (age < 0 || (age > LIFE_MS && !held)) continue;
      const alpha = held ? 1 : Math.min(1, age / FADE_MS, (LIFE_MS - age) / FADE_MS);
      const pr = rng(hash(id));
      const at = place(cached.path, (age / 1000) * 0.3 + Math.sin(age / 4000 + j) * 1.2, mpu, 0);
      const a = (j / members) * Math.PI * 2 + gr();
      const name = `${pick(pr, FIRST)} ${pick(pr, SUR_A)}${pick(pr, SUR_B)}`;
      out.push({ id, kind: "gang", x: at.x + (Math.cos(a) * 3) / mpu, y: at.y + (Math.sin(a) * 3) / mpu, heading: at.heading + a,
        alpha, mood: pr() < 0.5 ? "angry" : "busy", look: { skin: pick(pr, SKIN), hair: pick(pr, HAIR), top: gang.colour, hat: null, bag: false },
        name, line: pick(pr, GANG_LINES).replace("{gang}", gang.name), born, gang });
    }
  }

  // The officers after the player (the server's: migration 034), along the routes it gave, by its times; and the
  // person who called them in, with a phone.
  private units: Unit[] = [];
  setUnits(units: Unit[]): void {
    this.units = units;
  }
  private respond(now: number, out: Person[]): void {
    const rep = this.report;
    if (rep?.ped) {
      const c = out.find((p) => p.id === rep.ped);
      if (c) c.calling = now < rep.due;
    }
    for (const u of this.units) {
      const t = u.arrive > u.depart ? Math.min(1, Math.max(0, (now - u.depart) / (u.arrive - u.depart))) : 1;
      const at = along(u.pts, t);
      const pr = rng(hash(`unit:${u.id}`));
      out.push({ id: `unit:${u.id}`, kind: u.kind === "car" ? "car" : "police", x: at.x, y: at.y, heading: at.heading, alpha: 1,
        mood: "busy", look: { skin: pick(pr, SKIN), hair: pick(pr, HAIR), top: u.kind === "car" ? "#e9edf2" : "#1d2f5c",
          hat: u.kind === "car" ? null : "#111a33", bag: false },
        name: u.name, line: u.state === "chasing" ? "Stop! Police!" : u.state === "searching" ? "We're looking for someone." : "We had a call about this street.",
        born: 0, responding: true, chase: u.state === "chasing" || u.state === "stopped", unit: true });
    }
  }

  // People near a recent crime run from it (and look scared); gang members and police do not.
  private flee(now: number, out: Person[]): void {
    for (const sc of this.scares) {
      const since = now - sc.at;
      if (since < 0 || since > LIFE_MS) continue;
      const mpu = EARTH * Math.cos(Math.atan(Math.sinh(Math.PI * (1 - 2 * sc.y))));
      for (const p of out) {
        if (p.kind !== "walker" || p.born * WINDOW_MS > sc.at || this.pins.get(p.id)?.holdSince != null) continue;
        const dx = p.x - sc.x, dy = p.y - sc.y, d = Math.hypot(dx, dy) * mpu;
        if (d > SCARE_M || d < 0.01) continue;
        const run = Math.min(45, (since / 1000) * 3.5) / mpu;
        p.x += (dx / (d / mpu)) * run;
        p.y += (dy / (d / mpu)) * run;
        p.heading = Math.atan2(dy, dx);
        p.mood = "scared";
      }
    }
  }

  // A route from a seeded road point in the tile, at least `metres` long: legs along the street graph, each the shortest
  // way to a destination 120-450 m off (police on foot: a loop round their beat; a goal given: straight there). People
  // keep to the pavement of the street they are on (further out on wider streets, on the path itself on footpaths) and
  // cross at junctions; cars keep to their lane (the right, or the left where traffic drives on the left), keep to
  // one-way streets and slow down for turns. Nobody turns back except at a dead end.
  private walk(r: () => number, starts: Array<[number, number]>, metres: number, kind: PersonKind, mpu: number,
    goal: { x: number; y: number } | null = null): Path | null {
    const driving = isVehicle(kind);
    const ok = (k: string): boolean => (driving ? DRIVE.has(k) : !NO_WALK.has(k) && k !== "construction");
    const count = (l: Line): number => l.pts.length / 2;
    let start: [number, number] | null = null;
    for (let tries = 0; tries < 8 && !start; tries++) {
      const st = starts[Math.floor(r() * starts.length) % starts.length]!;
      const l = this.lines[st[0]]!;
      if (ok(l.k) && count(l) >= 2) start = st;
    }
    if (!start) return null;
    const sl = this.lines[start[0]]!;
    const sx = sl.pts[start[1] * 2]!, sy = sl.pts[start[1] * 2 + 1]!;
    const lon = sx * 360 - 180, lat = (Math.atan(Math.sinh(Math.PI * (1 - 2 * sy))) * 180) / Math.PI;
    const hand = driving && leftHand(lon, lat) ? -1 : 1;
    const side = (r() < 0.5 ? -1 : 1);                  // which pavement a person keeps to (of the way they go)
    const jitter = r() * 1.2;
    const offset = (l: Line): number => driving ? (l.o !== 0 ? 0 : hand * LANE(l.k)) : side * (PAVEMENT(l.k) + (PAVEMENT(l.k) > 1 ? jitter : 0));
    const pts: number[] = [sx, sy], cum = [0], sides: number[] = [];
    let total = 0;
    let here = keyOf(sx, sy), prev: string | null = null;
    const beat: Array<{ x: number; y: number }> = [];
    if ((kind === "police" || isCrew(kind)) && !goal) {
      for (let k = 0; k < 2; k++) {
        const a = r() * Math.PI * 2, m = (120 + r() * 120) / mpu;
        beat.push({ x: sx + Math.cos(a) * m, y: sy + Math.sin(a) * m });
      }
      beat.push({ x: sx, y: sy });
    }
    for (let leg = 0; leg < 14 && total < metres; leg++) {
      const hp = this.point(here);
      if (!hp) break;
      const reach = goal ? 1500 : kind === "police" || isCrew(kind) ? 300 : 120 + r() * 330;
      const a = r() * Math.PI * 2;
      const target = goal ?? (beat.length ? beat[leg % beat.length]! : { x: hp[0] + (Math.cos(a) * reach) / mpu, y: hp[1] + (Math.sin(a) * reach) / mpu });
      const way = this.route(here, prev, target, reach, driving, ok, goal !== null || beat.length > 0, mpu);
      if (!way || way.length < 2) break;
      for (let i = 1; i < way.length; i++) {
        const [k, li] = way[i]!;
        const q = this.point(k)!;
        const px = pts[pts.length - 2]!, py = pts[pts.length - 1]!;
        const d = Math.hypot(q[0] - px, q[1] - py) * mpu;
        if (d < 0.01) continue;
        // closer in where buildings stand at the edge of the street
        let off = offset(this.lines[li]!);
        const prevKey = way[i - 1]![0];
        for (const f of [1, 0.6, 0.3, 0]) {
          if (f === 0) { off = 0; break; }
          const ck = `${prevKey}|${k}|${(off * f).toFixed(1)}`;
          let hit = this.blocked.get(ck);
          if (hit === undefined) this.blocked.set(ck, (hit = this.hits(px, py, q[0], q[1], off * f, mpu)));
          if (!hit) { off *= f; break; }
        }
        pts.push(q[0], q[1]);
        total += d;
        cum.push(total);
        sides.push(off);
      }
      prev = way[way.length - 2]![0];
      here = way[way.length - 1]![0];
      if (goal) break;   // police at the report: they stop there
    }
    if (cum.length < 2) return null;
    // the pavement side changes gradually (at most half a metre sideways per metre walked), never in a jump
    const lens = sides.map((_, j) => cum[j + 1]! - cum[j]!);
    for (let pass = 0; pass < 2; pass++) {
      for (let j = 1; j < sides.length; j++) {
        const lim = Math.abs(sides[j - 1]!) + 0.5 * lens[j]!;
        if (Math.abs(sides[j]!) > lim) sides[j] = Math.sign(sides[j]!) * lim;
      }
      for (let j = sides.length - 2; j >= 0; j--) {
        const lim = Math.abs(sides[j + 1]!) + 0.5 * lens[j]!;
        if (Math.abs(sides[j]!) > lim) sides[j] = Math.sign(sides[j]!) * lim;
      }
    }
    // the line walked, pulled in wherever it would clip a building
    let opts = offsetLine(pts, sides, mpu);
    for (let round = 0; round < 3 && !driving && this.bGrid.size; round++) {
      let moved = false;
      for (let j = 0; j < sides.length; j++) {
        if (sides[j] === 0) continue;
        if (this.hits(opts[j * 2]!, opts[j * 2 + 1]!, opts[j * 2 + 2]!, opts[j * 2 + 3]!, 0, mpu)) {
          sides[j] = Math.abs(sides[j]!) < 0.5 ? 0 : sides[j]! * 0.4;
          moved = true;
        }
      }
      if (!moved) break;
      opts = offsetLine(pts, sides, mpu);
    }
    // distances along the line actually walked (round the outside of a corner is further than round the inside)
    const wc = [0];
    for (let j = 1; j < cum.length; j++) wc.push(wc[j - 1]! + Math.hypot(opts[j * 2]! - opts[j * 2 - 2]!, opts[j * 2 + 1]! - opts[j * 2 - 1]!) * mpu);
    const walked = wc[wc.length - 1]!;
    // slower round corners: each turn costs extra "effort" spread over the 10 m either side of it
    const kM: number[] = [0], kE: number[] = [0];
    let effort = 0, at = 0;
    const push = (m: number, e: number): void => {
      if (m <= kM[kM.length - 1]!) { kE[kE.length - 1] = Math.max(kE[kE.length - 1]!, e); return; }
      kM.push(m);
      kE.push(e);
    };
    for (let i = 1; i < cum.length - 1; i++) {
      const ax = pts[i * 2]! - pts[i * 2 - 2]!, ay = pts[i * 2 + 1]! - pts[i * 2 - 1]!;
      const bx = pts[i * 2 + 2]! - pts[i * 2]!, by = pts[i * 2 + 3]! - pts[i * 2 + 1]!;
      const turn = Math.abs(Math.atan2(ax * by - ay * bx, ax * bx + ay * by));   // 0 straight on, pi right back
      if (turn < 0.35) continue;
      const pen = (driving ? 14 : 1.2) * (turn / (Math.PI / 2));
      const rr = Math.min(10, (wc[i]! - wc[i - 1]!) / 2, (wc[i + 1]! - wc[i]!) / 2);
      if (rr < 0.5) continue;
      effort += wc[i]! - rr - at;
      push(wc[i]! - rr, effort);
      effort += 2 * rr + pen;
      push(wc[i]! + rr, effort);
      at = wc[i]! + rr;
    }
    effort += walked - at;
    push(walked, effort);
    return { pts, cum: wc, sides, kM, kE, opts };
  }

  private point(key: string): [number, number] | null {
    const at = this.nodes.get(key);
    if (!at || !at.length) return null;
    const l = this.lines[at[0]![0]]!;
    return [l.pts[at[0]![1] * 2]!, l.pts[at[0]![1] * 2 + 1]!];
  }

  // The shortest way along the streets from road point `from` (not straight back to `back` unless there is no other
  // way: a dead end) to the reachable point within `reach` metres that is nearest `target` (at least 60% of the way out,
  // unless `exact`). As [point key, line it was reached along], from `from` on.
  private route(from: string, back: string | null, target: { x: number; y: number }, reach: number, driving: boolean,
    ok: (k: string) => boolean, exact: boolean, mpu: number): Array<[string, number]> | null {
    const dist = new Map<string, number>([[from, 0]]);
    const via = new Map<string, [string, number]>();
    const heap = new Heap();
    heap.push(0, from);
    const neighbours = (k: string): Array<[string, number, number]> => {
      const out: Array<[string, number, number]> = [];
      for (const [li, vi] of this.nodes.get(k) ?? []) {
        const l = this.lines[li]!;
        if (!ok(l.k)) continue;
        for (const d of [1, -1]) {
          const v2 = vi + d;
          if (v2 < 0 || v2 >= l.pts.length / 2) continue;
          if (driving && l.o !== 0 && d !== l.o) continue;
          const x = l.pts[v2 * 2]!, y = l.pts[v2 * 2 + 1]!;
          out.push([keyOf(x, y), li, Math.hypot(x - l.pts[vi * 2]!, y - l.pts[vi * 2 + 1]!) * mpu]);
        }
      }
      return out;
    };
    const firstOut = neighbours(from).filter((n) => n[0] !== back);
    const deadEnd = firstOut.length === 0;
    let best: string | null = null, bestScore = Infinity, far: string | null = null, farD = 0;
    let explored = 0;
    while (heap.size && explored < 4000) {
      const [d, k] = heap.pop()!;
      if (d > (dist.get(k) ?? Infinity)) continue;
      explored++;
      if (k !== from) {
        const q = this.point(k)!;
        const score = Math.hypot(q[0] - target.x, q[1] - target.y);
        if ((exact || d >= reach * 0.6) && score < bestScore) { bestScore = score; best = k; }
        if (d > farD) { farD = d; far = k; }
      }
      for (const [k2, li, w] of neighbours(k)) {
        if (k === from && k2 === back && !deadEnd) continue;
        if (!driving && this.bGrid.size) {
          // not through a building (a covered passage, a path drawn across a roof); known once per stretch
          const ek = k < k2 ? `${k}|${k2}` : `${k2}|${k}`;
          let blocked = this.blocked.get(ek);
          if (blocked === undefined) {
            const a = this.point(k)!, b = this.point(k2)!;
            blocked = this.hits(a[0], a[1], b[0], b[1], 0, mpu);
            this.blocked.set(ek, blocked);
          }
          if (blocked) continue;
        }
        const nd = d + w;
        // (the first stretch out is always allowed, however long: a street drawn with no points between its ends)
        if ((nd > reach * 1.4 && k !== from) || nd >= (dist.get(k2) ?? Infinity)) continue;
        dist.set(k2, nd);
        via.set(k2, [k, li]);
        heap.push(nd, k2);
      }
    }
    const end = best ?? far;
    if (!end) return null;
    const out: Array<[string, number]> = [];
    for (let k: string | undefined = end; k !== undefined && k !== from; k = via.get(k)?.[0]) out.push([k, via.get(k)![1]]);
    out.push([from, -1]);
    return out.reverse();
  }
}

// A small binary heap of [priority, key].
class Heap {
  private a: Array<[number, string]> = [];
  get size(): number {
    return this.a.length;
  }
  push(p: number, k: string): void {
    const a = this.a;
    a.push([p, k]);
    for (let i = a.length - 1; i > 0;) {
      const j = (i - 1) >> 1;
      if (a[j]![0] <= a[i]![0]) break;
      [a[i], a[j]] = [a[j]!, a[i]!];
      i = j;
    }
  }
  pop(): [number, string] | undefined {
    const a = this.a;
    const top = a[0];
    const last = a.pop();
    if (a.length && last) {
      a[0] = last;
      for (let i = 0; ;) {
        const l = i * 2 + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l]![0] < a[m]![0]) m = l;
        if (r < a.length && a[r]![0] < a[m]![0]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m]!, a[i]!];
        i = m;
      }
    }
    return top;
  }
}

// How far from the middle of a street people walk (metres): on the pavement, further out on wider streets; on the path
// itself on footpaths and squares.
const PAVEMENT = (k: string): number =>
  /^(footway|path|pedestrian|steps|cycleway|track|bridleway|corridor)$/.test(k) ? 0.6
    : /^(service|living_street)$/.test(k) ? 0.8
      : /^(primary|primary_link|trunk|trunk_link)$/.test(k) ? 8.5
        : /^(secondary|secondary_link)$/.test(k) ? 7 : /^(tertiary|tertiary_link)$/.test(k) ? 5.5 : 4.2;
// How far from the middle of a two-way street a car drives (metres): the middle of its lane.
const LANE = (k: string): number => (/^(primary|secondary|trunk|motorway)/.test(k) ? 3 : /^tertiary/.test(k) ? 2.2 : 1.7);
const FOLLOW_M = 9;       // a car keeps this far behind the one ahead in its lane (metres, front to front)
const B_CELL = 2 ** 20;   // building lookup cells: about 38 m at the equator
const DRIVE = new Set(["motorway", "motorway_link", "trunk", "trunk_link", "primary", "primary_link", "secondary",
  "secondary_link", "tertiary", "tertiary_link", "unclassified", "residential", "road"]);

// Where traffic drives on the left (roughly, by country boxes): the UK and Ireland, Japan, South Asia, much of
// South-East Asia, Australia and New Zealand, southern and eastern Africa, Hong Kong.
const LEFT: Array<[number, number, number, number]> = [[-11, 49.8, 2, 61], [128, 24, 146, 46], [60.8, 5, 92.7, 30],
  [73, 30, 89, 36.5], [95, -11, 141, 7], [97.3, 5.5, 105.7, 20.5], [112, -44, 154, -10], [166, -47.5, 179, -34],
  [16, -35, 33, -17], [29, -12, 42, 5], [113.8, 22.1, 114.5, 22.6]];
export function leftHand(lon: number, lat: number): boolean {
  return LEFT.some(([w, s, e, n]) => lon >= w && lon <= e && lat >= s && lat <= n);
}

// The point `along` (effort: metres, plus extra round turns) down a path, moved sideways onto the pavement or into the
// lane (plus `sway` metres). The side and the heading ease from one street's to the next over a few metres either
// side of a corner, so nobody jumps across it or spins.
function place(p: Path, along: number, mpu: number, sway: number): { x: number; y: number; heading: number } {
  // effort to metres
  let want = along;
  if (p.kE.length > 1) {
    const e = Math.max(0, Math.min(p.kE[p.kE.length - 1]!, along));
    let j = 1;
    while (j < p.kE.length - 1 && p.kE[j]! < e) j++;
    const e0 = p.kE[j - 1]!, e1 = p.kE[j]!;
    want = p.kM[j - 1]! + (e1 > e0 ? ((e - e0) / (e1 - e0)) * (p.kM[j]! - p.kM[j - 1]!) : 0);
  }
  const total = p.cum[p.cum.length - 1]!;
  want = Math.max(0, Math.min(total, want));
  let k = 1;
  while (k < p.cum.length - 1 && p.cum[k]! < want) k++;
  const a = p.cum[k - 1]!, b = p.cum[k]!, t = b > a ? (want - a) / (b - a) : 1;
  const i = (k - 1) * 2, o = p.opts;
  const x0 = o[i]!, y0 = o[i + 1]!, x1 = o[i + 2]!, y1 = o[i + 3]!;
  // the way a stretch goes (the street's own way where the moved stretch has shrunk to nothing)
  const dirOf = (j: number): number => {
    const dx = o[j * 2 + 2]! - o[j * 2]!, dy = o[j * 2 + 3]! - o[j * 2 + 1]!;
    if (Math.hypot(dx, dy) * mpu < 0.05) return Math.atan2(p.pts[j * 2 + 3]! - p.pts[j * 2 + 1]!, p.pts[j * 2 + 2]! - p.pts[j * 2]!);
    return Math.atan2(dy, dx);
  };
  // the heading turns with the street over the 2 m either side of a corner
  let heading = dirOf(k - 1);
  const EASE = 2;
  const other = b - want < EASE && k < p.cum.length - 1 ? [k, b - want] : want - a < EASE && k > 1 ? [k - 2, want - a] : null;
  if (other) {
    const w = 0.5 * (1 - other[1]! / EASE);
    let dh = dirOf(other[0]!) - heading;
    while (dh > Math.PI) dh -= 2 * Math.PI;
    while (dh < -Math.PI) dh += 2 * Math.PI;
    heading += dh * w;
  }
  let x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
  if (sway) {
    x += (-Math.sin(heading) * sway) / mpu;
    y += (Math.cos(heading) * sway) / mpu;
  }
  return { x, y, heading };
}

// The path's points moved `sides` metres to the right of the way it goes (left when negative): where two stretches
// meet, the point where their moved lines cross (a mitre), or halfway between when they run (almost) the same way or
// right back, or the corner would be far out.
function offsetLine(pts: number[], sides: number[], mpu: number): number[] {
  const n = pts.length / 2, out: number[] = [];
  const norm = (j: number): [number, number, number, number] => {
    const dx = pts[j * 2 + 2]! - pts[j * 2]!, dy = pts[j * 2 + 3]! - pts[j * 2 + 1]!, l = Math.hypot(dx, dy) || 1e-12;
    return [dx / l, dy / l, -dy / l, dx / l];   // direction, then right (y down)
  };
  for (let v = 0; v < n; v++) {
    const px = pts[v * 2]!, py = pts[v * 2 + 1]!;
    if (v === 0 || v === n - 1) {
      const j = v === 0 ? 0 : n - 2, [, , rx, ry] = norm(j), o = (sides[j] ?? 0) / mpu;
      out.push(px + rx * o, py + ry * o);
      continue;
    }
    const [ax, ay, rax, ray] = norm(v - 1), [bx, by, rbx, rby] = norm(v);
    const oa = (sides[v - 1] ?? 0) / mpu, ob = (sides[v] ?? 0) / mpu;
    const pax = px + rax * oa, pay = py + ray * oa, pbx = px + rbx * ob, pby = py + rby * ob;
    const cross = ax * by - ay * bx;
    let mx = (pax + pbx) / 2, my = (pay + pby) / 2;
    if (Math.abs(cross) > 0.2) {
      // pa + s*a = pb + u*b
      const s = ((pbx - pax) * by - (pby - pay) * bx) / cross;
      const cx = pax + ax * s, cy = pay + ay * s;
      if (Math.hypot(cx - px, cy - py) <= 1.6 * Math.max(Math.abs(oa), Math.abs(ob), 1 / mpu)) {
        mx = cx;
        my = cy;
      }
    }
    out.push(mx, my);
  }
  // no folds: a moved stretch that would run backwards (a tight inner corner) shrinks to a point
  for (let pass = 0; pass < 6; pass++) {
    let folded = false;
    for (let j = 0; j + 1 < n; j++) {
      const cx = pts[j * 2 + 2]! - pts[j * 2]!, cy = pts[j * 2 + 3]! - pts[j * 2 + 1]!;
      const ox = out[j * 2 + 2]! - out[j * 2]!, oy = out[j * 2 + 3]! - out[j * 2 + 1]!;
      if (ox * cx + oy * cy < 0) {
        const mx = (out[j * 2]! + out[j * 2 + 2]!) / 2, my = (out[j * 2 + 1]! + out[j * 2 + 3]!) / 2;
        out[j * 2] = out[j * 2 + 2] = mx;
        out[j * 2 + 1] = out[j * 2 + 3] = my;
        folded = true;
      }
    }
    if (!folded) break;
  }
  return out;
}

// ---- drawing (top-down, our own simple shapes)

// People are dots (owner, 2026-12-12: "you can show dots for now"): by mood for people, blue for police. Cars are small
// top-down shapes: police in white and blue with a light bar, everyone else's in their own paint.
export const MOOD_COLOUR: Record<Mood, string> = {
  happy: "#7fd39a", busy: "#e6bd5a", tired: "#a9a59c", angry: "#e0645a", scared: "#f0e08a", drunk: "#c79ae0",
};
const CAR_PAINT = ["#b8423a", "#3e6fb0", "#d9d4c8", "#2f3338", "#5f7d4a", "#c9a23c", "#8a8f96", "#6b3f7a", "#e8e6e1"];

export function drawPerson(ctx: CanvasRenderingContext2D, p: Person, sx: number, sy: number, size: number): void {
  ctx.save();
  ctx.globalAlpha = p.alpha;
  if (p.kind === "walker" || p.kind === "police" || p.kind === "gang" || isCrew(p.kind)) {
    const r = Math.max(2.2, size * 0.5);
    ctx.beginPath();
    if (p.kind === "gang") {
      // a gang member: a small diamond in the gang's colour
      ctx.moveTo(sx, sy - r * 1.2);
      ctx.lineTo(sx + r * 1.2, sy);
      ctx.lineTo(sx, sy + r * 1.2);
      ctx.lineTo(sx - r * 1.2, sy);
      ctx.closePath();
    } else ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = p.kind === "police" ? "#3b6bd6" : p.kind === "gang" ? p.look.top : p.kind === "firefighter" ? "#d9412e" : p.kind === "paramedic" ? "#2fa36b" : MOOD_COLOUR[p.mood];
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.35);
    const blink = Math.floor(Date.now() / 300) % 2 === 1;
    ctx.strokeStyle = p.kind === "police" ? (p.chase ? (Math.floor(Date.now() / 250) % 2 ? "#d63b3b" : "#3b6bd6") : p.responding ? "#d63b3b" : "#e9edf2")
      : p.kind === "firefighter" ? (p.responding && blink ? "#ffffff" : "#f0c23a")   // a yellow helmet ring
      : p.kind === "paramedic" ? (p.responding && blink ? "#d63b3b" : "#ffffff")
      : "rgba(10, 12, 15, 0.8)";
    ctx.stroke();
    if (p.chase && p.kind === "police") {
      ctx.beginPath();
      ctx.arc(sx, sy, r * 2.2, 0, Math.PI * 2);
      ctx.strokeStyle = Math.floor(Date.now() / 250) % 2 ? "rgba(214, 59, 59, 0.6)" : "rgba(59, 107, 214, 0.6)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    }
    if (p.calling) drawPhone(ctx, sx, sy - r - Math.max(7, size * 0.9), Math.max(6, size * 0.75));
    ctx.restore();
    return;
  }
  ctx.translate(sx, sy);
  ctx.rotate(p.heading);
  if (p.kind === "firetruck" || p.kind === "ambulance") { drawEmergency(ctx, p, size); ctx.restore(); return; }
  const l = size * 1.9, w = size * 0.95;
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(-l / 2 + 1, -w / 2 + 1, l, w);
  ctx.fillStyle = p.look.top;
  roundRect(ctx, -l / 2, -w / 2, l, w, w * 0.3);
  ctx.fill();
  if (p.kind === "car") {
    ctx.fillStyle = "#1d2f5c";
    ctx.fillRect(-l * 0.18, -w / 2, l * 0.36, w);      // the dark middle band
  }
  ctx.fillStyle = "#2b3442";
  ctx.fillRect(l * 0.16, -w * 0.38, l * 0.12, w * 0.76);   // windscreen
  if (p.kind === "car") {
    // the light bar; flashing in a chase, with a glow
    const flip = p.chase && Math.floor(Date.now() / 220) % 2 === 1;
    ctx.fillStyle = flip ? "#3b6bd6" : "#d63b3b";
    ctx.fillRect(-l * 0.06, -w * 0.42, l * 0.1, w * 0.4);
    ctx.fillStyle = flip ? "#d63b3b" : "#3b6bd6";
    ctx.fillRect(-l * 0.06, w * 0.02, l * 0.1, w * 0.4);
    if (p.chase) {
      ctx.beginPath();
      ctx.arc(0, 0, l * 1.1, 0, Math.PI * 2);
      ctx.fillStyle = flip ? "rgba(59, 107, 214, 0.22)" : "rgba(214, 59, 59, 0.22)";
      ctx.fill();
    }
  }
  ctx.restore();
}

// A fire engine (long, red, a white stripe and a ladder on top) or an ambulance (white, a green and yellow band, a red
// cross), drawn about the origin facing +x; lights flashing and a glow when on a call.
function drawEmergency(ctx: CanvasRenderingContext2D, p: Person, size: number): void {
  const fire = p.kind === "firetruck";
  const l = size * (fire ? 2.7 : 2.1), w = size * (fire ? 1.05 : 1.0);
  const flip = p.responding && Math.floor(Date.now() / 200) % 2 === 1;
  if (p.responding) {
    ctx.beginPath();
    ctx.arc(0, 0, l * 0.95, 0, Math.PI * 2);
    ctx.fillStyle = fire ? (flip ? "rgba(255, 80, 60, 0.22)" : "rgba(255, 210, 120, 0.18)") : (flip ? "rgba(214, 59, 59, 0.22)" : "rgba(59, 107, 214, 0.22)");
    ctx.fill();
  }
  ctx.fillStyle = "rgba(0,0,0,0.35)";
  ctx.fillRect(-l / 2 + 1, -w / 2 + 1, l, w);
  ctx.fillStyle = p.look.top;
  roundRect(ctx, -l / 2, -w / 2, l, w, w * 0.25);
  ctx.fill();
  if (fire) {
    ctx.fillStyle = "#f2f2f2";
    ctx.fillRect(-l / 2, -w * 0.08, l, w * 0.16);                 // the white stripe
    ctx.strokeStyle = "#c9c9c9"; ctx.lineWidth = Math.max(1, w * 0.08);
    ctx.beginPath(); ctx.moveTo(-l * 0.38, -w * 0.22); ctx.lineTo(l * 0.18, -w * 0.22); ctx.moveTo(-l * 0.38, w * 0.22); ctx.lineTo(l * 0.18, w * 0.22);
    for (let k = 0; k < 6; k++) { const x = -l * 0.36 + k * l * 0.1; ctx.moveTo(x, -w * 0.22); ctx.lineTo(x, w * 0.22); }
    ctx.stroke();                                                  // the ladder
  } else {
    ctx.fillStyle = "#2e8b57"; ctx.fillRect(-l / 2, -w / 2, l, w * 0.14); ctx.fillRect(-l / 2, w / 2 - w * 0.14, l, w * 0.14);
    ctx.fillStyle = "#e8c23a"; ctx.fillRect(-l / 2, -w / 2 + w * 0.14, l, w * 0.06); ctx.fillRect(-l / 2, w / 2 - w * 0.2, l, w * 0.06);
    ctx.fillStyle = "#d63b3b";                                     // the red cross on the roof
    ctx.fillRect(-l * 0.16, -w * 0.08, l * 0.22, w * 0.16); ctx.fillRect(-l * 0.09, -w * 0.25, l * 0.08, w * 0.5);
  }
  ctx.fillStyle = "#2b3442";
  ctx.fillRect(l * 0.3, -w * 0.38, l * 0.1, w * 0.76);           // windscreen
  // the lights on the cab
  ctx.fillStyle = flip ? (fire ? "#ffffff" : "#3b6bd6") : "#d63b3b";
  ctx.fillRect(l * 0.2, -w * 0.42, l * 0.07, w * 0.36);
  ctx.fillStyle = flip ? "#d63b3b" : (fire ? "#ffffff" : "#3b6bd6");
  ctx.fillRect(l * 0.2, w * 0.06, l * 0.07, w * 0.36);
}

// A small phone over someone calling the police: a dark rounded handset on a white bubble.
function drawPhone(ctx: CanvasRenderingContext2D, x: number, y: number, s: number): void {
  ctx.globalAlpha = 1;
  ctx.beginPath();
  ctx.arc(x, y, s, 0, Math.PI * 2);
  ctx.fillStyle = "#f4f1ea";
  ctx.fill();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "#d63b3b";
  ctx.stroke();
  ctx.fillStyle = "#20242b";
  roundRect(ctx, x - s * 0.35, y - s * 0.6, s * 0.7, s * 1.2, s * 0.15);
  ctx.fill();
  ctx.fillStyle = "#7fb0ff";
  ctx.fillRect(x - s * 0.25, y - s * 0.45, s * 0.5, s * 0.7);
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export const MOOD_TEXT: Record<Mood, string> = {
  happy: "Happy", busy: "In a hurry", tired: "Tired", angry: "Angry", scared: "Nervous", drunk: "Drunk",
};
