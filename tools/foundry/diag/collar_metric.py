"""Collar structure metric: for the neckline vertex set (selected at rest by height/width), fit the best rigid
transform per frame (Kabsch) and report the residual: how far the collar bends away from moving as one piece.
usage: blender -b -P collar_metric.py -- model.glb out.json mesh zmin xmax [step]"""
import bpy,sys,json,numpy as np
a=sys.argv[sys.argv.index('--')+1:]
src,outp,mesh=a[0],a[1],a[2]; zmin,xmax=float(a[3]),float(a[4]); step=int(a[5]) if len(a)>5 else 2
bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.import_scene.gltf(filepath=src)
arm=[o for o in bpy.data.objects if o.type=='ARMATURE'][0]; o=bpy.data.objects[mesh]
arm.animation_data.action=None
for pb in arm.pose.bones: pb.location=(0,0,0);pb.rotation_quaternion=(1,0,0,0);pb.scale=(1,1,1)
bpy.context.view_layer.update()
def P():
    dg=bpy.context.evaluated_depsgraph_get(); ev=o.evaluated_get(dg); me=ev.to_mesh()
    r=np.array([(o.matrix_world@v.co)[:] for v in me.vertices]); ev.to_mesh_clear(); return r
R0=P(); sel=np.where((R0[:,2]>zmin)&(np.abs(R0[:,0])<xmax))[0]; A=R0[sel]; ca=A.mean(0); A0=A-ca
def resid(B):
    cb=B.mean(0); B0=B-cb; U,S,Vt=np.linalg.svd(A0.T@B0); d=np.sign(np.linalg.det(Vt.T@U.T)); D=np.diag([1,1,d]); R=Vt.T@D@U.T
    e=np.linalg.norm((R@A0.T).T-B0,axis=1); return e
out={'n_verts':int(len(sel)),'clips':{}}
for act in bpy.data.actions:
    arm.animation_data.action=act; f0,f1=[int(x) for x in act.frame_range]; rs=[]
    for f in range(f0,f1+1,step):
        bpy.context.scene.frame_set(f); e=resid(P()[sel]); rs.append((float(np.sqrt((e**2).mean())),float(e.max()),f))
    rms=np.array([r[0] for r in rs]); mx=np.array([r[1] for r in rs])
    out['clips'][act.name]={'rms_mean_mm':round(rms.mean()*1000,2),'rms_max_mm':round(rms.max()*1000,2),'max_vertex_mm':round(mx.max()*1000,2),'worst_frame':rs[int(rms.argmax())][2]}
allr=[c['rms_mean_mm'] for c in out['clips'].values()]; out['rms_mean_mm_all']=round(float(np.mean(allr)),2); out['rms_max_mm_all']=max(c['rms_max_mm'] for c in out['clips'].values())
json.dump(out,open(outp,'w'),indent=1); print('METRIC',json.dumps(out))
