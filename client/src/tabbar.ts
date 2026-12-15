// The phone's tab bar (owner: "For mobile version we need to make the navigation more app like"): on a narrow screen,
// once signed in, a bar of five tabs fixed along the bottom, as in an app: Map, Bag, Empire, Phone and More. More opens
// a full-screen sheet of every section of the game menu, grouped, and the account items of the ☰ menu. The tabs do not
// hold any game logic: they press the buttons and pick the sections the other modules already have (the bag button,
// the empire button, the phone button, the game menu's sections, the ☰ menu's items), and follow what is showing to
// light the right tab. While the bar shows, the page (body.tabbed) ends above it, so everything placed along the bottom
// of the screen (the hotbar, toasts, cards, the map's attribution) sits above the bar without moving each one.
import { NAV, navIcon, select, closeMenu, isOpen } from "./gamemenu.js";
import { phoneOpen, closePhone } from "./phone.js";

const svg = (d: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`;

type Tab = "map" | "bag" | "empire" | "phone" | "more";
const TABS: Array<[Tab, string, string]> = [
  ["map", "Map", "M4 6l5-2 6 2 5-2v14l-5 2-6-2-5 2zM9 4v14M15 6v14"],
  ["bag", "Bag", "M7 8V6a5 5 0 0 1 10 0v2M4 8h16l-1 13H5zM9 12h6"],
  ["empire", "Empire", "M3 21h18M5 21V9l7-5 7 5v12M9 21v-6h6v6"],
  ["phone", "Phone", "M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2"],
  ["more", "More", "M4 6h16M4 12h16M4 18h16"],
];
// the game menu's sections the Empire tab stands for (the rest are reached from More, and light it)
const EMPIRE = new Set(["overview", "daily", "goals"]);
// the ☰ menu's items, in the More sheet's Account list
const ACCOUNT: Array<[string, string, string]> = [
  ["properties", "My properties", "M4 21V10l8-6 8 6v11zM9 21v-7h6v7"],
  ["ledger", "Transactions", "M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"],
  ["leaderboard", "Leaderboard", "M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"],
  ["profile", "Profile", "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0"],
  ["news", "What's new", "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z"],
  ["fullscreen", "Full screen", "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"],
  ["signout", "Sign out", "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"],
];

const narrow = window.matchMedia("(max-width: 640px)");
let bar: HTMLElement;
let sheet: HTMLElement;

const byId = (id: string): HTMLElement | null => document.getElementById(id);
const press = (id: string): void => byId(id)?.click();

function moreOpen(): boolean {
  return !sheet.hidden;
}
function closeMore(): void {
  sheet.hidden = true;
}
function closePanel(): void {
  if (!(byId("panel")?.hidden ?? true)) press("panel-close");
}
// everything over the map put away
function toMap(): void {
  closeMore();
  closePhone();
  if (isOpen()) closeMenu();
  closePanel();
}

// which tab is showing
function current(): Tab {
  if (moreOpen()) return "more";
  if (phoneOpen()) return "phone";
  if (isOpen()) {
    const s = byId("gm")?.dataset.section ?? "";
    return s === "inventory" ? "bag" : EMPIRE.has(s) ? "empire" : "more";
  }
  return "map";
}

function go(t: Tab): void {
  const now = current();
  if (t === "map") return toMap();
  if (t === "more") {
    if (now === "more" && moreOpen()) return closeMore();
    closePhone();
    sheet.hidden = false;
    sheet.scrollTop = 0;
    light();
    return;
  }
  if (t === now) {
    // the Empire tab again from inside it: back to the overview, as an app's tab goes back to its first screen
    if (t === "empire" && byId("gm")?.dataset.section !== "overview") select("overview");
    return;
  }
  closeMore();
  closePanel();
  if (t === "bag") {
    closePhone();
    if (isOpen()) select("inventory");
    else press("btn-inv");
  } else if (t === "empire") {
    closePhone();
    if (isOpen()) select("overview");
    else press("btn-empire");
  } else if (t === "phone") {
    if (isOpen()) closeMenu();
    press("btn-phone");
  }
}

// set only what changed: the page is watched for changes, and these are changes
function put(el: HTMLElement, hidden: boolean, text?: string, cls?: [string, boolean]): void {
  if (el.hidden !== hidden) el.hidden = hidden;
  if (text !== undefined && el.textContent !== text) el.textContent = text;
  if (cls && el.classList.contains(cls[0]) !== cls[1]) el.classList.toggle(cls[0], cls[1]);
}

// the phone's Back (the system button or gesture): one step back, as in an app; from a section opened from More,
// to More, else to the map. A history entry is kept while a screen is over the map, and dropped when the map is back.
let pushed = false, skipPop = false;
function history_(t: Tab): void {
  if (bar.hidden) return;
  if (t !== "map" && !pushed) {
    history.pushState({ tabbar: 1 }, "");
    pushed = true;
  } else if (t === "map" && pushed) {
    pushed = false;
    skipPop = true;
    history.back();
  }
}
function onPop(): void {
  if (skipPop) {
    skipPop = false;
    return;
  }
  pushed = false;
  if (bar.hidden) return;
  if (isOpen() && current() === "more" && !moreOpen()) {
    closeMenu();
    sheet.hidden = false;
    history.pushState({ tabbar: 1 }, "");   // More is a screen too: Back again goes to the map
    pushed = true;
  } else toMap();
  light();
}

// settled: called a frame after a change (the game menu opens a moment after its section is picked), so the history
// follows what stays on screen, not a step in between
function light(settled = false): void {
  const t = current();
  if (settled) history_(t);
  bar.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => {
    const on = b.dataset.tab === t;
    if (b.classList.contains("on") !== on) b.classList.toggle("on", on);
    if (on && b.getAttribute("aria-current") !== "page") b.setAttribute("aria-current", "page");
    else if (!on && b.hasAttribute("aria-current")) b.removeAttribute("aria-current");
  });
  // the badges of the buttons the tabs stand in for
  const dot = (tab: Tab, src: string, count: boolean): void => {
    const s = byId(src), n = (s?.textContent ?? "").trim();
    const on: boolean = !!s && !s.hidden && (!count || n !== "");
    put(bar.querySelector<HTMLElement>(`[data-tab=${tab}] .tb-badge`)!, !on, on && count ? n : "", ["count", on && count]);
  };
  dot("empire", "empire-dot", false);
  dot("phone", "phone-badge", true);
  // More: any section's dot in the game menu outside the Empire tab's
  const other = [...document.querySelectorAll<HTMLElement>("#gm .gm-nav [data-tab] .gm-dot")].some((g) => !g.hidden && !EMPIRE.has(g.closest<HTMLElement>("[data-tab]")!.dataset.tab!));
  put(bar.querySelector<HTMLElement>("[data-tab=more] .tb-badge")!, !other);
  sheet.querySelectorAll<HTMLElement>("[data-sec]").forEach((b) => {
    const g = document.querySelector<HTMLElement>(`#gm .gm-nav [data-tab="${b.dataset.sec}"] .gm-dot`);
    put(b.querySelector<HTMLElement>(".tb-badge")!, !g || !!g.hidden);
  });
}

