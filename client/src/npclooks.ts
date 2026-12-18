// People drawn with the wardrobe (client/art/outfit8, the OD Wardrobe pack: wardrobe.js, 1,168 catalogue pieces, 500 outfits).
// The player is drawn in it when they wear clothes the wardrobe has art for (found clothes carry their art ID in
// InvItem.look; older stock gear maps through wardrobeBridge.ts stockArt), and then the house's people in that scene
// are too (guards in a security uniform, police in theirs, the casino's staff in a house uniform, everyone else in
// clothes picked from the catalogue, the same for the same person), so the player and the NPCs share one model. A
// player who wears nothing from it is the plain 3D character (client/art/people), and so is everyone around them.
// The runtime is a classic script, loaded once, only where people are drawn; until it is ready (or if it fails) the
// scene draws everyone as the 3D character.
import { composeWardrobeLook, stockArt } from "./wardrobeBridge.js";
let loading: Promise<WardrobeRuntime | null> | null = null;
let W: WardrobeRuntime | null = null;

export function loadWardrobe(): Promise<WardrobeRuntime | null> {
  if (loading) return loading;
  loading = new Promise<WardrobeRuntime | null>((done) => {
    const el = document.createElement("script");
    el.src = new URL("art/outfit8/wardrobe.js", document.baseURI).href;   // (its pictures: art/outfit8/assets/, beside it)
    // (a failed load is tried again on the next call, a few seconds on: a slow or dropped request is not for good)
    const failed = (): void => { el.remove(); window.setTimeout(() => { loading = null; }, 4000); done(null); };
    el.onload = () => { const w = (window as Window).Wardrobe; if (!w) { failed(); return; } void w.ready.then(() => { W = w; done(w); }, failed); };
    el.onerror = failed;
    document.head.append(el);
  });
  return loading;
}
export const wardrobe = (): WardrobeRuntime | null => W;

