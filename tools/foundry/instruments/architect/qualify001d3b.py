import hashlib
import html
import json
import math
import time
from collections import Counter
from pathlib import Path

from prioritize import endpoint_zones
from preserve_activity import (
    disc_geometry,
    disc_intersection,
    intersection_area,
    width_and_grade,
    screen
)

start = time.monotonic()
tests = []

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

base = Path("/root/foundry-commission-001")

paths = {
    "map":base/"source/map.json",
    "proposals":base/"evidence/commission001c2.json",
    "inventory":base/"evidence/commission001b.json",
    "diagnosis":Path("evidence/architect001d2.json"),
    "inspection":Path("evidence/architect001d3a.json"),
    "selection":Path("evidence/architect001d2b.json"),
    "priorityInstrument":Path("prioritize.py")
}

expected = {
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "proposals":
    "202aa2cfd9e152f602eb92a80eac8e315e49af4cc38dd0b8c4d5fcbfa4c1a368",
    "inventory":
    "28b7396ecaf887e4de643cbad9b6d66728ef0557aa5644ac3c89651c2e15d254",
    "diagnosis":
    "e0e02d38420df44f253c2cc802eaec63ed25d250baa82d2e91a59d1268e729d3",
    "inspection":
    "8709625437b1dbf7594e3ef30821f762ffd0623b03570cd40d450b73ee862301",
    "selection":
    "d60a74d2814be0bbff950c9292409fce2b8340ae18a86a3f2acf1f25cf245440"
}

hashes = {k:sha(p) for k,p in paths.items()}

check("All inherited receipts and map verified",
      all(hashes[k]==v for k,v in expected.items()))

if not tests[-1]["pass"]:
    raise SystemExit("Inherited source integrity failure")

selection = load(paths["selection"])

check(
    "Endpoint instrument identity verified",
    hashes["priorityInstrument"]
    == selection["instrumentSha256"]
)

if not tests[-1]["pass"]:
    raise SystemExit("Endpoint instrument integrity failure")

m = load(paths["map"])
prior = load(paths["proposals"])
inventory = load(paths["inventory"])
diagnosis = load(paths["diagnosis"])
inspection = load(paths["inspection"])

proposals = {
    p["id"]:p for p in prior["candidates"]
}

dossiers = {
    d["proposalId"]:d for d in diagnosis["dossiers"]
}

stations = {
    s["id"]:s for s in inventory["stations"]
}

check("Complete proposal population inherited",
      len(proposals)==13136
      and set(proposals)==set(dossiers))

discs = [
    s for s in m["solids"]
    if s["kind"]=="disc"
]

check("Unique arena disc recovered",
      len(discs)==1)

if len(discs)!=1:
    raise SystemExit("Arena identity ambiguous")

disc = discs[0]
cx,cz,radius = disc_geometry(disc)

check("Arena radius inherited",
      abs(radius-4)<1e-6)

stair_members = {
    s["id"]
    for s in inspection["inspection"]["assemblySolids"]
}

check("Western stair assembly inherited",
      stair_members=={"S0-w1","S0-w2","S0-w3"})

# Independent analytic controls for the
# activity-area intersection instrument.

unit = {"x":0,"z":0,"r":1}

def rect(x0,z0,x1,z1):
    return {
        "x0":x0,"z0":z0,
        "x1":x1,"z1":z1
    }

check(
    "Contained rectangle intersects disc",
    disc_intersection(
        rect(-.25,-.25,.25,.25),unit
    )
)

check(
    "Separated rectangle does not intersect",
    not disc_intersection(
        rect(2,2,3,3),unit
    )
)

check(
    "Tangent rectangle does not occupy disc area",
    not disc_intersection(
        rect(1,-.5,2,.5),unit
    )
)

check(
    "Corner overlap detected",
    disc_intersection(
        rect(.6,.6,1.2,1.2),unit
    )
)

check(
    "Bounding-box false positive rejected",
    not disc_intersection(
        rect(.8,.8,1.2,1.2),unit
    )
)

