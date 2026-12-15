// The empire screen (server: migrations 043-048, all under /api/empire/): daily rewards and the daily spin, an
// overview, activities, staff, businesses, the market, vehicles, research/education/licences, headquarters, the bank,
// contracts, goals and territory. Every rule, price and result is the server's: this file only shows what it answers
// and sends what the player picks. The wheel spins to the prize the server already chose.
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { alliancesHtml } from "./empire_alliances.js";
import { craftingHtml, franchiseHtml } from "./empire_crafting.js";
import { propertyHtml, propertyFormBody } from "./empire_property.js";
import { hostRoot, onPick, onOpen, setActive, setBadge, setStats, closeMenu, isOpen } from "./gamemenu.js";

export interface EmpireHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  refresh(): void;
  route(dest: { lon: number; lat: number; label: string }): void;   // plan a trip there on the map
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;
type Tab = "daily" | "overview" | "activities" | "staff" | "businesses" | "market" | "vehicles" | "research" | "hq" | "bank" | "stocks"
  | "contracts" | "goals" | "territory" | "alliances" | "crafting" | "franchise" | "property";
const TABS: [Tab, string][] = [["daily", "Daily"], ["overview", "Empire"], ["activities", "Jobs"], ["staff", "Staff"],
  ["businesses", "Business"], ["market", "Market"], ["vehicles", "Vehicles"], ["research", "Research"], ["hq", "HQ"],
  ["bank", "Bank"], ["stocks", "Stocks"], ["contracts", "Contracts"], ["goals", "Goals"], ["territory", "Turf"], ["alliances", "Diplomacy"], ["crafting", "Craft"], ["franchise", "Franchise"], ["property", "Property"]];

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number): string => {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString();
  return `${n < 0 ? "-" : ""}$${s}`;
};
const num = (n: number, d = 1): string => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString();
const pct = (n: number): string => { const v = n * 100; return `${Math.abs(v) < 10 && v !== Math.round(v) ? +v.toFixed(2) : Math.round(v)}%`; };
const missing = (m: J[] | undefined): string => (m && m.length ? `<small class="em-miss">Needs ${m.map((x) => esc(x.text ?? x.key)).join(", ")}</small>` : "");
const until = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const s = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
};
const effects = (e: Record<string, number> | undefined): string =>
  e && Object.keys(e).length ? Object.entries(e).map(([k, v]) => `${esc(k.replace(/\./g, " "))} ${v > 0 ? "+" : ""}${Math.abs(v) < 1 && !Number.isInteger(v) ? pct(v) : v}`).join(", ") : "";

const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6"/></svg>';

let hooks: EmpireHooks;
let tab: Tab = "daily";
let data: J = null;
let badge: J = null;
let busy = false;
let wheelTurn = 0;
let timer = 0;
// Each tab's last answer, shown at once when the tab is picked again while the server is asked again in the
// background (the screen is drawn again only if the answer draws differently). An action drops the other tabs'
// answers, since it can change money and stock on every tab.
const cache = new Map<Tab, { d: J; at: number }>();
let loadSeq = 0;
let shown = "";   // the HTML the body holds now: an answer that draws the same is not drawn again
// deadlines that reached zero and already asked the server again (so an elapsed one the server still lists does not
// ask every second)
const refreshedFor = new Set<string>();

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}
const body = (): HTMLElement => el("empire").querySelector<HTMLElement>(".em-body")!;

export function initEmpire(h: EmpireHooks): void {
  hooks = h;
  injectGameStyles();
  injectStyles();
  const btn = document.createElement("button");
  btn.id = "btn-empire";
  btn.type = "button";
  btn.className = "ghost icon";
  btn.title = "Empire and daily rewards";
  btn.setAttribute("aria-label", "Empire and daily rewards");
  btn.hidden = true;
  btn.innerHTML = `${ICON}<b id="empire-dot" hidden></b>`;
  btn.addEventListener("click", () => void toggle());
  document.body.appendChild(btn);
  const box = document.createElement("div");
  box.id = "empire";
  box.hidden = true;
  box.setAttribute("role", "region");
  box.setAttribute("aria-label", "Empire");
  box.innerHTML = `<div class="em-body"></div>`;
  hostRoot(box, closeEmpire, () => tab);
  for (const [t] of TABS) onPick(t, () => void show(t));
  onOpen(() => void headStats());
  box.addEventListener("click", (e) => void onClick(e));
  box.addEventListener("submit", (e) => void onSubmit(e));
  const stats = document.getElementById("stats");
  const sync = (): void => {
    const was = btn.hidden;
    btn.hidden = !stats || stats.hidden || !Api.signedIn();
    if (was && !btn.hidden) void peek(true);
    if (btn.hidden) cache.clear();   // signed out: nothing of theirs stays
  };
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  sync();
  window.setInterval(() => {
    if (!btn.hidden && el("empire").hidden && !document.hidden) void peek(false);
  }, 60000);
}

// the overview's daily badge: a dot on the button, and the daily screen opened by itself once a day
async function peek(first: boolean): Promise<void> {
  try {
    const o = await Api.get<J>("/api/empire/overview");
    cache.set("overview", { d: o, at: Date.now() });
    noteBadge("overview", o);
  } catch {
    return;
  }
  if (first && badge?.canClaim) autoOpen(0);
}

function noteBadge(t: Tab, d: J): void {
  if (t === "overview") {
    badge = d.daily;
    stats(d);
  }
  if (t === "daily") badge = { canClaim: d.canClaim, spins: (d.spin.free ? 1 : 0) + d.spin.banked };
  const on = !!(badge && (badge.canClaim || badge.spins > 0));
  el("empire-dot").hidden = !on;
  setBadge("daily", on);
}

// the window's header: money and rank, from the overview
function stats(o: J): void {
  setStats([
    { key: "cash", label: "Cash", value: usd(o.cash), tone: "gold" },
    { key: "bank", label: "Bank", value: usd(o.bank) },
    { key: "worth", label: "Net worth", value: usd(o.netWorth), tone: "good" },
    { key: "rank", label: "Rank", value: o.rank?.name ?? "" },
  ]);
}
let statsFor = 0;
async function headStats(): Promise<void> {
  const c = cache.get("overview");
  if (c && Date.now() - c.at < 3000) {
    stats(c.d);
    return;
  }
  const n = ++statsFor;
  try {
    const o = await Api.get<J>("/api/empire/overview");
    cache.set("overview", { d: o, at: Date.now() });
    if (n === statsFor) noteBadge("overview", o);
  } catch {
    // the header keeps what it had
  }
}

// open the daily screen once a day by itself, but never over another dialog (signing in, picking a start city ...)
// or the game menu showing something else: wait for those to close first
function autoOpen(tries: number): void {
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem("ow.daily.shown") === today || !el("empire").hidden || el("btn-empire").hidden) return;
  if (document.querySelector("dialog[open]") || document.querySelector("#game:not([hidden])") || isOpen()) {
    if (tries < 300) window.setTimeout(() => autoOpen(tries + 1), 2000);
    return;
  }
  localStorage.setItem("ow.daily.shown", today);
  void show("daily");
}

async function toggle(): Promise<void> {
  if (!el("empire").hidden) closeMenu();
  else await show(tab);
}

function closeEmpire(): void {
  if (wheel) wheel.fast = true;   // a spin under way lands at once
  el("empire").hidden = true;
  window.clearInterval(timer);
  timer = 0;
}

// show a tab: what we have for it at once, then the server's answer
async function show(t: Tab): Promise<void> {
  if (wheel) wheel.fast = true;
  const box = el("empire");
  const fresh = t !== tab || box.hidden;
  tab = t;
  const c = cache.get(t);
  if (fresh) {
    data = c?.d ?? null;
    shown = "";
    if (data) draw();
    else body().innerHTML = `<div class="em-loading"><i></i>Loading…</div>`;
    body().scrollTop = 0;
  }
  if (box.hidden) box.hidden = false;
  else setActive(t);
  if (!timer) timer = window.setInterval(tick, 1000);
  await load(!!data);
}

// countdowns: only their text changes; the server is asked again (once) when one runs out
function tick(): void {
  const box = el("empire");
  if (box.hidden) return;
  let due = false;
  box.querySelectorAll<HTMLElement>("[data-until]").forEach((n) => {
    const iso = n.dataset.until!;
    const t = until(iso);
    if (n.textContent !== t) n.textContent = t;
    if (t === "0s" && !refreshedFor.has(iso)) {
      refreshedFor.add(iso);
      due = true;
    }
  });
  if (due && !busy && !wheel) void load(true);
}

async function load(quiet = false): Promise<void> {
  const t = tab;
  const n = ++loadSeq;
  let d: J;
  try {
    d = await Api.get<J>(`/api/empire/${t}`);
    // the turf screen also shows the organisation's gang wars (061)
    if (t === "territory") d.gangWars = await Api.get<J>("/api/empire/wars").catch(() => null);
  } catch (e) {
    if (n === loadSeq && t === tab && !data) {
      body().innerHTML = `<p class="em-err">${esc((e as Error).message)}</p>`;
      shown = "";
    }
    return;
  }
  cache.set(t, { d, at: Date.now() });
  noteBadge(t, d);
  if (n !== loadSeq || t !== tab) return;   // a later answer, or another tab by now
  data = d;
  draw(quiet);
}

async function act(path: string, body: J = {}, reload = true): Promise<J | null> {
  if (busy) return null;
  busy = true;
  el("empire").classList.add("em-working");
  try {
    const r = await Api.post<J>(`/api/empire/${path}`, { ...body, key: hooks.key() });
    if (r?.line) hooks.toast(r.line, "good");
    hooks.refresh();
    for (const k of [...cache.keys()]) if (k !== tab) cache.delete(k);
    if (reload) await load();
    void headStats();
    return r;
  } catch (e) {
    hooks.toast((e as Error).message, "bad");
    return null;
  } finally {
    busy = false;
    el("empire").classList.remove("em-working");
  }
}

function html(t: Tab, d: J): string {
  switch (t) {
    case "daily": return dailyHtml(d);
    case "overview": return overviewHtml(d);
    case "activities": return activitiesHtml(d);
    case "staff": return staffHtml(d);
    case "businesses": return businessesHtml(d);
    case "market": return marketHtml(d);
    case "vehicles": return vehiclesHtml(d);
    case "research": return researchHtml(d);
    case "hq": return hqHtml(d);
    case "bank": return bankHtml(d);
    case "stocks": return stocksHtml(d);
    case "contracts": return contractsHtml(d);
    case "goals": return goalsHtml(d);
    case "territory": return territoryHtml(d);
    case "property": return propertyHtml(d);
    case "crafting": return craftingHtml(d);
    case "franchise": return franchiseHtml(d);
    case "alliances": return alliancesHtml(d);
  }
  return "";
}

// draw the tab into the body; never while the wheel turns (it would be replaced mid-turn), and not at all when the
// answer draws the same as what is there
function draw(quiet = false): void {
  if (wheel || !data) return;
  let h: string;
  try {
    h = html(tab, data);
  } catch (e) {
    h = `<p class="em-err">${esc((e as Error).message)}</p>`;
  }
  if (h === shown) return;
  const b = body();
  const scroll = b.scrollTop;
  // keep what is being typed in a form across a redraw
  const typing = document.activeElement instanceof HTMLInputElement && b.contains(document.activeElement) ? document.activeElement : null;
  if (quiet && typing?.closest("form")) return;
  b.innerHTML = h;
  shown = h;
  b.scrollTop = scroll;
  if (tab === "daily") {
    setWheel(el("em-wheel"), wheelTurn);
    const today = b.querySelector<HTMLElement>(".em-ladder li.today");
    const lad = today?.parentElement;
    if (today && lad && lad.scrollWidth > lad.clientWidth) lad.scrollLeft = today.offsetLeft - lad.offsetLeft - 8;
  }
}

