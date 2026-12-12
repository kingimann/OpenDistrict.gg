// Loot spots and finds (server: migration 041_loot.sql). At close zoom, the bins, dumpsters, benches and parked cars
// the server placed along the streets show on a layer of their own over the map. Tap one near you: a bin, dumpster or
// bench is searched (a few seconds by the server's clock, then what was found opens in the inventory to drag into your
// pockets); a parked car is a break-in, a crime, played as a lockpick game the server checks. Things found while
// walking are told once. A lost wallet or phone in your pockets can be kept or handed in at a police station.
import * as Api from "./api.js";
import { play } from "./errands.js";
import { injectGameStyles } from "./gamestyle.js";
import { latToY, lonToX, TILE } from "./geo.js";
import type { ErrandGame, LootBreakin, LootNear, LootOpened, LootPicked, LootSearch, LootSpot } from "./generated/messages.js";

export interface LootHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  view(): { lon: number; lat: number; zoom: number };
  openInv(inv: number): void;
  ask(title: string, text: string, confirm: string, danger?: boolean): Promise<boolean>;
  refresh(): void;
}

const MIN_ZOOM = 17;
const LABEL: Record<string, string> = { bin: "Bin", dumpster: "Dumpster", bench: "Bench", car: "Parked car" };
let hooks: LootHooks;
let spots: LootSpot[] = [];
let asked = "";
let busy = false;
let searching: { id: number; until: number; ms: number } | null = null;
let lost: Array<{ slot: number; kind: string }> = [];

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function initLoot(h: LootHooks): void {
  hooks = h;
  injectGameStyles();
  const layer = document.createElement("div");
  layer.id = "loot-layer";
  document.body.appendChild(layer);
  layer.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-spot]");
    if (b) void tap(Number(b.dataset.spot));
  });
  const chip = document.createElement("div");
  chip.id = "lostfound";
  chip.hidden = true;
  document.body.appendChild(chip);
  window.setInterval(() => void refresh(false), 3000);
  requestAnimationFrame(draw);
}

// Ask for the spots when the view moves to another part of town (and now and then for walking finds).
let lastAsk = 0;
async function refresh(force: boolean): Promise<void> {
  if (!Api.signedIn() || document.getElementById("stats")?.hidden) return;
  const v = hooks.view();
  if (v.zoom < MIN_ZOOM - 0.5) {
    if (Date.now() - lastAsk < 60000) return;   // far out: only finds, now and then
  }
  const key = `${Math.round(v.lon * 1500)}/${Math.round(v.lat * 1500)}`;
  if (!force && key === asked && Date.now() - lastAsk < 30000) return;
  asked = key;
  lastAsk = Date.now();
  try {
    const r = await Api.post<LootNear>("/api/loot/near", { lon: v.lon, lat: v.lat });
    spots = r.spots;
    for (const f of r.finds) hooks.toast(f, "good");
    if (r.finds.length) await lostAndFound();
  } catch {
    // a guest or an older server: no loot layer
  }
}

async function lostAndFound(): Promise<void> {
  try {
    const inv = await Api.get<{ me: { items: Array<{ slot: number; kind: string }> } }>("/api/inv/me");
    lost = inv.me.items.filter((i) => i.slot >= 0 && (i.kind === "lost_wallet" || i.kind === "lost_phone"));
  } catch {
    lost = [];
  }
  const chip = el("lostfound");
  chip.hidden = lost.length === 0;
  if (!lost.length) return;
  const w = lost.find((x) => x.kind === "lost_wallet");
  chip.innerHTML = `<span>You have ${lost.length === 1 ? (w ? "a lost wallet" : "a lost phone") : `${lost.length} lost things`}</span>
    ${w ? `<button type="button" class="ghost small" data-keep="${w.slot}">Keep the cash</button>` : ""}
    <button type="button" class="gold small" data-return="${lost[0]!.slot}">Hand in at a police station</button>`;
  chip.querySelector<HTMLElement>("[data-keep]")?.addEventListener("click", async (e) => {
    if (!(await hooks.ask("Keep it?", "The cash is yours, but it isn't honest money, and people talk.", "Keep the cash", true))) return;
    await lostAction("keep", Number((e.target as HTMLElement).dataset.keep));
  });
  chip.querySelector<HTMLElement>("[data-return]")?.addEventListener("click", (e) => void lostAction("return", Number((e.target as HTMLElement).dataset.return)));
}
async function lostAction(what: "keep" | "return", slot: number): Promise<void> {
  try {
    const r = await Api.post<{ line: string | null }>(`/api/loot/${what}`, { slot, key: hooks.key() });
    if (r.line) hooks.toast(r.line, "good");
    hooks.refresh();
  } catch (err) {
    hooks.toast(err instanceof Error ? err.message : String(err), true);
  }
  await lostAndFound();
}

