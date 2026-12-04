"""Model-visible projection of trusted Foreman outcomes, never an authority source."""
import json
import re

# Action, owner, blocker. Human authority is explicit, uncertainty is not permission.
OUTCOMES = {
    "resume_submission": ("resume_submission", "environment", None),
    "observe": ("observe", "environment", None),
    "reconcile": ("reconcile", "operator", "cleanup_unconfirmed"),
    "repair_review": ("inspect_failure", "intelligence", "execution_failed"),
    "qualification_failed": ("inspect_evidence", "intelligence", "semantic_gate_failed"),
    "publication_unconfirmed": ("retry_publication_readback", "environment", "publication_unconfirmed"),
    "complete": ("complete", "none", None),
    "request_review": ("request_review", "operator", "revision_not_authorized"),
}

def packet(undertaking, outcome, revision, evidence=None):
    if not isinstance(undertaking, str) or not re.fullmatch(r"[A-Za-z0-9_-]{1,100}", undertaking):
        raise ValueError("invalid undertaking")
    if not isinstance(revision, str) or not re.fullmatch(r"[a-f0-9]{40}", revision):
        raise ValueError("exact revision required")
    if outcome not in OUTCOMES:
        raise ValueError("unknown outcome")
    if evidence is not None and (not isinstance(evidence, str) or not re.fullmatch(r"foreman-[a-f0-9]{64}", evidence)):
        raise ValueError("invalid evidence reference")
    if (outcome == "complete") != (evidence is not None):
        raise ValueError("completion requires verified publication reference")
    action, owner, blocker = OUTCOMES[outcome]
    return dict(version=1, undertaking=undertaking, revision=revision,
                status="complete" if outcome == "complete" else "held" if blocker else "active",
                next=action, owner=owner, blockers=[blocker] if blocker else [],
                human_intervention=owner == "operator", evidence=evidence)

def encode(value):
    return json.dumps(value, separators=(",", ":"), ensure_ascii=True)

def advance(undertakings, undertaking, gateway, expected_image, accept, publisher):
    """Use existing durable completion and full receipt verification before projection."""
    outcome = undertakings.complete(undertaking, gateway, expected_image, accept, publisher)
    record = json.loads(undertakings.journal.path(undertaking).read_text())
    evidence = record.get("publicationKey") if outcome == "complete" and record.get("state") == "published" else None
    return packet(undertaking, outcome, record["request"]["commit"], evidence)
