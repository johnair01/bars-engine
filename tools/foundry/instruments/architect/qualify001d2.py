import copy
import hashlib
import json
import time
from pathlib import Path
from collections import Counter

from dependencies import (
    build_context,
    diagnose_intervention,
    group_dossiers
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
    "recognition":
        Path("evidence/architect001d1.json"),
    "recipes":
        Path("evidence/architect001d1c.json"),
    "auditor": Path("audit.py"),
    "recipeInstrument": Path("inherit_recipes.py")
}

hashes = {
    k: sha(p) for k,p in paths.items()
}

expected = {
    "map":
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72",
    "proposals":
    "202aa2cfd9e152f602eb92a80eac8e315e49af4cc38dd0b8c4d5fcbfa4c1a368",
    "recognition":
    "8c8a1848e26ae76d47fd47b78f2fbc98d3c1dc594f3d1cef9498b9e65d88d235",
    "recipes":
    "3086e3c90834f86f42d6ec7741322cc5fd769ed9894cb45d03af77d985be1125",
    "auditor":
    "36156b5430cabc1c4ad3c4883eb5f0cbeff3876c00551c1e44172fbfb71d1038"
}

check(
    "Qualified source identities inherited",
    all(hashes[k] == v for k,v in expected.items())
)

if not tests[-1]["pass"]:
    raise SystemExit("Source integrity failure")

m = load(paths["map"])
prior = load(paths["proposals"])
recognition = load(paths["recognition"])
recipes = load(paths["recipes"])

check(
    "Recipe instrument matches inherited receipt",
    hashes["recipeInstrument"]
    == recipes["instrumentSha256"]
)

if not tests[-1]["pass"]:
    raise SystemExit("Recipe instrument integrity failure")

ctx = build_context(
    m,
    recognition["audit"],
    recipes["passages"]["sect"]
)

proposals = prior["candidates"]

check(
    "All 13136 proposals inherited",
    len(proposals) == 13136
)

check(
    "Unique proposal identities",
    len({p["id"] for p in proposals})
    == len(proposals)
)

dossiers = [
    diagnose_intervention(p, ctx)
    for p in proposals
]

check(
    "Every proposal receives one dossier",
    len(dossiers) == len(proposals)
)

check(
    "Original conflict identities preserved",
    all(
        d["conflicts"] == sorted(set(p["obstructions"]))
        for d,p in zip(dossiers, proposals)
    )
)

check(
    "Original affected anchors preserved",
    all(
        d["obligations"]["directActivityReview"]
        == sorted(set(p["affectedAnchors"]))
        for d,p in zip(dossiers, proposals)
    )
)

check(
    "Protected conflict count reproduced",
    sum(
        bool(d["obligations"]["protectedComponents"])
        for d in dossiers
    ) == 10388
)

check(
    "Southern staircase conflict count reproduced",
    sum(
        "S0s" in d["architecturalKey"]["assemblies"]
        for d in dossiers
    ) == 10000
)

check(
    "No unknown obstruction identities",
    not any(
        d["obligations"]["unknownSolids"]
        for d in dossiers
    )
)

check(
    "No unknown affected anchor identities",
    not any(
        d["obligations"]["unknownAnchors"]
        for d in dossiers
    )
)

def fixture(obstructions, anchors=()):
    return {
        "id": "synthetic-control",
        "obstructions": {
            sid: "collision"
            for sid in obstructions
        },
        "affectedAnchors": list(anchors)
    }

stair = diagnose_intervention(
    fixture(["S0-s1a","S0-s2a","S0-s3a"]),
    ctx
)

check(
    "Stair collision traces to gate-practice passage",
    stair["architecturalKey"]["assemblies"]
    == ["S0s"]
    and any(
        c["passage"] == "e2"
        and set(c["zones"])
        == {"gate_court","practice_court"}
        for c in stair["obligations"]["circulation"]
    )
)

ramp = diagnose_intervention(
    fixture(["R0"]), ctx
)

check(
    "Ramp collision carries stair-free obligation",
    any(
        c["passage"] == "e2r"
        and c["stairFreeReviewRequired"]
        for c in ramp["obligations"]["circulation"]
    )
)

guard_id = sorted(ctx["protected"])[0]

guard = diagnose_intervention(
    fixture([guard_id]), ctx
)

check(
    "Protected component carries preservation obligation",
    guard_id in
        guard["obligations"]["protectedComponents"]
    and "preserve_protective_function"
        in guard["archetype"]
)

unknown = diagnose_intervention(
    fixture(["synthetic-unknown-solid"],
            ["synthetic-unknown-anchor"]),
    ctx
)

