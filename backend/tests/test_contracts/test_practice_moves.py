import copy

import pytest
from pydantic import ValidationError

from app.contracts.practice_moves import AccelerateRun, Grow, HeroBlockRun, IntegrateRun, UpstreamAdjustmentRun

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


# The Hero Block of 2026-12-25: the weapon bench acceptance sheet, written before the next worker arrived.
HERO = {
    "wake_up": {"parent_milestone": "13-body dao bench", "handoff": "ticket:cmy34sp810s559o99077rvssd",
                "handoff_state": "offered", "recipient": "whoever takes the next weapon, body or the dao quality ticket",
                "recipient_scope": "unknown", "receipt": OK},
    "open_up": {"choice": "contribute-support", "action": "write the acceptance sheet for a body, a weapon and a cut",
                "kind": "prepare-resources-or-fixtures",
                "scope_check": "numbers only; the poses, the bench page and the hand asset stay theirs", "receipt": OK},
    "clean_up": {"expected_benefit": "the next worker starts with a finish line that can be measured",
                 "stays_recipients": ["the poses", "the bench page", "the open hand-asset faults"], "receipt": OK},
    "grow_up": {"delivered_at": "record:weapon-bench-acceptance-001", "receipt": OK},
    "show_up": {"support_delivered": "weapon-bench-acceptance-001 posted to the council store",
                "observed_effect": "untested", "pending_until": "the next worker measures a body against the sheet",
                "remaining": ["no hold reference for guandao, fan, axe or hammer"], "receipt": OK},
}
HERO_SPACE = {**HERO, "open_up": {"choice": "make-deliberate-space", "space_because": "they need nothing", "receipt": OK},
              "grow_up": None, "show_up": {"support_delivered": "space made", "observed_effect": "untested", "receipt": OK}}

# The upstream adjustment of 2026-12-25 (record hero-block-and-upstream-adjustment-callable-ruling-001).
# All four were ticketed that day; the first two share one ticket.
FOUND = [
    ("hold-lifts", "a hold lifts when the ticket it waits on closes although that ticket's change never landed",
     "whats_next gave a false all-clear twice", "every session that reads whats_next"),
    ("built-held", "a built ticket stays held until someone moves it by hand", "a hand move on 2026-12-25",
     "the worker who built it"),
    ("bench-nodes", "benches are not nodes in the graph", "732 live pages sorted by name", "any session placing a bench"),
    ("late-moves", "moves are logged after the build and read as if the thinking came first", "move order on the ticket",
     "anyone reading the move log"),
]
TICKETED = [
    ("hold-lifts", "the hold rule: wait for the change to land", "ticket:cmy37p3vp0sed9o99ixi7lt6c"),
    ("built-held", "whats_next: a held ticket whose pull request merged reads as shipped", "ticket:cmy37p3vp0sed9o99ixi7lt6c"),
    ("bench-nodes", "the graph: bench and exhibit nodes with an edge between them", "ticket:cmy38vvnm0shy9o99rc3pbbr9"),
    ("late-moves", "log_move: a move logged after its work is marked late", "ticket:cmy38vw4r0si09o99assn721z"),
]
UPSTREAM = {
    "wake_up": {"signals": [{"id": i, "signal": s, "evidence": [e], "misleads": m} for i, s, e, m in FOUND], "receipt": OK},
    "open_up": {"ranking": [{"id": i, "reason": f"misleads {m}"} for i, _, _, m in FOUND], "receipt": OK},
    "clean_up": {"searches": [{"id": i, "found": "new", "words": [i.replace("-", " ")]} for i, *_ in FOUND], "receipt": OK},
    "grow_up": {"built": ["three tickets, one for each fix at source"], "receipt": OK},
    "show_up": {"lines": [{"id": i, "fix_at_source": f, "state": "ticketed-here", "locator": t} for i, f, t in TICKETED],
                "receipt": OK},
}
HELD = {"id": "hold-lifts", "found": "ticketed", "ref": "ticket:t1"}
HELD_LINE = {"id": "hold-lifts", "fix_at_source": "the hold rule", "state": "already-ticketed", "locator": "ticket:t1"}
ALL_HELD = {"wake_up": {"signals": UPSTREAM["wake_up"]["signals"][:1], "receipt": OK},
            "open_up": {"ranking": UPSTREAM["open_up"]["ranking"][:1], "receipt": OK},
            "clean_up": {"searches": [HELD], "receipt": OK},
            "show_up": {"lines": [HELD_LINE], "nothing_new": "the one item is already ticketed", "receipt": OK}}


