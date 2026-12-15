// Characters (owner, 2026-12-12: "can we do 2d characters too, so when you click on peds or police you see a preview
// of them"; then "much better" on the rigged, animated version): full-body figures with a skeleton. Every limb has two segments with a joint (thigh + shin at the
// knee, upper arm + forearm at the elbow, a foot at the ankle), all pivots are explicit points in the figure's own
// coordinates (no stretching), and a small per-frame function poses them: a walk and a run drawn side-on with the feet
// solved from where they stand on the ground (so a planted foot stays put), and standing / talking / calling seen from
// the front. Same seed, same person. Our own flat-vector art: no real people, brands or logos.

export type Mood = "happy" | "busy" | "tired" | "angry" | "scared" | "drunk";
export type Role = "ped" | "police" | "gang" | "staff";
export type Job = "office" | "builder" | "student" | "casual" | "retired" | "runner" | "chef" | "nurse";
export type Pose = "idle" | "walk" | "run" | "talk" | "call" | "radio";
export interface Who {
  id: string; role: Role; mood: Mood; pose?: Pose | undefined;
  skin?: string | undefined; hair?: string | undefined; top?: string | undefined; bag?: boolean | undefined;
  headphones?: boolean | undefined; job?: Job | undefined; age?: "young" | "adult" | "older" | "elderly" | undefined;
  outfit?: Partial<Look> | undefined;   // what they wear, over what the seed picks (the player's own clothes: inventory.ts)
}

// ---- deterministic randomness
function hash(s: string): number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  h ^= h >>> 15; h = Math.imul(h, 2246822507); h ^= h >>> 13;
  return h >>> 0;
}
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const pick = <T>(r: () => number, a: readonly T[]): T => a[Math.floor(r() * a.length) % a.length]!;
function shade(hex: string, f: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f < 0 ? v * (1 + f) : v + (255 - v) * f));
  return "#" + c.map((v) => Math.max(0, Math.min(255, v)).toString(16).padStart(2, "0")).join("");
}
const f1 = (n: number): string => (Math.round(n * 10) / 10).toString();

const SKIN = ["#f3d5bb", "#e6b991", "#cf9468", "#ad7049", "#7e4c2d", "#5b3820"];
const HAIR = ["#1c1712", "#3b2a1c", "#5e4128", "#9a7444", "#cfae76", "#7a2e1d"];
const GREY = ["#8c8c8c", "#b4b2ad", "#e4e0d8"];
const TOPS = ["#3a5a8c", "#8c3a3a", "#3a7a5a", "#7a6a3a", "#5a3a7a", "#33343a", "#b0a89a", "#c46a2a", "#2a6a7a", "#9a2f5a", "#c9b860"];
const JOBS: Job[] = ["office", "builder", "student", "casual", "casual", "runner", "chef", "nurse"];

// ---- the body plan (an adult about 6.5 heads tall; feet on y = 212)
export const G = 212;               // the ground
const HIP_Y = 112, SH_Y = 57, NECK_Y = 48, HEAD_Y = 30;
const L1 = 47, L2 = 45, ANK = 8;    // thigh, shin, ankle above the ground (hip to ground: 47 + 45 + 8 = 100)
const U1 = 31, U2 = 28;             // upper arm, forearm

export interface Look {
  skin: string; hair: string; hairStyle: string; beard: string | null; glasses: boolean; earring: boolean;
  top: string; legCol: string; legs: "trousers" | "jeans" | "shorts" | "skirt"; shoe: string; sleeve: "long" | "short" | "none";
  job: Job; role: Role; age: string; build: number; headphones: boolean; bag: boolean; hat: string | null; female: boolean;
}
export function lookOf(o: Who): Look {
  const r = rng(hash("face:" + o.id));
  const age = o.age ?? (o.role === "ped" ? pick(r, ["young", "adult", "adult", "older", "elderly"]) : pick(r, ["young", "adult", "adult", "older"]));
  const job: Job = o.role !== "ped" ? "casual" : o.job ?? (age === "elderly" ? "retired" : pick(r, JOBS));
  const skin = o.skin ?? pick(r, SKIN);
  const grey = age === "elderly" || (age === "older" && r() < 0.5);
  const hair = grey ? pick(r, GREY) : o.hair ?? pick(r, HAIR);
  const longHair = r() < 0.42;
  const female = longHair && r() < 0.85;
  const hairStyle = longHair ? pick(r, ["long", "bob", "bun", "ponytail", "curly"]) : pick(r, ["short", "short", "buzz", "side", "curly", "bald"]);
  const beard = !longHair && age !== "young" && r() < 0.3 ? pick(r, ["full", "moustache", "stubble"]) : null;
  const glasses = r() < (age === "elderly" ? 0.55 : age === "older" ? 0.3 : 0.12);
  const earring = r() < 0.18;
  let top = o.top ?? pick(r, TOPS);
  let legCol = pick(r, ["#2e3a52", "#3b4b6b", "#2a2a2e", "#5a5048", "#6a6a72"]);
  let legs: Look["legs"] = pick(r, ["jeans", "jeans", "trousers", female ? "skirt" : "trousers", "shorts"]);
  let shoe = pick(r, ["#efefea", "#2a2a2e", "#6b4a2b", "#b8443a", "#3a5a8c"]);
  let sleeve: Look["sleeve"] = pick(r, ["short", "long"]);
  let hat: string | null = r() < 0.15 ? pick(r, ["cap", "beanie"]) : null;
  if (o.role === "police") { top = "#1d2f5c"; legCol = "#16223f"; legs = "trousers"; shoe = "#151515"; sleeve = "short"; hat = "police"; }
  else if (o.role === "gang") { sleeve = "long"; legCol = pick(r, ["#23262e", "#2e3a52"]); legs = "jeans"; shoe = pick(r, ["#efefea", "#151515"]); hat = r() < 0.5 ? "bandana" : "hood"; }
  else if (o.role === "staff") { legCol = "#2a2a2e"; legs = "trousers"; shoe = "#2a2a2e"; sleeve = "short"; hat = null; }
  else if (job === "office") { top = pick(r, ["#2f2f35", "#3a4660", "#55555d", "#4a3a2c"]); legCol = top; legs = female && r() < 0.5 ? "skirt" : "trousers"; shoe = pick(r, ["#1c1712", "#4a2c1a"]); sleeve = "long"; hat = null; }
  else if (job === "builder") { top = pick(r, ["#4a4a50", "#3a5a8c", "#6a5a4a"]); legCol = "#4a4438"; legs = "trousers"; shoe = "#5a3a1c"; sleeve = "short"; hat = "hardhat"; }
  else if (job === "nurse") { top = "#5aa0a6"; legCol = "#5aa0a6"; legs = "trousers"; shoe = "#efefea"; sleeve = "short"; hat = null; }
  else if (job === "chef") { top = "#f4f1ea"; legCol = "#3a3a40"; legs = "trousers"; shoe = "#1c1712"; sleeve = "long"; hat = "chef"; }
  else if (job === "runner") { sleeve = "none"; legs = "shorts"; legCol = "#23262e"; shoe = pick(r, ["#efefea", "#e14b4b", "#3ab0d0"]); hat = null; }
  else if (job === "retired") { top = pick(r, ["#8a7a62", "#6a6a72", "#7a5a5a", "#5f6f5a"]); legCol = pick(r, ["#6a6050", "#4a4a52"]); legs = female && r() < 0.5 ? "skirt" : "trousers"; shoe = "#4a2c1a"; sleeve = "long"; }
  else if (job === "student") sleeve = "long";
  const headphones = o.headphones ?? (o.role === "ped" && (job === "student" || job === "runner") && r() < 0.6);
  const build = pick(r, [0.92, 1, 1, 1.06, 1.14]);
  return { skin, hair, hairStyle, beard, glasses, earring, top, legCol, legs, shoe, sleeve, job, role: o.role, age, build, headphones, bag: !!o.bag, hat, female };
}

// ---- drawing helpers
// a limb segment hanging down from (x, y): length len, width w0 at the top to w1 at the bottom, rounded ends
function seg(x: number, y: number, len: number, w0: number, w1: number, fill: string, edge?: string): string {
  const a = w0 / 2, b = w1 / 2;
  let s = `<path d="M${f1(x - a)} ${y} L${f1(x - b)} ${f1(y + len)} A${f1(b)} ${f1(b)} 0 0 0 ${f1(x + b)} ${f1(y + len)} L${f1(x + a)} ${y} A${f1(a)} ${f1(a)} 0 0 0 ${f1(x - a)} ${y} Z" fill="${fill}"/>`;
  if (edge) s += `<path d="M${f1(x + a * 0.35)} ${y + 2} L${f1(x + b * 0.35)} ${f1(y + len - 1)} L${f1(x + b)} ${f1(y + len - 1)} L${f1(x + a)} ${y + 2} Z" fill="${edge}" opacity=".55"/>`;   // the shaded side
  return s;
}
function hand(x: number, y: number, skin: string, side: 1 | -1, k = 1): string {
  return `<ellipse cx="${f1(x)}" cy="${f1(y + 3.2 * k)}" rx="${f1(3.6 * k)}" ry="${f1(4.4 * k)}" fill="${skin}"/>` +
    `<ellipse cx="${f1(x + side * 3 * k)}" cy="${f1(y + 1.8 * k)}" rx="${f1(1.4 * k)}" ry="${f1(2.6 * k)}" fill="${shade(skin, -0.12)}" transform="rotate(${-side * 25} ${f1(x + side * 3 * k)} ${f1(y + 1.8 * k)})"/>`;
}

// ---- a figure: the SVG (with named groups the animator turns) and what the animator needs to know
export interface Figure { svg: string; view: "front" | "side"; look: Look; pose: Pose; mood: Mood; seed: number }
export function figure(o: Who, height = 220): Figure {
  const L: Look = { ...lookOf(o), ...(o.outfit ?? {}) };
  const pose: Pose = o.pose ?? "idle";
  const view = pose === "walk" || pose === "run" ? "side" : "front";
  const uid = "f" + (hash(o.id + pose) % 1e7);
  const body = view === "side" ? sideBody(L, uid, o) : frontBody(L, uid, o, pose);
  const w = Math.round((height * 120) / 234);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 -14 120 234" width="${w}" height="${height}" class="rig" aria-hidden="true" data-who="${o.id}">${body}</svg>`;
  return { svg, view, look: L, pose, mood: o.mood, seed: hash(o.id) };
}

function gradients(L: Look, uid: string): string {
  return `<defs>
    <linearGradient id="${uid}t" x1="0" x2="1"><stop offset="0" stop-color="${shade(L.top, 0.12)}"/><stop offset=".55" stop-color="${L.top}"/><stop offset="1" stop-color="${shade(L.top, -0.28)}"/></linearGradient>
    <linearGradient id="${uid}l" x1="0" x2="1"><stop offset="0" stop-color="${shade(L.legCol, 0.1)}"/><stop offset=".6" stop-color="${L.legCol}"/><stop offset="1" stop-color="${shade(L.legCol, -0.3)}"/></linearGradient>
    <radialGradient id="${uid}s" cx=".38" cy=".35" r=".75"><stop offset="0" stop-color="${shade(L.skin, 0.08)}"/><stop offset=".7" stop-color="${L.skin}"/><stop offset="1" stop-color="${shade(L.skin, -0.18)}"/></radialGradient>
  </defs>`;
}

