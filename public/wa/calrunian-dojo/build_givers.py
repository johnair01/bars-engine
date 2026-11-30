#!/usr/bin/env python3
"""The first two book quest givers on the Heaven Sect court, composed from the sect parts like Master Yun.

Wendell, board row bqp-giver-look-3 (answer A, 2026-11-30): the AQAL quadrant a quest works in picks its giver.
- The village teacher gives The Forest Walk (Appendix B Quest 1, an I quest): a person who walked it. Wood-green tunic
  (Virelune, the forest) and a lantern, so she reads as a villager who knows the forest, not an Elder or Yun.
- The forest-edge spirit gives Move It (Gather Resources Campaign, week 2, a We quest): a spirit who needs it and
  stands for the person the quest reaches. The figure is drawn in water-teal light with a soft glow (need-form: a spirit
  is a person not yet met), the way the Oddboro daemon and the motes are drawn.

Writes src16/GiverTeacherSect.png and src16/GiverSpiritSect.png (128x224 native 32 px sheets; the figure stands in the
first 32x64 cell, facing down). Run from anywhere: python3 public/wa/calrunian-dojo/build_givers.py
"""
import os
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
PARTS = os.path.join(HERE, '..', 'woka', 'sect-parts')
TEACHER = [('body', 'female-skin4'), ('hair', 'bun-brown'), ('clothes', 'tunic-virelune'), ('accessory', 'lantern')]
SPIRIT = [('body', 'male-skin2'), ('hair', 'crop-straw'), ('clothes', 'cloak-lamenth')]


def compose(look):
    tall = Image.new('RGBA', (96, 256), (0, 0, 0, 0))
    for part, name in look:
        tall.alpha_composite(Image.open(os.path.join(PARTS, part, name + '.png')).convert('RGBA'))
    return tall.crop((32, 0, 64, 64))            # standing, facing down


def spirit_light(fig):
    """Water-teal light in the figure's shape: brightness kept, colour moved to teal, see-through, with a glow behind."""
    px = fig.load(); out = Image.new('RGBA', fig.size, (0, 0, 0, 0)); po = out.load()
    for y in range(fig.height):
        for x in range(fig.width):
            r, g, b, a = px[x, y]
            if not a: continue
            v = (r * 30 + g * 59 + b * 11) // 100
            po[x, y] = (min(255, 40 + v // 2), min(255, 150 + v // 3), min(255, 160 + v // 3), int(a * 0.78))
    alpha = fig.split()[3].filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(3))
    glow = Image.new('RGBA', fig.size, (26, 122, 138, 0)); glow.putalpha(alpha.point(lambda v: v * 110 // 255))
    glow.alpha_composite(out)
    return glow


def tile_sheet(fig):
    sheet = Image.new('RGBA', (128, 224), (0, 0, 0, 0))
    sheet.paste(fig, (0, 0))
    return sheet


if __name__ == '__main__':
    tile_sheet(compose(TEACHER)).save(os.path.join(HERE, 'src16', 'GiverTeacherSect.png'))
    tile_sheet(spirit_light(compose(SPIRIT))).save(os.path.join(HERE, 'src16', 'GiverSpiritSect.png'))
    # The spirit once met: the same figure in full colour, a person (need-form spirit -> person, positions bqp-need-own-voice).
    tile_sheet(compose(SPIRIT)).save(os.path.join(HERE, 'src16', 'GiverSpiritMetSect.png'))
    print('wrote src16/GiverTeacherSect.png, GiverSpiritSect.png and GiverSpiritMetSect.png')
