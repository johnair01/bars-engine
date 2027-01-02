import bpy, sys, json, math
from mathutils import Vector, Matrix
blend, armname, frame, mapping, stick_scale = sys.argv[-5], sys.argv[-4], int(sys.argv[-3]), sys.argv[-2], float(sys.argv[-1])
P = "R_" if mapping == "tripo" else ""
F = [("Thumb", "Thumb"), ("Index", "Index"), ("Middle", "Mid" if mapping == "tripo" else "Middle"), ("Ring", "Ring"), ("Pinky", "Pinky")]
W = "R_Hand" if mapping == "tripo" else "Wrist"
bpy.ops.wm.open_mainfile(filepath=blend); bpy.context.scene.frame_set(frame)
arm = bpy.data.objects[armname]; stick = bpy.data.objects["Stick"]
if stick_scale != 1.0:
    loc, rot, sca = stick.matrix_world.decompose(); stick.matrix_world = Matrix.LocRotScale(loc, rot, sca * stick_scale)
bpy.context.view_layer.update()
mesh = [c for c in stick.children_recursive if c.type == 'MESH'][0]
mw = mesh.matrix_world; axis = (mw.to_3x3() @ Vector((0, 0, 1))).normalized(); c0 = mw.translation
radius = 0.016 * mw.to_scale()[0]; half = 0.17 * mw.to_scale()[2]
H = lambda n: arm.matrix_world @ arm.pose.bones[n].head
T = lambda n: arm.matrix_world @ arm.pose.bones[n].tail
def dist_axis(pt):
    v = pt - c0; along = v.dot(axis); return (v - axis * along).length, along
w = H(W); i1 = H(P + "Index1"); m1 = H(P + F[2][1] + "1"); p1 = H(P + "Pinky1")
x = (p1 - i1).normalized(); y = (m1 - w); y = (y - x * y.dot(x)).normalized(); z = x.cross(y)
deg = lambda a, b: round(math.degrees(math.acos(min(1, abs(a.dot(b))))), 1)
palm_c = (w + i1 + m1 + p1) / 4
rows = []; inside = 0
for f, t in F:
    for j in (1, 2, 3):
        n = P + t + str(j); a, b = H(n), T(n); mid = (a + b) / 2
        d, along = dist_axis(mid); gap = d - radius
        if gap < 0 and abs(along) <= half: inside += 1
        rows.append((n, round(gap * 1000 / (radius / 0.016 if mapping else 1), 2)))
pd, _ = dist_axis(palm_c)
handlen = (m1 - w).length
out = {"blend": blend.split('/')[-1], "frame": frame, "stick_scale": stick_scale,
       "stick_axis_vs_finger_direction_deg": deg(axis, y), "stick_axis_vs_palm_width_deg": deg(axis, x), "stick_axis_vs_palm_normal_deg": deg(axis, z),
       "palm_centre_to_stick_surface_over_wrist_to_mcp": round((pd - radius) / handlen, 3),
       "stick_diameter_over_palm_width": round(2 * radius / (p1 - i1).length, 3),
       "finger_segment_midpoints_inside_stick": inside, "of": 15,
       "segment_gap_over_wrist_to_mcp": {n: round(g / 1000 * (radius / 0.016 if mapping else 1) / handlen, 3) for n, g in rows}}
print("@@JSON@@" + json.dumps(out))
