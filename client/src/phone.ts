// The phone (server: migration 031_phone.sql): an overlay drawn by the page, four of our own made-up phones from a flip
// phone to a modern smartphone, each with its own frame. Which apps work, the battery, charging, buying, repairs and
// everything the apps show come from the server; this file only draws them. Touch and mouse alike; on the two older
// phones the keypad works too (up, down, OK, back).
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { select } from "./gamemenu.js";
import type { PhoneBought, PhoneItem, PhoneModel, PhoneReply, PhoneState, PhoneStatus } from "./generated/messages.js";

export interface PhoneHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  route(dest: { lon: number; lat: number; label: string }): void;   // open the route sheet to a place
  refresh(): void;                                                   // cash changed
}

const APP_NAMES: Record<string, string> = {
  calls: "Calls", texts: "Texts", map: "Map", notes: "Notes", routes: "Routes", bank: "Bank", properties: "Properties",
  jobs: "Jobs", market: "Market", news: "News", camera: "Camera",
};
// our own little icons (24×24 strokes)
const APP_ICONS: Record<string, string> = {
  calls: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z"/>',
  texts: '<path d="M4 5h16v11H9l-5 4V5Z"/><path d="M8 9h8M8 12h5"/>',
  map: '<path d="m9 4-6 2v14l6-2 6 2 6-2V4l-6 2-6-2ZM9 4v14M15 6v14"/>',
  notes: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  routes: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h6a3 3 0 0 0 0-6h-4a3 3 0 0 1 0-6h6"/>',
  bank: '<path d="M3 9 12 4l9 5M5 10v8M9 10v8M15 10v8M19 10v8M3 20h18"/>',
  properties: '<path d="M4 21V5l8-3v19M12 9l8 3v9M2 21h20M7 8h2M7 12h2M7 16h2M15 14h2M15 18h2"/>',
  jobs: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
  market: '<path d="M3 17l5-5 4 4 8-8"/><path d="M15 8h5v5"/>',
  news: '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M7 9h10M7 13h10M7 17h6"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4V8Z"/><circle cx="12" cy="13" r="3.5"/>',
};
const APP_COLOURS: Record<string, string> = {
  calls: "#3f9a5c", texts: "#3d7fd6", map: "#c77d32", notes: "#c9a83e", routes: "#2f9aa0", bank: "#6c5bd1",
  properties: "#a8573f", jobs: "#7b8a3e", market: "#cf4f73", news: "#d9534f", camera: "#55606e",
};
const svg = (paths: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths}</svg>`;
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const money = (n: number): string => "$" + Math.round(n).toLocaleString("en-US");

interface Screen {
  kind: "home" | "app" | "call" | "compose" | "shop" | "none";
  app?: string;
  reply?: PhoneReply;
  line?: string;
  to?: PhoneItem;
}

let hooks: PhoneHooks;
let status: PhoneStatus | null = null;
let screen: Screen = { kind: "home" };
let stack: Screen[] = [];
let sel = 0;              // the highlighted row on the keypad phones
let busy = false;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function initPhone(h: PhoneHooks): void {
  hooks = h;
  injectGameStyles();
  const btn = document.createElement("button");
  btn.id = "btn-phone";
  btn.type = "button";
  btn.className = "ghost icon";
  btn.title = "Phone";
  btn.setAttribute("aria-label", "Phone");
  btn.hidden = true;
  btn.innerHTML = `${svg('<rect x="7" y="2" width="10" height="20" rx="2"/><path d="M11 18h2"/>')}<b id="phone-badge" hidden></b>`;
  btn.addEventListener("click", () => void open());
  document.body.appendChild(btn);
  const box = document.createElement("div");
  box.id = "phone";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Phone");
  box.innerHTML = `<div class="ph-stage" id="ph-stage"></div><div class="ph-under" id="ph-under"></div>`;
  box.addEventListener("pointerdown", (e) => {
    if (e.target === box) close();
  });
  document.body.appendChild(box);
  // the button shows while signed in (the stats in the top bar show then)
  const stats = document.getElementById("stats");
  const sync = (): void => {
    btn.hidden = !stats || stats.hidden || !Api.signedIn();
    if (!btn.hidden && !status) void refreshBadge();
  };
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  sync();
  window.setInterval(() => {
    if (!btn.hidden && el("phone").hidden) void refreshBadge();
  }, 60000);
  document.addEventListener("keydown", (e) => {
    if (el("phone").hidden) return;
    if (e.key === "Escape") return back();
    if (e.key === "ArrowDown") move(1);
    else if (e.key === "ArrowUp") move(-1);
    else if (e.key === "Enter") ok();
    else return;
    e.preventDefault();
  });
}

async function refreshBadge(): Promise<void> {
  try {
    status = await Api.get<PhoneStatus>("/api/phone/status");
  } catch {
    return;
  }
  const n = status.phone?.unread ?? 0;
  const b = el("phone-badge");
  b.hidden = n === 0;
  b.textContent = String(n);
}

async function open(): Promise<void> {
  el("phone").hidden = false;
  stack = [];
  screen = { kind: "home" };
  sel = 0;
  await refreshBadge();
  if (!status?.phone) screen = { kind: "none" };
  draw();
}

// for the tab bar: whether the phone is up, and putting it away
export const phoneOpen = (): boolean => !(document.getElementById("phone")?.hidden ?? true);
export function closePhone(): void {
  if (phoneOpen()) close();
}

function close(): void {
  el("phone").hidden = true;
}

function phone(): PhoneState | null {
  return status?.phone ?? null;
}

function go(s: Screen): void {
  stack.push(screen);
  screen = s;
  sel = 0;
  draw();
}

function back(): void {
  if (!stack.length) return close();
  screen = stack.pop()!;
  sel = 0;
  draw();
}

async function call<T>(path: string, body: Record<string, unknown>): Promise<T | null> {
  if (busy) return null;
  busy = true;
  try {
    return await Api.post<T>(path, { key: hooks.key(), ...body });
  } catch (err) {
    hooks.toast(err instanceof Error ? err.message : String(err), true);
    return null;
  } finally {
    busy = false;
  }
}

async function openApp(app: string, extra: Record<string, unknown> = {}, push = true): Promise<void> {
  const r = await call<PhoneReply>("/api/phone/app", { app, ...extra });
  if (!r) return;
  if (status) status.phone = r.phone;
  if (app === "camera") snap(r);
  const s: Screen = { kind: "app", app, reply: r };
  if (push) go(s);
  else {
    screen = s;
    draw();
  }
}

// ---- drawing

function draw(): void {
  const p = phone();
  const tier = p?.tier ?? 0;
  const stage = el("ph-stage");
  stage.className = `ph-stage tier${tier}`;
  stage.innerHTML = tier ? frame(tier, screenHtml(p!)) : `<div class="ph-empty">${screenHtml(null)}</div>`;
  el("ph-under").innerHTML = underHtml(p);
  wire();
}

// The four phones, drawn here: tier 1 a flip phone (open), 2 a keypad phone, 3 an early smartphone with a home button,
// 4 a modern one with thin bezels and a camera hole.
function frame(tier: number, inner: string): string {
  const name = esc(phone()?.name ?? "");
  const cracked = phone()?.state === "broken" ? '<i class="ph-crack"></i>' : "";
  const screenBox = `<div class="ph-screen">${statusBar(tier)}<div class="ph-body" id="ph-body">${inner}</div>${cracked}</div>`;
  if (tier === 1) {
    return `<div class="ph-dev flip">
      <div class="ph-lid"><i class="ph-ear"></i>${screenBox}<span class="ph-brand">${name}</span></div>
      <div class="ph-hinge"></div>
      <div class="ph-base">${keypad()}</div></div>`;
  }
  if (tier === 2) {
    return `<div class="ph-dev bar"><i class="ph-ear"></i>${screenBox}<span class="ph-brand">${name}</span>${keypad()}</div>`;
  }
  if (tier === 3) {
    return `<div class="ph-dev slab"><i class="ph-ear"></i>${screenBox}<button type="button" class="ph-homebtn" data-k="home" aria-label="Home"></button></div>`;
  }
  return `<div class="ph-dev glass"><i class="ph-hole"></i>${screenBox}<button type="button" class="ph-gesture" data-k="home" aria-label="Home"></button></div>`;
}

function keypad(): string {
  const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "*", "0", "#"];
  return `<div class="ph-softkeys">
      <button type="button" data-k="ok" class="ph-soft">Select</button>
      <div class="ph-nav"><button type="button" data-k="up" aria-label="Up">▲</button><button type="button" data-k="ok" class="ph-okk" aria-label="OK"></button><button type="button" data-k="down" aria-label="Down">▼</button></div>
      <button type="button" data-k="back" class="ph-soft">Back</button></div>
    <div class="ph-callkeys"><button type="button" data-k="ok" class="ph-green" aria-label="Call">${svg(APP_ICONS.calls!)}</button><button type="button" data-k="end" class="ph-red" aria-label="End">${svg(APP_ICONS.calls!)}</button></div>
    <div class="ph-keys">${keys.map((k) => `<button type="button" data-n="${k}">${k}</button>`).join("")}</div>`;
}

function statusBar(tier: number): string {
  const p = phone()!;
  const now = new Date();
  const time = now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const pct = Math.round(p.battery);
  const level = Math.max(0, Math.min(100, p.battery));
  return `<div class="ph-status"><span class="ph-signal">${tier <= 2 ? "▮▮▮▯" : "<i></i><i></i><i></i><i></i>"}</span>
    <span>${esc(time)}</span>
    <span class="ph-batt${level < 15 ? " low" : ""}">${p.charging ? '<b class="ph-bolt"></b>' : ""}${pct}%<i style="--lvl:${level}%"></i></span></div>`;
}

function screenHtml(p: PhoneState | null): string {
  if (!p) return shopHtml(true);
  if (p.state === "broken") return `<div class="ph-msg"><b>Smashed</b><p>Get it repaired at a phone shop.</p></div>`;
  if (p.state === "away") return `<div class="ph-msg"><b>Not on you</b><p>Your phone is not in your pockets. Pick it up again to use it.</p></div>`;
  if (p.battery <= 0) return `<div class="ph-msg dead"><i class="ph-battery-empty"></i><p>Battery empty</p></div>`;
  switch (screen.kind) {
    case "home": return homeHtml(p);
    case "shop": return shopHtml(false);
    case "call": return `<div class="ph-calling"><div class="ph-avatar">${esc((screen.to?.title ?? "?").slice(0, 1))}</div>
      <b>${esc(screen.to?.title ?? "")}</b><p>${esc(screen.line ?? "Calling…")}</p>
      ${screen.to?.value === "errand" && screen.line ? `<button type="button" class="ph-btn" data-more="${esc(screen.to.id)}">Ask for more time</button>` : ""}</div>`;
    case "compose": return composeHtml();
    case "app": return appHtml(screen.app!, screen.reply!);
    default: return "";
  }
}

function homeHtml(p: PhoneState): string {
  const apps = [...p.apps, "settings"];
  if (p.tier <= 2) {
    // a menu list, chosen with the keypad or a tap
    return `<div class="ph-title">${esc(p.name)}</div><ul class="ph-list menu">${apps.map((a, i) =>
      `<li data-app="${a}" class="${i === sel ? "on" : ""}">${a === "settings" ? "Settings" : APP_NAMES[a] ?? a}${a === "texts" && p.unread ? ` (${p.unread})` : ""}</li>`).join("")}</ul>`;
  }
  return `<div class="ph-grid">${apps.map((a) => `<button type="button" class="ph-app" data-app="${a}">
      <i style="background:${a === "settings" ? "#4a4f58" : APP_COLOURS[a] ?? "#555"}">${svg(a === "settings" ? '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M5 19l2-2M17 7l2-2"/>' : APP_ICONS[a] ?? "")}</i>
      <span>${a === "settings" ? "Settings" : APP_NAMES[a] ?? a}</span>${a === "texts" && p.unread ? `<b class="ph-dot">${p.unread}</b>` : ""}</button>`).join("")}</div>`;
}

function rows(items: PhoneItem[], empty: string, tap: string): string {
  if (!items.length) return `<p class="ph-empty-list">${esc(empty)}</p>`;
  return `<ul class="ph-list">${items.map((it, i) => `<li data-${tap}="${esc(it.id)}" data-i="${i}" class="${i === sel ? "on" : ""}">
      <div><b>${esc(it.title)}</b>${it.sub ? `<small>${esc(it.sub)}</small>` : ""}</div>${it.value && it.value !== "errand" ? `<span>${esc(it.value)}</span>` : ""}</li>`).join("")}</ul>`;
}

function appHtml(app: string, r: PhoneReply): string {
  const title = `<div class="ph-title">${esc(APP_NAMES[app] ?? app)}</div>`;
  switch (app) {
    case "calls": return title + rows(r.items, "Nobody to call", "call");
    case "texts": return title + `<button type="button" class="ph-btn" data-compose="1">New text</button>` + rows(r.items, "No texts", "none");
    case "notes": return title + `<form class="ph-note" id="ph-note"><input id="ph-note-text" maxlength="140" placeholder="A note…" autocomplete="off"><button type="submit" class="ph-btn">Add</button></form>`
      + rows(r.items, "No notes yet", "note");
    case "map": return title + `<canvas class="ph-map" id="ph-map" width="240" height="240"></canvas>` + placesLegend(r.places);
    case "routes": return title + rows(r.places.filter((p) => p.id !== "me"), "Nowhere saved yet: get a home or an errand", "place");
    case "bank": return title + `<div class="ph-big">${esc(r.line ?? "")}</div><button type="button" class="ph-btn" data-open-menu="bank">Online banking</button>` + rows(r.items, "No payments yet", "none");
    case "properties": return title + rows(r.items, "You don't own anything yet", "place");
    case "jobs": return title + rows(r.items, "No work nearby", "place");
    case "market": return title + `<button type="button" class="ph-btn" data-open-menu="market">Trade goods online</button>` + rows(r.items, "Nothing for sale nearby", "place");
    case "news": return title + rows(r.items, "No news", "none");
    case "camera": return title + gallery();
    default: return title;
  }
}

function placesLegend(places: PhoneItem[]): string {
  const me = places.find((p) => p.id === "me");
  return `<ul class="ph-list small">${places.filter((p) => p.id !== "me").map((p) =>
    `<li><div><b>${esc(p.title)}</b><small>${esc(p.sub)}</small></div><span>${me && p.lon !== null && p.lat !== null && me.lon !== null && me.lat !== null ? distance(me, p) : ""}</span></li>`).join("")}</ul>`;
}

function metres(a: PhoneItem, b: PhoneItem): [number, number] {
  const k = Math.cos(((a.lat ?? 0) * Math.PI) / 180);
  return [((b.lon ?? 0) - (a.lon ?? 0)) * 111320 * k, ((b.lat ?? 0) - (a.lat ?? 0)) * 110540];
}
function distance(a: PhoneItem, b: PhoneItem): string {
  const [dx, dy] = metres(a, b);
  const m = Math.hypot(dx, dy);
  const dirs = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
  const dir = dirs[Math.round(((Math.atan2(dx, dy) * 180) / Math.PI + 360) / 45) % 8];
  return `${m < 1000 ? Math.round(m) + " m" : (m / 1000).toFixed(1) + " km"} ${dir}`;
}

// The map app: you in the middle, home and the errand around you, to scale, north up (our own simple drawing).
function drawMap(r: PhoneReply): void {
  const c = el<HTMLCanvasElement>("ph-map");
  if (!c) return;
  const g = c.getContext("2d")!;
  const W = c.width, H = c.height;
  const tier = phone()?.tier ?? 2;
  g.fillStyle = tier <= 2 ? "#a9b98a" : "#1c2129";
  g.fillRect(0, 0, W, H);
  g.strokeStyle = tier <= 2 ? "rgba(40,60,30,.25)" : "rgba(255,255,255,.07)";
  for (let i = 0; i <= W; i += 24) {
    g.beginPath(); g.moveTo(i, 0); g.lineTo(i, H); g.stroke();
    g.beginPath(); g.moveTo(0, i); g.lineTo(W, i); g.stroke();
  }
  const me = r.places.find((p) => p.id === "me");
  const others = r.places.filter((p) => p.id !== "me" && p.lon !== null);
  const far = Math.max(150, ...others.map((p) => (me ? Math.hypot(...metres(me, p)) : 0)));
  const scale = (W / 2 - 22) / far;
  const ink = tier <= 2 ? "#26331c" : "#e8e2d4";
  g.font = "bold 11px system-ui, sans-serif";
  g.textAlign = "center";
  for (const p of others) {
    const [dx, dy] = me ? metres(me, p) : [0, 0];
    const x = W / 2 + dx * scale, y = H / 2 - dy * scale;
    g.fillStyle = p.id === "home" ? "#d4a843" : "#cf4f73";
    g.beginPath(); g.arc(x, y, 6, 0, Math.PI * 2); g.fill();
    g.fillStyle = ink;
    g.fillText(p.title, x, y - 10);
  }
  g.fillStyle = "#3d8fd6";
  g.beginPath(); g.arc(W / 2, H / 2, 7, 0, Math.PI * 2); g.fill();
  g.strokeStyle = "#fff"; g.lineWidth = 2; g.stroke();
  g.fillStyle = ink;
  g.fillText("N", W / 2, 12);
  g.textAlign = "left";
  g.fillText(far < 1000 ? `${Math.round(far)} m` : `${(far / 1000).toFixed(1)} km`, 6, H - 6);
}

// The camera: a picture of the game's own map where you stand (no photos of real places), kept in this browser.
const GALLERY = "openwar.photos";
function photos(): string[] {
  try {
    return JSON.parse(localStorage.getItem(GALLERY) ?? "[]") as string[];
  } catch {
    return [];
  }
}
function snap(r: PhoneReply): void {
  const src = document.querySelector<HTMLCanvasElement>("canvas");
  if (!src || !r.line) return;
  const c = document.createElement("canvas");
  c.width = 180;
  c.height = 240;
  const g = c.getContext("2d")!;
  const w = src.width, h = src.height, cw = Math.min(w, (h * 3) / 4);
  g.drawImage(src, (w - cw) / 2, 0, cw, h, 0, 0, c.width, c.height);
  try {
    const list = [c.toDataURL("image/jpeg", 0.7), ...photos()].slice(0, 9);
    localStorage.setItem(GALLERY, JSON.stringify(list));
  } catch {
    // private mode: the picture is shown once and not kept
  }
}
function gallery(): string {
  const list = photos();
  return `<button type="button" class="ph-btn" data-shoot="1">Take a picture</button>
    <div class="ph-photos">${list.map((p) => `<img alt="" src="${p}">`).join("") || '<p class="ph-empty-list">No pictures yet</p>'}</div>`;
}

function composeHtml(): string {
  const people = (screen.reply?.items ?? []).filter((x) => x.id !== "police" && x.id !== "taxi");
  if (!people.length) return `<div class="ph-title">New text</div><p class="ph-empty-list">You don't know anyone to text yet. Talk to people on the street.</p>`;
  return `<div class="ph-title">New text</div><ul class="ph-list">${people.map((x) => `<li class="ph-to"><div><b>${esc(x.title)}</b></div>
    <span class="ph-says">${["hi", "omw", "thanks"].map((s) => `<button type="button" data-say="${s}" data-to="${esc(x.id)}">${s === "hi" ? "Hi!" : s === "omw" ? "On my way" : "Thanks"}</button>`).join("")}</span></li>`).join("")}</ul>`;
}

