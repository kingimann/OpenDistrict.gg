// The player's look (owner, 2026-12-15: "remove your customisations", then new art): the character is one of the two
// rounded avatars (client/art/people), a man or a woman, drawn as supplied. New looks come as new art. The number is what the server keeps (migrations 052, 053).

export type Look = Record<string, number>;

export const LOOK_PARTS: Record<string, string[]> = { body: ["Man", "Woman"] };
export const LOOK_TONES: Record<string, string[]> = {};
export const LOOK_LABEL: Record<string, string> = { body: "Body" };
export const KEYS = Object.keys(LOOK_PARTS);
export const PRESETS: Record<string, Partial<Look>> = {};
export const choices = (k: string): number => (LOOK_PARTS[k] ?? LOOK_TONES[k])!.length;
export function cleanLook(x: unknown): Look {
  const src = (x && typeof x === "object" ? x : {}) as Record<string, unknown>;
  const out: Look = {};
  for (const k of KEYS) {
    const v = src[k];
    out[k] = typeof v === "number" && Number.isInteger(v) && v >= 0 && v < choices(k) ? v : 0;
  }
  return out;
}
