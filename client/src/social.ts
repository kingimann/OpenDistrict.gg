// Friends and parties (server: migrations 035_friends.sql and 037_party.sql). A button opens a panel with two tabs:
// Friends (add by name, requests, the list with who is online, profile cards, direct messages, blocking, whether
// friends see your city) and Party (invites, members, chat, a shared meeting point, "meet up" routes, giving cash or a
// thing in person). Party members and the meeting point are drawn over the map on a layer of their own, placed from the
// map's centre and zoom. Every rule is the server's; this file only shows its answers.
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { latToY, lonToX, TILE } from "./geo.js";
import type { FriendProfile, FriendsList, FriendThread, PartyStatus } from "./generated/messages.js";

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
const ICON_PEOPLE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.8"/><path d="M15.5 14.2A5.5 5.5 0 0 1 21.5 19"/></svg>';

let hooks: SocialHooks;
let view: View = { tab: "friends" };
let friends: FriendsList | null = null;
let party: PartyStatus | null = null;
let timer = 0;
let busy = false;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function initSocial(h: SocialHooks): void {
  hooks = h;
  injectGameStyles();
  const btn = document.createElement("button");
  btn.id = "btn-social";
  btn.type = "button";
  btn.className = "ghost icon";
  btn.title = "Friends and party";
  btn.setAttribute("aria-label", "Friends and party");
  btn.hidden = true;
  btn.innerHTML = `${ICON_PEOPLE}<b id="social-badge" hidden></b>`;
  btn.addEventListener("click", () => void open());
  document.body.appendChild(btn);
  const box = document.createElement("div");
  box.id = "social";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Friends and party");
  document.body.appendChild(box);
  const layer = document.createElement("div");
  layer.id = "party-layer";
  document.body.appendChild(layer);
  const stats = document.getElementById("stats");
  const sync = (): void => {
    btn.hidden = !stats || stats.hidden || !Api.signedIn() || hooks.guest();
    if (!btn.hidden) void poll();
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

async function poll(): Promise<void> {
  el("btn-social").hidden = !Api.signedIn() || hooks.guest() || !!document.getElementById("stats")?.hidden;
  if (el("btn-social").hidden) return;
  try {
    [friends, party] = await Promise.all([Api.get<FriendsList>("/api/friends/list"), Api.get<PartyStatus>("/api/party/status")]);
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
  const n = (friends?.unread ?? 0) + (friends?.incoming.length ?? 0) + (party?.invites.length ?? 0);
  const b = el("social-badge");
  b.hidden = n === 0;
  b.textContent = String(n);
}

async function open(): Promise<void> {
  const box = el("social");
  if (!box.hidden) return close();
  box.hidden = false;
  view = { tab: party?.invites.length || party?.party ? "party" : "friends" };
  draw();
  await poll();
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
    return await Api.post<T>(path, { key: hooks.key(), ...body });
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
  const head = `<div class="so-head"><div class="so-tabs">
      <button type="button" data-tab="friends" class="${view.tab === "friends" ? "on" : ""}">Friends${count(friends ? friends.unread + friends.incoming.length : 0)}</button>
      <button type="button" data-tab="party" class="${view.tab === "party" ? "on" : ""}">Party${count(party?.invites.length ?? 0)}</button></div>
    <button type="button" class="ghost icon small" data-close aria-label="Close">×</button></div>`;
  let body = "";
  if (view.thread) body = threadHtml(view.thread);
  else if (view.card) body = cardHtml(view.card);
  else if (view.give) body = giveHtml(view.give);
  else body = view.tab === "friends" ? friendsHtml() : partyHtml();
  box.innerHTML = head + `<div class="so-body" id="so-body">${body}</div>`;
  wire();
  const list = box.querySelector(".so-thread");
  if (list) list.scrollTop = list.scrollHeight;
}
const count = (n: number): string => (n > 0 ? ` <b class="so-n">${n}</b>` : "");

function friendsHtml(): string {
  const f = friends;
  if (!f) return `<p class="muted">Loading…</p>`;
  const row = (x: FriendsList["friends"][number]): string => `<li data-card="${x.id}"><i class="so-dot${x.online ? " on" : ""}"></i>
      <div><b>${esc(x.name)}</b><small>level ${x.level} · ${x.online ? (x.area ? esc(x.area) : "online") : "seen " + ago(x.lastSeen)}${x.online && !x.area ? "" : ""}</small></div>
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
      <div><b>${esc(c.name)}</b><small><i class="so-dot${c.online ? " on" : ""}"></i>${c.online ? "online" : "seen " + ago(c.lastSeen)}${c.area ? " · " + esc(c.area) : ""}</small></div></div>
    <dl class="so-kv"><dt>Level</dt><dd>${c.level}</dd><dt>Properties</dt><dd>${c.properties}</dd><dt>On the street</dt><dd>${esc(c.notoriety)}</dd>
      <dt>Friends in common</dt><dd>${c.mutual}</dd></dl>
    <div class="so-acts">
      ${c.friend ? `<button type="button" class="gold" data-chat="${c.id}">Message</button>` : ""}
      ${c.friend && !inParty && lead ? `<button type="button" class="ghost" data-invite="${c.id}">Invite to party</button>` : ""}
      ${!c.friend && !c.requested && !c.blocked && !c.guest ? `<button type="button" class="gold" data-request="${esc(c.name)}">Add friend</button>` : ""}
      ${c.friend ? `<button type="button" class="ghost" data-remove="${c.id}">Remove</button>` : ""}
      ${c.blocked ? `<button type="button" class="ghost" data-unblock="${c.id}">Unblock</button>` : `<button type="button" class="ghost bad" data-block="${c.id}">Block</button>`}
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
    return invites + `<p class="muted">Play together: up to 5 friends see each other on the map, chat, meet up and hand each other cash or things in person.</p>
      <button type="button" class="gold" data-create>Start a party</button>`;
  }
  const me = hooks.me(), lead = p.leader === me;
  const leader = p.members.find((m) => m.leader);
  const others = (friends?.friends ?? []).filter((f) => !p.members.some((m) => m.id === f.id) && !p.invited.some((i) => i.id === f.id));
  return invites + `<h4>Party (${p.members.length}/${p.max})</h4><ul class="so-list">${p.members.map((m) => `<li>
      <i class="so-dot${m.online ? " on" : ""}"></i><div><b>${m.leader ? "★ " : ""}${esc(m.name)}${m.id === me ? " (you)" : ""}</b><small>level ${m.level}</small></div>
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
    <div class="so-thread party">${p.chat.map((c) => c.name ? `<p class="so-msg${c.mine ? " mine" : ""}"><b>${esc(c.name)}</b> ${esc(c.body)}</p>` : `<p class="so-sys">${esc(c.body)}</p>`).join("")}</div>
    <form class="so-send" id="so-pchat"><input id="so-ptext" maxlength="300" placeholder="Party chat" autocomplete="off"><button type="submit" class="gold small">Send</button></form>
    <button type="button" class="ghost small bad" data-leave>Leave the party</button>`;
}

let pockets: Array<{ slot: number; kind: string; qty: number }> = [];
function giveHtml(to: number): string {
  const m = party?.party?.members.find((x) => x.id === to);
  return `<button type="button" class="ghost small so-back" data-back>‹ Back</button>
    <h4>Give to ${esc(m?.name ?? "")}</h4><p class="muted">In person: stand within 15 m of each other.</p>
    <form class="so-send" id="so-cash"><input id="so-amount" type="number" min="1" max="5000" placeholder="Cash, up to $5,000" inputmode="numeric"><button type="submit" class="gold small">Give cash</button></form>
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
  on("[data-close]", () => close());
  on("[data-tab]", (b) => { view = { tab: b.dataset.tab as Tab }; draw(); });
  on("[data-back]", () => { view = { tab: view.tab }; draw(); });
  on("[data-accept]", (b) => void friendsDo("accept", { id: Number(b.dataset.accept) }));
  on("[data-decline]", (b) => void friendsDo("decline", { id: Number(b.dataset.decline) }));
  on("[data-cancel]", (b) => void friendsDo("cancel", { id: Number(b.dataset.cancel) }));
  on("[data-unblock]", (b) => void friendsDo("unblock", { id: Number(b.dataset.unblock) }));
  on("[data-block]", (b) => void friendsDo("block", { id: Number(b.dataset.block) }));
  on("[data-remove]", (b) => void friendsDo("remove", { id: Number(b.dataset.remove) }));
  on("[data-request]", (b) => void friendsDo("request", { name: b.dataset.request }));
  on("[data-card]", (b) => void card(Number(b.dataset.card)));
  on("[data-chat]", (b) => void thread(Number(b.dataset.chat)));
  on("[data-invite]", (b) => void partyDo("invite", { id: Number(b.dataset.invite) }).then(() => { view = { tab: "party" }; draw(); }));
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
    if (w) { close(); hooks.route({ lon: w.lon, lat: w.lat, label: w.label ?? "Meeting point" }); }
  });
  on("[data-meet]", (b) => {
    const m = party?.party?.members.find((x) => x.id === Number(b.dataset.meet));
    if (m && m.lon !== null && m.lat !== null) { close(); hooks.route({ lon: m.lon, lat: m.lat, label: m.name }); }
  });
  on("[data-give]", (b) => void giveTo(Number(b.dataset.give)));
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
    if (m.id === me || m.lon === null || m.lat === null) continue;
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

export function stopSocial(): void {
  window.clearInterval(timer);
}
