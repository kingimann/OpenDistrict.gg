// Copy beside inventory.ts. Only server-approved equipment is drawn by the bridge.
import type { InvItem, InvView, ItemKind } from "./generated/messages.js";

const native = {
  head: ["hat", -1], body: ["top", -2], legs: ["legs", -3],
  feet: ["shoes", -4], back: ["bag", -5]
} as const;
type NativeSlot = typeof native[keyof typeof native][0];
type ExtraSlot = "bag" | "gloves" | "glasses";
export type ClothingSlot = NativeSlot | ExtraSlot;
const dyeChannel = {
  hat: "hatColor", top: "topColor", legs: "legColor", shoes: "shoeColor",
  bag: "bagColor", gloves: "gloveColor", glasses: "lens"
} as const;

// Optional art for older gear with no InvItem.look. This never changes its kind or stats.
export const stockArt: Readonly<Record<string, string>> = {
  cap: "hat-1-original", hoodie: "top-2-original", jacket: "top-7-original",
  riot_vest: "top-6-original", jeans: "legs-3-original", cargo_pants: "legs-0-original",
  sneakers: "shoes-1-original", running_shoes: "shoes-2-original",
  small_backpack: "bag-1-original", large_backpack: "bag-2-original", duffel: "bag-7-original"
};

export interface StyleProfile {
  body?: number; skin?: number; head?: number; hairColor?: number;
  cut?: number; beard?: number; beardColor?: number; wear?: number;
  dyes?: Readonly<Record<string, number>>;
  instanceDyes?: Readonly<Record<string, number>>;
}
export interface ExtraItem {
  instance: string;
  slot: ExtraSlot;
  id: string; // Wardrobe.catalog ID
  worn: boolean;
}
export interface WardrobeHost {
  view(): InvView | null;
  kinds(): ReadonlyMap<string, ItemKind>;
  post<T>(path: string, body: unknown): Promise<T>;
  accept(next: InvView): void;
  locked?(path: string): string | null;
  instanceId?(item: Readonly<InvItem>): string | undefined;
  art?: Readonly<Record<string, string>>;
  extras?: {
    list(view: InvView): readonly ExtraItem[];
    set(item: Readonly<ExtraItem>, wear: boolean): Promise<InvView>;
  };
}
export interface Gear {
  key: string;
  id: string | null;
  slot: ClothingSlot;
  name: string;
  worn: boolean;
  instance: string | undefined;
  source: number | null; // me.items top-left slot. null for a host-managed accessory.
}

const inRange = (n: number | undefined, max: number) =>
  n !== undefined && Number.isInteger(n) && n >= 0 && n <= max;

// Pure projection for inventory previews and other people's replicated, accepted outfits.
export function composeWardrobeLook(w: WardrobeRuntime, profile: StyleProfile,
    equipped: readonly (string | { id: string | null; instance?: string | undefined })[]): WardrobeLook {
  const body = profile.body === 1 ? 1 : 0;
  const head = [1, 2, 4, 5].includes(profile.head ?? 1) ? profile.head ?? 1 : 1;
  const cut = !body && head === 1 && inRange(profile.cut, 4) ? profile.cut : 0;
  let look = w.clean({ ...w.basics(body),
    skin: profile.skin, hairColor: profile.hairColor, head, cut, wear: profile.wear,
    beard: profile.beard, beardColor: profile.beardColor });
  const seen = new Set<string>();
  for (const piece of equipped) {
    const { id, instance } = typeof piece === "string" ? { id: piece, instance: undefined } : piece;
    if (!id) continue;
    const slot = w.catalog.find(p => p.id === id)?.slot;
    if (!slot || !Object.hasOwn(dyeChannel, slot) || seen.has(slot)) continue;
    seen.add(slot);
    look = w.equip(look, id);
    const dye = (instance ? profile.instanceDyes?.[instance] : undefined) ?? profile.dyes?.[id];
    if (inRange(dye, slot === "glasses" ? 4 : 20)) {
      look = w.clean({ ...look, [dyeChannel[slot as ClothingSlot]]: dye });
    }
  }
  return w.clean(look);
}

// Same rectangular occupancy rules as inventory.ts. A departing garment takes its pockets with it.
function freeSpace(me: InvView["me"], item: InvItem, equip: string) {
  for (const turn of [false, true]) {
    if (turn && item.w === item.h) break;
    const [w, h] = turn ? [item.h, item.w] : [item.w, item.h];
    for (const sec of me.sections) {
      if (sec.equip === equip) continue;
      const { offset, cols, rows } = sec;
      const others = me.items.filter(i => i.slot >= offset && i.slot < offset + cols * rows);
      for (let y = 0; y <= rows - h; y++) for (let x = 0; x <= cols - w; x++) {
        if (others.some(i => {
          const a = (i.slot - offset) % cols, b = Math.floor((i.slot - offset) / cols);
          return x < a + i.w && a < x + w && y < b + i.h && b < y + h;
        })) continue;
        return { slot: offset + y * cols + x, ...(turn ? { rot: !item.rot } : {}) };
      }
    }
  }
  throw new Error("Make room in another pocket before taking this off.");
}

