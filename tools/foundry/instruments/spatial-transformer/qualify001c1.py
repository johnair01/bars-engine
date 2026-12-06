import hashlib
import html
import json
import time
from pathlib import Path

from closure import assembly_closure,propagate

start=time.monotonic()
tests=[]

def check(name,condition):
    tests.append({
        "name":name,
        "pass":bool(condition)
    })

def sha(path):
    return hashlib.sha256(
        Path(path).read_bytes()
    ).hexdigest()

def load(path):
    return json.loads(Path(path).read_text())

architect=Path(
    "/opt/foundry/instruments/architect/evidence"
)

paths={
    "failedReceipt":Path("evidence/st001c.json"),
    "assemblyReceipt":architect/"architect001d1.json",
    "passageReceipt":architect/"architect001d1c.json",
    "map":Path(
        "/root/foundry-commission-001/source/map.json"
    )
}

expected={
    "failedReceipt":
    "e01a2598dab3cda44c2735a3a5e7394a2ac36f104b53f447f0f1750a394711a9",
    "assemblyReceipt":
    "8c8a1848e26ae76d47fd47b78f2fbc98d3c1dc594f3d1cef9498b9e65d88d235",
    "passageReceipt":
    "3086e3c90834f86f42d6ec7741322cc5fd769ed9894cb45d03af77d985be1125",
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72"
}

hashes={k:sha(p) for k,p in paths.items()}

check(
    "Inherited evidence integrity verified",
    hashes==expected
)

if hashes!=expected:
    raise SystemExit("Source integrity failure")

prior=load(paths["failedReceipt"])
audit=load(paths["assemblyReceipt"])["audit"]
passages=load(paths["passageReceipt"])["passages"]["sect"]
m=load(paths["map"])

def identities(value):
    if isinstance(value,dict):
        return sorted(value)

    return sorted(
        v if isinstance(v,str) else v["id"]
        for v in value
    )

audit=dict(audit)

audit["protectedReview"]=identities(
    audit["protectedReview"]
)

audit["unresolvedMembership"]=identities(
    audit["unresolvedMembership"]
)

check(
    "Original failed result retained",
    prior["summary"]["verdict"]=="FAIL"
    and prior["summary"]["tests"]=="36/37"
)

check(
    "Original failure identity retained",
    prior["summary"]["failedChecks"]==[
        "Western expansion implicates staircase"
    ]
)

# Synthetic positive and negative controls.

fixture={
    "stair":{"members":["a","b","c"]},
    "other":{"members":["d","e"]}
}

r=assembly_closure(["a"],fixture)

check("Direct observations preserved",
      r["directSolids"]==["a"])

check("Complete assembly recovered",
      r["assemblyClosureSolids"]==["a","b","c"])

check("Inherited members distinguished",
      r["inheritedSolids"]==["b","c"])

check("Unrelated assembly excluded",
      r["affectedAssemblies"]==["stair"])

r=assembly_closure(["x"],fixture)

check("Unassigned solid retained without invented membership",
      r["assemblyClosureSolids"]==["x"]
      and not r["affectedAssemblies"])

r=assembly_closure([],fixture)

check("Empty observation produces empty closure",
      not r["assemblyClosureSolids"]
      and not r["affectedAssemblies"])

linked={
    "A":{"members":["b","c"]},
    "B":{"members":["a","b"]},
    "C":{"members":["c","d"]}
}

r=assembly_closure(["a"],linked)

check("Transitive dependencies recovered",
      r["assemblyClosureSolids"]==["a","b","c","d"]
      and r["affectedAssemblies"]==["A","B","C"])

check("Multiple propagation rounds exercised",
      r["propagationRounds"]>=2)

check("Duplicate observations deduplicated",
      assembly_closure(["a","a"],fixture)
      ==assembly_closure(["a"],fixture))

check("Assembly input order irrelevant",
      assembly_closure(["a"],linked)
      ==assembly_closure(
          ["a"],dict(reversed(list(linked.items())))
      ))

# Actual map propagation.

impacts=prior["impacts"]

results=[
    propagate(i,audit,passages)
    for i in impacts
]

check("All 88 perturbations inherited",
      len(results)==len(impacts)==88)

check(
    "Every direct observation preserved exactly",
    all(
        r["directSolids"]
        ==sorted(i["potentiallyAffectedSolids"])
        for i,r in zip(impacts,results)
    )
)

