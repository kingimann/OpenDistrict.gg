// OpenWar's browser client: sign-in, the HUD, the property panel and its actions, search, menu views, and live
// updates from the event stream. All game rules run on the server; this file only shows its answers, typed with the
// messages generated from the OkayScript server.
// (the title screen first: its key listener must be on the window before the chat's, which this file imports below)
import { initTitle, titleOnce, titleOpen, forgetTitle, afterTitle } from "./titlescreen.js";
import { stageHTML, startStage } from "./loadstage.js";
import { Room, roomsAvailable, guestId } from "./room.js";
import { zonesNear, metresTo, insideZone, RARITY, type RaidZone } from "./raidzones.js";
import * as Api from "./api.js";
import * as Email from "./emailauth.js";
import { GameMap } from "./map.js";
import { LiveEvents } from "./live.js";
import { RealtimeEvents, type RealtimeConfig } from "./realtime.js";
import { Updater, changelog, changelogHtml } from "./updater.js";
import { ask, askText, lockBrowserUi, fullscreenSupported, toggleFullscreen } from "./ui.js";
import { MOOD_COLOUR, MOOD_TEXT, type Person } from "./street.js";
import { PLACE_KINDS, placeSvg, type PlaceKindInfo } from "./places.js";
import { setupInventory } from "./inventory.js";
import { forgetMyLook, loadMyLook, onMyLook, sprites, myLook } from "./kian.js";
import { enterPlace, canGoInside, visiting } from "./visit.js";
import { enterHome } from "./homes.js";
import { initSound, soundButtons, play as playSound } from "./sound.js";
import { openWalk, walkOpen, closeWalk, SCENE_MODES, type WalkHooks } from "./walkgame.js";
import { previewPerson } from "./person3d.js";
import { inPlay, LOCKED_LINE } from "./playarea.js";
import { loadWorld, isCity, currentWorld, cityRaidZones, cityModePlaces, showHit, editorFlag, staffPerms } from "./cityworld.js";
import { MODE_KINDS, isModeKind, enterMode, takeReturn } from "./modeplaces.js";
import { openSettings } from "./settingspanel.js";
import { CityEditor } from "./cityeditor.js";
import { showLevelUp, showRoadmap, unlockedBetween, type Unlock } from "./levelup.js";
import type { MapPlace } from "./map.js";
import { findRoute, estimate, durationText, distanceText, metersBetween } from "./travel.js";
import { errandText, runErrand } from "./errands.js";
import { initPhone, phoneOpen } from "./phone.js";
import { initSocial, partyIds } from "./social.js";
import { EMOTES, emote, initMapLive, showSaid } from "./maplive.js";
import { chatServerUrl, mountChat, setChatVisible, chatOpen } from "./chat.js";
import { setRoomConfig } from "./room.js";
import { setSafe, watchUpdates } from "./netupdate.js";
import { initGuard, guardSignedIn, setAdmin, showSuspended } from "./guard.js";
import { checkBanned, refreshMyStatus, refreshStaffList } from "./staff.js";
import { initStaffPanel } from "./staffpanel.js";
import { initTraining } from "./training.js";
import { initEmpire } from "./empire.js";
import { initSideRail } from "./siderail.js";
import { initTabBar } from "./tabbar.js";
import { hostRoot, onPick, select as selectMenu, closeMenu } from "./gamemenu.js";
import { myWardrobeLook } from "./npclooks.js";
import type {
  ActionReply, Credentials, GameEvent, Inspection, PlaceOffer, PropertyBills, StartCity, TravelMode, TravelState, TileLoaded, LeaderRow, LedgerEntry, OkReply, OwnedProperty, OwnerChange, Player, Property,
  Region, SearchHit, TokenReply, StreetChallenge, StreetContact, StreetGangs, StreetLook, StreetOutcome, PoliceAnswer, PlaceKinds, PlaceNearest, PlaceUse, Places, StreetPlace, StreetReply, StreetStatus,
} from "./generated/messages.js";

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} is missing`);
  return el as T;
}
// Short money for the top bar on a phone: $250K, $1.2M.
function chipMoney(n: number): string {
  if (window.innerWidth >= 640 || Math.abs(n) < 100000) return money(n);
  const a = Math.abs(n), sign = n < 0 ? "-$" : "$";
  if (a >= 1e9) return sign + (a / 1e9).toFixed(a >= 1e10 ? 0 : 1) + "B";
  if (a >= 1e6) return sign + (a / 1e6).toFixed(a >= 1e7 ? 0 : 1) + "M";
  return sign + Math.round(a / 1000) + "K";
}
const money = (n: number): string => (n < 0 ? "-$" : "$") + Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-US");
const sheetOffset = (): number => (window.innerWidth < 640 ? window.innerHeight * 0.25 : 0);
const esc = (s: unknown): string =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

lockBrowserUi();

// ---- the first-load screen (index.html #splash): real steps, tips, then a fade into the map

const TIPS = [
  "Every building on the map is real. Every business in it is ours.",
  "Walk to a shop or a restaurant to find odd jobs.",
  "Better flats unlock as you level up.",
  "Your property earns money while you are away.",
  "Going home is free once every 30 minutes.",
  "Guests have 24 hours to save their progress.",
  "Walk into any shop and pay at the till: cash or card.",
  "Fuel prices change every day. Fill up when they're low.",
  "Look inside a property before you buy it.",
  "Bank your cash before walking home: muggers love a full pocket.",
];
let splashDone = false, bootDone = false;   // (the splash waits for the boot: signed in and flown to you)
function splash(pct: number, step: string): void {
  if (splashDone) return;
  const bar = document.getElementById("splash-bar");
  if (bar) bar.style.width = `${pct}%`;
  const pc = document.getElementById("splash-pct");
  if (pc) pc.textContent = `${Math.round(pct)}%`;
  const el = document.getElementById("splash-step");
  if (el) el.textContent = step;
}
function hideSplash(): void {
  if (splashDone) return;
  splashDone = true;
  const el = document.getElementById("splash");
  if (!el) return;
  (document.getElementById("splash-bar") as HTMLElement | null)?.style.setProperty("width", "100%");
  el.classList.add("gone");
  window.setTimeout(() => el.remove(), 600);
  if (me) titleOnce();   // (the title screen, over the map now drawn: titlescreen.ts)
}
{
  let tip = 0;
  const timer = window.setInterval(() => {
    const el = document.getElementById("splash-tip");
    if (!el || splashDone) return window.clearInterval(timer);
    el.style.opacity = "0";   // fade out, change, fade in
    window.setTimeout(() => { el.textContent = TIPS[++tip % TIPS.length]!; el.style.opacity = "1"; }, 400);
  }, 2600);
  splash(25, "Opening the map…");
  window.setTimeout(hideSplash, 15000);   // never in the way for long
}
const map = new GameMap($<HTMLCanvasElement>("map"));
// the owner's map editor (cityeditor.ts, server migration 107): its button shows only to staff who may edit the city
const cityEditor = new CityEditor(map);
// The title screen (titlescreen.ts): who is playing, and Esc on the map brings it back when nothing else is open.
const shown = (id: string): boolean => { const e = document.getElementById(id); return !!e && !e.hidden; };
initTitle({
  who: () => me ? { name: me.username, level: me.level, rank: levelTitle(me.level), cash: me.cash, guest: me.guest } : null,
  canOpen: () => {
    const a = document.activeElement as HTMLElement | null;
    const typing = !!a && (a.tagName === "INPUT" || a.tagName === "TEXTAREA" || a.tagName === "SELECT" || a.isContentEditable);
    return !typing && !shown("panel") && !shown("gm") && !shown("inv") && !shown("placecard") && !shown("placelegend") && !shown("talk")
      && !shown("game") && !document.querySelector("dialog[open]") && !document.querySelector(".ods") && !cityEditor.isOpen
      && !chatOpen() && !phoneOpen() && !visiting() && walkOpen() === null && !shown("startpick");
  },
  settings: () => openSettings(),
  signOut: () => window.dispatchEvent(new CustomEvent("od-menu", { detail: "signout" })),
  news: () => window.dispatchEvent(new CustomEvent("od-menu", { detail: "news" })),
});
// ?routes=1 (watching how people move): the map is reachable from the browser's console and the browser tests
if (["routes", "maptest"].some((k) => new URLSearchParams(location.search).get(k) === "1")) (window as unknown as { openwarMap: GameMap }).openwarMap = map;   // (browser tests)
// Live events: Supabase Realtime when the page is configured for it (config.json, written when OpenWar is deployed on
// Supabase), else the native server's SSE stream.
let live: LiveEvents | RealtimeEvents = new LiveEvents();
let realtime: RealtimeEvents | null = null;

let me: Player | null = null;   // the profile, or null when looking around
let openProperty = 0;           // the property shown in the panel
let registering = false;
let claiming = false;
let recoveryToken = "";      // a password-reset link brought the player here: the form sets a new password       // the dialog saves a guest's progress (POST /api/claim)

// ---- toasts

const icon = (name: string): string => `<svg class="i"><use href="#i-${name}"/></svg>`;
// an emoji in the old look (ui-theme.css off, ?ui=v1), our drawn icon in the new one (docs/UI-STYLE.md)
const emo = (emoji: string, name: string): string => `<span class="ui1e">${emoji}</span><svg class="i ui2i"><use href="#i-${name}"/></svg>`;

// A message at the bottom of the screen: `tone` true or "bad" for a problem, "good" for a success.
const toastShown = new Map<string, number>();
function toast(text: string, tone: boolean | "good" | "bad" = false): void {
  // the same message again within a few seconds (two taps, a repeated failure): shown once
  const now = Date.now();
  if ((toastShown.get(text) ?? 0) > now - 4000) return;
  // a cue: coins for money in, a no for a refusal, a chime for good news
  if (tone === true || tone === "bad") playSound("no");
  else if (tone === "good") playSound(/\$\d/.test(text) ? "coin" : "ok");
  toastShown.set(text, now);
  if (toastShown.size > 50) toastShown.clear();
  const kind = tone === true || tone === "bad" ? "bad" : tone === "good" ? "good" : "";
  const t = document.createElement("div");
  t.className = "toast" + (kind ? " " + kind : "");
  t.innerHTML = icon(kind === "bad" ? "alert" : kind === "good" ? "check" : "info") + `<span>${esc(text)}</span>`;
  const box = $("toasts");
  box.appendChild(t);
  while (box.children.length > 3) box.firstElementChild!.remove();
  window.setTimeout(() => {
    t.classList.add("out");
    window.setTimeout(() => t.remove(), 300);
  }, 4200);
}

// A refusal for guests ("Create an account to ..."): offer to save progress in the game's own dialog. Whether it was one.
async function guestGate(err: unknown): Promise<boolean> {
  const text = message(err);
  if (!me || !me.guest || !text.startsWith("Create an account")) return false;
  if (await ask(text, "Guests can explore, but this needs an account. Saving keeps everything you have.", "Create account")) {
    openAuth(true, true);
  }
  return true;
}

// ---- cash feedback: the number counts to its new value, flashes, and the difference floats up from it

let guestDeadline = 0;            // when an unsaved guest is removed (ms since 1970), 0: not a guest
const guestWarned = new Set<number>();
// The guest badge counts down; reminders with a one-tap save at 2 hours and 15 minutes left.
function tickGuest(): void {
  if (!guestDeadline) return;
  const left = guestDeadline - Date.now();
  const h = Math.floor(left / 3600000), m = Math.max(0, Math.ceil((left % 3600000) / 60000));
  $("guest-badge").textContent = left <= 0 ? "Guest · time's up" : h > 0 ? `Guest · ${h} h left` : `Guest · ${m} min left`;
  $("guest-badge").title = "Save your progress before then, or your flat and anything you own go back on the market";
  for (const mark of [2 * 3600000, 15 * 60000]) {
    if (left > 0 && left <= mark && !guestWarned.has(mark)) {
      guestWarned.add(mark);
      void ask(mark > 60 * 60000 ? "2 hours left to save" : "15 minutes left to save",
        "Guests who don't save within 24 hours lose their flat and anything they own. Saving keeps everything.",
        "Save my progress").then((yes) => { if (yes) openAuth(true, true); });
    }
  }
}
window.setInterval(tickGuest, 30000);

let shownCash: number | null = null;
let capTold = false;   // the guest was told their cash reached the cap
let cashAnim = 0;
// What a big price can be paid from: cash on hand first, then the bank (migration 040: a property is paid partly by
// transfer). Dirty cash does not count.
function spendable(p: Player): number {
  return p.cash + (p.bank ?? 0);
}

// Dirty money on you (crime pays it; migration 040): a second, red figure under the cash, when there is any.
function showDirty(d: number | undefined): void {
  const el = $("stat-dirty");
  el.hidden = !d;
  el.textContent = d ? `+${chipMoney(d)} dirty` : "";
}
function showCash(cash: number): void {
  const el = $("stat-cash");
  const from = shownCash;
  shownCash = cash;
  if (from === null || from === cash) {
    el.textContent = chipMoney(cash);
    return;
  }
  const chip = $("chip-cash");
  const diff = cash - from;
  chip.classList.remove("up", "down");
  void chip.offsetWidth;
  chip.classList.add(diff > 0 ? "up" : "down");
  const f = document.createElement("span");
  f.className = "float " + (diff > 0 ? "pos" : "neg");
  f.textContent = (diff > 0 ? "+" : "") + money(diff);
  chip.appendChild(f);
  window.setTimeout(() => f.remove(), 1700);
  window.setTimeout(() => chip.classList.remove("up", "down"), 1200);
  const start = performance.now(), run = ++cashAnim;
  const step = (now: number): void => {
    if (run !== cashAnim) return;
    const k = Math.min(1, (now - start) / 600);
    el.textContent = chipMoney(from + diff * (1 - Math.pow(1 - k, 3)));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---- account

let staffFor = 0;   // the player whose staff status was last read
function showPlayer(p: Player | null): void {
  const channelChanged = (me ? me.channel : "") !== (p ? p.channel : "");
  const wasSignedIn = !!me;
  me = p;
  // the title screen (titlescreen.ts): once a player is signed in, any way, once per tab session (at the first load
  // it waits for the splash to go, hideSplash above); signing out forgets it, for the next sign-in
  if (p && !wasSignedIn && splashDone) titleOnce();
  else if (!p && wasSignedIn) forgetTitle();
  if (channelChanged && realtime) realtime.open(p ? p.channel : "");
  map.setPlayer(p ? p.id : 0, p ? spendable(p) : 0, p ? p.level : 0);   // what you could buy: cash and the bank (040)
  if (p) void inventory.peek();
  else inventory.hide();
  setAdmin(!!p && p.isAdmin);   // the anti-cheat review page (071)
  // the map editor: /api/me's staff.perms (the roles system), and the server's own answer for this player
  const mePerms = p ? (p as unknown as { staff?: { perms?: string[] } }).staff?.perms ?? [] : [];
  cityEditor.allowFromMe(mePerms);
  if (p && isCity()) void staffPerms().then((perms) => cityEditor.allowFromMe([...mePerms, ...perms]));   // (the editor is for the city only)
  if (p && isCity()) void editorFlag().then((ok) => cityEditor.allowFromWorld(ok)); else cityEditor.allowFromWorld(false);
  if (p) guardSignedIn(p.id);
  // staff roles (104): the player's own role, mute and warnings; the badge list for everyone
  if (p && p.id !== staffFor) { staffFor = p.id; void refreshMyStatus(toast); }
  else if (!p) { staffFor = 0; void refreshMyStatus(); }
  $("stats").hidden = !p;
  setChatVisible(!!p);   // (chat.ts: in the game, not on the sign-in screen)
  $("btn-inv").hidden = !p;
  $("btn-signin").hidden = !!p;
  $("btn-save").hidden = !p || !p.guest;
  $("guest-badge").hidden = !p || !p.guest;
  guestDeadline = p && p.guest && p.guestExpiresAt ? Date.parse(p.guestExpiresAt) : 0;
  tickGuest();
  if (!p) {
    shownCash = null;
    applyTravel(null);
    return;
  }
  showCash(p.cash);
  showDirty(p.dirtyCash);
  if (p.guest && p.cashCap != null && p.cash >= p.cashCap && p.incomePerHour > 0 && !capTold) {
    capTold = true;
    toast(`Guests stop at ${money(p.cashCap)}. Save your progress to keep growing.`);
  }
  $("stat-income").textContent = chipMoney(p.incomePerHour);
  showLevel(p.level);
}

// Every level has a title (server 058, GET /api/empire/levels): beside the level number, and said when it changes.
let levelTitles: string[] | null = null, titlesAsked = false, shownLevel = 0, levelUnlocks: Unlock[] | null = null;
function levelTitle(level: number): string {
  const t = levelTitles;
  if (!t || !t.length) return "";
  return level <= t.length ? t[Math.max(1, level) - 1]! : `${t[t.length - 1]} ${level - t.length + 1}`;
}
function showLevel(level: number): void {
  const title = levelTitle(level);
  const el = $("stat-level");
  const xp = me?.xp ?? 0, ex = me as unknown as { xpFloor?: number; xpNext?: number } | null;
  const floor = ex?.xpFloor ?? (level - 1) ** 2 * 250, next = ex?.xpNext ?? level ** 2 * 250, pct = Math.max(0, Math.min(100, Math.round((xp - floor) / Math.max(1, next - floor) * 100)));
  el.innerHTML = `${level}${title ? ` <em class="lvl-title">${esc(title)}</em>` : ""}<i class="lvl-bar" title="${Math.max(0, xp - floor).toLocaleString("en-US")} / ${(next - floor).toLocaleString("en-US")} XP to level ${level + 1}"><u style="width:${pct}%"></u></i>`;
  el.parentElement?.setAttribute("title", title ? `Level ${level}: ${title}` : `Level ${level}`);
  // a level up: what it unlocked (092), and what comes next. The last level shown is kept (per account, in the
  // browser), so a level gained anywhere (a raid, zombie mode, a job) is shown when you are back on the map; a scene
  // that showed its own card marks the level as seen.
  if (title && me) {
    const key = `ow.lvlseen.${me.username}`;
    let seen = shownLevel;
    try { seen = Math.max(seen, Number(localStorage.getItem(key) || 0)); } catch { /* private mode */ }
    if (seen && level > seen) showLevelUp(level, title, levelUnlocks ? unlockedBetween(levelUnlocks, seen, level) : [], levelUnlocks, levelTitle);
    if (level !== seen) { try { localStorage.setItem(key, String(level)); } catch { /* private mode */ } }
    shownLevel = level;
  }
  if (!levelTitles && !titlesAsked) {
    titlesAsked = true;
    void Api.get<{ titles: Array<{ level: number; title: string }>; unlocks?: Unlock[] }>("/api/empire/levels").then((r) => {
      levelTitles = r.titles.map((x) => x.title);
      levelUnlocks = r.unlocks ?? null;
      if (me) showLevel(me.level);
    }).catch(() => { titlesAsked = false; });
  }
}

// the level chip opens the road of levels: what each unlocks, where you are
{
  const chip = document.getElementById("stat-level")?.parentElement;
  if (chip) {
    chip.style.cursor = "pointer";
    chip.addEventListener("click", () => { if (me) showRoadmap(me.level, levelUnlocks ?? [], levelTitle); });
  }
}

async function loadMe(): Promise<void> {
  if (!Api.signedIn()) {
    showPlayer(null);
    return;
  }
  try {
    const first = !me;
    showPlayer(await Api.get<Player>("/api/me"));
    if (first) {
      await loadTravel();
      void loadStreet();
    }
  } catch {
    showPlayer(null);
  }
}

// ---- the account form: Sign in (email or username + password) and Create account (email, username, name, password);
// guests play at once. Messages say what went wrong and what to do: a field that needs fixing, a wrong password, an
// account that already exists, or a server that could not be reached (tried twice before saying so).

const emailMode = (): boolean => Email.available();
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const USER_RE = /^[A-Za-z0-9_-]{3,20}$/;

function authNote(text: string, tone: "" | "good" = ""): void {
  $("auth-note").textContent = text;
  $("auth-note").className = "auth-msg" + (tone ? " " + tone : "");
  $("auth-note").hidden = text === "";
}

// a message box: a short title in bold, what to do under it, and optionally a button (e.g. "Sign in instead")
function authError(title: string, detail = "", action?: { label: string; run: () => void }): void {
  const box = $("auth-error");
  box.innerHTML = `<b>${esc(title)}</b>${detail ? esc(detail) : ""}`;
  if (action) {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "link";
    b.textContent = action.label;
    b.addEventListener("click", action.run);
    box.appendChild(b);
  }
  box.hidden = false;
  authNote("");
}

function clearAuthErrors(): void {
  $("auth-error").hidden = true;
  for (const id of ["auth-email", "auth-user", "auth-name", "auth-pass"]) $(id).removeAttribute("aria-invalid");
}

// a field that needs fixing: marked, focused, and said in words
function fieldError(id: string, title: string, detail = ""): void {
  authError(title, detail);
  const f = $<HTMLInputElement>(id);
  f.setAttribute("aria-invalid", "true");
  f.focus();
}

function openAuth(register: boolean, claim = false): void {
  hideSplash();
  registering = register || claim;
  claiming = claim;
  const em = emailMode(), reset = recoveryToken !== "", creating = registering && !reset;
  $("auth-title").textContent = reset ? "Choose a new password" : claim ? "Save your progress" : creating ? "Create your account" : "Welcome back";
  $("auth-submit").textContent = reset ? "Save password" : claim ? "Save my progress" : creating ? "Create account" : "Sign in";
  $("auth").classList.toggle("claim", claim || reset);
  $("auth-tab-in").setAttribute("aria-selected", String(!creating));
  $("auth-tab-new").setAttribute("aria-selected", String(creating));
  $("auth-switch-text").textContent = creating ? "Already have an account?" : "No account yet?";
  $("auth-switch").textContent = creating ? "Sign in" : "Create one";
  $("auth-guest").hidden = claim || reset;
  $("auth-guest-note").hidden = claim || reset;
  // creating: Email, Username, Your name, Password (email and name only where email accounts exist); signing in: one
  // field for the email or the username, and the password
  $("auth-email-row").hidden = !(creating && em);
  $("auth-name-row").hidden = !(creating && em);
  $("auth-user-row").hidden = reset;
  $("auth-user-label").textContent = creating ? "Username" : em ? "Email or username" : "Username";
  const user = $<HTMLInputElement>("auth-user");
  user.setAttribute("autocomplete", creating ? "username" : em ? "email" : "username");
  user.placeholder = creating ? "3 to 20 letters, digits, _ or -" : "";
  $("auth-user-hint").hidden = true;
  $("auth-pass-hint").hidden = !(creating || reset);
  $("auth-forgot").hidden = !em || creating || reset;
  $<HTMLInputElement>("auth-pass").autocomplete = creating || reset ? "new-password" : "current-password";
  clearAuthErrors();
  authNote("");
  void showOnline();
  const dlg = $<HTMLDialogElement>("auth");
  if (!dlg.open) dlg.showModal();
  if (reset) $("auth-pass").focus();
  else if (claim) $(em ? "auth-email" : "auth-user").focus();
}

// what an error means for the person signing in
function authFailed(err: unknown): void {
  if (Api.isNetworkError(err) || (err instanceof Email.AuthError && err.status === 0)) {
    authError("Can't reach the game server.", " Your request did not get through, so nothing was changed. Check your internet connection " +
      "(an ad blocker or a work or school network can also block it) and try again.");
    return;
  }
  const status = err instanceof Api.ApiError || err instanceof Email.AuthError ? err.status : 0;
  if (status === 403 && /^this account is suspended/.test(message(err))) {
    // the suspension, and an appeal (071): a suspended account has no session, so the appeal takes the password
    void showSuspended($("auth-error"), { username: $<HTMLInputElement>("auth-user").value.trim(), password: $<HTMLInputElement>("auth-pass").value }, message(err));
  } else if (status === 429) {
    authError("Too many tries.", " Wait a minute, then try again.");
  } else if (status >= 500) {
    authError("The server had a problem.", ` Please try again in a moment (error ${status}).`);
  } else {
    authError(message(err));
  }
}

// Signed in to the game (any way): the session, the player, and a greeting.
function signedIn(r: TokenReply, greeting: string): void {
  Api.setToken(r.token);
  showPlayer(r.player);
  void loadTravel();
  $<HTMLDialogElement>("auth").close();
  $<HTMLInputElement>("auth-pass").value = "";
  toast(greeting, "good");
  if (openProperty) void showProperty(openProperty);
}

$("btn-signin").addEventListener("click", () => openAuth(false));
$("auth-switch").addEventListener("click", () => openAuth(!registering));
$("auth-tab-in").addEventListener("click", () => openAuth(false));
$("auth-tab-new").addEventListener("click", () => openAuth(true));
$("auth-show").addEventListener("click", () => {
  const p = $<HTMLInputElement>("auth-pass");
  p.type = p.type === "password" ? "text" : "password";
  $("auth-show").textContent = p.type === "password" ? "Show" : "Hide";
});
$("auth-forgot").addEventListener("click", async () => {
  const id = $<HTMLInputElement>("auth-user").value.trim();
  if (!EMAIL_RE.test(id)) {
    fieldError("auth-user", "Type your email address above,", " then tap Forgot password. We will send you a link to choose a new one.");
    return;
  }
  try {
    await Email.sendReset(id);
    clearAuthErrors();
    authNote(`If ${id} has an account, a link to choose a new password is on its way. Check your inbox and spam folder.`, "good");
  } catch (err) {
    authFailed(err);
  }
});
$("auth-cancel").addEventListener("click", () => {
  recoveryToken = "";
  $<HTMLDialogElement>("auth").close();
});
$("btn-save").addEventListener("click", () => openAuth(true, true));
$("auth-guest").addEventListener("click", async () => {
  const b = $<HTMLButtonElement>("auth-guest");
  b.disabled = true;
  b.textContent = "Starting…";
  try {
    const r = await Api.post<TokenReply>("/api/guest");
    signedIn(r, `You are playing as ${r.player.username} with ${money(r.player.cash)}. Save your progress any time.`);
  } catch (err) {
    authFailed(err);
  } finally {
    b.disabled = false;
    b.textContent = "Play now as a guest";
  }
});

// the username while creating an account: checked as it is typed (format here, availability on the server)
let userCheck = 0;
$("auth-user").addEventListener("input", () => {
  if (!registering || recoveryToken) return;
  const u = $<HTMLInputElement>("auth-user").value.trim(), hint = $("auth-user-hint");
  $("auth-user").removeAttribute("aria-invalid");
  window.clearTimeout(userCheck);
  if (!u) {
    hint.hidden = true;
    return;
  }
  if (!USER_RE.test(u)) {
    hint.textContent = "3 to 20 letters, digits, _ or -. No spaces.";
    hint.className = "field-hint bad";
    hint.hidden = false;
    return;
  }
  userCheck = window.setTimeout(async () => {
    try {
      const r = await Api.sql<{ available: boolean; reason: string | null }>("POST", "/api/auth/check", { username: u });
      if ($<HTMLInputElement>("auth-user").value.trim() !== u) return;
      hint.textContent = r.available ? `${u} is available.` : r.reason ?? "That username is taken.";
      hint.className = "field-hint " + (r.available ? "ok" : "bad");
      hint.hidden = false;
    } catch {
      hint.hidden = true;   // checked again when the form is sent
    }
  }, 400);
});

// the form's own checks before anything is sent, so a typo is named instead of failing on the server
function checkForm(creating: boolean, email: string, id: string, name: string, password: string): boolean {
  if (creating && emailMode()) {
    if (!email) return fieldError("auth-email", "Enter your email address.", " You sign in with it, and it is how you get back in if you forget your password."), false;
    if (!EMAIL_RE.test(email)) return fieldError("auth-email", "That email address doesn't look right.", " Check for typos, like a missing @ or dot."), false;
  }
  if (!id) return fieldError("auth-user", creating ? "Choose a username." : emailMode() ? "Enter your email or username." : "Enter your username."), false;
  if (creating && !USER_RE.test(id)) return fieldError("auth-user", "That username can't be used.", " Usernames are 3 to 20 letters, digits, _ or -, with no spaces."), false;
  if (creating && emailMode()) {
    if (!name) return fieldError("auth-name", "Enter your name.", " It is shown to your friends, not on leaderboards."), false;
    if (name.length > 40 || !/^\p{L}[\p{L} .'-]*$/u.test(name)) return fieldError("auth-name", "Use only letters in your name,", " plus spaces, apostrophes, dots or hyphens (up to 40)."), false;
  }
  if (!password) return fieldError("auth-pass", "Enter your password."), false;
  if ((creating || recoveryToken) && password.length < 8) return fieldError("auth-pass", "That password is too short.", " Use at least 8 characters."), false;
  if (password.length > 72) return fieldError("auth-pass", "That password is too long.", " Use at most 72 characters."), false;
  return true;
}

// Create an account with email: is the username free, then the email account, then the player.
async function emailAccount(email: string, password: string, username: string, name: string): Promise<void> {
  const free = await Api.sql<{ available: boolean; reason: string | null }>("POST", "/api/auth/check", { username });
  if (!free.available) {
    fieldError("auth-user", free.reason ?? "That username is taken.", "");
    return;
  }
  let access = "";
  try {
    access = await Email.signUp(email, password);
    if (!access) {
      // the project wants the email confirmed first: the link brings the player back here to finish
      try {
        localStorage.setItem("openwar.pendingName", JSON.stringify({ username, name }));
      } catch {
        // private window: they choose the name again after the link
      }
      authNote(`Almost there: we sent a link to ${email}. Open it to finish creating your account.`, "good");
      return;
    }
  } catch (err) {
    if (!(err instanceof Email.AuthError) || !/already has an account/.test(err.message)) throw err;
    // the email has an Auth account already: with the right password, it may just have no player yet
    try {
      access = await Email.signIn(email, password);
    } catch {
      authError("That email already has an account.", " Sign in with it instead, or use Forgot password if you can't remember the password.",
        { label: "Sign in with this email", run: () => { openAuth(false); $<HTMLInputElement>("auth-user").value = email; $("auth-pass").focus(); } });
      $("auth-email").setAttribute("aria-invalid", "true");
      return;
    }
  }
  const r = await Api.linkAuth<TokenReply>(access, { username, name });
  signedIn(r, claiming ? `Saved. You are now ${r.player.username}; sign in with your email from any device.`
    : `Welcome, ${name || r.player.username}. You start with ${money(r.player.cash)}.`);
}

async function emailSignIn(email: string, password: string): Promise<void> {
  let access = "";
  try {
    access = await Email.signIn(email, password);
  } catch (err) {
    if (err instanceof Email.AuthError && err.status === 400 && /^Wrong email or password/.test(err.message)) {
      // Supabase gives one answer for both; the game knows which emails have an account
      let known: boolean | null = null;
      try {
        known = (await Api.sql<{ exists: boolean }>("POST", "/api/auth/hint", { email })).exists;
      } catch {
        // no hint: the general message
      }
      if (known === false) {
        fieldError("auth-user", `No account uses ${email}.`, " Check the spelling, or create an account with it below.");
      } else if (known) {
        fieldError("auth-pass", "Wrong password.", ` The account for ${email} exists, but that password is not right. Passwords are case-sensitive; use Forgot password to set a new one.`);
      } else {
        fieldError("auth-pass", "Wrong email or password.", " Check both (passwords are case-sensitive). No account yet? Create one below, or use Forgot password.");
      }
      return;
    }
    throw err;
  }
  try {
    const r = await Api.linkAuth<TokenReply>(access, {});
    signedIn(r, `Welcome back, ${r.player.username}.`);
  } catch (err) {
    if (err instanceof Api.ApiError && err.status === 403) {
      void showSuspended($("auth-error"), { access }, err.message);   // an email account: its sign-in says who it is
      return;
    }
    if (!(err instanceof Api.ApiError) || err.status !== 404) throw err;
    // an email account with no player yet (made elsewhere on this project): choose a username to start
    openAuth(true);
    $<HTMLInputElement>("auth-email").value = email;
    authNote("Your email is signed in. Choose a username and enter your name to start playing.");
  }
}

// Sign in with a username: player-name accounts sign in here; for a wrong password, say which part is wrong.
async function nameSignIn(username: string, password: string): Promise<void> {
  try {
    const r = await Api.post<TokenReply>("/api/login", { username, password } satisfies Credentials);
    signedIn(r, `Welcome back, ${r.player.username}.`);
  } catch (err) {
    if (!(err instanceof Api.ApiError) || err.status !== 401) throw err;
    let hint: { exists: boolean; email: boolean } | null = null;
    try {
      hint = await Api.sql<{ exists: boolean; email: boolean }>("POST", "/api/auth/hint", { username });
    } catch {
      // no hint: the general message
    }
    if (hint && !hint.exists) {
      fieldError("auth-user", `There is no player called ${username}.`, " Check the spelling, or create an account.");
    } else if (hint?.email) {
      fieldError("auth-user", `${username} signs in with an email address.`, " Type your email instead of your username.");
    } else if (hint) {
      fieldError("auth-pass", `Wrong password for ${username}.`, " Passwords are case-sensitive.");
    } else {
      fieldError("auth-pass", "Wrong username or password.", " Check both; passwords are case-sensitive.");
    }
  }
}

$("auth-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  clearAuthErrors();
  const id = $<HTMLInputElement>("auth-user").value.trim();
  const password = $<HTMLInputElement>("auth-pass").value;
  const email = $<HTMLInputElement>("auth-email").value.trim();
  const name = $<HTMLInputElement>("auth-name").value.trim().replace(/\s+/g, " ");
  const creating = registering && !recoveryToken;
  if (!recoveryToken && !checkForm(creating, email, id, name, password)) return;
  if (recoveryToken && !checkForm(false, "", "x", "", password)) return;
  const submit = $<HTMLButtonElement>("auth-submit"), label = submit.textContent;
  submit.disabled = true;
  submit.setAttribute("aria-busy", "true");
  submit.textContent = recoveryToken ? "Saving…" : creating ? "Creating your account…" : "Signing in…";
  try {
    if (recoveryToken) {
      await Email.setPassword(recoveryToken, password);
      const r = await Api.linkAuth<TokenReply>(recoveryToken, {});
      recoveryToken = "";
      signedIn(r, `Password changed. Welcome back, ${r.player.username}.`);
      return;
    }
    if (emailMode()) {
      if (creating) await emailAccount(email, password, id, name);
      else if (id.includes("@")) await emailSignIn(id, password);
      else await nameSignIn(id, password);
      return;
    }
    // the native server (no email accounts): username and password
    const body: Credentials = { username: id, password };
    if (claiming) {
      const p = await Api.post<Player>("/api/claim", body);
      showPlayer(p);
      $<HTMLDialogElement>("auth").close();
      $<HTMLInputElement>("auth-pass").value = "";
      toast(`Saved. You are now ${p.username}; sign in with this name and password from any device.`, "good");
      return;
    }
    if (creating) {
      const r = await Api.post<TokenReply>("/api/register", body);
      signedIn(r, `Welcome, ${r.player.username}. You start with ${money(r.player.cash)}.`);
    } else {
      await nameSignIn(id, password);
    }
  } catch (err) {
    if (err instanceof Api.ApiError && err.status === 409 && creating) fieldError("auth-user", "That username is taken.", " Try another one.");
    else authFailed(err);
  } finally {
    submit.disabled = false;
    submit.removeAttribute("aria-busy");
    submit.textContent = label;
  }
});

// Back from one of Auth's emails: a password reset asks for the new password; a confirmed sign-up finishes it.
async function authFromLink(): Promise<void> {
  let link: { token: string; kind: string } | null = null;
  try {
    link = Email.fromLink();
  } catch (err) {
    toast(message(err), true);
    return;
  }
  if (!link || !link.token) return;
  if (link.kind === "recovery") {
    recoveryToken = link.token;
    openAuth(false);
    return;
  }
  let pending: { username?: string; name?: string } = {};
  try {
    const raw = localStorage.getItem("openwar.pendingName") ?? "";
    localStorage.removeItem("openwar.pendingName");
    pending = raw.startsWith("{") ? JSON.parse(raw) : raw ? { username: raw } : {};
  } catch {
    // no storage
  }
  try {
    const r = await Api.linkAuth<TokenReply>(link.token, pending);
    signedIn(r, `Email confirmed. Welcome, ${r.player.username}.`);
  } catch (err) {
    toast(message(err), true);
  }
}

// ---- how many are playing: on the account form and in the top bar, every 30 seconds while the page is open

let onlineAt = 0;
async function showOnline(): Promise<void> {
  if (Date.now() - onlineAt < 10000) return;
  onlineAt = Date.now();
  try {
    const o = await Api.sql<{ online: number; today: number; players: number }>("GET", "/api/online");
    const n = Math.max(1, o.online);
    $("online-n").textContent = n.toLocaleString();
    $("online").hidden = false;
    $("online").title = `${n.toLocaleString()} playing now, ${o.today.toLocaleString()} today`;
    $("auth-online").innerHTML = `<i></i><span><b>${n.toLocaleString()}</b> playing now · ${o.today.toLocaleString()} today</span>`;
    $("auth-online").hidden = false;
  } catch {
    // the count is a nicety: say nothing when it cannot be had
  }
}
window.setInterval(() => {
  if (!document.hidden) void showOnline();
}, 30000);

// ---- panel

function openPanel(html: string): void {
  $("panel-body").innerHTML = html;
  $("panel").hidden = false;
}
function closePanel(): void {
  $("panel").hidden = true;
  openProperty = 0;
  map.select(0);
  sheet = null;
  map.setPreview(null);
}
$("panel-close").addEventListener("click", closePanel);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !$<HTMLDialogElement>("auth").open && !$<HTMLDialogElement>("ask").open) closePanel();
});

const row = (label: string, value: string | number): string => `<dt>${esc(label)}</dt><dd>${value}</dd>`;
const num = (n: number): string => Math.round(n).toLocaleString("en-US");
const address = (p: { housenumber: string | null; street: string | null }): string =>
  [p.housenumber, p.street].filter(Boolean).join(" ");

// A duration in hours as "3 h", "4 days", "2 months", "6 years".
function hoursText(h: number): string {
  if (!isFinite(h) || h <= 0) return "never";
  if (h < 48) return `${Math.max(1, Math.round(h))} h`;
  const d = h / 24;
  if (d < 60) return `${Math.round(d)} days`;
  if (d < 730) return `${Math.round(d / 30)} months`;
  return `${Math.round(d / 365)} years`;
}

function since(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });
}

// The building's outline as a small drawing (from the map's own data; empty when its tile is not loaded): the footprint
// filled in its kind's colour (CATEGORY_COLOUR), a plot dashed, with the number of floors in a corner.
function outlineSvg(id: number, category = "", floors = 0): string {
  const col = CATEGORY_COLOUR[category] ?? "#d4a843";
  const tag = floors > 1 ? `<text x="66" y="68" text-anchor="end">${floors > 99 ? "99+" : floors}F</text>` : "";
  const rings = map.footprint(id);
  if (!rings || rings.length === 0) return `<svg class="outline none" viewBox="0 0 72 72" data-cat="${esc(category)}" data-floors="${floors}"><path d="M22 52V24l14-6 14 6v28Z"/></svg>`;
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const r of rings) for (let i = 0; i + 1 < r.length; i += 2) {
    minX = Math.min(minX, r[i]!); maxX = Math.max(maxX, r[i]!);
    minY = Math.min(minY, r[i + 1]!); maxY = Math.max(maxY, r[i + 1]!);
  }
  const size = Math.max(maxX - minX, maxY - minY) || 1, k = 48 / size;
  const ox = 36 - ((minX + maxX) / 2) * k, oy = 34 - ((minY + maxY) / 2) * k;
  const d = rings.map((r) => {
    let out = "";
    for (let i = 0; i + 1 < r.length; i += 2) out += (i === 0 ? "M" : "L") + (r[i]! * k + ox).toFixed(1) + " " + (r[i + 1]! * k + oy).toFixed(1);
    return out + "Z";
  }).join("");
  const land = category === "land";
  return `<svg class="outline${land ? " land" : ""}" viewBox="0 0 72 72" style="--cat:${col}">
    ${land ? "" : `<path class="shade" fill-rule="evenodd" transform="translate(2.5 3)" d="${d}"/>`}<path class="shape" fill-rule="evenodd" d="${d}"/>${tag}</svg>`;
}

function meter(label: string, value: string, fraction: number, tone = ""): string {
  const pct = Math.max(0, Math.min(100, fraction * 100));
  return `<div class="meter"><span>${esc(label)}</span><b>${value}</b><div class="bar"><i class="${tone}" style="width:${pct.toFixed(0)}%"></i></div></div>`;
}

// The property card (owner, 2026-12-18: "can you improve the UI for when you click on properties"). A compact top:
// the drawing, the name, address and kind, a status chip, the price (or the rent) with the net per hour, ONE main
// button whose words say what can really be done ("Buy $X", "Rent $Y/h", "Reach level 4 to buy", "Create an account
// to buy") with the reason under it when it cannot, and the small secondary buttons side by side (view inside, walk
// here, inspect). The rest in three tabs, the last one chosen remembered: Overview (what is here for you, a look up
// close), Money (earnings, payback, an owner's bills) and Building (kind, floors, size, upgrades, condition...).
// Real building and business names are not shown (owner, 2026-12-12): the title is the address or the kind of building.
type PropTab = "overview" | "money" | "building";
let propTab: PropTab = (["overview", "money", "building"] as const).find((t) => t === localStorage.getItem("ow.prop.tab")) ?? "overview";

// The colour of a kind of building on the card's drawing (fictional: the footprint, filled; never a photo).
const CATEGORY_COLOUR: Record<string, string> = {
  house: "#d4a843", apartment: "#e2b960", retail: "#4fb3a9", restaurant: "#e07a5f", office: "#6c9be0", hotel: "#9b7fd1",
  nightclub: "#c75fa8", casino: "#e05a5a", complex: "#5fa8e0", warehouse: "#8a8f99", factory: "#b08458", vacant: "#8f9a62", land: "#e0c070",
};

function propertyHtml(p: Property): string {
  const addr = address(p);
  // a business's name is made up (or chosen by its owner), never the real one (migration 023); homes go by address
  const title = p.name || addr || p.categoryLabel;
  const sub = [title === p.categoryLabel ? "" : p.categoryLabel, p.name ? addr : "", p.code].filter(Boolean).join(" · ");
  const land = p.category === "land";
  const nameable = p.mine && p.category !== "house" && p.category !== "vacant" && !land;
  // what is on the market (server migration 110): for sale at its price, for rent only, or not available
  const mk = shownMarket && shownMarket.id === p.id ? shownMarket : null;
  const market = p.owner ? null : mk?.market ?? "sale";
  const price = mk?.price ?? p.value;
  const rent = mk?.rent ?? null;
  const net = p.incomePerHour - p.expensesPerHour;
  const chip = p.mine ? `<span class="badge mine">${icon("check")}Yours</span>`
    : p.owner ? `<span class="badge taken">Owned by ${esc(p.owner.username)}</span>`
    : market === "rent" ? `<span class="badge rent">For rent</span>`
    : market === "none" ? `<span class="badge none">Not available</span>`
    : `<span class="badge free">${land ? "Land for sale" : "For sale"}</span>`;
  // the big figure: what it costs a player now (the price, or the rent), else what it is worth
  const fig = market === "sale" ? ["Price", money(price)] : market === "rent" && rent ? ["Rent", `${money(rent.perHour)}<small>/h</small>`] : ["Value", money(p.value)];

  // the one main action, and why it cannot be done yet
  let main = "", why = "";
  const btn = (act: string, label: string, off = false): string => `<button class="gold big" data-act="${act}"${off ? " disabled" : ""}>${label}</button>`;
  if (p.mine && land) {
    why = `${icon("building")}Empty land: build on it by opening a business here from your Empire (a salvage yard, a chop shop or a still).`;
  } else if (p.mine) {
    main = btn("home", `${icon("eye")}Go inside`);
  } else if (p.owner) {
    // someone else's: nothing to buy
  } else if (market === "none") {
    why = `${icon("lock")}Not available: it is not for sale or for rent.`;
  } else if (market === "rent") {
    const lvl = rent?.minLevel ?? 0;
    if (!rent) why = `${icon("lock")}For rent only, but there is no flat free here.`;
    else if (!me) main = btn("signin", `Play to rent · ${money(rent.perHour)}/h`);
    else if (me.level < lvl) { main = btn("rent", `Reach level ${lvl} to rent`, true); why = `${icon("lock")}A ${esc(rent.label.toLowerCase())} flat unlocks at level ${lvl}. You are level ${me.level}.`; }
    else { main = btn("rent", `Rent · ${money(rent.perHour)}/h`); why = `${icon("home")}For rent only: it cannot be bought.`; }
  } else if (!me) {
    main = btn("signin", "Play to buy this");
  } else if (me.guest) {
    main = btn("claim", "Create an account to buy");
    why = `${icon("lock")}Guests can look around but not buy. Your progress is kept.`;
  } else if (me.level < p.minLevel) {
    main = btn("buy", `Reach level ${p.minLevel} to buy`, true);
    why = `${icon("lock")}${esc(p.categoryLabel)}s unlock at level ${p.minLevel}. You are level ${me.level}.`;
  } else if (spendable(me) < price) {
    main = btn("buy", `Buy · ${money(price)}`, true);
    why = `${icon("lock")}You need ${money(price - spendable(me))} more.`;
  } else {
    main = btn("buy", `Buy · ${money(price)}`);
  }

  // the small buttons: a look inside (server 080: a viewing, or someone's home as they keep it), walking, inspecting;
  // an owner's management (upgrade, name, sell)
  const small: string[] = [];
  if (me && !p.mine && !land) small.push(`<button class="ghost" data-act="home">${icon("eye")}${p.owner ? "Look inside" : "View inside"}</button>`);
  const tr = travelBits(p);
  small.push(...tr.buttons);
  const manage: string[] = [];
  if (p.mine) {
    if (p.upgradeCost != null && !land) manage.push(`<button class="gold" data-act="upgrade" ${spendable(me!) < p.upgradeCost ? "disabled" : ""}>Upgrade · ${money(p.upgradeCost)}</button>`);
    if (nameable) manage.push(`<button class="ghost" data-act="rename">${icon("edit")}Name it</button>`);
    manage.push(`<button class="danger" data-act="sell">Sell</button>`);
  }
  const owner = p.owner
    ? row("Owner", esc(p.owner.username) + (p.acquiredAt ? `<br><small class="muted">since ${esc(since(p.acquiredAt))}</small>` : ""))
    : "";
  const floors = p.levels || 1;
  const tab = (t: PropTab, label: string): string => `<button type="button" role="tab" data-act="tab" data-tab="${t}" aria-selected="${propTab === t}" class="${propTab === t ? "on" : ""}">${label}</button>`;
  const pane = (t: PropTab, html: string): string => `<div class="pc-pane" role="tabpanel" data-pane="${t}"${propTab === t ? "" : " hidden"}>${html}</div>`;
  return `<div class="prop-head">${outlineSvg(p.id, p.category, land ? 0 : floors)}<div>
      <h2>${esc(title)}</h2>
      <p class="sub">${esc(sub)}</p>
      <div class="chips">${chip}${!p.owner && market === "sale" && !me?.guest && me && me.level < p.minLevel ? `<span class="badge lvl">${icon("lock")}Level ${p.minLevel}</span>` : ""}</div></div></div>
    <div class="price">
      <div><small>${fig[0]}</small><b>${fig[1]}</b></div>
      ${market === "rent" && rent ? `<div class="net"><small>Flat</small><b>${esc(rent.label)}</b></div>`
        : land && !p.mine ? `<div class="net"><small>Land</small><b>${num(p.areaM2)} m²</b></div>`
        : `<div class="net"><small>Net / hour</small><b class="${net >= 0 ? "pos" : "neg"}">${money(net)}</b></div>`}
    </div>
    ${main ? `<div class="actions pc-main">${main}</div>` : ""}
    ${why ? `<p class="lock">${why}</p>` : ""}
    ${manage.length ? `<div class="actions pc-small">${manage.join("")}</div>` : ""}
    ${tr.line}
    ${small.length ? `<div class="actions pc-small">${small.join("")}</div>` : ""}
    <div class="pc-tabs" role="tablist">${tab("overview", "Overview")}${tab("money", "Money")}${tab("building", "Building")}</div>
    ${pane("overview", `<div id="offers"><p class="muted pc-empty">Nothing here for you right now.</p></div><div id="inspection"></div>`)}
    ${pane("money", `<dl class="kv">
      ${row("Income / hour", `<span class="pos">${money(p.incomePerHour)}</span>`)}
      ${row("Expenses / hour", `<span class="neg">${money(p.expensesPerHour)}</span>`)}
      ${row("Net / hour", `<b class="${net >= 0 ? "pos" : "neg"}">${money(net)}</b>`)}
      ${row("Pays for itself in", hoursText(net > 0 ? price / net : 0))}
      ${row("Worth", money(p.value))}
      ${p.lastPrice != null ? row("Last sold for", money(p.lastPrice)) : ""}
      ${owner}
    </dl><div id="bills"></div>`)}
    ${pane("building", `<dl class="kv">
      ${row("Type", esc(p.categoryLabel))}
      ${land ? row("Land", num(p.areaM2) + " m²") : row("Floors", floors) + row("Footprint", num(p.areaM2) + " m²") + row("Floor area", num(p.areaM2 * floors) + " m²")}
      ${addr ? row("Address", esc(addr)) : ""}
      ${row("Required level", p.minLevel)}
    </dl>
    ${land ? "" : meter("Upgrade level", `${p.upgradeLevel} / ${p.maxUpgrade}`, p.maxUpgrade ? p.upgradeLevel / p.maxUpgrade : 0)}
    ${land ? "" : meter("Condition", `${p.condition}%`, p.condition / 100, p.condition >= 70 ? "good" : p.condition < 35 ? "bad" : "")}
    <dl class="kv">
      ${row("Security", p.security)}
      ${row("Storage", num(Number(p.storage)))}
    </dl>`)}
    ${isCity() ? "" : `<p class="src">Building shape and address: © OpenStreetMap contributors, ODbL</p>`}`;
}

// A tab of the property card: shown, and remembered for the next card.
function showPropTab(t: PropTab): void {
  propTab = t;
  localStorage.setItem("ow.prop.tab", t);
  for (const b of $("panel-body").querySelectorAll<HTMLElement>(".pc-tabs [data-tab]")) {
    const on = b.dataset.tab === t;
    b.classList.toggle("on", on);
    b.setAttribute("aria-selected", String(on));
  }
  for (const el of $("panel-body").querySelectorAll<HTMLElement>(".pc-pane")) el.hidden = el.dataset.pane !== t;
}

// The outline needs the building's map tile; when the panel opened first (from search), draw it once the tile is in.
function fillOutlineLater(id: number, tries = 0): void {
  const box = $("panel-body").querySelector(".outline.none");
  if (!box || openProperty !== id || tries > 20) return;
  if (map.footprint(id)) {
    const el = box as SVGElement;
    box.outerHTML = outlineSvg(id, el.dataset.cat ?? "", Number(el.dataset.floors) || 0);
    return;
  }
  window.setTimeout(() => fillOutlineLater(id, tries + 1), 500);
}

const skeleton = `<div class="prop-head"><div class="skel box"></div><div style="flex:1"><div class="skel h"></div><div class="skel" style="width:60%"></div></div></div>
  <div class="skel block"></div><div class="skel"></div><div class="skel" style="width:80%"></div><div class="skel" style="width:70%"></div>`;

function emptyState(iconName: string, text: string, button = ""): string {
  return `<div class="empty">${icon(iconName)}<p>${esc(text)}</p>${button}</div>`;
}

async function showProperty(id: number): Promise<void> {
  const already = openProperty === id && !$("panel").hidden;
  openProperty = id;
  map.select(id);
  if (!already) openPanel(skeleton);
  try {
    const [p, mk] = await Promise.all([Api.get<Property>(`/api/properties/${id}`), getMarket(id)]);
    if (openProperty !== id) return;
    shownProperty = p;
    shownMarket = mk;
    openPanel(propertyHtml(p));
    void loadOffers(id);
    if (p.mine) void loadBills(id);
    fillOutlineLater(id);
  } catch (e) {
    if (openProperty === id) closePanel();
    toast(message(e), true);
  }
}

$("panel-body").addEventListener("click", async (e) => {
  const target = e.target as HTMLElement;
  const b = target.closest<HTMLButtonElement>("button[data-act]");
  if (b) {
    const act = b.dataset.act;
    if (act === "signin") {
      openAuth(false);
      return;
    }
    if (act === "tab") {
      showPropTab((b.dataset.tab as PropTab) ?? "overview");
      return;
    }
    if (act === "walk") {
      const p = shownProperty;
      if (p) openTravelSheet({ lon: p.lon, lat: p.lat, property: p.id, label: address(p) || p.categoryLabel });
      return;
    }
    if (act === "go") {
      void startTravel(b);
      return;
    }
    if (act === "mode") {
      chooseMode(b.dataset.mode ?? "walk");
      return;
    }
    if (act === "pay" || act === "repair" || act === "renovate" || act === "insure") {
      void billAction(act, b);
      return;
    }
    if (act === "rent") {
      void rentHere(b);
      return;
    }
    if (act === "job") {
      void startJob(b);
      return;
    }
    if (act === "inspect") {
      void inspect(b);
      return;
    }
    if (act === "home") {
      const p = shownProperty;
      if (p) enterHome(p.id, {
        post: Api.post, key: newKey, look: () => myLook() ?? { body: 0 }, message,
        onMoney: (cash, bank) => { if (me) showPlayer({ ...me, cash, bank }); },
        onBuy: () => { void showProperty(p.id); },
      });
      return;
    }
    if (act === "sheet-cancel") {
      closePanel();
      return;
    }
    if (act === "claim") {
      openAuth(true, true);
      return;
    }
    if (act === "explore") {
      closePanel();
      searchInput.focus();
      return;
    }
    if (act === "rename") {
      const name = await askText("Name your business", "Everyone sees this name on the map card and in search. Letters, digits, spaces and & ' . , - only. Leave it empty to go back to the old name.",
        "Save name", shownProperty?.name ?? "");
      if (name === null) return;
      try {
        await Api.post(`/api/properties/${openProperty}/name`, { name, key: newKey() });
        toast(name ? `It is called ${name} now.` : "Back to its old name.", "good");
      } catch (err) {
        toast(message(err), true);
      }
      await showProperty(openProperty);
      $("panel").scrollTop = 0;   // the new name is at the top of the card
      return;
    }
    if (act === "sell" && !(await ask("Sell this property?", "You get back part of its value plus any unpaid income.", "Sell", true))) return;
    b.disabled = true;
    try {
      // a request key: if this is sent twice (a double tap, a retry), the server does it once (OkayGuard, migration 020)
      const r = await Api.post<ActionReply>(`/api/properties/${openProperty}/${act}`, { key: newKey() });
      showPlayer(r.player);
      shownProperty = r.property;
      openPanel(propertyHtml(r.property));
      map.setOwner(r.property.id, r.property.owner ? r.property.owner.id : null);
      toast(act === "buy" ? `Bought for ${money(r.amount)}. It earns ${money(r.property.incomePerHour - r.property.expensesPerHour)} an hour.`
        : act === "sell" ? `Sold for ${money(r.amount)}.` : `Upgraded for ${money(r.amount)}.`, "good");
    } catch (err) {
      if (!(await guestGate(err))) toast(message(err), true);
      void showProperty(openProperty);
    }
    return;
  }
  const li = target.closest<HTMLElement>("li[data-id]");
  if (li) {
    map.flyTo(Number(li.dataset.lon), Number(li.dataset.lat), 18, sheetOffset());
    void showProperty(Number(li.dataset.id));
  }
});

map.onSelect((id) => {
  if (id && !$("talk").hidden) hideTalk();   // another thing tapped: that one is selected instead
  if (id) void showProperty(id);
  else closePanel();
});

// ---- movement (docs/MOVEMENT.md): where the player is, journeys, the travel sheet, in-person actions

let travel: TravelState | null = null;
let myWhere: { loc: [number, number] | null; route: number[] | null; depart: number; arrive: number } = { loc: null, route: null, depart: 0, arrive: 0 };
let shownProperty: Property | null = null;
// The shown property's market (server migration 110, GET /api/places/city/market/<id>): for sale (at its price), for
// rent only (a flat in it, by the hour) or not available; a land plot. An older server has no answer: the card is as
// before (for sale at its value).
interface Market { id: number; market: "sale" | "rent" | "none"; land: boolean; free: boolean; price: number | null;
  rent: { tier: string; label: string; perHour: number; minLevel?: number } | null }
let shownMarket: Market | null = null;
const getMarket = (id: number): Promise<Market | null> => Api.get<Market>(`/api/places/city/market/${id}`).catch(() => null);
let modes: TravelMode[] | null = null;
let arrivalTimer = 0;
let sheet: { dest: { lon: number; lat: number; property?: number; label: string }; points: number[]; meters: number;
             mode: string; into: boolean } | null = null;
const PRESENCE_M = 60;   // presence.metres on the server

const newKey = (): string => {
  try {
    if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  } catch {
    // not a secure context
  }
  return Array.from({ length: 24 }, () => "abcdefghijklmnopqrstuvwxyz0123456789"[Math.floor(Math.random() * 36)]).join("");
};

// The browser clock (performance.now) for a server time, using the server's "now" in the same answer.
function perfOf(iso: string, serverNow: string, received: number): number {
  return received + (Date.parse(iso) - Date.parse(serverNow));
}

function applyTravel(st: TravelState | null): void {
  const before = travel;
  travel = st;
  window.clearTimeout(arrivalTimer);
  const received = performance.now();
  const trip = st?.trip ?? null;
  map.setCharacter(st?.loc ? [st.loc[0]!, st.loc[1]!] : null, trip && st ? {
    route: trip.route, depart: perfOf(trip.departAt, st.now, received), arrive: perfOf(trip.arriveAt, st.now, received),
  } : null);
  // what the other players see of me (maplive.ts)
  myWhere = { loc: st?.loc ? [st.loc[0]!, st.loc[1]!] : null, route: trip?.route ?? null,
    depart: trip && st ? perfOf(trip.departAt, st.now, received) : 0, arrive: trip && st ? perfOf(trip.arriveAt, st.now, received) : 0 };
  const job = st?.job ?? null;
  $("startpick").hidden = true;
  if (me && st && !st.loc) void openStart();
  $("btn-findme").hidden = !st || (!st.loc && !trip);
  $("btn-home").hidden = !st?.home;
  $("travelbar").hidden = !trip && !job;
  $("travel-cancel").hidden = !trip;
  if (job && st) {
    $("travel-to").textContent = job.label;
    const wait = perfOf(job.doneAt, st.now, received) - performance.now();
    arrivalTimer = window.setTimeout(() => void loadTravel(), Math.max(200, wait + 300));
    jobTimes = { start: perfOf(job.startedAt, st.now, received), end: perfOf(job.doneAt, st.now, received), pay: job.pay };
    tickTravel();
  } else {
    if (jobTimes && before?.job && st) {
      toast(`${before.job.label}: done. +${money(before.job.pay)}`, "good");
      void loadMe();
    }
    jobTimes = null;
  }
  // the walk as a mini-game (walkgame.ts, server 075): it opens as a walk starts; the bar's button opens it again
  // (a trip by car or by bicycle opens the same street, the player at the wheel or on the bike)
  watchBtn().hidden = !trip || !SCENE_MODES.has(trip.mode);
  if (trip && SCENE_MODES.has(trip.mode) && (!before?.trip || before.trip.id !== trip.id) && walkOpen() !== trip.id) void openWalk(walkHooks);
  if (!trip && walkOpen() !== null && !before?.trip) closeWalk();
  if (trip && st) {
    $("travel-to").textContent = `${trip.mode === "car" ? "Driving" : trip.mode === "bicycle" ? "Cycling" : "Walking"} to ${trip.toLabel}`;
    const wait = perfOf(trip.arriveAt, st.now, received) - performance.now();
    arrivalTimer = window.setTimeout(() => void loadTravel(), Math.max(200, wait + 250));
    tickTravel();
  } else if (before?.trip && st && !trip) {
    toast(`You arrived at ${before.trip.toLabel}.`, "good");
    if (shownProperty && !$("panel").hidden && openProperty === shownProperty.id) openPanel(propertyHtml(shownProperty));
    // walked there from a place's card ("Walk there"): its card again, now with what can be done there in person
    // (for the casino, the quarantine zone and the yard: Go in)
    const target = walkTarget;
    walkTarget = null;
    const at = map.characterAt();
    if (target && at && metersBetween(at, [target.lon, target.lat]) <= PLACE_REACH_M) showPlaceCard(target);
  }
}

const walkHooks: WalkHooks = {
  get: Api.get,
  post: Api.post,
  look: () => myLook() ?? { body: 0 },
  // at the wheel or on the bike: the same confirmed look the player walks in (the accepted inventory's clothes, cached
  // by npclooks; null until the wardrobe is in, then the walk falls back to the body)
  rideLook: () => myWardrobeLook(myLook()?.body ?? 0),
  onCash: (cash) => { if (me && me.cash !== cash) showPlayer({ ...me, cash }); },
  message,
};
let watchEl: HTMLButtonElement | null = null;
function watchBtn(): HTMLButtonElement {
  if (watchEl) return watchEl;
  watchEl = document.createElement("button");
  watchEl.type = "button";
  watchEl.id = "travel-watch";
  watchEl.className = "ghost small";
  watchEl.textContent = "Play the walk";
  watchEl.hidden = true;
  watchEl.addEventListener("click", () => void openWalk(walkHooks));
  $("travelbar").insertBefore(watchEl, $("travel-cancel"));
  return watchEl;
}

async function loadTravel(): Promise<void> {
  if (!Api.signedIn()) return;
  try {
    const st = await Api.get<TravelState>("/api/travel");
    applyTravel(st);
    // the map opens zoomed in on you (owner: "be automatically zoomed in"), at street level
    const at: [number, number] | null = st.loc && st.loc.length >= 2 ? [st.loc[0]!, st.loc[1]!] : st.home ? [st.home.lon, st.home.lat] : null;
    if (at && map.currentZoom < 15.5) map.flyTo(at[0], at[1], 16.5);
  } catch {
    // shown next time
  }
}

let jobTimes: { start: number; end: number; pay: number } | null = null;

function tickTravel(): void {
  if (jobTimes && !travel?.trip) {
    const now = performance.now(), f = Math.max(0, Math.min(1, (now - jobTimes.start) / Math.max(1, jobTimes.end - jobTimes.start)));
    $("travel-left").textContent = `${durationText(Math.max(0, (jobTimes.end - now) / 1000))} left · ${money(jobTimes.pay)} when done`;
    $("travel-progress").style.width = `${(f * 100).toFixed(1)}%`;
    return;
  }
  const trip = travel?.trip;
  if (!trip) return;
  const f = map.journeyProgress() ?? 0;
  const left = Math.max(0, trip.lengthM * (1 - f));
  const secs = Math.max(0, (Date.parse(trip.arriveAt) - Date.parse(trip.departAt)) / 1000 * (1 - f));
  $("travel-left").textContent = `${distanceText(left)} · ${durationText(secs)} left`;
  $("travel-progress").style.width = `${(f * 100).toFixed(1)}%`;
}
window.setInterval(tickTravel, 250);

// The travel part of the property card: where you are relative to it (a line), and the small buttons it gives.
function travelBits(p: Property): { line: string; buttons: string[] } {
  if (!me || !travel) return { line: "", buttons: [] };
  if (!travel.loc) return { line: `<p class="lock">${icon("map")}Choose where you start: tap any street on the map.</p>`, buttons: [] };
  if (travel.trip) return { line: `<p class="lock">${icon("walk")}You are on your way to ${esc(travel.trip.toLabel)}.</p>`, buttons: [] };
  // The server decides who is there (distance to the building's outline); this is only a guess from its centre.
  const d = metersBetween([travel.loc[0]!, travel.loc[1]!], [p.lon, p.lat]);
  const close = d <= PRESENCE_M + Math.sqrt(p.areaM2) / 2;
  // inside it (or at its walls): where a walk to it ends (server 068)
  const at = map.walkInPoint(travel.loc[0]!, travel.loc[1]!, p.id, 10);
  if (d <= 25 || (at && at[0] === travel.loc[0] && at[1] === travel.loc[1])) {
    return { line: `<p class="here">${icon("check")}You are here.</p>`, buttons: [`<button class="ghost" data-act="inspect">${icon("eye")}Inspect</button>`] };
  }
  return { line: "", buttons: [`<button class="ghost" data-act="walk">${icon("walk")}Walk · ${distanceText(d)}</button>`,
    ...(close ? [`<button class="ghost" data-act="inspect">${icon("eye")}Inspect</button>`] : [])] };
}

async function getModes(): Promise<TravelMode[]> {
  if (!modes) modes = await Api.get<TravelMode[]>("/api/travel/modes");
  return modes;
}

function sheetHtml(): string {
  if (!sheet || !modes) return skeleton;
  const rows = modes.map((m) => {
    const est = estimate(sheet!.meters, m);
    const tooFar = sheet!.meters > m.maxKm * 1000;
    const ok = m.available && !tooFar;
    const why = !m.available ? (m.reason ?? "not open") : tooFar ? `at most ${m.maxKm} km` : "";
    return `<li class="${ok ? (m.mode === sheet!.mode ? "on" : "") : "off"}">
      <b>${esc(m.label)}<small>${ok ? durationText(est.seconds) : esc(why)}</small></b>
      ${ok ? `<span class="num">${est.cost > 0 ? money(est.cost) : "Free"}</span>
        <button class="${m.mode === sheet!.mode ? "gold" : "ghost"} small" data-act="mode" data-mode="${esc(m.mode)}">${m.mode === sheet!.mode ? "Chosen" : "Choose"}</button>`
        : icon("lock")}</li>`;
  }).join("");
  const chosen = modes.find((m) => m.mode === sheet!.mode);
  const est = chosen ? estimate(sheet.meters, chosen) : null;
  return `<h2>${esc(sheet.dest.label)}</h2>
    <p class="sub">${distanceText(sheet.meters)} by the streets${est ? " · arrive in " + durationText(est.seconds) : ""}</p>
    <h3>How to get there</h3>
    <ul class="modes">${rows}</ul>
    <div class="actions">
      <button class="gold big" data-act="go" ${chosen?.available ? "" : "disabled"}>Go${est ? " · " + (est.cost > 0 ? money(est.cost) : "free") : ""}</button>
      <button class="ghost" data-act="sheet-cancel">Not now</button>
    </div>`;
}

async function openTravelSheet(dest: { lon: number; lat: number; property?: number; label: string }): Promise<void> {
  const from = map.characterAt();
  if (!travel?.loc || !from) return;
  if (travel.trip) {
    toast("You are already on your way. Stop first to go somewhere else.", true);
    return;
  }
  // into the building when the destination is one (server 068): the route ends inside, not on the street outside
  const plan_ = (): ReturnType<typeof findRoute> => {
    const door = map.walkInPoint(dest.lon, dest.lat, dest.property ?? 0);
    // out through the door of the building we stand in, in through the destination's
    const fromRing = map.buildingRing(from[0], from[1]);
    const toRing = door ? map.buildingRing(door[0], door[1], dest.property ?? 0) : null;
    return findRoute(map.roadLines(), from, door ?? [dest.lon, dest.lat], 8000, door !== null, fromRing, toRing);
  };
  // every street between here and there (not only those on screen), and the buildings at both ends
  openProperty = 0;
  openPanel(`<h2>${esc(dest.label)}</h2><p class="sub">Finding the way there…</p>`);
  await Promise.all([
    map.loadAround("roads", from, [dest.lon, dest.lat]),
    map.loadAround("buildings", from, from, 0.0015, 20, 6000),
    map.loadAround("buildings", [dest.lon, dest.lat], [dest.lon, dest.lat], 0.0015, 20, 6000),
  ]);
  if (travel?.trip) return;
  let plan = plan_();
  // the streets in between may still be loading: show the sheet waiting and try again as they arrive
  for (let tries = 0; !plan && tries < 10; tries++) {
    if (tries === 0) {
      // streets load only for what the map shows from zoom 15: show the way there (both ends, at street zoom)
      map.flyTo((from[0] + dest.lon) / 2, (from[1] + dest.lat) / 2, Math.max(15, map.currentZoom), sheetOffset());
      openProperty = 0;
      openPanel(`<h2>${esc(dest.label)}</h2><p class="sub">Finding the way there: loading the streets in between…</p>`);
    }
    await new Promise((r) => window.setTimeout(r, 1500));
    if (travel?.trip) return;
    plan = plan_();
  }
  if (!plan) {
    closePanel();
    toast("No way there by the streets that are loaded. Try somewhere closer.", true);
    return;
  }
  sheet = { dest, points: plan.points, meters: plan.meters, mode: "walk", into: plan.into };
  map.setPreview(plan.points);
  openProperty = 0;
  map.select(dest.property ?? 0);
  openPanel(skeleton);
  try {
    await getModes();
  } catch (e) {
    toast(message(e), true);
  }
  if (sheet) openPanel(sheetHtml());
}

function chooseMode(mode: string): void {
  if (!sheet) return;
  sheet.mode = mode;
  openPanel(sheetHtml());
}

async function startTravel(b: HTMLButtonElement): Promise<void> {
  if (!sheet) return;
  if (!inPlay(sheet.dest.lon, sheet.dest.lat)) { toast(LOCKED_LINE); return; }
  b.disabled = true;
  const s = sheet;
  try {
    const go = (points: number[]): Promise<TravelState> => Api.post<TravelState>("/api/travel", {
      mode: s.mode, points: chunkPairs(points), key: newKey(),
      to: s.dest.property ? { property: s.dest.property } : { lon: s.dest.lon, lat: s.dest.lat },
    });
    let st: TravelState;
    try {
      st = await go(s.points);
    } catch (err) {
      // a server without the walk into buildings (before 068): stop on the street outside, as before
      if (!s.into || !/leaves the streets/.test(message(err))) throw err;
      st = await go(s.points.slice(0, -2));
    }
    closePanel();
    applyTravel(st);
    if (st.trip) {
      // keep the walk in view: centre on the middle of the route
      const r = st.trip.route, mid = Math.floor(r.length / 4) * 2;
      map.flyTo(r[mid]!, r[mid + 1]!, Math.max(map.currentZoom, 16));
    }
    if (st.trip) toast(`On your way to ${st.trip.toLabel}: ${durationText((Date.parse(st.trip.arriveAt) - Date.parse(st.trip.departAt)) / 1000)}.`);
  } catch (err) {
    if (!(await guestGate(err))) toast(message(err), true);
    b.disabled = false;
  }
}

const chunkPairs = (flat: number[]): number[][] => {
  const out: number[][] = [];
  for (let i = 0; i + 1 < flat.length; i += 2) out.push([flat[i]!, flat[i + 1]!]);
  return out;
};

async function inspect(b: HTMLButtonElement): Promise<void> {
  if (!shownProperty) return;
  b.disabled = true;
  try {
    const i = await Api.get<Inspection>(`/api/travel/inspect?id=${shownProperty.id}`);
    const box = document.getElementById("inspection");
    if (box) box.innerHTML = `<h3>Up close</h3><ul class="notes">${i.notes.map((n) => `<li>${esc(n)}</li>`).join("")}</ul>
      <dl class="kv">${row("Upkeep / hour", money(i.upkeepPerHour))}${row("Security", i.security)}${row("Storage", num(i.storage))}</dl>`;
    b.remove();
    showPropTab("overview");   // (what was seen is in the Overview tab)
  } catch (err) {
    toast(message(err), true);
    b.disabled = false;
  }
}

map.onStreet(async (lon, lat) => {
  if (!me || !travel) return;
  if (!inPlay(lon, lat)) { toast(LOCKED_LINE); return; }   // (095: only Ontario is open)
  if (!travel.loc) {
    if (map.currentZoom < 15) {
      toast("Zoom in until the streets show, then tap one.");
      return;
    }
    if (await ask("Start here?", "This is where your character will stand. You can walk anywhere from here.", "Start here")) {
      try {
        applyTravel(await Api.post<TravelState>("/api/travel/place", { lon, lat }));
        toast("This is where you start. Tap a building or a street to walk there.", "good");
      } catch (err) {
        toast(message(err), true);
      }
    }
    return;
  }
  // (a tap that does nothing says why)
  if (travel.trip) { toast("You are already on your way. Stop first to go somewhere else."); return; }
  if (map.currentZoom < 15) { toast("Zoom in until the streets show, then tap where to go."); return; }
  const from = map.characterAt();
  if (from && metersBetween(from, [lon, lat]) < 15) return;
  void openTravelSheet({ lon, lat, label: "This street" });
});

// ---- street life (docs/STREET_LIFE.md, server migration 025): people on the street, in person only. A tap on a dot
// opens what you can do with them; the server decides every outcome. Pickpocketing and mugging are short games the
// server sets and checks.

const TALK_M = 30;
let talkWith: { p: Person; lon: number; lat: number; contact: StreetContact | null; occupation?: string; ageRange?: string } | null = null;
let followTimer = 0;
const REL_TEXT = (r: number): string => (r >= 6 ? "a friend" : r >= 3 ? "knows you" : r > 0 ? "met you" : r < -2 ? "dislikes you" : "");

function hideTalk(): void {
  $("talk").hidden = true;
  map.selectPerson(null);
  $("talk-info").hidden = true;
  if (talkWith) map.releasePerson(talkWith.p.id);   // they walk on
  talkWith = null;
}

function talkHead(): void {
  if (!talkWith) return;
  const { p, contact } = talkWith;
  const mood = contact?.mood ?? p.mood;
  const dot = $("talk-dot");
  dot.className = `pdot ${p.kind === "police" ? "police" : ""}`;
  dot.style.background = p.kind === "police" ? "" : p.gang ? p.gang.colour : MOOD_COLOUR[mood as keyof typeof MOOD_COLOUR] ?? "#888";
  $("talk-name").textContent = p.kind === "traffic" ? "A car" : p.kind === "car" ? "Police patrol" : p.kind === "police" ? `Officer ${p.name.split(" ")[1]}`
    : p.kind === "firefighter" ? `Firefighter ${p.name.split(" ")[0]}` : p.kind === "paramedic" ? `Paramedic ${p.name.split(" ")[0]}`
    : p.kind === "firetruck" || p.kind === "ambulance" ? p.name : contact?.name ?? p.name;
  $("talk-mood").textContent = p.kind === "traffic" ? "Driving by" : p.gang ? p.gang.name : p.kind === "walker" ? MOOD_TEXT[mood as keyof typeof MOOD_TEXT] ?? mood
    : p.kind === "firefighter" || p.kind === "paramedic" || p.kind === "firetruck" || p.kind === "ambulance" ? (p.responding ? "On a call" : "On duty")
    : p.responding ? "Answering a call" : "On patrol";
  $("talk-mood").dataset.mood = p.kind === "walker" || p.kind === "gang" ? mood : "police";
  $("talk-rel").textContent = contact ? [REL_TEXT(contact.rel), contact.recruited ? "with you" : ""].filter(Boolean).join(" · ") : "";
  // their figure, doing what they are doing: on the phone, chasing, coming to a call, or talking with you
  const fig = $("talk-fig");
  if (p.kind === "walker" || p.kind === "police" || p.kind === "gang" || p.kind === "firefighter" || p.kind === "paramedic") {
    const key = p.id;
    if (fig.dataset.key !== key) {
      fig.dataset.key = key;
      // the 3D character (person3d.ts): the same person for the same id
      previewPerson(fig, p.id, p.kind, window.innerWidth <= 640 ? 90 : 113);
    }
    fig.hidden = false;
    dot.hidden = true;
  } else {
    fig.hidden = true;
    fig.innerHTML = "";
    fig.dataset.key = "";
    dot.hidden = false;
  }
}

function talkActs(): void {
  if (!talkWith) return;
  const { p, lon, lat } = talkWith;
  const from = map.characterAt();
  const far = !from ? null : metersBetween(from, [lon, lat]);
  const b = (act: string, label: string, cls = "ghost"): string => `<button type="button" class="${cls}" data-street="${act}">${label}</button>`;
  let html = "";
  if (!me || !travel?.loc) {
    $("talk-line").textContent = "Choose where you start first, then walk up to people.";
  } else if (p.unit) {
    $("talk-line").textContent = `“${p.line}”`;
  } else if (p.kind === "car" || p.kind === "traffic") {
    $("talk-line").textContent = p.kind === "car" ? "The patrol car rolls on by." : "Someone on their way somewhere. (Cars you can take come later.)";
  } else if (p.kind === "firetruck" || p.kind === "ambulance") {
    // the emergency services' vehicles (owner, 2026-12-16): on a call they race past, otherwise back to the station
    $("talk-line").textContent = p.kind === "firetruck" ? (p.responding ? "The fire engine tears past, sirens wailing." : "The fire engine heads back to the station.")
      : (p.responding ? "The ambulance speeds by, lights flashing. Someone needs help." : "An ambulance rolls by, between calls.");
  } else if ((p.kind === "firefighter" || p.kind === "paramedic") && far !== null && far <= TALK_M) {
    // the crews: a word with them (on a call, they have no time), and the paramedics point you to a hospital
    $("talk-line").textContent = p.responding ? (p.kind === "firefighter" ? "“Not now, we're on a call!”" : "“Sorry, someone's hurt. Got to go!”") : `“${p.line}”`;
    if (!p.responding) html += b("crewtalk", "Talk") + (p.kind === "paramedic" ? b("crewhelp", "I'm hurt") : b("crewfire", "Report a fire"));
  } else if (far === null || far > TALK_M) {
    $("talk-line").textContent = `Too far away${far !== null ? ` (${distanceText(far)})` : ""}. Walk within ${TALK_M} m to talk.`;
    if (!travel.trip) html += b("walkover", "Walk over", "gold");
  } else if (p.kind === "police") {
    // officers (070): your standing, turning yourself in, reporting a crime you saw, informing on a gang
    html += b("talk", "Talk") + b("record", "Am I in trouble?") + b("report", "Report a crime") + b("tip", "Tip off a gang")
      + (wantedNow > 0 ? b("surrender", "Turn yourself in", "ghost crime") : "");
  } else if (p.kind === "gang") {
    html += b("talk", "Talk") + b("compliment", "Show respect") + b("ask_police", "Seen any police?") + b("insult", "Insult") + b("recruit", "Recruit")
      + b("pickpocket", me.guest ? emo("🔒", "lock") + " Pickpocket" : "Pickpocket", "ghost crime") + b("mug", me.guest ? emo("🔒", "lock") + " Mug" : "Mug", "ghost crime")
      + b("threaten", me.guest ? emo("🔒", "lock") + " Threaten" : "Threaten", "ghost crime");
  } else {
    html += b("talk", "Talk") + b("directions", "Directions") + b("give", "Give money") + b("compliment", "Compliment")
      + b("number", "Ask for their number") + b("trade", "Trade") + b("ask_police", "Seen any police?")
      + b("insult", "Insult") + b("hire", "Ask for work") + b("recruit", "Recruit")
      + b("pickpocket", me.guest ? emo("🔒", "lock") + " Pickpocket" : "Pickpocket", "ghost crime") + b("mug", me.guest ? emo("🔒", "lock") + " Mug" : "Mug", "ghost crime")
      + b("threaten", me.guest ? emo("🔒", "lock") + " Threaten" : "Threaten", "ghost crime");
  }
  html += b("follow", "Follow") + b("ignore", "Ignore");
  $("talk-acts").innerHTML = html;
}

map.onPerson((p: Person, lon, lat) => {
  window.clearInterval(followTimer);
  $("placecard").hidden = true;
  if (talkWith && talkWith.p.id !== p.id) map.releasePerson(talkWith.p.id);
  talkWith = { p, lon, lat, contact: null };
  if (p.kind !== "traffic" && p.kind !== "firetruck" && p.kind !== "ambulance") map.holdPerson(p.id);   // they stop and stay while you deal with them (vehicles drive on)
  map.selectPerson(p.id);
  $("talk-line").textContent = "";
  $("talk-extra").innerHTML = "";
  $("ptip").hidden = true;
  talkHead();
  talkActs();
  void lookAt(p);
  const card = $("talk");
  card.hidden = false;
  card.classList.remove("pop");
  void card.offsetWidth;
  card.classList.add("pop");
});
$("talk-close").addEventListener("click", hideTalk);

// What you can see of someone (server: street_look): who they look like, and the risk and reward of a crime against
// them; how many people are watching and how near the police are come from the street drawn round them.
async function lookAt(p: Person): Promise<void> {
  const info = $("talk-info");
  info.hidden = true;
  if (!me || !travel?.loc || (p.kind !== "walker" && p.kind !== "gang")) return;   // in person only
  const from = map.characterAt();
  if (!from || metersBetween(from, [talkWith?.lon ?? 0, talkWith?.lat ?? 0]) > TALK_M) return;
  const body = streetBody({});
  if (!body) return;
  let l: StreetLook;
  try {
    l = await Api.post<StreetLook>("/api/street/look", body);
  } catch {
    return;   // gone, or an older server: the panel works without the details
  }
  if (!talkWith || talkWith.p.id !== p.id) return;
  talkWith.contact = l.contact;
  talkWith.occupation = l.occupation;   // their figure dresses for it
  talkWith.ageRange = l.ageRange;
  talkHead();
  const near = map.around(talkWith.lon, talkWith.lat, 40);
  const row = (k: string, v: string): string => `<dt>${k}</dt><dd>${esc(v)}</dd>`;
  info.innerHTML = row("Looks like", `${l.occupation}, ${l.ageRange}`) + row("Doing", l.doing) + row("Dressed", l.wealth)
    + row("Carrying", l.carrying.length ? l.carrying.join(", ") : "nothing you can see") + row("Paying attention", l.alertness)
    + row("If crossed", l.reaction) + row("Company", near.people > 1 ? `in a group of ${near.people}` : "alone")
    + row("Watching", near.people ? `${near.people} ${near.people === 1 ? "person" : "people"} nearby` : "no one")
    + row("Police", Number.isFinite(near.police) ? `${distanceText(near.police)} away` : "none in sight")
    + (l.recognises ? row("Knows you", "they recognise you") : "")
    + `<div class="odds">Risk <span class="lvl ${l.risk}">${l.risk}</span> Reward <span class="lvl ${l.reward}">${l.reward}</span></div>`;
  info.hidden = false;
}

// A tooltip for the mouse over someone: name, how they seem, gang.
map.onHover((p, x, y) => {
  const tip = $("ptip");
  if (!p || p.kind === "traffic" || !$("talk").hidden) {
    tip.hidden = true;
    return;
  }
  const emergency = p.kind === "firefighter" || p.kind === "paramedic" || p.kind === "firetruck" || p.kind === "ambulance";
  const what = p.gang ? p.gang.name : p.kind === "car" ? "Police patrol" : p.kind === "police" ? (p.responding ? "Answering a call" : "On patrol")
    : emergency ? `${p.kind === "firefighter" ? "Firefighter" : p.kind === "paramedic" ? "Paramedic" : p.kind === "firetruck" ? "Fire service" : "Ambulance service"} · ${p.responding ? "on a call" : "on duty"}`
    : MOOD_TEXT[p.mood];
  tip.innerHTML = `<b>${esc(p.kind === "car" ? "Police patrol" : p.name)}</b>${esc(what)}${p.calling ? " · on the phone to the police" : ""}`;
  if (p.kind !== "car" && p.kind !== "firetruck" && p.kind !== "ambulance") {
    // a small still figure of them (the same person as on their card)
    const box = document.createElement("div");
    box.className = "figbox";
    tip.prepend(box);
    previewPerson(box, p.id, p.kind, 50, true);
  }
  tip.style.left = `${Math.min(x + 14, window.innerWidth - 250)}px`;
  tip.style.top = `${y + 14}px`;
  tip.hidden = false;
});

// The person's place now (they keep walking): what the server checks against where you are.
function streetBody(extra: Record<string, unknown>): Record<string, unknown> | null {
  if (!talkWith) return null;
  map.pinPerson(talkWith.p.id);
  const now = map.personPlace(talkWith.p.id);
  if (now) {
    talkWith.lon = now.lon;
    talkWith.lat = now.lat;
  }
  return { ped: talkWith.p.id, at: [talkWith.lon, talkWith.lat], name: talkWith.p.name, mood: talkWith.p.mood, key: newKey(),
    ...(talkWith.p.kind === "police" ? { as: "police" } : {}), ...extra };
}

function placeButton(pl: StreetPlace, label: string): string {
  return `<button type="button" class="ghost small" data-street="goto" data-lon="${pl.lon}" data-lat="${pl.lat}" data-prop="${pl.property}" data-label="${esc(pl.label)}">${icon("walk")}${esc(label)}</button>`;
}

async function streetAct(action: string, extra: Record<string, unknown> = {}): Promise<void> {
  const body = streetBody({ action, ...extra });
  if (!body || !talkWith) return;
  try {
    const r = await Api.post<StreetReply>("/api/street/act", body);
    talkWith.contact = r.contact;
    talkHead();
    $("talk-line").textContent = r.line ? `“${r.line}”` : "";
    let extraHtml = "";
    if (r.hint) extraHtml += placeButton(r.hint, `Go to ${r.hint.label}`);
    if (r.place) {
      extraHtml += placeButton(r.place, `Walk to ${r.place.label}`);
      void openTravelSheet({ lon: r.place.lon, lat: r.place.lat, property: r.place.property, label: r.place.label });
    }
    $("talk-extra").innerHTML = extraHtml;
    if (me && r.cash !== me.cash) showPlayer({ ...me, cash: r.cash, reputation: r.reputation });
    showStreet(r.wanted, null, r.task);
    void loadStreet();   // a witness may have called the police
  } catch (err) {
    if (await guestGate(err)) return;
    $("talk-line").textContent = message(err);
    // gone after all (a page left open for a long time): say so, then close
    if (err instanceof Api.ApiError && err.status === 410) window.setTimeout(hideTalk, 2500);
  }
}

$("talk").addEventListener("click", async (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-street]");
  if (!t || !talkWith) return;
  const act = t.dataset.street!;
  if (act === "ignore") {
    hideTalk();
    return;
  }
  if (act === "follow") {
    const id = talkWith.p.id;
    hideTalk();
    window.clearInterval(followTimer);
    let n = 0;
    followTimer = window.setInterval(() => {
      map.pinPerson(id);
      const at = map.personPlace(id);
      if (!at || ++n > 40) {
        window.clearInterval(followTimer);
        if (!at) toast("You lost sight of them.");
        return;
      }
      map.flyTo(at.lon, at.lat, Math.max(map.currentZoom, 17.5));
    }, 600);
    toast("Following them for a while. Tap the map to stop.");
    return;
  }
  if (act === "crewtalk" || act === "crewhelp" || act === "crewfire") {
    const p = talkWith.p;
    const lines: Record<string, string[]> = {
      crewtalk: p.kind === "firefighter"
        ? ["Twelve years on the job. Still love it.", "Most of our calls are kitchens. Watch your pans.", "We train every week. Ladders, hoses, the lot."]
        : ["Night shifts are the worst. Or the best, depending.", "We see the whole city from the back of that van.", "Look after yourself. Eat something."],
      crewhelp: ["We're between calls, but you look like you need a proper look-over. Get yourself to a hospital: they'll fix you up.",
        "Keep a first aid kit on you. For now, the hospital's your best bet."],
      crewfire: ["Where? ... Can't see any smoke. Thanks for keeping an eye out.", "We'll take a look on the way back. Cheers."],
    };
    const l = lines[act]!;
    $("talk-line").textContent = `“${l[Math.floor(Math.random() * l.length)]}”`;
    return;
  }
  if (act === "walkover") {
    const { lon, lat } = talkWith;
    hideTalk();
    void openTravelSheet({ lon, lat, label: "Over there" });
    return;
  }
  if (act === "goto") {
    const prop = Number(t.dataset.prop);
    const dest = { lon: Number(t.dataset.lon), lat: Number(t.dataset.lat), label: t.dataset.label ?? "There" };
    void openTravelSheet(prop ? { ...dest, property: prop } : dest);
    return;
  }
  if (act === "directions") {
    $("talk-extra").innerHTML = ["food", "shop", "hotel", "office", "nightlife", "work"]
      .map((k) => `<button type="button" class="ghost small" data-street="dir" data-to="${k}">${k[0]!.toUpperCase() + k.slice(1)}</button>`).join("");
    $("talk-line").textContent = "Where to?";
    return;
  }
  if (act === "dir") {
    await streetAct("directions", { to: t.dataset.to });
    return;
  }
  if (act === "give") {
    $("talk-extra").innerHTML = [10, 50, 100].map((v) => `<button type="button" class="ghost small" data-street="giveamt" data-amount="${v}">${money(v)}</button>`).join("");
    $("talk-line").textContent = "How much?";
    return;
  }
  if (act === "trade" || act === "tradebuy") {
    // trading (083): what they carry to sell today, bought one tap each; and selling them something of yours
    const body = streetBody({ action: act === "trade" ? "look" : "buy", ...(act === "tradebuy" ? { code: t.dataset.code } : {}) });
    if (!body) return;
    try {
      const r = await Api.post<{ line: string; stock: Array<{ code: string; label: string; price: number; sold: boolean }>; cash: number; bought?: string }>("/api/empire/street-trade", body);
      $("talk-line").textContent = `“${r.line}”`;
      $("talk-extra").innerHTML = (r.stock.length ? `<div class="talk-trade"><small>They sell</small>${r.stock.map((i) => `<button type="button" class="ghost small" data-street="tradebuy" data-code="${esc(i.code)}"${i.sold ? " disabled" : ""}>${esc(i.label)} <b>${i.sold ? "sold" : money(i.price)}</b></button>`).join("")}</div>` : "")
        + `<div class="talk-trade"><small>You sell</small><button type="button" class="ghost small" data-street="sell">Something of yours…</button></div>`;
      if (me && r.cash !== me.cash) showPlayer({ ...me, cash: r.cash });
      if (r.bought) { playSound("coin"); void inventory.peek(); }
    } catch (err) {
      if (await guestGate(err)) return;
      $("talk-line").textContent = message(err);
    }
    return;
  }
  if (act === "sell") {
    // what is in your pockets (not cash or your phone): pick one
    try {
      const v = await Api.post<{ me: { items: Array<{ kind: string; slot: number; qty: number }> } }>("/api/inv/me", {});
      const items = v.me.items.filter((i) => i.slot >= 0 && i.kind !== "cash" && !i.kind.startsWith("phone_"));
      const name = (k: string): string => k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase());
      $("talk-extra").innerHTML = items.length
        ? items.map((i) => `<button type="button" class="ghost small" data-street="sellslot" data-slot="${i.slot}">${esc(name(i.kind))}${i.qty > 1 ? ` ×${i.qty}` : ""}</button>`).join("")
        : "";
      $("talk-line").textContent = items.length ? "What are you selling?" : "You have nothing in your pockets to sell.";
    } catch (err) {
      $("talk-line").textContent = message(err);
    }
    return;
  }
  if (act === "sellslot") {
    await streetAct("sell", { slot: Number(t.dataset.slot) });
    void inventory.peek();
    return;
  }
  if (act === "giveamt") {
    await streetAct("give", { amount: Number(t.dataset.amount) });
    return;
  }
  if (act === "pickpocket" || act === "mug") {
    await startChallenge(act);
    return;
  }
  await streetAct(act);
});
// a tap on the empty map: whoever was selected is let go (a tap on someone else selects them instead)
map.onStreet(() => {
  window.clearInterval(followTimer);
  if (!$("talk").hidden) hideTalk();
});

// ---- wanted stars, jail and the errand under way

let errandTimer = 0;
let wantedNow = 0;
function showStreet(wanted: number, jailedUntil: string | null, task: StreetReply["task"] | undefined): void {
  wantedNow = wanted;
  map.setWanted(wanted);
  const w = $("wanted");
  if (jailedUntil && new Date(jailedUntil).getTime() > Date.now()) {
    w.textContent = `In jail until ${new Date(jailedUntil).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`;
    w.hidden = false;
  } else {
    w.textContent = "★".repeat(Math.max(0, Math.min(5, wanted)));
    w.title = `Wanted level ${wanted}: lie low and it fades`;
    w.hidden = wanted <= 0;
  }
  if (task === undefined) return;
  window.clearInterval(errandTimer);
  const e = $("errand");
  if (!task) {
    e.hidden = true;
    return;
  }
  const tick = (): void => {
    const left = (new Date(task.expiresAt).getTime() - Date.now()) / 1000;
    if (left <= 0) {
      e.hidden = true;
      window.clearInterval(errandTimer);
      return;
    }
    $("errand-text").textContent = `${errandText(task)} · ${money(task.pay)} · ${durationText(left)} left`;
  };
  tick();
  e.hidden = false;
  e.dataset.lon = String(task.lon);
  e.dataset.lat = String(task.lat);
  errandTimer = window.setInterval(tick, 1000);
}
$("errand-text").addEventListener("click", () => {
  const e = $("errand");
  void openTravelSheet({ lon: Number(e.dataset.lon), lat: Number(e.dataset.lat), label: $("errand-text").textContent ?? "Errand" });
});
// the phone (client/src/phone.ts): its own button and overlay; routes to places open the travel sheet here
initPhone({ toast, key: newKey, route: (d) => void openTravelSheet(d), refresh: () => void loadMe() });
// friends and parties (client/src/social.ts): their own button, panel and a map layer for party members
initGuard({ toast });
// staff roles (server migration 104, client/src/staff.ts and staffpanel.ts): the staff panel in the game menu, badges
// from the public staff list, and the ban screen for a page a ban signed out
initStaffPanel({ toast });
Api.onSessionRefused((old) => void checkBanned(old));
void refreshStaffList();
window.setInterval(() => { void refreshStaffList(); if (me) void refreshMyStatus(toast); }, 60000);
initSocial({ toast, key: newKey, route: (d) => void openTravelSheet(d), refresh: () => void loadMe(),
  view: () => ({ lon: map.centre[0], lat: map.centre[1], zoom: map.currentZoom }), me: () => me?.id ?? 0, guest: () => !me || me.guest });
// other players on the map, live (client/src/maplive.ts): their trips, names, chat bubbles and emotes
initMapLive({ me: () => (me && !me.guest ? { id: me.id, name: me.username, level: me.level } : null), view: () => ({ lon: map.centre[0], lat: map.centre[1], zoom: map.currentZoom }),
  where: () => myWhere, myAt: () => map.characterAt(), partyIds });
// character and training (client/src/training.ts): the stats screen and sessions at training places
initTraining({ toast, key: newKey, refresh: () => void loadMe(), name: () => me?.username ?? "", route: (d) => void openTravelSheet(d) });
initEmpire({ toast, key: newKey, refresh: () => void loadMe(), route: (d) => void openTravelSheet(d) });
// a phone: the tab bar along the bottom (client/src/tabbar.ts), over the buttons and sections above
initSideRail();
initTabBar();
// at the place: the errand's mini-game (client/src/errands.ts), checked and paid by the server
$("errand-done").addEventListener("click", () => void runErrand({ toast, key: newKey, done: () => {
  $("errand").hidden = true;
  window.clearInterval(errandTimer);
  void loadMe();
  void loadStreet();
} }));
// Notoriety (how well known you are on the street) and an open police report: a countdown until the police get there.
let reportTimer = 0, streetPoll = 0;
function showHeat(s: StreetStatus): void {
  const n = $("notoriety");
  n.textContent = `Notoriety ${Math.round(s.notoriety)}`;
  n.hidden = s.notoriety < 1;
  window.clearInterval(reportTimer);
  const r = s.report, chip = $("report");
  map.setReport(r);
  map.setUnits(s.units ?? [], s.now ?? new Date().toISOString());
  if (s.police) toast(s.police, /arrest|fine|Jail|seen you|ran from/.test(s.police) ? true : "good");
  const chasing = (s.units ?? []).some((u) => u.state === "chasing"), searching = (s.units ?? []).some((u) => u.state === "searching");
  if (!r && !(s.units ?? []).length) {
    chip.hidden = true;
  } else {
    const tick = (): void => {
      const left = r ? (Date.parse(r.dueAt) - Date.now()) / 1000 : 0;
      chip.innerHTML = chasing ? `${emo("🚨", "siren")} The police are after you: get out of sight` : left > 0 ? `${emo("📞", "phone")} ${esc(r!.reason)} · police in ${Math.ceil(left)} s`
        : searching ? "Police are searching the area" : "Police on the way";
      chip.classList.toggle("chase", chasing);
    };
    tick();
    chip.hidden = false;
    reportTimer = window.setInterval(tick, 1000);
  }
  showStop(s.stopped ?? null);
  // while the police are out, check often (they move, see and stop on the server); otherwise now and then
  window.clearTimeout(streetPoll);
  if ((s.units ?? []).length) streetPoll = window.setTimeout(() => void loadStreet(), 2000);
  else if (r || s.wanted > 0) streetPoll = window.setTimeout(() => void loadStreet(), r ? Math.max(3000, Math.min(15000, Date.parse(r.dueAt) - Date.now() + 1500)) : 30000);
}
// Stopped by an officer: pay them off, go quietly, or walk away (they chase you).
let stopTimer = 0;
function showStop(st: StreetStatus["stopped"] | null): void {
  const box = $("stop");
  window.clearInterval(stopTimer);
  if (!st) {
    box.hidden = true;
    return;
  }
  $("stop-who").textContent = st.officer;
  const fig = $("stop-fig");
  if (fig.dataset.unit !== String(st.unit)) {
    fig.dataset.unit = String(st.unit);
    previewPerson(fig, `unit:${st.unit}`, "police", window.innerWidth <= 640 ? 90 : 113);
  }
  $("stop-bribe").textContent = `Offer ${money(st.bribe)}`;
  const tick = (): void => {
    const left = Math.max(0, Math.ceil((Date.parse(st.until) - Date.now()) / 1000));
    $("stop-line").textContent = `"Hold it right there." They will take you in ${left > 0 ? `in ${left} s` : "now"} unless you deal with it. Walk away to run: they will chase you.`;
  };
  tick();
  stopTimer = window.setInterval(tick, 1000);
  box.hidden = false;
}
async function answerStop(action: "bribe" | "surrender"): Promise<void> {
  try {
    const r = await Api.post<PoliceAnswer>("/api/street/police", { action, key: newKey() });
    $("stop").hidden = true;
    toast(r.line, /looks the other way/.test(r.line) ? "good" : true);
    if (me) showPlayer({ ...me, cash: r.cash });
    showStreet(r.wanted, r.jailedUntil, undefined);
    void loadStreet();
  } catch (err) {
    toast(message(err), true);
  }
}
$("stop-bribe").addEventListener("click", () => void answerStop("bribe"));
$("stop-quiet").addEventListener("click", () => void answerStop("surrender"));
$("stop-run").addEventListener("click", () => {
  $("stop").hidden = true;
  toast("Run: walk away, out of their sight. They will come after you.", true);
});

async function loadStreet(): Promise<void> {
  if (!me) return;
  try {
    const s = await Api.get<StreetStatus>("/api/street/status");
    showStreet(s.wanted, s.jailedUntil, s.task);
    void inventory.peek();
    showHeat(s);
  } catch {
    // older server: no street status
  }
}

// Gang turf round where the map looks (server: street_gangs): asked again when the view moves to another part of town.
let turfAsked = "";
async function loadTurf(): Promise<void> {
  const c = map.centre;
  if (map.currentZoom < 15) return;
  const k = `${Math.round(c[0] * 20)}/${Math.round(c[1] * 20)}`;   // about every 5 km
  if (k === turfAsked) return;
  turfAsked = k;
  try {
    const g = await Api.post<StreetGangs>("/api/street/gangs", { lon: c[0], lat: c[1] });
    map.addTurf(g.gangs);
  } catch {
    turfAsked = "";   // an older server, or offline: try again later
  }
}
window.setInterval(() => void loadTurf(), 4000);

// ---- the challenges: our own little games, played in the page, checked by the server

const ARROW: Record<string, string> = { up: "↑", right: "→", down: "↓", left: "←" };

async function startChallenge(kind: "pickpocket" | "mug"): Promise<void> {
  const body = streetBody({ kind });
  if (!body) return;
  let ch: StreetChallenge;
  try {
    ch = await Api.post<StreetChallenge>("/api/street/challenge", body);
  } catch (err) {
    if (!(await guestGate(err))) $("talk-line").textContent = message(err);
    return;
  }
  $("talk").hidden = true;
  const answer = kind === "pickpocket" ? await playPickpocket(ch) : await playMug(ch);
  $("game").hidden = true;
  try {
    const r = await Api.post<StreetOutcome>("/api/street/resolve", { id: ch.id, key: newKey(), ...answer });
    toast(r.line, r.success ? "good" : true);
    if (me) showPlayer({ ...me, cash: r.cash });
    if (r.container) void inventory.open({ inv: r.container });   // what was in their pockets, to take
    showStreet(r.wanted, r.jailedUntil, undefined);
    map.scareAt(Number(body.at && (body.at as number[])[0]), Number(body.at && (body.at as number[])[1]));   // people run
    void loadStreet();
  } catch (err) {
    toast(message(err), true);
  }
  hideTalk();
}

// Pickpocket: watch their attention; when they look away, reach in. Reach in `taps` times; never while they watch.
function playPickpocket(ch: StreetChallenge): Promise<{ taps: number[] }> {
  return new Promise((resolve) => {
    $("game-title").textContent = "Pickpocket";
    $("game-help").textContent = `Wait until they look away, then reach in. ${ch.taps} times, never while they are watching.`;
    $("game-body").innerHTML = `<div class="eye" id="gp-eye">Watching</div><div class="attention"><i id="gp-att"></i></div>
      <button type="button" class="gold reach" id="gp-reach">Reach in · 0/${ch.taps}</button>`;
    $("game").hidden = false;
    const start = performance.now();
    const taps: number[] = [];
    let done = false, raf = 0;
    const inWindow = (t: number): boolean => ch.windows.some(([a, b]) => t >= a! && t <= b!);
    // attention: high, falling in the 250 ms before a window, low inside it, rising after
    const attention = (t: number): number => {
      let v = 1;
      for (const [a, b] of ch.windows) {
        if (t >= a! && t <= b!) return 0.08;
        if (t < a! && a! - t < 250) v = Math.min(v, 0.08 + (0.92 * (a! - t)) / 250);
        if (t > b! && t - b! < 200) v = Math.min(v, 0.08 + (0.92 * (t - b!)) / 200);
      }
      return v;
    };
    const finish = (): void => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      resolve({ taps });
    };
    const frame = (): void => {
      const t = performance.now() - start;
      const a = attention(t);
      $("gp-att").style.width = `${Math.round(a * 100)}%`;
      const eye = $("gp-eye");
      eye.classList.toggle("away", a < 0.3);
      eye.textContent = a < 0.3 ? "Looking away" : "Watching";
      $("game-time").style.transform = `scaleX(${Math.max(0, 1 - t / ch.timeMs)})`;
      if (t >= ch.timeMs) return finish();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    $("gp-reach").addEventListener("pointerdown", (e) => {
      e.preventDefault();
      if (done) return;
      const t = Math.round(performance.now() - start);
      taps.push(t);
      const hits = new Set(taps.filter(inWindow).map((x) => ch.windows.findIndex(([a, b]) => x >= a! && x <= b!))).size;
      $("gp-reach").textContent = `Reach in · ${hits}/${ch.taps}`;
      if (!inWindow(t) || hits >= ch.taps) setTimeout(finish, 150);
    });
  });
}

// Mug: size them up (the moves show for a moment), then make the moves in order before they run.
function playMug(ch: StreetChallenge): Promise<{ moves: Array<{ d: string; t: number }> }> {
  return new Promise((resolve) => {
    $("game-title").textContent = "Mug";
    $("game-help").textContent = "Remember the moves, then make them in order before they run.";
    $("game-body").innerHTML = `<div class="moves" id="gm-moves">${ch.moves.map((d) => `<span>${ARROW[d] ?? "?"}</span>`).join("")}</div>
      <div class="pad">${["up", "left", "down", "right"].map((d) => `<button type="button" class="ghost" data-d="${d}" disabled>${ARROW[d]}</button>`).join("")}</div>`;
    $("game").hidden = false;
    const start = performance.now();
    const moves: Array<{ d: string; t: number }> = [];
    let done = false, raf = 0, hidden = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      cancelAnimationFrame(raf);
      resolve({ moves });
    };
    const frame = (): void => {
      const t = performance.now() - start;
      if (!hidden && t >= ch.showMs) {
        hidden = true;
        $("gm-moves").innerHTML = ch.moves.map(() => "<span>?</span>").join("");
        for (const b of $("game-body").querySelectorAll<HTMLButtonElement>(".pad button")) b.disabled = false;
      }
      $("game-time").style.transform = `scaleX(${Math.max(0, 1 - t / ch.timeMs)})`;
      if (t >= ch.timeMs) return finish();
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    for (const b of $("game-body").querySelectorAll<HTMLButtonElement>(".pad button")) {
      b.addEventListener("pointerdown", (e) => {
        e.preventDefault();
        if (done || b.disabled) return;
        const d = b.dataset.d!;
        moves.push({ d, t: Math.round(performance.now() - start) });
        const spans = $("gm-moves").querySelectorAll("span");
        const k = moves.length - 1;
        if (spans[k]) {
          spans[k]!.textContent = ARROW[d] ?? "?";
          spans[k]!.classList.add("done");
        }
        if (d !== ch.moves[k] || moves.length >= ch.moves.length) setTimeout(finish, 150);
      });
    }
  });
}

$("btn-zoomin").addEventListener("click", () => map.zoomBy(1));
$("btn-zoomout").addEventListener("click", () => map.zoomBy(-1));
$("btn-findme").addEventListener("click", () => map.findMe(Math.max(map.currentZoom, 17)));   // (and follow again)
$("travel-cancel").addEventListener("click", async () => {
  try {
    applyTravel(await Api.post<TravelState>("/api/travel/cancel"));
    toast("You stopped where you were.");
  } catch (err) {
    toast(message(err), true);
  }
});

// ---- bills and decline (migration 021, docs/PROGRESSION.md section 7)

const BILL_NAMES: Record<string, string> = { tax: "Property tax", utilities: "Utilities", maintenance: "Maintenance",
  insurance: "Insurance", fees: "Building fees" };
const when = (iso: string | null): string => (iso ? new Date(iso).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" }) : "");

function billsHtml(b: PropertyBills): string {
  const lines = Object.entries(b.lines as Record<string, number>).filter(([, v]) => v > 0)
    .map(([k, v]) => row(BILL_NAMES[k] ?? k, money(v) + "/h")).join("");
  let warn = "";
  if (b.lien) warn = `<p class="lock bad">${icon("alert")}Tax lien: it cannot be sold or upgraded. Seized ${esc(when(b.seizeAt))} unless you pay.</p>`;
  else if (b.utilitiesOff) warn = `<p class="lock bad">${icon("alert")}Utilities cut off: it earns nothing. Tax lien ${esc(when(b.lienAt))}.</p>`;
  else if (b.owed > 0) warn = `<p class="lock bad">${icon("alert")}Overdue: utilities are cut off ${esc(when(b.cutoffAt))} unless you pay.</p>`;
  const works = b.worksUntil ? `<p class="lock">${icon("work")}Works under way until ${esc(when(b.worksUntil))}: no income meanwhile.</p>` : "";
  return `<h3>Bills</h3>
    ${warn}
    <dl class="kv">${lines}${row("Total", `<b>${money(b.perHour)}/h</b>`)}${b.owed > 0 ? row("Owed", `<span class="neg">${money(b.owed)}</span>`) : ""}</dl>
    <div class="actions">
      ${b.owed > 0 ? `<button class="gold" data-act="pay">Pay now · ${money(b.owed)}</button>` : ""}
      <button class="ghost small" data-act="insure">${b.insured ? "Cancel insurance" : "Insure it"}</button>
    </div>
    ${works}
    <h3>Upkeep</h3>
    <div class="actions">
      <button class="ghost" data-act="repair" ${b.condition >= 100 || b.worksUntil ? "disabled" : ""}>Repair +10 · ${money(b.repairCost)}</button>
      <button class="ghost" data-act="renovate" ${b.condition >= 90 || b.worksUntil ? "disabled" : ""}>Renovate · ${money(b.renovateCost)}</button>
    </div>
    <p class="src">Repairs are done in person. Bills are paid from your cash automatically when you have enough.</p>`;
}

async function loadBills(id: number): Promise<void> {
  try {
    const b = await Api.get<PropertyBills>(`/api/properties/${id}/bills`);
    const box = document.getElementById("bills");
    if (box && openProperty === id) box.innerHTML = billsHtml(b);
  } catch {
    // the card works without the bills
  }
}

async function billAction(act: string, btn: HTMLButtonElement): Promise<void> {
  if (!shownProperty) return;
  const id = shownProperty.id;
  if (act === "renovate" && !(await ask("Renovate?", "Works take 20 minutes, and it earns nothing meanwhile.", "Renovate"))) return;
  btn.disabled = true;
  try {
    const body: Record<string, unknown> = { key: newKey() };
    const b = await Api.post<PropertyBills>(`/api/properties/${id}/${act}`, body);
    const box = document.getElementById("bills");
    if (box && openProperty === id) box.innerHTML = billsHtml(b);
    toast(act === "pay" ? "Paid. Everything is back on." : act === "insure" ? (b.insured ? "Insured." : "Insurance cancelled.")
      : act === "repair" ? `Repaired: condition ${b.condition}.` : `Renovation started: condition ${b.condition} when done.`, "good");
    void loadMe();
  } catch (err) {
    toast(message(err), true);
    btn.disabled = false;
  }
}

// Warnings from the server about a property's bills: in-game, with Pay now.
async function billWarning(kind: string, payload: { property?: number; owed?: number }): Promise<void> {
  const owed = payload.owed ? money(payload.owed) : "";
  const text = kind === "property.seized" ? `The city seized one of your properties for ${owed} of unpaid bills.`
    : kind === "bills.lien" ? `Tax lien: ${owed} unpaid. Pay within a day or the city seizes it.`
    : kind === "bills.cutoff" ? `Utilities cut off: ${owed} unpaid, so it earns nothing.`
    : `A bill is overdue: ${owed}. Pay before the utilities are cut off.`;
  if (kind === "property.seized" || !payload.property) {
    toast(text, true);
    return;
  }
  if (await ask("Unpaid bills", text, "Pay now", true)) {
    try {
      await Api.post<PropertyBills>(`/api/properties/${payload.property}/pay`, { key: newKey() });
      toast("Paid. Everything is back on.", "good");
      void loadMe();
    } catch (err) {
      toast(message(err), true);
    }
  }
}

// ---- start, home, rent, odd jobs (docs/PROGRESSION.md)

let cities: StartCity[] | null = null;

// The player's own city, guessed from the browser (time zone city, language region); no permission prompt.
function guessCity(list: StartCity[]): StartCity | null {
  let tzCity = "", country = "";
  try {
    tzCity = (Intl.DateTimeFormat().resolvedOptions().timeZone.split("/").pop() ?? "").replace(/_/g, " ");
    const region = (navigator.language.split("-")[1] ?? "").toUpperCase();
    if (region) country = new Intl.DisplayNames(["en"], { type: "region" }).of(region) ?? "";
  } catch {
    // older browsers: no guess
  }
  return list.find((c) => c.name.toLowerCase() === tzCity.toLowerCase())
    ?? list.find((c) => c.country === country) ?? null;
}

function cityRow(c: StartCity): string {
  return `<li data-city="${c.id}"><b>${esc(c.name)}</b> <small>${esc([c.admin1, c.country].filter(Boolean).join(", "))}</small></li>`;
}

async function openStart(): Promise<void> {
  const dlg = $<HTMLDialogElement>("start");
  if (dlg.open) return;
  hideSplash();
  try {
    cities = (await Api.get<StartCity[]>("/api/travel/cities")).filter((c) => inPlay(c.lon, c.lat));   // (only Ontario is open)
  } catch {
    cities = [];
  }
  if (!cities.length) {
    $("startpick").hidden = false;   // no city loaded: the older "tap a street" start
    return;
  }
  // the made-up city (or a single city): no choice to make, start there at once (owner, 2026-12-18: "remove what city
  // they want. since its a custom map now")
  if (isCity() || cities.length === 1) { await startIn(cities[0]!.id); return; }
  // (the city picker comes after the title screen's Play, never over it)
  if (titleOpen()) { afterTitle(() => void openStart()); return; }
  const best = guessCity(cities);
  $("start-suggest").innerHTML = best ? `<div class="sugg">${icon("map")}<div><b>${esc(best.name)}</b><small>Suggested: it looks like you are near here</small></div>
    <button class="gold small" data-city="${best.id}">Start here</button></div>` : "";
  const fill = (): void => {
    const q = $<HTMLInputElement>("start-filter").value.trim().toLowerCase();
    const list = cities!.filter((c) => !q || `${c.name} ${c.admin1 ?? ""} ${c.country}`.toLowerCase().includes(q));
    $("start-list").innerHTML = list.length ? list.slice(0, 80).map(cityRow).join("")
      : `<li class="muted">Only Ontario is open for now. More of the world is coming.</li>`;
  };
  $<HTMLInputElement>("start-filter").oninput = fill;
  fill();
  dlg.showModal();
}

async function startIn(cityId: number): Promise<void> {
  try {
    const st = await Api.post<TravelState>("/api/travel/start", { city: cityId });
    $<HTMLDialogElement>("start").close();
    applyTravel(st);
    await loadMe();
    if (st.home) {
      cityCard(cities?.find((c) => c.id === cityId)?.name ?? "your new home");
      map.flyTo(st.home.lon, st.home.lat, 17.5);
      toast(`Welcome home: a run-down flat at ${st.home.label}, $${st.home.rentPerHour}/hour. Shops and restaurants nearby have odd jobs.`, "good");
    }
  } catch (err) {
    toast(message(err), true);
  }
}

for (const id of ["start-suggest", "start-list"]) {
  $(id).addEventListener("click", (e) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>("[data-city]");
    if (el) void startIn(Number(el.dataset.city));
  });
}
$("start").addEventListener("cancel", (e) => e.preventDefault());   // a city must be picked
$("start-locate").addEventListener("click", () => {
  if (!navigator.geolocation || !cities?.length) return;
  navigator.geolocation.getCurrentPosition((pos) => {
    // used only here, to find the nearest city; never sent or stored
    const here: [number, number] = [pos.coords.longitude, pos.coords.latitude];
    const near = [...cities!].sort((a, b) => metersBetween(here, [a.lon, a.lat]) - metersBetween(here, [b.lon, b.lat]))[0];
    if (near) $("start-suggest").innerHTML = `<div class="sugg">${icon("target")}<div><b>${esc(near.name)}</b><small>The nearest city on the map</small></div>
      <button class="gold small" data-city="${near.id}">Start here</button></div>`;
  }, () => toast("Your location is not available. Pick a city from the list.", true), { maximumAge: 600000, timeout: 10000 });
});

async function loadOffers(id: number): Promise<void> {
  if (!me) return;
  try {
    const o = await Api.get<PlaceOffer>(`/api/travel/offer?id=${id}`);
    const box = document.getElementById("offers");
    if (!box || openProperty !== id) return;
    let html = "";
    if (o.rent) {
      const r = o.rent;
      html += `<div class="offer">${icon("home")}<div><b>${esc(r.label)} flat to rent</b><small>${money(r.rentPerHour)} an hour</small></div>
        ${r.home ? `<span class="badge home">Your home</span>` : r.blocked ? `<small>${icon("lock")} ${esc(r.blocked)}</small>`
          : `<button class="gold small" data-act="rent">Rent</button>`}</div>`;
    }
    if (o.job) {
      const j = o.job;
      html += `<div class="offer">${icon("work")}<div><b>${esc(j.label)}</b><small>${money(j.pay)} · ${j.seconds} s · +${j.xp} XP</small></div>
        ${j.blocked ? `<small>${esc(j.blocked)}</small>` : `<button class="gold small" data-act="job">Work</button>`}</div>`;
    }
    box.innerHTML = html ? `<h3>Here for you</h3>${html}` : `<p class="muted pc-empty">Nothing here for you right now.</p>`;
  } catch {
    // the card works without offers
  }
}

async function rentHere(b: HTMLButtonElement): Promise<void> {
  if (!shownProperty) return;
  const p = shownProperty;
  if (!(await ask("Move here?", "Your old lease ends and this flat becomes your home. Rent is paid every minute from your cash.", "Rent it"))) return;
  b.disabled = true;
  try {
    applyTravel(await Api.post<TravelState>("/api/travel/rent", { property: p.id, key: newKey() }));
    toast(`This is your home now: ${address(p) || p.categoryLabel}.`, "good");
    void loadOffers(p.id);
  } catch (err) {
    if (!(await guestGate(err))) toast(message(err), true);
    b.disabled = false;
  }
}

async function startJob(b: HTMLButtonElement): Promise<void> {
  if (!shownProperty) return;
  b.disabled = true;
  try {
    const st = await Api.post<TravelState>("/api/travel/job", { property: shownProperty.id, key: newKey() });
    applyTravel(st);
    closePanel();
  } catch (err) {
    toast(message(err), true);
    b.disabled = false;
  }
}

$("btn-home").addEventListener("click", async () => {
  try {
    const st = await Api.post<TravelState>("/api/travel/home", { key: newKey() });
    applyTravel(st);
    if (st.home) map.flyTo(st.home.lon, st.home.lat, Math.max(map.currentZoom, 17));
    toast("You are home.", "good");
  } catch (err) {
    toast(message(err), true);
  }
});

// ---- menu views

$("menu-fullscreen").hidden = !fullscreenSupported();
document.addEventListener("fullscreenchange", () => {
  $("menu-fullscreen").querySelector("span")!.textContent = document.fullscreenElement ? "Exit full screen" : "Full screen";
});
// ☰ opens the game menu (owner, 2026-12-18: "i want this menu removed too", the old dropdown). Its items (profile,
// transactions, leaderboard, what's new, full screen, sign out) moved to the game menu's Settings, which asks for them
// with an "od-menu" event; the dropdown stays in the page, hidden, so its handlers below do the work.
$("btn-menu").addEventListener("click", (e) => {
  e.stopPropagation();
  selectMenu("overview");
});
window.addEventListener("od-menu", (e) => {
  const view = (e as CustomEvent<string>).detail;
  closeMenu();
  if (view === "legend") { $("btn-legend").click(); return; }   // (the map key: its button left the map with the side rail)
  document.querySelector<HTMLButtonElement>(`#menu button[data-view="${view}"]`)?.click();
});
document.addEventListener("click", (e) => {
  if (!$("menu").contains(e.target as Node)) $("menu").hidden = true;
});

