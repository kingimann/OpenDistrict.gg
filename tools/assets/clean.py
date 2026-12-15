# Cleans the asset pack's draft sprites (and cuts new ones from its source sheets) into game-ready transparent PNGs.
#   * checkerboard remnants (the "transparent" checker of source sheet 1, two light greys alternating in squares) are
#     made transparent where both colours alternate in a small window, so plain white parts of an object stay;
#   * a sheet's plain background (sheet 2's navy, sheet 3's grey) is removed by flooding in from the crop's edges;
#   * only the object is kept: the largest piece of the alpha mask (pieces close to it join it), so neighbours that
#     were cut into the crop (a slice of the next object) go;
#   * the result is trimmed to the object with a 2 px margin.
# Usage: clean.py PACK OUTDIR  (writes OUTDIR/<category>/<name>.png and OUTDIR/clean.json with sizes)
import json, sys, os
from collections import deque
import numpy as np
from PIL import Image

PACK, OUT = sys.argv[1], sys.argv[2]

def label(mask):
    """Connected pieces of a boolean mask (8-neighbour), as an int array (0 = none) and the piece sizes."""
    h, w = mask.shape
    lab = np.zeros((h, w), np.int32)
    sizes = [0]
    n = 0
    for y0 in range(h):
        row = mask[y0]
        for x0 in np.nonzero(row & (lab[y0] == 0))[0]:
            if lab[y0, x0]:
                continue
            n += 1
            q = deque([(y0, x0)])
            lab[y0, x0] = n
            c = 0
            while q:
                y, x = q.popleft()
                c += 1
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        yy, xx = y + dy, x + dx
                        if 0 <= yy < h and 0 <= xx < w and mask[yy, xx] and not lab[yy, xx]:
                            lab[yy, xx] = n
                            q.append((yy, xx))
            sizes.append(c)
    return lab, sizes

def dilate(mask, r):
    out = mask.copy()
    for dy in range(-r, r + 1):
        for dx in range(-r, r + 1):
            if dy * dy + dx * dx > r * r:
                continue
            sh = np.zeros_like(mask)
            ys = slice(max(dy, 0), mask.shape[0] + min(dy, 0)); yd = slice(max(-dy, 0), mask.shape[0] + min(-dy, 0))
            xs = slice(max(dx, 0), mask.shape[1] + min(dx, 0)); xd = slice(max(-dx, 0), mask.shape[1] + min(-dx, 0))
            sh[ys, xs] = mask[yd, xd]
            out |= sh
    return out

def remove_checker(a):
    """Checkerboard remnants: low-saturation pixels near the checker's two greys, where both alternate nearby."""
    rgb = a[..., :3].astype(int)
    sat = rgb.max(2) - rgb.min(2)
    v = rgb.mean(2)
    hi = (sat < 10) & (v >= 248)
    lo = (sat < 12) & (v >= 208) & (v <= 242)
    ck = hi | lo
    h, w = ck.shape
    r = 12
    # windowed shares via integral images
    def box(m):
        s = np.pad(m.astype(np.int32), ((1, 0), (1, 0))).cumsum(0).cumsum(1)
        y0 = np.clip(np.arange(h) - r, 0, h); y1 = np.clip(np.arange(h) + r + 1, 0, h)
        x0 = np.clip(np.arange(w) - r, 0, w); x1 = np.clip(np.arange(w) + r + 1, 0, w)
        return s[y1][:, x1] - s[y0][:, x1] - s[y1][:, x0] + s[y0][:, x0], (y1 - y0)[:, None] * (x1 - x0)[None, :]
    nhi, area = box(hi)
    nlo, _ = box(lo)
    checker = ck & (nhi > area * 0.15) & (nlo > area * 0.15) & ((nhi + nlo) > area * 0.6)
    a[checker, 3] = 0
    return int(checker.sum())

