import json, hashlib, collections, sys
from surveyor001 import cases
DIRS=((1,0),(0,1),(-1,0),(0,-1))
def neighbors(p):
    return [(p[0]+dx,p[1]+dz) for dx,dz in DIRS]
def explore(start,sense,move,budget=4000):
    known={start:True}; pose=start; events=[]
    for _ in range(budget):
        obs=sense(pose)
        known.update(obs)
        q=collections.deque([pose]); parent={pose:None}; target=None
        while q:
            p=q.popleft()
            if any(n not in known for n in neighbors(p)):
                target=p;break
            for n in neighbors(p):
                if known.get(n) and n not in parent:
                    parent[n]=p;q.append(n)
        events.append(dict(pose=pose,observations=[[list(p),v] for p,v in sorted(obs.items())],frontier=target))
        if target is None:return dict(status="complete",events=events,knownFree=sorted(p for p,v in known.items() if v))
        if target==pose:raise RuntimeError("sensor did not resolve adjacent frontier")
        while parent[target]!=pose:target=parent[target]
        move(pose,target);pose=target
    return dict(status="budget_exhausted",events=events,knownFree=sorted(p for p,v in known.items() if v))
def world(f):
    b=f["bounds"]
    free=set()
    for x in range(int(b["x0"]),int(b["x1"])):
        for z in range(int(b["z0"]),int(b["z1"])):
            if not any(s["x0"]<=x+.5<s["x1"] and s["z0"]<=z+.5<s["z1"] for s in f["fixed"] if s["kind"]=="blocker" or s.get("top",0)>0):
                free.add((x,z))
    return free
def reachable(free,start):
    seen={start};q=[start]
    for p in q:
        for n in neighbors(p):
            if n in free and n not in seen:seen.add(n);q.append(n)
    return seen
def run(f,free):
    a=f["anchors"][0];start=(int(a["x"]),int(a["z"]))
    assert start in free
    pose=start; observed={start}
    def sense(p):
        assert p==pose
        obs={}
        for dx,dz in DIRS:
            for d in range(1,5):
                n=(p[0]+dx*d,p[1]+dz*d)
                obs[n]=n in free
                if not obs[n]:break
        observed.update(n for n,v in obs.items() if v)
        return obs
    def move(p,n):
        nonlocal pose
        assert p==pose and n in neighbors(p) and n in observed and n in free
        pose=n
    r=explore(start,sense,move)
    truth=reachable(free,start)
    # Rays may see only cells connected by free cardinal segments.
    assert r["status"]=="complete" and set(r["knownFree"])==truth
    return dict(**r,reachable=len(truth),moves=len(r["events"])-1,fixture=f,truth=sorted(free))
def main():
    rows=[]
    for name,f,_ in cases():
        if name=="impossible":continue
        free=world(f)
        for label,cells in [(name,free)]+([("disconnected",{p for p in free if p[0]!=12})] if name=="base" else []):
            r=run(f,cells);r2=run(f,cells);assert r==r2
            rows.append(dict(case=label,**r))
            print(json.dumps(dict(case=label,reachable=r["reachable"],moves=r["moves"],status=r["status"],deterministic=True,modelTokens=0)),flush=True)
    assert len(rows)==6
    # Explicit exhaustion is not completion.
    r=explore((0,0),lambda p:{n:True for n in neighbors(p)},lambda p,n:None,budget=1)
    assert r["status"]=="budget_exhausted"
    raw=json.dumps(rows,sort_keys=True)
    with open(sys.argv[1],"w") as out:out.write(raw)
    print("SHA256:",hashlib.sha256(raw.encode()).hexdigest())
if __name__=="__main__":main()
