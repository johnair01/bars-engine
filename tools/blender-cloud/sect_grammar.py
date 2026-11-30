"""Sect grammar in Blender: a place card (JSON) becomes a built, rendered, exported piece of the Heaven sect.

The rules are kit.js's (public/sect/heaven/kit.js), ported number for number: the hall at five stages, the paifang
gateway, the hip roof with lifted eave corners. Nothing is modelled by hand or by eye; every shape comes from a
builder and the numbers on the card. To steer, change a number on the card and run it again.

Run (Blender 5.2.2, headless):
  blender -b --factory-startup -P tools/blender-cloud/sect_grammar.py -- card.json OUTDIR [--samples 24] [--res 1280x720]
Writes OUTDIR/<card name>.png (the picture), .glb (for the game), .blend and report.json (triangles, parts, bounds).

Card shape (all sizes in metres, front of every piece faces the camera at turn 0):
  {"name": "gate-try-1",
   "pieces": [{"kind": "paifang", "at": [0, 0], "turn": 0, "w": 7, "h": 4.6, "stage": "full"},
              {"kind": "hall", "at": [0, -9], "w": 8, "d": 5, "stage": "half", "tiers": 1, "through": false}],
   "camera": {"from": [9, 14, 4.5], "look": [0, 0, 2], "lens": 35},
   "labels": true}
"""
import bpy, bmesh, json, math, sys, os
from mathutils import Vector

# ---- frames: kit.js is y-up with the front at +z; Blender is z-up. Three (x, y, z) -> Blender (x, -z, y).
def B(x, y, z): return (x, -z, y)

# ---- materials: kit.js colours. Its canvas textures (stone courses, lattice, painted beam) are flat colours here.
COL = {'stone': '#9d968c', 'plinth': '#d8d1c2', 'paving': '#8f887d', 'earth': '#7d6a52', 'plaster': '#8f4a3b',
       'lacR': '#86281f', 'wood': '#4a3326', 'raw': '#b08a5e', 'drum': '#cfc7b6', 'brass': '#b08f50',
       'painted': '#2f5d5c', 'brk': '#2f5d5c', 'brkG': '#9a7a3f', 'tile': '#3a3d42', 'tileM': '#34373c',
       'raftEnd': '#c8a457', 'door': '#2a1d17', 'doorLit': '#ffcf86'}
ROUGH = {'lacR': 0.5, 'brass': 0.4, 'tile': 0.7, 'tileM': 0.65}
_M = {}
def mat(name):
    if name in _M: return _M[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    h = COL[name].lstrip('#'); rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    p = m.node_tree.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*lin, 1); p.inputs['Roughness'].default_value = ROUGH.get(name, 0.9)
    if name == 'brass': p.inputs['Metallic'].default_value = 0.65
    if name == 'doorLit':
        p.inputs['Emission Color'].default_value = (*lin, 1); p.inputs['Emission Strength'].default_value = 1.1
    m.diffuse_color = (*lin, 1); _M[name] = m; return m

# ---- a piece is a collection of meshes under one empty, so it can be placed and turned like a three.js Group
class Piece:
    def __init__(self, name):
        self.root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(self.root); self.n = 0
    def add(self, me, m, loc=(0, 0, 0), rot=None):
        self.n += 1; o = bpy.data.objects.new(f'{self.root.name}.{self.n:03d}', me); o.data.materials.append(mat(m))
        o.location = B(*loc)
        if rot: o.rotation_euler = rot
        o.parent = self.root; bpy.context.scene.collection.objects.link(o); return o

