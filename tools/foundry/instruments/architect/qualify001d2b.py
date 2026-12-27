import hashlib
import html
import json
import math
import time
from pathlib import Path
from collections import defaultdict

from prioritize import (
    dominates, pareto,
    endpoint_zones, select_representative
)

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

base = Path("/root/foundry-commission-001")

paths = {
    "map": base / "source/map.json",
    "proposals":
        base / "evidence/commission001c2.json",
    "inventory":
        base / "evidence/commission001b.json",
    "diagnosis":
        Path("evidence/architect001d2.json")
}

hashes = {
    k: sha(p) for k,p in paths.items()
}

expected = {
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "proposals":
    "202aa2cfd9e152f602eb92a80eac8e315e49af4cc38dd0b8c4d5fcbfa4c1a368",
    "inventory":
    "28b7396ecaf887e4de643cbad9b6d66728ef0557aa5644ac3c89651c2e15d254",
    "diagnosis":
    "e0e02d38420df44f253c2cc802eaec63ed25d250baa82d2e91a59d1268e729d3"
}

check("All source identities verified",
      hashes == expected)

if hashes != expected:
    raise SystemExit(
        "Source integrity failure: " + json.dumps(hashes)
    )

m = load(paths["map"])
prior = load(paths["proposals"])
inventory = load(paths["inventory"])
diagnosis = load(paths["diagnosis"])

proposals = {
    p["id"]: p for p in prior["candidates"]
}

dossiers = {
    d["proposalId"]: d
    for d in diagnosis["dossiers"]
}

stations = {
    s["id"]: s for s in inventory["stations"]
}

anchors = {
    a["id"]: a for a in m["anchors"]
}

check(
    "All proposal and dossier identities align",
    set(proposals) == set(dossiers)
    and len(proposals) == 13136
)

# Previously measured baseline detour examples.
# These are a bounded opportunity sample, not a
# substitute for evaluating all 342 journeys.

detours = [
    ("A-pav-vista","A-shrine-3",33.52),
    ("A-pav-vista","A-tea-watch",29.55),
    ("A-pav-vista","A-spar-b",29.36),
    ("A-shrine-3","A-spar-a",29.08),
    ("A-pav-vista","A-study-1",26.60),
    ("A-spar-a","A-tea-watch",25.11)
]

check(
    "Opportunity anchor identities exist",
    all(
        a in anchors and b in anchors
        for a,b,_ in detours
    )
)

opportunities = []

for a,b,distance in detours:
    if a in anchors and b in anchors:
        opportunities.append({
            "zones": sorted({
                anchors[a]["zone"],
                anchors[b]["zone"]
            }),
            "detour": distance,
            "anchors": [a,b]
        })

groups = defaultdict(list)
unknown_endpoints = 0

for pid in sorted(proposals):
    p = proposals[pid]
    d = dossiers[pid]
    o = d["obligations"]

    zones, basis = endpoint_zones(
        p, stations, list(anchors.values())
    )

    if basis != "nearest_anchor_proxy":
        unknown_endpoints += 1

    matches = [
        x for x in opportunities
        if len(zones) == 2
        and zones == x["zones"]
    ]

    opportunity = max(
        (x["detour"] for x in matches),
        default=0
    )

    metrics = {
        "opportunityProxy": opportunity,
        "protected": len(o["protectedComponents"]),
        "activity": len(o["directActivityReview"]),
        "unknownMembership":
            len(o["unresolvedMembership"]),
        "passages": len(o["circulation"]),
        "footprint": float(p["footprint"]),
        "run": float(p["run"]),
        "landings": int(p["landings"])
    }

    objectives = [
        -metrics["opportunityProxy"],
        metrics["protected"],
        metrics["activity"],
        metrics["unknownMembership"],
        metrics["passages"],
        metrics["footprint"],
        metrics["run"],
        metrics["landings"]
    ]

    groups[d["archetypeSignature"]].append({
        "id": pid,
        "archetype": d["archetype"],
        "functionalSignature":
            d["functionalSignature"],
        "endpointZones": zones,
        "endpointBasis": basis,
        "matchedDetours": matches,
        "metrics": metrics,
        "objectives": objectives,
        "actualCirculationBenefit": None,
        "visualCoherence": None,
        "constructionAuthorized": False
    })

