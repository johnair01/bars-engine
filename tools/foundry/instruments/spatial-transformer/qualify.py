import copy
import hashlib
import html
import json
import math
import time
from pathlib import Path

from transformer import (
    digest,dimensions,recognize,
    transform,rollback
)

start = time.monotonic()
tests = []

def check(name,condition):
    tests.append({
        "name":name,
        "pass":bool(condition)
    })

def rejects(fn):
    try:
        fn()
        return False
    except ValueError:
        return True

def sha(path):
    return hashlib.sha256(
        Path(path).read_bytes()
    ).hexdigest()

def bounds(x0,z0,x1,z1):
    return {
        "x0":x0,"x1":x1,
        "z0":z0,"z1":z1
    }

fixture = {
    "id":"synthetic-courtyard",
    "bounds":bounds(0,0,10,10),
    "minimumArea":60,
    "metrics":{
        "characterHeight":1.7,
        "characterRadius":.35,
        "minimumLaneWidth":2.7,
        "maximumRampGrade":.125,
        "stairRiser":6/35
    },
    "objects":[
        {
            "id":"practice-station",
            "relationship":"interior",
            "bounds":bounds(2,3,4,5)
        },
        {
            "id":"east-threshold",
            "relationship":"boundary_attached",
            "sides":["x1"],
            "bounds":bounds(9,4,10,6)
        },
        {
            "id":"tea-table",
            "relationship":"interior",
            "bounds":bounds(5,7,7,8)
        }
    ]
}

original_digest = digest(fixture)
recognized = recognize(fixture)

check(
    "Original dimensions recognized",
    recognized["dimensions"]=={
        "width":10,"depth":10,
        "area":100,"perimeter":40
    }
)

check(
    "All explicit dependencies recognized",
    len(recognized["dependencies"])==3
)

check(
    "Interior dependency distinguished",
    recognized["dependencies"][0]["relationship"]
    =="interior"
)

check(
    "Boundary attachment distinguished",
    recognized["dependencies"][1]["sides"]==["x1"]
)

expand = transform(fixture,"x1",3)
contract = transform(fixture,"x1",-2)

check("Expansion stages",expand["status"]=="staged")
check("Contraction stages",contract["status"]=="staged")
check("Expansion classified",expand["move"]=="expand")
check("Contraction classified",contract["move"]=="contract")
check("Expansion area exact",expand["areaDelta"]==30)
check("Contraction area exact",contract["areaDelta"]==-20)

for tx in (expand,contract):
    label = tx["move"]
    candidate = tx["candidate"]

    check(
        label+" preserves interior objects",
        candidate["objects"][0]==fixture["objects"][0]
        and candidate["objects"][2]==fixture["objects"][2]
    )

    check(
        label+" preserves character metrics",
        candidate["metrics"]==fixture["metrics"]
    )

    check(
        label+" preserves attached object dimensions",
        dimensions(candidate["objects"][1]["bounds"])
        ==dimensions(fixture["objects"][1]["bounds"])
    )

    check(
        label+" moves attached object with boundary",
        candidate["objects"][1]["bounds"]["x1"]
        ==candidate["bounds"]["x1"]
    )

    check(
        label+" exact rollback",
        rollback(tx)==fixture
        and digest(rollback(tx))==original_digest
    )

check(
    "Source object remains unchanged",
    digest(fixture)==original_digest
)

# Exercise both directions of every boundary.

for side in ("x0","x1","z0","z1"):
    outward = -1 if side.endswith("0") else 1

    tx = transform(fixture,side,outward)

    check(
        side+" outward increases area",
        tx["move"]=="expand"
        and tx["areaDelta"]==10
        and tx["status"]=="staged"
    )

    tx = transform(fixture,side,-outward)

    check(
        side+" inward decreases area",
        tx["move"]=="contract"
        and tx["areaDelta"]==-10
        and tx["status"]=="staged"
    )

collision = transform(fixture,"x1",-4)

check(
    "Contraction engulfing interior object refused",
    collision["status"]=="refused"
    and collision["candidate"] is None
    and any(
        r["id"]=="tea-table"
        for r in collision["reasons"]
    )
)

too_small = transform(fixture,"x1",-5)

check(
    "Functional area minimum enforced",
    any(
        r["kind"]=="minimum_area_violated"
        for r in too_small["reasons"]
    )
)

unknown_minimum = copy.deepcopy(fixture)
del unknown_minimum["minimumArea"]

review = transform(unknown_minimum,"x1",-1)

check(
    "Unknown functional minimum requires review",
    review["status"]=="review_required"
    and review["candidate"] is None
)

spanning = copy.deepcopy(fixture)

spanning["objects"].append({
    "id":"cross-court-beam",
    "relationship":"boundary_spanning",
    "sides":["x0","x1"],
    "bounds":bounds(0,1,10,1.3)
})

span_tx = transform(spanning,"x1",2)

check(
    "Spanning assembly regeneration identified",
    span_tx["status"]=="review_required"
    and any(
        o["kind"]=="regenerate_assembly"
        for o in span_tx["obligations"]
    )
)

