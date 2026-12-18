const { chromium, devices } = require('playwright');
// Browser test of staff roles (server migration 104, client/src/staff.ts and staffpanel.ts). The OkayScript server
// (BASE, on database DB) must be running. A guest player (#auth-guest, on a phone) has no Staff panel, and dressing the
// page up as staff gets it nothing; a mod (desktop) finds the guest in the panel, mutes them with a reason (the guest
// is told "You are muted for N minutes"), then bans them with a reason, and the guest's page shows the ban screen with
// the end and the reason; the owner (a phone) sees the role management and the team; badges show next to staff names
// in the friends list, and a badge cannot be self-claimed (a name on the map gets one only when the id AND the name
// match the server's list). Screenshots go to the folder given first. Fails on any page error.
const path = require('node:path'), fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:19001/';
const DB = process.env.DB || 'openwar_staff';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const errors = [];
const api = async (pathname, body, token = '') => {
  const r = await fetch(BASE.replace(/\/$/, '') + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};
const visible = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); return !!e && getComputedStyle(e).display !== 'none' && !e.closest('[hidden]'); }, sel);
const menu = async (p, t) => {
  if (!(await p.isVisible('#gm'))) await p.$eval('#btn-empire', (e) => e.click());
  await p.$eval(`#gm [data-tab=${t}]`, (e) => e.click());
};

