"""Edge-stretch scan: for every clip, sample frames, evaluate skinned mesh, compare edge lengths to rest.
usage: blender -b -P stretch_scan.py -- in.glb out.json [step]"""
import bpy,sys,json,numpy as np
from collections import defaultdict
a=sys.argv[sys.argv.index('--')+1:]
src,outp=a[0],a[1]; step=int(a[2]) if len(a)>2 else 3
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]
meshes=[o for o in bpy.data.objects if o.type=='MESH']
# rest edges
def edges(o):
    me=o.data; return np.array([(e.vertices[0],e.vertices[1]) for e in me.edges])
E={o.name:edges(o) for o in meshes}
def pos(o,dg):
    ev=o.evaluated_get(dg); me=ev.to_mesh()
    P=np.array([ (o.matrix_world@v.co)[:] for v in me.vertices]); ev.to_mesh_clear(); return P
# rest = no animation
arm.animation_data_clear() if False else None
actions=list(bpy.data.actions); print('ACTIONS',[(x.name,tuple(x.frame_range)) for x in actions])
arm.animation_data.action=None
for pb in arm.pose.bones: pb.location=(0,0,0);pb.rotation_quaternion=(1,0,0,0);pb.rotation_euler=(0,0,0);pb.scale=(1,1,1)
bpy.context.view_layer.update(); dg=bpy.context.evaluated_depsgraph_get()
rest={o.name:pos(o,dg) for o in meshes}
def elen(P,e): return np.linalg.norm(P[e[:,0]]-P[e[:,1]],axis=1)
rl={n:elen(rest[n],E[n]) for n in rest}
res={}
for act in actions:
    arm.animation_data.action=act
    f0,f1=[int(x) for x in act.frame_range]
    worst={}
    for f in range(f0,f1+1,step):
        bpy.context.scene.frame_set(f); dg=bpy.context.evaluated_depsgraph_get()
        for o in meshes:
            P=pos(o,dg); l=elen(P,E[o.name]); r=l/np.maximum(rl[o.name],1e-6)
            # per-vertex worst incident ratio
            vr=defaultdict(float)
            for (u,v),x in zip(E[o.name],r):
                vr[u]=max(vr[u],x);vr[v]=max(vr[v],x)
            top=sorted(vr.items(),key=lambda t:-t[1])[:5]
            w=worst.setdefault(o.name,{'max':0})
            if r.max()>w['max']: w.update(max=float(r.max()),frame=f,top=[(int(i),round(float(x),2)) for i,x in top],p99=float(np.percentile(r,99)))
    res[act.name]=dict(range=[f0,f1],worst=worst)
json.dump(res,open(outp,'w'),indent=1)
for k,v in res.items():
    print('CLIP',k,v['range'])
    for n,w in sorted(v['worst'].items(),key=lambda t:-t[1]['max'])[:6]: print('  ',n,round(w['max'],2),'f',w['frame'],w['top'][:3])
