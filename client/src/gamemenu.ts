// The game menu (owner: "i want inventory, character & training and that empire screen to be all one UI with different
// tabs and good navigation"): one centred window over the map, a sidebar of sections grouped with icons on the left
// (a strip of tabs along the top on a phone), a header with the player's money and rank, and the section's own screen
// in the middle. The sections keep their own code and their own root element (#inv, #training, #empire): this file
// only hosts them. A section is showing when its root is not hidden; the window is open while one of them is, so a
// module that opens or closes its root (the I key, a shop on the map, its own close button) opens or closes the window.
import { openSettings } from "./settingspanel.js";
const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

// our own small line icons, 24 x 24
const ICONS: Record<string, string> = {
  inventory: "M7 8V6a5 5 0 0 1 10 0v2M4 8h16l-1 13H5zM9 12h6",
  training: "M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12",
  daily: "M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7c-2-4-6-4-6-1s6 1 6 1zm0 0c2-4 6-4 6-1s-6 1-6 1z",
  overview: "M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6",
  goals: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z",
  activities: "M4 7h16v12H4zM9 7V5h6v2M4 12h16",
  staff: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14c2 .8 3 2.8 3 6",
  businesses: "M3 9l2-5h14l2 5M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM5 13v8h14v-8M10 21v-5h4v5",
  vehicles: "M3 16v-4l2-5h11l4 5h1v4zM3 12h18M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  crafting: "M14 4l6 6-3 3-6-6zM11 7L4 14v6h6l7-7M8 16l-2 2",
  franchise: "M4 20V8l4-3 4 3v12M12 20V11l4-3 4 3v9M2 20h20M7 11h2M7 15h2M15 14h2",
  market: "M4 19V5M4 19h16M7 15l4-4 3 3 5-6",
  bank: "M3 10l9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18",
  stocks: "M3 3v18h18M7 14l3-3 3 2 5-6M15 7h3v3",
  contracts: "M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5",
  property: "M4 21V10l8-6 8 6v11zM9 21v-7h6v7M12 4v3",
  research: "M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7.5 14h9",
  hq: "M4 21V6l8-3 8 3v15M9 21v-5h6v5M8 9h2M14 9h2M8 13h2M14 13h2",
  territory: "M4 5l5-2 6 2 5-2v16l-5 2-6-2-5 2zM9 3v16M15 5v16",
  alliances: "M8 12l3 3 5-5M3 12l4-4 3 1 2-2 3 1 6 4-4 5-3-2-2 2-3-1z",
  friends: "M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6",
  party: "M8 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM16 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM2 19a6 6 0 0 1 12 0M10 19a6 6 0 0 1 12 0",
  guard: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1",
  mod: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM12 8v5M12 16h.01",
  fight: "M14.5 3.5l6 6-9 9-2.5-.5-.5-2.5 9-9M5 16l3 3M3 21l3-3M9.5 14.5l-3-3",
  extract: "M7 7a5 5 0 0 1 10 0v13H7zM9 12h6v4H9zM10 4V3h4v1",
  casino: "M5 4h10l4 4v12H5zM9 10l3-3 3 3-3 5zM8 17h8",
  zombies: "M8 4h8l1 5-2 2v3l2 6H7l2-6v-3L7 9zM10 8h.01M14 8h.01M10 11h4",
  duel: "M5 19l9-9M14 10l2-6 4 4-6 2M19 19l-9-9M10 10L8 4 4 8l6 2M4 20l2-2M20 20l-2-2",
};

// a section's icon (the tab bar's More sheet draws the same ones)
export const navIcon = (id: string): string => svg(ICONS[id] ?? "");

