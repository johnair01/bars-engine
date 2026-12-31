"""Render one body in one outfit, with a head joined at the neck ring if one is given.

  python3 render.py <body.json> <body-ref.json> <wear.json> <out.png> <yaw> [<head.blend> <head.json>]
"""
import bpy, bmesh, json, math, sys, os, numpy as np

body_f, ref_f, wear_f, out, yaw = sys.argv[1:6]
head_blend, head_cfg = (sys.argv[6], sys.argv[7]) if len(sys.argv) > 7 else (None, None)
H = json.load(open(head_cfg)) if head_cfg else {'unitsPerMetre': 880, 'zForward': 0.040, 'yRef': 1.6465, 'zRef': 95.5, 'skin': [190, 130, 95]}
U = H['unitsPerMetre']

if head_blend: bpy.ops.wm.open_mainfile(filepath=os.path.abspath(head_blend))
else: bpy.ops.wm.read_factory_settings(use_empty=True)
sc = bpy.context.scene

def units(V):                                   # Face Lab metres (y up, z forward) -> head units (Z up, -Y forward)
    return np.c_[V[:, 0] * U, -(V[:, 2] + H['zForward']) * U, (V[:, 1] - H['yRef']) * U + H['zRef']]

B = json.load(open(body_f)); P = np.array(B['p']); ring = B['neck']
REF = json.load(open(ref_f))
shift = np.array(REF['p'])[REF['neck']].mean(0) - P[ring].mean(0)      # the neck contract: the body moves to the head
Q = units(P + shift)
faces = [f for f, r in zip(B['f'], B['r']) if r == 'body']
edge = {}
for f in faces:
    for i in range(len(f)):
        e = tuple(sorted((f[i], f[(i + 1) % len(f)]))); edge[e] = edge.get(e, 0) + 1
assert {v for e, n in edge.items() if n == 1 for v in e} == set(ring), 'the torso is not open exactly on the neck ring'

def mat(name, rgb):
    m = bpy.data.materials.new(name); m.use_nodes = True; n = m.node_tree.nodes['Principled BSDF']
    n.inputs['Base Color'].default_value = (*[(c / 255) ** 2.2 for c in rgb], 1); n.inputs['Roughness'].default_value = .95
    return m

def add(name, V, F, m, smooth=False):
    used = sorted({i for f in F for i in f}); ix = {v: k for k, v in enumerate(used)}
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(V[i]) for i in used], [], [[ix[i] for i in f] for f in F]); me.materials.append(m)
    for p in me.polygons: p.use_smooth = smooth
    ob = bpy.data.objects.new(name, me); sc.collection.objects.link(ob); return ob

tone = mat('skin_body', H['skin'])
add('body', Q, faces, tone)
top = Q[:, 2].max()

if head_blend:
    R = Q[ring]; cz = float(R[:, 2].mean()); cen = R[:, :2].mean(0)
    ang = lambda p: math.atan2(p[0] - cen[0], -(p[1] - cen[1]))
    head = bpy.data.objects[H['object']]; bm = bmesh.new(); bm.from_mesh(head.data)
    bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=(0, 0, cz), plane_no=(0, 0, 1), clear_inner=True)
    ra = np.array([ang(p) for p in R]); rr = np.linalg.norm(R[:, :2] - cen, axis=1); o = np.argsort(ra); ra, rr = ra[o], rr[o]
    rad = lambda a: float(np.interp(a, ra, rr, period=2 * math.pi))
    BAND = 14.0
    for v in bm.verts:                          # ease the lowest skin of the head's neck into the ring's shape
        if v.co.z < cz + BAND and -v.co.y < 64:
            w = max(0, min(1, (cz + BAND - v.co.z) / BAND)); w = w * w * (3 - 2 * w)
            d = np.array([v.co.x, v.co.y]) - cen; r = np.linalg.norm(d); a = ang((v.co.x, v.co.y))
            v.co.x, v.co.y = cen + d / max(r, 1e-6) * (r + (rad(a) - r) * w)
    loop = sorted({v for e in bm.edges if e.is_boundary for v in e.verts}, key=lambda v: ang((v.co.x, v.co.y)))
    for v in loop: v.co.z = cz
    hv = [tuple(v.co) for v in loop]; bm.to_mesh(head.data); bm.free()
    bi = sorted(ring, key=lambda i: ang(Q[i]))  # stitch the two loops by angle
    V = [Q[i] for i in bi] + hv; n, m = len(bi), len(hv); a = [ang(Q[i]) for i in bi]; b = [ang(p) for p in hv]; tri = []; i = j = 0
    while i < n or j < m:
        na = a[(i + 1) % n] + (2 * math.pi if i + 1 >= n else 0); nb = b[(j + 1) % m] + (2 * math.pi if j + 1 >= m else 0)
        if j >= m or (i < n and na <= nb): tri.append([i % n, (i + 1) % n, n + j % m]); i += 1
        else: tri.append([i % n, n + (j + 1) % m, n + j % m]); j += 1
    add('seam', np.array(V), tri, tone)
    top = max((head.matrix_world @ v.co).z for v in head.data.vertices)