shared = copy.deepcopy(fixture)

shared["objects"].append({
    "id":"neighbor-boundary",
    "relationship":"shared_boundary",
    "sides":["x1"],
    "bounds":bounds(9.8,0,10,10)
})

shared_tx = transform(shared,"x1",2)

check(
    "Shared boundary coordination identified",
    shared_tx["status"]=="review_required"
    and any(
        o["kind"]=="coordinate_neighbor"
        for o in shared_tx["obligations"]
    )
)

check(
    "Collapsed space refused",
    rejects(lambda:transform(fixture,"x1",-10))
)

check(
    "Nonfinite transformation refused",
    rejects(lambda:transform(
        fixture,"x1",float("nan")
    ))
)

check(
    "Invalid side refused",
    rejects(lambda:transform(fixture,"y1",2))
)

check(
    "Zero transformation refused",
    rejects(lambda:transform(fixture,"x1",0))
)

duplicate = copy.deepcopy(fixture)
duplicate["objects"].append(
    copy.deepcopy(duplicate["objects"][0])
)

check(
    "Duplicate identity refused",
    rejects(lambda:recognize(duplicate))
)

invalid_attachment = copy.deepcopy(fixture)
invalid_attachment["objects"][1]["bounds"]["x1"]=9.9

check(
    "False boundary attachment refused",
    rejects(lambda:recognize(invalid_attachment))
)

tampered = copy.deepcopy(expand)
tampered["candidate"]["metrics"]["characterHeight"]=3.4

check(
    "Tampered candidate rollback refused",
    rejects(lambda:rollback(tampered))
)

check(
    "Refused transaction cannot roll back",
    rejects(lambda:rollback(collision))
)

check(
    "Review transaction cannot roll back",
    rejects(lambda:rollback(span_tx))
)

# Read-only transfer reconnaissance.
# Do not infer object ownership from proximity.

map_path = Path(
    "/root/foundry-commission-001/source/map.json"
)

map_hash = sha(map_path)

expected_map = (
    "6182b21bd0d2eb52ce9dfe085d4b60f4"
    "c1af2e44b5c370f73e59d25285424d72"
)

check(
    "Intimate Sect map identity verified",
    map_hash==expected_map
)

if map_hash!=expected_map:
    raise SystemExit("Map integrity failure")

m = json.loads(map_path.read_text())

solids = m["solids"]
zones = m["zones"]

zone_values = (
    list(zones.values())
    if isinstance(zones,dict)
    else zones
)

def describe_zone(z):
    return {
        "id":z.get("id"),
        "fields":sorted(z),
        "declaredBounds":z.get("bounds"),
        "coordinates":{
            k:z[k] for k in
            ("x0","x1","z0","z1","x","z","r")
            if k in z
        }
    }

inventory = {
    "mapId":m.get("id"),
    "version":m.get("version"),
    "mapBounds":m.get("bounds"),
    "zones":[
        describe_zone(z)
        for z in zone_values
    ],
    "solids":len(solids),
    "anchors":len(m["anchors"]),
    "cameras":len(m["cameras"]),
    "explicitSolidZoneFields":sum(
        "zone" in s or "zoneId" in s
        for s in solids
    ),
    "solidFieldNames":sorted({
        k for s in solids for k in s
    }),
    "rectangularSolidCandidates":sum(
        all(k in s for k in
            ("x0","x1","z0","z1"))
        for s in solids
    ),
    "discCandidates":sum(
        s["kind"]=="disc" for s in solids
    ),
    "ownershipInferred":False,
    "realTransformations":0
}

check(
    "Real environment inventory nonempty",
    inventory["solids"]>0
    and len(inventory["zones"])>0
)

check(
    "Real environment unchanged",
    sha(map_path)==map_hash
)

cases = {
    "expand":expand,
    "contract":contract,
    "collision":collision,
    "minimum":too_small,
    "unknownMinimum":review,
    "spanning":span_tx,
    "shared":shared_tx
}

check(
    "No construction authorized",
    all(
        t["constructionAuthorized"] is False
        for t in cases.values()
    )
)

check(
    "No functional capacity invented",
    all(
        t["functionalCapacityVerified"] is False
        for t in cases.values()
    )
)

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment":"ST-001A/B",
    "verdict":"PASS" if passed==len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "syntheticCases":len(cases),
    "originalArea":100,
    "expandedArea":expand["after"]["area"],
    "contractedArea":contract["after"]["area"],
    "expansionRollbackVerified":rollback(expand)==fixture,
    "contractionRollbackVerified":rollback(contract)==fixture,
    "fixedMetricsPreserved":(
        expand["candidate"]["metrics"]
        ==contract["candidate"]["metrics"]
        ==fixture["metrics"]
    ),
    "caseStatuses":{
        k:v["status"] for k,v in cases.items()
    },
    "realMapInventory":inventory,
    "realTransformations":0,
    "failedChecks":[
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "constructionAuthorized":False,
    "publication":"pending"
}

