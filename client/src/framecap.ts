// The frame-rate cap (owner, 2026-12-18: "would caping the frame rate to 60 fps help?", on a 144 Hz monitor). The
// browser calls requestAnimationFrame once per screen refresh, so on a 144 Hz monitor every scene tries to draw 144
// frames a second; when a frame takes longer than the 6.9 ms that leaves, frames land unevenly and the game feels
// laggy. This module is loaded first on every page and throttles requestAnimationFrame for the whole page, so every
// scene (the map, extraction, zombies, the casino, fights) draws at the chosen rate without any scene knowing.
//
// * Auto (the default): the screen's refresh is measured, then divided by the smallest whole number that brings it to
//   AUTO_MAX or under: 144 Hz -> 72 fps (every 2nd refresh), 120 -> 60, 165 -> 55, 240 -> 60, 60 -> 60. A whole
//   divisor keeps every frame the same distance apart; 60 on a 144 Hz screen would alternate 2 and 3 refreshes.
// * 60 or 30: about that rate (on a 144 Hz screen, 60 alternates 2 and 3 refreshes; 30 is close to every 5th).
// * Off: every refresh, as before.
// The choice is kept on this device (localStorage "od.fps": "auto", "60", "30" or "off"). Every callback asked for in
// the same refresh gets the same decision, so scenes with several loops stay in step; timestamps passed on are the
// browser's own, so movement driven by elapsed time is unchanged, only drawn less often.
const KEY = "od.fps";
const AUTO_MAX = 75;
export type FpsChoice = "auto" | "60" | "30" | "off";
export const FPS_CHOICES: Array<{ id: FpsChoice; label: string }> = [
  { id: "auto", label: "Auto" }, { id: "60", label: "60 fps" }, { id: "30", label: "30 fps" }, { id: "off", label: "Uncapped" }];

const raw = window.requestAnimationFrame.bind(window);
let choice: FpsChoice = (() => { try { const v = localStorage.getItem(KEY); return v === "60" || v === "30" || v === "off" ? v : "auto"; } catch { return "auto"; } })();
let refreshMs = 1000 / 60;   // measured below
let intervalMs = 0;          // the time a frame stands for (0: every refresh)
let lastRun = -1e9;          // when the last drawn refresh was
let decidedAt = -1;          // the refresh the decision below is for
let decision = true;

function recompute(): void {
  if (choice === "off") { intervalMs = 0; return; }
  if (choice === "auto") {
    const hz = 1000 / refreshMs, n = Math.max(1, Math.ceil(hz / AUTO_MAX - 0.05));
    intervalMs = n <= 1 ? 0 : refreshMs * n;
    return;
  }
  const target = 1000 / Number(choice);
  intervalMs = target <= refreshMs * 1.05 ? 0 : target;
}

/** Whether the refresh at `t` draws (one decision per refresh, shared by every callback in it). */
function runs(t: number): boolean {
  if (t === decidedAt) return decision;
  decidedAt = t;
  if (intervalMs <= 0) { lastRun = t; decision = true; return true; }
  // (a little under the interval, so a refresh that comes a hair early is not skipped)
  if (t - lastRun >= intervalMs - refreshMs * 0.5) {
    // keep to the grid (no drift), unless far behind (a hidden tab, a long frame): then start again from now
    lastRun = t - lastRun > intervalMs * 3 ? t : lastRun + intervalMs;
    if (t - lastRun > refreshMs) lastRun = t;
    decision = true;
  } else decision = false;
  return decision;
}

window.requestAnimationFrame = function capped(cb: FrameRequestCallback): number {
  const tick = (t: number): void => { if (runs(t)) cb(t); else raw(tick); };
  return raw(tick);
};

// the screen's refresh: the median gap over a short run of uncapped refreshes, measured again when the window moves
// to another screen (a change of devicePixelRatio is the cue browsers give)
function measure(): void {
  const gaps: number[] = []; let prev = 0, n = 0;
  const step = (t: number): void => {
    if (prev) gaps.push(t - prev);
    prev = t;
    if (++n < 40) { raw(step); return; }
    gaps.sort((a, b) => a - b);
    const med = gaps[gaps.length >> 1] ?? 1000 / 60;
    if (med > 2 && med < 60) { refreshMs = med; recompute(); }
  };
  raw(step);
}
recompute();
measure();
try { matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => measure()); } catch { /* older browsers */ }
document.addEventListener("visibilitychange", () => { if (!document.hidden) { lastRun = -1e9; measure(); } });

export function fpsChoice(): FpsChoice { return choice; }
export function setFpsChoice(c: FpsChoice): void {
  choice = c; lastRun = -1e9;
  try { localStorage.setItem(KEY, c); } catch { /* private */ }
  recompute();
}
/** What the cap does now, for the settings panel ("72 fps on your 144 Hz screen"). */
export function fpsInfo(): { hz: number; fps: number } {
  const hz = Math.round(1000 / refreshMs);
  return { hz, fps: intervalMs > 0 ? Math.round(1000 / intervalMs) : hz };
}
// (tests and the settings panel on other pages reach it without importing)
(window as unknown as { odFps?: unknown }).odFps = { fpsChoice, setFpsChoice, fpsInfo };
