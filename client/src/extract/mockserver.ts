// The zombie test zone's own inventory (owner, 2026-12-16: "for zombie test i want the same inventory as the others but
// dont share it"): the game's inventory (inventory.ts: the grid, hotbar, figure, drag and drop, the hands slot) over a
// copy kept in the page instead of the server. Every request the inventory makes (/api/inv/...) and every zombie run
// request (088) is answered here, so the test zone plays exactly like a real run; nothing reaches the account and it
// starts afresh each time. It starts with everything: the pistol in hand, ammo, medicine, every weapon, lots of cash.
import type { InvView, Inventory, InvItem, ItemKind } from "../generated/messages.js";
import { setupInventory, iconSvg } from "../inventory.js";
import type { RaidServer, RaidStart, RaidEnd, ShopGood } from "./game.js";
import { toast } from "./raidserver.js";
import { loadCatalog, rollPiece as rollCatalogPiece, wornPieces } from "../npclooks.js";

interface Kind extends ItemKind { w: number; h: number }
interface Box { id: number; label: string; kind: "player" | "raid" | "ground"; items: InvItem[]; cols: number; rows: number }

const POCKETS = { offset: 0, cols: 6, rows: 3 }, PACK = { offset: 500, cols: 6, rows: 4 };   // (096: pockets 6×3; a bag starts at 500, as the server numbers it)
const SHOP: Array<[string, number, number]> = [["brass_knuckles", 150, 1], ["baseball_bat", 400, 1], ["pipe", 650, 1], ["pistol", 500, 1], ["ammo_9mm", 40, 24],
  ["bandage", 60, 1], ["first_aid", 180, 1], ["energy_bar", 40, 1], ["water", 20, 1]];
// (094) the pack's parts, medicine and contraband, by stash
const PARTS: Record<string, string[]> = {"desk": ["computer_cpu", "computer_graphics_card", "computer_motherboard", "computer_ram", "computer_ssd", "computer_hard_drive", "computer_m2_ssd", "computer_power_supply", "computer_heatsink", "computer_cooling_fan", "computer_ethernet_cable", "computer_usb_drive", "computer_keyboard", "computer_mouse", "computer_monitor"], "cabinet": ["computer_cpu", "computer_graphics_card", "computer_motherboard", "computer_ram", "computer_ssd", "computer_hard_drive", "drugs_painkillers", "drugs_antibiotics", "drugs_ointment", "drugs_medicine_jar", "drugs_sleeping_tablets", "drugs_cough_syrup", "drugs_medicine_vial"], "safe": ["computer_cpu", "computer_graphics_card", "drugs_cannabis_flower", "drugs_hashish", "drugs_foil_packet", "drugs_white_powder", "drugs_blue_crystals"], "shelf": ["computer_motherboard", "computer_hard_drive", "computer_power_supply", "computer_heatsink", "computer_cooling_fan", "computer_ethernet_cable", "computer_keyboard", "car_tire", "car_radiator", "car_alternator", "car_starter_motor", "car_disc_brake", "car_coilover", "car_headlamp", "car_oil_filter", "car_muffler"], "locker": ["computer_ram", "computer_m2_ssd", "computer_usb_drive", "drugs_painkillers", "drugs_antibiotics", "drugs_ointment", "drugs_medicine_jar", "drugs_sleeping_tablets", "drugs_inhaler", "drugs_cannabis_leaf", "drugs_cannabis_flower"], "bag": ["computer_ssd", "computer_m2_ssd", "computer_usb_drive", "computer_mouse", "drugs_painkillers", "drugs_antibiotics", "drugs_ointment", "drugs_sleeping_tablets", "drugs_cough_syrup", "drugs_inhaler", "drugs_cannabis_leaf", "drugs_cannabis_flower", "drugs_hashish", "drugs_mushrooms", "drugs_pressed_tablet"], "crate": ["computer_power_supply", "computer_heatsink", "computer_cooling_fan", "computer_ethernet_cable", "car_tire", "car_radiator", "car_alternator", "car_starter_motor", "car_disc_brake", "car_coilover", "car_headlamp", "car_oil_filter", "car_muffler", "car_fuel_can"], "toolbox": ["computer_ethernet_cable", "car_oil_filter", "car_fuel_can"], "zombie": ["computer_usb_drive", "drugs_painkillers", "drugs_inhaler", "drugs_cannabis_leaf"], "car": ["car_tire", "car_alternator", "car_starter_motor", "car_steering_wheel", "car_headlamp", "car_oil_filter", "car_fuel_can"]};
const CLOTHES: Record<string, number> = { locker: 0.45, bag: 0.4, cabinet: 0.35, car: 0.3, shelf: 0.25, desk: 0.15, crate: 0.12, zombie: 0.12 };
const LOOT: Record<string, string[]> = {
  crate: ["copper_wire", "spark_plugs", "duct_tape", "work_gloves", "power_drill", "ammo_9mm"], toolbox: ["wrench_set", "screwdriver", "duct_tape", "angle_grinder"],
  locker: ["watch", "headphones", "cash_envelope", "bandage", "ammo_9mm", "keycard"], bag: ["wallet", "cash_envelope", "bandage", "energy_bar", "ammo_9mm"],
  safe: ["gold_bar", "necklace", "cash_bundle", "diamond_ring", "pistol", "first_aid"], car: ["wallet", "sunglasses", "car_battery", "ammo_9mm", "first_aid"],
  shelf: ["copper_wire", "power_drill", "wrench_set", "spark_plugs"], desk: ["laptop", "wallet", "headphones", "keycard"], cabinet: ["cash_envelope", "keycard", "first_aid"],
  zombie: ["wallet", "watch", "ammo_9mm", "bandage", "work_gloves"],
};

