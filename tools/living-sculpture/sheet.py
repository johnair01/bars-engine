# python3 sheet.py out.jpg cols label1=file1 ... ; files cropped to content and laid out on a grid with labels
import sys
from PIL import Image, ImageDraw, ImageFont
out, cols = sys.argv[1], int(sys.argv[2]); items = [a.split('=',1) for a in sys.argv[3:]]
F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 22)
ims = [(l, Image.open(f).convert('RGB') if f != '-' else None) for l, f in items]
w = max(i.width for _, i in ims if i); h = max(i.height for _, i in ims if i)
rows = (len(ims) + cols - 1) // cols; S = Image.new('RGB', (cols * w, rows * (h + 34)), '#f4efe8'); d = ImageDraw.Draw(S)
for k, (l, i) in enumerate(ims):
    x, y = (k % cols) * w, (k // cols) * (h + 34)
    if i: S.paste(i, (x, y + 34))
    d.text((x + 10, y + 5), l, fill='#2a2420', font=F)
S.save(out, quality=88)
