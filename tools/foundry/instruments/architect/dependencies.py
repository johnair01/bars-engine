import hashlib
import json
from collections import defaultdict

def canonical(value):
    return json.dumps(
        value, sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False
    )

def signature(value):
    return hashlib.sha256(
        canonical(value).encode()
    ).hexdigest()

def build_context(m, audit, passages):
    solids = {s["id"]: s for s in m["solids"]}
    anchors = {a["id"]: a for a in m["anchors"]}
    membership = audit["membership"]

    by_solid = defaultdict(set)
    by_assembly = defaultdict(set)
    passage_index = {}

    for p in passages:
        pid = p["id"]

        if pid in passage_index:
            raise ValueError("duplicate passage: " + pid)

        passage_index[pid] = p

        for c in p["components"]:
            if c["id"] in audit["assemblies"]:
                by_assembly[c["id"]].add(pid)

            for sid in c["members"]:
                if sid not in solids:
                    raise ValueError(
                        "unknown passage member: " + sid
                    )

                by_solid[sid].add(pid)

    nodes = {
        n["id"]: n["zone"]
        for n in m["graph"]["nodes"]
    }

    camera_index = defaultdict(set)
    unknown_camera_refs = []

    for ref in audit["cameraReferences"]:
        identity = ref["reference"]

        if (
            ref["status"] == "explicit_reference"
            and isinstance(identity, str)
        ):
            camera_index[identity].add(ref["camera"])
        else:
            unknown_camera_refs.append(ref)

    return {
        "solids": solids,
        "anchors": anchors,
        "membership": membership,
        "assemblies": audit["assemblies"],
        "protected": set(audit["protectedReview"]),
        "passages": passage_index,
        "bySolid": by_solid,
        "byAssembly": by_assembly,
        "nodes": nodes,
        "cameraIndex": camera_index,
        "unknownCameraReferences": unknown_camera_refs
    }


def diagnose_intervention(proposal, ctx):
    solids = ctx["solids"]
    membership = ctx["membership"]

    conflicts = sorted(set(proposal["obstructions"]))
    affected = sorted(set(proposal["affectedAnchors"]))

    unknown_solids = [
        sid for sid in conflicts if sid not in solids
    ]

    unknown_anchors = [
        aid for aid in affected
        if aid not in ctx["anchors"]
    ]

    assemblies = set()
    passages = set()
    unresolved = set()
    protected = set()
    direct_cameras = set()
    contextual_cameras = set()
    roles = set()

    for sid in conflicts:
        if sid not in solids:
            continue

        s = solids[sid]
        roles.add(s.get("role") or "unspecified")

        direct_cameras.update(
            ctx["cameraIndex"].get(sid, set())
        )

        passages.update(
            ctx["bySolid"].get(sid, set())
        )

        if sid in membership:
            aid = membership[sid]
            assemblies.add(aid)

            passages.update(
                ctx["byAssembly"].get(aid, set())
            )

            contextual_cameras.update(
                ctx["cameraIndex"].get(aid, set())
            )

        else:
            unresolved.add(sid)

        if sid in ctx["protected"]:
            protected.add(sid)

    zones = set()
    circulation = []
    contextual_anchors = set()

    for pid in sorted(passages):
        p = ctx["passages"][pid]

        pzones = sorted({
            ctx["nodes"][n]
            for n in (p["from"], p["to"])
            if n in ctx["nodes"]
        })

        zones.update(pzones)

        circulation.append({
            "passage": pid,
            "kind": p["kind"],
            "zones": pzones,
            "preserveConnection": True,
            "stairFreeReviewRequired":
                p["kind"] == "ramp",
            "physicalImpactVerified": False
        })

    for aid, anchor in ctx["anchors"].items():
        if anchor.get("zone") in zones:
            contextual_anchors.add(aid)

    for aid in affected:
        direct_cameras.update(
            ctx["cameraIndex"].get(aid, set())
        )

    for identity in zones | contextual_anchors:
        contextual_cameras.update(
            ctx["cameraIndex"].get(identity, set())
        )

    obligations = {
        "circulation": circulation,
        "protectedComponents": sorted(protected),
        "directActivityReview": affected,
        "connectedZoneActivityReview":
            sorted(contextual_anchors),
        "directCameraReview":
            sorted(direct_cameras),
        "contextualCameraReview":
            sorted(contextual_cameras),
        "unresolvedMembership": sorted(unresolved),
        "unknownSolids": unknown_solids,
        "unknownAnchors": unknown_anchors
    }

    architectural_key = {
        "assemblies": sorted(assemblies),
        "unresolved": sorted(unresolved),
        "unknown": unknown_solids
    }

    categories = []

    if circulation:
        categories.append("preserve_circulation")

    if any(
        c["stairFreeReviewRequired"]
        for c in circulation
    ):
        categories.append("preserve_stair_free_access")

    if protected:
        categories.append("preserve_protective_function")

    if affected:
        categories.append("review_activity_footprint")

    if contextual_anchors:
        categories.append("review_connected_activities")

    if direct_cameras or contextual_cameras:
        categories.append("review_visual_contract")

    if unresolved:
        categories.append("resolve_component_relationship")

    if unknown_solids or unknown_anchors:
        categories.append("resolve_unknown_identity")

    if roles.intersection({
        "floor", "terrace", "arena_floor",
        "upper_storey", "pier", "bridge",
        "balcony", "landing", "causeway"
    }):
        categories.append("review_surface_or_support")

    archetype = sorted(categories)

    return {
        "proposalId": proposal["id"],
        "conflicts": conflicts,
        "architecturalKey": architectural_key,
        "obligations": obligations,
        "archetype": archetype,
        "architecturalSignature":
            signature(architectural_key),
        "functionalSignature":
            signature(obligations),
        "archetypeSignature":
            signature(archetype),
        "constructionAuthorized": False,
        "physicalImpactVerified": False
    }


def group_dossiers(dossiers, field):
    groups = defaultdict(list)

    for d in dossiers:
        groups[d[field]].append(d["proposalId"])

    return [
        {
            "signature": key,
            "count": len(ids),
            "proposalIds": sorted(ids)
        }
        for key, ids in sorted(
            groups.items(),
            key=lambda item: (
                -len(item[1]), item[0]
            )
        )
    ]
