"""Compile body motion into either continuous drives or sparse timed poses."""
import numpy as np
from scipy.spatial.transform import Rotation as R
from scipy.interpolate import BSpline
from dataclasses import dataclass
from . import rig as g
def serial(x):return np.asarray(x).round(9).tolist()
def skeleton():
 return dict(ids=list(g.ids),parent=list(g.par),bind=serial(R.from_matrix(g.B).as_quat()),rest=serial(g.T))
def properMean(D):return R.from_matrix(D).mean().as_matrix()
def rotationcenter(D):
 A=properMean(D)
 r=R.from_matrix(D@A.T).as_rotvec()
 assert np.max(g.mag(r))<3.13
 return R.from_matrix(A).as_quat(),r
def axial(D,v):
 # Twist relative to the shortest swing of the anatomical shaft.
 A=properMean(D)
 U=A@g.unit(v)
 q=R.from_matrix(D@A.T).as_quat()
 x=q[:,:3]@U
 t=np.unwrap(2*np.arctan2(x,q[:,3]))
 t-=np.round(t.mean()/(np.pi*2))*np.pi*2
 assert np.min(np.hypot(q[:,3],x))>.08
 return R.from_matrix(A).as_quat(),t
class Signals:
 def __init__(self,x):
  self.p,self.d=g.unpack(x[:,:3],x[:,3:])
  self.n=len(x)
  self.mu={};self.fields={};self.data={};self.w={}
 def push(self,group,key,A,weight):
  A=np.asarray(A).reshape(self.n,-1)
  assert np.isfinite(A).all() and key not in self.fields
  start=len(self.w.setdefault(group,[]))
  self.fields[key]=[group,start,A.shape[1]]
  self.w[group].extend([float(weight)]*A.shape[1])
  self.data.setdefault(group,[]).append(A)
 def rot(self,group,j,weight,local=False):
  D=self.d[j] if not local else g.tr(self.d[g.par[j]])@self.d[j]
  zero,r=rotationcenter(D)
  self.mu[j]=serial(zero);self.push(group,'o'+str(j),r,weight)
 def twist(self,group,j,weight):
  zero,a=axial(self.d[j],g.vec(j+1))
  self.mu[j]=serial(zero);self.push(group,'r'+str(j),a,weight)
 def build(self):
  p,d=self.p,self.d
  self.push('body','pelvis',p[1],2.8)
  for j,w in [(1,.34),(2,.32),(3,.52),(4,.22),(5,.28)]:self.rot('body',j,w)
  feet={}
  for arm,leg in ((7,69),(33,83)):
   a='arm'+str(arm);h='hand'+str(arm)
   elbow=arm+1;wrist=arm+2;c=arm-1;ankle=leg+2
   # Targets in Euclidean task space. This does not prescribe the arm's local rotations.
   self.push(a,'shoulder'+str(c),p[arm]-p[c],1.6)
   self.push(a,'reach'+str(arm),p[wrist]-p[arm],1.65)
   self.push(a,'guide'+str(arm),p[elbow]-p[arm],1.14)
   self.push(a,'bend'+str(arm),g.flex(p,elbow)*g.rad,.087)
   for j,w in [(c,.045),(arm,.06),(elbow,.052)]:self.twist(a,j,w)
   # Palm flexion and deviation are local to the forearm. A world log would wrap at a turnover.
   self.rot(a,wrist,.115,True)
   for finger in range(wrist+1,wrist+16):self.rot(h,finger,.028,True)
   # This solver assumes two planted feet. Reject locomotion and moving bases.
   if np.max(np.ptp(p[ankle],axis=0))>.052:raise ValueError('moving support needs another constraint')
   foot=properMean(d[ankle]);toe=properMean(d[ankle+1])
   # A stable sole with measured heading. Reposition the ankle once using heel and toe offsets.
   heel=foot@np.array([0,-g.T[ankle,1]+.002,-.028])
   ball=foot@g.vec(ankle+1)+toe@np.array([0,-g.T[ankle+1,1]+.002,.012])
   foot_center=np.median(p[ankle],axis=0)
   foot_center[1]=-min(heel[1],ball[1])+.001
   feet[leg]=dict(anchor=serial(foot_center),foot=serial(R.from_matrix(foot).as_quat()),toe=serial(R.from_matrix(toe).as_quat()))
   self.push('support','guide'+str(leg),p[leg+1]-p[leg],.94)
   self.push('support','bend'+str(leg),g.flex(p,leg+1)*g.rad,.19)
   for j in [leg,leg+1]:self.twist('support',j,.04)
  self.feet=feet
  self.data={k:np.column_stack(z)for k,z in self.data.items()}
  self.w={k:np.asarray(z)for k,z in self.w.items()}
  return self
