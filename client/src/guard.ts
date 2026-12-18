// Anti-cheat in the page (server migration 071, docs/ANTICHEAT.md). The server decides everything; the page only:
//   * reports a few weak signals of automation (a webdriver, automation markers, clicks made by a script with no hand
//     behind them). They are evidence the server weighs lightly and never bans on;
//   * lets a player report a cheater from their profile card;
//   * shows a suspended account its suspension on the sign-in screen and lets it appeal;
//   * gives admins (players.is_admin) the review page: players by risk with their evidence, reports, bans, appeals.
//   * tells the server which browser this is, as two hashes (server migration 116: a random id this page keeps, and
//     what the browser is). The server keys them again before keeping them; staff see only which accounts share one.
//   * the review page (116) also has the review queue the system fills, and for each player their risk over the week,
//     the evidence, the accounts linked to them (a device, a network, money), their money over the week, and the
//     staff actions with a reason: warn, mute, freeze earnings, ban (each the staff system's own, POST /api/ac/staff/act).
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { hostRoot, onPick, setActive } from "./gamemenu.js";
import { askText } from "./ui.js";

type J = Record<string, any>;   // the server's JSON for these screens
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const when = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
};
let toast: (text: string, tone?: boolean | "good" | "bad") => void = () => {};

// ---- signals ----------------------------------------------------------------------------------------------------

let signalled = 0;          // the player the signals were last sent for
let lastHand = 0;           // when a real (trusted) input last happened
let scripted = 0;           // clicks a script made with no real input just before
let scriptedSent = false;

function signal(s: "webdriver" | "automation" | "untrusted_input"): void {
  void Api.post("/api/ac/signal", { signal: s }).catch(() => {});
}

