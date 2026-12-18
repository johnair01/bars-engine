"""Typed rules. Each rule has a `kind` (the discriminator) and a `key` (its identity within a contract).

A child contract may tighten a parent rule with the same (kind, key) and never loosen it:
`loosening()` lists every way a child rule is looser than its parent.
"""
from __future__ import annotations

from typing import Annotated, Literal, Union

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from .provenance import ImageRef

STRICT = ConfigDict(extra="forbid", frozen=True)
Hex = Annotated[str, Field(pattern=r"^#[0-9a-f]{6}$")]


class _Base(BaseModel):
    model_config = STRICT
    key: str = Field(default="main", min_length=1)

    def ident(self) -> tuple[str, str]:
        return (self.kind, self.key)  # type: ignore[attr-defined]


class Swatch(BaseModel):
    model_config = STRICT
    name: str = Field(min_length=1)
    role: str = Field(min_length=1)
    hex: Hex


class PaletteRule(_Base):
    kind: Literal["palette"] = "palette"
    swatches: tuple[Swatch, ...] = Field(min_length=1)
    delta_e_max: float = Field(gt=0, le=100)  # Lab tolerance for a measured pixel against its swatch
    forbidden_hex: tuple[Hex, ...] = ()

    @model_validator(mode="after")
    def _unique_names(self) -> "PaletteRule":
        names = [s.name for s in self.swatches]
        if len(set(names)) != len(names):
            raise ValueError("swatch names must be unique")
        if {s.hex for s in self.swatches} & set(self.forbidden_hex):
            raise ValueError("a swatch is also forbidden")
        return self


class SilhouetteRule(_Base):
    kind: Literal["silhouette"] = "silhouette"
    reference: ImageRef | None = None
    ratios: dict[str, tuple[float, float]] = {}  # name -> (min, max), e.g. head_to_body
    iou_floor: float | None = Field(default=None, ge=0, le=1)  # None: no mask check declared
    negative_traits: tuple[str, ...] = ()

    @field_validator("ratios")
    @classmethod
    def _ordered(cls, v: dict[str, tuple[float, float]]) -> dict[str, tuple[float, float]]:
        for k, (lo, hi) in v.items():
            if not 0 < lo <= hi:
                raise ValueError(f"ratio {k}: need 0 < min <= max")
        return v


class MaterialRule(_Base):
    kind: Literal["material"] = "material"
    shader_families: tuple[str, ...] = Field(min_length=1)
    roughness: tuple[float, float] = (0.0, 1.0)
    metalness: tuple[float, float] = (0.0, 1.0)
    texture_px_max: int = Field(gt=0)
    seam_rule: str | None = None

    @model_validator(mode="after")
    def _ranges(self) -> "MaterialRule":
        for n, (lo, hi) in (("roughness", self.roughness), ("metalness", self.metalness)):
            if not 0 <= lo <= hi <= 1:
                raise ValueError(f"{n} must satisfy 0 <= min <= max <= 1")
        return self


class BudgetRule(_Base):
    kind: Literal["budget"] = "budget"
    surface: str = Field(min_length=1)
    triangles_max: int | None = Field(default=None, gt=0)
    draw_calls_max: int | None = Field(default=None, gt=0)
    texture_mb_max: float | None = Field(default=None, gt=0)
    download_bytes_max: int | None = Field(default=None, gt=0)

    @model_validator(mode="after")
    def _some(self) -> "BudgetRule":
        if all(v is None for v in (self.triangles_max, self.draw_calls_max, self.texture_mb_max, self.download_bytes_max)):
            raise ValueError("a budget rule sets at least one limit")
        return self


class DimensionRule(_Base):
    kind: Literal["dimension"] = "dimension"
    units: Literal["m", "mm", "px"]
    bounds: dict[str, tuple[float, float]] = Field(min_length=1)  # name -> (min, max)

    @field_validator("bounds")
    @classmethod
    def _ordered(cls, v: dict[str, tuple[float, float]]) -> dict[str, tuple[float, float]]:
        for k, (lo, hi) in v.items():
            if lo > hi:
                raise ValueError(f"bound {k}: min > max")
        return v


class RigRule(_Base):
    kind: Literal["rig"] = "rig"
    skeleton: str = Field(min_length=1)
    head_socket: str | None = None
    required_clips: tuple[str, ...] = ()


Rule = Annotated[
    Union[PaletteRule, SilhouetteRule, MaterialRule, BudgetRule, DimensionRule, RigRule],
    Field(discriminator="kind"),
]


