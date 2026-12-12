// Browser test of email sign-in (server migration 022). Supabase is stood in for: its Auth endpoints by a small fake
// here (sign-up, sign-in, reset), and its REST layer by calling the real SQL API (openwar.api_call) through psql with
// the claims Supabase would set after checking the Auth token. A new player signs up with email and a player name,
// signs in again in a fresh browser, a guest saves their progress with email, and a wrong password is refused in the
// game's own words. Fails on any page error or browser dialog.
const { chromium } = require('playwright');
const { execFileSync } = require('child_process');
const crypto = require('crypto');
const out = process.argv[2] || '.';
const BASE = 'http://127.0.0.1:18080';
const users = new Map();   // email -> {password, sub}
const q = (s) => "'" + String(s).replace(/'/g, "''") + "'";
function sqlApi(req, auth) {
  const sub = auth && auth.startsWith('Bearer fake.') ? auth.slice(12) : '';
  const claims = sub ? JSON.stringify({ role: 'authenticated', sub }) : JSON.stringify({ role: 'anon' });
  const b = JSON.parse(req);
  const sql = `SELECT set_config('request.jwt.claims', ${q(claims)}, false);
    SELECT api_call(${q(b.method)}, ${q(b.path)}, ${q(JSON.stringify(b.query || {}))}::jsonb, ${q(JSON.stringify(b.body || {}))}::jsonb, ${q(b.token || '')});`;
  const r = execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test'], {
    input: sql, env: { ...process.env, PGPASSWORD: process.env.CHECK_PASSWORD || 'openwar_dev', PGOPTIONS: '-c search_path=openwar,public' } }).toString().trim().split('\n');
  return r[r.length - 1];
}
async function page(b, vp) {
  const ctx = await b.newContext({ viewport: vp });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message));
  p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push(m.text()); });
  p.on('dialog', d => { errs.push('browser dialog: ' + d.message()); d.dismiss().catch(() => {}); });
  p.errs = errs;
  await p.route('**/config.json', r => r.fulfill({ json: { rpc: { url: BASE + '/rest/v1/rpc/openwar_api', key: 'sb_publishable_test' } } }));
  await p.route('**/rest/v1/rpc/openwar_api', r => r.fulfill({ contentType: 'application/json', body: sqlApi(r.request().postData(), r.request().headers()['authorization']) }));
  await p.route('**/rest/v1/rpc/openwar_tiles*', r => r.fulfill({ json: { tiles: [] } }));
  await p.route('**/auth/v1/**', async r => {
    const u = new URL(r.request().url()), body = JSON.parse(r.request().postData() || '{}');
    if (r.request().headers()['apikey'] !== 'sb_publishable_test') return r.fulfill({ status: 401, json: { message: 'no key' } });
    if (u.pathname.endsWith('/signup')) {
      if (users.has(body.email)) return r.fulfill({ status: 422, json: { error_code: 'user_already_exists', msg: 'User already registered' } });
      if (!u.searchParams.get('redirect_to')?.startsWith(BASE)) return r.fulfill({ status: 400, json: { msg: 'bad redirect' } });
      const sub = crypto.randomUUID(); users.set(body.email, { password: body.password, sub });
      return r.fulfill({ json: { access_token: 'fake.' + sub, user: { id: sub } } });
    }
    if (u.pathname.endsWith('/token')) {
      const x = users.get(body.email);
      if (!x || x.password !== body.password) return r.fulfill({ status: 400, json: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } });
      return r.fulfill({ json: { access_token: 'fake.' + x.sub } });
    }
    if (u.pathname.endsWith('/recover')) return r.fulfill({ json: {} });
    return r.fulfill({ status: 404, json: { msg: 'not here' } });
  });
  await p.goto(BASE + '/'); await p.waitForSelector('#auth[open]');
  return p;
}
const visible = (p, s) => p.$eval(s, (e) => !e.closest('[hidden]'));
(async () => {
  const b = await chromium.launch();
  const email = `boss${Date.now() % 100000}@example.test`, name = 'Boss' + Date.now() % 100000;
  const p = await page(b, { width: 1280, height: 800 });
  console.log('first visit: email field', await visible(p, '#auth-email'), '| player name field', await visible(p, '#auth-user'), '|', (await p.textContent('#auth-user-label')).trim());
  await p.fill('#auth-email', email); await p.fill('#auth-user', name); await p.fill('#auth-pass', 'boss-password-1');
  await p.screenshot({ path: `${out}/email-1-signup.png` });
  await p.click('#auth-submit'); await p.waitForSelector('#auth', { state: 'hidden' });
  await p.waitForFunction((n) => document.getElementById('toasts').textContent.includes('Welcome, ' + n), name);
  console.log('signed up:', (await p.textContent('#toasts')).match(/Welcome, [^.]*\./)[0]);
  const id = execFileSync('psql', ['-qtA', '-h', '127.0.0.1', '-U', 'openwar', 'openwar_test', '-c', `SELECT auth_user IS NOT NULL FROM openwar.players WHERE username = '${name}'`], { env: { ...process.env, PGPASSWORD: 'openwar_dev' } }).toString().trim();
  console.log('player tied to the Auth user:', id);
  // another browser: sign in with the email (wrong password first)
  const p2 = await page(b, { width: 390, height: 844 });
  await p2.click('#auth-switch');   // the first visit opens "create an account"; switch to sign in
  console.log('sign in: player name field shown', await visible(p2, '#auth-user'), '| forgot password', await visible(p2, '#auth-forgot'));
  await p2.fill('#auth-email', email); await p2.fill('#auth-pass', 'wrong-password-1'); await p2.click('#auth-submit');
  await p2.waitForSelector('#auth-error:not([hidden])'); console.log('wrong password:', (await p2.textContent('#auth-error')).trim());
  await p2.click('#auth-forgot'); await p2.waitForSelector('#auth-note:not([hidden])'); console.log('reset:', (await p2.textContent('#auth-note')).trim());
  await p2.fill('#auth-pass', 'boss-password-1'); await p2.click('#auth-submit');
  await p2.waitForSelector('#auth', { state: 'hidden' });
  await p2.waitForFunction((n) => document.getElementById('toasts').textContent.includes('Welcome back, ' + n), name);
  console.log('phone sign-in:', (await p2.textContent('#toasts')).match(/Welcome back, [^.]*\./)[0]);
  await p2.screenshot({ path: `${out}/email-2-phone-signed-in.png` });
  // a guest saves with email
  const p3 = await page(b, { width: 1280, height: 800 });
  await p3.click('#auth-guest'); await p3.waitForSelector('#auth', { state: 'hidden' });
  const guest = (await p3.textContent('#toasts')).match(/playing as (Guest-\d+)/)[1];
  await p3.click('#btn-save'); await p3.waitForSelector('#auth[open]');
  console.log('save dialog:', (await p3.textContent('#auth-title')).trim(), '| email', await visible(p3, '#auth-email'), '| name', await visible(p3, '#auth-user'));
  await p3.fill('#auth-email', 'saved' + email); await p3.fill('#auth-user', 'Saved' + name.slice(4)); await p3.fill('#auth-pass', 'saved-password-1');
  await p3.screenshot({ path: `${out}/email-3-save.png` });
  await p3.click('#auth-submit'); await p3.waitForSelector('#auth', { state: 'hidden' });
  await p3.waitForFunction(() => document.getElementById('toasts').textContent.includes('Saved. You are now'));
  console.log(guest, '->', (await p3.textContent('#toasts')).match(/Saved\. You are now [^;]*/)[0]);
  // the player-name way is still there
  const p4 = await page(b, { width: 1280, height: 800 });
  await p4.click('#auth-mode');
  console.log('player name mode: email field', await visible(p4, '#auth-email'), '|', (await p4.textContent('#auth-user-label')).trim(), '|', (await p4.textContent('#auth-mode')).trim());
  const errs = [...p.errs, ...p2.errs, ...p3.errs, ...p4.errs];
  console.log('errors', JSON.stringify(errs));
  if (errs.length) throw new Error('page errors: ' + errs.join('; '));
  await b.close();
})().catch(e => { console.error(e); process.exit(1); });
