#!/usr/bin/env node
// Empire content tool: validates content/empire/*.json and writes server/migrations/048_empire_content.sql.
//   node tools/content.mjs            validate and write the migration
//   node tools/content.mjs --check    validate only (exit 1 on errors)
// Balancing numbers live in the JSON files; the generated SQL upserts them, so the migration can be re-run and a
// changed file can be loaded again (paste the SQL, or run it through the admin tools) without touching player data.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dir = join(root, 'content', 'empire');
const load = (f) => JSON.parse(readFileSync(join(dir, f), 'utf8'));

const goods = load('goods.json');
const roles = load('staff_roles.json');
const veh = load('vehicles.json');
const acts = load('activities.json');
const biz = load('businesses.json');
const prog = load('progression.json');
const world = load('world.json');
const daily = load('daily.json');

const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);

// --- vocabularies ---------------------------------------------------------------------------------------------
const STATS = ['strength', 'defense', 'speed', 'stamina', 'dexterity', 'endurance', 'intelligence', 'charisma', 'awareness',
    'luck', 'leadership', 'business', 'driving', 'negotiation', 'stealth', 'construction', 'logistics'];
const VENUES = ['food', 'shop', 'bank', 'gas', 'garage', 'hospital', 'police', 'pawn', 'jobs', 'phone', 'cars', 'chop', 'black',
    'gym', 'boxing', 'track', 'library', 'university', 'social', 'school', 'bikes'];
const CATEGORIES = ['house', 'vacant', 'retail', 'apartment', 'restaurant', 'warehouse', 'office', 'factory', 'hotel', 'nightclub',
    'complex', 'casino'];
const MECHANICS = ['cash', 'crime', 'produce', 'launder', 'influence', 'recruit', 'scout', 'heist', 'smuggle'];
const VEHICLE_CLASSES = ['bike', 'car', 'van', 'truck', 'semi', 'sports', 'armored'];
// modifier keys the server reads (emp_mod / stat_mods); 'activity.success.<category>' is open-ended
const MOD_KEYS = new Set(['activity.energy', 'activity.finds', 'activity.heat', 'activity.reward', 'activity.speed', 'activity.success',
    'automation.efficiency', 'automation.slots', 'automation.unlocked', 'bank.limit', 'bank.rate', 'business.slots', 'business.demand',
    'business.capacity', 'business.cost', 'business.storage', 'contracts.slots', 'education.speed', 'launder.fee', 'launder.rate',
    'logistics.speed', 'logistics.capacity', 'logistics.cost', 'market.fee', 'market.orders', 'npc.points', 'offline.hours',
    'purchase.discount', 'recruit.quality', 'research.speed', 'staff.direct', 'staff.loyalty', 'staff.max', 'staff.morale',
    'staff.salary', 'staff.training_speed', 'staff.productivity', 'vehicle.slots', 'storage.goods', 'storage.stash', 'territory.bonus', 'territory.gain']);
const PERK_KEYS = new Set(['reward', 'success', 'speed', 'energy', 'heat', 'finds']);
const BIZ_UPGRADE_KEYS = new Set(['capacity', 'demand', 'storage', 'staff', 'quality', 'cost', 'automation', 'offline', 'launder', 'yield']);
const PART_KEYS = new Set(['speed', 'cargo', 'fuel', 'wear', 'security']);
const REQ_KEYS = new Set(['level', 'rep', 'cash', 'rank', 'stats', 'mastery', 'research', 'license', 'items', 'hq', 'business',
    'businesses', 'vehicle', 'org', 'properties', 'account']);
const COUNTERS = new Set(['activity_runs', 'activity_success', 'businesses_opened', 'collectibles', 'contracts_done', 'courses_done',
    'crime_success', 'earned_activities', 'earned_business', 'goods_moved', 'goods_produced', 'goods_sold', 'hq_upgrades', 'influence',
    'loans_repaid', 'market_trades', 'daily_claims', 'spins', 'objectives_done', 'research_done', 'staff_hired', 'upgrades_bought', 'vehicles_bought']);

