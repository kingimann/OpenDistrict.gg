// The player's wardrobe (owner, 2026-12-15: "add different clothing, hair styles, shoes", "full character customisation
// no height"): what the character (kian.ts) wears and looks like. The art is two painted figures (client/art/people), a
// man and a woman in a tee, jeans and sneakers. Every choice is made from them, in their style:
//  - colours: each painted part (skin, hair, tee, jeans, shoes) is recoloured, keeping the art's shading (the chosen
//    colour times how light the painted pixel is against the part's base colour);
//  - clothes that cover more or less of the body repaint parts of the figure as another part: long sleeves paint the
//    arms as the top, a tank top paints the sleeves as skin, a beard paints the jaw as hair (the shading carries over);
//  - new shapes (hair styles, a hood, pockets, boots, hats, glasses, bare legs under shorts) are drawn in the art's
//    manner: a flat colour, one darker shade, a thick dark outline.
// Everything is drawn into the figure's own frame (1024 x 1536) before it is bent into the idle and walk loops, so it
// moves with the body. The numbers are what the server keeps (migrations 052, 053: look_parts must match these lists).

export type Look = Record<string, number>;
type RGB = [number, number, number];
interface Choice { name: string; rgb: RGB }
const c = (name: string, rgb: RGB): Choice => ({ name, rgb });

const SKIN = [c("Tan", [239, 145, 79]), c("Light", [247, 200, 166]), c("Medium", [218, 153, 104]), c("Brown", [166, 100, 60]), c("Deep", [104, 62, 40])];
const HAIR = [c("Dark brown", [70, 47, 43]), c("Black", [32, 28, 30]), c("Blonde", [214, 170, 98]), c("Auburn", [138, 58, 34]),
  c("Grey", [150, 150, 156]), c("Platinum", [232, 226, 214])];
const CLOTH = [c("White", [255, 243, 233]), c("Black", [52, 52, 58]), c("Grey", [168, 170, 176]), c("Red", [204, 52, 48]),
  c("Navy", [44, 62, 112]), c("Green", [56, 128, 78]), c("Gold", [232, 184, 72]), c("Purple", [120, 72, 160])];
const PANTS = [c("Blue denim", [64, 89, 131]), c("Black", [44, 44, 50]), c("Light wash", [122, 156, 198]), c("Khaki", [176, 152, 104]),
  c("Olive", [96, 104, 62]), c("Grey", [110, 112, 120])];
const SHOES = [c("White", [250, 246, 240]), c("Black", [48, 48, 54]), c("Red", [210, 56, 50]), c("Blue", [60, 104, 200]), c("Tan", [176, 120, 70])];

// What the player picks: shapes (styles) and colours. 0 is always the figure as painted.
export const LOOK_PARTS: Record<string, string[]> = {
  body: ["Man", "Woman"],
  hairStyle: ["Natural", "Buzz cut", "Short crop", "Afro", "Long", "Bun", "Locs", "Mohawk"],
  facial: ["None", "Stubble", "Beard", "Goatee", "Moustache"],
  topStyle: ["T-shirt", "Long sleeve", "Tank top", "Hoodie", "Open jacket"],
  legStyle: ["Jeans", "Track pants", "Cargo pants", "Shorts"],
  shoeStyle: ["Sneakers", "High-tops", "Boots"],
  hat: ["None", "Cap", "Beanie"],
  glasses: ["None", "Glasses", "Sunglasses"],
};
const TONES: Record<string, Choice[]> = { skin: SKIN, hair: HAIR, top: CLOTH, pants: PANTS, shoes: SHOES, hatColour: CLOTH };
export const LOOK_TONES: Record<string, string[]> = Object.fromEntries(Object.entries(TONES).map(([k, v]) => [k, v.map((x) => x.name)]));
export const LOOK_LABEL: Record<string, string> = {
  body: "Body", hairStyle: "Hair", facial: "Facial hair", topStyle: "Top", legStyle: "Bottoms", shoeStyle: "Shoes", hat: "Hat",
  glasses: "Glasses", skin: "Skin", hair: "Hair colour", top: "Top colour", pants: "Bottoms colour", shoes: "Shoe colour", hatColour: "Hat colour",
};
export const KEYS = [...Object.keys(LOOK_PARTS), ...Object.keys(LOOK_TONES)];
export const PRESETS: Record<string, Partial<Look>> = {
  Classic: {},
  Hustler: { topStyle: 4, top: 1, legStyle: 0, pants: 1, shoeStyle: 2, shoes: 1, glasses: 2, facial: 2 },
  "Street kid": { topStyle: 3, top: 3, legStyle: 1, pants: 1, shoeStyle: 1, shoes: 0, hat: 1, hatColour: 1 },
  Summer: { topStyle: 2, top: 6, legStyle: 3, pants: 3, shoeStyle: 0, glasses: 2 },
  Worker: { topStyle: 1, top: 2, legStyle: 2, pants: 4, shoeStyle: 2, shoes: 4, hat: 2, hatColour: 4 },
};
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

// ---- the two figures, measured (in the 1024 x 1536 frame)
interface Body {
  skull: { cx: number; cy: number; rx: number; ry: number };   // the head's outline (with her hair)
  hairline: number;            // where hair would start on the forehead
  eyes: Array<[number, number, number, number]>;   // centre, half width, half height
  wing: boolean;               // liner on the lids
  mouth: [number, number];
  jaw: number;                 // the chin's bottom
  neck: number;                // where the tee's collar is
  sleeve: number;              // the sleeves' end
  wrist: number;
  hem: number;                 // the tee's bottom
  knee: number;
  ankle: number;               // the jeans' bottom
  shoeTop: number;
  feet: Array<[number, number]>;   // each shoe's centre
}
const BODY: Body[] = [
  { skull: { cx: 512, cy: 200, rx: 95, ry: 95 }, hairline: 160, eyes: [[473, 236, 29, 17], [556, 235, 29, 17]], wing: false,
    mouth: [512, 298], jaw: 322, neck: 384, sleeve: 612, wrist: 905, hem: 815, knee: 1130, ankle: 1372, shoeTop: 1380,
    feet: [[352, 1462], [669, 1462]] },
  { skull: { cx: 513, cy: 218, rx: 108, ry: 106 }, hairline: 210, eyes: [[474, 293, 29, 19], [556, 292, 29, 19]], wing: true,
    mouth: [512, 355], jaw: 378, neck: 430, sleeve: 588, wrist: 900, hem: 800, knee: 1130, ankle: 1372, shoeTop: 1380,
    feet: [[368, 1462], [653, 1462]] },
];
const W = 1024, H = 1536, CX = 512;
const LINE = "#120d0c";
const rgb = (t: RGB, k = 1): string => `rgb(${Math.round(Math.min(255, t[0] * k))},${Math.round(Math.min(255, t[1] * k))},${Math.round(Math.min(255, t[2] * k))})`;
function layer(): HTMLCanvasElement { return Object.assign(document.createElement("canvas"), { width: W, height: H }); }