def _le(child: float | None, parent: float | None) -> bool:
    """child is at most as loose as parent for an upper limit (None = unlimited)."""
    if parent is None:
        return True
    return child is not None and child <= parent


def _inside(child: tuple[float, float], parent: tuple[float, float]) -> bool:
    return parent[0] <= child[0] and child[1] <= parent[1]


def loosening(parent: BaseModel, child: BaseModel) -> list[str]:
    """Reasons `child` is looser than `parent`. Both must be the same kind and key. Empty list = child tightens or equals."""
    if type(parent) is not type(child):
        return [f"kind changed from {parent.kind} to {child.kind}"]  # type: ignore[attr-defined]
    out: list[str] = []
    if isinstance(parent, PaletteRule):
        p_hex = {s.hex for s in parent.swatches}
        extra = sorted(s.name for s in child.swatches if s.hex not in p_hex)  # type: ignore[attr-defined]
        if extra:
            out.append(f"palette swatch not in parent: {', '.join(extra)}")
        if child.delta_e_max > parent.delta_e_max:  # type: ignore[attr-defined]
            out.append(f"delta_e_max {child.delta_e_max} exceeds parent {parent.delta_e_max}")  # type: ignore[attr-defined]
        dropped = sorted(set(parent.forbidden_hex) - set(child.forbidden_hex))  # type: ignore[attr-defined]
        if dropped:
            out.append(f"forbidden colour dropped: {', '.join(dropped)}")
    elif isinstance(parent, SilhouetteRule):
        if parent.iou_floor is not None and (child.iou_floor is None or child.iou_floor < parent.iou_floor):  # type: ignore[attr-defined]
            out.append(f"iou_floor {child.iou_floor} below parent {parent.iou_floor}")  # type: ignore[attr-defined]
        for k, rng in parent.ratios.items():
            c = child.ratios.get(k)  # type: ignore[attr-defined]
            if c is None:
                out.append(f"ratio {k} dropped")
            elif not _inside(c, rng):
                out.append(f"ratio {k} {c} outside parent {rng}")
        dropped = sorted(set(parent.negative_traits) - set(child.negative_traits))  # type: ignore[attr-defined]
        if dropped:
            out.append(f"negative trait dropped: {', '.join(dropped)}")
    elif isinstance(parent, MaterialRule):
        extra = sorted(set(child.shader_families) - set(parent.shader_families))  # type: ignore[attr-defined]
        if extra:
            out.append(f"shader family not in parent: {', '.join(extra)}")
        for n in ("roughness", "metalness"):
            if not _inside(getattr(child, n), getattr(parent, n)):
                out.append(f"{n} {getattr(child, n)} outside parent {getattr(parent, n)}")
        if child.texture_px_max > parent.texture_px_max:  # type: ignore[attr-defined]
            out.append(f"texture_px_max {child.texture_px_max} exceeds parent {parent.texture_px_max}")  # type: ignore[attr-defined]
        if parent.seam_rule and child.seam_rule != parent.seam_rule:  # type: ignore[attr-defined]
            out.append("seam_rule changed")
    elif isinstance(parent, BudgetRule):
        if child.surface != parent.surface:  # type: ignore[attr-defined]
            out.append(f"surface changed from {parent.surface} to {child.surface}")  # type: ignore[attr-defined]
        for n in ("triangles_max", "draw_calls_max", "texture_mb_max", "download_bytes_max"):
            if not _le(getattr(child, n), getattr(parent, n)):
                out.append(f"{n} {getattr(child, n)} exceeds parent {getattr(parent, n)}")
    elif isinstance(parent, DimensionRule):
        if child.units != parent.units:  # type: ignore[attr-defined]
            out.append(f"units changed from {parent.units} to {child.units}")  # type: ignore[attr-defined]
        else:
            for k, rng in parent.bounds.items():
                c = child.bounds.get(k)  # type: ignore[attr-defined]
                if c is None:
                    out.append(f"bound {k} dropped")
                elif not _inside(c, rng):
                    out.append(f"bound {k} {c} outside parent {rng}")
    elif isinstance(parent, RigRule):
        if child.skeleton != parent.skeleton:  # type: ignore[attr-defined]
            out.append(f"skeleton changed from {parent.skeleton} to {child.skeleton}")  # type: ignore[attr-defined]
        if parent.head_socket and child.head_socket != parent.head_socket:  # type: ignore[attr-defined]
            out.append("head_socket changed")
        dropped = sorted(set(parent.required_clips) - set(child.required_clips))  # type: ignore[attr-defined]
        if dropped:
            out.append(f"required clip dropped: {', '.join(dropped)}")
    return out