async function tap(id: number): Promise<void> {
  const s = spots.find((x) => x.id === id);
  if (!s || busy) return;
  if (s.again && Date.parse(s.again) > Date.now()) {
    hooks.toast(`You looked there already. Try again ${new Date(s.again).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}.`);
    return;
  }
  busy = true;
  try {
    if (s.kind === "car") await breakIn(s);
    else await search(s);
  } catch (err) {
    hooks.toast(err instanceof Error ? err.message : String(err), true);
  } finally {
    busy = false;
    searching = null;
    void refresh(true);
  }
}

async function search(s: LootSpot): Promise<void> {
  const r = await Api.post<LootSearch>("/api/loot/search", { spot: s.id, key: hooks.key() });
  searching = { id: s.id, until: performance.now() + r.ms, ms: r.ms };
  await new Promise((res) => setTimeout(res, r.ms + 150));
  const o = await Api.post<LootOpened>("/api/loot/open", { spot: s.id, key: hooks.key() });
  hooks.toast(o.line, o.found > 0 || o.things.length ? "good" : false);
  if (o.found > 0) hooks.refresh();
  if (o.container !== null) hooks.openInv(o.container);
  if (o.things.some((t) => /Lost/.test(t))) window.setTimeout(() => void lostAndFound(), 4000);
}

async function breakIn(s: LootSpot): Promise<void> {
  if (!(await hooks.ask("Break into the car?", "It's a crime. Miss a pin and the alarm goes off; someone may see you anyway.", "Break in", true))) return;
  const b = await Api.post<LootBreakin>("/api/loot/breakin", { spot: s.id, key: hooks.key() });
  const g = {
    id: b.id, game: "timing", kind: "lockpick", label: "", difficulty: b.difficulty, pay: 0,
    level: b.difficulty < 0.34 ? "easy" : b.difficulty < 0.67 ? "medium" : "hard", timeMs: b.timeMs, elapsedMs: 0, expiresAt: "",
    parcels: null, shelf: null, pipes: null, sort: null, result: null,
    timing: { rounds: b.rounds, periodMs: b.periodMs, gapMs: b.gapMs, firstMs: b.firstMs },
  } as ErrandGame;
  document.getElementById("game")?.classList.add("errand");
  const answer = await play(g);
  const game = document.getElementById("game");
  if (game) {
    game.hidden = true;
    game.classList.remove("errand");
  }
  const r = await Api.post<LootPicked>("/api/loot/pick", { id: b.id, key: hooks.key(), ...answer });
  hooks.toast(r.line, r.success ? "good" : true);
  hooks.refresh();
  if (r.container !== null) hooks.openInv(r.container);
}

// ---- the layer: the spots, placed from the map's centre and zoom
let lastKey = "";
function draw(): void {
  requestAnimationFrame(draw);
  if (!hooks) return;
  const layer = el("loot-layer");
  const v = hooks.view();
  if (v.zoom < MIN_ZOOM - 0.5 || !spots.length) {
    if (lastKey) layer.innerHTML = "";
    lastKey = "";
    return;
  }
  const canvas = document.getElementById("map");
  const w = canvas?.clientWidth ?? window.innerWidth, h = canvas?.clientHeight ?? window.innerHeight;
  const scale = TILE * 2 ** v.zoom, cx = lonToX(v.lon), cy = latToY(v.lat);
  const now = Date.now(), t = performance.now();
  const parts: string[] = [];
  for (const s of spots) {
    const x = (lonToX(s.lon) - cx) * scale + w / 2, y = (latToY(s.lat) - cy) * scale + h / 2;
    if (x < -30 || y < -30 || x > w + 30 || y > h + 30) continue;
    const cool = !!s.again && Date.parse(s.again) > now;
    const prog = searching?.id === s.id ? Math.min(1, 1 - (searching.until - t) / searching.ms) : -1;
    parts.push(`<button type="button" class="lt-spot ${s.kind}${cool ? " cool" : ""}" data-spot="${s.id}" title="${LABEL[s.kind]}"
      style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)${prog >= 0 ? `;--p:${(prog * 100).toFixed(0)}%` : ""}"
      aria-label="${LABEL[s.kind]}">${prog >= 0 ? "<i></i>" : ""}</button>`);
  }
  const key = parts.join("");
  if (key !== lastKey) {
    layer.innerHTML = key;
    lastKey = key;
  }
}