export interface NavItem { id: string; label: string; group: string }
// the sidebar, in order: what the player is, then the empire grouped by what it is for
export const NAV: NavItem[] = [
  { id: "inventory", label: "Inventory", group: "Character" },
  { id: "training", label: "Training", group: "Character" },
  { id: "fight", label: "Demo fight", group: "Character" },   // the tactical battle's test page (client/battle.html)
  { id: "extract", label: "Extraction", group: "Character" },  // the real-time raid scene; its lobby picks the map and who you raid with (client/extraction.html)
  { id: "zombies", label: "Zombie mode", group: "Character" },  // endless waves; its lobby picks the map, survival or practice, solo or co-op (client/zombies.html)
  { id: "duel", label: "Duel a friend", group: "Character" },
  { id: "casino", label: "Casino", group: "Character" },   // every casino game: blackjack (097-099) and roulette (100), in client/casino.html   // a private PvP yard with a link to share (extraction.html?duel=…)
  { id: "daily", label: "Daily rewards", group: "Empire" },
  { id: "overview", label: "Overview", group: "Empire" },
  { id: "goals", label: "Goals", group: "Empire" },
  { id: "activities", label: "Jobs", group: "Operations" },
  { id: "staff", label: "Staff", group: "Operations" },
  { id: "businesses", label: "Business", group: "Operations" },
  { id: "vehicles", label: "Vehicles", group: "Operations" },
  { id: "crafting", label: "Crafting", group: "Operations" },
  { id: "franchise", label: "Franchise", group: "Operations" },
  { id: "market", label: "Market", group: "Money" },
  { id: "bank", label: "Bank", group: "Money" },
  { id: "stocks", label: "Stocks", group: "Money" },
  { id: "contracts", label: "Contracts", group: "Money" },
  { id: "property", label: "Property", group: "Assets" },
  { id: "research", label: "Research", group: "Assets" },
  { id: "hq", label: "Headquarters", group: "Assets" },
  { id: "territory", label: "Turf", group: "Power" },
  { id: "alliances", label: "Diplomacy", group: "Power" },
  { id: "friends", label: "Friends", group: "Social" },
  { id: "party", label: "Party", group: "Social" },
  { id: "settings", label: "Settings", group: "Social" },   // the frame rate and other settings (settingspanel.ts)
  { id: "mod", label: "Staff panel", group: "Admin" },     // staff only: owner, admins and mods (body.is-staff; client/src/staffpanel.ts, migration 104)
  { id: "guard", label: "Anti-cheat", group: "Admin" },   // admins only (body.is-admin; client/src/guard.ts)
];
const SUB: Record<string, string> = {
  casino: "Walk the casino floor: roulette, blackjack (alone or at a shared table) and the daily prize wheel", extract: "Real time: pick a map and your squad, grab what you can, get out before the clock runs out", zombies: "Endless zombie waves: pick a map, survival or practice, solo or with friends", duel: "Fists only, nothing at stake: send a friend the link and knock each other out", fight: "A turn-based street fight against an NPC: lose or give up and you lose some cash", inventory: "What you carry and wear", training: "Your stats and where to train", daily: "Come back every day: rewards (your free spin is on the casino's prize wheel)",
  overview: "Your empire at a glance", goals: "Objectives, ranks, achievements and collections", activities: "Jobs you can do now",
  staff: "Who works for you", businesses: "Your businesses", vehicles: "Your vehicles and the dealer", crafting: "Make goods from goods",
  franchise: "Your brand and others' franchises", market: "Buy and sell goods", bank: "Loans and credit", stocks: "Shares whose prices change every day", contracts: "Jobs from your contacts",
  property: "Tenants, auctions and insurance", research: "Research, courses and licences", hq: "Your headquarters",
  territory: "Influence and your organisation", alliances: "Pacts between organisations",
  friends: "Add friends, see who is online and message them", party: "Play together: meet up, chat, share and earn more",
  guard: "Players by risk, reports, bans and appeals",
  settings: "Frame rate, your account, sign out",
  mod: "Find players, warn, mute, kick and ban, the reports queue, the staff log and the team",
};

interface Root { el: HTMLElement; close: () => void; section: () => string }
const roots: Root[] = [];
const pickers = new Map<string, () => void>();
const openers: Array<() => void> = [];
let win: HTMLElement | null = null;
let active = "";

const $ = (sel: string): HTMLElement | null => win?.querySelector<HTMLElement>(sel) ?? null;

