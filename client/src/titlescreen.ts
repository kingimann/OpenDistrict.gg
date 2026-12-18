// The title screen (owner, 2026-12-18: "we should have a main menu no?", and asked how: "Title screen at launch"). Once
// the player is signed in, whether they came back to a session they had or just signed in or tapped "Play now as a
// guest", the game opens on a full-screen frosted card over the live map of Port Calder (blurred and dimmed behind it):
// the game's logo, who you are (name, level and rank), and three big buttons: Play (the city), Settings (the settings
// panel, settingspanel.ts, opened on top of it) and Sign out; and a small "What's new". It shows once per browser tab
// session (sessionStorage), and Esc on the map brings it back when nothing else is open (no panel, game menu,
// inventory, dialog, chat input or editor: app.ts says, through canOpen). The modes are not on it: the casino, the
// quarantine zone and the yard are places on the map the player walks to (modeplaces.ts).
//
// While it is open nothing else on the page shows through or hears a key: everything on the page but the map's canvas,
// this card, the settings panel and dialogs is hidden (body.odt-on), and its key listener (on the window, in the
// capture phase, registered as this file loads, before the chat's and every scene's) keeps every key to itself: Enter
// is Play (or the focused button), Tab moves between its buttons, and the rest go nowhere. When the settings panel is
// open over it, keys are the panel's. The daily rewards window and the start city picker wait for Play (app.ts and
// empire.ts listen for the "od-title" event, detail "open" or "closed").

export interface TitleWho { name: string; level: number; rank: string; cash: number; guest: boolean }
export interface TitleHooks {
  who(): TitleWho | null;          // null: not signed in (the title never shows then)
  canOpen(): boolean;              // nothing else is open on the map (for Esc)
  settings(): void;                // the settings panel, on top
  signOut(): void;
  news(): void;                    // "What's new"
}

const SEEN = "ow.title.shown";
let hooks: TitleHooks | null = null;
let el: HTMLDivElement | null = null;
let shownThisLoad = false;

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number): string => "$" + Math.floor(Math.max(0, n)).toLocaleString("en-US");

export const titleOpen = (): boolean => el !== null;

export function initTitle(h: TitleHooks): void {
  hooks = h;
}

// Shows the title if it has not been shown in this tab yet (signed in: app.ts calls this as a player is first shown).
export function titleOnce(): boolean {
  let seen = shownThisLoad;
  try {
    seen = seen || sessionStorage.getItem(SEEN) === "1";
  } catch {
    // storage blocked: once per page load
  }
  if (seen) return false;
  showTitle();
  return titleOpen();
}

// Signing out forgets it, so signing in again (any account) opens on the title.
export function forgetTitle(): void {
  try { sessionStorage.removeItem(SEEN); } catch { /* nothing kept */ }
  shownThisLoad = false;
  hideTitle(false);
}

export function showTitle(): void {
  const who = hooks?.who();
  if (!who || el) return;
  shownThisLoad = true;
  try { sessionStorage.setItem(SEEN, "1"); } catch { /* once per page load */ }
  styles();
  el = document.createElement("div");
  el.className = "odt";
  el.id = "titlescreen";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-label", "OpenDistrict");
  const initial = (who.name.trim()[0] ?? "?").toUpperCase();
  el.innerHTML = `<div class="odt-card">
      <div class="odt-logo">OPEN<span>DISTRICT</span><small>.gg</small></div>
      <p class="odt-tag">Port Calder is waiting. Build your empire, block by block.</p>
      <div class="odt-who"><i aria-hidden="true">${esc(initial)}</i><div><b>${esc(who.name)}</b>${who.guest ? `<em>Guest</em>` : ""}
        <small>Level ${who.level}${who.rank ? ` · ${esc(who.rank)}` : ""} · ${money(who.cash)}</small></div></div>
      <div class="odt-acts">
        <button type="button" class="odt-play" data-t="play">Play</button>
        <button type="button" class="odt-btn" data-t="settings">Settings</button>
        <button type="button" class="odt-btn out" data-t="signout">Sign out</button>
      </div>
      <button type="button" class="odt-news" data-t="news">What's new</button>
      <p class="odt-keys"><kbd>Enter</kbd> to play · <kbd>Esc</kbd> on the map to come back here</p>
    </div>`;
  el.addEventListener("click", (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("[data-t]")?.dataset.t;
    if (t === "play") hideTitle();
    else if (t === "settings") hooks?.settings();
    else if (t === "signout") { forgetTitle(); hooks?.signOut(); }
    else if (t === "news") { hideTitle(); hooks?.news(); }
  });
  document.body.append(el);
  document.body.classList.add("odt-on");
  (document.activeElement as HTMLElement | null)?.blur?.();
  el.querySelector<HTMLButtonElement>(".odt-play")?.focus({ preventScroll: true });
  window.dispatchEvent(new CustomEvent("od-title", { detail: "open" }));
}

