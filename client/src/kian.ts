// The player's character (owner, 2026-12-15: "sorry replace the characters"): the owner's rounded avatars, a man and a
// woman, drawn as supplied (client/art/people/male-*.webp, female-*.webp). Each body has a still (front, 320 x 640) and
// an idle sheet: 6 columns by 4 rows of 320 x 640 frames, read row by row, 24 frames at 8 a second (a 3 s loop). The feet
// stand at (160, 614) in every frame and both bodies share one scale. The art is flattened (no clothing layers), so the
// only choice is the body. Walking and the jab are the still, moved: a bob and a lean about the feet.
//
// The look is saved on the server (migrations 052 and 053, GET/POST /api/empire/look) and chosen in the inventory's
// Style panel. (The module keeps its first name, after the first character art, Kian.)

export const CANVAS_W = 320, CANVAS_H = 640;
const FRAME_W = 320, FRAME_H = 640, COLS = 6, FRAMES = 24, FPS = 8;
const FEET_X = 160, FEET_Y = 614;
// Where the figure is in the canvas, whatever the pose (for cropping it).
export const FIGURE_BOX = { x: 22, y: 10, w: 276, h: 626 };

import { LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS, KEYS, choices, cleanLook as clean, type Look } from "./wardrobe.js";
export { LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS };
export type KianLook = Look;
import { applyWear, worn, wearKey, type Wear } from "./wear.js";
import { rememberBody } from "./loadstage.js";
import { loadWardrobe, wardrobe, houseLook, hasMotion, rigDraw } from "./npclooks.js";
export const cleanLook = (x: unknown): KianLook => clean(x);
export function randomLook(): KianLook {
  const out: KianLook = {};
  for (const k of KEYS) out[k] = Math.floor(Math.random() * choices(k));
  return out;
}
export const sameLook = (a: KianLook, b: KianLook): boolean => KEYS.every((k) => a[k] === b[k]);

const TAU = 2 * Math.PI;
function layer(w: number, h: number): HTMLCanvasElement { return Object.assign(document.createElement("canvas"), { width: w, height: h }); }

// The pictures, loaded once: for each body, its still and its idle sheet.
interface Art { front: HTMLCanvasElement; idle: HTMLCanvasElement }
let art: Promise<Art[]> | null = null;
function picture(name: string): Promise<HTMLImageElement> {
  const im = new Image();
  im.src = new URL(`art/people/${name}.webp`, document.baseURI).href;
  // (a large sheet can be dropped by the decoder during a busy preload; a fully loaded image still draws)
  return im.decode().then(() => im, (error: unknown) => {
    if (!im.complete || !im.naturalWidth || !im.naturalHeight) throw error;
    return im;
  });
}
// (the wardrobe's live rig, the OD Wardrobe pack: the still and the idle loop rendered from it once, in this canvas's
// layout: 320 x 640 frames, feet at (160, 614), the figure 586 tall)
function loadArt(): Promise<Art[]> {
  art ??= loadWardrobe().then((w) => {
    if (!w) throw new Error("no wardrobe");
    return [0, 1].map((body) => {
      const look = w.basics(body as 0 | 1), tmp = document.createElement("canvas"), k = 586 / 428;
      const put = (c: CanvasRenderingContext2D, phase: number, ox: number, oy: number): void => {
        w.animate(tmp, look, 0, "idle", phase, false);
        c.drawImage(tmp, ox + FEET_X - 168 * k, oy + FEET_Y - 474 * k, tmp.width * k, tmp.height * k);
      };
      const front = layer(FRAME_W, FRAME_H), idle = layer(FRAME_W * COLS, FRAME_H * Math.ceil(FRAMES / COLS));
      put(front.getContext("2d")!, 0, 0, 0);
      const ic = idle.getContext("2d")!;
      for (let f = 0; f < FRAMES; f++) put(ic, f / FRAMES, (f % COLS) * FRAME_W, Math.floor(f / COLS) * FRAME_H);
      return { front, idle };
    });
  });
  art.catch(() => { art = null; });   // try again next time
  return art;
}