function build(): HTMLElement {
  if (win) return win;
  const gm = document.createElement("div");
  gm.id = "gm";
  gm.hidden = true;
  let group = "";
  const nav = NAV.map((n) => {
    const head = n.group !== group ? `${group ? "</div>" : ""}<div class="gm-group" data-group="${n.group}"><h5>${n.group}</h5>` : "";
    group = n.group;
    return `${head}<button type="button" data-tab="${n.id}" title="${n.label}">${svg(ICONS[n.id] ?? "")}<span>${n.label}</span><b class="gm-dot" hidden></b></button>`;
  }).join("") + "</div>";
  gm.innerHTML = `<div class="gm-shade" data-gm-close></div>
    <div class="gm-win" role="dialog" aria-modal="true" aria-labelledby="gm-title">
      <aside class="gm-side"><div class="gm-brand"><span>Open<b>District</b></span><button type="button" class="gm-fold" id="gm-fold" aria-label="Fold the sidebar" title="Fold the sidebar">${svg("M15 6l-6 6 6 6")}</button></div><nav class="gm-nav" aria-label="Sections">${nav}</nav></aside>
      <div class="gm-main">
        <header class="gm-top"><div class="gm-titles"><h2 id="gm-title"></h2><small id="gm-sub"></small></div>
          <div class="gm-stats" id="gm-stats"></div>
          <button type="button" class="gm-x" id="gm-close" data-gm-close aria-label="Close" title="Close (Esc)">${svg("M6 6l12 12M18 6L6 18")}</button></header>
        <div class="gm-content" id="gm-content"></div>
      </div>
    </div>`;
  document.body.appendChild(gm);
  win = gm;
  // the sidebar folds to its icons (owner: "make the side bar foldable"); remembered in this browser
  const winEl = gm.querySelector<HTMLElement>(".gm-win")!;
  const fold = (on: boolean): void => {
    winEl.classList.toggle("folded", on);
    const fb = gm.querySelector<HTMLElement>("#gm-fold")!;
    fb.setAttribute("aria-label", on ? "Open the sidebar" : "Fold the sidebar"); fb.title = on ? "Open the sidebar" : "Fold the sidebar";
    try { localStorage.setItem("od.gm.folded", on ? "1" : "0"); } catch { /* not remembered */ }
  };
  try { if (localStorage.getItem("od.gm.folded") === "1") fold(true); } catch { /* open */ }
  gm.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("#gm-fold")) { fold(!winEl.classList.contains("folded")); return; }
    if (t.closest("[data-gm-close]")) {
      closeMenu();
      return;
    }
    const b = t.closest<HTMLButtonElement>(".gm-nav [data-tab]");
    if (b) select(b.dataset.tab!);
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !gm.hidden && !document.querySelector("dialog[open]")) closeMenu();
  });
  injectStyles();
  return gm;
}

// a section's root, moved into the window; `section` says which sidebar entry it is showing
export function hostRoot(el: HTMLElement, close: () => void, section: () => string): void {
  const gm = build();
  gm.querySelector("#gm-content")!.appendChild(el);
  const r: Root = { el, close, section };
  roots.push(r);
  new MutationObserver(() => sync(r)).observe(el, { attributes: true, attributeFilter: ["hidden"] });
  sync(r);
}

// what a sidebar entry does when picked (open that screen)
export function onPick(id: string, f: () => void): void {
  build();
  pickers.set(id, f);
}
// called whenever the window opens
export function onOpen(f: () => void): void {
  openers.push(f);
}

export function select(id: string): void {
  // the demo fight is a page of its own (client/battle.html, client/src/combat): it fights as this character, read only
  if (id === "fight") { location.href = new URL("battle.html", document.baseURI).href; return; }
  if (id === "extract") { location.href = new URL("extraction.html", document.baseURI).href; return; }
  if (id === "zombies") { location.href = new URL("zombies.html", document.baseURI).href; return; }
  if (id === "casino") { location.href = new URL("casino.html", document.baseURI).href; return; }
  if (id === "settings") { closeMenu(); openSettings(); return; }
  if (id === "duel") { location.href = new URL(`extraction.html?duel=${Math.random().toString(36).slice(2, 8)}`, document.baseURI).href; return; }
  if (id === active && !win?.hidden) return;
  pickers.get(id)?.();
}

export function isOpen(): boolean {
  return !!win && !win.hidden;
}

export function closeMenu(): void {
  for (const r of roots) if (!r.el.hidden) r.close();
  if (win) win.hidden = true;
}

// the sidebar marks the entry showing; the title follows it
export function setActive(id: string): void {
  if (!win) return;
  active = id;
  win.dataset.section = id;
  win.querySelectorAll<HTMLElement>(".gm-nav [data-tab]").forEach((b) => {
    const on = b.dataset.tab === id;
    b.classList.toggle("on", on);
    if (on) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  });
  const n = NAV.find((x) => x.id === id);
  $("#gm-title")!.textContent = n?.label ?? "";
  $("#gm-sub")!.textContent = SUB[id] ?? "";
  // on a phone the tab strip scrolls: keep the picked one in view
  const b = win.querySelector<HTMLElement>(`.gm-nav [data-tab="${id}"]`);
  const nav = win.querySelector<HTMLElement>(".gm-nav");
  if (b && nav && nav.scrollWidth > nav.clientWidth + 2) nav.scrollTo({ left: b.offsetLeft - nav.clientWidth / 2 + b.offsetWidth / 2 });
}

