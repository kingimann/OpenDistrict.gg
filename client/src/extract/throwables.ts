// Throwing things (owner: "how do i throw items"): the Throw key (controls.ts, C by default) throws one of what is in
// the picked hotbar cell, if it can be thrown, at the crosshair. Which things, how far, how hard: all here.
//   - a drink, food, medicine and small things (a can, a bottle, a jar, a phone, a lighter...) can be thrown;
//     money, cards, keys, ammo, clothes, bags, weapons and anything big or heavy cannot
//   - heavier things go overarm (the "overthrow" animation, further and harder), light ones are tossed underarm
//   - a hit on a zombie, a guard or a rival does a little damage and staggers them; a miss lands on the ground, where
//     it can be picked up again (E)

export interface ThrowableKind { kind: string; use: string | null; equip: string | null; weightG: number; w: number; h: number }
export interface ThrowSpec { anim: "overthrow" | "toss"; range: number; damage: number }

export const THROW = {
  // what can be thrown: one cell, light enough, not worn or held, and not one of these
  maxWeightG: 1500,
  never: new Set(["cash", "dirty_cash", "debit_card", "credit_card", "keycard", "ammo_9mm", "scratch_card", "cash_envelope", "cash_bundle",
    "diamond_ring", "necklace", "gold_bar"]),
  always: new Set<string>(["soda", "water", "coffee", "slushie", "drugs_medicine_jar", "drugs_cough_syrup"]),
  overarmFromG: 300,                    // this heavy or more: overarm, else a toss
  range: { overthrow: 7, toss: 4.5 },   // tiles at most (the crosshair nearer: there)
  minRange: 1.2,
  damage: { base: 4, perKg: 14, max: 16 },   // a little: 4 for a feather, 9 for a can, 12 for a water bottle
  stagger: 0.45,                        // seconds a zombie or guard is stunned
  shove: 0.35,                          // knock-back (tiles over the stagger's push)
  hitRadius: 0.55,                      // how near the flight line a target must be
  pickupReach: 1.1,                     // how near you must be to pick a missed throw back up (E)
  groundSeconds: 600,                   // how long a missed throw stays in the scene (the server keeps it 30 min)
};

export function throwable(k: ThrowableKind | null | undefined): boolean {
  if (!k) return false;
  if (THROW.never.has(k.kind) || k.equip) return false;
  if (THROW.always.has(k.kind)) return true;
  return k.w * k.h === 1 && k.weightG > 0 && k.weightG <= THROW.maxWeightG;
}

export function throwSpec(k: ThrowableKind): ThrowSpec {
  const anim = k.weightG >= THROW.overarmFromG ? "overthrow" : "toss";
  const damage = Math.round(Math.min(THROW.damage.max, THROW.damage.base + THROW.damage.perKg * k.weightG / 1000));
  return { anim, range: THROW.range[anim], damage };
}