// SHA-256 in hex (a secure page only: elsewhere there is no crypto.subtle, and nothing is sent).
async function sha256hex(t: string): Promise<string> {
  const b = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
}
// The browser, as two hashes: a random id kept in this browser, and what the browser is (never the values).
async function sendDevice(): Promise<void> {
  try {
    let id = localStorage.getItem("ow.device");
    if (!id) {
      id = crypto.randomUUID ? crypto.randomUUID() : [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
      localStorage.setItem("ow.device", id);
    }
    const fp = [navigator.userAgent, navigator.language, Intl.DateTimeFormat().resolvedOptions().timeZone, `${screen.width}x${screen.height}`,
      screen.colorDepth, navigator.hardwareConcurrency ?? 0].join("|");
    await Api.post("/api/ac/device", { d: await sha256hex(id), f: await sha256hex(fp) });
  } catch { /* no crypto here, or an older server: nothing is sent */ }
}

// once per page per player, after sign-in
export function guardSignedIn(playerId: number): void {
  if (!playerId || signalled === playerId) return;
  signalled = playerId;
  void sendDevice();
  const w = window as unknown as Record<string, unknown>;
  if (navigator.webdriver) signal("webdriver");
  if (w.callPhantom || w._phantom || w.__nightmare || w.domAutomation || w.domAutomationController
      || document.documentElement.hasAttribute("webdriver")) signal("automation");
}

// The page's own code clicks a button now and then (a tab bar, a shortcut), always right after a real tap or key. A
// click from a script with no real input in the half second before is what an auto-clicker does.
function watchInput(): void {
  const hand = (e: Event): void => { if (e.isTrusted) lastHand = performance.now(); };
  for (const t of ["pointerdown", "keydown", "touchstart"]) document.addEventListener(t, hand, true);
  document.addEventListener("click", (e) => {
    if (e.isTrusted) { lastHand = performance.now(); return; }
    if (performance.now() - lastHand < 500 || !(e.target as HTMLElement | null)?.closest?.("button")) return;
    scripted++;
    if (scripted >= 10 && !scriptedSent && signalled) {
      scriptedSent = true;
      signal("untrusted_input");
    }
  }, true);
}

// ---- reporting a player -----------------------------------------------------------------------------------------

const REASONS: Array<[string, string]> = [
  ["speed", "Moving impossibly fast"], ["bot", "A bot or auto-clicker"], ["money", "Money from nowhere"],
  ["exploit", "Using a bug"], ["abuse", "Abuse or harassment"], ["other", "Something else"],
];

export function reportPlayer(id: number, name: string): void {
  let d = document.getElementById("acreport") as HTMLDialogElement | null;
  if (!d) {
    d = document.createElement("dialog");
    d.id = "acreport";
    d.className = "ac-dialog";
    document.body.appendChild(d);
  }
  d.innerHTML = `<form method="dialog" class="ac-form">
      <h2>Report ${esc(name)}</h2>
      <p class="muted">A moderator looks at every report. Reports from several players count as evidence; one report on its own never punishes anyone.</p>
      <div class="ac-reasons">${REASONS.map(([k, l], i) => `<label><input type="radio" name="reason" value="${k}"${i === 0 ? " checked" : ""}> ${l}</label>`).join("")}</div>
      <label><span>What happened? (optional)</span><textarea id="ac-note" maxlength="500" rows="3"></textarea></label>
      <p class="ac-msg" id="ac-report-msg" hidden></p>
      <div class="ac-acts"><button type="button" class="ghost" value="cancel" id="ac-report-cancel">Cancel</button>
        <button type="submit" class="gold" id="ac-report-send">Send report</button></div>
    </form>`;
  const dlg = d;
  dlg.querySelector("#ac-report-cancel")!.addEventListener("click", () => dlg.close());
  dlg.querySelector("form")!.addEventListener("submit", async (e) => {
    e.preventDefault();
    const reason = (dlg.querySelector<HTMLInputElement>("input[name=reason]:checked"))?.value ?? "other";
    const note = dlg.querySelector<HTMLTextAreaElement>("#ac-note")!.value;
    const msg = dlg.querySelector<HTMLElement>("#ac-report-msg")!;
    try {
      const r = await Api.post<{ line: string }>("/api/ac/report", { id, reason, note });
      dlg.close();
      toast(r.line, "good");
    } catch (err) {
      msg.hidden = false;
      msg.textContent = err instanceof Error ? err.message : String(err);
    }
  });
  dlg.showModal();
}

// ---- a suspended account, on the sign-in screen ------------------------------------------------------------------

export interface Who { username?: string; password?: string; access?: string }

// Fills `box` (the sign-in error box) with the suspension, what became of earlier appeals, and a form to appeal.
export async function showSuspended(box: HTMLElement, who: Who, said: string): Promise<void> {
  const ask = (text = ""): Promise<J> => Api.appeal<J>({ username: who.username, password: who.password, ...(text ? { text } : {}) }, who.access ?? "");
  box.hidden = false;
  box.innerHTML = `<b>This account is suspended.</b> <span>${esc(said.replace(/^this account is suspended:?\s*/, ""))}</span>`;
  let st: J;
  try {
    st = await ask();
  } catch {
    return;   // the message above is all there is
  }
  if (!st.ok) return;
  const draw = (s: J): void => {
    const ban: J | undefined = (s.bans as J[]).find((b) => !b.lifted && (b.permanent || Date.parse(b.until) > Date.now()));
    if (!ban) {
      box.innerHTML = `<b>Your suspension is over.</b> Sign in again.`;
      return;
    }
    const open = (ban.appeals as J[]).find((a) => a.status === "open");
    const past = (ban.appeals as J[]).filter((a) => a.status !== "open")
      .map((a) => `<li>${when(a.at)}: ${a.status === "accepted" ? "accepted" : "turned down"}${a.note ? ` (“${esc(a.note)}”)` : ""}</li>`).join("");
    box.innerHTML = `<b>This account is suspended</b> ${ban.permanent ? "for good" : `until ${esc(when(ban.until))}`}.
      <span class="ac-why">Why: ${esc(ban.reason)}</span>
      ${past ? `<ul class="ac-past">${past}</ul>` : ""}
      ${open ? `<span class="ac-wait">Your appeal (${esc(when(open.at))}) is waiting for a moderator.</span>`
        : ban.appealsLeft > 0 ? `<span>Think this is a mistake? Tell a moderator what happened (${ban.appealsLeft} appeal${ban.appealsLeft === 1 ? "" : "s"} left).</span>
          <textarea id="ac-appeal-text" maxlength="2000" rows="3" placeholder="What happened?"></textarea>
          <button type="button" class="gold small" id="ac-appeal-send">Send appeal</button>`
        : `<span>No appeals left for this suspension.</span>`}`;
    box.querySelector("#ac-appeal-send")?.addEventListener("click", async () => {
      const text = box.querySelector<HTMLTextAreaElement>("#ac-appeal-text")!.value.trim();
      try {
        const r = await ask(text);
        if (!r.ok) { toast(String(r.error), true); return; }
        draw(r);
        toast("Appeal sent. A moderator will look at it.", "good");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), true);
      }
    });
  };
  draw(st);
}

