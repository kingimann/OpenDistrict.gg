// What a level unlocks (owner, 2026-12-17: "can you show when character levels up, what he has unlocked. etc"). The
// server lists every level-gated thing (092: GET /api/empire/levels `unlocks`; an XP answer's `unlocked`); this shows
// them: a card when you level up (what just opened, and what the next level brings) and the road of every level.
// Self-contained (its own styles), so the map and the scenes share it.

export interface Unlock { level: number; kind: string; name: string; more: boolean }

const KIND: Record<string, [string, string]> = {
  property: ["🏢", "Property you can buy"], home: ["🏠", "Home"], business: ["🏪", "Business"], job: ["💼", "Job"],
  vehicle: ["🚗", "Vehicle"], licence: ["📜", "Licence"], course: ["🎓", "Course"], contract: ["📝", "Contract"],
  research: ["🔬", "Research"], contact: ["🤝", "Contact"], rank: ["⭐", "Rank"],
};
const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const kindOf = (k: string): [string, string] => KIND[k] ?? ["✨", "Unlock"];

let styled = false;
function style(): void {
  if (styled) return;
  styled = true;
  const el = document.createElement("style");
  el.textContent = `
.lu-wrap { position: fixed; inset: 0; z-index: 2000; display: grid; place-items: center; background: rgba(6, 9, 14, .55); padding: 16px;
  animation: lu-in .25s ease-out; font-family: system-ui, sans-serif; color: #eef3f8; }
.lu-card { width: min(440px, 100%); max-height: min(86vh, 720px); display: flex; flex-direction: column; border-radius: 22px; overflow: hidden;
  background: linear-gradient(160deg, rgba(40, 52, 68, .82), rgba(18, 24, 33, .9)); border: 1px solid rgba(255, 255, 255, .14);
  box-shadow: 0 24px 60px rgba(0, 0, 0, .5); -webkit-backdrop-filter: blur(18px) saturate(1.35); backdrop-filter: blur(18px) saturate(1.35); }
.lu-head { padding: 22px 22px 14px; text-align: center; background: radial-gradient(120% 90% at 50% 0%, rgba(79, 209, 197, .28), transparent 70%); }
.lu-head small { display: block; letter-spacing: .22em; font-size: 11px; font-weight: 800; color: #4fd1c5; text-transform: uppercase; }
.lu-head b { display: block; font-size: 54px; line-height: 1.05; font-weight: 900; margin: 4px 0 2px; text-shadow: 0 4px 24px rgba(79, 209, 197, .45);
  animation: lu-pop .5s cubic-bezier(.2, 1.6, .4, 1); }
.lu-head span { font-size: 16px; font-weight: 700; color: #ffd27a; }
.lu-body { padding: 4px 18px 8px; overflow: auto; }
.lu-body h4 { margin: 14px 4px 8px; font-size: 11px; letter-spacing: .14em; text-transform: uppercase; color: #9fb0c2; font-weight: 800; }
.lu-list { display: grid; gap: 6px; margin: 0; padding: 0; list-style: none; }
.lu-list li { display: flex; align-items: center; gap: 10px; padding: 9px 12px; border-radius: 12px; background: rgba(255, 255, 255, .06);
  border: 1px solid rgba(255, 255, 255, .07); animation: lu-in .3s ease-out both; }
.lu-list li i { font-style: normal; font-size: 20px; width: 26px; text-align: center; }
.lu-list li b { display: block; font-size: 14px; }
.lu-list li em { display: block; font-style: normal; font-size: 11px; color: #9fb0c2; }
.lu-list.next li { opacity: .72; background: rgba(255, 255, 255, .03); }
.lu-none { margin: 10px 4px; color: #9fb0c2; font-size: 13px; }
.lu-foot { display: flex; gap: 8px; padding: 12px 18px 18px; }
.lu-foot button { flex: 1; padding: 12px; border-radius: 12px; border: 1px solid rgba(255, 255, 255, .14); background: rgba(255, 255, 255, .08);
  color: inherit; font: 700 14px system-ui, sans-serif; cursor: pointer; }
.lu-foot button.go { background: #4fd1c5; color: #08221f; border-color: transparent; }
.lu-road { display: grid; gap: 8px; }
.lu-lv { display: grid; grid-template-columns: 44px 1fr; gap: 10px; align-items: start; padding: 10px; border-radius: 14px; background: rgba(255, 255, 255, .04); }
.lu-lv > b { display: grid; place-items: center; height: 36px; border-radius: 10px; background: rgba(255, 255, 255, .08); font-size: 15px; }
.lu-lv.done > b { background: rgba(79, 209, 197, .22); color: #4fd1c5; }
.lu-lv.now { outline: 2px solid #ffd27a; }
.lu-lv.now > b { background: #ffd27a; color: #2a1e00; }
.lu-lv .t { font-size: 12px; font-weight: 800; color: #ffd27a; margin-bottom: 4px; }
.lu-lv .t s { text-decoration: none; color: #9fb0c2; font-weight: 600; margin-left: 6px; }
.lu-chips { display: flex; flex-wrap: wrap; gap: 5px; }
.lu-chips span { font-size: 12px; padding: 4px 8px; border-radius: 999px; background: rgba(255, 255, 255, .07); white-space: nowrap; }
.lu-lv:not(.done) .lu-chips span { opacity: .7; }
@keyframes lu-in { from { opacity: 0; transform: translateY(8px); } }
@keyframes lu-pop { from { transform: scale(.4); opacity: 0; } }`;
  document.head.append(el);
}

