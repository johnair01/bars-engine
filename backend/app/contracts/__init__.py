"""Design contracts: strict, versioned, deterministic. See docs/design-contracts.md."""
from .contract import Conflict, DesignContract, EffectiveContract, SurfaceBinding, resolve
from .findings import Finding
from .provenance import AUTHOR_PRINCIPALS, ContractRef, ImageRef, SourceRef
from .rules import BudgetRule, DimensionRule, MaterialRule, PaletteRule, RigRule, SilhouetteRule, Swatch
from .stages import StageLog

__all__ = [
    "AUTHOR_PRINCIPALS", "BudgetRule", "Conflict", "ContractRef", "DesignContract", "DimensionRule",
    "EffectiveContract", "Finding", "ImageRef", "MaterialRule", "PaletteRule", "RigRule", "SilhouetteRule",
    "SourceRef", "StageLog", "SurfaceBinding", "Swatch", "resolve",
]
