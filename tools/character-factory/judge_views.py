"""Judge every reference view the sheet holds, and ask for the art it does not hold.

  python3 judge_views.py <views.json> <sheet.png> <out-dir> [<turnaround-dir>]

A view with a "sheet" field comes from the turnaround folder, and is skipped when that folder is not given.

Each view needs out-dir/view-<name>.png with its ID picture and meta file. No hand trace is needed: the drawing and
our render are both sorted into four materials (cream cloth, dark cloth and leather gear, shin wraps, skin) and compared.
  zones        overlap of each material, below the chin
  proportions  widths at four heights, the hem and the trouser cuff, against the figure's own height
  lines        how much of the drawing's inner line work we have
overall is the geometric mean of the three, so one bad measure cannot hide behind two good ones."""
import hashlib, json, os, sys, numpy as np, cv2
from judge import code, GROUPS

def scale(v):
    """small figures are blown up four times, so both kinds are judged at about 800 pixels tall"""
    return 1 if v['floor'] - v['chin'] >= 600 else 4

CLASSES = ['cream', 'dark', 'wrap', 'skin', 'brown']
OURS = {'cream': ['tunic', 'sleeve_r', 'sleeve_l'], 'dark': ['sash', 'tails', 'pants', 'collar'],
        'wrap': ['wrap_r', 'wrap_l'], 'skin': ['skin', 'head'], 'brown': ['boot_r', 'boot_l', 'bracer_r', 'bracer_l']}
# close views, as boxes in fractions of chin-to-floor height: (top below the chin, bottom below the chin, half width)
PARTS = {'collar': (-0.02, 0.13, 0.16), 'sash knot': (0.20, 0.42, 0.14), 'shin wraps': (0.70, 0.90, 0.20), 'boots': (0.88, 1.01, 0.22)}

def lab(bgr): return cv2.cvtColor(bgr, cv2.COLOR_BGR2LAB).astype(np.float32)

def drawn(sheet, v):
    """the figure in one box of the sheet, and which material each pixel is"""
    x0, y0, x1, y1 = v['box']; K = scale(v)
    crop = cv2.resize(sheet[y0:y1, x0:x1], None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC)
    m = np.zeros(crop.shape[:2], np.uint8)
    cv2.setRNGSeed(1)
    cv2.grabCut(crop, m, (8, 8, crop.shape[1] - 16, crop.shape[0] - 16), np.zeros((1, 65)), np.zeros((1, 65)), 6, cv2.GC_INIT_WITH_RECT)
    fig = ((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD))
    # read by hue and colourfulness, so shade does not turn cream cloth into skin; thresholds sampled off the sheet
    L, A_, B_ = np.moveaxis(lab(cv2.bilateralFilter(crop, 9, 40, 7)), 2, 0); A_ = A_ - 128; B_ = B_ - 128
    skin = (A_ >= 20) & (B_ >= 25) & (L > 90)
    cream = ~skin & (A_ < 20) & (((L >= 105) & (B_ >= 15)) | ((L >= 85) & (A_ < 13) & (B_ >= 12)))
    # dark cloth (trousers, sash) has no yellow in it; brown leather (boots, bracers) has a little; tan straps have a lot.
    # sampled on A2-slender: trousers b 1, sash b 0, boots b 5, bracers b 9, straps b 24
    dark = ~skin & ~cream & (np.hypot(A_, B_) < 14) & (B_ < 4)
    brown = ~skin & ~cream & ~dark & (B_ < 16) & (L < 125)
    cls = np.select([~fig, skin, cream, dark, brown], [0, 4, 1, 2, 5], 3).astype(np.uint8)
    low = int((v['floor'] - v['box'][1] - 0.22 * (v['floor'] - v['chin'])) * K)    # the shins: pale straps are wrap, not tunic
    cls[low:][cls[low:] == 1] = 3
    return crop, cv2.medianBlur(cls, 5)

def ours(out, v, shape):
    """our render of the same view, moved onto the drawing's chin and floor lines"""
    base = f"{out}/view-{v['name']}"
    meta = json.load(open(base + '-meta.json'))
    beauty = cv2.imread(base + '.png'); ids = cv2.imread(base + '-id.png')[:, :, ::-1].astype(int)
    cls = np.zeros(ids.shape[:2], np.uint8)
    for i, n in enumerate(CLASSES):
        for g in OURS[n]: cls[np.abs(ids - code(g)).sum(2) < 40] = i + 1
    K = scale(v); y0 = v['box'][1]; s = (v['floor'] - v['chin']) * K / (meta['floor_row'] - meta['chin_row'])
    ty = (v['floor'] - y0) * K - s * meta['floor_row']
    return beauty, cls, s, ty