// What a painted pixel is: "" (outline, face lines, eyes: kept), skin, hair, top, pants, shoes.
function hueOf(r: number, g: number, b: number): [number, number, number] {
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), v = mx / 255, s = mx ? (mx - mn) / mx : 0;
  let h = 0;
  if (mx !== mn) {
    if (mx === r) h = ((g - b) / (mx - mn) + 6) % 6; else if (mx === g) h = (b - r) / (mx - mn) + 2; else h = (r - g) / (mx - mn) + 4;
    h *= 60;
  }
  return [h, s, v];
}
function partOf(r: number, g: number, b: number, y: number, woman: boolean, inFace: boolean): string {
  const [h, s, v] = hueOf(r, g, b);
  if (v < 0.13) return "";
  if (s < 0.22 && v > 0.5) return y > 1360 ? "shoes" : y < 1000 && y > (woman ? 405 : 372) ? "top" : "";
  if (h > 195 && h < 240 && s > 0.25) return "pants";
  if (woman && y < 450 && !inFace && v < 0.62 && (s < 0.52 || v < 0.36) && (h < 34 || h > 340 || s < 0.25)) return "hair";
  if (h >= 8 && h <= 42 && s > 0.3 && v > 0.3) return "skin";
  return "";
}
const BASE: Record<string, RGB> = { skin: [239, 145, 79], hair: [70, 47, 43], top: [255, 243, 233], pants: [64, 89, 131], shoes: [250, 246, 240] };
const lum = (t: RGB): number => 0.3 * t[0] + 0.58 * t[1] + 0.12 * t[2];

// ---- drawing in the art's manner
function shape(ctx: CanvasRenderingContext2D, path: Path2D, fill: string, line = 7): void {
  ctx.fillStyle = fill; ctx.fill(path);
  if (line) { ctx.lineWidth = line; ctx.strokeStyle = LINE; ctx.lineJoin = "round"; ctx.lineCap = "round"; ctx.stroke(path); }
}
// a darker band inside a shape, on the side away from the light (the art is lit from the left)
function shade(ctx: CanvasRenderingContext2D, path: Path2D, col: string, x0: number, x1: number): void {
  ctx.save(); ctx.clip(path);
  const g = ctx.createLinearGradient(x0, 0, x1, 0);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.55, "rgba(0,0,0,0)"); g.addColorStop(0.56, col); g.addColorStop(1, col);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); ctx.restore();
}

// ---- hair
const SCALP = 0.9;   // her scalp under the painted hair's volume, as a share of the head's outline (B.skull)
// Hair is drawn the way the art paints the woman's: a flat colour, a soft darker side away from the light (the art is
// lit from the upper left), a light sheen, a thick outline, and a few inner strand lines. The hairline sits well above
// the brows and curves down to the temples, so a style frames the face instead of sitting on it like a helmet.
interface Tones { base: string; dark: string; deep: string; light: string; rgb: RGB }
const tones = (h: RGB): Tones => ({ base: rgb(h), dark: rgb(h, 0.74), deep: rgb(h, 0.55), light: rgb([h[0] + 70, h[1] + 62, h[2] + 56], 1), rgb: h });

// soft shading inside a hair shape: darker towards the lower right, a sheen arc on the upper left
function hairShade(ctx: CanvasRenderingContext2D, p: Path2D, t: Tones, cx: number, cy: number, r: number, sheen = true): void {
  ctx.save(); ctx.clip(p);
  const g = ctx.createRadialGradient(cx - r * 0.35, cy - r * 0.45, r * 0.25, cx - r * 0.1, cy - r * 0.1, r * 1.45);
  g.addColorStop(0, "rgba(0,0,0,0)"); g.addColorStop(0.55, "rgba(0,0,0,0)"); g.addColorStop(1, t.dark);
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  void sheen;   // (a gloss arc made hair read as a helmet: highlights are strands now, see flow)
  ctx.restore();
}
// Hair's lines: the thick outline only where the hair is the figure's silhouette (outside the head); where it meets the
// face (the hairline, the fringe) a thin line in the hair's own darkest shade, so it grows from the skin rather than
// sitting on it.
function hairLine(ctx: CanvasRenderingContext2D, p: Path2D, B: Body, t: Tones, line = 7): void {
  const { cx, cy, rx, ry } = B.skull;
  ctx.save(); ctx.lineJoin = "round"; ctx.lineCap = "round";
  ctx.strokeStyle = t.deep; ctx.lineWidth = 3; ctx.stroke(p);
  const out = new Path2D(); out.rect(0, 0, W, H); out.ellipse(cx, cy + 4, rx - 5, ry - 3, 0, 0, Math.PI * 2);
  ctx.clip(out, "evenodd"); ctx.strokeStyle = LINE; ctx.lineWidth = line; ctx.stroke(p);
  ctx.restore();
}
function hairFill(ctx: CanvasRenderingContext2D, p: Path2D, B: Body, t: Tones, cx: number, cy: number, r: number): void {
  ctx.fillStyle = t.base; ctx.fill(p); hairShade(ctx, p, t, cx, cy, r, false); hairLine(ctx, p, B, t);
}
// strands flowing from the parting (px, py) out to the edge of the hair: dark lines, and a few light ones on the lit side
function flow(ctx: CanvasRenderingContext2D, p: Path2D, B: Body, t: Tones, px: number, py: number, n = 9, reach = 1): void {
  const { cx, cy, rx } = B.skull;
  ctx.save(); ctx.clip(p); ctx.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const k = (i + 0.5) / n, ex = cx - rx * 1.05 + k * rx * 2.1, ey = B.hairline + 6 + Math.abs(k - 0.5) * (cy - B.hairline) * 1.6 * reach;
    const mx = px + (ex - px) * 0.35 + (ex < px ? -18 : 18), my = py + (ey - py) * 0.2;
    ctx.globalAlpha = 0.55; ctx.strokeStyle = t.deep; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(px + (k - 0.5) * 16, py); ctx.quadraticCurveTo(mx, my, ex, ey); ctx.stroke();
    if (i === 1 || i === 2 || i === 4) {   // light strands, offset a little
      ctx.globalAlpha = 0.28; ctx.strokeStyle = t.light; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.moveTo(px + (k - 0.5) * 16 + 10, py + 6); ctx.quadraticCurveTo(mx + 12, my + 6, ex + 12, ey - 14); ctx.stroke();
    }
  }
  ctx.restore();
}
function strokes(ctx: CanvasRenderingContext2D, p: Path2D, t: Tones, lines: number[][], width = 4): void {
  ctx.save(); ctx.clip(p); ctx.strokeStyle = t.deep; ctx.lineWidth = width; ctx.lineCap = "round"; ctx.globalAlpha = 0.8;
  for (const l of lines) { ctx.beginPath(); ctx.moveTo(l[0]!, l[1]!); ctx.quadraticCurveTo(l[2]!, l[3]!, l[4]!, l[5]!); ctx.stroke(); }
  ctx.restore();
}
function strand(ctx: CanvasRenderingContext2D, pts: number[], width: number, fill: string): void {
  const p = new Path2D(); p.moveTo(pts[0]!, pts[1]!);
  for (let i = 2; i + 3 < pts.length; i += 4) p.quadraticCurveTo(pts[i]!, pts[i + 1]!, pts[i + 2]!, pts[i + 3]!);
  ctx.lineCap = "round"; ctx.lineJoin = "round";
  ctx.strokeStyle = LINE; ctx.lineWidth = width + 9; ctx.stroke(p);
  ctx.strokeStyle = fill; ctx.lineWidth = width; ctx.stroke(p);
}

