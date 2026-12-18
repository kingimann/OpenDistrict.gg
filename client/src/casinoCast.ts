// The people at a casino table (owner, 2026-12-18: "the hands for dealer need to be removed and add all the
// animations", then "dont use any old models use all the updated models for 3d"): the dealer and everyone seated are
// the game's own 3D character (art/people, the same model the player walks in), never the old illustrated sheets
// and never drawn arms. Their motions are the game's own action clips (art/people/<body>-<clip>.webp, clips.json):
//   the dealer   deal a card: pushlight; pay a win: pushmedium; sweep a loss / take the house's half: pushheavy;
//                launch the roulette ball: pushlight; pay or collect at roulette: pushmedium / pushheavy
//   a seat       a bet going down: pushlight; a surrender: surrender (hands up, held); a win: victory; a loss: defeat
// The blackjack timings follow the chip clips in art/casino/anim/motion.json: the dealer's reach starts on the clip's
// frame where the pack's dealer track starts moving and lasts as long as it did (35 frames at 30 fps).
import { spritesFor, npcSpritesFor } from "./interior.js";
import { ensureClips, drawClip, cleanLook, rigSprites, type KianLook, type NpcBody, type Sprites } from "./kian.js";
import { drawPerson, houseLook, dressedScene, lookOf, hasMotion, wardrobe } from "./npclooks.js";

const CELL = 294;   // the action sheets' cells (kian.ts drawClip)
const CLIPS = ["pushlight", "pushmedium", "pushheavy", "surrender", "victory", "defeat", "tocrouch"];   // (tocrouch: sitting down, casinoSit.ts)
// One motion: a clip from `start` (seconds), its frames spread over `span`, the last frame held for `hold`, then played
// back to the first over `back` (clips that end standing come back on their own: hold and back 0).
export interface Act { clip: string; start: number; span: number; hold?: number; back?: number }
export const actEnd = (a: Act): number => a.start + a.span + (a.hold ?? 0) + (a.back ?? 0);

// Who a figure is: a player (you: id null) in their own look, or one of the house's people by key.
// dressed: wearing clothes the wardrobe draws (o: their art IDs), then they are drawn in the wardrobe (paintDressed).
export type Who = { id: string | null; lk: KianLook; dressed: boolean; o?: string[] } | { npc: string };

const hash = (s: string): number => [...s].reduce((t, c) => (t * 31 + c.charCodeAt(0)) >>> 0, 0);
// The house's people: the dealer is the woman; a seated guest who is not in the live room is a man or a woman by
// name (as the floor has them), about a third of them in the passers-by's own jackets (kian.ts npcSprites).
function npcModel(key: string): { body: 0 | 1; alt: NpcBody | null } {
  if (key === "dealer") return { body: 1, alt: null };
  const seed = hash(key), body = ((seed >>> 3) % 2) as 0 | 1;
  return { body, alt: seed % 3 === 0 ? (body ? "bomber-female" : "varsity-male") : null };
}

const cache = new Map<string, Sprites | null>();
function load(key: string, make: () => Promise<Sprites>): Sprites | null {
  if (!cache.has(key)) {
    cache.set(key, null);
    void make().then(async (s) => {
      if (s.body === "male" || s.body === "female") await ensureClips(s, [...CLIPS, "tocrouch"]).catch(() => undefined);
      cache.set(key, s);
    }).catch(() => cache.delete(key));
  }
  return cache.get(key) ?? null;
}
// The pictures for someone, or null while they load (or when a player's clothes are drawn by the wardrobe instead).
// (on the wardrobe's live rig: the house's people in their outfits, a player in what they wear; kian.ts rigSprites)
export function spritesOf(who: Who): Sprites | null {
  const w = wardrobe();
  if ("npc" in who) {
    const m = npcModel(who.npc), look = w ? houseLook("cast:" + who.npc, who.npc === "dealer" ? "staff" : "civilian", hash(who.npc), m.body) : null;
    if (look) return load("rig:" + who.npc, () => Promise.resolve(rigSprites(look, 220, m.body ? "female" : "male")));
    return m.alt ? load("alt:" + m.alt, () => npcSpritesFor(m.alt!)) : load("body:" + m.body, () => spritesFor({ ...cleanLook({}), body: m.body } as KianLook));
  }
  const lk = cleanLook(who.lk), look = w ? lookOf(who.o ?? [], lk.body ?? 0) : null;
  if (look) return load("rig:" + JSON.stringify(look), () => Promise.resolve(rigSprites(look, 220, lk.body ? "female" : "male")));
  return load(JSON.stringify(lk), () => spritesFor(lk));
}

