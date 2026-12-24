import hashlib
import html
import json
import time
from pathlib import Path

from relationships import (
    build,impact,overlap,contains,
    adjacency,boundary_contact,
    intersects_solid,sweep,zone_bounds
)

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

def box(x0,z0,x1,z1):
    return dict(zip(
        ("x0","z0","x1","z1"),
        (x0,z0,x1,z1)
    ))

paths={
    "map":Path(
        "/root/foundry-commission-001/source/map.json"
    ),
    "recognition":Path(
        "/opt/foundry/instruments/architect/"
        "evidence/architect001d1.json"
    ),
    "previous":Path("evidence/st001ab.json"),
    "transformer":Path("transformer.py")
}

expected={
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "recognition":
    "8c8a1848e26ae76d47fd47b78f2fbc98d3c1dc594f3d1cef9498b9e65d88d235",
    "previous":
    "ab7f3a1f1ee715e0bb4007d1b82bf6c5830af78e0bb41bdb94cd894e61944f1e"
}

hashes={k:sha(p) for k,p in paths.items()}

check(
    "Inherited source hashes verified",
    all(hashes[k]==v for k,v in expected.items())
)

if not tests[-1]["pass"]:
    raise SystemExit("Source integrity failure")

previous=load(paths["previous"])

check(
    "Spatial Transformer instrument inherited",
    hashes["transformer"]
    ==previous["instrumentSha256"]
)

m=load(paths["map"])
audit=load(paths["recognition"])["audit"]

# Analytic controls.

a=box(0,0,10,10)

check("Contained rectangle recognized",
      contains(a,box(2,2,4,4)))

check("Partial overlap measured",
      overlap(a,box(8,8,12,12))==4)

check("Boundary adjacency is not area overlap",
      overlap(a,box(10,0,12,10))==0)

check("Shared edge length measured",
      adjacency(a,box(10,2,12,8))==[{
          "side":"x1",
          "neighborSide":"x0",
          "length":6
      }])

check("Corner contact is not shared edge",
      not adjacency(a,box(10,10,12,12)))

check("Separated zones not adjacent",
      not adjacency(a,box(11,0,12,10)))

s={"kind":"slab",**box(9,2,11,4)}

check("Boundary crossing distinguished",
      boundary_contact(a,s,"x1")["kind"]
      =="boundary_crossing")

s={"kind":"slab",**box(9,2,10,4)}

check("Boundary coincidence distinguished",
      boundary_contact(a,s,"x1")["kind"]
      =="boundary_coincidence")

check("Contact does not prove attachment",
      boundary_contact(a,s,"x1")[
          "attachmentVerified"
      ] is False)

disc={"kind":"disc","x":0,"z":0,"r":1}

check("Disc bounding-box false positive rejected",
      not intersects_solid(
          box(.8,.8,1.2,1.2),disc
      ))

check("Actual disc overlap recognized",
      intersects_solid(
          box(.5,.5,1,1),disc
      ))

check("Disc tangency has no positive area",
      not intersects_solid(
          box(1,-.5,2,.5),disc
      ))

new,strip=sweep(a,"x0",-2)

check("Expansion swept region exact",
      new==box(-2,0,10,10)
      and strip==box(-2,0,0,10))

new,strip=sweep(a,"x1",-2)

check("Contraction swept region exact",
      new==box(0,0,8,10)
      and strip==box(8,0,10,10))

# Actual environment.

graph=build(m,audit)

check("All eleven declared zones recovered",
      len(graph)==11)

solid_ids={s["id"] for s in m["solids"]}
anchor_ids={a["id"] for a in m["anchors"]}

check("All recognized solids have source identities",
      all(
          r["solid"] in solid_ids
          for z in graph.values()
          for r in z["solids"]
      ))

check("All associated anchors have source identities",
      all(
          aid in anchor_ids
          for z in graph.values()
          for aid in z["anchors"]
      ))

check("All inherited assemblies resolve",
      all(
          aid in audit["assemblies"]
          for z in graph.values()
          for r in z["solids"]
          for aid in r["assemblies"]
      ))

practice=graph["practice_court"]

check("Practice dimensions exact",
      abs(practice["dimensions"]["area"]
          -11.68*9.84)<1e-6)

tea=next(
    n for n in practice["neighbors"]
    if n["zone"]=="tea_court"
)

check("Practice-tea shared boundary recovered",
      any(
          s["side"]=="x0"
          and abs(s["length"]-9.84)<1e-6
          for s in tea["sharedBoundaries"]
      ))

