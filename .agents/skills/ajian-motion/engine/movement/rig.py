"""Metres, +Y up, +Z forward, +X actor right."""
from .neutral import ids,par,T,B,labels
import numpy as np
from pathlib import Path
from scipy.spatial.transform import Rotation as R, Slerp
from scipy.ndimage import gaussian_filter1d as gf
I=np.eye(3);X,Y,Z=I
rad=np.pi/180
def mag(v):return np.linalg.norm(v,axis=-1)
def unit(v):return v/np.maximum(mag(v)[...,None],1e-10)
def dot(a,b):return np.sum(a*b,axis=-1)
def mv(a,b):return np.einsum('...ij,...j->...i',a,b)
def tr(a):return a.swapaxes(-1,-2)
def smooth(x,s):return gf(x,s,axis=0,mode='nearest')
def aim(x,y,z=0):
 x,y,z=np.broadcast_arrays(x,y,z)
 return np.stack([x,y,z],axis=-1)
def turn(x=0,y=0,z=0):
 # pitch bend, yaw, sidebend. Rotate about local X last.
 a=aim(y,z,x)
 return R.from_euler('YZX',a.reshape(-1,3),degrees=True).as_matrix().reshape(a.shape[:-1]+(3,3))
def spin(x,deg):
 a=np.array(deg)[...,None]*unit(np.asarray(x))
 return R.from_rotvec((a*rad).reshape(-1,3)).as_matrix().reshape(a.shape[:-1]+(3,3))
def align(x,y):
 x=unit(x);y=unit(y);a=np.cross(x,y);c=dot(x,y)
 v=np.concatenate([a,(1+c)[...,None]],axis=-1)
 if np.min(1+c)<1e-8:
  bad=(1+c)<1e-8
  alt=np.broadcast_to(x,a.shape)[bad]
  v[bad,:3]=unit(np.cross(alt,I[np.argmin(abs(alt),axis=-1)]))
 return R.from_quat(v.reshape(-1,4)).as_matrix().reshape(a.shape[:-1]+(3,3))
def basis(z,hint):
 z=unit(z);y=unit(hint-dot(hint,z)[...,None]*z);x=np.cross(y,z)
 return np.stack([x,y,z],axis=-1)
def swing(a,b,c,d):
 return basis(c,d)@tr(basis(a,b))
def blend(a,b,w):
 a,b=np.broadcast_arrays(a,b)
 r=R.from_matrix((tr(a)@b).reshape(-1,3,3)).as_rotvec().reshape(a.shape[:-1])
 r=r*np.asarray(w)[...,None]
 return a@R.from_rotvec(r.reshape(-1,3)).as_matrix().reshape(a.shape)
def unpack(body,q):
 Q=R.from_quat(q.reshape(-1,4)).as_matrix().reshape(len(body),len(ids),3,3)
 p={0:np.zeros_like(body),1:body};D={0:np.broadcast_to(I,(len(body),3,3))}
 for j,k in enumerate(ids):
  h=par[k]
  D[k]=D[h]@B[h]@Q[:,j]@tr(B[k])
  if k!=1:p[k]=p[h]+mv(D[h],T[k]-T[h])
 return p,D
def pack(D,n):
 A=np.stack([tr(B[par[k]])@tr(D[par[k]])@D[k]@B[k] for k in ids],axis=1)
 q=R.from_matrix(A.reshape(-1,3,3)).as_quat().reshape(n,len(ids),4)
 q[1:]*=np.where(dot(q[1:],q[:-1])<0,-1,1).cumprod(0)[:,:,None]
 return q
def chain(body,D):
 p={1:body}
 for k in ids[1:]:
  h=par[k];p[k]=p[h]+mv(D[h],T[k]-T[h])
 return p
def vec(k):return T[k]-T[par[k]]
def yaw(A):return np.unwrap(np.arctan2(A[...,0,2],A[...,2,2]))/rad
def pitch(A):return -np.arcsin(np.clip(A[...,1,2],-1,1))/rad
def side(A):return np.arcsin(np.clip(A[...,1,0],-1,1))/rad
def flex(p,k):return np.arccos(np.clip(dot(unit(p[k]-p[k-1]),unit(p[k+1]-p[k])),-1,1))/rad
def wrap(a):return (a+180)%360-180
def palm(p,w):
 return p[w]*.27+.73*(p[w+1]+p[w+4]+p[w+7]+p[w+10])*.25
def sole(p,D,w):
 # shoe-free heel, lateral ball and toe proxies
 return np.stack([p[w]+mv(D[w],np.array([0,-T[w,1]+.002,-.028])),p[w+1]+mv(D[w+1],np.array([0,-T[w+1,1]+.002,.012]))],axis=1)
