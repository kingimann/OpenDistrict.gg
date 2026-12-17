import { chipDepth } from "./sceneDepth.js";
// The casino's living layer (owner's blackjack animation pack, 2026-12-17, client/art/casino/anim): the dealer and the
// player at the table, the guests in the other seats, and the chips: tossed onto the bet circle, cleared back, swept
// to the dealer's tray on a loss, paid out next to the bet on a win, split in two on a surrender. A canvas laid over the
// overhead table; every position is a fraction of the table's own box (x of its width, y of its height), as the pack
// records them. The motion (motion.json) is the pack's own paths at 30 frames a second, one chip per path, and the
// stacks follow them chip by chip, 0.0057 of the table's height apart.

export type Pos = 0 | 1 | 2 | 3 | 4;   // the seats, as seen from the player's chair: 0 far right ... 2 the player ... 4 far left
type Track = Array<[number, number, number, number, number, number] | null>;   // [sheet frame, x, y, width, opacity, height above felt]
interface Clip { n: number; dealer: number[]; player: number[]; glints: Array<[number, number, number] | null>; a: Track; b: Track | null }
interface Motion { fps: number; stackStep: number; tray: [number, number]; bet: [number, number]; clips: Record<string, Clip> }

const art = (p: string): string => new URL(`art/casino/${p}`, document.baseURI).href;
const VALUES = [5, 25, 100, 500, 1000];
const COLS = 12, TILE = 96;   // the chip sheets: 12 columns of 96 px tiles; 24 frames each of bet, return, collect, payout
const SETTLED = 23;           // the last frame of the bet toss: a chip lying flat
// the guests and their places (centre x, centre y, width), from the pack's atlas; the player's chair is the middle
const GUEST: Array<string | null> = ["red", "navy", null, "plum", "gold"];
const BODY: Array<[number, number, number]> = [[0.98, 0.38, 0.28], [0.816, 0.79, 0.28], [0.5, 0.98, 0.3], [0.184, 0.79, 0.28], [0.02, 0.38, 0.28]];
// each seat's betting circle on the felt
export const BET: Array<[number, number]> = [[0.79, 0.5], [0.63, 0.73], [0.5, 0.782], [0.37, 0.73], [0.21, 0.5]];
// the player's own hands at the rail (owner: "the chip i bet should come from me"): bets leave them, chips come back to them
const HAND: [number, number] = [0.57, 1.03];   // (the right hand in the player's first frame)
const DEALER: [number, number, number] = [0.3825, -0.1485, 0.235], PLAYER: [number, number, number] = [0.3622, 0.7569, 0.3063];
// the canvas reaches past the table: the dealer above, the player and the chip rack below, the guests at the sides
const PAD = { l: 0.17, r: 0.17, t: 0.2, b: 0.5 };

// an amount as chips, the largest first (the stack is drawn bottom up), a dozen at most
export function chipsOf(amount: number): number[] {
  const out: number[] = [];
  let left = Math.round(amount);
  for (const v of [...VALUES].reverse()) while (left >= v && out.length < 12) { out.push(v); left -= v; }
  if (!out.length && amount > 0) out.push(5);
  return out;
}
const ease = (t: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 1.52);

interface Flying { value: number; track: Track; from: number; to: number; delay: number; at: (f: number, x: number, y: number) => [number, number] }
interface Anim { start: number; n: number; chips: Flying[]; actor: "dealer" | "player" | null; clip: Clip; offset: number; glints: boolean; done: () => void }

export class Stage {
  private cv: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private motion: Motion | null = null;
  private sheets = new Map<number, HTMLImageElement>();
  private flat = new Map<number, HTMLImageElement>();
  private actors: { dealer?: HTMLImageElement; player?: HTMLImageElement; guests: Map<string, HTMLImageElement> } = { guests: new Map() };
  private stacks: number[][] = [[], [], [], [], []];
  private flying = [0, 0, 0, 0, 0];   // chips on their way to each seat's stack
  private hidden = new Set<Pos>();   // seats whose stack is in the air
  private guests: Array<string | null> = [null, null, null, null, null];
  private player = true;
  private anims: Anim[] = [];
  private dealerFrame = 0;
  private playerFrame = 0;
  private w = 0;
  private h = 0;

