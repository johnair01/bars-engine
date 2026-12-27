import copy
import hashlib
import json
import time
import urllib.request
from pathlib import Path
from collections import Counter
from audit import audit

start = time.monotonic()
tests = []
errors = []

def check(name, condition):
    tests.append({
        "name": name,
        "pass": bool(condition)
    })

def sha(data):
    return hashlib.sha256(data).hexdigest()

def file_sha(path):
    return sha(Path(path).read_bytes())

prior_path = Path("evidence/architect001d1.json")
prior_sha = file_sha(prior_path)
prior = json.loads(prior_path.read_text())

auditor_sha = file_sha("audit.py")

check(
    "Previous qualification receipt verified",
    prior_sha ==
    "8c8a1848e26ae76d47fd47b78f2fbc98d3c1dc594f3d1cef9498b9e65d88d235"
)

check(
    "Auditor matches qualified implementation",
    auditor_sha == prior["sourceHashes"]["auditor"]
)

url = (
    "https://bars-engine.vercel.app/live/"
    "env-foundry-exp001/code/public/"
    "foundry/bare-mountain/map.json"
)

expected_sha = (
    "c9af8c9047ca9d86cf95771c0adec18ca"
    "a729917c1377e913ea58bf12e9502f7"
)

result = {}
m = {}
raw_sha = None
expected_membership = {}
unresolved_connectors = []
known_solid_connectors = []
missing_solid_connectors = []

try:
    if not all(t["pass"] for t in tests):
        raise ValueError("Inheritance integrity failed")

    with urllib.request.urlopen(
        url, timeout=60
    ) as response:
        if response.geturl() != url:
            raise ValueError("Unexpected redirect")

        raw = response.read(8 * 1024 * 1024 + 1)

    if len(raw) > 8 * 1024 * 1024:
        raise ValueError("Map exceeds size limit")

    raw_sha = sha(raw)

    check("Published map hash verified",
          raw_sha == expected_sha)

    if raw_sha != expected_sha:
        raise ValueError("Canonical map hash mismatch")

    Path("sources/bare-mountain-map.json").write_bytes(raw)

    m = json.loads(raw)

    check("Independent environment retrieved",
          m["id"] == "bare-mountain-proving-grounds")

    check("Canonical solid count matches",
          len(m["solids"]) == 282)

    result = audit(m)

    solids = {s["id"]: s for s in m["solids"]}

    # Independent oracle: direct declarations only.
    for s in m["solids"]:
        if s.get("stair"):
            expected_membership[s["id"]] = s["stair"]
        elif s["kind"] == "ramp":
            expected_membership[s["id"]] = s["id"]

    check(
        "Explicit membership matches source declarations",
        result["membership"] == expected_membership
    )

    assigned = set(result["membership"])
    unresolved = set(result["unresolvedMembership"])

    check(
        "Complete nonoverlapping inventory",
        assigned | unresolved == set(solids)
        and not assigned & unresolved
        and len(result["inventory"]) == len(solids)
    )

    check(
        "Eight staircase assemblies recognized",
        {
            k for k,v in result["assemblies"].items()
            if v["kind"] == "stair"
        } == {
            "S1","S2","S3","S4",
            "S5","S6","S7","S8"
        }
    )

    check(
        "Six ramp identities recognized",
        {
            k for k,v in result["assemblies"].items()
            if v["kind"] == "ramp"
        } == {"R1","R2","R3","R4","R5","R6"}
    )

    check(
        "Assembly membership nonvacuous",
        len(assigned) > 0 and len(unresolved) > 0
    )

    nodes = {
        n["id"]: n["zone"]
        for n in m["graph"]["nodes"]
    }

    edges = m["graph"]["edges"]

    expected_refs = {
        (e["id"], ref)
        for e in edges
        for ref in e.get("via", [])
    }

    resolved_refs = {
        (eid, aid)
        for aid,a in result["assemblies"].items()
        for eid in a["edges"]
    }

    unresolved_refs = {
        (i["id"], i["reference"])
        for i in result["issues"]
        if i["kind"] == "unresolved_connector"
    }

    check(
        "Every graph connector reference accounted for",
        resolved_refs | unresolved_refs == expected_refs
        and not resolved_refs & unresolved_refs
    )

    check(
        "Assembly zone dependencies match graph",
        all(
            set(a["zones"]) == {
                nodes[e[side]]
                for e in edges
                if aid in e.get("via", [])
                for side in ("from","to")
            }
            for aid,a in result["assemblies"].items()
        )
    )

    unresolved_connectors = sorted(unresolved_refs)

    for eid, ref in unresolved_connectors:
        item = {
            "edge": eid,
            "reference": ref
        }

        if ref in solids:
            item["kind"] = solids[ref]["kind"]
            item["role"] = solids[ref].get("role")
            known_solid_connectors.append(item)
        else:
            missing_solid_connectors.append(item)

    check(
        "Folded ramp limitations surfaced",
        {
            ("e7","L1"),
            ("e7","L2"),
            ("e7","causeway")
        }.issubset(unresolved_refs)
    )

    check(
        "Parapets retained for protected review",
        any(
            s.get("role") == "parapet"
            for s in m["solids"]
        )
        and all(
            s["id"] in result["protectedReview"]
            for s in m["solids"]
            if s.get("role") == "parapet"
        )
    )

    reversed_map = copy.deepcopy(m)

    for key in ("solids","zones","anchors","cameras"):
        reversed_map[key].reverse()

    for key in ("nodes","edges"):
        reversed_map["graph"][key].reverse()

    check(
        "Input order independence",
        audit(reversed_map) == result
    )

    duplicate = copy.deepcopy(m)
    duplicate["solids"].append(duplicate["solids"][0])

    refused = False

    try:
        audit(duplicate)
    except ValueError:
        refused = True

    check("Duplicate identity refused", refused)

    broken = copy.deepcopy(m)
    broken["graph"]["edges"][0]["via"] = [
        "synthetic-missing-connector"
    ]

    check(
        "Unknown connector surfaced",
        any(
            i["kind"] == "unresolved_connector"
            and i["reference"] ==
                "synthetic-missing-connector"
            for i in audit(broken)["issues"]
        )
    )

    check(
        "Canonical downloaded source unchanged",
        file_sha("sources/bare-mountain-map.json")
        == raw_sha
    )

