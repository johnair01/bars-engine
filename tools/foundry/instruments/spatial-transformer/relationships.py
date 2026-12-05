import math
from transformer import dimensions,validate_bounds

EPS = 1e-7
SIDES = ("x0","x1","z0","z1")

def zone_bounds(zone):
    b = zone["bounds"]

    if isinstance(b,list) and len(b)==4:
        b = dict(zip(("x0","z0","x1","z1"),b))

    validate_bounds(b)
    return b

def solid_bounds(s):
    if s["kind"]=="disc":
        return {
            "x0":s["x"]-s["r"],
            "x1":s["x"]+s["r"],
            "z0":s["z"]-s["r"],
            "z1":s["z"]+s["r"]
        }

    b = {k:s[k] for k in SIDES}
    validate_bounds(b)
    return b

def overlap(a,b):
    return (
        max(0,min(a["x1"],b["x1"])
            -max(a["x0"],b["x0"]))
        *
        max(0,min(a["z1"],b["z1"])
            -max(a["z0"],b["z0"]))
    )

def contains(a,b):
    return all((
        a["x0"]<=b["x0"]+EPS,
        a["x1"]>=b["x1"]-EPS,
        a["z0"]<=b["z0"]+EPS,
        a["z1"]>=b["z1"]-EPS
    ))

def intersects_solid(b,s):
    if s["kind"]!="disc":
        return overlap(b,solid_bounds(s))>EPS

    x,z,r = s["x"],s["z"],s["r"]

    nx = max(b["x0"],min(x,b["x1"]))
    nz = max(b["z0"],min(z,b["z1"]))

    return (nx-x)**2+(nz-z)**2 < r*r-EPS

def boundary_contact(b,s,side):
    axis = side[0]
    other = "z" if axis=="x" else "x"
    coord = b[side]

    if s["kind"]=="disc":
        center = s[axis]
        radius = s["r"]
        distance = abs(coord-center)

        if distance>radius+EPS:
            return None

        half = math.sqrt(max(
            0,radius**2-distance**2
        ))

        lo = max(b[other+"0"],s[other]-half)
        hi = min(b[other+"1"],s[other]+half)

        if hi<lo-EPS:
            return None

        return {
            "side":side,
            "kind":"disc_boundary_intersection",
            "length":max(0,hi-lo),
            "attachmentVerified":False
        }

    q = solid_bounds(s)

    if not q[axis+"0"]-EPS<=coord<=q[axis+"1"]+EPS:
        return None

    lo = max(b[other+"0"],q[other+"0"])
    hi = min(b[other+"1"],q[other+"1"])

    if hi<lo-EPS:
        return None

    kind = (
        "boundary_crossing"
        if q[axis+"0"]+EPS<coord<q[axis+"1"]-EPS
        else "boundary_coincidence"
    )

    if hi-lo<=EPS:
        kind="point_contact"

    return {
        "side":side,
        "kind":kind,
        "length":max(0,hi-lo),
        "attachmentVerified":False
    }

def adjacency(a,b):
    result=[]

    for side in SIDES:
        axis=side[0]
        other="z" if axis=="x" else "x"
        opposite=axis+("1" if side[1]=="0" else "0")

        if abs(a[side]-b[opposite])>EPS:
            continue

        length=(
            min(a[other+"1"],b[other+"1"])
            -max(a[other+"0"],b[other+"0"])
        )

        if length>EPS:
            result.append({
                "side":side,
                "neighborSide":opposite,
                "length":length
            })

    return result

def sweep(b,side,delta):
    if side not in SIDES or not math.isfinite(delta):
        raise ValueError("Invalid boundary move")

    if abs(delta)<=EPS:
        raise ValueError("Zero boundary move")

    new=dict(b)
    new[side]+=delta
    validate_bounds(new)

    axis=side[0]
    strip=dict(b)

    strip[axis+"0"]=min(b[side],new[side])
    strip[axis+"1"]=max(b[side],new[side])

    return new,strip

