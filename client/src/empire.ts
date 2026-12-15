// The empire screen (server: migrations 043-048, all under /api/empire/): daily rewards and the daily spin, an
// overview, activities, staff, businesses, the market, vehicles, research/education/licences, headquarters, the bank,
// contracts, goals and territory. Every rule, price and result is the server's: this file only shows what it answers
// and sends what the player picks. The wheel spins to the prize the server already chose.
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { alliancesHtml } from "./empire_alliances.js";
import { craftingHtml, franchiseHtml } from "./empire_crafting.js";
import { propertyHtml, propertyFormBody } from "./empire_property.js";

export interface EmpireHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  refresh(): void;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;
type Tab = "daily" | "overview" | "activities" | "staff" | "businesses" | "market" | "vehicles" | "research" | "hq" | "bank"
  | "contracts" | "goals" | "territory" | "alliances" | "crafting" | "franchise" | "property";
const TABS: [Tab, string][] = [["daily", "Daily"], ["overview", "Empire"], ["activities", "Jobs"], ["staff", "Staff"],
  ["businesses", "Business"], ["market", "Market"], ["vehicles", "Vehicles"], ["research", "Research"], ["hq", "HQ"],
  ["bank", "Bank"], ["contracts", "Contracts"], ["goals", "Goals"], ["territory", "Turf"], ["alliances", "Diplomacy"], ["crafting", "Craft"], ["franchise", "Franchise"], ["property", "Property"]];

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number): string => {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString();
  return `${n < 0 ? "-" : ""}$${s}`;
};
const num = (n: number, d = 1): string => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString();
const pct = (n: number): string => `${Math.round(n * 100)}%`;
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
const GIFT = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z"/></svg>';

let hooks: EmpireHooks;
let tab: Tab = "daily";
let data: J = null;
let badge: J = null;
let busy = false;
let spinning = false;
let wheelTurn = 0;
let timer = 0;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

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
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Empire");
  document.body.appendChild(box);
  box.addEventListener("click", (e) => void onClick(e));
  box.addEventListener("submit", (e) => void onSubmit(e));
  const stats = document.getElementById("stats");
  const sync = (): void => {
    const was = btn.hidden;
    btn.hidden = !stats || stats.hidden || !Api.signedIn();
    if (was && !btn.hidden) void peek(true);
  };
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  sync();
  window.setInterval(() => {
    if (!btn.hidden && el("empire").hidden) void peek(false);
  }, 60000);
}

// the overview's daily badge: a dot on the button, and the daily screen opened by itself once a day
async function peek(first: boolean): Promise<void> {
  try {
    const o = await Api.get<J>("/api/empire/overview");
    badge = o.daily;
  } catch {
    return;
  }
  el("empire-dot").hidden = !(badge && (badge.canClaim || badge.spins > 0));
  if (first && badge?.canClaim) autoOpen(0);
}

// open the daily screen once a day by itself, but never over another dialog (signing in, picking a start city ...):
// wait for those to close first
function autoOpen(tries: number): void {
  const today = new Date().toISOString().slice(0, 10);
  if (localStorage.getItem("ow.daily.shown") === today || !el("empire").hidden || el("btn-empire").hidden) return;
  if (document.querySelector("dialog[open]") || document.querySelector("#game:not([hidden])")) {
    if (tries < 300) window.setTimeout(() => autoOpen(tries + 1), 2000);
    return;
  }
  localStorage.setItem("ow.daily.shown", today);
  tab = "daily";
  void toggle();
}

async function toggle(): Promise<void> {
  const box = el("empire");
  if (!box.hidden) {
    box.hidden = true;
    window.clearInterval(timer);
    return;
  }
  box.hidden = false;
  await load();
  timer = window.setInterval(() => {
    // countdowns tick here; the server is asked again only when something finishes
    if (box.hidden) return;
    box.querySelectorAll<HTMLElement>("[data-until]").forEach((n) => {
      const t = until(n.dataset.until);
      n.textContent = t;
      if (t === "0s" && !busy) void load();
    });
  }, 1000);
}

