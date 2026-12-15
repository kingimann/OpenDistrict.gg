// Kian, the player's character (owner, 2026-12-15: "yes add kian to the game"). The art is three painted pictures of
// one figure (client/art/kian/kian0..2.webp, from the owner's character studio): 0 the track jacket and graphite
// pants, 1 the varsity jacket and olive pants (and a fist), 2 the other hair and neon shoes. Each picture is cut into
// five pieces along drawn outlines (far leg, near leg, coat, head, arm), recoloured per the player's look, and the
// pieces are bent by a small skeleton (torso, head, upper and lower arm, legs, knees, feet) into the idle, walk and jab
// loops, drawn with WebGL (a 2D canvas when WebGL is missing). Coordinates are in the pictures' 1024 x 1536 frame; the
// figure is drawn into a 1200 x 1600 canvas.
//
// The look is a few numbers (which hair, jacket, pants, shoes, hand; which skin, hair dye, jacket, pants and trim
// colour), saved on the server (migration 052, GET/POST /api/empire/look) and chosen in the inventory's Style panel.
/* eslint-disable @typescript-eslint/no-explicit-any */

const W = 1024, H = 1536, TAU = 2 * Math.PI;
export const CANVAS_W = 1200, CANVAS_H = 1600;
// Where the figure is in the canvas, whatever the pose (for cropping it).
export const FIGURE_BOX = { x: 210, y: 20, w: 780, h: 1565 };

export const LOOK_PARTS: Record<string, string[]> = {
  hair: ["Waves", "Buzz cut"], jacket: ["Track", "Varsity"], pants: ["Graphite", "Olive"], shoes: ["Cream", "Neon"],
  hand: ["Relaxed", "Fist"],
};
export const LOOK_TONES: Record<string, string[]> = {
  skin: ["Original", "Bronze", "Deep", "Light"], dye: ["Original", "Copper", "Silver", "Midnight"],
  fabric: ["Original", "Cobalt", "Plum", "Pine", "Onyx", "Rust"], cargo: ["Original", "Denim", "Sand", "Black"],
  laces: ["Original", "Violet", "Ice", "Red"],
};
export const LOOK_LABEL: Record<string, string> = {
  hair: "Hair", jacket: "Jacket", pants: "Pants", shoes: "Shoes", hand: "Hand",
  skin: "Skin", dye: "Hair colour", fabric: "Jacket colour", cargo: "Pants colour", laces: "Trim",
};
export type KianLook = Record<string, number>;
const KEYS = [...Object.keys(LOOK_PARTS), ...Object.keys(LOOK_TONES)];
export const PRESETS: Record<string, Partial<KianLook>> = {
  Original: {}, Varsity: { jacket: 1, pants: 1, hand: 1 }, Afterdark: { hair: 1, jacket: 1, shoes: 1, fabric: 1, cargo: 3 },
};

// A look with every key, each a valid choice (anything else becomes 0).
export function cleanLook(x: unknown): KianLook {
  const src = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const out: KianLook = {};
  for (const k of KEYS) {
    const v = src[k], n = (LOOK_PARTS[k] ?? LOOK_TONES[k])!.length;
    out[k] = typeof v === "number" && Number.isInteger(v) && v >= 0 && v < n ? v : 0;
  }
  return out;
}
export function randomLook(): KianLook {
  const out: KianLook = {};
  for (const k of KEYS) out[k] = Math.floor(Math.random() * (LOOK_PARTS[k] ?? LOOK_TONES[k])!.length);
  return out;
}
export const sameLook = (a: KianLook, b: KianLook): boolean => KEYS.every((k) => a[k] === b[k]);

const clamp = (x: number): number => Math.max(0, Math.min(x, 1));
function smooth(a: number, b: number, x: number): number { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); }
function layer(w = W, h = H): HTMLCanvasElement { return Object.assign(document.createElement("canvas"), { width: w, height: h }); }
const ctx2d = (c: HTMLCanvasElement): CanvasRenderingContext2D => c.getContext("2d", { willReadFrequently: true })!;

