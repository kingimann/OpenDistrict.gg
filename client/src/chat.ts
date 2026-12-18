// The chat panel (owner, 2026-12-18: better chat, "a chat filter and moderation", the server has the final say). One
// panel for every scene that mounts it: the city map (app.ts), a zombie run or raid on the game server
// (extract/zombiesdemo.ts and extractdemo.ts) and the casino's shared tables (casino.ts).
//
// Live lines travel over the game server's /chat socket (gameserver/src/chat.ts). The page never says who it is: the
// socket carries the session token and the game server asks the database. Every line is judged there (the filter,
// mutes, limits, server/migrations/109_chat.sql) before anyone gets it, so all this file does with a line it sends is
// show it as "sending" until the server answers with the line itself or the reason it was refused.
//
// Channels are tabs, each with its unread count: the scene's own (Local on the map: players near you; Match in a run
// or raid; Table at the casino), Party, Global and DMs (your friends; a conversation each). History comes from the
// database (/api/ac/chat/history; a match's from the game server when you join it). Each line has its time and the
// writer's staff badge; a tap on a name opens a small card: message them, report the line (it goes to the staff with
// the lines before it), and for staff: mute (chat.mute, with a reason) and delete (chat.delete: gone from every page at
// once). A muted player sees "You are muted for N minutes" where they would type. Profanity comes masked unless the
// player turns on "Show swear words" (kept on the server, per player).
//
// When the game server cannot be reached, party lines and direct messages still go through the API (the same judge),
// and the live channels say they are reconnecting. The map's old Realtime "say" is gone: it never reached a server.
//
// Keys: Enter opens the chat and puts the cursor in it (where the scene allows: not at the casino, where Enter deals);
// Enter sends, Esc closes. While the cursor is in the chat, no key reaches the game: a capture listener on the window
// takes every key event aimed at the panel before any scene's listener can see it (client/src/controls.ts bindings,
// the map's, the yard's), and a key that was already held when the chat opened still gets its key-up, so nobody keeps
// walking.
import * as Api from "./api.js";

type J = Record<string, any>;   // the server's JSON
export interface ChatLine { id: string; ch: string; from: { id: number; name: string; role: string | null } | null; body: string; at: string; mine?: boolean; peer?: { id: number; name: string }; system?: boolean; pending?: boolean; note?: string }
export interface ChatHost {
  /** where the panel sits: the map, a match, the casino (each lays it out around its own buttons) */
  place: "map" | "match" | "casino";
  /** the scene's own channel ("local", "match:<id>", "table:bj:<id>") and its tab's name */
  primary?: { ch: string; label: string } | null;
  /** the game server's address (config.json "gameserver", or ?gs=); null: none (party and DMs over the API only) */
  server: string | null;
  /** Enter opens the chat (off where the scene uses Enter itself) */
  enterKey?: boolean;
  /** quick emotes over your character (the map's: maplive.ts) */
  emotes?: { list: string[]; send(e: string): void } | null;
  /** a line arrived (the map shows local ones as a bubble over the player) */
  onLine?: (l: ChatLine) => void;
  toast?: (text: string, tone?: boolean | "good" | "bad") => void;
}

const VERSION = 1;
const KEEP = 120;                      // lines kept per channel in the page
const PING_MS = 10000;
const EMOJI = ["😀", "😂", "🤣", "😅", "😉", "😎", "🤔", "😬", "😢", "😡", "🥳", "😴", "👍", "👎", "👋", "🙏", "👏", "💪", "🔥", "💯",
  "💸", "💰", "💎", "🚗", "🏃", "🔫", "🧟", "💀", "🎲", "🃏", "🍀", "❤️", "💔", "⭐", "✅", "❌", "⚠️", "🎉", "👀", "🤝"];
const DEL_REASONS = ["Offensive language", "Harassment", "Spamming", "Personal details", "Scam attempt"];   // (a reason needs roles.reason_min, 5, characters)
const LABEL: Record<string, string> = { owner: "Owner", admin: "Admin", mod: "Mod" };
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const hhmm = (iso: string): string => { const d = new Date(iso); return isNaN(+d) ? "" : d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }); };
const badge = (role: string | null | undefined): string => role && LABEL[role] ? `<em class="sb sb-${role}" title="${LABEL[role]} of OpenDistrict">${LABEL[role]}</em>` : "";

