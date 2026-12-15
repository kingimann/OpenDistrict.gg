// Empire tabs for crafting and franchises (server: migration 051, /api/empire/crafting and /api/empire/franchise).
// Only draws what the server answers; every action is a plain data-act button or data-form form that empire.ts posts
// to /api/empire/<path>, so nothing here holds a rule or a number of its own.
/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const usd = (n: number): string => {
  const a = Math.abs(n);
  const s = a >= 1e9 ? `${(a / 1e9).toFixed(1)}B` : a >= 1e6 ? `${(a / 1e6).toFixed(1)}M` : a >= 1e4 ? `${(a / 1e3).toFixed(1)}K` : Math.round(a).toLocaleString();
  return `${n < 0 ? "-" : ""}$${s}`;
};
const num = (n: number, d = 1): string => (Math.round(n * 10 ** d) / 10 ** d).toLocaleString();
const pct = (n: number, d = 0): string => `${num(n * 100, d)}%`;
const missing = (m: J[] | undefined): string => (m && m.length ? `<small class="em-miss">Needs ${m.map((x) => esc(x.text ?? x.key)).join(", ")}</small>` : "");
const mins = (m: number): string => (m >= 60 ? `${Math.floor(m / 60)}h ${Math.round(m % 60)}m` : `${num(m, 0)}m`);

const TIER_LABEL: Record<string, string> = { crude: "Crude", standard: "Standard", fine: "Fine", masterwork: "Masterwork" };

// ---------- crafting ----------
export function craftingHtml(d: J): string {
  const full = d.queued >= d.queueMax;
  const job = (j: J): string => `<li><div><b>${esc(j.name)}</b> ×${j.batches} ${j.running ? '<small class="em-tag good">working</small>' : '<small class="em-tag">waiting</small>'}
      <small>${j.businessName ? `at ${esc(j.businessName)}` : "at home"}${j.staff ? ` · ${esc(j.staff)}` : ""} · ready in <span data-until="${esc(j.endsAt)}"></span></small></div>
      <button type="button" class="ghost small" data-act="crafting/cancel" data-id="${j.id}" data-confirm="${j.running ? "Stop this job? Some materials are lost." : "Take this job off the queue?"}">${j.running ? "Stop" : "Cancel"}</button></li>`;
  const done = (j: J): string => `<li class="${j.status === "done" ? "" : "done"}"><div><b>${esc(j.name)}</b> ×${j.batches}
      ${j.status === "done" ? `<small class="em-tag good">${esc(TIER_LABEL[j.tier] || j.tier)}</small>` : `<small class="em-tag bad">${esc(j.status)}</small>`}
      <small>${j.status === "done" ? `${num(j.qty, 2)} ${esc(j.outputName)}${j.waiting > 0 ? ` · ${num(j.waiting, 2)} wait for room` : ""}` : j.status === "failed" ? "Failed: some materials saved." : "Cancelled."}</small></div></li>`;
  const recipe = (r: J): string => {
    const can = !r.missing.length;
    const enough = r.inputs.every((i: J) => i.have >= i.qty);
    const odds = Object.entries(r.odds || {}).filter(([, v]) => (v as number) > 0).map(([k, v]) => `${esc(TIER_LABEL[k] || k)} ${pct(v as number)}`).join(" · ");
    return `<li class="em-craft" data-recipe="${esc(r.code)}"><div><b>${esc(r.name)}</b> <small class="em-tag${r.legal ? "" : " bad"}">${esc(r.outputCategory)}${r.legal ? "" : ", illegal"}</small>
      <small>${esc(r.description)}</small>
      <small>${r.inputs.map((i: J) => `<span class="${i.have >= i.qty ? "have" : "need"}">${num(i.qty)} ${esc(i.name)} (${num(i.have)})</span>`).join(", ")} → ${num(r.outputQty)} ${esc(r.outputName)}</small>
      <small>${mins(r.minutes)} a batch · ${usd(r.cost)} · fails ${pct(r.failChance)} · ${r.home ? "at home" : `at a ${esc(r.stationNames.join(" or ").toLowerCase())}`}${r.staff ? ` · skill ${pct(r.skill)} (${esc(r.staff)})` : ""}</small>
      <small>Worth about ${usd(r.outputValue)} from ${usd(r.inputValue)} of materials · ${odds}</small>${missing(r.missing)}</div>
      ${can ? `<form class="em-form em-inline" data-form="crafting/start"><input type="hidden" name="recipe" value="${esc(r.code)}">
        ${r.workshops.length > 1 ? `<select name="business" aria-label="Workshop">${r.workshops.map((w: J) => `<option value="${w.id}">${esc(w.name)}</option>`).join("")}</select>` : ""}
        <input name="batches" type="number" min="1" max="${d.batchMax}" step="1" value="1" aria-label="Batches">
        <button type="submit" ${full || !enough ? "disabled" : ""}>Craft</button></form>` : ""}</li>`;
  };
  return `
    <p class="muted">Queue ${d.queued}/${d.queueMax} · storage ${num(d.storage.used)}/${num(d.storage.max)}${d.toolKit ? " · tool kit: better quality" : ""}
      · quality: crude ×${d.tiers.crude}, fine ×${d.tiers.fine}, masterwork ×${d.tiers.masterwork}</p>
    ${d.jobs.length ? `<h4>Working</h4><ul class="em-rows em-craft-jobs">${d.jobs.map(job).join("")}</ul>` : ""}
    ${d.recent.some((j: J) => j.status === "done" && j.waiting > 0) ? `<button type="button" class="ghost" data-act="crafting/collect">Put away what is waiting</button>` : ""}
    <h4>Recipes</h4>
    <ul class="em-rows">${d.recipes.map(recipe).join("")}</ul>
    ${d.recent.length ? `<h4>Finished</h4><ul class="em-rows em-craft-done">${d.recent.map(done).join("")}</ul>` : ""}
    <p class="muted">Crafted goods go to your storage and sell on the Market tab.</p>`;
}

