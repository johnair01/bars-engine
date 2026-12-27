from collections import defaultdict

PROTECTED_ROLES = {
    "fall_guard", "balustrade", "balcony_rail",
    "parapet", "kerb"
}

def index(items):
    result = {}

    for item in items:
        identity = item["id"]

        if identity in result:
            raise ValueError(
                "duplicate_identity:" + identity
            )

        result[identity] = item

    return result


def audit(m):
    solids = index(m["solids"])
    zones = index(m["zones"])
    anchors = index(m["anchors"])
    cameras = index(m["cameras"])
    nodes = index(m["graph"]["nodes"])
    edges = index(m["graph"]["edges"])

    assemblies = {}
    membership = {}
    unresolved = []
    protected = []

    def add(assembly, kind, solid):
        if assembly not in assemblies:
            assemblies[assembly] = {
                "id": assembly,
                "kind": kind,
                "members": [],
                "edges": [],
                "zones": [],
                "anchors": []
            }

        a = assemblies[assembly]

        if a["kind"] != kind:
            raise ValueError(
                "assembly_kind_conflict:" + assembly
            )

        a["members"].append(solid)
        membership[solid] = assembly

    for sid, s in sorted(solids.items()):
        if s.get("stair"):
            add(s["stair"], "stair", sid)

        elif s["kind"] == "ramp":
            add(sid, "ramp", sid)

        else:
            # No membership inferred from names.
            unresolved.append(sid)

        if (
            s.get("role") in PROTECTED_ROLES
            or s.get("draw") is False
        ):
            protected.append(sid)

    issues = []

    for nid, n in sorted(nodes.items()):
        if n["zone"] not in zones:
            issues.append({
                "kind": "missing_node_zone",
                "id": nid,
                "reference": n["zone"]
            })

    for eid, e in sorted(edges.items()):
        endpoints = []

        for side in ("from", "to"):
            nid = e[side]

            if nid not in nodes:
                issues.append({
                    "kind": "missing_graph_node",
                    "id": eid,
                    "reference": nid
                })
            else:
                endpoints.append(nodes[nid]["zone"])

        for aid in e.get("via", []):
            if aid not in assemblies:
                issues.append({
                    "kind": "unresolved_connector",
                    "id": eid,
                    "reference": aid
                })
                continue

            a = assemblies[aid]
            a["edges"].append(eid)
            a["zones"].extend(endpoints)

    for aid, a in sorted(assemblies.items()):
        a["members"] = sorted(set(a["members"]))
        a["edges"] = sorted(set(a["edges"]))
        a["zones"] = sorted(set(a["zones"]))

        a["anchors"] = sorted(
            k for k, v in anchors.items()
            if v.get("zone") in a["zones"]
        )

        a["anchorRelationship"] = (
            "connected_zone_dependency"
        )

    camera_refs = []

    for cid, c in sorted(cameras.items()):
        refs = c.get("must_see", [])

        if isinstance(refs, str):
            refs = [refs]

        for ref in refs:
            # Preserve unknown reference forms.
            known = isinstance(ref, str) and (
                ref in solids or ref in zones
                or ref in anchors or ref in assemblies
            )

            camera_refs.append({
                "camera": cid,
                "reference": ref,
                "status": (
                    "explicit_reference"
                    if known else "unresolved_reference"
                )
            })

    for aid, a in sorted(anchors.items()):
        if a.get("zone") not in zones:
            issues.append({
                "kind": "missing_anchor_zone",
                "id": aid,
                "reference": a.get("zone")
            })

    return {
        "assemblies": assemblies,
        "membership": membership,
        "unresolvedMembership": unresolved,
        "protectedReview": protected,
        "cameraReferences": camera_refs,
        "issues": issues,
        "inventory": [
            {
                "id": sid,
                "kind": s["kind"],
                "role": s.get("role"),
                "assembly": membership.get(sid),
                "membershipStatus": (
                    "explicit" if sid in membership
                    else "unresolved"
                )
            }
            for sid, s in sorted(solids.items())
        ]
    }


def diagnose(proposal, result):
    grouped = defaultdict(list)

    protected = set(result["protectedReview"])
    known = {s["id"] for s in result["inventory"]}

    for sid in sorted(proposal["obstructions"]):
        if sid in result["membership"]:
            key = "assembly:" + result["membership"][sid]
        elif sid in known:
            key = "unresolved:" + sid
        else:
            key = "unknown:" + sid

        grouped[key].append(sid)

    return {
        "id": proposal["id"],
        "primitiveConflicts": len(
            proposal["obstructions"]
        ),
        "dependencyGroups": len(grouped),
        "groups": dict(sorted(grouped.items())),
        "protectedConflicts": sorted(
            set(proposal["obstructions"]) & protected
        ),
        "affectedAnchors": sorted(
            proposal["affectedAnchors"]
        ),
        "modificationAuthorized": False
    }