// ---------- daily ----------
// the server writes goods as 15.0: whole amounts read better without the .0
const tidy = (t: unknown): string => String(t ?? "").replace(/\b(\d+)\.0\b/g, "$1");
// the wheel turned to an angle; its icons and labels turn back the other way, so they always read upright
function setWheel(svgEl: HTMLElement | null, a: number): void {
  if (!svgEl?.isConnected) return;
  svgEl.style.transform = `rotate(${a.toFixed(2)}deg)`;
  const back = ` rotate(${(-a).toFixed(2)})`;
  svgEl.querySelectorAll<SVGGElement>(".em-up").forEach((g) => g.setAttribute("transform", `translate(${g.dataset.at})${back}`));
}
const PRIZE_ICON: Record<string, string> = {
  cash: "M3 7h18v10H3zM12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M6 10v4M18 10v4",
  energy: "M13 2L4 14h7l-1 8 9-12h-7z",
  xp: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z",
  goods: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  research: "M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7.5 14h9",
  spins: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  collectible: "M6 3h12l3 6-9 12L3 9zM3 9h18M9 3l3 6 3-6",
  jackpot: "M3 19h18M4 16L3 7l5 4 4-7 4 7 5-4-1 9z",
};
const prizeIcon = (kind: string, cls = ""): string =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PRIZE_ICON[kind] ?? PRIZE_ICON.goods}"/></svg>`;
// a few characters on the wheel itself; the legend beside it has the full name and the odds
const short = (p: J): string => {
  switch (p.kind) {
    case "cash": case "jackpot": return usd(p.value);
    case "energy": return `+${p.value}`;
    case "xp": return `${p.value} XP`;
    case "goods": return "Crate";
    case "research": return "Boost";
    case "spins": return "Again";
    case "collectible": return "Rare";
  }
  return String(p.label).split(" ")[0] ?? "";
};

function wheelSvg(prizes: J[]): string {
  const n = prizes.length;
  const R = 100;
  const seg = (2 * Math.PI) / n;
  let s = "";
  prizes.forEach((p, i) => {
    const a0 = i * seg - Math.PI / 2;
    const a1 = a0 + seg;
    const x0 = R + R * Math.cos(a0), y0 = R + R * Math.sin(a0), x1 = R + R * Math.cos(a1), y1 = R + R * Math.sin(a1);
    const mid = a0 + seg / 2;
    const at = (r: number): string => `${(R + r * Math.cos(mid)).toFixed(2)} ${(R + r * Math.sin(mid)).toFixed(2)}`;
    s += `<g class="em-seg" data-i="${i}" data-code="${esc(p.code)}"><path d="M${R},${R} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${seg > Math.PI ? 1 : 0},1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${esc(p.color)}"/>
      <g class="em-up" data-at="${at(R * 0.74)}" transform="translate(${at(R * 0.74)})"><g class="em-seg-ico" transform="translate(-${p.kind === "jackpot" ? 11 : 8} -${p.kind === "jackpot" ? 11 : 8}) scale(${p.kind === "jackpot" ? 0.9167 : 0.6667})"><path d="${PRIZE_ICON[p.kind] ?? PRIZE_ICON.goods}"/></g></g>
      ${p.kind === "jackpot" ? "" : `<g class="em-up" data-at="${at(R * 0.5)}" transform="translate(${at(R * 0.5)})"><text text-anchor="middle" dominant-baseline="central">${esc(short(p))}</text></g>`}</g>`;
  });
  return `<svg id="em-wheel" viewBox="0 0 200 200" aria-hidden="true"><defs><radialGradient id="em-shine" cx="50%" cy="50%" r="50%">
      <stop offset="55%" stop-color="#fff" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".28"/></radialGradient></defs>
    ${s}<circle cx="100" cy="100" r="100" fill="url(#em-shine)" pointer-events="none"/></svg>`;
}

function dailyHtml(d: J): string {
  const sp = d.spin;
  const left = (sp.free ? 1 : 0) + sp.banked;
  const canBuy = !left && sp.bought < sp.buyMax;
  const gave = (r: J): string => [r.cash ? usd(r.cash) : "", r.xp ? `${r.xp} XP` : "", r.energy ? `${r.energy} energy` : "",
    r.spins ? `${r.spins} spin${r.spins > 1 ? "s" : ""}` : "", ...(r.goods || []).map((g: J) => `${g.qty} ${esc(g.name)}`), r.collectible ? "a collectible" : ""]
    .filter(Boolean).map((x) => `<span>${x}</span>`).join("");
  return `
    <section class="em-streak">
      <div class="em-flame" aria-hidden="true"><b>${d.streak}</b><small>day${d.streak === 1 ? "" : "s"}</small></div>
      <div class="em-streak-text"><b>${d.streak ? `${d.streak}-day streak` : "Start a streak"}</b>
        <small>Best ${d.best} · ${d.claims} claimed${d.bonus > 0 ? ` · streak bonus +${pct(d.bonus)}` : ""} · miss up to ${d.graceDays} day${d.graceDays === 1 ? "" : "s"} and keep it</small></div>
      ${d.canClaim ? `<button type="button" class="gold em-big" data-act="daily/claim">Claim day ${d.day}</button>` : `<span class="em-next">Next reward in <b data-until="${esc(d.resetAt)}">${until(d.resetAt)}</b></span>`}
    </section>
    <ol class="em-ladder">${d.ladder.map((r: J) => `
      <li class="${r.done ? "done" : ""} ${r.today ? "today" : ""}">
        <small>Day ${r.day}</small><b>${esc(r.label)}</b>
        <div class="em-gave">${gave(r)}</div>
        ${r.done ? '<i aria-label="claimed">✓</i>' : ""}
      </li>`).join("")}</ol>
    <section class="em-card em-spin">
      <div class="em-wheel-wrap">
        <div class="em-rim" aria-hidden="true"></div>
        ${wheelSvg(sp.prizes)}
        <div class="em-hub" aria-hidden="true"></div>
        <i class="em-pointer" aria-hidden="true"></i>
      </div>
      <div class="em-spin-side">
        <h3>Daily spin</h3>
        <p class="em-spin-state">${sp.free ? "Your free spin is ready." : sp.banked ? `${sp.banked} bonus spin${sp.banked > 1 ? "s" : ""} banked.` : `Free spin again in <b data-until="${esc(d.resetAt)}">${until(d.resetAt)}</b>.`}</p>
        <button type="button" class="gold em-big" id="em-spin-btn" data-spin ${left || canBuy ? "" : "disabled"}>${left ? "Spin the wheel" : canBuy ? `Buy a spin · ${usd(sp.cost)}` : "No spins left today"}</button>
        ${!left ? `<small class="muted">${sp.bought}/${sp.buyMax} bought today</small>` : ""}
        <div id="em-prize" class="em-prize" aria-live="polite">${sp.last ? `<small>Last spin</small><b>${esc(sp.last.label)}</b><span>${esc(tidy((sp.last.gave || []).join(", ")))}</span>` : ""}</div>
        <ul class="em-odds" aria-label="Prizes and odds">${sp.prizes.map((p: J) => `<li data-code="${esc(p.code)}"><i style="background:${esc(p.color)}">${prizeIcon(p.kind)}</i><span>${esc(p.label)}${p.kind === "cash" || p.kind === "jackpot" ? ` <small>${usd(p.value)}</small>` : ""}</span><em>${(p.chance * 100).toFixed(1)}%</em></li>`).join("")}</ul>
      </div>
    </section>`;
}

// The wheel: it starts turning the moment the button is pressed (speeding up while the server picks the prize), then
// slows down over about three seconds onto the segment the server chose. Drawn frame by frame with a capped speed: a
// CSS transition that starts at full tilt moves a whole segment or more each frame, which the eye sees as a wheel
// standing still or jumping (the old wheel's "it does not spin"). Nothing redraws the panel while it turns.
const VMAX = 900;      // degrees a second at full speed (15 a frame at 60 Hz: well under a segment)
const WIND_MS = 650;   // to full speed
interface Wheel { fast: boolean; angle: number; target: number | null; landing: { from: number; dist: number; ms: number; t0: number } | null }
let wheel: Wheel | null = null;