check("Twelve archetypes inherited",
      len(groups) == 12)

check(
    "All objective values finite",
    all(
        math.isfinite(v)
        for items in groups.values()
        for item in items
        for v in item["objectives"]
    )
)

check(
    "Endpoint opportunity proxy nonvacuous",
    unknown_endpoints < len(proposals)
    and any(
        i["metrics"]["opportunityProxy"] > 0
        for items in groups.values()
        for i in items
    )
)

frontiers = {}
selected = []

for key, items in sorted(groups.items()):
    frontier = pareto(items)
    frontiers[key] = frontier

    representative = select_representative(frontier)

    selected.append({
        **representative,
        "archetypePopulation": len(items),
        "frontierVectors": len(frontier),
        "archetypeSignature": key
    })

check(
    "One representative per archetype",
    len(selected) == 12
    and len({
        s["archetypeSignature"] for s in selected
    }) == 12
)

check(
    "Every representative belongs to original population",
    all(s["id"] in proposals for s in selected)
)

check(
    "No selected representative dominated within family",
    all(
        not any(
            dominates(
                i["objectives"], s["objectives"]
            )
            for i in groups[s["archetypeSignature"]]
        )
        for s in selected
    )
)

check(
    "Every retained frontier vector nondominated",
    all(
        not any(
            dominates(
                i["objectives"], f["objectives"]
            )
            for i in groups[key]
        )
        for key,frontier in frontiers.items()
        for f in frontier
    )
)

check(
    "Every discarded vector dominated by frontier",
    all(
        any(
            f["objectives"] == i["objectives"]
            or dominates(
                f["objectives"], i["objectives"]
            )
            for f in frontiers[key]
        )
        for key,items in groups.items()
        for i in items
    )
)

check(
    "Selection independent of population ordering",
    all(
        select_representative(
            pareto(list(reversed(groups[key])))
        )["id"] == s["id"]
        for s in selected
        for key in [s["archetypeSignature"]]
    )
)

check(
    "Dominance rejects equal vectors",
    not dominates([1,2],[1,2])
)

check(
    "Dominance recognizes strict improvement",
    dominates([1,2],[2,2])
)

check(
    "Tradeoffs remain incomparable",
    not dominates([1,3],[2,2])
    and not dominates([2,2],[1,3])
)

check(
    "Actual benefit and visual scores not invented",
    all(
        s["actualCirculationBenefit"] is None
        and s["visualCoherence"] is None
        for s in selected
    )
)

check(
    "No construction authorized",
    all(
        s["constructionAuthorized"] is False
        for s in selected
    )
)

check(
    "All inherited sources unchanged",
    all(sha(p) == hashes[k] for k,p in paths.items())
)

baseline = {
    "id": "no-build",
    "constructionAuthorized": False,
    "actualCirculationBenefit": 0,
    "newConstructionFootprint": 0,
    "status": "retained_control"
}

check("No-build baseline retained",
      baseline["status"] == "retained_control")

selected.sort(
    key=lambda s: (
        -s["metrics"]["opportunityProxy"],
        s["metrics"]["protected"],
        s["metrics"]["unknownMembership"],
        s["id"]
    )
)

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment": "Architect-001D.2B",
    "verdict": (
        "PASS" if passed == len(tests) else "FAIL"
    ),
    "tests": f"{passed}/{len(tests)}",
    "population": len(proposals),
    "archetypes": len(groups),
    "paretoVectors": sum(
        len(v) for v in frontiers.values()
    ),
    "selected": len(selected),
    "unknownEndpointProxies": unknown_endpoints,
    "positiveOpportunityProxies": sum(
        i["metrics"]["opportunityProxy"] > 0
        for items in groups.values()
        for i in items
    ),
    "shortlist": [
        {
            "id": s["id"],
            "population": s["archetypePopulation"],
            "zones": s["endpointZones"],
            "metrics": s["metrics"]
        }
        for s in selected
    ],
    "noBuildRetained": True,
    "failedChecks": [
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds": round(time.monotonic()-start,3),
    "modelTokens": 0,
    "constructionAuthorized": False,
    "publication": "pending"
}

