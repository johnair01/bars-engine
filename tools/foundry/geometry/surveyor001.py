import json, math, pathlib, subprocess, hashlib, time, copy
from spatial import inspect_edges, measure_transition, check_footprint
from attachment import diagnose_attachment
from instruments import ramp
from artisan002 import fixture, ROOT

def verify(f,c):
    p=subprocess.run(["node","--input-type=module","-e",
        "import {verifyFixture} from './verify.mjs'; let s=''; for await(const c of process.stdin)s+=c; const {f,solids}=JSON.parse(s); console.log(JSON.stringify(verifyFixture(solids,f)));"],
        cwd=ROOT,input=json.dumps(dict(f=f,solids=f["fixed"]+[c])),text=True,capture_output=True,timeout=20,check=True)
    v=json.loads(p.stdout)
    if v.get("verdict") not in ("pass","fail"): raise RuntimeError("invalid verifier receipt")
    return v

def survey(f,source,target,budget=80):
    if not 1<=budget<=200: raise ValueError("budget")
    m=measure_transition(f["fixed"],source,target,f["rules"]["maxRampGrade"])
    if m["sourceY"]!=0 or m["deltaY"]<=0: raise ValueError("unsupported transition")
    run=math.ceil((m["minimumRun"]+.05)*4)/4
    minimum=f["rules"]["minWidth"]
    events=[]; passed=[]
    for e in inspect_edges(f["fixed"],target):
        d=0 if e["outward"][1]=="x" else 1
        t=1-d; sign=1 if e["outward"][0]=="+" else -1
        for width in sorted(set([math.ceil((minimum+.5)*2)/2,math.ceil((minimum+1.5)*2)/2])):
            span=e["length"]-width
            if span<0: continue
            for offset in sorted(set([0,span/2,span])):
                if len(events)>=budget:
                    return dict(status="budget_exhausted",events=events,passed=passed)
                a=list(e["start"]); b=list(a)
                a[t]+=offset; b[t]=a[t]+width; b[d]+=sign*run
                x0,z0=map(min,zip(a,b)); x1,z1=map(max,zip(a,b))
                axis=("-" if sign==1 else "+")+e["outward"][1]
                c=ramp("survey-"+str(len(events)),x0,z0,x1,z1,axis,0,m["targetY"])
                p=check_footprint(f,c); rel=diagnose_attachment(f["fixed"],target,c)
                reasons=[k for k,ok in dict(bounds=p["insideBounds"],protected=not p["protectedIntersection"],grade=p["gradeWithinLimit"],width=p["widthWithinLimit"],overlap=not p["elevatedSlabOverlaps"],attachment=rel["highEndAtFacingBoundary"]).items() if not ok]
                v=dict(verdict="fail",failures=reasons) if reasons else verify(f,c)
                events.append(dict(edge=e["edge"],offset=offset,candidate=c,stage="screen" if reasons else "verifier",result=v))
                if v["verdict"]=="pass": passed.append(c)
    return dict(status="finite_search_complete",events=events,passed=passed)

def transform(f,rotate=False,dx=0,dz=0):
    f=copy.deepcopy(f)
    def point(x,z): return ((-z if rotate else x)+dx,(x if rotate else z)+dz)
    for b in [f["bounds"],f["protected"]]+f["fixed"]:
        a,c=point(b["x0"],b["z0"]),point(b["x1"],b["z1"])
        b.update(x0=min(a[0],c[0]),x1=max(a[0],c[0]),z0=min(a[1],c[1]),z1=max(a[1],c[1]))
    for a in f["anchors"]: a["x"],a["z"]=point(a["x"],a["z"])
    return f

def cases():
    b=fixture("base"); r=fixture("raised")
    blocked=copy.deepcopy(r)
    blocked["fixed"].append(dict(id="wall",kind="blocker",role="wall",x0=14,x1=22,z0=8,z1=9,y0=0,y1=3))
    impossible=copy.deepcopy(r)
    impossible["rules"]["maxRampGrade"]=.02
    return [("base",b,True),("raised",r,True),("rotated",transform(r,True,24),True),("translated",transform(r,False,30,40),True),("blocked",blocked,True),("impossible",impossible,False)]

def main():
    ok=True
    for name,f,expected in cases():
        start=time.monotonic()
        result=survey(f,"court","terrace")
        digest=hashlib.sha256(json.dumps(result,sort_keys=True).encode()).hexdigest()
        passed=bool(result["passed"])==expected and result["status"]=="finite_search_complete"
        ok=ok and passed
        print(json.dumps(dict(case=name,expectedFeasible=expected,ok=passed,seconds=round(time.monotonic()-start,3),sha256=digest,modelTokens=0,**result)),flush=True)
    raise SystemExit(0 if ok else 1)
if __name__=="__main__": main()
