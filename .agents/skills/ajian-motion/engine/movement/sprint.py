"""Original sprint. World +Z track, +X athlete right, +Y up, metres.
A continuous centre trajectory drives time-varying footfalls. Each support keeps
its contact, then the free foot loops from extension through heel recovery back
to the next touchdown under the body. No keyframes imported from a game."""
from .actor import *
from . import locomotion as locomotor
from scipy.interpolate import CubicSpline, PchipInterpolator
from scipy.special import expit
from math import pi
sin,cos=np.sin,np.cos
def blend1(a,b,x):return a+(b-a)*x
def ease(t):return expit((np.asarray(t)-.29)/.525)
def integral(t):
 w=(np.asarray(t)-.29)/.525
 return .525*(np.logaddexp(0.,w)-np.logaddexp(0.,-.29/.525))
def tempo(t):
 return 3.71+.82*ease(t)+.027*sin(5.1*t+.84)
def rate(t):
 return 3.16+5.30*ease(t)+.048*sin(2.34*t-.105)
def zpos(t):
 return 3.16*t+5.30*integral(t)-.048*cos(2.34*t-.105)/2.34
def step_time(t):return -.04+3.71*t+.82*integral(t)-.027*cos(5.1*t+.84)/5.1
def solve_time(j):
 t=j/4.48
 for _ in range(10):t=t+(j-step_time(t))/tempo(t)
 return t
def support(t):return .0966+.058*(1.-ease(t))+.00058*sin(t*4.39+.63)
def ready(t):return np.clip((ease(t)-.365)/.635,-.67,1.0)
def sp0(t):return 1.-ready(t)
def basic(t):return .8595-.047*sp0(t)+.00071*sin(t*5.32-.422)
def vertical(t):
 # Gravity arc between successive contacts with velocity-continuous stance spring.
 j=np.floor(step_time(t));a=solve_time(j);b=solve_time(j+1)
 span=b-a;ct=support(a);s=(t-a)/ct;flight=span-ct
 q=t-a-ct
 fall=9.81*.5*q*(flight-q)
 depth=.5*9.81*flight*ct/pi
 ground=-depth*sin(s*pi)-(.0033+.0062*sp0(t))*sin(s*pi)**2
 return basic(t)+np.where(s<1,ground,fall)
def build_trunk(x):
 t=x.t;cycles=step_time(t);phi=pi*cycles;a=sp0(t)
 hip=(7.2+9.85*a+.83*sin(2.*phi+.14)+.31*x.breath,
      -8.25*cos(phi+.38)-.43*sin(2*phi+.38)+.28*x.wave(.48),2.81*sin(phi+.25))
 chest=(12.41+18.05*a+1.07*sin(2.*phi-.39)+.55*x.breath,
        (11.35+.97*a)*cos(phi+.824)-.82*sin(2.*phi+.1)+1.07*x.wave(.65),
        -3.5*sin(phi+.79)+.31*sin(2*phi+.3))
 head=(2.51+8.84*a+.64*sin(2*phi-1.14)+.77*x.wave(.9),
       1.89*cos(phi+.34)+1.44*x.wave(.63),-1.18*sin(phi+.16)+.57*x.wave(.66))
 neck=tuple(a*.5+b*.5 for a,b in zip(chest,head))
 back=tuple(a*.51+b*.49 for a,b in zip(hip,chest))
 x.spine(.0131*sin(phi+.76)+.0007*sin(2*phi-.6)+.0022*x.wave(.61),vertical(t),zpos(t),hip,back,chest,head,neck)
 x.aux.update(phi=phi,coord=cycles)
 x.p=chain(x.root,x.D)
def plant(t,t0,side):
 r=(t-t0)/support(t0);drive=sp0(t0)
 # Forefoot landing, tiny elastic lowering, then pronounced push from the toes.
 heel=CubicSpline([0,.10,.23,.36,.54,.69,.83,1],[9.4+6*drive,5.+3*drive,3.6+3*drive,5.6+3*drive,13.3+3*drive,29.8+1.8*drive,54.+drive,77.8+1.6*drive])(r)
 toe=CubicSpline([0,.16,.32,.56,.72,.86,1],[3.4+3*drive,.37,.06,.38,2.5,13.4,39.7+3*drive])(r)
 yaw=side*(3.0+.33*drive+.68*sin(t0*3.63))
 aimX=.043+.0083*drive+.001*sin(t0*2.3)
 # Placement under the accelerating COM changes from the low drive to top speed.
 aimZ=.2475-.143*drive+.0019*sin(t0*4.23)
 rocker=locomotor.rocker(side,heel,toe)
 ankle=np.stack([side*aimX+rocker*sin(yaw*rad),locomotor.floor_pitch(side,heel,toe)+.00035,
   zpos(t0)+aimZ+rocker*cos(yaw*rad)],-1)
 return ankle,heel,toe,np.zeros_like(heel)+yaw