// The real walks (owner, 2026-12-15, "FullBody-Walk" and "Female-Walk"; tools/assets/fullbody_walk.py): <body>-walk.webp
// is 8 rows (facing S, SE, E, NE, N, NW, W, SW on the screen) of 8 frames, <body>-stand.webp one standing pose per row.
// Cells are 168 x 252 with the feet at (84, 237); both bodies share one scale (the man is 215 px from hair to feet).
const W8_CELL_W = 168, W8_CELL_H = 252, W8_FEET_X = 84, W8_FEET_Y = 236.9, W8_FIGURE = 215.2;
const OLD_FIGURE = 586;   // the still's figure, hair to feet (28 .. 614), the scale both must share
interface Walk8 { walk: HTMLImageElement; stand: HTMLImageElement }
const walk8 = new Map<string, Promise<Walk8>>();
function loadWalk8(body: string): Promise<Walk8> {
  let p = walk8.get(body);
  if (!p) {
    p = Promise.all([picture(`${body}-walk`), picture(`${body}-stand`)]).then(([walk, stand]) => ({ walk, stand }));
    walk8.set(body, p);
    p.catch(() => walk8.delete(body));
  }
  return p;
}
// The row for moving (dx, dy) on the screen (y down), or null when not moving.
export function dir8(dx: number, dy: number): number | null {
  if (Math.abs(dx) + Math.abs(dy) < 1e-6) return null;
  return (Math.round(Math.atan2(dx, dy) / (Math.PI / 4)) + 8) % 8;
}
// The old two-way side for a row (0: the screen's right, 1: its left), or `keep` for straight up or down.
export function sideOfRow(row: number, keep: number): number { return row >= 1 && row <= 3 ? 0 : row >= 5 ? 1 : keep; }
// The picture to draw and its width for a height of h: the 8-way walk when the body has it, else the old loops.
// `step` is the walk's frame (a float, grows with distance walked), `idleT` the idle loop's time in seconds.
export function pose(s: Sprites, walking: boolean, row: number, side: number, step: number, idleT: number, h: number): { img: HTMLCanvasElement; w: number } {
  if (s.walk8 && s.stand8 && s.w8 && (walking || row !== 0)) {   // (facing the camera at rest: the idle loop)
    const img = walking ? blendCells(s.walk8[row]!, step) : s.stand8[row]!;
    return { img, w: h * s.w8 / s.h };
  }
  if (s.walk8 && !walking) side = 0;
  const set = walking ? s.walk[side]! : s.idle[side]!;
  const f = walking ? Math.floor(step) % set.length : Math.floor(idleT * s.idleFps) % set.length;
  return { img: set[f] ?? s.still[side]!, w: h * s.w / s.h };
}

// a looping set of cells at a fractional step: the nearer cell, with the next one blended over it (FRAME_BLEND), drawn
// into one of a few scratch canvases (the caller draws it at once, as with any cell)
const blendRing: HTMLCanvasElement[] = [];
let blendAt = 0;
function blendCells(cells: HTMLCanvasElement[], step: number): HTMLCanvasElement {
  const n = cells.length, f = ((Math.floor(step) % n) + n) % n, t = step - Math.floor(step);
  if (!FRAME_BLEND || n < 2 || t < 0.04 || t > 0.96) return cells[f]!;
  const g = (f + 1) % n, near = cells[t < 0.5 ? f : g]!, far = cells[t < 0.5 ? g : f]!;
  let cv = blendRing[blendAt];
  if (!cv) { cv = document.createElement("canvas"); blendRing[blendAt] = cv; }
  blendAt = (blendAt + 1) % 8;
  if (cv.width !== near.width || cv.height !== near.height) { cv.width = near.width; cv.height = near.height; }
  const c = cv.getContext("2d")!;
  c.globalAlpha = 1; c.clearRect(0, 0, cv.width, cv.height); c.drawImage(near, 0, 0);
  c.globalAlpha = t < 0.5 ? t : 1 - t; c.drawImage(far, 0, 0); c.globalAlpha = 1;
  return cv;
}

export type Clip = "still" | "idle" | "walk" | "jab";
export const CLIP_SECONDS: Record<Clip, number> = { still: 1, idle: FRAMES / FPS, walk: 0.9, jab: 1 };

// One drawn character on a canvas of its own (320 x 640).
export class Kian {
  readonly canvas: HTMLCanvasElement;
  private cx: CanvasRenderingContext2D;
  private art: Art[] = [];
  private cfg: KianLook = cleanLook({});
  private clip: Clip = "idle";
  facing = 1;   // 1 as drawn, -1 mirrored