const placeName = (p: { housenumber: string | null; street: string | null; id: number }): string =>
  address(p) || "P-" + p.id;

$("menu").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLButtonElement>("button[data-view]");
  if (!b) return;
  $("menu").hidden = true;
  if (b.dataset.view !== "fullscreen" && b.dataset.view !== "signout") openPanel(skeleton);
  if (b.dataset.view === "fullscreen") {
    toggleFullscreen().catch(() => toast("Full screen is not available here.", true));
    return;
  }
  openProperty = 0;
  map.select(0);
  try {
    switch (b.dataset.view) {
      case "properties": {
        const list = await Api.get<OwnedProperty[]>("/api/my/properties");
        openPanel(`<h2>My properties</h2><p class="sub">${list.length} owned</p>` + (list.length === 0
          ? emptyState("building", "You don't own anything yet. Zoom into any city and tap a building marked for sale.",
              `<button class="gold" data-act="explore">Find a city</button>`)
          : `<ul class="list">${list.map((p) => `<li class="clickable" data-id="${p.id}" data-lon="${p.lon}" data-lat="${p.lat}">
              <span>${esc(placeName(p))}<br><small class="muted">${esc(p.category)} · level ${p.upgradeLevel}</small></span>
              <span class="num ${p.netPerHour >= 0 ? "pos" : "neg"}">${money(p.netPerHour)}/h</span></li>`).join("")}</ul>`));
        break;
      }
      case "ledger": {
        const list = await Api.get<LedgerEntry[]>("/api/my/ledger");
        openPanel(`<h2>Transactions</h2>` + (list.length === 0 ? emptyState("list", "Nothing yet: your purchases, sales and income will show here.") : "") + `<ul class="list">${list.map((l) => `<li>
            <span>${esc(l.kind.replace(/_/g, " "))}<br><small class="muted">${new Date(l.at).toLocaleString()}</small></span>
            <span class="num ${l.amount >= 0 ? "pos" : "neg"}">${money(l.amount)}<br><small class="muted">${money(l.balance)}</small></span></li>`).join("")}</ul>`);
        break;
      }
      case "leaderboard": {
        const list = await Api.get<LeaderRow[]>("/api/leaderboard");
        let mine = "";
        if (me && me.guest) {
          const above = list.filter((p) => p.netWorth > me!.netWorth).length;
          const rank = above < list.length ? String(above + 1) : `${list.length}+`;
          mine = `<li class="you"><span>${rank}. Your rank<br><small class="muted">guest: create an account to appear</small></span>
            <span class="num">${money(me.netWorth)}</span></li>`;
        }
        const rows = list.map((p, i) => `<li${me && p.id === me.id ? ' class="you"' : ""}>
            <span>${i + 1}. ${esc(p.username)}<br><small class="muted">level ${p.level} · ${p.properties} properties</small></span>
            <span class="num">${money(p.netWorth)}</span></li>`).join("");
        openPanel(`<h2>Leaderboard</h2><p class="sub">By net worth · players with an account</p>`
          + (list.length === 0 && !mine ? emptyState("trophy", "Nobody on the board yet.") : `<ul class="list">${mine}${rows}</ul>`)
          + (me && me.guest ? `<div class="cap">${icon("trophy")}<span>Create an account to appear here.</span><button class="gold small" data-act="claim">Create account</button></div>` : ""));
        break;
      }
      case "profile": {
        openPanel(skeleton);
        const p = await Api.get<Player>("/api/me");
        showPlayer(p);
        openPanel(`<h2>${esc(p.username)}</h2><p class="sub">Level ${p.level}</p><dl class="kv">
            ${row("Cash", money(p.cash))}${row("Net worth", money(p.netWorth))}${row("Income / hour", money(p.incomePerHour))}
            ${row("Properties", p.properties)}${row("XP", p.xp)}${row("Reputation", p.reputation)}
            ${row("Protected until", p.protectedUntil ? new Date(p.protectedUntil).toLocaleString() : "—")}</dl>`);
        break;
      }
      case "news": {
        const list = await changelog();
        openPanel(`<h2>What's new</h2>` + (list ? changelogHtml(list, esc) : `<p class="muted">The update notes could not be loaded.</p>`));
        break;
      }
      case "signout":
        try {
          await Api.post<OkReply>("/api/logout");
        } catch {
          // the token is dropped either way
        }
        Api.setToken("");
        showPlayer(null);
        closePanel();
        toast("Signed out. Your empire is waiting.");
        break;
    }
  } catch (err) {
    toast(message(err), true);
  }
});

