// A stand-in for Supabase Realtime (Phoenix channels: join, heartbeat, broadcast, presence) for browser tests, with a
// bad network on demand: each client can lose a share of the broadcasts it sends and gets, have them delayed with
// jitter (so they also arrive out of order), and be cut off for a while (its socket closed, new ones refused).
// Used by tests/browser/netsync.js. useRelay(ctx, tag) points a browser context's config.json at the relay.
const topics = new Map();   // topic -> Map(key -> {ws, meta, tag})
const net = new Map();      // tag -> {loss, delay, jitter, cutUntil}
const counts = { broadcast: 0, dropped: 0, delivered: 0 };
function all(topic) { if (!topics.has(topic)) topics.set(topic, new Map()); return topics.get(topic); }
function send(ws, topic, event, payload, ref = null) { try { ws.send(JSON.stringify({ topic, event, payload, ref })); } catch {} }
const conf = (tag) => net.get(tag) || { loss: 0, delay: 0, jitter: 0, cutUntil: 0 };
/** Set a client's network: {loss: 0..1, delay: ms, jitter: ms}. tag "*" sets the default for everyone. */
function setNet(tag, c) { net.set(tag, { ...conf(tag), ...c }); }
const sockets = new Map();  // tag -> Set(ws)
/** Cut a client off for `ms`: its sockets close, and new ones are closed straight away until then. */
function cut(tag, ms) {
  setNet(tag, { cutUntil: Date.now() + ms });
  for (const ws of sockets.get(tag) || []) { try { ws.close(); } catch {} }
}
function deliver(fromTag, toTag, fn) {
  const a = conf(fromTag), b = conf(toTag), d = conf('*');
  const loss = Math.max(a.loss || 0, b.loss || 0, d.loss || 0);
  counts.broadcast++;
  if (loss && Math.random() < loss) { counts.dropped++; return; }
  const delay = (a.delay || 0) + (b.delay || 0) + (d.delay || 0), jitter = (a.jitter || 0) + (b.jitter || 0) + (d.jitter || 0);
  const ms = delay + Math.random() * jitter;
  const go = () => { counts.delivered++; fn(); };
  if (ms > 0) setTimeout(go, ms); else go();
}
async function useRelay(ctx, tag) {
  await ctx.route('**/config.json', (r) => r.fulfill({ json: { realtime: { url: 'ws://relay.test/socket', key: 'test' } } }));
  await ctx.routeWebSocket('ws://relay.test/**', (ws) => {
    if (conf(tag).cutUntil > Date.now()) { setTimeout(() => { try { ws.close(); } catch {} }, 30); return; }
    if (!sockets.has(tag)) sockets.set(tag, new Set());
    sockets.get(tag).add(ws);
    const mine = new Map();   // topic -> key
    ws.onMessage((raw) => {
      if (conf(tag).cutUntil > Date.now()) return;
      let m; try { m = JSON.parse(String(raw)); } catch { return; }
      const { topic, event, payload, ref } = m;
      if (event === 'heartbeat') { send(ws, 'phoenix', 'phx_reply', { status: 'ok', response: {} }, ref); return; }
      if (event === 'phx_join') {
        const key = payload?.config?.presence?.key || String(Math.random());
        mine.set(topic, key);
        send(ws, topic, 'phx_reply', { status: 'ok', response: {} }, ref);
        const state = {}; for (const [k, v] of all(topic)) if (v.meta && k !== key) state[k] = { metas: [v.meta] };
        all(topic).set(key, { ws, meta: null, tag });
        send(ws, topic, 'presence_state', state);
        return;
      }
      const key = mine.get(topic); if (!key) return;
      if (event === 'presence' && payload?.event === 'track') {
        const entry = all(topic).get(key); if (entry) entry.meta = payload.payload;
        for (const [, v] of all(topic)) send(v.ws, topic, 'presence_diff', { joins: { [key]: { metas: [payload.payload] } }, leaves: {} });
      } else if (event === 'broadcast') {
        for (const [k, v] of all(topic)) if (k !== key) deliver(tag, v.tag, () => send(v.ws, topic, 'broadcast', payload));
      } else if (event === 'phx_leave') leave(topic, key);
    });
    const leave = (topic, key) => {
      const e = all(topic).get(key); if (!e || e.ws !== ws) return; all(topic).delete(key); mine.delete(topic);
      for (const [, v] of all(topic)) send(v.ws, topic, 'presence_diff', { joins: {}, leaves: { [key]: { metas: [e.meta || {}] } } });
    };
    ws.onClose(() => { sockets.get(tag)?.delete(ws); for (const [t, k] of [...mine]) leave(t, k); });
  });
}
module.exports = { useRelay, setNet, cut, counts };
