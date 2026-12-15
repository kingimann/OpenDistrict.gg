// The empire's Property tab (server: migration 049, /api/empire/property|auctions|insurance): renting buildings to
// tenants, property auctions with escrowed bids, and insurance on properties, businesses and vehicles. Only shows what
// the server answers; the buttons and forms use empire.ts's generic data-act / data-form handlers.

/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number): string => {
  const a = Math.abs(n ?? 0);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString();
  return `${n < 0 ? "-" : ""}$${s}`;
};
const pct = (n: number): string => `${Math.round((n ?? 0) * 100)}%`;
const when = (iso: string | null | undefined): string => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }) : "");
const left = (iso: string): string => {
  const s = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  if (s >= 60) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${s}s`;
};

const LOG: Record<string, string> = {
  listed: "listed for rent", unlisted: "taken off the market", arrived: "moved in", paid: "paid rent", late: "paid late (behind)",
  caught_up: "caught up with arrears", skipped: "skipped out", moved_out: "moved out", evicted: "was evicted", ended: "lease ended",
};

function leaseRow(p: J, period: number): string {
  const l = p.lease;
  const head = `<div><b>${esc(p.label)}</b><small>${esc(p.category)} · condition ${p.condition} · quality ${pct(p.quality)} · market rent ${usd(p.marketRent)} / ${period} h</small>`;
  if (l && l.status === "leased") {
    return `<li class="em-prop" data-prop="${p.id}">${head}
      <small>Tenant <b>${esc(l.tenant)}</b> · reliability ${pct(l.reliability)} · rent ${usd(l.rent)} · paid ${usd(l.paidTotal)}${l.arrears > 0 ? ` · <span class="em-bad">behind ${usd(l.arrears)}</span>` : ""} · next due ${when(l.nextDue)}</small></div>
      <button type="button" class="ghost" data-act="property/evict" data-property="${p.id}" data-confirm="Evict ${esc(l.tenant)}?${l.evictCost ? ` It costs ${usd(l.evictCost)}.` : ""}">Evict</button></li>`;
  }
  if (l) {
    return `<li class="em-prop" data-prop="${p.id}">${head}
      <small>Vacant, asking ${usd(l.rent)} · about ${pct(l.chanceHour)} chance of a tenant per hour</small></div>
      <div class="em-btns"><form class="em-form em-inline" data-form="property/lease" data-property="${p.id}"><input name="rent" type="number" min="1" value="${l.rent}" aria-label="Rent" style="width:90px"><input type="hidden" name="property" value="${p.id}"><button type="submit" class="ghost">Change</button></form>
      <button type="button" class="ghost" data-act="property/unlist" data-property="${p.id}">Take off</button></div></li>`;
  }
  return `<li class="em-prop" data-prop="${p.id}">${head}${p.blocker ? `<small class="em-miss">${esc(p.blocker)}</small>` : ""}</div>
    ${p.blocker ? "" : `<form class="em-form em-inline" data-form="property/lease"><input type="hidden" name="property" value="${p.id}"><input name="rent" type="number" min="1" value="${p.marketRent}" aria-label="Rent per period" style="width:90px"><button type="submit">Rent out</button></form>`}</li>`;
}

function auctionRow(a: J): string {
  const action = a.mine
    ? (a.bids === 0 ? `<button type="button" class="ghost" data-act="auctions/cancel" data-auction="${a.id}" data-confirm="Call off this auction?">Call off</button>` : "<span class='em-tag'>your sale</span>")
    : `<form class="em-form em-inline" data-form="auctions/bid"><input type="hidden" name="auction" value="${a.id}"><input name="amount" type="number" min="${a.minBid}" value="${a.minBid}" aria-label="Bid" style="width:110px"><button type="submit">${a.leading ? "Raise" : "Bid"}</button></form>`;
  return `<li class="em-auction${a.leading ? " leading" : ""}" data-auction="${a.id}"><div><b>${esc(a.label)}</b>
    <small>${esc(a.category)} · ${Math.round(a.area)} m² · condition ${a.condition} · worth ${usd(a.value)} · seller ${esc(a.seller)}${a.minLevel > 1 ? ` · level ${a.minLevel}+` : ""}</small>
    <small>${a.highBid ? `High bid ${usd(a.highBid)} by ${a.leading ? "<b>you</b>" : esc(a.highBidder)} (${a.bids} bid${a.bids === 1 ? "" : "s"})` : `Starts at ${usd(a.startPrice)}`} · ends in <b data-until="${esc(a.endsAt)}">${left(a.endsAt)}</b></small></div>
    ${action}</li>`;
}

function insuranceHtml(ins: J): string {
  const opts = (xs: number[], def: number): string => xs.map((x) => `<option value="${x}"${x === def ? " selected" : ""}>${pct(x)}</option>`).join("");
  const active = ins.policies.filter((c: J) => c.status === "active");
  const old = ins.policies.filter((c: J) => c.status !== "active").slice(0, 6);
  return `<h4>Insurance</h4><p class="muted"><small>Premiums are charged every ${ins.periodHours} h, in advance.</small></p>
    <ul class="em-rows em-policies">${active.map((c: J) => `<li data-policy="${c.id}"><div><b>${esc(c.label)}</b> <small>${esc(c.kind)}</small>
      <small>Covers ${pct(c.coverage)} of ${usd(c.value)} above ${usd(c.deductible)} · premium ${usd(c.premium)}${c.nextPremium > c.premium ? ` (next ${usd(c.nextPremium)})` : ""} · paid to ${when(c.paidUntil)} · ${c.claims} claim${c.claims === 1 ? "" : "s"}, ${usd(c.paidOut)} paid out</small></div>
      <button type="button" class="ghost" data-act="insurance/cancel" data-policy="${c.id}" data-confirm="Cancel this policy? The period already paid is not refunded.">Cancel</button></li>`).join("") || "<li class='muted'>Nothing insured.</li>"}</ul>
    ${old.length ? `<p class="muted"><small>${old.map((c: J) => `${esc(c.label)}: ${esc(c.status)}`).join(" · ")}</small></p>` : ""}
    ${ins.insurable.length ? `<form class="em-form" data-form="insurance/buy" id="em-insure">
      <select name="pick" aria-label="What to insure">${ins.insurable.map((x: J) => `<option value="${esc(x.kind)}:${x.id}">${esc(x.label)} (${esc(x.kind)}, ${usd(x.value)}, about ${usd(x.quote)})</option>`).join("")}</select>
      <label>Cover <select name="coverage">${opts(ins.coverages, 0.75)}</select></label>
      <label>Deductible <select name="deductible">${opts(ins.deductibles, 0.1)}</select></label>
      <button type="submit">Insure</button></form>` : ""}
    <h4>Losses and claims</h4>
    <ul class="em-rows em-incidents">${ins.incidents.map((i: J) => `<li><div><b>${esc(i.cause)}</b> · ${esc(i.label)}<small>${when(i.at)} · lost ${usd(i.loss)} · ${i.paid > 0 ? `<span class="em-good">insurance paid ${usd(i.paid)}</span>` : i.cover ? "below the deductible" : "not insured"}</small></div></li>`).join("") || "<li class='muted'>No losses yet.</li>"}</ul>`;
}

export function propertyHtml(d: J): string {
  const listable = d.properties.filter((p: J) => !p.auctionBlocker);
  return `<section class="em-card"><h4>Rental market</h4><p class="muted"><small>Rent is paid every ${d.periodHours} h. While a building is listed or let, its own income stops.</small></p>
    <ul class="em-rows em-leases">${d.properties.map((p: J) => leaseRow(p, d.periodHours)).join("") || "<li class='muted'>You own no property yet.</li>"}</ul>
    <details><summary>Rent history</summary><ul class="em-rows em-rentlog">${d.rentLog.map((g: J) => `<li><div>${esc(g.label)}: ${g.tenant ? `<b>${esc(g.tenant)}</b> ` : ""}${esc(LOG[g.kind] ?? g.kind)}${g.amount ? ` ${usd(g.amount)}` : ""}<small>${when(g.at)}</small></div></li>`).join("") || "<li class='muted'>Nothing yet.</li>"}</ul></details></section>
    <section class="em-card"><h4>Auctions ${d.escrow > 0 ? `<small class="em-tag">${usd(d.escrow)} held in your bids</small>` : ""}</h4>
    <ul class="em-rows em-auctions">${d.auctions.map(auctionRow).join("") || "<li class='muted'>No auctions right now.</li>"}</ul>
    ${listable.length ? `<form class="em-form" data-form="auctions/list" id="em-auction-list"><select name="property" aria-label="Property to auction">${listable.map((p: J) => `<option value="${p.id}">${esc(p.label)} (worth ${usd(p.value)})</option>`).join("")}</select>
      <input name="start" type="number" min="100" placeholder="Starting price" aria-label="Starting price" style="width:120px">
      <input name="hours" type="number" min="${d.auction.minHours}" max="${d.auction.maxHours}" value="24" aria-label="Hours" style="width:70px">
      <button type="submit">Auction it</button><small class="muted">listing fee ${pct(d.auction.listFee)}, seller fee ${pct(d.auction.sellerFee)}</small></form>` : ""}
    ${d.pastAuctions.length ? `<details><summary>Finished auctions</summary><ul class="em-rows">${d.pastAuctions.map((a: J) => `<li><div>${esc(a.label)}<small>${esc(a.status)}${a.highBid ? ` at ${usd(a.highBid)}${a.leading ? " (you)" : a.highBidder ? ` to ${esc(a.highBidder)}` : ""}` : ""}${a.mine ? " · your sale" : ""}</small></div></li>`).join("")}</ul></details>` : ""}</section>
    <section class="em-card">${insuranceHtml(d.insurance)}</section>`;
}

// the insurance form picks "kind:id" in one select; the server wants them apart
export function propertyFormBody(path: string, body: J): J {
  if (path === "insurance/buy" && typeof body.pick === "string") {
    const [kind, id] = body.pick.split(":");
    body.kind = kind;
    body.id = Number(id);
    delete body.pick;
  }
  return body;
}