  constructor(canvas?: HTMLCanvasElement) {
    this.canvas = canvas ?? layer(CANVAS_W, CANVAS_H);
    this.canvas.width = CANVAS_W; this.canvas.height = CANVAS_H;
    this.cx = this.canvas.getContext("2d")!;
    this.cx.imageSmoothingQuality = "high";
  }

  async ready(): Promise<void> { this.art = await loadArt(); }
  get look(): KianLook { return { ...this.cfg }; }
  get current(): Clip { return this.clip; }

  set(look: KianLook, clip: Clip = this.clip): void {
    this.cfg = cleanLook(look);
    this.clip = clip;
  }

  // Draws the loop at q (0..1 of the way through it).
  render(q: number): void {
    const cx = this.cx, a = this.art[this.cfg.body === 1 ? 1 : 0];
    cx.setTransform(1, 0, 0, 1, 0, 0);
    cx.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (!a) return;
    // about the feet: mirror, then the clip's lean and bob
    let lift = 0, lean = 0, squash = 1;
    if (this.clip === "walk") {
      const s = Math.sin(q * TAU);
      lift = 7 * Math.abs(Math.cos(q * TAU));
      lean = 0.035 * s;
      squash = 1 - 0.012 * Math.abs(s);
    } else if (this.clip === "jab") {
      const u = Math.sin(Math.min(q / 0.5, 1) * Math.PI);
      lean = 0.09 * u;
      lift = 3 * u;
    }
    cx.translate(FEET_X, FEET_Y - lift);
    cx.scale(this.facing === 1 ? 1 : -1, 1);
    cx.rotate(lean);
    cx.scale(1, squash);
    cx.translate(-FEET_X, -FEET_Y);
    if (this.clip === "idle") {
      const f = Math.floor(q * FRAMES) % FRAMES;
      cx.drawImage(a.idle, (f % COLS) * FRAME_W, Math.floor(f / COLS) * FRAME_H, FRAME_W, FRAME_H, 0, 0, FRAME_W, FRAME_H);
    } else {
      cx.drawImage(a.front, 0, 0, FRAME_W, FRAME_H);
    }
    cx.setTransform(1, 0, 0, 1, 0, 0);
  }

  destroy(): void { this.art = []; }
}

// Small pictures of the character for the map (the walk loop, the idle loop and standing still, facing either way),
// `h` pixels tall. `idleFps` is the idle loop's speed (frames a second).
// Combat clips (owner, 2026-12-16, "Male-Combat"; tools/assets/combat_sprites.py): <body>-punch.webp (9 frames, the
// blow lands on frame 4) and <body>-death.webp (12 frames, the last held), 8 rows like the walk, cells 294 x 294 with
// the feet at (147, 236.9), at the walk's scale. Drawn straight from the sheet (no frame canvases: 168 frames a body).
// Hurt (owner, 2026-12-16, "Male-Hurt"): 8 frames at 15 fps when a blow lands and the fighter stays up.
export const CLIP_INFO = { punch: { frames: 9, impact: 4, fps: 12 }, death: { frames: 12, impact: 11, fps: 12 }, hurt: { frames: 8, impact: 2, fps: 15 },
  surrender: { frames: 9, impact: 8, fps: 12 },   // (owner, 2026-12-16, "Male-Surrender": hands up, held)
  victory: { frames: 9, impact: 8, fps: 10 }, defeat: { frames: 9, impact: 8, fps: 10 },   // ("Male-Results", held)
  // the kick (owner's action pack, 2026-12-16: tools/assets/action_sprites.py): 9 frames, the blow on frame 4
  kick: { frames: 9, impact: 4, fps: 12 } } as const;
