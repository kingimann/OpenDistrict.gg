#!/usr/bin/env python3
"""The owner's movement pack (2026-12-16, "Male-Movement.zip": Carry/base/Male/<Clip>.png full sheets, one row per
direction S..SW, 448 px cells, ground point (224, 361), and their clothing masks Carry/masks/Male/<Clip>.png) ->
client/art/people/male-<name>.webp and male-<name>-wear.webp, at the game's scale (294 px cells, feet (147, 236.9)).

Walk and Run are the gait these strikes start from (Walk is "walkx", beside the older 256 x 384 walk); WalkPunch1 and 5,
WalkKick1 and 5, RunPunch1 and 5, RunKick1 and 5 are punches and kicks thrown from a walk or a run (17 frames, starting
on foot contact 1 or 5, the blow on frame 8, the support foot fixed on frames 3-13); PistolHold, PistolWalk and
PistolRun are the pistol carried standing, walking and running. Masks are scaled with nearest sampling (data).

Usage: tools/assets/movement_sprites.py <the Carry folder>"""
import json
import os
import sys
from PIL import Image

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/art/people")
man = json.load(open(os.path.join(src, "manifest.json")))["actors"]["Male"]
NAMES = {"Walk": "walkx"}
for clip, m in man.items():
    cols, rows = m["cols"], m["rows"]
    name = NAMES.get(clip, clip.lower())
    for kind, path, resample in (("", m["file"], Image.LANCZOS), ("-wear", m["mask"], Image.NEAREST)):
        full = os.path.join(src, "base", path) if kind == "" else os.path.join(src, path)
        im = Image.open(full).convert("RGBA")
        assert im.size == (448 * cols, 448 * rows), (full, im.size)
        im = im.resize((294 * cols, 294 * rows), resample)
        dst = os.path.join(out, f"male-{name}{kind}.webp")
        if kind:
            im.save(dst, "WEBP", lossless=True, quality=100, method=6, exact=True)
        else:
            im.save(dst, "WEBP", quality=84, method=6)
        print(os.path.basename(dst), im.size)
