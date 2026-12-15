// Going inside a place: a pop-up over the map with the place's 2.5D room (interior.ts). The player walks to a counter
// and uses it there; every action is the server's (POST /api/places/use), which checks that the player is at the
// place, that it is open and that they can afford it, exactly as from the place's card before.
import { openScene, bankRoom, type Scene, type Thing } from "./interior.js";
import type { KianLook } from "./kian.js";
import type { PlaceUse } from "./generated/messages.js";

export interface VisitHooks {
  post<T>(path: string, body: unknown): Promise<T>;
  key(): string;
  money(): { cash: number; bank: number };
  onMoney(cash: number, bank: number): void;
  openMenu(id: string): void;
  look(): KianLook;
  message(err: unknown): string;
}
export interface VisitPlace { id: number; name: string; kind: string }

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number): string => "$" + Math.floor(n).toLocaleString("en-US");
let open: { scene: Scene; box: HTMLElement; keys: (e: KeyboardEvent) => void } | null = null;

export const visiting = (): boolean => open !== null;
export const canGoInside = (kind: string): boolean => kind === "bank";

export function leave(): void {
  if (!open) return;
  open.scene.close();
  open.box.remove();
  document.removeEventListener("keydown", open.keys);
  open = null;
}

export function enterPlace(p: VisitPlace, h: VisitHooks): void {
  leave();
  injectStyles();
  const box = document.createElement("div");
  box.id = "visit";
  box.innerHTML = `<div class="vi-box" role="dialog" aria-label="${esc(p.name)}">
    <div class="vi-head"><div class="vi-title"><b>${esc(p.name)}</b><small>Tap the floor to walk · tap a counter to use it</small></div>
      <span class="vi-money" id="vi-money"></span>
      <button type="button" class="vi-x" id="vi-leave" aria-label="Leave" title="Leave">×</button></div>
    <div class="vi-stage" id="vi-stage"></div>
    <div class="vi-sheet" id="vi-sheet" hidden></div>
  </div>`;
  document.body.appendChild(box);
  const stage = box.querySelector<HTMLElement>("#vi-stage")!, sheet = box.querySelector<HTMLElement>("#vi-sheet")!;
  const showMoney = (): void => {
    const m = h.money();
    box.querySelector("#vi-money")!.innerHTML = `<span>Cash <b>${money(m.cash)}</b></span><span>Bank <b>${money(m.bank)}</b></span>`;
  };
  showMoney();
  const room = bankRoom(p.name);
  const scene = openScene(stage, room, {
    look: h.look(),
    onUse: (code, thing) => use(code, thing),
    onLeave: () => leave(),
  });
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (!sheet.hidden) sheet.hidden = true;
    else leave();
  };
  document.addEventListener("keydown", keys);
  open = { scene, box, keys };
  box.querySelector("#vi-leave")!.addEventListener("click", () => leave());
  box.addEventListener("pointerdown", (e) => { if (e.target === box) leave(); });   // a tap outside the window
  window.setTimeout(() => scene.staffSay(4, "Welcome in."), 600);

  // a counter's sheet: what it says, an amount where one is needed, the buttons
  let who = 0;
  async function act(action: string, amount?: number): Promise<void> {
    const line = sheet.querySelector<HTMLElement>(".vi-line");
    sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    try {
      const r = await h.post<PlaceUse>("/api/places/use", { place: p.id, action, amount, key: h.key() });
      h.onMoney(r.cash, r.bank);
      showMoney();
      if (line) { line.textContent = r.line; line.className = "vi-line good"; }
      scene.staffSay(who, action === "balance" ? "There you are." : action === "deposit" ? "All safe with us." : "Here you go.");
      const inp = sheet.querySelector<HTMLInputElement>("input");
      if (inp) inp.value = "";
    } catch (err) {
      if (line) { line.textContent = h.message(err); line.className = "vi-line bad"; }
      scene.staffSay(who, "Sorry, I can't do that.");
    } finally {
      sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = false; });
    }
  }
  function amountOf(): number {
    const v = sheet.querySelector<HTMLInputElement>("input")?.value ?? "";
    return Math.floor(Number(v.replace(/[^0-9]/g, "")));
  }
  function showSheet(html: string): void {
    sheet.innerHTML = `<button type="button" class="vi-x small" data-close aria-label="Close">×</button>${html}`;
    sheet.hidden = false;
    sheet.querySelector("[data-close]")!.addEventListener("click", () => { sheet.hidden = true; });
    sheet.querySelectorAll<HTMLElement>("[data-chip]").forEach((c) => c.addEventListener("click", () => {
      const inp = sheet.querySelector<HTMLInputElement>("input")!;
      const m = h.money();
      inp.value = c.dataset.chip === "all-cash" ? String(Math.floor(m.cash)) : c.dataset.chip === "all-bank" ? String(Math.floor(m.bank)) : c.dataset.chip!;
    }));
    sheet.querySelectorAll<HTMLElement>("[data-act]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.act!;
      if (a === "deposit" || a === "withdraw") {
        const n = amountOf();
        if (!n) { const l = sheet.querySelector<HTMLElement>(".vi-line"); if (l) { l.textContent = "Type how much first."; l.className = "vi-line bad"; } return; }
        void act(a, n);
      } else if (a.startsWith("cash:")) void act("withdraw", Number(a.slice(5)));
      else if (a === "menu") h.openMenu("bank");
      else void act(a);
    }));
    sheet.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }
  function use(code: string, thing: Thing): void {
    if (code === "teller") {
      who = thing.ref ?? 0;
      scene.say("Hello!");
      window.setTimeout(() => scene.staffSay(who, "Good day! How can I help?"), 450);
      showSheet(`<h4>${esc(thing.label ?? "Teller")}</h4>
        <p class="vi-line">Money in the bank can't be stolen on the street.</p>
        <div class="vi-amt"><span>$</span><input inputmode="numeric" maxlength="12" placeholder="Amount" aria-label="Amount"></div>
        <div class="vi-chips"><button type="button" data-chip="50">$50</button><button type="button" data-chip="100">$100</button><button type="button" data-chip="500">$500</button><button type="button" data-chip="all-cash">All my cash</button></div>
        <div class="vi-acts"><button type="button" class="gold" data-act="deposit">Deposit</button><button type="button" data-act="withdraw">Withdraw</button><button type="button" data-act="balance">Balance</button></div>`);
    } else if (code === "atm") {
      who = -1;
      scene.say("Let's see…");
      showSheet(`<h4>ATM</h4><p class="vi-line">Insert card… Choose an amount to take out.</p>
        <div class="vi-chips atm"><button type="button" data-act="cash:20">$20</button><button type="button" data-act="cash:50">$50</button><button type="button" data-act="cash:100">$100</button><button type="button" data-act="cash:200">$200</button></div>
        <div class="vi-acts"><button type="button" data-act="balance">Show balance</button></div>`);
    } else if (code === "loans") {
      who = 3;
      scene.say("I'd like to talk about a loan.");
      window.setTimeout(() => scene.staffSay(3, "Take a seat, let's look at your options."), 450);
      showSheet(`<h4>Loans &amp; savings</h4><p class="vi-line">Borrow, open a savings account or check your credit score with ${esc(p.name)}.</p>
        <div class="vi-acts"><button type="button" class="gold" data-act="menu">See offers</button></div>`);
    }
  }
}