// The hair over the scalp, as a path: `lift` above the skull for volume, `sides` how far down the temples it comes,
// `fringe` how the front edge runs ("arc": a soft curve up from the temples; "jag": short pointed tips; "part": a
// side-swept edge).
function cap(B: Body, lift: number, sides = 0.2, fringe: "arc" | "jag" | "part" = "arc"): Path2D {
  const { cx, cy, rx, ry } = B.skull, p = new Path2D();
  const L = cx - rx - 3 - lift * 0.25, R = cx + rx + 3 + lift * 0.25, top = cy - ry - lift, hl = B.hairline;
  const ty = cy + ry * (sides + (B.wing ? 0.3 : 0));   // where the hair at the temples stops (on her, down to the ears: her temples have no outline of their own)
  p.moveTo(L + 4, ty);
  p.bezierCurveTo(L - lift * 0.3, cy - ry * 0.55, cx - rx * 0.75, top, cx, top);
  p.bezierCurveTo(cx + rx * 0.75, top, R + lift * 0.3, cy - ry * 0.55, R - 4, ty);
  p.quadraticCurveTo(R - 12, ty - 8, R - 16, ty - 30);            // a sideburn in front of the ear, up to the temple
  // the front edge, right to left, as small wisps: amp is how far each tip hangs, sweep which way it leans
  // jag: a cropped fringe of short tufts; part: parted off the face, highest at the parting; arc: pulled back, a
  // clean hairline. Right to left.
  if (fringe === "jag") {
    const amp = 22, n = 7, edge = (k: number): number => hl - 10 + Math.abs(k - 0.5) * 2 * 14;
    p.quadraticCurveTo(R - 18, hl + 4, cx + rx * 0.8, edge(0.9));
    let px = cx + rx * 0.8, py = edge(0.9);
    for (let i = 1; i <= n; i++) {
      const k = 0.9 - (i / n) * 0.8, x = cx - rx + k * 2 * rx, y = edge(k), a = amp * (0.7 + 0.3 * ((i * 7) % 3) / 2);
      const tx = (px + x) / 2 + (k - 0.5) * 12, tyy = Math.max(py, y) + a;
      p.quadraticCurveTo(px - 2, (py + tyy) / 2 + 2, tx, tyy);
      p.quadraticCurveTo((tx + x) / 2, (tyy + y) / 2 - 4, x, y);
      px = x; py = y;
    }
  } else if (fringe === "part") {
    const px = cx + rx * 0.28, py = hl - 34;
    p.bezierCurveTo(R - 20, hl - 4, cx + rx * 0.55, hl - 26, px, py);
    p.bezierCurveTo(cx - rx * 0.05, hl - 26, cx - rx * 0.65, hl - 8, L + 22, hl + 18);
  } else {
    p.quadraticCurveTo(R - 18, hl + 2, cx + rx * 0.62, hl - 14);
    p.quadraticCurveTo(cx, hl - 30, cx - rx * 0.62, hl - 14);
  }
  p.quadraticCurveTo(L + 18, hl + 4, L + 16, ty - 30);
  p.quadraticCurveTo(L + 12, ty - 8, L + 4, ty);
  p.closePath();
  return p;
}
// a bumpy round outline (an afro's edge, a bun)
function cloud(cx: number, cy: number, rx: number, ry: number, bumps: number, depth: number): Path2D {
  const p = new Path2D();
  for (let i = 0; i <= bumps * 8; i++) {
    const a = (i / (bumps * 8)) * Math.PI * 2, k = 1 - depth * (0.5 - 0.5 * Math.cos(a * bumps)) ** 2;
    const x = cx + Math.cos(a) * rx * k, y = cy + Math.sin(a) * ry * k;
    i ? p.lineTo(x, y) : p.moveTo(x, y);
  }
  p.closePath(); return p;
}