export function setBadge(id: string, on: boolean): void {
  const d = win?.querySelector<HTMLElement>(`.gm-nav [data-tab="${id}"] .gm-dot`);
  if (d) d.hidden = !on;
}

// the header's numbers (money, rank): small chips, each updated in place
export function setStats(items: Array<{ key: string; label: string; value: string; tone?: string }>): void {
  const box = $("#gm-stats");
  if (!box) return;
  for (const it of items) {
    let c = box.querySelector<HTMLElement>(`[data-stat="${it.key}"]`);
    if (!c) {
      c = document.createElement("div");
      c.className = "gm-chip";
      c.dataset.stat = it.key;
      c.innerHTML = `<small></small><b></b>`;
      box.appendChild(c);
    }
    c.querySelector("small")!.textContent = it.label;
    const v = c.querySelector("b")!;
    if (v.textContent !== it.value) v.textContent = it.value;
    c.dataset.tone = it.tone ?? "";
  }
}

// one root showing: the window opens on it and the other sections close
function sync(r: Root): void {
  if (!win) return;
  if (!r.el.hidden) {
    for (const o of roots) if (o !== r && !o.el.hidden) o.close();
    const was = win.hidden;
    win.hidden = false;
    setActive(r.section());
    if (was) openers.forEach((f) => f());
  } else if (roots.every((o) => o.el.hidden)) {
    win.hidden = true;
  }
}

