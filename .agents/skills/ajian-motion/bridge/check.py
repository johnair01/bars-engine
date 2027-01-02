"""Read a clips.json pack back on its body, measure it and draw it. Shares no code with bridge.py.

    python3 check.py <body.plain.glb> <pack.clips.json> <out folder>

For each clip: the lowest point of the skin (through the floor or floating), how far a planted
foot slides, the biggest jump of any bone between two frames, and for a loop the gap between
its last and first frame. It draws a sheet of frames from the front and the side. Look at the sheet.
"""
import base64, json, struct, sys
from pathlib import Path
import numpy as np
from scipy.spatial.transform import Rotation as R
from PIL import Image, ImageDraw


class Body:
    def __init__(self, path):
        raw = Path(path).read_bytes(); n = struct.unpack_from('<I', raw, 12)[0]
        self.d = d = json.loads(raw[20:20 + n]); self.bin = raw[28 + n:]
        N = len(d['nodes']); self.name = [x.get('name', '') for x in d['nodes']]
        self.par = np.full(N, -1)
        for i, x in enumerate(d['nodes']):
            for c in x.get('children', []): self.par[c] = i
        self.t = np.array([x.get('translation', [0, 0, 0]) for x in d['nodes']], float)
        self.q = np.array([x.get('rotation', [0, 0, 0, 1]) for x in d['nodes']], float)
        self.order = []
        def visit(i):
            if self.par[i] >= 0 and self.par[i] not in self.order: visit(self.par[i])
            if i not in self.order: self.order.append(i)
        for i in range(N): visit(i)
        node = next(x for x in d['nodes'] if 'mesh' in x); skin = d['skins'][node['skin']]
        prim = d['meshes'][node['mesh']]['primitives'][0]; a = prim['attributes']
        self.joints = np.array(skin['joints']); self.ibm = self.acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
        self.v = self.acc(a['POSITION']).astype(float); self.ji = self.acc(a['JOINTS_0']).astype(int)
        self.w = self.acc(a['WEIGHTS_0']).astype(float); self.w /= self.w.sum(1, keepdims=True)
        self.tri = self.acc(prim['indices']).reshape(-1, 3).astype(int)

    def acc(self, i):
        a = self.d['accessors'][i]; v = self.d['bufferViews'][a['bufferView']]
        w = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}[a['type']]
        dt = np.dtype({5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}[a['componentType']])
        off = v.get('byteOffset', 0) + a.get('byteOffset', 0); stride = v.get('byteStride', dt.itemsize * w)
        return np.ndarray((a['count'], w), dt, self.bin, off, strides=(stride, dt.itemsize)).copy()

    def pose(self, q=None, t=None):
        """World matrices for every node, given turns and places against the parent."""
        q = self.q if q is None else q; t = self.t if t is None else t
        G = np.tile(np.eye(4), (len(self.par), 1, 1))
        for i in self.order:
            M = np.eye(4); M[:3, :3] = R.from_quat(q[i]).as_matrix(); M[:3, 3] = t[i]
            G[i] = M if self.par[i] < 0 else G[self.par[i]] @ M
        return G

    def skin(self, G):
        S = G[self.joints] @ self.ibm
        out = np.zeros_like(self.v)
        for k in range(4):
            M = S[self.ji[:, k]]
            out += (np.einsum('vij,vj->vi', M[:, :3, :3], self.v) + M[:, :3, 3]) * self.w[:, k, None]
        return out


def clip_frames(body, pack, c):
    raw = base64.b64decode(pack['data']); n = c['frames']; B = len(c['bones'])
    q3 = np.frombuffer(raw, '<i2', n * B * 3, c['q']).reshape(B, n, 3) / 32767
    q = np.concatenate([q3, np.sqrt(np.clip(1 - (q3 ** 2).sum(-1, keepdims=True), 0, 1))], -1)
    p = np.frombuffer(raw, '<f4', n * 3, c['p']).reshape(n, 3)
    ix = [body.name.index(b) for b in c['bones']]; hip = body.name.index(c['hip'])
    held = {body.name.index(k): v for k, v in c.get('pose', {}).items()}
    for f in range(n):
        Q = body.q.copy(); T = body.t.copy()
        for k, v in held.items(): Q[k] = v
        Q[ix] = q[:, f] / np.linalg.norm(q[:, f], axis=1, keepdims=True); T[hip] = p[f]
        yield Q, T


def draw(V, tri, right, toward):
    """Flat-shaded picture of the skin seen by a camera that looks along -toward, with `right` to its right."""
    x = V @ right; depth = V @ toward
    a, b, c = (V[tri[:, k]] for k in range(3))
    nrm = np.cross(b - a, c - a); nrm /= np.maximum(np.linalg.norm(nrm, axis=1, keepdims=True), 1e-12)
    light = nrm @ (toward * .85 + np.array([0, .45, 0]) + right * .25)
    shade = np.clip(70 + 170 * np.clip(light, 0, 1), 0, 255).astype(int)
    keep = np.flatnonzero(nrm @ toward > -.05)          # drop faces turned away
    order = keep[np.argsort(depth[tri[keep]].mean(1))]
    return np.c_[x, V[:, 1]], order, shade


