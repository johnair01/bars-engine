def assembly_closure(direct,assemblies):
    direct=set(direct)
    affected=set(direct)
    included=set()
    rounds=0

    while True:
        previous=(set(affected),set(included))

        for aid,a in sorted(assemblies.items()):
            members=set(a["members"])

            if affected & members:
                included.add(aid)
                affected.update(members)

        if previous==(affected,included):
            break

        rounds+=1

    return {
        "directSolids":sorted(direct),
        "affectedAssemblies":sorted(included),
        "assemblyClosureSolids":sorted(affected),
        "inheritedSolids":sorted(affected-direct),
        "propagationRounds":rounds,
        "ownershipVerified":False,
        "constructionAuthorized":False
    }

def propagate(impact,audit,passages):
    result=assembly_closure(
        impact["potentiallyAffectedSolids"],
        audit["assemblies"]
    )

    affected=set(result["assemblyClosureSolids"])
    assemblies=set(result["affectedAssemblies"])

    protected=set(audit["protectedReview"])

    connections=[]

    for p in passages:
        matched=[]

        for c in p["components"]:
            if (
                c["id"] in assemblies
                or affected.intersection(c["members"])
            ):
                matched.append(c["id"])

        if matched:
            connections.append({
                "passage":p["id"],
                "from":p["from"],
                "to":p["to"],
                "kind":p["kind"],
                "matchedComponents":sorted(matched),
                "preserveConnection":True,
                "physicalImpactVerified":False
            })

    result.update({
        "zone":impact["zone"],
        "side":impact["side"],
        "delta":impact["delta"],
        "protectedReview":sorted(
            affected & protected
        ),
        "passageDependencies":connections,
        "unresolvedMembership":sorted(
            affected.intersection(
                audit["unresolvedMembership"]
            )
        ),
        "potentiallyAffectedZones":
            impact["potentiallyAffectedZones"],
        "anchorsInSweptRegion":
            impact["anchorsInSweptRegion"],
        "physicalImpactVerified":False
    })

    return result
