"""Synthetic check of the two Refine Embodiment techniques. Builds a tiny skinned GLB in memory (no specimen needed).
Run: python3 -I -m pytest tools/foundry/test_refine_embodiment.py  (or python3 -I tools/foundry/test_refine_embodiment.py)"""
import json, os, struct, sys, tempfile
import numpy as np
sys.path.insert(0, os.path.dirname(__file__))
import refine_embodiment as R


def make_glb(path):
    # joints: 0 root, 1 spine (child of root), 2 left shoulder, 3 right shoulder (children of spine), 4 orphan (no parent)
    names = ['root', 'spine', 'L_sh', 'R_sh', 'orphan']
    nodes = [{'name': n} for n in names] + [{'name': 'mesh', 'mesh': 0, 'skin': 0}, {'name': 'scene_root', 'children': [0, 4, 5]}]
    nodes[0]['children'] = [1]; nodes[1]['children'] = [2, 3]
    P = np.array([[x, y, 0] for y in (0.7, 0.8, 0.9) for x in (-0.06, -0.02, 0.02, 0.06)], '<f4')
    J = np.zeros((len(P), 4), 'u1'); W = np.zeros((len(P), 4), '<f4')
    for i, p in enumerate(P):
        J[i, 0], W[i, 0] = (2 if p[0] < 0 else 3), 0.7; J[i, 1], W[i, 1] = 1, 0.3
    J[0] = [4, 0, 0, 0]; W[0] = [1, 0, 0, 0]  # one vertex bound to the orphan joint
    idx = np.array([0, 1, 5, 0, 5, 4, 1, 2, 6, 1, 6, 5, 2, 3, 7, 2, 7, 6], '<u2')
    blobs = [P.tobytes(), J.tobytes(), W.tobytes(), idx.tobytes()]
    off, views = 0, []
    for b in blobs:
        views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(b)}); off += len(b)
    acc = [{'bufferView': 0, 'componentType': 5126, 'count': len(P), 'type': 'VEC3'}, {'bufferView': 1, 'componentType': 5121, 'count': len(P), 'type': 'VEC4'},
           {'bufferView': 2, 'componentType': 5126, 'count': len(P), 'type': 'VEC4'}, {'bufferView': 3, 'componentType': 5123, 'count': len(idx), 'type': 'SCALAR'}]
    j = {'asset': {'version': '2.0'}, 'scene': 0, 'scenes': [{'nodes': [6]}], 'nodes': nodes, 'skins': [{'joints': [0, 1, 2, 3, 4], 'skeleton': 0}],
         'meshes': [{'name': 'garment', 'primitives': [{'attributes': {'POSITION': 0, 'JOINTS_0': 1, 'WEIGHTS_0': 2}, 'indices': 3}]}],
         'accessors': acc, 'bufferViews': views, 'buffers': [{'byteLength': off}]}
    js = json.dumps(j).encode(); js += b' ' * (-len(js) % 4); bn = b''.join(blobs); bn += b'\0' * (-len(bn) % 4)
    open(path, 'wb').write(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + 8 + len(bn)) + struct.pack('<I', len(js)) + b'JSON' + js + struct.pack('<I', len(bn)) + b'BIN\0' + bn)


def test_orphan_and_collar():
    with tempfile.TemporaryDirectory() as d:
        src = os.path.join(d, 'a.glb'); make_glb(src)
        g = R.Glb(src)
        a = R.audit(g)
        assert a['orphan_joints'] == ['orphan'] and [x['vertex'] for x in a['orphan_influences']] == [0]
        fixed = R.fix_orphans(g)
        assert fixed[0]['vertices'] == [0] and fixed[0]['to'] in ('L_sh', 'R_sh')
        assert R.audit(g)['orphan_influences'] == []
        cfg = {'mesh': 'mesh', 'z_min': 0.7, 'x_max': 0.1, 'blend': 0.05, 'shoulder_bones': ['L_sh', 'R_sh'], 'anchor': 'spine', 'coherence': 1.0, 'shoulder_scale': 0.5}
        before_sum = None
        R.collar(g, cfg)
        for _, at in g.skinned_primitives():
            Wt, Jt = g.view(at['WEIGHTS_0']), g.view(at['JOINTS_0'])
            assert np.allclose(Wt.sum(1)[Wt.sum(1) > 0], 1.0, atol=1e-5)  # weights stay normalized
            mid = Wt[9]; ids = {int(Jt[9, k]): float(Wt[9, k]) for k in range(4) if Wt[9, k] > 0}
            assert abs(ids.get(2, 0) - ids.get(3, 0)) < 1e-4  # left and right shoulder weights now match on the interior vertex


def test_passes():
    with tempfile.TemporaryDirectory() as d:
        src = os.path.join(d, 'a.glb'); make_glb(src)
        g = R.Glb(src)
        rep = R.garment(g, {'mesh': 'mesh', 'passes': [
            {'kind': 'anchor', 'y_min': 0.7, 'x_max': 0.1, 'blend': 0.05, 'anchor': 'spine', 'shed': {'L_sh': 0, 'R_sh': 0}},
            {'kind': 'transfer', 'source': 'mesh', 'y_min': 0.85, 'x_max': 0.1, 'blend': 0.05, 'exclude': ['orphan']}]})
        assert [r['pass'] for r in rep] == ['anchor', 'transfer']
        for _, at in g.skinned_primitives():
            Wt, Jt = g.view(at['WEIGHTS_0']), g.view(at['JOINTS_0'])
            assert np.allclose(Wt.sum(1)[Wt.sum(1) > 0], 1.0, atol=1e-5)
            ids = {int(Jt[9, k]): float(Wt[9, k]) for k in range(4) if Wt[9, k] > 0}
            assert ids.get(2, 0) + ids.get(3, 0) < 0.3  # an interior vertex moved most shoulder weight to the anchor


if __name__ == '__main__':
    test_orphan_and_collar(); test_passes(); print('ok')
