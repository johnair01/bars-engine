import json
import subprocess
import sys

import pytest
from pydantic import ValidationError

from app.contracts import (BudgetRule, ContractRef, DesignContract, DimensionRule, ImageRef, PaletteRule, SilhouetteRule,
                           StageLog, SurfaceBinding, Swatch, resolve)
from app.contracts.pilots import HEAD_CONTRACT_001, HEAD_CONTRACT_001_MPFB, MOUNTAIN_PASSAGE_HOMESTEAD, PILOTS
from app.contracts.schema import DIR, MODELS, render
from app.contracts.stages import EventAdapter

SHA = "a" * 64


@pytest.mark.parametrize("c", list(PILOTS.values()), ids=list(PILOTS))
def test_pilot_resolves_clean_and_round_trips(c):
    eff = resolve(c, PILOTS)
    assert eff.ok and eff.chain == (c.contract_id,)
    assert DesignContract.model_validate_json(c.model_dump_json()) == c


def test_pilot_numbers_come_from_pages():
    hp = {r.key: r for r in MOUNTAIN_PASSAGE_HOMESTEAD.rules}
    assert hp["plot"].bounds["width"] == (76, 76) and hp["slots"].bounds["player_height"] == (1.7, 1.7)
    seat = next(r for r in HEAD_CONTRACT_001.rules if r.key == "seat" and r.kind == "dimension")
    assert seat.bounds["v_depth"] == (60, 60) and seat.bounds["socket_under_collar"] == (0, 8)


def test_head_contract_rig_names_are_real_joints():
    """The box finds names, not planes: BoneRoot/NeckTwist01 on UAL bodies, Root/neck_01 on the MPFB body."""
    rig = lambda c: next(r for r in c.rules if r.kind == "rig")
    assert (rig(HEAD_CONTRACT_001).skeleton, rig(HEAD_CONTRACT_001).head_socket) == ("BoneRoot", "NeckTwist01")
    assert (rig(HEAD_CONTRACT_001_MPFB).skeleton, rig(HEAD_CONTRACT_001_MPFB).head_socket) == ("Root", "neck_01")
    assert HEAD_CONTRACT_001_MPFB.contract_id in PILOTS
    # the socket plane stays a dimension rule
    assert any(r.kind == "dimension" and "socket_under_chin" in r.bounds for r in HEAD_CONTRACT_001.rules)


def test_resolve_is_deterministic():
    kid = _child(MOUNTAIN_PASSAGE_HOMESTEAD, extra_hex="#ff00ff")
    reg = {**PILOTS, kid.contract_id: kid}
    a, b = resolve(kid, reg), resolve(kid, reg)
    assert a.model_dump_json() == b.model_dump_json()
    assert a.sha256 == kid.sha256


def _child(parent, *, extra_hex=None, delta=None, uses_pin=True):
    pal = next(r for r in parent.rules if r.kind == "palette")
    sw = list(pal.swatches) + ([Swatch(name="new", role="x", hex=extra_hex)] if extra_hex else [])
    rule = PaletteRule(key=pal.key, swatches=tuple(sw), delta_e_max=delta or pal.delta_e_max)
    return DesignContract(contract_id=parent.contract_id + "-child", version=1, entity_kind=parent.entity_kind, surfaces=("sprite-2d",),
                          inherits=(parent.ref() if uses_pin else ContractRef(contract_id=parent.contract_id, version=1),), rules=(rule,))


def test_tightening_is_allowed():
    kid = _child(MOUNTAIN_PASSAGE_HOMESTEAD, delta=3)
    eff = resolve(kid, PILOTS)
    assert eff.ok
    assert next(r for r in eff.rules if r.kind == "palette").delta_e_max == 3
    assert any(r.kind == "dimension" for r in eff.rules)  # parent rules still inherited


def test_loosening_is_a_conflict_and_parent_stays():
    kid = _child(MOUNTAIN_PASSAGE_HOMESTEAD, extra_hex="#ff00ff", delta=20)
    eff = resolve(kid, PILOTS)
    assert len(eff.conflicts) == 1
    reasons = " ".join(eff.conflicts[0].reasons)
    assert "palette swatch not in parent: new" in reasons and "delta_e_max 20" in reasons
    assert next(r for r in eff.rules if r.kind == "palette").delta_e_max == 6  # parent kept


def test_budget_and_dimension_loosening():
    p = DesignContract(contract_id="p", version=1, entity_kind="object", surfaces=("web-3d",), rules=(
        BudgetRule(surface="patreon-phone", triangles_max=50000), DimensionRule(units="m", bounds={"h": (1, 2)})))
    c = DesignContract(contract_id="c", version=1, entity_kind="object", surfaces=("web-3d",), inherits=(ContractRef(contract_id="p", version=1),), rules=(
        BudgetRule(surface="patreon-phone", triangles_max=60000), DimensionRule(units="mm", bounds={"h": (1, 2)})))
    eff = resolve(c, {"p": p, "c": c})
    assert {x.rule for x in eff.conflicts} == {"budget:main", "dimension:main"}


