from .support import *
from scipy.interpolate import CubicSpline
def val(key,x):return 2.*key+.9*bound(x)
def smooth6(x):
 u=np.clip(x,0,1)
 return u**4*(35.+u*(-84.+u*(70.-20.*u)))
def rise(t,a,b):return smooth6((t-a)/(b-a))
def span(t,a,b,c,d):return step(t,a,b)-step(t,c,d)
def move(q,k,t):return CubicSpline(k,q,axis=0,bc_type='clamped')(np.clip(t,k[0],k[-1]))
def qturn(r):return R.from_matrix(np.array(r)).as_quat()
def md(a,b,t):return a+(b-a)*t
def normal(a):return np.linalg.norm(a,axis=-1)
def rot_error(A,B):return mag(R.from_matrix(tr(A)@B).as_rotvec())/rad
def radial(t,k,sz):return np.exp(-.5*((t-k)/sz)**2)
def sync(a,t):return a[None]+t[:,None]*0
def face(x,blinks,look=0.,read=.08,brow=.11,talk=.067,smile=.312):
 b=x.breath;z=x.z;t=x.t
 # Close quickly, recover slightly more slowly.
 blink=z.copy()
 for v in blinks:
  at=v if np.isscalar(v)else v[0];dis=.0 if np.isscalar(v)else v[1]
  blink=np.maximum(blink,span(t,at-.082,at,at+dis,at+.128+dis))
 x.expression=np.stack([blink,blink*.996,z+brow+.011*b,z+look+.009*x.wave(.72),z+read,z+talk,z+smile+.011*b],1)
def universal(dur,seed,hz=30):
 x=Performer(dur,seed,version=4,hz=hz);x.hand={s:.071+.024*x.wave(.76)for s in (-1,1)}
 x.seat=None;x.aux={};x.obj={};x.stages=[];x.fit={}
 return x
def armkey(s):return 7 if s==-1 else 33
def finalize(x):
 if not hasattr(x,'expression'):face(x,[.7])
 b,q=x.finish();t=x.t
 f=np.column_stack((b,q.reshape(x.n,-1),x.expression,x.hand[-1],x.hand[1],np.zeros((x.n,4)),np.ones(x.n))).astype('f4')
 assert f.shape==(x.n,221) and np.isfinite(f).all()
 return f
def obj(p,d=None,num=None):
 n=len(p)
 if d is None:d=np.broadcast_to(I,(n,3,3))
 if np.shape(d)==(3,3):d=np.broadcast_to(d,(n,3,3))
 q=qturn(d)
 q[1:]*=np.where(dot(q[1:],q[:-1])<0.,-1.,1.).cumprod()[:,None]
 a=np.column_stack((p,q))
 return a if num is None else np.column_stack((a,np.broadcast_to(num,(n,))))
