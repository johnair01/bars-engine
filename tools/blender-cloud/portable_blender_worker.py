#!/usr/bin/env python3
"""Portable Blender CPU manufacturing worker recipe (bpy 5.3.1 / Python 3.13).

Stage A: import a decoded GLB (meshopt/quantized source decoded by decode_meshopt.mjs),
         record skeleton, export a GLB, reimport and compare rest skeleton.
Stage B: import an animated skeletal GLB, export a GLB with sampled animation,
         reimport and compare per-bone animation transforms at sampled frames.
Writes one receipt.json with input/output sha256, versions, metrics and pass/fail.
"""
import argparse, hashlib, importlib.metadata, json, math, os, platform, struct, sys, time
import bpy
from mathutils import Vector


def sha256_file(path):
    h = hashlib.sha256()
    with open(path, 'rb') as f:
        for chunk in iter(lambda: f.read(1 << 20), b''):
            h.update(chunk)
    return h.hexdigest()


def glb_json(path):
    with open(path, 'rb') as f:
        head = f.read(20)
        if head[:4] != b'glTF':
            return {}
        clen = struct.unpack('<I', head[12:16])[0]
        return json.loads(f.read(clen))


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def find_armature():
    arms = [o for o in bpy.data.objects if o.type == 'ARMATURE']
    return arms[0] if arms else None


def mesh_stats(objs):
    return [{'name': o.name, 'verts': len(o.data.vertices), 'polys': len(o.data.polygons)}
            for o in objs if o.type == 'MESH']


def snapshot(arm, frame, scene):
    scene.frame_set(frame)
    bpy.context.view_layer.update()
    out = {}
    for pb in arm.pose.bones:
        m = arm.matrix_world @ pb.matrix
        loc, rot, scale = m.decompose()
        q = rot.normalized()
        out[pb.name] = {'loc': [loc.x, loc.y, loc.z],
                        'quat': [q.w, q.x, q.y, q.z],
                        'scale': [scale.x, scale.y, scale.z]}
    return out


def compare(a, b):
    names = sorted(set(a) & set(b))
    max_pos = 0.0
    max_ang = 0.0
    max_q = 0.0
    for n in names:
        d = Vector(a[n]['loc']) - Vector(b[n]['loc'])
        max_pos = max(max_pos, d.length)
        qa, qb = a[n]['quat'], b[n]['quat']
        na = math.sqrt(sum(x * x for x in qa))
        nb = math.sqrt(sum(x * x for x in qb))
        qa = [x / na for x in qa]
        qb = [x / nb for x in qb]
        max_q = max(max_q, max(abs(x - y) for x, y in zip(qa, qb)))
        dot = abs(sum(x * y for x, y in zip(qa, qb)))
        dot = min(1.0, max(-1.0, dot))
        max_ang = max(max_ang, math.degrees(2 * math.acos(dot)))
    return {'bones_compared': len(names),
            'missing_bones': sorted(set(a) ^ set(b)),
            'max_position_delta': round(max_pos, 8),
            'max_rotation_delta_deg': round(max_ang, 6),
            'max_quaternion_component_delta': round(max_q, 8)}


def action_info(arm):
    out = []
    for a in bpy.data.actions:
        out.append({'name': a.name, 'frame_range': [round(x, 3) for x in a.frame_range]})
    ad = arm.animation_data if arm else None
    return {'actions': out, 'active_action': ad.action.name if ad and ad.action else None}


def anim_time_range(path):
    j = glb_json(path)
    lo, hi, counts = None, None, set()
    for a in j.get('animations', []):
        for sp in a.get('samplers', []):
            acc = j['accessors'][sp['input']]
            counts.add(acc.get('count'))
            mn, mx = acc.get('min'), acc.get('max')
            if mn:
                lo = mn[0] if lo is None else min(lo, mn[0])
            if mx:
                hi = mx[0] if hi is None else max(hi, mx[0])
    return {'min_s': round(lo, 6) if lo is not None else None,
            'max_s': round(hi, 6) if hi is not None else None,
            'key_counts': sorted(counts),
            'channels': sum(len(a.get('channels', [])) for a in j.get('animations', []))}