// ---- the admin's page -------------------------------------------------------------------------------------------

let page: HTMLElement | null = null;

export function setAdmin(on: boolean): void {
  document.body.classList.toggle("is-admin", on);
  if (!on && page) page.hidden = true;
}

async function admin<T = J>(path: string, body: J = {}): Promise<T> {
  return Api.post<T>(path, body);
}

async function drawAdmin(detail?: number): Promise<void> {
  if (!page) return;
  setActive("guard");
  page.hidden = false;
  try {
    if (detail) {
      page.innerHTML = playerHtml(await admin("/api/ac/admin/player", { id: detail }));
    } else {
      page.innerHTML = overviewHtml(await admin("/api/ac/admin"));
    }
  } catch (err) {
    page.innerHTML = `<p class="muted">${esc(err instanceof Error ? err.message : err)}</p>`;
  }
}

const tag = (a: string): string => `<small class="em-tag ${/Ban|Kick|Shadow/.test(a) ? "bad" : a === "None" || a === "Log" ? "" : "warn"}">${esc(a)}</small>`;

function overviewHtml(d: J): string {
  const players = (d.players as J[]).map((p) => `<li><button type="button" class="link" data-ac-player="${p.id}">${esc(p.name)}</button>
      <span>risk ${p.risk}</span> ${tag(p.action)}${p.banned ? ' <small class="em-tag bad">suspended</small>' : ""}
      <small class="muted">${p.last ? `${esc(p.last.kind)} ${esc(when(p.last.at))}: ${esc(p.last.detail)}` : ""}</small></li>`).join("");
  const reports = (d.reports as J[]).map((r) => `<li><div><b>${esc(r.subject)}</b> <small class="em-tag">${esc(r.reason)}</small>
      <small class="muted">by ${esc(r.by)}, ${esc(when(r.at))}</small>${r.note ? `<p>${esc(r.note)}</p>` : ""}</div>
      <div class="ac-row-acts"><button type="button" class="ghost small" data-ac-player="${r.subjectId}">Look</button>
        <button type="button" class="ghost small" data-ac-dismiss="${r.id}">Dismiss</button>
        <button type="button" class="ghost small bad" data-ac-ban="${r.subjectId}" data-report="${r.id}" data-name="${esc(r.subject)}">Ban…</button></div></li>`).join("");
  const bans = (d.bans as J[]).map((b) => `<li><div><b>${esc(b.player)}</b> ${b.permanent ? '<small class="em-tag bad">for good</small>' : `<small class="muted">until ${esc(when(b.until))}</small>`}
      <small class="em-tag">${esc(b.source)}</small>${b.lifted ? ' <small class="em-tag">lifted</small>' : ""}${!b.reviewed && b.source === "auto" ? ' <small class="em-tag warn">to review</small>' : ""}
      <p class="muted">${esc(b.reason)}</p></div>
      <div class="ac-row-acts">${!b.reviewed && b.source === "auto" ? `<button type="button" class="ghost small" data-ac-review="${b.id}">Reviewed</button>` : ""}
        ${b.lifted ? "" : `<button type="button" class="ghost small" data-ac-lift="${b.id}">Lift</button>`}</div></li>`).join("");
  const appeals = (d.appeals as J[]).map((a) => `<li><div><b>${esc(a.player)}</b> <small class="muted">${esc(when(a.at))} · banned for: ${esc(a.reason)}</small>
      <p>${esc(a.text)}</p></div>
      <div class="ac-row-acts"><button type="button" class="ghost small" data-ac-accept="${a.id}">Accept (lift)</button>
        <button type="button" class="ghost small bad" data-ac-reject="${a.id}">Turn down</button></div></li>`).join("");
  const queue = ((d.queue ?? []) as J[]).map((q) => `<li><div><b>${esc(q.player)}</b> <span>risk ${q.risk}</span>${q.frozenUntil ? ` <small class="em-tag warn">earnings frozen until ${esc(when(q.frozenUntil))}</small>` : ""}
      <small class="muted">${esc(when(q.at))} · ${esc(q.reason)}</small></div>
      <div class="ac-row-acts"><button type="button" class="ghost small" data-ac-player="${q.playerId}">Look</button>
        <button type="button" class="ghost small" data-ac-done="${q.id}">Done</button></div></li>`).join("");
  const frozen = ((d.frozen ?? []) as J[]).map((f) => `<li><div><b>${esc(f.player)}</b> <small class="muted">until ${esc(when(f.until))}</small>${f.auto ? ' <small class="em-tag">automatic</small>' : ""}
      <p class="muted">${esc(f.reason)}</p></div><div class="ac-row-acts"><button type="button" class="ghost small" data-ac-player="${f.playerId}">Look</button></div></li>`).join("");
  const sec = (title: string, body: string, empty: string): string => `<section class="ac-sec"><h3>${title}</h3>${body ? `<ul class="ac-list">${body}</ul>` : `<p class="muted">${empty}</p>`}</section>`;
  return `<div class="ac-admin">${sec("Review queue", queue, "Nothing waiting for review.")}${sec("Appeals", appeals, "No appeals waiting.")}${sec("Reports", reports, "No open reports.")}
    ${sec("Players by risk", players, "Nobody looks suspicious.")}${sec("Earnings frozen", frozen, "Nobody's earnings are frozen.")}${sec("Bans", bans, "No bans this week.")}</div>`;
}

