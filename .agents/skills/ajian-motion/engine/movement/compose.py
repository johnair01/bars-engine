"""Overlapping timed motor envelopes on the open rig."""
from .retarget import np,R,axis,aim,knee,mv,norm,unit,tr,periodic,SIDES
from scipy.ndimage import gaussian_filter1d
rad=np.pi/180
def step(t,a,b):
 u=np.clip((t-a)/(b-a),0,1)
 return u*u*u*(10+u*(-15+6*u))
def spin(k,a):
 return axis(np.eye(3)[k],np.asarray(a)*rad)
def orient(x,y,z):
 return spin(1,y)@spin(0,x)@spin(2,z)
def mix(a,b,w):
 return a@R.from_rotvec(R.from_matrix(tr(a)@b).as_rotvec()*w[:,None]).as_matrix()
def side(s):
 if s not in ['left','right']:raise ValueError('side must be left or right')
 return 1 if s=='right' else -1
def bounded(x,a,b,k):
 if type(x) not in (float,int) or not a<=x<=b:raise ValueError(f'{k} must be within {a}..{b}')
 return x
def schema(x,allowed):
 if not isinstance(x,dict)or set(x)-set(allowed.split()):raise ValueError('unknown fields '+str(set(x)-set(allowed.split())))
PARAMS={'look':'yaw pitch roll','nod':'amount cycles','shake':'amount cycles','bow':'amount','shift':'side amount',
        'wave':'side cycles size yaw','arm':'side lift spread bend twist wrist roll',
        'squat':'depth','walk':'count stride side','rotate':'joint xyz'}