// shown on a narrow screen while signed in (the stats in the top bar show then)
function sync(): void {
  const on = narrow.matches && !(byId("stats")?.hidden ?? true);
  bar.hidden = !on;
  document.body.classList.toggle("tabbed", on);
  if (!on) closeMore();
  light();
}

export function initTabBar(): void {
  bar = document.createElement("nav");
  bar.id = "tabbar";
  bar.hidden = true;
  bar.setAttribute("aria-label", "Main");
  bar.innerHTML = TABS.map(([id, label, d]) =>
    `<button type="button" data-tab="${id}">${svg(d)}<span>${label}</span><b class="tb-badge" hidden></b></button>`).join("");
  document.body.appendChild(bar);

  sheet = document.createElement("div");
  sheet.id = "more";
  sheet.hidden = true;
  sheet.setAttribute("role", "dialog");
  sheet.setAttribute("aria-label", "More");
  let group = "", html = "";
  for (const n of NAV) {
    if (n.group !== group) {
      html += `${group ? "</div>" : ""}<h5 data-group="${n.group}">${n.group}</h5><div class="tb-grid" data-group="${n.group}">`;
      group = n.group;
    }
    html += `<button type="button" data-sec="${n.id}">${navIcon(n.id)}<span>${n.label}</span><b class="tb-badge" hidden></b></button>`;
  }
  html += "</div>";
  sheet.innerHTML = `<header><h2>More</h2></header>${html}
    <h5>Account</h5><div class="tb-list">${ACCOUNT.map(([v, label, d]) => `<button type="button" data-view="${v}">${svg(d)}<span>${label}</span></button>`).join("")}</div>`;
  document.body.appendChild(sheet);

  bar.addEventListener("click", (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>("[data-tab]");
    if (b) go(b.dataset.tab as Tab);
  });
  sheet.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const sec = t.closest<HTMLElement>("[data-sec]");
    if (sec) {
      closeMore();
      closePanel();
      select(sec.dataset.sec!);
      light();
      return;
    }
    const v = t.closest<HTMLElement>("[data-view]");
    if (v) {
      closeMore();
      if (isOpen()) closeMenu();
      // the ☰ menu's own item does the work (it opens the side panel, goes full screen or signs out)
      document.querySelector<HTMLElement>(`#menu [data-view="${v.dataset.view}"]`)?.click();
      light();
    }
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && moreOpen()) closeMore();
  });
  window.addEventListener("popstate", onPop);
  const top = document.querySelector<HTMLElement>("#gm .gm-top");
  if (top) {
    const back = document.createElement("button");
    back.type = "button";
    back.className = "tb-back";
    back.setAttribute("aria-label", "Back to More");
    back.innerHTML = `${svg("M15 5l-7 7 7 7")}<span>More</span>`;
    back.addEventListener("click", () => {
      closeMenu();
      sheet.hidden = false;
      light();
    });
    top.prepend(back);
  }

  // follow what shows: the game menu (and its section), the phone, the badges, signing in and out
  let queued = false;
  const later = (): void => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => { queued = false; light(true); });
  };
  new MutationObserver(later).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["hidden", "data-section"] });
  const watchBadge = (): void => {
    const pb = byId("phone-badge");
    if (pb) new MutationObserver(later).observe(pb, { subtree: true, characterData: true, childList: true });
  };
  watchBadge();
  const stats = byId("stats");
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  narrow.addEventListener("change", sync);
  injectStyles();
  sync();
}

