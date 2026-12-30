"""Milestones can answer the six truths, the opposites of the six self-sabotaging beliefs."""
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.contracts import campaign as camp

CONTRACT = Path(__file__).parents[3] / "src/lib/cultivation/contract/bar-cultivation.json"


def test_each_truth_is_the_opposite_of_one_canonical_belief():
    says = {r["id"]: r["says"] for r in json.loads(CONTRACT.read_text())["reservations"]}
    assert {belief for belief, _ in camp.TRUTHS.values()} == set(says) and len(camp.TRUTHS) == len(says)
    for belief, truth in camp.TRUTHS.values():
        opposite = says[belief].replace(" not ", " ").replace(" don't ", " ").replace("insignificant", "significant")
        assert truth == opposite


def test_open_truths_are_offered_and_never_owed():
    base = {"campaign_id": "c", "title": "Example", "owner": {"kind": "player", "id": "wendell"}}
    c = camp.Campaign.model_validate(base | {"milestones": [
        {"milestone_id": "m", "done_when": "an example is true", "truths": ["ready", "capable"]}]})
    assert c.open_truths() == ("good_enough", "worthy", "belong", "significant")
    assert not any("truth" in owed for owed in c.missing())


@pytest.mark.parametrize("truths", [["ready", "ready"], ["not_ready"]])
def test_a_truth_is_listed_once_and_a_belief_is_refused(truths):
    with pytest.raises(ValidationError):
        camp.Milestone.model_validate({"milestone_id": "m", "done_when": "true", "truths": truths})