// The pieces' outlines, in the pictures' frame.
const PATHS = {
  neck: "M0 0H1024V220L548 232 512 209 523 255Q545 294 494 272L464 236 406 193 411 176 0 130Z",
  arm: "M120 288L245 315Q282 268 330 289Q385 315 390 384L380 423 384 446 372 469 365 493 351 519 345 540 349 554 335 579 335 615 321 637 316 695 322 743 344 766 362 793 360 819 365 845 361 852 350 850 343 827 337 804 333 818 336 838 355 867 354 878 337 882 318 879 302 873 284 860 266 825 193 889Z",
  varsity: "M130 267L245 310Q280 256 331 290Q375 320 375 390L370 414 372 445 346 482 359 500 345 524 346 563 335 580 333 618 321 642 314 711 321 746 360 780 368 811 364 822 353 839 337 848 320 852 296 846 277 843 261 819 186 865Z",
  hip: "M0 565L338 575 354 614 370 614 394 607 433 602 437 621 458 648Q500 658 551 676Q600 692 625 678L807 648 1024 660V0H0Z",
  pocket: "M366 615L430 619 483 524 504 484 532 492 518 552 462 655 400 776 316 740 315 688 331 655Q350 614 366 615Z",
  front: "M170 606L478 642 559 680 Q590 749 519 884 L482 946 478 1044 464 1550 120 1550Z",
  shoes: "M0 1330L245 1365 276 1377 Q330 1350 358 1365 L430 1370 555 1364 Q600 1366 664 1337L900 1326V1550H0Z",
};

function paint(ctx: CanvasRenderingContext2D, path: string, fill: string, stroke?: string, width = 4): void {
  const p = new Path2D(path); ctx.fillStyle = fill; ctx.fill(p);
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(p); }
}
// Draws the picture through every outline (one starting with "!" is everything but that outline).
function cut(ctx: CanvasRenderingContext2D, image: CanvasImageSource, ...masks: string[]): void {
  ctx.save();
  for (const m of masks) {
    const inv = m[0] === "!", p = new Path2D(inv ? m.slice(1) : m);
    if (inv) p.rect(-2, -2, W + 4, H + 4);
    ctx.clip(p, "evenodd");
  }
  ctx.drawImage(image, 0, 0); ctx.restore();
}

