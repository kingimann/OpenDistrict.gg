// The prize wheel, in the casino (owner, 2026-12-17: "make sure everything casino related is in casino"; it was on the
// empire's Daily tab). One free spin a day, bonus spins won elsewhere, and a few bought spins (server: migrations
// 043-048, GET /api/empire/daily, POST /api/empire/daily/spin). The server picks the prize; the wheel starts turning
// the moment Spin is pressed and slows onto the segment the server chose, drawn frame by frame with a capped speed (a
// CSS transition that starts at full tilt moves a whole segment a frame, which the eye sees as a wheel standing still).
import * as Api from "./api.js";

type J = any;   // eslint-disable-line @typescript-eslint/no-explicit-any
const usd = (n: number): string => `$${Math.round(n).toLocaleString("en-US")}`;
const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const tidy = (t: unknown): string => String(t ?? "").replace(/\b(\d+)\.0\b/g, "$1");   // (the server writes goods as 15.0)
const key = (): string => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(36).slice(2)}`);
const until = (iso: string): string => {
  const s = Math.max(0, Math.round((Date.parse(iso) - Date.now()) / 1000)), h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h}h ${m}m` : `${m}m ${s % 60}s`;
};
const PRIZE_ICON: Record<string, string> = {
  cash: "M3 7h18v10H3zM12 12m-2.5 0a2.5 2.5 0 1 0 5 0a2.5 2.5 0 1 0 -5 0M6 10v4M18 10v4",
  energy: "M13 2L4 14h7l-1 8 9-12h-7z",
  xp: "M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.6 6.6 19.5l1.2-6L3.3 9.3l6.1-.7z",
  goods: "M3 7l9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4M12 11v10",
  research: "M9 3h6M10 3v6L5 19a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2L14 9V3M7.5 14h9",
  spins: "M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5",
  collectible: "M6 3h12l3 6-9 12L3 9zM3 9h18M9 3l3 6 3-6",
  jackpot: "M3 19h18M4 16L3 7l5 4 4-7 4 7 5-4-1 9z",
};
const prizeIcon = (kind: string): string =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${PRIZE_ICON[kind] ?? PRIZE_ICON.goods}"/></svg>`;
// a few characters on the wheel itself; the list beside it has the full name and the odds
const short = (p: J): string => {
  switch (p.kind) {
    case "cash": case "jackpot": return usd(p.value);
    case "energy": return `+${p.value}`;
    case "xp": return `${p.value} XP`;
    case "goods": return "Crate";
    case "research": return "Boost";
    case "spins": return "Again";
    case "collectible": return "Rare";
  }
  return String(p.label).split(" ")[0] ?? "";
};
function wheelSvg(prizes: J[]): string {
  const n = prizes.length, R = 100, seg = (2 * Math.PI) / n;
  let s = "";
  prizes.forEach((p, i) => {
    const a0 = i * seg - Math.PI / 2, a1 = a0 + seg;
    const x0 = R + R * Math.cos(a0), y0 = R + R * Math.sin(a0), x1 = R + R * Math.cos(a1), y1 = R + R * Math.sin(a1), mid = a0 + seg / 2;
    const at = (r: number): string => `${(R + r * Math.cos(mid)).toFixed(2)} ${(R + r * Math.sin(mid)).toFixed(2)}`;
    s += `<g class="pw-seg" data-i="${i}"><path d="M${R},${R} L${x0.toFixed(2)},${y0.toFixed(2)} A${R},${R} 0 ${seg > Math.PI ? 1 : 0},1 ${x1.toFixed(2)},${y1.toFixed(2)} Z" fill="${esc(p.color)}"/>
      <g class="pw-up" data-at="${at(R * 0.74)}" transform="translate(${at(R * 0.74)})"><g class="pw-ico" transform="translate(-${p.kind === "jackpot" ? 11 : 8} -${p.kind === "jackpot" ? 11 : 8}) scale(${p.kind === "jackpot" ? 0.9167 : 0.6667})"><path d="${PRIZE_ICON[p.kind] ?? PRIZE_ICON.goods}"/></g></g>
      ${p.kind === "jackpot" ? "" : `<g class="pw-up" data-at="${at(R * 0.5)}" transform="translate(${at(R * 0.5)})"><text text-anchor="middle" dominant-baseline="central">${esc(short(p))}</text></g>`}</g>`;
  });
  return `<svg id="pw-wheel" viewBox="0 0 200 200" aria-hidden="true"><defs><radialGradient id="pw-shine" cx="50%" cy="50%" r="50%">
      <stop offset="55%" stop-color="#fff" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".28"/></radialGradient></defs>
    ${s}<circle cx="100" cy="100" r="100" fill="url(#pw-shine)" pointer-events="none"/></svg>`;
}
// the wheel turned to an angle; its icons and labels turn back the other way, so they always read upright
function setWheel(svgEl: Element | null, a: number): void {
  if (!(svgEl instanceof SVGElement) || !svgEl.isConnected) return;
  svgEl.style.transform = `rotate(${a.toFixed(2)}deg)`;
  const back = ` rotate(${(-a).toFixed(2)})`;
  svgEl.querySelectorAll<SVGGElement>(".pw-up").forEach((g) => g.setAttribute("transform", `translate(${g.dataset.at})${back}`));
}