let styled = false;
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement("style");
  st.textContent = `
#visit { position: fixed; inset: 0; z-index: 29; display: grid; place-items: center; background: rgba(6, 8, 12, 0.55);
  backdrop-filter: blur(2px); animation: viIn 0.2s ease-out; }
@keyframes viIn { from { opacity: 0; } }
#visit .vi-box { position: relative; width: min(880px, 94vw); height: min(600px, 82vh); display: flex; flex-direction: column;
  background: #0f1217; border: 1px solid rgba(201, 168, 74, 0.55); border-radius: 18px; overflow: hidden;
  box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55); animation: viPop 0.25s cubic-bezier(.2, .9, .3, 1.2); }
@keyframes viPop { from { transform: scale(0.94); } }
#visit .vi-head { display: flex; align-items: center; gap: 10px; padding: 10px 12px 10px 16px; border-bottom: 1px solid rgba(255, 255, 255, 0.07);
  background: linear-gradient(#171b22, #12151b); }
#visit .vi-title { flex: 1; min-width: 0; display: flex; flex-direction: column; }
#visit .vi-title b { color: #f2ead8; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#visit .vi-title small { color: #9a958a; font-size: 12px; }
#visit .vi-money { display: flex; gap: 8px; font-size: 12px; color: #b9b2a2; }
#visit .vi-money span { padding: 4px 9px; border-radius: 999px; background: rgba(255, 255, 255, 0.06); white-space: nowrap; }
#visit .vi-money b { color: #e8cf7a; }
#visit .vi-x { width: 34px; height: 34px; border-radius: 50%; border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.06);
  color: #eee; font-size: 20px; line-height: 1; cursor: pointer; padding: 0; }
#visit .vi-x.small { position: absolute; top: 10px; right: 10px; width: 28px; height: 28px; font-size: 17px; }
#visit .vi-stage { position: relative; flex: 1; min-height: 0; touch-action: none; }
#visit .vi-stage canvas { display: block; }
#visit .vi-sheet { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); width: min(400px, calc(100% - 24px));
  padding: 14px 16px 16px; border-radius: 14px; background: rgba(20, 23, 29, 0.97); border: 1px solid rgba(201, 168, 74, 0.45);
  box-shadow: 0 12px 34px rgba(0, 0, 0, 0.5); animation: viSheet 0.22s ease-out; }
@keyframes viSheet { from { transform: translate(-50%, 16px); opacity: 0; } }
#visit .vi-sheet h4 { margin: 0 30px 6px 0; color: #f2ead8; font-size: 15px; }
#visit .vi-line { margin: 0 0 10px; color: #b9b2a2; font-size: 13px; }
#visit .vi-line.good { color: #7fd39a; } #visit .vi-line.bad { color: #ef8a7a; }
#visit .vi-amt { display: flex; align-items: center; gap: 6px; padding: 0 12px; border-radius: 10px; background: #0b0d11;
  border: 1px solid rgba(255, 255, 255, 0.12); margin-bottom: 8px; }
#visit .vi-amt span { color: #e8cf7a; font-weight: 700; }
#visit .vi-amt input { flex: 1; min-width: 0; height: 40px; border: 0; background: transparent; color: #f2ead8; font-size: 16px; outline: none; }
#visit .vi-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
#visit .vi-chips button { padding: 6px 10px; border-radius: 999px; border: 1px solid rgba(255, 255, 255, 0.12); background: rgba(255, 255, 255, 0.05);
  color: #ddd; font-size: 12px; cursor: pointer; }
#visit .vi-chips.atm button { flex: 1; padding: 12px 0; border-radius: 10px; font-size: 15px; font-weight: 700; color: #bfe6ff;
  background: #10273a; border-color: #2f7fd0; }
#visit .vi-acts { display: flex; gap: 8px; }
#visit .vi-acts button { flex: 1; height: 40px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.07);
  color: #eee; font-weight: 600; cursor: pointer; }
#visit .vi-acts button.gold { background: linear-gradient(#d9b85a, #b8952f); color: #1a1408; border-color: #e2c46c; }
#visit button:disabled { opacity: 0.55; cursor: default; }
@media (max-width: 640px) {
  #visit .vi-box { width: 96vw; height: 80vh; border-radius: 16px; }
  #visit .vi-money { flex-direction: column; gap: 3px; }
  #visit .vi-title small { display: none; }
}`;
  document.head.appendChild(st);
}
