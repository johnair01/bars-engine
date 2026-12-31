"""Bring the body's arms to the angle the drawing holds them.

  python3 pose.py <outfit.json> <masks.npz> <body.json>...      (rewrites each body in place)

The angle is read off the drawing: the line from the middle of each sleeve to the middle of its bracer."""
import json, sys, numpy as np

outfit_f, masks_f, *bodies = sys.argv[1:]
M = np.load(masks_f); ang = []
for side in ('r', 'l'):
    (y0, x0), (y1, x1) = [np.argwhere(M[f'{p}_{side}']).mean(0) for p in ('sleeve', 'bracer')]
    ang.append(np.degrees(np.arctan2(abs(x1 - x0), y1 - y0)))
want = max(float(np.mean(ang)), 16.0)                      # closer than this and the hands enter the hips

def arm_of(V, E, hand, sh, d):
    """how much each point belongs to the arm, 0 to 1, read off the mesh so that no thickness is assumed.
    Everything joined to the hand past a cut down the upper arm is arm; the weight then fades out over the shoulder."""
    t = (V - sh) @ d
    n = len(V)
    for cut in (0.10, 0.14, 0.18, 0.22):
        core = np.zeros(n, bool); core[hand] = True
        keep = (t > cut)
        live = E[keep[E[:, 0]] & keep[E[:, 1]]]
        while True:
            grow = core.copy(); grow[live[core[live[:, 0]], 1]] = True; grow[live[core[live[:, 1]], 0]] = True
            if grow.sum() == core.sum(): break
            core = grow
        if (V[core, 0] > 0.09).all(): break                          # it has not run down into the chest
    free = ~core & (np.linalg.norm(V - (sh + d * cut / 2), axis=1) < cut / 2 + 0.11) & (V[:, 0] > sh[0] - 0.035)
    w = core.astype(float)
    a, b = E[:, 0], E[:, 1]; deg = np.bincount(E.ravel(), minlength=n)
    for _ in range(400):
        total = np.bincount(a, w[b], n) + np.bincount(b, w[a], n)
        w = np.where(free, total / np.maximum(deg, 1), core)
    return w

for path in bodies:
    B = json.load(open(path)); P = np.array(B['p'], float)
    body = sorted({i for f, r in zip(B['f'], B['r']) if r == 'body' for i in f})
    floor = P[body, 1].min(); H = np.array(B['p'])[B['neck']][:, 1].mean() + 0.011 - floor
    weight = np.zeros(len(P)); tips, shoulders = [], []
    E = np.array(sorted({tuple(sorted((f[k], f[(k + 1) % len(f)]))) for f, r in zip(B['f'], B['r']) if r == 'body' for k in range(len(f))}))
    mine = np.array(body)
    for sign in (1, -1):
        V = P * [sign, 1, 1]
        tip = V[mine][V[mine][:, 0].argmax()]
        near = V[mine]; near = near[(np.abs(near[:, 1] - (floor + 0.91 * H)) < 0.02) & (near[:, 0] > 0) & (near[:, 0] < 0.19)]
        sh = np.array([np.percentile(near[:, 0], 92), floor + 0.91 * H, np.median(near[:, 2])])
        d = (tip - sh) / np.linalg.norm(tip - sh)
        w = arm_of(V, E, mine[V[mine][:, 0].argmax()], sh, d)
        turn = np.radians(np.degrees(np.arctan2(d[0], -d[1])) - want)
        a = -turn * w; rx, ry = V[:, 0] - sh[0], V[:, 1] - sh[1]
        V2 = V.copy()
        V2[:, 0] = sh[0] + rx * np.cos(a) - ry * np.sin(a)
        V2[:, 1] = sh[1] + rx * np.sin(a) + ry * np.cos(a)
        P[w > 0] = (V2 * [sign, 1, 1])[w > 0]; weight[w > 0] = w[w > 0]
        if sign == 1:
            rx, ry = tip[0] - sh[0], tip[1] - sh[1]; a = -turn
            tips = [sh[0] + rx * np.cos(a) - ry * np.sin(a), sh[1] + rx * np.sin(a) + ry * np.cos(a), tip[2]]
            shoulders = sh.tolist()
    B.update(p=np.round(P, 6).tolist(), arm_weight=np.round(weight, 3).tolist(), tip=[float(v) for v in tips], shoulder=shoulders)
    json.dump(B, open(path, 'w'))
    print(path.rsplit('/', 1)[-1], 'arms at %.0f degrees from upright' % want)
