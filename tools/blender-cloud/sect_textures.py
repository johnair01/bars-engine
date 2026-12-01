"""Sect textures: kit.js's canvas textures, redrawn by the same rules and written as PNGs for sect_grammar.py.

kit.js paints stone courses, paving, plaster, the painted teal-and-gold beam, tile channels, lattice doors, bark and
the banner onto canvases with a seeded generator (RND, s = s * 16807 % 2147483647). This file runs the same drawing
calls in the same order with the same seeds, so a Blender piece wears the pattern the live three.js piece wears.

Run (system python, needs numpy and Pillow):  python3 tools/blender-cloud/sect_textures.py [OUTDIR]
Writes OUTDIR/<name>.png (default tools/blender-cloud/sect_tex/). Sizes and seeds are kit.js's. 'tile_bump' is the
tile texture as a greyscale height map (kit.js uses the same canvas as its bumpMap).
"""
import math, os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFont


def RND(seed):
    s = [seed]
    def r():
        s[0] = (s[0] * 16807) % 2147483647
        return s[0] / 2147483647
    return r


def col(c):
    if isinstance(c, str):
        c = c.lstrip('#'); return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))
    return tuple(float(v) for v in c)


class Canvas:
    """The few 2D canvas calls kit.js uses, on a float RGB array. Edges of round shapes are one pixel soft."""
    def __init__(self, w, h):
        self.w, self.h = w, h; self.a = np.zeros((h, w, 3), np.float64)
        self.Y, self.X = np.mgrid[0:h, 0:w].astype(np.float64)

    def _blend(self, mask, c, alpha):
        m = (mask * alpha)[..., None]; self.a = self.a * (1 - m) + np.array(col(c)) * m

    def rect(self, x, y, w, h, c, alpha=1.0):
        x0, y0 = max(0, int(round(x))), max(0, int(round(y))); x1, y1 = min(self.w, int(round(x + w))), min(self.h, int(round(y + h)))
        if x1 <= x0 or y1 <= y0: return
        reg = self.a[y0:y1, x0:x1]; self.a[y0:y1, x0:x1] = reg * (1 - alpha) + np.array(col(c)) * alpha

    def ellipse(self, cx, cy, rx, ry, c, alpha=1.0):
        d = np.sqrt(((self.X + 0.5 - cx) / rx) ** 2 + ((self.Y + 0.5 - cy) / ry) ** 2)
        self._blend(np.clip((1 - d) * min(rx, ry) + 0.5, 0, 1), c, alpha)

    def ring(self, cx, cy, rx, ry, lw, c):  # a stroked ellipse, line width lw centred on the edge
        for r, sign in ((lw / 2, 1), (-lw / 2, -1)):
            pass
        ro = np.sqrt(((self.X + 0.5 - cx) / (rx + lw / 2)) ** 2 + ((self.Y + 0.5 - cy) / (ry + lw / 2)) ** 2)
        ri = np.sqrt(((self.X + 0.5 - cx) / (rx - lw / 2)) ** 2 + ((self.Y + 0.5 - cy) / (ry - lw / 2)) ** 2)
        self._blend(np.clip((1 - ro) * (min(rx, ry) + lw / 2) + 0.5, 0, 1) * np.clip((ri - 1) * (min(rx, ry) - lw / 2) + 0.5, 0, 1), c, 1.0)

    def vgrad(self, x, y, w, h, c, a0, a1, y0, y1):  # a rect filled with a vertical gradient defined between y0 and y1
        xs, ys, xe, ye = max(0, int(round(x))), max(0, int(round(y))), min(self.w, int(round(x + w))), min(self.h, int(round(y + h)))
        if xe <= xs or ye <= ys: return
        yy = np.arange(ys, ye) + 0.5; t = np.clip((yy - y0) / (y1 - y0), 0, 1); al = (a0 + (a1 - a0) * t)[:, None, None]
        reg = self.a[ys:ye, xs:xe]; self.a[ys:ye, xs:xe] = reg * (1 - al) + np.array(col(c)) * al

    def stroke_rect(self, lw, c):  # strokeRect(0, 0, w, h): half the line falls outside the canvas
        self.rect(0, 0, self.w, lw / 2, c); self.rect(0, self.h - lw / 2, self.w, lw / 2, c)
        self.rect(0, 0, lw / 2, self.h, c); self.rect(self.w - lw / 2, 0, lw / 2, self.h, c)

    def image(self):
        return Image.fromarray(np.clip(self.a + 0.5, 0, 255).astype(np.uint8), 'RGB')


