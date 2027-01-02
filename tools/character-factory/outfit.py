"""Sculpt a drawn outfit on top of a body. The same trace fits any body.

  python3 outfit.py trace  <trace.json> <sheet.png> <out-dir>              -> outfit.json  (measurements, colours)
  python3 outfit.py fit    <outfit.json> <body-ref.json> <out-dir>         -> ease.json    (solved against the drawing)
  python3 outfit.py wear   <outfit.json> <ease.json> <body.json> <out.json>-> garment meshes for that body

Bodies are Face Lab body JSON: {p: points in metres (y up, z forward), f: quads, r: region per quad}.
OpenCV reads the drawing and judges the fit. The body is never changed."""
import sys, json, os, numpy as np, cv2

N = 48                      # points round every ring
ANG = np.linspace(-np.pi, np.pi, N, endpoint=False)

# ---------------------------------------------------------------- the drawing
def trace(tr, sheet, out):
    T = json.load(open(tr)); K = 4
    im = cv2.resize(cv2.imread(sheet), None, fx=K, fy=K, interpolation=cv2.INTER_CUBIC)
    R = {'name': T['name'], 'figure': T['figure'], 'arm': T['arm'], 'collar': T.get('collar'), 'pendant': T.get('pendant'), 'parts': {}}
    check = im.copy()
    masks = {}
    for name, poly in T['parts'].items():
        seed = np.zeros(im.shape[:2], np.uint8); cv2.fillPoly(seed, [np.int32(np.array(poly) * K)], 1)
        k = np.ones((13, 13), np.uint8)
        x, y, w, h = cv2.boundingRect(seed); P_ = 80                     # cut only round the part: minutes become seconds
        win = (slice(max(y - P_, 0), y + h + P_), slice(max(x - P_, 0), x + w + P_))
        seed = seed[win]
        m = np.full(seed.shape, cv2.GC_BGD, np.uint8)
        m[cv2.dilate(seed, k) > 0] = cv2.GC_PR_BGD; m[seed > 0] = cv2.GC_PR_FGD; m[cv2.erode(seed, k, iterations=2) > 0] = cv2.GC_FGD
        cv2.setRNGSeed(1)
        cv2.grabCut(im[win], m, None, np.zeros((1, 65)), np.zeros((1, 65)), 4, cv2.GC_INIT_WITH_MASK)
        got = np.zeros(im.shape[:2], np.uint8); got[win] = ((m == cv2.GC_FGD) | (m == cv2.GC_PR_FGD)).astype(np.uint8)
        n, lab, st, _ = cv2.connectedComponentsWithStats(got)
        if n > 1: got = (lab == 1 + st[1:, 4].argmax()).astype(np.uint8)
        ys, xs = np.nonzero(got); masks[name] = got > 0
        rows = {}
        for y in np.unique(ys):
            if y % K: continue
            cols = xs[ys == y]; rows[int(y // K)] = [float(cols.min()) / K, float(cols.max()) / K]
        bgr = np.median(im[got > 0], axis=0)
        R['parts'][name] = {'rows': rows, 'top': float(ys.min()) / K, 'bottom': float(ys.max()) / K, 'colour': [int(bgr[2]), int(bgr[1]), int(bgr[0])]}
        c, _ = cv2.findContours(got, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE); cv2.drawContours(check, c, -1, (255, 230, 80), 2)
    os.makedirs(out, exist_ok=True)
    json.dump(R, open(f'{out}/outfit.json', 'w'))
    np.savez_compressed(f'{out}/drawn-masks.npz', **masks)
    pts = np.array([p for poly in T['parts'].values() for p in poly])
    (x0, y0), (x1, y1) = np.maximum(pts.min(0) - 12, 0), pts.max(0) + 12
    cv2.imwrite(f'{out}/trace-check.png', check[y0 * K:y1 * K, x0 * K:x1 * K])

# ---------------------------------------------------------------- the body
class Body:
    def __init__(s, path):
        B = json.load(open(path)); P = np.array(B['p'], float)
        Q = [f for f, r in zip(B['f'], B['r']) if r == 'body']
        s.P = P; s.T = np.array([t for q in Q for t in ((q[0], q[1], q[2]), (q[0], q[2], q[3]))])
        s.floor = P[:, 1].min(); used = P[np.unique(s.T)]
        arm = np.array(B.get('arm_weight', np.zeros(len(P)))); s.arm = arm
        s.trunk = s.T[arm[s.T].max(1) < 0.5]
        ring = np.array(B['p'])[B['neck']]; s.neck = float(ring[:, 1].mean())
        s.H = s.neck + 0.011 - s.floor                      # floor to chin, the drawing's ruler
        # arm: from the shoulder to the farthest point of the hand
        right = used[used[:, 0] > 0]
        tip = np.array(B['tip']) if 'tip' in B else right[right[:, 0].argmax()]
        sy = s.floor + 0.91 * s.H
        sh = right[(np.abs(right[:, 1] - sy) < 0.02) & (right[:, 0] < 0.19)]
        s.sx = float(np.percentile(sh[:, 0], 92)) if len(sh) else 0.15
        s.shoulder = np.array([s.sx, sy, float(np.median(sh[:, 2])) if len(sh) else 0.0])
        s.shoulder = np.array(B['shoulder']) if 'shoulder' in B else s.shoulder; s.sx = float(s.shoulder[0])
        s.wrist = s.shoulder + (tip - s.shoulder) * 0.76
        s.side = {}
    def cut(s, o, n, keep, tris=None):
        """points where the body's surface crosses a plane, filtered by keep(points)"""
        T = s.T if tris is None else tris
        d = (s.P - o) @ n; D = d[T]; hit = T[(D.min(1) < 0) & (D.max(1) >= 0)]
        pts = []
        for a, b in ((0, 1), (1, 2), (2, 0)):
            i, j = hit[:, a], hit[:, b]; m = (d[i] < 0) != (d[j] < 0)
            t = d[i[m]] / (d[i[m]] - d[j[m]])
            pts.append(s.P[i[m]] + (s.P[j[m]] - s.P[i[m]]) * t[:, None])
        p = np.concatenate(pts) if pts else np.zeros((0, 3))
        return p[keep(p)] if len(p) else p

def ring_radius(p, c, e1, e2):
    """the outline of a cross section as one radius per angle (a taut cloth bridges the hollows)"""
    q = np.c_[(p - c) @ e1, (p - c) @ e2].astype(np.float32)
    hull = cv2.convexHull(q)[:, 0, :]
    out = np.zeros(N)
    for i, a in enumerate(ANG):
        d = np.array([np.sin(a), np.cos(a)]); best = 0.0
        for k in range(len(hull)):
            p0, p1 = hull[k], hull[(k + 1) % len(hull)]; e = p1 - p0
            den = d[0] * e[1] - d[1] * e[0]
            if abs(den) < 1e-12: continue
            t = (p0[0] * e[1] - p0[1] * e[0]) / den; u = (p0[0] * d[1] - p0[1] * d[0]) / den
            if t > 0 and -1e-6 <= u <= 1 + 1e-6: best = max(best, t)
        out[i] = best
    return out

def torso_ring(b, y, limit):
    p = b.cut(np.array([0, y, 0.0]), np.array([0, 1.0, 0]), lambda p: np.abs(p[:, 0]) < limit, b.trunk)
    c = np.array([0.0, y, (p[:, 2].max() + p[:, 2].min()) / 2])
    return c, ring_radius(p, c, np.array([1.0, 0, 0]), np.array([0, 0, 1.0]))

def leg_ring(b, y, sign):
    p = b.cut(np.array([0, y, 0.0]), np.array([0, 1.0, 0]), lambda p: (p[:, 0] * sign > 0.001) & (np.abs(p[:, 0]) < 0.3), b.trunk)
    c = np.array([(p[:, 0].max() + p[:, 0].min()) / 2, y, (p[:, 2].max() + p[:, 2].min()) / 2])
    return c, ring_radius(p, c, np.array([1.0, 0, 0]), np.array([0, 0, 1.0]))

def loops(b, o, n):
    """the plane's cut through the skin, as separate closed outlines: the arm is one, the chest is another"""
    d = (b.P - o) @ n; D = d[b.T]; up = {}
    def root(k):
        while up.setdefault(k, k) != k: up[k] = up[up[k]]; k = up[k]
        return k
    at = {}
    for tri in b.T[(D.min(1) < 0) & (D.max(1) >= 0)]:
        cross = [tuple(sorted((int(tri[x]), int(tri[y])))) for x, y in ((0, 1), (1, 2), (2, 0)) if (d[tri[x]] < 0) != (d[tri[y]] < 0)]
        for i, j in cross: at[(i, j)] = b.P[i] + (b.P[j] - b.P[i]) * d[i] / (d[i] - d[j])
        up[root(cross[0])] = root(cross[1])
    out = {}
    for k, p in at.items(): out.setdefault(root(k), []).append(p)
    return [np.array(v) for v in out.values() if len(v) >= 8]

def arm_ring(b, t, sign):
    m = np.array([sign, 1, 1.0]); a, w = b.shoulder * m, b.wrist * m
    n = (w - a) / np.linalg.norm(w - a)
    e1 = np.cross(n, [0, 0, 1.0]); e1 /= np.linalg.norm(e1); e2 = np.cross(e1, n)
    # near the shoulder the cut runs into the chest: take the first place down the arm where the arm stands alone
    for u in np.arange(t, t + 0.6, 0.04):
        o = a + (w - a) * u
        own = [p for p in loops(b, o, n) if np.linalg.norm(p.mean(0) - o) < 0.07 and np.linalg.norm(p - p.mean(0), axis=1).max() < 0.095]
        if own:
            p = min(own, key=lambda p: np.linalg.norm(p.mean(0) - o)); c = p.mean(0)
            return c + (w - a) * (t - u), ring_radius(p, c, e1, e2), e1, e2
    raise ValueError(f'no arm found at {t:.2f} of the {"left" if sign > 0 else "right"} arm')

def points(c, r, e1=np.array([1.0, 0, 0]), e2=np.array([0, 0, 1.0])):
    return c + np.outer(r * np.sin(ANG), e1) + np.outer(r * np.cos(ANG), e2)

def tube(rings, closed=True):
    V = np.concatenate(rings); F = []
    for j in range(len(rings) - 1):
        for i in range(N):
            a, b_ = j * N + i, j * N + (i + 1) % N
            F.append([a, b_, b_ + N, a + N])
    return V, F

# ---------------------------------------------------------------- the clothes
def smooth(v, k=2):
    for _ in range(k): v = np.r_[v[0], (v[:-2] + 2 * v[1:-1] + v[2:]) / 4, v[-1]] if len(v) > 2 else v
    return v

def heights(O, b):
    """the drawing's rows as heights on this body"""
    f = O['figure']
    return lambda y: b.floor + (f['floor_y'] - y) / (f['floor_y'] - f['chin_y']) * b.H

def build(O, ease, b):
    at = heights(O, b); P = O['parts']; G = []
    def add(name, V, F, col): G.append({'name': name, 'p': np.round(V, 5).tolist(), 'f': F, 'colour': col})
    top_y = b.floor + 0.952 * b.H                                    # just under the neck
    waist = at((P['sash']['top'] + P['sash']['bottom']) / 2); hem = at(P['tunic']['bottom']); side_hem = at(P['tunic']['bottom'] - 18)
    crotch = b.floor + 0.53 * b.H
    hips = b.floor + 0.585 * b.H
    # bodice and skirt, one loft
    gather = at(P['pants']['bottom'])
    def leg_cloth(y, sign):
        c, r = leg_ring(b, min(y, b.floor + 0.515 * b.H), sign); c = c.copy(); c[1] = y
        E = ease['pants']
        e = float(np.interp((y - b.floor) / b.H, E['y_frac_h'][::-1], E['ease'][::-1]))
        k = float(np.clip((crotch + 0.04 - y) / (0.24 * b.H), 0, 1)); e = 0.006 + max(e - 0.006, 0) * k * k * (3 - 2 * k)
        d = points(c, r + e) - c
        d[:, 0] = np.where(d[:, 0] * sign < -abs(c[0]) * 0.96, -sign * abs(c[0]) * 0.96, d[:, 0])      # legs do not cross
        return c + d
    def torso(extra, ys, e_key):
        rings = []; prev = None; hip_c, hip_r = torso_ring(b, hips, 0.35)
        for y in ys:
            if y >= hips:
                limit = b.sx + 0.035 if y > b.floor + 0.8 * b.H else 0.35    # hips may be wider than shoulders
                c, r = torso_ring(b, y, limit)
            else:
                c, r = np.array([0, y, hip_c[2]]), hip_r.copy()          # cloth hangs from the hips
                if y > crotch - 0.02:
                    q = b.cut(np.array([0, y, 0.0]), np.array([0, 1.0, 0]), lambda q: np.abs(q[:, 0]) < 0.35, b.trunk)
                    if len(q) > 2: r = np.maximum(r, ring_radius(q, c, np.array([1.0, 0, 0]), np.array([0, 0, 1.0])))
            e = float(np.interp(y, ease[e_key]['y_frac_h'][::-1], ease[e_key]['ease'][::-1])) if e_key in ease else 0.0
            r = r + extra + max(e, 0.0)
            if y < crotch + 0.04:                                          # outside the trousers
                under = np.concatenate([leg_cloth(y, -1), leg_cloth(y, 1)])
                r = np.maximum(r, ring_radius(under, c, np.array([1.0, 0, 0]), np.array([0, 0, 1.0])) + 0.012 + extra - 0.012)
            rings.append((c, r))
        R = np.array([r for _, r in rings])
        for i in range(N): R[:, i] = np.maximum(smooth(R[:, i], 3), R[:, i])             # smoothing may not sink the cloth into the body
        return [points(c, r) for (c, _), r in zip(rings, R)]
    def creased(rr, deep, count, lean, weight):
        """rings pushed in and out in folds: deep metres, count folds round, leaning as they fall"""
        out = []
        for j, ring in enumerate(rr):
            u = j / max(len(rr) - 1, 1); c = ring.mean(0); d = ring - c; d[:, 1] = 0
            d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
            w = np.abs(np.sin(count / 2 * ANG + lean * u)) ** 0.6 - 0.6
            out.append(ring + d * (deep * weight(u) * w)[:, None])
        return out
    ys = np.linspace(top_y, hem, 36)
    rings = torso(0.017, ys, 'tunic')                               # clear of the body even in the deepest fold
    rings = creased(rings, 0.012, 14, 1.5, lambda u: max(0.0, u - 0.45) * 1.8)
    V, F = tube(rings); front = 0.5 + 0.5 * np.cos(ANG)
    vv = V.reshape(len(ys), N, 3)
    for i in range(N):
        low = side_hem + (hem - side_hem) * front[i] ** 6                  # longest at the front middle
        col = vv[:, i, 1]; col = np.where(col < waist, waist - (waist - col) * (waist - low) / (waist - hem), col)
        vee = 0.085 * max(0.0, 1 - abs(ANG[i]) / 0.6)
        col = np.minimum(col, top_y - vee)
        # the column has moved up, so it needs the width the cloth had at its new height (the seat is wider there)
        c = vv[:, :, [0, 2]].mean(1); d = vv[:, i, [0, 2]] - c; r = np.linalg.norm(d, axis=1)
        wide = np.interp(col, vv[::-1, i, 1].copy(), r[::-1].copy())
        vv[:, i, [0, 2]] = c + d * (np.maximum(r, wide) / np.maximum(r, 1e-9))[:, None]
        vv[:, i, 1] = col
    add('tunic', vv.reshape(-1, 3), F, P['tunic']['colour'])
    # sleeves and bracers along the arm
    arm = O['arm']; frac = lambda y: (y - arm['shoulder_y']) / (arm['wrist_y'] - arm['shoulder_y'])
    for sign, side in ((-1, 'r'), (1, 'l')):
        def sleeve(t0, t1, e0, e1_, name, col, n=14):
            rr = []
            for k, t in enumerate(np.linspace(t0, t1, n)):
                c, r, a1, a2 = arm_ring(b, max(t, 0.06), sign)
                if t < 0.06: c = c + (b.shoulder - b.wrist) * np.array([sign, 1, 1]) * (0.06 - t) * np.array([1, 1, 1])
                rr.append(points(c, r + e0 + (e1_ - e0) * k / (n - 1), a1, a2))
            add(name, *tube(rr), col)
        end = float(np.clip(frac((P['sleeve_r']['bottom'] + P['sleeve_l']['bottom']) / 2), 0.25, 0.6))
        sleeve(0.0, end, 0.008, 0.024, f'sleeve_{side}', P['tunic']['colour'])
        br = P[f'bracer_{side}']
        sleeve(float(np.clip(frac(br['top']), 0.5, 0.75)), 0.99, 0.009, 0.006, f'bracer_{side}', br['colour'])
    # sash, and its two hanging ends
    s_top, s_bot = at(P['sash']['top']), at(P['sash']['bottom'])
    bands = torso(0.018, np.linspace(s_top, s_bot, 19), 'tunic')
    for j in range(1, 18):                                             # three wound turns of cloth
        c = bands[j].mean(0); d = bands[j] - c; d[:, 1] = 0; d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        bands[j] = bands[j] + d * 0.008 * abs(np.sin(np.pi * j / 6))
    add('sash', *tube(bands), P['sash']['colour'])
    ring = torso(0.030, np.linspace(s_bot + 0.02, b.floor + 0.55 * b.H, 14), 'tunic')
    knot = N // 2 + 3
    for k, (off, end) in enumerate(((0, at(P['tails']['bottom'])), (3, at(P['tails']['bottom'] - 28)))):
        yy = np.linspace(s_bot + 0.015, end, 14); V = []
        for j, y in enumerate(yy):
            c, r = torso_ring(b, max(y, hips), 0.19)
            e = float(np.interp(y, ease['tunic']['y_frac_h'][::-1], ease['tunic']['ease'][::-1])) if 'tunic' in ease else 0
            z = c[2] + r[N // 2] + 0.028 + max(e, 0) * 0.6 + 0.004 * k
            x = 0.035 + off * 0.009 + 0.012 * j / 13
            w = 0.016
            V += [[x - w, y, z], [x + w, y, z]]
        add(f'tail_{k}', np.array(V), [[2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2] for j in range(13)], P['tails']['colour'])
    # trousers: a seat, then one full leg each, gathered at the ankle
    add('seat', *tube(torso(0.001, np.linspace(waist, crotch, 10), 'seat')), P['pants']['colour'])
    for sign in (-1, 1):
        rr = [leg_cloth(y, sign) for y in np.linspace(crotch + 0.04, gather, 22)]
        rr = creased(rr, 0.022, 10, 5.0 * sign, lambda u: np.sin(np.pi * u) ** 0.5 if u > 0 else 0)
        add(f'leg_{"r" if sign < 0 else "l"}', *tube(rr), P['pants']['colour'])
        # shin wraps with crossed cords, and boots
        side = 'r' if sign < 0 else 'l'
        yy = np.linspace(gather + 0.015, at(P[f'wrap_{side}']['bottom']) - 0.01, 12); wr = []
        for y in yy:
            c, r = leg_ring(b, y, sign); wr.append((c, r + 0.009))
        add(f'wrap_{side}', *tube([points(c, r) for c, r in wr]), P[f'wrap_{side}']['colour'])
        cord = [int(v * 0.45) for v in P[f'wrap_{side}']['colour']]
        for turn in (1, -1):
            V = []
            ts = np.linspace(0, 1, 90)
            for t in ts:
                y = yy[1] + (yy[-2] - yy[1]) * t
                c, r = leg_ring(b, y, sign); a = turn * t * 2 * np.pi * 1.6
                rad = float(np.interp(a, ANG, r, period=2 * np.pi)) + 0.012
                q = c + np.array([np.sin(a) * rad, 0, np.cos(a) * rad])
                V += [q + [0, 0.005, 0], q - [0, 0.005, 0]]
            add(f'cord_{side}_{turn}', np.array(V), [[2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2] for j in range(len(ts) - 1)], cord)
        foot = b.P[np.unique(b.T)]; foot = foot[(foot[:, 0] * sign > 0) & (foot[:, 1] < b.floor + 0.11 * b.H)]
        rr = []
        for y in np.linspace(b.floor + 0.11 * b.H, b.floor + 0.002, 9):
            band = foot[np.abs(foot[:, 1] - y) < 0.022]
            if len(band) < 3: band = foot[np.argsort(np.abs(foot[:, 1] - y))[:40]]
            c = np.array([(band[:, 0].max() + band[:, 0].min()) / 2, y, (band[:, 2].max() + band[:, 2].min()) / 2])
            rr.append(points(c, ring_radius(band, c, np.array([1.0, 0, 0]), np.array([0, 0, 1.0])) + 0.011))
        V, F = tube(rr); V = np.r_[V, [rr[-1].mean(0)]]
        F += [[(len(rr) - 1) * N + i, (len(rr) - 1) * N + (i + 1) % N, len(V) - 1] for i in range(N)]
        add(f'boot_{side}', V, F, P[f'boot_{side}']['colour'])
    # crossed collar band and pendant, laid on the front of the tunic
    tv = vv.reshape(len(vv), N, 3)
    # the yoke: the body's own surface over the shoulders, lifted a little, with the neck opening cut out
    T = b.T; N3 = np.zeros_like(b.P); fn = np.cross(b.P[T[:, 1]] - b.P[T[:, 0]], b.P[T[:, 2]] - b.P[T[:, 0]])
    for i in range(3): np.add.at(N3, T[:, i], fn)
    N3 /= np.linalg.norm(N3, axis=1, keepdims=True) + 1e-12
    if (N3[T[:, 0], 0] * b.P[T[:, 0], 0]).sum() < 0: N3 = -N3
    ce = b.P[T].mean(1); x, y, z = ce[:, 0], ce[:, 1], ce[:, 2]
    vee = (z > -0.02) & (np.abs(x) < (y - (top_y - 0.085)) * 0.55)
    take = (y > top_y - 0.07) & (y < b.neck - 0.004) & (np.abs(x) < b.sx + 0.04) & ~vee
    arm = (b.arm[T].mean(1) > 0.2)                                   # and the cap of each shoulder, however thick
    for sign in (-1, 1):
        o = b.shoulder * [sign, 1, 1]; d = b.wrist * [sign, 1, 1] - o; d /= np.linalg.norm(d)
        take |= arm & (x * sign > 0) & ((ce - o) @ d < 0.09) & (y < b.neck - 0.004)
    used, ix = np.unique(T[take], return_inverse=True)
    lift = 0.002 + 0.015 * np.clip((b.P[used, 1] - (top_y - 0.07)) / 0.045, 0, 1)     # its lower edge dives under the tunic
    lift = np.maximum(lift, 0.007 * (b.arm[used] > 0.2))
    add('yoke', b.P[used] + N3[used] * lift[:, None], ix.reshape(-1, 3).tolist(), P['tunic']['colour'])
    skin = b.P[np.unique(T)]
    def front_z(x, y):
        near = skin[(np.abs(skin[:, 0] - x) < 0.02) & (np.abs(skin[:, 1] - y) < 0.02)]
        return float(near[:, 2].max()) + 0.012 if len(near) else 0.05
    path = [(0.047, top_y + 0.018), (0.02, top_y - 0.062), (-0.012, top_y - 0.14), (-0.07, waist + 0.045), (-0.10, waist + 0.01)]
    for name, pth in (('collar', path), ('collar_under', [(-0.047, top_y + 0.018), (-0.024, top_y - 0.04), (0.012, top_y - 0.096)])):
        V = []
        xs, ys_ = np.array([p[0] for p in pth]), np.array([p[1] for p in pth])
        for t in np.linspace(0, 1, 30):
            u = t * (len(pth) - 1); x = np.interp(u, range(len(pth)), xs); y = np.interp(u, range(len(pth)), ys_)
            for dx in (-0.013, 0.013): V.append([x + dx, y, front_z(x + dx, y) + 0.006])
        add(name, np.array(V), [[2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2] for j in range(29)], P['sash']['colour'])
    py = top_y - 0.075; px = 0.018; V = [[px, py, front_z(px, py) + 0.015]]
    for a in np.linspace(0, 2 * np.pi, 20, endpoint=False):
        x, y = px + 0.022 * np.cos(a), py + 0.022 * np.sin(a); V.append([x, y, front_z(x, y) + 0.011])
    add('pendant', np.array(V), [[0, 1 + i, 1 + (i + 1) % 20] for i in range(20)], [96, 150, 120])
    return G

# ---------------------------------------------------------------- the judge
def silhouette(G, b, yaw, names, scale=1000):
    """front-view mask of the named garments, turned as the drawn figure is turned"""
    c, s = np.cos(np.radians(yaw)), np.sin(np.radians(yaw))
    W, H = 1400, 2000; m = np.zeros((H, W), np.uint8)
    for g in G:
        if not any(g['name'].startswith(n) for n in names): continue
        V = np.array(g['p']); x = V[:, 0] * c + V[:, 2] * s
        Q = np.c_[W / 2 + x * scale, H - 100 - (V[:, 1] - b.floor) * scale].astype(np.int32)
        for f in g['f']: cv2.fillConvexPoly(m, Q[f], 1)
    return m

def widths(O, G, b, yaw, part, names, fracs, scale=1000):
    """drawn width and built width (metres) at the same heights"""
    f = O['figure']; px = b.H / (f['floor_y'] - f['chin_y'])       # metres per sheet pixel
    m = silhouette(G, b, yaw, names, scale); drawn = []; made = []
    rows = {int(k): v for k, v in O['parts'][part]['rows'].items()}
    for h in fracs:
        y = f['floor_y'] - h * (f['floor_y'] - f['chin_y'])
        near = min(rows, key=lambda k: abs(k - y)); x0, x1 = rows[near]; drawn.append((x1 - x0) * px)
        row = int(m.shape[0] - 100 - h * b.H * scale); cols = np.nonzero(m[row])[0]
        made.append((cols.max() - cols.min()) / scale if len(cols) else 0)
    return np.array(drawn), np.array(made)

def fit(outfit, body, out):
    O = json.load(open(outfit)); b = Body(body); f = O['figure']; yaw = f['yaw_deg']
    h = lambda y: (f['floor_y'] - y) / (f['floor_y'] - f['chin_y'])
    t, p = O['parts']['tunic'], O['parts']['pants']
    zones = {'tunic': ('tunic', ['tunic'], np.linspace(h(t['bottom'] - 24), h(O['parts']['sash']['bottom'] + 3), 6)[::-1]),
             'pants': ('pants', ['leg_', 'seat'], np.linspace(h(p['bottom'] - 3), h(p['bottom'] - 52), 8)[::-1])}
    ease = {k: {'y_frac_h': [], 'ease': []} for k in zones}
    for k, (_, _, fr) in zones.items():
        ease[k] = {'y_frac_h': [float(b.floor + x * b.H) if k == 'tunic' else float(x) for x in fr], 'ease': [0.0] * len(fr)}
    ease['tunic']['body_floor'] = float(b.floor)
    history = []
    for it in range(7):
        G = build(O, ease, b); line = {}
        for k, (part, names, fr) in zones.items():
            d, m = widths(O, G, b, yaw, part, names, fr)
            line[k] = float(np.abs(d - m).mean() / (b.H / (f['floor_y'] - f['chin_y'])))
            e = np.array(ease[k]['ease']) + 0.35 * (d - m)
            ease[k]['ease'] = [float(v) for v in smooth(np.clip(e, 0, 0.12), 1)]
        history.append(line)
        print('round', it, 'width miss in sheet pixels:', {k: round(v, 2) for k, v in line.items()})
    ease['history'] = history
    json.dump(ease, open(f'{out}/ease.json', 'w'), indent=1)

def wear(outfit, easef, body, out):
    O = json.load(open(outfit)); E = json.load(open(easef)); b = Body(body)
    E = dict(E); t = E['tunic']
    E['tunic'] = {'y_frac_h': [y - t.get('body_floor', 0) + b.floor for y in t['y_frac_h']], 'ease': t['ease']}
    json.dump(build(O, E, b), open(out, 'w'))

if __name__ == '__main__':
    cmd, *a = sys.argv[1:]
    {'trace': trace, 'fit': fit, 'wear': wear}[cmd](*a)