// ---- FRONT VIEW (standing, talking, calling)
function frontBody(L: Look, uid: string, o: Who, pose: Pose): string {
  const b = L.build, cx = 60, sk = L.skin, skD = shade(sk, -0.15);
  const top = `url(#${uid}t)`, leg = `url(#${uid}l)`;
  const hx = 8.5 * b;                // hip joints either side
  const shx = 17 * b, waist = 12.5 * b, hipW = 14 * b;
  const p: string[] = [gradients(L, uid), `<ellipse cx="${cx}" cy="${G + 1}" rx="${22 * b}" ry="3.2" fill="#000" opacity=".16"/>`];
  p.push(`<g data-p="root">`);
  // legs: thigh (hip) > shin (knee) > foot (ankle)
  for (const side of [-1, 1] as const) {
    const x = cx + side * hx, n = side < 0 ? "L" : "R";
    const thigh = L.legs === "shorts" ? seg(x, HIP_Y, 18, 13 * b, 11.5 * b, leg) + seg(x, HIP_Y + 16, L1 - 16, 10 * b, 8.5 * b, sk, skD)
      : L.legs === "skirt" ? seg(x, HIP_Y, L1, 11 * b, 8.5 * b, sk, skD) : seg(x, HIP_Y, L1, 13 * b, 10 * b, leg, shade(L.legCol, -0.35));
    const shin = L.legs === "trousers" || L.legs === "jeans" ? seg(x, HIP_Y + L1, L2, 10 * b, 9 * b, leg, shade(L.legCol, -0.35)) + `<rect x="${f1(x - 4.6 * b)}" y="${HIP_Y + L1 + L2 - 3}" width="${f1(9.2 * b)}" height="3" fill="${shade(L.legCol, -0.2)}"/>`
      : seg(x, HIP_Y + L1, L2, 8.5 * b, 6.5 * b, sk, skD);
    const seam = L.legs === "jeans" ? `<path d="M${f1(x - side * 2.4)} ${HIP_Y + 8} L${f1(x - side * 2)} ${HIP_Y + L1 + L2 - 4}" stroke="${shade(L.legCol, 0.25)}" stroke-width=".7" fill="none" stroke-dasharray="2 1.4"/>` : "";
    const knee = L.legs === "trousers" || L.legs === "jeans" ? `<path d="M${f1(x - 3)} ${HIP_Y + L1 - 1} q3 2 6 0" stroke="${shade(L.legCol, -0.3)}" stroke-width=".8" fill="none"/>` : "";
    const ay = HIP_Y + L1 + L2;
    const boot = L.role === "police" || L.job === "builder";
    const foot = `<path d="M${f1(x - 6.5 * b)} ${G} Q${f1(x - 6.5 * b)} ${ay - (boot ? 6 : 2)} ${f1(x)} ${ay - (boot ? 7 : 3)} Q${f1(x + 6.5 * b)} ${ay - (boot ? 6 : 2)} ${f1(x + 6.5 * b)} ${G} Z" fill="${L.shoe}"/>` +
      `<rect x="${f1(x - 7 * b)}" y="${G - 2.2}" width="${f1(14 * b)}" height="2.4" rx="1" fill="${shade(L.shoe, L.shoe === "#efefea" ? -0.25 : -0.45)}"/>` +
      `<path d="M${f1(x - 3)} ${ay - 1} q3 -1.5 6 0" stroke="${shade(L.shoe, 0.35)}" stroke-width=".7" fill="none"/>`;
    p.push(`<g data-p="thigh${n}" data-px="${f1(x)}" data-py="${HIP_Y}">${thigh}${seam}${knee}<g data-p="shin${n}" data-px="${f1(x)}" data-py="${HIP_Y + L1}">${shin}<g data-p="foot${n}" data-px="${f1(x)}" data-py="${ay}">${foot}</g></g></g>`);
  }
  if (L.legs === "skirt") p.push(`<path d="M${f1(cx - hipW)} ${HIP_Y - 4} L${f1(cx + hipW)} ${HIP_Y - 4} L${f1(cx + hipW + 6)} ${HIP_Y + 34} Q${cx} ${HIP_Y + 38} ${f1(cx - hipW - 6)} ${HIP_Y + 34} Z" fill="${leg}"/><path d="M${cx} ${HIP_Y} l-2 34 M${cx + 8} ${HIP_Y} l2 33" stroke="${shade(L.legCol, -0.3)}" stroke-width=".8"/>`);
  // the upper body: torso, arms, head (turned together when leaning)
  p.push(`<g data-p="upper" data-px="${cx}" data-py="${HIP_Y}">`);
  // far arm behind? (front view: both arms at the sides, drawn after the torso)
  p.push(`<g data-p="torso" data-px="${cx}" data-py="${HIP_Y}">`);
  p.push(`<path d="M${cx - 5} ${NECK_Y - 4} L${cx + 5} ${NECK_Y - 4} L${cx + 6} ${SH_Y} L${cx - 6} ${SH_Y} Z" fill="${skD}"/>`);   // neck
  const torso = `M${f1(cx - shx)} ${SH_Y + 4} Q${f1(cx - shx)} ${SH_Y - 2} ${f1(cx - shx + 7)} ${SH_Y - 3} L${f1(cx + shx - 7)} ${SH_Y - 3} Q${f1(cx + shx)} ${SH_Y - 2} ${f1(cx + shx)} ${SH_Y + 4} L${f1(cx + waist)} ${HIP_Y - 18} L${f1(cx + hipW)} ${HIP_Y + 2} L${f1(cx - hipW)} ${HIP_Y + 2} L${f1(cx - waist)} ${HIP_Y - 18} Z`;
  p.push(`<path d="${torso}" fill="${top}"/>`);
  p.push(`<path d="M${f1(cx - waist + 2)} ${HIP_Y - 16} q${f1(waist - 2)} 4 ${f1(2 * waist - 4)} 0" stroke="${shade(L.top, -0.25)}" stroke-width=".8" fill="none" opacity=".7"/>`);   // a fold at the waist
  p.push(frontClothes(L, cx, shx, waist, hipW, top));
  p.push(`</g>`);
  // arms: upper (shoulder) > fore (elbow) > hand
  for (const side of [-1, 1] as const) {
    const x = cx + side * (shx - 3.5), n = side < 0 ? "L" : "R";
    const sleeveCol = L.sleeve === "none" ? sk : top;
    const up = L.sleeve === "none" ? seg(x, SH_Y, U1, 7.5 * b, 6.5 * b, sk, skD)
      : L.sleeve === "short" ? seg(x, SH_Y, 14, 9 * b, 8.5 * b, sleeveCol) + seg(x, SH_Y + 12, U1 - 12, 6.8 * b, 6.2 * b, sk, skD)
      : seg(x, SH_Y, U1, 9 * b, 8 * b, sleeveCol, shade(L.top, -0.35));
    const fore = L.sleeve === "long" ? seg(x, SH_Y + U1, U2, 8 * b, 7 * b, sleeveCol, shade(L.top, -0.35)) + `<rect x="${f1(x - 3.8 * b)}" y="${SH_Y + U1 + U2 - 2.5}" width="${f1(7.6 * b)}" height="2.5" fill="${shade(L.top, -0.25)}"/>`
      : seg(x, SH_Y + U1, U2, 6.2 * b, 5.4 * b, sk, skD);
    const elbow = `<circle cx="${f1(x)}" cy="${SH_Y + U1}" r="${f1((L.sleeve === "long" ? 4 : 3.1) * b)}" fill="${L.sleeve === "long" ? sleeveCol : sk}"/>`;
    const phone = (pose === "call" && side > 0) ? `<rect x="${f1(x + 1)}" y="${SH_Y + U1 + U2 - 6}" width="5" height="10" rx="1.3" fill="#1d1d22"/>` : "";
    p.push(`<g data-p="up${n}" data-px="${f1(x)}" data-py="${SH_Y}">${up}<g data-p="fore${n}" data-px="${f1(x)}" data-py="${SH_Y + U1}">${elbow}${fore}<g data-p="hand${n}" data-px="${f1(x)}" data-py="${SH_Y + U1 + U2}">${phone}${hand(x, SH_Y + U1 + U2, sk, side)}</g></g></g>`);
  }
  if (L.bag && L.role === "ped") p.push(`<path d="M${f1(cx - shx + 4)} ${SH_Y} L${f1(cx + hipW + 2)} ${HIP_Y - 6}" stroke="#5b4430" stroke-width="2.6"/><rect x="${f1(cx + hipW - 3)}" y="${HIP_Y - 10}" width="15" height="13" rx="2.5" fill="#7a5a3a"/><rect x="${f1(cx + hipW - 3)}" y="${HIP_Y - 10}" width="15" height="4.5" rx="2" fill="#5b4430"/>`);
  // the head
  p.push(`<g data-p="head" data-px="${cx}" data-py="${NECK_Y}">${frontHead(L, cx, o.mood, uid)}</g>`);
  p.push(`</g></g>`);   // upper, root
  return p.join("");
}

