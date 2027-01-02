"""Carry an Ajian Motion clip onto a Tripo-rigged body and write it as a clips.json pack.

    python3 bridge.py <body.plain.glb> <out.clips.json> <recipes.json>

The body must be unpacked first (node unpack.mjs in.glb out.plain.glb). The pack is the
same shape the farm pages already read with bakedClip(): each clip names its bones and
holds a turn for each bone against its parent, plus where the hip sits. Two things differ
from that older shape, so read a pack with ajianClip() in page.js: each turn is stored as x, y, z
(w is worked out, never negative), and a bone the clip holds still is written once under "pose".

How it works: Ajian's own retarget (movement/retarget.py, class Bridge) reads a VRM body.
A Tripo body names every bone VRM asks for, under other names, so this file tells the
reader which Tripo bone is which and lets the engine do the rest: it scales the stride
to the body's legs, plants the feet where the source feet land and keeps the knees
bending the way the source knees bend. Nothing in the engine is changed.
"""
import base64, json, struct, sys, tempfile
from pathlib import Path
import numpy as np

ENGINE = Path(__file__).resolve().parent.parent / 'engine'  # the vendored engine
sys.path.insert(0, str(ENGINE))
from movement import rig as g                      # noqa: E402
from movement.format import gait, read             # noqa: E402
from movement.retarget import Avatar, Bridge       # noqa: E402

# VRM name -> Tripo bone name. L_/R_ is added for the sided ones.
CENTRE = {'hips': 'Hip', 'spine': 'Waist', 'chest': 'Spine02', 'neck': 'NeckTwist01', 'head': 'Head'}
SIDED = {'Shoulder': 'Clavicle', 'UpperArm': 'Upperarm', 'LowerArm': 'Forearm', 'Hand': 'Hand',
         'UpperLeg': 'Thigh', 'LowerLeg': 'Calf', 'Foot': 'Foot', 'Toes': 'ToeBase',
         'IndexProximal': 'Index1', 'IndexIntermediate': 'Index2', 'IndexDistal': 'Index3',
         'MiddleProximal': 'Mid1', 'MiddleIntermediate': 'Mid2', 'MiddleDistal': 'Mid3',
         'RingProximal': 'Ring1', 'RingIntermediate': 'Ring2', 'RingDistal': 'Ring3',
         'LittleProximal': 'Pinky1', 'LittleIntermediate': 'Pinky2', 'LittleDistal': 'Pinky3',
         'ThumbMetacarpal': 'Thumb1', 'ThumbProximal': 'Thumb2', 'ThumbDistal': 'Thumb3'}


