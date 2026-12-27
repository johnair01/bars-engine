import ast
from audit import audit

CONSTRUCTORS = {
    "slab", "disc", "ramp", "stair",
    "rail", "blocker"
}

def extract_recipe(source):
    tree = ast.parse(source)
    declarations = []

    for node in ast.walk(tree):
        if not isinstance(node, ast.Call):
            continue

        if not isinstance(node.func, ast.Name):
            continue

        if node.func.id not in CONSTRUCTORS:
            continue

        if not node.args:
            continue

        identity = node.args[0]

        if not isinstance(identity, ast.Constant):
            continue

        if not isinstance(identity.value, str):
            continue

        declarations.append({
            "id": identity.value,
            "constructor": node.func.id,
            "line": node.lineno,
            "source": ast.get_source_segment(
                source, node
            ),
            "keywords": {
                k.arg: ast.unparse(k.value)
                for k in node.keywords
                if k.arg is not None
            },
            "evidence": "static_source_declaration"
        })

    return sorted(
        declarations,
        key=lambda d: (d["line"], d["id"])
    )


def recognize_passages(m):
    original = audit(m)

    solids = {s["id"]: s for s in m["solids"]}
    assemblies = original["assemblies"]

    passages = []

    for edge in sorted(
        m["graph"]["edges"],
        key=lambda e: e["id"]
    ):
        refs = edge.get("via", [])

        if not refs:
            continue

        components = []
        unresolved = []

        for ref in refs:
            if ref in assemblies:
                components.append({
                    "id": ref,
                    "kind": assemblies[ref]["kind"],
                    "members": assemblies[ref]["members"],
                    "evidence": "explicit_assembly"
                })

            elif ref in solids:
                s = solids[ref]

                components.append({
                    "id": ref,
                    "kind": s["kind"],
                    "role": s.get("role"),
                    "members": [ref],
                    "evidence": "explicit_graph_solid"
                })

            else:
                unresolved.append(ref)

        passages.append({
            "id": edge["id"],
            "from": edge["from"],
            "to": edge["to"],
            "kind": edge["kind"],
            "components": components,
            "declaredReferences": refs,
            "unresolved": unresolved,
            "accessibleDeclaration":
                edge.get("accessible"),
            "graphReferencesResolved": not unresolved,
            "physicalContinuityVerified": False,
            "guardOwnershipVerified": False
        })

    return passages


def recipe_candidates(m, declarations):
    solids = {s["id"]: s for s in m["solids"]}

    return [
        {
            **d,
            "mapKind": solids[d["id"]]["kind"],
            "mapRole": solids[d["id"]].get("role"),
            "relationship": "matching_identity",
            "ownershipEstablished": False
        }
        for d in declarations
        if d["id"] in solids
    ]
