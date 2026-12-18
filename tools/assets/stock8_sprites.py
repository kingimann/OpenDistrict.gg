#!/usr/bin/env python3
"""The owner's 8-way sprite pack ("OpenDistrict-8Way-Sprites": animations.json, <look>/<clip>-<page>.webp, 294 px cells,
pivot (147, 237), rows S..SW) -> client/art/people/<body>-<clip>.webp and <body>-<clip>-wear.webp for the clips the
game's own sheets lack: crouch-walking in every direction (crouchwalk, crouchwalkback, crouchwalkleft,
crouchwalkright and the pistol's pistolcrouchwalk*) and getting up off the ground (getup, pistolgetup).

The pack's cells and pivot match the game's (294 px, feet (147, 236.9)), but its stock figure is drawn a little smaller
and its soles sit higher: each cell is scaled by 1.04 about the pivot and moved 3 px down so its feet and size match
the game's standing sheets. A clip's pages are joined into one strip per row (drawClip counts frames by width).

The pack has no clothing masks, so one is made for each sheet: each opaque pixel is classed as shirt, trousers or shoes
(or skin, hair and the gun: none) by its colour (the garment colours of the game's own masks for that body), with a
steady tear threshold (green) and grime that gathers toward the ground (blue). Both are
functions of the class and the height above the feet only, so nothing shimmers from frame to frame when worn.

Usage: tools/assets/stock8_sprites.py <the OpenDistrict-8Way-Sprites folder> [--masks] (--masks: only the masks again,
from the sheets already in client/art/people)"""
import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

src = sys.argv[1]
out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../client/art/people")
CELL, PX, PY = 294, 147, 237
SCALE, DROP = 1.04, 3
CLIPS = ["crouchwalk", "crouchwalkback", "crouchwalkleft", "crouchwalkright",
         "pistolcrouchwalk", "pistolcrouchwalkback", "pistolcrouchwalkleft", "pistolcrouchwalkright",
         "getup", "pistolgetup"]
anim = json.load(open(os.path.join(src, "animations.json")))
assert anim["cell"] == [CELL, CELL], anim["cell"]


def fit(cell: Image.Image) -> Image.Image:
    big = cell.resize((round(CELL * SCALE), round(CELL * SCALE)), Image.LANCZOS)
    o = Image.new("RGBA", (CELL, CELL))
    o.paste(big, (round(PX - PX * SCALE), round(PY - PY * SCALE) + DROP))
    return o


# Garment colours by body (PIL HSV, 0-255), read off the game's own masks: the man's orange shirt, the woman's teal
# one, the navy trousers, the white shoes. Skin, hair and the gun match none of them.
SHIRT = {"male": (4, 22, 185), "female": (108, 152, 110)}


def classes(a: np.ndarray, body: str) -> np.ndarray:
    hsv = np.asarray(Image.fromarray(a[..., :3]).convert("HSV")).astype(int)
    H, S, V = hsv[..., 0], hsv[..., 1], hsv[..., 2]
    lo, hi, smin = SHIRT[body]
    c = np.zeros(H.shape, np.uint8)
    c[(H >= lo) & (H <= hi) & (S >= smin) & (V > 60)] = 1
    c[(H >= 140) & (H <= 225) & (S >= 35) & (S <= 140) & (V < 110)] = 2
    c[(S < 48) & (V > 105)] = 3
    c[a[..., 3] < 40] = 0
    # (a majority filter drops specks: an ear's shadow, a highlight on the hair)
    im = Image.fromarray(c * 80).filter(ImageFilter.ModeFilter(7)).filter(ImageFilter.ModeFilter(5))
    c = (np.asarray(im) // 80).astype(np.uint8)
    c[a[..., 3] < 40] = 0
    return c


def mask(sheet: Image.Image, body: str) -> Image.Image:
    a = np.asarray(sheet)
    cls = np.zeros(a.shape[:2], np.uint8)
    for r in range(0, a.shape[0], CELL):   # (cell by cell, so the filter never crosses a frame's edge)
        for x in range(0, a.shape[1], CELL):
            cls[r:r + CELL, x:x + CELL] = classes(a[r:r + CELL, x:x + CELL], body)
    y = np.arange(a.shape[0]) % CELL
    up = np.clip((PY - y) / 190.0, 0, 1)[:, None] * np.ones((1, a.shape[1]))   # 0 at the feet, 1 at the head
    m = np.zeros(a.shape, np.uint8)
    m[..., 0] = (cls * 85).astype(np.uint8)
    # (no tears: without the pack's own cloth layout a tear could only be painted frame by frame, and would shimmer
    # as the character moves; a worn garment here fades, scuffs and gathers grime instead)
    m[..., 1] = np.where(cls > 0, 240 + 14 * up, 0).astype(np.uint8)
    m[..., 2] = np.where(cls > 0, 200 - 120 * up, 0).astype(np.uint8)       # (grime gathers toward the ground)
    m[..., 3] = np.where(cls > 0, 255, 0).astype(np.uint8)
    return Image.fromarray(m, "RGBA")


masks_only = "--masks" in sys.argv[2:]
for body in ("male", "female"):
    for clip in CLIPS:
        dst = os.path.join(out, f"{body}-{clip}.webp")
        if masks_only:
            mask(Image.open(dst).convert("RGBA"), body).save(os.path.join(out, f"{body}-{clip}-wear.webp"), "WEBP", lossless=True, quality=100, method=6, exact=True)
            print(os.path.basename(dst), "mask")
            continue
        c = anim["clips"][clip]
        n = c["frames"]
        sheet = Image.new("RGBA", (CELL * n, CELL * 8))
        for p in c["pages"]:
            page = Image.open(os.path.join(src, f"stock-{body}", p["file"])).convert("RGBA")
            assert page.size == (CELL * p["count"], CELL * 8), (p["file"], page.size)
            for r in range(8):
                for i in range(p["count"]):
                    cell = page.crop((i * CELL, r * CELL, i * CELL + CELL, r * CELL + CELL))
                    sheet.paste(fit(cell), ((p["offset"] + i) * CELL, r * CELL))
        sheet.save(dst, "WEBP", quality=84, method=6)
        mask(sheet, body).save(os.path.join(out, f"{body}-{clip}-wear.webp"), "WEBP", lossless=True, quality=100, method=6, exact=True)
        print(os.path.basename(dst), sheet.size, os.path.getsize(dst) // 1024, "KB")
