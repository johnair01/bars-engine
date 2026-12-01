#!/usr/bin/env python3
"""Any Foundry place: set each compare view beside its reference and the last round (Bible v1.1, the compare loop).

    python3 tools/foundry/place_compare.py <reference.png> <this_round.png> <out.jpg> [last_round.png] [--crop x0,y0,x1,y1]

The reference is cropped to the shot's shape (centred on the crop box when one is given, else on the whole sheet), and
every panel is scaled to the same height, labelled underneath: reference | last round | this round.
"""
import sys
from PIL import Image, ImageDraw

def fit(ref, aspect, box=None):
    x0, y0, x1, y1 = box or (0, 0, ref.width, ref.height)
    cx, cy, w, h = (x0 + x1) / 2, (y0 + y1) / 2, x1 - x0, y1 - y0
    if w / h > aspect: w = h * aspect
    else: h = w / aspect
    x0 = min(max(0, cx - w / 2), ref.width - w); y0 = min(max(0, cy - h / 2), ref.height - h)
    return ref.crop((int(x0), int(y0), int(x0 + w), int(y0 + h)))

def main(a):
    crop = None
    if '--crop' in a: i = a.index('--crop'); crop = tuple(float(v) for v in a[i + 1].split(',')); a = a[:i] + a[i + 2:]
    ref, this, out = Image.open(a[0]).convert('RGB'), Image.open(a[1]).convert('RGB'), a[2]
    last = Image.open(a[3]).convert('RGB') if len(a) > 3 else None
    H = 900 if this.height >= this.width else 520
    panels = [('Reference', fit(ref, this.width / this.height, crop))] + ([('Last round', last)] if last else []) + [('This round', this)]
    panels = [(t, p.resize((int(p.width * H / p.height), H))) for t, p in panels]
    W = sum(p.width for _, p in panels) + 16 * (len(panels) + 1)
    sheet = Image.new('RGB', (W, H + 56), (240, 232, 226)); d = ImageDraw.Draw(sheet); x = 16
    for t, p in panels: sheet.paste(p, (x, 12)); d.text((x + 4, H + 22), t, fill=(40, 30, 30)); x += p.width + 16
    sheet.save(out, quality=88)

if __name__ == '__main__': main(sys.argv[1:])
