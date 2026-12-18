// Friends and parties (server: migrations 035_friends.sql, 037_party.sql and 060_party_bonus.sql). Two sections of the
// game menu (client/src/gamemenu.ts), "Social": Friends (add by name, requests, the list with who is online, profile cards, direct messages, blocking, whether
// friends see your city) and Party (invites, members, chat, a shared meeting point, "meet up" routes, giving cash or a
// thing in person). Party members and the meeting point are drawn over the map on a layer of their own, placed from the
// map's centre and zoom. Every rule is the server's; this file only shows its answers.
import { badgeFor, badgeForName, injectStaffStyles } from "./staff.js";   // staff badges from the server's list (104)
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { closeMenu, hostRoot, onPick, setActive, setBadge } from "./gamemenu.js";
import { reportPlayer } from "./guard.js";
import { liveHas } from "./maplive.js";
import { latToY, lonToX, TILE } from "./geo.js";
import type { FriendProfile, FriendsList, FriendThread, PartyStatus } from "./generated/messages.js";

const pct = (n: number): string => `${Math.round(n * 100)}%`;
// metres between two points (for the party's "how far")
function metres(a: { lon: number; lat: number }, b: { lon: number; lat: number }): number {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742000 * Math.asin(Math.sqrt(h));
}
const far = (m: number): string => (m < 1000 ? `${Math.round(m / 5) * 5} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);

export interface SocialHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  route(dest: { lon: number; lat: number; label: string }): void;
  view(): { lon: number; lat: number; zoom: number };     // the map's centre and zoom
  refresh(): void;                                        // cash changed
  me(): number;                                           // the signed-in player's id (0: none)
  guest(): boolean;                                       // a guest (friends and parties are for accounts only)
}

type Tab = "friends" | "party";
interface View {
  tab: Tab;
  card?: FriendProfile;
  thread?: FriendThread;
  give?: number;          // giving to this party member
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number): string => "$" + Math.round(n).toLocaleString("en-US");
const ago = (iso: string): string => {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 90) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86400)} d ago`;
};

let hooks: SocialHooks;
let view: View = { tab: "friends" };
let friends: FriendsList | null = null;
let party: PartyStatus | null = null;
// crew jobs (061): what the party can do together, the job running and the last result
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;
let crew: J | null = null;
let timer = 0;
let busy = false;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function initSocial(h: SocialHooks): void {
  hooks = h;
  injectGameStyles();
  injectStaffStyles();
  const box = document.createElement("div");
  box.id = "social";
  box.hidden = true;
  hostRoot(box, close, () => view.tab);
  onPick("friends", () => void open("friends"));
  onPick("party", () => void open("party"));
  // the party at a glance, over the map
  const hud = document.createElement("div");
  hud.id = "party-hud";
  hud.hidden = true;
  hud.addEventListener("click", (e) => {
    const m = (e.target as HTMLElement).closest<HTMLElement>("[data-hud-meet]");
    const mem = m ? party?.party?.members.find((x) => x.id === Number(m.dataset.hudMeet)) : undefined;
    if (mem && mem.lon !== null && mem.lat !== null) hooks.route({ lon: mem.lon, lat: mem.lat, label: mem.name });
    else void open("party");
  });
  document.body.appendChild(hud);
  const layer = document.createElement("div");
  layer.id = "party-layer";
  document.body.appendChild(layer);
  const stats = document.getElementById("stats");
  const sync = (): void => {
    if (canUse()) void poll();
    else drawHud();
  };
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  sync();
  // positions and chat every 5 s while in a party or with the panel open, otherwise every 30 s
  let last = 0;
  timer = window.setInterval(() => {
    const busyNow = !!party?.party || !el("social").hidden;
    if (!busyNow && Date.now() - last < 30000) return;
    last = Date.now();
    void poll();
  }, 5000);
  requestAnimationFrame(drawLayer);
}