const RECOLOR: Record<string, Array<number[] | null>> = {
  fabric: [null, [.68, 1, 2], [1.47, .63, 1.58], [.52, 1.29, .83], [.56, .59, .67], [2.1, .73, .38]],
  cargo: [null, [.74, 1.07, 1.67], [2, 1.63, 1.23], [.51, .52, .6]],
  laces: [null, [1.14, .55, 2.1], [.52, 1.48, 1.87], [1.98, .32, .29]],
  dye: [null, [2.5, 1.07, .68], [2.7, 2.78, 2.97], [.67, .88, 1.55]],
};
// Recolours one piece: skin, hair dye, the jacket's fabric, the pants and the shoes' trim, told apart by colour and place.
function tint(ctx: CanvasRenderingContext2D, name: string, cfg: KianLook): void {
  const image = ctx.getImageData(0, 0, W, H), data = image.data;
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue;
    const x = i / 4 % W, y = (i / 4 / W) | 0, r = data[i]!, g = data[i + 1]!, b = data[i + 2]!, v = .3 * r + .58 * g + .12 * b;
    let key = "", skin = false;
    if (name === "arm" && y > 738 && x > 293 && !(r > 1.16 * g && g > 1.07 * b) && v > 24) { data[i] = 18; data[i + 1] = 12; data[i + 2] = 12; }
    if (name === "arm" && y > 754 && x > 315 && !(r > 1.16 * g && g > 1.07 * b)) {
      let found = false;
      for (let yy = -4; yy <= 4 && !found; yy += 2) for (let xx = -4; xx <= 4; xx += 2) {
        const z = i + 4 * (yy * W + xx); if (data[z]! > 1.2 * data[z + 1]! && data[z]! > 110 && data[z + 3]! > 100) { found = true; break; }
      }
      if (!found) data[i + 3] = 0;
    }
    if (name === "head") {
      skin = r > g * 1.14 && g > b * 1.08 && r > 70;
      if (y < 135 && !skin && v < 115 && (x < 471 || y < 72) && !(x > 416 && y > 84)) key = "dye";
    } else if (name === "arm" || name === "coat") {
      skin = r > g * 1.16 && g > b * 1.19 && r > 99 && ((name === "arm" && y > 592) || (name === "coat" && x > 545 && x < 685 && y > 325 && y < 514));
      if (!skin && y < 630 && (cfg.jacket ? (r > g * 1.65 && b > g * .8 && r > 30) : (g > r * 1.17 && b >= g * .87))) key = "fabric";
    } else if (y > 1336 && (x < 494 ? y > 1378 - (x - 274) * .24 : y > 1365 - (x - 580) * .31)) {
      if (cfg.shoes ? g > r * 1.5 && g > 55 : r > g * 1.38 && r > 75) key = "laces";
    } else if (y > 673) key = "cargo";
    if (skin && cfg.skin) {
      const k = [1, .81, .54, 1.17][cfg.skin]!;
      data[i] = r * k; data[i + 1] = g * k * k ** .25; data[i + 2] = b * k ** .84;
    } else if (key && cfg[key]) {
      const q = RECOLOR[key]![cfg[key]!]!, m = clamp((v - 7) / 21);
      for (let z = 0; z < 3; z++) data[i + z] = data[i + z]! * (1 - m) + m * v * q[z]!;
    }
  }
  ctx.putImageData(image, 0, 0);
}

// The three pictures, loaded once, with their soft edges made firm (the painted outline stays, the haze goes).
let art: Promise<HTMLCanvasElement[]> | null = null;
function loadArt(): Promise<HTMLCanvasElement[]> {
  art ??= Promise.all([0, 1, 2].map(async (i) => {
    const im = new Image();
    im.src = new URL(`art/kian/kian${i}.webp`, document.baseURI).href;
    await im.decode();
    const cn = layer(), cx = ctx2d(cn); cx.drawImage(im, 0, 0, W, H);
    const pixels = cx.getImageData(0, 0, W, H);
    for (let j = 3; j < pixels.data.length; j += 4) pixels.data[j] = 255 * clamp((pixels.data[j]! - 105) / 135);
    cx.putImageData(pixels, 0, 0);
    return cn;
  }));
  art.catch(() => { art = null; });   // try again next time
  return art;
}

export type Clip = "still" | "idle" | "walk" | "jab";
export const CLIP_SECONDS: Record<Clip, number> = { still: 1, idle: 2.8, walk: 1.15, jab: 1.35 };
interface Part { name: string; source: HTMLCanvasElement; box: number[]; tex?: WebGLTexture | null }

// One drawn Kian on a canvas of its own (1200 x 1600).
export class Kian {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private flat: CanvasRenderingContext2D | null;
  private parts: Part[] = [];
  private art: HTMLCanvasElement[] = [];
  private cfg: KianLook = cleanLook({});
  private clip: Clip = "idle";
  private built = "";
  facing = 1;   // 1: facing right, -1: left

