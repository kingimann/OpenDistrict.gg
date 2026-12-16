// Styles for the errand games and the phone, put into the page once from the script (so they come with the script's
// own versioned build, and style.css stays as it is). Same design tokens as style.css.
let done = false;
export function injectGameStyles(): void {
  if (done) return;
  done = true;
  const el = document.createElement("style");
  el.id = "game-styles";
  el.textContent = CSS;
  document.head.appendChild(el);
}

const CSS = `
#game.errand { background: rgba(8, 9, 11, 0.985); }
.eg { display: flex; flex-direction: column; align-items: center; gap: var(--s3); width: min(420px, calc(100vw - 32px)); }
.eg-foot { display: flex; align-items: center; justify-content: space-between; width: min(420px, calc(100vw - 32px)); }
.eg-pay { color: var(--muted); font-size: 13px; }
.eg-count { color: var(--muted); font-size: 13px; min-height: 18px; }
.eg button { touch-action: manipulation; }

.eg-parcel { display: flex; align-items: center; gap: 10px; padding: 10px 16px; border-radius: var(--r1); background: #6b5233;
  border: 2px dashed #c9a46a; color: #fff3dc; box-shadow: 0 6px 18px rgba(0,0,0,.4); }
.eg-parcel b { font-size: 12px; text-transform: uppercase; letter-spacing: 1px; opacity: .8; }
.eg-parcel span { font-family: var(--serif); font-size: 26px; }
.eg-doors { display: grid; grid-template-columns: repeat(var(--cols, 3), 1fr); gap: 10px; width: 100%; }
.eg-door { position: relative; height: 92px; border-radius: 10px 10px 2px 2px; border: 2px solid #4a3a28; padding: 0;
  background: linear-gradient(180deg, #5b3f2a, #3d2a1c); color: var(--text); cursor: pointer; }
.eg-door i { position: absolute; right: 10px; top: 50%; width: 8px; height: 8px; border-radius: 50%; background: var(--gold); }
.eg-door span { position: absolute; left: 50%; top: 12px; transform: translateX(-50%); padding: 2px 8px; border-radius: 4px;
  background: #e9e2d0; color: #1b1e24; font-weight: 700; font-size: 16px; white-space: nowrap; }
.eg-door.right { border-color: var(--ok); box-shadow: 0 0 0 3px rgba(76,154,98,.5); }
.eg-door.wrong { border-color: var(--blood-hi); box-shadow: 0 0 0 3px rgba(207,58,48,.5); }

.eg-list { display: flex; flex-wrap: wrap; justify-content: center; gap: 6px; padding: 12px; border-radius: var(--r1);
  background: #efe8d6; color: #1b1e24; min-height: 52px; max-width: 100%; }
.eg-list span { padding: 4px 10px; border-radius: 99px; background: #fff; border: 1px solid #c9bfa6; font-weight: 600; }
.eg-shelf { display: grid; grid-template-columns: repeat(var(--cols, 3), 1fr); gap: 6px; width: 100%; padding: 8px;
  border-radius: var(--r1); background: #2a2016; border-bottom: 6px solid #4a3a28; }
.eg-shelf button { min-height: 46px; padding: 4px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface-3);
  font-size: 13px; cursor: pointer; }
.eg-shelf button.picked { background: var(--gold-soft); border-color: var(--gold); color: var(--gold-hi); }

.eg-pipes { --cell: min(54px, calc((100vw - 96px) / var(--n))); display: grid;
  grid-template-columns: 24px repeat(var(--n), var(--cell)) 24px; grid-auto-rows: var(--cell); gap: 2px; align-items: center; }
.eg-pipe { width: var(--cell); height: var(--cell); padding: 0; border-radius: 6px; border: 1px solid var(--line);
  background: #1a1d22; cursor: pointer; }
.eg-pipe svg { width: 100%; height: 100%; transition: transform .1s; }
.eg-pipe line { stroke: #7d8592; stroke-width: 22; stroke-linecap: square; }
.eg-pipe circle { fill: #7d8592; }
.eg-pipe.wet line, .eg-pipe.wet circle { stroke: #3d8fd6; fill: #3d8fd6; }
.eg-pipes.through .eg-pipe.wet { border-color: #3d8fd6; }
.eg-end { display: grid; place-items: center; }
.eg-tap, .eg-drain { display: block; width: 20px; height: 20px; border-radius: 4px; }
.eg-tap { background: #3d8fd6; clip-path: polygon(0 20%, 70% 20%, 70% 0, 100% 50%, 70% 100%, 70% 80%, 0 80%); }
.eg-drain { background: repeating-linear-gradient(90deg, #9aa3b0 0 3px, #2b2f36 3px 6px); border-radius: 50%; }

.eg-track { position: relative; width: 100%; height: 44px; border-radius: 22px; background: var(--surface-3); overflow: hidden;
  border: 1px solid var(--line); }
.eg-rail { position: absolute; left: 20px; right: 20px; top: 0; bottom: 0; }
.eg-zone { position: absolute; top: 0; bottom: 0; background: rgba(76,154,98,.55); border-left: 2px solid var(--ok); border-right: 2px solid var(--ok); }
.eg-marker { position: absolute; top: 6px; width: 32px; height: 32px; margin-left: -16px; border-radius: 50%;
  background: var(--gold); border: 3px solid #1b1e24; box-shadow: 0 2px 8px rgba(0,0,0,.5); }
.eg-marker.dog { border-radius: 45% 45% 50% 50%; background: #b07a46; }
.eg-marker.box { border-radius: 4px; background: #9c7a4c; }

.eg-paper { width: min(260px, 70vw); min-height: 120px; padding: 18px; border-radius: 4px; background: #f4efe2; color: #1b1e24;
  font-family: var(--serif); font-size: 20px; display: grid; place-items: center; box-shadow: 0 8px 24px rgba(0,0,0,.5);
  background-image: repeating-linear-gradient(180deg, transparent 0 22px, rgba(60,80,140,.12) 22px 23px); }
.eg-paper.in { animation: eg-in .18s ease-out; }
@keyframes eg-in { from { transform: translateY(-12px) rotate(-2deg); opacity: 0; } }
.eg-trays { display: grid; grid-template-columns: repeat(var(--cols, 3), 1fr); gap: 8px; width: 100%; }
.eg-trays button { min-height: 58px; border-radius: 6px; border: 1px solid #4a3a28; background: linear-gradient(180deg, #3a2e22, #2a2118);
  color: var(--text); font-weight: 600; cursor: pointer; }
/* ---- the phone (client/src/phone.ts): our own four phones */
#btn-phone { position: fixed; right: var(--s4); bottom: 372px; z-index: 4; background: var(--surface); width: 44px; height: 44px; }
#btn-phone svg { width: 22px; height: 22px; color: var(--gold); }
#btn-phone b { position: absolute; top: -4px; right: -4px; min-width: 18px; height: 18px; padding: 0 4px; border-radius: 9px;
  background: var(--blood-hi); color: #fff; font-size: 11px; line-height: 18px; }
@media (max-width: 640px), (pointer: coarse) { #btn-phone { right: 10px; bottom: 172px; } }
body:has(#panel:not([hidden])) #btn-phone { display: none; }
/* while the phone is open, messages show at the top, clear of the phone's own buttons */
body:has(#phone:not([hidden])) #toasts { top: 12px; bottom: auto; z-index: 36; }
#phone { position: fixed; inset: 0; z-index: 35; display: flex; flex-direction: column; align-items: center; justify-content: center;
  gap: 10px; background: rgba(8, 9, 11, 0.78); padding: 12px; }
.ph-under { display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 8px; max-width: min(460px, 100%);
  color: var(--muted); font-size: 12px; text-align: center; }
.ph-under > div { display: flex; gap: 6px; flex-wrap: wrap; justify-content: center; }
.ph-info { width: 100%; }
.ph-stage { --scale: 1; display: flex; justify-content: center; max-height: calc(100vh - 110px); }
.ph-dev { position: relative; display: flex; flex-direction: column; align-items: center; color: #e9e6df; touch-action: manipulation; }
.ph-dev button { font: inherit; cursor: pointer; }
.ph-screen { position: relative; overflow: hidden; display: flex; flex-direction: column; }
.ph-body { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
.ph-status { display: flex; justify-content: space-between; align-items: center; padding: 2px 6px; font-size: 11px; gap: 6px; }
.ph-batt { position: relative; display: inline-flex; align-items: center; gap: 3px; }
.ph-batt i { display: inline-block; width: 18px; height: 9px; border: 1.5px solid currentColor; border-radius: 2px;
  background: linear-gradient(90deg, currentColor var(--lvl), transparent var(--lvl)); }
.ph-batt.low { color: #e0564c; }
.ph-bolt { display: inline-block; width: 7px; height: 10px; background: #f2c94c; clip-path: polygon(60% 0, 0 60%, 45% 60%, 35% 100%, 100% 38%, 55% 38%); }
.ph-signal i { display: inline-block; width: 3px; margin-right: 1px; background: currentColor; vertical-align: bottom; }
.ph-signal i:nth-child(1) { height: 4px; } .ph-signal i:nth-child(2) { height: 6px; } .ph-signal i:nth-child(3) { height: 8px; } .ph-signal i:nth-child(4) { height: 10px; }
.ph-title { font-weight: 700; padding: 6px 8px 4px; font-size: 14px; }
.ph-list { list-style: none; margin: 0; padding: 0; }
.ph-list li { display: flex; align-items: center; justify-content: space-between; gap: 8px; padding: 7px 8px; cursor: pointer;
  border-bottom: 1px solid rgba(127,127,127,.18); font-size: 13px; }
.ph-list li div { display: flex; flex-direction: column; min-width: 0; }
.ph-list li small { opacity: .72; font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
.ph-list li span { flex: none; font-weight: 600; font-size: 12px; }
.ph-list.small li { padding: 4px 8px; cursor: default; }
.ph-empty-list, .ph-help, .ph-gone { padding: 8px; margin: 0; font-size: 12px; opacity: .8; }
.ph-gone { color: #e0564c; opacity: 1; }
.ph-btn { margin: 6px 8px; padding: 6px 10px; border-radius: 6px; border: 1px solid rgba(127,127,127,.45); background: rgba(127,127,127,.16);
  color: inherit; font-size: 12px; font-weight: 600; }
.ph-btn.gold { background: var(--gold); color: #17140c; border-color: var(--gold); }
.ph-big { padding: 4px 8px 8px; font-size: 18px; font-weight: 700; }
.ph-msg { height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; gap: 6px; padding: 12px; }
.ph-msg.dead { background: #050505; color: #777; }
.ph-battery-empty { width: 46px; height: 22px; border: 3px solid #c43c32; border-radius: 4px; position: relative; }
.ph-battery-empty::after { content: ""; position: absolute; right: -8px; top: 5px; width: 4px; height: 8px; background: #c43c32; }
.ph-crack { position: absolute; inset: 0; pointer-events: none; background:
  linear-gradient(115deg, transparent 48%, rgba(255,255,255,.7) 49%, transparent 50%),
  linear-gradient(35deg, transparent 58%, rgba(255,255,255,.55) 59%, transparent 60%),
  linear-gradient(160deg, transparent 30%, rgba(255,255,255,.5) 31%, transparent 32%); }
.ph-calling { display: flex; flex-direction: column; align-items: center; gap: 6px; padding: 18px 10px; text-align: center; font-size: 13px; }
.ph-calling p { margin: 0; }
.ph-avatar { width: 54px; height: 54px; border-radius: 50%; display: grid; place-items: center; font-size: 24px; font-weight: 700;
  background: rgba(127,127,127,.3); }
.ph-note { display: flex; gap: 4px; padding: 0 8px; }
.ph-note input { flex: 1; min-width: 0; padding: 5px 7px; border-radius: 5px; border: 1px solid rgba(127,127,127,.5); background: rgba(0,0,0,.2); font-size: 12px; }
.ph-note .ph-btn { margin: 0; }
.ph-map { display: block; width: calc(100% - 16px); margin: 0 8px; border-radius: 6px; aspect-ratio: 1; }
.ph-photos { display: grid; grid-template-columns: repeat(3, 1fr); gap: 4px; padding: 4px 8px; }
.ph-photos img { width: 100%; aspect-ratio: 3/4; object-fit: cover; border-radius: 4px; }
.ph-says { display: flex; gap: 4px; }
.ph-says button { padding: 3px 6px; border-radius: 5px; border: 1px solid rgba(127,127,127,.5); background: rgba(127,127,127,.15); color: inherit; font-size: 11px; }
.ph-list li.ph-to { flex-wrap: wrap; cursor: default; }
.ph-models { list-style: none; margin: 0; padding: 0 6px; }
.ph-models li { display: flex; align-items: center; gap: 8px; padding: 6px 2px; border-bottom: 1px solid rgba(127,127,127,.2); }
.ph-models li div { flex: 1; display: flex; flex-direction: column; min-width: 0; font-size: 12px; }
.ph-models small { opacity: .75; font-size: 10.5px; }
.ph-models .ph-btn { margin: 0; flex: none; }
.ph-have { font-size: 11px; color: var(--green-text); flex: none; }
.ph-mini { flex: none; width: 18px; height: 32px; border-radius: 4px; border: 2px solid #777; background: #222; }
.ph-mini.tier1 { height: 26px; border-radius: 6px 6px 3px 3px; background: linear-gradient(#8a2c2a 48%, #333 52%); }
.ph-mini.tier2 { background: linear-gradient(#5d8a6a 45%, #444 45%); }
.ph-mini.tier3 { border-width: 3px 2px 5px; }
.ph-mini.tier4 { width: 17px; border-width: 1px; border-radius: 5px; background: linear-gradient(140deg, #2b3550, #101318); }
.ph-empty { width: min(340px, calc(100vw - 32px)); max-height: calc(100vh - 120px); overflow-y: auto; background: var(--surface);
  border: 1px solid var(--line); border-radius: var(--r3); padding: 8px 4px; }

/* tier 1: a flip phone, open: a lid with a small amber screen, a hinge, a base with soft keys and a keypad */
.ph-dev.flip { width: 220px; }
.flip .ph-lid { width: 210px; height: 236px; padding: 22px 16px 10px; border-radius: 34px 34px 10px 10px;
  background: linear-gradient(160deg, #9c3330, #5e1a19); box-shadow: inset 0 2px 0 rgba(255,255,255,.18), 0 10px 30px rgba(0,0,0,.6);
  display: flex; flex-direction: column; align-items: center; gap: 6px; }
.flip .ph-ear { width: 38px; height: 5px; border-radius: 3px; background: #2a0c0b; }
.flip .ph-screen { width: 172px; height: 176px; border: 6px solid #1d0908; border-radius: 6px; background: #c8b98a; color: #2b2410;
  font-family: ui-monospace, "Courier New", monospace; }
.flip .ph-brand, .bar .ph-brand { font-size: 9px; letter-spacing: 2px; text-transform: uppercase; opacity: .7; }
.flip .ph-hinge { width: 190px; height: 14px; border-radius: 7px; background: linear-gradient(#3a1110, #6e2523, #3a1110); margin: -2px 0; z-index: 1; }
.flip .ph-base { width: 210px; padding: 14px 14px 18px; border-radius: 10px 10px 30px 30px;
  background: linear-gradient(200deg, #8f2e2b, #571817); box-shadow: 0 10px 30px rgba(0,0,0,.6); }
.flip .ph-list li.on, .bar .ph-list li.on { background: #2b2410; color: #c8b98a; }
.flip .ph-list li, .bar .ph-list li { border-bottom-color: rgba(43,36,16,.25); padding: 4px 6px; font-size: 12px; }
.flip .ph-status, .bar .ph-status { border-bottom: 1px solid rgba(43,36,16,.35); }

/* tier 2: a candy bar keypad phone with a small colour screen */
.ph-dev.bar { width: 216px; padding: 16px 14px 18px; border-radius: 26px; background: linear-gradient(170deg, #5a5f66, #2c3036);
  box-shadow: inset 0 2px 0 rgba(255,255,255,.15), 0 10px 30px rgba(0,0,0,.6); gap: 8px; }
.bar .ph-ear { width: 44px; height: 5px; border-radius: 3px; background: #1a1c20; }
.bar .ph-screen { width: 180px; height: 210px; border: 7px solid #15171a; border-radius: 6px; background: #d5e6c9; color: #1e2b18; }
.bar .ph-list li.on { background: #2f5a3a; color: #e9f3e1; }

/* keypads (tiers 1 and 2) */
.ph-softkeys { display: grid; grid-template-columns: minmax(0, 1fr) 64px minmax(0, 1fr); align-items: center; gap: 5px; width: 100%; }
.ph-soft { height: 24px; min-width: 0; padding: 0 2px; border-radius: 12px; border: 0; background: rgba(0,0,0,.35); color: #eee; font-size: 10px; overflow: hidden; }
.ph-nav { display: grid; grid-template-rows: 20px 30px 20px; justify-items: center; }
.ph-nav button { width: 64px; border: 0; background: rgba(0,0,0,.35); color: #ddd; font-size: 9px; padding: 0; }
.ph-nav button:first-child { border-radius: 32px 32px 0 0; }
.ph-nav button:last-child { border-radius: 0 0 32px 32px; }
.ph-nav .ph-okk { width: 30px; height: 30px; border-radius: 50%; background: #bfbfbf; box-shadow: 0 0 0 4px rgba(0,0,0,.35); }
.ph-callkeys { display: flex; justify-content: space-between; width: 100%; margin: 6px 0; }
.ph-callkeys button { width: 52px; height: 24px; border-radius: 12px; border: 0; display: grid; place-items: center; color: #fff; }
.ph-callkeys svg { width: 14px; height: 14px; }
.ph-green { background: #2f8a4c; }
.ph-red { background: #b3352d; }
.ph-red svg { transform: rotate(135deg); }
.ph-keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 5px; width: 100%; }
.ph-keys button { height: 26px; border-radius: 9px; border: 0; background: rgba(0,0,0,.32); color: #f1ede4; font-weight: 700; font-size: 13px; }
.ph-keys button.hit { background: rgba(0,0,0,.5); }

/* tier 3: an early smartphone: thick bezels, a round home button */
.ph-dev.slab { width: 262px; padding: 30px 12px 16px; border-radius: 34px; background: linear-gradient(160deg, #1d1f23, #0a0b0d);
  border: 2px solid #3a3d44; box-shadow: 0 12px 34px rgba(0,0,0,.65); gap: 12px; }
.slab .ph-ear { position: absolute; top: 13px; width: 50px; height: 5px; border-radius: 3px; background: #2c2f35; }
.slab .ph-screen { width: 234px; height: 370px; background: linear-gradient(180deg, #24324a, #121822); border: 1px solid #000; color: #eef; }
.ph-homebtn { width: 40px; height: 40px; border-radius: 50%; border: 2px solid #3e424a; background: #111317; }
.ph-homebtn::after { content: ""; display: block; width: 12px; height: 12px; margin: auto; border: 1.5px solid #6a6f79; border-radius: 3px; }

/* tier 4: a modern smartphone: thin bezels, a camera hole, a gesture bar */
.ph-dev.glass { width: 262px; padding: 8px; border-radius: 40px; background: linear-gradient(140deg, #4d5566, #1a1d24 40%, #2b3140);
  box-shadow: 0 0 0 1px #6b7385, 0 12px 34px rgba(0,0,0,.65); }
.glass .ph-hole { position: absolute; top: 18px; left: 50%; width: 11px; height: 11px; margin-left: -5px; border-radius: 50%; background: #000; z-index: 2;
  box-shadow: inset 0 0 0 2px #1b2030; }
.glass .ph-screen { width: 246px; height: 500px; border-radius: 33px; background: radial-gradient(120% 70% at 20% 0%, #3b2d5c, #12131c 55%), #12131c; color: #f2f0f6; }
.glass .ph-status { padding: 10px 22px 4px; }
.glass .ph-status > span:nth-child(2) { order: -1; margin-right: auto; }
.glass .ph-status .ph-signal { margin-left: auto; }
.ph-gesture { position: absolute; bottom: 14px; left: 50%; width: 96px; margin-left: -48px; height: 5px; border-radius: 3px; border: 0;
  background: rgba(255,255,255,.75); z-index: 2; }

/* the smartphones' home screen: a grid of apps */
.ph-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px 4px; padding: 14px 8px; }
.ph-app { position: relative; display: flex; flex-direction: column; align-items: center; gap: 4px; border: 0; background: none; color: inherit; padding: 0; }
.ph-app i { width: 44px; height: 44px; border-radius: 11px; display: grid; place-items: center; color: #fff; box-shadow: 0 2px 6px rgba(0,0,0,.35); }
.slab .ph-app i { border-radius: 9px; background-image: linear-gradient(rgba(255,255,255,.28), transparent 55%) !important; }
.glass .ph-app i { border-radius: 14px; }
.ph-app svg { width: 24px; height: 24px; }
.ph-app span { font-size: 10.5px; }
.ph-dot { position: absolute; top: -4px; right: 8px; min-width: 17px; height: 17px; border-radius: 9px; background: #e0453a; color: #fff;
  font-size: 10px; line-height: 17px; }
@media (max-height: 700px) { .ph-stage { transform: scale(0.86); transform-origin: top center; margin-bottom: -60px; } }
/* ---- friends and parties (client/src/social.ts) */
#gm .gm-content > #social { flex: 1; min-height: 0; display: flex; flex-direction: column; }
#social .so-body { padding: 18px 26px 22px; }
.so-cols { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.15fr); gap: 22px; align-items: start; }
.so-col { min-width: 0; }
.so-detail { background: var(--surface-2); border: 1px solid var(--line); border-radius: var(--r3); padding: 14px 16px; min-height: 260px; position: sticky; top: 0; }
.so-empty { display: grid; place-items: center; text-align: center; gap: 6px; min-height: 220px; padding: 20px; }
.so-empty b { font-size: 16px; }
.so-hero { background: linear-gradient(140deg, rgba(212,168,74,.12), transparent 70%), var(--surface-2); border: 1px solid var(--line); border-radius: var(--r3); padding: 16px 18px; }
.so-hero > b { font-size: 18px; display: block; margin-bottom: 6px; }
.so-perks { margin: 0 0 14px; padding-left: 18px; color: var(--muted); font-size: 14px; line-height: 1.7; }
.so-bonus { display: flex; flex-direction: column; gap: 2px; margin: 4px 0 10px; padding: 10px 12px; border-radius: 10px; border: 1px dashed var(--line); font-size: 13px; color: var(--muted); }
.so-bonus b { color: var(--text); }
.so-bonus.on { border-style: solid; border-color: rgba(76,154,98,.6); background: rgba(76,154,98,.12); }
.so-bonus.on b { color: var(--ok); }
.so-crew-run, .so-crew-done { display: flex; flex-direction: column; gap: 4px; padding: 10px 12px; margin: 4px 0 8px; border-radius: 10px;
  background: var(--surface-2); border: 1px solid var(--line); font-size: 13px; }
.so-crew-run small, .so-crew-done small { color: var(--muted); }
.so-crew-done.ok { border-color: rgba(76,154,98,.6); } .so-crew-done.bad { border-color: rgba(201,74,74,.6); }
.so-bar { height: 6px; border-radius: 4px; background: var(--surface-3); overflow: hidden; }
.so-bar i { display: block; height: 100%; background: var(--gold); }
.so-crime { font-style: normal; font-size: 10px; text-transform: uppercase; letter-spacing: .08em; color: #e07a7a; border: 1px solid rgba(201,74,74,.5);
  border-radius: 4px; padding: 0 4px; margin-left: 4px; vertical-align: 2px; }
.so-crew li small { white-space: normal; }
.so-leave { margin-top: 14px; }
.so-detail .so-thread { max-height: 52vh; }
.so-detail .so-thread.party { max-height: 52vh; margin-top: 0; border-top: 0; padding-top: 0; min-height: 200px; }
@media (max-width: 760px) { .so-cols { grid-template-columns: 1fr; } .so-detail { position: static; min-height: 0; } #social .so-body { padding: 10px 12px 14px; } }
#party-hud { position: fixed; left: var(--s4); top: 92px; z-index: 4; width: 210px; background: rgba(18,19,23,.92); border: 1px solid var(--line);
  border-radius: 12px; box-shadow: var(--shadow); font-size: 13px; cursor: pointer; overflow: hidden; backdrop-filter: blur(6px); }
#party-hud header { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 7px 10px; border-bottom: 1px solid var(--line-soft);
  font-size: 11px; text-transform: uppercase; letter-spacing: .1em; color: var(--gold); }
#party-hud header em { font-style: normal; text-transform: none; letter-spacing: 0; color: var(--ok); font-weight: 600; }
#party-hud ul { list-style: none; margin: 0; padding: 4px 0; }
#party-hud li { display: flex; align-items: center; gap: 6px; padding: 4px 10px; }
#party-hud li:hover { background: var(--surface-3); }
#party-hud li b { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 600; }
#party-hud li small { color: var(--muted); }
body:has(#gm:not([hidden])) #party-hud { display: none; }
@media (max-width: 640px) { #party-hud { top: 70px; left: 8px; width: 170px; } }
.so-head { display: flex; align-items: center; justify-content: space-between; padding: 8px 10px; border-bottom: 1px solid var(--line); }
.so-tabs { display: flex; gap: 4px; }
.so-tabs button { border: 0; background: none; color: var(--muted); font-weight: 600; padding: 6px 10px; border-radius: 8px; cursor: pointer; }
.so-tabs button.on { background: var(--gold-soft); color: var(--gold-hi); }
.so-n { display: inline-block; min-width: 18px; padding: 0 5px; border-radius: 9px; background: var(--blood-hi); color: #fff; font-size: 11px; line-height: 18px; text-align: center; }
.so-body { flex: 1; overflow-y: auto; padding: 8px 12px 14px; overscroll-behavior: contain; }
.so-body h4 { margin: 12px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
.so-body .muted { color: var(--muted); font-size: 13px; }
.so-list { list-style: none; margin: 0; padding: 0; }
.so-list li { display: flex; align-items: center; gap: 8px; padding: 8px 4px; border-bottom: 1px solid var(--line-soft); }
.so-list li[data-card] { cursor: pointer; }
.so-list li div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.so-list li small { color: var(--muted); font-size: 12px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.so-row-acts { display: flex; gap: 4px; flex-wrap: wrap; justify-content: flex-end; }
.so-row-acts button { padding: 4px 8px; }
.so-dot { flex: none; display: inline-block; width: 9px; height: 9px; border-radius: 50%; background: #555; margin-right: 4px; }
.so-dot.on { background: var(--ok); box-shadow: 0 0 0 3px rgba(76,154,98,.25); }
.so-add, .so-send { display: flex; gap: 6px; margin: 6px 0; }
.so-add input, .so-send input, .so-invite select { flex: 1; min-width: 0; padding: 8px 10px; border-radius: 8px; border: 1px solid var(--line); background: var(--surface-2); }
.so-check { display: flex; align-items: center; gap: 8px; margin-top: 14px; font-size: 13px; color: var(--muted); }
.so-back { margin-bottom: 6px; }
.so-card { display: flex; align-items: center; gap: 12px; margin: 6px 0 10px; }
.so-card small { display: flex; align-items: center; color: var(--muted); font-size: 12px; }
.so-avatar { width: 56px; height: 56px; border-radius: 50%; display: grid; place-items: center; font-weight: 700; font-size: 18px;
  background: linear-gradient(140deg, var(--gold-dark), #3a2e1a); color: #fff3d6; }
.so-kv { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin: 0 0 12px; font-size: 13px; }
.so-kv dt { color: var(--muted); }
.so-kv dd { margin: 0; text-align: right; }
.so-acts { display: flex; flex-wrap: wrap; gap: 6px; }
button.bad { color: var(--red-text); }
.so-thread { display: flex; flex-direction: column; gap: 6px; max-height: 46vh; overflow-y: auto; padding: 4px 0; }
.so-thread.party { max-height: 30vh; margin-top: 10px; border-top: 1px solid var(--line-soft); padding-top: 8px; }
.so-msg { margin: 0; align-self: flex-start; max-width: 82%; padding: 6px 10px; border-radius: 12px 12px 12px 4px; background: var(--surface-3); font-size: 13px; overflow-wrap: anywhere; }
.so-msg.mine { align-self: flex-end; border-radius: 12px 12px 4px 12px; background: var(--gold-soft); }
.so-msg small { display: block; color: var(--faint); font-size: 10px; margin-top: 2px; }
.so-sys { margin: 0; align-self: center; color: var(--faint); font-size: 11px; }
.so-way { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin: 10px 0; font-size: 13px; }
.so-way span { flex: 1 1 100%; }
.so-invite { display: flex; gap: 6px; margin: 8px 0; }
#party-layer { position: fixed; inset: 0; z-index: 3; pointer-events: none; overflow: hidden; }
.pl-mark, .pl-way { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; margin: -9px 0 0 -40px; width: 80px; }
.pl-mark i { width: 18px; height: 18px; border-radius: 50%; background: #3fb6c9; border: 3px solid #0d2a30; box-shadow: 0 0 0 3px rgba(63,182,201,.35); }
.pl-mark.lead i { background: var(--gold); border-color: #3a2a08; box-shadow: 0 0 0 3px rgba(212,168,67,.4); }
.pl-mark.off { opacity: .55; }
.pl-mark span, .pl-way span { margin-top: 3px; padding: 1px 6px; border-radius: 6px; background: rgba(10,12,15,.85); color: #fff; font-size: 11px; font-weight: 600; white-space: nowrap; }
.pl-way i { width: 0; height: 0; border-left: 10px solid transparent; border-right: 10px solid transparent; border-top: 18px solid #e0567a; filter: drop-shadow(0 2px 3px rgba(0,0,0,.6)); }
/* other players, live (maplive.ts): a dot that moves along their trip, their name, a chat bubble or an emote over them */
#live-layer { position: fixed; inset: 0; pointer-events: none; z-index: 4; overflow: hidden; }
.lv-mark { position: absolute; left: 0; top: 0; display: flex; flex-direction: column; align-items: center; margin: -7px 0 0 -60px; width: 120px; pointer-events: auto; cursor: pointer; }
.lv-mark.me { pointer-events: none; }
.lv-mark i { width: 14px; height: 14px; border-radius: 50%; background: #b48cff; border: 3px solid #241a3a; box-shadow: 0 0 0 3px rgba(180,140,255,.3); }
.lv-mark.mate i { background: #3fb6c9; border-color: #0d2a30; box-shadow: 0 0 0 3px rgba(63,182,201,.35); }
.lv-mark.moving i { animation: lv-step .5s ease-in-out infinite alternate; } @keyframes lv-step { to { transform: translateY(-2px); } }
.lv-mark.far { margin-top: -5px; } .lv-mark.far i { width: 9px; height: 9px; border-width: 2px; }
.lv-mark span { margin-top: 3px; padding: 1px 7px; border-radius: 99px; background: rgba(12,14,20,.8); color: #e9e1ff; font: 700 11px system-ui; white-space: nowrap; }
.lv-mark span small { color: #b9b2a2; font-weight: 600; margin-left: 2px; }
.lv-mark.mate span { color: #9fe7f2; }
.lv-mark q { position: absolute; bottom: calc(100% - 4px); max-width: 180px; padding: 5px 9px; border-radius: 10px; background: #fff; color: #17130a; font: 600 12px/1.25 system-ui; quotes: none; box-shadow: 0 3px 10px rgba(0,0,0,.35); text-align: center; overflow-wrap: anywhere; animation: lv-pop .2s ease-out; }
.lv-mark q::after { content: ""; position: absolute; left: 50%; bottom: -6px; margin-left: -6px; border: 6px solid transparent; border-bottom: 0; border-top-color: #fff; }
.lv-mark .lv-emote { position: absolute; bottom: calc(100% + 2px); font-size: 26px; font-style: normal; animation: lv-pop .25s ease-out, lv-float 4s ease-out forwards; }
.lv-mark q + * { } .lv-mark .lv-emote + q { bottom: calc(100% + 34px); }
@keyframes lv-pop { from { transform: scale(.6); opacity: 0; } } @keyframes lv-float { to { transform: translateY(-10px); opacity: .2; } }
#live-card { position: fixed; z-index: 40; width: 160px; display: grid; gap: 4px; padding: 8px; border-radius: 12px; background: var(--surface, #15171c); border: 1px solid var(--line, rgba(255,255,255,.14)); box-shadow: 0 8px 24px rgba(0,0,0,.5); }
#live-card[hidden] { display: none; } #live-card b { font: 800 13px system-ui; padding: 0 2px 2px; }
#live-card button { text-align: left; padding: 6px 8px; border-radius: 8px; border: 1px solid var(--line, rgba(255,255,255,.12)); background: var(--surface-2, #1d2027); color: inherit; font: 600 13px system-ui; cursor: pointer; }
#live-card button.bad { color: #ff8a7e; }
#live-bar { position: fixed; left: 12px; bottom: calc(86px + env(safe-area-inset-bottom, 0px)); z-index: 6; display: flex; flex-direction: column-reverse; align-items: flex-start; gap: 6px; }
#live-bar[hidden] { display: none; }
#live-bar .lb-toggle { position: relative; width: 44px; height: 44px; border-radius: 50%; border: 1px solid var(--line, rgba(255,255,255,.15)); background: var(--surface, #15171c); font-size: 20px; cursor: pointer; box-shadow: 0 4px 14px rgba(0,0,0,.35); }
#live-bar .lb-toggle b { position: absolute; right: -4px; top: -4px; min-width: 18px; padding: 0 4px; border-radius: 99px; background: #b48cff; color: #17102a; font: 800 11px/18px system-ui; }
#live-bar .lb-toggle b:empty { display: none; }
#live-bar .lb-box { display: grid; gap: 6px; padding: 8px; border-radius: 12px; background: var(--surface, #15171c); border: 1px solid var(--line, rgba(255,255,255,.12)); box-shadow: 0 6px 20px rgba(0,0,0,.4); width: min(330px, calc(100vw - 24px)); }
#live-bar .lb-box[hidden] { display: none; }
#live-bar .lb-emotes { display: flex; gap: 4px; } #live-bar .lb-emotes button { flex: 1; font-size: 20px; padding: 4px 0; border-radius: 8px; border: 1px solid var(--line, rgba(255,255,255,.12)); background: var(--surface-2, #1d2027); cursor: pointer; }
#live-bar .lb-say { display: flex; gap: 6px; } #live-bar .lb-say input { flex: 1; min-width: 0; padding: 7px 9px; border-radius: 8px; border: 1px solid var(--line, rgba(255,255,255,.12)); background: var(--surface-2, #1d2027); color: inherit; font: 14px system-ui; }
/* ---- character and training (client/src/training.ts) */
#btn-train { position: fixed; right: var(--s4); bottom: 480px; z-index: 4; background: var(--surface); width: 44px; height: 44px; }
#btn-train svg { width: 22px; height: 22px; color: var(--gold); }
#btn-train b { position: absolute; top: -3px; right: -3px; width: 10px; height: 10px; border-radius: 50%; background: var(--ok); }
@media (max-width: 640px), (pointer: coarse) { #btn-train { right: 10px; bottom: 334px; } }
body:has(#panel:not([hidden])) #btn-train { display: none; }
#training { position: fixed; top: 76px; left: 16px; bottom: 16px; z-index: 30; width: min(400px, calc(100vw - 32px)); display: flex; flex-direction: column;
  background: var(--surface); border: 1px solid var(--line); border-radius: var(--r3); box-shadow: var(--shadow); overflow: hidden; }
@media (max-width: 640px) { #training { top: auto; left: 0; right: 0; bottom: 0; width: 100%; height: 82vh; border-radius: var(--r3) var(--r3) 0 0; } }
.tr-head { display: flex; align-items: center; gap: 12px; padding: 12px; border-bottom: 1px solid var(--line); }
.tr-head > div:nth-child(2) { flex: 1; min-width: 0; }
.tr-head small { color: var(--muted); font-size: 12px; }
.tr-figure { position: relative; flex: none; width: 46px; height: 64px; }
.tr-figure i { position: absolute; inset: 0; background: linear-gradient(var(--gold-dark), #3a2e1a);
  clip-path: polygon(50% 0, 64% 6%, 66% 22%, 58% 30%, 84% 36%, 92% 66%, 80% 66%, 74% 46%, 70% 100%, 54% 100%, 50% 70%, 46% 100%, 30% 100%, 26% 46%, 20% 66%, 8% 66%, 16% 36%, 42% 30%, 34% 22%, 36% 6%); }
.tr-figure span { position: absolute; left: 0; right: 0; bottom: -2px; text-align: center; font-size: 10px; font-weight: 700; color: var(--gold-hi); }
.tr-energy { height: 8px; border-radius: 4px; background: var(--surface-3); overflow: hidden; margin: 4px 0 2px; }
.tr-energy i { display: block; height: 100%; background: linear-gradient(90deg, #5fbf8f, #d4a843); }
.tr-body { flex: 1; overflow-y: auto; padding: 4px 12px 14px; overscroll-behavior: contain; }
.tr-body h4 { margin: 14px 0 6px; font-size: 12px; text-transform: uppercase; letter-spacing: 1px; color: var(--muted); }
.tr-body .muted { color: var(--muted); font-size: 13px; }
.tr-stats { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: 1fr 1fr; gap: 8px 12px; }
.tr-stats li { min-width: 0; }
.tr-name { display: flex; justify-content: space-between; font-size: 13px; }
.tr-name span { color: var(--gold-hi); font-weight: 600; }
.tr-bar { height: 5px; border-radius: 3px; background: var(--surface-3); overflow: hidden; margin: 3px 0; }
.tr-bar i { display: block; height: 100%; background: var(--gold); }
.tr-stats small { display: block; color: var(--muted); font-size: 11px; line-height: 1.3; }
.tr-session { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 10px; margin-top: 10px; padding: 10px; border-radius: var(--r1);
  background: var(--gold-soft); border: 1px solid var(--gold-dark); font-size: 13px; }
.tr-session b { flex: 1 1 100%; }
.tr-session button { margin-left: auto; }
.tr-place { padding: 8px 0; border-bottom: 1px solid var(--line-soft); }
/* going places (055): a place's menu away from it, and where a job is done */
.em-away, .tr-away { max-width: 560px; margin: 26px auto; padding: 28px 28px 20px; text-align: center; border: 1px solid #2d2a24;
  border-radius: 14px; background: radial-gradient(ellipse at top, rgba(212,168,67,.08), transparent 70%), rgba(255,255,255,.015); }
.tr-away { margin: 6px 0 18px; text-align: left; padding: 18px 20px 12px; max-width: none; }
.em-away-icon { display: grid; place-items: center; width: 54px; height: 54px; margin: 0 auto 10px; border-radius: 50%;
  background: rgba(212,168,67,.12); color: var(--gold); }
.em-away-icon .em-pin { width: 26px; height: 26px; }
.em-away h3 { margin: 0 0 6px; font-family: var(--serif); font-size: 21px; font-weight: 400; color: var(--text); }
.tr-away h4 { margin-top: 0; }
.em-away p { margin: 0 auto 16px; max-width: 420px; color: var(--muted); line-height: 1.5; }
.em-away ul, .tr-away ul { list-style: none; margin: 0; padding: 0; text-align: left; }
.em-away li, .tr-away li { display: flex; align-items: center; justify-content: space-between; gap: 14px; padding: 11px 0; border-top: 1px solid var(--line-soft); }
.em-away li small, .tr-away li small { display: block; color: var(--muted); margin-top: 2px; }
.em-at { display: flex; align-items: center; gap: 6px; margin: 0 0 12px; padding: 9px 12px; border-radius: 9px;
  background: rgba(95,191,143,.08); border: 1px solid rgba(95,191,143,.25); color: var(--text); }
.em-at .em-pin, .em-here .em-pin { color: #5fbf8f; }
.em-here { display: flex !important; align-items: center; gap: 5px; color: #7fd3a8 !important; }
.em-miss .em-pin { vertical-align: -2px; margin-right: 3px; }
.em-price { font: 600 13px var(--mono, monospace); color: var(--muted); white-space: nowrap; }
p.em-miss { display: flex; align-items: center; flex-wrap: wrap; gap: 6px 10px; margin: 0 0 8px; }
p.em-miss button { margin-left: auto; }
.em-online { border-color: rgba(108, 91, 209, 0.5); background: rgba(108, 91, 209, 0.12); }
.em-online .em-pin { color: #9d8cf0; }
#empire section.em-terms, .em-terms { display: grid; text-align: left; justify-items: start; grid-template-columns: 1fr auto; gap: 14px 24px; align-items: center; margin-bottom: 12px; }
.em-war { display: flex; flex-direction: column; gap: 8px; border-color: rgba(201,74,74,.45); }
.em-war-head { display: flex; justify-content: space-between; align-items: baseline; gap: 10px; flex-wrap: wrap; }
.em-war-head > b { font-size: 16px; }
.em-war-score { display: grid; grid-template-columns: auto 1fr auto; align-items: center; gap: 10px; font-weight: 700; }
.em-war-score i { height: 10px; border-radius: 6px; background: linear-gradient(90deg, var(--gold) var(--us), #a03a3a var(--us)); }
.em-war-score .us { color: var(--gold-hi); } .em-war-score .them { color: #e07a7a; }
.em-sub { margin: 14px 0 4px; font-size: 12px; text-transform: uppercase; letter-spacing: .1em; color: var(--muted); }
.em-terms small { color: var(--gold); text-transform: uppercase; letter-spacing: .1em; font-size: 11px; }
.em-terms b { display: block; font-size: 18px; }
.em-terms p { margin: 4px 0 0; }
.em-terms dl { display: grid; grid-template-columns: repeat(4, auto); gap: 4px 18px; margin: 0; }
.em-terms dt { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: .08em; }
.em-terms dd { margin: 2px 0 0; font-weight: 600; white-space: nowrap; }
@media (max-width: 720px) { #empire section.em-terms, .em-terms { grid-template-columns: 1fr; } .em-terms dl { grid-template-columns: repeat(2, auto); } }
.em-banks li.on { border-color: var(--gold-dark, #8a6d2a); }
.em-tag.good { color: #7fd49a; border-color: rgba(127,212,154,.4); }
.em-card.em-portfolio { flex-direction: row; flex-wrap: wrap; gap: 10px 36px; }
.em-portfolio > div { display: flex; flex-direction: column; }
.em-portfolio small { color: var(--muted); font-size: 11px; text-transform: uppercase; letter-spacing: 1px; }
.em-portfolio b { font-size: 18px; }
.em-portfolio .good, .em-stock .good, .em-news .good { color: #7fd49a; } .em-portfolio .bad, .em-stock .bad, .em-news .bad { color: #f08a7a; }
.em-stocks .em-stock { flex-direction: column; align-items: stretch; gap: 6px; }
.em-stock-top { display: flex; justify-content: space-between; gap: 12px; }
.em-quote { text-align: right; white-space: nowrap; } .em-quote b { font-size: 18px; display: block; }
.em-spark { width: 100%; height: 36px; } .em-spark polyline { fill: none; stroke-width: 1.6; vector-effect: non-scaling-stroke; }
.em-spark.up polyline { stroke: #7fd49a; } .em-spark.down polyline { stroke: #f08a7a; }
.em-stock-meta, .em-stock-held { color: var(--muted); } .em-stock-news { color: #e8c46a; }
.em-news { list-style: none; padding: 0; margin: 0; display: grid; gap: 6px; } .em-news li { display: block; } .em-news small { color: var(--muted); margin-right: 6px; }
.em-tag.store-budget { color: #7fd49a; } .em-tag.store-premium { color: #e8c46a; border-color: rgba(232,196,106,.45); }
.em-store .em-deal { margin: 6px 0 0; font-size: 13px; color: #e8c46a; }
.em-tag.bad { color: #f08a7a; border-color: rgba(240,138,122,.4); }
#empire section.em-credit, .em-credit { display: grid; grid-template-columns: 170px 1fr; gap: 22px; text-align: left; align-items: start; margin: 12px 0; }
.em-gauge { position: relative; display: grid; justify-items: center; padding-top: 4px; }
.em-gauge svg { width: 160px; height: 88px; overflow: visible; }
.em-gauge path { fill: none; stroke-width: 10; stroke-linecap: round; }
.em-gauge .track { stroke: rgba(255,255,255,.08); }
.em-gauge .fill { stroke: var(--gauge, #d4a843); }
.em-gauge circle { fill: #fff; stroke: rgba(0,0,0,.4); stroke-width: 1.5; }
.em-gauge > b { margin-top: -46px; font-size: 34px; line-height: 1; font-variant-numeric: tabular-nums; }
.em-gauge > small { margin-top: 4px; font-size: 12px; letter-spacing: .12em; text-transform: uppercase; color: var(--gauge, #d4a843); font-weight: 700; }
.em-scale { display: flex; justify-content: space-between; width: 150px; font-size: 10px; color: var(--muted); font-style: normal; }
.em-scale i { font-style: normal; }
.em-credit.em-good { --gauge: #6fcf8e; } .em-credit.em-ok { --gauge: #b9d36a; } .em-credit.em-fair { --gauge: #e3b04b; } .em-credit.em-bad { --gauge: #e6735f; }
.em-cfactors h4 { margin: 0 0 8px; }
.em-cfactors ul { list-style: none; margin: 0; padding: 0; display: grid; gap: 7px; }
.em-cfactors li { display: grid; grid-template-columns: 170px 1fr; grid-template-rows: auto auto; column-gap: 12px; align-items: center; }
.em-cfactors li > span { font-size: 13px; } .em-cfactors li > span small { color: var(--muted); font-size: 11px; }
.em-cfactors li > small { grid-column: 2; color: var(--muted); font-size: 11.5px; }
.em-cbar { display: block; height: 7px; border-radius: 4px; background: rgba(255,255,255,.07); overflow: hidden; }
.em-cbar b { display: block; height: 100%; border-radius: 4px; background: #d4a843; }
.em-cbar b.good { background: #6fcf8e; } .em-cbar b.ok { background: #e3b04b; } .em-cbar b.bad { background: #e6735f; }
.em-credit details { margin-top: 10px; font-size: 13px; } .em-credit summary { cursor: pointer; color: var(--gold); }
.em-record { list-style: none; padding: 0; margin: 6px 0 0; display: grid; gap: 4px; }
.em-offers li.off { opacity: .55; }
.em-quotes li { flex-wrap: wrap; align-items: stretch; }
.em-quotes li > div { flex: 1 1 100%; }
.em-quotes .em-form { flex: 1 1 100%; display: flex; flex-wrap: nowrap; gap: 8px; margin-top: 8px; }
.em-quotes .em-form select { flex: 1 1 0; min-width: 0; width: auto; }
.em-quotes .em-form button { flex: 0 0 auto; }
.em-price { color: var(--gold-hi, #f0cf7a); }
.em-quotes s { color: var(--muted); font-size: 11px; }
.em-ins-compare { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; margin: 8px 0 0; }
.em-ins-compare span { padding: 5px 10px; border-radius: 999px; border: 1px solid rgba(255,255,255,.1); font-size: 12.5px; }
.em-ins-compare span.on { border-color: var(--gold-dark, #8a6d2a); }
.em-ins-compare span b { margin-left: 4px; }
.em-ins-compare small { color: var(--muted); font-size: 11.5px; }
.em-offers .em-form { flex-wrap: nowrap; } .em-offers .em-form input[name=amount] { width: 120px; }
#empire section.em-save, .em-save { display: grid; grid-template-columns: 1fr auto auto; gap: 12px; align-items: center; text-align: left; }
.em-save small { display: block; color: var(--muted); font-size: 12px; } .em-save b { font-size: 20px; }
@media (max-width: 720px) { #empire section.em-credit, .em-credit { grid-template-columns: 1fr; justify-items: stretch; }
  .em-cfactors li { grid-template-columns: 1fr; } .em-cfactors li > small { grid-column: 1; }
  #empire section.em-save, .em-save { grid-template-columns: 1fr; } }
.em-bank-forms { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
@media (max-width: 640px) { .em-bank-forms { grid-template-columns: 1fr; } .em-away { margin: 12px 0; padding: 20px 16px 12px; } }
.tr-place > div:first-child { display: flex; flex-direction: column; }
.tr-place small { color: var(--muted); font-size: 12px; }
.tr-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 6px; }
.tr-chips button { padding: 5px 10px; border-radius: 99px; border: 1px solid var(--line); background: var(--surface-2); font-size: 12px; cursor: pointer; }
.tr-chips button.on { border-color: var(--gold); background: var(--gold-soft); color: var(--gold-hi); }
.tr-int { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; margin-top: 8px; }
.tr-int button { display: flex; flex-direction: column; align-items: flex-start; padding: 6px 8px; text-align: left; }
.tr-int button span { font-size: 11px; font-weight: 400; opacity: .85; }
.tr-owner { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; padding-top: 8px; border-top: 1px dashed var(--line); }
.tr-owner small { flex: 1 1 100%; }
.tr-owner form { display: flex; gap: 4px; }
.tr-owner input { width: 80px; padding: 5px 8px; border-radius: 6px; border: 1px solid var(--line); background: var(--surface-2); }
`;
