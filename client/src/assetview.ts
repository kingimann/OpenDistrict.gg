// The asset preview and validation page (client/assets.html): every object in the registry drawn the way the scenes
// draw it, on a 1 m floor grid, beside the player (1.75 m) for scale, with its ground diamond (cyan: the picture's
// base), its physical footprint (red: collision and depth order), its foot point (yellow) and its flags.
import { setView, P, poly } from "./interior.js";
import { loadObjects, objectIds, objectDef, drawObject, PLAYER_HEIGHT } from "./objects.js";
import { sprites } from "./kian.js";

// true isometric (30°), as the art is drawn: a metre along x is (cos 30°, sin 30°) on screen, a metre up is 1
const U = 24;                         // screen pixels per metre (up)
const view = { TW: 2 * U * Math.cos(Math.PI / 6), TH: 2 * U * Math.sin(Math.PI / 6), ZH: U };

async function main(): Promise<void> {
  await loadObjects();
  const grid = document.getElementById("grid")!;
  const me = await sprites({ body: 0 }, 220).catch(() => null);
  const ids = objectIds();
  for (const id of ids) {
    const d = objectDef(id)!;
    const big = d.ground[0] + d.ground[1] > 12;
    const card = document.createElement("div");
    card.className = "card" + (big ? " big" : "") + (d.flags.length ? " flagged" : "");
    const cv = document.createElement("canvas");
    const W = big ? 560 : 260, H = big ? 420 : 240;
    cv.width = W * 2; cv.height = H * 2; cv.style.width = W + "px"; cv.style.height = H + "px";
    card.appendChild(cv);
    const info = document.createElement("div");
    info.innerHTML = `<b>${id}</b><small>${d.w}×${d.h} px · ground ${d.ground[0]}×${d.ground[1]} m · footprint ${d.footprint[0]}×${d.footprint[1]} m
      · ${d.fit === "height" ? `${d.height} m tall` : "ground fit"} · faces ${d.faces} · ${d.interact ?? "no use"} · ${d.places.join(", ")}</small>
      ${d.flags.map((f) => `<em>${f}</em>`).join("")}`;
    card.appendChild(info);
    grid.appendChild(card);
    const ctx = cv.getContext("2d")!;
    ctx.scale(2, 2);
    const draw = (): void => {
      ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = "#20242c"; ctx.fillRect(0, 0, W, H);
      // the object at the floor origin, low in the card; the floor grid round it
      setView(view.TW, view.TH, view.ZH, W * 0.5, H * 0.78);
      const r = Math.ceil(Math.max(d.ground[0], d.ground[1]) / 2) + 2;
      ctx.strokeStyle = "rgba(255,255,255,.08)"; ctx.lineWidth = 1;
      for (let k = -r; k <= r; k++) {
        ctx.beginPath(); ctx.moveTo(...P(k, -r)); ctx.lineTo(...P(k, r)); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(...P(-r, k)); ctx.lineTo(...P(r, k)); ctx.stroke();
      }
      const box = (w: number, dd: number, col: string, dash: number[]): void => {
        poly(ctx, [P(-w / 2, -dd / 2), P(w / 2, -dd / 2), P(w / 2, dd / 2), P(-w / 2, dd / 2)]);
        ctx.setLineDash(dash); ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.stroke(); ctx.setLineDash([]);
      };
      box(d.ground[0], d.ground[1], "rgba(80,220,255,.9)", [4, 3]);
      const ok = drawObject(ctx, id, 0, 0, view);
      box(d.footprint[0], d.footprint[1], "rgba(255,80,80,.95)", []);
      const [fx, fy] = P(d.ground[0] / 2, d.ground[1] / 2);
      ctx.fillStyle = "#ffd040"; ctx.beginPath(); ctx.arc(fx, fy, 3, 0, Math.PI * 2); ctx.fill();
      // the player beside it, for scale
      if (me) {
        const [px, py] = P(d.ground[0] / 2 + 1.2, -0.5);
        const h = PLAYER_HEIGHT * view.ZH, w = h * me.w / me.h;
        ctx.drawImage(me.still[0]!, px - w / 2, py - h, w, h);
      }
      if (!ok) window.setTimeout(draw, 120);
    };
    draw();
  }
  document.getElementById("count")!.textContent = `${ids.length} objects, ${ids.filter((i) => objectDef(i)!.flags.length).length} flagged`;
}
void main();
