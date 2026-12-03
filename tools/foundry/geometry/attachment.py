"""Ramp/slab boundary measurements, not construction or route certification."""
from spatial import bounds, inspect_surface
from instruments import number

def diagnose_attachment(solids, target, ramp):
    s=inspect_surface(solids,target)
    b=s["bounds"]; r=bounds(ramp)
    axis=ramp["axis"]
    if axis not in ("+x","-x","+z","-z"): raise ValueError("axis")
    ya,yb=number(ramp["ya"]),number(ramp["yb"])
    if ya<0 or yb<=ya: raise ValueError("height")
    d=axis[1]; t="z" if d=="x" else "x"
    lo,hi=r[d+"0"],r[d+"1"]
    low,high=(lo,hi) if axis[0]=="+" else (hi,lo)
    overlap=max(0,min(r[t+"1"],b[t+"1"])-max(r[t+"0"],b[t+"0"]))
    crossings=[]
    for suffix in ("0","1"):
        p=b[d+suffix]
        if overlap>0 and lo<=p<=hi:
            y=ya+(yb-ya)*(p-low)/(high-low)
            crossings.append(dict(boundary=d+suffix,coordinate=p,rampY=y,targetY=s["elevation"],
                                  heightMismatch=s["elevation"]-y,transverseOverlap=overlap))
    entry=b[d+("0" if axis[0]=="+" else "1")]
    return dict(axis=axis,highEndCoordinate=high,highEndY=yb,targetY=s["elevation"],
                highEndHeightMismatch=s["elevation"]-yb,transverseOverlap=overlap,
                highEndAtFacingBoundary=overlap>0 and abs(high-entry)<=1e-9,
                boundaryCrossings=crossings)
