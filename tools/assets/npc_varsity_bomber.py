#!/usr/bin/env python3
"""Two more passer-by looks (the owner's "apply all" of the unused animations): the varsity man and the bomber-jacket
woman -> client/art/people/npc/<look>-walk.webp and <look>-stand.webp, in the walk's format (kian.ts: 8 rows S, SE, E,
NE, N, NW, W, SW of 8 frames, 168 x 252 cells, the feet at (84, 236.9), the figure about 215 px tall).

 - varsity-male: Varsity-8Way (single 576 px frames, clips.json): the walk (20 frames, 8 kept) and the idle's first frame.
 - bomber-female: the 8-way sheets (OpenDistrict-Sprite-Sheets, 294 px cells, the feet at (147, 237), the walk's scale)
   have no forward walk, only side steps: each row of the walk is the side step that moves that way, facing the shops
   (NE) for along the street (rows SE and NW: window shopping), else facing the camera as much as it can; the stand is
   the side step's first frame in each row.
Usage: npc_varsity_bomber.py <assets3/mo folder>"""
import json
import sys
from PIL import Image

src, out = sys.argv[1], "client/art/people/npc/"
CW, CH, FX, FY = 168, 252, 84, 236.9


def cell(im, sx, sy, scale, px, py):
    """A 168 x 252 cell from `im` with its point (px, py) at the feet, scaled."""
    c = Image.new("RGBA", (CW, CH))
    w, h = round(im.width * scale), round(im.height * scale)
    r = im.resize((w, h), Image.LANCZOS) if scale != 1 else im
    c.paste(r, (round(FX - px * scale), round(FY - py * scale)), r)
    return c


def save(name, rows):
    sheet = Image.new("RGBA", (CW * max(len(r) for r in rows), CH * len(rows)))
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            sheet.paste(c, (x * CW, y * CH))
    sheet.save(out + name + ".webp", "WEBP", quality=86, method=6)
    print(name, sheet.size)


# ---- varsity: 576 px frames, the feet's bottom at about y 456 (the idle facing S: 26 .. 458 tall for a 219 px figure)
clips = json.load(open(f"{src}/Varsity-8Way/clips.json"))["clips"]
walk = clips["walk"]["frames"]
keep = [walk[round(i * len(walk) / 8)] for i in range(8)]
VS, VPX, VPY = 219 / (458 - 26), 287, 456
frame = lambda f, r: Image.open(f"{src}/Varsity-8Way/frames/{f}-{r}.webp").convert("RGBA")
save("varsity-male-walk", [[cell(frame(f, r), 0, 0, VS, VPX, VPY) for f in keep] for r in range(8)])
save("varsity-male-stand", [[cell(frame(clips["idle"]["frames"][0], r), 0, 0, VS, VPX, VPY)] for r in range(8)])

# ---- bomber: side steps (294 px cells, 12 frames a row)
sheets = {n: Image.open(f"{src}/OpenDistrict-Sprite-Sheets/sprites/bomber-female/{n}.webp").convert("RGBA") for n in ("walkleft", "walkright")}
def sc(n, f, r):
    return cell(sheets[n].crop((f * 294, r * 294, f * 294 + 294, r * 294 + 294)), 0, 0, 1, 147, 237)
# rows clockwise on the screen from S: a step to the right of facing f goes f - 2, to the left f + 2 (mod 8)
toward_camera = lambda f: min((f - 0) % 8, (0 - f) % 8)
rows = []
for d in range(8):
    if d in (1, 5):
        n, f = ("walkright", 3) if d == 1 else ("walkleft", 3)
    else:
        opts = [("walkleft", (d - 2) % 8), ("walkright", (d + 2) % 8)]
        n, f = min(opts, key=lambda o: toward_camera(o[1]))
    rows.append([sc(n, round(i * 12 / 8), f) for i in range(8)])
save("bomber-female-walk", rows)
save("bomber-female-stand", [[sc("walkleft", 0, r)] for r in range(8)])