export const CLIP_FPS = 12;   // (punch and death; each clip has its own in CLIP_INFO)
export type CombatClip = keyof typeof CLIP_INFO;
// The owner's action pack (2026-12-16, tools/assets/action_sprites.py): more clips per body (run, search, shoved, block,
// pushes, rest, bandage, eat, drink, weapon swings, the pistol) and the zombie's own (shamble, shove, hurt, death,
// dead). Each page loads only the sheets it uses (ensureClips); clips.json has each one's frames, fps, end and event.
export interface ClipMeta { frames: number; fps: number; end: string; event: number | null }
let metaP: Promise<Record<string, Record<string, ClipMeta>>> | null = null;
export function clipMeta(): Promise<Record<string, Record<string, ClipMeta>>> {
  metaP ??= fetch(new URL("art/people/clips.json", document.baseURI).href).then((r) => r.json() as Promise<Record<string, Record<string, ClipMeta>>>).catch(() => ({}));
  return metaP;
}
export async function ensureClips(s: Sprites, names: string[]): Promise<void> {
  if (s.rig) { await rigClips(s, names); return; }
  const body = s.body ?? "male";
  const got = await Promise.all(names.map((n) => loadClip(body, n)));
  s.clips ??= {};
  names.forEach((n, i) => { if (got[i]) s.clips![n] = got[i]!; });
}
// The zombie: no walk of its own beyond the shamble (drawn with drawClip); its sheets and the scale of a body.
export async function zombieSprites(h: number, names = ["shamble", "shove", "hurt", "death", "dead"]): Promise<Sprites> {
  const out: Sprites = { walk: [[], []], idle: [[], []], still: [], h, w: Math.round(h * FIGURE_BOX.w / FIGURE_BOX.h), idleFps: FPS, body: "zombie" };
  await ensureClips(out, names);
  if (!out.clips?.shamble) throw new Error("no zombie art");
  return out;
}
const C8_CELL = 294, C8_FEET_X = 147, C8_FEET_Y = 236.9;
const clipArt = new Map<string, Promise<HTMLImageElement | null>>();
function loadClip(body: string, clip: string): Promise<HTMLImageElement | null> {
  const key = `${body}-${clip}`;
  let p = clipArt.get(key);
  if (!p) { p = picture(key).catch(() => null); clipArt.set(key, p); }
  return p;
}

export interface Sprites {
  walk: HTMLCanvasElement[][]; idle: HTMLCanvasElement[][]; still: HTMLCanvasElement[]; h: number; w: number; idleFps: number;
  // the 8-way walk (rows S, SE, E, NE, N, NW, W, SW; 8 frames each) and standing poses, w8 wide, drawn like the others
  walk8?: HTMLCanvasElement[][] | undefined; stand8?: HTMLCanvasElement[] | undefined; w8?: number | undefined;
  clips?: Partial<Record<string, HTMLImageElement>> | undefined;   // the combat and action sheets loaded for this body
  body?: string | undefined;                                         // "male", "female" or "zombie" (which sheets)
  rig?: WardrobeLook | undefined;                                    // a person on the wardrobe's live rig (no sheets)
  // the clothes' wear (wear.ts): masks by clip, the wear and its cache key; the walk's source sheets, to cut again
  wear?: Wear | null | undefined; wearK?: string | undefined; masks?: Partial<Record<string, HTMLImageElement>> | undefined;
  src8?: { walk: HTMLImageElement | HTMLCanvasElement; stand: HTMLImageElement | HTMLCanvasElement; walk0: HTMLImageElement; stand0: HTMLImageElement; h: number } | undefined;
}

