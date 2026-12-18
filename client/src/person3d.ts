// A person's preview card (the map's tips and talk card, a police stop): the wardrobe's live rig (the OD Wardrobe pack,
// npclooks.ts; owner: "i want everything to be the new live rig, nothing from old, game wide"). The same id is always
// the same person: the police and the emergency services in the pack's uniforms, everyone else in everyday clothes
// from its catalogue. Standing, facing you; the idle loop (a new pose each display frame) unless `still`. Nothing is
// drawn until the rig is in.
import { loadWardrobe, wardrobe, houseLook, drawPerson, type NpcRole } from "./npclooks.js";

const strHash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

function lookOf(id: string, kind: string): WardrobeLook | null {
  const w = wardrobe();
  if (!w) return null;
  const n = strHash(id), body = ((n >>> 5) % 2) as 0 | 1;
  const role = kind === "firefighter" ? "Firefighter" : kind === "paramedic" ? "Paramedic" : null;
  if (role && w.roles.includes(role)) return w.uniform(body, role);
  const npc: NpcRole = kind === "police" ? "police" : "civilian";
  return houseLook(`card:${npc}:${n}`, npc, n, body);
}

// Shows them in `el`: a canvas `h` px tall (drawn as soon as the rig is in).
export function previewPerson(el: HTMLElement, id: string, kind: string, h: number, still = false): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement("canvas"), cw = Math.round(h * 0.7), ch = Math.round(h * 1.08);
  c.width = cw * dpr; c.height = ch * dpr; c.style.width = `${cw}px`; c.style.height = `${ch}px`; c.className = "p3d-preview";
  c.setAttribute("aria-hidden", "true");
  const ctx = c.getContext("2d")!;
  el.innerHTML = ""; el.append(c);
  let look: WardrobeLook | null = null;
  const paint = (t: number): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    if (look) drawPerson(ctx, look, still ? "stand" : "idle", 0, still ? 0 : (t / 2600) % 1, cw / 2, ch - h * 0.04, h * 0.9);
    if (!still && c.isConnected) requestAnimationFrame(paint);
  };
  void loadWardrobe().then(() => { look = lookOf(id, kind); if (still) paint(0); });
  if (!still) requestAnimationFrame(paint);
}