// Hair drawn behind the figure (it shows around the head and over the shoulders' back).
function hairBack(ctx: CanvasRenderingContext2D, B: Body, style: number, t: Tones): void {
  const { cx, cy, rx, ry } = B.skull;
  if (style === 3) {   // afro: a round, cloud-edged mass around the head
    const p = cloud(cx, cy - 26, rx + 50, ry + 44, 13, 0.05);
    shape(ctx, p, t.base, 8); hairShade(ctx, p, t, cx, cy - 26, rx + 50, false);
    ctx.save(); ctx.clip(p); ctx.strokeStyle = t.deep; ctx.globalAlpha = 0.45; ctx.lineWidth = 3.5; ctx.lineCap = "round";
    for (let i = 0; i < 40; i++) {   // small curls
      const a = i * 2.39996, r = (rx + 40) * Math.sqrt((i + 0.5) / 40), x = cx + Math.cos(a) * r, y = cy - 26 + Math.sin(a) * r * 0.92;
      ctx.beginPath(); ctx.arc(x, y, 8, a, a + 2.2); ctx.stroke();
    }
    ctx.restore();
  } else if (style === 4) {   // long: the hair behind, seen between the curtains and past the neck, to mid-chest
    const p = new Path2D(), end = B.neck + 250, w = rx + 62;
    p.moveTo(cx - rx - 14, cy - 10);
    p.bezierCurveTo(cx - rx - 20, cy - ry - 40, cx + rx + 20, cy - ry - 40, cx + rx + 14, cy - 10);
    p.bezierCurveTo(cx + rx + 30, cy + 110, cx + w, B.neck + 40, cx + w - 4, end - 30);
    for (let k = 1; k <= 6; k++) { const x = cx + w - 4 - (k / 6) * (2 * w - 8); p.lineTo(x + (k % 2 ? 14 : 0), end + (k % 2 ? 18 : -6)); }
    p.bezierCurveTo(cx - w, B.neck + 40, cx - rx - 30, cy + 110, cx - rx - 14, cy - 10);
    p.closePath();
    ctx.fillStyle = t.deep; ctx.fill(p); ctx.lineWidth = 8; ctx.strokeStyle = LINE; ctx.lineJoin = "round"; ctx.stroke(p);
  } else if (style === 6) {   // locs: ropes behind, past the shoulders
    for (let i = 0; i < 11; i++) {
      const a = -1.05 + (i / 10) * 2.1, x0 = cx + Math.sin(a) * (rx - 4), y0 = cy - Math.cos(a) * ry * 0.6;
      const x1 = cx + Math.sin(a) * (rx + 30), y1 = B.neck + 120 + Math.cos(a * 2) * 30;
      strand(ctx, [x0, y0, x0 + Math.sin(a) * 30, (y0 + y1) / 2, x1, y1], 20, i % 2 ? t.base : t.dark);
    }
  } else if (style === 5) {   // bun: a ball on the crown
    const p = cloud(cx, cy - ry - 34, 50, 44, 5, 0.06);
    shape(ctx, p, t.base, 8); hairShade(ctx, p, t, cx, cy - ry - 34, 50);
    strokes(ctx, p, t, [[cx - 30, cy - ry - 40, cx - 6, cy - ry - 70, cx + 26, cy - ry - 58], [cx - 34, cy - ry - 18, cx + 4, cy - ry - 44, cx + 34, cy - ry - 30]], 3.5);
  }
}

