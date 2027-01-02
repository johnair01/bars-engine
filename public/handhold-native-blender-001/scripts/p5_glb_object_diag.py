import bpy, sys, json, re
from mathutils import Vector, Quaternion, Matrix
src = open("/home/claude/handhold-job/in/zip/apply_sample_hand_holding_stick.py").read()
P = json.loads(re.search(r"POSE = json\.loads\(r'''(.*?)'''\)", src, re.S).group(1))
v = lambda p: Vector((p[0], -p[2], p[1])); q = lambda a: Quaternion((a[3], a[0], -a[2], a[1]))
bpy.ops.wm.open_mainfile(filepath="/home/claude/handhold-job/out/p1/p1-direct-import.blend")
st = bpy.data.objects["Stick"]; arm = bpy.data.objects["Hand"]
r = P["objectAtRest"]; st.matrix_world = arm.matrix_world @ Matrix.LocRotScale(v(r["position"]), q(r["quaternion"]), Vector((1, 1, 1)))
ih = P.get("objectInHandBone"); print("@@IH@@", json.dumps(ih))
bpy.ops.wm.save_as_mainfile(filepath="/home/claude/handhold-job/out/p5-original-hand-stick-at-objectAtRest.blend")
