# Contact sheet of cleaned sprites (from clean.json): each on dark and magenta, with id and size. Usage: contact2.py DIR OUT.png [prefix]
import json, sys
from PIL import Image, ImageDraw
d, out = sys.argv[1], sys.argv[2]
pre = sys.argv[3] if len(sys.argv) > 3 else ''
meta = json.load(open(d + '/clean.json'))
ids = [k for k in meta if k.startswith(pre)]
cell, cols = 130, 9
rows = (len(ids) + cols - 1) // cols
sheet = Image.new('RGB', (cols * cell * 2, rows * (cell + 14)), (40, 40, 40))
dr = ImageDraw.Draw(sheet)
for k, i in enumerate(ids):
    cat, name = i.split('.', 1)
    im = Image.open(f'{d}/{cat}/{name}.png').convert('RGBA')
    im.thumbnail((cell - 8, cell - 8))
    for j, bg in enumerate([(24, 27, 33), (235, 64, 200)]):
        x = (k % cols) * cell * 2 + j * cell; y = (k // cols) * (cell + 14)
        t = Image.new('RGBA', (cell, cell), bg + (255,)); t.alpha_composite(im, ((cell - im.width) // 2, (cell - im.height) // 2))
        sheet.paste(t.convert('RGB'), (x, y))
    dr.text(((k % cols) * cell * 2 + 3, (k // cols) * (cell + 14) + cell + 1), f"{i} {meta[i]['w']}x{meta[i]['h']}", fill=(230, 230, 230))
sheet.save(out); print(len(ids))