// ---- search

let searchTimer = 0;
let searchSeq = 0;
const searchInput = $<HTMLInputElement>("search-input");
searchInput.addEventListener("input", () => {
  window.clearTimeout(searchTimer);
  searchTimer = window.setTimeout(runSearch, 250);
});
$("search").addEventListener("submit", (e) => {
  e.preventDefault();
  const first = $("search-results").querySelector<HTMLElement>("li[data-kind]");
  if (first) first.click();
  else void searchWorld();
});

// Places anywhere in the world, from OpenStreetMap's Nominatim geocoder: only when the player presses Enter and the
// game's own search found nothing (Nominatim's usage policy: no search-as-you-type, at most one request a second).
let lastWorldSearch = 0;
interface NominatimPlace {
  display_name: string;
  lat: string;
  lon: string;
}
async function searchWorld(): Promise<void> {
  const q = searchInput.value.trim();
  if (isCity()) return;   // (the made-up city has nothing out in the real world to find)
  if (q.length < 2 || performance.now() - lastWorldSearch < 1100) return;
  lastWorldSearch = performance.now();
  const box = $("search-results");
  box.innerHTML = `<li class="muted">Searching the world…</li>`;
  box.hidden = false;
  try {
    const res = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&q=${encodeURIComponent(q)}`);
    const list = (await res.json()) as NominatimPlace[];
    box.innerHTML = list.length === 0 ? `<li class="muted">No place found</li>` : list.map((p) =>
      `<li data-kind="world" data-id="0" data-lon="${esc(p.lon)}" data-lat="${esc(p.lat)}"><small>world</small> ${esc(p.display_name)}${inPlay(Number(p.lon), Number(p.lat)) ? "" : ' <small class="locked">🔒 locked</small>'}</li>`).join("");
  } catch {
    box.innerHTML = `<li class="muted">World search is not reachable</li>`;
  }
}

async function runSearch(): Promise<void> {
  const q = searchInput.value.trim();
  const box = $("search-results");
  if (q.length < 2) {
    box.hidden = true;
    return;
  }
  const seq = ++searchSeq;
  try {
    const list = (await Api.get<SearchHit[]>(`/api/search?q=${encodeURIComponent(q)}`)).filter((r) => showHit(r.lon, r.lat));
    if (seq !== searchSeq) return;
    box.innerHTML = list.length === 0 ? (isCity() ? `<li class="muted">Nothing by that name here</li>` : `<li class="muted">No matches: press Enter to search every place in the world</li>`) : list.map((r) =>
      `<li data-kind="${esc(r.kind)}" data-id="${r.id}" data-lon="${r.lon}" data-lat="${r.lat}"><small>${esc(r.kind)}</small> ${esc(r.label)}${inPlay(r.lon, r.lat) ? "" : ' <small class="locked">🔒 locked</small>'}</li>`).join("");
    box.hidden = false;
  } catch (e) {
    toast(message(e), true);
  }
}

// ---- the loading cover (owner: "add loading screens to cover up the map loading"): over the map from a jump too far
// to glide (a city, home, a searched place) until that area has loaded and been drawn; at least COVER.minMs so it
// does not flicker, never more than COVER.maxMs.
const COVER = { minMs: 600, maxMs: 12000 };
let coverShown = false, coverSince = 0, coverTimer = 0;
function coverEl(): HTMLElement {
  let el = document.getElementById("mapcover");
  if (!el) {
    el = document.createElement("div");
    el.id = "mapcover"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite");
    // your own character strolling a lit plinth (loadstage.ts: its sheet is already loaded for the map), and a sweep
    el.innerHTML = `<div class="mc-box">${stageHTML("city", "solo", true)}<b class="mc-text">Loading the streets…</b><div class="mc-line" aria-hidden="true"><i></i></div><small class="mc-tip"></small></div>`;
    document.body.append(el);
  }
  return el;
}
function coverMap(text = "Loading the streets…"): void {
  if (!splashDone) return;   // (the first load has its own screen)
  const el = coverEl();
  el.querySelector(".mc-text")!.textContent = text;
  el.querySelector(".mc-tip")!.textContent = TIPS[Math.floor(Math.random() * TIPS.length)]!;
  el.classList.remove("gone"); el.hidden = false;
  const stage = el.querySelector<HTMLElement>(".ls-stage");
  if (stage) startStage(stage);
  coverShown = true; coverSince = performance.now();
  window.clearTimeout(coverTimer); coverTimer = window.setTimeout(() => uncover(true), COVER.maxMs);
}
function uncover(force = false): void {
  if (!coverShown) return;
  const wait = COVER.minMs - (performance.now() - coverSince);
  if (!force && (wait > 0 || map.fetching > 0)) { window.setTimeout(() => uncover(), Math.max(150, wait)); return; }
  coverShown = false; window.clearTimeout(coverTimer);
  const el = coverEl(); el.classList.add("gone");
  window.setTimeout(() => { if (!coverShown) el.hidden = true; }, 450);
}
map.onJump(() => coverMap());

// A short "Travelling to …" card while a far-away city streams in.
function cityCard(name: string): void {
  const card = $("citycard");
  $("citycard-name").textContent = name;
  card.classList.remove("out");
  card.hidden = false;
  window.setTimeout(() => card.classList.add("out"), 1400);
  window.setTimeout(() => (card.hidden = true), 1950);
}

$("search-results").addEventListener("click", (e) => {
  const li = (e.target as HTMLElement).closest<HTMLElement>("li[data-kind]");
  if (!li) return;
  if (li.dataset.kind === "city" || li.dataset.kind === "world") cityCard((li.textContent ?? "").replace(/^\s*(city|world)\s*/, "").split(",")[0]!.trim());
  $("search-results").hidden = true;
  const isProperty = li.dataset.kind === "property";
  // a city: straight to street level, where its buildings stream in (zoom 15 shows buildings)
  const zoom = isProperty ? 18 : li.dataset.kind === "city" || li.dataset.kind === "world" ? 15 : 16;
  map.flyTo(Number(li.dataset.lon), Number(li.dataset.lat), zoom, isProperty ? sheetOffset() : 0);
  if (isProperty) void showProperty(Number(li.dataset.id));
});
document.addEventListener("click", (e) => {
  if (!$("search").contains(e.target as Node)) $("search-results").hidden = true;
});

// ---- map state and live updates

// "Loading this part of the world": shown while the server streams the view's area in; when that takes long (no map
// loader running for this area yet), it says so plainly after 12 s and then goes away, instead of spinning forever.
let streamingSince = 0;
let streamingTimer = 0;

// The map loader on Supabase loads the tiles players are waiting for, one per call (claimed in the database, so many
// players' pages can call it at once without loading anything twice). While this page waits for some, it keeps one
// call going; each loaded tile reaches every open map as a map.tile event.
let mapLoader = "";
let loaderCalls = 0;   // calls in flight from this page (at most 2)
let loaderGap = 0;
async function pokeLoader(): Promise<void> {
  if (isCity()) return;   // (the made-up city is all there already: nothing to load, migration 106)
  if (!mapLoader || loaderCalls >= Math.min(2, map.waitingTiles()) || document.hidden || performance.now() < loaderGap) return;
  loaderCalls++;
  try {
    const r = await fetch(mapLoader, { method: "POST" });
    // busy (another load runs in that instance) or every map server busy: wait a little before the next call
    loaderGap = performance.now() + (r.status === 202 ? 4000 : r.ok ? 500 : 15000);
  } catch {
    loaderGap = performance.now() + 15000;
  } finally {
    loaderCalls--;
  }
}
window.setInterval(() => void pokeLoader(), 2000);
map.onView((v) => {
  if (!splashDone && bootDone && v.loading === 0) window.setTimeout(() => { if (map.fetching === 0) hideSplash(); }, 350);   // (a moment for the streets to be drawn)
  if (coverShown && v.loading === 0) window.setTimeout(() => uncover(), 350);
  const hint = $("zoom-hint");
  if (v.streaming > 0) {
    const now = performance.now();
    if (!streamingSince) streamingSince = now;
    window.clearTimeout(streamingTimer);
    if (mapLoader) {
      // the loader is fetching it: say so for as long as it takes (a tile takes about half a minute to two)
      hint.textContent = `Loading this area… (${v.streaming} ${v.streaming === 1 ? "part" : "parts"} to go)`;
      hint.classList.add("loading");
      hint.hidden = now - streamingSince < 1500;
      streamingTimer = window.setTimeout(() => map.reportView(), 1600);
      void pokeLoader();
    } else if (now - streamingSince < 12000) {
      hint.hidden = true;   // the map shimmers over the areas still coming in
      streamingTimer = window.setTimeout(() => map.reportView(), 12100 - (now - streamingSince));
    } else if (now - streamingSince < 20000) {
      hint.textContent = "Part of this area is not on the map yet";
      hint.classList.remove("loading");
      hint.hidden = false;
      streamingTimer = window.setTimeout(() => map.reportView(), 20100 - (now - streamingSince));
    } else {
      hint.hidden = true;
    }
  } else {
    streamingSince = 0;
    window.clearTimeout(streamingTimer);
    hint.classList.remove("loading");
    hint.textContent = v.zoom < 11 && !isCity() ? "Search a city, or zoom in anywhere" : "Zoom in to see buildings";
    hint.hidden = v.buildingsShown;
  }
});

function onGameEvent(ev: GameEvent): void {
  if (ev.kind === "map.tile") {
    const t = ev.payload as TileLoaded;
    map.worldTileLoaded(t.z, t.x, t.y);
  } else if (ev.kind === "map.source") {
    location.reload();   // the map was switched (real world or the made-up city): start again on the other one
  } else if (ev.kind === "property.owner") {
    const change = ev.payload as OwnerChange;
    map.setOwner(change.id, change.owner);
    if (change.id === openProperty) void showProperty(openProperty);
    if (me && change.owner === me.id) void loadMe();
  } else if (ev.kind.startsWith("bills.") || ev.kind === "property.seized") {
    if (me && ev.player === me.id) void billWarning(ev.kind, ev.payload as { property?: number; owed?: number });
  } else if (ev.kind === "travel.arrived" || ev.kind === "job.paid" || ev.kind === "home.evicted") {
    void loadTravel();
  } else if (ev.player !== null) {
    void loadMe();
  }
}
function bindLive(l: LiveEvents | RealtimeEvents): void {
  l.onEvent(onGameEvent);
  l.onState((connected) => document.body.classList.toggle("offline", !connected));
}
bindLive(live);
function openLive(): void {
  if (realtime) realtime.open(me ? me.channel : "");
  else (live as LiveEvents).open();
}
Api.onTokenChange(() => window.setTimeout(openLive, 0));

// ---- updates of the page itself

const updater = new Updater(() => {
  $("update").hidden = false;
});
$("update-reload").addEventListener("click", () => updater.reload());
// (and on its own, at a calm moment: nobody keeps playing an old build next to new ones, netupdate.ts)
setSafe(() => !document.querySelector("input:focus, textarea:focus, dialog[open]"));
watchUpdates();
$("update-notes").addEventListener("click", async () => {
  const list = await changelog();
  openPanel(`<h2>What's new</h2>` + (list ? changelogHtml(list, esc, updater.currentVersion) : `<p class="muted">The update notes could not be loaded.</p>`));
});