function turn(w: Wheel, reduce: boolean): Promise<void> {
  return new Promise((done) => {
    const svgEl = el("em-wheel");
    const ptr = el("empire").querySelector<HTMLElement>(".em-pointer");
    const seg = 360 / Math.max(1, data?.spin?.prizes?.length ?? 1);
    let t0 = 0, last = 0, lastSeg = 0;
    const put = (a: number): void => {
      w.angle = a;
      setWheel(svgEl, a);
      const s = Math.floor(a / seg);
      if (s !== lastSeg && ptr && !reduce) ptr.animate?.([{ transform: "translateX(-50%) rotate(-22deg)" }, { transform: "translateX(-50%) rotate(0)" }], { duration: 140, easing: "ease-out" });
      lastSeg = s;
    };
    const frame = (now: number): void => {
      if (!t0) t0 = last = now;
      const dt = Math.min(64, now - last) / 1000;
      last = now;
      if (w.target !== null && (w.fast || reduce)) {
        put(w.angle + (((w.target - w.angle) % 360) + 360) % 360);
        return done();
      }
      if (!w.landing) {
        const v = VMAX * Math.min(1, ((now - t0) / WIND_MS) ** 2);
        if (!reduce) put(w.angle + v * dt);
        if (w.target !== null && now - t0 >= WIND_MS) {
          // the rest: at least two more turns, slowing from full speed to nothing (cubic ease-out starts at 3·dist/ms)
          const rem = (((w.target - w.angle) % 360) + 360) % 360;
          const dist = rem + 720;
          w.landing = { from: w.angle, dist, ms: (3 * dist / VMAX) * 1000, t0: now };
        }
      } else {
        const u = Math.min(1, (now - w.landing.t0) / w.landing.ms);
        put(w.landing.from + w.landing.dist * (1 - (1 - u) ** 3));
        if (u >= 1) return done();
      }
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
}

async function spin(): Promise<void> {
  if (wheel || busy || !data?.spin) return;
  const sp = data.spin;
  const left = (sp.free ? 1 : 0) + sp.banked;
  const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
  busy = true;
  const w: Wheel = { fast: false, angle: wheelTurn, target: null, landing: null };
  wheel = w;
  const b = el<HTMLButtonElement>("em-spin-btn");
  if (b) {
    b.disabled = true;
    b.textContent = "Spinning…";
  }
  const pz = el("em-prize");
  if (pz) {
    pz.className = "em-prize";
    pz.innerHTML = "<small>Good luck…</small>";
  }
  el("empire").querySelector(".em-wheel-wrap")?.classList.add("turning");
  const going = turn(w, reduce);
  let r: J;
  try {
    r = await Api.post<J>("/api/empire/daily/spin", { buy: !left, key: hooks.key() });
  } catch (e) {
    hooks.toast((e as Error).message, "bad");
    w.target = w.angle;   // stop where it is
    w.fast = true;
    await going;
    wheelTurn = w.angle;
    wheel = null;
    busy = false;
    shown = "";
    draw();
    return;
  }
  // the chosen segment under the pointer at the top, somewhere inside it (not always dead centre)
  const n = sp.prizes.length;
  const idx = Math.max(0, sp.prizes.findIndex((p: J) => p.code === r.prize.code));
  const segDeg = 360 / n;
  const jitter = (Math.random() - 0.5) * segDeg * 0.6;
  w.target = (((360 - (idx + 0.5) * segDeg + jitter) % 360) + 360) % 360;
  await going;
  wheelTurn = w.angle;
  wheel = null;
  busy = false;
  cache.set("daily", { d: r, at: Date.now() });
  noteBadge("daily", r);
  for (const k of [...cache.keys()]) if (k !== "daily") cache.delete(k);
  hooks.refresh();
  void headStats();
  if (tab !== "daily" || el("empire").hidden) {
    hooks.toast(tidy(r.line), "good");
    return;
  }
  data = r;
  shown = "";
  draw();
  // the prize, now that the wheel has stopped
  const big = r.prize.kind === "jackpot";
  hooks.toast(tidy(r.line), "good");
  el("empire").querySelector(`.em-seg[data-i="${idx}"]`)?.classList.add("won");
  el("empire").querySelector(`.em-odds li[data-code="${CSS.escape(r.prize.code)}"]`)?.classList.add("won");
  const out = el("em-prize");
  if (out) {
    out.innerHTML = `<small>${big ? "JACKPOT!" : "You won"}</small><b>${esc(r.prize.label)}</b><span>${esc(tidy((r.prize.gave || []).join(", ")))}</span>`;
    out.classList.add(big ? "jackpot" : "win");
  }
}

// ---------- overview ----------
function overviewHtml(d: J): string {
  const per = Object.entries(d.perHour || {}) as [string, number][];
  return `
    <section class="em-card em-rank"><small>Rank</small><b>${esc(d.rank.name)}</b>
      <span>Net worth ${usd(d.netWorth)}</span>
      ${d.next ? `<div class="em-bar"><i style="width:${Math.min(100, (100 * d.netWorth) / Math.max(1, d.next.networth))}%"></i></div>
        <small>Next: ${esc(d.next.name)} at ${usd(d.next.networth)}</small>${missing(d.next.missing)}` : "<small>Top rank reached.</small>"}
    </section>
    <div class="em-grid">
      <div><small>Cash</small><b>${usd(d.cash)}</b></div><div><small>Bank</small><b>${usd(d.bank)}</b></div>
      <div><small>Dirty</small><b>${usd(d.dirty + d.stash)}</b></div><div><small>Loans</small><b>${usd(d.loans)}</b></div>
      <div><small>Energy</small><b>${num(d.energy, 0)}</b></div><div><small>Offline cap</small><b>${num(d.offlineHours)} h</b></div>
      <div><small>Staff</small><b>${d.counts.staff}</b></div><div><small>Businesses</small><b>${d.counts.businesses}</b></div>
      <div><small>Vehicles</small><b>${d.counts.vehicles}</b></div><div><small>Turf held</small><b>${d.counts.areas}</b></div>
    </div>
    ${d.busy.run || d.busy.research || d.busy.course ? `<h4>Under way</h4><ul class="em-list">
      ${d.busy.run ? `<li>${esc(d.busy.run.name)} <span data-until="${esc(d.busy.run.endsAt)}">${until(d.busy.run.endsAt)}</span></li>` : ""}
      ${d.busy.research ? `<li>Research: ${esc(d.busy.research.name)} <span>${num(d.busy.research.progress)} / ${d.busy.research.hours} h</span></li>` : ""}
      ${d.busy.course ? `<li>Course: ${esc(d.busy.course.name)} <span data-until="${esc(d.busy.course.endsAt)}">${until(d.busy.course.endsAt)}</span></li>` : ""}</ul>` : ""}
    ${d.events.length ? `<h4>Events here</h4><ul class="em-list">${d.events.map((e: J) => `<li><b>${esc(e.name)}</b> ${esc(e.text)} <span data-until="${esc(e.endsAt)}">${until(e.endsAt)}</span></li>`).join("")}</ul>` : ""}
    ${per.length ? `<h4>Last 24 h, per hour</h4><ul class="em-list">${per.sort((a, b) => b[1] - a[1]).map(([k, v]) => `<li>${esc(k.replace(/_/g, " "))}<span class="${v < 0 ? "neg" : "pos"}">${usd(v)}/h</span></li>`).join("")}</ul>` : ""}
    <h4>News ${d.unread ? `<button type="button" class="ghost small" data-act="notes/read">Mark read</button>` : ""}</h4>
    <ul class="em-list em-notes">${d.notes.map((n: J) => `<li class="${n.read ? "" : "unread"}">${esc(n.text)}</li>`).join("") || "<li class='muted'>Nothing yet.</li>"}</ul>`;
}

// ---------- activities ----------
// Every job is done at a kind of place (server 055): the list shows them all, with where; Start only works there,
// and "Go there" plans the walk to the nearest such place.
function whereHtml(a: J): string {
  if (!a.places?.length) return "";
  const kinds = a.places.map((p: J) => p.label).join(" or ");
  if (a.nearOk) return `<small class="em-here">${placeIcon()} You're at a ${esc(kinds.toLowerCase())}</small>`;
  const n = a.nearest;
  return `<small class="em-miss">${placeIcon()} Done at a ${esc(kinds.toLowerCase())}${n ? ` · nearest: ${esc(n.name)}, ${dist(n.metres)}` : ""}</small>`;
}
function activitiesHtml(d: J): string {
  const last = d.last ? `<section class="em-card"><b>${esc(d.last.name)}</b>: ${d.last.wins ? `${d.last.wins} done` : "it went wrong"}${d.last.amount ? `, ${usd(d.last.amount)}` : ""}${d.last.found ? `, found ${esc(d.last.found)}` : ""}${d.last.jailed ? " — arrested!" : ""}</section>` : "";
  return `
    ${d.run ? `<section class="em-card em-busy"><b>${esc(d.run.name)}</b> back in <span data-until="${esc(d.run.endsAt)}">${until(d.run.endsAt)}</span></section>` : last}
    <p class="muted">Energy ${num(d.energy, 0)} · storage ${num(d.storage.used)}/${num(d.storage.max)} · stash ${usd(d.stash)}/${usd(d.stashMax)}</p>
    <ul class="em-rows">${d.activities.map((a: J) => `
      <li><div><b>${esc(a.name)}</b> <small class="em-tag">${esc(a.category)}</small>
        <small>${esc(a.description)}</small>
        <small>${a.rewardMax ? `${usd(a.rewardMin)}–${usd(a.rewardMax)} · ` : ""}${a.seconds}s · ${a.energy}⚡ · ${pct(a.success)} success · mastery ${a.mastery.level}/${a.mastery.max}${a.automation ? " · automated" : ""}</small>
        ${missing(a.missing)}${whereHtml(a)}</div>
        ${a.nearOk || !a.places?.length
          ? `<button type="button" data-act="activities/start" data-code="${esc(a.code)}" ${a.missing.length || d.run ? "disabled" : ""}>Start</button>`
          : goButton(a.nearest, a.places[0]?.kind)}
      </li>`).join("")}</ul>`;
}

// ---------- going places ----------
function phoneIcon(): string {
  return '<svg class="em-pin" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/></svg>';
}
function placeIcon(): string {
  return '<svg class="em-pin" viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/></svg>';
}
function dist(m: number): string {
  return m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`;
}
// a button that plans the trip: to a known place, or (none known yet) to the nearest of a kind, asked for on the click
function goButton(n: J, kind?: string, label = "Go there"): string {
  if (n) return `<button type="button" class="gold" data-go-lon="${n.lon}" data-go-lat="${n.lat}" data-go-name="${esc(n.name)}">${label}</button>`;
  return kind ? `<button type="button" class="gold" data-go-kind="${esc(kind)}">${label}</button>` : "";
}
// the screen a place's menu shows when the player is not there: where the nearest one is, and the way there
function awayHtml(title: string, line: string, options: Array<{ n: J; kind: string; label: string }>): string {
  return `<section class="em-away">
      <div class="em-away-icon">${placeIcon()}</div>
      <h3>${esc(title)}</h3><p>${esc(line)}</p>
      <ul>${options.map((o) => `<li><div><b>${o.n ? esc(o.n.name) : `The nearest ${esc(o.label.toLowerCase())}`}</b>
        <small>${esc(o.label)}${o.n ? ` · ${dist(o.n.metres)} away · ${o.n.open ? "open now" : `closed (opens ${o.n.opens}:00)`}` : ""}</small></div>
        ${goButton(o.n, o.kind)}</li>`).join("")}</ul></section>`;
}
function atHtml(p: J, what: string): string {
  return `<p class="em-at">${placeIcon()} At <b>${esc(p.name)}</b> · ${esc(what)}${p.open ? "" : ` · <span class="bad">closed until ${p.opens}:00</span>`}</p>`;
}

// ---------- staff ----------
function staffHtml(d: J): string {
  return `
    <p class="muted">${d.staff.length}/${d.max} staff · payroll ${usd(d.payroll)}/h</p>
    <ul class="em-rows">${d.staff.map((s: J) => `
      <li><div><b>${esc(s.name)}</b> <small class="em-tag">${esc(s.roleLabel)}</small>
        <small>Level ${s.level} · skill ${num(s.skill, 0)} · morale ${num(s.morale, 0)} · ${usd(s.salary)}/h · ${esc(s.assignment || "idle")}${s.traits?.length ? ` · ${esc(s.traits.join(", "))}` : ""}</small></div>
        <button type="button" class="ghost" data-act="staff/fire" data-staff="${s.id}" data-confirm="Let ${esc(s.name)} go?">Fire</button></li>`).join("") || "<li class='muted'>Nobody works for you yet.</li>"}</ul>
    <h4>Looking for work <button type="button" class="ghost small" data-act="staff/refresh">New faces (${usd(d.refreshCost)})</button></h4>
    <ul class="em-rows">${d.candidates.map((c: J) => `
      <li><div><b>${esc(c.name)}</b> <small class="em-tag">${esc(c.roleLabel)}</small>
        <small>Skill ${num(c.skill, 0)} · ${usd(c.salary)}/h · signing ${usd(c.signing)}${c.traits?.length ? ` · ${esc(c.traits.join(", "))}` : ""}</small></div>
        <button type="button" data-act="staff/hire" data-candidate="${c.id}">Hire</button></li>`).join("") || "<li class='muted'>No one right now.</li>"}</ul>`;
}

// ---------- businesses ----------
function businessesHtml(d: J): string {
  return `
    <p class="muted">${d.businesses.length}/${d.slots} businesses</p>
    <ul class="em-rows">${d.businesses.map((b: J) => `
      <li><div><b>${esc(b.name)}</b> <small class="em-tag">${esc(b.typeName)}</small>
        <small>${esc(b.address || "")} · staff ${b.staff}/${b.staffMax} (needs ${b.staffNeeded}) · reputation ${num(b.reputation, 0)} · revenue ${usd(b.revenueTotal || 0)}</small>
        <small>Stock: ${Object.entries(b.stock || {}).map(([g, q]) => `${esc(g)} ${num(q as number)}`).join(", ") || "empty"}</small></div>
        <div class="em-btns"><button type="button" class="ghost" data-act="business/toggle" data-id="${b.id}" data-open="${!b.open}">${b.open ? "Close" : "Open"}</button>
        <button type="button" class="ghost" data-act="business/toggle" data-id="${b.id}" data-auto-sell="${!b.autoSell}">${b.autoSell ? "Stop auto-sell" : "Auto-sell"}</button></div></li>`).join("") || "<li class='muted'>No businesses yet.</li>"}</ul>
    <h4>Open a business</h4>
    ${d.free.length ? `<form class="em-form" data-form="business/open">
      <select name="property">${d.free.map((p: J) => `<option value="${p.id}">${esc(p.address || p.name || `#${p.id}`)} (${esc(p.category)})</option>`).join("")}</select>
      <select name="type">${d.types.map((t: J) => `<option value="${esc(t.code)}" ${t.missing.length ? "disabled" : ""}>${esc(t.name)} — ${usd(t.setupCost)}</option>`).join("")}</select>
      <input name="name" placeholder="Name (optional)" maxlength="32"><button type="submit">Open</button></form>`
      : "<p class='muted'>Buy or own a building without a business to open one.</p>"}
    <ul class="em-rows">${d.types.map((t: J) => `<li><div><b>${esc(t.name)}</b> <small class="em-tag">${esc(t.sector)}</small><small>${esc(t.description)} In: ${esc(t.categories.join(", "))}.</small>${missing(t.missing)}</div><span>${usd(t.setupCost)}</span></li>`).join("")}</ul>`;
}

// ---------- market ----------
// Goods are bought and sold over a counter (server 055): a store (or a diner) for the city's goods, a pawn shop for
// the illegal ones. Away from one, the market shows where to go instead.
function marketHtml(d: J): string {
  const pl = d.place ?? {};
  const online = !pl.shop && !pl.fence && d.online;
  if (!pl.shop && !pl.fence && !online) {
    return awayHtml("You're not at a store", "Walk to a store to buy and sell goods. Illegal goods go through a pawn shop.", [
      { n: pl.nearest, kind: "shop", label: "General store" }, { n: pl.nearestFence, kind: "pawn", label: "Pawn shop" }]);
  }
  const goods = d.goods.filter((g: J) => ((pl.shop || online) && g.legal) || (pl.fence && !g.legal));
  return `
    ${online ? `<p class="em-at em-online">${phoneIcon()} Trading online on your <b>${esc(d.phone ?? "phone")}</b> · legal goods only: contraband goes through a pawn shop</p>`
      : atHtml(pl.shop ?? pl.fence, pl.shop ? "the city's goods" : "no questions asked")}
    ${storeCard(pl.shop ? d.counter : d.fenceCounter)}
    <p class="muted">${esc(d.regionName || "")} · fee ${pct(d.fee)}</p>
    <ul class="em-rows">${goods.map((g: J) => `
      <li><div><b>${esc(g.name)}</b> ${g.legal ? "" : '<small class="em-tag bad">illegal</small>'}
        <small>Buy ${usd(g.ask)} · sell ${usd(g.bid)} · you have ${num(g.mine)}</small></div>
        <form class="em-form em-inline" data-form="market/buy" data-good="${esc(g.code)}">
          <input name="qty" type="number" min="1" step="1" value="10" aria-label="Quantity">
          <button type="submit">Buy</button><button type="submit" name="sell" value="1" class="ghost" ${g.mine > 0 ? "" : "disabled"}>Sell</button></form></li>`).join("") || "<li class='muted'>Nothing for sale here.</li>"}</ul>
    ${storesNearby(d.stores, (pl.shop ?? pl.fence)?.id)}`;
}

// A store's character (server 065): its tier, its price level, what its counter pays for goods, today's deal.
export function storeTag(st: J): string {
  if (!st) return "";
  const lvl = Math.round((Number(st.priceLevel) - 1) * 100);
  return `<small class="em-tag store-${esc(st.tier)}">${esc(st.tierLabel)}</small>
    <small class="em-tag ${lvl < 0 ? "good" : lvl > 0 ? "bad" : ""}" title="Prices against the usual">${lvl === 0 ? "usual prices" : `prices ${lvl > 0 ? "+" : ""}${lvl}%`}</small>`;
}
function storeCard(st: J): string {
  if (!st) return "";
  return `<section class="em-card em-store"><div><b>${esc(st.name ?? "This store")}</b> ${storeTag(st)}<small>${esc(st.blurb)}
      Buys goods at ${Math.round(Number(st.buyback) * 100)}% of the city's price.</small></div>
    ${st.deal ? `<p class="em-deal">Today's deal: <b>${esc(st.deal.label)}</b> ${Math.round(st.deal.off * 100)}% off</p>` : ""}</section>`;
}
function storesNearby(list: J[] | undefined, here?: number): string {
  const others = (list ?? []).filter((s) => s.id !== here);
  if (!others.length) return "";
  return `<h4>Stores nearby</h4><ul class="em-rows em-stores">${others.map((s: J) => `
      <li><div><b>${esc(s.name)}</b> ${storeTag(s.store)}<small>${esc(s.kind === "pawn" ? "Pawn shop" : s.kind === "food" ? "Grocer" : "Store")} · ${dist(s.metres)}
        · buys goods at ${Math.round(Number(s.store?.buyback ?? 1) * 100)}%${s.store?.deal ? ` · deal: ${esc(s.store.deal.label)} −${Math.round(s.store.deal.off * 100)}%` : ""}${s.open ? "" : " · closed"}</small></div>
      ${goButton(s)}</li>`).join("")}</ul>`;
}

// ---------- vehicles ----------
function vehiclesHtml(d: J): string {
  return `
    <p class="muted">${d.owned.length}/${d.slots} vehicles</p>
    <ul class="em-rows">${d.owned.map((v: J) => `<li><div><b>${esc(v.name)}</b><small>${esc(v.class)} · ${num(v.speed, 0)} km/h · cargo ${num(v.cargo, 0)} · condition ${num(v.condition, 0)}%${v.onRoute ? " · on a route" : ""}</small></div>
      ${v.condition < 90 ? `<button type="button" class="ghost" data-act="vehicles/repair" data-id="${v.id}">Repair ${usd(v.repairCost)}</button>` : ""}</li>`).join("") || "<li class='muted'>You have no vehicles.</li>"}</ul>
    ${["bikes", "cars"].map((kind) => {
      const here = d.place?.[kind]?.at, near = d.place?.[kind]?.nearest;
      const models = d.models.filter((m: J) => (m.soldAt ?? "cars") === kind);
      if (!models.length) return "";
      return `<h4>${kind === "bikes" ? "Bike shop" : "Car dealer"}</h4>
        ${here ? atHtml(here, "buy here") : `<p class="em-miss">${placeIcon()} Bought at a ${kind === "bikes" ? "bike shop" : "car dealer"}${near ? ` · nearest: ${esc(near.name)}, ${dist(near.metres)}` : ""} ${goButton(near, kind)}</p>`}
        <ul class="em-rows">${models.map((m: J) => `<li><div><b>${esc(m.name)}</b><small>${esc(m.description)} ${num(m.speed, 0)} km/h, cargo ${m.cargo}.</small>${missing(m.missing)}</div>
        ${here ? `<button type="button" data-act="vehicles/buy" data-model="${esc(m.code)}" ${m.missing.length || !here.open ? "disabled" : ""}>${usd(m.price)}</button>`
          : `<span class="em-price">${usd(m.price)}</span>`}</li>`).join("")}</ul>`;
    }).join("")}`;
}

// ---------- research ----------
function researchHtml(d: J): string {
  const branches = [...new Set(d.nodes.map((n: J) => n.branch))] as string[];
  return `
    ${d.active ? `<section class="em-card em-busy"><b>Researching ${esc(d.active.name)}</b> ${num(d.active.progress)} / ${d.active.hours} h
      <button type="button" class="ghost small" data-act="research/cancel" data-confirm="Cancel this research? You get half back.">Cancel</button></section>` : ""}
    ${d.course ? `<section class="em-card em-busy"><b>Course: ${esc(d.course.name)}</b> ends in <span data-until="${esc(d.course.endsAt)}">${until(d.course.endsAt)}</span></section>` : ""}
    <p class="muted">Research speed ×${num(d.speed, 2)}</p>
    ${branches.map((br) => `<h4>${esc(br)}</h4><ul class="em-rows">${d.nodes.filter((n: J) => n.branch === br).map((n: J) => `
      <li class="${n.done ? "done" : ""}"><div><b>${esc(n.name)}</b><small>${esc(n.description)}${effects(n.effects) ? ` (${effects(n.effects)})` : ""}</small>${n.done ? "" : missing(n.missing)}</div>
      ${n.done ? "<span>✓</span>" : `<button type="button" data-act="research/start" data-code="${esc(n.code)}" ${n.missing.length || d.active ? "disabled" : ""}>${usd(n.cost)} · ${n.hours} h</button>`}</li>`).join("")}</ul>`).join("")}
    <h4>Courses</h4><ul class="em-rows">${d.courses.map((c: J) => `
      <li><div><b>${esc(c.name)}</b><small>${esc(c.description)}</small>${missing(c.missing)}</div>
      <button type="button" data-act="research/course" data-code="${esc(c.code)}" ${c.missing.length || d.course ? "disabled" : ""}>${usd(c.cost)} · ${c.hours} h</button></li>`).join("")}</ul>
    <h4>Licences</h4><ul class="em-rows">${d.licenses.map((l: J) => `
      <li><div><b>${esc(l.name)}</b><small>${esc(l.description)}${l.owned ? (l.expiresAt ? ` Expires in ${until(l.expiresAt)}.` : " Yours.") : ""}</small>${l.owned ? "" : missing(l.missing)}</div>
      ${l.buyable ? `<button type="button" data-act="research/license" data-code="${esc(l.code)}" ${l.missing.length ? "disabled" : ""}>${l.owned ? "Renew" : "Buy"} ${usd(l.cost)}</button>` : "<small>from a course</small>"}</li>`).join("")}</ul>`;
}

// ---------- HQ ----------
function hqHtml(d: J): string {
  return `
    ${d.property ? `<section class="em-card"><b>Headquarters</b><small>${esc(d.property.address)} (${esc(d.property.category)})</small></section>`
      : `<p class="muted">Pick one of your buildings as headquarters to use these upgrades.</p>`}
    ${d.candidates.length ? `<form class="em-form" data-form="hq/set"><select name="property">${d.candidates.map((p: J) => `<option value="${p.id}">${esc(p.address || `#${p.id}`)} (${esc(p.category)})</option>`).join("")}</select><button type="submit">Make HQ</button></form>` : ""}
    <ul class="em-rows">${d.parts.map((p: J) => `
      <li><div><b>${esc(p.name)}</b> <small class="em-tag">level ${p.level}/${p.max}</small><small>${esc(p.description)}</small>${missing(p.missing)}</div>
      ${p.level < p.max ? `<button type="button" data-act="hq/upgrade" data-part="${esc(p.code)}" ${!d.property || p.missing.length ? "disabled" : ""}>${usd(p.cost)}</button>` : "<span>max</span>"}</li>`).join("")}</ul>`;
}

// ---------- stocks (server 066): prices change once a day; traded at a bank or online on a smartphone with the market app
function spark(h: number[], up: boolean): string {
  if (!h || h.length < 2) return "";
  const lo = Math.min(...h), hi = Math.max(...h), span = hi - lo || 1;
  const pts = h.map((v, i) => `${(i / (h.length - 1) * 120).toFixed(1)},${(34 - (v - lo) / span * 30).toFixed(1)}`).join(" ");
  return `<svg class="em-spark ${up ? "up" : "down"}" viewBox="0 0 120 36" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}"/></svg>`;
}
const signed = (n: number, d = 2): string => `${n > 0 ? "+" : n < 0 ? "−" : ""}${Math.abs(n).toFixed(d)}`;
function stocksHtml(d: J): string {
  const pl = d.place ?? {}, here = pl.at, online = !here && pl.online;
  const pf = d.portfolio ?? {}, gain = pf.value - pf.cost;
  const where = here ? atHtml(here, "trade shares here")
    : online ? `<p class="em-at em-online">${phoneIcon()} Trading online on your <b>${esc(pl.phone ?? "phone")}</b></p>`
    : `<p class="em-miss">${placeIcon()} Shares are traded at a bank, or online on a smartphone with the market app${pl.nearest ? ` · nearest bank: ${esc(pl.nearest.name)}, ${dist(pl.nearest.metres)}` : ""} ${goButton(pl.nearest, "bank")}</p>`;
  const cards = (d.companies as J[]).map((c) => {
    const up = c.change >= 0, held = c.shares > 0, g = c.value - c.cost;
    const h: number[] = c.history ?? [];
    return `<li class="em-stock"><div class="em-stock-top"><div><b>${esc(c.name)}</b> <small class="em-tag">${esc(c.code)}</small><small>${esc(c.sector)} · ${esc(c.blurb)}</small></div>
        <div class="em-quote"><b>$${Number(c.price).toFixed(2)}</b><small class="${up ? "good" : "bad"}">${signed(c.change)} (${signed(c.changePct)}%)</small></div></div>
      ${spark(h, (h[h.length - 1] ?? 0) >= (h[0] ?? 0))}
      <small class="em-stock-meta">30 days $${Number(c.low).toFixed(2)}–$${Number(c.high).toFixed(2)} · ${c.yieldDay > 0 ? `dividend $${Number(c.dividendShare).toFixed(3)} a share a day` : "no dividend"}</small>
      ${c.news ? `<small class="em-stock-news">${esc(c.news)}</small>` : ""}
      ${held ? `<small class="em-stock-held">You hold <b>${num(c.shares, 0)}</b> · worth ${usd(c.value)} · <span class="${g >= 0 ? "good" : "bad"}">${g >= 0 ? "+" : "−"}${usd(Math.abs(g))}</span></small>` : ""}
      ${d.canTrade ? `<form class="em-form em-inline" data-form="stocks/buy"><input type="hidden" name="code" value="${esc(c.code)}">
        <input name="shares" type="number" min="1" step="1" value="10" aria-label="Shares">
        <button type="submit">Buy</button><button type="submit" name="sell" value="1" class="ghost" ${held ? "" : "disabled"}>Sell</button></form>` : ""}</li>`;
  }).join("");
  return `${where}
    <section class="em-card em-portfolio"><div><small>Portfolio</small><b>${usd(pf.value)}</b></div>
      <div><small>Gain</small><b class="${gain >= 0 ? "good" : "bad"}">${gain >= 0 ? "+" : "−"}${usd(Math.abs(gain))}</b></div>
      <div><small>Dividends a day</small><b>${usd(pf.dividendsDay)}</b></div>
      <div><small>Dividends paid</small><b>${usd(pf.dividendsPaid)}</b></div>
      <div><small>Prices change in</small><b data-until="${esc(d.nextAt)}">${until(d.nextAt)}</b></div></section>
    <p class="muted">Prices change once a day. Each trade costs a ${pct(d.fee)} broker's fee (at least ${usd(d.minFee)}). Dividends are paid into your bank every day you hold the shares.</p>
    <ul class="em-rows em-stocks">${cards}</ul>
    ${d.news?.length ? `<h4>Market news</h4><ul class="em-news">${(d.news as J[]).map((n) => `<li><small>${esc(n.day)}</small> ${esc(n.line)} <b class="${n.pct >= 0 ? "good" : "bad"}">${signed(n.pct, 1)}%</b></li>`).join("")}</ul>` : ""}
    ${d.trades?.length ? `<h4>Your trades</h4><ul class="em-news">${(d.trades as J[]).map((t) => `<li><small>${new Date(t.at).toLocaleDateString()}</small> ${t.shares > 0 ? "Bought" : "Sold"} ${num(Math.abs(t.shares), 0)} ${esc(t.code)} at $${Number(t.price).toFixed(2)} · ${usd(Math.abs(t.total))}</li>`).join("")}</ul>` : ""}`;
}

// The credit score (server 063): 300 to 850, a gauge, the five factors and the loan record.
function creditHtml(d: J): string {
  const r = d.creditReport;
  if (!r) return "";
  const score = Number(r.score), k = Math.max(0, Math.min(1, (score - 300) / 550));
  const a = Math.PI * (1 - k), x = 60 + 48 * Math.cos(a), y = 58 - 48 * Math.sin(a);
  const tone = score >= 740 ? "good" : score >= 670 ? "ok" : score >= 580 ? "fair" : "bad";
  const factors = (r.factors as J[]).map((f) => `<li><span>${esc(f.name)} <small>${Math.round(f.weight * 100)}%</small></span>
      <i class="em-cbar"><b style="width:${Math.round(f.value * 100)}%" class="${f.value >= 0.75 ? "good" : f.value >= 0.45 ? "ok" : "bad"}"></b></i><small>${esc(f.note)}</small></li>`).join("");
  const record = (r.record as J[]).map((l) => `<li><b>${usd(l.principal)}</b> ${esc(l.product ?? "loan")}${l.bank ? ` · ${esc(l.bank)}` : ""}
      <span class="em-tag ${l.status === "open" ? "" : l.late ? "bad" : "good"}">${l.status === "open" ? (l.late ? "late" : "open") : l.late ? "collected late" : "repaid on time"}</span></li>`).join("");
  return `<section class="em-card em-credit em-${tone}">
    <div class="em-gauge"><svg viewBox="0 0 120 66" aria-hidden="true"><path d="M12 58a48 48 0 0 1 96 0" class="track"/>
      <path d="M12 58a48 48 0 0 1 96 0" class="fill" pathLength="1" stroke-dasharray="${k.toFixed(3)} 1"/><circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="4.5"/></svg>
      <b>${score}</b><small>${esc(r.band)}</small><span class="em-scale"><i>300</i><i>850</i></span></div>
    <div class="em-cfactors"><h4>Credit score</h4><ul>${factors}</ul>
      ${record ? `<details><summary>Loan record</summary><ul class="em-record">${record}</ul></details>` : ""}</div></section>`;
}

// The bank's loan products (server 063), each with its own terms and a borrow form.
function offersHtml(t: J): string {
  const offers: J[] = t.offers ?? [];
  return `<h4>Loans at this bank</h4><ul class="em-rows em-offers">${offers.map((o: J) => `<li class="${o.lends ? "" : "off"}">
    <div><b>${esc(o.name)}</b>${o.builder ? ' <small class="em-tag good">builds credit</small>' : ""}<small>${esc(o.blurb)}</small>
      <small>${pct(o.rateDay)} a day · up to ${usd(o.limit)} · ${o.days} day${o.days === 1 ? "" : "s"} · ${o.minScore > 300 ? `score ${o.minScore}+` : "no credit check"}</small></div>
    <form class="em-form" data-form="bank/borrow"><input type="hidden" name="product" value="${esc(o.code)}">
      <input name="amount" type="number" min="100" step="100" max="${o.limit}" placeholder="Amount" aria-label="${esc(o.name)} amount" ${o.lends && o.limit >= 100 ? "" : "disabled"}>
      <button type="submit" ${o.lends && o.limit >= 100 ? "" : "disabled"}>Borrow</button></form></li>`).join("")}</ul>
    <small class="muted">Late loans cost ${pct(t.lateRateDay ?? 0.04)} a day and hurt your score. Every new loan counts against it for 30 days.</small>`;
}

// Savings (server 063): at a bank, its account; online, every account.
function savingsHtml(d: J, here: J | null, t: J | null): string {
  const list: J[] = d.savings ?? [];
  const mine = here ? list.find((a) => a.venue === here.id) : null;
  const rate = t?.savingsRateDay ?? 0;
  const head = `<h4>Savings <small class="muted">${usd(d.savingsTotal ?? 0)} saved · interest on up to ${usd(d.savingsCap)}</small></h4>`;
  const rows = list.filter((a) => !here || a.venue !== here.id).map((a) => `<li><div><b>${usd(a.balance)}</b> at ${esc(a.bank)}<small>${pct(a.rateDay)} a day</small></div>
    ${here ? "" : `<form class="em-form" data-form="bank/unsave"><input type="hidden" name="venue" value="${a.venue}"><input name="amount" type="number" min="1" placeholder="Amount" aria-label="Take out">
      <button type="submit" class="ghost">Take out</button></form>`}</li>`).join("");
  if (!here) return head + (rows ? `<ul class="em-rows">${rows}</ul>` : `<p class="muted">Open a savings account at a bank: each pays its own rate.</p>`);
  const here_ = rate > 0 ? `<section class="em-card em-save"><div><small>Savings here</small><b>${usd(mine?.balance ?? 0)}</b><small>${pct(rate)} a day, paid daily</small></div>
      <form class="em-form" data-form="bank/save"><input name="amount" type="number" min="50" placeholder="From your bank balance" aria-label="Save amount"><button type="submit">Save</button></form>
      ${mine ? `<form class="em-form" data-form="bank/unsave"><input name="amount" type="number" min="1" placeholder="Amount" aria-label="Take out amount"><button type="submit" class="ghost">Take out</button></form>` : ""}</section>`
    : `<p class="muted">This bank keeps no savings accounts.</p>`;
  return head + here_ + (rows ? `<ul class="em-rows">${rows}</ul>` : "");
}

// Insurance from the banks (server 064): your policies, quotes here (or by smartphone from a bank nearby), and each
// nearby bank's price against the standard one.
function insuranceHtml(d: J, here: J | null, online: boolean): string {
  const ins = d.insurance;
  if (!ins) return "";
  const kinds: Record<string, string> = { health: "Health", property: "Property", business: "Business", vehicle: "Vehicle" };
  const per = ins.periodHours === 24 ? "a day" : `every ${ins.periodHours} h`;
  const banks: J[] = ins.banks ?? [];
  const policies = (ins.policies as J[]).map((c) => `<li><div><b>${esc(c.label)}</b> <small class="em-tag">${esc(kinds[c.kind] ?? c.kind)}</small>
      <small>${esc(c.insurer)} · ${Math.round(c.coverage * 100)}% cover, ${usd(c.deductible)} deductible · ${usd(c.premium)} ${per}${c.claims ? ` · ${c.claims} claim${c.claims > 1 ? "s" : ""}, ${usd(c.paidOut)} paid` : ""}</small></div>
      <button type="button" class="ghost" data-act="bank/uninsure" data-policy="${c.id}" data-confirm="Cancel this policy? The period already paid is not refunded.">Cancel</button></li>`).join("");
  const canBuy = here || (online && banks.length);
  const sel = (name: string, opts: number[], def: number, fmt: (n: number) => string): string =>
    `<select name="${name}" aria-label="${name}">${opts.map((o) => `<option value="${o}" ${o === def ? "selected" : ""}>${fmt(o)}</option>`).join("")}</select>`;
  const quotes = (ins.quotes as J[]).map((q) => {
    const price = q.premium ?? q.standard;
    return `<li><div><b>${esc(q.label)}</b> <small class="em-tag">${esc(kinds[q.kind] ?? q.kind)}</small>
      <small>${q.kind === "health" ? `Pays hospital bills up to ${usd(q.value)} each` : `Insured value ${usd(q.value)}`} · ${here ? `<b class="em-price">${usd(price)}</b> ${per} here` : `${usd(q.standard)} ${per} standard`}${here && q.premium !== q.standard ? ` <s>${usd(q.standard)}</s>` : ""} <span class="muted">(75% cover, 10% deductible)</span></small></div>
      ${canBuy ? `<form class="em-form em-insure" data-form="bank/insure"><input type="hidden" name="kind" value="${esc(q.kind)}"><input type="hidden" name="id" value="${q.id}">
        ${sel("coverage", ins.coverages, 0.75, (n) => `${Math.round(n * 100)}% cover`)}${sel("deductible", ins.deductibles, 0.1, (n) => `${Math.round(n * 100)}% deductible`)}
        ${here ? "" : `<select name="insurer" aria-label="Bank">${banks.map((b) => `<option value="${b.id}">${esc(b.name)} ×${b.mult.toFixed(2)}</option>`).join("")}</select>`}
        <button type="submit">Insure</button></form>` : ""}</li>`;
  }).join("");
  const compare = banks.length ? `<p class="em-ins-compare">${banks.map((b) => `<span class="${here && b.id === here.id ? "on" : ""}">${esc(b.name)} <b>${b.mult < 1 ? "−" : "+"}${Math.abs(Math.round((b.mult - 1) * 100))}%</b></span>`).join("")}<small>against the standard price, for your credit</small></p>` : "";
  return `<h4>Insurance</h4>
    ${policies ? `<ul class="em-rows">${policies}</ul>` : ""}
    ${quotes ? `${here ? `<p class="muted">Quotes from <b>${esc(here.name)}</b>. Better credit gets a cheaper price; each bank prices differently.</p>` : online ? `<p class="muted">Insure by phone with a bank nearby.</p>` : `<p class="muted">Buy insurance at a bank: each quotes its own price.</p>`}
      <ul class="em-rows em-quotes">${quotes}</ul>` : `<p class="muted">Everything you own is insured.</p>`}
    ${compare}`;
}

// ---------- bank ----------
// In a bank only (server 055): deposits, withdrawals, loans. Away from one, where the nearest is.
function bankHtml(d: J): string {
  // Every bank lends on its own terms (server 059), and only in person; a smartphone does the rest from anywhere (058).
  const pl = d.place ?? {}, here = pl.at, online = !here && d.online;
  const open = d.loans.filter((l: J) => l.status === "open");
  const banks: J[] = d.banks ?? [];
  const compare = banks.length ? `<h4>Banks nearby</h4><ul class="em-rows em-banks">${banks.map((b: J) => {
    const atThis = here && here.id === b.id;
    return `<li class="${atThis ? "on" : ""}"><div><b>${esc(b.name)}</b> <small class="em-tag">${esc(b.profile)}</small>
      <small>Loans from ${pct(b.rateDay)} a day · up to ${usd(b.limit)} · ${b.days} days${b.minCredit > 300 ? ` · score ${b.minCredit}+` : ""}${b.lends ? "" : ' · <span class="bad">won\'t lend to you yet</span>'} · savings ${b.savingsRateDay ? `${pct(b.savingsRateDay)} a day` : "none"}</small>
      <small>${atThis ? "You're here" : `${dist(b.metres)} away`} · ${b.open ? "open now" : `closed (opens ${b.opens}:00)`}</small></div>
      ${atThis ? "" : goButton(b)}</li>`;
  }).join("")}</ul>` : "";
  if (!here && !online) {
    return awayHtml("You're not at a bank", `Walk into a bank to deposit, withdraw or borrow: each bank lends on its own terms. With a smartphone (not a flip phone) you can check your balance and repay loans from anywhere. You have ${usd(d.bank)} in the bank and ${usd(d.cash)} on you.`,
      [{ n: pl.nearest, kind: "bank", label: "Bank" }]) + compare;
  }
  const t = d.terms;
  const loans = `<h4>Your loans</h4><ul class="em-rows">${open.map((l: J) => `
      <li><div><b>${usd(l.balance)}</b> owed of ${usd(l.principal)}${l.bank ? ` <small class="em-tag">${esc(l.bank)}</small>` : ""}<small>${pct(l.rateDay)} a day · due in ${until(l.dueAt)}${l.late ? " · LATE" : ""}</small></div>
      <button type="button" data-act="bank/repay" data-id="${l.id}" data-amount="${Math.ceil(l.balance)}">Repay all</button></li>`).join("") || "<li class='muted'>No open loans.</li>"}</ul>`;
  if (online) {
    return `<p class="em-at em-online">${phoneIcon()} Online banking on your <b>${esc(d.phone ?? "phone")}</b> · balance and repayments here; cash and new loans at a bank</p>
    <div class="em-grid"><div><small>Cash</small><b>${usd(d.cash)}</b></div><div><small>Bank</small><b>${usd(d.bank)}</b></div>
      <div><small>Saved</small><b>${usd(d.savingsTotal ?? 0)}</b></div></div>${creditHtml(d)}${loans}${savingsHtml(d, null, null)}${insuranceHtml(d, null, true)}${compare}`;
  }
  return `
    ${atHtml(here, here.opens === 0 && here.closes === 24 ? "open 24 hours" : `open ${here.opens}:00–${here.closes % 24}:00`)}
    ${t ? `<section class="em-card em-terms"><div><small>${esc(t.profile)}</small><b>${esc(here.name)}</b><p class="muted">${esc(t.blurb)}</p></div>
      <dl><div><dt>Loans from</dt><dd>${pct(t.rateDay)} a day</dd></div><div><dt>Lends you</dt><dd>up to ${usd(t.limit)}</dd></div>
        <div><dt>Savings</dt><dd>${t.savingsRateDay ? `${pct(t.savingsRateDay)} a day` : "none"}</dd></div><div><dt>Your score</dt><dd>${num(d.credit, 0)} · ${esc(d.creditBand ?? "")}</dd></div></dl></section>` : ""}
    <div class="em-grid"><div><small>Cash</small><b>${usd(d.cash)}</b></div><div><small>Bank</small><b>${usd(d.bank)}</b></div>
      <div><small>Saved</small><b>${usd(d.savingsTotal ?? 0)}</b></div><div><small>Owed</small><b>${usd(open.reduce((n: number, l: J) => n + Number(l.balance), 0))}</b></div></div>
    <div class="em-bank-forms">
      <form class="em-form" data-form="bank/deposit"><input name="amount" type="number" min="1" step="1" placeholder="Amount" aria-label="Deposit amount">
        <button type="submit">Deposit</button></form>
      <form class="em-form" data-form="bank/withdraw"><input name="amount" type="number" min="1" step="1" placeholder="Amount" aria-label="Withdraw amount">
        <button type="submit" class="ghost">Withdraw</button></form></div>
    ${creditHtml(d)}
    ${t ? offersHtml({ ...t, lateRateDay: d.lateRateDay }) : ""}
    ${savingsHtml(d, here, t)}
    ${insuranceHtml(d, here, false)}
    ${loans}${compare}`;
}

// ---------- contracts ----------
function contractsHtml(d: J): string {
  const by = (s: string): J[] => d.contracts.filter((c: J) => c.status === s);
  const row = (c: J, btns: string): string => `<li><div><b>${esc(c.name)}</b> <small class="em-tag">${esc(c.npcName)}</small><small>${esc(c.text)}</small>
    <small>Reward ${usd(c.reward)} · +${c.points} trust${c.progress != null ? ` · ${num(c.progress)}/${num(c.qty)}` : ""}${c.expiresAt ? ` · <span data-until="${esc(c.expiresAt)}">${until(c.expiresAt)}</span>` : ""}</small></div><div class="em-btns">${btns}</div></li>`;
  return `
    <h4>Jobs on</h4><ul class="em-rows">${by("active").map((c) => row(c, `${c.kind === "deliver" ? `<button type="button" data-act="contracts/deliver" data-id="${c.id}">Deliver</button>` : ""}<button type="button" class="ghost" data-act="contracts/abandon" data-id="${c.id}" data-confirm="Drop this job? It costs trust.">Drop</button>`)).join("") || "<li class='muted'>None.</li>"}</ul>
    <h4>Offers</h4><ul class="em-rows">${by("offer").map((c) => row(c, `<button type="button" data-act="contracts/accept" data-id="${c.id}">Take</button>`)).join("") || "<li class='muted'>New offers come with time.</li>"}</ul>
    <h4>Contacts</h4><ul class="em-rows">${d.contacts.map((n: J) => {
      const next = (n.tiers as J[]).find((t) => t.points > n.points);
      return `<li><div><b>${esc(n.name)}</b> <small class="em-tag">${esc(n.faction)}</small><small>${esc(n.description)}</small>
        <small>Trust ${num(n.points, 0)}${next ? ` · next: ${esc(next.name)} at ${next.points} (${effects(next.effects)})` : " · max"}</small>${missing(n.missing)}</div></li>`;
    }).join("")}</ul>`;
}

// ---------- goals ----------
function goalsHtml(d: J): string {
  return `
    <h4>Today's objectives</h4><ul class="em-rows">${d.objectives.map((o: J) => `
      <li><div><b>${esc(o.name)}</b><div class="em-bar"><i style="width:${Math.min(100, (100 * o.progress) / Math.max(1, o.target))}%"></i></div>
        <small>${num(Math.min(o.progress, o.target))}/${num(o.target)} · ${usd(o.reward)} · ${o.xp} XP</small></div>
      ${o.claimed ? "<span>✓</span>" : `<button type="button" data-act="goals/claim" data-id="${o.id}" ${o.progress >= o.target ? "" : "disabled"}>Claim</button>`}</li>`).join("")}</ul>
    <h4>Ranks</h4><ul class="em-rows">${d.ranks.map((r: J) => `<li class="${r.reached ? "done" : ""}"><div><b>${esc(r.name)}</b><small>${esc(r.description)}</small>${r.reached ? "" : missing(r.missing)}</div><span>${usd(r.networth)}</span></li>`).join("")}</ul>
    <h4>Achievements</h4><ul class="em-rows">${d.achievements.map((a: J) => `<li class="${a.done ? "done" : ""}"><div><b>${esc(a.name)}</b><small>${esc(a.description)}${a.reward ? ` ${usd(a.reward)}` : ""}${effects(a.effects) ? `, ${effects(a.effects)}` : ""}</small>
      ${a.done ? "" : `<div class="em-bar"><i style="width:${Math.min(100, (100 * a.progress) / Math.max(1, a.target))}%"></i></div>`}</div><span>${a.done ? "✓" : `${num(Math.min(a.progress, a.target), 0)}/${num(a.target, 0)}`}</span></li>`).join("")}</ul>
    <h4>Collections</h4><ul class="em-rows">${d.collections.map((s: J) => `<li class="${s.done ? "done" : ""}"><div><b>${esc(s.name)}</b><small>${esc(s.description)}</small>
      <small>${(s.items as J[]).map((i) => `<span class="${i.count ? "have" : "need"}">${esc(i.name)}${i.count > 1 ? ` ×${i.count}` : ""}</span>`).join(" · ")}</small></div><span>${s.done ? "✓" : usd(s.reward)}</span></li>`).join("")}</ul>`;
}

// ---------- territory ----------
function territoryHtml(d: J): string {
  const o = d.org;
  return `
    ${d.here?.hood ? `<section class="em-card"><small>You are in</small><b>${esc(d.here.hoodName || d.here.hood)}</b><small>${esc([d.here.street, d.here.districtName || d.here.district].filter(Boolean).join(", "))}</small>
      <small>Your influence here ${num(d.mine ?? 0, 0)} · ${d.holder?.controls ? `held by ${esc(d.holder.name)}` : d.holder ? `${esc(d.holder.name)} leads, nobody holds it` : "nobody holds it"}</small></section>` : ""}
    <p class="muted">Hold an area with ${d.controlMin} influence and ${num(d.lead, 2)}× the next group: +${pct(d.bonus)} to your businesses there.</p>
    <ul class="em-rows">${d.areas.map((a: J) => `<li><div><b>${esc(a.name || a.area)}</b><small>Influence ${num(a.points, 0)}${a.holder?.controls ? ` · held by ${esc(a.holder.name)}` : a.holder ? ` · ${esc(a.holder.name)} leads` : ""}</small></div>${a.controls ? '<span class="em-tag good">yours</span>' : ""}</li>`).join("") || "<li class='muted'>Do jobs and run businesses to build influence.</li>"}</ul>
    ${warsHtml(d.gangWars)}
    <h4>Organisation</h4>
    ${o.org ? `<section class="em-card"><b>[${esc(o.org.tag)}] ${esc(o.org.name)}</b><small>You are ${esc(o.org.role)} · ${o.org.members.length}/${o.maxMembers} members</small>
        <small>${o.org.members.map((m: J) => `${esc(m.username)} (${esc(m.role)})`).join(", ")}</small>
        <button type="button" class="ghost small" data-act="org/leave" data-confirm="Leave your organisation?">Leave</button></section>
        ${o.org.role !== "member" ? `<form class="em-form" data-form="org/invite"><input name="username" placeholder="Username to invite"><button type="submit">Invite</button></form>` : ""}`
      : `<form class="em-form" data-form="org/create"><input name="name" placeholder="Name" maxlength="32"><input name="tag" placeholder="TAG" maxlength="5" style="width:80px">
        <button type="submit">Found (${usd(o.cost)})</button></form>
        ${o.invites.length ? `<ul class="em-rows">${o.invites.map((i: J) => `<li><div><b>[${esc(i.tag)}] ${esc(i.name)}</b><small>invited you</small></div><button type="button" data-act="org/join" data-org="${i.org}">Join</button></li>`).join("")}</ul>` : ""}`}`;
}

// a neighbourhood's key is a map tile (zoom/x/y): its middle, for "go there"
function tileMiddle(key: string): { lon: number; lat: number } | null {
  const m = /^(\d+)\/(\d+)\/(\d+)$/.exec(key);
  if (!m) return null;
  const z = 2 ** Number(m[1]), x = Number(m[2]) + 0.5, y = Number(m[3]) + 0.5;
  return { lon: (x / z) * 360 - 180, lat: (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / z))) * 180) / Math.PI };
}