check(
    "Contained area estimate correct",
    abs(intersection_area(
        rect(-.25,-.25,.25,.25),unit
    )-.25)<1e-6
)

check(
    "Full disc area estimate within tolerance",
    abs(intersection_area(
        rect(-2,-2,2,2),unit,4096
    )-math.pi)<.001
)

seed = proposals["attachment-proposal-4345"]

seed_result = screen(
    seed,dossiers[seed["id"]],
    disc,stair_members
)

check(
    "Original seed fails arena preservation",
    not seed_result["eligible"]
    and "arena_intrusion" in seed_result["reasons"]
)

check(
    "Original seed fails activity preservation",
    "activity_conflict" in seed_result["reasons"]
)

check(
    "Original seed has only western stair conflicts",
    seed_result["mode"]=="stair_replacement"
)

check(
    "Original seed dimensions pass",
    all(width_and_grade(p) for p in seed["pieces"])
)

# Screen the inherited population using the
# previously qualified endpoint proxy.

population = []
unknown_endpoints = 0

for pid,p in sorted(proposals.items()):
    zones,basis = endpoint_zones(
        p,stations,m["anchors"]
    )

    if basis!="nearest_anchor_proxy":
        unknown_endpoints += 1
        continue

    if zones != ["practice_court","tea_court"]:
        continue

    result = screen(
        p,dossiers[pid],disc,stair_members
    )

    result["endpointZones"] = zones
    result["endpointBasis"] = basis

    result["arenaOverlapEstimate"] = round(
        sum(
            intersection_area(
                p["pieces"][i],disc
            )
            for i in result["intrudingPieces"]
        ),6
    )

    population.append(result)

check("Connection population nonempty",
      bool(population))

check("Seed included in connection population",
      any(p["id"]==seed["id"] for p in population))

check("All endpoint proxies resolved",
      unknown_endpoints==0)

eligible = [
    p for p in population if p["eligible"]
]

rejected = [
    p for p in population if not p["eligible"]
]

check("Population accounting exact",
      len(eligible)+len(rejected)==len(population))

check(
    "Every eligible candidate preserves arena footprint",
    all(
        not any(
            disc_intersection(piece,disc)
            for piece in proposals[p["id"]]["pieces"]
        )
        for p in eligible
    )
)

check(
    "Every eligible candidate has no recorded activity conflict",
    all(not p["activity"] for p in eligible)
)

check(
    "Every eligible candidate has no protected conflict",
    all(not p["protected"] for p in eligible)
)

check(
    "Every eligible candidate has only permitted conflict scope",
    all(set(p["conflicts"])<=stair_members
        for p in eligible)
)

# A nonvacuous positive synthetic control:
# valid ramp outside the arena, no conflicts.

synthetic = {
    "id":"synthetic-positive",
    "pieces":[{
        "kind":"ramp","axis":"x",
        "x0":10,"x1":18,
        "z0":10,"z1":12.7,
        "ya":0,"yb":1
    }],
    "obstructions":{},
    "footprint":21.6,
    "run":8,
    "landings":0
}

synthetic_dossier = {
    "obligations":{
        "protectedComponents":[],
        "directActivityReview":[],
        "unresolvedMembership":[],
        "unknownSolids":[],
        "unknownAnchors":[]
    }
}

check(
    "Positive synthetic preservation control",
    screen(
        synthetic,synthetic_dossier,
        disc,stair_members
    )["eligible"]
)

synthetic["pieces"][0]["yb"]=1.01

check(
    "Excess grade negative control",
    "invalid_dimensions" in screen(
        synthetic,synthetic_dossier,
        disc,stair_members
    )["reasons"]
)

synthetic["pieces"][0]["yb"]=1
synthetic["pieces"][0]["z1"]=12.69

check(
    "Insufficient width negative control",
    "invalid_dimensions" in screen(
        synthetic,synthetic_dossier,
        disc,stair_members
    )["reasons"]
)

# Select diagnostic examples. These are not
# final design scores or construction approvals.

