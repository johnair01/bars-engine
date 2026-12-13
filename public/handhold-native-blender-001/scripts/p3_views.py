import bpy, sys, json, math, time
from mathutils import Vector, Matrix
sys.path.insert(0, "/home/claude/handhold-job/scripts"); import common
blend, armname, frame, tag, mapping, stick_scale = sys.argv[-6], sys.argv[-5], int(sys.argv[-4]), sys.argv[-3], sys.argv[-2], float(sys.argv[-1])
OUT = "/home/claude/handhold-job/out/p3"
M = {"handhold": dict(W="Wrist", I="Index1", M="Middle1", P="Pinky1", tips=["Thumb3", "Index3", "Middle3", "Ring3", "Pinky3"]),
     "tripo": dict(W="R_Hand", I="R_Index1", M="R_Mid1", P="R_Pinky1", tips=["R_Thumb3", "R_Index3", "R_Mid3", "R_Ring3", "R_Pinky3"])}[mapping]
bpy.ops.wm.open_mainfile(filepath=blend)
sc = bpy.context.scene; sc.frame_set(frame)
arm = bpy.data.objects[armname]
for o in bpy.data.objects:
    if o.type == 'MESH' and not o.parent and o.name.startswith("Icosphere"): o.hide_render = True
stick = bpy.data.objects.get("Stick")
if stick and stick_scale != 1.0:
    mw = stick.matrix_world.copy(); loc, rot, sca = mw.decompose()
    stick.matrix_world = Matrix.LocRotScale(loc, rot, sca * stick_scale)
bpy.context.view_layer.update()
H = lambda n: arm.matrix_world @ arm.pose.bones[n].head
w, i, m, p = H(M["W"]), H(M["I"]), H(M["M"]), H(M["P"])
x = (p - i).normalized(); y = (m - w); y = (y - x * y.dot(x)).normalized(); z = x.cross(y).normalized()
center = (w + m) / 2 * 0.4 + sum((H(t) for t in M["tips"]), Vector()) / 5 * 0.6
size = (m - w).length
cam = common.setup_render(700, 48)
views = {"palm": z, "back": -z, "thumb-side": -x, "pinky-side": x, "fingertips": y, "three-quarter": (z * 0.6 - x * 0.6 + y * 0.5).normalized()}
files = []
for name, d in views.items():
    dist = size * 4.2
    cam.location = center + d * dist; cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    up_hint = y if name not in ("fingertips",) else z
    cam.data.clip_start = max(dist - size * 2.0, 1e-4); cam.data.clip_end = dist + size * 3
    sc.render.filepath = f"{OUT}/{tag}-{name}.png"; bpy.ops.render.render(write_still=True); files.append(sc.render.filepath)
rep = {"tag": tag, "frame": frame, "palm_frame": {"x": list(map(lambda v: round(v, 4), x)), "y": list(map(lambda v: round(v, 4), y)), "z": list(map(lambda v: round(v, 4), z))},
       "wrist_to_mcp": round(size, 5), "stick_scale_applied": stick_scale,
       "stick_dims_world": [round(v, 5) for v in stick.dimensions] if stick else None}
if stick:
    mesh = [c for c in stick.children_recursive if c.type == 'MESH'][0]
    rep["stick_world_scale"] = [round(v, 4) for v in mesh.matrix_world.to_scale()]
    rep["stick_diameter_world"] = round(0.032 * mesh.matrix_world.to_scale()[0], 5)
# full figure for the target only
if mapping == "tripo":
    body = [o for o in bpy.data.objects if o.type == 'MESH']
    lo, hi = common.bounds(body); c = (lo + hi) / 2; r = (hi - lo).length / 2
    cam.data.clip_start = 0.01; cam.data.clip_end = 100
    files += common.shoot(cam, c, r * 0.75, OUT, tag + "-figure", [("front", 270, 5), ("three-quarter", 300, 15)])
    rep["figure_height_file_units"] = round(hi.z - lo.z, 4)
rep["renders"] = files
json.dump(rep, open(f"{OUT}/{tag}.json", "w"), indent=1); print("@@JSON@@" + json.dumps({k: v for k, v in rep.items() if k != "renders"}))