// Bars over the last 7 days (an SVG): one per hour with a value; `tone` the colour.
function bars(points: Array<{ h: string; v: number }>, tone: string, label: (v: number) => string): string {
  const W = 560, H = 80, t1 = Date.now(), t0 = t1 - 7 * 86400e3;
  const max = Math.max(1, ...points.map((p) => p.v));
  const x = (h: string): number => Math.max(0, Math.min(W, ((Date.parse(h) - t0) / (t1 - t0)) * W));
  const days = Array.from({ length: 8 }, (_, i) => t0 + i * 86400e3).map((t) => `<line x1="${((t - t0) / (t1 - t0)) * W}" y1="0" x2="${((t - t0) / (t1 - t0)) * W}" y2="${H}" class="ac-grid"/>`).join("");
  return `<svg class="ac-chart" viewBox="0 0 ${W} ${H + 14}" preserveAspectRatio="none" role="img">${days}${points.map((p) => {
    const h = Math.max(1.5, (p.v / max) * H);
    return `<rect x="${x(p.h).toFixed(1)}" y="${(H - h).toFixed(1)}" width="3" height="${h.toFixed(1)}" fill="${tone}"><title>${esc(when(p.h))}: ${esc(label(p.v))}</title></rect>`;
  }).join("")}<text x="0" y="${H + 12}" class="ac-axis">7 days ago</text><text x="${W}" y="${H + 12}" text-anchor="end" class="ac-axis">now</text>
    <text x="4" y="11" class="ac-axis">${esc(label(max))}</text></svg>`;
}
// Cash and bank as sampled (a line each).
function wealthLine(w: J[]): string {
  if (w.length < 2) return "";
  const W = 560, H = 60, t1 = Date.now(), t0 = t1 - 7 * 86400e3, max = Math.max(1, ...w.map((p) => Number(p.cash) + Number(p.bank)));
  const pts = (f: (p: J) => number): string => w.map((p) => `${(((Date.parse(p.at) - t0) / (t1 - t0)) * W).toFixed(1)},${(H - (f(p) / max) * H).toFixed(1)}`).join(" ");
  return `<svg class="ac-chart" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"><polyline points="${pts((p) => Number(p.cash) + Number(p.bank))}" class="ac-line-all"/>
    <polyline points="${pts((p) => Number(p.cash))}" class="ac-line-cash"/></svg><p class="muted ac-legend"><span class="ac-k all"></span> cash and bank <span class="ac-k cash"></span> cash · highest $${Math.round(max).toLocaleString()}</p>`;
}

