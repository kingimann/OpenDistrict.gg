// Existing clients ignore the new snapshot fields. Keep this ID order stable.
export const TYPES = ["walker", "runner", "brute", "worker", "stalker", "crawler"] as const;
export type ZedType = (typeof TYPES)[number];
export type ZedStrike = "shove" | "rake" | "slam" | "sweep" | "lunge" | "snatch";

interface ZedProfile {
  name: string;
  attack: ZedStrike;
  // Time until contact and time before another attack, in seconds.
  windup: number;
  cooldown: number;
  reach: number; // ground tiles
  // Multipliers relative to a normal walker at the same wave.
  hp: number;
  speed: number;
  size: number;
  damage: number;
  push: number;
}

export const PROFILE: Record<ZedType, ZedProfile> = {
  walker:  { name: "Walker",  attack: "shove",  windup: .40, cooldown: 1.40, reach: .80, hp: 1.00, speed: 1.00, size: 1.00, damage: 1.00, push: 1.00 },
  runner:  { name: "Runner",  attack: "rake",   windup: .27, cooldown: 1.05, reach: .76, hp: .60,  speed: 1.45, size: .92,  damage: .80,  push: .32 },
  brute:   { name: "Brute",   attack: "slam",   windup: .87, cooldown: 2.10, reach: 1.02, hp: 2.80, speed: .72,  size: 1.28, damage: 1.90, push: 1.30 },
  worker:  { name: "Worker",  attack: "sweep",  windup: .56, cooldown: 1.60, reach: .95, hp: 1.35, speed: .86,  size: 1.04, damage: 1.16, push: .72 },
  stalker: { name: "Stalker", attack: "lunge",  windup: .63, cooldown: 1.72, reach: 1.33, hp: .86,  speed: 1.06, size: 1.00, damage: 1.12, push: .50 },
  crawler: { name: "Crawler", attack: "snatch", windup: .36, cooldown: 1.24, reach: .87, hp: .72,  speed: .55,  size: .98,  damage: .70,  push: -.18 }
};

export const HEADLESS_CHANCE = .18;
export const HEADLESS_SECONDS = 5;

// Only the host rolls this, once on detachment. A close-to-dead target
// cannot gain HP, and even a late-wave brute can be finished quickly.
export function resolveHeadshot(hp: number, roll: number): number {
  if (hp <= 1 || !Number.isFinite(hp) || !(roll >= 0 && roll < HEADLESS_CHANCE)) return 0;
  return Math.min(30, Math.max(1, Math.floor(hp * .25)));
}

// The wave each type first appears in (wave mode). Extraction (wave 0) can spawn all six.
// Waves open with walkers and workers.
export const WAVE_FROM: Record<ZedType, number> = { walker: 1, worker: 1, crawler: 2, stalker: 3, runner: 4, brute: 6 };
// Spawn shares. Brutes and runners grow per wave after they arrive: [start, per wave, max]; extraction uses `open`.
// The rest split the remaining slots by `split` (cumulative fractions), leaving at least half for walkers.
export const SHARE = {
  brute:  { open: .05, curve: [.04, .03, .25] as [number, number, number] },
  runner: { open: .13, curve: [.06, .04, .40] as [number, number, number] },
  split:  { worker: .16, crawler: .31, stalker: .45 },
};

// Normal extraction mixes in all archetypes. Wave mode introduces threats
// gradually and retains the original runner and brute share curves.
export function chooseZed(roll: number, wave = 0): ZedType {
  const share = (t: "brute" | "runner"): number => {
    if (!wave) return SHARE[t].open;
    if (wave < WAVE_FROM[t]) return 0;
    const [a, b, max] = SHARE[t].curve;
    return Math.min(max, a + b * (wave - WAVE_FROM[t]));
  };
  const open = (t: ZedType): boolean => !wave || wave >= WAVE_FROM[t];
  const brute = share("brute"), runner = share("runner");
  if (roll < brute) return "brute";
  if (roll < brute + runner) return "runner";
  // Split the other slots, leaving at least half for normal walkers.
  const fraction = (roll - brute - runner) / (1 - brute - runner), sp = SHARE.split;
  if (fraction < sp.worker) return open("worker") ? "worker" : "walker";
  if (fraction < sp.crawler) return open("crawler") ? "crawler" : "walker";
  if (fraction < sp.stalker) return open("stalker") ? "stalker" : "walker";
  return "walker";
}
