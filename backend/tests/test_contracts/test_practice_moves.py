import copy

import pytest
from pydantic import ValidationError

from app.contracts.practice_moves import AccelerateRun, Grow, IntegrateRun

OK = {"outcome": "success", "result": "done", "refs": ["r"]}
STRAND = {"revision": "1", "purpose": "p", "acceptance": "a"}
INTEGRATE = {
    "wake_up": {"parent_quest": "q", "milestone": "m", "center": "c", "drift_or_value": "d",
                "strands": [{"ref": "a", **STRAND}, {"ref": "b", **STRAND}], "receipt": OK},
    "open_up": {"relationship": "share one gate", "receipt": OK},
    "clean_up": {"preserved": ["both acceptances"], "receipt": OK},
    "show_up": {"level": "composed", "contribution": "x", "order": ["a: unblocks b"], "goal": "g",
                "next_action": "y", "receipt": OK},
}
ACCELERATE = {
    "wake_up": {"parent_milestone": "m", "ancestor_milestones": ["m0"], "constraint": "c",
                "evidence": ["e"], "receipt": OK},
    "open_up": {"decision": "act", "move": "growUp", "receipt": OK},
    "clean_up": {"acceptance": "a", "specimen": "s", "instrument": "i", "instrument_qualified": True,
                 "receipt_return": "t", "resource_ceiling": "1h", "receipt": OK},
    "show_up": {"outcome": "partial", "continuation": "next", "receipt": OK},
}


def with_(base, path, value):
    out = copy.deepcopy(base)
    at = out
    for key in path[:-1]:
        at = at[key]
    at[path[-1]] = value
    return out


def test_complete_runs_validate():
    IntegrateRun.model_validate(INTEGRATE)
    AccelerateRun.model_validate(ACCELERATE)


@pytest.mark.parametrize("path,value", [
    (["wake_up", "strands"], [{"ref": "a", **STRAND}]),
    (["wake_up", "strands"], [{"ref": "a", **STRAND}, {"ref": "a", **STRAND}]),
    (["clean_up"], None),
    (["open_up", "leave_separate_because"], "both cannot be true"),
    (["show_up", "receipt"], {"outcome": "success", "result": "trust me"}),
    (["show_up", "order"], []),
    (["show_up", "goal"], ""),
])
def test_integrate_refuses(path, value):
    with pytest.raises(ValidationError):
        IntegrateRun.model_validate(with_(INTEGRATE, path, value))


@pytest.mark.parametrize("path,value", [
    (["wake_up", "ancestor_milestones"], []),
    (["wake_up", "held_by"], "another thread"),
    (["show_up", "speedup_claim"], "twice as fast"),
    (["clean_up"], None),
    (["grow_up"], {"built": ["f"], "receipt": OK}),
])
def test_accelerate_refuses(path, value):
    base = ACCELERATE
    if path == ["grow_up"]:
        base = with_(ACCELERATE, ["clean_up", "instrument_qualified"], False)
    with pytest.raises(ValidationError):
        AccelerateRun.model_validate(with_(base, path, value))


def test_hold_is_a_complete_run():
    held = {"wake_up": {**ACCELERATE["wake_up"], "held_by": "another thread"},
            "open_up": {"decision": "hold", "resume_when": "their receipt", "receipt": OK},
            "show_up": {"outcome": "held", "continuation": "wait", "receipt": OK}}
    AccelerateRun.model_validate(held)


def test_growth_needs_a_capacity_and_another_checker():
    capacity = {"name": "n", "line": "unplaced", "who": "me", "before": "b", "now": "n"}
    assert not Grow(built=("f",), receipt=OK).is_growth
    assert not Grow(built=("f",), receipt={**OK, "checked_by": "me"}, capacity=capacity).is_growth
    assert Grow(built=("f",), receipt={**OK, "checked_by": "you"}, capacity=capacity).is_growth
