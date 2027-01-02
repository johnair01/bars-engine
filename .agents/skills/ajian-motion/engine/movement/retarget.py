"""Procedural motion bridge. All pose data in right/up/forward, metres.
rotate an unposed world vector by D to get its posed orientation.
matrices use column vectors. Target clip layout: world hips xyz + local xyzw per original node.
"""
from .vrm_rig import Avatar,norm,unit,quat,R,np
from scipy.ndimage import gaussian_filter1d
SIDES=[('left',6,69,-1),('right',32,83,1)]
JOINTS={1:'hips',2:'spine',3:'chest',4:'neck',5:'head'}
for side,k,leg,s in SIDES:
 JOINTS.update({k+i:side+x for i,x in enumerate(('Shoulder','UpperArm','LowerArm','Hand'))})
 JOINTS.update({leg+i:side+x for i,x in enumerate(('UpperLeg','LowerLeg','Foot','Toes'))})
 for d,x in enumerate(('Index','Middle','Ring','Little','Thumb')):
  for r,part in enumerate(('Metacarpal','Proximal','Distal') if d==4 else ('Proximal','Intermediate','Distal')):
   JOINTS[k+4+3*d+r]=side+x+part
def tr(a):return np.swapaxes(a,-1,-2)
def mv(a,b):return (a@b[...,None])[...,0]
def aim(u,v):
 a,b=unit(u),unit(v);q=np.concatenate([np.cross(a,b),np.sum(a*b,axis=-1,keepdims=True)+1],-1)
 if norm(q).min()<1.e-6:raise ValueError('ambiguous antiparallel segment')
 return R.from_quat(q).as_matrix()
def axis(x,a):return R.from_rotvec(np.asarray(a)[...,None]*unit(x)).as_matrix()
def frame(x,y):
 u=unit(x);z=unit(np.cross(u,y))
 return np.stack([u,np.cross(z,u),z],axis=1)
def sole(v,an,to,foot,toe):
 w=an+to
 i=w>.995
 if not i.any():raise ValueError('shoe weights missing')
 t=(to[i]/w[i])[:,None]
 return np.c_[(v[i]-foot)*(1-t)+(toe-foot)*t,(v[i]-toe)*t]
def ground(sole,rd,rt):
 return (np.c_[rd[:,1,:],rt[:,1,:]]@sole.T).min(1)
def branch(m,i):
 return [i]+[k for c in np.flatnonzero(m.par==i) for k in branch(m,c)]
def stabilize(F,shoe,rd,rt,gap,oneshot=False):
 # Solve horizontal offsets in a periodic domain. Penalty on second and third differences
 # avoids an abrupt correction on toe-off. Free swing absorbs any net distance mismatch.
 if gap.max()<.015:return
 points=F[:,None,:]+tr(rd@shoe[:,:3].T+rt@shoe[:,3:].T)
 y=points[:,:,1]
 y=.5*(y[1:]+y[:-1]);weight=np.exp(-(y-y.min(1,keepdims=True))/.0015)
 slide=np.sum(np.diff(points[:,:,[0,2]],axis=0)*weight[...,None],axis=1)/weight.sum(1,keepdims=True)
 if oneshot:
  # A one-way take has two different boundary states. Do not pull them together.
  from scipy.sparse import diags,eye
  from scipy.sparse.linalg import spsolve
  n=len(F)
  def d(k):return diags([-1.,1.],[0,1],shape=(k-1,k),format='csr')
  a=d(n);b=d(n-1)@a;c=d(n-2)@b
  h=a.T@diags(np.clip((.010-np.maximum(gap[:-1],gap[1:]))/.008,0,1)**3)
  corr=spsolve((h@a+.035*b.T@b+.11*c.T@c+.000025*eye(n)).tocsc(),-h@slide)
  F[:,[0,2]]+=corr
  return
 n=len(slide);I=np.eye(n);A=np.roll(I,1,axis=1)-I;B=A@A;C=A@B
 strength=np.clip((.010-np.maximum(gap[:-1],gap[1:]))/.008,0,1)**3
 H=A.T*strength
 correction=np.linalg.solve(H@A+.035*B.T@B+.11*C.T@C+.000025*I,-H@slide)
 F[:,[0,2]]+=np.vstack([correction,correction[0]])
def knee(H,F,guess,a,b):
 v=F-H;L=np.maximum(norm(v),1.e-6);d=v/L[:,None]
 if L.max()>a+b+.0001 or L.min()<abs(a-b):raise ValueError('unreachable ankle')
 u=guess-((d*guess).sum(-1))[:,None]*d
 if norm(u).min()<1.e-6:raise ValueError('missing knee direction')
 dy=(a*a-b*b+L*L)/(2*L)
 return H+dy[:,None]*d+np.sqrt(np.maximum(0,a*a-dy*dy))[:,None]*unit(u)
def periodic(x,width):
 return np.r_[gaussian_filter1d(x[:-1],width,axis=0,mode='wrap'),gaussian_filter1d(x[:-1],width,axis=0,mode='wrap')[:1]]
