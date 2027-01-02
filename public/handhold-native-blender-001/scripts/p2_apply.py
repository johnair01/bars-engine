import bpy, sys, json, time, hashlib, math
from mathutils import Vector, Matrix
sys.path.insert(0, "/home/claude/handhold-job/scripts"); import common
t0 = time.time(); IN = "/home/claude/handhold-job/in"; OUT = "/home/claude/handhold-job/out/p2"
REC = IN + "/zip/apply_sample_hand_holding_stick.py"
rep = {"blender": bpy.app.version_string, "recipe_sha256": hashlib.sha256(open(REC, 'rb').read()).hexdigest()}
bpy.ops.wm.read_factory_settings(use_empty=True)
# 1. target character
assert bpy.ops.import_scene.gltf(filepath=IN + "/sect-woman-b.decoded.glb") == {'FINISHED'}
target_objs = list(bpy.data.objects)
arm = next(o for o in target_objs if o.type == 'ARMATURE'); arm.name = "SectWomanB_Armature"
rep["target"] = {"armature": arm.name, "bones": len(arm.data.bones), "matrix_world_scale": [round(x, 5) for x in arm.matrix_world.to_scale()],
                 "rotation_modes": sorted({pb.rotation_mode for pb in arm.pose.bones})}
# 2. prop: the original export's Stick only
before = set(bpy.data.objects)
assert bpy.ops.import_scene.gltf(filepath=IN + "/sample-hand-holding-stick.glb") == {'FINISHED'}
new = [o for o in bpy.data.objects if o not in before]
stick = next(o for o in new if o.name.startswith("Stick") and o.parent is None)
keep = {stick} | set(stick.children_recursive)
for o in new:
    if o not in keep: bpy.data.objects.remove(o, do_unlink=True)
for a in list(bpy.data.actions):
    if a.users == 0 or a.name == "Grip": bpy.data.actions.remove(a)
if stick.animation_data: stick.animation_data_clear()
rep["prop"] = {"root": stick.name, "children": [c.name for c in stick.children_recursive],
               "world_before": [[round(x, 5) for x in r] for r in stick.matrix_world]}
# 3. explicit correspondence: Handhold name -> Sect Woman B bone
MAP = {"Wrist": "R_Hand"}
for f, t in (("Thumb", "Thumb"), ("Index", "Index"), ("Middle", "Mid"), ("Ring", "Ring"), ("Pinky", "Pinky")):
    for j in (1, 2, 3): MAP[f + str(j)] = "R_" + t + str(j)
missing = [t for t in MAP.values() if t not in arm.data.bones]; assert not missing, missing
rep["map"] = MAP
# 4. load the supplied script unchanged, minus its last line `apply()`, and rename the pose's bones by the table
src = open(REC).read(); tail = "\n\napply()\n"
assert src.endswith(tail) or src.rstrip().endswith("apply()"), "unexpected script ending"
body = src[: src.rstrip().rfind("apply()")]
ns = {"__name__": "handhold_recipe"}; exec(compile(body, REC, "exec"), ns)
P = ns["POSE"]; P["handBone"] = MAP[P["handBone"]]
for e in P["bones"]: e["name"] = MAP[e["name"]]
for e in P["restPoints"]: e["name"] = MAP[e["name"]]
for c in P.get("contacts") or []:
    for k in ("bone", "name"):
        if k in c and c[k] in MAP: c[k] = MAP[c[k]]
# 5. selection as the README says: armature active, prop selected
bpy.context.scene.frame_set(1)
for o in bpy.data.objects: o.select_set(False)
stick.select_set(True); arm.select_set(True); bpy.context.view_layer.objects.active = arm
import io, contextlib
buf = io.StringIO()
with contextlib.redirect_stdout(buf): ns["apply"]()
rep["script_stdout"] = buf.getvalue().strip().splitlines()
fit = ns["Fit"](arm); rep["fit"] = {"unit": round(fit.unit, 6), "rotation_wxyz": [round(x, 6) for x in fit.rotation]}
# residual of the rest-point fit, in metres of the target armature space
res = []
for e in P["restPoints"]:
    res.append((fit.point(e["position"]) - arm.data.bones[e["name"]].head_local).length)
rep["fit_residual_m"] = {"mean": round(sum(res) / len(res), 5), "max": round(max(res), 5)}
bpy.context.view_layer.update()
rep["prop"]["parent"] = [stick.parent.name if stick.parent else None, stick.parent_type, stick.parent_bone]
rep["prop"]["world_after"] = [[round(x, 5) for x in r] for r in stick.matrix_world]
rep["posed_bones"] = {n: [round(x, 5) for x in arm.pose.bones[n].rotation_quaternion] for n in list(MAP.values())[1:]}
bpy.ops.wm.save_as_mainfile(filepath=OUT + "/p2-sect-woman-b-handhold-stick.blend")
json.dump(rep, open(OUT + "/p2-report.json", "w"), indent=1)
print("@@JSON@@" + json.dumps({k: v for k, v in rep.items() if k not in ("posed_bones", "map")}))
print("@@SEC@@", round(time.time() - t0, 1))
