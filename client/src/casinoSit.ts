// Sitting at a casino table: the casino motion pack (owner, 2026-12-18: the faked sit "doesn't look right"; the pack was
// made by ChatGPT to the owner's spec). Its motion is drawn on the wardrobe's live rig (art/outfit8/wardrobe.js,
// seatAnimate: the pack's actor.js tracks put on the rig), so every outfit sits in its own clothes: sit_down (the last
// half-turn from facing the chair, then down onto the cushion), seated_idle (a breathing loop), stand_up, and the seated
// actions place_bet, tap_table, wave_flat, small_cheer and slump. The rig's frame puts the floor under the middle of
// the seat at its feet point and the seat contact (the pack chair's gold marker) at c.seatSocket, 85 frame pixels above
// it; the standing feet before the sit and after the rise are 73 frame pixels in front of the seat, toward the table.
// One timeline for the floor (casinoFloor.ts) and the table view (casinoRoom.ts), for you and for the other players.
// The pack's chair (art/casino/seat: its shadow, behind and foreground layers, at half the pack's size) is the table
// view's chair; the floor keeps the Grand Hall's own stools (casinoChairs.ts), which are drawn for the floor's camera.
import { wardrobe, rigDraw, drawPerson } from "./npclooks.js";

/** How long sitting down and getting up take (the pack's clips: 114 and 84 frames at 60 Hz). */
export const SIT_DOWN_SECONDS = 114 / 60, STAND_UP_SECONDS = 84 / 60;
/** The seated actions' lengths (seconds), and the idle loop's. */
export const SEAT_ACT_SECONDS: Record<string, number> = { place_bet: 108 / 60, tap_table: 66 / 60, wave_flat: 78 / 60, small_cheer: 90 / 60, slump: 114 / 60 };
export const IDLE_SECONDS = 168 / 60;
const FRAME_H = 428, CONTACT = 85, FEET = 474, STAND_F = 73, DEPTH = .24;
const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** The clip and its phase on the way down (k 0 .. 1 over the sit) or up (k 1 .. 0 over the rise), else seated. */
export function sitClip(k: number, phase: string): { key: string; phase: number } {
  if (phase === "up") return { key: "stand_up", phase: clamp(1 - k) };
  if (k < 1) return { key: "sit_down", phase: clamp(k) };
  return { key: "seated_idle", phase: 0 };
}
/** Where the standing feet are (before the sit, after the rise) from the seat contact, in screen pixels, for a figure
 *  `h` tall facing `row` (the seated row: S, SE, E, NE, N, NW, W, SW): the pack's 146 units toward the table. */
export function standFeet(row: number, h: number): [number, number] {
  const d = ((Math.round(row) % 8) + 8) % 8, a = d * Math.PI / 4, k = h / FRAME_H;
  return [STAND_F * Math.sin(a) * k, (CONTACT + DEPTH * STAND_F * Math.cos(a)) * k];
}
/** The direction to face standing at that spot before sitting down: toward the chair (the pack's sit starts there). */
export const facingChair = (row: number): number => (Math.round(row) + 4) % 8;

// Seated idle frames, kept per look, row and size: the loop is 2.8 s, 28 poses; each is posed once and reused (the
// rig's pose costs a few milliseconds; a table of breathing guests would otherwise pose every few frames). A new pose
// at most two a frame; until a frame is posed, the nearest one posed is drawn.
const IDLE_FRAMES = 28;
type Loop = { at: Array<HTMLCanvasElement | undefined>; w: number; h: number; fx: number; fy: number };
const loops = new Map<string, Loop>();
let loopFrame = -1, posed = 0;
function idleFrame(look: WardrobeLook, row: number, h: number, scale: number, phase: number): { cv: HTMLCanvasElement; l: Loop } | null {
  const key = JSON.stringify(look) + "|" + row + "|" + Math.round(h * scale);
  let l = loops.get(key);
  if (!l) {
    const k = h / FRAME_H, sc = Math.min(1.5, k * scale);
    l = { at: [], w: Math.ceil(588 * sc), h: Math.ceil(588 * sc), fx: 294 * sc, fy: FEET * sc };
    if (loops.size > 40) loops.delete(loops.keys().next().value!);
    loops.set(key, l);
  }
  const i = Math.floor((phase - Math.floor(phase)) * IDLE_FRAMES) % IDLE_FRAMES;
  if (!l.at[i]) {
    const fid = Number(document.timeline?.currentTime ?? performance.now());
    if (fid !== loopFrame) { loopFrame = fid; posed = 0; }
    if (posed < 2) {
      posed++;
      const cv = document.createElement("canvas"); cv.width = l.w; cv.height = l.h;
      const sc = l.fx / 294, c = cv.getContext("2d")!;
      c.setTransform(sc / (h / FRAME_H), 0, 0, sc / (h / FRAME_H), 0, 0);
      if (!rigDraw(c, look, row, "seated_idle", i / IDLE_FRAMES, true, null, 294 * h / FRAME_H, FEET * h / FRAME_H, h, "auto", undefined, undefined, 99)) return null;
      l.at[i] = cv;
    }
  }
  for (let n = 0; n < IDLE_FRAMES; n++) { const cv = l.at[(i - n + IDLE_FRAMES) % IDLE_FRAMES]; if (cv) return { cv, l }; }
  return null;
}
/** Draws someone seated (or sitting down, getting up, in a seated action) in their look, the seat contact at (cx, cy),
 *  `h` tall (the rig figure's height), facing `row`. An idle loop is drawn from kept frames; a one-shot clip is posed
 *  live (through the actor's kept pose, npclooks.ts). Returns the carried chips' place (place_bet), or false while the
 *  wardrobe loads. */
