// The staff panel (server migration 104_staff_roles.sql; owner, 2026-12-18: "add admin, mod roles."): a section of
// the game menu shown only to staff (body.is-staff, from /api/ac/staff/status). Four tabs:
//   Players  search by name or id, then a player's card: who they are, their sanctions and bans, reports about them,
//            their recent chat lines (to delete one), their money (admins: read only), and the actions your role may
//            take on them. The server says which actions (`can`): the same rules it checks when you press one, so a
//            mod never sees Ban for good, and nobody sees buttons on someone of their rank or higher.
//   Reports  the queue of players' reports, to look at the player, dismiss, or mark as dealt with
//   Log      everything staff did, newest first (read only: nobody can change it)
//   Team     who is staff, and (owner and admins) making and removing mods, and (owner) admins
// Every action asks for a reason in its own form before it is sent; the server refuses one without.
import * as Api from "./api.js";
import { hostRoot, onPick, setActive } from "./gamemenu.js";
import { badgeHtml, can, injectStaffStyles, myStaff, onMyStaff, refreshStaffList, type Role } from "./staff.js";

type J = Record<string, any>;
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (iso: string | null | undefined): string => !iso ? "" : iso.startsWith("infinity") ? "for good"
  : new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
const money = (n: number): string => "$" + Math.round(n).toLocaleString("en-US");
const role = (r: unknown): Role | null => (r === "owner" || r === "admin" || r === "mod" ? r : null);

let page: HTMLElement | null = null;
let tab: "players" | "reports" | "log" | "team" = "players";
let me: J | null = null;            // /api/ac/staff/me
let query = "", results: J[] = [], card: J | null = null;
let toast: (text: string, tone?: boolean | "good" | "bad") => void = () => {};

const call = <T = J>(name: string, args: J = {}): Promise<T> => Api.post<T>(`/api/ac/staff/${name}`, args);
const errText = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// What each action is called, what it needs and what it asks for.
const ACTS: Record<string, { label: string; tone?: string; minutes?: "mute" | "ban_temp" | "freeze"; help: string }> = {
  warn: { label: "Warn", help: "They see this the next time they play." },
  mute: { label: "Mute…", minutes: "mute", help: "No chat (friends, party, the map) until it ends." },
  unmute: { label: "Unmute", help: "They can chat again at once." },
  kick: { label: "Kick", help: "Out of their zombie or raid match, and kept out of new ones for a few minutes." },
  ban_temp: { label: "Ban…", tone: "bad", minutes: "ban_temp", help: "Signed out everywhere until it ends. They see the reason." },
  ban: { label: "Ban for good", tone: "bad", help: "Signed out for good. They see the reason and can appeal." },
  unban: { label: "Unban", help: "Lifts every ban they have now." },
  // (migration 116) any request that would pay them is refused until it ends; everything else works
  freeze: { label: "Freeze earnings…", tone: "warn", minutes: "freeze", help: "Nothing pays them until it ends (pending review); they can still play." },
  unfreeze: { label: "Unfreeze", help: "They can earn again at once." },
};

async function draw(): Promise<void> {
  if (!page) return;
  setActive("mod");
  page.hidden = false;
  if (!myStaff()) { page.innerHTML = `<p class="muted">Staff only.</p>`; return; }
  let who: J;
  try { who = await call("me"); } catch (e) { page.innerHTML = `<p class="muted">${esc(errText(e))}</p>`; return; }
  me = who;
  const tabs: Array<[typeof tab, string, boolean]> = [
    ["players", "Players", can("player.view_basic")], ["reports", "Reports", can("reports.view")],
    ["log", "Staff log", can("staff.log_view")], ["team", "Team", true],
  ];
  if (!tabs.find(([t, , ok]) => t === tab && ok)) tab = "team";
  page.innerHTML = `<div class="sp-head"><div class="sp-me">You are ${badgeHtml(role(who.role))} <span class="muted">${esc(who.name)}</span></div>
      <nav class="sp-tabs" role="tablist">${tabs.filter(([, , ok]) => ok).map(([t, l]) => `<button type="button" role="tab" data-sp-tab="${t}" class="${t === tab ? "on" : ""}" aria-selected="${t === tab}">${l}</button>`).join("")}</nav></div>
    <div class="sp-body" id="sp-body"><p class="muted">Loading…</p></div>`;
  await drawTab();
}

