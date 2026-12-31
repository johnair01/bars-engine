"""One command: a drawn outfit and a sheet go in, the outfit on every body comes out, with pictures.

  python3 factory.py --trace traces/a2-training-wrap.json --sheet <sheet.png> --out <dir> [--head <head.blend>]
"""
import argparse, json, os, subprocess, sys
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
a = argparse.ArgumentParser(description=__doc__)
a.add_argument('--trace', required=True); a.add_argument('--sheet', required=True); a.add_argument('--out', required=True)
a.add_argument('--bodies', default=f'{HERE}/bodies.json'); a.add_argument('--face', default=f'{HERE}/face.json')
a.add_argument('--views', default=f'{HERE}/views.json'); a.add_argument('--rounds', default=2); a.add_argument('--head'); a.add_argument('--head-config', default=f'{HERE}/head-gc01.json'); a.add_argument('--no-render', action='store_true'); a.add_argument('--turnarounds', help='folder of turnaround pictures named in views.json')
a = a.parse_args(); out = os.path.abspath(a.out); os.makedirs(out, exist_ok=True)
sys.path.insert(0, HERE)
run = lambda *c: subprocess.run(c, check=True)
outfit = lambda *c: run(sys.executable, f'{HERE}/outfit.py', *c)

names = list(json.load(open(a.bodies)))
run('node', f'{HERE}/fit-bodies.mjs', a.face, a.bodies, out)
outfit('trace', a.trace, a.sheet, out)
run(sys.executable, f'{HERE}/pose.py', f'{out}/outfit.json', f'{out}/drawn-masks.npz', *[f'{out}/body-{n}.json' for n in ['ref', *names]])
outfit('fit', f'{out}/outfit.json', f'{out}/body-{names[0]}.json', out)      # ease is solved on the first body
for n in names:
    outfit('wear', f'{out}/outfit.json', f'{out}/ease.json', f'{out}/body-{n}.json', f'{out}/wear-{n}.json')
run(sys.executable, f'{HERE}/stance.py', f'{out}/outfit.json', f'{out}/drawn-masks.npz', out, *names)
if a.no_render: sys.exit()

head = [os.path.abspath(a.head), a.head_config] if a.head else []
def shot(n, yaw):
    png = f'{out}/{n}-{yaw}.png'
    run(sys.executable, f'{HERE}/render.py', f'{out}/body-{n}.json', f'{out}/body-ref.json', f'{out}/wear-{n}.json', png, str(yaw), *head)
    return Image.open(png).convert('RGB')

def sheet(path, cells):
    try: font = ImageFont.truetype('DejaVuSans.ttf', 22)
    except OSError: font = ImageFont.load_default()
    im = Image.new('RGB', (sum(c.width for _, c in cells), 1010), (30, 28, 27)); d = ImageDraw.Draw(im); x = 0
    for label, c in cells: im.paste(c, (x, 50)); d.text((x + 16, 14), label, font=font, fill=(235, 225, 210)); x += c.width
    im.save(path)

T = json.load(open(a.trace))
yaw = T['figure']['yaw_deg']
# the colour loop: OpenCV compares each garment's colour with the drawing, and the cloth is re-dyed until they match
from judge import judge
dye = {}
def redye():
    for n in names:
        G = json.load(open(f'{out}/wear-{n}.json'))
        for g in G:
            key = next((k for k in dye if g['name'].startswith(k) or (k == 'tunic' and g['name'] == 'yoke') or
                        (k == 'pants' and g['name'].startswith(('leg_', 'seat'))) or (k == 'tails' and g['name'].startswith('tail_'))), None)
            if key: g['colour'] = dye[key]
        json.dump(G, open(f'{out}/wear-{n}.json', 'w'))
for it in range(int(a.rounds) + 1):
    shot(names[0], yaw)
    S = judge(a.trace, a.sheet, f'{out}/drawn-masks.npz', f'{out}/{names[0]}-{yaw}.png', out)
    print('judge round', it, {k: S[k] for k in ('outline', 'parts', 'colour', 'detail', 'overall')}, flush=True)
    if it == int(a.rounds): break
    G = {g['name']: g['colour'] for g in json.load(open(f'{out}/wear-{names[0]}.json'))}
    alias = {'tunic': 'tunic', 'pants': 'leg_r', 'tails': 'tail_0'}
    for part, v in S['per_part'].items():
        if 'made_bgr' in v:
            was = G[alias.get(part, part)]
            dye[part] = [int(min(255, max(5, was[i] * ((v['drawn_bgr'][2 - i] + 4) / (v['made_bgr'][2 - i] + 4)) ** 0.9))) for i in range(3)]
    redye()
pts = [p for poly in T['parts'].values() for p in poly]
box = (min(x for x, _ in pts) - 12, T['figure']['chin_y'] - 50, max(x for x, _ in pts) + 12, T['figure']['floor_y'] + 8)
drawn = Image.open(a.sheet).convert('RGB').crop(box); drawn = drawn.resize((int(drawn.width * 900 / drawn.height), 900), Image.LANCZOS)
sheet(f'{out}/vs-sheet.png', [('the sheet', drawn), ('same turn', shot(names[0], yaw)), ('front', shot(names[0], 0)), ('back', shot(names[0], 180))])
sheet(f'{out}/bodies.png', [(n, shot(n, 0)) for n in names])
# every view the sheet holds, each body against its own figure, and the art it does not hold
V = json.load(open(a.views))
for v in V['views']:
    if 'sheet' in v and not a.turnarounds: continue
    n = v['body']
    run(sys.executable, f'{HERE}/render.py', f'{out}/body-{n}.json', f'{out}/body-ref.json', f'{out}/wear-{n}.json', f"{out}/view-{v['name']}.png", str(v['yaw']), *head)
run(sys.executable, f'{HERE}/judge_views.py', a.views, a.sheet, out, *([a.turnarounds] if a.turnarounds else []))
print('look at', f'{out}/judge-views.png', f'{out}/art-request.md', f'{out}/judge.png', f'{out}/trace-check.png', f'{out}/vs-sheet.png', f'{out}/bodies.png')