// friends and parties are for signed-in accounts, in the game (not on the sign-in screen)
function canUse(): boolean {
  const stats = document.getElementById("stats");
  return !!hooks && !!stats && !stats.hidden && Api.signedIn() && !hooks.guest();
}

async function poll(): Promise<void> {
  if (!canUse()) {
    party = null;
    drawHud();
    return;
  }
  try {
    [friends, party] = await Promise.all([Api.get<FriendsList>("/api/friends/list"), Api.get<PartyStatus>("/api/party/status")]);
    crew = party?.party && !el("social").hidden && view.tab === "party" ? await Api.get<J>("/api/empire/crew").catch(() => crew) : null;
  } catch {
    return;   // a guest (refused), offline, or an older server
  }
  if (view.thread) {
    try {
      view.thread = await Api.post<FriendThread>("/api/friends/messages", { id: view.thread.friend.id });
    } catch {
      // gone: stay as it was
    }
  }
  badge();
  if (!el("social").hidden && !typing()) draw();
}

function typing(): boolean {
  const a = document.activeElement;
  return !!a && a.tagName === "INPUT" && !!el("social").contains(a) && (a as HTMLInputElement).value !== "";
}

function badge(): void {
  setBadge("friends", (friends?.unread ?? 0) + (friends?.incoming.length ?? 0) > 0);
  setBadge("party", (party?.invites.length ?? 0) > 0);
  drawHud();
}

async function open(tab: Tab): Promise<void> {
  const box = el("social");
  view = { tab };
  if (box.hidden) box.hidden = false;
  else setActive(tab);
  draw();
  if (canUse()) await poll();
  draw();
}
function close(): void {
  el("social").hidden = true;
  view = { tab: view.tab };
}

async function call<T>(path: string, body: Record<string, unknown> = {}): Promise<T | null> {
  if (busy) return null;
  busy = true;
  try {
    const r = await Api.post<T>(path, { key: hooks.key(), ...body });
    // a message the chat filter refused (server migration 109): the thread or the party comes back, with why
    const blocked = (r as { blocked?: string } | null)?.blocked;
    if (blocked) hooks.toast(blocked, true);
    return r;
  } catch (err) {
    hooks.toast(err instanceof Error ? err.message : String(err), true);
    return null;
  } finally {
    busy = false;
  }
}
async function friendsDo(action: string, body: Record<string, unknown>): Promise<void> {
  const r = await call<FriendsList>(`/api/friends/${action}`, body);
  if (!r) return;
  friends = r;
  if (r.line) hooks.toast(r.line, "good");
  if (view.card && action !== "privacy") delete view.card;
  badge();
  draw();
}
async function partyDo(action: string, body: Record<string, unknown> = {}): Promise<void> {
  const r = await call<PartyStatus>(`/api/party/${action}`, body);
  if (!r) return;
  party = r;
  if (r.line) hooks.toast(r.line, "good");
  if (action === "give") hooks.refresh();
  delete view.give;
  badge();
  draw();
}

// ---- drawing the panel

function draw(): void {
  const box = el("social");
  let body: string;
  if (!canUse()) {
    body = `<div class="so-empty"><b>Friends and parties are for accounts</b><p class="muted">Create an account (or sign in) to add friends, message them and play together in a party.</p></div>`;
  } else if (view.tab === "friends") {
    const detail = view.thread ? threadHtml(view.thread) : view.card ? cardHtml(view.card)
      : `<div class="so-empty"><b>Pick a friend</b><p class="muted">Their card shows up here: message them, invite them to your party, or see how they are doing.</p></div>`;
    body = `<div class="so-cols"><section class="so-col">${friendsHtml()}</section><section class="so-col so-detail">${detail}</section></div>`;
  } else {
    body = view.give ? `<div class="so-cols"><section class="so-col">${giveHtml(view.give)}</section><section class="so-col so-detail">${partyChatHtml()}</section></div>`
      : partyHtml();
  }
  box.innerHTML = `<div class="so-body" id="so-body">${body}</div>`;
  wire();
  for (const list of box.querySelectorAll(".so-thread")) list.scrollTop = list.scrollHeight;
}
const count = (n: number): string => (n > 0 ? ` <b class="so-n">${n}</b>` : "");

