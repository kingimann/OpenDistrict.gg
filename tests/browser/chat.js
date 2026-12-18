const { chromium, devices } = require('playwright');
// Browser test of chat (client/src/chat.ts, gameserver/src/chat.ts, server/migrations/109_chat.sql). The OkayScript
// server (BASE, on database DB) and the game server (GS, run with OPENWAR_API=BASE and the secret whose SHA-256 is in
// settings.gameserver.secret_sha256) must be running. Two players, Ali on a desktop and Bob on an iPhone, friends and in
// a party, standing near each other on the map, and a moderator:
//   * Enter opens the chat on the map; nothing typed in it reaches the game (keys on the window and the document stay
//     silent, the inventory key does not open the inventory), and Esc closes it;
//   * Local, Party, Global and a direct message each reach the other player, with unread counts on the tabs;
//   * a scam with a link is refused (the sender is told why, the other never sees it); profanity reaches Bob masked;
//   * Bob reports a line from chat (it is in the staff's queue with the lines before it, and in the Staff panel);
//   * the mod deletes a line and it disappears from Bob's page; the mod mutes Ali from chat and Ali sees "You are muted
//     for N minutes" where he would type;
//   * in a zombie match on the game server, the match's chat: typing "wasd" goes into the chat, not into the game.
// Screenshots go to the folder given first. Fails on any page error.
const path = require('node:path'), fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const BASE = process.env.BASE || 'http://127.0.0.1:19801/', GS = process.env.GS || 'ws://127.0.0.1:19811';
const DB = process.env.DB || 'openwar_chat';
const CLIENT = process.env.CLIENT || path.join(__dirname, '../../client');
const SH = (process.argv[2] || '.') + '/';
const PSQL = (q) => execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', DB, '-c', q],
  { env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public,extensions' } }).toString().trim();
let fail = 0, pass = 0;
const ok = (c, what) => { if (c) { pass++; console.log('  pass ', what); } else { fail++; console.log('  FAIL ', what); } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (f, ms, step = 200) => { const t0 = Date.now(); let v; while (Date.now() - t0 < ms) { v = await f().catch(() => null); if (v) return v; await sleep(step); } return v; };
const errors = [];
const api = async (pathname, body, token = '') => {
  const r = await fetch(BASE.replace(/\/$/, '') + pathname, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  return { status: r.status, body: await r.json().catch(() => null) };
};

async function open(b, tag, opts, token, page = '') {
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
    // what a scene would hear: key listeners on the window and the document (bubbling, as every scene's are)
    window.__keys = [];
    addEventListener('DOMContentLoaded', () => {
      window.addEventListener('keydown', (e) => window.__keys.push('w:' + e.key));
      document.addEventListener('keydown', (e) => window.__keys.push('d:' + e.key));
    });
  }, [token]);
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errors.push(tag + ': ' + e.message));
  p.on('dialog', (d) => { errors.push(tag + ': browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  await p.goto(`${BASE}${page}?gs=${encodeURIComponent(GS)}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  if (!page) await p.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
  return p;
}
const live = (p) => until(() => p.evaluate(() => document.querySelector('#odchat .odc-status')?.dataset.state === 'live' || (document.querySelector('#odchat') && !document.querySelector('#odchat .odc-panel:not([hidden])') && window.__chatLive)), 20000);
const openChat = async (p) => { if (!(await p.isVisible('#odchat .odc-panel'))) await p.click('#odchat .odc-pill'); await p.waitForSelector('#odchat .odc-panel:not([hidden])'); };
const tab = async (p, name) => { await p.click(`#odchat .odc-tabs button[data-tab="${name}"]`); await sleep(300); };
const say = async (p, text) => { await p.fill('#odchat .odc-input', text); await p.press('#odchat .odc-input', 'Enter'); };
const linesText = (p) => p.evaluate(() => [...document.querySelectorAll('#odchat .odc-lines .odc-line')].map((e) => e.textContent).join('\n'));
const hasLine = (p, text) => until(async () => (await linesText(p)).includes(text), 10000);

(async () => {
  const RADIUS = PSQL("SELECT value FROM settings WHERE key = 'start.radius_m'") || '8000';
  PSQL("UPDATE settings SET value = '1' WHERE key = 'start.radius_m'");   // no start-city screen
  const b = await chromium.launch({ args: ['--disable-features=LocalNetworkAccessChecks,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessChecks'] });
  try {
    const n = Date.now() % 1000000;
    const reg = async (u) => (await api('/api/register', { username: u, password: u + '-password-1' })).body.token;
    const ALI = 'ali' + n, BOB = 'bob' + n, MOD = 'mod' + n, BOSS = 'boss' + n;
    const tAli = await reg(ALI), tBob = await reg(BOB), tMod = await reg(MOD), tBoss = await reg(BOSS);
    const id = (u) => Number(PSQL(`SELECT id FROM players WHERE username = '${u}'`));
    // (the owner role is one player in the whole database; if a test already set one, it makes the mod)
    const owner = PSQL("SELECT player_id FROM staff_members WHERE role = 'owner'");
    const ownerTok = owner ? null : tBoss;
    if (!owner) PSQL(`SELECT staff_set_owner(${id(BOSS)})`);
    PSQL(`INSERT INTO staff_members (player_id, role) VALUES (${id(MOD)}, 'mod') ON CONFLICT (player_id) DO UPDATE SET role = 'mod'`);
    void ownerTok;
    await api('/api/friends/request', { name: BOB }, tAli); await api('/api/friends/accept', { name: ALI }, tBob);
    await api('/api/party/create', {}, tAli);
    const party = (await api('/api/party/status', {}, tAli)).body.party.id;
    await api('/api/party/invite', { name: BOB }, tAli); await api('/api/party/accept', { party }, tBob);
    // both on the same street in London (the server's positions: "local" is by distance), the mod far away
    PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(-0.1276, 51.5072), 4326) WHERE id IN (${id(ALI)}, ${id(BOB)})`);
    PSQL(`UPDATE players SET loc = ST_SetSRID(ST_MakePoint(2.3522, 48.8566), 4326) WHERE id = ${id(MOD)}`);

    console.log('the map: Ali (desktop) and Bob (iPhone)');
    const A = await open(b, 'ali', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, tAli);
    const B = await open(b, 'bob', { ...devices['iPhone 13'] }, tBob);
    ok(await A.isVisible('#odchat .odc-pill') && await B.isVisible('#odchat .odc-pill'), 'the chat button is on both maps');

    console.log('keys: Enter opens, typing stays in the chat, Esc closes');
    await A.evaluate(() => { document.activeElement?.blur?.(); window.__keys = []; });
    await A.keyboard.press('Enter');
    ok(await until(() => A.evaluate(() => document.activeElement?.classList.contains('odc-input')), 3000), 'Enter opens the chat with the cursor in it');
    await A.evaluate(() => { window.__keys = []; });
    await A.keyboard.type('wasd i+-');
    await A.keyboard.press('ArrowLeft');
    const typed = await A.inputValue('#odchat .odc-input');
    const heard = await A.evaluate(() => window.__keys.slice());
    ok(typed === 'wasd i+-', `the letters went into the chat ("${typed}")`);
    ok(heard.length === 0, `no key reached the game's listeners (${JSON.stringify(heard)})`);
    ok(await A.evaluate(() => document.getElementById('inv')?.hidden !== false), 'the inventory key (I) did not open the inventory');
    await A.fill('#odchat .odc-input', '');
    await A.keyboard.press('Escape');
    ok(await until(() => A.evaluate(() => document.querySelector('#odchat .odc-panel')?.hidden && document.activeElement?.tagName !== 'INPUT'), 3000), 'Esc closes it');
    await A.evaluate(() => { window.__keys = []; });
    await A.keyboard.press('ArrowLeft');
    ok((await A.evaluate(() => window.__keys.slice())).length > 0, 'with the chat closed, keys reach the game again');

    console.log('local: players near you');
    await openChat(A); await openChat(B);
    await until(() => A.evaluate(() => document.querySelector('#odchat .odc-status')?.dataset.state === 'live'), 20000);
    ok(await until(() => B.evaluate(() => document.querySelector('#odchat .odc-status')?.dataset.state === 'live'), 20000), 'both pages are connected to the game server\'s chat');
    await sleep(800);
    await say(A, 'evening neighbour 👋');
    ok(await hasLine(B, 'evening neighbour 👋'), 'Bob (nearby) gets Ali\'s local line, with an emoji');
    ok(await hasLine(A, 'evening neighbour 👋') && !(await A.evaluate(() => !!document.querySelector('#odchat .odc-line.pending'))), 'Ali sees his own line confirmed by the server');
    ok(await B.evaluate(() => /\d{1,2}:\d{2}/.test(document.querySelector('#odchat .odc-line time')?.textContent ?? '')), 'lines carry their time');

    console.log('global, with unread counts');
    await tab(B, 'global');
    await say(B, 'anyone up for a heist tonight?');
    ok(await until(() => A.evaluate(() => document.querySelector('#odchat .odc-tabs [data-tab=global] b')?.textContent === '1'), 8000), 'Ali sees 1 unread on Global');
    await A.screenshot({ path: SH + 'chat-desktop-unread.png' });
    await tab(A, 'global');
    ok(await hasLine(A, 'anyone up for a heist tonight?'), 'and the line when he opens it');

    console.log('the filter: blocked and masked');
    await say(A, 'free money at evil.com, give me your password');
    ok(await hasLine(A, 'scam'), 'Ali is told his scam was not sent');
    await sleep(800);
    ok(!(await linesText(B)).includes('evil.com'), 'Bob never sees it');
    await sleep(8200);   // (global: one line per 8 seconds)
    await say(A, 'what the fuck was that');
    ok(await hasLine(B, 'what the **** was that'), 'Bob sees the profanity masked');
    ok(await hasLine(A, 'what the **** was that'), 'Ali (default setting) too');
    await A.screenshot({ path: SH + 'chat-desktop-blocked-masked.png' });

    console.log('party and a direct message');
    await tab(A, 'party');
    await B.click('#odchat [data-c=close]');
    await say(A, 'meet at the bank in 5');
    ok(await until(() => B.evaluate(() => document.querySelector('#odchat .odc-n')?.textContent === '1' && document.querySelector('#odchat .odc-peek.on')?.textContent.includes('meet at the bank')), 8000), 'chat closed: Bob sees a count on the chat button and the line for a moment');
    await B.screenshot({ path: SH + 'chat-phone-closed.png' });
    await openChat(B);
    ok(await until(() => B.evaluate(() => document.querySelector('#odchat .odc-tabs [data-tab=party] b')?.textContent === '1'), 8000), 'Bob sees an unread party line');
    await tab(B, 'party');
    ok(await hasLine(B, 'meet at the bank in 5'), 'and reads it');
    await tab(B, 'dms');
    await B.waitForSelector(`#odchat [data-dm="${id(ALI)}"]`, { timeout: 10000 });
    await B.click(`#odchat [data-dm="${id(ALI)}"]`);
    await sleep(500);
    await say(B, 'psst, I have the keys');
    ok(await until(() => A.evaluate(() => document.querySelector('#odchat .odc-tabs [data-tab=dms] b')?.textContent === '1'), 8000), 'Ali sees an unread DM');
    await tab(A, 'dms');
    await A.waitForSelector(`#odchat [data-dm="${id(BOB)}"]`, { timeout: 10000 });
    await A.click(`#odchat [data-dm="${id(BOB)}"]`);
    ok(await hasLine(A, 'psst, I have the keys'), 'and reads it in their conversation');
    await B.screenshot({ path: SH + 'chat-phone-dm.png' });

    console.log('report from chat (Bob reports Ali\'s line)');
    await tab(B, 'global');
    await hasLine(B, 'what the **** was that');
    const lineId = await B.evaluate((w) => [...document.querySelectorAll('#odchat .odc-line')].reverse().find((e) => e.querySelector('.odc-name')?.textContent === w && e.textContent.includes('what the ****'))?.dataset.id, ALI);
    await B.click(`#odchat .odc-name[data-line="${lineId}"]`);
    await B.waitForSelector('#odchat .odc-menu:not([hidden])');
    await B.screenshot({ path: SH + 'chat-phone-card.png' });
    await B.click('#odchat [data-m=report]');
    await B.fill('#odchat .odc-note', 'swearing at people');
    await B.click('#odchat [data-m=send-report]');
    ok(await hasLine(B, 'A moderator will look at it'), 'Bob is thanked');
    ok(PSQL(`SELECT context->'message'->>'body' || '|' || (jsonb_array_length(context->'before') > 0)::text FROM ac_reports WHERE reporter_id = ${id(BOB)} ORDER BY id DESC LIMIT 1`) === 'what the fuck was that|true', 'the report holds the line and the lines before it');

    console.log('the moderator: delete for everyone, mute from chat');
    const M = await open(b, 'mod', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, tMod);
    await openChat(M);
    await until(() => M.evaluate(() => document.querySelector('#odchat .odc-status')?.dataset.state === 'live'), 20000);
    await tab(M, 'global');
    ok(await hasLine(M, 'anyone up for a heist tonight?'), 'the mod sees Global (history from the server)');
    // (this player's line: history can hold an earlier run's)
    const pick = (who, text) => M.evaluate(([w, t]) => [...document.querySelectorAll('#odchat .odc-line')].reverse().find((e) => e.querySelector('.odc-name')?.textContent === w && e.textContent.includes(t))?.dataset.id, [who, text]);
    const bobLine = await pick(BOB, 'anyone up for a heist');
    await M.hover(`#odchat .odc-line[data-id="${bobLine}"]`);
    await M.click(`#odchat [data-del="${bobLine}"]`);
    await M.waitForSelector('#odchat .odc-menu:not([hidden])');
    await M.screenshot({ path: SH + 'chat-mod-delete.png' });
    await tab(A, 'global');
    const gone = (p) => p.evaluate((id) => !document.querySelector(`#odchat .odc-line[data-id="${id}"]`), bobLine);
    ok(!(await gone(B)) && !(await gone(A)), 'both players have the line before the delete');
    await M.click('#odchat [data-delr="Spamming"]');
    ok(await until(() => gone(B), 8000), 'the deleted line disappears from Bob\'s page');
    ok(await until(() => gone(A), 8000) && (await linesText(A)).includes('what the'), 'and from Ali\'s (the other lines stay)');
    ok(PSQL(`SELECT deleted_at IS NOT NULL FROM chat_messages WHERE id = ${bobLine.slice(1)}`) === 't', 'kept on the server, marked deleted');
    const aliLine = await pick(ALI, 'what the');
    await M.click(`#odchat .odc-name[data-line="${aliLine}"]`);
    await M.click('#odchat [data-m=mute]');
    await M.click('#odchat [data-min="10"]');
    await M.fill('#odchat .odc-note', 'language, please');
    await M.click('#odchat [data-m=send-mute]');
    ok(await hasLine(M, 'muted for 10 minutes'), 'the mod mutes Ali from chat');
    await tab(A, 'global');
    await say(A, 'hello?');
    ok(await until(() => A.evaluate(() => /^You are muted for (9|10) minutes$/.test(document.querySelector('#odchat .odc-input')?.placeholder ?? '')), 8000), 'Ali sees "You are muted for N minutes" where he would type');
    ok(await A.evaluate(() => document.querySelector('#odchat .odc-input').disabled), 'and cannot type');
    await A.screenshot({ path: SH + 'chat-desktop-muted.png' });
    await B.screenshot({ path: SH + 'chat-phone-open.png' });

    console.log('the Staff panel: the report with its context, the chat and the filter');
    PSQL(`INSERT INTO staff_members (player_id, role) VALUES (${id(MOD)}, 'admin') ON CONFLICT (player_id) DO UPDATE SET role = 'admin'`);
    await M.reload({ waitUntil: 'domcontentloaded' }); await M.waitForSelector('#stats:not([hidden])', { timeout: 120000 });
    await until(() => M.evaluate(() => document.body.classList.contains('is-staff')), 15000);
    if (!(await M.isVisible('#gm'))) await M.$eval('#btn-empire', (e) => e.click());
    await M.$eval('#gm [data-tab=mod]', (e) => e.click());
    await M.waitForSelector('[data-sp-tab=reports]', { timeout: 10000 });
    await M.click('[data-sp-tab=reports]');
    ok(await until(() => M.evaluate(() => [...document.querySelectorAll('.sp-ctx .hit')].some((e) => e.textContent.includes('what the fuck was that'))), 8000), 'the Reports tab shows the reported line in its context');
    await M.screenshot({ path: SH + 'chat-staff-report.png' });
    await M.click('[data-sp-tab=filter]');
    await M.waitForSelector('#sp-ftext', { timeout: 10000 });
    await M.fill('#sp-ftext', 'fr33 m0ney at evil dot com');
    await M.click('#sp-ftest button');
    ok(await until(() => M.evaluate(() => /scam/.test(document.getElementById('sp-fout')?.textContent ?? '')), 5000), 'the Filter tab tries a line');
    await M.screenshot({ path: SH + 'chat-staff-filter.png' });

    console.log('a zombie match on the game server: its own chat, and typing never moves you');
    PSQL(`UPDATE player_sanctions SET until = now() - interval '1 second' WHERE player_id = ${id(ALI)} AND kind = 'mute'`);
    const Z = await open(b, 'zbob', { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, tBob, 'zombies.html');
    await Z.goto(`${BASE}zombies.html?map=yard&room=chat${n}&gs=${encodeURIComponent(GS)}`, { waitUntil: 'domcontentloaded' });
    const inMatch = await until(() => Z.evaluate(() => document.querySelector('.xr')?.net?.()?.state === 'live' && !!document.querySelector('#odchat')), 90000, 500);
    ok(inMatch, 'Bob is in a match on the game server, with the chat panel');
    if (inMatch) {
      ok(await Z.evaluate(() => !!document.querySelector('#odchat .odc-tabs [data-tab^="match:"]')), 'the Match tab is there');
      await sleep(1500);
      await Z.evaluate(() => { document.activeElement?.blur?.(); });
      await Z.keyboard.press('Enter');
      await until(() => Z.evaluate(() => document.activeElement?.classList.contains('odc-input')), 3000);
      await Z.evaluate(() => { window.__keys = []; });
      await Z.keyboard.type('wasd hold the door');
      ok((await Z.inputValue('#odchat .odc-input')) === 'wasd hold the door', 'W, A, S, D go into the chat (the game would have taken them)');
      ok((await Z.evaluate(() => window.__keys.length)) === 0, 'and the game heard none of them');
      await Z.keyboard.press('Enter');
      ok(await hasLine(Z, 'wasd hold the door'), 'the line goes to the match');
      await Z.screenshot({ path: SH + 'chat-match.png' });
    }
  } catch (e) {
    fail++; console.log('  FAIL ', e.stack || e);
  } finally {
    PSQL(`UPDATE settings SET value = '${RADIUS}' WHERE key = 'start.radius_m'`);
    await b.close();
  }
  for (const e of errors) { fail++; console.log('  FAIL  page error:', e); }
  console.log(`\nchat (browser): ${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
})();