async function drawTab(): Promise<void> {
  const body = page?.querySelector<HTMLElement>("#sp-body");
  if (!body) return;
  try {
    if (tab === "players") body.innerHTML = playersHtml();
    else if (tab === "reports") body.innerHTML = reportsHtml((await call("reports", { status: "open" })).reports as J[]);
    else if (tab === "log") body.innerHTML = logHtml((await call("log")).log as J[]);
    else body.innerHTML = teamHtml();
  } catch (e) {
    body.innerHTML = `<p class="muted">${esc(errText(e))}</p>`;
  }
  if (tab === "players") body.querySelector<HTMLInputElement>("#sp-q")?.focus({ preventScroll: true });
}

// ---- players ------------------------------------------------------------------------------------------------------

const flags = (p: J): string => `${badgeHtml(role(p.role))}${p.guest ? ' <small class="em-tag">guest</small>' : ""}${p.banned ? ` <small class="em-tag bad">banned${p.bannedUntil && !String(p.bannedUntil).startsWith("infinity") ? " until " + esc(when(p.bannedUntil)) : ""}</small>` : ""}${p.mutedUntil ? ` <small class="em-tag warn">muted until ${esc(when(p.mutedUntil))}</small>` : ""}${p.frozenUntil ? ` <small class="em-tag warn">earnings frozen until ${esc(when(p.frozenUntil))}</small>` : ""}`;

function playersHtml(): string {
  const list = results.map((p) => `<li><button type="button" class="link" data-sp-player="${p.id}"><b>${esc(p.name)}</b></button>${flags(p)}
      <small class="muted">level ${p.level} · seen ${esc(when(p.lastSeen))}</small></li>`).join("");
  return `<form class="sp-search" id="sp-search"><input id="sp-q" type="text" enterkeyhint="search" placeholder="Search players by name or id" value="${esc(query)}" autocomplete="off" aria-label="Search players">
      <button type="submit" class="gold small">Search</button></form>
    ${card ? cardHtml(card) : results.length ? `<ul class="ac-list sp-results">${list}</ul>` : query ? `<p class="muted">Nobody found.</p>` : `<p class="muted">Find a player to see their card.</p>`}`;
}

