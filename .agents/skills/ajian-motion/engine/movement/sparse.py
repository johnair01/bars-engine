"""Sparse encoder with an optional rhythm-aware dynamic program."""
import numpy as np
import functools
from .dense import Signals,serial,g
def mag(x):return np.linalg.norm(x,axis=-1)
def unit(x):return x/np.maximum(1e-7,mag(x)[...,None])
def normalised(g,y):
 # Input is right, up, forward. Features use right, forward, up.
 p,d=g.unpack(y[:,:3],y[:,3:207])
 def swap(x):return x[:,[0,2,1]]
 H=p[1]+.5*((p[69]-p[1])+(p[83]-p[1]))
 side=swap(p[33]-p[7])[0];side[2]=0;side=unit(side)
 front=np.array([-side[1],side[0],0]);z=np.array([0.,0.,1.])
 rot=np.stack([side,front,z],1)
 arm=(mag(p[8]-p[7])+mag(p[9]-p[8])+mag(p[34]-p[33])+mag(p[35]-p[34]))[0]*.5
 # Relative shoulder separation and lengths are specific to the two rigs.
 chest=.5*(p[7]+p[33])-H;halfd=(p[33]-p[7])*.5
 shoulder=halfd*np.clip(.293*arm/mag(halfd[0]),.86,1.45)
 F=[p[9]-p[7],p[8]-p[7],p[35]-p[33],p[34]-p[33],chest-shoulder,chest+shoulder,p[5]-H,d[5][:,:,2]*(.39*arm),H-H[:1]]
 return np.column_stack([swap(a)@rot/arm for a in F])
WEIGHTS=np.repeat(np.array([1.,.74,1.,.74,.88,.88,.9,1.1,1.1],dtype='f4'),3)
def select(x,depth=7):
 # x is a batch of shape (n,41,27). Expose one extra key at the maximum deviation
 # from piecewise linear prediction. Selection has access to the whole sequence.
 # The predictor subsequently sees just the chosen poses and their times.
 n=len(x);x=x*WEIGHTS
 ii=np.arange(n)[:,None];grid=np.arange(41)[None,:]
 a=np.zeros((n,41),np.int32);b=np.full((n,41),40,np.int32)
 picked=[np.zeros(n,int),np.full(n,40)]
 for k in range(2,depth):
  f=((grid-a)/np.maximum(1,b-a)).astype('f4')[:,:,None]
  error=x-(x[ii,a]*(1-f)+x[ii,b]*f)
  e=np.einsum('ntk,ntk->nt',error,error)
  q=np.where((grid-a>=2)&(b-grid>=2),e,-1.).argmax(1)
  picked.append(q)
  a=np.where((grid>=q[:,None])&(a<q[:,None]),q[:,None],a)
  b=np.where((grid<=q[:,None])&(b>q[:,None]),q[:,None],b)
 return np.column_stack(picked)
def keymap(c,n):
 return np.sort(c[:,:n],axis=1) if isinstance(n,int) else np.tile([0,20,40],(len(c),1))
def comp(raw,cap=.052):
 t=np.array(raw['u'])
 assert len(t)==len(raw['grid'])==len(raw['poses'])and t[0]==0 and t[-1]==1 and np.diff(t).min()>.01
 x=np.array(raw['poses'],dtype=float)
 body=Signals(x).build()
 values={k:serial(body.data[grp][:,s:s+n])for k,(grp,s,n)in body.fields.items()}
 mu=body.mu
 # Direct shaft directions for stable wrist turns, plus unwrapped axial twists.
 for j in (7,33):
  for k in (j,j+1):
   values['dir'+str(k)]=serial(unit(body.p[k+1]-body.p[k]))
 arm=(mag(body.p[8]-body.p[7])+mag(body.p[9]-body.p[8])+mag(body.p[34]-body.p[33])+mag(body.p[35]-body.p[34]))[0]*.5
 side=(body.p[33]-body.p[7])[0,[0,2,1]]
 side[2]=0
 side=unit(side)
 fwd=np.array([-side[1],side[0],0])
 # turn a canonical descriptor vector back to the actor's world space
 toRig=np.stack([side,fwd,[0,0,1]],axis=0)[:,[0,2,1]]
 return dict(duration=raw['sec'],frames=round(raw['sec']*90)+1,fields=values,obs=serial(normalised(g,x)),times=raw['u'],grid=raw['grid'],mu=mu,feet=body.feet,arm=float(arm),basis=serial(toRig))
@functools.lru_cache(None)
def costs():
 edges=np.array([(i,j)for i in range(40)for j in range(i+2,41)])
 W=np.zeros((3,len(edges),41,41),'f4')
 for k,(i,j) in enumerate(edges):
  u=np.linspace(0,1,j-i+1)
  P=np.eye(j-i+1)
  for a,(e,v,r)in enumerate([(.25,1.2,.64),(.89,3,1.2),(.53,5,2.3)]):
   w=u+e*u*(1-u)*(2*u-1)
   B=P.copy()
   B[:,0]-=1-w;B[:,-1]-=w
   F=np.diff(B,axis=0);G=np.diff(F,axis=0)
   W[a,k,i:j+1,i:j+1]=B.T@B+v*(F.T@F)+r*(G.T@G)
 return edges,W.reshape(-1,41*41).T.copy()
def optimize(x,maxCount=21):
 # Use the same quadratic proxy for explicitly expanded budgets.
 z=x.astype('f4',copy=True)
 z=z-z.mean(1,keepdims=True)
 z=np.concatenate([z*WEIGHTS,z[:,:,0:3]+z[:,:,12:15]+z[:,:,24:],z[:,:,6:9]+z[:,:,15:18]+z[:,:,24:]],2)
 edges,W=costs()
 n=len(z);g=z@z.transpose(0,2,1)
 m=(g.reshape(n,-1)@W).reshape(n*3,len(edges))
 inf=1e20;C=np.full((n*3,41,41),inf,'f4');C[:,edges[:,0],edges[:,1]]=m
 T=np.full((n*3,41),inf,'f4');T[:,0]=0
 par=[];out={};ix=np.arange(n*3)
 for k in range(1,maxCount):
  A=T[:,:,None]+C
  q=A.argmin(axis=1);T=A.min(axis=1);par.append(q)
  if k%2==0:
   rows=[np.full(n*3,40)]
   for p in par[::-1]:rows.append(p[ix,rows[-1]])
   out[k+1]=np.stack(rows[::-1],1).reshape(n,3,k+1)
 return out
