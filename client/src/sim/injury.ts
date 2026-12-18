// What a zombie has lost (arms 1 and 2, legs 4 and 8, the head 16) and its strike: the part of the rig (extract/zedRig.ts)
// the simulation needs, shared with the game server.
import type { ZedType, ZedStrike } from "./zedTypes.js";

export interface Injury {
  missing?: number;
  pop?: { bit: number; at: number };
  typeId?: ZedType;
  strike?: ZedStrike;
  charge?: number;
}

export function detach(z: Injury, bit: number, at: number) {
  if (![1,2,4,8,16].includes(bit) || ((z.missing ?? 0) & bit)) return false;
  z.missing = (z.missing ?? 0) | bit;
  z.pop = {bit, at};
  return true;
}