  constructor(canvas?: HTMLCanvasElement) {
    this.canvas = canvas ?? layer(CANVAS_W, CANVAS_H);
    this.canvas.width = CANVAS_W; this.canvas.height = CANVAS_H;
    const gl = this.canvas.getContext("webgl", { alpha: true, preserveDrawingBuffer: true, antialias: true });
    this.gl = gl;
    this.flat = gl ? null : this.canvas.getContext("2d");
    if (gl) {
      const program = gl.createProgram()!;
      for (const [type, code] of [[gl.VERTEX_SHADER, "attribute vec4 vertex;varying vec2 uv;void main(){gl_Position=vec4(vertex.x/600.-1.,1.-vertex.y/800.,0.,1.);uv=vertex.zw;}"],
        [gl.FRAGMENT_SHADER, "precision mediump float;varying vec2 uv;uniform sampler2D picture;void main(){gl_FragColor=texture2D(picture,uv);}"]] as Array<[number, string]>) {
        const shader = gl.createShader(type)!; gl.shaderSource(shader, code); gl.compileShader(shader); gl.attachShader(program, shader);
      }
      gl.linkProgram(program); gl.useProgram(program); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      const v = gl.getAttribLocation(program, "vertex"); gl.enableVertexAttribArray(v); gl.vertexAttribPointer(v, 4, gl.FLOAT, false, 0, 0);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
  }

  async ready(): Promise<void> { this.art = await loadArt(); }
  get look(): KianLook { return { ...this.cfg }; }
  get current(): Clip { return this.clip; }

  // Sets the look and the loop; rebuilds the pieces only when what they show changes.
  set(look: KianLook, clip: Clip = this.clip): void {
    this.cfg = cleanLook(look);
    this.clip = clip;
    const key = JSON.stringify(this.cfg) + (this.cfg.hand || clip === "jab" ? 1 : 0);
    if (key !== this.built && this.art.length) { this.build(); this.built = key; }
  }

  private upload(p: Part): void {
    const gl = this.gl!;
    p.tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, p.tex);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, p.source);
  }

  private build(): void {
    const gl = this.gl, cfg = this.cfg, art = this.art;
    for (const part of this.parts) if (part.tex && gl) gl.deleteTexture(part.tex);
    this.parts = [];
    const { neck, hip, pocket, front, shoes } = PATHS, arm = cfg.jacket ? PATHS.varsity : PATHS.arm;
    const jacket = art[cfg.jacket!]!, pants = art[cfg.pants!]!, foot = art[cfg.shoes! * 2]!;
    const split = "M0 0H1024V742L320 724 251 710 0 722Z";
    const add = (name: string, box: number[], render: (c: CanvasRenderingContext2D) => void): void => {
      const source = layer(), c = ctx2d(source); render(c); tint(c, name, cfg);
      const part: Part = { name, source, box };
      if (gl) this.upload(part);
      this.parts.push(part);
    };
    const legArt = layer(), lc = ctx2d(legArt);
    cut(lc, pants, "!" + hip, "!" + shoes, "!" + (cfg.pants ? PATHS.varsity : PATHS.arm));
    cut(lc, foot, shoes);
    lc.save(); lc.globalCompositeOperation = "destination-out";
    paint(lc, "M0 589H469L448 686 409 762 391 779 353 784 368 822 362 850 356 887 311 907 0 906Z", "#000");
    lc.restore();
    // cloth hidden behind the lowered hand and the inside of the near thigh
    lc.globalCompositeOperation = "destination-over";
    paint(lc, "M333 852L352 764 430 705 466 682 455 734 394 824 368 885 324 921Z", cfg.pants ? "#484627" : "#343038", "#100f14");
    paint(lc, "M341 810L371 803 369 862 331 875Z", cfg.pants ? "#36381e" : "#231f29", "#100f14");
    add("far", [390, 610, 840, 1520], (c) => {
      paint(c, "M451 673L593 676 620 824 549 975 499 917 454 832Z", cfg.pants ? "#35351e" : "#211f29", "#0e0c0f");
      cut(c, legArt, "!" + front.replace("559 680 Q590 749 519", "555 680 Q586 749 515"));
    });
    add("near", [190, 585, 605, 1536], (c) => cut(c, legArt, front));
    add("coat", [225, 130, 745, 808], (c) => {
      // the back of the shoulder and the bag, seen when the arm swings
      paint(c, "M253 336Q285 268 351 270L431 303 438 553 402 594 364 594 351 551 318 512 290 444Z", cfg.jacket ? "#541120" : "#122c33", "#0a0b11");
      paint(c, "M264 336L340 340 351 411 317 456 289 429Z", cfg.jacket ? "#380a15" : "#0a1d22");
      paint(c, "M314 712L335 650 382 665 382 760 324 746Z", "#282329", "#0b0c11");
      paint(c, "M365 589L451 581 451 650 360 634Z", "#141217");
      cut(c, jacket, hip, "!" + arm, "!" + neck, "M0 0H800V700H355V556L308 521 0 500Z");
      cut(c, jacket, pocket, "!" + arm, "M324 710L335 655 353 618 447 490 608 450 590 805 318 800Z");
    });
    add("head", [358, 0, 602, 292], (c) => cut(c, art[cfg.hair! * 2]!, neck));
    add("arm", [175, 228, 427, 905], (c) => {
      const bottom = cfg.hand || this.clip === "jab" ? 1 : 0;
      cut(c, jacket, arm, split);
      c.save();
      c.translate(bottom && !cfg.jacket ? 4 : !bottom && cfg.jacket ? -4 : 0, -2);
      cut(c, art[bottom]!, bottom ? PATHS.varsity : PATHS.arm, "!" + split);
      c.restore();
    });
  }

  // Draws the loop at q (0..1 of the way through it).
  render(q: number): void {
    const gl = this.gl, flat = this.flat, clip = this.clip, facing = this.facing;
    const phase = q * TAU, walk = clip === "walk", idle = clip === "idle", jab = clip === "jab";
    const wave = Math.sin(phase), b = idle ? wave : 0, stride = walk ? wave : 0;
    const hit = jab ? smooth(.12, .31, q) * (1 - smooth(.36, .68, q)) : 0;
    // one bone: a turn by a about (x, y), after its parent's
    const bone = (x: number, y: number, a: number, parent = [1, 0, 0, 0]): number[] => {
      const co = Math.cos(a), si = Math.sin(a), [c, s, tx, ty] = parent as [number, number, number, number];
      return [c * co - s * si, c * si + s * co, tx + x * c - y * s - x * (c * co - s * si) + y * (c * si + s * co), ty + x * s + y * c - x * (c * si + s * co) - y * (c * co - s * si)];
    };
    const root = [1, 0, hit * 35, walk ? -9 * Math.cos(2 * phase) : 0];
    const torso = bone(473, 672, b * .009 + (walk ? .036 : 0) + hit * .135, root);
    const head = bone(463, 189, b * -.027 + (walk ? .025 * Math.cos(phase) : 0) - hit * .085, torso);
    const upper = bone(306, 352, b * .033 + stride * .42 - (jab ? .22 + hit * 1.49 : 0), torso);
    const lower = bone(286, 546, (jab ? -1.18 + hit * 1.2 : walk ? -.29 + stride * .14 : b * .042), upper);
    if (gl) gl.clear(gl.COLOR_BUFFER_BIT); else flat!.clearRect(0, 0, CANVAS_W, CANVAS_H);
    for (const p of this.parts) {
      const near = p.name === "near", leg = near || p.name === "far", arm = p.name === "arm";
      const sign = near ? 1 : -1, knee = near ? 1055 : 1035;
      const swing = (near ? -.29 : .23) + stride * sign * .34;
      const a = leg ? bone(near ? 463 : 553, 757, walk ? swing : (near ? .05 : -.03) * hit, root) : arm ? upper : p.name === "head" ? head : torso;
      const bend = walk ? .48 * Math.max(0, Math.cos(phase) * sign) : 0;
      const d = leg ? bone(near ? 366 : 602, knee, bend, a) : arm ? lower : torso;
      const foot = leg ? bone(near ? 305 : 612, 1340, walk ? -swing - bend * .47 : 0, d) : d;
      const point = (x: number, y: number): number[] => {
        const w = leg ? smooth(knee - 68, knee + 68, y) : arm ? smooth(471, 612, y) : p.name === "head" ? smooth(140, 199, y) : 0;
        const z = leg ? smooth(1290, 1372, y) : 0;
        const m = 1 - w, n = w - z;
        const c = a[0]! * m + d[0]! * n + foot[0]! * z, s = a[1]! * m + d[1]! * n + foot[1]! * z;
        const X = c * x - s * y + a[2]! * m + d[2]! * n + foot[2]! * z + 109;
        let Y = s * x + c * y + a[3]! * m + d[3]! * n + foot[3]! * z + 32;
        if (!leg) Y -= (b * 6 + (walk ? Math.sin(phase * 2) * 3 : 0)) * smooth(680, 355, y);
        return [facing === 1 ? X : CANVAS_W - X, Y, x / W, y / H];
      };
      const [x0, y0, x1, y1] = p.box as [number, number, number, number];
      if (gl) {
        const vertices: number[] = [];
        for (let y = y0; y < y1; y += 12) {
          for (let x = x0; x <= x1; x += x1 - x0) vertices.push(...point(x, y), ...point(x, y + 12));
          if (y + 12 < y1) vertices.push(...point(x1, y + 12), ...point(x0, y + 12));
        }
        gl.bindTexture(gl.TEXTURE_2D, p.tex!); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(vertices), gl.DYNAMIC_DRAW);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, vertices.length / 4);
      } else {
        for (let y = y0; y < y1; y += 8) {
          const x = (x0 + x1) / 2, A = point(x, y), B = point(x + 1, y), C = point(x, y + 8);
          flat!.save(); flat!.translate(A[0]!, A[1]!);
          flat!.transform(B[0]! - A[0]!, B[1]! - A[1]!, (C[0]! - A[0]!) / 8, (C[1]! - A[1]!) / 8, 0, 0);
          flat!.drawImage(p.source, x0, y, x1 - x0, 9, x0 - x, 0, x1 - x0, 9); flat!.restore();
        }
      }
    }
  }

  // Frees the GPU memory (and the WebGL context, of which a page may have only a few).
  destroy(): void {
    const gl = this.gl;
    if (gl) {
      for (const p of this.parts) if (p.tex) gl.deleteTexture(p.tex);
      (gl.getExtension("WEBGL_lose_context") as any)?.loseContext();
    }
    this.parts = []; this.gl = null;
  }
}