const ACTIONS: Array<[string, string, string]> = [
  ["warn", "Warn", ""], ["mute", "Mute…", ""], ["unmute", "Unmute", ""], ["freeze", "Freeze earnings…", "warn"], ["unfreeze", "Unfreeze", ""],
  ["ban_temp", "Ban…", "bad"], ["ban", "Ban for good", "bad"], ["unban", "Unban", ""],
];

function playerHtml(p: J): string {
  const ev = (p.evidence as J[]).map((e) => `<li><small class="em-tag">${esc(e.kind)}</small> <small class="muted">${esc(when(e.at))}</small>
      <span>${esc(e.detail)}</span> <small class="muted">${e.value} / ${e.threshold}</small></li>`).join("");
  const reps = (p.reports as J[]).map((r) => `<li><small class="em-tag">${esc(r.reason)}</small> <small class="muted">${esc(when(r.at))} · ${esc(r.status)}</small> ${esc(r.note)}</li>`).join("");
  const bans = (p.bans as J[]).map((b) => `<li>${esc(when(b.at))}: ${esc(b.reason)} ${b.lifted ? "(lifted)" : b.permanent ? "(for good)" : `(until ${esc(when(b.until))})`}</li>`).join("");
  const sanctions = ((p.sanctions ?? []) as J[]).map((x) => `<li><small class="em-tag ${x.kind === "ban" ? "bad" : x.kind === "freeze" || x.kind === "mute" ? "warn" : ""}">${esc(x.kind)}</small>
      <small class="muted">${esc(when(x.at))} · ${x.auto ? "the system" : esc(x.by ?? "")}${x.until ? ` · until ${esc(when(x.until))}` : ""}${x.liftedAt ? " · lifted" : x.active ? " · in force" : ""}</small> ${esc(x.reason)}</li>`).join("");
  const linked = ((p.linked ?? []) as J[]).map((l) => `<li><div><button type="button" class="link" data-ac-player="${l.id}">${esc(l.name)}</button>
      ${(l.via as string[]).map((v) => `<small class="em-tag ${v === "device" ? "warn" : ""}">${esc(v)}</small>`).join(" ")}${l.guest ? ' <small class="em-tag">guest</small>' : ""}${l.banned ? ' <small class="em-tag bad">suspended</small>' : ""}</div>
      <small class="muted">${Number(l.gave) ? `gave them $${Number(l.gave).toLocaleString()} · ` : ""}${Number(l.got) ? `got $${Number(l.got).toLocaleString()} from them · ` : ""}risk ${l.risk} · joined ${esc(when(l.created))}</small></li>`).join("");
  const tl = ((p.timeline ?? []) as J[]).map((t) => ({ h: String(t.h), v: Number(t.add) }));
  const eco: J | null = p.economy ?? null;
  const earned = eco ? (eco.hours as J[]).filter((h) => Number(h.in) > 0).map((h) => ({ h: String(h.h), v: Number(h.in) })) : [];
  const kinds = eco ? (eco.kinds as J[]).map((k) => `<li><span>${esc(k.kind)}</span> <b>$${Number(k.total).toLocaleString()}</b></li>`).join("") : "";
  const can = new Set<string>((p.can ?? []) as string[]);
  const shown = ACTIONS.filter(([k]) => can.has(k) && (k !== "unmute" || p.mutedUntil) && (k !== "unfreeze" || p.frozenUntil) && (k !== "freeze" || !p.frozenUntil)
    && (k !== "unban" || (p.bans as J[]).some((b) => !b.lifted && (b.permanent || Date.parse(b.until) > Date.now()))));
  const acts = shown.map(([k, label, tone]) => `<button type="button" class="ghost small ${tone}" data-ac-act="${k}" data-id="${p.id}" data-name="${esc(p.name)}">${label}</button>`).join("");
  return `<button type="button" class="ghost small" data-ac-back>‹ Back</button>
    <div class="ac-admin"><section class="ac-sec"><h3>${esc(p.name)} ${tag(p.action)}</h3>
      <p>Risk ${p.risk}${p.guest ? " · guest" : ""} · joined ${esc(when(p.created))}${p.devices ? ` · ${p.devices} browser${p.devices === 1 ? "" : "s"}` : ""}
        ${p.frozenUntil ? ` · <small class="em-tag warn">earnings frozen until ${esc(when(p.frozenUntil))}</small>` : ""}${p.mutedUntil ? ` · <small class="em-tag warn">muted until ${esc(when(p.mutedUntil))}</small>` : ""}</p>
      ${p.review ? `<p class="ac-review">On the review queue: ${esc(p.review.reason)} <button type="button" class="ghost small" data-ac-done="${p.review.id}">Done</button></p>` : ""}
      ${acts ? `<div class="ac-row-acts" id="ac-acts">${acts}</div>` : '<p class="muted">Your role has no actions for this player.</p>'}</section>
    <section class="ac-sec"><h3>Risk this week</h3>${tl.length ? bars(tl, "#e07a6b", (v) => `+${v} risk`) : '<p class="muted">No evidence this week.</p>'}</section>
    <section class="ac-sec"><h3>Evidence</h3>${ev ? `<ul class="ac-list ac-ev">${ev}</ul>` : '<p class="muted">None.</p>'}</section>
    <section class="ac-sec"><h3>Linked accounts</h3>${linked ? `<ul class="ac-list">${linked}</ul>` : '<p class="muted">No other account shares a device or a network with them, or moved money with them.</p>'}</section>
    ${eco ? `<section class="ac-sec"><h3>Money this week</h3>${earned.length ? bars(earned, "#d4a843", (v) => `$${Math.round(v).toLocaleString()} in`) : '<p class="muted">Nothing earned this week.</p>'}
      ${wealthLine(eco.wealth as J[])}<p>Cash $${Number(eco.cash).toLocaleString()} · bank $${Number(eco.bank).toLocaleString()}</p>${kinds ? `<ul class="ac-kinds">${kinds}</ul>` : ""}</section>` : ""}
    <section class="ac-sec"><h3>Sanctions</h3>${sanctions ? `<ul class="ac-list">${sanctions}</ul>` : '<p class="muted">None.</p>'}</section>
    <section class="ac-sec"><h3>Reports about them</h3>${reps ? `<ul class="ac-list">${reps}</ul>` : '<p class="muted">None.</p>'}</section>
    <section class="ac-sec"><h3>Bans</h3>${bans ? `<ul class="ac-list">${bans}</ul>` : '<p class="muted">None.</p>'}</section></div>`;
}

