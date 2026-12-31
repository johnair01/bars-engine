"""OpenCV judges our render against the drawing, part by part. The drawing is the reference.

  python3 judge.py <trace.json> <sheet.png> <masks.npz> <render.png> <out-dir>

Needs the render's ID picture and its meta file (render.py writes both). Writes score.json and judge.png.
Four measures, each 0 to 100. They are measures, not taste: his eye is still the judge of the look.
  outline  overlap of the whole figure's silhouette
  parts    overlap of each garment with where it is drawn (area weighted)
  colour   median colour distance per garment (Lab)
  detail   how much of the drawing's inner line work (folds, seams) we have"""
import json, sys, numpy as np, cv2

GROUPS = ['skin', 'head', 'tunic', 'sleeve_r', 'sleeve_l', 'sash', 'tails', 'pants', 'wrap_r', 'wrap_l',
          'boot_r', 'boot_l', 'bracer_r', 'bracer_l', 'collar', 'pendant']
K = 4

def group(name):
    for g in ('sleeve_r', 'sleeve_l', 'bracer_r', 'bracer_l', 'wrap_r', 'wrap_l', 'boot_r', 'boot_l', 'sash', 'pendant', 'collar', 'head'):
        if name.startswith(g): return g
    if name.startswith(('tunic', 'yoke')): return 'tunic'
    if name.startswith('tail'): return 'tails'
    if name.startswith(('leg_', 'seat')): return 'pants'
    if name.startswith('cord'): return 'wrap_r' if '_r_' in name else 'wrap_l'
    if name.startswith(('body', 'seam')): return 'skin'
    return 'head'

