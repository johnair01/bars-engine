"""The Skill Librarian's capacity intake (CapacityIntakeRun).

The first run is the real one: the request on ticket cmydtjy6g08ug34gpbe8y0fl0, read-the-latest-version-before-writing,
as the Skill Librarian ran it on 2027-01-02. The junk runs are made up on purpose and must not reach the tree.
"""
import copy

import pytest
from pydantic import ValidationError

from app.contracts.practice_moves import CapacityIntakeRun

OK = {"outcome": "success", "result": "done", "refs": ["r"]}
TREE = "19673139fa3c"


def junk_tests(**failed):
    names = ("has-a-case", "checked-by-another", "not-a-build-excuse", "carries-no-rank", "not-a-tool-or-procedure")
    return [{"test": n, "passed": n not in failed, "evidence": failed.get(n, "checked")} for n in names]


# The real request. Tiller read GUIDE.md at fc5b2505, the rig thread wrote 87a3e7b8 in between, and the read just
# before the write caught it: 8e55e888 keeps the rig thread's round 2 sections. The Skill Librarian checked that in
# the kit history and the file. The apprenticeship contract already names the ability (Reconciliation, not yet placed).
READ_BEFORE_WRITE = {
    "wake_up": {
        "request": {
            "id": "ticket:cmydtjy6g08ug34gpbe8y0fl0",
            "capacity": "read a file's latest version before writing over it",
            "asked_by": "Tiller",
            "cases": [{
                "ref": "kit:character-studio/walking-bodies/GUIDE.md@8e55e888",
                "happened": "Tiller went to write from a read at fc5b2505; a read just before the write showed 87a3e7b8 "
                            "by claude/gc01-rig-thread, and Tiller carried its round 2 sections into 8e55e888",
                "doer": "Tiller",
                "checked_by": "Skill Librarian",
            }],
        },
        "tree_sha": TREE,
        "library_read": ["record:skill-library-librarian-request-game-contract-001", "record:foundry-apprenticeship-contract-001"],
        "receipt": OK,
    },
    "open_up": {
        "words": ["reconcile", "version", "overwrite", "latest", "sha"],
        "matches": [
            {"node": "Reconciliation", "where": "not-yet-placed", "fit": "same",
             "why": "the apprenticeship contract's first fixture asks a worker to pick the current record over a "
                    "superseded one; carrying a newer version over before writing is that ability"},
            {"node": "stewardship", "where": "line", "fit": "near",
             "why": "the line holds the board's write tools, which is where the writing happens"},
        ],
        "receipt": OK,
    },
    "clean_up": {"tests": junk_tests(), "receipt": OK},
    "show_up": {
        "verdict": "fold",
        "into": "Reconciliation",
        "reason": "The tree's draft list already names this ability as Reconciliation. The GUIDE.md case becomes its "
                  "first evidence and Reconciliation moves to unplaced under its own name; no new capacity is made.",
        "receipt": {"outcome": "success", "result": "folded", "refs": ["ticket:cmydtjy6g08ug34gpbe8y0fl0"]},
    },
}

# Junk: a rank, asked for so a build can be logged as growth. No one checked it.
JUNK_RANK = {
    "wake_up": {
        "request": {
            "id": "test:junk-rank",
            "capacity": "Blender mastery level 3",
            "asked_by": "a test",
            "cases": [{"ref": "test:hair-build", "happened": "built the hair cards", "doer": "a test"}],
        },
        "tree_sha": TREE,
        "library_read": ["record:skill-library-librarian-request-game-contract-001"],
        "receipt": OK,
    },
    "open_up": {"words": ["blender", "mastery"], "receipt": OK},
    "clean_up": {
        "tests": junk_tests(**{
            "checked-by-another": "the doer is the only witness",
            "not-a-build-excuse": "asked so the hair build can be logged as Grow Up",
            "carries-no-rank": "'level 3' is a rank (capacity-tree-clean-up-001 rule 1)",
            "not-a-tool-or-procedure": "Blender is one tool",
        }),
        "receipt": OK,
    },
    "show_up": {"verdict": "decline", "reason": "The tree keeps no levels, and a build is not growth by being named.",
                "receipt": OK},
}


