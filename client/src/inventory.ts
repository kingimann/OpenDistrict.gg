// The inventory (server migration 032): your pockets as a grid of slots (more from clothes with pockets and from
// bags), what you wear beside it, and a container on the other side when you open one (a store's shelves, things on
// the ground, a robbed person's pockets). Drag things between slots and panels: with a mouse, press and drag; on a
// touch screen, hold for a moment, then drag. Double-click or double-tap moves a thing across in one go (or puts on /
// takes off what you can wear). "Half" moves half a stack; drop on the strip at the bottom to leave it on the ground.
// The page only shows and asks: every move is one request the server checks (reach, slot, weight, price).
//
// The hotbar (migration 036; owner: "show the inventory bar at the bottom middle like minecraft does"): the first 9
// slots (6 on a phone) along the bottom of the map, always there. Number keys 1-9 or the mouse wheel over the bar pick
// a slot, so does a tap; tapping (or pressing the number of) the picked slot again uses what is in it: food and drink
// are eaten (energy back), clothes and bags are put on. Things drag between the bar and the open inventory. Above
// the slots: health, food, water (server 057) and energy (they run down; low energy or health slows walking).
import type { InvView, Inventory, ItemKind } from "./generated/messages.js";
import { show as showFigure, lookOf, type Look, type Who } from "./figures.js";
import { Kian, CLIP_SECONDS, LOOK_PARTS, LOOK_TONES, LOOK_LABEL, PRESETS, cleanLook, randomLook, sameLook, myLook, loadMyLook,
  setMyLook, type KianLook } from "./kian.js";

// The vitals above the hotbar (server 057): health, food, water and energy.
const VITAL_ICON: Record<string, string> = {
  health: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20.5s-7.5-4.6-7.5-10.2A4.3 4.3 0 0 1 12 7.6a4.3 4.3 0 0 1 7.5 2.7c0 5.6-7.5 10.2-7.5 10.2z"/></svg>',
  hunger: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 3v8M5 3v5a2 2 0 0 0 4 0V3M7 11v10M16 21V3c-2.2 1.4-3.5 4-3.5 7.5 0 2 1.4 3 3.5 3"/></svg>',
  thirst: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3.5s-6 6.6-6 11a6 6 0 0 0 12 0c0-4.4-6-11-6-11z"/></svg>',
  energy: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13 2.5 5 13.5h6l-1 8 8-11h-6z"/></svg>',
};
type Post = <T>(path: string, body: unknown) => Promise<T>;
interface Deps {
  post: Post;
  toast: (text: string, tone?: boolean | "good" | "bad") => void;
  message: (e: unknown) => string;
  onCash: (cash: number, dirtyCash: number) => void;
  // who the player is, for their figure beside what they wear (same name, same face)
  who?: () => { name: string; level: number } | null;
  get?: <T>(path: string) => Promise<T>;
}

// What the player wears, as the figure's clothes (owner: "can you preview the users character in inventory"). Each
// worn thing changes the look; an empty slot shows the plain clothes underneath (a white tee, grey shorts, bare feet).
function outfitOf(me: Inventory, skin: string): Partial<Look> {
  const worn = (slot: number): string | undefined => me.items.find((i) => i.slot === slot)?.kind;
  const head = worn(-1), body = worn(-2), legs = worn(-3), feet = worn(-4), back = worn(-5), hands = worn(-6);
  const o: Partial<Look> = { top: "#e4e0d6", sleeve: "short", legs: "shorts", legCol: "#6a6a72", hat: null, headphones: false, bag: false };
  if (head === "cap") o.hat = "cap";
  if (head && /headphone/.test(head)) o.headphones = true;
  if (body === "hoodie") { o.top = "#4a5a72"; o.sleeve = "long"; }
  if (body === "jacket") { o.top = "#7a6440"; o.sleeve = "long"; }
  if (legs === "jeans") { o.legs = "jeans"; o.legCol = "#2e3a52"; }
  if (legs === "cargo_pants") { o.legs = "trousers"; o.legCol = "#5a5a3e"; }
  o.shoe = feet ? "#efefea" : skin;   // bare feet
  if (back || hands) o.bag = true;
  return o;
}