async function load(): Promise<void> {
  const box = el("empire");
  if (!data) box.innerHTML = `<p class="muted" style="padding:16px">Loading…</p>`;
  try {
    data = await Api.get<J>(`/api/empire/${tab}`);
  } catch (e) {
    box.innerHTML = frame(`<p class="em-err">${esc((e as Error).message)}</p>`);
    return;
  }
  if (tab === "overview") badge = data.daily;
  if (tab === "daily") badge = { canClaim: data.canClaim, spins: (data.spin.free ? 1 : 0) + data.spin.banked };
  el("empire-dot").hidden = !(badge && (badge.canClaim || badge.spins > 0));
  draw();
}

async function act(path: string, body: J = {}, reload = true): Promise<J | null> {
  if (busy) return null;
  busy = true;
  try {
    const r = await Api.post<J>(`/api/empire/${path}`, { ...body, key: hooks.key() });
    if (r?.line) hooks.toast(r.line, "good");
    hooks.refresh();
    if (reload) await load();
    return r;
  } catch (e) {
    hooks.toast((e as Error).message, "bad");
    return null;
  } finally {
    busy = false;
  }
}

function frame(inner: string): string {
  return `<div class="em-head"><b>Empire</b><button type="button" class="ghost" data-close aria-label="Close">✕</button></div>
    <nav class="em-tabs">${TABS.map(([t, l]) => `<button type="button" data-tab="${t}" class="${t === tab ? "on" : ""}">${l}${t === "daily" && badge && (badge.canClaim || badge.spins > 0) ? " •" : ""}</button>`).join("")}</nav>
    <div class="em-body">${inner}</div>`;
}

function draw(): void {
  const d = data;
  let h = "";
  switch (tab) {
    case "daily": h = dailyHtml(d); break;
    case "overview": h = overviewHtml(d); break;
    case "activities": h = activitiesHtml(d); break;
    case "staff": h = staffHtml(d); break;
    case "businesses": h = businessesHtml(d); break;
    case "market": h = marketHtml(d); break;
    case "vehicles": h = vehiclesHtml(d); break;
    case "research": h = researchHtml(d); break;
    case "hq": h = hqHtml(d); break;
    case "bank": h = bankHtml(d); break;
    case "contracts": h = contractsHtml(d); break;
    case "goals": h = goalsHtml(d); break;
    case "territory": h = territoryHtml(d); break;
    case "property": h = propertyHtml(d); break;
    case "crafting": h = craftingHtml(d); break;
    case "franchise": h = franchiseHtml(d); break;
    case "alliances": h = alliancesHtml(d); break;
  }
  const body = el("empire").querySelector(".em-body");
  const scroll = body ? body.scrollTop : 0;
  el("empire").innerHTML = frame(h);
  const nb = el("empire").querySelector(".em-body");
  if (nb) nb.scrollTop = scroll;
  if (tab === "daily") {
    const w = el("em-wheel");
    if (w) w.style.transform = `rotate(${wheelTurn}deg)`;
    const today = document.querySelector<HTMLElement>(".em-ladder li.today");
    const lad = today?.parentElement;
    if (today && lad && lad.scrollWidth > lad.clientWidth) lad.scrollLeft = today.offsetLeft - lad.offsetLeft - 8;
  }
}

// ---------- daily ----------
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
    const tx = R + R * 0.62 * Math.cos(mid), ty = R + R * 0.62 * Math.sin(mid);
    const rot = (mid * 180) / Math.PI;
    const text = p.label.length > 14 ? p.label.slice(0, 13) + "…" : p.label;
    s += `<path d="M${R},${R} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${seg > Math.PI ? 1 : 0},1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${esc(p.color)}" stroke="#14161a" stroke-width="1"/>
      <text x="${tx.toFixed(2)}" y="${ty.toFixed(2)}" transform="rotate(${rot.toFixed(1)} ${tx.toFixed(2)} ${ty.toFixed(2)})" text-anchor="middle" dominant-baseline="middle">${esc(text)}</text>`;
  });
  return `<svg id="em-wheel" viewBox="0 0 200 200" aria-hidden="true">${s}<circle cx="100" cy="100" r="14" fill="#14161a" stroke="#d4a843" stroke-width="2"/></svg>`;
}

