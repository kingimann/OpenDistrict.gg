// People drawn with the wardrobe (client/art/outfit8, the owner's Outfit Studio 8 pack: wardrobe.js; owner: "add different npcs"): each person in a scene wears an outfit of their own, kept the same for the
// same person (seeded): guards in a security uniform (helmet, tactical vest, field trousers and boots), police in a
// dark work jacket and cap, everyone else in clothes picked from the catalogue. The runtime is a classic script,
// loaded once, only where people are drawn; until it is ready (or if it fails) the scene draws them as before.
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
    put(pick(w, "hat", "Cap", 0, true)); put(pick(w, "top", "Work jacket", 0, true)); put(pick(w, "legs", "Utility pants", 0, true)); put(pick(w, "shoes", "Work boots", 0, true));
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

// The sheets for a look (made once each, a bounded cache): the standing sheet (one column) and each motion's
// (a column a frame), eight rows (S, SE, E, NE, N, NW, W, SW: the game's dir8 order).
const sheets = new Map<string, HTMLCanvasElement>();
let builtAt = 0, built = 0;   // (sheets made in this moment: a crowd's are made a few a frame, not all at once)
function sheetOf(w: WardrobeRuntime, look: WardrobeLook, key: string, lazy = false): HTMLCanvasElement | null {
  const k = `${key}|${JSON.stringify(look)}`;
  let c = sheets.get(k);
  if (!c) {
    const t = performance.now();
    if (t - builtAt > 25) { builtAt = t; built = 0; }
    if (lazy && built >= 2) return null;
    built++;
    c = key === "stand" ? w.sheet(look) : w.motionSheet(look, key);
    if (sheets.size > 90) sheets.delete(sheets.keys().next().value!);
    sheets.set(k, c);
  }
  return c;
}
// Draws a person in a look: a motion (stand, idle, walk, run, punch, hurt, death...) at a phase (0 to 1), facing a row,
// standing on (px, py), `h` screen pixels tall (the game's figure height). False when the wardrobe is not ready.
export function drawPerson(ctx: CanvasRenderingContext2D, look: WardrobeLook, key: string, row: number, phase: number, px: number, py: number, h: number, lazy = false): boolean {
  const w = W;
  if (!w) return false;
  const m = key === "stand" ? { frames: 1, loop: true, width: 168, height: 252 } : w.motions[key];
  if (!m) return false;
  const sheet = sheetOf(w, look, key, lazy);
  if (!sheet) return false;
  const f = m.frames <= 1 ? 0 : m.loop ? Math.floor(((phase % 1) + 1) % 1 * m.frames) % m.frames : Math.min(m.frames - 1, Math.max(0, Math.round(phase * (m.frames - 1))));
  const ax = m.width === 168 ? 84 : 147, ay = 237;   // the feet in a cell
  const s = h / 214;   // (the wardrobe's figure stands about 214 px tall in its cell, feet to crown)
  ctx.drawImage(sheet, f * m.width, ((row % 8) + 8) % 8 * m.height, m.width, m.height, px - ax * s, py - ay * s, m.width * s, m.height * s);
  return true;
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
export function pieceArt(id: string, body = 0): string {
  const i = catalog?.get(id);
  if (i === undefined) return "";
  const rows = Math.ceil(pieces.length / 8);
  const url = new URL(`art/outfit8/thumbs-${body ? 1 : 0}.webp`, document.baseURI).href;
  return `<span class="wd-thumb" aria-hidden="true" style="background-image:url('${url}');background-size:800% ${rows * 100}%;background-position:${(i % 8) / 7 * 100}% ${Math.floor(i / 8) / Math.max(1, rows - 1) * 100}%"></span>`;
}

// The player in what they wear: the wardrobe's basics for their body and skin, with each found piece put on. Null
// when they wear none (they are drawn as before) or the runtime is not ready.
const outfits = new Map<string, WardrobeLook>();
export function outfitOf(pieces: string[], body: number, skin = 0): WardrobeLook | null {
  const w = W;
  if (!w || !pieces.length) return null;
  const key = `${body}|${skin}|${pieces.join(",")}`;
  let look = outfits.get(key);
  if (!look) {
    look = w.basics((body ? 1 : 0) as 0 | 1);
    for (const id of pieces) if (w.catalog.some((c) => c.id === id)) look = w.equip(look, id);
    look = w.clean({ ...look, skin: Math.max(0, skin) % Math.max(1, w.limits.skin) });
    if (outfits.size > 20) outfits.delete(outfits.keys().next().value!);
    outfits.set(key, look);
  }
  return look;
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
    if (!still && c.isConnected) requestAnimationFrame(paint);
  };
  el.innerHTML = ""; el.append(c);
  paint(); if (!still) requestAnimationFrame(paint);
  return true;
}