// ---------- franchises ----------
export function franchiseHtml(d: J): string {
  const r = d.rules;
  const brand = (f: J): string => `<section class="em-card em-brand"><div><b>${esc(f.name)}</b> <small class="em-tag">${esc(f.typeName)}</small>
      <small class="em-tag ${f.active ? "good" : "bad"}">${f.active ? `level ${f.level}` : "suspended"}</small>${f.open ? "" : ' <small class="em-tag">closed to new branches</small>'}</div>
    <small>${f.branches} branch${f.branches === 1 ? "" : "es"} · royalty ${pct(f.royalty, 1)} · licence ${usd(f.fee)} · brand bonus +${pct(f.bonus, 1)} · earned ${usd(f.earned)} royalties, ${usd(f.fees)} fees</small>
    ${f.active ? "" : "<small class='em-miss'>Run one of these yourself again to collect royalties.</small>"}
    <form class="em-form" data-form="franchise/update"><input type="hidden" name="id" value="${f.id}">
      <input name="royalty" type="number" min="${r.royaltyMin * 100}" max="${r.royaltyMax * 100}" step="0.5" value="${num(f.royalty * 100, 1)}" aria-label="Royalty %">%
      <input name="fee" type="number" min="${f.feeBounds.min}" max="${f.feeBounds.max}" step="100" value="${f.fee}" aria-label="Licence fee">
      <button type="submit" class="ghost">Save</button>
      <button type="button" class="ghost" data-act="franchise/update" data-id="${f.id}" data-open="${!f.open}">${f.open ? "Stop new branches" : "Take new branches"}</button>
      <button type="button" class="ghost" data-act="franchise/close" data-id="${f.id}" data-confirm="Close ${esc(f.name)}? Every branch is dropped (refunds apply).">Close brand</button></form>
    <ul class="em-rows">${f.list.map((b: J) => `<li><div><b>${esc(b.name)}</b> <small class="em-tag">${esc(b.franchisee)}</small>
        <small>royalty ${pct(b.royalty, 1)} · paid ${usd(b.paid)}${b.arrears > 0 ? ` · <span class="em-miss">owes ${usd(b.arrears)}</span>` : ""}</small></div>
        <button type="button" class="ghost small" data-act="franchise/drop" data-business="${b.business}" data-confirm="Drop this branch?${b.dropCost > 0 ? ` You refund ${usd(b.dropCost)}.` : ""}">${b.dropFree ? "Drop (free)" : `Drop (${usd(b.dropCost)})`}</button></li>`).join("") || "<li class='muted'>No branches yet.</li>"}</ul></section>`;
  const offer = (f: J): string => `<li class="em-offer"><div><b>${esc(f.name)}</b> <small class="em-tag">${esc(f.typeName)}</small> <small class="em-tag">level ${f.level}</small>
      <small>by ${esc(f.owner)} · ${f.branches} branches · licence ${usd(f.fee)} + setup ${usd(f.setupCost)} · royalty ${pct(f.royalty, 1)} · brand bonus +${pct(f.bonus, 1)}</small>
      <small>Opens in: ${esc(f.categories.join(", "))}</small>${missing(f.missing)}
      ${d.free.length ? `<form class="em-form" data-form="franchise/join"><input type="hidden" name="franchise" value="${f.id}">
        <select name="property" aria-label="Building">${d.free.map((p: J) => `<option value="${p.id}">${esc(p.address || `#${p.id}`)} (${esc(p.category)})</option>`).join("")}</select>
        <button type="submit" ${f.missing.length ? "disabled" : ""}>Open a branch</button></form>` : ""}
      ${d.mine.some((b: J) => b.type === f.type) ? `<form class="em-form" data-form="franchise/join"><input type="hidden" name="franchise" value="${f.id}">
        <select name="business" aria-label="Your business">${d.mine.filter((b: J) => b.type === f.type).map((b: J) => `<option value="${b.id}">${esc(b.name)}</option>`).join("")}</select>
        <button type="submit" class="ghost">Join with it</button></form>` : ""}</div></li>`;
  return `
    <p class="muted">Royalties ${pct(r.royaltyMin)}–${pct(r.royaltyMax)} of branch income · brand level grows with branches (+${pct(r.levelBonus)} income each) ·
      minimum term ${r.minDays} days (leaving earlier costs ${pct(r.exitFeeShare)} of the fee) · ${pct(r.feeTax)} of each fee is tax</p>
    <h4>Your brands</h4>
    ${d.brands.map(brand).join("") || "<p class='muted'>You have no brand.</p>"}
    ${d.missing.length ? missing(d.missing) : d.eligible.length ? `<form class="em-form" data-form="franchise/create">
      <select name="type" aria-label="Business type">${d.eligible.map((t: J) => `<option value="${esc(t.type)}">${esc(t.name)} (fee ${usd(t.feeBounds.min)}–${usd(t.feeBounds.max)})</option>`).join("")}</select>
      <input name="name" placeholder="Brand name" maxlength="32" required>
      <input name="royalty" type="number" min="${r.royaltyMin * 100}" max="${r.royaltyMax * 100}" step="0.5" value="${num(((r.royaltyMin + r.royaltyMax) / 2) * 100, 1)}" aria-label="Royalty %">%
      <input name="fee" type="number" step="100" value="${d.eligible[0].feeBounds.min}" aria-label="Licence fee">
      <button type="submit">Franchise it</button></form>` : "<p class='muted'>Run a business to franchise it.</p>"}
    <h4>Your branches</h4>
    <ul class="em-rows">${d.branches.map((b: J) => `<li><div><b>${esc(b.name)}</b> <small class="em-tag">${esc(b.brand)}</small>${b.active ? "" : ' <small class="em-tag bad">suspended</small>'}
        <small>by ${esc(b.owner)} · royalty ${pct(b.royalty, 1)} · paid ${usd(b.paid)} · bonus ${usd(b.bonus)}${b.arrears > 0 ? ` · <span class="em-miss">owes ${usd(b.arrears)}</span>` : ""}</small></div>
        <button type="button" class="ghost small" data-act="franchise/leave" data-business="${b.business}" data-confirm="Leave ${esc(b.brand)}?${b.exitFee > 0 ? ` It costs ${usd(b.exitFee)}.` : ""}">Leave${b.exitFee > 0 ? ` (${usd(b.exitFee)})` : ""}</button></li>`).join("") || "<li class='muted'>None.</li>"}</ul>
    <h4>Franchises to buy</h4>
    <ul class="em-rows">${d.offers.map(offer).join("") || "<li class='muted'>Nobody is franchising yet.</li>"}</ul>`;
}
