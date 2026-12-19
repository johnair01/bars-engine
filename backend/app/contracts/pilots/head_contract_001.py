"""Character pilot. Numbers read 2026-12-18 from council/tools/head_contract/CONTRACT.md (rules 2-4, repair 2026-12-12, scan limits)."""
from ..contract import DesignContract
from ..provenance import SourceRef
from ..rules import DimensionRule, RigRule, SilhouetteRule

# CONTRACT.md's socket plane is a horizontal plane computed per body (4 mm under the new head's under-chin, at most 8 mm under
# the collar top). It is not a node in any GLB, so it stays a dimension rule ("seat" socket_* bounds). The rig rule binds to
# the joint the head is welded to: the neck-twist joint under the head joint, found by name in the body's skin.
# One contract per rig family, since the box reads one skeleton name and one socket name per RigRule.
# Joint names read 2026-12-19 from the body GLBs: UAL bodies (sect-man-a, sect-woman-b, sect-woman-c) start the skin at BoneRoot
# and hold Head, NeckTwist01; the MPFB body (C_mpfb_cultivation) starts at Root and holds head, neck_01.
RIG_FAMILIES = {
    "ual": ("head-contract-001", "BoneRoot", "NeckTwist01"),
    "mpfb": ("head-contract-001-mpfb", "Root", "neck_01"),
}


def _head_contract(contract_id: str, skeleton: str, head_socket: str) -> DesignContract:
    return DesignContract(
    contract_id=contract_id,
    version=1,
    entity_kind="character",
    surfaces=("web-3d",),
    sources=(SourceRef(record_id="council/tools/head_contract/CONTRACT.md"),),
    rules=(
        # V_DEPTH 6 cm, R_NECK 7.5 cm, COVER 4 mm, INSET 0.8 mm, BAND 1 cm, HUG_OUT 0.5 mm, SINK 1.5 mm, RIM_BELOW 8 mm, PIN_LO 4 mm
        DimensionRule(key="seat", units="mm", bounds={
            "v_depth": (60, 60), "r_neck": (75, 75), "cover": (4, 4), "inset": (0.8, 0.8), "band": (10, 10),
            "hug_out": (0.5, 0.5), "sink": (1.5, 1.5), "rim_below": (8, 8), "pin_lo": (4, 4),
            # socket plane: 4 mm under the new head's under-chin, at most 8 mm under the body's collar top
            "socket_under_chin": (4, 4), "socket_under_collar": (0, 8),
        }),
        # neck_scan.py limits: outermost radius within 1.5 mm; a pixel differs past dE 12; spot of 12 px or line of 15 px fails
        DimensionRule(key="scan", units="mm", bounds={"radius_error": (0, 1.5)}),
        DimensionRule(key="scan-px", units="px", bounds={"spot": (0, 11), "line": (0, 14)}),
        RigRule(key="seat", skeleton=skeleton, head_socket=head_socket),
        # the faults the 2026-12-10 audit and 12-08 board rejected: each is a negative fixture the models must hold
        SilhouetteRule(key="neck", negative_traits=(
            "ring line round the neck", "head sunk in the collar", "spikes at the back collar",
            "FLAME face", "hair drift from the sheet",
        )),
    ),
)


HEAD_CONTRACT_001 = _head_contract(*RIG_FAMILIES["ual"])
HEAD_CONTRACT_001_MPFB = _head_contract(*RIG_FAMILIES["mpfb"])
