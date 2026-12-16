// The development battle page (client/battle.html): a 1v1 against an NPC, right away. Signed in, it brings in the
// player's real character, read only: their trained stats (GET /api/train/status), what they wear and carry
// (GET /api/inv/me), their health and effects (the same answer's vitals), their look (GET /api/empire/look) and name
// (GET /api/me). Nothing is ever written: the battle changes no inventory, health, money or progress. The test panel
// swaps equipment and stats, picks the opponent and the street, and restarts.
import * as Api from "../api.js";
import type { InvView, Player, TrainingStatus } from "../generated/messages.js";
import { openBattle, type BattleView, type Obstacle, type Outcome } from "./view.js";
import { STAT_KEYS, STAT_LABEL, derive, type CombatData, type FighterSpec, type StatKey } from "./sim.js";

interface Opponent { name: string; look: { body: number }; style?: string; stats: Record<StatKey, number>; equipped: string[]; carried: Array<{ code: string; qty: number }> }
type Data = CombatData & { opponents: Record<string, Opponent> };
interface Kit { name: string; look: { body: number }; stats: Record<StatKey, number>; equipped: string[]; carried: Array<{ code: string; qty: number }>; effects: string[]; healthShare: number; real: boolean }

const SLOTS: Array<[string, string]> = [["weapon", "Weapon"], ["head", "Head"], ["body", "Body"], ["legs", "Legs"], ["feet", "Feet"], ["back", "Back"], ["hands", "Hands"]];
const LAYOUTS: Array<{ name: string; obstacles: Obstacle[] }> = [
  { name: "Back alley", obstacles: [{ x: 3, y: 2, kind: "crates" }, { x: 4, y: 5, kind: "bin" }, { x: 2, y: 4, kind: "barrel" }, { x: 5, y: 3, kind: "crate" }, { x: 6, y: 6, kind: "cone" }] },
  { name: "Car park", obstacles: [{ x: 3, y: 3, kind: "barrier" }, { x: 4, y: 3, kind: "barrier" }, { x: 1, y: 2, kind: "cone" }, { x: 6, y: 5, kind: "cone" }, { x: 5, y: 6, kind: "barrel" }] },
  { name: "Loading yard", obstacles: [{ x: 2, y: 2, kind: "crate" }, { x: 2, y: 5, kind: "crates" }, { x: 5, y: 2, kind: "crates" }, { x: 5, y: 5, kind: "crate" }, { x: 3, y: 4, kind: "barrel" }, { x: 4, y: 3, kind: "bin" }] },
  { name: "Open street", obstacles: [] },
];
const SAMPLE: Kit = { name: "You", look: { body: 0 }, stats: { strength: 12, defense: 10, agility: 12, endurance: 12, stamina: 12 },
  equipped: ["hoodie", "jeans", "sneakers"], carried: [{ code: "bandage", qty: 2 }, { code: "water", qty: 1 }], effects: [], healthShare: 1, real: false };