def code(g):                                   # the flat colour each group wears in the ID picture (RGB)
    i = GROUPS.index(g) + 1
    return ((i % 3) * 110 + 30, (i // 3 % 3) * 110 + 30, (i // 9) * 110 + 30)

def judge(trace_f, sheet_f, masks_f, render_f, out):
    T = json.load(open(trace_f)); meta = json.load(open(render_f[:-4] + '-meta.json'))
    sheet = cv2.resize(cv2.imread(sheet_f), None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC)
    M = dict(np.load(masks_f))
    beauty = cv2.imread(render_f); ids = cv2.imread(render_f[:-4] + '-id.png')[:, :, ::-1].astype(int)
    ours = {g: (np.abs(ids - code(g)).sum(2) < 40).astype(np.uint8) for g in GROUPS}
    fig = np.clip(sum(ours.values()), 0, 1).astype(np.uint8)
    # the drawn figure: everything inside a rectangle round the traced parts that GrabCut says is not backdrop
    pts = np.array([p for poly in T['parts'].values() for p in poly])
    x0, x1 = int(pts[:, 0].min()) - 6, int(pts[:, 0].max()) + 6
    y0, y1 = T['figure']['chin_y'] - 52, T['figure']['floor_y'] + 6
    crop = sheet[y0 * K:y1 * K, x0 * K:x1 * K]
    m = np.full(crop.shape[:2], cv2.GC_PR_BGD, np.uint8)
    m[:, int(crop.shape[1] * .15):int(crop.shape[1] * .85)] = cv2.GC_PR_FGD
    m[:6] = m[-6:] = cv2.GC_BGD; m[:, :6] = m[:, -6:] = cv2.GC_BGD
    union = np.zeros(sheet.shape[:2], bool)
    for v in M.values(): union |= v
    m[union[y0 * K:y1 * K, x0 * K:x1 * K]] = cv2.GC_FGD
    cv2.setRNGSeed(1); cv2.grabCut(crop, m, None, np.zeros((1, 65)), np.zeros((1, 65)), 5, cv2.GC_INIT_WITH_MASK)
    drawn_fig = ((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD)).astype(np.uint8)
    # bring our render into the drawing's frame: same chin line, same floor line, same sash middle
    f = T['figure']
    s = (f['floor_y'] - f['chin_y']) * K / (meta['floor_row'] - meta['chin_row'])
    ty = (f['floor_y'] - y0) * K - s * meta['floor_row']
    cx_d = np.nonzero(M['sash'][y0 * K:y1 * K, x0 * K:x1 * K])[1].mean()
    cx_o = np.nonzero(ours['sash'])[1].mean()
    A = np.float32([[s, 0, cx_d - s * cx_o], [0, s, ty]]); size = (crop.shape[1], crop.shape[0])
    warp = lambda im, flag=cv2.INTER_NEAREST: cv2.warpAffine(im, A, size, flags=flag)
    mine = warp(beauty, cv2.INTER_LINEAR); mfig = warp(fig)
    iou = lambda a, b: float((a & b).sum()) / max(1, int((a | b).sum()))
    R = {'outline': 100 * iou(drawn_fig > 0, mfig > 0), 'per_part': {}}
    lab = lambda im: cv2.cvtColor(im, cv2.COLOR_BGR2LAB).astype(float)
    ld, lm = lab(crop), lab(mine); area = 0; shape = 0; col = 0
    for name, v in M.items():
        d = v[y0 * K:y1 * K, x0 * K:x1 * K]
        o = warp(ours['tails' if name == 'tails' else name]) > 0
        if not d.sum(): continue
        P = {'overlap': 100 * iou(d, o)}
        if o.sum() > 50:
            md, mo = np.median(ld[d], 0), np.median(lm[o], 0)
            diff = (md - mo) * [100 / 255, 1, 1]
            P['colour_distance'] = float(np.linalg.norm(diff))
            P['colour'] = 100 * max(0.0, 1 - P['colour_distance'] / 30)
            P['drawn_bgr'] = np.median(crop[d], 0).tolist(); P['made_bgr'] = np.median(mine[o], 0).tolist()
        else: P['colour'] = 0.0
        R['per_part'][name] = {k: (round(x, 1) if isinstance(x, float) else x) for k, x in P.items()}
        a = int(d.sum()); area += a; shape += a * P['overlap']; col += a * P['colour']
    R['parts'] = shape / area; R['colour'] = col / area
    inner = cv2.erode((drawn_fig & (mfig > 0)).astype(np.uint8), np.ones((9, 9), np.uint8)) > 0
    edges = lambda im: (cv2.Canny(cv2.GaussianBlur(cv2.cvtColor(im, cv2.COLOR_BGR2GRAY), (0, 0), 2.0), 20, 55) > 0) & inner
    ed, em = edges(crop), edges(mine)
    near = lambda e: cv2.dilate(e.astype(np.uint8), np.ones((17, 17), np.uint8)) > 0
    rec = (ed & near(em)).sum() / max(1, ed.sum()); pre = (em & near(ed)).sum() / max(1, em.sum())
    R['detail'] = float(200 * rec * pre / max(1e-6, rec + pre))
    for k in ('outline', 'parts', 'colour', 'detail'): R[k] = round(float(R[k]), 1)
    R['overall'] = round(float(np.mean([R[k] for k in ('outline', 'parts', 'detail')])), 1)   # colour is dyed to match, so it cannot vouch for itself
    json.dump(R, open(f'{out}/score.json', 'w'), indent=1)
    # the picture: drawing, ours in the same frame, and where the two outlines disagree
    over = (crop * .35).astype(np.uint8)
    over[(drawn_fig > 0) & (mfig > 0)] = (150, 150, 150)
    over[(drawn_fig > 0) & (mfig == 0)] = (60, 60, 230)          # drawn, we miss it (red)
    over[(drawn_fig == 0) & (mfig > 0)] = (230, 170, 40)         # ours, not drawn (blue)
    back = np.full_like(crop, (96, 95, 101)); back[mfig > 0] = mine[mfig > 0]
    pic = np.hstack([cv2.resize(i, None, fx=.6, fy=.6, interpolation=cv2.INTER_AREA) for i in (crop, back, over)])
    bar = np.full((64, pic.shape[1], 3), (27, 28, 30), np.uint8)
    cv2.putText(bar, 'outline %(outline).0f  parts %(parts).0f  colour %(colour).0f  detail %(detail).0f  overall %(overall).0f' % R,
                (14, 42), cv2.FONT_HERSHEY_SIMPLEX, .8, (215, 225, 235), 2, cv2.LINE_AA)
    cv2.imwrite(f'{out}/judge.png', np.vstack([bar, pic]))
    return R

if __name__ == '__main__':
    R = judge(*sys.argv[1:])
    print({k: R[k] for k in ('outline', 'parts', 'colour', 'detail', 'overall')})
    for k, v in R['per_part'].items(): print(f"  {k:9s} overlap {v['overlap']:5.1f}  colour distance {v.get('colour_distance', 0):5.1f}")
