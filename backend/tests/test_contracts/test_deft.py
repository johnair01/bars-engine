"""DeftOption pre-flight (growup-deft-preflight-01): the four gates and the two schemas in Pydantic v2."""
import pytest
from pydantic import ValidationError

from app.contracts import DeftOption, ValueDelta, deft_preflight
from app.contracts.look import DEFT_GATES

DELTA = {
    "direction": "increase_satisfaction",
    "emotion": "relief",
    "precedentAwardId": "records/award-release-001",
    "expectedEffect": "Madi receives the release card with the bills shown.",
}

RUBBER = {
    "kind": "questions", "look": True, "lane": "freebuff",
    "q": "Madi release text card", "lookTitle": "Madi's release and the $260 bills on one card",
    "still": "https://bars-engine.vercel.app/board/stills/578a353d8ae1c96b.jpg",
    "options": [
        {"v": "A", "label": "A. Card reads right (recommended)", "c": "Nothing moves."},
        {"v": "note", "label": "B. Steer it (note)", "c": "Your note changes the text or the amounts."},
    ],
    "recommended": "A",
}

DEFT_CARD = {
    **RUBBER,
    "options": [
        {"v": "A", "label": "Send the card as drafted", "c": "The draft goes out as shown.",
         "mutation": "Mark the drafted release card ready and send it to Madi unchanged.", "valueDelta": DELTA},
        {"v": "B", "label": "Show only the phone bill", "c": "The U-Haul and overdraft lines drop off.",
         "mutation": "Remove the U-Haul and overdraft lines from the card before sending.",
         "valueDelta": {"direction": "decrease_dissatisfaction", "emotion": "unease",
                        "expectedEffect": "The card no longer exposes lines Madi did not ask to see."}},
        {"v": "C", "label": "Put the bills on their own card", "c": "Release text and bills split.",
         "mutation": "Split the release text and the $260 bills into two linked cards.",
         "valueDelta": {"direction": "increase_satisfaction", "emotion": "clarity",
                        "expectedEffect": "Wendell reads the release text apart from the money lines."}},
        {"v": "D", "label": "Hold the send for his rewrite", "c": "No release goes out.",
         "mutation": "Keep the draft unsent and flag it for Wendell to rewrite the release text.",
         "valueDelta": {"direction": "decrease_dissatisfaction", "emotion": "control",
                        "expectedEffect": "No draft written by an agent reaches Madi before Wendell edits it."}},
    ],
}


def test_value_delta_validates_both_directions_and_required_fields():
    assert ValueDelta.model_validate(DELTA).direction == "increase_satisfaction"
    assert ValueDelta.model_validate({**DELTA, "direction": "decrease_dissatisfaction"}).direction == "decrease_dissatisfaction"
    for bad in ({**DELTA, "direction": "sideways"}, {**DELTA, "emotion": ""}, {**DELTA, "expectedEffect": ""},
                {**DELTA, "precedentAwardId": "records/ticket-1"}):
        with pytest.raises(ValidationError):
            ValueDelta.model_validate(bad)


def test_deft_option_validates_and_rejects_missing_mutation_or_value_delta():
    opt = {"v": "A", "label": "Merge the doors", "mutation": "Merge the four-door stack into main.", "valueDelta": DELTA}
    m = DeftOption.model_validate(opt)
    assert m.mutation == "Merge the four-door stack into main."
    assert m.valueDelta.direction == "increase_satisfaction"
    with pytest.raises(ValidationError):
        DeftOption.model_validate({**opt, "mutation": ""})
    with pytest.raises(ValidationError):
        DeftOption.model_validate({"v": "A", "label": "No delta", "mutation": "Merge the four-door stack into main."})


def test_rubber_stamp_card_is_rejected_with_a_delta_note_naming_the_failed_gates():
    pre = deft_preflight("ff-madi-card-look-1", RUBBER)
    assert not pre.ok
    assert pre.gates["artifact_inline"] is True
    assert pre.gates["distinct_options"] is False
    assert pre.gates["consequence_clarity"] is False
    assert pre.gates["value_vector_check"] is False
    assert [f.gate for f in pre.failures] == ["distinct_options", "consequence_clarity", "value_vector_check"]
    assert pre.delta_note.startswith("delta_note: ff-madi-card-look-1 bounced to lane freebuff")
    for gate in ("distinct_options", "consequence_clarity", "value_vector_check"):
        assert gate in pre.delta_note


def test_prose_only_card_fails_artifact_inline():
    row = {**DEFT_CARD, "still": "", "href": "https://example.com/writeup"}
    pre = deft_preflight("prose-only-look-1", row)
    assert not pre.ok
    assert [f.gate for f in pre.failures] == ["artifact_inline"]
    assert "artifact_inline" in pre.delta_note


@pytest.mark.parametrize("mutation", ["Nothing waits on it.", "Close ticket-abcd as closed and merge the stack."])
def test_no_op_or_dead_ref_mutation_fails_consequence_clarity(mutation):
    row = {**DEFT_CARD, "options": [{**DEFT_CARD["options"][0], "mutation": mutation}, *DEFT_CARD["options"][1:]]}
    pre = deft_preflight("bad-mutation-look-1", row)
    assert not pre.ok
    assert pre.gates["consequence_clarity"] is False
    assert "consequence_clarity" in pre.delta_note


def test_four_option_deft_replacement_passes_all_four_gates():
    pre = deft_preflight("ff-madi-card-look-3", DEFT_CARD)
    assert pre.ok
    assert pre.delta_note == ""
    assert len(pre.options) == 4
    assert pre.gates == {g: True for g in DEFT_GATES}