def basis(x,n):
 # Partition of unity using clamped cubic B-splines. Internal knots have C2 continuity.
 return BSpline(np.r_[np.zeros(3),np.linspace(0,1,n-2),np.ones(3)],np.eye(n),3)(x)
@dataclass(frozen=True)
class Setting:
 rank:int
 knots:float
 penalty:float
 adapt:float
 fingers:int
# Expressive and trunk channels use shared, smooth drives. Parameters are global for all tasks.
settings={'simple':Setting(3,2.3,.010,0.,1),'main':Setting(9,7.4,.004,.19,5)}
def phases(y,t,amount):
 # Distribute more of the phase budget on rapid changes. Speed is positive and differentiable.
 # Analytic time warp u + sum c_i sin(pi*i*u)/(pi*i). The derivative is bounded at compile time.
 u=t/t[-1]; n=max(3,int(t[-1]*3.2))
 if not amount:return [],u
 vel=np.linalg.norm(np.gradient(y,t,axis=0),axis=1)
 acc=np.linalg.norm(np.gradient(np.gradient(y,t,axis=0),t,axis=0),axis=1)
 s=np.sqrt(.5*vel/(1e-8+vel.mean())+.5*acc/(1e-8+acc.mean())+.04)
 du=(s/s.mean()-1)*amount
 I=np.pi*np.arange(1,n+1)
 cz=np.cos(u[:,None]*I)
 q=np.linalg.solve(cz.T@cz+np.diag(1+.7*(I/I[-1])**4),cz.T@du)
 y0=np.cos(np.linspace(0,1,320)[:,None]*I)@q
 q=q/max(1,-np.min(y0)/.48,np.max(y0)/1.0)
 z=u+np.sin(u[:,None]*I)@(q/I)
 assert np.min(np.diff(z))>0
 return serial(q),np.clip(z,0.,1.)
def estimate(F,info,opt):
 t=info['seconds']*np.array(info['observed'])/(info['n']-1)
 # One time map for all groups, no independent per-joint time edits.
 total=np.column_stack([F.data[k]*F.w[k] for k in F.data])
 warp,x=phases(total,t,opt.adapt)
 out={}
 stats={}
 for name,y in F.data.items():
  hand=name.startswith('hand')
  w=F.w[name];center=y.mean(axis=0);a=(y-center)*w
  l,s,r=np.linalg.svd(a,full_matrices=False)
  rank=min(int(np.sum(s>max(s[0]*.004,.0006))),opt.fingers if hand else opt.rank)
  n=max(5,round(t[-1]*opt.knots*(.74 if hand else 1.))+3)
  B=basis(x,n)
  # Minimise task-space error plus the integral of squared accelerations of the drives.
  # Use differences of coefficients, not a finite-difference filter at runtime.
  L=np.diff(np.eye(n),2,axis=0)
  # Constrain velocity on both ends. Cubic extrapolation at a rapid onset would otherwise
  # introduce a spurious preparatory twitch. Estimate secants only from observed samples.
  signal=l[:,:rank]*s[:rank]
  sec=np.diff(signal,axis=0)/np.diff(x)[:,None]
  def limiter(v,w):
   return np.sign(v)*np.minimum(np.abs(v),np.maximum(0.,np.sign(v)*(v+.5*(v-w))))
  edge=np.stack([limiter(sec[0],sec[1]),limiter(sec[-1],sec[-2])])/(3*(n-3))
  ends=np.diff(np.eye(n),axis=0)[[0,-1]]
  Q=B.T@B+opt.penalty*(L.T@L)+1e-9*np.eye(n)
  rhs=B.T@signal
  A=np.linalg.solve(Q+1.5*ends.T@ends,rhs+1.5*ends.T@edge)
  out[name]=dict(center=serial(center),vectors=serial(r[:rank]/w[None,:]),gain=serial(A.T))
  residual=((B@A)@r[:rank])-a
  stats[name]=dict(rank=rank,n=n,trainRms=float(np.sqrt(np.mean(residual**2))))
 return dict(duration=info['seconds'],frames=round(info['seconds']*90)+1,feet=F.feet,mu=F.mu,fields=F.fields,warp=warp,sets=out),stats
