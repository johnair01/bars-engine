"""Design contracts: strict, versioned, deterministic. See docs/design-contracts.md."""
from .contract import Conflict, DesignContract, EffectiveContract, SurfaceBinding, resolve
from .findings import Finding
from .look import Answer, DeftOption, DeftPreflight, Look, MoveInput, ValueDelta, answer_doc, deft_preflight
from .provenance import AUTHOR_PRINCIPALS, ContractRef, ImageRef, SourceRef
from .rules import BudgetRule, DimensionRule, MaterialRule, PaletteRule, RigRule, SilhouetteRule, Swatch
from .stages import StageLog

__all__ = [
    "Answer", "Look", "MoveInput", "answer_doc", "AUTHOR_PRINCIPALS", "BudgetRule", "Conflict", "ContractRef", "DesignContract", "DimensionRule",
    "EffectiveContract", "Finding", "ImageRef", "MaterialRule", "PaletteRule", "RigRule", "SilhouetteRule",
    "SourceRef", "StageLog", "SurfaceBinding", "Swatch", "ValueDelta", "DeftOption", "DeftPreflight", "deft_preflight", "resolve",
]