function frontClothes(L: Look, cx: number, shx: number, waist: number, hipW: number, top: string): string {
  const t = L.top, d = shade(t, -0.3), s: string[] = [];
  const belt = (col: string, buckle: string): string => `<rect x="${f1(cx - hipW)}" y="${HIP_Y - 5}" width="${f1(2 * hipW)}" height="5" fill="${col}"/><rect x="${cx - 3}" y="${HIP_Y - 5.5}" width="6" height="6" rx="1" fill="none" stroke="${buckle}" stroke-width="1.4"/>`;
  if (L.role === "police") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx} ${SH_Y + 6} L${cx + 6} ${SH_Y - 3}" fill="#e9edf2"/><path d="M${cx - 1.4} ${SH_Y + 1} L${cx} ${SH_Y + 26} L${cx + 1.4} ${SH_Y + 1} Z" fill="#0f1a33"/>`);   // collar, tie
    s.push(`<rect x="${cx - 13}" y="${SH_Y + 10}" width="8" height="7" rx="1" fill="${d}"/><rect x="${cx + 5}" y="${SH_Y + 10}" width="8" height="7" rx="1" fill="${d}"/>`);   // breast pockets
    s.push(`<path d="M${cx + 7} ${SH_Y + 2} l5 0 l0 4 q-2.5 3 -5 0 z" fill="#d6b44c"/>`);   // a plain badge
    s.push(`<rect x="${f1(cx - shx + 1)}" y="${SH_Y - 3}" width="9" height="3" fill="#2b3f73"/><rect x="${f1(cx + shx - 10)}" y="${SH_Y - 3}" width="9" height="3" fill="#2b3f73"/>`);   // epaulettes
    s.push(`<rect x="${f1(cx - shx + 5)}" y="${SH_Y + 1}" width="5" height="9" rx="1.5" fill="#1b1b1e"/><rect x="${f1(cx - shx + 6.5)}" y="${SH_Y - 2}" width="1.4" height="4" fill="#1b1b1e"/>`);   // shoulder radio
    s.push(belt("#141414", "#c9b25a"), `<rect x="${f1(cx - hipW + 1)}" y="${HIP_Y - 6}" width="6" height="8" rx="1" fill="#222"/><rect x="${f1(cx + hipW - 7)}" y="${HIP_Y - 6}" width="6" height="8" rx="1" fill="#222"/>`);
  } else if (L.role === "gang") {
    s.push(`<path d="M${cx - 9} ${SH_Y - 3} Q${cx} ${SH_Y + 10} ${cx + 9} ${SH_Y - 3}" fill="none" stroke="${d}" stroke-width="3"/>`);   // hood edge
    s.push(`<path d="M${cx - 7} ${SH_Y} Q${cx} ${SH_Y + 15} ${cx + 7} ${SH_Y}" fill="none" stroke="#cfc8ac" stroke-width="1.3" stroke-dasharray="1.6 1.2"/>`);   // a chain
    s.push(`<line x1="${cx - 4}" y1="${SH_Y + 2}" x2="${cx - 5}" y2="${SH_Y + 14}" stroke="#ddd" stroke-width="1"/><line x1="${cx + 4}" y1="${SH_Y + 2}" x2="${cx + 5}" y2="${SH_Y + 14}" stroke="#ddd" stroke-width="1"/>`);
    s.push(`<path d="M${f1(cx - waist + 2)} ${HIP_Y - 22} h${f1(2 * waist - 4)} l2 14 h${f1(-2 * waist)} Z" fill="${shade(t, -0.18)}"/>`);   // front pocket
  } else if (L.role === "staff") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx} ${SH_Y + 4} L${cx + 6} ${SH_Y - 3}" fill="${d}"/><circle cx="${cx}" cy="${SH_Y + 8}" r=".9" fill="${d}"/>`);   // polo collar, button
    s.push(`<path d="M${cx - 12} ${SH_Y + 12} L${cx + 12} ${SH_Y + 12} L${f1(cx + hipW + 2)} ${HIP_Y + 26} L${f1(cx - hipW - 2)} ${HIP_Y + 26} Z" fill="#ebe5d3"/><path d="M${cx - 12} ${SH_Y + 12} L${cx - 6} ${SH_Y - 3} M${cx + 12} ${SH_Y + 12} L${cx + 6} ${SH_Y - 3}" stroke="#ebe5d3" stroke-width="1.6"/>`);   // apron
    s.push(`<rect x="${cx - 7}" y="${HIP_Y - 10}" width="14" height="9" rx="1" fill="none" stroke="#c9c2ae" stroke-width=".9"/><rect x="${cx + 4}" y="${SH_Y + 15}" width="9" height="4.5" rx=".8" fill="#fff" stroke="#999" stroke-width=".5"/>`);   // apron pocket, a blank name tag
  } else if (L.job === "office") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx} ${SH_Y + 22} L${cx + 6} ${SH_Y - 3} Z" fill="#f2f2ee"/><path d="M${cx - 1.5} ${SH_Y + 1} L${cx} ${SH_Y + 26} L${cx + 1.5} ${SH_Y + 1} Z" fill="${pick(rng(hash(t)), ["#8c3a3a", "#3a5a8c", "#6a5a2a", "#2a6a5a"])}"/>`);
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx - 2} ${SH_Y + 24} L${cx - 10} ${SH_Y + 6} Z M${cx + 6} ${SH_Y - 3} L${cx + 2} ${SH_Y + 24} L${cx + 10} ${SH_Y + 6} Z" fill="${shade(t, -0.25)}"/>`);   // lapels
    s.push(`<circle cx="${cx + 2}" cy="${SH_Y + 32}" r=".9" fill="${shade(t, 0.4)}"/><circle cx="${cx + 2}" cy="${SH_Y + 40}" r=".9" fill="${shade(t, 0.4)}"/><path d="M${cx + 7} ${SH_Y + 12} h6" stroke="${shade(t, -0.3)}" stroke-width="1"/>`);
  } else if (L.job === "builder") {
    s.push(`<path d="M${f1(cx - shx + 3)} ${SH_Y + 2} L${cx - 5} ${SH_Y - 3} L${cx - 3} ${HIP_Y - 2} L${f1(cx - hipW)} ${HIP_Y - 2} Z M${f1(cx + shx - 3)} ${SH_Y + 2} L${cx + 5} ${SH_Y - 3} L${cx + 3} ${HIP_Y - 2} L${f1(cx + hipW)} ${HIP_Y - 2} Z" fill="#f08a24"/>`);
    s.push(`<path d="M${f1(cx - waist - 1)} ${HIP_Y - 22} L${cx - 3} ${HIP_Y - 22} M${cx + 3} ${HIP_Y - 22} L${f1(cx + waist + 1)} ${HIP_Y - 22} M${f1(cx - shx + 4)} ${SH_Y + 14} L${cx - 4} ${SH_Y + 14} M${cx + 4} ${SH_Y + 14} L${f1(cx + shx - 4)} ${SH_Y + 14}" stroke="#ecedb4" stroke-width="3"/>`);   // reflective stripes
    s.push(belt("#3a2a1a", "#9a8a6a"));
  } else if (L.job === "nurse") {
    s.push(`<path d="M${cx - 7} ${SH_Y - 3} L${cx} ${SH_Y + 9} L${cx + 7} ${SH_Y - 3}" fill="${d}"/><rect x="${cx - 13}" y="${SH_Y + 14}" width="8" height="8" rx="1" fill="${shade(t, -0.12)}"/><path d="M${cx - 10} ${SH_Y + 14} v-3" stroke="#333" stroke-width="1"/>`);
  } else if (L.job === "chef") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx + 6} ${SH_Y - 3} L${cx + 6} ${SH_Y + 1} L${cx - 6} ${SH_Y + 1} Z" fill="#ddd"/>`);
    for (const y of [SH_Y + 8, SH_Y + 18, SH_Y + 28]) s.push(`<circle cx="${cx - 4}" cy="${y}" r="1.3" fill="#b9b4a8"/><circle cx="${cx + 6}" cy="${y}" r="1.3" fill="#b9b4a8"/>`);
    s.push(`<path d="M${f1(cx - hipW)} ${HIP_Y - 14} L${f1(cx + hipW)} ${HIP_Y - 14} L${f1(cx + hipW + 3)} ${HIP_Y + 28} L${f1(cx - hipW - 3)} ${HIP_Y + 28} Z" fill="#fff" stroke="#ddd" stroke-width=".6"/>`);
  } else if (L.job === "retired") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} L${cx} ${SH_Y + 12} L${cx + 6} ${SH_Y - 3} Z" fill="#ece6d8"/><path d="M${cx} ${SH_Y + 12} L${cx} ${HIP_Y}" stroke="${d}" stroke-width="1"/>`);
    for (const y of [SH_Y + 20, SH_Y + 32, SH_Y + 44]) s.push(`<circle cx="${cx + 1.5}" cy="${y}" r="1.2" fill="#ddd"/>`);
    s.push(`<rect x="${cx - 13}" y="${HIP_Y - 20}" width="8" height="7" rx="1" fill="${shade(t, -0.15)}"/><rect x="${cx + 5}" y="${HIP_Y - 20}" width="8" height="7" rx="1" fill="${shade(t, -0.15)}"/>`);
  } else if (L.job === "student") {
    s.push(`<path d="M${cx - 9} ${SH_Y - 3} Q${cx} ${SH_Y + 9} ${cx + 9} ${SH_Y - 3}" fill="none" stroke="${d}" stroke-width="3"/><path d="M${f1(cx - waist + 2)} ${HIP_Y - 22} h${f1(2 * waist - 4)} l2 14 h${f1(-2 * waist)} Z" fill="${shade(t, -0.18)}"/>`);
    s.push(`<path d="M${f1(cx - shx + 6)} ${SH_Y - 2} L${f1(cx - waist + 2)} ${HIP_Y - 24} M${f1(cx + shx - 6)} ${SH_Y - 2} L${f1(cx + waist - 2)} ${HIP_Y - 24}" stroke="#36363e" stroke-width="3"/>`);   // backpack straps
  } else if (L.job === "runner") {
    s.push(`<path d="M${f1(cx - shx + 2)} ${SH_Y + 4} L${cx - 7} ${SH_Y - 3} M${f1(cx + shx - 2)} ${SH_Y + 4} L${cx + 7} ${SH_Y - 3}" stroke="${L.skin}" stroke-width="5"/><path d="M${f1(cx - waist)} ${SH_Y + 26} L${f1(cx + waist)} ${SH_Y + 26}" stroke="${shade(t, 0.5)}" stroke-width="2.5"/>`);
  } else {
    s.push(`<path d="M${cx - 6} ${SH_Y - 3} Q${cx} ${SH_Y + 4} ${cx + 6} ${SH_Y - 3}" fill="${shade(L.skin, -0.12)}"/><path d="M${cx - 6} ${SH_Y - 3} Q${cx} ${SH_Y + 4} ${cx + 6} ${SH_Y - 3}" fill="none" stroke="${d}" stroke-width="1"/>`);
    if (L.legs === "jeans" || L.legs === "trousers") s.push(belt(shade(L.legCol, -0.45), "#9a9a9a"));
  }
  return s.join("");
}

