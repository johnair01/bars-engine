#!/usr/bin/env python3
"""Master Yun's sect look, composed from the sect parts (woka/sect-parts), so he is not one of the six Elders.

Wendell, 2026-11-28: "use the updated sprites for these scenes now. Which means yun needs an NPC design since I
don't think he's one of the elders." Yun is the dojo master: silver topknot, slate tunic with the lantern-gold sash
(Meridia), a jian at the hip. Each Elder wears a colour of their own (green, orange, red, cream, white-green, teal);
Yun wears the plain disciple slate with gold, so he reads as a teacher of the sect, not one of its Elders.

Writes: woka/sheets-tall/sect/yun.png (96x256), woka/sheets/sect/yun.png (96x128, each cell halved as the converter does),
src16/YunSect.png (the standing tile the dojo and the court stamp, drawn at 32 px as a native sheet).
Run from anywhere: python3 public/wa/calrunian-dojo/build_yun.py
"""
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
WOKA = os.path.join(HERE, '..', 'woka')
PARTS = os.path.join(WOKA, 'sect-parts')
LOOK = [('body', 'male-skin3'), ('hair', 'topknot-silver'), ('clothes', 'tunic-meridia'), ('accessory', 'jian')]


def compose():
    tall = Image.new('RGBA', (96, 256), (0, 0, 0, 0))
    for part, name in LOOK:
        tall.alpha_composite(Image.open(os.path.join(PARTS, part, name + '.png')).convert('RGBA'))
    stock = Image.new('RGBA', (96, 128), (0, 0, 0, 0))
    for r in range(4):
        for c in range(3):
            cell = tall.crop((c * 32, r * 64, c * 32 + 32, r * 64 + 64)).resize((16, 32), Image.NEAREST)
            stock.paste(cell, (c * 32 + 8, r * 32))
    return tall, stock


def tile_sheet(tall):
    """128x224 like the old master sheet at 32 px. Yun stands (facing down) at the tall 32x64 size: head in the first
    tile, feet in the tile under it (Wendell, yun-sect-look-1: "Seems a little small in the room")."""
    sheet = Image.new('RGBA', (128, 224), (0, 0, 0, 0))
    sheet.paste(tall.crop((32, 0, 64, 64)), (0, 0))
    return sheet


if __name__ == '__main__':
    tall, stock = compose()
    tall.save(os.path.join(WOKA, 'sheets-tall', 'sect', 'yun.png'))
    stock.save(os.path.join(WOKA, 'sheets', 'sect', 'yun.png'))
    tile_sheet(tall).save(os.path.join(HERE, 'src16', 'YunSect.png'))
    print('wrote yun.png (tall and stock) and src16/YunSect.png')