// gang wars (061): the organisation's wars (score, time left, fight where it is), and declaring one where you stand
function warsHtml(w: J | null): string {
  if (!w) return "";
  if (!w.org) return `<h4>Gang wars</h4><p class="muted">Join or found an organisation to fight other gangs over turf.</p>`;
  const cooling = w.nextHitAt && Date.parse(w.nextHitAt) > Date.now();
  const war = (x: J): string => {
    const a = x.attacker, d = x.defender, total = Math.max(1, a.points + d.points);
    const mine = x.side === "attacker" ? a : d, theirs = x.side === "attacker" ? d : a;
    const here = w.here === x.area, mid = tileMiddle(x.area);
    return `<section class="em-card em-war">
      <div class="em-war-head"><b>War for ${esc(x.areaName)}</b><small>ends in <b data-until="${esc(x.endsAt)}">${until(x.endsAt)}</b> · stake ${usd(x.stake)}</small></div>
      <div class="em-war-score"><span class="us">[${esc(mine.tag)}] ${num(mine.points, 0)}</span>
        <i style="--us:${((mine.points / total) * 100).toFixed(1)}%"></i><span class="them">${num(theirs.points, 0)} [${esc(theirs.tag)}]</span></div>
      <small>${x.side === "attacker" ? "You attack" : "You defend"} · your points ${num(x.myPoints, 0)} · ${x.fighters} fighting${x.top.length ? " · top: " + x.top.slice(0, 3).map((t: J) => `${esc(t.name)} ${num(t.points, 0)}`).join(", ") : ""}</small>
      <div class="em-btns">${here
        ? `<button type="button" class="gold" data-act="wars/hit" data-war="${x.id}" ${cooling ? "disabled" : ""}>${cooling ? `Catch your breath <b data-until="${esc(w.nextHitAt)}">${until(w.nextHitAt)}</b>` : `Fight (−${w.hitEnergy} energy)`}</button>`
        : mid ? `<button type="button" class="ghost" data-go-lon="${mid.lon}" data-go-lat="${mid.lat}" data-go-name="${esc(x.areaName)}">Go there to fight</button>` : ""}
        <small class="muted">Crime crew jobs done there count too.</small></div></section>`;
  };
  const targets = (w.targets as J[]).map((t) => `<li><div><b>[${esc(t.tag)}] ${esc(t.name)}</b><small>influence here ${num(t.points, 0)}${t.pact ? " · you have a pact" : ""}</small></div>
      ${t.atWar ? '<span class="em-tag bad">at war here</span>' : w.canDeclare ? `<button type="button" class="ghost bad" data-act="wars/declare" data-org="${t.id}" ${t.pact || t.atWar ? "disabled" : ""}
        data-confirm="Declare war on ${esc(t.name)} over ${esc(w.hereName)}? It costs ${usd(w.stake)} and lasts ${w.hours} hours.">Declare war</button>` : ""}</li>`).join("");
  return `<h4>Gang wars</h4>
    ${(w.wars as J[]).map(war).join("") || `<p class="muted">No wars right now. Stand in a neighbourhood another gang holds to declare one${w.canDeclare ? "" : " (a leader or officer declares)"}.</p>`}
    ${w.here && targets ? `<h5 class="em-sub">Gangs in ${esc(w.hereName)}</h5><ul class="em-rows">${targets}</ul>` : ""}
    ${(w.past as J[]).length ? `<h5 class="em-sub">Past wars</h5><ul class="em-rows">${(w.past as J[]).map((x) => `<li><div><b>${esc(x.areaName)}</b>
      <small>[${esc(x.attacker.tag)}] ${num(x.attacker.points, 0)} – ${num(x.defender.points, 0)} [${esc(x.defender.tag)}]</small></div>
      <span class="em-tag ${x.winner === w.org.id ? "good" : "bad"}">${x.winner === w.org.id ? "won" : "lost"}</span></li>`).join("")}</ul>` : ""}`;
}