const CSS = `
#casino.pw { background: radial-gradient(120% 100% at 50% 20%, #3a2a0c, #0e0a04 75%); }
.pw-room { align-self: center; justify-self: center; display: flex; gap: 40px; align-items: center; padding: 10px 20px; width: min(96vw, 1040px); }
.pw-wrap { position: relative; width: min(420px, 42vw); aspect-ratio: 1; flex: none; }
.pw-rim { position: absolute; inset: -12px; border-radius: 50%;
  background: conic-gradient(from 0deg, #f4d27a, #9c7a2c, #f0c75e, #7a5c1e, #f4d27a, #9c7a2c, #f0c75e, #7a5c1e, #f4d27a);
  box-shadow: 0 14px 40px rgba(0,0,0,.6), inset 0 0 0 2px rgba(0,0,0,.35); }
.pw-rim::after { content: ""; position: absolute; inset: 3px; border-radius: 50%;
  background: repeating-conic-gradient(from 0deg, #fff6d6 0 1.2deg, transparent 1.2deg 20deg); -webkit-mask: radial-gradient(circle, transparent 92%, #000 92.5%, #000 97%, transparent 97.5%);
  mask: radial-gradient(circle, transparent 92%, #000 92.5%, #000 97%, transparent 97.5%); opacity: .85; }
.pw-wrap.turning .pw-rim::after { animation: pw-lights .5s steps(2) infinite; }
@keyframes pw-lights { 50% { opacity: .35; } }
#pw-wheel { position: absolute; inset: 0; width: 100%; height: 100%; border-radius: 50%; will-change: transform; box-shadow: 0 0 0 3px #1a140a; }
#pw-wheel .pw-seg > path { stroke: rgba(20,16,8,.55); stroke-width: .8; }
#pw-wheel .pw-ico path { fill: none; stroke: #fff; stroke-width: 2.2; stroke-linecap: round; stroke-linejoin: round; opacity: .95; }
#pw-wheel text { font: 700 8.6px system-ui, sans-serif; fill: #fff; paint-order: stroke; stroke: rgba(0,0,0,.45); stroke-width: 2px; }
#pw-wheel .pw-seg.won > path { filter: brightness(1.35) saturate(1.1); }
.pw-hub { position: absolute; left: 50%; top: 50%; width: 22%; height: 22%; transform: translate(-50%, -50%); border-radius: 50%;
  background: radial-gradient(circle at 40% 35%, #fbe39a, #c08a2c 55%, #6e4f17); box-shadow: 0 0 0 4px #1a140a, 0 4px 12px rgba(0,0,0,.55); }
.pw-hub::after { content: ""; position: absolute; inset: 30%; border-radius: 50%; background: #1a140a; }
.pw-pointer { position: absolute; top: -26px; left: 50%; z-index: 2; width: 34px; height: 46px; transform: translateX(-50%); transform-origin: 50% 25%;
  background: linear-gradient(180deg, #fff1c0, #e6bd5a 45%, #9c7a2c); clip-path: polygon(0 0, 100% 0, 100% 38%, 50% 100%, 0 38%); filter: drop-shadow(0 3px 3px rgba(0,0,0,.6)); }
.pw-side { flex: 1 1 300px; display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.pw-side h2 { margin: 0; font: 400 30px Georgia, serif; color: #f4d27a; }
.pw-side p { margin: 0; color: #e8eef5; }
.pw-side small.muted { color: #b9a77a; }
.pw-prize { min-height: 64px; padding: 10px 14px; border-radius: 12px; background: rgba(0,0,0,.28); border: 1px solid rgba(255,255,255,.14); }
.pw-prize:empty { visibility: hidden; }
.pw-prize small { text-transform: uppercase; letter-spacing: 1.2px; font-size: 10.5px; color: #c9b68a; }
.pw-prize b { display: block; font: 400 20px Georgia, serif; }
.pw-prize span { color: #c9c2b0; }
.pw-prize.win { border-color: #4c9a62; background: rgba(76,154,98,.14); animation: pw-pop .45s cubic-bezier(.2,1.4,.4,1); }
.pw-prize.win b { color: #8be0a2; }
.pw-prize.jackpot { border-color: #d4a843; background: rgba(212,168,67,.18); animation: pw-pop .45s cubic-bezier(.2,1.4,.4,1); }
.pw-prize.jackpot b { color: #f4d27a; font-size: 24px; }
@keyframes pw-pop { from { transform: scale(.85); opacity: 0; } }
.pw-odds { list-style: none; margin: 4px 0 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 4px 14px; font-size: 12.5px; }
.pw-odds li { display: flex; align-items: center; gap: 8px; padding: 3px 0; border-bottom: 1px dashed rgba(255,255,255,.1); }
.pw-odds li i { width: 22px; height: 22px; border-radius: 6px; flex: none; display: grid; place-items: center; color: #fff; }
.pw-odds li i svg { width: 14px; height: 14px; }
.pw-odds li span { flex: 1; min-width: 0; } .pw-odds li em { font-style: normal; color: #b9a77a; font-variant-numeric: tabular-nums; }
.pw-odds li.won { color: #f4d27a; }
@media (max-width: 760px) { .pw-room { flex-direction: column; gap: 22px; } .pw-wrap { width: min(300px, 74vw); } }`;

