"""Read-only VRM0 / VRM1 -> humanoid rest, skin matrices, visible primitive arrays.
Public entry: Avatar(file). Uses numpy/scipy, no network and no companion project import.
Coordinates in metres, +x subject's right, +y up, +z forward. Input glTF skin space
is converted by a change of basis on BOTH sides of every rotation.
"""
from pathlib import Path
from scipy.spatial.transform import Rotation as R
import numpy as np,struct,json
from functools import lru_cache
def norm(x):return np.linalg.norm(x,axis=-1)
def unit(v):return v/np.maximum(norm(v)[...,None],1e-10)
def mat(q):return R.from_quat(q).as_matrix()
def quat(w):
 shape=w.shape[:-2]
 return R.from_matrix(w.reshape(-1,3,3)).as_quat().reshape(*shape,4)
def chain(s):return ['hips','spine','chest','neck','head']+[s+n for n in 'Shoulder UpperArm LowerArm Hand UpperLeg LowerLeg Foot Toes IndexProximal MiddleProximal LittleProximal'.split()]
class Avatar:
 def __init__(self,path):
  raw=Path(path).read_bytes()
  magic,ver,total,n,kind=struct.unpack_from('<4s4I',raw)
  if (magic,ver,total,kind)!=(b'glTF',2,len(raw),0x4e4f534a):raise ValueError('not glTF 2 binary')
  self.doc=d=json.loads(raw[20:20+n]);self.blob=memoryview(raw)[28+n:]
  e=d['extensions'];self.old='VRMC_vrm'not in e
  self.meta=v=e['VRM' if self.old else 'VRMC_vrm']
  bones=v['humanoid']['humanBones']
  self.h=h={a['bone']:a['node']for a in bones}if self.old else {k:a['node']for k,a in bones.items()}
  if self.old:
   for side in ['left','right']:
    old=side+'ThumbProximal'
    if old in h and side+'ThumbIntermediate'in h:
     h[side+'ThumbMetacarpal']=h[old];h[old]=h.pop(side+'ThumbIntermediate')
  missing=set(chain('left')+chain('right'))-set(h)
  if missing:raise ValueError('missing mapping '+str(sorted(missing)))
  nodes=d['nodes'];self.names=[u.get('name','') for u in nodes];N=len(nodes)
  if len(set(h.values()))!=len(h):raise ValueError('duplicated humanoid joints')
  self.par=par=np.full(N,-1,'i4');self.order=order=[]
  self.copy={};self.T=T=np.tile(np.eye(4),(N,1,1));globalT=T.copy()
  for i,node in enumerate(nodes):
   for j in node.get('children',[]):
    if par[j]>=0:raise ValueError('multiple parents')
    par[j]=i
   if 'matrix'in node:T[i]=np.array(node['matrix']).reshape(4,4).T
   else:
    T[i,:3,:3]=mat(node.get('rotation',[0,0,0,1]))@np.diag(node.get('scale',[1,1,1]))
    T[i,:3,3]=node.get('translation',[0,0,0])
   cc=node.get('extensions',{}).get('VRMC_node_constraint',{}).get('constraint',{})
   if 'rotation'in cc:self.copy[i]=cc['rotation']['source'],cc['rotation'].get('weight',1.)
   elif cc:raise ValueError('unsupported node constraint')
  def visit(i,path=()):
   if i in order:return
   if i in path:raise ValueError('rig cycle')
   if par[i]>=0:visit(int(par[i]),path+(i,))
   if i in self.copy:visit(self.copy[i][0],path+(i,))
   order.append(i);globalT[i]=T[i] if par[i]<0 else globalT[par[i]]@T[i]
  for i in range(N):visit(i)
  self.scale=np.linalg.norm(T[:,:3,:3],axis=1)
  if np.max(abs(self.scale-1))>.002 or np.linalg.det(T[:,:3,:3]).min()<=0:raise ValueError('apply scale / mirror before import')
  # Keep minute accessory scales in rest offsets and mesh binds, rigidize the joint frames.
  for M in (T,globalT):
   u,_,vt=np.linalg.svd(M[:,:3,:3]);M[:,:3,:3]=u@vt
  for i in order:
   j=par[i]
   T[i]=globalT[i] if j<0 else np.linalg.inv(globalT[j])@globalT[i]
  for side in ['left','right']:
   for path0 in ['UpperLeg LowerLeg Foot Toes','Shoulder UpperArm LowerArm Hand MiddleProximal']:
    names=[h[side+k]for k in path0.split()]
    for i,j in zip(names,names[1:]):
     while j>=0 and j!=i:j=par[j]
     if j<0:raise ValueError('disconnected '+side+' '+path0)
  P=globalT[:,:3,3]
  X=unit(P[h['rightUpperArm']]-P[h['leftUpperArm']])
  Z=unit(np.cross(X,[0,1,0]))
  if sum(Z@(P[h[s+'Toes']]-P[h[s+'Foot']])for s in ['left','right'])<0:Z=-Z
  self.C=C=np.stack([unit(np.cross([0,1,0],Z))*np.sign(np.cross([0,1,0],Z)@X),[0,1,0],Z])
  self.B=E=np.eye(4);E[:3,:3]=C
  self.T=E@T@E.T;self.rest=E@globalT@E.T;self.R=self.rest[:,:3,:3];self.pos=self.rest[:,:3,3]
  self.H={k:self.pos[i]for k,i in h.items()}
  self.local=self.T[:,:3,:3];self.t=self.T[:,:3,3]
  self.bind=np.tile(np.eye(4),(N,1,1));seen=set()
  for skin in d['skins']:
   a=E@self.access(skin['inverseBindMatrices']).reshape(-1,4,4).transpose(0,2,1)@E.T
   for i,b in zip(skin['joints'],a):
    if i in seen and abs(self.bind[i]-b).max()>1e-4:raise ValueError('multiple inverse binds per joint')
    seen.add(i);self.bind[i]=b
  if not set(h[x]for x in chain('left')+chain('right'))<=seen:raise ValueError('required joint missing in skin')
  self.blink={}
  if self.old:
   for j in v['blendShapeMaster']['blendShapeGroups']:
    if j.get('presetName')=='blink':
     for t in j['binds']:self.blink.setdefault(t['mesh'],[]).append((t['index'],t['weight']*.01))
  else:
   for x in v.get('expressions',{}).get('preset',{}).get('blink',{}).get('morphTargetBinds',[]):
    self.blink.setdefault(nodes[x['node']]['mesh'],[]).append((x['index'],x['weight']))
  self.loaded=[]
  for i,node in enumerate(nodes):
   if 'mesh'not in node:continue
   if 'skin'not in node:raise ValueError('non-skinned attachments not supported in this reader')
   j=node['mesh'];s=d['skins'][node['skin']];m=d['meshes'][j]
   for p in m['primitives']:
    a=p['attributes'];assert p.get('mode',4)==4 and 'JOINTS_1'not in a
    t=self.access(p['indices']).reshape(-1,3).astype('u4')
    if np.linalg.det(C)<0:t=t[:,[0,2,1]]
    # only vertices used by this primitive. Some exporters repeat the entire mesh per material.
    ids,t0=np.unique(t,return_inverse=True)
    def attr(k):return self.access(a[k])[ids]
    joints=np.array(s['joints'])[attr('JOINTS_0').astype(int)]
    weight=attr('WEIGHTS_0');weight=weight/np.maximum(weight.sum(1,keepdims=True),1.e-7)
    assert np.min(weight.sum(1))>.99
    pos=attr('POSITION')@C.T;normal=attr('NORMAL')@C.T;blink=pos*0
    for k,w in self.blink.get(j,[]):
     target=p['targets'][k]
     if 'POSITION'in target:blink+=self.access(target['POSITION'])[ids]@C.T*w
    uv=attr('TEXCOORD_0')if 'TEXCOORD_0'in a else np.zeros((len(pos),2))
    self.loaded.append((np.c_[pos,normal,uv,joints,weight,blink].astype('f4'),t0.astype('u4').reshape(-1),p['material'],i))
 def view(self,index):
  v=self.doc['bufferViews'][index];a=v.get('byteOffset',0);assert v['buffer']==0
  return self.blob[a:a+v['byteLength']]
 @lru_cache(None)
 def access(self,i):
  a=self.doc['accessors'][i];N=a['count'];w={'VEC2':2,'VEC3':3,'VEC4':4,'SCALAR':1,'MAT4':16}[a['type']]
  types={5120:'i1',5121:'u1',5122:'<i2',5123:'<u2',5125:'<u4',5126:'<f4'}
  dt=np.dtype(types[a['componentType']])
  if 'bufferView' in a:
   v=a['bufferView'];stride=self.doc['bufferViews'][v].get('byteStride',dt.itemsize*w)
   t=np.ndarray((N,w),dt,self.view(v),a.get('byteOffset',0),strides=(stride,dt.itemsize))
  else:t=np.zeros((N,w),dt)
  if 'sparse'in a:
   s=a['sparse'];k,b=s['indices'],s['values'];n=s['count'];ix=np.frombuffer(self.view(k['bufferView']),types[k['componentType']],n,k.get('byteOffset',0))
   t=t.copy();t[ix]=np.frombuffer(self.view(b['bufferView']),dt,n*w,b.get('byteOffset',0)).reshape(n,w)
  if a.get('normalized',False):t=np.maximum(-1,t.astype('f4')/np.iinfo(dt).max)
  return t
 def skin(self):
  v=np.vstack([x[0]for x in self.loaded])
  a=v[:,8:12].astype(int);wt=v[:,12:16]
  self.v=v;self.idx=a;self.w=wt
  return self.deform(self.rest@self.bind)
 def deform(self,skin,index=slice(None)):
  v=self.v[index,:3];g=self.idx[index];wt=self.w[index]
  return sum((np.einsum('...vij,vj->...vi',skin[...,g[:,k],:3,:3],v)+skin[...,g[:,k],:3,:][...,3])*wt[:,k,None]for k in range(4))
