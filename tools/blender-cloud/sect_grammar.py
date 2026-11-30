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
import numpy as np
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
TEXDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'textures')  # baked by sect_textures.py from kit.js's canvas rules
TEXREP = json.load(open(os.path.join(TEXDIR, 'textures.json'))) if os.path.exists(os.path.join(TEXDIR, 'textures.json')) else {}
COL.update({'bark': '#4b372a', 'banner': '#8a2a1f', 'ndD': '#2c4234', 'ndL': '#4e6e4f', 'cloth': '#e9e1cc', 'rockv': '#ffffff'})
ROUGH.update({'ndD': 0.95, 'ndL': 0.9, 'rockv': 0.95})
def mat(name):
    if name in _M: return _M[name]
    m = bpy.data.materials.new(name); m.use_nodes = True
    h = COL[name].lstrip('#'); rgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in rgb]
    nt = m.node_tree; p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*lin, 1); p.inputs['Roughness'].default_value = ROUGH.get(name, 0.9)
    if name == 'brass': p.inputs['Metallic'].default_value = 0.65
    png = os.path.join(TEXDIR, f'{name}.png')
    if os.path.exists(png) and name in TEXREP:  # the kit.js canvas, baked: an image texture repeated as kit.js repeats it
        im = bpy.data.images.load(png); t = nt.nodes.new('ShaderNodeTexImage'); t.image = im; t.extension = 'REPEAT'
        mp = nt.nodes.new('ShaderNodeMapping'); uv = nt.nodes.new('ShaderNodeTexCoord')
        mp.inputs['Scale'].default_value = (TEXREP[name][0], TEXREP[name][1], 1)
        nt.links.new(uv.outputs['UV'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], t.inputs['Vector'])
        nt.links.new(t.outputs['Color'], p.inputs['Base Color'])
        if name == 'doorLit':
            nt.links.new(t.outputs['Color'], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 1.1
    elif name == 'rockv':  # the crag's tones live on its faces as a colour attribute
        va = nt.nodes.new('ShaderNodeVertexColor'); va.layer_name = 'Color'; nt.links.new(va.outputs['Color'], p.inputs['Base Color'])
    if name == 'doorLit' and not (name in TEXREP):
        p.inputs['Emission Color'].default_value = (*lin, 1); p.inputs['Emission Strength'].default_value = 1.1
    m.diffuse_color = (*lin, 1); _M[name] = m; return m

def _tidy(me):  # the QA gate wants a UV map on every part and no zero-length edges: weld doubles, box-project a UV where none was set
    if len(me.polygons) == 0: return
    bm = bmesh.new(); bm.from_mesh(me); n0 = len(bm.verts); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    if len(bm.verts) != n0: bm.to_mesh(me)
    bm.free()
    if not me.uv_layers:
        uv = me.uv_layers.new(name='UVMap')
        for pg in me.polygons:
            ax = max(range(3), key=lambda k: abs(pg.normal[k])); a, b = [k for k in range(3) if k != ax]
            for li in pg.loop_indices: co = me.vertices[me.loops[li].vertex_index].co; uv.data[li].uv = (co[a] * 0.25, co[b] * 0.25)

# ---- a piece is a collection of meshes under one empty, so it can be placed and turned like a three.js Group
class Piece:
    def __init__(self, name):
        self.root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(self.root); self.n = 0
    def add(self, me, m, loc=(0, 0, 0), rot=None):
        _tidy(me); self.n += 1; o = bpy.data.objects.new(f'{self.root.name}.{self.n:03d}', me); o.data.materials.append(mat(m))
        o.location = B(*loc)
        if rot: o.rotation_euler = rot
        o.parent = self.root; bpy.context.scene.collection.objects.link(o); return o

def _mesh(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update(); return me

def box(P, w, h, d, m, x, y, z):  # kit.js box(): size w (x), h (up), d (depth), centred at (x, y, z)
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); uvl = bm.loops.layers.uv.verify()
    for fc in bm.faces:  # three's BoxGeometry gives every face the whole 0..1 square (Blender's cube lays them in a cross)
        ax = max(range(3), key=lambda k: abs(fc.normal[k])); u, v = [k for k in range(3) if k != ax]
        for lp in fc.loops: lp[uvl].uv = (lp.vert.co[u] + 0.5, lp.vert.co[v] + 0.5)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    me = bpy.data.meshes.new('box'); bm.to_mesh(me); bm.free(); return P.add(me, m, (x, y, z))

def cyl(P, r0, r1, h, m, x, y, z, s=12):  # kit.js cyl(): r0 top radius, r1 bottom radius
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=s, radius1=r1, radius2=r0, depth=h)
    me = bpy.data.meshes.new('cyl'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = len(p.vertices) == 4
    return P.add(me, m, (x, y, z))

def plane(P, w, h, m, x, y, z):  # a vertical plane facing the front (+z in three)
    me = _mesh('plane', [(-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2)], [(0, 1, 2, 3)])
    uv = me.uv_layers.new(name='UVMap')
    for k, c in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))): uv.data[k].uv = c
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
    top = y + rise; Rr = max(1, round(R2 * rows)); verts, eave, uvs = [], [], []
    for j in range(R2 + 1):
        v2 = j / R2
        for i in range(M2 + 1):
            t = i / N; ex2, ez, u = at(P4, t); rx, rz, _ = at(R4, t)
            lf = lift * (abs(u - 0.5) * 2) ** 4 * (w + d) / 7
            x = ex2 + (rx - ex2) * v2; zz = ez + (rz - ez) * v2; yy = y + 0.05 + lf * (1 - v2) + (top - y) * v2 ** 1.6
            verts.append(B(x, yy, zz)); uvs.append((t * w * 2.2, v2 * 6))
            if j == 0: eave.append((x, yy - 0.02, zz))
    faces = []
    for j in range(min(R2, Rr)):
        for i in range(M2):
            a = j * (M2 + 1) + i; b = a + 1; c = a + M2 + 1; dd = b + M2 + 1; faces.append((a, c, dd, b))
    rme = _mesh('roof', verts, faces); ruv = rme.uv_layers.new(name='UVMap')
    for lp in rme.loops: ruv.data[lp.index].uv = uvs[lp.vertex_index]
    rm = P.add(rme, 'tile')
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

