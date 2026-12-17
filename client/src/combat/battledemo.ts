// The development battle page (client/battle.html): a 1v1 against an NPC, right away. Signed in, it brings in the
// player's real character, read only: their trained stats (GET /api/train/status), what they wear and carry
// (GET /api/inv/me), their health and effects (the same answer's vitals), their look (GET /api/empire/look) and name
// (GET /api/me). Nothing is ever written: the battle changes no inventory, health, money or progress. The test panel
// swaps equipment and stats, picks the opponent and the street, and restarts.
import * as Api from "../api.js";
import type { InvView, Player, TrainingStatus } from "../generated/messages.js";
import { openBattle, type BattleView, type Obstacle, type Outcome } from "./view.js";
import { setupInventory } from "../inventory.js";
import { rememberBody } from "../loadstage.js";
import { STAT_KEYS, STAT_LABEL, derive, type CombatData, type FighterSpec, type StatKey } from "./sim.js";

interface Opponent { name: string; look: { body: number }; style?: string; stats: Record<StatKey, number>; equipped: string[]; carried: Array<{ code: string; qty: number }> }
type Data = CombatData & { opponents: Record<string, Opponent>; allies?: Record<string, Opponent> };
interface Kit { name: string; look: { body: number }; stats: Record<StatKey, number>; equipped: string[]; condition?: Record<string, number>; carried: Array<{ code: string; qty: number }>; effects: string[]; healthShare: number; real: boolean }

const SLOTS: Array<[string, string]> = [["weapon", "Weapon"], ["head", "Head"], ["body", "Body"], ["legs", "Legs"], ["feet", "Feet"], ["back", "Back"], ["hands", "Hands"]];
// Arenas (owner, 2026-12-16: "bigger and smaller arenas"): a side of 6 to 12 tiles, each with its own cover. The
// fighters start in the two far corners (team 0 bottom left, team 1 top right), so cover must keep clear of those.
const o = (x: number, y: number, kind: Obstacle["kind"]): Obstacle => ({ x, y, kind });
const LAYOUTS: Array<{ name: string; size: number; obstacles: Obstacle[] }> = [
  { name: "Tight alley", size: 6, obstacles: [o(2, 2, "crates"), o(3, 3, "bin"), o(1, 3, "barrel")] },
  { name: "Back alley", size: 8, obstacles: [o(3, 2, "crates"), o(4, 5, "bin"), o(2, 4, "barrel"), o(5, 3, "crate"), o(6, 6, "cone")] },
  { name: "Loading yard", size: 8, obstacles: [o(2, 2, "crate"), o(2, 5, "crates"), o(5, 2, "crates"), o(5, 5, "crate"), o(3, 4, "barrel"), o(4, 3, "bin")] },
  { name: "Car park", size: 10, obstacles: [o(3, 3, "barrier"), o(4, 3, "barrier"), o(5, 6, "barrier"), o(6, 6, "barrier"), o(1, 4, "cone"), o(8, 5, "cone"), o(7, 2, "barrel"), o(2, 7, "barrel")] },
  { name: "Warehouse", size: 12, obstacles: [o(3, 3, "crates"), o(3, 4, "crate"), o(3, 7, "crates"), o(3, 8, "crate"), o(8, 3, "crate"), o(8, 4, "crates"), o(8, 7, "crate"), o(8, 8, "crates"), o(5, 5, "barrel"), o(6, 6, "barrel"), o(5, 10, "bin"), o(10, 5, "bin")] },
  { name: "Open street", size: 8, obstacles: [] },
];
// Modes (owner: "different modes"): who fights whom, and how.
type Mode = "duel" | "tag" | "outnumbered" | "laststand";
const MODES: Array<{ id: Mode; name: string; about: string }> = [
  { id: "duel", name: "Duel", about: "You against one." },
  { id: "tag", name: "Tag team", about: "You and an ally against two." },
  { id: "outnumbered", name: "Outnumbered", about: "You alone against two." },
  { id: "laststand", name: "Last stand", about: "One on one, both starting at half health: quick and risky." },
];
const SAMPLE: Kit = { name: "You", look: { body: 0 }, stats: { strength: 12, defense: 10, agility: 12, endurance: 12, stamina: 12 },
  equipped: ["hoodie", "jeans", "sneakers"], carried: [{ code: "bandage", qty: 2 }, { code: "water", qty: 1 }], effects: [], healthShare: 1, real: false };

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
let data: Data, real: Kit | null = null, kit: Kit = structuredClone(SAMPLE), view: BattleView | null = null;
let matchLevel = true;   // the NPCs scaled to the player (owner, 2026-12-16: "same level as me ... attack damage same or near")
let opponent = "thug", layout = 1, note = "", near = false, styleOverride = "", mode: Mode = "duel";
// the fight on the server (082): its stake was taken when it started; a win gives it back
let fight: { id: number; stake: number; done: boolean; pockets: boolean } | null = null;