def rank(p):
    return (
        len(p["protected"]),
        len(p["outsideAssemblyConflicts"]),
        len(p["activity"]),
        p["arenaOverlapEstimate"],
        p["footprint"],
        p["landings"],
        p["id"]
    )

eligible.sort(key=rank)
rejected.sort(key=rank)

examples = eligible[:6]

if len(examples)<6:
    examples += rejected[:6-len(examples)]

seed_screen = next(
    p for p in population
    if p["id"]==seed["id"]
)

if not any(
    p["id"]==seed["id"] for p in examples
):
    examples.append(seed_screen)

check(
    "No physical continuity invented",
    all(
        p["physicalContinuityVerified"] is False
        for p in population
    )
)

check(
    "No construction authorized",
    all(
        p["constructionAuthorized"] is False
        for p in population
    )
)

check("All inherited files unchanged",
      all(sha(p)==hashes[k] for k,p in paths.items()))

reasons = Counter(
    reason
    for p in rejected
    for reason in p["reasons"]
)

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment":"Architect-001D.3B",
    "verdict":"PASS" if passed==len(tests) else "FAIL",
    "tests":f"{passed}/{len(tests)}",
    "inheritedPopulation":len(proposals),
    "practiceTeaPopulation":len(population),
    "eligible":len(eligible),
    "eligibleAdditive":sum(
        p["mode"]=="additive" for p in eligible
    ),
    "eligibleStairReplacement":sum(
        p["mode"]=="stair_replacement"
        for p in eligible
    ),
    "rejected":len(rejected),
    "rejectionReasons":dict(reasons.most_common()),
    "arenaArea":round(math.pi*radius**2,6),
    "seedArenaOverlapEstimate":
        seed_screen["arenaOverlapEstimate"],
    "seedArenaOverlapPercent":round(
        100*seed_screen["arenaOverlapEstimate"]
        /(math.pi*radius**2),2
    ),
    "examples":examples,
    "searchOutcome":(
        "eligible_for_further_verification"
        if eligible else
        "no_eligible_inherited_proposal"
    ),
    "failedChecks":[
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds":round(time.monotonic()-start,3),
    "modelTokens":0,
    "physicalContinuityVerified":False,
    "constructionAuthorized":False,
    "publication":"pending"
}

receipt = {
    "summary":summary,
    "tests":tests,
    "population":population,
    "sourceHashes":hashes,
    "instrumentSha256":sha("preserve_activity.py"),
    "preservationPolicy":{
        "arenaFootprint":"preserve_entire_disc",
        "activityConflicts":0,
        "protectedConflicts":0,
        "permittedConflictScope":
            sorted(stair_members),
        "minimumWidth":2.7,
        "maximumGrade":.125
    }
}

path = Path("evidence/architect001d3b.json")
path.write_text(json.dumps(
    receipt,separators=(",",":")
))

summary["receiptSha256"]=sha(path)

# Self-contained spatial comparison viewer.

def esc(v):
    return html.escape(str(v),quote=True)

def draw_rect(s,fill,opacity,stroke):
    return (
        f'<rect x="{s["x0"]}" y="{s["z0"]}" '
        f'width="{s["x1"]-s["x0"]}" '
        f'height="{s["z1"]-s["z0"]}" '
        f'fill="{fill}" opacity="{opacity}" '
        f'stroke="{stroke}" stroke-width=".045">'
        f'<title>{esc(s.get("id",s.get("kind")))}</title>'
        '</rect>'
    )