function cardHtml(p: J): string {
  const canDo = new Set<string>(p.can ?? []);
  const acts = Object.entries(ACTS).filter(([k]) => canDo.has(k)
      && (k !== "unmute" || p.mutedUntil) && (k !== "unban" || p.banned) && !((k === "ban" || k === "ban_temp") && p.banned)
      && (k !== "unfreeze" || p.frozenUntil) && (k !== "freeze" || !p.frozenUntil))
    .map(([k, a]) => `<button type="button" class="ghost small${a.tone ? " " + a.tone : ""}" data-sp-act="${k}">${a.label}</button>`).join("");
  const roleActs = [
    canDo.has("grant_mod") && p.role !== "mod" && !p.guest ? `<button type="button" class="ghost small" data-sp-grant="mod">Make mod</button>` : "",
    canDo.has("grant_admin") && p.role !== "admin" && !p.guest ? `<button type="button" class="ghost small" data-sp-grant="admin">Make admin</button>` : "",
    canDo.has("revoke") ? `<button type="button" class="ghost small bad" data-sp-revoke>Remove from staff</button>` : "",
  ].join("");
  const sanctions = (p.sanctions as J[]).map((s) => `<li><div><small class="em-tag ${s.kind === "ban" ? "bad" : s.kind === "warn" ? "" : "warn"}">${esc(s.kind)}</small>
      ${s.active ? '<small class="em-tag good">in force</small>' : s.liftedAt ? '<small class="em-tag">lifted</small>' : ""}
      <small class="muted">${esc(when(s.at))} by ${esc(s.by ?? "the system")}${s.until ? " · until " + esc(when(s.until)) : s.kind === "ban" ? " · for good" : ""}</small>
      <p>${esc(s.reason)}</p>${s.liftedAt ? `<p class="muted">Lifted ${esc(when(s.liftedAt))} by ${esc(s.liftedBy ?? "")}: ${esc(s.liftReason ?? "")}</p>` : ""}</div></li>`).join("");
  const bans = (p.bans as J[]).filter((b) => !(p.sanctions as J[]).some((s) => s.banId === b.id))
    .map((b) => `<li><div><small class="em-tag bad">${esc(b.source)} ban</small> <small class="muted">${esc(when(b.at))}${b.permanent ? " · for good" : " · until " + esc(when(b.until))}${b.lifted ? " · lifted" : ""}</small><p>${esc(b.reason)}</p></div></li>`).join("");
  const reports = p.reports ? (p.reports as J[]).map((r) => `<li><div><small class="em-tag">${esc(r.reason)}</small> <small class="muted">${esc(when(r.at))} by ${esc(r.by)} · ${esc(r.status)}</small>${r.note ? `<p>${esc(r.note)}</p>` : ""}</div></li>`).join("") : null;
  const chat = p.chat ? (p.chat as J[]).map((c) => `<li><div><small class="em-tag">${c.kind === "dm" ? "to " + esc(c.to) : "party"}</small> <small class="muted">${esc(when(c.at))}</small><p>${esc(c.body)}</p></div>
      ${canDo.has("delete_message") ? `<div class="ac-row-acts"><button type="button" class="ghost small bad" data-sp-del="${c.id}" data-kind="${c.kind}">Delete</button></div>` : ""}</li>`).join("") : null;
  const eco = p.economy as J | undefined;
  const sec = (title: string, html: string | null, empty: string): string => html === null ? "" : `<section class="ac-sec"><h3>${title}</h3>${html ? `<ul class="ac-list">${html}</ul>` : `<p class="muted">${empty}</p>`}</section>`;
  return `<button type="button" class="ghost small" data-sp-back>‹ Back to results</button>
    <div class="sp-card">
      <section class="ac-sec sp-who"><h3>${esc(p.name)} ${flags(p)}</h3>
        <p class="muted">Id ${p.id} · level ${p.level} · joined ${esc(when(p.created))} · last seen ${esc(when(p.lastSeen))}</p>
        ${acts ? `<div class="ac-row-acts sp-acts">${acts}</div>` : `<p class="muted">${p.role && (p.can as string[]).length === 0 ? "They are staff of your rank or higher: you cannot act on them." : "Your role has no actions for this player."}</p>`}
        ${roleActs ? `<div class="ac-row-acts sp-acts">${roleActs}</div>` : ""}</section>
      ${eco ? `<section class="ac-sec"><h3>Money <small class="muted">(read only)</small></h3><p>Cash ${money(eco.cash)} · bank ${money(eco.bank)} · dirty ${money(eco.dirtyCash)} · ${eco.properties} propert${eco.properties === 1 ? "y" : "ies"}</p>
        ${(eco.ledger as J[]).length ? `<ul class="ac-list sp-ledger">${(eco.ledger as J[]).map((l) => `<li><span>${esc(l.kind)}</span><span class="${l.amount < 0 ? "bad" : "good"}">${l.amount < 0 ? "−" : "+"}${money(Math.abs(l.amount))}</span><small class="muted">${esc(when(l.at))}</small></li>`).join("")}</ul>` : ""}</section>` : ""}
      ${sec("Sanctions", sanctions + bans, "None.")}
      ${sec("Reports about them", reports, "None.")}
      ${sec("Recent chat", chat, "Nothing recent.")}
    </div>`;
}

async function openCard(id: number): Promise<void> {
  try { card = await call("player", { id }); } catch (e) { toast(errText(e), true); return; }
  if (tab !== "players") { tab = "players"; await draw(); } else await drawTab();
}