def blocks(base, seed, rows, moss, w=512, h=128):  # kit.js blocks(): courses of cut blocks, dark joints, moss in the lower joints
    x = Canvas(w, h); rnd = RND(seed); x.rect(0, 0, w, h, base); rh = h / rows
    for j in range(rows):
        px = -rnd() * 60
        while px < w:
            bw = 70 + rnd() * 110; sh = (rnd() - 0.5) * 22
            x.rect(px + 2, j * rh + 2, bw - 4, rh - 4, (158 + sh, 150 + sh, 139 + sh), 0.55)
            for i in range(40):
                c = (50, 45, 40) if rnd() < 0.5 else (255, 250, 240); al = 0.04 + 0.06 * rnd()
                x.rect(px + rnd() * bw, j * rh + rnd() * rh, 2 + 8 * rnd(), 1 + 4 * rnd(), c, al)
            x.rect(px, j * rh, 3, rh, (48, 42, 38), 0.55); px += bw
        x.rect(0, j * rh, w, 3, (48, 42, 38), 0.6)
        if moss:
            for i in range(26):
                c = (86 + rnd() * 30, 104 + rnd() * 25, 62 + rnd() * 15); al = 0.35 + 0.35 * rnd()
                x.ellipse(rnd() * w, (j + 1) * rh - 2, 6 + 22 * rnd(), 2 + 5 * rnd(), c, al)
    return x


def paving():
    w = h = 512; x = Canvas(w, h); rnd = RND(23); x.rect(0, 0, w, h, '#8f887d')
    for j in range(6):
        px = -rnd() * 50
        while px < w:
            bw = 60 + rnd() * 90; sh = (rnd() - 0.5) * 26
            x.rect(px + 3, j * h / 6 + 3, bw - 6, h / 6 - 6, (146 + sh, 139 + sh, 127 + sh)); px += bw
    for i in range(160):
        c = (90 + rnd() * 20, 108 + rnd() * 20, 66); al = 0.25 + 0.3 * rnd()
        x.ellipse(rnd() * w, rnd() * h, 2 + 9 * rnd(), 1 + 3 * rnd(), c, al)
    return x


def earth():
    w = h = 256; x = Canvas(w, h); rnd = RND(29); x.rect(0, 0, w, h, '#7d6a52')
    for i in range(500):
        c = (60, 48, 36) if rnd() < 0.5 else (150, 132, 104); al = 0.1 + 0.2 * rnd()
        x.rect(rnd() * w, rnd() * h, 2 + 6 * rnd(), 2 + 4 * rnd(), c, al)
    return x


def plaster():
    w = h = 512; x = Canvas(w, h); rnd = RND(31); x.rect(0, 0, w, h, '#8f4a3b')
    for i in range(1400):
        c = (70, 28, 22) if rnd() < 0.5 else (190, 120, 100); al = 0.03 + 0.05 * rnd()
        x.rect(rnd() * w, rnd() * h, 3 + 14 * rnd(), 2 + 8 * rnd(), c, al)
    for i in range(26):
        sx = rnd() * w; wd = 2 + 8 * rnd(); ht = h * (0.3 + 0.6 * rnd())
        x.vgrad(sx, 0, wd, ht, (60, 30, 24), 0.22, 0.0, 0, h)
    x.vgrad(0, h * 0.8, w, h * 0.2, (50, 40, 34), 0.0, 0.45, h * 0.8, h)
    return x