for g in json.load(open(wear_f)):
    add(g['name'], units(np.array(g['p']) + shift), g['f'], mat(g['name'], g['colour']),
        smooth=not g['name'].startswith(('cord', 'collar', 'tail', 'pendant')))

sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = 24
w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
w.node_tree.nodes['Background'].inputs['Color'].default_value = (.13, .115, .11, 1)
for ob in [o for o in sc.objects if o.type in ('LIGHT', 'CAMERA')]: bpy.data.objects.remove(ob)
for rot, e in (((50, 0, -25), 2.6), ((70, 0, 60), 1.0), ((60, 0, 180), 1.2)):
    l = bpy.data.lights.new('s', 'SUN'); l.energy = e; ob = bpy.data.objects.new('s', l); sc.collection.objects.link(ob)
    ob.rotation_euler = [math.radians(r) for r in rot]
cam = bpy.data.cameras.new('c'); cam.type = 'ORTHO'; c = bpy.data.objects.new('c', cam); sc.collection.objects.link(c); sc.camera = c
cam.clip_end = 20000; sc.view_settings.view_transform = 'Standard'
floor = Q[:, 2].min(); top = max(top, 210); t = math.radians(float(yaw))
c.location = (-math.sin(t) * 3000, -math.cos(t) * 3000, (floor + top) / 2); c.rotation_euler = (math.pi / 2, 0, -t)
cam.ortho_scale = (top - floor) * 1.04; sc.render.resolution_x, sc.render.resolution_y = 560, 960
sc.render.filepath = os.path.abspath(out); bpy.ops.render.render(write_still=True)

# the judge's two extras: where chin and floor fall, and a flat picture of which garment each pixel is
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from judge import group, code
px = sc.render.resolution_y / cam.ortho_scale; zc = c.location.z
json.dump({'floor_row': 480 - (floor - zc) * px, 'chin_row': 480 - (0 - zc) * px}, open(os.path.abspath(out)[:-4] + '-meta.json', 'w'))
flat = {}
for ob in sc.objects:
    if ob.type != 'MESH': continue
    g = group(ob.name)
    if g not in flat:
        m = bpy.data.materials.new('id_' + g); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear()
        e = nt.nodes.new('ShaderNodeEmission'); e.inputs['Color'].default_value = (*[v / 255 for v in code(g)], 1)
        nt.links.new(e.outputs[0], nt.nodes.new('ShaderNodeOutputMaterial').inputs['Surface']); flat[g] = m
    ob.data.materials.clear(); ob.data.materials.append(flat[g])
    for p in ob.data.polygons: p.material_index = 0
w.node_tree.nodes['Background'].inputs['Color'].default_value = (0, 0, 0, 1)
sc.view_settings.view_transform = 'Raw'; sc.render.dither_intensity = 0; sc.cycles.samples = 1
sc.cycles.use_denoising = False; sc.cycles.filter_width = 0.01
sc.render.filepath = os.path.abspath(out)[:-4] + '-id.png'; bpy.ops.render.render(write_still=True)