const VMAX = 900, WIND_MS = 650;   // degrees a second at full speed; ms to reach it

export async function mountPrizeWheel(root: HTMLElement, setCash: (n: number) => void, refreshCash: () => void): Promise<() => void> {
  const st = document.createElement("style"); st.textContent = CSS; document.head.append(st);
  root.classList.add("pw");
  root.insertAdjacentHTML("beforeend", `<main class="pw-room" id="pw-room"><p class="cs-note">Loading the wheel…</p></main><footer class="cs-bar"><div class="cs-note">One free spin every day · bonus spins from your daily rewards</div></footer>`);
  const room = document.getElementById("pw-room")!;
  let d: J = null, angle = 0, turning = false, alive = true;
  const timer = window.setInterval(() => room.querySelectorAll<HTMLElement>("[data-until]").forEach((e) => { e.textContent = until(e.dataset.until!); }), 1000);

  function draw(): void {
    if (!alive || !d) return;
    const sp = d.spin, left = (sp.free ? 1 : 0) + sp.banked, canBuy = !left && sp.bought < sp.buyMax;
    room.innerHTML = `<div class="pw-wrap" id="pw-wrap"><div class="pw-rim"></div>${wheelSvg(sp.prizes)}<div class="pw-hub"></div><i class="pw-pointer"></i></div>
      <div class="pw-side"><h2>Prize wheel</h2>
        <p>${sp.free ? "Your free spin is ready." : sp.banked ? `${sp.banked} bonus spin${sp.banked > 1 ? "s" : ""} banked.` : `Free spin again in <b data-until="${esc(d.resetAt)}">${until(d.resetAt)}</b>.`}</p>
        <button type="button" class="cs-btn go" id="pw-spin" ${left || canBuy ? "" : "disabled"}>${left ? "Spin the wheel" : canBuy ? `Buy a spin · ${usd(sp.cost)}` : "No spins left today"}</button>
        ${!left ? `<small class="muted">${sp.bought}/${sp.buyMax} bought today</small>` : ""}
        <div id="pw-prize" class="pw-prize" aria-live="polite">${sp.last ? `<small>Last spin</small><b>${esc(sp.last.label)}</b><span>${esc(tidy((sp.last.gave || []).join(", ")))}</span>` : ""}</div>
        <ul class="pw-odds" aria-label="Prizes and odds">${sp.prizes.map((p: J) => `<li data-code="${esc(p.code)}"><i style="background:${esc(p.color)}">${prizeIcon(p.kind)}</i><span>${esc(p.label)}${p.kind === "cash" || p.kind === "jackpot" ? ` <small>${usd(p.value)}</small>` : ""}</span><em>${(p.chance * 100).toFixed(1)}%</em></li>`).join("")}</ul>
      </div>`;
    setWheel(document.getElementById("pw-wheel"), angle);
    document.getElementById("pw-spin")!.addEventListener("click", () => void spin());
  }
  // the wheel turning: up to full speed while the server picks, then at least two more turns slowing onto the prize
  function turn(w: { angle: number; target: number | null; fast: boolean }, reduce: boolean): Promise<void> {
    return new Promise((done) => {
      const svgEl = document.getElementById("pw-wheel"), ptr = room.querySelector<HTMLElement>(".pw-pointer");
      const seg = 360 / Math.max(1, d?.spin?.prizes?.length ?? 1);
      let t0 = 0, last = 0, lastSeg = 0, landing: { from: number; dist: number; ms: number; t0: number } | null = null;
      const put = (a: number): void => {
        w.angle = a; setWheel(svgEl, a);
        const s = Math.floor(a / seg);
        if (s !== lastSeg && ptr && !reduce) ptr.animate?.([{ transform: "translateX(-50%) rotate(-22deg)" }, { transform: "translateX(-50%) rotate(0)" }], { duration: 140, easing: "ease-out" });
        lastSeg = s;
      };
      const frame = (now: number): void => {
        if (!t0) t0 = last = now;
        const dt = Math.min(64, now - last) / 1000; last = now;
        if (w.target !== null && (w.fast || reduce)) { put(w.angle + (((w.target - w.angle) % 360) + 360) % 360); return done(); }
        if (!landing) {
          if (!reduce) put(w.angle + VMAX * Math.min(1, ((now - t0) / WIND_MS) ** 2) * dt);
          if (w.target !== null && now - t0 >= WIND_MS) {
            const dist = (((w.target - w.angle) % 360) + 360) % 360 + 720;
            landing = { from: w.angle, dist, ms: (3 * dist / VMAX) * 1000, t0: now };
          }
        } else {
          const u = Math.min(1, (now - landing.t0) / landing.ms);
          put(landing.from + landing.dist * (1 - (1 - u) ** 3));
          if (u >= 1) return done();
        }
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
    });
  }
  async function spin(): Promise<void> {
    if (turning || !d?.spin) return;
    const sp = d.spin, left = (sp.free ? 1 : 0) + sp.banked;
    const reduce = !!window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    turning = true;
    const w = { angle, target: null as number | null, fast: false };
    const b = document.getElementById("pw-spin") as HTMLButtonElement | null;
    if (b) { b.disabled = true; b.textContent = "Spinning…"; }
    const pz = document.getElementById("pw-prize");
    if (pz) { pz.className = "pw-prize"; pz.innerHTML = "<small>Good luck…</small>"; }
    document.getElementById("pw-wrap")?.classList.add("turning");
    const going = turn(w, reduce);
    let r: J;
    try { r = await Api.post<J>("/api/empire/daily/spin", { buy: !left, key: key() }); }
    catch (e) {
      w.target = w.angle; w.fast = true; await going; angle = w.angle; turning = false;
      draw(); const p2 = document.getElementById("pw-prize"); if (p2) p2.innerHTML = `<small>Not this time</small><b>${esc((e as Error).message)}</b>`;
      return;
    }
    const n = sp.prizes.length, idx = Math.max(0, sp.prizes.findIndex((p: J) => p.code === r.prize.code)), segDeg = 360 / n;
    w.target = (((360 - (idx + 0.5) * segDeg + (Math.random() - 0.5) * segDeg * 0.6) % 360) + 360) % 360;
    await going;
    angle = w.angle; turning = false;
    if (!alive) return;
    d = r; draw(); refreshCash();
    const big = r.prize.kind === "jackpot";
    room.querySelector(`.pw-seg[data-i="${idx}"]`)?.classList.add("won");
    room.querySelector(`.pw-odds li[data-code="${CSS_escape(r.prize.code)}"]`)?.classList.add("won");
    const out = document.getElementById("pw-prize");
    if (out) { out.innerHTML = `<small>${big ? "JACKPOT!" : "You won"}</small><b>${esc(r.prize.label)}</b><span>${esc(tidy((r.prize.gave || []).join(", ")))}</span>`; out.classList.add(big ? "jackpot" : "win"); }
  }
  try { d = await Api.get<J>("/api/empire/daily"); draw(); if (typeof d.cash === "number") setCash(d.cash); }
  catch (e) { room.innerHTML = `<p class="cs-note">${esc((e as Error).message)}</p>`; }
  refreshCash();
  return () => { alive = false; clearInterval(timer); st.remove(); root.classList.remove("pw"); };
}
const CSS_escape = (s: string): string => (window.CSS?.escape ? window.CSS.escape(s) : s.replace(/"/g, '\\"'));
