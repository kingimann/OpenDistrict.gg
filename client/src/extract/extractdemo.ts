// The extraction page (client/extraction.html): the real-time raid scene (extract/game.ts) with the player's own look
// when signed in (GET /api/empire/look). Signed in, the raid is the server's (086) and you loot with the game's own
// inventory (inventory.ts: the same grid, hotbar and drag and drop as on the map); a guest gets the local scene.
import * as Api from "../api.js";
import type { InvView } from "../generated/messages.js";
import { setupInventory, iconSvg } from "../inventory.js";
import { openExtraction, type RaidServer, type RaidStart, type RaidEnd } from "./game.js";

// a toast for the inventory's lines (the map page has its own)
function toast(text: string, tone?: boolean | "good" | "bad"): void {
  let box = document.getElementById("toasts");
  if (!box) { box = document.createElement("div"); box.id = "toasts"; box.className = "xr-toasts"; document.body.appendChild(box); }
  const t = document.createElement("div");
  t.className = `xr-toast${tone === "bad" || tone === true ? " bad" : ""}`; t.textContent = text;
  box.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}
const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));

function raidServer(name: string, level: number): RaidServer {
  let view: InvView | null = null, ending = false;
  const stashWatch: Array<(inv: number, count: number) => void> = [];
  const inv = setupInventory({
    post: Api.post, get: Api.get, toast, message, onCash: () => undefined, who: () => ({ name, level }),
    onView: (v) => { view = v; if (v.other?.kind === "raid") for (const f of stashWatch) f(v.other.id, v.other.items.length); },
    locked: () => (ending ? "the raid is over" : null),
  });
  void inv.peek();   // the hotbar, bottom middle
  const kg = (g: number): string => `${(g / 1000).toFixed(1).replace(/\.0$/, "")} kg`;
  return {
    start: async () => { const r = await Api.post<RaidStart>("/api/empire/raid", { action: "start" }); ending = false; return r; },
    open: (id) => inv.open(id === undefined ? undefined : { inv: id }),
    close: () => inv.close(),
    isOpen: () => inv.shown(),
    speed: () => view?.me.speed ?? 1,
    carry: () => (view ? `${kg(view.me.weightG)} / ${kg(view.me.carryG ?? 0)}` : "…"),
    onStash: (f) => { stashWatch.push(f); },
    end: async (id, out, died) => {
      ending = true;
      const r = await Api.post<RaidEnd>("/api/empire/raid", { action: "end", raid: id, out, died: !!died });
      void inv.peek();
      return r;
    },
    cash: async (id, sell) => { const r = await Api.post<{ line: string; cash: number }>("/api/empire/raid", { action: "cash", raid: id, sell }); void inv.peek(); return r; },
    body: (id, zombie) => Api.post<{ inv: number; count: number }>("/api/empire/raid", { action: "body", raid: id, zombie }),
    icon: iconSvg,
    // what you wear and its condition (085): the body's thing, the legs', the feet's
    worn: () => {
      if (!view) return null;
      const c = (slot: number): number | undefined => view!.me.items.find((i) => i.slot === slot)?.cond;
      return { shirt: c(-2), pants: c(-3), shoes: c(-4) };
    },
  };
}

async function main(): Promise<void> {
  const step = (t: string, pct: number): void => {
    const s = document.getElementById("bl-step"), p = document.getElementById("bl-pct"), bar = document.getElementById("bl-bar");
    if (s) s.textContent = t; if (p) p.textContent = `${pct}%`; if (bar) bar.style.width = `${Math.max(4, pct)}%`;
  };
  step("Getting ready…", 15);
  try {
    const r = await fetch("config.json");
    if (r.ok) { const cfg = await r.json() as { api?: string; rpc?: { url: string; key: string }; supabase?: { url: string; key: string } }; if (cfg.api) Api.setBase(cfg.api); if (cfg.supabase) Api.setSupabase(cfg.supabase.url, cfg.supabase.key); if (cfg.rpc) Api.setRpc(cfg.rpc); }
  } catch { /* the same site */ }
  step(Api.signedIn() ? "Finding your character…" : "Picking a runner…", 40);
  let look = { body: 0 }, name = "You", level = 1;
  if (Api.signedIn()) {
    const [l, me] = await Promise.allSettled([Api.get<{ look: { body?: number } }>("/api/empire/look"), Api.get<{ username: string; level?: number }>("/api/me")]);
    if (l.status === "fulfilled" && l.value.look?.body === 1) look = { body: 1 };
    if (me.status === "fulfilled") { name = me.value.username; level = me.value.level ?? 1; }
  }
  const server = Api.signedIn() ? raidServer(name, level) : null;
  step("Scouting the yard…", 70);
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  const x = openExtraction(document.body, { look, name, onClose: back, server });
  await x.ready;
  step("Go!", 100);
  const el = document.getElementById("bd-loading");
  if (el) { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }
}
void main();
