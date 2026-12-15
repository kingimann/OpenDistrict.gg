// The walk as a mini-game (server: migration 075): while the player walks somewhere, a pop-up shows the walk in 2.5D,
// a street drawn from shapes (no pictures of real places) that is different every trip: the neighbourhood's look, the
// weather, day or night (the player's own clock), the shops and what happens on the way all come from the trip. The
// character walks at the trip's real pace (the server's timing: the game neither speeds it nor slows it); the player
// taps the pavement (or presses ← →) to step between the wall side and the kerb, and taps what comes up: coins,
// dropped cash, a lost wallet to hand in, a tourist who needs directions, a dog to pet (the server checks each and
// pays it: POST /api/travel/claim), and dodges puddles and road works. (Bikes and umbrellas wait for their own art.)
import { P, setView, box, poly, shade, disc, cyl, leaves, line, ft, fy, spritesFor, type Thing } from "./interior.js";
import type { KianLook, Sprites } from "./kian.js";
import * as Art from "./streetart.js";
import { loadObjects, drawObject, objectDef, preloadObjects } from "./objects.js";

export interface WalkHooks {
  get<T>(path: string): Promise<T>;
  post<T>(path: string, body: unknown): Promise<T>;
  look(): KianLook;
  onCash(cash: number): void;
  message(err: unknown): string;
}
interface WalkEvent { i: number; kind: string; at: number; side: "left" | "right"; amount: number }
interface Walk {
  trip: number | null; mode: string; to: string; length: number; departAt: string; arriveAt: string; now: string;
  style: number; weather: "clear" | "rain" | "fog"; seed: number; streets: string[]; events: WalkEvent[]; claimed: number[];
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
// a seeded random stream (the same street every time the same trip is shown)
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// six neighbourhoods: their buildings, colours, what is on the pavement
const STYLES = [
  { name: "Brick terraces", walls: ["#8c4a3a", "#9a5844", "#7d3f33", "#a3664c"], trim: "#e8dcc8", h: [2.4, 3.6], pave: ["#b9b2a6", "#aaa398"], trees: 0.5, shops: 0.55, gap: 0 },
  { name: "Downtown", walls: ["#5d6b7c", "#748294", "#3f4a58", "#8a96a3"], trim: "#c9d4de", h: [4.5, 7.5], pave: ["#c4c4c0", "#b4b4b0"], trees: 0.2, shops: 0.8, gap: 0 },
  { name: "Pastel high street", walls: ["#e4b8a6", "#b8d4c4", "#e8d49a", "#b9c6e4", "#d8b4d4"], trim: "#fbf6ee", h: [2.2, 3.2], pave: ["#d8d0c0", "#ccc4b4"], trees: 0.35, shops: 0.9, gap: 0 },
  { name: "Old warehouses", walls: ["#6e6258", "#7d6a52", "#5c5650", "#8a7a60"], trim: "#3a3632", h: [2.6, 4.2], pave: ["#8e8a84", "#807c76"], trees: 0.15, shops: 0.25, gap: 0.15 },
  { name: "Leafy suburb", walls: ["#e8e0d0", "#d4c4a8", "#c8d8e0", "#e0ccc0"], trim: "#ffffff", h: [1.6, 2.4], pave: ["#c8c4b8", "#bcb8ac"], trees: 0.9, shops: 0.1, gap: 0.5 },
  { name: "Old town", walls: ["#c9a46a", "#b88a5a", "#d4b88a", "#a8784e"], trim: "#5a3a24", h: [2.6, 3.8], pave: ["#9c8e7c", "#8e8270"], trees: 0.3, shops: 0.6, gap: 0 },
];
const AWNINGS = ["#b33a3a", "#2f6b4a", "#2c4a6e", "#c9a84a", "#6a3d7a", "#d07a2a"];
const SHOP_WORDS = [["Corner", "Little", "Sunny", "Green", "Golden", "Blue", "Old", "Market", "Harbour", "Maple"],
  ["Bakery", "Books", "Grocer", "Café", "Barber", "Florist", "Deli", "Hardware", "Laundry", "Records", "Pharmacy", "Tailor"]];
const DOG_COLS = ["#b07a44", "#2a2420", "#e8dcc0", "#8a5a30", "#c9a46a", "#6a6a6a"];
const CAR_COLS = ["#c0392b", "#2c3e50", "#ecf0f1", "#27ae60", "#f1c40f", "#8e44ad", "#7f8c8d", "#d35400", "#1f6fb2"];

// the street's layout across (y): buildings behind, the pavement (the player's two lanes), the kerb, the road
const Y_WALL = 2.2, LANE: Record<"left" | "right", number> = { left: 2.85, right: 3.75 }, Y_KERB = 4.3, Y_ROAD0 = 4.45, Y_ROAD1 = 8.2;

// Depth order for things with footprints (see the frame): a topological sort of "stands behind", only between things
// whose screen spans overlap; otherwise nearer (x + y) is later.
function depthOrder<T extends { x0: number; x1: number; y0: number; y1: number }>(items: T[]): T[] {
  const n = items.length;
  const key = items.map((t) => t.x0 + t.x1 + t.y0 + t.y1);
  const behind = (a: T, b: T): boolean => a.x1 <= b.x0 + 1e-6 || a.y1 <= b.y0 + 1e-6;
  const sx0 = items.map((t) => t.x0 - t.y1), sx1 = items.map((t) => t.x1 - t.y0);
  const after: number[][] = items.map(() => []), need = new Array<number>(n).fill(0);
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    if (sx1[i]! < sx0[j]! || sx1[j]! < sx0[i]!) continue;   // apart on the screen: no matter
    const ib = behind(items[i]!, items[j]!), jb = behind(items[j]!, items[i]!);
    if (ib && !jb) { after[i]!.push(j); need[j]!++; }
    else if (jb && !ib) { after[j]!.push(i); need[i]!++; }
  }
  const out: T[] = [], done = new Array<boolean>(n).fill(false);
  for (let step = 0; step < n; step++) {
    let pick = -1;
    for (let i = 0; i < n; i++) if (!done[i] && need[i] === 0 && (pick < 0 || key[i]! < key[pick]!)) pick = i;
    if (pick < 0) { for (let i = 0; i < n; i++) if (!done[i] && (pick < 0 || key[i]! < key[pick]!)) pick = i; }   // a cycle: nearest-later
    done[pick] = true; out.push(items[pick]!);
    for (const j of after[pick]!) need[j]!--;
  }
  return out;
}

let open: { close(): void; trip: number } | null = null;
export const walkOpen = (): number | null => open?.trip ?? null;
export function closeWalk(): void { open?.close(); }

