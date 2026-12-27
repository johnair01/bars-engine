import copy
import hashlib
import json
import time
from pathlib import Path
from collections import Counter
from audit import audit, diagnose

start = time.monotonic()
tests = []

def check(name, condition):
    tests.append({
        "name": name,
        "pass": bool(condition)
    })

def sha(p):
    return hashlib.sha256(
        Path(p).read_bytes()
    ).hexdigest()

base = Path("/root/foundry-commission-001")
map_path = base / "source/map.json"
prior_path = base / "evidence/commission001c2.json"

map_sha = sha(map_path)
prior_sha = sha(prior_path)

check(
    "Canonical map hash matches",
    map_sha ==
    "6182b21bd0d2eb52ce9dfe085d4b60f4c1af2e44b5c370f73e59d25285424d72"
)

check(
    "Previous synthesis receipt matches",
    prior_sha ==
    "202aa2cfd9e152f602eb92a80eac8e315e49af4cc38dd0b8c4d5fcbfa4c1a368"
)

m = json.loads(map_path.read_text())
prior = json.loads(prior_path.read_text())
result = audit(m)

assemblies = result["assemblies"]
membership = result["membership"]
unresolved = result["unresolvedMembership"]

all_ids = {s["id"] for s in m["solids"]}

check(
    "Every solid accounted for exactly once",
    set(membership) | set(unresolved) == all_ids
    and not set(membership) & set(unresolved)
    and len(membership) + len(unresolved)
        == len(all_ids)
)

check(
    "Five staircase assemblies recognized",
    {
        k for k,v in assemblies.items()
        if v["kind"] == "stair"
    } == {"S0s", "S0w", "S0e", "S1", "S2"}
)

check(
    "Three ramp assemblies recognized",
    {
        k for k,v in assemblies.items()
        if v["kind"] == "ramp"
    } == {"R0", "R1", "R2"}
)

check(
    "Southern stair components joined",
    all(
        membership.get(s) == "S0s"
        for s in ("S0-s1a", "S0-s2a", "S0-s3a")
    )
)

check(
    "Southern stair graph dependency resolved",
    assemblies["S0s"]["edges"] == ["e2"]
    and set(assemblies["S0s"]["zones"])
        == {"gate_court", "practice_court"}
)

check(
    "Existing ramp graph dependency resolved",
    assemblies["R0"]["edges"] == ["e2r"]
)

check(
    "All explicit connector references resolved",
    not any(
        i["kind"] == "unresolved_connector"
        for i in result["issues"]
    )
)

check(
    "Invisible fall guards retained for review",
    all(
        s["id"] in result["protectedReview"]
        for s in m["solids"]
        if s.get("role") == "fall_guard"
        or s.get("draw") is False
    )
    and any(
        s.get("role") == "fall_guard"
        for s in m["solids"]
    )
)

check(
    "No invented guard assembly membership",
    all(
        s["id"] not in membership
        for s in m["solids"]
        if s.get("role") == "fall_guard"
        and not s.get("stair")
    )
)

reversed_map = copy.deepcopy(m)

for key in ("solids", "zones", "anchors", "cameras"):
    reversed_map[key].reverse()

for key in ("nodes", "edges"):
    reversed_map["graph"][key].reverse()

check(
    "Input order independence",
    result == audit(reversed_map)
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
    "synthetic-missing-assembly"
]

check(
    "Broken connector reference surfaced",
    any(
        i["kind"] == "unresolved_connector"
        and i["reference"] == "synthetic-missing-assembly"
        for i in audit(broken)["issues"]
    )
)

fixture = {
    "id": "synthetic-control",
    "obstructions": {
        "S0-s1a": "collision",
        "S0-s2a": "collision",
        "S0-s3a": "collision"
    },
    "affectedAnchors": []
}

control = diagnose(fixture, result)

check(
    "Three tread collisions become one dependency",
    control["primitiveConflicts"] == 3
    and control["dependencyGroups"] == 1
)

proposals = prior["candidates"]
diagnoses = [
    diagnose(p, result) for p in proposals
]

check(
    "All previous proposals inherited",
    len(diagnoses) == 13136
)

check(
    "All conflict identities preserved",
    all(
        sorted(
            sid for members in d["groups"].values()
            for sid in members
        ) == sorted(p["obstructions"])
        for p,d in zip(proposals, diagnoses)
    )
)

check(
    "No unknown obstruction identities",
    not any(
        k.startswith("unknown:")
        for d in diagnoses for k in d["groups"]
    )
)

primitive_count = sum(
    d["primitiveConflicts"] for d in diagnoses
)

group_count = sum(
    d["dependencyGroups"] for d in diagnoses
)

check(
    "Semantic compression is nonvacuous",
    primitive_count > group_count > 0
)

check(
    "No modifications authorized",
    all(
        d["modificationAuthorized"] is False
        for d in diagnoses
    )
)

check(
    "Canonical source and prior evidence unchanged",
    sha(map_path) == map_sha
    and sha(prior_path) == prior_sha
)

frequency = Counter(
    k for d in diagnoses for k in d["groups"]
)

passed = sum(t["pass"] for t in tests)

summary = {
    "experiment": "Architect-001D.1",
    "verdict": (
        "PASS" if passed == len(tests) else "FAIL"
    ),
    "tests": f"{passed}/{len(tests)}",
    "solids": len(all_ids),
    "assemblies": len(assemblies),
    "explicitMembers": len(membership),
    "unresolvedMembers": len(unresolved),
    "protectedReview": len(result["protectedReview"]),
    "cameraReferences": len(result["cameraReferences"]),
    "referenceIssues": len(result["issues"]),
    "proposals": len(diagnoses),
    "primitiveConflicts": primitive_count,
    "dependencyGroups": group_count,
    "compressionPercent": round(
        100 * (1-group_count/max(1,primitive_count)), 2
    ),
    "topDependencies": frequency.most_common(8),
    "protectedConflictProposals": sum(
        bool(d["protectedConflicts"])
        for d in diagnoses
    ),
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
    "audit": result,
    "diagnoses": diagnoses,
    "sourceHashes": {
        "map": map_sha,
        "previousReceipt": prior_sha,
        "auditor": sha("audit.py")
    }
}

path = Path("evidence/architect001d1.json")
path.write_text(json.dumps(receipt,separators=(",",":")))

summary["receiptSha256"] = sha(path)

print(json.dumps(summary,indent=2))