// One of the staff actions, with its reason (and how long), through the staff system (104's rules and log).
async function staffAct(kind: string, id: number, name: string): Promise<boolean> {
  const words: Record<string, string> = { warn: "Warn", mute: "Mute", unmute: "Unmute", freeze: "Freeze the earnings of", unfreeze: "Unfreeze",
    ban_temp: "Ban", ban: "Ban for good", unban: "Unban" };
  const reason = await askText(`${words[kind] ?? kind} ${name}`, "Why? (5 characters or more; kept in the staff log, and shown to them for a warning, mute or ban)", "Next", "", 300);
  if (!reason) return false;
  const body: J = { action: kind === "ban_temp" ? "ban" : kind, target: id, reason };
  if (kind === "mute" || kind === "freeze" || kind === "ban_temp") {
    await new Promise((r) => setTimeout(r, 30));   // (the first dialog's close event lands first, not on the second)
    const m = await askText("How long?", "Minutes (1440 is a day)", kind === "freeze" ? "Freeze" : kind === "mute" ? "Mute" : "Ban", kind === "mute" ? "60" : "1440", 7);
    if (!m) return false;
    body.minutes = Number(m);
  }
  if (kind === "ban") body.permanent = true;
  try {
    const r = await admin<J>("/api/ac/staff/act", body);
    toast(String(r.line ?? "Done."), "good");
    return true;
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), true);
    return false;
  }
}

