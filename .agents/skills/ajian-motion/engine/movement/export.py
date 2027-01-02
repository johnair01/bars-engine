"""Export the open skeleton to BVH or a locally supplied VRM rig."""
import numpy as np
from scipy.spatial.transform import Rotation
from . import rig as g

def bvh(path,track):
    output=['HIERARCHY']
    order=[]
    def joint(j,level):
        pre='  '*level
        order.append(j)
        output.extend([pre+('ROOT ' if level==0 else 'JOINT ')+g.labels[j],pre+'{'])
        offset=g.vec(j)*100 if level else np.zeros(3)
        output.append(pre+'  OFFSET '+' '.join('%.6f'%v for v in offset))
        output.append(pre+'  CHANNELS '+('6 Xposition Yposition Zposition ' if not level else '3 ')+'Zrotation Xrotation Yrotation')
        kids=[i for i in g.ids if g.par[i]==j]
        if not kids:
            tip=[0,14,0] if j==5 else [0,0,6] if j in (72,86) else g.unit(g.vec(j))*1.7
            output.extend([pre+'  End Site',pre+'  {',pre+'    OFFSET '+' '.join('%.5f'%v for v in tip),pre+'  }'])
        for child in kids:joint(child,level+1)
        output.append(pre+'}')
    joint(1,0)
    q=np.asarray(track['poses'])
    r=Rotation.from_quat(q[:,3:].reshape(-1,4)).as_euler('ZXY').reshape(len(q),51,3)
    angles=np.rad2deg(np.unwrap(r,axis=0))[:,[g.ids.index(j) for j in order]]
    output.extend(['MOTION','Frames: %d'%len(q),'Frame Time: %.10f'%(track['duration']/(len(q)-1))])
    with path.open('x',encoding='ascii') as f:
        f.write('\n'.join(output)+'\n')
        np.savetxt(f,np.column_stack((q[:,:3]*100,angles.reshape(len(q),-1))),fmt='%.6f')

def transfer(path,track,vrm,avoidance):
    from .retarget import Avatar,Bridge
    x=np.array(track['poses'])
    p,d=g.unpack(x[:,:3],x[:,3:])
    pos=np.zeros((len(x),87,3))
    rot=np.tile(np.eye(3),(len(x),87,1,1))
    for j in g.ids:pos[:,j]=p[j];rot[:,j]=d[j]
    a=Avatar(vrm)
    bridge=Bridge(a,g.T,None)
    bridge.avoidance=avoidance
    clearance=np.stack([g.sole(p,d,k)[:,:,1].min(axis=1) for k in (71,85)],1)
    q=np.pad(x,((0,0),(0,14)))
    q[:,214:216]=.071
    frames,_,_=bridge.run(pos,rot,q,clearance,True)
    if not np.isfinite(frames).all():raise ValueError('Non-finite VRM result')
    with path.open('xb') as f:
        np.savez_compressed(f,frames=frames,seconds=np.linspace(0,track['duration'],len(x)),
                            hips_index=bridge.map[1],parents=a.par,names=np.array(a.names))