export type NpcRole = "guard" | "police" | "civilian" | "staff";
const hash = (n: number, k: number): number => { let h = (n ^ (k * 2654435761)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return (h ^ (h >>> 13)) >>> 0; };
// a style's items in a slot; the darkest-named variant when asked (a uniform), else one picked by the seed
function pick(w: WardrobeRuntime, slot: WardrobeSlot, style: string, seed: number, dark = false): WardrobeItem | null {
  const all = w.catalog.filter((i) => i.slot === slot && i.style === style);
  if (!all.length) return null;
  if (dark) return all.find((i) => /night|midnight|navy|black|shadow|graphite|charcoal/i.test(i.name)) ?? all[1] ?? all[0]!;
  return all[seed % all.length]!;
}
const styles = (w: WardrobeRuntime, slot: WardrobeSlot): string[] => [...new Set(w.catalog.filter((i) => i.slot === slot).map((i) => i.style))];
// Reserve occupational uniforms for their roles (no field kit, firefighter, paramedic, police or ring fighter outfits,
// nor the pack's croupier, rescue, signal and workshop sets in the random civilian pool). Players can still equip every style.
const uniform = /tactical|field|firefighter|paramedic|police|ring fighter/i;
const uniformStyle = /^(Police|Paramedic|Firefighter|Ring fighter|Field|Tactical|Rescue|Pilot helmet|Croupier vest|Medical pack|Signal|Workshop overalls|Utility harness|Tool trousers)\b/i;
const civilianStyles = (w: WardrobeRuntime, slot: WardrobeSlot): string[] => styles(w, slot).filter((s) => !uniform.test(s) && !uniformStyle.test(s));

// A person's outfit: by their role and a seed (the same seed, the same person).
export function npcLook(w: WardrobeRuntime, role: NpcRole, seed: number, bodyOf?: 0 | 1): WardrobeLook {
  const body = bodyOf ?? (hash(seed, 1) % 2) as 0 | 1;
  let look = w.basics(body);
  const put = (it: WardrobeItem | null): void => { if (it) look = w.equip(look, it.id); };
  if (role === "guard") {
    put(pick(w, "hat", "Field helmet", 0, true)); put(pick(w, "top", "Tactical vest", 0, true)); put(pick(w, "legs", "Field trousers", 0, true));
    put(pick(w, "shoes", "Field boots", 0, true)); put(pick(w, "gloves", "Work gloves", 0, true));
  } else if (role === "staff") {
    // a house uniform (the casino's dealers, cashier and bartender): the same dark vest (the pack's croupier vest; the
    // work jacket where the catalogue has none), trousers and shoes on everyone
    put(pick(w, "top", "Croupier vest", 0, true) ?? pick(w, "top", "Work jacket", 0, true));
    put(pick(w, "legs", "Pinstripe slacks", 0, true) ?? pick(w, "legs", "Utility pants", 0, true));
    put(pick(w, "shoes", "Penny loafers", 0, true) ?? pick(w, "shoes", "Court shoes", 0, true));
    put(pick(w, "head", civilianStyles(w, "head")[hash(seed, 2) % civilianStyles(w, "head").length]!, hash(seed, 3)));
  } else if (role === "police") {
    // the pack's own police uniform (headgear, top, bottoms), else a dark work jacket and cap
    if (w.roles.includes("Police")) look = w.uniform(body, "Police");
    else { put(pick(w, "hat", "Cap", 0, true)); put(pick(w, "top", "Work jacket", 0, true)); put(pick(w, "legs", "Utility pants", 0, true)); put(pick(w, "shoes", "Work boots", 0, true)); }
  } else {
    // everyday clothes: no uniforms
    const top = civilianStyles(w, "top"), hat = civilianStyles(w, "hat"), legs = civilianStyles(w, "legs");
    put(pick(w, "head", civilianStyles(w, "head")[hash(seed, 2) % civilianStyles(w, "head").length]!, hash(seed, 3)));
    put(pick(w, "top", top[hash(seed, 4) % top.length]!, hash(seed, 5)));
    put(pick(w, "legs", legs[hash(seed, 6) % legs.length]!, hash(seed, 7)));
    put(pick(w, "shoes", civilianStyles(w, "shoes")[hash(seed, 8) % civilianStyles(w, "shoes").length]!, hash(seed, 9)));
    if (hash(seed, 10) % 2) put(pick(w, "hat", hat[hash(seed, 11) % hat.length]!, hash(seed, 12)));
    if (hash(seed, 13) % 5 === 0) put(pick(w, "glasses", civilianStyles(w, "glasses")[hash(seed, 14) % civilianStyles(w, "glasses").length]!, 0));
    if (hash(seed, 15) % 3 === 0) put(pick(w, "bag", civilianStyles(w, "bag")[hash(seed, 16) % civilianStyles(w, "bag").length]!, hash(seed, 17)));
  }
  // their own skin and hair (within the wardrobe's limits)
  const L = w.limits;
  return w.clean({ ...look, skin: hash(seed, 18) % Math.max(1, L.skin), hairColor: hash(seed, 19) % Math.max(1, L.hairColor) });
}

// Only still portraits use the eight-row sheet cache (the standing sheet, one column, eight rows: S, SE, E, NE, N, NW,
// W, SW, the game's dir8 order). Animated actors sample the live rig every display frame (drawPerson).
const sheets = new Map<string, HTMLCanvasElement>();
let builtAt = 0, built = 0;   // (sheets made in this moment: a crowd's are made a few a frame, not all at once)
function sheetOf(w: WardrobeRuntime, look: WardrobeLook, lazy = false): HTMLCanvasElement | null {
  const k = JSON.stringify(look);
  let c = sheets.get(k);
  if (!c) {
    const t = performance.now();
    if (t - builtAt > 25) { builtAt = t; built = 0; }
    if (lazy && built >= 2) return null;
    built++;
    c = w.sheet(look);
    if (sheets.size > 90) sheets.delete(sheets.keys().next().value!);
    sheets.set(k, c);
  }
  return c;
}
// The rig drawn at the size it is shown (performance: the owner, "the game lags"). wardrobe.js draws a pose into the
// canvas it is given, through that canvas's 2D context; it is given a stand-in whose context belongs to a small scratch
// canvas already scaled to the screen, so it rasterises a 70 px figure, not its 428 px frame, then that is drawn once.
// The stand-in keeps the frame's own coordinates (588 x 588, feet at (294, 474); a jump 588 x 752, feet at (294, 638);
// walk and idle unscaled 336 x 504, feet at (168, 474)), so the muzzle and the hand socket it reports are in them.
// The wardrobe builds a look's rig (its cut-out torso, legs, arms, head: wardrobe.js skeleton) once for each of its
// five mirrored directions, the first time it is drawn facing that way: 30-40 ms, a visible hitch the first time the
// player turns (or turns to the mouse while the camera zooms). So the look the player is first drawn in has its other
// directions built ahead, one per idle moment, while the scene settles in. Only that first look: a later change (a
// scuff on the shirt from a hit) is built as it is drawn, as before, so the idle work never competes with play.
let warmedLook = "";
function warmRig(w: WardrobeRuntime, look: WardrobeLook): void {
  if (warmedLook) return;
  warmedLook = JSON.stringify(look);
  const queue = ([0, 1, 2, 3, 4] as const).map((j) => j);
  const idle = (cb: () => void): void => { if (typeof requestIdleCallback === "function") requestIdleCallback(cb, { timeout: 1500 }); else setTimeout(cb, 50); };
  const next = (): void => {
    const j = queue.shift();
    if (j === undefined) return;
    try { w.skeleton(w.clean(look), j); } catch { /* built when first shown instead */ }
    if (queue.length) idle(next);
  };
  idle(next);
}
export type RigFrame = { width: number; height: number; wardrobeMuzzle: [number, number] | null; actionSocket: [number, number, number] | null; feetX: number; feetY: number };
const scratchRing: HTMLCanvasElement[] = [];
let scratchAt = 0;
export function rigDraw(ctx: CanvasRenderingContext2D, look: WardrobeLook, dir: number, key: string, phase: number, raw: boolean,
  movement: WardrobeMovement | null | undefined, px: number, py: number, h: number, expression = "auto", into?: HTMLCanvasElement,
  kept?: (cw: number, ch: number, sc: number, feetX: number, feetY: number) => void, maxScale = 1.5): RigFrame | null {
  const w = W;
  if (!w) return null;
  const jump = key.endsWith("jump"), fw = raw ? 588 : 336, fh = raw ? (jump ? 752 : 588) : 504;
  const feetX = fw / 2, feetY = raw && jump ? 638 : 474, k = h / 428;
  const m = ctx.getTransform(), a = Math.max(.05, Math.hypot(m.a, m.b)), sc = Math.min(1.5, k * Math.min(a, maxScale));
  const cw = Math.max(1, Math.ceil(fw * sc)), ch = Math.max(1, Math.ceil(fh * sc));
  let cv = into ?? scratchRing[scratchAt];
  if (!cv) { cv = document.createElement("canvas"); scratchRing[scratchAt] = cv; }
  if (!into) scratchAt = (scratchAt + 1) % 4;
  if (cv.width < cw || cv.height < ch) { cv.width = Math.max(cv.width, cw); cv.height = Math.max(cv.height, ch); }
  const g = cv.getContext("2d")!;
  if (g.reset) g.reset(); else { g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, cv.width, cv.height); }
  g.setTransform(sc, 0, 0, sc, 0, 0);
  g.imageSmoothingQuality = "medium";
  const frame: RigFrame & { getContext: () => CanvasRenderingContext2D } = { width: 0, height: 0, wardrobeMuzzle: null, actionSocket: null, feetX, feetY, getContext: () => g };
  if (!into) warmRig(w, look);
  // The barrel is recorded on g.canvas in scaled pixels, not on the stand-in.
  // Reset the reused surface before every pose and return full rig coordinates.
  (cv as WardrobeFrame).wardrobeMuzzle = null;
  w.animate(frame as unknown as HTMLCanvasElement, look, ((Math.round(dir) % 8 + 8) % 8) as WardrobeDirection, key, phase, raw, expression, movement ?? null);
  const tip = (cv as WardrobeFrame).wardrobeMuzzle;
  if (tip) frame.wardrobeMuzzle = [tip[0] / sc, tip[1] / sc];
  ctx.drawImage(cv, 0, 0, cw, ch, px - feetX * k, py - feetY * k, cw / sc * k, ch / sc * k);
  kept?.(cw, ch, sc, feetX, feetY);
  return frame;
}
// Many actors at once (a casino floor, a street, a shop): each keeps its last pose in a canvas of its own. RIG_FRESH
// actor a display frame is posed anew, so is any actor whose motion or direction changed, and any actor whose pose is
// RIG_STALE display frames old (a quarter of the display rate while moving; RIG_STALE_IDLE frames for a standing
// actor's slow breathing loop). Kept poses are rendered at one device pixel a CSS pixel, so a sharp screen does not
// quadruple a crowd's cost. The player is never cached (posed every display frame at up to 1.5 device pixels).
const RIG_FRESH = 1, RIG_STALE = 4, RIG_STALE_IDLE = 10, RIG_CROWD_DPR = 1;
type Kept = { cv: HTMLCanvasElement; t: number; pose: string; cw: number; ch: number; sc: number; fx: number; fy: number };
const kept = new WeakMap<object, Kept>();
let rigFrameId = -1, rigFreshCount = 0, rigFrameNo = 0;
export const rigStats = { fresh: 0, reused: 0 };   // (tests: window.__rigStats)
(globalThis as unknown as { __rigStats?: typeof rigStats }).__rigStats = rigStats;
function drawActor(ctx: CanvasRenderingContext2D, actor: object, look: WardrobeLook, dir: number, key: string, phase: number, raw: boolean,
  movement: WardrobeMovement | null | undefined, px: number, py: number, h: number): boolean {
  const fid = Number(document.timeline?.currentTime ?? performance.now());
  if (fid !== rigFrameId) { rigFrameId = fid; rigFreshCount = 0; rigFrameNo++; }
  const pose = `${key}|${dir}|${Math.round(h)}|${raw ? 1 : 0}`;
  let e = kept.get(actor);
  if (e && e.pose === pose && rigFreshCount >= RIG_FRESH && rigFrameNo - e.t < (key === "idle" || key === "stand" ? RIG_STALE_IDLE : RIG_STALE)) {
    const k = h / 428;
    ctx.drawImage(e.cv, 0, 0, e.cw, e.ch, px - e.fx * k, py - e.fy * k, e.cw / e.sc * k, e.ch / e.sc * k);
    rigStats.reused++;
    return true;
  }
  rigFreshCount++; rigStats.fresh++;
  if (!e) { e = { cv: document.createElement("canvas"), t: 0, pose: "", cw: 0, ch: 0, sc: 1, fx: 0, fy: 0 }; kept.set(actor, e); }
  const entry = e;
  return !!rigDraw(ctx, look, dir, key, phase, raw, movement, px, py, h, "auto", entry.cv, (cw, ch, sc, fx, fy) => {
    entry.t = rigFrameNo; entry.pose = pose; entry.cw = cw; entry.ch = ch; entry.sc = sc; entry.fx = fx; entry.fy = fy;
  }, RIG_CROWD_DPR);
}
// (npc-playback, the wardrobe pack: animated actors sample the caller's continuous phase directly, every motion 60 FPS)
// Draws a person in a look: a motion (stand, idle, walk, run, punch, hurt, death...) at a phase (0 to 1), facing a row,
// standing on (px, py), `h` screen pixels tall (the game's figure height). False when the wardrobe is not ready.
// movement: the controller's distance-driven gait (moving, gait, travel, run, stride...), when it has one.
export function drawPerson(ctx: CanvasRenderingContext2D, look: WardrobeLook, key: string, row: number, phase: number, px: number, py: number, h: number, lazy = false, movement?: WardrobeMovement, actor?: object): boolean {
  const w = W;
  if (!w) return false;
  const m = key === "stand" ? { loop: true } : w.motions[key];
  if (!m) return false;
  const dir = ((Math.round(row) % 8 + 8) % 8) as WardrobeDirection;
  const t = m.loop ? phase - Math.floor(phase) : Math.min(1, Math.max(0, phase));
  const s = h / 214;   // (the wardrobe's figure stands about 214 px tall, feet to crown)
  if (key !== "stand") {
    // Live canvas dimensions stay constant when export sheets are downscaled.
    const raw = key !== "walk" && key !== "idle";
    // (drawn at its shown size: rigDraw; the same feet and scale as the frame drawn at half size, h / 214); one of many
    // actors keeps its pose between fresh ones (drawActor)
    if (actor) return drawActor(ctx, actor, look, dir, key, t, raw, movement, px, py, h);
    return !!rigDraw(ctx, look, dir, key, t, raw, movement, px, py, h);
  }
  // (the lazy flag schedules still portraits in a large list)
  const sheet = sheetOf(w, look, lazy);
  if (!sheet) return false;
  ctx.drawImage(sheet, 0, dir * 252, 168, 252, px - 84 * s, py - 237 * s, 168 * s, 252 * s);
  return true;
}
// Someone walking or running on a distance-driven stride (scene-playback: the street walk, interiors, the casino floor):
// `cycle` is strides walked (a walk stride 1.28 world units, a sprint stride 3.36), `seconds` the clock for breathing.
export function drawWalker(ctx: CanvasRenderingContext2D, look: WardrobeLook, row: number, moving: boolean, running: boolean,
  cycle: number, seconds: number, x: number, y: number, h: number, actor?: object): boolean {
  const gait = cycle - Math.floor(cycle), breath = seconds / 2.6;
  return drawPerson(ctx, look, moving ? running ? "run" : "walk" : "idle", row, moving ? gait : breath, x, y, h, false, {
    moving, gait, travel: row, run: moving && running ? 1 : 0, distanceDriven: true
  }, actor);
}
// The same from a profile: a confirmed outfit, a partial profile or just the body number (the pack's drawTraveler).
export function drawTraveler(ctx: CanvasRenderingContext2D, profile: Partial<WardrobeLook>, row: number,
  moving: boolean, running: boolean, cycle: number, seconds: number, x: number, y: number, h: number): boolean {
  const w = W;
  if (!w) return false;
  return drawWalker(ctx, w.clean({ ...w.basics(profile.body === 1 ? 1 : 0), ...profile }), row, moving, running, cycle, seconds, x, y, h);
}