// ---- wear (owner's "OpenDistrict-Wear" pack): a worn character's clips are drawn from cells made once for each wear
// (the sheet's cell and its mask's, through applyWear), at two thirds of the sheet's size, the most recent kept
const WEAR_CELL = 196, wornCells = new Map<string, HTMLCanvasElement>(), WEAR_KEEP = 320;
function wornCell(s: Sprites, clip: string, im: CanvasImageSource, mask: HTMLImageElement, col: number, row: number): HTMLCanvasElement {
  const key = `${s.body}:${clip}:${row}:${col}:${s.wearK}`;
  let cv = wornCells.get(key);
  if (cv) { wornCells.delete(key); wornCells.set(key, cv); return cv; }   // (most recently used last)
  cv = layer(WEAR_CELL, WEAR_CELL);
  const cx = cv.getContext("2d", { willReadFrequently: true })!;
  cx.imageSmoothingQuality = "high";
  cx.drawImage(im, col * C8_CELL, row * C8_CELL, C8_CELL, C8_CELL, 0, 0, WEAR_CELL, WEAR_CELL);
  const mk = layer(WEAR_CELL, WEAR_CELL), mx = mk.getContext("2d", { willReadFrequently: true })!;
  mx.imageSmoothingEnabled = false;   // (the mask is data: nearest)
  mx.drawImage(mask, col * C8_CELL, row * C8_CELL, C8_CELL, C8_CELL, 0, 0, WEAR_CELL, WEAR_CELL);
  const px = cx.getImageData(0, 0, WEAR_CELL, WEAR_CELL);
  px.data.set(applyWear(px.data, mx.getImageData(0, 0, WEAR_CELL, WEAR_CELL).data, s.wear!));
  cx.putImageData(px, 0, 0);
  wornCells.set(key, cv);
  if (wornCells.size > WEAR_KEEP) wornCells.delete(wornCells.keys().next().value!);
  return cv;
}
// A whole sheet worn (the walk and the stand: small, cut into frames afterwards)
function wornSheet(im: HTMLImageElement, mask: HTMLImageElement, w: Wear): HTMLCanvasElement {
  const cv = layer(im.naturalWidth, im.naturalHeight), cx = cv.getContext("2d", { willReadFrequently: true })!;
  cx.drawImage(im, 0, 0);
  const mk = layer(im.naturalWidth, im.naturalHeight), mx = mk.getContext("2d", { willReadFrequently: true })!;
  mx.imageSmoothingEnabled = false; mx.drawImage(mask, 0, 0, im.naturalWidth, im.naturalHeight);
  const px = cx.getImageData(0, 0, cv.width, cv.height);
  px.data.set(applyWear(px.data, mx.getImageData(0, 0, cv.width, cv.height).data, w));
  cx.putImageData(px, 0, 0);
  return cv;
}
// Puts wear on a character's clothes (null: as new). Loads the masks it needs (once); the walk and stand are cut
// again from worn sheets; the clips are worn as they are drawn.
export async function setWear(s: Sprites, w: Wear | null): Promise<void> {
  if (s.body === "zombie" || s.body === "goblin") return;  // Creature clothing is baked into the model.
  if (s.rig) { s.wear = worn(w) ? w : null; s.wearK = s.wear ? wearKey(s.wear) : undefined; return; }   // (the rig wears it itself)
  if (!worn(w)) { if (s.wear && s.src8) slice8(s, s.src8.walk0, s.src8.stand0); s.wear = null; s.wearK = undefined; return; }
  const k = wearKey(w!);
  if (k === s.wearK) return;
  const body = s.body ?? "male";
  const names = [...Object.keys(s.clips ?? {}), "walk", "stand"].filter((n) => !(s.masks && n in s.masks) && !n.endsWith("mask"));   // (a mask sheet has no wear of its own)
  const got = await Promise.all(names.map((n) => picture(`${body}-${n}-wear`).catch(() => null)));
  s.masks ??= {};
  names.forEach((n, i) => { if (got[i]) s.masks![n] = got[i]!; });
  s.wear = w; s.wearK = k;
  if (s.src8 && s.masks.walk && s.masks.stand) slice8(s, wornSheet(s.src8.walk0, s.masks.walk, w!), wornSheet(s.src8.stand0, s.masks.stand, w!));
}
function slice8(s: Sprites, walk: HTMLImageElement | HTMLCanvasElement, stand: HTMLImageElement | HTMLCanvasElement): void {
  if (!s.src8) return;
  const h = s.src8.h, sc = h / FIGURE_BOX.h, kk = OLD_FIGURE * sc / W8_FIGURE, w8 = Math.round(W8_CELL_W * kk);
  const feetY = (FEET_Y - FIGURE_BOX.y) * sc;
  const cell = (im: HTMLImageElement | HTMLCanvasElement, col: number, row: number): HTMLCanvasElement => {
    const cv = layer(w8, h), cx = cv.getContext("2d")!;
    cx.imageSmoothingQuality = "high";
    cx.drawImage(im, col * W8_CELL_W, row * W8_CELL_H, W8_CELL_W, W8_CELL_H, w8 / 2 - W8_FEET_X * kk, feetY - W8_FEET_Y * kk, W8_CELL_W * kk, W8_CELL_H * kk);
    return cv;
  };
  s.walk8 = []; s.stand8 = []; s.w8 = w8;
  for (let r = 0; r < 8; r++) {
    s.walk8.push(Array.from({ length: 8 }, (_, c) => cell(walk, c, r)));
    s.stand8.push(cell(stand, 0, r));
  }
  s.src8.walk = walk; s.src8.stand = stand;
}