function item(u: Unlock, i: number): string {
  const [icon, label] = kindOf(u.kind);
  return `<li style="animation-delay:${Math.min(i, 12) * 45}ms"><i>${icon}</i><span><b>${esc(u.name)}</b><em>${label}${u.more ? " · needs more than the level" : ""}</em></span></li>`;
}
// The first level above `level` that unlocks something, and what.
export function nextUnlocks(all: Unlock[], level: number): { level: number; items: Unlock[] } | null {
  const lv = all.filter((u) => u.level > level).reduce((m, u) => Math.min(m, u.level), Infinity);
  return lv === Infinity ? null : { level: lv, items: all.filter((u) => u.level === lv) };
}
// What levels after `from` up to `to` opened.
export const unlockedBetween = (all: Unlock[], from: number, to: number): Unlock[] => all.filter((u) => u.level > from && u.level <= to);

function overlay(html: string): HTMLElement {
  style();
  document.querySelector(".lu-wrap")?.remove();
  const wrap = document.createElement("div");
  wrap.className = "lu-wrap";
  wrap.innerHTML = html;
  wrap.addEventListener("click", (e) => { if (e.target === wrap || (e.target as HTMLElement).closest("[data-lu-close]")) wrap.remove(); });
  document.body.append(wrap);
  return wrap;
}

// The card when you level up: the new level and title, what it unlocked, what the next level brings.
// (`known`: the unlocks are known; false when the server gave none, so nothing is said about them)
export function showLevelUp(level: number, title: string, unlocked: Unlock[], all: Unlock[] | null, titleOf?: (lv: number) => string, known = all !== null): void {
  const next = all ? nextUnlocks(all, level) : null;
  const wrap = overlay(`<div class="lu-card" role="dialog" aria-label="Level up">
    <div class="lu-head"><small>Level up</small><b>${level}</b>${title ? `<span>${esc(title)}</span>` : ""}</div>
    <div class="lu-body">
      ${unlocked.length ? `<h4>Unlocked</h4><ul class="lu-list">${unlocked.map(item).join("")}</ul>` : known ? `<h4>Unlocked</h4><p class="lu-none">Nothing new at this level, but your title went up. Keep going!</p>` : ""}
      ${next ? `<h4>Next at level ${next.level}</h4><ul class="lu-list next">${next.items.slice(0, 6).map(item).join("")}</ul>${next.items.length > 6 ? `<p class="lu-none">and ${next.items.length - 6} more</p>` : ""}` : ""}
    </div>
    <div class="lu-foot">${all ? `<button type="button" data-lu-road>All levels</button>` : ""}<button type="button" class="go" data-lu-close>Nice</button></div>
  </div>`);
  wrap.querySelector("[data-lu-road]")?.addEventListener("click", () => showRoadmap(level, all ?? [], titleOf));
}

// Every level that unlocks something: done, where you are, and what is ahead.
export function showRoadmap(level: number, all: Unlock[], titleOf?: (lv: number) => string): void {
  const levels = [...new Set(all.map((u) => u.level))].sort((a, b) => a - b);
  if (!levels.includes(level)) levels.push(level), levels.sort((a, b) => a - b);
  const rows = levels.map((lv) => {
    const its = all.filter((u) => u.level === lv), t = titleOf?.(lv) ?? "";
    return `<div class="lu-lv${lv < level ? " done" : lv === level ? " now done" : ""}"${lv === level ? ' data-now="1"' : ""}><b>${lv}</b><div>
      <div class="t">${lv === level ? "You are here" : lv < level ? "Unlocked" : `Level ${lv}`}${t ? `<s>${esc(t)}</s>` : ""}</div>
      <div class="lu-chips">${its.length ? its.map((u) => `<span title="${esc(kindOf(u.kind)[1])}">${kindOf(u.kind)[0]} ${esc(u.name)}</span>`).join("") : "<span>Your current level</span>"}</div></div></div>`;
  }).join("");
  const wrap = overlay(`<div class="lu-card" role="dialog" aria-label="Levels">
    <div class="lu-head"><small>Your level</small><b>${level}</b>${titleOf?.(level) ? `<span>${esc(titleOf(level))}</span>` : ""}</div>
    <div class="lu-body"><h4>What each level unlocks</h4><div class="lu-road">${rows || '<p class="lu-none">Nothing to show yet.</p>'}</div></div>
    <div class="lu-foot"><button type="button" class="go" data-lu-close>Close</button></div>
  </div>`);
  wrap.querySelector<HTMLElement>("[data-now]")?.scrollIntoView({ block: "center" });
}