def test_hero_block_and_upstream_runs_validate():
    HeroBlockRun.model_validate(HERO)
    HeroBlockRun.model_validate(HERO_SPACE)
    UpstreamAdjustmentRun.model_validate(UPSTREAM)
    UpstreamAdjustmentRun.model_validate(ALL_HELD)


@pytest.mark.parametrize("base,path,value", [
    (HERO, ["wake_up", "handoff"], ""),
    (HERO, ["wake_up", "handoff_state"], "assumed"),
    (HERO, ["open_up", "kind"], "supervise"),
    (HERO, ["open_up", "kind"], None),
    (HERO, ["open_up", "space_because"], "and also space"),
    (HERO_SPACE, ["open_up", "space_because"], None),
    (HERO_SPACE, ["open_up", "action"], "something unrelated"),
    (HERO, ["clean_up", "expected_benefit"], ""),
    (HERO, ["grow_up"], None),
    (HERO, ["grow_up", "delivered_at"], ""),
    (HERO_SPACE, ["grow_up"], HERO["grow_up"]),
    (HERO, ["show_up", "observed_effect"], "pending"),
    (HERO, ["show_up", "observed_effect"], "pass"),
    (HERO_SPACE, ["show_up", "observed_effect"], "fail"),
])
def test_hero_block_refuses(base, path, value):
    with pytest.raises(ValidationError):
        HeroBlockRun.model_validate(with_(base, path, value))


@pytest.mark.parametrize("base,path,value", [
    (UPSTREAM, ["wake_up", "signals"], []),
    (UPSTREAM, ["wake_up", "signals", 0, "signal"], ""),
    (UPSTREAM, ["wake_up", "signals", 0, "evidence"], []),
    (UPSTREAM, ["wake_up", "signals", 0, "misleads"], ""),
    (UPSTREAM, ["show_up", "lines", 0, "fix_at_source"], ""),
    (UPSTREAM, ["clean_up", "searches", 0, "words"], []),
    (UPSTREAM, ["clean_up", "searches", 0], {"id": "hold-lifts", "found": "ticketed"}),
    (UPSTREAM, ["clean_up", "searches"], UPSTREAM["clean_up"]["searches"][:3]),
    (UPSTREAM, ["open_up", "ranking"], UPSTREAM["open_up"]["ranking"][:3]),
    (UPSTREAM, ["open_up", "ranking", 1, "id"], "hold-lifts"),
    (UPSTREAM, ["open_up", "ranking", 0, "reason"], ""),
    (UPSTREAM, ["show_up", "lines", 0, "locator"], None),
    (UPSTREAM, ["show_up", "lines", 1], {"id": "built-held", "fix_at_source": "f", "state": "left", "locator": "later"}),
    (UPSTREAM, ["show_up", "lines", 1], {"id": "built-held", "fix_at_source": "f", "state": "already-ticketed", "locator": "t"}),
    (ALL_HELD, ["show_up", "lines", 0], {"id": "hold-lifts", "fix_at_source": "f", "state": "ticketed-here", "locator": "t"}),
    (UPSTREAM, ["show_up", "lines", 0], HELD_LINE),
    (UPSTREAM, ["grow_up"], None),
    (ALL_HELD, ["show_up", "nothing_new"], None),
])
def test_upstream_adjustment_refuses(base, path, value):
    with pytest.raises(ValidationError):
        UpstreamAdjustmentRun.model_validate(with_(base, path, value))
