# A cut-out kick from the standing side view (male-stand.webp row 2, facing screen right): the leg cut at the hip and
# knee and swung (chamber, snap out, back); the arm and the body above the hips lean back. Preview only.
import sys, math
import numpy as np
from PIL import Image
out = sys.argv[1]   # usage: python3 tools/assets/kick_cutout.py <out dir>  (writes kick.gif, kick_strip.png, male-kick.webp)
K = 3                                  # work at 3x for smooth rotation
st = Image.open(__import__('os').path.join(__import__('os').path.dirname(__file__), '../../client/art/people/male-stand.webp')).convert('RGBA')
W, H = 168, 252
src = st.crop((0, 2 * H, W, 3 * H)).resize((W * K, H * K), Image.LANCZOS)
a = np.array(src).astype(np.int32)
r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
ys, xs = np.mgrid[0:H * K, 0:W * K]
HIP_Y, KNEE_Y = 148 * K, 192 * K
hip = (86 * K, HIP_Y); knee = (86 * K, KNEE_Y)
from PIL import ImageDraw
skin = (r > 150) & (g > 95) & (b < 150) & (r - b > 60)            # the arm and hand (tan)
jeans = (r < 110) & (g < 105) & (b < 130) & (np.abs(r - b) < 45)
shoe = (r > 150) & (g > 140) & (b > 130) & (r - b < 60)
leg = (al > 10) & (ys >= HIP_Y - 4 * K) & (jeans | shoe | ((al < 200) & (r < 140) & (r - b < 30)))
# the kicking leg: the jeans and shoe; where the hand hid the thigh, fill with the jeans' colour
kl = a.copy(); kl[~leg] = 0
jean = np.array([44, 42, 56, 255])
x0, x1 = 72 * K, 100 * K
hole = (ys >= HIP_Y) & (ys < KNEE_Y + 6 * K) & (xs >= x0) & (xs <= x1) & ~leg
kl[hole] = jean
thigh = kl.copy(); thigh[ys >= KNEE_Y + 9 * K] = 0
shin = kl.copy(); shin[ys < KNEE_Y - 9 * K] = 0
# the jeans' colour around the knee, for the joint
near_k = leg & jeans & (np.abs(ys - KNEE_Y) < 10 * K)
JC = tuple(int(v) for v in a[near_k][:, :3].mean(0)) if near_k.any() else (44, 42, 56)
# the leg's width at the knee (for the joint's size)
cols = np.where((leg & jeans)[KNEE_Y])[0]
KR = (cols.max() - cols.min()) / 2 if len(cols) else 12 * K
KX = (cols.max() + cols.min()) / 2 if len(cols) else 86 * K
upper = a.copy(); upper[(ys >= HIP_Y) & ~skin] = 0                  # the body above the hips, and the arm
upper[(ys >= HIP_Y) & skin & (ys > 186 * K)] = 0
support = a.copy(); support[(ys < HIP_Y) | skin] = 0                 # the leg that stays planted
im = lambda arr: Image.fromarray(arr.astype(np.uint8), 'RGBA')
PADL, PADR = 20 * K, 110 * K
def pad(arr):
    o = np.zeros((H * K, W * K + PADL + PADR, 4), dtype=arr.dtype); o[:, PADL:PADL + W * K] = arr; return o
thigh, shin, upper, support = im(pad(thigh)), im(pad(shin)), im(pad(upper)), im(pad(support))
hip = (hip[0] + PADL, hip[1]); knee = (knee[0] + PADL, knee[1])
CW = W * K + PADL + PADR
# a round hip joint so the cut never shows
def rot(img, ang, center, to):
    return img.rotate(ang, resample=Image.BICUBIC, center=center, translate=(to[0] - center[0], to[1] - center[1]))
