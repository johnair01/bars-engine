#!/usr/bin/env python3
"""Draw the plan of map.json with the primary loop from route.json: the dimensioned map as a picture (Experiment 001)."""
import json, sys, pathlib
from PIL import Image, ImageDraw, ImageFont
D = pathlib.Path(__file__).resolve().parents[2] / 'public/foundry/bare-mountain'
M = json.loads((D / 'map.json').read_text()); RT = json.loads((D / 'route.json').read_text())
S, PAD = 16, 60; B = M['bounds']; W = int((B['x1'] - B['x0']) * S) + 2 * PAD; H = int((B['z1'] - B['z0']) * S) + 2 * PAD + 40
P = lambda x, z: (PAD + (x - B['x0']) * S, PAD + (z - B['z0']) * S)
im = Image.new('RGB', (W, H), '#f3ead6'); g = ImageDraw.Draw(im)
try: F = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf', 15); f = ImageFont.truetype('/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf', 12)
except OSError: F = f = ImageFont.load_default()
def col(y, role):
    if role in ('stair', 'landing'): return '#c9a46a'
    t = max(0, min(1, y / 12)); a, b = (226, 216, 190), (120, 112, 98); return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))
for s in M['solids']:
    if s['kind'] == 'slab': g.rectangle([*P(s['x0'], s['z0']), *P(s['x1'], s['z1'])], fill=col(s['top'], s['role']), outline='#8d8573' if s['role'] != 'stair' else None)
    elif s['kind'] == 'disc': x, z, r = s['x'], s['z'], s['r']; g.ellipse([*P(x - r, z - r), *P(x + r, z + r)], fill='#e7d9b5', outline='#a3322a', width=2)
    elif s['kind'] == 'ramp': g.rectangle([*P(s['x0'], s['z0']), *P(s['x1'], s['z1'])], fill='#9fbf9a', outline='#4f7a55')
for s in M['solids']:
    if s['kind'] == 'blocker': g.rectangle([*P(s['x0'], s['z0']), *P(s['x1'], s['z1'])], fill='#2b2118')
for leg in RT['legs']:
    pts = [P(p['x'], p['z']) for p in leg['points']]; g.line(pts, fill='#2f6f6a', width=3)
for a in M['anchors']:
    x, y = P(a['x'], a['z']); g.ellipse([x - 5, y - 5, x + 5, y + 5], fill='#a3322a')
for z in M['zones']:
    x0, z0, x1, z1 = z['bounds']; cx, cy = P((x0 + x1) / 2, (z0 + z1) / 2); lv = z['level']
    t = f"{z['name']} ({lv})"; w = g.textlength(t, font=F); g.rectangle([cx - w / 2 - 4, cy - 10, cx + w / 2 + 4, cy + 10], fill='#f3ead6'); g.text((cx - w / 2, cy - 9), t, fill='#2b2118', font=F)
for sid, (x, z) in {'S1': (-22, -2), 'S2': (-10, -20), 'S3': (10, -20), 'S4': (26, -24), 'R1': (40.5, 5), 'R2': (36.5, 5), 'R3': (31.5, 11)}.items():
    cx, cy = P(x, z); g.text((cx - 8, cy - 7), sid, fill='#2b2118', font=f)
x0, y0 = P(-40, 30); g.line([x0, y0 + 25, x0 + 20 * S, y0 + 25], fill='#2b2118', width=3)
for i in range(5): g.line([x0 + i * 5 * S, y0 + 19, x0 + i * 5 * S, y0 + 31], fill='#2b2118', width=2)
g.text((x0 + 20 * S + 8, y0 + 17), '20 m', fill='#2b2118', font=F)
g.text((PAD, 18), f"Bare Mountain Proving Grounds, map {M['version']}: 84 m by 88 m, levels 0, +3, +6, +7 and +12 m. " + 'Teal line: the primary loop. Red dots: anchors. Green: 1:8 ramps.', fill='#2b2118', font=F)
out = pathlib.Path(sys.argv[1]) if len(sys.argv) > 1 else D / 'plan.png'; im.save(out); print(out, im.size)