// The form every action goes through: a reason (required), and how long where it needs it.
function actForm(title: string, help: string, minutes: null | { max: number; def: number; forGood?: boolean }): Promise<{ reason: string; minutes?: number } | null> {
  let d = document.getElementById("sp-act") as HTMLDialogElement | null;
  if (!d) { d = document.createElement("dialog"); d.id = "sp-act"; d.className = "ac-dialog sp-dialog"; document.body.appendChild(d); }
  const min = Number(me?.limits?.reasonMin ?? 5);
  const presets = minutes ? [[10, "10 min"], [60, "1 hour"], [1440, "1 day"], [10080, "7 days"], [43200, "30 days"]].filter(([m]) => (m as number) <= minutes.max) : [];
  // (novalidate: the form's own messages say what is missing, in the game's words, not the browser's bubble)
  d.innerHTML = `<form method="dialog" class="ac-form" novalidate>
      <h2>${esc(title)}</h2><p class="muted">${esc(help)}</p>
      ${minutes ? `<label><span>How long (minutes, at most ${minutes.max.toLocaleString()})</span>
        <div class="sp-presets">${presets.map(([m, l]) => `<button type="button" class="ghost small" data-min="${m}">${l}</button>`).join("")}</div>
        <input id="sp-min" type="number" min="1" max="${minutes.max}" step="1" value="${minutes.def}" required></label>` : ""}
      <label><span>Reason (required, ${min}+ characters; kept in the staff log${title.startsWith("Ban") || title.startsWith("Warn") ? ", and the player sees it" : ""})</span>
        <textarea id="sp-reason" maxlength="500" rows="3" required minlength="${min}"></textarea></label>
      <p class="ac-msg" id="sp-msg" hidden></p>
      <div class="ac-acts"><button type="button" class="ghost" id="sp-cancel">Cancel</button><button type="submit" class="gold" id="sp-go">Confirm</button></div>
    </form>`;
  const dlg = d;
  return new Promise((done) => {
    let answered = false;
    const finish = (v: { reason: string; minutes?: number } | null): void => { if (answered) return; answered = true; dlg.close(); done(v); };
    dlg.querySelector("#sp-cancel")!.addEventListener("click", () => finish(null));
    dlg.addEventListener("close", () => finish(null), { once: true });
    dlg.querySelectorAll<HTMLElement>("[data-min]").forEach((b) => b.addEventListener("click", () => { dlg.querySelector<HTMLInputElement>("#sp-min")!.value = b.dataset.min!; }));
    dlg.querySelector("form")!.addEventListener("submit", (e) => {
      e.preventDefault();
      const reason = dlg.querySelector<HTMLTextAreaElement>("#sp-reason")!.value.trim();
      const msg = dlg.querySelector<HTMLElement>("#sp-msg")!;
      if (reason.length < min) { msg.hidden = false; msg.textContent = `Give a reason (${min} characters or more).`; return; }
      const m = minutes ? Number(dlg.querySelector<HTMLInputElement>("#sp-min")!.value) : undefined;
      if (minutes && (!m || m < 1 || m > minutes.max)) { msg.hidden = false; msg.textContent = `How long? 1 to ${minutes.max} minutes.`; return; }
      finish(m === undefined ? { reason } : { reason, minutes: m });
    });
    dlg.showModal();
    dlg.querySelector<HTMLElement>(minutes ? "#sp-min" : "#sp-reason")!.focus();
  });
}

async function act(kind: string, extra: J = {}): Promise<void> {
  if (!card) return;
  const a = ACTS[kind];
  const lim = me?.limits ?? {};
  const minutes = a?.minutes === "mute" ? { max: Number(lim.muteMaxMinutes ?? 43200), def: 60 }
    : a?.minutes === "ban_temp" ? { max: Number(can("player.ban") ? lim.banMaxMinutes : lim.modBanMaxMinutes) || 10080, def: 1440 }
    : a?.minutes === "freeze" ? { max: 43200, def: 1440 } : null;
  const title = kind === "delete_message" ? "Delete this message" : `${(a?.label ?? kind).replace("…", "")} ${card.name}`;
  const f = await actForm(title, kind === "delete_message" ? "The message is removed for everyone; its words are kept in the staff log." : a?.help ?? "", minutes);
  if (!f) return;
  try {
    const r = await call<J>("act", { action: kind === "ban_temp" ? "ban" : kind, target: card.id, reason: f.reason, ...(f.minutes ? { minutes: f.minutes } : {}), ...extra });
    toast(String(r.line ?? "Done."), "good");
    void refreshStaffList(true);
    await openCard(card.id);
  } catch (e) {
    toast(errText(e), true);
  }
}

// ---- reports, log, team -------------------------------------------------------------------------------------------

