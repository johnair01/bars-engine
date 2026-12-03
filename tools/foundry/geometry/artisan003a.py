import artisan002 as base
import json, itertools, sys, subprocess

def prompt(f,condition):
    return """Construct a minimal gradual stair-free connection to the elevated surface.
The existing court is already walkable. Do not recreate fixed solids.
A journey's start and destination are player positions, NOT opposite corners of a ramp.
A ramp is an axis-aligned rectangular footprint. x0 < x1 and z0 < z1 always, regardless of travel direction.
Choose exactly one axis: +x rises toward x1; -x rises toward x0; +z rises toward z1; -z rises toward z0.
ya is low-end elevation, yb high-end elevation, not horizontal coordinates.
Run is rectangle length along the chosen axis. Width is its perpendicular dimension.
Run must be at least 8 times (yb-ya); width at least 2.7 metres.
A connector must meet an existing elevated surface at its boundary with matching height, and meet the lower surface at its low end. The player can walk on existing surfaces before and after the connector.
Do not occupy the protected rectangle. Stay within map bounds.
Choose your own attachment edge and dimensions. Return only new ramp geometry.
Fixture: """+json.dumps(f,separators=(",",":"))+("\nReturn solids with flat fields id,kind,role,x0,z0,x1,z1,axis,ya,yb,y0. kind and role are ramp; y0 is zero." if condition=="direct" else "\nReturn calls to ramp with args id,x0,z0,x1,z1,axis,ya,yb,role. role is ramp.")

def schema(condition):
    props={k:{"type":"number"} for k in ("x0","z0","x1","z1","ya","yb")}
    props.update(id={"type":"string"},axis={"type":"string","enum":["+x","-x","+z","-z"]},role={"type":"string","enum":["ramp"]})
    def obj(p): return {"type":"object","properties":p,"required":list(p),"additionalProperties":False}
    if condition=="direct":
        props.update(kind={"type":"string","enum":["ramp"]},y0={"type":"number","enum":[0]})
        key,item="solids",obj(props)
    else:
        key,item="calls",obj({"name":{"type":"string","enum":["ramp"]},"args":obj(props)})
    return obj({key:{"type":"array","items":item,"minItems":1,"maxItems":4}})

original_request=base.request
def request(path,payload=None,timeout=10):
    if path=="/api/chat":
        payload=dict(payload)
        payload["format"]=schema(active_condition)
    return original_request(path,payload,timeout)

if __name__=="__main__":
    if sys.argv[1:] not in (["--preflight"],["--run"]): raise SystemExit("choose --preflight or --run")
    if "qwen2.5:7b" not in {m["name"] for m in original_request("/api/tags")["models"]}: raise SystemExit("required model missing")
    subprocess.run(["node","--version"],check=True)
    print(json.dumps({"preflight":"pass","experiment":"003A","modelTokens":0}),flush=True)
    if sys.argv[1]=="--run":
        base.prompt=prompt
        base.request=request
        for variant,active_condition in itertools.product(("base","raised"),("direct","instruments")):
            row=base.run("qwen2.5:7b",active_condition,variant)
            row["experiment"]="003A"
            print(json.dumps(row,allow_nan=False),flush=True)
