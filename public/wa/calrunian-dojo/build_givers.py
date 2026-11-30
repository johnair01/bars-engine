#!/usr/bin/env python3
"""The first two book quest givers on the Heaven Sect court, composed from the sect parts like Master Yun.

Wendell, board row bqp-giver-look-3 (answer A, 2026-11-30): the AQAL quadrant a quest works in picks its giver.
- The village teacher gives The Forest Walk (Appendix B Quest 1, an I quest): a person who walked it. Wood-green tunic
  (Virelune, the forest) and a lantern, so she reads as a villager who knows the forest, not an Elder or Yun.
- The forest-edge spirit gives Move It (Gather Resources Campaign, week 2, a We quest). Wendell, bqp-return-visit-look-1
  (steer, 2026-11-30): "Spirits really need to be the spirits we developed in the cave. They aren't spirits of people
  they are the elemental spirits that can evolve into daemons." So it is a cave spirit, never a person: a gas, a cloud of
  motes (content/ontology-game/cave/spirit-forms.js, first stage), and once a player has reported back it draws in to
  its core, the cave's next stage ("unfolds by sitting"). Both are drawn in the sect's water-teal light; the element
  colour is a placeholder until Wendell names the element this spirit belongs to.

Writes src16/GiverTeacherSect.png and src16/GiverSpiritSect.png (128x224 native 32 px sheets; the figure stands in the
first 32x64 cell, facing down). Run from anywhere: python3 public/wa/calrunian-dojo/build_givers.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
PARTS = os.path.join(HERE, '..', 'woka', 'sect-parts')
TEACHER = [('body', 'female-skin4'), ('hair', 'bun-brown'), ('clothes', 'tunic-virelune'), ('accessory', 'lantern')]
import random


def compose(look):
    tall = Image.new('RGBA', (96, 256), (0, 0, 0, 0))
    for part, name in look:
        tall.alpha_composite(Image.open(os.path.join(PARTS, part, name + '.png')).convert('RGBA'))
    return tall.crop((32, 0, 64, 64))            # standing, facing down

TEAL, PALE = (60, 170, 185), (235, 250, 245)


def _motes(n, spread, seed, core=False):
    """A spirit at the first cave stage (gas): motes drawn densest at the heart; or, as a core, drawn in tight round a
    bright centre. The 32x64 cell is a figure's size, so it stands where a giver stands."""
    r = random.Random(seed); im = Image.new('RGBA', (32, 64), (0, 0, 0, 0)); px = im.load()
    cx, cy = 16, 42
    glow = Image.new('RGBA', (32, 64), (0, 0, 0, 0)); gp = glow.load()
    for _ in range(n):
        x = int(cx + r.gauss(0, spread)); y = int(cy + r.gauss(0, spread * 1.15))
        if 1 <= x < 31 and 1 <= y < 63:
            a = r.randint(120, 220); px[x, y] = (*TEAL, a)
            if r.random() < 0.35: px[x + 1, y] = (*TEAL, a - 50)
            if r.random() < 0.2: px[x, y - 1] = (*PALE, 200)
    for y in range(64):
        for x in range(32):
            d = ((x - cx) ** 2 + ((y - cy) / 1.15) ** 2) ** 0.5
            rad = spread * (1.1 if core else 1.9)
            if d < rad: gp[x, y] = (26, 122, 138, int(70 * (1 - d / rad)))
    glow.alpha_composite(im)
    if core:
        d = ImageDraw.Draw(glow)
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(*TEAL, 230)); d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=(*PALE, 255))
    return glow


def spirit_gas(): return _motes(95, 6.5, 'gas')
def spirit_core(): return _motes(70, 3.2, 'core', core=True)


def tile_sheet(fig):
    sheet = Image.new('RGBA', (128, 224), (0, 0, 0, 0))
    sheet.paste(fig, (0, 0))
    return sheet


if __name__ == '__main__':
    tile_sheet(compose(TEACHER)).save(os.path.join(HERE, 'src16', 'GiverTeacherSect.png'))
    tile_sheet(spirit_gas()).save(os.path.join(HERE, 'src16', 'GiverSpiritSect.png'))
    tile_sheet(spirit_core()).save(os.path.join(HERE, 'src16', 'GiverSpiritCoreSect.png'))
    print('wrote src16/GiverTeacherSect.png, GiverSpiritSect.png (gas) and GiverSpiritCoreSect.png (core)')
