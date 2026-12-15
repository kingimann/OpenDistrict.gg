// Inside a property (server 080): a pop-up with the property's room in 2.5D, the same window as a place's (visit.ts).
// Anyone can look inside (a viewing before buying, or someone's home as its owner keeps it); the owner furnishes it:
// Customize opens the catalog (buy a piece, tap the floor to place it), tap a piece to turn, move or sell it back,
// and paint the walls and the floor. A property for sale is shown empty; one owned but never furnished shows staged furniture to viewers. Every change is
// the server's (POST /api/empire/decor), which checks the owner, the room's size and the money.
import { openScene, ft, line, P, shade, wallWindow, wallRect, wallText, type Room, type Thing, type Scene } from "./interior.js";
import { furniturePiece, roomLamps } from "./rooms.js";
import { visitStyles, leave as leavePlace } from "./visit.js";
import type { KianLook } from "./kian.js";

export interface HomeHooks {
  post<T>(path: string, body: unknown): Promise<T>;
  key(): string;
  look(): KianLook;
  message(err: unknown): string;
  onMoney(cash: number, bank: number): void;
  onBuy(): void;   // "Buy": back to the property's card, where it is bought
}
interface Item { k: string; x: number; y: number; r: number }
interface Kind { code: string; label: string; price: number; w: number; d: number; room: string }
interface Decor {
  property: number; name: string; category: string; mine: boolean; owned: boolean; owner: string | null; value: number; income: number;
  area: number; levels: number; w: number; d: number; furnished: boolean; wall: string; floor: string; items: Item[];
  walls: string[]; floors: string[]; paintCost: number; refund: number; maxItems: number; catalog: Kind[]; cash: number; bank: number;
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number): string => "$" + Math.floor(n).toLocaleString("en-US");
const FLOOR: Record<string, [string, string]> = {
  oak: ["#c8a47a", "#bc9a70"], walnut: ["#7a5638", "#704e32"], tile: ["#ecebe6", "#d8d6d0"], marble: ["#efede8", "#e2ded6"],
  carpet: ["#8a98a6", "#84929f"], concrete: ["#a9a9a5", "#a1a19d"],
};
const FLOOR_LABEL: Record<string, string> = { oak: "Oak boards", walnut: "Walnut boards", tile: "Tiles", marble: "Marble", carpet: "Carpet", concrete: "Concrete" };
const HOME = new Set(["house", "apartment", "hotel"]);

// Show-home furniture for a property nobody has furnished, laid out by the room's size (fractions of w and d).
function staged(cat: string, w: number, d: number): Item[] {
  const at = (k: string, fx: number, fy: number, r = 0): Item => ({ k, x: Math.round(fx * w * 10) / 10, y: Math.round(fy * d * 10) / 10, r });
  if (HOME.has(cat)) return [at("rug", 0.12, 0.42), at("sofa", 0.16, 0.36), at("coffee_table", 0.2, 0.55), at("tv", 0.2, 0.78), at("armchair", 0.05, 0.5),
    at("bed", 0.62, 0.08), at("wardrobe", 0.9, 0.4, 1), at("dining_table", 0.55, 0.6), at("chair", 0.58, 0.52), at("chair", 0.7, 0.52),
    at("kitchen", 0.08, 0.06), at("fridge", 0.32, 0.06), at("plant", 0.45, 0.06), at("lamp", 0.04, 0.32), at("bookshelf", 0.45, 0.85)];
  if (cat === "office") return [at("desk", 0.15, 0.3), at("office_chair", 0.22, 0.42), at("desk", 0.5, 0.3), at("office_chair", 0.57, 0.42),
    at("bookshelf", 0.1, 0.06), at("bookshelf", 0.4, 0.06), at("plant", 0.85, 0.08), at("desk", 0.15, 0.65), at("office_chair", 0.22, 0.77)];
  if (cat === "retail") return [at("counter", 0.6, 0.65), at("shelves", 0.08, 0.06), at("shelves", 0.4, 0.06), at("shelves", 0.08, 0.45), at("plant", 0.9, 0.1)];
  if (cat === "restaurant") return [at("kitchen", 0.08, 0.06), at("stove", 0.3, 0.06), at("fridge", 0.42, 0.06),
    at("dining_table", 0.15, 0.45), at("chair", 0.18, 0.37), at("chair", 0.3, 0.37), at("dining_table", 0.55, 0.45), at("chair", 0.58, 0.37), at("chair", 0.7, 0.37), at("plant", 0.9, 0.1)];
  if (cat === "warehouse" || cat === "factory") return [at("crates", 0.1, 0.1), at("crates", 0.3, 0.1), at("shelves", 0.6, 0.06), at("shelves", 0.6, 0.4), at("crates", 0.15, 0.55)];
  return [];   // vacant: bare
}

