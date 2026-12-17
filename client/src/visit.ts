// Going inside a place: a pop-up over the map with the place's 2.5D room (interior.ts). The player walks to a counter
// and uses it there; every action is the server's (POST /api/places/use), which checks that the player is at the
// place, that it is open and that they can afford it, exactly as from the place's card before.
import { openScene, bankRoom, type Scene, type Thing, type Who, type Room } from "./interior.js";
import { placeRoom, hasRoom, forecourtRoom, ROOM_LINES } from "./rooms.js";
import { ICON } from "./inventory.js";
import { closeWalk } from "./walkgame.js";
import { loadCars, pickCar } from "./carsprites.js";
import { play as playSound } from "./sound.js";
import type { KianLook } from "./kian.js";
import type { PlaceUse } from "./generated/messages.js";

export interface VisitHooks {
  post<T>(path: string, body: unknown): Promise<T>;
  get<T>(path: string): Promise<T>;
  key(): string;
  money(): { cash: number; bank: number };
  onMoney(cash: number, bank: number): void;
  openMenu(id: string): void;
  look(): KianLook;
  message(err: unknown): string;
  openShop?(venue: number): void;     // the place's shop (the inventory's shop pane)
  openPhone?(): void;                 // the player's phone (to buy one at a phone shop)
  onTask?(task: unknown): void;       // an errand taken at a job board
  refresh?(): void;                   // load the player again (after a payment that changes more than cash)
}
export interface VisitPlace { id: number; name: string; kind: string }

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const money = (n: number): string => (n < 0 ? "−$" : "$") + Math.floor(Math.abs(n)).toLocaleString("en-US");
let open: { scene: Scene; box: HTMLElement; keys: (e: KeyboardEvent) => void } | null = null;

export const visiting = (): boolean => open !== null;
export const canGoInside = (kind: string): boolean => kind === "bank" || hasRoom(kind);

export function leave(): void {
  if (!open) return;
  open.scene.close();
  open.box.remove();
  document.removeEventListener("keydown", open.keys);
  open = null;
}

