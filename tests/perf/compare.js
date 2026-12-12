// Prints a before/after table (Markdown) from two or more reports of tests/perf/map_bench.js.
//   node tests/perf/compare.js before.json after.json [...]
const fs = require('fs');
const reps = process.argv.slice(2).map((f) => ({ f, r: JSON.parse(fs.readFileSync(f, 'utf8').replace(/^[^{]*/, '')) }));
const get = (r, path) => path.split('.').reduce((o, k) => (o == null ? o : o[k]), r);
const rows = [
  ['Cold load: first map drawn (ms)', 'coldLoad.firstMapMs'],
  ['Cold load: playable, splash gone (ms)', 'coldLoad.splashGoneMs'],
  ['Cold load: map complete (ms)', 'coldLoad.mapCompleteMs'],
  ['Fly to street zoom, map complete (ms)', 'toStreetZoomMs'],
  ['Tile wanted -> drawn, median (ms)', 'tileWantedToDrawnMs.median'],
  ['Tile wanted -> drawn, p95 (ms)', 'tileWantedToDrawnMs.p95'],
  ...['idle', 'pan', 'zoom', 'walk', 'walk5k'].flatMap((p) => [
    [`${p}: frame median / p95 (ms)`, (r) => `${get(r, `frames.${p}.medianMs`)} / ${get(r, `frames.${p}.p95Ms`)}`],
    [`${p}: frames over 50 ms / long tasks`, (r) => `${get(r, `frames.${p}.over50ms`)} of ${get(r, `frames.${p}.frames`)} / ${get(r, `frames.${p}.longTasks`)} (${get(r, `frames.${p}.longTaskMs`)} ms)`],
  ]),
  ['Main thread (idle+pan+zoom+walk): all tasks (ms)', 'metricsDelta.TaskDurationMs'],
  ['  of which script (ms)', 'metricsDelta.ScriptDurationMs'],
  ['  of which style + layout (ms)', (r) => get(r, 'metricsDelta.RecalcStyleDurationMs') + get(r, 'metricsDelta.LayoutDurationMs')],
  ['  map.js / street.js self time (ms)', (r) => `${r.mainThreadMsBySource['map.js'] ?? 0} / ${r.mainThreadMsBySource['street.js'] ?? 0}`],
  ['  native (canvas drawing etc., "(program)") (ms)', (r) => r.mainThreadMsBySource['(program)']],
  ['JSON parsing of map data, total (ms)', 'jsonParse.totalMs'],
  ['5 km walk: JS heap min-max (MB)', (r) => { const h = r.walk5k.map((x) => x.heapMB); return `${Math.min(...h)}-${Math.max(...h)}`; }],
  ['5 km walk: cached bitmaps max (MB, outside the JS heap)', (r) => Math.max(...r.walk5k.map((x) => x.bitmapMB || 0))],
  ['5 km walk: tiles held min-max', (r) => { const h = r.walk5k.map((x) => x.tiles); return `${Math.min(...h)}-${Math.max(...h)}`; }],
  ['Requests / of which CORS preflights', (r) => `${r.network.requests} / ${r.network.preflights}`],
  ['Map blocks fetched / on the wire (KB)', (r) => `${r.network.mapBlocks} / ${r.network.mapWireKB}`],
  ['Map block: wire / decoded, median (bytes)', (r) => `${r.network.blockWireBytesMedian} / ${r.network.blockDecodedBytesMedian}`],
  ['Map block request time median / p95 (ms)', (r) => `${r.network.blockMsMedian} / ${r.network.blockMsP95}`],
  ['Page errors', (r) => r.pageErrors.length],
];
const head = ['', ...reps.map(({ f, r }) => `${r.label || f} (${r.net})`)];
console.log(`| ${head.join(' | ')} |`);
console.log(`|${head.map(() => '---').join('|')}|`);
for (const [name, path] of rows) {
  console.log(`| ${name} | ${reps.map(({ r }) => { try { const v = typeof path === 'function' ? path(r) : get(r, path); return v ?? '-'; } catch { return '-'; } }).join(' | ')} |`);
}
