import json

import pytest
from pydantic import ValidationError

import bridge

FIXTURES = json.loads((bridge.SHARED / "fixtures.json").read_text())


def cases(key):
    for name, f in FIXTURES.items():
        if key == "required":
            yield from ((name, field) for field in f["required"])
        else:
            yield from ((name, field, value) for field, values in f["invalid"].items() for value in values)


@pytest.mark.parametrize("name", FIXTURES)
def test_takes_the_valid_fixture(name):
    getattr(bridge, name).model_validate(FIXTURES[name]["valid"])


@pytest.mark.parametrize("name,field", list(cases("required")))
def test_requires(name, field):
    data = {k: v for k, v in FIXTURES[name]["valid"].items() if k != field}
    with pytest.raises(ValidationError):
        getattr(bridge, name).model_validate(data)


@pytest.mark.parametrize("name,field,value", list(cases("invalid")))
def test_refuses(name, field, value):
    with pytest.raises(ValidationError):
        getattr(bridge, name).model_validate({**FIXTURES[name]["valid"], field: value})


def test_takes_all_24_cells_and_no_crossed_trigger():
    cells = [dict(gmFace=f, quadrant=q, trigger=t) for f, row in bridge.MATRIX.items() for q, t in row.items()]
    assert len(cells) == 24
    for i, cell in enumerate(cells):
        bridge.StuckSignal.model_validate(cell)
        with pytest.raises(ValidationError):
            bridge.StuckSignal.model_validate({**cell, "trigger": cells[(i + 1) % 24]["trigger"]})


@pytest.mark.parametrize("heads", [0, 1, 2, 3])
def test_rtcm_splits_at_two_heads(heads):
    receipt = dict(seed="s", coins=["heads"] * heads + ["tails"] * (3 - heads), heads=heads,
                   verdict=bridge.VERDICTS[heads], confirmed=heads >= 2)
    assert bridge.RtcmReceipt.model_validate(receipt).confirmed is (heads >= 2)
    with pytest.raises(ValidationError):
        bridge.RtcmReceipt.model_validate({**receipt, "confirmed": heads < 2})