const EQUIP: Array<[number, string, string]> = [[-1, "head", "Head"], [-2, "body", "Body"], [-3, "legs", "Legs"],
  [-4, "feet", "Feet"], [-5, "back", "Back"], [-6, "hands", "Hands"]];

// Our own small line drawings for things (24 x 24, stroked).
const ICON: Record<string, string> = {
  cap: "M4 15c0-5 3.5-8 8-8s8 3 8 8H4zM4 15h17l-2 2H4z",
  hoodie: "M8 4l4 3 4-3 4 4-2 3v9H6v-9L4 8zM10 4c0 2 1 3 2 3s2-1 2-3M10 14h4",
  jacket: "M8 4l4 2 4-2 4 4-2 3v9h-5V8M11 20H6v-9L4 8l4-4M11 8v12M8 13h2M14 13h2",
  jeans: "M7 3h10l1 18h-4l-2-12-2 12H6zM7 6h10",
  cargo: "M7 3h10l1 18h-4l-2-12-2 12H6zM7 6h10M7 12h3v3H7zM14 12h3v3h-3z",
  shoes: "M3 16v-4l5-1 3 2h4l6 2v3H3zM3 16h18",
  backpack: "M7 7a5 5 0 0 1 10 0v13H7zM9 12h6v4H9zM10 4V3h4v1",
  backpack2: "M6 7a6 6 0 0 1 12 0v14H6zM8 11h8v5H8zM10 3h4M6 14H4v5h2M18 14h2v5h-2",
  duffel: "M3 10h18v9H3zM8 10V7h8v3M3 13h18",
  bottle: "M10 2h4v3l1.5 2v14h-7V7L10 5zM8.5 11h7",
  can: "M7 5h10v15H7zM7 8h10M7 17h10M10 3h4",
  sandwich: "M3 15l9-9 9 9zM3 15v3h18v-3M6 15h12",
  bandage: "M4.5 14.5l10-10a3 3 0 0 1 4.2 4.2l-10 10a3 3 0 0 1-4.2-4.2zM9 10l5 5M10.5 12h.01M12 10.5h.01M12 13.5h.01M13.5 12h.01",
  firstaid: "M4 7h16v13H4zM9 7V4.5h6V7M12 10.5v6M9 13.5h6",
  chips: "M6 3h12l-1 18H7zM9 9l6 6M15 9l-6 6",
  bar: "M3 9h18v6H3zM7 9v6M11 9v6",
  wallet: "M3 7h16v12H3zM3 7l13-3v3M15 12h6v4h-6z",
  watch: "M9 3h6v4H9zM9 17h6v4H9zM7 7h10v10H7zM12 10v2l1.5 1.5",
  necklace: "M5 4c0 8 3 12 7 12s7-4 7-12M12 16v2M10 18h4l-2 3z",
  headphones: "M4 15v-3a8 8 0 0 1 16 0v3M4 14h3v6H4zM17 14h3v6h-3z",
  laptop: "M5 5h14v10H5zM2 18h20l-2-3H4z",
  screwdriver: "M14 3l7 7-3 1-5-5zM13 6l-9 9 2 3 3 2 9-9",
  lockpick: "M4 20l9-9M13 11l2-5 3 1-1 3 3 1-2 4zM4 20l2-1",
  torch: "M8 3h8l-1 6H9zM9 9h6v12H9zM12 13v3",
  // money (migration 040): a stack of banknotes; dirty cash a rolled wad with a band
  cash: "M3 7h18v10H3zM6 10h1M17 14h1M12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0",
  dirty: "M4 9a8 4 0 0 1 16 0v6a8 4 0 0 1 -16 0zM4 9a8 4 0 0 0 16 0M10 7v10M14 7v10",
  // phones (session 2's migration 033_phone_items: phone_1 .. phone_4)
  phone1: "M8 2h8v9H8zM7 12h10v10H7zM10 4h4v5h-4zM9 15h6M9 18h6",
  phone2: "M7 2h10v20H7zM9 4h6v6H9zM9 13h2M13 13h2M9 16h2M13 16h2M9 19h2M13 19h2",
  phone3: "M6 2h12v20H6zM8 5h8v12H8zM11 19h2",
  phone4: "M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1zM10 20h4",
};
const icon = (code: string): string =>
  `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[code] ?? "M5 5h14v14H5z"}"/></svg>`;
