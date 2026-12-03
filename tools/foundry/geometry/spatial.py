"""Read-only axis-aligned spatial facts; metres. Not a route verifier."""
from instruments import number, rect
from decimal import Decimal

def bounds(s):
    return rect(*(s[k] for k in ("x0","z0","x1","z1")))

def inspect_surface(solids, id):
    matches=[s for s in solids if s.get("id")==id]
    if len(matches)!=1 or matches[0].get("kind")!="slab":
        raise ValueError("expected unique horizontal rectangular slab")
    s=matches[0]; b=bounds(s); y=number(s["top"])
    if y<number(s["y0"]): raise ValueError("reversed height")
    return dict(id=id,bounds=b,elevation=y,widthX=b["x1"]-b["x0"],widthZ=b["z1"]-b["z0"])

def inspect_edges(solids,id):
    s=inspect_surface(solids,id); b=s["bounds"]
    x0,z0,x1,z1=(b[k] for k in ("x0","z0","x1","z1"))
    return [dict(edge=e,start=p,end=q,length=l,outward=o,elevation=s["elevation"])
            for e,p,q,l,o in (
                ("x-min",[x0,z0],[x0,z1],z1-z0,"-x"),
                ("x-max",[x1,z0],[x1,z1],z1-z0,"+x"),
                ("z-min",[x0,z0],[x1,z0],x1-x0,"-z"),
                ("z-max",[x0,z1],[x1,z1],x1-x0,"+z"))]

def measure_transition(solids,source,target,max_grade):
    g=number(max_grade)
    if not 0<g<=1: raise ValueError("grade")
    a=inspect_surface(solids,source)["elevation"]
    b=inspect_surface(solids,target)["elevation"]
    delta=Decimal(str(b))-Decimal(str(a))
    return dict(source=source,target=target,sourceY=a,targetY=b,deltaY=float(delta),
                rise=abs(float(delta)),minimumRun=float(abs(delta)/Decimal(str(g))),maxGrade=g)

def intersects(a,b):
    return a["x0"]<b["x1"] and a["x1"]>b["x0"] and a["z0"]<b["z1"] and a["z1"]>b["z0"]

def check_footprint(fixture,candidate):
    b=bounds(candidate); axis=candidate["axis"]
    if axis not in ("+x","-x","+z","-z"): raise ValueError("axis")
    ya,yb=number(candidate["ya"]),number(candidate["yb"])
    if ya<0 or yb<=ya: raise ValueError("elevation")
    dx,dz=b["x1"]-b["x0"],b["z1"]-b["z0"]
    run,width=(dx,dz) if axis[1]=="x" else (dz,dx)
    grade=(yb-ya)/run
    B=bounds(fixture["bounds"]); P=bounds(fixture["protected"])
    rules=fixture["rules"]
    limit=number(rules["maxRampGrade"]); minimum=number(rules["minWidth"])
    if not 0<limit<=1 or minimum<=0: raise ValueError("rules")
    return dict(run=run,width=width,grade=grade,
        insideBounds=B["x0"]<=b["x0"]<=b["x1"]<=B["x1"] and B["z0"]<=b["z0"]<=b["z1"]<=B["z1"],
        protectedIntersection=intersects(b,P),gradeWithinLimit=grade<=limit+1e-9,widthWithinLimit=width>=minimum,
        elevatedSlabOverlaps=[s["id"] for s in fixture["fixed"] if s.get("kind")=="slab" and number(s["top"])>ya and intersects(b,bounds(s))])
