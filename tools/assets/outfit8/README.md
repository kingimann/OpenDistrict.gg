# OpenDistrict wardrobe integration

The goal is to let players mix items and put each one back on without changing any other selection. The studio works offline. The game still needs to connect the wardrobe to inventory, rendering and persistence.

## Try it

Open `Outfit-Studio-8.html` directly in a desktop browser. Pick a top, pattern and dye. Choose **Take off**, change the pants, return to **Tops** and click **Put back on**. The top should return with its pattern and dye, and the new pants should stay on. **Base outfit** removes all seven wearables. Each tab can restore its last item during the current session. Hairstyles are a separate choice. Export the look JSON to keep the current selections after closing. You can import any of the four example JSON files.

## Connect to the game

1. Keep the existing player art as a fallback. Serve `wardrobe.js` as a classic browser script with the sibling `assets/` folder on the same origin. A suitable destination is `client/art/outfit8/`. Use `wardrobe.d.ts` for TypeScript. The standalone studio embeds a second copy of the runtime and artwork, so use that page separately.
2. Serve `example.html` beside the script for a working integration sample. It demonstrates live changes during animation. Wait for `Wardrobe.ready` before drawing. If bundling, set `globalThis.DISTRICT_ASSETS` to the same-origin folder URL with a trailing slash before loading the script.
3. In the Style panel, filter `Wardrobe.catalog` by slot and by the player's owned items. Use the stable string ID for each catalog item. Keep each inventory instance, custom dye and condition attached to that player's item when unequipping. Unequipping returns an item to inventory. Only discard an item when the player uses a separate discard action.
4. In the game snapshot at `d02c5c1`, `client/src/wardrobe.ts` retains only the body. Extend client and server validation and the existing look save path at `/api/empire/look`. Keep the legacy body field. Add a versioned appearance object and persist the equipped inventory IDs separately. Retain the legacy rendering path for old accounts until they choose a new outfit. Use `Wardrobe.basics(body)` to start new outfits. Avoid passing partial legacy records directly to the renderer.
5. Have the server verify ownership, legal slots, dye unlocks and item condition. Only accept integers in the ranges given by `Wardrobe.limits` with zero inclusive and the listed limit exclusive. `clean` normalizes visual fields only. Keep gameplay stats and inventory changes server-authoritative. Avoid applying the old wear overlay twice.
6. Integrate the new renderer with `client/src/kian.ts` and the existing animation clock. Keep one current appearance per player. Retain the current action, phase and facing when changing an item. Preserve server event timing and gameplay movement. Leave unrelated NPC and zombie rendering alone.

## Minimal usage

```html
<canvas id="player"></canvas>
<script src="wardrobe.js"></script>
<script>
Wardrobe.ready.then(() => {
  const W = Wardrobe
  let look = W.basics(1)
  look = W.equip(look, 'top-2-cherry-check')
  look = W.equip(look, 'bag-5-original')
  const saved = look
  look = W.remove(look, 'top')
  look = W.equip(look, 'legs-1-woodland')
  look = W.restore(look, 'top', saved)
  const canvas = document.getElementById('player')
  W.animate(canvas, look, 1, 'walk', 0.25)
})
</script>
```

Each appearance change above returns a fresh object. `restore` copies just the requested slot and its dyes and fabric from the saved look. Use a separate saved look for each removed item. The studio holds these in memory per body. The exported JSON contains the 20 current appearance fields. For same-origin embedding, wait for the studio frame to expose `OutfitStudio`, then call its `get()` or `set(look)` methods.

| Slot | Choices before variants | Removal or reset |
|---|---:|---|
| head | 4 | Default hair |
| hat | 5 | No hat |
| top | 8 | Basic tee |
| legs | 8 | Base shorts |
| shoes | 8 | Socks |
| gloves | 3 | Bare hands |
| glasses | 4 | No glasses |
| bag | 8 | No bag |

A tactical vest occupies the top slot. It can be worn with a pack and helmet. Only one item fits a slot. The 356 catalog records include 48 base styles and their variants. The additional head values in matching sets use painted hat-and-hair combinations, with a corresponding uncovered style when the hat comes off. Body 0 is the man and body 1 is the woman. Wear is a shared visual level from 0 to 3 for the top, bottoms and footwear.

## Preview and game rendering

- `draw(canvas, look, row)` paints a standing view. `animate(canvas, look, row, key, phase)` uses a normalized phase in [0, 1]. Both reset the output canvas. Use a dedicated canvas, then composite it into the world.
- The row order is S, SE, E, NE, N, NW, W, SW. The last three are mirrored views. Use the game's existing `dir8(dx, dy)` for a screen-space direction. Keep the preceding row for a zero vector. Continuous aiming and movement logic belong to the game.
- The normal preview is 336 × 504 with feet at (168, 474). Certain wide poses shrink to fit this preview. Pass `true` as the sixth argument of `animate` for an unscaled 588 × 588 action frame with feet at (294, 474).
- For direct game use, cache the standing sheet from `sheet(look)` or an action sheet from `motionSheet(look, key)`. Generate only the current action and visible outfits. Use a bounded cache keyed by normalized look and action. Generating every possible set would waste memory.
- `motions.json` and `Wardrobe.motions` list 35 motion keys, speeds, loop flags and frame sizes. For looped sheets use frame index divided by frame count. For one-shot clips divide by frame count minus one. A held pose uses the final frame.

| Sheet | Columns | Cell | Foot anchor |
|---|---:|---|---|
| Stand | 1 | 168 × 252 | (84, 237) |
| Idle and walk | 8 | 168 × 252 | (84, 237) |
| Other actions | Per motion | 294 × 294 | (147, 237) |

All sheets use eight rows. The new idle sheet needs its own loader because the old front-only idle had 24 frames in a different layout. Four example outfits include standing, walk and run sheets. For inventory thumbnails, use the zero-based index in `catalog.json` with `thumbs-0.webp` or `thumbs-1.webp`. Each tile is 128 × 128, with x = (index % 8) × 128 and y = floor(index / 8) × 128. Always use the original catalog index after sorting or filtering.

## Verify before release

Run `node test-slots.cjs` in this folder. This exercises 712 data round trips including an unrelated change between removal and restoration. The browser example handles visual testing. Check a save, reload and second client, especially when changing an item mid-stride.

The motion previews use an articulated 2D cutout rig and painted source views. They are prototypes. Check cuffs, hips, side views, accessories and extreme poses at the game's actual scale. Some dye boundaries and limb joins remain visible. The renderer accepts a single pose key and facing at a time. Independent movement and aiming, animation blending, foot locking and in-game inventory persistence still require game-side integration.
