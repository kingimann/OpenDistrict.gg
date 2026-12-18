// The column of round buttons along the right of the map (owner, 2026-12-15: "Can you fix those buttons on the side").
// Each button used to be fixed at its own height, so a hidden one left a hole, they came in no particular order, and
// with the side panel open they showed through it while the zoom buttons floated beside it. Now they are one column,
// packed from the bottom: the game's (empire, training, phone, bag), a gap, then the map's (zoom, home, map key, find
// me). A hidden button takes no room. With the side panel open (wide screens) the column moves to its left; on a phone
// the bottom sheet covers it.

const GAME = ["btn-empire", "btn-train", "btn-phone", "btn-inv"];
const MAP = ["zoombtns", "btn-home", "btn-legend", "btn-findme"];

const CSS = `
#siderail { position: fixed; right: var(--s4); bottom: 64px; z-index: 4; display: flex; flex-direction: column;
  align-items: flex-end; gap: 10px; pointer-events: none; transition: right 0.18s ease-out; }
#siderail > * { position: relative !important; inset: auto !important; pointer-events: auto; flex: none; }
#siderail > .rail-gap { height: 6px; pointer-events: none; }
#siderail > .rail-gap:first-child, #siderail > .rail-gap:last-child { display: none; }
@media (min-width: 641px) and (pointer: fine) {
  body:has(#panel:not([hidden])) #siderail { right: calc(var(--s4) + min(400px, calc(100vw - 32px)) + 16px); }
}
/* only Locate stays (owner, 2026-12-18: "only keep locate in case player decides to move"): the map follows the
   character and the wheel or a pinch zooms; empire, training, phone and the bag are in the game menu, hotbar and keys */
#siderail :is(#btn-empire, #btn-train, #btn-phone, #btn-inv, #zoombtns, #btn-home, #btn-legend) { display: none !important; }
@media (max-width: 640px), (pointer: coarse) { #siderail { right: 10px; bottom: 60px; } }
body.tabbed #siderail { bottom: 44px; }
`;

export function initSideRail(): void {
  if (document.getElementById("siderail")) return;
  const style = document.createElement("style");
  style.textContent = CSS;
  document.head.appendChild(style);
  const rail = document.createElement("div");
  rail.id = "siderail";
  const gap = document.createElement("div");
  gap.className = "rail-gap";
  for (const id of GAME) {
    const e = document.getElementById(id);
    if (e) rail.appendChild(e);
  }
  rail.appendChild(gap);
  for (const id of MAP) {
    const e = document.getElementById(id);
    if (e) rail.appendChild(e);
  }
  document.body.appendChild(rail);
}