// --- indexes -------------------------------------------------------------------------------------------------
const index = (list, what) => {
    const m = new Map();
    for (const x of list) {
        if (!x.code || !/^[a-z0-9_]+$/.test(x.code)) err(what, `bad code ${JSON.stringify(x.code)}`);
        if (m.has(x.code)) err(what, `duplicate code ${x.code}`);
        m.set(x.code, x);
    }
    return m;
};
const G = index(goods, 'goods');
const R = index(roles, 'staff_roles');
const VM = index(veh.models, 'vehicles');
index(veh.parts, 'vehicle parts');
const A = index(acts, 'activities');
const BT = index(biz.types, 'businesses');
const BU = index(biz.upgrades, 'business upgrades');
const RK = index(prog.ranks, 'ranks');
const RS = index(prog.research, 'research');
index(prog.courses, 'courses');
const L = index(prog.licenses, 'licenses');
const HQ = index(prog.hq, 'hq');
const N = index(world.npcs, 'npcs');
index(world.contracts, 'contracts');
index(world.achievements, 'achievements');
index(world.objectives, 'objectives');
const CS = index(world.collections, 'collections');
const CI = index(world.collections.flatMap((s) => s.items.map((i) => ({ ...i, set_code: s.code }))), 'collectibles');
index(world.events, 'events');

// --- checks --------------------------------------------------------------------------------------------------
const num = (where, v, min = 0) => { if (typeof v !== 'number' || !Number.isFinite(v) || v < min) err(where, `expected a number >= ${min}, got ${JSON.stringify(v)}`); };
const asList = (v) => (Array.isArray(v) ? v : [v]);
function checkReq(where, req) {
    if (!req) return;
    for (const [k, v] of Object.entries(req)) {
        if (!REQ_KEYS.has(k)) { err(where, `unknown requirement ${k}`); continue; }
        if (k === 'rank' && !RK.has(v)) err(where, `unknown rank ${v}`);
        if (k === 'research') for (const r of asList(v)) if (!RS.has(r)) err(where, `unknown research ${r}`);
        if (k === 'license') for (const r of asList(v)) if (!L.has(r)) err(where, `unknown license ${r}`);
        if (k === 'stats') for (const s of Object.keys(v)) if (!STATS.includes(s)) err(where, `unknown stat ${s}`);
        if (k === 'mastery') for (const s of Object.keys(v)) if (!A.has(s)) err(where, `unknown activity ${s}`);
        if (k === 'items') for (const s of Object.keys(v)) if (!G.has(s)) err(where, `unknown good ${s}`);
        if (k === 'business' && !BT.has(v)) err(where, `unknown business ${v}`);
        if (k === 'hq') for (const s of Object.keys(v)) if (!HQ.has(s)) err(where, `unknown hq part ${s}`);
        if (k === 'vehicle' && !VEHICLE_CLASSES.includes(v)) err(where, `unknown vehicle class ${v}`);
    }
}
function checkMods(where, effects, keys = null) {
    for (const [k, v] of Object.entries(effects || {})) {
        if (keys ? !keys.has(k) : !(MOD_KEYS.has(k) || k.startsWith('activity.success.'))) err(where, `unknown effect ${k}`);
        if (typeof v !== 'number') err(where, `effect ${k} must be a number`);
    }
}
const checkGoods = (where, obj) => { for (const [g, q] of Object.entries(obj || {})) { if (!G.has(g)) err(where, `unknown good ${g}`); num(where, q, 0); } };