// ---- start

interface PageConfig {
  api?: string;              // the game API's base URL; absent: the same site
  rpc?: { url: string; key: string }; // the game API as SQL behind Supabase's REST interface (wins over api)
  supabase?: { url: string; key: string }; // the project (map blocks, email sign-in) when the API is the Edge Function
  mapLoader?: string;        // the map loader (Edge Function openwar-map): called while parts of the map are still coming
  realtime?: RealtimeConfig; // Supabase Realtime; absent: the native server's SSE stream
  gameserver?: string;       // the game server (wss://...): matches, matchmaking and live chat
}

async function start(): Promise<void> {
  let gameCfg: PageConfig = {};
  try {
    const res = await fetch("config.json");
    if (res.ok) {
      const cfg = (await res.json()) as PageConfig;
      gameCfg = cfg;
      if (cfg.api) Api.setBase(cfg.api);
      if (cfg.mapLoader) mapLoader = cfg.mapLoader;
      if (cfg.supabase) {
        Api.setSupabase(cfg.supabase.url, cfg.supabase.key);
        Email.configure(cfg.supabase.url, cfg.supabase.key);
      }
      if (cfg.rpc) {
        Api.setRpc(cfg.rpc);
        Email.configure(cfg.rpc.url, cfg.rpc.key);
      }
      if (cfg.realtime) {
        setRoomConfig(cfg.realtime);   // (live rooms: other players on the map, co-op and the shared yard)
        realtime = new RealtimeEvents(cfg.realtime);
        live = realtime;
        bindLive(realtime);
      }
    }
  } catch {
    // no config: everything from this site
  }
  // chat (client/src/chat.ts, over the game server's /chat; every line judged by the server): Local (players near you on
  // the map, with a bubble over them), Party, Global and your friends' DMs; Enter opens it, the map's emotes are in it
  mountChat({ place: "map", primary: { ch: "local", label: "Local" }, server: chatServerUrl(gameCfg), enterKey: true, toast,
    emotes: { list: EMOTES, send: emote }, onLine: (l) => { if (l.ch === "local" && l.from) showSaid(l.from.id, l.body, !!l.mine); } });
  void loadPlaceKinds();
  map.start();
  splash(45, "Finding your city…");
  await loadWorld(map);
  const city = currentWorld().city;
  if (isCity() && city) {
    map.fitBox(...city.bbox);
  } else try {
    const regions = await Api.get<Region[]>("/api/regions");
    const home = regions.find((r) => r.properties > 0) ?? regions[0];
    if (home) {
      const [w, s, e, n] = home.bbox as [number, number, number, number];
      map.fitBox(w, s, e, n);
    } else {
      toast("No region has been imported yet.", true);
    }
  } catch (e) {
    toast("The server is not reachable: " + message(e), true);
  }
  // the casino, the quarantine zone and the yard (migration 111, modeplaces.ts): on the map wherever it looks
  map.setModePlaces(cityModePlaces().map((m) => ({ id: m.id, kind: m.kind, name: m.name, lon: m.lon, lat: m.lat, open: true, opens: 0, closes: 24 })));
  splash(65, "Signing you in…");
  void showOnline();
  await loadMe();
  await authFromLink();
  // back from a mode (its Back button, the lobby's exit): the map on the place the player went in at, with its card
  const back = takeReturn();
  if (back && me) {
    map.flyTo(back.lon, back.lat, Math.max(17, map.currentZoom));
    showPlaceCard({ id: back.id, kind: back.kind, name: back.name, lon: back.lon, lat: back.lat, open: true, opens: 0, closes: 24, x: 0, y: 0 });
  }
  splash(85, "Drawing the streets…");
  bootDone = true;
  map.reportView();
  openLive();
  void updater.start(async (version) => {
    const list = await changelog();
    const entry = list?.find((e) => e.version === version);
    toast(`Updated to version ${version}${entry ? ": " + entry.title : ""}. See "What's new" in the menu.`);
  });
  let seen = false;
  try {
    seen = sessionStorage.getItem("openwar.seen") === "1";
    sessionStorage.setItem("openwar.seen", "1");
  } catch {
    // storage blocked
  }
  if (!me && !seen && !recoveryToken) openAuth(true);
  window.setInterval(() => {
    if (me) void loadMe();
  }, 60000);
}