check("Practice-tea zones do not overlap",
      tea["overlapArea"]<=1e-7)

check("Connector overlap retained",
      any(
          n["zone"]=="shrine_way"
          and n["overlapArea"]>0
          for n in graph["tea_court"]["neighbors"]
      ))

check("Western stair graph connection recovered",
      any(
          e["id"]=="e5"
          for e in practice["passages"]
      ))

check("Practice anchor association recovered",
      "A-practice" in practice["anchors"])

check("Western stair assembly recognized",
      any(
          "S0w" in r["assemblies"]
          for r in practice["solids"]
      ))

# All zones, four boundaries, both directions.
# The one-metre perturbation is a diagnostic
# hypothesis, not a construction authorization.

impacts=[]

for zid in sorted(graph):
    for side in ("x0","x1","z0","z1"):
        for delta in (-1,1):
            impacts.append(
                impact(m,graph,zid,side,delta)
            )

check("All 88 boundary perturbations evaluated",
      len(impacts)==88)

west=next(
    i for i in impacts
    if i["zone"]=="practice_court"
    and i["side"]=="x0"
    and i["delta"]==-1
)

check("Western expansion area change exact",
      abs(west["areaDelta"]-9.84)<1e-6)

check("Western expansion implicates tea court",
      "tea_court" in west["potentiallyAffectedZones"])

check("Western expansion implicates staircase",
      all(
          sid in west["potentiallyAffectedSolids"]
          for sid in ("S0-w1","S0-w2","S0-w3")
      ))

check("Western expansion implicates terrace",
      "C-west" in west["potentiallyAffectedSolids"])

check("External map-boundary review nonvacuous",
      any(i["outsideMapBounds"] for i in impacts))

check("All impact identities resolve",
      all(
          set(i["potentiallyAffectedSolids"])
          <=solid_ids
          and set(i["potentiallyAffectedZones"])
          <=set(graph)
          for i in impacts
      ))

check("No geometric ownership inferred",
      all(
          not r["ownershipVerified"]
          for z in graph.values()
          for r in z["solids"]
      ))

check("No transformations authorized",
      all(
          not i["constructionAuthorized"]
          for i in impacts
      ))

check("Source files unchanged",
      all(sha(p)==hashes[k]
          for k,p in paths.items()))

passed=sum(t["pass"] for t in tests)