// Hair drawn over the head.
function hairFront(ctx: CanvasRenderingContext2D, B: Body, style: number, t: Tones): void {
  if (style === 0) return;   // as painted
  if (B.wing) {   // her scalp, its painted hair gone (see dress): outline it
    const s = B.skull; B = { ...B, skull: { cx: s.cx, cy: s.cy, rx: s.rx * SCALP, ry: s.ry * SCALP } };
    if (style === 1 || style === 7) {   // the shaved scalp's outline, above the hairline only
      ctx.save(); ctx.beginPath(); ctx.rect(0, 0, W, B.hairline - 24); ctx.clip();
      ctx.beginPath(); ctx.ellipse(B.skull.cx, B.skull.cy, B.skull.rx, B.skull.ry, 0, Math.PI, Math.PI * 2);
      ctx.lineWidth = 7; ctx.strokeStyle = LINE; ctx.lineCap = "round"; ctx.stroke(); ctx.restore();
    }
  }
  const { cx, cy, rx, ry } = B.skull;
  if (style === 1 || style === 7) {   // buzz (and a mohawk's shaved sides): stubble on the scalp, no outline of its own
    const p = cap(B, -3, style === 7 ? 0.05 : 0.15, "arc");
    ctx.save(); ctx.clip(p);
    ctx.globalAlpha = style === 7 ? 0.3 : 0.62; ctx.fillStyle = t.base; ctx.fill(p);
    ctx.globalAlpha = style === 7 ? 0.25 : 0.5; ctx.fillStyle = t.deep;      // stipple
    for (let i = 0; i < 520; i++) { const x = cx - rx - 4 + ((i * 97) % 200) * (rx + 4) / 100, y = cy - ry + ((i * 61) % 260) * ry / 230; ctx.fillRect(x, y, 2.4, 2.4); }
    ctx.restore();
    hairShade(ctx, p, t, cx, cy, rx, false);
    if (style === 7) {   // the crest: a tapered fin, spiked along the top
      const f = new Path2D(), y0 = B.hairline - 18, top = cy - ry - 44;
      f.moveTo(cx - 20, y0);
      f.quadraticCurveTo(cx - 30, cy - ry + 10, cx - 30, top + 30);
      const n = 5;
      for (let i = 0; i < n; i++) {
        const xa = cx - 30 + (i / n) * 60, xb = cx - 30 + ((i + 1) / n) * 60, peak = top - 30 + Math.abs(i - 2) * 12;
        f.quadraticCurveTo(xa + 2, peak + 26, (xa + xb) / 2 - 4, peak); f.quadraticCurveTo(xb - 6, peak + 20, xb, top + 28 + Math.abs(i - 2) * 4);
      }
      f.quadraticCurveTo(cx + 30, cy - ry + 10, cx + 20, y0);
      f.quadraticCurveTo(cx, y0 + 8, cx - 20, y0);
      shape(ctx, f, t.base, 7); hairShade(ctx, f, t, cx, top + 40, 60);
      strokes(ctx, f, t, [[cx - 6, y0 - 10, cx - 10, top + 40, cx - 18, top], [cx + 10, y0 - 10, cx + 8, top + 40, cx + 12, top - 6]], 3.5);
    }
    return;
  }
  if (style === 2) {   // short crop: a little volume, a textured fringe swept to one side
    const p = cap(B, 14, 0.18, "jag");
    hairFill(ctx, p, B, t, cx, cy - 20, rx + 10);
    flow(ctx, p, B, t, cx + 20, cy - ry - 8, 8);
    return;
  }
  if (style === 3) {   // afro: the front of the mass; no line between it and the back, a soft hairline
    const p = cap(B, 40, 0.3, "arc");
    ctx.fillStyle = t.base; ctx.fill(p); hairShade(ctx, p, t, cx, cy - 26, rx + 50, false);
    ctx.save(); ctx.clip(p); ctx.strokeStyle = t.deep; ctx.globalAlpha = 0.45; ctx.lineWidth = 3.5;
    for (let i = 0; i < 18; i++) { const a = i * 2.39996, r = rx * Math.sqrt((i + 0.5) / 18), x = cx + Math.cos(a) * r, y = cy - 60 + Math.sin(a) * r * 0.5; ctx.beginPath(); ctx.arc(x, y, 8, a, a + 2.2); ctx.stroke(); }
    ctx.restore();
    ctx.save(); ctx.strokeStyle = t.deep; ctx.lineWidth = 3; ctx.stroke(p); ctx.restore();
    return;
  }
  // natural-length styles: long (parted, framing the face), bun and locs (pulled back)
  const p = cap(B, style === 4 ? 10 : 5, style === 4 ? 0.3 : 0.22, style === 4 ? "part" : "arc");
  hairFill(ctx, p, B, t, cx, cy - 10, rx + 10);
  if (style === 4) {
    flow(ctx, p, B, t, cx + rx * 0.28, cy - ry - 6, 10);
    // two curtains from the parting down past the face, over the ears and the shoulders, to mid-chest
    const end = B.neck + 230;
    for (const s of [-1, 1]) {
      const X = (k: number): number => cx + s * k;   // k: distance from the middle
      const q = new Path2D();
      q.moveTo(X(rx * (s > 0 ? 0.2 : 0.5)), B.hairline - 30);                       // under the parting
      q.bezierCurveTo(X(rx * 0.85), B.hairline - 10, X(rx * 0.95), cy + 10, X(rx * 0.9), cy + 70);   // past the temple and cheek
      q.bezierCurveTo(X(rx * 0.84), B.jaw, X(rx * 0.66), B.neck - 10, X(rx * 0.64), B.neck + 50);   // in along the jaw and neck
      q.bezierCurveTo(X(rx * 0.62), B.neck + 120, X(rx * 0.66), end - 40, X(rx * 0.72), end);
      const o = rx + 66;                                                               // the uneven tips
      for (let k = 1; k <= 4; k++) { const d = rx * 0.72 + (k / 4) * (o - rx * 0.72); q.lineTo(X(d - (k % 2 ? 12 : 0)), end + (k % 2 ? -26 : 6) - k * 4); }
      q.bezierCurveTo(X(o + 8), B.neck + 80, X(rx + 40), B.neck - 20, X(rx + 22), cy + 40);  // out over the shoulder
      q.bezierCurveTo(X(rx + 16), cy - 40, X(rx * 0.8), cy - ry - 8, X(rx * (s > 0 ? 0.2 : 0.5)), B.hairline - 30);
      q.closePath();
      hairFill(ctx, q, B, t, X(rx), B.neck, rx * 1.6);
      ctx.save(); ctx.clip(q); ctx.lineCap = "round";
      for (let i = 0; i < 6; i++) {
        const f = i / 5, x0 = X(rx * (0.55 + f * 0.45)), x1 = X(rx * 0.72 + f * (o - rx * 0.72));
        ctx.globalAlpha = i % 3 === 1 ? 0.28 : 0.5; ctx.strokeStyle = i % 3 === 1 ? t.light : t.deep; ctx.lineWidth = i % 3 === 1 ? 5 : 3;
        ctx.beginPath(); ctx.moveTo(x0, B.hairline - 10 + f * 30); ctx.bezierCurveTo(X(rx * (0.95 + f * 0.3)), cy + 60, X(rx * (0.7 + f * 0.5)), B.neck + 60, x1, end - 20); ctx.stroke();
      }
      ctx.restore();
    }
  }
  else flow(ctx, p, B, t, cx, cy - ry - 4, 9, 0.6);   // combed back to the crown
  if (style === 6) {   // a few locs hanging in front of the shoulders
    for (const s of [-1, 1]) for (let i = 0; i < 2; i++) {
      const x0 = cx + s * (rx - 6 + i * 12), y0 = cy - 6 + i * 10;   // from the temples, outside the face
      strand(ctx, [x0, y0, x0 + s * (12 + i * 6), B.jaw, x0 + s * (24 + i * 10), B.neck + 110 - i * 20], 18, i ? t.dark : t.base);
    }
  }
}

// The figure with the eyes shut (for the blink): lids in the skin's colour and a lash line.
function lids(ctx: CanvasRenderingContext2D, B: Body, skin: RGB): void {
  for (const [cx, cy, rx, ry] of B.eyes) {
    ctx.beginPath(); ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); ctx.fillStyle = rgb(skin, 0.9); ctx.fill();
    ctx.beginPath(); ctx.moveTo(cx - rx + 1, cy + 1); ctx.quadraticCurveTo(cx, cy + 10, cx + rx - 1, cy + 1);
    if (B.wing) { const o = cx < CX ? -1 : 1; ctx.moveTo(o < 0 ? cx - rx + 1 : cx + rx - 1, cy + 1); ctx.lineTo(cx + o * (rx + 9), cy - 6); }
    ctx.strokeStyle = "#1a1210"; ctx.lineWidth = 4.5; ctx.lineCap = "round"; ctx.stroke();
  }
}

// Rows of the figure: where the body is on each row (first and last opaque pixel), and the jeans' legs.
interface Rows { left: Int16Array; right: Int16Array; legL: Array<[number, number]>; legR: Array<[number, number]> }
function rowsOf(d: Uint8ClampedArray): Rows {
  const left = new Int16Array(H).fill(-1), right = new Int16Array(H).fill(-1);
  const legL: Array<[number, number]> = [], legR: Array<[number, number]> = [];
  for (let y = 0; y < H; y++) {
    let l = -1, r = -1, ll = W, lr = -1, rl = W, rr = -1;
    for (let x = 0; x < W; x++) {
      if (d[4 * (y * W + x) + 3]! > 100) { if (l < 0) l = x; r = x; if (y > 1000) { if (x < CX) { ll = Math.min(ll, x); lr = Math.max(lr, x); } else { rl = Math.min(rl, x); rr = Math.max(rr, x); } } }
    }
    left[y] = l; right[y] = r; legL[y] = [ll, lr]; legR[y] = [rl, rr];
  }
  return { left, right, legL, legR };
}

