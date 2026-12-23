import copy
import math
from transformer import digest,dimensions

EPS=1e-7

def interval(obj):
    if obj.get("kind")=="disc":
        return obj["x"]-obj["r"],obj["x"]+obj["r"]
    return obj["x0"],obj["x1"]

def classify(obj,cut):
    lo,hi=interval(obj)
    if hi<=cut+EPS:
        return "west"
    if lo>=cut-EPS:
        return "east"
    return "spanning"

def translate(obj,width):
    result=copy.deepcopy(obj)
    if obj.get("kind")=="disc":
        result["x"]-=width
    else:
        result["x0"]-=width
        result["x1"]-=width
    return result

def insert(space,cut,width,permissions):
    if not math.isfinite(cut):
        raise ValueError("Invalid cut")
    if not math.isfinite(width) or width<=EPS:
        raise ValueError("Invalid insertion width")

    original=copy.deepcopy(space)
    candidate=copy.deepcopy(space)
    b=space["bounds"]

    if not b["x0"]+EPS<cut<b["x1"]-EPS:
        raise ValueError("Cut outside interior")

    candidate["bounds"]["x0"]-=width

    journal=[]
    unresolved=[]
    seen=set()

    for i,obj in enumerate(space["solids"]):
        sid=obj["id"]

        if sid in seen:
            raise ValueError("Duplicate solid")
        seen.add(sid)

        relation=classify(obj,cut)
        permission=permissions.get(sid)

        if relation=="east":
            continue

        if relation=="west" and permission=="translate":
            updated=translate(obj,width)

        elif (
            relation=="spanning"
            and permission=="extend_floor"
            and obj.get("kind")=="slab"
            and obj.get("role")=="floor"
        ):
            updated=copy.deepcopy(obj)
            updated["x0"]-=width

        else:
            unresolved.append({
                "id":sid,
                "relation":relation,
                "permission":permission
            })
            continue

        candidate["solids"][i]=updated

        journal.append({
            "index":i,
            "id":sid,
            "before":copy.deepcopy(obj),
            "after":updated
        })

    status="review_required" if unresolved else "staged"

    return {
        "status":status,
        "cut":cut,
        "width":width,
        "original":original,
        "candidate":candidate if not unresolved else None,
        "preview":candidate,
        "journal":journal,
        "unresolved":unresolved,
        "originalDigest":digest(original),
        "candidateDigest":(
            digest(candidate) if not unresolved else None
        ),
        "constructionAuthorized":False
    }

def rollback(tx):
    if tx["status"]!="staged":
        raise ValueError("No staged candidate")

    if digest(tx["candidate"])!=tx["candidateDigest"]:
        raise ValueError("Candidate integrity failure")

    restored=copy.deepcopy(tx["candidate"])
    restored["bounds"]=copy.deepcopy(
        tx["original"]["bounds"]
    )

    for entry in reversed(tx["journal"]):
        i=entry["index"]
        if restored["solids"][i]!=entry["after"]:
            raise ValueError("Journal integrity failure")
        restored["solids"][i]=copy.deepcopy(
            entry["before"]
        )

    if digest(restored)!=tx["originalDigest"]:
        raise ValueError("Rollback integrity failure")

    return restored