export function enterPlace(p: VisitPlace, h: VisitHooks): void {
  closeWalk();   // (inside a place, the walk is over: its full-screen scene would cover the room)
  leave();
  injectStyles();
  const box = document.createElement("div");
  box.id = "visit";
  box.innerHTML = `<div class="vi-box" role="dialog" aria-label="${esc(p.name)}">
    <div class="vi-head"><div class="vi-title"><b>${esc(p.name)}</b><small>WASD to walk · E to use a counter or talk</small></div>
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
  // A gas station opens on its forecourt (the pumps, the player's car); its shop is through the door, and out again.
  void loadCars();   // the owner's car pictures (garages, the forecourt, dealers): drawn once loaded
  const inside = p.kind === "bank" ? bankRoom(p.name) : placeRoom(p.kind, p.name) ?? bankRoom(p.name);
  let room: Room = p.kind === "gas" ? forecourtRoom(p.name, null, null) : inside;
  let forecourt: Room | null = null;
  const hooks = {
    look: h.look(),
    onUse: (code: string, thing: Thing) => use(code, thing),
    onTalk: (w: Who) => talk(w),
    onLeave: () => { if (p.kind === "gas" && room === inside) toForecourt(true); else leave(); },
  };
  let scene: Scene = openScene(stage, room, hooks);
  function switchTo(r: Room): void {
    sheet.hidden = true;
    scene.close();
    room = r;
    scene = openScene(stage, room, hooks);
    if (open) open.scene = scene;
  }
  function toForecourt(fromShop: boolean): void {
    void h.post<{ priceL: number; vehicles: Array<{ id: number; class: string }> }>("/api/places/use", { place: p.id, action: "pump", key: h.key() })
      .catch(() => null).then((pv) => {
        const v = pv?.vehicles[0];
        const big = v && (v.class === "van" || v.class === "truck" || v.class === "armored" || v.class === "semi");
        // the player's own car, nose to the shop (a picture of a sedan or an SUV, by their vehicle)
        forecourt = forecourtRoom(p.name, v ? { kind: big ? "van" : "car", col: "#2f7fd0", pic: big ? null : pickCar("ul", v.id) } : null, pv?.priceL ?? null);
        forecourt.start = fromShop ? [10.6, 1.6] : [11.6, 10.4];   // out of the shop's door, or in off the road
        switchTo(forecourt);
        if (!fromShop) scene.say(pv?.vehicles.length ? "Right, fuel." : "Nice forecourt.");
      });
  }
  const keys = (e: KeyboardEvent): void => {
    if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
    if (!sheet.hidden) { if (talking) endTalk(); else sheet.hidden = true; }
    else leave();
  };
  document.addEventListener("keydown", keys);
  open = { scene, box, keys };
  if (p.kind === "gas") toForecourt(false);
  box.querySelector("#vi-leave")!.addEventListener("click", () => leave());
  box.addEventListener("pointerdown", (e) => { if (e.target === box) leave(); });   // a tap outside the window
  const GREET: Record<string, string> = { hospital: "Hello, how can we help?", police: "Can I help you?", black: "...", chop: "Who sent you?", social: "Evening! What'll it be?",
    library: "Welcome. Quietly, please.", school: "Come in, come in.", university: "Welcome.", gym: "Ready to sweat?", boxing: "Gloves on!", track: "Lace up!" };
  window.setTimeout(() => scene.staffSay(p.kind === "bank" ? 4 : 0, GREET[p.kind] ?? "Welcome in."), 600);

  // a counter's sheet: what it says, an amount where one is needed, the buttons
  let who = 0;
  interface Account { number: string; card: boolean; cardFee: number }
  type Reply = PlaceUse & { account?: Account | null };
  let via = "";   // "atm" at the cash machine (the card is needed there)
  async function act(action: string, amount?: number, after?: (r: Reply) => void): Promise<void> {
    const line = sheet.querySelector<HTMLElement>(".vi-line");
    sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    try {
      const r = await h.post<Reply>("/api/places/use", { place: p.id, action, amount, via: via || undefined, key: h.key() });
      h.onMoney(r.cash, r.bank);
      showMoney();
      if (line) { line.textContent = r.line; line.className = "vi-line good"; }
      if (who >= 0) scene.staffSay(who, action === "balance" ? "There you are." : action === "deposit" ? "All safe with us." : action === "open_account" ? "Welcome aboard!" : "Here you go.");
      const inp = sheet.querySelector<HTMLInputElement>("input");
      if (inp) inp.value = "";
      if (bankView) { bankView.cash = r.cash; bankView.bank = r.bank; if ((r as J).card !== undefined) bankView.card = (r as J).card; }
      after?.(r);
    } catch (err) {
      if (line) { line.textContent = h.message(err); line.className = "vi-line bad"; }
      if (who >= 0) scene.staffSay(who, "Sorry, I can't do that.");
    } finally {
      sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = false; });
    }
  }
  function amountOf(): number {
    const v = sheet.querySelector<HTMLInputElement>("input")?.value ?? "";
    return Math.floor(Number(v.replace(/[^0-9]/g, "")));
  }
  function showSheet(html: string, wide = false): void {
    if (sheet.hidden) playSound("open");
    sheet.classList.toggle("wide", wide);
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
      else if (a === "open_account" || a === "new_card") void act(a, undefined, (r) => { bankView = null; teller(r); });
      else void act(a);
    }));
    sheet.querySelectorAll<HTMLElement>("[data-go]").forEach((b) => b.addEventListener("click", () => void go(b.dataset.go!)));
    sheet.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.addEventListener("click", () => { tab = b.dataset.tab!; said = ""; redraw(); }));
    sheet.querySelectorAll<HTMLElement>("[data-bank]").forEach((b) => b.addEventListener("click", () => {
      const a = b.dataset.bank!, n = amountOf();
      if ((a === "save" || a === "unsave") && !n) { said = "Type how much first."; saidBad = true; redraw(); return; }
      const body: Record<string, unknown> = a === "save" || a === "unsave" ? { amount: n, venue: p.id } : a === "card_pay" && n ? { amount: n } : {};
      void bankAct(a, body, redraw);
    }));
    sheet.querySelectorAll<HTMLElement>("[data-borrow]").forEach((b) => b.addEventListener("click", () => {
      const n = amountOf();
      if (!n) { said = "Type how much you want to borrow."; saidBad = true; redraw(); return; }
      void bankAct("borrow", { amount: n, product: b.dataset.borrow }, redraw);
    }));
    sheet.querySelectorAll<HTMLElement>("[data-repay]").forEach((b) => b.addEventListener("click", () => {
      void bankAct("repay", { id: Number(b.dataset.repay) }, redraw);
    }));
    sheet.querySelectorAll<HTMLElement>("[data-adv]").forEach((b) => b.addEventListener("click", () => {
      void act("advance", Number(b.dataset.adv));
    }));
    if (!("ontouchstart" in window)) sheet.querySelector<HTMLInputElement>("input")?.focus({ preventScroll: true });
  }
  // ---- talking to anyone in the room: a few things to say, their answers in a bubble and in the sheet. Staff can
  // also take the player straight to their counter's service. (What people say here changes nothing in the game.)
  const pickOne = <T>(a: T[]): T => a[Math.floor(Math.random() * a.length)]!;
  const BANK_LINES: Record<string, Array<{ ask: string; say: string[]; then?: string }>> = {
    Teller: [
      { ask: "How's your day going?", say: ["Busy, but I can't complain.", "Better now the queue's gone down.", "Long. The coffee machine's broken again."] },
      { ask: "Is my money safe here?", say: ["Safer than in your pocket. Nobody mugs a vault.", "It's insured, and Dez watches the door."] },
      { ask: "I'd like to bank some money.", say: ["Of course, step up to my window."], then: "teller" },
    ],
    Banker: [
      { ask: "How's business?", say: ["People borrow more when rent goes up. So: good.", "Steady. Savings are up this month."] },
      { ask: "How do I get a better rate?", say: ["Pay on time and your credit score climbs. Better score, cheaper loans.", "Keep some savings with us and don't miss payments."] },
      { ask: "Let's talk about a loan.", say: ["Take a seat, let's look at your options."], then: "loans" },
    ],
    Security: [
      { ask: "Any trouble lately?", say: ["Not on my watch.", "Someone tried a fake card last week. Didn't end well for him.", "Quiet. I like quiet."] },
      { ask: "Where's the ATM?", say: ["By the left wall, next to the water cooler.", "Over there, by the window. Hard to miss."] },
      { ask: "Is the street safe round here?", say: ["Keep your cash in the bank and you've nothing to lose.", "After dark? Walk fast and don't flash your money."] },
    ],
    Customer: [
      { ask: "Hi there.", say: ["Hey.", "Oh, hi!", "Hello. Long queue today, huh?"] },
      { ask: "Is this bank any good?", say: ["The rates are fair. The loans desk is friendly.", "I've been with them years. No complaints.", "Better than keeping cash under the bed."] },
      { ask: "Got any tips?", say: ["Bank your cash before you walk home. Muggers love a full pocket.", "Buy property early. Rent pays while you sleep.", "Train at the gym. Strong people carry more."] },
    ],
  };
  const LINES = p.kind === "bank" ? { ...ROOM_LINES, ...BANK_LINES } : ROOM_LINES;
  let talking: Who | null = null;
  function talk(w: Who): void {
    if (talking) scene.release(talking);
    talking = w;
    const lines = LINES[w.role] ?? LINES.Customer!;
    scene.say(pickOne(["Hi!", "Hello.", "Excuse me…"]));
    const hello = w.role === "Customer" ? pickOne(["Hm? Hi.", "Hello there.", "Yes?"]) : pickOne([`Hi, I'm ${w.name}. What can I do for you?`, `Hello! ${w.name}, at your service.`]);
    window.setTimeout(() => scene.sayAs(w, hello), 400);
    sheet.innerHTML = `<button type="button" class="vi-x small" data-close aria-label="Close">×</button>
      <h4>${esc(w.name)} <small class="vi-role">${esc(w.role)}</small></h4>
      <p class="vi-line vi-said">“${esc(hello)}”</p>
      <div class="vi-talk">${lines.map((l, i) => `<button type="button" data-ask="${i}">${esc(l.ask)}</button>`).join("")}
        <button type="button" data-ask="bye" class="vi-bye">Goodbye</button></div>`;
    sheet.hidden = false;
    sheet.querySelector("[data-close]")!.addEventListener("click", () => endTalk());
    sheet.querySelectorAll<HTMLElement>("[data-ask]").forEach((b) => b.addEventListener("click", () => {
      if (b.dataset.ask === "bye") {
        scene.say("Bye!");
        window.setTimeout(() => scene.sayAs(w, pickOne(["Take care.", "See you.", "Bye now."])), 350);
        endTalk();
        return;
      }
      const l = lines[Number(b.dataset.ask)]!, said = pickOne(l.say);
      scene.say(l.ask);
      window.setTimeout(() => scene.sayAs(w, said), 500);
      const line = sheet.querySelector<HTMLElement>(".vi-said")!;
      line.textContent = `“${said}”`;
      if (l.then) window.setTimeout(() => {
        const t = room.things.find((x) => x.use === l.then && (l.then !== "teller" || x.ref === w.index));
        if (t) use(l.then!, t);
      }, 900);
    }));
  }
  function endTalk(): void {
    if (talking) scene.release(talking);
    talking = null;
    sheet.hidden = true;
  }

  // ---- the bank's own screens, in the room: the teller (chequing, savings, the card's bill), the loans desk (loans and
  // credit cards) and the ATM (debit and credit). The numbers come from the bank's screen on the server
  // (GET /api/empire/bank: this bank's terms, the player's savings, loans and card); every action is the server's.
  type J = any;   // eslint-disable-line @typescript-eslint/no-explicit-any
  let tellerLabel = "Teller", tab = "", bankView: J = null, said = "", saidBad = false, acctCache: Account | null = null;
  const TXN: Record<string, string> = {
    bank_deposit: "Deposit", bank_withdraw: "Withdrawal", to_bank: "Paid in", income: "Income", rent: "Rent", bills: "Bills",
    loan: "Loan", loan_repayment: "Loan repayment", card_payment: "Credit card payment", card_charge: "Paid by credit card",
    overdraft_interest: "Overdraft interest", card_fee: "Card fee", buy: "Purchase", purchase: "Purchase", stock_buy: "Shares bought",
    stock_sale: "Shares sold", dividend: "Dividend", insurance: "Insurance", membership: "Membership", training_fee: "Training",
    sale: "Sale", save: "To savings", unsave: "From savings", hospital: "Hospital", travel: "Travel",
  };
  const txnLabel = (k: string): string => TXN[k] ?? (k === "other" ? "Other" : k.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()));
  let odCache: J = null;
  const pct = (d: number): string => (Math.round(d * 10000) / 100).toFixed(2) + "%";
  const when = (iso: string): string => new Date(iso).toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const tabRow = (tabs: Array<[string, string]>): string =>
    `<div class="vi-tabs">${tabs.map(([k, l]) => `<button type="button" data-tab="${k}" class="${k === tab ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const lineHtml = (fallback: string): string => `<p class="vi-line${said ? (saidBad ? " bad" : " good") : ""}">${esc(said || fallback)}</p>`;
  const amountBox = (chips: Array<[string, string]>): string =>
    `<div class="vi-amt"><span>$</span><input inputmode="numeric" maxlength="12" placeholder="Amount" aria-label="Amount"></div>
     <div class="vi-chips">${chips.map(([v, l]) => `<button type="button" data-chip="${v}">${l}</button>`).join("")}</div>`;
  async function loadBank(): Promise<J> {
    bankView = await h.get<J>("/api/empire/bank");
    h.onMoney(bankView.cash, bankView.bank);
    showMoney();
    return bankView;
  }
  // an action on the bank's screen (POST /api/empire/bank/<act>), then draw the same counter again
  async function bankAct(act: string, body: Record<string, unknown>, redraw: () => void): Promise<void> {
    sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    try {
      bankView = await h.post<J>(`/api/empire/bank/${act}`, { ...body, key: h.key() });
      h.onMoney(bankView.cash, bankView.bank);
      showMoney();
      said = bankView.line ?? "Done."; saidBad = false;
      if (who >= 0) scene.staffSay(who, act === "card_apply" ? "Congratulations!" : act === "borrow" ? "Spend it wisely." : "All done.");
    } catch (err) {
      said = h.message(err); saidBad = true;
      if (who >= 0) scene.staffSay(who, "I'm sorry.");
    }
    redraw();
  }

  // the teller: chequing (open an account first), savings, and the card's bill
  function teller(r: Reply | null, fresh = false): void {
    const a = r ? r.account ?? null : bankView?.chequing ?? acctCache;
    if (r) acctCache = r.account ?? null;
    if (r && !fresh) { said = r.line; saidBad = false; }
    if (!a) {
      showSheet(`<h4>${esc(tellerLabel)}</h4>
        <p class="vi-line">You don't have an account with us yet. A chequing account is free, and you get a debit card for the ATM.</p>
        <div class="vi-acts"><button type="button" class="gold" data-act="open_account">Open a chequing account</button></div>`);
      if (fresh) window.setTimeout(() => scene.staffSay(who, "First time? Let's open you an account."), 900);
      return;
    }
    if (!tab) tab = "chequing";
    const head = `<h4>${esc(tellerLabel)}</h4>${tabRow([["chequing", "Chequing"], ["savings", "Savings"], ["card", "Card"], ["history", "History"]])}`;
    if (tab === "chequing") {
      const od = (r as J)?.overdraft ?? bankView?.overdraft ?? odCache;
      if (r && (r as J).overdraft !== undefined) odCache = (r as J).overdraft;
      const odRow = od ? `<span class="vi-card ok">Overdraft · ${money(od.room)} left</span>` : "";
      const cardRow = a.card ? `<span class="vi-card ok">Debit card in your pockets</span>`
        : `<span class="vi-card">No debit card on you</span><button type="button" data-act="new_card" class="vi-mini">${a.cardFee ? `New card · $${a.cardFee}` : "Get your card"}</button>`;
      showSheet(`${head}<div class="vi-acct"><span>Chequing <b>${esc(a.number)}</b></span>${cardRow}${odRow}</div>
        ${lineHtml("Money in the bank can't be stolen on the street.")}
        ${amountBox([["50", "$50"], ["100", "$100"], ["500", "$500"], ["all-cash", "All my cash"]])}
        <div class="vi-acts"><button type="button" class="gold" data-act="deposit">Deposit</button><button type="button" data-act="withdraw">Withdraw</button><button type="button" data-act="balance">Balance</button></div>`);
      return;
    }
    if (!bankView) {
      showSheet(`${head}<p class="vi-line">One moment…</p>`);
      void loadBank().then(() => teller(null), (err) => { said = h.message(err); saidBad = true; tab = "chequing"; teller(null); });
      return;
    }
    const v = bankView;
    if (tab === "history") {
      const rows: J[] = v.statement ?? [];
      showSheet(`${head}<div class="vi-acct"><span>Chequing <b>${money(v.bank)}</b></span>${v.overdraft ? `<span>Overdraft limit <b>${money(v.overdraft.limit)}</b></span>` : ""}</div>
        <div class="vi-hist">${rows.length ? rows.map((t: J) => `<div><span><b>${esc(txnLabel(t.kind))}</b><small>${esc(new Date(t.at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }))}</small></span>
          <span class="${t.amount < 0 ? "out" : "in"}">${t.amount < 0 ? "−" : "+"}${money(Math.abs(t.amount))}<small>${money(t.balance)}</small></span></div>`).join("")
          : `<p class="vi-line">No transactions yet.</p>`}</div>`);
      return;
    }
    if (tab === "savings") {
      const rate = v.terms?.savingsRateDay ?? 0;
      const here = (v.savings ?? []).find((x: J) => x.venue === p.id);
      showSheet(`${head}<div class="vi-acct"><span>Chequing <b>${money(v.bank)}</b></span><span>Savings here <b>${money(here?.balance ?? 0)}</b></span></div>
        ${rate > 0 ? lineHtml(`Savings earn ${pct(rate)} a day here. Move money between chequing and savings.`)
          : `<p class="vi-line">${esc(p.name)} doesn't keep savings accounts. Try another bank.</p>`}
        ${rate > 0 ? `${amountBox([["100", "$100"], ["500", "$500"], ["all-bank", "All of chequing"]])}
        <div class="vi-acts"><button type="button" class="gold" data-bank="save">Save</button><button type="button" data-bank="unsave">Back to chequing</button></div>` : ""}`);
      return;
    }
    const c = v.card;
    if (!c) {
      showSheet(`${head}${lineHtml("You don't have a credit card. Ask at the loans desk.")}`);
      return;
    }
    showSheet(`${head}<div class="vi-acct"><span>Card <b>${esc(c.number)}</b></span><span>Owed <b>${money(c.owed)}</b></span><span>Due ${esc(when(c.dueAt))}</span></div>
      ${lineHtml(c.minDue > 0 ? `Pay at least ${money(c.minDue)} by ${when(c.dueAt)} to avoid a late fee.` : "Nothing due right now. Paying it all off builds your credit.")}
      ${amountBox([[String(c.minDue || 0), "Minimum"], [String(c.owed), "All of it"]])}
      <div class="vi-acts"><button type="button" class="gold" data-bank="card_pay">Pay from chequing</button></div>`);
  }

  // the loans desk: this bank's loans (and yours), and credit cards
  function desk(): void {
    if (!tab) tab = "loans";
    const head = `<h4>Loans &amp; credit</h4>${tabRow([["loans", "Loans"], ["card", "Credit card"], ["od", "Overdraft"]])}`;
    if (!bankView) {
      showSheet(`${head}<p class="vi-line">One moment…</p>`);
      void loadBank().then(() => desk(), (err) => showSheet(`${head}<p class="vi-line bad">${esc(h.message(err))}</p>`));
      return;
    }
    const v = bankView;
    const score = `<span>Credit score <b>${esc(String(v.credit))}</b> · ${esc(v.creditBand ?? "")}</span>`;
    if (tab === "loans") {
      const offers: J[] = v.terms?.offers ?? [];
      const mine: J[] = (v.loans ?? []).filter((l: J) => l.status === "open");
      showSheet(`${head}<div class="vi-acct">${score}</div>${lineHtml(v.terms?.blurb ?? "What we can lend you.")}
        ${amountBox([["500", "$500"], ["1000", "$1,000"], ["5000", "$5,000"]])}
        <div class="vi-offers">${offers.map((o: J) => `<div class="vi-offer${o.lends ? "" : " off"}"><div><b>${esc(o.name)}</b>
          <small>${pct(o.rateDay)} a day · ${o.days} days · up to ${money(o.limit)}${o.lends ? "" : ` · needs a score of ${o.minScore}`}</small></div>
          <button type="button" class="vi-mini" data-borrow="${esc(o.code)}" ${o.lends ? "" : "disabled"}>Borrow</button></div>`).join("") || `<p class="vi-line">No loans at this bank.</p>`}</div>
        ${mine.length ? `<h5>Your loans</h5>${mine.map((l: J) => `<div class="vi-offer"><div><b>${money(l.balance)} owed</b><small>${esc(l.bank ?? "")}${l.late ? " · late" : ` · due ${when(l.dueAt)}`}</small></div>
          <button type="button" class="vi-mini" data-repay="${l.id}">Repay</button></div>`).join("")}` : ""}`);
      return;
    }
    if (tab === "od") {
      const od = v.overdraft, oo = v.overdraftOffer;
      if (!od) {
        showSheet(`${head}<div class="vi-acct">${score}</div>
          ${lineHtml(oo.approved ? `With your score, we can let your chequing go up to ${money(oo.limit)} below zero, at ${pct(oo.rateDay)} a day on what you use.`
            : `An overdraft needs a credit score of ${oo.minScore}.`)}
          <div class="vi-acts"><button type="button" class="gold" data-bank="od_apply">Apply for an overdraft</button></div>`);
        return;
      }
      showSheet(`${head}<div class="vi-acct"><span>Limit <b>${money(od.limit)}</b></span><span>Using <b>${money(od.used)}</b></span><span>${pct(od.rateDay)} a day</span></div>
        ${lineHtml(od.used > 0 ? `You are ${money(od.used)} overdrawn. Deposit at a teller to pay it back.` : "Withdrawals and purchases can take your chequing below zero, up to the limit.")}
        <div class="vi-acts"><button type="button" data-bank="od_cancel">Cancel the overdraft</button></div>`);
      return;
    }
    const c = v.card, o = v.cardOffer;
    if (!c) {
      showSheet(`${head}<div class="vi-acct">${score}</div>
        ${lineHtml(o.approved ? `With your score, we can offer a card with a ${money(o.limit)} limit at ${pct(o.rateDay)} a day. A statement every ${o.statementDays} days.`
          : `A credit card needs a score of ${o.minScore}. Repay loans on time to build it.`)}
        <div class="vi-acts"><button type="button" class="gold" data-bank="card_apply">Apply for a credit card</button></div>`);
      return;
    }
    showSheet(`${head}<div class="vi-acct"><span>Card <b>${esc(c.number)}</b></span><span>Limit <b>${money(c.limit)}</b></span><span>Available <b>${money(c.available)}</b></span>
        ${c.onMe ? `<span class="vi-card ok">In your pockets</span>` : `<span class="vi-card">Not on you</span>`}</div>
      ${lineHtml(`You owe ${money(c.owed)}. Purchases you can't cover from cash and chequing go on the card. Pay it at a teller.`)}
      <div class="vi-acts">${c.onMe ? "" : `<button type="button" data-bank="card_replace">Replace my card</button>`}<button type="button" data-bank="card_cancel">Cancel the card</button></div>`);
  }

  // the ATM: debit (chequing, with the debit card) or credit (a cash advance on the credit card)
  function atm(): void {
    if (!tab) tab = "debit";
    const head = `<h4>ATM</h4>${tabRow([["debit", "Debit"], ["credit", "Credit"]])}`;
    if (tab === "debit") {
      showSheet(`${head}${lineHtml("Insert your debit card… Choose an amount to take out.")}
        <div class="vi-chips atm"><button type="button" data-act="cash:20">$20</button><button type="button" data-act="cash:50">$50</button><button type="button" data-act="cash:100">$100</button><button type="button" data-act="cash:200">$200</button></div>
        <div class="vi-acts"><button type="button" data-act="balance">Show balance</button></div>`);
      return;
    }
    showSheet(`${head}${lineHtml("A cash advance on your credit card: 5% fee, and interest from today.")}
      <div class="vi-chips atm"><button type="button" data-adv="20">$20</button><button type="button" data-adv="50">$50</button><button type="button" data-adv="100">$100</button><button type="button" data-adv="200">$200</button></div>`);
  }
  let redraw: () => void = () => undefined;

  function use(code: string, thing: Thing): void {
    if (talking) { scene.release(talking); talking = null; }
    via = "";
    tab = ""; said = ""; bankView = null;
    if (code === "teller") {
      who = thing.ref ?? 0;
      tellerLabel = thing.label ?? "Teller";
      redraw = () => teller(null);
      scene.say("Hello!");
      window.setTimeout(() => scene.staffSay(who, "Good day! How can I help?"), 450);
      showSheet(`<h4>${esc(tellerLabel)}</h4><p class="vi-line">One moment…</p>`);
      void h.post<Reply>("/api/places/use", { place: p.id, action: "account", key: h.key() })
        .then((r) => { redraw = () => teller(null, false); bankView = null; teller(r, true); acctCache = r.account ?? null; },
              (err) => showSheet(`<h4>${esc(tellerLabel)}</h4><p class="vi-line bad">${esc(h.message(err))}</p>`));
    } else if (code === "atm") {
      who = -1;
      via = "atm";
      redraw = atm;
      scene.say("Let's see…");
      atm();
    } else if (code === "water" || code === "rest") {
      who = -1;
      showSheet(`<h4>${code === "water" ? "Water cooler" : "Bench"}</h4><p class="vi-line">${code === "water" ? "Pouring a cup…" : "Sitting down…"}</p>`);
      void act(code, undefined, () => scene.say(code === "water" ? "Ahh, that's better." : "Nice to sit for a minute."));
    } else if (code === "leaflets") {
      who = -1;
      scene.say("What have we here…");
      showSheet(`<h4>Leaflets</h4><div class="vi-leaf">
        <details open><summary>Open an account today</summary><p>It's free. Talk to any of our tellers and you'll walk out with your own debit card.</p></details>
        <details><summary>Your debit card</summary><p>Use it at the ATM, day or night. Lost it, or had it stolen? A teller will give you a new one for a small fee.</p></details>
        <details><summary>Money in the bank is safe</summary><p>Cash in your pocket can be taken on the street. Money in your account can't.</p></details>
        <details><summary>Borrow and save</summary><p>Ask at the loans desk: the better your credit score, the cheaper your loan.</p></details></div>`);
    } else if (code === "loans") {
      who = 3;
      redraw = desk;
      scene.say("I'd like to talk about borrowing.");
      window.setTimeout(() => scene.staffSay(3, "Take a seat, let's look at your options."), 450);
      desk();
    } else other(code, thing);
  }

  // ---- every other place's counters (rooms.ts): each opens what the server already offers for that kind of place
  const SHOP_LINE: Record<string, string> = { food: "Snacks, drinks and the week's shopping.", shop: "A bit of everything on the shelves.", pawn: "Watches, guitars, gold. Buy, or sell what you've got.", black: "Things you won't find in any shop." };
  const sheetFor = (title: string, line: string, acts: Array<[string, string, boolean?]>): void =>
    showSheet(`<h4>${esc(title)}</h4><p class="vi-line">${esc(line)}</p>${acts.length ? `<div class="vi-acts">${acts.map(([g, l, gold]) => `<button type="button" data-go="${g}" class="${gold ? "gold" : ""}">${esc(l)}</button>`).join("")}</div>` : ""}`);
  function other(code: string, thing: Thing): void {
    who = thing.ref ?? -1;
    if (code === "shelf") { shelf(thing); return; }
    if (code === "till") { till(thing); return; }
    if (code === "pump") { pump(thing); return; }
    if (code === "inside") { inside.start = [inside.door[0], inside.door[1] - 0.7]; switchTo(inside); scene.say("Let's grab a snack."); window.setTimeout(() => scene.staffSay(0, "Welcome in."), 500); return; }
    const title = thing.label ?? p.name;
    const hello = (t: string): void => { if (who >= 0) window.setTimeout(() => scene.staffSay(who, t), 400); };
    if (code === "shop") { scene.say("Let's have a look."); hello("Take your time."); sheetFor(title, SHOP_LINE[p.kind] ?? "Have a look round.", [["shop", p.kind === "pawn" ? "Buy and sell" : "Browse and buy", true], ["look", "Look around"]]); }
    else if (code === "look") { scene.say("Hi there."); hello("What can I do for you?"); sheetFor(title, "…", []); void act("look"); }
    else if (code === "pay") { scene.say("I need to sort something out."); hello("What is it?"); sheetFor(title, "Clear your wanted level here: the fine is per star.", [["pay", "Pay off wanted level", true], ["look", "Look around"]]); }
    else if (code === "errand") { scene.say("Let's see what's going."); sheetFor(title, "Notes pinned all over: parcels to take, boxes to move. Each pays when it's done.", [["errand", "Take an errand", true]]); }
    else if (code === "jobs") { scene.say("Need a hand?"); hello("Always."); sheetFor(title, "The jobs you can do at a place like this are in your Jobs list.", [["menu:activities", "Open my jobs", true]]); }
    else if (code === "train") { scene.say("Let's get to it."); hello("Let's go!"); sheetFor(title, "Start a session from Training: you get better at what this place teaches.", [["menu:training", "Open training", true]]); }
    else if (code === "vehicles") { scene.say("Just looking…"); hello("Anything catch your eye?"); sheetFor(title, p.kind === "bikes" ? "Bikes and scooters, ready to ride away." : "Cars, vans and trucks, every one with a price on the windscreen.", [["menu:vehicles", "See what's for sale", true]]); }
    else if (code === "phone") { scene.say("Show me the phones."); hello("Great choice of models today."); sheetFor(title, "Phones behind glass, from flip phones up. Buy one from your phone screen while you're here.", [["phone", "Open my phone", true]]); }
    else if (code === "treat") {
      scene.say("I'm not feeling great."); hello("Let's have a look at you.");
      sheetFor(title, "One moment…", []);
      void h.get<{ cost: number; vitals?: { health?: number } }>("/api/empire/hospital").then((r) => {
        const hp = Math.round(r.vitals?.health ?? 100);
        sheetFor(title, hp >= 100 ? `Health ${hp}. You're in good shape: nothing to treat.` : `Health ${hp}. Treatment brings you back to 100.`,
          hp >= 100 ? [] : [["treat", `Get treated (${money(r.cost)})`, true]]);
      }, (err) => sheetFor(title, h.message(err), []));
    } else if (code === "info") { scene.say(pickOne(["Hm.", "Interesting.", "Let's see…"])); sheetFor(title, thing.note ?? "Nothing much to see.", []); }
  }
  // ---- the shop in the room (078): browse the shelves into a basket, pay at the till (cash or card), eat and drink
  // there and then, sell at a pawn shop. Every move is the server's (POST /api/places/use: counter, buy, sell, eat).
  interface Stock { kind: string; label: string; icon: string; qty: number; price: number; use: string | null; hunger: number; thirst: number; energy: number; health: number }
  interface Pocket { slot: number; kind: string; label: string; icon: string; qty: number; use: string | null; sell: number | null }
  interface Wallet { cash: number; debit: number | null; credit: number | null }
  interface Counter { line: string; cash: number; bank: number; stock: Stock[]; pockets: Pocket[]; wallet: Wallet; store: { tierLabel?: string; blurb?: string; deal?: { label: string; off: number } | null } | null }
  const svg = (code: string): string => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${ICON[code] ?? "M5 5h14v14H5z"}"/></svg>`;
  const basket = new Map<string, { item: Stock; n: number }>();
  let counterData: Counter | null = null, tillWho = 0, tillThing: Thing | null = null, counterTab = "pay";
  const effect = (s: Stock): string => [s.hunger ? `+${s.hunger} food` : "", s.thirst ? `+${s.thirst} drink` : "", s.energy ? `+${s.energy} energy` : "", s.health ? `+${s.health} health` : "", s.use === "scratch" ? "win up to $1,000" : ""].filter(Boolean).join(" · ");
  const basketTotal = (): number => [...basket.values()].reduce((t, b) => t + b.item.price * b.n, 0);
  const basketCount = (): number => [...basket.values()].reduce((t, b) => t + b.n, 0);
  async function loadCounter(): Promise<Counter> {
    counterData = await h.post<Counter>("/api/places/use", { place: p.id, action: "counter", key: h.key() });
    h.onMoney(counterData.cash, counterData.bank); showMoney();
    return counterData;
  }
  function shelf(thing: Thing): void {
    scene.say(pickOne(["Let's see what they've got.", "Hmm…", "Ooh, snacks."]));
    showSheet(`<h4>${esc(thing.label ?? "Shelves")}</h4><p class="vi-line">One moment…</p>`);
    const draw = (said = "", bad = false): void => {
      const c = counterData!;
      const deal = c.store?.deal ? ` Today: ${c.store.deal.label} ${Math.round(c.store.deal.off * 100)}% off.` : "";
      showSheet(`<h4>${esc(thing.label ?? "Shelves")}</h4>
        <p class="vi-line${said ? (bad ? " bad" : " good") : ""}">${esc(said || (c.stock.length ? `Add things to your basket, then pay at the till.${deal}` : "The shelves are empty today."))}</p>
        <div class="vi-shelf">${c.stock.map((it) => {
          const inB = basket.get(it.kind)?.n ?? 0;
          return `<div class="vi-item${inB ? " in" : ""}"><span class="vi-ico">${svg(it.icon)}</span><span class="vi-info"><b>${esc(it.label)}</b><small>${esc(effect(it) || (it.qty <= 3 ? `only ${it.qty} left` : ""))}</small></span>
            <span class="vi-foot"><span class="vi-price">${money(it.price)}</span><span class="vi-qty">${inB ? `<button type="button" data-less="${it.kind}" aria-label="One less">−</button><i>${inB}</i>` : ""}<button type="button" class="${inB ? "" : "add"}" data-more="${it.kind}" aria-label="Add one" ${inB >= Math.min(10, it.qty) ? "disabled" : ""}>${inB ? "+" : "Add"}</button></span></span></div>`;
        }).join("")}</div>
        <div class="vi-acts"><button type="button" data-go="till" class="gold" ${basketCount() ? "" : "disabled"}>${basketCount() ? `Pay at the till · ${basketCount()} item${basketCount() > 1 ? "s" : ""} · ${money(basketTotal())}` : "Your basket is empty"}</button></div>`, true);
      sheet.querySelectorAll<HTMLElement>("[data-more]").forEach((b) => b.addEventListener("click", () => {
        const it = c.stock.find((x) => x.kind === b.dataset.more)!;
        const cur = basket.get(it.kind);
        basket.set(it.kind, { item: it, n: (cur?.n ?? 0) + 1 });
        if (!cur) scene.say(pickOne(["This one.", "And this.", "Ooh, " + it.label.toLowerCase() + "."]));
        draw();
      }));
      sheet.querySelectorAll<HTMLElement>("[data-less]").forEach((b) => b.addEventListener("click", () => {
        const cur = basket.get(b.dataset.less!);
        if (cur) { if (cur.n > 1) cur.n--; else basket.delete(b.dataset.less!); }
        draw();
      }));
    };
    void loadCounter().then(() => draw(), (err) => showSheet(`<h4>${esc(thing.label ?? "Shelves")}</h4><p class="vi-line bad">${esc(h.message(err))}</p>`));
  }
  function till(thing: Thing): void {
    tillThing = thing; tillWho = thing.ref ?? 0; who = tillWho;
    counterTab = basketCount() ? "pay" : p.kind === "pawn" ? "sell" : "pockets";
    scene.say(basketCount() ? "I'd like to pay for these." : "Hi.");
    showSheet(`<h4>${esc(thing.label ?? "Till")}</h4><p class="vi-line">One moment…</p>`);
    void loadCounter().then(() => {
      if (basketCount()) window.setTimeout(() => scene.staffSay(tillWho, `That's ${money(basketTotal())}. Cash or card?`), 400);
      else window.setTimeout(() => scene.staffSay(tillWho, p.kind === "pawn" ? "Buying or selling?" : "What can I get you?"), 400);
      drawTill();
    }, (err) => showSheet(`<h4>${esc(thing.label ?? "Till")}</h4><p class="vi-line bad">${esc(h.message(err))}</p>`));
  }
  function drawTill(said = "", bad = false): void {
    const c = counterData!, w = c.wallet, total = basketTotal();
    const tabs: Array<[string, string]> = [["pay", `Basket${basketCount() ? ` (${basketCount()})` : ""}`], ["pockets", "Your pockets"], ...(p.kind === "pawn" ? [["sell", "Sell"] as [string, string]] : [])];
    let body = "";
    if (counterTab === "pay") {
      body = basketCount() ? `<div class="vi-bill">${[...basket.values()].map((b) => `<div><span class="vi-ico">${svg(b.item.icon)}</span><span>${b.n} × ${esc(b.item.label)}</span><b>${money(b.item.price * b.n)}</b><button type="button" data-drop="${b.item.kind}" aria-label="Put it back">×</button></div>`).join("")}
          <div class="vi-total"><span>Total</span><b>${money(total)}</b></div></div>
        <p class="vi-ask">“${esc(`That's ${money(total)}. Cash or card?`)}”</p>
        <div class="vi-pay">
          <button type="button" data-pay="cash" ${w.cash >= total ? "" : "disabled"}><b>Cash</b><small>${money(w.cash)} on you</small></button>
          <button type="button" data-pay="debit" ${w.debit !== null && w.debit >= total ? "" : "disabled"}><b>Debit card</b><small>${w.debit === null ? "not on you" : money(w.debit) + " in the bank"}</small></button>
          <button type="button" data-pay="credit" ${w.credit !== null && w.credit >= total ? "" : "disabled"}><b>Credit card</b><small>${w.credit === null ? "not on you" : money(w.credit) + " available"}</small></button>
        </div>` : `<p class="vi-line">Your basket is empty: pick things off the shelves first.</p>`;
    } else if (counterTab === "pockets") {
      const usable = c.pockets.filter((x) => x.use);
      body = usable.length ? `<div class="vi-shelf">${usable.map((x) => `<div class="vi-item"><span class="vi-ico">${svg(x.icon)}</span><span class="vi-info"><b>${esc(x.label)}</b><small>× ${x.qty}</small></span>
          <span class="vi-foot"><span></span><span class="vi-qty"><button type="button" class="wide" data-eat="${x.slot}">${x.use === "scratch" ? "Scratch" : x.use === "heal" ? "Use" : x.use === "drink" ? "Drink" : "Eat"}</button></span></span></div>`).join("")}</div>`
        : `<p class="vi-line">Nothing to eat or drink on you.</p>`;
    } else {
      const sellable = c.pockets.filter((x) => x.sell !== null);
      body = sellable.length ? `<div class="vi-shelf">${sellable.map((x) => `<div class="vi-item"><span class="vi-ico">${svg(x.icon)}</span><span class="vi-info"><b>${esc(x.label)}</b><small>× ${x.qty}</small></span>
          <span class="vi-foot"><span class="vi-price">${money(x.sell!)}</span><span class="vi-qty"><button type="button" class="wide" data-sell="${x.slot}">Sell</button></span></span></div>`).join("")}</div>`
        : `<p class="vi-line">Nothing on you they'd buy.</p>`;
    }
    showSheet(`<h4>${esc(tillThing?.label ?? "Till")}</h4>${tabRow2(tabs)}${said ? `<p class="vi-line ${bad ? "bad" : "good"}">${esc(said)}</p>` : ""}${body}`, true);
    sheet.querySelectorAll<HTMLElement>("[data-ctab]").forEach((b) => b.addEventListener("click", () => { counterTab = b.dataset.ctab!; drawTill(); }));
    sheet.querySelectorAll<HTMLElement>("[data-drop]").forEach((b) => b.addEventListener("click", () => { basket.delete(b.dataset.drop!); drawTill(); }));
    sheet.querySelectorAll<HTMLElement>("[data-pay]").forEach((b) => b.addEventListener("click", () => void payBasket(b.dataset.pay!)));
    sheet.querySelectorAll<HTMLElement>("[data-eat]").forEach((b) => b.addEventListener("click", () => void counterAct("eat", { slot: Number(b.dataset.eat) })));
    sheet.querySelectorAll<HTMLElement>("[data-sell]").forEach((b) => b.addEventListener("click", () => void counterAct("sell", { slot: Number(b.dataset.sell) })));
  }
  const tabRow2 = (tabs: Array<[string, string]>): string => `<div class="vi-tabs">${tabs.map(([k, l]) => `<button type="button" data-ctab="${k}" class="${k === counterTab ? "on" : ""}">${l}</button>`).join("")}</div>`;
  async function counterAct(action: string, body: Record<string, unknown>): Promise<void> {
    sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    try {
      counterData = await h.post<Counter>("/api/places/use", { place: p.id, action, ...body, key: h.key() });
      h.onMoney(counterData.cash, counterData.bank); showMoney();
      scene.say(action === "sell" ? "Pleasure doing business." : /JACKPOT|win/.test(counterData.line) ? "YES!" : action === "eat" ? "Mmm." : "OK.");
      if (action === "sell") { scene.staffSay(tillWho, "Here's your money."); playSound("coin"); }
      drawTill(counterData.line);
    } catch (err) { drawTill(h.message(err), true); }
  }
  async function payBasket(how: string): Promise<void> {
    sheet.querySelectorAll<HTMLButtonElement>("button").forEach((b) => { b.disabled = true; });
    scene.say(how === "cash" ? "Cash." : "Card, please.");
    const lines: string[] = [];
    try {
      for (const [kind, b] of [...basket.entries()]) {
        counterData = await h.post<Counter>("/api/places/use", { place: p.id, action: "buy", kind, qty: b.n, pay: how, key: h.key() });
        lines.push(counterData.line);
        basket.delete(kind);
        h.onMoney(counterData.cash, counterData.bank); showMoney();
      }
      playSound("coin");
      window.setTimeout(() => scene.staffSay(tillWho, pickOne(["Thank you! Have a good one.", "Cheers! Bag?", "Thanks, come again."])), 300);
      drawTill(lines.join(" "));
    } catch (err) {
      const m = h.message(err);
      playSound("no");
      window.setTimeout(() => scene.staffSay(tillWho, /declined/.test(m) ? "Sorry, your card's been declined." : "Hmm, that didn't work."), 300);
      drawTill((lines.length ? lines.join(" ") + " " : "") + m, true);
    }
  }

  // ---- the pump (078): pick a vehicle, hold to pump, let go before it spills; pay by card at the pump or cash inside
  interface PumpView { priceL: number; yesterday: number; spillMax: number; wallet: Wallet; vehicles: Array<{ id: number; name: string; class: string; tank: number; fuel: number }> }
  let pumping = 0;
  function pump(thing: Thing): void {
    scene.say("Time to fill up.");
    showSheet(`<h4>${esc(thing.label ?? "Pump")}</h4><p class="vi-line">One moment…</p>`);
    void h.post<PumpView>("/api/places/use", { place: p.id, action: "pump", key: h.key() }).then((pv) => {
      const up = pv.priceL - pv.yesterday;
      const board = `<div class="vi-board"><span>Today</span><b>$${pv.priceL.toFixed(2)}<small>/L</small></b><em class="${up > 0 ? "up" : up < 0 ? "down" : ""}">${up > 0 ? "▲" : up < 0 ? "▼" : "="} $${Math.abs(up).toFixed(2)} on yesterday</em></div>`;
      if (!pv.vehicles.length) { showSheet(`<h4>${esc(thing.label ?? "Pump")}</h4>${board}<p class="vi-line">You have no vehicle to fill up. Cars and vans are sold at car dealers.</p>`); return; }
      const pick = (): void => {
        showSheet(`<h4>${esc(thing.label ?? "Pump")}</h4>${board}<p class="vi-line">Which one are you filling up?</p>
          <div class="vi-pay">${pv.vehicles.map((v) => `<button type="button" data-veh="${v.id}" ${v.fuel >= v.tank - 0.5 ? "disabled" : ""}><b>${esc(v.name)}</b><small>${v.fuel} of ${v.tank} L${v.fuel >= v.tank - 0.5 ? " · full" : ""}</small></button>`).join("")}</div>`);
        sheet.querySelectorAll<HTMLElement>("[data-veh]").forEach((b) => b.addEventListener("click", () => fill(pv, pv.vehicles.find((v) => v.id === Number(b.dataset.veh))!, board)));
      };
      pick();
    }, (err) => showSheet(`<h4>${esc(thing.label ?? "Pump")}</h4><p class="vi-line bad">${esc(h.message(err))}</p>`));
  }
  function fill(pv: PumpView, v: PumpView["vehicles"][number], board: string): void {
    const room = v.tank - v.fuel, rate = Math.max(2.5, v.tank / 7);   // litres a second: an empty tank in about 7 s
    let litres = 0, spilled = 0, holding = false, last = 0, done = false;
    showSheet(`<h4>${esc(v.name)}</h4>${board}
      <div class="vi-pump"><div class="vi-tank"><i class="had" style="width:${(v.fuel / v.tank) * 100}%"></i><i class="new" style="left:${(v.fuel / v.tank) * 100}%;width:0"></i><span class="full">FULL</span></div>
        <div class="vi-meter"><div><small>Litres</small><b id="pm-l">0.0</b></div><div><small>Cost</small><b id="pm-c">$0.00</b></div></div>
        <p class="vi-line" id="pm-say">Hold the nozzle to pump. Let go before it overflows!</p>
        <button type="button" class="vi-hold" id="pm-hold">Hold to pump</button></div>`);
    const holdBtn = sheet.querySelector<HTMLButtonElement>("#pm-hold")!, say = sheet.querySelector<HTMLElement>("#pm-say")!;
    const newBar = sheet.querySelector<HTMLElement>(".vi-tank .new")!, tank = sheet.querySelector<HTMLElement>(".vi-tank")!;
    const show = (): void => {
      newBar.style.width = `${(Math.min(litres, room) / v.tank) * 100}%`;
      sheet.querySelector("#pm-l")!.textContent = (litres + spilled).toFixed(1);
      sheet.querySelector("#pm-c")!.textContent = "$" + ((litres + spilled) * pv.priceL).toFixed(2);
    };
    const tick = (now: number): void => {
      if (!holding || done) return;
      const dt = Math.min(0.05, (now - last) / 1000); last = now;
      if (litres < room) { litres = Math.min(room, litres + rate * dt * (room - litres < rate * 0.6 ? 0.45 : 1)); }   // it slows as the tank fills
      else { spilled = Math.min(pv.spillMax, spilled + rate * dt * 0.8); tank.classList.add("spill"); say.textContent = "It's overflowing! Let go!"; say.className = "vi-line bad"; }
      show();
      pumping = requestAnimationFrame(tick);
    };
    const start = (e: Event): void => { e.preventDefault(); if (done) return; holding = true; last = performance.now(); holdBtn.classList.add("on"); holdBtn.textContent = "Pumping…"; pumping = requestAnimationFrame(tick); };
    const stop = (): void => {
      if (!holding || done) return;
      holding = false; cancelAnimationFrame(pumping); holdBtn.classList.remove("on"); holdBtn.textContent = "Hold to pump";
      if (litres < 0.5) return;
      done = true;
      const full = litres >= room - 0.3;
      const verdict = spilled > 0.05 ? `Oops: ${spilled.toFixed(1)} L on the ground, and you pay for it.` : full ? "Full tank, and not a drop spilled. Perfect!" : `${litres.toFixed(1)} L in. Good enough.`;
      scene.say(spilled > 0.05 ? "Whoops." : full ? "Nailed it." : "That'll do.");
      const cost = Math.max(1, Math.ceil((litres + spilled) * pv.priceL)), w = pv.wallet;
      holdBtn.remove();
      say.className = spilled > 0.05 ? "vi-line bad" : "vi-line good"; say.textContent = verdict;
      sheet.querySelector(".vi-pump")!.insertAdjacentHTML("beforeend", `<p class="vi-ask">${money(cost)} to pay. Card at the pump, or cash inside?</p>
        <div class="vi-pay">
          <button type="button" data-fpay="debit" ${w.debit !== null && w.debit >= cost ? "" : "disabled"}><b>Debit card</b><small>${w.debit === null ? "not on you" : money(w.debit)}</small></button>
          <button type="button" data-fpay="credit" ${w.credit !== null && w.credit >= cost ? "" : "disabled"}><b>Credit card</b><small>${w.credit === null ? "not on you" : money(w.credit) + " available"}</small></button>
          <button type="button" data-fpay="cash" ${w.cash >= cost ? "" : "disabled"}><b>Cash inside</b><small>${money(w.cash)} on you</small></button></div>`);
      sheet.querySelectorAll<HTMLButtonElement>("[data-fpay]").forEach((b) => b.addEventListener("click", async () => {
        sheet.querySelectorAll<HTMLButtonElement>("[data-fpay]").forEach((x) => { x.disabled = true; });
        try {
          const r = await h.post<{ line: string; cash: number; bank: number }>("/api/places/use", { place: p.id, action: "fuel", vehicle: v.id, litres: +litres.toFixed(2), spilled: +spilled.toFixed(2), pay: b.dataset.fpay, key: h.key() });
          h.onMoney(r.cash, r.bank); showMoney();
          say.className = "vi-line good"; say.textContent = r.line;
          playSound("coin");
          if (b.dataset.fpay === "cash") window.setTimeout(() => scene.staffSay(0, "Pump paid, thanks!"), 300);
          sheet.querySelector(".vi-ask")!.textContent = "Paid. Drive safe!";
          sheet.querySelector(".vi-pay")?.remove();
        } catch (err) {
          say.className = "vi-line bad"; say.textContent = h.message(err);
          sheet.querySelectorAll<HTMLButtonElement>("[data-fpay]").forEach((x) => { x.disabled = false; });
        }
      }));
    };
    holdBtn.addEventListener("pointerdown", start);
    holdBtn.addEventListener("pointerup", stop);
    holdBtn.addEventListener("pointerleave", stop);
    holdBtn.addEventListener("pointercancel", stop);
    holdBtn.addEventListener("keydown", (e) => { if ((e.key === " " || e.key === "Enter") && !e.repeat) start(e); });
    holdBtn.addEventListener("keyup", (e) => { if (e.key === " " || e.key === "Enter") stop(); });
  }

  async function go(g: string): Promise<void> {
    if (g === "shop") { leave(); h.openShop?.(p.id); return; }
    if (g === "till") {   // from the shelves to the till: walk over, then pay
      const t = room.things.find((x) => x.use === "till");
      if (t) { sheet.hidden = true; scene.walkTo?.(t); }
      return;
    }
    if (g === "phone") { leave(); h.openPhone?.(); return; }
    if (g.startsWith("menu:")) { leave(); h.openMenu(g.slice(5)); return; }
    if (g === "look") { void act("look"); return; }
    if (g === "pay") { void act("pay", undefined, () => h.refresh?.()); return; }
    if (g === "errand") { void act("errand", undefined, (r) => { if (r.task) h.onTask?.(r.task); scene.say("I'm on it."); }); return; }
    if (g === "treat") {
      const line = sheet.querySelector<HTMLElement>(".vi-line");
      try {
        const r = await h.post<{ line: string }>("/api/empire/hospital/treat", { key: h.key() });
        if (line) { line.textContent = r.line; line.className = "vi-line good"; }
        sheet.querySelector(".vi-acts")?.remove();
        if (who >= 0) scene.staffSay(who, "All patched up.");
        h.refresh?.();
      } catch (err) { if (line) { line.textContent = h.message(err); line.className = "vi-line bad"; } }
    }
  }
}

