import copy
import json
from pathlib import Path

import pytest
from pydantic import ValidationError

from app.contracts.practice_moves import (AccelerateRun, Grow, HeroBlockRun, ImplementationRun, IntegrateRun, UpstreamAdjustmentRun,
                                          read_back)

OK = {"outcome": "success", "result": "done", "refs": ["r"]}
STRAND = {"revision": "1", "purpose": "p", "acceptance": "a"}
INTEGRATE = {
    "wake_up": {"parent_quest": "q", "milestone": "m", "center": "c", "drift_or_value": "d",
                "strands": [{"ref": "a", **STRAND}, {"ref": "b", **STRAND}], "receipt": OK},
    "open_up": {"relationship": "share one gate", "receipt": OK},
    "clean_up": {"preserved": ["both acceptances"], "receipt": OK},
    "show_up": {"level": "composed", "contribution": "x", "made": ["the shared gate: a.ts"], "order": ["a: unblocks b"], "goal": "g",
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
    (["show_up", "made"], ["f"]),
    (["show_up", "outcome"], "success"),
    (["grow_up"], {"built": ["f"], "receipt": OK}),
])
def test_accelerate_refuses(path, value):
    base = ACCELERATE
    if path == ["show_up", "made"]:
        base = with_(ACCELERATE, ["clean_up", "instrument_qualified"], False)
    with pytest.raises(ValidationError):
        AccelerateRun.model_validate(with_(base, path, value))


def test_hold_is_a_complete_run():
    held = {"wake_up": {**ACCELERATE["wake_up"], "held_by": "another thread"},
            "open_up": {"decision": "hold", "resume_when": "their receipt", "receipt": OK},
            "show_up": {"outcome": "held", "continuation": "wait", "receipt": OK}}
    AccelerateRun.model_validate(held)


CAPACITY = {"name": "n", "line": "unplaced", "who": "me", "before": "b", "now": "n"}


def test_growth_is_a_capacity_with_no_build_and_another_checker():
    assert not Grow(receipt=OK, capacity=CAPACITY).is_growth
    assert not Grow(receipt={**OK, "checked_by": "me"}, capacity=CAPACITY).is_growth
    assert Grow(receipt={**OK, "checked_by": "you"}, capacity=CAPACITY).is_growth


@pytest.mark.parametrize("grow", [{"receipt": OK}, {"receipt": OK, "built": ["f"]}, {"receipt": OK, "built": ["f"], "capacity": CAPACITY}])
def test_a_new_grow_up_takes_no_build_and_needs_a_capacity(grow):
    with pytest.raises(ValidationError):
        Grow.model_validate(grow)


def test_runs_written_before_the_ruling_read_back_unchanged():
    """The builds and the delivery sat on grow_up. The stored words stay; only reading takes that shape."""
    old_grow = {"built": ["three tickets, one for each fix at source"], "receipt": OK}
    old = [(AccelerateRun, with_(with_(ACCELERATE, ["grow_up"], old_grow), ["show_up", "outcome"], "success")),
           (IntegrateRun, with_(with_(INTEGRATE, ["grow_up"], old_grow), ["show_up", "made"], [])),
           (UpstreamAdjustmentRun, with_(UPSTREAM, ["grow_up"], old_grow)),
           (HeroBlockRun, with_(with_(HERO, ["grow_up"], {"delivered_at": "record:weapon-bench-acceptance-001", "receipt": OK}),
                                ["show_up", "delivered_at"], None))]
    for model, data in old:
        with pytest.raises(ValidationError):
            model.model_validate(data)
        run = read_back(model, data)
        grow = run.model_dump(mode="json")["grow_up"]
        assert {k: grow[k] for k in data["grow_up"] if k != "receipt"} == {k: v for k, v in data["grow_up"].items() if k != "receipt"}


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
    "show_up": {"support_delivered": "weapon-bench-acceptance-001 posted to the council store",
                "delivered_at": "record:weapon-bench-acceptance-001",
                "observed_effect": "untested", "pending_until": "the next worker measures a body against the sheet",
                "remaining": ["no hold reference for guandao, fan, axe or hammer"], "receipt": OK},
}
HERO_SPACE = {**HERO, "open_up": {"choice": "make-deliberate-space", "space_because": "they need nothing", "receipt": OK},
              "show_up": {"support_delivered": "space made", "observed_effect": "untested", "receipt": OK}}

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
    (HERO, ["show_up", "delivered_at"], None),
    (HERO, ["show_up", "delivered_at"], ""),
    (HERO, ["grow_up"], {"delivered_at": "record:weapon-bench-acceptance-001", "receipt": OK}),
    (HERO_SPACE, ["show_up", "delivered_at"], "record:weapon-bench-acceptance-001"),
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
    (UPSTREAM, ["grow_up"], {"built": ["three tickets"], "receipt": OK}),
    (ALL_HELD, ["show_up", "nothing_new"], None),
])
def test_upstream_adjustment_refuses(base, path, value):
    with pytest.raises(ValidationError):
        UpstreamAdjustmentRun.model_validate(with_(base, path, value))


# Implementation: the same cases run in src/lib/work/__tests__/implementation-run.test.ts.
RUNS = json.loads((Path(__file__).parent / "fixtures" / "implementation_runs.json").read_text())


def built_from(case):
    run = copy.deepcopy(RUNS["base"])
    for path, value in case["set"]:
        at = run
        for key in path[:-1]:
            at = at[key]
        if value == "__drop__":
            del at[path[-1]]
        else:
            at[path[-1]] = copy.deepcopy(value)
    return run


@pytest.mark.parametrize("case", RUNS["cases"], ids=lambda c: c["name"])
def test_implementation_run(case):
    data = built_from(case)
    if case["refused"] is None:
        run = ImplementationRun.model_validate(data)
        assert ImplementationRun.model_validate_json(run.model_dump_json()) == run
    else:
        with pytest.raises(ValidationError, match=case["refused"]):
            ImplementationRun.model_validate(data)


def test_what_each_move_makes_is_the_one_list():
    outputs = {o["move"]: o for o in json.loads((Path(__file__).parents[3] / "schemas" / "moves" / "move-outputs.json").read_text())["outputs"]}
    assert list(outputs) == ["wakeUp", "openUp", "cleanUp", "growUp", "showUp"]
    assert outputs["growUp"]["makes"] == "a capability"
    assert [m for m, o in outputs.items() if "builds" in o["fields"]] == ["showUp"]
    assert ImplementationRun.model_fields["parent_move"].annotation.__args__ == ("showUp",)
