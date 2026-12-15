// The diplomacy tab of the empire screen (server: migration 050, /api/empire/alliances): pacts between organisations
// (alliances, non-aggression pacts, trade agreements), offers in and out, trust, rivals and joint wars, and the
// diplomacy log. Every rule is the server's; buttons use empire.ts's generic data-act / data-form handlers, which POST
// to /api/empire/<path>.
/* eslint-disable @typescript-eslint/no-explicit-any */
type J = any;

const esc = (s: unknown): string => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const pct = (n: number): string => `${Math.round(n * 100)}%`;
const num = (n: number): string => (Math.round(Number(n) * 10) / 10).toLocaleString();
const ago = (iso: string): string => {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (s >= 86400) return `${Math.floor(s / 86400)}d ago`;
  if (s >= 3600) return `${Math.floor(s / 3600)}h ago`;
  if (s >= 60) return `${Math.floor(s / 60)}m ago`;
  return "just now";
};
const left = (iso: string | null | undefined): string => {
  if (!iso) return "";
  const s = Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)}h` : `${Math.ceil(s / 60)}m`;
};
const KIND: Record<string, string> = { alliance: "Alliance", nap: "Non-aggression", trade: "Trade" };
const tag = (o: J): string => `[${esc(o.tag)}] ${esc(o.name)}`;
const trust = (t: number | null | undefined): string => {
  const v = Number(t ?? 0);
  return `<span class="em-tag ${v > 0 ? "good" : v < 0 ? "bad" : ""}" title="Trust">trust ${v > 0 ? "+" : ""}${num(v)}</span>`;
};

export function alliancesHtml(d: J): string {
  if (!d.org) {
    return `<p class="muted">Diplomacy is between organisations. Found or join one on the Turf tab, then sign alliances,
      non-aggression pacts and trade agreements with others here.</p>`;
  }
  const e = d.effects;
  const c = d.counts || {};
  const neg = d.canNegotiate;
  const brk = d.canBreak;
  const pacts: J[] = d.pacts;
  const offerRow = (p: J, mine: boolean): string => `<li data-pact="${p.id}"><div><b>${KIND[p.kind]} · ${tag(p.other)}</b>
      <small>${mine ? "you offered" : `offered by ${esc(p.by ?? "them")}`} · runs out in ${left(p.expiresAt)}${p.message ? ` · “${esc(p.message)}”` : ""}</small></div>
      ${neg ? (mine ? `<button type="button" class="ghost" data-act="alliances/withdraw" data-pact="${p.id}">Withdraw</button>`
        : `<div class="em-btns"><button type="button" data-act="alliances/accept" data-pact="${p.id}">Accept</button>
           <button type="button" class="ghost" data-act="alliances/decline" data-pact="${p.id}">Decline</button></div>`) : ""}</li>`;
  return `
    <section class="em-card em-diplo"><b>${tag(d.org)}</b><small>You are ${esc(d.org.role)}${neg ? "" : " · only the leader and officers negotiate"}</small>
      <small>Allies ${c.allies ?? 0}/${d.limits.alliance} · Non-aggression ${c.naps ?? 0}/${d.limits.nap} · Trade ${c.trade ?? 0}/${d.limits.trade} · Rivals ${c.rivals ?? 0}/${d.limits.rivals}</small></section>
    <p class="muted">Allies cannot take each other's turf${e.allyAreaGain > 0 ? ` (only ${pct(e.allyAreaGain)} of influence counts)` : ""} and share ${pct(e.sharedBonus)} of the territory bonus where the other holds the area.
      Under a non-aggression pact only ${pct(e.napAreaGain)} of influence counts on the partner's turf, and it costs trust.
      Trade agreements give ${pct(e.tradeFeeCut)} of the market fee back on trades between members. Breaking a pact costs trust and blocks new pacts for ${num(e.cooldownHours)} h.
      Rivals' turf: +${pct(e.rivalGain)} influence, +${pct(e.jointWarGain)} more in a joint war with an ally.</p>
    <h4>Pacts</h4>
    <ul class="em-rows" id="em-pacts">${pacts.map((p) => `<li data-pact="${p.id}"><div><b>${KIND[p.kind]} · ${tag(p.other)}</b>
        <small>since ${p.since ? ago(p.since) : "-"} · ${p.other.members} member${p.other.members === 1 ? "" : "s"}</small></div>${trust(p.trust)}
        ${brk ? `<button type="button" class="ghost" data-act="alliances/break" data-pact="${p.id}" data-confirm="Break the ${esc(p.label)} with [${esc(p.other.tag)}]? It costs trust and blocks new pacts for a while.">Break</button>` : ""}</li>`).join("")
      || "<li class='muted'>No pacts yet.</li>"}</ul>
    ${d.incoming.length ? `<h4>Offers to you</h4><ul class="em-rows" id="em-incoming">${d.incoming.map((p: J) => offerRow(p, false)).join("")}</ul>` : ""}
    ${d.outgoing.length ? `<h4>Your offers</h4><ul class="em-rows" id="em-outgoing">${d.outgoing.map((p: J) => offerRow(p, true)).join("")}</ul>` : ""}
    ${neg ? `<form class="em-form" data-form="alliances/propose"><input name="tag" placeholder="Org tag" maxlength="30" style="width:90px">
        <select name="kind"><option value="alliance">Alliance</option><option value="nap">Non-aggression</option><option value="trade">Trade</option></select>
        <input name="message" placeholder="Message (optional)" maxlength="200"><button type="submit">Offer</button></form>` : ""}
    <h4>Organisations</h4>
    <ul class="em-rows" id="em-orgs">${(d.orgs as J[]).map((o) => `<li><div><b>${tag(o)}</b><small>${o.members} member${o.members === 1 ? "" : "s"}${o.pacts.length ? ` · ${o.pacts.map((k: string) => KIND[k]).join(", ")}` : ""}${o.rival ? " · your rival" : ""}${o.rivalsUs ? " · calls you rival" : ""}${o.cooldownUntil ? ` · cooldown ${left(o.cooldownUntil)}` : ""}</small></div>
        ${trust(o.trust)}
        ${brk ? (o.rival ? `<button type="button" class="ghost small" data-act="alliances/unrival" data-org="${o.id}">Drop rivalry</button>`
          : o.pacts.includes("alliance") || o.pacts.includes("nap") ? "" : `<button type="button" class="ghost small" data-act="alliances/rival" data-org="${o.id}" data-confirm="Name [${esc(o.tag)}] your rival?">Rival</button>`) : ""}</li>`).join("")
      || "<li class='muted'>No other organisations yet.</li>"}</ul>
    ${d.rivals.length ? `<h4>Rivals</h4><ul class="em-rows">${d.rivals.map((r: J) => `<li><div><b>${tag(r)}</b><small>${r.joint.length ? `joint war with ${(r.joint as string[]).map(esc).join(", ")}` : "on your own"}</small></div></li>`).join("")}</ul>` : ""}
    ${d.allyAreas.length ? `<h4>Allied turf</h4><p class="muted">${d.allyAreas.map((a: J) => `${esc(a.area)} (${esc(a.holder)})`).join(" · ")}</p>` : ""}
    <h4>Diplomacy log</h4>
    <ul class="em-rows em-log" id="em-diplolog">${(d.log as J[]).map((l) => `<li><div><small>${esc(l.text)}</small></div><small>${ago(l.at)}</small></li>`).join("") || "<li class='muted'>Nothing yet.</li>"}</ul>`;
}