// Two more people for the streets and the shops (owner: "apply all" of the unused animations;
// tools/assets/npc_varsity_bomber.py): a man in a varsity jacket and a woman in a bomber jacket, art/people/npc/<name>-walk
// and -stand in the walk's format (8 rows of 8 frames, 168 x 252). Not a look the player can wear: passers-by only.
export type NpcBody = "varsity-male" | "bomber-female";
const npcCache = new Map<string, Promise<Sprites>>();
export function npcSprites(name: NpcBody, h: number): Promise<Sprites> {
  const key = `${name}:${h}`;
  let p = npcCache.get(key);
  if (!p) {
    // (on the wardrobe's live rig: a man and a woman in everyday clothes from its catalogue, the same each time)
    p = loadWardrobe().then((w) => {
      if (!w) throw new Error("no wardrobe");
      const body = name === "bomber-female" ? 1 : 0;
      const look = houseLook("npcbody:" + name, "civilian", body ? 7717 : 3313, body as 0 | 1) ?? w.basics(body as 0 | 1);
      return rigSprites(look, h, name);
    });
    npcCache.set(key, p);
    p.catch(() => npcCache.delete(key));
  }
  return p;
}

// Draws frame `frame` of a combat clip facing `row`, for a figure drawn h tall whose picture's top-left is at
// (cx - w/2, top) like the others (pose()): the clip's feet land where the walk's feet are. False without the art.
// Frame blending (owner: "anyway to up the fps for the animations"): between two of a sheet's drawings the nearer one
// is drawn solid and the other over it, as much as the time has moved towards it, so a clip of 8 drawings moves
// smoothly at any screen rate. Off with localStorage "od.frameblend" = "0".
export let FRAME_BLEND = (() => { try { return localStorage.getItem("od.frameblend") !== "0"; } catch { return true; } })();
export function setFrameBlend(on: boolean): void { FRAME_BLEND = on; try { localStorage.setItem("od.frameblend", on ? "1" : "0"); } catch { /* private */ } }
export function drawClip(ctx: CanvasRenderingContext2D, s: Sprites, clip: string, row: number, frame: number, cx: number, top: number, h: number, loop = false): boolean {
  if (s.rig) return rigClip(ctx, s, clip, row, frame, cx, top, h, loop);
  const im = s.clips?.[clip];
  if (!im || !im.naturalWidth) return false;
  const n = Math.max(1, Math.round(im.naturalWidth / C8_CELL));   // (each sheet has its own number of frames)
  const f = Math.max(0, Math.min(n - 1, Math.floor(frame)));
  const k = OLD_FIGURE * h / (FIGURE_BOX.h * W8_FIGURE);           // sheet pixels to the screen
  const feetY = top + (FEET_Y - FIGURE_BOX.y) * h / FIGURE_BOX.h;   // where the walk's feet are drawn
  const mask = s.wear ? s.masks?.[clip] : undefined;
  const cell = (col: number): void => {
    if (mask && mask.naturalWidth) ctx.drawImage(wornCell(s, clip, im, mask, col, row), cx - C8_FEET_X * k, feetY - C8_FEET_Y * k, C8_CELL * k, C8_CELL * k);
    else ctx.drawImage(im, col * C8_CELL, row * C8_CELL, C8_CELL, C8_CELL, cx - C8_FEET_X * k, feetY - C8_FEET_Y * k, C8_CELL * k, C8_CELL * k);
  };
  const t = frame - Math.floor(frame), g = loop ? (f + 1) % n : f + 1;
  if (!FRAME_BLEND || n < 2 || t < 0.04 || t > 0.96 || frame < 0 || frame >= n - (loop ? 0 : 1) || g >= n) { cell(f); return true; }
  const near = t < 0.5 ? f : g, far = t < 0.5 ? g : f, a = t < 0.5 ? t : 1 - t;
  cell(near);
  const keep = ctx.globalAlpha;
  ctx.globalAlpha = keep * a;
  cell(far);
  ctx.globalAlpha = keep;
  return true;
}
// A person's pictures, h tall: on the wardrobe's live rig (the OD Wardrobe pack), their body's basics. The 8-way walk
// and standing poses are rendered from the rig once (the pose() helpers and portraits); every clip is drawn live from
// the rig each frame (drawClip). Scenes draw their actors on the rig directly (npclooks.ts drawPerson); this is the
// shared form the older helpers read.
export async function sprites(look: KianLook, h: number, _frames = 8): Promise<Sprites> {
  const w = await loadWardrobe();
  if (!w) throw new Error("no wardrobe");
  const body = look.body === 1 ? 1 : 0;
  return rigSprites(w.basics(body as 0 | 1), h, body ? "female" : "male");
}
const rigCache = new Map<string, Sprites>();
export function rigSprites(look: WardrobeLook, h: number, name: string): Sprites {
  const w = wardrobe()!;
  const key = `${name}|${h}|${JSON.stringify(look)}`;
  const hit = rigCache.get(key);
  if (hit) return { ...hit, clips: { ...hit.clips } };
  const sc = h / FIGURE_BOX.h, kk = OLD_FIGURE * sc / W8_FIGURE, w8 = Math.round(W8_CELL_W * kk);
  const feetY = (FEET_Y - FIGURE_BOX.y) * sc, rs = kk * W8_FIGURE / 428, tmp = document.createElement("canvas");
  const cell = (key: string, dir: number, phase: number): HTMLCanvasElement => {
    w.animate(tmp, look, dir as WardrobeDirection, key, phase, false);
    const cv = layer(w8, h), cx = cv.getContext("2d")!;
    cx.imageSmoothingQuality = "high";
    cx.drawImage(tmp, w8 / 2 - 168 * rs, feetY - 474 * rs, tmp.width * rs, tmp.height * rs);
    return cv;
  };
  const out: Sprites = { walk: [[], []], idle: [[], []], still: [], h, w: w8, idleFps: 8 / w.timing("idle").seconds, body: name, rig: look, clips: {} };
  out.stand8 = []; out.walk8 = []; out.w8 = w8;
  for (let r = 0; r < 8; r++) {
    out.stand8.push(cell("idle", r, 0));
    out.walk8.push(Array.from({ length: 8 }, (_, c) => cell("walk", r, c / 8)));
  }
  const idle = Array.from({ length: 8 }, (_, i) => cell("idle", 0, i / 8));
  for (const side of [0, 1]) { out.idle[side] = idle; out.still[side] = out.stand8[0]!; out.walk[side] = out.walk8[side ? 6 : 2]!; }
  if (rigCache.size > 24) rigCache.delete(rigCache.keys().next().value!);
  rigCache.set(key, out);
  return { ...out, clips: {} };
}
// The older sheets' names, as the rig's motions (the sheets' variants by lead foot, weapon or layer are one motion on the
// rig). A name with no motion here (layer, hand, jump-layer and mask sheets) is not given: the older code that would
// composite it is skipped and the rig draws the whole pose.
const RIG_KEY: Record<string, string> = {
  walkx: "walk", stand: "idle", front: "idle", walkkick1: "walkkick", walkkick5: "walkkick", runkick1: "runkick", runkick5: "runkick",
  walkpunch1: "walkpunch", walkpunch5: "walkpunch", runpunch1: "runpunch", runpunch5: "runpunch", baton: "batswing",
  cuffs: "pushlight", taser: "pistolhold", tocrouch: "crouch", toprone: "lowdown", crouchtoprone: "lowdown",
  pistolcrouchdown: "pistolcrouch", cartpush: "pushmedium", duck: "crouchidle", drive: "idle", walkreload: "pistolwalkreload",
  runreload: "pistolrunreload", walkshoot: "pistolwalk", runshoot: "pistolrun", strafeleft: "walkleft", straferight: "walkright",
  runstrafeleft: "runleft", runstraferight: "runright", knuckles: "punch", axeprone: "prone", batprone: "prone",
  knucklesprone: "prone", pipeprone: "prone", axecrawl: "crawl", batcrawl: "crawl", knucklescrawl: "crawl", pipecrawl: "crawl",
  pronefire: "pistolprone", pronereload: "pistolprone",
};
export const rigKeyOf = (clip: string): string | null => {
  const k = RIG_KEY[clip] ?? clip;
  return hasMotion(k) ? k : null;
};
// A clip on the rig: a 1 x 1 stand-in picture carrying its motion and its frame count (the older sheets' timing, from
// clips.json, so the game's own clocks and hit frames are kept); naturalWidth says how many frames, as a sheet would.
type RigClip = HTMLCanvasElement & { rigKey: string; frames: number; naturalWidth: number };
async function rigClips(s: Sprites, names: string[]): Promise<void> {
  const meta = await clipMeta();
  s.clips ??= {};
  for (const n of names) {
    const key = rigKeyOf(n);
    if (!key) continue;
    const frames = meta[s.body === "female" ? "female" : "male"]?.[n]?.frames ?? (CLIP_INFO as Record<string, { frames: number }>)[n]?.frames ?? 9;
    const c = layer(1, 1) as RigClip;
    c.rigKey = key; c.frames = frames;
    Object.defineProperty(c, "naturalWidth", { value: frames * C8_CELL });
    s.clips[n] = c as unknown as HTMLImageElement;
  }
}
let rigFrameC: HTMLCanvasElement | null = null;
function rigClip(ctx: CanvasRenderingContext2D, s: Sprites, clip: string, row: number, frame: number, cx: number, top: number, h: number, loop: boolean): boolean {
  const w = wardrobe(), c = s.clips?.[clip] as unknown as RigClip | undefined;
  const rigFrame = rigFrameC ??= document.createElement("canvas");
  const key = c?.rigKey ?? rigKeyOf(clip);
  if (!w || !s.rig || !key) return false;
  const n = Math.max(1, c?.frames ?? 9);
  const phase = loop ? ((frame / n) % 1 + 1) % 1 : Math.max(0, Math.min(1, frame / Math.max(1, n - 1)));
  const wear = s.wear, lvl = (part: "shirt" | "pants" | "shoes"): number => Math.round(Math.max(wear?.[part]?.damage ?? wear?.damage ?? 0, .72 * (wear?.[part]?.dirt ?? wear?.dirt ?? 0)) * .03);
  const look = wear ? { ...s.rig, shirtWear: lvl("shirt"), pantsWear: lvl("pants"), shoeWear: lvl("shoes") } : s.rig;
  void rigFrame;
  const k = OLD_FIGURE * h / (FIGURE_BOX.h * W8_FIGURE), feetY = top + (FEET_Y - FIGURE_BOX.y) * h / FIGURE_BOX.h;
  return !!rigDraw(ctx, look, row, key, phase, true, null, cx, feetY, k * W8_FIGURE);
}

