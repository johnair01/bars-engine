import pytest
from pydantic import ValidationError

from app.contracts.surveyor_coverage import EdgeCoverageReceipt


BASE = dict(
    version="surveyor-board-edges-v1", scope="board_edges", status="complete", worldCoverage="partial",
    snapshotAt="2025-01-01T00:00:00.000Z", pages=3, rawEdges=5, typedEdges=4, omitted=1,
    redacted=0, distinctTypedNodes=5, digest="a" * 64, nextCursor=None, unknowns=[],
)


def test_complete_edge_coverage_is_still_partial_world_coverage():
    receipt = EdgeCoverageReceipt.model_validate(BASE)
    assert receipt.worldCoverage == "partial"


@pytest.mark.parametrize("change", [
    {"nextCursor": "unread"}, {"unknowns": ["missing page"]}, {"typedEdges": 6},
    {"worldCoverage": "complete"}, {"digest": "not-a-hash"},
])
def test_false_complete_receipt_is_rejected(change):
    with pytest.raises(ValidationError):
        EdgeCoverageReceipt.model_validate({**BASE, **change})