// Closes it (Play): the city, and what waited for it (the daily rewards, the start city picker).
export function hideTitle(tell = true): void {
  if (!el) return;
  el.remove();
  el = null;
  document.body.classList.remove("odt-on");
  if (tell) window.dispatchEvent(new CustomEvent("od-title", { detail: "closed" }));
}

// Runs `f` once the title is closed by Play (now, if it is not open).
export function afterTitle(f: () => void): void {
  if (!el) { f(); return; }
  const on = (e: Event): void => {
    if ((e as CustomEvent<string>).detail !== "closed") return;
    window.removeEventListener("od-title", on);
    f();
  };
  window.addEventListener("od-title", on);
}

// Keys: while open, every key is the title's (or the settings panel's over it); on the map, Esc opens it when nothing
// else is open. (Registered now, as this file loads, so it runs before the chat's own window listener.)
function onKey(e: KeyboardEvent): void {
  if (!el) {
    if (e.type === "keydown" && e.key === "Escape" && !e.repeat && hooks?.who() && hooks.canOpen()) showTitle();
    return;
  }
  if (document.querySelector(".ods")) return;   // the settings panel over it: its keys
  e.stopImmediatePropagation();
  if (e.type !== "keydown") return;
  const onButton = e.target instanceof HTMLElement && el.contains(e.target) && e.target.tagName === "BUTTON";
  if (e.key === "Enter" || e.key === " ") {
    if (!onButton) { e.preventDefault(); hideTitle(); }   // (a focused button clicks itself)
  } else if (e.key === "Tab") {
    const list = [...el.querySelectorAll<HTMLButtonElement>("button")];
    const i = list.indexOf(document.activeElement as HTMLButtonElement);
    e.preventDefault();
    list[(i + (e.shiftKey ? list.length - 1 : 1) + list.length) % list.length]?.focus();
  } else if (e.key !== "F5" && e.key !== "F11" && e.key !== "F12" && !e.ctrlKey && !e.metaKey) {
    e.preventDefault();
  }
}
for (const t of ["keydown", "keyup", "keypress"] as const) window.addEventListener(t, onKey, true);

