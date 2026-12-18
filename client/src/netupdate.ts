// Keeping every player in a room on the same build (owner, 2026-12-18: "Can you improve so we don't have those
// limits": no playing on with an old client next to new ones). A page finds out it is out of date in two ways:
// * version.json (written per deploy by the Pages workflow) names another build than the page's own: read on load,
//   every two minutes and whenever the tab comes back into view, past every cache (no-store and a query);
// * someone in a live room runs a newer protocol (room.ts onNewer: their presence, or their "_update" message).
// Then a small "Update ready" bar shows and the page reloads itself at a safe moment, which each scene says
// (setSafe): at once on the map, in menus and lobbies; in zombie mode not while the host is mid-wave. The reload asks
// for the page again with ?v=<build> (keeping the room in the address), so neither the browser nor GitHub Pages hands
// back the old copy; there is no service worker. A page that already reloaded for the same build in the last minute
// does not loop: the bar stays, with a button.
import { ownBuild, readJson } from "./updater.js";
import type { Room } from "./room.js";

const POLL_MS = 2 * 60 * 1000;
let safe: () => boolean = () => true;
let wanted: { target: string; why: string } | null = null;
let started = false, timer = 0, bar: HTMLElement | null = null;

/** What the current scene says about reloading now (true: any time). */
export function setSafe(f: () => boolean): void { safe = f; }

/** Starts watching for a newer build (once per page); `room`, when given, also watches its members. */
export function watchUpdates(room?: Room | null): void {
  room?.onNewer(() => want("peer", "A newer version is in use by players here"));
  if (started) return;
  started = true;
  const check = async (): Promise<void> => {
    const v = await readJson<{ sha?: string; version?: string }>("version.json");
    const own = ownBuild();
    if (v?.sha && own !== "dev" && v.sha !== "dev" && v.sha !== own) want(v.sha, "A new version is out");
  };
  void check();
  window.setInterval(() => void check(), POLL_MS);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") void check(); });
}

/** This page is out of date (`target`: the build to load, or why). */
export function want(target: string, why: string): void {
  if (wanted) return;
  wanted = { target, why };
  showBar(why);
  timer = window.setInterval(tryReload, 1000);
  tryReload();
}
/** Whether this page knows it is out of date (tests, the scenes). */
export const updateWanted = (): boolean => !!wanted;

function tryReload(): void {
  if (!wanted || document.visibilityState === "hidden") return;
  let ok = false;
  try { ok = safe(); } catch { ok = false; }
  if (!ok) return;
  const key = "od.update.reloaded", last = (() => { try { return JSON.parse(sessionStorage.getItem(key) ?? "null") as { t: string; at: number } | null; } catch { return null; } })();
  if (last && last.t === wanted.target && Date.now() - last.at < 60000) {   // (just reloaded for it: no loop)
    window.clearInterval(timer); showBar(wanted.why, true); return;
  }
  try { sessionStorage.setItem(key, JSON.stringify({ t: wanted.target, at: Date.now() })); } catch { /* fine */ }
  window.clearInterval(timer);
  reloadNow();
}
function reloadNow(): void {
  const u = new URL(location.href);
  u.searchParams.set("v", wanted && /^[0-9a-f]{6,}$/.test(wanted.target) ? wanted.target : String(Date.now()));
  location.replace(u.href);
}
function showBar(why: string, manual = false): void {
  if (!bar) {
    bar = document.createElement("div"); bar.className = "od-update"; bar.setAttribute("role", "status");
    bar.style.cssText = "position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 8px);transform:translateX(-50%);z-index:9999;display:flex;gap:10px;align-items:center;" +
      "padding:6px 8px 6px 14px;border-radius:99px;background:rgba(14,18,24,.94);border:1px solid #d4a843;color:#f4ead2;font:600 13px system-ui;box-shadow:0 6px 20px rgba(0,0,0,.4)";
    document.body.append(bar);
  }
  bar.innerHTML = `<span>Update ready · ${manual ? "reload to keep playing with everyone" : "reloading when it is safe…"}</span><button type="button" style="border:0;border-radius:99px;padding:5px 12px;background:#d4a843;color:#1b1408;font:700 12px system-ui;cursor:pointer">Reload now</button>`;
  bar.title = why;
  bar.querySelector("button")!.onclick = () => reloadNow();
}