/** The /chat address from the page's config ("gameserver": "wss://..."); ?gs= overrides it, ?gs=off turns it off. */
export function chatServerUrl(cfg: { gameserver?: string }): string | null {
  const q = new URLSearchParams(location.search).get("gs");
  if (q === "off" || q === "0") return null;
  const u = q || cfg.gameserver || "";
  if (!/^wss?:\/\//.test(u)) return null;
  return u.replace(/\/+$/, "").replace(/\/(ws|chat)$/, "") + "/chat";
}

// ---- state ----------------------------------------------------------------------------------------------------------

let host: ChatHost | null = null;
let root: HTMLElement | null = null;
let ws: WebSocket | null = null;
let state: "off" | "connecting" | "live" | "down" = "off";
let retry = 0, retryTimer = 0, pingTimer = 0, tokenFor = "";
let me: { id: number; name: string; role: string | null; perms: string[]; guest: boolean; guestLine?: string } | null = null;
let mutedUntil = 0;
let showProfanity = false;
let open = false;
let tab = "global";
let dmPeer: { id: number; name: string; role?: string | null } | null = null;
let dms: J[] = [];
let menu: { line: ChatLine; mode: "card" | "report" | "mute" | "delete" } | null = null;
let settingsOpen = false, emojiOpen = false;
let seq = 0;
const lines = new Map<string, ChatLine[]>();
const unread = new Map<string, number>();
const loaded = new Set<string>();
const joined = new Set<string>();
const heldKeys = new Set<string>();   // keys pressed inside the chat (their key-up stays with it too)

export function chatMounted(): boolean { return !!root; }
let visible = true;
/** Shown or hidden by the scene (the map hides it on the sign-in screen). */
export function setChatVisible(v: boolean): void { visible = v; if (root) root.hidden = !v; if (!v && open) closeChat(); }
export function chatOpen(): boolean { return open; }

/** Mounts the panel (once a page); a scene can mount again later to change its own channel. */
export function mountChat(h: ChatHost): void {
  const first = !host;
  host = { ...host, ...h };
  if (first) {
    injectStyles();
    root = document.createElement("div");
    root.id = "odchat";
    root.hidden = !visible;
    document.body.appendChild(root);
    wire();
    Api.onTokenChange(() => { if (Api.getToken() !== tokenFor) reconnect(); });
    window.setInterval(() => { if (mutedUntil && mutedUntil < Date.now()) { mutedUntil = 0; draw(); } else if (mutedUntil) drawInput(); }, 30000);
  }
  root!.dataset.place = h.place;
  tab = h.primary?.ch ?? (tab.startsWith("dm") ? tab : "global");
  if (h.primary && /^(match|table):/.test(h.primary.ch)) joinChannel(h.primary.ch);
  draw();
  if (first || state === "off" || state === "down") reconnect();
}

/** A scene left its channel (a match ended, up from a casino table): back to Global. */
export function leaveChannel(): void {
  if (!host) return;
  const ch = host.primary?.ch;
  if (ch && joined.has(ch)) { joined.delete(ch); send({ t: "leave", ch }); }
  host.primary = null;
  if (tab === ch) tab = "global";
  draw();
}

/** The scene changed room ("map", "casino" ...): local chat follows it. */
export function setChatRoom(room: string): void { send({ t: "room", room }); }

// ---- the socket -----------------------------------------------------------------------------------------------------

function reconnect(): void {
  clearTimeout(retryTimer);
  try { ws?.close(); } catch { /* gone */ }
  ws = null; joinedAgain();
  tokenFor = Api.getToken();
  // (no game server, or signed out: no socket; party lines and direct messages still work through the API)
  if (!host?.server || !tokenFor) { state = "off"; me = null; draw(); if (tokenFor) void loadHistory(tab); return; }
  state = "connecting"; drawStatus();
  const s = new WebSocket(host.server);
  ws = s;
  s.onopen = () => s.send(JSON.stringify({ t: "hello", v: VERSION, token: tokenFor, room: host?.place === "casino" ? "casino" : host?.place === "match" ? "match" : "map" }));
  s.onmessage = (e) => { if (ws === s) receive(JSON.parse(String(e.data))); };
  s.onclose = () => {
    if (ws !== s) return;
    ws = null; state = "down"; drawStatus(); clearInterval(pingTimer);
    retryTimer = window.setTimeout(reconnect, Math.min(30000, 1000 * 2 ** Math.min(retry++, 5)));
  };
}
function joinedAgain(): void { const was = [...joined]; joined.clear(); for (const ch of was) joined.add(ch); }
function send(m: J): boolean { if (ws && ws.readyState === 1 && state === "live") { ws.send(JSON.stringify(m)); return true; } return false; }
function joinChannel(ch: string): void { joined.add(ch); send({ t: "join", ch }); }

function receive(m: J): void {
  if (m.t === "welcome") {
    state = "live"; retry = 0;
    me = m.you; showProfanity = !!m.showProfanity;
    mutedUntil = m.muted ? Date.parse(m.muted.until) : 0;
    clearInterval(pingTimer); pingTimer = window.setInterval(() => send({ t: "ping" }), PING_MS);
    for (const ch of joined) ws!.send(JSON.stringify({ t: "join", ch }));
    // history again after a reconnect (lines said while away)
    loaded.clear(); void loadHistory(tab);
    draw();
  } else if (m.t === "msg") {
    const l = m.m as ChatLine;
    if (m.n !== undefined) dropPending(String(m.n));
    add(l, true);
  } else if (m.t === "no") {
    if (m.n !== undefined) dropPending(String(m.n));
    if (m.code === "join") return;
    if (m.until && m.code === "muted") mutedUntil = Date.parse(m.until);
    note(String(m.line ?? "That message was not sent."), m.code === "pii" ? "soft" : "bad");
    if (m.code === "muted") drawInput();
  } else if (m.t === "muted") {
    mutedUntil = Date.parse(m.until); note(m.line, "bad"); drawInput();
  } else if (m.t === "joined") {
    const ch = String(m.ch);
    lines.set(ch, []); for (const l of (m.lines as ChatLine[]) ?? []) add(l, false); loaded.add(ch); draw();
  } else if (m.t === "del") {
    removeLine(String(m.id));
  } else if (m.t === "err") {
    state = "down"; note(String(m.msg ?? "chat refused"), "bad"); drawStatus();
  }
}

// ---- lines ----------------------------------------------------------------------------------------------------------

function add(l: ChatLine, live: boolean): void {
  const ch = l.ch;   // (a direct message's channel is already the other player's, from this page's side)
  const list = lines.get(ch) ?? [];
  if (list.some((x) => x.id === l.id && !x.pending)) return;
  list.push(l);
  if (list.length > KEEP) list.splice(0, list.length - KEEP);
  lines.set(ch, list);
  if (live) {
    const seen = open && tab === ch && (!ch.startsWith("dm:") || dmPeer?.id === Number(ch.slice(3)));
    if (!seen && !l.mine) unread.set(ch, (unread.get(ch) ?? 0) + 1);
    if (ch.startsWith("dm:") && l.peer) { const d = dms.find((x) => x.id === l.peer!.id); if (d) { d.last = l.body; d.at = l.at; if (!seen && !l.mine) d.unread = (d.unread ?? 0) + 1; } else dms.unshift({ id: l.peer.id, name: l.peer.name, last: l.body, at: l.at, unread: seen || l.mine ? 0 : 1 }); }
    host?.onLine?.(l);
    if (!open && !l.mine && (ch === host?.primary?.ch || ch === "party" || ch.startsWith("dm:"))) peek(l);
  }
  if (ch === tab || (tab === "dms" && ch.startsWith("dm:"))) drawLines(); else drawTabs();
  drawPill();
}
function dropPending(n: string): void {
  for (const list of lines.values()) { const i = list.findIndex((x) => x.pending && x.id === "n" + n); if (i >= 0) list.splice(i, 1); }
  drawLines();
}
function removeLine(id: string): void {
  let hit = false;
  for (const list of lines.values()) { const i = list.findIndex((x) => x.id === id); if (i >= 0) { list.splice(i, 1); hit = true; } }
  if (menu?.line.id === id) menu = null;
  if (hit) drawLines();
}
/** A note in the open channel, for this player only (a refusal, a reconnect). */
let lastNote = { text: "", at: 0 };
function note(text: string, tone: "bad" | "soft" | "good" = "soft"): void {
  // (the same note twice at once, e.g. a mute told as a refusal and as a notice, is shown once)
  if (text === lastNote.text && Date.now() - lastNote.at < 2000) return;
  lastNote = { text, at: Date.now() };
  const ch = tab;
  const list = lines.get(ch) ?? [];
  list.push({ id: `note${++seq}`, ch, from: null, body: text, at: new Date().toISOString(), system: true, note: tone });
  lines.set(ch, list);
  drawLines();
  if (!open) host?.toast?.(text, tone === "bad" ? "bad" : false);
}

async function loadHistory(ch: string): Promise<void> {
  if (!Api.signedIn() || loaded.has(ch) || /^match:/.test(ch) || ch === "dms") return;
  loaded.add(ch);
  try {
    const r = await Api.post<J>("/api/ac/chat/history", { channel: ch });
    const live = (lines.get(ch) ?? []).filter((l) => l.pending || l.system);
    lines.set(ch, [...((r.lines as ChatLine[]) ?? []), ...live]);
    if (r.peer && dmPeer && r.peer.id === dmPeer.id) dmPeer = r.peer;
    if (ch.startsWith("dm:")) { const d = dms.find((x) => x.id === Number(ch.slice(3))); if (d) d.unread = 0; }
    drawLines();
  } catch (e) { loaded.delete(ch); if (!(e instanceof Api.ApiError && e.status === 401)) { /* shown as empty */ } }
}
async function loadDms(): Promise<void> {
  try { dms = ((await Api.post<J>("/api/ac/chat/dms", {})).dms as J[]) ?? []; } catch { dms = []; }
  for (const d of dms) if (d.unread) unread.set(`dm:${d.id}`, Number(d.unread));
  drawLines(); drawTabs();
}

// ---- sending --------------------------------------------------------------------------------------------------------

async function say(text: string): Promise<void> {
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return;
  const ch = tab === "dms" ? (dmPeer ? `dm:${dmPeer.id}` : "") : tab;
  if (!ch) return;
  const n = String(++seq);
  const pending: ChatLine = { id: "n" + n, ch, from: me ? { id: me.id, name: me.name, role: me.role } : null, body: t, at: new Date().toISOString(), mine: true, pending: true };
  if (send({ t: "say", ch, text: t, n })) { add(pending, false); return; }
  // no game server: party lines and direct messages through the API (the same judge); live channels wait
  if (ch === "party" || ch.startsWith("dm:")) {
    try {
      const r = await Api.post<J>("/api/ac/chat/send", ch === "party" ? { kind: "party", text: t } : { kind: "dm", to: Number(ch.slice(3)), text: t });
      if (r.ok) add({ ...(r.line as ChatLine), ch }, false); else note(String(r.line), r.code === "pii" ? "soft" : "bad");
      if (r.code === "muted" && r.until) { mutedUntil = Date.parse(r.until); drawInput(); }
    } catch (e) { note(e instanceof Error ? e.message : String(e), "bad"); }
    return;
  }
  note(host?.server ? "Chat is reconnecting… try again in a moment." : "Live chat needs the game server.", "bad");
}

// ---- drawing --------------------------------------------------------------------------------------------------------

function tabs(): Array<{ ch: string; label: string }> {
  const t: Array<{ ch: string; label: string }> = [];
  if (host?.primary) t.push(host.primary);
  t.push({ ch: "party", label: "Party" }, { ch: "global", label: "Global" }, { ch: "dms", label: "DMs" });
  return t;
}
function unreadOf(ch: string): number { return ch === "dms" ? [...unread.entries()].filter(([k]) => k.startsWith("dm:")).reduce((a, [, v]) => a + v, 0) : unread.get(ch) ?? 0; }
function totalUnread(): number { return tabs().reduce((a, t) => a + unreadOf(t.ch), 0); }

function draw(): void {
  if (!root) return;
  root.classList.toggle("open", open);
  root.innerHTML = `
    <button type="button" class="odc-pill" aria-label="Chat" aria-expanded="${open}" title="Chat (Enter)"><span class="ui1e" aria-hidden="true">💬</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/></svg><b class="odc-n"></b></button>
    <div class="odc-peek" aria-live="polite"></div>
    <section class="odc-panel" role="dialog" aria-label="Chat" ${open ? "" : "hidden"}>
      <header class="odc-head"><nav class="odc-tabs" role="tablist"></nav>
        <span class="odc-status" title=""></span>
        <button type="button" class="odc-icon" data-c="settings" title="Chat settings" aria-label="Chat settings"><span class="ui1e">⚙</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg></button>
        <button type="button" class="odc-icon" data-c="close" title="Close (Esc)" aria-label="Close chat"><span class="ui1e">✕</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></header>
      <div class="odc-settings" hidden></div>
      <div class="odc-body"><div class="odc-lines" role="log" aria-live="polite"></div><div class="odc-menu" hidden></div></div>
      ${host?.emotes ? `<div class="odc-emotes">${host.emotes.list.map((e) => `<button type="button" data-emote="${e}" title="Show ${e} over your character">${e}</button>`).join("")}</div>` : ""}
      <form class="odc-form" autocomplete="off"><div class="odc-emoji" hidden>${EMOJI.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join("")}</div>
        <button type="button" class="odc-icon" data-c="emoji" title="Emoji" aria-label="Emoji"><span class="ui1e">😊</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.5 14.5c1.8 2 5.2 2 7 0M9 9.5v.5M15 9.5v.5"/></svg></button>
        <input class="odc-input" maxlength="300" enterkeyhint="send" aria-label="Chat message">
        <button type="submit" class="odc-send" aria-label="Send"><span class="ui1e">➤</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12 20 4l-4 16-4-7zM12 13l8-9"/></svg></button></form>
    </section>`;
  drawTabs(); drawStatus(); drawLines(); drawInput(); drawPill(); drawSettings();
}
function drawPill(): void {
  const n = root?.querySelector<HTMLElement>(".odc-n");
  if (n) { const t = totalUnread(); n.textContent = t ? (t > 99 ? "99+" : String(t)) : ""; }
}
function drawTabs(): void {
  const nav = root?.querySelector<HTMLElement>(".odc-tabs");
  if (!nav) return;
  const cur = tab.startsWith("dm:") ? "dms" : tab;
  nav.innerHTML = tabs().map((t) => { const u = unreadOf(t.ch); return `<button type="button" role="tab" data-tab="${esc(t.ch)}" class="${t.ch === cur ? "on" : ""}" aria-selected="${t.ch === cur}">${esc(t.label)}${u ? `<b>${u > 99 ? "99+" : u}</b>` : ""}</button>`; }).join("");
  drawPill();
}
function drawStatus(): void {
  const s = root?.querySelector<HTMLElement>(".odc-status");
  if (!s) return;
  s.dataset.state = state;
  s.title = state === "live" ? "Connected" : state === "connecting" ? "Connecting…" : host?.server ? "Reconnecting…" : "Party and DMs only";
}
function lineHtml(l: ChatLine): string {
  if (l.system) return `<p class="odc-line sys ${l.note ?? ""}" data-id="${esc(l.id)}">${esc(l.body)}</p>`;
  const who = l.from;
  const staff = me?.perms ?? [];
  return `<p class="odc-line${l.mine ? " mine" : ""}${l.pending ? " pending" : ""}" data-id="${esc(l.id)}"><time>${hhmm(l.at)}</time>`
    + (who ? `<button type="button" class="odc-name" data-line="${esc(l.id)}">${esc(who.name)}</button>${badge(who.role)}` : "")
    + `<span class="odc-text">${esc(l.body)}</span>${!l.mine && !l.pending && staff.includes("chat.delete") ? `<button type="button" class="odc-x" data-del="${esc(l.id)}" title="Delete for everyone" aria-label="Delete">🗑</button>` : ""}</p>`;
}
function drawLines(): void {
  const box = root?.querySelector<HTMLElement>(".odc-lines");
  if (!box) return;
  const atEnd = box.scrollHeight - box.scrollTop - box.clientHeight < 40;
  if (tab === "dms") {
    box.innerHTML = dms.length ? `<ul class="odc-dms">${dms.map((d) => `<li><button type="button" data-dm="${d.id}" data-name="${esc(d.name)}"><b>${esc(d.name)}</b>${badge(d.role)}${d.online ? '<i class="on" title="online"></i>' : ""}${d.unread ? `<em>${d.unread}</em>` : ""}<small>${esc(d.last ?? "Say hello")}</small></button></li>`).join("")}</ul>`
      : `<p class="odc-empty">Add friends to message them (Social › Friends).</p>`;
    drawMenu(); return;
  }
  const ch = tab;
  const list = lines.get(ch) ?? [];
  const head = ch.startsWith("dm:") && dmPeer ? `<p class="odc-peer"><button type="button" class="odc-back" data-c="dms">‹ DMs</button> <b>${esc(dmPeer.name)}</b>${badge(dmPeer.role)}</p>` : "";
  box.innerHTML = head + (list.length ? list.map(lineHtml).join("") : `<p class="odc-empty">${emptyText(ch)}</p>`);
  if (atEnd || list.at(-1)?.mine) box.scrollTop = box.scrollHeight;
  drawMenu();
}
function emptyText(ch: string): string {
  if (!Api.signedIn()) return "Sign in to chat.";
  if (ch === "local") return "Players near you on the map see what you say here.";
  if (ch === "party") return "Your party's chat. Not in a party? Start one from Social › Party.";
  if (ch === "global") return "Everyone online sees this.";
  if (ch.startsWith("match:")) return "Only the players in this match see this.";
  if (ch.startsWith("table:")) return "Only the players at this table see this.";
  return "Say hello.";
}
function drawInput(): void {
  const input = root?.querySelector<HTMLInputElement>(".odc-input"), btn = root?.querySelector<HTMLButtonElement>(".odc-send");
  if (!input || !btn) return;
  const left = mutedUntil - Date.now();
  let block = "";
  if (!Api.signedIn()) block = "Sign in to chat";
  else if (me?.guest) block = me.guestLine || "Create an account to chat";
  else if (left > 0) { const m = Math.max(1, Math.ceil(left / 60000)); block = `You are muted for ${m} minute${m === 1 ? "" : "s"}`; }
  else if (tab === "dms" && !dmPeer) block = "Pick a friend to message";
  input.disabled = !!block; btn.disabled = !!block;
  input.placeholder = block || (tab === "global" ? "Message everyone online" : tab === "local" ? "Say something to players nearby" : tab === "party" ? "Message your party" : tab.startsWith("match:") ? "Message your match" : tab.startsWith("table:") ? "Message the table" : `Message ${dmPeer?.name ?? ""}`);
  root?.querySelector(".odc-form")?.classList.toggle("blocked", !!block);
}
function drawSettings(): void {
  const s = root?.querySelector<HTMLElement>(".odc-settings");
  if (!s) return;
  s.hidden = !settingsOpen;
  s.innerHTML = `<label><input type="checkbox" data-c="profanity" ${showProfanity ? "checked" : ""}> Show swear words <small>(hidden as **** by default)</small></label>
    <p class="odc-small">Slurs, scams, links to other sites and personal details are never sent. Report a line by tapping the name.</p>`;
}
function drawMenu(): void {
  const m = root?.querySelector<HTMLElement>(".odc-menu");
  if (!m) return;
  if (!menu) { m.hidden = true; m.innerHTML = ""; return; }
  const l = menu.line, who = l.from!, perms = me?.perms ?? [];
  const mine = who.id === me?.id;
  m.hidden = false;
  if (menu.mode === "card") {
    m.innerHTML = `<p class="odc-mh"><b>${esc(who.name)}</b>${badge(who.role)}<button type="button" class="odc-icon" data-m="close" aria-label="Close"><span class="ui1e">✕</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></p>
      <p class="odc-quote">“${esc(l.body)}”</p>
      <div class="odc-macts">${mine ? "" : `<button type="button" data-m="dm">Message</button><button type="button" data-m="report" class="warn">Report</button>`}
        ${!mine && perms.includes("chat.mute") ? `<button type="button" data-m="mute" class="bad">Mute…</button>` : ""}
        ${!mine && perms.includes("chat.delete") && !l.pending ? `<button type="button" data-m="delete" class="bad">Delete</button>` : ""}</div>`;
  } else if (menu.mode === "report") {
    m.innerHTML = `<p class="odc-mh"><b>Report ${esc(who.name)}</b><button type="button" class="odc-icon" data-m="close" aria-label="Close"><span class="ui1e">✕</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></p>
      <p class="odc-quote">“${esc(l.body)}”</p><p class="odc-small">The staff see this line and the ones before it.</p>
      <input class="odc-note" maxlength="200" placeholder="What happened? (optional)"><div class="odc-macts"><button type="button" data-m="send-report" class="warn">Send report</button></div>`;
  } else if (menu.mode === "mute") {
    m.innerHTML = `<p class="odc-mh"><b>Mute ${esc(who.name)}</b><button type="button" class="odc-icon" data-m="close" aria-label="Close"><span class="ui1e">✕</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></p>
      <div class="odc-macts">${[[10, "10 min"], [60, "1 hour"], [1440, "1 day"]].map(([v, t]) => `<button type="button" data-min="${v}" class="${v === 60 ? "on" : ""}">${t}</button>`).join("")}</div>
      <input class="odc-note" maxlength="300" placeholder="Reason (required: they see it)"><div class="odc-macts"><button type="button" data-m="send-mute" class="bad">Mute</button></div>`;
  } else {
    m.innerHTML = `<p class="odc-mh"><b>Delete this line</b><button type="button" class="odc-icon" data-m="close" aria-label="Close"><span class="ui1e">✕</span><svg class="ui2i" viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button></p>
      <p class="odc-quote">“${esc(l.body)}”</p><p class="odc-small">Gone from every page at once; its words stay in the staff log.</p>
      <div class="odc-macts">${DEL_REASONS.map((r) => `<button type="button" data-delr="${esc(r)}" class="bad">${esc(r)}</button>`).join("")}</div>`;
  }
  m.querySelector<HTMLInputElement>(".odc-note")?.focus();
}
let peekTimer = 0;
function peek(l: ChatLine): void {
  const p = root?.querySelector<HTMLElement>(".odc-peek");
  if (!p) return;
  p.innerHTML = `<b>${esc(l.from?.name ?? "")}</b>${badge(l.from?.role)} ${esc(l.body)}`;
  p.classList.add("on");
  clearTimeout(peekTimer); peekTimer = window.setTimeout(() => p.classList.remove("on"), 5000);
}

// ---- opening, tabs, actions -----------------------------------------------------------------------------------------

export function openChat(focus = true): void {
  if (!root) return;
  open = true;
  root.classList.add("open");
  root.querySelector<HTMLElement>(".odc-panel")!.hidden = false;
  root.querySelector(".odc-pill")?.setAttribute("aria-expanded", "true");
  root.querySelector(".odc-peek")?.classList.remove("on");
  pickTab(tab);
  if (focus) root.querySelector<HTMLInputElement>(".odc-input")?.focus({ preventScroll: true });
}
export function closeChat(): void {
  if (!root) return;
  open = false; menu = null; emojiOpen = false; settingsOpen = false;
  root.classList.remove("open");
  root.querySelector<HTMLElement>(".odc-panel")!.hidden = true;
  root.querySelector(".odc-pill")?.setAttribute("aria-expanded", "false");
  (document.activeElement as HTMLElement | null)?.blur?.();
}
function pickTab(t: string): void {
  tab = t; menu = null;
  if (t === "dms") { dmPeer = null; void loadDms(); }
  else if (t.startsWith("dm:")) unread.delete(t);
  else unread.delete(t);
  void loadHistory(t);
  drawTabs(); drawLines(); drawInput();
}
function openDm(id: number, name: string, role?: string | null): void {
  dmPeer = { id, name, role: role ?? null };
  tab = `dm:${id}`; menu = null;
  unread.delete(tab);
  loaded.delete(tab); void loadHistory(tab);
  if (!open) openChat(); else { drawTabs(); drawLines(); drawInput(); root?.querySelector<HTMLInputElement>(".odc-input")?.focus(); }
}
function findLine(id: string): ChatLine | undefined { for (const list of lines.values()) { const l = list.find((x) => x.id === id); if (l) return l; } return undefined; }

async function staffAct(body: J): Promise<J | null> {
  try { return await Api.post<J>("/api/ac/staff/act", body); }
  catch (e) { note(e instanceof Error ? e.message : String(e), "bad"); return null; }
}

function wire(): void {
  const r = root!;
  r.addEventListener("click", async (e) => {
    const t = e.target as HTMLElement, b = t.closest<HTMLElement>("button");
    if (t.closest(".odc-pill")) { if (open) closeChat(); else openChat(); return; }
    if (!b) return;
    const d = b.dataset;
    if (d.tab) return pickTab(d.tab);
    if (d.c === "close") return closeChat();
    if (d.c === "dms") return pickTab("dms");
    if (d.c === "settings") { settingsOpen = !settingsOpen; return drawSettings(); }
    if (d.c === "emoji") { emojiOpen = !emojiOpen; r.querySelector<HTMLElement>(".odc-emoji")!.hidden = !emojiOpen; return; }
    if (d.emoji) {
      const input = r.querySelector<HTMLInputElement>(".odc-input")!;
      const at = input.selectionStart ?? input.value.length;
      input.value = input.value.slice(0, at) + d.emoji + input.value.slice(input.selectionEnd ?? at);
      input.focus(); input.selectionStart = input.selectionEnd = at + d.emoji.length;
      return;
    }
    if (d.emote) { host?.emotes?.send(d.emote); return; }
    if (d.dm) return openDm(Number(d.dm), d.name ?? "");
    if (d.line) { const l = findLine(d.line); if (l?.from) { menu = { line: l, mode: "card" }; drawMenu(); } return; }
    if (d.del) { const l = findLine(d.del); if (l) { menu = { line: l, mode: "delete" }; drawMenu(); } return; }
    if (d.min) { r.querySelectorAll<HTMLElement>("[data-min]").forEach((x) => x.classList.toggle("on", x === b)); return; }
    if (!menu) return;
    const l = menu.line;
    if (d.m === "close") { menu = null; return drawMenu(); }
    if (d.m === "dm") return openDm(l.from!.id, l.from!.name, l.from!.role);
    if (d.m === "report" || d.m === "mute" || d.m === "delete") { menu = { line: l, mode: d.m }; return drawMenu(); }
    if (d.m === "send-report") {
      const noteText = r.querySelector<HTMLInputElement>(".odc-note")?.value.trim() ?? "";
      try { const res = await Api.post<J>("/api/ac/chat/report", { message: l.id, ...(noteText ? { note: noteText } : {}) }); menu = null; drawMenu(); note(String(res.line ?? "Thanks. A moderator will look at it."), "good"); }
      catch (err) { note(err instanceof Error ? err.message : String(err), "bad"); }
      return;
    }
    if (d.m === "send-mute") {
      const reason = r.querySelector<HTMLInputElement>(".odc-note")?.value.trim() ?? "";
      const minutes = Number(r.querySelector<HTMLElement>("[data-min].on")?.dataset.min ?? 60);
      if (reason.length < 5) { note("Give a reason (5 characters or more).", "bad"); return; }
      const res = await staffAct({ action: "mute", target: l.from!.id, minutes, reason });
      if (res) { menu = null; drawMenu(); note(String(res.line ?? "Muted."), "good"); }
      return;
    }
    if (d.delr) {
      // through the socket when it is up (the game server takes it off every page at once), else the API
      if (!send({ t: "del", id: l.id, reason: d.delr })) { const res = await staffAct({ action: "delete_message", message: l.id, reason: d.delr }); if (res?.ok) removeLine(l.id); }
      menu = null; drawMenu();
    }
  });
  r.addEventListener("change", async (e) => {
    const t = e.target as HTMLInputElement;
    if (t.dataset.c !== "profanity") return;
    showProfanity = t.checked;
    try { await Api.post("/api/ac/chat/prefs", { showProfanity }); } catch { /* kept for this page */ }
    send({ t: "prefs", showProfanity });
    // the lines held were masked (or not) for the old setting: ask again
    loaded.clear(); for (const ch of [...lines.keys()]) if (!/^match:/.test(ch)) lines.set(ch, (lines.get(ch) ?? []).filter((l) => l.system));
    void loadHistory(tab);
  });
  r.addEventListener("submit", (e) => {
    e.preventDefault();
    const input = r.querySelector<HTMLInputElement>(".odc-input")!;
    const text = input.value;
    input.value = "";
    emojiOpen = false; r.querySelector<HTMLElement>(".odc-emoji")!.hidden = true;
    void say(text);
  });
}

// ---- keys: Enter opens, Esc closes, and nothing typed in the chat reaches the game --------------------------------

function inChat(t: EventTarget | null): boolean { return !!root && t instanceof Node && root.contains(t); }
function typingElsewhere(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return !!el && el !== document.body && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT" || el.tagName === "BUTTON" || el.isContentEditable);
}
function onKey(e: KeyboardEvent): void {
  if (!root) return;
  if (inChat(e.target)) {
    const isInput = (e.target as HTMLElement).classList?.contains("odc-input") || (e.target as HTMLElement).classList?.contains("odc-note");
    if (e.type === "keydown") {
      heldKeys.add(e.code || e.key);
      if (e.key === "Escape") { e.preventDefault(); if (menu) { menu = null; drawMenu(); root.querySelector<HTMLInputElement>(".odc-input")?.focus(); } else closeChat(); }
      else if (e.key === "Enter" && !e.isComposing && isInput && (e.target as HTMLElement).classList.contains("odc-input")) {
        e.preventDefault();
        const input = e.target as HTMLInputElement;
        if (!input.value.trim()) closeChat(); else root.querySelector<HTMLFormElement>(".odc-form")?.requestSubmit();
      } else if (e.key === "Enter" && !e.isComposing && (e.target as HTMLElement).classList.contains("odc-note")) {
        e.preventDefault();
        root.querySelector<HTMLButtonElement>("[data-m=send-report], [data-m=send-mute]")?.click();
      }
      e.stopImmediatePropagation();
      return;
    }
    if (e.type === "keyup") {
      // (a key held before the chat opened: its key-up goes on to the game, so the game does not think it is held)
      if (!heldKeys.delete(e.code || e.key)) return;
    }
    e.stopImmediatePropagation();
    return;
  }
  if (e.type !== "keydown" || e.key !== "Enter" || e.repeat || e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
  if (!host?.enterKey || open && document.activeElement && inChat(document.activeElement)) return;
  // (fixed elements have no offsetParent: hidden is asked of the element and its box)
  if (typingElsewhere(e.target) || document.querySelector("dialog[open]") || root.hidden || !root.getClientRects().length) return;
  e.preventDefault(); e.stopImmediatePropagation();
  openChat();
}
// (registered when this file loads, before any scene's own listeners: capture on the window runs first)
for (const t of ["keydown", "keyup", "keypress"] as const) window.addEventListener(t, onKey, true);

// ---- styles: the game's glass (frosted, rounded, light text, the teal accent) --------------------------------------

function injectStyles(): void {
  if (document.getElementById("odchat-styles")) return;
  const s = document.createElement("style");
  s.id = "odchat-styles";
  s.textContent = `
#odchat { --odc-glass: rgba(24, 30, 40, .62); --odc-line: rgba(255, 255, 255, .16); --odc-accent: #4fd1c5; --odc-text: #f4f7fb; --odc-muted: #b5c0cc;
  position: fixed; z-index: 74; left: 14px; bottom: calc(136px + env(safe-area-inset-bottom, 0px)); font: 14px/1.35 "Inter", "Segoe UI", system-ui, -apple-system, Roboto, sans-serif; color: var(--odc-text);
  display: flex; flex-direction: column-reverse; align-items: flex-start; gap: 8px; pointer-events: none; }
#odchat[hidden] { display: none; }
/* (above the full-screen scenes, 60, under the vitals, 75; out of the way while a menu, the inventory, a place's card,
   the pause menu or the end of a run is open) */
body:has(#gm:not([hidden])) #odchat, body:has(#inv:not([hidden])) #odchat, body:has(#panel:not([hidden])) #odchat,
body:has(.xr-pause:not([hidden])) #odchat, body:has(.xr-over:not([hidden])) #odchat { display: none; }
#odchat > * { pointer-events: auto; }
#odchat .odc-pill { position: relative; width: 46px; height: 46px; border-radius: 50%; border: 1px solid var(--odc-line); background: var(--odc-glass); color: inherit; font-size: 20px; cursor: pointer;
  -webkit-backdrop-filter: blur(18px) saturate(1.35); backdrop-filter: blur(18px) saturate(1.35); box-shadow: 0 10px 30px rgba(0,0,0,.35), inset 0 1px 0 rgba(255,255,255,.12); }
#odchat .odc-pill:hover { border-color: rgba(79, 209, 197, .6); }
#odchat.open .odc-pill { display: none; }
#odchat .odc-n { position: absolute; right: -5px; top: -5px; min-width: 19px; padding: 0 5px; border-radius: 99px; background: var(--odc-accent); color: #07211e; font: 800 11px/19px system-ui, sans-serif; box-shadow: 0 2px 6px rgba(0,0,0,.4); }
#odchat .odc-n:empty { display: none; }
#odchat .odc-peek { max-width: min(320px, calc(100vw - 90px)); padding: 7px 11px; border-radius: 14px; background: rgba(16, 20, 28, .72); border: 1px solid var(--odc-line);
  -webkit-backdrop-filter: blur(14px); backdrop-filter: blur(14px); font-size: 13px; opacity: 0; transform: translateY(6px); transition: opacity .25s, transform .25s; pointer-events: none;
  white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#odchat .odc-peek.on { opacity: 1; transform: none; }
#odchat.open .odc-peek { display: none; }
#odchat .odc-panel { width: min(380px, calc(100vw - 28px)); height: min(360px, 52vh); display: flex; flex-direction: column; border-radius: 20px; overflow: hidden;
  background: linear-gradient(155deg, rgba(255,255,255,.10), rgba(255,255,255,.03) 45%), var(--odc-glass); border: 1px solid var(--odc-line);
  -webkit-backdrop-filter: blur(18px) saturate(1.35); backdrop-filter: blur(18px) saturate(1.35); box-shadow: 0 24px 60px rgba(0,0,0,.38), inset 0 1px 0 rgba(255,255,255,.14);
  animation: odc-in .18s cubic-bezier(.2,.9,.3,1); }
#odchat .odc-panel[hidden] { display: none; }
@keyframes odc-in { from { opacity: 0; transform: translateY(8px) scale(.98); } }
#odchat .odc-head { display: flex; align-items: center; gap: 4px; padding: 7px 7px 6px 8px; border-bottom: 1px solid rgba(255,255,255,.08); }
#odchat .odc-tabs { display: flex; gap: 2px; flex: 1; min-width: 0; overflow-x: auto; scrollbar-width: none; }
#odchat .odc-tabs button { position: relative; flex: none; border: 0; background: none; color: var(--odc-muted); font: 600 12.5px/1 inherit; padding: 7px 10px; border-radius: 10px; cursor: pointer; white-space: nowrap; }
#odchat .odc-tabs button.on { background: rgba(79, 209, 197, .16); color: #7fe3da; }
#odchat .odc-tabs button b { margin-left: 5px; padding: 1px 5px; border-radius: 99px; background: var(--odc-accent); color: #07211e; font: 800 10px/14px system-ui; }
#odchat .odc-status { width: 8px; height: 8px; border-radius: 50%; background: #8592a0; flex: none; margin: 0 4px; }
#odchat .odc-status[data-state=live] { background: #4fd18b; box-shadow: 0 0 6px #4fd18b; }
#odchat .odc-status[data-state=connecting], #odchat .odc-status[data-state=down] { background: #e6bd5a; }
#odchat .odc-icon { flex: none; width: 30px; height: 30px; border-radius: 10px; border: 0; background: none; color: var(--odc-muted); font-size: 15px; cursor: pointer; }
#odchat .odc-icon:hover { background: rgba(255,255,255,.08); color: var(--odc-text); }
#odchat .odc-settings { padding: 8px 12px; border-bottom: 1px solid rgba(255,255,255,.08); font-size: 13px; background: rgba(0,0,0,.12); }
#odchat .odc-settings[hidden] { display: none; }
#odchat .odc-settings small, #odchat .odc-small { color: var(--odc-muted); font-size: 12px; }
#odchat .odc-small { margin: 4px 0 0; }
#odchat .odc-body { position: relative; flex: 1; min-height: 0; }
#odchat .odc-lines { height: 100%; overflow-y: auto; padding: 6px 10px 8px; overscroll-behavior: contain; scrollbar-width: thin; }
#odchat .odc-line { margin: 0; padding: 3px 0; word-wrap: break-word; overflow-wrap: anywhere; text-shadow: 0 1px 2px rgba(0,0,0,.35); }
#odchat .odc-line time { color: #8592a0; font-size: 11px; margin-right: 6px; font-variant-numeric: tabular-nums; }
#odchat .odc-name { border: 0; background: none; padding: 0; color: #7fe3da; font: 700 13.5px/1.35 inherit; cursor: pointer; }
#odchat .odc-line.mine .odc-name { color: #e6bd5a; }
#odchat .odc-name::after { content: ":"; color: var(--odc-muted); margin-right: 5px; }
#odchat .odc-line .sb { margin: 0 5px 0 -2px; }
#odchat .odc-line.pending { opacity: .55; }
#odchat .odc-line.sys { font-size: 12.5px; color: var(--odc-muted); font-style: italic; padding: 4px 8px; margin: 3px 0; border-radius: 10px; background: rgba(255,255,255,.05); }
#odchat .odc-line.sys.bad { color: #ffb3bc; background: rgba(255, 90, 110, .12); font-style: normal; }
#odchat .odc-line.sys.good { color: #9ef0c3; background: rgba(80, 220, 150, .1); font-style: normal; }
#odchat .odc-x { margin-left: 6px; border: 0; background: none; cursor: pointer; font-size: 12px; opacity: 0; padding: 0 2px; }
#odchat .odc-line:hover .odc-x, #odchat .odc-x:focus { opacity: .75; }
#odchat .odc-empty { color: var(--odc-muted); font-size: 13px; text-align: center; margin: 22px 10px; }
#odchat .odc-peer { margin: 0 0 6px; padding-bottom: 6px; border-bottom: 1px solid rgba(255,255,255,.07); }
#odchat .odc-back { border: 0; background: rgba(255,255,255,.07); color: inherit; border-radius: 8px; padding: 3px 8px; cursor: pointer; margin-right: 4px; }
#odchat .odc-dms { list-style: none; margin: 0; padding: 0; display: grid; gap: 4px; }
#odchat .odc-dms button { width: 100%; text-align: left; border: 1px solid rgba(255,255,255,.07); background: rgba(255,255,255,.04); color: inherit; border-radius: 12px; padding: 8px 10px; cursor: pointer; font: inherit; display: grid; grid-template-columns: auto auto 1fr auto; align-items: center; gap: 0 5px; }
#odchat .odc-dms small { grid-column: 1 / -1; color: var(--odc-muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 12px; }
#odchat .odc-dms i.on { width: 7px; height: 7px; border-radius: 50%; background: #4fd18b; }
#odchat .odc-dms em { grid-column: 4; justify-self: end; font-style: normal; padding: 0 6px; border-radius: 99px; background: var(--odc-accent); color: #07211e; font: 800 11px/17px system-ui; }
#odchat .odc-menu { position: absolute; left: 8px; right: 8px; bottom: 8px; padding: 10px 12px; border-radius: 16px; background: rgba(20, 26, 36, .94); border: 1px solid rgba(255,255,255,.18); box-shadow: 0 16px 40px rgba(0,0,0,.45); }
#odchat .odc-menu[hidden] { display: none; }
#odchat .odc-mh { display: flex; align-items: center; gap: 4px; margin: 0 0 4px; } #odchat .odc-mh .odc-icon { margin-left: auto; }
#odchat .odc-quote { margin: 0 0 6px; color: var(--odc-muted); font-size: 13px; overflow-wrap: anywhere; }
#odchat .odc-macts { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
#odchat .odc-macts button { border: 1px solid rgba(255,255,255,.16); background: rgba(255,255,255,.07); color: inherit; border-radius: 10px; padding: 6px 11px; font: 600 12.5px/1.2 inherit; cursor: pointer; }
#odchat .odc-macts button.on { border-color: var(--odc-accent); color: #7fe3da; }
#odchat .odc-macts button.warn { color: #f3d27a; } #odchat .odc-macts button.bad { color: #ff9aa6; }
#odchat .odc-note { width: 100%; box-sizing: border-box; margin-top: 6px; padding: 7px 9px; border-radius: 10px; border: 1px solid rgba(255,255,255,.16); background: rgba(0,0,0,.25); color: inherit; font: 13px inherit; }
#odchat .odc-emotes { display: flex; gap: 4px; padding: 0 8px 6px; } #odchat .odc-emotes button { flex: 1; border: 1px solid rgba(255,255,255,.1); background: rgba(255,255,255,.05); border-radius: 10px; font-size: 17px; padding: 3px 0; cursor: pointer; }
#odchat .odc-form { position: relative; display: flex; align-items: center; gap: 4px; padding: 7px 8px 8px; border-top: 1px solid rgba(255,255,255,.08); }
#odchat .odc-input { flex: 1; min-width: 0; padding: 9px 12px; border-radius: 12px; border: 1px solid rgba(255,255,255,.16); background: rgba(0,0,0,.25); color: inherit; font: 15px/1.2 inherit; outline: none; }
#odchat .odc-input:focus { border-color: rgba(79, 209, 197, .7); box-shadow: 0 0 0 3px rgba(79, 209, 197, .15); }
#odchat .odc-form.blocked .odc-input { border-color: rgba(255, 120, 135, .45); }
#odchat .odc-form.blocked .odc-input::placeholder { color: #ffb3bc; }
#odchat .odc-send { flex: none; width: 38px; height: 38px; border-radius: 12px; border: 0; background: var(--odc-accent); color: #07211e; font-size: 16px; cursor: pointer; }
#odchat .odc-send:disabled { opacity: .35; cursor: default; }
#odchat .odc-emoji { position: absolute; left: 8px; right: 8px; bottom: calc(100% + 4px); display: grid; grid-template-columns: repeat(auto-fill, minmax(34px, 1fr)); gap: 2px; padding: 8px; border-radius: 16px;
  background: rgba(20, 26, 36, .95); border: 1px solid rgba(255,255,255,.16); box-shadow: 0 16px 40px rgba(0,0,0,.45); max-height: 160px; overflow-y: auto; }
#odchat .odc-emoji[hidden] { display: none; }
#odchat .odc-emoji button { border: 0; background: none; font-size: 20px; padding: 4px 0; border-radius: 8px; cursor: pointer; } #odchat .odc-emoji button:hover { background: rgba(255,255,255,.1); }
#odchat .sb { display: inline-block; margin: 0 0 0 5px; padding: 1px 5px 0; border-radius: 4px; font: 700 9.5px/14px system-ui, sans-serif; letter-spacing: .6px; text-transform: uppercase; font-style: normal; vertical-align: 1px; white-space: nowrap; border: 1px solid; }
#odchat .sb-owner { color: #1b1408; background: linear-gradient(180deg, #f3d27a, #c99a2e); border-color: #f7e2a4; }
#odchat .sb-admin { color: #fff; background: linear-gradient(180deg, #d6453a, #9c2a22); border-color: #ef7d72; }
#odchat .sb-mod { color: #fff; background: linear-gradient(180deg, #3f86d9, #275fa6); border-color: #7fb2ef; }
/* each scene's place for it */
#odchat[data-place=match] { left: 12px; bottom: calc(150px + env(safe-area-inset-bottom, 0px)); }
#odchat[data-place=casino] { left: 14px; bottom: calc(136px + env(safe-area-inset-bottom, 0px)); }   /* (above the vitals, as on the map) */
/* phones: a small round button on the right edge (above the map's own buttons); open, a sheet under the top bar
   that leaves the lower half of the screen (your character, the hotbar, the buttons) uncovered */
@media (max-width: 640px) {
  #odchat { left: auto; right: 10px; bottom: calc(352px + env(safe-area-inset-bottom, 0px)); align-items: flex-end; }
  #odchat .odc-pill { width: 42px; height: 42px; font-size: 18px; }
  #odchat.open { left: 8px; right: 8px; top: calc(108px + env(safe-area-inset-top, 0px)); bottom: auto; }
  #odchat .odc-panel { width: 100%; height: min(38vh, 320px); border-radius: 18px; }
  #odchat .odc-input { font-size: 16px; }   /* (16 px: iOS does not zoom the page into the field) */
  #odchat .odc-tabs button { padding: 7px 8px; }
  #odchat[data-place=match] { bottom: calc(200px + env(safe-area-inset-bottom, 0px)); }
  #odchat[data-place=match].open, #odchat[data-place=casino].open { top: calc(56px + env(safe-area-inset-top, 0px)); }
  #odchat[data-place=casino] { bottom: calc(96px + env(safe-area-inset-bottom, 0px)); }
}
`;
  document.head.appendChild(s);
}
