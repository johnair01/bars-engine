import bpy, math
from mathutils import Vector
def bounds(objs):
    dg = bpy.context.evaluated_depsgraph_get(); lo = Vector((1e9,)*3); hi = Vector((-1e9,)*3)
    for ob in objs:
        if ob.type != 'MESH': continue
        ev = ob.evaluated_get(dg); me = ev.to_mesh()
        for v in me.vertices:
            w = ev.matrix_world @ v.co
            for i in range(3): lo[i] = min(lo[i], w[i]); hi[i] = max(hi[i], w[i])
        ev.to_mesh_clear()
    return lo, hi
def setup_render(res=800, samples=40):
    sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = samples
    sc.cycles.use_denoising = False
    sc.render.resolution_x = sc.render.resolution_y = res; sc.render.image_settings.file_format = 'PNG'
    w = bpy.data.worlds.new("W"); sc.world = w; w.use_nodes = True
    bg = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); bg.inputs[0].default_value = (0.55, 0.57, 0.6, 1); bg.inputs[1].default_value = 1.0
    sun = bpy.data.objects.new("Sun", bpy.data.lights.new("Sun", 'SUN')); sun.data.energy = 3.0; sun.rotation_euler = (math.radians(50), 0, math.radians(35)); sc.collection.objects.link(sun)
    cam = bpy.data.objects.new("Cam", bpy.data.cameras.new("Cam")); sc.collection.objects.link(cam); sc.camera = cam; cam.data.lens = 60
    return cam
def shoot(cam, center, radius, outdir, tag, views):
    files = []
    for name, az, el in views:
        a, e = math.radians(az), math.radians(el); d = radius * 3.2
        cam.location = center + Vector((d*math.cos(e)*math.sin(a), -d*math.cos(e)*math.cos(a), d*math.sin(e)))
        cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
        cam.data.clip_start = d/100; cam.data.clip_end = d*10
        f = f"{outdir}/{tag}-{name}.png"; bpy.context.scene.render.filepath = f; bpy.ops.render.render(write_still=True); files.append(f)
    return files
VIEWS = [("front", 0, 10), ("right", 90, 10), ("back", 180, 10), ("left", 270, 10), ("top", 0, 80), ("three-quarter", 40, 30)]