export function createWardrobeBridge(w: WardrobeRuntime, host: WardrobeHost) {
  const catalog = new Map(w.catalog.map(p => [p.id, p]));
  const art = host.art ?? stockArt;
  const path = "/api/inv/move";
  let busy = false;

  function current() {
    const view = host.view();
    if (view?.me?.kind !== "player") throw new Error("Load your inventory first.");
    return view;
  }

  function ownedIn(view: InvView): Gear[] {
    const owned: Gear[] = [];
    const kinds = host.kinds();
    for (const i of view.me.items) {
      const k = kinds.get(i.kind);
      if (i.qty <= 0 || !k?.equip || !Object.hasOwn(native, k.equip)) continue;
      const [slot, dest] = native[k.equip as keyof typeof native];
      if (i.slot < 0 && i.slot !== dest) continue;
      const piece = catalog.get(i.look ?? art[i.kind] ?? "");
      const id = piece?.slot === slot ? piece.id : null;
      if (!id && i.slot !== dest) continue; // unknown worn gear still needs a Take off action
      const instance = host.instanceId?.(i);
      const key = JSON.stringify([view.me.id, i.slot, i.kind, i.look, instance, i.cond, i.rot, i.qty]);
      owned.push({ key, slot, id, instance, source: i.slot, worn: i.slot === dest,
        name: i.name ?? (i.look && id ? piece!.name : k.label) });
    }
    for (const e of host.extras?.list(view) ?? []) {
      const piece = catalog.get(e.id);
      if (!e.instance || !["bag", "gloves", "glasses"].includes(e.slot) || piece?.slot !== e.slot) continue;
      owned.push({ key: JSON.stringify([view.me.id, "extra", e.instance, e.id, e.worn]),
        slot: e.slot, id: e.id, instance: e.instance, source: null, worn: e.worn, name: piece.name });
    }
    return owned;
  }

  function read(profile: StyleProfile = {}) {
    const owned = ownedIn(current());
    const worn = owned.filter(g => g.worn);
    return { owned, worn, look: composeWardrobeLook(w, profile, worn) };
  }

  async function change(key: string, wear: boolean) {
    if (busy) throw new Error("Wait for the current inventory move.");
    const before = current();
    const owned = ownedIn(before);
    const item = owned.find(g => g.key === key);
    if (!item || item.worn === wear) throw new Error("Inventory changed. Select the item again.");
    const reason = host.locked?.(path);
    if (reason) throw new Error(reason);
    if (wear && owned.some(g => g.slot === item.slot && g.worn)) {
      throw new Error("Take off the item in that slot first.");
    }
    busy = true;
    try {
      let next: InvView;
      if (item.source === null) {
        const extra = host.extras!.list(before).find(e => e.instance === item.instance && e.id === item.id);
        if (!extra) throw new Error("Refresh accessories before changing them.");
        if (wear && item.slot === "bag" && before.me.items.some(i => i.slot === -5)) {
          throw new Error("Take off your backpack first.");
        }
        next = await host.extras!.set({ ...extra }, wear);
      } else {
        const src = before.me.items.find(i => i.slot === item.source)!;
        const equip = host.kinds().get(src.kind)!.equip as keyof typeof native;
        const dest = native[equip][1];
        if (wear && before.me.items.some(i => i.slot === dest)) throw new Error("That slot is occupied.");
        const to = wear ? { slot: dest } : freeSpace(before.me, src, equip);
        next = await host.post<InvView>(path, {
          from: { inv: "me", slot: src.slot }, to: { inv: "me", slot: to.slot }, qty: src.qty,
          ...("rot" in to ? { rot: to.rot } : {})
        });
      }
      if (host.view() !== before || next?.me?.id !== before.me.id || next.me.kind !== "player" ||
          !Array.isArray(next.me.items) || !Array.isArray(next.me.sections)) {
        throw new Error("Refresh your inventory to confirm this change.");
      }
      host.accept(next);
      return next;
    } finally {
      busy = false;
    }
  }

  return { read, get busy() { return busy; },
    equip: (key: string) => change(key, true),
    unequip: (key: string) => change(key, false) };
}