void start();

// ---- places players can visit (docs/PLACES.md, server migration 029): on the map from zoom 14, a legend to show or
// hide each kind and find the nearest, and a card to go in. The server decides: in person, open, what each offers.

let placeKinds: PlaceKindInfo[] = PLACE_KINDS;
const placeOff = new Set<string>((() => {
  try {
    return JSON.parse(localStorage.getItem("openwar.places.off") ?? "[]") as string[];
  } catch {
    return [];
  }
})());
let placesNow: MapPlace[] = [];
const kindOf = (code: string): PlaceKindInfo => placeKinds.find((k) => k.code === code) ?? { code, label: code, colour: "#c9c2b0", opens: 0, closes: 24, hidden: false };
const openingHours = (k: { opens: number; closes: number }): string =>
  k.opens === 0 && k.closes === 24 ? "Open day and night" : `${String(k.opens).padStart(2, "0")}:00 to ${String(k.closes % 24).padStart(2, "0")}:00`;

function applyPlaceKinds(): void {
  map.setPlaceKinds(new Map(placeKinds.map((k) => [k.code, k.colour])), placeOff);
  try {
    localStorage.setItem("openwar.places.off", JSON.stringify([...placeOff]));
  } catch {
    // private mode: the choice lasts this visit
  }
  renderLegend();
}

