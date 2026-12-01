# python3 cmp.py out.jpg label=file ... : each image cropped to the figure (non-background) and scaled to the same height
import sys
from PIL import Image, ImageDraw, ImageFont, ImageChops
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 20); H = int(__import__('os').environ.get('H', 760))
def fig(path, box=None):
    im = Image.open(path).convert('RGB')
    if box: im = im.crop(box)
    bg = Image.new('RGB', im.size, im.getpixel((2, 2))); d = ImageChops.difference(im, bg).convert('L').point(lambda v: 255 if v > 18 else 0); bb = d.getbbox()
    if bb and not box: im = im.crop((max(0, bb[0] - 20), max(0, bb[1] - 10), min(im.width, bb[2] + 20), min(im.height, bb[3] + 10)))
    return im.resize((int(im.width * H / im.height), H))
items = []
for a in sys.argv[2:]:
    l, f = a.split('=', 1); box = None
    if '@' in f: f, b = f.split('@'); box = tuple(int(x) for x in b.split(','))
    items.append((l, fig(f, box)))
W = sum(i.width for _, i in items) + 10 * len(items); S = Image.new('RGB', (W, H + 30), '#f4efe8'); d = ImageDraw.Draw(S); x = 0
for l, i in items: S.paste(i, (x, 30)); d.text((x + 6, 4), l, fill='#2a2420', font=F); x += i.width + 10
S.save(sys.argv[1], quality=88)