def centre(cls, top):
    """the middle of the clothes below the chin, which stays put whatever the hair and hands do"""
    xs = np.nonzero((cls[top:] > 0) & (cls[top:] < 4))[1]
    return float(np.median(xs))

def measures(cls, chin_row, floor_row):
    H = floor_row - chin_row; m = {}
    row = lambda h: cls[int(floor_row - h * H)]
    for h, n in ((0.80, 'width_chest'), (0.63, 'width_waist'), (0.50, 'width_hip'), (0.28, 'width_trouser')):
        xs = np.nonzero((row(h) > 0) & (row(h) < 3))[0]
        m[n] = (xs.max() - xs.min()) / H if len(xs) else 0.0
    for n, k in (('hem', 1), ('cuff', 2)):
        rows = np.nonzero((cls == k).sum(1) > 0.03 * H)[0]; rows = rows[(rows > chin_row) & (rows < floor_row)]
        m[n] = (floor_row - rows.max()) / H if len(rows) else 0.0
    return m

def judge_view(sheet, v, out):
    crop, d = drawn(sheet, v)
    beauty, o, s, ty = ours(out, v, crop.shape)
    K = scale(v); y0 = v['box'][1]; chin = int((v['chin'] - y0) * K); floor = int((v['floor'] - y0) * K)
    big = cv2.warpAffine(o, np.float32([[s, 0, 0], [0, s, ty]]), (int(o.shape[1] * s) + 1, crop.shape[0]), flags=cv2.INTER_NEAREST)
    tx = centre(d, chin) - centre(big, chin)
    A = np.float32([[s, 0, tx], [0, s, ty]]); size = (crop.shape[1], crop.shape[0])
    o = cv2.warpAffine(o, A, size, flags=cv2.INTER_NEAREST)
    mine = cv2.warpAffine(beauty, A, size, flags=cv2.INTER_LINEAR, borderValue=(96, 95, 101))
    zones = {}; area = {}
    for i, n in enumerate(CLASSES):
        a, b = d[chin:] == i + 1, o[chin:] == i + 1
        area[n] = int(a.sum()); zones[n] = 100 * float((a & b).sum()) / max(1, int((a | b).sum()))
    zone = sum(zones[n] * area[n] for n in CLASSES) / max(1, sum(area.values()))
    md, mo = measures(d, chin, floor), measures(o, chin, floor)
    prop = {}
    for n in md:
        tol = 0.06 if n in ('hem', 'cuff') else 0.25 * max(md[n], 1e-6)     # a quarter too wide, or 6% of height off, scores nothing
        prop[n] = 100 * max(0.0, 1 - abs(md[n] - mo[n]) / tol)
    inner = cv2.erode(((d > 0) & (o > 0)).astype(np.uint8), np.ones((5, 5), np.uint8)) > 0; inner[:chin] = False
    edges = lambda im: (cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (0, 0), 1.2), 20, 55) > 0) & inner
    ed, em = edges(crop), edges(mine)
    near = lambda e: cv2.dilate(e.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
    rec = (ed & near(em)).sum() / max(1, ed.sum()); pre = (em & near(ed)).sum() / max(1, em.sum())
    R = {'view': v['name'], 'zones': zone, 'proportions': float(np.mean(list(prop.values()))),
         'lines': float(200 * rec * pre / max(1e-6, rec + pre)), 'height_px': v['floor'] - v['chin'],
         'per_zone': {n: round(z, 1) for n, z in zones.items()},
         'measures': {n: {'drawn': round(float(md[n]), 3), 'ours': round(float(mo[n]), 3)} for n in md}}
    R['overall'] = float(np.prod([max(R[k], 1) for k in ('zones', 'proportions', 'lines')]) ** (1 / 3))
    for k in ('zones', 'proportions', 'lines', 'overall'): R[k] = round(R[k], 1)
    R['parts'], closes = parts(crop, mine, d, o, chin, floor, ed, em)
    paint = np.uint8([(60, 56, 58), (170, 200, 225), (90, 70, 60), (90, 160, 200), (110, 150, 225), (40, 60, 100)])     # BGR per material
    cell = [crop, mine, paint[d], paint[o]]
    cell = [cv2.resize(c, (int(c.shape[1] * 700 / c.shape[0]), 700), interpolation=cv2.INTER_AREA) for c in cell]
    pic = np.hstack(cell)
    bar = np.full((44, pic.shape[1], 3), (27, 28, 30), np.uint8)
    cv2.putText(bar, '%s  %.0f   zones %.0f  shape %.0f  lines %.0f' % (v['name'], R['overall'], R['zones'], R['proportions'], R['lines']),
                (10, 30), cv2.FONT_HERSHEY_SIMPLEX, .62, (215, 225, 235), 1, cv2.LINE_AA)
    return R, np.vstack([bar, pic]), closes

def parts(crop, mine, d, o, chin, floor, ed, em):
    """each close view scored on its own (material agreement and line agreement in its box), and cut at 2.5x from
    the drawing and from our render at the same box, so a person can see what the number saw"""
    H = floor - chin; cx = int(np.median(np.nonzero(d[chin:] > 0)[1])); out = {}; rows = []
    for name, (a, b, w) in PARTS.items():
        y0, y1 = max(0, int(chin + a * H)), min(d.shape[0], int(chin + b * H)); x0, x1 = max(0, int(cx - w * H)), min(d.shape[1], int(cx + w * H))
        D, O = d[y0:y1, x0:x1], o[y0:y1, x0:x1]; hit = D > 0
        agree = 100 * float((D == O)[hit | (O > 0)].mean()) if (hit | (O > 0)).any() else 0.0
        e1, e2 = ed[y0:y1, x0:x1], em[y0:y1, x0:x1]; near = lambda e: cv2.dilate(e.astype(np.uint8), np.ones((7, 7), np.uint8)) > 0
        rec = (e1 & near(e2)).sum() / max(1, e1.sum()); pre = (e2 & near(e1)).sum() / max(1, e2.sum())
        lines = 100 * float(2 * rec * pre / max(1e-6, rec + pre))
        out[name] = {'materials': round(agree, 1), 'lines': round(lines, 1), 'score': round(float(np.sqrt(max(agree, 1) * max(lines, 1))), 1), 'box': [x0, y0, x1, y1]}
        k = 300 / max(1, y1 - y0)
        A, B = [cv2.resize(c[y0:y1, x0:x1], None, fx=k, fy=k, interpolation=cv2.INTER_CUBIC) for c in (crop, mine)]
        for img, t in ((A, f'drawing: {name}'), (B, f'ours: {name}  {out[name]["score"]:.0f}')): cv2.putText(img, t, (6, 22), 0, .6, (235, 235, 235), 2, cv2.LINE_AA)
        rows.append(np.hstack([A, np.full((A.shape[0], 6, 3), 27, np.uint8), B]))
    w = max(r.shape[1] for r in rows); rows = [cv2.copyMakeBorder(r, 0, 6, 0, w - r.shape[1], cv2.BORDER_CONSTANT, value=(27, 28, 30)) for r in rows]
    return out, np.vstack(rows)

def compare(before, now):
    """part by part, this run against the last kept one: a part that scores worse is named so its last version is kept"""
    B = {v['view']: v for v in before['views']}; table = {'keep': [], 'roll_back': [], 'views': {}}
    for v in now['views']:
        b = B.get(v['view']);
        if not b or 'parts' not in b: continue
        row = {}
        for p, s in v['parts'].items():
            d = round(s['score'] - b['parts'][p]['score'], 1); row[p] = d
            (table['roll_back'] if d < -2 else table['keep']).append(f"{v['view']}: {p} {d:+.1f}")
        table['views'][v['view']] = row
    return table

def art_request(V, out):
    """what the drawings cannot settle: sides with no picture, and pictures too small to judge detail"""
    lines = ['# Art request', '', 'The factory could not judge these from the drawings it was given.', '']
    start = len(lines)
    for body in sorted({v['body'] for v in V['views']}):
        have = {}
        for v in V['views']:
            if v['body'] == body: have[v['side']] = max(have.get(v['side'], 0), v['floor'] - v['chin'])
        missing = [s for s in V['need'] if s not in have]
        small = [f'{s} ({h} px)' for s, h in have.items() if h < V['min_height_px']]
        if missing: lines.append(f"- {body}: no {', '.join(missing)} view.")
        if small: lines.append(f"- {body}: too small to judge detail: {', '.join(small)}.")
    if len(lines) == start:
        open(f'{out}/art-request.md', 'w').write('# Art request\n\nNothing is missing: every body has a front, side and back view large enough to judge.\n')
        return
    refs = V.get('references', [])
    if refs:
        lines += ['', '## Store references', '',
                  'Open each picture with `read_picture` on the Council Board and check its sha256.',
                  'If you cannot open one, say so and stop. Do not draw from memory.', '']
        for r in refs:
            lines += [f"- **{r['name']}** ({r['file']})", f"  - id: `{r['id']}`", f"  - sha256: `{r['sha256']}`", f"  - {r['use']}"]
    lines += ['', '## What to draw', '',
              f"Draw one turnaround per body, all wearing the {V.get('outfit', 'same outfit')}: front, three-quarter, side and back.",
              f"Make each figure at least {V['min_height_px']} pixels from chin to floor. A 1536×1024 image per body does this.",
              'Every figure is an adult and fully dressed. Keep each body and face as the reference draws it.',
              'Stand straight with arms held slightly out. Use a plain background and even light, with no labels over the figure.',
              'Also draw one sheet of close views: collar, sash knot and shin wraps, each from front and back.']
    open(f'{out}/art-request.md', 'w').write('\n'.join(lines) + '\n')

if __name__ == '__main__':
    views_f, sheet_f, out, *turn = sys.argv[1:]
    V = json.load(open(views_f)); sheets = {None: cv2.imread(sheet_f)}
    if not turn: V['views'] = [v for v in V['views'] if 'sheet' not in v]
    for v in V['views']:
        n = v.get('sheet')
        if n not in sheets:
            path = os.path.join(turn[0], n)
            got = hashlib.sha256(open(path, 'rb').read()).hexdigest()
            assert got == v['sha256'], f'{n} is not the picture the boxes were measured on'
            sheets[n] = cv2.imread(path)
    got = [judge_view(sheets[v.get('sheet')], v, out) for v in V['views']]
    scores = [r for r, _, _ in got]
    mean = lambda keep: round(float(np.mean([r['overall'] for r, v in zip(scores, V['views']) if keep(v)])), 1) if any(map(keep, V['views'])) else None
    totals = {'overall': mean(lambda v: True), 'sheet': mean(lambda v: 'sheet' not in v), 'turnarounds': mean(lambda v: 'sheet' in v)}
    json.dump({**totals, 'views': scores}, open(f'{out}/views-score.json', 'w'), indent=1)
    for (r, p, c), v in zip(got, V['views']):
        os.makedirs(f'{out}/sheets', exist_ok=True)
        top = cv2.resize(p, (int(p.shape[1] * 520 / p.shape[0]), 520), interpolation=cv2.INTER_AREA); W = max(top.shape[1], c.shape[1])
        pad = lambda im: cv2.copyMakeBorder(im, 0, 6, 0, W - im.shape[1], cv2.BORDER_CONSTANT, value=(27, 28, 30))
        cv2.imwrite(f"{out}/sheets/{v['name']}.jpg", np.vstack([pad(top), pad(c)]), [cv2.IMWRITE_JPEG_QUALITY, 88])
    prev = os.environ.get('BEFORE')
    if prev and os.path.exists(prev): json.dump(compare(json.load(open(prev)), {'views': scores}), open(f'{out}/parts-compare.json', 'w'), indent=1)
    w = max(p.shape[1] for _, p, _ in got); pics = [cv2.copyMakeBorder(p, 0, 6, 0, w - p.shape[1], cv2.BORDER_CONSTANT, value=(27, 28, 30)) for _, p, _ in got]
    n = 4 if turn else 2
    pics += [np.full_like(pics[0], (27, 28, 30))] * (-len(pics) % n)
    cv2.imwrite(f'{out}/judge-views.png', np.vstack([np.hstack(pics[i:i + n]) for i in range(0, len(pics), n)]))
    art_request(V, out)
    for r in scores: print(f"  {r['view']:30s} overall {r['overall']:5.1f}  zones {r['zones']:5.1f}  shape {r['proportions']:5.1f}  lines {r['lines']:5.1f}")
    print('averages', totals)