function renderLegend(): void {
  const found = new Set(placesNow.map((p) => p.kind));
  $("legend-list").innerHTML = placeKinds.map((k) => {
    const secret = k.hidden && !found.has(k.code);
    return `<li class="${placeOff.has(k.code) ? "off" : ""}"><label><input type="checkbox" data-kind="${k.code}" ${placeOff.has(k.code) ? "" : "checked"}>${placeSvg(k.code, k.colour)}<span>${esc(k.label)}<small>${secret ? "Find one first" : esc(openingHours(k))}</small></span></label>
      <span></span><button type="button" class="ghost small" data-nearest="${k.code}" ${secret ? "disabled" : ""}>Nearest</button></li>`;
  }).join("");
}

$("btn-legend").addEventListener("click", () => {
  const box = $("placelegend");
  box.hidden = !box.hidden;
  $("btn-legend").setAttribute("aria-expanded", String(!box.hidden));
  if (!box.hidden) renderLegend();
});
$("legend-close").addEventListener("click", () => {
  $("placelegend").hidden = true;
  $("btn-legend").setAttribute("aria-expanded", "false");
});
$("placelegend").addEventListener("change", (e) => {
  const t = e.target as HTMLInputElement;
  if (!t.dataset.kind) return;
  if (t.checked) placeOff.delete(t.dataset.kind);
  else placeOff.add(t.dataset.kind);
  applyPlaceKinds();
});
$("placelegend").addEventListener("click", async (e) => {
  const b = (e.target as HTMLElement).closest<HTMLElement>("[data-nearest]");
  if (!b) return;
  if (!me || !travel?.loc) {
    toast("Choose where you start first, then find places near you.");
    return;
  }
  try {
    const p = await Api.post<PlaceNearest>("/api/places/nearest", { kind: b.dataset.nearest });
    $("placelegend").hidden = true;
    $("btn-legend").setAttribute("aria-expanded", "false");
    void openTravelSheet({ lon: p.lon, lat: p.lat, label: p.name });
  } catch (err) {
    toast(message(err), true);
  }
});

