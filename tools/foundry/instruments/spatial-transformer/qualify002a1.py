import copy
import hashlib
import html
import json
import math
import time
from pathlib import Path

from insertion import (
    classify,insert,rollback,interval
)
from transformer import digest
from relationships import zone_bounds

start=time.monotonic()
tests=[]

def check(name,condition):
    tests.append({"name":name,"pass":bool(condition)})

def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()

def load(path):
    return json.loads(Path(path).read_text())

def refuses(fn):
    try:
        fn()
        return False
    except ValueError:
        return True

paths={
    "map":Path("/root/foundry-commission-001/source/map.json"),
    "closure":Path("evidence/st001c1.json"),
    "transformerReceipt":Path("evidence/st001ab.json")
}

expected={
    "map":"6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "closure":"c921d280ca953e706a60df7259ff2aef0d8ffe13eea00daf52fcb15a72fffbec",
    "transformerReceipt":"ab7f3a1f1ee715e0bb4007d1b82bf6c5830af78e0bb41bdb94cd894e61944f1e"
}

hashes={k:sha(p) for k,p in paths.items()}

if hashes!=expected:
    raise SystemExit("Inherited source integrity failure")

check("Inherited receipts verified",hashes==expected)

check(
    "Inherited transformer verified",
    sha("transformer.py")
    ==load(paths["transformerReceipt"])["instrumentSha256"]
)

def slab(sid,x0,x1,z0,z1,role="floor"):
    return {
        "id":sid,"kind":"slab","role":role,
        "x0":x0,"x1":x1,"z0":z0,"z1":z1,
        "y0":0,"top":0
    }

fixture={
    "bounds":{"x0":-10,"x1":10,"z0":0,"z1":10},
    "metrics":{
        "characterHeight":1.7,
        "laneWidth":2.7,
        "rampGrade":.125,
        "riser":6/35
    },
    "solids":[
        slab("ground",-10,10,0,10),
        slab("west-terrace",-10,0,0,10,"terrace"),
        slab("east-court",0,10,0,10,"terrace"),
        {"id":"arena","kind":"disc","role":"arena_floor",
         "x":5,"z":5,"r":3,"top":.01},
        slab("west-object",-8,-6,2,4,"plinth")
    ]
}

permissions={
    "ground":"extend_floor",
    "west-terrace":"translate",
    "west-object":"translate"
}

tx=insert(fixture,0,2,permissions)
candidate=tx["candidate"]

check("Synthetic insertion staged",tx["status"]=="staged")
check("Outer envelope extended",candidate["bounds"]["x0"]==-12)
check("Ground extended",candidate["solids"][0]["x0"]==-12)
check("Ground east edge retained",candidate["solids"][0]["x1"]==10)
check("Western terrace translated",candidate["solids"][1]["x1"]==-2)
check("Western terrace dimensions retained",
      candidate["solids"][1]["x1"]-candidate["solids"][1]["x0"]==10)
check("Eastern court unchanged",
      candidate["solids"][2]==fixture["solids"][2])
check("Arena unchanged",
      candidate["solids"][3]==fixture["solids"][3])
check("Fixed metrics retained",
      candidate["metrics"]==fixture["metrics"])
check("Insertion strip width exact",
      candidate["solids"][2]["x0"]-candidate["solids"][1]["x1"]==2)
check("Exact rollback",rollback(tx)==fixture)
check("Source unchanged",digest(fixture)==tx["originalDigest"])

for width in (.25,.86,1,1.5,2,3):
    t=insert(fixture,0,width,permissions)
    check(
        "Parameterized insertion "+str(width),
        t["status"]=="staged"
        and rollback(t)==fixture
        and abs(
            t["candidate"]["solids"][1]["x1"]+width
        )<1e-7
    )

blocked=copy.deepcopy(fixture)
blocked["solids"].append(
    slab("spanning-stair",-1,1,2,4,"stair")
)

bad=insert(blocked,0,2,{
    **permissions,"spanning-stair":"extend_floor"
})

check("Spanning stair cannot be stretched",
      bad["status"]=="review_required"
      and bad["candidate"] is None
      and any(
          r["id"]=="spanning-stair"
          for r in bad["unresolved"]
      ))

check("Missing translation permission requires review",
      insert(fixture,0,2,{})["status"]=="review_required")

check("Negative width refused",
      refuses(lambda:insert(fixture,0,-1,permissions)))

check("Nonfinite width refused",
      refuses(lambda:insert(fixture,0,float("nan"),permissions)))