function reportsHtml(list: J[]): string {
  const items = list.map((r) => `<li><div><b>${esc(r.subject)}</b>${badgeHtml(role(r.subjectRole))} <small class="em-tag">${esc(r.reason)}</small>
      <small class="muted">by ${esc(r.by)}, ${esc(when(r.at))}</small>${r.note ? `<p>${esc(r.note)}</p>` : ""}</div>
      <div class="ac-row-acts"><button type="button" class="ghost small" data-sp-player="${r.subjectId}">Look</button>
        ${can("reports.resolve") ? `<button type="button" class="ghost small" data-sp-resolve="${r.id}" data-status="dismissed">Dismiss</button>
        <button type="button" class="ghost small" data-sp-resolve="${r.id}" data-status="actioned">Dealt with</button>` : ""}</div></li>`).join("");
  return items ? `<ul class="ac-list">${items}</ul>` : `<p class="muted">No open reports. Nice.</p>`;
}

const ACTION_WORDS: Record<string, string> = { warn: "warned", mute: "muted", unmute: "unmuted", kick: "kicked", ban: "banned", unban: "unbanned",
  delete_message: "deleted a message of", grant: "made staff:", revoke: "removed from staff:", set_owner: "owner set:", report_dismissed: "dismissed a report on",
  report_actioned: "dealt with a report on" };
function logHtml(list: J[]): string {
  const items = list.map((l) => {
    const d = l.details ?? {};
    const extra = [d.role ? `role ${d.role}` : "", d.minutes ? `${Math.round(d.minutes)} min` : "", l.action === "ban" && d.permanent ? "for good" : "", d.body ? `“${d.body}”` : ""].filter(Boolean).join(" · ");
    return `<li><div><b>${esc(l.who ?? "system")}</b> ${esc(ACTION_WORDS[l.action] ?? l.action)} <b>${esc(l.target ?? "")}</b>
      ${extra ? `<small class="muted">${esc(extra)}</small>` : ""}<small class="muted sp-at">${esc(when(l.at))}</small>${l.reason ? `<p>${esc(l.reason)}</p>` : ""}</div>
      ${l.targetId ? `<div class="ac-row-acts"><button type="button" class="ghost small" data-sp-player="${l.targetId}">Look</button></div>` : ""}</li>`;
  }).join("");
  return items ? `<ul class="ac-list sp-log">${items}</ul>` : `<p class="muted">Nothing yet.</p>`;
}

function teamHtml(): string {
  const roles = (me?.roles as J[] ?? []).map((r) => `<li><div>${badgeHtml(role(r.role))} <small class="muted">rank ${r.rank}</small>
      <p class="sp-perms">${(r.perms as string[]).map((x) => `<code>${esc(x)}</code>`).join(" ")}</p></div></li>`).join("");
  const team = me?.team as J[] | null;
  const manage = can("staff.grant_mod") || can("staff.grant_admin");
  return `${team ? `<section class="ac-sec"><h3>Staff</h3><ul class="ac-list">${team.map((t) => `<li><div><button type="button" class="link" data-sp-player="${t.id}"><b>${esc(t.name)}</b></button>${badgeHtml(role(t.role))}
        <small class="muted">since ${esc(when(t.since))}${t.by ? " · by " + esc(t.by) : ""}</small></div></li>`).join("")}</ul>
      ${manage ? `<p class="muted">To make someone ${can("staff.grant_admin") ? "a mod or an admin" : "a mod"}, find them under Players and open their card.</p>` : ""}</section>` : ""}
    <section class="ac-sec"><h3>What each role can do</h3><p class="muted">Nobody can act on staff of their own rank or higher, or grant a role at or above their own. The owner cannot be removed.</p><ul class="ac-list">${roles}</ul></section>`;
}

// ---- wiring ---------------------------------------------------------------------------------------------------------

