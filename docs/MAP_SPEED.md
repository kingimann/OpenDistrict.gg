# Map speed

Owner, 2026-12-12: "work on getting the map to work faster and smoother". The owner plays on an iPhone in Safari, so
phones come first. Rule: measure before changing anything, and after each change measure again; nothing may get
slower.

## How it is measured

`tests/perf/map_bench.js` drives the page in headless Chromium (Playwright) as an iPhone-sized phone: 390 × 844 CSS
pixels, device pixel ratio 3, touch, an iPhone user agent. The CPU is slowed 4× (`Emulation.setCPUThrottlingRate`) and
the network throttled to Chrome DevTools' Fast 3G (562.5 ms latency, 1.44 Mbit/s down) or 4G (170 ms, 8.1 Mbit/s).
It loads a build of the page (`tests/perf/site.sh <rev> <dir>`, served by `tests/perf/serve.js` with GitHub Pages'
gzip and caching), which talks to the **live Supabase project** and its real downtown Toronto data, signed out ("Just
look around"). Nothing in it signs in or changes game data. Phases:

| Phase | What it does |
|---|---|
| cold load | a fresh browser profile opens the page: time to the first map drawn, to the splash gone (the page answers), and to every tile in view in |
| fly | flies to street zoom (17) in downtown Toronto and waits for every tile |
| idle | 5 s at street zoom, nothing touched (people walk) |
| pan | 8 finger swipes of 170 px, each followed by its glide |
| zoom | 3 pinches out and in (about one zoom level each), a double tap, a fly back |
| walk | the player's character walks a street at 1.4 m/s for 20 s, the view following it |
| walk5k | a 5 km walk (a 1.25 km square) in 150 s, the view following, for memory and tiles held |

Measured in each phase: the time between frames the page actually got (median, p95, frames over 50 ms), the time the
page's own frame callbacks took, long tasks (over 50 ms); over idle + pan + zoom + walk, main-thread time by kind
(Chrome's `Performance.getMetrics`: script, style, layout, all tasks) and by script file (a sampling CPU profile:
`map.js` is the renderer, `street.js` the street simulation, `(program)` native work such as canvas drawing); JSON
parsing of map data (`Response.json` timed); each map tile's time from wanted (queued) to drawn; JS heap and tiles held
every 5 s over the 5 km walk; requests, CORS preflights, and bytes per map block on the wire and decoded.
`tests/perf/compare.js a.json b.json` prints a before/after table. `tests/perf/edge_latency.sh` times the live
endpoints (the `openwar` and `openwar-map` Edge Functions and the map block GET) from wherever it runs.

**What this is not:** a real iPhone. Headless Chromium on a Linux container draws canvases in software on the main
thread, where Safari on an iPhone draws on the GPU, so absolute frame times differ; the 4× CPU slowdown stands in for a
phone's slower CPU. Before and after are always measured back to back on the same machine, the same day, against the
same live data. Network numbers include this container's own distance to Supabase (US East).

## Baseline (2026-12-12, before any change)

Phone profile, 4× CPU, live Toronto data, commit 98641bb. See the first PR's table for the numbers; the bottlenecks
found, worst first:

1. **Drawing.** Every frame drew every area, road, building, arrow and road name again, on a canvas of 3 device pixels
   per CSS pixel (1170 × 2532 on the phone), so a frame at street zoom cost 50–150 ms with the CPU slowed 4×: about
   7 frames a second while walking (the character on a journey made every frame a full redraw), 20–30 while panning.
   87 % of the main thread's busy time was native canvas work, not script.
2. **Round trips.** Every map block GET carried the publishable key in an `apikey` header, which makes it a
   non-simple CORS request: 84 of 202 requests in a session were OPTIONS preflights (preflights are cached per URL, and
   every block is a new URL), each a full round trip before the block (562 ms on Fast 3G).
3. **Server time.** A dense downtown block takes about 0.6 s on Supabase before its first byte, every time (the browser
   keeps it 2 minutes; Cloudflare does not cache it).
4. **Payload.** A 4 × 4 block of roads or areas is about 90–125 KB gzipped, 420 KB of JSON; JSON parsing itself was
   small (under 300 ms over a whole session).
5. **The street simulation** (`street.ts`, people and cars at zoom 16+): about 2.5 s of script over the session, with
   spikes over 100 ms when the view grows (zooming out to 16) or new tiles arrive.

## Changes

### 1. Cached bitmaps, a pixel cap, frames only when needed (`client/src/rastercache.ts`)

* The static layers (areas, roads, buildings, marks, one-way arrows, road names) are drawn once into 256-px bitmaps on
  the grid of a render zoom; a frame copies them (`drawImage`) and draws over them only what changes: the selected
  outline, places, the loading shimmer, the journey and the character. Panning draws only the bitmaps coming into
  view. While a pinch or a fly changes the zoom, the bitmaps are scaled; 160 ms after the zoom stops they are drawn
  sharp for it, nearest the middle first, a few per frame (about 6 ms), over the old ones. New data, an owner changing
  or the player's colours mark the bitmaps under the change stale; they are drawn again a few per frame.
* Each data tile keeps an 8 × 8 grid of its outlines, so a bitmap finds its few outlines without looking at all of
  them.
* Road names are placed once for all loaded roads at a render zoom, so a name over two bitmaps is drawn the same in
  both, and names no longer move while panning. The rule that a name steps aside from the player's marker is kept:
  each frame only the names near the marker are checked, and only the bitmaps under a name that moves are redrawn.
* At most 2 device pixels per CSS pixel (a 3× phone drew 2.25 times the pixels).
* Frames are asked for only while something changes or moves (a redraw, a glide or fly, the character walking, people
  on the street at zoom 16+); before, the page asked for 60 frames a second whatever happened.
* Memory: about twice the view's bitmaps are kept (on a phone about 40, 1 MB each), reused, and shrunk when dropped
  (Safari keeps a dropped canvas's memory until it is collected otherwise).
* Tested by `tests/browser/mapcache.js` (phone): the cap, a drag draws only the new column, after panning away and back
  the map is pixel for pixel the map drawn from scratch, an owner change recolours at once, a name moves off the
  marker, no frames at city zoom when nothing moves.

**Measured** (2026-12-12, phone profile, 4× CPU, live downtown Toronto; before = 98641bb, after = this change; runs
back to back, before and after alternating):

| | before, 4G | after, 4G | before, Fast 3G | after, Fast 3G |
|---|---|---|---|---|
| Walking at street zoom: frame median / p95 | 150 / 200 ms | **16.7 / 16.8 ms** | 117 / 167 ms | **16.7 / 16.8 ms** |
| Walking: frames over 50 ms | 141 of 143 | **2 of 1176** | 168 of 170 | **2 of 1190** |
| 5 km walk: frame median / p95 | 117 / 183 ms | **16.7 / 33 ms** | 100 / 167 ms | **16.7 / 33 ms** |
| Panning: frame median / p95 | 33 / 183 ms | **16.7 / 33 ms** | 16.7 / 100 ms | **16.7 / 16.8 ms** |
| Panning: long tasks | 106 (17.0 s) | **0** | 105 (9.3 s) | **0** |
| Pinch zoom: frame median / p95 | 33 / 350 ms | 50 / **167 ms** | 33 / 217 ms | 33 / **133 ms** |
| Pinch zoom: long tasks | 150 (33.6 s) | 168 (**18.2 s**) | 183 (27.2 s) | **130 (12.4 s)** |
| Idle at street zoom: frame p95 | 50 ms | **16.8 ms** | 16.8 ms | 16.8 ms |
| Main thread busy (idle + pan + zoom + walk) | 93.0 s | **55.6 s** | 76.1 s | **47.9 s** |
| of which native canvas work | 80.0 s | **40.9 s** | 66.2 s | **37.5 s** |
| of which map.js / street.js script | 4.9 / 3.1 s | 2.2 / 2.8 s | 3.8 / 2.1 s | 1.7 / 2.1 s |
| Tile wanted to drawn, median / p95 | 2.27 / 3.65 s | 1.45 / 2.18 s | 3.27 / 6.28 s | 3.28 / 6.06 s |
| Cold load: first map / map complete | 2.57 / 3.95 s | 2.54 / 3.63 s | 5.59 / 7.46 s | 5.86 / 7.69 s |
| 5 km walk: JS heap | 7.7–40 MB | 9.3–37 MB | 9.6–41 MB | 7.6–36 MB |

Notes: zoom is better at the tail (p95 and long-task time about halved) but its median frame on 4G went from 33 to
50 ms. In this headless browser, scaling bitmaps is software work on the main thread; on an iPhone it is the GPU's.
The next change (smooth zoom) and the street work (spikes when the view grows) address zoom further. Cold load and
tile times are network-bound and within run-to-run noise (Fast 3G cold load +0.3 s, map blocks took longer in that
run). Cached bitmaps on a phone: about 40 × 1 MB, outside the JS heap.
