"""Generic neutral rig planar gait. Units s, m, degrees. Inputs are intent and surface, never a motion clip.
Rhythm and rocker references in the walk case are our own earlier 02 generator, adapted to the new rig.
"""
from .actor import *

from scipy.interpolate import PchipInterpolator
from functools import lru_cache
from math import pi
sin,cos=np.sin,np.cos
def herm(keys,values,u):return PchipInterpolator(keys,values)(np.clip(u,keys[0],keys[-1]))
@lru_cache(None)
def solepart(s):
 # Approximate the underside of a plain foot with five support points.
 return np.array([[-.064,.04,0,0],[-.075,.023,0,0],[-.075,-.09,0,0],
                  [-.05,-.104,-.025,-.035],[-.05,-.104,-.017,-.062]])
def floor_pitch(s,pitch,toe):
 return -np.min(np.stack([cos(rad*pitch),sin(rad*pitch),cos(rad*toe),sin(rad*toe)],1)@solepart(s).T,axis=1)+.00033
def rocker(s,ang,toe):
 p=rad*ang;q=rad*toe
 heel=-.019*(1-cos(p))+.0752*sin(p)
 ball=.09666*(1-cos(p))+.05370*sin(p)+.0518*(1-cos(q))+.0215*sin(q)
 return np.where(ang<0,heel,ball)
def rollweight(u,r):
 # Retain rigid heel / ball anchors in stance. Relax the toe's lever during free swing.
 return md(1.-span(u,.548,.815,.854,.965),1.-span(u,.346,.571,.812,.923),r)
def footart(s,u,run,stepL):
 if not run:
  # Forefoot leaves the floor after rollover, the toe extends relative to the metatarsals.
  f=np.clip(.58+stepL*.65,.78,1.14)
  a=f*herm([0,.036,.102,.337,.396,.45,.486,.51,.54,.569,.625,.68,.731,.796,.856,.937,1.],[-14.4,-7.,0,0,2.,8.82,19.47,29.63,45.,54.,59.,50.,32.,10.,-1.3,-13.,-14.4],u)
  b=f*herm([0,.42,.48,.512,.54,.57,.592,.632,.662],[0.,.03,.92,5.2,15.8,30.35,39.,56,58],u)
  ab=a-np.maximum(0.,a-b)*(1.-step(u,.632,.676))
  lift=f*herm([0,.543,.561,.58,.60,.625,.68,.746,.802,.854,.91,.945,.962,.984,1.],[0,0,.0036,.010,.017,.028,.051,.042,.022,.018,.01966,.01631,.01337,.0068,0],u)
  adv=CubicSpline([.542,.598,.655,.71,.764,.814,.86,.90,.937,.972,1.],[0,.026,.11,.261,.470,.655,.806,.90794,.9655,.9958,1.],bc_type='clamped')(np.maximum(.542,u))
  flare=span(u,.55,.734,.825,.974)
 else:
  f=np.clip((stepL-.716)/.22,0.,1.)
  a=herm([0,.055,.142,.191,.25,.301,.335,.382,.48,.535,.64,.72,.815,.911,.967,1.],[-7.6,-.5,0,2.7,11.,24.,42.,58.,71.,74.,63.,38.,2.,-14.,-12.,-7.6],u)
  b=herm([0,.21,.265,.304,.34,.382,.425],[0.,.45,1.5,7.,19.,40.,59.],u)
  ab=a-np.maximum(0.,a-b)*(1.-step(u,.389,.478))
  lift=herm([0,.338,.38,.43,.54,.609,.684,.782,.845,.90,.958,.987,1.],[0,0,.027,.066,.121+.055*f,.124+.044*f,.112+.022*f,.087,.073,.0615,.0275,.006,0],u)
  adv=CubicSpline([.34,.42,.508,.587,.687,.765,.85,.913,.971,1.],[0, .026,.094,.212,.43,.611,.82,.93,.989,1.],bc_type='clamped')(np.maximum(.34,u))
  flare=span(u,.36,.548,.718,.948)
 return a,ab,lift,adv,flare
def cadence(speed,run):
 return np.clip(2.72+.36*(speed-2.21),2.43,3.02) if run else np.clip(1.89+(.606 if speed<=1.2 else 1.041)*(speed-1.2),1.46,2.21)