// the head from the front: shading, ears, hair in two tones, eyes with whites and lids, brows, nose, mouth by mood
function frontHead(L: Look, cx: number, mood: Mood, uid: string): string {
  const s: string[] = [], hy = HEAD_Y, rx = 12.5, ry = 15, sk = L.skin, ink = "#2a221c", hD = shade(L.hair, -0.3), hH = shade(L.hair, 0.22);
  // hair behind (long styles)
  if (L.hairStyle === "long") s.push(`<path d="M${cx - rx - 2} ${hy - 4} Q${cx - rx - 5} ${hy + 22} ${cx - rx + 1} ${hy + 27} L${cx + rx - 1} ${hy + 27} Q${cx + rx + 5} ${hy + 22} ${cx + rx + 2} ${hy - 4} Z" fill="${hD}"/>`);
  if (L.hairStyle === "bob") s.push(`<path d="M${cx - rx - 2} ${hy - 5} Q${cx - rx - 4} ${hy + 12} ${cx - rx + 1} ${hy + 14} L${cx + rx - 1} ${hy + 14} Q${cx + rx + 4} ${hy + 12} ${cx + rx + 2} ${hy - 5} Z" fill="${hD}"/>`);
  if (L.hairStyle === "ponytail") s.push(`<path d="M${cx + rx - 2} ${hy - 6} Q${cx + rx + 9} ${hy} ${cx + rx + 4} ${hy + 18} Q${cx + rx + 1} ${hy + 6} ${cx + rx - 4} ${hy}" fill="${hD}"/>`);
  if (L.hat === "hood") s.push(`<path d="M${cx - rx - 5} ${hy + 18} Q${cx - rx - 6} ${hy - ry - 7} ${cx} ${hy - ry - 6} Q${cx + rx + 6} ${hy - ry - 7} ${cx + rx + 5} ${hy + 18} Z" fill="${shade(L.top, -0.15)}"/>`);
  // ears and face
  s.push(`<ellipse cx="${cx - rx + 0.5}" cy="${hy + 2}" rx="2.6" ry="3.8" fill="${shade(sk, -0.08)}"/><ellipse cx="${cx + rx - 0.5}" cy="${hy + 2}" rx="2.6" ry="3.8" fill="${shade(sk, -0.08)}"/>`);
  if (L.earring) s.push(`<circle cx="${cx - rx + 0.5}" cy="${hy + 6.5}" r="1.1" fill="#e3c25a"/>`);
  s.push(`<path d="M${cx - rx} ${hy - 3} Q${cx - rx} ${hy - ry} ${cx} ${hy - ry} Q${cx + rx} ${hy - ry} ${cx + rx} ${hy - 3} Q${cx + rx} ${hy + 9} ${cx + 5} ${hy + ry - 1} Q${cx} ${hy + ry + 1.5} ${cx - 5} ${hy + ry - 1} Q${cx - rx} ${hy + 9} ${cx - rx} ${hy - 3} Z" fill="url(#${uid}s)"/>`);
  s.push(`<path d="M${cx + rx - 1} ${hy - 1} Q${cx + rx - 1} ${hy + 9} ${cx + 5} ${hy + ry - 1.5}" stroke="${shade(sk, -0.2)}" stroke-width="2" fill="none" opacity=".5"/>`);   // jaw shadow
  if (L.age === "older" || L.age === "elderly") s.push(`<path d="M${cx - 6} ${hy - 9} q6 -1.5 12 0 M${cx - 7} ${hy + 6} q1 3 0 5 M${cx + 7} ${hy + 6} q-1 3 0 5" stroke="${shade(sk, -0.22)}" stroke-width=".6" fill="none"/>`);
  // eyes
  const ey = hy + 1, ex = 5.2;
  const eye = (x: number, open = 1): string => open <= 0.2 ? `<path d="M${x - 2.6} ${ey} q2.6 1.6 5.2 0" stroke="${ink}" stroke-width="1.1" fill="none"/>`
    : `<ellipse cx="${x}" cy="${ey}" rx="2.7" ry="${f1(1.9 * open)}" fill="#fbfaf6"/><circle cx="${x}" cy="${ey}" r="${f1(1.45 * Math.min(1, open + 0.2))}" fill="${pick(rng(hash(L.skin + L.hair)), ["#3b2a1c", "#4a6a3a", "#3a5a7a", "#5a3a20"])}"/><circle cx="${x}" cy="${ey}" r=".7" fill="#111"/><circle cx="${x + 0.6}" cy="${ey - 0.6}" r=".35" fill="#fff"/>` +
      `<path d="M${x - 2.8} ${f1(ey - 0.4)} q2.8 ${f1(-2.4 * open)} 5.6 0" stroke="${ink}" stroke-width=".9" fill="none"/>`;
  const browY = ey - 4.6;
  const brow = (x: number, tilt: number, lift = 0): string => `<path d="M${x - 3} ${f1(browY + tilt - lift)} Q${x} ${f1(browY - 1.4 - lift)} ${x + 3} ${f1(browY - tilt - lift)}" stroke="${hD}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`;
  const my = hy + 9;
  switch (mood) {
    case "happy": s.push(eye(cx - ex, 0.75), eye(cx + ex, 0.75), brow(cx - ex, 0, 0.6), brow(cx + ex, 0, 0.6),
      `<path d="M${cx - 4.5} ${my - 0.5} Q${cx} ${my + 4.5} ${cx + 4.5} ${my - 0.5} Q${cx} ${my + 1.2} ${cx - 4.5} ${my - 0.5} Z" fill="#7a2a2a"/><path d="M${cx - 3.4} ${my} Q${cx} ${my + 1.4} ${cx + 3.4} ${my}" stroke="#fff" stroke-width="1" fill="none"/>`,
      `<ellipse cx="${cx - 8}" cy="${my - 3}" rx="2.4" ry="1.5" fill="#e0707a" opacity=".3"/><ellipse cx="${cx + 8}" cy="${my - 3}" rx="2.4" ry="1.5" fill="#e0707a" opacity=".3"/>`); break;
    case "busy": s.push(eye(cx - ex), eye(cx + ex), brow(cx - ex, 0.3), brow(cx + ex, 0.3), `<path d="M${cx - 3.5} ${my + 0.5} Q${cx} ${my + 1.2} ${cx + 3.5} ${my}" stroke="#7a3a32" stroke-width="1.3" fill="none" stroke-linecap="round"/>`); break;
    case "tired": s.push(eye(cx - ex, 0.45), eye(cx + ex, 0.45), brow(cx - ex, 0.9), brow(cx + ex, 0.9),
      `<path d="M${cx - ex - 2.4} ${ey + 2.6} q2.4 1.2 4.8 0 M${cx + ex - 2.4} ${ey + 2.6} q2.4 1.2 4.8 0" stroke="${shade(sk, -0.3)}" stroke-width=".8" fill="none"/>`, `<ellipse cx="${cx}" cy="${my + 0.8}" rx="1.8" ry="1.4" fill="#5a2a2a"/>`); break;
    case "angry": s.push(eye(cx - ex, 0.85), eye(cx + ex, 0.85), brow(cx - ex, -1.7), brow(cx + ex, 1.7).replace(/Q/, "Q"), `<path d="M${cx - 4} ${my + 1.5} Q${cx} ${my - 1.5} ${cx + 4} ${my + 1.5}" stroke="#5a2620" stroke-width="1.5" fill="none" stroke-linecap="round"/>`); break;
    case "scared": s.push(eye(cx - ex, 1.25), eye(cx + ex, 1.25), brow(cx - ex, 1.5, 1.3), brow(cx + ex, -1.5, 1.3), `<ellipse cx="${cx}" cy="${my + 1}" rx="2.2" ry="2.8" fill="#5a2a2a"/>`,
      `<path d="M${cx + rx - 2} ${hy - 7} q1.5 3 0 4.5 q-1.5 -1.5 0 -4.5" fill="#a9d6ff"/>`); break;
    case "drunk": s.push(eye(cx - ex, 0.35), eye(cx + ex, 0.7), brow(cx - ex, 0.6), brow(cx + ex, -0.6), `<path d="M${cx - 4.5} ${my} q2.2 2.6 4.5 0.6 q2.2 -2 4.5 0.6" stroke="#6a2a2a" stroke-width="1.3" fill="none" stroke-linecap="round"/>`,
      `<ellipse cx="${cx - 8}" cy="${my - 3}" rx="3" ry="2" fill="#e0505a" opacity=".38"/><ellipse cx="${cx + 8}" cy="${my - 3}" rx="3" ry="2" fill="#e0505a" opacity=".38"/>`); break;
  }
  // blinking lids (the animator shows them now and then)
  s.push(`<g data-p="lids" opacity="0"><ellipse cx="${cx - ex}" cy="${ey}" rx="3.1" ry="2.6" fill="${sk}"/><ellipse cx="${cx + ex}" cy="${ey}" rx="3.1" ry="2.6" fill="${sk}"/><path d="M${cx - ex - 2.6} ${ey + 0.6} q2.6 1.2 5.2 0 M${cx + ex - 2.6} ${ey + 0.6} q2.6 1.2 5.2 0" stroke="${ink}" stroke-width=".9" fill="none"/></g>`);
  // nose
  s.push(`<path d="M${cx + 0.4} ${hy + 0.5} Q${cx - 1.8} ${hy + 5} ${cx - 0.6} ${hy + 5.6} Q${cx + 1.6} ${hy + 6.4} ${cx + 2.2} ${hy + 5}" stroke="${shade(sk, -0.28)}" stroke-width="1" fill="none" stroke-linecap="round"/>`);
  if (mood === "drunk") s.push(`<ellipse cx="${cx}" cy="${hy + 5}" rx="1.8" ry="1.3" fill="#e0505a" opacity=".45"/>`);
  // facial hair
  if (L.beard === "full") s.push(`<path d="M${cx - rx + 1.5} ${hy + 1} Q${cx - rx + 2} ${hy + ry + 1} ${cx} ${hy + ry + 2} Q${cx + rx - 2} ${hy + ry + 1} ${cx + rx - 1.5} ${hy + 1} Q${cx + 6} ${my + 5} ${cx} ${my + 4} Q${cx - 6} ${my + 5} ${cx - rx + 1.5} ${hy + 1} Z" fill="${L.hair}" opacity=".95"/>`);
  if (L.beard === "full" || L.beard === "moustache") s.push(`<path d="M${cx - 5} ${my - 1.6} Q${cx} ${my - 4} ${cx + 5} ${my - 1.6} Q${cx} ${my - 2.4} ${cx - 5} ${my - 1.6} Z" fill="${L.hair}"/>`);
  if (L.beard === "stubble") s.push(`<path d="M${cx - rx + 2} ${hy + 5} Q${cx} ${hy + ry + 5} ${cx + rx - 2} ${hy + 5}" stroke="${L.hair}" stroke-width="5" fill="none" opacity=".2"/>`);
  if (L.glasses) s.push(`<g stroke="#2a2a2a" stroke-width="1" fill="#fff" fill-opacity=".12"><rect x="${cx - ex - 3.6}" y="${ey - 2.8}" width="7.2" height="5.8" rx="2"/><rect x="${cx + ex - 3.6}" y="${ey - 2.8}" width="7.2" height="5.8" rx="2"/><path d="M${cx - 1.6} ${ey - 0.5} h3.2" fill="none"/></g>`);
  // hair on top, two tones
  const t0 = hy - ry;
  const cap = `M${cx - rx - 1} ${hy - 1} Q${cx - rx - 1.6} ${t0 - 4} ${cx} ${t0 - 3.4} Q${cx + rx + 1.6} ${t0 - 4} ${cx + rx + 1} ${hy - 1} Q${cx + rx - 3} ${t0 + 5} ${cx + 1} ${t0 + 6} Q${cx - rx + 3} ${t0 + 5} ${cx - rx - 1} ${hy - 1} Z`;
  if (["short", "bob", "long", "ponytail", "bun"].includes(L.hairStyle)) s.push(`<path d="${cap}" fill="${L.hair}"/><path d="M${cx - 6} ${t0 - 1.5} Q${cx - 1} ${t0 - 3} ${cx + 5} ${t0 - 1}" stroke="${hH}" stroke-width="1.2" fill="none" opacity=".8"/><path d="M${cx - 2} ${t0 + 4} q3 -4 8 -3" stroke="${hD}" stroke-width=".9" fill="none"/>`);
  if (L.hairStyle === "side") s.push(`<path d="M${cx - rx - 1} ${hy - 2} Q${cx - rx} ${t0 - 4} ${cx + 3} ${t0 - 3.5} Q${cx + rx + 2} ${t0 - 2} ${cx + rx + 1} ${hy - 3} Q${cx + 4} ${t0 + 2} ${cx - 6} ${t0 + 8} Z" fill="${L.hair}"/><path d="M${cx - 3} ${t0 - 2} q4 1 9 0" stroke="${hH}" stroke-width="1.1" fill="none"/>`);
  if (L.hairStyle === "buzz") s.push(`<path d="M${cx - rx + 0.5} ${hy - 3} Q${cx} ${t0 - 3} ${cx + rx - 0.5} ${hy - 3} Q${cx} ${t0 + 3} ${cx - rx + 0.5} ${hy - 3} Z" fill="${L.hair}" opacity=".8"/>`);
  if (L.hairStyle === "curly") for (let i = 0; i < 9; i++) { const a = Math.PI * (1.02 + i * 0.12); s.push(`<circle cx="${f1(cx + Math.cos(a) * (rx + 1))}" cy="${f1(hy - 2 + Math.sin(a) * (ry - 1))}" r="4.2" fill="${i % 3 ? L.hair : hH}"/>`); }
  if (L.hairStyle === "bun") s.push(`<circle cx="${cx}" cy="${t0 - 3.5}" r="5" fill="${L.hair}"/><path d="M${cx - 3} ${t0 - 4} q3 -2 6 0" stroke="${hH}" stroke-width="1" fill="none"/>`);
  if (L.hairStyle === "bald" && L.age !== "young") s.push(`<path d="M${cx - rx + 0.5} ${hy - 1} q-0.5 -5 1.5 -8 M${cx + rx - 0.5} ${hy - 1} q0.5 -5 -1.5 -8" stroke="${L.hair}" stroke-width="2.6" fill="none"/>`);
  // hats
  if (L.hat === "police") s.push(`<path d="M${cx - rx - 2} ${t0 + 6} Q${cx} ${t0 - 9} ${cx + rx + 2} ${t0 + 6} Z" fill="#1d2f5c"/><rect x="${cx - rx - 2}" y="${t0 + 4}" width="${2 * rx + 4}" height="4" fill="#0f1a33"/><path d="M${cx - rx} ${t0 + 8} Q${cx} ${t0 + 12} ${cx + rx} ${t0 + 8} Z" fill="#0a1022"/><path d="M${cx - 2.4} ${t0 - 1} l2.4 -2.4 l2.4 2.4 l0 2.4 l-2.4 1.6 l-2.4 -1.6 z" fill="#d6b44c"/>`);
  if (L.hat === "hardhat") s.push(`<path d="M${cx - rx - 2} ${t0 + 6} Q${cx} ${t0 - 11} ${cx + rx + 2} ${t0 + 6} Z" fill="#f2c230"/><path d="M${cx} ${t0 - 4} v9" stroke="#d9a91a" stroke-width="2"/><rect x="${cx - rx - 4}" y="${t0 + 5}" width="${2 * rx + 8}" height="2.6" rx="1.3" fill="#d9a91a"/>`);
  if (L.hat === "chef") s.push(`<path d="M${cx - 10} ${t0 + 4} L${cx - 10} ${t0 - 3} Q${cx - 15} ${t0 - 14} ${cx - 5} ${t0 - 12} Q${cx} ${t0 - 19} ${cx + 5} ${t0 - 12} Q${cx + 15} ${t0 - 14} ${cx + 10} ${t0 - 3} L${cx + 10} ${t0 + 4} Z" fill="#fbfaf6" stroke="#ddd" stroke-width=".6"/><path d="M${cx - 10} ${t0 + 1} h20" stroke="#e6e2d8" stroke-width="1"/>`);
  if (L.hat === "cap") s.push(`<path d="M${cx - rx - 1} ${t0 + 6} Q${cx} ${t0 - 10} ${cx + rx + 1} ${t0 + 6} Z" fill="#2f3a4c"/><path d="M${cx - 2} ${t0 + 4.5} Q${cx + rx + 12} ${t0 + 3.5} ${cx + rx + 8} ${t0 + 8} L${cx} ${t0 + 7.5} Z" fill="#232c3a"/>`);
  if (L.hat === "beanie") s.push(`<path d="M${cx - rx - 1.5} ${t0 + 7} Q${cx} ${t0 - 12} ${cx + rx + 1.5} ${t0 + 7} Z" fill="#7a3a3a"/><rect x="${cx - rx - 1.5}" y="${t0 + 3}" width="${2 * rx + 3}" height="4.5" rx="2" fill="#5e2c2c"/>`);
  if (L.hat === "bandana") s.push(`<path d="M${cx - rx - 1.5} ${hy - 2} Q${cx} ${t0 - 6} ${cx + rx + 1.5} ${hy - 2} L${cx + rx + 1} ${hy - 5} Q${cx} ${t0 - 1} ${cx - rx - 1} ${hy - 5} Z" fill="${L.top}"/><path d="M${cx + rx} ${hy - 4} l6 3 l-3 3 z" fill="${L.top}"/>`);
  if (L.headphones) s.push(`<path d="M${cx - rx - 1.5} ${hy + 1} Q${cx - rx - 1.5} ${t0 - 6} ${cx} ${t0 - 6} Q${cx + rx + 1.5} ${t0 - 6} ${cx + rx + 1.5} ${hy + 1}" stroke="#222" stroke-width="2.2" fill="none"/><rect x="${cx - rx - 4}" y="${hy - 4}" width="5" height="8.5" rx="2.4" fill="#e14b4b"/><rect x="${cx + rx - 1}" y="${hy - 4}" width="5" height="8.5" rx="2.4" fill="#e14b4b"/>`);
  return `<g data-p="mouthless">${s.join("")}</g>`;
}