summary={
    "experiment":"ST-001C",
    "verdict":"PASS" if passed==len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "zones":len(graph),
    "solidZoneRelationships":sum(
        len(z["solids"]) for z in graph.values()
    ),
    "boundaryContacts":sum(
        len(r["contacts"])
        for z in graph.values()
        for r in z["solids"]
    ),
    "zoneNeighborRelationships":sum(
        len(z["neighbors"]) for z in graph.values()
    ),
    "boundaryPerturbations":len(impacts),
    "outsideMapBounds":sum(
        i["outsideMapBounds"] for i in impacts
    ),
    "westernExpansion":west,
    "ownershipVerified":False,
    "realTransformations":0,
    "constructionAuthorized":False,
    "failedChecks":[
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "publication":"pending"
}

receipt={
    "summary":summary,
    "tests":tests,
    "graph":graph,
    "impacts":impacts,
    "sourceHashes":hashes,
    "instrumentSha256":sha("relationships.py")
}

path=Path("evidence/st001c.json")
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
<title>ST-001C Spatial Relationships</title>
<style>
body{font:16px system-ui;background:#14201b;
color:#e5eee8;margin:0;padding:20px}
main{max-width:1100px;margin:auto}
.card{background:#202d26;border:1px solid #435a4c;
border-radius:12px;padding:16px;margin:12px 0}
svg{display:block;width:100%;max-height:620px;
background:#17231d}
select{font:inherit;color:#e5eee8;
background:#293b31;border:1px solid #617b6c;
padding:10px;border-radius:6px;width:100%}
.controls{display:grid;grid-template-columns:
repeat(auto-fit,minmax(140px,1fr));gap:10px}
pre{white-space:pre-wrap;overflow-wrap:anywhere;
font-size:13px}
.pass{color:#a6dfb9}.fail{color:#ffa28e}
small{color:#b9cbbf}
</style></head><body><main>
<h1>Spatial Transformer ST-001C</h1>
<p>Real environment dependency recognition</p>
"""

page+=(
    '<section class="card"><h2>'
    +esc(summary["verdict"])+' · '
    +esc(summary["tests"])+' checks</h2><p>'
    +esc(len(impacts))
    +' boundary perturbations evaluated. '
    'No environment geometry modified.</p></section>'
)

page+="""
<section class="card">
<h2>Boundary impact explorer</h2>
<div class="controls">
<label>Zone<select id="zone"></select></label>
<label>Boundary<select id="side">
<option value="x0">West</option>
<option value="x1">East</option>
<option value="z0">North</option>
<option value="z1">South</option>
</select></label>
<label>Displacement<select id="delta">
<option value="-1">−1 metre</option>
<option value="1">+1 metre</option>
</select></label>
</div>
<p id="status"></p>
<svg id="plan" viewBox="-14 -14 30 34"></svg>
<p><small>Teal: selected zone. Gold: swept region.
Orange: potentially affected solids.
Dashed white: proposed boundary.
This is impact reconnaissance, not a constructed map.</small></p>
<pre id="details"></pre>
</section>
"""

page+=(
    '<section class="card"><h2>Automated checks</h2>'
    '<ul>'+checks+'</ul></section>'
)

page+='<script>const data='+json.dumps({
    "graph":graph,
    "impacts":impacts,
    "solids":m["solids"],
    "anchors":m["anchors"]
})+';'

page+="""
const ns='http://www.w3.org/2000/svg';
const plan=document.getElementById('plan');
const zone=document.getElementById('zone');
const side=document.getElementById('side');
const delta=document.getElementById('delta');

for(const key of Object.keys(data.graph)){
 const option=document.createElement('option');
 option.value=key;
 option.textContent=key;
 zone.appendChild(option);
}

zone.value='practice_court';

function shape(tag,attrs,parent=plan){
 const el=document.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs))
  el.setAttribute(k,v);
 parent.appendChild(el);
 return el;
}

function rect(b,fill,stroke,dash=''){
 return shape('rect',{
  x:b.x0,y:b.z0,
  width:b.x1-b.x0,height:b.z1-b.z0,
  fill,stroke,'stroke-width':.055,
  'stroke-dasharray':dash
 });
}

function label(x,z,text,size=.48){
 const el=shape('text',{
  x,y:z,'font-size':size,
  fill:'#e5eee8','text-anchor':'middle'
 });
 el.textContent=text;
}

function tooltip(el,text){
 const title=document.createElementNS(ns,'title');
 title.textContent=text;
 el.appendChild(title);
}

function render(){
 const selected=zone.value;
 const i=data.impacts.find(
  p=>p.zone===selected&&p.side===side.value
   &&p.delta===Number(delta.value)
 );

 plan.replaceChildren();

 for(const [key,z] of Object.entries(data.graph)){
  rect(z.bounds,
   key===selected?'#538b7944':'#819b8c15',
   key===selected?'#76c9a7':'#819b8c',
   key===selected?'':'.2 .15'
  );
 }

 for(const s of data.solids){
  const affected=i.potentiallyAffectedSolids.includes(s.id);
  const color=affected?'#e5845d99':'#82948b22';
  let el;

  if(s.kind==='disc'){
   el=shape('circle',{
    cx:s.x,cy:s.z,r:s.r,
    fill:color,stroke:'#819b8c',
    'stroke-width':.045
   });
  }else{
   el=rect(s,color,
    affected?'#e5845d':'#43594c');
  }

  tooltip(el,s.id);
 }

 rect(i.sweptRegion,'#e6bd6655','#e6bd66');
 rect(i.newBounds,'none','#ffffff','.25 .15');

 for(const a of data.anchors){
  const affected=i.anchorsInSweptRegion.includes(a.id);
  const el=shape('circle',{
   cx:a.x,cy:a.z,r:affected?.2:.11,
   fill:affected?'#ffcf66':'#e5eee8'
  });
  tooltip(el,a.id);
 }

 for(const [key,z] of Object.entries(data.graph)){
  const b=z.bounds;
  label((b.x0+b.x1)/2,
        (b.z0+b.z1)/2,key);
 }

 document.getElementById('status').textContent=
  'Area change: '+i.areaDelta.toFixed(2)+' m²; '+
  i.potentiallyAffectedSolids.length+
  ' potentially affected solids; '+
  i.potentiallyAffectedZones.length+
  ' neighboring zones';

 document.getElementById('details').textContent=
  JSON.stringify(i,null,2);
}

for(const control of [zone,side,delta])
 control.addEventListener('change',render);

render();
</script></main></body></html>
"""

viewer=Path("evidence/st001c.html")
viewer.write_text(page)

summary["viewerSha256"]=sha(viewer)

print(json.dumps(summary,indent=2))
