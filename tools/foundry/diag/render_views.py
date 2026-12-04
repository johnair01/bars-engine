"""Repeatable baseline renders. Same cameras/lighting/framing for every model.
usage: blender -b -P render_views.py -- model.glb outdir tag clip:frame[,clip:frame...] [views=full,head,collar]
clip 'rest' = no action. Close-up cameras track the Head / Spine02 bone so poses stay framed."""
import bpy,sys,os,math
from mathutils import Vector
a=sys.argv[sys.argv.index('--')+1:]
src,out,tag,poses=a[0],a[1],a[2],a[3].split(',')
views=(a[4] if len(a)>4 else 'full,head,collar').split(',')
os.makedirs(out,exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
sc=bpy.context.scene
sc.render.engine='BLENDER_WORKBENCH'
sh=sc.display.shading; sh.light='STUDIO'; sh.color_type='TEXTURE'; sh.show_shadows=False; sh.show_cavity=False
sc.display.render_aa='8'
sc.view_settings.view_transform='Standard'
sc.world=bpy.data.worlds.new('w'); sc.world.color=(0.62,0.64,0.68)
sc.render.film_transparent=False
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
cam_d=bpy.data.cameras.new('c'); cam=bpy.data.objects.new('c',cam_d); sc.collection.objects.link(cam); sc.camera=cam
def bonepos(n):
    pb=arm.pose.bones[n]; return arm.matrix_world@pb.head
def aim(cam,tgt,direction,dist,ortho=None,lens=None):
    cam.location=tgt+direction.normalized()*dist
    d=(tgt-cam.location).normalized(); cam.rotation_euler=d.to_track_quat('-Z','Y').to_euler()
    if ortho: cam.data.type='ORTHO'; cam.data.ortho_scale=ortho
    else: cam.data.type='PERSP'; cam.data.lens=lens or 85
V={ # name: (offset-from-target dir, kind)
 'front':Vector((0,-1,0)),'back':Vector((0,1,0)),'side':Vector((1,0,0)),'q34':Vector((-0.7,-0.7,0.25))}
def shot(name,tgt,dirv,ortho=None,dist=6,lens=None,res=(640,640)):
    sc.render.resolution_x,sc.render.resolution_y=res
    aim(cam,tgt,dirv,dist,ortho,lens)
    sc.render.filepath=os.path.join(out,f'{tag}_{name}.png'); bpy.ops.render.render(write_still=True)
acts={x.name:x for x in bpy.data.actions}
for p in poses:
    clip,fr=(p.split(':')+['0'])[:2]; fr=int(fr)
    if clip=='rest':
        arm.animation_data.action=None
        for pb in arm.pose.bones: pb.location=(0,0,0);pb.rotation_quaternion=(1,0,0,0);pb.scale=(1,1,1)
    else: arm.animation_data.action=acts[clip]; sc.frame_set(fr)
    bpy.context.view_layer.update()
    h=bonepos('Head'); c=bonepos('Spine02'); root=bonepos('Hip')
    pn=f'{clip}{fr}'
    if 'full' in views:
        tg=Vector((root.x,root.y,0.5)); 
        for v in ('front','side','back','q34'): shot(f'{pn}_full_{v}',tg,V[v],ortho=1.35 if clip!='climb' else 1.8,res=(480,640))
    if 'head' in views:
        tg=h+Vector((0,0,0.06))
        for v in ('front','q34','side'): shot(f'{pn}_head_{v}',tg,V[v],ortho=0.34)
        # wide shot that includes the world origin where the stray vertices sit
        shot(f'{pn}_headwide_front',Vector((root.x/2,0,0.5)),V['front'],ortho=2.2,res=(480,640))
    if 'collar' in views:
        tg=h+(c-h)*0.55+Vector((0,0,0.0))
        for v in ('front','q34','side'): shot(f'{pn}_collar_{v}',tg,V[v],ortho=0.30)
    if 'collartight' in views:
        tg=h+(c-h)*0.5
        for v in ('front','q34'): shot(f'{pn}_collartight_{v}',tg,V[v],ortho=0.17)
print('DONE')