// a stack of money shows its amount ($25k), not a count
const isMoney = (kind: string): boolean => kind === "cash" || kind === "dirty_cash";
const amount = (n: number): string => (n >= 10000 ? `$${Math.round(n / 1000)}k` : n >= 1000 ? `$${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `$${n}`);
const kg = (g: number): string => (g / 1000).toFixed(g < 10000 ? 1 : 0).replace(/\.0$/, "") + " kg";
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function setupInventory(deps: Deps): { open: (target?: { inv?: number; venue?: number }) => Promise<void>; close: () => void; peek: () => Promise<void>; hide: () => void } {
  let kinds = new Map<string, ItemKind>();
  let view: InvView | null = null;
  let half = false;
  let nearby: Array<{ id: number; label: string }> = [];
  const root = document.getElementById("inv")!;
  const bar = document.getElementById("hotbar")!;
  let picked = 0;
  try {
    picked = Number(localStorage.getItem("openwar.hotbar") ?? 0) || 0;
  } catch {
    // no storage: start at the first slot
  }
  const phone = window.matchMedia("(max-width: 640px)");
  const barSize = (): number => (phone.matches ? 6 : 9);

  async function loadKinds(): Promise<void> {
    if (kinds.size) return;
    try {
      const r = await deps.post<{ kinds: ItemKind[] }>("/api/inv/kinds", {});
      kinds = new Map(r.kinds.map((k) => [k.code, k]));
    } catch {
      // try again next time
    }
  }

  function cell(inv: Inventory, slot: number, label = "", extra = ""): string {
    const it = inv.items.find((i) => i.slot === slot);
    const k = it ? kinds.get(it.kind) : undefined;
    const money = !!it && isMoney(it.kind);
    const tip = k ? (money ? `${k.label}: $${it!.qty.toLocaleString("en-US")}` : `${k.label}${it!.qty > 1 ? ` × ${it!.qty}` : ""} · ${kg(k.weightG * it!.qty)}${it!.price != null ? ` · $${it!.price}` : ""}`) : label;
    return `<div class="slot${slot < 0 ? " eq" : ""}${extra}" data-inv="${inv.kind === "player" ? "me" : inv.id}" data-slot="${slot}" title="${esc(tip)}">
      ${it && k ? `<div class="thing${money ? " money" : ""}" data-kind="${it.kind}">${icon(k.icon)}${money ? `<b>${amount(it.qty)}</b>` : it.qty > 1 ? `<b>${it.qty}</b>` : ""}${it.price != null ? `<i>$${it.price}</i>` : ""}</div>`
        : label && !extra ? `<span>${label}</span>` : ""}${extra ? `<u>${slot + 1}</u>` : ""}</div>`;
  }

  // ---- the hotbar
  let nameTimer = 0;
  function renderBar(): void {
    if (!view) {
      bar.hidden = true;
      return;
    }
    const me = view.me, n = barSize(), energy = Math.max(0, Math.min(100, view.energy ?? 100));
    picked = Math.max(0, Math.min(n - 1, picked));
    const slow = (view.energySpeed ?? 1) < 0.995;
    const vit = (view as unknown as { vitals?: { health: number; hunger: number; thirst: number; healing?: boolean } }).vitals;
    const meter = (k: string, label: string, v: number, note: string): string => `<div class="hb-vital ${k}${v < 25 ? " low" : ""}" title="${label} ${v} of 100${note}">
        ${VITAL_ICON[k]}<span class="bar"><i style="width:${Math.max(0, Math.min(100, v))}%"></i></span><b>${Math.round(v)}</b></div>`;
    bar.innerHTML = `<div class="hb-name" id="hb-name"></div>
      <div class="hb-vitals">${vit ? meter("health", "Health", vit.health, vit.health < 100 ? (vit.healing ? ": healing" : ": eat and drink to heal") : "")
        + meter("hunger", "Food", vit.hunger, vit.hunger < 25 ? ": hungry, eat something" : "")
        + meter("thirst", "Water", vit.thirst, vit.thirst < 25 ? ": thirsty, drink something" : "") : ""}
        ${meter("energy", "Energy", energy, slow ? `: tired, walking at ${Math.round((view.energySpeed ?? 1) * 100)}%` : "")}</div>
      <div class="hb-slots">${Array.from({ length: n }, (_, i) => cell(me, i, "", ` hb${i === picked ? " picked" : ""}${i >= me.slots ? " locked" : ""}`)).join("")}</div>`;
    bar.dataset.energy = String(energy);
    bar.hidden = false;
  }
  function showName(): void {
    const it = view?.me.items.find((i) => i.slot === picked), k = it ? kinds.get(it.kind) : undefined;
    const el = document.getElementById("hb-name");
    if (!el) return;
    el.textContent = k ? `${k.label}${it!.qty > 1 ? ` × ${it!.qty}` : ""}${k.use ? ` · tap again to ${k.use}` : k.equip ? " · tap again to wear" : ""}` : "";
    el.classList.toggle("on", !!k);
    window.clearTimeout(nameTimer);
    nameTimer = window.setTimeout(() => el.classList.remove("on"), 2200);
  }
  function pick(i: number): void {
    if (!view) return;
    if (i >= view.me.slots) return;   // no pocket there (wear something with more)
    if (i === picked) {
      if (view.me.items.some((it) => it.slot === i)) void send("/api/inv/use", { slot: i });
      return;
    }
    picked = i;
    try {
      localStorage.setItem("openwar.hotbar", String(i));
    } catch {
      // not remembered: fine
    }
    renderBar();
    showName();
  }

  // on the map: how much slower the load makes you walk (nothing at full speed)
  function hud(me: Inventory): void {
    const speed = me.speed ?? 1, badge = document.getElementById("inv-speed");
    if (badge) badge.textContent = speed >= 0.995 ? "" : `${Math.round(speed * 100)}%`;
    document.getElementById("btn-inv")?.setAttribute("title", `Inventory (I): ${kg(me.weightG)} of ${kg(me.carryG ?? 0)}${speed >= 0.995 ? "" : `, walking at ${Math.round(speed * 100)}%`}`);
  }

  // ---- Kian
  let kian: Kian | null = null, kianReady = false, kianFailed = false, styling = false, raf = 0, last = 0, q = 0;
  const current = (): KianLook => myLook() ?? cleanLook({});
  async function startKian(): Promise<void> {
    if (kian || kianFailed) return;
    try {
      kian = new Kian();
      kian.canvas.className = "kian-canvas";
      kian.canvas.setAttribute("role", "img");
      kian.canvas.setAttribute("aria-label", "Your character");
      const [look] = await Promise.all([deps.get ? loadMyLook(deps.get) : Promise.resolve(current()), kian.ready()]);
      kian.set(look, "idle");
      kian.render(0);
      kianReady = true;
      if (view && !root.hidden) drawDoll(view.me);
    } catch {
      kianFailed = true;   // keep the drawn figure
      kian?.destroy(); kian = null;
    }
  }
  function animate(): void {
    if (raf) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const tick = (t: number): void => {
      raf = 0;
      if (!kian || !kian.canvas.isConnected || root.hidden) return;
      if (!reduce && !dragging()) { q = (q + Math.min(t - (last || t), 75) / 1000 / CLIP_SECONDS.idle) % 1; kian.render(q); }
      last = t;
      raf = requestAnimationFrame(tick);
    };
    last = 0;
    raf = requestAnimationFrame(tick);
  }
  function setLook(l: KianLook): void {
    if (sameLook(l, current())) return;
    setMyLook(l, deps.post, (e) => deps.toast("Your look was not saved: " + deps.message(e), "bad"));
    kian?.set(current(), "idle");
    kian?.render(q);
    if (styling) syncStyle();
  }
  function styleHtml(): string {
    const l = current();
    const sel = (k: string, opts: string[]): string => `<label><span>${esc(LOOK_LABEL[k] ?? k)}</span><select data-look="${k}">${
      opts.map((o, i) => `<option value="${i}"${l[k] === i ? " selected" : ""}>${esc(o)}</option>`).join("")}</select></label>`;
    return `<div class="inv-style" id="inv-style-panel">
        <div class="picks">${Object.entries(LOOK_PARTS).map(([k, o]) => sel(k, o)).join("")}</div></div>`;
  }
  function syncStyle(): void {
    const l = current();
    root.querySelectorAll<HTMLSelectElement>("select[data-look]").forEach((s) => { s.value = String(l[s.dataset.look!] ?? 0); });
  }

  function render(): void {
    if (!view) return;
    hud(view.me);
    renderBar();
    const me = view.me, other = view.other;
    const w = me.weightG, c = me.carryG ?? 1, speed = me.speed ?? 1;
    const pct = Math.min(100, Math.round((w / c) * 100));
    let html = `<div class="inv-head"><h2>Inventory</h2>
        <div class="inv-weight" title="What you carry and the most you can"><div class="bar"><i style="width:${pct}%" class="${pct > 50 ? "slow" : ""}"></i></div>
          <span>${kg(w)} / ${kg(c)} · ${speed >= 0.995 ? "full speed" : `walking at ${Math.round(speed * 100)}%`}</span></div>
        <button type="button" class="ghost small${half ? " on" : ""}" id="inv-half" aria-pressed="${half}" title="Move half a stack">Half</button>
        <button type="button" class="ghost icon small" id="inv-close" aria-label="Close" title="Close">×</button></div>
      <div class="inv-body${other ? " two" : ""}">
        <section class="inv-me"><div class="doll-wrap">
            <div class="eqs">${EQUIP.slice(0, 3).map(([s, , l]) => cell(me, s, l)).join("")}</div>
            <figure class="doll${styling ? " styling" : ""}"><div id="inv-doll"></div><figcaption id="inv-doll-name"></figcaption>
              <button type="button" class="ghost small doll-style-btn" id="inv-style" aria-pressed="${styling}">${styling ? "Done" : "Style"}</button>
              ${styling ? styleHtml() : ""}</figure>
            <div class="eqs">${EQUIP.slice(3).map(([s, , l]) => cell(me, s, l)).join("")}</div></div>
          <div class="grid">${Array.from({ length: me.slots }, (_, i) => cell(me, i)).join("")}</div></section>`;
    if (other) {
      const st = other.store;
      const lvl = st ? Math.round((st.priceLevel - 1) * 100) : 0;
      html += `<section class="inv-other"><h3>${esc(other.label)}${other.kind === "shop" ? ' <small>drag to buy</small>' : ""}</h3>
          ${st ? `<p class="inv-store"><span class="tag ${esc(st.tier)}">${esc(st.tierLabel)}</span>
            <span class="${lvl < 0 ? "good" : lvl > 0 ? "bad" : ""}">${lvl === 0 ? "usual prices" : `prices ${lvl > 0 ? "+" : ""}${lvl}%`}</span>
            · buys back at ${Math.round(st.buyback * 100)}%${st.deal ? ` · <b class="deal">Deal: ${esc(st.deal.label)} −${Math.round(st.deal.off * 100)}%</b>` : ""}</p>` : ""}
          <div class="grid">${Array.from({ length: other.slots }, (_, i) => cell(other, i)).join("")}</div>
          ${other.kind !== "shop" ? '<button type="button" class="gold small" id="inv-takeall">Take all</button>' : ""}</section>`;
    }
    if (!other && nearby.length) {
      html += `<section class="inv-near"><h3>Nearby</h3>${nearby.map((c) => `<button type="button" class="ghost small" data-open="${c.id}">${esc(c.label)}</button>`).join("")}</section>`;
    }
    html += `</div><div class="inv-drop" data-drop="ground">Drop here to leave it on the ground</div>
      <p class="inv-line" id="inv-line">${esc(view.line ?? "")}</p>`;
    root.innerHTML = html;
    drawDoll(me);
  }

  // The player's character, Kian (kian.ts): one canvas kept across redraws (moved into each new panel, so there is
  // one WebGL context however often the panel is drawn), playing the idle loop while the inventory is open. Until the
  // art has loaded (or if it cannot), the drawn figure dressed in what they wear stands in.
  function drawDoll(me: Inventory): void {
    const box = document.getElementById("inv-doll");
    const who = deps.who?.();
    if (!box || !who) return;
    if (!kianReady) {
      const base: Who = { id: "player:" + who.name.toLowerCase(), role: "ped", mood: "happy", pose: "idle", job: "casual", age: "adult" };
      showFigure(box, { ...base, outfit: outfitOf(me, lookOf(base).skin) }, 200);
      void startKian();
    } else {
      box.replaceChildren(kian!.canvas);
      box.classList.add("kian");
      animate();
    }
    const cap = document.getElementById("inv-doll-name");
    if (cap) cap.innerHTML = `<b>${esc(who.name)}</b><small>Level ${who.level} · ${me.items.filter((i) => i.slot < 0).length}/6 worn</small>`;
  }

  async function send(path: string, body: unknown): Promise<void> {
    try {
      const r = await deps.post<InvView>(path, body);
      // keep the container open across moves into the player's own slots
      if (!r.other && view?.other && path !== "/api/inv/drop") {
        r.other = view.other.id === r.me.id ? null : (await deps.post<InvView>("/api/inv/open", { inv: view.other.id }).catch(() => ({ other: null } as unknown as InvView))).other;
      }
      view = r;
      deps.onCash(r.cash, r.dirtyCash);
      render();
      if (r.line) deps.toast(r.line, "good");
    } catch (err) {
      const line = document.getElementById("inv-line");
      if (line) line.textContent = deps.message(err);
    }
  }

  const invOf = (key: string): Inventory | null => (key === "me" ? view?.me ?? null : view?.other && String(view.other.id) === key ? view.other : null);
  const keyOf = (inv: Inventory): string => (inv.kind === "player" ? "me" : String(inv.id));

  function move(fromInv: string, fromSlot: number, toInv: string, toSlot: number, all = false): void {
    const src = invOf(fromInv)?.items.find((i) => i.slot === fromSlot);
    if (!src) return;
    // off a store's shelf one at a time (each is paid for); otherwise the whole stack, or half of it
    const qty = invOf(fromInv)?.kind === "shop" ? 1 : !all && half && src.qty > 1 ? Math.ceil(src.qty / 2) : src.qty;
    void send("/api/inv/move", { from: { inv: fromInv === "me" ? "me" : Number(fromInv), slot: fromSlot },
      to: { inv: toInv === "me" ? "me" : Number(toInv), slot: toSlot }, qty });
  }

  // Double-click: across to the other side (or on/off when it can be worn)
  function quick(fromInv: string, fromSlot: number): void {
    if (!view) return;
    const src = invOf(fromInv)?.items.find((i) => i.slot === fromSlot);
    if (!src) return;
    const k = kinds.get(src.kind);
    let target: Inventory | null = null, slot: number | null = null;
    if (fromInv === "me" && fromSlot >= 0 && k?.equip) {
      target = view.me;
      slot = EQUIP.find(([, e]) => e === k.equip)![0];
    } else {
      target = fromInv === "me" ? (fromSlot < 0 ? view.me : view.other) : view.me;
      if (!target) return;
      const free = (inv: Inventory): number | null => {
        const same = inv.items.find((i) => i.slot >= 0 && i.kind === src.kind && i.qty < (k?.stackMax ?? 1) && !(inv === invOf(fromInv) && i.slot === fromSlot));
        if (same) return same.slot;
        for (let s = 0; s < inv.slots; s++) if (!inv.items.some((i) => i.slot === s)) return s;
        return null;
      };
      slot = free(target);
    }
    if (target === null || slot === null) {
      const line = document.getElementById("inv-line");
      if (line) line.textContent = "No room for it.";
      return;
    }
    // off a store's shelf: one at a time
    if (invOf(fromInv)?.kind === "shop") {
      void send("/api/inv/move", { from: { inv: Number(fromInv), slot: fromSlot }, to: { inv: "me", slot }, qty: 1 });
      return;
    }
    move(fromInv, fromSlot, keyOf(target), slot, true);
  }

  // ---- dragging (pointer events: mouse, pen and touch alike)
  const dragging = (): boolean => !!drag?.armed;
  let drag: { inv: string; slot: number; el: HTMLElement; ghost: HTMLElement | null; x: number; y: number; id: number; timer: number; armed: boolean } | null = null;
  let lastTap = { at: 0, key: "" };
  let barTap: number | null = null;   // a press on a hotbar slot that has not become a drag (a tap: pick or use)
  const down = (host: HTMLElement) => (e: PointerEvent): void => {
    if (e.button > 0) return;
    const hbSlot = host === bar ? (e.target as HTMLElement).closest<HTMLElement>(".slot") : null;
    if (hbSlot) {
      e.preventDefault();
      barTap = Number(hbSlot.dataset.slot);
    }
    const thing = (e.target as HTMLElement).closest<HTMLElement>(".thing");
    const slot = thing?.parentElement;
    if (!thing || !slot) return;
    e.preventDefault();
    const key = `${slot.dataset.inv}/${slot.dataset.slot}`;
    const now = performance.now();
    if (host === root && now - lastTap.at < 350 && lastTap.key === key) {
      lastTap = { at: 0, key: "" };
      quick(slot.dataset.inv!, Number(slot.dataset.slot));
      return;
    }
    lastTap = { at: now, key };
    drag = { inv: slot.dataset.inv!, slot: Number(slot.dataset.slot), el: thing, ghost: null, x: e.clientX, y: e.clientY, id: e.pointerId, timer: 0,
      armed: e.pointerType === "mouse" };
    // touch: hold a moment before it lifts (so a quick swipe is not a drag)
    if (!drag.armed) drag.timer = window.setTimeout(() => { if (drag) { drag.armed = true; barTap = null; lift(drag.x, drag.y); } }, 180);
    host.setPointerCapture(e.pointerId);
  };
  root.addEventListener("pointerdown", down(root));
  bar.addEventListener("pointerdown", down(bar));
  function lift(x: number, y: number): void {
    if (!drag || drag.ghost) return;
    const g = drag.el.cloneNode(true) as HTMLElement;
    g.classList.add("ghost-thing");
    document.body.appendChild(g);
    drag.ghost = g;
    drag.el.classList.add("lifted");
    place(x, y);
  }
  function place(x: number, y: number): void {
    if (!drag?.ghost) return;
    drag.ghost.style.left = `${x - 26}px`;
    drag.ghost.style.top = `${y - 26}px`;
    document.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
    drag.ghost.hidden = true;
    const under = document.elementFromPoint(x, y)?.closest<HTMLElement>(".slot, .inv-drop");
    drag.ghost.hidden = false;
    under?.classList.add("over");
  }
  const moveTo = (e: PointerEvent): void => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!drag.armed) {
      if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 10) {   // a swipe, not a hold
        barTap = null;
        end();
      }
      return;
    }
    if (!drag.ghost && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 4) {
      barTap = null;
      lift(e.clientX, e.clientY);
    }
    drag.x = e.clientX;
    drag.y = e.clientY;
    place(e.clientX, e.clientY);
  };
  root.addEventListener("pointermove", moveTo);
  bar.addEventListener("pointermove", moveTo);
  function end(): void {
    if (!drag) return;
    window.clearTimeout(drag.timer);
    drag.ghost?.remove();
    drag.el.classList.remove("lifted");
    document.querySelectorAll(".over").forEach((n) => n.classList.remove("over"));
    drag = null;
  }
  const up = (e: PointerEvent): void => {
    if (barTap !== null && !drag?.ghost) {
      const i = barTap;
      barTap = null;
      end();
      pick(i);
      return;
    }
    barTap = null;
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag;
    const lifted = !!d.ghost;
    if (d.ghost) d.ghost.hidden = true;
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>(".slot, .inv-drop");
    end();
    if (!lifted || !under) return;
    if (under.classList.contains("inv-drop")) {
      if (d.inv !== "me") return;
      const src = view?.me.items.find((i) => i.slot === d.slot);
      void send("/api/inv/drop", { slot: d.slot, qty: half && src && src.qty > 1 ? Math.ceil(src.qty / 2) : src?.qty });
      return;
    }
    const toInv = under.dataset.inv!, toSlot = Number(under.dataset.slot);
    if (toInv === d.inv && toSlot === d.slot) return;
    move(d.inv, d.slot, toInv, toSlot);
  };
  root.addEventListener("pointerup", up);
  bar.addEventListener("pointerup", up);
  root.addEventListener("pointercancel", end);
  bar.addEventListener("pointercancel", () => {
    barTap = null;
    end();
  });
  // the wheel over the bar steps through it (over the map the wheel still zooms)
  bar.addEventListener("wheel", (e) => {
    if (!view) return;
    e.preventDefault();
    const n = Math.min(barSize(), view.me.slots);
    if (n < 1) return;
    picked = (picked + (e.deltaY > 0 ? 1 : -1) + n) % n;
    try {
      localStorage.setItem("openwar.hotbar", String(picked));
    } catch {
      // not remembered
    }
    renderBar();
    showName();
  }, { passive: false });

  root.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    if (t.closest("#inv-close")) close();
    else if (t.closest("#inv-half")) {
      half = !half;
      render();
    } else if (t.closest("#inv-takeall") && view?.other) void send("/api/inv/take", { inv: view.other.id });
    else if (t.closest("[data-open]")) void open({ inv: Number(t.closest<HTMLElement>("[data-open]")!.dataset.open) });
    else if (t.closest("#inv-style")) {
      styling = !styling;
      render();
    } else if (t.closest("[data-preset]")) {
      const name = t.closest<HTMLElement>("[data-preset]")!.dataset.preset!;
      setLook(name ? cleanLook(PRESETS[name]) : randomLook());
    }
  });
  root.addEventListener("change", (e) => {
    const s = (e.target as HTMLElement).closest<HTMLSelectElement>("select[data-look]");
    if (s) setLook({ ...current(), [s.dataset.look!]: Number(s.value) });
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && !root.hidden) close();
    // 1-9 pick a hotbar slot (the picked one again: use it); not while typing or with a dialog up
    const t = e.target as HTMLElement | null;
    if (!view || bar.hidden || e.ctrlKey || e.metaKey || e.altKey || !/^[1-9]$/.test(e.key)) return;
    if (t && (t.closest("input, textarea, select, [contenteditable]") || document.querySelector("dialog[open]"))) return;
    const i = Number(e.key) - 1;
    if (i >= barSize()) return;
    e.preventDefault();
    pick(i);
  });
  phone.addEventListener("change", () => renderBar());

  function close(): void {
    root.hidden = true;
    end();
  }

  async function open(target?: { inv?: number; venue?: number }): Promise<void> {
    await loadKinds();
    try {
      view = target ? await deps.post<InvView>("/api/inv/open", target) : await deps.post<InvView>("/api/inv/me", {});
      nearby = target ? [] : (await deps.post<{ containers: Array<{ id: number; label: string }> }>("/api/inv/near", {}).catch(() => ({ containers: [] }))).containers;
    } catch (err) {
      deps.toast(deps.message(err), true);
      return;
    }
    deps.onCash(view.cash, view.dirtyCash);
    render();
    root.hidden = false;
  }
  // the map's badge and the hotbar, without opening anything
  async function peek(): Promise<void> {
    try {
      const r = await deps.post<InvView>("/api/inv/me", {});
      await loadKinds();
      if (root.hidden || !view) view = r;
      else view = { ...r, other: view.other };
      hud(r.me);
      renderBar();
    } catch {
      // an older server, or not signed in
    }
  }
  // energy runs down: look again now and then (cheap: one small request)
  window.setInterval(() => {
    if (view && root.hidden && !document.hidden) void peek();
  }, 60000);
  function hide(): void {
    view = null;
    bar.hidden = true;
    close();
  }
  return { open, close, peek, hide };
}
