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
const TRAFFIC_PER_TILE = 0.9;   // ordinary cars per tile per window at the busiest hour
const LOCALS = 2;               // the first walkers of a tile are its locals: the same people (id, name) all day

export type Mood = "happy" | "busy" | "tired" | "angry" | "scared" | "drunk";
export type PersonKind = "walker" | "police" | "car" | "traffic";   // car: a police car; traffic: anyone's car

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
}

// What the map knows about a tile of zoom STREET_Z, for how many people are out there.
export interface TileInfo {
  buildings: number;    // buildings with their centre in the tile
  busy: number;         // of which shops, offices, restaurants, bars, hotels, malls
  condition: number;    // average condition, 0-100 (bills, migration 021)
  area: string | null;  // land use at the tile's centre (residential, commercial, industrial, park, water ...)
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
const POLICE_LINES = ["Keep it moving.", "Evening. Everything all right here?", "Stay out of trouble.",
  "We're keeping an eye on this block.", "Seen anything suspicious, you let us know."];

// Busy hours by local time (0-23), as a share of the busiest.
const HOURLY = [0.16, 0.1, 0.07, 0.05, 0.05, 0.1, 0.25, 0.5, 0.8, 0.8, 0.75, 0.85, 1.0, 0.95, 0.85, 0.8, 0.85, 0.95,
  1.0, 0.9, 0.7, 0.5, 0.35, 0.25];
const AREA_FACTOR: Record<string, number> = { commercial: 1.7, retail: 1.9, residential: 1, industrial: 0.4,
  park: 0.8, grass: 0.6, wood: 0.25, cemetery: 0.25, sand: 0.4, railway: 0.2, water: 0 };
// Where people can walk: not motorways, and not the ramps onto them.
const NO_WALK = new Set(["motorway", "trunk", "motorway_link", "trunk_link"]);
const NO_DRIVE = new Set(["pedestrian", "living_street"]);

export function localHour(lon: number, nowMs: number): number {
  const h = (nowMs / 3600000 + lon / 15) % 24;
  return h < 0 ? h + 24 : h;
}

function moodFor(r: () => number, hour: number, info: TileInfo): Mood {
  const late = hour >= 22 || hour < 4;
  const run = info.condition < 40;
  const work = hour >= 7 && hour < 19;
  const w: Array<[Mood, number]> = [
    ["happy", 3],
    ["busy", work ? 3 + info.busy / 6 : 1],
    ["tired", late || hour < 8 ? 3 : 1.2],
    ["angry", run ? 1.6 : 0.6],
    ["scared", (late ? 1.2 : 0.3) + (run ? 1.2 : 0)],
    ["drunk", late ? 1.6 + (info.area === "commercial" || info.area === "retail" ? 1 : 0) : 0],
  ];
  let total = 0;
  for (const [, v] of w) total += v;
  let x = r() * total;
  for (const [m, v] of w) {
    x -= v;
    if (x < 0) return m;
  }
  return "happy";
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

  // The road lines to walk on (GameMap.roadLines()); rebuilt only when they change.
  setRoads(lines: Line[]): void {
    if (lines === this.source) return;
    this.source = lines;
    this.lines = lines;
    this.nodes.clear();
    this.byTile.clear();
    this.paths.clear();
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
    // a pin goes when it has run out, and (for someone who stood still a while) when they would have gone anyway
    for (const [k, v] of this.pins) {
      if (v.until < now && v.holdSince === null && now > v.born * WINDOW_MS + LIFE_MS + v.delay) this.pins.delete(k);
    }
    for (const [tx, ty] of tiles) {
      if (out.length >= cap) break;
      const starts = this.byTile.get(`${tx}/${ty}`);
      if (!starts || starts.length === 0) continue;
      const ti = info(tx, ty);
      const borns = new Set<number>();
      for (let b = w - GENS + 1; b <= w; b++) borns.add(b);
      // older generations someone is still dealing with
      for (const [id, v] of this.pins) if (id.startsWith(`${tx}/${ty}/`)) borns.add(v.born);
      for (const born of borns) this.spawn(tx, ty, born, now, starts, ti, out, cap);
    }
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

  // A person drawn now, by id (to follow them), or null.
  find(id: string): Person | null {
    return this.last.find((p) => p.id === id) ?? null;
  }

  // The person drawn nearest the world point (x, y) within `radius` world units, or null.
  personAt(x: number, y: number, radius: number): Person | null {
    let best: Person | null = null, bd = radius;
    for (const p of this.last) {
      const d = Math.hypot(p.x - x, p.y - y);
      if (d <= bd && p.alpha > 0.3 && p.kind !== "traffic") {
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
    const area = info.area ? AREA_FACTOR[info.area] ?? 1 : 1;
    const crowd = Math.min(1.6, 0.35 + info.buildings / 18 + info.busy / 10);
    const cond = info.condition < 35 ? 0.5 : info.condition < 55 ? 0.8 : 1;
    const want = PER_TILE * HOURLY[Math.floor(hour) % 24]! * area * crowd * cond;
    const share = 2 / GENS;   // each generation brings its part of the people out on the street
    const walkers = Math.floor(want * share + r());
    const police = r() < POLICE_PER_TILE * share * (0.6 + 0.4 * crowd) ? 1 : 0;
    const cars = r() < CARS_PER_TILE * share ? 1 : 0;
    const traffic = Math.floor(TRAFFIC_PER_TILE * share * HOURLY[Math.floor(hour) % 24]! * Math.min(1.4, area) * Math.min(1.3, crowd) + r());
    const realAge = now - born * WINDOW_MS;
    if (realAge < 0) return;
    const kinds: PersonKind[] = [];
    for (let i = 0; i < walkers; i++) kinds.push("walker");
    for (let i = 0; i < police; i++) kinds.push("police");
    for (let i = 0; i < cars; i++) kinds.push("car");
    for (let i = 0; i < traffic; i++) kinds.push("traffic");
    for (let i = 0; i < kinds.length; i++) {
      if (out.length >= cap) return;
      const kind = kinds[i]!;
      // a local is out in every other window (so never twice at once) under the id the server remembers
      const local = kind === "walker" && i < LOCALS;
      if (local && born % GENS !== 0) continue;   // one of each local out at a time
      const id = local ? `${tx}/${ty}/L${i}` : `${tx}/${ty}/${born}/${i}`;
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
      const mood: Mood = kind === "walker" ? moodFor(local ? pathR : pr, hour, info) : "busy";
      const driving = kind === "car" || kind === "traffic";
      const look: Look = {
        skin: pick(pr, SKIN), hair: pick(pr, HAIR),
        top: kind === "police" ? "#1d2f5c" : kind === "car" ? "#e9edf2" : kind === "traffic" ? pick(pr, CAR_PAINT) : pick(pr, TOPS),
        hat: kind === "police" ? "#111a33" : pr() < 0.22 ? pick(pr, HATS) : null,
        bag: kind === "walker" && pr() < 0.3,
      };
      const name = kind === "car" ? "Police patrol" : kind === "traffic" ? "" : `${pick(pr, FIRST)} ${pick(pr, SUR_A)}${pick(pr, SUR_B)}`;
      const line = kind === "walker" ? pick(pr, LINES[mood]) : pick(pr, POLICE_LINES);
      const speed = driving ? 6 + pr() * 5 : kind === "police" ? 1.3 : (1.2 + pr() * 0.4) * SPEED[mood];
      const pathKey = `${id}@${born}`;
      let cached = this.paths.get(pathKey);
      if (!cached) {
        const path = this.walk(local ? pathR : pr, starts, speed * (LIFE_MS / 1000) + 5, kind, metresPerUnit);
        if (!path) continue;
        cached = { path, seen: now };
        this.paths.set(pathKey, cached);
      }
      cached.seen = now;
      let along = (age / 1000) * speed;
      if (mood === "drunk") along -= Math.abs(Math.sin(age / 900)) * 1.5;   // stop and sway now and then
      const at = place(cached.path, along, metresPerUnit, mood === "drunk" ? Math.sin(age / 700) * 0.8 : 0);
      out.push({ id, kind, x: at.x, y: at.y, heading: at.heading, alpha, mood, look, name, line, born });
    }
  }

  // A path from a seeded road point in the tile, `metres` long, turning at junctions by the seed. Cars keep to the way
  // one-way roads go (and stop at the end of one rather than turn round); people walk either way.
  private walk(r: () => number, starts: Array<[number, number]>, metres: number, kind: PersonKind, mpu: number): Path | null {
    const driving = kind === "car" || kind === "traffic";
    const ok = (k: string): boolean => (driving ? !NO_DRIVE.has(k) && k !== "service" : !NO_WALK.has(k));
    const count = (l: Line): number => l.pts.length / 2;
    // the ways one may go from point v of line l: +1 (along its points) and/or -1
    const ways = (l: Line, v: number): number[] => {
      const out: number[] = [];
      for (const d of [1, -1]) {
        if (v + d < 0 || v + d >= count(l)) continue;
        if (driving && l.o !== 0 && d !== l.o) continue;
        out.push(d);
      }
      return out;
    };
    let start: [number, number] | null = null;
    for (let tries = 0; tries < 6 && !start; tries++) {
      const s = starts[Math.floor(r() * starts.length) % starts.length]!;
      const l = this.lines[s[0]]!;
      if (ok(l.k) && l.pts.length >= 4 && ways(l, s[1]).length > 0) start = s;
    }
    if (!start) return null;
    let [li, vi] = start;
    let line = this.lines[li]!;
    const first = ways(line, vi);
    let dir = first[Math.floor(r() * first.length) % first.length]!;
    // on the pavement either side for people; cars on the right of a two-way road, in the middle of a one-way one
    const side = driving ? (line.o !== 0 ? 0 : 2.2) : (r() < 0.5 ? -1 : 1) * (3 + r() * 2.5);
    const pts = [line.pts[vi * 2]!, line.pts[vi * 2 + 1]!];
    const cum = [0];
    const sides: number[] = [];
    let total = 0;
    // carry on from point vi of the current line into another line meeting there, if one may be taken
    const turn = (): boolean => {
      const here = this.nodes.get(keyOf(line.pts[vi * 2]!, line.pts[vi * 2 + 1]!)) ?? [];
      const options: Array<[number, number, number]> = [];
      for (const [l2, v2] of here) {
        const l = this.lines[l2]!;
        if (l2 === li || !ok(l.k) || count(l) < 2) continue;
        for (const d of ways(l, v2)) options.push([l2, v2, d]);
      }
      if (options.length === 0) return false;
      const [l2, v2, d] = options[Math.floor(r() * options.length) % options.length]!;
      li = l2;
      vi = v2;
      line = this.lines[li]!;
      dir = d;
      return true;
    };
    for (let steps = 0; steps < 400 && total < metres; steps++) {
      let next = vi + dir;
      if (next < 0 || next >= count(line)) {
        // the end of this line: carry on along another line from the same point, or turn round at a dead end
        if (!turn()) {
          if (driving && line.o !== 0) break;   // the end of a one-way road with nowhere to go: the car stops
          dir = -dir;
        }
        next = vi + dir;
        if (next < 0 || next >= count(line)) break;
      } else if (steps > 0) {
        // a junction in the middle of a line: sometimes turn into the crossing street
        const here = this.nodes.get(keyOf(line.pts[vi * 2]!, line.pts[vi * 2 + 1]!));
        if (here && here.length > 1 && r() < 0.4 && turn()) next = vi + dir;
      }
      const x = line.pts[next * 2]!, y = line.pts[next * 2 + 1]!;
      const px = pts[pts.length - 2]!, py = pts[pts.length - 1]!;
      const d = Math.hypot(x - px, y - py) * mpu;
      vi = next;
      if (d < 0.01) continue;
      pts.push(x, y);
      total += d;
      cum.push(total);
      sides.push(driving ? (line.o !== 0 ? 0 : 2.2) : side);
    }
    return cum.length >= 2 ? { pts, cum, sides } : null;
  }
}

// The point `along` metres down a path, moved sideways onto the pavement (plus `sway` metres).
function place(p: Path, along: number, mpu: number, sway: number): { x: number; y: number; heading: number } {
  const total = p.cum[p.cum.length - 1]!;
  const want = Math.max(0, Math.min(total, along));
  let k = 1;
  while (k < p.cum.length - 1 && p.cum[k]! < want) k++;
  const a = p.cum[k - 1]!, b = p.cum[k]!, t = b > a ? (want - a) / (b - a) : 1;
  const i = (k - 1) * 2;
  const x0 = p.pts[i]!, y0 = p.pts[i + 1]!, x1 = p.pts[i + 2]!, y1 = p.pts[i + 3]!;
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy) || 1;
  const off = ((p.sides[k - 1] ?? 0) + sway) / mpu;
  // right of the direction of travel, with y down: (-dy, dx)
  return { x: x0 + dx * t + (-dy / len) * off, y: y0 + dy * t + (dx / len) * off, heading: Math.atan2(dy, dx) };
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
  if (p.kind === "walker" || p.kind === "police") {
    const r = Math.max(2.2, size * 0.5);
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, Math.PI * 2);
    ctx.fillStyle = p.kind === "police" ? "#3b6bd6" : MOOD_COLOUR[p.mood];
    ctx.fill();
    ctx.lineWidth = Math.max(1, r * 0.35);
    ctx.strokeStyle = p.kind === "police" ? "#e9edf2" : "rgba(10, 12, 15, 0.8)";
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.translate(sx, sy);
  ctx.rotate(p.heading);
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
    ctx.fillStyle = "#d63b3b";
    ctx.fillRect(-l * 0.06, -w * 0.42, l * 0.1, w * 0.4);
    ctx.fillStyle = "#3b6bd6";
    ctx.fillRect(-l * 0.06, w * 0.02, l * 0.1, w * 0.4);
  }
  ctx.restore();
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