// ---- SIDE VIEW (walking, running; facing right). Far limbs darker, behind; near limbs in front.
function sideBody(L: Look, uid: string, o: Who): string {
  const b = L.build, cx = 60, sk = L.skin, skD = shade(sk, -0.15);
  const top = `url(#${uid}t)`, leg = `url(#${uid}l)`;
  const p: string[] = [gradients(L, uid), `<ellipse data-p="shadow" cx="${cx}" cy="${G + 1}" rx="${20 * b}" ry="3" fill="#000" opacity=".16"/>`];
  p.push(`<g data-p="root">`);
  const legPart = (n: "N" | "F"): string => {
    const dark = n === "F" ? -0.22 : 0;
    const lc = shade(L.legCol, dark), sc = shade(sk, dark);
    const lf = n === "F" ? lc : leg;
    const thigh = L.legs === "shorts" ? seg(cx, HIP_Y, 18, 14 * b, 12 * b, lf) + seg(cx, HIP_Y + 16, L1 - 16, 10 * b, 8.5 * b, sc)
      : L.legs === "skirt" ? seg(cx, HIP_Y, L1, 11 * b, 8.5 * b, sc) : seg(cx, HIP_Y, L1, 14 * b, 10.5 * b, lf);
    const covered = L.legs === "trousers" || L.legs === "jeans";
    const shin = covered ? seg(cx, HIP_Y + L1, L2, 10.5 * b, 9 * b, lf) + `<rect x="${f1(cx - 4.8 * b)}" y="${HIP_Y + L1 + L2 - 3}" width="${f1(9.6 * b)}" height="3" fill="${shade(lc, -0.2)}"/>` : seg(cx, HIP_Y + L1, L2, 8.5 * b, 6.5 * b, sc);
    const knee = covered ? `<circle cx="${cx}" cy="${HIP_Y + L1}" r="${f1(5.2 * b)}" fill="${lc}"/><path d="M${cx + 2} ${HIP_Y + L1 - 3} q2 3 0 6" stroke="${shade(lc, -0.3)}" stroke-width=".8" fill="none"/>` : `<circle cx="${cx}" cy="${HIP_Y + L1}" r="${f1(4.2 * b)}" fill="${sc}"/>`;
    const ay = HIP_Y + L1 + L2, shoe = shade(L.shoe, dark), boot = L.role === "police" || L.job === "builder";
    // a shoe from the side: heel under the ankle, toe forward, a sole
    const foot = `<path d="M${cx - 5} ${G} L${cx - 5} ${ay - (boot ? 6 : 2)} Q${cx + 1} ${ay - (boot ? 7 : 3.5)} ${cx + 5} ${ay + 1} Q${cx + 13} ${ay + 3} ${cx + 13.5} ${G - 1} L${cx + 13.5} ${G} Z" fill="${shoe}"/>` +
      `<path d="M${cx - 5.5} ${G - 1.8} L${cx + 14} ${G - 1.8} L${cx + 14} ${G + 0.4} Q${cx + 4} ${G + 1} ${cx - 5.5} ${G + 0.4} Z" fill="${shade(shoe, L.shoe === "#efefea" ? -0.25 : -0.45)}"/>` +
      `<path d="M${cx + 1} ${ay - 1} q3 1 5 3" stroke="${shade(shoe, 0.35)}" stroke-width=".7" fill="none"/>`;
    return `<g data-p="thigh${n}" data-px="${cx}" data-py="${HIP_Y}">${thigh}<g data-p="shin${n}" data-px="${cx}" data-py="${HIP_Y + L1}">${shin}${knee}<g data-p="foot${n}" data-px="${cx}" data-py="${ay}">${foot}</g></g></g>`;
  };
  const armPart = (n: "N" | "F"): string => {
    const dark = n === "F" ? -0.22 : 0;
    const tc = shade(L.top, dark), sc = shade(sk, dark), x = cx + 1, y = SH_Y + 1;
    const tf = n === "F" ? tc : top;
    const up = L.sleeve === "none" ? seg(x, y, U1, 7.5 * b, 6.5 * b, sc) : L.sleeve === "short" ? seg(x, y, 14, 9.5 * b, 9 * b, tf) + seg(x, y + 12, U1 - 12, 6.8 * b, 6.2 * b, sc) : seg(x, y, U1, 9.5 * b, 8.2 * b, tf);
    const fore = L.sleeve === "long" ? seg(x, y + U1, U2, 8.2 * b, 7 * b, tf) + `<rect x="${f1(x - 3.8 * b)}" y="${y + U1 + U2 - 2.5}" width="${f1(7.6 * b)}" height="2.5" fill="${shade(tc, -0.25)}"/>` : seg(x, y + U1, U2, 6.2 * b, 5.4 * b, sc);
    const elbow = `<circle cx="${x}" cy="${y + U1}" r="${f1((L.sleeve === "long" ? 4.1 : 3.1) * b)}" fill="${L.sleeve === "long" ? tc : sc}"/>`;
    return `<g data-p="up${n}" data-px="${x}" data-py="${y}">${up}<g data-p="fore${n}" data-px="${x}" data-py="${y + U1}">${elbow}${fore}<g data-p="hand${n}" data-px="${x}" data-py="${y + U1 + U2}">${hand(x, y + U1 + U2, sc, 1)}</g></g></g>`;
  };
  p.push(legPart("F"));
  p.push(`<g data-p="upper" data-px="${cx}" data-py="${HIP_Y}">`);
  p.push(armPart("F"));
  // torso in profile: chest forward, back behind; shading on the far side
  const fr = 11 * b, bk = 10 * b;
  p.push(`<path d="M${cx - 4} ${NECK_Y - 4} L${cx + 4} ${NECK_Y - 4} L${cx + 5} ${SH_Y + 1} L${cx - 5} ${SH_Y + 1} Z" fill="${skD}"/>`);
  p.push(`<path d="M${f1(cx - bk)} ${SH_Y + 3} Q${f1(cx - bk - 1)} ${SH_Y - 2} ${f1(cx - bk + 5)} ${SH_Y - 3} L${f1(cx + fr - 5)} ${SH_Y - 3} Q${f1(cx + fr + 2)} ${SH_Y + 6} ${f1(cx + fr)} ${SH_Y + 20} L${f1(cx + fr - 2)} ${HIP_Y - 16} L${f1(cx + fr)} ${HIP_Y + 3} L${f1(cx - bk - 1)} ${HIP_Y + 3} Q${f1(cx - bk - 3)} ${HIP_Y - 24} ${f1(cx - bk)} ${SH_Y + 3} Z" fill="${top}"/>`);
  p.push(`<path d="M${f1(cx - bk + 3)} ${SH_Y + 4} Q${f1(cx - bk + 1)} ${HIP_Y - 24} ${f1(cx - bk + 2)} ${HIP_Y}" stroke="${shade(L.top, -0.3)}" stroke-width="1" fill="none" opacity=".6"/>`);   // side seam
  p.push(sideClothes(L, cx, fr, bk));
  if (L.legs === "skirt") p.push(`<path d="M${f1(cx - bk - 1)} ${HIP_Y - 4} L${f1(cx + fr)} ${HIP_Y - 4} L${f1(cx + fr + 7)} ${HIP_Y + 34} Q${cx} ${HIP_Y + 38} ${f1(cx - bk - 7)} ${HIP_Y + 34} Z" fill="${leg}"/>`);
  if (L.bag && L.role === "ped") p.push(`<rect x="${f1(cx - bk - 9)}" y="${HIP_Y - 16}" width="12" height="15" rx="2.5" fill="#7a5a3a"/><path d="M${f1(cx - bk - 3)} ${HIP_Y - 16} L${cx + 2} ${SH_Y}" stroke="#5b4430" stroke-width="2.4"/>`);
  if (L.job === "student" && L.role === "ped") p.push(`<path d="M${f1(cx - bk - 1)} ${SH_Y + 2} Q${f1(cx - bk - 13)} ${SH_Y + 10} ${f1(cx - bk - 11)} ${HIP_Y - 18} L${f1(cx - bk)} ${HIP_Y - 14} Z" fill="#36363e"/><path d="M${f1(cx - bk + 1)} ${SH_Y} L${f1(cx - 2)} ${SH_Y + 22}" stroke="#2a2a30" stroke-width="2.6"/>`);   // a backpack
  p.push(`<g data-p="head" data-px="${cx}" data-py="${NECK_Y}">${sideHead(L, cx, o.mood, uid)}</g>`);
  p.push(armPart("N"));
  p.push(`</g>`);   // upper
  p.push(legPart("N"));
  p.push(`</g>`);   // root
  return p.join("");
}