function friendsHtml(): string {
  const f = friends;
  if (!f) return `<p class="muted">Loading…</p>`;
  const row = (x: FriendsList["friends"][number]): string => `<li data-card="${x.id}"><i class="so-dot${x.online ? " on" : ""}"></i>
      <div><b>${esc(x.name)}${badgeFor(x.id)}</b><small>level ${x.level} · ${x.online ? (x.area ? esc(x.area) : "online") : "seen " + ago(x.lastSeen)}${x.online && !x.area ? "" : ""}</small></div>
      ${x.unread ? `<b class="so-n">${x.unread}</b>` : ""}</li>`;
  return `<form class="so-add" id="so-add"><input id="so-name" placeholder="Add a friend by name" maxlength="20" autocomplete="off"><button type="submit" class="gold small">Add</button></form>
    ${f.incoming.length ? `<h4>Asking to be friends</h4><ul class="so-list">${f.incoming.map((r) => `<li><div><b>${esc(r.name)}</b><small>level ${r.level}</small></div>
      <span><button type="button" class="gold small" data-accept="${r.id}">Accept</button> <button type="button" class="ghost small" data-decline="${r.id}">No</button></span></li>`).join("")}</ul>` : ""}
    <h4>Friends (${f.friends.length})</h4>
    ${f.friends.length ? `<ul class="so-list">${f.friends.map(row).join("")}</ul>` : `<p class="muted">No friends yet. Add someone by their name.</p>`}
    ${f.outgoing.length ? `<h4>Waiting for an answer</h4><ul class="so-list">${f.outgoing.map((r) => `<li><div><b>${esc(r.name)}</b><small>asked ${ago(r.at)}</small></div>
      <button type="button" class="ghost small" data-cancel="${r.id}">Cancel</button></li>`).join("")}</ul>` : ""}
    ${f.blocked.length ? `<h4>Blocked</h4><ul class="so-list">${f.blocked.map((r) => `<li><div><b>${esc(r.name)}</b></div>
      <button type="button" class="ghost small" data-unblock="${r.id}">Unblock</button></li>`).join("")}</ul>` : ""}
    <label class="so-check"><input type="checkbox" id="so-share" ${f.shareLocation ? "checked" : ""}> Friends can see which city I'm in</label>`;
}

function cardHtml(c: FriendProfile): string {
  const inParty = !!party?.party?.members.some((m) => m.id === c.id);
  const lead = party?.party?.leader === hooks.me() || !party?.party;
  return `<button type="button" class="ghost small so-back" data-back>‹ Back</button>
    <div class="so-card"><div class="so-avatar">${esc(c.name.slice(0, 2).toUpperCase())}</div>
      <div><b>${esc(c.name)}${badgeFor(c.id)}</b><small><i class="so-dot${c.online ? " on" : ""}"></i>${c.online ? "online" : "seen " + ago(c.lastSeen)}${c.area ? " · " + esc(c.area) : ""}</small></div></div>
    <dl class="so-kv"><dt>Level</dt><dd>${c.level}</dd><dt>Properties</dt><dd>${c.properties}</dd><dt>On the street</dt><dd>${esc(c.notoriety)}</dd>
      <dt>Friends in common</dt><dd>${c.mutual}</dd></dl>
    <div class="so-acts">
      ${c.friend ? `<button type="button" class="gold" data-chat="${c.id}">Message</button>` : ""}
      ${c.friend && !inParty && lead ? `<button type="button" class="ghost" data-invite="${c.id}">Invite to party</button>` : ""}
      ${!c.friend && !c.requested && !c.blocked && !c.guest ? `<button type="button" class="gold" data-request="${esc(c.name)}">Add friend</button>` : ""}
      ${c.friend ? `<button type="button" class="ghost" data-remove="${c.id}">Remove</button>` : ""}
      ${c.blocked ? `<button type="button" class="ghost" data-unblock="${c.id}">Unblock</button>` : `<button type="button" class="ghost bad" data-block="${c.id}">Block</button>`}
      ${hooks.guest() ? "" : `<button type="button" class="ghost bad" data-report="${c.id}" data-name="${esc(c.name)}">Report</button>`}
    </div>`;
}

