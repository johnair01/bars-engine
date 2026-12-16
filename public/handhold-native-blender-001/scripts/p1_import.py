import bpy, sys, json, time
sys.path.insert(0, "/home/claude/handhold-job/scripts"); import common
t0 = time.time(); src, out = sys.argv[-2], sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
r = bpy.ops.import_scene.gltf(filepath=src)
sc = bpy.context.scene; rep = {"blender": bpy.app.version_string, "import": list(r), "objects": []}
for ob in bpy.data.objects:
    rep["objects"].append({"name": ob.name, "type": ob.type, "parent": ob.parent.name if ob.parent else None,
        "parent_bone": ob.parent_bone or None, "loc": [round(x, 4) for x in ob.matrix_world.translation], "scale": [round(x, 4) for x in ob.matrix_world.to_scale()],
        "verts": len(ob.data.vertices) if ob.type == 'MESH' else None, "bones": len(ob.data.bones) if ob.type == 'ARMATURE' else None})
arm = next(o for o in bpy.data.objects if o.type == 'ARMATURE')
rep["bones"] = [b.name for b in arm.data.bones]
rep["actions"] = [{"name": a.name, "range": [round(x, 2) for x in a.frame_range]} for a in bpy.data.actions]
ad = arm.animation_data; rep["active_action"] = ad.action.name if ad and ad.action else None
rep["frame"] = sc.frame_current; rep["fps"] = sc.render.fps
posed = [(pb.name, [round(x, 4) for x in pb.rotation_quaternion]) for pb in arm.pose.bones if abs(pb.rotation_quaternion.w) < 0.9999]
rep["pose_bones_off_rest_at_import"] = len(posed); rep["sample_pose"] = posed[:4]
helpers = [o for o in bpy.data.objects if o.type == 'MESH' and not o.parent and o.name.startswith("Icosphere")]
rep["importer_helpers_hidden"] = [o.name for o in helpers]
for o in helpers: o.hide_render = True
subj = [o for o in bpy.data.objects if o.type == 'MESH' and o not in helpers]
bpy.context.view_layer.update()
lo, hi = common.bounds(subj); c = (lo + hi) / 2; rad = (hi - lo).length / 2
rep["bounds"] = {"lo": [round(x, 4) for x in lo], "hi": [round(x, 4) for x in hi]}
cam = common.setup_render()
rep["renders"] = common.shoot(cam, c, rad, out, "p1-as-imported-f%d" % sc.frame_current, common.VIEWS)
for f in (0, 12, 24):
    sc.frame_set(f); rep["renders"] += common.shoot(cam, c, rad, out, "p1-grip-f%02d" % f, [v for v in common.VIEWS if v[0] in ("three-quarter", "right")])
sc.frame_set(24); l2, h2 = common.bounds(subj); rep["bounds_f24"] = {"lo": [round(x, 4) for x in l2], "hi": [round(x, 4) for x in h2]}
bpy.ops.wm.save_as_mainfile(filepath=out + "/p1-direct-import.blend")
rep["seconds"] = round(time.time() - t0, 1)
json.dump(rep, open(out + "/p1-report.json", "w"), indent=1); print("@@JSON@@" + json.dumps({k: v for k, v in rep.items() if k != "bones"}))
print("@@BONES@@", len(rep["bones"]), rep["bones"])
