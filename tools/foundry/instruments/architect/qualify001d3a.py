import copy
import hashlib
import html
import json
import math
import time
from pathlib import Path

from transaction import stage, rollback, digest

start = time.monotonic()
tests = []

def check(name, condition):
    tests.append({
        "name": name,
        "pass": bool(condition)
    })

def sha(path):
    return hashlib.sha256(
        Path(path).read_bytes()
    ).hexdigest()

def load(path):
    return json.loads(Path(path).read_text())

def rejects(fn):
    try:
        fn()
        return False
    except ValueError:
        return True

base = Path("/root/foundry-commission-001")

paths = {
    "map": base / "source/map.json",
    "proposals":
        base / "evidence/commission001c2.json",
    "diagnosis":
        Path("evidence/architect001d2.json"),
    "selection":
        Path("evidence/architect001d2b.json"),
    "recognition":
        Path("evidence/architect001d1.json")
}

expected = {
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "proposals":
    "202aa2cfd9e152f602eb92a80eac8e315e49af4cc38dd0b8c4d5fcbfa4c1a368",
    "diagnosis":
    "e0e02d38420df44f253c2cc802eaec63ed25d250baa82d2e91a59d1268e729d3",
    "selection":
    "d60a74d2814be0bbff950c9292409fce2b8340ae18a86a3f2acf1f25cf245440",
    "recognition":
    "8c8a1848e26ae76d47fd47b78f2fbc98d3c1dc594f3d1cef9498b9e65d88d235"
}

hashes = {k:sha(p) for k,p in paths.items()}

check("All inherited source identities verified",
      hashes == expected)

if hashes != expected:
    raise SystemExit("Source integrity failure")

m = load(paths["map"])
prior = load(paths["proposals"])
diagnosis = load(paths["diagnosis"])
selection = load(paths["selection"])
recognition = load(paths["recognition"])

pid = "attachment-proposal-4345"

p = next(
    p for p in prior["candidates"]
    if p["id"] == pid
)

d = next(
    d for d in diagnosis["dossiers"]
    if d["proposalId"] == pid
)

check("Proposal inherited from qualified shortlist",
      any(s["id"] == pid for s in selection["selected"]))

solids = {s["id"]:s for s in m["solids"]}
anchors = {a["id"]:a for a in m["anchors"]}
audit = recognition["audit"]

conflicts = sorted(p["obstructions"])
affected = sorted(p["affectedAnchors"])
assemblies = d["architecturalKey"]["assemblies"]

check("Exact conflict identities preserved",
      conflicts == d["conflicts"])

check("All obstructing solids recovered",
      all(sid in solids for sid in conflicts))

check("All affected anchors recovered",
      all(aid in anchors for aid in affected))

check("No recorded protected conflicts",
      not d["obligations"]["protectedComponents"])

check("No recorded unresolved memberships",
      not d["obligations"]["unresolvedMembership"])

check("Two affected anchors inherited",
      len(affected) == 2)

check("Proposal geometry is nonempty",
      bool(p["pieces"]))

check("Expected run inherited",
      abs(p["run"]-5.55) < 1e-6)

check("Expected footprint inherited",
      abs(p["footprint"]-22.275) < 1e-6)

assembly_details = [
    audit["assemblies"][aid]
    for aid in assemblies
]

member_ids = sorted({
    sid
    for assembly in assembly_details
    for sid in assembly["members"]
})

check("All implicated assembly members recovered",
      bool(member_ids)
      and all(sid in solids for sid in member_ids))

# Qualify transaction mechanics using synthetic
# geometry. Do not modify actual environment solids.

fixture = {
    "solids": [
        {"id":"a","kind":"slab","y1":1},
        {"id":"b","kind":"slab","y1":2},
        {"id":"c","kind":"slab","y1":3}
    ],
    "anchors":[{"id":"anchor"}],
    "graph":{"edges":[]}
}

original_fixture = digest(fixture)

operations = [
    {
        "action":"replace","id":"a",
        "value":{"id":"a","kind":"slab","y1":4}
    },
    {"action":"remove","id":"b"},
    {
        "action":"add","id":"d",
        "value":{"id":"d","kind":"slab","y1":5}
    }
]

tx = stage(fixture, operations, {"a","b","d"})

check("Staged transaction changes isolated copy",
      digest(tx["candidate"]) != original_fixture
      and digest(fixture) == original_fixture)

check("Mixed operations applied correctly",
      [s["id"] for s in tx["candidate"]["solids"]]
      == ["a","c","d"]
      and tx["candidate"]["solids"][0]["y1"] == 4)

check("Rollback restores original exact object",
      rollback(tx) == fixture)