function threadHtml(t: FriendThread): string {
  return `<button type="button" class="ghost small so-back" data-back>‹ ${esc(t.friend.name)}</button>
    <div class="so-thread">${t.messages.map((m) => `<p class="so-msg${m.mine ? " mine" : ""}">${esc(m.body)}<small>${ago(m.at)}</small></p>`).join("") || '<p class="muted">Say hello.</p>'}</div>
    ${t.canSend ? `<form class="so-send" id="so-send"><input id="so-text" maxlength="300" placeholder="Message" autocomplete="off"><button type="submit" class="gold small">Send</button></form>`
      : `<p class="muted">You can only message friends.</p>`}`;
}

function partyHtml(): string {
  const st = party;
  if (!st) return `<p class="muted">Loading…</p>`;
  const invites = st.invites.length ? `<h4>Invites</h4><ul class="so-list">${st.invites.map((i) => `<li><div><b>${esc(i.from)}'s party</b><small>${i.members} in it</small></div>
      <span><button type="button" class="gold small" data-join="${i.party}">Join</button> <button type="button" class="ghost small" data-nojoin="${i.party}">No</button></span></li>`).join("")}</ul>` : "";
  const p = st.party;
  if (!p) {
    return `<div class="so-cols"><section class="so-col">${invites}
      <div class="so-hero"><b>Play together</b>
        <ul class="so-perks"><li>Up to ${5} friends see each other on the map</li><li>Party chat and a shared meeting point</li>
          <li>Hand each other cash or things in person</li><li>Work side by side: jobs pay more and go better with party members close by</li></ul>
        <button type="button" class="gold" data-create>Start a party</button></div></section>
      <section class="so-col so-detail"><div class="so-empty"><b>No party yet</b><p class="muted">Start one and invite your friends, or accept an invite.</p></div></section></div>`;
  }
  const me = hooks.me(), lead = p.leader === me;
  const leader = p.members.find((m) => m.leader);
  const others = (friends?.friends ?? []).filter((f) => !p.members.some((m) => m.id === f.id) && !p.invited.some((i) => i.id === f.id));
  const b = st.bonus;
  const bonus = b ? `<div class="so-bonus${b.nearby ? " on" : ""}"><b>Together bonus${b.nearby ? `: +${pct(b.reward)} pay` : ""}</b>
      <span>${b.nearby ? `${b.nearby} party member${b.nearby > 1 ? "s" : ""} within ${b.metres} m: jobs pay +${pct(b.reward)} and succeed +${pct(b.success)} more often.`
        : `Stand within ${b.metres} m of a party member: jobs pay +${pct(b.perMember)} for each one (up to ${b.max}).`}</span></div>` : "";
  const mine = p.members.find((m) => m.id === me);
  const dist = (m: (typeof p.members)[number]): string =>
    mine && mine.lon !== null && mine.lat !== null && m.lon !== null && m.lat !== null ? " · " + far(metres(mine as { lon: number; lat: number }, m as { lon: number; lat: number })) : "";
  return `<div class="so-cols"><section class="so-col">` + invites + bonus + crewHtml() + `<h4>Party (${p.members.length}/${p.max})</h4><ul class="so-list">${p.members.map((m) => `<li>
      <i class="so-dot${m.online ? " on" : ""}"></i><div><b>${m.leader ? "★ " : ""}${esc(m.name)}${badgeFor(m.id)}${m.id === me ? " (you)" : ""}</b><small>level ${m.level}${m.id !== me ? dist(m) : ""}</small></div>
      ${m.id !== me ? `<span class="so-row-acts">${m.lon !== null ? `<button type="button" class="ghost small" data-meet="${m.id}">Meet</button>` : ""}
        <button type="button" class="ghost small" data-give="${m.id}">Give</button>
        ${lead ? `<button type="button" class="ghost small" data-lead="${m.id}">Lead</button><button type="button" class="ghost small bad" data-kick="${m.id}">Kick</button>` : ""}</span>` : ""}</li>`).join("")}
      ${p.invited.map((i) => `<li class="muted"><div><b>${esc(i.name)}</b><small>invited</small></div></li>`).join("")}</ul>
    ${lead && others.length ? `<div class="so-invite"><select id="so-invitee">${others.map((f) => `<option value="${f.id}">${esc(f.name)}</option>`).join("")}</select>
      <button type="button" class="ghost small" data-invite-sel>Invite</button></div>` : ""}
    <div class="so-way">${p.waypoint ? `<span>Meeting point${p.waypoint.label ? ": " + esc(p.waypoint.label) : ""}${p.waypoint.by ? ` (${esc(p.waypoint.by)})` : ""}</span>
      <button type="button" class="ghost small" data-goway>Go there</button><button type="button" class="ghost small" data-clearway>Clear</button>`
      : `<span class="muted">No meeting point</span>`}<button type="button" class="ghost small" data-setway>Set it at the map's centre</button></div>
    ${leader && leader.id !== me ? `<button type="button" class="gold small" data-meet="${leader.id}">Meet up with ${esc(leader.name)}</button>` : ""}
    <button type="button" class="ghost small bad so-leave" data-leave>Leave the party</button></section>
    <section class="so-col so-detail">${partyChatHtml()}</section></div>`;
}