function sideClothes(L: Look, cx: number, fr: number, bk: number): string {
  const t = L.top, d = shade(t, -0.3), s: string[] = [];
  const belt = (col: string): string => `<rect x="${f1(cx - bk - 1)}" y="${HIP_Y - 5}" width="${f1(fr + bk + 1)}" height="5" fill="${col}"/>`;
  if (L.role === "police") {
    s.push(`<path d="M${cx - 1} ${SH_Y - 3} L${cx + 7} ${SH_Y - 3} L${cx + 4} ${SH_Y + 4} Z" fill="#e9edf2"/><rect x="${cx + 3}" y="${SH_Y + 10}" width="6" height="7" rx="1" fill="${d}"/>`);
    s.push(belt("#141414"), `<rect x="${f1(cx + fr - 6)}" y="${HIP_Y - 7}" width="6" height="9" rx="1" fill="#222"/><rect x="${f1(cx - bk + 1)}" y="${HIP_Y - 7}" width="7" height="9" rx="1" fill="#222"/>`);
    s.push(`<rect x="${cx - 5}" y="${SH_Y - 2}" width="9" height="3" fill="#2b3f73"/>`);
  } else if (L.role === "gang" || L.job === "student") {
    s.push(`<path d="M${f1(cx - bk - 2)} ${SH_Y - 2} Q${f1(cx - bk - 7)} ${NECK_Y - 2} ${f1(cx - bk + 4)} ${NECK_Y - 5} L${cx - 2} ${SH_Y - 2} Z" fill="${d}"/>`);   // hood at the back
    s.push(`<path d="M${f1(cx + fr - 8)} ${HIP_Y - 22} h7 l1.5 13 h-9 Z" fill="${shade(t, -0.18)}"/>`);
    if (L.role === "gang") s.push(`<path d="M${cx + 2} ${SH_Y - 2} Q${cx + 9} ${SH_Y + 8} ${cx + 8} ${SH_Y + 14}" stroke="#cfc8ac" stroke-width="1.3" fill="none" stroke-dasharray="1.6 1.2"/>`);
  } else if (L.role === "staff") {
    s.push(`<path d="M${f1(cx + fr - 3)} ${SH_Y + 10} L${f1(cx + fr + 1)} ${SH_Y + 12} L${f1(cx + fr + 4)} ${HIP_Y + 26} L${cx} ${HIP_Y + 26} L${cx + 2} ${SH_Y + 12} Z" fill="#ebe5d3"/><path d="M${cx + 2} ${HIP_Y - 8} L${f1(cx - bk)} ${HIP_Y - 9}" stroke="#ebe5d3" stroke-width="1.4"/>`);
  } else if (L.job === "office") {
    s.push(`<path d="M${cx} ${SH_Y - 3} L${cx + 8} ${SH_Y - 3} L${f1(cx + fr)} ${SH_Y + 22} Z" fill="#f2f2ee"/><path d="M${cx + 2} ${SH_Y - 3} L${f1(cx + fr - 2)} ${SH_Y + 24}" stroke="${d}" stroke-width="2"/><path d="M${f1(cx + fr - 1)} ${SH_Y + 2} L${f1(cx + fr + 1)} ${SH_Y + 26}" stroke="#8c3a3a" stroke-width="2.4"/>`);
  } else if (L.job === "builder") {
    s.push(`<path d="M${cx - 6} ${SH_Y - 2} L${f1(cx + fr)} ${SH_Y + 2} L${f1(cx + fr - 1)} ${HIP_Y - 2} L${cx - 6} ${HIP_Y - 2} Z" fill="#f08a24"/><path d="M${cx - 6} ${HIP_Y - 22} L${f1(cx + fr - 1)} ${HIP_Y - 22} M${cx - 6} ${SH_Y + 14} L${f1(cx + fr)} ${SH_Y + 14}" stroke="#ecedb4" stroke-width="3"/>`, belt("#3a2a1a"));
  } else if (L.job === "chef") {
    s.push(`<path d="M${cx} ${HIP_Y - 14} L${f1(cx + fr + 1)} ${HIP_Y - 14} L${f1(cx + fr + 4)} ${HIP_Y + 28} L${cx} ${HIP_Y + 28} Z" fill="#fff" stroke="#ddd" stroke-width=".6"/>`);
  } else if (L.job === "runner") {
    s.push(`<path d="M${f1(cx - bk + 2)} ${SH_Y + 26} L${f1(cx + fr)} ${SH_Y + 26}" stroke="${shade(t, 0.5)}" stroke-width="2.5"/>`);
  } else if (L.legs === "jeans" || L.legs === "trousers") s.push(belt(shade(L.legCol, -0.45)));
  return s.join("");
}

