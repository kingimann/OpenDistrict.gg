// Staff roles in the page (server migration 104_staff_roles.sql; owner, 2026-12-18: "add admin, mod roles."). The
// server decides everything: who is staff, what each role may do, who is muted, kicked or banned. This file only:
//   * keeps the public staff list (/api/ac/staff/list: staff ids, names and roles, and the players muted now), asked
//     again every `ttl` seconds, for the small Owner / Admin / Mod badges next to names wherever names show. A badge
//     is drawn from that list only, never from what a player says about themselves: Realtime presence is self-reported,
//     so a name on the map gets a badge only when its id AND its name match a staff member on the server's list;
//   * knows who is muted now (isMuted). The map's chat used to go over Realtime, where only the pages could hide a
//     muted player; it now goes through the game server and the database's judge (chat.ts, migration 109), which
//     refuses a muted player's line before anyone gets it;
//   * reads the signed-in player's own status (/api/ac/staff/status): their role, a mute in force ("You are muted for
//     N minutes"), warnings they have not seen yet;
//   * shows a banned player why they were signed out: "You are banned until ... Reason: ...". A ban signs the player
//     out everywhere; the page that still holds the old token asks /api/ac/staff/banned with it (no session needed).
// Every call goes to /api/ac/staff/*: the OkayScript server and the SQL API both forward that path to the database with
// the body, so no server rebuild was needed for any of this.
import * as Api from "./api.js";

type J = Record<string, any>;   // the server's JSON
export type Role = "owner" | "admin" | "mod";
export interface StaffEntry { id: number; name: string; role: Role }
export interface MyStaff { role: Role; perms: string[] }

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const LABEL: Record<Role, string> = { owner: "Owner", admin: "Admin", mod: "Mod" };

let byId = new Map<number, StaffEntry>();
let byName = new Map<string, StaffEntry>();
let muted = new Set<number>();
let listAt = 0, listTtl = 60, listing: Promise<void> | null = null;
const listeners: Array<() => void> = [];

// ---- the public list --------------------------------------------------------------------------------------------

/** Asks the server for the staff and mute list when the one held is older than its ttl (or `force`). */
export function refreshStaffList(force = false): Promise<void> {
  if (!force && Date.now() - listAt < listTtl * 1000) return Promise.resolve();
  if (listing) return listing;
  listing = Api.getPublic<J>("/api/ac/staff/list").then((r) => {
    const s = new Map<number, StaffEntry>(), n = new Map<string, StaffEntry>();
    for (const e of (r.staff as J[]) ?? []) {
      if (e.role !== "owner" && e.role !== "admin" && e.role !== "mod") continue;
      const x: StaffEntry = { id: Number(e.id), name: String(e.name), role: e.role };
      s.set(x.id, x); n.set(x.name.toLowerCase(), x);
    }
    byId = s; byName = n;
    muted = new Set(((r.muted as unknown[]) ?? []).map(Number));
    listTtl = Math.max(10, Number(r.ttl) || 60);
    listAt = Date.now();
    for (const f of listeners) f();
  }).catch(() => { listAt = Date.now() - (listTtl - 15) * 1000; /* try again in 15 s */ }).finally(() => { listing = null; });
  return listing;
}
/** Called whenever a new list arrives (to redraw names). */
export function onStaffList(f: () => void): void { listeners.push(f); }

/** The staff role of a player the server named (an id from the server: friends, party, search). */
export function roleOf(id: number): Role | null { return byId.get(id)?.role ?? null; }
/** The role for a name the server sent (party chat lines carry a name, not an id). */
export function roleOfName(name: string): Role | null { return byName.get(name.toLowerCase())?.role ?? null; }
/** For a self-reported identity (Realtime presence): a role only when the id and the name both match the list. */
export function roleOfClaim(id: number, name: string): Role | null {
  const e = byId.get(id);
  return e && e.name.toLowerCase() === String(name).toLowerCase() ? e.role : null;
}
export function isMuted(id: number): boolean { return muted.has(id); }

/** A small badge, or "" for players who are not staff. */
export function badgeHtml(role: Role | null): string {
  return role ? `<em class="sb sb-${role}" title="${LABEL[role]} of OpenDistrict">${LABEL[role]}</em>` : "";
}
export const badgeFor = (id: number): string => badgeHtml(roleOf(id));
export const badgeForName = (name: string): string => badgeHtml(roleOfName(name));

