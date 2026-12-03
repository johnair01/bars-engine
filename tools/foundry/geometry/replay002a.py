import hashlib,json,pathlib,sys
from surveyor001 import cases
EXPECTED="7127993212dd947a282510a6bd4eb0d86769e9d8d5f964f70b47cab381e73b90"
def load(path):
    raw=pathlib.Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest()!=EXPECTED: raise ValueError("original receipt fingerprint mismatch")
    rows=[json.loads(line) for line in raw.splitlines() if line.strip()]
    fixtures=cases()
    if [r["case"] for r in rows]!=[n for n,_,_ in fixtures]: raise ValueError("case mismatch")
    for r,(_,f,_) in zip(rows,fixtures):
        result={k:r[k] for k in ("status","events","passed")}
        if hashlib.sha256(json.dumps(result,sort_keys=True).encode()).hexdigest()!=r["sha256"]: raise ValueError("event digest mismatch")
        if len(r["events"])!=24: raise ValueError("event count")
        r["fixture"]=f
    if sum(len(r["passed"]) for r in rows)!=54: raise ValueError("pass count")
    return rows
def main():
    if len(sys.argv)!=3: raise SystemExit("usage: replay002a.py receipt.jsonl output.html")
    rows=load(sys.argv[1])
    template=pathlib.Path(__file__).with_name("replay002a.html").read_text()
    pathlib.Path(sys.argv[2]).write_text(template.replace("__REPLAY_DATA__",json.dumps(rows).replace("<","\\u003c")))
    print("Verified original receipt; 6 cases, 144 events, 54 passes; model tokens 0")
if __name__=="__main__": main()
