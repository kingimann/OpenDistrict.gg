// The game's settings (the game menu's Settings): for now the frame rate (framecap.ts; owner, 2026-12-18, on a 144 Hz
// monitor: "would caping the frame rate to 60 fps help?"). A small glass panel over the page; the choice is kept on
// this device and applies on every page (the map, extraction, zombies, the casino, fights) at once.
import { FPS_CHOICES, fpsChoice, fpsInfo, setFpsChoice } from "./framecap.js";

let el: HTMLDivElement | null = null;
export function openSettings(): void {
  styles();
  el?.remove();
  el = document.createElement("div");
  el.className = "ods";
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-label", "Settings");
  const render = (): void => {
    const i = fpsInfo(), c = fpsChoice();
    el!.innerHTML = `<div class="ods-card"><header><h2>Settings</h2><button type="button" class="ods-x" data-close aria-label="Close">✕</button></header>
      <h3>Frame rate</h3>
      <div class="ods-row">${FPS_CHOICES.map((o) => `<button type="button" class="ods-opt${o.id === c ? " on" : ""}" data-fps="${o.id}">${o.label}</button>`).join("")}</div>
      <h3>Account</h3>
      <div class="ods-list">${[["properties", "My properties"], ["legend", "Map key"], ["profile", "Profile"], ["ledger", "Transactions"], ["leaderboard", "Leaderboard"], ["news", "What's new"], ["fullscreen", document.fullscreenElement ? "Exit full screen" : "Full screen"], ["signout", "Sign out"]]
        .map(([v, l]) => `<button type="button" class="ods-item${v === "signout" ? " out" : ""}" data-menu="${v}">${l}</button>`).join("")}</div>
      <p class="ods-note">Now ${i.fps} fps on your ${i.hz} Hz screen. Auto picks a steady rate that divides your screen's refresh evenly (72 fps on 144 Hz), which feels smoother than chasing every refresh.</p></div>`;
  };
  render();
  el.addEventListener("click", (e) => {
    const t = e.target as HTMLElement;
    const f = t.closest<HTMLElement>("[data-fps]")?.dataset.fps;
    if (f) { setFpsChoice(f as Parameters<typeof setFpsChoice>[0]); render(); return; }
    // (the old ☰ dropdown's items: app.ts runs them; owner, 2026-12-18: "i want this menu removed too")
    const v = t.closest<HTMLElement>("[data-menu]")?.dataset.menu;
    if (v) { el?.remove(); el = null; window.dispatchEvent(new CustomEvent("od-menu", { detail: v })); return; }
    if (t.closest("[data-close]") || t === el) { el?.remove(); el = null; }
  });
  addEventListener("keydown", function esc(e) { if (e.key === "Escape" && el) { el.remove(); el = null; removeEventListener("keydown", esc); } });
  document.body.append(el);
  // (the screen's refresh is measured over the first moments: show the numbers again once it is known)
  setTimeout(() => { if (el?.isConnected) render(); }, 900);
}

let styled = false;
function styles(): void {
  if (styled) return; styled = true;
  const s = document.createElement("style");
  s.textContent = `
.ods { position: fixed; inset: 0; z-index: 2147482000; display: grid; place-items: center; background: rgba(6,8,12,.55); font: 15px/1.4 system-ui, sans-serif; color: #f2efe8; }
.ods-card { width: min(460px, 92vw); padding: 20px 22px; border-radius: 22px; background: rgba(24,30,40,.78); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); border: 1px solid rgba(255,255,255,.14); box-shadow: 0 30px 80px rgba(0,0,0,.5); }
.ods-card header { display: flex; align-items: center; justify-content: space-between; }
.ods-card h2 { margin: 0; font-size: 22px; } .ods-card h3 { margin: 16px 0 8px; font-size: 13px; text-transform: uppercase; letter-spacing: .1em; color: #9fe7e0; }
.ods-x { border: 0; background: rgba(255,255,255,.1); color: #fff; width: 34px; height: 34px; border-radius: 50%; cursor: pointer; }
.ods-row { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; }
.ods-opt { min-height: 42px; border-radius: 999px; border: 1px solid rgba(255,255,255,.18); background: rgba(255,255,255,.08); color: #f2efe8; font: 700 14px system-ui, sans-serif; cursor: pointer; }
.ods-opt.on { background: #4fd1c5; color: #052a26; border-color: #4fd1c5; }
.ods-list { display: grid; grid-template-columns: repeat(2, 1fr); gap: 8px; }
.ods-item { min-height: 40px; border-radius: 12px; border: 1px solid rgba(255,255,255,.14); background: rgba(255,255,255,.06); color: #f2efe8; font: 600 14px system-ui, sans-serif; text-align: left; padding: 0 14px; cursor: pointer; }
.ods-item:hover { background: rgba(255,255,255,.12); } .ods-item.out { color: #ffb4a8; }
.ods-note { color: #a7a39b; font-size: 13px; margin: 12px 0 0; }
@media (max-width: 480px) { .ods-row { grid-template-columns: repeat(2, 1fr); } }
`;
  document.head.append(s);
}