// ---- the signed-in player's own status --------------------------------------------------------------------------

let mine: { staff: MyStaff | null; mutedUntil: number; muteReason: string } = { staff: null, mutedUntil: 0, muteReason: "" };
const statusListeners: Array<(s: MyStaff | null) => void> = [];
export function onMyStaff(f: (s: MyStaff | null) => void): void { statusListeners.push(f); }
export function myStaff(): MyStaff | null { return mine.staff; }
export function can(perm: string): boolean { return !!mine.staff && mine.staff.perms.includes(perm); }

/** "You are muted for N minutes", or "" when not muted. */
export function muteLine(): string {
  const left = mine.mutedUntil - Date.now();
  if (left <= 0) return "";
  const m = Math.max(1, Math.ceil(left / 60000));
  return `You are muted for ${m} minute${m === 1 ? "" : "s"}`;
}

let warnShown = new Set<number>();
let toldMute = 0;
/** Reads the player's role, mute and new warnings (after sign-in, and now and then). Warnings are shown once. */
export async function refreshMyStatus(toast?: (t: string, tone?: boolean | "good" | "bad") => void): Promise<void> {
  if (!Api.signedIn()) { setMine(null, 0, ""); return; }
  try {
    const r = await Api.post<J>("/api/ac/staff/status", {});
    const until = r.muted ? Date.parse(r.muted.until) : 0, wasUntil = mine.mutedUntil;
    setMine(r.staff ? { role: r.staff.role, perms: r.staff.perms ?? [] } : null, until, r.muted?.reason ?? "");
    // a mute the page did not know about yet: said once ("You are muted for N minutes"), then on every try to chat
    if (until && until !== wasUntil && until !== toldMute) { toldMute = until; toast?.(`${muteLine()}${r.muted?.reason ? `. Reason: ${r.muted.reason}` : ""}`, "bad"); }
    const fresh = ((r.warnings as J[]) ?? []).filter((w) => !warnShown.has(Number(w.id)));
    if (fresh.length) {
      for (const w of fresh) warnShown.add(Number(w.id));
      showNotice("A warning from a moderator", fresh.map((w) => esc(w.reason)).join("<br>"), "Please keep to the rules. More warnings can lead to a mute or a ban.", async () => {
        try { await Api.post("/api/ac/staff/status", { ack: true }); } catch { /* shown again next time */ }
      });
    }
  } catch (e) {
    if (e instanceof Api.ApiError && e.status === 401) setMine(null, 0, "");
    else if (toast && !(Api.isNetworkError(e))) toast(e instanceof Error ? e.message : String(e), true);
  }
}
function setMine(s: MyStaff | null, until: number, reason: string): void {
  const was = JSON.stringify(mine.staff);
  mine = { staff: s, mutedUntil: until, muteReason: reason };
  document.body.classList.toggle("is-staff", !!s);
  document.body.dataset.staffRole = s?.role ?? "";
  if (JSON.stringify(s) !== was) for (const f of statusListeners) f(s);
}

// ---- a ban, shown to the page that was signed out by it --------------------------------------------------------

let banShown = false;
/** Asks whether `token` was signed out by a ban; if so, the ban screen. True when banned. */
export async function checkBanned(token: string): Promise<boolean> {
  if (!token || banShown) return banShown;
  try {
    const r = await Api.sql<J>("POST", "/api/ac/staff/banned", { token });
    if (!r?.banned) return false;
    showBanScreen(r.permanent ? null : String(r.until), String(r.reason ?? ""));
    return true;
  } catch {
    return false;
  }
}