let open: { scene: Scene; box: HTMLElement; keys: (e: KeyboardEvent) => void } | null = null;
export function leaveHome(): void {
  if (!open) return;
  open.scene.close(); open.box.remove(); document.removeEventListener("keydown", open.keys); open = null;
}

export async function enterHome(id: number, h: HomeHooks): Promise<void> {
  leaveHome(); leavePlace(); visitStyles();
  let dec: Decor;
  try { dec = await h.post<Decor>("/api/empire/decor", { property: id, action: "view" }); } catch (err) { window.alert?.(h.message(err)); return; }
  const box = document.createElement("div");
  box.id = "visit";
  box.innerHTML = `<div class="vi-box" role="dialog" aria-label="${esc(dec.name)}">
    <div class="vi-head"><div class="vi-title"><b id="hm-name"></b><small id="hm-sub"></small></div>
      <span class="vi-money" id="hm-acts"></span>
      <button type="button" class="vi-x" id="hm-leave" aria-label="Leave" title="Leave">×</button></div>
    <div class="vi-stage" id="vi-stage"><div class="hm-banner" id="hm-banner" hidden></div></div>
    <div class="vi-sheet" id="vi-sheet" hidden></div>
  </div>`;
  document.body.appendChild(box);
  injectHomeStyles();
  const stage = box.querySelector<HTMLElement>("#vi-stage")!, sheet = box.querySelector<HTMLElement>("#vi-sheet")!, banner = box.querySelector<HTMLElement>("#hm-banner")!;
  let editing = false, placing: { kind: Kind; r: number } | null = null, moving: { i: number; r: number } | null = null;
  const kindOf = (code: string): Kind | undefined => dec.catalog.find((k) => k.code === code);

  function header(): void {
    box.querySelector("#hm-name")!.textContent = dec.name;
    box.querySelector("#hm-sub")!.textContent = dec.mine ? (editing ? "Customizing · tap a piece to move or sell it" : "Your property · tap the floor to walk")
      : dec.owned ? `${dec.owner ?? "Someone"}'s · a look inside` : `For sale · ${money(dec.value)} · a viewing`;
    box.querySelector("#hm-acts")!.innerHTML = dec.mine
      ? `<span>Cash <b>${money(dec.cash)}</b></span>${editing ? `<button type="button" class="hm-btn" id="hm-add">Add furniture</button>` : ""}<button type="button" class="hm-btn ${editing ? "on" : ""}" id="hm-edit">${editing ? "Done" : "Customize"}</button>`
      : !dec.owned ? `<button type="button" class="hm-btn gold" id="hm-buy">Buy · ${money(dec.value)}</button>` : "";
    box.querySelector("#hm-edit")?.addEventListener("click", () => { editing = !editing; placing = null; moving = null; banner.hidden = true; if (editing) catalog(); else sheet.hidden = true; rebuild(); });
    box.querySelector("#hm-add")?.addEventListener("click", () => { placing = null; moving = null; banner.hidden = true; catalog(); });
    box.querySelector("#hm-buy")?.addEventListener("click", () => { leaveHome(); h.onBuy(); });
  }

  // ---- the room
  function room(): Room {
    // for sale: an empty place to picture your own things in (owner, 2026-12-15); someone's never-furnished place: staged
    const items = !dec.owned ? [] : dec.furnished || dec.mine ? dec.items : staged(dec.category, dec.w, dec.d);
    const things: Thing[] = items.flatMap((it, i) => { const k = kindOf(it.k); return k ? furniturePiece(it.k, it.x, it.y, it.r, i, k.w, k.d, editing && dec.mine, k.label) : []; });
    things.push(...roomLamps([[dec.w * 0.3, dec.d * 0.4], [dec.w * 0.7, dec.d * 0.4]], "#2a2a2a"));
    const [f0, f1] = FLOOR[dec.floor] ?? FLOOR.oak!;
    const work = !HOME.has(dec.category);
    return {
      name: dec.name, kind: "home", w: dec.w, d: dec.d, wallH: 3,
      floor: [f0, f1], wall: dec.wall, wallLow: shade(dec.wall, -0.18), trim: work ? "#9aa4ae" : "#c9a84a",
      things, staff: [], visitors: [], door: [dec.w / 2, dec.d],
      floorArt: (ctx) => {
        // boards, tiles or carpet, as the floor is
        if (dec.floor === "oak" || dec.floor === "walnut") for (let y = 0.5; y < dec.d; y += 0.5) line(ctx, [P(0, y), P(dec.w, y)], shade(f0, -0.12), 0.8);
        if (dec.floor === "tile" || dec.floor === "marble") for (let k = 1; k < Math.max(dec.w, dec.d); k++) { line(ctx, [P(k, 0), P(k, dec.d)], shade(f0, -0.1), 0.6); line(ctx, [P(0, k), P(dec.w, k)], shade(f0, -0.1), 0.6); }
        if (editing && dec.mine) for (let k = 1; k < Math.max(dec.w, dec.d); k++) { line(ctx, [P(k, 0), P(k, dec.d)], "rgba(201,168,74,.25)", 0.6); line(ctx, [P(0, k), P(dec.w, k)], "rgba(201,168,74,.25)", 0.6); }
        ft(ctx, dec.w / 2 - 0.7, dec.d - 0.5, dec.w / 2 + 0.7, dec.d, 0.002, "#5a4636");   // the door mat
      },
      walls: (ctx) => {
        for (let u = 1.2; u < dec.w - 1.4; u += 3.2) wallWindow(ctx, "back", u, 1.0, 1.6, 1.5);
        for (let u = 1.4; u < dec.d - 1.4; u += 3.4) wallWindow(ctx, "left", u, 1.0, 1.6, 1.5);
        if (!dec.owned) { wallRect(ctx, "back", dec.w - 2.6, 2.1, 2.2, 0.6, "#c0392b", "#8a2a1c"); wallText(ctx, "back", dec.w - 1.5, 2.4, "FOR SALE", 0.24, "#ffffff"); }
      },
    };
  }
  let scene: Scene = openScene(stage, room(), hooks());
  function hooks() {
    return {
      look: h.look(),
      onUse: (code: string, t: Thing) => { if (code === "decor" && t.ref !== undefined) piece(t.ref); },
      onTalk: () => undefined,
      onLeave: () => leaveHome(),
      floorOnly: (): boolean => !!(placing || moving),
      onFloor: (x: number, y: number): boolean => {
        if (placing) { const k = placing.kind, r = placing.r; void change({ action: "place", kind: k.code, x: x - (r ? k.d : k.w) / 2, y: y - (r ? k.w : k.d) / 2, r }); return true; }
        if (moving) { const it = dec.items[moving.i]!, k = kindOf(it.k)!, r = moving.r; void change({ action: "move", i: moving.i, x: x - (r ? k.d : k.w) / 2, y: y - (r ? k.w : k.d) / 2, r }); return true; }
        return false;
      },
    };
  }
  function rebuild(): void {
    const at = scene.where();
    scene.close();
    const r = room();
    r.start = [at.x, at.y];
    scene = openScene(stage, r, hooks());
    if (open) open.scene = scene;
    header();
  }
  async function change(body: Record<string, unknown>): Promise<void> {
    try {
      dec = await h.post<Decor>("/api/empire/decor", { property: id, ...body, key: h.key() });
      h.onMoney(dec.cash, dec.bank);
      if (body.action === "place") scene.say?.("Looks good there.");
      placing = null; moving = null; banner.hidden = true;
      rebuild();
      if (body.action === "paint") paint();
    } catch (err) {
      say(h.message(err), true);
    }
  }
  function say(t: string, bad = false): void { banner.hidden = false; banner.textContent = t; banner.className = "hm-banner" + (bad ? " bad" : ""); }

  // ---- Customize: the catalog, a piece, the paint
  function showSheet(html: string): void {
    sheet.classList.add("wide");
    sheet.innerHTML = `<button type="button" class="vi-x small" data-close aria-label="Close">×</button>${html}`;
    sheet.hidden = false;
    sheet.querySelector("[data-close]")!.addEventListener("click", () => { sheet.hidden = true; });
  }
  const tabs = (on: string): string => `<div class="vi-tabs"><button type="button" data-tab="cat" class="${on === "cat" ? "on" : ""}">Furniture</button><button type="button" data-tab="paint" class="${on === "paint" ? "on" : ""}">Walls &amp; floor</button></div>`;
  const bindTabs = (): void => sheet.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.addEventListener("click", () => (b.dataset.tab === "paint" ? paint() : catalog())));
  function catalog(): void {
    const work = !HOME.has(dec.category);
    const list = dec.catalog.filter((k) => k.room === "any" || (work ? k.room === "work" : k.room === "home"));
    showSheet(`<h4>Customize</h4>${tabs("cat")}<p class="vi-line">${dec.items.length} of ${dec.maxItems} pieces. Pick one, then tap the floor where it goes. Sold back for ${Math.round(dec.refund * 100)}% of its price.</p>
      <div class="vi-shelf">${list.map((k) => `<div class="vi-item"><span class="vi-ico hm-ico">${miniIcon(k.code)}</span><span class="vi-info"><b>${esc(k.label)}</b><small>${k.w} × ${k.d} m</small></span>
        <span class="vi-foot"><span class="vi-price">${money(k.price)}</span><span class="vi-qty"><button type="button" class="add" data-pick="${k.code}" ${dec.cash + dec.bank < k.price ? "disabled" : ""}>Place</button></span></span></div>`).join("")}</div>`);
    bindTabs();
    sheet.querySelectorAll<HTMLElement>("[data-pick]").forEach((b) => b.addEventListener("click", () => {
      placing = { kind: kindOf(b.dataset.pick!)!, r: 0 }; moving = null; sheet.hidden = true;
      placeBanner();
    }));
  }
  function placeBanner(): void {
    const what = placing ? `your ${placing.kind.label.toLowerCase()}` : "it";
    banner.hidden = false; banner.className = "hm-banner";
    banner.innerHTML = `Tap the floor to put ${esc(what)} there <button type="button" data-rot>Turn</button><button type="button" data-cancel>Cancel</button>`;
    banner.querySelector("[data-rot]")!.addEventListener("click", () => { if (placing) placing.r = 1 - placing.r; if (moving) moving.r = 1 - moving.r; });
    banner.querySelector("[data-cancel]")!.addEventListener("click", () => { placing = null; moving = null; banner.hidden = true; });
  }
  function piece(i: number): void {
    const it = dec.items[i], k = it ? kindOf(it.k) : undefined;
    if (!it || !k) return;
    showSheet(`<h4>${esc(k.label)}</h4><p class="vi-line">Turn it, move it somewhere else, or sell it back for ${money(Math.floor(k.price * dec.refund))}.</p>
      <div class="vi-acts"><button type="button" data-a="turn">Turn</button><button type="button" data-a="move">Move</button><button type="button" data-a="sell">Sell back</button></div>`);
    sheet.querySelectorAll<HTMLElement>("[data-a]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.a;
      if (a === "turn") { sheet.hidden = true; void change({ action: "move", i, x: it.x, y: it.y, r: 1 - it.r }); }
      if (a === "move") { sheet.hidden = true; moving = { i, r: it.r }; placing = null; placeBanner(); }
      if (a === "sell") { sheet.hidden = true; void change({ action: "remove", i }); }
    }));
  }
  function paint(): void {
    showSheet(`<h4>Customize</h4>${tabs("paint")}<p class="vi-line">Each change costs ${money(dec.paintCost)}.</p>
      <h5>Walls</h5><div class="hm-swatches">${dec.walls.map((c) => `<button type="button" data-wall="${c}" class="${c === dec.wall ? "on" : ""}" style="background:${c}" aria-label="Wall colour ${c}"></button>`).join("")}</div>
      <h5>Floor</h5><div class="hm-floors">${dec.floors.map((f) => `<button type="button" data-floor="${f}" class="${f === dec.floor ? "on" : ""}"><i style="background:linear-gradient(135deg, ${FLOOR[f]![0]} 50%, ${FLOOR[f]![1]} 50%)"></i>${FLOOR_LABEL[f] ?? f}</button>`).join("")}</div>`);
    bindTabs();
    sheet.querySelectorAll<HTMLElement>("[data-wall]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.wall !== dec.wall) void change({ action: "paint", wall: b.dataset.wall }); }));
    sheet.querySelectorAll<HTMLElement>("[data-floor]").forEach((b) => b.addEventListener("click", () => { if (b.dataset.floor !== dec.floor) void change({ action: "paint", floor: b.dataset.floor }); }));
  }

  const keys = (e: KeyboardEvent): void => {
    if (e.key !== "Escape") return;
    if (placing || moving) { placing = null; moving = null; banner.hidden = true; }
    else if (!sheet.hidden) sheet.hidden = true;
    else leaveHome();
  };
  document.addEventListener("keydown", keys);
  open = { scene, box, keys };
  box.querySelector("#hm-leave")!.addEventListener("click", () => leaveHome());
  box.addEventListener("pointerdown", (e) => { if (e.target === box) leaveHome(); });
  header();
  if (!dec.mine) window.setTimeout(() => scene.say(dec.owned ? "Nice place." : "Let's have a look round."), 500);
  else if (!dec.items.length) say("An empty room. Press Customize to furnish it.");
}

