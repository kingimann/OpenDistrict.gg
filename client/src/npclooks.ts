// People drawn with the wardrobe (client/art/outfit8, the owner's Outfit Studio 8 pack: wardrobe.js, 356 clothes, 35
// motions; owner: "add different npcs"): each person in a scene wears an outfit of their own, kept the same for the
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
    el.onload = () => { const w = (window as Window).Wardrobe; if (!w) { done(null); return; } void w.ready.then(() => { W = w; done(w); }, () => done(null)); };
    el.onerror = () => done(null);
    document.head.append(el);
  });
  return loading;
}
export const wardrobe = (): WardrobeRuntime | null => W;

export type NpcRole = "guard" | "police" | "civilian";
const hash = (n: number, k: number): number => { let h = (n ^ (k * 2654435761)) >>> 0; h = Math.imul(h ^ (h >>> 15), 2246822519) >>> 0; return (h ^ (h >>> 13)) >>> 0; };
// a style's items in a slot; the darkest-named variant when asked (a uniform), else one picked by the seed
function pick(w: WardrobeRuntime, slot: WardrobeSlot, style: string, seed: number, dark = false): WardrobeItem | null {
  const all = w.catalog.filter((i) => i.slot === slot && i.style === style);
  if (!all.length) return null;
  if (dark) return all.find((i) => /night|midnight|navy|black|shadow|graphite|charcoal/i.test(i.name)) ?? all[1] ?? all[0]!;
  return all[seed % all.length]!;
}
const styles = (w: WardrobeRuntime, slot: WardrobeSlot): string[] => [...new Set(w.catalog.filter((i) => i.slot === slot).map((i) => i.style))];

// A person's outfit: by their role and a seed (the same seed, the same person).
export function npcLook(w: WardrobeRuntime, role: NpcRole, seed: number): WardrobeLook {
  const body = (hash(seed, 1) % 2) as 0 | 1;
  let look = w.basics(body);
  const put = (it: WardrobeItem | null): void => { if (it) look = w.equip(look, it.id); };
  if (role === "guard") {
    put(pick(w, "hat", "Field helmet", 0, true)); put(pick(w, "top", "Tactical vest", 0, true)); put(pick(w, "legs", "Field trousers", 0, true));
    put(pick(w, "shoes", "Field boots", 0, true)); put(pick(w, "gloves", "Work gloves", 0, true));
  } else if (role === "police") {
    put(pick(w, "hat", "Cap", 0, true)); put(pick(w, "top", "Work jacket", 0, true)); put(pick(w, "legs", "Utility pants", 0, true)); put(pick(w, "shoes", "Work boots", 0, true));
  } else {
    // everyday clothes: no uniforms
    const top = styles(w, "top").filter((s) => s !== "Tactical vest"), hat = styles(w, "hat").filter((s) => s !== "Field helmet");
    put(pick(w, "head", styles(w, "head")[hash(seed, 2) % styles(w, "head").length]!, hash(seed, 3)));
    put(pick(w, "top", top[hash(seed, 4) % top.length]!, hash(seed, 5)));
    put(pick(w, "legs", styles(w, "legs")[hash(seed, 6) % styles(w, "legs").length]!, hash(seed, 7)));
    put(pick(w, "shoes", styles(w, "shoes")[hash(seed, 8) % styles(w, "shoes").length]!, hash(seed, 9)));
    if (hash(seed, 10) % 2) put(pick(w, "hat", hat[hash(seed, 11) % hat.length]!, hash(seed, 12)));
    if (hash(seed, 13) % 5 === 0) put(pick(w, "glasses", styles(w, "glasses")[hash(seed, 14) % styles(w, "glasses").length]!, 0));
    if (hash(seed, 15) % 3 === 0) put(pick(w, "bag", styles(w, "bag")[hash(seed, 16) % styles(w, "bag").length]!, hash(seed, 17)));
  }
  // their own skin and hair (within the wardrobe's limits)
  const L = w.limits;
  return w.clean({ ...look, skin: hash(seed, 18) % Math.max(1, L.skin), hairColor: hash(seed, 19) % Math.max(1, L.hairColor) });
}

// The sheets for a look (made once each, a bounded cache): the standing sheet (one column) and each motion's
// (a column a frame), eight rows (S, SE, E, NE, N, NW, W, SW: the game's dir8 order).
const sheets = new Map<string, HTMLCanvasElement>();
function sheetOf(w: WardrobeRuntime, look: WardrobeLook, key: string): HTMLCanvasElement {
  const k = `${key}|${JSON.stringify(look)}`;
  let c = sheets.get(k);
  if (!c) {
    c = key === "stand" ? w.sheet(look) : w.motionSheet(look, key);
    if (sheets.size > 60) sheets.delete(sheets.keys().next().value!);
    sheets.set(k, c);
  }
  return c;
}
// Draws a person in a look: a motion (stand, idle, walk, run, punch, hurt, death...) at a phase (0 to 1), facing a row,
// standing on (px, py), `h` screen pixels tall (the game's figure height). False when the wardrobe is not ready.
export function drawPerson(ctx: CanvasRenderingContext2D, look: WardrobeLook, key: string, row: number, phase: number, px: number, py: number, h: number): boolean {
  const w = W;
  if (!w) return false;
  const m = key === "stand" ? { frames: 1, loop: true, width: 168, height: 252 } : w.motions[key];
  if (!m) return false;
  const sheet = sheetOf(w, look, key);
  const f = m.frames <= 1 ? 0 : m.loop ? Math.floor(((phase % 1) + 1) % 1 * m.frames) % m.frames : Math.min(m.frames - 1, Math.max(0, Math.round(phase * (m.frames - 1))));
  const ax = m.width === 168 ? 84 : 147, ay = 237;   // the feet in a cell
  const s = h / 214;   // (the wardrobe's figure stands about 214 px tall in its cell, feet to crown)
  ctx.drawImage(sheet, f * m.width, ((row % 8) + 8) % 8 * m.height, m.width, m.height, px - ax * s, py - ay * s, m.width * s, m.height * s);
  return true;
}