def compile_motion(spec,rig):
 schema(spec,'label events seconds')
 duration=bounded(spec['seconds'],1.2,18,'seconds')
 label=spec['label']
 if not isinstance(label,str) or not 0<len(label)<=32 or any(x in label for x in '<>&"'):raise ValueError('plain text label needed')
 n=round(60*duration)+1;t=np.linspace(0,duration,n);a=rig['rest'];parents=rig['parent'];ids=rig['ids']
 q=np.broadcast_to(rig['neutral'],(n,221)).copy()
 bind=R.from_quat(rig['r']).as_matrix()
 base=np.tile(np.eye(3),(87,1,1))
 for num,j in enumerate(ids):base[j]=base[parents[j]]@bind[parents[j]]@R.from_quat(q[0,3+4*num:7+4*num]).as_matrix()@bind[j].T
 D=np.broadcast_to(base,(n,87,3,3)).copy()
 zero=np.zeros(n);breath=np.sin(2*np.pi*t/duration);sway=np.sin(4*np.pi*t/duration)
 yaw,pitch,roll,nod,bow,shift,depth,gaze,blink,smile,tilt,speed=[zero.copy()for _ in range(12)]
 arms=[];custom=[];walk=None
 if not spec['events']:raise ValueError('events required')
 for ev in spec['events']:
  k=ev['kind']
  if k not in PARAMS:raise ValueError('unsupported event '+k)
  schema(ev,'kind at duration '+PARAMS[k])
  at=bounded(ev['at'],.01,duration-.1,'at');end=at+bounded(ev['duration'],.13 if k=='blink'else .42,duration,'duration')
  if end>duration-.009:raise ValueError('leave time before the last frame')
  span=end-at
  def gate(lag=0,f=.31):
   return step(t,at+lag*span,at+(f+lag)*span)-step(t,end-(f-lag)*span,end+lag*span)
  u=np.clip((t-at)/span,0,1);w=gate()
  def val(name,default,lo,hi):return bounded(ev.get(name,default),lo,hi,name)
  if k=='look':
   y=val('yaw',25,-68,68);p=val('pitch',0,-20,40)
   gaze-=y/47*(gate(-min(.14,at/span*.94),.14)-.82*gate(0,.36))
   yaw+=y*gate(0,.36);pitch+=p*w;roll+=val('roll',0,-15,15)*w
   tilt+=.34*y*gate(min(.072,(duration-end)/span*.91),.38)
  if k in ('nod','shake'):
   cycles=val('cycles',1,1,3)
   if int(cycles)!=cycles:raise ValueError('nod and shake need a whole cycle count')
   if cycles/span>2.4:raise ValueError('head gesture too fast')
   if k=='nod':nod+=val('amount',10,2,22)*np.sin(np.pi*cycles*u)**2
   else:yaw+=val('amount',14,3,30)*np.sin(2*np.pi*cycles*u)*gate(0,.23)
  if k=='bow':bow+=val('amount',19,3,36)*gate(0,.42)
  if k=='shift':shift+=side(ev['side'])*val('amount',.035,0,.064)*w
  if k=='squat':depth+=val('depth',.29,.05,.40)*gate(0,.415)
  if k=='smile':smile+=val('amount',.34,0,.6)*w
  if k=='blink':blink=np.maximum(blink,gate(0,.45))
  if k=='walk':
   if walk is not None:raise ValueError('one walking passage per clip')
   count=val('count',2,2,14)
   if int(count)!=count or not .42<=span/count<=.92:raise ValueError('walk step must last 0.42..0.92 seconds')
   if at<.24 or duration-end<.28:raise ValueError('leave 0.24 s before and 0.28 s after walking')
   walk=(at,span/count,int(count),val('stride',.39,.15,.54),side(ev.get('side','right')))
  if k in ('wave','arm'):
   if span<.86:raise ValueError('allow at least 0.86 seconds for an arm gesture')
   arms.append((side(ev['side']),k,ev,span,u,gate(0,min(.4,.55/span))))
  if k=='rotate':
   joint=ev['joint'];vec=np.asarray(ev['xyz'],float)
   if type(joint)!=int or joint not in [2,3,4,5,6,7,8,9,32,33,34,35] or vec.shape!=(3,)or np.max(abs(vec))>65:raise ValueError('unsupported joint override')
   custom.append((joint,vec,w))
 if np.max(depth)>.405 or np.max(abs(yaw))>78:raise ValueError('overlapping motions exceed range')
 feet={};gap={};travel=zero.copy();load=zero.copy();phase=zero.copy();bob=zero.copy();move=zero.copy()
 for _,_,_,s in SIDES:
  feet[s]=np.column_stack((zero+s*.091,zero,zero-s*.024));gap[s]=zero.copy()
 if walk:
  at,dt,count,stride,lead=walk
  prev={-1:0.,1:0.}
  for i in range(count):
   s=lead*(-1)**i;beg=at+i*dt;stop=beg+.91*dt
   progress=step(t,beg,stop);r=np.clip((t-beg)/(stop-beg),0,1)
   dest=min(i+1,count-1)*stride
   pulse=np.sin(np.pi*r)**2
   feet[s][:,2]+=(dest-prev[s])*progress;prev[s]=dest
   feet[s][:,0]+=s*.008*pulse
   gap[s]+=(.051 if 0<i<count-1 else .038)*pulse
   load-=s*.046*(step(t,beg-.24,beg+.30*dt)-step(t,stop-.22,stop+.12))
   phase+=s*(dest-(0 if i<2 else (i-1)*stride))*progress
   bob+=.016*pulse
  travel=gaussian_filter1d((feet[1][:,2]+feet[-1][:,2])*.5,dt*15,mode='nearest')
  travel-=travel[0];travel*=((count-1)*stride)/travel[-1]
  phase=gaussian_filter1d(phase,.094*60)/stride
  move=step(t,at-.22,at+.32)-step(t,at+dt*count-.31,at+dt*count+.24)
  load*=step(t,0,.15)-step(t,duration-.13,duration)
  phase*=move
 speed=travel[-1]/duration
 root=np.column_stack((.001+.003*sway+shift+load,.904+.0016*breath-.021*move+bob-depth-.00033*bow,travel-.011-.0026*bow-.27*depth))
 D[:,1]=orient(1.5+.23*breath+depth*43+.32*bow,.2+.18*tilt-5*phase,-36*load-23*shift)
 D[:,3]=orient(2.15+.42*breath+3.6*move+depth*72+bow+.09*nod,.32+tilt+6*phase,roll*.29+18*shift+22*load)
 D[:,2]=mix(D[:,1],D[:,3],zero+.54)
 D[:,5]=orient(1.2+pitch+nod+.72*bow+depth*22+.31*breath,.43+yaw+1.4*phase,roll+.42*sway)
 D[:,4]=mix(D[:,3],D[:,5],zero+.48)
 # Keep the ankle targets in world space. Smooth the attainable hip ceiling before solving knees.
 limit=root[:,1].copy();legs=[]
 for k,(_,_,l,s)in enumerate(SIDES):
  F=feet[s];f=l+2;F[:,1]=rig['sole'][k,30]+gap[s];H=D[:,1]@(a[l]-a[1])
  A=norm(a[l+1]-a[l]);B=norm(a[l+2]-a[l+1])
  xz=(root+H-F)[:,[0,2]]
  cap=F[:,1]+np.sqrt(np.maximum(0,(A+B-.0014)**2-(xz*xz).sum(1)))-H[:,1]
  limit=np.minimum(cap,limit);legs.append((l,H,F,A,B,s))
 for _ in range(3):limit=np.minimum(limit,periodic(limit,1.45))
 root[:,1]=limit
 for l,H,F,A,B,s in legs:
  X=root+H
  pole=np.stack([s*(.145+depth*.41),zero+.05,zero+1],1)
  K=knee(X,F,pole,A,B)
  for j,seg in ((l,K-X),(l+1,F-K)):
   D[:,j]=aim(base[j]@(a[j+1]-a[j]),seg)@base[j]
 # Give the free hand a delayed response to gait, breathing and weight transfer.
 for _,k,l,s in SIDES:
  j=k+1
  D[:,k]=D[:,3]@spin(2,s*(.4*breath+depth*6))
  lift=s*phase*15-99*depth-.25*bow
  a0=orient(lift,-.12*tilt,s*(.7*breath+depth*11))
  a1=orient(lift-2*move-64*depth,-.18*tilt,s*(.82*sway+depth*4))
  D[:,j]=a0@base[j];D[:,j+1]=a1@base[j+1];D[:,j+2]=a1@base[j+2]
  q[:,214+int(s>0)]=.071+.018*sway
 for s,k,e,span,u,w in arms:
  j=7 if s<0 else 33
  def param(key,default,lo,hi):return bounded(e.get(key,default),lo,hi,key)
  if k=='wave':
   size=param('size',.64,.1,1);cycles=param('cycles',1.45,.25,5)
   if cycles/span>1.8:raise ValueError('wave too fast')
   face=param('yaw',0,-60,60)
   y=(u-.18)/.64;v=np.sin(2*np.pi*cycles*y)*w;v2=np.sin(2*np.pi*(cycles*y-.067))*w
   lift=22+39*size+1.55*v;z=5+7*(1-size)
   up=np.stack([s*np.sin(rad*lift),-np.cos(rad*lift)*np.cos(rad*z),np.cos(rad*lift)*np.sin(rad*z)],1)
   A=orient(4-18*size,.13*face-s*15,s*(lift-24.5))
   A=aim(A@(a[j+1]-a[j]),mv(spin(1,.13*face),up))@A
   beta=109.+45.67*size+1.56*v2;sw=3-9*size+(5.8+4.6*size)*v
   def pointing(b,e):
    return mv(spin(1,.31*face),np.stack([s*np.sin(e*rad),-np.cos(e*rad)*np.cos(b*rad),np.cos(e*rad)*np.sin(b*rad)],1))
   fore=pointing(beta,sw);palm=pointing(beta+10+4.5*size,sw+6.2*v2-2.6)
   index=mv(spin(1,face*.77),np.stack([zero-s,-.136+.043*v2,zero+.013],1))
   index=unit(index-(index*palm).sum(1)[:,None]*palm)
   rest=np.array([[s*.79697418,s*.03043705,s*.60324615],[.59409165,.14077789,-.79198289],[-.10902934,.98957318,.0941139]])
   hand=np.stack([s*np.cross(index,palm),index,palm],-1)@rest.T
   F=orient(-beta,.31*face-s*11,-s*(37.8-sw))
   F=mix(aim(F@(a[j+2]-a[j+1]),fore)@F,aim(hand@(a[j+2]-a[j+1]),fore)@hand,zero+.39)
   q[:,214+int(s>0)]=12+.9*(.035+.83*w)
   D[:,j-1]=D[:,j-1]@orient(zero,-s*6*w,s*3*w)
   # Blend wrist locally so the forearm can lead without the palm folding backward.
   rel=tr(D[:,j+1])@D[:,j+2]
   D[:,j]=mix(D[:,j],A,w)
   D[:,j+1]=mix(D[:,j+1],F,w)
   D[:,j+2]=D[:,j+1]@mix(rel,tr(F)@hand,w*w)
  else:
   A=orient(-param('lift',25,-30,115)*w,zero,s*param('spread',10,-10,70)*w)
   B=A@orient(-param('bend',18,-5,95)*w,-s*param('twist',0,-52,52)*w,zero)
   H=B@orient(-param('wrist',0,-30,30)*w,zero,s*param('roll',0,-30,30)*w)
   for i,M in enumerate((A,B,H)):D[:,j+i]=M@D[:,j+i]
 for j,v,w in custom:
  Q=orient(*(w*ang for ang in v))
  for k in ids:
   p=k
   while p>0 and p!=j:p=parents[p]
   if p==j:D[:,k]=Q@D[:,k]
 q[:,:3]=root
 q[:,207:214]=np.stack([blink,blink*.995,.105+.08*np.abs(gaze),np.clip(gaze,-.73,.73),np.clip(.075+pitch*.014,-.18,.72),zero+.065,.315+smile+.012*breath],1)
 P=np.zeros((n,len(a),3))
 for j in range(1,len(a)):
  i=parents[j]
  P[:,j]=root if j==1 else P[:,i]+D[:,i]@(a[j]-a[i])
  if j not in ids:D[:,j]=D[:,i]
 for num,j in enumerate(ids):
  i=parents[j]
  local=bind[i].T@tr(D[:,i])@D[:,j]@bind[j]
  x=R.from_matrix(local).as_quat()
  x[1:]*=np.cumprod(np.where((x[1:]*x[:-1]).sum(1)<0,-1.,1.))[:,None]
  q[:,3+4*num:7+4*num]=x
 if not np.isfinite(q).all():raise ValueError('non-finite channel')
 seam=norm((P[-1,ids]-P[0,ids])-[0,0,travel[-1]]).max()
 if seam>.00003:raise ValueError('leave more rest time at start or end')
 Q=q[:,3:207].reshape(n,-1,4)
 if ((Q[1:]*Q[:-1]).sum(2)<np.cos(rad*15)).any():raise ValueError('joint turns too quickly, lengthen affected event')
 return dict(q=q,p=P,D=D,duration=duration,speed=speed,clearance=np.stack([gap[-1],gap[1]],1),follow=travel.tolist(),label=label)

def author(scene):
 from . import rig as g
 from .format import rows
 from .actor import universal
 x=universal(1,7)
 x.spine(0.,.9,0.,*[ (0.,0.,0.) for _ in range(4)])
 x.planted()
 for s in (-1,1):
  x.free(s)
 _,rot=x.finish()
 rig=dict(rest=g.T,ids=g.ids,parent=g.par,r=R.from_matrix(g.B).as_quat(),
          neutral=np.r_[0.,.9,0.,rot[0].ravel(),np.zeros(14)],sole=np.full((2,31),.075))
 out=compile_motion(scene,rig)
 return dict(duration=scene['seconds'],poses=rows(out['q'][:,:207]))
