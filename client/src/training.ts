// Character training (server: migration 039_training.sql): a character screen with the twelve stats (level, progress
// to the next, what each does now), energy, the session under way (timed by the server: it finishes on its own, here
// or not), and the training places within reach (and home) to start one. Owners of a training place set its fee,
// upgrade the equipment and hire a trainer from here too. All the rules are the server's.
import * as Api from "./api.js";
import { injectGameStyles } from "./gamestyle.js";
import { hostRoot, onPick, closeMenu } from "./gamemenu.js";
import type { TrainingPlace, TrainingStatus } from "./generated/messages.js";

export interface TrainingHooks {
  toast(text: string, tone?: boolean | "good" | "bad"): void;
  key(): string;
  refresh(): void;
  name(): string;
  route(dest: { lon: number; lat: number; label: string }): void;   // plan a trip there on the map
}

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M3 10v4M6 7v10M18 7v10M21 10v4M6 12h12"/></svg>';
let hooks: TrainingHooks;
let st: TrainingStatus | null = null;
let pick: { place: string; stat: string } | null = null;
let busy = false;
let tick = 0;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

export function initTraining(h: TrainingHooks): void {
  hooks = h;
  injectGameStyles();
  const btn = document.createElement("button");
  btn.id = "btn-train";
  btn.type = "button";
  btn.className = "ghost icon";
  btn.title = "Character and training";
  btn.setAttribute("aria-label", "Character and training");
  btn.hidden = true;
  btn.innerHTML = `${ICON}<b id="train-dot" hidden></b>`;
  btn.addEventListener("click", () => void toggle());
  document.body.appendChild(btn);
  const box = document.createElement("div");
  box.id = "training";
  box.hidden = true;
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Character and training");
  // a section of the game menu (gamemenu.ts): its sidebar entry opens it, and the window closes it
  hostRoot(box, () => { box.hidden = true; }, () => "training");
  onPick("training", () => { if (box.hidden) void toggle(); });
  const stats = document.getElementById("stats");
  const sync = (): void => {
    btn.hidden = !stats || stats.hidden || !Api.signedIn();
  };
  if (stats) new MutationObserver(sync).observe(stats, { attributes: true, attributeFilter: ["hidden"] });
  sync();
  // a session finishes on the server; look now and then so the "done" news shows even with the screen closed
  window.setInterval(() => {
    if (!btn.hidden && (st?.session || !box.hidden)) void load();
  }, 15000);
}

async function load(): Promise<void> {
  try {
    st = await Api.get<TrainingStatus>("/api/train/status");
  } catch {
    return;
  }
  if (st.finished) hooks.toast(`Training done: +${st.finished.xp} XP ${label(st.finished.stat)}${st.finished.levelUp ? `, level ${st.finished.level}!` : "."}`, "good");
  el("train-dot").hidden = !st.session;
  if (!el("training").hidden) draw();
}

async function toggle(): Promise<void> {
  const box = el("training");
  if (!box.hidden) {
    box.hidden = true;
    return;
  }
  box.hidden = false;
  pick = null;
  box.innerHTML = `<p class="muted">Loading…</p>`;
  await load();
  draw();
}

const label = (code: string): string => st?.stats.find((s) => s.stat === code)?.label ?? code;

async function act(path: string, body: Record<string, unknown>): Promise<void> {
  if (busy) return;
  busy = true;
  try {
    st = await Api.post<TrainingStatus>(`/api/train/${path}`, { key: hooks.key(), ...body });
    if (st.line) hooks.toast(st.line, "good");
    pick = null;
    hooks.refresh();
  } catch (err) {
    hooks.toast(err instanceof Error ? err.message : String(err), true);
  } finally {
    busy = false;
  }
  el("train-dot").hidden = !st?.session;
  draw();
}