function dailyHtml(d: J): string {
  const sp = d.spin;
  const left = (sp.free ? 1 : 0) + sp.banked;
  const canBuy = !left && sp.bought < sp.buyMax;
  return `
    <section class="em-card em-streak">
      <div><b>${d.streak ? `${d.streak}-day streak` : "Start a streak"}</b>
        <small>Best ${d.best} · ${d.claims} claimed${d.bonus > 0 ? ` · streak bonus +${pct(d.bonus)}` : ""} · miss up to ${d.graceDays} day${d.graceDays === 1 ? "" : "s"} and keep it</small></div>
      ${d.canClaim ? `<button type="button" class="gold" data-act="daily/claim">Claim day ${d.day}</button>` : `<span class="em-tag">Next in <b data-until="${esc(d.resetAt)}">${until(d.resetAt)}</b></span>`}
    </section>
    <ol class="em-ladder">${d.ladder.map((r: J) => `
      <li class="${r.done ? "done" : ""} ${r.today ? "today" : ""}">
        <small>Day ${r.day}</small><b>${esc(r.label)}</b>
        <span>${r.cash ? usd(r.cash) : ""}${r.xp ? ` · ${r.xp} XP` : ""}${r.energy ? ` · ${r.energy}⚡` : ""}${r.spins ? ` · ${r.spins} spin${r.spins > 1 ? "s" : ""}` : ""}${r.goods.length ? ` · ${r.goods.map((g: J) => `${g.qty} ${esc(g.name)}`).join(", ")}` : ""}${r.collectible ? " · collectible" : ""}</span>
        ${r.done ? '<i aria-label="claimed">✓</i>' : ""}
      </li>`).join("")}</ol>
    <h4>Daily spin</h4>
    <section class="em-card em-spin">
      <div class="em-wheel-wrap"><i class="em-pointer"></i>${wheelSvg(sp.prizes)}</div>
      <div class="em-spin-side">
        <p>${sp.free ? "Your free spin is ready." : sp.banked ? `${sp.banked} bonus spin${sp.banked > 1 ? "s" : ""} banked.` : `Free spin again in <b data-until="${esc(d.resetAt)}">${until(d.resetAt)}</b>.`}</p>
        <button type="button" class="gold" id="em-spin-btn" data-spin ${left || canBuy ? "" : "disabled"}>${left ? "Spin!" : canBuy ? `Buy a spin (${usd(sp.cost)})` : "No spins left today"}</button>
        ${!left ? `<small>${sp.bought}/${sp.buyMax} bought today</small>` : ""}
        <p id="em-prize" class="em-prize">${sp.last ? `Last: <b>${esc(sp.last.label)}</b> — ${esc((sp.last.gave || []).join(", "))}` : ""}</p>
        <details><summary>Odds</summary><ul class="em-odds">${sp.prizes.map((p: J) => `<li><i style="background:${esc(p.color)}"></i>${esc(p.label)}${p.kind === "cash" || p.kind === "jackpot" ? ` (${usd(p.value)})` : ""}<span>${(p.chance * 100).toFixed(1)}%</span></li>`).join("")}</ul></details>
      </div>
    </section>`;
}

