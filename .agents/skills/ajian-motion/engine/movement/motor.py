"""Reusable posture and timing primitives for the six experiments.
There are no reference clip dependencies. The solver consumes the character's bind pose and aggregate controls."""
from .rig import *
from scipy.special import ndtr
from scipy.interpolate import PchipInterpolator

def diff(e):return np.gradient(e,axis=0)*30
def un(v):return np.asarray(v)[...,None]
def curves(a,b,t):return a+un(t)*(b-a)
def delay(x,s):return np.interp(np.arange(len(x))-s*30,np.arange(len(x)),x)
def phase(t,mid,width):
 # 10%-90% span. Normal CDF for overlapping ballistic movements.
 return ndtr((t-mid)*(2.5631/max(width,.012)))
def step(t,start,end):
 x=np.clip((t-start)/(end-start),0,1)
 return x*x*x*(10+x*(6*x-15))
def bump(t,x,s):return np.exp(-.5*((t-x)/s)**2)
def soften(a,radius):
 return .5*(a+np.sqrt(a*a+radius*radius))
def softmin(x,y,r=.003):
 return x-soften(x-y,r)
def bipolar(t,mid,width,recoil=.032,skew=.21):
 # second, lower-velocity impulse and a small settling movement
 w=width/(1+.31*skew)
 return ((1-skew)*phase(t,mid-.09*width,w*.82)+skew*phase(t,mid+.32*width,1.39*w)
     +recoil*(bump(t,mid+.83*width,.33*width)-.46*bump(t,mid+1.52*width,.36*width)))
def arc(t,a,b,w1,w2):return bipolar(t,a,w1)-bipolar(t,b,w2)
def lerp(a,b,t):return a+(b-a)*t
def smoothmax(d,minR=.008):return np.sqrt(d*d+minR*minR)
def swing_limit(d,limit):return np.tanh(d/limit)*limit
def ik(j,A,goal,pole,basis1,basis2,margin=.00008,soft=.001):
 # two bone lengths, pole vector in world space. Zero-twist transport keeps elbows from flipping.
 u=vec(j+1);v=vec(j+2);a=mag(u);b=mag(v)
 x=unit(goal-A);d=mag(goal-A)
 span=softmin(d,a+b-margin,soft) if soft else np.minimum(d,a+b-margin)
 span=np.maximum(span,abs(a-b)+.001)
 p=(a*a-b*b+span*span)/(2*span);h=np.sqrt(np.maximum(1.e-12,a*a-p*p))
 y=unit(pole-x*un(dot(pole,x)))
 mid=A+x*un(p)+y*un(h)
 end=A+x*un(span)
 M1=align(mv(basis1,u),mid-A)@basis1
 M2=align(mv(basis2,v),end-mid)@basis2
 return M1,M2,mid,end
def handLocal(w):
 return (T[w+1]+T[w+4]+T[w+7]+T[w+10])*.25-T[w]
def handBasis(w,direction,index):
 # rotate a hand by anatomical finger direction and thumb edge
 return swing(handLocal(w),T[w+1]-T[w+10],direction,index)