  constructor(private table: HTMLElement) {
    this.cv = document.createElement("canvas");
    this.cv.className = "cs-stage";
    this.cv.style.cssText = `position:absolute;pointer-events:none;left:${-PAD.l * 100}%;top:${-PAD.t * 100}%;width:${(1 + PAD.l + PAD.r) * 100}%;height:${(1 + PAD.t + PAD.b) * 100}%;z-index:0`;
    table.prepend(this.cv);
    this.ctx = this.cv.getContext("2d")!;
    for (const v of VALUES) this.flat.set(v, this.img(art(`chips/${v}.webp`)));
    new ResizeObserver(() => this.resize()).observe(table);
    this.resize();
    void this.load();
    const loop = (): void => { this.draw(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  private img(src: string): HTMLImageElement { const im = new Image(); im.decoding = "async"; im.src = src; return im; }
  private async load(): Promise<void> {
    try {
      const r = await fetch(art("anim/motion.json"));
      if (r.ok) this.motion = await r.json() as Motion;
    } catch { /* the chips just appear, without the motion */ }
    this.actors.dealer = this.img(art("anim/dealer.webp"));
    this.actors.player = this.img(art("anim/player.webp"));
    for (const g of GUEST) if (g) this.actors.guests.set(g, this.img(art(`anim/guests/${g}.webp`)));
    for (const v of [5, 25, 100]) this.sheet(v);
  }
  private sheet(v: number): HTMLImageElement {
    let s = this.sheets.get(v);
    if (!s) { s = this.img(art(`anim/chips/${v}.webp`)); this.sheets.set(v, s); }
    return s;
  }
  private resize(): void {
    const r = this.table.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * (1 + PAD.l + PAD.r) * dpr); this.cv.height = Math.round(r.height * (1 + PAD.t + PAD.b) * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, r.width * PAD.l * dpr, r.height * PAD.t * dpr);
  }
  // a point on the page (a chip button's centre) in table fractions
  frac(el: Element): [number, number] {
    const a = el.getBoundingClientRect(), t = this.table.getBoundingClientRect();
    return [(a.left + a.width / 2 - t.left) / t.width, (a.top + a.height / 2 - t.top) / t.height];
  }

  // who sits where: the guests' figures (others at a shared table) and whether the player's own chair is taken
  seat(guests: Array<string | null>, player: boolean): void { this.guests = guests; this.player = player; }
  // a seat's stack, without motion (a page opened mid-round)
  set(pos: Pos, amount: number): void { this.stacks[pos] = chipsOf(amount); this.hidden.delete(pos); }
  amount(pos: Pos): number { return this.stacks[pos]!.reduce((a, b) => a + b, 0); }
  busy(): boolean { return this.anims.length > 0; }

  private run(clip: Clip, chips: Flying[], actor: Anim["actor"], offset = 0, glints = false): Promise<void> {
    return new Promise((done) => {
      const n = Math.max(clip.n - offset, ...chips.map((c) => c.to - c.from + c.delay + 1));
      this.anims.push({ start: performance.now(), n, chips, actor, clip, offset, glints, done });
    });
  }
  // a chip tossed onto a seat's bet: from a chip button (the player) or from the guest's own place
  async toss(pos: Pos, value: number, from?: [number, number]): Promise<void> {
    const m = this.motion, clip = m?.clips.bet;
    const k = this.stacks[pos]!.length + this.flying[pos]!;
    if (!m || !clip) { this.stacks[pos]!.push(value); return; }
    this.flying[pos]!++;
    const src = pos === 2 ? HAND : from ?? [BODY[pos]![0], BODY[pos]![1]];
    const so = [src[0] - m.tray[0], src[1] - m.tray[1]], eo = [BET[pos]![0] - m.bet[0], BET[pos]![1] - m.bet[1] - k * m.stackStep];
    const fly: Flying = { value, track: clip.a, from: 1, to: 24, delay: 0, at: (f, x, y) => {
      const e = ease(f / 18);
      return [x + so[0]! * (1 - e) + eo[0]! * e, y + so[1]! * (1 - e) + eo[1]! * e];
    } };
    this.sheet(value);
    await this.run({ ...clip, n: 25 }, [fly], null, 0, pos === 2);
    this.flying[pos]!--;
    this.stacks[pos]!.push(value);
  }
  // a seat's chips taken back (Clear, or a guest who left): the top chip first
  async clear(pos: Pos, to?: [number, number]): Promise<void> {
    const m = this.motion, clip = m?.clips.clear, st = this.stacks[pos]!;
    if (!st.length) return;
    if (!m || !clip) { this.stacks[pos] = []; return; }
    const dst = to ?? (pos === 2 ? HAND : [BODY[pos]![0], BODY[pos]![1]]);
    const chips = st.map((value, k): Flying => {
      const so = [BET[pos]![0] - m.bet[0], BET[pos]![1] - m.bet[1] - k * m.stackStep], eo = [dst[0] - m.tray[0], dst[1] - m.tray[1]];
      return { value, track: clip.a, from: 0, to: 24, delay: (st.length - 1 - k) * 2, at: (f, x, y) => {
        const e = ease(f / 24); return [x + so[0]! * (1 - e) + eo[0]! * e, y + so[1]! * (1 - e) + eo[1]! * e];
      } };
    });
    this.hidden.add(pos); this.stacks[pos] = [];
    await this.run(clip, chips, null);
    this.hidden.delete(pos);
  }
  // the round's end at one seat: what was staked, what comes back. Back to the player (a push, the stake of a win),
  // the rest to the dealer's tray (a loss, the house's half of a surrender), and the winnings out of the tray.
  async settle(pos: Pos, staked: number, payout: number, surrender = false): Promise<void> {
    const m = this.motion, st = this.stacks[pos]!;
    const back = Math.min(payout, staked), profit = Math.max(0, payout - staked), house = Math.max(0, staked - back);
    if (!m || !st.length) { this.stacks[pos] = []; return; }
    const dx = BET[pos]![0] - m.bet[0], dy = BET[pos]![1] - m.bet[1];
    const body = BODY[pos]!;
    // a path recorded for the player's chair, moved to this seat: near the bet it follows the seat; past the bet it heads for the seat's owner
    const moved = (k: number, home: boolean) => (f: number, x: number, y: number): [number, number] => {
      if (pos === 2) return [x, y - k * m.stackStep];
      const near = Math.min(1, Math.max(0, (y - 0.2) / (m.bet[1] - 0.2)));
      if (home && y > m.bet[1]) { const t = Math.min(1, (y - m.bet[1]) / 0.2); return [BET[pos]![0] + (x - m.bet[0]) * (1 - t) + (body[0] - BET[pos]![0]) * t, BET[pos]![1] + (body[1] - BET[pos]![1]) * t - k * m.stackStep]; }
      return [x + dx * near, y + dy * near - k * m.stackStep];
    };
    let clip: Clip, chips: Flying[] = [], actor: Anim["actor"] = "dealer", offset = 0;
    if (house >= staked) {                        // all of it to the tray
      clip = m.clips.loss!;
      chips = st.map((value, k) => ({ value, track: clip.a, from: 0, to: clip.n - 1, delay: 0, at: moved(k, false) }));
    } else if (house > 0) {                       // part back, part to the tray (a surrender, or hands that won and lost)
      clip = m.clips.surrender!;
      const keep = chipsOf(back), lose = chipsOf(house);
      chips = [...keep.map((value, k) => ({ value, track: clip.a, from: 0, to: clip.n - 1, delay: 0, at: moved(k, true) })),
               ...lose.map((value, k) => ({ value, track: clip.b!, from: 0, to: clip.n - 1, delay: 0, at: moved(k, false) }))];
      actor = surrender && pos === 2 ? "player" : "dealer";
    } else {                                      // the stake back, and the winnings beside it (a push has none)
      clip = m.clips.win!;
      const win = chipsOf(profit);
      chips = [...st.map((value, k) => ({ value, track: clip.a, from: profit ? 0 : 44, to: clip.n - 1, delay: 0, at: moved(k, true) })),
               ...win.map((value, k) => ({ value, track: clip.b!, from: 0, to: clip.n - 1, delay: 0, at: moved(k, true) }))];
      if (!profit) { actor = null; offset = 44; }
      for (const v of win) this.sheet(v);
    }
    for (const v of st) this.sheet(v);
    this.hidden.add(pos); this.stacks[pos] = [];
    await this.run(clip, chips, actor, offset, pos === 2);
    this.hidden.delete(pos);
  }

  private chip(v: number, frame: number, x: number, y: number, w: number, a: number): void {
    const s = this.sheets.get(v), size = w * this.w, c = this.ctx;
    c.globalAlpha = a;
    chipDepth(c, x * this.w, y * this.h, size);
    if (s && s.complete && s.naturalWidth) c.drawImage(s, (frame % COLS) * TILE, Math.floor(frame / COLS) * TILE, TILE, TILE, x * this.w - size / 2, y * this.h - size / 2, size, size);
    else { const f = this.flat.get(v); if (f?.complete) c.drawImage(f, x * this.w - size * 0.45, y * this.h - size * 0.45, size * 0.9, size * 0.9); }
    c.globalAlpha = 1;
  }
  private actor(im: HTMLImageElement | undefined, frame: number, box: [number, number, number], cols: number): void {
    if (!im || !im.complete || !im.naturalWidth) return;
    const tw = im.naturalWidth / cols, th = im.naturalHeight / Math.ceil(36 / cols);
    const w = box[2] * this.w, h = w * th / tw;
    this.ctx.drawImage(im, (frame % cols) * tw, Math.floor(frame / cols) * th, tw, th, box[0] * this.w, box[1] * this.h, w, h);
  }
  private draw(): void {
    const c = this.ctx, m = this.motion;
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, this.cv.width, this.cv.height); c.restore();
    if (!this.w) return;
    // the stacks at rest
    const step = m?.stackStep ?? 0.0057, cw = 0.071;
    this.stacks.forEach((st, i) => {
      if (this.hidden.has(i as Pos)) return;
      st.forEach((v, k) => this.chip(v, SETTLED, BET[i]![0], BET[i]![1] - k * step, cw, 1));
    });
    // the chips in the air, and the actors' frames
    const now = performance.now();
    let dealer = 0, player = 0;
    for (const a of [...this.anims]) {
      const f = Math.floor((now - a.start) / 1000 * (m?.fps ?? 30));
      for (const ch of a.chips) {
        const lf = f - ch.delay;
        const i = Math.min(ch.to, Math.max(ch.from, ch.from + lf));
        const p = ch.track[i];
        if (!p) continue;
        const [x, y] = ch.at(i - ch.from, p[1], p[2]);
        this.chip(ch.value, p[0], x, y, p[3], p[4]);
      }
      const cf = Math.min(a.clip.dealer.length - 1, f + a.offset);
      if (a.actor === "dealer") dealer = a.clip.dealer[cf] ?? 0;
      if (a.actor === "player") { player = a.clip.player[cf] ?? 0; dealer = a.clip.dealer[cf] ?? 0; }
      const g = a.clip.glints[cf];
      if (g && a.glints) {
        c.strokeStyle = `rgba(255,214,120,${(1 - g[2]) * 0.9})`; c.lineWidth = 2;
        c.beginPath(); c.ellipse(g[0] * this.w, g[1] * this.h, (0.03 + g[2] * 0.03) * this.w, (0.02 + g[2] * 0.02) * this.w, 0, 0, Math.PI * 2); c.stroke();
      }
      if (f >= a.n) { this.anims.splice(this.anims.indexOf(a), 1); a.done(); }
    }
    // the guests over the chips (what is paid to them goes into their hands)
    this.guests.forEach((name, i) => {
      const g = name ? this.actors.guests.get(GUEST[i] ?? "") : undefined;
      if (!g || !g.complete || !g.naturalWidth) return;
      const [x, y, w] = BODY[i]!, size = w * this.w;
      c.drawImage(g, x * this.w - size / 2, y * this.h - size / 2, size, size);
    });
    this.dealerFrame = dealer; this.playerFrame = player;
    this.actor(this.actors.dealer, this.dealerFrame, DEALER, 6);
    if (this.player) this.actor(this.actors.player, this.playerFrame, PLAYER, 6);
  }
}
