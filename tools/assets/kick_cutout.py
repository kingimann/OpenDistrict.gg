# A cut-out kick for all 8 directions (owner, 2026-12-16: "create a kick animation", "its slow, i cant kick all
# directions"). From each standing pose (client/art/people/male-stand.webp, rows S, SE, E, NE, N, NW, W, SW) the kicking
# leg is cut at the hip and the knee and swung through a front kick in 3D: forward is that row's facing, so on the side
# rows the leg swings across the screen, facing the camera it comes toward you (foreshortened), facing away it goes
# into the screen. The thigh and shin meet at a round knee in the jeans' colour (no gap when it bends); the body above
# the hips leans back on the side views.
#
# Usage: python3 tools/assets/kick_cutout.py <out dir>   -> male-kick.webp (9 frames x 8 rows of 294 px cells, feet
# where the punch sheet has them), kick_strip.png (a preview of every row) and kick.gif (each row animated).
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw
out = sys.argv[1]
HERE = os.path.dirname(os.path.abspath(__file__))
STAND = Image.open(os.path.join(HERE, '../../client/art/people/male-stand.webp')).convert('RGBA')
K = 3                          # work at 3x
W, H = 168, 252
HIP_Y, KNEE_Y, FOOT_Y = 148, 192, 244
PADL, PADR, PADT = 60, 60, 40  # room for the leg to swing (1x)
CW, CH = W + PADL + PADR, H + PADT
CELL = 294
# per row: the kicking leg's columns (1x) and which way is forward
STRIP = {0: (55, 83), 1: (82, 110), 2: (72, 102), 3: (82, 110), 4: (55, 83), 5: (57, 86), 6: (65, 96), 7: (57, 86)}
# (thigh angle forward from straight down, shin angle, lean back) for the 9 frames: up, chamber, snap out, hold, back
FR = [(0, 0, 0), (25, -10, -3), (60, -25, -6), (85, -5, -9), (90, 75, -12), (90, 90, -14), (80, 50, -11), (40, -20, -6), (8, -4, -2)]

def affine_place(seg, joint_src, joint_dst, v, L, u):
    """Places a leg segment (whose joint is at joint_src, pointing straight down, L long) so it runs along v from
    joint_dst, its width along u. Returns a canvas-sized image."""
    A = np.array([[u[0], v[0] / L], [u[1], v[1] / L]])
    Ai = np.linalg.inv(A)
    # output (x, y) -> input: Ai @ (out - J) + joint_src
    a, b = Ai[0]; d, e = Ai[1]
    c = joint_src[0] - (a * joint_dst[0] + b * joint_dst[1])
    f = joint_src[1] - (d * joint_dst[0] + e * joint_dst[1])
    return seg.transform(seg.size, Image.AFFINE, (a, b, c, d, e, f), resample=Image.BICUBIC)