// A ban from the review page: how long and why (the server writes it to the audit).
async function banDialog(id: number, name: string, report?: number): Promise<void> {
  const why = await askText(`Ban ${name}`, "Why? They see this when they try to sign in.", "Next", "", 300);
  if (!why) return;
  await new Promise((r) => setTimeout(r, 30));   // (the first dialog's close event lands first, not on the second)
  const how = await askText("How long?", "Hours (0.1 to 8760), or \"forever\" for good.", "Ban", "24", 10);
  if (!how) return;
  const body: J = { id, reason: why, ...(report ? { report } : {}) };
  if (/^forever|perm/i.test(how.trim())) body.permanent = true;
  else body.hours = Number(how);
  try {
    await admin("/api/ac/admin/ban", body);
    toast(`${name} is banned.`, "good");
  } catch (err) {
    toast(err instanceof Error ? err.message : String(err), true);
  }
}

function wireAdmin(): void {
  if (!page) return;
  page.addEventListener("click", async (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>("button");
    if (!t) return;
    const d = t.dataset;
    const run = async (path: string, body: J, done: string): Promise<void> => {
      try {
        await admin(path, body);
        toast(done, "good");
      } catch (err) {
        toast(err instanceof Error ? err.message : String(err), true);
      }
    };
    if (d.acPlayer) return void drawAdmin(Number(d.acPlayer));
    if ("acBack" in d) return void drawAdmin();
    if (d.acAct) { if (await staffAct(d.acAct, Number(d.id), d.name ?? "them")) void drawAdmin(Number(d.id)); return; }
    if (d.acDone) {
      const back = page?.querySelector("[data-ac-back]") ? Number(page.querySelector<HTMLElement>("[data-ac-act]")?.dataset.id ?? 0) : 0;
      await run("/api/ac/admin/queue", { id: Number(d.acDone), note: (await askText("Review done", "What did you find? (optional, kept in the staff log)", "Done", "", 300)) ?? "" }, "Taken off the review queue.");
      return void drawAdmin(back || undefined);
    }
    if (d.acBan) await banDialog(Number(d.acBan), d.name ?? "them", d.report ? Number(d.report) : undefined);
    else if (d.acDismiss) await run("/api/ac/admin/report", { id: Number(d.acDismiss), status: "dismissed" }, "Report dismissed.");
    else if (d.acReview) await run("/api/ac/admin/review", { id: Number(d.acReview) }, "Marked as reviewed.");
    else if (d.acLift) await run("/api/ac/admin/lift", { id: Number(d.acLift), reason: (await askText("Lift the ban", "Why? (kept in the audit)", "Lift", "", 300)) ?? "" }, "Ban lifted.");
    else if (d.acAccept) await run("/api/ac/admin/appeal", { id: Number(d.acAccept), accept: true, note: (await askText("Accept the appeal", "A note for them (optional)", "Accept and lift", "", 300)) ?? "" }, "Appeal accepted: ban lifted.");
    else if (d.acReject) await run("/api/ac/admin/appeal", { id: Number(d.acReject), accept: false, note: (await askText("Turn the appeal down", "A note for them (optional)", "Turn down", "", 300)) ?? "" }, "Appeal turned down.");
    else return;
    void drawAdmin();
  });
}