def path(x,s,beat,offset,stepL,run):
 cycle=2*stepL
 u=(beat if s>0 else beat+.5)%1.
 k=beat-u
 a,ab,lift,adv,flare=footart(s,u,run,stepL)
 yaw=s*((3.9 if run else 5.27)+1.45*flare+.47*md(sin(3.27*k),sin(3.27*(k+1)),adv))
 width=(.041 if run else .054)+.0017*md(cos(4.12*k),cos(4.12*(k+1)),adv)
 offsetZ=stepL*(.312 if run else .452)
 z=(k+adv-offset)*cycle+offsetZ
 dx=s*(width+(.029 if run else .032)*flare)
 pivot=rocker(s,a,ab)*rollweight(u,1. if run else .0)
 ankle=x.V(dx+pivot*sin(rad*yaw),floor_pitch(s,a,ab)+lift,z+pivot*cos(rad*yaw))
 return dict(ank=ankle,a=a,b=ab,yaw=yaw,lift=lift,u=u,pivot=pivot,adv=adv,pole=yaw*.55+s*(.8+flare*2.43),x0=dx,z0=z)
def place(x,legs):
 x.feet(*[o['ank'] for o in legs],angs=[(o['a'],o['yaw'],0) for o in legs],poles=[o['pole']for o in legs])
 for foot,o in zip([71,85],legs):x.D[foot+1]=x.A(o['b'],o['yaw'],0)
 x.p=chain(x.root,x.D)
 x.feetData=legs
def movearms(x,phi,act,run,sw,amp=1.,frozen=None,compact=0.):
 # Counter-rotation drives the shoulders; humerus and wrist turn later.
 for s in (-1,1):
  j=armkey(s);u=phi if s>0 else phi+pi
  q=(1+.043*s+.038*x.wave(.49)+.036*sw)*amp
  rise=s*.49*sw+.81*sin(u+.47)+.38*cos(2*u-.44)
  reach=2.6-(6.7 if run else 4.24)*cos(u-.246)*q
  x.free(s,ang=.11*sw,spread=.94+.86*act,bend=.38*sw,lift=rise*act,forward=reach*act)
  D=x.D
  if run:
   ua=13.7+8.2*compact+(30.7-6.36*compact)*cos(u-.25)*q+1.15*sin(2*u-.8)
   ba=84.+24.3*compact-(6.62-1.87*compact)*cos(u-.173)+3.31*sin(2.*u-.42)+3.*sw
   lateral=20.9-1.64*compact+4.15*cos(u-.172)*q+1.42*sin(2*u-.51)
   fa=12.8+7.96*compact+(30.6-6.6*compact)*cos(u-.449)*q-ba
   wa=11.8+7.81*compact+(29.8-6.26*compact)*cos(u-.69)*q-ba*.956
   inward=7.6+1.6*compact-(13.1-4.1*compact)*cos(u-.31)
   stretch=.431+.078*compact+.028*sin(u-.44)+.022*sw
  else:
   ua=3.97+14.64*cos(u-.304)*q+.75*sin(2.*u-.2)
   ba=15.-6.23*cos(u-.02)+.84*s+1.46*sw+.79*cos(2.*u+.28)
   lateral=17.94+1.61*cos(u-.12)+1.1*sin(2*u+.51)+.28*s
   fa=3.72+14.78*q*cos(u-.502)-ba+.72*sin(2.*u-.66)
   wa=5.94+14.3*q*cos(u-.695)-.876*delay(ba,.043*x.hz/30)+.71*sin(2.*u-.8)
   inward=3.92-6.4*cos(u-.372)
   stretch=.105+.079*act*(.5-.5*cos(u-.92))+.032*sw
  arm=x.V(s*sin(lateral*rad),-cos(lateral*rad)*cos(ua*rad),-cos(lateral*rad)*sin(ua*rad))
  fore=x.V(s*((.142 if run else .196)-.066*sin(-fa*rad)),-cos(fa*rad),-sin(fa*rad))
  palm=x.V(s*((.091 if run else .172)-.099*sin(-wa*rad)),-cos(wa*rad),-sin(wa*rad))
  twist=x.A(0,-s*inward,0)
  fore=mv(twist,unit(fore));palm=mv(twist,unit(palm))
  U=x.A(ua,-s*9.,-s*12.)
  F=x.A(fa,-s*(14+inward),-s*31.)
  if run:idx=x.V(-s*(.22+.14*sw),sin(-wa*rad),cos(wa*rad))
  else:idx=x.V(-s*(.28+.08*sw),sin(-wa*rad),cos(wa*rad))
  mats=[align(mv(U,vec(j+1)),arm)@U,align(mv(F,vec(j+2)),fore)@F,handBasis(j+2,palm,idx)]
  for i,m in enumerate(mats):D[j+i]=blend(D[j+i],m,act)
  x.hand[s]=val(1,bound(md(x.z+.064,stretch,act))) if run else bound(md(x.hand[s],stretch,act))
 x.p=chain(x.root,x.D)
