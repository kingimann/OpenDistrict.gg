#!/usr/bin/env python3
"""The owner's walk art (2026-12-15: FullBody-Walk for the man, Female-Walk for the woman) ->
client/art/people/<body>-walk.webp and <body>-stand.webp.

The supplied sheets are 8 rows (S, SE, E, NE, N, NW, W, SW) of 256 x 384 cells, the feet at (128, 361). The game draws
the character at most ~210 px tall, so the cells are scaled to 168 x 252 (feet at 84, 237) and saved as WebP.
Both sets share one scale and anchor. Usage: fullbody_walk.py <folder> male|female"""
import sys
from PIL import Image

SCALE = 168 / 256
src, body, out = sys.argv[1], sys.argv[2], "client/art/people/"
for name, file in ((body + "-walk", "Walk.png"), (body + "-stand", "Standing.png")):
    im = Image.open(f"{src}/{file}").convert("RGBA")
    im = im.resize((round(im.width * SCALE), round(im.height * SCALE)), Image.LANCZOS)
    im.save(out + name + ".webp", "WEBP", quality=88, method=6)
    print(name, im.size)