// The places round where the map looks, asked again when the view moves on a kilometre or so, and each minute (they
// open and close).
let placesKey = "", placesAt = 0;
async function loadPlaces(force = false): Promise<void> {
  if (map.currentZoom < 14) return;
  const c = map.centre;
  const key = `${Math.round(c[0] * 80)}/${Math.round(c[1] * 80)}`;
  if (!force && key === placesKey && Date.now() - placesAt < 20000) return;   // often enough to pick up places made once buildings load
  placesKey = key;
  placesAt = Date.now();
  try {
    const r = await Api.post<Places>("/api/places/near", { lon: c[0], lat: c[1] });
    const keep = new Map(placesNow.map((p) => [p.id, p]));
    for (const p of r.places) keep.set(p.id, { ...p, x: 0, y: 0 });
    placesNow = [...keep.values()].filter((p) => Math.abs(p.lon - c[0]) < 0.08 && Math.abs(p.lat - c[1]) < 0.06);
    map.setPlaces(placesNow);
    if (!$("placelegend").hidden) renderLegend();
  } catch {
    placesKey = "";   // an older server, or offline: try again later
  }
}
// Called from start(), once config.json has said where the API is (on GitHub Pages it is not this page's host).
async function loadPlaceKinds(): Promise<void> {
  try {
    placeKinds = (await Api.post<PlaceKinds>("/api/places/kinds", {})).kinds;
  } catch {
    // an older server: the built-in list
  }
  applyPlaceKinds();
}
window.setInterval(() => void loadPlaces(), 1500);
// Raid zones (raidzones.ts): the day's neighbourhoods to raid around you, kept on the map; tap one for its card
let zonesKey = "", zoneOpen: RaidZone | null = null;
window.setInterval(() => {
  const at = map.characterAt() ?? (travel?.loc ? [travel.loc[0]!, travel.loc[1]!] as [number, number] : null);
  if (!at) return;
  const key = `${Math.round(at[0] * 200)},${Math.round(at[1] * 200)},${Math.floor(Date.now() / 86400000)}`;
  if (key === zonesKey) return;
  zonesKey = key;
  // (in the made-up city only the zones placed in the editor; the daily random ones are for the real-world map. Owner,
  // 2026-12-18: "places fewer raids also allow me to place raids")
  const zs = isCity() ? cityRaidZones() : [...zonesNear(at[0], at[1]), ...cityRaidZones()];
  map.setRaidZones(zs);
  // count who is raiding the four nearest (each a presence room the raid tracks itself in: zc-<zone>, watched here)
  const near = zs.map((z) => ({ z, d: metresTo(at, [z.lon, z.lat]) })).sort((a, b) => a.d - b.d).slice(0, 4).map((q) => q.z);
  for (const [id, r] of zoneWatch) if (!near.some((z) => z.id === id)) { r.close(); zoneWatch.delete(id); }
  if (roomsAvailable()) for (const z of near) if (!zoneWatch.has(z.id)) zoneWatch.set(z.id, new Room(`zc-${z.id}`, { id: guestId(), name: "watch" }, true));
}, 2000);
const zoneWatch = new Map<number, Room>();
window.setInterval(() => {
  if (!zoneWatch.size) return;
  map.setZoneCounts(new Map([...zoneWatch].map(([id, r]) => [id, r.connected ? r.members.size : 0])));
  if (zoneOpen && !$("placecard").hidden) zoneActs();
}, 3000);
function zoneActs(): void {
  const z = zoneOpen;
  if (!z) return;
  // (square zones: inside when within `radius` metres of the centre on both axes; the distance is to the nearest side)
  const at = map.characterAt();
  const ex = at ? metresTo([at[0], z.lat], [z.lon, z.lat]) : 0, ey = at ? metresTo([z.lon, at[1]], [z.lon, z.lat]) : 0;
  const d = at ? Math.max(ex, ey) : null, inside = !!at && insideZone(z, at);   // (a city zone: its block exactly)
  const hrs = Math.max(1, Math.round((z.ends - Date.now()) / 3600000));
  $("pc-hours").textContent = `${RARITY[z.rarity].label} raid · danger ${"★".repeat(z.danger)}${"☆".repeat(3 - z.danger)} · gone in ${hrs} h`;
  $("pc-hours").className = "";
  $("pc-line").textContent = inside ? "You're in it. Streets, alleys and buildings to search; police on patrol. Get out with what you find."
    : `${d !== null ? distanceText(Math.max(0, d - z.radius)) + " to its edge. " : ""}Walk into the zone to raid it.`;
  const inParty = partyIds().size > 1, n = zoneWatch.get(z.id), count = n?.connected ? n.members.size : null;
  if (count !== null) $("pc-hours").insertAdjacentHTML("beforeend", ` · ${emo("👥", "users")} ${count} raiding now`);
  $("pc-acts").innerHTML = inside ? `<button type="button" class="gold" data-zone="solo">Raid solo</button><button type="button" class="${inParty ? "gold" : "ghost"}" data-zone="party" ${inParty ? "" : "disabled title=\"Join or make a party first\""}>Raid with party</button>`
    : `<button type="button" class="gold" data-zone="walk">Walk there</button>`;
}
map.onRaidZone((z) => {
  zoneOpen = z; placeOpen = null;
  $("pc-icon").innerHTML = `<svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="rgb(${RARITY[z.rarity].col.join(",")})" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l8 4v5c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V7z"/><path d="M9 12l2 2 4-4"/></svg>`;
  $("pc-name").textContent = z.name;
  $("pc-kind").textContent = "Neighbourhood";
  zoneActs();
  $("placecard").hidden = false;
  $("talk").hidden = true;
});