const esc = (s: string): string => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
let data: Data, real: Kit | null = null, kit: Kit = structuredClone(SAMPLE), view: BattleView | null = null;
let opponent = "thug", layout = 0, note = "", near = false, styleOverride = "";
// the fight on the server (082): its stake was taken when it started; a win gives it back
let fight: { id: number; stake: number; done: boolean } | null = null;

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
  if (inv.status === "fulfilled") {
    const v = inv.value;
    for (const it of v.me.items) {
      if (it.slot < 0) k.equipped.push(it.kind);   // worn (the clothing slots are negative)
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
async function begin(): Promise<void> {
  if (!leaving()) return;
  fight = null;
  // fighting as yourself, signed in: the server takes the stake (nothing when not signed in or with the sample)
  if (kit.real && Api.signedIn()) {
    try {
      const r = await Api.post<{ fight: number; stake: number; cash: number }>("/api/empire/fight", { action: "start", opponent: data.opponents[opponent]!.name });
      fight = { id: r.fight, stake: r.stake, done: false };
    } catch (e) {
      note = `Could not start the fight on the server (${e instanceof Error ? e.message : String(e)}): no money on this one.`;
    }
  }
  start();
}
async function finish(result: Outcome): Promise<string | null> {
  if (!fight || fight.done) return null;
  fight.done = true;
  try {
    const r = await Api.post<{ line: string }>("/api/empire/fight", { action: "end", fight: fight.id, result });
    return r.line;
  } catch { return null; }
}

function start(): void {
  view?.close();
  const opp = data.opponents[opponent]!;
  const lay = LAYOUTS[layout]!;
  const me: FighterSpec = { id: "you", name: kit.name, team: 0, control: "player", look: kit.look, stats: kit.stats, equipped: kit.equipped,
    carried: kit.carried, effects: kit.effects, at: [1, 6] };
  const npc: FighterSpec = { id: "npc", name: opp.name, team: 1, control: "ai", look: opp.look, style: styleOverride || opp.style, stats: opp.stats, equipped: opp.equipped, carried: opp.carried, effects: [], at: near ? [2, 5] : [6, 1] };
  // start hurt when the character is hurt in the game (their share of health, of the battle's maximum)
  if (kit.healthShare < 1) me.health = Math.max(1, Math.round(derive(me, data).maxHealth * kit.healthShare));
  view = openBattle(document.body, data, [me, npc], lay.obstacles, { title: `${lay.name} · vs ${opp.name}${data.styles?.[styleOverride || opp.style || ""] ? ` (${data.styles[styleOverride || opp.style || ""]!.label})` : ""}`, onRestart: () => void begin(), extra: { label: "⚙", onClick: () => togglePanel() },
    onClose: () => { if (leaving()) location.href = new URL("./", document.baseURI).href; },
    stake: fight?.stake ?? 0, onOver: finish });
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
    <h5>Opponent</h5><select id="bd-opp">${Object.entries(data.opponents).map(([k, o]) => `<option value="${k}" ${k === opponent ? "selected" : ""}>${esc(o.name)}</option>`).join("")}</select>
    <h5>Their play style</h5><select id="bd-style"><option value="">Their own (${esc(data.styles?.[data.opponents[opponent]!.style ?? ""]?.label ?? "Tactician")})</option>${Object.entries(data.styles ?? {}).map(([k, v]) => `<option value="${k}" ${k === styleOverride ? "selected" : ""}>${esc(v.label)}: ${esc(v.about)}</option>`).join("")}</select>
    <h5>Street</h5><select id="bd-lay">${LAYOUTS.map((l, i) => `<option value="${i}" ${i === layout ? "selected" : ""}>${esc(l.name)}</option>`).join("")}</select>
    <h5>Equipment (test only)</h5>
    <div class="bd-grid">${SLOTS.map(([s, label]) => `<label>${label}<select data-slot="${s}"><option value="">Nothing</option>${bySlot(s).map(([c, l]) => `<option value="${c}" ${worn(s) === c ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`).join("")}</div>
    <h5>Items carried</h5>
    <div class="bd-grid">${uses.map(([c, d]) => `<label>${esc(d.label)}<input type="number" min="0" max="9" data-use="${c}" value="${kit.carried.find((x) => x.code === c)?.qty ?? 0}"></label>`).join("")}</div>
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
    layout = Number(q.querySelector<HTMLSelectElement>("#bd-lay")!.value);
    kit.equipped = [...q.querySelectorAll<HTMLSelectElement>("[data-slot]")].map((s) => s.value).filter(Boolean);
    kit.carried = [...q.querySelectorAll<HTMLInputElement>("[data-use]")].map((i) => ({ code: i.dataset.use!, qty: Math.max(0, Math.min(9, Number(i.value) || 0)) })).filter((c) => c.qty > 0);
    for (const i of q.querySelectorAll<HTMLInputElement>("[data-stat]")) kit.stats[i.dataset.stat as StatKey] = Math.max(1, Math.min(100, Number(i.value) || 1));
    if (q.querySelector<HTMLInputElement>("#bd-full")!.checked) kit.healthShare = 1;
    q.remove();
    void begin();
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
.bd-go { width: 100%; margin-top: 12px; border: 0; border-radius: 10px; padding: 10px; background: #d4a843; color: #17130a; font-weight: 800; cursor: pointer; }`;
  document.head.appendChild(style);
  await configure();
  data = await (await fetch(new URL("data/combat.json", document.baseURI).href)).json() as Data;
  const q = new URLSearchParams(location.search);
  if (q.get("opp") && data.opponents[q.get("opp")!]) opponent = q.get("opp")!;
  near = q.get("near") === "1";   // (the NPC starts next to you: for trying the blows)
  if (q.get("street")) layout = Math.max(0, Math.min(LAYOUTS.length - 1, Number(q.get("street")) || 0));
  real = await loadReal().catch(() => null);
  if (real) kit = structuredClone(real);
  window.addEventListener("beforeunload", (e) => { if (fight && !fight.done && fight.stake > 0) e.preventDefault(); });
  await begin();
}
void main();
