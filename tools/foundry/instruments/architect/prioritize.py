from collections import defaultdict
import math

def dominates(a, b):
    return (
        all(x <= y for x,y in zip(a,b))
        and any(x < y for x,y in zip(a,b))
    )


def pareto(items):
    # Deduplicate equivalent objective vectors.
    # Preserve all equivalent proposal identities.

    vectors = defaultdict(list)

    for item in items:
        vectors[tuple(item["objectives"])].append(item)

    frontier = []

    for vector in sorted(vectors):
        if any(
            dominates(f["objectives"], vector)
            for f in frontier
        ):
            continue

        frontier = [
            f for f in frontier
            if not dominates(vector, f["objectives"])
        ]

        equivalent = sorted(
            vectors[vector],
            key=lambda x: x["id"]
        )

        frontier.append({
            **equivalent[0],
            "equivalentIds": [
                x["id"] for x in equivalent
            ]
        })

    return sorted(
        frontier,
        key=lambda x: x["id"]
    )


def endpoint_zones(proposal, stations, anchors):
    source = proposal["source"]
    target = proposal["target"]

    if isinstance(source, dict):
        source = source["id"]

    if isinstance(target, dict):
        target = target["id"]

    source_station = stations.get(source)

    if source_station is None:
        return [], "source_station_unresolved"

    # A station's sampled position is not automatically
    # an activity zone. Use nearest anchors as a proxy.

    def nearest(x, z):
        ranked = sorted(
            (
                math.hypot(a["x"]-x, a["z"]-z),
                a["id"],
                a.get("zone")
            )
            for a in anchors
        )

        return ranked[0][2]

    if not isinstance(proposal["target"], dict):
        return [], "target_coordinates_unresolved"

    target_data = proposal["target"]

    if not all(
        k in source_station
        for k in ("x","z")
    ):
        return [], "source_coordinates_unresolved"

    if not all(
        k in target_data
        for k in ("x","z")
    ):
        return [], "target_coordinates_unresolved"

    zones = sorted({
        nearest(source_station["x"], source_station["z"]),
        nearest(target_data["x"], target_data["z"])
    } - {None})

    return zones, "nearest_anchor_proxy"


def select_representative(frontier):
    # Equal-rank compromise across objectives.
    # This is a sampling policy, not a design score.

    dimensions = len(frontier[0]["objectives"])

    bounds = [
        (
            min(f["objectives"][i] for f in frontier),
            max(f["objectives"][i] for f in frontier)
        )
        for i in range(dimensions)
    ]

    def key(item):
        normalized = [
            (v-lo)/(hi-lo) if hi > lo else 0
            for v,(lo,hi) in zip(
                item["objectives"], bounds
            )
        ]

        return (
            max(normalized),
            sum(normalized),
            item["id"]
        )

    return min(frontier, key=key)