def painted():  # the beam: teal ground, gold bands, nine blue medallions
    w, h = 1024, 128; x = Canvas(w, h); x.rect(0, 0, w, h, '#2f5d5c'); x.rect(0, 0, w, 8, '#c8a457'); x.rect(0, h - 8, w, 8, '#c8a457')
    for i in range(9):
        cx = (i + 0.5) * w / 9; x.ellipse(cx, h / 2, 46, 38, '#284a7a'); x.ring(cx, h / 2, 34, 26, 5, '#e9e1cc'); x.ellipse(cx, h / 2, 9, 9, '#c8a457')
    return x


def tile_tex():
    w = h = 128; x = Canvas(w, h); rnd = RND(53)
    for i in range(w):
        u = (i % 32) / 32; c = 0.5 + 0.5 * math.cos(u * math.pi * 2); v = round(40 + 38 * c); x.rect(i, 0, 1, h, (v, v + 3, v + 8))
    for j in range(0, h, 16): x.rect(0, j, w, 2, (15, 15, 18), 0.35)
    for i in range(300):
        c = (120, 125, 110) if rnd() < 0.6 else (20, 20, 22); al = 0.06 + 0.1 * rnd()
        x.rect(rnd() * w, rnd() * h, 2 + 6 * rnd(), 2 + 6 * rnd(), c, al)
    return x


def lattice(lit):  # a lattice door: square lattice, a heavy frame, a solid kick panel
    w = h = 256; x = Canvas(w, h); x.rect(0, 0, w, h, '#ffcf86' if lit else '#2a1d17'); lc = '#5a2a1a' if lit else '#6b4a36'
    for i in range(9):
        x.rect(i * w / 8 - 2.5, 0, 5, h, lc); x.rect(0, i * h / 8 - 2.5, w, 5, lc)
    x.stroke_rect(14, '#5c2219'); x.rect(0, h * 0.72, w, h * 0.28, '#5c2219')
    return x


def bark():
    w, h = 128, 256; x = Canvas(w, h); rnd = RND(61); x.rect(0, 0, w, h, '#4b372a')
    for i in range(400):
        c = (25, 18, 14) if rnd() < 0.5 else (120, 96, 74); al = 0.2 + 0.3 * rnd()
        x.rect(rnd() * w, rnd() * h, 3 + 12 * rnd(), 6 + 20 * rnd(), c, al)
    return x


def banner(colr='#8a2a1f'):  # the trigram of Heaven, three unbroken lines
    w, h = 64, 256; x = Canvas(w, h); x.rect(0, 0, w, h, colr)
    for i in range(3): x.rect(12, 40 + i * 36, w - 24, 18, '#e8d9b0')
    x.rect(0, h - 10, w, 10, '#c8a457'); return x


def plaque(text='天門'):
    w, h = 256, 128; x = Canvas(w, h); x.rect(0, 0, w, h, '#b08f50'); x.rect(9, 9, w - 18, h - 18, '#1e1715'); im = x.image()
    try:
        f = ImageFont.truetype('/usr/share/fonts/truetype/wqy/wqy-zenhei.ttc', 80)
        ImageDraw.Draw(im).text((w / 2, h / 2 + 4), text, font=f, fill=(212, 180, 106), anchor='mm')
    except Exception as e:
        print('plaque font missing, lettering left off:', e)
    return im


def build():
    t = {'stone': blocks('#9d968c', 7, 1, True), 'stoneD': blocks('#8a8379', 11, 4, True, 512, 512), 'plinth': blocks('#d8d1c2', 41, 1, False),
         'paving': paving(), 'earth': earth(), 'plaster': plaster(), 'painted': painted(), 'tile': tile_tex(),
         'door': lattice(False), 'doorLit': lattice(True), 'bark': bark(), 'banner': banner()}
    out = {k: v.image() for k, v in t.items()}
    out['plaque'] = plaque()
    out['tile_bump'] = out['tile'].convert('L')
    return out


if __name__ == '__main__':
    d = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sect_tex')
    os.makedirs(d, exist_ok=True)
    for k, im in build().items():
        im.save(os.path.join(d, k + '.png'), optimize=True); print(k, im.size)