// Small pictures of Kian for the map (a walk loop and standing still, facing either way), `h` pixels tall.
export interface Sprites { walk: HTMLCanvasElement[][]; still: HTMLCanvasElement[]; h: number; w: number }
export async function sprites(look: KianLook, h: number, frames = 8): Promise<Sprites> {
  const k = new Kian();
  try {
    await k.ready();
    const w = Math.round(h * FIGURE_BOX.w / FIGURE_BOX.h);
    const snap = (): HTMLCanvasElement => {
      const c = layer(w, h), cx = c.getContext("2d")!;
      cx.imageSmoothingQuality = "high";
      cx.drawImage(k.canvas, FIGURE_BOX.x, FIGURE_BOX.y, FIGURE_BOX.w, FIGURE_BOX.h, 0, 0, w, h);
      return c;
    };
    const out: Sprites = { walk: [[], []], still: [], h, w };
    for (const [side, facing] of [[0, 1], [1, -1]] as Array<[number, number]>) {
      k.facing = facing;
      k.set(look, "still"); k.render(0); out.still[side] = snap();
      k.set(look, "walk");
      for (let i = 0; i < frames; i++) { k.render(i / frames); out.walk[side]!.push(snap()); }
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
    .then((l) => { mine = l; for (const f of listeners) f(l); return l; });
  return loading;
}
// After signing out or in as someone else.
export function forgetMyLook(): void { mine = null; loading = null; }
export function setMyLook(l: KianLook, post: Post, onError?: (e: unknown) => void): void {
  mine = cleanLook(l);
  for (const f of listeners) f(mine);
  clearTimeout(saveTimer);
  const body = mine;
  saveTimer = window.setTimeout(() => { post("/api/empire/look", body).catch((e) => onError?.(e)); }, 700);
}