function draw(): void {
  const box = el("training");
  if (!st) return;
  const s = st;
  const statRow = (x: TrainingStatus["stats"][number]): string => {
    const span = Math.max(1, x.nextXp - x.levelXp), into = Math.min(span, Math.max(0, x.xp - x.levelXp));
    return `<li><div class="tr-name"><b>${esc(x.label)}</b><span>Lv ${x.level}</span></div>
      <div class="tr-bar"><i style="width:${(100 * into / span).toFixed(1)}%"></i></div>
      <small>${x.bonus > 0 ? `+${x.bonus}% · ` : ""}${esc(x.effect)}</small></li>`;
  };
  const group = (g: string, title: string): string => `<h4>${title}</h4><ul class="tr-stats">${s.stats.filter((x) => x.group === g).map(statRow).join("")}</ul>`;
  const energy = Math.round(s.energy);
  let session = "";
  if (s.session) {
    const left = Math.max(0, (Date.parse(s.session.endsAt) - Date.now()) / 1000);
    session = `<div class="tr-session"><b>${esc(label(s.session.stat))} at ${esc(s.session.place)}</b>
      <span id="tr-left">${fmt(left)} left</span> · +${s.session.xp} XP
      <button type="button" class="ghost small bad" data-stop>Stop</button></div>`;
  }
  box.innerHTML = `<div class="tr-head"><div class="tr-figure" aria-hidden="true"><i></i><span>${esc(hooks.name().slice(0, 2).toUpperCase())}</span></div>
      <div><b>${esc(hooks.name())}</b><div class="tr-energy" title="Energy ${energy} of ${s.energyMax}"><i style="width:${energy}%"></i></div>
      <small>Energy ${energy}/${s.energyMax} · ${s.regenPerHour >= 0 ? "+" : ""}${s.regenPerHour} an hour</small></div>
      <button type="button" class="ghost icon small" data-close aria-label="Close">×</button></div>
    <div class="tr-body">${session}${s.session ? "" : placesHtml(s)}${group("physical", "Physical")}${group("mental", "Mental")}</div>`;
  wire();
  window.clearInterval(tick);
  if (s.session) {
    tick = window.setInterval(() => {
      const t = el("tr-left");
      if (!t || !st?.session) return window.clearInterval(tick);
      const left = (Date.parse(st.session.endsAt) - Date.now()) / 1000;
      t.textContent = `${fmt(Math.max(0, left))} left`;
      if (left <= -1) {
        window.clearInterval(tick);
        void load();
      }
    }, 1000);
  }
}
const fmt = (s: number): string => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function placesHtml(s: TrainingStatus): string {
  const places: Array<{ id: string; name: string; stats: string[]; note: string; p?: TrainingPlace }> = s.places.map((p) => ({
    id: String(p.id), name: p.name, stats: p.stats, p,
    note: `${p.open ? (p.mine ? "yours · free for you" : p.fee > 0 ? `$${p.fee} a session` : "free") : "closed"}${p.equipment > 1 ? ` · kit ${p.equipment}` : ""}${p.trainer ? " · trainer" : ""}`,
  }));
  if (s.home) places.push({ id: "home", name: "Home", stats: s.home.stats, note: s.home.kit?.length ? `with your ${s.home.kit.join(" and ").replace(/_/g, " ")}` : "basic (dumbbells or study books help)" });
  if (!places.length) return awayHtml(s);
  return `<h4>Train here</h4>${places.map((pl) => `<div class="tr-place"><div><b>${esc(pl.name)}</b><small>${esc(pl.note)}</small></div>
      <div class="tr-chips">${pl.stats.map((x) => `<button type="button" class="${pick?.place === pl.id && pick.stat === x ? "on" : ""}" data-pick="${pl.id}|${x}">${esc(label(x))}</button>`).join("")}</div>
      ${pick?.place === pl.id ? `<div class="tr-int">${s.intensities.map((i) => `<button type="button" class="${s.energy >= i.energy ? "gold" : "ghost"} small" data-int="${i.code}" ${s.energy >= i.energy ? "" : "disabled"}>
          <b>${esc(i.label)}</b><span>${i.minutes} min · ${i.energy} energy · ${i.xp} XP</span></button>`).join("")}</div>` : ""}
      ${pl.p?.mine ? ownerHtml(pl.p) : ""}</div>`).join("")}`;
}