const CSS = `
body:not(.is-admin) [data-tab=guard], body:not(.is-admin) [data-sec=guard],
body:not(.is-admin):not(.is-staff) [data-group=Admin] { display: none !important; }   /* (mods see the group: the staff panel, 104) */
.ac-dialog { max-width: 440px; }
.ac-form { display: grid; gap: 12px; }
.ac-form h2 { margin: 0; }
.ac-reasons { display: grid; gap: 4px; }
.ac-reasons label { display: flex !important; flex-direction: row !important; justify-content: flex-start !important; gap: 10px;
  align-items: center; padding: 8px 10px; border-radius: 8px; cursor: pointer; margin: 0; }
.ac-reasons label:hover { background: rgba(255,255,255,.04); }
.ac-reasons input { width: auto !important; margin: 0; flex: none; accent-color: #d4a843; }
.ac-form textarea, #auth-error textarea { width: 100%; box-sizing: border-box; font: inherit; color: inherit; background: #0d0f12;
  border: 1px solid rgba(255,255,255,.14); border-radius: 10px; padding: 10px 12px; resize: vertical; }
.ac-form textarea:focus, #auth-error textarea:focus { outline: none; border-color: #d4a843; }
.ac-form label > span { display: block; margin-bottom: 6px; }
.ac-acts { display: flex; justify-content: flex-end; gap: 8px; }
.ac-msg { color: #e07a6b; margin: 0; }
#auth-error .ac-why, #auth-error .ac-wait { display: block; margin-top: 6px; }
#auth-error textarea { margin: 8px 0 6px; }
.ac-past { margin: 6px 0; padding-left: 18px; }
#guard { padding: 4px 2px; }
.ac-admin { display: grid; gap: 18px; }
.ac-sec h3 { margin: 0 0 8px; font-size: 15px; }
.ac-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.ac-list li { display: flex; gap: 10px; justify-content: space-between; align-items: flex-start; flex-wrap: wrap;
  padding: 10px 12px; border: 1px solid rgba(255,255,255,.08); border-radius: 10px; background: rgba(255,255,255,.02); }
.ac-list li p { margin: 4px 0 0; }
.ac-row-acts { display: flex; gap: 6px; flex-wrap: wrap; }
.ac-list.ac-ev li { justify-content: flex-start; align-items: center; padding: 8px 12px; }
.ac-list.ac-ev li > :last-child { margin-left: auto; }
.ac-chart { width: 100%; height: 96px; display: block; background: rgba(255,255,255,.02); border: 1px solid rgba(255,255,255,.08); border-radius: 10px; }
.ac-chart .ac-grid { stroke: rgba(255,255,255,.07); stroke-width: 1; }
.ac-chart .ac-axis { fill: #8f8a7e; font-size: 10px; }
.ac-chart .ac-line-all { fill: none; stroke: #d4a843; stroke-width: 2; }
.ac-chart .ac-line-cash { fill: none; stroke: #6fb0e0; stroke-width: 1.5; }
.ac-legend { font-size: 12px; margin: 4px 0; }
.ac-k { display: inline-block; width: 10px; height: 3px; vertical-align: middle; margin: 0 2px 0 8px; }
.ac-k.all { background: #d4a843; } .ac-k.cash { background: #6fb0e0; }
.ac-kinds { list-style: none; padding: 0; margin: 6px 0 0; display: flex; flex-wrap: wrap; gap: 6px; }
.ac-kinds li { padding: 4px 8px; border-radius: 8px; background: rgba(255,255,255,.05); font-size: 12px; }
.ac-review { padding: 8px 10px; border-radius: 10px; background: rgba(224,122,107,.1); border: 1px solid rgba(224,122,107,.3); }
#guard .bad { color: #e07a6b; } #guard .warn { color: #e0b46b; }
`;

export function initGuard(hooks: { toast: typeof toast }): void {
  toast = hooks.toast;
  injectGameStyles();
  const st = document.createElement("style");
  st.textContent = CSS;
  document.head.appendChild(st);
  watchInput();
  page = document.createElement("div");
  page.id = "guard";
  page.hidden = true;
  wireAdmin();
  hostRoot(page, () => { if (page) page.hidden = true; }, () => "guard");
  onPick("guard", () => void drawAdmin());
}