// Dresses one figure: returns it with the eyes open and shut.
export function dress(img: CanvasImageSource, raw: Look): { open: HTMLCanvasElement; shut: HTMLCanvasElement } {
  const look = cleanLook(raw), woman = look.body === 1, B = BODY[woman ? 1 : 0]!;
  const tone = (k: string): RGB => TONES[k]![look[k]!]!.rgb;
  const skin = tone("skin"), hair = tone("hair"), top = tone("top"), pants = tone("pants"), shoes = tone("shoes");
  const hs = look.hairStyle!, top0 = look.topStyle!, legs = look.legStyle!, feet = look.shoeStyle!;

  // 1. the painted figure, recoloured and repainted pixel by pixel
  const base = layer(), bx = base.getContext("2d", { willReadFrequently: true })!;
  bx.drawImage(img, 0, 0);
  const image = bx.getImageData(0, 0, W, H), d = image.data;
  const rows = rowsOf(d);
  const faceL = new Int16Array(600).fill(W), faceR = new Int16Array(600).fill(-1);
  for (let y = 0; y < 600; y++) for (let x = 300; x < 720; x++) {
    const i = 4 * (y * W + x), r = d[i]!, g = d[i + 1]!, b = d[i + 2]!, mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (d[i + 3]! > 100 && mx > 150 && (mx - mn) / mx > 0.45 && r === mx && g > b) { if (x < faceL[y]!) faceL[y] = x; faceR[y] = x; }
  }
  const want: Record<string, RGB> = { skin, hair, top, pants, shoes };
  const torso = woman ? 118 : 140;   // half the torso's width, below the sleeves
  const [mx0, my0] = B.mouth;
  for (let i = 0; i < d.length; i += 4) {
    if (d[i + 3]! < 8) continue;
    const r = d[i]!, g = d[i + 1]!, b = d[i + 2]!, y = (i / 4 / W) | 0, x = (i / 4) % W;
    const inFace = y < 600 && x >= faceL[y]! - 2 && x <= faceR[y]! + 2;
    let part = partOf(r, g, b, y, woman, inFace), as = part;
    const outer = Math.abs(x - CX) > torso;
    // her ponytail goes for every other style (the hair drawn instead covers the head)
    // any style but her own on her: her painted hair goes; the scalp under it is skin, the volume around it is erased
    const nearBrow = x > B.eyes[0]![0] - 50 && x < B.eyes[1]![0] + 50;   // her brows and lashes stay
    if (woman && hs !== 0 && y < B.eyes[0]![1] + 16 && part !== "skin" && (!inFace || y < B.eyes[0]![1] - 50 || (!nearBrow && y < B.eyes[0]![1] - 20))) {
      const e = ((x - B.skull.cx) / (B.skull.rx * SCALP)) ** 2 + ((y - B.skull.cy) / (B.skull.ry * SCALP)) ** 2;
      if (!inFace && y > B.hairline - 10 && y < B.eyes[0]![1] - 30) { d[i + 3] = 0; continue; }   // beside the temples: nothing
      if (e < 1 || inFace) as = "scalp"; else if (Math.abs(x - B.skull.cx) < B.skull.rx + 70) { d[i + 3] = 0; continue; }
    }
    // the soft edge where her painted hair met her forehead reads as dark skin: repaint it as the forehead
    if (woman && hs !== 0 && part === "skin" && y < B.eyes[0]![1] - 50 && 0.3 * r + 0.58 * g + 0.12 * b < 0.86 * lum(BASE.skin!)) as = "scalp";
    if (woman && hs !== 0 && as === "hair" && !inFace && y < B.eyes[0]![1] + 60) { d[i + 3] = 0; continue; }   // wisps by the ears
    if (woman && hs !== 0 && y > 340 && y < 440 && x > faceR[y]! + 8 && !(part === "top")) { d[i + 3] = 0; continue; }
    if ((top0 === 1 || top0 === 3 || top0 === 4) && part === "skin" && outer && y > B.sleeve - 40 && y < B.wrist) as = "top";
    if (top0 === 2 && part === "top" && outer && y < B.sleeve + 4 && y > B.neck) as = "skin";
    if (top0 === 2 && part === "" && outer && y < B.sleeve + 4 && y > B.neck + 30 && x > rows.left[y]! + 12 && x < rows.right[y]! - 12) as = "skin!";
    if (top0 === 4 && part === "top" && Math.abs(x - CX) < 44) as = "tee";
    if (!woman && look.facial && part === "skin" && inFace) {
      const jaw = y > B.mouth[1] - 34 && y < B.jaw + 4, cheek = y > B.eyes[0]![1] + 32;
      const lip = Math.abs(x - mx0) < 30 && Math.abs(y - my0) < 9;
      const tache = Math.abs(x - mx0) < 36 && y > my0 - 20 && y < my0 - 3;
      const chin = Math.abs(x - mx0) < 40 && y > my0 + 6;
      const f = look.facial;
      if (!lip && ((f === 1 || f === 2) && cheek && (jaw || y > my0 - 34) || (f === 3 && (tache || chin)) || (f === 4 && tache))) as = f === 1 ? "stubble" : "beard";
    }
    if (as === part && !want[part] ) continue;
    if (as === "tee") continue;   // the open jacket's tee stays as painted
    const src = BASE[part] ?? BASE.top!;
    const k = as === "skin!" ? 0.78 : as === "scalp" ? 0.97 : (0.3 * r + 0.58 * g + 0.12 * b) / lum(src);
    let t: RGB = as === "beard" ? hair : as === "stubble" ? skin : as === "skin!" || as === "scalp" ? skin : want[as.replace("!", "")]!;
    if (as === "stubble") { const m = 0.45; t = [skin[0] * (1 - m) + hair[0] * m * 0.8, skin[1] * (1 - m) + hair[1] * m * 0.8, skin[2] * (1 - m) + hair[2] * m * 0.8]; }
    if (as === "beard" || as === "skin" && part !== "skin") {
      const kk = as === "beard" ? Math.min(1.15, k * 0.95) : Math.min(1.05, k * 0.82);
      d[i] = Math.min(255, t[0] * kk); d[i + 1] = Math.min(255, t[1] * kk); d[i + 2] = Math.min(255, t[2] * kk);
    } else {
      d[i] = Math.min(255, t[0] * k); d[i + 1] = Math.min(255, t[1] * k); d[i + 2] = Math.min(255, t[2] * k);
    }
  }
  // shorts: the jeans below the knee go (bare legs are drawn in their place)
  if (legs === 3) {
    for (let y = B.knee + 6; y < B.ankle; y++) for (let x = 0; x < W; x++) {
      const [ll, lr] = rows.legL[y]!, [rl, rr] = rows.legR[y]!;
      if ((x >= ll - 3 && x <= lr + 3) || (x >= rl - 3 && x <= rr + 3)) d[4 * (y * W + x) + 3] = 0;
    }
  }
  bx.putImageData(image, 0, 0);

  // 2. behind: hair, the hood
  const back = layer(), kx = back.getContext("2d")!;
  const ht = tones(hair);
  hairBack(kx, B, hs, ht);
  if (top0 === 3) {   // the hood, down behind the neck
    const p = new Path2D(), y0 = B.neck - 60, w = woman ? 120 : 140;
    p.moveTo(CX - w, B.neck + 40); p.bezierCurveTo(CX - w - 10, y0 - 60, CX + w + 10, y0 - 60, CX + w, B.neck + 40); p.closePath();
    shape(kx, p, rgb(top, 0.82), 8);
  }

  // 3. in front: bare legs, pockets, stripes, the jacket's edges, the hoodie's pocket and strings, shoes, hair, hats, glasses
  const front = layer(), fx = front.getContext("2d")!;
  if (legs === 3) {
    for (const leg of [rows.legL, rows.legR]) {
      const p = new Path2D(), ys: number[] = [];
      for (let y = B.knee; y <= B.ankle + 14; y += 12) ys.push(y);
      const at = (y: number): [number, number] => { const yy = Math.min(B.ankle - 4, y); const [l, r] = leg[yy]!; return [(l + r) / 2, (r - l) / 2]; };
      ys.forEach((y, j) => { const [m, h2] = at(y), t = (y - B.knee) / (B.ankle - B.knee), w = h2 * (0.62 - 0.2 * t + 0.1 * Math.sin(t * Math.PI)); j ? p.lineTo(m - w, y) : p.moveTo(m - w, y); });
      [...ys].reverse().forEach((y) => { const [m, h2] = at(y), t = (y - B.knee) / (B.ankle - B.knee), w = h2 * (0.62 - 0.2 * t + 0.1 * Math.sin(t * Math.PI)); p.lineTo(m + w, y); });
      p.closePath();
      shape(fx, p, rgb(skin), 7); shade(fx, p, rgb(skin, 0.8), leg[B.knee]![0], leg[B.knee]![1]);
      // the hem: a band across the knee
      const [l, r] = leg[B.knee]!, hem = new Path2D(); hem.rect(l - 2, B.knee - 26, r - l + 4, 32);
      shape(fx, hem, rgb(pants, 0.92), 7);
    }
  }
  if (legs === 1) {   // track pants: a stripe down the outside of each leg
    for (const [leg, s] of [[rows.legL, -1], [rows.legR, 1]] as Array<[Array<[number, number]>, number]>) {
      const p = new Path2D(); let started = false;
      for (let y = B.wrist + 130; y <= B.ankle - 6; y += 10) {   // below the hands
        const row = leg[y]; if (!row) continue;
        const [l, r] = row; if (r - l < 40 || r - l > 240) continue;   // a row the leg finder couldn't read
        const x = s < 0 ? l + 20 : r - 20; started ? p.lineTo(x, y) : p.moveTo(x, y); started = true;
      }
      fx.lineCap = "round"; fx.strokeStyle = LINE; fx.lineWidth = 20; fx.stroke(p); fx.strokeStyle = "#f4efe6"; fx.lineWidth = 11; fx.stroke(p);
    }
  }
  if (legs === 2) {   // cargo: a pocket with a flap on each thigh
    for (const [leg, s] of [[rows.legL, -1], [rows.legR, 1]] as Array<[Array<[number, number]>, number]>) {
      const y = B.knee - 90, [l, r] = leg[y + 40]!, x = s < 0 ? l + 8 : r - 78;
      const p = new Path2D(); p.roundRect(x, y, 70, 96, 8); shape(fx, p, rgb(pants, 0.92), 6);
      const f = new Path2D(); f.roundRect(x - 3, y - 4, 76, 30, 6); shape(fx, f, rgb(pants, 0.8), 6);
    }
  }
  if (top0 === 1 || top0 === 3 || top0 === 4) {   // cuffs at the wrists
    for (const s of [-1, 1]) {
      // the outermost solid run on the wrist row is the arm (anything nearer the middle is the leg)
      let l = -1, r = -1;
      const x0 = s < 0 ? 0 : W - 1, x1 = s < 0 ? CX - torso : CX + torso, step = s < 0 ? 1 : -1;
      for (let x = x0; x !== x1; x += step) {
        const solid = d[4 * (B.wrist * W + x) + 3]! > 100;
        if (solid) { if (l < 0) l = x; r = x; } else if (l >= 0) break;
      }
      if (l < 0) continue;
      if (l > r) [l, r] = [r, l];
      const p = new Path2D(); p.roundRect(l - 2, B.wrist - 22, r - l + 4, 26, 6); shape(fx, p, rgb(top, top0 === 4 ? 0.75 : 0.88), 6);
    }
  }
  if (top0 === 3) {   // hoodie: strings and the front pocket
    const p = new Path2D(), py = B.hem - 170, pw = woman ? 86 : 104;
    p.moveTo(CX - pw, B.hem - 20); p.lineTo(CX - pw + 26, py); p.lineTo(CX + pw - 26, py); p.lineTo(CX + pw, B.hem - 20); p.closePath();
    shape(fx, p, rgb(top, 0.9), 6);
    fx.lineCap = "round";
    for (const s of [-1, 1]) {
      fx.strokeStyle = LINE; fx.lineWidth = 11; fx.beginPath(); fx.moveTo(CX + s * 26, B.neck + 8); fx.lineTo(CX + s * 30, B.neck + 130); fx.stroke();
      fx.strokeStyle = "#efe9df"; fx.lineWidth = 5; fx.stroke();
    }
  }
  if (top0 === 4) {   // open jacket: its two front edges and a collar
    for (const s of [-1, 1]) {
      fx.strokeStyle = LINE; fx.lineWidth = 7; fx.beginPath(); fx.moveTo(CX + s * 44, B.neck + 10); fx.lineTo(CX + s * 46, B.hem + 4); fx.stroke();
      const col = new Path2D(); col.moveTo(CX + s * 30, B.neck - 6); col.lineTo(CX + s * 110, B.neck + 10); col.lineTo(CX + s * 50, B.neck + 70); col.closePath();
      shape(fx, col, rgb(top, 0.8), 6);
    }
  }
  if (feet > 0) {   // high-tops (a padded collar over the ankle) or boots (the whole shoe, taller)
    for (const [fxc, fy] of B.feet) {
      if (feet === 1) {
        const p = new Path2D(); p.roundRect(fxc - 60, B.shoeTop - 50, 120, 80, 18); shape(fx, p, rgb(shoes), 7);
        fx.strokeStyle = LINE; fx.lineWidth = 4; for (let k = 0; k < 3; k++) { fx.beginPath(); fx.moveTo(fxc - 18, B.shoeTop - 34 + k * 18); fx.lineTo(fxc + 18, B.shoeTop - 26 + k * 18); fx.stroke(); }
      } else {
        const p = new Path2D(), s = fxc < CX ? -1 : 1;
        p.moveTo(fxc - 58, B.shoeTop - 60); p.lineTo(fxc + 58, B.shoeTop - 60); p.lineTo(fxc + 62, fy - 20);
        p.quadraticCurveTo(fxc + s * 90 + 10, fy - 10, fxc + s * 84, fy + 40); p.lineTo(fxc - s * 74, fy + 42); p.quadraticCurveTo(fxc - s * 84, fy, fxc - 64, fy - 30);
        p.closePath();
        shape(fx, p, rgb(shoes, 0.85), 8); shade(fx, p, rgb(shoes, 0.6), fxc - 70, fxc + 70);
        const sole = new Path2D(); sole.rect(fxc - 88, fy + 26, 176, 18); fx.save(); fx.clip(p); shape(fx, sole, "#2a2220", 0); fx.restore();
      }
    }
  }
  hairFront(fx, B, hs, ht);

  // 4. put together; the blink's lids go under the glasses and hats
  const out = (eyesShut: boolean): HTMLCanvasElement => {
    const c2 = layer(), x = c2.getContext("2d")!;
    x.drawImage(back, 0, 0); x.drawImage(base, 0, 0);
    if (eyesShut) lids(x, B, skin);
    x.drawImage(front, 0, 0);
    accessories(x, B, look);
    return c2;
  };
  return { open: out(false), shut: out(true) };
}