check(
    "Unknown identities explicitly retained",
    unknown["obligations"]["unknownSolids"]
        == ["synthetic-unknown-solid"]
    and unknown["obligations"]["unknownAnchors"]
        == ["synthetic-unknown-anchor"]
)

unresolved_id = recognition["audit"][
    "unresolvedMembership"
][0]

unresolved = diagnose_intervention(
    fixture([unresolved_id]), ctx
)

check(
    "Unknown membership not promoted to ownership",
    unresolved_id in unresolved["obligations"][
        "unresolvedMembership"
    ]
    and not unresolved["architecturalKey"]["assemblies"]
)

empty = diagnose_intervention(fixture([]), ctx)

check(
    "Empty control does not invent obligations",
    not empty["archetype"]
    and not empty["obligations"]["circulation"]
)

reordered = copy.deepcopy(
    fixture(["R0","S0-s1a","S0-s2a"])
)

original = diagnose_intervention(reordered, ctx)

reordered["obstructions"] = dict(
    reversed(list(reordered["obstructions"].items()))
)

check(
    "Obstruction order independence",
    original == diagnose_intervention(reordered, ctx)
)

groups = {
    "architectural": group_dossiers(
        dossiers, "architecturalSignature"
    ),
    "functional": group_dossiers(
        dossiers, "functionalSignature"
    ),
    "archetype": group_dossiers(
        dossiers, "archetypeSignature"
    )
}

all_ids = sorted(p["id"] for p in proposals)

for level, families in groups.items():
    check(
        level + " families partition proposals exactly",
        sorted(
            pid
            for family in families
            for pid in family["proposalIds"]
        ) == all_ids
    )

check(
    "Grouping order independence",
    group_dossiers(
        list(reversed(dossiers)),
        "functionalSignature"
    ) == groups["functional"]
)

check(
    "Functional compression nonvacuous",
    0 < len(groups["functional"]) < len(proposals)
)

check(
    "Archetype compression nonvacuous",
    0 < len(groups["archetype"]) < len(proposals)
)

check(
    "No physical impact asserted without verification",
    all(
        d["physicalImpactVerified"] is False
        and all(
            c["physicalImpactVerified"] is False
            for c in d["obligations"]["circulation"]
        )
        for d in dossiers
    )
)

check(
    "No construction authorized",
    all(
        d["constructionAuthorized"] is False
        for d in dossiers
    )
)

check(
    "All inherited sources unchanged",
    all(sha(p) == hashes[k] for k,p in paths.items())
)

categories = Counter(
    category
    for d in dossiers
    for category in d["archetype"]
)

by_id = {
    d["proposalId"]: d for d in dossiers
}

top_archetypes = []

for family in groups["archetype"][:8]:
    representative = by_id[
        family["proposalIds"][0]
    ]

    top_archetypes.append({
        "count": family["count"],
        "categories": representative["archetype"],
        "exampleProposal":
            representative["proposalId"]
    })

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment": "Architect-001D.2",
    "verdict": (
        "PASS" if passed == len(tests) else "FAIL"
    ),
    "tests": f"{passed}/{len(tests)}",
    "proposals": len(proposals),
    "architecturalFamilies":
        len(groups["architectural"]),
    "functionalFamilies":
        len(groups["functional"]),
    "interventionArchetypes":
        len(groups["archetype"]),
    "functionalCompressionPercent": round(
        100 * (
            1-len(groups["functional"])
            /max(1,len(proposals))
        ), 2
    ),
    "archetypeCompressionPercent": round(
        100 * (
            1-len(groups["archetype"])
            /max(1,len(proposals))
        ), 2
    ),
    "obligationFrequency":
        dict(categories.most_common()),
    "topArchetypes": top_archetypes,
    "unresolvedCameraReferences": len(
        ctx["unknownCameraReferences"]
    ),
    "failedChecks": [
        t["name"] for t in tests if not t["pass"]
    ],
    "seconds": round(time.monotonic()-start,3),
    "modelTokens": 0,
    "constructionAuthorized": False,
    "physicalImpactVerified": False,
    "publication": "pending"
}

receipt = {
    "summary": summary,
    "tests": tests,
    "dossiers": dossiers,
    "families": groups,
    "sourceHashes": hashes,
    "instrumentSha256": sha("dependencies.py"),
    "unknownCameraReferences":
        ctx["unknownCameraReferences"]
}

path = Path("evidence/architect001d2.json")

path.write_text(json.dumps(
    receipt, separators=(",",":")
))

summary["receiptSha256"] = sha(path)

print(json.dumps(summary,indent=2))