// small drawings of the furniture, for the catalog
function miniIcon(code: string): string {
  const P_: Record<string, string> = {
    sofa: "M3 11h18v6H3zM5 8h14v3H5zM3 17v2M21 17v2", armchair: "M6 10h12v7H6zM7 7h10v3H7zM6 17v2M18 17v2", coffee_table: "M3 11h18v2H3zM5 13v5M19 13v5",
    tv: "M3 5h18v11H3zM8 20h8M12 16v4", rug: "M3 7h18v10H3zM6 10h12v4H6z", bed: "M3 12h18v6H3zM3 8h6v4H3zM3 18v2M21 18v2", wardrobe: "M5 3h14v18H5zM12 3v18M10 11v2M14 11v2",
    dresser: "M4 5h16v14H4zM4 10h16M4 15h16M11 7.5h2M11 12.5h2M11 17h2", dining_table: "M2 10h20v2H2zM5 12v7M19 12v7", chair: "M7 3v18M7 12h10v9M7 12V3", fridge: "M6 2h12v20H6zM6 9h12M9 5v2M9 12v3",
    stove: "M4 7h16v13H4zM4 11h16M8 4.5a1 1 0 1 0 0 .01M16 4.5a1 1 0 1 0 0 .01", kitchen: "M2 9h20v3H2zM3 12h18v8H3zM12 12v8", bookshelf: "M5 3h14v18H5zM5 9h14M5 15h14M8 4v4M10 4v4M13 10v4",
    desk: "M2 9h20v2H2zM4 11v9M20 11v9M14 11h6v4h-6z", office_chair: "M8 3h8v8H8zM6 13h12M12 13v5M8 21l4-3 4 3", plant: "M8 15h8l-1 6H9zM12 15V9M12 9c-4 0-5-3-5-5 3 0 5 2 5 5zM12 11c3 0 5-2 5-4-3 0-5 1-5 4z",
    lamp: "M8 3h8l2 6H6zM12 9v11M8 21h8", treadmill: "M3 16h16l2 3H5zM16 16l2-12h2", safe: "M4 4h16v16H4zM12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0 -6 0M17 8v8",
    pool_table: "M2 7h20v10H2zM5 10h14v4H5zM6 17v3M18 17v3", counter: "M2 9h20v3H2zM3 12h18v8H3zM15 6h4v3h-4z", shelves: "M3 3h18v18H3zM3 9h18M3 15h18", crates: "M3 12h8v8H3zM13 12h8v8h-8zM8 4h8v8H8z",
  };
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${P_[code] ?? "M4 4h16v16H4z"}"/></svg>`;
}

