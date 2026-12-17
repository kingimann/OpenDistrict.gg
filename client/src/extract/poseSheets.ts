import { ensureClips, type Sprites } from "../kian.js";

// Fetch rarely used lower-body and action sheets only when they are requested.
// A mask is an ordinary lossless atlas, but must never appear as a playable clip.
const queue: (() => Promise<void>)[] = [];
const requested = new WeakMap<Sprites, Set<string>>();
let running = 0;
function pump(): void {
  while (running < 2 && queue.length) {
    const next = queue.shift()!;
    running++;
    void next().catch(() => undefined).finally(() => { running--; pump(); });
  }
}

export function hasSheet(s: Sprites, key: string): boolean {
  return !!s.clips?.[key]?.naturalWidth && (!s.wear || !!s.masks?.[key]?.naturalWidth);
}

export function needSheet(s: Sprites, key: string): boolean {
  if (hasSheet(s, key)) return true;
  if (typeof document === "undefined") return false;
  let keys = requested.get(s);
  if (!keys) { keys = new Set(); requested.set(s, keys); }
  const id = key + (s.wear ? "+wear" : "");
  if (!keys.has(id)) {
    keys.add(id);
    queue.push(async () => {
      if (!s.clips?.[key]?.naturalWidth) await ensureClips(s, [key]);
      if (s.wear && !s.masks?.[key]?.naturalWidth) {
        const scratch: Sprites = { ...s, clips: {} };
        await ensureClips(scratch, [key + "-wear"]);
        const mask = scratch.clips?.[key + "-wear"];
        if (mask) (s.masks ??= {})[key] = mask;
      }
    });
    pump();
  }
  return false;
}

// Project a lower rig's hip position against the fixed upper rig root.
// The same screen scale, azimuth, elevation and feet pivot are used by drawClip.
const unit = .543 * 586 / (626 * 215.2);
const elevation = 23 * Math.PI / 180;
export function rootOffset(row: number, x: number, y: number, z: number) {
  const a = row * Math.PI / 4;
  const depth = x * Math.sin(a) + y * Math.cos(a);
  return {
    x: unit * (x * Math.cos(a) - y * Math.sin(a)),
    y: -unit * (depth * Math.sin(elevation) + (z - 177) * Math.cos(elevation)),
  };
}
