#!/usr/bin/env python3
"""The owner's combat art (2026-12-16, "Male-Combat") -> client/art/people/<body>-punch.webp and <body>-death.webp.

The supplied cells are 448 x 448 with the feet at (224, 361), at the walk art's scale (tools/assets/fullbody_walk.py),
8 rows (S, SE, E, NE, N, NW, W, SW). They are scaled like the walk (168/256): cells 294 x 294, feet at (147, 236.9).
Punch: 9 frames (impact on frame 4). Death: 12 frames, Death-A then Death-B, one sheet here. Hurt (Male-Hurt):
8 frames at 15 fps. Surrender (Male-Surrender): 9 frames, hands up, held. Victory and Defeat (Male-Results): 9 frames at 10 fps, held. Each clip is converted when its sheets are in the folder given.
Usage: combat_sprites.py <folder> male""" 
import sys
from PIL import Image

SCALE = 168 / 256
src, body, out = sys.argv[1], sys.argv[2], "client/art/people/"
CELL = 448
def sheet(files_cols, frames):
    full = Image.new("RGBA", (CELL * frames, CELL * 8))
    x = 0
    for f, cols in files_cols:
        full.paste(Image.open(f"{src}/{f}").convert("RGBA"), (x, 0))
        x += CELL * cols
    return full
import os
for name, parts, frames in (("punch", [("Punch.png", 9)], 9), ("death", [("Death-A.png", 6), ("Death-B.png", 6)], 12), ("hurt", [("Hurt.png", 8)], 8), ("surrender", [("Surrender.png", 9)], 9),
                           ("victory", [("Victory.png", 9)], 9), ("defeat", [("Defeat.png", 9)], 9)):
    if not all(os.path.exists(f"{src}/{f}") for f, _ in parts):
        continue
    im = sheet(parts, frames)
    cell = round(CELL * SCALE)
    im = im.resize((cell * frames, cell * 8), Image.LANCZOS)
    im.save(f"{out}{body}-{name}.webp", "WEBP", quality=86, method=6)
    print(name, im.size)