// ---------- events ----------
async function onClick(e: Event): Promise<void> {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.dataset.spin !== undefined) {
    await spin();
    return;
  }
  if (t.dataset.goLon || t.dataset.goKind) {
    await goThere(t);
    return;
  }
  const path = t.dataset.act;
  if (!path) return;
  if (t.dataset.confirm && !window.confirm(t.dataset.confirm)) return;
  const body: J = {};
  for (const [k, v] of Object.entries(t.dataset)) {
    if (k === "act" || k === "confirm" || v === undefined) continue;
    body[k] = v === "true" ? true : v === "false" ? false : /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v;
  }
  await act(path, body);
}

// plan the trip on the map (the menu closes so the map shows); for a kind with no known place yet, ask for the nearest
async function goThere(t: HTMLButtonElement): Promise<void> {
  let dest: { lon: number; lat: number; label: string };
  if (t.dataset.goLon) dest = { lon: Number(t.dataset.goLon), lat: Number(t.dataset.goLat), label: t.dataset.goName ?? "There" };
  else {
    try {
      const p = await Api.post<J>("/api/places/nearest", { kind: t.dataset.goKind });
      dest = { lon: p.lon, lat: p.lat, label: p.name };
    } catch (e) {
      hooks.toast((e as Error).message, "bad");
      return;
    }
  }
  closeMenu();
  hooks.route(dest);
}