async function spin(): Promise<void> {
  if (spinning || busy) return;
  const sp = data.spin;
  const left = (sp.free ? 1 : 0) + sp.banked;
  spinning = true;
  busy = true;
  const b = el<HTMLButtonElement>("em-spin-btn");
  if (b) b.disabled = true;
  let r: J;
  try {
    r = await Api.post<J>("/api/empire/daily/spin", { buy: !left, key: hooks.key() });
  } catch (e) {
    hooks.toast((e as Error).message, "bad");
    spinning = false;
    busy = false;
    if (b) b.disabled = false;
    return;
  }
  // land the chosen segment under the pointer at the top, after a few full turns
  const n = sp.prizes.length;
  const idx = Math.max(0, sp.prizes.findIndex((p: J) => p.code === r.prize.code));
  const segDeg = 360 / n;
  const jitter = (Math.random() - 0.5) * segDeg * 0.6;
  const target = 360 - (idx + 0.5) * segDeg + jitter;
  const base = wheelTurn - (wheelTurn % 360);
  wheelTurn = base + 360 * 5 + target;
  const w = el("em-wheel");
  if (w) {
    w.style.transition = "transform 4.2s cubic-bezier(.12,.67,.18,1)";
    w.style.transform = `rotate(${wheelTurn}deg)`;
  }
  await new Promise((res) => window.setTimeout(res, 4300));
  if (w) w.style.transition = "";
  hooks.toast(r.line, r.prize.kind === "jackpot" ? "good" : true);
  spinning = false;
  busy = false;
  data = r;
  hooks.refresh();
  draw();
  const pz = el("em-prize");
  if (pz) pz.classList.add(r.prize.kind === "jackpot" ? "jackpot" : "win");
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
function activitiesHtml(d: J): string {
  const last = d.last ? `<section class="em-card"><b>${esc(d.last.name)}</b>: ${d.last.wins ? `${d.last.wins} done` : "it went wrong"}${d.last.amount ? `, ${usd(d.last.amount)}` : ""}${d.last.found ? `, found ${esc(d.last.found)}` : ""}${d.last.jailed ? " — arrested!" : ""}</section>` : "";
  return `
    ${d.run ? `<section class="em-card em-busy"><b>${esc(d.run.name)}</b> back in <span data-until="${esc(d.run.endsAt)}">${until(d.run.endsAt)}</span></section>` : last}
    <p class="muted">Energy ${num(d.energy, 0)} · storage ${num(d.storage.used)}/${num(d.storage.max)} · stash ${usd(d.stash)}/${usd(d.stashMax)}</p>
    <ul class="em-rows">${d.activities.map((a: J) => `
      <li><div><b>${esc(a.name)}</b> <small class="em-tag">${esc(a.category)}</small>
        <small>${esc(a.description)}</small>
        <small>${a.rewardMax ? `${usd(a.rewardMin)}–${usd(a.rewardMax)} · ` : ""}${a.seconds}s · ${a.energy}⚡ · ${pct(a.success)} success · mastery ${a.mastery.level}/${a.mastery.max}${a.automation ? " · automated" : ""}</small>
        ${missing(a.missing)}${!a.nearOk ? `<small class="em-miss">Go near: ${esc(a.near.join(", "))}</small>` : ""}</div>
        <button type="button" data-act="activities/start" data-code="${esc(a.code)}" ${a.missing.length || !a.nearOk || d.run ? "disabled" : ""}>Go</button>
      </li>`).join("")}</ul>`;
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
function marketHtml(d: J): string {
  return `
    <p class="muted">${esc(d.regionName || "")} · fee ${pct(d.fee)}</p>
    <ul class="em-rows">${d.goods.map((g: J) => `
      <li><div><b>${esc(g.name)}</b> ${g.legal ? "" : '<small class="em-tag bad">illegal</small>'}
        <small>Buy ${usd(g.ask)} · sell ${usd(g.bid)} · you have ${num(g.mine)}</small></div>
        <form class="em-form em-inline" data-form="market/buy" data-good="${esc(g.code)}">
          <input name="qty" type="number" min="1" step="1" value="10" aria-label="Quantity">
          <button type="submit">Buy</button><button type="submit" name="sell" value="1" class="ghost" ${g.mine > 0 ? "" : "disabled"}>Sell</button></form></li>`).join("")}</ul>`;
}

// ---------- vehicles ----------
function vehiclesHtml(d: J): string {
  return `
    <p class="muted">${d.owned.length}/${d.slots} vehicles</p>
    <ul class="em-rows">${d.owned.map((v: J) => `<li><div><b>${esc(v.name)}</b><small>${esc(v.class)} · ${num(v.speed, 0)} km/h · cargo ${num(v.cargo, 0)} · condition ${num(v.condition, 0)}%${v.onRoute ? " · on a route" : ""}</small></div>
      ${v.condition < 90 ? `<button type="button" class="ghost" data-act="vehicles/repair" data-id="${v.id}">Repair ${usd(v.repairCost)}</button>` : ""}</li>`).join("") || "<li class='muted'>You have no vehicles.</li>"}</ul>
    <h4>Dealer</h4>
    <ul class="em-rows">${d.models.map((m: J) => `<li><div><b>${esc(m.name)}</b><small>${esc(m.description)} ${num(m.speed, 0)} km/h, cargo ${m.cargo}.</small>${missing(m.missing)}</div>
      <button type="button" data-act="vehicles/buy" data-model="${esc(m.code)}" ${m.missing.length ? "disabled" : ""}>${usd(m.price)}</button></li>`).join("")}</ul>`;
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

// ---------- bank ----------
function bankHtml(d: J): string {
  const open = d.loans.filter((l: J) => l.status === "open");
  return `
    <div class="em-grid"><div><small>Cash</small><b>${usd(d.cash)}</b></div><div><small>Bank</small><b>${usd(d.bank)}</b></div>
      <div><small>Credit score</small><b>${num(d.credit, 0)}</b></div><div><small>Can borrow</small><b>${usd(d.limit)}</b></div></div>
    <form class="em-form" data-form="bank/borrow"><input name="amount" type="number" min="100" step="100" placeholder="Amount" aria-label="Amount">
      <button type="submit">Borrow</button><small>${pct(d.rateDay)} a day, due in ${d.days} days; late ${pct(d.lateRateDay)} a day</small></form>
    <h4>Loans</h4><ul class="em-rows">${open.map((l: J) => `
      <li><div><b>${usd(l.balance)}</b> owed of ${usd(l.principal)}<small>${pct(l.rateDay)} a day · due in ${until(l.dueAt)}${l.late ? " · LATE" : ""}</small></div>
      <button type="button" data-act="bank/repay" data-id="${l.id}" data-amount="${Math.ceil(l.balance)}">Repay all</button></li>`).join("") || "<li class='muted'>No open loans.</li>"}</ul>`;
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
    ${d.here?.hood ? `<section class="em-card"><small>You are in</small><b>${esc(d.here.hood)}</b><small>${esc([d.here.street, d.here.district].filter(Boolean).join(", "))}</small>
      <small>Your influence here ${num(d.mine ?? 0, 0)} · ${d.holder?.controls ? `held by ${esc(d.holder.name)}` : d.holder ? `${esc(d.holder.name)} leads, nobody holds it` : "nobody holds it"}</small></section>` : ""}
    <p class="muted">Hold an area with ${d.controlMin} influence and ${num(d.lead, 2)}× the next group: +${pct(d.bonus)} to your businesses there.</p>
    <ul class="em-rows">${d.areas.map((a: J) => `<li><div><b>${esc(a.name || a.area)}</b><small>Influence ${num(a.points, 0)}${a.holder?.controls ? ` · held by ${esc(a.holder.name)}` : a.holder ? ` · ${esc(a.holder.name)} leads` : ""}</small></div>${a.controls ? '<span class="em-tag good">yours</span>' : ""}</li>`).join("") || "<li class='muted'>Do jobs and run businesses to build influence.</li>"}</ul>
    <h4>Organisation</h4>
    ${o.org ? `<section class="em-card"><b>[${esc(o.org.tag)}] ${esc(o.org.name)}</b><small>You are ${esc(o.org.role)} · ${o.org.members.length}/${o.maxMembers} members</small>
        <small>${o.org.members.map((m: J) => `${esc(m.username)} (${esc(m.role)})`).join(", ")}</small>
        <button type="button" class="ghost small" data-act="org/leave" data-confirm="Leave your organisation?">Leave</button></section>
        ${o.org.role !== "member" ? `<form class="em-form" data-form="org/invite"><input name="username" placeholder="Username to invite"><button type="submit">Invite</button></form>` : ""}`
      : `<form class="em-form" data-form="org/create"><input name="name" placeholder="Name" maxlength="32"><input name="tag" placeholder="TAG" maxlength="5" style="width:80px">
        <button type="submit">Found (${usd(o.cost)})</button></form>
        ${o.invites.length ? `<ul class="em-rows">${o.invites.map((i: J) => `<li><div><b>[${esc(i.tag)}] ${esc(i.name)}</b><small>invited you</small></div><button type="button" data-act="org/join" data-org="${i.org}">Join</button></li>`).join("")}</ul>` : ""}`}`;
}

// ---------- events ----------
async function onClick(e: Event): Promise<void> {
  const t = (e.target as HTMLElement).closest<HTMLButtonElement>("button");
  if (!t || (t as HTMLButtonElement).disabled) return;
  if (t.dataset.close !== undefined) {
    el("empire").hidden = true;
    window.clearInterval(timer);
    return;
  }
  if (t.dataset.tab) {
    tab = t.dataset.tab as Tab;
    data = null;
    await load();
    return;
  }
  if (t.dataset.spin !== undefined) {
    await spin();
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
#empire { position: fixed; top: 76px; left: 16px; bottom: 16px; z-index: 31; width: min(460px, calc(100vw - 32px)); display: flex; flex-direction: column;
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--r3); box-shadow: var(--shadow); overflow: hidden; }
@media (max-width: 640px) { #empire { top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: 88vh; border-radius: var(--r3) var(--r3) 0 0; } }
.em-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; border-bottom: 1px solid var(--line); }
.em-head b { font-family: var(--serif); font-size: 18px; color: var(--gold-hi); }
.em-tabs { display: flex; gap: 4px; padding: 6px 8px; overflow-x: auto; border-bottom: 1px solid var(--line); scrollbar-width: thin; flex: none; }
.em-tabs button { flex: none; padding: 5px 10px; border-radius: 99px; border: 1px solid var(--line); background: var(--surface-2); font-size: 12px; cursor: pointer; }
.em-tabs button.on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-hi); }
.em-body { flex: 1; overflow-y: auto; padding: 8px 12px 16px; overscroll-behavior: contain; font-size: 13px; }
.em-body h4 { margin: 14px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); display: flex; align-items: center; gap: 8px; }
.em-body .muted, .em-body small { color: var(--muted); }
.em-body small { display: block; font-size: 12px; line-height: 1.35; }
.em-err { color: var(--blood-hi, #cf3a30); padding: 12px; }
.em-card { display: flex; flex-direction: column; gap: 4px; padding: 10px; margin: 6px 0; border-radius: var(--r1); background: var(--surface-2); border: 1px solid var(--line); }
.em-busy { background: var(--gold-soft); border-color: var(--gold-dark); }
.em-tag { display: inline-block; padding: 1px 7px; border-radius: 99px; background: var(--surface-3); font-size: 11px; color: var(--muted); }
.em-tag.bad { color: #ff9b90; } .em-tag.good { color: #8fe0a8; }
.em-miss { color: #e7a35a !important; }
.em-rows, .em-list { list-style: none; margin: 0; padding: 0; }
.em-rows li { display: flex; align-items: center; gap: 10px; padding: 8px 0; border-bottom: 1px solid var(--line-soft); }
.em-rows li > div:first-child { flex: 1; min-width: 0; }
.em-rows li.done { opacity: .65; }
.em-rows button, .em-form button { white-space: nowrap; }
.em-btns { display: flex; flex-direction: column; gap: 4px; }
.em-list li { display: flex; justify-content: space-between; gap: 8px; padding: 4px 0; border-bottom: 1px dashed var(--line-soft); }
.em-list .pos { color: #8fe0a8; } .em-list .neg { color: #ff9b90; }
.em-notes li.unread { color: var(--gold-hi); }
.em-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin: 8px 0; }
.em-grid div { padding: 8px; border-radius: var(--r1); background: var(--surface-2); }
.em-grid b { font-size: 15px; }
.em-bar { height: 6px; border-radius: 3px; background: var(--surface-3); overflow: hidden; margin: 4px 0; }
.em-bar i { display: block; height: 100%; background: var(--gold); }
.em-rank b { font-family: var(--serif); font-size: 20px; color: var(--gold-hi); }
.em-form { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin: 6px 0; }
.em-form input, .em-form select { padding: 6px 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--surface-2); color: var(--text); min-width: 0; }
.em-form select { max-width: 100%; flex: 1 1 160px; }
.em-inline input { width: 64px; }
.have { color: #8fe0a8; } .need { opacity: .6; }
.em-streak { flex-direction: row; align-items: center; justify-content: space-between; gap: 10px; background: linear-gradient(135deg, var(--gold-soft), var(--surface-2)); border-color: var(--gold-dark); }
.em-streak b { font-family: var(--serif); font-size: 18px; color: var(--gold-hi); }
.em-ladder { list-style: none; margin: 8px 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); gap: 6px; }
.em-ladder li { position: relative; display: flex; flex-direction: column; gap: 2px; padding: 8px; border-radius: var(--r1); background: var(--surface-2); border: 1px solid var(--line); }
.em-ladder li b { font-size: 13px; }
.em-ladder li span { font-size: 11px; color: var(--muted); line-height: 1.3; }
@media (max-width: 640px) { .em-ladder { display: flex; overflow-x: auto; scroll-snap-type: x mandatory; padding-bottom: 4px; }
  .em-ladder li { flex: 0 0 116px; scroll-snap-align: start; } .em-spin { flex-direction: column; } }
.em-ladder li.today { border-color: var(--gold); box-shadow: 0 0 0 2px var(--gold-soft); }
.em-ladder li.done { opacity: .55; }
.em-ladder li i { position: absolute; top: 6px; right: 8px; color: #8fe0a8; font-style: normal; font-weight: 700; }
.em-spin { flex-direction: row; flex-wrap: wrap; align-items: center; gap: 14px; }
.em-wheel-wrap { position: relative; width: 210px; height: 210px; flex: none; margin: 0 auto; }
#em-wheel { width: 100%; height: 100%; border-radius: 50%; box-shadow: 0 0 0 4px #2a2016, 0 0 0 6px var(--gold-dark), 0 8px 24px rgba(0,0,0,.45); }
#em-wheel text { font-size: 8px; font-weight: 700; fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.45); stroke-width: 2px; }
.em-pointer { position: absolute; top: -8px; left: 50%; z-index: 2; width: 0; height: 0; transform: translateX(-50%);
  border-left: 11px solid transparent; border-right: 11px solid transparent; border-top: 20px solid var(--gold-hi, #f0c75e); filter: drop-shadow(0 2px 2px rgba(0,0,0,.5)); }
.em-spin-side { flex: 1 1 160px; display: flex; flex-direction: column; gap: 6px; }
.em-prize { min-height: 34px; }
.em-prize.win { color: #8fe0a8; } .em-prize.jackpot { color: var(--gold-hi); font-size: 15px; animation: em-pulse .6s 4; }
.em-odds { list-style: none; margin: 4px 0 0; padding: 0; font-size: 12px; }
.em-odds li { display: flex; align-items: center; gap: 6px; padding: 2px 0; }
.em-odds li i { width: 10px; height: 10px; border-radius: 2px; flex: none; }
.em-odds li span { margin-left: auto; color: var(--muted); }
.ghost.small, button.small { padding: 2px 8px; font-size: 11px; }
@media (prefers-reduced-motion: reduce) { #btn-empire b { animation: none; } }
`;
  document.head.appendChild(s);
}
