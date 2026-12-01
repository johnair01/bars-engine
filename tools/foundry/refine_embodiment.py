#!/usr/bin/env python3
"""Refine Embodiment: skin-weight audit and repair for rigged GLB characters.

Two reusable techniques (Foundry Experiment Refine Embodiment 001):

  orphan   Detect and repair vertices bound to an ORPHAN joint (a joint that is not a descendant of the skin's
           root joint, so no animation ever moves it). Such a vertex stays where the rest pose put it while the
           rest of its mesh moves away, which draws a thin spike. Repair: rebind those vertices to the
           dominant joint of the other vertices in the same mesh (or a joint you name).

  collar   Make a structured garment edge (a layered neckline) move as one piece. Inside a region, the left and
           right shoulder-joint weights are pulled toward each other (coherence) and a fraction of the shoulder
           weight moves to an anchor joint (torso), faded smoothly to nothing at the region's boundary.

The tool edits only the JOINTS_0 / WEIGHTS_0 bytes of the glTF binary, in place and at the same size, so
geometry, texture, skeleton and animation bytes stay identical to the input. It writes a new file and never
modifies the input. Nothing in the techniques names a specimen; specimen settings live in a JSON config.

  python3 -I refine_embodiment.py audit  in.glb
  python3 -I refine_embodiment.py repair in.glb out.glb --orphan [--collar config.json]
Requires numpy.
"""
import argparse, hashlib, json, struct, sys
import numpy as np

CT = {5121: ('u1', 1), 5123: ('<u2', 2), 5125: ('<u4', 4), 5126: ('<f4', 4)}
NCOMP = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


class Glb:
    def __init__(self, path):
        self.data = bytearray(open(path, 'rb').read())
        jl = struct.unpack('<I', self.data[12:16])[0]
        self.j = json.loads(bytes(self.data[20:20 + jl]))
        self.bin0 = 20 + jl + 8  # start of BIN chunk payload

    def view(self, acc_i):
        a = self.j['accessors'][acc_i]
        v = self.j['bufferViews'][a['bufferView']]
        if v.get('byteStride'):
            raise SystemExit('interleaved accessors are not supported')
        dt, _ = CT[a['componentType']]
        n = NCOMP[a['type']]
        off = self.bin0 + v.get('byteOffset', 0) + a.get('byteOffset', 0)
        return np.frombuffer(self.data, dtype=dt, count=a['count'] * n, offset=off).reshape(a['count'], n)

    def joint_names(self):
        sk = self.j['skins'][0]
        return [self.j['nodes'][i].get('name', str(i)) for i in sk['joints']]

    def orphan_joint_slots(self):
        """Slots (indices into skin.joints) whose node is not a descendant of the skin's root joint."""
        sk, nodes = self.j['skins'][0], self.j['nodes']
        parent = {}
        for pi, n in enumerate(nodes):
            for c in n.get('children', []):
                parent[c] = pi
        root = sk.get('skeleton', sk['joints'][0])
        def under(i):
            while i is not None:
                if i == root:
                    return True
                i = parent.get(i)
            return False
        return [s for s, ni in enumerate(sk['joints']) if not under(ni)]

    def skinned_primitives(self):
        for mi, node in enumerate(self.j['nodes']):
            if 'mesh' not in node or 'skin' not in node:
                continue
            m = self.j['meshes'][node['mesh']]
            for pr in m['primitives']:
                at = pr['attributes']
                if 'JOINTS_0' in at and 'WEIGHTS_0' in at:
                    yield node.get('name', m.get('name')), at

    def save(self, path):
        open(path, 'wb').write(bytes(self.data))


def audit(g):
    names, orphans = g.joint_names(), set(g.orphan_joint_slots())
    rep = {'orphan_joints': [names[s] for s in sorted(orphans)], 'orphan_influences': []}
    for mesh, at in g.skinned_primitives():
        J, W = g.view(at['JOINTS_0']), g.view(at['WEIGHTS_0'])
        hit = np.isin(J, list(orphans)) & (W > 0)
        for vi in np.where(hit.any(axis=1))[0]:
            rep['orphan_influences'].append({'mesh': mesh, 'vertex': int(vi), 'joints': [names[int(J[vi, k])] for k in range(4) if hit[vi, k]], 'weights': [round(float(W[vi, k]), 3) for k in range(4) if hit[vi, k]]})
    return rep