# ---- kit.js's seeded random, the same sequence: s = s * 16807 mod 2147483647
def RND(seed):
    s = [seed]
    def f(): s[0] = (s[0] * 16807) % 2147483647; return s[0] / 2147483647
    return f

def _mesh_uv(name, verts, faces, uvs=None, smooth=False):  # a mesh from three-frame points (converted), optional per-vertex uv
    me = _mesh(name, [B(*v) for v in verts], faces)
    if uvs is not None:
        layer = me.uv_layers.new(name='UVMap')
        for lp in me.loops: layer.data[lp.index].uv = uvs[lp.vertex_index]
    for p in me.polygons: p.use_smooth = smooth
    return me

def _catmull(pts):  # kit.js uses CatmullRomCurve3; this is the uniform form, sampled and read back by arc length like getPointAt
    n = len(pts); P = [pts[0]] + list(pts) + [pts[-1]]; dense = []
    for i in range(n - 1):
        p0, p1, p2, p3 = (np.array(P[i + k], float) for k in range(4))
        for k in range(40):
            t = k / 40; dense.append(0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t ** 3))
    dense.append(np.array(pts[-1], float)); dense = np.array(dense)
    seg = np.r_[0, np.cumsum(np.linalg.norm(np.diff(dense, axis=0), axis=1))]
    def at(u):  # getPointAt: u in [0, 1] by arc length
        d = min(max(u, 0), 1) * seg[-1]; i = min(int(np.searchsorted(seg, d, side='right')) - 1, len(dense) - 2)
        f = (d - seg[i]) / max(1e-9, seg[i + 1] - seg[i]); return dense[i] + (dense[i + 1] - dense[i]) * f
    return at

def _tube_pts(centres, radii, radial):  # rings of `radial` points round each centre, normal to the path; returns verts, faces
    verts, faces = [], []; up = np.array([0.0, 0.0, 1.0])
    for i, c in enumerate(centres):
        t = centres[min(i + 1, len(centres) - 1)] - centres[max(i - 1, 0)]; t = t / (np.linalg.norm(t) or 1)
        a = np.cross(t, up); a = a / (np.linalg.norm(a) or 1) if np.linalg.norm(a) > 1e-6 else np.array([1.0, 0, 0]); b = np.cross(t, a)
        for k in range(radial):
            th = 2 * math.pi * k / radial; verts.append(tuple(c + (a * math.cos(th) + b * math.sin(th)) * radii[i]))
    for i in range(len(centres) - 1):
        for k in range(radial):
            k2 = (k + 1) % radial; faces.append((i * radial + k, i * radial + k2, (i + 1) * radial + k2, (i + 1) * radial + k))
    return verts, faces

