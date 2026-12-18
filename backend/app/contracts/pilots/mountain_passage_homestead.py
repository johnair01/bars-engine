"""Environment pilot. Numbers read 2026-12-18 from /live/mountain-passage-homestead-001/homestead.js
(sha d90d94f9799e5ea9b5e982934213f704daf99ac1fe71982528bd87a0f17f1756): the greybox is the spatial authority, the dress only sits on it.
"""
from ..contract import DesignContract
from ..provenance import SourceRef
from ..rules import DimensionRule, PaletteRule, Swatch

MOUNTAIN_PASSAGE_HOMESTEAD = DesignContract(
    contract_id="mountain-passage-homestead-001",
    version=1,
    entity_kind="environment",
    surfaces=("web-3d",),
    sources=(
        SourceRef(record_id="live:mountain-passage-homestead-001/homestead.js", sha256="d90d94f9799e5ea9b5e982934213f704daf99ac1fe71982528bd87a0f17f1756"),
        SourceRef(record_id="homestead-farm-contract-001"),
    ),
    rules=(
        # maps.homestead.size = [76, 72]; entry [38, 4]; farm 30 x 32; hearth court 10 x 10 (features table)
        DimensionRule(key="plot", units="m", bounds={
            "width": (76, 76), "depth": (72, 72), "entry_x": (38, 38), "entry_z": (4, 4),
            "farm_width": (30, 30), "farm_depth": (32, 32), "hearth_court": (10, 10),
        }),
        # soil slots: 30 columns x 24 rows at 1 m by 1.3 m pitch from (4.5, 6.7); player figure stands 1.7 m (stand(gltf, 1.7))
        DimensionRule(key="slots", units="m", bounds={
            "columns": (30, 30), "rows": (24, 24), "pitch_x": (1.0, 1.0), "pitch_z": (1.3, 1.3), "player_height": (1.7, 1.7),
        }),
        # greybox colours as drawn by box(): ground, farm/garden floors, paths, solids. Authority is the page, not taste.
        PaletteRule(key="greybox", delta_e_max=6, swatches=(
            Swatch(name="ground", role="ground", hex="#8a9190"),
            Swatch(name="floor", role="floor", hex="#aeb8b2"),
            Swatch(name="path", role="path", hex="#d9d9d4"),
            Swatch(name="solid", role="solid", hex="#777d80"),
            Swatch(name="spot-home", role="socket", hex="#d5a653"),
            Swatch(name="spot-room", role="socket", hex="#7396a6"),
        )),
    ),
)