def flight(x,idx,start,nextstrike,side,j):
 t=x.t[idx];off=start+support(start);dur=nextstrike-off
 u=(t-off)/dur;eps=.00012
 le,ae,be,ye=plant(np.array([off-eps,off]),start,side)
 ri,ai,bi,yi=plant(np.array([nextstrike,nextstrike+eps]),nextstrike,side)
 drive=sp0(.5*(off+nextstrike));x0=x.p[j]
 tv=np.array([.079,.17,.25,.36,.48,.56,.638,.727,.794,.862,.928])
 time=off+tv*dur
 thigh=np.array([-28.,-24.,-16.,3.,34.,53.,65.,69.,66.4,57.,44.])
 knee=np.array([40.,71.,103.,136.,144.,128.,108.,79.,58.,39.,26.])
 thigh+=drive*np.array([-3.,-2.,0.,.7,1.5,1.,-.5,-1.,-1.2,-3.,-5.65])
 knee+=drive*np.array([4.,2.,0.,-3.,-6.,-5.,-4.,0.,3.,9.,17.])
 shin=thigh-knee
 L1=mag(vec(j+1));L2=mag(vec(j+2))
 vert=(L1*cos(thigh*rad)+L2*cos(shin*rad))
 fore=(L1*sin(thigh*rad)+L2*sin(shin*rad))
 heights=np.interp(time,x.t,x0[:,1])-vert
 steps=np.interp(time,x.t,x0[:,2])-zpos(time)+fore
 # Interpolate using the closed-form trunk at off-limits times during first and last stride.
 invalid=(time<x.t[0])|(time>x.t[-1])
 if invalid.any():
  heights[invalid]=vertical(time[invalid])+.002-vert[invalid]
  steps[invalid]=fore[invalid]+.005+.01*cos(pi*step_time(time[invalid]))*side
 width=side*(np.array([.055,.065,.074,.082,.079,.072,.067,.059,.052,.046,.043])+.007*drive)
 left=le.copy();right=ri.copy();left[:,2]-=zpos(np.array([off-eps,off]));right[:,2]-=zpos(np.array([nextstrike,nextstrike+eps]))
 spline=CubicSpline(np.r_[0,tv,1],np.vstack([left[-1],np.stack([width,heights,steps],1),right[0]]),bc_type=((1,(left[1]-left[0])*dur/eps),(1,(right[1]-right[0])*dur/eps)))
 a=spline(u);a[:,2]+=zpos(t)
 def smooth(k,v,l,r):
  return CubicSpline(np.r_[0,k,1],np.r_[l[1],v,r[0]],bc_type=((1,(l[1]-l[0])*dur/eps),(1,(r[1]-r[0])*dur/eps)))(u)
 pitch=smooth([.07,.175,.273,.377,.48,.577,.68,.756,.845,.934],[92.,105.,114.,107.,81.,53.,27.,8.,-7.,-1.],ae,ai)
 toe=smooth([.061,.15,.264,.377,.48,.58,.68,.772,.84,.928],[80.,104.,113.,107.,81.,52.,27.,5.,-7.,-3.5],be,bi)
 yaw=smooth([.20,.44,.683,.86],side*np.array([6.35,8.91,3.89,2.31]),ye,yi)
 floor=locomotor.floor_pitch(side,pitch,toe)+.00035
 gap=np.hypot(np.maximum(0.,a[:,1]-floor), (.012+.038*max(0.,drive))*np.minimum((1.-u)/.07,1.)**2 * step(u,.712,.871))
 # C1 join for the final centimetres of pre-contact.
 a[:,1]=floor+np.where(gap<.009, .009*(np.maximum(gap,0)/.009)**2*(2.-np.maximum(gap,0)/.009),gap)
 return a,pitch,toe,yaw