// the head in profile, facing right
function sideHead(L: Look, cx: number, mood: Mood, uid: string): string {
  const s: string[] = [], hy = HEAD_Y, ink = "#2a221c", sk = L.skin, hD = shade(L.hair, -0.3), hH = shade(L.hair, 0.22);
  if (L.hat === "hood") s.push(`<path d="M${cx - 14} ${hy + 16} Q${cx - 17} ${hy - 20} ${cx + 1} ${hy - 19} Q${cx + 14} ${hy - 17} ${cx + 13} ${hy + 2} L${cx + 6} ${hy + 14} Z" fill="${shade(L.top, -0.15)}"/>`);
  if (L.hairStyle === "long") s.push(`<path d="M${cx - 12} ${hy - 6} Q${cx - 16} ${hy + 18} ${cx - 8} ${hy + 26} L${cx - 1} ${hy + 22} L${cx - 2} ${hy - 6} Z" fill="${hD}"/>`);
  if (L.hairStyle === "ponytail") s.push(`<path d="M${cx - 11} ${hy - 8} Q${cx - 22} ${hy - 2} ${cx - 17} ${hy + 16} Q${cx - 15} ${hy + 3} ${cx - 9} ${hy - 1}" fill="${hD}"/>`);
  // cranium, face profile with brow, nose, lips, chin
  s.push(`<path d="M${cx - 11} ${hy + 2} Q${cx - 13} ${hy - 15} ${cx + 1} ${hy - 15} Q${cx + 11} ${hy - 15} ${cx + 12} ${hy - 4} L${cx + 12.5} ${hy - 1} L${cx + 15} ${hy + 4.5} Q${cx + 15.4} ${hy + 5.6} ${cx + 12.6} ${hy + 6} L${cx + 12.8} ${hy + 8} Q${cx + 13.6} ${hy + 9} ${cx + 12.6} ${hy + 10} Q${cx + 13.2} ${hy + 11.2} ${cx + 12} ${hy + 12} Q${cx + 11} ${hy + 15.5} ${cx + 5} ${hy + 15} Q${cx - 2} ${hy + 14} ${cx - 5} ${hy + 10} Q${cx - 10} ${hy + 9} ${cx - 11} ${hy + 2} Z" fill="url(#${uid}s)"/>`);
  s.push(`<path d="M${cx + 4} ${hy + 14} Q${cx - 2} ${hy + 13} ${cx - 5} ${hy + 10}" stroke="${shade(sk, -0.22)}" stroke-width="1.4" fill="none" opacity=".6"/>`);   // jaw shadow
  s.push(`<ellipse cx="${cx - 2}" cy="${hy + 2}" rx="2.6" ry="3.8" fill="${shade(sk, -0.1)}"/><path d="M${cx - 2.6} ${hy + 0.5} q1.4 1.2 0 3" stroke="${shade(sk, -0.3)}" stroke-width=".7" fill="none"/>`);   // ear
  if (L.earring) s.push(`<circle cx="${cx - 2}" cy="${hy + 6.5}" r="1.1" fill="#e3c25a"/>`);
  // eye (one, toward the front), brow, mouth by mood
  const ex = cx + 8, ey = hy + 0.5;
  const open = mood === "tired" ? 0.45 : mood === "scared" ? 1.25 : mood === "drunk" ? 0.5 : mood === "happy" ? 0.75 : 1;
  s.push(`<path d="M${ex - 2} ${ey} Q${ex} ${f1(ey - 1.9 * open)} ${ex + 2.2} ${ey} Q${ex} ${f1(ey + 1.4 * open)} ${ex - 2} ${ey} Z" fill="#fbfaf6"/><circle cx="${ex + 0.7}" cy="${ey}" r="${f1(1.1 * Math.min(1, open + 0.2))}" fill="#2b2218"/>`);
  s.push(`<path d="M${ex - 2.2} ${ey - 0.2} Q${ex} ${f1(ey - 2.2 * open)} ${ex + 2.4} ${ey - 0.3}" stroke="${ink}" stroke-width=".9" fill="none"/>`);
  const tilt = mood === "angry" ? 1.5 : mood === "scared" ? -1.6 : mood === "tired" ? 0.8 : 0;
  s.push(`<path d="M${ex - 2.5} ${f1(ey - 4 - tilt * 0.3)} Q${ex} ${ey - 5.2} ${ex + 3} ${f1(ey - 4 + tilt)}" stroke="${hD}" stroke-width="1.5" fill="none" stroke-linecap="round"/>`);
  s.push(`<g data-p="lids" opacity="0"><path d="M${ex - 2.4} ${ey} Q${ex} ${ey - 2.4} ${ex + 2.6} ${ey} Q${ex} ${ey + 1.6} ${ex - 2.4} ${ey} Z" fill="${sk}"/><path d="M${ex - 2.2} ${ey + 0.4} q2.2 1 4.6 0" stroke="${ink}" stroke-width=".8" fill="none"/></g>`);
  const mx = cx + 11.4, my = hy + 9.5;
  s.push(mood === "happy" ? `<path d="M${mx - 3} ${my - 0.5} Q${mx - 1} ${my + 1.8} ${mx + 1} ${my - 0.4}" stroke="#7a2a2a" stroke-width="1.2" fill="none"/>`
    : mood === "angry" ? `<path d="M${mx - 3} ${my + 0.8} Q${mx - 1} ${my - 0.8} ${mx + 1} ${my + 0.4}" stroke="#5a2620" stroke-width="1.2" fill="none"/>`
    : mood === "scared" ? `<ellipse cx="${mx}" cy="${my}" rx="1.1" ry="1.6" fill="#5a2a2a"/>`
    : `<path d="M${mx - 2.6} ${my} L${mx + 0.8} ${my}" stroke="#7a3a32" stroke-width="1.1" stroke-linecap="round"/>`);
  if (mood === "drunk") s.push(`<ellipse cx="${cx + 9}" cy="${hy + 6}" rx="2.6" ry="1.8" fill="#e0505a" opacity=".38"/><circle cx="${cx + 14.4}" cy="${hy + 4.6}" r="1.3" fill="#e0505a" opacity=".5"/>`);
  if (L.beard === "full") s.push(`<path d="M${cx - 4} ${hy + 6} Q${cx - 3} ${hy + 16} ${cx + 5} ${hy + 16.5} Q${cx + 12} ${hy + 16} ${cx + 12.6} ${hy + 10.5} L${cx + 9} ${hy + 8} Q${cx + 2} ${hy + 10} ${cx - 4} ${hy + 6} Z" fill="${L.hair}"/>`);
  if (L.beard === "full" || L.beard === "moustache") s.push(`<path d="M${cx + 9} ${hy + 7} Q${cx + 12} ${hy + 6.4} ${cx + 13} ${hy + 8} Q${cx + 11} ${hy + 8.6} ${cx + 9} ${hy + 8.2} Z" fill="${L.hair}"/>`);
  if (L.beard === "stubble") s.push(`<path d="M${cx - 3} ${hy + 8} Q${cx + 3} ${hy + 16} ${cx + 11} ${hy + 12}" stroke="${L.hair}" stroke-width="4.5" fill="none" opacity=".2"/>`);
  if (L.glasses) s.push(`<rect x="${ex - 3.2}" y="${ey - 2.6}" width="6.6" height="5.2" rx="1.8" fill="#fff" fill-opacity=".12" stroke="#2a2a2a" stroke-width="1"/><path d="M${ex - 3.2} ${ey - 0.6} L${cx - 1} ${hy}" stroke="#2a2a2a" stroke-width=".9"/>`);
  // hair from the side
  const t0 = hy - 15;
  if (["short", "bob", "long", "ponytail", "bun", "side"].includes(L.hairStyle)) s.push(`<path d="M${cx - 12} ${hy + (L.hairStyle === "bob" ? 12 : 4)} Q${cx - 14} ${t0 - 4} ${cx + 2} ${t0 - 3.5} Q${cx + 12} ${t0 - 2} ${cx + 12.5} ${hy - 5} Q${cx + 6} ${t0 + 3} ${cx + 1} ${t0 + 4} Q${cx - 3} ${hy - 4} ${cx - 4} ${hy + 1} Q${cx - 8} ${hy + 2} ${cx - 12} ${hy + (L.hairStyle === "bob" ? 12 : 4)} Z" fill="${L.hair}"/><path d="M${cx - 6} ${t0 - 1} Q${cx + 1} ${t0 - 3.4} ${cx + 8} ${t0 - 0.5}" stroke="${hH}" stroke-width="1.2" fill="none"/>`);
  if (L.hairStyle === "buzz") s.push(`<path d="M${cx - 11} ${hy - 1} Q${cx - 12} ${t0 - 2.5} ${cx + 2} ${t0 - 2} Q${cx + 11} ${t0} ${cx + 11.5} ${hy - 5} Q${cx + 4} ${t0 + 3} ${cx - 3} ${hy - 4} Z" fill="${L.hair}" opacity=".8"/>`);
  if (L.hairStyle === "curly") for (let i = 0; i < 8; i++) { const a = Math.PI * (0.95 + i * 0.14); s.push(`<circle cx="${f1(cx + Math.cos(a) * 12)}" cy="${f1(hy - 3 + Math.sin(a) * 13)}" r="4.2" fill="${i % 3 ? L.hair : hH}"/>`); }
  if (L.hairStyle === "bun") s.push(`<circle cx="${cx - 8}" cy="${t0 - 1}" r="5" fill="${L.hair}"/>`);
  if (L.hairStyle === "bald" && L.age !== "young") s.push(`<path d="M${cx - 11} ${hy + 2} Q${cx - 12} ${hy - 6} ${cx - 8} ${hy - 9}" stroke="${L.hair}" stroke-width="3" fill="none"/>`);
  if (L.hat === "police") s.push(`<path d="M${cx - 13} ${t0 + 7} Q${cx - 11} ${t0 - 8} ${cx + 4} ${t0 - 6} Q${cx + 13} ${t0 - 4} ${cx + 12} ${t0 + 6} Z" fill="#1d2f5c"/><rect x="${cx - 13}" y="${t0 + 4}" width="25" height="4" fill="#0f1a33"/><path d="M${cx + 10} ${t0 + 7} L${cx + 19} ${t0 + 9} L${cx + 10} ${t0 + 10} Z" fill="#0a1022"/><path d="M${cx + 7} ${t0 - 2} l2 -2 l2 2 l0 2 l-2 1.4 l-2 -1.4 z" fill="#d6b44c"/>`);
  if (L.hat === "hardhat") s.push(`<path d="M${cx - 13} ${t0 + 7} Q${cx - 10} ${t0 - 11} ${cx + 3} ${t0 - 9} Q${cx + 14} ${t0 - 6} ${cx + 13} ${t0 + 7} Z" fill="#f2c230"/><rect x="${cx - 15}" y="${t0 + 5}" width="32" height="2.6" rx="1.3" fill="#d9a91a"/>`);
  if (L.hat === "chef") s.push(`<path d="M${cx - 11} ${t0 + 5} L${cx - 11} ${t0 - 3} Q${cx - 15} ${t0 - 14} ${cx - 3} ${t0 - 13} Q${cx + 3} ${t0 - 19} ${cx + 8} ${t0 - 12} Q${cx + 15} ${t0 - 10} ${cx + 10} ${t0 - 2} L${cx + 10} ${t0 + 5} Z" fill="#fbfaf6" stroke="#ddd" stroke-width=".6"/>`);
  if (L.hat === "cap") s.push(`<path d="M${cx - 12} ${t0 + 6} Q${cx - 11} ${t0 - 9} ${cx + 3} ${t0 - 8} Q${cx + 12} ${t0 - 6} ${cx + 12} ${t0 + 6} Z" fill="#2f3a4c"/><path d="M${cx + 10} ${t0 + 4} Q${cx + 22} ${t0 + 4} ${cx + 22} ${t0 + 7.5} L${cx + 10} ${t0 + 7.5} Z" fill="#232c3a"/>`);
  if (L.hat === "beanie") s.push(`<path d="M${cx - 12.5} ${t0 + 7} Q${cx - 12} ${t0 - 11} ${cx + 2} ${t0 - 10} Q${cx + 13} ${t0 - 8} ${cx + 12.5} ${t0 + 7} Z" fill="#7a3a3a"/><rect x="${cx - 12.5}" y="${t0 + 3}" width="25" height="4.5" rx="2" fill="#5e2c2c"/>`);
  if (L.hat === "bandana") s.push(`<path d="M${cx - 12} ${hy - 1} Q${cx - 11} ${t0 - 5} ${cx + 3} ${t0 - 4} Q${cx + 12} ${t0 - 2} ${cx + 12} ${hy - 5} Q${cx} ${t0 + 1} ${cx - 10} ${hy - 4} Z" fill="${L.top}"/><path d="M${cx - 11} ${hy - 3} l-7 3 l2 4 z" fill="${L.top}"/>`);
  if (L.headphones) s.push(`<path d="M${cx - 2} ${hy - 1} Q${cx - 4} ${t0 - 6} ${cx + 3} ${t0 - 6}" stroke="#222" stroke-width="2.2" fill="none"/><rect x="${cx - 5}" y="${hy - 3}" width="6" height="8.5" rx="2.6" fill="#e14b4b"/>`);
  return s.join("");
}

// =====================================================================================================================
// The animator: one requestAnimationFrame loop for every figure on the page, each posed by a function of time.
// Angles in degrees, SVG's sense (positive turns clockwise; facing right, a limb hanging down turns BACK).
// =====================================================================================================================
const RAD = Math.PI / 180;
const ease = (u: number): number => 0.5 - 0.5 * Math.cos(Math.PI * Math.max(0, Math.min(1, u)));   // in and out
const wrap = (p: number): number => p - Math.floor(p);

interface Leg { thigh: number; shin: number; foot: number; ax: number; ay: number }
// Two-bone IK: the hip at (hx, hy), the ankle wanted at (ax, ay); the knee bends forward (facing right).
function solve(hx: number, hy: number, ax: number, ay: number, footAngle: number): Leg {
  let dx = ax - hx, dy = ay - hy;
  let d = Math.hypot(dx, dy);
  const max = L1 + L2 - 0.05;
  if (d > max) { dx *= max / d; dy *= max / d; d = max; }
  const base = Math.atan2(dx, dy);   // from straight down, positive forward
  const a = Math.acos(Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d))));
  const th = base + a;               // the thigh forward of the line hip-ankle: the knee in front
  const kx = hx + L1 * Math.sin(th), ky = hy + L1 * Math.cos(th);
  const sh = Math.atan2(hx + dx - kx, hy + dy - ky);
  const thigh = -th / RAD, shinAbs = -sh / RAD;
  return { thigh, shin: shinAbs - thigh, foot: -footAngle - shinAbs, ax: hx + dx, ay: hy + dy };
}

export interface Gait { stride: number; stance: number; lift: number; period: number; lean: number; bounce: number; run: boolean }
export const WALK: Gait = { stride: 42, stance: 0.62, lift: 9, period: 1.05, lean: 3, bounce: 1, run: false };
export const RUN: Gait = { stride: 56, stance: 0.36, lift: 30, period: 0.62, lean: 11, bounce: 1, run: true };

// Where one foot is at phase p (0..1, 0 = heel down in front): ankle x relative to the hip, its height above the
// ground, and the foot's angle (positive: toe up).
export function footAt(g: Gait, p: number): { x: number; h: number; ang: number; planted: boolean } {
  const S = g.stride;
  if (p < g.stance) {
    const u = p / g.stance;
    const x = S / 2 - S * u;                         // on the ground: slides back at a constant speed (the body moves over it)
    let ang = 0, h = 0;
    if (u < 0.14) ang = 16 * (1 - u / 0.14);         // heel strike: toe still up, comes down
    if (u > 0.72) { const k = (u - 0.72) / 0.28; ang = -38 * ease(k); h = Math.sin(-ang * RAD) * 13; }   // heel rises, rolling onto the toe
    return { x, h, ang, planted: true };
  }
  const u = (p - g.stance) / (1 - g.stance);
  const x = -S / 2 + S * ease(u);
  // the foot lifts early in the swing (the knee bends), then reaches forward and comes down heel first
  const h = g.lift * Math.pow(Math.sin(Math.PI * Math.pow(u, g.run ? 0.75 : 0.85)), 1.5) + (u < 0.25 ? 13 * Math.sin(38 * RAD) * (1 - ease(u / 0.25)) : 0);   // eased down onto the heel
  const ang = u < 0.3 ? -38 + 38 * ease(u / 0.3) - 10 * (g.run ? 1 : 0) : 16 * ease((u - 0.3) / 0.7);
  return { x, h, ang, planted: false };
}

// The hip's height over a stride: a walk is lowest when a foot lands (two dips a stride, only as low as both feet need),
// highest over a nearly straight leg at mid-stance; a run is lowest at mid-stance (the leg taking the weight) and
// highest in flight. A smooth curve, so the knees never snap.
export function hipAt(g: Gait, ph: number): number {
  const reach = (L1 + L2) * (g.run ? 0.975 : 0.998);
  const top = G - ANK - reach;
  if (!g.run) {
    const dip = reach - Math.sqrt(reach * reach - (g.stride / 2) * (g.stride / 2));   // what a landing foot needs
    // each half stride: lowest as a foot lands (0, 0.5), highest when that foot is right under the hip (half its stance)
    const u = wrap(ph * 2) / 2, m = g.stance / 2;
    const up = u < m ? 0.5 - 0.5 * Math.cos((Math.PI * u) / m) : 0.5 + 0.5 * Math.cos((Math.PI * (u - m)) / (0.5 - m));
    return top + dip * (1 - up);
  }
  const mid = g.stance / 2;
  return top + 8 - 7 * (0.5 - 0.5 * Math.cos(4 * Math.PI * (ph - mid)));
}

