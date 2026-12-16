#!/usr/bin/env python3
"""The updated punch and kick from the owner's wear pack (2026-12-16, "OpenDistrict-Wear.zip": Wear/base/<Actor>/Punch.png
and Kick.png, full 9-frame sheets, one row per direction S..SW, 448 px cells, ground point (224, 361)) ->
client/art/people/<actor>-punch.webp and <actor>-kick.webp, at the game's scale (294 px cells, feet at (147, 236.9)).
Their masks come from wear_masks.py.

Usage: tools/assets/attack_sheets.py <the Wear folder>"""
import os
import sys
from PIL import Image

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/art/people")
for actor in ("Male", "Female"):
    for clip in ("Punch", "Kick"):
        im = Image.open(os.path.join(src, "base", actor, f"{clip}.png")).convert("RGBA")
        assert im.size == (448 * 9, 448 * 8), im.size
        im = im.resize((294 * 9, 294 * 8), Image.LANCZOS)
        name = f"{actor.lower()}-{clip.lower()}.webp"
        im.save(os.path.join(out, name), "WEBP", quality=84, method=6)
        print(name, im.size)
