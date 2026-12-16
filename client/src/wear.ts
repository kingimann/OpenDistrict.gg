// Clothing that shows its wear (owner, 2026-12-16: the "OpenDistrict-Wear" pack, "for when users clothing gets
// damaged"). Every character sheet has a mask (<actor>-<clip>-wear.webp, tools/assets/wear_masks.py): red says which
// garment a pixel is (85 the shirt, 170 the trousers, 255 the shoes), green where the cloth tears first as damage grows,
// blue where grime gathers. applyWear is the pack's own wear.js, in TypeScript: damage fades and scuffs the cloth and
// opens tears (shoes only scuff), dirt lays grime where the mask says, wet darkens it. All values 0 to 100, for each
// garment (a worn thing's condition in the game: 100 - cond). It only ever changes pixels inside the figure.

export interface WearPart { damage?: number; dirt?: number; wet?: number }
export interface Wear extends WearPart { shirt?: WearPart; pants?: WearPart; shoes?: WearPart }

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export function applyWear(base: Uint8ClampedArray, mask: Uint8ClampedArray, settings: Wear, out = new Uint8ClampedArray(base.length)): Uint8ClampedArray {
  if (base.length !== mask.length || out.length !== base.length) throw new Error("frame size mismatch");
  const parts: Array<[number, number, number] | null> = [null, ...(["shirt", "pants", "shoes"] as const).map((key): [number, number, number] => {
    const s = { ...settings, ...settings[key] };
    return [Math.max(0, Math.min(100, s.damage ?? 0)) * 0.01, Math.max(0, Math.min(100, s.dirt ?? 0)) * 0.01, Math.max(0, Math.min(100, s.wet ?? 0)) * 0.01];
  })];
  out.set(base);
  for (let i = 0; i < base.length; i += 4) {
    const id = Math.round(mask[i]! / 85);
    if (!id || !base[i + 3]) continue;
    const [wear, mud, wet] = parts[id]!;
    let r = base[i]!, g = base[i + 1]!, b = base[i + 2]!;
    const lum = r * 0.26 + g * 0.57 + b * 0.17, stains = mask[i + 2]! / 248;
    const fade = 1 - wet * (0.21 + 0.18 * stains) - wear * 0.075, scuff = wear * (id === 3 ? 0.18 : 0.09);
    r = (r * (1 - scuff) + lum * scuff) * fade; g = (g * (1 - scuff) + lum * scuff) * fade; b = (b * (1 - scuff) + lum * scuff) * fade;
    if (wear > 0 && id < 3) {
      const diff = wear - mask[i + 1]! / 204;
      const hole = clamp01((diff + 0.034) * 16) * clamp01(wear * 8), edge = clamp01(1 - Math.abs(diff + 0.055) * 13) * clamp01(wear * 4);
      const edgeLight = edge * (id === 1 ? 68 : 84), shade = (id === 1 ? 0.37 : 0.84) * lum * (0.59 + 0.38 * clamp01(diff * 7)) * (1 + 0.14 * stains);
      r = (r + edgeLight) * (1 - hole) + (shade * 0.83 + 4) * hole;
      g = (g + edgeLight * 0.91) * (1 - hole) + (shade * 0.83 + 3) * hole;
      b = (b + edgeLight * 0.77) * (1 - hole) + (shade * 1.02 + 7) * hole;
    }
    const grime = clamp01((stains * 1.43 + mud * 0.5 - 0.49) * 1.65) * Math.pow(mud, 0.7) * 0.9;
    const sand = (id === 2 ? 144 : 67) * (1 - 0.25 * wet) * (0.69 + 0.45 * stains);
    out[i] = Math.round(r + (sand - r) * grime);
    out[i + 1] = Math.round(g + (sand * 0.71 - g) * grime);
    out[i + 2] = Math.round(b + (sand * 0.47 - b) * grime);
  }
  return out;
}

// Whether a wear does anything (nothing to draw differently).
export function worn(w: Wear | null | undefined): boolean {
  if (!w) return false;
  const any = (p?: WearPart): boolean => !!p && ((p.damage ?? 0) > 0 || (p.dirt ?? 0) > 0 || (p.wet ?? 0) > 0);
  return any(w) || any(w.shirt) || any(w.pants) || any(w.shoes);
}
// A key for caching (to the nearest 5: close enough to share drawings)
export function wearKey(w: Wear): string {
  const q = (n?: number): number => Math.round((n ?? 0) / 5) * 5;
  const p = (x?: WearPart): string => `${q(x?.damage)}.${q(x?.dirt)}.${q(x?.wet)}`;
  return `${p(w)}|${p(w.shirt)}|${p(w.pants)}|${p(w.shoes)}`;
}
// The wear for what someone has on, from each worn thing's condition (085: 0 broken to 100 new): the body's thing is
// the shirt, the legs' the trousers, the feet's the shoes; dirt follows the damage, a little.
export function wearFromCondition(byGarment: { shirt?: number | undefined; pants?: number | undefined; shoes?: number | undefined }): Wear {
  const part = (cond?: number): WearPart => { const d = cond === undefined ? 0 : Math.max(0, 100 - cond); return { damage: d, dirt: Math.min(100, d * 0.7) }; };
  return { shirt: part(byGarment.shirt), pants: part(byGarment.pants), shoes: part(byGarment.shoes) };
}