def flood_checker(a):
    """Sheet 1's fake transparency: flood from the edges through pixels of either checker grey."""
    rgb = a[..., :3].astype(int)
    sat = rgb.max(2) - rgb.min(2); v = rgb.mean(2)
    near = (sat < 14) & (v >= 208)
    h, w = near.shape
    seen = np.zeros((h, w), bool); q = deque()
    for y in range(h):
        for x in (0, w - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < h and 0 <= xx < w and near[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    a[seen, 3] = 0
    return int(seen.sum())

def decheck(a, sq=8):
    """Sheet 1's checkerboard under shadows and behind glass: 8 px squares, light where (x//8 + y//8) is even. The grid's
    phase is found from the crop itself (the pack's crops do not say where they were cut). Every flat 8x8 cell that is
    lighter or darker than its neighbouring cells the way the checker alternates is background seen through something:
    plain background goes; under a shadow it becomes a soft shadow (black, part transparent); behind glass the glass's
    own tint is kept, part transparent."""
    h, w = a.shape[:2]
    rgb = a[..., :3].astype(float)
    v = rgb.mean(2)
    sat = rgb.max(2) - rgb.min(2)
    vis = a[..., 3] > 0
    yy, xx = np.mgrid[0:h, 0:w]
    best = None
    for py in range(0, 2 * sq, 2):
        for px in range(0, 2 * sq, 2):
            light = (((xx + px) // sq + (yy + py) // sq) % 2) == 0
            m = vis & (sat < 16)
            if m.sum() < 50:
                continue
            sc = v[m & light].mean() - v[m & ~light].mean() if (m & light).any() and (m & ~light).any() else 0
            if best is None or sc > best[0]:
                best = (sc, px, py)
    if not best or best[0] < 4:
        return 0
    _, px, py = best
    light = (((xx + px) // sq + (yy + py) // sq) % 2) == 0
    sign = np.where(light, 1.0, -1.0)
    # the checker's own greys here: the brightest low-sat pixels of each kind
    lowsat = vis & (sat < 14)
    bl = np.percentile(v[lowsat & light], 95) if (lowsat & light).sum() > 20 else 254.0
    bd = np.percentile(v[lowsat & ~light], 95) if (lowsat & ~light).sum() > 20 else 220.0
    if bl - bd < 8:
        bl, bd = 254.0, 220.0
    step = (bl - bd) / bl                    # the relative step between the two greys (kept under a shadow)
    votes = np.zeros((h, w)); seen = np.zeros((h, w))
    for dy, dx in ((0, sq), (0, -sq), (sq, 0), (-sq, 0)):
        sh = np.full((h, w), np.nan)
        ys = slice(max(0, -dy), h - max(0, dy)); yd = slice(max(0, dy), h - max(0, -dy) if max(0, -dy) else h)
        xs = slice(max(0, -dx), w - max(0, dx)); xd = slice(max(0, dx), w - max(0, -dx) if max(0, -dx) else w)
        sh[ys, xs] = v[yd, xd]
        ok = ~np.isnan(sh)
        rel = np.where(ok, (v - np.nan_to_num(sh)) / np.maximum(v, 1) * sign, 0)
        seen += ok
        votes += ok & (rel > step * 0.5) & (rel < step * 2.2)
    hit = vis & (votes >= 2)
    base = np.where(light, bl, bd)
    f = v / base
    plain = hit & (sat < 14)
    glass = hit & (sat >= 14)
    gone = plain & (f > 0.94)
    shadow = plain & ~gone
    a[gone, 3] = 0
    a[shadow, 0:3] = (18, 20, 26)
    a[shadow, 3] = np.clip((1 - f[shadow]) * 1.15 * 255, 0, 255).astype(np.uint8)
    al = 0.5
    g = (rgb[glass] - (1 - al) * base[glass][:, None]) / al
    a[glass, 0:3] = np.clip(g, 0, 255).astype(np.uint8)
    a[glass, 3] = np.uint8(al * 255)
    return int(hit.sum())

def flood_checker(a):
    """Sheet 1's fake transparency: flood from the edges through pixels of either checker grey."""
    rgb = a[..., :3].astype(int)
    sat = rgb.max(2) - rgb.min(2); v = rgb.mean(2)
    near = (sat < 14) & (v >= 208)
    h, w = near.shape
    seen = np.zeros((h, w), bool); q = deque()
    for y in range(h):
        for x in (0, w - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < h and 0 <= xx < w and near[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    a[seen, 3] = 0
    return int(seen.sum())

def decheck(a, sq=8):
    """Sheet 1's checkerboard under shadows and behind glass: 8 px squares, light where (x//8 + y//8) is even. The grid's
    phase is found from the crop itself (the pack's crops do not say where they were cut). Every flat 8x8 cell that is
    lighter or darker than its neighbouring cells the way the checker alternates is background seen through something:
    plain background goes; under a shadow it becomes a soft shadow (black, part transparent); behind glass the glass's
    own tint is kept, part transparent."""
    h, w = a.shape[:2]
    rgb = a[..., :3].astype(float)
    v = rgb.mean(2)
    sat = rgb.max(2) - rgb.min(2)
    vis = a[..., 3] > 0
    yy, xx = np.mgrid[0:h, 0:w]
    best = None
    for py in range(0, 2 * sq, 2):
        for px in range(0, 2 * sq, 2):
            light = (((xx + px) // sq + (yy + py) // sq) % 2) == 0
            m = vis & (sat < 16)
            if m.sum() < 50:
                continue
            sc = v[m & light].mean() - v[m & ~light].mean() if (m & light).any() and (m & ~light).any() else 0
            if best is None or sc > best[0]:
                best = (sc, px, py)
    if not best or best[0] < 4:
        return 0
    _, px, py = best
    cx = (xx + px) // sq
    cy = (yy + py) // sq
    ncx, ncy = cx.max() + 1, cy.max() + 1
    # per cell: mean colour, spread, coverage
    cid = cy * ncx + cx
    n = np.bincount(cid.ravel(), vis.ravel(), ncx * ncy)
    sv = np.bincount(cid.ravel(), (v * vis).ravel(), ncx * ncy)
    sv2 = np.bincount(cid.ravel(), (v * v * vis).ravel(), ncx * ncy)
    ss = np.bincount(cid.ravel(), (sat * vis).ravel(), ncx * ncy)
    mean = np.where(n > 0, sv / np.maximum(n, 1), np.nan).reshape(ncy, ncx)
    sd = np.sqrt(np.maximum(0, np.where(n > 0, sv2 / np.maximum(n, 1), 0).reshape(ncy, ncx) - np.nan_to_num(mean) ** 2))
    msat = np.where(n > 0, ss / np.maximum(n, 1), 0).reshape(ncy, ncx)
    full = (n.reshape(ncy, ncx) >= sq * sq * 0.8)
    par = np.fromfunction(lambda j, i: ((i + j) % 2 == 0), (ncy, ncx))   # light cells
    flat = full & (sd < 7)
    # the checker's own two greys here (unshadowed): the lightest flat low-sat cells of each kind
    lit = flat & (msat < 14)
    bl = np.nanpercentile(mean[lit & par], 90) if (lit & par).sum() > 2 else 254.0
    bd = np.nanpercentile(mean[lit & ~par], 90) if (lit & ~par).sum() > 2 else 220.0
    if bl - bd < 8:
        return 0
    base = np.where(par, bl, bd)
    ratio = mean / base
    # alternation: neighbours (4-way) of the other kind differ the same way, i.e. their ratios agree with this one
    hit = np.zeros_like(flat)
    for j in range(ncy):
        for i in range(ncx):
            if not flat[j, i]:
                continue
            agree = 0
            for dj, di in ((0, 1), (0, -1), (1, 0), (-1, 0)):
                jj, ii = j + dj, i + di
                if 0 <= jj < ncy and 0 <= ii < ncx and flat[jj, ii]:
                    # same darkening on both kinds, but the raw values still differ by the checker's step
                    if abs(ratio[j, i] - ratio[jj, ii]) < 0.05 and abs(mean[j, i] - mean[jj, ii]) > (bl - bd) * 0.35 * ratio[j, i]:
                        agree += 1
            hit[j, i] = agree >= 2
    cnt = 0
    for j in range(ncy):
        for i in range(ncx):
            if not hit[j, i]:
                continue
            m = (cy == j) & (cx == i) & vis
            f = float(ratio[j, i])
            if msat[j, i] < 14:
                if f > 0.95:
                    a[m, 3] = 0
                else:   # a shadow: black, as dark as it darkened the checker
                    a[m, 0:3] = (18, 20, 26)
                    a[m, 3] = np.uint8(min(255, max(0, (1 - f) * 1.15 * 255)))
            else:       # glass: take the checker out, keep the tint, part see-through
                al = 0.5
                g = (rgb[m] - (1 - al) * base[j, i]) / al
                a[m, 0:3] = np.clip(g, 0, 255).astype(np.uint8)
                a[m, 3] = np.uint8(al * 255)
            cnt += int(m.sum())
    return cnt

def flood_bg(a, tol=26):
    """A plain background: flood from the edges through pixels near the edge colour."""
    rgb = a[..., :3].astype(int)
    h, w = rgb.shape[:2]
    edge = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    bg = np.median(edge, 0)
    near = (np.abs(rgb - bg).max(2) < tol) & (a[..., 3] > 0)
    seen = np.zeros((h, w), bool)
    q = deque()
    for y in range(h):
        for x in (0, w - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    for x in range(w):
        for y in (0, h - 1):
            if near[y, x] and not seen[y, x]: seen[y, x] = True; q.append((y, x))
    while q:
        y, x = q.popleft()
        for yy, xx in ((y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)):
            if 0 <= yy < h and 0 <= xx < w and near[yy, xx] and not seen[yy, xx]:
                seen[yy, xx] = True; q.append((yy, xx))
    a[seen, 3] = 0
    # soften the new edge: pixels next to removed background that are close to its colour become part-transparent
    ring = dilate(seen, 1) & ~seen
    d = np.abs(rgb - bg).max(2)
    a[ring, 3] = np.minimum(a[ring, 3], np.clip(d[ring] * 255 // (tol * 2), 0, 255)).astype(np.uint8)
    return int(seen.sum())

def keep_object(a, join=1, min_share=0.02):
    """The object: the biggest piece of the mask, and other pieces of some size that do not touch the crop's edges
    (a chair standing apart from its table stays; a slice of the neighbouring object, cut by the crop's edge, goes)."""
    mask = a[..., 3] > 24
    if not mask.any():
        return 0
    lab, sizes = label(dilate(mask, join) if join else mask)
    main = int(np.argmax(sizes))
    keep = (lab == main)
    h, w = mask.shape
    for k in range(1, len(sizes)):
        if k == main or sizes[k] < sizes[main] * min_share:
            continue
        ys, xs = np.nonzero(lab == k)
        if ys.min() <= 1 or xs.min() <= 1 or xs.max() >= w - 2 or ys.max() >= h - 2:
            continue
        keep |= (lab == k)
    dropped = int((mask & ~keep).sum())
    a[~keep, 3] = 0
    return dropped

def trim(a, pad=2):
    ys, xs = np.nonzero(a[..., 3] > 8)
    if len(ys) == 0:
        return a
    y0, y1, x0, x1 = max(0, ys.min() - pad), min(a.shape[0], ys.max() + pad + 1), max(0, xs.min() - pad), min(a.shape[1], xs.max() + pad + 1)
    return a[y0:y1, x0:x1]

def clean(a, bg=False, checker=True, join=1, sheet1=False):
    info = {}
    if bg: info['bg'] = flood_bg(a)
    if checker: info['decheck'] = decheck(a)
    if sheet1: info['flood'] = flood_checker(a)
    if checker: info['checker'] = remove_checker(a)
    info['dropped'] = keep_object(a, join)
    return trim(a), info

out = {}
os.makedirs(OUT, exist_ok=True)
# 1. the pack's own crops
for e in json.load(open(os.path.join(PACK, 'assets.json'))):
    a = np.array(Image.open(os.path.join(PACK, e['file'])).convert('RGBA'))
    a, info = clean(a, join=1)
    cat, name = e['id'].split('.', 1)
    os.makedirs(os.path.join(OUT, cat), exist_ok=True)
    Image.fromarray(a).save(os.path.join(OUT, cat, name + '.png'), optimize=True)
    out[e['id']] = {'w': a.shape[1], 'h': a.shape[0], **info}
# 2. new cuts from the source sheets: id -> (sheet, x0, y0, x1, y1, plain background?)
SHEETS = {1: 'a_large_isometric_asset_sheet_on_a_transparent_che.png', 2: 'a_clean_isometric_isometric_like_game_asset_sheet.png',
          3: 'a_large_sprite_sheet_style_game_assets_sheet_on_a.png'}
# the pack's crops found on sheet 1 (locate.py), cut again with the full background so its checker can be taken out
# under shadows and glass; those that did not match well keep the pack's crop; the hand-placed cuts win
POOR = {'inventory.keys', 'inventory.folder', 'street.recycling_bin', 'inventory.card', 'food.pizza', 'food.burger', 'food.fries',
        'inventory.cash', 'furniture.plant', 'inventory.envelope', 'street.bollard', 'inventory.coins'}
CUTS = {k: v for k, v in json.load(open(os.path.join(os.path.dirname(__file__), 'cuts_pack.json'))).items() if k not in POOR}
CUTS.update(json.load(open(os.path.join(os.path.dirname(__file__), 'cuts.json'))))
for cid, (sheet, x0, y0, x1, y1) in CUTS.items():
    src = np.array(Image.open(os.path.join(PACK, 'source', SHEETS[sheet])).convert('RGBA'))
    a = src[y0:y1, x0:x1].copy()
    a, info = clean(a, bg=(sheet != 1), checker=(sheet == 1), join=1, sheet1=(sheet == 1))
    cat, name = cid.split('.', 1)
    os.makedirs(os.path.join(OUT, cat), exist_ok=True)
    Image.fromarray(a).save(os.path.join(OUT, cat, name + '.png'), optimize=True)
    out[cid] = {'w': a.shape[1], 'h': a.shape[0], 'cut': [sheet, x0, y0, x1, y1], **info}
json.dump(out, open(os.path.join(OUT, 'clean.json'), 'w'), indent=1)
print(len(out), 'sprites')
