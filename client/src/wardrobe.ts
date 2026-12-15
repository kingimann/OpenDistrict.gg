// The player's look (owner, 2026-12-15: "remove your customisations"): the character is one of the two painted figures
// (client/art/people), a man or a woman, drawn as painted. The only change made to the art is the blink: the same
// figure with the eyes shut. New looks come as new art. The number is what the server keeps (migrations 052, 053).

export type Look = Record<string, number>;
type RGB = [number, number, number];

export const LOOK_PARTS: Record<string, string[]> = { body: ["Man", "Woman"] };
export const LOOK_TONES: Record<string, string[]> = {};
export const LOOK_LABEL: Record<string, string> = { body: "Body" };
export const KEYS = Object.keys(LOOK_PARTS);
export const PRESETS: Record<string, Partial<Look>> = {};
export const choices = (k: string): number => (LOOK_PARTS[k] ?? LOOK_TONES[k])!.length;
export function cleanLook(x: unknown): Look {
  const src = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const out: Look = {};
  for (const k of KEYS) {
    const v = src[k];
    out[k] = typeof v === "number" && Number.isInteger(v) && v >= 0 && v < choices(k) ? v : 0;
  }
  return out;
}

// Where the eyes are on each figure (in its 1024 x 1536 frame): centre, half width, half height.
const EYES: Array<{ eyes: Array<[number, number, number, number]>; wing: boolean }> = [
  { eyes: [[473, 236, 29, 17], [556, 235, 29, 17]], wing: false },
  { eyes: [[474, 293, 29, 19], [556, 292, 29, 19]], wing: true },
];
const W = 1024, H = 1536, CX = 512;
const SKIN: RGB = [239, 145, 79];
const rgb = (t: RGB, k = 1): string => `rgb(${Math.round(Math.min(255, t[0] * k))},${Math.round(Math.min(255, t[1] * k))},${Math.round(Math.min(255, t[2] * k))})`;
function layer(): HTMLCanvasElement { return Object.assign(document.createElement("canvas"), { width: W, height: H }); }

// The figure with the eyes shut (for the blink): lids in the skin's colour and a lash line.
function lids(ctx: CanvasRenderingContext2D, body: number): void {
  const B = EYES[body === 1 ? 1 : 0]!;
  for (const [cx, cy, rx, ry] of B.eyes) {
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = rgb(SKIN, 0.9); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - rx + 1, cy + 1); ctx.quadraticCurveTo(cx, cy + 10, cx + rx - 1, cy + 1);
    if (B.wing) { const o = cx < CX ? -1 : 1; ctx.moveTo(o < 0 ? cx - rx + 1 : cx + rx - 1, cy + 1); ctx.lineTo(cx + o * (rx + 9), cy - 6); }
    ctx.strokeStyle = "#1a1210"; ctx.lineWidth = 4.5; ctx.lineCap = "round"; ctx.stroke();
  }
}

// The figure as painted, with the eyes open and shut.
export function dress(img: CanvasImageSource, raw: Look): { open: HTMLCanvasElement; shut: HTMLCanvasElement } {
  const body = cleanLook(raw).body!;
  const out = (eyesShut: boolean): HTMLCanvasElement => {
    const c = layer(), x = c.getContext("2d")!;
    x.drawImage(img, 0, 0);
    if (eyesShut) lids(x, body);
    return c;
  };
  return { open: out(false), shut: out(true) };
}
