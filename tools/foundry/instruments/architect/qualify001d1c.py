import copy
import hashlib
import json
import time
import urllib.request
from pathlib import Path

from inherit_recipes import (
    extract_recipe,
    recognize_passages,
    recipe_candidates
)

start = time.monotonic()
tests = []
errors = []

def sha(data):
    return hashlib.sha256(data).hexdigest()

def fsha(path):
    return sha(Path(path).read_bytes())

def check(name, condition):
    tests.append({
        "name": name,
        "pass": bool(condition)
    })

def fetch(path, expected, destination):
    url = (
        "https://bars-engine.vercel.app/live/"
        + path
    )

    with urllib.request.urlopen(
        url, timeout=60
    ) as response:
        if response.geturl() != url:
            raise ValueError("Unexpected redirect")

        data = response.read(8 * 1024 * 1024 + 1)

    if len(data) > 8 * 1024 * 1024:
        raise ValueError("Source exceeds size limit")

    if sha(data) != expected:
        raise ValueError("Source hash mismatch: " + path)

    Path(destination).write_bytes(data)
    return data.decode("utf-8")

auditor_sha = fsha("audit.py")
prior_path = "evidence/architect001d1b.json"
prior_sha = fsha(prior_path)

check(
    "Frozen auditor inherited",
    auditor_sha ==
    "36156b5430cabc1c4ad3c4883eb5f0cbeff3876c00551c1e44172fbfb71d1038"
)

check(
    "Transfer receipt inherited",
    prior_sha ==
    "6202f437ba8f367560ed8b3876011af82918e12fbddc16602ffa2c5111ba45f3"
)

paths = {
    "bare": Path("sources/bare-mountain-map.json"),
    "sect": Path(
        "/root/foundry-commission-001/source/map.json"
    )
}

map_hashes = {
    k: fsha(p) for k,p in paths.items()
}

check(
    "Both qualified map identities inherited",
    map_hashes == {
        "bare":
        "c9af8c9047ca9d86cf95771c0adec18caa729917c1377e913ea58bf12e9502f7",
        "sect":
        "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72"
    }
)

maps = {
    k: json.loads(p.read_text())
    for k,p in paths.items()
}

declarations = []
matched = []
passages = {}
source_hashes = {}
observations = []

