# OpenDistrict • Roulette

Unzip the folder, then open **Preview.html** in a browser. The preview works offline. Turn on sound, pick a number in **Land on** and use **Follow** to watch the dealer launch the ball. Tap a chip and then tap the felt to move its destination. **Felt** enlarges the small intersections. **Map angles** shows the eight world sprites.

This is a European single-zero art and animation kit. The caller supplies the result. The chips in the preview illustrate placement, collection and return. The game owns the rules, amounts, history and balances.

## Hand this to Claude

> Keep the folders together. Use map/ for the casino floor. For the close-up, use roulette.mjs with a 2400 × 1120 logical canvas. Feed the existing game result to draw, retain the previous rotation, and use hit for chip placement. Add the dealer, guests, history, chips and winning marker using table/placement.json. Use scene.mjs as the choreography example. Keep the game's real data separate from the sample poses and chip counts.

## Smallest working integration

Serve the unpacked folder with the app so the browser can load modules and JSON. This example expects a canvas with id roulette. The table and the wheel use the same logical pixel space. The example spins to 17.

```js
import { loadRoulette } from './roulette.mjs'

const table = await loadRoulette()
const canvas = document.querySelector('#roulette')
canvas.width = table.width
canvas.height = table.height
const ctx = canvas.getContext('2d')
let previous = 0
let frameId

function spinTo(number) {
  cancelAnimationFrame(frameId)
  const start = performance.now()
  const from = previous
  function frame(now) {
    ctx.clearRect(0, 0, table.width, table.height)
    const state = table.draw(ctx, number, (now - start) / 1000, from)
    previous = state.rotation
    if (!state.stopped) frameId = requestAnimationFrame(frame)
  }
  frame(start)
}

canvas.addEventListener('pointerdown', event => {
  const rect = canvas.getBoundingClientRect()
  const x = (event.clientX - rect.left) * table.width / rect.width
  const y = (event.clientY - rect.top) * table.height / rect.height
  const spot = table.hit(x, y)
  if (spot) console.log(spot.id, spot.x, spot.y, spot.numbers)
})
spinTo(17)
```

For the entire staged animation, import `files, draw, W, H, duration` from scene.mjs. Load each image in files relative to that module. Scale the context to W × H logical pixels and call `draw(ctx, images, 17, secondsSinceStart, 'director')`. Optional trailing arguments are a zone from the JSON, the chip value (5, 25, 100, 500 or 1000) and a previous wheel angle. Cameras are director, table, wheel and felt. The backdrop, other players' sample chips, fixed history and example payout belong to the preview.

## Art and coordinates

- **table/** has a complete overhead still, an empty wheel seat in table-base.webp, the bare table, a separate layout and placement.json. Use the base with the animated wheel. A second wheel drawn over overhead.png will double the edges.
- **wheel/** has six independent layers. Draw the fixed bowl, rotating rotor and spindle, stationary light, selected pocket outline and ball. All full-size wheel layers share a 1024 × 1024 canvas. Center the square at (555, 560) on the table and draw it 880.64 pixels wide. The ball uses a 42-pixel box in wheel space. Angles are clockwise radians from noon in the motion helper. Time is in seconds. Use elapsed below zero for the resting wheel before launch.
- **wheel/pockets.json** describes every pocket. The motion helper supports any integer 0 through 36. The transparent animated WebP in clips/ and the 30 fps keyframes in wheel/example-17.json show a single reference spin to 17. The renderer can generate all results using the same images.
- **spots/zones.json** has 157 ordered targets. Test the first matching rectangle. Intersections take priority over lines, then cell interiors. The x and y values are center points. The u and v values are normalized coordinates. Each numbers array lists all covered pockets.
- **cast/** has five seated cutouts and two dealer sheets. Read rows left to right on a 6 × 6 grid with 256 × 336 cells at 30 fps. The hand releases the ball on frame 17, counting from zero. Draw the dealer 440 × 577.5 in table coordinates. Guest sizes and positions are in table/placement.json.
- **chips/** has ten denominations, six player colors as singles and stacks, and five toss sheets. Each toss uses 24 frames in a 12 × 2 grid of 160 × 160 cells at 32 fps. The preview uses two throws, 0.465 seconds apart.
- **props/** includes the open winning marker (dolly), solid marker, glow, history panel, rack and rake. Only apply the winning glow once the ball settles.
- **map/** has eight static 1792 × 1536 transparent sprites at a 30° elevation. Keep the padding so their foot anchors line up. The origin, foot positions and projected transforms are in anchors.json. Use the overhead layers for the moving close-up.
- **previews/** contains the gallery sheet, staged backdrop and synchronized demo audio.

## Sound and timing

The close-up spin lasts 6.8 seconds. Play sounds/spin.wav once at release. For separate control, use roll.wav at 0.00, bounce.wav at 4.10 and settle.wav at 5.55 instead. The wheel carries the ball in its pocket from 5.55 until the wheel stops. Preserve the last rotation as the starting angle of the next spin.

| Full preview time | Motion | Audio |
| --- | --- | --- |
| 0.19–1.40 s | Two chip throws | chip-1 and chip-2 at 0.755 and 1.220 s |
| 2.00 s | Dealer releases the ball | spin |
| 7.55 s | Ball settles and the marker appears | chip-3 at 7.74 s |
| 8.80 s | Wheel stops | End of spin |
| 9.14–10.30 s | Collect other chips and push the return | slide at 9.19 s |
| 10.28–11.18 s | Return chips to the player | payout starts at 10.01 s |
| 11.70 s | Hold the result | End of preview |