export async function openWalk(h: WalkHooks): Promise<void> {
  closeWalk();
  let w: Walk;
  try {
    w = await h.get<Walk>("/api/travel/walk");
  } catch (err) {
    return;
  }
  if (!w.trip) return;
  injectStyles();
  // the asset library's pictures (objects.ts): drawn where loaded; the drawn stand-ins until then
  await loadObjects().catch(() => undefined);
  preloadObjects("street");
  const recv = performance.now();
  const depart = recv + (Date.parse(w.departAt) - Date.parse(w.now)), arrive = recv + (Date.parse(w.arriveAt) - Date.parse(w.now));
  const progress = (): number => Math.max(0, Math.min(1, (performance.now() - depart) / Math.max(1, arrive - depart)));

  // ---- the pop-up
  const root = document.createElement("div");
  root.id = "walkgame";
  root.innerHTML = `<div class="wg-box" role="dialog" aria-label="Walking">
    <div class="wg-head"><div class="wg-title"><b>${w.mode === "walk" ? "Walking" : "On the way"} to ${esc(w.to)}</b><small id="wg-sub"></small></div>
      <div class="wg-score" id="wg-score"></div>
      <button type="button" class="wg-x" id="wg-close" aria-label="Close" title="Close (you keep walking)">×</button></div>
    <div class="wg-stage" id="wg-stage"><div class="wg-sign" id="wg-sign"></div><div class="wg-toast" id="wg-toast"></div></div>
    <div class="wg-foot"><div class="wg-bar"><i id="wg-bar"></i></div><small>Tap the pavement or press ← → to change side · tap things to pick them up</small></div>
  </div>`;
  document.body.appendChild(root);
  const stage = root.querySelector<HTMLElement>("#wg-stage")!;
  const cv = document.createElement("canvas");
  stage.prepend(cv);
  const ctx = cv.getContext("2d")!;
  const style = STYLES[w.style % STYLES.length]!;
  const R = rng(w.seed);
  const hour = new Date().getHours();
  const night = hour < 6 || hour >= 20, dusk = !night && (hour >= 18 || hour < 7);
  const L = Math.max(40, Math.min(220, w.length / 10));   // the street's length in tiles
  const xOf = (p: number): number => 3 + p * (L - 6);

  // ---- the street, made once from the trip's seed
  interface Bld { x: number; w: number; h: number; col: string; shop: string | null; awning: string; lit: boolean[] }
  const blds: Bld[] = [];
  for (let x = -16; x < L + 16;) {
    if (R() < style.gap) { x += 1 + R() * 1.5; continue; }   // a gap (a garden, a yard)
    const bw = 2 + Math.floor(R() * 3), bh = style.h[0]! + R() * (style.h[1]! - style.h[0]!);
    const shop = R() < style.shops ? `${SHOP_WORDS[0]![Math.floor(R() * 10)]!} ${SHOP_WORDS[1]![Math.floor(R() * 12)]!}` : null;
    blds.push({ x, w: bw - 0.08, h: bh, col: style.walls[Math.floor(R() * style.walls.length)]!, shop, awning: AWNINGS[Math.floor(R() * AWNINGS.length)]!,
      lit: Array.from({ length: 40 }, () => R() < 0.55) });
    x += bw;
  }
  interface Prop { x: number; y: number; kind: "lamp" | "tree" | "bin" | "hydrant" | "bench" | "meter" | "stop" | "booth" | "news" | "rack" | "signpost" | "planter" | "tlight" | "stopsign" | "oneway" | "cat"; seed: number }
  const props: Prop[] = [];
  for (let x = -14; x < L + 14; x += 6) props.push({ x: x + R(), y: 4.05, kind: "lamp", seed: 0 });
  for (let x = -12; x < L + 12; x += 2.5 + R() * 4) {
    const r = R();
    if (r < style.trees * 0.6) props.push({ x, y: 4.0, kind: "tree", seed: Math.floor(R() * 100) });
    else if (r < style.trees * 0.6 + 0.12) props.push({ x, y: 4.05, kind: "bin", seed: 0 });
    else if (r < style.trees * 0.6 + 0.2) props.push({ x, y: 4.05, kind: "hydrant", seed: 0 });
    else if (r < style.trees * 0.6 + 0.26) props.push({ x, y: 2.45, kind: "bench", seed: 0 });
    else if (r < style.trees * 0.6 + 0.36 && style.shops > 0.3) props.push({ x, y: 4.1, kind: "meter", seed: 0 });
    else if (r < style.trees * 0.6 + 0.42) props.push({ x, y: 2.4, kind: R() < 0.5 ? "planter" : "news", seed: Math.floor(R() * 100) });
    else if (r < style.trees * 0.6 + 0.46) props.push({ x, y: 4.05, kind: "rack", seed: 0 });
  }
  // a bus stop, a phone booth, a street sign: one or two of each along the way
  for (let k = 0; k < Math.max(1, Math.floor(L / 60)); k++) {
    props.push({ x: 8 + R() * (L - 16), y: 3.95, kind: "stop", seed: 0 });
    props.push({ x: 8 + R() * (L - 16), y: 2.45, kind: "booth", seed: 0 });
  }
  for (let x = 12; x < L; x += 24 + R() * 10) props.push({ x, y: 4.1, kind: "signpost", seed: 0 });
  for (let k = 0; k < 2; k++) props.push({ x: 6 + R() * (L - 12), y: 4.12, kind: "oneway", seed: R() < 0.5 ? 1 : -1 });
  // cats on doorsteps and window ledges, now and then
  for (let k = 0; k < 1 + Math.floor(R() * 3); k++) props.push({ x: 4 + R() * (L - 8), y: 2.32, kind: "cat", seed: Math.floor(R() * 100) });
  // crossings over the road, manholes, cars parked along the kerb
  const crossings: number[] = [];
  for (let x = 10 + R() * 8; x < L + 10; x += 22 + R() * 14) crossings.push(x);
  // the crossings: traffic lights downtown and on busy streets, stop signs on quiet ones
  const lights = style.shops >= 0.5;
  for (const cx of crossings) {
    props.push({ x: cx - 1.4, y: 4.15, kind: lights ? "tlight" : "stopsign", seed: 0 });
    props.push({ x: cx + 1.4, y: Y_ROAD1 + 0.25, kind: lights ? "tlight" : "stopsign", seed: 1 });
  }
  const manholes: Array<[number, number]> = [];
  for (let x = -10; x < L + 10; x += 5 + R() * 9) manholes.push([x, 5.2 + R() * 2.6]);
  interface Parked { x: number; col: string; kind: "car" | "van" | "taxi" }
  const parked: Parked[] = [];
  for (let x = -12; x < L + 12; x += 3 + R() * 3) {
    if (crossings.some((c) => Math.abs(c - x) < 2.5) || R() < 0.6) continue;
    parked.push({ x, col: CAR_COLS[Math.floor(R() * CAR_COLS.length)]!, kind: R() < 0.15 ? "van" : R() < 0.08 ? "taxi" : "car" });
  }
  // what is on the roofs: tanks, air conditioners, chimneys; balconies and fire escapes on the fronts
  const roofs = new Map<number, Array<{ dx: number; kind: "tank" | "ac" | "chimney" }>>();
  const fronts = new Map<number, "balcony" | "escape" | null>();
  blds.forEach((b, k) => {
    const items: Array<{ dx: number; kind: "tank" | "ac" | "chimney" }> = [];
    const n = Math.floor(R() * 3);
    for (let q = 0; q < n; q++) {
      const kind = style.h[1]! > 4 ? (R() < 0.4 ? "tank" : "ac") : (R() < 0.6 ? "chimney" : "ac");
      items.push({ dx: 0.3 + R() * (b.w - 0.8), kind });
    }
    roofs.set(k, items);
    fronts.set(k, style.name === "Old warehouses" && R() < 0.5 ? "escape" : b.h > 3 && R() < 0.35 ? "balcony" : null);
  });
  // traffic: cars, taxis, vans, buses and bikes on the road
  interface Car { x: number; dir: 1 | -1; speed: number; col: string; bus: boolean; kind: "car" | "taxi" | "van" | "bus"; spr: number }
  const cars: Car[] = [];
  interface Ped { x: number; y: number; dir: 1 | -1; speed: number; spr: Sprites | null; walked: number; umbrella: string | null; sprK: number; dog: string | null }
  const peds: Ped[] = [];
  const pedSprites: Array<Sprites | null> = [null, null];
  void spritesFor({ body: 0 }).then((s) => { pedSprites[0] = s; }).catch(() => undefined);
  void spritesFor({ body: 1 }).then((s) => { pedSprites[1] = s; }).catch(() => undefined);
  let mySpr: Sprites | null = null;
  void spritesFor(h.look()).then((s) => { mySpr = s; }).catch(() => undefined);

  // ---- the events on the way (the server's), and the player
  interface Ev extends WalkEvent { x: number; y: number; done: boolean; hit: boolean; spr: number; flyAt: number }
  const claimed = new Set(w.claimed);
  const evs: Ev[] = w.events.filter((e) => e.kind !== "cyclist").map((e) => ({ ...e, x: xOf(e.at), y: LANE[e.side], done: claimed.has(e.i), hit: false, spr: e.i % 2, flyAt: 0 }));
  const me = { lane: "right" as "left" | "right", y: LANE.right, walked: 0, x: xOf(progress()) };
  let found = 0, items = 0, dodged = 0, bumps = 0, said = "", saidAt = 0, raf = 0, last = performance.now(), dpr = 1, alive = true, arrivedAt = 0;
  const say = (t: string): void => { said = t; saidAt = performance.now(); };
  const toast = (t: string, good = true): void => {
    const el = root.querySelector<HTMLElement>("#wg-toast")!;
    el.textContent = t; el.className = "wg-toast show" + (good ? "" : " bad");
    window.setTimeout(() => { el.className = "wg-toast"; }, 2600);
  };
  const score = (): void => {
    root.querySelector("#wg-score")!.innerHTML = `<span>Found <b>$${found}</b></span><span>Items <b>${items}</b></span><span>Dodged <b>${dodged}</b></span><span>Bumps <b>${bumps}</b></span>`;
  };
  score();
  const sub = root.querySelector<HTMLElement>("#wg-sub")!;
  sub.textContent = `${style.name} · ${night ? "night" : dusk ? "dusk" : "day"}${w.weather !== "clear" ? " · " + w.weather : ""}`;

  // ---- traffic and passers-by: made off screen ahead or behind, gone once far away
  function newCar(x: number): Car {
    const r = Math.random(), dir: 1 | -1 = 1;   // a one-way street (the art shows cars driving this way)
    const kind: Car["kind"] = r < 0.08 ? "bus" : r < 0.2 ? "taxi" : r < 0.32 ? "van" : "car";
    return { x, dir, speed: kind === "bus" ? 3 + Math.random() : 4 + Math.random() * 5,
      col: kind === "taxi" ? "#f2c230" : kind === "bus" ? "#c0392b" : CAR_COLS[Math.floor(Math.random() * CAR_COLS.length)]!,
      bus: kind === "bus", kind, spr: Math.floor(Math.random() * 2) };
  }
  function newPed(x: number): Ped {
    const dir: 1 | -1 = Math.random() < 0.6 ? -1 : 1;
    return { x, y: (Math.random() < 0.5 ? LANE.left - 0.15 : LANE.right + 0.2) + (Math.random() - 0.5) * 0.15, dir, speed: 0.8 + Math.random() * 0.7,
      spr: null, sprK: Math.floor(Math.random() * 2), walked: Math.random() * 3,
      umbrella: null,   // (umbrellas wait for their own art)
      dog: Math.random() < 0.18 ? DOG_COLS[Math.floor(Math.random() * DOG_COLS.length)]! : null };
  }
  function spawn(dt: number): void {
    const busy = style.shops * 1.0 + 0.25;
    if (Math.random() < dt * (0.9 + busy)) {
      const c = newCar(0); c.x = me.x + (c.dir > 0 ? -18 : 26);
      if (!cars.some((o) => o.spr % 2 === c.spr % 2 && Math.abs(o.x - c.x) < 4)) cars.push(c);   // room to come in
    }
    if (Math.random() < dt * busy) { const q = newPed(0); q.x = me.x + (q.dir < 0 ? 22 : -14); peds.push(q); }
  }
  for (let k = 0; k < 7; k++) { const c = newCar(me.x - 14 + k * 5.2 + Math.random()); cars.push(c); }
  for (let k = 0; k < Math.round(3 + style.shops * 6); k++) peds.push(newPed(me.x - 10 + Math.random() * 30));

  // ---- the camera
  let TW = 64, TH = 32, ZH = 34, W = 0, H = 0;
  function fit(): void {
    dpr = Math.min(2, window.devicePixelRatio || 1);
    W = stage.clientWidth; H = stage.clientHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    cv.style.width = W + "px"; cv.style.height = H + "px";
    const s = Math.max(0.55, Math.min(1.25, Math.min(W / 900, H / 520))) * (W < 500 ? 1.15 : 1);
    TW = 64 * s; TH = 32 * s; ZH = 34 * s;
  }
  fit();
  const ro = new ResizeObserver(fit);
  ro.observe(stage);
  // the screen point of the character stays a little left of the middle, so more of the way ahead shows
  const camera = (): void => {
    const cx = me.x + 2.5, cy = 4.6;
    setView(TW, TH, ZH, W * 0.5 - (cx - cy) * TW / 2, H * 0.62 - (cx + cy) * TH / 2);
  };

  // ---- input: tap a lane, tap a thing; the arrow keys
  const hits: Array<{ e: Ev; x: number; y: number; r: number }> = [];
  function tapAt(sx: number, sy: number): void {
    for (const hh of hits) {
      if (Math.hypot(sx - hh.x, sy - hh.y) < hh.r) { void use(hh.e); return; }
    }
    // a lane: from where the tap falls across the street
    const a = (sx - (W * 0.5 - ((me.x + 2.5) - 4.6) * TW / 2)) / (TW / 2), b = (sy - (H * 0.62 - ((me.x + 2.5) + 4.6) * TH / 2)) / (TH / 2);
    const y = (b - a) / 2;
    if (y > Y_WALL - 0.5 && y < Y_KERB + 0.6) setLane(y < (LANE.left + LANE.right) / 2 ? "left" : "right");
  }
  const setLane = (l: "left" | "right"): void => { me.lane = l; };
  cv.addEventListener("pointerdown", (e) => {
    const r = cv.getBoundingClientRect();
    tapAt(e.clientX - r.left, e.clientY - r.top);
  });
  const keys = (e: KeyboardEvent): void => {
    if (e.key === "Escape") { close(); return; }
    if (e.key === "ArrowLeft" || e.key === "ArrowUp" || e.key === "a" || e.key === "w") setLane("left");
    if (e.key === "ArrowRight" || e.key === "ArrowDown" || e.key === "d" || e.key === "s") setLane("right");
  };
  document.addEventListener("keydown", keys);

  // ---- using what comes up: the server says yes (and pays) or no
  const PAYS = new Set(["coin", "cash", "wallet", "tourist", "dog", "bin", "item"]);
  async function use(e: Ev): Promise<void> {
    if (e.done) return;
    if (!PAYS.has(e.kind)) {
      if (e.kind === "busker") say("♪ Nice tune! ♪");
      else if (e.kind === "pigeons") { e.flyAt = performance.now(); say("Shoo!"); }
      return;
    }
    if (Math.abs(e.x - me.x) > 3.2) { say(e.x > me.x ? "Not there yet…" : "Too far back now."); return; }
    setLane(e.side);
    try {
      if (e.kind === "bin") say("Let's have a look…");
      const r = await h.post<{ line: string; cash: number; item?: string | null }>("/api/travel/claim", { trip: w.trip, i: e.i });
      e.done = true;
      if (r.item) items++;
      if (e.kind !== "dog" && e.kind !== "bin" && e.kind !== "item") found += Number((r.line.match(/\$(\d+)/) ?? [])[1] ?? 0);
      h.onCash(r.cash);
      toast(r.line);
      say(e.kind === "dog" ? "Who's a good dog?" : e.kind === "tourist" ? "Two blocks that way!" : e.kind === "wallet" ? "I'll hand this in."
        : e.kind === "bin" ? (r.item ? "Score!" : "Yuck.") : "Lucky!");
      score();
    } catch (err) {
      toast(h.message(err), false);
      if (/already done/.test(h.message(err))) e.done = true;
    }
  }

  // ---- drawing
  const sx = (x: number, y: number, z = 0): [number, number] => P(x, y, z);
  function sky(): void {
    const g = ctx.createLinearGradient(0, 0, 0, H);
    if (night) { g.addColorStop(0, "#070b18"); g.addColorStop(1, "#141b2e"); }
    else if (dusk) { g.addColorStop(0, "#3b3a6a"); g.addColorStop(0.6, "#d4826a"); g.addColorStop(1, "#f0c48a"); }
    else if (w.weather === "rain") { g.addColorStop(0, "#5f6b78"); g.addColorStop(1, "#9aa4ae"); }
    else { g.addColorStop(0, "#6fa8dc"); g.addColorStop(1, "#cfe6f5"); }
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  }
  function ground(x0: number, x1: number): void {
    // the road, its lines, the kerb, the pavement in slabs, the far pavement
    ft(ctx, x0, -1.5, x1, Y_WALL, 0, night ? "#2c2e33" : shade(style.pave[1]!, -0.12));   // behind the pavement: yards between buildings
    ft(ctx, x0, Y_ROAD0, x1, Y_ROAD1, 0, night ? "#24262b" : "#3d4046");
    for (let x = Math.floor(x0); x < x1; x += 2) ft(ctx, x, 6.28, x + 1.1, 6.38, 0, "#e8e2c8");
    ft(ctx, x0, Y_ROAD1, x1, Y_ROAD1 + 1.4, 0, shade(style.pave[0]!, -0.08));
    // beyond the far pavement: a grass verge (leafy streets) or a paved square, out of the picture
    const verge = style.trees >= 0.3 ? (night ? "#1f3324" : "#5f8f4e") : (night ? "#2a2a2e" : shade(style.pave[1]!, -0.15));
    ft(ctx, x0, Y_ROAD1 + 1.4, x1, Y_ROAD1 + 30, 0, verge);
    if (style.trees >= 0.3) for (let x = Math.floor(x0); x < x1; x += 3) ft(ctx, x, Y_ROAD1 + 1.5, x + 2.6, Y_ROAD1 + 1.75, 0.01, night ? "#16261a" : "#4a7a3c");
    for (let x = Math.floor(x0); x < x1; x += 1.5) {   // a low railing along the far pavement
      line(ctx, [sx(x, Y_ROAD1 + 1.3, 0), sx(x, Y_ROAD1 + 1.3, 0.45)], "#3a3d42", 1.5);
    }
    line(ctx, [sx(x0, Y_ROAD1 + 1.3, 0.45), sx(x1, Y_ROAD1 + 1.3, 0.45)], "#3a3d42", 1.5);
    fy(ctx, Y_ROAD0, x0, x1, -0.12, 0, "#6d6d68");
    ft(ctx, x0, Y_KERB, x1, Y_ROAD0, 0, "#cfcac0");
    for (let x = Math.floor(x0); x < x1; x++) for (let j = 0; j < 2; j++) {
      ft(ctx, x + 0.02, Y_WALL + j * 1.05 + 0.02, x + 0.98, Y_WALL + j * 1.05 + 1.03, 0, style.pave[(x + j) & 1]!);
    }
    for (const c of crossings) if (c > x0 - 3 && c < x1 + 3) {
      for (let y = Y_ROAD0 + 0.2; y < Y_ROAD1 - 0.2; y += 0.55) ft(ctx, c - 1, y, c + 1, y + 0.3, 0.005, night ? "#9a9a92" : "#ecebe4");
    }
    for (const [mx, my] of manholes) if (mx > x0 && mx < x1) disc(ctx, mx, my, 0.004, 0.22, night ? "#1a1b1f" : "#2c2e33");
    if (night || dusk) for (const pp of props) if (pp.kind === "lamp" && pp.x > x0 - 2 && pp.x < x1 + 2) Art.lampPool(A(performance.now()), pp.x, pp.y);
    if (w.weather === "rain") {   // wet: a sheen on the pavement
      ft(ctx, x0, Y_WALL, x1, Y_KERB, 0, "rgba(160,190,220,.12)");
      ft(ctx, x0, Y_ROAD0, x1, Y_ROAD1, 0, "rgba(140,170,210,.10)");
    }
  }
  const BUILDINGS: Record<string, string[]> = {
    "Brick terraces": ["buildings.apartment", "buildings.storefront", "buildings.restaurant", "buildings.apartment"],
    "Downtown": ["buildings.office", "buildings.bank", "buildings.clinic", "buildings.office"],
    "Pastel high street": ["buildings.storefront", "buildings.restaurant", "buildings.storefront", "buildings.bank"],
    "Old warehouses": ["buildings.warehouse", "buildings.garage", "buildings.factory", "buildings.warehouse"],
    "Leafy suburb": ["buildings.apartment", "buildings.storefront", "buildings.clinic", "buildings.apartment"],
    "Old town": ["buildings.bank", "buildings.restaurant", "buildings.apartment", "buildings.storefront"],
  };
  function building(b: Bld, k0 = -1): void {
    const list = BUILDINGS[style.name] ?? BUILDINGS["Brick terraces"]!;
    const id = list[Math.abs(k0 * 7 + Math.floor(b.x)) % list.length]!;
    if (drawObject(ctx, id, b.x + b.w / 2, (Y_WALL - 0.02) / 2, { TW, TH, ZH }, { size: [b.w, Y_WALL - 0.02] })) return;
    const top = b.col;
    box(ctx, { x: b.x, y: 0, w: b.w, d: Y_WALL - 0.02, h: b.h, top: shade(top, -0.25), side: top, front: shade(top, -0.2) } as Thing);
    // a cornice, windows on the upper floors, the ground floor: a shop front with an awning, or a door
    fy(ctx, Y_WALL - 0.02, b.x, b.x + b.w, b.h - 0.16, b.h, style.trim);
    const floors = Math.max(1, Math.floor((b.h - 1.2) / 0.85));
    let k = 0;
    for (let f = 0; f < floors; f++) for (let c = 0; c < Math.max(1, Math.round(b.w / 0.9)); c++) {
      const wx = b.x + 0.25 + c * (b.w - 0.3) / Math.max(1, Math.round(b.w / 0.9));
      const z = 1.35 + f * 0.85;
      const lit = night || dusk ? b.lit[k++ % 40] : false;
      fy(ctx, Y_WALL - 0.01, wx, wx + 0.42, z, z + 0.55, lit ? "#f4d68a" : night ? "#1c2333" : "#9cc0d8");
      fy(ctx, Y_WALL - 0.01, wx - 0.03, wx + 0.45, z - 0.05, z, style.trim);
    }
    const front = fronts.get(k0) ?? null;
    if (front === "balcony") for (let f = 1; f < floors; f += 2) {
      const z = 1.3 + f * 0.85;
      box(ctx, { x: b.x + 0.3, y: Y_WALL - 0.02, w: b.w - 0.6, d: 0.35, h: 0.05, z, top: style.trim } as Thing);
      for (let q = b.x + 0.35; q < b.x + b.w - 0.3; q += 0.18) line(ctx, [sx(q, Y_WALL + 0.32, z), sx(q, Y_WALL + 0.32, z + 0.35)], "#3a3632", 1);
      line(ctx, [sx(b.x + 0.3, Y_WALL + 0.32, z + 0.35), sx(b.x + b.w - 0.3, Y_WALL + 0.32, z + 0.35)], "#3a3632", 1.5);
    }
    if (front === "escape") for (let f = 1; f < floors + 1; f++) {
      const z = 1.1 + f * 0.85, ex0 = b.x + b.w * 0.55;
      ft(ctx, ex0, Y_WALL, ex0 + 0.9, Y_WALL + 0.3, z, "#2a2a2c");
      line(ctx, [sx(ex0 + (f % 2 ? 0.1 : 0.8), Y_WALL + 0.15, z), sx(ex0 + (f % 2 ? 0.8 : 0.1), Y_WALL + 0.15, z - 0.85)], "#2a2a2c", 1.5);
    }
    for (const it of roofs.get(k0) ?? []) {
      if (it.kind === "tank") { cyl(ctx, b.x + it.dx, 0.9, 0.3, b.h, b.h + 0.7, "#8a6a4a"); for (const lx of [-0.2, 0.2]) line(ctx, [sx(b.x + it.dx + lx, 0.9, b.h), sx(b.x + it.dx + lx, 0.9, b.h - 0.01)], "#333", 1); }
      else if (it.kind === "ac") box(ctx, { x: b.x + it.dx, y: 0.6, w: 0.45, d: 0.45, h: 0.3, z: b.h, top: "#c4c8cc" } as Thing);
      else box(ctx, { x: b.x + it.dx, y: 0.5, w: 0.25, d: 0.25, h: 0.55, z: b.h, top: shade(b.col, -0.3), side: shade(b.col, -0.1), front: shade(b.col, -0.35) } as Thing);
    }
    if (b.shop) {
      fy(ctx, Y_WALL - 0.01, b.x + 0.15, b.x + b.w - 0.15, 0.1, 0.95, night ? "#f0d9a0" : "#b8d4e4");
      fy(ctx, Y_WALL - 0.01, b.x + b.w * 0.42, b.x + b.w * 0.58, 0, 0.95, shade(b.col, -0.45));
      // the awning, stripes and all, leaning over the pavement
      const a0 = sx(b.x + 0.05, Y_WALL, 1.15), a1 = sx(b.x + b.w - 0.05, Y_WALL, 1.15), a2 = sx(b.x + b.w - 0.05, Y_WALL + 0.5, 0.95), a3 = sx(b.x + 0.05, Y_WALL + 0.5, 0.95);
      poly(ctx, [a0, a1, a2, a3]); ctx.fillStyle = b.awning; ctx.fill();
      for (let s = 0; s < b.w; s += 0.5) {
        poly(ctx, [sx(b.x + s, Y_WALL, 1.15), sx(b.x + s + 0.25, Y_WALL, 1.15), sx(b.x + s + 0.25, Y_WALL + 0.5, 0.95), sx(b.x + s, Y_WALL + 0.5, 0.95)]);
        ctx.fillStyle = "rgba(255,255,255,.22)"; ctx.fill();
      }
      // the shop's name over the door
      const [nx, ny] = sx(b.x + b.w / 2, Y_WALL - 0.01, 1.32);
      ctx.save(); ctx.translate(nx, ny); ctx.transform(1, 0.5, 0, 1, 0, 0);
      ctx.font = `700 ${Math.max(8, TH * 0.28)}px Georgia, serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
      if (night || dusk) { ctx.restore(); Art.neon(A(performance.now()), b.x + b.w / 2, Y_WALL - 0.01, b.shop, b.awning); }
      else { ctx.fillStyle = "#2a2420"; ctx.fillText(b.shop, 0, 0); ctx.restore(); }
    } else {
      fy(ctx, Y_WALL - 0.01, b.x + b.w / 2 - 0.22, b.x + b.w / 2 + 0.22, 0, 0.9, shade(b.col, -0.5));
      fy(ctx, Y_WALL - 0.01, b.x + b.w / 2 - 0.3, b.x + b.w / 2 + 0.3, 0.9, 0.98, style.trim);
    }
  }
  const A = (now: number): Art.Art => ({ ctx, TW, TH, ZH, night, dusk, now });
  const lampKind: Art.LampKind = style.name === "Downtown" ? "modern" : style.name === "Brick terraces" || style.name === "Old town" || style.name === "Pastel high street" ? "classic" : "simple";
  const treeKind = (seed: number): Art.TreeKind => style.name === "Leafy suburb" ? (seed % 3 === 0 ? "blossom" : seed % 3 === 1 ? "pine" : "round")
    : style.name === "Pastel high street" && seed % 2 ? "blossom" : style.name === "Downtown" && seed % 3 === 0 ? "pine" : "round";
  // the road's lights: 9 s green, 2 s amber, 9 s red (the same for every crossing), and the pavement's opposite
  const roadLight = (now: number): "red" | "amber" | "green" => { const t = (now / 1000) % 20; return t < 9 ? "green" : t < 11 ? "amber" : "red"; };
  const PROP_ART: Partial<Record<Prop["kind"], (p: Prop) => string>> = {
    lamp: () => (lampKind === "classic" ? "props.double_lamp" : "props.streetlight"),
    tree: (p) => (treeKind(p.seed) === "pine" ? "props.pine" : p.seed % 3 === 0 ? "props.tree_small" : "props.tree"),
    bin: () => "props.trash_can", hydrant: () => "props.hydrant", tlight: () => "props.traffic_light",
    stopsign: () => "props.stop_sign", stop: () => "props.bus_shelter", news: () => "props.newspaper_box",
    planter: (p) => (p.seed % 2 ? "props.flower_planter" : "props.planter"), bench: () => "props.bench", rack: () => "props.bollards",
  };
  const propArt = (p: Prop): string | null => PROP_ART[p.kind]?.(p) ?? null;
  function prop(p: Prop, now: number): void {
    const art = propArt(p);
    if (art && drawObject(ctx, art, p.x, p.y, { TW, TH, ZH })) return;
    if (p.kind === "tlight") { Art.trafficLight(A(now), p.x, p.y, roadLight(now)); return; }
    if (p.kind === "stopsign") { Art.stopSign(A(now), p.x, p.y); return; }
    if (p.kind === "oneway") { Art.oneWay(A(now), p.x, p.y, p.seed); return; }
    if (p.kind === "cat") { Art.cat(A(now), p.x, p.y, 0.02, ["#2a2420", "#d08a3a", "#8a8a8a", "#f2ede0"][p.seed % 4]!, now / 1000 + p.seed, p.seed % 2 ? 1 : -1); return; }
    if (p.kind === "signpost") {
      const f = Math.max(0, Math.min(0.999, (p.x - 3) / (L - 6)));
      const nm = w.streets.length ? w.streets[Math.floor(f * w.streets.length)]! : "";
      if (nm) { Art.nameSign(A(now), p.x, p.y, nm); return; }
    }
    if (p.kind === "lamp") { Art.lamp(A(now), p.x, p.y, lampKind); return; }
    if (p.kind === "tree") { Art.tree(A(now), p.x, p.y, treeKind(p.seed), p.seed, style.name === "Old warehouses" ? "#6a7a4a" : "#3f8a4a"); return; }
    if (p.kind === "bin") {
      cyl(ctx, p.x, p.y, 0.15, 0, 0.5, "#3d5a40");
    } else if (p.kind === "hydrant") {
      cyl(ctx, p.x, p.y, 0.08, 0, 0.35, "#c0392b"); disc(ctx, p.x, p.y, 0.38, 0.09, "#e05a4a");
    } else if (p.kind === "meter") {
      cyl(ctx, p.x, p.y, 0.03, 0, 0.75, "#555b62"); box(ctx, { x: p.x - 0.07, y: p.y - 0.05, w: 0.14, d: 0.1, h: 0.2, z: 0.75, top: "#9aa4ae" } as Thing);
    } else if (p.kind === "rack") {
      for (let k = 0; k < 3; k++) line(ctx, [sx(p.x - 0.4 + k * 0.4, p.y, 0), sx(p.x - 0.4 + k * 0.4, p.y, 0.4), sx(p.x - 0.4 + k * 0.4, p.y + 0.25, 0.4), sx(p.x - 0.4 + k * 0.4, p.y + 0.25, 0)], "#6d7378", 2);
    } else if (p.kind === "planter") {
      box(ctx, { x: p.x - 0.35, y: p.y - 0.15, w: 0.7, d: 0.3, h: 0.35, top: "#6b4a30" } as Thing);
      leaves(ctx, p.x, p.y, 0.5, 0.35, "#4f9a4a", p.seed);
    } else if (p.kind === "news") {
      box(ctx, { x: p.x - 0.18, y: p.y - 0.15, w: 0.36, d: 0.3, h: 0.7, top: AWNINGS[p.seed % AWNINGS.length]! } as Thing);
      fy(ctx, p.y + 0.15, p.x - 0.12, p.x + 0.12, 0.45, 0.62, "#f2ede0");
    } else if (p.kind === "booth") {
      box(ctx, { x: p.x - 0.3, y: p.y - 0.3, w: 0.6, d: 0.6, h: 1.9, top: "#b33a3a", side: "#9c2f2f", front: "#862828" } as Thing);
      fy(ctx, p.y + 0.3, p.x - 0.22, p.x + 0.22, 0.3, 1.55, night ? "#f0e0a8" : "#bcd6e6");
    } else if (p.kind === "stop") {
      // a bus shelter: a glass back, a roof, a bench and the stop's sign
      box(ctx, { x: p.x - 1.2, y: p.y - 0.55, w: 2.4, d: 0.05, h: 1.6, top: "#bfe3f5", glass: true, solid: false } as Thing);
      box(ctx, { x: p.x - 1.3, y: p.y - 0.65, w: 2.6, d: 0.8, h: 0.08, z: 1.6, top: "#3a4048" } as Thing);
      box(ctx, { x: p.x - 0.8, y: p.y - 0.45, w: 1.6, d: 0.25, h: 0.06, z: 0.4, top: "#6d7378" } as Thing);
      cyl(ctx, p.x + 1.5, p.y + 0.1, 0.03, 0, 2, "#3a4048");
      const [bx, by] = sx(p.x + 1.5, p.y + 0.1, 2.05);
      ctx.fillStyle = "#2f7fd0"; ctx.beginPath(); ctx.arc(bx, by, TW * 0.1, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = "#fff"; ctx.font = `700 ${Math.max(7, TH * 0.24)}px system-ui`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("BUS", bx, by);
    } else if (p.kind === "signpost") {
      cyl(ctx, p.x, p.y, 0.03, 0, 1.9, "#3a3d42");
      const [bx, by] = sx(p.x, p.y, 1.9);
      ctx.fillStyle = "#1f5f3a"; ctx.fillRect(bx - TW * 0.32, by - TH * 0.22, TW * 0.64, TH * 0.3);
      ctx.strokeStyle = "#e8efe8"; ctx.lineWidth = 1; ctx.strokeRect(bx - TW * 0.32, by - TH * 0.22, TW * 0.64, TH * 0.3);
    } else {
      box(ctx, { x: p.x - 0.5, y: p.y - 0.1, w: 1, d: 0.3, h: 0.08, z: 0.32, top: "#7a5234" } as Thing);
      box(ctx, { x: p.x - 0.5, y: p.y - 0.12, w: 1, d: 0.05, h: 0.35, z: 0.4, top: "#6b4a30" } as Thing);
    }
    void now;
  }
  function person(x: number, y: number, s: Sprites | null, walking: boolean, side: number, walked: number, now: number, scale = 1): void {
    const [px, py] = sx(x, y);
    ctx.fillStyle = "rgba(0,0,0,.25)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.2, TH * 0.2, 0, 0, Math.PI * 2); ctx.fill();
    if (!s) return;
    const set = walking ? s.walk[side]! : s.idle[side]!;
    const f = walking ? Math.floor(walked / 0.16) % set.length : Math.floor(now / 1000 * s.idleFps) % set.length;
    const img = set[f] ?? s.still[side]!;
    const hh = ZH * 1.95 * scale, ww = hh * s.w / s.h;
    ctx.drawImage(img, px - ww / 2, py - hh + TH * 0.06, ww, hh);
  }
  function eventArt(e: Ev, now: number): void {
    const [ex, ey] = sx(e.x, e.y);
    const near = !e.done && PAYS.has(e.kind) && Math.abs(e.x - me.x) < 3.2;
    let hitY = ey - TH * 0.3, r = TW * 0.45;
    if (e.kind === "coin" && !e.done) {
      for (let k = 0; k < 3; k++) disc(ctx, e.x + k * 0.12 - 0.12, e.y + (k % 2) * 0.1, 0.01, 0.09, "#d9b23a");
      const gl = (Math.sin(now / 200 + e.i) + 1) / 2;
      ctx.fillStyle = `rgba(255,250,200,${0.4 + gl * 0.6})`; ctx.beginPath(); ctx.arc(ex, ey - TH * 0.15, 2 + gl * 3, 0, Math.PI * 2); ctx.fill();
    } else if (e.kind === "cash" && !e.done) {
      ft(ctx, e.x - 0.18, e.y - 0.1, e.x + 0.18, e.y + 0.1, 0.01, "#5fa85f");
      ft(ctx, e.x - 0.08, e.y - 0.05, e.x + 0.08, e.y + 0.05, 0.012, "#8fd08f");
    } else if (e.kind === "bin" && drawObject(ctx, "props.dumpster", e.x, e.y, { TW, TH, ZH }, { alpha: e.done ? 0.8 : 1 })) {
      hitY = ey - ZH * 0.5;
      if (!e.done && Math.abs(e.x - me.x) < 5) bubble(ex, ey - ZH * 1.6, "Search");
    } else if (e.kind === "bin") {
      // a big wheelie bin by the wall: lid open once searched
      box(ctx, { x: e.x - 0.28, y: e.y - 0.22, w: 0.56, d: 0.44, h: 0.85, top: "#2f5a3a", side: "#3d6b48", front: "#2a4f33" } as Thing);
      if (e.done) box(ctx, { x: e.x - 0.3, y: e.y - 0.3, w: 0.6, d: 0.1, h: 0.45, z: 0.85, top: "#244a2e" } as Thing);
      else box(ctx, { x: e.x - 0.3, y: e.y - 0.24, w: 0.6, d: 0.48, h: 0.06, z: 0.85, top: "#244a2e" } as Thing);
      for (const dx of [-0.35, 0.32]) { const [gx, gy] = sx(e.x + dx, e.y + 0.25); ctx.fillStyle = "#d8d0b8"; ctx.beginPath(); ctx.ellipse(gx, gy, TW * 0.07, TH * 0.05, 0.3, 0, Math.PI * 2); ctx.fill(); }
      hitY = ey - ZH * 0.5;
      if (!e.done && Math.abs(e.x - me.x) < 5) bubble(ex, ey - ZH * 1.4, "Search");
    } else if (e.kind === "item" && !e.done) {
      // a paper bag or a little box someone dropped, with a glint
      box(ctx, { x: e.x - 0.14, y: e.y - 0.1, w: 0.28, d: 0.2, h: 0.24, top: "#c9a46a", side: "#b88a5a", front: "#a8784e" } as Thing);
      const gl = (Math.sin(now / 180 + e.i * 2) + 1) / 2;
      ctx.fillStyle = `rgba(255,255,220,${0.3 + gl * 0.7})`;
      const [gx, gy] = sx(e.x + 0.1, e.y, 0.3);
      ctx.beginPath(); ctx.moveTo(gx, gy - 6); ctx.lineTo(gx + 1.5, gy - 1.5); ctx.lineTo(gx + 6, gy); ctx.lineTo(gx + 1.5, gy + 1.5); ctx.lineTo(gx, gy + 6);
      ctx.lineTo(gx - 1.5, gy + 1.5); ctx.lineTo(gx - 6, gy); ctx.lineTo(gx - 1.5, gy - 1.5); ctx.fill();
    } else if (e.kind === "wallet" && !e.done) {
      box(ctx, { x: e.x - 0.15, y: e.y - 0.1, w: 0.3, d: 0.2, h: 0.06, top: "#6b3f24" } as Thing);
    } else if (e.kind === "tourist" || e.kind === "busker") {
      person(e.x, e.y + 0.1, pedSprites[e.spr] ?? null, false, 1, 0, now);
      hitY = ey - ZH; r = TW * 0.6;
      if (e.kind === "tourist" && !e.done) {
        const [mx, my] = sx(e.x - 0.25, e.y, 1.25);
        ctx.fillStyle = "#f4ecd0"; ctx.fillRect(mx - TW * 0.12, my - TH * 0.18, TW * 0.24, TH * 0.3);
        ctx.strokeStyle = "#7aa36a"; ctx.lineWidth = 1; ctx.strokeRect(mx - TW * 0.12, my - TH * 0.18, TW * 0.24, TH * 0.3);
        bubble(ex, ey - ZH * 2.2, "?");
      }
      if (e.kind === "busker") {
        disc(ctx, e.x + 0.45, e.y + 0.2, 0.01, 0.16, "#3a2a1c");
        const [gx, gy] = sx(e.x + 0.2, e.y + 0.1, 0.9);
        ctx.fillStyle = "#b8742a"; ctx.beginPath(); ctx.ellipse(gx, gy, TW * 0.09, TH * 0.16, 0.5, 0, Math.PI * 2); ctx.fill();
        if (Math.abs(e.x - me.x) < 5) { ctx.fillStyle = "#f2ead8"; ctx.font = `${Math.max(12, TH * 0.5)}px serif`; ctx.fillText(now % 1000 < 500 ? "♪" : "♫", ex + TW * 0.3, ey - ZH * 2 - (now % 1000) / 60); }
      }
    } else if (e.kind === "dog") {
      // a dog waiting by the wall with its lead tied to a post, wagging
      Art.dog(A(now), e.x, e.y, DOG_COLS[e.i % DOG_COLS.length]!, false, now / 1000, e.x > me.x ? -1 : 1, 1.15);
      const [bx, by] = sx(e.x, e.y, 0.4);
      hitY = by; if (!e.done) bubble(bx, by - TH * 1.1, "♥");
    } else if (e.kind === "puddle") {
      const [px, py] = sx(e.x, e.y);
      ctx.fillStyle = "rgba(90,130,170,.55)"; ctx.beginPath(); ctx.ellipse(px, py, TW * 0.5, TH * 0.32, 0, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "rgba(220,235,250,.5)"; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(px, py, TW * (0.2 + (now / 900 % 1) * 0.3), TH * (0.12 + (now / 900 % 1) * 0.18), 0, 0, Math.PI * 2); ctx.stroke();
    } else if (e.kind === "works" && drawObject(ctx, "props.barrier", e.x, e.y - 0.05, { TW, TH, ZH })) {
      drawObject(ctx, "props.cone", e.x - 0.75, e.y + 0.05, { TW, TH, ZH });
      drawObject(ctx, "props.cone", e.x + 0.75, e.y + 0.05, { TW, TH, ZH });
    } else if (e.kind === "works") {
      for (const dx of [-0.6, 0, 0.6]) {
        const [cx, cy] = sx(e.x + dx, e.y);
        ctx.fillStyle = "#e8692a"; ctx.beginPath(); ctx.moveTo(cx, cy - ZH * 0.55); ctx.lineTo(cx + TW * 0.1, cy); ctx.lineTo(cx - TW * 0.1, cy); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.fillRect(cx - TW * 0.05, cy - ZH * 0.32, TW * 0.1, ZH * 0.07);
      }
      box(ctx, { x: e.x - 0.7, y: e.y - 0.04, w: 1.4, d: 0.08, h: 0.12, z: 0.45, top: "#f0c020", side: "#d0a010", front: "#b08a10" } as Thing);
    } else if (e.kind === "pigeons") {
      if (!e.flyAt && Math.abs(e.x - me.x) < 1.5) e.flyAt = now;
      const t = e.flyAt ? (now - e.flyAt) / 1000 : 0;
      for (let k = 0; k < 6; k++) {
        const ox = (k - 2.5) * 0.22, oy = (k % 3) * 0.14 - 0.14;
        Art.pigeon(A(now), e.x + ox + t * 1.8 * (k % 2 ? 1 : -0.6), e.y + oy - t * 0.6, t * (1.6 + k * 0.25), t ? now / 1000 + k : 0, k % 2 ? 1 : -1,
          !t && Math.sin(now / 300 + k * 1.7) > 0.6);
      }
    }
    if (near) {   // a ring: tap me
      ctx.strokeStyle = `rgba(232,207,122,${0.5 + 0.5 * Math.sin(now / 250)})`; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.ellipse(ex, ey, TW * 0.42, TH * 0.42, 0, 0, Math.PI * 2); ctx.stroke();
    }
    if (!e.done && (PAYS.has(e.kind) || e.kind === "busker" || e.kind === "pigeons")) hits.push({ e, x: ex, y: hitY, r });
  }
  // a vehicle on the road (moving) or parked at the kerb
  const CARS = ["vehicles.sedan", "vehicles.suv", "vehicles.pickup"];
  const carArt = (kind: string, spr: number, col: string): string =>
    kind === "taxi" ? "vehicles.taxi" : kind === "van" ? "vehicles.van" : kind === "bus" ? (spr ? "vehicles.box_truck" : "vehicles.ambulance")
      : CARS[(col.charCodeAt(2) + spr) % CARS.length]!;
  const carLen = (kind: string, spr: number, col: string): number => objectDef(carArt(kind, spr, col))?.footprint[0] ?? (kind === "bus" ? 3.4 : kind === "van" ? 2.1 : 1.75);
  function vehicle(x: number, y: number, dir: number, kind: string, col: string, moving: boolean, spr: number, now: number): void {
    const id = carArt(kind, spr, col), d = objectDef(id);
    if (d && dir > 0 && drawObject(ctx, id, x, y + d.footprint[1] / 2, { TW, TH, ZH })) {
      if ((night || dusk) && moving) {   // headlights ahead, at night
        const [hx, hy] = sx(x + d.footprint[0] / 2 + 0.3, y + 0.45, 0.1);
        const g = ctx.createRadialGradient(hx, hy, 0, hx, hy, TW * 1.2);
        g.addColorStop(0, "rgba(255,240,190,.4)"); g.addColorStop(1, "rgba(255,240,190,0)");
        ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(hx + TW * 0.5, hy + TH * 0.25, TW * 1.2, TH * 0.6, 0.45, 0, Math.PI * 2); ctx.fill();
      }
      return;
    }
    Art.vehicle(A(now), x, y, dir, kind as Art.VehicleKind, col, moving,
      kind === "bike" || kind === "moto" ? { s: pedSprites[spr] ?? null, phase: now / 1000 } : undefined);
  }
  function bubble(x: number, y: number, t: string): void {
    ctx.font = `700 ${Math.max(12, TH * 0.42)}px system-ui, sans-serif`;
    const w2 = ctx.measureText(t).width + 14, h2 = Math.max(20, TH * 0.62);
    ctx.fillStyle = "rgba(14,16,20,.88)"; ctx.beginPath(); ctx.roundRect(x - w2 / 2, y - h2, w2, h2, h2 / 2); ctx.fill();
    ctx.strokeStyle = "#c9a84a"; ctx.lineWidth = 1; ctx.stroke();
    ctx.fillStyle = "#f2ead8"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(t, x, y - h2 / 2 + 0.5);
  }
  function weather(now: number): void {
    if (w.weather === "rain") {
      ctx.strokeStyle = "rgba(200,215,235,.45)"; ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k < 140; k++) {
        const x = ((k * 97 + now * 0.35) % (W + 60)) - 30, y = ((k * 53 + now * 0.9) % (H + 40)) - 20;
        ctx.moveTo(x, y); ctx.lineTo(x - 4, y + 12);
      }
      ctx.stroke();
    } else if (w.weather === "fog") {
      const g = ctx.createLinearGradient(0, 0, 0, H);
      g.addColorStop(0, "rgba(220,224,230,.65)"); g.addColorStop(0.5, "rgba(220,224,230,.25)"); g.addColorStop(1, "rgba(220,224,230,.45)");
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }
    if (night) { ctx.fillStyle = "rgba(10,14,35,.28)"; ctx.fillRect(0, 0, W, H); }
  }

  function frame(now: number): void {
    if (!alive) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const p = progress();
    const nx = xOf(p);
    me.walked += Math.max(0, nx - me.x);
    me.x = nx;
    me.y += (LANE[me.lane] - me.y) * Math.min(1, dt * 9);
    // traffic and passers-by, made as the view moves along
    spawn(dt);
    // each car keeps its distance from the one ahead in its lane (slowing to its pace)
    for (const c of cars) {
      let gap = Infinity, ahead: Car | null = null;
      for (const o of cars) {
        if (o === c || o.dir !== c.dir || o.spr % 2 !== c.spr % 2) continue;   // the car ahead in the same lane
        const d = (o.x - c.x) * c.dir;
        if (d > 0 && d < gap) { gap = d; ahead = o; }
      }
      const need = (carLen(c.kind, c.spr, c.col) + (ahead ? carLen(ahead.kind, ahead.spr, ahead.col) : 0)) / 2 + 1.3;
      let v = ahead && gap < need + 1.5 ? Math.min(c.speed, gap < need ? 0 : ahead.speed) : c.speed;
      // at a red (or amber) light, stop before the crossing
      if (lights && roadLight(now) !== "green") for (const cx of crossings) {
        const stopAt = cx - c.dir * 1.6, d = (stopAt - c.x) * c.dir;
        if (d > 0 && d < 1.2 + (c.bus ? 1.7 : 0.9)) v = Math.min(v, Math.max(0, d - (c.bus ? 1.7 : 0.9)) * 2);
      }
      c.x += c.dir * v * dt;
    }
    for (const q of peds) { q.x += q.dir * q.speed * dt; q.walked += q.speed * dt; }
    for (let k = cars.length - 1; k >= 0; k--) if (Math.abs(cars[k]!.x - me.x) > 30) cars.splice(k, 1);
    for (let k = peds.length - 1; k >= 0; k--) if (peds[k]!.x < me.x - 16 || peds[k]!.x > me.x + 30) peds.splice(k, 1);
    // obstacles passed: in their lane or not
    for (const e of evs) {
      if (e.hit || e.done || !["puddle", "works"].includes(e.kind) || me.x < e.x) continue;
      e.hit = true;
      if (me.lane === e.side) { bumps++; say(e.kind === "puddle" ? "Splash!" : e.kind === "works" ? "Squeezed past…" : "Watch it!"); }
      else { dodged++; }
      score();
    }
    // missed: walked well past something to pick up
    for (const e of evs) if (!e.done && !e.hit && PAYS.has(e.kind) && me.x - e.x > 3.2) { e.hit = true; }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    camera();
    sky();
    const x0 = me.x - 18, x1 = me.x + 24;
    ground(x0, x1);
    // puddles first (on the ground), then everything standing, back to front
    hits.length = 0;
    for (const e of evs) if (e.kind === "puddle" && e.x > x0 && e.x < x1) eventArt(e, now);
    blds.forEach((b, k) => { if (b.x + b.w > x0 && b.x < x1) building(b, k); });
    // Everything standing, in depth order: each has its footprint on the ground (x0..x1 along, y0..y1 across); one is
    // drawn before another when it ends before the other begins in x or y (it stands behind), as in the rooms. Only
    // things whose pictures can overlap on the screen are compared; ties keep the nearer-is-later order.
    type It = { x0: number; x1: number; y0: number; y1: number; d: () => void };
    const items: It[] = [];
    const add = (x0: number, x1: number, y0: number, y1: number, d: () => void): void => { items.push({ x0, x1, y0, y1, d }); };
    for (const pp of props) if (pp.x > x0 - 2 && pp.x < x1 + 2) {
      const fp = propArt(pp) ? objectDef(propArt(pp)!)?.footprint : null;
      const [hw, hd] = fp ? [fp[0] / 2, fp[1] / 2] : pp.kind === "stop" ? [1.3, 0.4] : pp.kind === "bench" ? [0.5, 0.15] : pp.kind === "booth" ? [0.3, 0.3] : pp.kind === "planter" || pp.kind === "rack" ? [0.4, 0.15] : [0.1, 0.1];
      add(pp.x - hw, pp.x + hw, pp.y - hd, pp.y + hd, () => {
        // things in front of the character (a tree on the kerb) fade, so it is never hidden
        const fade = pp.y > me.y && Math.abs(pp.x - me.x) < 1.8 && (pp.kind === "tree" || pp.kind === "lamp" || pp.kind === "stop" || pp.kind === "tlight" || pp.kind === "signpost");
        if (fade) ctx.globalAlpha = 0.35;
        prop(pp, now);
        ctx.globalAlpha = 1;
      });
    }
    for (const e of evs) if (e.kind !== "puddle" && e.x > x0 - 2 && e.x < x1) {
      const hw = e.kind === "works" ? 0.9 : e.kind === "bin" ? 0.65 : e.kind === "pigeons" ? 0.6 : 0.22;
      add(e.x - hw, e.x + hw, e.y - 0.2, e.y + 0.2, () => eventArt(e, now));
    }
    for (const q of peds) {
      add(q.x - 0.18, q.x + 0.18, q.y - 0.18, q.y + 0.18, () => {
        person(q.x, q.y, pedSprites[q.sprK] ?? null, true, q.dir > 0 ? 0 : 1, q.walked, now);
        if (q.umbrella) {
          const [ux, uy] = sx(q.x, q.y, 2.15);
          ctx.fillStyle = q.umbrella; ctx.beginPath(); ctx.ellipse(ux, uy, TW * 0.34, TH * 0.3, 0, Math.PI, 0); ctx.fill();
          ctx.strokeStyle = shade(q.umbrella, -0.3); ctx.lineWidth = 1; ctx.stroke();
          line(ctx, [[ux, uy], sx(q.x, q.y, 1.3)], "#333", 1.2);
        }
      });
      if (q.dog) {   // walked on a lead, a little behind and toward the kerb
        const dx = q.x - q.dir * 0.55, dy = q.y + 0.28;
        add(dx - 0.25, dx + 0.25, dy - 0.1, dy + 0.1, () => {
          Art.dog(A(now), dx, dy, q.dog!, true, q.walked, q.dir, 0.85);
          const [cx, cy] = Art.dogCollar(A(now), dx, dy, q.dir, 0.85), [hx, hy] = sx(q.x, q.y + 0.05, 0.95);
          ctx.strokeStyle = "#c0392b"; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(hx, hy); ctx.quadraticCurveTo((hx + cx) / 2, Math.max(hy, cy) + 6, cx, cy); ctx.stroke();
        });
      }
    }
    for (const pc of parked) if (pc.x > x0 - 2 && pc.x < x1 + 2) {
      const len = carLen(pc.kind, 0, pc.col);
      add(pc.x - len / 2, pc.x + len / 2, 4.6, 5.45, () => vehicle(pc.x, 4.6, 1, pc.kind, pc.col, false, 0, now));
    }
    for (const c of cars) {
      const len = carLen(c.kind, c.spr, c.col), y = c.spr % 2 ? 7.15 : 5.75;   // both lanes one way
      add(c.x - len / 2, c.x + len / 2, y, y + 0.95, () => vehicle(c.x, y, c.dir, c.kind, c.col, true, c.spr, now));
    }
    add(me.x - 0.18, me.x + 0.18, me.y - 0.18, me.y + 0.18, () => {
      // the player: a gold ring at the feet and a marker overhead, so they stand out in a crowd
      const [mx, my] = sx(me.x, me.y);
      ctx.strokeStyle = "rgba(232,207,122,.9)"; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.ellipse(mx, my, TW * 0.3, TH * 0.3, 0, 0, Math.PI * 2); ctx.stroke();
      person(me.x, me.y, mySpr, p < 1, 0, me.walked, now);
      const [tx, ty] = sx(me.x, me.y, 2.15 + Math.sin(now / 300) * 0.05);
      ctx.fillStyle = "#e8cf7a"; ctx.beginPath(); ctx.moveTo(tx - 6, ty - 8); ctx.lineTo(tx + 6, ty - 8); ctx.lineTo(tx, ty); ctx.closePath(); ctx.fill();
    });
    for (const it of depthOrder(items)) it.d();
    weather(now);
    if (said && now - saidAt < 2200) { const [bx, by] = sx(me.x, me.y, 2.4); bubble(bx, by, said); }
    // the street sign and the bar
    const st = w.streets.length ? w.streets[Math.min(w.streets.length - 1, Math.floor(p * w.streets.length))]! : "";
    const sign = root.querySelector<HTMLElement>("#wg-sign")!;
    if (sign.textContent !== st) { sign.textContent = st; sign.hidden = !st; }
    root.querySelector<HTMLElement>("#wg-bar")!.style.width = (p * 100).toFixed(1) + "%";
    const left = Math.max(0, (arrive - now) / 1000);
    const line2 = left > 0 ? `${left >= 60 ? Math.ceil(left / 60) + " min" : Math.ceil(left) + " s"} to go` : "You're here!";
    if (!sub.dataset.left || sub.dataset.left !== line2) { sub.dataset.left = line2; sub.textContent = `${line2} · ${style.name} · ${night ? "night" : dusk ? "dusk" : "day"}${w.weather !== "clear" ? " · " + w.weather : ""}`; }
    // stage hooks for tests
    if (Math.floor(now / 400) !== Math.floor((now - dt * 1000) / 400)) {
      stage.dataset.events = JSON.stringify(hits.map((hh) => ({ i: hh.e.i, kind: hh.e.kind, x: Math.round(hh.x), y: Math.round(hh.y) })));
      stage.dataset.me = JSON.stringify({ x: +me.x.toFixed(2), lane: me.lane, p: +p.toFixed(3) });
    }
    if (p >= 1) {
      if (!arrivedAt) { arrivedAt = now; say("Made it!"); toast(`You arrived at ${w.to}.`); }
      else if (now - arrivedAt > 2500) { close(); return; }
    }
    raf = requestAnimationFrame(frame);
  }
  raf = requestAnimationFrame(frame);

  function close(): void {
    if (!alive) return;
    alive = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    document.removeEventListener("keydown", keys);
    root.remove();
    open = null;
  }
  root.querySelector("#wg-close")!.addEventListener("click", close);
  root.addEventListener("pointerdown", (e) => { if (e.target === root) close(); });
  open = { close, trip: w.trip };
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement("style");
  st.textContent = `
#walkgame { position: fixed; inset: 0; z-index: 28; display: grid; place-items: center; background: rgba(6, 8, 12, 0.45); animation: wgIn .2s ease-out; }
@keyframes wgIn { from { opacity: 0; } }
#walkgame .wg-box { width: min(1100px, 96vw); height: min(680px, 82vh); display: flex; flex-direction: column; background: #0f1217;
  border: 1px solid rgba(201,168,74,.55); border-radius: 18px; overflow: hidden; box-shadow: 0 24px 60px rgba(0,0,0,.55); }
#walkgame .wg-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px 10px 16px; background: linear-gradient(#171b22, #12151b);
  border-bottom: 1px solid rgba(255,255,255,.07); }
#walkgame .wg-title { flex: 1; min-width: 0; display: flex; flex-direction: column; }
#walkgame .wg-title b { color: #f2ead8; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#walkgame .wg-title small { color: #9a958a; font-size: 12px; }
#walkgame .wg-score { display: flex; gap: 6px; font-size: 12px; color: #b9b2a2; }
#walkgame .wg-score span { padding: 4px 9px; border-radius: 999px; background: rgba(255,255,255,.06); white-space: nowrap; }
#walkgame .wg-score b { color: #e8cf7a; }
#walkgame .wg-x { width: 34px; height: 34px; border-radius: 50%; border: 1px solid rgba(255,255,255,.12); background: rgba(255,255,255,.06);
  color: #eee; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
#walkgame .wg-stage { position: relative; flex: 1; min-height: 0; touch-action: none; }
#walkgame .wg-stage canvas { display: block; cursor: pointer; }
#walkgame .wg-sign { position: absolute; top: 12px; left: 12px; padding: 6px 12px; border-radius: 6px; background: #1f5f3a; color: #fff;
  font: 700 13px system-ui, sans-serif; border: 2px solid #e8efe8; box-shadow: 0 2px 8px rgba(0,0,0,.4); }
#walkgame .wg-sign[hidden] { display: none; }
#walkgame .wg-toast { position: absolute; left: 50%; bottom: 14px; transform: translate(-50%, 20px); opacity: 0; padding: 9px 16px;
  border-radius: 999px; background: rgba(20,23,29,.95); border: 1px solid #7fd39a; color: #c8f0d4; font-size: 14px; transition: .25s; pointer-events: none; }
#walkgame .wg-toast.show { opacity: 1; transform: translate(-50%, 0); }
#walkgame .wg-toast.bad { border-color: #ef8a7a; color: #f6c4ba; }
#walkgame .wg-foot { padding: 8px 14px 10px; display: flex; flex-direction: column; gap: 6px; border-top: 1px solid rgba(255,255,255,.07); }
#walkgame .wg-foot small { color: #8a857a; font-size: 12px; }
#walkgame .wg-bar { height: 6px; border-radius: 3px; background: rgba(255,255,255,.08); overflow: hidden; }
#walkgame .wg-bar i { display: block; height: 100%; background: linear-gradient(90deg, #c9a84a, #e8cf7a); }
@media (max-width: 640px) {
  #walkgame .wg-box { width: 98vw; height: 86vh; }
  #walkgame .wg-score { display: none; }
}`;
  document.head.appendChild(st);
}
