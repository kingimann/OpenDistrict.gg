const { chromium } = require('playwright');
// Browser test of the casino (casino.html): two guests on the floor (a live room stood in by a small relay in the test),
// walking with WASD, a blackjack hand while the other guest watches it, a roulette spin, the Atrium table, the elevator
// to all three floors, and a look from the inventory's Style shown on the floor and at a table. Needs the server on
// :18080 (BASE= to change); screenshots go to the folder given as the first argument. Fails on any page error.
const topics = new Map();   // topic -> Map(key -> {ws, meta})
function send(ws, topic, event, payload, ref = null) { try { ws.send(JSON.stringify({ topic, event, payload, ref })); } catch {} }
function all(topic) { if (!topics.has(topic)) topics.set(topic, new Map()); return topics.get(topic); }
async function useRelay(ctx) {
  await ctx.route('**/config.json', (r) => r.fulfill({ json: { realtime: { url: 'ws://relay.test/socket', key: 'test' } } }));
  await ctx.routeWebSocket('ws://relay.test/**', (ws) => {
    const mine = new Map();   // topic -> key
    ws.onMessage((raw) => {
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      const { topic, event, payload, ref } = m;
      if (event === 'heartbeat') { send(ws, 'phoenix', 'phx_reply', { status: 'ok', response: {} }, ref); return; }
      if (event === 'phx_join') {
        const key = payload?.config?.presence?.key || String(Math.random());
        mine.set(topic, key);
        send(ws, topic, 'phx_reply', { status: 'ok', response: {} }, ref);
        const state = {}; for (const [k, v] of all(topic)) if (v.meta) state[k] = { metas: [v.meta] };
        all(topic).set(key, { ws, meta: null });
        send(ws, topic, 'presence_state', state);
        return;
      }
      const key = mine.get(topic); if (!key) return;
      if (event === 'presence' && payload?.event === 'track') {
        const entry = all(topic).get(key); if (entry) entry.meta = payload.payload;
        for (const [, v] of all(topic)) send(v.ws, topic, 'presence_diff', { joins: { [key]: { metas: [payload.payload] } }, leaves: {} });
      } else if (event === 'broadcast') {
        for (const [k, v] of all(topic)) if (k !== key) send(v.ws, topic, 'broadcast', payload);
      } else if (event === 'phx_leave') leave(topic, key);
    });
    const leave = (topic, key) => {
      const e = all(topic).get(key); if (!e) return; all(topic).delete(key); mine.delete(topic);
      for (const [, v] of all(topic)) send(v.ws, topic, 'presence_diff', { joins: {}, leaves: { [key]: { metas: [e.meta || {}] } } });
    };
    ws.onClose(() => { for (const [t, k] of [...mine]) leave(t, k); });
  });
}
const BASE=process.env.BASE||'http://127.0.0.1:18080/', SH=(process.argv[2]||'.')+'/';
const errors=[];
const sleep=(ms)=>new Promise(r=>setTimeout(r,ms));
async function guest(b,tag){
  const ctx=await b.newContext({viewport:{width:1280,height:800},deviceScaleFactor:1});
  await useRelay(ctx);
  const p=await ctx.newPage();
  p.on('pageerror',e=>errors.push(tag+': '+e.message));
  p.on('dialog',d=>{errors.push(tag+': dialog '+d.message());d.dismiss();});
  p.on('console',m=>{if(m.type()==='error'&&!/Failed to load resource/.test(m.text()))errors.push(tag+' console: '+m.text())});
  await p.goto(BASE,{waitUntil:'domcontentloaded',timeout:150000}); await p.click('#auth-guest'); await p.waitForSelector('#stats:not([hidden])',{timeout:150000});
  await p.goto(BASE+'casino.html',{waitUntil:'domcontentloaded',timeout:150000}); await p.waitForSelector('.cf-boot[hidden]',{state:'attached',timeout:150000}); await sleep(900);
  return p;
}
const prompt=(p)=>p.evaluate(()=>{const b=document.querySelector('.cf-prompt');return b&&!b.hidden?b.textContent.replace(/\s+/g,' '):''});
async function walk(p,keys,re,max=5000){
  for(const k of keys)await p.keyboard.down(k);
  const t0=Date.now(); let got='';
  while(Date.now()-t0<max){await sleep(40);got=await prompt(p);if(re.test(got))break;}
  for(const k of keys)await p.keyboard.up(k);
  await sleep(250); got=await prompt(p);
  if(!re.test(got))throw new Error(`walk ${keys} wanted ${re}, prompt "${got}"`);
  return got;
}
const shot=(p,n)=>p.screenshot({path:SH+n+'.png'});
const floorName=(p)=>p.evaluate(()=>document.querySelector('.cf-floor b')?.textContent||'');
async function backToFloor(p){
  await p.keyboard.press('Escape');
  await p.waitForFunction(()=>!document.getElementById('cf').hidden,null,{timeout:15000}); await sleep(900);
}
(async()=>{
  const b=await chromium.launch();
  const A=await guest(b,'A');
  await shot(A,'01-floor-A');
  console.log('vitals visible on floor:',await A.isVisible('#vitals'));
  console.log('no zoom/bag/directory/floor buttons:',await A.evaluate(()=>!document.querySelector('[data-cf=zoom],[data-cf=bag],[data-cf=guide],[data-cf=floors],[data-cf=zin],[data-cf=zout]')));
  await sleep(12000);   // (the test server's 8 workers: let the first page's keep-alive connections lapse)
  const B=await guest(b,'B');
  // click on the floor does not walk
  const before=await A.screenshot();
  await A.mouse.click(300,600); await sleep(900);
  console.log('tap on empty floor: prompt',JSON.stringify(await prompt(A)));
  // Z does nothing, the wheel zooms
  await A.keyboard.press('z'); await sleep(300);
  await A.mouse.move(640,400); await A.mouse.wheel(0,-600); await sleep(700); await shot(A,'02-wheel-zoom-in');
  await A.mouse.wheel(0,1200); await sleep(700); await shot(A,'03-wheel-zoom-out'); await A.mouse.wheel(0,-600); await sleep(500);
  // A walks with WASD; B watches the floor
  await shot(B,'04-B-sees-A-before');
  console.log('A walk to blackjack:',await walk(A,['a','w'],/Sit down.*Corner|Blackjack|Corner/));
  await sleep(600); await shot(B,'05-B-sees-A-moved'); await shot(A,'06-A-at-blackjack');
  // talk to the house: press E near a guest
  // sit at blackjack
  await A.keyboard.press('e');
  await A.waitForSelector('#cs-bar',{timeout:20000}); await sleep(1500); await shot(A,'07-A-blackjack-seated');
  // B sees A seated on the floor; then B walks up and watches the live hand (V)
  await sleep(3000); await shot(B,'08-B-sees-A-seated');
  console.log('B walk to blackjack:',await walk(B,['a','w'],/Corner/));
  const watchShown=await B.isVisible('.cf-watch'); console.log('watch button near table:',watchShown);
  await B.keyboard.press('v');
  await B.waitForSelector('#cs-bar',{timeout:20000}); await sleep(1500);
  console.log('B bar:',(await B.textContent('#cs-bar')).replace(/\s+/g,' ').slice(0,80));
  // A bets and plays a hand
  for(let i=0;i<20&&!(await A.$('#cs-bar [data-a=bet]:not([disabled])'));i++){await A.click('#cs-bar [data-chip="25"]:not([disabled])',{timeout:5000}).catch(()=>{});await sleep(500);}
  console.log('A bar before bet:',(await A.textContent('#cs-bar')).replace(/\s+/g,' ').slice(0,90));
  await A.click('#cs-bar [data-a=bet]:not([disabled])',{timeout:10000});
  console.log('A placed a bet');
  let played=false, played0=false;
  for(let i=0;i<120&&!played;i++){
    await sleep(500);
    const st=await A.$('#cs-bar [data-a=stand]:not([disabled])');
    if(st){if(!played0){played0=true;await shot(A,'09-A-hand-in-play');await shot(B,'10-B-watching-live-hand');} played=await A.click('#cs-bar [data-a=stand]:not([disabled])',{timeout:2000}).then(()=>true,()=>false);}
  }
  console.log('A stood on a hand:',played);
  await sleep(6000); await shot(A,'11-A-hand-result'); await shot(B,'12-B-watching-result');
  console.log('A msg:',(await A.textContent('#cs-msg').catch(()=>'')).trim());
  await backToFloor(B); await shot(B,'12b-B-back-on-floor'); await B.context().close(); await backToFloor(A); await shot(A,'13-A-back-on-floor');
  // roulette: walk there from where A stands
  await A.reload({waitUntil:'domcontentloaded',timeout:150000}); await A.waitForSelector('.cf-boot[hidden]',{state:'attached',timeout:150000}); await sleep(900);
  console.log('A walk to roulette:',await walk(A,['s'],/Roulette/));
  await A.keyboard.press('e');
  await A.waitForSelector('#rl-bar [data-chip]',{timeout:60000}); await sleep(2500); await shot(A,'14-A-roulette');
  let placed=false;
  for(const [x,y] of [[798,467],[847,347],[700,427]]){await A.mouse.click(x,y);await sleep(400);if(await A.$('#rl-bar [data-a=spin]:not([disabled])')){placed=true;break;}}
  console.log('roulette bet placed:',placed);
  if(placed){
    await A.click('#rl-bar [data-a=spin]:not([disabled])'); console.log('rl bar:',(await A.textContent('#rl-bar')).replace(/\s+/g,' ').slice(0,80));
    // the shared wheel spins when its betting time runs out: wait for the launch, then follow the ball
    await A.waitForFunction(()=>/spinning|No more bets|launch/i.test(document.getElementById('rl-bar')?.textContent||'')||document.querySelector('.rl-banner.on'),null,{timeout:60000}).catch(()=>{});
    for(const [ms,n] of [[600,'15-roulette-launch'],[1800,'16-roulette-ball-follow'],[1800,'17-roulette-ball-follow-2'],[1800,'17b-roulette-ball-follow-3'],[7000,'18-roulette-result']]){await sleep(ms);await shot(A,n);}
  }
  await backToFloor(A);
  // a table from the owner's extra tables (bj:4, Atrium, second row of the Grand Hall)
  await A.reload({waitUntil:'domcontentloaded',timeout:150000}); await A.waitForSelector('.cf-boot[hidden]',{state:'attached',timeout:90000}); await sleep(900);
  const atrium=await walk(A,['s','a'],/Atrium/,9000).catch(()=>null);   // (only with the extra tables, ids 4-6)
  console.log('A walk to Atrium:',atrium??'no Atrium table here (a six-table database)');
  if(atrium){
    await shot(A,'18b-floor-atrium-row');
    await A.keyboard.press('e'); await A.waitForSelector('#cs-bar [data-chip]',{timeout:30000}); await sleep(2500);
    console.log('Atrium header:',(await A.textContent('.cs-top h1')).replace(/\s+/g,' '));
    await shot(A,'18c-atrium-seated');
    await backToFloor(A);
  }
  // the elevator: only by walking up to it; all three floors
  await A.reload({waitUntil:'domcontentloaded',timeout:150000}); await A.waitForSelector('.cf-boot[hidden]',{state:'attached',timeout:150000}); await sleep(900);
  for(const [to,label] of [[1,'Sapphire'],[2,'Crown'],[0,'Grand']]){
    let pr=await prompt(A);
    if(!/Elevator/.test(pr)) pr=await walk(A,['d','w'],/Elevator/).catch(async()=>walk(A,['w'],/Elevator/));
    await A.keyboard.press('e'); await A.waitForSelector('.cf-veil:not([hidden])');
    await shot(A,`19-lift-panel-${label}`);
    await A.click(`.cf-opts button:nth-child(${to+1})`);
    await sleep(1400); await shot(A,`20-lift-ride-to-${label}`);
    await A.waitForFunction((l)=>document.querySelector('.cf-floor b')?.textContent.includes(l),label,{timeout:15000});
    await sleep(2600); await shot(A,`21-floor-${label}`);
    console.log('arrived on',await floorName(A));
    // walk a little on each floor
    await A.keyboard.down('s'); await sleep(500); await A.keyboard.up('s'); await sleep(300); await shot(A,`22-walk-${label}`);
    await A.keyboard.down('w'); await sleep(600); await A.keyboard.up('w'); await sleep(300);
  }
  // the inventory's Style: preview a look
  await A.keyboard.press('i'); await A.waitForSelector('#inv:not([hidden])'); await sleep(500);
  await A.click('#inv-style'); await A.waitForSelector('.inv-looks-grid button',{timeout:15000});
  await A.selectOption('select[data-looks-cat]','Casino'); await sleep(300);
  await A.click('.inv-looks-grid button:has-text("Velvet Rope")'); await sleep(1500);
  await shot(A,'23-style-looks-preview');
  console.log('looks listed:',await A.$$eval('select[data-looks-cat] option',o=>o.length),'collections');
  await A.keyboard.press('i'); await sleep(600);
  if(await A.isVisible('#inv'))await A.click('#inv-close');
  await sleep(4000); await shot(A,'24-floor-in-look');
  await A.reload({waitUntil:'domcontentloaded',timeout:150000}); await A.waitForSelector('.cf-boot[hidden]',{state:'attached',timeout:150000}); await sleep(3000);
  await shot(A,'24b-floor-in-look-after-reload');
  console.log('A walk to blackjack in the look:',await walk(A,['a','w'],/Corner/,7000).catch(e=>e.message));
  await A.keyboard.press('e'); await A.waitForSelector('#cs-bar',{timeout:20000}); await sleep(3500); await shot(A,'25-table-in-look');
  await backToFloor(A);
  console.log('ERRORS',errors.length?errors:'none'); if(errors.length)process.exitCode=1;
  await b.close();
})().catch(async e=>{console.error('FAIL',e);console.log('ERRORS',errors);process.exit(1);});