// ---- found clothes (091): the catalogue's order (for the pictures) and the player's outfit

// The catalogue alone (a small JSON file; the inventory shows found clothes before the runtime is needed): each
// piece's index, which is where its picture is in thumbs-<body>.webp (square tiles, 8 a row).
interface Piece { id: string; slot: string; name: string; style: string }
let catalog: Map<string, number> | null = null, pieces: Piece[] = [], catLoading: Promise<void> | null = null;
export function loadCatalog(): Promise<void> {
  catLoading ??= fetch(new URL("art/outfit8/catalog.json", document.baseURI).href)
    .then((r) => r.json() as Promise<Piece[]>)
    .then((all) => { pieces = all; catalog = new Map(all.map((it, i) => [it.id, i])); })
    .catch(() => { catLoading = null; });
  return catLoading;
}
// A piece of clothing as the server rolls one (091's wardrobe_items and wardrobe_rarity, for a page that plays without
// it: a guest's run): a hat, top, trousers or shoes; within each style the first half common, then uncommon, rare, and
// its last very rare; weighted 60 / 25 / 10 / 3. Null until the catalogue is in.
const ROLL_SLOTS = ["hat", "top", "legs", "shoes"], ROLL_WEIGHT = [60, 25, 10, 3];
let ratings: { p: Piece; r: number }[] | undefined;
export function rollPiece(): { id: string; slot: string; name: string; rarity: number } | null {
  if (!ratings) {
    // (the same pool as the server's wardrobe_items: 091's pieces and the pack's clothing-loot.sql, 474 more)
    const pool = pieces.filter(p => ROLL_SLOTS.includes(p.slot) &&
      !/^(Police|Firefighter|Paramedic|Ring fighter) (top|bottoms|headgear)$/.test(p.style));
    if (!pool.length) return null;
    const sizes = new Map<string, number>(), seen = new Map<string, number>();
    const group = (p: Piece) => p.slot + "/" + p.style;
    for (const p of pool) sizes.set(group(p), (sizes.get(group(p)) ?? 0) + 1);
    ratings = pool.map(p => {
      const key = group(p), i = seen.get(key) ?? 0, n = sizes.get(key)!;
      seen.set(key, i + 1);
      return { p, r: i / n < .5 ? 0 : i / n < .75 ? 1 : i < n - 1 ? 2 : 3 };
    });
  }
  const rated = ratings;
  let best = rated[0]!, score = Infinity;
  for (const x of rated) { const v = -Math.log(Math.max(Math.random(), 1e-9)) / ROLL_WEIGHT[x.r]!; if (v < score) { score = v; best = x; } }
  return { id: best.p.id, slot: best.p.slot, name: best.p.name, rarity: best.r };
}
// A piece's picture, as markup for an inventory cell ("" until the catalogue is in, or for an unknown piece).
// the owner's inventory icon pack (client/art/outfit8/inventory): one transparent 192 px picture per piece, hair with a
// second picture for the woman; loaded once, and the thumbnail sheet below stands in until it is
let iconMap: Record<string, { file: string; female?: string }> | null = null, iconLoad: Promise<void> | null = null;
export function loadPieceIcons(): Promise<void> {
  return iconLoad ??= fetch(new URL("art/outfit8/inventory/manifest.json", document.baseURI).href)
    .then((r) => r.json()).then((m: { items: Record<string, { file: string; female?: string }> }) => { iconMap = m.items; })
    .catch(() => { iconLoad = null; });
}
export function pieceArt(id: string, body = 0): string {
  if (!iconMap) void loadPieceIcons();
  const ic = iconMap?.[id];
  if (ic) {
    const f = body && ic.female ? ic.female : ic.file;
    return `<img class="it-img wd-icon" src="${new URL("art/outfit8/inventory/" + f, document.baseURI).href}" alt="" draggable="false" loading="lazy">`;
  }
  const i = catalog?.get(id);
  if (i === undefined) return "";
  const rows = Math.ceil(pieces.length / 8);
  const url = new URL(`art/outfit8/thumbs-${body ? 1 : 0}.webp`, document.baseURI).href;
  return `<span class="wd-thumb" aria-hidden="true" style="background-image:url('${url}');background-size:800% ${rows * 100}%;background-position:${(i % 8) / 7 * 100}% ${Math.floor(i / 8) / Math.max(1, rows - 1) * 100}%"></span>`;
}

