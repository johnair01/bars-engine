import math

EPS = 1e-8

def disc_geometry(s):
    x = s.get("x", s.get("cx"))
    z = s.get("z", s.get("cz"))
    r = s.get("r", s.get("radius"))

    if None in (x,z,r) or r <= 0:
        raise ValueError("Invalid disc geometry")

    return float(x),float(z),float(r)


def disc_intersection(piece, disc):
    # Exact positive-area intersection predicate
    # for an axis-aligned rectangle and a disc.
    # Tangency alone is not positive-area overlap.

    x,z,r = disc_geometry(disc)

    x0,x1 = piece["x0"],piece["x1"]
    z0,z1 = piece["z0"],piece["z1"]

    if x1 <= x0 or z1 <= z0:
        raise ValueError("Invalid rectangle")

    nx = max(x0,min(x,x1))
    nz = max(z0,min(z,z1))

    return (
        (nx-x)**2 + (nz-z)**2
        < r*r-EPS
    )


def intersection_area(piece, disc, samples=512):
    # Midpoint quadrature of the vertical slice
    # through a disc. Diagnostic area estimate.
    # Eligibility uses the predicate above,
    # not this numerical approximation.

    x,z,r = disc_geometry(disc)

    lo = max(piece["x0"],x-r)
    hi = min(piece["x1"],x+r)

    if hi <= lo:
        return 0.0

    dx = (hi-lo)/samples
    area = 0.0

    for i in range(samples):
        px = lo+(i+.5)*dx

        half = math.sqrt(
            max(0,r*r-(px-x)**2)
        )

        bottom = max(piece["z0"],z-half)
        top = min(piece["z1"],z+half)

        area += max(0,top-bottom)*dx

    return area


def width_and_grade(piece):
    if piece["kind"] == "landing":
        return (
            min(
                piece["x1"]-piece["x0"],
                piece["z1"]-piece["z0"]
            ) >= 2.7-EPS
            and abs(piece["yb"]-piece["ya"]) <= EPS
        )

    if piece["kind"] != "ramp":
        return False

    axis = piece["axis"]

    if axis == "x":
        run = piece["x1"]-piece["x0"]
        width = piece["z1"]-piece["z0"]
    elif axis == "z":
        run = piece["z1"]-piece["z0"]
        width = piece["x1"]-piece["x0"]
    else:
        return False

    rise = piece["yb"]-piece["ya"]

    return (
        run > EPS
        and width >= 2.7-EPS
        and rise >= 0
        and rise/run <= .125+EPS
    )


def screen(proposal,dossier,disc,stair_members):
    conflicts = set(proposal["obstructions"])
    obligations = dossier["obligations"]

    intruding = [
        i for i,p in enumerate(proposal["pieces"])
        if disc_intersection(p,disc)
    ]

    protected = obligations["protectedComponents"]
    activity = obligations["directActivityReview"]

    outside = sorted(conflicts-stair_members)

    reasons = []

    if intruding:
        reasons.append("arena_intrusion")

    if activity:
        reasons.append("activity_conflict")

    if protected:
        reasons.append("protected_conflict")

    if outside:
        reasons.append("other_geometry_conflict")

    if obligations["unresolvedMembership"]:
        reasons.append("unresolved_membership")

    if (
        obligations["unknownSolids"]
        or obligations["unknownAnchors"]
    ):
        reasons.append("unknown_identity")

    if not all(
        width_and_grade(p)
        for p in proposal["pieces"]
    ):
        reasons.append("invalid_dimensions")

    if not proposal["pieces"]:
        reasons.append("empty_geometry")

    return {
        "id":proposal["id"],
        "eligible":not reasons,
        "mode":(
            "additive" if not conflicts
            else "stair_replacement"
            if not outside
            else "other_intervention"
        ),
        "reasons":reasons,
        "intrudingPieces":intruding,
        "protected":protected,
        "activity":activity,
        "outsideAssemblyConflicts":outside,
        "conflicts":sorted(conflicts),
        "footprint":proposal["footprint"],
        "run":proposal["run"],
        "landings":proposal["landings"],
        "physicalContinuityVerified":False,
        "constructionAuthorized":False
    }