def skeleton_span(snap):
    pts = [Vector(v['loc']) for v in snap.values()]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    return max((hi - lo).length, 1e-9)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--meshopt-input', required=True)
    ap.add_argument('--decoded-input', required=True)
    ap.add_argument('--decode-meta', required=True)
    ap.add'argument('--animated-input', required=True)
    ap.add_argument('--outdir', required=True)
    ap.add_argument('--env-json', default=None)
    args = ap.parse_args()
    os.makedirs(args.outdir, exist_ok=True)
    t0 = time.time()
    receipt = {
        'recipe': 'portable-blender-cpu-worker-001',
        'recipe_script_sha256': sha256_file(os.path.abspath(__file__)),
        'started_at': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime()),
        'environment': {
            'python': sys.version.split()[0],
            'bpy': bpy.app.version_string,
            'blender_binary': bpy.app.binary_path,
            'platform': platform.platform(),
            'machine': platform.machine(),
            'cpu_count': os.cpu_count(),
            'packages': sorted(f'{d.metadata["Name"]}=={d.version}' for d in importlib.metadata.distributions()),
        },
        'stages': {},
        'recipe_inputs': json.load(open(args.env_json)) if args.env_json else {},
    }

    # ---------------- Stage A: meshopt-decoded character -> export -> reimport ----------------
    ta = time.time()
    decode_meta = json.load(open(args.decode_meta))
    a_in = glb_json(args.meshopt_input)
    a_dec = glb_json(args.decoded_input)
    a = {
        'input': {'path': args.meshopt_input, 'bytes': os.path.getsize(args.meshopt_input),
                  'sha256': sha256_file(args.meshopt_input),
                  'extensionsUsed': a_in.get('extensionsUsed'),
                  'extensionsRequired': a_in.get('extensionsRequired'),
                  'nodes': len(a_in.get('nodes', [])), 'skins': len(a_in.get('skins', [])),
                  'animations': len(a_in.get('animations', []))},
        'decode': decode_meta,
        'decoded': {'path': args.decoded_input, 'bytes': os.path.getsize(args.decoded_input),
                    'sha256': sha256_file(args.decoded_input),
                    'extensionsUsed': a_dec.get('extensionsUsed'),
                    'nodes': len(a_dec.get('nodes', [])), 'skins': len(a_dec.get('skins', []))},
    }
    r = bpy.ops.import_scene.gltf(filepath=args.decoded_input)
    arm = find_armature()
    a['import'] = {'result': list(r), 'armature': arm.name if arm else None,
                   'bones': len(arm.data.bones) if arm else 0,
                   'bone_names_sha256': hashlib.sha256(','.join(sorted(b.name for b in arm.data.bones)).encode()).hexdigest() if arm else None,
                   'meshes': mesh_stats(list(bpy.data.objects))}
    orig_names = sorted(b.name for b in arm.data.bones) if arm else []
    orig_span = skeleton_span(snapshot(arm, 1, bpy.context.scene)) if arm else 1.0
    a_out = os.path.join(args.outdir, 'stageA-export.glb')
    r = bpy.ops.export_scene.gltf(filepath=a_out, export_format='GLB', export_animations=False,
                                  export_force_sampling=True, export_apply=False, export_yup=True)
    a_out_json = glb_json(a_out)
    clear_scene()
    r2 = bpy.ops.import_scene.gltf(filepath=a_out)
    arm2 = find_armature()
    names2 = sorted(b.name for b in arm2.data.bones) if arm2 else []
    a['export'] = {'path': a_out, 'bytes': os.path.getsize(a_out), 'sha256': sha256_file(a_out),
                   'result': list(r), 'nodes': len(a_out_json.get('nodes', [])),
                   'skins': len(a_out_json.get('skins', [])),
                   'animations': len(a_out_json.get('animations', []))}
    a['reimport'] = {'result': list(r2), 'armature': arm2.name if arm2 else None,
                     'bones': len(names2), 'bone_names_match': names2 == orig_names,
                     'meshes': mesh_stats(list(bpy.data.objects))}
    a['checks'] = {
        'decode_removes_meshopt_and_quantization': ('EXT_meshopt_compression' not in (a_dec.get('extensionsUsed') or []) and 'KHR_mesh_quantization' not in (a_dec.get('extensionsUsed') or [])),
        'armature_present_and_bones_match': bool(arm2) and names2 == orig_names and len(orig_names) > 0,
        'skins_preserved': len(a_out_json.get('skins', [])) == 1,
        'output_bytes_positive': os.path.getsize(a_out) > 0,
    }
    a['pass'] = all(a['checks'].values())
    a['seconds'] = round(time.time() - ta, 2)
    receipt['stages']['A_meshopt_character'] = a

    # ---------------- Stage B: animated skeletal asset -> export -> reimport ----------------
    tb = time.time()
    b_in_json = glb_json(args.animated_input)
    b = {
        'input': {'path': args.animated_input, 'bytes': os.path.getsize(args.animated_input),
                  'sha256': sha256_file(args.animated_input),
                  'extensionsUsed': b_in_json.get('extensionsUsed'),
                  'nodes': len(b_in_json.get('nodes', [])), 'skins': len(b_in_json.get('skins', [])),
                  'animations': [{'name': x.get('name'), 'channels': len(x.get('channels', []))} for x in b_in_json.get('animations', [])]},
    }
    clear_scene()
    r = bpy.ops.import_scene.gltf(filepath=args.animated_input)
    arm = find_armature()
    info = action_info(arm)
    in_bone_count = len(arm.data.bones) if arm else -1
    in_bone_names = sorted(b.name for b in arm.data.bones) if arm else []
    b['import'] = {'result': list(r), 'armature': arm.name if arm else None,
                   'bones': len(arm.data.bones) if arm else 0,
                   'meshes': mesh_stats(list(bpy.data.objects)),
                   **info}
    frames = [1.0, 13.0, 25.0]
    if arm and bpy.data.actions:
        lo = min(a.frame_range[0] for a in bpy.data.actions)
        hi = max(a.frame_range[1] for a in bpy.data.actions)
        frames = sorted(set([round(lo), round((lo + hi) / 2), round(hi)]))
    b['sample_frames'] = frames
    b['input_animation_time'] = anim_time_range(args.animated_input)
    snap_in = {}
    if arm:
        for f in frames:
            snap_in[f] = snapshot(arm, f, bpy.context.scene)
    b['input_span'] = round(skeleton_span(snap_in[frames[0]]), 8) if snap_in else None
    motion = compare(snap_in[frames[0]], snap_in[frames[-1]]) if len(frames) > 1 else None
    b['input_motion'] = motion
    b_out = os.path.join(args.outdir, 'stageB-export.glb')
    r = bpy.ops.export_scene.gltf(filepath=b_out, export_format='GLB', export_animations=True,
                                  export_force_sampling=True, export_apply=False, export_yup=True)
    b_out_json = glb_json(b_out)
    clear_scene()
    r2 = bpy.ops.import_scene.gltf(filepath=b_out)
    arm2 = find_armature()
    info2 = action_info(arm2)
    snap_out = {}
    if arm2:
        for f in frames:
            snap_out[f] = snapshot(arm2, f, bpy.context.scene)
    cmps = {str(f): compare(snap_in[f], snap_out[f]) for f in frames if f in snap_in and f in snap_out}
    max_rot = max(c['max_rotation_delta_deg'] for c in cmps.values()) if cmps else None
    max_pos = max(c['max_position_delta'] for c in cmps.values()) if cmps else None
    b['export'] = {'path': b_out, 'bytes': os.path.getsize(b_out), 'sha256': sha256_file(b_out),
                   'result': list(r), 'nodes': len(b_out_json.get('nodes', [])),
                   'animation_time': anim_time_range(b_out),
                   'skins': len(b_out_json.get('skins', [])),
                   'animations': [{'name': x.get('name'), 'channels': len(x.get('channels', [])), 'samplers': len(x.get('samplers', []))} for x in b_out_json.get('animations', [])]}
    b['reimport'] = {'result': list(r2), 'armature': arm2.name if arm2 else None,
                     'bones': len(arm2.data.bones) if arm2 else 0,
                     'meshes': mesh_stats(list(bpy.data.objects)), **info2}
    b['roundtrip_compare'] = {'per_frame': cmps, 'max_rotation_delta_deg': max_rot,
                              'max_position_delta': max_pos,
                              'max_position_delta_over_span': round(max_pos / max(skeleton_span(snap_in[frames[0]]), 1e-9), 8) if max_pos is not None else None}
    b['checks'] = {
        'import_finished': 'FINISHED' in list(r) or list(r) == ['FINISHED'],
        'input_has_skeleton_and_animation': len(b_in_json.get('skins', [])) > 0 and len(b_in_json.get('animations', [])) > 0,
        'action_present_after_reimport': len(info2['actions']) > 0 and len(b_out_json.get('animations', [])) > 0,
        'skeleton_preserved': arm2 is not None and len(arm2.data.bones) == in_bone_count and sorted( x.name for x in arm2.data.bones) == in_bone_names,
        'bone_rotation_error_under_0_01_deg': (max_rot is not None and max_rot < 0.01),
        'bone_position_error_over_span_under_1e_4': (max_pos is not None and max_pos / max(skeleton_span(snap_in[frames[0]]), 1e-9) < 1e-4),
        'input_animation_moves_skeleton': bool(motion and len(frames) > 1 and (motion['max_rotation_delta_deg'] > 0.5 or motion['max_position_delta'] > 0.001)),
        'output_animation_time_matches_input': abs(b['input_animation_time']['min_s'] - b['export']['animation_time']['min_s']) < 1e-4 and abs(b['input_animation_time']['max_s'] - b['export']['animation_time']['max_s']) < 1e-4,
        'output_bytes_positive': os.path.getsize(b_out) > 0,
    }
    b['pass'] = all(b['checks'].values())
    b['seconds'] = round(time.time() - tb, 2)
    receipt['stages']['B_animated_skeleton_roundtrip'] = b

    receipt['pass'] = bool(receipt['stages']['A_meshopt_character']['pass'] and receipt['stages']['B_animated_skeleton_roundtrip']['pass'])
    receipt['seconds'] = round(time.time() - t0, 2)
    receipt['finished_at'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    rp = os.path.join(args.outdir, 'receipt.json')
    with open(rp, 'w') as f:
        json.dump(receipt, f, indent=1)
    summary = {
        'pass': receipt['pass'],
        'environment': receipt['environment'],
        'A_pass': receipt['stages']['A_meshopt_character']['pass'],
        'B_pass': receipt['stages']['B_animated_skeleton_roundtrip']['pass'],
        'receipt_sha256': sha256_file(rp),
    }
    print('@@SUMMARY@@' + json.dumps(summary))
    print('@@RECEIPT@D' + rp)


if __name__ == '__main__':
    main()
