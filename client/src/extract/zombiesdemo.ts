// The zombie mode page (client/zombies.html; owner, 2026-12-16: "do a zombie mode, where its endless zombie waves,
// where you can go to shop to buy weapons, items, and build a base. and you earn money by killing zombies"). The
// extraction yard (extract/game.ts) in its "waves" mode, with the player's own look when signed in. Cash, weapons and
// what you build belong to the run; the best wave is kept on this device.
import * as Api from "../api.js";
import { openExtraction } from "./game.js";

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
  step("Finding your character…", 40);
  let look = { body: 0 }, name = "You";
  if (Api.signedIn()) {
    const [l, me] = await Promise.allSettled([Api.get<{ look: { body?: number } }>("/api/empire/look"), Api.get<{ username: string }>("/api/me")]);
    if (l.status === "fulfilled" && l.value.look?.body === 1) look = { body: 1 };
    if (me.status === "fulfilled") name = me.value.username;
  }
  step("Boarding up the yard…", 70);
  const back = (): void => { location.href = new URL("./", document.baseURI).href; };
  const sandbox = new URLSearchParams(location.search).get("test") === "1";   // (the test zone: everything bought, waves when asked)
  const x = openExtraction(document.body, { look, name, onClose: back, mode: "waves", sandbox });
  await x.ready;
  step("Here they come", 100);
  const el = document.getElementById("bd-loading");
  if (el) { el.classList.add("gone"); setTimeout(() => el.remove(), 600); }
}
void main();
