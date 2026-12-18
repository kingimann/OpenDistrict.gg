// The server's side of a raid (086, 087) or a zombie run (088), for the extraction and zombie pages: the game's own
// inventory (inventory.ts: the same grid, hotbar and drag and drop as on the map) and the raid requests.
import * as Api from "../api.js";
import type { InvView, ItemKind } from "../generated/messages.js";
import { setupInventory, iconSvg } from "../inventory.js";
import { wornPieces } from "../npclooks.js";
import type { RaidServer, RaidStart, RaidEnd } from "./game.js";

// a toast for the inventory's lines (the map page has its own)
export function toast(text: string, tone?: boolean | "good" | "bad"): void {
  let box = document.getElementById("toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.className = "xr-toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = `xr-toast${tone === "bad" || tone === true ? " bad" : ""}`; t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// useVia: on a game-server match, eating, drinking and bandaging go through the game server (it uses the item up with
// the API and heals you there); it returns true when it took the item
// kind: what a raid is of (103: the yard, the farm, a neighbourhood, a place's inside); the database holds each kind
// to its own stashes, and runs yard and farm raids through the game server when raid.server_authoritative is on
export function raidServer(name: string, level: number, mode: "raid" | "waves" = "raid", useVia?: { f: ((slot: number, code: string) => boolean) | null }, kind: "yard" | "farm" | "district" | "place" = "yard"): RaidServer {
  let view: InvView | null = null, ending = false;
  const stashWatch: Array<(inv: number, count: number) => void> = [], healWatch: Array<(k: ItemKind) => void> = [];
  const useWatch: Array<(k: ItemKind) => void> = [];   // anything eaten, drunk or used up (the animation)
  // the animation goes once the server has taken the thing (a refusal, "You are not thirsty", leaves it where it was)
  let using: { k: ItemKind; had: number } | null = null;
  const held = (v: InvView | null, code: string): number => (v ? v.me.items.filter((i) => i.kind === code).reduce((t, i) => t + i.qty, 0) : 0);
  const consumed = (v: InvView): void => { const u = using; using = null; if (u && held(v, u.k.code) < u.had) for (const f of useWatch) f(u.k); };
  const handWatch: Array<(i: 0 | 1) => void> = [];
  const viewWatch: Array<() => void> = [];   // (the inventory changed: the game server reads it again)
  const inv = setupInventory({
    post: Api.post, get: Api.get, toast, message, onCash: () => undefined, who: () => ({ name, level }),
    onView: (v) => { view = v; consumed(v); for (const f of viewWatch) f(); if (v.other?.kind === "raid") for (const f of stashWatch) f(v.other.id, v.other.items.length); },
    // eating or bandaging up on a zombie run also heals you there (the server still takes the thing and heals as usual)
    onUse: (it, k) => { if (useVia?.f && mode === "waves" && !k.equip && (k.health > 0 || k.restore > 0 || k.code === "energy_drink") && useVia.f(it.slot, k.code)) return true;
      if (k.use && !k.equip) using = { k, had: held(view, k.code) }; if (mode === "waves" && (k.health > 0 || k.restore > 0)) for (const f of healWatch) f(k); return false; },
    locked: () => (ending ? "the raid is over" : null),
    onHand: (i) => { for (const f of handWatch) f(i); },   // (a tap on a weapon slot: the scene swaps)
  });
  void inv.peek();   // the hotbar, bottom middle
  const kg = (g: number): string => `${(g / 1000).toFixed(1).replace(/\.0$/, "")} kg`;
  const raid = <T>(body: Record<string, unknown>): Promise<T> => Api.post<T>("/api/empire/raid", body);
  return {
    mode,
    refresh: () => { void inv.peek(); },
    onChange: (f) => { viewWatch.push(f); },
    start: async () => { const r = await raid<RaidStart>({ action: "start", ...(mode === "waves" ? { mode: "waves" } : { kind }) }); ending = false; return r; },
    open: (id) => inv.open(id === undefined ? undefined : { inv: id }),
    close: () => inv.close(),
    isOpen: () => inv.shown(),
    speed: () => view?.me.speed ?? 1,
    carry: () => (view ? `${kg(view.me.weightG)} / ${kg(view.me.carryG ?? 0)}` : "…"),
    onStash: (f) => { stashWatch.push(f); },
    end: async (id, out, died) => {
      ending = true;
      const r = await raid<RaidEnd>({ action: "end", raid: id, out, died: !!died });
      void inv.peek();
      return r;
    },
    cash: async (id, sell) => { const r = await raid<{ line: string; cash: number }>({ action: "cash", raid: id, sell }); void inv.peek(); return r; },
    body: (id, zombie) => raid<{ inv: number; count: number }>({ action: "body", raid: id, zombie }),
    icon: iconSvg,
    // what you wear and its condition (085): the body's thing, the legs', the feet's
    worn: () => {
      if (!view) return null;
      const c = (slot: number): number | undefined => view!.me.items.find((i) => i.slot === slot)?.cond;
      return { shirt: c(-2), pants: c(-3), shoes: c(-4) };
    },
    // the wardrobe pieces you wear (head, body, legs, feet, back; npclooks.ts wornPieces): they dress you
    outfit: () => (view ? wornPieces(view.me.items) : []),
    // ---- a zombie run (088)
    money: () => view?.cash ?? null,
    holding: () => view?.me.items.find((i) => i.slot === -6)?.kind ?? null,
    second: () => view?.me.items.find((i) => i.slot === -7)?.kind ?? null,
    ammoHeld: () => (view ? view.me.items.filter((i) => i.kind === "ammo_9mm" && i.slot >= 0).reduce((t, i) => t + i.qty, 0) : 0),
    onHeal: (f) => { healWatch.push(f); },
    onConsume: (f) => { useWatch.push(f); },
    // throwing (extract/game.ts): the picked hotbar thing, one of it onto the ground (it leaves your inventory), and back
    selected: () => inv.selected(),
    throwOne: (slot) => inv.dropOne(slot),
    pickUp: (kind) => inv.pickUp(kind),
    // the weapon slots beside the hotbar: which is in hand, the pistol's rounds; a tap on one
    hands: (st) => inv.hands(st),
    onHand: (f) => { handWatch.push(f); },
    kill: (id, wave) => raid<{ pay: number; cash: number }>({ action: "kill", raid: id, wave }),
    buy: async (id, code) => { const r = await raid<{ line: string; cash: number }>({ action: "buy", raid: id, code }); await inv.peek(); return r; },
    build: (id, kind) => raid<{ cash: number; price: number }>({ action: "build", raid: id, kind }),
    repair: (id, cost) => raid<{ cash: number; cost: number }>({ action: "repair", raid: id, cost }),
    load: async (id, n) => { const r = await raid<{ used: number; ammo: number }>({ action: "ammo", raid: id, used: n }); await inv.peek(); return r; },
  };
}