check("External cut refused",
      refuses(lambda:insert(fixture,20,2,permissions)))

tampered=copy.deepcopy(tx)
tampered["candidate"]["solids"][1]["x1"]=-3

check("Tampered candidate refused",
      refuses(lambda:rollback(tampered)))

# Real-map reconnaissance only.
# No inferred translation or extension permissions.

m=load(paths["map"])
cut=-5.84

zones={z["id"]:z for z in m["zones"]}

practice=zone_bounds(zones["practice_court"])
tea=zone_bounds(zones["tea_court"])

arena=next(s for s in m["solids"] if s["kind"]=="disc")

original_gap=arena["x"]-arena["r"]-cut

groups={k:[] for k in ("west","east","spanning")}

for s in m["solids"]:
    groups[classify(s,cut)].append(s["id"])

for ids in groups.values():
    ids.sort()

zone_groups={k:[] for k in groups}

for zid,z in zones.items():
    zone_groups[classify(zone_bounds(z),cut)].append(zid)

check("All real solids classified exactly once",
      sum(map(len,groups.values()))==len(m["solids"])
      and len(set(sum(groups.values(),[])))==len(m["solids"]))

check("All real zones classified",
      sum(map(len,zone_groups.values()))==len(zones))

check("Arena remains east of insertion cut",
      arena["id"] in groups["east"])

check("Tea court west of insertion cut",
      "tea_court" in zone_groups["west"])

check("Practice court east of insertion cut",
      "practice_court" in zone_groups["east"])

check("Nominal gap recovered from source",
      abs(original_gap-1.84)<1e-7)

widths=[0,.5,.86,1,1.5,2,2.5,3]

alternatives=[]

for width in widths:
    gap=original_gap+width

    alternatives.append({
        "width":width,
        "family":"no_build" if width==0 else "insert",
        "nominalGap":round(gap,6),
        "nominalWidthSatisfied":gap>=2.7-1e-7,
        "envelopeAreaDelta":round(
            width*(m["bounds"]["z1"]-m["bounds"]["z0"]),6
        ),
        "localSharedEdgeAreaDelta":round(
            width*(practice["z1"]-practice["z0"]),6
        ),
        "westTranslationCandidates":groups["west"] if width else [],
        "spanningReview":groups["spanning"] if width else [],
        "physicalContinuityVerified":False,
        "constructionAuthorized":False
    })

check("No-build alternative retained",
      alternatives[0]["family"]=="no_build")

check("Both insufficient and sufficient nominal widths observed",
      any(not a["nominalWidthSatisfied"] for a in alternatives)
      and any(a["nominalWidthSatisfied"] for a in alternatives))

check("Threshold width recovered",
      next(
          a["width"] for a in alternatives
          if a["nominalWidthSatisfied"]
      )==.86)

check("All real alternatives remain diagnostic",
      all(
          not a["constructionAuthorized"]
          and not a["physicalContinuityVerified"]
          for a in alternatives
      ))

check("All source files unchanged",
      all(sha(p)==hashes[k] for k,p in paths.items()))

passed=sum(t["pass"] for t in tests)

summary={
    "experiment":"ST-002A.1",
    "verdict":"PASS" if passed==len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "syntheticInsertionWidth":2,
    "syntheticRollbackVerified":rollback(tx)==fixture,
    "realCut":cut,
    "realSolidGroups":{k:len(v) for k,v in groups.items()},
    "realZoneGroups":zone_groups,
    "spanningReview":groups["spanning"],
    "originalNominalGap":round(original_gap,6),
    "alternatives":[{
        k:v for k,v in a.items()
        if k not in ("westTranslationCandidates","spanningReview")
    } for a in alternatives],
    "realTransformations":0,
    "constructionAuthorized":False,
    "failedChecks":[t["name"] for t in tests if not t["pass"]],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "publication":"pending"
}

receipt={
    "summary":summary,
    "tests":tests,
    "syntheticTransaction":tx,
    "groups":groups,
    "zoneGroups":zone_groups,
    "alternatives":alternatives,
    "sourceHashes":hashes,
    "instrumentSha256":sha("insertion.py")
}

path=Path("evidence/st002a1.json")
path.write_text(json.dumps(receipt,separators=(",",":")))
summary["receiptSha256"]=sha(path)

def esc(s):
    return html.escape(str(s),quote=True)