function shopHtml(none: boolean): string {
  const p = phone();
  const models = status?.models ?? [];
  const gone = none && status?.gone ? `<p class="ph-gone">${esc(status.gone)} You need a new phone.</p>` : "";
  return `${none ? `<div class="ph-title">No phone</div>${gone}<p class="ph-help">Buy one at a phone shop (the places button finds one): walk there, then choose here.</p>` : `<div class="ph-title">Upgrade</div><p class="ph-help">At a phone shop. Your phone is taken in part exchange.</p>`}
    <ul class="ph-models">${models.map((m) => modelHtml(m, p)).join("")}</ul>`;
}

function modelHtml(m: PhoneModel, p: PhoneState | null): string {
  const mine = p && p.tier === m.tier;
  return `<li class="tier${m.tier}"><i class="ph-mini tier${m.tier}"></i><div><b>${esc(m.name)}</b><small>${esc(m.blurb)}</small>
    <small>${m.apps.map((a) => APP_NAMES[a] ?? a).join(" · ")} · battery ${m.hours} h</small></div>
    ${mine ? '<span class="ph-have">Yours</span>' : `<button type="button" class="ph-btn gold" data-buy="${m.tier}">${money(m.price)}</button>`}</li>`;
}

function underHtml(p: PhoneState | null): string {
  if (!p) return `<button type="button" class="ghost" data-k="close">Close</button>`;
  const left = `${p.charging ? "Charging" : "Battery"} ${Math.round(p.battery)}% · condition ${p.condition}%`;
  const charge = p.charging ? `<button type="button" class="ghost small" data-k="unplug">Unplug</button>`
    : `<button type="button" class="ghost small" data-k="charge">Charge here</button>`;
  const fix = p.condition < 100 ? `<button type="button" class="ghost small" data-k="repair">Repair</button>` : "";
  return `<span class="ph-info">${esc(p.number)} · ${esc(left)}</span>
    <div>${charge}${fix}<button type="button" class="ghost small" data-k="shop">Upgrade</button><button type="button" class="ghost small" data-k="close">Close</button></div>`;
}