const left = (iso: string): string => {
  const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000));
  return s >= 60 ? `${Math.ceil(s / 60)} min` : `${s} s`;
};
function crewHtml(): string {
  const c = crew;
  if (!c) return `<h4>Crew jobs</h4><p class="muted">Loading…</p>`;
  const r = c.run, last = c.last;
  const running = r ? `<div class="so-crew-run"><b>${esc(r.name)}</b><small>at ${esc(r.place ?? "")} with ${r.members.map(esc).join(", ")}</small>
      <div class="so-bar"><i style="width:${Math.min(100, ((Date.now() - Date.parse(r.startedAt)) / Math.max(1, Date.parse(r.endsAt) - Date.parse(r.startedAt))) * 100).toFixed(1)}%"></i></div>
      <small>back in ${left(r.endsAt)}</small></div>` : "";
  const done = !r && last?.result ? `<div class="so-crew-done ${last.result.ok ? "ok" : "bad"}"><b>${esc(last.name)}: ${last.result.ok ? "it went well" : "it went wrong"}</b>
      <small>${(last.result.members as J[]).map((m) => `${esc(m.name)} ${m.jailed ? "arrested" : money(m.pay)}`).join(" · ")}${last.result.war ? " · counted in the war" : ""}</small></div>` : "";
  const row = (j: J): string => {
    let act: string;
    if (r) act = "";
    else if (!j.levelOk) act = `<small class="muted">level ${j.level}</small>`;
    else if (j.here) act = c.leader ? (j.present >= j.min ? `<button type="button" class="gold small" data-crew="${esc(j.code)}">Start</button>`
        : `<small class="muted">${j.present}/${j.min} here</small>`) : `<small class="muted">the leader starts it</small>`;
    else if (j.nearest) act = `<button type="button" class="ghost small" data-crew-go="${esc(j.code)}">Go there</button>`;
    else act = `<small class="muted">no ${esc(String(j.kindLabels?.[0] ?? "place").toLowerCase())} near</small>`;
    return `<li><div><b>${esc(j.name)}${j.crime ? ' <em class="so-crime">crime</em>' : ""}</b>
      <small>${j.min}–${j.max} people · ${j.minutes} min · ${money(j.pay)} each · ${(j.kindLabels as string[]).map(esc).join(" / ")}${j.here ? " · you're here" : ""}</small></div>${act}</li>`;
  };
  return `<h4>Crew jobs</h4>${running}${done}
    <ul class="so-list so-crew">${(c.jobs as J[]).map(row).join("")}</ul>`;
}