def fix_orphans(g, reassign='auto'):
    names, orphans = g.joint_names(), g.orphan_joint_slots()
    fixed = []
    for mesh, at in g.skinned_primitives():
        J, W = g.view(at['JOINTS_0']), g.view(at['WEIGHTS_0'])
        hit = np.isin(J, orphans) & (W > 0)
        rows = np.where(hit.any(axis=1))[0]
        if not len(rows):
            continue
        if reassign == 'auto':  # dominant non-orphan joint by summed weight over the mesh's clean vertices
            tot = np.zeros(len(names))
            clean = np.ones(len(J), bool); clean[rows] = False
            for k in range(4):
                np.add.at(tot, J[clean, k], W[clean, k])
            tot[orphans] = 0
            target = int(tot.argmax())
        else:
            target = names.index(reassign)
        for vi in rows:
            for k in range(4):
                if hit[vi, k]:
                    J[vi, k] = target
        fixed.append({'mesh': mesh, 'vertices': [int(v) for v in rows], 'to': names[target]})
    return fixed


def _smooth(t):
    t = np.clip(t, 0, 1)
    return t * t * (3 - 2 * t)


def collar(g, cfg):
    """cfg: mesh, z_min (height), x_max, blend, shoulder_bones [left,right], anchor, coherence, shoulder_scale"""
    names = g.joint_names()
    sl, sr, an = (names.index(cfg['shoulder_bones'][0]), names.index(cfg['shoulder_bones'][1]), names.index(cfg['anchor']))
    for mesh, at in g.skinned_primitives():
        if mesh != cfg['mesh']:
            continue
        P = g.view(at['POSITION'])
        J, W = g.view(at['JOINTS_0']), g.view(at['WEIGHTS_0'])
        # glTF is Y-up: P[:,1] is height. z_min is a height in the mesh's own (rest) units.
        t = _smooth(np.minimum(cfg['x_max'] - np.abs(P[:, 0]), P[:, 1] - cfg['z_min']) / cfg['blend'])
        return _apply_collar(P, J, W, t, sl, sr, an, cfg)
    raise SystemExit('collar mesh %r not found' % cfg['mesh'])


def _apply_collar(P, J, W, t, sl, sr, an, cfg):
    c, s = cfg['coherence'], cfg['shoulder_scale']
    moved = []
    for vi in np.where(t > 0)[0]:
        ids = {int(J[vi, k]): float(W[vi, k]) for k in range(4) if W[vi, k] > 0}
        wl, wr, wa = ids.get(sl, 0.0), ids.get(sr, 0.0), ids.get(an, 0.0)
        S = wl + wr
        if S == 0:
            continue
        a = c * t[vi]
        nl, nr = (1 - a) * wl + a * S / 2, (1 - a) * wr + a * S / 2
        shed = (1 - s) * t[vi]
        give_l, give_r = nl * shed, nr * shed
        ids[sl], ids[sr], ids[an] = nl - give_l, nr - give_r, wa + give_l + give_r
        items = sorted(((k, w) for k, w in ids.items() if w > 1e-5), key=lambda kv: -kv[1])[:4]
        tot = sum(w for _, w in items)
        for k in range(4):
            if k < len(items):
                J[vi, k], W[vi, k] = items[k][0], items[k][1] / tot
            else:
                J[vi, k], W[vi, k] = 0, 0.0
        moved.append(int(vi))
    return {'mesh': cfg['mesh'], 'vertices_changed': len(moved)}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    a = sub.add_parser('audit'); a.add_argument('glb')
    r = sub.add_parser('repair'); r.add_argument('glb'); r.add_argument('out')
    r.add_argument('--orphan', action='store_true'); r.add_argument('--reassign', default='auto')
    r.add_argument('--collar', help='JSON config for the collar technique')
    o = ap.parse_args()
    g = Glb(o.glb)
    if o.cmd == 'audit':
        print(json.dumps(audit(g), indent=1)); return
    src = hashlib.sha256(open(o.glb, 'rb').read()).hexdigest()
    rep = {'input_sha256': src}
    if o.orphan:
        rep['orphan'] = fix_orphans(g, o.reassign)
    if o.collar:
        rep['collar'] = collar(g, json.load(open(o.collar)))
    if o.out == o.glb:
        raise SystemExit('refusing to overwrite the input')
    g.save(o.out)
    rep['output_sha256'] = hashlib.sha256(open(o.out, 'rb').read()).hexdigest()
    rep['bytes_changed'] = int(sum(x != y for x, y in zip(open(o.glb, 'rb').read(), open(o.out, 'rb').read())))
    print(json.dumps(rep, indent=1))


if __name__ == '__main__':
    main()