receipt = {
    "summary":summary,
    "tests":tests,
    "recognition":recognized,
    "cases":cases,
    "sourceHashes":{"map":map_hash},
    "instrumentSha256":sha("transformer.py")
}

path = Path("evidence/st001ab.json")

path.write_text(json.dumps(
    receipt,separators=(",",":")
))

summary["receiptSha256"]=sha(path)

def esc(v):
    return html.escape(str(v),quote=True)

checks = "".join(
    '<li class="'+
    ("pass" if t["pass"] else "fail")+'">'+
    ("PASS " if t["pass"] else "FAIL ")+
    esc(t["name"])+"</li>"
    for t in tests
)

page = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport"
content="width=device-width,initial-scale=1">
<title>Spatial Transformer ST-001A/B</title>
<style>
body{font:16px system-ui;background:#14201b;
color:#e5eee8;margin:0;padding:20px}
main{max-width:1050px;margin:auto}
.card{background:#202d26;border:1px solid #435a4c;
border-radius:12px;padding:18px;margin:14px 0}
svg{display:block;width:100%;max-height:500px;
background:#17231d;border-radius:8px}
select{font:inherit;padding:10px;width:100%;
color:#e5eee8;background:#293b31;border:1px solid #617b6c}
pre{white-space:pre-wrap;overflow-wrap:anywhere}
.pass{color:#a6dfb9}.fail{color:#ffa28e}
small{color:#b9cbbf}
</style></head><body><main>
<h1>Spatial Transformer</h1>
<p>ST-001A/B — recognition and reversible dimensions</p>
"""

page += (
    '<section class="card"><h2>'
    +esc(summary["verdict"])+' · '
    +esc(summary["tests"])+' checks</h2>'
    +'<p>Synthetic qualification. '
    'Original Intimate Sect map unchanged.</p></section>'
)

page += """
<section class="card">
<h2>Compare transformation cases</h2>
<select id="choice"></select>
<p id="status"></p>
<svg id="plan" viewBox="-2 -2 18 14"></svg>
<p id="area"></p>
<small>Dashed: original boundary. Teal: proposed boundary.
Gold: fixed interior objects. Blue: boundary attachment.
Orange: object outside the proposed boundary.
Refused and review-required cases are previews only.</small>
<pre id="details"></pre>
</section>
"""

page += (
    '<section class="card"><h2>Real map reconnaissance</h2>'
    '<pre>'+esc(json.dumps(inventory,indent=2))
    +'</pre></section>'
    '<section class="card"><h2>Automated qualification</h2>'
    '<ul>'+checks+'</ul></section>'
)

page += '<script>const cases='+json.dumps(cases)+';'

page += """
const choice=document.getElementById('choice');
const plan=document.getElementById('plan');
const ns='http://www.w3.org/2000/svg';

for(const key of Object.keys(cases)){
 const option=document.createElement('option');
 option.value=key;
 option.textContent=key;
 choice.appendChild(option);
}

function rect(b,fill,stroke,dash=''){
 const el=document.createElementNS(ns,'rect');
 el.setAttribute('x',b.x0);
 el.setAttribute('y',b.z0);
 el.setAttribute('width',b.x1-b.x0);
 el.setAttribute('height',b.z1-b.z0);
 el.setAttribute('fill',fill);
 el.setAttribute('stroke',stroke);
 el.setAttribute('stroke-width','.045');
 if(dash)el.setAttribute('stroke-dasharray',dash);
 plan.appendChild(el);
 return el;
}

function render(){
 const t=cases[choice.value];
 const old=t.original;
 const next=t.preview;
 const b=next.bounds;
 plan.replaceChildren();

 rect(b,'#538b7933','#76c9a7');
 rect(old.bounds,'none','#c3d4cb','.18 .12');

 for(const obj of next.objects){
  const q=obj.bounds;
  const outside=q.x0<b.x0-1e-8||
   q.x1>b.x1+1e-8||
   q.z0<b.z0-1e-8||
   q.z1>b.z1+1e-8;

  const color=outside?'#e5845d':
   obj.relationship==='boundary_attached'?
   '#7ba9cc':'#d2b36d';

  const el=rect(q,color,'#dce8df');
  const title=document.createElementNS(ns,'title');
  title.textContent=obj.id;
  el.appendChild(title);
 }

 document.getElementById('status').textContent=
  t.move.toUpperCase()+' — '+t.status.toUpperCase();

 document.getElementById('area').textContent=
  'Area: '+t.before.area.toFixed(2)+' → '+
  t.after.area.toFixed(2)+' m²; change '+
  t.areaDelta.toFixed(2)+' m²';

 document.getElementById('details').textContent=
  JSON.stringify({
   obligations:t.obligations,
   reasons:t.reasons,
   journal:t.journal,
   constructionAuthorized:t.constructionAuthorized
  },null,2);
}

choice.addEventListener('change',render);
render();
</script></main></body></html>
"""

viewer = Path("evidence/st001ab.html")
viewer.write_text(page)

summary["viewerSha256"]=sha(viewer)

print(json.dumps(summary,indent=2))
