#!/usr/bin/env python3
"""The owner's clothing-wear pack (2026-12-16, "OpenDistrict-Wear.zip") -> client/art/people/<actor>-<clip>-wear.webp.

Each animation sheet in the pack has a mask of the same size (Wear/masks/<Actor>/<Clip>.png): red marks what a pixel is
(0 nothing, 85 the shirt, 170 the trousers, 255 the shoes), green where cloth tears first as damage grows, blue where
grime gathers. The game draws the sheets at its own scale, so each mask is scaled the same way with nearest sampling
(its values are data, not colours): the 448 px combat cells to 294 (168/256), the 256 x 384 walk and stand cells to
168 x 252. Male Death-A and Death-B are joined into one 12-frame mask, as the game's male death sheet is. The masks
sit beside the sheets they belong to, losslessly compressed, and the page loads one only when a character's clothes
show wear (kian.ts setWear, the wear itself in wear.ts).

Usage: tools/assets/wear_masks.py <the Wear folder>"""
import json
import os
import sys
from PIL import Image

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/art/people")
SCALE = 168 / 256
man = json.load(open(os.path.join(src, "manifest.json")))["actors"]


def scaled(path, cw, ch, cols, rows):
    im = Image.open(os.path.join(src, path)).convert("RGBA")
    assert im.size == (cw * cols, ch * rows), (path, im.size)
    return im.resize((round(cw * SCALE) * cols, round(ch * SCALE) * rows), Image.NEAREST)


for actor, clips in man.items():
    a = actor.lower()
    done = set()
    for clip, m in clips.items():
        if m.get("singleFacing"):
            continue   # (the idle loop is drawn by the 3D-style front figure, not from a sheet)
        if clip in ("Death-A", "Death-B"):
            if "death" in done:
                continue
            A, B = clips["Death-A"], clips["Death-B"]
            ia = scaled(A["mask"], A["width"], A["height"], A["cols"], A["rows"])
            ib = scaled(B["mask"], B["width"], B["height"], B["cols"], B["rows"])
            im = Image.new("RGBA", (ia.width + ib.width, ia.height)); im.paste(ia, (0, 0)); im.paste(ib, (ia.width, 0))
            name = "death"; done.add("death")
        else:
            im = scaled(m["mask"], m["width"], m["height"], m["cols"], m["rows"])
            name = {"Standing": "stand"}.get(clip, clip.lower())
        p = os.path.join(out, f"{a}-{name}-wear.webp")
        im.save(p, "WEBP", lossless=True, quality=100, method=6, exact=True)
        print(f"{a}-{name}-wear.webp", im.size, os.path.getsize(p) // 1024, "KB")