// The player in what they wear: the wardrobe's basics for their body and skin, with each worn piece put on (clothing
// slots only; the profile keeps its own head, wardrobeBridge.ts composeWardrobeLook). Null when they wear none (they are
// drawn as the 3D character) or the runtime is not ready.
const outfits = new Map<string, WardrobeLook>();
export function outfitOf(pieces: readonly string[], body: number, skin = 0): WardrobeLook | null {
  const w = W;
  if (!w || !pieces.length) return null;
  const key = `${body}|${skin}|${pieces.join(",")}`;
  let look = outfits.get(key);
  if (!look) {
    look = composeWardrobeLook(w, { body: body ? 1 : 0, skin: Math.max(0, skin) % Math.max(1, w.limits.skin) }, pieces);
    if (outfits.size > 20) outfits.delete(outfits.keys().next().value!);
    outfits.set(key, look);
  }
  return look;
}
// The wardrobe pieces someone wears, from their accepted inventory (the server's view): the head, body, legs, feet and
// back slots (-1..-5), each an InvItem.look art ID (or a stock item's stand-in, wardrobeBridge.ts stockArt) whose
// catalogue slot fits the slot it is worn in. Hands (-6, -7) are weapons and never clothes. Needs loadCatalog().
// Stock gear (a hoodie, jeans, sneakers: every new player stands in them) shows as its stand-in (wardrobeBridge.ts
// stockArt), as the inventory's preview does. (STOCK_DRESSES false: only found pieces show; stock gear, unworn.)
const STOCK_DRESSES = true;
const WORN_SLOT: Record<number, string> = { [-1]: "hat", [-2]: "top", [-3]: "legs", [-4]: "shoes", [-5]: "bag" };
export function wornPieces(items: ReadonlyArray<{ slot: number; kind: string; look?: string | null | undefined }>): string[] {
  if (!STOCK_DRESSES && !items.some((i) => i.slot <= -1 && i.slot >= -5 && i.look)) return [];
  const out: string[] = [];
  for (let s = -1; s >= -5; s--) {
    const it = items.find((i) => i.slot === s);
    if (!it) continue;
    const id = it.look ?? stockArt[it.kind];
    const i = id ? catalog?.get(id) : undefined;
    if (id && i !== undefined && pieces[i]?.slot === WORN_SLOT[s]) out.push(id);
  }
  return out;
}
// What this page's player wears (set by the inventory from each accepted view) and their body: every scene on the page
// draws them, and decides whether its people are drawn in the wardrobe too, from this.
let mine: { pieces: string[]; body: number } = { pieces: [], body: 0 };
const mineHeard: Array<() => void> = [];
export function setMyPieces(pieces: string[]): void {
  if (pieces.join(",") === mine.pieces.join(",")) return;
  mine = { ...mine, pieces };
  if (pieces.length) void loadWardrobe();
  for (const f of mineHeard) f();
}
export function setMyBody(body: number): void { mine = { ...mine, body: body ? 1 : 0 }; }
export const myPieces = (): string[] => mine.pieces;
export function onMyPieces(f: () => void): void { mineHeard.push(f); }
// The player's look in the wardrobe (the live rig, even with nothing worn: the basics for their body), or null until
// the runtime is in (then the scene draws the 3D character).
const basicsOf = new Map<number, WardrobeLook>();
export function myWardrobeLook(body = mine.body): WardrobeLook | null {
  const w = W;
  if (!w) return null;
  const b = body ? 1 : 0;
  return outfitOf(mine.pieces, b) ?? basicsOf.get(b) ?? (basicsOf.set(b, w.basics(b as 0 | 1)), basicsOf.get(b)!);
}
// Someone's look from the pieces they wear (their accepted inventory) and body: the basics when they wear none.
export function lookOf(pieces: readonly string[], body: number): WardrobeLook | null {
  return outfitOf(pieces, body) ?? myWardrobeLook(body);
}
// Whether a scene draws its people in the wardrobe: once the runtime is in (the player always is then).
export const dressedScene = (): boolean => !!W;
// A house person's outfit, made once per key (role and seed: the same seed, the same person).
const house = new Map<string, WardrobeLook>();
export function houseLook(key: string, role: NpcRole, seed: number, body?: 0 | 1): WardrobeLook | null {
  const w = W;
  if (!w) return null;
  let l = house.get(key);
  if (!l) { l = npcLook(w, role, seed, body); if (house.size > 200) house.delete(house.keys().next().value!); house.set(key, l); }
  return l;
}
export const hasMotion = (key: string): boolean => !!W?.motions[key];