for (const g of goods) {
    if (!['raw', 'component', 'product', 'contraband'].includes(g.category)) err(`good ${g.code}`, `bad category ${g.category}`);
    num(`good ${g.code}`, g.base_price, 0.01);
}
for (const r of roles) num(`role ${r.code}`, r.base_salary, 0);
for (const m of veh.models) {
    if (!VEHICLE_CLASSES.includes(m.class)) err(`vehicle ${m.code}`, `bad class ${m.class}`);
    checkReq(`vehicle ${m.code}`, m.req);
}
for (const p of veh.parts) checkMods(`part ${p.code}`, p.effects, PART_KEYS);
for (const a of acts) {
    const w = `activity ${a.code}`;
    if (!MECHANICS.includes(a.mechanic)) err(w, `bad mechanic ${a.mechanic}`);
    if ((a.reward_max ?? 0) < (a.reward_min ?? 0)) err(w, 'reward_max < reward_min');
    for (const s of Object.keys({ ...a.stats, ...a.stat_xp })) if (!STATS.includes(s)) err(w, `unknown stat ${s}`);
    for (const n of a.near || []) if (!VENUES.includes(n) && !CATEGORIES.includes(n)) err(w, `unknown place ${n}`);
    if (a.vehicle && !VEHICLE_CLASSES.includes(a.vehicle)) err(w, `unknown vehicle class ${a.vehicle}`);
    checkGoods(w, a.produces); checkGoods(w, a.consumes); checkReq(w, a.req);
    for (const p of a.perks || []) checkMods(`${w} perk`, p.effects, PERK_KEYS);
}
for (const t of biz.types) {
    const w = `business ${t.code}`;
    for (const c of t.property_categories) if (!CATEGORIES.includes(c)) err(w, `unknown property category ${c}`);
    checkGoods(w, t.recipe?.in); checkGoods(w, t.recipe?.out);
    for (const g of t.sells || []) if (!G.has(g)) err(w, `sells unknown good ${g}`);
    if (t.staff_needed > t.staff_max) err(w, 'staff_needed > staff_max');
    checkReq(w, t.req);
}
for (const u of biz.upgrades) {
    const w = `upgrade ${u.code}`;
    if (u.business_type !== '*' && !BT.has(u.business_type)) err(w, `unknown business ${u.business_type}`);
    checkMods(w, u.effects, BIZ_UPGRADE_KEYS);
    for (const n of Object.keys(u.needs || {})) if (!BU.has(n)) err(w, `needs unknown upgrade ${n}`);
    checkReq(w, u.req);
}
const ords = new Set();
for (const r of prog.ranks) { if (ords.has(r.ord)) err(`rank ${r.code}`, 'duplicate ord'); ords.add(r.ord); checkReq(`rank ${r.code}`, r.req); checkMods(`rank ${r.code}`, r.effects); }
if (!RK.has('individual')) err('ranks', 'the default rank "individual" is missing');
for (const r of prog.research) { checkReq(`research ${r.code}`, r.req); checkMods(`research ${r.code}`, r.effects); num(`research ${r.code}`, r.hours, 0.01); }
// research prerequisites must not loop
const seen = new Map();
const visit = (c, path) => {
    if (seen.get(c) === 'done') return;
    if (seen.get(c) === 'open') { err('research', `prerequisite loop ${[...path, c].join(' -> ')}`); return; }
    seen.set(c, 'open');
    for (const p of asList(RS.get(c)?.req?.research ?? [])) if (RS.has(p)) visit(p, [...path, c]);
    seen.set(c, 'done');
};
for (const c of RS.keys()) visit(c, []);
if (!prog.research.some((r) => r.effects?.['automation.unlocked'])) err('research', 'nothing grants automation.unlocked');
for (const c of prog.courses) {
    const w = `course ${c.code}`;
    checkReq(w, c.req); checkMods(w, c.effects);
    for (const s of Object.keys(c.stat_xp || {})) if (!STATS.includes(s)) err(w, `unknown stat ${s}`);
    if (c.license && !L.has(c.license)) err(w, `unknown license ${c.license}`);
}
for (const l of prog.licenses) {
    checkReq(`license ${l.code}`, l.req); checkMods(`license ${l.code}`, l.effects);
    if (l.buyable === false && !prog.courses.some((c) => c.license === l.code)) err(`license ${l.code}`, 'not buyable and no course grants it');
}
for (const h of prog.hq) { checkReq(`hq ${h.code}`, h.req); checkMods(`hq ${h.code}`, h.effects); }
for (const n of world.npcs) {
    checkReq(`npc ${n.code}`, n.req);
    let last = 0;
    for (const t of n.tiers) { checkMods(`npc ${n.code} tier`, t.effects); if (t.points <= last) err(`npc ${n.code}`, 'tiers must rise'); last = t.points; }
}
for (const c of world.contracts) {
    const w = `contract ${c.code}`;
    if (!N.has(c.npc)) err(w, `unknown npc ${c.npc}`);
    if (c.kind === 'deliver' && !G.has(c.good)) err(w, `unknown good ${c.good}`);
    if (c.kind === 'counter' && !COUNTERS.has(c.counter)) err(w, `unknown counter ${c.counter}`);
    if (!['deliver', 'counter'].includes(c.kind)) err(w, `bad kind ${c.kind}`);
    if (c.qty_max < c.qty_min) err(w, 'qty_max < qty_min');
    checkReq(w, c.req);
}
for (const a of world.achievements) { if (!COUNTERS.has(a.counter)) err(`achievement ${a.code}`, `unknown counter ${a.counter}`); checkMods(`achievement ${a.code}`, a.effects); }
for (const o of world.objectives) { if (!COUNTERS.has(o.counter)) err(`objective ${o.code}`, `unknown counter ${o.counter}`); checkReq(`objective ${o.code}`, o.req); }
for (const s of world.collections) checkMods(`collection ${s.code}`, s.effects);
for (const e of world.events) {
    for (const [k, v] of Object.entries(e.mods)) {
        const ok = k === 'activity.reward' || k === 'business.demand' || (k.startsWith('good.') && G.has(k.slice(5)));
        if (!ok) err(`event ${e.code}`, `unknown modifier ${k}`);
        if (typeof v !== 'number') err(`event ${e.code}`, `modifier ${k} must be a number`);
    }
}

