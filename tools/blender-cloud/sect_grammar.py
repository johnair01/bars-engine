"""Sect grammar in Blender: a place card (JSON) becomes a built, rendered, exported piece of the Heaven sect.

The rules are kit.js's (public/sect/heaven/kit.js) and crag.js's, ported number for number: the hall at five stages, the
paifang gateway, the hip roof with lifted eave corners, the pine, the banner and the crag's ledged cliff. Surfaces wear
the textures sect_textures.py draws by kit.js's canvas rules (run it once; PNGs live in sect_tex/). Nothing is modelled
by hand or by eye; every shape comes from a builder and the numbers on the card. To steer, change a number on the card and run it again.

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
       'raftEnd': '#c8a457', 'door': '#2a1d17', 'doorLit': '#ffcf86', 'rock': '#c3b8a3'}
ROUGH = {'lacR': 0.5, 'brass': 0.4, 'tile': 0.7, 'tileM': 0.65, 'wood': 0.7, 'raw': 0.85, 'plaque': 0.5}
COL.update({'bark': '#4b372a', 'banner': '#8a2a1f', 'ndD': '#2c4234', 'ndL': '#4e6e4f', 'pineC': '#3f5a3a', 'bush': '#56704a', 'bannerC': '#8a2a1f', 'plaque': '#b08f50'})
# kit.js materials that carry a canvas texture: name -> (png in sect_tex/, repeat [u, v])
TEX = {'stone': ('stone', (3, 1)), 'plinth': ('plinth', (3, 1)), 'paving': ('paving', (8, 6)), 'earth': ('earth', (6, 6)),
       'plaster': ('plaster', (1, 1)), 'painted': ('painted', (1, 1)), 'tile': ('tile', (1, 1)), 'door': ('door', (1, 1)),
       'doorLit': ('door_lit', (1, 1)), 'tile_bump': ('tile_bump', (1, 1)), 'bark': ('bark', (2, 3)), 'banner': ('banner', (1, 1)), 'plaque': ('plaque', (1, 1))}
TEXDIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'sect_tex')
USE_TEX = True
_M = {}; _I = {}
def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
def hexlin(h):
    h = h.lstrip('#'); return [_lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
def _img(png, tint=None):
    if (png, tint) in _I: return _I[(png, tint)]
    fn = {'door_lit': 'doorLit'}.get(png, png); p = os.path.join(TEXDIR, fn + '.png')
    if not os.path.exists(p): _I[(png, tint)] = None; return None
    im = bpy.data.images.load(p); im.name = png if not tint else f'{png}~{tint}'
    if tint:  # recolour: keep the texture's light and dark, move its mean colour to the tint (round 5, per-face dress)
        import numpy as np
        px = np.array(im.pixels[:], dtype=np.float32).reshape(-1, 4); lum = px[:, :3].mean(axis=1); k = lum / max(float(lum.mean()), 1e-4)
        t = np.array(hexlin(tint), dtype=np.float32)  # pixels are linear, so the tint must be too
        px[:, :3] = np.clip(px[:, :3] * 0.05 + t[None, :] * k[:, None] * 0.95, 0, 1)
        im2 = bpy.data.images.new(im.name + '.t', im.size[0], im.size[1], alpha=True); im2.pixels = px.ravel().tolist(); im2.file_format = 'PNG'; bpy.data.images.remove(im); im = im2
    im.pack(); _I[(png, tint)] = im; return im
DRESS = {}
def mat(key):
    if key in _M: return _M[key]
    name, _, tint = key.partition('~'); tint = tint or None
    if name.startswith('@'): COL[name] = name[1:]  # '@#c4512f': a flat colour made on the spot
    m = bpy.data.materials.new(key); m.use_nodes = True
    lin = hexlin(tint or COL[name]); nt = m.node_tree; p = nt.nodes.get('Principled BSDF')
    p.inputs['Base Color'].default_value = (*lin, 1); p.inputs['Roughness'].default_value = ROUGH.get(name, 0.9)
    if name == 'brass': p.inputs['Metallic'].default_value = 0.65
    if name == 'brkG': p.inputs['Metallic'].default_value = 0.2
    if name == 'rock': # crag: flat-shaded vertex colours, the way crag.js paints facets
        ca = nt.nodes.new('ShaderNodeVertexColor'); ca.layer_name = 'Col'; nt.links.new(ca.outputs['Color'], p.inputs['Base Color']); p.inputs['Roughness'].default_value = 0.95
    im = _img(TEX[name][0], tint) if (USE_TEX and name in TEX) else None
    if im:
        tc = nt.nodes.new('ShaderNodeTexCoord'); mp = nt.nodes.new('ShaderNodeMapping'); mp.inputs['Scale'].default_value = (*TEX[name][1], 1)
        tx = nt.nodes.new('ShaderNodeTexImage'); tx.image = im; tx.interpolation = 'Closest' if name in ('banner',) else 'Linear'
        nt.links.new(tc.outputs['UV'], mp.inputs['Vector']); nt.links.new(mp.outputs['Vector'], tx.inputs['Vector'])
        nt.links.new(tx.outputs['Color'], p.inputs['Base Color'])
        if name == 'doorLit':
            nt.links.new(tx.outputs['Color'], p.inputs['Emission Color']); p.inputs['Emission Strength'].default_value = 1.1
        if name == 'tile':  # kit.js bumps the tile channels with the same canvas (bumpScale 2.5); the glTF drops bump, Blender renders it
            bp = nt.nodes.new('ShaderNodeBump'); bp.inputs['Strength'].default_value = 0.5; bp.inputs['Distance'].default_value = 0.05
            bt = nt.nodes.new('ShaderNodeTexImage'); bt.image = _img('tile_bump'); bt.image.colorspace_settings.name = 'Non-Color'; nt.links.new(mp.outputs['Vector'], bt.inputs['Vector'])
            nt.links.new(bt.outputs['Color'], bp.inputs['Height']); nt.links.new(bp.outputs['Normal'], p.inputs['Normal'])
        if name in ('tile', 'banner'): m.use_backface_culling = False
    elif name == 'doorLit':
        p.inputs['Emission Color'].default_value = (*lin, 1); p.inputs['Emission Strength'].default_value = 1.1
    m.diffuse_color = (*lin, 1); _M[key] = m; return m

# ---- a piece is a collection of meshes under one empty, so it can be placed and turned like a three.js Group
class Piece:
    def __init__(self, name):
        self.root = bpy.data.objects.new(name, None); bpy.context.scene.collection.objects.link(self.root); self.n = 0
    def add(self, me, m, loc=(0, 0, 0), rot=None):
        self.n += 1; o = bpy.data.objects.new(f'{self.root.name}.{self.n:03d}', me); o.data.materials.append(mat(DRESS.get(m, m)))
        o.location = B(*loc)
        if rot: o.rotation_euler = rot
        o.parent = self.root; bpy.context.scene.collection.objects.link(o); return o

def _mesh(name, verts, faces):
    me = bpy.data.meshes.new(name); me.from_pydata(verts, [], faces); me.update(); return me

def box(P, w, h, d, m, x, y, z):  # kit.js box(): size w (x), h (up), d (depth), centred at (x, y, z); every face takes UVs 0..1 like BoxGeometry
    bm = bmesh.new(); uvl = bm.loops.layers.uv.new('UVMap'); bmesh.ops.create_cube(bm, size=1.0)
    for f in bm.faces:
        n = f.normal; ax = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co; a, b = ((c.x, c.z) if ax == 1 else (c.y, c.z) if ax == 0 else (c.x, c.y))
            l[uvl].uv = ((-a if n[ax] < 0 and ax == 1 else a) + 0.5, b + 0.5)
    bmesh.ops.scale(bm, vec=(w, d, h), verts=bm.verts)
    if any(abs(y - h / 2 - r) < 1e-6 for r in (0.0, 0.7)):  # resting on the ground or the plinth: the hidden bottom face z-fights what it rests on
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.99], context='FACES_ONLY')
    me = bpy.data.meshes.new('box'); bm.to_mesh(me); bm.free(); return P.add(me, m, (x, y, z))

def cyl(P, r0, r1, h, m, x, y, z, s=12, top=True):  # kit.js cyl(): r0 top radius, r1 bottom radius
    # QA fixes over a plain cone: the bottom cap is dropped (it only ever rests on a floor, and it z-fights whatever it rests on),
    # the top cap is triangulated, and the sides carry cylinder UVs (u round, v up).
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=s, radius1=r1, radius2=r0, depth=h)
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if f.normal.z < -0.99 or (not top and f.normal.z > 0.99)], context='FACES_ONLY')
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    uvl = bm.loops.layers.uv.new('UVMap')
    for f in bm.faces:
        for l in f.loops:
            c = l.vert.co; ang = math.atan2(c.y, c.x) / (2 * math.pi) + 0.5
            l[uvl].uv = (ang, c.z / h + 0.5) if len(f.verts) == 4 else (c.x / (2 * max(r0, r1)) + 0.5, c.y / (2 * max(r0, r1)) + 0.5)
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
    rmesh = _mesh('roof', verts, faces); uv = rmesh.uv_layers.new(name='UVMap')  # kit.js: u = t * w * 2.2, v = row * 6 / rows
    for pi, f in enumerate(faces):
        for k, vi in enumerate(f):
            j, i = divmod(vi, M2 + 1); uv.data[pi * 4 + k].uv = (i / N * w * 2.2, j / R2 * 6)
    bm = bmesh.new(); bm.from_mesh(rmesh); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(rmesh); bm.free()  # ridge corners coincide
    rm = P.add(rmesh, 'tile')
    # the underside: the same grid 0.16 m lower, facing down, with a fascia board closing the eave edge, so the roof reads as a shell
    # with boards under it and not a single skin over a dark hollow (Wendell 2026-11-30: "a lot of open space there")
    if True:
        nv = len(verts); uverts = [(vx, vy, vz - 0.16) for vx, vy, vz in verts]
        ufaces = [tuple(nv + k for k in reversed(f)) for f in faces]
        ufaces += [(i, i + 1, nv + i + 1, nv + i) for i in range(M2)]  # fascia along the eave row (j = 0)
        um = _mesh('soffit', verts + uverts, ufaces)
        bm = bmesh.new(); bm.from_mesh(um); bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bm.to_mesh(um); bm.free()
        uvl = um.uv_layers.new(name='UVMap')
        for pl in um.polygons:
            for k in pl.loop_indices: c = um.vertices[um.loops[k].vertex_index].co; uvl.data[k].uv = ((c.x + 0.37 * c.y) / 3, (c.y - 0.29 * c.x + c.z) / 3)  # a skewed planar projection so flat and upright faces both get area
        P.add(um, 'plaster')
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
def _hall(P, w=8, d=5, ph=3.2, stage='full', lit=False, tiers=1, seed=1, openFront=False, lite=False, through=False):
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
        for z in zs: cyl(P, 0.16, 0.17, ph, colM, x, FL + ph / 2, z, top=False); cyl(P, 0.21, 0.24, 0.16, 'drum', x, FL + 0.08, z)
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
    if stage in ('half', 'full'): box(P, w + 0.1, 0.34, d + 0.1, 'plaster', 0, FL + ph + 0.06, 0)  # a lid over the beam line
    if tiers == 2 and stage == 'full':
        roof(P, w, d, RY, ex=1.0, rise=0.5, ridgeIn=1.0)
        w2, d2, y2, h2 = w * 0.62, d * 0.62, RY + 0.45, ph * 0.55
        box(P, w2, h2, d2, 'plaster', 0, y2 + h2 / 2, 0); plane(P, w2 * 0.8, h2 * 0.7, 'doorLit' if lit else 'door', 0, y2 + h2 / 2, d2 / 2 + 0.01)
        for x, z in ((-1, -1), (1, -1), (-1, 1), (1, 1)): cyl(P, 0.13, 0.13, h2, 'lacR', x * w2 / 2, y2 + h2 / 2, z * d2 / 2)
        roof(P, w2, d2, y2 + h2 + 0.15, ex=0.9, rise=1.6)
    else:
        roof(P, w, d, RY, rise=min(2.4, 0.3 * (w + d) / 2 + 0.6), rows=0.35 if stage == 'half' else 1, lite=lite)


# ---- round 6: a house you can walk into. Same dress, but the walls stand on the room's own edge (inner face = the room plan's edge),
# the floor is the room's floor, and the front wall has a real door. Colonnade and eaves go outside the wall.
# doors: list of {side: 'S'|'E'|'W', c: centre along that wall in metres from the wall's middle, w: width, h: height}; openSide: -1|1 turns that side wall into a waist-high rail.
def _house(P, w=13, d=9, ph=3.2, doors=None, openSide=0, lit=False, seed=1, lite=False):
    FL = 0.06; fw = w / 2 + 0.6; fd = d / 2 + 0.6; cx = w / 2 + 0.75; cz = d / 2 + 0.75; WH = ph - 0.3
    doors = doors or [{'side': 'S', 'c': 0, 'w': 2, 'h': 2.0}]
    def gaps(side):  # (lo, hi, h) door intervals on a wall, in the wall's own coordinate (x for S, z for E/W)
        return sorted((dd['c'] - dd['w'] / 2, dd['c'] + dd['w'] / 2, dd['h']) for dd in doors if dd['side'] == side)
    def wall(side, length, cen, thick_axis, pos, fixed_h=None):  # a wall line split around its doors; thick_axis 'x' means the wall runs along x
        H = fixed_h or WH; segs, a = [], -length / 2
        for lo, hi, dh in gaps(side):
            segs.append((a, lo, H, 0)); segs.append((lo, hi, H - dh, dh)); a = hi  # (from, to, height, floor offset): the lintel piece sits above the door
        segs.append((a, length / 2, H, 0))
        for f, t, h, y0 in segs:
            if t - f < 0.02: continue
            c = (f + t) / 2
            if thick_axis == 'x': box(P, t - f, h, 0.2, 'plaster', cen + c, FL + y0 + h / 2, pos)
            else: box(P, 0.2, h, t - f, 'plaster', pos, FL + y0 + h / 2, cen + c)
    wall('N', w + 1.0, 0, 'x', -fd)
    wall('S', w + 1.0, 0, 'x', fd)
    for sx, side in ((-1, 'W'), (1, 'E')):
        if openSide == sx:
            box(P, 0.2, 1.0, d + 1.2, 'plaster', sx * fw, FL + 0.5, 0)
            for i in range(9): box(P, 0.1, 1.05, 0.1, 'raw', sx * fw, FL + 0.52, -d / 2 - 0.5 + i * (d + 1.0) / 8)
            box(P, 0.12, 0.1, d + 1.3, 'raw', sx * fw, FL + 1.08, 0)
        else: wall(side, d + 1.2, 0, 'z', sx * fw)
    # door frames: two dark posts and a lintel beam, on the front wall's outer face
    for lo, hi, dh in gaps('S'):
        for x in (lo, hi): box(P, 0.16, dh + 0.1, 0.12, 'lacR', x, FL + (dh + 0.1) / 2, fd + 0.16)
        box(P, hi - lo + 0.4, 0.16, 0.12, 'lacR', (lo + hi) / 2, FL + dh + 0.08, fd + 0.16)
    # a low stone step ring around the footing, and a threshold through each door
    for sx in (-1, 1): box(P, 0.7, 0.1, 2 * cz, 'plinth', sx * (cx + 0.35), 0.05, 0)
    for sz in (-1, 1): box(P, 2 * cx + 1.4, 0.1, 0.7, 'plinth', 0, 0.05, sz * (cz + 0.35))
    # colonnade outside the wall, drums at the foot, painted bays between
    bays = max(3, round((2 * cx) / 2.2)); xs = [-cx + i * 2 * cx / bays for i in range(bays + 1)]
    for x in xs:
        for z in (-cz, cz):
            if z > 0 and any(dlo - 0.35 < x < dhi + 0.35 for dlo, dhi, _ in gaps('S')): continue  # the portico leaves the doorway open
            cyl(P, 0.16, 0.17, ph, 'lacR', x, FL + ph / 2, z, top=False); cyl(P, 0.21, 0.24, 0.16, 'drum', x, FL + 0.08, z)
    zs_side = [-cz + i * 2 * cz / max(2, round(2 * cz / 2.2)) for i in range(max(2, round(2 * cz / 2.2)) + 1)]
    for z in zs_side[1:-1]:
        for x in (-cx, cx):
            if any(dlo - 0.35 < z < dhi + 0.35 for dlo, dhi, _ in gaps('E' if x > 0 else 'W')): continue
            cyl(P, 0.16, 0.17, ph, 'lacR', x, FL + ph / 2, z, top=False); cyl(P, 0.21, 0.24, 0.16, 'drum', x, FL + 0.08, z)
    for z in (-cz, cz): box(P, 2 * cx + 0.2, 0.3, 0.28, 'painted', 0, FL + ph - 0.15, z)
    for x in (-cx, cx): box(P, 0.28, 0.3, 2 * cz, 'painted', x, FL + ph - 0.15, 0)
    gl = gaps('S')
    for i in range(bays):
        a, b = xs[i] + 0.17, xs[i + 1] - 0.17
        if any(lo < b - 0.1 and hi > a + 0.1 for lo, hi, _ in gl): continue
        plane(P, b - a, ph - 0.7, 'doorLit' if lit else 'door', (a + b) / 2, FL + (ph - 0.7) / 2 + 0.05, fd + 0.11)
    bx = -cx
    while bx <= cx + 0.01:
        for t in range(3): box(P, 0.14 + 0.08 * t, 0.07, 0.14, 'brkG' if t % 2 else 'brk', bx, FL + ph + 0.04 + 0.075 * t, cz + 0.1 * t)
        bx += cx / (bays / 2)
    RY = FL + ph + 0.22
    box(P, 2 * cx + 0.1, 0.34, 2 * cz + 0.1, 'plaster', 0, FL + ph + 0.06, 0)  # the lid over the beam line, the room's ceiling
    roof(P, 2 * cx, 2 * cz, RY, ex=0.55, rise=min(2.4, 0.3 * (2 * cx + 2 * cz) / 2 * 0.93 + 0.6), lite=lite)

def hall(P, dress=None, **kw):
    # Round 5: per-face dress, all inside the plinth and under the ridge so the size gates stay true.
    # dress: wall tints the plaster, roof the tile, col the columns, base the plinth, mark hangs a banner in the face's colour, rail (-1 or 1) adds a low rail on that side.
    global DRESS
    dr = dress or {}; DRESS = {m: f'{m}~{dr[k]}' for k, m in (('wall', 'plaster'), ('roof', 'tile'), ('col', 'lacR'), ('base', 'plinth')) if dr.get(k)}
    walk = kw.pop('doors', None); side = kw.pop('openSide', 0)
    try: _house(P, doors=walk, openSide=side, **{k: v for k, v in kw.items() if k in ('w', 'd', 'ph', 'lit', 'seed', 'lite')}) if walk else _hall(P, **kw)
    finally: DRESS = {}
    w, d, ph = kw.get('w', 8), kw.get('d', 5), kw.get('ph', 3.2); FL = 0.06 if walk else 0.7
    if dr.get('mark') and walk: plane(P, 1.1, ph * 0.6, '@' + dr['mark'], walk[0]['c'] + walk[0]['w'] / 2 + 1.5 if walk[0]['c'] < 0 else walk[0]['c'] - walk[0]['w'] / 2 - 1.5, FL + ph * 0.5, d / 2 + 0.6 + 0.13)
    elif dr.get('mark'): plane(P, min(1.3, w * 0.12), ph * 0.6, '@' + dr['mark'], 0, FL + ph * 0.5, d / 2 - 0.2 + 0.02)
    if dr.get('rail') and not walk:
        sx = dr['rail'] * (w / 2 + 0.38)
        box(P, 0.08, 0.08, d - 0.2, 'raw', sx, FL + 1.05, 0)
        for i in range(max(2, round(d / 1.6)) + 1): box(P, 0.08, 0.97, 0.08, 'raw', sx, FL + 0.485, -d / 2 + 0.1 + i * (d - 0.2) / max(2, round(d / 1.6)))

# ---- the paifang (kit.js paifang()): an open ceremonial gateway of three bays
def paifang(P, w=7, h=4.6, stage='full', **_):
    colM = 'lacR' if stage == 'full' else 'raw'; xs = [-w / 2, -w / 6.5, w / 6.5, w / 2]
    for x in xs: cyl(P, 0.2, 0.22, h, colM, x, h / 2, 0); box(P, 0.7, 0.5, 0.9, 'plinth', x, 0.25, 0)
    box(P, w + 0.6, 0.34, 0.32, 'painted' if stage == 'full' else 'raw', 0, h - 0.4, 0)
    box(P, w * 0.42, 0.28, 0.3, 'painted' if stage == 'full' else 'raw', 0, h - 1.15, 0)
    if stage != 'full': return
    box(P, 1.5, 0.62, 0.06, 'brass', 0, h - 0.78, 0.2); plane(P, 1.5, 0.62, 'plaque', 0, h - 0.78, 0.2335)  # the board and its lettering
    bx, k = -w / 2, 0
    while bx <= w / 2 + 0.01: box(P, 0.16, 0.12, 0.3, 'brkG' if k % 2 else 'brk', bx, h - 0.16, 0); bx += w / 12; k += 1
    roof(P, w + 0.4, 0.6, h - 0.15, ex=0.7, rise=0.55, lift=0.9, ridgeIn=1)

# ---- three-space helpers for the organic pieces: geometry is built in kit.js's y-up frame, then turned into Blender's z-up
# with one matrix (a proper rotation, so face winding survives).
from mathutils import Matrix, Euler
C3 = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
def RND(seed):  # kit.js RND: s = s * 16807 % 2147483647
    st = [seed]
    def r(): st[0] = (st[0] * 16807) % 2147483647; return st[0] / 2147483647
    return r
def hash_(n):  # crag.js hash
    x = math.sin(n * 127.1 + 311.7) * 43758.5453; return x - math.floor(x)

class CatmullRom:  # three's CatmullRomCurve3 (centripetal), with getPointAt (arc-length parameter, 200 divisions)
    def __init__(self, pts, alpha=0.5):
        self.p = [Vector(p) for p in pts]; self.alpha = alpha; n = len(self.p) - 1
        self.cache = [self.point(i / 2000) for i in range(2001)]; L = [0.0]
        for a, b in zip(self.cache, self.cache[1:]): L.append(L[-1] + (b - a).length)
        self.len = L
    def point(self, t):
        p = self.p; n = len(p) - 1; f = n * t; i = min(int(math.floor(f)), n - 1); w = f - i
        p1, p2 = p[i], p[i + 1]; p0 = p[i - 1] if i > 0 else p1 + (p1 - p2); p3 = p[i + 2] if i + 2 <= n else p2 + (p2 - p1)
        def knot(a, b): return max((b - a).length ** self.alpha, 1e-4)
        t0, t1, t2, t3 = 0.0, knot(p0, p1), 0, 0; t1 = knot(p0, p1); t2 = t1 + knot(p1, p2); t3 = t2 + knot(p2, p3)
        tt = t1 + (t2 - t1) * w
        def lerp(a, b, ta, tb): return a + (b - a) * ((tt - ta) / (tb - ta))
        A1 = lerp(p0, p1, t0, t1); A2 = lerp(p1, p2, t1, t2); A3 = lerp(p2, p3, t2, t3)
        B1 = lerp(A1, A2, t0, t2); B2 = lerp(A2, A3, t1, t3)
        return lerp(B1, B2, t1, t2)
    def at(self, u):  # getPointAt
        u = min(1.0, max(0.0, u)); tgt = u * self.len[-1]; lo, hi = 0, len(self.len) - 1
        while lo < hi:
            mid = (lo + hi) // 2
            if self.len[mid] < tgt: lo = mid + 1
            else: hi = mid
        i = lo
        if i == 0: return self.cache[0].copy()
        seg = self.len[i] - self.len[i - 1]; f = (tgt - self.len[i - 1]) / seg if seg > 0 else 0
        return self.cache[i - 1].lerp(self.cache[i], f)

def tube3(centres, radii, radial, cap=False):
    """A round tube through three-space centres (parallel-transport rings). Returns (verts, faces)."""
    verts, faces = [], []; n = len(centres)
    tg0 = (centres[1] - centres[0]).normalized(); ref = Vector((0, 0, 1)) if abs(tg0.z) < 0.9 else Vector((1, 0, 0)); nrm = tg0.cross(ref).normalized()
    for i, c in enumerate(centres):
        tg = ((centres[min(n - 1, i + 1)] - centres[max(0, i - 1)])).normalized()
        nrm = (nrm - tg * nrm.dot(tg)).normalized(); bn = tg.cross(nrm)
        r = radii[i] if isinstance(radii, list) else radii
        for k in range(radial):
            a = 2 * math.pi * k / radial; verts.append(c + (nrm * math.cos(a) + bn * math.sin(a)) * r)
    for i in range(n - 1):
        for k in range(radial):
            a = i * radial + k; b = i * radial + (k + 1) % radial; faces.append((a, b, b + radial, a + radial))
    return verts, faces

def mesh3(verts, faces, name='m'):  # three-space verts -> a Blender-frame mesh
    me = _mesh(name, [tuple(C3 @ Vector(v)) for v in verts], faces); return me

def ico(): # THREE.IcosahedronGeometry(1, 0): 12 verts, 20 faces
    t = (1 + 5 ** 0.5) / 2; v = [(-1, t, 0), (1, t, 0), (-1, -t, 0), (1, -t, 0), (0, -1, t), (0, 1, t), (0, -1, -t), (0, 1, -t), (t, 0, -1), (t, 0, 1), (-t, 0, -1), (-t, 0, 1)]
    v = [Vector(p).normalized() for p in v]
    f = [(0, 11, 5), (0, 5, 1), (0, 1, 7), (0, 7, 10), (0, 10, 11), (1, 5, 9), (5, 11, 4), (11, 10, 2), (10, 7, 6), (7, 1, 8), (3, 9, 4), (3, 4, 2),
         (3, 2, 6), (3, 6, 8), (3, 8, 9), (4, 9, 5), (2, 4, 11), (6, 2, 10), (8, 6, 7), (9, 8, 1)]
    return v, f

# ---- the pine (kit.js pine()): a bending trunk with bark, level branches, pads of needles (dark below, lit above)
def pine(P, h=9.0, lean=0.15, seed=3, lite=False, **_):
    rnd = RND(seed); tp = []
    for i in range(7):
        u = i / 6; tp.append(Vector((math.sin(lean) * h * u * u * 1.4 + (rnd() - 0.5) * 0.12 * h * u, h * 0.82 * u, (rnd() - 0.5) * 0.1 * h * u)))
    tc = CatmullRom(tp); cs = [tc.at(i / 16) for i in range(17)]
    radii = []; Y = h * 0.82
    for c in cs: yy = c.y / Y; radii.append(0.06 * h * (1 - 0.55 * yy))  # kit.js tapers each ring by 1 - 0.55 * (y / trunk height)
    v, f = tube3(cs, radii, 6); P.add(mesh3(v, f, 'trunk'), 'bark')
    pads = []; nb = 5 + int(math.floor(rnd() * 2)); bv, bf = [], []
    for b in range(nb):
        u = 0.45 + 0.55 * b / (nb - 1); o = tc.at(min(1, u))
        ang = (1 if b % 2 else -1) * (0.6 + 0.9 * rnd()) + (rnd() - 0.5); ln = h * (0.42 - 0.25 * (u - 0.45))
        d = Vector((math.cos(ang), 0.15 + 0.2 * rnd(), math.sin(ang) * 0.6)).normalized(); e = o + d * ln; mid = o.lerp(e, 0.5) + Vector((0, -0.05 * h, 0))
        pts = [(o * (1 - t) ** 2 + mid * 2 * (1 - t) * t + e * t * t) for t in [k / 6 for k in range(7)]]
        v, f = tube3(pts, 0.018 * h, 5); off = len(bv); bv += v; bf += [tuple(i + off for i in q) for q in f]; pads.append((e, ln * 0.5))
    P.add(mesh3(bv, bf, 'branches'), 'bark')
    pads.append((tc.at(1) + Vector((0, 0.04 * h, 0)), h * 0.2))
    NT = 20 if lite else 60; iv, ifc = ico(); dv, df, lv, lf = [], [], [], []
    for c, rad in pads:
        for i in range(NT):
            a = rnd() * 6.283; rr = math.sqrt(rnd()) * rad; s = h * (0.026 + 0.02 * rnd())
            q = Euler((rnd(), rnd() * 6, rnd()), 'ZYX').to_matrix()  # three's XYZ euler = Rx Ry Rz = Blender's ZYX
            p = Vector((c.x + math.cos(a) * rr, c.y + (rnd() - 0.5) * 0.03 * h - 0.025 * h * (rr / rad), c.z + math.sin(a) * rr * 0.75))
            for sc, up, vv, ff in (((s * 1.4, s * 0.4, s), 0, dv, df), ((s * 1.2, s * 0.3, s * 0.9), 0.018 * h, lv, lf)):
                off = len(vv); vv += [q @ Vector((x * sc[0], y * sc[1], z * sc[2])) + p + Vector((0, up, 0)) for x, y, z in iv]; ff += [tuple(k + off for k in t) for t in ifc]
    for vv, ff, mname, nm in ((dv, df, 'ndD', 'needlesD'), (lv, lf, 'ndL', 'needlesL')):
        me = mesh3(vv, ff, nm); P.add(me, mname)

# ---- the banner (kit.js banner()): the trigram of Heaven, three unbroken lines, on a pole
def banner(P, h=3.2, w=0.8, col='#8a2a1f', **_):
    cyl(P, 0.05, 0.06, h + 1.4, 'wood', 0, (h + 1.4) / 2, 0, 6)
    verts, faces, uvs = [], [], []
    for j in range(9):
        y = -h / 2 + h * j / 8
        for i in range(2): verts.append((-w / 2 + w * i, y, 0.08 * math.sin(y * 1.6)))
    for j in range(8): faces.append((2 * j, 2 * j + 1, 2 * j + 3, 2 * j + 2))
    me = mesh3(verts, faces, 'cloth'); uv = me.uv_layers.new(name='UVMap')
    for pi, f in enumerate(faces):
        for k, vi in enumerate(f): uv.data[pi * 4 + k].uv = (vi % 2, (vi // 2) / 8)
    o = P.add(me, 'banner', (w / 2 + 0.06, h / 2 + 1.2, 0))

# ---- the crag (crag.js cragRock()): a ring of ~5 m pillars stepping out in ledges of 7.5 m, warm stone facets shaded by
# their turn toward the court, pines and bushes rooted in the ledges. Local frame: the summit's axis at the origin.
# What changes from the live crag: no heightAt, so the face ends at `bot` (m) instead of under the ground; a flat cap
# closes the top where the live crag carries the crown halls. top/bot are heights in crag.js's metres (live crag: 90.4 to 18).
N_TH = 58
def cragNoise(th): return 0.5 * math.sin(th * 3 + 0.7) + 0.3 * math.sin(th * 7 + 2.1) + 0.2 * math.sin(th * 13 + 4.4)
def rimAt(th, rim=38): return rim + cragNoise(th) * 7
def pillar(th): u = ((th / (math.pi * 2)) % 1 + 1) % 1; return int(math.floor(u * N_TH))
def cliffR(th, y, rim=38):
    k = pillar(th); slope = 3.2 + 1.6 * cragNoise(th * 3 + 1); ledge = int(math.floor((90 - y) / 7.5)); lean = (hash_(k * 3.1) - 0.5) * 0.06
    out = 1.4 + hash_(k) * 3.6 + hash_(k * 7 + ledge * 13) * 1.1 + ledge * 0.35
    return rimAt(th, rim) + max(0, 90 - y) / slope + out + (90 - y) * lean

def crag(P, rim=38, top=90.4, bot=40.0, face=(0.0, 1.0), trees=True, **_):
    # the piece stands with its foot (bot) on the ground, so heights below are crag.js's, minus bot
    NT = N_TH * 4; levels = []; y = 90.4
    while y > max(bot, 18): 
        if y <= top + 1e-9: levels.append(y)
        y -= 1.25
    NY = len(levels); tones = [hexlin(h) for h in ('#ddd1bb', '#d1c5ae', '#c3b8a3', '#b5ab98')]; shade = hexlin('#a7a8ad'); fx, fz = face; fl = math.hypot(fx, fz)
    def Vt(j, i):
        th = i / NT * math.pi * 2; yy = levels[j]; r = rimAt(th, rim) - 3 if j == 0 else cliffR(th, yy, rim)
        return (math.cos(th) * r, yy, math.sin(th) * r)
    grid = [[Vt(j, i) for i in range(NT + 1)] for j in range(NY)]; verts, faces, cols = [], [], []
    for i in range(NT):
        k = pillar((i + 0.5) / NT * math.pi * 2)
        for j in range(NY - 1):
            a, b, d, e = grid[j][i], grid[j][i + 1], grid[j + 1][i], grid[j + 1][i + 1]
            ledge = int(math.floor((90 - levels[j]) / 7.5)); c = list(tones[int(math.floor(hash_(k * 5 + ledge * 3) * 4))])
            if pillar(i / NT * math.pi * 2) != pillar((i + 1) / NT * math.pi * 2): c = [v * 0.78 for v in c]
            if j == 0 and top >= 90.4: c = hexlin('#a9a79f')
            streak = 0.82 if hash_(i * 1.7) > 0.86 else 1; c = [v * streak * (1 - max(0, (8 - (levels[j] - 30)) * 0.02 if levels[j] - 30 < 8 else 0)) for v in c]
            for p, q, r in ((a, d, b), (b, d, e)):
                pv, qv, rv = Vector(p), Vector(q), Vector(r); n = (qv - pv).cross(rv - pv); o = pv + qv + rv
                if n.x * o.x + n.z * o.z < 0: q, r = r, q; qv, rv = rv, qv; n = (qv - pv).cross(rv - pv)
                n.normalize(); fv = (n.x * fx + n.z * fz) / fl; cc = list(c)
                if fv < 0: t = min(0.3, -fv * 0.4); cc = [x + (s - x) * t for x, s in zip(cc, shade)]
                else: cc = [x * (1 + fv * 0.14) for x in cc]
                if n.y > 0.5: cc = [x * 1.08 for x in cc]
                off = len(verts); verts += [p, q, r]; faces.append((off, off + 1, off + 2)); cols.append(cc)
    ring = [grid[0][i] for i in range(NT)]; cv = len(verts); verts += ring + [(0, grid[0][0][1], 0)]  # the cap
    for i in range(NT): faces.append((cv + NT, cv + (i + 1) % NT, cv + i)); cols.append(hexlin('#a9a79f'))
    verts = [(x, y - bot, z) for x, y, z in verts]
    me = mesh3(verts, faces, 'cragRock'); ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    for pi, f in enumerate(me.polygons):
        for li in f.loop_indices: ca.data[li].color = (*cols[pi], 1)
    P.add(me, 'rock')
    if not trees: return
    pv, pf, bv, bfc = [], [], [], []; npn, nbn = 0, 0; iv, ifc = ico()
    for n in range(400):
        if not (npn < 90 or nbn < 140): break
        th = hash_(n * 3.3) * math.pi * 2; ledge = 1 + int(math.floor(hash_(n * 5.9) * 6)); yy = 90 - ledge * 7.5 + 0.2
        if yy > top or yy < bot: continue
        r = cliffR(th, yy + 0.6, rim) - 0.6; x, z = math.cos(th) * r, math.sin(th) * r; s = 0.8 + hash_(n * 2.2) * 1.2
        if hash_(n * 9.1) < 0.45 and npn < 90:  # cone pine: radius 1, height 2.6, base on the ledge, 7 sides
            off = len(pv); sc = (s * 1.1, s * 1.5, s * 1.1); pv += [Vector((x + math.cos(2 * math.pi * k / 7) * sc[0], yy, z + math.sin(2 * math.pi * k / 7) * sc[2])) for k in range(7)] + [Vector((x, yy + 2.6 * sc[1], z))]
            pf += [(off + k, off + 7, off + (k + 1) % 7) for k in range(7)]; npn += 1
            pv[off:] = [Vector((p.x, p.y - bot, p.z)) for p in pv[off:]]
        elif nbn < 140:
            off = len(bv); sc = (s * 1.3, s * 0.7, s * 1.3); bv += [Vector((x + vx * sc[0], yy + 0.3 + vy * sc[1], z + vz * sc[2])) for vx, vy, vz in iv]; bfc += [tuple(k + off for k in t) for t in ifc]; nbn += 1
            bv[off:] = [Vector((p.x, p.y - bot, p.z)) for p in bv[off:]]
    if pv: P.add(mesh3(pv, pf, 'cragPines'), 'pineC')
    if bv: P.add(mesh3(bv, bfc, 'cragBushes'), 'bush')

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
    if '--phone' in argv and card.get('phone'):  # a 390 x 844 frame at a 1.6 m eye, 26 mm on a 36 mm sensor; the silhouette box is measured from alpha
        import numpy as np
        ph = card['phone']; g.hide_render = True
        pcam = bpy.data.objects.new('phone', bpy.data.cameras.new('phone')); pcam.data.lens = 26; pcam.data.sensor_fit = 'HORIZONTAL'; pcam.data.sensor_width = 36
        pcam.location = B(ph.get('x', 0), 1.6, ph['dist'] + ph.get('d', 0) / 2); sc.collection.objects.link(pcam)
        pl = Vector(B(0, ph.get('look_h', 2.0), 0)); pcam.rotation_euler = (pl - pcam.location).to_track_quat('-Z', 'Y').to_euler()
        keep = (sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.image_settings.color_mode, sc.render.filepath)
        sc.camera = pcam; sc.render.resolution_x, sc.render.resolution_y = 390, 844; sc.render.film_transparent = True; sc.render.image_settings.color_mode = 'RGBA'
        sc.render.filepath = os.path.join(out, f'{name}-phone.png'); bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(sc.render.filepath); a = np.array(im.pixels[:]).reshape(844, 390, 4)[:, :, 3] > 0.5  # rows run bottom to top
        ys, xs_ = np.where(a); rgba = np.array(im.pixels[:]).reshape(844, 390, 4); top = int(ys.max() - 0.4 * (ys.max() - ys.min()))  # rows run bottom to top: the roof is the top 40 percent
        enc = lambda arr: [round(float(v) * 255, 1) for v in (np.where(arr <= 0.0031308, arr * 12.92, 1.055 * np.power(np.clip(arr, 1e-6, 1), 1 / 2.4) - 0.055))]
        report['phone'] = {'mean_rgb': enc(rgba[:, :, :3][a].mean(axis=0)), 'roof_rgb': enc(rgba[:, :, :3][a & (np.arange(844)[:, None] >= top)].mean(axis=0)), 'frame': [390, 844], 'bbox': [int(xs_.min()), int(844 - 1 - ys.max()), int(xs_.max()), int(844 - 1 - ys.min())], 'dist_m': ph['dist']}
        bpy.data.images.remove(im); sc.camera, sc.render.resolution_x, sc.render.resolution_y, sc.render.film_transparent, sc.render.image_settings.color_mode, sc.render.filepath = keep
        g.hide_render = False
    # count and check what was built
    tris, parts, lo, hi = 0, 0, Vector((1e9,) * 3), Vector((-1e9,) * 3)
    dg = bpy.context.evaluated_depsgraph_get()
    for o in sc.objects:
        if o.type != 'MESH' or o.name == 'ground': continue
        parts += 1; me = o.evaluated_get(dg).to_mesh(); me.calc_loop_triangles(); tris += len(me.loop_triangles)
        for v in me.vertices: p = o.matrix_world @ v.co; lo = Vector(map(min, lo, p)); hi = Vector(map(max, hi, p))
        o.evaluated_get(dg).to_mesh_clear()
    pc0 = card['pieces'][0]
    if pc0.get('doors'):  # round 6 walk-in measures: what stands inside the room box, and whether each door is a clear gap
        Wd, Dd, Ht = pc0['w'] + 1, pc0['d'] + 1, pc0['ph'] + 0.06; inside = 0; clear = []
        gaps = [(dd, 0) for dd in pc0['doors']]; hits = {i: 0 for i in range(len(gaps))}
        for o in sc.objects:
            if o.type != 'MESH' or o.name == 'ground': continue
            for v in o.data.vertices:
                p = o.matrix_world @ v.co; x, y, z = p.x, p.y, p.z
                if abs(x) < Wd / 2 - 0.02 and abs(y) < Dd / 2 - 0.02 and 0.15 < z < Ht - 0.35: inside += 1
                for i, (dd, _) in enumerate(gaps):
                    dlo, dhi = dd['c'] - dd['w'] / 2 + 0.1, dd['c'] + dd['w'] / 2 - 0.1
                    if dd['side'] == 'S' and dlo < x < dhi and -Dd / 2 - 1.0 < y < -Dd / 2 + 0.25 and 0.1 < z < dd['h'] - 0.05: hits[i] += 1
                    if dd['side'] in ('E', 'W') and dlo < -y < dhi and abs(x) > Wd / 2 - 0.25 and abs(x) < Wd / 2 + 1.0 and (x > 0) == (dd['side'] == 'E') and 0.1 < z < dd['h'] - 0.05: hits[i] += 1
        report['walk'] = {'inside_vertices': inside, 'door_hits': list(hits.values()), 'doors': pc0['doors'], 'Ht': Ht}
    report.update({'triangles': tris, 'parts': parts, 'bounds_m': [round(v, 2) for v in (hi - lo)],
                   'png': f'{name}.png', 'glb': f'{name}.glb'})
    g.select_set(False); bpy.data.objects.remove(g)
    bpy.ops.export_scene.gltf(filepath=os.path.join(out, f'{name}.glb'), export_format='GLB', export_lights=False, export_cameras=False)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, f'{name}.blend'))
    json.dump(report, open(os.path.join(out, 'report.json' if len(card['pieces']) < 2 else f'{name}-report.json'), 'w'), indent=1)
    print('SECT_GRAMMAR', json.dumps({k: report[k] for k in ('triangles', 'parts', 'bounds_m')}))

main()