def test_stale_pin_missing_parent_and_cycle_are_findings():
    kid = _child(MOUNTAIN_PASSAGE_HOMESTEAD)
    bad = kid.model_copy(update={"inherits": (ContractRef(contract_id=MOUNTAIN_PASSAGE_HOMESTEAD.contract_id, version=1, sha256=SHA),)})
    assert "stale pin" in resolve(bad, PILOTS).findings[0].reason
    assert "not in the registry" in resolve(kid, {}).findings[0].reason
    a = DesignContract(contract_id="a", version=1, entity_kind="object", surfaces=("web-3d",), inherits=(ContractRef(contract_id="b", version=1),), rules=(DimensionRule(units="m", bounds={"x": (0, 1)}),))
    b = a.model_copy(update={"contract_id": "b", "inherits": (ContractRef(contract_id="a", version=1),)})
    assert "cycle" in resolve(a, {"a": a, "b": b}).findings[0].reason


def test_extra_fields_and_duplicates_rejected():
    with pytest.raises(ValidationError):
        PaletteRule(swatches=(Swatch(name="a", role="r", hex="#000000"),), delta_e_max=5, mood="warm")
    with pytest.raises(ValidationError):
        DesignContract(contract_id="x", version=1, entity_kind="object", surfaces=("web-3d",), rules=(
            DimensionRule(units="m", bounds={"a": (0, 1)}), DimensionRule(units="m", bounds={"a": (0, 2)})))
    with pytest.raises(ValidationError):
        PaletteRule(swatches=(Swatch(name="a", role="r", hex="#000000"),), delta_e_max=5, forbidden_hex=("#000000",))
    with pytest.raises(ValidationError):
        SurfaceBinding(entity="e", surface="web-3d", contract_ref=ContractRef(contract_id="a", version=1), derived_from=ContractRef(contract_id="a", version=1))


def test_a_model_cannot_approve_a_picture():
    with pytest.raises(ValidationError):
        ImageRef(picture_id="p", authority="approved", approved_by="claude")
    assert ImageRef(picture_id="p", authority="approved", approved_by="wendell").authority == "approved"
    # prior rejections stay representable as negative references
    assert ImageRef(picture_id="flame-face-12-08", authority="rejected").authority == "rejected"


def _ev(stage, **kw):
    base = {"stage": stage, "contract_id": "c", "contract_sha": SHA}
    return EventAdapter.validate_python({**base, **kw})


def _full():
    out = "b" * 64
    return [_ev("brief"), _ev("generate_preflight", refs_retrieved=True, constraints_conflict_free=True, views_typed=True),
            _ev("generated", provider="tripo", model="v3", seed=7, output_sha256=out), _ev("assembled", output_sha256=out),
            _ev("verified", output_sha256=out, passed=True, measured={"radius_error": 0.8}), _ev("author_approved", approved_by="wendell", output_sha256=out)]


def test_stage_log_accepts_full_run_and_prefixes():
    ev = _full()
    for n in range(1, 7):
        StageLog(events=tuple(ev[:n]))


def test_stage_log_rejects_skips_and_mixed_contracts():
    ev = _full()
    with pytest.raises(ValidationError, match="needs 'generate_preflight'"):
        StageLog(events=(ev[0], ev[2]))
    with pytest.raises(ValidationError, match="different contract"):
        StageLog(events=(ev[0], _ev("generate_preflight", contract_sha="c" * 64, refs_retrieved=True, constraints_conflict_free=True, views_typed=True)))
    with pytest.raises(ValidationError):
        _ev("generate_preflight", refs_retrieved=True, constraints_conflict_free=False, views_typed=True)
    with pytest.raises(ValidationError):
        _ev("author_approved", approved_by="claude", output_sha256="b" * 64)
    bad = _full()
    bad[4] = _ev("verified", output_sha256="b" * 64, passed=False)
    with pytest.raises(ValidationError, match="failed verification"):
        StageLog(events=tuple(bad))


def test_committed_schema_matches_model_json_schema():
    for name, model in MODELS.items():
        assert (DIR / f"{name}.schema.json").read_text() == render(model), name
        json.loads((DIR / f"{name}.schema.json").read_text())
    r = subprocess.run([sys.executable, "-m", "app.contracts.schema", "--check"], capture_output=True, text=True)
    assert r.returncode == 0, r.stdout
