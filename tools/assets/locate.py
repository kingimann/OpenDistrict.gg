# Where each of the pack's crops was cut from source sheet 1: masked template matching (the crop's opaque pixels against
# the sheet) by FFT correlation, on greyscale. Writes cuts for them (with a small margin) into cuts_pack.json.
import json, sys
import numpy as np
from PIL import Image
PACK, OUT = sys.argv[1], sys.argv[2]
sheet = np.array(Image.open(PACK + '/source/a_large_isometric_asset_sheet_on_a_transparent_che.png').convert('L')).astype(np.float64)
H, W = sheet.shape
F = lambda x: np.fft.rfft2(x, s=(H, W))
I1, I2 = F(sheet), F(sheet * sheet)
cuts = {}
for e in json.load(open(PACK + '/assets.json')):
    t = np.array(Image.open(PACK + '/' + e['file']).convert('RGBA')).astype(np.float64)
    m = (t[..., 3] > 200).astype(np.float64)
    g = t[..., :3].mean(2) * m
    h, w = m.shape
    # SSD(x, y) = sum m*I^2 - 2 sum m*T*I + sum m*T^2, correlations as convolutions with the flipped template
    Mf = F(m[::-1, ::-1]); Tf = F(g[::-1, ::-1])
    a = np.fft.irfft2(I2 * Mf, s=(H, W)); b = np.fft.irfft2(I1 * Tf, s=(H, W))
    ssd = a - 2 * b + (g * g).sum()
    ssd = ssd[h - 1:, w - 1:]          # valid placements: top-left at (y, x)
    y, x = np.unravel_index(np.argmin(ssd), ssd.shape)
    err = ssd[y, x] / max(1, m.sum())
    cuts[e['id']] = [1, int(x) - 3, int(y) - 3, int(x + w) + 3, int(y + h) + 3]
    print(e['id'], x, y, round(float(err), 1))
json.dump(cuts, open(OUT, 'w'), indent=1)