check(
    "Every closure contains its direct observations",
    all(
        set(r["directSolids"])
        <=set(r["assemblyClosureSolids"])
        for r in results
    )
)

check(
    "Every included assembly has all members",
    all(
        set(audit["assemblies"][aid]["members"])
        <=set(r["assemblyClosureSolids"])
        for r in results
        for aid in r["affectedAssemblies"]
    )
)

check(
    "Closure is a fixed point",
    all(
        assembly_closure(
            r["assemblyClosureSolids"],
            audit["assemblies"]
        )["assemblyClosureSolids"]
        ==r["assemblyClosureSolids"]
        for r in results
    )
)

west=next(
    r for r in results
    if r["zone"]=="practice_court"
    and r["side"]=="x0"
    and r["delta"]==-1
)

check(
    "Western direct observation remains unchanged",
    "S0-w3" in west["directSolids"]
    and "S0-w1" not in west["directSolids"]
    and "S0-w2" not in west["directSolids"]
)

check(
    "Western staircase assembly recovered",
    "S0w" in west["affectedAssemblies"]
)

check(
    "Original failed obligation now satisfied by closure",
    {"S0-w1","S0-w2","S0-w3"}
    <=set(west["assemblyClosureSolids"])
)

check(
    "Western inherited treads distinguished",
    {"S0-w1","S0-w2"}
    <=set(west["inheritedSolids"])
)

check(
    "Western circulation dependency recovered",
    any(
        p["passage"]=="e5"
        and "S0w" in p["matchedComponents"]
        and p["preserveConnection"]
        for p in west["passageDependencies"]
    )
)

check(
    "Affected neighboring spaces preserved",
    set(west["potentiallyAffectedZones"])
    =={"tea_court","shrine_way"}
)

check(
    "Affected tea anchors preserved",
    set(west["anchorsInSweptRegion"])
    =={"A-tea-1","A-tea-watch"}
)

check(
    "Nonvacuous assembly propagation",
    any(r["inheritedSolids"] for r in results)
)

check(
    "Nonvacuous protected component review",
    any(r["protectedReview"] for r in results)
)

check(
    "Nonvacuous unresolved membership review",
    any(r["unresolvedMembership"] for r in results)
)

solid_ids={s["id"] for s in m["solids"]}

check(
    "All closure identities resolve",
    all(
        set(r["assemblyClosureSolids"])<=solid_ids
        for r in results
    )
)

check(
    "No physical impact verification invented",
    all(
        not r["physicalImpactVerified"]
        for r in results
    )
)

check(
    "No ownership or construction authorization inferred",
    all(
        not r["ownershipVerified"]
        and not r["constructionAuthorized"]
        for r in results
    )
)

check(
    "All inherited evidence unchanged",
    all(sha(p)==hashes[k]
        for k,p in paths.items())
)

passed=sum(t["pass"] for t in tests)