let styled = false;
export const visitStyles = (): void => injectStyles();   // (homes.ts opens its rooms in the same window)
function injectStyles(): void {
  if (styled) return;
  styled = true;
  const st = document.createElement("style");
  st.textContent = `
#visit { position: fixed; inset: 0; z-index: 29; display: grid; place-items: center; background: rgba(6, 8, 12, 0.55);
  backdrop-filter: blur(2px); animation: viIn 0.2s ease-out; }
@keyframes viIn { from { opacity: 0; } }
#visit .vi-box { position: relative; width: min(1180px, 96vw); height: min(800px, 90vh); display: flex; flex-direction: column;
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
#visit .vi-acct { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin: 0 0 8px; font-size: 12px; color: #b9b2a2; }
#visit .vi-acct b { color: #f2ead8; letter-spacing: 0.04em; }
#visit .vi-card { padding: 3px 8px; border-radius: 999px; background: rgba(239, 138, 122, 0.14); color: #ef8a7a; }
#visit .vi-card.ok { background: rgba(127, 211, 154, 0.14); color: #7fd39a; }
#visit .vi-mini { padding: 4px 10px; border-radius: 999px; border: 1px solid #c9a84a; background: transparent; color: #e8cf7a; font-size: 12px; cursor: pointer; }
#visit .vi-leaf details { border-top: 1px solid rgba(255, 255, 255, 0.08); padding: 8px 0; }
#visit .vi-leaf summary { cursor: pointer; color: #e8cf7a; font-weight: 600; font-size: 14px; }
#visit .vi-leaf p { margin: 6px 0 0; color: #b9b2a2; font-size: 13px; }
#visit .vi-sheet { max-height: calc(100% - 28px); overflow-y: auto; }
#visit .vi-tabs { display: flex; gap: 4px; margin: 0 0 10px; padding: 3px; border-radius: 10px; background: #0b0d11; }
#visit .vi-tabs button { flex: 1; padding: 7px 0; border: 0; border-radius: 8px; background: transparent; color: #9a958a; font-size: 13px; font-weight: 600; cursor: pointer; }
#visit .vi-tabs button.on { background: #262b34; color: #f2ead8; }
#visit .vi-offers { display: flex; flex-direction: column; gap: 6px; margin-bottom: 8px; }
#visit .vi-offer { display: flex; align-items: center; gap: 10px; padding: 8px 10px; border-radius: 10px; background: rgba(255, 255, 255, 0.04); }
#visit .vi-offer > div { flex: 1; min-width: 0; display: flex; flex-direction: column; }
#visit .vi-offer b { color: #f2ead8; font-size: 13px; } #visit .vi-offer small { color: #9a958a; font-size: 12px; }
#visit .vi-offer.off { opacity: 0.55; }
#visit .vi-sheet h5 { margin: 10px 0 6px; color: #b9b2a2; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; }
#visit .vi-hist { display: flex; flex-direction: column; max-height: 260px; overflow-y: auto; }
#visit .vi-hist > div { display: flex; justify-content: space-between; gap: 10px; padding: 7px 2px; border-top: 1px solid rgba(255, 255, 255, 0.06); }
#visit .vi-hist span { display: flex; flex-direction: column; } #visit .vi-hist span:last-child { align-items: flex-end; }
#visit .vi-hist b { color: #f2ead8; font-size: 13px; font-weight: 600; } #visit .vi-hist small { color: #8a857a; font-size: 11px; }
#visit .vi-hist .in { color: #7fd39a; font-weight: 700; } #visit .vi-hist .out { color: #ef8a7a; font-weight: 700; }
#visit .vi-role { margin-left: 6px; padding: 2px 8px; border-radius: 999px; background: rgba(201, 168, 74, 0.16); color: #e8cf7a; font-size: 11px; font-weight: 600; }
#visit .vi-said { color: #f2ead8; font-style: italic; }
#visit .vi-talk { display: flex; flex-direction: column; gap: 6px; }
#visit .vi-talk button { text-align: left; padding: 10px 12px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.12);
  background: rgba(255, 255, 255, 0.05); color: #eee; font-size: 14px; cursor: pointer; }
#visit .vi-talk button:hover { border-color: rgba(201, 168, 74, 0.6); }
#visit .vi-talk .vi-bye { color: #9a958a; }
#visit .vi-acts button { flex: 1; height: 40px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, 0.14); background: rgba(255, 255, 255, 0.07);
  color: #eee; font-weight: 600; cursor: pointer; }
#visit .vi-acts button.gold { background: linear-gradient(#d9b85a, #b8952f); color: #1a1408; border-color: #e2c46c; }
#visit .vi-acts button:disabled { opacity: .45; cursor: default; }
#visit .vi-sheet.wide { width: min(720px, calc(100% - 24px)); }
#visit .vi-shelf { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 8px; max-height: min(52vh, 420px); overflow: auto; margin: 8px 0 10px; padding-right: 2px; }
#visit .vi-item { display: grid; grid-template-columns: 40px minmax(0, 1fr); grid-template-rows: auto auto; gap: 6px 10px; align-items: center; padding: 10px; border-radius: 12px;
  background: rgba(255, 255, 255, .05); border: 1px solid rgba(255, 255, 255, .1); }
#visit .vi-item.in { border-color: #c9a84a; background: rgba(201, 168, 74, .1); }
#visit .vi-info { display: grid; gap: 2px; min-width: 0; }
#visit .vi-info b { font-size: 14px; color: #f2ead8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
#visit .vi-info small { font-size: 11.5px; color: #a9a294; min-height: 15px; }
#visit .vi-foot { grid-column: 1 / -1; display: flex; align-items: center; justify-content: space-between; gap: 8px; }
#visit .vi-ico { width: 40px; height: 40px; display: grid; place-items: center; border-radius: 10px; background: rgba(255, 255, 255, .08); }
#visit .vi-ico svg { width: 24px; height: 24px; fill: none; stroke: #e8dcc0; stroke-width: 1.6; stroke-linecap: round; stroke-linejoin: round; }
#visit .vi-price { font-weight: 800; color: #e8cf7a; font-size: 15px; }
#visit .vi-qty { display: flex; gap: 6px; align-items: center; }
#visit .vi-qty i { font-style: normal; min-width: 18px; text-align: center; font-weight: 700; color: #f2ead8; }
#visit .vi-qty button { display: grid; place-items: center; width: 34px; height: 32px; padding: 0; line-height: 1; border-radius: 9px; border: 1px solid rgba(255, 255, 255, .2);
  background: rgba(255, 255, 255, .1); color: #f2ead8; font: 700 18px/1 system-ui, sans-serif; cursor: pointer; }
#visit .vi-qty button.add, #visit .vi-qty button.wide { width: auto; padding: 0 14px; font-size: 13px; background: linear-gradient(#d9b85a, #b8952f); color: #1a1408; border-color: #e2c46c; }
#visit .vi-qty button:not(:disabled):hover { filter: brightness(1.12); }
#visit .vi-qty button:disabled { opacity: .35; cursor: default; }
@media (max-width: 560px) {
  #visit .vi-shelf { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; max-height: 48vh; }
  #visit .vi-item { grid-template-columns: 30px minmax(0, 1fr); padding: 8px; gap: 4px 8px; }
  #visit .vi-ico { width: 30px; height: 30px; border-radius: 8px; } #visit .vi-ico svg { width: 19px; height: 19px; }
  #visit .vi-info b { font-size: 13px; } #visit .vi-info small { font-size: 10.5px; }
  #visit .vi-price { font-size: 14px; }
  #visit .vi-qty button { width: 30px; height: 30px; font-size: 16px; } #visit .vi-qty button.add, #visit .vi-qty button.wide { padding: 0 10px; font-size: 12px; }
}
#visit .vi-bill { margin: 8px 0; border-radius: 10px; background: #f4efe2; color: #2a2420; padding: 8px 10px; font-family: ui-monospace, Menlo, monospace; font-size: 13px; }
#visit .vi-bill > div { display: grid; grid-template-columns: 28px 1fr auto 24px; gap: 8px; align-items: center; padding: 3px 0; border-bottom: 1px dashed #c9bfa8; }
#visit .vi-bill .vi-ico { width: 26px; height: 26px; background: #e4dccb; } #visit .vi-bill .vi-ico svg { stroke: #2a2420; width: 18px; height: 18px; }
#visit .vi-bill button { border: 0; background: none; color: #8c1f2a; font-size: 16px; cursor: pointer; }
#visit .vi-bill .vi-total { display: flex; justify-content: space-between; border: 0; padding-top: 6px; font-size: 15px; }
#visit .vi-ask { margin: 8px 0 6px; font-style: italic; color: #e8dcc0; }
#visit .vi-pay { display: grid; grid-template-columns: repeat(auto-fit, minmax(120px, 1fr)); gap: 8px; }
#visit .vi-pay button { display: grid; gap: 2px; padding: 10px; border-radius: 10px; border: 1px solid rgba(255, 255, 255, .16); background: rgba(255, 255, 255, .07); color: #f2ead8; cursor: pointer; text-align: left; }
#visit .vi-pay button:not(:disabled):hover { border-color: #c9a84a; background: rgba(201, 168, 74, .14); }
#visit .vi-pay button small { color: #a9a294; font-size: 11px; } #visit .vi-pay button:disabled { opacity: .4; cursor: default; }
#visit .vi-board { display: flex; align-items: baseline; gap: 10px; margin: 6px 0 8px; padding: 8px 12px; border-radius: 10px; background: #111; border: 2px solid #e8b23a; font-family: ui-monospace, Menlo, monospace; }
#visit .vi-board span { color: #e8b23a; font-size: 12px; text-transform: uppercase; } #visit .vi-board b { color: #ff5a4a; font-size: 22px; } #visit .vi-board b small { font-size: 12px; color: #ff9a8a; }
#visit .vi-board em { font-style: normal; font-size: 12px; color: #a9a294; } #visit .vi-board em.up { color: #ff8a7a; } #visit .vi-board em.down { color: #7fd6a0; }
#visit .vi-pump { display: grid; gap: 10px; }
#visit .vi-tank { position: relative; height: 34px; border-radius: 10px; background: #1a1d23; border: 2px solid #3a3e45; overflow: hidden; }
#visit .vi-tank i { position: absolute; top: 0; bottom: 0; } #visit .vi-tank .had { left: 0; background: #5a6068; } #visit .vi-tank .new { background: linear-gradient(90deg, #3fae6a, #7fd6a0); }
#visit .vi-tank .full { position: absolute; right: 6px; top: 8px; font-size: 11px; font-weight: 700; color: #a9a294; }
#visit .vi-tank.spill { border-color: #d04a3a; animation: vi-spill .3s infinite alternate; } @keyframes vi-spill { to { box-shadow: 0 0 12px rgba(208, 74, 58, .8); } }
#visit .vi-meter { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } #visit .vi-meter div { padding: 8px 10px; border-radius: 10px; background: #0d1a12; font-family: ui-monospace, Menlo, monospace; }
#visit .vi-meter small { display: block; color: #6fa883; font-size: 11px; } #visit .vi-meter b { color: #7fffaa; font-size: 22px; }
#visit .vi-hold { height: 56px; border-radius: 14px; border: 2px solid #e2c46c; background: linear-gradient(#d9b85a, #b8952f); color: #1a1408; font-weight: 800; font-size: 16px; cursor: pointer; touch-action: none; user-select: none; -webkit-user-select: none; }
#visit .vi-hold.on { background: linear-gradient(#7fd6a0, #3fae6a); border-color: #9fe6b8; transform: scale(.98); }
#visit button:disabled { opacity: 0.55; cursor: default; }
@media (max-width: 640px) {
  #visit .vi-box { width: 98vw; height: 88vh; border-radius: 16px; }
  #visit .vi-money { flex-direction: column; gap: 3px; }
  #visit .vi-title small { display: none; }
}`;
  document.head.appendChild(st);
}