page="""<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>ST-002A.1 Spatial Insertion</title>
<style>
body{background:#14201b;color:#e5eee8;font:16px system-ui;padding:20px}
main{max-width:1000px;margin:auto}
section{background:#202d26;padding:18px;border-radius:12px;margin:12px 0}
svg{width:100%;max-height:560px;background:#17231d}
select{width:100%;padding:10px;font:inherit}
pre{white-space:pre-wrap;overflow-wrap:anywhere}
.pass{color:#a6dfb9}.fail{color:#ffa28e}
</style></head><body><main>
<h1>Spatial insertion — ST-002A.1</h1>
"""

page+="<section><h2>"+esc(summary["verdict"])+" · "+esc(summary["tests"])+"</h2>"
page+="<p>Synthetic reversible insertion. Real map reconnaissance only.</p></section>"

page+="""
<section><h2>Constructed synthetic candidate</h2>
<svg id="synthetic" viewBox="-14 -1 26 12"></svg>
<p>Dashed: original envelope. Blue: translated terrace.
Gold: inserted strip. Green: retained eastern court.</p>
</section>
<section><h2>Real map — insertion classification</h2>
<select id="width"></select>
<p id="status"></p>
<svg id="real" viewBox="-17 -13 32 33"></svg>
<p>Blue: west-side translation candidates.
Green: east-side retained geometry.
Orange: spanning components requiring review.
Gold: proposed insertion strip.
Real geometry remains at its original coordinates.</p>
<pre id="details"></pre></section>
<section><h2>Automated qualification</h2><ul>
"""

for t in tests:
    page+='<li class="'+("pass" if t["pass"] else "fail")+'">'
    page+=("PASS " if t["pass"] else "FAIL ")+esc(t["name"])+"</li>"

page+="</ul></section><script>const data="+json.dumps({
    "synthetic":tx,
    "solids":m["solids"],
    "groups":groups,
    "alternatives":alternatives,
    "bounds":m["bounds"],
    "cut":cut
})+";"

page+="""
const ns='http://www.w3.org/2000/svg';
function shape(parent,tag,attrs){
 const el=document.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs))el.setAttribute(k,v);
 parent.appendChild(el);
 return el;
}
function rect(parent,b,fill,stroke,dash=''){
 return shape(parent,'rect',{
  x:b.x0,y:b.z0,width:b.x1-b.x0,height:b.z1-b.z0,
  fill,stroke,'stroke-width':.06,'stroke-dasharray':dash
 });
}
function solid(parent,s,color){
 const el=s.kind==='disc'?
  shape(parent,'circle',{
   cx:s.x,cy:s.z,r:s.r,fill:color,
   stroke:'#aabdb2','stroke-width':.04
  }):rect(parent,s,color,'#aabdb2');
 const title=document.createElementNS(ns,'title');
 title.textContent=s.id;
 el.appendChild(title);
}
const syn=document.getElementById('synthetic');
const t=data.synthetic;
rect(syn,t.candidate.bounds,'#819b8c22','#819b8c');
for(const s of t.candidate.solids){
 solid(syn,s,s.id==='ground'?'#819b8c11':
  s.id.startsWith('west')?'#7898b577':'#538b7966');
}
rect(syn,{x0:-2,x1:0,z0:0,z1:10},'#e6bd6655','#e6bd66');
rect(syn,t.original.bounds,'none','#ffffff','.2 .15');

const choice=document.getElementById('width');
for(const [i,a] of data.alternatives.entries()){
 const option=document.createElement('option');
 option.value=i;
 option.textContent=a.width+' m insertion';
 choice.appendChild(option);
}
choice.value=3;
function render(){
 const a=data.alternatives[Number(choice.value)];
 const plan=document.getElementById('real');
 plan.replaceChildren();
 for(const s of data.solids){
  const color=data.groups.spanning.includes(s.id)?
   '#e5845d77':data.groups.west.includes(s.id)?
   '#7898b566':'#538b7955';
  solid(plan,s,color);
 }
 if(a.width>0)rect(plan,{
  x0:data.cut-a.width,x1:data.cut,
  z0:data.bounds.z0,z1:data.bounds.z1
 },'#e6bd6644','#e6bd66');
 document.getElementById('status').textContent=
  'Nominal gap: '+a.nominalGap+' m — '+
  (a.nominalWidthSatisfied?'width threshold met':'insufficient width')+
  '; physical feasibility unverified';
 document.getElementById('details').textContent=
  JSON.stringify(a,null,2);
}
choice.addEventListener('change',render);
render();
</script></main></body></html>
"""

viewer=Path("evidence/st002a1.html")
viewer.write_text(page)
summary["viewerSha256"]=sha(viewer)

print(json.dumps(summary,indent=2))