summary={
    "experiment":"ST-001C.1",
    "verdict":"PASS" if passed==len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "originalQualification":"FAIL 36/37",
    "boundaryPerturbations":len(results),
    "directObservations":sum(
        len(r["directSolids"]) for r in results
    ),
    "inheritedObservations":sum(
        len(r["inheritedSolids"]) for r in results
    ),
    "perturbationsWithPropagation":sum(
        bool(r["inheritedSolids"]) for r in results
    ),
    "perturbationsWithProtectedReview":sum(
        bool(r["protectedReview"]) for r in results
    ),
    "perturbationsWithUnresolvedMembership":sum(
        bool(r["unresolvedMembership"]) for r in results
    ),
    "westernExpansion":west,
    "failedChecks":[
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "physicalImpactVerified":False,
    "constructionAuthorized":False,
    "publication":"pending"
}

receipt={
    "summary":summary,
    "tests":tests,
    "results":results,
    "sourceHashes":hashes,
    "instrumentSha256":sha("closure.py")
}

path=Path("evidence/st001c1.json")
path.write_text(json.dumps(
    receipt,separators=(",",":")
))

summary["receiptSha256"]=sha(path)

def esc(v):
    return html.escape(str(v),quote=True)

checks="".join(
    '<li class="'+
    ("pass" if t["pass"] else "fail")+'">'+
    ("PASS " if t["pass"] else "FAIL ")+
    esc(t["name"])+"</li>"
    for t in tests
)

page="""<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport"
content="width=device-width,initial-scale=1">
<title>ST-001C.1 Assembly Closure</title>
<style>
body{font:16px system-ui;background:#14201b;
color:#e5eee8;margin:0;padding:20px}
main{max-width:1100px;margin:auto}
.card{background:#202d26;border:1px solid #435a4c;
border-radius:12px;padding:16px;margin:12px 0}
svg{display:block;width:100%;max-height:620px;
background:#17231d}
select{font:inherit;width:100%;padding:10px;
background:#293b31;color:#e5eee8}
pre{white-space:pre-wrap;overflow-wrap:anywhere;
font-size:13px}
.pass{color:#a6dfb9}.fail{color:#ffa28e}
small{color:#b9cbbf}
</style></head><body><main>
<h1>ST-001C.1 — Assembly dependency closure</h1>
"""

page+=(
    '<section class="card"><h2>'
    +esc(summary["verdict"])+' · '
    +esc(summary["tests"])+' checks</h2>'
    +'<p>Original ST-001C: FAIL 36/37. '
    'Original evidence retained.</p>'
    +'<p>'+esc(summary["inheritedObservations"])
    +' inherited member observations across '
    +esc(summary["perturbationsWithPropagation"])
    +' perturbations.</p></section>'
)

page+="""
<section class="card">
<h2>Inspect propagation</h2>
<select id="choice"></select>
<p id="status"></p>
<svg id="plan" viewBox="-14 -14 30 34"></svg>
<p><small>Orange: direct geometry.
Blue: inherited assembly members.
Gold: swept region.
Red outline: protected review.
All relationships are diagnostic.</small></p>
<pre id="details"></pre>
</section>
"""

page+=(
    '<section class="card"><h2>Automated checks</h2>'
    '<ul>'+checks+'</ul></section>'
)

page+='<script>const data='+json.dumps({
    "results":results,
    "impacts":impacts,
    "solids":m["solids"],
    "anchors":m["anchors"]
})+';'

page+="""
const ns='http://www.w3.org/2000/svg';
const choice=document.getElementById('choice');
const plan=document.getElementById('plan');

for(const [index,r] of data.results.entries()){
 const option=document.createElement('option');
 option.value=index;
 option.textContent=
  r.zone+' / '+r.side+' / '+r.delta+'m';
 choice.appendChild(option);
 if(r.zone==='practice_court'&&
    r.side==='x0'&&r.delta===-1)
  choice.value=index;
}

function shape(tag,attrs){
 const el=document.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs))
  el.setAttribute(k,v);
 plan.appendChild(el);
 return el;
}

function rect(b,fill,stroke,width=.05){
 return shape('rect',{
  x:b.x0,y:b.z0,
  width:b.x1-b.x0,height:b.z1-b.z0,
  fill,stroke,'stroke-width':width
 });
}

function render(){
 const n=Number(choice.value);
 const r=data.results[n];
 const i=data.impacts[n];

 plan.replaceChildren();

 for(const s of data.solids){
  const direct=r.directSolids.includes(s.id);
  const inherited=r.inheritedSolids.includes(s.id);
  const protectedReview=r.protectedReview.includes(s.id);

  const fill=direct?'#e5845d99':
   inherited?'#79a9d4bb':'#82948b18';

  const stroke=protectedReview?'#ff605b':
   direct?'#e5845d':
   inherited?'#a9d4ff':'#43594c';

  const width=protectedReview?.12:.045;

  const el=s.kind==='disc'?
   shape('circle',{
    cx:s.x,cy:s.z,r:s.r,fill,stroke,
    'stroke-width':width
   }):rect(s,fill,stroke,width);

  const title=document.createElementNS(ns,'title');
  title.textContent=s.id;
  el.appendChild(title);
 }

 rect(i.sweptRegion,'#e6bd6633','#e6bd66');

 for(const a of data.anchors){
  shape('circle',{
   cx:a.x,cy:a.z,r:.12,
   fill:r.anchorsInSweptRegion.includes(a.id)?
    '#ffcf66':'#e5eee8'
  });
 }

 document.getElementById('status').textContent=
  r.directSolids.length+' direct solids; '+
  r.inheritedSolids.length+' inherited members; '+
  r.affectedAssemblies.length+' assemblies';

 document.getElementById('details').textContent=
  JSON.stringify(r,null,2);
}

choice.addEventListener('change',render);
render();
</script></main></body></html>
"""

viewer=Path("evidence/st001c1.html")
viewer.write_text(page)

summary["viewerSha256"]=sha(viewer)

print(json.dumps(summary,indent=2))