def _mesh(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update(); return me

def box(P, w, h, d, m, x, y, z):  # kit.js box(): size w (x), h (up), d (depth), centred at (x, y, z)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    me = bpy.data.meshes.new('box'); bm.to_mesh(me); bm.free(); return P.add(me, m, (x, y, z))

def cyl(P, r0, r1, h, m, x, y, z, s=12):  # kit.js cyl(): r0 top radius, r1 bottom radius
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=s, radius1=r1, radius2=r0, depth=h)
    me = bpy.data.meshes.new('cyl'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = len(p.vertices) == 4
    return P.add(me, m, (x, y, z))

def plane(P, w, h, m, x, y, z):  # a vertical plane facing the front (+z in three)
    me = _mesh('plane', [(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [(0, 1, 2, 3)])
    return P.add(me, m, (x, y, z))

def tube(P, pts3, r, m, closed=False):  # a curve through three.js points with a round section (the eave drip tile)
    cu = bpy.data.curves.new('tube', 'CURVE'); cu.dimensions = '3D'; cu.bevel_depth = r; cu.bevel_resolution = 1
    sp = cu.splines.new('POLY'); sp.points.add(len(pts3) - 1)
    for i, p in enumerate(pts3): sp.points[i].co = (*B(*p), 1)
    sp.use_cyclic_u = closed
    o = bpy.data.objects.new('tube', cu); bpy.context.scene.collection.objects.link(o)
    me = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(o); bpy.data.curves.remove(cu); return P.add(me, m)

# ---- the hip roof (kit.js roof()): tile channels eave to ridge, corners lifting, a drip-tile eave, rafter ends,
# a ridge with curled ends. rows < 1 tiles only the lower part of each slope and shows bare rafters above.
def roof(P, w, d, y, ex=0.9, rise=1.35, rows=1, lift=0.42, ridgeIn=0.6, lite=False):
    W2, D2 = w / 2 + ex, d / 2 + ex; rW = max(0.2, w / 2 - d / 2 * ridgeIn); N, R2 = 24, 10; M2 = 4 * N
    P4 = [(-W2, D2), (W2, D2), (W2, -D2), (-W2, -D2)]; R4 = [(-rW, 0), (rW, 0), (rW, 0), (-rW, 0)]
    def at(A, t):
        s = int(math.floor(t)) % 4; u = t - math.floor(t); a, b = A[s], A[(s + 1) % 4]
        return a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, u
    top = y + rise; Rr = max(1, round(R2 * rows)); verts, eave = [], []
    for j in range(R2 + 1):
        v2 = j / R2
        for i in range(M2 + 1):
            t = i / N; ex2, ez, u = at(P4, t); rx, rz, _ = at(R4, t)
            lf = lift * (abs(u - 0.5) * 2) ** 4 * (w + d) / 7
            x = ex2 + (rx - ex2) * v2; zz = ez + (rz - ez) * v2; yy = y + 0.05 + lf * (1 - v2) + (top - y) * v2 ** 1.6
            verts.append(B(x, yy, zz))
            if j == 0: eave.append((x, yy - 0.02, zz))
    faces = []
    for j in range(min(R2, Rr)):
        for i in range(M2):
            a = j * (M2 + 1) + i; b = a + 1; c = a + M2 + 1; dd = b + M2 + 1; faces.append((a, c, dd, b))
    rm = P.add(_mesh('roof', verts, faces), 'tile')
    for p in rm.data.polygons: p.use_smooth = True
    tube(P, eave[:-1], 0.07, 'tileM', closed=True)
    step = 12 if lite else 4  # rafter ends every few points round the eave
    for i in range(0, len(eave) - 1, max(1, step * len(eave) // 300)):
        px, py, pz = eave[i]; cyl(P, 0.035, 0.035, 0.02, 'raftEnd', px, py - 0.1, pz, 6)
    if rows < 1:  # bare rafters above the tiles, raw timber, eave to ridge on each long slope
        for sz in (-1, 1):
            x = -W2 + 0.4
            while x <= W2 - 0.4:
                xr = max(-rW, min(rW, x)); a = Vector(B(x, y + 0.1, sz * D2 * 0.8)); b = Vector(B(xr, top - 0.05, 0))
                o = box(P, 0.08, 0.08, (b - a).length, 'raw', 0, 0, 0); o.location = (a + b) / 2
                o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = (b - a).to_track_quat('Y', 'Z'); x += 0.55
        return
    box(P, 2 * rW + 0.4, 0.26, 0.26, 'tileM', 0, top + 0.09, 0)
    for sx in (-1, 1):  # curled ridge ends: an arc of 1.2 half-turns, tipped outward
        cx, cy = sx * (rW + 0.2), top + 0.3; pts = []
        for k in range(13):
            a = -0.6 + (math.pi * 1.2) * k / 12; ang = a if sx < 0 else math.pi - a
            pts.append((cx + 0.22 * math.cos(ang), cy + 0.22 * math.sin(ang) - 0.1, 0))
        tube(P, pts, 0.08, 'tileM')

# ---- the hall (kit.js hall()): plinth, frame, half, full, or open (a pavilion). tiers 2 adds an upper storey.
def hall(P, w=8, d=5, ph=3.2, stage='full', lit=False, tiers=1, seed=1, openFront=False, lite=False, through=False):
    s = [seed]
    def rnd(): s[0] = (s[0] * 16807) % 2147483647; return s[0] / 2147483647
    base = 0.7; FL = base
    box(P, w + 1.0, base, d + 1.0, 'plinth', 0, base / 2, 0); box(P, w + 1.0, 0.02, d + 1.0, 'paving', 0, base + 0.01, 0)
    if stage == 'plinth':
        for i in range(3): box(P, 0.35, 0.3, 4 + rnd() * 2, 'raw', -w / 2 + 1 + i * 0.4, base + 0.15 + (i % 2) * 0.3, 0)
        return
    fin = stage in ('full', 'open'); colM = 'lacR' if fin else 'raw'
    bays = 3 if through else max(3, round(w / 2.2)); xs = [-w / 2 + 0.2 + i * (w - 0.4) / bays for i in range(bays + 1)]
    zs = [-d / 2 + 0.2, d / 2 - 0.2]
    for x in xs:
        for z in zs: cyl(P, 0.16, 0.17, ph, colM, x, FL + ph / 2, z); cyl(P, 0.21, 0.24, 0.16, 'drum', x, FL + 0.08, z)
    for z in zs: box(P, w + 0.2, 0.3, 0.28, 'painted' if fin else 'raw', 0, FL + ph - 0.15, z)
    for x in (xs[0], xs[-1]): box(P, 0.28, 0.3, d, 'painted' if fin else 'raw', x, FL + ph - 0.15, 0)
    if stage in ('frame', 'half'):  # scaffold poles and lashed ledgers along the front
        x = -w / 2 - 0.5
        while x <= w / 2 + 0.6: cyl(P, 0.05, 0.05, ph + 2.2, 'raw', x, FL + (ph + 2.2) / 2, d / 2 + 0.9, 6); x += 1.6
        for yy in (1.4, 2.8, ph + 1.0): box(P, w + 1.4, 0.08, 0.08, 'raw', 0, FL + yy, d / 2 + 0.9)
        box(P, w + 1.4, 0.06, 0.6, 'raw', 0, FL + 2.8, d / 2 + 0.7)
    if stage == 'frame': return
    if stage != 'open' and not through: box(P, w - 0.4, ph - 0.3, 0.2, 'plaster', 0, FL + (ph - 0.3) / 2, -d / 2 + 0.2)
    if stage != 'open' and through:
        for sg in (-1, 1):
            a = xs[2] + 0.17; b = w / 2 - 0.2; box(P, b - a, ph - 0.3, 0.2, 'plaster', sg * (a + b) / 2, FL + (ph - 0.3) / 2, -d / 2 + 0.2)
    for sx in ([-1] if stage == 'half' else [] if stage == 'open' else [-1, 1]):
        box(P, 0.2, ph - 0.3, d - 0.4, 'plaster', sx * (w / 2 - 0.2), FL + (ph - 0.3) / 2, 0)
    if stage == 'full':
        for i in range(bays):
            if openFront and 0 < i < bays - 1: continue
            if through and i == 1: continue
            plane(P, xs[i + 1] - xs[i] - 0.34, ph - 0.5, 'doorLit' if lit else 'door', (xs[i] + xs[i + 1]) / 2, FL + (ph - 0.5) / 2 + 0.05, d / 2 - 0.22)
    if fin:  # bracket sets under the eave, stepping out in three tiers
        bx = -w / 2
        while bx <= w / 2 + 0.01:
            for t in range(3): box(P, 0.14 + 0.08 * t, 0.07, 0.14, 'brkG' if t % 2 else 'brk', bx, FL + ph + 0.04 + 0.075 * t, d / 2 - 0.2 + 0.1 * t)
            bx += w / (bays * 2)
    RY = FL + ph + 0.22
    if tiers == 2 and stage == 'full':
        roof(P, w, d, RY, ex=1.0, rise=0.5, ridgeIn=1.0)
        w2, d2, y2, h2 = w * 0.62, d * 0.62, RY + 0.45, ph * 0.55
        box(P, w2, h2, d2, 'plaster', 0, y2 + h2 / 2, 0); plane(P, w2 * 0.8, h2 * 0.7, 'doorLit' if lit else 'door', 0, y2 + h2 / 2, d2 / 2 + 0.01)
        for x, z in ((-1, -1), (1, -1), (-1, 1), (1, 1)): cyl(P, 0.13, 0.13, h2, 'lacR', x * w2 / 2, y2 + h2 / 2, z * d2 / 2)
        roof(P, w2, d2, y2 + h2 + 0.15, ex=0.9, rise=1.6)
    else:
        roof(P, w, d, RY, rise=min(2.4, 0.3 * (w + d) / 2 + 0.6), rows=0.35 if stage == 'half' else 1, lite=lite)

# ---- the paifang (kit.js paifang()): an open ceremonial gateway of three bays
def paifang(P, w=7, h=4.6, stage='full', **_):
    colM = 'lacR' if stage == 'full' else 'raw'; xs = [-w / 2, -w / 6.5, w / 6.5, w / 2]
    for x in xs: cyl(P, 0.2, 0.22, h, colM, x, h / 2, 0); box(P, 0.7, 0.5, 0.9, 'plinth', x, 0.25, 0)
    box(P, w + 0.6, 0.34, 0.32, 'painted' if stage == 'full' else 'raw', 0, h - 0.4, 0)
    box(P, w * 0.42, 0.28, 0.3, 'painted' if stage == 'full' else 'raw', 0, h - 1.15, 0)
    if stage != 'full': return
    box(P, 1.5, 0.62, 0.06, 'brass', 0, h - 0.78, 0.2); box(P, 1.36, 0.48, 0.02, 'door', 0, h - 0.78, 0.235)  # plaque, no lettering yet
    bx, k = -w / 2, 0
    while bx <= w / 2 + 0.01: box(P, 0.16, 0.12, 0.3, 'brkG' if k % 2 else 'brk', bx, h - 0.16, 0); bx += w / 12; k += 1
    roof(P, w + 0.4, 0.6, h - 0.15, ex=0.7, rise=0.55, lift=0.9, ridgeIn=1)

BUILDERS = {'hall': hall, 'paifang': paifang}

def label(text, x, y):  # a plain word under a piece, for a steering sheet
    cu = bpy.data.curves.new('label', 'FONT'); cu.body = text; cu.size = 1.4; cu.align_x = 'CENTER'
    o = bpy.data.objects.new('label', cu); o.location = (x, y, 0.02); bpy.context.scene.collection.objects.link(o)
    m = bpy.data.materials.new('ink'); m.use_nodes = True; m.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.02, 0.02, 0.02, 1)
    o.data.materials.append(m)

def main():
    argv = sys.argv[sys.argv.index('--') + 1:]; card_path, out = argv[0], argv[1]
    samples = int(argv[argv.index('--samples') + 1]) if '--samples' in argv else 24
    res = argv[argv.index('--res') + 1] if '--res' in argv else '1280x720'
    card = json.load(open(card_path)); os.makedirs(out, exist_ok=True); name = card.get('name', 'piece')
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene
    report = {'card': card, 'pieces': []}
    for k, pc in enumerate(card['pieces']):
        kind = pc['kind']; args = {a: v for a, v in pc.items() if a not in ('kind', 'at', 'turn', 'label')}
        P = Piece(f'{kind}{k}'); BUILDERS[kind](P, **args)
        ax, az = pc.get('at', [0, 0]); P.root.location = B(ax, 0, az); P.root.rotation_euler = (0, 0, math.radians(pc.get('turn', 0)))
        if card.get('labels') and pc.get('label'): label(pc['label'], ax, -az - pc.get('d', 5) / 2 - 3.2)
        report['pieces'].append({'kind': kind, 'parts': P.n})
    # ground: a big earth plane
    g = bpy.data.objects.new('ground', _mesh('ground', [(-80, -80, 0), (80, -80, 0), (80, 80, 0), (-80, 80, 0)], [(0, 1, 2, 3)]))
    sc.collection.objects.link(g); g.data.materials.append(mat('earth'))
    # light: a low warm sun and a cool sky, the sect's mountain afternoon
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 3.2; sun.data.angle = math.radians(3)
    sun.data.color = (1.0, 0.93, 0.82); sun.rotation_euler = (math.radians(52), 0, math.radians(-35)); sc.collection.objects.link(sun)
    w = bpy.data.worlds.new('sky'); w.use_nodes = True; bg = w.node_tree.nodes['Background']
    bg.inputs['Color'].default_value = (0.55, 0.65, 0.78, 1); bg.inputs['Strength'].default_value = 0.9; sc.world = w
    cam_d = card.get('camera', {}); cf = cam_d.get('from', [9, 14, 4.5]); cl = cam_d.get('look', [0, 0, 2])
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); cam.data.lens = cam_d.get('lens', 35)
    cam.location = B(cf[0], cf[2], cf[1]); sc.collection.objects.link(cam)  # card camera is [x, z(front), y(up)]
    look = Vector(B(cl[0], cl[2], cl[1])); cam.rotation_euler = (look - cam.location).to_track_quat('-Z', 'Y').to_euler(); sc.camera = cam
    sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples; sc.cycles.use_denoising = True
    rx, ry = (int(v) for v in res.split('x')); sc.render.resolution_x, sc.render.resolution_y = rx, ry
    sc.view_settings.view_transform = 'AgX'; sc.render.filepath = os.path.join(out, f'{name}.png')
    bpy.ops.render.render(write_still=True)
    # count and check what was built
    tris, parts, lo, hi = 0, 0, Vector((1e9,) * 3), Vector((-1e9,) * 3)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in sc.objects:
        if o.type != 'MESH' or o.name == 'ground': continue
        parts += 1; me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles)
        for v in me.vertices: p = o.matrix_world @ v.co; lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
        o.evaluated_get(dg).to_mesh_clear()
    report.update({'triangles': tris, 'parts': parts, 'bounds_m': [round(v, 2) for v in (hi - lo)],
                   'png': f'{name}.png', 'glb': f'{name}.glb'})
    g.select_set(False); bpy.data.objects.remove(g)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{name}.glb'), export_format='GLB', export_lights=False, export_cameras=False)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f'{name}.blend'))
    json.dump(report, open(os.path.join(out, 'report.json' if len(card['pieces']) < 2 else f'{name}-report.json'), 'w'), indent=1)
    print('SECT_GRAMMAR', json.dumps({k: report[k] for k in ('triangles', 'parts', 'bounds_m')}))

main()