let styled = false;
function styles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.textContent = `
body.odt-on > *:not(canvas):not(.odt):not(.ods):not(dialog):not(script):not(style):not(svg) { visibility: hidden !important; }
.odt { position: fixed; inset: 0; z-index: 2147481000; display: grid; place-items: center; overflow-y: auto;
  padding: max(20px, env(safe-area-inset-top)) max(16px, env(safe-area-inset-right)) max(24px, env(safe-area-inset-bottom)) max(16px, env(safe-area-inset-left));
  background: radial-gradient(120% 90% at 50% 0%, rgba(29, 37, 64, .45), rgba(8, 10, 14, .72));
  -webkit-backdrop-filter: blur(7px) saturate(.85); backdrop-filter: blur(7px) saturate(.85);
  font: 15px/1.4 Inter, system-ui, sans-serif; color: #f2efe8; animation: odt-in .35s ease both; }
@keyframes odt-in { from { opacity: 0; } }
.odt-card { width: min(440px, 100%); padding: 30px 26px 22px; border-radius: 26px; text-align: center;
  background: rgba(24, 30, 40, .74); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px);
  border: 1px solid rgba(255, 255, 255, .14); box-shadow: 0 30px 90px rgba(0, 0, 0, .55), inset 0 1px 0 rgba(255, 255, 255, .06);
  animation: odt-up .45s cubic-bezier(.2, .8, .2, 1) both; }
@keyframes odt-up { from { transform: translateY(14px) scale(.98); opacity: 0; } }
.odt-logo { font: 700 clamp(28px, 8vw, 40px) "Iowan Old Style", Palatino, Georgia, serif; letter-spacing: .18em; text-shadow: 0 4px 30px rgba(0, 0, 0, .6); }
.odt-logo span { color: #e2b54f; } .odt-logo small { font-size: .45em; letter-spacing: .08em; color: #9a968d; }
.odt-tag { margin: 6px 0 20px; color: #c9c2b2; font-size: 14px; }
.odt-who { display: flex; align-items: center; gap: 12px; text-align: left; padding: 12px 14px; margin-bottom: 18px; border-radius: 16px;
  background: rgba(255, 255, 255, .06); border: 1px solid rgba(255, 255, 255, .1); }
.odt-who i { flex: none; width: 42px; height: 42px; border-radius: 50%; display: grid; place-items: center; font: 800 18px Inter, system-ui, sans-serif;
  font-style: normal; color: #052a26; background: linear-gradient(135deg, #7ee6dc, #4fd1c5); box-shadow: 0 0 0 3px rgba(79, 209, 197, .25); }
.odt-who b { font-size: 16px; } .odt-who em { margin-left: 8px; font: 700 11px Inter, system-ui, sans-serif; font-style: normal; text-transform: uppercase;
  letter-spacing: .08em; color: #052a26; background: #e2b54f; border-radius: 999px; padding: 2px 8px; vertical-align: 2px; }
.odt-who small { display: block; color: #9fe7e0; font-size: 13px; margin-top: 2px; }
.odt-acts { display: grid; gap: 10px; }
.odt-play, .odt-btn { min-height: 52px; border-radius: 16px; font: 800 17px Inter, system-ui, sans-serif; cursor: pointer; letter-spacing: .02em; }
.odt-play { min-height: 60px; font-size: 20px; letter-spacing: .12em; text-transform: uppercase; border: 0; color: #052a26;
  background: linear-gradient(180deg, #6fe0d5, #4fd1c5); box-shadow: 0 10px 30px rgba(79, 209, 197, .35); }
.odt-play:hover, .odt-play:focus-visible { filter: brightness(1.08); outline: 3px solid rgba(79, 209, 197, .45); outline-offset: 3px; }
.odt-btn { border: 1px solid rgba(255, 255, 255, .16); background: rgba(255, 255, 255, .07); color: #f2efe8; }
.odt-btn:hover, .odt-btn:focus-visible { background: rgba(255, 255, 255, .13); outline: 2px solid rgba(79, 209, 197, .5); outline-offset: 2px; }
.odt-btn.out { color: #ffb4a8; }
.odt-news { margin-top: 14px; border: 0; background: none; color: #9fe7e0; font: 600 14px Inter, system-ui, sans-serif; cursor: pointer; text-decoration: underline; text-underline-offset: 3px; }
.odt-keys { margin: 12px 0 0; color: #8d897f; font-size: 12px; }
.odt-keys kbd { font: 700 11px Inter, system-ui, sans-serif; padding: 1px 6px; border-radius: 6px; border: 1px solid rgba(255, 255, 255, .2); background: rgba(255, 255, 255, .06); color: #d8d3c8; }
@media (hover: none) and (pointer: coarse) { .odt-keys { display: none; } }
@media (max-height: 600px) { .odt-card { padding: 18px 20px 14px; } .odt-tag { margin-bottom: 12px; } .odt-play { min-height: 52px; } }
@media (prefers-reduced-motion: reduce) { .odt, .odt-card { animation: none; } }
`;
  document.head.append(s);
}
