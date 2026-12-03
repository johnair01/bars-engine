"""003B.2: same 003A grammar and schema plus measured facts, no feedback."""
import json, itertools, sys, subprocess
import artisan002 as base
import artisan003a as grammar
from spatial import inspect_surface, inspect_edges, measure_transition

def facts(f):
    slabs=[s for s in f["fixed"] if s["kind"]=="slab"]
    return {"surfaces":[inspect_surface(slabs,s["id"]) for s in slabs],
            "edges":{s["id"]:inspect_edges(slabs,s["id"]) for s in slabs},
            "transitions":[measure_transition(slabs,a["id"],b["id"],f["rules"]["maxRampGrade"])
                           for a in slabs for b in slabs if a["top"]<b["top"]]}

def prompt(f,condition):
    return grammar.prompt(f,condition)+"\nRead-only measured site facts (not proposed construction): "+json.dumps(facts(f),separators=(",",":"))

def main():
    if sys.argv[1:] not in (["--preflight"],["--run"]): raise SystemExit("choose --preflight or --run")
    if "qwen2.5:7b" not in {m["name"] for m in grammar.original_request("/api/tags")["models"]}: raise SystemExit("required model missing")
    subprocess.run(["node","--version"],check=True)
    for variant in ("base","raised"):
        print(json.dumps({"variant":variant,"facts":facts(base.fixture(variant)),"modelTokens":0}),flush=True)
    print(json.dumps({"preflight":"pass","experiment":"003B.2","modelTokens":0}),flush=True)
    if sys.argv[1]=="--run":
        base.prompt=prompt
        base.request=grammar.request
        for variant,condition in itertools.product(("base","raised"),("direct","instruments")):
            grammar.active_condition=condition
            row=base.run("qwen2.5:7b",condition,variant)
            row["experiment"]="003B.2"
            print(json.dumps(row,allow_nan=False),flush=True)
if __name__=="__main__": main()