def upper(x,phase,rootZ,h,weight,run,stride,extra=None,compact=0.):
 b=x.breath;sw=x.wave(.69);phi=phase
 a=weight
 p1=2.*phi
 if run:
  hip=(7.4+.96*sin(p1-.69),-8.96*cos(phi-.052)-.73*sin(p1+.46),3.54*sin(phi+.48))
  chest=(7.8+3.7*compact+.91*sin(p1-.69),(8.75+1.94*compact)*cos(phi-.446)-.74*sin(p1-.325),-2.91*sin(phi+.31))
  head=(2.34-1.92*compact+.72*sin(p1-.76),1.38*cos(phi-.81),-1.19*sin(phi-.24))
  side=.0147*sin(phi+.406)
 else:
  hip=(2.47+.9*sin(p1-.78),-7.47*cos(phi-.047)-.6*sin(p1+.3),3.05*sin(phi+.31)-.29*sin(p1))
  chest=(2.41+.56*sin(p1-.69),4.85*cos(phi-.317)+.48*sin(p1+.25),-1.825*sin(phi+.102))
  head=(1.2+.57*sin(p1-1.44),1.24*cos(phi-.86)+.91*sw,-.89*sin(phi-.49))
  side=.024*sin(phi-.136)+.0011*sin(p1-.62)
 pelvis=(md(1.6,hip[0],a)+.28*b,a*hip[1],a*hip[2])
 chest=(md(2.24,chest[0],a)+.34*b,a*chest[1]+.76*sw,a*chest[2])
 head=(md(1.1,head[0],a)+.34*b,a*head[1]+1.24*x.wave(.51),a*head[2]+.64*sw)
 if extra:chest,head=extra(x,chest,head)
 back=tuple(md(y,z,ratio)for y,z,ratio in zip(pelvis,chest,[.61,.445,.46]))
 x.spine(side*a+.0017*sw,h,rootZ,pelvis,back,chest,head)
def generate(speed=1.20,run=False,duration=4.,seed=342,offset=.72,extra=None,spm=None,hz=120,compact=0.):
 x=universal(duration,seed,hz);t=x.t
 rate=cadence(speed,run) if not spm else spm/60.
 stepL=speed/rate
 x.gait=dict(speed=speed,run=run,rate=rate,length=stepL,offset=offset,compact=compact)
 beat=offset+t*rate*.5+.0045*sin(2.3*t)+.0032*sin(4.13*t)
 phi=beat*2*pi
 legs=[path(x,s,beat,offset,stepL,run)for s in (-1,1)]
 z=(beat-offset)*2.*stepL
 if run:
  # Flight interval with a downward-curved apex. Grounded phase compresses and unloads the leg.
  u=beat%.5;stance=.338;air=.5-stance
  v=9.81*air*.5*2./rate;drop=(9.81/8.)*(air*2./rate)**2
  ctY=.859-.089*(stepL-.838)
  s=np.clip(u/stance,0,1)
  ht=ctY-v*stance*(2./rate)*sin(pi*s)/pi+(.0079-.0168*compact)*sin(pi*s)**2
  h=np.where(u<=stance,ht,ctY+drop*(1.-4.*((u-stance)/air-.5)**2))
  z=z-.0062*sin(2.*phi-.46)
 else:
  h=.8736-.01705*cos(2.*phi-.25)+.0008*sin(4.*phi-1.04)+.00065*sin(phi-.6)-(.092 if stepL<.635 else .131)*(stepL-.635)-.072*max(stepL-.635,0.)*cos(2.*phi-.012)
  z=z-.0032*sin(2.*phi-.25)
 x.aux.update(initialH=h,beat=beat)
 upper(x,phi,z,h+.00054*x.breath,x.z+1.,run,stepL,extra,compact)
 place(x,legs)
 movearms(x,phi,x.z+1.,run,x.wave(.74),(.96 if run else (.65+.55*stepL)),compact=compact)
 face(x,[.84,3.346],look=.023*x.wave(.62),read=.11+.058*arch(t,.28,1.46),brow=.09,talk=.094 if run else .069,smile=.33+.046*x.wave(.43))
 x.obj['_follow']=obj(x.V(.0,.0,z))
 return x