def _euler_xyz(a, b, c):  # three.js Euler 'XYZ' as a matrix (Rx Ry Rz)
    ca, sa, cb, sb, cc, sc = math.cos(a), math.sin(a), math.cos(b), math.sin(b), math.cos(c), math.sin(c)
    Rx = np.array([[1, 0, 0], [0, ca, -sa], [0, sa, ca]]); Ry = np.array([[cb, 0, sb], [0, 1, 0], [-sb, 0, cb]]); Rz = np.array([[cc, -sc, 0], [sc, cc, 0], [0, 0, 1]])
    return Rx @ Ry @ Rz

# ---- the pine (kit.js pine()): a bending, tapering trunk with bark, level branches, pads of needles dark below and lit above
def pine(P, h=9.0, lean=0.15, seed=3, **_):
    rnd = RND(seed); tp = []
    for i in range(7):
        u = i / 6; x = math.sin(lean) * h * u * u * 1.4 + (rnd() - 0.5) * 0.12 * h * u; z = (rnd() - 0.5) * 0.1 * h * u
        tp.append((x, h * 0.82 * u, z))
    tc = _catmull(tp); cen = [tc(i / 16) for i in range(17)]
    rad = [0.06 * h * (1 - 0.55 * min(1, c[1] / (h * 0.82))) for c in cen]
    v, f = _tube_pts([np.array(c) for c in cen], rad, 6)
    uvs = [((k % 6) / 6, (k // 6) / 16) for k in range(len(v))]  # one bark wrap round, one along
    # the tube's frame is built on three's axes (y up); _tube_pts' up vector is z, fine for a mostly vertical trunk
    P.add(_mesh_uv('trunk', v, f, uvs), 'bark')
    pads = []; nb = 5 + int(math.floor(rnd() * 2))
    for b in range(nb):
        u = 0.45 + 0.55 * b / (nb - 1); o = tc(min(1, u)); ang = (1 if b % 2 else -1) * (0.6 + 0.9 * rnd()) + (rnd() - 0.5); ln = h * (0.42 - 0.25 * (u - 0.45))
        d = np.array([math.cos(ang), 0.15 + 0.2 * rnd(), math.sin(ang) * 0.6]); d = d / np.linalg.norm(d)
        e = o + d * ln; m = (o + e) / 2 + np.array([0, -0.05 * h, 0])
        pts = [(1 - t) ** 2 * o + 2 * (1 - t) * t * m + t * t * e for t in (k / 6 for k in range(7))]
        bv, bf = _tube_pts(pts, [0.018 * h] * 7, 5); P.add(_mesh_uv('branch', bv, bf, [(0, 0)] * len(bv)), 'bark'); pads.append((e, ln * 0.5))
    pads.append((np.array(tc(1)) + np.array([0, 0.04 * h, 0]), h * 0.2))
    ico = bmesh.new(); bmesh.ops.create_icosphere(ico, subdivisions=1, radius=1.0)
    base_v = np.array([[v.co.x, v.co.y, v.co.z] for v in ico.verts]); base_f = [[v.index for v in fc.verts] for fc in ico.faces]; ico.free()
    NT = 60; dv, df, lv, lf = [], [], [], []
    for c, rd in pads:
        for i in range(NT):
            a = rnd() * 6.283; rr = math.sqrt(rnd()) * rd; s = h * (0.026 + 0.02 * rnd()); R = _euler_xyz(rnd(), rnd() * 6, rnd())
            p = np.array([c[0] + math.cos(a) * rr, c[1] + (rnd() - 0.5) * 0.03 * h - 0.025 * h * (rr / rd), c[2] + math.sin(a) * rr * 0.75])
            for (S, off, vv, ff) in (((s * 1.4, s * 0.4, s), 0, dv, df), ((s * 1.2, s * 0.3, s * 0.9), 0.018 * h, lv, lf)):
                w = (base_v * np.array(S)) @ R.T + p + np.array([0, off, 0]); n0 = len(vv)
                vv.extend(map(tuple, w)); ff.extend([[n0 + j for j in fc] for fc in base_f])
    for nm, vv, ff, m in (('needlesD', dv, df, 'ndD'), ('needlesL', lv, lf, 'ndL')):
        me = _mesh_uv(nm, vv, ff); [setattr(p, 'use_smooth', False) for p in me.polygons]; P.add(me, m)

# ---- the banner (kit.js banner()): the trigram of Heaven on a hanging cloth, with a gentle wave in it
def banner(P, h=3.2, w=0.8, **_):
    cyl(P, 0.05, 0.06, h + 1.4, 'wood', 0, (h + 1.4) / 2, 0, 6)
    verts, uvs, faces = [], [], []
    for j in range(9):
        y = -h / 2 + h * j / 8
        for i in range(2): x = -w / 2 + w * i; verts.append((x + w / 2 + 0.06, y + h / 2 + 1.2, 0.08 * math.sin(y * 1.6))); uvs.append((i, j / 8))
    for j in range(8): faces.append((j * 2, j * 2 + 1, j * 2 + 3, j * 2 + 2))
    me = _mesh_uv('cloth', verts, faces, uvs, smooth=True)
    for p in me.polygons: p.use_smooth = True
    P.add(me, 'banner')

# ---- the summit crag (crag.js cliffR / cragRock): a rock tower of five-metre pillars that steps out in ledges as it falls.
# kit's numbers: crown rim 38 m wobbled by cragNoise, ledges every 7.5 m, levels every 1.25 m from the crown at 90.4 down
# to 18. Heights here are measured from the foot (y = 0), so the crown stands 72.4 m up. rim and drop are the knobs.
def _hash(n): x = math.sin(n * 127.1 + 311.7) * 43758.5453; return x - math.floor(x)
def _cnoise(th): return 0.5 * math.sin(th * 3 + 0.7) + 0.3 * math.sin(th * 7 + 2.1) + 0.2 * math.sin(th * 13 + 4.4)
def crag(P, rim=38.0, drop=72.0, **_):
    NTH = 58; NT = NTH * 4; top = 90.0; foot = top - drop
    rimAt = lambda th: rim + _cnoise(th) * 7
    pillar = lambda th: int(math.floor(((th / (2 * math.pi)) % 1) * NTH))
    def cliffR(th, y):
        k = pillar(th); slope = 3.2 + 1.6 * _cnoise(th * 3 + 1); ledge = int(math.floor((top - y) / 7.5)); lean = (_hash(k * 3.1) - 0.5) * 0.06
        out = 1.4 + _hash(k) * 3.6 + _hash(k * 7 + ledge * 13) * 1.1 + ledge * 0.35
        return rimAt(th) + max(0, top - y) / slope + out + (top - y) * lean
    levels = []; y = top + 0.4
    while y > foot: levels.append(y); y -= 1.25
    NY = len(levels); tones = [tuple(int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)) for h in ('#ddd1bb', '#d1c5ae', '#c3b8a3', '#b5ab98')]
    grid = [[None] * (NT + 1) for _ in range(NY)]
    for j in range(NY):
        for i in range(NT + 1):
            th = i / NT * 2 * math.pi; r = rimAt(th) - 3 if j == 0 else cliffR(th, levels[j]); grid[j][i] = (math.cos(th) * r, levels[j] - foot, math.sin(th) * r)
    verts, faces, cols = [], [], []
    def vid(j, i): return j * (NT + 1) + i
    for j in range(NY):
        for i in range(NT + 1): verts.append(grid[j][i])
    for i in range(NT):
        k = pillar((i + 0.5) / NT * 2 * math.pi)
        for j in range(NY - 1):
            ledge = int(math.floor((top - levels[j]) / 7.5)); t = list(tones[int(math.floor(_hash(k * 5 + ledge * 3) * 4))])
            if pillar(i / NT * 2 * math.pi) != pillar((i + 1) / NT * 2 * math.pi): t = [c * 0.78 for c in t]
            if j == 0: t = [0.663, 0.655, 0.624]
            streak = 0.82 if _hash(i * 1.7) > 0.86 else 1; t = [c * streak for c in t]
            a, b, d, e = vid(j, i), vid(j, i + 1), vid(j + 1, i), vid(j + 1, i + 1)
            # wind the quad so it faces out from the axis, as crag.js winds each triangle
            pa, pb, pd = np.array(verts[a]), np.array(verts[b]), np.array(verts[d]); nrm = np.cross(pd - pa, pb - pa); mid = (pa + pb + pd) / 3
            faces.append((a, d, e, b) if nrm[0] * mid[0] + nrm[2] * mid[2] >= 0 else (a, b, e, d)); cols.append(t)
    me = bpy.data.meshes.new('cragRock'); me.from_pydata([B(*v) for v in verts], [], faces); me.update()
    ca = me.color_attributes.new('Color', 'FLOAT_COLOR', 'FACE')
    for k, c in enumerate(cols): ca.data[k].color = (*[(x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4) for x in c], 1)
    for p in me.polygons: p.use_smooth = False
    # outward normals: flip any face whose normal points toward the axis
    bm = bmesh.new(); bm.from_mesh(me)
    for fc in bm.faces:
        c = fc.calc_center_median()
        if fc.normal.x * c.x + fc.normal.y * c.y < 0: fc.normal_flip()
    bm.to_mesh(me); bm.free()
    P.add(me, 'rockv')

BUILDERS = {'hall': hall, 'paifang': paifang, 'pine': pine, 'banner': banner, 'crag': crag}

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