def build(m,audit):
    zones={z["id"]:z for z in m["zones"]}
    solids={s["id"]:s for s in m["solids"]}

    if len(zones)!=len(m["zones"]):
        raise ValueError("Duplicate zone identity")

    if len(solids)!=len(m["solids"]):
        raise ValueError("Duplicate solid identity")

    assemblies=audit["assemblies"]

    membership={}

    for aid,a in assemblies.items():
        for sid in a["members"]:
            membership.setdefault(sid,[]).append(aid)

    graph_nodes=m["graph"]["nodes"]

    if isinstance(graph_nodes,dict):
        node_zones={
            nid:n.get("zone",nid)
            for nid,n in graph_nodes.items()
        }
    else:
        node_zones={
            n["id"]:n.get("zone",n["id"])
            for n in graph_nodes
        }

    output={}

    for zid,z in sorted(zones.items()):
        b=zone_bounds(z)
        relations=[]
        neighbors=[]

        for sid,s in sorted(solids.items()):
            q=solid_bounds(s)

            contacts=[
                c for side in SIDES
                if (c:=boundary_contact(b,s,side))
                is not None
            ]

            intersects=intersects_solid(b,s)

            if not intersects and not contacts:
                continue

            relations.append({
                "solid":sid,
                "kind":s["kind"],
                "role":s.get("role"),
                "relationship":(
                    "contained"
                    if intersects and contains(b,q)
                    else "intersecting"
                    if intersects
                    else "contact_only"
                ),
                "contacts":contacts,
                "assemblies":sorted(
                    membership.get(sid,[])
                ),
                "evidence":"horizontal_geometry",
                "ownershipVerified":False
            })

        for nid,n in sorted(zones.items()):
            if nid==zid:
                continue

            q=zone_bounds(n)
            shared=adjacency(b,q)
            area=overlap(b,q)

            if shared or area>EPS:
                neighbors.append({
                    "zone":nid,
                    "overlapArea":area,
                    "sharedBoundaries":shared
                })

        anchors=[
            a["id"] for a in m["anchors"]
            if a.get("zone")==zid
        ]

        passages=[]

        for e in m["graph"]["edges"]:
            source=node_zones.get(e["from"],e["from"])
            target=node_zones.get(e["to"],e["to"])

            if zid in (source,target):
                passages.append({
                    "id":e["id"],
                    "from":source,
                    "to":target,
                    "kind":e.get("kind"),
                    "via":e.get("via")
                })

        output[zid]={
            "zone":zid,
            "bounds":b,
            "dimensions":dimensions(b),
            "solids":relations,
            "neighbors":neighbors,
            "anchors":sorted(anchors),
            "passages":passages,
            "affordances":z.get("affordances"),
            "ownershipVerified":False
        }

    return output

def impact(m,graph,zid,side,delta):
    b=graph[zid]["bounds"]
    new,strip=sweep(b,side,delta)

    solids=[
        s["id"] for s in m["solids"]
        if intersects_solid(strip,s)
        or boundary_contact(b,s,side) is not None
    ]

    neighbors=[
        z["id"] for z in m["zones"]
        if z["id"]!=zid
        and (
            overlap(strip,zone_bounds(z))>EPS
            or any(
                a["side"]==side
                for a in adjacency(b,zone_bounds(z))
            )
        )
    ]

    anchors=[
        a["id"] for a in m["anchors"]
        if strip["x0"]-EPS<=a["x"]<=strip["x1"]+EPS
        and strip["z0"]-EPS<=a["z"]<=strip["z1"]+EPS
    ]

    bounds=m["bounds"]

    return {
        "zone":zid,
        "side":side,
        "delta":delta,
        "newBounds":new,
        "sweptRegion":strip,
        "areaDelta":(
            dimensions(new)["area"]
            -dimensions(b)["area"]
        ),
        "potentiallyAffectedSolids":sorted(solids),
        "potentiallyAffectedZones":sorted(neighbors),
        "anchorsInSweptRegion":sorted(anchors),
        "associatedActivityAnchors":graph[zid]["anchors"],
        "associatedPassages":graph[zid]["passages"],
        "outsideMapBounds":not contains(bounds,new),
        "constructionAuthorized":False,
        "ownershipVerified":False
    }
