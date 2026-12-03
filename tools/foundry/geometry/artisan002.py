import json, pathlib, subprocess, time, urllib.request, urllib.error, itertools, hashlib
from dispatcher import Candidate
ROOT=pathlib.Path(__file__).resolve().parent
MODELS=("llama3.2:3b","qwen2.5:7b")
BASE="http://127.0.0.1:11434"
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args,**kwargs): return None
HTTP=urllib.request.build_opener(urllib.request.ProxyHandler({}),NoRedirect())
def request(path,payload=None,timeout=10):
    data=None if payload is None else json.dumps(payload).encode()
    with HTTP.open(urllib.request.Request(BASE+path,data=data,headers={"Content-Type":"application/json"}),timeout=timeout) as r:
        return json.loads(r.read(4_000_000))
def fixture(variant):
    f=json.loads((ROOT/"offset-terrace.json").read_text())
    if variant=="raised":
        f["fixed"][1].update(f["perturbation"]["terrace"])
        f["anchors"][1]["y"]=f["perturbation"]["destinationY"]
    del f["perturbation"]
    return f
def prompt(f,condition):
    common="""Design a gradual bidirectional stair-free route between the anchors. Preserve fixed solids and protected practice area. Coordinates metres, x/z horizontal, y vertical. Ramp rises from ya to yb along axis (+x,-x,+z,-z); grade <=1/8, width >=2.7. Slab rectangle x0,z0,x1,z1, top height, base defaults zero. Disc center x,z radius r top. Blocker rectangle and y0,y1. Stair across pair,start,axis,y0,flights uses 6/35 riser and .28 tread; not a stair-free connector. Use unique IDs and minimal construction. Return only JSON. Fixed solids are automatically included; do not repeat them.
Fixture: """+json.dumps(f,separators=(",",":"))
    if condition=="direct":
        return common+"""\nReturn {"solids":[...]} with each solid containing id,kind,role and fields: slab x0,z0,x1,z1,y0,top; disc x,z,r,y0,top; ramp x0,z0,x1,z1,axis,ya,yb,y0; blocker x0,z0,x1,z1,y0,y1. Ramp and disc y0=0."""
    return common+"""\nReturn {"calls":[{"name":"ramp","args":{...}}]} using only these named signatures: slab(id,x0,z0,x1,z1,top,role,base=0); disc(id,x,z,r,top,role); ramp(id,x0,z0,x1,z1,axis,ya,yb,role="ramp"); blocker(id,x0,z0,x1,z1,y0,y1,role); stair(id,across,start,axis,y0,flights)."""
def verify(solids,variant):
    import tempfile
    with tempfile.TemporaryDirectory() as d:
        p=pathlib.Path(d)/"candidate.json"
        p.write_text(json.dumps(solids,allow_nan=False))
        r=subprocess.run(["node",str(ROOT/"verify.mjs"),str(p),variant],capture_output=True,text=True,timeout=20)
        if r.returncode not in (0,1): raise RuntimeError("verifier execution error")
        v=json.loads(r.stdout)
        if v.get("verdict") not in ("pass","fail") or (r.returncode==0)!=(v["verdict"]=="pass"): raise RuntimeError("verifier receipt mismatch")
        return v
def run(model,condition,variant):
    f=fixture(variant); p=prompt(f,condition); start=time.monotonic()
    row=dict(model=model,condition=condition,variant=variant,promptSha256=hashlib.sha256(p.encode()).hexdigest(),calls=0)
    response=request("/api/chat",dict(model=model,messages=[dict(role="user",content=p)],stream=False,format="json",options=dict(temperature=0,seed=42,num_ctx=4096,num_predict=768),keep_alive="2m"),180)
    row.update(promptTokens=response.get("prompt_eval_count"),evalTokens=response.get("eval_count"),doneReason=response.get("done_reason"))
    raw=response["message"]["content"];row["raw"]=raw
    try:
        obj=json.loads(raw)
        if condition=="direct":
            if type(obj)!=dict or set(obj)!={"solids"} or type(obj["solids"])!=list or len(obj["solids"])>40: raise ValueError("invalid direct envelope")
            solids=f["fixed"]+obj["solids"]
        else:
            if type(obj)!=dict or set(obj)!={"calls"} or type(obj["calls"])!=list or len(obj["calls"])>40: raise ValueError("invalid call envelope")
            c=Candidate(["slab","disc","ramp","blocker","stair"],f["fixed"])
            for call in obj["calls"]:
                row["calls"]+=1
                if type(call)!=dict or set(call)!={"name","args"} or type(call["name"])!=str: raise ValueError("invalid call")
                c.invoke(call["name"],call["args"])
            solids=c.snapshot()
        row["geometryCount"]=len(solids)-len(f["fixed"])
        row["candidate"]=solids
    except (ValueError,TypeError,KeyError,OverflowError) as e:
        row.update(verdict="fail",failure="candidate: "+str(e)[:300],seconds=round(time.monotonic()-start,3))
        return row
    row.update(verify(solids,variant))
    row["seconds"]=round(time.monotonic()-start,3)
    return row
def main():
    import sys
    if sys.argv[1:] not in (["--preflight"],["--run"]): raise SystemExit("choose --preflight or --run")
    models={m["name"] for m in request("/api/tags")["models"]}
    if not set(MODELS)<=models: raise SystemExit("required local models missing")
    subprocess.run(["node","--version"],check=True)
    print(json.dumps({"preflight":"pass","models":MODELS,"modelTokens":0}),flush=True)
    if sys.argv[1]=="--preflight": return
    for model,variant,condition in itertools.product(MODELS,("base","raised"),("direct","instruments")):
        print(json.dumps(run(model,condition,variant),allow_nan=False),flush=True)
if __name__=="__main__": main()
