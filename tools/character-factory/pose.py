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

def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

for path in bodies:
    B = json.load(open(path)); P = np.array(B['p'], float)
    body = sorted({i for f, r in zip(B['f'], B['r']) if r == 'body' for i in f})
    floor = P[body, 1].min(); H = np.array(B['p'])[B['neck']][:, 1].mean() + 0.011 - floor
    weight = np.zeros(len(P)); tips, shoulders = [], []
    for sign in (1, -1):
        V = P[body] * [sign, 1, 1]
        tip = V[V[:, 0].argmax()]
        near = V[(np.abs(V[:, 1] - (floor + 0.91 * H)) < 0.02) & (V[:, 0] > 0) & (V[:, 0] < 0.19)]
        sh = np.array([np.percentile(near[:, 0], 92), floor + 0.91 * H, np.median(near[:, 2])])
        axis = tip - sh; L = np.linalg.norm(axis); d = axis / L
        t = (V - sh) @ d; off = np.linalg.norm(V - sh - np.outer(t, d), axis=1)
        w = smooth((t + 0.02) / 0.09) * (off < 0.11) * (t < L + 0.05) * (V[:, 0] > sh[0] - 0.035)
        turn = np.radians(np.degrees(np.arctan2(d[0], -d[1])) - want)
        a = -turn * w; rx, ry = V[:, 0] - sh[0], V[:, 1] - sh[1]
        V2 = V.copy()
        V2[:, 0] = sh[0] + rx * np.cos(a) - ry * np.sin(a)
        V2[:, 1] = sh[1] + rx * np.sin(a) + ry * np.cos(a)
        idx = np.array(body)[w > 0]
        P[idx] = (V2 * [sign, 1, 1])[w > 0]; weight[idx] = w[w > 0]
        if sign == 1:
            rx, ry = tip[0] - sh[0], tip[1] - sh[1]; a = -turn
            tips = [sh[0] + rx * np.cos(a) - ry * np.sin(a), sh[1] + rx * np.sin(a) + ry * np.cos(a), tip[2]]
            shoulders = sh.tolist()
    B.update(p=np.round(P, 6).tolist(), arm_weight=np.round(weight, 3).tolist(), tip=[float(v) for v in tips], shoulder=shoulders)
    json.dump(B, open(path, 'w'))
    print(path.rsplit('/', 1)[-1], 'arms at %.0f degrees from upright' % want)