def plan(result):
    p = proposals[result["id"]]

    svg = [
        '<svg viewBox="-13 -12 26 30" '
        'xmlns="http://www.w3.org/2000/svg">'
    ]

    for s in m["solids"]:
        if all(
            k in s for k in ("x0","x1","z0","z1")
        ):
            svg.append(
                draw_rect(
                    s,"#82948b",.22,"#4b6257"
                )
            )

    svg.append(
        f'<circle cx="{cx}" cy="{cz}" r="{radius}" '
        'fill="#c9a966" fill-opacity=".22" '
        'stroke="#e2bd70" stroke-width=".08"/>'
    )

    for s in m["solids"]:
        if s["id"] in result["conflicts"]:
            if all(
                k in s for k in ("x0","x1","z0","z1")
            ):
                svg.append(
                    draw_rect(
                        s,"#f17b65",.9,"#ffb5a6"
                    )
                )

    for i,piece in enumerate(p["pieces"]):
        color = (
            "#e5845d"
            if i in result["intrudingPieces"]
            else "#57c9ae"
        )

        svg.append(
            draw_rect(piece,color,.65,"#c6f9e9")
        )

    for a in m["anchors"]:
        color = (
            "#ffcb66" if a["id"] in result["activity"]
            else "#e5eee8"
        )

        svg.append(
            f'<circle cx="{a["x"]}" cy="{a["z"]}" '
            f'r=".13" fill="{color}">'
            f'<title>{esc(a["id"])}</title></circle>'
        )

    svg.append("</svg>")
    return "".join(svg)

cards = []

for result in examples:
    status = (
        "ELIGIBLE FOR FURTHER REVIEW"
        if result["eligible"] else "REJECTED"
    )

    cards.append(
        '<section class="card"><h3>'
        +esc(result["id"])
        +'</h3><p>'+esc(status)+'</p>'
        +plan(result)
        +'<p>Arena intrusion estimate: '
        +esc(round(result["arenaOverlapEstimate"],2))
        +' m²</p><p>Reasons: '
        +esc(", ".join(result["reasons"]) or "none")
        +'</p><p>Conflicts: '
        +esc(", ".join(result["conflicts"]) or "none")
        +'</p></section>'
    )

checks = "".join(
    '<li class="'
    +("pass" if t["pass"] else "fail")
    +'">'
    +("PASS " if t["pass"] else "FAIL ")
    +esc(t["name"])+'</li>'
    for t in tests
)

page = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport"
content="width=device-width,initial-scale=1">
<title>Architect 001D.3B</title>
<style>
body{font:16px system-ui;background:#14201b;
color:#e5eee8;margin:0;padding:20px}
main{max-width:1200px;margin:auto}
.card{background:#202d26;border:1px solid #435a4c;
border-radius:12px;padding:16px;margin:12px 0}
.grid{display:grid;grid-template-columns:
repeat(auto-fit,minmax(min(100%,300px),1fr));gap:12px}
svg{display:block;width:100%;max-height:480px;
background:#17231d}
.pass{color:#a6dfb9}.fail{color:#ffa28e}
small{color:#b9cbbf}
</style></head><body><main>
<h1>Architect 001D.3B</h1>
<p>Adaptive geometry — inherited population screening</p>
"""

page += (
    '<section class="card"><h2>'
    +esc(summary["verdict"])+' · '
    +esc(summary["tests"])+' checks</h2><p>'
    +esc(len(population))+' practice–tea proposals; '
    +esc(len(eligible))+' eligible for further review.</p>'
    +'<p>Search outcome: '
    +esc(summary["searchOutcome"])+'</p>'
    +'<small>Zero eligible candidates is a valid '
    'search outcome, not an instrument failure.</small>'
    +'</section><h2>Spatial comparisons</h2>'
    +'<p>Gold circle: protected practice footprint. '
    'Teal: proposed geometry outside arena. '
    'Orange: pieces intersecting arena. '
    'Red: existing conflicts.</p>'
    +'<div class="grid">'+''.join(cards)+'</div>'
    +'<section class="card"><h2>Automated checks</h2>'
    +'<ul>'+checks+'</ul></section>'
    +'<section class="card"><h2>Limitations</h2>'
    +'<p>Endpoint zones are nearest-anchor proxies. '
    'Arena intrusion areas are numerical estimates; '
    'eligibility uses a geometric intersection predicate. '
    'No new geometry generated, physical continuity '
    'verified or construction authorized.</p>'
    +'</section></main></body></html>'
)

viewer = Path("evidence/architect001d3b.html")
viewer.write_text(page)

summary["viewerSha256"]=sha(viewer)

print(json.dumps(summary,indent=2))