// Which frame of an act at time t, or null when it is not playing.
function frameOf(s: Sprites, a: Act | null | undefined, t: number): number | null {
  if (!a || t < a.start || t >= actEnd(a)) return null;
  const im = s.clips?.[a.clip];
  if (!im?.naturalWidth) return null;
  const last = Math.max(0, Math.round(im.naturalWidth / CELL) - 1);
  const u = t - a.start, hold = a.hold ?? 0, back = a.back ?? 0;
  if (u < a.span) return Math.min(last, Math.floor(u / a.span * (last + 1)));
  if (u < a.span + hold) return last;
  return Math.max(0, Math.floor(last * (1 - (u - a.span - hold) / Math.max(back, 1e-3))));
}

// Draws someone standing with their feet at (x, y), `h` tall (the walk's scale), facing `row` (S, SE, E, ... SW), in the
// act's frame while it plays, else standing and breathing. False while their pictures load.
export function paintCast(g: CanvasRenderingContext2D, s: Sprites, row: number, x: number, y: number, h: number, t: number, act?: Act | null): boolean {
  const f = frameOf(s, act, t);
  if (f !== null && drawClip(g, s, act!.clip, row, f, x, y - h, h)) return true;
  const img = s.stand8?.[row] ?? s.still[0];
  if (!img) return false;
  const w = s.w8 ? h * s.w8 / s.h : h * s.w / s.h, hh = h * (1 + .003 * Math.sin(t * 2.42 + x * .01));
  g.drawImage(img, x - w / 2, y - hh, w, hh);
  return true;
}
// The same, into a 168 x 252 picture with the feet at (84, 237), 228 tall (the floor's portraits, casinoChairs.ts).
export function castPortrait(into: HTMLCanvasElement, s: Sprites, row: number, t: number, act?: Act | null): HTMLCanvasElement | undefined {
  into.width = 168; into.height = 252;
  const c = into.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  return paintCast(c, s, row, 84, 237, 228, t, act) ? into : undefined;
}

// ---- the wardrobe (the OD Wardrobe pack, npclooks.ts): a player who wears clothes it draws is drawn in them, and while
// you are, so are the house's people (the dealer in the house uniform, a seated guest in their own clothes): one model
// for you and the people around you. Its motions have the same names as the 3D clips (pushlight, pushmedium,
// pushheavy, surrender, victory, defeat) and play at the act's own timing, a new pose every display frame.
const actors = new Map<string, object>();
const actorOf = (k: string): object => { let o = actors.get(k); if (!o) { o = {}; actors.set(k, o); } return o; };
function actPhase(a: Act | null | undefined, t: number): number | null {
  if (!a || t < a.start || t >= actEnd(a)) return null;
  const u = t - a.start, hold = a.hold ?? 0, back = a.back ?? 0;
  if (u < a.span) return u / a.span;
  if (u < a.span + hold) return 1;
  return Math.max(0, 1 - (u - a.span - hold) / Math.max(back, 1e-3));
}
export function paintDressed(g: CanvasRenderingContext2D, who: Who, row: number, x: number, y: number, h: number, t: number, act?: Act | null): boolean {
  let look: WardrobeLook | null = null;
  if ("npc" in who) {
    if (!dressedScene()) return false;
    const m = npcModel(who.npc);
    look = houseLook("cast:" + who.npc, who.npc === "dealer" ? "staff" : "civilian", hash(who.npc), m.body);
  } else if (who.dressed) look = lookOf(who.o ?? [], cleanLook(who.lk).body ?? 0);
  if (!look) return false;
  const ph = actPhase(act, t), actor = actorOf("npc" in who ? "n:" + who.npc : "p:" + who.id);
  if (ph !== null && act && hasMotion(act.clip) && drawPerson(g, look, act.clip, row, ph, x, y, h, false, undefined, actor)) return true;
  return drawPerson(g, look, "idle", row, (t / 2.6 + x * .001) % 1, x, y, h, false, undefined, actor);
}
// The same, into a 168 x 252 picture with the feet at (84, 237), 228 tall (castPortrait's frame).
export function dressedPortrait(into: HTMLCanvasElement, who: Who, row: number, t: number, act?: Act | null): HTMLCanvasElement | undefined {
  into.width = 168; into.height = 252;
  const c = into.getContext("2d")!;
  c.imageSmoothingQuality = "high";
  return paintDressed(c, who, row, 84, 237, 228, t, act) ? into : undefined;
}