check("Rollback restores original digest",
      digest(rollback(tx)) == original_fixture)

check("Non-geometry metadata preserved",
      tx["candidate"]["anchors"] == fixture["anchors"]
      and tx["candidate"]["graph"] == fixture["graph"])

check("Unauthorized mutation refused",
      rejects(lambda: stage(
          fixture,
          [{"action":"remove","id":"c"}],
          {"a"}
      )))

check("Duplicate operations refused",
      rejects(lambda: stage(
          fixture,
          [
              {"action":"remove","id":"a"},
              {"action":"remove","id":"a"}
          ],
          {"a"}
      )))

check("Existing identity cannot be added",
      rejects(lambda: stage(
          fixture,
          [{
              "action":"add","id":"a",
              "value":{"id":"a"}
          }],
          {"a"}
      )))

check("Missing target cannot be removed",
      rejects(lambda: stage(
          fixture,
          [{"action":"remove","id":"missing"}],
          {"missing"}
      )))

check("Replacement identity mismatch refused",
      rejects(lambda: stage(
          fixture,
          [{
              "action":"replace","id":"a",
              "value":{"id":"other"}
          }],
          {"a"}
      )))

tampered = copy.deepcopy(tx)
tampered["candidate"]["solids"][0]["y1"] = 999

check("Tampered candidate rollback refused",
      rejects(lambda: rollback(tampered)))

# Actual environment no-op control.

control = stage(m, [], set())

check("Actual environment no-op is exact",
      control["candidate"] == m
      and rollback(control) == m)

check("Actual environment mutation not authorized",
      rejects(lambda: stage(
          m,
          [{"action":"remove","id":conflicts[0]}],
          set()
      )))

check("All inherited files unchanged",
      all(sha(path) == hashes[k]
          for k,path in paths.items()))

inspection = {
    "proposal": p,
    "dossier": d,
    "conflictingSolids": [
        solids[sid] for sid in conflicts
    ],
    "affectedAnchors": [
        anchors[aid] for aid in affected
    ],
    "assemblies": assembly_details,
    "assemblySolids": [
        solids[sid] for sid in member_ids
    ],
    "allowedRealOperations": [],
    "physicalImpactVerified": False
}

# Build a top-down diagnostic SVG. This is a
# spatial inspection, not a navigation simulation.

def esc(v):
    return html.escape(str(v),quote=True)

def rect(s):
    if s["kind"] == "disc":
        return (
            s["x"]-s["r"], s["z"]-s["r"],
            s["x"]+s["r"], s["z"]+s["r"]
        )

    if all(k in s for k in ("x0","z0","x1","z1")):
        return tuple(
            s[k] for k in ("x0","z0","x1","z1")
        )

    return None

# Accommodate alternate disc coordinate names.

def bounds_of(s):
    if s.get("kind") == "disc":
        x = s.get("x",s.get("cx"))
        z = s.get("z",s.get("cz"))
        r = s.get("r",s.get("radius"))

        if None not in (x,z,r):
            return (x-r,z-r,x+r,z+r)

        return None

    return rect(s)

boxes = [
    bounds_of(s) for s in m["solids"]
]

boxes = [b for b in boxes if b is not None]

xmin = min(b[0] for b in boxes)-1
zmin = min(b[1] for b in boxes)-1
xmax = max(b[2] for b in boxes)+1
zmax = max(b[3] for b in boxes)+1

width = xmax-xmin
height = zmax-zmin

svg = [
    f'<svg viewBox="{xmin} {zmin} {width} {height}" '
    'xmlns="http://www.w3.org/2000/svg">'
]

def draw(s,fill,stroke,opacity=1):
    b = bounds_of(s)

    if b is None:
        return ""

    x0,z0,x1,z1 = b

    return (
        f'<rect x="{x0}" y="{z0}" '
        f'width="{x1-x0}" height="{z1-z0}" '
        f'fill="{fill}" stroke="{stroke}" '
        f'stroke-width=".035" opacity="{opacity}">'
        f'<title>{esc(s.get("id",s.get("kind")))}</title>'
        '</rect>'
    )

for s in m["solids"]:
    svg.append(draw(s,"#65756e","#263b33",.35))

for sid in member_ids:
    svg.append(draw(solids[sid],"#b49b65","#ead6a6",.8))

for sid in conflicts:
    svg.append(draw(solids[sid],"#d76c58","#ffb29d",.9))

for piece in p["pieces"]:
    svg.append(draw(piece,"#54cbb3","#b4ffe9",.55))

for a in m["anchors"]:
    color = (
        "#ffcf71" if a["id"] in affected
        else "#d9e4df"
    )

    svg.append(
        f'<circle cx="{a["x"]}" cy="{a["z"]}" '
        f'r=".14" fill="{color}">'
        f'<title>{esc(a["id"])}</title></circle>'
    )