async function open(b, tag, opts, token = '') {
  const ctx = await b.newContext(opts);
  // page files from disk (the local API's per-address limit counts them; production serves them from GitHub Pages)
  await ctx.route((u) => u.href.startsWith(BASE) && !new URL(u.href).pathname.startsWith('/api/'), (r) => {
    let f = decodeURIComponent(new URL(r.request().url()).pathname); if (f.endsWith('/')) f += 'index.html';
    const file = path.join(CLIENT, f);
    return fs.existsSync(file) ? r.fulfill({ path: file }) : r.continue();
  });
  await ctx.addInitScript(([t]) => {
    (localStorage.setItem('ow.daily.shown', new Date().toISOString().slice(0, 10)), sessionStorage.setItem('ow.title.shown', '1'));
    if (t && !sessionStorage.getItem('seeded')) { localStorage.setItem('openwar.token', t); sessionStorage.setItem('seeded', '1'); }
  }, [token]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  p.on('dialog', (d) => { errors.push(tag + ': browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(BASE, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (!token) { await p.click('#auth-guest'); }
  await p.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
  return p;
}

(async () => {
  const RADIUS = PSQL("SELECT value FROM settings WHERE key = 'start.radius_m'") || '8000';
  PSQL("UPDATE settings SET value = '1' WHERE key = 'start.radius_m'");   // no start-city screen
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    const n = Date.now() % 1000000;
    const reg = async (u) => (await api('/api/register', { username: u, password: u + '-password-1' })).body.token;
    const OWN = 'boss' + n, MOD = 'mod' + n;
    const tOwn = await reg(OWN), tMod = await reg(MOD);
    const ownId = Number(PSQL(`SELECT id FROM players WHERE username = '${OWN}'`)), modId = Number(PSQL(`SELECT id FROM players WHERE username = '${MOD}'`));
    PSQL(`SELECT staff_set_owner(${ownId})`);
    ok((await api('/api/ac/staff/grant', { target: MOD, role: 'mod', reason: 'browser test' }, tOwn)).body?.ok, 'the owner makes a mod (API)');
    // friends, so the mod's friends list shows the owner (with the Owner badge)
    await api('/api/friends/request', { name: OWN }, tMod); await api('/api/friends/accept', { name: MOD }, tOwn);

    console.log('a guest player (phone): no staff panel');
    const P = await open(b, 'guest', { ...devices['iPhone 13'] });
    const tP = await P.evaluate(() => localStorage.getItem('openwar.token'));
    const meP = (await (await fetch(BASE + 'api/me', { headers: { Authorization: 'Bearer ' + tP } })).json());
    await menu(P, 'inventory');
    await P.waitForSelector('#gm:not([hidden])');
    ok(!(await visible(P, '#gm [data-tab=mod]')), 'a player does not see the Staff panel in the menu');
    // dressing the page up as staff: the panel asks the server, which says no
    await P.evaluate(() => document.body.classList.add('is-staff'));
    await P.$eval('#gm [data-tab=mod]', (e) => e.click());
    await P.waitForSelector('#staffpanel:not([hidden])');
    await sleep(600);
    const fake = await P.textContent('#staffpanel');
    ok(/Staff only/i.test(fake) && !(await P.$('#sp-q')), `a page that claims to be staff gets nothing ("${fake.trim().slice(0, 40)}")`);
    await P.evaluate(() => document.body.classList.remove('is-staff'));
    ok((await api('/api/ac/staff/act', { action: 'warn', target: OWN, reason: 'self claimed staff' }, tP)).status === 403, 'and its API calls are refused (403)');
    // a self-claimed badge: the page's own rules for names on the map (Realtime presence is self-reported)
    const claim = await P.evaluate(async ([ownId, own, mine]) => {
      const s = await import('./dist/staff.js');
      await s.refreshStaffList(true);
      return [s.roleOfClaim(ownId, own), s.roleOfClaim(ownId, mine), s.roleOfClaim(mine === own ? 0 : 999999999, own), s.badgeHtml(s.roleOfClaim(ownId, mine))];
    }, [ownId, OWN, meP.username]);
    ok(claim[0] === 'owner', 'the owner announcing their own id and name gets the Owner badge');
    ok(claim[1] === null && claim[3] === '', "another player announcing the owner's id with their own name gets no badge");
    ok(claim[2] === null, "announcing the owner's name with another id gets no badge either");
    await P.$eval('#gm-close', (e) => e.click());

    console.log('a mod (desktop): search, mute and ban with a reason');
    const M = await open(b, 'mod', { viewport: { width: 1280, height: 800 } }, tMod);
    await sleep(800);
    await menu(M, 'mod');
    await M.waitForSelector('#staffpanel .sp-tabs', { timeout: 15000 });
    ok(await visible(M, '#gm [data-tab=mod]'), 'the mod sees the Staff panel in the menu');
    ok(/You are\s*Mod/.test(await M.textContent('#staffpanel .sp-me')), 'the panel says they are a Mod (badge)');
    await M.fill('#sp-q', meP.username); await M.click('#sp-search button[type=submit]');
    await M.waitForSelector(`#staffpanel [data-sp-player="${meP.id}"]`, { timeout: 10000 });
    await M.screenshot({ path: SH + 'staff-search.png' });
    await M.click(`#staffpanel [data-sp-player="${meP.id}"]`);
    await M.waitForSelector('#staffpanel .sp-card');
    const btns = await M.$$eval('#staffpanel .sp-acts button', (l) => l.map((x) => x.textContent.trim()));
    ok(btns.includes('Mute…') && btns.includes('Ban…') && !btns.includes('Ban for good') && !btns.includes('Make admin'), `a mod's buttons: ${btns.join(', ')}`);
    await M.click('#staffpanel [data-sp-act=mute]');
    await M.waitForSelector('#sp-act[open]');
    await M.click('#sp-act #sp-go');   // no reason: refused in the form
    ok(await M.isVisible('#sp-act #sp-msg') && /reason/i.test(await M.textContent('#sp-act #sp-msg')), 'an action without a reason is not sent');
    await M.click('#sp-act [data-min="10"]'); await M.fill('#sp-min', '15');
    await M.fill('#sp-reason', 'Spamming the map chat');
    await M.screenshot({ path: SH + 'staff-mute-form.png' });
    await M.click('#sp-act #sp-go');
    await M.waitForFunction(() => /muted until/.test(document.querySelector('#staffpanel .sp-who')?.textContent ?? ''), null, { timeout: 10000 });
    ok(true, 'the card shows the mute');
    ok(PSQL(`SELECT kind || ':' || reason FROM player_sanctions WHERE player_id = ${meP.id} ORDER BY id DESC LIMIT 1`) === 'mute:Spamming the map chat', 'the mute is in force with its reason');
    await M.screenshot({ path: SH + 'staff-card-desktop.png' });

    // the guest is told (the status on its next read: here a reload)
    await P.reload({ waitUntil: 'domcontentloaded' }); await P.waitForSelector('#stats:not([hidden])', { timeout: 60000 });
    const told = await P.waitForFunction(() => [...document.querySelectorAll('#toasts *')].map((e) => e.textContent).join(' ').match(/You are muted for \d+ minutes?/)?.[0] ?? '', null, { timeout: 15000 }).then((h) => h.jsonValue()).catch(() => '');
    ok(/You are muted for 1[45] minutes/.test(told), `the muted player is told: "${told}"`);
    await sleep(1500);   // (the loading screen fades out first)
    await P.screenshot({ path: SH + 'staff-muted-phone.png' });

    await M.click('#staffpanel [data-sp-act=ban_temp]');
    await M.waitForSelector('#sp-act[open]');
    await M.fill('#sp-min', '20000');
    await M.fill('#sp-reason', 'Abusing other players');
    await M.click('#sp-act #sp-go');
    ok(/1 to 10080/.test(await M.textContent('#sp-act #sp-msg')), 'a mod cannot ban longer than 7 days (the form says so)');
    await M.fill('#sp-min', '120');
    await M.click('#sp-act #sp-go');
    await M.waitForFunction(() => /banned until/.test(document.querySelector('#staffpanel .sp-who')?.textContent ?? ''), null, { timeout: 10000 });
    ok(true, 'the card shows the ban');

    console.log('the banned guest sees why');
    await P.reload({ waitUntil: 'domcontentloaded' });
    await P.waitForSelector('#ban-screen:not([hidden])', { timeout: 30000 });
    const ban = await P.textContent('#ban-screen');
    ok(/You are banned until/.test(ban) && /Reason:\s*Abusing other players/.test(ban), `the ban screen: "${ban.replace(/\s+/g, ' ').trim().slice(0, 90)}"`);
    await P.screenshot({ path: SH + 'staff-banned-phone.png' });

    console.log('the log and the reports');
    await M.click('#staffpanel [data-sp-tab=log]');
    await M.waitForSelector('#staffpanel .sp-log');
    const log = await M.textContent('#staffpanel .sp-log');
    ok(/banned/.test(log) && /muted/.test(log) && /Abusing other players/.test(log), 'the staff log lists the mute and the ban with their reasons');
    await M.screenshot({ path: SH + 'staff-log.png' });

    console.log('badges in the friends list');
    await menu(M, 'friends');
    await M.waitForSelector('#social .sb-owner', { timeout: 15000 }).catch(() => null);
    ok(!!(await M.$('#social .sb-owner')), 'the owner has an Owner badge in the mod\'s friends list');
    await M.screenshot({ path: SH + 'staff-badge-friends.png' });

    console.log('the owner (phone): roles');
    const O = await open(b, 'owner', { ...devices['iPhone 13'] }, tOwn);
    await sleep(800);
    await menu(O, 'mod');
    await O.waitForSelector('#staffpanel .sp-tabs', { timeout: 15000 });
    await O.click('#staffpanel [data-sp-tab=team]');
    await O.waitForSelector('#staffpanel .sb-mod');
    const team = await O.textContent('#staffpanel');
    ok(team.includes(MOD) && /Owner/.test(team) && /staff.grant_admin/.test(team), 'the owner sees the team and what each role can do');
    await O.screenshot({ path: SH + 'staff-team-phone.png' });
    await O.click('#staffpanel [data-sp-tab=players]');
    await O.fill('#sp-q', MOD); await O.click('#sp-search button[type=submit]');
    await O.click(`#staffpanel [data-sp-player="${modId}"]`);
    await O.waitForSelector('#staffpanel [data-sp-grant=admin]');
    ok(await O.isVisible('#staffpanel [data-sp-revoke]'), 'the owner can make the mod an admin or remove them');
    await O.screenshot({ path: SH + 'staff-card-phone.png' });
    // and nobody, the owner included, can act on the owner
    await O.fill('#sp-q', OWN); await O.click('#sp-search button[type=submit]');
    await O.click(`#staffpanel [data-sp-player="${ownId}"]`);
    await O.waitForSelector('#staffpanel .sp-card');
    ok((await O.$$('#staffpanel .sp-acts button')).length === 0, 'no action buttons on the owner\'s own card');
  } catch (e) {
    fail++; console.log('  FAIL ', e.message);
  } finally {
    PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
    await b.close();
  }
  for (const e of errors) { fail++; console.log('  FAIL  page error:', e); }
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