except Exception as exc:
    errors.append(str(exc))

check("Frozen auditor unchanged",
      file_sha("audit.py") == auditor_sha)

check("Prior qualification unchanged",
      file_sha(prior_path) == prior_sha)

check("Execution completed without errors",
      not errors)

expected = 21
passed = sum(t["pass"] for t in tests)

assemblies = result.get("assemblies", {})
members = result.get("membership", {})
issues = result.get("issues", [])
camera_refs = result.get("cameraReferences", [])

summary = {
    "experiment": "Architect-001D.1B",
    "verdict": (
        "PASS" if passed == expected
        and len(tests) == expected else "FAIL"
    ),
    "tests": f"{passed}/{expected}",
    "environment": m.get("id"),
    "mapVersion": m.get("version"),
    "declaredBible": m.get("bible"),
    "solids": len(m.get("solids", [])),
    "assemblies": len(assemblies),
    "explicitMembers": len(members),
    "unresolvedMembers": len(
        result.get("unresolvedMembership", [])
    ),
    "protectedReview": len(
        result.get("protectedReview", [])
    ),
    "cameraReferences": len(camera_refs),
    "unresolvedCameraReferences": sum(
        r["status"] == "unresolved_reference"
        for r in camera_refs
    ),
    "assemblyMembers": {
        aid: len(a["members"])
        for aid,a in sorted(assemblies.items())
    },
    "referenceIssues": dict(
        Counter(i["kind"] for i in issues)
    ),
    "unrecognizedExistingConnectors":
        known_solid_connectors,
    "unrecognizedOtherConnectors":
        missing_solid_connectors,
    "failedChecks": [
        t["name"] for t in tests if not t["pass"]
    ],
    "errors": errors,
    "auditorSha256": auditor_sha,
    "mapSha256": raw_sha,
    "seconds": round(time.monotonic()-start,3),
    "modelTokens": 0,
    "constructionAuthorized": False,
    "publication": "pending"
}

receipt = {
    "summary": summary,
    "tests": tests,
    "audit": result,
    "sourceUrl": url,
    "inheritedReceiptSha256": prior_sha,
    "expectedMembership": expected_membership
}

path = Path("evidence/architect001d1b.json")
path.write_text(json.dumps(receipt,separators=(",",":")))

summary["receiptSha256"] = file_sha(path)

print(json.dumps(summary,indent=2))
