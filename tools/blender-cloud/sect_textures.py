"""Sect textures, baked from kit.js's own canvas rules (public/sect/heaven/kit.js, materials()).

kit.js paints stone courses, plaster, paving, tile channels, the teal-and-gold beam, lattice doors, bark and the
banner on canvases at load. This script draws the same rules once into PNGs, so the Blender grammar can wear them and
the exported GLB carries them. Same seeds, same sizes, same colours; the random sequence is kit.js's RND
(s = s * 16807 mod 2147483647), so a stone block here is the block the three.js gate has.

Run with plain python (Pillow, no Blender):  python3 tools/blender-cloud/sect_textures.py [OUTDIR]
Writes OUTDIR/<name>.png (default: textures/ beside this file) and OUTDIR/textures.json (name -> repeat u, v).
"""
import json, math, os, sys
from PIL import Image, ImageDraw


def RND(seed):
    s = [seed]
    def f():
        s[0] = (s[0] * 16807) % 2147483647
        return s[0] / 2147483647
    return f


def rgba(c, a=1.0):
    if isinstance(c, str):
        h = c.lstrip('#'); c = tuple(int(h[i:i + 2], 16) for i in (0, 2, 4))
    return (int(round(c[0])), int(round(c[1])), int(round(c[2])), int(round(a * 255)))


class Canvas:
    """A small 2D canvas with the calls kit.js uses: fillRect, ellipse, strokeRect, lines, linear-gradient bars."""
    def __init__(self, w, h):
        self.w, self.h = w, h; self.im = Image.new('RGBA', (w, h), (0, 0, 0, 255))

    def _lay(self, draw_fn):
        ov = Image.new('RGBA', self.im.size, (0, 0, 0, 0)); draw_fn(ImageDraw.Draw(ov)); self.im = Image.alpha_composite(self.im, ov)

    def rect(self, x, y, w, h, col, a=1.0):
        c = rgba(col, a); x0, y0 = round(x), round(y)
        self._lay(lambda d: d.rectangle([x0, y0, round(x + w) - 1, round(y + h) - 1], fill=c))

    def ellipse(self, cx, cy, rx, ry, col, a=1.0, fill=True, width=1):
        c = rgba(col, a)
        self._lay(lambda d: d.ellipse([cx - rx, cy - ry, cx + rx, cy + ry], fill=c if fill else None, outline=None if fill else c, width=width))

    def line(self, x0, y0, x1, y1, col, width):
        c = rgba(col); self._lay(lambda d: d.line([x0, y0, x1, y1], fill=c, width=int(width)))

    def hgrad(self, x, y, w, h, c0, a0, c1, a1):  # vertical gradient bar (canvas createLinearGradient(0, y0, 0, y1))
        r0, r1 = rgba(c0, a0), rgba(c1, a1)
        def go(d):
            for j in range(h):
                t = j / max(1, h - 1); d.line([x, y + j, x + w - 1, y + j], fill=tuple(round(r0[k] + (r1[k] - r0[k]) * t) for k in range(4)))
        self._lay(go)

    def save(self, path): self.im.convert('RGB').save(path, optimize=True)


# stone in blocks: courses of cut blocks, each a little different, dark joints, moss in the lower joints (gate.html)
def blocks(base, seed, rows, moss, w, h):
    c = Canvas(w, h); rnd = RND(seed); c.rect(0, 0, w, h, base); rh = h / rows
    for j in range(rows):
        px = -rnd() * 60
        while px < w:
            bw = 70 + rnd() * 110; sh = (rnd() - 0.5) * 22
            c.rect(px + 2, j * rh + 2, bw - 4, rh - 4, (158 + sh, 150 + sh, 139 + sh), 0.55)
            for _ in range(40):
                col = (50, 45, 40) if rnd() < 0.5 else (255, 250, 240)
                c.rect(px + rnd() * bw, j * rh + rnd() * rh, 2 + 8 * rnd(), 1 + 4 * rnd(), col, 0.04 + 0.06 * rnd())
            c.rect(px, j * rh, 3, rh, (48, 42, 38), 0.55); px += bw
        c.rect(0, j * rh, w, 3, (48, 42, 38), 0.6)
        if moss:
            for _ in range(26):
                col = (86 + rnd() * 30, 104 + rnd() * 25, 62 + rnd() * 15); a = 0.35 + 0.35 * rnd()
                c.ellipse(rnd() * w, (j + 1) * rh - 2, 6 + 22 * rnd(), 2 + 5 * rnd(), col, a)
    return c


def paving():
    w = h = 512; c = Canvas(w, h); rnd = RND(23); c.rect(0, 0, w, h, '#8f887d')
    for j in range(6):
        px = -rnd() * 50
        while px < w:
            bw = 60 + rnd() * 90; sh = (rnd() - 0.5) * 26
            c.rect(px + 3, j * h / 6 + 3, bw - 6, h / 6 - 6, (146 + sh, 139 + sh, 127 + sh)); px += bw
    for _ in range(160):
        col = (90 + rnd() * 20, 108 + rnd() * 20, 66); a = 0.25 + 0.3 * rnd()
        c.ellipse(rnd() * w, rnd() * h, 2 + 9 * rnd(), 1 + 3 * rnd(), col, a)
    return c


def earth():
    w = h = 256; c = Canvas(w, h); rnd = RND(29); c.rect(0, 0, w, h, '#7d6a52')
    for _ in range(500):
        col = (60, 48, 36) if rnd() < 0.5 else (150, 132, 104)
        c.rect(rnd() * w, rnd() * h, 2 + 6 * rnd(), 2 + 4 * rnd(), col, 0.1 + 0.2 * rnd())
    return c