// The loading screen (battle.html): a step, the bar, a tip; it fades when the first battle's fighters are drawn.
const TIPS = ["One action a turn: move, attack, push, defend, rest or use an item.", "Attacking costs 15 energy. Rest when you run low: it takes your whole turn.",
  "Push someone into a wall and they slam into it. The harder the push, the more energy it takes.", "Defending takes the sting out of the next blow.",
  "What you use in a fight comes out of your real pockets.", "Clothes and weapons wear in fights: mend them from your inventory before they break.",
  "Every NPC has its own style: a Brawler charges, a Kiter keeps its distance, a Coward runs to heal."];
function loadStep(text: string, pct: number): void {
  const st = document.getElementById("bl-step"), p = document.getElementById("bl-pct"), bar = document.getElementById("bl-bar");
  if (st) st.textContent = text;
  if (p) p.textContent = `${Math.round(pct)}%`;
  if (bar) bar.style.width = `${Math.max(4, pct)}%`;
}
function loadDone(): void {
  const el = document.getElementById("bd-loading");
  if (!el || el.classList.contains("gone")) return;
  loadStep("Fight!", 100);
  setTimeout(() => { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }, 250);
}
{
  const tip = document.getElementById("bl-tip");
  let i = Math.floor(Math.random() * TIPS.length);
  if (tip) tip.textContent = TIPS[i]!;
  const timer = setInterval(() => { const t = document.getElementById("bl-tip"); if (!t) { clearInterval(timer); return; } i = (i + 1) % TIPS.length; t.textContent = TIPS[i]!; }, 3500);
}

async function configure(): Promise<void> {
  try {
    const r = await fetch("config.json");
    if (!r.ok) return;
    const cfg = await r.json() as { api?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string } };
    if (cfg.api) Api.setBase(cfg.api);
    if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key);
    if (cfg.rpc) Api.setRpc(cfg.rpc);
  } catch { /* the same site */ }
}

// The player's real character, read only. Agility is the mean of the trained speed and dexterity.
async function loadReal(): Promise<Kit | null> {
  if (!Api.signedIn()) { note = "Not signed in: a sample character. Sign in to the game in this browser to fight as yourself."; return null; }
  const [me, tr, inv, look] = await Promise.allSettled([
    Api.get<Player>("/api/me"), Api.get<TrainingStatus>("/api/train/status"), Api.get<InvView>("/api/inv/me"), Api.get<{ look: { body?: number } }>("/api/empire/look"),
  ]);
  if (me.status !== "fulfilled") { note = "Could not load your character: a sample one."; return null; }
  const lv = (k: string): number => tr.status === "fulfilled" ? tr.value.stats.find((s) => s.stat === k)?.level ?? 1 : 1;
  const k: Kit = {
    name: me.value.username, look: { body: look.status === "fulfilled" && look.value.look?.body === 1 ? 1 : 0 },
    stats: { strength: lv("strength"), defense: lv("defense"), agility: Math.round((lv("speed") + lv("dexterity")) / 2), endurance: lv("endurance"), stamina: lv("stamina") },
    equipped: [], carried: [], effects: [], healthShare: 1, real: true,
  };
  if (look.status === "fulfilled") rememberBody(k.look.body);   // (the loading screen shows your body next time)
  if (inv.status === "fulfilled") {
    const v = inv.value;
    for (const it of v.me.items) {
      if (it.slot < 0) { k.equipped.push(it.kind); (k.condition ??= {})[it.kind] = it.cond ?? 100; }   // worn (the clothing slots are negative), and how worn (085)
      else if (data.items[it.kind]?.use) {
        const c = k.carried.find((x) => x.code === it.kind);
        if (c) c.qty += it.qty; else k.carried.push({ code: it.kind, qty: it.qty });
      }
    }
    if (v.vitals.healthMax > 0) k.healthShare = Math.max(0.05, v.vitals.health / v.vitals.healthMax);
    if (v.vitals.starving) k.effects.push("starving");
    if (v.vitals.parched) k.effects.push("parched");
    if (v.energy < 15) k.effects.push("tired");
  }
  note = `Fighting as ${k.name}, with your trained stats and what you wear and carry. Money is on the fight: lose or give up and the stake shown at the top is gone; win and you keep it. Nothing else changes.`;
  return k;
}

