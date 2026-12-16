import bpy, json, math, hashlib
from mathutils import Vector
OUT = "/home/claude/handhold-job/out/p6"
def snap(arm_name):
    bpy.context.scene.frame_set(1); bpy.context.view_layer.update()
    arm = bpy.data.objects[arm_name]
    names = ["R_Hand"] + [f"R_{f}{j}" for f in ("Thumb", "Index", "Mid", "Ring", "Pinky") for j in (1, 2, 3)]
    rot = {n: (arm.matrix_world @ arm.pose.bones[n].matrix).to_quaternion() for n in names}
    pos = {n: arm.matrix_world @ arm.pose.bones[n].head for n in names}
    mesh = next(o for o in bpy.data.objects if o.type == 'MESH' and abs(o.dimensions.z - 0.34) < 0.01 and abs(o.dimensions.x - 0.032) < 0.002)
    return rot, pos, mesh.matrix_world.copy(), (pos["R_Mid1"] - pos["R_Hand"]).length
bpy.ops.wm.open_mainfile(filepath="/home/claude/handhold-job/out/p2/p2-sect-woman-b-handhold-stick.blend")
r0, p0, s0, hl = snap("SectWomanB_Armature")
glb = OUT + "/sect-woman-b-handhold-stick-native.glb"
res = bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', export_animations=True, export_force_sampling=True, export_apply=False, export_yup=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
r1, p1, s1, _ = snap(arm.name)
ang = {n: round(math.degrees(r0[n].rotation_difference(r1[n]).angle), 4) for n in r0}
angw = {n: min(a, 360 - a) for n, a in ang.items()}
pe = max((p0[n] - p1[n]).length for n in p0) / hl
se = (s0.translation - s1.translation).length / hl
sa = math.degrees(s0.to_quaternion().rotation_difference(s1.to_quaternion()).angle); sa = min(sa, 360 - sa)
out = {"export": list(res), "glb_bytes": __import__('os').path.getsize(glb), "glb_sha256": hashlib.sha256(open(glb, 'rb').read()).hexdigest(),
       "actions_after_reimport": [a.name for a in bpy.data.actions],
       "max_bone_rotation_error_deg": max(angw.values()), "max_bone_position_error_over_hand_length": round(pe, 6),
       "stick_position_error_over_hand_length": round(se, 6), "stick_rotation_error_deg": round(sa, 4)}
json.dump(dict(out, per_bone_deg=angw), open(OUT + "/p6-roundtrip.json", "w"), indent=1); print("@@JSON@@" + json.dumps(out))