// ---- people on the city map (owner: "i dont want the characters to be literally on the map, i just want a preview
// with dots on the map"): the map keeps its dots; a person's card and hover tip show them in their outfit.

// The outfit of someone on the map's streets, from a pool (32 everyday, 8 for gangs, 4 police), the same for the same id.
const strHash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };
const crowd = new Map<string, WardrobeLook>();
function streetLook(w: WardrobeRuntime, id: string, kind: "walker" | "police" | "gang"): WardrobeLook {
  const n = strHash(id), pool = kind === "police" ? `p${n % 4}` : kind === "gang" ? `g${n % 8}` : `c${n % 32}`;
  let look = crowd.get(pool);
  if (!look) { look = npcLook(w, kind === "police" ? "police" : "civilian", kind === "police" ? 9001 + n % 4 : kind === "gang" ? 7001 + n % 8 : 101 + n % 32); crowd.set(pool, look); }
  return look;
}
// A preview of them in `el`: a canvas, `h` px tall, standing (idle, facing you; still when `still`). False when the
// wardrobe is not ready yet (the caller shows its old figure; `onReady` is called once it is, to try again).
export function previewPerson(el: HTMLElement, id: string, kind: "walker" | "police" | "gang", h: number, still = false, onReady?: () => void): boolean {
  const w = W;
  if (!w) { void loadWardrobe().then((r) => { if (r && el.isConnected) onReady?.(); }); return false; }
  const look = streetLook(w, id, kind), dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement("canvas"), cw = Math.round(h * 0.7), ch = Math.round(h * 1.08);
  c.width = cw * dpr; c.height = ch * dpr; c.style.width = `${cw}px`; c.style.height = `${ch}px`; c.className = "wd-preview";
  const ctx = c.getContext("2d")!;
  const paint = (): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    drawPerson(ctx, look, still ? "stand" : "idle", 0, still ? 0 : (performance.now() / 2600) % 1, cw / 2, ch - h * 0.04, h * 0.92);
  };
  // (one animation callback a frame while it is on the page; it stops once removed)
  const tick = (): void => {
    if (!c.isConnected) return;
    paint();
    requestAnimationFrame(tick);
  };
  el.innerHTML = ""; el.append(c);
  paint(); if (!still) requestAnimationFrame(tick);
  return true;
}