def pose2wrist(w,goal,M):return goal-mv(M,handLocal(w)*.73)
def bound(s):return np.clip(s,0,1)
class Performer:
 def __init__(self,dur,seed,variant=False,version=1,hz=30):
  self.hz=hz;self.n=round(dur*hz)+1;self.t=np.arange(self.n)/hz;self.z=self.t*0
  self.rng=np.random.default_rng(seed);self.variant=variant;self.version=version
  self.fingerResponse=version>=3
  self.natural=float(version>=1);self.extra=float(version>=2)
  self.D={i:np.broadcast_to(I,(self.n,3,3)).copy()for i in [0]+ids}
  self.chestLift=self.wave(.88)*.67;self.breath=np.sin(self.t*2*np.pi/3.81+self.rng.uniform(0,6.28))
  self.moves={}
 def wave(self,hz=1.):
  # Compact band-limited imperfections. Dissimilar motion on different axes. No white noise per frame.
  omega=hz*np.pi*2*self.rng.uniform([.32,.71,1.2],[.65,1.14,1.93])
  w=np.sin(self.t[:,None]*omega+self.rng.uniform(0,6.283,3))
  return (w@np.array([.78,.36,.14]))*self.natural
 def pulse(self,f=2.5):
  return self.wave(f)
 def V(self,x=0,y=0,z=0):return aim(self.z+x,y,z)
 def A(self,x=0,y=0,z=0):return turn(self.z+x,y,z)
 def spine(self,x,y,z,hip,back,chest,head,neck=None):
  self.root=self.V(x,y,z)
  self.hip=tuple(self.z+f for f in hip)
  self.head=tuple(self.z+f for f in head)
  self.chest=tuple(self.z+f for f in chest)
  hp,hy,hr=self.hip;cp,cy,cr=self.chest;px,py,pr=self.head
  if neck is None:
   neck=(.58*cp+.28*px+.77+.32*self.wave(1.1),.56*cy+.44*py,cr*.5+pr*.47)
  for j,ang in zip([1,2,3,4,5],[self.hip,back,self.chest,neck,self.head]):
   self.D[j]=self.A(*ang)
 def feet(self,left,right,angs=None,poles=None):
  # ankle centers in m. In fixed support use the actor's exact leg reach to cap pelvis elevation smoothly.
  if angs is None:angs=[(0,-10,1),(0,10,-1)]
  if poles is None:poles=[-12,12]
  self.goalFeet=[left,right];D=self.D
  for j,ank in zip([69,83],self.goalFeet):
   delta=mv(D[1],vec(j));h=self.root+delta
   lmax=mag(vec(j+1))+mag(vec(j+2))-.0011
   ceil=ank[:,1]-delta[:,1]+np.sqrt(np.maximum(1e-4,lmax**2-mag((h-ank)[:,[0,2]])**2))
   self.root[:,1]=softmin(self.root[:,1],ceil,.0047)
  self.p=chain(self.root,D)
  for j,ank,f,po in zip([69,83],self.goalFeet,angs,poles):
   A=self.p[j];s=-1 if j==69 else 1
   y=po+.31*self.hip[1]
   pole=mv(self.A(y=y),Z)
   D[j],D[j+1],_,_=ik(j,A,ank,pole,self.A(y=y),self.A(y=.48*y+.52*f[1]),margin=.00025,soft=0)
   D[j+2]=self.A(*f);D[j+3]=D[j+2]
  self.p=chain(self.root,D)
 def planted(self,gap=.18,stagger=.0,angle=10):
  self.feet(self.V(-gap/2,.077,stagger/2),self.V(gap/2,.077,-stagger/2),[(0,-angle,1),(0,angle,-1)])
 def shoulder(self,s,rise=0,reach=0):
  j=7 if s==-1 else 33
  # Preserve the corrected neutral rig shoulder line. Let the collar rotate as the shoulder girdle protracts.
  self.D[j-1]=self.D[3]@self.A(0,-s*reach,s*(rise+.42*self.breath+.24*self.wave(1.35)))
  self.p[j]=self.p[j-1]+mv(self.D[j-1],vec(j))
  return self.p[j]
 def fingers(self,s,curl=.33,press=0,openHand=0,flexLag=0.):
  j=9 if s<0 else 35
  c=bound(self.z+curl)
  for i in range(4):
   a=j+1+3*i
   g=(c+.018*self.wave(1.6))*(.72+i*.17)
   if flexLag:g=delay(g,flexLag*(i-1)*.013)
   f0=-s*((9+20*g)+press*7-5*openHand)
   f1=-s*((3+43*g)+press*4-4*openHand)
   f2=-s*(1+23*g+press*4)
   if flexLag:
    f1=delay(f1,.024*flexLag);f2=delay(f2,.043*flexLag)
   twist=(i-1.25)*(.68+openHand*2.45)
   self.D[a]=self.D[j]@self.A(twist,0,f0)
   self.D[a+1]=self.D[a]@self.A(0,0,f1)
   self.D[a+2]=self.D[a+1]@self.A(0,0,f2)
  self.D[j+13]=self.D[j]@self.A(6+openHand*8,-s*6,s*(4-press*11))
  self.D[j+14]=self.D[j+13]@self.A(2,-s*6,-s*(3+4*press))
  self.D[j+15]=self.D[j+14]@self.A(0,0,-s*(5+press*3))
 def softenHand(self,s,contact):
  w=9 if s<0 else 35
  # broad contact on thigh. Avoid hooking the index and middle fingers into the surface.
  for u in range(4):
   first=w+1+u*3
   for l in range(3):
    target=self.D[w]@self.A((u-1.45)*1.1,0,s*(8.3-1.64*u-l*1.31))
    self.D[first+l]=blend(self.D[first+l],target,contact)
  for i in [13,14,15]:
   self.D[w+i]=blend(self.D[w+i],self.D[w]@self.A(-19,-s*19,s*25),contact)
 def free(self,s,ang=0,spread=0,bend=0,swivel=0,lift=0,forward=0,bias=0,hand=0,curl=.32,weight=1):
  # Clearance at the actual neutral rig hip and wrist, with a small rotation component from thoracic turn.
  spread=spread+3.6
  bias=bias+.65
  # Euler hints follow the independent relaxed stance with lag from trunk accelerations
  j=7 if s<0 else 33;cp,cy,cr=self.chest
  self.shoulder(s,lift,forward)
  kin=self.natural
  lag=(delay(cy,.113)-cy)*kin
  twist=(cy*.93+lag*.73)*weight
  hp=self.hip[1]
  w1=.83*self.wave(.82)+.27*self.wave(2)+.28*self.breath
  u=ang+.71*w1
  D=self.D
  D[j]=self.A(5.8+u+.012*diff(delay(cp,.12))*kin,twist-s*(14.8+swivel),s*(-14.7+spread+.46*w1)+.37*cr)
  D[j+1]=self.A(-17.5+delay(u,.052*kin)-bend+.67*w1,twist-s*(31+swivel*1.1)+lag*.45,s*(-27.3+spread+bias)+cr*.28)
  D[j+2]=self.A(-3.5+delay(u,.094*kin)-bend*.74+hand+w1,twist-s*(22.5+swivel)+lag*.68,s*(-24.1+spread+bias)+cr*.34)
  # Wrist relaxation is independent of elbow flexion.
  wristRest=self.A(-5.3+2*delay(w1,.04),-s*(3.7+1.05*w1),s*(-2.8+1.17*w1))
  D[j+2]=D[j+2]@wristRest
  # Small changes in the relaxed grip lag the wrist load. The palm support and pinch controllers own their digits.
  residual=self.fingerResponse
  dist=.021*np.tanh(diff(u)/23)+.043*np.tanh(diff(cy)/49)*s if residual else 0
  self.fingers(s,curl+.024*w1+dist,flexLag=float(residual))
 def solveArm(self,s,target,pole,twist1,twist2,wrist,alpha=1,soft=.0018):
  j=7 if s<0 else 33
  q1,q2,el,w=ik(j,self.p[j],target,pole,twist1,twist2,margin=.0003,soft=soft)
  for k,m in zip([j,j+1,j+2],[q1,q2,wrist]):
   if np.isscalar(alpha) and alpha==1:self.D[k]=m
   else:self.D[k]=blend(self.D[k],m,alpha)
  self.err=mag(target-w)
  return self.err
 def finish(self):
  self.p=chain(self.root,self.D)
  q=pack(self.D,self.n)
  for k in ids:
   assert np.isfinite(self.D[k]).all()
  return self.root,q
 def record(self,**kwargs):
  self.moves.update({k:float(v)for k,v in kwargs.items()})