export function drawSeated(g: CanvasRenderingContext2D, look: WardrobeLook, row: number, key: string, phase: number,
  cx: number, cy: number, h: number, actor?: object): { chip: [number, number] | null } | false {
  if (!wardrobe()) return false;
  const k = h / FRAME_H, fx = cx, fy = cy + CONTACT * k;
  if (key === "seated_idle") {
    const m = g.getTransform(), scale = Math.max(.05, Math.hypot(m.a, m.b));
    const f = idleFrame(look, row, h, scale, phase);
    if (!f) return false;
    const s = f.l.fx / 294 / k;   // (the kept frame's pixels per figure pixel)
    g.drawImage(f.cv, fx - f.l.fx / s, fy - f.l.fy / s, f.l.w / s, f.l.h / s);
    return { chip: null };
  }
  let chip: [number, number] | null = null;
  // (the bet's chips follow the hand: posed every frame; the rest through the actor's kept pose when there is one)
  if (actor && key !== "place_bet") return drawPerson(g, look, key, row, clamp(phase), fx, fy, h, false, undefined, actor) ? { chip: null } : false;
  const frame = rigDraw(g, look, row, key, clamp(phase), true, null, fx, fy, h);
  if (!frame) return false;
  const cs = (frame as unknown as { chipSocket?: [number, number] | null }).chipSocket;
  if (cs) chip = [fx + (cs[0] - 294) * k, fy + (cs[1] - FEET) * k];
  return { chip };
}

// ---- the pack's chair (the table view): three layers a view, at half the pack's 672 x 1008 frame, cropped; the
// offsets put each crop back in that half-size frame, whose seat contact is the pack's chairContact / 2.
type View = "side" | "back_three_quarter" | "back";
const CROP: Record<string, [number, number]> = { "side-shadow": [67, 439], "side-behind": [58, 285], "side-foreground": [58, 289],
  "back_three_quarter-shadow": [78, 453], "back_three_quarter-behind": [69, 312], "back_three_quarter-foreground": [69, 311],
  "back-shadow": [105, 462], "back-behind": [96, 338], "back-foreground": [96, 327] };
const CONTACT_AT: Record<View, [number, number]> = { side: [130, 371.5], back_three_quarter: [141.13, 386], back: [168, 395] };
const art = new Map<string, HTMLImageElement>();
let chipArt: HTMLImageElement | null = null;
function pic(name: string): HTMLImageElement {
  let im = art.get(name);
  if (!im) { im = new Image(); im.src = new URL(`art/casino/seat/${name}.webp`, document.baseURI).href; art.set(name, im); }
  return im;
}
/** The pack's view for a seated row seen from behind the players (the table view's rows 2 .. 6), and its mirror. */
export function chairView(row: number): { view: View; mirror: boolean } | null {
  const d = ((Math.round(row) % 8) + 8) % 8, j = d > 4 ? 8 - d : d;
  const view = j === 2 ? "side" : j === 3 ? "back_three_quarter" : j === 4 ? "back" : null;
  return view ? { view, mirror: d > 4 } : null;
}
/** One layer of the pack's chair, its seat contact at (cx, cy), for a figure `h` tall (the rig figure's height). */
export function paintSeatChair(g: CanvasRenderingContext2D, row: number, layer: "shadow" | "behind" | "foreground", cx: number, cy: number, h: number): void {
  const cv = chairView(row);
  if (!cv) return;
  const im = pic(cv.view + "-" + layer);
  if (!im.complete || !im.naturalWidth) return;
  const k = h / FRAME_H, [ox, oy] = CROP[cv.view + "-" + layer]!, [sx, sy] = CONTACT_AT[cv.view];
  g.save(); g.translate(cx, cy); if (cv.mirror) g.scale(-1, 1); g.scale(k, k);
  g.drawImage(im, ox - sx, oy - sy, im.naturalWidth, im.naturalHeight);
  g.restore();
}
/** The near edge of the chair goes behind the figure while it stands right in front of it, on the way in or out. */
export const nearEdgeBehind = (key: string, phase: number, row: number): boolean => {
  const d = ((Math.round(row) % 8) + 8) % 8, j = d > 4 ? 8 - d : d;
  return j < 2 && ((key === "sit_down" && phase < .67) || (key === "stand_up" && phase > .52));
};
/** The pack's chip stack, carried under the betting hand (place_bet), centred on (x, y), for a figure `h` tall. */
export function paintCarriedChips(g: CanvasRenderingContext2D, x: number, y: number, h: number): void {
  chipArt ??= pic("chips");
  if (!chipArt.complete || !chipArt.naturalWidth) return;
  const k = h / FRAME_H * .5;
  g.drawImage(chipArt, x - chipArt.naturalWidth * k / 2, y - chipArt.naturalHeight * k / 2, chipArt.naturalWidth * k, chipArt.naturalHeight * k);
}
/** Loads the chair and chip pictures ahead (the table view). */
export function warmSeatArt(): void { for (const n of Object.keys(CROP)) pic(n); chipArt ??= pic("chips"); }