function injectStyles(): void {
  if (document.getElementById("gm-styles")) return;
  const s = document.createElement("style");
  s.id = "gm-styles";
  s.textContent = `
#gm { position: fixed; inset: 0; z-index: 30; }
#gm[hidden] { display: none; }
body:has(#gm:not([hidden])) #hotbar { z-index: 31; }   /* the bar stays usable over the menu: drag between it and the inventory */
#gm .gm-shade { position: absolute; inset: 0; background: rgba(6, 7, 9, 0.66); animation: gmFade .16s ease-out; }
#gm .gm-win { position: absolute; left: 50%; top: 56px; bottom: 96px; transform: translateX(-50%); width: min(1400px, calc(100vw - 32px));
  display: grid; grid-template-columns: 232px minmax(0, 1fr); border-radius: var(--r3); overflow: hidden;
  background: linear-gradient(180deg, rgba(24, 26, 32, .985), rgba(16, 18, 22, .985)); border: 1px solid #3a3226;
  box-shadow: 0 0 0 1px rgba(0,0,0,.6), 0 30px 80px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.04); animation: gmIn .18s ease-out; }
@keyframes gmFade { from { opacity: 0; } }
@keyframes gmIn { from { opacity: 0; transform: translateX(-50%) translateY(10px) scale(.985); } }
#gm .gm-side { display: flex; flex-direction: column; min-height: 0; background: linear-gradient(180deg, #15171c, #101216); border-right: 1px solid #2d2a24; }
#gm .gm-brand { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 14px 10px 6px 20px; font-family: var(--serif); font-size: 17px; letter-spacing: 3px; text-transform: uppercase; color: var(--text); white-space: nowrap; }
#gm .gm-fold { flex: none; width: 30px; height: 30px; padding: 0; display: grid; place-items: center; border-radius: 8px; border: 1px solid transparent; background: none; color: var(--muted); cursor: pointer; }
#gm .gm-fold:hover { background: rgba(255,255,255,.06); color: var(--text); } #gm .gm-fold svg { width: 18px; height: 18px; transition: transform .2s; }
/* folded: only the icons (their names on hover) */
#gm .gm-win { transition: grid-template-columns .2s; }
#gm .gm-win.folded { grid-template-columns: 64px minmax(0, 1fr); }
#gm .gm-win.folded .gm-brand { padding: 14px 0 6px; justify-content: center; } #gm .gm-win.folded .gm-brand > span { display: none; }
#gm .gm-win.folded .gm-fold svg { transform: rotate(180deg); }
#gm .gm-win.folded .gm-nav { padding: 4px 8px 16px; } #gm .gm-win.folded .gm-group h5 { height: 1px; margin: 10px 8px; overflow: hidden; color: transparent; background: rgba(255,255,255,.08); }
#gm .gm-win.folded .gm-nav button { justify-content: center; padding: 8px 0; } #gm .gm-win.folded .gm-nav button span { display: none; }
#gm .gm-win.folded .gm-nav button.on::before { left: -8px; } #gm .gm-win.folded .gm-dot { position: absolute; top: 5px; right: 8px; }
#gm .gm-brand b { color: var(--gold); font-weight: 400; }
#gm .gm-nav { flex: 1; overflow-y: auto; padding: 4px 10px 16px; scrollbar-width: none; overscroll-behavior: contain; }   /* (no scrollbar showing: owner) */
#gm .gm-nav::-webkit-scrollbar { display: none; }
#gm .gm-group h5 { margin: 12px 10px 3px; font-size: 10.5px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: var(--faint); }
#gm .gm-nav button { position: relative; display: flex; align-items: center; gap: 11px; width: 100%; padding: 7px 10px; margin: 0; border: 0;
  border-radius: 9px; background: none; color: var(--muted); font: inherit; font-size: 13.5px; font-weight: 500; text-align: left; cursor: pointer; }
#gm .gm-nav button svg { width: 19px; height: 19px; flex: none; opacity: .85; }
#gm .gm-nav button:hover { background: rgba(255,255,255,.04); color: var(--text); }
#gm .gm-nav button.on { background: linear-gradient(90deg, rgba(212,168,67,.2), rgba(212,168,67,.05)); color: var(--gold-hi); }
#gm .gm-nav button.on::before { content: ""; position: absolute; left: -10px; top: 7px; bottom: 7px; width: 3px; border-radius: 0 3px 3px 0; background: var(--gold); }
#gm .gm-nav button.on svg { opacity: 1; }
#gm .gm-nav button:focus-visible { outline: 2px solid var(--gold); outline-offset: -2px; }
#gm .gm-dot { position: absolute; right: 10px; top: 50%; width: 8px; height: 8px; margin-top: -4px; border-radius: 50%; background: var(--blood-hi);
  box-shadow: 0 0 0 3px rgba(207,58,48,.25); }
#gm .gm-main { display: flex; flex-direction: column; min-width: 0; min-height: 0; }
#gm .gm-top { display: flex; align-items: center; gap: 16px; padding: 14px 18px 14px 26px; border-bottom: 1px solid #2d2a24;
  background: linear-gradient(180deg, rgba(212,168,67,.07), transparent); }
#gm .gm-titles { flex: 1; min-width: 0; }
#gm .gm-titles h2 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 26px; line-height: 1.1; color: var(--gold-hi); }
#gm .gm-titles small { display: block; margin-top: 2px; color: var(--muted); font-size: 12.5px; }
#gm .gm-stats { display: flex; gap: 8px; }
#gm .gm-chip { display: flex; flex-direction: column; min-width: 92px; padding: 6px 12px; border-radius: 10px; background: rgba(0,0,0,.28); border: 1px solid var(--line); }
#gm .gm-chip small { font-size: 10px; letter-spacing: 1.2px; text-transform: uppercase; color: var(--faint); }
#gm .gm-chip b { font-size: 15px; font-variant-numeric: tabular-nums; color: var(--text); white-space: nowrap; }
#gm .gm-chip[data-tone=gold] b { color: var(--gold-hi); }
#gm .gm-chip[data-tone=good] b { color: var(--green-text); }
#gm .gm-x { flex: none; width: 40px; height: 40px; display: grid; place-items: center; padding: 0; border-radius: 10px; border: 1px solid var(--line);
  background: rgba(0,0,0,.25); color: var(--muted); cursor: pointer; }
#gm .gm-x:hover { color: var(--text); border-color: var(--gold-dark); }
#gm .gm-x svg { width: 18px; height: 18px; }
#gm .gm-content { position: relative; flex: 1; min-height: 0; overflow: hidden; display: flex; flex-direction: column; }
#gm .gm-content > [hidden] { display: none !important; }
/* the hosted screens fill the content area (their own fixed placement is for when they stand alone) */
#gm .gm-content > #inv, #gm .gm-content > #training, #gm .gm-content > #empire { position: static; inset: auto; transform: none; width: auto; height: auto;
  max-height: none; flex: 1; min-height: 0; margin: 0; border: 0; border-radius: 0; box-shadow: none; background: none; animation: none; }
#gm .gm-content > #inv { overflow-y: auto; padding: 16px 26px 20px; overscroll-behavior: contain; }
#gm #inv .inv-head h2 { display: none; }
#gm #inv #inv-close { display: none; }   /* the menu has its own close */
/* the ground: its own panel beside the inventory, inside the window (a bar under it on a phone) */
#gm .gm-content:has(> #inv-ground:not([hidden])) { flex-direction: row; }
#gm .gm-content > #inv-ground { position: static; transform: none; flex: none; width: 330px; max-height: calc(100% - 32px); margin: 16px 18px 16px 0;
  align-self: flex-start; background: rgba(255, 255, 255, 0.04); box-shadow: none; }
#gm .gm-content > #inv-ground.min { width: 104px; }
#gm .gm-content > #inv[hidden] + #inv-ground { display: none; }
#gm #training .tr-head { padding: 14px 26px; }
#gm #training .tr-head [data-close] { display: none; }
#gm #training .tr-body { padding: 4px 26px 20px; }
#gm #training .tr-stats { grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 10px 22px; }
#gm #training .tr-place { padding: 10px 0; }
/* toasts and the hotbar stay on top: things are dragged between the bar and the inventory */
body:has(#gm:not([hidden])) #toasts { z-index: 36; }
body:has(#gm:not([hidden])) #hotbar { z-index: 34; }
body:has(#gm:not([hidden]):not([data-section=inventory])) #hotbar { display: none; }
@media (max-width: 1100px) { #gm .gm-win { width: calc(100vw - 24px); grid-template-columns: 196px minmax(0, 1fr); } #gm .gm-chip { min-width: 0; } }
@media (max-width: 860px) { #gm .gm-stats [data-stat=rank] { display: none; } }
/* a phone: the whole screen, a strip of tabs under the header */
@media (max-width: 640px) {
  #gm .gm-win { inset: 0; top: 0; bottom: 0; left: 0; transform: none; width: 100%; border-radius: 0; border: 0; grid-template-columns: 1fr;
    grid-template-rows: auto minmax(0, 1fr); animation: gmUp .2s ease-out; }
  @keyframes gmUp { from { transform: translateY(16px); opacity: 0; } }
  #gm .gm-win { display: flex; flex-direction: column; }
  #gm .gm-main { display: contents; }
  #gm .gm-top { order: 0; }
  #gm .gm-side { order: 1; flex: none; border-right: 0; border-bottom: 1px solid #2d2a24; }
  #gm .gm-content { order: 2; flex: 1; }
  #gm .gm-brand { display: none; }
  #gm .gm-nav { display: flex; gap: 4px; overflow-x: auto; overflow-y: hidden; padding: 6px 8px 8px; scrollbar-width: none; scroll-snap-type: x proximity; }
  #gm .gm-nav::-webkit-scrollbar { display: none; }
  #gm .gm-group { display: contents; }
  #gm .gm-group h5 { display: none; }
  #gm .gm-nav button { flex: none; flex-direction: column; gap: 3px; width: auto; min-width: 66px; padding: 7px 8px 6px; font-size: 11px; text-align: center;
    justify-content: center; scroll-snap-align: center; }
  #gm .gm-nav button svg { width: 21px; height: 21px; }
  #gm .gm-nav button.on::before { left: 14px; right: 14px; top: auto; bottom: -8px; width: auto; height: 3px; border-radius: 3px 3px 0 0; }
  #gm .gm-dot { top: 6px; right: 12px; margin: 0; }
  #gm .gm-top { padding: calc(10px + env(safe-area-inset-top, 0px)) 10px 10px 16px; gap: 8px; flex-wrap: wrap; }
  #gm .gm-titles h2 { font-size: 21px; }
  #gm .gm-titles small { display: none; }
  #gm .gm-stats { order: 3; flex: 1 1 100%; gap: 6px; }
  #gm .gm-chip { flex: 1; padding: 4px 8px; }
  #gm .gm-chip b { font-size: 13px; }
  #gm .gm-stats [data-stat=rank] { display: flex; }
  #gm .gm-stats [data-stat=worth] { display: none; }
  #gm .gm-content > #inv { padding: 10px 12px 12px; }
  #gm .gm-content:has(> #inv-ground:not([hidden])) { flex-direction: column; }
  #gm .gm-content > #inv-ground, #gm .gm-content > #inv-ground.min { width: auto; max-height: 46%; margin: 0 10px 10px; align-self: stretch; }
  #gm #training .tr-head, #gm #training .tr-body { padding-left: 14px; padding-right: 14px; }
  /* on a phone the pockets are the hotbar's cells, right here: the floating hotbar would only cover them */
  body:has(#gm:not([hidden])[data-section=inventory]) #hotbar { display: none; }
  #gm[data-section=inventory] .gm-content { padding-bottom: 16px; }
}
@media (prefers-reduced-motion: reduce) { #gm .gm-shade, #gm .gm-win { animation: none; } }
`;
  document.head.appendChild(s);
}