// Starting again or leaving while a fight with money on it is still going counts as a loss: ask first.
function leaving(): boolean {
  if (!fight || fight.done || fight.stake <= 0) return true;
  return window.confirm(`This fight is not over. Leaving now counts as a loss: you lose $${fight.stake}.`);
}
// What is in your pockets now (after a fight that used things, the next one starts from what is left).
async function refreshPockets(): Promise<void> {
  try {
    const v = await Api.get<InvView>("/api/inv/me");
    const carried: Kit["carried"] = [];
    for (const it of v.me.items) {
      if (it.slot < 0 || !data.items[it.kind]?.use) continue;
      const c = carried.find((x) => x.code === it.kind);
      if (c) c.qty += it.qty; else carried.push({ code: it.kind, qty: it.qty });
    }
    kit.carried = carried;
    if (real) real.carried = structuredClone(carried);
    // and how worn your things are now (085)
    const cond: Record<string, number> = {};
    for (const it of v.me.items) if (it.slot < 0) cond[it.kind] = it.cond ?? 100;
    kit.condition = cond;
    // and what you wear now (changed in the inventory between fights)
    if (kit.real) { kit.equipped = v.me.items.filter((i) => i.slot < 0).map((i) => i.kind); if (real) real.equipped = [...kit.equipped]; }
    if (real) real.condition = { ...cond };
  } catch { /* keep what we had */ }
}
async function begin(): Promise<void> {
  if (!leaving()) return;
  fight = null;
  if (kit.real && Api.signedIn()) await refreshPockets();
  // fighting as yourself, signed in: the server takes the stake (nothing when not signed in or with the sample)
  if (kit.real && Api.signedIn()) {
    try {
      const r = await Api.post<{ fight: number; stake: number; cash: number; pockets?: boolean }>("/api/empire/fight", { action: "start", opponent: data.opponents[opponent]!.name });
      fight = { id: r.fight, stake: r.stake, done: false, pockets: !!r.pockets };   // (pockets: the server takes used things, 084)
    } catch (e) {
      note = `Could not start the fight on the server (${e instanceof Error ? e.message : String(e)}): no money on this one.`;
    }
  }
  start();
}
// Using a thing from your pockets in the fight takes it from your real inventory (084).
async function useItem(code: string): Promise<string | null> {
  if (!fight || fight.done) return null;
  try {
    await Api.post("/api/empire/fight", { action: "use", fight: fight.id, code });
    void inv?.peek();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
async function finish(result: Outcome, blows: number, hits: number): Promise<string | null> {
  if (!fight || fight.done) return null;
  fight.done = true;
  try {
    // the server wears what you fought in (085): the blows you landed wear the weapon, the hits you took the clothes
    const r = await Api.post<{ line: string; wear?: Array<{ label: string; cond: number; broken: boolean }> | boolean }>("/api/empire/fight", { action: "end", fight: fight.id, result, blows, hits });
    const wear = Array.isArray(r.wear) ? r.wear : [];
    const esc2 = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
    const worn = wear.map((w) => w.broken ? `<b class="dmg">${esc2(w.label)} broke</b>` : `${esc2(w.label)} ${w.cond}%`).join(" · ");
    if (kit.real) for (const w of wear) { /* the next fight reads the pockets afresh */ void w; }
    return `${esc2(r.line)}${worn ? `<br><small class="bt-worn">Wear: ${worn}${wear.some((w) => w.cond < 100) ? " · mend things from your inventory" : ""}</small>` : ""}`;
  } catch { return null; }
}

// An opponent scaled to the player: its own shape of stats (the bruiser strong and slow, Sal quick) at the player's
// overall level; no weapon when the player fights with their fists; then its strength nudged so its blow lands within
// one point of the player's, and its endurance so its health is near theirs. Clothing (armour) is kept.
function matched(o: Opponent, me: FighterSpec): Opponent {
  if (!matchLevel) return o;
  const keys = STAT_KEYS;
  const avg = (s: Record<StatKey, number>): number => keys.reduce((t, k) => t + s[k], 0) / keys.length;
  const mine = avg(me.stats), theirs = Math.max(1, avg(o.stats));
  const stats = {} as Record<StatKey, number>;
  for (const k of keys) stats[k] = Math.max(1, Math.min(100, Math.round(mine * o.stats[k] / theirs)));
  const armed = me.equipped.some((c) => data.items[c]?.weapon);
  const equipped = armed ? o.equipped : o.equipped.filter((c) => !data.items[c]?.weapon);
  const out: Opponent = { ...o, stats, equipped };
  const spec = (s: Record<StatKey, number>): FighterSpec => ({ id: "x", name: "x", team: 1, control: "ai", look: o.look, stats: s, equipped, carried: [], effects: [], at: [0, 0] });
  const mineD = derive(me, data);
  for (let i = 0; i < 200; i++) {
    const d = derive(spec(out.stats), data);
    if (d.attack > mineD.attack + 1 && out.stats.strength > 1) out.stats.strength--;
    else if (d.attack < mineD.attack - 1 && out.stats.strength < 100) out.stats.strength++;
    else if (d.maxHealth > mineD.maxHealth + 4 && out.stats.endurance > 1) out.stats.endurance--;
    else if (d.maxHealth < mineD.maxHealth - 4 && out.stats.endurance < 100) out.stats.endurance++;
    else break;
  }
  return out;
}

// A free tile near a corner spot (within two tiles, not in cover, not taken): each fight starts a little differently.
function spotNear(x: number, y: number, n: number, taken: Array<[number, number]>, blocked: Obstacle[]): [number, number] {
  const free = (a: number, c: number): boolean => a >= 0 && c >= 0 && a < n && c < n && !blocked.some((o) => o.x === a && o.y === c) && !taken.some(([p, q]) => p === a && q === c);
  const options: Array<[number, number]> = [];
  for (let dx = -2; dx <= 2; dx++) for (let dy = -2; dy <= 2; dy++) if (free(x + dx, y + dy)) options.push([x + dx, y + dy]);
  const pick = options.length ? options[Math.floor(Math.random() * options.length)]! : [x, y] as [number, number];
  taken.push(pick);
  return pick;
}

function start(): void {
  view?.close();
  const opp0 = data.opponents[opponent]!;
  const lay = LAYOUTS[layout]!, n = lay.size;
  const me: FighterSpec = { id: "you", name: kit.name, team: 0, control: "player", look: kit.look, stats: kit.stats, equipped: kit.equipped, condition: kit.condition,
    carried: kit.carried, effects: kit.effects, at: [1, n - 2] };
  const opp = matched(opp0, me);
  const npc: FighterSpec = { id: "npc", name: opp.name, team: 1, control: "ai", look: opp.look, style: styleOverride || opp.style, stats: opp.stats, equipped: opp.equipped, carried: opp.carried, effects: [], at: near && mode === "duel" ? [2, n - 3] : [n - 2, 1] };
  const specs: FighterSpec[] = [me, npc];
  // a second enemy (tag team, outnumbered): someone else than the first
  if (mode === "tag" || mode === "outnumbered") {
    const k2 = opponent === "thug" ? "rookie" : "thug", o2 = matched(data.opponents[k2]!, me);
    specs.push({ id: "npc2", name: o2.name, team: 1, control: "ai", look: o2.look, style: o2.style, stats: o2.stats, equipped: o2.equipped, carried: o2.carried, effects: [], at: [n - 3, 0] });
  }
  // an ally on your side, fighting by the same rules (tag team)
  if (mode === "tag") {
    const al = matched(data.allies?.mo ?? data.opponents.thug!, me);
    specs.push({ id: "ally", name: al.name, team: 0, control: "ai", look: al.look, style: al.style, stats: al.stats, equipped: al.equipped, carried: al.carried, effects: [], at: [0, n - 3] });
  }
  // start hurt when the character is hurt in the game (their share of health, of the battle's maximum); last stand: everyone at half
  if (kit.healthShare < 1) me.health = Math.max(1, Math.round(derive(me, data).maxHealth * kit.healthShare));
  if (mode === "laststand") for (const s of specs) s.health = Math.max(1, Math.round(Math.min(derive(s, data).maxHealth * 0.5, s.health ?? Infinity)));
  const foes = specs.filter((s) => s.team === 1).map((s) => s.name).join(" & ");
  const styleName = data.styles?.[styleOverride || opp.style || ""]?.label;
  // each fighter starts somewhere near its corner (not with the NPC beside you, ?near=1)
  if (!(near && mode === "duel")) {
    const taken: Array<[number, number]> = [];
    for (const sp of specs) sp.at = spotNear(sp.at[0], sp.at[1], n, taken, lay.obstacles);
  }
  view = openBattle(document.body, data, specs, lay.obstacles, { title: `${MODES.find((m) => m.id === mode)!.name} · ${lay.name} · vs ${foes}${styleName && specs.length === 2 ? ` (${styleName})` : ""}`, onRestart: () => void begin(), extra: { label: "⚙", onClick: () => togglePanel() },
    onClose: () => { if (leaving()) location.href = new URL("./", document.baseURI).href; },
    stake: fight?.stake ?? 0, onOver: finish,
    // fighting as yourself: the items are your real pockets, used up for good (084)
    ...(fight?.pockets && kit.real ? { onUseItem: useItem } : {}),
    // signed in: Items opens your inventory (tap a thing you can fight with to use it)
    ...(inv ? { onItems: () => { void inv!.open(); } } : {}) }, n);
}

// ---- the test panel
function togglePanel(force?: boolean): void {
  let p = document.getElementById("bd-panel");
  if (p && force !== true) { p.remove(); return; }
  if (!p) { p = document.createElement("div"); p.id = "bd-panel"; document.body.appendChild(p); }
  const bySlot = (slot: string): Array<[string, string]> => Object.entries(data.items).filter(([, d]) => d.slot === slot).map(([c, d]) => [c, d.label + (d.test ? " (test)" : "")]);
  const worn = (slot: string): string => kit.equipped.find((c) => data.items[c]?.slot === slot) ?? "";
  const uses = Object.entries(data.items).filter(([, d]) => d.use);
  p.innerHTML = `<header><b>Test setup</b><button type="button" id="bd-x">×</button></header>
    <p class="bd-note">${esc(note)}</p>
    <div class="bd-row"><button type="button" data-src="real" ${real ? "" : "disabled"} class="${kit.real ? "on" : ""}">My character</button><button type="button" data-src="sample" class="${kit.real ? "" : "on"}">Sample</button></div>
    <label class="bd-check"><input type="checkbox" id="bd-match" ${matchLevel ? "checked" : ""}> Match my level (same overall stats, a blow within one point of mine)</label>
    <h5>Opponent</h5><select id="bd-opp">${Object.entries(data.opponents).map(([k, o]) => `<option value="${k}" ${k === opponent ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>
    <h5>Their play style</h5><select id="bd-style"><option value="">Their own (${esc(data.styles?.[data.opponents[opponent]!.style ?? ""]?.label ?? "Tactician")})</option>${Object.entries(data.styles ?? {}).map(([k, v]) => `<option value="${k}" ${k === styleOverride ? "selected" : ""}>${esc(v.label)}: ${esc(v.about)}</option>`).join("")}</select>
    <h5>Mode</h5><select id="bd-mode">${MODES.map((m) => `<option value="${m.id}" ${m.id === mode ? "selected" : ""}>${esc(m.name)}: ${esc(m.about)}</option>`).join("")}</select>
    <h5>Arena</h5><select id="bd-lay">${LAYOUTS.map((l, i) => `<option value="${i}" ${i === layout ? "selected" : ""}>${esc(l.name)} (${l.size} × ${l.size})</option>`).join("")}</select>
    <h5>Equipment (test only)</h5>
    <div class="bd-grid">${SLOTS.map(([s, label]) => `<label>${label}<select data-slot="${s}"><option value="">Nothing</option>${bySlot(s).map(([c, l]) => `<option value="${c}" ${worn(s) === c ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`).join("")}</div>
    <h5>Items carried</h5>
    ${kit.real
      ? `<p class="bd-note">Your real pockets: ${kit.carried.length ? kit.carried.map((c) => `${esc(data.items[c.code]?.label ?? c.code)} ×${c.qty}`).join(", ") : "nothing you can use in a fight"}. Whatever you use in a fight is gone from your inventory. (Buy more at a shop or from people on the street.)</p>`
      : `<div class="bd-grid">${uses.map(([c, d]) => `<label>${esc(d.label)}<input type="number" min="0" max="9" data-use="${c}" value="${kit.carried.find((x) => x.code === c)?.qty ?? 0}"></label>`).join("")}</div>`}
    <h5>Stats (levels 1–100)</h5>
    <div class="bd-grid">${STAT_KEYS.map((k) => `<label>${STAT_LABEL[k]}<input type="number" min="1" max="100" data-stat="${k}" value="${kit.stats[k]}"></label>`).join("")}</div>
    <label class="bd-check"><input type="checkbox" id="bd-full" ${kit.healthShare >= 1 ? "checked" : ""}> Start at full health</label>
    <button type="button" id="bd-go" class="bd-go">Restart with this</button>`;
  p.querySelector("#bd-x")!.addEventListener("click", () => togglePanel());
  p.querySelectorAll<HTMLButtonElement>("[data-src]").forEach((b) => b.addEventListener("click", () => {
    kit = structuredClone(b.dataset.src === "real" && real ? real : SAMPLE);
    togglePanel(true);
  }));
  p.querySelector("#bd-go")!.addEventListener("click", () => {
    const q = p!;
    opponent = q.querySelector<HTMLSelectElement>("#bd-opp")!.value;
    styleOverride = q.querySelector<HTMLSelectElement>("#bd-style")!.value;
    matchLevel = q.querySelector<HTMLInputElement>("#bd-match")!.checked;
    mode = q.querySelector<HTMLSelectElement>("#bd-mode")!.value as Mode;
    layout = Number(q.querySelector<HTMLSelectElement>("#bd-lay")!.value);
    kit.equipped = [...q.querySelectorAll<HTMLSelectElement>("[data-slot]")].map((s) => s.value).filter(Boolean);
    if (!kit.real) kit.carried = [...q.querySelectorAll<HTMLInputElement>("[data-use]")].map((i) => ({ code: i.dataset.use!, qty: Math.max(0, Math.min(9, Number(i.value) || 0)) })).filter((c) => c.qty > 0);
    for (const i of q.querySelectorAll<HTMLInputElement>("[data-stat]")) kit.stats[i.dataset.stat as StatKey] = Math.max(1, Math.min(100, Number(i.value) || 1));
    if (q.querySelector<HTMLInputElement>("#bd-full")!.checked) kit.healthShare = 1;
    q.remove();
    void begin();
  });
}

// The game's own inventory (inventory.ts), shared with the map: its hotbar at the bottom; on your turn, tapping a thing
// you can fight with (again: the picked slot) uses it as the turn's action; I opens the whole inventory. During a fight
// nothing can be moved or put on; between fights change what you wear and the next fight uses it.
let inv: ReturnType<typeof setupInventory> | null = null;
const fightOn = (): boolean => !!view && view.battle().winner === null;
function toast(text: string, tone?: boolean | "good" | "bad"): void {
  let box = document.getElementById("bd-toasts");
  if (!box) { box = document.createElement("div"); box.id = "bd-toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = `bd-toast${tone === "bad" || tone === true ? " bad" : ""}`; t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
function sharedInventory(): void {
  if (inv || !kit.real || !Api.signedIn()) return;
  inv = setupInventory({
    post: Api.post, get: Api.get, toast, message: (e) => (e instanceof Error ? e.message : String(e)), onCash: () => undefined,
    who: () => ({ name: kit.name, level: 1 }),
    onUse: (it) => {
      if (!fightOn()) return false;   // between fights: eat, drink, put on as usual
      const why = view!.useItem(it.kind);
      if (why) toast(why, "bad"); else inv?.close();
      return true;
    },
    // in a fight, a tap on something you can fight with picks it as the turn's item
    onPick: (it) => {
      if (!fightOn() || !data.items[it.kind]?.use) return false;
      const why = view!.useItem(it.kind);
      if (why) toast(why, "bad"); else inv?.close();
      return true;
    },
    locked: (path) => (fightOn() && path !== "/api/inv/use" ? "Not in the middle of a fight" : null),
  });
  void inv.peek();
  window.addEventListener("keydown", (e) => {
    // (in a fight the battle's own I key presses Items, which opens it)
    if ((e.key === "i" || e.key === "I") && !fightOn() && !(e.target as HTMLElement | null)?.closest("input, select, textarea")) { if (inv!.shown()) inv!.close(); else void inv!.open(); }
  });
}

async function main(): Promise<void> {
  const style = document.createElement("style");
  style.textContent = `
#bd-panel { position: fixed; right: 12px; top: 60px; bottom: 90px; width: min(340px, calc(100vw - 24px)); overflow: auto; z-index: 71; background: #14171d; color: #f2ead8; border: 1px solid rgba(255,255,255,.12);
  border-radius: 14px; padding: 12px; font: 13px/1.35 system-ui, sans-serif; box-shadow: 0 16px 40px rgba(0,0,0,.6); }
#bd-panel header { display: flex; justify-content: space-between; align-items: center; }
#bd-panel header button { border: 0; background: rgba(255,255,255,.1); color: inherit; width: 30px; height: 30px; border-radius: 50%; font-size: 18px; cursor: pointer; }
#bd-panel h5 { margin: 10px 0 4px; color: #d9cfae; }
#bd-panel select, #bd-panel input[type=number] { width: 100%; box-sizing: border-box; background: #1f232b; color: inherit; border: 1px solid rgba(255,255,255,.14); border-radius: 8px; padding: 6px; font: inherit; }
.bd-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.bd-grid label { display: grid; gap: 2px; font-size: 11.5px; color: #cfc7b5; }
.bd-row { display: flex; gap: 6px; }
.bd-row button { flex: 1; border: 0; border-radius: 8px; padding: 7px; background: rgba(255,255,255,.08); color: inherit; font-weight: 700; cursor: pointer; }
.bd-row button.on { background: #2f5e9e; } .bd-row button:disabled { opacity: .4; }
.bd-note { color: #b9b2a2; font-size: 12px; margin: 6px 0; }
.bd-check { display: flex; gap: 6px; align-items: center; margin-top: 10px; }
#inv, #inv-ground, #hotbar, .inv-menu { z-index: 75 !important; }
#hotbar { bottom: 96px !important; left: 14px !important; transform: none !important; }
body:has(#bt-confirm:not([hidden])) #hotbar, body:has(.bt-over:not([hidden])) #hotbar { display: none !important; }
#bd-toasts { position: fixed; left: 50%; top: 70px; transform: translateX(-50%); z-index: 80; display: grid; gap: 6px; pointer-events: none; }
.bd-toast { background: rgba(14,16,21,.94); color: #f2ead8; border: 1px solid rgba(212,168,67,.45); padding: 7px 14px; border-radius: 10px; font: 13px system-ui, sans-serif; }
.bd-toast.bad { border-color: rgba(255,120,110,.6); color: #ffb3aa; }
.bd-go { width: 100%; margin-top: 12px; border: 0; border-radius: 10px; padding: 10px; background: #d4a843; color: #17130a; font-weight: 800; cursor: pointer; }`;
  document.head.appendChild(style);
  loadStep("Getting ready…", 10);
  await configure();
  loadStep("Reading the rules of the street…", 25);
  data = await (await fetch(new URL("data/combat.json", document.baseURI).href)).json() as Data;
  const q = new URLSearchParams(location.search);
  if (q.get("opp") && data.opponents[q.get("opp")!]) opponent = q.get("opp")!;
  near = q.get("near") === "1";
  if (q.get("match") === "0") matchLevel = false;   // (the NPC starts next to you: for trying the blows)
  if (q.get("street")) layout = Math.max(0, Math.min(LAYOUTS.length - 1, Number(q.get("street")) || 0));
  if (q.get("arena")) layout = Math.max(0, Math.min(LAYOUTS.length - 1, Number(q.get("arena")) || 0));
  if (MODES.some((m) => m.id === q.get("mode"))) mode = q.get("mode") as Mode;
  loadStep(Api.signedIn() ? "Finding your character…" : "Picking a fighter…", 45);
  real = await loadReal().catch(() => null);
  if (real) kit = structuredClone(real);
  sharedInventory();
  window.addEventListener("beforeunload", (e) => { if (fight && !fight.done && fight.stake > 0) e.preventDefault(); });
  loadStep("Setting up the street…", 70);
  await begin();
  loadStep("Warming up…", 88);
  if (view) await view.ready;
  loadDone();
}
void main();