function accessories(ctx: CanvasRenderingContext2D, B: Body, look: Look): void {
  const { cx, cy, rx, ry } = B.skull, col = TONES.hatColour![look.hatColour!]!.rgb;
  if (look.hat === 1) {   // a cap: the crown, and the peak in front
    const crown = new Path2D(), y = B.hairline - 6;
    crown.moveTo(cx - rx - 8, y); crown.bezierCurveTo(cx - rx - 10, cy - ry - 34, cx + rx + 10, cy - ry - 34, cx + rx + 8, y); crown.closePath();
    shape(ctx, crown, rgb(col), 8); shade(ctx, crown, rgb(col, 0.78), cx - rx, cx + rx);
    const peak = new Path2D(); peak.moveTo(cx - rx - 4, y); peak.quadraticCurveTo(cx, y + 34, cx + rx + 4, y); peak.quadraticCurveTo(cx, y + 6, cx - rx - 4, y);
    shape(ctx, peak, rgb(col, 0.7), 7);
    const btn = new Path2D(); btn.arc(cx, cy - ry - 24, 8, 0, Math.PI * 2); shape(ctx, btn, rgb(col, 0.8), 4);
  } else if (look.hat === 2) {   // a beanie with a folded band
    const p = new Path2D(), y = B.hairline + 4;
    p.moveTo(cx - rx - 8, y); p.bezierCurveTo(cx - rx - 12, cy - ry - 50, cx + rx + 12, cy - ry - 50, cx + rx + 8, y); p.closePath();
    shape(ctx, p, rgb(col), 8); shade(ctx, p, rgb(col, 0.78), cx - rx, cx + rx);
    const band = new Path2D(); band.roundRect(cx - rx - 12, y - 40, 2 * rx + 24, 46, 10); shape(ctx, band, rgb(col, 0.86), 7);
    ctx.save(); ctx.clip(band); ctx.strokeStyle = "rgba(0,0,0,0.25)"; ctx.lineWidth = 3;
    for (let x = cx - rx; x < cx + rx; x += 14) { ctx.beginPath(); ctx.moveTo(x, y - 40); ctx.lineTo(x, y + 6); ctx.stroke(); }
    ctx.restore();
  }
  if (look.glasses) {
    const dark = look.glasses === 2;
    for (const [ex, ey, erx, ery] of B.eyes) {
      const p = new Path2D(); p.roundRect(ex - erx - 8, ey - ery - 6, 2 * erx + 16, 2 * ery + 14, 12);
      if (dark) { ctx.fillStyle = "rgba(18,16,20,0.92)"; ctx.fill(p); }
      ctx.lineWidth = 7; ctx.strokeStyle = LINE; ctx.stroke(p);
      if (dark) { ctx.strokeStyle = "rgba(255,255,255,0.35)"; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(ex - erx + 2, ey - ery + 4); ctx.lineTo(ex - erx + 16, ey - ery + 1); ctx.stroke(); }
    }
    const [a, b] = B.eyes as [[number, number, number, number], [number, number, number, number]];
    ctx.strokeStyle = LINE; ctx.lineWidth = 7; ctx.beginPath(); ctx.moveTo(a[0] + a[2] + 8, a[1] - 4); ctx.quadraticCurveTo(CX, a[1] - 14, b[0] - b[2] - 8, b[1] - 4); ctx.stroke();
  }
}