def row_frames(r):
    src = STAND.crop((0, r * H, W, (r + 1) * H))
    big = Image.new('RGBA', (CW, CH), (0, 0, 0, 0)); big.paste(src, (PADL, PADT))
    big = big.resize((CW * K, CH * K), Image.LANCZOS)
    a = np.array(big).astype(np.int32)
    R, G, B, Al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    ys, xs = np.mgrid[0:CH * K, 0:CW * K]
    hipY, kneeY = (HIP_Y + PADT) * K, (KNEE_Y + PADT) * K
    x0, x1 = (STRIP[r][0] + PADL) * K, (STRIP[r][1] + PADL) * K
    cx = (x0 + x1) / 2
    skin = (R > 150) & (G > 95) & (B < 150) & (R - B > 60)
    jeans = (R < 110) & (G < 105) & (B < 130) & (np.abs(R - B) < 45) & (Al > 10)
    shoe = (R > 150) & (G > 140) & (B > 130) & (R - B < 60) & (Al > 10)
    soft = (Al > 10) & (Al < 200) & (R < 140) & (R - B < 30)
    leg = (ys >= hipY - (0 if r in (0, 4) else 4) * K) & (xs >= x0) & (xs <= x1) & (jeans | shoe | soft)
    kl = a.copy(); kl[~leg] = 0
    # where the hand hid the leg: fill each row between its first and last leg pixel with the jeans' colour
    near_k = leg & jeans & (np.abs(ys - kneeY) < 12 * K)
    JC = a[near_k][:, :3].mean(0).astype(int) if near_k.any() else np.array([44, 42, 56])
    for y in range(hipY, kneeY + 8 * K):
        c = np.where(leg[y])[0]
        if len(c) > 1:
            gap = ~leg[y, c.min():c.max() + 1]
            kl[y, c.min():c.max() + 1][gap] = list(JC) + [255]
    cols = np.where((leg & jeans)[kneeY])[0]
    KR = (cols.max() - cols.min()) / 2 if len(cols) else 12 * K
    thigh = kl.copy(); thigh[ys >= kneeY + 9 * K] = 0
    shin = kl.copy(); shin[ys < kneeY - 9 * K] = 0
    front = r in (0, 4)          # the two legs apart: the kicking one leaves the support image
    support = a.copy(); support[(ys < hipY) | skin] = 0
    if front:   # the kicking leg (and its soft edge) leaves the standing image; the shirt's hem stays
        grown = leg.copy()
        for d in range(1, 2 * K + 1):
            grown[:, d:] |= leg[:, :-d]; grown[:, :-d] |= leg[:, d:]; grown[d:, :] |= leg[:-d, :]
        support[grown & (jeans | shoe | soft | (Al < 250))] = 0
    upper = a.copy(); upper[(ys >= hipY) & ~skin] = 0; upper[(ys >= hipY) & skin & (ys > 186 * K + PADT * K)] = 0
    im = lambda arr: Image.fromarray(arr.astype(np.uint8), 'RGBA')
    thigh, shin, support, upper = im(thigh), im(shin), im(support), im(upper)
    fx, fz = math.sin(r * math.pi / 4), math.cos(r * math.pi / 4)   # forward on the screen, and toward the camera
    L1, L2 = kneeY - hipY, (FOOT_Y + PADT) * K - kneeY
    hip = (cx, hipY); knee = (cx, kneeY)
    def vec(theta, L):
        t = math.radians(theta)
        dz = 0.6 if fz > 0.9 else 0.35   # (toward the camera: the foot comes down the screen at you)
        v = (fx * math.sin(t) * L, (math.cos(t) + dz * fz * math.sin(t)) * L)
        n = math.hypot(*v)
        if n < 0.2 * L:   # (pointing straight into the screen: a stub, never nothing)
            v = (v[0], 0.2 * L if v[1] >= 0 else -0.2 * L); n = math.hypot(*v)
        grow = 1 + 0.3 * max(0.0, fz) * abs(math.sin(t)) if abs(fx) < 0.1 else 1   # nearer looks bigger
        u = (grow, 0.0) if abs(fx) < 0.1 else (v[1] / n, -v[0] / n)

        return v, u
    frames = []
    for t, s, lean in FR:
        c = Image.new('RGBA', (CW * K, CH * K), (0, 0, 0, 0))
        vt, ut = vec(t, L1); vs, us = vec(s, L2)
        kd = (hip[0] + vt[0], hip[1] + vt[1])
        legimg = Image.new('RGBA', c.size, (0, 0, 0, 0))
        legimg.alpha_composite(affine_place(shin, knee, kd, vs, L2, us))
        j = ImageDraw.Draw(legimg); rr = KR * 0.98; j.ellipse((kd[0] - rr, kd[1] - rr, kd[0] + rr, kd[1] + rr), fill=tuple(JC) + (255,))
        legimg.alpha_composite(affine_place(thigh, hip, hip, vt, L1, ut))
        up = upper.rotate(lean * fx, resample=Image.BICUBIC, center=hip) if abs(fx) > 0.1 else upper
        if fz > 0.9:        # facing the camera: the leg comes out in front of the body
            c.alpha_composite(support); c.alpha_composite(up); c.alpha_composite(legimg)
        elif fz < -0.9:     # facing away: the leg goes behind
            c.alpha_composite(legimg); c.alpha_composite(support); c.alpha_composite(up)
        else:
            c.alpha_composite(support); c.alpha_composite(legimg); c.alpha_composite(up)
        frames.append(c.resize((CW, CH), Image.LANCZOS))
    return frames

rows = [row_frames(r) for r in range(8)]
# the sheet: the stand's figure sits 63 px further right in a punch cell (same scale, same top)
sheet = Image.new('RGBA', (CELL * 9, CELL * 8), (0, 0, 0, 0))
for r, frames in enumerate(rows):
    for i, f in enumerate(frames):
        cell = Image.new('RGBA', (CELL, CELL), (0, 0, 0, 0))
        cell.alpha_composite(f, (63 - PADL, -PADT))
        sheet.paste(cell, (i * CELL, r * CELL))
sheet.save(os.path.join(out, 'male-kick.webp'), quality=88, method=6)
# previews
bg = (34, 37, 42, 255)
strip = Image.new('RGBA', (CW * 9, CH * 8), bg)
for r, frames in enumerate(rows):
    for i, f in enumerate(frames): strip.alpha_composite(f, (i * CW, r * CH))
strip.resize((strip.width // 2, strip.height // 2), Image.LANCZOS).save(os.path.join(out, 'kick_strip.png'))
gif = []
for i in range(9):
    g = Image.new('RGBA', (CW * 4, CH * 2), bg)
    for r in range(8): g.alpha_composite(rows[r][i], ((r % 4) * CW, (r // 4) * CH))
    gif.append(g)
gif[0].save(os.path.join(out, 'kick.gif'), save_all=True, append_images=gif[1:], duration=[90, 55, 55, 55, 55, 160, 55, 55, 90], loop=0, disposal=2)
print('ok')
