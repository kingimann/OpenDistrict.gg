// OpenWar's browser client: sign-in, the HUD, the property panel and its actions, search, menu views, and live
// updates from the event long-poll. All game rules run on the server; this file only shows its answers.
"use strict";

(() => {
  const $ = (id) => document.getElementById(id);
  const money = (n) => (n < 0 ? "-$" : "$") + Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-US");
  const sheetOffset = () => (window.innerWidth < 640 ? window.innerHeight * 0.25 : 0);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

  let me = null;            // the profile from /api/me, or null when looking around
  let openProperty = 0;     // the property shown in the panel
  let registering = false;

  // ---- toasts

  function toast(text, bad) {
    const t = document.createElement("div");
    t.className = "toast" + (bad ? " bad" : "");
    t.textContent = text;
    $("toasts").appendChild(t);
    setTimeout(() => t.remove(), 4200);
  }

  // ---- account

  function showPlayer(p) {
    me = p;
    $("stats").hidden = !p;
    $("btn-signin").hidden = !!p;
    if (!p) return;
    $("stat-cash").textContent = money(p.cash);
    $("stat-income").textContent = money(p.incomePerHour);
    $("stat-level").textContent = p.level;
  }

  async function loadMe() {
    if (!Api.signedIn) { showPlayer(null); return; }
    try { showPlayer(await Api.get("/api/me")); } catch (e) { showPlayer(null); }
  }

  function openAuth(register) {
    registering = register;
    $("auth-title").textContent = register ? "Join the family business" : "Welcome back";
    $("auth-submit").textContent = register ? "Create account" : "Sign in";
    $("auth-switch").textContent = register ? "I have an account" : "Create an account";
    $("auth-pass").autocomplete = register ? "new-password" : "current-password";
    $("auth-error").hidden = true;
    if (!$("auth").open) $("auth").showModal();
    $("auth-user").focus();
  }

  $("btn-signin").addEventListener("click", () => openAuth(false));
  $("auth-switch").addEventListener("click", () => openAuth(!registering));
  $("auth-cancel").addEventListener("click", () => $("auth").close());
  $("auth-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const body = { username: $("auth-user").value.trim(), password: $("auth-pass").value };
    $("auth-submit").disabled = true;
    try {
      const r = await Api.post(registering ? "/api/register" : "/api/login", body);
      Api.setToken(r.token);
      showPlayer(r.player);
      $("auth").close();
      $("auth-pass").value = "";
      toast(registering ? `Welcome, ${r.player.username}. You start with ${money(r.player.cash)}.` : `Welcome back, ${r.player.username}.`);
      GameMap.refresh();
      if (openProperty) showProperty(openProperty);
    } catch (err) {
      $("auth-error").textContent = err.message;
      $("auth-error").hidden = false;
    } finally {
      $("auth-submit").disabled = false;
    }
  });

  // ---- panel

  function openPanel(html) {
    $("panel-body").innerHTML = html;
    $("panel").hidden = false;
  }
  function closePanel() {
    $("panel").hidden = true;
    openProperty = 0;
    GameMap.select(0);
  }
  $("panel-close").addEventListener("click", closePanel);
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("auth").open) closePanel(); });

  function row(label, value) { return `<dt>${esc(label)}</dt><dd>${value}</dd>`; }

  function propertyHtml(p) {
    const title = p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || p.categoryLabel;
    const where = p.name ? [p.housenumber, p.street].filter(Boolean).join(" ") : "";
    const badge = p.mine ? `<span class="badge mine">Yours</span>`
      : p.owner ? `<span class="badge taken">Owned by ${esc(p.owner.username)}</span>`
      : `<span class="badge free">For sale</span>`;
    const net = p.incomePerHour - p.expensesPerHour;
    let actions = "";
    if (!me) {
      actions = `<button class="gold" data-act="signin">Sign in to buy</button>`;
    } else if (p.mine) {
      actions = (p.upgradeCost != null ? `<button class="gold" data-act="upgrade">Upgrade · ${money(p.upgradeCost)}</button>` : "")
        + `<button class="danger" data-act="sell">Sell</button>`;
    } else if (!p.owner) {
      const locked = me.level < p.minLevel;
      const poor = me.cash < p.value;
      actions = `<button class="gold" data-act="buy" ${locked || poor ? "disabled" : ""}>Buy · ${money(p.value)}</button>`
        + (locked ? `<p class="muted">Unlocks at level ${p.minLevel}.</p>` : poor ? `<p class="muted">Not enough cash.</p>` : "");
    }
    return `<h2>${esc(title)}</h2>
      <p class="sub">${esc(p.categoryLabel)} · ${esc(p.code)}${where ? " · " + esc(where) : ""}</p>
      ${badge}
      <dl class="kv">
        ${row("Value", money(p.value))}
        ${row("Income / hour", money(p.incomePerHour))}
        ${row("Expenses / hour", money(p.expensesPerHour))}
        ${row("Net / hour", `<span class="${net >= 0 ? "pos" : "neg"}">${money(net)}</span>`)}
        ${row("Floor area", Math.round(p.areaM2 * (p.levels || 1)).toLocaleString("en-US") + " m²")}
        ${row("Upgrade level", `${p.upgradeLevel} / ${p.maxUpgrade}`)}
        ${row("Condition", p.condition + "%")}
        ${row("Security", p.security)}
        ${row("Storage", Number(p.storage).toLocaleString("en-US"))}
        ${row("Required level", p.minLevel)}
      </dl>
      <div class="actions">${actions}</div>`;
  }

  async function showProperty(id) {
    openProperty = id;
    GameMap.select(id);
    try {
      const p = await Api.get(`/api/properties/${id}`);
      if (openProperty !== id) return;
      openPanel(propertyHtml(p));
    } catch (e) {
      toast(e.message, true);
    }
  }

  $("panel-body").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-act]");
    if (b) {
      const act = b.dataset.act;
      if (act === "signin") { openAuth(true); return; }
      if (act === "sell" && !confirm("Sell this property? You get back part of its value plus any unpaid income.")) return;
      b.disabled = true;
      try {
        const r = await Api.post(`/api/properties/${openProperty}/${act}`);
        showPlayer(r.player);
        openPanel(propertyHtml(r.property));
        GameMap.setOwner(r.property.id, r.property.owner ? r.property.owner.id : null, r.property.mine);
        toast(act === "buy" ? `Bought for ${money(r.amount)}.` : act === "sell" ? `Sold for ${money(r.amount)}.` : `Upgraded for ${money(r.amount)}.`);
      } catch (err) {
        toast(err.message, true);
        showProperty(openProperty);
      }
      return;
    }
    const li = e.target.closest("li[data-id]");
    if (li) {
      GameMap.flyTo(Number(li.dataset.lon), Number(li.dataset.lat), 18, sheetOffset());
      showProperty(Number(li.dataset.id));
    }
  });

  GameMap.on("select", (id) => { if (id) showProperty(id); else closePanel(); });

  // ---- menu views

  $("btn-menu").addEventListener("click", (e) => { e.stopPropagation(); $("menu").hidden = !$("menu").hidden; });
  document.addEventListener("click", (e) => { if (!$("menu").contains(e.target)) $("menu").hidden = true; });

  $("menu").addEventListener("click", async (e) => {
    const b = e.target.closest("button[data-view]");
    if (!b) return;
    $("menu").hidden = true;
    openProperty = 0;
    GameMap.select(0);
    try {
      switch (b.dataset.view) {
        case "properties": {
          const list = await Api.get("/api/my/properties");
          openPanel(`<h2>My properties</h2><p class="sub">${list.length} owned</p>` + (list.length === 0
            ? `<p class="muted">Nothing yet. Zoom into the map and tap a building that is for sale.</p>`
            : `<ul class="list">${list.map((p) => `<li class="clickable" data-id="${p.id}" data-lon="${p.lon}" data-lat="${p.lat}">
                <span>${esc(p.name || [p.housenumber, p.street].filter(Boolean).join(" ") || "P-" + p.id)}<br><small class="muted">${esc(p.category)} · level ${p.upgradeLevel}</small></span>
                <span class="num ${p.netPerHour >= 0 ? "pos" : "neg"}">${money(p.netPerHour)}/h</span></li>`).join("")}</ul>`));
          break;
        }
        case "ledger": {
          const list = await Api.get("/api/my/ledger");
          openPanel(`<h2>Transactions</h2><ul class="list">${list.map((l) => `<li>
              <span>${esc(l.kind.replace(/_/g, " "))}<br><small class="muted">${new Date(l.at).toLocaleString()}</small></span>
              <span class="num ${l.amount >= 0 ? "pos" : "neg"}">${money(l.amount)}<br><small class="muted">${money(l.balance)}</small></span></li>`).join("")}</ul>`);
          break;
        }
        case "leaderboard": {
          const list = await Api.get("/api/leaderboard");
          openPanel(`<h2>Leaderboard</h2><p class="sub">By net worth</p><ul class="list">${list.map((p, i) => `<li>
              <span>${i + 1}. ${esc(p.username)}<br><small class="muted">level ${p.level} · ${p.properties} properties</small></span>
              <span class="num">${money(p.netWorth)}</span></li>`).join("")}</ul>`);
          break;
        }
        case "profile": {
          const p = await Api.get("/api/me");
          showPlayer(p);
          openPanel(`<h2>${esc(p.username)}</h2><p class="sub">Level ${p.level}</p><dl class="kv">
              ${row("Cash", money(p.cash))}${row("Net worth", money(p.netWorth))}${row("Income / hour", money(p.incomePerHour))}
              ${row("Properties", p.properties)}${row("XP", p.xp)}${row("Reputation", p.reputation)}
              ${row("Protected until", p.protectedUntil ? new Date(p.protectedUntil).toLocaleString() : "—")}</dl>`);
          break;
        }
        case "signout":
          try { await Api.post("/api/logout"); } catch (_) { /* the token is dropped either way */ }
          Api.setToken("");
          showPlayer(null);
          closePanel();
          GameMap.refresh();
          toast("Signed out.");
          break;
      }
    } catch (err) {
      toast(err.message, true);
    }
  });

  // ---- search

  let searchTimer = 0, searchSeq = 0;
  $("search-input").addEventListener("input", () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 250);
  });
  $("search").addEventListener("submit", (e) => {
    e.preventDefault();
    const first = $("search-results").querySelector("li");
    if (first) first.click(); else runSearch();
  });

  async function runSearch() {
    const q = $("search-input").value.trim();
    const box = $("search-results");
    if (q.length < 2) { box.hidden = true; return; }
    const seq = ++searchSeq;
    try {
      const list = await Api.get(`/api/search?q=${encodeURIComponent(q)}`);
      if (seq !== searchSeq) return;
      box.innerHTML = list.length === 0 ? `<li class="muted">No matches</li>` : list.map((r) =>
        `<li data-kind="${esc(r.kind)}" data-id="${r.id}" data-lon="${r.lon}" data-lat="${r.lat}"><small>${esc(r.kind)}</small> ${esc(r.label)}</li>`).join("");
      box.hidden = false;
    } catch (e) {
      toast(e.message, true);
    }
  }

  $("search-results").addEventListener("click", (e) => {
    const li = e.target.closest("li[data-kind]");
    if (!li) return;
    $("search-results").hidden = true;
    GameMap.flyTo(Number(li.dataset.lon), Number(li.dataset.lat), li.dataset.kind === "property" ? 18 : 16,
      li.dataset.kind === "property" ? sheetOffset() : 0);
    if (li.dataset.kind === "property") showProperty(Number(li.dataset.id));
  });
  document.addEventListener("click", (e) => { if (!$("search").contains(e.target)) $("search-results").hidden = true; });

  // ---- map state

  GameMap.on("view", (v) => { $("zoom-hint").hidden = v.buildingsShown; });

  // ---- live updates: the server holds /api/events open until something happens (or 20 s pass)

  async function poll() {
    // Catch up on past events silently (they are already in what the map loaded), then apply new ones.
    let after = 0, live = false;
    for (;;) {
      try {
        const list = await Api.get(`/api/events?after=${after}`);
        if (!live) {
          if (list.length) after = list[list.length - 1].id;
          if (list.length < 200) live = true;
          continue;
        }
        let refreshMe = false;
        for (const ev of list) {
          after = Math.max(after, ev.id);
          if (ev.kind === "property.owner") {
            const owner = ev.payload.owner;
            GameMap.setOwner(ev.payload.id, owner, !!(me && owner === me.id));
            if (ev.payload.id === openProperty) showProperty(openProperty);
          } else if (ev.player) {
            refreshMe = true;
          }
        }
        if (refreshMe) loadMe();
      } catch (e) {
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
  }

  // ---- start

  async function start() {
    GameMap.start();
    try {
      const regions = await Api.get("/api/regions");
      const home = regions.find((r) => r.properties > 0) || regions[0];
      if (home) {
        const [w, s, e, n] = home.bbox;
        GameMap.fitBox(w, s, e, n);
      } else {
        toast("No region has been imported yet.", true);
      }
    } catch (e) {
      toast("The server is not reachable: " + e.message, true);
    }
    await loadMe();
    if (!me && !sessionStorage.getItem("openwar.seen")) {
      sessionStorage.setItem("openwar.seen", "1");
      openAuth(true);
    }
    setInterval(() => { if (me) loadMe(); }, 60000);
    poll();
  }

  start();
})();