let homeStyled = false;
function injectHomeStyles(): void {
  if (homeStyled) return;
  homeStyled = true;
  const st = document.createElement("style");
  st.textContent = `
#visit .hm-btn { height: 32px; padding: 0 14px; border-radius: 9px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08); color: #f2ead8; font-weight: 700; cursor: pointer; margin-left: 8px; }
#visit .hm-btn.on, #visit .hm-btn.gold { background: linear-gradient(#d9b85a, #b8952f); color: #1a1408; border-color: #e2c46c; }
#visit .hm-banner { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); z-index: 3; padding: 8px 12px; border-radius: 12px; background: rgba(14,16,20,.92); border: 1px solid #c9a84a;
  color: #f2ead8; font-size: 13px; display: flex; gap: 8px; align-items: center; white-space: nowrap; }
#visit .hm-banner[hidden] { display: none; }
#visit .hm-banner.bad { border-color: #d04a3a; color: #ffb8a8; }
#visit .hm-banner button { height: 28px; padding: 0 10px; border-radius: 8px; border: 1px solid rgba(255,255,255,.2); background: rgba(255,255,255,.1); color: #f2ead8; cursor: pointer; }
#visit .hm-swatches { display: flex; flex-wrap: wrap; gap: 8px; } #visit .hm-swatches button { width: 40px; height: 40px; border-radius: 10px; border: 2px solid rgba(255,255,255,.2); cursor: pointer; }
#visit .hm-swatches button.on, #visit .hm-floors button.on { border-color: #e8cf7a; box-shadow: 0 0 0 2px rgba(232,207,122,.35); }
#visit .hm-floors { display: grid; grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 8px; }
#visit .hm-floors button { display: flex; gap: 8px; align-items: center; padding: 6px 10px; border-radius: 10px; border: 2px solid rgba(255,255,255,.15); background: rgba(255,255,255,.06); color: #f2ead8; cursor: pointer; font-size: 13px; }
#visit .hm-floors i { width: 26px; height: 26px; border-radius: 6px; flex: none; }
`;
  document.head.appendChild(st);
}