def plaster():
    w = h = 512; c = Canvas(w, h); rnd = RND(31); c.rect(0, 0, w, h, '#8f4a3b')
    for _ in range(1400):
        col = (70, 28, 22) if rnd() < 0.5 else (190, 120, 100)
        c.rect(rnd() * w, rnd() * h, 3 + 14 * rnd(), 2 + 8 * rnd(), col, 0.03 + 0.05 * rnd())
    for _ in range(26):
        sx = rnd() * w; ww = 2 + 8 * rnd(); hh = round(h * (0.3 + 0.6 * rnd()))
        c.hgrad(round(sx), 0, max(1, round(ww)), hh, (60, 30, 24), 0.22, (60, 30, 24), 0.0)
    c.hgrad(0, round(h * 0.8), w, h - round(h * 0.8), (50, 40, 34), 0.0, (50, 40, 34), 0.45)
    return c


def painted():  # the teal beam with a row of blue medallions edged in gold
    w, h = 1024, 128; c = Canvas(w, h); c.rect(0, 0, w, h, '#2f5d5c'); c.rect(0, 0, w, 8, '#c8a457'); c.rect(0, h - 8, w, 8, '#c8a457')
    for i in range(9):
        cx = (i + 0.5) * w / 9
        c.ellipse(cx, h / 2, 46, 38, '#284a7a'); c.ellipse(cx, h / 2, 34, 26, '#e9e1cc', fill=False, width=5); c.ellipse(cx, h / 2, 9, 9, '#c8a457')
    return c


def tile():  # roof tile channels: a cosine ridge every 32 px, course lines every 16, speckle
    w = h = 128; c = Canvas(w, h); rnd = RND(53)
    for i in range(w):
        u = (i % 32) / 32; cc = 0.5 + 0.5 * math.cos(u * math.pi * 2); v = round(40 + 38 * cc)
        c.rect(i, 0, 1, h, (v, v + 3, v + 8))
    for j in range(0, h, 16): c.rect(0, j, w, 2, (15, 15, 18), 0.35)
    for _ in range(300):
        col = (120, 125, 110) if rnd() < 0.6 else (20, 20, 22)
        c.rect(rnd() * w, rnd() * h, 2 + 6 * rnd(), 2 + 6 * rnd(), col, 0.06 + 0.1 * rnd())
    return c


def lattice(lit):  # dark wood with a square lattice; the lit copy glows warm from inside
    w = h = 256; c = Canvas(w, h); c.rect(0, 0, w, h, '#ffcf86' if lit else '#2a1d17'); line = '#5a2a1a' if lit else '#6b4a36'
    for i in range(9):
        c.line(i * w / 8, 0, i * w / 8, h, line, 5); c.line(0, i * h / 8, w, i * h / 8, line, 5)
    for (x, y, ww, hh) in ((0, 0, w, 7), (0, h - 7, w, 7), (0, 0, 7, h), (w - 7, 0, 7, h)): c.rect(x, y, ww, hh, '#5c2219')
    c.rect(0, h * 0.72, w, h * 0.28, '#5c2219'); return c


def bark():
    w, h = 128, 256; c = Canvas(w, h); rnd = RND(61); c.rect(0, 0, w, h, '#4b372a')
    for _ in range(400):
        col = (25, 18, 14) if rnd() < 0.5 else (120, 96, 74)
        c.rect(rnd() * w, rnd() * h, 3 + 12 * rnd(), 6 + 20 * rnd(), col, 0.2 + 0.3 * rnd())
    return c


def banner(col='#8a2a1f'):  # the trigram of Heaven: three unbroken lines on a hanging cloth
    w, h = 64, 256; c = Canvas(w, h); c.rect(0, 0, w, h, col)
    for i in range(3): c.rect(12, 40 + i * 36, w - 24, 18, '#e8d9b0')
    c.rect(0, h - 10, w, 10, '#c8a457'); return c


def plaque():  # the brass board's face: gold rim, dark field, the gate's two characters if a CJK font is installed
    w, h = 256, 128; c = Canvas(w, h); c.rect(0, 0, w, h, '#b08f50'); c.rect(9, 9, w - 18, h - 18, '#1e1715')
    return c


TEXTURES = {  # name -> (canvas builder, repeat u, repeat v), repeats as kit.js sets them
    'stone': (lambda: blocks('#9d968c', 7, 1, True, 512, 128), 3, 1),
    'stoneD': (lambda: blocks('#8a8379', 11, 4, True, 512, 512), 4, 2),
    'plinth': (lambda: blocks('#d8d1c2', 41, 1, False, 512, 128), 3, 1),
    'paving': (paving, 8, 6), 'earth': (earth, 6, 6), 'plaster': (plaster, 1, 1), 'painted': (painted, 1, 1),
    'tile': (tile, 1, 1), 'door': (lambda: lattice(False), 1, 1), 'doorLit': (lambda: lattice(True), 1, 1),
    'bark': (bark, 2, 3), 'banner': (banner, 1, 1), 'plaque': (plaque, 1, 1),
}


def bake(out):
    os.makedirs(out, exist_ok=True); meta = {}
    for name, (fn, ru, rv) in TEXTURES.items():
        fn().save(os.path.join(out, f'{name}.png')); meta[name] = [ru, rv]
    json.dump(meta, open(os.path.join(out, 'textures.json'), 'w'), indent=1)
    return meta


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(os.path.abspath(__file__)), 'textures')
    print('SECT_TEXTURES', sorted(bake(out)))