def hand(d,t,D,q,w,h,side,s):
 # independent palm frame and supported phalanges. Do not mirror quaternion components.
 palm=frame(t[w+4]-t[w],t[w+1]-t[w+10])
 d[h[w]]=D@palm.T
 v=q[:,214+int(s>0)]
 spread=np.where(v>10,(v-12)/.9,0).clip(0,1)
 bend=np.where(v>10,.22*(1-spread),np.where(v>1,.71+.40*(v-2),.28+.65*v)).clip(.04,1)
 for f in range(5):
  rot=d[h[w]]
  for j in range(3):
   k=w+1+f*3+j
   if k not in h:break
   if f<4:
    a=(bend*np.array([46,62,35])[j]*(.85+.1*f))
    if j==0:rot=rot@axis(palm[:,2],np.radians((1.35-f)*(1.7+4.4*spread)))
    rot=rot@axis(-s*palm[:,1],np.radians(a))
   else:
    rot=rot@axis(-palm[:,2],np.radians((bend*19-spread*13)*[1,.6,.35][j]))
   d[h[k]]=rot
class Bridge:
 def __init__(self,model,a,soles):
  m=model;self.m=m;self.a=a;self.soles=soles
  self.map=h={i:m.h[k]for i,k in JOINTS.items()if k in m.h}
  self.t=t={i:m.pos[j]for i,j in h.items()}
  self.v=v=m.skin();self.shoes=[];self.check=[];ratio=[]
  for _,_,leg,_ in SIDES:
   j=leg+2
   ratio.append((norm(t[j]-t[j-1])+norm(t[j-1]-t[j-2]))/(norm(a[j]-a[j-1])+norm(a[j-1]-a[j-2])))
   allfeet=np.isin(m.idx,branch(m,h[j]));toe=np.isin(m.idx,branch(m,h[j+1]))
   f=(m.w*(allfeet&~toe)).sum(1);g=(m.w*toe).sum(1)
   self.shoes.append(sole(v,f,g,t[j],t[j+1]))
   self.check.append(np.flatnonzero((f+g>.7)&(v[:,1]<t[j][1])))
  self.r=float(np.mean(ratio))
  sk=[i for i in m.order if m.names[i].startswith('skirt_') and m.par[i]==h[1]]
  self.flare=0.
  if sk:
   vertices=np.isin(m.idx,[j for i in sk for j in branch(m,i)])
   cloth=v[(m.w*vertices).sum(1)>.42]
   if len(cloth)>12:self.flare=float(np.percentile(abs(cloth[:,0]),99.4))
 def blur(self,x,width):
  return gaussian_filter1d(x,width,axis=0,mode='nearest') if self.oneshot else periodic(x,width)
 def run(self,p,D,q,foot_clearance=None,oneshot=False):
  self.oneshot=oneshot
  m=self.m;r=self.r;a=self.a;t=self.t;h=self.map;n=len(q)
  self.drape=np.zeros((n,2))
  rot={h[j]:D[:,j] for j in (1,2,3,4,5,6,32,71,72,85,86)}
  if 'upperChest'in m.h:rot[m.h['upperChest']]=D[:,3]
  # Root follows source hip sockets (the pivot may sit above both hip joints).
  mid=(t[69]+t[83])*.5;source=(p[:,69]+p[:,83])*.5
  root=source*r-D[:,1]@(mid-t[1])
  root[:,1]+=np.mean([-ground(self.shoes[ix],np.eye(3)[None],np.eye(3)[None])[0]-a[l+2,1]*r for ix,(_,_,l,_)in enumerate(SIDES)])
  legs=[];limit=root[:,1].copy();base=root[:,1].copy();goals=[]
  for ix,(side,k,l,s)in enumerate(SIDES):
   f=l+2;A=norm(t[l+1]-t[l]);B=norm(t[f]-t[l+1])
   F=p[:,f]*r;H=D[:,1]@(t[l]-t[1])
   # preserve the source stance while centering over the target hip sockets
   F[:,0]+=t[l][0]-a[l,0]*r
   gap=(p[:,f,1]+ground(self.soles[ix],D[:,f],D[:,f+1])) if foot_clearance is None else foot_clearance[:,ix]
   F[:,1]=np.maximum(0,gap)*r-ground(self.shoes[ix],D[:,f],D[:,f+1])
   stabilize(F,self.shoes[ix],D[:,f],D[:,f+1],gap*r,self.oneshot)
   dxz=(root+H-F)[:,[0,2]]
   cap=F[:,1]+np.sqrt(np.maximum(0,(A+B-.0016)**2-(dxz**2).sum(-1)))-H[:,1]
   limit=np.minimum(limit,cap);legs.append((l,H,F,A,B));goals.append(gap.clip(0)*r)
  # Smooth under the reach ceiling; do not clamp individual knee angles.
  y=limit.copy()
  for _ in range(3):y=np.minimum(limit,self.blur(y,1.35))
  root[:,1]=y
  for l,H,F,A,B in legs:
   X=root+H
   # use the source knee plane normal even with a straight knee
   a1=p[:,l+1]-p[:,l];direction=unit(p[:,l+2]-p[:,l])
   bend=a1-direction*np.sum(direction*a1,axis=1,keepdims=True)
   guess=mv(aim(direction,F-X),unit(bend))
   K=knee(X,F,guess,A,B)
   for j,seg in ((l,K-X),(l+1,F-K)):
    u=t[j+1]-t[j];ref=D[:,j]@aim(u,a[j+1]-a[j])
    rot[h[j]]=aim(ref@u,seg)@ref
  for side,k,l,s in SIDES:
   for j in (k+1,k+2):
    u=t[j+1]-t[j];ref=D[:,j]@aim(u,a[j+1]-a[j])
    rot[h[j]]=ref
   w=k+3
   if self.flare>.175:
    # Probe palm and wrist in the moving pelvis frame. Sweep the upper arm out
    # only in the band occupied by the skirt. Share the swing with the forearm.
    shoulder=D[:,1]@(t[2]-t[1])+D[:,2]@(t[3]-t[2])+D[:,3]@(t[k]-t[3])+rot[h[k]]@(t[k+1]-t[k])
    toW=rot[h[k+1]]@(t[k+2]-t[k+1])+rot[h[k+2]]@(t[w]-t[k+2])
    rel=mv(tr(D[:,1]),toW);origin=mv(tr(D[:,1]),shoulder)
    angle=np.zeros(n)
    for _ in range(5):
     p0=origin+mv(axis([0,0,1],angle*s),rel)
     width=self.flare+.032
     height=-p0[:,1]
     lo=np.clip((height+.012)/.099,0,1)
     lo=lo*lo*(3-2*lo)
     clearance=np.sqrt(np.maximum(.0001,width**2-(p0[:,2]*1.04)**2))
     goal=lo*np.maximum(.0,clearance-s*p0[:,0])
     angle=np.minimum(.405,angle+goal*2.37)
    smooth=self.blur(angle,2.8)*getattr(self,'avoidance',1.)
    self.drape[:,int(s>0)]=smooth
   palm=frame(a[w+4]-a[w],a[w+1]-a[w+10])
   hand(rot,t,D[:,w]@palm,q,w,h,side,s)
  self.accessories(rot,D,root)
  G=np.empty((n,len(m.par),4,4));G[...,3,:]=[0,0,0,1];P=G[:,:,:3,3];world=G[:,:,:3,:3];L=world.copy()
  for i in m.order:
   j=m.par[i];pr=world[:,j]if j>=0 else np.eye(3);pp=P[:,j]if j>=0 else np.zeros(3)
   P[:,i]=root if i==h[1]else pp+pr@m.t[i]
   if i in rot:
    world[:,i]=rot[i]@m.R[i];L[:,i]=tr(pr)@world[:,i]
   else:
    L[:,i]=m.local[i]
    if i in m.copy:
     src,w=m.copy[i];rel=tr(m.local[src])@L[:,src]
     if w!=1:rel=R.from_rotvec(w*R.from_matrix(rel).as_rotvec()).as_matrix()
     L[:,i]=m.local[i]@rel
    world[:,i]=pr@L[:,i]
  Q=quat(L)
  Q[1:]*=np.cumprod(np.where((Q[1:]*Q[:-1]).sum(-1)<0,-1.,1.),0)[...,None]
  rows=np.c_[root,Q.reshape(n,-1)].astype('f4')
  return rows,np.stack(goals,1),G
 def accessories(self,rot,D,root):
  # skirt sector response: front follows flexion, rear follows extension
  m=self.m;h=self.map
  leg=[]
  for _,k,l,s in SIDES:
   d=tr(D[:,1])@rot[h[l]]@unit(self.t[l+1]-self.t[l])
   leg.append(np.arctan2(d[:,2],-d[:,1]))
  for i,name in enumerate(m.names):
   if not name.startswith('skirt_')or m.par[i]!=h[1]:continue
   v=unit((m.pos[i]-m.pos[h[1]])[[0,2]]);x,z=v
   theta=leg[0]*(.5-.5*x)+leg[1]*(.5+.5*x)
   f=np.maximum(*leg)if z>0 else np.minimum(*leg)
   theta=theta*(1-abs(z)**3)+f*abs(z)**3
   swing=np.maximum(0,theta*np.sign(z))*(.17+.8*abs(z)) if abs(z)>.15 else theta*0
   angle=self.blur(swing,1.)
   first=angle*(.785+.10*abs(x))
   rot[i]=D[:,1]@axis([0,0,1],x*(-.045+.11*angle))@axis([1,0,0],-np.sign(z)*first)
   for j in np.flatnonzero(m.par==i):
    rot[j]=rot[i]@axis([1,0,0],np.sign(z)*.22*angle)@axis([0,0,1],-x*.097)
