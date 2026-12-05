import copy
import hashlib
import json
import math

EPS = 1e-8
SIDES = ("x0","x1","z0","z1")

def digest(value):
    return hashlib.sha256(
        json.dumps(
            value,sort_keys=True,
            separators=(",",":"),
            allow_nan=False
        ).encode()
    ).hexdigest()

def number(value):
    return (
        isinstance(value,(int,float))
        and not isinstance(value,bool)
        and math.isfinite(value)
    )

def validate_bounds(b):
    if not all(
        k in b and number(b[k])
        for k in SIDES
    ):
        raise ValueError("Invalid boundary coordinates")

    if b["x1"]-b["x0"] <= EPS:
        raise ValueError("Invalid spatial width")

    if b["z1"]-b["z0"] <= EPS:
        raise ValueError("Invalid spatial depth")

def dimensions(b):
    validate_bounds(b)

    w = b["x1"]-b["x0"]
    d = b["z1"]-b["z0"]

    return {
        "width":w,
        "depth":d,
        "area":w*d,
        "perimeter":2*(w+d)
    }

def contains(outer,inner):
    return (
        inner["x0"] >= outer["x0"]-EPS
        and inner["x1"] <= outer["x1"]+EPS
        and inner["z0"] >= outer["z0"]-EPS
        and inner["z1"] <= outer["z1"]+EPS
    )

def recognize(space):
    b = space["bounds"]
    validate_bounds(b)

    seen = set()
    dependencies = []

    for obj in space["objects"]:
        identity = obj["id"]

        if identity in seen:
            raise ValueError("Duplicate object identity")

        seen.add(identity)

        validate_bounds(obj["bounds"])

        relation = obj["relationship"]

        if relation not in (
            "interior",
            "boundary_attached",
            "boundary_spanning",
            "shared_boundary"
        ):
            raise ValueError("Unknown dependency relationship")

        sides = obj.get("sides",[])

        if (
            len(sides)!=len(set(sides))
            or any(s not in SIDES for s in sides)
        ):
            raise ValueError("Invalid dependency sides")

        if relation=="interior" and sides:
            raise ValueError("Interior has boundary dependency")

        if relation=="boundary_attached" and len(sides)!=1:
            raise ValueError("Attachment requires one side")

        if relation=="boundary_spanning" and len(sides)<2:
            raise ValueError("Spanning requires multiple sides")

        if relation=="shared_boundary" and not sides:
            raise ValueError("Shared boundary requires side")

        if not contains(b,obj["bounds"]):
            raise ValueError("Object outside source space")

        for side in sides:
            if abs(
                obj["bounds"][side]-b[side]
            ) > EPS:
                raise ValueError(
                    "Declared attachment not on boundary"
                )

        dependencies.append({
            "id":identity,
            "relationship":relation,
            "sides":sides,
            "dimensions":dimensions(obj["bounds"]),
            "evidence":"explicit_fixture_declaration"
        })

    return {
        "id":space["id"],
        "dimensions":dimensions(b),
        "dependencies":dependencies
    }

def translate_bounds(b,dx,dz):
    return {
        "x0":b["x0"]+dx,
        "x1":b["x1"]+dx,
        "z0":b["z0"]+dz,
        "z1":b["z1"]+dz
    }

def transform(space,side,delta):
    recognition = recognize(space)

    if side not in SIDES or not number(delta):
        raise ValueError("Invalid transformation")

    if abs(delta)<=EPS:
        raise ValueError("Zero transformation")

    original = copy.deepcopy(space)
    candidate = copy.deepcopy(space)

    old = original["bounds"]
    new = candidate["bounds"]

    new[side] += delta
    validate_bounds(new)

    before = dimensions(old)
    after = dimensions(new)

    move = (
        "expand"
        if after["area"]>before["area"]
        else "contract"
    )

    reasons = []
    journal = []
    obligations = []

    for obj in candidate["objects"]:
        relation = obj["relationship"]
        sides = obj.get("sides",[])
        identity = obj["id"]

        if side in sides:
            if relation=="boundary_attached":
                prior = copy.deepcopy(obj["bounds"])

                dx = delta if side.startswith("x") else 0
                dz = delta if side.startswith("z") else 0

                obj["bounds"] = translate_bounds(
                    prior,dx,dz
                )

                journal.append({
                    "id":identity,
                    "operation":"translate",
                    "before":prior,
                    "after":copy.deepcopy(obj["bounds"])
                })

            elif relation=="boundary_spanning":
                obligations.append({
                    "id":identity,
                    "kind":"regenerate_assembly",
                    "side":side
                })

            elif relation=="shared_boundary":
                obligations.append({
                    "id":identity,
                    "kind":"coordinate_neighbor",
                    "side":side
                })

        if not contains(new,obj["bounds"]):
            reasons.append({
                "id":identity,
                "kind":"object_outside_new_boundary"
            })

    minimum = space.get("minimumArea")

    if move=="contract":
        if minimum is None:
            obligations.append({
                "id":space["id"],
                "kind":"functional_minimum_unresolved"
            })
        elif after["area"] < minimum-EPS:
            reasons.append({
                "id":space["id"],
                "kind":"minimum_area_violated"
            })

    status = (
        "refused" if reasons
        else "review_required" if obligations
        else "staged"
    )

    return {
        "move":move,
        "side":side,
        "delta":delta,
        "status":status,
        "before":before,
        "after":after,
        "areaDelta":after["area"]-before["area"],
        "original":original,
        "candidate":candidate if status=="staged" else None,
        "preview":candidate,
        "journal":journal,
        "obligations":obligations,
        "reasons":reasons,
        "originalDigest":digest(original),
        "candidateDigest":(
            digest(candidate)
            if status=="staged" else None
        ),
        "constructionAuthorized":False,
        "functionalCapacityVerified":False
    }

def rollback(tx):
    if tx["status"]!="staged":
        raise ValueError("No staged transformation")

    if digest(tx["candidate"])!=tx["candidateDigest"]:
        raise ValueError("Candidate integrity failure")

    restored = copy.deepcopy(tx["candidate"])

    restored["bounds"][tx["side"]] -= tx["delta"]

    # Restore exact source coordinate, avoiding
    # floating-point inverse arithmetic drift.
    restored["bounds"][tx["side"]] = (
        tx["original"]["bounds"][tx["side"]]
    )

    objects = {
        o["id"]:o for o in restored["objects"]
    }

    for op in reversed(tx["journal"]):
        obj = objects[op["id"]]

        if obj["bounds"]!=op["after"]:
            raise ValueError("Journal integrity failure")

        obj["bounds"] = copy.deepcopy(op["before"])

    if digest(restored)!=tx["originalDigest"]:
        raise ValueError("Rollback integrity failure")

    return restored
