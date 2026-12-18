// A person's preview card (the map's tips and talk card, a police stop): the 3D character (owner: "don't use any old
// models, use all the updated models for 3D"), never the old drawn figure or the old wardrobe. The same id is always
// the same person: the plain man or woman (interior.ts spritesFor, client/art/people), or one of the two passers-by in
// their own jackets (kian.ts npcSprites, client/art/people/npc). Standing, facing you; the idle loop unless `still`.
import { pose, cleanLook, type NpcBody, type Sprites } from "./kian.js";
import { spritesFor, npcSpritesFor } from "./interior.js";

const strHash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

function bodyOf(id: string, kind: string): Promise<Sprites> {
  const n = strHash(id);
  // (uniforms stay plain: the police and the emergency services in the 3D model's own clothes)
  if (kind !== "police" && kind !== "firefighter" && kind !== "paramedic" && n % 3 === 0) {
    const name: NpcBody = (n >>> 3) % 2 ? "bomber-female" : "varsity-male";
    return npcSpritesFor(name);
  }
  return spritesFor(cleanLook({ body: (n >>> 5) % 2 }));
}

// Shows them in `el`: a canvas `h` px tall (drawn as soon as their sheets are in).
export function previewPerson(el: HTMLElement, id: string, kind: string, h: number, still = false): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const c = document.createElement("canvas"), cw = Math.round(h * 0.7), ch = Math.round(h * 1.08);
  c.width = cw * dpr; c.height = ch * dpr; c.style.width = `${cw}px`; c.style.height = `${ch}px`; c.className = "p3d-preview";
  c.setAttribute("aria-hidden", "true");
  const ctx = c.getContext("2d")!;
  el.innerHTML = ""; el.append(c);
  let sp: Sprites | null = null;
  const paint = (t: number): void => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, cw, ch);
    if (sp) {
      const fh = h * 0.96, { img, w } = pose(sp, false, 0, 0, 0, still ? 0 : t / 1000, fh);
      ctx.drawImage(img, cw / 2 - w / 2, ch - h * 0.04 - fh, w, fh);
    }
    if (!still && c.isConnected) requestAnimationFrame(paint);
  };
  void bodyOf(id, kind).then((s) => { sp = s; if (still) paint(0); }).catch(() => undefined);
  if (!still) requestAnimationFrame(paint);
}
