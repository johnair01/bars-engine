"""Stand the figure as the drawing stands: OpenCV tries limb angles and keeps the best overlap.

  python3 stance.py <outfit.json> <masks.npz> <out-dir> <body name>...

Angles are searched on the first body, then given to every body. Cloth and skin move by the same rule."""
import json, sys, numpy as np, cv2

outfit_f, masks_f, out, *names = sys.argv[1:]
O = json.load(open(outfit_f)); f = O['figure']; M = dict(np.load(masks_f)); K = 4
yaw = np.radians(f['yaw_deg']); C, S = np.cos(yaw), np.sin(yaw)

def smooth(t): t = np.clip(t, 0, 1); return t * t * (3 - 2 * t)

class Figure:
    def __init__(s, n):
        s.n = n; s.B = json.load(open(f'{out}/body-{n}.json')); s.G = json.load(open(f'{out}/wear-{n}.json'))
        s.P = np.array(s.B['p'], float); ids = sorted({i for q, r in zip(s.B['f'], s.B['r']) if r == 'body' for i in q})
        s.body = np.array(ids); s.floor = s.P[ids, 1].min()
        s.H = s.P[s.B['neck'], 1].mean() + 0.011 - s.floor; s.hip = s.floor + 0.53 * s.H
        s.sh = np.array(s.B['shoulder']); s.arm = np.array(s.B['arm_weight'])

    def arm_move(s, V, sign, side, fwd, weight=None):
        """swing about the shoulder: side = degrees away from the body, fwd = degrees forward"""
        o = s.sh * [sign, 1, 1]; d = V - o
        w = smooth((np.linalg.norm(d, axis=1) - 0.0) / 0.10) if weight is None else weight
        a = np.radians(side) * sign * w; b = np.radians(-fwd) * w
        x, y, z = d[:, 0], d[:, 1], d[:, 2]
        x, y = x * np.cos(a) - y * np.sin(a), x * np.sin(a) + y * np.cos(a)
        y, z = y * np.cos(b) - z * np.sin(b), y * np.sin(b) + z * np.cos(b)
        return o + np.c_[x, y, z]

    def leg_move(s, V, sign, side, fwd):
        """slide the leg out from the hip, more the lower it is, so the feet stay on the floor"""
        drop = np.clip(s.hip - V[:, 1], 0, None)
        return V + np.c_[sign * np.tan(np.radians(side)) * drop, np.zeros(len(V)), np.tan(np.radians(fwd)) * drop]

ARM = lambda s: (f'sleeve_{s}', f'bracer_{s}')
def leg_group(name, s): return name in (f'leg_{s}', f'wrap_{s}', f'boot_{s}') or name.startswith(f'cord_{s}_')

ref = Figure(names[0])
px = (f['floor_y'] - f['chin_y']) / ref.H
sash = np.array(next(g['p'] for g in ref.G if g['name'] == 'sash'))
cx = np.nonzero(M['sash'])[1].mean() / K - (sash[:, 0] * C + sash[:, 2] * S).mean() * px

def overlap(parts, moved):
    """moved: list of (points, faces, mask name) -> mean overlap with the drawn masks"""
    got = []
    for name in {m for _, _, m in moved}:
        mine = np.zeros(M[name].shape, np.uint8)
        for V, F, m in moved:
            if m != name: continue
            X = cx + (V[:, 0] * C + V[:, 2] * S) * px; Y = f['floor_y'] - (V[:, 1] - ref.floor) * px
            Q = (np.c_[X, Y] * K).astype(np.int32)
            for q in F: cv2.fillConvexPoly(mine, Q[q], 1)
        d = M[name]; mine = mine > 0
        got.append((d & mine).sum() / max(1, (d | mine).sum()))
    return float(np.mean(got))

angles = {}
for sign, s in ((-1, 'r'), (1, 'l')):
    cloth = [(np.array(g['p']), g['f'], g['name'].rsplit('_', 1)[0] + f'_{s}') for g in ref.G if g['name'] in ARM(s)]
    angles['arm_' + s] = max(((a, b) for a in np.arange(-10, 21, 2.5) for b in np.arange(-25, 36, 5)),
        key=lambda t: overlap(None, [(ref.arm_move(V, sign, *t), F, m) for V, F, m in cloth]) - 0.0005 * (abs(t[0]) + abs(t[1])))
    cloth = [(np.array(g['p']), g['f'], ('wrap_' if g['name'].startswith('wrap') else 'boot_') + s) for g in ref.G if g['name'] in (f'wrap_{s}', f'boot_{s}')]
    angles['leg_' + s] = max(((a, b) for a in np.arange(-3, 13, 1.0) for b in np.arange(-10, 11, 2.0)),
        key=lambda t: overlap(None, [(ref.leg_move(V, sign, *t), F, m) for V, F, m in cloth]) - 0.0005 * (abs(t[0]) + abs(t[1])))

for n in names:
    F_ = Figure(n); P = F_.P.copy()
    for sign, s in ((-1, 'r'), (1, 'l')):
        a, l = angles['arm_' + s], angles['leg_' + s]
        side = F_.body[F_.P[F_.body, 0] * sign > 0]
        w = F_.arm[side]; P[side[w > 0]] = F_.arm_move(F_.P[side[w > 0]], sign, *a, weight=w[w > 0])
        legs = side[(F_.P[side, 1] < F_.hip) & (w == 0)]; P[legs] = F_.leg_move(P[legs], sign, *l)
        for g in F_.G:
            if g['name'] in ARM(s): g['p'] = np.round(F_.arm_move(np.array(g['p']), sign, *a), 5).tolist()
            elif leg_group(g['name'], s): g['p'] = np.round(F_.leg_move(np.array(g['p']), sign, *l), 5).tolist()
    F_.B['p'] = np.round(P, 6).tolist()
    json.dump(F_.B, open(f'{out}/body-{n}.json', 'w')); json.dump(F_.G, open(f'{out}/wear-{n}.json', 'w'))
print('stance, degrees (out, forward):', {k: tuple(float(x) for x in v) for k, v in angles.items()})