receipt = {
    "summary": summary,
    "tests": tests,
    "selected": selected,
    "frontiers": frontiers,
    "baseline": baseline,
    "opportunitySample": opportunities,
    "sourceHashes": hashes,
    "instrumentSha256": sha("prioritize.py")
}

path = Path("evidence/architect001d2b.json")
path.write_text(json.dumps(
    receipt, separators=(",",":")
))

summary["receiptSha256"] = sha(path)

# Self-contained inspection report.

def esc(value):
    return html.escape(str(value))

rows = []

for s in selected:
    v = s["metrics"]

    rows.append(
        "<tr>"
        + "".join(
            "<td>" + esc(x) + "</td>"
            for x in [
                s["id"],
                s["archetypePopulation"],
                " / ".join(s["endpointZones"]),
                v["opportunityProxy"],
                v["protected"],
                v["activity"],
                v["unknownMembership"],
                v["passages"],
                round(v["footprint"],2),
                round(v["run"],2),
                v["landings"]
            ]
        )
        + "</tr>"
    )

checks = "".join(
    "<li class='" +
    ("pass" if t["pass"] else "fail") +
    "'>" +
    ("PASS " if t["pass"] else "FAIL ") +
    esc(t["name"]) + "</li>"
    for t in tests
)

page = """<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport"
content="width=device-width,initial-scale=1">
<title>Architect 001D.2B</title>
<style>
body{font:16px system-ui;background:#151c1b;
color:#e4e9e5;margin:0;padding:24px}
main{max-width:1200px;margin:auto}
h1{font-size:28px}
.card{background:#202a28;border:1px solid #41534c;
border-radius:12px;padding:18px;margin:16px 0}
.pass{color:#a3dfbd}.fail{color:#ffac9e}
.scroll{overflow:auto}
table{border-collapse:collapse;width:100%}
th,td{padding:10px;border-bottom:1px solid #41534c;
text-align:left;font-size:13px}
th{color:#b8ccc1}
small{color:#b8ccc1}
</style></head><body><main>
<h1>Architect 001D.2B</h1>
<p>Intervention selection — not construction approval</p>
"""

page += (
    '<section class="card"><h2>'
    + esc(summary["verdict"]) + " · "
    + esc(summary["tests"]) + " checks</h2><p>"
    + esc(summary["population"]) + " proposals → "
    + esc(summary["paretoVectors"])
    + " Pareto vectors → "
    + esc(summary["selected"])
    + " representatives + no-build control"
    + "</p><small>Opportunity values are historical "
    + "detour associations, not predicted savings."
    + "</small></section>"
)

page += (
    '<section class="card scroll"><h2>Shortlist</h2>'
    '<table><thead><tr>'
    + "".join(
        "<th>"+esc(x)+"</th>"
        for x in [
            "Proposal","Family size","Proxy zones",
            "Opportunity (m)","Protected","Activity",
            "Unknown","Passages","Area (m²)",
            "Run (m)","Landings"
        ]
    )
    + "</tr></thead><tbody>"
    + "".join(rows)
    + "</tbody></table></section>"
)

page += (
    '<section class="card"><h2>Automated checks</h2>'
    + "<ul>" + checks + "</ul></section>"
    + '<section class="card"><h2>Limits</h2>'
    + "<p>No physical impact, actual route benefit, "
    + "structural feasibility or visual coherence "
    + "has been verified.</p></section>"
    + "</main></body></html>"
)

viewer = Path("evidence/architect001d2b.html")
viewer.write_text(page)

summary["viewerSha256"] = sha(viewer)
print(json.dumps(summary,indent=2))
