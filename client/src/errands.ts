// Errand mini-games (server: migration 030_errand_games.sql). At an errand's place the server issues a short game
// (seed, difficulty, expiry); the page plays it in the game overlay (#game, shared with the pickpocket and mug games)
// and sends back what the player did and when (milliseconds since the game began). The server checks it once and pays.
// Our own designs, touch and mouse alike (pointer events), sized for phones.
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import type { ErrandGame, ErrandParcel, ErrandPipes, ErrandResult, ErrandShelf, ErrandSort, ErrandTiming, StreetTask } from "./generated/messages.js";

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing`);
  return el as T;
}
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export interface ErrandHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  done(cash: number | null): void;   // the errand is over (paid or not): refresh the player and the errand chip
}

const KIND_TEXT: Record<string, string> = {
  delivery: "Deliver a parcel to", shopping: "Shop at", fixit: "Fix the pipes at", dogwalk: "Walk the dog to",
  paperwork: "Sort papers at", moving: "Help move to",
};
const LEVEL_TEXT: Record<string, string> = { easy: "easy", medium: "medium", hard: "hard" };

// The errand chip's text: what, where, and how hard.
export function errandText(task: StreetTask): string {
  return `${KIND_TEXT[task.kind] ?? "Errand at"} ${task.label}${task.level ? ` (${LEVEL_TEXT[task.level] ?? task.level})` : ""}`;
}

type Answer = Record<string, unknown>;

// "I'm here": ask for the game, play it, send the answer, say how it went.
export async function runErrand(h: ErrandHooks): Promise<void> {
  injectGameStyles();
  let g: ErrandGame;
  try {
    g = await Api.post<ErrandGame>("/api/street/errand/start", { key: h.key() });
  } catch (err) {
    h.toast(err instanceof Error ? err.message : String(err), true);
    return;
  }
  if (g.result) {
    h.toast(g.result.line, true);
    h.done(g.result.cash);
    return;
  }
  $("game").classList.add("errand");
  const answer = await play(g);
  $("game").hidden = true;
  $("game").classList.remove("errand");
  try {
    const r = await Api.post<ErrandResult>("/api/street/errand/finish", { id: g.id, key: h.key(), ...answer });
    h.toast(r.line, r.success ? "good" : true);
    h.done(r.cash);
  } catch (err) {
    h.toast(err instanceof Error ? err.message : String(err), true);
    h.done(null);
  }
}

export function play(g: ErrandGame): Promise<Answer> {
  if (g.parcels) return playParcels(g, g.parcels);
  if (g.shelf) return playShelf(g, g.shelf);
  if (g.pipes) return playPipes(g, g.pipes);
  if (g.timing) return playTiming(g, g.timing);
  if (g.sort) return playSort(g, g.sort);
  return Promise.resolve({});
}

// The overlay, a clock that started when the server issued the game, and a way to stop early.
interface Round {
  now(): number;                    // ms since the game began (the server's clock: elapsedMs when it arrived)
  finish(): void;
  done: boolean;
}
function open(g: ErrandGame, title: string, help: string, body: string, onEnd: () => void): Round {
  $("game-title").textContent = title;
  $("game-help").textContent = help;
  $("game-body").innerHTML = `<div class="eg">${body}</div>
    <div class="eg-foot"><span class="eg-pay">${g.pay ? `$${g.pay} · ` : ""}${esc(g.level)}</span>
    <button type="button" class="ghost small" id="eg-stop">Stop</button></div>`;
  $("game").hidden = false;
  const t0 = performance.now() - g.elapsedMs;
  let raf = 0;
  const r: Round = {
    now: () => Math.round(performance.now() - t0),
    done: false,
    finish: () => {
      if (r.done) return;
      r.done = true;
      cancelAnimationFrame(raf);
      onEnd();
    },
  };
  const frame = (): void => {
    const t = r.now();
    $("game-time").style.transform = `scaleX(${Math.max(0, 1 - t / g.timeMs)})`;
    if (t >= g.timeMs) return r.finish();
    raf = requestAnimationFrame(frame);
  };
  raf = requestAnimationFrame(frame);
  $("eg-stop").addEventListener("click", () => r.finish());
  return r;
}
function tap(el: Element, fn: (e: PointerEvent) => void): void {
  el.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    fn(e as PointerEvent);
  });
}

// ---- delivery: which door is the parcel for?

function playParcels(g: ErrandGame, rounds: ErrandParcel[]): Promise<Answer> {
  return new Promise((resolve) => {
    const picks: Array<{ door: number; t: number }> = [];
    const r = open(g, "Delivery", "Find the door the parcel is addressed to. Look closely: some numbers are alike.",
      `<div class="eg-parcel" id="eg-parcel"></div><div class="eg-doors" id="eg-doors"></div><div class="eg-count" id="eg-count"></div>`,
      () => resolve({ picks }));
    const show = (): void => {
      const k = picks.length;
      const round = rounds[k];
      if (!round) return r.finish();
      $("eg-parcel").innerHTML = `<b>Parcel</b><span>${esc(round.parcel)}</span>`;
      $("eg-count").textContent = `${k + 1} of ${rounds.length}`;
      const doors = $("eg-doors");
      doors.style.setProperty("--cols", String(round.doors.length > 6 ? 4 : round.doors.length > 4 ? 3 : 2));
      doors.innerHTML = round.doors.map((d, i) => `<button type="button" class="eg-door" data-i="${i}"><i></i><span>${esc(d)}</span></button>`).join("");
      for (const b of doors.querySelectorAll<HTMLButtonElement>("button")) {
        tap(b, () => {
          if (r.done || picks.length !== k) return;
          const i = Number(b.dataset.i);
          picks.push({ door: i, t: r.now() });
          b.classList.add("No. " + round.doors[i] === round.parcel ? "right" : "wrong");
          setTimeout(show, 280);
        });
      }
    };
    show();
  });
}

// ---- shopping: remember the list, then pick it off the shelf

function playShelf(g: ErrandGame, s: ErrandShelf): Promise<Answer> {
  return new Promise((resolve) => {
    const picks: Array<{ item: number; t: number }> = [];
    const r = open(g, "Shopping", `Remember the list. Then pick those ${s.list.length} things off the shelf.`,
      `<div class="eg-list" id="eg-list">${s.list.map((x) => `<span>${esc(x)}</span>`).join("")}</div>
       <div class="eg-shelf" id="eg-shelf" hidden>${s.shelf.map((x, i) => `<button type="button" data-i="${i}">${esc(x)}</button>`).join("")}</div>
       <div class="eg-count" id="eg-count"></div>`,
      () => resolve({ picks }));
    const shelf = $("eg-shelf");
    shelf.style.setProperty("--cols", String(s.shelf.length > 12 ? 4 : 3));
    const tick = (): void => {
      if (r.done) return;
      const left = s.showMs - r.now();
      if (left > 0) {
        $("eg-count").textContent = `The list goes in ${Math.ceil(left / 1000)} s`;
        setTimeout(tick, 100);
        return;
      }
      $("eg-list").innerHTML = s.list.map(() => "<span>?</span>").join("");
      shelf.hidden = false;
      $("eg-count").textContent = `0 of ${s.list.length} picked`;
    };
    tick();
    for (const b of shelf.querySelectorAll<HTMLButtonElement>("button")) {
      tap(b, () => {
        if (r.done || shelf.hidden || b.disabled) return;
        picks.push({ item: Number(b.dataset.i), t: r.now() });
        b.disabled = true;
        b.classList.add("picked");
        $("eg-count").textContent = `${picks.length} of ${s.list.length} picked`;
        if (picks.length >= s.list.length) setTimeout(() => r.finish(), 250);
      });
    }
  });
}

// ---- fix-it: turn the pieces until the water gets from the tap on the left to the drain on the right

const N = 1, E = 2, S = 4, W = 8;
const rot = (m: number, k: number): number => {
  for (let i = 0; i < ((k % 4) + 4) % 4; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
};
// The cells the water reaches from the tap, and whether it gets out at the drain (the server's errand_flows).
export function flow(n: number, masks: number[], entry: number, exit: number): { wet: Set<number>; through: boolean } {
  const wet = new Set<number>();
  let x = 0, y = entry, came = W;
  for (let steps = 0; steps <= n * n; steps++) {
    if (x < 0 || y < 0 || x >= n || y >= n) break;
    const m = masks[y * n + x]!;
    if (!(m & came)) break;
    wet.add(y * n + x);
    const go = m & ~came & 15;
    if (go === E && x === n - 1) return { wet, through: y === exit };
    if (go === N) { y--; came = S; } else if (go === E) { x++; came = W; } else if (go === S) { y++; came = N; } else { x--; came = E; }
  }
  return { wet, through: false };
}
function pipeSvg(m: number): string {
  const ends: Record<number, string> = { [N]: "50,0", [E]: "100,50", [S]: "50,100", [W]: "0,50" };
  const lines = [N, E, S, W].filter((b) => m & b).map((b) => `<line x1="50" y1="50" x2="${ends[b]!.split(",")[0]}" y2="${ends[b]!.split(",")[1]}"/>`).join("");
  return `<svg viewBox="0 0 100 100" aria-hidden="true">${lines}<circle cx="50" cy="50" r="11"/></svg>`;
}

function playPipes(g: ErrandGame, p: ErrandPipes): Promise<Answer> {
  return new Promise((resolve) => {
    const turns: Array<{ cell: number; t: number }> = [];
    const masks = Array.from({ length: p.n * p.n }, (_, k) => rot(p.pieces[k] === "s" ? N | S : N | E, p.turns[k] ?? 0));
    const r = open(g, "Fix the pipes", "Tap a piece to turn it. Connect the tap on the left to the drain on the right.",
      `<div class="eg-pipes" id="eg-pipes" style="--n:${p.n}"></div>`, () => resolve({ turns }));
    const grid = $("eg-pipes");
    let html = "";
    for (let y = 0; y < p.n; y++) {
      html += `<span class="eg-end">${y === p.entry ? '<b class="eg-tap" title="Water in"></b>' : ""}</span>`;
      for (let x = 0; x < p.n; x++) html += `<button type="button" class="eg-pipe" data-k="${y * p.n + x}"></button>`;
      html += `<span class="eg-end">${y === p.exit ? '<b class="eg-drain" title="Drain"></b>' : ""}</span>`;
    }
    grid.innerHTML = html;
    const cells = Array.from(grid.querySelectorAll<HTMLButtonElement>(".eg-pipe"));
    const draw = (): boolean => {
      const f = flow(p.n, masks, p.entry, p.exit);
      cells.forEach((b, k) => {
        b.innerHTML = pipeSvg(masks[k]!);
        b.classList.toggle("wet", f.wet.has(k));
      });
      grid.classList.toggle("through", f.through);
      return f.through;
    };
    draw();
    for (const b of cells) {
      tap(b, () => {
        if (r.done) return;
        const k = Number(b.dataset.k);
        masks[k] = rot(masks[k]!, 1);
        turns.push({ cell: k, t: r.now() });
        if (draw()) setTimeout(() => r.finish(), 600);
      });
    }
  });
}

// ---- dog walk and carrying: tap while the marker is in the zone

function playTiming(g: ErrandGame, tm: ErrandTiming): Promise<Answer> {
  return new Promise((resolve) => {
    const taps: number[] = [];
    const dog = g.kind === "dogwalk", pick = g.kind === "lockpick";
    const r = open(g, pick ? "Lockpick" : dog ? "Dog walk" : "Carrying",
      pick ? "Tap Pick when the pin lines up with the green. Miss and the alarm goes off."
        : dog ? "He pulls! Tap Walk when the lead is in the green to keep him on the path." : "Tap Step when the boxes are steady (in the green).",
      `<div class="eg-track"><div class="eg-rail"><i class="eg-zone" id="eg-zone"></i><i class="eg-marker ${pick ? "pin" : dog ? "dog" : "box"}" id="eg-marker"></i></div></div>
       <div class="eg-count" id="eg-count"></div>
       <button type="button" class="gold reach" id="eg-go">${pick ? "Pick" : dog ? "Walk" : "Step"}</button>`,
      () => resolve({ taps }));
    let cue = tm.firstMs, raf = 0, flash = "";
    const zone = $("eg-zone"), marker = $("eg-marker");
    const frame = (): void => {
      if (r.done) return;
      const k = taps.length, z = tm.rounds[k];
      if (!z) return r.finish();
      const t = r.now();
      zone.style.left = `${z.lo * 100}%`;
      zone.style.width = `${(z.hi - z.lo) * 100}%`;
      const ready = t >= cue;
      let pos = 0;
      if (ready) {
        const x = (t - cue) / tm.periodMs + z.phase;
        pos = 1 - Math.abs(2 * (x - Math.floor(x)) - 1);
      }
      marker.style.left = `${pos * 100}%`;
      marker.style.opacity = ready ? "1" : "0.25";
      $("eg-count").textContent = flash || (ready ? `${k + 1} of ${tm.rounds.length}` : "Ready…");
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    tap($("eg-go"), () => {
      const t = r.now(), z = tm.rounds[taps.length];
      if (r.done || !z || t < cue) return;
      const x = (t - cue) / tm.periodMs + z.phase;
      const pos = 1 - Math.abs(2 * (x - Math.floor(x)) - 1);
      taps.push(t);
      flash = pos >= z.lo - 0.02 && pos <= z.hi + 0.02 ? (pick ? "Click!" : "Nice!") : pick ? "It slipped!" : dog ? "He pulled!" : "Wobbly!";
      setTimeout(() => (flash = ""), tm.gapMs - 100);
      cue = t + tm.gapMs;
      if (taps.length >= tm.rounds.length) {
        cancelAnimationFrame(raf);
        setTimeout(() => r.finish(), 300);
      }
    });
  });
}

// ---- paperwork: each paper into its tray

function playSort(g: ErrandGame, s: ErrandSort): Promise<Answer> {
  return new Promise((resolve) => {
    const sorts: Array<{ tray: string; t: number }> = [];
    const r = open(g, "Paperwork", "Put each paper in the right tray.",
      `<div class="eg-paper" id="eg-paper"></div><div class="eg-count" id="eg-count"></div>
       <div class="eg-trays" style="--cols:${s.trays.length}">${s.trays.map((t) => `<button type="button" data-t="${esc(t)}">${esc(t)}</button>`).join("")}</div>`,
      () => resolve({ sorts }));
    const show = (): void => {
      const p = s.papers[sorts.length];
      if (p === undefined) return r.finish();
      const el = $("eg-paper");
      el.classList.remove("in");
      void el.offsetWidth;
      el.classList.add("in");
      el.textContent = p;
      $("eg-count").textContent = `${sorts.length + 1} of ${s.papers.length}`;
    };
    show();
    for (const b of $("game-body").querySelectorAll<HTMLButtonElement>(".eg-trays button")) {
      tap(b, () => {
        if (r.done || sorts.length >= s.papers.length) return;
        sorts.push({ tray: b.dataset.t!, t: r.now() });
        show();
      });
    }
  });
}