// ---- input

function rowsOnScreen(): HTMLElement[] {
  return Array.from(el("ph-stage").querySelectorAll<HTMLElement>(".ph-list li"));
}
function move(d: number): void {
  const list = rowsOnScreen();
  if (!list.length) return;
  sel = (sel + d + list.length) % list.length;
  list.forEach((li, i) => li.classList.toggle("on", i === sel));
  list[sel]?.scrollIntoView({ block: "nearest" });
}
function ok(): void {
  rowsOnScreen()[sel]?.click();
}

function wire(): void {
  const stage = el("ph-stage"), under = el("ph-under");
  for (const b of [...stage.querySelectorAll<HTMLElement>("[data-k]"), ...under.querySelectorAll<HTMLElement>("[data-k]")]) {
    b.addEventListener("click", () => void key(b.dataset.k!));
  }
  for (const b of stage.querySelectorAll<HTMLElement>("[data-app]")) {
    b.addEventListener("click", () => {
      const a = b.dataset.app!;
      if (a === "settings") return go({ kind: "shop" });
      void openApp(a);
    });
  }
  // online banking and trading (server 058) happen in the game menu's Bank and Market
  for (const b of stage.querySelectorAll<HTMLElement>("[data-open-menu]")) {
    b.addEventListener("click", () => { close(); select(b.dataset.openMenu!); });
  }
  for (const li of stage.querySelectorAll<HTMLElement>("[data-call]")) {
    li.addEventListener("click", () => void dial(screen.reply!.items[Number(li.dataset.i)]!));
  }
  for (const li of stage.querySelectorAll<HTMLElement>("[data-place]")) {
    li.addEventListener("click", () => {
      const list = screen.app === "routes" ? screen.reply!.places.filter((p) => p.id !== "me") : screen.reply!.items;
      const it = list[Number(li.dataset.i)];
      if (!it || it.lon === null || it.lat === null) return;
      close();
      hooks.route({ lon: it.lon, lat: it.lat, label: it.title });
    });
  }
  for (const li of stage.querySelectorAll<HTMLElement>("[data-note]")) {
    li.addEventListener("click", () => void openApp("notes", { do: "delete", id: Number(li.dataset.note) }, false));
    li.title = "Tap to delete";
  }
  stage.querySelector<HTMLElement>("[data-compose]")?.addEventListener("click", () => void compose());
  for (const b of stage.querySelectorAll<HTMLElement>("[data-say]")) {
    b.addEventListener("click", async () => {
      screen = stack.pop() ?? { kind: "home" };
      await openApp("texts", { do: "send", to: b.dataset.to, say: b.dataset.say }, false);
    });
  }
  stage.querySelector<HTMLElement>("[data-more]")?.addEventListener("click", async (e) => {
    const r = await call<PhoneReply>("/api/phone/app", { app: "calls", do: "more_time", to: (e.currentTarget as HTMLElement).dataset.more });
    if (r) {
      screen = { ...screen, line: r.line ?? "" };
      if (status) status.phone = r.phone;
      draw();
      hooks.refresh();
    }
  });
  stage.querySelector<HTMLElement>("[data-shoot]")?.addEventListener("click", () => void openApp("camera", {}, false));
  for (const b of stage.querySelectorAll<HTMLElement>("[data-buy]")) {
    b.addEventListener("click", () => void buy(Number(b.dataset.buy)));
  }
  const form = el<HTMLFormElement>("ph-note");
  form?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = el<HTMLInputElement>("ph-note-text").value.trim();
    if (text) void openApp("notes", { do: "add", text }, false);
  });
  if (screen.kind === "app" && screen.app === "map" && screen.reply) drawMap(screen.reply);
  for (const n of stage.querySelectorAll<HTMLElement>("[data-n]")) n.addEventListener("click", () => n.classList.add("hit"));
}