for aid in affected:
    a = anchors[aid]

    svg.append(
        f'<text x="{a["x"]+.2}" y="{a["z"]-.2}" '
        'font-size=".35" fill="#ffdf96">'
        f'{esc(aid)}</text>'
    )

svg.append("</svg>")

check("Every proposal piece represented in plan",
      all(bounds_of(s) is not None for s in p["pieces"]))

check("Every conflict represented in plan",
      all(bounds_of(solids[sid]) is not None
          for sid in conflicts))

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment":"Architect-001D.3A",
    "verdict":"PASS" if passed == len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "proposal":pid,
    "source":p["source"],
    "target":p["target"],
    "points":p["points"],
    "pieces":p["pieces"],
    "conflictingSolids":[
        {
            "id":sid,
            "kind":solids[sid]["kind"],
            "role":solids[sid].get("role")
        }
        for sid in conflicts
    ],
    "assemblies":assemblies,
    "assemblyMemberCount":len(member_ids),
    "affectedAnchors":[
        {
            "id":aid,
            "x":anchors[aid]["x"],
            "z":anchors[aid]["z"],
            "zone":anchors[aid].get("zone")
        }
        for aid in affected
    ],
    "circulationObligations":
        d["obligations"]["circulation"],
    "protectedConflicts":
        d["obligations"]["protectedComponents"],
    "directCameraReview":
        d["obligations"]["directCameraReview"],
    "contextualCameraReview":
        d["obligations"]["contextualCameraReview"],
    "syntheticRollbackVerified":
        rollback(tx) == fixture,
    "realEnvironmentOperations":0,
    "failedChecks":[
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "physicalImpactVerified":False,
    "constructionAuthorized":False,
    "publication":"pending"
}

receipt = {
    "summary":summary,
    "tests":tests,
    "inspection":inspection,
    "syntheticTransaction":tx,
    "sourceHashes":hashes,
    "instrumentSha256":sha("transaction.py")
}

path = Path("evidence/architect001d3a.json")

path.write_text(json.dumps(
    receipt,separators=(",",":")
))

summary["receiptSha256"] = sha(path)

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
<title>Architect 001D.3A</title>
<style>
body{font:16px system-ui;background:#15201d;
color:#e6eee9;margin:0;padding:20px}
main{max-width:1050px;margin:auto}
.card{border:1px solid #42594e;
border-radius:12px;padding:16px;margin:14px 0;
background:#202c27}
svg{display:block;width:100%;max-height:720px;
background:#18221e}
pre{overflow:auto;white-space:pre-wrap;
font-size:13px}
.pass{color:#a4dfb9}.fail{color:#ff9d90}
.legend{display:flex;flex-wrap:wrap;gap:16px}
</style></head><body><main>
<h1>Architect 001D.3A</h1>
<p>Proposal 4345 — inspection before intervention</p>
"""

page += (
    '<section class="card"><h2>'+
    esc(summary["verdict"])+" · "+
    esc(summary["tests"])+" checks</h2>"+
    '<p>Original environment preserved. '
    'Synthetic transaction rollback tested.</p></section>'
)

page += (
    '<section class="card"><h2>Spatial inspection</h2>'+
    '<div class="legend">'+
    '<span style="color:#54cbb3">Proposed ramp</span>'+
    '<span style="color:#d76c58">Conflicts</span>'+
    '<span style="color:#b49b65">Assembly members</span>'+
    '<span style="color:#ffcf71">Affected anchors</span>'+
    '</div>'+''.join(svg)+
    '<p>Top-down bounding footprints; vertical '
    'clearance and actual walkability not verified.</p>'+
    '</section>'
)

page += (
    '<section class="card"><h2>Dependency dossier</h2>'+
    '<pre>'+esc(json.dumps({
        "conflicts":summary["conflictingSolids"],
        "assemblies":assemblies,
        "anchors":summary["affectedAnchors"],
        "circulation":summary["circulationObligations"],
        "cameras":summary["contextualCameraReview"]
    },indent=2))+'</pre></section>'
)

page += (
    '<section class="card"><h2>Automated checks</h2>'+
    '<ul>'+checks+'</ul></section>'+
    '<section class="card"><h2>Construction status</h2>'+
    '<p>Inspection only. No real assembly replacement, '
    'physical verification or construction approval.</p>'+
    '</section></main></body></html>'
)

viewer = Path("evidence/architect001d3a.html")
viewer.write_text(page)

summary["viewerSha256"] = sha(viewer)

print(json.dumps(summary,indent=2))