def with_(base, path, value):
    out = copy.deepcopy(base)
    at = out
    for key in path[:-1]:
        at = at[key]
    at[path[-1]] = value
    return out


def test_the_real_request_folds_into_reconciliation():
    run = CapacityIntakeRun.model_validate(READ_BEFORE_WRITE)
    assert run.verdict == "fold" and run.show_up.into == "Reconciliation"
    assert run.grow_up is None


def test_a_junk_request_is_declined():
    assert CapacityIntakeRun.model_validate(JUNK_RANK).verdict == "decline"


def test_junk_cannot_be_admitted():
    with pytest.raises(ValidationError, match="add up to 'decline'"):
        CapacityIntakeRun.model_validate(with_(JUNK_RANK, ["show_up", "verdict"], "admit"))


@pytest.mark.parametrize("run, verdict, into", [
    # No case: back to the asker.
    (with_(with_(READ_BEFORE_WRITE, ["wake_up", "request", "cases"], []), ["clean_up", "tests"],
           junk_tests(**{"has-a-case": "none given", "checked-by-another": "no case to check"})), "return", None),
    # A case nobody else checked: back to the asker for a witness.
    (with_(with_(with_(READ_BEFORE_WRITE, ["wake_up", "request", "cases", 0, "checked_by"], None),
                 ["open_up", "matches"], []), ["clean_up", "tests"], junk_tests(**{"checked-by-another": "only Tiller"})),
     "return", None),
    # A procedure that copies nothing: to the library under one line.
    (with_(with_(READ_BEFORE_WRITE, ["open_up", "matches"], []), ["clean_up", "tests"],
           junk_tests(**{"not-a-tool-or-procedure": "a write procedure"})), "library", "stewardship"),
    # A checked capacity that copies nothing: admitted under unplaced.
    (with_(READ_BEFORE_WRITE, ["open_up", "matches"], []), "admit", None),
])
def test_each_verdict_has_one_road(run, verdict, into):
    run = with_(with_(run, ["show_up", "verdict"], verdict), ["show_up", "into"], into)
    assert CapacityIntakeRun.model_validate(run).verdict == verdict


def test_three_cases_go_to_the_term_pass():
    case = READ_BEFORE_WRITE["wake_up"]["request"]["cases"][0]
    run = with_(with_(READ_BEFORE_WRITE, ["open_up", "matches"], []), ["wake_up", "request", "cases"], [case] * 3)
    with pytest.raises(ValidationError, match="add up to 'term-pass'"):
        CapacityIntakeRun.model_validate(with_(with_(run, ["show_up", "verdict"], "admit"), ["show_up", "into"], None))
    ok = with_(with_(run, ["show_up", "verdict"], "term-pass"), ["show_up", "into"], None)
    assert CapacityIntakeRun.model_validate(ok).verdict == "term-pass"


@pytest.mark.parametrize("path, value, message", [
    (["show_up", "into"], "stewardship", "names the node it copies"),
    (["clean_up", "tests"], junk_tests()[:4], "each of the five tests once"),
    (["clean_up", "tests"], junk_tests(**{"has-a-case": "claimed none"}), "exactly when the request carries a case"),
    (["wake_up", "request", "cases", 0, "checked_by"], "Tiller", "checked by someone other than its doer"),
    (["open_up", "words"], [], "at least 1"),
])
def test_refused_shapes(path, value, message):
    with pytest.raises(ValidationError, match=message):
        CapacityIntakeRun.model_validate(with_(READ_BEFORE_WRITE, path, value))


def test_library_needs_a_real_line():
    run = with_(with_(READ_BEFORE_WRITE, ["open_up", "matches"], []), ["clean_up", "tests"],
                junk_tests(**{"not-a-tool-or-procedure": "a write procedure"}))
    run = with_(with_(run, ["show_up", "verdict"], "library"), ["show_up", "into"], "writing")
    with pytest.raises(ValidationError, match="the one line"):
        CapacityIntakeRun.model_validate(run)
