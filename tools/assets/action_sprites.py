#!/usr/bin/env python3
"""The owner's action pack (2026-12-16, "OpenDistrict-Frames.zip") -> client/art/people/<actor>-<clip>.webp + clips.json.

The pack is single PNG frames, Frames/<Actor>/<Clip>/<DIR>_<NN>.png, 448 x 448 with the ground point at (224, 361),
directions S, SE, E, NE, N, NW, W, SW (Frames/animations.json gives each clip's frames, fps, end and event frame).
Like the earlier combat art (combat_sprites.py) each clip becomes one sheet: a row per direction, a column per frame,
scaled 168/256 to 294 x 294 cells with the feet at (147, 236.9), so kian.ts drawClip draws it where the walk stands.
clips.json keeps the timing for the page (frames, fps, end, event), by actor and clip, in lower case.

Usage: tools/assets/action_sprites.py <the Frames folder>"""
import json
import os
import sys
from PIL import Image

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/art/people")
SCALE = 168 / 256
CELL = 448
DIRS = ["S", "SE", "E", "NE", "N", "NW", "W", "SW"]
meta = json.load(open(os.path.join(src, "animations.json")))
assert meta["frameSize"] == [448, 448] and meta["pivotPx"] == [224, 361] and meta["directions"] == DIRS
manifest = {}
cell = round(CELL * SCALE)
for actor, clips in meta["actors"].items():
    a = actor.lower()
    manifest[a] = {}
    for clip, m in clips.items():
        n = m["frames"]
        sheet = Image.new("RGBA", (cell * n, cell * 8))
        for r, d in enumerate(DIRS):
            for f in range(n):
                p = os.path.join(src, m["file"].replace("{direction}", d).replace("{frame:02}", f"{f:02}"))
                im = Image.open(p).convert("RGBA")
                assert im.size == (CELL, CELL), p
                sheet.paste(im.resize((cell, cell), Image.LANCZOS), (f * cell, r * cell))
        name = f"{a}-{clip.lower()}.webp"
        sheet.save(os.path.join(out, name), "WEBP", quality=84, method=6)
        manifest[a][clip.lower()] = {"frames": n, "fps": m["fps"], "end": m["end"], "event": m["eventFrame"]}
        print(name, sheet.size)
json.dump(manifest, open(os.path.join(out, "clips.json"), "w"), indent=1)
print("clips.json")
