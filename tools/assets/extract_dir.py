# Cuts objects from the directional library's sheets (plain dark or light backgrounds): the background flooded out from
# the crop's edges, only the object kept (the biggest piece, and loose parts clear of the edges), trimmed.
# Usage: extract_dir.py LIB CUTS.json OUTDIR
import json, sys, os
import numpy as np
from PIL import Image
ARGS = sys.argv[1:4]
sys.argv = sys.argv[:1] + ['x', 'y']
exec(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'clean.py')).read().split('out = {}')[0])
LIB, CUTS, OUT = ARGS
meta = {}
cache = {}
for cid, cut in json.load(open(CUTS)).items():
    sheet, x0, y0, x1, y1 = cut[:5]
    tol = cut[5] if len(cut) > 5 else 30
    if sheet not in cache:
        cache[sheet] = np.array(Image.open(os.path.join(LIB, sheet)).convert('RGBA'))
    a = cache[sheet][y0:y1, x0:x1].copy()
    info = {'bg': flood_bg(a, tol=tol)}
    info['dropped'] = keep_object(a, 1)
    a = trim(a)
    cat, name = cid.split('.', 1)
    os.makedirs(os.path.join(OUT, cat), exist_ok=True)
    Image.fromarray(a).save(os.path.join(OUT, cat, name + '.png'), optimize=True)
    meta[cid] = {'w': a.shape[1], 'h': a.shape[0], 'cut': [sheet, x0, y0, x1, y1], **info}
json.dump(meta, open(os.path.join(OUT, 'clean.json'), 'w'), indent=1)
print(len(meta))