export interface Rig {
  el: SVGSVGElement; fig: Figure; parts: Map<string, { g: SVGGElement; px: number; py: number }>; t0: number; seed: number; vis: boolean;
}
function rot(r: Rig, name: string, deg: number, extra = ""): void {
  const p = r.parts.get(name);
  if (p) p.g.setAttribute("transform", `${extra}rotate(${f1(deg)} ${p.px} ${p.py})`);
}
function move(r: Rig, name: string, x: number, y: number, deg = 0, px?: number, py?: number): void {
  const p = r.parts.get(name);
  if (p) p.g.setAttribute("transform", `translate(${f1(x)} ${f1(y)})` + (deg ? ` rotate(${f1(deg)} ${px ?? p.px} ${py ?? p.py})` : ""));
}

// seeded "now and then": true for `len` seconds in every `every` (varying), at times fixed by the seed
function now_and_then(seed: number, t: number, every: number, len: number): number {
  const slot = Math.floor(t / every), r = rng(seed + slot * 7919)();
  const start = slot * every + r * (every - len);
  const u = (t - start) / len;
  return u >= 0 && u <= 1 ? u : -1;
}

export function pose(r: Rig, tSec: number): void {
  const F = r.fig, L = F.look, seed = r.seed;
  const t = tSec + (seed % 1000) / 137;            // not everyone in step
  // blinking (both views): about every 3-6 s
  const bl = now_and_then(seed, t, 4.2, 0.16);
  const lids = r.parts.get("lids");
  if (lids) lids.g.setAttribute("opacity", bl >= 0 ? "1" : "0");
  if (F.view === "side") {
    const g = F.pose === "run" ? RUN : WALK;
    const period = g.period * (F.mood === "tired" && !g.run ? 1.35 : 1) * (L.age === "elderly" ? 1.2 : 1);
    const ph = wrap(t / period);
    const near = footAt(g, ph), far = footAt(g, wrap(ph + 0.5));
    // the hip on a smooth curve: highest over a straight stance leg at mid-stance, lowest when a foot lands (just low
    // enough for both feet to touch), never jumping; a run sinks at mid-stance and rises in flight
    const hip = hipAt(g, ph);
    const drunk = F.mood === "drunk" ? Math.sin(t * 2.3) * 2.5 : 0;
    const dy = hip - HIP_Y;
    move(r, "root", drunk, dy);
    const lean = g.lean + (F.mood === "tired" ? 3 : 0) + (F.mood === "scared" && g.run ? 3 : 0);
    // hips and shoulders turn a little against each other: the upper body rocks with the step
    rot(r, "upper", lean + Math.sin(ph * 2 * Math.PI) * (g.run ? 2 : 1.2));
    const hx = 60, hy = HIP_Y;
    for (const [n, f] of [["N", near], ["F", far]] as const) {
      const s = solve(hx, hy, hx + f.x, G - ANK - f.h - dy, f.ang);
      rot(r, "thigh" + n, s.thigh); rot(r, "shin" + n, s.shin); rot(r, "foot" + n, s.foot);
    }
    // arms swing against the legs (the near arm with the far leg), elbows bent, the swing lagging a little
    const sw = (q: number): number => Math.sin(2 * Math.PI * (q - 0.06));
    const amp = g.run ? 46 : 20, bend = g.run ? 88 : 14;
    for (const [n, q] of [["N", ph + 0.5], ["F", ph]] as const) {
      const a = -amp * sw(q) * 0.9 - (g.run ? 8 : 2);   // forward is negative
      const e = -(bend + (g.run ? 10 : 12) * Math.max(0, -sw(q)));   // more bend as it swings forward
      rot(r, "up" + n, F.pose === "run" ? a : a); rot(r, "fore" + n, e); rot(r, "hand" + n, g.run ? -10 : -4);
    }
    // the head stays steadier than the body
    rot(r, "head", -lean * 0.7 - (F.mood === "tired" ? -6 : 0), `translate(0 ${f1(-dy * 0.35)}) `);
    const sh = r.parts.get("shadow");
    if (sh) sh.g.setAttribute("transform", `translate(${f1(drunk)} 0)`);
    return;
  }
  // FRONT VIEW: standing, talking, on the phone
  const breathe = Math.sin(t * 2 * Math.PI / 3.8);
  // weight on one leg, now the other, every so often (a slow, eased shift)
  const wslot = Math.floor(t / 6), wr = rng(seed + wslot)(), wprev = rng(seed + wslot - 1)();
  const wu = ease((t - wslot * 6) / 1.4);
  const weight = ((wprev < 0.5 ? -1 : 1) * (1 - wu) + (wr < 0.5 ? -1 : 1) * wu);   // -1 left .. 1 right
  let sway = 0, bounce = 0, tremble = 0;
  if (F.mood === "drunk") sway = Math.sin(t * 1.9) * 3.5 + Math.sin(t * 0.7) * 1.5;
  if (F.mood === "happy" && F.pose === "idle") bounce = -Math.max(0, Math.sin(t * 2 * Math.PI / 1.5)) * 1.6;
  if (F.mood === "scared") tremble = (Math.sin(t * 61) + Math.sin(t * 47 + 1)) * 0.35;
  const shift = weight * 1.8;
  move(r, "root", shift + tremble, bounce + Math.abs(weight) * 0.4, sway, 60, G);
  // the leg without the weight bends a little at the knee; the hip drops on that side
  const relaxL = weight > 0 ? weight : 0, relaxR = weight < 0 ? -weight : 0;
  rot(r, "thighL", -shift * 0.7 + relaxL * 3); rot(r, "shinL", -relaxL * 7); rot(r, "footL", relaxL * 4);
  rot(r, "thighR", -shift * 0.7 - relaxR * 3); rot(r, "shinR", relaxR * 7); rot(r, "footR", -relaxR * 4);
  rot(r, "upper", -weight * 1.6 + breathe * 0.25);
  const torso = r.parts.get("torso");
  if (torso) torso.g.setAttribute("transform", `translate(0 ${f1(HIP_Y * (1 - (1 + breathe * 0.012)))}) scale(1 ${f1(1 + breathe * 0.012)})`);
  // arms: hanging and swaying a little, or busy
  let upL = 6 + breathe * 0.8, foreL = -6, upR = -6 - breathe * 0.8, foreR = 6, handL = 0, handR = 0;
  if (L.role === "police" || L.role === "gang") { upL = 12; foreL = -38; upR = -12; foreR = 38; }   // thumbs on the belt / hands in the pocket
  if (F.mood === "angry" && F.pose === "idle") { upL = -12; foreL = -112; upR = 12; foreR = 112; }   // arms folded
  if (F.pose === "talk") {
    // the hand goes with the words: up, a beat, down, now and then the other hand too
    const w1 = Math.sin(t * 2 * Math.PI / 1.9), w2 = Math.max(0, Math.sin(t * 2 * Math.PI / 3.1 + 1));
    upR = -14 - 10 * ease(0.5 + 0.5 * w1); foreR = 115 + 30 * ease(0.5 + 0.5 * w1); handR = -20 * w1;
    upL = 8 + 8 * w2; foreL = -20 - 40 * w2;
  }
  if (F.pose === "call") { upR = -150; foreR = -126; handR = -20; }   // elbow up, the phone at the ear
  if (F.pose === "radio") { upL = 30; foreL = -170; handL = 0; }  // a hand up on the shoulder radio
  rot(r, "upL", upL); rot(r, "foreL", foreL); rot(r, "handL", handL);
  rot(r, "upR", upR); rot(r, "foreR", foreR); rot(r, "handR", handR);
  // the head: steady, a look to one side now and then, a nod while talking, down when tired, glancing when scared
  let head = 0;
  const look = now_and_then(seed + 3, t, 7, 2.2);
  if (look >= 0) head = Math.sin(Math.PI * look) * (rng(seed + Math.floor(t / 7))() < 0.5 ? -7 : 7);
  if (F.pose === "talk") head += Math.sin(t * 2 * Math.PI / 1.3) * 2.5;
  if (F.pose === "call") head += 6;
  if (F.mood === "scared") { const gl = now_and_then(seed + 5, t, 2.2, 0.9); if (gl >= 0) head += Math.sin(2 * Math.PI * gl) * 10; }
  if (F.mood === "tired") head += 0;
  rot(r, "head", head + weight * 1.2, F.mood === "tired" ? "translate(0 1.5) " : "");
}

// ---- running them all: one loop; figures off screen (or with reduced motion asked for) are not posed
const rigs = new Set<Rig>();
let raf = 0;
const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const io = typeof IntersectionObserver !== "undefined" ? new IntersectionObserver((es) => {
  for (const e of es) for (const r of rigs) if (r.el === e.target) r.vis = e.isIntersecting;
}) : null;
export function animate(el: SVGSVGElement, fig: Figure): Rig {
  const parts = new Map<string, { g: SVGGElement; px: number; py: number }>();
  el.querySelectorAll<SVGGElement>("g[data-p]").forEach((g) => parts.set(g.dataset.p!, { g, px: Number(g.dataset.px ?? 0), py: Number(g.dataset.py ?? 0) }));
  el.querySelectorAll<SVGGElement>("[data-p=shadow]").forEach((g) => parts.set("shadow", { g: g as unknown as SVGGElement, px: 0, py: 0 }));
  const r: Rig = { el, fig, parts, t0: performance.now(), seed: fig.seed, vis: true };
  rigs.add(r);
  io?.observe(el);
  pose(r, 0);
  if (!reduce && !raf) raf = requestAnimationFrame(loop);
  return r;
}
// Put a figure into an element (replacing what was there), moving unless asked not to.
export function show(into: HTMLElement, o: Who, height: number, still = false): void {
  const f = figure(o, height);
  into.innerHTML = f.svg;
  const svg = into.querySelector("svg") as SVGSVGElement | null;
  if (!svg) return;
  if (still) {
    const r: Rig = { el: svg, fig: f, parts: new Map(), t0: 0, seed: f.seed, vis: false };
    svg.querySelectorAll<SVGGElement>("g[data-p]").forEach((g) => r.parts.set(g.dataset.p!, { g, px: Number(g.dataset.px ?? 0), py: Number(g.dataset.py ?? 0) }));
    pose(r, 0.4);   // a natural standing pose, not the bind pose
  } else animate(svg, f);
}
function loop(now: number): void {
  for (const r of rigs) {
    if (!r.el.isConnected) { rigs.delete(r); io?.unobserve(r.el); continue; }   // gone from the page: forgotten
    if (r.vis && !document.hidden) pose(r, now / 1000);
  }
  raf = rigs.size ? requestAnimationFrame(loop) : 0;   // nothing to move: the loop stops until a figure is added
}

// A person on the street as a figure (map dots: street.ts). job and age come from what the server says they look like
// (street_look), when known.
const JOB_OF: Record<string, Job> = { "office worker": "office", "business owner": "office", student: "student", "shop worker": "casual",
  tourist: "casual", builder: "builder", nurse: "nurse", retiree: "retired", "delivery rider": "runner", "off-duty police officer": "casual" };
export function whoOf(p: { id: string; kind: string; mood: string; look: { skin: string; hair: string; top: string; bag: boolean } },
  pose: Pose, occupation?: string, ageRange?: string): Who {
  const role: Role = p.kind === "police" ? "police" : p.kind === "gang" ? "gang" : "ped";
  const age = !ageRange ? undefined : ageRange.startsWith("18") ? "young" : ageRange.startsWith("25") || ageRange.startsWith("35") ? "adult" : ageRange.startsWith("50") ? "older" : "elderly";
  return { id: p.id, role, mood: (p.mood as Mood) ?? "busy", pose, skin: p.look.skin, hair: p.look.hair, top: role === "ped" ? undefined : p.look.top,
    bag: p.look.bag || occupation === "tourist", job: occupation ? JOB_OF[occupation] : undefined, age };
}