// daily rewards: days 1..N with no gaps; wheel prizes
daily.rewards.forEach((r, i) => {
    const w = `daily day ${r.day}`;
    if (r.day !== i + 1) err(w, 'days must run 1, 2, 3 ... in order');
    for (const k of ['cash', 'xp', 'energy', 'spins', 'collectible']) if (r[k] !== undefined) num(w, r[k], 0);
    checkGoods(w, r.goods);
});
if (!daily.rewards.length) err('daily', 'no reward days');
const SPIN_KINDS = ['cash', 'xp', 'energy', 'spins', 'goods', 'collectible', 'research', 'jackpot'];
index(daily.wheel, 'wheel');
for (const p of daily.wheel) {
    const w = `wheel ${p.code}`;
    if (!SPIN_KINDS.includes(p.kind)) err(w, `bad kind ${p.kind}`);
    num(w, p.amount, 0); num(w, p.weight, 0);
    if (p.good && !G.has(p.good)) err(w, `unknown good ${p.good}`);
    if (p.color && !/^#[0-9a-fA-F]{6}$/.test(p.color)) err(w, `bad color ${p.color}`);
}
if (!daily.wheel.some((p) => p.weight > 0)) err('wheel', 'every prize has weight 0');

if (errors.length) {
    console.error(`${errors.length} content error(s):\n  ` + errors.join('\n  '));
    process.exit(1);
}
const counts = { goods: G.size, roles: R.size, vehicles: VM.size, activities: A.size, businesses: BT.size, upgrades: BU.size,
    ranks: RK.size, research: RS.size, licenses: L.size, npcs: N.size, collectibles: CI.size, sets: CS.size, 'daily days': daily.rewards.length, 'wheel prizes': daily.wheel.length };
console.log('content ok:', Object.entries(counts).map(([k, v]) => `${v} ${k}`).join(', '));
if (process.argv.includes('--check')) process.exit(0);

// --- default perk ladder for activities that define none ------------------------------------------------------
function defaultPerks(a) {
    const crime = ['crime', 'heist', 'smuggle'].includes(a.mechanic);
    const max = a.mastery_max ?? 10;
    const p = [
        { level: 2, name: 'Know the ropes', text: '10% quicker', effects: { speed: 0.1 } },
        { level: 4, name: 'Regular', text: crime ? '5% more likely to work' : '10% better pay', effects: crime ? { success: 0.05 } : { reward: 0.1 } },
        { level: 6, name: 'Efficient', text: '15% less energy', effects: { energy: 0.15 } },
        { level: 8, name: crime ? 'Ghost' : 'Lucky breaks', text: crime ? '20% less heat' : 'more finds', effects: crime ? { heat: 0.2 } : { finds: 0.5 } },
        { level: max, name: 'Master', text: '20% better pay, 10% quicker', effects: { reward: 0.2, speed: 0.1 } },
    ];
    return p.filter((x) => x.level <= max);
}

// --- SQL -----------------------------------------------------------------------------------------------------
const q = (v) => {
    if (v === null || v === undefined) return 'NULL';
    if (typeof v === 'number') return String(v);
    if (typeof v === 'boolean') return v ? 'true' : 'false';
    if (Array.isArray(v) && v.every((x) => typeof x === 'string') && v.__textarray) return `ARRAY[${v.map(q).join(', ')}]::text[]`;
    if (typeof v === 'object') return `${q(JSON.stringify(v))}::jsonb`;
    return `'${String(v).replace(/'/g, "''")}'`;
};
const arr = (v) => `ARRAY[${(v || []).map(q).join(', ')}]::text[]`;

function upsert(table, cols, rows, key = 'code') {
    if (!rows.length) return '';
    const vals = rows.map((r) => `    (${cols.map(([c, f]) => f(r, c)).join(', ')})`).join(',\n');
    const names = cols.map(([c]) => c);
    const set = names.filter((c) => c !== key).map((c) => `${c} = EXCLUDED.${c}`).join(', ');
    return `INSERT INTO ${table} (${names.join(', ')}) VALUES\n${vals}\nON CONFLICT (${key}) DO UPDATE SET ${set};\n\n`;
}
const v = (dflt) => (r, c) => q(r[c] ?? dflt);
const j = (dflt) => (r, c) => q(r[c] ?? dflt);
const t = () => (r, c) => arr(r[c]);
const sortBy = (list) => list.map((x, i) => ({ ...x, sort: x.sort ?? (i + 1) * 10 }));

let sql = `-- 047: empire content. GENERATED by tools/content.mjs from content/empire/*.json: edit those files, not this one.
-- Every row is an upsert, so this can be run again after changing the content.

`;
sql += upsert('goods', [['code', v()], ['name', v()], ['category', v()], ['volume', v(1)], ['base_price', v()], ['legal', v(true)],
    ['depth', v(500)], ['description', v('')], ['sort', v()]], sortBy(goods));
sql += upsert('staff_roles', [['code', v()], ['label', v()], ['description', v('')], ['base_salary', v()], ['fits', t()], ['sort', v()]], sortBy(roles));
sql += upsert('vehicle_models', [['code', v()], ['name', v()], ['class', v()], ['speed_kmh', v()], ['cargo', v()], ['fuel_per_km', v()],
    ['price', v()], ['upkeep_hour', v()], ['wear', v(0.5)], ['req', j({})], ['description', v('')], ['sort', v()]], sortBy(veh.models));
sql += upsert('vehicle_parts', [['code', v()], ['name', v()], ['description', v('')], ['max_level', v(5)], ['cost_share', v()],
    ['effects', j({})], ['sort', v()]], sortBy(veh.parts));
sql += upsert('activities', [['code', v()], ['name', v()], ['category', v()], ['tier', v(1)], ['description', v('')], ['mechanic', v()],
    ['energy', v(5)], ['seconds', v(30)], ['cooldown', v(0)], ['reward_min', v(0)], ['reward_max', v(0)], ['xp', v(5)],
    ['base_success', v(0.8)], ['difficulty', v(1)], ['stats', j({})], ['stat_xp', j({})], ['req', j({})], ['near', j([])],
    ['risk', j({})], ['produces', j({})], ['consumes', j({})], ['influence', v(0)], ['crew', v(0)], ['vehicle', v(null)],
    ['automatable', v(true)], ['mastery_max', v(10)], ['perks', j([])], ['sort', v()], ['enabled', v(true)]],
    sortBy(acts).map((a) => ({ ...a, perks: a.perks?.length ? a.perks : defaultPerks(a) })));
sql += upsert('business_types', [['code', v()], ['name', v()], ['sector', v()], ['description', v('')], ['property_categories', t()],
    ['setup_cost', v()], ['base_rate', v(0)], ['staff_needed', v(1)], ['staff_max', v(4)], ['operating_hour', v(0)], ['recipe', j({})],
    ['sells', t()], ['demand', v(0)], ['base_storage', v(50)], ['launder_rate', v(0)], ['research_rate', v(0)], ['logistics', v(0)],
    ['req', j({})], ['sort', v()]], sortBy(biz.types));
sql += upsert('business_upgrades', [['code', v()], ['business_type', v('*')], ['name', v()], ['description', v('')], ['max_level', v(5)],
    ['cost', v()], ['cost_growth', v(1.6)], ['effects', j({})], ['needs', j({})], ['req', j({})], ['sort', v()]], sortBy(biz.upgrades));
// ranks: ord is unique, so move existing rows out of the way first
sql += `UPDATE ranks SET ord = -ord - 1000 WHERE ord > 0;\n`;
sql += upsert('ranks', [['code', v()], ['name', v()], ['ord', v()], ['description', v('')], ['networth', v(0)], ['req', j({})], ['effects', j({})]], prog.ranks);
sql += upsert('research_nodes', [['code', v()], ['name', v()], ['branch', v()], ['tier', v(1)], ['description', v('')], ['cost', v()],
    ['hours', v()], ['req', j({})], ['effects', j({})], ['sort', v()]], sortBy(prog.research));
sql += upsert('licenses', [['code', v()], ['name', v()], ['description', v('')], ['cost', v()], ['days', v(null)], ['req', j({})],
    ['effects', j({})], ['buyable', v(true)], ['sort', v()]], sortBy(prog.licenses));
sql += upsert('courses', [['code', v()], ['name', v()], ['description', v('')], ['cost', v()], ['hours', v()], ['req', j({})],
    ['stat_xp', j({})], ['license', v(null)], ['effects', j({})], ['sort', v()]], sortBy(prog.courses));
sql += upsert('hq_parts', [['code', v()], ['name', v()], ['description', v('')], ['max_level', v(5)], ['cost', v()], ['cost_growth', v(1.8)],
    ['effects', j({})], ['req', j({})], ['sort', v()]], sortBy(prog.hq));
sql += upsert('npcs', [['code', v()], ['name', v()], ['faction', v()], ['description', v('')], ['tiers', j([])], ['req', j({})], ['sort', v()]], sortBy(world.npcs));
sql += upsert('contract_templates', [['code', v()], ['npc', v()], ['name', v()], ['text', v()], ['kind', v()], ['good', v(null)],
    ['counter', v(null)], ['qty_min', v()], ['qty_max', v()], ['premium', v(0.5)], ['hours', v(24)], ['points', v(10)], ['req', j({})],
    ['weight', v(1)]], world.contracts);
sql += upsert('achievements', [['code', v()], ['name', v()], ['description', v('')], ['counter', v()], ['target', v()], ['reward', v(0)],
    ['effects', j({})], ['sort', v()]], sortBy(world.achievements));
sql += upsert('objective_templates', [['code', v()], ['name', v()], ['counter', v()], ['target_min', v()], ['target_max', v()],
    ['reward_per', v()], ['xp', v(20)], ['req', j({})]], world.objectives);
sql += upsert('collection_sets', [['code', v()], ['name', v()], ['description', v('')], ['reward', v(0)], ['effects', j({})], ['sort', v()]],
    sortBy(world.collections));
sql += upsert('collectibles', [['code', v()], ['name', v()], ['set_code', v()], ['tier', v(1)], ['description', v('')]], [...CI.values()]);
sql += upsert('event_kinds', [['code', v()], ['name', v()], ['text', v()], ['mods', j({})], ['hours', v(6)], ['weight', v(1)], ['scope', v('region')]], world.events);

sql += upsert('daily_rewards', [['day', v()], ['label', v()], ['cash', v(0)], ['xp', v(0)], ['energy', v(0)], ['spins', v(0)],
    ['goods', j({})], ['collectible', v(0)]], daily.rewards, 'day');
sql += `DELETE FROM daily_rewards WHERE day > ${daily.rewards.length};\n`;
sql += upsert('spin_prizes', [['code', v()], ['label', v()], ['kind', v()], ['amount', v()], ['good', v(null)], ['weight', v()],
    ['color', v('#888888')], ['sort', v()]], sortBy(daily.wheel));
sql += `UPDATE spin_prizes SET weight = 0 WHERE code NOT IN (${daily.wheel.map((p) => q(p.code)).join(', ')});\n`;

const out = join(root, 'server', 'migrations', '048_empire_content.sql');
writeFileSync(out, sql);
console.log(`wrote ${out} (${sql.length} bytes)`);