// The frames of one loop (facing as drawn, or mirrored), `h` pixels tall: for scenes that need more than walking.
export async function clipFrames(look: KianLook, h: number, clip: Clip, frames = 8, facing = 1): Promise<HTMLCanvasElement[]> {
  const k = new Kian();
  try {
    await k.ready();
    const w = Math.round(h * FIGURE_BOX.w / FIGURE_BOX.h);
    k.facing = facing;
    k.set(look, clip);
    const out: HTMLCanvasElement[] = [];
    for (let i = 0; i < frames; i++) {
      k.render(i / frames);
      const cv = layer(w, h), cx = cv.getContext("2d")!;
      cx.imageSmoothingQuality = "high";
      cx.drawImage(k.canvas, FIGURE_BOX.x, FIGURE_BOX.y, FIGURE_BOX.w, FIGURE_BOX.h, 0, 0, w, h);
      out.push(cv);
    }
    return out;
  } finally {
    k.destroy();
  }
}

// ---- the signed-in player's look: loaded from the server once, saved (a moment after the last change) when changed
let mine: KianLook | null = null;
let loading: Promise<KianLook> | null = null;
let saveTimer = 0;
const listeners: Array<(l: KianLook) => void> = [];
type Get = <T>(path: string) => Promise<T>;
type Post = <T>(path: string, body: unknown) => Promise<T>;

export function myLook(): KianLook | null { return mine; }
export function onMyLook(f: (l: KianLook) => void): void { listeners.push(f); if (mine) f(mine); }
export function loadMyLook(get: Get): Promise<KianLook> {
  loading ??= get<{ look: unknown }>("/api/empire/look")
    .then((r) => cleanLook(r.look), () => cleanLook({}))
    .then((l) => { mine = l; rememberBody(l.body); for (const f of listeners) f(l); return l; });
  return loading;
}
// After signing out or in as someone else.
export function forgetMyLook(): void { mine = null; loading = null; }
export function setMyLook(l: KianLook, post: Post, onError?: (e: unknown) => void): void {
  mine = cleanLook(l);
  rememberBody(mine.body);   // (for the loading screens: loadstage.ts)
  for (const f of listeners) f(mine);
  clearTimeout(saveTimer);
  const body = mine;
  saveTimer = window.setTimeout(() => { post("/api/empire/look", body).catch((e) => onError?.(e)); }, 700);
}
