// The player's character (owner, 2026-12-15: "this is our character style now"): a front-facing figure in the game's
// comic style, a man or a woman (client/art/people/man.webp, woman.webp; 1024 x 1536, transparent), in a tee, jeans and
// sneakers. The player picks the body and recolours the skin, hair, tee, jeans and shoes; the art's own shading is kept
// (each colour is the chosen colour times how light the painted pixel is against the art's base colour). The figure is
// drawn on a fine mesh bent by a few smooth weights: the idle loop breathes (the chest widens, the upper body rises,
// the arms sway out a little), the walk bobs, steps each leg and swings the arms. WebGL draws it (a 2D canvas, without
// the bending, when WebGL is missing); it fills a 1200 x 1600 canvas.
//
// The look is a few numbers, saved on the server (migrations 052 and 053, GET/POST /api/empire/look) and chosen in the
// inventory's Style panel. (The module keeps its first name, after the first character art, Kian.)
/* eslint-disable @typescript-eslint/no-explicit-any */

const W = 1024, H = 1536, TAU = 2 * Math.PI;
export const CANVAS_W = 1200, CANVAS_H = 1600;
const OX = 88, OY = 40;   // where the art's frame sits in the canvas
// Where the figure is in the canvas, whatever the pose (for cropping it).
export const FIGURE_BOX = { x: 268, y: 50, w: 670, h: 1540 };

import { LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS, KEYS, choices, cleanLook as clean, dress, type Look } from "./wardrobe.js";
export { LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS };
export type KianLook = Look;
export const cleanLook = (x: unknown): KianLook => clean(x);
export function randomLook(): KianLook {
  const out: KianLook = {};
  for (const k of KEYS) out[k] = Math.floor(Math.random() * choices(k));
  return out;
}
export const sameLook = (a: KianLook, b: KianLook): boolean => KEYS.every((k) => a[k] === b[k]);

const clamp = (x: number): number => Math.max(0, Math.min(x, 1));
function smooth(a: number, b: number, x: number): number { const u = clamp((x - a) / (b - a)); return u * u * (3 - 2 * u); }
function layer(w = W, h = H): HTMLCanvasElement { return Object.assign(document.createElement("canvas"), { width: w, height: h }); }

// The two pictures, loaded once.
let art: Promise<HTMLImageElement[]> | null = null;
function loadArt(): Promise<HTMLImageElement[]> {
  art ??= Promise.all(["man", "woman"].map(async (n) => {
    const im = new Image();
    im.src = new URL(`art/people/${n}.webp`, document.baseURI).href;
    await im.decode();
    return im;
  }));
  art.catch(() => { art = null; });   // try again next time
  return art;
}

export type Clip = "still" | "idle" | "walk" | "jab";
export const CLIP_SECONDS: Record<Clip, number> = { still: 1, idle: 4, walk: 0.9, jab: 1 };
// The idle loop blinks once, for this part of it (about 130 ms of the 4 s).
const BLINK = [0.62, 0.652];
const COLS = 30, ROWS = 70, X0 = 170, X1 = 860, Y0 = 20, Y1 = 1530, CX = 512;

// One drawn character on a canvas of its own (1200 x 1600).
export class Kian {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGLRenderingContext | null;
  private flat: CanvasRenderingContext2D | null;
  private tex: WebGLTexture | null = null;
  private texShut: WebGLTexture | null = null;
  private shut: HTMLCanvasElement | null = null;
  private picture: HTMLCanvasElement | null = null;
  private art: HTMLImageElement[] = [];
  private cfg: KianLook = cleanLook({});
  private clip: Clip = "idle";
  private built = "";
  facing = 1;   // 1 as drawn, -1 mirrored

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