# (thigh angle forward from straight down, shin's angle from straight down, body lean back)
FR = [(0, 0, 0), (18, -8, -3), (55, -25, -6), (82, -10, -9), (88, 70, -12), (90, 90, -14), (86, 62, -12), (45, -25, -6), (10, -4, -2)]
frames = []
for t, s, lean in FR:
    c = Image.new('RGBA', (CW, H * K), (0, 0, 0, 0))
    c.alpha_composite(support)
    tr = math.radians(t)
    kx = hip[0] + math.sin(tr) * (KNEE_Y - HIP_Y); ky = hip[1] + math.cos(tr) * (KNEE_Y - HIP_Y)
    c.alpha_composite(rot(shin, s, knee, (kx, ky)))
    # the knee: a round joint in the jeans' colour, so the bend never opens a gap
    j = Image.new('RGBA', c.size, (0, 0, 0, 0)); dj = ImageDraw.Draw(j)
    rr = KR * 0.98; dj.ellipse((kx - rr, ky - rr, kx + rr, ky + rr), fill=JC + (255,))
    c.alpha_composite(j)
    c.alpha_composite(rot(thigh, t, hip, hip))
    c.alpha_composite(rot(upper, lean, hip, hip))
    frames.append(c.resize((CW * 2 // K, H * 2), Image.LANCZOS))
# the preview: facing right and (mirrored) left, on a dark street-grey ground
fw, fh = CW * 2 // K, H * 2
def onbg(fr, flip=False):
    bg = Image.new('RGBA', (fw, fh), (34, 37, 42, 255))
    bg.paste((48, 52, 58, 255), (0, fh - 40, fw, fh))
    bg.alpha_composite(fr.transpose(Image.FLIP_LEFT_RIGHT) if flip else fr)
    return bg
seq = [onbg(f) for f in frames]
gif = [Image.new('RGBA', (fw * 2, fh)) for _ in seq]
for i, f in enumerate(frames):
    gif[i].paste(onbg(f), (0, 0)); gif[i].paste(onbg(f, True), (fw, 0))
durs = [140, 70, 70, 80, 60, 260, 80, 80, 140]
gif[0].save(out + '/kick.gif', save_all=True, append_images=gif[1:], duration=durs, loop=0, disposal=2)
strip = Image.new('RGBA', (fw * len(seq), fh)); [strip.paste(f, (i * fw, 0)) for i, f in enumerate(seq)]
strip.resize((strip.width // 2, strip.height // 2), Image.LANCZOS).save(out + '/kick_strip.png')
print('ok', len(frames))

# ---- the sheet for the game (kian.ts drawClip): 9 frames x 8 rows of 294 px cells, feet where the punch sheet has
# them. The cut-out works side-on, so rows S..NE (0-3) face right and N..SW (4-7) left; the game plays rows 2 and 6.
CELL = 294
sheet = Image.new('RGBA', (CELL * 9, CELL * 8), (0, 0, 0, 0))
for i, (t, s, lean) in enumerate(FR):
    pass
cells = []
for t, s, lean in FR:
    c = Image.new('RGBA', (CW, H * K), (0, 0, 0, 0))
    c.alpha_composite(support)
    tr = math.radians(t)
    kx = hip[0] + math.sin(tr) * (KNEE_Y - HIP_Y); ky = hip[1] + math.cos(tr) * (KNEE_Y - HIP_Y)
    c.alpha_composite(rot(shin, s, knee, (kx, ky)))
    j = Image.new('RGBA', c.size, (0, 0, 0, 0)); dj = ImageDraw.Draw(j)
    rr = KR * 0.98; dj.ellipse((kx - rr, ky - rr, kx + rr, ky + rr), fill=JC + (255,))
    c.alpha_composite(j)
    c.alpha_composite(rot(thigh, t, hip, hip))
    c.alpha_composite(rot(upper, lean, hip, hip))
    one = c.resize((CW // K, H), Image.LANCZOS)          # back to the stand's own scale (the punch sheet's)
    cell = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
    cell.alpha_composite(one, (63 - PADL // K, 0)) if 63 - PADL // K >= 0 else None
    cells.append(cell)
for i, cell in enumerate(cells):
    for row in range(8):
        sheet.paste(cell if row < 4 else cell.transpose(Image.FLIP_LEFT_RIGHT), (i * CELL, row * CELL))
sheet.save(out + '/male-kick.webp', quality=88, method=6)
print('sheet', sheet.size)