def as_vrm(glb: Path, out: Path):
    """Write a copy of the body that says, in VRM's words, which bone is which."""
    raw = glb.read_bytes()
    n = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20 + n]); rest = raw[20 + n:]
    if doc.get('extensionsRequired'):
        raise SystemExit('unpack the body first: node unpack.mjs in.glb out.plain.glb')
    name = {x.get('name'): i for i, x in enumerate(doc['nodes'])}
    bones = {k: v for k, v in CENTRE.items()}
    for side, pre in (('left', 'L_'), ('right', 'R_')):
        bones.update({side + k: pre + v for k, v in SIDED.items()})
    missing = sorted(v for v in bones.values() if v not in name)
    if missing:
        raise SystemExit('this body lacks the bones ' + ', '.join(missing))
    doc.setdefault('extensions', {})['VRMC_vrm'] = {'specVersion': '1.0', 'humanoid': {
        'humanBones': {k: {'node': name[v]} for k, v in bones.items()}}}
    js = json.dumps(doc, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
    out.write_bytes(b'glTF' + struct.pack('<II', 2, 12 + 8 + len(js) + len(rest)) + struct.pack('<I4s', len(js), b'JSON') + js + rest)


def source(recipe):
    """One recipe -> an Ajian track (duration, poses)."""
    kind = recipe['kind']
    if kind in ('walk', 'run', 'sprint'):
        return gait(kind, recipe.get('speed'), recipe.get('seconds'))
    if kind == 'example':
        e = {x['id']: x for x in read(ENGINE / 'examples/index.json')}[recipe['id']]
        return read(ENGINE / e['path'])
    if kind == 'scene':
        from movement.compose import author
        from motion import rebuild
        scene = recipe['scene']
        track = author(scene)
        if any(ev['kind'] == 'walk' for ev in scene['events']):
            return track
        return rebuild(track, recipe.get('keys', 21))
    raise SystemExit('unknown recipe kind ' + kind)


def cycle(x, fps=60):
    """Find one whole stride in a gait track: the start frame and length whose two ends match best."""
    q = x[:, 3:].reshape(len(x), -1, 4)
    best = None
    for start in range(int(.8 * fps), len(x) // 2):
        for length in range(int(.5 * fps), min(int(1.6 * fps), len(x) - start - 1)):
            a, b = q[start], q[start + length]
            err = np.arccos(np.clip(abs((a * b).sum(-1)), 0, 1)).max() * 2
            # the vertical bob and sideways sway of the hips must match too
            err += 8 * abs(x[start, [0, 1]] - x[start + length, [0, 1]]).max()
            if best is None or err < best[0] - 1e-9:
                best = (err, start, length)
    return best


def close(x):
    """Make the last frame equal the first by spreading the small difference over the whole stride."""
    from scipy.spatial.transform import Rotation as R
    n = len(x); w = np.linspace(0, 1, n)
    q = x[:, 3:].reshape(n, -1, 4).copy()
    for j in range(q.shape[1]):
        fix = (R.from_quat(q[0, j]) * R.from_quat(q[-1, j]).inv()).as_rotvec()
        q[:, j] = (R.from_rotvec(np.outer(w, fix)) * R.from_quat(q[:, j])).as_quat()
    q[1:] *= np.cumprod(np.where((q[1:] * q[:-1]).sum(-1) < 0, -1., 1.), 0)[..., None]
    out = x.copy(); out[:, 3:] = q.reshape(n, -1)
    out[:, :2] += np.outer(w, x[0, :2] - x[-1, :2])      # sideways sway and height; forward travel is kept
    return out


def carry(body: Avatar, bridge: Bridge, track, loop=False, recipe_fps=None):
    x = np.array(track['poses'], float)
    fps = (len(x) - 1) / track['duration']
    note = {}
    if loop:
        err, start, length = cycle(x, round(fps))
        x = x[start:start + length + 1].copy()
        note['seam_deg_before'] = round(float(np.degrees(err)), 2)
        x = close(x)
    p, d = g.unpack(x[:, :3], x[:, 3:])
    pos = np.zeros((len(x), 87, 3)); rot = np.tile(np.eye(3), (len(x), 87, 1, 1))
    for j in g.ids:
        pos[:, j] = p[j]; rot[:, j] = d[j]
    clearance = np.stack([g.sole(p, d, k)[:, :, 1].min(axis=1) for k in (71, 85)], 1)
    q = np.pad(x, ((0, 0), (0, 14))); q[:, 214:216] = .071
    bridge.avoidance = 0.
    rows, _, _ = bridge.run(pos, rot, q, clearance, not loop)   # a loop is solved as a ring, so its ends meet
    if not np.isfinite(rows).all():
        raise SystemExit('the engine returned a broken frame')
    n = len(rows); N = len(body.par)
    C = body.C                                    # engine space <- file space
    root = rows[:, :3].astype(float)
    L = np.empty((n, N, 3, 3))
    from scipy.spatial.transform import Rotation as R
    L[:] = R.from_quat(rows[:, 3:].reshape(-1, 4)).as_matrix().reshape(n, N, 3, 3)
    Lf = np.einsum('ji,tnjk,kl->tnil', C, L, C)   # back into the file's own space
    hip = bridge.map[1]
    speed = None
    if loop:
        travel = root[-1] - root[0]
        seconds = (n - 1) / fps
        speed = float(np.linalg.norm(travel[[0, 2]]) / seconds / body.height)   # in body heights a second
        root = root - np.outer(np.linspace(0, 1, n), travel * [1, 0, 1])   # walk on the spot
        root[:, [0, 2]] += body.pos[hip][[0, 2]] - root[:, [0, 2]].mean(0)  # and stand where the body stands at rest
    # the hip's place against its parent, which the clip leaves at rest
    par = int(body.par[hip])
    G = (body.B.T @ body.rest[par] @ body.B)
    world = root @ C                               # engine space -> file space (row vectors)
    local = (world - G[:3, 3]) @ G[:3, :3]
    # keep only the bones the clip turns; a bone it holds still away from rest is written once, under "pose"
    restL = np.einsum('ji,njk,kl->nil', C, body.local, C)
    def spread(M, ref): return np.degrees(np.arccos(np.clip((np.einsum('...ii', np.swapaxes(ref, -1, -2) @ M) - 1) / 2, -1, 1))).max()
    moved = [i for i in range(N) if spread(Lf[:, i], Lf[0, i]) > .05]
    held = [i for i in range(N) if i not in moved and spread(Lf[0, i], restL[i]) > .05]
    out_fps = recipe_fps or fps
    m = int(round((n - 1) / fps * out_fps)) + 1
    t0 = np.linspace(0, 1, n); t1 = np.linspace(0, 1, m)
    from scipy.spatial.transform import Slerp
    quat = np.stack([Slerp(t0, R.from_matrix(Lf[:, i]))(t1).as_quat() for i in moved], 1) if moved else np.zeros((m, 0, 4))
    quat *= np.where(quat[..., 3:] < 0, -1., 1.)        # w is never negative, so the file can leave it out
    local = np.stack([np.interp(t1, t0, local[:, k]) for k in range(3)], 1)
    pose = {body.names[i]: [round(float(v), 5) for v in R.from_matrix(Lf[0, i]).as_quat()] for i in held}
    note.update(frames=m, seconds=round((n - 1) / fps, 4), bones=[body.names[i] for i in moved], pose=pose, hip=body.names[hip])
    if speed is not None:
        note['speed'] = round(speed, 3)
    return note, quat, local


def pack(body_glb, out, recipes):
    with tempfile.TemporaryDirectory() as tmp:
        vrm = Path(tmp) / 'body.vrm.glb'
        as_vrm(Path(body_glb), vrm)
        body = Avatar(vrm)
    bridge = Bridge(body, g.T, None)
    body.height = float(np.ptp(bridge.v[:, 1]))     # top of the head to the soles, in the file's own units
    blob = bytearray(); clips = []
    for r in recipes:
        note, quat, local = carry(body, bridge, source(r), r.get('loop', False), r.get('fps'))
        note['name'] = r['name']; note['from'] = {k: v for k, v in r.items() if k not in ('name', 'scene')}
        blob += b'\0' * (len(blob) % 2)
        note['q'] = len(blob)
        blob += np.round(quat[..., :3].transpose(1, 0, 2) * 32767).astype('<i2').tobytes()   # bone by bone: x, y, z of each turn
        note['p'] = len(blob)
        blob += local.astype('<f4').tobytes()
        clips.append(note)
        print(r['name'], note['frames'], 'frames', note['seconds'], 's', len(note['bones']), 'bones',
              ('speed %.2f body heights a second, seam %.2f deg before closing' % (note['speed'], note['seam_deg_before'])) if 'speed' in note else '')
    Path(out).write_text(json.dumps(dict(
        made_by='ajian-motion bridge', engine='Ajian-Motion/ajian-motion@2a2ae27 (MIT)', leg_ratio=round(bridge.r, 4), height=round(body.height, 4),
        clips=clips, data=base64.b64encode(bytes(blob)).decode())))
    print('wrote', out, len(blob), 'bytes of motion, leg ratio', round(bridge.r, 3))


if __name__ == '__main__':
    body, out, recipes = sys.argv[1:4]
    pack(body, out, json.loads(Path(recipes).read_text()))