function partyChatHtml(): string {
  const p = party?.party;
  if (!p) return "";
  return `<h4>Party chat</h4><div class="so-thread party">${p.chat.map((c) => c.name ? `<p class="so-msg${c.mine ? " mine" : ""}"><b>${esc(c.name)}${badgeForName(c.name)}</b> ${esc(c.body)}</p>` : `<p class="so-sys">${esc(c.body)}</p>`).join("") || '<p class="muted">Say hello to your party.</p>'}</div>
    <form class="so-send" id="so-pchat"><input id="so-ptext" maxlength="300" placeholder="Party chat" autocomplete="off"><button type="submit" class="gold small">Send</button></form>`;
}

// the party over the map: who is in it, how far, and the bonus for being together
function drawHud(): void {
  const hud = document.getElementById("party-hud");
  if (!hud) return;
  const p = party?.party;
  if (!p || !canUse()) {
    hud.hidden = true;
    return;
  }
  const me = hooks.me(), mine = p.members.find((m) => m.id === me), b = party?.bonus;
  const rows = p.members.filter((m) => m.id !== me).map((m) => {
    const d = mine && mine.lon !== null && mine.lat !== null && m.lon !== null && m.lat !== null ? far(metres(mine as { lon: number; lat: number }, m as { lon: number; lat: number })) : "";
    return `<li data-hud-meet="${m.id}" title="Route to ${esc(m.name)}"><i class="so-dot${m.online ? " on" : ""}"></i><b>${m.leader ? "★ " : ""}${esc(m.name)}${badgeFor(m.id)}</b><small>${d}</small></li>`;
  }).join("");
  hud.innerHTML = `<header><span>Party ${p.members.length}/${p.max}</span>${b && b.nearby ? `<em>+${pct(b.reward)} together</em>` : ""}</header>
    <ul>${rows || '<li class="muted">Invite friends to your party</li>'}</ul>`;
  hud.hidden = false;
}