// A place's card: what it is, whether it is open, and what you can do there.
let placeOpen: MapPlace | null = null;
let walkTarget: MapPlace | null = null;   // the place walked to from its card (its card opens again on arrival)
const PLACE_REACH_M = 40;                 // places.reach_m on the server: how near a player must be to use a place
function placeActs(): void {
  const p = placeOpen;
  if (!p) return;
  const b = (act: string, label: string, cls = "ghost"): string => `<button type="button" class="${cls}" data-place="${act}">${label}</button>`;
  const from = map.characterAt();
  const far = from ? metersBetween(from, [p.lon, p.lat]) : null;
  let html = "";
  const mode = MODE_KINDS[p.kind];
  if (mode) {
    // a mode place (modeplaces.ts): walk there, then go in; its page is the mode (the casino floor, or the lobby)
    if (!me || !travel?.loc) {
      $("pc-line").textContent = "Choose where you start first, then walk here.";
    } else if (far === null || far > PLACE_REACH_M) {
      $("pc-line").textContent = `${far !== null ? distanceText(far) + " away. " : ""}${mode.line} Walk here to go in.`;
      html += b("walk", "Walk here", "gold");
    } else {
      $("pc-line").textContent = `You're here. ${mode.line}`;
      html += b("enter", mode.go, "gold");
    }
    $("pc-acts").innerHTML = html;
    return;
  }
  if (!me || !travel?.loc) {
    $("pc-line").textContent = "Choose where you start first, then walk in.";
  } else if (far === null || far > PLACE_REACH_M) {
    $("pc-line").textContent = `${far !== null ? distanceText(far) + " away. " : ""}Walk there to go in.`;
    html += b("walk", "Walk there", "gold");
  } else if (!p.open) {
    $("pc-line").textContent = `Closed. ${openingHours(p)}. You could break in…`;
    html += b("explore", "Break in", "danger");
  } else {
    if (canGoInside(p.kind)) html += b("inside", "Go inside", "gold");
    html += b("explore", "Explore", "gold");   // (owner: "making the map clickable ... explore it, find stuff": its inside, walkable, extract/game.ts)
    if (p.kind === "police") html += b("pay", "Pay off wanted level");
    if (p.kind === "jobs") html += b("errand", "Take an errand", "gold");
    if (p.kind === "food" || p.kind === "shop" || p.kind === "pawn") html += b("shop", p.kind === "pawn" ? "Buy and sell" : "Shop", "gold");
    html += b("look", "Look around");
  }
  $("pc-acts").innerHTML = html;
}
map.onPlace((p) => showPlaceCard(p));
function showPlaceCard(p: MapPlace): void {
  placeOpen = p; zoneOpen = null;
  const k = kindOf(p.kind);
  $("pc-icon").innerHTML = placeSvg(p.kind, k.colour, 34);
  $("pc-name").textContent = p.name;
  $("pc-kind").textContent = k.label;
  const hours = $("pc-hours");
  hours.textContent = `${p.open ? "Open now" : "Closed now"} · ${openingHours(p)}`;
  hours.className = p.open ? "open" : "";
  $("pc-line").textContent = "";
  placeActs();
  $("placecard").hidden = false;
  $("talk").hidden = true;
}
// the daily rewards' "Walk to the Grand Casino" (empire.ts) and anything else that points at a mode place: the map
// on it and its card (Walk here, or Go in when the player is there)
window.addEventListener("od-place", (e) => {
  const kind = (e as CustomEvent<string>).detail;
  const m = cityModePlaces().find((x) => x.kind === kind) ?? placesNow.find((x) => x.kind === kind);
  if (!m) { toast("That place is not on the map yet.", true); return; }
  map.flyTo(m.lon, m.lat, Math.max(16, map.currentZoom));
  showPlaceCard({ id: m.id, kind: m.kind, name: m.name, lon: m.lon, lat: m.lat, open: true, opens: 0, closes: 24, x: 0, y: 0 });
});
$("pc-close").addEventListener("click", () => {
  $("placecard").hidden = true;
  placeOpen = null;
});
map.onStreet(() => {
  $("placecard").hidden = true;
  placeOpen = null;
});
$("placecard").addEventListener("click", async (e) => {
  const zt = (e.target as HTMLElement).closest<HTMLElement>("[data-zone]")?.dataset.zone, z = zoneOpen;
  if (zt && z) {
    if (zt === "walk") { $("placecard").hidden = true; void openTravelSheet({ lon: z.lon, lat: z.lat, label: z.name }); return; }
    // the raid: the neighbourhood's streets and buildings (extraction.html?district=)
    location.href = new URL(`extraction.html?district=${z.id}&name=${encodeURIComponent(z.name)}&danger=${z.danger}&rarity=${z.rarity}${zt === "party" ? "&party=1" : "&solo=1"}`, document.baseURI).href;
    return;
  }
  const t = (e.target as HTMLElement).closest<HTMLElement>("[data-place]");
  const p = placeOpen;
  if (!t || !p) return;
  const act = t.dataset.place!;
  if (act === "shop") {
    $("placecard").hidden = true;
    void inventory.open({ venue: p.id });
    return;
  }
  if (act === "inside") {
    $("placecard").hidden = true;
    placeOpen = null;
    enterPlace({ id: p.id, name: p.name, kind: p.kind }, {
      post: Api.post,
      get: Api.get,
      key: newKey,
      money: () => ({ cash: me?.cash ?? 0, bank: me?.bank ?? 0 }),
      onMoney: (cash, bank) => { if (me) showPlayer({ ...me, cash, bank }); },
      openMenu: (id) => selectMenu(id),
      look: () => myLook() ?? { body: 0 },
      message,
      openShop: (venue) => void inventory.open({ venue }),
      openPhone: () => document.getElementById("btn-phone")?.click(),
      onTask: (task) => showStreet(0, null, task as StreetReply["task"]),
      refresh: () => void loadMe(),
    });
    return;
  }
  if (act === "explore") {   // its inside: the extraction scene (extraction.html?explore=)
    location.href = new URL(`extraction.html?explore=${p.id}&kind=${encodeURIComponent(p.kind)}&name=${encodeURIComponent(p.name)}&open=${p.open ? 1 : 0}`, document.baseURI).href;
    return;
  }
  if (act === "walk") {
    $("placecard").hidden = true;
    walkTarget = p;
    void openTravelSheet({ lon: p.lon, lat: p.lat, label: p.name });
    return;
  }
  if (act === "enter" && isModeKind(p.kind)) {   // a mode place, in person: its page (the way back opens this card again)
    enterMode({ id: p.id, kind: p.kind, name: p.name, lon: p.lon, lat: p.lat });
    return;
  }
  let amount: number | undefined;
  if (act === "deposit" || act === "withdraw") {
    const v = await askText(act === "deposit" ? "Deposit" : "Withdraw", act === "deposit" ? "How much do you want to put in the bank? Money in the bank cannot be stolen on the street." : "How much do you want to take out?", act === "deposit" ? "Deposit" : "Withdraw", "", 12);
    if (v === null) return;
    amount = Math.floor(Number(v.replace(/[^0-9]/g, "")));
    if (!amount) return;
  }
  try {
    const r = await Api.post<PlaceUse>("/api/places/use", { place: p.id, action: act === "pay" ? "pay" : act, amount, key: newKey() });
    $("pc-line").textContent = r.line;
    if (me) showPlayer({ ...me, cash: r.cash });
    if (act === "errand" && r.task) showStreet(0, null, r.task);
    if (act === "pay") void loadStreet();
  } catch (err) {
    if (await guestGate(err)) return;
    $("pc-line").textContent = message(err);
  }
});

// ---- the inventory (client/src/inventory.ts, server migration 032)

const inventory = setupInventory({
  post: Api.post,
  toast,
  message,
  onCash: (cash, dirtyCash) => {
    if (me && (me.cash !== cash || me.dirtyCash !== dirtyCash)) showPlayer({ ...me, cash, dirtyCash });
  },
  who: () => (me ? { name: me.username, level: me.level } : null),
  get: Api.get,
});
// The player's character on the map at street level (kian.ts): drawn again whenever their look changes.
let spriteFor = "";
onMyLook((l) => {
  const key = JSON.stringify(l);
  if (key === spriteFor) return;
  spriteFor = key;
  sprites(l, Math.round(110 * Math.min(2, window.devicePixelRatio || 1)))
    .then((s) => { if (spriteFor === key) map.setSprites(s); })
    .catch(() => map.setSprites(null));
});
Api.onTokenChange((t) => {
  forgetMyLook();
  spriteFor = "";
  map.setSprites(null);
  if (t) void loadMyLook(Api.get);
});
if (Api.signedIn()) void loadMyLook(Api.get);
// the inventory is a section of the game menu (gamemenu.ts), with the empire and training: the window hosts #inv
hostRoot($("inv"), () => inventory.close(), () => "inventory");
onPick("inventory", () => void inventory.open());
$("btn-inv").addEventListener("click", () => {
  if ($("inv").hidden) void inventory.open();
  else inventory.close();
});
document.addEventListener("keydown", (e) => {
  const t = e.target as HTMLElement;
  if ((e.key === "i" || e.key === "I") && me && !(t instanceof HTMLInputElement) && !(t instanceof HTMLTextAreaElement) && !e.ctrlKey && !e.metaKey) {
    if ($("inv").hidden) void inventory.open();
    else inventory.close();
  }
});

// ---- sound (client/src/sound.ts): a click for every button, cues, music (off until switched on), toggles by the map
initSound();
document.body.appendChild(soundButtons());