function injectStyles(): void {
  const s = document.createElement("style");
  s.id = "tabbar-styles";
  s.textContent = `
#tabbar { position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; display: grid; grid-template-columns: repeat(5, 1fr);
  height: calc(58px + env(safe-area-inset-bottom, 0px)); padding-bottom: env(safe-area-inset-bottom, 0px);
  background: rgba(14, 16, 20, 0.97); border-top: 1px solid #2d2a24; box-shadow: 0 -8px 24px rgba(0, 0, 0, 0.35);
  -webkit-backdrop-filter: blur(12px); backdrop-filter: blur(12px); }
#tabbar[hidden] { display: none; }
#tabbar button { position: relative; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 3px;
  margin: 0; padding: 6px 0 4px; border: 0; background: none; color: var(--faint, #7d7a72); font: inherit; font-size: 10.5px; font-weight: 600;
  letter-spacing: 0.02em; cursor: pointer; -webkit-tap-highlight-color: transparent; }
#tabbar button svg { width: 24px; height: 24px; transition: transform .15s ease-out; }
#tabbar button.on { color: var(--gold-hi, #e8c56a); }
#tabbar button.on::before { content: ""; position: absolute; top: 0; left: 28%; right: 28%; height: 3px; border-radius: 0 0 3px 3px; background: var(--gold, #d4a843); }
#tabbar button:active svg { transform: scale(0.9); }
#tabbar button:focus-visible { outline: 2px solid var(--gold); outline-offset: -4px; border-radius: 10px; }
.tb-badge { position: absolute; top: 5px; left: calc(50% + 7px); width: 9px; height: 9px; border-radius: 50%; background: var(--blood-hi, #cf3a30);
  box-shadow: 0 0 0 2px rgba(14, 16, 20, 0.97); }
.tb-badge[hidden] { display: none; }
.tb-badge.count { width: auto; min-width: 16px; height: 16px; top: 3px; padding: 0 4px; border-radius: 8px; font: 700 10px/16px var(--sans, system-ui);
  color: #fff; text-align: center; }
/* the page ends above the bar: what is fixed to the screen is placed within it */
body.tabbed { position: fixed; inset: 0 0 calc(58px + env(safe-area-inset-bottom, 0px)) 0; height: auto; transform: translateZ(0); overflow: visible; }
body.tabbed #tabbar { bottom: calc(-58px - env(safe-area-inset-bottom, 0px)); }
/* the buttons the tabs stand in for, and the ☰ menu, are not needed */
body.tabbed #btn-inv, body.tabbed #btn-empire, body.tabbed #btn-phone, body.tabbed #btn-train, body.tabbed #btn-menu, body.tabbed #menu { display: none !important; }
/* the map's own buttons close up along the right */
body.tabbed #btn-findme { bottom: 44px; }
body.tabbed #btn-legend { bottom: 96px; }
body.tabbed #btn-home { bottom: 148px; }
/* the game menu: a screen of the app, under the bar; the bar is how you move between screens */
body.tabbed #gm .gm-side, body.tabbed #gm .gm-x { display: none; }
body.tabbed #gm .gm-shade { display: none; }
body.tabbed #gm .gm-win { background: #121418; }
.tb-back { display: none; }
body.tabbed #gm:not([data-section=inventory]):not([data-section=overview]):not([data-section=daily]):not([data-section=goals]) .tb-back {
  display: flex; align-items: center; gap: 2px; flex: none; margin: 0 2px 0 -8px; padding: 6px 8px 6px 2px; border: 0; border-radius: 10px;
  background: none; color: var(--gold, #d4a843); font: inherit; font-size: 14px; cursor: pointer; }
body.tabbed #gm .tb-back svg { width: 22px; height: 22px; }
body.tabbed #gm .tb-back span { display: none; }
body.tabbed #gm .gm-win { animation: tbIn .16s ease-out; }
@keyframes tbIn { from { opacity: 0; } }
/* More: every section, grouped, and the account */
#more { position: fixed; inset: 0; z-index: 38; overflow-y: auto; overscroll-behavior: contain; padding: 0 14px 24px;
  background: linear-gradient(180deg, #16181d, #101216); animation: tbIn .16s ease-out; }
#more[hidden] { display: none; }
#more header { position: sticky; top: 0; z-index: 1; margin: 0 -14px 4px; padding: calc(14px + env(safe-area-inset-top, 0px)) 16px 10px;
  background: rgba(22, 24, 29, 0.96); border-bottom: 1px solid #2d2a24; }
#more h2 { margin: 0; font-family: var(--serif); font-weight: 400; font-size: 24px; color: var(--gold-hi, #e8c56a); }
#more h5 { margin: 16px 2px 8px; font-size: 10.5px; font-weight: 700; letter-spacing: 1.6px; text-transform: uppercase; color: var(--faint, #7d7a72); }
#more .tb-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
#more .tb-grid button { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 12px 4px 10px; margin: 0;
  border-radius: 14px; border: 1px solid var(--line, #2a2d33); background: rgba(255, 255, 255, 0.03); color: var(--text); font: inherit;
  font-size: 11.5px; font-weight: 500; text-align: center; cursor: pointer; }
#more .tb-grid button svg { width: 24px; height: 24px; color: var(--gold, #d4a843); }
#more .tb-grid button:active { background: rgba(212, 168, 67, 0.12); }
#more .tb-grid .tb-badge { top: 7px; left: auto; right: 9px; }
#more .tb-list { border-radius: 14px; border: 1px solid var(--line, #2a2d33); overflow: hidden; }
#more .tb-list button { display: flex; align-items: center; gap: 12px; width: 100%; padding: 13px 14px; margin: 0; border: 0;
  border-bottom: 1px solid var(--line, #2a2d33); background: rgba(255, 255, 255, 0.02); color: var(--text); font: inherit; font-size: 14.5px;
  text-align: left; cursor: pointer; }
#more .tb-list button:last-child { border-bottom: 0; color: var(--red-text, #f08a7a); }
#more .tb-list button svg { width: 20px; height: 20px; color: var(--muted); }
#more .tb-list button:active { background: rgba(255, 255, 255, 0.06); }
@media (prefers-reduced-motion: reduce) { #more, body.tabbed #gm .gm-win { animation: none; } #tabbar button svg { transition: none; } }
`;
  document.head.appendChild(s);
}