  // Sets the look and the loop; recolours the picture only when the look changes.
  set(look: KianLook, clip: Clip = this.clip): void {
    this.cfg = cleanLook(look);
    this.clip = clip;
    const key = JSON.stringify(this.cfg);
    if (key === this.built || !this.art.length) return;
    const dressed = dress(this.art[this.cfg.body === 1 ? 1 : 0]!, this.cfg);
    this.picture = dressed.open;
    this.shut = dressed.shut;
    this.built = key;
    const gl = this.gl;
    if (gl) {
      const upload = (pic: HTMLCanvasElement, old: WebGLTexture | null): WebGLTexture | null => {
        if (old) gl.deleteTexture(old);
        const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
        for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic);
        return t;
      };
      this.tex = upload(this.picture, this.tex);
      this.texShut = upload(this.shut, this.texShut);
    }
  }

  // Where the art's point (x, y) is drawn at q (0..1 of the way through the loop).
  private bend(x: number, y: number, q: number): [number, number] {
    const phase = q * TAU, clip = this.clip;
    const woman = this.cfg.body === 1;
    const side = x < CX ? -1 : 1, dx = Math.abs(x - CX);
    // the arms: outside the body, below the sleeves, above the hands' end (not the jeans)
    const arm = smooth(150, 178, dx) * smooth(600, 700, y) * (1 - smooth(1010, 1050, y));
    const sx = CX + side * (woman ? 168 : 200), sy = 590;   // the shoulders
    let ang = 0, X = x, Y = y;
    if (clip === "idle") {
      // standing easy: a slow breath (the upper body rises a little), the arms hang and drift a touch, and the weight
      // shifts gently from foot to foot
      const b = Math.sin(phase);
      const chest = smooth(360, 520, y) * (1 - smooth(820, 980, y));
      X = CX + (x - CX) * (1 + 0.004 * b * chest);
      Y -= 2.2 * (b + 1) * (1 - smooth(820, 1020, y)) + 0.8 * b * (1 - smooth(300, 400, y));
      ang = side * (0.004 + 0.003 * b);
      const sway = 0.0035 * Math.sin(phase + 0.6), cy = 1500, rx = X - CX, ry = Y - cy;
      X = CX + rx * Math.cos(sway) - ry * Math.sin(sway); Y = cy + rx * Math.sin(sway) + ry * Math.cos(sway);
    } else if (clip === "walk") {
      const s = Math.sin(phase);
      Y -= 9 * Math.abs(Math.cos(phase));   // a bob at each step
      // each leg lifts in turn, more at the foot
      const leg = smooth(930, 1350, y) * smooth(4, 30, dx);
      Y -= leg * 52 * Math.max(0, side < 0 ? s : -s);
      ang = side * 0.015 + 0.09 * s;   // the arms swing against the legs
      const sway = 0.025 * s, cy = 1500;
      const rx = X - CX, ry = Y - cy;
      X = CX + rx * Math.cos(sway) - ry * Math.sin(sway); Y = cy + rx * Math.sin(sway) + ry * Math.cos(sway);
    }
    if (arm > 0 && ang) {
      const a = ang * arm, rx = x - sx, ry = y - sy;
      X += (rx * Math.cos(a) - ry * Math.sin(a) + sx - x);
      Y += (rx * Math.sin(a) + ry * Math.cos(a) + sy - y);
    }
    return [X, Y];
  }

  // Draws the loop at q (0..1 of the way through it).
  render(q: number): void {
    const gl = this.gl, flat = this.flat, pic = this.picture;
    if (gl) gl.clear(gl.COLOR_BUFFER_BIT); else flat!.clearRect(0, 0, CANVAS_W, CANVAS_H);
    if (!pic) return;
    const m = this.facing === 1 ? 1 : -1;
    const at = (x: number, y: number): number[] => {
      const [X, Y] = this.clip === "still" ? [x, y] : this.bend(x, y, q);
      const px = X + OX;
      return [m === 1 ? px : CANVAS_W - px, Y + OY, x / W, y / H];
    };
    if (gl) {
      const v: number[] = [];
      const dx = (X1 - X0) / COLS, dy = (Y1 - Y0) / ROWS;
      for (let j = 0; j < ROWS; j++) {
        const y = Y0 + j * dy, yb = y + dy;
        for (let i = 0; i < COLS; i++) {
          const x = X0 + i * dx, xr = x + dx;
          const a = at(x, y), b = at(xr, y), c2 = at(x, yb), d = at(xr, yb);
          v.push(...a, ...b, ...c2, ...b, ...d, ...c2);
        }
      }
      const blink = this.clip === "idle" && q >= BLINK[0]! && q < BLINK[1]!;
      gl.bindTexture(gl.TEXTURE_2D, blink ? this.texShut : this.tex); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(v), gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, v.length / 4);
    } else {
      // without WebGL: the picture as it is, with the loop's bob
      const lift = this.clip === "idle" ? 3 * Math.sin(q * TAU) : this.clip === "walk" ? 9 * Math.abs(Math.cos(q * TAU)) : 0;
      flat!.save();
      if (m === -1) { flat!.translate(CANVAS_W, 0); flat!.scale(-1, 1); }
      const blink = this.clip === "idle" && q >= BLINK[0]! && q < BLINK[1]!;
      flat!.drawImage(blink && this.shut ? this.shut : pic, OX, OY - lift);
      flat!.restore();
    }
  }

  // Frees the GPU memory (and the WebGL context, of which a page may have only a few).
  destroy(): void {
    const gl = this.gl;
    if (gl) {
      if (this.tex) gl.deleteTexture(this.tex);
      if (this.texShut) gl.deleteTexture(this.texShut);
      (gl.getExtension("WEBGL_lose_context") as any)?.loseContext();
    }
    this.tex = null; this.texShut = null; this.gl = null; this.picture = null; this.shut = null;
  }
}

// Small pictures of the character for the map (a walk loop and standing still, facing either way), `h` pixels tall.
export interface Sprites { walk: HTMLCanvasElement[][]; still: HTMLCanvasElement[]; h: number; w: number }
export async function sprites(look: KianLook, h: number, frames = 8): Promise<Sprites> {
  const k = new Kian();
  try {
    await k.ready();
    const w = Math.round(h * FIGURE_BOX.w / FIGURE_BOX.h);
    const snap = (): HTMLCanvasElement => {
      const cv = layer(w, h), cx = cv.getContext("2d")!;
      cx.imageSmoothingQuality = "high";
      cx.drawImage(k.canvas, FIGURE_BOX.x, FIGURE_BOX.y, FIGURE_BOX.w, FIGURE_BOX.h, 0, 0, w, h);
      return cv;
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