let pockets: Array<{ slot: number; kind: string; qty: number }> = [];
function giveHtml(to: number): string {
  const giftable = party?.giftable ?? 0;
  const m = party?.party?.members.find((x) => x.id === to);
  return `<button type="button" class="ghost small so-back" data-back>‹ Back</button>
    <h4>Give to ${esc(m?.name ?? "")}</h4><p class="muted">In person: stand within 15 m of each other.</p>
    ${giftable > 0
      ? `<form class="so-send" id="so-cash"><input id="so-amount" type="number" min="1" max="${Math.min(5000, giftable)}" placeholder="Cash, up to $${Math.min(5000, giftable).toLocaleString()}" inputmode="numeric"><button type="submit" class="gold small">Give cash</button></form>
        <p class="muted small" id="so-giftable">You can give money you've earned: $${giftable.toLocaleString()} so far. The money you started with stays yours.</p>`
      : `<p class="muted small" id="so-giftable">You can only give money you've earned (jobs, finds, business). The money you started with stays yours.</p>`}
    <h4>Or something from your pockets</h4>
    <ul class="so-list">${pockets.filter((p) => p.slot >= 0).map((p) => `<li><div><b>${esc(p.kind.replace(/_/g, " "))}</b><small>${p.qty > 1 ? "×" + p.qty : ""}</small></div>
      <button type="button" class="ghost small" data-giveslot="${p.slot}">Give</button></li>`).join("") || '<p class="muted">Your pockets are empty.</p>'}</ul>`;
}

// ---- input

function wire(): void {
  const box = el("social");
  const on = (sel: string, f: (b: HTMLElement) => void): void => {
    for (const b of box.querySelectorAll<HTMLElement>(sel)) b.addEventListener("click", () => f(b));
  };
  on("[data-back]", () => { view = { tab: view.tab }; draw(); });
  on("[data-accept]", (b) => void friendsDo("accept", { id: Number(b.dataset.accept) }));
  on("[data-decline]", (b) => void friendsDo("decline", { id: Number(b.dataset.decline) }));
  on("[data-cancel]", (b) => void friendsDo("cancel", { id: Number(b.dataset.cancel) }));
  on("[data-unblock]", (b) => void friendsDo("unblock", { id: Number(b.dataset.unblock) }));
  on("[data-block]", (b) => void friendsDo("block", { id: Number(b.dataset.block) }));
  on("[data-remove]", (b) => void friendsDo("remove", { id: Number(b.dataset.remove) }));
  on("[data-request]", (b) => void friendsDo("request", { name: b.dataset.request }));
  on("[data-card]", (b) => void card(Number(b.dataset.card)));
  on("[data-report]", (b) => reportPlayer(Number(b.dataset.report), b.dataset.name ?? ""));   // anti-cheat (071)
  on("[data-chat]", (b) => void thread(Number(b.dataset.chat)));
  on("[data-invite]", (b) => void partyDo("invite", { id: Number(b.dataset.invite) }).then(() => void open("party")));
  on("[data-invite-sel]", () => void partyDo("invite", { id: Number(el<HTMLSelectElement>("so-invitee").value) }));
  on("[data-create]", () => void partyDo("create"));
  on("[data-join]", (b) => void partyDo("accept", { party: Number(b.dataset.join) }));
  on("[data-nojoin]", (b) => void partyDo("decline", { party: Number(b.dataset.nojoin) }));
  on("[data-leave]", () => void partyDo("leave"));
  on("[data-kick]", (b) => void partyDo("kick", { id: Number(b.dataset.kick) }));
  on("[data-lead]", (b) => void partyDo("lead", { id: Number(b.dataset.lead) }));
  on("[data-setway]", () => { const v = hooks.view(); void partyDo("waypoint", { lon: v.lon, lat: v.lat, label: "Meeting point" }); });
  on("[data-clearway]", () => void partyDo("waypoint", {}));
  on("[data-goway]", () => {
    const w = party?.party?.waypoint;
    if (w) { closeMenu(); hooks.route({ lon: w.lon, lat: w.lat, label: w.label ?? "Meeting point" }); }
  });
  on("[data-meet]", (b) => {
    const m = party?.party?.members.find((x) => x.id === Number(b.dataset.meet));
    if (m && m.lon !== null && m.lat !== null) { closeMenu(); hooks.route({ lon: m.lon, lat: m.lat, label: m.name }); }
  });
  on("[data-give]", (b) => void giveTo(Number(b.dataset.give)));
  on("[data-crew]", (b) => void crewStart(b.dataset.crew!));
  on("[data-crew-go]", (b) => {
    const j = (crew?.jobs as J[] | undefined)?.find((x) => x.code === b.dataset.crewGo);
    if (j?.nearest) { closeMenu(); hooks.route({ lon: j.nearest.lon, lat: j.nearest.lat, label: j.nearest.name }); }
  });
  on("[data-giveslot]", (b) => void partyDo("give", { to: view.give, slot: Number(b.dataset.giveslot) }));
  const share = el<HTMLInputElement>("so-share");
  share?.addEventListener("change", () => void friendsDo("privacy", { shareLocation: share.checked }));
  el<HTMLFormElement>("so-add")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const name = el<HTMLInputElement>("so-name").value.trim();
    if (name) void friendsDo("request", { name });
  });
  el<HTMLFormElement>("so-send")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = el<HTMLInputElement>("so-text").value;
    if (!text.trim() || !view.thread) return;
    const r = await call<FriendThread>("/api/friends/send", { id: view.thread.friend.id, text });
    if (r) { view.thread = r; draw(); el<HTMLInputElement>("so-text")?.focus(); }
  });
  el<HTMLFormElement>("so-pchat")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = el<HTMLInputElement>("so-ptext").value;
    if (text.trim()) void partyDo("chat", { text });
  });
  el<HTMLFormElement>("so-cash")?.addEventListener("submit", (e) => {
    e.preventDefault();
    const n = Math.floor(Number(el<HTMLInputElement>("so-amount").value));
    if (n > 0) void partyDo("give", { to: view.give, cash: n });
  });
}

async function crewStart(job: string): Promise<void> {
  const r = await call<J>("/api/empire/crew/start", { job });
  if (!r) return;
  crew = r;
  if (r.line) hooks.toast(r.line, "good");
  await poll();
  draw();
}

async function card(id: number): Promise<void> {
  const r = await call<FriendProfile>("/api/friends/profile", { id });
  if (r) { view = { tab: "friends", card: r }; draw(); }
}
async function thread(id: number): Promise<void> {
  const r = await call<FriendThread>("/api/friends/messages", { id });
  if (r) { view = { tab: "friends", thread: r }; draw(); void poll(); }
}
async function giveTo(id: number): Promise<void> {
  try {
    const inv = await Api.get<{ me: { items: Array<{ slot: number; kind: string; qty: number }> } }>("/api/inv/me");
    pockets = inv.me.items;
  } catch {
    pockets = [];
  }
  view = { tab: "party", give: id };
  draw();
}

// ---- the party on the map: a marker with a name for each other member, and the meeting point

let lastKey = "";
function drawLayer(): void {
  requestAnimationFrame(drawLayer);
  const layer = el("party-layer");
  const p = party?.party;
  if (!p || !hooks) {
    if (layer.childElementCount) layer.innerHTML = "";
    lastKey = "";
    return;
  }
  const v = hooks.view();
  const canvas = document.getElementById("map");
  const w = canvas?.clientWidth ?? window.innerWidth, h = canvas?.clientHeight ?? window.innerHeight;
  const scale = TILE * 2 ** v.zoom, cx = lonToX(v.lon), cy = latToY(v.lat);
  const at = (lon: number, lat: number): [number, number] => [(lonToX(lon) - cx) * scale + w / 2, (latToY(lat) - cy) * scale + h / 2];
  const me = hooks.me();
  const marks: string[] = [];
  if (p.waypoint) {
    const [x, y] = at(p.waypoint.lon, p.waypoint.lat);
    marks.push(`<div class="pl-way" style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)"><i></i><span>${esc(p.waypoint.label ?? "Meeting point")}</span></div>`);
  }
  for (const m of p.members) {
    if (m.id === me || m.lon === null || m.lat === null || liveHas(m.id)) continue;   // (shown live by maplive.ts instead)
    const [x, y] = at(m.lon, m.lat);
    if (x < -60 || y < -60 || x > w + 60 || y > h + 60) continue;
    marks.push(`<div class="pl-mark${m.leader ? " lead" : ""}${m.online ? "" : " off"}" style="transform:translate(${x.toFixed(1)}px,${y.toFixed(1)}px)"><i></i><span>${esc(m.name)}</span></div>`);
  }
  const key = marks.join("");
  if (key !== lastKey) {
    layer.innerHTML = key;
    lastKey = key;
  }
}

// from a player's name on the map (maplive.ts): a friend request, a party invite (the server checks who may)
export function addFriend(name: string): void { void friendsDo("request", { name }); }
export function inviteToParty(id: number): void { void partyDo("invite", { id }); }
// the other members of my party (maplive.ts marks them in the party's colour)
export function partyIds(): Set<number> { return new Set((party?.party?.members ?? []).map((m) => m.id)); }

export function stopSocial(): void {
  window.clearInterval(timer);
}
