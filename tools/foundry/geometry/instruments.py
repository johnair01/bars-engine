"""Pure constructors inherited from Bare Mountain map generator; metres."""
import math
import re

RISER = 6 / 35
TREAD = .28
LANDING = 1.8

def number(v):
    if type(v) not in (int, float) or not math.isfinite(v) or abs(v) > 1000:
        raise ValueError("invalid bounded coordinate")
    return v

def identity(v):
    if not isinstance(v, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,80}", v):
        raise ValueError("invalid identifier")
    return v

def rect(x0,z0,x1,z1):
    for v in (x0,z0,x1,z1): number(v)
    if x0 >= x1 or z0 >= z1: raise ValueError("empty rectangle")
    return dict(x0=x0,z0=z0,x1=x1,z1=z1)

def slab(id,x0,z0,x1,z1,top,role,base=0):
    if number(top)<number(base): raise ValueError("reversed height")
    return dict(id=identity(id),kind="slab",**rect(x0,z0,x1,z1),y0=base,top=round(top,4),role=identity(role))

def disc(id,x,z,r,top,role):
    if number(r)<=0 or number(top)<0: raise ValueError("invalid disc")
    return dict(id=identity(id),kind="disc",x=number(x),z=number(z),r=r,y0=0.,top=round(top,4),role=identity(role))

def ramp(id,x0,z0,x1,z1,axis,ya,yb,role="ramp"):
    b=rect(x0,z0,x1,z1)
    if axis not in ("+x","-x","+z","-z"): raise ValueError("axis")
    run=x1-x0 if axis[1]=="x" else z1-z0
    if number(ya)<0 or number(yb)<=ya or (round(yb,4)-round(ya,4))/run>1/8+1e-9: raise ValueError("ramp grade or height")
    return dict(id=identity(id),kind="ramp",**b,axis=axis,ya=round(ya,4),yb=round(yb,4),y0=0.,role=identity(role))

def blocker(id,x0,z0,x1,z1,y0,y1,role):
    if number(y0)>=number(y1): raise ValueError("empty blocker")
    return dict(id=identity(id),kind="blocker",**rect(x0,z0,x1,z1),y0=y0,y1=y1,role=identity(role))

def stair(id,across,start,axis,y0,flights=(18,17)):
    identity(id)
    if axis not in ("+x","-x","+z","-z"): raise ValueError("axis")
    if not isinstance(across,(list,tuple)) or len(across)!=2 or number(across[0])>=number(across[1]): raise ValueError("width")
    if not isinstance(flights,(list,tuple)) or not 1<=len(flights)<=8 or any(type(n) is not int or not 1<=n<=100 for n in flights) or sum(flights)>200: raise ValueError("flights")
    pos,y=number(start),number(y0)
    if y<0: raise ValueError("negative stair base")
    sign=1 if axis[0]=="+" else -1
    solids=[]; k=0
    def append(name,length,role):
        nonlocal pos
        end=pos+sign*length
        lo,hi=sorted((round(pos,4),round(end,4)))
        a,b=across
        bounds=(lo,a,hi,b) if axis[1]=="x" else (a,lo,b,hi)
        solids.append(dict(slab(name,*bounds,y,role),stair=id))
        pos=end
    for i,n in enumerate(flights):
        for _ in range(n):
            y+=RISER
            append(f"{id}-t{k:02d}",TREAD,"stair"); k+=1
        if i<len(flights)-1:
            append(f"{id}-landing" if len(flights)==2 else f"{id}-landing-{i}",LANDING,"landing")
    return {"solids":solids,"end":round(pos,4),"top":round(y,4)}

def compose(*groups):
    out=[]; seen=set()
    for group in groups:
        for s in group:
            key=identity(s["id"])
            if key in seen: raise ValueError("duplicate solid id")
            seen.add(key); out.append(dict(s))
            if len(out)>2000: raise ValueError("solid budget")
    return out
