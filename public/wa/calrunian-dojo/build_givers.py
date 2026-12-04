#!/usr/bin/env python3
"""The first two book quest givers on the Heaven Sect court, composed from the sect parts like Master Yun.

Wendell, board row bqp-giver-look-3 (answer A, 2026-11-30): the AQAL quadrant a quest works in picks its giver.
- The village teacher gives The Forest Walk (Appendix B Quest 1, an I quest): a person who walked it. Wood-green tunic
  (Virelune, the forest) and a lantern, so she reads as a villager who knows the forest, not an Elder or Yun.
- The forest-edge spirit gives Move It (Gather Resources Campaign, week 2, a We quest). Wendell on bqp-return-visit-look-1
  (Steer, 2026-11-30): "Spirits really need to be the spirits we developed in the cave. They aren't spirits of people
  they are the elemental spirits that can evolve into daemons." So it is a Wood elemental spirit, drawn as a mote of
  jade light like the Mote Well's (a small bobbing light, no body), and once the player has reported back it stands as
  a daemon, drawn the way the Oddboro daemon is: the walker redrawn in water-teal with a glow under it.

Writes src16/GiverTeacherSect.png, GiverSpiritSect.png (the mote) and GiverSpiritMetSect.png (the daemon) (128x224 native 32 px sheets; the figure stands in the
first 32x64 cell, facing down). Run from anywhere: python3 public/wa/calrunian-dojo/build_givers.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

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


def wood_mote():
    """A Wood elemental spirit, drawn as a creature you can walk up to (Wendell on bqp-spirit-daemon-look-1, Steer, 2026-11-30:
    "Needs to be more obvious a spirit rather than a point on the map ... doesn't read as something you can interact with").
    Jade light (card-tokens wood glow #27ae60, gem #2ecc71): a teardrop body about 20 px wide and 34 px tall with two dark
    eyes, a curling tail of light, two leaf-ears, a ring on the ground under it and a few motes drifting off. No arms, no
    legs, no hair, so it is not a person. The quest mark floats above the head cell."""
    S = 4                                                   # draw at 4x, then shrink, so the edges are soft but readable
    im = Image.new('RGBA', (32 * S, 64 * S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
    jade, gem, pale, dark = (39, 174, 96), (46, 204, 113), (225, 250, 232), (14, 60, 38)
    cx = 16 * S
    d.ellipse([3 * S, 53 * S, 29 * S, 62 * S], outline=(*gem, 230), width=2 * S // 2)             # the ring: step here
    d.ellipse([6 * S, 55 * S, 26 * S, 61 * S], fill=(*jade, 70))
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); gd = ImageDraw.Draw(glow)
    gd.ellipse([1 * S, 18 * S, 31 * S, 58 * S], fill=(*jade, 110))
    im.alpha_composite(glow.filter(ImageFilter.GaussianBlur(3 * S)))
    d.polygon([(cx, 14 * S), (cx + 4 * S, 22 * S), (cx + 10 * S, 34 * S), (cx + 10 * S, 44 * S), (cx + 6 * S, 52 * S),
               (cx, 55 * S), (cx - 6 * S, 52 * S), (cx - 10 * S, 44 * S), (cx - 10 * S, 34 * S), (cx - 4 * S, 22 * S)],
              fill=(*gem, 235), outline=(*dark, 255))                                                # the teardrop body
    d.ellipse([cx - 7 * S, 30 * S, cx + 7 * S, 50 * S], fill=(*pale, 120))                           # lighter belly
    d.polygon([(cx - 8 * S, 28 * S), (cx - 14 * S, 17 * S), (cx - 3 * S, 24 * S)], fill=(*jade, 255), outline=(*dark, 255))   # leaf ears
    d.polygon([(cx + 8 * S, 28 * S), (cx + 14 * S, 17 * S), (cx + 3 * S, 24 * S)], fill=(*jade, 255), outline=(*dark, 255))
    for ex in (-4, 4):                                                                              # two eyes, looking out
        d.ellipse([cx + (ex - 2) * S, 35 * S, cx + (ex + 2) * S, 41 * S], fill=(*dark, 255))
        d.ellipse([cx + (ex - 1) * S, 36 * S, cx + ex * S, 37 * S], fill=(*pale, 255))
    d.arc([cx - 3 * S, 41 * S, cx + 3 * S, 45 * S], 20, 160, fill=(*dark, 255), width=S // 2)       # a small mouth
    d.line([(cx + 8 * S, 50 * S), (cx + 13 * S, 53 * S), (cx + 14 * S, 47 * S)], fill=(*gem, 230), width=2 * S)  # tail of light
    for mx, my, r in ((5, 26, 1), (27, 31, 1), (8, 12, 1), (25, 20, 1)):                             # motes drifting off
        d.ellipse([(mx - r) * S, (my - r) * S, (mx + r) * S, (my + r) * S], fill=(*pale, 230))
    return im.resize((32, 64), Image.LANCZOS)


def daemon_figure(fig):
    """The spirit evolved: the Oddboro daemon's look (gen_sect.py), the walker redrawn in water-teal with a glow under it."""
    px = fig.load(); out = Image.new('RGBA', fig.size, (0, 0, 0, 0)); po = out.load()
    for y in range(fig.height):
        for x in range(fig.width):
            r, g, b, a = px[x, y]
            if a:
                v = (r + g + b) // 3
                po[x, y] = (int(40 + v * 0.35), int(120 + v * 0.55), int(135 + v * 0.55), 235)
    glow = Image.new('RGBA', fig.size, (0, 0, 0, 0)); ImageDraw.Draw(glow).ellipse([2, 50, 30, 63], fill=(26, 122, 138, 90))
    glow.alpha_composite(out)
    return glow


def tile_sheet(fig):
    sheet = Image.new('RGBA', (128, 224), (0, 0, 0, 0))
    sheet.paste(fig, (0, 0))
    return sheet


if __name__ == '__main__':
    tile_sheet(compose(TEACHER)).save(os.path.join(HERE, 'src16', 'GiverTeacherSect.png'))
    tile_sheet(wood_mote()).save(os.path.join(HERE, 'src16', 'GiverSpiritSect.png'))
    # Once met, the spirit stands as a daemon, not a person (Wendell, 2026-11-30: elemental spirits evolve into daemons).
    tile_sheet(daemon_figure(compose(SPIRIT))).save(os.path.join(HERE, 'src16', 'GiverSpiritMetSect.png'))
    print('wrote src16/GiverTeacherSect.png (teacher), GiverSpiritSect.png (wood mote) and GiverSpiritMetSect.png (daemon)')