def sheet(body, frames, out, title, cols=8, size=260):
    lo = body.rest_v.min(0); hi = body.rest_v.max(0); H = hi[1] - lo[1]
    pick = np.linspace(0, len(frames) - 1, cols).round().astype(int)
    img = Image.new('RGB', (cols * size, 3 * size + 24), (211, 216, 220)); dr = ImageDraw.Draw(img)
    dr.text((6, 4), title, fill=(30, 30, 30))
    for col, f in enumerate(pick):
        V = frames[f]
        for row, (right, toward) in enumerate(body.views):
            P, order, shade = draw(V, body.tri, right, toward)
            cx = np.median(P[:, 0]); s = size * .86 / H
            X = (P[:, 0] - cx) * s + col * size + size / 2; Y = 24 + (row + 1) * size - 8 - (P[:, 1] - 0) * s
            floor = 24 + (row + 1) * size - 8
            dr.line([(col * size, floor), ((col + 1) * size, floor)], fill=(120, 110, 90))
            for t in order:
                i, j, k = body.tri[t]; g = int(shade[t])
                dr.polygon([(X[i], Y[i]), (X[j], Y[j]), (X[k], Y[k])], fill=(g, int(g * .93), int(g * .82)))
            dr.text((col * size + 6, 24 + row * size + 4), 'frame %d' % f, fill=(60, 60, 60))
    img.save(out)


def main():
    body = Body(sys.argv[1]); pack = json.loads(Path(sys.argv[2]).read_text()); out = Path(sys.argv[3]); out.mkdir(parents=True, exist_ok=True)
    body.rest_v = body.skin(body.pose()); floor = body.rest_v[:, 1].min(); H = np.ptp(body.rest_v[:, 1])
    feet = {s: body.name.index(s + '_Foot') for s in 'LR'}; toes = {s: body.name.index(s + '_ToeBase') for s in 'LR'}
    G0 = body.pose(); fwd = sum(G0[toes[s], :3, 3] - G0[feet[s], :3, 3] for s in 'LR') * [1, 0, 1]; fwd /= np.linalg.norm(fwd)
    side = np.cross([0, 1, 0], fwd)                      # the body's left
    body.views = [(side, fwd), (fwd, -side), (-side, -fwd)]   # from the front, from its right side, from behind
    report = {}
    for c in pack['clips']:
        Gs = []; Vs = []
        for Q, T in clip_frames(body, pack, c):
            G = body.pose(Q, T); Gs.append(G); Vs.append(body.skin(G))
        Gs = np.array(Gs); Vs = np.array(Vs); n = len(Vs); fps = (n - 1) / c['seconds']
        r = dict(frames=n, seconds=c['seconds'])
        low = Vs[:, :, 1].min(1) - floor
        r['lowest_skin_cm_per_1.7m'] = [round(float(low.min() / H * 170), 1), round(float(low.max() / H * 170), 1)]
        # foot slide: while a foot is on the floor it should stay put (a loop is given its travel back first)
        travel = np.zeros((n, 3))
        if 'speed' in c:
            travel = np.outer(np.arange(n) / fps * c['speed'] * H, fwd)
        slide = 0.
        for s in 'LR':
            P = Gs[:, toes[s], :3, 3] + travel; h = P[:, 1] - P[:, 1].min()
            down = h < .004 * H
            step = np.linalg.norm(np.diff(P[:, [0, 2]], axis=0), axis=1)
            both = down[1:] & down[:-1]
            if both.any(): slide = max(slide, float(step[both].sum() / max(1, both.sum()) * fps))
        r['planted_foot_slide_cm_per_s_1.7m'] = round(slide / H * 170, 1)
        rot = R.from_matrix(Gs[:, :, :3, :3].reshape(-1, 3, 3)).as_quat().reshape(n, -1, 4)
        ang = 2 * np.degrees(np.arccos(np.clip(np.abs((rot[1:] * rot[:-1]).sum(-1)), 0, 1)))
        r['biggest_bone_jump_deg_per_frame'] = round(float(ang.max()), 1)
        r['which'] = body.name[int(ang.max(0).argmax())] + ' at frame %d' % int(ang.max(1).argmax())
        if 'speed' in c:
            gap = 2 * np.degrees(np.arccos(np.clip(np.abs((rot[0] * rot[-1]).sum(-1)), 0, 1)))
            r['loop_gap_deg'] = round(float(gap.max()), 2)
            r['walks_at_m_per_s_1.7m'] = round(c['speed'] * 1.7, 2)
        report[c['name']] = r
        sheet(body, Vs, out / (c['name'] + '.png'), '%s on %s, %d frames, %.2f s' % (c['name'], Path(sys.argv[1]).stem, n, c['seconds']))
        print(c['name'], json.dumps(r))
    (out / 'report.json').write_text(json.dumps(report, indent=1))


if __name__ == '__main__':
    main()
