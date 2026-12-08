import copy
import hashlib
import json

def digest(value):
    return hashlib.sha256(
        json.dumps(
            value,
            sort_keys=True,
            separators=(",",":")
        ).encode()
    ).hexdigest()


def stage(original, operations, allowed):
    candidate = copy.deepcopy(original)
    journal = []
    touched = set()

    for operation in operations:
        action = operation["action"]
        identity = operation["id"]

        if identity not in allowed:
            raise ValueError(
                "Unauthorized identity: " + identity
            )

        if identity in touched:
            raise ValueError(
                "Duplicate operation: " + identity
            )

        touched.add(identity)

        solids = candidate["solids"]
        matches = [
            i for i,s in enumerate(solids)
            if s["id"] == identity
        ]

        if len(matches) > 1:
            raise ValueError("Duplicate solid identity")

        if action == "add":
            if matches:
                raise ValueError("Identity already exists")

            value = copy.deepcopy(operation["value"])

            if value["id"] != identity:
                raise ValueError("Identity mismatch")

            journal.append({
                "action": "remove",
                "id": identity,
                "index": len(solids)
            })

            solids.append(value)

        elif action == "replace":
            if len(matches) != 1:
                raise ValueError("Missing replace target")

            index = matches[0]
            value = copy.deepcopy(operation["value"])

            if value["id"] != identity:
                raise ValueError("Identity mismatch")

            journal.append({
                "action": "restore",
                "id": identity,
                "index": index,
                "value": copy.deepcopy(solids[index])
            })

            solids[index] = value

        elif action == "remove":
            if len(matches) != 1:
                raise ValueError("Missing remove target")

            index = matches[0]

            journal.append({
                "action": "insert",
                "id": identity,
                "index": index,
                "value": copy.deepcopy(solids[index])
            })

            solids.pop(index)

        else:
            raise ValueError("Unsupported operation")

    return {
        "candidate": candidate,
        "journal": journal,
        "originalDigest": digest(original),
        "candidateDigest": digest(candidate),
        "constructionVerified": False
    }


def rollback(transaction):
    candidate = copy.deepcopy(
        transaction["candidate"]
    )

    if digest(candidate) != transaction["candidateDigest"]:
        raise ValueError("Candidate integrity mismatch")

    solids = candidate["solids"]

    for operation in reversed(transaction["journal"]):
        action = operation["action"]
        index = operation["index"]

        if action == "remove":
            if solids[index]["id"] != operation["id"]:
                raise ValueError("Rollback identity mismatch")

            solids.pop(index)

        elif action == "restore":
            if solids[index]["id"] != operation["id"]:
                raise ValueError("Rollback identity mismatch")

            solids[index] = copy.deepcopy(
                operation["value"]
            )

        elif action == "insert":
            solids.insert(
                index,
                copy.deepcopy(operation["value"])
            )

        else:
            raise ValueError("Unknown rollback operation")

    if digest(candidate) != transaction["originalDigest"]:
        raise ValueError("Rollback integrity failure")

    return candidate
