// Dressing-room previews only. Let the normal inventory path authorize actual equipment.
import { loadWardrobe, wardrobe } from "./npclooks.js";
export interface OutfitPreset { id: string; name: string; category: string; items: string[] }
export async function loadOutfitPresets(): Promise<OutfitPreset[]> {
  const [w, r] = await Promise.all([
    loadWardrobe(), fetch(new URL("art/outfit8/outfits.json", document.baseURI))
  ]);
  if (!w || !r.ok) throw new Error("Could not load the outfit collection");
  const sets = await r.json() as OutfitPreset[];
  const slots = new Map(w.catalog.map(item => [item.id, item.slot]));
  return sets.filter(set => Array.isArray(set.items) && set.items.length > 0 &&
    set.items.every(id => slots.has(id)) && new Set(set.items.map(id => slots.get(id))).size === set.items.length);
}

export function previewOutfit(w: WardrobeRuntime, set: OutfitPreset, base: WardrobeLook,
                              keepHair = false): WardrobeLook {
  let look = w.clean({ ...w.basics(base.body ? 1 : 0), skin: base.skin, wear: base.wear });
  for (const id of set.items) look = w.equip(look, id);
  return keepHair ? w.restore(look, "head", base) : look;
}

// ---- a look previewed on yourself (owner's pack: "preview a look locally and keep ownership checks in the inventory
// system"): the inventory's Style panel picks one of the 100 looks; you see yourself in it (the Style figure, the casino
// floor and its tables) for this session. Nothing is granted, saved to the server or sent to other players: they
// see what you really wear, and what you wear still comes only from the inventory.
const KEY = "od.outfit.preview";
let sets: OutfitPreset[] | null = null, loadingSets: Promise<OutfitPreset[]> | null = null;
export function outfitPresets(): Promise<OutfitPreset[]> {
  loadingSets ??= loadOutfitPresets().then((s) => (sets = s), () => { loadingSets = null; return [] as OutfitPreset[]; });
  return loadingSets;
}
export const knownPresets = (): OutfitPreset[] | null => sets;
let chosen: string | null = (() => { try { return sessionStorage.getItem(KEY); } catch { return null; } })();
export const previewId = (): string | null => chosen;
export function setPreview(id: string | null): void {
  chosen = id || null;
  try { if (chosen) sessionStorage.setItem(KEY, chosen); else sessionStorage.removeItem(KEY); } catch { /* this page only */ }
  window.dispatchEvent(new CustomEvent("od-outfit-preview", { detail: chosen }));
}
const previews = new Map<string, WardrobeLook>();
// You in the previewed look (your body and skin, the look's clothes and hair), or null: no look chosen, or the
// wardrobe or the list not loaded yet (loading starts here; draw as usual meanwhile).
export function previewLookOf(body: number, skin: number): WardrobeLook | null {
  if (!chosen) return null;
  const w = wardrobe();
  if (!w || !sets) { void loadWardrobe(); void outfitPresets(); return null; }
  const set = sets.find((s) => s.id === chosen);
  if (!set) return null;
  const key = `${chosen}|${body}|${skin}`;
  let look = previews.get(key);
  if (!look) {
    const base = w.clean({ ...w.basics(body ? 1 : 0), skin: Math.max(0, skin) % Math.max(1, w.limits.skin) });
    look = previewOutfit(w, set, base);
    if (previews.size > 12) previews.delete(previews.keys().next().value!);
    previews.set(key, look);
  }
  return look;
}