async function onSubmit(e: Event): Promise<void> {
  e.preventDefault();
  const f = e.target as HTMLFormElement;
  let path = f.dataset.form!;
  const body: J = {};
  new FormData(f).forEach((v, k) => {
    const s = String(v).trim();
    if (s !== "") body[k] = /^-?\d+(\.\d+)?$/.test(s) && k !== "name" && k !== "tag" && k !== "username" ? Number(s) : s;
  });
  if (f.dataset.good) body.good = f.dataset.good;
  propertyFormBody(path, body);
  const sub = (e as SubmitEvent).submitter as HTMLButtonElement | null;
  if (path === "market/buy" && sub?.name === "sell") path = "market/sell";
  if (path === "stocks/buy" && sub?.name === "sell") path = "stocks/sell";
  await act(path, body);
}

function injectStyles(): void {
  if (document.getElementById("empire-styles")) return;
  const s = document.createElement("style");
  s.id = "empire-styles";
  s.textContent = `
#btn-empire { position: fixed; right: var(--s4); bottom: 534px; z-index: 4; background: var(--surface); width: 44px; height: 44px; }
#btn-empire svg { width: 22px; height: 22px; color: var(--gold); }
#btn-empire b { position: absolute; top: -3px; right: -3px; width: 12px; height: 12px; border-radius: 50%; background: var(--blood-hi, #cf3a30);
  box-shadow: 0 0 0 2px var(--surface); animation: em-pulse 1.6s infinite; }
@keyframes em-pulse { 50% { transform: scale(1.25); } }
@media (max-width: 640px), (pointer: coarse) { #btn-empire { right: 10px; bottom: 388px; } }
body:has(#panel:not([hidden])) #btn-empire { display: none; }
#empire { display: flex; flex-direction: column; }
#empire.em-working .em-body { cursor: progress; }
#empire.em-working .em-body button:not(.ghost) { opacity: .8; }
.em-body { flex: 1; overflow-y: auto; padding: 18px 26px 28px; overscroll-behavior: contain; font-size: 13.5px; scrollbar-width: thin; scrollbar-color: #3a3a3a transparent; }
.em-body h4 { margin: 22px 0 10px; font-size: 11.5px; font-weight: 700; text-transform: uppercase; letter-spacing: 1.4px; color: var(--muted); display: flex; align-items: center; gap: 10px; }
.em-body h4::after { content: ""; flex: 1; height: 1px; background: linear-gradient(90deg, var(--line), transparent); }
.em-body > h4:first-child, .em-card > h4:first-child { margin-top: 2px; }
.em-body .muted, .em-body small { color: var(--muted); }
.em-body small { display: block; font-size: 12px; line-height: 1.4; }
.em-body p.muted { max-width: 80ch; line-height: 1.5; }
.em-loading { display: flex; align-items: center; gap: 10px; padding: 30px 4px; color: var(--muted); }
.em-loading i { width: 16px; height: 16px; border-radius: 50%; border: 2px solid var(--line); border-top-color: var(--gold); animation: em-rot .8s linear infinite; }
@keyframes em-rot { to { transform: rotate(360deg); } }
.em-err { color: var(--blood-hi, #cf3a30); padding: 12px; }
.em-card { display: flex; flex-direction: column; gap: 4px; padding: 14px 16px; margin: 10px 0; border-radius: var(--r2); background: var(--surface-2); border: 1px solid var(--line); }
.em-busy { background: linear-gradient(135deg, rgba(212,168,67,.16), rgba(212,168,67,.05)); border-color: var(--gold-dark); }
.em-tag { display: inline-block; padding: 1px 8px; border-radius: 99px; background: var(--surface-3); font-size: 11px; color: var(--muted); vertical-align: 1px; }
.em-body small.em-tag { display: inline-block; }
.em-tag.bad { color: #ff9b90; } .em-tag.good { color: #8fe0a8; }
.em-miss { color: #e7a35a !important; }
.em-rows, .em-list { list-style: none; margin: 0; padding: 0; }
/* rows are cards, as many across as fit */
.em-rows { display: grid; grid-template-columns: repeat(auto-fill, minmax(330px, 1fr)); gap: 10px; }
.em-rows > li { display: flex; align-items: center; gap: 12px; padding: 12px 14px; border-radius: var(--r2); background: var(--surface-2);
  border: 1px solid var(--line); min-width: 0; transition: border-color .15s; }
.em-rows > li:hover { border-color: #3b3f48; }
.em-rows > li.muted { grid-column: 1 / -1; background: none; border-style: dashed; color: var(--muted); }
.em-rows li > div:first-child { flex: 1; min-width: 0; }
.em-rows li > div:first-child > b:first-child { font-size: 14px; }
.em-rows li.done { opacity: .6; }
.em-rows li.done > span:last-child { color: var(--green-text); font-weight: 700; }
.em-rows button, .em-form button { white-space: nowrap; }
.em-rows > li > button:last-child:not(.ghost) { min-width: 64px; }
.em-card .em-rows { margin-top: 6px; }
.em-card .em-rows > li { background: rgba(0,0,0,.18); }
.em-log, .em-rentlog, .em-incidents { grid-template-columns: 1fr; gap: 4px; }
.em-log > li, .em-rentlog > li { padding: 6px 10px; }
.em-btns { display: flex; flex-direction: column; gap: 6px; }
.em-list li { display: flex; justify-content: space-between; gap: 8px; padding: 7px 2px; border-bottom: 1px dashed var(--line-soft); }
.em-list .pos { color: #8fe0a8; } .em-list .neg { color: #ff9b90; }
.em-notes li.unread { color: var(--gold-hi); }
.em-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 10px; margin: 10px 0; }
.em-grid div { padding: 12px 14px; border-radius: var(--r2); background: var(--surface-2); border: 1px solid var(--line); }
.em-grid small { text-transform: uppercase; letter-spacing: 1px; font-size: 10.5px; }
.em-grid b { font-size: 19px; font-variant-numeric: tabular-nums; }
.em-bar { height: 7px; border-radius: 4px; background: var(--surface-3); overflow: hidden; margin: 6px 0 4px; }
.em-bar i { display: block; height: 100%; border-radius: 4px; background: linear-gradient(90deg, var(--gold-dark), var(--gold-hi)); }
.em-rank { background: radial-gradient(120% 140% at 0% 0%, rgba(212,168,67,.18), transparent 60%), var(--surface-2); border-color: var(--gold-dark); padding: 18px 20px; }
.em-rank b { font-family: var(--serif); font-size: 30px; font-weight: 400; color: var(--gold-hi); }
.em-form { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0; }
.em-form input, .em-form select { padding: 7px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface-2); color: var(--text); min-width: 0; font: inherit; font-size: 13px; }
.em-form input:focus, .em-form select:focus { outline: none; border-color: var(--gold-dark); box-shadow: 0 0 0 3px var(--gold-soft); }
.em-form select { max-width: 100%; flex: 1 1 180px; }
.em-inline { margin: 0; flex-wrap: nowrap; }
.em-inline input { width: 70px; }
.em-body details summary { cursor: pointer; color: var(--muted); font-size: 12.5px; margin: 8px 0; }
.have { color: #8fe0a8; } .need { opacity: .6; }
.em-big { padding: 11px 22px; font-size: 15px; font-weight: 700; border-radius: 10px; }

/* ---- daily */
.em-streak { display: flex; align-items: center; gap: 18px; padding: 16px 20px; border-radius: var(--r3); border: 1px solid var(--gold-dark);
  background: radial-gradient(120% 160% at 0% 0%, rgba(212,168,67,.24), transparent 55%), linear-gradient(135deg, #221d14, var(--surface-2)); }
.em-flame { flex: none; width: 64px; height: 64px; border-radius: 50%; display: flex; flex-direction: column; align-items: center; justify-content: center;
  background: radial-gradient(circle at 50% 35%, #f4cf6c, #b9802a 70%); color: #2a1d06; box-shadow: 0 0 0 4px rgba(212,168,67,.18), 0 6px 18px rgba(0,0,0,.4); }
.em-flame b { font-family: var(--serif); font-size: 26px; line-height: 1; }
.em-flame small { color: #4a3510 !important; font-size: 10px !important; text-transform: uppercase; letter-spacing: 1px; }
.em-streak-text { flex: 1; min-width: 0; }
.em-streak-text b { font-family: var(--serif); font-weight: 400; font-size: 24px; color: var(--gold-hi); }
.em-next { padding: 8px 14px; border-radius: 99px; background: rgba(0,0,0,.3); border: 1px solid var(--line); color: var(--muted); white-space: nowrap; }
.em-next b { color: var(--text); font-variant-numeric: tabular-nums; }
.em-ladder { list-style: none; margin: 14px 0; padding: 0; display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 8px; }
.em-ladder li { position: relative; display: flex; flex-direction: column; gap: 4px; padding: 12px 12px 14px; border-radius: var(--r2); background: var(--surface-2); border: 1px solid var(--line); min-width: 0; }
.em-ladder li > small { text-transform: uppercase; letter-spacing: 1.2px; font-size: 10.5px; font-weight: 700; }
.em-ladder li > b { font-size: 14px; line-height: 1.25; }
.em-gave { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.em-gave span { font-size: 11px; padding: 1px 7px; border-radius: 99px; background: rgba(0,0,0,.28); color: var(--muted); white-space: nowrap; }
.em-gave span:first-child { color: var(--gold-hi); }
.em-ladder li.today { border-color: var(--gold); background: linear-gradient(180deg, rgba(212,168,67,.16), var(--surface-2)); box-shadow: 0 0 0 3px var(--gold-soft), 0 8px 20px rgba(0,0,0,.35); }
.em-ladder li.today > small { color: var(--gold-hi); }
.em-ladder li.done { opacity: .55; }
.em-ladder li.done.today { opacity: 1; }
.em-ladder li i { position: absolute; top: 8px; right: 10px; width: 20px; height: 20px; border-radius: 50%; display: grid; place-items: center;
  background: var(--ok); color: #fff; font-style: normal; font-weight: 700; font-size: 12px; }
.em-spin { flex-direction: row; align-items: flex-start; gap: 36px; padding: 26px 30px; margin-top: 14px;
  background: radial-gradient(60% 120% at 22% 50%, rgba(212,168,67,.1), transparent 70%), var(--surface-2); }
.em-wheel-wrap { position: relative; width: 380px; height: 380px; flex: none; }
.em-rim { position: absolute; inset: -12px; border-radius: 50%;
  background: radial-gradient(circle, transparent 63%, rgba(0,0,0,0) 64%), conic-gradient(from 0deg, #f4d27a, #9c7a2c, #f0c75e, #7a5c1e, #f4d27a, #9c7a2c, #f0c75e, #7a5c1e, #f4d27a);
  box-shadow: 0 14px 40px rgba(0,0,0,.6), inset 0 0 0 2px rgba(0,0,0,.35); }
.em-rim::after { content: ""; position: absolute; inset: 3px; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, #fff6d6 0 1.2deg, transparent 1.2deg 20deg); -webkit-mask: radial-gradient(circle, transparent 92%, #000 92.5%, #000 97%, transparent 97.5%);
  mask: radial-gradient(circle, transparent 92%, #000 92.5%, #000 97%, transparent 97.5%); opacity: .85; }
.em-wheel-wrap.turning .em-rim::after { animation: em-lights .5s steps(2) infinite; }
@keyframes em-lights { 50% { opacity: .35; } }
#em-wheel { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; will-change: transform; box-shadow: 0 0 0 3px #1a140a; }
#em-wheel .em-seg > path { stroke: rgba(20,16,8,.55); stroke-width: .8; }
#em-wheel .em-seg-ico path { fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; opacity: .95; }
#em-wheel text { font: 700 8.6px var(--sans); fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.45); stroke-width: 2px; letter-spacing: .1px; }
#em-wheel .em-seg.won > path { filter: brightness(1.35) saturate(1.1); }
.em-hub { position: absolute; left: 50%; top: 50%; width: 22%; height: 22%; transform: translate(-50%, -50%); border-radius: 50%;
  background: radial-gradient(circle at 40% 35%, #fbe39a, #c08a2c 55%, #6e4f17); box-shadow: 0 0 0 4px #1a140a, 0 4px 12px rgba(0,0,0,.55); }
.em-hub::after { content: ""; position: absolute; inset: 30%; border-radius: 50%; background: #1a140a; box-shadow: inset 0 2px 3px rgba(0,0,0,.6); }
.em-pointer { position: absolute; top: -26px; left: 50%; z-index: 2; width: 34px; height: 46px; transform: translateX(-50%); transform-origin: 50% 25%;
  background: linear-gradient(180deg, #fff1c0, #e6bd5a 45%, #9c7a2c); clip-path: polygon(0 0, 100% 0, 100% 38%, 50% 100%, 0 38%);
  filter: drop-shadow(0 3px 3px rgba(0,0,0,.6)); }
.em-spin-side { flex: 1 1 260px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.em-spin-side h3 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 26px; color: var(--gold-hi); }
.em-spin-state { margin: 0; color: var(--text); }
.em-spin-side .em-big { align-self: flex-start; min-width: 220px; }
.em-prize { min-height: 64px; padding: 10px 14px; border-radius: var(--r2); background: rgba(0,0,0,.22); border: 1px solid var(--line); }
.em-prize:empty { visibility: hidden; }
.em-prize small { text-transform: uppercase; letter-spacing: 1.2px; font-size: 10.5px; }
.em-prize b { display: block; font-family: var(--serif); font-weight: 400; font-size: 20px; }
.em-prize span { color: var(--muted); }
.em-prize.win { border-color: var(--ok); background: rgba(76,154,98,.12); animation: em-pop .45s cubic-bezier(.2,1.4,.4,1); }
.em-prize.win b { color: var(--green-text); }
.em-prize.jackpot { border-color: var(--gold); background: rgba(212,168,67,.16); animation: em-pop .45s cubic-bezier(.2,1.4,.4,1), em-glow 1s 3; }
.em-prize.jackpot b { color: var(--gold-hi); font-size: 24px; }
@keyframes em-pop { from { transform: scale(.85); opacity: 0; } }
@keyframes em-glow { 50% { box-shadow: 0 0 0 6px rgba(212,168,67,.25); } }
.em-odds { list-style: none; margin: 4px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px 14px; font-size: 12.5px; }
.em-odds li { display: flex; align-items: center; gap: 8px; padding: 3px 0; border-bottom: 1px dashed var(--line-soft); }
.em-odds li i { width: 22px; height: 22px; border-radius: 6px; flex: none; display: grid; place-items: center; color: #fff; }
.em-odds li i svg { width: 14px; height: 14px; }
.em-odds li span { flex: 1; min-width: 0; }
.em-odds li span small { display: inline; }
.em-odds li em { font-style: normal; color: var(--muted); font-variant-numeric: tabular-nums; }
.em-odds li.won { color: var(--gold-hi); }
.ghost.small, button.small { padding: 3px 9px; font-size: 11.5px; }
@media (max-width: 1180px) { .em-ladder { grid-template-columns: repeat(4, minmax(0, 1fr)); } .em-wheel-wrap { width: 320px; height: 320px; } }
@media (max-width: 860px) { .em-spin { flex-direction: column; align-items: stretch; } .em-wheel-wrap { align-self: center; } }
@media (max-width: 640px) {
  .em-body { padding: 12px 12px calc(20px + env(safe-area-inset-bottom, 0px)); }
  .em-rows { grid-template-columns: 1fr; gap: 8px; }
  .em-rows > li { padding: 10px 12px; }
  .em-rows > li:has(.em-form) { flex-wrap: wrap; }
  .em-streak { gap: 12px; padding: 12px 14px; flex-wrap: wrap; }
  .em-flame { width: 52px; height: 52px; } .em-flame b { font-size: 21px; }
  .em-streak-text b { font-size: 20px; }
  .em-streak > button, .em-streak > .em-next { flex: 1 1 100%; text-align: center; }
  .em-ladder { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; padding: 2px 2px 6px; scrollbar-width: none; }
  .em-ladder li { flex: 0 0 128px; scroll-snap-align: start; }
  .em-spin { padding: 26px 14px 16px; gap: 18px; }
  .em-wheel-wrap { width: min(290px, 76vw); height: min(290px, 76vw); }
  .em-spin-side .em-big { align-self: stretch; }
  .em-grid { grid-template-columns: 1fr 1fr; }
}
@media (prefers-reduced-motion: reduce) { #btn-empire b, .em-wheel-wrap.turning .em-rim::after, .em-prize.win, .em-prize.jackpot, .em-loading i { animation: none; } }
`;
  document.head.appendChild(s);
}
