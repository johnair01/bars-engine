"""Judge our render against the six close views of the construction sheet (A2-details.png): collar, sash knot and
boots with shin wraps, front (top row) and back (bottom row).

  python3 detail_views.py <views.json> <turnaround-dir> <out-dir>

The close views are drawn larger than any turnaround, so they are not laid pixel on pixel over our render. Each one is
read into the same materials judge_views.py uses, and scored on how much of each material it holds against the same box
cut from our slender turnaround render, front or back. A part that wears the wrong mix of cloth, leather and skin scores
low whatever the pose. Writes detail-views.jpg (drawn close view beside ours, with both material maps) and
detail-views.json."""
import hashlib, json, os, sys, numpy as np, cv2
from judge_views import drawn, ours, centre, CLASSES, PARTS

DETAILS = {'file': 'A2-details.png', 'sha256': '25bbf480f6aa38428c0b606fcd71820e43300929057462623dd88a864c81c559'}
PANELS = [('collar', 'front', 0, 0, ['collar']), ('sash knot', 'front', 1, 0, ['sash knot']), ('boots', 'front', 2, 0, ['shin wraps', 'boots']),
          ('collar', 'back', 0, 1, ['collar']), ('sash knot', 'back', 1, 1, ['sash knot']), ('boots', 'back', 2, 1, ['shin wraps', 'boots'])]
PAINT = np.uint8([(60, 56, 58), (170, 200, 225), (90, 70, 60), (90, 160, 200), (110, 150, 225), (40, 60, 100)])

BACKDROP = (111, 8, 7)    # L, a, b of the sheet's plain backdrop, sampled beside the boots

def whole_panel(img, boots=False):
    """a close view fills its panel: no GrabCut, only the plain backdrop that touches the panel's edge is left out.
    The same thresholds as judge_views.drawn; in the boots panels the pale straps are wrap, as on the shins there"""
    L, A_, B_ = np.moveaxis(cv2.cvtColor(cv2.bilateralFilter(img, 9, 40, 7), cv2.COLOR_BGR2LAB).astype(np.float32), 2, 0); A_ -= 128; B_ -= 128
    near = ((np.abs(L - BACKDROP[0]) < 14) & (np.abs(A_ - BACKDROP[1]) < 5) & (np.abs(B_ - BACKDROP[2]) < 5)).astype(np.uint8)
    n, lab = cv2.connectedComponents(near); edge = set(lab[0]) | set(lab[-1]) | set(lab[:, 0]) | set(lab[:, -1]); edge.discard(0)
    bg = np.isin(lab, list(edge))
    skin = (A_ >= 20) & (B_ >= 25) & (L > 90)
    cream = ~skin & (A_ < 20) & (((L >= 105) & (B_ >= 15)) | ((L >= 85) & (A_ < 13) & (B_ >= 12)))
    dark = ~skin & ~cream & (np.hypot(A_, B_) < 14) & (B_ < 4)
    brown = ~skin & ~cream & ~dark & (B_ < 16) & (L < 125)
    cls = np.select([bg, skin, cream, dark, brown], [0, 4, 1, 2, 5], 3).astype(np.uint8)
    if boots: cls[cls == 1] = 3
    return cv2.medianBlur(cls, 5)

def our_view(turn_dir, out, v):
    sheet = cv2.imread(os.path.join(turn_dir, v['sheet'])); crop, d = drawn(sheet, v)
    beauty, o, s, ty = ours(out, v, crop.shape); y0 = v['box'][1]; chin = int(v['chin'] - y0); floor = int(v['floor'] - y0)
    big = cv2.warpAffine(o, np.float32([[s, 0, 0], [0, s, ty]]), (int(o.shape[1] * s) + 1, crop.shape[0]), flags=cv2.INTER_NEAREST)
    A = np.float32([[s, 0, centre(d, chin) - centre(big, chin)], [0, s, ty]]); size = (crop.shape[1], crop.shape[0])
    return cv2.warpAffine(beauty, A, size, flags=cv2.INTER_LINEAR, borderValue=(96, 95, 101)), cv2.warpAffine(o, A, size, flags=cv2.INTER_NEAREST), d, chin, floor

def share(cls):
    n = max(1, int((cls > 0).sum())); return np.array([(cls == i + 1).sum() / n for i in range(len(CLASSES))])

if __name__ == '__main__':
    views_f, turn_dir, out = sys.argv[1:4]
    path = os.path.join(turn_dir, DETAILS['file'])
    assert hashlib.sha256(open(path, 'rb').read()).hexdigest() == DETAILS['sha256'], 'A2-details.png is not the stored construction sheet'
    det = cv2.imread(path); PW, PH = det.shape[1] // 3, det.shape[0] // 2
    V = {v['name']: v for v in json.load(open(views_f))['views']}
    got = {side: our_view(turn_dir, out, V[f'turn-slender-{side}']) for side in ('front', 'back')}
    res, rows = [], []
    for name, side, cx, cy, boxes in PANELS:
        panel = det[cy * PH:(cy + 1) * PH, cx * PW:(cx + 1) * PW]; dc = whole_panel(panel, boots=name == 'boots')
        mine, o, d, chin, floor = got[side]; H = floor - chin; mid = int(np.median(np.nonzero(d[chin:] > 0)[1]))
        a = min(PARTS[b][0] for b in boxes); b_ = max(PARTS[b][1] for b in boxes); w = max(PARTS[b][2] for b in boxes)
        y0, y1 = max(0, int(chin + a * H)), min(o.shape[0], int(chin + b_ * H)); x0, x1 = max(0, int(mid - w * H)), min(o.shape[1], int(mid + w * H))
        oc, mc = o[y0:y1, x0:x1], mine[y0:y1, x0:x1]
        sd, so = share(dc), share(oc); score = round(100 * (1 - 0.5 * float(np.abs(sd - so).sum())), 1)
        res.append({'part': name, 'side': side, 'score': score, 'drawn': dict(zip(CLASSES, sd.round(3).tolist())), 'ours': dict(zip(CLASSES, so.round(3).tolist()))})
        k = 300 / panel.shape[0]; size = lambda im: cv2.resize(im, (int(im.shape[1] * 300 / im.shape[0]), 300), interpolation=cv2.INTER_NEAREST if im.ndim == 2 else cv2.INTER_AREA)
        cells = [size(panel), size(PAINT[dc]), size(mc), size(PAINT[oc])]
        cv2.putText(cells[0], f'drawn {side} {name}', (6, 22), 0, .6, (235, 235, 235), 2, cv2.LINE_AA)
        cv2.putText(cells[2], f'ours {score:.0f}', (6, 22), 0, .6, (235, 235, 235), 2, cv2.LINE_AA)
        row = np.hstack(sum([[c, np.full((300, 6, 3), 27, np.uint8)] for c in cells], [])); rows.append(row)
    W = max(r.shape[1] for r in rows); rows = [cv2.copyMakeBorder(r, 0, 6, 0, W - r.shape[1], cv2.BORDER_CONSTANT, value=(27, 28, 30)) for r in rows]
    cv2.imwrite(f'{out}/detail-views.jpg', np.vstack(rows), [cv2.IMWRITE_JPEG_QUALITY, 88])
    mean = round(float(np.mean([r['score'] for r in res])), 1)
    json.dump({'mean': mean, 'sheet': DETAILS, 'views': res}, open(f'{out}/detail-views.json', 'w'), indent=1)
    for r in res: print(f"  {r['side']:5s} {r['part']:10s} {r['score']:5.1f}  drawn {r['drawn']}  ours {r['ours']}")
    print('mean', mean)
