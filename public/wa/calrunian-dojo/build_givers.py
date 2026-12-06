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

The spirit's arc (Wendell, bqp-return-visit-look-2, Change it, 2026-11-30: "Gas to core to hologram to living creature to
ally"), across visits, the cave's own stages (content/ontology-game/cave/spirit-forms.js): gas, core, hologram, creature, ally.
GiverSpiritSect.png holds the five in one row, a 32x64 cell each, then one empty cell the map's collision stamp uses.

Writes src16/GiverTeacherSect.png (128x224 native 32 px sheet; the figure stands in the first 32x64 cell, facing down)
and src16/GiverSpiritSect.png (192x224, six cells). Run from anywhere: python3 public/wa/calrunian-dojo/build_givers.py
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


import random


def wood_gas(core=False):
    """Stage 1 (gas) and 2 (core): motes of jade light, loose and densest at the heart; then drawn in tight round a bright core.
    Same colours as wood_mote (card-tokens wood glow), so it is the same spirit a stage earlier."""
    r = random.Random('core' if core else 'gas'); n, spread = (70, 3.2) if core else (95, 6.5)
    im = Image.new('RGBA', (32, 64), (0, 0, 0, 0)); px = im.load(); cx, cy = 16, 42
    glow = Image.new('RGBA', im.size, (0, 0, 0, 0)); gp = glow.load()
    for y in range(64):
        for x in range(32):
            d = ((x - cx) ** 2 + ((y - cy) / 1.15) ** 2) ** 0.5; rad = spread * (1.1 if core else 1.9)
            if d < rad: gp[x, y] = (39, 174, 96, int(80 * (1 - d / rad)))
    for _ in range(n):
        x = int(cx + r.gauss(0, spread)); y = int(cy + r.gauss(0, spread * 1.15))
        if 1 <= x < 31 and 1 <= y < 62:
            a = r.randint(130, 230); px[x, y] = (46, 204, 113, a)
            if r.random() < 0.35: px[x + 1, y] = (46, 204, 113, a - 50)
            if r.random() < 0.2: px[x, y - 1] = (225, 250, 232, 210)
    glow.alpha_composite(im)
    if core:
        d = ImageDraw.Draw(glow)
        d.ellipse([cx - 4, cy - 4, cx + 4, cy + 4], fill=(46, 204, 113, 235)); d.ellipse([cx - 2, cy - 2, cx + 2, cy + 2], fill=(225, 250, 232, 255))
    return glow


def wood_hologram():
    """Stage 3: the creature's shape as light only: its outline kept, the body see-through, with scan lines through it."""
    cr = wood_mote(); px = cr.load(); out = Image.new('RGBA', cr.size, (0, 0, 0, 0)); po = out.load()
    edge = cr.split()[3].filter(ImageFilter.FIND_EDGES).point(lambda v: 255 if v > 40 else 0).load()
    for y in range(64):
        for x in range(32):
            if not px[x, y][3]: continue
            if edge[x, y]: po[x, y] = (110, 235, 160, 230)
            elif y % 3 == 0: po[x, y] = (46, 204, 113, 150)
            else: po[x, y] = (46, 204, 113, 45)
    return out


def wood_ally():
    """Stage 5: the creature with its bond showing: a lantern-gold ring on the ground (the sect's gold, #ffbe46) and a few gold motes
    circling it. Still no arms, legs or hair: an ally, not a person."""
    cr = wood_mote(); d = ImageDraw.Draw(cr)
    d.ellipse([1, 52, 31, 63], outline=(255, 190, 70, 235), width=1)
    for mx, my in ((3, 34), (29, 38), (6, 20), (26, 24), (16, 10)):
        d.ellipse([mx - 1, my - 1, mx + 1, my + 1], fill=(255, 222, 140, 240))
    return cr


def canon_stage(name):
    """One stage of the canon Wood Shellback spirit (the spirit page's sprites, 3d-build/spirit-shellback-2026-10-14/sprite/,
    copied to src16/spirit-wood/): cropped to its drawn pixels, shrunk to the cell's 32 px width, standing on the cell's floor.
    Wendell on bqp-spirit-pace-1 (2026-12-01): "We need sprite versions of the spirits instead of the randomly generated
    jade spirit. We don't have one of those in canon." The cave's family spirits are these; Wood is the forest's element."""
    im = Image.open(os.path.join(HERE, 'src16', 'spirit-wood', f'wood-{name}.png')).convert('RGBA')
    im = im.crop(im.getbbox())
    k = min(32 / im.width, 60 / im.height) if im.height > im.width else 32 / im.width
    size = (max(1, round(im.width * k)), max(1, round(im.height * k)))
    im = im.resize(size, Image.LANCZOS)
    cell = Image.new('RGBA', (32, 64), (0, 0, 0, 0))
    cell.alpha_composite(im, ((32 - size[0]) // 2, 62 - size[1]))
    # Pale light vanishes on the court's grass, so each stage gets a dark-green halo under it (a compare-and-adjust fix,
    # looks/bqp-spirit-sprites-1): lights get a soft one, the bodied stages a ground shadow.
    a = cell.split()[3]
    halo = Image.new('RGBA', cell.size, (14, 60, 38, 0))
    halo.putalpha(a.filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(2)).point(lambda v: min(200, v * 2)))
    halo.alpha_composite(cell)
    d = ImageDraw.Draw(halo)
    if name in ('creature', 'ascended'):
        d.ellipse([4, 59, 28, 63], fill=(14, 60, 38, 120))
        halo.alpha_composite(cell)
    return halo


def spirit_row():
    """Six 32x64 cells: gas, core, hologram, creature, ally (the page's "ascended"), empty."""
    sheet = Image.new('RGBA', (192, 224), (0, 0, 0, 0))
    for k, name in enumerate(('gas', 'core', 'hologram', 'creature', 'ascended')):
        sheet.paste(canon_stage(name), (k * 32, 0))
    return sheet


def tile_sheet(fig):
    sheet = Image.new('RGBA', (128, 224), (0, 0, 0, 0))
    sheet.paste(fig, (0, 0))
    return sheet


if __name__ == '__main__':
    tile_sheet(compose(TEACHER)).save(os.path.join(HERE, 'src16', 'GiverTeacherSect.png'))
    spirit_row().save(os.path.join(HERE, 'src16', 'GiverSpiritSect.png'))
    print('wrote src16/GiverTeacherSect.png (teacher) and GiverSpiritSect.png (the spirit: gas, core, hologram, creature, ally)')
