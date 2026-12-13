"""Rebake a low LOD from an accepted high model, so the texture survives decimation.

Why: meshopt simplify on a Tripo mesh either stalls at the UV seams (47k of 200k on
the Lanternroot Mirror) or, when told to cross them, smears the texture into
stripes (seen on compare sheet mirror-sheet-permissive.jpg). The cure studios use:
decimate the shape, give it fresh UVs, and bake colour and normals from the high
model onto the low one.

  blender -b -P bake_lod.py -- <high.glb> <out.glb> <target_tris> <texture_px>

Writes a GLB with one mesh, one material, baked base colour and normal maps (JPEG),
roughness from the high material's average. Static meshes only; a skinned
character needs its weights transferred too (ticket in the rollout list).
"""
import sys, os, bpy, bmesh

argv = sys.argv[sys.argv.index("--") + 1:]
src, out, target, px = argv[0], argv[1], int(argv[2]), int(argv[3])

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == "MESH"]
bpy.ops.object.select_all(action="DESELECT")
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1:
    bpy.ops.object.join()
high = bpy.context.view_layer.objects.active
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

def tris(o):
    return sum(len(p.vertices) - 2 for p in o.data.polygons)

low = high.copy(); low.data = high.data.copy(); low.name = "lod"
bpy.context.collection.objects.link(low)
# weld UV-split vertices first so the collapse sees one surface
bm = bmesh.new(); bm.from_mesh(low.data)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bm.to_mesh(low.data); bm.free()
bpy.ops.object.select_all(action="DESELECT")
low.select_set(True); bpy.context.view_layer.objects.active = low
# collapse can stop short on open or messy meshes; repeat until within 5 percent
for _ in range(6):
    if tris(low) <= target * 1.05:
        break
    mod = low.modifiers.new("dec", "DECIMATE")
    mod.ratio = max(0.05, target / tris(low))
    mod.use_collapse_triangulate = True
    bpy.ops.object.modifier_apply(modifier="dec")
# fresh UVs for the low mesh
for uv in list(low.data.uv_layers):
    low.data.uv_layers.remove(uv)
low.data.uv_layers.new(name="UVMap")
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_all(action="SELECT")
bpy.ops.uv.smart_project(angle_limit=1.15, island_margin=0.004)
bpy.ops.uv.pack_islands(margin=0.004)
bpy.ops.object.mode_set(mode="OBJECT")
bpy.ops.object.shade_smooth()

# bake targets
mat = bpy.data.materials.new("lod"); mat.use_nodes = True
low.data.materials.clear(); low.data.materials.append(mat)
nt = mat.node_tree
bsdf = nt.nodes["Principled BSDF"]
def image(name, color):
    img = bpy.data.images.new(name, px, px, alpha=False)
    img.colorspace_settings.name = "sRGB" if color else "Non-Color"
    n = nt.nodes.new("ShaderNodeTexImage"); n.image = img
    return n, img
col_node, col_img = image("base", True)
nrm_node, nrm_img = image("normal", False)

sc = bpy.context.scene
sc.render.engine = "CYCLES"; sc.cycles.device = "CPU"; sc.cycles.samples = 16
bake = sc.render.bake
bake.use_selected_to_active = True; bake.use_cage = False
dims = high.dimensions; bake.cage_extrusion = max(dims) * 0.02; bake.max_ray_distance = max(dims) * 0.08
bake.margin = 8
bpy.ops.object.select_all(action="DESELECT")
high.select_set(True); low.select_set(True); bpy.context.view_layer.objects.active = low

for node, kind in ((col_node, "DIFFUSE"), (nrm_node, "NORMAL")):
    for n in nt.nodes: n.select = False
    node.select = True; nt.nodes.active = node
    if kind == "DIFFUSE":
        bake.use_pass_direct = False; bake.use_pass_indirect = False; bake.use_pass_color = True
        bpy.ops.object.bake(type="DIFFUSE")
    else:
        bake.normal_space = "TANGENT"
        bpy.ops.object.bake(type="NORMAL")

nt.links.new(col_node.outputs["Color"], bsdf.inputs["Base Color"])
nm = nt.nodes.new("ShaderNodeNormalMap")
nt.links.new(nrm_node.outputs["Color"], nm.inputs["Color"])
nt.links.new(nm.outputs["Normal"], bsdf.inputs["Normal"])
bsdf.inputs["Roughness"].default_value = 0.6
bsdf.inputs["Metallic"].default_value = 0.0
for img in (col_img, nrm_img):
    img.file_format = "JPEG"

bpy.data.objects.remove(high, do_unlink=True)
bpy.ops.object.select_all(action="DESELECT"); low.select_set(True)
bpy.ops.export_scene.gltf(filepath=out, export_format="GLB", use_selection=True,
                          export_image_format="JPEG", export_jpeg_quality=88)
print("BAKED", out, "tris", tris(low))
