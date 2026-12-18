// Visual actions only. Inventory ownership, ammo, projectiles and networking stay with the caller.
import type { HandPose } from "./handSheets.js";

export interface ReleasePoint {
  /** Canvas-local CSS pixels, with clockwise rotation in radians. */
  x: number; y: number; rotation: number;
  /** Tile coordinates of the actor at release and the original, unquantized unit aim. */
  playerX: number; playerY: number; aim: [number, number]; row: number;
  kind: "overthrow" | "toss"; item: HTMLImageElement;
}
export interface ThrowRequest {
  kind: "overthrow" | "toss";
  /** A loaded image. Keep its src unchanged until onComplete or onCancel. */
  item: HTMLImageElement;
  onRelease?: (point: ReleasePoint) => void;
  onComplete?: () => void;
  onCancel?: (alreadyReleased: boolean) => void;
}
declare global {
  interface WindowEventMap { "opendistrict:throw": CustomEvent<ThrowRequest> }
}

/** True means the active scene accepted the animation. onRelease is the only spawn cue. */
export function requestThrow(detail: ThrowRequest): boolean {
  return !window.dispatchEvent(new CustomEvent("opendistrict:throw", { detail, cancelable: true }));
}

type Job = { request: ThrowRequest; aim: [number, number]; row: number; phase: number; released: boolean };
const timed = {
  overthrow: { duration: 25 / 30, release: .56 },
  toss: { duration: 20 / 30, release: .60 }
};
const STOW = .30, DRAW = 10 / 30;

function notify(fn: () => void): void {
  try { fn(); } catch (e) { console.error("OpenDistrict hand action callback failed", e); }
}

// Extension is shared by draw and stow, so tapping the toggle mid-swap simply
// reverses the part already played. The visible weapon changes only at extension 0.
export class HandActions {
  private visible = "";
  private extension = 1;
  private waiting = 0;
  private job: Job | null = null;
  pose: HandPose | null = null;

  request(request: ThrowRequest, weapon: string, row: number, aim: [number, number]): boolean {
    if (this.job || !request || (request.kind !== "overthrow" && request.kind !== "toss")
        || !(request.item instanceof HTMLImageElement) || !request.item.complete || !request.item.naturalWidth) return false;
    this.visible ||= weapon;
    this.job = { request: { ...request }, aim: [...aim], row, phase: -1, released: false };
    return true;
  }

  reset(weapon: string): void {
    const old = this.job;
    this.job = null;
    this.pose = null;
    this.waiting = 0;
    this.visible = weapon;
    this.extension = 1;
    if (old) notify(() => old.request.onCancel?.(old.released));
  }

  // Run once per simulation step. The renderer may draw the actor several times for occlusion.
  step(dt: number, weapon: string, row: number, cycle: number,
       sample: (hand: HandPose) => [number, number, number], playerX: number, playerY: number,
       ready: (hand: HandPose) => boolean): void {
    this.visible ||= weapon;
    let remaining = Math.max(dt, 0);
    const job = this.job;
    const holster = job ? job.phase < 0 && this.visible !== "fists" : this.visible !== weapon;
    // Keep the previous pose briefly on cold loads. An unavailable file must
    // never trap the player or swallow a release event.
    if (holster || (job && job.phase < 0)) {
      const oldReady = !holster || ready({ mode: "stow", weapon: this.visible, row, phase: 0 });
      const nextReady = job ? ready({ mode: job.request.kind, weapon: "fists", row: job.row, phase: 0, item: job.request.item })
        : ready({ mode: "draw", weapon, row, phase: 0 });
      if ((!oldReady || !nextReady) && (this.waiting += remaining) < 2) {
        if (holster && oldReady) {
          this.pose = { mode: "stow", weapon: this.visible, phase: 1 - this.extension, row: job?.row ?? row };
        }
        return;
      }
    }
    if (holster) {
      const duration = this.visible === "fists" ? STOW / 2 : STOW;
      const untilEmpty = this.extension * duration;
      if (remaining < untilEmpty) {
        this.extension -= remaining / duration;
        this.pose = { mode: "stow", weapon: this.visible, phase: 1 - this.extension, row: job?.row ?? row };
        return;
      }
      remaining -= untilEmpty;
      this.extension = 0;
    }
    this.waiting = 0;
    if (job) {
      const { request, aim } = job;
      const { duration, release } = timed[request.kind];
      const phase = Math.max(0, job.phase) + remaining / duration;
      job.phase = phase;
      this.pose = { mode: request.kind, weapon: "fists", phase: Math.min(1, phase), row: job.row, item: request.item };
      if (!job.released && phase >= release) {
        // Sample precisely at the authored instant, even after a long or skipped frame.
        const [x, y, rotation] = sample({ ...this.pose, phase: release });
        job.released = true;
        notify(() => request.onRelease?.({ x, y, rotation, playerX, playerY, aim: [...aim], row: job.row,
          kind: request.kind, item: request.item }));
      }
      if (this.job !== job || phase < 1) return;
      this.job = null;
      remaining = (phase - 1) * duration;
      this.extension = weapon === "fists" ? 1 : 0;
      this.visible = weapon;
      notify(() => request.onComplete?.());
      if (this.job) return;
    }
    if (this.extension === 0) this.visible = weapon;
    this.extension = Math.min(1, this.extension + remaining / (weapon === "fists" ? DRAW / 2 : DRAW));
    if (this.extension < 1) this.pose = { mode: "draw", weapon, phase: this.extension, row };
    else this.pose = weapon === "fists" || weapon === "pistol" ? null : { mode: "carry", weapon, phase: cycle, row };
  }
}