try:
    if not all(t["pass"] for t in tests):
        raise ValueError("Inheritance integrity failed")

    sources = [
        (
            "env-foundry-exp001/code/tools/foundry/"
            "bare_mountain_map.py.txt",
            "5130ae0bca47a96f332e2bf6baec1989e6b81366f413383cc660d843f59e90a0",
            "sources/bare-mountain-recipe.py.txt"
        ),
        (
            "env-foundry-exp001/code/public/foundry/"
            "bare-mountain/dress.js",
            "423ac23878f04336e5e8dd635fb66b31588636fda52b377f6ec4aa103853e293",
            "sources/bare-mountain-dress.js"
        ),
        (
            "sect-courts/foundry/intimate-sect/dress.js",
            "f6b22fb086f1196f6000793105d3128c17c18a84f3ef3fdca534f61d3d0bf0d4",
            "sources/intimate-sect-dress.js"
        )
    ]

    texts = []

    for path, expected, destination in sources:
        texts.append(fetch(
            path, expected, destination
        ))
        source_hashes[destination] = expected

    check("All three original sources verified",
          len(source_hashes) == 3)

    source = texts[0]
    declarations = extract_recipe(source)

    check("Static recipe extraction nonvacuous",
          len(declarations) > 20)

    by_id = {}

    for d in declarations:
        by_id.setdefault(d["id"], []).append(d)

    check(
        "Folded ramp constructors recovered",
        all(
            any(
                d["constructor"] == "ramp"
                for d in by_id.get(rid, [])
            )
            for rid in ("R5","R6")
        )
    )

    check(
        "L5 landing declaration recovered",
        any(
            d["constructor"] == "slab"
            and d["keywords"].get("ramp_route")
                == "True"
            for d in by_id.get("L5", [])
        )
    )

    matched = recipe_candidates(
        maps["bare"], declarations
    )

    check("Recipe identities matched to map",
          len(matched) > 20)

    check(
        "Recipe identity does not imply ownership",
        all(
            d["ownershipEstablished"] is False
            for d in matched
        )
    )

    passages = {
        k: recognize_passages(m)
        for k,m in maps.items()
    }

    bare = {
        p["id"]: p for p in passages["bare"]
    }

    check(
        "Previously unresolved connectors recovered",
        {
            c["id"] for c in bare["e7"]["components"]
            if c["evidence"] == "explicit_graph_solid"
        } == {"L1","L2","causeway"}
    )

    check(
        "Composite passage order preserved",
        [c["id"] for c in bare["e7"]["components"]]
        == ["R1","L1","R2","L2","R3","causeway"]
    )

    check(
        "All graph references resolved in both maps",
        all(
            p["graphReferencesResolved"]
            for ps in passages.values()
            for p in ps
        )
    )

    check(
        "No physical continuity invented",
        all(
            p["physicalContinuityVerified"] is False
            for ps in passages.values()
            for p in ps
        )
    )

    check(
        "No guard ownership invented",
        all(
            p["guardOwnershipVerified"] is False
            for ps in passages.values()
            for p in ps
        )
    )

    # Capture textual evidence separately.
    # These are reviewed observations, not an
    # automated semantic parser of source comments.

    for line_no, line in enumerate(
        source.splitlines(), 1
    ):
        if (
            "p-R6-s is S4" in line
            or "R5, L5, R6" in line
        ):
            observations.append({
                "line": line_no,
                "source": line.strip(),
                "evidence": "source_text",
                "requiresInterpretation": True
            })

    check(
        "Shared boundary evidence preserved",
        any(
            "p-R6-s is S4" in o["source"]
            for o in observations
        )
    )

    check(
        "Recipe-only landing evidence preserved",
        "L5" in by_id
        and "L5" not in bare["e6"]["declaredReferences"]
    )

    broken = copy.deepcopy(maps["bare"])

    broken["graph"]["edges"][0]["via"] = [
        "synthetic-missing-connector"
    ]

    check(
        "Unknown composite component surfaced",
        any(
            "synthetic-missing-connector"
            in p["unresolved"]
            for p in recognize_passages(broken)
        )
    )

    reversed_map = copy.deepcopy(maps["bare"])

    for key in ("solids","zones","anchors","cameras"):
        reversed_map[key].reverse()

    for key in ("nodes","edges"):
        reversed_map["graph"][key].reverse()

    check(
        "Composite recognition order independent",
        recognize_passages(reversed_map)
        == passages["bare"]
    )

    # Demonstrate that extraction does not execute
    # arbitrary statements in downloaded recipes.

    fixture = (
        "raise RuntimeError('must not execute')\n"
        "ramp('fixture', 0, 0, 3, 8)\n"
    )

    check(
        "Recipe parsed without executing statements",
        extract_recipe(fixture)[0]["id"] == "fixture"
    )

except Exception as exc:
    errors.append(str(exc))

check("Original auditor unchanged",
      fsha("audit.py") == auditor_sha)

check("Previous qualification unchanged",
      fsha(prior_path) == prior_sha)

check(
    "Both original maps unchanged",
    all(
        fsha(p) == map_hashes[k]
        for k,p in paths.items()
    )
)

check("Execution completed without errors",
      not errors)

expected = 23
passed = sum(t["pass"] for t in tests)

summary = {
    "experiment": "Architect-001D.1C",
    "verdict": (
        "PASS" if passed == expected
        and len(tests) == expected else "FAIL"
    ),
    "tests": f"{passed}/{expected}",
    "verifiedRecipeSources": len(source_hashes),
    "staticDeclarations": len(declarations),
    "recipeMapMatches": len(matched),
    "passages": {
        k: len(v) for k,v in passages.items()
    },
    "compositePassages": {
        k: sum(
            len(p["components"]) > 1 for p in v
        )
        for k,v in passages.items()
    },
    "unresolvedGraphReferences": sum(
        len(p["unresolved"])
        for ps in passages.values() for p in ps
    ),
    "sourceRelationshipObservations":
        len(observations),
    "guardOwnershipVerified": False,
    "physicalContinuityVerified": False,
    "failedChecks": [
        t["name"] for t in tests if not t["pass"]
    ],
    "errors": errors,
    "seconds": round(time.monotonic()-start,3),
    "modelTokens": 0,
    "constructionAuthorized": False,
    "publication": "pending"
}

receipt = {
    "summary": summary,
    "tests": tests,
    "declarations": declarations,
    "recipeMapMatches": matched,
    "passages": passages,
    "sourceObservations": observations,
    "sourceHashes": source_hashes,
    "mapHashes": map_hashes,
    "auditorSha256": auditor_sha,
    "instrumentSha256": fsha("inherit_recipes.py"),
    "inheritedReceiptSha256": prior_sha
}

path = Path("evidence/architect001d1c.json")
path.write_text(json.dumps(
    receipt, separators=(",",":")
))

summary["receiptSha256"] = fsha(path)
print(json.dumps(summary,indent=2))