async function key(k: string): Promise<void> {
  if (k === "close") return close();
  if (k === "up") return move(-1);
  if (k === "down") return move(1);
  if (k === "ok") return ok();
  if (k === "back") return back();
  if (k === "end" || k === "home") {
    stack = [];
    screen = { kind: "home" };
    sel = 0;
    return draw();
  }
  if (k === "shop") return go({ kind: "shop" });
  if (k === "charge" || k === "unplug" || k === "repair") {
    const r = await call<{ phone?: PhoneState } & Partial<PhoneStatus> & Partial<PhoneBought>>(`/api/phone/${k}`, {});
    if (!r) return;
    if (r.phone !== undefined && status) status.phone = r.phone;
    hooks.toast(k === "charge" ? "On the charger. Don't walk off with it." : k === "unplug" ? "Unplugged." : `Repaired for ${money(r.paid ?? 0)}.`, "good");
    if (k === "repair") hooks.refresh();
    draw();
  }
}

async function dial(to: PhoneItem): Promise<void> {
  go({ kind: "call", to });
  await new Promise((r) => setTimeout(r, 700));
  const r = await call<PhoneReply>("/api/phone/app", { app: "calls", do: "call", to: to.id });
  if (!r) return back();
  if (status) status.phone = r.phone;
  screen = { ...screen, line: r.line ?? "" };
  draw();
}

async function compose(): Promise<void> {
  const r = await call<PhoneReply>("/api/phone/app", { app: "calls" });
  if (!r) return;
  go({ kind: "compose", reply: r });
}

async function buy(tier: number): Promise<void> {
  const r = await call<PhoneBought>("/api/phone/buy", { tier });
  if (!r) return;
  hooks.toast(`New phone: ${r.phone.name} for ${money(r.paid)}${r.credit ? ` (${money(r.credit)} off for your old one)` : ""}.`, "good");
  hooks.refresh();
  await refreshBadge();
  stack = [];
  screen = { kind: "home" };
  draw();
}