function wire(): void {
  if (!page) return;
  page.addEventListener("submit", async (e) => {
    const f = (e.target as HTMLElement).closest("#sp-search");
    if (!f) return;
    e.preventDefault();
    query = page!.querySelector<HTMLInputElement>("#sp-q")!.value.trim();
    card = null;
    try { results = query ? ((await call("players", { q: query })).players as J[]) : []; } catch (err) { toast(errText(err), true); }
    await drawTab();
  });
  page.addEventListener("click", async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!t) return;
    const d = t.dataset;
    if (d.spTab) { tab = d.spTab as typeof tab; page!.querySelectorAll<HTMLElement>("[data-sp-tab]").forEach((b) => { b.classList.toggle("on", b === t); b.setAttribute("aria-selected", String(b === t)); }); await drawTab(); return; }
    if (d.spPlayer) return void openCard(Number(d.spPlayer));
    if ("spBack" in d) { card = null; return void drawTab(); }
    if (d.spAct) return void act(d.spAct);
    if (d.spDel) return void act("delete_message", { kind: d.kind, message: Number(d.spDel) });
    if (d.spGrant && card) {
      const f = await actForm(`Make ${card.name} ${d.spGrant === "mod" ? "a mod" : "an admin"}`, "They get the staff panel and a badge next to their name.", null);
      if (!f) return;
      try { toast(String((await call<J>("grant", { target: card.id, role: d.spGrant, reason: f.reason })).line), "good"); void refreshStaffList(true); await openCard(card.id); } catch (err) { toast(errText(err), true); }
      return;
    }
    if ("spRevoke" in d && card) {
      const f = await actForm(`Remove ${card.name} from staff`, "They lose the staff panel and their badge.", null);
      if (!f) return;
      try { toast(String((await call<J>("revoke", { target: card.id, reason: f.reason })).line), "good"); void refreshStaffList(true); await openCard(card.id); } catch (err) { toast(errText(err), true); }
      return;
    }
    if (d.spResolve) {
      try { toast(String((await call<J>("resolve", { id: Number(d.spResolve), status: d.status })).line), "good"); } catch (err) { toast(errText(err), true); }
      await drawTab();
    }
  });
}

const CSS = `
body:not(.is-staff) [data-tab=mod], body:not(.is-staff) [data-sec=mod] { display: none !important; }
#staffpanel { overflow-y: auto; padding: 14px 26px 22px; overscroll-behavior: contain; }
#gm .gm-content > #staffpanel { flex: 1; min-height: 0; }
.sp-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; margin-bottom: 14px; }
.sp-me { display: flex; align-items: center; gap: 6px; }
.sp-tabs { display: flex; gap: 4px; padding: 3px; border-radius: 11px; background: rgba(0,0,0,.28); border: 1px solid var(--line, rgba(255,255,255,.1)); }
.sp-tabs button { border: 0; background: none; color: var(--muted); font: inherit; font-size: 13px; font-weight: 600; padding: 7px 14px; border-radius: 8px; cursor: pointer; }
.sp-tabs button.on { background: linear-gradient(180deg, rgba(212,168,67,.28), rgba(212,168,67,.12)); color: var(--gold-hi, #f0d48a); }
.sp-search { display: flex; gap: 8px; margin-bottom: 14px; }
.sp-search input { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface-2); color: var(--text); }
.sp-results li { align-items: center; justify-content: flex-start; }
.sp-results li small.muted { margin-left: auto; }
.sp-card { display: grid; gap: 16px; margin-top: 12px; }
.sp-who h3 { display: flex; align-items: center; flex-wrap: wrap; gap: 4px; font-size: 18px; }
.sp-acts { margin-top: 10px; }
.sp-ledger li { display: grid !important; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center !important; padding: 6px 12px !important; }
.sp-ledger .good { color: var(--green-text, #7fd08f); } .sp-ledger .bad { color: #e07a6b; }
.sp-log li .sp-at { display: block; }
.sp-perms { display: flex; flex-wrap: wrap; gap: 4px; }
.sp-perms code { font-size: 11px; padding: 2px 6px; border-radius: 5px; background: rgba(255,255,255,.06); border: 1px solid rgba(255,255,255,.08); }
.sp-presets { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 8px; }
.sp-dialog input[type=number] { width: 100%; box-sizing: border-box; }
.em-tag.good { color: var(--green-text, #7fd08f); }
@media (max-width: 640px) {
  #staffpanel { padding: 10px 12px 16px; }
  .sp-tabs { width: 100%; overflow-x: auto; } .sp-tabs button { flex: 1; padding: 8px 6px; white-space: nowrap; }
  .sp-results li small.muted { margin-left: 0; flex-basis: 100%; }
}
`;

export function initStaffPanel(hooks: { toast: typeof toast }): void {
  toast = hooks.toast;
  injectStaffStyles();
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  page = document.createElement("div");
  page.id = "staffpanel";
  page.hidden = true;
  wire();
  hostRoot(page, () => { if (page) page.hidden = true; }, () => "mod");
  onPick("mod", () => void draw());
  onMyStaff((s) => { if (!s && page && !page.hidden) page.hidden = true; });
}