def leg(x,s,j):
 n=x.n;t=x.t;q=x.aux['coord'];m=np.floor(q).astype(int)
 origin=m-(m-(0 if s==1 else 1))%2
 ankle=np.zeros((n,3));a=x.z.copy();b=x.z.copy();yaw=x.z.copy();hold=np.zeros(n,'?')
 for k in np.unique(origin):
  start=solve_time(k);nxt=solve_time(k+2)
  stance=(origin==k)&(t<start+support(start));swing=(origin==k)&~stance
  if np.any(stance):
   ankle[stance],a[stance],b[stance],yaw[stance]=plant(t[stance],start,s)
   hold[stance]=True
  if np.any(swing):
   ankle[swing],a[swing],b[swing],yaw[swing]=flight(x,swing,start,nxt,s,j)
 lifted=ankle[:,1]-locomotor.floor_pitch(s,a,b)
 return dict(ank=ankle,a=a,b=b,yaw=yaw,pole=s*(3.31+1.53*np.cos(q*pi-1.17)*s)-.11*x.hip[1],lifted=lifted,hold=hold)
def arms(x):
 phi=x.aux['phi'];drive=sp0(x.t);breath=x.breath
 for s in (-1,1):
  j=armkey(s);u=phi if s>0 else phi+pi
  a=u+1.075-.053*drive
  irregular=.48*x.wave(.64)+.54*sin(2*a+.2)
  # Pulling the elbow back, then rotating the collar before driving the hand forward.
  reach=2.12-10.52*cos(a+.093)+.45*breath
  rise=.97-1.67*cos(a+.33)+.57*irregular
  x.free(s,lift=rise,forward=reach,curl=.15)
  rot=(1+.021*s+.021*x.wave(.43))
  ua=6.43+8.64*drive+(49.56+1.68*drive)*rot*cos(a)+1.44*irregular
  ba=87.94+5.84*drive-25.6*cos(a-.043)+4.36*sin(2*a+.132)+3.4*irregular
  fa=ua-ba
  wa=fa+.67+4.1*sin(a-.32)+1.2*irregular
  clear=step(cos(a+.12),-.194,.671)*(.885-.164*sin(a))
  lateral=4.35*clear+18.+3.23*cos(a-.03)+1.55*sin(a+.5)+.48*irregular
  inward=7.76-11.6*cos(a-.22)
  arm=x.V(s*sin(lateral*rad),-cos(lateral*rad)*cos(ua*rad),-cos(lateral*rad)*sin(ua*rad))
  fore=x.V(s*(.048+.165*clear-.044*sin(-fa*rad)),-cos(fa*rad),-sin(fa*rad))
  palm=x.V(s*(.06+.121*clear-.036*sin(-wa*rad)),-cos(wa*rad),-sin(wa*rad))
  twist=x.A(0,-s*inward,0)
  fore=mv(twist,unit(fore));palm=mv(twist,unit(palm))
  U=x.A(ua,-s*9.,-s*12.)
  F=x.A(fa,-s*(14+inward),-s*31.)
  idx=mv(twist,x.V(-s*(.28+.036*irregular),sin(-wa*rad),cos(wa*rad)))
  mats=[align(mv(U,vec(j+1)),arm)@U,align(mv(F,vec(j+2)),fore)@F,handBasis(j+2,palm,idx)]
  for i,m in enumerate(mats):x.D[j+i]=m
  x.hand[s]=val(1,bound(.44+.075*sin(a-.316)+.008*breath))
 x.p=chain(x.root,x.D)
def race(hz=120,dur=5.4):
 pad=.6
 x=universal(dur+2*pad,18043,hz);x.t-=pad
 build_trunk(x)
 legs=[leg(x,s,j)for s,j in ((-1,69),(1,83))]
 held=x.root[:,1].copy()
 locomotor.place(x,legs);x.aux['h0']=held
 arms(x)
 t=x.t;phi=x.aux['phi']
 face(x,[1.247,4.237],look=.014*x.wave(.58),read=.021+.17*sp0(t),brow=.03+.020*sin(2*t),talk=.257+.025*sin(phi*2.-.45)+.071*sin(7.1*t+.56)+.057*step(t,1.,3.),smile=.136+.021*cos(t*3.24))
 x.obj['_follow']=obj(x.V(0.,0.,zpos(t)))
 x.stages=[[.0,'Drive'],[1.97,'Sprint']]
 x.root[:,2]-=0.
 # Discard pre-roll after the second swing can resolve its next contact.
 def crop(d):
  if isinstance(d,dict):return {k:crop(y)for k,y in d.items()}
  if isinstance(d,tuple):return tuple(crop(y)for y in d)
  if isinstance(d,list):return [crop(y)for y in d]
  if isinstance(d,np.ndarray) and d.ndim and len(d)==x.n:return d[round(pad*hz):round((pad+dur)*hz)+1].copy()
  return d
 for k,v in vars(x).items():setattr(x,k,crop(v))
 x.n=len(x.t);x.t=np.arange(x.n)/hz
 return x