// A piece of clothing as the server rolls one (091's wardrobe_items and wardrobe_rarity, for a page that plays without
// it: a guest's run): a hat, top, trousers or shoes, weighted common 60 / uncommon 25 / rare 10 / very rare 3. From the
// wardrobe's catalogue (npclooks.ts rollPiece: a real art ID, so it dresses you when worn); these stand-ins only when
// the catalogue could not be loaded.
const ROLL_SLOTS = ["hat", "top", "legs", "shoes"] as const, ROLL_WEIGHT = [60, 25, 10, 3];
const ROLL_STYLES: Record<(typeof ROLL_SLOTS)[number], string[]> = {
  hat: ["Beanie", "Bucket", "Cap", "Visor"], top: ["Bomber", "Denim", "Fleece", "Varsity"],
  legs: ["Cargo", "Chino", "Denim", "Track"], shoes: ["Canvas", "Court", "Runner", "Work"],
};
function rollPiece(): { id: string; slot: string; name: string; rarity: number } {
  const slot = ROLL_SLOTS[Math.floor(Math.random() * ROLL_SLOTS.length)]!, styles = ROLL_STYLES[slot];
  const style = styles[Math.floor(Math.random() * styles.length)]!;
  let r = Math.random() * ROLL_WEIGHT.reduce((a, b) => a + b, 0), rarity = 0;
  while (rarity < ROLL_WEIGHT.length - 1 && (r -= ROLL_WEIGHT[rarity]!) > 0) rarity++;
  return { id: `guest-${slot}-${style.toLowerCase()}`, slot, name: style, rarity };
}
// opts.practice (the test zone, the default): everything unlocked, $99,999. Otherwise a guest's run (owner: "make the
// inventory the same everywhere"): the same inventory as signed in, starting dressed with a backpack, a little first
// aid and no cash; mode "raid" for extraction (a clock, nothing kept at the end), "waves" for zombie mode.
export async function mockRaidServer(name: string, opts: { practice?: boolean; mode?: "waves" | "raid" } = {}): Promise<RaidServer> {
  const practice = opts.practice ?? true, mode = opts.mode ?? "waves";
  const kinds: Kind[] = await (await fetch(new URL("data/item-kinds.json", document.baseURI).href)).json() as Kind[];
  const K = new Map(kinds.map((k) => [k.code, k]));
  await loadCatalog();
  let nextId = 10, cash = practice ? 99999 : 0, shown: number | null = null, view: InvView | null = null, ending = false;
  const me: Box = { id: 1, label: "You", kind: "player", items: [], cols: 6, rows: 5 };
  // the ground where you stand (thrown things that missed, things dropped): one container for the run, as the server's
  const groundBox: Box = { id: 2, label: "On the ground", kind: "ground", items: [], cols: 6, rows: 2 };
  const boxes = new Map<number, Box>([[1, me], [2, groundBox]]);
  const dims = (code: string): [number, number] => { const k = K.get(code); return [k?.w ?? 1, k?.h ?? 1]; };
  const item = (slot: number, kind: string, qty = 1): InvItem => { const [w, h] = dims(kind); return { slot, kind, qty, price: null, w, h, rot: false, cond: 100, look: null, name: null, rarity: null }; };
  // where a thing fits in the player's grid (the pockets, then the backpack), or in a container (one cell each)
  const sectionOf = (slot: number): typeof POCKETS | null => (slot >= POCKETS.offset && slot < POCKETS.offset + POCKETS.cols * POCKETS.rows ? POCKETS : slot >= PACK.offset && slot < PACK.offset + PACK.cols * PACK.rows ? PACK : null);
  function fits(b: Box, slot: number, w: number, h: number, ignore?: InvItem): boolean {
    if (b.kind !== "player") return slot >= 0 && slot < b.cols * b.rows && !b.items.some((i) => i !== ignore && i.slot === slot);
    const sec = sectionOf(slot);
    if (!sec) return false;
    const c = (slot - sec.offset) % sec.cols, r = Math.floor((slot - sec.offset) / sec.cols);
    if (c + w > sec.cols || r + h > sec.rows) return false;
    return !b.items.some((i) => {
      if (i === ignore || i.slot < 0 || sectionOf(i.slot) !== sec) return false;
      const oc = (i.slot - sec.offset) % sec.cols, or = Math.floor((i.slot - sec.offset) / sec.cols);
      return c < oc + i.w && oc < c + w && r < or + i.h && or < r + h;
    });
  }
  function freeSlot(b: Box, w: number, h: number): number | null {
    if (b.kind === "player") { for (const sec of [POCKETS, PACK]) for (let s = sec.offset; s < sec.offset + sec.cols * sec.rows; s++) if (fits(b, s, w, h)) return s; return null; }
    for (let s = 0; s < b.cols * b.rows; s++) if (fits(b, s, w, h)) return s;
    return null;
  }
  // into the player's pockets: onto stacks first, then free places; false when there is no room
  function give(code: string, n: number, meta?: { raid?: boolean }): boolean {
    const k = K.get(code); if (!k) return false;
    while (n > 0) {
      const st = me.items.find((i) => i.kind === code && i.slot >= 0 && i.qty < k.stackMax && !(meta?.raid));
      if (st) { const m = Math.min(n, k.stackMax - st.qty); st.qty += m; n -= m; continue; }
      const [w, h] = dims(code), s = freeSlot(me, w, h);
      if (s === null) return false;
      const m = Math.min(n, k.stackMax); me.items.push(item(s, code, m)); n -= m;
    }
    return true;
  }
  // the start: dressed, a large backpack, the pistol in hand, every weapon, ammo and medicine
  if (practice) {
    me.items.push(item(-2, "hoodie"), item(-3, "jeans"), item(-4, "sneakers"), item(-5, "large_backpack"), item(-6, "pistol"), item(-7, "baseball_bat"));   // (the bat as the secondary: X swaps)
    give("soda", 6);   // (first in the hotbar: something to throw, C)
    give("ammo_9mm", 300); give("bandage", 5); give("first_aid", 5); give("energy_bar", 5); give("water", 3);
    give("pipe", 1); give("brass_knuckles", 1);
  } else {
    me.items.push(item(-2, "hoodie"), item(-3, "jeans"), item(-4, "sneakers"), item(-5, "large_backpack"));
    give("bandage", 2); give("water", 1);
  }
  const weight = (): number => me.items.reduce((t, i) => t + (K.get(i.kind)?.weightG ?? 0) * i.qty, 0);
  const asInv = (b: Box): Inventory => b.kind === "player"
    ? { id: b.id, kind: "player", label: b.label, slots: 30, carryG: 30000, weightG: weight(), speed: Math.max(0.6, Math.min(1, 1 - Math.max(0, weight() / 30000 - 0.5) * 0.8)), items: b.items, store: null,
        sections: [{ ...POCKETS, equip: null, label: "Pockets" }, { ...PACK, equip: "back", label: "Large backpack" }] }
    : { id: b.id, kind: b.kind, label: b.label, slots: b.cols * b.rows, carryG: null, weightG: b.items.reduce((t, i) => t + (K.get(i.kind)?.weightG ?? 0) * i.qty, 0), speed: null, items: b.items, store: null,
        sections: [{ offset: 0, cols: b.cols, rows: b.rows, equip: null, label: b.label }] };
  const viewOf = (other: number | null, line: string | null = null): InvView => {
    shown = other;
    const o = other !== null ? boxes.get(other) : undefined;
    return { me: asInv(me), other: o ? asInv(o) : null, line, cash, dirtyCash: 0, energy: 100, energySpeed: 1, walkSpeed: 1,
      vitals: { health: 100, hunger: 100, thirst: 100, healthMax: 100, starving: false, parched: false, healing: false } };
  };
  const EQUIP: Record<string, number> = { head: -1, body: -2, legs: -3, feet: -4, back: -5, hands: -6 };
  const boxOf = (ref: unknown): Box | undefined => (ref === "me" ? me : boxes.get(Number(ref)));
  // the inventory's requests
  async function post<T>(path: string, body: unknown): Promise<T> {
    const b = (body ?? {}) as Record<string, unknown>;
    const fail = (m: string): never => { throw new Error(m); };
    if (path === "/api/inv/kinds") return { kinds } as T;
    if (path === "/api/inv/near") return { containers: groundBox.items.length ? [{ id: groundBox.id, kind: "ground", label: groundBox.label }] : [] } as T;
    if (path === "/api/inv/me") return viewOf(null) as T;
    if (path === "/api/inv/open") return viewOf(Number(b.inv)) as T;
    if (path === "/api/inv/drop") {   // (as the server's: onto the ground where you stand, all of it or qty)
      const it = me.items.find((x) => x.slot === Number(b.slot)) ?? fail("drop what?");
      const qty = Math.max(1, Math.min(it.qty, Number(b.qty ?? it.qty) || it.qty));
      const onto = groundBox.items.find((x) => x.kind === it.kind && !x.look && !it.look && x.qty + qty <= (K.get(it.kind)?.stackMax ?? 1));
      const free = onto ? onto.slot : [...Array(groundBox.cols * groundBox.rows).keys()].find((s) => !groundBox.items.some((x) => x.slot === s));
      if (free === undefined) fail("no room here");
      if (onto) onto.qty += qty; else groundBox.items.push({ ...it, slot: free!, qty });
      it.qty -= qty; if (it.qty <= 0) me.items.splice(me.items.indexOf(it), 1);
      const v = viewOf(shown); v.other = asInv(groundBox); return v as T;
    }
    if (path === "/api/inv/take") {
      const c = boxes.get(Number(b.inv)) ?? fail("that is not there any more");
      for (const it of [...c.items]) if (give(it.kind, it.qty)) c.items.splice(c.items.indexOf(it), 1);
      return viewOf(c.id, c.items.length ? "You took what you could carry." : null) as T;
    }
    if (path === "/api/inv/use") {
      const it = me.items.find((x) => x.slot === Number(b.slot)) ?? fail("nothing there");
      const k = K.get(it.kind)!;
      if (k.equip) {   // put on, or take off
        if (it.slot < 0) { const s = freeSlot(me, it.w, it.h); if (s === null) fail("no room to take it off"); it.slot = s!; }
        else { const at = k.equip === "hands" && me.items.some((x) => x.slot === -6) && !me.items.some((x) => x.slot === -7) ? -7 : EQUIP[k.equip]!, worn = me.items.find((x) => x.slot === at), was = it.slot; if (worn) worn.slot = was; it.slot = at; }
        return viewOf(shown) as T;
      }
      if (!k.use) fail("you cannot use that");
      if (--it.qty <= 0) me.items.splice(me.items.indexOf(it), 1);
      return viewOf(shown, `${k.label}: done.`) as T;
    }
    if (path === "/api/inv/move") {
      const from = b.from as { inv: unknown; slot: number }, to = b.to as { inv: unknown; slot: number };
      const A = boxOf(from.inv) ?? fail("that is not there any more"), B = boxOf(to.inv) ?? fail("that is not there any more");
      const it = A.items.find((x) => x.slot === from.slot) ?? fail("nothing there");
      const k = K.get(it.kind)!;
      if (typeof b.rot === "boolean" && b.rot !== it.rot && B.kind === "player") { it.rot = b.rot; [it.w, it.h] = [it.h, it.w]; }
      const qty = Math.max(1, Math.min(it.qty, Number(b.qty ?? it.qty)));
      if (to.slot < 0) {   // into a worn place: it must be worn there
        if (B !== me || (EQUIP[k.equip ?? ""] !== to.slot && !(to.slot === -7 && k.equip === "hands"))) fail("that does not go there");   // (-7: the secondary, 089)
        const worn = me.items.find((x) => x.slot === to.slot);
        if (worn) { if (A === me) worn.slot = from.slot; else { const s = freeSlot(me, worn.w, worn.h); if (s === null) fail("no room"); worn.slot = s!; } }
        if (A !== me) { A.items.splice(A.items.indexOf(it), 1); me.items.push(it); }
        it.slot = to.slot;
        return viewOf(shown) as T;
      }
      const there = B.items.find((x) => x !== it && x.slot === to.slot);
      if (there && there.kind === it.kind && there.qty < k.stackMax) {   // onto a stack
        const m = Math.min(qty, k.stackMax - there.qty); there.qty += m; it.qty -= m;
        if (it.qty <= 0) A.items.splice(A.items.indexOf(it), 1);
        return viewOf(shown) as T;
      }
      if (!fits(B, to.slot, B.kind === "player" ? it.w : 1, B.kind === "player" ? it.h : 1, it)) fail("it does not fit there");
      if (qty < it.qty) { it.qty -= qty; B.items.push({ ...it, slot: to.slot, qty }); }
      else { A.items.splice(A.items.indexOf(it), 1); it.slot = to.slot; B.items.push(it); }
      return viewOf(shown) as T;
    }
    return fail("not in the test zone");
  }
  const useWatch: Array<(k: ItemKind) => void> = [], healWatch: Array<(k: ItemKind) => void> = [], stashWatch: Array<(inv: number, count: number) => void> = [];
  // the animation goes once the server has taken the thing (a refusal, "You are not thirsty", leaves it where it was)
  let using: { k: ItemKind; had: number } | null = null;
  const held = (v: InvView | null, code: string): number => (v ? v.me.items.filter((i) => i.kind === code).reduce((t, i) => t + i.qty, 0) : 0);
  const consumed = (v: InvView): void => { const u = using; using = null; if (u && held(v, u.k.code) < u.had) for (const f of useWatch) f(u.k); };
  const handWatch: Array<(i: 0 | 1) => void> = [];
  const inv = setupInventory({
    post, toast, message: (e) => (e instanceof Error ? e.message : String(e)), onCash: () => undefined, who: () => ({ name, level: 1 }),
    onView: (v) => { view = v; consumed(v); if (v.other?.kind === "raid") for (const f of stashWatch) f(v.other.id, v.other.items.length); },
    onUse: (_it, k) => { if (k.use && !k.equip) using = { k, had: held(view, k.code) }; if (k.health > 0 || k.restore > 0) for (const f of healWatch) f(k); return false; },
    locked: () => (ending ? "the run is over" : null),
    onHand: (i) => { for (const f of handWatch) f(i); },   // (a tap on a weapon slot: the scene swaps)
  });
  void inv.peek();
  const roll = (stash: string, n: number): InvItem[] => {
    const pool = [...(LOOT[stash] ?? LOOT.crate!), ...(PARTS[stash] ?? []).filter((c) => K.has(c))], out: InvItem[] = [];
    for (let s = 0; s < n; s++) { const code = pool[Math.floor(Math.random() * pool.length)]!; out.push(item(s, code, code === "ammo_9mm" ? 12 : 1)); }
    // now and then a piece of clothing (091's wardrobe_stash chances)
    const pc = Math.random() < (CLOTHES[stash] ?? 0) ? (rollCatalogPiece() ?? rollPiece()) : null, wk = pc ? K.get(`wd_${pc.slot}`) : undefined;
    if (pc && wk) out.push({ ...item(out.length, wk.code), look: pc.id, name: `${pc.name} ${wk.label.toLowerCase()}`, rarity: pc.rarity });
    return out;
  };
  const kg = (g: number): string => `${(g / 1000).toFixed(1).replace(/\.0$/, "")} kg`;
  const shop: ShopGood[] = SHOP.map(([code, price, qty]) => ({ code, label: K.get(code)?.label ?? code, icon: K.get(code)?.icon ?? "", price, qty }));
  const server: RaidServer & { give(n: number): void } = {
    mode,
    give: (n) => { cash += n; },
    start: async (): Promise<RaidStart> => {
      const kindsBySpot = ["crate", "locker", "bag", "safe", "crate", "bag", "locker", "toolbox", "toolbox", "crate", "crate", "locker", "bag", "toolbox", "safe", "crate", "bag", "locker",
        "car", "car", "car", "car", "car", "car", "shelf", "shelf", "crate", "locker", "toolbox", "toolbox", "locker", "car", "desk", "desk", "cabinet", "safe", "desk", "locker", "crate", "bag", "crate", "crate", "shelf", "crate",
        "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "cabinet", "shelf", "crate", "safe", "locker", "bag", "desk", "shelf", "crate", "safe", "shelf", "crate", "locker", "bag", "desk", "car", "shelf", "crate", "safe", "cabinet", "shelf", "crate", "locker", "bag", "desk", "safe", "shelf", "crate", "safe", "crate", "crate", "crate"];
      const stashes = kindsBySpot.map((kind, i) => {
        const id = nextId++, b: Box = { id, label: kind[0]!.toUpperCase() + kind.slice(1), kind: "raid", items: roll(kind, 2 + Math.floor(Math.random() * 3)), cols: 6, rows: 2 };
        boxes.set(id, b);
        return { inv: id, n: i + 1, kind, label: b.label, count: b.items.length };
      });
      return { raid: 1, seed: Math.floor(Math.random() * 1e6), left: mode === "raid" ? 360 : 99999, stashes, mode, cash, shop, builds: { wood: 90, metal: 260, spikes: 140 } };
    },
    open: (id) => inv.open(id === undefined ? undefined : { inv: id }),
    close: () => inv.close(),
    isOpen: () => inv.shown(),
    speed: () => view?.me.speed ?? 1,
    carry: () => (view ? `${kg(view.me.weightG)} / ${kg(view.me.carryG ?? 0)}` : "…"),
    onStash: (f) => { stashWatch.push(f); },
    end: async (_id, out): Promise<RaidEnd> => { ending = true; return { state: out ? "done" : "dead", finds: [], line: !practice ? (out ? "You got out. Guests keep nothing: sign in to keep what you find." : "You did not make it. Sign in to play for real.") : out ? "You left the test zone." : "You were overrun. (The test zone keeps nothing: it starts afresh next time.)" }; },
    cash: async () => ({ line: practice ? "Test zone: nothing is kept." : "Guests keep nothing: sign in to keep what you find.", cash }),
    body: async () => {
      const id = nextId++, items = Math.random() < 0.6 ? roll("zombie", 1 + Math.floor(Math.random() * 2)) : [];
      boxes.set(id, { id, label: "Body", kind: "raid", items, cols: 4, rows: 1 });
      return { inv: id, count: items.length };
    },
    icon: iconSvg,
    worn: () => null,
    // the wardrobe pieces you wear (npclooks.ts wornPieces): they dress you (the OD Wardrobe pack)
    outfit: () => wornPieces(me.items),
    money: () => cash,
    holding: () => me.items.find((i) => i.slot === -6)?.kind ?? null,
    second: () => me.items.find((i) => i.slot === -7)?.kind ?? null,
    ammoHeld: () => me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).reduce((t, i) => t + i.qty, 0),
    onHeal: (f) => { healWatch.push(f); },
    onConsume: (f) => { useWatch.push(f); },
    // throwing (extract/game.ts): the picked hotbar thing, one of it onto the ground (it leaves your inventory), and back
    selected: () => inv.selected(),
    throwOne: (slot) => inv.dropOne(slot),
    pickUp: (kind) => inv.pickUp(kind),
    // the weapon slots beside the hotbar: which is in hand, the pistol's rounds; a tap on one
    hands: (st) => inv.hands(st),
    onHand: (f) => { handWatch.push(f); },
    kill: async (_id, wave) => { const pay = 10 + 3 * Math.max(1, wave); cash += pay; return { pay, cash }; },
    buy: async (_id, code) => {
      const g = SHOP.find((x) => x[0] === code); if (!g) throw new Error("the truck does not sell that");
      if (cash < g[1]) throw new Error(`that is $${g[1]} and you do not have that much cash on you`);
      if (!give(code, g[2])) throw new Error("no room in your pockets for that");
      cash -= g[1]; await inv.peek();
      return { line: `${K.get(code)?.label ?? code}${g[2] > 1 ? ` × ${g[2]}` : ""} for $${g[1]}.`, cash };
    },
    build: async (_id, kind) => { const price = ({ wood: 90, metal: 260, spikes: 140 } as Record<string, number>)[kind] ?? 100; if (cash < price) throw new Error("not enough cash"); cash -= price; return { cash, price }; },
    repair: async (_id, cost) => { if (cash < cost) throw new Error("not enough cash"); cash -= cost; return { cash, cost }; },
    load: async (_id, n) => {
      let left = n;
      for (const it of me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).sort((a, b2) => a.qty - b2.qty)) {
        if (left <= 0) break;
        const m = Math.min(left, it.qty); it.qty -= m; left -= m;
        if (it.qty <= 0) me.items.splice(me.items.indexOf(it), 1);
      }
      await inv.peek();
      return { used: n - left, ammo: me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).reduce((t, i) => t + i.qty, 0) };
    },
  };
  return server;
}