export function showBanScreen(until: string | null, reason: string): void {
  banShown = true;
  injectStaffStyles();
  let el = document.getElementById("ban-screen");
  if (!el) { el = document.createElement("div"); el.id = "ban-screen"; document.body.appendChild(el); }
  const when = until ? new Date(until).toLocaleString(undefined, { weekday: "short", month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "";
  el.innerHTML = `<div class="bs-card" role="alertdialog" aria-labelledby="bs-title">
      <div class="bs-icon" aria-hidden="true">⛔</div>
      <h2 id="bs-title">${until ? `You are banned until ${esc(when)}` : "You are banned for good"}</h2>
      <p class="bs-reason"><b>Reason:</b> ${esc(reason || "not given")}</p>
      <p class="muted">A member of the OpenDistrict staff banned this account. ${until ? "You can play again once the ban ends." : ""}
        Players with an account can appeal from the sign-in screen.</p>
      <div class="bs-acts"><button type="button" class="ghost" id="bs-other">Use another account</button></div>
    </div>`;
  el.hidden = false;
  el.querySelector("#bs-other")!.addEventListener("click", () => { banShown = false; el!.hidden = true; Api.setToken(""); location.reload(); });
}

// ---- small notices (a warning, a mute) -----------------------------------------------------------------------------

export function showNotice(title: string, html: string, foot: string, done?: () => void): void {
  injectStaffStyles();
  let d = document.getElementById("staff-notice") as HTMLDialogElement | null;
  if (!d) { d = document.createElement("dialog"); d.id = "staff-notice"; d.className = "sn-dialog"; document.body.appendChild(d); }
  d.innerHTML = `<form method="dialog"><h2>${esc(title)}</h2><p class="sn-body">${html}</p><p class="muted">${esc(foot)}</p>
    <div class="ac-acts"><button type="submit" class="gold">OK</button></div></form>`;
  const dlg = d;
  dlg.addEventListener("close", () => done?.(), { once: true });
  if (!dlg.open) dlg.showModal();
}

// ---- styles (the badges are used by the map, the social screens and the staff panel) ------------------------------

let styled = false;
export function injectStaffStyles(): void {
  if (styled) return;
  styled = true;
  const s = document.createElement("style");
  s.id = "staff-styles";
  s.textContent = `
.sb { display: inline-block; margin: 0 0 0 5px; padding: 1px 5px 0; border-radius: 4px; font: 700 9.5px/14px system-ui, sans-serif;
  letter-spacing: .6px; text-transform: uppercase; font-style: normal; vertical-align: 1px; white-space: nowrap; border: 1px solid; }
.sb-owner { color: #1b1408; background: linear-gradient(180deg, #f3d27a, #c99a2e); border-color: #f7e2a4; box-shadow: 0 0 8px rgba(243,210,122,.45); }
.sb-admin { color: #fff; background: linear-gradient(180deg, #d6453a, #9c2a22); border-color: #ef7d72; }
.sb-mod { color: #fff; background: linear-gradient(180deg, #3f86d9, #275fa6); border-color: #7fb2ef; }
#ban-screen { position: fixed; inset: 0; z-index: 1000; display: grid; place-items: center; padding: 20px;
  background: radial-gradient(ellipse at center, rgba(40,10,10,.92), rgba(6,7,9,.97)); backdrop-filter: blur(6px); }
#ban-screen[hidden] { display: none; }
#ban-screen .bs-card { width: min(460px, 100%); padding: 26px 24px 20px; border-radius: 16px; text-align: center;
  background: linear-gradient(180deg, rgba(30,24,24,.96), rgba(18,16,18,.96)); border: 1px solid #5a2a24;
  box-shadow: 0 30px 80px rgba(0,0,0,.7), inset 0 1px 0 rgba(255,255,255,.05); }
#ban-screen .bs-icon { font-size: 40px; line-height: 1; margin-bottom: 8px; }
#ban-screen h2 { margin: 0 0 12px; font-family: var(--serif, serif); font-weight: 400; font-size: 24px; color: #f1b4a9; }
#ban-screen .bs-reason { margin: 0 0 10px; padding: 10px 12px; border-radius: 10px; background: rgba(0,0,0,.3); border: 1px solid rgba(255,255,255,.08); }
#ban-screen .bs-acts { margin-top: 14px; display: flex; justify-content: center; }
.sn-dialog { max-width: 440px; }
.sn-dialog h2 { margin: 0 0 10px; }
.sn-dialog .sn-body { padding: 10px 12px; border-radius: 10px; background: rgba(0,0,0,.25); border: 1px solid rgba(255,255,255,.08); }
`;
  document.head.appendChild(s);
}