// Not at a training place (server 055): the body trains at a gym, the mind at a school. Where the nearest of each is,
// and the way there (the specialists, boxing clubs to universities, and home with the right kit, work too).
type Near = { id: number; name: string; lon: number; lat: number; metres: number; open: boolean; opens: number } | null;
function awayHtml(s: TrainingStatus): string {
  const near = (s as unknown as { nearest?: { physical: Near; mental: Near } }).nearest ?? { physical: null, mental: null };
  const dist = (m: number): string => (m < 950 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
  const row = (n: Near, kind: string, title: string, what: string): string => `<li><div><b>${esc(title)}</b>
      <small>${n ? `${esc(n.name)} · ${dist(n.metres)} away · ${n.open ? "open now" : `opens ${n.opens}:00`}` : `Trains ${esc(what)}`}</small></div>
      ${n ? `<button type="button" class="gold" data-go-lon="${n.lon}" data-go-lat="${n.lat}" data-go-name="${esc(n.name)}">Go there</button>`
          : `<button type="button" class="gold" data-go-kind="${kind}">Find one</button>`}</li>`;
  return `<section class="tr-away"><h4>Go somewhere to train</h4>
    <p class="muted">You train in person: physical stats at a gym, mental stats at a school.</p>
    <ul>${row(near.physical, "gym", "Gym", "strength, speed, stamina and the rest of the body")}
      ${row(near.mental, "school", "School", "intelligence, charisma, business and the rest of the mind")}</ul></section>`;
}

async function goThere(b: HTMLElement): Promise<void> {
  let dest: { lon: number; lat: number; label: string };
  if (b.dataset.goLon) dest = { lon: Number(b.dataset.goLon), lat: Number(b.dataset.goLat), label: b.dataset.goName ?? "There" };
  else {
    try {
      const p = await Api.post<{ lon: number; lat: number; name: string }>("/api/places/nearest", { kind: b.dataset.goKind });
      dest = { lon: p.lon, lat: p.lat, label: p.name };
    } catch (err) {
      hooks.toast(err instanceof Error ? err.message : String(err), true);
      return;
    }
  }
  el("training").hidden = true;
  closeMenu();
  hooks.route(dest);
}

function ownerHtml(p: TrainingPlace): string {
  return `<div class="tr-owner"><small>You own this place: it earns about $${p.income ?? 0} an hour from members of the town.</small>
    <form data-fee="${p.id}"><input type="number" min="0" value="${p.fee}" aria-label="Fee"><button type="submit" class="ghost small">Set fee</button></form>
    ${p.upgradeCost !== null ? `<button type="button" class="ghost small" data-upgrade="${p.id}">Better equipment · $${p.upgradeCost}</button>` : ""}
    <button type="button" class="ghost small" data-trainer="${p.id}">${p.trainer ? "Keep the trainer a day longer" : "Hire a trainer for a day"}</button></div>`;
}

function wire(): void {
  const box = el("training");
  const on = (sel: string, f: (b: HTMLElement) => void): void => {
    for (const b of box.querySelectorAll<HTMLElement>(sel)) b.addEventListener("click", () => f(b));
  };
  on("[data-close]", () => { box.hidden = true; });
  on("[data-stop]", () => void act("stop", {}));
  on("[data-go-lon], [data-go-kind]", (b) => void goThere(b));
  on("[data-pick]", (b) => {
    const [place, stat] = b.dataset.pick!.split("|") as [string, string];
    pick = pick?.place === place && pick.stat === stat ? null : { place, stat };
    draw();
  });
  on("[data-int]", (b) => {
    if (!pick) return;
    void act("start", { place: pick.place === "home" ? "home" : Number(pick.place), stat: pick.stat, intensity: b.dataset.int });
  });
  on("[data-upgrade]", (b) => void act("upgrade", { place: Number(b.dataset.upgrade) }));
  on("[data-trainer]", (b) => void act("trainer", { place: Number(b.dataset.trainer) }));
  for (const f of box.querySelectorAll<HTMLFormElement>("form[data-fee]")) {
    f.addEventListener("submit", (e) => {
      e.preventDefault();
      void act("fee", { place: Number(f.dataset.fee), fee: Math.floor(Number(f.querySelector("input")!.value)) });
    });
  }
}
